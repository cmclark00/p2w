'use strict';
// Read only the current sold-results list. Never follow recommendations or submit forms.
function parseEbaySearchCard(card) {
  const id = String(card.url || '').match(/^https:\/\/(?:www\.)?ebay\.com\/itm\/(?:[^/?]+\/)?(\d{9,15})(?:[/?#]|$)/)?.[1];
  const date = String(card.sold || '').match(/^Sold\s+((?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+\d{1,2},\s+\d{4})$/i)?.[1];
  const time = date && Date.parse(date + ' 12:00:00 GMT');
  const price = String(card.price || '').match(/^(?:US\s*)?\$([\d,]+(?:\.\d{2})?)$/);
  if (!id || !time || !card.positive || !price || !card.title || card.title.length > 450) return null;
  const cents = Math.round(Number(price[1].replace(/,/g, '')) * 100);
  if (!Number.isSafeInteger(cents) || cents <= 0 || cents >= 100000000) return null;
  const offer = card.struck || /best offer accepted|accepted (?:best )?offer/i.test(card.details || '');
  const delivery = String(card.shipping || '');
  const shipping = /^Free (?:delivery|shipping)$/i.test(delivery) ? 0
    : /^\+\$[\d,.]+ (?:delivery|shipping)$/i.test(delivery) ? Math.round(Number(delivery.match(/[\d,.]+/)[0].replace(/,/g, '')) * 100) : null;
  const sellerCountry = String(card.location || '').match(/^Located in\s*:?\s+([\p{L} .,'’()&-]{2,80})$/iu)?.[1]?.trim() || null;
  return { id, url: `https://www.ebay.com/itm/${id}`, title: card.title, price: cents,
    date: new Date(time).toISOString().slice(0, 10), conditionText: String(card.condition || '').slice(0, 100),
    state: offer ? 'offer' : 'sold', shipping, sellerCountry,
    locationSource: sellerCountry ? 'ebay-located-in' : null, source: 'ebay-search' };
}
function readEbaySearch(doc, href, query, page = 1, order = 'price') {
  const unknown = { state: 'unknown', reason: 'The page did not match the requested eBay sold search, sorting or page number.', sales: [] };
  let u;
  try { u = new URL(href); } catch (_) { return unknown; }
  if (u.protocol !== 'https:' || !['www.ebay.com', 'ebay.com'].includes(u.hostname) || u.pathname !== '/sch/i.html'
    || u.searchParams.get('LH_Sold') !== '1' || u.searchParams.get('LH_Complete') !== '1'
    || !['price', 'recent'].includes(order) || u.searchParams.get('_nkw') !== query
    || u.searchParams.get('_sop') !== (order === 'recent' ? '13' : '16') || Number(u.searchParams.get('_pgn') || 1) !== page) return unknown;
  const visible = el => !!el && el.getClientRects().length > 0 && !el.closest('[aria-hidden="true"], .s-clipped');
  const text = el => visible(el) ? el.textContent.replace(/\s+/g, ' ').trim() : '';
  const headingEl = doc.querySelector('#srp-results-heading');
  // eBay can expose its result count as an accessibility-only heading.
  const heading = headingEl && !headingEl.closest('[aria-hidden="true"]')
    ? headingEl.textContent.replace(/\s+/g, ' ').trim() : '';
  if (!/^\d[\d,]*\+? results? for\b/i.test(heading)) return { ...unknown, reason: 'The helper could not identify the sold-results heading on the eBay page.' };
  const resultSelector = '#srp-river-results li.s-card, #srp-river-results li[id^="item"], #mainContent ul.srp-results > li[id^="item"], #mainContent #results + ul > li[id^="item"]';
  const visibleCards = [...doc.querySelectorAll(resultSelector)].filter(visible);
  const cards = visibleCards.slice(0, 240);
  let skipped = order === 'recent' ? visibleCards.length - cards.length : 0;
  const sales = [];
  for (const card of cards) {
    const titleEl = card.querySelector('.s-card__title .su-styled-text') || card.querySelector('.s-card__title');
    const status = card.querySelector('.s-card__caption .positive')
      || card.querySelector('.s-card__caption [aria-label="Sold Item"]');
    const prices = [...card.querySelectorAll('.s-card__price')].filter(visible);
    const p = prices.length === 1 ? prices[0] : null;
    const lines = [...card.querySelectorAll('.s-card__attribute-row')].map(text);
    const condition = [...card.querySelectorAll('.s-card__subtitle')].map(text)
      .find(t => /^(?:Pre-Owned|Used|New \(Other\)|Brand New|New|Open box|For parts or not working|.+refurbished)$/i.test(t));
    const itemLink = titleEl?.closest('a') || card.querySelector('a.s-card__link[href*="/itm/"]');
    let row = parseEbaySearchCard({ title: text(titleEl), url: itemLink?.href,
      sold: text(status), positive: !!status, price: text(p),
      struck: !!p && [p, ...p.querySelectorAll('*')].some(el => visible(el) &&
        (el.matches('s, del, .strikethrough') || doc.defaultView.getComputedStyle(el).textDecorationLine.includes('line-through'))),
      condition, details: lines.join(' '), location: lines.find(t => /^Located in\b/i.test(t)),
      shipping: lines.find(t => /^(?:\+\$|Free (?:delivery|shipping))/i.test(t)) });
    if (!row) row = readEbayRenderedSoldCard(card, doc);
    if (row) sales.push(row); else skipped++;
  }
  // Zero is valid only with an explicit zero-result heading. Layout changes are failures.
  if (!sales.length && (cards.length || !/^0 results? for\b/i.test(heading))) return { ...unknown, reason: cards.length
    ? `eBay showed ${cards.length} listing cards, but the helper could not confirm a sold date, title and price on any of them.`
    : 'eBay reported results, but the helper could not locate the listing cards.' };
  const more = visible(doc.querySelector('a.pagination__next[href]'));
  return { state: 'ready', sales, page, order, sorted: true, more, skipped, partial: skipped > 0,
    reason: more ? 'More sold results are available on eBay.' : skipped ? 'Some result cards could not be read.' : '' };
}
// Some result layouts label the listing photo and put catalog metadata in the subtitle.
// Read only a single identified result, never prices, dates or titles from other cards.
function readEbayRenderedSoldCard(card, doc) {
  const lines = (card.innerText || '').split(/\r?\n/).map(s => s.trim()).filter(Boolean);
  const sold = lines.filter(s => /^sold\s+[a-z]{3}\s+\d{1,2},\s+\d{4}$/i.test(s));
  const amounts = lines.filter(s => /\$\s*\d/.test(s) && !/^(?:\+\$[\d,.]+ (?:delivery|shipping)|\$\d+ off\b)/i.test(s));
  if (sold.length !== 1 || amounts.length !== 1) return null;
  const links = [...card.querySelectorAll('a[href*="/itm/"]')].filter(a => a.getClientRects().length);
  const itemId = a => a.href.match(/^https:\/\/(?:www\.)?ebay\.com\/itm\/(?:[^/?]+\/)?(\d{9,15})(?:[/?#]|$)/)?.[1];
  const ids = new Set(links.map(itemId));
  if (ids.size !== 1 || !itemId(links[0])) return null;
  const titleEl = card.querySelector('.s-card__title, .s-item__title');
  const photo = links.flatMap(a => [...a.querySelectorAll('img[alt]')]).find(img => img.alt.trim());
  const carousel = card.querySelector('[aria-roledescription="carousel"][aria-label], [role="group"][aria-label*=" Image "]');
  const title = (titleEl?.innerText?.trim() || photo?.alt || carousel?.getAttribute('aria-label') || '')
    .replace(/\s+Image\s+\d+\s+of\s+\d+$/i, '').trim();
  const priceNodes = [...card.querySelectorAll('*')].filter(el => !el.childElementCount &&
    el.textContent.trim() === amounts[0] && el.getClientRects().length);
  if (!priceNodes.length) return null;
  const struck = priceNodes.some(el => {
    for (let n = el; n && n !== card; n = n.parentElement) {
      if (n.matches('s, del, .strikethrough') || doc.defaultView.getComputedStyle(n).textDecorationLine.includes('line-through')) return true;
    }
    return false;
  });
  return parseEbaySearchCard({title, url: links[0].href, sold: sold[0], positive: true, price: amounts[0], struck,
    details: lines.join(' '), shipping: lines.find(t => /^(?:\+\$|Free (?:delivery|shipping))/i.test(t)),
    location: lines.find(t => /^Located in\b/i.test(t)),
    condition: lines.find(t => /^(?:Pre-Owned|Used|New \(Other\)|Brand New|New|Open box|For parts or not working|.*refurbished)$/i.test(t))});
}
if (typeof chrome !== 'undefined') {
  chrome.runtime.onMessage.addListener((message, sender, respond) => {
    if (message?.type !== 'P2W_EBAY_SEARCH_READ' || sender.id !== chrome.runtime.id || typeof message.query !== 'string') return false;
    const started = Date.now();
    let last = '', changedAt = started;
    const timer = setInterval(() => {
      const now = Date.now();
      const value = readEbaySearch(document, location.href, message.query, message.page ?? 1, message.order ?? 'price'), signature = JSON.stringify(value);
      if (signature !== last) { last = signature; changedAt = now; }
      const count = document.querySelector('#srp-results-heading')?.textContent.trim().match(/^([\d,]+)\+? results? for\b/i);
      const expected = count ? Math.min(120, Number(count[1].replace(/,/g, '')) - ((message.page ?? 1) - 1) * 120) : 0;
      const fullPage = expected > 0 && value.sales.length >= expected;
      if (now - started >= 12000 || value.state === 'ready' && (document.readyState === 'complete' || fullPage) && now - started >= 2000 && now - changedAt >= 1000) {
        clearInterval(timer); respond(value);
      }
    }, 500);
    return true;
  });
  chrome.runtime.sendMessage({ type: 'P2W_EBAY_SEARCH_READY' }).catch(() => {});
}

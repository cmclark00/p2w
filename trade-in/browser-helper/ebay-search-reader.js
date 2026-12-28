'use strict';
// Read only the current sold-results list. Never follow recommendations or submit forms.
// A delivery amount is a separate line, never a second asking price.
// Accept only a complete USD charge or explicit free delivery. Leave ranges,
// estimates and conflicting charges unknown instead of guessing at a total.
function ebayDeliveryCents(line) {
  const text = String(line || '').replace(/\s+/g,' ').trim();
  if (/^free (?:delivery|shipping)$/i.test(text)) return 0;
  const amount = text.match(/^\+\s*(?:US\s*)?\$\s*((?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{2})?) (?:delivery|shipping)$/i);
  if (!amount) return null;
  const cents = Math.round(Number(amount[1].replace(/,/g,'')) * 100);
  return Number.isSafeInteger(cents) && cents < 100000000 ? cents : null;
}
function ebayDeliveryLine(lines) {
  const delivery = lines.filter(line => /^(?:\+\s*(?:(?:[a-z]{1,3})?\s*\$|[\u00a3\u20ac])|free (?:delivery|shipping))/i.test(line));
  return delivery.length === 1 ? delivery[0] : '';
}
function ebayCardItemId(url) {
  return String(url || '').match(/^https:\/\/(?:www\.)?ebay\.com\/itm\/(?:[^/?#]+\/)?(\d{9,15})\/?(?:[?#]|$)/)?.[1];
}
function parseEbaySearchCard(card) {
  const id = ebayCardItemId(card.url);
  const date = String(card.sold || '').match(/^Sold\s+((?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+\d{1,2},\s+\d{4})$/i)?.[1];
  const time = date && Date.parse(date + ' 12:00:00 GMT');
  const price = String(card.price || '').match(/^(?:US\s*)?\$\s*((?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{2})?)$/);
  // Date.parse silently rolls impossible dates over into a different month.
  if (time && new Date(time).getUTCDate() !== Number(date.match(/\d+/)[0])) return null;
  if (!id || !time || !card.positive || !price || !card.title || card.title.length > 450) return null;
  const cents = Math.round(Number(price[1].replace(/,/g, '')) * 100);
  if (!Number.isSafeInteger(cents) || cents <= 0 || cents >= 100000000) return null;
  const offer = card.struck || /\b(?:best offer accepted|offer accepted|accepted (?:(?:a|an) )?(?:best )?offer)\b/i.test(String(card.details || '').replace(/\s+/g, ' ').replace(/\bno (?:best )?offer accepted\b/gi, ' '));
  const shipping = ebayDeliveryCents(card.shipping);
  // Keep the named origin even if a city includes a postal code. Do not
  // include the postal code or accept a shipping destination as the origin.
  const origin = String(card.location || '').match(/^Located in(?:\s*:\s*|\s+)(.{2,120})$/i)?.[1]?.trim() || '';
  const trimmed = ebayOriginLabel(origin).replace(/(?:^|[,|•·\s]+)(?:ships?|shipping|deliver(?:y|s)?)\s+to\b.*$/i,'').trim()
    .replace(/\b(United States(?: of America)?|USA|US)\s+\d{5}(?:-\d{4})?$/i, '$1')
    .replace(/\b(Canada)\s+[A-Z]\d[A-Z] ?\d[A-Z]\d$/i, '$1');
  const label = /\d/.test(trimmed) && trimmed.includes(',') ? trimmed.split(',').at(-1).trim() : trimmed;
  const sellerCountry = /^[\p{L} .,'’()&-]{2,80}$/u.test(label) ? label : null;
  return { id, url: `https://www.ebay.com/itm/${id}`, title: card.title, price: cents,
    date: new Date(time).toISOString().slice(0, 10), conditionText: String(card.condition || '').slice(0, 100),
    state: offer ? 'offer' : 'sold', shipping, sellerCountry,
    locationSource: sellerCountry ? 'ebay-located-in' : null, source: 'ebay-search' };
}
function ebaySearchReference(doc) {
  const ref = (doc.body?.innerText || '').slice(0,700).match(/\b0\.[a-f0-9]{1,32}\.[0-9]{8,13}\.[a-f0-9]{1,32}\b/i)?.[0];
  const details = ref ? { ref } : {};
  // Only the top-level error document. Never inspect subresources or make another request.
  try {
    const status = doc.defaultView?.performance?.getEntriesByType('navigation')?.[0]?.responseStatus;
    if (Number.isInteger(status) && status >= 100 && status <= 599) details.httpStatus = status;
  } catch (_) { /* Timing is optional. Keep the error verdict. */ }
  return details;
}
function ebaySearchErrorPage(doc) {
  return !doc.querySelector('#srp-results-heading') && /\bsorry[.!: ]+something went wrong on our end\b.{0,200}please go back and try again\b/i.test((doc.body?.innerText || '').slice(0, 700).replace(/\s+/g, ' '));
}
function readEbaySearch(doc, href, query, page = 1, order = 'price', worldwide) {
  const unknown = { state: 'unknown', reason: 'The page did not match the requested eBay sold search, sorting or page number.', sales: [] };
  let u;
  try { u = new URL(href); } catch (_) { return unknown; }
  if (u.protocol !== 'https:' || u.port || u.username || u.password || !['www.ebay.com', 'ebay.com'].includes(u.hostname) || u.pathname !== '/sch/i.html'
    || ['LH_Sold', 'LH_Complete', '_sop', '_pgn'].some(k => u.searchParams.getAll(k).length > 1)
    || u.searchParams.get('LH_Sold') !== '1' || u.searchParams.get('LH_Complete') !== '1'
    || !['price', 'recent'].includes(order) || u.searchParams.getAll('_nkw').length !== 1 || u.searchParams.get('_nkw') !== query
    || u.searchParams.get('_sop') !== (order === 'recent' ? '13' : '16') || Number(u.searchParams.get('_pgn') || 1) !== page) return unknown;
  const visible = el => !!el && el.getClientRects().length > 0 && !el.closest('[aria-hidden="true"], .s-clipped');
  const text = el => visible(el) ? el.textContent.replace(/\s+/g, ' ').trim() : '';
  const headingEl = doc.querySelector('#srp-results-heading');
  if (ebaySearchErrorPage(doc))
    return { ...unknown, ...ebaySearchReference(doc), serviceError: true, reason: 'eBay returned its temporary error page. Sold results unavailable.' };
  if (worldwide === false && u.searchParams.getAll('LH_PrefLoc').join(',') !== '3')
    return { ...unknown, reason: 'eBay did not keep the North America item location filter.' };
  // eBay can expose its result count as an accessibility-only heading.
  const heading = headingEl && !headingEl.closest('[aria-hidden="true"]')
    ? headingEl.textContent.replace(/\s+/g, ' ').trim() : '';
  if (!/^\d[\d,]*\+? results? for\b/i.test(heading)) return { ...unknown, reason: 'The helper could not identify the sold-results heading on the eBay page.' };
  const resultSelector = '#srp-river-results li.s-card, #srp-river-results li[id^="item"], #mainContent ul.srp-results > li[id^="item"], #mainContent #results + ul > li[id^="item"]';
  const visibleCards = [...doc.querySelectorAll(resultSelector)].filter(visible);
  const cards = visibleCards.slice(0, 240);
  let skipped = visibleCards.length - cards.length;
  const sales = [];
  for (const card of cards) {
    const titleEl = card.querySelector('.s-card__title .su-styled-text') || card.querySelector('.s-card__title');
    const status = card.querySelector('.s-card__caption .positive')
      || card.querySelector('.s-card__caption [aria-label="Sold Item"]');
    const prices = [...card.querySelectorAll('.s-card__price')].filter(visible);
    const p = prices.length === 1 ? prices[0] : null;
    const lines = [...card.querySelectorAll('.s-card__attribute-row')].map(text);
    const condition = [...card.querySelectorAll('.s-card__subtitle')].map(text)
      .find(t => /^(?:Pre-Owned|Used|New \(Other\)|Brand New|New|Open box|For parts or not working|Like New|Very Good|Good|Acceptable|.+refurbished)$/i.test(t));
    const itemLink = titleEl?.closest('a') || card.querySelector('a.s-card__link[href*="/itm/"]');
    // The standard and rendered layouts must agree on one item. Do not
    // attach a second item's delivery, amount or sold badge to this title.
    const linkedIds = new Set([...card.querySelectorAll('a[href*="/itm/"]')]
      .filter(visible).map(a => ebayCardItemId(a.href)).filter(Boolean));
    const id = ebayCardItemId(itemLink?.href);
    if (linkedIds.size > 1 || (id && linkedIds.size && !linkedIds.has(id))) { skipped++; continue; }
    let row = parseEbaySearchCard({ title: text(titleEl), url: itemLink?.href,
      sold: text(status), positive: !!status, price: text(p),
      struck: !!p && [p, ...p.querySelectorAll('*')].some(el => visible(el) &&
        (el.matches('s, del, .strikethrough') || doc.defaultView.getComputedStyle(el).textDecorationLine.includes('line-through'))),
      condition, details: lines.join(' '), location: lines.find(t => /^Located in\b/i.test(t)),
      shipping: ebayDeliveryLine(lines) });
    if (!row) row = readEbayRenderedSoldCard(card, doc);
    if (row) sales.push(row); else skipped++;
  }
  // Zero is valid only with an explicit zero-result heading. Layout changes are failures.
  if (!sales.length && (cards.length || !/^0 results? for\b/i.test(heading))) return { ...unknown, reason: cards.length
    ? `eBay showed ${cards.length} listing cards, but the helper could not confirm a sold date, title and price on any of them.`
    : 'eBay reported results, but the helper could not locate the listing cards.' };
  // Desktop and mobile controls can coexist. A hidden first link must
  // not mask a visible one. Never invent a next page from the count.
  const next = 'a.pagination__next[href]';
  const more = visible(doc.querySelector(next)) || [...doc.querySelectorAll(next)].some(visible);
  const count = Number(heading.match(/^[\d,]+/)[0].replace(/,/g, ''));
  const sizes = u.searchParams.getAll('_ipg');
  const incomplete = (!more && count > page * 120)
    || (sizes.length > 0 && sizes.join(',') !== '120')
    || (worldwide === true && u.searchParams.getAll('LH_PrefLoc').includes('3'));
  return { state: 'ready', sales, page, order, sorted: true, more, skipped, partial: incomplete || skipped > 0,
    reason: incomplete ? 'The page count or search filters changed. Review search coverage.' : more ? 'More sold results are available on eBay.' : skipped ? 'Some result cards could not be read.' : '' };
}
// Some result layouts label the listing photo and put catalog metadata in the subtitle.
// Read only a single identified result, never prices, dates or titles from other cards.
function readEbayRenderedSoldCard(card, doc) {
  const lines = (card.innerText || '').split(/\r?\n/).map(s => s.trim()).filter(Boolean);
  const sold = lines.filter(s => /^sold\s+[a-z]{3}\s+\d{1,2},\s+\d{4}$/i.test(s));
  const amounts = lines.filter(s => /\$\s*\d/.test(s) && ebayDeliveryCents(s) == null && !/^\$\d+ off\b/i.test(s));
  if (sold.length !== 1 || amounts.length !== 1) return null;
  const links = [...card.querySelectorAll('a[href*="/itm/"]')].filter(a => a.getClientRects().length);
  const itemId = a => ebayCardItemId(a.href);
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
    details: lines.join(' '), shipping: ebayDeliveryLine(lines),
    location: lines.find(t => /^Located in\b/i.test(t)),
    condition: lines.find(t => /^(?:Pre-Owned|Used|New \(Other\)|Brand New|New|Open box|For parts or not working|Like New|Very Good|Good|Acceptable|.*refurbished)$/i.test(t))});
}
if (typeof chrome !== 'undefined') {
  chrome.runtime.onMessage.addListener((message, sender, respond) => {
    if (sender.id !== chrome.runtime.id || typeof message?.query !== 'string') return false;
    if (message.type === 'P2W_EBAY_SEARCH_STATUS') {
      // The worker owns this tab but a redirect dropped a filter. Only
      // return error diagnostics. Never read results or send page text.
      const u = new URL(location.href);
      const terms = u.searchParams.getAll('_nkw');
      if (u.protocol === 'https:' && !u.port && !u.username && !u.password && ['www.ebay.com','ebay.com'].includes(u.hostname)
        && u.pathname === '/sch/i.html' && terms.length <= 1 && (terms[0] || '') === message.query)
        respond(ebaySearchErrorPage(document) ? { ...ebaySearchReference(document), serviceError:true } : { serviceError:false });
      return false;
    }
    if (message.type !== 'P2W_EBAY_SEARCH_READ') return false;
    const started = Date.now();
    let last = '', changedAt = started;
    const timer = setInterval(() => {
      const now = Date.now();
      const value = readEbaySearch(document, location.href, message.query, message.page ?? 1, message.order ?? 'price', message.worldwide), signature = JSON.stringify(value);
      if (signature !== last) { last = signature; changedAt = now; }
      const count = document.querySelector('#srp-results-heading')?.textContent.trim().match(/^([\d,]+)\+? results? for\b/i);
      const expected = count ? Math.min(120, Number(count[1].replace(/,/g, '')) - ((message.page ?? 1) - 1) * 120) : 0;
      // Count skipped cards only for page-load progress. Never treat
      // them as sales. Keep the partial warning and normal retry rules.
      const fullPage = expected > 0 && value.sales.length + (value.skipped || 0) >= expected;
      if (now - started >= 12000 || value.serviceError && now - changedAt >= 500 || value.state === 'ready' && (document.readyState === 'complete' || fullPage) && now - started >= 2000 && now - changedAt >= 1000) {
        clearInterval(timer); respond(value);
      }
    }, 500);
    return true;
  });
  chrome.runtime.sendMessage({ type: 'P2W_EBAY_SEARCH_READY' }).catch(() => {});
}

// Keep the seller origin separate from delivery and destination labels.
function ebayOriginLabel(text){
  return String(text||'')
    .replace(/(?:^|[,|•·\s]+)(?:(?:ships?|shipping|delivery|deliver(?:s)?)\s*:\s*|(?:ships?|shipping)\s+from\s+[^|•·]{1,60}?\s+to\b).*$/i,'')
    .trim().replace(/[\s|,•·-]+$/,'')
    .replace(/\b(Puerto Rico|US Virgin Islands)\s+\d{5}(?:-\d{4})?$/i,'$1')
    .replace(/\b(Canada)\s*\(CA\)$/i,'$1');
}

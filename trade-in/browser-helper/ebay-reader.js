'use strict';
// Read only the original item's status/title/price, never recommendations or seller prose.
function ebayItemReference(doc) {
  const ref = (doc.body?.innerText || '').slice(0,700).match(/\b0\.[a-f0-9]{1,32}\.[0-9]{8,13}\.[a-f0-9]{1,32}\b/i)?.[0];
  const details = ref ? { ref } : {};
  // Only the top-level error document. Never inspect subresources or make another request.
  try {
    const status = doc.defaultView?.performance?.getEntriesByType('navigation')?.[0]?.responseStatus;
    if (Number.isInteger(status) && status >= 100 && status <= 599) details.httpStatus = status;
  } catch (_) { /* Timing is optional. Keep the error verdict. */ }
  return details;
}
function ebayItemErrorPage(doc) {
  return !doc.querySelector('#mainContent h1.x-item-title__mainTitle') && /\bsorry[.!: ]+something went wrong on our end\b.{0,200}please go back and try again\b/i.test((doc.body?.innerText || '').slice(0, 700).replace(/\s+/g, ' '));
}
function readEbaySale(doc, id, href) {
  const unknown = { state: 'unknown' };
  let url;
  try { url = new URL(href); } catch (_) { return unknown; }
  const itemId = u => u.protocol === 'https:' && !u.port && !u.username && !u.password
    && ['www.ebay.com', 'ebay.com'].includes(u.hostname)
    && u.pathname.match(/^\/itm\/(?:[^/]+\/)?(\d{9,15})\/?$/)?.[1];
  if (!/^\d{9,15}$/.test(id) || itemId(url) !== id) return unknown;
  if (ebayItemErrorPage(doc))
    return { state: 'unknown', id, ...ebayItemReference(doc), reason: 'ebay-service-error' };
  const visible = el => !!el && el.getClientRects().length > 0;
  // A replacement listing can have the same title and price. An explicit
  // different canonical item ID rules it out. A catalog link proves nothing.
  const canonical = doc.querySelector('link[rel="canonical"]')?.href;
  if (canonical) {
    let original;
    try { original = itemId(new URL(canonical, url)); } catch (_) { /* No usable ID. */ }
    if (original && original !== id) return unknown;
  }
  const statuses = [...doc.querySelectorAll('.ux-layout-section__textual-display--statusMessage')]
    .filter(e => visible(e) && !e.closest?.('.s-card, .s-item, [aria-roledescription="carousel"], [aria-hidden="true"]'))
    .map(e => e.textContent.replace(/\s+/g, ' ').trim());
  // Explicit seller-ending evidence must not become a slow-seller archive fallback.
  const confirmedUnsold = statuses.some(t => /^This (?:listing|item) (?:was )?ended by the seller\b/i.test(t));
  // Archived items can expose only the original condensed card: no visible h1
  // or price panel. Its ENDED badge is sufficient negative evidence, but its
  // SOLD badge/asking price alone must never verify a sold amount.
  const card = doc.querySelector('.x-vi-evo-cvip-container--condensed .x-item-condensed-card');
  const cardTitle = card?.querySelector('.x-item-condensed-card__title .ux-textspans');
  const cardStatus = card?.querySelector('.x-item-condensed-card__banner .signal');
  if ([card, cardTitle, cardStatus].every(visible)
    && /^ended$/i.test(cardStatus.textContent.trim()) && cardTitle.textContent.trim()) {
    return { state: 'ended', id, title: cardTitle.textContent.replace(/\s+/g, ' ').trim(), ...(confirmedUnsold ? { confirmedUnsold: true } : {}) };
  }
  const main = doc.querySelector('#mainContent');
  const heading = main?.querySelector('h1.x-item-title__mainTitle');
  const section = main?.querySelector('.x-price-section');
  const primary = section?.querySelector('.x-price-primary');
  if (![main, heading].every(visible)) return unknown;
  const title = heading.textContent.replace(/\s+/g, ' ').trim();
  // "This item sold out" is an availability notice. Do not turn an
  // asking price, relist or sale elsewhere into a confirmed transaction.
  const sold = statuses.some(t => /^(?:This )?(?:item|listing) (?:was )?sold on (?:(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)[a-z]*,? )?(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]* \d{1,2}(?:,? \d{4})? at \d{1,2}:\d{2} ?[AP]M\.?$/i.test(t)
    || /^This (?:item|listing) (?:was )?sold[.!]?$/i.test(t));
  const ended = statuses.some(t => /^This (?:listing|item) (?:(?:was|has) )?ended\b/i.test(t));
  if (!title || sold && ended) return unknown;
  if (ended && !sold) return { state: 'ended', id, title, ...(confirmedUnsold ? { confirmedUnsold: true } : {}) };
  if (![section, primary].every(visible)) return unknown;
  // The visible accepted-price label can wrap across lines. Negotiation alone is insufficient.
  const offer = [...section.querySelectorAll('.x-additional-info')].filter(visible)
    .some(e => /\b(?:best offer accepted|offer accepted|accepted (?:(?:a|an) )?(?:best )?offer)\b/i.test(String(e.textContent).replace(/\s+/g, ' ').replace(/\bno (?:best )?offer accepted\b/gi, ' ')));
  const struck = e =>
    /\$\s*[\d,]+/.test(e.textContent) && (e.matches('s, del, .ux-textspans--STRIKETHROUGH')
      || /line-through/.test(doc.defaultView?.getComputedStyle(e).textDecorationLine || ''));
  const strike = [...primary.querySelectorAll('span, s, del')].filter(visible).some(struck);
  if (offer || strike) return { state: 'offer', id, title };
  // The collapsed SOLD summary can show an asking price. Full item markup is required above.
  // A quantity counter is weaker evidence: the pricing page must also match a
  // Sold search card and its item price before using it, always with review.
  // Scope to the original item's quantity panel, never recommendations/prose.
  const quantity = main.querySelector('.x-quantity');
  let counts = visible(quantity) ? [...quantity.querySelectorAll('.x-quantity__availability')]
    .filter(visible).flatMap(e => [...e.textContent.matchAll(/(?:^|[^\d,])([\d,]+)\s+sold\b/gi)].map(m => Number(m[1].replace(/,/g, '')))) : [];
  // A second layout puts the counter beside the availability text. Limit the
  // fallback to the visible quantity control and its own compact stock panel.
  if (!counts.length) {
    const input = main.querySelector('input#qtyTextBox');
    if (visible(input)) {
      for (let panel = input.parentElement; panel && panel !== main; panel = panel.parentElement) {
        const panelText = panel.innerText?.trim() || '';
        if (panelText.length > 180) break;
        if (!/\bout of stock\b/i.test(panelText)) continue;
        counts = [...panelText.matchAll(/(?:^|[\s·•])([\d,]+)\s+sold(?=$|[\s·•])/gi)].map(m => Number(m[1].replace(/,/g, '')));
        if (counts.length) break;
      }
    }
  }
  const unitsSold = counts.length === 1 && Number.isSafeInteger(counts[0]) && counts[0] > 0 ? counts[0] : null;
  const prices = [...primary.querySelectorAll('.x-price-primary__price')].filter(visible).map(e => e.textContent.trim());
  if (prices.length !== 1) return unknown;
  let amount = prices[0];
  // eBay displays Canadian originals in CAD and the search card in USD.
  // Read only eBay's own conversion beside this price. The pricing page
  // still requires an exact item-price match before adding search postage.
  if (/^(?:C|CA|CAD)\s*\$\s*(?:\d+|\d{1,3}(?:,\d{3})+)\.\d{2}$/.test(amount) && /[1-9]/.test(amount)) {
    const conversions = [...section.querySelectorAll('.x-price-approx .x-price-approx__price')].filter(visible);
    if (conversions.length !== 1) return unknown;
    const conversion = conversions[0];
    if (conversion.closest?.('s, del, .ux-textspans--STRIKETHROUGH, [aria-hidden="true"]')
      || struck(conversion) || [...conversion.querySelectorAll('span, s, del')].filter(visible).some(struck)) return unknown;
    amount = conversion.textContent.trim();
  }
  if (!/^US\s*\$\s*(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{2})?$/.test(amount)) return unknown;
  const price = Math.round(Number(amount.replace(/[^\d.]/g, '')) * 100);
  const conditionNode = main.querySelector('.x-item-condition-text');
  const conditionText = visible(conditionNode) ? (conditionNode.innerText || conditionNode.textContent).trim().match(/^(Brand New|New \(Other\)|New|Pre-Owned|Used|Open box|(?:(?:Certified|Excellent|Very Good|Good|Acceptable)\s*-\s*)?Refurbished|Seller refurbished|Manufacturer refurbished|For parts or not working|Like New|Very Good|Good|Acceptable)(?=\s|:|$)/i)?.[1] : null;
  const locations = [...main.querySelectorAll('.ux-labels-values--shipping .ux-textspans, .ux-labels-values--location .ux-textspans')]
    .filter(visible).map(el => el.textContent.replace(/\s+/g, ' ').trim().match(/^Located in(?:\s*:\s*|\s+)(.{2,120})$/i)?.[1])
    .map(label => label?.replace(/(?:^|[,|•·\s]+)(?:ships?|shipping|deliver(?:y|s)?)\s+to\b.*$/i,'').trim()).filter(Boolean);
  const sellerCountry = new Set(locations).size === 1 ? locations[0] : null;
  if (!Number.isSafeInteger(price) || price <= 0) return unknown;
  const state = sold ? 'sold' : unitsSold ? 'multi-sold' : 'unknown';
  // Only keep unfamiliar status wording from the original status banner.
  // An availability message or a bare quantity is never a single-sale receipt.
  if (state === 'unknown' && (statuses.length !== 1 || !/\bsold\b/i.test(statuses[0])
    || /\b(?:out|unsold|not|no|if|may|could|similar|previously|elsewhere|another|relisted|ended|offer|units?|items?|\d+\s+sold)\b/i.test(statuses[0]))) return unknown;
  const photos = new Map();
  // Some originals put the gallery beside #mainContent, which holds
  // only the purchase summary. Never scan recommendation carousels.
  const panel = doc.querySelector('#PicturePanel');
  const images = root => root.querySelectorAll('.ux-image-carousel-item img, .ux-image-filmstrip-carousel-item img');
  for (const img of panel ? [...images(panel), ...images(main)] : images(main)) {
    if (!visible(img) || /\bstock\s+(?:photo|image)\b/i.test(img.alt || '')) continue;
    const url = img.getAttribute?.('data-zoom-src') || img.currentSrc || img.src || '';
    const match = /^https:\/\/i\.ebayimg\.com\/images\/g\/([\w~-]{1,160})\/s-l\d{2,4}\.(?:jpe?g|png|webp)$/i.exec(url);
    if (match && !photos.has(match[1])) photos.set(match[1], url);
    if (photos.size >= 3) break;
  }
  return { state, id, title, price, photos: [...photos.values()], statusText: statuses.join(' ').slice(0,300),
    ...(state === 'multi-sold' ? { unitsSold } : {}),
    ...(conditionText ? { conditionText } : {}), ...(sellerCountry ? { sellerCountry, locationSource: 'ebay-located-in' } : {}) };
}
chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (sender.id !== chrome.runtime.id) return false;
  if (message?.type === 'P2W_EBAY_ITEM_STATUS') {
    // No ID on an error redirect. Report only error diagnostics.
    const u = new URL(location.href);
    if (u.protocol === 'https:' && !u.port && !u.username && !u.password
        && ['www.ebay.com', 'ebay.com'].includes(u.hostname) && u.pathname.startsWith('/itm/'))
      respond(ebayItemErrorPage(document) ? { ...ebayItemReference(document), serviceError:true } : { serviceError:false });
    return false;
  }
  if (message?.type !== 'P2W_EBAY_READ' || !/^\d{9,15}$/.test(message.id)
    || !new RegExp(`/itm/(?:[^/]+/)?${message.id}/?$`).test(location.pathname)) return false;
  let previous = '', stableSince = 0, opened = false;
  const started = Date.now();
  const timer = setInterval(() => {
    // The one permitted click expands read-only listing details. Never follow a relisted item.
    if (!opened) {
      const original = [...document.querySelectorAll('button')].find(b => b.getClientRects().length && /^(?:See original listing\s*)+$/i.test(b.textContent.trim()));
      if (original) { opened = true; original.click(); }
    }
    const value = readEbaySale(document, message.id, location.href), key = JSON.stringify(value);
    if (key !== previous) { previous = key; stableSince = Date.now(); }
    const stableFor = Date.now() - stableSince;
    if (value.reason === 'ebay-service-error' && stableFor >= 500) {
      clearInterval(timer); respond(value);
    } else if (value.state !== 'unknown' && Date.now() - started >= 2000 && stableFor >= (document.readyState === 'complete' ? 1000 : 2000)) {
      clearInterval(timer); respond(value);
    } else if (Date.now() - started > 9000) { clearInterval(timer); respond(value); }
  }, 500);
  return true;
});
chrome.runtime.sendMessage({ type: 'P2W_EBAY_READY' }).catch(() => {});

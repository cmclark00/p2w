'use strict';
const ebaySearchJobs = new Map(), ebaySearchCache = new Map();
function ebaySearchQuery(value) {
  return typeof value === 'string' && value.length >= 3 && value.length <= 180 && !/[\x00-\x1f]/.test(value) ? value.trim().replace(/\s+/g, ' ') : null;
}
function ebaySearchUrl(query, page = 1, order = 'price', worldwide = false) {
  return 'https://www.ebay.com/sch/i.html?_nkw=' + encodeURIComponent(query) + '&LH_Sold=1&LH_Complete=1&_sop=' + (order === 'recent' ? '13' : '16') + '&_ipg=120&_pgn=' + page + (worldwide ? '' : '&LH_PrefLoc=3');
}
const ebaySearchUnknown = (reason = 'The helper could not verify the eBay sold-results page.') => ({ state: 'unknown', sales: [], reason });
async function finishEbaySearch(job, result, timedOut = false) {
  if (job.done) return;
  job.done = true; clearTimeout(job.timer); clearTimeout(job.activeTimer); ebaySearchJobs.delete(job.key);
  const valid = result?.state === 'ready' && result.page === job.page && result.sorted === true
    && (result.order ?? 'price') === job.order && Array.isArray(result.sales) && result.sales.length <= 240;
  const sales = valid ? result.sales.filter(s => ebayTarget(s.url)?.id === s.id && typeof s.title === 'string' && s.title.length <= 450
    && Number.isSafeInteger(s.price) && s.price > 0 && s.price < 100000000 && /^\d{4}-\d{2}-\d{2}$/.test(s.date)
    && ['sold', 'offer'].includes(s.state)).map(s => ({ id: s.id, url: ebayTarget(s.url).url, title: s.title, price: s.price,
      date: s.date, conditionText: String(s.conditionText || '').slice(0, 100), state: s.state,
      sellerCountry: typeof s.sellerCountry === 'string' && s.locationSource === 'ebay-located-in' ? s.sellerCountry.slice(0, 80) : null,
      locationSource: s.locationSource === 'ebay-located-in' ? 'ebay-located-in' : null,
      shipping: Number.isSafeInteger(s.shipping) && s.shipping >= 0 ? s.shipping : null, source: 'ebay-search' })) : [];
  const value = valid ? { state: 'ready', sales, partial: !!result.partial || sales.length !== result.sales.length,
    page: job.page, sorted: true, order: job.order, more: !!result.more, skipped: Math.max(0, Number(result.skipped) || 0), reason: String(result.reason || '').slice(0, 250) }
    : ebaySearchUnknown(result?.state === 'unknown' && result.reason ? String(result.reason).slice(0, 250) : undefined);
  value.url = ebaySearchUrl(job.query, job.page, job.order, job.worldwide); value.checkedAt = Math.floor(Date.now() / 1000);
  if (result?.state === 'unknown' && result.serviceError === true) {
    // A failed refresh must not make the previous page look freshly checked.
    // The app keeps prior evidence separately and marks it incomplete.
    value.serviceError = true;
    ebaySearchCache.delete(job.key);
  }
  else if (job.waiters.length) ebaySearchCache.set(job.key, value);
  if (ebaySearchCache.size > 40) ebaySearchCache.delete(ebaySearchCache.keys().next().value);
  if (job.tabId != null) globalThis.recordEbayRead?.('search', job.startedAt,
    !job.waiters.length ? 'cancelled' : timedOut ? (job.readerReady ? 'reader-timeout' : 'tab-timeout') : value.serviceError ? 'error' :
    !valid ? 'unreadable' : value.partial ? 'partial' : 'read', job.key, result?.ref, result?.httpStatus);
  for (const [i,w] of job.waiters.entries())
    w.respond({...value, helperRead:i ? 'joined' : job.tabId != null ? 'opened' : 'failed'});
  if (job.tabId != null) try { await chrome.tabs.remove(job.tabId); } catch (_) {}
  pumpEbaySearch();
}
function readEbaySearchJob(job) {
  return readEbayTab(job, { type: 'P2W_EBAY_SEARCH_READ', query: job.query, page: job.page, order: job.order, worldwide: job.worldwide }, finishEbaySearch);
}
// Allow the content script its 12s observation window after navigation.
// Both phases still share a fixed queue limit.
function ebaySearchWatch(job, ms) {
  clearTimeout(job.activeTimer);
  job.activeTimer = setTimeout(() => finishEbaySearch(job, ebaySearchUnknown(job.readerReady
    ? 'The eBay results reader did not finish before the timeout.'
    : 'The eBay search tab did not return readable results before the timeout.'), true), ms);
}
function pumpEbaySearch() {
  if ([...ebaySearchJobs.values()].some(j => j.running)) return;
  const job = [...ebaySearchJobs.values()].find(j => !j.done);
  if (!job) return;
  job.running = true;
  job.startedAt = Date.now();
  ebaySearchWatch(job, 26000);
  chrome.tabs.create({ url: ebaySearchUrl(job.query, job.page, job.order, job.worldwide), active: false }).then(tab => {
    job.tabId = tab.id;
    if (job.done) { chrome.tabs.remove(tab.id).catch(() => {}); return; }
    readEbaySearchJob(job);
  }).catch(() => finishEbaySearch(job, ebaySearchUnknown('Chrome could not open the eBay search tab.')));
}
chrome.runtime.onMessage.addListener((m, sender, respond) => {
  if (m?.type === 'P2W_EBAY_CANCEL') { cancelEbayWaiter(m, sender, ebaySearchJobs, finishEbaySearch); return false; }
  if (m?.type === 'P2W_EBAY_SEARCH' && pricingSender(sender)) {
    const query = ebaySearchQuery(m.query), page = m.page ?? 1, order = m.order ?? 'price';
    if (m.protocol !== 2 || !query || !Number.isInteger(page) || page < 1 || page > 50 || !['price', 'recent'].includes(order)) { respond(ebaySearchUnknown()); return false; }
    const worldwide = m.worldwide === true;
    const key = JSON.stringify([query, page, order, worldwide]);
    // All callers join a running refresh, even when the old page is still cached.
    const existing = ebaySearchJobs.get(key);
    if (existing) { existing.waiters.push({ owner: sender.tab.id, nonce: m.nonce, respond }); return true; }
    const cached = ebaySearchCache.get(key);
    if (m.refresh !== true && cached && Date.now() / 1000 - cached.checkedAt < (cached.state === 'ready' ? 300 : 20)) { respond({...cached,helperRead:'cached'}); return false; }
    if (ebaySearchJobs.size >= 3) { respond(ebaySearchUnknown('The helper is busy with other eBay searches.')); return false; }
    const job = { query, page, order, worldwide, key, waiters: [{ owner: sender.tab.id, nonce: m.nonce, respond }] };
    // Includes time in queue so callers never abandon a still-running job silently.
    job.timer = setTimeout(() => finishEbaySearch(job, ebaySearchUnknown('The eBay search exceeded the helper time limit.'), true), 40000);
    ebaySearchJobs.set(key, job); pumpEbaySearch(); return true;
  }
  if (m?.type === 'P2W_EBAY_SEARCH_READY' && sender.frameId === 0) {
    let u;
    try { u = new URL(sender.url); } catch (_) { return false; }
    if (u.protocol !== 'https:' || u.port || u.username || u.password
      || !['www.ebay.com', 'ebay.com'].includes(u.hostname) || u.pathname !== '/sch/i.html') return false;
    for (const job of ebaySearchJobs.values()) {
      if (!job.running || job.tabId == null || job.tabId !== sender.tab?.id) continue;
      const terms = u.searchParams.getAll('_nkw');
      if (terms.length > 1 || (terms[0] && terms[0] !== job.query)) continue;
      // An error redirect can strip the entire query. On that exact owned
      // tab ask only for the service-error flag, never any listings.
      const expected = terms[0] === job.query && Number(u.searchParams.get('_pgn') || 1) === job.page
        && u.searchParams.get('_sop') === (job.order === 'recent' ? '13' : '16')
        && u.searchParams.get('LH_Sold') === '1' && u.searchParams.get('LH_Complete') === '1';
      if (expected) {
        ebayExpectedDocument(job);
        if (!job.readerReady) { job.readerReady = true; ebaySearchWatch(job, 15000); }
        readEbaySearchJob(job);
      }
      else if (!job.statusRequested) {
        job.statusRequested = true;
        chrome.tabs.sendMessage(job.tabId, { type:'P2W_EBAY_SEARCH_STATUS', query:terms[0] || '' }).then(status => {
          if (!job.done && !job.returnedToOriginal && status?.serviceError === true)
            finishEbaySearch(job, { ...ebaySearchUnknown('eBay returned its temporary error page. Sold results unavailable.'), serviceError:true, ref:status.ref, httpStatus:status.httpStatus });
        }).catch(() => {}); // Normal timeout still applies on navigation.
      }
    }
  }
  return false;
});
chrome.tabs.onRemoved.addListener(id => {
  for (const job of ebaySearchJobs.values()) {
    if (job.tabId === id) { finishEbaySearch(job, null); continue; }
    job.waiters = job.waiters.filter(w => w.owner !== id);
    if (!job.waiters.length) finishEbaySearch(job, null);
  }
});

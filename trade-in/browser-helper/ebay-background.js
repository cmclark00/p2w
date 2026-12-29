'use strict';
const ebayJobs = new Map(), ebayCache = new Map();
let ebayRunning = 0;
function ebayTarget(value) {
  try {
    const u = new URL(value);
    if (u.protocol !== 'https:' || !['www.ebay.com', 'ebay.com'].includes(u.hostname) || u.port || u.username || u.password) return null;
    const id = u.pathname.match(/^\/itm\/(?:[^/]+\/)?(\d{9,15})\/?$/)?.[1];
    // nordt keeps archived item URLs from redirecting to a product/recommendation page.
    return id ? { id, url: `https://www.ebay.com/itm/${id}?nordt=true&rt=nc` } : null;
  } catch (_) { return null; }
}
const ebayUnknown = () => ({ state: 'unknown', source: 'browser-helper', checkedAt: Math.floor(Date.now() / 1000) });
async function finishEbay(job, result, timedOut = false) {
  if (job.done) return;
  job.done = true; clearTimeout(job.timer); clearTimeout(job.queueTimer); ebayJobs.delete(job.target.id);
  if (job.running) ebayRunning--;
  const valid = result?.id === job.target.id && ['sold', 'multi-sold', 'ended', 'offer','unknown'].includes(result.state)
    && typeof result.title === 'string' && result.title.length > 0 && result.title.length < 500
    && (!['sold', 'multi-sold', 'unknown'].includes(result.state) || Number.isSafeInteger(result.price) && result.price > 0 && result.price < 100000000)
    && (result.state !== 'multi-sold' || Number.isSafeInteger(result.unitsSold) && result.unitsSold > 0);
  const value = valid ? { state: result.state, id: job.target.id, title: result.title,
    ...(result.state === 'ended' && result.confirmedUnsold === true ? { confirmedUnsold: true } : {}),
    ...(result.conditionText ? { conditionText: String(result.conditionText).slice(0, 100) } : {}),
    ...(result.sellerCountry && result.locationSource === 'ebay-located-in' ? { sellerCountry: String(result.sellerCountry).slice(0, 120), locationSource: 'ebay-located-in' } : {}),
    ...(result.state === 'multi-sold' ? { unitsSold: result.unitsSold } : {}),
    ...(Array.isArray(result.photos) ? { photos: result.photos.filter(url => typeof url === 'string' && /^https:\/\/i\.ebayimg\.com\/images\/g\/[\w~-]{1,160}\/s-l\d{2,4}\.(?:jpe?g|png|webp)$/i.test(url)).slice(0,3),
      statusText: String(result.statusText || '').slice(0,300) } : {}),
    price: ['sold', 'multi-sold', 'unknown'].includes(result.state) ? result.price : null, source: 'browser-helper', checkedAt: Math.floor(Date.now() / 1000) } : ebayUnknown();
  // Never turn an eBay service page into evidence or cache it as a failed item.
  if (!valid && result?.id === job.target.id && result.state === 'unknown' && result.reason === 'ebay-service-error') {
    value.reason = 'ebay-service-error';
    // Retire any earlier unreadable or mutable multi-unit verdict on this
    // exact item so the next lookup can see a recovered original.
    ebayCache.delete(job.target.id);
  }
  else if (job.waiters.length && job.running) ebayCache.set(job.target.id, value);
  if (ebayCache.size > 500) ebayCache.delete(ebayCache.keys().next().value);
  if (job.tabId != null) globalThis.recordEbayRead?.('item', job.startedAt,
    !job.waiters.length ? 'cancelled' : timedOut ? (job.readerReady ? 'reader-timeout' : 'tab-timeout') : value.reason === 'ebay-service-error' ? 'error' :
    value.state === 'unknown' ? 'unreadable' : 'read', job.target.id, result?.ref, result?.httpStatus);
  for (const [i,w] of job.waiters.entries())
    w.respond({...value, helperRead:i ? 'joined' : job.tabId != null ? 'opened' : 'failed'});
  if (job.tabId != null) try { await chrome.tabs.remove(job.tabId); } catch (_) { /* already closed */ }
  pumpEbay();
}
// A tab can announce READY before Chrome rejects the initial send to
// its still-loading document. Retain that signal for a single delivery
// to the new reader. Never reload the page or retry a reader's verdict.
async function readEbayTab(job, message, finish) {
  if (job.done || job.tabId == null) return;
  if (job.reading) { job.readyDuringRead = true; return; }
  job.reading = true;
  job.readyDuringRead = false;
  job.returnedDuringRead = false;
  let reply;
  try { reply = await chrome.tabs.sendMessage(job.tabId, message); }
  catch (_) { /* Reader may still be loading. The original timer stays active. */ }
  job.reading = false;
  if (job.done) return;
  // The original send may resolve after a different document announced
  // itself. While redirected only the status probe may report an outage.
  if (job.statusRequested && !job.returnedToOriginal) return;
  if (reply != null && !(job.returnedDuringRead && reply.state === 'unknown'))
    return finish(job, reply);
  if (job.readyDuringRead && !job.redelivered) {
    job.redelivered = true;
    return readEbayTab(job, message, finish);
  }
}
function ebayExpectedDocument(job) {
  if (job.statusRequested && !job.returnedToOriginal) {
    job.returnedToOriginal = true;
    job.returnedDuringRead = !!job.reading;
  }
}
function readEbay(job) {
  return readEbayTab(job, { type: 'P2W_EBAY_READ', id: job.target.id }, finishEbay);
}
// Only a pricing tab can cancel its own nonce, never a tab ID or
// arbitrary URL. The helper owns all temporary tabs and deduplicates
// requests across callers. A cancelled read has no cacheable verdict.
function cancelEbayWaiter(message, sender, jobs, finish) {
  if (!pricingSender(sender) || message.protocol !== 2 || typeof message.nonce !== 'string'
    || !/^[a-z0-9-]{20,60}$/i.test(message.nonce)) return;
  for (const job of jobs.values()) {
    const i = job.waiters.findIndex(w => w.owner === sender.tab.id && w.nonce === message.nonce);
    if (i < 0) continue;
    const [waiter] = job.waiters.splice(i, 1);
    waiter.respond({state:'unknown', reason:'cancelled'});
    if (!job.waiters.length) finish(job, null);
    return;
  }
}
function pumpEbay() {
  for (const job of ebayJobs.values()) {
    if (ebayRunning >= 2) break;
    if (job.running || job.done) continue;
    job.running = true; ebayRunning++;
    job.startedAt = Date.now();
    job.timer = setTimeout(() => finishEbay(job, null, true), 20000);
    chrome.tabs.create({ url: job.target.url, active: false }).then(async tab => {
      job.tabId = tab.id;
      if (job.done) { try { await chrome.tabs.remove(tab.id); } catch (_) {} return; }
      await readEbay(job);
    }).catch(() => finishEbay(job, null));
  }
}
chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (message?.type === 'P2W_EBAY_CANCEL') { cancelEbayWaiter(message, sender, ebayJobs, finishEbay); return false; }
  if (message?.type === 'P2W_EBAY_CAPABILITY' && pricingSender(sender)) { respond({ available: true, version: chrome.runtime.getManifest().version, protocol: 2, targeted: 1, search: 1, pagination: 1, location: 1, searchRetry: 1, recentSearch: 1, northAmerica: 1 }); return false; }
  if (message?.type === 'P2W_EBAY_CHECK' && pricingSender(sender)) {
    // Reject stale pricing pages/bridges that still launch automatic all-sales sweeps.
    if (message.protocol !== 2 || !['manual', 'targeted'].includes(message.mode)) { respond(ebayUnknown()); return false; }
    const target = ebayTarget(message.url);
    if (!target) { respond(ebayUnknown()); return false; }
    const existing = ebayJobs.get(target.id);
    if (existing) { existing.waiters.push({ owner: sender.tab.id, nonce: message.nonce, respond }); return true; }
    const cached = ebayCache.get(target.id);
    // Multi-unit originals show a mutable price and count. Keep them only
    // for the search cache window and let an explicit recheck refresh them.
    let ttl = 86400;
    if (cached?.state === 'unknown') ttl = message.mode === 'manual' ? 0 : 60;
    if (cached?.state === 'multi-sold') ttl = message.mode === 'manual' ? 0 : 300;
    if (cached && ttl && Date.now() / 1000 - cached.checkedAt < ttl) { respond({...cached,helperRead:'cached'}); return false; }
    if (ebayJobs.size >= 8) { respond(ebayUnknown()); return false; }
    const job = { target, waiters: [{ owner: sender.tab.id, nonce: message.nonce, respond }], done: false };
    // Eight requests at two per wave can exceed the client
    // deadline. Bound queue + active time, not just time in the tab.
    job.queueTimer = setTimeout(() => finishEbay(job, null, true), 32000);
    ebayJobs.set(target.id, job);
    pumpEbay(); return true;
  }
  if (message?.type === 'P2W_EBAY_READY' && sender.frameId === 0) {
    const target = ebayTarget(sender.url);
    const job = [...ebayJobs.values()].find(j => j.tabId != null && j.tabId === sender.tab?.id);
    if (!job) return false;
    if (target?.id === job.target.id) {
      ebayExpectedDocument(job);
      // Allow the original's 9s reader time even after slow navigation.
      if (!job.readerReady) {
        job.readerReady = true;
        clearTimeout(job.timer);
        job.timer = setTimeout(() => finishEbay(job, null, true), 12000);
      }
      readEbay(job);
    } else if (!job.statusRequested) {
      // An item redirect may drop the ID. Never request a sale or click
      // on a different item. Only check for an explicit service failure.
      let u;
      try { u = new URL(sender.url); } catch (_) { return false; }
      if (u.protocol !== 'https:' || u.port || u.username || u.password
          || !['www.ebay.com', 'ebay.com'].includes(u.hostname) || !u.pathname.startsWith('/itm/')) return false;
      job.statusRequested = true;
      chrome.tabs.sendMessage(job.tabId, { type:'P2W_EBAY_ITEM_STATUS' }).then(status => {
        if (!job.done && !job.returnedToOriginal && status?.serviceError === true)
          finishEbay(job, { state:'unknown', id:job.target.id, reason:'ebay-service-error', ref:status.ref, httpStatus:status.httpStatus });
      }).catch(() => {}); // A navigation still has its original deadline.
    }
  }
  return false;
});
chrome.tabs.onRemoved.addListener(tabId => {
  for (const job of ebayJobs.values()) {
    if (job.tabId === tabId) { finishEbay(job, null); continue; }
    job.waiters = job.waiters.filter(w => w.owner !== tabId);
    if (!job.waiters.length) finishEbay(job, null);
  }
});

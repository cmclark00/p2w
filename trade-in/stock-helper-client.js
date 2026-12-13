'use strict';
// Optional Chrome bridge. Without it, the ordinary server check remains available.
window.P2WGameStopHelper = {
  check(url) {
    return new Promise(resolve => {
      const nonce = crypto.randomUUID();
      let acknowledged = false;
      const finish = value => { clearTimeout(probe); clearTimeout(deadline); window.removeEventListener('message', receive); resolve(value); };
      const receive = event => {
        if (event.source !== window || event.origin !== location.origin || event.data?.nonce !== nonce) return;
        if (event.data.type === 'P2W_GS_ACK') acknowledged = true;
        if (event.data.type === 'P2W_GS_RESULT' && acknowledged) finish(event.data.result || { state: 'unknown' });
      };
      const probe = setTimeout(() => { if (!acknowledged) finish(null); }, 800);
      const deadline = setTimeout(() => finish({ state: 'unknown', reason: 'Chrome stock check timed out. Open the listing to check.' }), 28000);
      window.addEventListener('message', receive);
      window.postMessage({ type: 'P2W_GS_REQUEST', nonce, url }, location.origin);
    });
  },
};

function ebayHelperRequest(type, url, mode = 'manual', query, page = 1, refresh = false, order = 'price', signal) {
  return new Promise(resolve => {
    const nonce = crypto.randomUUID();
    let acknowledged = false;
    // A scan can finish before the helper's watchdog. Withdraw just
    // this request, leaving other tabs and shared reads alone.
    const finish = value => {
      clearTimeout(probe); clearTimeout(deadline);
      signal?.removeEventListener('abort', cancel);
      window.removeEventListener('message', receive);
      resolve(value);
    };
    const cancel = () => {
      if (type !== 'P2W_EBAY_PING') window.postMessage({type:'P2W_EBAY_CANCEL', nonce, protocol:2}, location.origin);
      finish({ state:'unknown', reason:'cancelled' });
    };
    if (signal?.aborted) { resolve({ state:'unknown', reason:'cancelled' }); return; }
    signal?.addEventListener('abort', cancel, {once:true});
    const receive = event => {
      if (event.source !== window || event.origin !== location.origin || event.data?.nonce !== nonce) return;
      if (event.data.type === 'P2W_EBAY_ACK') acknowledged = true;
      if (event.data.type === 'P2W_EBAY_RESULT' && acknowledged) finish(event.data.result || { state: 'unknown' });
    };
    const probe = setTimeout(() => { if (!acknowledged) finish(null); }, 800);
    const deadline = setTimeout(() => finish({ state: 'unknown' }), type === 'P2W_EBAY_PING' ? 2500 : 28000);
    window.addEventListener('message', receive);
    window.postMessage({ type, nonce, url, query, page, refresh, order, protocol: 2, mode }, location.origin);
  });
}
async function ebaySearchCapabilities() {
  const first = await ebayHelperRequest('P2W_EBAY_PING');
  // A missed connection check in the middle of pagination is recoverable.
  // A responding older helper still receives its normal version check.
  return first?.available ? first : ebayHelperRequest('P2W_EBAY_PING');
}
window.P2WEbayHelper = {
  async search(query, page = 1, refresh = false, signal) {
    const h = await ebaySearchCapabilities();
    if (!h?.available || h.protocol !== 2 || h.search !== 1 || h.pagination !== 1 || h.location !== 1) return { state: 'unavailable', sales: [], reason: 'Direct sold search needs helper 1.1.8. Download the update above.' };
    if (refresh && h.searchRetry !== 1) return { state: 'unavailable', retryUnsupported: true, sales: [], reason: 'Fresh search retries need helper 1.1.9. Download the update above.' };
    return ebayHelperRequest('P2W_EBAY_SEARCH_REQUEST', undefined, 'search', query, page, refresh, 'price', signal);
  },
  async searchRecent(query, page = 1, signal) {
    const h = await ebaySearchCapabilities();
    if (!h?.available || h.protocol !== 2 || h.recentSearch !== 1) return { state: 'unavailable' };
    return ebayHelperRequest('P2W_EBAY_SEARCH_REQUEST', undefined, 'search', query, page, true, 'recent', signal);
  },
  status: () => ebayHelperRequest('P2W_EBAY_PING'), // Capability/version only; never opens a listing tab.
  targetedAvailable: async () => { const h = await ebaySearchCapabilities(); return !!h?.available && h.protocol === 2 && h.targeted === 1; },
  async checkTargeted(url, signal) {
    const h = await ebaySearchCapabilities();
    if (!h?.available) return { state: 'unknown', reason: 'helper-disconnected' };
    if (h.protocol !== 2 || h.targeted !== 1) return { state: 'unknown', reason: 'helper-update-required' };
    const item = await ebayHelperRequest('P2W_EBAY_REQUEST', url, 'targeted', undefined, 1, false, 'price', signal);
    // A real unreadable listing carries the worker's source. Missing bridge
    // replies say nothing about the sale and must not exhaust the whole list.
    return item && (item.state !== 'unknown' || item.source || item.id || item.reason === 'cancelled')
      ? item : { state: 'unknown', reason: 'helper-disconnected' };
  },
  available: async () => { const helper = await ebayHelperRequest('P2W_EBAY_PING'); return !!helper?.available && helper.protocol === 2; },
  async check(url) {
    // An old installed worker must never receive a request that can create a tab.
    if (!await window.P2WEbayHelper.available()) return { state: 'unknown', reason: 'helper-update-required' };
    return ebayHelperRequest('P2W_EBAY_REQUEST', url);
  },
};

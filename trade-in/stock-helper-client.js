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

function ebayHelperRequest(type, url, mode = 'manual', query, page = 1, refresh = false, order = 'price', signal, worldwide = false) {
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
    const probe = setTimeout(() => { if (!acknowledged) finish(null); }, 1800);
    const deadline = setTimeout(() => finish({ state: 'unknown' }), type === 'P2W_EBAY_PING' ? 4500 : 44000);
    window.addEventListener('message', receive);
    window.postMessage({ type, nonce, url, query, page, refresh, order, worldwide, protocol: 2, mode }, location.origin);
  });
}
// Share only a pending handshake. Never let a past green status authorize
// a new tab after the extension has disconnected or changed versions.
let ebayProbe;
function ebaySearchCapabilities() {
  if (!ebayProbe) {
    ebayProbe = (async () => {
      const first = await ebayHelperRequest('P2W_EBAY_PING');
      if (first?.available) return first;
      // Give a waking worker a moment before checking again.
      await new Promise(resolve => setTimeout(resolve, 300));
      return ebayHelperRequest('P2W_EBAY_PING');
    })().then(h => {
      window.P2WEbayHelper.northAmerica = h?.northAmerica === 1;
      window.P2WEbayHelper.onStatus?.(h);
      return h;
    }).finally(() => { ebayProbe = null; });
  }
  return ebayProbe;
}
window.P2WEbayHelper = {
  northAmerica: false,
  async search(query, page = 1, refresh = false, signal, worldwide = false) {
    const h = await ebaySearchCapabilities();
    if (!h?.available) return { state: 'unavailable', sales: [], disconnected: true,
      reason: 'The helper did not respond to the sold search. Check the connection above and retry.' };
    if (h.protocol !== 2 || h.search !== 1 || h.pagination !== 1 || h.location !== 1)
      return { state: 'unavailable', sales: [], helperUpdate: true, reason: 'The connected helper does not support direct sold searches. Update the helper above.' };
    if (refresh && h.searchRetry !== 1) return { state: 'unavailable', retryUnsupported: true, helperUpdate: true, sales: [], reason: 'Update the helper for fresh search retries.' };
    return ebayHelperRequest('P2W_EBAY_SEARCH_REQUEST', undefined, 'search', query, page, refresh, 'price', signal, worldwide);
  },
  async searchRecent(query, page = 1, signal, worldwide = false) {
    const h = await ebaySearchCapabilities();
    if (!h?.available || h.protocol !== 2 || h.recentSearch !== 1) return { state: 'unavailable' };
    return ebayHelperRequest('P2W_EBAY_SEARCH_REQUEST', undefined, 'search', query, page, true, 'recent', signal, worldwide);
  },
  status: ebaySearchCapabilities, // Capability/version only; never opens a listing tab.
  targetedAvailable: async () => { const h = await ebaySearchCapabilities(); return !!h?.available && h.protocol === 2 && h.targeted === 1; },
  async checkTargeted(url, signal, fresh = false) {
    const h = await ebaySearchCapabilities();
    if (!h?.available) return { state: 'unknown', reason: 'helper-disconnected' };
    if (h.protocol !== 2 || h.targeted !== 1) return { state: 'unknown', reason: 'helper-update-required' };
    // The worker throttles unreadable items for a minute. Only a staff
    // refresh of the same failed original may bypass that negative cache.
    const item = await ebayHelperRequest('P2W_EBAY_REQUEST', url, fresh ? 'manual' : 'targeted', undefined, 1, false, 'price', signal);
    // A real unreadable listing carries the worker's source. Missing bridge
    // replies say nothing about the sale and must not exhaust the whole list.
    return item && (item.state !== 'unknown' || item.source || item.id || item.reason === 'cancelled')
      ? item : { state: 'unknown', reason: 'helper-disconnected' };
  },
  available: async () => { const helper = await ebaySearchCapabilities(); return !!helper?.available && helper.protocol === 2; },
  async check(url) {
    // An old installed worker must never receive a request that can create a tab.
    const h = await ebaySearchCapabilities();
    if (!h?.available) return { state: 'unknown', reason: 'helper-disconnected' };
    if (h.protocol !== 2) return { state: 'unknown', reason: 'helper-update-required' };
    return ebayHelperRequest('P2W_EBAY_REQUEST', url);
  },
};

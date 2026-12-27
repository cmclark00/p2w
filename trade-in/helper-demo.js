'use strict';
// Public connection checks use the same bounded bridge as the staff tool.
// No login, pricing records, saved data, or automatic checks on this page.
for (const kind of ['gs', 'ebay']) {
  const button = document.getElementById(`${kind}-check`);
  button.addEventListener('click', async () => {
    const output = document.getElementById(`${kind}-result`);
    const url = document.getElementById(`${kind}-url`).value.trim();
    button.disabled = true;
    output.textContent = 'Checking one listing…';
    try {
      if (kind === 'ebay' && !await window.P2WEbayHelper.available()) {
        output.textContent = 'Helper not connected. Enable Play2Win Market Helper in Chrome, then reload this page.';
        return;
      }
      const result = await (kind === 'gs' ? window.P2WGameStopHelper : window.P2WEbayHelper).check(url);
      if (!result) {
        output.textContent = 'Helper not connected. Enable Play2Win Market Helper in Chrome, then reload this page.';
        return;
      }
      const labels = { in: 'In stock online', out: 'Out of stock online', sold: 'Sold', ended: 'Ended without a confirmed sale', offer: 'Accepted offer or hidden final price', unknown: 'Unverified — open the original listing to check' };
      const label = result.state === 'multi-sold' ? `${result.unitsSold} sold · match the displayed price to a dated sold result for review` : labels[result.state] || labels.unknown;
      const price = ['sold', 'multi-sold'].includes(result.state) && Number.isSafeInteger(result.price) ? ` · $${(result.price / 100).toFixed(2)}` : '';
      output.textContent = label + price + (result.title ? ` · ${result.title}` : '');
    } catch (_) {
      output.textContent = 'Check unavailable. Reload this page or review the listing manually.';
    } finally { button.disabled = false; }
  });
}

const soldButton = document.getElementById('sold-check');
soldButton.addEventListener('click', async () => {
  const query = document.getElementById('sold-query').value.trim().replace(/\s+/g,' ');
  const page = document.getElementById('sold-page').valueAsNumber;
  const output = document.getElementById('sold-result'), link = document.getElementById('sold-link');
  link.hidden = true;
  if (query.length < 3 || !Number.isInteger(page) || page < 1 || page > 50) {
    output.textContent = 'Enter at least three characters and a page from 1 to 50.';
    return;
  }
  soldButton.disabled = true;
  output.textContent = 'Reading a fresh sold page…';
  const start = performance.now();
  try {
    const result = await window.P2WEbayHelper.search(query, page, true);
    if (result?.url) {
      const url = new URL(result.url);
      if (url.origin === 'https://www.ebay.com' && url.pathname === '/sch/i.html' && url.searchParams.get('_nkw') === query) {
        link.href = url.href;
        link.hidden = false;
      }
    }
    const status = result?.serviceError ? 'eBay error page' : result?.state === 'ready'
      ? result.sales.length + ' readable cards · ' + (result.skipped || 0) + ' skipped' + (result.partial ? ' · partial results' : '')
      : result?.reason || 'Helper unavailable or timed out';
    output.textContent = query + ' · page ' + page + ' · ' + status + ' · ' + ((performance.now()-start)/1000).toFixed(1) + 's';
  } catch {
    output.textContent = 'Search unavailable. Check the helper connection.';
  } finally { soldButton.disabled = false; }
});

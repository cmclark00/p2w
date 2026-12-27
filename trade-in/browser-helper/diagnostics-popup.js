'use strict';
const byId = id => document.getElementById(id);
const stamp = ms => new Date(ms).toLocaleString(undefined, {
  month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false
});
const label = { search: 'Search', item: 'Listing', read: 'Read', partial: 'Partial',
  'tab-timeout': 'Tab timeout', 'reader-timeout': 'Reader timeout',
  unreadable: 'Unreadable', cancelled: 'Cancelled', error: 'eBay error' };
function duration(ms) {
  const sec = Math.max(0, Math.round(ms / 1000));
  return sec < 60 ? sec + 's' : Math.floor(sec / 60) + 'm ' + sec % 60 + 's';
}
function add(parent, tag, text = '') {
  const node = document.createElement(tag);
  node.textContent = text;
  parent.append(node);
  return node;
}
let latestDisplay = 0;
async function displayLog(clear = false) {
  const display = ++latestDisplay;
  const save = byId('save'), summary = byId('summary');
  if (save.href) URL.revokeObjectURL(save.href);
  save.hidden = true;
  byId('incidents').replaceChildren();
  byId('activity').replaceChildren();
  try {
    const rows = await ebayLog(null, clear);
    if (display !== latestDisplay) return;
    const searches = rows.filter(r => r.kind === 'search').length;
    const errors = rows.filter(r => r.outcome === 'error').length;
    const timeouts = rows.filter(r => r.outcome === 'tab-timeout' || r.outcome === 'reader-timeout').length;
    summary.textContent = searches + ' searches · ' + (rows.length - searches) + ' listing checks · ' + errors + ' eBay errors · ' + timeouts + ' timeouts';
    if (!errors) add(byId('incidents'), 'p', 'No eBay error pages in this log.');
    for (const i of ebayIncidents(rows)) {
      const card = add(byId('incidents'), 'article');
      add(card, 'strong', label[i.kind] + ' · ' + stamp(i.first) + ' · Errors: ' + i.errors);
      add(card, 'div', 'Logged in prior hour: ' + i.searches + ' searches, ' + i.items + ' listing checks');
      if (i.httpStatus) add(card, 'div', 'First error HTTP ' + i.httpStatus);
      if (i.ref) add(card, 'div', 'Reference ' + i.ref);
      if (i.attempt) add(card, 'div', i.next ? 'Same page readable after ' + duration(i.next - i.first) : 'No confirmed recovery for this page yet');
      else add(card, 'div', i.next ? 'Next read: ' + stamp(i.next) + ' (' + duration(i.next - i.first) + ')' : 'No subsequent full read yet');
    }
    if (!rows.length) return;
    const csv = ['start_utc,end_utc,page,result,error_reference,retry_group,http_status', ...rows.map(r =>
      [new Date(r.start).toISOString(), new Date(r.end).toISOString(), r.kind, r.outcome, r.ref || '', r.attempt || '', r.httpStatus || ''].join(','))];
    save.href = URL.createObjectURL(new Blob([csv.join('\r\n')], { type: 'text/csv' }));
    save.hidden = false;
    for (const r of rows.reverse()) {
      const tr = add(byId('activity'), 'tr');
      add(tr, 'td', stamp(r.end));
      add(tr, 'td', label[r.kind]);
      add(tr, 'td', label[r.outcome] + (r.httpStatus ? ' HTTP ' + r.httpStatus : '') + (r.ref ? ' ' + r.ref : '')).className = r.outcome;
      add(tr, 'td', ((r.end - r.start) / 1000).toFixed(1) + 's');
    }
  } catch {
    if (display !== latestDisplay) return;
    summary.textContent = 'Local log unavailable. Try refreshing.';
  }
}
byId('refresh').onclick = () => displayLog();
byId('clear').onclick = () => { if (confirm('Clear the local eBay diagnostic log?')) displayLog(true); };
displayLog();

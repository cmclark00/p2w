'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs'), vm = require('node:vm');
const dir = __dirname + '/../trade-in/browser-helper/';
const source = name => fs.readFileSync(dir + name, 'utf8');
const manifest = JSON.parse(source('manifest.json'));
assert.equal(manifest.action.default_popup, 'diagnostics.html');
assert.equal(manifest.permissions, undefined);
assert.equal(manifest.host_permissions, undefined);

let dbRows, reply, tabs = 0, now = Date.now();
const listeners = [];
// Run the packaged worker entry point against local Chrome and storage doubles.
const indexedDB = {
  open() {
    const request = { result: {
      close() {},
      transaction() {
        const tx = { objectStore: () => ({
          get() {
            const read = {};
            queueMicrotask(() => {
              read.result = structuredClone(dbRows);
              read.onsuccess();
              tx.oncomplete();
            });
            return read;
          },
          put(rows) { dbRows = structuredClone(rows); }
        }) };
        return tx;
      }
    } };
    queueMicrotask(() => request.onsuccess());
    return request;
  }
};
const ctx = vm.createContext({
  URL, setTimeout, clearTimeout, indexedDB, Date: class extends Date { static now() { return now; } },
  chrome: {
    runtime: { onMessage: { addListener: fn => listeners.push(fn) } },
    tabs: { onRemoved: { addListener() {} }, create: async () => ({ id: ++tabs }),
      remove: async () => {}, sendMessage: async () => reply }
  },
  importScripts: (...names) => names.forEach(name => vm.runInContext(source(name), ctx, { filename: name }))
});
ctx.importScripts('background.js');
const sender = { url: 'https://play2wingames.com/trade-in/', tab: { id: 99 }, frameId: 0 };
function send(message) {
  return new Promise(resolve => {
    listeners.forEach(fn => fn({ protocol: 2, ...message }, sender, resolve));
  });
}
const search = { type: 'P2W_EBAY_SEARCH', query: 'Guilty Gear Xrd Sign PS4' };
const item = { type: 'P2W_EBAY_CHECK', mode: 'manual', url: 'https://www.ebay.com/itm/123456789012' };
const ready = { state: 'ready', sorted: true, sales: [], page: 1 };
const tick = () => new Promise(resolve => setImmediate(resolve));
(async () => {
  reply = ready;
  await Promise.all([send(search), send(search)]);
  await send(search);
  await tick();
  assert.equal(tabs, 1);
  assert.equal(dbRows.length, 1);
  reply = { state: 'sold', id: '123456789012', title: 'Splatoon 2', price: 2400 };
  await send(item);
  await send(item);
  now += 1000;
  reply = { state: 'unknown', serviceError: true, reason: 'private page text' };
  const refresh = { ...search, refresh: true };
  await send(refresh);
  await send(refresh);
  now += 1000;
  reply = { state: 'unknown', reason: 'ebay-service-error', id: '223456789012' };
  await send({ ...item, url: 'https://www.ebay.com/itm/223456789012' });
  reply = { ...ready, partial: true };
  await send(refresh);
  reply = { state: 'unknown', reason: 'reader could not parse page' };
  await send(refresh);
  await tick();
  assert.deepEqual(dbRows.map(r => r.outcome), ['read','read','error','error','error','partial','unreadable']);
  assert.equal(ctx.ebayIncidents(dbRows).filter(i => i.next).length, 0);
  now += 61000;
  reply = ready;
  await send(refresh);
  await tick();
  const [listing, results] = ctx.ebayIncidents(dbRows);
  assert.equal(listing.next, undefined);
  assert.equal(results.next - results.first, 62000);
  assert.equal(results.errors, 2);
  assert.equal(results.searches, 1);
  assert.equal(results.items, 1);
  assert.equal(tabs, dbRows.length);
  for (const row of dbRows) {
    assert.deepEqual(Object.keys(row).sort(), ['end','kind','outcome','start']);
    assert.ok(['search', 'item'].includes(row.kind));
    assert.ok(Number.isFinite(row.start) && Number.isFinite(row.end));
  }
  const pending = send({ ...refresh, nonce: '12345678901234567890' });
  await Promise.resolve();
  listeners.forEach(fn => fn({ type: 'P2W_EBAY_CANCEL', protocol: 2, nonce: '12345678901234567890' }, sender, () => {}));
  assert.equal((await pending).reason, 'cancelled');
  await tick();
  assert.equal(dbRows.at(-1).outcome, 'cancelled');
  dbRows = Array.from({ length: 500 }, () => dbRows[0]);
  await send(refresh);
  await tick();
  assert.equal(dbRows.length, 500);
  assert.equal(dbRows.at(-1).end, now);
  now += 8 * 86400000;
  assert.equal((await ctx.ebayLog()).length, 0);
  assert.equal(dbRows.length, 0);
  await send(refresh);
  await tick();
  await ctx.ebayLog(null, true);
  assert.equal(dbRows.length, 0);
  ctx.indexedDB = undefined;
  assert.equal((await send(refresh)).state, 'ready');
  await tick();
  console.log('Passed eBay diagnostic worker, incident, privacy, retention and storage failure tests');
})().catch(error => { console.error(error); process.exitCode = 1; });

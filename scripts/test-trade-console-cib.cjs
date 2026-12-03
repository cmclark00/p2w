'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ctx = vm.createContext({
  localStorage: { getItem: () => null },
  document: { querySelector: () => ({}), addEventListener() {} },
});
const run = js => vm.runInContext(js, ctx);
run(fs.readFileSync('trade-in/app.js', 'utf8').replace(/\binit\(\);\s*$/, ''));
const prices = { 'retail-loose-buy': 8400, 'retail-cib-buy': 14400, 'retail-new-buy': 24000, 'cib-price': 20000 };
const line = { source: 'hw', category: 'console', condition: 'cib', qty: 1, prices,
  hwPrices: { complete: 4500, unit: 2500, parts: 500 }, deductions: [] };
const offer = (item, condition) => {
  ctx.item = { ...item, condition };
  const { base, cash, credit } = run('priceLine(item)');
  return [base, cash, credit];
};
for (const name of ['Wii U (GamePad + System)', 'WiiU 32GB Deluxe Set', 'PS4 Pro (PlayStation 4)',
  'PS5 Disc (PlayStation 5)', 'PlayStation 5 Slim Digital Edition', 'PS Portal (PlayStation)',
  'Xbox One', 'Xbox One S', 'Xbox Series X', 'Xbox Series S', 'Nintendo Switch',
  'Nintendo Switch OLED', 'Nintendo Switch Lite', 'Nintendo Switch 2']) {
  const item = { ...line, name, category: /Lite|Portal/.test(name) ? 'handheld' : 'console' };
  assert.deepEqual(offer(item, 'cib'), offer(item, 'complete'), name);
  assert.deepEqual(offer({ ...item, prices: {} }, 'cib'), offer(item, 'complete'), name + ' offline');
  const catalog = { ...item, source: 'pc' };
  assert.deepEqual(offer(catalog, 'cib'), offer(catalog, 'loose'), name + ' catalog');
  assert.equal(offer(item, 'new')[0], 24000);
}
for (const name of ['Nintendo Switch OLED [Zelda Tears of the Kingdom]', 'PS4 Pro (Spider-Man)',
  'Xbox Series X Halo Infinite', 'Wii U [Wind Waker HD]', 'PlayStation 5 30th Anniversary',
  'PS5 [Unannounced Variant]', 'Wii', 'Xbox 360', 'PS3']) {
  assert.equal(offer({ ...line, name }, 'cib')[0], 14400, name);
  assert.equal(offer({ ...line, source: 'pc', name }, 'cib')[0], 14400, name + ' catalog');
}
const edition = 'Nintendo Switch [Animal Crossing]';
ctx.guide = { ...line.hwPrices, name: 'Nintendo Switch', category: 'console', id: 's' };
ctx.product = { 'product-name': edition, 'console-name': 'Nintendo Switch', genre: 'Systems', ...prices };
run('hardware = [guide]');
assert.equal(run('hardwareMatch(product)'), null, 'bracketed edition must bypass generic guide match');
assert.equal(run('basisPrice(product, "cib")'), 14400);
assert.equal(offer({ ...line, name: 'Nintendo Switch', matchedFrom: edition }, 'cib')[0], 14400);
ctx.product['product-name'] = 'Nintendo Switch [Gray]';
assert.equal(run('hardwareMatch(product).id'), 's');
assert.equal(run('basisPrice(product, "cib")'), 8400);
assert.match(run('guideCondBtns(guide)'), /data-cond="cib">CIB <b>\$45\.00/);
assert.doesNotMatch(run('pcCondBtns(product, guide)'), /data-cond="cib"/);
assert.equal(run('hwConditionFor(guide, "cib")'), 'cib');
const matched = { ...line, name: 'Nintendo Switch', hwId: 's', deductions: ['missing'],
  matchedFrom: ctx.product['product-name'] };
run('settings.deductions = [{ id: "missing", amount: 350 }]; settings.rules.console.creditPct = 135');
assert.deepEqual(offer(matched, 'cib'), offer(matched, 'complete'));
offer(matched, 'cib');
assert.equal(run('conditionLabel(item)'), 'CIB');
assert.equal(run('tradePcValue(item)'), 20000);
assert.equal(offer({ ...line, source: 'pc', name: 'Example Game', platform: 'Nintendo Switch', category: 'game' }, 'cib')[0], 14400);
assert.equal(offer({ ...line, name: 'PS4 Controller', category: 'accessory' }, 'cib')[0], 14400);
console.log('Standard console CIB offers, edition exclusions, search, receipts and market references passed.');

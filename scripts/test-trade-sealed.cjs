'use strict';
const fs = require('node:fs'), vm = require('node:vm'), assert = require('node:assert/strict');
const ctx = vm.createContext({ console, localStorage: { getItem: () => null } });
const run = code => vm.runInContext(code, ctx);
run(fs.readFileSync('trade-in/app.js', 'utf8').replace(/\binit\(\);\s*$/, ''));
const { sets, products, sealedLine, priceLine, tradeSerialRequired, trade } = run(
  '({sets: SEALED_SETS, products: SEALED_PRODUCTS, sealedLine, priceLine, tradeSerialRequired, trade})'
);

// Buy List B9:H16 plus the packaging instructions in B7, cash / credit by tier.
const rates = [
  [['Play Deck'], 45, 55, 40, 50],
  [['Loose Booster Pack'], 50, 60, 45, 55],
  [['Blister', 'Multi-pack Blister', 'Mini Tin'], 55, 65, 50, 60],
  [['Booster Bundle', 'Full-Size Tin'], 60, 70, 55, 65],
  [['UPC', 'SPC'], 65, 75, 60, 70],
  [['Elite Trainer Box'], 70, 80, 65, 75],
  [['EX Box'], 65, 75, 60, 70],
  [['Booster Box'], 65, 75, 60, 70],
];
const preferred = ['151', '30th Celebration', 'Ascended Heroes', 'Black Bolt', 'Celebrations', 'Crown Zenith',
  'Destined Rivals', 'Evolving Skies', 'Paldean Fates', 'Prismatic Evolutions', 'Shrouded Fable', 'White Flare'];
assert.equal(new Set(sets.map(s => s.name)).size, 58);
assert.deepEqual(Array.from(sets.filter(s => s.tier === 'Preferred'), s => s.name).sort(), preferred);
assert.equal(products.length, 12);
for (const { name } of sets) {
  for (const [names, cash, credit, otherCash, otherCredit] of rates) {
    for (const product of names) {
      const line = sealedLine(name, product, 10000, 1);
      if (name === 'Flowing Fists') { assert.equal(line, null); continue; }
      const offer = priceLine(line);
      assert.equal(offer.cash, 100 * (preferred.includes(name) ? cash : otherCash), name + ' ' + product);
      assert.equal(offer.credit, 100 * (preferred.includes(name) ? credit : otherCredit), name + ' ' + product);
      assert.equal(tradeSerialRequired(line), false);
    }
  }
}
for (const args of [['Missing', 'UPC', 500, 1], ['151', 'Unknown', 500, 1], ['151', 'UPC', 0, 1],
  ['151', 'UPC', null, 1], ['151', 'UPC', 500, 0], ['151', 'UPC', 500, 1.5], ['151', 'UPC', 500, 10000]]) {
  assert.equal(sealedLine(...args), null);
}
const line = sealedLine('151', 'Elite Trainer Box', 9999, 2, 'Pokémon Center');
trade.lines = [line, { source: 'bulk', name: 'TCG bulk', category: 'other', qty: 1, bulkTotal: 500 }];
const totals = run('tradeTotals()');
assert.equal(totals.itemsCash, 6999 * 2 + 500);
assert.equal(totals.itemsCredit, 7999 * 2 + 500);
assert.equal(totals.credit, 16500);
assert.equal(run('tradePriceChartingTotal().total'), 0);
assert.match(run('tradeItems()[0].note'), /Preferred.*70%.*80%.*\$99\.99/);
assert.match(run('tradeItems()[0].name'), /151.*Elite Trainer Box.*Pokémon Center/);
const saved = JSON.parse(JSON.stringify(line));
products.find(p => p.name === 'Elite Trainer Box').preferred = 50;
assert.equal(priceLine(saved).cash, 6999);
assert.equal(priceLine({ ...saved, override: 5000 }).credit, 4000);
assert.equal(priceLine({ ...saved, cashOverride: 3500 }).credit, 4000);
assert.equal(priceLine({ ...saved, cashOverride: 3500, creditBonus: 20 }).credit, 4200);
console.log('Sealed Pokémon tiers, packages, quantities, overrides, mixed trades and snapshots passed.');

const { sealedBarcode, sealedMatches, sealedFresh } = run('({sealedBarcode, sealedMatches, sealedFresh})');
assert.equal(sealedBarcode('0820650853159'), '820650853159');
assert.equal(sealedBarcode('00820650853159'), '820650853159');
assert.equal(sealedBarcode('820650853158'), '');
assert.equal(sealedBarcode('000000000000'), '');
assert.equal(sealedFresh(1000, 1000 + 73 * 3600), false);
assert.equal(sealedFresh(1000, 1500), true);
const etb = { id: 503313, set: '151', name: '151 Elite Trainer Box', product: 'Elite Trainer Box',
  market: 5000, codes: ['820650853159'] };
const other = { ...etb, id: 1234, name: 'Shared code', market: null };
assert.equal(sealedMatches([etb, other], '', '820650853159', etb.id).length, 2);
assert.equal(sealedMatches([etb], '151 ETB', '', null)[0], etb);
assert.equal(sealedMatches([etb], '', '123456789012', etb.id)[0], etb);
assert.equal(sealedMatches([etb], '', '123456789012', null).length, 0);
assert.equal(sealedMatches([other], '', '123456789012', other.id).length, 0);
console.log('Sealed barcode checksums, shared codes, register fallback, search and freshness passed.');

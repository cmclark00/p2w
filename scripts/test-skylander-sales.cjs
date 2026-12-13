'use strict';
const fs = require('node:fs'), vm = require('node:vm'), assert = require('node:assert/strict');
const source = fs.readFileSync('trade-in/app.js', 'utf8').replace(/\binit\(\);\s*$/, '');
const product = { id: '1', 'product-name': 'Trigger Happy - Swap Force, Spring Time', 'console-name': 'Skylanders', 'new-price': 850, 'loose-price': 1288 };
const standard = { ...product, id: '2', 'product-name': 'Trigger Happy' };
const sale = (title, price, id = '123456789012') => ({ title, price, date: '2026-06-28', url: `https://www.ebay.com/itm/${id}` });
function engine(request) {
  const ctx = vm.createContext({ console, Date, setTimeout, clearTimeout, request, product,
    localStorage: { getItem: () => null, setItem() {} }, document: { querySelector: () => ({ addEventListener() {} }), addEventListener() {} } });
  vm.runInContext(source, ctx);
  return { ctx, run: (js) => vm.runInContext(js, ctx), fetch: (p = product) => { ctx.p = p; return vm.runInContext('fetchFloorProductSales(p, request)', ctx); } };
}
let checks = 0;
async function test(name, fn) { await fn(); checks++; console.log('PASS ' + name); }
(async () => {
  await test('New condition tags never set the Loose price on a related figure page', async () => {
    const tagged = sale('Skylanders Swap Force - Springtime Trigger Happy - Flocked Rare Chase (New)',47200);
    const e = engine((route,p) => route === 'pc/products' ? {products:[standard]} :
      {sales:{loose:String(p.id)==='2' ? [tagged] : []}});
    const flocked = {...product,'product-name':'Trigger Happy - Swap Force, Flocked'};
    const sold = await e.fetch(flocked);
    assert.equal(sold.sales.loose.length,0);
    assert.equal(sold.sales.new[0].price,47200);
    for (const suffix of ['(New)','[NEW]','- New!']) {
      e.ctx.title='Disney Infinity Mickey '+suffix;
      assert.equal(e.run("floorFigureSaleCondition({title},'loose')"),'new');
    }
    for (const title of ['Mickey Like-New','Mickey (New) opened', 'Mickey not new','New Super Mario Bros figure']) {
      e.ctx.title=title;
      assert.equal(e.run("floorFigureSaleCondition({title},'loose')"),'loose');
    }
  });
  await test('Flocked variants allow extra descriptions without accepting ordinary figures or bundles', () => {
    const e = engine();
    e.ctx.p = { ...product, 'product-name': 'Trigger Happy - Swap Force, Flocked' };
    const check = title => { e.ctx.title = title; return e.run('floorListingMismatch(title,p)'); };
    for (const title of ['Skylanders Swap Force FLOCKED PINK Springtime Trigger Happy RARE!',
      'SKYLANDERS SWAP FORCE SPRINGTIME TRIGGER HAPPY-*RARE FLOCKED*-FIGURE ONLY']) assert.equal(check(title), null, title);
    for (const suffix of ['Springtime Pink', 'Not Flocked', 'Flocked Legendary', 'Flocked Springtime and Spyro', 'Flocked Blue'])
      assert.ok(check('Skylanders Trigger Happy ' + suffix), suffix);
    assert.ok(check('Skylanders Springtime Flocked Spyro'));
    e.ctx.p = { ...product, 'product-name': 'Stump Smash - Flocked' };
    assert.equal(check('Skylanders White Flocked Stump Smash'), null);
    e.ctx.p = product;
    assert.ok(check('Skylanders Flocked Pink Springtime Trigger Happy'));
  });
  await test('Crystal Whirlwind screenshot uses finish aliases, marketing wording and correct conditions', () => {
    const e = engine();
    e.ctx.p = { ...product, 'product-name': 'Whirlwind - Crystal', 'loose-price': 21755 };
    const titles = [
      "Activision Skylanders Spyro's Adventure crystal clear whirlwind error box",
      '*Very Rare* Skylanders Crystal Clear Whirlwind Variant - VHTF',
      "Skylanders - Spyro's Adventure - Crystal Clear Whirlwind 🦄🐉 BNIFSP",
      "Skylanders - Spyro's Adv. - Crystal Clear Whirlwind 🦄🐉 New/Store Pk. Reglue",
      'Skylanders Spyros Adventure Crystal Clear Whirlwind In Box Very Rare Variant',
      'Skylanders Spyros Adventure Crystal Clear Whirlwind Very Rare Variant L@@K READ!',
    ];
    e.ctx.cur = { product: e.ctx.p, condition: 'loose', sales: { loose: titles.map((t, i) => sale(t, [160000, 80000, 48500, 38300, 30000, 16995][i], String(100000000000 + i))) } };
    const rows = e.run('floorSales(cur)');
    assert.match(rows.find(s => s.title === titles[0]).mismatch, /packaging/);
    assert.ok(!rows.some(s => s.title === titles[2]), 'factory-sealed abbreviation stays out of Loose');
    for (const title of titles.slice(1).filter(t => !t.includes('BNIFSP'))) assert.equal(rows.find(s => s.title === title).odd, false, title);
    assert.equal(e.run('floorResult(cur).r.price'), 80000);
    e.ctx.title = titles[2];
    assert.equal(e.run('floorListingMismatch(title,p)'), null, 'sealed listing has correct variant identity');
    assert.equal(e.run('floorFigureSaleCondition({title},"loose")'), 'new');
    assert.equal(e.run('floorOdd({title},"new",null,p)'), false);
    assert.equal(e.run('floorResult({...cur,condition:"new"}).r.price'), 48500);
    e.run('settings.floorPremiums=[{phrase:"Whirlwind",pct:10}]');
    assert.equal(e.run('floorResult(cur).r.price'), 88000, 'specific premium remains applied');
  });
  await test('variant identity is stable across generic seller descriptions and equivalent finish names', () => {
    const e = engine();
    const variants = [
      ['Whirlwind - Crystal', 'Crystal Clear Whirlwind'], ['Whirlwind - Clear', 'Crystal Whirlwind'],
      ['Bash - Crystal', 'Clear Bash'], ['Cynder - Giants, Glow in the Dark', 'Cynder GITD'],
      ['Trigger Happy - Swap Force, Spring Time', 'Springtime Trigger Happy'],
      ['Tree Rex - Gnarly', 'Gnarly Tree Rex'], ['Whirlwind - Giants, Polar, Series 2', 'Polar Whirlwind Series 2'],
    ];
    const descriptions = ['Very Rare', 'Special Rare Variant', 'Chase Variant', 'Exclusive Variant', 'Limited Edition', 'Special Edition', 'Rare Edition', 'Exclusive Edition', 'Collectible Edition', 'VHTF'];
    for (const [name, alias] of variants) for (const description of descriptions) {
      e.ctx.p = { ...product, 'product-name': name };
      e.ctx.title = `Skylanders ${alias} ${description}`;
      assert.equal(e.run('floorListingMismatch(title,p)'), null, e.ctx.title);
      assert.equal(e.run('floorAmazonMismatch({product:p,condition:"loose",amazon:{found:true,title}})'), null, 'Amazon: ' + e.ctx.title);
    }
    e.ctx.p = { ...product, 'product-name': 'Whirlwind - Crystal' };
    for (const title of ['Very Rare Whirlwind Variant', 'Polar Whirlwind Special Rare Variant', 'Crystal Clear Cynder Very Rare',
      'Crystal Clear Whirlwind Metallic Chase', 'Crystal Clear Whirlwind Series 2', 'Crystal Clear Whirlwind and Cynder',
      'Crystal Clear Whirlwind + Bash', 'Crystal Clear Whirlwind 3 pack', 'Crystal Clear Whirlwind Deluxe Edition',
      'Crystal Clear Whirlwind Preorder']) {
      e.ctx.title = title; assert.ok(e.run('floorListingMismatch(title,p)'), title);
    }
    e.ctx.title = 'Crystal Clear Whirlwind Metallic';
    assert.match(e.run('floorListingMismatch(title,p)'), /metallic/);
    e.ctx.title = 'Very Rare Whirlwind';
    assert.match(e.run('floorListingMismatch(title,p)'), /does not confirm.*clear/);
    e.ctx.p = { ...product, 'product-name': 'Whirlwind' }; e.ctx.title = 'Crystal Clear Whirlwind Rare';
    assert.ok(e.run('floorListingMismatch(title,p)'), 'standard figure cannot inherit rare finish sales');
  });
  await test('Crystal aliases recover misplaced sales and route BNIFSP to sealed without mixing variants', async () => {
    const p = { ...product, 'product-name': 'Whirlwind - Crystal' };
    const e = engine(async (route, params) => route === 'pc/products' ? { products: [{ ...p, id: '2', 'product-name': 'Whirlwind' }] }
      : { sales: String(params.id) === '1' ? {} : { loose: [
        sale('Skylanders Crystal Clear Whirlwind Very Rare Variant', 80000),
        sale('Skylanders Crystal Clear Whirlwind BNIFSP', 48500, '222222222222'),
        sale('Skylanders Polar Whirlwind Rare Variant', 90000, '333333333333'),
      ] } });
    const sold = await e.fetch(p);
    assert.equal(sold.sales.loose.length, 1); assert.equal(sold.sales.loose[0].price, 80000);
    assert.equal(sold.sales.new.length, 1); assert.equal(sold.sales.new[0].price, 48500);
    assert.equal(sold.sales.new[0].sourceCondition, 'loose');
  });
  await test('Sonic Boom glow singles stay eligible while the screenshot bundles stay excluded', () => {
    const e = engine();
    e.ctx.p = { ...product, 'product-name': 'Sonic Boom - Giants, Glow in the Dark', 'loose-price': 977 };
    const valid = [
      'Skylanders Giants Glow In The Dark Sonic Boom',
      'Skylanders Giants Glow in the Dark Sonic Boom Figure Chase Variant',
      'Skylanders Giants MIB Sonic Boom (Glow-in-the-Dark Walmart exclusive)',
      'Skylanders Giants Glow In The Dark Sonic Boom Complete In Box, Not Sealed',
      'Skylanders Giants Sonic Boom GITD Chase Figure',
      'Skylanders Giants Glow in Dark Sonic Boom Not Factory Sealed',
      'Sonic Boom Glow in the Dark with original registration card',
    ];
    const invalid = [
      'Skylanders Giants Rare Glow in Dark Figures Sonic Boom and Cynder',
      "Skylander's Giants Glow in the Dark Figures. Glow in Dark Cynder and Sonic Boom",
      "Skylander's Giants Bundle of 3 Glow in Dark Cynder, Sonic Boom and Cynder TESTED",
      'Sonic Boom Glow in the Dark & Cynder',
      'Sonic Boom Glow in the Dark with Cynder',
      'Skylanders Giants Sonic Boom Chase Variant',
      'Skylanders Giants Sonic Boom',
      'Skylanders Giants Glow in the Dark Cynder',
      'Sonic Boom Glow in the Dark Metallic Chase',
      'Sonic Boom Glow in the Dark Sealed',
      'Sonic Boom Glow in the Dark Box Only',
      'Sonic Boom Glow in the Dark Preorder',
    ];
    e.ctx.cur = { product: e.ctx.p, condition: 'loose', sales: { loose: [...valid, ...invalid].map((t, i) => sale(t, i < valid.length ? 2400 : 9000, String(100000000000 + i))) } };
    const rows = e.run('floorSales(cur)');
    for (const t of valid) assert.equal(rows.find(s => s.title === t).odd, false, t);
    for (const t of invalid) assert.notEqual(rows.find(s => s.title === t)?.odd, false, t);
    assert.equal(e.run('floorResult(cur).r.price'), 2500);
    e.ctx.title = valid[3];
    assert.equal(e.run('floorOdd({title}, "new", null, p)'), true, 'Not Sealed cannot price new figures');
    e.ctx.p = { ...product, 'product-name': 'Sonic Boom - Giants, Series 2' };
    e.ctx.title = 'Sonic Boom Series 2 Chase';
    assert.ok(e.run('floorListingMismatch(title,p)'), 'Generic chase cannot confirm an ordinary repose');
  });
  await test('used glow aliases are recovered from related pages without pairs or opened-as-new sales', async () => {
    const p = { ...product, 'product-name': 'Sonic Boom - Giants, Glow in the Dark' };
    const single = sale('Skylanders Sonic Boom Glow in Dark Chase Complete In Box Not Sealed', 2400);
    const e = engine(async (route, params) => route === 'pc/products'
      ? { products: [{ ...p, id: '2', 'product-name': 'Sonic Boom' }] }
      : { sales: String(params.id) === '1' ? {} : { loose: [single, sale('Sonic Boom GITD and Cynder', 9000, '222222222222')], new: [single] } });
    const result = await e.fetch(p);
    assert.equal(result.sales.loose.length, 1);
    assert.equal(result.sales.loose[0].price, 2400);
    assert.equal(result.sales.new.length, 0);
  });
  await test('chase is descriptive only when the named rare variant is confirmed', () => {
    const e = engine();
    for (const [name, title] of [
      ['Cynder - Giants, Glow in the Dark', 'Skylanders Cynder GITD Chase Variant'],
      ['Trigger Happy - Swap Force, Spring Time', 'Springtime Trigger Happy Chase Variant Not Sealed'],
      ['Bash - Crystal', 'Crystal Bash Chase Variant'],
    ]) {
      e.ctx.p = { ...product, 'product-name': name }; e.ctx.title = title;
      assert.equal(e.run('floorListingMismatch(title,p)'), null, title);
      assert.equal(e.run('floorOdd({title}, "loose", null, p)'), false, title);
    }
    e.ctx.p = { ...product, 'product-name': 'Bash' }; e.ctx.title = 'Bash Chase Variant';
    assert.ok(e.run('floorListingMismatch(title,p)'));
  });
  await test('special variants override low averages and saved common overrides', () => {
    const e = engine();
    for (const name of ['Trigger Happy - Swap Force, Spring Time', 'Springtime Trigger Happy', 'Trigger Happy - Power Blue', 'Hoot Loop - Enchanted', 'Bash - Crystal', 'Hex - Giants, Lightcore', 'Dive Clops - Eggcited', 'Pop Fizz - Love Potion', 'Whirlwind - Polar', 'Royal Double Trouble', 'Scarlet Ninjini', 'Molten Hot Dog', 'Tree Rex - Gnarly', 'Trigger Happy - E3, 2011']) {
      e.ctx.p = { ...product, 'product-name': name }; const g = e.run('floorToyGroup({product:p,condition:"new",toyGroup:"auto"})');
      assert.equal(g, 'rare', name);
      if (g === 'rare') assert.equal(e.run('floorResult({product:p,condition:"new",toyGroup:"common",typed:850,sales:{new:[]}}).r.price'), 2000);
    }
    e.ctx.p = { ...product, 'product-name': 'Bash - Unknown Finish' };
    assert.equal(e.run('floorToyGroup({product:p,condition:"new"})'), 'review');
    for (const name of ['Golden Queen - Imaginators', 'Dark Creation Crystal', 'Water Creation Crystal', 'Fright Rider - Giants', 'Trigger Happy - Series 2', 'Trigger Happy - Swap Force, Big Bang', 'Super Shot Stealth Elf - Superchargers']) {
      e.ctx.p = { ...product, 'product-name': name }; assert.equal(e.run('floorToyGroup({product:p,condition:"new"})'), 'common', name);
    }
  });
  await test('Springtime aliases and marketing edition are accepted, different characters and variants are not', () => {
    const e = engine();
    for (const title of ['Skylanders Swap Force SPRINGTIME TRIGGER HAPPY New', 'Trigger Happy Easter Spring Edition New', 'Springtime Trigger Happy Limited Edition Easter Variant No Gold No Glory']) {
      e.ctx.title = title; assert.equal(e.run('floorListingMismatch(title,product)'), null, title);
    }
    for (const title of ['Trigger Happy Legendary New', 'Trigger Happy Power Blue New', 'Trigger Happy New', 'Springtime Spyro New', 'Springtime Trigger Happy 3 pack', 'Springtime Trigger Happy 3-Pack', 'Springtime Trigger Happy Deluxe Edition', 'Springtime Trigger Happy preorder', 'Springtime Trigger Happy + Spyro bundle']) {
      e.ctx.title = title; assert.ok(e.run('floorListingMismatch(title,product)'), title);
    }
  });
  await test('recovers misplaced $39 Springtime new sale without sibling variants or other conditions', async () => {
    const calls = [], e = engine(async (route, p) => {
      calls.push([route, p]);
      if (route === 'pc/products') return { products: [standard, product, { ...standard, id: '3', 'product-name': 'Spyro' }, { ...standard, id: '4', 'console-name': 'Wii' }] };
      return { sales: String(p.id) === '1' ? { new: [sale('Springtime Trigger Happy New', 1200, '111111111111')] } : {
        new: [sale('Skylanders Swap Force SPRINGTIME TRIGGER HAPPY New', 3900), sale('Power Blue Trigger Happy New', 7400, '222222222222'), sale('Springtime Trigger Happy used', 9000, '333333333333')],
        loose: [sale('Springtime Trigger Happy', 1605, '444444444444')] } };
    });
    const sold = await e.fetch(); assert.equal(calls.length, 3); assert.equal(sold.sales.new.length, 2); assert.equal(sold.sales.loose.length, 1);
    e.ctx.sold = sold; assert.equal(e.run('floorResult({product,condition:"new",...sold}).r.price'), 4000);
    assert.equal(sold.sales.new[1].sourcePcId, '2'); assert.equal(sold.salesError, null);
  });
  await test('same listing across pages counts once, including eBay tracking URLs', async () => {
    const s = sale('Springtime Trigger Happy New', 3900);
    const e = engine(async (route, p) => route === 'pc/products' ? { products: [standard, standard] } : { sales: { new: [{ ...s, url: String(p.id) === '1' ? s.url : s.url + '?tracking=abc' }] } });
    const sold = await e.fetch(); assert.equal(sold.sales.new.length, 1); assert.equal(sold.salesSources.length, 2);
  });
  await test('related failures preserve evidence and visibly flag incomplete checks', async () => {
    const e = engine(async (route, p) => { if (route === 'pc/products') return { products: [standard] }; if (String(p.id) === '2') throw Error('Service unavailable'); return { sales: { new: [sale('Springtime Trigger Happy New', 3000)] } }; });
    const sold = await e.fetch(); assert.equal(sold.sales.new.length, 1); assert.match(sold.salesError, /Service unavailable/);
    e.ctx.sold = sold; assert.ok(e.run('floorResult({product,condition:"new",...sold}).b.checks.some(n=>n.includes("incomplete"))'));
  });
  await test('empty selected page can recover evidence; catalog failures cannot look complete', async () => {
    const e = engine(async (route, p) => route === 'pc/products' ? { products: [standard] } : { sales: String(p.id) === '1' ? {} : { new: [sale('Springtime Trigger Happy BNIB', 2999)] } });
    assert.equal((await e.fetch()).sales.new.length, 1);
    const failed = engine(async (route) => { if (route === 'pc/products') throw Error('Search unavailable'); return { sales: {} }; });
    assert.match((await failed.fetch()).salesError, /Search unavailable/);
  });
  await test('related lookup is bounded and reports omitted pages', async () => {
    let calls = 0;
    const e = engine(async (route) => { calls++; return route === 'pc/products' ? { products: Array.from({ length: 20 }, (_, i) => ({ ...standard, id: String(i + 2) })) } : { sales: {} }; });
    assert.match((await e.fetch()).salesError, /sixteen/); assert.equal(calls, 18);
  });
  await test('Infinity retains its existing single-entry lookup', async () => {
    const e = engine(async (route) => { assert.equal(route, 'pc/sales'); return { sales: { new: [sale('Example', 2000)] } }; });
    const r = await e.fetch({ ...product, 'console-name': 'Disney Infinity' }); assert.equal(r.sales.new.length, 1); assert.equal(r.salesNotes.length, 0);
  });
  await test('every figure line normalizes CIB during fetch and keeps original condition provenance', async () => {
    const used = sale('Bash Complete In Box Not Sealed', 2200);
    for (const system of ['Skylanders', 'Disney Infinity', 'Amiibo', 'Lego Dimensions', 'Starlink']) {
      const e = engine(async (route) => route === 'pc/products' ? { products: [] } : { sales: {
        loose: [used], cib: [{ ...used, url: used.url + '?tracking=1' }, sale('Bash with original box', 2400, '222222222222')],
        new: [sale('Bash CIB sealed', 9000, '333333333333'), sale('Bash opened blister', 2500, '444444444444')],
      } });
      const result = await e.fetch({ ...product, 'product-name': 'Bash', 'console-name': system });
      assert.equal(result.sales.loose.length, 3, system);
      assert.equal(result.sales.cib.length, 0, system);
      assert.equal(result.sales.new.length, 1, system);
      assert.equal(result.sales.loose.find(s => s.price === 2400).sourceCondition, 'cib');
      assert.equal(result.sales.loose.find(s => s.price === 2500).sourceCondition, 'new');
    }
  });
  await test('GameStop link comes only from the selected catalog entry', async () => {
    const own = 'https://www.gamestop.com/products/springtime/123.html';
    const sibling = 'https://www.gamestop.com/products/standard/456.html';
    for (const selectedLink of [own, null]) {
      const e = engine(async (route, p) => route === 'pc/products' ? { products: [standard] }
        : { sales: {}, gamestopUrl: String(p.id) === '1' ? selectedLink : sibling });
      assert.equal((await e.fetch()).gamestopUrl, selectedLink);
    }
    const ordinary = engine(async () => ({ sales: {}, gamestopUrl: own }));
    assert.equal((await ordinary.fetch({ ...product, 'console-name': 'Playstation 3' })).gamestopUrl, own);
  });
  console.log(`${checks} Skylander sales checks passed.`);
})().catch((e) => { console.error(e); process.exitCode = 1; });

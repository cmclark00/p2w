'use strict';
const fs = require('node:fs'), vm = require('node:vm'), assert = require('node:assert/strict');
const source = fs.readFileSync('trade-in/app.js', 'utf8').replace(/\binit\(\);\s*$/, '');
const variant = { id: '1', 'product-name': 'Example Game [Special Edition]', 'console-name': 'Playstation 4', 'cib-price': 2000, 'gamestop-price': 0 };
const base = { ...variant, id: '2', 'product-name': 'Example Game', 'cib-price': 2500 };
const collector = { ...variant, id: '3', 'product-name': 'Example Game [Collectors Edition]' };
const foreign = { ...base, id: '4', 'console-name': 'PAL Playstation 4' };
const sale = (id, title, price) => ({ title, price, date: '2026-10-20', url: `https://www.ebay.com/itm/${id}` });
function engine(request) {
  const ctx = vm.createContext({ console, Date, URL, setTimeout, clearTimeout, request, variant, base,
    localStorage: { getItem: () => null, setItem() {} }, document: { querySelector: () => ({ addEventListener() {} }), addEventListener() {} } });
  vm.runInContext(fs.readFileSync('trade-in/dead-games.js', 'utf8'), ctx);
  vm.runInContext(source, ctx);
  return { ctx, run: js => vm.runInContext(js, ctx), fetch: () => vm.runInContext('fetchFloorProductSales(variant, request)', ctx) };
}
(async () => {
  for (const selected of [0,1]) {
    const pages=['Resident Evil 4','Resident Evil 4 Remake'].map((name,i)=>({
      id:i?'4653773':'36795','product-name':name,'console-name':'Playstation 4',
      'release-date':i?'2023-03-24':'2016-08-30','cib-price':i?1900:1487
    }));
    const requests=[];
    const e=engine(async(route,params)=>{
      if(route==='pc/products'){
        assert.equal(params.q,'Resident Evil 4 playstation 4');
        return {products:pages};
      }
      assert.equal(route,'pc/sales');
      requests.push(params.id);
      return {sales:{cib:[]}};
    });
    e.ctx.target=pages[selected];
    await e.run('fetchFloorGameSales(target,request)');
    assert.equal(pages[selected].hasRemakeSibling,true);
    assert.deepEqual(requests,[pages[selected].id],'Sibling discovery must never combine different games');
  }
  {
    const target = {id:'50','product-name':'Baten Kaitos','console-name':'Gamecube'};
    const sibling = {...target,id:'51','product-name':'Baten Kaitos Origins'};
    const title = 'Baten Kaitos Origins GameCube CIB';
    const requests = [];
    const e = engine(async (route,params) => {
      requests.push(route);
      if (route === 'pc/products') return {products:[target,sibling]};
      assert.equal(params.id,target.id);
      return {sales:{cib:[]}};
    });
    Object.assign(e.ctx,{target,title});
    assert.equal(e.run("floorListingMismatch(title,target,'',true)"),null);
    await e.run('fetchFloorGameSales(target,request)');
    assert.deepEqual(requests,['pc/products','pc/sales']);
    assert.match(e.run("floorListingMismatch(title,target,'',true)"),/listed separately/);
    assert.equal(e.run("floorListingMismatch('Baten Kaitos Eternal Wings and the Lost Ocean GameCube',target)"), null);
  }
  const thunder=engine(async()=>{throw Error('unexpected request');});
  thunder.ctx.target={'product-name':'Thunder Force V','console-name':'Playstation','cib-price':12000};
  for (const title of [
    'Thunder Force V: Perfect System (Sony PlayStation 1, 1998) Complete!',
    'Thunder Force V Perfect System PS1 Complete CIB Working Designs Shooter Game',
    'Thunder Force V: Perfect System Complete CIB PlayStation 1 PS1 ABSOLUTE MINT!!!',
    'Working Designs Thunder Force V: Perfect System (PS1) 1998 NTSC-U/C 1 Player',
    'Thunder Force 5 Perfect System PS1 CIB',
    'Thunder Force V (Sony PlayStation 1 PS1, 1998)'
  ]) {
    thunder.ctx.title=title;
    assert.equal(thunder.run('floorListingMismatch(title,target)'),null,title);
  }
  for (const title of [
    'Thunder Force V Perfect System Sega Saturn',
    'Thunder Force V Perfect System PS1 Japan Import',
    'Thunder Force IV PS1',
    'Thunder Force V Perfect System & Thunder Force IV PS1',
    'Thunder Force V Perfect System PS1 with Strategy Guide',
    'Thunder Force V (Sony PlayStation 1 PS1, 1998) GAME ONLY UNTESTED',
    'Thunder Force V Perfect System PS1 CIB Complete -untested'
  ]) {
    thunder.ctx.title=title;
    assert.ok(thunder.run('floorListingMismatch(title,target)'),title);
  }
  assert.equal(thunder.run('floorGameFaultMismatch("Thunder Force V PS1 CIB tested working, not untested",target)'),null);
  assert.equal(thunder.run('floorKnownGameTitle("Thunder Force V Perfect System",{...target,"console-name":"Sega Saturn"})'),'Thunder Force V Perfect System');
  thunder.run(`sample={product:target,condition:'cib',sales:{cib:[]},directEbay:{result:{state:'ready',sales:[{id:'123456789099',title:'Thunder Force V (Sony PlayStation 1 PS1, 1998) GAME ONLY UNTESTED',price:3999,shipping:599,conditionText:'Pre-Owned',state:'sold',date:new Date().toISOString().slice(0,10)}]}}}`);
  assert.ok(thunder.run('floorSales(sample)[0].odd'),'A used-condition override cannot admit an untested game');
  assert.equal(thunder.run('floorSaleGroup(floorSales(sample)[0])'),'condition','Untested evidence belongs under condition exclusions');
  for (const system of ['Playstation','Playstation 1','Playstation 2','PS1','PS2','PSX','PAL Playstation','JP Playstation 2']) {
    const independent = engine(async () => { throw Error('unexpected request'); });
    independent.ctx.copy = {...variant,'console-name':system};
    assert.equal(independent.run('floorStandardGame(copy)'),null,system);
    independent.run('current={product:copy,condition:"cib",sales:{cib:[{title:"Example Game Special Edition",price:2000}]},standardGame:{product:{...copy,"product-name":"Example Game"},sales:{cib:[{title:"Example Game",price:9000}]}},amazon:{found:false,standard:{found:true,title:"Example Game",lowest:9000}}}');
    assert.equal(independent.run('floorResult(current).r.price'),2000,'cached standard evidence cannot raise '+system);
    independent.run('settings.floorPremiums=[{phrase:"Example Game",pct:20}]');
    assert.equal(independent.run('floorResult(current).r.price'),2500,'premium still applies on '+system);
  }
  const psReprint = {...variant,'console-name':'Playstation 2','product-name':'Example Game [Greatest Hits]'};
  const psOriginal = {...base,'console-name':'Playstation 2'};
  const independent = engine(async (route,params) => {
    if (route==='pc/products') return {products:[psReprint,psOriginal]};
    if (route==='pc/product') throw Error('must not fetch a standard price floor');
    return {sales:{cib:params.id==='1'?[]:[sale('123456789050','Example Game Greatest Hits PS2 CIB',2000),sale('123456789051','Example Game PS2 CIB',9000)]}};
  });
  independent.ctx.psReprint=psReprint;
  const isolated=await independent.run('fetchFloorProductSales(psReprint,request)');
  assert.equal(isolated.standardGame,null);
  assert.equal(isolated.sales.cib.length,1,'still recovers matching edition sales');
  assert.equal(isolated.sales.cib[0].price,2000,'standard black-label sale stays separate');
  const recovered = sale('123456789012', 'Example Game Special Edition PS4 CIB', 2200);
  const standard = sale('123456789013', 'Example Game PS4 CIB', 2500);
  const calls = [];
  const e = engine(async (route, params) => {
    calls.push([route, params]);
    if (route === 'pc/products') return { products: [variant, base, collector, foreign,
      { ...base, id: '8', 'product-name': 'Example Game 2' }, { ...base, id: '9', 'console-name': 'Playstation 5' }] };
    if (route === 'pc/product') return base;
    if (route === 'pc/sales') return { gamestopUrl: null, sales: { cib: params.id === '1' ? [sale('123456789014', 'Example Game Special Edition PS4 CIB', 2000)]
      : params.id === '2' ? [standard, recovered]
      : params.id === '3' ? [recovered, sale('123456789015', 'Example Game Collectors Edition PS4 CIB', 90000)]
      : [sale('123456789016', 'Example Game PS4 CIB PAL', 99900), sale('123456789017', 'Example Game PS4 CIB', 80000), sale('123456789018', 'Example Game Special Edition PS4 CIB USA ESRB', 2300)],
      new: [sale('123456789019', 'Example Game PS4 opened used', 99900)] } };
    throw Error(route);
  });
  const sold = await e.fetch();
  e.run('bonus={...variant,"product-name":"Example Game [With Bonus Content]"}');
  assert.equal(e.run('floorListingMismatch("Example Game PS4 With Bonus Content CIB",bonus)'), null);
  assert.ok(e.run('floorListingMismatch("Example Game PS4 With Bonus Content CIB",base)'));
  assert.ok(e.run('floorListingMismatch("Example Game PS4 CIB",bonus)'));
  assert.ok(e.run('floorListingMismatch("Example Game PS4 With Bonus Content + Controller CIB",bonus)'));
  assert.equal(sold.sales.cib.filter(s => s.url === recovered.url).length, 1);
  assert.ok(sold.sales.cib.some(s => s.price === 2300 && s.recovered));
  assert.ok(!sold.sales.cib.some(s => s.price >= 80000));
  assert.ok(!sold.standardGame.sales.cib.some(s => s.price >= 80000));
  assert.equal(calls.filter(([r]) => r === 'pc/sales').length, 4);
  e.ctx.sold = sold;
  e.run('example = {product:variant,condition:"cib",...sold,amazon:{found:false,standard:{found:false}}}');
  let result = e.run('floorResult(example)');
  assert.equal(result.b.from, 'standard'); assert.equal(result.b.basis, 2500); assert.equal(result.r.price, 2500);
  assert.ok(e.run('floorStandardHtml(floorBasis(example))').includes('Standard game'));
  e.run('settings.floorPremiums = [{phrase:"Example Game",pct:20}]');
  assert.equal(e.run('floorResult(example).r.price'), 3000);
  e.run('settings.floorPremiums = [{phrase:"Example Game",pct:-20}]');
  assert.equal(e.run('floorResult(example).r.price'), 2000, 'specific discounts outrank baseline');
  e.run('settings.floorPremiums = []');
  assert.equal(e.run('floorResult({...example, manualMissing:true}).r.price'), 2000);
  assert.equal(e.run('floorResult({...example, typed:1000}).r.price'), 1000);
  e.run('example.sales.cib.push({title:"Example Game Special Edition PS4 CIB",price:3000})');
  assert.equal(e.run('floorResult(example).r.price'), 3000, 'higher variant keeps its value');
  e.run('example.condition="loose"');
  assert.equal(e.run('floorResult(example).b.basis'), null, 'CIB cannot supply loose evidence');

  const failed = engine(async (route) => { if (route === 'pc/products') throw Error('catalog offline'); return { sales: { cib: [standard] } }; });
  const partial = await failed.fetch();
  assert.match(partial.salesError, /catalog offline/);
  assert.equal(partial.sales.cib.length, 1, 'selected page survives failed related search');

  e.run('example={product:variant,condition:"cib",sales:{cib:[{title:"Example Game Special Edition PS4 CIB",price:2000}]},standardGame:{product:base,sales:{cib:[{title:"Example Game PS4 CIB",price:2500}]}},amazon:{found:false,standard:{found:true,title:"Example Game PS4",offers:[{price:3000,sub:"very_good"}]}}}');
  assert.equal(e.run('floorResult(example).r.price'), 3000, 'base Amazon can set variant floor');
  e.run('example.standardGame.product={...base,"gamestop-price":4000}; example.standardGame.gamestopStock={state:"out",title:"Example Game PS4"}');
  assert.equal(e.run('floorResult(example).r.price'), 3000, 'out-of-stock base GameStop does not set floor');
  e.run('example.standardGame.gamestopStock={state:"in",title:"Example Game PS4"}');
  assert.equal(e.run('floorResult(example).r.price'), 4000);
  e.run('example.standardGame.product={...base,"cib-price":30000}; example.standardGame.sales.cib[0].price=45000; example.amazon.standard.offers[0].price=70000');
  assert.equal(e.run('floorResult(example).r.price'), 45000, 'high-value Amazon protection survives base comparison');
  const cod = { ...base, id: '100', 'product-name': 'Call of Duty WWII' };
  const valor = { ...cod, id: '101', 'product-name': 'Call of Duty WWII [Valor Collection]' };
  const collectionSale = sale('123456789022', 'Call of Duty WWII Valor Collection Valor Great Condition PS4 Playstation 4', 10000);
  const baseSale = sale('123456789023', 'Call of Duty WWII PS4 CIB', 1200);
  const collections = engine(async (route, params) => {
    if (route === 'pc/products') return { products: [cod, valor] };
    if (route === 'pc/product') return cod;
    return { sales: { cib: params.id === '100' ? [baseSale] : [collectionSale, baseSale] } };
  });
  collections.ctx.cod = cod; collections.ctx.valor = valor;
  const baseEvidence = await collections.run('fetchFloorProductSales(cod,request)');
  assert.equal(baseEvidence.sales.cib.length, 1, 'Valor sales cannot be recovered into standard game');
  assert.equal(baseEvidence.sales.cib[0].price, 1200);
  const valorEvidence = await collections.run('fetchFloorProductSales(valor,request)');
  assert.ok(valorEvidence.sales.cib.some(s => s.price === 10000), 'selected Valor retains its own sales');
  assert.equal(valorEvidence.standardGame.sales.cib.length, 1, 'Valor cannot contaminate its standard-game floor');
  assert.equal(valorEvidence.standardGame.sales.cib[0].price, 1200);
  const zelda = { ...base, id: '200', 'product-name': 'Zelda Link to the Past', 'console-name': 'GameBoy Advance' };
  const choice = { ...zelda, id: '201', 'product-name': "Zelda Link to the Past [Player's Choice]" };
  const fourSwords = sale('123456789024', 'Legend of Zelda: A Link to the Past/Four Swords GBA', 5939);
  const gba = engine(async route => route === 'pc/products' ? { products: [zelda, choice] }
    : { sales: { loose: [fourSwords, sale('123456789025', "Zelda Link to the Past Four Swords Player's Choice GBA", 9900)] } });
  gba.ctx.zelda = zelda;
  const recoveredGba = await gba.run('fetchFloorProductSales(zelda, async (route, params) => route === "pc/sales" && params.id === "200" ? {sales:{}} : request(route,params))');
  assert.equal(recoveredGba.sales.loose.length, 1);
  assert.equal(recoveredGba.sales.loose[0].price, 5939);
  assert.equal(recoveredGba.sales.loose[0].recovered, true, 'GBA alias also recovers matching sales from sibling entries');
  const pal = {...base,id:'300','product-name':'Farming Simulator 22','console-name':'PAL Xbox Series X'};
  const usa = {...pal,id:'301','console-name':'Xbox Series X'};
  const ordinary = sale('123456789030','Farming Simulator 22 Xbox Series X CIB',2800);
  const conflicting = sale('123456789031','Farming Simulator 22 Xbox Series X CIB USA ESRB',2900);
  const recoveredPal = sale('123456789032','Farming Simulator 22 Xbox Series X CIB PAL',2700);
  const palEngine = engine(async (route,params) => route === 'pc/products' ? {products:[pal,usa]} :
    {sales:{cib:params.id==='300'?[ordinary,conflicting]:[sale('123456789033',ordinary.title,3100),recoveredPal]}});
  palEngine.ctx.pal=pal;
  const palEvidence=await palEngine.run('fetchFloorProductSales(pal,request)');
  assert.equal(palEvidence.sales.cib.length,3,'unmarked US catalog sale is not recovered');
  assert.equal(palEvidence.sales.cib[0].sourcePcConsole,'PAL Xbox Series X');
  palEngine.ctx.palEvidence=palEvidence;
  const palRows=palEngine.run('floorSales({product:pal,condition:"cib",...palEvidence})');
  assert.equal(palRows.find(r=>r.price===2800).odd,false,'same PAL page supports omitted region');
  assert.equal(palRows.find(r=>r.price===2900).odd,true,'US title overrides incorrect PAL filing');
  assert.equal(palRows.find(r=>r.price===2700).odd,false,'explicit PAL title recovers across regions');
  console.log('Game evidence passed: related sales, duplicates, region/platform/edition/collection filters, GBA title aliases, standard minimum, Amazon/GameStop, premiums, deductions, conditions and failures.');
})().catch(err => { console.error(err); process.exitCode = 1; });

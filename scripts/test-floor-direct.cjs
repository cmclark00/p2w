'use strict';
const fs = require('node:fs'), vm = require('node:vm'), assert = require('node:assert/strict');
const pending = () => { let resolve; const promise = new Promise(r => resolve = r); return { promise, resolve }; };
const tick = () => new Promise(r => setTimeout(r, 5));
const nodes = new Map();
const storage = new Map([['p2w-scan-queue', JSON.stringify([{product:{id:'old-black-ops'}}])]]);
const ctx = vm.createContext({ console, Date, URL, URLSearchParams, AbortController, AbortSignal, setTimeout, clearTimeout,
  localStorage: { getItem:k=>storage.get(k)||null, setItem:(k,v)=>storage.set(k,v) },
  document: {querySelector:s=>{if(!nodes.has(s))nodes.set(s,{innerHTML:'',value:'',focus(){},addEventListener(){}});return nodes.get(s);},addEventListener(){}},
});
vm.runInContext(fs.readFileSync('trade-in/app.js','utf8').replace(/\binit\(\);\s*$/, ''),ctx);
const run = s => vm.runInContext(s,ctx);
const product = id => ({id,'product-name':'Example Game '+id,'console-name':'PSP','cib-price':2999,'gamestop-price':0});
(async()=>{
  const first=pending(), second=pending(), calls=[];
  ctx.a=product('1');ctx.b=product('2');
  ctx.lookup=async p=>{calls.push(p.id);return p.id==='1'?first.promise:second.promise;};
  run(`tokenSet=false;amazonSet=false;renderFloorPricer=()=>{};
    pcReadRequest=async()=>({sales:{cib:[]},barcodes:[]});
    fetchFloorProductSales=lookup;loadFloorGameStopStock=()=>{};
    pickFloorGame(a);pickFloorGame(b);`);
  assert.deepEqual(calls,['1','2'],'New game starts immediately without waiting for prior research');
  assert.equal(run('floorCur.product.id'),'2');
  second.resolve({sales:{cib:[{title:'Second game',price:2200}]}});await tick();
  first.resolve({sales:{cib:[{title:'Old game',price:9900}]}});await tick();
  assert.equal(run('floorCur.sales.cib[0].price'),2200,'Late old-game results cannot overwrite the current item');

  const oldScan=pending(),newScan=pending();
  ctx.barcode=code=>code==='11111111'?oldScan.promise:newScan.promise;
  run('PC.byUpc=barcode;floorScanUpc("11111111");floorScanUpc("22222222");');
  newScan.resolve(ctx.b);await tick();oldScan.resolve(ctx.a);await tick();
  assert.equal(run('floorCur.product.id'),'2','Latest scan wins even when barcode responses arrive out of order');

  ctx.quickCalls=[];ctx.researchCalls=[];
  run(`fetchFloorQuickSales=async p=>{quickCalls.push(p.id);return {sales:{cib:[{price:1400}]}}};
    loadFloorSales=async p=>{researchCalls.push(p.id)};
    pickFloorGame({...a,'cib-price':1000});`);
  await tick();assert.deepEqual(Array.from(ctx.quickCalls),['1']);assert.equal(ctx.researchCalls.length,0);
  run(`onFloorPricerClick({target:{closest:s=>s==='[data-floor-act]'?{dataset:{floorAct:'research'}}:null}});`);
  assert.deepEqual(Array.from(ctx.researchCalls),['1'],'Research button still upgrades a quick price to full checks');
  run(`refreshFloorHelperStatus=()=>{};renderFloorList=()=>{};renderFulcrum=()=>{};loadFloorSessions=()=>{};showFloor();`);
  assert.deepEqual(Array.from(ctx.researchCalls),['1'],'Opening Floor Pricing never replays the old saved scan queue');
  assert.doesNotMatch(fs.readFileSync('trade-in/index.html','utf8'),/floor-queue\.js|floorQueueDock/);
  // An unreviewed CIB sale must not inflate New just because staff opened New first.
  run('floorCur=null; floorAiSet=true;');
  for (const [name,guide] of [['LittleBigPlanet',1499],['Killzone Shadow Fall',1500]]) {
    const high=name+' CIB Complete Read', gate=pending(), requests=[];
    const date=new Date().toISOString().slice(0,10);
    const sales={new:[{title:name+' Brand New Sealed',price:1599,date}],
      cib:[{title:high,price:2199,date},{title:name+' CIB Complete',price:1200,date}]};
    ctx.testCard={product:{id:'123','product-name':name,'console-name':guide===1499?'Playstation 3':'Playstation 4',
      'new-price':2000,'cib-price':guide},condition:'new',typed:null,pick:null,quickPricingEnabled:true,sales,quickSales:{sales}};
    ctx.mockReview=async(route,{body})=>{
      assert.equal(route,'floor/ai-price');
      requests.push(body.condition);
      return body.condition==='new'?{excluded:[]}:gate.promise;
    };
    run('api=mockReview; floorMarketWindow(testCard)');
    const both=run('runFloorTitleChecks(testCard)');
    run('runFloorTitleChecks(testCard)');
    await tick();
    assert.deepEqual(requests,['new','cib']);
    assert.equal(run('floorResult(testCard).b.cibWaiting'),true);
    assert.equal(run('floorResult(testCard).r'),null);
    const excluded=[{index:0,reason:'Test mismatch',quote:high}];
    if (guide===1499) {
      assert.equal(run('expireFloorMarket(testCard,testCard.marketWindow)'),true);
      assert.equal(run('floorResult(testCard).b.cibReview'),true);
      ctx.mockReview=async()=>({excluded:[]});
      run('api=mockReview;retryFloorMarket(testCard)');
      await tick();
      assert.equal(run('floorResult(testCard).r.cibFloor'),2000,'approved higher CIB wins');
      gate.resolve({excluded});await both;
      assert.equal(run('floorResult(testCard).r.price'),2000,'late exclusion ignored after retry');
    } else {
      gate.resolve({excluded});await both;
      assert.equal(run('floorResult(testCard).r.price'),1500,'excluded higher CIB does not raise New');
    }
    run('testCard.marketWindow.ebayController.abort();testCard.aiReviews={};testCard.typed=1234;api=mockReview');
    ctx.mockReview=async()=>{requests.push('unexpected');return {excluded:[]};};
    run('api=mockReview');
    const callsBefore=requests.length;
    await run('runFloorTitleChecks(testCard)');
    await run('testCard.typed=null;floorAiSet=false;runFloorTitleChecks(testCard)');
    assert.equal(requests.length,callsBefore);
    run('floorAiSet=true');
  }
  console.log('PASS direct pricing: immediate research, stale response isolation, latest scan, research button, no saved-queue replay');
})().catch(error=>{console.error(error);process.exitCode=1;});

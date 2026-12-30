'use strict';
const fs = require('node:fs'), vm = require('node:vm'), assert = require('node:assert/strict');
const source = fs.readFileSync('trade-in/app.js', 'utf8').replace(/\binit\(\);\s*$/, '');
const product = { id: '1', 'product-name': 'Example Game', 'console-name': 'Playstation 4', 'cib-price': 2000, 'gamestop-price': 1000 };
const sale = { title: 'Example Game PS4 CIB', price: 2500, url: 'https://www.ebay.com/itm/123456789012' };
const deferred = () => { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; };
const tick = () => new Promise(setImmediate);
function engine(request) {
  const elements = new Map();
  const element = s => { if (!elements.has(s)) elements.set(s, { innerHTML: '', addEventListener() {} }); return elements.get(s); };
  const ctx = vm.createContext({ console, Date, URL, URLSearchParams, AbortSignal, setTimeout, clearTimeout, product, sale,
    fetch: async url => { const q = new URL(url, 'https://example.test/').searchParams; const route = q.get('route'); q.delete('route');
      const data = await request(route, Object.fromEntries(q)); return { ok: true, status: 200, json: async () => data }; },
    localStorage: { getItem: () => null, setItem() {} }, document: { querySelector: element, addEventListener() {} } });
  vm.runInContext(fs.readFileSync('trade-in/dead-games.js', 'utf8'), ctx);
  vm.runInContext(source, ctx);
  return { ctx, element, run: js => vm.runInContext(js, ctx) };
}
(async () => {
  // A grade change reuses the product card. Its previous recovery may
  // still be pending or already spent, but the next grade gets one try.
  for(const [name,system,done] of [['Tekken 4','Playstation 2',false],['Blood Omen Legacy of Kain','Playstation',true]]) {
    const e=engine(()=>{throw Error('No live requests');});
    e.ctx.game={...product,'product-name':name,'console-name':system};
    e.run(`
      const helper={}, callbacks=[], renders=[];
      const fail=()=>({condition:floorCur.condition,result:{state:'unknown',issues:[{code:'service-error'}]}});
      floorCur={product:game,condition:'cib',marketWindow:{condition:'cib'},typed:null,pick:null};
      floorCur.directEbay=fail();
      floorSearchPauses.set(helper,{until:Date.now()+8000});
      setTimeout=(fn,ms)=>{callbacks.push(fn);};
      renderFloorPricer=()=>{};
      const selectTestGrade=grade=>onFloorPricerClick({target:{closest:s=>s==='[data-floor-cond]'?{dataset:{floorCond:grade}}:null}});
      const schedule=()=>floorScheduleEbayRecovery(floorCur,helper,()=>renders.push(floorCur.condition));
      const fire=i=>{floorSearchPauses.get(helper).until=Date.now()-1;callbacks[i]();};
    `);
    assert.equal(e.run('schedule()'),true);
    if(done)e.run('fire(0)');
    e.run("selectTestGrade('loose');floorCur.marketWindow={condition:'loose'};floorCur.directEbay=fail()");
    assert.equal(e.run('schedule()'),true,'Previous grade must not suppress recovery for '+name);
    assert.equal(e.run('callbacks.length'),2);
    if(!done)e.run('fire(0)');
    assert.equal(e.run('floorCur.directEbay.condition'),'loose','Stale timer leaves selected grade alone');
    e.run('fire(1)');
    assert.equal(e.run('renders.join()'),done?'cib,loose':'loose');
    e.run(`const proof={results:{a:{state:'sold'},b:{state:'offer'}}},active={running:true};
      Object.assign(floorCur,{ebayChecks:proof,targetedEbay:active,typed:2700,standardGame:{ebayChecks:proof}});
      selectTestGrade('loose')`);
    assert.equal(e.run('floorCur.ebayChecks===proof && floorCur.standardGame.ebayChecks===proof'),true);
    assert.equal(e.run('floorCur.targetedEbay===active && floorCur.typed===2700'),true);
    e.run("floorCur.typed=null;floorCur.directEbay=fail()");
    assert.equal(e.run('schedule()'),false,'Repeated click on same grade cannot restart recovery');
    e.run("selectTestGrade('cib')");
    assert.equal(e.run('floorCur.ebayChecks===null && floorCur.targetedEbay===null && floorCur.standardGame.ebayChecks===null'),true);
  }
  {
    const market = engine(() => { throw Error('No network expected'); });
    market.ctx.AbortController = AbortController;
    market.run(`amazonSet=true; settings.floorPremiums=[{phrase:'Example Game',pct:10}];
      floorCur={product,condition:'cib',typed:null,pick:null,amazon:{loading:true},gamestopStock:{state:'loading'},
        sales:{cib:[sale,{...sale,price:3800,url:'https://www.ebay.com/itm/123456789013'}]},
        directEbay:{loading:true,condition:'cib'}, targetedEbay:{running:true},
        ebayChecks:{results:{'123456789012':{state:'sold',price:2500},'123456789013':{state:'pending'}}}};
      const win=floorMarketWindow(floorCur), stale=floorCur.directEbay;
      renderFloorPricer();`);
    assert.equal(market.run('win.retry'),false);
    assert.equal(market.run('floorResult(floorCur).b.waiting'),true);
    assert.equal(market.run('expireFloorMarket(floorCur,win)'),true);
    market.run("stale.result={state:'ready',sales:[]};renderFloorPricer()");
    assert.equal(market.run('win.controller.signal.aborted'),true);
    assert.equal(market.run('win.ebayController.signal.aborted'),true,'Deadline also withdraws active and queued eBay reads');
    assert.equal(market.run('floorCur.directEbay.result.partial'),true);
    assert.equal(market.run('floorResult(floorCur).b.basis'),2500);
    assert.equal(market.run('floorResult(floorCur).r.price'),3000,'premium and rounding on verified sale');
    assert.match(market.element('#floorPricer').innerHTML,/Retry unfinished checks/);
    assert.doesNotMatch(market.element('#floorPricer').innerHTML,/data-floor-act="add" disabled/);
    market.run("amazonSet=false;retryFloorMarket(floorCur)");
    assert.equal(market.run('floorCur.marketWindow.retry'),true);
    assert.equal(market.run('floorCur.marketWindow.ebayController.signal.aborted'),false);
    assert.equal(market.run('expireFloorMarket(floorCur,win)'),false);
    assert.equal(market.run("floorCur.ebayChecks.results['123456789012'].state"),'sold');
    assert.equal(market.run("floorCur.condition='loose';expireFloorMarket(floorCur,floorCur.marketWindow)"),false);
    market.run(`
      const directRow={...sale,id:'123456789012',shipping:500,state:'sold',conditionText:'Pre-Owned',date:new Date().toISOString().slice(0,10)};
      const comparison={condition:'cib',product,sales:{cib:[]},amazon:{found:false},ebayChecks:{results:{123456789012:{state:'sold',price:2500}}},
        directEbay:{loading:true,result:{state:'ready',sales:[]},standard:{result:{state:'ready',sales:[directRow]}},
          shortSearch:{sales:[directRow],pending:false}}};
      const comparisonWin=floorMarketWindow(comparison);
    `);
    assert.equal(market.run('expireFloorMarket(comparison,comparisonWin)'),true);
    assert.equal(market.run('comparison.directEbay.standard.result.sales[0].shipping'),500);
    assert.equal(market.run('floorSales(comparison)[0].price'),3000,'A confirmed short-search row retains delivery after deadline');
    assert.equal(market.run('floorSales(comparison)[0].verification.state'),'sold');
    console.log('PASS market deadline, stale responses, verified fallback, premiums and manual retry');
  }
  {
    const market=engine(()=>{throw Error('No network expected');});
    const timers=new Set();
    market.ctx.AbortController=AbortController;
    market.ctx.setTimeout=(fn,ms)=>{ const job={fn,ms};timers.add(job);return job; };
    market.ctx.clearTimeout=id=>timers.delete(id);
    market.run("floorCur={product:{...product,'gamestop-price':0},condition:'cib',sales:{cib:[]},amazon:{found:false},targetedEbay:{running:true},pick:null,typed:null};const first=floorMarketWindow(floorCur);let redraws=0;renderFloorPricer=()=>{redraws++;}");
    const first=[...timers][0];
    assert.equal(first.ms,60000);
    market.run('floorMarketWindow(floorCur)');
    assert.ok(timers.has(first),'rendering does not extend a stalled lookup');
    timers.delete(first);first.fn();
    assert.equal(market.run('floorCur.marketWindow.retry'),true);
    assert.equal(market.run('first.ebayController.signal.aborted'),true);
    assert.equal(market.run('redraws'),1);
    market.run('floorCur.targetedEbay={running:true}');
    const retry=[...timers][0];
    timers.delete(retry);retry.fn();
    assert.equal(market.run('floorCur.marketWindow.expired'),true);
    assert.equal(market.run('floorResult(floorCur).r'),null);
    assert.equal(timers.size,0,'no endless retry loop');
  }
  // Independent New/CIB/edition reads can finish on different sides of
  // the staff deadline. Exercise the actual loader with controlled responses.
  for (const [name,system] of [['Metal Gear Solid 4 Guns of the Patriots','Playstation 3'],
      ['Pikmin 1 + 2','Nintendo Switch'],['Sonic Rush','Nintendo DS']]) {
    for (const pending of ['own','cib','standard','standardCib']) {
      const e=engine(()=>{throw Error('No network expected');});
      const gate=deferred(), calls=[];
      const selected={id:'81','product-name':name+' [Limited Edition]','console-name':system,'cib-price':3300,'new-price':6000};
      e.ctx.selected=selected;
      const completed={};
      e.ctx.AmazonRead=async(item,grade)=>{
        const base=item.id!==selected.id;
        const part=grade==='new'?(base?'standard':'own'):(base?'standardCib':'cib');
        calls.push(part);
        const price={own:6000,cib:3500,standard:4900,standardCib:2500}[part];
        const value=completed[part]={found:true,title:item['product-name'],platforms:[system],
          offers:[{price,sub:grade==='new'?'new':'very_good'}],offerCondition:grade==='new'?'new':'used'};
        if(part===pending) await gate.promise;
        return value;
      };
      e.run('amazonSet=true;renderFloorPricer=()=>{};fetchFloorAmazonSingle=AmazonRead;floorCur={product:selected,condition:"new",typed:null,sales:{}}');
      const loading=e.run('loadFloorAmazon()');
      await tick();
      assert.equal(calls.length,4);
      assert.equal(e.run('floorCur.amazon.loading'),true);
      assert.equal(e.run('floorAmazonLowest(floorCur)'),null,'Never expose a partially assembled result before expiry');
      assert.equal(e.run('expireFloorMarket(floorCur,floorCur.marketWindow)'),true);
      const saved=e.run('floorCur.amazon');
      assert.equal(saved.timedOut,true);
      assert.equal(e.run('floorAmazonLowest(floorCur)'),pending==='own'?null:6000,name+' '+pending);
      assert.equal(e.run('floorAmazonLowest(floorCibCur(floorCur))'),pending==='cib'?null:3500,name+' '+pending);
      assert.equal(saved.standard.offers?.[0].price,pending==='standard'?undefined:4900);
      assert.equal(saved.cibComparison.standard.offers?.[0].price,pending==='standardCib'?undefined:2500);
      const snapshot=JSON.stringify(saved);
      gate.resolve(); await loading;
      assert.equal(JSON.stringify(e.run('floorCur.amazon')),snapshot,'Late comparisons cannot change the card');
      assert.equal(completed.own.cibComparison,undefined,'Never write comparison state into a cached response');
    }
  }
  for (const problem of [{error:'Unavailable'},{incomplete:true},{identityUnavailable:true}]) {
    const e=engine(()=>{throw Error('No network expected');});
    e.ctx.unsafe={...problem,found:true,offers:[{price:9900,sub:'new'}]};
    e.run('amazonSet=true;renderFloorPricer=()=>{};floorCur={product,condition:"new",typed:null,sales:{}};fetchFloorAmazonSingle=async(_,grade)=>grade==="new"?unsafe:{found:false}');
    const gate=deferred();
    e.ctx.waitForRetry=()=>gate.promise;
    e.run('fetchFloorAmazonRetry=((original)=>(p,c,opts)=>original(p,c,{...opts,pause:waitForRetry}))(fetchFloorAmazonRetry)');
    const loading=e.run('loadFloorAmazon()');
    await tick();
    assert.equal(e.run('floorCur.amazon.retrying'),true);
    assert.equal(e.run('expireFloorMarket(floorCur,floorCur.marketWindow)'),true);
    assert.equal(e.run('floorCur.amazon.offers'),undefined,'Do not retain an unfinished search as a completed comparison');
    assert.equal(e.run('floorCur.amazon.cibComparison.found'),false);
    gate.resolve();await loading;
    assert.equal(e.run('floorCur.amazon.timedOut'),true);
  }
  for(const [game,platform] of [['Folklore','Playstation 3'],['Eternal Sonata','Xbox 360']]) {
    const e=engine(()=>{throw Error('No network');});
    const gate=deferred();
    e.ctx.waitForRetry=()=>gate.promise;
    e.ctx.p={...product,'product-name':game,'console-name':platform};
    e.ctx.partial={found:true,asin:'B000000008',url:'https://www.amazon.com/dp/B000000008',title:game,platforms:[platform],
      offerCondition:'used',offers:[{price:4200,sub:'very_good'}],amazonIdentity:{decision:'match',source:'image',coverPlatform:platform},identityUnavailable:true};
    e.run('amazonSet=true;floorAiSet=true;renderFloorPricer=()=>{};floorCur={product:p,condition:"cib",typed:null,sales:{}};fetchFloorAmazonSingle=async()=>partial');
    e.run('fetchFloorAmazonRetry=((original)=>(p,c,opts)=>original(p,c,{...opts,pause:waitForRetry}))(fetchFloorAmazonRetry)');
    const flight=e.run('loadFloorAmazon()');
    await tick();
    assert.equal(e.run('floorCur.amazon.retrying'),true);
    assert.ok(e.run('expireFloorMarket(floorCur,floorCur.marketWindow)'));
    assert.equal(e.run('floorAmazonLowest(floorCur)'),null);
    assert.equal(e.run('floorAmazonLowest(floorCur,true)'),4200);
    const html=e.run('floorAmazonHtml(floorCur,{})');
    assert.match(html,/reference only/);
    assert.doesNotMatch(html,/lowest matching offer used/);
    assert.equal(e.ctx.partial.incomplete,undefined,'Do not mutate an earlier response');
    gate.resolve();await flight;
    assert.equal(e.run('floorCur.amazon.timedOut'),true);
  }
  console.log('PASS Amazon condition and edition results remain separate at expiry');
  for (const [game, platform, unit] of [['Star Ocean First Departure','PSP','UMD'],['Mario Kart DS','Nintendo DS','Cartridge']]) {
    const evidence = deferred(), lookedUp = [];
    const loose = engine((route, params) => {
      assert.equal(route,'floor/loose-description');
      lookedUp.push(params.item);
      return evidence.promise.then(() => ({item:params.item, description:params.item.endsWith('1')
        ? 'Complete with original case and manual.' : unit + ' only. Tested and working.'}));
    });
    loose.ctx.p = {'product-name':game,'console-name':platform,'loose-price':1428};
    loose.ctx.sample = ['Tested Read Desc','Tested Authentic','with manual','and another game bundle',unit+' only'].map((suffix,i)=>({
      title:game+' '+platform+' '+suffix, price:[2999,1999,2299,2495,1695][i],url:'https://www.ebay.com/itm/'+(123456789011+i)
    }));
    loose.run("floorCur={product:p,condition:'loose',quickPricingEnabled:true,quickSales:{sales:{loose:sample}},typed:null}; renderFloorPricer()");
    assert.match(loose.element('#floorPricer').innerHTML,/Checking original listings for loose condition/);
    assert.match(loose.element('#floorPricer').innerHTML,/data-floor-act="add" disabled/);
    evidence.resolve();
    await tick();
    assert.deepEqual(lookedUp,['123456789011','123456789012']);
    assert.equal(loose.run('floorResult(floorCur).b.sale.price'),1999);
    assert.equal(loose.run('floorResult(floorCur).r.price'),2000);
    assert.match(loose.element('#floorPricer').innerHTML,/Seller confirms loose/);
    assert.match(loose.element('#floorPricer').innerHTML,/data-floor-act="add">/);
    for (const text of ['Tested authentic.',unit+' only. Manual included.', 'If you ordered disc only, no case is included.']) {
      loose.ctx.description=text;
      assert.equal(loose.run('floorQuickLooseQuote(description,p)'),'');
    }
    loose.run("floorCur.quickLooseEvidence.clear()");
    await loose.run("checkFloorQuickLoose(floorCur,()=>true,async()=>{ throw Error('Archive unavailable'); })");
    assert.equal(loose.run('floorResult(floorCur).r.price'),1500);
    loose.run('floorCur.quickLooseEvidence.clear()');
    await loose.run(`checkFloorQuickLoose(floorCur,()=>true,async(route,{params})=>({item:params.item,description:'Disc only.'}),
      {checkTargeted:async url=>({id:floorSaleKey({url}),state:'ended'})})`);
    assert.equal(loose.run('floorResult(floorCur).r.price'),1500);
    assert.match(loose.run("floorQuickSales(floorCur)[0].exclusion"),/Original listing ended/);
    assert.equal(loose.run('floorResult(floorCur).b.quickFallback'),true,'An ended title-confirmed loose copy cannot drive the price either');
  }
  console.log('PASS quick Loose checks higher ambiguous listings automatically and prices from confirmed packaging or fallback');
  for (const [game,platform,unit] of [['Star Ocean First Departure','PSP','UMD'],['Mario Kart DS','Nintendo DS','Cartridge'],['Crazy Taxi','Sega Dreamcast','Disc']]) {
    const e=engine(()=>{throw Error('No network expected');});
    const p={'product-name':game,'console-name':platform,'loose-price':1428};
    const title=game+' '+platform;
    const sample=['Tested',unit+' Only'].map((suffix,i)=>({title:title+' '+suffix,price:i===0?1999:1299,url:'https://www.ebay.com/itm/'+(123456789011+i)}));
    for(const [details,expected] of [
      [{conditionText:'Brand New'},1299],[{conditionText:'For parts or not working'},1299],
      [{sellerCountry:'Japan',locationSource:'ebay-located-in'},1299],[{title:title+' Factory Sealed'},1299],
      [{conditionText:'Excellent - Refurbished'},1999],[{sellerCountry:'Japan'},1999],
      [{sellerCountry:'Canada',locationSource:'ebay-located-in'},1999]
    ]) {
      e.ctx.c={condition:'loose',product:p,quickPricingEnabled:true,quickSales:{sales:{loose:sample}}};
      e.ctx.seller=async(route,{params})=>({item:params.item,description:unit+' only.'});
      e.ctx.helper={checkTargeted:async url=>({id:url.split('/').pop(),state:'sold',price:url.endsWith('1')?1999:1299,
        title:title+' '+unit+' Only',conditionText:'Pre-Owned',...(url.endsWith('1')?details:{})})};
      await e.run('checkFloorQuickLoose(c,()=>true,seller,helper)');
      assert.equal(e.run('floorQuickBasis(c).basis'),expected,game+JSON.stringify(details));
    }
  }
  console.log('PASS Quick Loose honors original condition and location over seller packaging text');
  for (const [game,platform,unit,wrong] of [['Patapon','PSP','UMD','cartridge'],['Brain Age','Nintendo DS','Cartridge','disc'],['Tekken 2','Playstation','Disc','UMD']]) {
    const e=engine(()=>{throw Error('Offline only');});
    const title=game+' '+platform;
    const price=2399;
    const product={'product-name':game,'console-name':platform,'loose-price':1499};
    for (const [label,explicit,description,original,expected] of [
      ['confirmed original',false,'Tested and working.',unit+' only',price],
      ['neutral notes alone',false,'Tested and working.','Tested',1299],
      ['different platform media',false,'Only the '+wrong+'.','Tested',1299],
      ['wrong media on clear title',true,wrong+' only.',unit+' only',1299],
      ['partial absence',true,'No manual. Case included.',unit+' only',1299],
      ['partial absence comma',false,unit+' only. No case, manual included.','Tested',1299],
      ['printed extras',true,'No manual\nPoster included.',unit+' only',1299],
      ['original contradicts',false,unit+' only.','With manual',1299],
      ['original faulty',false,'Tested.',unit+' only does not work',1299],
      ['defective',true,'This game does not work.',unit+' only',1299],
      ['no media',true,'No game included.',unit+' only',1299],
      ['reproduction',true,'This is a reproduction.',unit+' only',1299],
      ['returns',true,'If it does not work please contact us.',unit+' only',price],
      ['authentic',true,'This is not a reproduction.',unit+' only',price],
      ['no extras',false,unit+' only. No case or manual included.','Tested',price]
    ]) {
      const sample=[{title:title+' '+(explicit?unit+' only':'Tested'),price,url:'https://www.ebay.com/itm/123456789011'},
        {title:title+' '+unit+' only',price:1299,url:'https://www.ebay.com/itm/123456789012'}];
      e.ctx.c={condition:'loose',product,quickPricingEnabled:true,quickSales:{sales:{loose:sample}}};
      e.ctx.seller=async(route,{params:{item}})=>({item,description:item.endsWith('1')?description:unit+' only.'});
      e.ctx.helper={checkTargeted:async url=>({id:url.split('/').pop(),state:'sold',price:url.endsWith('1')?price:1299,
        title:title+' '+(url.endsWith('1')?original:unit+' only')})};
      await e.run('checkFloorQuickLoose(c,()=>true,seller,helper)');
      assert.equal(e.run('floorResult(c).b.basis'),expected,game+' '+label);
    }
  }
  for (const state of ['offer','ended']) {
    const e=engine(()=>{throw Error('No network expected');});
    const row={title:'Stuntman PS2 Disc Only',price:2199,url:'https://www.ebay.com/itm/123456789011',date:'2025-01-20'};
    const sales={loose:[row]};
    e.ctx.c={condition:'loose',product:{'product-name':'Stuntman','console-name':'Playstation 2','loose-price':1499},
      quickPricingEnabled:true,quickSales:{sales},sales};
    e.ctx.helper={checkTargeted:async()=>({id:'123456789011',state})};
    await e.run('checkFloorQuickLoose(c,()=>true,async()=>({}),helper)');
    e.ctx.c.researchRequested=true;
    e.ctx.c.ebayChecks={results:{'123456789011':{state:'unknown'}}};
    assert.equal(e.run('floorSales(c)[0].verification.state'),state,'Research retains a known original denial');
    const card={...row,id:'123456789011',shipping:320,state:'sold',conditionText:'Pre-Owned'};
    e.ctx.c.directEbay={result:{state:'ready',sales:[card]}};
    assert.equal(e.run('floorSales(c)[0].verification.state'),state,'Shipping cannot expose a hidden price');
    assert.equal(e.run('floorSales(c)[0].odd'),true);
    card.price=1599;
    assert.equal(e.run('floorSales(c)[0].verification.state'),'unknown','A different price gets its own check');
  }
  console.log('PASS Quick Loose cross-checks original titles and seller contradictions');

  for (const [game,platform,unit] of [['Star Ocean First Departure','PSP','UMD'],['Mario Kart DS','Nintendo DS','Cartridge'],['Crazy Taxi','Sega Dreamcast','Disc']]) {
    const e=engine(()=>{throw Error('No network expected');});
    const p={'product-name':game,'console-name':platform,'loose-price':1428};
    const title=game+' '+platform;
    for (const amount of [1299,2499]) {
      const item='123456789011';
      const sample=[2499,1299].map((price,i)=>({title:title+' Tested',price,date:'2026-12-0'+(1+i),url:'https://www.ebay.com/itm/'+item+'?ref='+i}));
      e.ctx.c={condition:'loose',product:p,quickPricingEnabled:true,quickSales:{sales:{loose:sample}}};
      let desc=0, pages=0;
      e.ctx.seller=async()=>{desc++; return {item,description:unit+' only.'};};
      e.ctx.helper={checkTargeted:async()=>{pages++;return {id:item,state:'sold',price:amount,title:title+' '+unit+' Only',conditionText:'Used'};}};
      await e.run('checkFloorQuickLoose(c,()=>true,seller,helper)');
      assert.equal(desc,1);
      assert.equal(pages,1);
      assert.equal(e.run('floorQuickBasis(c).basis'),amount,game);
      assert.equal(e.run('floorQuickSales(c).filter(s=>!s.odd).length'),1);
      assert.match(e.run('floorQuickSales(c).find(s=>s.odd).exclusion'),/price differs/);
      assert.equal(e.run('checkFloorQuickLoose(c,()=>true,seller,helper)'),null);
    }
  }
  console.log('PASS Repeated original IDs share a read without inheriting a different Quick Loose price');
  for (const [game,platform,unit] of [['Star Ocean First Departure','PSP','UMD'],['Mario Kart DS','Nintendo DS','Cartridge'],['Crazy Taxi','Sega Dreamcast','Disc']]) {
    for (const action of ['timeout','cancel','error']) {
      const e=engine(()=>{throw Error('No network expected');});
      const late=deferred(),calls=[],signals=[],requests=[],timers=[];
      e.ctx.AbortController=AbortController;
      e.ctx.setTimeout=(fn,ms)=>{timers.push({fn,ms});return 1;};
      e.ctx.clearTimeout=()=>{};
      e.ctx.p={'product-name':game,'console-name':platform,'loose-price':1428};
      e.ctx.samples=Array.from({length:8},(_,i)=>({
        title:game+' '+platform+' '+(i===7?unit+' only':'Tested Authentic'),
        price:i===7?1299:2999-i*100,url:'https://www.ebay.com/itm/'+(123456789011+i)
      }));
      e.ctx.getSeller=async(route,{params,signal})=>{
        requests.push(params.item); signals.push(signal);
        if (action==='cancel' || action==='timeout' && requests.length>2) await late.promise;
        return {item:params.item,description:action==='timeout'&&params.item.endsWith('4')?unit+' only.':'Tested.'};
      };
      e.ctx.helper={checkTargeted:async(url,signal)=>{
        calls.push(url); signals.push(signal);
        if (action==='error') return {state:'unknown',reason:'ebay-service-error'};
        if (action==='cancel' || calls.length>3) await late.promise;
        return {id:url.split('/').pop(),state:'ended'};
      }};
      e.run("floorCur={product:p,condition:'loose',quickPricingEnabled:true,quickSales:{sales:{loose:samples}},typed:null}; const tested=floorCur");
      const go="checkFloorQuickLoose(tested,()=>floorCur===tested,getSeller,helper)";
      const checking=e.run(go);await tick();
      assert.deepEqual(timers.map(t=>t.ms),action==='error'?[5500,3000]:[5500],
        'Quick Loose keeps one deadline and paired error pages share one recovery timer');
      if(action==='timeout') timers[0].fn();
      if(action==='cancel') e.run('releaseFloorCard()');
      await checking;
      assert.equal(e.run('tested.quickLoosePending'),null);
      if(action!=='error') assert.ok(signals.every(s=>s.aborted));
      if(action==='cancel'){
        assert.equal(calls.length,2);
        assert.equal(e.run('tested.quickLooseEvidence.size'),0);
      } else {
        assert.equal(e.run('floorResult(tested).b.sale.price'),1299,'No ambiguous item can lift the price');
        assert.equal(calls.length,action==='timeout'?4:2,game+' '+action);
        assert.ok(requests.length>=4);
        if(action==='timeout') assert.match(e.run("floorQuickSales(tested)[2].exclusion"),/Original listing ended/);
        assert.match(e.run("floorQuickBasis(tested).checks.join(' ')"), action==='timeout'?/timed out/:/error page/);
        assert.ok(!e.run(go),'Re-renders cannot silently restart an interrupted lookup');
      }
      const count=e.run('tested.quickLooseEvidence.size');
      late.resolve();await tick();
      assert.equal(e.run('tested.quickLooseEvidence.size'),count);
    }
  }
  console.log('PASS quick Loose shares one deadline, stops helper work on eBay errors and cancels stale tabs');
  const titles = deferred();
  const register = engine(route => {
    if (route === 'pc/sales') return {sales:{loose:[], cib:[sale], new:[]}};
    assert.equal(route, 'floor/ai-price');
    return titles.promise;
  });
  register.run(`floorAiSet=true; closeFloorResults=()=>{}; pickFloorGame({...product,'cib-price':1099});`);
  await tick();
  const card = register.element('#floorPricer');
  assert.match(card.innerHTML, /Researching<\/span><strong>—/);
  assert.match(card.innerHTML, /data-floor-act="add" disabled/);
  assert.equal(register.run('addFloorItem();floor.items.length'), 0);
  titles.resolve({excluded:[],restored:[]});
  await tick();
  assert.match(card.innerHTML, /Quick price<\/span><strong>\$25\.00/);
  assert.match(card.innerHTML, /data-floor-act="add">Add to list/);
  console.log('PASS a scan stays on the game and enables Add with its reviewed shelf price');
  const reprintCalls=[];
  const reprint=engine((route,params)=>{
    reprintCalls.push({route,params});
    assert.equal(route,'pc/sales','Budget reprints do not start standard-edition or marketplace lookups');
    assert.equal(params.id,'123456');
    return {sales:{loose:[],new:[],cib:[{title:'Grand Theft Auto IV Platinum Hits Xbox 360 CIB',price:1999}]}};
  });
  reprint.run(`tokenSet=true;amazonSet=true;closeFloorResults=()=>{};
    pickFloorGame({id:'123456','product-name':'Grand Theft Auto IV [Platinum Hits]','console-name':'Xbox 360','cib-price':1040});`);
  await tick();
  assert.equal(reprintCalls.length,1);
  assert.equal(reprint.run('floorResult(floorCur).r.price'),2000);
  assert.equal(reprint.run('floorCur.salesRequested'),undefined);
  assert.equal(reprint.run('floorCur.amazon'),undefined);
  assert.match(reprint.element('#floorPricer').innerHTML,/data-floor-act="research"/);
  reprint.run(`salesStarts=0;amazonStarts=0;loadFloorSales=()=>{salesStarts++;floorCur.salesLoading=true;};
    loadFloorAmazon=()=>{amazonStarts++;floorCur.amazon={loading:true};};
    floorCur.product['gamestop-price']=0;floorCur.product.upc='123456789012';
    onFloorPricerClick({target:{closest:s=>s==='[data-floor-act]'?{dataset:{floorAct:'research'}}:null}});`);
  assert.equal(reprint.run('floorQuickPricing(floorCur)'),false);
  assert.equal(reprint.run('salesStarts'),1);
  assert.equal(reprint.run('amazonStarts'),1);
  assert.equal(reprint.run('floorStandardGame(floorCur.product)'),null);
  console.log('PASS budget reprint quick research stays on its own version and manual research remains available');
  const quickPending = deferred(), quickCalls = [];
  const quickData = { sales: {
    loose: [{ ...sale, title: 'Example Game PS4 Disc Only', price: 1499 }],
    cib: [{ ...sale, price: 5000, date: new Date().toISOString().slice(0,10) },
      { ...sale, title: 'Example Game PS4 CIB Bundle Lot of 3 Games', price: 3900 },
      { ...sale, title: 'Example Game Xbox One CIB', price: 3800 },
      { ...sale, title: 'Example Game PS4 PAL Italian CIB', price: 3700 },
      { ...sale, date: new Date().toISOString().slice(0,10) }],
    new: [{ ...sale, title: 'Example Game PS4 New Sealed', price: 1800 }],
  } };
  {
    const calls=[];
    const lookup=engine((route,params)=>{
      calls.push(route);
      assert.equal(route,'pc/sales');
      assert.equal(params.id,'1');
      const date=new Date().toISOString().slice(0,10);
      return {sales:{loose:[],new:[],cib:[{...sale,date,title:'Example Game Shattered Crystal PS4 CIB',price:2999},
        {...sale,date,url:'https://www.ebay.com/itm/123456789013',price:1999}]}};
    });
    lookup.run(`tokenSet=true;
      shortProduct={...product,'cib-price':1199};
      floorSearch.results=[shortProduct,{...product,id:'2','product-name':'Example Game Shattered Crystal Kingdom'},
        {...product,id:'3','console-name':'PSP','product-name':'Example Game Other Release'}];
      pickFloorGame(floorSearch.results[0]);`);
    await tick();
    assert.deepEqual(calls,['pc/sales']);
    assert.equal(lookup.run('floorCur.product.otherCatalogTitles.join()'),'example game shattered crystal kingdom');
    assert.equal(lookup.run('shortProduct.otherCatalogTitles'),undefined);
    assert.equal(lookup.run('floorQuickSales(floorCur,true)[0].odd'),true);
    assert.equal(lookup.run('floorResult(floorCur).r.price'),2000);
    console.log('PASS typed selection retains competing titles without an extra catalog request');
    lookup.run("PC.byUpc=PC.byId=async()=>({...shortProduct});toast=renderFloorList=()=>{}");
    await lookup.run('floorScanUpc("123456789012")');
    await tick();
    assert.equal(lookup.run('floorCur.product.otherCatalogTitles.join()'),'example game shattered crystal kingdom');
    assert.equal(lookup.run('floorQuickSales(floorCur,true)[0].odd'),true);
    await lookup.run(`floor.items=[{pcId:'1',condition:'cib',price:500,quickPricing:true}];
      recheckFloorPrices()`);
    assert.equal(lookup.run("floor.items[0].recheck.price"),2000);
    assert.equal(lookup.run("floorWithCatalogEvidence({...shortProduct,id:'100'}).otherCatalogTitles"),undefined);
    assert.equal(lookup.run("floorWithCatalogEvidence({...shortProduct,'console-name':'PSP'}).otherCatalogTitles"),undefined);
    assert.equal(lookup.run("floorWithCatalogEvidence({...shortProduct,'product-name':'Example Game [Deluxe]'}).otherCatalogTitles"),undefined);
    assert.equal(lookup.run("shortProduct.otherCatalogTitles"),undefined);
    assert.ok(calls.every(route=>route==='pc/sales'));
    console.log('PASS barcode and list recheck keep only recent identical catalog records without a new search');
  }
  const quick = engine((route, params) => {
    quickCalls.push({ route, params });
    assert.equal(route,'pc/sales','Quick mode only reads the selected PriceCharting sales page');
    assert.equal(params.id,'1');
    return quickPending.promise;
  });
  quick.run(`tokenSet=true; amazonSet=true; closeFloorResults=()=>{};
    lowProduct={...product,'loose-price':999,'cib-price':1499,'new-price':1200,'gamestop-price':5999};
    pickFloorGame(lowProduct);`);
  assert.equal(quick.run('floorQuickPricing(floorCur)'),true);
  assert.equal(quick.run('floorResult(floorCur).b.waiting'),true);
  assert.match(quick.element('#floorPricer').innerHTML,/data-floor-act="add" disabled/);
  quick.run('startFloorResearch();renderFloorPricer();');
  quickPending.resolve(quickData);
  await tick();
  assert.equal(quickCalls.length,1,'Repaints do not repeat the selected-page lookup');
  assert.equal(quick.run('floorResult(floorCur).r.price'),2500,'Highest locally eligible PC sale wins without unchecked GameStop');
  assert.equal(quick.run('floorBasis().from'),'pcsale');
  assert.equal(quick.run('floorQuickSales(floorCur).length'),5,'Rejected rows remain visible for review');
  assert.equal(quick.run('floorCur.salesRequested'),undefined);
  assert.equal(quick.run('floorCur.fullRequested'),undefined,'Missing UPC alone does not trigger research');
  assert.equal(quick.run('floorCur.directEbay'),undefined);
  assert.equal(quick.run('floorCur.amazon'),undefined);
  assert.match(quick.element('#floorPricer').innerHTML,/Highest matching PriceCharting sale: \$25.00/);
  assert.match(quick.element('#floorPricer').innerHTML,/Local checks only · sales not verified/);
  assert.match(quick.element('#floorPricer').innerHTML,/Marketplace research skipped · under \$15\.00/);
  assert.match(quick.element('#floorPricer').innerHTML,/class="floor-sales"/);
  assert.match(quick.element('#floorPricer').innerHTML,/class="picked"/);
  assert.match(quick.element('#floorPricer').innerHTML,/Bundle Lot of 3 Games/);
  assert.doesNotMatch(quick.element('#floorPricer').innerHTML,/data-sale="|Sold price verified/,'Quick rows are links for review, not full-research selections');
  assert.match(quick.element('#floorPricer').innerHTML,/data-floor-act="research"/);
  assert.match(quick.element('#floorPricer').innerHTML,/data-floor-act="add">/);
  assert.doesNotMatch(quick.element('#floorPricer').innerHTML,/No matching offers|Reading recent sales/);
  assert.equal(quick.run('floorBasisInfo(floorBasis()).quickPricing'),true,'Saved result records skipped research');
  assert.equal(quick.run(`floorResult({...floorCur,condition:'new'}).r.price`),2500,'Quick sealed price retains locally checked CIB sale floor');
  assert.equal(quick.run('floorBasisInfo(floorBasis()).saleDate'),new Date().toISOString().slice(0,10));
  assert.equal(quick.run(`floorBasis({...floorCur,quickSales:{sales:{loose:[],cib:[],new:[]}}}).quickFallback`),true);
  assert.equal(quick.run(`floorResult({...floorCur,quickSales:{error:'offline'}}).r.price`),1500,'Failed lookup visibly falls back to condition average');
  assert.match(quick.run(`floorBasis({...floorCur,quickSales:{error:'offline'}}).checks.join(' ')`),/check failed.*offline/);
  assert.equal(quick.run(`floorBasis({...floorCur,typed:1800}).basis`),1800,'Typed price remains an explicit override');
  for (const price of [1, 1499]) {
    quick.ctx.testPrice=price;
    assert.equal(quick.run(`floorQuickPricing({...floorCur,product:{...lowProduct,'cib-price':testPrice}})`),true,`Quick pricing below $15 at ${price}`);
  }
  for (const price of [0, null, undefined, 1500, 1501, 1999, 2000, 2500]) {
    quick.ctx.testPrice=price;
    assert.equal(quick.run(`floorQuickPricing({...floorCur,product:{...lowProduct,'cib-price':testPrice}})`),false,`Full research at missing/$15+ value ${price}`);
  }
  quick.run(`settings.floorPremiums.push({phrase:'Example Game',pct:25});`);
  assert.equal(quick.run('floorQuickPricing(floorCur)'),false,'Specific premiums keep researched pricing');
  quick.run(`settings.floorPremiums.pop();`);
  for (const [name, platform] of [
    ['Xbox One Elite Wireless Controller','Xbox One'], ['Spyro','Skylanders'],
    ['Example Game [Deluxe Edition]','Playstation 4'], ['Example Game','Nintendo Switch'],
  ]) {
    quick.ctx.specialProduct={...product,'product-name':name,'console-name':platform,'cib-price':999};
    assert.equal(quick.run('floorQuickPricing({...floorCur,product:specialProduct})'),false,`${name} keeps its evidence-dependent rules`);
  }
  quick.run(`onFloorPricerClick({target:{closest:s=>s==='[data-floor-cond]'?{dataset:{floorCond:'loose'}}:null}});`);
  assert.equal(quick.run('floorResult(floorCur).r.price'),1500,'Condition-specific PC sales select quick price');
  assert.equal(quickCalls.length,1,'All conditions reuse one PriceCharting response');
  quick.run(`salesStarts=0; amazonStarts=0; fullStarts=0;
    loadFloorSales=()=>{salesStarts++;floorCur.salesLoading=true;};
    loadFloorAmazon=()=>{amazonStarts++;floorCur.amazon={loading:true};};
    PC.byId=async()=>{fullStarts++;return {...lowProduct,upc:'123456789012'};};
    onFloorPricerClick({target:{closest:s=>s==='[data-floor-act]'?{dataset:{floorAct:'research'}}:null}});`);
  await tick();
  assert.equal(quick.run('floorQuickPricing(floorCur)'),false);
  assert.equal(quick.run('salesStarts'),1);
  assert.equal(quick.run('amazonStarts'),1);
  assert.equal(quick.run('fullStarts'),1);
  assert.doesNotMatch(quick.element('#floorPricer').innerHTML,/data-floor-act="research"/);
  quick.run('startFloorResearch();renderFloorPricer();');
  assert.equal(quick.run('salesStarts'),1,'Repainting/re-entry does not duplicate research');
  assert.equal(quick.run('amazonStarts'),1);
  assert.equal(quick.run('fullStarts'),1);
  quick.run(`floorCur.researchRequested=false;
    floorCur.product['cib-price']=1500;
    onFloorPricerClick({target:{closest:s=>s==='[data-floor-cond]'?{dataset:{floorCond:'cib'}}:null}});`);
  assert.equal(quick.run('floorQuickPricing(floorCur)'),false,'Switching to $15 condition starts full mode');
  quick.run(`onFloorPricerClick({target:{closest:s=>s==='[data-floor-cond]'?{dataset:{floorCond:'loose'}}:null}});`);
  assert.equal(quick.run('floorQuickPricing(floorCur)'),true);
  assert.equal(quick.run('floorResult(floorCur).b.waiting'),undefined,'Old full-mode work cannot keep quick mode waiting');
  assert.equal(quick.run('floorResult(floorCur).r.price'),1500);
  console.log('PASS $15 quick cutoff, manual research, condition changes, CIB floor and premium exceptions');
  const quickRecheck = engine((route) => { assert.equal(route,'pc/sales'); return quickData; });
  quickRecheck.run(`amazonSet=true; savedCalls=0; stockCalls=0; amzCalls=0;
    renderFloorList=()=>{};toast=()=>{};
    PC.byId=async id=>({...product,id,'gamestop-price':0,'cib-price':id==='2'?1500:999});
    fetchFloorProductSales=async()=>{savedCalls++;return {sales:{cib:[]}};};
    fetchFloorAmazon=async()=>{amzCalls++;return {found:false};};
    fetchFloorGameStopStock=async()=>{stockCalls++;return {state:'unknown'};};
    floor.items=[{pcId:'1',condition:'cib',price:500,quickPricing:true},
      {pcId:'2',condition:'cib',price:500,quickPricing:true},
      {pcId:'3',condition:'cib',price:500}];`);
  await quickRecheck.run('recheckFloorPrices()');
  assert.equal(quickRecheck.run('savedCalls'),2,'Only still-cheap quick items skip related-page research on recheck');
  assert.equal(quickRecheck.run('amzCalls'),2);
  assert.equal(quickRecheck.run('stockCalls'),2);
  assert.equal(quickRecheck.run('floor.items[0].recheck.quickPricing'),true);
  assert.equal(quickRecheck.run('floor.items[0].recheck.price'),2500,'Saved quick rechecks apply the same local checks');
  assert.equal(quickRecheck.run('floor.items[1].recheck.quickPricing'),undefined);
  quickRecheck.run('floorAiSet=true;api=async()=>({excluded:[],restored:[]});savedCalls=0;stockCalls=0;amzCalls=0;');
  await quickRecheck.run('recheckFloorPrices()');
  assert.equal(quickRecheck.run('savedCalls'),2,'AI cannot switch a researched item to quick pricing');
  assert.equal(quickRecheck.run('amzCalls'),2);
  assert.equal(quickRecheck.run('floor.items[2].recheck.quickPricing'),undefined);
  assert.equal(quickRecheck.run('floor.items[0].recheck.quickPricing'),true);
  quickRecheck.run('floorAiSet=false;useRecheck(floor.items[0]);useRecheck(floor.items[1]);');
  assert.equal(quickRecheck.run('floor.items[0].quickPricing'),true);
  assert.equal(quickRecheck.run('floor.items[1].quickPricing'),false);
  console.log('PASS quick saved-list rechecks retain provenance and promote $15+ items to research');
  const latePage = deferred();
  const quickRace = engine(() => latePage.promise);
  quickRace.run(`tokenSet=true; closeFloorResults=()=>{};
    pickFloorGame({...product,'cib-price':999});
    loadFloorSales=()=>{floorCur.sales={cib:[{...sale,price:2200}]};};
    PC.byId=async()=>({...product,upc:'123456789012'});
    runFloorEbaySearch=()=>{};runFloorTargetedEbay=()=>{};
    onFloorPricerClick({target:{closest:s=>s==='[data-floor-act]'?{dataset:{floorAct:'research'}}:null}});`);
  latePage.resolve(quickData);
  await tick();
  assert.equal(quickRace.run('floorQuickPricing(floorCur)'),false);
  assert.equal(quickRace.run('floorCur.sales.cib[0].price'),2200,'Late quick response cannot overwrite full research');
  const quickFailure = engine(() => { throw new Error('offline'); });
  quickFailure.run(`tokenSet=true;closeFloorResults=()=>{};pickFloorGame({...product,'cib-price':999});`);
  await tick();
  assert.match(quickFailure.element('#floorPricer').innerHTML,/PriceCharting fallback/);
  assert.equal(quickFailure.run('floorBasis().quickFallback'),true);
  assert.equal(quickFailure.run('floorBasis().waiting'),undefined,'Failed quick lookup cannot get stuck loading');
  console.log('PASS quick lookup failures and late responses preserve fallback and full research');
  for (const [name,system,tag] of [['Tekken 4','Playstation 2','PS2'],['Cobra Kai','Xbox One','Xbox One']]) {
    const e=engine(()=>{throw Error('No external lookups');});
    e.ctx.game={...product,'product-name':name,'console-name':system,'cib-price':1399,'new-price':1199};
    e.ctx.receipt={id:'123456789011',date:new Date().toISOString().slice(0,10),price:2499,shipping:0,
      game:name,platform:system,title:name+' '+tag+' Complete CIB',sellerCountry:'United States',
      verified:true,state:'sold',conditionText:'Pre-Owned',originalGrade:'Pre-Owned',source:'browser-helper'};
    e.run(`amazonSet=false;auth.enabled=true;auth.role='staff';const books=[];
      api=async(route,{params})=>{books.push([route,params.grade]);return {rows:params.grade==='cib'?[receipt]:[]}};
      floorCur={product:game,condition:'new',quickPricingEnabled:true,quickSales:{error:'HTTP 403'}};
      renderFloorPricer();renderFloorPricer();`);
    await tick();await tick();
    assert.equal(e.run("books.map(b=>b.join('/')).sort().join()"),'floor/sale-library/cib,floor/sale-library/new');
    assert.equal(e.run('floorResult(floorCur).r.cibFloor'),2500);
    assert.equal(e.run('floorResult(floorCur).b.cibReview'),true);
    e.run("floorCur.quickSales={sales:{new:[{title:game['product-name']+' '+game['console-name']+' New Sealed',price:999}],cib:[]}}");
    assert.equal(e.run('floorResult(floorCur).r.cibFloor'),1500);
    assert.equal(e.run('floorResult(floorCur).b.cibReview'),true);
    e.run("floorCur.quickSales.sales.cib=[{title:receipt.title,price:1899}]");
    assert.equal(e.run('floorResult(floorCur).r.cibFloor'),2000);
    assert.ok(!e.run('floorResult(floorCur).b.cibReview'));
  }
  for (const [name,system,title,wrong] of [
    ['Mortal Kombat vs. DC Universe [Greatest Hits]','Playstation 3','Mortal Kombat vs DC Universe PS3 Greatest Hits','Mortal Kombat vs DC Universe PS3 Black Label'],
    ['Grand Theft Auto IV [Platinum Hits]','Xbox 360','Grand Theft Auto IV Platinum Hits Xbox 360','Grand Theft Auto IV Platinum Hits PS3']
  ]) {
    const page=deferred();
    let reads=0;
    const mixed=engine(route=>{assert.equal(route,'pc/sales');reads++;return page.promise;});
    mixed.ctx.p={id:'431','product-name':name,'console-name':system,'cib-price':1299,'new-price':2500,'gamestop-price':0};
    mixed.run("amazonSet=false; floorCur={product:p,condition:'new',quickPricingEnabled:true,typed:null,pick:null,amazon:{found:false},sales:{new:[],cib:[]},directEbay:{condition:'new',result:{state:'ready',sales:[]}}};renderFloorPricer();renderFloorPricer()");
    assert.equal(mixed.run('floorQuickPricing(floorCur)'),false);
    assert.equal(mixed.run('floorQuickPricing(floorCibCur(floorCur))'),true);
    assert.equal(mixed.run('floorResult(floorCur).b.cibWaiting'),true);
    await tick();
    assert.equal(reads,1,'A New scan must start its quick CIB comparison exactly once');
    page.resolve({sales:{new:[],loose:[],cib:[{title:wrong+' CIB',price:4799},{title:title+' CIB',price:2899}]}});
    await tick();await tick();
    assert.equal(mixed.run('floorResult(floorCur).r?.price'),3000,name);
    assert.equal(mixed.run('floorResult(floorCur).r.cibFloor'),3000);
    // The price-raising original failed photo review. No verified New sale
    // remains and no matching CIB sale beats the guide.
    mixed.ctx.sealedTitle=title+' New Sealed';
    mixed.run("floorCur.quickSales={sales:{cib:[]}};floorCur.sales.new=[{...sale,title:sealedTitle,price:3841}];floorCur.ebayChecks={results:{'123456789012':{state:'photo-unclear',photoLimit:'API credits exhausted',photoIssue:'API credits exhausted'}}};renderFloorPricer()");
    assert.equal(mixed.run('floorResult(floorCur).r?.price'),2500);
    assert.equal(mixed.run('floorResult(floorCur).b.from'),'pricecharting');
    assert.match(mixed.element('#floorPricer').innerHTML,/API credits exhausted/);
    assert.match(mixed.element('#floorPricer').innerHTML,/\$38\.41 excluded/);
    assert.doesNotMatch(mixed.element('#floorPricer').innerHTML,/Checking CIB comparison|data-floor-act="add" disabled/);
    assert.equal(reads,1);
  }
  console.log('PASS full New scans resolve under-$15 CIB comparison, exact editions only');
  {
    let reads=0;
    const manager=engine(route=>{assert.equal(route,'floor/ai-usage');reads++;return {calls:1501};});
    await manager.run("auth.enabled=true;auth.role='staff';showFloorAiUsage()");
    assert.equal(reads,0);
    await manager.run("auth.role='manager';showFloorAiUsage()");
    assert.match(manager.element('#floorAiUsage').textContent,/1,501 AI requests .*No daily cutoff/);
    assert.equal(reads,1);
  }
  const sealed = engine();
  sealed.run(`amazonSet=false; pendingComparisons=[];
    runFloorEbaySearch=(cur,progress,cancelled)=>{
      if(cur.directEbay?.condition===cur.condition)return;
      cur.directEbay={condition:cur.condition,loading:true};pendingComparisons.push({cur,cancelled});
    }; runFloorTargetedEbay=()=>{};
    floorCur={product:{...product,'gamestop-price':0},condition:'new',sales:{
      new:[{title:'Example Game PS4 sealed',price:2999}],cib:[{title:'Example Game PS4 CIB',price:3999}]}};
    renderFloorPricer();`);
  assert.equal(sealed.run('pendingComparisons.length'),2,'New selected directly starts its CIB comparison too');
  assert.match(sealed.element('#floorPricer').innerHTML,/Checking CIB comparison/);
  assert.match(sealed.element('#floorPricer').innerHTML,/data-floor-act="add" disabled/);
  sealed.run(`for(const {cur} of pendingComparisons)cur.directEbay={condition:cur.condition,loading:false,result:{state:'ready',sales:[]}};
    renderFloorPricer();renderFloorPricer();`);
  assert.equal(sealed.run('pendingComparisons.length'),2,'repainting does not repeat comparisons');
  assert.equal(sealed.run('floorResult(floorCur).r.price'),4000);
  assert.match(sealed.element('#floorPricer').innerHTML,/held at CIB price \$40.00/);
  sealed.run('floorCur.condition="cib"');
  assert.equal(sealed.run('pendingComparisons[0].cancelled()'),true,'leaving New cancels its background CIB work');
  sealed.run(`floorCur.amazon={loading:true};floorCur.directEbay={condition:'cib',loading:true};
    floorCur.ebayChecks={loading:true,results:{a:{state:'pending'},b:{state:'sold'}}};loadFloorAmazon=()=>{};
    onFloorPricerClick({target:{closest:selector=>selector==='[data-floor-cond]'?{dataset:{floorCond:'new'}}:null}});`);
  assert.equal(sealed.run('floorCur.cibComparison.ebayChecks.results.a'),undefined,'abandoned pending checks cannot stick');
  assert.equal(sealed.run('floorCur.cibComparison.ebayChecks.results.b.state'),'sold');
  assert.equal(sealed.run('floorCur.cibComparison.amazon'),null,'abandoned Amazon load cannot stick');
  console.log('PASS New CIB floor, final-price gating, cached checks and condition-switch cancellation');
  for (const [name,system] of [['Pikmin 1 + 2','Nintendo Switch'],['Blue Dragon','Xbox 360'],['Xenogears','Playstation']]) {
    for (const expire of [false,true]) {
      const first=deferred(), retry=deferred(), e=engine(()=>{throw Error('No network');});
      e.ctx.p={'product-name':name,'console-name':system,id:12,'cib-price':2600,'new-price':4900};
      const requests=[];
      e.ctx.ai=(route,{body})=>{
        requests.push(body.condition);
        assert.equal(route,'floor/ai-price');
        return requests.length===1?first.promise:retry.promise;
      };
      e.run(`floorAiSet=true; amazonSet=false; api=ai;
        let paints=0; renderFloorPricer=()=>paints++;
        const title=p['product-name']+' '+p['console-name'];
        floorCur={product:p,condition:'cib',quickPricingEnabled:true,typed:null,pick:null,amazon:{found:false},
          sales:{new:[{title:title+' Sealed',price:3000}],cib:[{title:title+' Complete',price:5000}]}};
      `);
      const started=e.run('runFloorAi(floorCur)');
      e.run("floorCur.condition='new';const win=floorMarketWindow(floorCur)");
      assert.equal(e.run('floorResult(floorCur).b.cibWaiting'),true);
      if(expire){
        assert.equal(e.run('expireFloorMarket(floorCur,win)'),true,'CIB alone must release the deadline');
        assert.equal(e.run('floorResult(floorCur).b.cibReview'),true);
        assert.equal(e.run('floorResult(floorCur).r.price'),5000);
        e.run('retryFloorMarket(floorCur)');
        assert.equal(e.run('floorResult(floorCur).b.cibWaiting'),true);
        first.resolve({excluded:[{index:0,reason:'stale',quote:name}]});await started;
        assert.equal(e.run('paints'),1,'Late first reply cannot repaint the retry');
        retry.resolve({excluded:[]});await tick();
        assert.deepEqual(requests,['cib','cib']);
        assert.equal(e.run('paints'),2);
      }else{
        first.resolve({excluded:[]});await started;
        assert.equal(e.run('paints'),1,'Completing CIB must release the New card without another staff event');
        assert.equal(e.run('expireFloorMarket(floorCur,win)'),false);
        assert.deepEqual(requests,['cib']);
      }
      assert.equal(e.run('floorResult(floorCur).r.price'),5000);
    }
    for (const failed of ['search','items','both']) {
      const e=engine(()=>{throw Error('No network');});
      e.ctx.p={'product-name':name,'console-name':system,id:12,'cib-price':2600,'new-price':4900};
      e.ctx.failed=failed;
      e.run(`amazonSet=false; floorAiSet=false;
        const newSearch={condition:'new',result:{state:'ready',sales:[]}};
        const cibSearch={condition:'cib',result:{state:'ready',sales:[]}};
        const confirmed={results:{123456789012:{state:'sold',price:5000}}};
        const title=p['product-name']+' '+p['console-name'];
        floorCur={product:p,condition:'new',quickPricingEnabled:true,typed:null,pick:null,amazon:{found:false},
          sales:{new:[{title:title+' Sealed',price:3000}],cib:[{title:title+' Complete',price:5000,url:sale.url}]},
          directEbay:newSearch,cibComparison:{
            directEbay:failed==='items'?cibSearch:{condition:'cib',result:{state:'unknown',sales:[],issues:[{code:'service-error'}]}},
            targetedEbay:failed==='search'?{}:{serviceError:true},ebayChecks:confirmed
          }};
        let searches=0,items=0;
        runFloorEbaySearch=c=>{if(!c.directEbay){searches++;c.directEbay=cibSearch;}};
        runFloorTargetedEbay=c=>{if(c.condition==='cib'&&!c.targetedEbay){items++;c.targetedEbay={};}};
        renderFloorPricer();
      `);
      assert.match(e.element('#floorPricer').innerHTML,/Retry CIB check/);
      e.run("onFloorPricerClick({target:{closest:s=>s==='[data-floor-act]'?{dataset:{floorAct:'retry-cib-ebay'}}:null}})");
      assert.equal(e.run('searches'),failed==='items'?0:1);
      assert.equal(e.run('items'),failed==='search'?0:1);
      assert.equal(e.run('floorCur.directEbay===newSearch && floorCur.cibComparison.ebayChecks===confirmed'),true);
      assert.equal(e.run('floorResult(floorCur).r.price'),5000);
      assert.doesNotMatch(e.element('#floorPricer').innerHTML,/Retry CIB check/);
    }
  }
  console.log('PASS a pending or failed CIB check releases New and can retry without clearing verified results');
  const switchLoad = engine();
  switchLoad.run(`tokenSet=true; amazonSet=true;
    loadFloorSales=()=>{}; loadFloorAmazon=()=>{}; closeFloorResults=()=>{};
    PC.byId=async()=>({id:'12','product-name':'Example Adventure','console-name':'Nintendo Switch',
      'release-date':new Date().toISOString().slice(0,10),'gamestop-price':9999});
    const selected={id:'12','product-name':'Example Adventure','console-name':'Nintendo Switch','gamestop-price':9999,upc:'123456789012'};
    pickFloorGame(selected);`);
  assert.equal(switchLoad.run('floorCur.fullLoading'),true,'Missing release date triggers full product fetch even with UPC/GS');
  await tick();
  assert.equal(switchLoad.run('floorCur.product["release-date"]'),new Date().toISOString().slice(0,10));
  assert.match(switchLoad.element('#floorPricer').innerHTML,/Checking MSRP/);
  assert.match(switchLoad.element('#floorPricer').innerHTML,/data-floor-act="add" disabled/);
  switchLoad.run(`floorCur.amazon={found:true,publisherCandidates:[{asin:'B000000001',title:'Example Adventure Nintendo Switch',platforms:['Nintendo Switch'],publishers:['Nintendo'],publisherSource:'amazon-manufacturer'}],msrpCandidates:[{asin:'B000000001',title:'Example Adventure Nintendo Switch',platforms:['Nintendo Switch'],msrp:5999,msrpSource:'amazon-list-price'}]};renderFloorPricer();`);
  assert.match(switchLoad.element('#floorPricer').innerHTML,/shelf rounding: \$55\.00/);
  assert.match(switchLoad.element('#floorPricer').innerHTML,/MSRP <strong>\$59.99<\/strong>/);
  assert.match(switchLoad.element('#floorPricer').innerHTML,/data-floor-act="add">/);
  assert.equal(switchLoad.run('floorCur.directEbay'),undefined,'No automatic eBay tab work for fixed MSRP');
  console.log('PASS Switch release-date enrichment, rounded MSRP UI and no unrelated sale checks');
  switchLoad.run(`floorCur.amazon.msrpCandidates.push({...floorCur.amazon.msrpCandidates[0],asin:'B000000002',msrp:6999});
    floorCur.gamestopStock={state:'out'};floorCur.fullLoading=false;floorCur.salesLoading=false;
    floorCur.product['cib-price']=3555;floorCur.sales={cib:[{title:'Example Adventure Nintendo Switch Complete',price:4500}]};
    runFloorEbaySearch=async()=>{};runFloorTargetedEbay=async()=>{};renderFloorPricer();`);
  assert.ok(switchLoad.run('floorResult(floorCur).r.price')>0,'Conflicting MSRP still produces an automatic shelf price');
  assert.equal(switchLoad.run('floorResult(floorCur).b.need'),undefined);
  assert.match(switchLoad.element('#floorPricer').innerHTML,/Automatic price · MSRP review later/);
  assert.match(switchLoad.element('#floorPricer').innerHTML,/data-floor-act="add">/,'MSRP conflict does not disable Add');
  assert.match(switchLoad.element('#floorPricer').innerHTML,/class="floor-typed" hidden/,'No forced manual-price field');
  assert.match(switchLoad.run('floorBasisInfo(floorResult(floorCur).b).reviewNotes.join(" ")'),/MSRP fallback.*owner review later/,'Saved pricing provenance retains the owner review note');
  console.log('PASS conflicting MSRP falls back automatically, allows Add and saves a review note without staff input');
  switchLoad.run(`floorCur={product:{id:'12','product-name':'Example Adventure','console-name':'Nintendo Switch',
      'release-date':'2017-03-03','gamestop-price':3499,'loose-price':999,upc:'123456789012'},
    condition:'loose',quickPricingEnabled:true,sales:{loose:[]},gamestopStock:{state:'loading'}};
    fetchFloorQuickSales=async()=>({sales:{loose:[{title:'Example Adventure Nintendo Switch cartridge only',price:1799}]}});
    renderFloorPricer();`);
  assert.match(switchLoad.element('#floorPricer').innerHTML,/data-floor-act="add" disabled/);
  assert.equal(switchLoad.run('floorCur.directEbay'),undefined,'No eBay tabs while deciding the in-stock rule');
  switchLoad.run(`floorCur.gamestopStock={state:'out',title:'Example Adventure Nintendo Switch'};renderFloorPricer();`);
  await tick();
  assert.equal(switchLoad.run('floorResult(floorCur).r.price'),2000,'Out-of-stock transition loads ordinary quick sales');
  switchLoad.run(`floorCur.gamestopUrl='https://www.gamestop.com/example';
    fetchFloorGameStopStock=()=>new Promise(resolve=>{resolveSwitchStock=resolve;});
    loadFloorGameStopStock(floorCur);`);
  assert.equal(switchLoad.run('floorCur.gamestopStock.state'),'loading','Loose stock checks are not skipped after entering quick mode');
  switchLoad.run(`resolveSwitchStock({state:'in',title:'Example Adventure Nintendo Switch'});`);
  await tick();
  switchLoad.run(`floorCur.gamestopStock={state:'in',title:'Example Adventure Nintendo Switch'};
    floorCur.amazon={publisherCandidates:[{asin:'B000000001',title:'Example Adventure Nintendo Switch',publishers:['Nintendo'],publisherSource:'amazon-publisher'}]};renderFloorPricer();`);
  assert.equal(switchLoad.run('floorResult(floorCur).r.price'),3500);
  assert.match(switchLoad.element('#floorPricer').innerHTML,/GameStop pre-owned \$34.99 matched → nearest \$5 shelf rounding: \$35.00/);
  switchLoad.run(`floorCur.amazon.publisherCandidates[0].publishers=['Ubisoft'];renderFloorPricer();`);
  assert.equal(switchLoad.run('floorResult(floorCur).r.price'),3000);
  assert.match(switchLoad.element('#floorPricer').innerHTML,/data-floor-act="add">/);
  console.log('PASS loose Switch stock transitions restore quick pricing and display rounded publisher-based prices');
  const matching = engine();
  matching.run(`computeCalls=0; const originalCompute=floorComputeListingMismatch;
    floorComputeListingMismatch=(...args)=>{computeCalls++;return originalCompute(...args);};
    for(let i=0;i<100;i++) floorListingMismatch('Example Game PS4 CIB',product);`);
  assert.equal(matching.run('computeCalls'),1,'unchanged titles do not repeat expensive matching on every render');
  assert.equal(matching.run(`floorListingMismatch('Example Game PS4 CIB',{...product,'product-name':'Other Game'})`), 'Listing does not confirm the selected game or product');
  assert.equal(matching.run(`floorListingMismatch('Example Game PS4 CIB',{...product,'console-name':'Playstation 5'})`), 'Different platform');
  matching.run(`floorListingMismatch('Example Game PS4 CIB',{...product,genre:'Systems'});
    floorListingMismatch('Example Game PS4 + Controller',product);`);
  assert.equal(matching.run('computeCalls'),5,'identity, platform, genre and title changes invalidate matching');
  matching.run(`floorListingMismatch('Example Game PS4 CIB',product);
    settings.flatItems={keywords:['Example Game']};
    floorListingMismatch('Example Game PS4 CIB',product);`);
  assert.equal(matching.run('computeCalls'),6,'changed hardware classification cannot reuse a game match');
  matching.run(`for(let i=0;i<2010;i++) floorListingMismatch('Other Game '+i,product);`);
  assert.equal(matching.run('floorListingMatchCache.size'),2000,'cache stays bounded throughout a long shift');
  const redraw = engine();
  redraw.run(`renderCount=0; renderFloorPricer=()=>{renderCount++;}; floorCur={product,condition:'cib'};
    for(let i=0;i<10;i++)queueFloorPricerRender(floorCur,'cib');`);
  assert.equal(redraw.run('renderCount'),0,'background progress cannot render recursively');
  await new Promise(r=>setTimeout(r,10));
  assert.equal(redraw.run('renderCount'),1,'one paint for a burst of progress updates');
  redraw.run(`queueFloorPricerRender(floorCur,'cib');floorCur={product,condition:'loose'};`);
  await new Promise(r=>setTimeout(r,10));
  assert.equal(redraw.run('renderCount'),1,'queued old-game updates cannot overwrite a new lookup');
  console.log('PASS bounded matching reuse and coalesced background redraws preserve identity and cancellation');
  const primary = deferred(), related = deferred(), stock = deferred(), calls = [];
  const e = engine((route, params) => {
    calls.push([route, params]);
    if (route === 'pc/sales') return primary.promise;
    if (route === 'pc/products') return related.promise;
    if (route === 'gamestop/stock') return stock.promise;
    throw Error(route);
  });
  e.run('amazonSet=true; settings.floorPremiums=[{phrase:"Example Game",pct:20}]; floorCur={product,condition:"cib",sales:null,amazon:{loading:true},pick:null};');
  const loading = e.run('loadFloorSales(product)');
  assert.deepEqual(calls.map(c => c[0]), ['pc/sales', 'pc/products'], 'selected sales start before related search');
  primary.resolve({ sales: { cib: [sale] }, gamestopUrl: 'https://www.gamestop.com/products/example/123.html' });
  await tick();
  assert.equal(calls.at(-1)[0], 'gamestop/stock', 'stock starts while related search is still pending');
  assert.equal(e.run('floorResult(floorCur).r'), null);
  assert.equal(e.run('floorEstimate(floorCur).price'), 3000, 'preview applies the configured premium');
  let html = e.element('#floorPricer').innerHTML;
  assert.match(html, /Estimate<\/span><strong>\$30.00/);
  assert.match(html, /Estimate may change/);
  assert.match(html, /data-floor-act="add" disabled/);
  assert.match(html, /Example Game PS4 CIB/);
  related.resolve({ products: [] });
  await loading;
  assert.equal(calls.filter(c => c[0] === 'pc/sales').length, 1, 'primary request is reused');
  assert.equal(calls.filter(c => c[0] === 'gamestop/stock').length, 1, 'stock request is not duplicated');
  assert.equal(e.run('floorCur.salesLoading'), false);
  assert.equal(e.run('floorResult(floorCur).r'), null, 'stock and Amazon still block the final price');
  stock.resolve({ state: 'out', title: 'Example Game PS4' }); await tick();
  assert.equal(e.run('floorResult(floorCur).r'), null, 'Amazon still blocks the final price');
  e.run('floorCur.amazon={found:false};renderFloorPricer()');
  assert.equal(e.run('floorResult(floorCur).r.price'), 3000);
  html = e.element('#floorPricer').innerHTML;
  assert.match(html, /Needs review<\/span><strong>\$30.00/);
  assert.match(html, /data-floor-act="add">/);
  assert.equal(e.run('floorEstimate({...floorCur,sales:{},salesLoading:true})'), null, 'no estimate without valid evidence');
  assert.equal(e.run('floorResult({...floorCur,salesLoading:true,typed:4000}).r.price'), 4000, 'explicit typed override remains available');
  e.run('floorCur={...floorCur,product:{...product,"product-name":"Concord"},salesLoading:true,sales:{cib:[{...sale,title:"Concord PS5 CIB"}]}}');
  assert.equal(e.run('floorEstimate(floorCur)'), null, 'Dead Games hold also blocks estimates');
  console.log('PASS early selected sales, parallel stock, premium-aware estimate, final-price safeguards and Dead Games hold');

  // Exercise the actual source callbacks/render loop: GameStop plus one eBay,
  // then pairs without waiting for Amazon; late catalog evidence is re-evaluated.
  const gsGate = deferred(), saleGate = deferred(), catalogGate = deferred(), ebayJobs = [];
  const live = engine((route) => {
    if (route === 'pc/sales') return saleGate.promise;
    if (route === 'pc/products') return catalogGate.promise;
    throw Error(route);
  });
  let gsStarted = false;
  live.ctx.window = {
    P2WGameStopHelper: { check: () => { gsStarted = true; return gsGate.promise; } },
    P2WEbayHelper: { targetedAvailable: async () => true, checkTargeted: url => {
      const job = deferred(); ebayJobs.push({ ...job, url }); return job.promise;
    } }
  };
  live.run('amazonSet=true;floorCur={product,condition:"cib",sales:null,amazon:{loading:true},pick:null}');
  const liveLoad = live.run('loadFloorSales(product)');
  const rows = [2500, 2400, 2300, 2200].map((price, i) => ({ ...sale, price, url: `https://www.ebay.com/itm/${123456789012 + i}` }));
  saleGate.resolve({ sales: { cib: rows }, gamestopUrl: 'https://www.gamestop.com/products/example/123.html' });
  await tick(); assert.equal(gsStarted, true); assert.equal(ebayJobs.length, 1, 'First eBay starts before GameStop completes');
  ebayJobs[0].resolve({ id: '123456789012', state: 'ended', title: sale.title }); await tick();
  assert.equal(ebayJobs.length, 1, 'GameStop retains the second slot');
  gsGate.resolve({ state: 'out', title: 'Example Game PS4' }); await tick();
  assert.equal(ebayJobs.length, 3, 'Next pair starts before Amazon and catalog finish');
  ebayJobs[1].resolve({ id: '123456789013', state: 'sold', title: sale.title, price: 2400 });
  ebayJobs[2].resolve({ id: '123456789014', state: 'ended', title: sale.title }); await tick();
  assert.equal(live.run('floorResult(floorCur).r'), null, 'Final price still waits for all sources');
  catalogGate.resolve({ products: [] }); await liveLoad;
  live.run('floorCur.amazon={found:false};renderFloorPricer()'); await tick();
  assert.equal(ebayJobs.length, 3, 'Source completion does not repeat checks');
  assert.equal(live.run('floorResult(floorCur).b.basis'), 2400);
  assert.equal(live.run('floorCur.ebayChecks.results["123456789013"].state'), 'sold');
  console.log('PASS GameStop/first-sale overlap, subsequent pairs during Amazon loading and final source gating');

  let count = 0; const catalog = deferred();
  const cached = engine(() => { count++; return catalog.promise; });
  const a = cached.run('pcReadRequest("pc/products",{q:"  Example   Game PS4 "})');
  const b = cached.run('pcReadRequest("pc/products",{q:"example game ps4"})');
  assert.equal(count, 1);
  catalog.resolve({ products: [product] });
  const [ra, rb] = await Promise.all([a, b]);
  ra.products[0]['product-name'] = 'Mutated';
  assert.equal(rb.products[0]['product-name'], product['product-name']);
  await cached.run('pcReadRequest("pc/products",{q:"EXAMPLE GAME PS4"})');
  assert.equal(count, 1);
  cached.run('for(const v of pcReadCache.values())v.expires=0');
  await cached.run('pcReadRequest("pc/products",{q:"example game ps4"})');
  assert.equal(count, 2, 'expired reads refresh');
  let attempts = 0;
  const failed = engine(() => { if (++attempts === 1) throw Error('Temporary failure'); return { products: [] }; });
  await assert.rejects(failed.run('pcReadRequest("pc/products",{q:"Example"})'));
  await failed.run('pcReadRequest("pc/products",{q:"Example"})');
  assert.equal(attempts, 2, 'failures remain retryable');
  for (const first of [{salesPageUnconfirmed:true,sales:{loose:[],cib:[],new:[]}},{sales:null}]) {
    let reads=0;
    const e=engine(()=>++reads===1?first:{sales:{loose:[],cib:[sale],new:[]}});
    const fetch=()=>e.run('fetchFloorQuickSales(product)');
    const [one,two]=await Promise.all([fetch(),fetch()]);
    assert.equal(reads,1);
    assert.ok(one.error && two.error);
    assert.equal((await fetch()).sales.cib[0].price,sale.price);
    assert.equal(reads,2);
  }
  let blankReads=0;
  const blank=engine(()=>{blankReads++;return {sales:{loose:[],cib:[],new:[]}};});
  await blank.run('fetchFloorQuickSales(product)');
  await blank.run('fetchFloorQuickSales(product)');
  assert.equal(blankReads,1,'A confirmed empty table remains cacheable');
  console.log('PASS in-flight reuse, canonical search keys, isolated objects, expiration and failure retries');

  const oldPrimary = deferred(), oldSearch = deferred(), oldCalls = [];
  const old = engine((route, params) => { oldCalls.push([route, params]); return route === 'pc/sales' ? oldPrimary.promise : oldSearch.promise; });
  old.run('floorCur={product,condition:"cib",sales:null}');
  const stale = old.run('loadFloorSales(product)');
  old.run('floorCur={product:{...product,id:"99"},condition:"cib",sales:null}');
  oldPrimary.resolve({ sales: { cib: [sale] } }); oldSearch.resolve({ products: [{ ...product, id: '2' }] });
  await stale;
  assert.equal(old.run('floorCur.product.id'), '99');
  assert.equal(old.run('floorCur.sales'), null);
  assert.equal(oldCalls.length, 2, 'superseded lookup does not queue more PC requests');
  console.log('PASS replaced lookups cannot overwrite the current game or queue more PriceCharting reads');

  const sky = { id: '1', 'product-name': 'Trigger Happy - Swap Force, Spring Time', 'console-name': 'Skylanders', 'loose-price': 1200 };
  const pending = new Map(); let active = 0, peak = 0;
  const parallel = engine(); parallel.ctx.sky = sky;
  parallel.ctx.request = async (route, params) => {
    if (route === 'pc/products') return { products: [2, 3, 4].map(id => ({ ...sky, id: String(id), 'product-name': 'Trigger Happy' })) };
    const d = deferred(); pending.set(String(params.id), d); peak = Math.max(peak, ++active);
    const result = await d.promise; active--; return result;
  };
  const gathering = parallel.run('fetchFloorProductSales(sky,request)'); await tick();
  assert.equal(peak, 3);
  const row = { title: 'Springtime Trigger Happy with original box', price: 3000, url: sale.url };
  pending.get('3').resolve({ sales: { cib: [row] } }); await tick();
  assert.ok(pending.has('4')); assert.equal(peak, 3);
  pending.get('4').resolve({ sales: { loose: [row] } });
  pending.get('2').resolve({ sales: { loose: [row] } });
  pending.get('1').resolve({ sales: { cib: [row] } });
  const gathered = await gathering;
  assert.equal(gathered.sales.loose.length, 1);
  assert.equal(gathered.sales.loose[0].sourcePcId, '1', 'primary source wins regardless of finish order');
  assert.equal(gathered.sales.loose[0].sourceCondition, 'cib');
  console.log('PASS bounded parallel figure requests preserve conditions, deduplication and source ordering');
})().catch(err => { console.error(err); process.exitCode = 1; });

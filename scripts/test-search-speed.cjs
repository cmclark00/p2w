'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const ctx=vm.createContext({console,Date,URL,URLSearchParams,AbortController,AbortSignal,setTimeout,clearTimeout,
  localStorage:{getItem:()=>null},document:{querySelector:()=>null,addEventListener(){}}});
const run=s=>vm.runInContext(s,ctx);
run(fs.readFileSync('trade-in/dead-games.js','utf8'));
run(fs.readFileSync('trade-in/app.js','utf8').replace(/\binit\(\);\s*$/,''));
run("auth.enabled=true; auth.role='staff'; floorItemCacheAvailable=true");
const call=(fn,...args)=>{ctx.args=args;return run(fn+'(...args)');};
const today=new Date().toISOString().slice(0,10);
(async()=>{
  const nodes={};
  const originalQuery=ctx.document.querySelector;
  ctx.document.querySelector=sel=>nodes[sel]??={};
  run("tokenSet=true; pcArchiveOnly=true; auth.role='manager'");
  for(const [source,products,ok] of [
    ['hit',[{id:1,'product-name':'Super Mario'}],false],
    ['guide',[{id:1,'product-name':'Super Mario'}],false],
    ['fetch',[],false],['fetch',[{}],false],
    ['fetch',[{id:1,'product-name':'Super Mario'}],true]
  ]){
    ctx.fetch=async url=>{
      assert.match(url,/route=pc%2Fproducts&q=super\+mario&test=1/);
      return {ok:true,status:200,headers:{get:()=>source},json:async()=>({status:'success',products})};
    };
    await call('testToken');
    assert.equal(nodes['#tokenStatus'].textContent.startsWith('Connected'),ok);
    assert.equal(nodes['#tokenTest'].disabled,false);
  }
  run("tokenSet=false; pcArchiveOnly=false; auth.role='staff'");
  ctx.document.querySelector=originalQuery;
  const meter=call('newFloorStats');
  let calls=0;
  ctx.fetch=async()=>({ok:true,status:200,headers:{get:()=>++calls===1?'fetch':'hit'},json:async()=>({id:123})});
  await call('pcReadRequest','pc/product',{id:123},meter);
  await call('pcReadRequest','pc/product',{id:123},meter);
  await call('pcReadRequest','pc/product',{id:124},meter);
  assert.deepEqual([meter.pcFetch,meter.pcLocal,meter.pcHit,calls],[1,1,1,2]);
  call('floorHelperCount',meter,{helperRead:'cached'});
  call('floorHelperCount',meter,{helperRead:'joined'},true);
  call('floorHelperCount',meter,{helperRead:'opened'});
  assert.deepEqual([meter.helperHits,meter.openedPages,meter.openedItems],[2,1,0]);
  for (const [game,platform,tag] of [['Mario Kart 8 Deluxe','Nintendo Switch','Switch'],['Burnout 3 Takedown','Xbox','Xbox']]) {
    const product={id:'37433','product-name':game,'console-name':platform,'cib-price':3800};
    const other={...product,id:'765','console-name':'PAL '+platform};
    const rows=Array.from({length:5},(_,i)=>({title:game+' '+tag+' CIB Complete',date:today,
      price:3400+i*100,url:'https://www.ebay.com/itm/'+(100000000001+i)}));
    const cur={product,condition:'cib',stats:call('newFloorStats')};
    let reads=0, warm=false;
    const page={sales:{cib:rows,loose:[],new:[]}};
    const bundle={sales:{cib:[{...rows[0],title:game+' '+tag+' Bundle Lot of 5 Games USA',price:9999,url:'https://www.ebay.com/itm/200000000009'}]}};
    const request=async(route,{id})=>{
      if(route==='pc/products')return {products:[product,other]};
      if(route==='pc/sales-saved')return {pages:warm?{'765':bundle}:{}};
      if(id===product.id)return page;
      reads++;return bundle;
    };
    const fetch=()=>call('fetchFloorGameSales',product,request,cur);
    run('pcArchiveOnly=true');
    warm=true;
    const archived=await fetch();
    assert.equal(archived.sales.cib.length,5,'unrelated bundles excluded');
    assert.equal(reads,0);
    const missing=await call('fetchFloorGameSales',product,async(route,params)=>{
      if(route==='pc/sales'){
        assert.equal(params.id,product.id);
        return {archiveMissing:true,sales:{loose:[],cib:[],new:[]}};
      }
      return request(route,params);
    },cur);
    assert.equal(missing.sales.cib.length,0);
    assert.equal(missing.salesError,null);
    assert.equal(missing.salesSources.length,1);
    assert.equal(call('floorSalesWarnings',['A: PriceCharting blocked sales pages (HTTP 403).','B: PriceCharting blocked sales pages (HTTP 403).']),'PriceCharting blocked sales pages (HTTP 403).');
    run('pcArchiveOnly=false');
    warm=false;
    assert.equal((await fetch()).deferredEditions,1,game);
    assert.equal(reads,0);
    warm=true;
    assert.equal((await fetch()).sales.cib.length,5);
    assert.equal(reads,0);
    warm=false; cur.allEditions=true;
    assert.equal((await fetch()).sales.cib.length,5);
    assert.equal(reads,1);
    cur.allEditions=false;
    page.sales.cib=rows.slice(0,2);
    assert.equal((await fetch()).deferredEditions,0);
    assert.equal(reads,2);
    const sale=rows[0],id=call('floorSaleKey',sale);
    let tabs=0;
    const helper={checkTargeted:async()=>{tabs++;return {state:'unknown',helperRead:'opened'};}};
    const now=Math.floor(Date.now()/1000);
    ctx.api=async()=>({now,item:{...sale,id,state:'sold',source:'browser-helper',checkedAt:now}});
    const original=(fresh=false)=>call('floorReadOriginal',cur,helper,sale.url,false,fresh,sale,product,undefined,true);
    assert.equal((await original()).sharedOriginal,true);
    ctx.api=async()=>({now,item:null,unreadable:{title:sale.title,conditionText:''}});
    assert.equal((await original()).recentlyUnreadable,true);
    assert.equal(tabs,0);
    await original(true);
    assert.equal(tabs,1);
    ctx.api=async()=>({now,item:null,unreadable:{title:'Another edition',conditionText:''}});
    await original();
    assert.equal(tabs,2);
    assert.match(call('floorStatsHtml',cur,{}),/2 listing tabs opened/);
    let pairs=0;
    const lookup=async route=>{
      if(route==='ebay/search-wait')return {busy:false};
      assert.equal(route,'ebay/search-pair');
      return {clean:{now,entry:null},review:{now,entry:null},lease:{busy:++pairs===1}};
    };
    const snapshots=await call('floorSearchPair',cur,lookup,{},null,true,()=>false,[]);
    assert.equal(pairs,2);assert.equal(snapshots.length,2);
    assert.equal(cur.stats.joined,1);
    pairs=0;
    await call('floorSearchPair',cur,lookup,{},null,true,()=>true,[]);
    assert.equal(pairs,1,'A cancelled follower never reads another snapshot');
    const leases=[];
    await call('floorSearchPair',cur,async()=>({lease:{owner:'owner'},clean:{now,entry:null},review:{now,entry:null}}),{},null,true,()=>false,leases);
    assert.equal(leases[0].owner,'owner');
  }
  console.log('PASS repeat reads, skipped and expanded editions, bundles, auxiliary originals, cooldowns and joined scans');
})().catch(e=>{console.error(e);process.exitCode=1;});

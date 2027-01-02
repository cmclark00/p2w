'use strict';
const fs = require('node:fs'), vm = require('node:vm'), assert = require('node:assert/strict');
const elements = new Map();
const element = key => { if (!elements.has(key)) elements.set(key, { value: '', innerHTML: '', addEventListener() {} }); return elements.get(key); };
const ctx = vm.createContext({ console, Date, URL, AbortSignal, setTimeout, clearTimeout,
  localStorage: { getItem: () => null, setItem() {} }, document: { querySelector: element, addEventListener() {} } });
vm.runInContext(fs.readFileSync('trade-in/dead-games.js', 'utf8'), ctx);
vm.runInContext(fs.readFileSync('trade-in/app.js', 'utf8').replace(/\binit\(\);\s*$/, ''), ctx);
const invoke = (name, ...args) => { ctx.args = args; return vm.runInContext(`${name}(...args)`, ctx); };
const product = { 'product-name': 'Example Game', 'console-name': 'Playstation 4', 'cib-price': 3000 };
const sale = (price, id, title = 'Example Game PS4 CIB') => ({ title, price, date: '2026-10-19', url: `https://www.ebay.com/itm/${id}` });
const cur = (p = product, rows = [sale(3000, '111111111111'), sale(2000, '222222222222'), sale(1000, '333333333333')]) =>
  ({ product: p, condition: 'cib', sales: { cib: rows }, pick: null, typed: null, amazon: { found: false } });
const check = (c, index, helper, progress = () => {}, cancel = () => false) => invoke('verifyFloorEbaySale', c, index, progress, cancel, helper);
const result = c => invoke('floorResult', c);
const verified = (id, price, title = 'Example Game PS4 CIB', state = 'sold') => ({ id, price, title, state });
(async () => {
  for (const [name,system,title] of [
    ['Zelda Skyward Sword [Soundtrack Bundle]','Wii','Zelda Skyward Sword Nintendo Wii CIB'],
    ['Example Game [Steelbook Edition]','Playstation 4','Example Game PS4 CIB']
  ]) {
    const selected={id:'123','product-name':name,'console-name':system,'cib-price':2000};
    const id='123456789012';
    const card={...sale(3500,id,title),id,date:invoke('floorSaleAgeWindow').today,state:'sold',shipping:0,conditionText:'Pre-Owned'};
    const c={...cur(selected,[]),salesLoading:true,researchRequested:true,directEbay:{condition:'cib',compHistory:true,
      result:{state:'ready',sales:[]},standard:{condition:'cib',result:{state:'ready',sales:[card]}}}};
    assert.equal(invoke('floorEbayCandidates',c,1,true).length,0,'wait for the standard catalog holder');
    assert.equal(c.ebayChecks,undefined);
    c.salesLoading=false;
    c.standardGame=cur(invoke('floorStandardGame',selected),[]);
    const planned=invoke('floorEbayCandidates',c,1,true)[0];
    assert.equal(planned?.key,id,name);
    assert.equal(planned.holder,c.standardGame);
    c.standardGame.ebayChecks={results:{[id]:verified(id,3500,title)}};
    assert.equal(invoke('floorEbayCandidates',c,1,true).length,0);
  }
  {
    const originalApi = ctx.api, store = new Map();
    const now = Math.floor(Date.now()/1000);
    const dated = {...sale(3500, '123456789000'), itemPrice:3000, date:new Date().toISOString().slice(0,10)};
    const raw = {...verified('123456789000', 3000), source:'browser-helper', checkedAt:now, statusText:'private',
      conditionText:'Good', photos:['https://i.ebayimg.com/images/g/OK/s-l500.jpg']};
    let reads = 0, writes = 0, tabs = 0;
    ctx.api = async (route, {params,method,body}) => {
      assert.equal(route,'ebay/item-cache');
      const key = JSON.stringify(params);
      if (method === 'POST') { writes++; store.set(key,body); return {}; }
      reads++;
      return {now,item:store.get(key)};
    };
    const helper = {checkTargeted:async()=>{tabs++; return raw;}};
    const get = (row=dated, c={}, retry=false, fresh=false) =>
      invoke('floorComparisonItem', c, helper, row.url, retry, fresh, row);
    vm.runInContext("auth.enabled=true; auth.role='staff'",ctx);
    await get();
    assert.equal(reads,0,'Older cache service receives no item requests');
    vm.runInContext('floorItemCacheAvailable=true',ctx);
    const first = await get();
    invoke('floorSaveOriginal',dated,first,{state:'sold'});
    const second = await get();
    assert.equal(second.sharedOriginal,true);
    assert.equal(second.statusText,undefined);
    assert.equal(second.photos[0],raw.photos[0]);
    assert.equal(tabs,2,'Second register reuses the listing');
    const offline={checkTargeted:async()=>{throw Error('No live tabs during the pause');}};
    ctx.offline=offline;
    vm.runInContext('floorEbayPauses.set(offline,{until:Date.now()+60000})',ctx);
    assert.equal((await invoke('floorComparisonItem',{},offline,dated.url,false,false,dated)).sharedOriginal,true);
    assert.equal((await invoke('floorComparisonItem',{},offline,dated.url,false,false,{...dated,itemPrice:3100})).paused,true);
    delete ctx.offline;
    assert.equal(reads,4,'Both requests still check the shared cache');
    assert.equal(invoke('floorEbayResult',dated,product,second,'new').state,'mismatch');
    invoke('floorSaveOriginal',dated,second,{state:'sold'});
    invoke('floorSaveOriginal',dated,raw,{state:'mismatch'});
    invoke('floorSaveOriginal',dated,{...raw,state:'multi-sold'},{state:'sold'});
    assert.equal(writes,1);
    await get({...dated,itemPrice:3100});
    await get({...dated,date:'2025-01-01'});
    await get(dated,{directEbay:{refreshPages:true}});
    await get(dated,{},true);
    await get(dated,{},false,true);
    assert.equal(tabs,7,'Price, date and explicit rechecks bypass the old original');
    assert.equal(reads,6);
    const unreadable = {source:'browser-helper',state:'unknown',checkedAt:now};
    invoke('floorRememberOriginal',dated,unreadable);
    assert.equal((await get()).sharedOriginal,true,'A verified shared original wins over a local failure');
    store.values().next().value.checkedAt = now - 86400;
    assert.equal((await get()).recentlyUnreadable,true);
    await get({...dated,itemPrice:3100});
    await get({...dated,title:'A new listing'});
    await get({...dated,date:new Date(Date.now()-86400000).toISOString().slice(0,10)});
    await get(dated,{directEbay:{refreshPages:true}});
    await get(dated,{},true);
    await get(dated,{},false,true);
    assert.equal(tabs,13,'A different transaction or an explicit check still reads the original');
    invoke('floorRememberOriginal',dated,{...unreadable,checkedAt:now-300});
    await get();
    assert.equal(tabs,14,'The pause expires five minutes after the failed read');
    for (const reason of ['cancelled','ebay-service-error','helper-disconnected']) {
      invoke('floorRememberOriginal',dated,{...unreadable,reason});
      assert.equal((await get()).state,'sold',reason);
    }
    invoke('floorRememberOriginal',dated,unreadable);
    invoke('floorRememberOriginal',dated,raw);
    ctx.api=async()=>{throw new Error('Cache unreachable');};
    await get();
    assert.equal(tabs,18,'A recovered original clears the pause even during a cache outage');
    vm.runInContext('auth.enabled=false; auth.role=null; floorItemCacheAvailable=false',ctx);
    ctx.api = originalApi;
  }
  for (const [name, system, platform] of [['Final Fantasy XV','Playstation 4','PS4'],['Hogwarts Legacy','Playstation 5','PS5']]) {
    const base = {...product,'product-name':name,'console-name':system};
    const id='892123456789', title=name+' '+platform+' CIB';
    const row={...sale(3000,id,title),date:new Date().toISOString().slice(0,10)};
    const earlier={...row,date:new Date(Date.now()-86400000).toISOString().slice(0,10),title:name+' Deluxe Edition '+platform+' CIB'};
    const c=cur({...base,'cib-price':2000,id:'variant','product-name':name+' [Deluxe Edition]'},[earlier]);
    invoke('floorRememberOriginal',earlier,{source:'browser-helper',state:'unknown'});
    let hits=0;
    const helper={targetedAvailable:async()=>true,checkTargeted:async()=>{hits++;return verified(id,3000,title);}};
    const scan=()=>invoke('runFloorTargetedEbay',c,()=>{},()=>false,helper);
    await scan();
    assert.equal(c.ebayChecks?.results[id]?.state,'unknown',name);
    assert.equal(hits,0);
    c.standardGame=cur(base,[row]);
    await scan();
    assert.equal(c.standardGame.ebayChecks?.results[id]?.state,'sold',name);
    assert.equal(hits,1);
    // A different date also cannot inherit a cached sale from another register.
    const savedApi=ctx.api;
    const now=Math.floor(Date.now()/1000);
    vm.runInContext("auth.enabled=true; auth.role='staff'; floorItemCacheAvailable=true",ctx);
    ctx.api=async (route,{params})=>({now,item:params.date===earlier.date
      ? {...verified(id,3000,title),source:'browser-helper',checkedAt:now} : null});
    const next=cur(c.product,[earlier]);
    const ended={...helper,checkTargeted:async()=>{hits++;return verified(id,3000,title,'ended');}};
    await invoke('runFloorTargetedEbay',next,()=>{},()=>false,ended);
    assert.equal(hits,1);
    next.standardGame=cur(base,[row]);
    await invoke('runFloorTargetedEbay',next,()=>{},()=>false,ended);
    assert.equal(hits,2,name);
    assert.equal(next.standardGame.ebayChecks.results[id].state,'ended',name);
    vm.runInContext('auth.enabled=false; auth.role=null; floorItemCacheAvailable=false',ctx);
    ctx.api=savedApi;
  }
  const errorPage={state:'unknown',reason:'ebay-service-error'};
  for (const recovered of [false,true]) {
    const helper={}, pauses=new WeakMap(), controller=new AbortController();
    pauses.set(helper,{until:Date.now()-1});
    let finish, reads=0;
    const probe=invoke('floorPacedEbayRead',helper,null,()=>new Promise(resolve=>{finish=resolve;}),pauses);
    const queued=signal=>invoke('floorPacedEbayRead',helper,signal,async()=>{reads++;return {state:'ready'};},pauses);
    const cancelled=queued(controller.signal), sibling=queued(null);
    controller.abort();
    const early=await Promise.race([cancelled,new Promise(resolve=>setImmediate(()=>resolve(null)))]);
    assert.equal(early?.reason,'cancelled','An aborted waiter must settle before the other scan replies');
    assert.equal(reads,0,'Cancelling a waiter does not unlock another scan');
    finish(recovered ? {state:'ready'} : errorPage);
    await probe;
    const reply=await sibling;
    assert.equal(reads,recovered?1:0);
    assert.equal(recovered?reply.state:reply.paused,recovered?'ready':true);
  }
  {
    const c=cur({...product,'product-name':'Attack on Titan','cib-price':2624},[]);
    const card={id:'940040904235',url:'https://www.ebay.com/itm/940040904235',
      title:'Attack On Titan - Sony PlayStation 4, PS4 - GREAT CONDITION',state:'sold',
      date:new Date(Date.now()-86400000).toISOString().slice(0,10),price:3824,shipping:2781,
      conditionText:'Pre-Owned',sellerCountry:'Canada',locationSource:'ebay-located-in',source:'ebay-search'};
    c.directEbay={result:{state:'ready',sales:[card]}};
    const row=invoke('floorSales',c).find(s=>s.id===card.id);
    const proof=invoke('floorEbayResult',row,c.product,{...card,conditionText:'Good'},'cib');
    assert.equal(proof.state,'sold');
    for(const price of [5499,3825,6605])
      assert.equal(invoke('floorEbayResult',row,c.product,{...card,price},'cib').state,'price');
    c.ebayChecks={results:{[card.id]:proof}};
    assert.equal(result(c).b.basis,6605);
    assert.equal(result(c).r.price,6500);
  }
  const realTimer = ctx.setTimeout;
  ctx.setTimeout = fn => setImmediate(fn);
  // A cheaper sale can still decide whether a high Amazon ask counts.
  for (const [name,system] of [['Gotcha Force','Gamecube'],['Haunting Ground','Playstation 2']]) {
    for (const [amazon,gs,state,expected,calls] of [
      [62000,45000,'ended',62000,1], [50201,45000,'offer',50201,1],
      [62000,45000,'sold',45000,1], [50200,45000,'ended',50200,0],
      [62000,65000,'ended',65000,0], [40000,45000,'ended',45000,0],
    ]) {
      const id='147258369001',title=name+' '+system+' CIB Complete';
      const row={...sale(41000,id,title),date:new Date(Date.now()-86400000).toISOString().slice(0,10)};
      const c=cur({...product,'product-name':name,'console-name':system,'cib-price':42000,'gamestop-price':gs},[row]);
      c.amazon={found:true,title:name,platforms:[system],offers:[{price:amazon,sub:'very_good'}]};
      let count=0;
      const helper={targetedAvailable:async()=>true,checkTargeted:async()=>{
        count++;
        return {...verified(id,row.price,title,state),confirmedUnsold:state==='ended'};
      }};
      await invoke('runFloorTargetedEbay',c,()=>{},()=>false,helper);
      await invoke('runFloorTargetedEbay',c,()=>{},()=>false,helper);
      assert.equal(count,calls,name+' '+amazon+' '+gs+' '+state);
      assert.equal(result(c).b.basis,expected);
    }
  }
  for(const side of ['standard','variant']){
    const id='147258369003', p={...product,'cib-price':40000,'gamestop-price':0};
    const variant={...p,id:'123','product-name':'Example Game [Deluxe Edition]'};
    const c=cur(variant,[]); c.standardGame=cur(p,[]);
    const target=side==='standard'?c.standardGame:c;
    const other=side==='standard'?c:c.standardGame;
    other.product['gamestop-price']=45000;
    const title=target.product['product-name']+' PS4 CIB';
    target.sales.cib=[{...sale(37000,id,title),date:new Date(Date.now()-86400000).toISOString().slice(0,10)}];
    const amazon={found:true,title:target.product['product-name'],platforms:['Playstation 4'],offers:[{price:62000,sub:'very_good'}]};
    if(side==='standard')c.amazon.standard=amazon;
    else c.amazon=amazon;
    assert.equal(result(c).b.basis,45000,side);
    let calls=0;
    await invoke('runFloorTargetedEbay',c,()=>{},()=>false,{targetedAvailable:async()=>true,checkTargeted:async()=>{
      calls++;return {...verified(id,37000,title,'ended'),confirmedUnsold:true};
    }});
    assert.equal(calls,1,side);
    assert.equal(target.ebayChecks.results[id].state,'ended');
    assert.equal(result(c).b.basis,62000,side);
  }
  // A staff refresh of the sold search can recover one timed-out original.
  // Do not retry automatically, or revive offers or a different transaction.
  for (const [name,system] of [['Sonic Riders','Gamecube'],['Ico','Playstation 2']]) {
    for (const mode of ['recover','offer','changed','offline','wrong','outage','cancel','unclear']) {
      vm.runInContext('floorUnreadableItems.clear()',ctx); // Each independent scenario reuses the same synthetic IDs.
      const game={...product,id:'987','product-name':name,'console-name':system};
      const c=cur(game,[]),calls=[];
      const cards=[4400,4100,3200].map((price,i)=>{
        const id=String(123456789100+i);
        return {...sale(price,id,name+' '+system+' CIB Complete'),id,shipping:0,state:'sold',
          source:'ebay-search',conditionText:'Pre-Owned',date:new Date(Date.now()-86400000).toISOString().slice(0,10)};
      });
      let retry=false,cancelled=false;
      const helper={targetedAvailable:async()=>true,search:async()=>{
        if(retry && mode==='offline')return {state:'unavailable',sales:[]};
        const sales=cards.map((r,i)=>retry && i<2
          ? mode==='offer'?{...r,state:'offer'}:mode==='changed'?{...r,price:r.price+100}:r :r);
        return {state:'ready',page:1,sales,sorted:true,more:false,order:'price',checkedAt:Date.now()};
      },checkTargeted:async(url,signal,fresh)=>{
        const card=cards.find(row=>row.url===url);
        calls.push([card.id,!!fresh]);
        if(card===cards[2])return card;
        if(!retry)return {state:'unknown',source:'browser-helper',...(mode==='unclear'?{id:card.id}: {})};
        if(mode==='cancel')cancelled=true;
        if(mode==='outage')return errorPage;
        return mode==='wrong'?{...card,title:'Unrelated Game'}:card;
      }};
      const scan=()=>invoke('runFloorTargetedEbay',c,()=>{},()=>cancelled,helper);
      const read=()=>invoke('runFloorEbaySearch',c,()=>{},()=>false,helper,null,null);
      await read();await scan();await scan();
      assert.equal(result(c).b.basis,3200,name);
      assert.equal(calls.length,3);
      retry=true;
      invoke('prepareFloorSearchRetry',c);
      await read();await scan();await scan();
      assert.equal(result(c).b.basis,mode==='recover'?4400:3200,name+' '+mode);
      const canRead=['recover','outage','cancel','wrong'].includes(mode);
      assert.equal(calls.length,canRead?(mode==='outage'?5:4):3,mode);
      assert.deepEqual(calls.filter(v=>v[1]),canRead?[[cards[0].id,true]]:[]);
      if(mode==='cancel'||mode==='outage')assert.equal(c.ebayChecks.results[cards[0].id].skipped,true);
    }
  }
  // Recreate an interruption after a lower original had already been
  // checked. These are synthetic IDs and helper replies, never live calls.
  for (const [name,system] of [['Pikmin 1 + 2','Nintendo Switch'],['Bayonetta','Nintendo Switch'],['Ape Escape','Playstation']]) {
    const game={...product,'product-name':name,'console-name':system,'cib-price':4600};
    const make=()=>cur(game,[sale(4499,'123456789061',name+' '+system+' CIB'),sale(3700,'123456789062',name+' '+system+' CIB')]);
    for (const prior of [false,true]) {
      const c=make();
      if (prior) c.ebayChecks={results:{'123456789062':{state:'sold',price:3700}}};
      let reads=0;
      const helper={targetedAvailable:async()=>true,checkTargeted:async()=>{reads++;return errorPage;}};
      for(let i=0;i<2;i++) await invoke('runFloorTargetedEbay',c,()=>{},()=>false,helper);
      const {b,r}=result(c);
      assert.equal(reads,2,name);
      assert.equal(b.ebayReview,true,name);
      assert.equal(b.basis,prior?3700:4600,name);
      assert.equal(r.price,prior?3500:4500,name);
      assert.equal(b.checks.some(note=>note.includes('confirmed $37.00') && note.includes('$44.99') && note.includes('$46.00')),prior,name);
      assert.equal(b.photoWarning.includes('$44.99 unverified'),prior,name);
    }
  }
  for (const [name,system] of [['Pikmin 1 + 2','Nintendo Switch'],['Paper Mario: The Origami King','Nintendo Switch'],['MotorStorm','Playstation 3']]) {
    const game={...product,id:'453','product-name':name,'console-name':system,'new-price':8000};
    const id='123456789999', item=sale(4700,id,name+' '+system);
    const make=()=>({...cur(game),condition:'new',sales:{new:[item],cib:[item]},marketWindow:{condition:'new'}});
    let reads=0, outage=true;
    const helper={targetedAvailable:async()=>true,checkTargeted:async()=>{
      reads++;
      return outage ? errorPage : {...verified(id,item.price,item.title),conditionText:'Pre-Owned'};
    }};
    const scan=c=>invoke('runFloorTargetedEbay',c,()=>{},()=>false,helper);
    const c=make(), companion=invoke('floorCibCur',c);
    await scan(companion);
    await scan(c);
    assert.equal(reads,2,'One item attempt and one retry for overlapping grades '+name);
    for (const card of [companion,c]) assert.equal(card.targetedEbay.serviceError,true);
    outage=false;
    const blocked=make();
    await scan(blocked);
    assert.equal(reads,2,'A fresh scan during the outage opens no tab');
    assert.ok(blocked.targetedEbay.serviceError);
    const resumeTime=Date.now()+60001;
    ctx.Date=class extends Date {static now(){return resumeTime;}};
    const good=make(), cib=invoke('floorCibCur',good);
    await scan(good);
    await scan(cib);
    ctx.Date=Date;
    assert.equal(reads,3,'Fresh scan shares only the unprocessed original');
    assert.equal(good.ebayChecks.results[id].state,'mismatch','Used cannot verify New');
    assert.equal(cib.ebayChecks.results[id].state,'sold');
    const next=make();
    await scan(next);
    const changed=invoke('floorCibCur',next);
    invoke('prepareFloorSearchRetry',changed);
    await scan(changed);
    assert.equal(reads,5,'Manual refresh does not reuse a previous original');
    const distinct=make();
    distinct.sales.cib=[sale(item.price,'123456789998',item.title)];
    await Promise.all([scan(distinct),scan(invoke('floorCibCur',distinct))]);
    assert.equal(reads,7,'Different originals do not pool across grades');
  }
  ctx.setTimeout = realTimer;
  for (const [name,system] of [['Pikmin 1 + 2','Nintendo Switch'],['Soul Sacrifice','Playstation Vita'],['Shenmue','Sega Dreamcast']]) {
    const game={...product,'product-name':name,'console-name':system};
    const rows=[3000,2800,2200].map((price,i)=>sale(price,String(123456789011+i),name+' '+system+' CIB'));
    const c=cur(game,rows);
    let opened=0;
    await invoke('runFloorTargetedEbay',c,()=>{},()=>false,{targetedAvailable:async()=>true,checkTargeted:async()=>{
      if(++opened===1)return errorPage;
      return {state:'unknown',source:'browser-helper'};
    }});
    assert.equal(opened,2,name+' cannot open the entire list after a failed retry');
    assert.equal(c.targetedEbay.serviceError,true);
    assert.ok(!result(c).b.sale);
  }
  for(const url of ['https://www.ebay.com/itm/940090099385?hash=123&tracking=1',
    'https://ebay.com/itm/Pikmin-1-2/940090099385/','https://www.ebay.com/itm/940090099385?nordt=true&rt=nc']){
    const html=invoke('floorSaleTable',[{title:'Pikmin 1 + 2',price:7300,url}],{});
    assert.ok(html.includes('href="https://www.ebay.com/itm/940090099385?nordt=true&amp;rt=nc"'));
  }
  for (const url of ['https://www.pricecharting.com/game/940090099385','https://example.com/itm/940090099385','https://www.ebay.com/itm/940090099385/more','https://www.ebay.com/sch/i.html?item=940090099385']) {
    assert.equal(invoke('floorOriginalSaleUrl',url),url);
  }
  // Real catalog names, synthetic prices to expose a leaking standard sale.
  for (const [name,system,tag] of [['Halo Reach','Xbox 360','Legendary Edition'],['The Last Story','Wii','Limited Edition'],
      ['Zelda Breath of the Wild','Nintendo Switch','Special Edition']]) {
    const selected = {'product-name':name+' ['+tag+']','console-name':system,'cib-price':3000};
    const base = {...selected,'product-name':name,'cib-price':1700};
    const row = sale(4900,'121212121212',name+' '+system+' CIB');
    for (const stop of [{targetedEbay:{serviceError:true}},{targetedEbay:{timedOut:true}},{directEbay:{timedOut:true}}]) {
      const c = {...cur(selected,[]),...stop,standardGame:cur(base,[row])};
      assert.equal(result(c).b.basis,3000,'An unchecked standard sale cannot set the variant price after interruption '+name);
      c.standardGame.ebayChecks={results:{121212121212:{state:'sold',price:4900}}};
      assert.equal(result(c).b.basis,4900,'An already confirmed standard sale still counts '+name);
    }
  }
  ctx.setTimeout = fn => setImmediate(fn);
  // A deadline may cut off recovery or its sibling. Preserve only unresolved errors.
  for(const [name,system] of [['Blood Omen Legacy of Kain','Playstation'],['Tekken 4','Playstation 2']]){
    for(const mode of ['pending','failed','recovered','timeout']){
      const c=cur({'product-name':name,'console-name':system,'cib-price':4600},[]);
      const rows=[6500,5700,3500].map((price,i)=>{
        const id=String(173400000000+i);
        return {...sale(price,id,name+' '+system+' CIB'),id,state:'sold',shipping:0,
          date:new Date().toISOString().slice(0,10),conditionText:'Pre-Owned',sellerCountry:'United States',locationSource:'ebay-located-in'};
      });
      c.directEbay={result:{state:'ready',sales:rows}};
      const win=c.marketWindow={ebayController:new AbortController(),condition:'cib'};
      const late=Promise.withResolvers(), opened=[];
      const task=invoke('runFloorTargetedEbay',c,()=>{},()=>false,{
        targetedAvailable:async()=>true,checkTargeted:async url=>{
          const i=rows.findIndex(s=>s.url===url), r=rows[i];
          opened.push(i);
          if(!i)return {...verified(r.id,null,r.title,'ended'),confirmedUnsold:true};
          if(i===2)return mode==='pending'?verified(r.id,r.price,r.title):late.promise;
          if(mode==='timeout')return late.promise;
          if(opened.filter(n=>n===1).length===1||mode==='failed')return errorPage;
          return mode==='pending'?late.promise:verified(r.id,r.price,r.title);
        }
      });
      for(let n=0;n<15;n++)await new Promise(setImmediate);
      assert.deepEqual(opened,mode==='timeout'?[0,1,2]:[0,1,2,1],name+' '+mode);
      assert.equal(invoke('expireFloorMarket',c,win),true);
      late.resolve(verified(rows[1].id,5700,rows[1].title));
      await task;
      assert.equal(c.targetedEbay.timedOut,true);
      assert.equal(!!c.targetedEbay.serviceError,['pending','failed'].includes(mode),name+' '+mode);
      assert.equal(c.ebayChecks.results[rows[0].id].state,'ended');
      assert.equal(c.ebayChecks.results[rows[1].id]?.state,mode==='recovered'?'sold':undefined);
      if(mode==='pending'){
        assert.equal(result(c).b.basis,3500);
        const parent={...c,condition:'new',targetedEbay:null,cibComparison:c};
        assert.equal(invoke('floorCibEbayFailure',parent)?.retryItems,true);
        invoke('resetFailedCibEbay',parent);
        assert.equal(c.targetedEbay,null);
        assert.equal(c.ebayChecks.results[rows[2].id].state,'sold');
      }
    }
  }
  // A failed retry after an eBay service page must not reset the
  // outage and promote a search card above the confirmed sibling.
  for (const [name,system] of [['Pikmin 1 + 2','Nintendo Switch'],['Gran Turismo 7','Playstation 5'],['Forza Motorsport','Xbox Series X']]) {
    for (const mode of ['helper-disconnected','helper-update-required','wrong-item','timeout','recovered']) {
      const game = {'product-name':name,'console-name':system,'cib-price':4600};
      const card=cur(game,[]);
      const rows=[6500,5700,3500,3100].map((price,i)=>{
        const id=String(173000000000+i);
        return {...sale(price,id,name+' '+system+' CIB'),id,state:'sold',shipping:i===2?1040:0,
          date:'2026-12-01',conditionText:'Pre-Owned',sellerCountry:'United States',locationSource:'ebay-located-in'};
      });
      card.directEbay={result:{state:'ready',sales:rows}};
      const opened=[];
      const helper={targetedAvailable:async()=>true,checkTargeted:async url=>{
        const i=rows.findIndex(r=>r.url===url), s=rows[i];
        opened.push(i);
        if (i===0) return {...verified(s.id,null,s.title,'ended'),confirmedUnsold:true};
        if (i===1) {
          if (opened.filter(n=>n===1).length===1) return errorPage;
          if (mode==='wrong-item') return verified(rows[3].id,s.price,s.title);
          if (mode==='timeout') return {state:'unknown',source:'browser-helper'};
          if (mode!=='recovered') return {state:'unknown',reason:mode};
        }
        return verified(s.id,s.price,s.title);
      }};
      for(let i=0;i<3;i++) await invoke('runFloorTargetedEbay',card,()=>{},()=>false,helper);
      const {b,r}=result(card);
      assert.deepEqual(opened,[0,1,2,1],mode+' '+name);
      assert.equal(b.sale.verification.state,'sold');
      assert.equal(b.basis,mode==='recovered'?5700:4540);
      assert.equal(r.price,mode==='recovered'?5500:4500);
      assert.equal(!!card.targetedEbay.serviceError,mode!=='recovered');
      if (mode!=='recovered') {
        assert.equal(b.ebayReview,true);
        assert.match(b.photoWarning,/\x2457\.00 unverified/);
        assert.equal(invoke('floorSales',card)[0].verification.state,'ended');
      }
    }
  }
  ctx.setTimeout = realTimer;
  {
    const c=cur(), manual=cur();
    let opened=0;
    ctx.pausedHelper={available:async()=>true,targetedAvailable:async()=>true,
      check:async()=>{opened++;},checkTargeted:async()=>{opened++;}};
    vm.runInContext('floorEbayPauses.set(pausedHelper,{until:Date.now()+8000})',ctx);
    await check(manual,0,ctx.pausedHelper);
    assert.equal(manual.ebayChecks.paused,true);
    await invoke('runFloorTargetedEbay',c,()=>{},()=>false,ctx.pausedHelper);
    assert.equal(opened,0);
    assert.equal(c.targetedEbay.paused,true);
    assert.equal(result(c).b.ebayReview,true);
    assert.match(result(c).b.checks.join(' '),/paused/i);
    assert.ok(!result(c).b.sale);
    delete ctx.pausedHelper;
  }
  // The helper can disappear after a successful capability check. The
  // prior verdict must not look like a fresh successful verification.
  for(const [name,platform] of [['Blood Omen Legacy of Kain','Playstation'],['Tekken 4','Playstation 2']]){
    const id='185123456789',title=name+' '+platform+' CIB Complete';
    const game=cur({...product,'product-name':name,'console-name':platform},[
      {...sale(3000,id,title),date:new Date().toISOString().slice(0,10)}]);
    const read=value=>check(game,0,{available:async()=>true,check:async()=>value});
    await read(verified(id,3000,title));
    const proof=game.ebayChecks.results[id];
    assert.equal(proof.state,'sold');
    for(const reply of [null,{state:'unknown'},{state:'unknown',reason:'helper-disconnected'},{state:'unknown',reason:'helper-update-required'}]){
      await read(reply);
      assert.equal(game.ebayChecks.unavailable,true,name);
      assert.equal(game.ebayChecks.results[id],proof);
      assert.ok(!game.ebayChecks.serviceError);
    }
    await read({state:'unknown',source:'browser-helper'});
    assert.equal(game.ebayChecks.unavailable,false);
    assert.equal(game.ebayChecks.inconclusive,true);
    assert.match(invoke('floorManualCheckNote',game.ebayChecks),/previous result/);
    assert.equal(game.ebayChecks.results[id],proof);
    await read(verified(id,null,title,'offer'));
    assert.equal(game.ebayChecks.results[id].state,'offer');
    assert.equal(invoke('floorManualCheckNote',game.ebayChecks),'');
    await read(null);
    assert.equal(game.ebayChecks.results[id].state,'offer');
    assert.equal(invoke('floorSales',game)[0].odd,true);
  }
  const manualOutage=cur(), offline={available:async()=>true,check:async()=>errorPage};
  await check(manualOutage,0,offline);
  assert.equal(manualOutage.ebayChecks.serviceError,true);
  assert.equal(manualOutage.ebayChecks.results['111111111111'].state,'service-error');
  manualOutage.ebayChecks.results['111111111111']={state:'sold',price:3000};
  await check(manualOutage,0,offline);
  assert.equal(manualOutage.ebayChecks.results['111111111111'].state,'sold');
  for (const recover of [true,false]) {
    const card=cur();
    let reads=0;
    const helper={targetedAvailable:async()=>true,checkTargeted:async()=>{
      reads++;
      return recover && reads===2 ? verified('111111111111',3000) : errorPage;
    }};
    await invoke('runFloorTargetedEbay',card,()=>{},()=>false,helper);
    await invoke('runFloorTargetedEbay',card,()=>{},()=>false,helper);
    assert.equal(reads,2,'One delayed retry, no endless listing loop');
    if (recover) assert.equal(result(card).b.sale.verification.state,'sold');
    else {
      assert.equal(card.targetedEbay.serviceError,true);
      assert.equal(result(card).b.ebayReview,true);
      assert.ok(!result(card).b.sale);
      assert.ok(invoke('floorSales',card).every(s=>s.verification.state==='service-error' && s.odd));
    }
  }
  for(const [title,platform,grade] of [['Pikmin 1 + 2','Nintendo Switch','Very Good'],['Example Game','Playstation 4','Like New']]) {
    const item=sale(7300,'940090099385',title+' for '+platform);
    const game={'product-name':title,'console-name':platform};
    const receipt={...verified('940090099385',7300,item.title),conditionText:grade};
    assert.equal(invoke('floorEbayResult',item,game,receipt,'cib').state,'sold');
    assert.equal(invoke('floorEbayResult',item,game,receipt,'new').state,'mismatch');
    assert.equal(invoke('floorEbayResult',item,game,{...receipt,price:6500},'cib').state,'price');
  }
  // The catalog often arrives before the direct sold search. Reconcile
  // the original with the actual item price, not the ID or delivered total.
  for (const [name,system,market,price] of [['Pikmin 1 + 2','Nintendo Switch',4600,7300],
      ['Left 4 Dead 2','Xbox 360',2400,4000],['Pokemon Scarlet','Nintendo Switch',3500,4199]]) {
    const id='111111111111', title=name+' '+system+' Complete CIB';
    const game={'product-name':name,'console-name':system,'cib-price':market};
    const listing={...sale(price,id,title),id,date:new Date().toISOString().slice(0,10),conditionText:'Pre-Owned'};
    const direct=(state,amount=price)=>({result:{state:'ready',sales:[{...listing,state,price:amount,shipping:557}]}});
    const current=c=>invoke('floorSales',c)[0];
    const c=cur(game,[listing]);
    await check(c,0,{available:async()=>true,check:async()=>verified(id,price,title)});
    c.directEbay=direct('sold');
    assert.equal(result(c).b.basis,price+557,name);
    assert.equal(current(c).verification.state,'sold');
    c.directEbay=direct('sold',price+1900);
    assert.equal(current(c).verification.state,'price',name);
    assert.equal(current(c).odd,true);
    assert.equal(result(c).b.basis,market);
    c.directEbay=direct('offer');
    assert.equal(current(c).verification.state,'offer');
    assert.equal(current(c).odd,true);
    c.directEbay=direct('sold');
    assert.equal(current(c).verification.state,'sold','an intervening card did not mutate the receipt');
    c.directEbay=direct('offer');
    for (const state of ['pending','unknown','ended','mismatch','photo-unclear']) {
      c.ebayChecks.results[id]={state};
      assert.equal(current(c).odd,true,'No other check can make a hidden amount eligible');
    }

    for(const state of ['multi-sold','sold']) {
      const delayed=cur(game,[{...listing,price:state==='sold'?price-100:price}]);
      let hits=0;
      const helper={targetedAvailable:async()=>true,checkTargeted:async()=>{
        hits++;
        return {...verified(id,price,title,state),unitsSold:2};
      }};
      const scan=()=>invoke('runFloorTargetedEbay',delayed,()=>{},()=>false,helper);
      await scan();
      assert.equal(current(delayed).odd,true,'No sold amount on incomplete evidence');
      delayed.directEbay=direct('sold',price+1200);
      assert.equal(current(delayed).odd,true,'A different item price cannot reopen this check');
      delayed.directEbay=direct('offer');
      assert.equal(current(delayed).odd,true,'No replay for hidden prices');
      delayed.directEbay=direct('sold');
      assert.equal(current(delayed).verification.state,'search','A matching card warrants a new decision, never an automatic confirmation');
      await scan();
      assert.equal(current(delayed).verification.state,state,name);
      assert.equal(result(delayed).b.basis,price+557);
      const card=delayed.directEbay.result.sales[0];
      const receipt=delayed.ebayChecks.results[id];
      const backup={...listing,...sale(price-900,'222222222222',title),date:listing.date,id:'222222222222'};
      delayed.sales.cib.push(backup);
      delayed.ebayChecks.results[backup.id]={state:'sold',price:backup.price};
      receipt.aiNote='Checked original';
      receipt.sellerCountry='Canada';
      for(const change of [{date:'2024-02-10'},{conditionText:'New (Other)'},{title:title+' Tested'}]) {
        delayed.directEbay.result.sales=[{...card,...change}];
        const newer=current(delayed);
        assert.equal(newer.verification.state,'changed',name+' '+state);
        assert.equal(newer.verification.aiNote,undefined);
        assert.ok(!newer.sellerCountry);
        assert.equal(newer.odd,true);
        assert.equal(result(delayed).b.basis,backup.price);
        await scan();
      }
      delayed.directEbay.result.sales=[{...card,shipping:0}];
      assert.equal(current(delayed).verification.state,state,'Only the delivery quote changed');
      assert.equal(result(delayed).b.basis,price);
      if(state==='multi-sold') {
        delayed.directEbay.result.sales=[];
        assert.equal(current(delayed).verification.state,'changed','No corroborating search card remains');
        assert.equal(result(delayed).b.basis,backup.price);
        delayed.ebayChecks.results[id]={state,price,unitsSold:2};
        assert.equal(current(delayed).odd,true,'Pre-update multi-sale checks also require the direct card');
        delayed.ebayChecks.results[id]=receipt;
      }
      delayed.directEbay.result.sales=[card];
      assert.equal(current(delayed).verification.state,state,'Restoring the exact card restores the check');
      assert.equal(hits,1,'Reuse the original response without reopening the tab');
      delayed.directEbay=direct('offer');
      assert.equal(current(delayed).odd,true);
    }
  }
  const visual = cur();
  visual.quickPricingEnabled = true;
  const photoSale = {...visual.sales.cib[0], directEbay:true, searchVerification:{state:'search'}};
  const page = {...verified('111111111111',3000), statusText:'Sold on October 19.', photos:['https://i.ebayimg.com/images/g/example/s-l1600.jpg']};
  const review = details => invoke('reviewFloorEbaySale',visual,visual,photoSale,{...page,...details});
  const originalApi = vm.runInContext('api',ctx);
  vm.runInContext('floorAiSet=true; api=async()=>answer',ctx);
  const recentDate = new Date().toISOString().slice(0,10);
  for (const [game,title] of [
    ['Final Fantasy V Advance','Final Fantasy V Advance (Nintendo Game Boy Advance, 2006) - Authentic & Tested'],
    ['Final Fantasy V Advance','Final Fantasy V GBA - Authentic, Tested, Saves'],
    ['Metroid Fusion','Metroid Fusion GBA Authentic Cartridge TESTED']
  ]) {
    const p={'product-name':game,'console-name':'GameBoy Advance','loose-price':3399};
    const id='222222222222', card={...sale(5999,id,title),id,shipping:623,date:recentDate,state:'sold',conditionText:'Pre-Owned',sellerCountry:'United States'};
    const c={...cur(p,[]),condition:'loose',quickPricingEnabled:true,researchRequested:true,
      directEbay:{result:{state:'ready',sales:[card]}},ebayChecks:{results:{}}};
    const current=()=>invoke('floorSales',c)[0];
    assert.equal(current().odd,true);
    const planned=invoke('floorEbayCandidates',c,1,true)[0];
    assert.ok(planned?.sale.inspectCartridge,title);
    const inspect=extra=>invoke('reviewFloorEbaySale',c,c,planned.sale,{...page,...card,photos:page.photos,...extra});
    ctx.answer={photo:'consistent',photosRead:true,observation:'US cartridge',looseCartridge:false};
    assert.notEqual((await inspect({})).state,'sold');
    ctx.answer.looseCartridge=true;
    for (const extra of [{state:'offer'},{state:'multi-sold',unitsSold:5},{price:5900},{title:title+' with manual'}])
      assert.notEqual((await inspect(extra)).state,'sold');
    ctx.answer.descriptionConflict='Includes box and manual';
    assert.notEqual((await inspect({})).state,'sold');
    delete ctx.answer.descriptionConflict;
    c.ebayChecks.results[id]=await inspect({});
    assert.equal(current().odd,false);
    assert.equal(result(c).r.price,6500);
    card.shipping++;
    assert.equal(current().odd,true);
    delete c.ebayChecks.results[id];
    card.state='offer';
    assert.equal(invoke('floorLoosePhotoCandidate',c),null);
    card.state='sold';
    p['gamestop-price']=7500;
    assert.equal(invoke('floorLoosePhotoCandidate',c),null);
  }
  // The first check didn't require a picture at $19.99. A second
  // search now makes it $32.98 delivered. Check again before raising it.
  for(const [game,system] of [['Viva Pinata','Xbox 360'],['Battalion Wars','Gamecube']])
  for(const state of ['multi-sold','sold'])for(const ok of [false,true]){
    const p={'product-name':game,'console-name':system,'cib-price':2199};
    const card={id:'123000000031',url:'https://www.ebay.com/itm/123000000031',state:'sold',date:recentDate,
      title:game+' '+system+' Complete CIB',price:1999,shipping:null,conditionText:'Excellent - Refurbished'};
    const c=cur(p,[]); c.quickPricingEnabled=true;
    c.directEbay={condition:'cib',result:{state:'ready',sales:[card],more:false}};
    const item={...card,state,unitsSold:2};
    const current=c=>invoke('floorSales',c)[0];
    ctx.answer={photo:'unclear',photosRead:false};
    const first=await invoke('reviewFloorEbaySale',c,c,current(c),item);
    assert.equal(first.state,state);
    c.ebayChecks={results:{[card.id]:first}};
    c.directEbay.shortSearch={sales:[{...card,shipping:1299}]};
    assert.equal(result(c).r.price,2000);
    let reads=0;
    ctx.answer={photo:ok?'consistent':'mismatch',photosRead:true,observation:ok?'US game':'Import'};
    const helper={targetedAvailable:async()=>true,checkTargeted:async()=>{reads++;return {...item,photos:page.photos}}};
    for(let i=0;i<2;i++)await invoke('runFloorTargetedEbay',c,()=>{},()=>false,helper);
    assert.equal(reads,1);
    assert.equal(current(c).verification.state,ok?state:'mismatch');
    assert.equal(result(c).r.price,ok?3500:2000);
  }
  const pair = cur(product, [sale(7100,'111111111111'), sale(6995,'222222222222')]);
  for (const s of pair.sales.cib) s.date = recentDate;
  pair.quickPricingEnabled = true;
  pair.targetedEbay = {running:true};
  pair.ebayChecks = {results:{'111111111111':{state:'pending'},'222222222222':{state:'sold'}}};
  const anchorKey = invoke('floorAiListingKey',pair.sales.cib[1]);
  pair.aiReviews = {[invoke('floorAiScope',pair,false)]:{pending:true,checked:new Set([anchorKey]),calls:1}};
  assert.equal(result(pair).r.price,7000,'$71 or confirmed $69.95 both release $70');
  assert.equal(!!result(pair).b.ebayChecking,false,'Add can use the settled result during the check');
  pair.sales.cib[0].price=7800;
  assert.equal(result(pair).b.waiting,true,'a sale that could reach $80 blocks');
  pair.sales.cib[0].price=7100;
  pair.aiReviews[invoke('floorAiScope',pair,false)].checked.clear();
  assert.equal(result(pair).b.waiting,true,'two similar sales do not suffice if both can be rejected');
  pair.aiReviews[invoke('floorAiScope',pair,false)].checked.add(anchorKey);
  pair.directEbay={loading:true};
  assert.equal(result(pair).b.waiting,true,'unseen search prices block release');
  delete pair.directEbay;
  const red = cur({'product-name':'Pokemon Red','console-name':'GameBoy','cib-price':6995},
    [sale(7150,'111111111111','Pokemon Red GameBoy CIB'),sale(6995,'222222222222','Pokemon Red GameBoy CIB')]);
  for (const s of red.sales.cib) s.date = recentDate;
  red.targetedEbay=pair.targetedEbay;
  red.ebayChecks=pair.ebayChecks;
  assert.equal(invoke('floorShelfSettled',red,invoke('floorBasis',red)),false,'the specific -5% rule puts the alternatives at $65 and $70');
  ctx.answer={photo:'unclear',descriptionRead:true,descriptionConflict:'Includes two controllers.'};
  vm.runInContext('api=async(route, options)=>{globalThis.reviewBody=options.body;return answer}',ctx);
  assert.equal((await review({photos:[]})).state,'mismatch','seller-only conflict excludes a price driver');
  assert.equal(ctx.reviewBody.checkDescription,true);
  ctx.reviewBody=null;
  await invoke('reviewFloorEbaySale',pair,pair,pair.sales.cib[0],{...page,price:7100,photos:[]});
  assert.equal(ctx.reviewBody,null,'a same-price contender needs no description call');
  ctx.answer = {photo:'mismatch',observation:'The pictured disc reads Example Game 2',saleConfirmed:true};
  assert.equal((await review({})).state,'mismatch');
  const auto = cur();
  auto.quickPricingEnabled = true;
  vm.runInContext("api=async(route,{body})=>body.item==='111111111111' ? answer : {photo:'consistent',observation:'Matching ESRB game case'}",ctx);
  const checkedIds = [];
  await invoke('runFloorTargetedEbay',auto,()=>{},()=>false,{
    targetedAvailable:async()=>true, checkTargeted:async url=>{
      const row = auto.sales.cib.find(s=>s.url===url);
      const id = url.split('/').pop(); checkedIds.push(id);
      return {...verified(id,row.price),photos:page.photos};
    }
  });
  assert.equal(result(auto).r.price,2000,'the next comparable sets the shelf price after a photo mismatch');
  assert.equal(auto.ebayChecks.results[page.id].state,'mismatch');
  assert.match(auto.ebayChecks.results[page.id].aiNote,/pictured disc/);
  assert.ok(checkedIds.includes('222222222222'));
  assert.equal((await review({state:'ended'})).state,'ended');
  assert.equal((await review({state:'offer'})).state,'offer');
  assert.equal((await review({price:4000})).state,'price');
  assert.equal((await review({id:'222222222222'})).state,'unknown');
  assert.equal((await review({photos:[]})).state,'photo-unclear');
  ctx.answer = {photo:'unclear',observation:'Stock cover only',saleConfirmed:false};
  assert.equal((await review({state:'multi-sold',unitsSold:2})).state,'photo-unclear');
  assert.equal((await review({state:'unknown'})).state,'photo-unclear');
  ctx.answer.photo='consistent'; ctx.answer.observation='PS4 North American cover';
  ctx.answer.saleConfirmed = true;
  assert.equal((await review({state:'unknown'})).state,'sold');
  vm.runInContext("api=async()=>{throw Error('timeout')}",ctx);
  assert.equal((await review({})).state,'photo-unclear');
  assert.equal((await review({state:'unknown'})).state,'photo-unclear');
  for (const [name, system, retryVerdict, winner] of [
    ['Sonic and the Black Knight','Wii','unclear',4000],
    ['Twisted Metal 4','Playstation','mismatch',4000],
    ['Sonic and the Black Knight','Wii','consistent',5000]
  ]) {
    const game=cur({'product-name':name,'console-name':system,'cib-price':1752},[4899,3988,3248].map((price,i)=>
      ({...sale(price,String(111111111111+i),name+' '+system+' Complete CIB'),date:recentDate})));
    game.quickPricingEnabled=true;
    const calls=[];
    ctx.photoApi=async (route,{body})=>{
      calls.push([body.item,body.retryPhoto]);
      if(body.item===page.id && !body.retryPhoto) throw Error('temporarily unavailable');
      const photo=body.item===page.id ? retryVerdict : 'consistent';
      return {photo,observation:photo==='mismatch'?'Japanese CERO cover':'Game cover and rating',descriptionRead:true};
    };
    vm.runInContext('api=photoApi',ctx);
    const helper={targetedAvailable:async()=>true,checkTargeted:async url=>{
      const s=game.sales.cib.find(row=>row.url===url);
      return {...verified(url.split('/').pop(),s.price,s.title),photos:page.photos};
    }};
    await invoke('runFloorTargetedEbay',game,()=>{},()=>false,helper);
    assert.equal(result(game).r.price,winner,name);
    assert.deepEqual(calls.filter(([id])=>id===page.id).map(([,retry])=>retry),[false,true]);
    const count=calls.length;
    await invoke('runFloorTargetedEbay',game,()=>{},()=>false,helper);
    assert.equal(calls.length,count,'rerender does not retry again');
    assert.equal(game.ebayChecks.results[page.id].state,({consistent:'sold',unclear:'photo-unclear',mismatch:'mismatch'})[retryVerdict]);
  }
  // Expiry should cancel the browser request and prevent the extra retry
  // even when a transport ignores the abort and resolves later.
  for (const late of ['failure','unclear','consistent']) {
    const discarded=cur(product,[{...photoSale,date:recentDate,price:5500}]);
    discarded.quickPricingEnabled=true;
    const controller=new AbortController();
    discarded.marketWindow={ebayController:controller,retry:true,condition:discarded.condition};
    const sent=Promise.withResolvers(), received=Promise.withResolvers();
    let requests=0;
    ctx.photoApi=async (route,options)=>{
      requests++;
      sent.resolve(options.signal);
      return received.promise;
    };
    vm.runInContext('api=photoApi',ctx);
    const task=invoke('runFloorTargetedEbay',discarded,()=>{},()=>false,{
      targetedAvailable:async()=>true,checkTargeted:async()=>({...page,price:5500})
    });
    const active=await sent.promise;
    assert.equal(active.aborted,false);
    assert.equal(invoke('expireFloorMarket',discarded,discarded.marketWindow),true);
    assert.ok(active.aborted);
    if(late==='failure') received.reject(Error('aborted'));
    else received.resolve({photo:late,observation:'PS4 case visible'});
    await task;
    assert.equal(requests,1,'No retry on an expired card');
    assert.equal(discarded.targetedEbay.timedOut,true);
    assert.equal(invoke('floorSales',discarded)[0].verification.state,'timeout');
    assert.equal(result(discarded).r,null,'Late verdict cannot turn a stalled scan into a shelf price');
    assert.match(result(discarded).b.need,/reference only/);
  }
  // Reproduce the register's two possible outcomes using the actual sold title.
  const gt = {'product-name':'Gran Turismo 6 Anniversary Edition','console-name':'Playstation 3','cib-price':2250};
  const gtTitle = 'Gran Turismo 6 Anniversary Edition PlayStation 3 PS3 Racing Game';
  const matches = (title,p=gt) => invoke('floorSaleListingMismatch',{title},p);
  for (const title of [gtTitle,'Sony Computer Entertainment Gran Turismo 6 Anniversary Edition PS3 Disc & Case',
    'Gran Turismo 6 Anniversary Edition PS3 Polyphony Digital','Gran Turismo 6 Anniversary Ed. PS3 Racing Simulator',
    'Gran Turismo 6 Anniversary Edition PS3 E-Everyone NTSC-U/C Case & Disc']) assert.equal(matches(title),null,title);
  for (const title of ['Gran Turismo 6 PS3 Racing Game', 'Gran Turismo 5 Anniversary Edition PS3 Racing Game',
    'Gran Turismo 6 Anniversary Edition PS3 + Racing Game',gtTitle + ' PAL']) assert.ok(matches(title),title);
  const forza = {'product-name':'Forza Motorsport 4','console-name':'Xbox 360'};
  assert.equal(matches('Forza Motorsport 4 Xbox 360 Racing Game',forza),null);
  assert.ok(matches('Forza Motorsport 4 Limited Edition Xbox 360 Racing Game',forza));
  // Simulate a 22s helper read followed by two 21s photo attempts.
  // No real sleeps, and a wrong edition still fails the same checks.
  for (const [p,title,other] of [
    [gt,gtTitle,'Gran Turismo 6 PS3 Racing Game'],
    [{...forza,'cib-price':2250},'Forza Motorsport 4 Xbox 360 Racing Game','Forza Motorsport 4 Limited Edition Xbox 360 Racing Game']
  ]) {
    let now=0;
    const timers=new Set();
    ctx.setTimeout=(fn,ms)=> {
      if(ms<1000) return setTimeout(fn,ms);
      const job={at:now+ms,fn}; timers.add(job); return job;
    };
    ctx.clearTimeout=t=>timers.delete(t);
    const advance=ms=>{
      now+=ms;
      for(const t of [...timers]) if(t.at<=now){timers.delete(t);t.fn();}
    };
    const game=cur(p,[]);
    const id='318756451646';
    game.directEbay={condition:'cib',result:{state:'ready',sales:[title,other].map((name,i)=>({
      ...sale(i?6500:5988,String(Number(id)+i),name),id:String(Number(id)+i),state:'sold',
      date:recentDate,shipping:0,conditionText:'New (Other)'
    }))}};
    game.quickPricingEnabled=true;
    ctx.AbortController=AbortController;
    ctx.timedScan=game;
    const win=vm.runInContext('floorCur=timedScan;floorMarketWindow(floorCur)',ctx);
    const calls=[];
    ctx.photoApi=async(route,{body})=>{
      calls.push(body.retryPhoto);
      advance(21000);
      if(!body.retryPhoto) throw Error('temporary');
      return {photo:'consistent',photosRead:true,observation:'Matching case, game and ESRB rating'};
    };
    vm.runInContext('api=photoApi',ctx);
    try {
      await invoke('runFloorTargetedEbay',game,()=>{},()=>false,{
        targetedAvailable:async()=>true,checkTargeted:async url=>{
          assert.ok(url.endsWith(id),'wrong version must stay excluded');
          advance(16000);
          assert.equal(win.ebayController.signal.aborted,false);
          assert.ok(result(game).b.waiting || result(game).b.ebayChecking);
          advance(6000);
          return {...verified(id,5988,title),conditionText:'Like New',photos:page.photos};
        }
      });
      assert.deepEqual(calls,[false,true]);
      assert.equal(now,64000);
      assert.equal(win.ebayController.signal.aborted,false);
      assert.equal(result(game).b.basis,5988);
      assert.equal(result(game).r.price,6000);
    } finally {
      invoke('releaseFloorCard');
      ctx.setTimeout=realTimer;ctx.clearTimeout=clearTimeout;
    }
    assert.equal(timers.size,0);
  }
  console.log('PASS 64s of continuing research on GT6 and Forza, correct editions only, $59.88 to $60');
  for (const retry of ['consistent','unclear']) {
    const game=cur(gt,[sale(5988,'318756451646',gtTitle),sale(1500,'407413124036','Gran Turismo 6 Anniversary Edition Sony PlayStation 3, 2013')]
      .map(s=>({...s,date:recentDate})));
    game.quickPricingEnabled=true;
    const attempts=[];
    ctx.photoApi=async (route,{body})=>{
      if(body.item==='318756451646') {
        attempts.push(body.retryPhoto);
        if(!body.retryPhoto) throw new Error('unavailable');
        return {photo:retry,observation:'PS3 case and ESRB rating'};
      }
      return {photo:'consistent',observation:'PS3 case and ESRB rating'};
    };
    vm.runInContext('api=photoApi',ctx);
    await invoke('runFloorTargetedEbay',game,()=>{},()=>false,{targetedAvailable:async()=>true,checkTargeted:async url=>{
      const s=game.sales.cib.find(row=>row.url===url);
      return {...verified(url.split('/').pop(),s.price,s.title),photos:page.photos};
    }});
    assert.deepEqual(attempts,[false,true]);
    assert.equal(result(game).r.price,retry==='consistent'?6000:1500);
    if(retry==='unclear') assert.match(invoke('floorBasis',game).photoWarning,/\$59\.88 excluded/);
  }
  // A nearby second sale allows original checks. Isolated prices stay
  // reference only, even after a manual original check.
  for (const mode of ['isolated','gallery','seller','conflict','inconclusive','ended','bare','image mismatch','guide cap']) {
    const highPrice=mode==='guide cap'?9000:5988;
    const rows=[gtTitle,'** Clean Disc ** Ps3 Gran Turismo 6 Anniversary Ed. PlayStation 3, 2014 PS3',
      'Gran Turismo 6 Anniversary Edition PS3 PlayStation 3 Tested CIB Free Shipping',
      'Gran Turismo 6 Anniversary Edition PS3 Complete (Sony PlayStation 3 Game) Tested',
      'Gran Turismo 6 Anniversary Edition PS3 CIB Tested'].map((title,i)=>{
        const id=String(318756451646+i);
        return {...sale([highPrice,2799,2999,2299,2197][i],id,title),id,state:'sold',date:recentDate,
          shipping:[0,599,0,645,699][i],conditionText:i?'Pre-Owned':'New (Other)'};
      });
    if(mode!=='isolated') rows[2].price=4200;
    const game=cur(gt,[sale(1500,'407413124036','Gran Turismo 6 Anniversary Edition Sony PlayStation 3, 2013')]);
    game.quickPricingEnabled=true;
    game.directEbay={result:{state:'ready',sales:rows}};
    const calls=[];
    ctx.photoApi=async (route,{body})=>{
      const high=body.item===rows[0].id;
      if(high) calls.push(body.retryPhoto);
      if(!high || mode==='gallery') return {photo:'consistent',photosRead:true,observation:'PS3 ESRB Anniversary Edition'};
      return {photo:mode==='image mismatch'?'mismatch':'unclear',observation:mode==='image mismatch'?'CERO import':'',
        photosRead:mode==='inconclusive'||mode==='image mismatch',saleConfirmed:true,exactTitle:true,
        descriptionRead:true,sellerSupported:mode!=='bare',descriptionConflict:mode==='conflict'?'Only a case':''};
    };
    vm.runInContext('api=photoApi',ctx);
    const helper={targetedAvailable:async()=>true,checkTargeted:async url=>{
      const row=rows.find(r=>r.url===url), high=row===rows[0];
      return {...verified(row.id,row.price,row.title,high&&mode==='ended'?'ended':'sold'),conditionText:'Like New',
        photos:high && mode!=='gallery'?[]:page.photos};
    }};
    await invoke('runFloorTargetedEbay',game,()=>{},()=>false,helper);
    const {b,r}=result(game);
    if (['gallery','seller'].includes(mode)) {
      assert.equal(b.basis,5988,mode);
      assert.equal(r.price,6000,mode);
      if(mode==='seller') assert.match(b.photoWarning,/seller description matched/);
      assert.deepEqual(calls,mode==='gallery'?[false]:[false,true]);
    } else {
      assert.equal(r.price,mode==='isolated'?3500:4000,mode);
      if (['isolated','ended','guide cap'].includes(mode)) assert.equal(calls.length,0);
    }
  }
  // A title can rely on a second independently verified sale, never
  // another provisional match. Removing that evidence withdraws the basis.
  for (const [name,platform,tag] of [['Forza Motorsport 4','Xbox 360','Xbox 360'],['Pikmin 1 + 2','Nintendo Switch','Nintendo Switch']]) {
    const item={...product,'product-name':name,'console-name':platform};
    const titles=[name+' '+tag+' CIB',name+' '+tag+' Complete'];
    const [a,b]=['111222333444','111222333445'];
    const game=cur(item,[sale(4488,a,titles[0]),sale(3900,b,titles[1])].map(s=>({...s,date:recentDate})));
    game.quickPricingEnabled=true;
    ctx.photoApi=async()=>({photo:'unclear',saleConfirmed:true,exactTitle:true,photosRead:false,sellerSupported:false});
    vm.runInContext('api=photoApi',ctx);
    const driver=invoke('floorSales',game)[0];
    const held=await invoke('reviewFloorEbaySale',game,game,driver,{...verified(a,4488,titles[0]),photos:[]});
    assert.equal(held.state,'photo-unclear',name);
    assert.equal(held.needsComparable,true,name);
    game.ebayChecks={results:{[a]:held,[b]:{state:'sold',price:3900}}};
    assert.equal(result(game).b.sale.verification.textSupport,'sale',name);
    for (const seller of ['store-a',' Store-A ']) {
      game.sales.cib[0].compSeller='store-a';
      game.sales.cib[1].compSeller=seller;
      assert.ok(!invoke('floorSales',game)[0].verification.textSupport,'Same seller cannot supply independent photo fallback');
    }
    game.sales.cib[1].compSeller='store-b';
    assert.equal(result(game).b.sale.verification.textSupport,'sale',name);
    game.ebayChecks.results[b].inferredStatus=true;
    assert.ok(!invoke('floorSales',game)[0].verification.textSupport,'Inferred status cannot verify a second listing');
    delete game.ebayChecks.results[b].inferredStatus;
    for(const row of game.sales.cib) {
      row.shippingConflict=true;
      assert.ok(!invoke('floorSales',game)[0].verification.textSupport,'Conflicting postage cannot confirm a text-only match');
      delete row.shippingConflict;
    }
    assert.equal(result(game).r.price,4500,name);
    assert.equal(result(game).b.ebayReview,true);
    for(const alternate of [{state:'sold',price:3900,textSupport:'sale'},{state:'ended'},{state:'search'},{state:'offer'}]){
      game.ebayChecks.results[b]=alternate;
      assert.equal(invoke('floorSales',game)[0].odd,true,name);
    }
    game.ebayChecks.results[b]={state:'sold',price:3900};
    game.sales.cib[1].price=game.ebayChecks.results[b].price=3400;
    assert.equal(invoke('floorSales',game)[0].odd,true,'Lower sale too far away');
    game.sales.cib[1].price=game.ebayChecks.results[b].price=3900;
    game.sales.cib[0].price=4588;
    assert.equal(invoke('floorSales',game)[0].odd,true,'Changed price lost its supporting evidence');
  }
  console.log('PASS GT6 isolated sale held, supported prices, missing-photo controls and independent sales');
  // An original check confirms a transaction, not independent price support.
  {
    const item = {'product-name':'Miami Vice','console-name':'PSP','cib-price':1675};
    const c=cur(item,[]);
    const rows=[[4000,623],[1795,721],[1660,692],[1599,500]].map(([price,shipping],i)=>{
      const id=String(318931294235+i);
      return {...sale(price,id,i?'Miami Vice: The Game (Sony PSP) Complete W/ Manual':'Miami Vice - PlayStation Portable (Psp)'),
        id,shipping,date:recentDate,state:'sold',conditionText:i<2?'New (Other)':'Pre-Owned'};
    });
    c.directEbay={result:{state:'ready',sales:rows}};
    c.quickPricingEnabled=true;
    c.amazon={found:true,title:'Miami Vice - Sony PSP',platforms:['Sony PSP'],offers:[{price:1857,sub:'very_good'}],
      amazonIdentity:{decision:'match',source:'image',coverPlatform:'PSP'}};
    const checked=c.ebayChecks={results:{}};
    for(const row of invoke('floorSales',c).slice(0,2))
      checked.results[row.id]={...invoke('floorEbayResult',row,item,rows.find(r=>r.id===row.id),'cib'),photoMatched:true};
    const high=checked.results[rows[0].id];
    assert.equal(high.state,'sold');
    for(const proof of [high,{...high,photoMatched:false,textSupport:'seller'}]){
      checked.results[rows[0].id]=proof;
      assert.equal(invoke('floorSales',c)[0].outlier.nextPrice,2516);
      assert.equal(result(c).b.sale.price,2516);
      assert.equal(result(c).r.price,2500);
    }
    rows.push({...rows[0]});
    assert.equal(result(c).r.price,2500,'duplicate sale cannot support itself');
    rows.pop();
    rows.push({...rows[1],id:'222333444555',url:'https://www.ebay.com/itm/222333444555',price:3400});
    assert.equal(result(c).r.price,4500,'another eligible transaction closes the price gap');
    rows.at(-1).state='offer';
    assert.equal(result(c).r.price,2500,'hidden offers cannot support a high sale');
  }
  // A catalog or no-postage photo check may finish before the delivered
  // search card. It must neither carry over nor suppress a fresh review.
  for (const [name,system,tag] of [['Blazblue: Continuum Shift Extend','Playstation Vita','PS Vita'],
    ['Sonic Riders','Gamecube','Gamecube']]) {
    const p={...product,'product-name':name,'console-name':system,'cib-price':2200};
    for (const mode of ['catalog','postage','offer','wrong','ended','relist','below','conflict']) {
      const title=name+' '+tag+' CIB Complete Tested';
      const rows=[3999,1899,1800,1999,1700].map((price,i)=>{
        const id=String(317818303895+i);
        return {...sale(price,id,title),id,date:recentDate,state:'sold',conditionText:'Pre-Owned',shipping:[635,664,500,0,0][i]};
      });
      const top=rows[0], c=cur(p,[]);
      const isolated=mode==='catalog'||mode==='postage';
      if(!isolated) rows.splice(3);
      c.quickPricingEnabled=true;
      c.directEbay={result:{state:'ready',sales:rows}};
      c.amazon={found:true,title:name,offers:[{price:6995,sub:'very_good'}]};
      const card={direct:mode!=='catalog',title,date:recentDate,conditionText:'Pre-Owned',total:3999};
      if(mode==='relist') card.date='2020-01-01';
      if(mode==='offer') top.state='offer';
      const stale={state:'sold',price:3999,photoMatched:true,saleCard:card};
      c.ebayChecks={results:{[top.id]:stale,[rows[1].id]:{state:'sold',price:1899}}};
      if(mode==='below') c.product={...p,'gamestop-price':8000};
      const reads=[],photos=[];
      ctx.photoApi=async(route,{body})=>{
        photos.push(body.item);
        return mode==='conflict'?{photo:'mismatch',observation:'Wrong game'}:{photo:'consistent',observation:'Matching game and case'};
      };
      vm.runInContext('api=photoApi',ctx);
      const helper={targetedAvailable:async()=>true,checkTargeted:async(url,signal,fresh)=>{
        reads.push([url,fresh]);
        return {...top,title:mode==='wrong'?'Unrelated game':title,state:mode==='ended'?'ended':'sold',photos:page.photos};
      }};
      assert.equal(result(c).r.price,mode==='below'?8000:2500,name+' before '+mode);
      invoke('floorEbayCandidates',c,2);
      assert.equal(c.ebayChecks.results[top.id],stale,'Planning cannot approve or discard prior evidence');
      for(let i=0;i<2;i++) await invoke('runFloorTargetedEbay',c,()=>{},()=>false,helper);
      const skip=isolated||['offer','relist','below'].includes(mode);
      assert.deepEqual(reads,skip?[]:[[top.url,true]],name+' '+mode);
      assert.equal(result(c).r.price,mode==='below'?8000:2500,name+' '+mode);
      if(!isolated) continue;
      assert.deepEqual(photos,[]);
      const b=result(c).b;
      assert.equal(b.sale.price,2563);
      assert.equal(b.amazonOutlier,true);
      assert.equal(invoke('floorSales',c)[0].verification.state,'changed');
      c.product={...p,'gamestop-price':3500};
      assert.equal(result(c).b.from,'amazon','GameStop can independently support the offer');
      c.product=p;
      for(const [ask,expected] of [[5326,'amazon'],[5327,'sale']]){
        c.amazon.offers[0].price=ask;
        assert.equal(result(c).b.from,expected,'Strict 2x runner-up plus $2 boundary');
      }
      c.amazon.offers[0].price=6995;
      rows[2].price=3800;
      c.ebayChecks.results[rows[2].id]={state:'sold',price:3800};
      assert.equal(result(c).b.sale.price,2563,'$43 delivered is itself isolated while the top card is stale');
      rows[2].price=3300;
      c.ebayChecks.results[rows[2].id]={state:'sold',price:3300};
      assert.equal(result(c).b.from,'amazon','An independent close sale supports the higher comparison');
      c.amazon={found:false};
      await invoke('runFloorTargetedEbay',c,()=>{},()=>false,helper);
      assert.deepEqual(reads,[[top.url,true]],'recheck fresh delivery once another sale supports the price');
      assert.deepEqual(photos,[top.id]);
      assert.equal(result(c).r.price,4500);
    }
  }
  console.log('PASS late direct cards, fresh verification, isolated Amazon comparisons and rejection controls');
  const capped=cur(product,[50,40,25].map((n,i)=>({...sale(n*100,String(111111111111+i)),date:recentDate})));
  capped.quickPricingEnabled=true;
  capped.ebayChecks={results:{'111111111113':{state:'sold'}}};
  let quotaCalls=0;
  ctx.quotaApi=async()=>{quotaCalls++;throw Object.assign(Error('API credits exhausted.'),{status:429})};
  vm.runInContext('api=quotaApi',ctx);
  await invoke('runFloorTargetedEbay',capped,()=>{},()=>false,{targetedAvailable:async()=>true,
    checkTargeted:async()=>({...page,price:5000})});
  assert.equal(quotaCalls,2,'one real retry, then the known credit error stops further checks');
  assert.equal(result(capped).r.price,2500,'a previously confirmed match still wins');
  assert.equal(invoke('floorSales',capped).find(s=>s.price===4000).verification.state,'photo-deferred');
  const badge=invoke('floorAiBadges',capped,{aiReviewed:true,aiUnavailable:true});
  assert.match(badge,/API credits exhausted .*some titles checked/);
  assert.doesNotMatch(badge,/AI unavailable/);
  assert.match(invoke('floorAiBadges',{product},{aiReviewed:true,aiUnavailable:true}),/review incomplete/);
  assert.equal(invoke('floorAiBudgetError',{status:429,message:'Provider rate limit'}),false);
  const budgetScan={...capped,directEbay:{condition:'cib',result:{state:'ready',sales:[],stoppedAtMatch:true,more:true}}};
  let extraCalls=0;
  await invoke('runFloorEbaySearch',budgetScan,()=>{},()=>false,{search:async()=>{ extraCalls++; }},null,async()=>{extraCalls++;});
  assert.equal(extraCalls,0,'No new pages or shorter search after all unchecked photos are deferred');
  delete capped.ebayChecks.results['111111111113'];
  assert.equal(result(capped).r.price,3000,'the market fallback applies if there is no confirmed sale');
  ctx.originalApi=originalApi; vm.runInContext('api=originalApi; floorAiSet=false',ctx);
  const imported=cur({...product,'console-name':'PAL Playstation 4'},[]);
  imported.directEbay={result:{state:'ready',sales:[
    {id:'111111111111',title:'Example Game PS4 CIB USA ESRB',price:4000,sellerCountry:'United States'},
    {id:'222222222222',title:'Example Game PS4 CIB PAL',price:3300,sellerCountry:'United Kingdom'},
    {id:'333333333333',title:'Example Game PS4 CIB PAL',price:3000,sellerCountry:'Canada'}
  ].map(s=>({...s,url:`https://www.ebay.com/itm/${s.id}`,state:'sold',date:'2026-11-01',shipping:0,conditionText:'Pre-Owned',locationSource:'ebay-located-in'}))}};
  const importCalls=[];
  await invoke('runFloorTargetedEbay',imported,()=>{},()=>false,{
    targetedAvailable:async()=>true,checkTargeted:async url=>{
      const row=imported.directEbay.result.sales.find(s=>s.url===url);importCalls.push(row.id);return row;
    }
  });
  assert.deepEqual(importCalls,['222222222222'],'skip wrong region; check highest matching overseas sale and stop');
  assert.equal(result(imported).b.basis,3300);
  // Search SOLD cards are candidates, not original-page confirmations. Read the
  // highest first, then pairs; stop once the highest remaining driver is sold.
  const direct = cur(product, []);
  direct.directEbay = { result: { state:'ready', sales:[9499,8672,6088,5999].map((price,i)=>({
    ...sale(price,String(137429791286+i)), id:String(137429791286+i), state:'sold', shipping:0,
    date:new Date(Date.now()-45*864e5).toISOString().slice(0,10), conditionText:'Pre-Owned', sellerCountry:'United States', locationSource:'ebay-located-in'
  })) } };
  direct.product = { ...product, 'cib-price':5520 };
  const directCalls=[];
  const directHelper = { targetedAvailable:async()=>true, checkTargeted:async url=>{
    const s=direct.directEbay.result.sales.find(s=>s.url===url);directCalls.push(s.price);
    return { ...verified(s.id,s.price,s.title,s.price===9499?'ended':'sold'), confirmedUnsold:s.price===9499 };
  }};
  await invoke('runFloorTargetedEbay',direct,()=>{},()=>false,directHelper);
  assert.deepEqual(directCalls,[9499,8672,6088]);
  assert.equal(result(direct).b.basis,8672);
  assert.equal(invoke('floorSales',direct)[0].odd,true,'Search status cannot restore seller-ended listing');
  assert.equal(invoke('floorSales',direct)[0].verification.confirmedUnsold,true);
  await invoke('runFloorTargetedEbay',direct,()=>{},()=>false,directHelper);
  assert.equal(directCalls.length,3,'Re-renders never recheck or read below the confirmed driver');
  const firstReal=cur(product,[]);firstReal.directEbay=direct.directEbay;
  firstReal.product=direct.product;
  let firstCalls=0;
  await invoke('runFloorTargetedEbay',firstReal,()=>{},()=>false,{
    targetedAvailable:async()=>true,checkTargeted:async()=>{firstCalls++;return verified('137429791286',9499);}
  });
  assert.equal(firstCalls,1,'Highest confirmed search sale stops immediately');
  const sellerArchive=cur(product,[{...sale(4000,'137429791286'),date:new Date(Date.now()-365*864e5).toISOString().slice(0,10)}]);
  sellerArchive.ebayChecks={results:{'137429791286':{state:'ended',confirmedUnsold:true}}};
  assert.equal(invoke('floorSales',sellerArchive)[0].odd,true,'Explicit seller-ended PC evidence cannot use slow-seller exception');
  const c = cur(); let requests = [], release;
  const helper = { available: async () => true, check: url => { requests.push(url); return new Promise(r => { release = r; }); } };
  const task = check(c, 0, helper); await new Promise(r => setTimeout(r, 10));
  assert.equal(requests.length, 1); assert.equal(result(c).r.price, 3000, 'Pending optional check does not hold pricing');
  await check(c, 1, helper); assert.equal(requests.length, 1, 'Second clicks do not queue work');
  release(verified('111111111111', null, undefined, 'offer')); await task;
  assert.equal(requests.length, 1, 'Does not proceed to the next sale');
  assert.equal(result(c).b.basis, 2000); c.pick = 0;
  assert.equal(result(c).b.basis, 2000, 'Confirmed accepted asking price cannot be reselected');
  await check(c, 1, { available: async () => true, check: async () => verified('222222222222', null, undefined, 'ended') });
  assert.equal(result(c).r.price, 1000);
  await check(c, 0, { available: async () => true, check: async () => null });
  assert.equal(c.ebayChecks.results['111111111111'].state, 'offer', 'Failed retry cannot erase a confirmed exclusion');
  c.typed = 1700; assert.equal(result(c).b.from, 'typed'); c.typed = null;
  const absent = cur(); await check(absent, 0, null);
  assert.equal(absent.ebayChecks.unavailable, true); assert.equal(result(absent).b.basis, 3000);
  assert.equal(invoke('floorSales', absent)[0].verification.state, 'unknown');
  assert.equal(invoke('floorSales', absent)[1].verification, undefined, 'Unchecked rows are not falsely flagged');
  const thrown = cur(); await check(thrown, 0, { available: async () => true, check: async () => { throw Error('Blocked'); } });
  assert.equal(result(thrown).b.basis, 3000); assert.equal(thrown.ebayChecks.loading, false);
  for (const [response, expected] of [[verified('999999999999', 1000), 'unknown'], [verified('333333333333', 1500), 'price'],
    [verified('333333333333', 1000, 'Another Game PS5'), 'mismatch'], [null, 'unknown']])
    assert.equal(invoke('floorEbayResult', c.sales.cib[2], product, response).state, expected);
  assert.equal(invoke('floorEbayResult', c.sales.cib[2], product, verified('333333333333', 1000, 'Example Game PS4 New Sealed'), 'cib').state, 'mismatch');
  let forbiddenCalls = 0;
  const forbidden = { available: async () => true, check: async () => { forbiddenCalls++; return null; } };
  await check(cur(product, [sale(9900, '111111111111', 'Wrong Game PS5')]), 0, forbidden);
  await check(cur(), undefined, forbidden); await check(cur(), 999, forbidden);
  await check(cur(), 0, forbidden, () => {}, () => true); assert.equal(forbiddenCalls, 0);
  for (const [name, system, title, price] of [
    ['Pokemon LeafGreen', 'GameBoy Advance', 'Pokemon LeafGreen GameBoy Advance authentic', 15000],
    ['Pokemon Red', 'GameBoy', 'Pokemon Red GameBoy authentic', 10000],
    ['Sonic Boom - Giants, Glow in the Dark', 'Skylanders', 'Skylanders Giants Glow in the Dark Sonic Boom CIB Not Sealed', 1800],
  ]) {
    const p = { 'product-name': name, 'console-name': system, 'loose-price': Math.ceil(price / 2) };
    const item = { product: p, condition: 'loose', sales: { loose: [sale(price, '333333333333', title)] }, typed: null, pick: null, amazon: { found: false } };
    const before = result(item).r.price;
    await check(item, 0, { available: async () => true, check: async () => verified('333333333333', price, title) });
    assert.equal(result(item).r.price, before, name + ' keeps premium/rounding');
    if (system === 'Skylanders') assert.equal(before, 2000);
  }
  // First check overlaps stock; later candidates run in pairs without a total cap.
  // These checks exercise verifiable recent pages, not the historical exception.
  const old = rows => cur(product, rows.map((price, i) => ({ ...sale(price, String(111111111111 + i)), date: new Date(Date.now()-60*864e5).toISOString().slice(0,10) })));
  const targeted = (c, responses, cancel = () => false) => {
    const calls = [];
    const helper = { targetedAvailable: async () => true, checkTargeted: async url => {
      calls.push(url); const row = c.sales.cib.find(s => s.url === url);
      return verified(invoke('floorSaleKey', row), row.price, row.title, responses[calls.length - 1] || 'sold');
    } };
    return invoke('runFloorTargetedEbay', c, () => {}, cancel, helper).then(() => calls);
  };
  const archive=cur(product,[{...sale(3000,'111111111111'),date:new Date(Date.now()-365*864e5).toISOString().slice(0,10)}]);
  archive.ebayChecks={results:{'111111111111':{state:'unknown',skipped:true}}};
  assert.equal((await targeted(archive,['sold'])).length,0,'Already unreadable historical references do not loop');
  assert.equal(result(archive).b.basis,3000);assert.equal(result(archive).b.ebayReview,true);
  const standardArchive=cur({...product,id:'variant','cib-price':2000,'product-name':'Example Game [Deluxe Edition]'},[]);
  standardArchive.standardGame=archive;
  assert.equal((await targeted(standardArchive,['sold'])).length,0,'Already checked standard-game archive also avoids repeated tabs');
  assert.equal(result(standardArchive).b.ebayReview,true);
  // Historical candidates get the same original-page checks as recent ones.
  // Ended archives stay excluded and checks advance to the next eligible sale.
  const historyThenRecent=old([3000,2900,2800,2700]);
  historyThenRecent.sales.cib[0].date=new Date(Date.now()-120*864e5).toISOString().slice(0,10);
  historyThenRecent.sales.cib[1].date=historyThenRecent.sales.cib[0].date;
  const historyCalls=await targeted(historyThenRecent,['ended','sold','sold']);
  assert.deepEqual(historyCalls,historyThenRecent.sales.cib.slice(0,3).map(s=>s.url),'Check highest archive, then next pair');
  assert.equal(historyThenRecent.ebayChecks.results['111111111111'].state,'ended');
  assert.equal(historyThenRecent.ebayChecks.results['111111111112'].state,'sold');
  assert.equal(invoke('floorSales',historyThenRecent)[0].odd,true,'Ended archive cannot return as historical evidence');
  assert.equal(result(historyThenRecent).b.basis,2900);
  assert.equal(result(historyThenRecent).b.ebayReview,true,'A verified older fallback still needs review');
  assert.equal((await targeted(historyThenRecent,['sold'])).length,0,'Renders stop at the verified next eligible sale');
  const historicalOnly=cur(product,[{...sale(3000,'111111111111'),date:new Date(Date.now()-120*864e5).toISOString().slice(0,10)},
    {...sale(2900,'222222222222'),date:new Date(Date.now()-121*864e5).toISOString().slice(0,10)}]);
  assert.equal((await targeted(historicalOnly,['ended','ended'])).length,2,'All ended archives are checked and excluded');
  assert.ok(invoke('floorSales',historicalOnly).every(s=>s.odd));
  assert.equal((await targeted(historicalOnly,['sold'])).length,0,'Ended archives do not reopen on rerender');
  // Halo Reach reproduction: five older high-price ENDED pages must not beat
  // the lower confirmed sale, and the existing premium still runs afterward.
  const halo=old([39999,39995,35000,32500,32000,30999]);
  halo.product={'product-name':'Halo: Reach [Legendary Edition]','console-name':'Xbox 360','cib-price':25650};
  halo.sales.cib.forEach((row,i)=>{
    row.title='Halo Reach Legendary Edition Xbox 360 Complete In Box';
    row.date=new Date(Date.now()-(i===5?30:120)*864e5).toISOString().slice(0,10);
  });
  const expectedHalo=result({...halo,sales:{cib:[halo.sales.cib[5]]}}).r.price;
  assert.equal((await targeted(halo,['ended','ended','ended','ended','ended','sold'])).length,6);
  assert.equal(result(halo).b.basis,30999);
  assert.equal(result(halo).r.price,expectedHalo,'Premiums and rounding use the surviving verified sale');
  assert.ok(invoke('floorSales',halo).slice(0,5).every(s=>s.odd && s.verification.state==='ended'));
  // An optional manual check must obey the same rule, even for a sparse archive.
  const manualArchive=cur(product,[{...sale(3000,'111111111111'),date:new Date(Date.now()-120*864e5).toISOString().slice(0,10)}]);
  await check(manualArchive,0,{available:async()=>true,check:async()=>verified('111111111111',3000,'Example Game PS4 CIB','ended')});
  assert.equal(invoke('floorSales',manualArchive)[0].odd,true);
  const waitingArchive=cur(product,[{...sale(3000,'111111111111'),date:new Date(Date.now()-120*864e5).toISOString().slice(0,10)}]);
  waitingArchive.ebayChecks={results:{'111111111111':{state:'pending'}}};
  assert.equal(invoke('floorEbayCandidates',waitingArchive,2).length,0,'Pending archive never schedules twice');
  const standardHistory=cur({...product,id:'variant','cib-price':2000,'product-name':'Example Game [Deluxe Edition]'},[]);
  standardHistory.standardGame=old([3000,2900,2800]);
  standardHistory.standardGame.sales.cib[0].date=new Date(Date.now()-120*864e5).toISOString().slice(0,10);
  const standardHistoryCalls=[];
  await invoke('runFloorTargetedEbay',standardHistory,()=>{},()=>false,{
    targetedAvailable:async()=>true,checkTargeted:async url=>{
      standardHistoryCalls.push(url);const row=standardHistory.standardGame.sales.cib.find(s=>s.url===url);
      assert.equal(standardHistory.targetedEbay.running,true,'Historical driver still gets its original item check');
      assert.equal(result(standardHistory).r.price,3000,'Standard-sale alternatives and its fallback all round to $30');
      return verified(invoke('floorSaleKey',row),row.price,row.title);
    }
  });
  assert.deepEqual(standardHistoryCalls,[standardHistory.standardGame.sales.cib[0].url]);
  assert.equal(standardHistory.standardGame.ebayChecks.results['111111111111'].state,'sold');
  assert.equal(result(standardHistory).b.ebayReview,true,'Standard-game fallback needs the same age warning');
  const atari=cur({'product-name':'Atari 5200 System','console-name':'Atari 5200',genre:'Systems','loose-price':6896},[]);
  atari.condition='loose';atari.pick=0;
  atari.sales={loose:[{...sale(17000,'111111111111','Atari 5200 4 Port Console'),date:new Date(Date.now()-120*864e5).toISOString().slice(0,10)}]};
  const directAtari={id:'222222222222',url:'https://www.ebay.com/itm/222222222222',
    title:'Atari 5200 Console - Console Only - Tested',price:12610,shipping:3150,
    date:new Date(Date.now()-30*864e5).toISOString().slice(0,10),state:'sold',conditionText:'Pre-Owned',sellerCountry:'Canada',locationSource:'ebay-located-in'};
  atari.directEbay={result:{state:'ready',sales:[directAtari]}};
  const atariCalls=[];
  await invoke('runFloorTargetedEbay',atari,()=>{},()=>false,{targetedAvailable:async()=>true,checkTargeted:async url=>{
    atariCalls.push(url);return directAtari;
  }});
  assert.deepEqual(atariCalls,[atari.sales.loose[0].url,directAtari.url],'Check selected historical row and continue when unreadable');
  assert.equal(atari.ebayChecks.results[directAtari.id].state,'sold');
  assert.equal(atari.pick,0,'Do not change staff selection');
  assert.equal(result(atari).b.basis,17000,'Checking more evidence does not remove the selected historical reference');
  const good = old([3000, 2900, 2800, 2700]); const original = result(good).r.price;
  assert.equal((await targeted(good, ['sold'])).length, 1);
  assert.equal(result(good).r.price, original); assert.equal(result(good).b.ebayReview, undefined);
  const retries = old([3000, 2900, 2800, 2700]);
  assert.equal((await targeted(retries, ['offer', 'ended', 'sold'])).length, 3);
  assert.equal(result(retries).b.basis, 2800); assert.equal(result(retries).b.ebayReview, undefined);
  const unlimited = old([3000, 2900, 2800, 2700, 2600, 2500, 2400]);
  const responsive = old([3000,2900,2800]); let browserTurn=false, responsiveCalls=0;
  await invoke('runFloorTargetedEbay', responsive, () => {}, () => false, {
    targetedAvailable: async()=>true,
    checkTargeted: async url=>{
      if (++responsiveCalls===1) setTimeout(()=>{browserTurn=true;},0);
      else assert.equal(browserTurn,true,'browser timers/input get a turn before the next cached batch');
      const row=responsive.sales.cib.find(s=>s.url===url);
      return verified(invoke('floorSaleKey',row),row.price,row.title,responsiveCalls===1?'ended':'sold');
    }
  });
  assert.equal(result(responsive).b.basis,2900,'yielding does not change the winning sale');
  assert.equal((await targeted(unlimited, ['offer', 'ended', 'offer', 'unknown', 'ended', 'sold', 'ended'])).length, 7);
  assert.equal(result(unlimited).b.basis, 2500); assert.equal(result(unlimited).b.ebayReview, true);
  assert.equal((await targeted(unlimited, ['sold'])).length, 0, 'Renders cannot repeat completed checks');
  const exhausted = old([3000, 2900, 2800, 2700, 2600]);
  assert.equal((await targeted(exhausted, Array(5).fill('ended'))).length, 5);
  assert.equal(result(exhausted).b.from, 'pricecharting'); assert.equal(result(exhausted).b.ebayReview, true);
  assert.equal((await targeted(exhausted, ['sold'])).length, 0);
  const unknown = old([3000, 2900]);
  assert.equal((await targeted(unknown, ['unknown', 'sold'])).length, 2);
  assert.equal(result(unknown).b.basis, 2900); assert.equal(result(unknown).b.ebayReview, true);
  assert.equal(unknown.ebayChecks.results['111111111111'].state, 'unknown', 'Unreadable is not mislabeled ended');
  const blocked = old([3000, 2900, 2800, 2700]);
  assert.equal((await targeted(blocked, Array(4).fill('unknown'))).length, 4);
  assert.equal(result(blocked).b.ebayReview, true);
  assert.equal((await targeted(blocked, ['sold'])).length, 0, 'No unreadable retry loop');
  const parallel = old([3000, 2900, 2800, 2700, 2600]); const pendingParallel = []; let active = 0, peak = 0;
  const parallelTask = invoke('runFloorTargetedEbay', parallel, () => {}, () => false, {
    targetedAvailable: async () => true, checkTargeted: url => new Promise(resolve => {
      active++; peak = Math.max(peak, active);
      pendingParallel.push({ url, finish: value => { active--; resolve(value); } });
    })
  });
  await new Promise(r => setTimeout(r, 10));
  assert.equal(pendingParallel.length, 1, 'Only one first-sale request');
  pendingParallel[0].finish(verified('111111111111', null, undefined, 'ended'));
  await new Promise(r => setTimeout(r, 10));
  assert.equal(pendingParallel.length, 3, 'The next pair starts together'); assert.equal(peak, 2);
  pendingParallel[2].finish(verified('111111111113', 2800));
  await new Promise(r => setTimeout(r, 10));
  assert.equal(result(parallel).b.ebayChecking, false, 'The confirmed $28 and pending $29 both give staff $30');
  assert.equal(result(parallel).r.price, 3000);
  pendingParallel[1].finish(verified('111111111112', null, undefined, 'ended'));
  await parallelTask;
  assert.equal(result(parallel).b.basis, 2800); assert.equal(pendingParallel.length, 3, 'No later pair after verified driver');
  const early = old([3000, 2900, 2800]); const pendingEarly = [];
  const earlyTask = invoke('runFloorTargetedEbay', early, () => {}, () => false, {
    targetedAvailable: async () => true, checkTargeted: () => new Promise(resolve => pendingEarly.push(resolve))
  });
  await new Promise(r => setTimeout(r, 10));
  pendingEarly[0](verified('111111111111', null, undefined, 'ended')); await new Promise(r => setTimeout(r, 10));
  pendingEarly[1](verified('111111111112', 2900)); await new Promise(r => setTimeout(r, 10));
  assert.equal(result(early).b.ebayChecking, undefined, 'Verified highest driver unlocks without waiting for its pair');
  pendingEarly[2](null); await earlyTask;
  assert.equal(result(early).b.basis, 2900); assert.equal(result(early).b.ebayReview, undefined, 'Unreadable lower backup cannot cast doubt on a verified higher price');
  const loading = old([3000, 2900, 2800]);
  loading.salesLoading = true; loading.gamestopStock = { state: 'loading' }; loading.product = { ...product, 'gamestop-price': 4000 };
  assert.equal((await targeted(loading, ['ended'])).length, 0, 'Defer originals below the pending GameStop price');
  assert.equal(result(loading).b.waiting, true, 'Provisional planning never publishes a final price');
  assert.equal((await targeted(loading, ['sold'])).length, 0, 'No pair until sources finish');
  loading.salesLoading = false; loading.gamestopStock = { state: 'out', title: 'Example Game PS4' };
  assert.equal((await targeted(loading, ['ended','sold','ended'])).length, 3, 'Out of stock releases the deferred leader and then the pair');
  assert.equal(result(loading).b.basis, 2900);
  for (const source of ['gamestop','amazon']) {
    const scan = old([2500,2400]);
    if (source === 'gamestop') scan.product = {...product,'gamestop-price':3500};
    else scan.amazon = {found:true,title:'Example Game PS4',offers:[{price:3500,sub:'very_good'}]};
    assert.equal((await targeted(scan, ['sold'])).length,0,source);
    assert.equal(result(scan).b.from,source);
    scan.sales.cib.unshift({...sale(4200,'999999999998'),date:scan.sales.cib[0].date});
    assert.equal((await targeted(scan, ['ended'])).length,1,'Stop after rejecting the only sale above '+source);
    assert.equal(result(scan).b.basis,3500);
  }
  {
    const titles = [];
    ctx.recordReview = async (route,{body}) => { titles.push([route,body]); return {excluded:[]}; };
    vm.runInContext('floorAiSet=true; api=recordReview',ctx);
    try {
      for (const source of ['gamestop','amazon']) {
        const scan = old([2500,2400]);
        scan.quickPricingEnabled = true;
        scan.product = {...product,'gamestop-price':source === 'gamestop' ? 3500 : 0};
        scan.amazon = {found:true,amazonIdentity:{decision:'match'},title:'Example Game PS4',
          offers:[{price:source === 'amazon' ? 3500 : 2800,sub:'very_good'}]};
        scan.sales.cib.push(sale(3100,'999999999997','Example Game PS4 CIB Special Bonus'));
        await invoke('runFloorAi',scan);
        assert.equal(titles.length,0,'No paid review below '+source);
        scan.sales.cib.push(sale(4500,'999999999996','Example Game PS4 complete'));
        await invoke('runFloorAi',scan);
        assert.equal(titles.length,1);
        assert.deepEqual(Array.from(titles.pop()[1].listings,l=>l.title),['Example Game PS4 complete']);
      }
      const variant = cur({...product,'product-name':'Example Game [Deluxe Edition]'},[
        sale(2500,'999999999995','Example Game Deluxe Edition PS4 CIB')]);
      variant.quickPricingEnabled=true;
      variant.standardGame=cur({...product,'gamestop-price':3500},[]);
      assert.equal(result(variant).b.from,'standard');
      await invoke('runFloorAi',variant);
      assert.equal(titles.length,0,'Standard edition already sets a higher minimum');
      const unconfirmed = old([2500]);
      unconfirmed.quickPricingEnabled=true;
      unconfirmed.amazon={found:true,amazonIdentity:{decision:'unavailable'},title:'Example Game PS4',
        offers:[{price:3500,sub:'very_good'}]};
      await invoke('runFloorAi',unconfirmed);
      assert.deepEqual(Array.from(titles.pop()[1].listings,l=>l.source),['Sale'],'Unconfirmed Amazon cannot stop research');
      const lateFloor = old([2500,2300]);
      lateFloor.quickPricingEnabled = true;
      let reads = 0;
      await invoke('runFloorTargetedEbay',lateFloor,()=>{},()=>false,{targetedAvailable:async()=>true,checkTargeted:async()=>{
        reads++;
        lateFloor.product={...product,'gamestop-price':3500};
        return {...verified('111111111111',2500),photos:['example']};
      }});
      assert.equal(reads,1); assert.equal(titles.length,0,'Late price stops description and photo requests');
      assert.equal(result(lateFloor).b.basis,3500);
      assert.equal(lateFloor.ebayChecks.results['111111111111'],undefined,'No false verification');
    } finally { vm.runInContext('api=originalApi; floorAiSet=false',ctx); }
  }
  {
    const scan = cur({...product,id:'123','gamestop-price':3500},[]);
    const pages = [];
    const helper = {search:async (query,page)=>{
      pages.push(page);
      const id=String(111111111110+page);
      return {state:'ready',sorted:true,page,more:page===1,sales:[{...sale(2600-page*100,id,
        page===1?'Example Game 2 PS4 CIB':'Example Game PS4 CIB'),id,shipping:0,state:'sold',
        date:invoke('floorSaleAgeWindow').today,conditionText:'Pre-Owned',sellerCountry:'United States',locationSource:'ebay-located-in'}]};
    }};
    const search = () => invoke('runFloorEbaySearch',scan,()=>{},()=>false,helper,null,null);
    await search(); await search();
    assert.deepEqual(pages,[1],'Do not fetch cheaper ranked pages or repeat on redraw');
    assert.equal(scan.directEbay.result.stoppedBelow,3500);
    scan.gamestopStock={state:'out',title:'Example Game PS4'};
    await search();
    assert.deepEqual(pages,[1,2],'Continue when the minimum no longer applies');
    assert.equal(result(scan).b.basis,2400);
  }
  // Late related-page evidence can introduce a higher driver even after an early sold result.
  const late = old([3000]); late.salesLoading = true;
  await targeted(late, ['sold']);
  late.sales.cib.unshift({ ...sale(3100, '999999999999'), date: old([3100]).sales.cib[0].date }); late.salesLoading = false;
  assert.equal((await targeted(late, ['sold'])).length, 1);
  assert.equal(result(late).b.basis, 3100);
  const priceUnchanged = old([3000, 2900]); const planned = invoke('floorEbayCandidates', priceUnchanged, 2);
  assert.equal(planned.length, 2); assert.equal(priceUnchanged.ebayChecks, undefined, 'Planning cannot exclude real sales');
  assert.equal(result(priceUnchanged).b.basis, 3000);
  const absentTarget = old([3000]); await invoke('runFloorTargetedEbay', absentTarget, () => {}, () => false, null);
  assert.equal(result(absentTarget).b.ebayReview, true); assert.equal(absentTarget.targetedEbay.running, false);
  const recovered=cur(product,[]);
  recovered.directEbay={result:{...direct.directEbay.result,partial:true,issues:[{code:'page-failed',page:2},{code:'unreadable',page:1}]}};
  recovered.product=direct.product;
  let probes=0;const recoveryCalls=[];
  const recoveringHelper={targetedAvailable:async()=>++probes>1,checkTargeted:async url=>{
    recoveryCalls.push(url);const row=recovered.directEbay.result.sales.find(s=>s.url===url);
    return verified(row.id,row.price,row.title);
  }};
  await invoke('runFloorTargetedEbay',recovered,()=>{},()=>false,recoveringHelper);
  assert.equal(recovered.targetedEbay.unavailable,true);
  await invoke('runFloorTargetedEbay',recovered,()=>{},()=>false,recoveringHelper);
  assert.deepEqual(recoveryCalls,[recovered.directEbay.result.sales[0].url],'Partial search still verifies its highest candidate after a missed capability response');
  assert.equal(recovered.targetedEbay.unavailable,false);
  assert.equal(recovered.targetedEbay.recoveryAttempted,true);
  assert.equal(result(recovered).b.ebayReview,true,'Unreadable search cards still require review after item verification');
  const staysUnavailable=cur(recovered.product,[]);staysUnavailable.directEbay=recovered.directEbay;
  const disconnected=old([3000,2900,2500]);
  disconnected.directEbay={result:{state:'ready',sales:[],partial:true}};
  const lostIds=[];
  const flaky={targetedAvailable:async()=>true, checkTargeted:async url=>{
    const id=url.split('/').pop(); lostIds.push(id);
    return lostIds.length===1 ? {state:'unknown',reason:'helper-disconnected'} : verified(id,3000);
  }};
  await invoke('runFloorTargetedEbay',disconnected,()=>{},()=>false,flaky);
  assert.equal(lostIds.length,1,'No cascade of rejected listings on a disconnected bridge');
  assert.equal(disconnected.ebayChecks.results[lostIds[0]],undefined);
  assert.match(invoke('floorBasis',disconnected).photoWarning,/Helper disconnected/);
  disconnected.targetedEbay.unavailable=false;
  await invoke('runFloorTargetedEbay',disconnected,()=>{},()=>false,flaky);
  assert.equal(lostIds[1],lostIds[0],'Resume starts with the same top item');
  assert.equal(disconnected.ebayChecks.results[lostIds[0]].state,'sold');
  let unavailableProbes=0;
  for(let i=0;i<5;i++) await invoke('runFloorTargetedEbay',staysUnavailable,()=>{},()=>false,{
    targetedAvailable:async()=>{unavailableProbes++;return false;},checkTargeted:async()=>{throw Error('must not open tabs');}
  });
  assert.equal(unavailableProbes,2,'One recovery only; repeated renders cannot create a retry loop');
  const cancelled = old([3000]); assert.equal((await targeted(cancelled, ['sold'], () => true)).length, 0);
  const recent = cur(product, [sale(3000, '111111111111')]); recent.sales.cib[0].date = new Date().toISOString().slice(0, 10);
  assert.equal((await targeted(recent, ['sold'])).length, 1, 'Recent price-driving sales are checked too');
  const gap = cur(product, [sale(6000, '111111111111')]); gap.sales.cib[0].date = new Date().toISOString().slice(0, 10);
  gap.amazon = { found: true, title: 'Example Game PS4', platforms: ['Playstation 4'], offers: [{ price: 2300, shipping: 0, sub: 'very_good' }] };
  assert.equal((await targeted(gap, ['sold'])).length, 1, 'Large Amazon discrepancy triggers a recent sale');
  const amazonDriver = old([3000]); amazonDriver.amazon = { found: true, title: 'Example Game PS4', platforms: ['Playstation 4'], offers: [{ price: 4000, shipping: 0, sub: 'very_good' }] };
  assert.equal((await targeted(amazonDriver, ['sold'])).length, 0, 'Do not check eBay when Amazon drives');
  const limitedByAmazon = old([4000, 2500]);
  limitedByAmazon.amazon = { found: true, title: 'Example Game PS4', platforms: ['Playstation 4'], offers: [{ price: 3000, shipping: 0, sub: 'very_good' }] };
  assert.equal((await targeted(limitedByAmazon, ['ended'])).length, 1, 'No speculative check below the Amazon baseline');
  assert.equal(result(limitedByAmazon).b.from, 'amazon');
  const typed = old([3000]); typed.typed = 4000; assert.equal((await targeted(typed, ['sold'])).length, 0);
  const premiumItem = old([10000]); premiumItem.product = { 'product-name': 'Pokemon Red', 'console-name': 'GameBoy', 'loose-price': 6000 };
  premiumItem.condition = 'loose'; premiumItem.sales.loose = premiumItem.sales.cib;
  premiumItem.sales.loose[0].title = 'Pokemon Red GameBoy authentic';
  const premiumBefore = result(premiumItem).r.price;
  await targeted(premiumItem, ['sold']); assert.equal(result(premiumItem).r.price, premiumBefore, 'Targeted verification preserves premiums and rounding');
  const variant = cur({ ...product, id: 'variant', 'product-name': 'Example Game [Deluxe Edition]' },
    [sale(2000, '888888888888', 'Example Game Deluxe Edition PS4 CIB')]);
  variant.standardGame = old([3000, 2900]);
  let standardCalls = 0;
  await invoke('runFloorTargetedEbay', variant, () => {}, () => false, {
    targetedAvailable: async () => true, checkTargeted: async url => {
      standardCalls++; const row = variant.standardGame.sales.cib.find(s => s.url === url);
      return verified(invoke('floorSaleKey', row), row.price);
    }
  });
  assert.equal(standardCalls, 1); assert.equal(result(variant).b.from, 'standard');
  assert.equal(variant.standardGame.ebayChecks.results['111111111111'].state, 'sold');
  assert.equal(result(variant).b.ebayReview, undefined, 'Standard baseline driver verification is retained');
  // Mass Effect's standard search card says Sold, but its original page only
  // says out of stock. It must be skipped even when used through an edition.
  const massBase = { id:'37337', 'product-name':'Mass Effect Andromeda', 'console-name':'Xbox One', 'cib-price':639 };
  const mass = cur({ ...massBase, id:'37339', 'product-name':'Mass Effect Andromeda [Deluxe Edition]', 'cib-price':901 }, []);
  mass.standardGame = { product:massBase, sales:{cib:[]} };
  const baseRows = [[636,1190,'168703227892'],[775,850,'168433959071']].map(([price,shipping,id]) => ({
    ...sale(price,id,'Mass Effect Andromeda Xbox One Complete In Box'), id, shipping,
    date:id==='168703227892'?'2026-11-03':'2026-10-24', state:'sold', conditionText:'Pre-Owned',
    sellerCountry:id==='168703227892'?'Canada':'United States', locationSource:'ebay-located-in'
  }));
  mass.directEbay = { result:{state:'ready',sales:[]}, standard:{result:{state:'ready',sales:baseRows}} };
  const massCalls=[];
  await invoke('runFloorTargetedEbay', mass, () => {
    const b=result(mass).b;
    if (b.basis===1826) {
      assert.equal(b.ebayChecking,true,'Standard candidate remains pending while its item is checked');
      const html=invoke('floorStandardHtml',b);
      assert.match(html,/candidate · (?:unverified|checking sale)/);
      assert.doesNotMatch(html,/data-sale=/,'Standard rows must not select unrelated main-edition indices');
    }
  }, () => false, { targetedAvailable:async()=>true, checkTargeted:async url=>{
    const row=baseRows.find(s=>s.url===url); massCalls.push(row.id);
    return verified(row.id,row.price,row.title,row.id==='168703227892'?'unknown':'sold');
  }});
  assert.deepEqual(massCalls,['168703227892','168433959071']);
  assert.equal(result(mass).b.basis,1625,'Unverified $18.26 cannot raise the standard baseline');
  assert.equal(result(mass).r.price,1500,'Confirmed $16.25 standard baseline rounds normally');
  const massHtml=invoke('floorStandardHtml',result(mass).b);
  assert.match(massHtml,/Sold price verified/);
  assert.match(massHtml,/Unverified — review manually/);
  assert.match(massHtml,/Standard-game sales not verified \/ excluded \(1\)/);
  let repeatCalls=0;
  await invoke('runFloorTargetedEbay',mass,()=>{},()=>false,{targetedAvailable:async()=>true,checkTargeted:async()=>{repeatCalls++;return null;}});
  assert.equal(repeatCalls,0,'Stop once the highest remaining standard sale is confirmed');
  assert.equal(result(mass).b.basis,1625,'Completed original-page exclusion survives re-renders');
  const pendingTarget = old([3500, 2900]); const finishTarget = [];
  const running = invoke('runFloorTargetedEbay', pendingTarget, () => {}, () => false, {
    targetedAvailable: async () => true, checkTargeted: () => new Promise(r => { finishTarget.push(r); })
  });
  await new Promise(r => setTimeout(r, 10)); assert.equal(result(pendingTarget).b.ebayChecking, true);
  pendingTarget.targetedEbay = null; pendingTarget.ebayChecks = null;
  for (const finish of finishTarget) finish(verified('111111111111', null, undefined, 'ended')); await running;
  assert.equal(pendingTarget.ebayChecks, null, 'An old condition run cannot restore results after a switch back');
  const override = old([3000, 2900]); let finishOverride;
  const overriding = invoke('runFloorTargetedEbay', override, () => {}, () => override.typed != null, {
    targetedAvailable: async () => true, checkTargeted: () => new Promise(r => { finishOverride = r; })
  });
  await new Promise(r => setTimeout(r, 10)); override.typed = 5000;
  finishOverride(verified('111111111111', 3000)); await overriding;
  assert.equal(result(override).b.from, 'typed'); assert.equal(result(override).b.ebayReview, undefined);
  assert.equal(override.ebayChecks.results['111111111111'], undefined, 'Cancelled rows do not stay pending');
  override.typed = null; await targeted(override, ['sold']);
  assert.equal(result(override).b.basis, 3000); assert.equal(result(override).b.ebayChecking, undefined);
  const missing = old([3000, 2900]); missing.sales.cib[0].url = null;
  assert.equal((await targeted(missing, ['sold'])).length, 1, 'Missing links are skipped without opening a tab');
  assert.equal(result(missing).b.basis, 2900); assert.equal(result(missing).b.ebayReview, true);
  assert.ok(invoke('floorBasisInfo', result(unknown).b).reviewNotes.some(n => n.includes('Price needs review')));
  // A legacy helper without the targeted capability never receives automatic tabs.
  const automatic = cur(); ctx.automatic = automatic;
  ctx.window = { P2WEbayHelper: forbidden };
  vm.runInContext('floorCur = automatic; fetchFloorProductSales = async () => ({ sales: automatic.sales }); loadFloorGameStopStock = () => {};', ctx);
  await invoke('loadFloorSales', automatic.product); assert.equal(forbiddenCalls, 0);
  const html = element('#floorPricer').innerHTML;
  assert.match(html, /Check selected sale/); assert.doesNotMatch(html, /Recheck sales|Verifying eBay sales/);
  assert.match(html, /Individual sale verification unavailable/);
  assert.match(html, /data-floor-act="ebay-resume"/);
  assert.doesNotMatch(html, /data-floor-act="add" disabled/, 'Ordinary Add to list is available without eBay checking');
  console.log('Targeted and optional eBay checks passed: uncapped paired driver checks, condition cancellation, unknown review, standard baseline, helper compatibility and premiums preserved.');
})().catch(e => { console.error(e); process.exitCode = 1; });

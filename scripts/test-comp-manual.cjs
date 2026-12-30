'use strict';
// Exercise the staff Sold listings controls entirely offline.
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const nodes={},element=()=>({value:'',children:[],append(...items){this.children.push(...items)}});
const document={querySelector:id=>nodes[id]??=element(),createElement:element,addEventListener(){}};
const ctx=vm.createContext({console,document,window:{},Date,URL,URLSearchParams,AbortController,AbortSignal,
  setTimeout,clearTimeout,localStorage:{getItem:()=>null}});
const run=src=>vm.runInContext(src,ctx);
run(fs.readFileSync('trade-in/app.js','utf8').replace(/\binit\(\);\s*$/,''));
const cash=amount=>({currency:'USD',amount});
async function check({name='Tekken 4',cache=false,helper=null,change={},group=false,pause=false,cancel=false,queued=false}={}){
  const product={'product-name':name,'console-name':'Playstation 2'};
  const title=name+' PS2 Complete CIB',itemId='128058739352',date='2026-12-19';
  const row={title,itemId,lastSoldDate:date,averageSoldPrice:cash('54.99'),averageShipping:cash('0.00'),
    soldUnits:group?2:1,recordType:group?'listing_aggregate':'single_unit_listing',
    soldPrice:group?null:cash('54.99'),totalSales:cash(group?'109.98':'54.99')};
  const detail={title,itemId,soldDate:date,price:'54.99',seller:'fixture',currency:'USD',status:'sold',
    quantitySold:1,condition:'Good',...change};
  let paid=0,tabs=0;
  ctx.owner={product,condition:'cib'};
  ctx.window.P2WEbayHelper=helper?{available:async()=>true,check:async()=>{
    tabs++;if(cancel)run('++compGeneration');
    return {id:itemId,title,price:5499,state:helper,source:'browser-helper',statusText:change.statusText};
  }}:null;
  ctx.request=async(path,opts)=>{
    if(path==='floor/compsniper-original')return {data:cache?detail:null};
    assert.equal(path,'floor/compsniper');
    if(!opts.body.itemId)return {cached:true,data:{source:'ebay_sold_history',displayCurrency:'USD',results:[row]}};
    assert.equal(opts.body.itemId,itemId);paid++;return {cached:false,data:detail};
  };
  ctx.pause=pause;
  run('floorCur=owner;auth.enabled=true;auth.role="staff";compEnabled=true;floorSearchOnHold=pause;api=request;wireComp()');
  await nodes['#compSearch'].onclick();
  const [button,details]=nodes['#compResults'].children.at(-1).children;
  if (queued) {
    let release;
    ctx.gate={wait:new Promise(resolve=>{release=resolve})};
    run('floorEbayPauses.set(window.P2WEbayHelper,gate)');
    setImmediate(()=>{
      run(queued==='pause'?'floorSearchOnHold=true':'++compGeneration');
      ctx.gate.wait=null;
      release();
    });
  }
  await button.onclick();
  assert.equal(ctx.owner.compUsage.used,paid);
  return {paid,tabs,html:details.innerHTML||details.textContent||''};
}
(async()=>{
  const offline=await check();
  assert.equal(offline.paid,1);
  assert.match(offline.html,/matches/i);
  const saved=await check({cache:true,helper:'sold'});
  assert.equal(saved.paid+saved.tabs,0);
  assert.match(saved.html,/Cached/);
  assert.match(nodes['#compCredits'].textContent,/0 credits · 2 cached/);
  const inactive=await check({cache:true,change:{status:'active'}});
  assert.equal(inactive.paid,0);
  assert.match(inactive.html,/unconfirmed/);
  for(const helper of ['ended','offer','multi-sold','sold']){
    const r=await check({helper});
    assert.equal(r.paid,0);assert.equal(r.tabs,1);
  }
  assert.equal((await check({helper:'unknown',cancel:true})).paid,0);
  const wrongDay=await check({helper:'sold',change:{statusText:'This listing sold on Dec 1 at 11:59 PM.'}});
  assert.match(wrongDay.html,/date mismatch/i);
  assert.equal(wrongDay.paid,0);
  assert.equal((await check({pause:true})).paid,0);
  for (const queued of ['pause','switch']) {
    const result=await check({helper:'unknown',queued});
    assert.equal(result.tabs+result.paid,0,queued);
  }
  for(const change of [{status:'active'},{status:'ended'},{quantitySold:0},{quantitySold:3},{price:'99.00'},
    {soldDate:'2025-12-19'},{currency:'CAD'},{title:'Kingdom Hearts II'}]){
    const r=await check({name:'Kingdom Hearts',helper:'unknown',change});
    assert.equal(r.paid,1);
    assert.match(r.html,/unconfirmed/i);
  }
  assert.match((await check({group:true})).html,/grouped/i);
  console.log('PASS manual CompSniper originals, cached and disconnected checks, exclusions, costs and cancellation');
})().catch(e=>{console.error(e);process.exitCode=1});

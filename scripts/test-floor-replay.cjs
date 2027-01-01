'use strict';
// Fixture replay only. No network, browser, or provider credentials.
const assert=require('node:assert/strict'), vm=require('node:vm'), fs=require('node:fs');
const ctx=vm.createContext({console,Date,URL,URLSearchParams,AbortController,AbortSignal,setTimeout,clearTimeout,
  crypto:require('node:crypto'),localStorage:{getItem:()=>null},document:{querySelector:()=>null,addEventListener(){}}});
const run=s=>vm.runInContext(s,ctx);
run(fs.readFileSync('trade-in/app.js','utf8').replace(/\binit\(\);\s*$/, ''));
const events=[], requests=[];
ctx.apiMock=async(route,opts)=>{
  if(route==='floor/replay'){ events.push(opts.body); return {recorded:true}; }
  assert.equal(route,'floor/compsniper');
  requests.push(opts.body);
  return {data:{items:ctx.items},cached:true,recorded:true};
};
run("api=apiMock;auth.enabled=true;auth.role='staff';compEnabled=true;floorReplayEnabled=true;floorSaleAgeWindow=()=>({today:'2026-12-28',cutoff:'2026-09-29',oldest:'2023-12-28'})");
const name='Stranger of Paradise Final Fantasy Origin';
ctx.cur={product:{id:'1234','product-name':name,'console-name':'Xbox Series X','new-price':1899},
  condition:'new',sales:{new:[]},amazon:{found:false},researchRequested:true,ebayChecks:{results:{}}};
const row=(i,title,price,shipping,condition='Brand New')=>({itemId:'12345678901'+i,title,
  endedAt:['2026-10-16','2026-10-06','2026-12-12'][i]||'2026-12-01',condition,soldPrice:price,
  shippingPrice:shipping,shippingType:shipping==='0'?'free':'paid',shippingCurrency:'USD',itemLocation:'United States',sellerUsername:'seller'+i});
ctx.items=[row(0,name+' - Xbox Series X, New XBOX ONE / XBOX S','25.00','6.56'),
  row(1,name+' (Microsoft Xbox Series X-XBOX ONE)','17.99','9.50'),
  row(2,name+' Xbox Series X|S One Brand New Sealed','25.00','0'),
  row(3,name+' Xbox Series X Open Box','60.00','0'),
  row(4,name+' Xbox Series X','75.00','0','New (Other)'),
  row(5,name+' Xbox Series X','80.00','0','Pre-Owned'),
  row(6,name+' Xbox Series X','90.00','0',''),
  row(7,name+' Xbox Series X','95.00','0','Brand New')];
ctx.items[7].bestOfferAccepted=true;
(async()=>{
  await run("compPrimary(cur,()=>{},()=>false,api)");
  assert.equal(requests.length,1);
  assert.equal(requests[0].replay.grade,'new');
  assert.deepEqual(Array.from(run('floorSales(cur).map(s=>s.price)')),[3156,2749,2500]);
  ctx.sale=run("floorEbayCandidates(cur,1,true)[0].sale");
  assert.equal(ctx.sale.price,3156);
  assert.equal(ctx.sale.verification.state,'search');
  ctx.original={title:ctx.sale.title,id:ctx.sale.id,state:'sold',source:'browser-helper',price:2500,conditionText:'Brand New'};
  assert.equal(run("floorEbayResult(sale,cur.product,original,'new').state"),'sold');
  assert.equal(run("floorEbayResult(sale,cur.product,{...original,conditionText:'Pre-Owned'},'new').state"),'mismatch');
  ctx.helper={checkTargeted:async()=>({state:'unknown',reason:'ebay-service-error',serviceError:true,private:'never'})};
  await run('floorReadOriginal(cur,helper,sale.url,false,true,sale)');
  run("replayEvent(replayScope(cur),'review',sale,{source:'compsniper',state:'sold'})");
  assert.equal(events.length,2);
  assert.equal(events[0].scope.scan,requests[0].replay.scan);
  assert.equal(events[0].result.reason,'ebay-service-error');
  assert.equal(events[0].result.private,undefined);
  assert.equal(events[1].result.source,'compsniper');
  assert.equal(events[0].card.price,2500);
  assert.equal(events[0].card.shipping,656);
  // Two helper replies can represent one browser visit. Preserve the
  // extension's read classification independently of the sale verdict.
  for (const helperRead of ['opened','cached','joined','failed','never',undefined]) {
    ctx.readResult={state:'unknown',helperRead};
    await run('replayHelper(cur,sale,async()=>readResult)');
    assert.equal(events.at(-1).result.helperRead,helperRead==='never'?undefined:helperRead);
  }
  run("replayEvent(replayScope(cur),'review',sale,{state:'sold',helperRead:'opened'})");
  assert.equal(events.at(-1).result.helperRead,undefined);
  for (const manual of [false,true]) {
    ctx.manual=manual;
    run("replayEvent(replayScope(cur),'review',sale,{state:'unknown',retainedPrevious:true},manual)");
    const {result,card}=events.at(-1);
    assert.equal(result.skipped,manual?undefined:true);
    assert.equal(result.retainedPrevious,manual?true:undefined);
    assert.equal(result.price,undefined);
    assert.equal(card.price,2500);
    assert.equal(card.shipping,656);
  }
  ctx.game={'product-name':'Gran Turismo 7','console-name':'Playstation 5'};
  ctx.r={title:'Gran Turismo 7 PS5',id:'123456789123',count:1,isoDate:'2026-10-15',price:2999,grade:'Brand New'};
  assert(run("compCandidate(r,game,'new')"));
  assert(!run("compCandidate({...r,title:r.title+' used'},game,'new')"));
  assert(!run("compCandidate({...r,grade:null},game,'new',{itemId:'987654321123',condition:'Brand New',title:r.title,endedAt:r.isoDate})"));
  // Both versions search the same page, then use different release filters.
  const version='Fallout 76 [Tricentennial Edition]';
  ctx.variant={product:{id:'53742','product-name':version,'console-name':'Xbox One','cib-price':1247},
    condition:'cib',researchRequested:true,sales:{cib:[]}};
  ctx.items=Array.from({length:12},(_,i)=>({...row(i,'Fallout 76 '+(i%2?'Tricentennial Edition ':'')+'Xbox One Complete CIB','19.99','0','Pre-Owned'),
    itemId:String(123456789000+i)}));
  for(const fresh of [false,true]) {
    requests.length=events.length=0;
    ctx.variant.compUsage={fresh,used:0,pending:0,cached:0,unknown:0,details:0};
    assert.ok(await run('compPrimary(variant,()=>{},()=>false,async(...args)=>({...await api(...args),cached:false}))'));
    assert.equal(requests.length,1);
    assert.equal(ctx.variant.compUsage.used,1);
    assert.equal(!!requests[0].fresh,fresh);
    assert.equal(events.length,1);
    assert.equal(events[0].kind,'reuse');
    assert.equal(events[0].scope.standardOf,'53742');
    assert.equal(events[0].scope.scan,requests[0].replay.scan);
    assert.equal(events[0].request.keyword,requests[0].keyword);
    const result=ctx.variant.directEbay;
    assert.equal(result.result.sales.length,6);
    assert.equal(result.standard.result.sales.length,6);
    assert.ok(result.result.sales.every(c=>c.title.includes('Tricentennial')));
    assert.ok(result.standard.result.sales.every(c=>!c.title.includes('Tricentennial')));
    assert.equal(run("replayScope(variant,{id:'53741','product-name':'Fallout 76','console-name':'Xbox One'}).standardOf"),'53742');
  }
  requests.length=events.length=0;
  assert.ok(await run('compPrimary(variant,()=>{},()=>false,async(...args)=>({...await api(...args),recorded:false}))'));
  assert.equal(requests.length,1,'An archive failure cannot trigger a duplicate paid search');
  assert.equal(events.length,0);
  // A blocked standard edition must not erase the selected edition.
  ctx.items=ctx.items.filter(item=>item.title.includes('Tricentennial'));
  let hits=0;
  ctx.throttle=async(route,opts)=>{
    hits++;
    if(opts.body.sort!=='ranked') throw {status:429};
    return ctx.apiMock(route,opts);
  };
  assert.ok(await run('compPrimary(variant,()=>{},()=>false,throttle)'));
  assert.equal(hits,2);
  assert.equal(ctx.variant.directEbay.result.sales.length,6);
  assert.equal(ctx.variant.directEbay.standard.result.state,'unavailable');
  assert.ok(ctx.variant.compUsage.providerLimited);
  console.log('PASS structured New grade, delivered ranking, offer protections, helper review and shared edition replay');
})().catch(e=>{console.error(e);process.exitCode=1});

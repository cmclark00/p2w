// Run the actual floor calculator and rendering logic with no live writes.
'use strict';
const fs = require('node:fs'), vm = require('node:vm'), assert = require('node:assert/strict');
const el = {hidden:true}, calls=[];
const ctx = vm.createContext({console,Date,URL,AbortSignal,crypto:require('node:crypto').webcrypto,
  document:{querySelector:s=>s==="#floorHistoryWarning"?el:{},addEventListener(){}}, localStorage:{getItem(){return null;},setItem(){}},
  save: async(route,options)=>{calls.push({route,options});return {saved:true};}});
const run = code => vm.runInContext(code,ctx);
run(fs.readFileSync('trade-in/dead-games.js','utf8'));
run(fs.readFileSync('trade-in/app.js','utf8').replace(/\binit\(\);\s*$/, ''));
(async()=>{
 run(`auth.enabled=true; auth.role='staff'; api=save; floor.staff='Chris'; floor.name='PS3';
 const card={product:{id:'102','product-name':'Example Game','console-name':'Playstation 3','cib-price':1499},
   condition:'cib', quickPricingEnabled:true, pick:null, typed:null, quickSales:{sales:{cib:[
     {title:'Example Game PS3 CIB',price:1975,url:'https://www.ebay.com/itm/123456789011?tracking=drop'},
     {title:'Example Game Xbox 360 CIB',price:3200,url:'https://www.ebay.com/itm/123456789012'}
   ]}}};
 const answer=floorResult(card), record=(b=answer.b,r=answer.r)=>recordFloorDecision(card,b,r,[],false);
 record({...answer.b,waiting:true}); record({...answer.b,ebayChecking:true}); record(answer.b,null);
 record({...answer.b,from:'typed'});auth.enabled=false;record();auth.enabled=true;`);
 assert.equal(calls.length,0);
 run('record();record()');
 assert.equal(calls.length,1);
 assert.equal(calls[0].route,'floor/history');
 const row=calls[0].options.body;
 run('floorCur={...card}; renderFloorPricer(); renderFloorPricer();');
 assert.equal(calls.length,2,'only one receipt for a newly rendered quick lookup');
 assert.equal(calls[1].options.body.price,row.price);
 calls.pop();
 assert.equal(row.price,2000);assert.equal(row.pc,1499);
 // Preserve the calculator's $100+ review badge in the shared decision.
 for (const [game,platform,price,expected] of [
   ['Castlevania Symphony of the Night','Playstation',30000,true],
   ['Tekken 4','Playstation 2',10000,true],['Cobra Kai','Xbox One',9999,false]
 ]) {
   Object.assign(ctx,{game,platform,price});
   const decision=run(`floorHistoryDecision({...card,product:{...card.product,'product-name':game,'console-name':platform}},
     answer.b,{...answer.r,price},[],false)`);
   assert.equal(decision.review,expected,game);
   ctx.savedDecision={...decision,at:new Date().toISOString()};
   assert.equal(run("floorHistoryHtml([savedDecision]).includes('Needs review')"),expected,game);
 }
 assert.equal(row.staff,'Chris');assert.equal(row.sale.item,'123456789011');
 assert.equal(row.higher.length,1);assert.match(row.higher[0].why,/platform/i);
 assert.ok(!JSON.stringify(row).includes('tracking'));
 assert.equal(run('floorResult(card).r.price'),row.price);
 run(`recordFloorDecision({...card},answer.b,answer.r,[],false);
 card.product['cib-price']=1500;
 card.directEbay={timedOut:true};card.amazon={found:false};
 recordFloorDecision(card,{basis:5988,from:'sale',sale:{title:'Example Game',price:5988,verification:{state:'sold',photoMatched:true}},
   aiReviewed:true,ebayReview:true},{price:6000,full:6000,beforeShelfRound:6000,premiumBasis:5988},
   [{price:7000,title:'<b>test</b>',odd:true,verification:{state:'ended'}}],true);`);
 assert.equal(calls.length,3);assert.notEqual(calls[1].options.body.id,row.id);
 const full=calls[2].options.body;
 run("recordFloorDecision(card,{...answer.b,from:'typed'},answer.r,[],false,true)");
 assert.equal(calls.length,4);
 assert.equal(calls[3].options.body.source,'Typed');
 assert.equal(full.timeout,true); assert.equal(full.review,true);
 assert.match(full.sale.why,/Photo matched/);assert.match(full.higher[0].why,/Ended/);
 ctx.full={...full,game:'<script>alert(1)</script>',staff:'<i>evil</i>',at:new Date().toISOString()};
 const html=run('floorHistoryHtml([full])');
 assert.ok(!/<script>|<i>|<b>/.test(html));assert.match(html,/Timed out/);
 assert.match(html,/\$60\.00/);
 let count=0;
 ctx.retry=async (route,{body})=>{assert.equal(body.id,full.id); if(++count===1)throw Error('offline');return {saved:true};};
 await run('saveFloorDecision(full,retry)'); assert.equal(count,2);assert.equal(el.hidden,true);
 await run('saveFloorDecision(full,async()=>{throw Error("offline")})');assert.equal(el.hidden,false);
 // The sale, title status and rejected alternatives should describe the grade that set the price.
 for(const [name,platform] of [['Blood Omen Legacy of Kain','Playstation'],['Tekken 4','Playstation 2']]){
   for(const [target,label] of [[{serviceError:true,paused:true},'Item checks paused'],
     [{serviceError:true},'Item check eBay error'],[{unavailable:true},'Item helper unavailable']]){
     ctx.itemCase={product:{'product-name':name,'console-name':platform},targetedEbay:target,
       directEbay:{result:{state:'ready',partial:true,issues:[{code:'service-error',page:1,paused:true}]}}};
     const log=run("floorHistoryDecision({...card,...itemCase},{from:'pricecharting',basis:1500},answer.r,[],true)");
     assert.ok(log.research.includes(label),name+' '+log.research);
     assert.match(log.research,/Search paused/);
     assert.equal(log.research.includes('eBay error'),!!target.serviceError&&!target.paused);
   }
 }
 const held=run(`const minimum={...card,condition:'new',directEbay:null,product:{...card.product,'new-price':1500,'cib-price':1499},
   sales:{new:[{title:'Example Game PS3 Brand New Sealed',price:1599,date:new Date().toISOString().slice(0,10)}]},
   aiReviews:{[floorAiScope(card,true)]:{checked:new Set(['cib'])}}};
   const heldResult=floorResult(minimum);
   floorHistoryDecision(minimum,heldResult.b,heldResult.r,[],false)`);
 assert.match(held.source,/CIB/);assert.equal(held.price,2000);assert.equal(held.basis,1975);
 assert.equal(held.sale.item,'123456789011');assert.equal(held.higher.length,1);
 assert.equal(held.ai,'Titles checked');assert.equal(held.quick,true);assert.equal(held.timeout,false);
 assert.match(held.research,/CIB minimum/);
 assert.equal(run("floorHistoryDecision({...minimum,directEbay:{timedOut:true}},heldResult.b,heldResult.r,[],false).timeout"),true);
 assert.equal(run(`const updated={price:1,cibReference:{price:20},recheck:{price:2000,condition:'new',cibReference:{price:2000}}};
   useRecheck(updated);updated.cibReference.price`),2000);
 assert.equal(run("updated.recheck={price:1500,condition:'cib'};useRecheck(updated);updated.cibReference"),undefined);
 console.log('PASS final prices, scan deduplication, higher exclusions, private fields, escaping, retry and failure isolation');
})().catch(e=>{console.error(e);process.exitCode=1;});

'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const elements=new Map(),stored=new Map();
const el=k=>{if(!elements.has(k))elements.set(k,{value:'',innerHTML:'',textContent:'',open:false,hidden:false,
  addEventListener(){},focus(){},classList:{toggle(){}}});return elements.get(k);};
const ctx=vm.createContext({console,Date,URL,setTimeout,clearTimeout,crypto:require('node:crypto').webcrypto,
  localStorage:{getItem:k=>stored.get(k)||null,setItem:(k,v)=>stored.set(k,v)},
  document:{querySelector:el,querySelectorAll:()=>[],addEventListener(){}},window:{addEventListener(){}}});
const run=s=>vm.runInContext(s,ctx);
run(fs.readFileSync('trade-in/dead-games.js','utf8'));
run(fs.readFileSync('trade-in/app.js','utf8').replace(/\binit\(\);\s*$/,''));
run(`tokenSet=true;var calls=0,resolveLookup,rejectLookup,notices=[];
  toast=m=>notices.push(m);commit=()=>{saveTrade();for(const l of trade.lines)loadTradeManualPrices(l);};
  PC.byId=()=>{calls++;return new Promise((resolve,reject)=>{resolveLookup=resolve;rejectLookup=reject;});};
  var fresh=()=>({id:'line',pcId:'123',source:'pc',category:'game',name:'Example Adventure',platform:'Playstation 2',
    condition:'manual',qty:1,prices:{'manual-only-price':1000,'loose-price':2000,'cib-price':4000,'retail-cib-buy':2400,'box-only-price':800},deductions:[]});
  var line=fresh();trade.lines=[line];`);
// Instrument offers are calculated from the normal, already-rounded trade line.
const instrument = { source:'pc', category:'accessory', name:'Rock Band Drum Kit', platform:'Xbox 360',
  condition:'loose', qty:2, prices:{'retail-loose-buy':3600,'retail-cib-buy':6000,'retail-new-buy':7200,'cib-price':12000} };
const offer = overrides => {
  ctx.testItem = {...instrument,...overrides};
  const {base,cash,credit}=run('priceLine(testItem)');
  return [base,cash,credit];
};
for (const name of ['Rock Band Drum Kit','Rock Band 4 Fender Stratocaster with Dongle','Rock Band 3 Wireless Keyboard',
  'Guitar Hero Live Guitar [No Dongle]','Guitar Hero Microphone','Guitar Hero II X-Plorer','The Beatles: Rock Band Bass',
  'Guitar Hero III [Guitar Only]','PDP Riffmaster Wireless Guitar Controller','Rock Band Pro Cymbals']) {
  assert.deepEqual(offer({name}),[3600,1000,1200],name);
}
for (const name of ['Rock Band','Guitar Hero III','Guitar Hero Live [Game Only]','Guitar Hero Live [No Guitar]','Rock Band Metal Track Pack',
  'Guitar Hero Guitar USB Receiver','Rock Band Drum Pedal','Guitar Hero Les Paul Faceplate','Rock Band Guitar Strap',
  'DJ Hero Turntable','Rocksmith Guitar Cable','Nintendo DS Lite [Guitar Hero Limited Edition Pack]']) {
  assert.deepEqual(offer({name}),[3600,3000,3600],name);
}
for (const name of ['Guitar Hero World Tour [Band Kit]','Rock Band 4 [Guitar Bundle]','Rock Band [Special Edition]']) {
  assert.deepEqual(offer({name,category:'game',condition:'cib'}),[6000,1400,2100],name);
  assert.deepEqual(offer({name,category:'game',condition:'manual',prices:{'manual-only-price':1000,'cib-price':12000}}),[1000,300,450]);
}
assert.deepEqual(offer({condition:'new'}),[7200,2000,2400]);
assert.deepEqual(offer({prices:{}}),[null,null,null]);
assert.deepEqual(offer({cashOverride:1900}),[3600,1900,2280]);
assert.deepEqual(offer({creditBonus:50}),[3600,1000,1500]);
const hw={source:'hw',condition:'unit',name:'Guitar Hero Guitar Controller',hwPrices:{unit:3000,parts:500}};
assert.deepEqual(offer(hw),[3000,1000,1200]);
assert.match(run('guideCondBtns({...testItem,...testItem.hwPrices})'),/Working <b>\$10\.00/);
assert.deepEqual(offer({...hw,condition:'parts'}),[500,166,166],'existing round-down policy');
assert.deepEqual(offer({...hw,name:'Wireless Controller',matchedFrom:'Guitar Hero Les Paul'}),[3000,1000,1200]);
assert.deepEqual(offer({...hw,condition:'thirdparty'}),[600,200,240]);
assert.deepEqual(offer({...hw,condition:'cib'}),[6000,1666,2000]);
run("var testSettings={...settings,deductions:[{id:'damage',amount:600}]};");
assert.equal(run("priceLine({...testItem,condition:'unit',deductions:['damage']},testSettings).cash"),800);
offer({});
run('trade.lines=[testItem]');
assert.equal(run('tradeTotals().cash'),2000);
assert.equal(run('tradeTotals().credit'),2400);
assert.equal(run('tradeItems()[0].cash'),1000);
assert.equal(run('tradeItems()[0].credit'),1200);
assert.equal(run('JSON.stringify(trade.lines[0])'),JSON.stringify(instrument));
run('trade.lines=[line]');
assert.equal(run('priceLine(line).cash'),300);
assert.equal(run('priceLine(line).credit'),450);
assert.equal(run('tradePcValue(line)'),1000);
assert.equal(run('tradeItems()[0].condition'),'Manual only');
assert.equal(run('basisPrice({"manual-only-price":1000},MANUAL_ONLY)'),1000);
assert.match(run('conditionSelect(line)'),/value="manual" selected/);
assert.equal(run('tradeGameConditions("accessory").some(x=>x[0]===MANUAL_ONLY)'),false);
assert.equal(run('Object.hasOwn(GAME_CONDITIONS,MANUAL_ONLY)'),false,'Shelf conditions remain unchanged');
for(const name of ['Madden NFL 16','Guitar Hero','Super Mario Bros.']) {
  ctx.name=name;
  assert.equal(run('priceLine({...line,name,guideFlag:"shitbox",deductions:["scratch"]}).cash'),300,'CIB above $20 retains the ordinary manual rate');
}
assert.equal(run('priceLine({...line,category:"pokemon"}).credit'),450);
assert.equal(run('priceLine({...line,cashOverride:500}).credit'),750);
assert.equal(run('priceLine({...line,prices:{}}).cash'),null);
assert.equal(run('priceLine({...line,prices:{"manual-only-price":0}}).cash'),null);
run('commit()');assert.equal(JSON.parse(stored.get('p2w-trade')).lines[0].condition,'manual');
run('line.condition=CASE_ONLY');
assert.equal(run('priceLine(line).cash'),25,'Ordinary plastic case remains 25 cents');
for(const platform of ['NES','Super Nintendo','Nintendo 64','GameBoy','GameBoy Color','GameBoy Advance','PAL GameBoy Advance','Game Gear','Atari 2600']) {
  ctx.platform=platform;
  assert.equal(run('priceLine({...line,platform,firstParty:"no"}).cash'),336,'Cardboard uses box share of game basis');
  assert.equal(run('priceLine({...line,platform}).credit'),504);
  assert.equal(run('priceLine({...line,platform,prices:{}}).cash'),null,'Cardboard cannot fall back to 25 cents');
}
for(const platform of ['Playstation','Playstation 2','Sega Genesis','Gamecube','Nintendo DS','Wii']) {
  ctx.platform=platform;assert.equal(run('priceLine({...line,platform}).cash'),25,'Plastic is determined by packaging, not age');
}
assert.equal(run('priceLine({...line,platform:"Sega Genesis",packaging:"cardboard"}).cash'),336,'Cardboard exceptions can be marked');
assert.equal(run('priceLine({...line,platform:"NES",packaging:"plastic"}).cash'),25);
assert.equal(run('priceLine({...line,name:"Super Mario Bros."}).cash'),336,'Existing first-party case valuation remains');
run(`var suspect={...line,name:'Xenoblade Chronicles X',platform:'Wii U',
  prices:{'loose-price':955,'cib-price':958,'box-only-price':958,'retail-cib-buy':380}};`);
for(const box of [958,1200]) {
  ctx.box=box;
  run('suspect.prices[BOX_KEY]=box');
  assert.equal(run('autoBase(suspect,settings.rules.game)'),null);
  assert.equal(run('priceLine(suspect).cash'),null,'Suspicious component cannot pay the full-game offer');
  assert.equal(run('priceLine(suspect).credit'),null);
  assert.equal(run('priceLine(suspect).flat'),false,'Do not silently replace the exception with 25 cents');
  assert.match(run('priceLine(suspect).guide.note'),/Review box value.*CIB \$9.58 − Loose \$9.55 = \$0.03.*reviewed Cash offer/);
  assert.equal(run('priceLine({...suspect,platform:"NES",firstParty:"no"}).cash'),null,'Cardboard uses review, never flat fallback');
  assert.equal(run('priceLine({...suspect,category:"pokemon"}).cash'),null,'Market-based category cannot bypass guard');
}
assert.equal(run('priceLine({...suspect,cashOverride:100}).cash'),100);
assert.equal(run('priceLine({...suspect,cashOverride:100}).credit'),150,'Reviewed cash keeps the normal credit multiplier');
assert.equal(run('priceLine({...suspect,override:100}).cash'),70,'Explicit value override remains available');
assert.match(run('priceLine({...suspect,override:100}).guide.note'),/typed value.*Review box value/);
assert.equal(run('priceLine({...suspect,firstParty:"no"}).cash'),25,'Ordinary plastic cases retain flat pricing');
assert.equal(run('priceLine({...suspect,condition:"manual",prices:{...suspect.prices,"manual-only-price":1000}}).cash'),300);
run('trade.lines=[suspect];saveTrade();');
ctx.savedDraft=stored.get('p2w-trade');run('trade.lines=JSON.parse(savedDraft).lines');
assert.equal(run('priceLine(trade.lines[0]).cash'),null,'Restored drafts re-evaluate suspicious values');
run('openComplete()');assert.match(run('notices.at(-1)'),/still need a price/);
run('trade.lines=[line]');
for (const [loose,cib,box,review] of [
  [955,958,900,true], // Much too high versus the gap, even below CIB.
  [1000,5000,500,true], // Much too low versus the gap also needs review.
  [100,1000,1000,false], // Box at CIB is not by itself suspicious.
  [100,1000,1100,false], // Nor is a slightly higher independent box estimate.
  [1000,1100,599,false], [1000,1100,600,true], // Dollar-gap boundary.
  [1000,1500,1500,false], [1000,1500,1501,true], // Ratio boundary.
  [1000,1000,499,false], [1000,1000,500,true], // Near-zero gaps need a dollar buffer.
  [1500,1000,600,true], // Negative market difference is treated as zero.
  [0,958,958,false], [null,958,958,false], [955,0,958,false],
]) {
  ctx.comparison={loose,cib,box};
  assert.equal(run('!!caseValueReview({...suspect,prices:{"loose-price":comparison.loose,"cib-price":comparison.cib,"box-only-price":comparison.box}})'),review,JSON.stringify(ctx.comparison));
}
assert.equal(run('priceLine({...suspect,prices:{}}).cash'),25,'Existing missing-data plastic fallback stays intact');
assert.equal(run('isPlain({...line,packaging:"cardboard"})'),false,'Marked packaging cannot merge into an unmarked line');
assert.match(run('adjustHtml(line)'),/packaging:cardboard/);
run(`var changePackaging=v=>onLineChange({target:{value:'packaging:'+v,dataset:{field:'adjust'},closest:()=>({dataset:{id:line.id}})}});
  changePackaging('cardboard');`);
assert.equal(run('priceLine(line).cash'),336);
assert.equal(JSON.parse(stored.get('p2w-trade')).lines[0].packaging,'cardboard');
run(`onLineClick({target:{closest:()=>({dataset:{action:'unpackaging'},closest:()=>({dataset:{id:line.id}})})}});`);
assert.equal(run('line.packaging'),undefined);
run(`var noDisc={...fresh(),condition:CASE_MANUAL,name:'Super Mario Bros.',
  prices:{'loose-price':3400,'cib-price':4000,'retail-cib-buy':2400,'box-only-price':400,'manual-only-price':9999}};`);
assert.equal(run('priceLine(noDisc).cash'),252,'Case and manual use the CIB-minus-Loose share of the game buying basis');
assert.equal(run('priceLine(noDisc).credit'),378);
assert.equal(run('priceLine({...noDisc,condition:CASE_ONLY}).cash'),168,'Case-only payout remains unchanged');
assert.equal(run('tradePcValue(noDisc)'),600,'Market reference is the packaging gap, not manual plus box');
assert.equal(run('priceLine({...noDisc,name:"Example",firstParty:"no"}).cash'),252,'Ordinary plastic case and manual also use the gap');
assert.equal(run('priceLine({...noDisc,platform:"NES",firstParty:"no"}).cash'),252,'Cardboard case and manual use the gap');
assert.equal(run('priceLine({...noDisc,category:"pokemon"}).cash'),300,'Market-based category keeps its own basis');
assert.equal(run('priceLine({...noDisc,cashOverride:500}).credit'),750);
assert.equal(run('priceLine({...noDisc,override:1000}).cash'),700);
assert.equal(run('priceLine({...noDisc,name:"Madden NFL 16",guideFlag:"shitbox",deductions:["scratch"]}).cash'),252,'Disc tiers and damage deductions never apply to packaging');
assert.match(run('conditionSelect(noDisc)'),/value="case-manual" selected/);
assert.equal(run('tradeGameConditions("accessory").some(x=>x[0]===CASE_MANUAL)'),false);
assert.equal(run('Object.hasOwn(GAME_CONDITIONS,CASE_MANUAL)'),false,'Shelf conditions remain unchanged');
// Title policies must run before the component branches, including restored
// drafts and games whose name also qualifies for first-party case valuation.
run(`var cheap={...fresh(),name:'Wii Fit',platform:'Wii',
  prices:{'loose-price':400,'cib-price':1000,'new-price':1500,
    'retail-loose-buy':200,'retail-cib-buy':500,'retail-new-buy':800,
    'box-only-price':400,'manual-only-price':500}};
  var components=[CASE_ONLY,MANUAL_ONLY,CASE_MANUAL];`);
for(const name of ['Wii Fit','Wii Fit Plus','Madden NFL 16','Destiny','Kinect Adventures']) {
  ctx.gameName=name;
  for(const condition of ['loose','cib','new','case','manual','case-manual']) {
    ctx.gameCondition=condition;
    const expected=condition==='loose'?10:25;
    assert.equal(run('priceLine({...cheap,name:gameName,condition:gameCondition}).cash'),expected,`${name}: ${condition} cash`);
    assert.equal(run('priceLine({...cheap,name:gameName,condition:gameCondition}).credit'),expected,`${name}: ${condition} credit`);
  }
  assert.equal(run('priceLine({...cheap,name:gameName,condition:"cib",manualMissing:true}).cash'),25);
}
for(const condition of ['case','manual','case-manual']) {
  ctx.gameCondition=condition;
  assert.equal(run('priceLine({...cheap,condition:gameCondition,deductions:["scratch-heavy"]}).cash'),25,'No disc means no resurfacing charge');
  assert.equal(run('priceLine({...cheap,condition:gameCondition,packaging:"cardboard"}).cash'),25,'Title policy also applies to cardboard');
  assert.equal(run('priceLine({...cheap,condition:gameCondition,prices:{...cheap.prices,"cib-price":2000}}).cash'),25,'CIB exactly $20 keeps the title rule');
  assert.notEqual(run('priceLine({...cheap,condition:gameCondition,prices:{...cheap.prices,"cib-price":2001}}).cash'),25,'CIB over $20 preserves the existing exception');
  assert.equal(run('priceLine({...cheap,condition:gameCondition,cashOverride:100}).cash'),100,'Explicit staff cash still wins');
  assert.equal(run('priceLine({...cheap,condition:gameCondition,override:100}).flat'),false,'Typed values bypass automatic title rules');
  assert.equal(run('priceLine({...cheap,condition:gameCondition,creditBonus:50}).credit'),37,'Custom credit remains last with existing round-down settings');
  assert.equal(run('priceLine({...cheap,condition:gameCondition,guideFlag:"normal"}).flat'),false,'Normal-game staff exception is preserved');
  assert.equal(run('priceLine({...cheap,condition:gameCondition},{...settings,guide:{...settings.guide,enabled:false}}).flat'),false);
  assert.equal(run('priceLine({...cheap,name:"Wii Sports",condition:gameCondition}).flat'),false,'Sports exception remains intact');
  assert.equal(run('priceLine({...cheap,name:"Example Adventure",condition:gameCondition,guideFlag:"shitbox"}).cash'),25,'Staff low-value flag applies to components');
}
for(const condition of ['loose','cib','new','case','manual','case-manual']) {
  ctx.gameCondition=condition;
  assert.equal(run('priceLine({...cheap,condition:gameCondition},{...settings,guide:{...settings.guide,deadGames:["Wii Fit"]}}).dontBuy'),true,'Manager title restriction applies in every condition');
  assert.equal(run('priceLine({...cheap,condition:gameCondition,platform:"PC Games"}).dontBuy'),true);
  assert.equal(run('priceLine({...cheap,condition:gameCondition,name:"The Crew",platform:"Playstation 4"}).dontBuy'),true,'Curated platform-specific restriction applies to components');
  assert.equal(run('priceLine({...cheap,condition:gameCondition,name:"The Crew 2",platform:"Playstation 4"}).dontBuy'),false,'Sequel is not restricted');
}
run('trade.lines=[{...cheap,condition:CASE_ONLY}];saveTrade();');
ctx.cheapDraft=stored.get('p2w-trade');
assert.equal(run('priceLine(JSON.parse(cheapDraft).lines[0]).cash'),25,'Old/current drafts use the shared title rule');
run(`var rhythm={...fresh(),name:'Guitar Hero Live',platform:'Wii U',firstParty:'yes',
  prices:{'loose-price':2000,'cib-price':10000,'retail-loose-buy':100,'retail-cib-buy':6000,
    'box-only-price':6000,'manual-only-price':5000}};`);
for(const condition of ['case','manual','case-manual']) {
  ctx.gameCondition=condition;
  assert.equal(run('priceLine({...rhythm,condition:gameCondition}).cash'),140,'Components cannot bypass the rhythm CIB cap');
  assert.equal(run('priceLine({...rhythm,condition:gameCondition}).credit'),210);
  assert.equal(run('priceLine({...rhythm,condition:gameCondition,deductions:["scratch-heavy"]}).cash'),140,'Stored disc damage cannot lower the component cap');
}
assert.equal(run('priceLine({...rhythm,condition:MANUAL_ONLY,override:1000}).cash'),300,'Typed value still bypasses the rhythm component cap');
assert.equal(run('priceLine({...cheap,condition:"loose",deductions:["scratch-heavy"]}).cash'),2,'Existing disc-only resurfacing tier remains');
for(const prices of [{}, {'cib-price':4000}, {'loose-price':4000,'cib-price':4000}, {'loose-price':5000,'cib-price':4000}]) {
  ctx.noDiscPrices=prices;
  assert.equal(run('priceLine({...noDisc,prices:noDiscPrices}).cash'),null,'Missing or nonpositive gaps require review');
}
assert.equal(run('priceLine({...noDisc,prices:{...noDisc.prices,"box-only-price":1000}}).cash'),null,'Do not offer less than case-only');
assert.equal(run('priceLine({...suspect,condition:CASE_MANUAL}).cash'),null,'Case-value disparity guard also protects case plus manual');
run('trade.lines=[noDisc];saveTrade()');
assert.equal(JSON.parse(stored.get('p2w-trade')).lines[0].condition,'case-manual');
assert.equal(run('tradeItems()[0].condition'),'Case + manual, no disc');
run('trade.lines=[line]');
(async()=>{
  run('line={...cheap,condition:MANUAL_ONLY,prices:{"manual-only-price":500}};trade.lines=[line];var manualPolicyLoad=loadTradeManualPrices(line);');
  assert.equal(run('tradeManualPending()'),true,'Manual lookup also loads CIB for the title-policy exception');
  run('resolveLookup({id:"123","manual-only-price":500,"cib-price":2500});');await run('manualPolicyLoad');
  assert.equal(run('priceLine(line).cash'),150,'Loaded CIB above $20 restores the normal manual offer');
  run('line={...fresh(),condition:CASE_ONLY,name:"Xenoblade Chronicles X",prices:{"box-only-price":958,"cib-price":958,"retail-cib-buy":380}};trade.lines=[line];var gapLoad=loadBoxPrice(line);');
  assert.equal(run('tradeManualPending()'),true,'Fetch missing Loose value before completing a case offer');
  run('resolveLookup({id:"123","loose-price":955,"cib-price":958,"box-only-price":958,"retail-cib-buy":380});');await run('gapLoad');
  assert.equal(run('priceLine(line).cash'),null,'Loaded Loose price reveals the disparity');
  for(const condition of ['manual','case','case-manual']) {
    ctx.testCondition=condition;
    run(`line={...fresh(),condition:testCondition,platform:'NES',prices:{}};trade.lines=[line];var first=loadTradeManualPrices(line);`);
    const before=run('calls');
    assert.equal(run('loadTradeManualPrices(line)===first'),true);
    assert.equal(run('tradeManualPending()'),true);
    run('openComplete()');assert.match(run('notices.at(-1)'),/Wait for the box\/manual/);
    run('resolveLookup({id:"123","manual-only-price":1000,"box-only-price":800,"loose-price":2000,"cib-price":4000,"retail-cib-buy":2400})');await run('first');
    assert.equal(run('calls'),before,'Loading cannot loop on render');
    assert.equal(run('priceLine(line).cash'),condition==='manual'?300:condition==='case'?336:840);
    assert.equal(run('tradeManualPending()'),false);
  }
  run('line={...fresh(),condition:CASE_ONLY,platform:"NES",prices:{}};trade.lines=[line];first=loadBoxPrice(line);rejectLookup(Error("offline"));');
  await run('first');const failedCalls=run('calls');run('commit()');assert.equal(run('calls'),failedCalls);
  assert.equal(run('tradeManualLoads.get(line).error'),true);
  assert.equal(run('priceLine(line).cash'),null);
  run('tradeManualLoads.delete(line);first=loadBoxPrice(line);resolveLookup({id:"123"});');await run('first');
  assert.equal(run('priceLine(line).cash'),null,'Full lookup without box value still requires an offer');
  const emptyCalls=run('calls');run('commit()');assert.equal(run('calls'),emptyCalls);
  run('line={...fresh(),prices:{}};trade.lines=[line];first=loadTradeManualPrices(line);trade.lines=[];resolveLookup({id:"123","manual-only-price":1000});');
  await run('first');assert.equal(run('line.prices[MANUAL_KEY]'),undefined,'Removed manual ignores stale response');
  run('line={...fresh(),prices:{}};trade.lines=[line];first=loadTradeManualPrices(line);resolveLookup({id:"999","manual-only-price":1000});');
  await run('first');assert.equal(run('priceLine(line).cash'),null,'Wrong product never supplies a manual price');
  console.log('Instrument offers, manual-only payouts, cardboard/plastic rules, packaging overrides, persistence and component loading checks passed.');
})().catch(e=>{console.error(e);process.exitCode=1;});

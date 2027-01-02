'use strict';
const fs = require('node:fs'), vm = require('node:vm'), assert = require('node:assert/strict');
const ctx = vm.createContext({console,Date,URL,URLSearchParams,AbortController,AbortSignal,setTimeout,clearTimeout,
  localStorage:{getItem:()=>null},document:{querySelector:()=>null,addEventListener(){}}});
vm.runInContext(fs.readFileSync('trade-in/app.js','utf8').replace(/\binit\(\);\s*$/, ''),ctx);
const run = s => vm.runInContext(s,ctx);
const money = amount => ({amount,currency:'USD'});
const day = new Date().toISOString().slice(0,10);
const sale = (itemId,title,amount) => ({itemId,title,soldUnits:1,recordType:'single_unit_listing',lastSoldDate:day,
  soldPrice:money(amount),totalSales:money(amount),averageSoldPrice:money(amount),averageShipping:money('6.85')});
const game = name => ({product:{id:'1234','product-name':name,'console-name':'Playstation 2','cib-price':3000},
  condition:'cib',sales:{cib:[]},amazon:{found:false},quickPricingEnabled:true});
(async()=>{
  {
    const render=run('floorDirectSearchHtml');
    const summary=(cached,pages)=>render({directEbay:{result:{compHistory:true,sales:[],scanned:62,grouped:0,cached,pages}}});
    assert.match(summary(1,2),/1 of 2 pages cached/);
    assert.match(summary(1,3),/1 of 3 pages cached/);
    assert.doesNotMatch(summary(1,3),/Cached search/);
    assert.match(summary(2,2),/Cached search/);
    assert.doesNotMatch(summary(0,2),/cached/i);
  }
  {
    const title='Sonic & Knuckles (Sega Genesis, 1994) Tested';
    const product={'product-name':'Sonic & Knuckles','console-name':'Sega Genesis','loose-price':3110,id:'1234'};
    const ranked={title,itemId:'123456789100',soldPrice:'83.99',endedAt:day,shippingPrice:'7.21',shippingCurrency:'USD',
      shippingType:'paid',itemLocation:'United States',condition:'Pre-Owned',sellerUsername:'fixture'};
    const regular=[1,2,3].map(i=>({...ranked,title:title+' Cartridge Only',itemId:String(+ranked.itemId+i),soldPrice:String(60-i)}));
    ctx.cartGame=product;
    async function lookup(changes={}) {
      let reads=0;
      ctx.cartStub=async(route,{body})=>{
        assert.equal(body.sort,'ranked');
        reads++;
        return {cached:true,data:{items:[{...ranked,...changes},...regular]}};
      };
      const result=await run("compSearch(cartGame,'loose',()=>false,null,cartStub)");
      assert.equal(reads,1);
      assert.equal(result.sales.length,3);
      return result;
    }
    for(const change of [{title:title+' With Box'},{title:title+' Manual'},{condition:'New (Other)'},{bestOfferAccepted:true},
      {soldPrice:'145.00'},{soldPrice:'25.00'},{shippingPrice:null},{sellerUsername:''},{itemLocation:'Japan'}])
      assert.ok(!(await lookup(change)).looseInspection,JSON.stringify(change));
    const result=await lookup();
    assert.equal(result.looseInspection.id,ranked.itemId);
    const c=ctx.cartScan={product,condition:'loose',sales:{loose:[]},quickPricingEnabled:true,researchRequested:true,
      directEbay:{condition:'loose',compHistory:true,result},ebayChecks:{results:{}},amazon:{found:false}};
    const prior=run('[api,floorAiSet,compEnabled]');
    run('floorAiSet=true;compEnabled=true');
    const probe=ctx.cartProbe=run('floorLoosePhotoCandidate(cartScan).sale');
    assert.ok(probe.inspectCartridge && probe.compInspection);
    assert.equal(run('floorAutoSale(floorSales(cartScan)).sale.price'),6621);
    let paid=0;
    ctx.api=async()=>{paid++;throw Error('no paid probe')};
    await run('compAfterHelper(cartScan,cartScan,cartProbe,{state:"unknown"},()=>false,null,true)');
    assert.equal(paid,0);
    c.compUsage={offline:true};
    assert.equal(run('floorLoosePhotoCandidate(cartScan)'),null);
    delete c.compUsage;
    const original={...probe,state:'sold',price:probe.itemPrice,source:'browser-helper',statusText:'Sold',
      photos:['https://i.ebayimg.com/images/g/example/s-l1600.jpg']};
    ctx.cartOriginal=original;
    const authState=run('[auth.enabled,auth.role,floorItemCacheAvailable]');
    run("auth.enabled=true;auth.role='staff';floorItemCacheAvailable=true");
    for(const hit of [false,true]){
      const calls=[],now=Math.floor(Date.now()/1000);
      ctx.api=async route=>{
        calls.push(route);
        if(route==='ebay/item-cache' && hit) return {item:{...original,checkedAt:now},now};
        if(route==='floor/ai-sale') return {photo:'consistent',photosRead:true,looseCartridge:true,observation:'fixture'};
        return {};
      };
      ctx.offlineScan={...c,ebayChecks:{results:Object.fromEntries(result.sales.map(s=>[s.id,{state:'unknown',skipped:true}]))}};
      await run('runFloorTargetedEbay(offlineScan,()=>{},()=>false,null)');
      const attempts=calls.length;
      await run('runFloorTargetedEbay(offlineScan,()=>{},()=>false,null)');
      assert.equal(calls.length,attempts,'no repeat on rerender');
      assert.ok(calls.includes('ebay/item-cache') && !calls.includes('floor/compsniper'));
      assert.equal(ctx.offlineScan.ebayChecks.results[probe.id].state,hit?'sold':'unknown');
    }
    ctx.cartAuth=authState;
    run('[auth.enabled,auth.role,floorItemCacheAvailable]=cartAuth');
    for(const looseCartridge of [false,true]){
      ctx.api=async()=>({photo:'consistent',photosRead:true,looseCartridge,observation:'fixture'});
      c.ebayChecks.results[probe.id]=await run('reviewFloorEbaySale(cartScan,cartScan,cartProbe,cartOriginal)');
      assert.equal(run('floorSales(cartScan).find(s=>s.id===cartProbe.id).odd'),!looseCartridge);
    }
    const saved={id:probe.id,title:probe.title,date:probe.date,price:probe.itemPrice,shipping:probe.shipping,
      conditionText:probe.conditionText,originalGrade:probe.conditionText,game:product['product-name'],platform:product['console-name'],
      seller:probe.compSeller,source:'browser-helper',sellerCountry:'United States',state:'sold',verified:true,looseCartridge:true,photoMatched:true};
    const replay=ctx.cartReplay={...c,ebayChecks:{results:{}},saleBook:{product:product.id,grade:'loose',rows:[saved]}};
    const reused=()=>run('floorSales(cartReplay).find(s=>s.id===cartProbe.id)');
    assert.equal(reused().savedProof.state,'sold');
    assert.equal(reused().odd,false);
    for(const change of [{shipping:saved.shipping+1},{price:saved.price+1},{date:'2020-01-01'},
        {conditionText:'Good',originalGrade:'Good'},{seller:'different'},{title:saved.title+' extra'}]){
      replay.directEbay={...c.directEbay,result:{...result,looseInspection:{...result.looseInspection,...change,
        compSeller:change.seller||probe.compSeller}}};
      assert.equal(reused(),undefined,'inspection conflict '+JSON.stringify(change));
    }
    ctx.cartPrior=prior;
    run('[api,floorAiSet,compEnabled]=cartPrior');
  }
  for (const [name,platform,title] of [
    ['Tekken 3 [Greatest Hits]','Playstation','Tekken 3 PS1 Greatest Hits Sealed Sony PlayStation 1 New'],
    ['Kingdom Hearts','Playstation 2','Kingdom Hearts PS2 New Factory Sealed']
  ]) {
    ctx.packGame={'product-name':name,'console-name':platform};
    const candidate=(suffix)=>{
      ctx.packRow={id:'123456789012',title:title+suffix,isoDate:day,count:1,price:6600};
      return run("compCandidate(packRow,packGame,'new')");
    };
    assert.equal(candidate(' w/ Hang Tab'),true);
    assert.equal(candidate(' w/ Hang Tab + Tekken 2'),false);
    assert.equal(candidate(' w/ Hang Tab + controller'),false);
    if (name.includes('Greatest Hits')) {
      ctx.packGame['product-name']='Tekken 3';
      assert.equal(candidate(' w/ Hang Tab'),false);
    }
  }
  // The ranked calendar can lag Sold History by a day. A matching day-90
  // transaction can recover evidence without admitting day-91 search rows.
  run("var actualWindow=floorSaleAgeWindow;floorSaleAgeWindow=()=>actualWindow(Date.parse('2027-02-07T00:00:00Z'))");
  assert.equal(run('floorSaleAgeWindow().cutoff'),'2026-11-09');
  assert.equal(run("actualWindow(Date.parse('2027-02-06T23:59:59Z')).cutoff"),'2026-11-08');
  for(const [name,platform,title,grade] of [
    ['Diddy Kong Racing DS','Nintendo DS','Diddy Kong Racing DS (Nintendo DS, 2007) Cartridge Only Tested','loose'],
    ['Tekken 4','Playstation 2','Tekken 4 PS2 Complete CIB','cib']
  ]) {
    ctx.edgeProduct={'product-name':name,'console-name':platform};
    const ranked={itemId:'137909120972',title,endedAt:'2026-11-08',condition:'Pre-Owned',soldPrice:'14.99',
      shippingType:'free',shippingPrice:'0',itemLocation:'United States',sellerUsername:'test'};
    const single={...sale(ranked.itemId,title,'14.99'),lastSoldDate:'2026-11-09',averageShipping:null};
    const lookup=async (changes={},history=[single],backup=[])=>{
      ctx.edgeRead=async(route,{body})=>({cached:true,data:body.sort==='ranked'?{items:[{...ranked,...changes}]}:
        {source:'ebay_sold_history',displayCurrency:'USD',results:body.backup?backup:history}});
      return run("compSearch(edgeProduct,'"+grade+"',()=>false,null,edgeRead)");
    };
    const originalCandidate=run('compCandidate');
    let candidateCalls=0;
    ctx.compCandidate=(...args)=>{candidateCalls++;return originalCandidate(...args)};
    try {
      assert.equal(await lookup({endedAt:single.lastSoldDate,condition:'Brand New'},[]),null);
      assert.equal(candidateCalls,0,'wrong ranked grade skips title matching');
      assert.ok(await lookup({endedAt:single.lastSoldDate,condition:''},[]),'missing grade remains eligible for original review');
      assert.ok(candidateCalls>0);
    } finally { ctx.compCandidate=originalCandidate; }
    const matched=await lookup();
    const other={...single,itemId:'123456789999'};
    for(const bad of [null,{...other,title:null},{...other,itemId:[other.itemId]},
      {...other,soldPrice:{amount:'14.99',currency:'CAD'}},{...other,totalSales:money('49.99')}]){
      const scan=await lookup({},[bad,single]);
      assert.equal(scan.partial,true);
      assert.equal(scan.sales.length,1);
      assert.equal(scan.sales[0].id,single.itemId);
    }
    assert.equal((await lookup({},[single,single])).partial,false);
    assert.equal((await lookup({},[{...other,title:null,lastSoldDate:'2026-03-01'},single])).partial,false);
    assert.equal(matched.sales[0].shipping,0);
    assert.equal(matched.sales[0].sellerCountry,'United States');
    assert.equal(matched.sales[0].date,'2026-11-09');
    assert.equal((await lookup({endedAt:'2026-11-07'})).sales[0].shipping,null);
    assert.equal((await lookup({title:title+' other'})).sales[0].shipping,null);
    assert.equal(await lookup({},[]),null);
    assert.equal(await lookup({bestOfferAccepted:true}),null);
    assert.equal(await lookup({endedAt:single.lastSoldDate,bestOfferAccepted:'true'}),null);
    assert.equal(await lookup({endedAt:single.lastSoldDate,soldPrice:['14.99']},[]),null);
    assert.equal(await lookup({endedAt:single.lastSoldDate,bestOfferAccepted:true,acceptedOfferPriceStatus:'found',
      acceptedOfferPriceCurrency:'USD',acceptedOfferPrice:['10.00']},[]),null);
    assert.equal((await lookup({shippingPrice:['0']})).sales[0].shipping,null);
    assert.equal((await lookup({shippingPrice:'5.99',shippingType:'paid',shippingCurrency:'CAD'})).sales[0].shipping,null);
    const followups=[];
    ctx.brokenPage=async(route,{body})=>{
      followups.push(body);
      return {cached:true,data:body.sort==='ranked'?{items:[null,{...ranked,endedAt:single.lastSoldDate}]}:
        {source:'ebay_sold_history',displayCurrency:'USD',results:[],hasNextPage:'false'}};
    };
    const recovered=await run("compSearch(edgeProduct,'"+grade+"',()=>false,null,brokenPage)");
    assert.equal(recovered.sales[0].id,ranked.itemId);
    assert.equal(recovered.partial,true);
    assert.equal(followups.length,2);
    assert.equal(await lookup({},[{...single,lastSoldDate:'2027-02-08'}]),null);
    const sparse=await lookup({},[],['2024-02-07','2024-02-06'].map((lastSoldDate,i)=>({...single,lastSoldDate,itemId:String(123456789100+i)})));
    assert.equal(sparse.backup,true);
    assert.deepEqual(Array.from(sparse.sales,s=>s.date),['2024-02-07']);
    // Metadata and struck asks still matter for independently returned
    // backup transactions. Older ranked results cannot enter on their own.
    for (const [lastSoldDate,endedAt] of [['2026-11-08','2026-11-08'],
      ['2026-11-08','2026-11-07'],['2025-01-01','2024-12-31'],['2024-02-07','2024-02-06']]) {
      const backup=[{...single,lastSoldDate}];
      assert.equal(await lookup({endedAt},[],[]),null);
      assert.equal(await lookup({endedAt,bestOfferAccepted:true},[],backup),null);
      assert.equal(await lookup({endedAt,itemLocation:'Australia'},[],backup),null);
      assert.equal(await lookup({endedAt,condition:'Brand New'},[],backup),null);
      const valid=await lookup({endedAt,bestOfferAccepted:true,soldPrice:'24.99'},[],backup);
      assert.equal(valid.backup,true);
      assert.equal(valid.sales[0].price,1499);
      assert.equal(valid.sales[0].shipping,0);
      assert.equal(valid.sales[0].sellerCountry,'United States');
      assert.equal((await lookup({endedAt,title:title+' other'},[],backup)).sales[0].shipping,null);
    }
    // Old repeats of a current listing must not consume one of three backup slots.
    const old=(i,condition)=>({...single,itemId:String(+single.itemId+i),lastSoldDate:'2026-05-05',condition});
    const paged=async(first,expectedPages)=>{
      const pages=[];
      ctx.edgeRead=async(route,{body})=>{
        if (body.backup) pages.push(body.page||1);
        return {cached:true,data:body.sort==='ranked'?{items:[{...ranked,endedAt:'2026-12-03'}]}:
          {source:'ebay_sold_history',displayCurrency:'USD',hasNextPage:!!body.backup&&!body.page,
            results:!body.backup?[]:body.page?[old(8),old(9,'Brand New')]:first}};
      };
      const scan=await run("compSearch(edgeProduct,'"+grade+"',()=>false,null,edgeRead)");
      assert.deepEqual(pages,expectedPages);
      assert.equal(scan.backup,true);
      return Array.from(scan.sales,s=>s.id);
    };
    assert.deepEqual(await paged([0,1,2,3].map(i=>old(i)),[1]),[0,1,2,3].map(i=>old(i).itemId));
    assert.deepEqual(await paged([1,2,3,4,5,6].map(i=>old(i,'Brand New')),[1,2]),[ranked.itemId,old(8).itemId]);
    assert.deepEqual(await paged([old(0),old(1),old(2)],[1,2]),[0,1,2,8].map(i=>old(i).itemId));
  }
  run('floorSaleAgeWindow=actualWindow');
  // Saved Switch results: a system title can lead us to useful history,
  // but is not itself a comparable game sale, even with a resolved offer.
  ctx.switchGame={'product-name':'Mario Kart 8 Deluxe','console-name':'Nintendo Switch'};
  const hardware='Nintendo switch with mario kart 8 deluxe and case';
  const unit={itemId:'860164015331',title:hardware,endedAt:day,condition:'Pre-Owned',
    soldPrice:'180.00',bestOfferAccepted:true,acceptedOfferPriceStatus:'found',acceptedOfferPriceCurrency:'USD',
    acceptedOfferPrice:'170.00',shippingPrice:'0',shippingType:'free',itemLocation:'United States',sellerUsername:'test'};
  const cases=Array.from({length:6},(_,i)=>sale(String(200000000000+i),'Mario Kart 8 Deluxe Nintendo Switch Game with Case','30.00'));
  const useful=sale('200000000009','Mario Kart 8 Deluxe Nintendo Switch 2017 Video Game w/ Original Case','46.00');
  for(const more of [true,false]){
    let reads=0;
    ctx.caseSearch=async(route,{body})=>{
      reads++;
      if(body.sort==='ranked')return {data:{items:[unit]}};
      return {data:{source:'ebay_sold_history',displayCurrency:'USD',hasNextPage:more,
        results:body.keyword===hardware?[useful,sale(unit.itemId,hardware,'170.00')]:cases}};
    };
    const r=await run("compSearch(switchGame,'cib',()=>false,null,caseSearch)");
    assert.equal(reads,more?3:2);
    assert.equal(r.sales[0].price,more?4600:3000);
    assert.ok(!r.sales.some(x=>x.id===unit.itemId));
  }
  for (const [name,tag] of [
    ['Metal Gear Solid 2 Sons of Liberty','Complete CIB GH - Tested'],
    ['Kingdom Hearts','GH + Reg Card Complete'],
    ['Kingdom Hearts','GH - Complete CIB'],
    ['Ratchet & Clank Going Commando','GH Disc Only Excellent']
  ]) {
    ctx.baseGame=game(name).product;
    ctx.reprint={...ctx.baseGame,'product-name':name+' [Greatest Hits]'};
    ctx.printTitle=name+' PS2 PlayStation 2 '+tag;
    assert.ok(run("floorSaleListingMismatch({title:printTitle,directEbay:true},baseGame,printTitle,true)"),tag);
    assert.equal(run("floorSaleListingMismatch({title:printTitle,directEbay:true},reprint)"),null,tag);
  }
  ctx.baseGame=game('Ratchet & Clank Going Commando').product;
  ctx.printTitle='Sony Ratchet & Clank: Going Commando PS2 NTSC-U/C T (2003) GH Manual';
  assert.match(run("floorSaleListingMismatch({title:printTitle,directEbay:true},baseGame)"),/manual/i);
  for (const name of ['Castlevania Symphony of the Night','Metal Gear Solid']) {
    ctx.baseGame={...game(name).product,'console-name':'Playstation'};
    ctx.printTitle=name+' PlayStation RARE Promo CD PS1 OST Soundtrack';
    assert.match(run("floorSaleListingMismatch({title:printTitle,directEbay:true},baseGame,printTitle,true)"),/audio/i);
    assert.equal(run("floorSaleListingMismatch({title:baseGame['product-name']+' PS1 Complete CIB',directEbay:true},baseGame)"),null);
  }
  for(const label of ['Lunar PS1 Collector Edition with Soundtrack CD','Game Disc + OST CD','Launch Edition Soundtrack CD','CIB with Bonus Soundtrack CD'])
    assert.equal(run("floorAudioOnly("+JSON.stringify(label)+")"),false,label);
  // Seller credits and condition notes can be part of a single game.
  // A separate title or accessory must still fail before verification.
  for(const [name,platform,grade,good,bad] of [
    ['State of Decay 2','Xbox One','cib',
      'State of Decay 2 - Console Exclusive (Microsoft Xbox One XB1, 2018) Complete CiB',
      'State of Decay 2 Ultimate Edition - Console Exclusive (Microsoft Xbox One XB1, 2018) Complete CiB'],
    ['State of Decay 2','Xbox One','new',
      'State of Decay 2 - Microsoft Xbox One Exclusive Game Brand New Sealed',
      'State of Decay 2: Ultimate Edition for Xbox One Console Exclusive XB1 New Sealed'],
    ['State of Decay 2','Xbox One','new',
      'XBOX One State of Decay 2 M Console Exclusive NEW Sealed 2018 Microsoft Canada',
      'Xbox One State of Decay 2 M Console Exclusive NEW Sealed + State of Decay'],
    ['Forza Horizon 3','Xbox One','new',
      'Xbox One Exclusive Forza Horizon 3 Factory Sealed',
      'Xbox One Exclusive Forza Horizon 3 + Forza Horizon 4 Factory Sealed'],
    ['Halo 5 Guardians','Xbox One','new',
      'Halo 5 Guardians Xbox One Console Exclusive - New Sealed',
      'Halo 5 Guardians Xbox One GameStop Exclusive Edition New Sealed'],
    ['Metal Gear Solid','Playstation','cib',
      'Konami Metal Gear Solid Sony PlayStation 1 PS1 Action M 1998 NTSC-US 2-Disc',
      'Konami Metal Gear Solid VR Missions Sony PlayStation 1 PS1 Action M 1999 NTSC-US'],
    ['Castlevania Symphony of the Night','Playstation','cib',
      'Konami Castlevania: Symphony of the Night PS1 T-Teen Action NTSC-U/C',
      'Konami Castlevania: Symphony of the Night PS1 T-Teen Action NTSC-U/C Manual Only'],
    ['Ratchet Deadlocked','Playstation 2','new',
      '2005 Ratchet Deadlocked Sony Playstation 2 PS2 Insomniac Games Black Label Factory Sealed',
      'Ratchet Deadlocked PS2 Insomniac Games Black Label Factory Sealed + Up Your Arsenal'],
    ['Spyro the Dragon','Playstation','cib',
      'Spyro the Dragon PS1 Insomniac Games Black Label Complete',
      'Spyro the Dragon PS1 Insomniac Games Collection Black Label Complete'],
    ['Kingdom Hearts','Playstation 2','cib',
      'CIB Squaresoft Kingdom Hearts PlayStation 2 PS2 2002 EXCELLENT DISC W/ REG CARD',
      'CIB Squaresoft Kingdom Hearts II PlayStation 2 PS2 2005'],
    ['Final Fantasy VII','Playstation','cib',
      'SquareSoft Final Fantasy VII PS1 CIB Complete',
      'Xenogears + SquareSoft Final Fantasy VII PS1 CIB Complete'],
    ['Tekken 3','Playstation','cib',
      'NM/M💿 Tekken 3 Complete w/ Reg Card EX Refurb + 1yr Warranty PlayStation 1 PS1',
      'NM/M💿 Tekken 3 Complete + Tekken 2 + 1yr Warranty PlayStation 1 PS1'],
    ['Tekken 4','Playstation 2','cib','Tekken 4 PS2 Complete + 1 Year Warranty',
      'Tekken 4 PS2 Complete + Controller + 1 Year Warranty'],
    ['Prince of Persia The Sands of Time','Playstation 2','new',
      'Prince of Persia: The Sands of Time PlayStation 2 PS2 Brand New + Factory Sealed',
      'Prince of Persia: The Sands of Time PlayStation 2 PS2 Brand New + Factory Sealed Warrior Within']
  ]) {
    ctx.testGame={'product-name':name,'console-name':platform};
    for(const title of [good,bad]) {
      ctx.testRow={title,count:1,id:'123456789123',isoDate:day,price:3000};
      assert.equal(run("compCandidate(testRow,testGame,'"+grade+"')"),title===good,title);
    }
  }
  for(const [name,system,tag] of [['Prince of Persia The Sands of Time','Playstation 2','PS2'],
    ['Tekken 3','Playstation','PS1'],['Fallout 4','Xbox One','Xbox One']]) {
    ctx.sealGame={'product-name':name,'console-name':system};
    const base=name+' ('+tag+') Brand New Sealed!';
    ctx.sealRow={title:base+' Not Wrapped.',count:1,id:'123456789123',isoDate:day,price:5000,shipping:634};
    assert.equal(run("compCandidate(sealRow,sealGame,'new')"),false,name);
    assert.equal(run("compCandidate(sealRow,sealGame,'cib')"),false,name);
    for (const note of ['Cellophane replaced','Not original shrink wrap','Replacement wrap','New Seal Applied']) {
      ctx.sealRow.title=base+' '+note;
      assert.equal(run("compCandidate(sealRow,sealGame,'new')"),false,name+' '+note);
      assert.notEqual(run("floorEbayResult({...sealRow,url:'https://www.ebay.com/itm/'+sealRow.id},sealGame,{...sealRow,state:'sold',conditionText:'Brand New'},'new').state"),'sold');
    }
    ctx.sealRow.title=base;
    assert.equal(run("compCandidate(sealRow,sealGame,'new')"),true,name);
  }
  // The bare NEW suffix on this history export is not proof of a seal.
  ctx.deadlocked=game('Ratchet Deadlocked').product;
  ctx.studio={title:'2005 Ratchet Deadlocked Sony Playstation 2 PS2 Insomniac Games Black Label NEW',
    count:1,id:'123456789123',isoDate:day,price:5999,shipping:601};
  assert.equal(run("compCandidate(studio,deadlocked,'cib')"),false);
  assert.equal(run("compCandidate(studio,deadlocked,'new')"),false);
  assert.equal(run("compCandidate(studio,deadlocked,'new',{itemId:studio.id,title:studio.title,endedAt:studio.isoDate,condition:'Brand New'})"),true);
  // A named retail bundle is a single release. Missing cosmetics don't
  // change the opened game's grade or establish that a disc is missing.
  for (const pack of ['Deep Freeze','Darkfire']) {
    const base='Fortnite '+pack+' Bundle Xbox One';
    ctx.pack={...game('Fortnite: '+pack),product:{id:'10101','product-name':'Fortnite: '+pack,
      'console-name':'Xbox One','cib-price':1055},researchRequested:true};
    const good=['Open Box No Code','CIB Code Untested','Disc & Case Code Redeemed','Tested No DLC Code','Game Disc and Case'];
    for(const suffix of ['Code via email','Digital Code','Code by message','In-game items only','Digital Key Only']){
      const title=base+' Codes are used '+suffix;
      ctx.packTest={title,count:1,id:'123456789012',price:1452,isoDate:day,grade:'Pre-Owned'};
      assert.equal(run("compCandidate(packTest,pack.product,'cib')"),false,title);
      assert.ok(run("floorSaleListingMismatch(packTest,pack.product,packTest.title,true)"),title);
    }
    for(const title of ['Epic Games Warner Bros '+base+' Multiplayer Enhanced','Epic Games '+base+' 4K UHD Xbox One X Enhanced',
      'Warner Bros. '+base+' Shooter Battle Royale T',base+' Codes are used, Collectible item, Read Please',base+' Codes have been redeemed']){
      ctx.packTest={title,count:1,id:'123456789012',price:1452,isoDate:day,grade:'Pre-Owned'};
      assert.ok(run("compCandidate(packTest,pack.product,'cib')"),title);
      if(title.includes('Codes')) assert.ok(!run("compCandidate({...packTest,grade:'Brand New'},pack.product,'new')"),title);
    }
    const bad=['Sealed Brand New','Code Only','Digital Delivery','Empty Case','No Disc','Case Only No Code',
      'Disc Untested Code Used','Console 1TB','+ Controller','+ Minecraft','Lot of 3','Skin Code',
      'Codes are used Case Only','Codes have been redeemed Digital Delivery','Codes are used No Game','Codes are used + Minecraft'];
    const items=[...good,...bad].map((suffix,i)=>({itemId:String(100000000000+i),title:base+' '+suffix,
      condition:i===0?'Open box':'Pre-Owned',sellerUsername:'seller'+i,itemLocation:'United States',
      endedAt:day,soldPrice:i<good.length?'15.00':'99.00',shippingPrice:'0',shippingType:'free'}));
    items.push({...items[0],itemId:'123456789111',title:base.replace('Xbox One','PS4')});
    items.push({...items[0],itemId:'123456789112',title:base.replace(pack,pack==='Darkfire'?'Deep Freeze':'Darkfire')});
    ctx.packLookup=async(route,{body})=>body.sort==='ranked'?{data:{items}}:{data:{source:'ebay_sold_history',displayCurrency:'USD',results:[]}};
    const hits=await run('compSearch(pack.product,"cib",()=>false,null,packLookup)');
    assert.deepEqual(Array.from(hits.sales,s=>s.id),items.slice(0,good.length).map(i=>i.itemId));
    ctx.pack.directEbay={condition:'cib',compHistory:true,result:hits};
    const candidate=run('floorSales(pack).find(s=>!s.odd && !s.exclusion)');
    assert(candidate && candidate.price===1500);
    ctx.packRow=candidate;
    assert.equal(run('floorEbayResult(packRow,pack.product,{...packRow,state:"sold",price:1500},"cib").state'),'sold');
    ctx.pack.sales.cib=[{date:day,price:1500,title:items[1].title,url:'https://www.ebay.com/itm/'+items[1].itemId}];
    ctx.pack.quickSales={sales:ctx.pack.sales};
    assert(run('floorQuickSales(pack).some(s=>!s.exclusion && !s.odd && s.price===1500)'));
  }
  ctx.cur = game('Kingdom Hearts');
  const kh = sale('206687976733','Kingdom Hearts PS2 Black Label SquareSoft CIB','60.00');
  const wrong = sale('117502830866','Kingdom Hearts II PS2 CIB','98.00');
  const grouped = {...kh,itemId:'206687976734',soldUnits:4,recordType:'listing_aggregate',totalSales:money('240.00'),soldPrice:null};
  const gallery = Array.from({length:10},(_,n)=>'https://i.ebayimg.com/images/g/img'+n+'/s-l1600.webp');
  const calls = [];
  ctx.request = async (route,{body})=>{
    assert.equal(route,'floor/compsniper');
    calls.push(body);
    if (body.sort==='ranked') return {cached:true,data:{items:[]}};
    if (!body.itemId) return {cached:!!body.backup,data:{source:'ebay_sold_history',displayCurrency:'USD',results:[kh,wrong,grouped]}};
    assert.equal(body.itemId,kh.itemId);
    return {cached:false,data:{itemId:kh.itemId,title:kh.title,status:'sold',condition:'Used',price:'69.99',
      seller:'A',images:['https://bad.example.com/evil',...gallery]}};
  };
  run('compEnabled=true;api=request');
  await run('runFloorEbaySearch(cur)');
  await run('runFloorEbaySearch(cur)');
  assert.equal(calls.length,3);
  assert.ok(!calls.some(c=>c.itemId));
  assert.match(run('compCreditBadge(cur)'),/1 credit .*2 cached/);
  ctx.repeat=game('Kingdom Hearts');
  await run('compPrimary(repeat,()=>{},()=>false,async(...args)=>({...await request(...args),cached:true}))');
  assert.match(run('compCreditBadge(repeat)'),/0 credits · 3 cached/);
  assert.match(run('compCreditBadge(cur)'),/1 credit .*2 cached/);
  const badge={};
  ctx.document.querySelector=id=>id==='#compCredits'?badge:null;
  run('floorCur=repeat');
  await run('compMeteredRequest(floorCibCur(repeat),async()=>({cached:false}))');
  assert.equal(badge.textContent,'CompSniper · 1 credit (1 search, 0 listing) · 3 cached');
  await assert.rejects(run('compMeteredRequest(repeat,async()=>{throw {status:429}})'));
  assert.match(badge.textContent,/1 credit .*3 cached .*limit reached/);
  await assert.rejects(run('compMeteredRequest(repeat,async()=>{throw {networkError:true}})'));
  assert.match(badge.textContent,/1 credit .* · 3 cached · 1 unconfirmed/);
  await run('compMeteredRequest(cur,async()=>({cached:false}))');
  assert.match(badge.textContent,/1 credit .* · 3 cached/);
  run('floorCur=null');
  ctx.document.querySelector=()=>null;
  assert.equal(calls.filter(c=>c.backup).length,2,'Each selection requests backup once');
  assert.equal(run('floorBasis(cur).ebayReview'),true);
  assert.match(run('floorSearchReviewWarnings(cur)[0].label'),/3-year/);
  assert.equal(run('cur.directEbay.result.sales.length'),1);
  assert.equal(run('floorSales(cur)[0].price'),6685);
  ctx.proof={id:kh.itemId,title:kh.title,state:'sold',price:6000,conditionText:'Used',source:'browser-helper',
    sellerCountry:'United States',locationSource:'ebay-located-in'};
  ctx.orig={...ctx.proof,compHistory:true,id:kh.itemId,price:6685,itemPrice:6000,date:day,compSeller:'a',url:'https://www.ebay.com/itm/'+kh.itemId};
  ctx.raw={itemId:kh.itemId,status:'sold',soldDate:day+'T15:00:00Z',price:'60.00',currency:'USD',condition:'Used',seller:'A',title:kh.title,images:gallery};
  assert.equal(run('compDetailProof(orig,raw).photos.length'),10);
  assert.equal(run('compDetailProof(orig,{...raw,quantitySold:1}).state'),'sold');
  for(const change of ['price:["60.00"]','soldDate:[orig.date]','soldDate:orig.date+"Tbad"','condition:["Used"]'])
    assert.equal(run('compDetailProof(orig,{...raw,'+change+'})'),null);
  assert.equal(run("compDetailProof({...orig,date:'2026-03-02'},{...raw,soldDate:'2026-02-30'})"),null);
  assert.equal(run("compDetailProof({...orig,date:'2026-03-01'},{...raw,soldDate:'2026-02-28T23:20:00-08:00'}).state"),'sold');
  for(const quantitySold of [0,2,5,-1,1.5,'5']) {
    ctx.detailQuantity=quantitySold;
    assert.equal(run('compDetailProof(orig,{...raw,quantitySold:detailQuantity})'),null,'Contradictory quantity '+quantitySold);
  }
  for(const change of ['status:"active"','status:"ended"','currency:"CAD"','price:"69.99"','title:"Kingdom Hearts II"','seller:"Other"','soldDate:"2020-01-01"'])
    assert.equal(run('compDetailProof(orig,{...raw,'+change+'})'),null);
  const verdict=fields=>run('floorEbayResult(floorSales(cur)[0],cur.product,{...proof,'+fields+'},"cib")');
  for (const [name,platform,tag] of [['Tekken 3','Playstation','PS1'],['Kingdom Hearts','Playstation 2','PS2'],['Demon Slayer','Xbox One','Xbox One']]) {
    const title=name+' '+tag+' Complete CIB';
    ctx.datedGame={'product-name':name,'console-name':platform};
    ctx.datedSale={...ctx.orig,title,directEbay:true};
    ctx.datedProof={...ctx.proof,title};
    const dated=(date,statusText)=>{
      ctx.datedSale.date=date;
      ctx.datedProof.statusText=statusText;
      return run("floorEbayResult(datedSale,datedGame,datedProof,'cib')").state;
    };
    assert.equal(dated('2026-12-02','This listing sold on Sun, Nov 1 at 4:30 AM.'),'changed');
    assert.equal(dated('2026-12-02','This listing sold on Tue, Dec 1 at 10:35 PM.'),'sold');
    assert.equal(dated('2026-12-02','This item was sold on December 2, 2025 at 4:00 PM.'),'changed');
    assert.equal(dated('2026-01-01','This item sold on Dec 31, 2025 at 11:59 PM.'),'sold');
    assert.equal(dated('2024-03-01','Item sold on Feb 29 at 10:00 PM.'),'sold');
    assert.equal(dated('2026-12-02','This listing sold.'),'sold');
  }
  assert.equal(verdict('state:"ended"').state,'ended');
  assert.equal(verdict('price:6999').state,'price');
  assert.equal(verdict('sellerCountry:"Japan"').state,'location');
  assert.equal(verdict('sellerCountry:""').skipped,true);
  assert.equal(verdict('state:"unknown"').state,'unknown');
  await run('runFloorTargetedEbay(cur)');
  assert.equal(run('cur.targetedEbay.unavailable'),true);
  assert.equal(run('floorSales(cur)[0].odd'),true);
  assert.notEqual(run('floorSales(cur)[0].verification.state'),'sold');
  let reads=0;
  ctx.helper={targetedAvailable:async()=>true,checkTargeted:async url=>{
    assert.ok(url.endsWith(kh.itemId));reads++;return ctx.proof;
  }};
  await run('runFloorTargetedEbay(cur,()=>{},()=>false,helper)');
  assert.equal(reads,1);
  assert.equal(run('floorSales(cur)[0].verification.state'),'sold');
  assert.equal(run('floorSales(cur)[0].verification.price'),6000);
  assert.ok(!calls.some(c=>c.itemId),'Successful Chrome verification is free');
  ctx.fb=game('Kingdom Hearts');
  ctx.fb.directEbay={condition:'cib',compHistory:true,result:{...ctx.cur.directEbay.result,sales:[{...ctx.cur.directEbay.result.sales[0],sellerCountry:'Canada',locationSource:'ebay-located-in'}]}};
  let paid=0;
  ctx.paid=async(route,{body})=>{assert.equal(body.itemId,kh.itemId);paid++;return {cached:false,data:ctx.raw}};
  run('api=paid');
  for (const state of ['sold','ended','offer','multi-sold','mismatch']) await run('compAfterHelper(cur,cur,orig,{state:"'+state+'"},()=>false)');
  assert.equal(paid,0);
  await run('runFloorTargetedEbay(fb,()=>{},()=>false,{targetedAvailable:async()=>true,checkTargeted:async()=>({state:"unknown",source:"browser-helper"})})');
  assert.equal(paid,1);
  assert.equal(run('floorSales(fb)[0].verification.compDetail'),true);
  assert.match(run('compCreditBadge(fb)'),/0 search, 1 listing/);
  // No Chrome connection or a service page must not stop the CompSniper path.
  const outageGame=()=>({...game('Kingdom Hearts'),directEbay:ctx.fb.directEbay});
  ctx.noChrome=outageGame();
  await run('runFloorTargetedEbay(noChrome,()=>{},()=>false,null)');
  assert.equal(run('floorSales(noChrome)[0].verification.compDetail'),true);
  assert.equal(ctx.noChrome.compUsage.details,1);
  ctx.outage=outageGame();
  let errors=0;
  ctx.broken={targetedAvailable:async()=>true,checkTargeted:async()=>{errors++;return {state:'unknown',reason:'ebay-service-error',serviceError:true}}};
  await run('runFloorTargetedEbay(outage,()=>{},()=>false,broken)');
  assert.equal(errors,1,'Skip the delayed retry on a CompSniper scan');
  assert.equal(run('floorSales(outage)[0].verification.compDetail'),true);
  assert.equal(ctx.outage.compUsage.offline,true);
  await run('floorReadOriginal(outage,broken,orig.url,false,false,orig)');
  assert.equal(errors,1,'Do not open more eBay tabs for the same outage');
  let probes=0;
  ctx.probe=async(route,options)=>{
    if(route==='ebay/item-cache')return {};
    assert.equal(route,'floor/compsniper-original');
    assert.equal(options.params.itemId,kh.itemId);
    probes++;return {data:ctx.raw};
  };
  ctx.hit=outageGame();
  run('auth.enabled=true;auth.role="staff";api=probe');
  await run('runFloorTargetedEbay(hit,()=>{},()=>false,broken)');
  assert.equal(probes,1);
  assert.equal(errors,1,'Matching cached detail avoids Chrome');
  assert.equal(run('floorSales(hit)[0].verification.compDetail'),true);
  assert.equal(ctx.hit.compUsage.used,0);
  assert.equal(ctx.hit.compUsage.cached,1);
  // Two cache hits must agree on the original transaction. No paid tie-breaker.
  run('floorItemCacheAvailable=true');
  const clock=Math.floor(Date.now()/1000);
  for (const title of [kh.title,'Cobra Kai Xbox One','Tekken 3 PS1 Complete']) {
    ctx.card={...ctx.orig,title};
    ctx.pairedCache=async path=>{
      if(path==='ebay/item-cache')return {now:clock,item:{...ctx.proof,title,checkedAt:clock}};
      assert.equal(path,'floor/compsniper-original');
      return {data:ctx.cachedDetail};
    };
    run('api=pairedCache');
    assert.equal(run("compOriginalConflict(card,{...proof,title:card.title,conditionText:'Brand New'},{...raw,title:card.title,condition:'Like New'}).reason"),'cache-conflict');
    const pair=async changes=>{
      ctx.cachedDetail={...ctx.raw,title,quantitySold:1,...changes};
      return run('floorReadOriginal(hit,null,card.url,false,false,card,hit.product)');
    };
    for (const changes of [{quantitySold:0},{quantitySold:4},{status:'ended'},{status:'active'},{price:'49.00'},
      {condition:'Brand New'},{seller:'unrelated'},{title:title.replaceAll(' ','  '),status:'ended'},
      {title:'  '+title+' ',price:'49.00'}]) {
      ctx.conflicting=await pair(changes);
      assert.equal(ctx.conflicting.state,'unknown');
      assert.equal(ctx.conflicting.reason,'cache-conflict');
      assert.equal(run('compReadFailed(conflicting)'),false);
      assert.equal((await run('compAfterHelper(hit,hit,card,conflicting,()=>false)')).reason,'cache-conflict');
    }
    for (const changes of [{},{condition:'Very Good',seller:' A '},{condition:'New (Other)'},{seller:null},
      {condition:'New',seller:'unrelated',soldDate:'2020-01-01'},{status:'active',soldDate:null},{status:'ended',soldDate:'2020-01-01'},
      {quantitySold:0,itemId:'123456789123'},{price:'49.00',currency:'CAD'},
      {title:title+' Limited Edition',status:'ended'},{title:title.replaceAll(' ','  '),soldDate:'2020-01-01',status:'ended'}]) {
      const shared=await pair(changes);
      assert.equal(shared.state,'sold');
      assert.equal(shared.source,'browser-helper');
    }
  }
  ctx.disputed=outageGame();
  ctx.cachedDetail={...ctx.raw,status:'ended'};
  ctx.disputeRoutes=[];
  ctx.disputeApi=async path=>{
    ctx.disputeRoutes.push(path);
    if(path==='ebay/item-cache')return {now:clock,item:{...ctx.proof,checkedAt:clock}};
    return {data:ctx.cachedDetail};
  };
  run('api=disputeApi');
  await run('runFloorTargetedEbay(disputed,()=>{},()=>false,broken)');
  assert.deepEqual(ctx.disputeRoutes.sort(),['ebay/item-cache','floor/compsniper-original']);
  assert.equal(errors,1);
  const disputed=run('floorSales(disputed)[0]');
  assert.equal(disputed.verification.state,'unknown');
  assert.match(disputed.verification.aiNote,/disagree/);
  assert.ok(disputed.odd);
  run('floorItemCacheAvailable=false');
  run('auth.enabled=false;auth.role=null;api=paid');
  ctx.pausedGame=outageGame();
  await run('runFloorTargetedEbay(pausedGame,()=>{},()=>false,{targetedAvailable:async()=>true,checkTargeted:async()=>({state:"unknown",reason:"ebay-service-error",paused:true})})');
  assert.equal(run('floorSales(pausedGame)[0].verification.compDetail'),true);
  ctx.blocked=outageGame();
  run('floorSearchOnHold=true');
  const before=paid;
  await run('runFloorTargetedEbay(blocked,()=>{},()=>false,null)');
  assert.equal(paid,before,'User pause cannot trigger paid requests');
  run('floorSearchOnHold=false');
  // A blank helper read followed by inconclusive detail is still a blank
  // read. Repeated scans should not open the same listing again immediately.
  let blankReads=0;
  ctx.blankHelper={targetedAvailable:async()=>true,checkTargeted:async()=>{
    blankReads++;
    return {source:'browser-helper',state:'unknown',checkedAt:Math.floor(Date.now()/1000)};
  }};
  ctx.noProof=async()=>({cached:true,data:{}});
  run('api=noProof;floorUnreadableItems.clear()');
  for (let i=0;i<2;i++) {
    ctx.repeatGame=outageGame();
    await run('runFloorTargetedEbay(repeatGame,()=>{},()=>false,blankHelper)');
    assert.equal(run('floorSales(repeatGame)[0].verification.state'),'unknown');
  }
  assert.equal(blankReads,1);
  assert.equal(run('floorUnreadableItems.size'),1);
  run('floorUnreadableItems.clear()');
  ctx.limited=game('Kingdom Hearts');
  let spent=0;
  ctx.counted=async()=>{spent++;return {cached:false,data:ctx.raw}};
  run('api=counted;compMeter(limited)');
  const responses=await run('Promise.all([compOriginalRequest(limited,"1",null,true),compOriginalRequest(limited,"1",null,true),compOriginalRequest(floorCibCur(limited),"2",null,true),compOriginalRequest(limited,"3",null,true)])');
  assert.equal(spent,2);
  assert.equal(responses[3],null);
  assert.equal(ctx.limited.compUsage.deferred,true);
  await run('compOriginalRequest(limited,"3",null,false)');
  assert.equal(spent,3,'Manual detail checks remain available');
  // A rate limit during optional history must not discard an earlier page
  // or keep triggering automatic requests for the same selection.
  for(const name of ['Kingdom Hearts','Tekken 4']) {
    const queries=[];
    ctx.throttled=game(name);
    ctx.throttle=async(route,{body})=>{
      queries.push(body);
      if(body.sort==='ranked')return {cached:false,data:{items:[{itemId:'206687976733',title:name+' PS2 Complete CIB',
        soldPrice:'22.50',endedAt:day,condition:'Pre-Owned',sellerUsername:'test',itemLocation:'United States',
        shippingType:'free',shippingPrice:'0'}]}};
      throw {status:429};
    };
    assert.equal(await run('compPrimary(throttled,()=>{},()=>false,throttle)'),true);
    assert.equal(ctx.throttled.directEbay.result.sales[0].price,2250);
    assert.equal(ctx.throttled.directEbay.result.partial,true);
    assert.equal(ctx.throttled.compUsage.used,1);
    assert.match(run('compCreditBadge(throttled)'),/limit reached/i);
    assert.equal(await run('compOriginalRequest(throttled,"206687976733",null,true)'),null);
    assert.equal(await run('compPrimary(throttled,()=>{},()=>false,throttle)'),false);
    assert.equal(queries.length,2);
    assert.equal(spent,3);
  }
  ctx.firstBlocked=game('Tekken 4');
  let blockedCalls=0;
  ctx.blockedRequest=async()=>{blockedCalls++;throw {status:429}};
  assert.equal(await run('compPrimary(firstBlocked,()=>{},()=>false,blockedRequest)'),false);
  assert.equal(blockedCalls,1);
  assert.equal(ctx.firstBlocked.compUsage.pending,0);
  assert.equal(ctx.firstBlocked.compUsage.used,0);
  ctx.failedOriginals=game('Tekken 4');
  let failures=0;
  ctx.timeouts=async()=>{failures++;throw {networkError:true}};
  run('api=timeouts');
  const retries=await run('Promise.allSettled(["1","1","2","3"].map(id=>compOriginalRequest(failedOriginals,id,null,true)))');
  assert.equal(failures,2);
  assert.equal(ctx.failedOriginals.compUsage.unknown,2);
  assert.equal(ctx.failedOriginals.compUsage.pending,0);
  assert.equal(retries[3].value,null);
  run('api=request');
  ctx.tek=game('Tekken 4');
  assert.match(run('compCreditBadge(tek)'),/0 credits/);
  const tek=sale('377599142843','Tekken 4 Sony PlayStation 2 CIB Complete Refurbished & Tested Free Shipping','47.22');
  tek.averageShipping=null;
  ctx.page={source:'ebay_sold_history',displayCurrency:'USD',results:[tek]};
  ctx.detail={itemId:tek.itemId,title:tek.title,status:'ended',quantitySold:0,price:'52.47',condition:'Excellent - Refurbished',seller:'B',images:gallery};
  assert.equal(run('compSearchCard(compRows(page)[0],null,"cib").price'),4722);
  assert.equal(run('compSearchCard(compRows(page)[0],{...detail,endedAt:raw.soldDate.slice(0,10)},"new")'),null);
  assert.ok(run('floorGameMediaMismatch("Tekken 3 PS1 Video Game Box Cover Fuzzy Sweatshirt",tek.product)'));
  assert.ok(run('floorGameMediaMismatch("Kingdom Hearts PS2 Hoodie",cur.product)'));
  assert.equal(run('floorGameMediaMismatch("Kingdom Hearts PS2 CIB",cur.product)'),null);
  const post={itemId:tek.itemId,title:tek.title,endedAt:day,condition:'Pre-Owned',sellerUsername:'B',soldPrice:'52.47',shippingType:'free',shippingPrice:'0'};
  ctx.post=post;
  // History may compress whitespace while the ranked page retains it.
  for (const title of ['HALO CAMPAIGN EVOLVED 2026 RARE AUST ORIG DS XBOX SERIES X PROMO GAMES POSTER',
    'Tekken 4 PS2 Complete', 'Tekken 3 PS1 Complete']) {
    ctx.spaced={...post,title:title.replaceAll(' ','  '),itemLocation:'Australia'};
    ctx.historyRow={title,id:post.itemId,isoDate:day,price:12900,shipping:null};
    const card=run("compSearchCard(historyRow,spaced,'cib')");
    assert.equal(run("floorSaleLocation(compSearchCard(historyRow,spaced,'cib'))"),'outside-north-america');
    assert.equal(card.shipping,0);
    assert.equal(card.price,12900);
    assert.equal(run("compSearchCard(historyRow,spaced,'new')"),null);
    for (const change of [{title:title+' Greatest Hits'},{title:title.replace(' ','')},
      {endedAt:'2001-01-01'},{itemId:'123456789012'}]) {
      ctx.different={...ctx.spaced,...change};
      const other=run("compSearchCard(historyRow,different,'cib')");
      assert.equal(other.shipping,null);
      assert.equal(other.sellerCountry,undefined);
    }
  }
  const check=fields=>run('(()=>{const c=compSearchCard(compRows(page)[0],post,"cib");c.shipping=null;compPostage(c,{...post,'+fields+'});return c})()');
  assert.equal(check('').shipping,0);
  ctx.tek.directEbay={condition:'cib',result:{state:'ready',compHistory:true,sales:[check('itemLocation:"Canada"')]}};
  ctx.manual={available:async()=>true,check:async url=>{
    assert.ok(url.endsWith(tek.itemId));reads++;
    return {...ctx.proof,id:tek.itemId,title:tek.title,state:'ended',price:5247};
  }};
  await run('verifyFloorEbaySale(tek,0,()=>{},()=>false,manual)');
  assert.equal(reads,2);
  assert.equal(run('floorSales(tek)[0].verification.state'),'ended');
  // A manual retry can be unreadable without contradicting the last check.
  // A same-transaction price, quantity or status conflict is different.
  for (const [name,platform,tag] of [['Tekken 4','Playstation 2','PS2'],['Tekken 3','Playstation','PS1']]) {
    const title=name+' '+tag+' Black Label Complete CIB',id=tek.itemId;
    const card={...check('itemLocation:"Canada"'),title,shipping:0};
    ctx.retryGame={...game(name),product:{...game(name).product,'console-name':platform},
      directEbay:{condition:'cib',compHistory:true,result:{state:'ready',compHistory:true,sales:[card]}}};
    const detail={...ctx.raw,itemId:id,title,seller:'B',price:'47.22',quantitySold:1,soldDate:day};
    ctx.retryLookup=async()=>({cached:true,data:ctx.retryData});
    const retry=async changes=>{
      ctx.retryData={...detail,...changes};
      await run('api=retryLookup;verifyFloorEbaySale(retryGame,0,()=>{},()=>false,null)');
      return run('floorSales(retryGame)[0]');
    };
    for (const change of [{quantitySold:0},{quantitySold:3},{status:'active'},{status:'ended'},{price:'39.99'},{seller:'other'}]) {
      assert.equal((await retry({})).verification.state,'sold');
      const other=await retry({...change,soldDate:'2020-01-01'});
      assert.equal(other.verification.state,'sold');
      assert.equal(ctx.retryGame.ebayChecks.inconclusive,true);
      const disputed=await retry(change);
      assert.equal(disputed.verification.state,'unknown');
      assert.ok(disputed.odd);
      assert.match(run('floorManualCheckNote(retryGame.ebayChecks)'),/conflict/i);
    }
  }
  delete ctx.tek.directEbay;
  delete ctx.tek.ebayChecks;
  assert.equal(check('itemLocation:"Canada"').sellerCountry,'Canada');
  assert.equal(check('sellerUsername:"other",itemLocation:"Canada"').sellerCountry,undefined);
  assert.equal(check('sellerUsername:"other"').shipping,null);
  assert.equal(check('shippingType:"unknown"').shipping,null);
  assert.equal(check('endedAt:"2001-01-01"').shipping,null);
  assert.equal(check('shippingType:"paid",shippingCurrency:"USD",shippingPrice:"4.99"').shipping,null);
  assert.equal(check('soldPrice:"47.22",shippingType:"paid",shippingCurrency:"USD",shippingPrice:"4.99"').shipping,499);
  const other = Array.from({length:6},(_,i)=>sale(String(400000000000+i),'Tekken 4 PS2 CIB '+(' '.repeat(i))+'Tested','22.00'));
  const log=[];
  ctx.lookup=async(route,{body})=>{
    log.push(body);
    if(body.sort==='ranked')return {data:{items:[post]}};
    if(body.itemId){
      const row=[tek,...other].find(s=>s.itemId===body.itemId);
      return {data:{...ctx.detail,itemId:row.itemId,title:row.title}};
    }
    return {data:{...ctx.page,results:body.keyword.includes('Refurbished')?[tek]:other,hasNextPage:!body.page && body.sort==='quantityAscending'}};
  };
  const expanded=await run('compSearch(tek.product,"cib",()=>false,null,lookup)');
  assert.ok(!log.some(c=>c.itemId));
  assert.equal(expanded.sales.length,7);
  assert.equal(expanded.sales[0].price,4722);
  assert.equal(expanded.sales[0].shipping,0);
  assert.ok(!log.some(c=>c.page===2),'Do not page after recovering enough matches');
  assert.ok(!log.some(c=>c.backup));
  // A seller's full title can be identical to the Black Label lookup.
  // Keep distinct follow-ups even when only one extra search word differs.
  for (const [name,system] of [['Tekken 3','Playstation'],['Kingdom Hearts','Playstation 2']]) {
    ctx.blackGame={'product-name':name,'console-name':system};
    const keyword=run('floorEbaySearchQuery(blackGame)');
    for (const extra of ['', ' Tested']) {
      const requests=[];
      ctx.blackSearch=async(route,{body})=>{
        requests.push(body);
        return {cached:false,data:body.sort==='ranked'?{items:[0,1,2,3].map(i=>({
          ...post,itemId:String(400000000000+i),title:keyword+' Black Label CIB'+(i?' Complete':extra),
          sellerUsername:i?'test':null,soldPrice:String(60-i),itemLocation:'United States'
        }))}:{...ctx.page,results:[]}};
      };
      const scan=await run("compSearch(blackGame,'cib',()=>false,null,blackSearch)");
      assert.equal(requests.length,extra?3:2);
      assert.equal(scan.pages,requests.length);
      assert.equal(scan.sales.length,4);
      assert.equal(scan.sales[0].price,6000);
      assert.ok(scan.unresolvedHigh);
    }
  }
  const base=other.map((s,i)=>({...s,title:'Tekken 4 PS2 Black Label CIB Tested '+['Clean','Manual','Case','Complete','Mint','Nice'][i]}));
  const ranked=base.map(s=>({...post,itemId:s.itemId,title:s.title,soldPrice:'22.00'}));
  const events=[];
  ctx.adaptive=async(route,{body})=>{
    events.push(body);
    return {data:body.sort==='ranked'?{items:ranked}:{...ctx.page,results:body.keyword.includes('Refurbished')?[tek]:base,hasNextPage:true}};
  };
  const adaptive=()=>run('compSearch(tek.product,"cib",()=>false,null,adaptive)');
  ranked.push({...post,itemId:'777777777771',title:'Tekken 5 PlayStation 2 Complete CIB',soldPrice:'150.00'});
  assert.equal((await adaptive()).pages,1,'Enough evidence, unrelated high listing ignored');
  ranked.unshift(null);
  const partialPage=await adaptive();
  assert.equal(partialPage.pages,1);
  assert.equal(partialPage.partial,true);
  assert.equal(partialPage.sales.length,base.length);
  ranked.shift();
  ctx.rankGame=game('Tekken 4');
  ctx.rankGame.directEbay={condition:'cib',compHistory:true,result:await adaptive()};
  assert.ok(run('floorSales(rankGame).some(s=>s.compRanked)'));
  assert.ok(!run('floorBasis(rankGame).sale?.compRanked'),'Do not price from an unchecked ranked search');
  ranked.push(post);
  const targeted=await adaptive();
  assert.equal(targeted.pages,2,'Fetch only the missing high sale');
  assert.equal(targeted.sales[0].price,4722);
  assert.equal(targeted.unresolvedHigh,false);
  const relisted={...sale(tek.itemId,tek.title,'29.99'),lastSoldDate:new Date(Date.parse(day)-7*86400000).toISOString().slice(0,10)};
  const changedTitle={...relisted,lastSoldDate:day,title:'Tekken 4 PS2 Complete CIB Tested'};
  for(const otherSale of [relisted,changedTitle]){
    const repeat=(results,second=null)=>{
      ctx.relistRead=async(_,{body})=>{
        if(body.sort==='ranked') return {data:{items:[{...post,bestOfferAccepted:true},...ranked.slice(0,second?1:6)]}};
        return {data:{...ctx.page,results:body.backup?[]:body.page===2?second:results,
          hasNextPage:!!second && !body.page && !body.backup}};
      };
      return run('compSearch(tek.product,"cib",()=>false,null,relistRead)');
    };
    const missing=await repeat([otherSale]);
    assert.ok(missing.unresolvedHigh,'Same ID alone cannot resolve the ranked offer');
    assert.ok(!missing.sales.some(s=>s.price===5247));
    for(const pair of [[otherSale,tek],[tek,otherSale]]){
      const resolved=await repeat(pair);
      assert.equal(resolved.unresolvedHigh,false);
      assert.equal(resolved.sales.find(s=>s.id===tek.itemId).price,4722);
      const paged=await repeat([pair[0]],[pair[1]]);
      assert.equal(paged.unresolvedHigh,false);
      assert.equal(paged.sales.find(s=>s.id===tek.itemId).price,4722);
    }
  }
  ranked.push({...post,itemId:'777777777772',title:'Tekken 4 PS2 Black Label CIB Unconfirmed',soldPrice:'99.99',bestOfferAccepted:true});
  const gap=await adaptive();
  assert.equal(gap.unresolvedHigh,true);
  ctx.gap=gap;
  const warning=run("floorSearchReviewWarnings({product:tek.product,directEbay:{result:gap}}).find(w=>/unconfirmed/i.test(w.label))");
  assert.equal(warning.label,'Ranked listing unconfirmed');
  assert.match(warning.detail,/asking price/i);
  assert.doesNotMatch(warning.detail,/higher/i);
  assert.equal(gap.sales[0].price,4722,'Unconfirmed price must never set the shelf price');
  assert.ok(!events.some(c=>c.itemId||c.page||c.backup));
  const offer=ranked.at(-1);
  Object.assign(offer,{acceptedOfferPriceStatus:'found',acceptedOfferPrice:'37.50',acceptedOfferPriceCurrency:'USD'});
  assert.equal((await adaptive()).sales.find(c=>c.id===offer.itemId).price,3750);
  offer.acceptedOfferPrice=offer.soldPrice;
  assert.ok(!(await adaptive()).sales.some(c=>c.id===offer.itemId),'Repeating the struck ask is not a confirmed offer');
  offer.acceptedOfferPrice='37.50';
  offer.acceptedOfferPriceCurrency='CAD';
  assert.ok(!(await adaptive()).sales.some(c=>c.id===offer.itemId));
  assert.ok(events[0].sort==='ranked');
  assert.equal(run('compDetailProof({...orig,compRanked:true},{...raw,quantitySold:2})'),null);
  ctx.auditGame=game('Kingdom Hearts');
  ctx.document.querySelector=id=>id==='#compFresh'?{checked:true}:null;
  ctx.auditRequest=async(route,{body})=>({cached:!body.fresh});
  await run('auth.role="manager";compMeteredRequest(auditGame,auditRequest,"floor/compsniper",{body:{}})');
  assert.equal(ctx.auditGame.compUsage.used,1);
  ctx.staffGame=game('Kingdom Hearts');
  await run('auth.role="staff";compMeteredRequest(staffGame,auditRequest,"floor/compsniper",{body:{}})');
  assert.equal(ctx.staffGame.compUsage.cached,1);
  ctx.document.querySelector=()=>null;
  run('auth.role=null');
  const reserve={...tek,itemId:'111111111119',title:'Tekken 4 PS2 Black Label Complete Cleaned',soldPrice:money('39.99'),totalSales:money('39.99'),averageSoldPrice:money('39.99')};
  const top=[sale('111111111114','Tekken 4 PS2 CIB Black Label','54.99'),tek,...base];
  ctx.reserveLookup=async(route,{body})=>body.sort==='ranked'?{data:{items:[...ranked.slice(0,5),{...post,itemId:reserve.itemId,title:reserve.title,soldPrice:'39.99'}]}}
    :{data:{...ctx.page,results:body.page===3?[reserve]:top,hasNextPage:body.page!==3}};
  const recovered=await run('compSearch(tek.product,"cib",()=>false,null,reserveLookup)');
  assert.ok(recovered.sales.some(s=>s.id===reserve.itemId),'Recover third high sale even if exact title search fails');
  const old={...tek,lastSoldDate:new Date(Date.now()-120*864e5).toISOString().slice(0,10)};
  ctx.sparse=async(route,{body})=>body.itemId?{data:ctx.detail}:body.sort==='ranked'?{data:{items:[]}}:{data:{...ctx.page,results:[old]}};
  const backup=await run('compSearch(tek.product,"cib",()=>false,null,sparse)');
  assert.equal(backup.backup,true);
  assert.equal(backup.sales[0].date,old.lastSoldDate);
  ctx.tek.directEbay={result:backup,condition:'cib'};
  assert.equal(run('floorBasis(tek).ebayReview'),true);
  delete ctx.tek.directEbay;
  await run('api=async()=>{throw Error("unavailable")};runFloorEbaySearch(tek)');
  assert.equal(ctx.tek.compFallback,true);
  assert.equal(ctx.tek.directEbay.result.state,'unavailable');
  console.log('PASS CompSniper primary, deduplication, verification, editions, prices, photos and fallback');
})().catch(e=>{console.error(e);process.exitCode=1;});

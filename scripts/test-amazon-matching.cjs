/* Offline tests of the real pricing engine; no Amazon credentials or network. */
'use strict';
const fs = require('node:fs'), vm = require('node:vm'), assert = require('node:assert/strict');
const source = fs.readFileSync('trade-in/app.js', 'utf8').replace(/\binit\(\);\s*$/, '');
const product = { id: '1', 'product-name': 'Final Fight', 'console-name': 'Super Nintendo', upc: '123456789012', 'loose-price': 1500 };
const candidate = (asin, title = 'Final Fight', platforms = ['Super Nintendo']) => ({ asin, title, platforms, url: `https://www.amazon.com/dp/${asin}` });
const offer = (c, price) => ({ ...c, found: true, condition: 'Used', offers: price ? [{ price }, { price: price + 10000 }] : [], count: price ? 2 : 0 });
function engine(request) {
  const ctx = vm.createContext({ console, Date, setTimeout, clearTimeout, request, product,
    localStorage: { getItem: () => null, setItem() {} }, document: { querySelector: () => ({ addEventListener() {} }), addEventListener() {} } });
  // Legacy identity/pagination fixtures omit grade; give their synthetic offers
  // a matching grade. Grade-policy regressions below supply explicit sub values.
  ctx.request = async (route, params) => {
    const result = await request(route, params);
    return result.offers ? { ...result, offers: result.offers.map(o => ({
      sub: params.cond === 'new' ? 'new' : ctx.condition === 'loose' ? 'good' : 'very_good', ...o })) } : result;
  };
  vm.runInContext(source, ctx);
  return { ctx, run: (js) => vm.runInContext(js, ctx), fetch: (p = product, condition = 'loose') => {
    ctx.p = p; ctx.condition = condition; return vm.runInContext('fetchFloorAmazon(p, condition, request)', ctx);
  } };
}
let checks = 0;
async function test(name, fn) { await fn(); checks++; console.log('PASS ' + name); }
(async () => {
  await test('Numbered volumes match both spellings and retry only when needed', async () => {
    const p={id:'37405','product-name':'Atari Flashback Classics Vol 2','console-name':'Xbox One',upc:'742725911598'};
    const title='Atari Flashback Classics: Volume 2';
    const alias='Atari Flashback Classics Volume 2 Xbox One';
    for (const direct of [false,true]) {
      const item=candidate('B01G3WBR28',title,[]);
      const queries=[];
      const e=engine(async(route,params)=>{
        if (route==='amazon/catalog') {
          if (params.q) queries.push(params.q);
          return {candidates:(direct ? params.upc===p.upc : params.q===alias) ? [item] : []};
        }
        if (route==='floor/ai-amazon') return {decision:'match',source:'image',coverPlatform:'Xbox One'};
        return offer(item,2299);
      });
      e.run('floorAiSet=true');
      const result=await e.fetch(p,'cib');
      assert.equal(result.asin,item.asin);
      assert.equal(result.found,true);
      assert.equal(queries.filter(q=>q===alias).length,direct?0:1);
    }
    const e=engine();
    const issue=(game,label,system)=>{
      Object.assign(e.ctx,{game,item:candidate('B000000000',label,[system])});
      return e.run("floorAmazonCandidateMismatch(item,game,'cib',true)");
    };
    for (const suffix of ['1','3','1 & 2','2 + Vol 3','2 - PS4','2 - Case Only'])
      assert.ok(issue(p,'Atari Flashback Classics Volume '+suffix,'Xbox One'),suffix);
    assert.ok(issue(p,title,'PlayStation 4'));
    assert.equal(issue({'product-name':'Capcom Classics Collection Volume 2','console-name':'Playstation 2'},
      'Capcom Classics Collection Vol. 2 - PlayStation 2','PlayStation 2'),null);
  });
  await test('River City Ransom GBA searches both names and checks the EX cover for the short catalog title', async () => {
    const p = {...product,id:'2490','product-name':'River City Ransom','console-name':'GameBoy Advance'};
    const lookup = async (title, review = {}, platforms = ['Game Boy Advance']) => {
      const item = candidate('B00009YXDR',title,platforms);
      const queries = [], targets = [];
      const e = engine(async (route,params) => {
        if (route === 'amazon/catalog') {
          if (params.q) queries.push(params.q);
          return {candidates:params.q === 'River City Ransom EX GameBoy Advance' ? [item] : []};
        }
        if (route === 'floor/ai-amazon') {
          targets.push(params.game);
          return {decision:'match',source:'image',coverPlatform:'Game Boy Advance',...review};
        }
        return offer(item,3299);
      });
      e.run('floorAiSet=true');
      const result = await e.fetch(p);
      return {result,queries,targets};
    };
    const short = 'River City Ransom - Game Boy Advance';
    for (const title of [short,'River City Ransom EX','River City Ransom EX - Game Boy Advance']) {
      const {result,queries,targets} = await lookup(title);
      assert.deepEqual(queries,['River City Ransom GameBoy Advance','River City Ransom EX GameBoy Advance']);
      assert.deepEqual(targets,['River City Ransom EX']);
      assert.equal(result.title,title);
      assert.equal(result.offers[0].price,3299);
    }
    for (const review of [{decision:'unclear'},{source:'title'},{coverPlatform:'NES'},{decision:'mismatch'}])
      assert.equal((await lookup(short,review)).result.found,false);
    assert.equal((await lookup('River City Ransom EX',{},['NES'])).result.found,false);
    for (const title of ['River City Ransom EX 2','River City Ransom EX PAL','River City Ransom EX - Box Only'])
      assert.equal((await lookup(title)).result.found,false,title);
  });
  await test('Amazon platform fields qualify shortened game titles only with an independent matching cover', async () => {
    const gba = 'GameBoy Advance';
    const lookup = async (game, title, system = gba, options = {}) => {
      const p = { ...product, 'product-name':game, 'console-name':system };
      const platforms = options.platforms || [system === gba ? 'Game Boy Advance' : system];
      const item = { ...candidate('B000LY4IDK', title, platforms), barcodes:[p.upc] };
      const queries = [];
      let reviews = 0;
      const e = engine(async (route, params) => {
        if (route === 'amazon/catalog') {
          if (params.q) queries.push(params.q);
          return { candidates:options.only && params.q !== options.only ? [] : [item] };
        }
        if (route === 'floor/ai-amazon') {
          reviews++;
          assert.equal(params.game,game);
          return { decision:'match', source:'image', coverPlatform:system, ...options.review };
        }
        return offer(item, 2599);
      });
      e.run('floorAiSet=' + !options.disabled);
      const result = await e.fetch(p,options.condition || 'loose');
      return {result,reviews,queries};
    };
    for (const [game,title,system] of [
      ['Final Fantasy IV Advance','Final Fantasy IV'],
      ['Final Fantasy V Advance','Final Fantasy 5'],
      ['Final Fantasy VI Advance','Final Fantasy VI'],
      ['Final Fantasy VI Advance','FFVI'],
      ['Final Fantasy VI Advance','Final Fantasy VI (Pre-Played - Game Only)'],
      ['Final Fantasy Tactics Advance','Final Fantasy Tactics'],
      ['Final Fantasy Tactics Advance','Final Fantasy Tactics (Pre-Played - Game Only)'],
      ['Super Mario World: Super Mario Advance 2','Super Mario Advance 2'],
      ['Super Mario World: Super Mario Advance 2','SMA2'],
      ["Yoshi's Island: Super Mario Advance 3",'Super Mario Advance 3'],
      ['Super Mario Advance 4: Super Mario Bros. 3','Super Mario Advance 4'],
      ['Super Mario 64 DS','Super Mario 64','Nintendo DS'],
      ['New Super Mario Bros. Wii','New Super Mario Bros.','Wii'],
      ['Grand Theft Auto V','GTA V','Playstation 4'],
      ['The Legend of Zelda: Breath of the Wild','BOTW','Nintendo Switch']
    ]) {
      const {result,reviews,queries} = await lookup(game,title,system);
      assert.equal(reviews,1,title);
      assert.equal(result.title,title);
      assert.equal(result.offers[0].price,2599);
      assert.equal(queries.length,1,'redundant query for '+title);
      assert.equal((await lookup(game,title,system,{review:{source:'title'}})).result.found,false,title);
    }
    const game = 'Final Fantasy VI Advance', title = 'Final Fantasy VI';
    for (const options of [
      {disabled:true}, {review:{decision:'unclear'}}, {review:{decision:'mismatch'}},
      {review:{coverPlatform:''}}, {review:{coverPlatform:'Nintendo DS'}},
      {review:{coverPlatform:'Game Boy Advance / PlayStation'}},
      {platforms:[]}, {platforms:['Nintendo DS']}, {platforms:['GBA','PlayStation']},
      {platforms:['GBA / Nintendo DS']}
    ]) assert.equal((await lookup(game,title,gba,options)).result.found,false,JSON.stringify(options));
    for (const bad of ['Final Fantasy IV','FFV','Final Fantasy','Final Fantasy VI PAL',
      'Final Fantasy VI Nintendo DS','Final Fantasy VI + Final Fantasy IV',
      'Final Fantasy VI Deluxe Edition','Final Fantasy VI Complete Collection',
      "Final Fantasy VI Player's Guide",'Final Fantasy VI Digital Code','Final Fantasy VI Box Only']) {
      const {result,reviews} = await lookup(game,bad);
      assert.equal(result.found,false,bad);
      assert.equal(reviews,0,bad);
    }
    for (const [name,bad] of [['Advance Wars 2','Wars 2'],['Super Mario World: Super Mario Advance 2','Super Mario Advance 3'],
      ['Super Mario World: Super Mario Advance 2','SMA3'],
      ['Super Mario World: Super Mario Advance 2',"Super Mario Advance 2 Yoshi's Island"]])
      assert.equal((await lookup(name,bad)).result.found,false,bad);
    assert.equal((await lookup(game,title+' (Pre-Played - Game Only)',gba,{condition:'cib'})).result.found,false);
    for (const [name,short] of [[game,title],['Super Mario World: Super Mario Advance 2','Super Mario Advance 2']]) {
      const only = short+' '+gba;
      const {result,queries} = await lookup(name,short,gba,{only});
      assert.deepEqual(queries,[name+' '+gba,only]);
      assert.equal(result.offers[0].price,2599);
    }
  });
  await test('PSP UMD Dual Packs retain both games through Amazon catalog and offer checks', async () => {
    const p = {id:'53929', 'product-name':"Syphon Filter: Logan's Shadow & Killzone: Liberation [Dual Pack]",
      'console-name':'PSP', upc:'711719876328', asin:'B000059TMB'};
    const title = "Killzone: Liberation and Syphon Filter: Logan's Shadow PSP UMD Dual Pack";
    const lookup = async (name,decision='match') => {
      const item = {...candidate(p.asin,name,['PSP']),barcodes:[p.upc]};
      const e = engine(async (route,params) => {
        if (route === 'amazon/catalog') return {candidates:params.asin === p.asin ? [item] : []};
        if (route === 'floor/ai-amazon') return {decision,source:'image',coverPlatform:'PSP'};
        return offer(item,2499);
      });
      e.run('floorAiSet=true');
      return e.fetch(p,'cib');
    };
    const result = await lookup(title);
    assert.equal(result.title,title);
    assert.equal(result.offers[0].price,2499);
    assert.equal((await lookup(title,'mismatch')).found,false);
    for (const bad of [title+' PEGI 16',title+' + Daxter',title.replace('UMD Dual Pack',''),"Syphon Filter: Logan's Shadow PSP UMD Dual Pack"])
      assert.equal((await lookup(bad)).found,false,bad);
  });
  await test('Short series names reach cover review, but only matching physical releases can supply offers', async () => {
    const cases = [
      ["Crash Bandicoot 4: It's About Time", 'Playstation 4', "Crash 4: It's About Time", 'B08BMDZBK8'],
      ['Metal Gear Solid 3: Snake Eater', 'Playstation 2', 'Metal Gear 3 Snake Eater', 'B000000231'],
      ['The Legend of Zelda: Breath of the Wild', 'Nintendo Switch', 'Zelda: Breath of the Wild', 'B000000232']
    ];
    for (const [game,system,title,asin] of cases) {
      const p = { ...product, 'product-name':game, 'console-name':system, asin,
        upc:asin === 'B08BMDZBK8' ? '047875785465' : product.upc };
      const c = { ...candidate(asin,title,[system]), barcodes:[p.upc] };
      const image = { decision:'match', source:'image', coverPlatform:system };
      const lookup = async (review, item = c) => {
        let reviews = 0;
        const e = engine(async (route,params) => {
          if (route === 'amazon/catalog') return { candidates:params.asin === asin ? [item] : [] };
          if (route === 'floor/ai-amazon') { reviews++; return review; }
          return offer(item,params.cond === 'used' ? 2291 : 3199);
        });
        e.run('floorAiSet=' + Boolean(review));
        const result = await e.fetch(p,'cib');
        return { result, reviews };
      };
      const {result,reviews} = await lookup(image);
      assert.equal(reviews,1,title);
      assert.equal(result.asin,asin,title);
      assert.equal(result.title,title);
      assert.equal(result.offers[0].price,2291);
      for (const review of [null, {decision:'unclear'}, {...image,decision:'mismatch'}, {...image,coverPlatform:'Xbox One'},
        {decision:'match',source:'title',evidence:title}, {decision:'match',source:'image'}])
        assert.equal((await lookup(review)).result.found,false,title + JSON.stringify(review));
      assert.equal((await lookup(image,{...c,platforms:['Xbox One']})).result.found,false);
      if (asin !== 'B08BMDZBK8') continue;
      for (const bad of ['Crash 4 PS4', "Crash 5: It's About Time", 'Crash Team Rumble Deluxe - PlayStation 4',
        title+' PS5', title+' PEGI 12', title+' LATAM PS4', title+' Deluxe Edition', title+' + Crash Team Rumble',
        title+' Digital Code', title+' PS4 / Xbox One']) {
        const check = await lookup(image,{ ...c, title:bad });
        assert.equal(check.result.found,false,bad);
        assert.equal(check.reviews,0,bad);
      }
    }
  });
  await test('PriceCharting ASIN recovers missing Switch and PlayStation listings with independent offer and image checks', async () => {
    for (const [game,platform,title,asin] of [
      ['Dragon Quest I & II HD-2D Remake','Nintendo Switch','DRAGON QUEST I & II HD-2D Remake (NSW)','B0F2NZ8LKV'],
      ['Elden Ring','Playstation 5','Elden Ring - PlayStation 5','B000000229']
    ]) {
      const p={...product,'product-name':game,'console-name':platform,upc:'662248928180'};
      const item={...candidate(asin,title,[platform]),barcodes:[p.upc]};
      const calls=[];
      const e=engine(async (route,params)=>{
        calls.push([route,params]);
        if(route==='amazon/catalog')return {candidates:params.asin===asin?[item]:[]};
        if(route==='floor/ai-amazon')return {decision:'match',source:'image',coverPlatform:platform};
        return offer(item,params.cond==='used'?3155:3321);
      });
      e.run('floorAiSet=true');
      assert.equal((await e.fetch(p,'cib')).found,false);
      calls.length=0;
      const result=await e.fetch({...p,...(game==='Elden Ring'?{catalogAsin:asin}:{asin})},'cib');
      assert.equal(result.asin,asin,JSON.stringify(result).slice(0,320));
      assert.equal(result.matchMethod,'PriceCharting ASIN');
      assert.equal(result.offers[0].price,3155);
      assert.equal(calls.filter(([r])=>r==='floor/ai-amazon').length,1);
      assert.ok(calls.some(([,p])=>p.q) && calls.some(([,p])=>p.upc));
    }
  });
  await test('A PriceCharting hint cannot bypass platform, edition, import or identity review and may be absent or stale', async () => {
    const p={...product,'product-name':'Dragon Quest I & II HD-2D Remake','console-name':'Nintendo Switch',asin:'B0F2NZ8LKV'};
    const name=p['product-name'];
    for(const [title,system,decision] of [[name+' (NSW)','Nintendo Switch 2','match'],[name+' (NSW)','Nintendo Switch','mismatch'],
      [name+' PAL (NSW)','Nintendo Switch','match'],[name+' Collector’s Edition (NSW)','Nintendo Switch','match']]) {
      const c=candidate(p.asin,title,[system]);
      const e=engine(async (r,args)=>r==='amazon/catalog'?{candidates:args.asin?[c]:[]}:r==='floor/ai-amazon'
        ?{decision,source:'image',coverPlatform:'Nintendo Switch'}:offer(c,3155));
      e.run('floorAiSet=true');
      assert.equal((await e.fetch(p,'cib')).found,false,title+' '+system+' '+decision);
    }
    for(const mode of ['absent','malformed','stale','unrelated','duplicate']) {
      const valid=candidate('B000000228',name,['Nintendo Switch']);
      let requests=0, offers=0;
      const e=engine(async (route,args)=>{
        if(route==='amazon/catalog'){
          if(args.asin){
            requests++;
            if(mode==='stale')throw Error('missing');
            return {candidates:[mode==='duplicate'?valid:candidate('B000000277',name,['Nintendo Switch'])]};
          }
          return {candidates:args.q?[valid]:[]};
        }
        offers++;
        return offer(valid,3500);
      });
      const x=await e.fetch({...p,asin:mode==='absent'?undefined:mode==='malformed'?'bad/asin':mode==='duplicate'?valid.asin:p.asin},'cib');
      assert.equal(x.asin,valid.asin,mode);
      assert.equal(requests,['absent','malformed'].includes(mode)?0:1);
      assert.equal(offers,2);
      assert.ok(!x.incomplete,mode);
    }
  });
  await test('Resuming a cancelled catalog scan keeps supported conflicts and rechecks unclear evidence', async () => {
    for (const decision of ['mismatch','unclear']) {
      const item={...candidate('B000000981'),photos:[]};
      const backup={...candidate('B000000982'),photos:['backup']};
      let resumed=false,cancelled=false,checks=0;
      const e=engine(async(route,params)=>{
        if(route==='amazon/catalog') {
          if(params.upc)return {candidates:[item]};
          if(/renewed/i.test(params.q))return {candidates:[]};
          if(!resumed)throw Error('interrupted page');
          return {candidates:[{...item,photos:['recovered']},backup]};
        }
        if(route==='floor/ai-amazon') {
          if(params.asin===item.asin)checks++;
          if(!resumed)return {decision,source:decision==='mismatch'?'description':'none',evidence:decision==='mismatch'?'Japanese import':''};
          return {decision:'match',source:'image',coverPlatform:'Super Nintendo',evidence:'Final Fight'};
        }
        assert.equal(route,'amazon/offers');
        return params.asin===item.asin?offer(item,1999):offer(backup,3199);
      });
      e.ctx.cancel=()=>{cancelled=true};
      e.ctx.cancelled=()=>cancelled;
      const scan=()=>e.run('floorAiSet=true;fetchFloorAmazonRetry(product,"cib",{request,cancelled,pause:async()=>cancel()})');
      assert.equal((await scan()).error,'interrupted page');
      assert.equal(checks,1);
      resumed=true;cancelled=false;
      const result=await scan();
      assert.equal(result.asin,decision==='mismatch'?backup.asin:item.asin);
      assert.equal(checks,decision==='mismatch'?1:2);
      assert.equal(e.run('floorAmazonProgress.size'),0);
      e.run('floorAmazonCache.clear()');
      assert.equal((await scan()).asin,item.asin,'A fresh search reviews the item independently');
    }
  });

  await test('A later conflicting catalog read invalidates only the older matching product on rescan', async () => {
    for (const changed of ['same','edition','region','platform','price','sparse']) {
      const a = candidate('B000000971'), b = candidate('B000000972');
      const peer = { ...product, id:'2' };
      let requests = 0, current = a, price = 1999;
      const e = engine(async (route, params) => {
        requests++;
        if (route === 'amazon/catalog') return { candidates:[current,b] };
        return params.asin === b.asin ? offer(b,3999) : offer(current,price);
      });
      const read = async p => (await e.fetch(p,'cib')).offers[0].price;
      assert.equal(await read(product),1999);
      if (changed === 'edition') current = { ...a, title:'Final Fight Deluxe Edition' };
      if (changed === 'region') current = { ...a, regionDetails:['Japanese import NTSC-J'] };
      if (changed === 'platform') current = { ...a, platforms:['Nintendo DS'] };
      if (changed === 'price') price = 2999;
      if (changed === 'sparse') current = { ...a, title:'' };
      const replacement = ['edition','region','platform','sparse'].includes(changed) ? 3999 : price;
      assert.equal(await read(peer),replacement,changed);
      const before = requests, reuse = ['same','sparse'].includes(changed);
      assert.equal(await read(product),reuse ? 1999 : replacement,changed);
      assert.equal(requests === before,reuse,changed);
      const after = requests;
      assert.equal(await read(peer),replacement);
      assert.equal(requests,after);
    }
  });
  await test('Amazon checks the platform separately when the exact title contains another system name', async () => {
    for(const name of ['Wii Party U','Wii Fit U','Wii Sports Club']){
      const e=engine();
      e.ctx.p={'product-name':name,'console-name':'Wii U'};
      const check=(title,platforms,cover='Wii U')=>{
        e.ctx.item={title,platforms,found:true,amazonIdentity:{decision:'match',source:'image',coverPlatform:cover}};
        return e.run('floorAmazonMismatch({product:p,condition:"cib",amazon:item})');
      };
      assert.equal(check(name,['Wii U']),null);
      assert.equal(check(name+' - Wii U',['Wii U']),null);
      const gamecube={'product-name':name,'console-name':'Gamecube'};
      e.ctx.p=gamecube;
      assert.ok(check(name,['Gamecube'],'Gamecube'),'Unrelated consoles must still conflict');
      e.ctx.p={'product-name':name,'console-name':'Wii U'};
      for(const reason of [check(name,['Wii']),check(name,['Wii','Wii U']),check(name,['Wii U'],'Wii'),check(name+' - Wii',['Wii U']),check(name+' Deluxe Edition',['Wii U'])])
        assert.ok(reason,name);
    }
  });
  await test('A missing platform field needs the same full quote as a neutral one for title-only matches', async () => {
    for(const [name,short,system] of [['NCAA Football 2006','NCAA Football 06','Playstation 2'],
                                     ['Madden NFL 25','Madden 25','Playstation 5']]){
      const p={id:'31','product-name':name,'console-name':system,'cib-price':2199};
      for(const platforms of [[],['No Operating System']]) {
        const title=short+' - '+system;
        const a=candidate('B000003201',title,platforms),b={...a,asin:'B000003202'};
        const checked=[];
        const e=engine(async(route,q)=>{
          const item=q.asin===b.asin?b:a;
          if(route==='amazon/catalog')return {candidates:[a,b]};
          if(route==='floor/ai-amazon'){
            checked.push(q.asin);
            return {decision:'match',source:'title',evidence:item===a?short:title};
          }
          return offer(item,item===a?999:3499);
        });
        e.run('floorAiSet=true');
        for(let i=0;i<2;i++)assert.equal((await e.fetch(p,'cib')).references.used?.asin,b.asin,name);
        assert.deepEqual(checked.sort(),[a.asin,b.asin]);
      }
    }
  });
  await test('A cover cannot select between unrelated platforms in the same Amazon title', async () => {
    const e=engine();
    for(const [name,system,suffix,allowed] of [
      ['Starcraft 64','Nintendo 64','Nintendo 64 / Xbox One',false],
      ['Endless Ocean','Wii','Wii / PlayStation 4',false],
      ['Jurassic World Evolution','Playstation 4','PS4 with PS5 upgrade',true],
      ['Halo Infinite','Xbox Series X','Xbox One / Xbox Series X',true],
      ['Halo Infinite','Xbox Series X','Xbox One & Series X',true],
      ['Halo Infinite','Xbox Series X','Xbox One and Series X',true],
      ['Halo Infinite','Xbox Series X','Xbox One & Series X / PS5',false],
      ['Mario Kart Wii','Wii','Wii compatible with Wii U',true]
    ]){
      e.ctx.scan={product:{'product-name':name,'console-name':system},condition:'cib',
        amazon:{found:true,title:name+' - '+suffix,platforms:['No Operating System'],
          amazonIdentity:{decision:'match',source:'image',coverPlatform:system}}};
      assert.equal(!e.run('floorAmazonMismatch(scan)'),allowed,name);
    }
  });
  await test('Neutral platforms with a system inside the title reach identity review before pricing', async () => {
    for (const name of ['Wii Party U','Wii Sports Club','Wii Fit U']) {
      for (const mode of ['cover','full','short','wrong','mixed','missing','unclear']) {
        const p={id:'31','product-name':name,'console-name':'Wii U','cib-price':2499};
        const title=name+(['full','short'].includes(mode)?' - Nintendo Wii U':mode==='mixed'?' - Wii U / Xbox One':'');
        const item=candidate('B000001131',title,['No Operating System']);
        let checked=0;
        const e=engine(async(route,x)=>{
          if(route==='amazon/catalog')return {candidates:[item]};
          if(route==='floor/ai-amazon'){
            checked++;
            if(['full','short'].includes(mode))return {decision:'match',source:'title',evidence:mode==='short'?name:title};
            return {decision:mode==='unclear'?'unclear':'match',source:'image',
              coverPlatform:mode==='wrong'?'Wii':mode==='missing'?'':'Wii U'};
          }
          return offer(item,3499);
        });
        e.run('floorAiSet=true');
        const r=await e.fetch(p,'cib');
        assert.equal(r.references.used?.asin||null,['full','cover'].includes(mode)?item.asin:null,name+' '+mode);
        assert.equal(checked,mode==='mixed'?0:1);
      }
    }
  });
  await test('Pre-played software can supply Loose Used offers without qualifying for New or CIB', async () => {
    for (const [name, system, title] of [
      ['Kirby and the Amazing Mirror','GameBoy Advance','Kirby The Amazing Mirror (Gameboy Advance) (Pre-Played - Game Only)'],
      ['Metroid Fusion','GameBoy Advance','Metroid Fusion (Preplayed - Cart Only)'],
      ['Super Mario Land','GameBoy','Super Mario Land Pre Played - Cartridge Only'],
      ['Pokemon Crystal','GameBoy Color','Pokemon Crystal (Game Only)'],
      ['Kirby Mass Attack','Nintendo DS','Kirby Mass Attack Pre-Owned - Game Card Only'],
      ['Animal Crossing New Leaf','Nintendo 3DS','Animal Crossing New Leaf (Pre-Played - Game Only)'],
      ['Persona 4 Golden','Playstation Vita','Persona 4 Golden Used - Card Only'],
      ['Final Fantasy X','Playstation 2','Final Fantasy X (Pre-Played - Disc Only)']
    ]) {
      const p = {id:'1','product-name':name,'console-name':system};
      const item = candidate('B000000963',title,[system]), calls = [];
      const e = engine(async (route,x) => {
        if (route === 'amazon/catalog') return {candidates:[item]};
        if (route === 'floor/ai-amazon') return {decision:'match',source:'image',coverPlatform:system};
        calls.push(x.cond);
        return {...offer(item,1000),offers:x.cond === 'new' ? [{price:1000,sub:'new'}] :
          [{price:7997,sub:'very_good'},{price:6920,sub:'acceptable'},{price:7952,sub:'very_good'}]};
      });
      e.run('floorAiSet=true');
      e.ctx.a = await e.fetch(p,'loose');
      assert.equal(e.run('floorAmazonLowest({product:p,condition,amazon:a})'),6920,title);
      assert.equal(e.ctx.a.references.new,null,title);
      assert.deepEqual(calls,['used'],title);
      for (const grade of ['cib','new']) assert.equal((await e.fetch(p,grade)).found,false,title);
    }
  });
  await test('Catalog usage labels survive shorter offer titles and never establish game identity', async () => {
    const p = {id:'1','product-name':'Metroid Fusion','console-name':'GameBoy Advance'};
    const plain = candidate('B000000964','Metroid Fusion',['Game Boy Advance']);
    const lookup = async (title, condition, platforms=plain.platforms) => {
      const e = engine(async (route,x) => route === 'amazon/catalog'
        ? {candidates:[{...plain,title,platforms}]} : offer(plain,x.cond === 'new' ? 1000 : 4000));
      return e.fetch(p,condition);
    };
    for (const label of ['Pre-Played','Pre Played','Preplayed','Pre-Owned','Used']) {
      const title = plain.title+' ('+label+')';
      for (const grade of ['loose','cib']) assert.equal((await lookup(title,grade)).offers[0].price,4000,title);
      assert.equal((await lookup(title,'new')).found,false,title);
    }
    for (const title of ['Metroid Zero Mission','Metroid Fusion Box Only','Metroid Fusion Reproduction',
      'Metroid Fusion Disc Only','Metroid Fusion Download Code Only','Metroid Fusion + Mario Bundle'])
      assert.equal((await lookup(title+' (Pre-Played - Game Only)','loose')).found,false,title);
    assert.equal((await lookup('Metroid Fusion (Pre-Played - Game Only)','loose',['Nintendo DS'])).found,false);
  });
  await test('Late game-only evidence removes just that listing’s New reference', async () => {
    const a = candidate('B000000965'), b = candidate('B000000966');
    const e = engine(async (route,x) => {
      if (route === 'amazon/catalog') return x.pageToken
        ? {candidates:[{...a,title:a.title+' (Pre-Played - Game Only)'}]}
        : {candidates:[a,b],more:true,nextToken:'next'};
      if (x.asin === a.asin) return offer(a,x.cond === 'used' ? 4000 : 1000);
      return offer(b,x.cond === 'used' ? 6000 : 5000);
    });
    const result = await e.fetch();
    assert.equal(result.references.new.asin,b.asin);
    assert.equal(result.references.used.asin,a.asin);
    assert.equal(result.offers[0].price,4000);
  });
  await test('Catalog Game Only qualifiers do not discard valid Amazon references for separate software', async () => {
    for(const [name,platform] of [['DJ Hero','Playstation 3'],['Donkey Konga','Gamecube']]){
      const title=name+' (Game Only)', p={...product,'product-name':title,'console-name':platform};
      const item=candidate('B000000962',title,[platform]);
      const e=engine(async(route,x)=>route==='amazon/catalog'?{candidates:[item]}:offer(item,1299));
      for (const condition of ['new','cib'])assert.equal((await e.fetch(p,condition)).asin,item.asin);
      for(const bad of [title+' Disc Only',title+' with DJ Turntable',title+' Bundle',title+' No Case']){
        e.ctx.bad={...item,found:true,title:bad,newReference:true};
        assert.ok(e.run('floorAmazonMismatch({product:p,condition:"cib",amazon:bad})'),bad);
      }
    }
  });
  await test('Two interrupted scans retain only the newer conflicting offer', async () => {
    for (const late of [false,true]) for (const amount of [1999,2999]) {
      const a=candidate('B000000901'), b=candidate('B000000902'), peer={...product,id:'2'};
      let stage=0,release,reads=0;
      const gate=new Promise(r=>{release=r;});
      const e=engine(async(route,x)=>{
        if(route==='amazon/catalog')return {candidates:/renewed/i.test(x.q)?[]:[a,b]};
        if(x.asin===b.asin && x.cond==='new' && stage<2){
          if(!stage && late)await gate;
          throw Error('interrupted offer');
        }
        if(x.asin===a.asin)reads++;
        return x.asin===a.asin?offer(a,stage?amount:1999):offer(b,3999);
      });
      const pending=e.fetch(product,'cib');
      if(late)await new Promise(r=>setImmediate(r));
      else await pending;
      stage=1;
      assert.ok((await e.fetch(peer,'cib')).incomplete);
      release();
      assert.ok((await pending).incomplete);
      stage=2;
      assert.equal((await e.fetch(product,'cib')).offers[0].price,amount);
      assert.equal((await e.fetch(peer,'cib')).offers[0].price,amount);
      assert.equal(reads,amount===1999?4:6);
    }
  });
  await test('An older failed offer cannot restore stale progress over a later completed scan', async () => {
    const a = candidate('B000000981'), b = candidate('B000000982');
    for (const late of [false,true]) {
      const peer = { ...product, id:'2' };
      let old = true, release, calls = 0;
      const gate = new Promise(resolve => {release=resolve;});
      const e = engine(async (route, params) => {
        calls++;
        if (route === 'amazon/catalog') return {candidates:/renewed/i.test(params.q) ? [] : [a,b]};
        if (old && params.asin===b.asin && params.cond==='new') {
          if (late) await gate;
          throw Error('temporary failure');
        }
        return params.asin===a.asin ? offer(a,old?1999:2999) : offer(b,3999);
      });
      const pending = e.fetch(product,'cib');
      if (late) await new Promise(r=>setImmediate(r));
      else await pending;
      old=false;
      const newer=await e.fetch(peer,'cib');
      assert.equal(newer.offers[0].price,2999);
      release();
      assert.ok((await pending).incomplete);
      assert.equal((await e.fetch(product,'cib')).offers[0].price,2999);
      const after=calls;
      assert.equal((await e.fetch(peer,'cib')).offers[0].price,2999);
      assert.equal(calls,after);
    }
  });
  await test('Standalone Amazon guides cannot displace real hardware, even with a matching barcode or platform', async () => {
    const system = 'Nintendo Switch 2';
    const p = { ...product, 'product-name':system+' Console', 'console-name':system, genre:'Systems', 'cib-price':44750 };
    const book = candidate('B0HS87YVPB', 'Nintendo Switch 2 latest user guide: Learn to Set Up, Play Games, Explore Hidden Features, and Get the Best from Your Console', [system]);
    const consoleItem = candidate('B0F3GWXLTS', 'Nintendo Switch 2 Console', [system]);
    const requests = [];
    const e = engine(async (route, params) => {
      if (route === 'amazon/catalog') return { candidates:params.upc ? [book] : [book,consoleItem] };
      requests.push(params.asin);
      return params.asin === book.asin ? offer(book,1299) : offer(consoleItem,params.cond === 'new' ? 49999 : 47405);
    });
    const match = await e.fetch(p,'cib');
    assert.ok(!requests.includes(book.asin), 'skip guide before requesting any offers');
    assert.equal(match.references.new.asin,consoleItem.asin);
    assert.equal(match.asin,consoleItem.asin);
    assert.match(match.rejected.find(row => row.asin === book.asin).reason,/guide/i);
    for (const [name,platform,title] of [
      ['PlayStation 5 Console','PlayStation 5',"PlayStation 5 Console Owner's Manual"],
      ['Xbox Series X Console','Xbox Series X','Complete Beginners Guide to the Xbox Series X Console'],
      ['Final Fight','Super Nintendo','Final Fight User Handbook for Super Nintendo']
    ]) {
      e.ctx.target = { 'product-name':name, 'console-name':platform };
      e.ctx.listing = { ...offer(candidate('B000000014',title,[platform]),1299),amazonIdentity:{decision:'match'} };
      assert.match(e.run("floorAmazonMismatch({product:target,condition:'new',amazon:listing})"),/guide/i);
      assert.equal(e.run("floorAmazonLowest({product:target,condition:'new',amazon:listing})"),null);
    }
    for (const title of ['Nintendo Switch 2 Console with Quick Start Guide','Nintendo Switch 2 Console - Includes User Manual']) {
      e.ctx.item = { ...consoleItem,title };
      assert.equal(e.run("floorAmazonCandidateMismatch(item,p,'cib',true)"),null);
    }
  });
  await test('Amazon console searches reject docks and compatibility accessories, preserving equipment included with a console', async () => {
    const system = 'Nintendo Switch 2';
    const p = { ...product, 'product-name':system+' Console', 'console-name':system, genre:'Systems' };
    const dock = candidate('B0FK4HBY3N','HEIYING Switch Charging Dock for Nintendo Switch 2/Lite/OLED Console',[system]);
    const real = candidate('B0F3GWXLTS','Nintendo Switch 2 Console with Dock and Joy-Con 2',[system]);
    const requested = [];
    const e = engine(async (route,params) => {
      if (route === 'amazon/catalog') return {candidates:[dock,real]};
      requested.push(params.asin);
      return offer(params.asin === dock.asin ? dock : real,params.asin === dock.asin ? 1699 : 47405);
    });
    const result = await e.fetch(p,'cib');
    assert.equal(result.references.new.asin,real.asin);
    assert.ok(!requested.includes(dock.asin));
    for (const [platform,title] of [
      ['PlayStation 5','PlayStation 5 Console Vertical Stand with Cooling Fan'],
      ['Xbox Series X','Wall Mount for Xbox Series X Console'],
      ['Nintendo Switch 2','Nintendo Switch 2 Console Carry Bag'],
      ['Nintendo Switch 2','Travel Kit Compatible with Nintendo Switch 2 Console']
    ]) {
      e.ctx.target = { 'product-name':platform+' Console', 'console-name':platform };
      e.ctx.item = offer(candidate('B000000014',title,[platform]),1699);
      assert.match(e.run("floorAmazonMismatch({product:target,condition:'new',amazon:item})"),/accessory/i);
    }
    assert.equal(e.run("floorAmazonConsoleAccessory('Nintendo Switch 2 Dock',{'product-name':'Nintendo Switch 2 Dock','console-name':'Nintendo Switch 2'})"),false);
  });
  await test('Independent Amazon searches and checked images survive a different failed lookup without pricing partial results', async()=>{
    for(const [name,system] of [['Pikmin 1 + 2','Nintendo Switch'],['Eternal Sonata','Xbox 360'],
      ['Freedom Wars','Playstation Vita'],['Folklore','Playstation 3']]) {
      const p={...product,id:'13','product-name':name,'console-name':system,'cib-price':4600};
      const right=candidate('B000000003',name,[system]), wrong=candidate('B000000004',name,[system]);
      for(const scenario of ['barcode','recovered','identity','newdata']){
        const reads=new Map(), completed={};
        let barcode=0;
        const e=engine(async(route,x)=>{
          const key=JSON.stringify([route,x]);
          reads.set(key,(reads.get(key)||0)+1);
          if(route==='amazon/catalog'){
            if(x.upc){
              barcode++;
              if(scenario==='barcode' || scenario==='recovered' && barcode===1) throw Error('Catalog offline');
            }
            return {candidates:x.q?.includes('renewed')?[]:[right,wrong]};
          }
          if(route==='floor/ai-amazon'){
            if(x.asin===wrong.asin && scenario==='identity') throw Error('Timeout');
            return {decision:x.asin===wrong.asin?'mismatch':'match',source:'image',coverPlatform:system};
          }
          if(scenario==='newdata' && x.cond==='new')throw Error('New offer error');
          return offer(x.asin===wrong.asin?wrong:right,x.asin===wrong.asin?1100:4200);
        });
        e.ctx.p=p;
        e.ctx.condition=scenario==='newdata'?'new':'cib';
        e.ctx.done=(part,r)=>completed[part]=r;
        e.run('floorAiSet=true;amazonSet=true');
        const r=e.ctx.answer=await e.run('fetchFloorAmazonRetry(p,condition,{request,pause:async()=>{},onComplete:done})');
        const ref=e.ctx.ref=completed[scenario==='newdata'?'cib':'own'];
        assert.equal(ref.asin,right.asin,name+' '+scenario);
        assert.equal(ref.amazonIdentity.decision,'match');
        assert.equal(!!ref.incomplete,scenario!=='recovered');
        assert.equal(e.run('floorAmazonLowest({product:p,condition:"cib",amazon:ref})'),scenario==='recovered'?4200:null);
        assert.equal(e.run('floorAmazonLowest({product:p,condition:"cib",amazon:ref},true)'),4200);
        assert.equal(barcode,['recovered','barcode'].includes(scenario)?2:1);
        if (scenario==='newdata') {
          assert.equal(r.error,'New offer error');
          assert.equal(r.cibComparison.asin,right.asin);
          assert.equal(r.cibComparison.incomplete,true);
        } else {
          assert.equal(r.asin,right.asin);
          assert.equal(e.run('floorAmazonLowest({product:p,condition,amazon:answer})'),scenario==='barcode'?null:4200);
        }
        for(const [key,n] of reads) {
          const [route,params]=JSON.parse(key);
          if(route==='floor/ai-amazon')assert.equal(n,scenario==='identity'&&params.asin===wrong.asin?2:1);
          if(route==='amazon/offers')assert.equal(n,scenario==='newdata'&&params.cond==='new'?2:1);
          if(route==='amazon/catalog'&&params.q)assert.equal(n,1);
        }
      }
    }
  });
  await test('Multiple catalog fields cannot hide a contradictory regional rating or create a false import', async () => {
    for(const [name,system] of [['Pikmin 1 + 2','Nintendo Switch'],['Mario Party 9','Wii'],['Ys Seven','PSP'],['Grandia II','Sega Dreamcast']]) {
      const p={'product-name':name,'console-name':system,upc:'123456789012'};
      const e=engine(async()=>{throw Error('No network');});
      e.ctx.p=p;
      const check=(details,suffix='')=>{
        e.ctx.entry={...candidate('B000000250',name+' - '+system+suffix,[system]),barcodes:[p.upc],
          regionDetails:details,amazonIdentity:{decision:'match',source:'image',coverPlatform:system}};
        return e.run("floorAmazonCandidateMismatch(entry,p,'cib',true)");
      };
      for(const key of ['CERO A','Rating: CERO B','Age rating: USK 16','PEGI 7+','Region: Japan','EU Version','Japanese packaging','PAL','Imported from Japan'])
        assert.ok(check(['A classic adventure',key,'1 player']),name+' '+key);
      assert.ok(check([], ' CERO A'));
      assert.equal(check(['Made in Japan','Ships from Japan','Region: North America','Japanese audio','Compare PEGI ratings online']),null,name);
    }
  });

  await test('Concrete package and rating conflicts beat positive image decisions and matching barcodes', async () => {
    for (const [name,system,wrong] of [
      ['Pikmin 1 + 2','Nintendo Switch','Switch 2'],
      ['Kirby Air Riders','Nintendo Switch 2','Nintendo Switch'],
      ['Dead Space 2','Xbox 360','Xbox One'],
      ["Demon's Souls",'PlayStation 5','PlayStation 3'],
      ['Super Mario 3D Land','Nintendo 3DS','Nintendo DS']
    ]) {
      const p={id:'650','product-name':name,'console-name':system,upc:'123456789012','cib-price':4600};
      const e=engine(async ()=>{throw Error('No network');});
      e.ctx.p=p;
      const good={...candidate('B000000250',name+' - '+system,[system]),barcodes:[p.upc],
        amazonIdentity:{decision:'match',source:'image',coverPlatform:system}};
      const issue=(detail,condition='cib')=>{
        e.ctx.item={...offer(good,2300),regionDetails:[detail]};
        e.ctx.kind=condition;
        return e.run('floorAmazonMismatch({amazon:item,product:p,condition:kind})');
      };
      for (const detail of ['No game included.','This listing is for the case only.','Case and manual only',
        'Replacement case for '+system,'Digital code only.','Code in a box.','No physical disc included.',
        'Rating not shown. PEGI rated.','CERO A','Age rating: USK 16','Platform: '+wrong]) {
        for (const cond of ['new','loose','cib']) assert.ok(issue(detail,cond),name+' '+detail+' '+cond);
      }
      for (const detail of ['For Game Disc(s) only.', 'No case or manual.', 'Game disc only, comes in a generic case.','Cartridge only - without the box']) {
        assert.match(issue(detail), /incomplete/,detail);
        assert.equal(issue(detail,'loose'),null,detail);
      }
      for (const detail of ['Platform: '+system,'Not a download code.','If the game is missing the original case, contact support.',
        'Game-Key Card. Internet connection required to download the game.', 'Includes a bonus download code.',
        'For fans of '+wrong,'The game uses a digital map.','Not a replacement case.','Compare PEGI ratings online.'])
        assert.equal(issue(detail),null,name+' '+detail);
    }
  });
  await test('An offer with changed bullet points cannot win while another ASIN is still under review', async () => {
    for (const [name,system] of [['Pikmin 1 + 2','Nintendo Switch'],['Dead Space 2','Xbox 360']]) {
      const p={id:'653','product-name':name,'console-name':system,'cib-price':3900};
      const items=['B000000268','B000000269','B000000270'].map(asin=>candidate(asin,name+' - '+system,[system]));
      items[0].regionDetails=['Case only.'];
      const checks=[];
      const e=engine(async (route,params)=>{
        if (route==='amazon/catalog') return {candidates:items};
        const n=items.findIndex(c=>c.asin===params.asin);
        assert.notEqual(n,0);
        if (route==='floor/ai-amazon') {
          checks.push(n);
          await new Promise(resolve=>setTimeout(resolve,10));
          return {decision:'match',source:'image',coverPlatform:system,evidence:'Exact cover'};
        }
        return n===1 ? offer({...items[n],regionDetails:['Download code only.']},900) : offer(items[n],3900);
      });
      e.run('floorAiSet=true');
      const result=await e.fetch(p,'cib');
      assert.equal(result.asin,items[2].asin,name);
      assert.deepEqual(checks,[2]);
      for (const item of items.slice(0,2)) assert.ok(result.rejected.some(r=>r.asin===item.asin));
    }
  });
  await test('A loose-only ASIN can reach used offers but never its sealed reference', async () => {
    const item={...candidate('B000000262','Dead Space 2',['Xbox 360']),regionDetails:['For Game Disc(s) only.']};
    const p={id:'662','product-name':'Dead Space 2','console-name':'Xbox 360','loose-price':1800};
    const e=engine(async (route,params)=>route==='amazon/catalog'?{candidates:[item]}:offer(item,params.cond==='new'?500:1800));
    const chosen=await e.fetch(p,'loose');
    assert.equal(chosen.asin,item.asin);
    assert.equal(chosen.offerCondition,'used');
    assert.ok(chosen.rejected.some(r=>/incomplete/.test(r.reason)));
    assert.equal((await e.fetch(p,'cib')).found,false);
  });
  await test('Year and condition words never turn a platform into its successor, including after title review', async()=>{
    const e=engine();
    for(const [name,system,label,other] of [
      ['Pikmin 1 + 2','Nintendo Switch','Nintendo Switch 2023','Nintendo Switch 2'],
      ['Metroid Dread','Nintendo Switch','Switch 2021','Nintendo Switch 2'],
      ['Fortune Street','Wii','Nintendo Wii USA','Wii U'],
      ['Rhythm Heaven Fever','Wii','Wii Used','Wii U'],
      ['Final Fantasy IX','Playstation','PlayStation 2000','Playstation 4']
    ]) {
      const title=name+' '+label;
      for(const wanted of [system,other]) {
        e.ctx.target={'product-name':name,'console-name':wanted};
        e.ctx.sale={title};
        e.ctx.item={...candidate('B000000200',title,[wanted]),found:true,amazonIdentity:{decision:'match',source:'image',coverPlatform:wanted}};
        assert.equal(e.run('floorAmazonPlatformConfirmed(sale,target)'),wanted===system,title);
        assert.equal(e.run('!floorSaleListingMismatch(sale,target,sale.title,true)'),wanted===system,title);
        assert.equal(e.run('!floorAmazonMismatch({product:target,condition:"cib",amazon:item})'),wanted===system,title);
        e.ctx.item.title=name;
        e.ctx.item.regionDetails=['Platform: '+label];
        assert.equal(e.run('!floorAmazonMismatch({product:target,condition:"cib",amazon:item})'),wanted===system,title);
      }
    }
  });
  await test('Amazon Used, New and Renewed references each require their own catalog item decision', async()=>{
    for(const [name,system,wrong] of [
      ['Pikmin 1 + 2','Nintendo Switch','Switch 2'],['Fortune Street','Wii','WiiU'],
      ['Lost Odyssey','Xbox 360','XboxOne'],['Rare Replay','Xbox One','XB360']
    ]) {
      const p={id:'491','product-name':name,'console-name':system,'cib-price':3800};
      const used=candidate('B000000201',name,[system]),fresh=candidate('B000000202',name,[system]);
      const renewed=candidate('B000000203',name+' (Renewed)',[system]);
      const conflict=candidate('B000000204',name+' (Renewed)',[system]);
      const reads=[];
      const e=engine(async(route,x)=>{
        if(route==='amazon/catalog')return {candidates:x.q?.endsWith('renewed')?[renewed,conflict]:[fresh,used]};
        const item=[used,fresh,renewed,conflict].find(v=>v.asin===x.asin);
        if(route==='floor/ai-amazon') {
          reads.push(x.asin);
          return {decision:'match',source:'image',coverPlatform:item===conflict?wrong:system,evidence:'Catalog cover'};
        }
        const amount=item===used?(x.cond==='used'?4300:null):item===fresh?(x.cond==='new'?3900:null):item===renewed?3100:600;
        return {...offer(item,amount),condition:x.cond==='new'?'New':'Used'};
      });
      e.run('floorAiSet=true');
      const result=await e.fetch(p,'cib');
      assert.deepEqual(reads.sort(),[used.asin,fresh.asin,renewed.asin,conflict.asin],name);
      assert.equal(result.references.used.asin,used.asin);
      assert.equal(result.references.new.asin,fresh.asin);
      assert.equal(result.references.renewed.asin,renewed.asin);
      assert.equal(result.asin,renewed.asin);
      assert.ok(result.rejected.some(r=>r.asin===conflict.asin && r.aiIdentity));
    }
  });
  await test('Compact platform labels can reach the right Amazon offer but not a different system or guide', async () => {
    for (const [name,system,alias,other] of [
      ['Kameo Elements of Power','Xbox 360','Xbox360','XB1'],
      ['Lost Odyssey','Xbox 360','X360','Xbox'],
      ['Dead Space 2','Xbox 360','XB360','XboxOne'],
      ['Sunset Overdrive','Xbox One','XboxOne','X360'],
      ['Rare Replay','Xbox One','XB1','XB360'],
      ['Splatoon','Wii U','Nintendo WiiU','Nintendo Wii'],
      ['Rhythm Heaven Fever','Wii','Wii','WiiU'],
      ['Sonic Rush','Nintendo DS','NDS','Nintendo3DS'],
      ['Diddy Kong Racing DS','Nintendo DS','NintendoDS','N3DS'],
      ['Kid Icarus Uprising','Nintendo 3DS','N3DS','NDS'],
      ['Pikmin 2','Gamecube','GCN','Wii'],
      ['F-Zero GX','Gamecube','Game Cube','NintendoSwitch'],
      ['Persona 5 Royal','Playstation 4','PlayStation4','PlayStation5'],
      ['Super Mario Odyssey','Nintendo Switch','NintendoSwitch','Switch2'],
      ['Donkey Kong Bananza','Nintendo Switch 2','Switch2','NintendoSwitch']
    ]) {
      const p={id:'63','product-name':name,'console-name':system,'cib-price':2900};
      const good=candidate('B000000251',name+' - '+alias,[alias]);
      const wrong=candidate('B000000252',name+' - '+other,[other]);
      const guide=candidate('B000000253',name+' Official Strategy Guide '+alias,[alias]);
      const badCover=candidate('B000000254',name+' - '+alias,[alias]);
      const checked=[];
      const e=engine(async(route,params)=>{
        if (route==='amazon/catalog') return {candidates:[wrong,guide,badCover,good]};
        const item=[good,wrong,guide,badCover].find(o=>o.asin===params.asin);
        if (route==='floor/ai-amazon') {
          checked.push(item.asin);
          return {decision:'match',source:'image',coverPlatform:item===badCover?other:system,evidence:'Title and platform on case'};
        }
        return offer(item,item===good?3200:1200);
      });
      e.run('floorAiSet=true');
      const result=await e.fetch(p,'cib');
      assert.equal(result.asin,good.asin,name);
      assert.deepEqual(checked.sort(),[good.asin,badCover.asin]);
      assert.ok(result.rejected.some(r=>r.asin===badCover.asin),name);
    }
  });
  await test('keep exact full-title proof with a neutral platform and reject contradictory images or unconfirmed saved offers', async () => {
    for (const [name,system,label,wrong] of [
      ['Pikmin 1 + 2','Nintendo Switch','Nintendo Switch','Wii U'],
      ['Ratchet and Clank: Rift Apart','Playstation 5','PlayStation 5','PS4'],
      ['Crash Bandicoot N. Sane Trilogy','Xbox One','Xbox One','Xbox 360'],
    ]) {
      const p = {'product-name':name, 'console-name':system, 'cib-price':4600, id:'42'};
      const title = name+' - '+label;
      const items = [
        candidate('B000000031',title,[system]),
        candidate('B000000032',title,['No Operating System']),
        candidate('B000000033',title,[wrong]),
        candidate('B000000034',title,['No Operating System']),
        candidate('B000000035',title+' + Splatoon 3',[system]),
      ];
      const checks = [];
      const e=engine(async (route,params) => {
        if (route==='amazon/catalog') return {candidates:items};
        const n = items.findIndex(c=>c.asin===params.asin);
        if (route==='floor/ai-amazon') {
          checks.push(n);
          if (n===0) return {decision:'match',source:'image',evidence:'Cover conflict',coverPlatform:wrong};
          return {decision:'match',source:'title',evidence:n===1 ? title : name};
        }
        return offer(items[n],n===1 ? 4000 : 900);
      });
      e.run('floorAiSet = true');
      const result = await e.fetch(p,'cib');
      assert.equal(result.asin,items[1].asin,name);
      assert.equal(result.references.used.asin,items[1].asin);
      assert.deepEqual(checks.sort(),[0,1,3]);
      for (const decision of ['unclear','unavailable','mismatch']) {
        e.ctx.saved={product:p,condition:'cib',amazon:{...offer(items[0],900),amazonIdentity:{decision}}};
        assert.equal(e.run('floorAmazonLowest(saved)'),null);
      }
      const mixed = title+' / '+wrong;
      e.ctx.mixed={product:p,condition:'cib',amazon:{...offer(items[1],900),title:mixed,amazonIdentity:{decision:'match',source:'title',evidence:mixed}}};
      assert.ok(e.run('floorAmazonMismatch(mixed)'));
    }
  });
  await test('Vita spacing aliases work for regular titles without promoting PSP or PS4', async () => {
    const e=engine(async()=>{throw Error('No network');});
    for (const [name,platform,wrong] of [['Gravity Rush','PS Vita','PS4'],['Muramasa Rebirth','PSVita','PSP'],
      ['Uncharted Golden Abyss','Sony PS Vita','PlayStation 3'],['Tearaway','PlayStation Vita','PS4'],['Ridge Racer','PS Vita','PSP']]) {
      e.ctx.p={'product-name':name,'console-name':'Playstation Vita'};
      e.ctx.entry=candidate('B000000020',name+' - '+platform,[platform]);
      assert.equal(e.run('floorAmazonCandidateMismatch(entry,p,"cib",true)'),null,name);
      assert.equal(e.run('floorSaleListingMismatch(entry,p)'),null,name);
      e.ctx.entry.title=name+' - '+wrong;
      assert.ok(e.run('floorAmazonCandidateMismatch(entry,p,"cib",true)'),wrong);
      assert.ok(e.run('floorSaleListingMismatch(entry,p)'),wrong);
    }
  });
  await test('Region-free and English packaging can still be a non-US release', async () => {
    const e=engine(async()=>{throw Error('Network is not needed');});
    for(const [name,platform] of [
      ['Mario Kart 8 Deluxe','Nintendo Switch'],['Pikmin 1 + 2','Nintendo Switch'],
      ['Final Fantasy VII Rebirth','Playstation 5']
    ]) {
      const p={'product-name':name,'console-name':platform,upc:'123456789012'};
      const title=name+' '+platform;
      const item={...candidate('B000000010',title,[platform]),barcodes:[p.upc],amazonIdentity:{decision:'match',source:'image',coverPlatform:platform}};
      e.ctx.p=p;
      for(const label of ['MSE English ESRB','UAE Version','Middle East Edition','LTA Version','LATAM release']) {
        e.ctx.entry={...offer(item,4900),regionDetails:['Region free. '+label+'. Compatible with US consoles.']};
        assert.match(e.run('floorAmazonCandidateMismatch(entry,p,"cib",true)'),/region|import/i,label);
        e.ctx.row={title:title+' Region Free '+label};
        assert.ok(e.run('floorSaleListingMismatch(row,p,row.title,true)'),label);
      }
      for(const detail of ['Region Free. US version','Adventures in the Middle East','Latin American Spanish subtitles','Ships to UAE']) {
        e.ctx.entry={...offer(item,4900),regionDetails:[detail]};
        assert.equal(e.run('floorAmazonCandidateMismatch(entry,p,"cib",true)'),null,detail);
      }
      if(platform==='Nintendo Switch') {
        e.ctx.entry={...offer(item,4900),regionDetails:['Game Card Only.']};
        assert.match(e.run('floorAmazonCandidateMismatch(entry,p,"cib",true)'),/incomplete/);
        assert.equal(e.run('floorAmazonCandidateMismatch(entry,p,"loose",true)'),null);
      }
    }
  });
  await test('Non-US labels cannot become US evidence on titles, descriptions, cache or eBay', async () => {
    const e = engine(async () => { throw Error('Network is not needed'); });
    for (const [name, system, title] of [
      ["Zelda Tears of the Kingdom [Collector's Edition]",'Nintendo Switch',"The Legend of Zelda: Tears of the Kingdom (Collector's Edition) - For Nintendo Switch"],
      ['Yakuza Kiwami 3 & Dark Ties','Playstation 5','Yakuza Kiwami 3 & Dark Ties - PlayStation 5'],
      ['Persona 4 Golden','Playstation Vita','Persona 4 Golden PS Vita']
    ]) {
      const p = {'product-name':name,'console-name':system,upc:'123456789012'};
      const item = {...candidate('B000000010',title,[system]),barcodes:[p.upc],amazonIdentity:{decision:'match',source:'image',coverPlatform:system}};
      e.ctx.p = p;
      for (const label of ['Non-US Version','NON USA EDITION','Not the U.S. release','Non-North American copy','International Version']) {
        for (const entry of [{...item,title:title+' ('+label+')'},{...item,regionDetails:[label+' - playable on US consoles.']}]) {
          e.ctx.entry = {...offer(entry,4900),offers:[{sub:'very_good',price:4900}]};
          assert.match(e.run('floorAmazonCandidateMismatch(entry,p,"cib",true)'), /region|import/i,label);
          assert.equal(e.run('floorAmazonLowest({product:p,condition:"cib",amazon:entry})'),null,label);
        }
        e.ctx.row = {title:title+' '+label};
        assert.ok(e.run('floorSaleListingMismatch(row,p,row.title,true)'),label);
      }
      for (const detail of ['US version','US version. Not for use with non-US accounts.','Ships from non-US sellers','International shipping available']) {
        e.ctx.entry = {...item,regionDetails:[detail]};
        assert.equal(e.run('floorAmazonCandidateMismatch(entry,p,"cib",true)'),null,title+' '+detail);
      }
    }
  });
  await test('Retro cover aliases survive neutral catalog fields and cannot override conflicting evidence', async () => {
    for (const [name,system,banner,wrong] of [
      ['Duck Tales','NES','Nintendo Entertainment System','Super Nintendo Entertainment System'],
      ['Panzer Dragoon','Sega Saturn','Saturn','Sega Dreamcast'],
      ['Wave Race 64','Nintendo 64','Nintendo64','Nintendo DS'],
      ['Golden Sun','GameBoy Advance','Game Boy Advance','Game Boy Color']
    ]) {
      const p={...product,'product-name':name,'console-name':system};
      for(const [platform,cover,details,valid] of [
        ['No Operating System',banner,[],true],
        [banner,banner,['Made in Japan\nRegion: USA'],true],
        [system,banner,['Excellent condition\nRegion: Japan'],false],
        [system,banner,['Retail game\nPlatform: '+wrong],false],
        [system,banner,['Contents\nManual only'],false],
        [wrong,banner,[],false],
        [system,wrong,[],false],
      ]) {
        const item={...candidate('B000000040',name,[platform]),regionDetails:details};
        let reviews=0;
        const e=engine(async(route,params)=>{
          if(route==='amazon/catalog')return {candidates:[item]};
          if(route==='floor/ai-amazon'){ reviews++; return {decision:'match',source:'image',coverPlatform:cover}; }
          return offer(item,3499);
        });
        e.run('floorAiSet=true');
        const match=await e.fetch(p,'cib');
        assert.equal(!!match.found,valid,[name,platform,cover,details].join('/'));
        assert.ok(reviews<=1,'Do not review the same cover for multiple grades');
      }
    }
    const e=engine();
    assert.equal(e.run("floorAmazonPlatformConfirmed({title:'Saturn'},{'console-name':'Sega Saturn'})"),false);
  });
  await test('A confirmed cover platform survives publisher and list-price checks when the catalog field is neutral', async () => {
    for (const [name,system,publisher,expected] of [
      ['Princess Peach Showtime','Nintendo Switch','Nintendo',3500],
      ['Sonic X Shadow Generations','Nintendo Switch','Sega',3000],
      ['Kirby Air Riders','Nintendo Switch 2','Nintendo',3500]
    ]) {
      const p = {id:'190','product-name':name,'console-name':system,'loose-price':2600,'cib-price':3600,'gamestop-price':3499,
        'release-date':new Date(Date.now()-86400000).toISOString().slice(0,10)};
      const item={...candidate('B000000021',name,['No Operating System']),publishers:[publisher],publisherSource:'amazon-publisher',msrp:5999,msrpSource:'amazon-list-price'};
      const alternate = {...item,asin:'B000000022',platforms:[system==='Nintendo Switch'?'Nintendo Switch 2':'Nintendo Switch']};
      const e = engine(async (route,params)=>{
        if (route==='amazon/catalog') return {candidates:[item,alternate]};
        assert.equal(params.asin,item.asin,'A conflicting generation cannot reach offer or image review');
        if (route==='floor/ai-amazon') return {decision:'match',source:'image',coverPlatform:system,evidence:'Platform banner'};
        return offer(item,3499);
      });
      e.run('floorAiSet=true; amazonSandbox=false');
      const amazon=await e.fetch(p,'loose');
      assert.equal(amazon.asin,item.asin,name);
      e.ctx.card={product:p,condition:'loose',amazon,sales:{loose:[]},gamestopStock:{state:'in',title:name+' '+system}};
      assert.equal(e.run('floorResult(card).r?.price'),expected,name);
      e.ctx.card.condition='cib';
      if (publisher==='Nintendo') assert.equal(e.run('floorSwitchMsrpStatus(card).basis'),5499,name);
      else assert.equal(e.run('floorSwitchMsrpStatus(card)'),null);
    }
  });
  await test('Staff can distinguish an empty Amazon catalog from rejected or inconclusive matches',async()=>{
    for(const mode of ['empty','wrong','unclear']){
      const item=candidate('B000000001',mode==='wrong'?'Final Fight Deluxe Edition':'Final Fight');
      const e=engine(async(route,q)=>{
        if(route==='amazon/catalog')return {candidates:mode==='empty'?[]:[item]};
        if(route==='floor/ai-amazon')return {decision:'unclear',source:'none'};
        return offer(item,1999);
      });
      e.run('floorAiSet=true;amazonSet=true');
      const r=e.ctx.r=await e.fetch(product,'cib');
      assert.equal(r.found,false);
      assert.equal(r.catalogCount,Number(mode!=='empty'));
      const html=e.run('floorAmazonHtml({product,condition:"cib",amazon:r},{})');
      assert.match(html,mode==='empty'?/returned no catalog results/:mode==='wrong'?/See match details for exclusions/:/identity check was inconclusive/);
      if(mode==='wrong')assert.match(html,/Different special edition or reprint/);
      assert.doesNotMatch(html,/No matching offers/);
    }
  });
  await test('A cover arriving after a sparse barcode can confirm or contradict the same Amazon item',async()=>{
    for(const [name,platform] of [['Zelda Wind Waker','Gamecube'],['Parasite Eve 2','Playstation']]){
      for(const mode of ['late','retry','foreign','recoveredForeign','other','textOnly','veto','early']){
        const p={...product,'product-name':name,'console-name':platform};
        const image=['https://m.media-amazon.com/images/I/synthetic.jpg'];
        const item={...candidate('B000000001',name,[platform]),photos:mode==='early'?image:[]};
        const retried=['retry','recoveredForeign','textOnly','veto'].includes(mode);
        const mismatch=['foreign','recoveredForeign'].includes(mode);
        let recovery=0,cover=mode==='early',offers=0;
        const reviewed=[];
        const e=engine(async(route,q)=>{
          if(route==='amazon/catalog'){
            if(q.upc)return {candidates:[item]};
            if(/renewed|jewel case/i.test(q.q))return {candidates:[]};
            await new Promise(resolve=>setImmediate(resolve));
            if(retried&&!recovery)throw Error('Temporary title lookup failure');
            if(mode==='other')return {candidates:[{...item,asin:'B000000002',photos:image}]};
            cover=mode!=='textOnly';
            return {candidates:[{...item,photos:cover?image:[]}]};
          }
          if(route==='floor/ai-amazon'){
            assert.deepEqual(Object.keys(q).sort(),['asin','game','platform']);
            assert.equal(q.asin,item.asin);
            reviewed.push(cover);
            if(mode==='veto'&&!cover)return {decision:'mismatch',source:'description',evidence:'Import'};
            if(!cover)return mismatch?{decision:'match',source:'title',evidence:name}:{decision:'unclear'};
            return {decision:mismatch?'mismatch':'match',source:'image',evidence:'Checked cover',coverPlatform:platform,ps1Case:'jewel_case'};
          }
          assert.equal(route,'amazon/offers');
          if(q.asin!==item.asin)return {found:false,asin:q.asin};
          offers++;
          return offer(item,2799);
        });
        e.ctx.p=p;e.ctx.recover=()=>recovery++;
        const r=await e.run('floorAiSet=true;fetchFloorAmazonRetry(p,"cib",{request,onRetry:recover,pause:async()=>{}})');
        assert.equal(recovery,Number(retried));
        assert.equal(offers,2);
        assert.deepEqual(reviewed,['retry','recoveredForeign'].includes(mode)?[false,true]:
          ['other','textOnly','veto'].includes(mode)?[false]:[true],mode);
        assert.equal(r.found,['late','retry','early'].includes(mode),mode);
      }
    }
  });
  await test('One Amazon identity retry reuses catalog, offers and conclusive or inconclusive reviews', async () => {
    for (const mode of ['recovered','down','mixed']) {
      const p={id:'220','product-name':'Skies of Arcadia','console-name':'Sega Dreamcast','cib-price':6400};
      const items=['B000000090','B000000091','B000000092','B000000093'].map(asin=>candidate(asin,'Skies of Arcadia',['Sega Dreamcast']));
      const checks=[0,0,0,0];
      let offerReads=0, retries=0;
      const e=engine(async(route,params)=>{
        if (route==='amazon/catalog') return {candidates:items};
        const i=items.findIndex(item=>item.asin===params.asin);
        if (route==='floor/ai-amazon') {
          checks[i]++;
          if (i===0 && (checks[i]===1 || mode!=='recovered')) throw Error('Identity transport unavailable');
          if (i===1) return {decision:'mismatch',source:'image',evidence:'Wrong cover'};
          if (i===2 || i===3 && mode==='down') return {decision:'unclear'};
          return {decision:'match',source:'image',evidence:'Correct cover',coverPlatform:'Dreamcast'};
        }
        offerReads++;
        return offer(items[i],[4500,1200,1500,6200][i]);
      });
      e.ctx.p=p; e.ctx.condition='cib'; e.ctx.retry=()=>retries++;
      e.run('floorAiSet=true; amazonSet=true');
      const result=e.ctx.a=await e.run('fetchFloorAmazonRetry(p,"cib",{request,pause:async()=>{},onRetry:retry})');
      assert.deepEqual(checks,[2,1,1,1],mode);
      assert.equal(retries,1);
      assert.equal(offerReads,8,'Both conditions fetched only once per ASIN');
      assert.equal(result.identityUnavailable,mode!=='recovered');
      if (mode==='down') {
        assert.equal(result.found,false);
        const html=e.run('floorAmazonHtml({product:p,condition:"cib",amazon:a},{})');
        assert.match(html,/identity verification was unavailable/);
        assert.doesNotMatch(html,/No matching offers/);
        assert.match(html,/Retry Amazon/);
      } else {
        assert.equal(result.asin,mode==='mixed'?items[3].asin:items[0].asin);
        assert.equal(e.run('floorAmazonLowest({product:p,condition:"cib",amazon:a})'),mode==='mixed'?6200:4500);
        const html=e.run('floorAmazonHtml({product:p,condition:"cib",amazon:a},{})');
        const basis=e.run('floorAiBasis({product:p,condition:"cib",amazon:a},{checks:[],basis:6200})');
        assert.equal((html.match(/Retry Amazon/g)||[]).length,mode==='mixed'?1:0);
        assert.equal(!!basis.marketIncomplete,mode==='mixed');
        assert.equal(basis.checks.some(s=>s.includes('could not verify every listing')),mode==='mixed');
        assert.equal(e.run('floorAmazonIdentityUnavailable({cibComparison:{standard:a}})'),mode==='mixed');
      }
    }
  });
  await test('Amazon poster exclusive reaches identity review and keeps its delivered New offer for CIB', async () => {
    const p = {id:'req','product-name':'Resident Evil Requiem','console-name':'Playstation 5','cib-price':4500};
    const item = {...candidate('B000000112','Resident Evil Requiem Amazon Exclusive Edition - PlayStation 5',['PlayStation 5']),
      regionDetails:['Amazon Exclusive - 2 sided poster included in every game!']};
    const reviews=[];
    const e=engine(async (route, params) => {
      if (route==='amazon/catalog') return {candidates:[item]};
      if (route==='floor/ai-amazon') {
        reviews.push(params.asin);
        return {decision:'match',source:'image',evidence:'Resident Evil Requiem PS5'};
      }
      return offer(item,params.cond==='new'?5531:0);
    });
    e.run('floorAiSet = true');
    const result=await e.fetch(p,'cib');
    assert.deepEqual(reviews,[item.asin]);
    assert.equal(result.asin,item.asin);
    assert.equal(result.references.new.offers[0].price,5531);
    assert.equal(result.title,item.title);
    assert.ok(result.matchNotes.some(note=>note.includes('printed bonus')));
    e.ctx.item=result;
    assert.equal(e.run("floorAmazonLowest({product:p,condition:'cib',amazon:item})"),null,'New alone remains reference only for CIB');
    assert.equal(e.run("floorAmazonLowest({product:p,condition:'new',amazon:item.references.new})"),5531);
    assert.ok(e.run("floorListingMismatch(item.title,p)"),'eBay matching stays strict');
  });
  await test('printed bonus requires positive evidence and does not excuse premium, platform, region or cover mismatches', async () => {
    const e=engine();
    e.ctx.p={'product-name':'Kirby and the Forgotten Land','console-name':'Nintendo Switch'};
    const title='Kirby and the Forgotten Land Amazon Exclusive Edition - Nintendo Switch';
    const item={...candidate('B000000114',title,['Nintendo Switch']),found:true,regionDetails:['Includes an exclusive art card.']};
    const reason=(overrides={})=>{e.ctx.item={...item,...overrides};return e.run("floorAmazonMismatch({product:p,condition:'cib',amazon:item})");};
    assert.equal(reason(),null);
    for (const details of [[],['An extra poster'],['Amazon exclusive poster sold separately'],
      ['Amazon Exclusive poster and steelbook'],['Amazon Exclusive poster','Includes DLC']])
      assert.ok(reason({regionDetails:details}));
    for(const extra of ['Deluxe Edition','Steelbook','Japanese import','Digital Code'])
      assert.ok(reason({title:title+' '+extra}),extra);
    assert.ok(reason({platforms:['PlayStation 5']}));
    assert.ok(reason({amazonIdentity:{decision:'mismatch',source:'image',evidence:'Different cover'}}));
    e.ctx.p['product-name']+=' [Deluxe Edition]';
    assert.ok(reason());
  });
  await test('A long-running register refreshes completed Amazon offers at six hours', async () => {
    let now=Date.now(), calls=0, price=2200;
    const c=candidate('B000000108');
    const e=engine(async (route, params)=>{
      calls++;
      if (route==='amazon/catalog') return {candidates:[c]};
      return offer(c,price);
    });
    e.ctx.Date=class extends Date { static now(){return now;} };
    assert.equal((await e.fetch()).offers[0].price,2200);
    const original=calls;
    price=3400;
    now+=6*3600*1000-1;
    assert.equal((await e.fetch()).offers[0].price,2200);
    assert.equal(calls,original);
    now++;
    assert.equal((await e.fetch()).offers[0].price,3400);
    assert.ok(calls>original);
  });
  await test('Late catalog evidence reselects Amazon offers and cached scans use the same evidence', async () => {
    for (const [name,platform] of [['Need for Speed','Playstation 4'],['Sonic Rush','Nintendo DS']]) {
      // "Racing Game" is normally harmless metadata. Simulate an actual
      // separately catalogued game with that suffix on this platform.
      const p={id:'24','product-name':name,'console-name':platform,'cib-price':2400};
      const cheap=candidate('B000000114',name+' Racing Game',[platform]);
      const other=candidate('B000000115',name,[platform]);
      let calls=0;
      const e=engine(async (route,params)=>{
        calls++;
        if (route==='amazon/catalog') return {candidates:[cheap,other]};
        if (route==='floor/ai-amazon') return {decision:'match',source:'image',coverPlatform:platform,evidence:name};
        return params.asin===cheap.asin?offer(cheap,1999):offer(other,2799);
      });
      e.ctx.p=p;e.ctx.condition='cib';
      e.run('floorAiSet=true; amazonSet=true; renderFloorPricer=()=>{}; createAmazonBatchRequest=()=>request; floorCur={product:p,condition:"cib",typed:null}');
      await e.run('loadFloorAmazon()');
      assert.equal(e.run('floorCur.amazon.asin'),cheap.asin);
      const before=calls;
      p.otherCatalogTitles=e.run("floorCatalogExtensions(p,[{...p,id:'30','product-name':p['product-name']+' Legends'}])");
      e.run('refreshFloorAmazonCase(floorCur)');
      assert.equal(calls,before,'unrelated sibling needs no retry');
      p.otherCatalogTitles=e.run("floorCatalogExtensions(p,[' Racing Game',' Legends'].map((s,i)=>({...p,id:String(i),'product-name':p['product-name']+s})))");
      e.run('refreshFloorAmazonCase(floorCur)');
      await new Promise(setImmediate);
      assert.equal(e.run('floorCur.amazon.asin'),other.asin);
      const after=calls;
      assert.ok(after>before);
      p.otherCatalogTitles.reverse();
      await e.run('loadFloorAmazon()');
      assert.equal(e.run('floorCur.amazon.asin'),other.asin);
      assert.equal(calls,after,'order alone should not invalidate cached selection');
    }
  });
  await test('Late PS1 sibling discovery rechecks ambiguous cached packaging once, leaving confirmed square cases alone', async () => {
    for (const title of ['WWF Wrestlemania The Arcade Game','Ridge Racer','Tekken']) {
      for (const alreadySquare of [false,true]) {
        const p={id:'4924','product-name':title,'console-name':'Playstation'};
        const cheap=candidate('B000000105',title,['PlayStation']);
        const square=candidate('B000000106',title,['PlayStation']);
        let calls=0;
        const e=engine(async (route,params)=>{
          calls++;
          if (route==='amazon/catalog') return {candidates:params.q?.includes('Renewed')?[]:[cheap,square]};
          if (route==='floor/ai-amazon') return {decision:'match',source:'image',coverPlatform:'PlayStation',
            ps1Case:alreadySquare || params.asin===square.asin?'jewel_case':'unclear',evidence:'Matching title and system'};
          return params.asin===square.asin ? offer(square,3000) : offer(cheap,1500);
        });
        e.ctx.p=p;e.ctx.condition='cib';
        e.run('floorAiSet=true; amazonSet=true; renderFloorPricer=()=>{}; createAmazonBatchRequest=()=>request; floorCur={product:p,condition:"cib",typed:null}');
        await e.run('loadFloorAmazon()');
        assert.equal(e.run('floorCur.amazon.asin'),cheap.asin,title);
        const count=calls;
        p.hasLongBoxEdition=true;
        e.run('floorCur.marketWindow.finished=true; refreshFloorAmazonCase(floorCur)');
        assert.equal(e.run('floorCur.amazon.loading'),undefined,'No new request after deadline');
        if (!alreadySquare) assert.match(e.run('floorAmazonMismatch(floorCur)'),/case format unconfirmed/);
        e.run('floorCur.marketWindow.finished=false; refreshFloorAmazonCase(floorCur)');
        await new Promise(setImmediate);
        assert.equal(e.run('floorCur.amazon.asin'),alreadySquare?cheap.asin:square.asin,title);
        assert.equal(calls===count,alreadySquare);
        const after=calls;
        e.run('refreshFloorAmazonCase(floorCur)');
        await new Promise(setImmediate);
        assert.equal(calls,after);
      }
    }
  });
  await test('PS1 retries plain PS1 before case wording and still verifies platform and packaging', async () => {
    for (const name of ['Planet of the Apes','Tomb Raider Chronicles']) {
      const p = {'product-name':name,'console-name':'Playstation',id:'99'};
      const match = candidate('B000000201',name + ' - Sony PlayStation 1 (PS1)',['PlayStation']);
      const other = candidate('B000000202',name + ' - PS4',['PlayStation 4']);
      const calls = [];
      const e = engine(async (route, params) => {
        if (route === 'amazon/catalog') {
          calls.push(params.q);
          return {candidates:params.q === name+' PS1' ? [match,other] : [other]};
        }
        assert.equal(params.asin,match.asin);
        if (route === 'floor/ai-amazon') return {decision:'match',source:'image',coverPlatform:'Sony PlayStation 1 (PS1)',ps1Case:'jewel_case'};
        return offer(match,2400);
      });
      e.run('floorAiSet=true');
      const result = await e.fetch(p,'cib');
      assert.equal(result.references.used?.asin,match.asin);
      assert.equal(calls.filter(q=>q===name+' PS1').length,1);
      assert.ok(!calls.some(q=>q?.endsWith('jewel case')));
    }
  });
  await test('PS1 re-searches by case format and verifies ambiguous Amazon candidates once per ASIN', async () => {
    const title = 'WWF Wrestlemania The Arcade Game';
    const p = {id:'4924','product-name':title,'console-name':'Playstation',hasLongBoxEdition:true};
    const tall = candidate('B000000101',title,['PlayStation']);
    const uncertain = candidate('B000000102',title,['PlayStation']);
    const square = candidate('B000000103',title,['No Operating System']);
    const wrongSystem = candidate('B000000104',title,['Sega Saturn']);
    const reviews = [], queries = [];
    const e = engine(async (route, params) => {
      if (route === 'amazon/catalog') {
        queries.push(params.q);
        return { candidates:params.q?.endsWith('PS1 jewel case') ? [wrongSystem, square] : [uncertain, tall] };
      }
      if (route === 'floor/ai-amazon') {
        reviews.push(params.asin);
        return params.asin === uncertain.asin ? {decision:'unclear'} : {decision:'match',source:'image',coverPlatform:'PlayStation',
          ps1Case:params.asin === tall.asin ? 'long_box' : 'jewel_case',evidence:'Identified packaging and platform on cover'};
      }
      const item = [tall, uncertain, square].find(row => row.asin === params.asin);
      assert.ok(item, 'no offer request for explicitly wrong platform');
      return offer(item,item === tall ? 7274 : item === uncertain ? 900 : 3000);
    });
    e.run('floorAiSet = true');
    const result = await e.fetch(p,'cib');
    assert.ok(queries.some(q => q?.endsWith('PS1 jewel case')));
    assert.deepEqual(reviews.sort(),[tall.asin, uncertain.asin, square.asin]);
    assert.equal(result.asin,square.asin);
    assert.equal(result.references.used.asin,square.asin);
    assert.equal(result.references.new.asin,square.asin);
    assert.ok(result.rejected.some(row => row.asin === uncertain.asin));
    e.ctx.listing = { product:p, condition:'cib', amazon:{ ...offer(square,3000),platforms:['PlayStation'],
      amazonIdentity:{decision:'match',ps1Case:'jewel_case'},regionDetails:['For Game Disc(s) only. Game is missing the manual and Original Case.'] } };
    assert.match(e.run('floorAmazonMismatch(listing)'),/incomplete copy/);
    assert.equal(e.run('floorAmazonMismatch({...listing,condition:"loose"})'),null);
    assert.equal(e.run('floorAmazonMismatch({...listing,amazon:{...listing.amazon,regionDetails:["If the game is missing the manual, contact the seller."]}})'),null);
  });
  await test('Explicit loose Amazon titles cannot set CIB with a matching image', async () => {
    const e = engine();
    for (const [name,system,format] of [
      ['Sonic Adventure','Sega Dreamcast','Disc Only'],['Pokemon Yellow','GameBoy','Cartridge Only'],
      ['Kirby Mass Attack','Nintendo DS','Card Only'],['Gran Turismo','PSP','UMD Only']
    ]) {
      e.ctx.p = {...product,'product-name':name,'console-name':system};
      for (const extra of [format,'No Case','Only the Cartridge','Loose']) {
        const title = name+' '+system+' '+extra;
        e.ctx.a = {...offer(candidate('B000000031',title,[system]),1100),
          amazonIdentity:{decision:'match',source:'image',coverPlatform:system}};
        assert.match(e.run('floorAmazonMismatch({product:p,amazon:a,condition:"cib"})'),/incomplete/,title);
        if (extra === format) assert.equal(e.run('floorAmazonMismatch({product:p,amazon:a,condition:"loose"})'),null,title);
      }
      for (const label of ['No case damage','Loose manual','Not loose','CIB']) {
        assert.equal(e.run('floorExplicitLooseMedia('+JSON.stringify(name+' '+system+' '+label)+',p)'),false,label);
      }
    }
  });
  await test('An affirmative cover cannot turn packaging into a game or a bare disc into a complete copy', async () => {
    const e = engine();
    for (const [title,system] of [['Sonic Adventure','Sega Dreamcast'],['Kirby Mass Attack','Nintendo DS']]) {
      e.ctx.p = {...product, 'product-name':title,'console-name':system};
      const check = (detail,condition) => {
        e.ctx.a = {...offer(candidate('B000000030',title,[system]),1100),regionDetails:[detail],
          amazonIdentity:{decision:'match',source:'image',coverPlatform:system}};
        e.ctx.cond = condition;
        return e.run('floorAmazonMismatch({product:p,amazon:a,condition:cond})');
      };
      for (const detail of ['No game is included, just the original box and inserts.', 'Game not included with this listing.',
        'Game case and manual only.', 'This game does not include a disc.', 'Replacement case for '+title+', ships free.',
        'This listing is for case and manual only - no disc.', 'Code only - no game cartridge.']) {
        for (const condition of ['loose','cib','new']) assert.ok(check(detail,condition),detail);
      }
      for (const detail of ['Only the disc is included.', 'Game disc only, ships in a generic case.',
        'Includes original game and manual in a replacement case.', 'Comes with a generic case.',
        'This product comes in a generic case.', 'Cartridge only, tested.', 'Replacement case, game included.']) {
        for (const condition of ['cib','new']) assert.match(check(detail,condition), /incomplete/,detail);
        assert.equal(check(detail,'loose'),null,detail);
      }
      for (const detail of ['If your game is missing please contact us.', 'No game disc scratches.',
        'Includes digital code for DLC only.', 'Game disk and original cover art supplied with case.',
        'Includes game and original case, no manual.']) assert.equal(check(detail,'cib'),null,detail);
    }
  });
  await test('Amazon falls back when the cheaper matching cover has a disc-only product description', async () => {
    const wrong = candidate('B000000031'), right = candidate('B000000032');
    const e = engine(async (route, x) => {
      if (route === 'amazon/catalog') return { candidates:x.q?.includes('renewed') ? [] : [wrong,right] };
      if (route === 'floor/ai-amazon') return {decision:'match',source:'image',coverPlatform:'Super Nintendo'};
      return x.asin === wrong.asin ? {...offer(wrong,1100),regionDetails:['Cartridge only, tested.']} : offer(right,4500);
    });
    e.run('floorAiSet = true');
    const result = await e.fetch(product,'cib');
    assert.equal(result.asin,right.asin);
    assert.equal(result.references.used.asin,right.asin);
    assert.equal(result.references.new.asin,right.asin);
  });
  await test('Madden checks each eligible Amazon ASIN once and falls back after a conflicting cover', async () => {
    const p = {id:'27','product-name':'Madden NFL 27','console-name':'Playstation 5','cib-price':3000};
    const wrong = candidate('B000000026','Madden NFL 27',['PlayStation 5']);
    const right = candidate('B000000027','EA Sports Madden NFL 27',['PlayStation 5']);
    const reviews = [];
    const e = engine(async (route, params) => {
      if (route === 'amazon/catalog') return { candidates:[wrong, right,
        candidate('B000000025','EA Sports Madden NFL 25',['PlayStation 5']),
        candidate('B000000029','EA Sports Madden NFL 27',['Nintendo Switch 2'])] };
      if (route === 'floor/ai-amazon') {
        reviews.push(params.asin);
        return params.asin === wrong.asin ? {decision:'mismatch', source:'image', evidence:'Cover reads Madden NFL 26'}
          : {decision:'match', source:'description', evidence:'Madden NFL 27'};
      }
      return params.asin === wrong.asin ? offer(wrong, 999) : offer(right, 3499);
    });
    e.run('floorAiSet = true');
    const result = await e.fetch(p, 'cib');
    assert.equal(result.asin, right.asin);
    assert.equal(result.references.used.asin, right.asin);
    assert.equal(result.references.new.asin, right.asin);
    assert.deepEqual(reviews.sort(), [wrong.asin, right.asin]);
    assert.match(result.matchNotes.join(' '), /Cover reads Madden NFL 26/);
    e.run('floorAiSet = false');
    assert.equal((await e.fetch(p, 'cib')).asin, wrong.asin, 'Off uses ordinary matching even after an AI-enabled scan');
    assert.equal(reviews.length, 2);
  });
  await test('Mario Party 9 Japanese catalog and saved offers cannot price the US game', async () => {
    const p={'product-name':'Mario Party 9','console-name':'Wii',upc:'045496902810','cib-price':4531};
    const jp={...candidate('B00554EV56','Mario Party 9',['Nintendo Wii']),barcodes:[p.upc]};
    const us=candidate('B000000002','Mario Party 9',['Nintendo Wii']);
    const reads=[];
    const e=engine(async(route,params)=>{
      if(route==='amazon/catalog') return {candidates:[jp,us]};
      reads.push(params.asin);return offer(us,5999);
    });
    assert.equal((await e.fetch(p,'cib')).asin,us.asin);
    assert.ok(reads.length && reads.every(asin=>asin===us.asin));
    e.ctx.sample={product:p,condition:'cib',amazon:offer(jp,3275)};
    assert.match(e.run('floorAmazonMismatch(sample)'),/region|Japanese/i);
    assert.equal(e.run('floorAmazonLowest(sample)'),null);
    e.ctx.jp=jp;e.ctx.importProduct={...p,'console-name':'JP Wii'};
    assert.equal(e.run('floorAmazonCandidateMismatch(jp,importProduct,"cib",true)'),null);
    const changed=engine(async route=>route==='amazon/catalog'?{candidates:[us]}:offer({...us,regionDetails:['Mario Party 9 Japanese Format (NTSC-J). Box,package,']},3275));
    assert.equal((await changed.fetch(p,'cib')).found,false,'Offer response region is revalidated');
  });
  await test('Amazon description region labels reject imports without treating story or manufacture as region', async () => {
    const e=engine(async()=>({candidates:[]}));
    e.ctx.p={'product-name':'Mario Party 9','console-name':'Wii'};
    for(const details of ['Japanese Format (NTSC-J)','Japanese version','PAL version','UK edition','Asian release']) {
      e.ctx.c={...candidate('B000000003','Mario Party 9',['Nintendo Wii']),regionDetails:[details]};
      assert.match(e.run('floorAmazonCandidateMismatch(c,p,"cib",true)'),/region|language/i,details);
    }
    for(const details of ['Made in Japan','Adventure through Japan','Languages: English, Japanese','USA version']) {
      e.ctx.c={...candidate('B000000003','Mario Party 9',['Nintendo Wii']),regionDetails:[details]};
      assert.equal(e.run('floorAmazonCandidateMismatch(c,p,"cib",true)'),null,details);
    }
  });
  await test('Thunder Force V accepts the PS1 Perfect System subtitle across catalog, offers and cache', async () => {
    const p={...product,id:'12909','product-name':'Thunder Force V','console-name':'Playstation','cib-price':12000};
    const match=candidate('B000000005','Thunder Force V: Perfect System',['PlayStation']);
    const e=engine(async route=>route==='amazon/catalog'?{candidates:[match]}:
      {...offer(match,13290),offers:[{price:13290,sub:'good'}]});
    const result=await e.fetch(p,'cib');
    assert.equal(result.found,true); assert.equal(result.asin,match.asin);
    assert.equal(result.offers[0].price,13290,'Good fallback remains eligible when higher grades are absent');
    e.ctx.sample={product:p,condition:'cib',amazon:result};
    assert.equal(e.run('floorAmazonMismatch(sample)'),null);
    assert.equal(e.run('floorAmazonLowest(sample)'),13290);
    for (const wrong of [
      candidate('B000000006','Thunder Force VI',['PlayStation']),
      candidate('B000000007','Thunder Force V Perfect System JP Japan',['PlayStation']),
      candidate('B000000008','Thunder Force V Perfect System Sega Saturn',['Sega Saturn']),
      candidate('B000000009','Thunder Force V Perfect System & Thunder Force IV',['PlayStation'])
    ]) {
      e.ctx.wrong=wrong;e.ctx.target=p;
      assert.ok(e.run('floorAmazonCandidateMismatch(wrong,target,"cib",true)'),wrong.title);
    }
  });
  await test('Luigi game pricing rejects console skins in catalog, offers and cached references', async () => {
    const p={...product,id:'65419','product-name':"Luigi's Mansion 3",'console-name':'Nintendo Switch','loose-price':2924};
    const skin={...candidate('B07ZSF4WB2',"Luigi's Mansion 3 Game Skin for Nintendo Switch Lite Console",['Nintendo Switch']),barcodes:[p.upc]};
    const game=candidate('B07SK4W1VJ',"Luigi's Mansion 3 - Nintendo Switch",['Nintendo Switch']);
    const reads=[];
    const e=engine(async (route,params)=>{
      if(route==='amazon/catalog') return {candidates:[skin,game]};
      reads.push(params.asin);
      return {...offer(game,params.cond==='new'?4999:4349),condition:params.cond==='new'?'New':'Used'};
    });
    const result=await e.fetch(p,'loose');
    assert.equal(result.asin,game.asin);assert.equal(result.offers[0].price,4349);
    assert.ok(reads.length>0 && reads.every(asin=>asin===game.asin),'Do not fetch offers for a game-themed skin, even with matching barcode');
    e.ctx.sample={product:p,condition:'loose',amazon:{...offer(skin,1798),newReference:true}};
    assert.match(e.run('floorAmazonMismatch(sample)'),/Accessory/);
    assert.equal(e.run('floorAmazonLowest(sample)'),null,'Cached false match cannot price the game');
    const changed=engine(async route=>route==='amazon/catalog'?{candidates:[game]}:offer({...skin,asin:game.asin},1798));
    assert.equal((await changed.fetch(p,'loose')).found,false,'Offer metadata is revalidated');
  });
  await test('budget reprints do not borrow standard Amazon matches at any price', async () => {
    for(const [name,system] of [['Grand Theft Auto IV [Platinum Hits]','Xbox 360'],['Example Game [PlayStation Hits]','Playstation 4']]) {
      const own=candidate('B000000001',`${name} ${system}`,[system]);
      const other=candidate('B000000002',`${name.replace(/\s*\[.*\]/,'')} ${system}`,[system]);
      const offers=[];
      const e=engine(async (route,params)=>{
        if(route==='amazon/catalog') return {candidates:[other,own]};
        offers.push(params.asin);return offer(own,2498);
      });
      const result=await e.fetch({...product,'product-name':name,'console-name':system,'cib-price':2000,upc:''},'cib');
      assert.equal(result.standard,undefined);
      assert.equal(result.asin,own.asin,JSON.stringify(result));
      assert.ok(offers.length>0 && offers.every(id=>id===own.asin));
    }
  });
  await test('PS1 and PS2 variants do not search Amazon for a standard-edition fallback', async () => {
    for (const system of ['Playstation','Playstation 2','PAL Playstation 2']) {
      const calls=[];
      const e=engine(async (route,params) => { calls.push([route,params]); return {candidates:[]}; });
      const p={...product,'product-name':'Example Game [Greatest Hits]','console-name':system,upc:''};
      const result=await e.fetch(p,'cib');
      assert.equal(result.standard,undefined,system);
      assert.ok(calls.length>0);
      assert.ok(calls.every(([,params])=>!params.title || /Greatest Hits/.test(params.title)),JSON.stringify(calls));
    }
  });
  await test('verified Amazon reprint identity overrides an edition-less title and exact barcode', async () => {
    const p = {...product,'product-name':'Final Fantasy IX','console-name':'Playstation',upc:'662248900100'};
    const reprint = {...candidate('B01823MODW','Final Fantasy IX [並行輸入品]',['Playstation']),barcodes:['0662248900100']};
    const e = engine(async route => route === 'amazon/catalog' ? {candidates:[reprint]} : offer(reprint,2893));
    e.ctx.reprint = reprint; e.ctx.original = p;
    assert.match(e.run('floorAmazonCandidateMismatch(reprint,original,"cib",false)'),/edition|reprint/i);
    assert.match(e.run('floorAmazonMismatch({product:original,condition:"cib",amazon:{...reprint,found:true}})'),/edition|reprint/i);
    assert.equal((await e.fetch(p,'cib')).found,false);
    e.ctx.greatest = {...p,'product-name':'Final Fantasy IX [Greatest Hits]'};
    assert.equal(e.run('floorAmazonCandidateMismatch(reprint,greatest,"cib",false)'),null);
    // The visual finding belongs to this ASIN; don't infer Japanese region from the Japanese import wording.
    e.ctx.unknown = {...reprint,asin:'B000000001'};
    assert.equal(e.run('floorAmazonCandidateMismatch(unknown,original,"cib",false)'),null);
  });
  await test('PS4 Walking Dead GOTY accepts the Complete First Season Amazon listing', async () => {
    const p = {...product,'product-name':'The Walking Dead [Game of the Year]','console-name':'Playstation 4'};
    const match = candidate('B00K2O54V4','The Walking Dead: The Complete First Season - PlayStation 4',['Playstation 4']);
    const e = engine(async route => route === 'amazon/catalog' ? {candidates:[match]} : offer(match,1616));
    const result = await e.fetch(p,'cib');
    assert.equal(result.found,true);assert.equal(result.asin,match.asin);
  });
  await test('Generic game cartridges cannot become original-game Amazon references', async () => {
    const p = {...product,'product-name':'Crusader of Centy','console-name':'Sega Genesis'};
    const generic = {...candidate('B0C3J23LK1','Crusader Of Centy NTSC-USA 16 Bit MD Game Card For Sega Mega Drive For Genesis (Black)',['Sega Genesis']),publishers:['Generic']};
    const original = {...candidate('B000000002','Crusader of Centy Sega Genesis',['Sega Genesis']),publishers:['Atlus']};
    const e = engine(async route => route === 'amazon/catalog' ? {candidates:[generic,original]} : offer(original,50000));
    assert.equal((await e.fetch(p)).asin,original.asin);
    const changed = engine(async route => route === 'amazon/catalog' ? {candidates:[original]} : offer({...original,publishers:['Unbranded']},500));
    assert.equal((await changed.fetch(p)).found,false,'Offer revalidation also rejects unbranded cartridges');
    e.ctx.hardware={product:{'product-name':'Example Controller','console-name':'Xbox One'},amazon:{found:true,title:'Example Controller Xbox One',publishers:['Generic']},condition:'loose'};
    assert.notEqual(e.run('floorAmazonMismatch(hardware)'),'Unverified original game manufacturer');
  });
  await test('The Surge uses cheaper New at 12.97 and rounds to 15, with Used visible', async () => {
    const p = {...product, 'product-name':'The Surge', 'console-name':'Xbox One', 'cib-price':855, 'gamestop-price':499};
    const match = candidate('B01N2YCMIN','The Surge - Xbox One',['Xbox One']);
    const e = engine(async (route, params) => route === 'amazon/catalog' ? {candidates:[match]} :
      {...offer(match,params.cond === 'new' ? 1297 : 1394), condition:params.cond === 'new' ? 'New' : 'Used'});
    e.ctx.result = await e.fetch(p,'cib');
    e.ctx.sample = {product:p,condition:'cib',sales:{cib:[{title:'The Surge Xbox One',price:1200}]},amazon:e.ctx.result};
    assert.equal(e.run('floorResult(sample).b.basis'),1297);
    assert.equal(e.run('floorResult(sample).r.price'),1500);
    assert.match(e.run('floorAmazonReferencesHtml(sample,floorResult(sample).b)'),/\$13\.94/);
  });
  await test('all known barcodes are searched with bounded concurrency and duplicate offers merged', async () => {
    const codes = Array.from({length:7}, (_, i) => String(123456789010 + i));
    const p = {...product, upc:codes[0], catalogBarcodes:[...codes, codes[0]]};
    const match = candidate('B000000007');
    const seen = new Set(); let active = 0, peak = 0;
    const e = engine(async (route, params) => {
      if (route !== 'amazon/catalog') return offer(match, 2200);
      active++; peak = Math.max(peak, active);
      await new Promise(resolve => setTimeout(resolve, 1)); active--;
      if (params.upc) seen.add(params.upc);
      return {candidates:params.upc === codes[6] ? [match,match] : []};
    });
    const result = await e.fetch(p);
    assert.equal(result.error, undefined);
    assert.equal(result.incomplete, undefined);
    assert.deepEqual([...seen].sort(), codes);
    assert.ok(peak <= 2, 'Existing two-worker catalog limit is preserved');
    assert.equal(result.asin, match.asin, 'The seventh barcode recovers the correct listing');
    assert.equal(result.offers.length, 2, 'Duplicate catalog hits do not duplicate offers');
  });
  await test('Amazon failure and partial rows explain the actual problem safely', async () => {
    const e = engine(async () => ({candidates:[]}));
    for (const state of [{error:'Amazon request timed out <retry>'},
      {incomplete:true, searchError:'Catalog page unavailable <retry>'}]) {
      e.ctx.state = state;
      const html = e.run('floorAmazonReferencesHtml({product,condition:"cib",amazon:state},{})');
      assert.ok(html.includes('&lt;retry&gt;'));
      assert.ok(html.includes(state.error ? 'Amazon request timed out' : 'Catalog page unavailable'));
      assert.doesNotMatch(html, /Check failed|No matching offers|<retry>/);
    }
  });
  await test('handheld Amazon search rejects components and modified or named editions before reading offers', async () => {
    const p={'product-name':'New Nintendo 3DS XL Red','console-name':'Nintendo 3DS',genre:'Systems','loose-price':27930};
    const wrong=[
      candidate('B0BDM5RYS4','for LCD Screws Hole Soft Cover for Nintendo New 3DS XL LL Console Front Back Screw Rubber Feet Cover (Red OEM)',['Nintendo 3DS']),
      candidate('B0BDXMN2WB','Replacement Full Buttons Set ABXY L R ZL ZR D-pad Home Power Buttons for Nintendo New 3DS XL LL Console Buttons (Red)',['Nintendo 3DS']),
      candidate('B0HMVRQ57F','Compatible with Nintendo New 3DS XL, Magnetic Hard Shell Case，red',['Nintendo 3DS']),
      candidate('B000000003','New Nintendo 3DS XL Red Loopy Capture Card',['Nintendo 3DS']),
      candidate('B000000004','New Nintendo 3DS XL RED-001 Happy Home Designer',['Nintendo 3DS'])];
    const exact=candidate('B000000005','New Nintendo 3DS XL Red',['Nintendo 3DS']);
    const requested=[];
    const e=engine(async(route,params)=>{
      if(route==='amazon/catalog') return {candidates:[...wrong,exact]};
      requested.push(params.asin);return offer(exact,30000);
    });
    const result=await e.fetch(p,'loose');
    assert.equal(result.asin,exact.asin);
    assert.ok(requested.length);
    assert.ok(requested.every(asin=>asin===exact.asin),'Parts and mismatched models never reach offer selection');
  });
  await test('Wireless N adapters recover Amazon naming variants without admitting other devices', async () => {
    const p={'product-name':'Xbox 360 Wireless Network Adapter ABG & N','console-name':'Xbox 360','loose-price':2297};
    const exact=candidate('B002RS7NB2','Xbox 360 Wireless Network Adapter A/B/G & N Networks',['Xbox 360']);
    const alias=candidate('B000000139','Microsoft Wireless N Network Adaptor (Xbox 360)',['Xbox 360']);
    const wrong=candidate('B000000108','Microsoft Xbox 360 Wireless a/b/g Network Adapter',['Xbox 360']);
    const calls=[];
    const e=engine(async(route,params)=>{
      calls.push({route,...params});
      if(route==='amazon/catalog') return {candidates: params.q==='Xbox 360 Wireless Network Adapter' ? [exact,alias,wrong] : []};
      const c=params.asin===exact.asin?exact:alias;
      return {...offer(c,5555),offers:[{price:5555,sub:params.cond==='new'?'new':'good'}]};
    });
    const result=await e.fetch(p,'loose');
    assert.equal(result.found,true);
    e.ctx.result=result;
    assert.equal(e.run('floorAmazonLowest({product:p,condition:"loose",amazon:result})'),5555);
    assert.ok(calls.some(c=>c.q==='Xbox 360 Wireless Network Adapter'));
    assert.ok(!calls.some(c=>c.asin===wrong.asin),'The older A/B/G-only model never reaches offer lookup');
    e.ctx.c={...exact,publishers:['Datel']};
    assert.ok(e.run('floorAmazonCandidateMismatch(c,p,"loose",true)'),'Conflicting manufacturer is rejected');
  });
  await test('PAL catalog barcode confirms missing region without admitting wrong games or regions', async () => {
    const p = {'product-name':'Alien Isolation','console-name':'PAL Playstation 4',upc:'5055277024889',catalogBarcodes:['5055277024889','5055277023776']};
    const c = {...candidate('B00HQCQ1RQ','Alien: Isolation (PS4)',['playstation 3','PlayStation4']),barcodes:['05055277023776']};
    const e=engine(async(route,params)=> route==='amazon/catalog' ? {candidates:[c]} : {...offer(c,2294),offers:[{price:2294,sub:'new'}]});
    e.ctx.p=p;e.ctx.c=c;
    assert.equal(e.run('floorAmazonCandidateMismatch(c,p,"new",true)'),null);
    assert.ok(e.run('floorAmazonCandidateMismatch({...c,platforms:["PlayStation3"]},p,"new",true)'), 'a different catalog generation stays excluded');
    assert.ok(e.run('floorAmazonCandidateMismatch({...c,barcodes:[]},p,"new",true)'));
    assert.ok(e.run('floorAmazonCandidateMismatch({...c,barcodes:["5055277023000"]},p,"new",true)'));
    for(const title of ['Alien Isolation PS4 USA ESRB','Alien Isolation Nostromo Edition PS4','Aliens Fireteam Elite PS4','Alien Isolation Xbox One','Alien Isolation PS4 + Alien Resurrection']) {
      e.ctx.c={...c,title};assert.ok(e.run('floorAmazonCandidateMismatch(c,p,"new",true)'),title);
    }
    const result=await e.fetch(p,'new');
    e.ctx.result=result;
    assert.equal(e.run('floorAmazonLowest({product:p,condition:"new",amazon:result})'),2294,'barcode survives catalog, offers and final price validation');
  });
  await test('genre, labelled languages and currency savings are not extra games', async () => {
    const e=engine(async()=>({candidates:[]}));
    e.ctx.p={'product-name':'Alien Isolation','console-name':'PAL Playstation 4'};
    for(const title of ['SEGA Alien: Isolation Survival Horror PS4 PEGI 18 PAL 2014 Online new & sealed',
      'ALIEN ISOLATION PS4 UK NEW (GAME IN ENGLISH/FRANCAIS/DE/ES/IT)',
      "Alien: Isolation (PS4) PEGI 18+ Shoot 'Em Up ***NEW*** FREE Shipping, Save £s"]) {
      e.ctx.title=title;assert.equal(e.run('floorListingMismatch(title,p,"PAL Playstation 4")'),null,title);
    }
    for(const title of ['Alien Isolation PS4 PAL & Alien Resurrection','Alien Isolation PS4 PAL, Halo/Portal',
      'Alien Isolation Survival Horror PS4 PAL, Fallout4','Alien Isolation Nostromo Edition PS4 PAL']) {
      e.ctx.title=title;assert.ok(e.run('floorListingMismatch(title,p,"PAL Playstation 4")'),title);
    }
    e.ctx.p={'product-name':'Survival Horror','console-name':'Playstation 4'};
    assert.ok(e.run('floorListingMismatch("Alien Isolation PS4",p)'),'selected title words are not erased');
  });
  await test('controller matching rejects compatibility accessories and wrong Elite generations across sources', async () => {
    const e=engine(async()=>({candidates:[]}));
    const p={'product-name':'Xbox One Elite Wireless Controller','console-name':'Xbox One','loose-price':5520};
    e.ctx.p=p;
    const wrong=[
      'Replacement Micro USB Charger Cable Compatible with PS4, PS4 Slim, PlayStation 4, Dualshock 4, Xbox One S X, Elite Series 1 Wireless Controller, Compatible with Android Phones (5FT)',
      'Xbox One Elite Wireless Controller USB Charging Cable',
      'Charging Dock for Xbox One Elite Wireless Controller',
      'Replacement Paddles for Xbox One Elite Wireless Controller',
      'Case for Xbox One Elite Wireless Controller',
      'Xbox One Elite Wireless Controller Replacement Thumbsticks',
      'Xbox One Gears of War Component Kit for Elite Wireless Controller New - Open Box',
      'Accessory Pack for Xbox One Elite Wireless Controller',
      'Xbox One Elite Wireless Controller Attachment Set',
      'Replacement Kit for Xbox One Elite Wireless Controller',
      'Spare Parts for Xbox One Elite Wireless Controller',
      'Xbox One Elite Wireless Controller accessories - controller not included',
      'XBOX Elite Series 2 Wireless Controller for XBOX Series X|S / XBOX One - Black',
      'Xbox Elite Series-2 Core Wireless Controller for Series X|S / Xbox One - White',
      'Xbox One Elite Wireless Controller Model 1797'
    ];
    for(const title of wrong) {
      e.ctx.title=title; e.ctx.a=candidate('B000000001',title,['Xbox One']);
      assert.ok(e.run('floorAmazonCandidateMismatch(a,p,"loose",true)'),title);
      assert.ok(e.run('floorSaleListingMismatch({title},p)'),title);
    }
    for(const title of ['Xbox One Elite Wireless Controller - Black',
      'GENUINE MICROSOFT XBOX ONE ELITE WIRELESS CONTROLLER WHITE (Model 1698)',
      'Official Xbox One Elite Series 1 Wireless Controller Model 1698 With Case',
      'Xbox One Elite Wireless Controller with USB cable and carrying case',
      'Xbox One Elite Wireless Controller w/ case',
      'OEM Microsoft Xbox One Elite Wireless Controller (HM3-00001) Black VG *No USB',
      'Microsoft Xbox One Black Elite Wireless Controller Series 1 MODEL1698',
      'Xbox One Elite Wireless Controller - Tested & Working']) {
      e.ctx.a=candidate('B000000002',title,['Xbox One']); e.ctx.title=title;
      assert.equal(e.run('floorAmazonCandidateMismatch(a,p,"loose",true)'),null,title);
      assert.equal(e.run('floorSaleListingMismatch({title},p)'),null,title);
    }
    e.ctx.p={...p,'product-name':'Xbox One Elite Series 2 Wireless Controller'};
    e.ctx.title='Xbox One Elite Series 2 Wireless Controller Black';
    assert.equal(e.run('floorSaleListingMismatch({title},p)'),null);
    for(const title of ['Xbox One Elite Series 1 Wireless Controller Model 1698',
      'Xbox One Elite Series 2 Core Wireless Controller']) {
      e.ctx.title=title;assert.ok(e.run('floorSaleListingMismatch({title},p)'),title);
    }
    e.ctx.p={...p,'product-name':'Xbox One Wireless Controller'};
    e.ctx.title='USB Cable Compatible with Xbox One Wireless Controller';
    assert.ok(e.run('floorSaleListingMismatch({title},p)'));
    e.ctx.p={...p,'product-name':'Xbox One Elite Wireless Controller USB Cable'};
    assert.equal(e.run('floorSaleListingMismatch({title:"Xbox One Elite Wireless Controller USB Cable"},p)'),null);
    e.ctx.p={...p,'product-name':'Xbox One Elite Wireless Controller Component Kit'};
    assert.equal(e.run('floorSaleListingMismatch({title:"Xbox One Elite Wireless Controller Component Kit"},p)'),null);
  });
  await test('Amazon discovery skips the cheap cable and continues to a real original Elite controller', async () => {
    const p={'product-name':'Xbox One Elite Wireless Controller','console-name':'Xbox One','loose-price':5520};
    const cable=candidate('B000000001','Replacement Micro USB Charger Cable Compatible with Xbox One Elite Series 1 Wireless Controller',['Xbox One']);
    const controller=candidate('B000000002','Xbox One Elite Wireless Controller - Black',['Xbox One']);
    const requests=[];
    const e=engine(async(route,params)=>{
      if(route==='amazon/catalog') return {candidates:[cable,controller]};
      requests.push(params.asin);
      return offer(params.asin===cable.asin?cable:controller,params.asin===cable.asin?499:6000);
    });
    const result=await e.fetch(p,'loose');
    assert.equal(result.asin,controller.asin);
    assert.ok(!requests.includes(cable.asin),'a known accessory must never reach offer selection');
  });
  await test('Xbox sold titles must identify the selected generation independently of Amazon catalog compatibility', async () => {
    const e=engine(async()=>({candidates:[]}));
    const name='Elder Scrolls IV: Oblivion [Game of the Year Edition]';
    e.ctx.p={id:'1268070','product-name':name,'console-name':'Xbox One','cib-price':1348};
    for(const title of ['The Elder Scrolls IV Oblivion Game of the Year Edition (Xbox 360, 2007) Mint',
      'Elder Scrolls IV Oblivion Game of the Year Edition Xbox 360 2-disc Set CIB',
      'Elder Scrolls IV Oblivion Game of the Year Edition CIB',
      'Elder Scrolls IV Oblivion Game of the Year Edition Xbox CIB']) {
      e.ctx.sale={title,price:3798,sourcePcId:'1268070',sourcePcConsole:'Xbox One'};
      assert.match(e.run('floorSaleListingMismatch(sale,p)'),/must identify Xbox One/);
      e.ctx.cur={product:e.ctx.p,condition:'cib',sales:{cib:[e.ctx.sale]},amazon:null};
      assert.equal(e.run('floorSales(cur)[0].odd'),true,title);
    }
    for(const platform of ['Xbox One','Xbox One / Xbox 360','Xbox 360 / Xbox One','Xbox One/360','Xbox 360/One']) {
      e.ctx.sale={title:`Elder Scrolls IV Oblivion Game of the Year Edition ${platform} CIB`};
      assert.equal(e.run('floorSaleListingMismatch(sale,p)'),null,platform);
    }
    e.ctx.a=candidate('B000TG72PG','Elder Scrolls IV Oblivion Game of the Year Edition',['Xbox 360']);
    assert.equal(e.run('floorAmazonCandidateMismatch(a,p,"cib",true)'),null,'verified Amazon catalog fallback stays independent');
    e.ctx.p={...e.ctx.p,'console-name':'Xbox 360'};
    for(const platform of ['Xbox One','Xbox','']) {
      e.ctx.sale={title:`Elder Scrolls IV Oblivion Game of the Year Edition ${platform} CIB`};
      assert.match(e.run('floorSaleListingMismatch(sale,p)'),/must identify Xbox 360/);
    }
    e.ctx.sale={title:'Elder Scrolls IV Oblivion Game of the Year Edition Xbox 360 CIB'};
    assert.equal(e.run('floorSaleListingMismatch(sale,p)'),null);
    assert.equal(e.run('floorEbaySearchQuery(p)'), 'Elder Scrolls IV 360');
  });
  await test('Xbox One-boxed 360 reissues search both labels and retain exact edition/condition checks', async () => {
    const p={id:'1268070','product-name':'Elder Scrolls IV: Oblivion [Game of the Year Edition]','console-name':'Xbox One','cib-price':1348};
    const good=candidate('B005FDUSTA','Oblivion - Xbox 360 Game of the Year Edition',['Xbox 360']);
    const queries=[];
    const e=engine(async(route,params)=> {
      if(route==='amazon/catalog') { queries.push(params.q || ''); return {candidates: /Xbox 360/.test(params.q)?[good]:[]}; }
      return {...offer(good,null), offers:params.cond==='used'?[{price:896,sub:'like_new'}]:[{price:3326,sub:'new'}]};
    });
    e.ctx.p=p; e.ctx.a=good;
    assert.equal(e.run('floorAmazonCandidateMismatch(a,p,"cib",true)'),null);
    const result=await e.fetch(p,'cib');
    assert.equal(result.asin,good.asin);
    assert.ok(queries.some(q=>q.includes('Xbox One')));
    assert.ok(queries.some(q=>q.includes('Xbox 360')));
    e.ctx.result=result;
    assert.equal(e.run('floorAmazonLowest({product:p,condition:"cib",amazon:result})'),896);
    assert.ok(e.run('floorEbaySearchQuery(p)').endsWith('Xbox One'));
    e.ctx.hits={...p,'product-name':'Elder Scrolls IV Oblivion [Game Of The Year Edition Greatest Hits]'};
    assert.equal(e.run('floorXbox360Reissue(hits)'),true);
    assert.ok(e.run('floorAmazonCandidateMismatch(a,hits,"cib",true)'), 'reprint still needs its own edition evidence');
    for(const title of ['Oblivion Xbox 360', 'Oblivion Remastered Game of the Year Edition Xbox 360',
      'Oblivion Game of the Year Edition Xbox 360 French Version', 'Oblivion Game of the Year Edition PlayStation 3',
      'Oblivion Game of the Year Edition Xbox 360 Digital Code',
      'Oblivion Game of the Year Edition Xbox 360 & Skyrim',
      'Oblivion Game of the Year Edition Xbox 360 Strategy Guide']) {
      e.ctx.a={...good,title,platforms:[title.includes('PlayStation')?'PlayStation 3':'Xbox 360']};
      assert.ok(e.run('floorAmazonCandidateMismatch(a,p,"cib",true)'),title);
    }
    e.ctx.a={...good, title:'Oblivion Xbox 360 Game of the Year Edition (Renewed)',renewedFallback:true};
    assert.ok(e.run('floorAmazonCandidateMismatch(a,p,"new",true)'));
    e.ctx.a={...good,offers:[{price:896,sub:'like_new'}]};
    assert.equal(e.run('floorAmazonLowest({product:p,condition:"new",amazon:a})'),null);
  });
  await test('reissue allowlist does not equate native Xbox One ports, remasters, sequels or all backwards-compatible games', async () => {
    const e=engine(async()=>({candidates:[]}));
    const names=e.run('FLOOR_XBOX_360_REISSUES');
    assert.equal(names.length,37);
    for(const name of names) {
      e.ctx.p={'product-name':name,'console-name':'Xbox 360'};
      assert.equal(e.run('floorXbox360Reissue(p)'),true,name);
      e.ctx.p={'product-name':name,'console-name':'Xbox One'};
      const ambiguous=['Borderlands Game of the Year Edition','Call of Duty Advanced Warfare','Call of Duty Ghosts','Rayman Legends'].includes(name);
      assert.equal(e.run('floorXbox360Reissue(p)'),!ambiguous,name);
      if(!ambiguous) {
        e.ctx.a=candidate('B000000001',`${name} Xbox 360`,['Xbox 360']);
        assert.equal(e.run('floorAmazonCandidateMismatch(a,p,"cib",true)'),null,name);
      }
      if(ambiguous) {
        e.ctx.a=candidate('B000000001',`${name} Xbox 360`,['Xbox 360']);
        assert.ok(e.run('floorAmazonCandidateMismatch(a,p,"cib",true)'),name);
        assert.equal(e.run('floorMarketSearchPlatform(p)'),'Xbox One');
      }
    }
    for(const name of ['Halo Reach','Fallout 4','Oblivion Remastered','Assassins Creed Rogue Remastered','BioShock The Collection',
      'Red Dead Redemption 2','Bully Scholarship Edition [Collectors Edition]']) {
      e.ctx.p={'product-name':name,'console-name':'Xbox One'};
      assert.equal(e.run('floorXbox360Reissue(p)'),false,name);
    }
    for(const system of ['Playstation 3','Xbox Series X','PAL Xbox One']) {
      e.ctx.p={'product-name':'Elder Scrolls IV Oblivion [Game of the Year Edition]','console-name':system};
      e.ctx.a=candidate('B005FDUSTA','Oblivion Game of the Year Edition Xbox 360 NTSC USA',['Xbox 360']);
      assert.ok(e.run('floorAmazonCandidateMismatch(a,p,"cib",true)'),system);
    }
  });
  await test('PSVR catalog labels match PS4 games without accepting PSVR2, headsets or sequels', async () => {
    const p={id:'astro','product-name':'Astro Bot Rescue Mission','console-name':'Playstation 4','cib-price':1500};
    const good=candidate('B07FWG1KC6','ASTRO Bot Rescue Mission - PlayStation VR',['PlayStation 4']);
    const e=engine(async(route,params)=>route==='amazon/catalog'?{candidates:[good]}:
      {...offer(good,null),condition:params.cond==='new'?'New':'Used',offers:params.cond==='used'?
        [{price:3777,sub:'very_good'},{price:2984,sub:'very_good'}]:[]});
    e.ctx.p=p;e.ctx.a=good;
    assert.equal(e.run('floorAmazonCandidateMismatch(a,p,"cib",true)'),null);
    for(const label of ['PlayStation VR','PSVR','PS VR']) {
      e.ctx.a={...good,title:`ASTRO Bot Rescue Mission - ${label}`,platforms:[label]};
      assert.equal(e.run('floorAmazonCandidateMismatch(a,p,"cib",true)'),null,label);
      assert.equal(e.run('floorListingMismatch(a.title,p)'),null,label);
    }
    for(const title of ['ASTRO Bot Rescue Mission - PlayStation VR2', 'ASTRO Bot Rescue Mission - PSVR 2',
      'ASTRO Bot Rescue Mission - PlayStation VR Headset Bundle', 'ASTRO Bot Rescue Mission - PlayStation VR Deluxe Edition',
      'ASTRO Bot Rescue Mission - PlayStation VR Reborn', 'ASTRO Bot Rescue Mission French Version - PlayStation VR']) {
      e.ctx.a={...good,title};assert.ok(e.run('floorAmazonCandidateMismatch(a,p,"cib",true)'),title);
    }
    e.ctx.p5={...p,'console-name':'Playstation 5'};
    for(const label of ['PlayStation VR2','PlayStation VR 2','PSVR2','PS VR2']) {
      e.ctx.a={...good,title:`ASTRO Bot Rescue Mission - ${label}`,platforms:[label]};
      assert.equal(e.run('floorAmazonCandidateMismatch(a,p5,"cib",true)'),null,label);
      assert.ok(e.run('floorAmazonCandidateMismatch(a,p,"cib",true)'),label);
    }
    e.ctx.result=await e.fetch(p,'cib');
    assert.equal(e.ctx.result.asin,good.asin);
    assert.equal(e.run('floorAmazonLowest({product:p,condition:"cib",amazon:result})'),2984);
  });
  await test('Later catalog and offer conflicts invalidate all references from that ASIN in either order', async () => {
    for (const [name,system] of [['Dino Crisis','Playstation'],['Castlevania Dawn of Sorrow','Nintendo DS']]) {
      const p={...product,'product-name':name,'console-name':system,'cib-price':2200};
      const suspect=candidate('B000000011',name,[system]),good=candidate('B000000012',name,[system]);
      const renewal=candidate('B000000013',name+' (Renewed)',[system]);
      for (const issue of [{platforms:['Wii']},{title:'',platforms:['Wii']},{regionDetails:['Manual only']},
        {title:name+' Japan Import'},{title:name+' Special Edition'},{title:name+' (Refurbished)'}]) {
        for (const order of ['first','last','other offer']) {
          const changed={...suspect,...issue};
          const e=engine(async(route,x)=>{
            if (route==='amazon/catalog') return {candidates:x.upc?[order==='first'?changed:suspect]:[order==='last'?changed:suspect,good,renewal]};
            if (route==='floor/ai-amazon') return {decision:'match',source:'image',coverPlatform:system,ps1Case:'jewel_case'};
            const row=x.asin===suspect.asin?(order==='other offer' && x.cond==='new'?changed:suspect):x.asin===good.asin?good:renewal;
            return {...offer(row,null),condition:x.cond,offers:[{sub:x.cond==='used'?'very_good':'new',price:row.asin===good.asin?3799:row.asin===renewal.asin?2399:1999}],
              msrp:5999,msrpSource:'amazon-list-price',publishers:['Publisher'],publisherSource:'amazon-publisher'};
          });
          e.run('floorAiSet=true');
          const r=await e.fetch(p,'cib');
          assert.equal(r.asin,renewal.asin,JSON.stringify([name,order,issue]));
          assert.equal(r.references.used.asin,good.asin);
          assert.equal(r.references.new.asin,good.asin);
          assert.ok(r.msrpCandidates.length && r.msrpCandidates.every(a=>a.asin===good.asin));
          assert.ok(r.publisherCandidates.length && r.publisherCandidates.every(a=>a.asin===good.asin));
        }
      }
    }
  });
  await test('A neutral repeat does not erase a confirmed regular offer or require a second photo call',async()=>{
    const item=candidate('B000000019'), counts={images:0,offers:0};
    const e=engine(async(route,x)=>{
      if (route==='amazon/catalog') return {candidates:x.upc?[item]:[{...item,title:'',platforms:[]}]};
      if (route==='floor/ai-amazon') {counts.images++;return {decision:'match',source:'image',coverPlatform:'Super Nintendo'};}
      counts.offers++;
      return offer(item,1999);
    });
    e.run('floorAiSet=true');
    const r=await e.fetch(product,'cib');
    assert.equal(r.asin,item.asin);
    assert.deepEqual(counts,{images:1,offers:2});
  });
  await test('manufacturer MSRP survives verified lookups with no used offers and excludes wrong matches', async () => {
    const p={'product-name':'Example Adventure','console-name':'Nintendo Switch','release-date':new Date().toISOString().slice(0,10)};
    const good={asin:'B000000001',title:'Example Adventure Nintendo Switch',platforms:['Nintendo Switch'],publishers:['Nintendo'],publisherSource:'amazon-manufacturer'};
    const bad={asin:'B000000002',title:'Example Adventure Deluxe Edition Nintendo Switch',platforms:['Nintendo Switch']};
    const e=engine(async(route,params)=>{
      if(route==='amazon/catalog')return {candidates:[good,bad]};
      const c=params.asin===good.asin?good:bad;
      return {...c,found:true,condition:params.cond==='new'?'New':'Used',offers:[],count:0,
        msrp:params.asin===good.asin?5999:9999,msrpSource:'amazon-list-price'};
    });
    const r=await e.fetch(p,'cib');
    assert.ok(r.msrpCandidates.length>0);assert.ok(r.msrpCandidates.every(c=>c.asin===good.asin && c.msrp===5999));
    assert.ok(r.rejected.some(c=>c.asin===bad.asin));
    e.ctx.current={product:p,condition:'cib',amazon:r};
    assert.equal(e.run('floorResult(current).r.price'),5500);
  });
  await test('catalog prefetch is bounded at two while matching keeps barcode order and every query', async () => {
    const good=candidate('B000000001'),bad=candidate('B000000001','Final Fight Guy');
    const pending=[],calls=[];let active=0,peak=0,offers=0;
    const e=engine(async(route,params)=>{
      calls.push([route,params]);
      if(route!=='amazon/catalog'){offers++;return offer(good,2500);}
      peak=Math.max(peak,++active);
      const data=await new Promise(resolve=>pending.push({params,resolve}));active--;return data;
    });
    const task=e.fetch({...product,upc:'123456789012 123456789013 123456789014'});
    const tick=()=>new Promise(r=>setImmediate(r));
    await tick();assert.equal(pending.length,2);assert.equal(peak,2);
    pending[1].resolve({candidates:[bad]});await tick();assert.equal(pending.length,3);
    assert.equal(offers,0,'Later barcode response cannot decide identity before earlier barcode');
    pending[0].resolve({candidates:[good]});await tick();
    for(let i=2;i<4;i++){assert.ok(pending[i]);pending[i].resolve({candidates:[]});await tick();}
    const result=await task;
    assert.equal(result.asin,good.asin);assert.equal(result.offers[0].price,2500);assert.equal(peak,2);
    assert.equal(calls.filter(([r])=>r==='amazon/catalog').length,4,'All three UPCs and title query checked');
    assert.equal(offers,2,'Duplicate ASIN checks still coalesce');
  });
  await test('sealed-item Used comparisons queue together without affecting New pricing', async () => {
    const choices=[candidate('B000000001'),candidate('B000000002'),candidate('B000000003')], pending=[];
    const e=engine(async(route,params)=>{
      if(route==='amazon/catalog')return {candidates:choices};
      const c=choices.find(c=>c.asin===params.asin);
      if(params.cond==='used')await new Promise(resolve=>pending.push(resolve));
      return {...offer(c,params.cond==='new'?6000:1000),condition:params.cond==='new'?'New':'Used'};
    });
    const task=e.fetch(product,'new');await new Promise(r=>setImmediate(r));
    assert.equal(pending.length,3,'Comparisons enter batch queue together instead of serial HTTP calls');
    pending.forEach(resolve=>resolve());const result=await task;
    assert.equal(result.offers[0].price,6000);assert.equal(result.references.used.offers[0].price,1000);
  });
  await test('Loose accepts all Used grades while CIB keeps packaging-grade filters and rejects ungraded lowest', () => {
    const e=engine(async()=>{});
    e.ctx.cur={product,condition:'loose',amazon:{...candidate('B000000001'),found:true,condition:'Used',lowest:100,offers:[
      {price:1000,sub:'Acceptable'},{price:1800,sub:'Good'},{price:1400,sub:'Very Good'},
      {price:1200,sub:'LikeNew'},{price:1300,sub:'mint'},{price:100,sub:null}]}};
    assert.equal(e.run('floorAmazonLowest(cur)'),100);
    e.run('cur.condition="cib"');assert.equal(e.run('floorAmazonLowest(cur)'),1200);
    for(const offers of [[{price:1400,sub:'very_good'}],[{price:1300,sub:'like_new'}],[{price:1300,sub:'Mint'}]]) {
      e.ctx.cur.amazon.offers=offers;assert.equal(e.run('floorAmazonLowest(cur)'),offers[0].price);
    }
    for(const offers of [[{price:1000,sub:'good'}],[{price:1000,sub:'acceptable'}]]) {
      e.ctx.cur.amazon.offers=offers;assert.equal(e.run('floorAmazonLowest(cur)'),1000);
      assert.match(e.run('floorAmazonConditionFallback(cur)'),/Lower-condition fallback/);
    }
    for(const offers of [[],[{price:1000}],[{price:1000,sub:'other'}]]) {
      e.ctx.cur.amazon.offers=offers;assert.equal(e.run('floorAmazonLowest(cur)'),null);
    }
    e.run('cur.condition="loose"');e.ctx.cur.amazon.offers=[{price:1400,sub:'very_good'},{price:1200,sub:'acceptable'}];
    assert.equal(e.run('floorAmazonLowest(cur)'),1200);
    for(const product of [{'product-name':'Bash','console-name':'Skylanders'},{'product-name':'Playstation 4 Console','console-name':'Playstation 4'}]) {
      e.ctx.cur.product=product;e.ctx.cur.amazon.title=product['product-name'];e.ctx.cur.amazon.platforms=[product['console-name']];
      e.ctx.cur.amazon.offers=[{price:1000,sub:'acceptable'}];e.ctx.cur.condition='cib';
      assert.equal(e.run('floorAmazonLowest(cur)'),1000,'Game packaging policy leaves figures and hardware unchanged');
    }
  });
  await test('CIB fallback uses the best available grade across all ASINs, labels it, and keeps cheaper New', async () => {
    const first=candidate('B000000001'),second=candidate('B000000002');
    for(const grade of ['very_good','like_new','good','acceptable',null]) {
      for(const newPrice of [0,2500]) {
        const e=engine(async(route,p)=>{
          if(route==='amazon/catalog') return {candidates:[first,second]};
          const c=p.asin===first.asin?first:second;
          return {...offer(c,null),condition:p.cond==='new'?'New':'Used',offers:p.cond==='new'
            ? newPrice?[{price:newPrice,sub:'new'}]:[]
            : c===first?[{price:1000,sub:'acceptable'}]:grade?[{price:3000,sub:grade}]:[]};
        });
        const result=await e.fetch(product,'cib'); e.ctx.result=result;
        const usedPrice=['very_good','like_new','good'].includes(grade)?3000:1000;
        assert.equal(e.run('floorAmazonLowest({product,condition:"cib",amazon:result})'),newPrice?Math.min(newPrice,usedPrice):usedPrice);
        assert.equal(result.references.used.asin,usedPrice===3000?second.asin:first.asin);
        const html=e.run('floorAmazonReferencesHtml({product,condition:"cib",amazon:result},{from:"amazon"},true)');
        if(!['very_good','like_new'].includes(grade)) assert.match(html,/Lower-condition fallback/);
        else assert.doesNotMatch(html,/Lower-condition fallback/);
      }
    }
  });
  await test('lower-grade fallback cannot hide failed preferred-grade checks or bypass identity checks', async () => {
    const good=candidate('B000000001'),bad=candidate('B000000002','Final Fight 2');
    const e=engine(async(route,p)=>{
      if(route==='amazon/catalog')return {candidates:[good,bad]};
      assert.equal(p.asin,good.asin,'Wrong game never reaches offer lookup');
      if(p.cond==='new')throw Error('temporary failure');
      return {...offer(good,null),offers:[{price:3000,sub:'good'},{price:1000,sub:'acceptable'}]};
    });
    const result=await e.fetch(product,'cib');e.ctx.result=result;
    assert.equal(result.incomplete,true);
    assert.equal(e.run('floorAmazonLowest({product,condition:"cib",amazon:result})'),null);
    assert.equal(e.run('floorAmazonLowest({product,condition:"cib",amazon:result},true)'),3000);
  });
  await test('Loose compares every Used grade and New across ASINs without Good priority', async () => {
    const first=candidate('B000000001'),second=candidate('B000000002');
    for(const grade of ['acceptable','good','very_good','like_new','mint','other',null]) {
      for(const newPrice of [6000,2000]) {
        const e=engine(async(route,p)=>{
          if(route==='amazon/catalog'){assert.ok(!p.q?.endsWith('renewed'));return {candidates:[first,second]};}
          return {...offer(p.asin===first.asin?first:second,null),condition:p.cond==='new'?'New':'Used',
            offers:p.cond==='new'?[{price:newPrice,sub:'new'}]:[{price:p.asin===first.asin?4500:2500,sub:p.asin===first.asin?'good':grade}]};
        });
        const result=await e.fetch();e.ctx.result=result;
        assert.equal(e.run('floorAmazonLowest({product,condition:"loose",amazon:result})'),Math.min(newPrice,2500));
        assert.equal(result.references.used.asin,second.asin);
        assert.equal(result.newReference,newPrice<2500);
        const html=e.run('floorAmazonReferencesHtml({product,condition:"loose",amazon:result},{from:"amazon"},true)');
        assert.match(html,newPrice<2500?/Amazon New.*selected/:/Amazon Used.*selected/);
        assert.ok(result.matchNotes.some(n=>n.includes('every Used grade and New')));
      }
    }
  });
  await test('New prefers any matching New offer, otherwise falls back only to Like New across ASINs', async () => {
    const first=candidate('B000000001'),second=candidate('B000000002');
    for(const newPrice of [0,6000]) {
      const e=engine(async(route,p)=>route==='amazon/catalog'?{candidates:[first,second]}:
        {...offer(p.asin===first.asin?first:second,null),condition:p.cond==='new'?'New':'Used',
          offers:p.cond==='new'?(p.asin===second.asin&&newPrice?[{price:newPrice,sub:'new'}]:[]):
            [{price:p.asin===first.asin?4500:3500,sub:p.asin===first.asin?'like_new':'Mint'},{price:1000,sub:'very_good'}]});
      const result=await e.fetch(product,'new'); e.ctx.result=result;
      assert.equal(e.run('floorAmazonLowest({product,condition:"new",amazon:result})'),newPrice||3500);
      assert.equal(result.asin,second.asin);
      assert.equal(!!result.newLikeNewFallback,!newPrice);
      const html=e.run('floorAmazonReferencesHtml({product,condition:"new",amazon:result},{from:"amazon"},true)');
      assert.match(html,newPrice?/Amazon New.*\$60.00.*selected/:/Amazon Used · Like new.*\$35.00.*selected.*fallback/);
      if(!newPrice) {
        e.run('amazonSet=true');
        assert.match(e.run('floorAmazonHtml({product,condition:"new",amazon:result},{from:"amazon"})'),/Amazon Like New fallback offers/);
      }
    }
    for(const sub of ['very_good','good','acceptable','open_box',null]) {
      const e=engine(async(route,p)=>route==='amazon/catalog'?{candidates:[first]}:
        {...offer(first,null),condition:p.cond==='new'?'New':'Used',offers:p.cond==='new'?[]:[{price:1000,sub}]});
      e.ctx.result=await e.fetch(product,'new');
      assert.equal(e.run('floorAmazonLowest({product,condition:"new",amazon:result})'),null,sub);
    }
  });
  await test('Like New fallback checks unpriced catalog entries and cannot hide failed New or Used reads', async () => {
    const first=candidate('B000000001');
    const e=engine(async(route,p)=>route==='amazon/catalog'?{candidates:[first]}:
      {...offer(first,null),found:p.cond==='used',condition:p.cond==='new'?'New':'Used',offers:p.cond==='used'?[{price:3500,sub:'like_new'}]:[]});
    e.ctx.result=await e.fetch(product,'new');
    assert.equal(e.run('floorAmazonLowest({product,condition:"new",amazon:result})'),3500);
    for(const failCond of ['new','used']) {
      const failed=engine(async(route,p)=>{
        if(route==='amazon/catalog')return {candidates:[first]};
        if(p.cond===failCond)throw Error('temporary failure');
        return {...offer(first,null),condition:p.cond==='new'?'New':'Used',offers:p.cond==='used'?[{price:3500,sub:'like_new'}]:[]};
      });
      const result=await failed.fetch(product,'new').catch(err=>({error:err.message})); failed.ctx.result=result;
      assert.ok(result.error||result.incomplete);
      assert.equal(failed.run('floorAmazonLowest({product,condition:"new",amazon:result})'),null);
    }
  });
  await test('CIB picks cheaper Very Good or Like New across listings and keeps each condition cache separate', async () => {
    const first=candidate('B000000001'),second=candidate('B000000002');let calls=0;
    const e=engine(async(route,p)=>{calls++;return route==='amazon/catalog'?{candidates:[first,second]}:{...offer(p.asin===first.asin?first:second,null),
      condition:p.cond==='new'?'New':'Used',offers:p.cond==='new'?[{price:10000,sub:'new'}]:[
        {price:4500,sub:'good'},{price:800,sub:'acceptable'},{price:p.asin===first.asin?3000:2000,sub:p.asin===first.asin?'very_good':'like_new'}]};});
    const loose=await e.fetch(product,'loose'),cib=await e.fetch(product,'cib');
    e.ctx.loose=loose;e.ctx.cib=cib;
    assert.equal(e.run('floorAmazonLowest({product,condition:"loose",amazon:loose})'),800);
    assert.equal(e.run('floorAmazonLowest({product,condition:"cib",amazon:cib})'),2000);
    assert.equal(cib.asin,second.asin);const count=calls;await e.fetch(product,'loose');await e.fetch(product,'cib');assert.equal(calls,count);
    e.run('amazonSet=true');
    const html=e.run('floorAmazonHtml({product,condition:"cib",amazon:cib},{from:"amazon"})');
    assert.match(html,/Used · Like new/);assert.match(html,/Not used for this condition/);assert.match(html,/lowest eligible/);
  });
  await test('condition switches reload Amazon and stale Loose responses cannot overwrite CIB', async () => {
    const e=engine(async()=>{}),jobs=[];
    e.ctx.fetchGrades=(_p,condition)=>new Promise(resolve=>jobs.push({condition,resolve}));
    e.run('amazonSet=true; renderFloorPricer=()=>{}; fetchFloorAmazon=fetchGrades; floorCur={product,condition:"loose",amazon:null};');
    const old=e.run('loadFloorAmazon()');
    e.ctx.event={target:{closest:selector=>selector==='[data-floor-cond]'?{dataset:{floorCond:'cib'}}:null}};
    e.run('onFloorPricerClick(event)');assert.equal(jobs.length,2);assert.equal(jobs[1].condition,'cib');
    jobs[1].resolve({found:false,marker:'cib'});await new Promise(setImmediate);
    jobs[0].resolve({found:false,marker:'loose'});await old;
    assert.equal(e.run('floorCur.amazon.marker'),'cib');
  });

  await test('all UPC candidates are checked before offers; wrong game, platform and French variant cannot win', async () => {
    const good = candidate('B000000001'), calls = [];
    const e = engine(async (route, params) => { calls.push([route, params]);
      if (route === 'amazon/catalog') return { candidates: [candidate('B000000002', 'Final Fight Guy'), candidate('B000000003', 'Final Fight', ['Sega CD']), candidate('B000000004', 'Final Fight French Version'), good, good] };
      assert.equal(params.asin, good.asin); return offer(good, 2500);
    });
    const result = await e.fetch(); assert.equal(result.asin, good.asin); assert.equal(result.rejected.length, 3);
    assert.equal(calls.length, 4); assert.equal(result.searched, true);
  });
  await test('New evidence about a cached ASIN can disqualify stale offers without repricing another edition', async () => {
    for (const [title,system] of [['Mortal Kombat 3','Super Nintendo'],['Super Monkey Ball 2','Gamecube']]) {
      const first=candidate('B000000561',title,[system]), next=candidate('B000000562',title,[system]);
      for(const [extra,expected] of [
        [{title:title+' Deluxe Edition'},next],[{regionDetails:['Japanese import NTSC-J']},next],
        [{platforms:['Sega Dreamcast']},next],[{title:title+' (Renewed)'},next],
        [{platforms:[]},first],[{asin:'B000000563',title:title+' Deluxe Edition'},first]
      ]){
        const calls=[];
        const e=engine(async(route,params)=>{
          if(route==='amazon/catalog') return {candidates:[first,next]};
          if(route==='floor/ai-amazon'){
            calls.push(params.asin);
            return {decision:'match',source:'image',coverPlatform:system,evidence:title};
          }
          assert.equal(route,'amazon/offers');
          return params.asin===first.asin
            ? {...offer(first,1999),catalogEvidence:{...first,...extra}}
            : offer(next,3999);
        });
        e.run('floorAiSet=true');
        const result=await e.fetch({...product,'product-name':title,'console-name':system,'cib-price':2200},'cib');
        assert.equal(result.asin,expected.asin);
        assert.equal(result.references.used.asin,expected.asin);
        assert.equal(result.references.new.asin,expected.asin);
        assert.equal(calls.length,expected===first?2:1);
      }
    }
  });
  await test('Incomplete barcode hits do not hide a complete title match or clear earlier conflicts', async () => {
    for (const [title,system] of [['Okami HD','Playstation 4'],['Lost Odyssey','Xbox 360']]) {
      const p={'product-name':title,'console-name':system,upc:'001234567890','cib-price':2500};
      const valid=candidate('B000000554',title,[system]);
      for (const [early,ok] of [
        [{title:''},true],[{title:'  ',platforms:[]},true],[{title:'',platforms:['Wii U']},false],
        [{title:'',regionDetails:['Japanese version NTSC-J']},false],
        [{title:title+' [Greatest Hits]'},false],[{title:'',publishers:['Generic']},false]
      ]) {
        let offers=0, reviews=0;
        const e=engine(async(route,params)=>{
          if (route==='amazon/catalog') return {candidates:params.upc?[{...valid,...early}]:[valid,valid]};
          if (route==='floor/ai-amazon') {
            reviews++;
            return {decision:'match',source:'image',coverPlatform:system};
          }
          assert.equal(route,'amazon/offers');
          offers++;
          return offer(valid,params.cond==='used'?2350:3100);
        });
        e.run('floorAiSet=true');
        e.ctx.result=await e.fetch(p,'cib');
        assert.equal(e.run('floorAmazonLowest({product:p,condition,amazon:result})'),ok?2350:null,title+JSON.stringify(early));
        assert.equal(offers,ok?2:0);
        assert.equal(reviews,ok?1:0);
      }
    }
  });
  await test('wrong barcode falls back to title/platform and links the cheapest verified ASIN', async () => {
    const a = candidate('B000000001'), b = candidate('B000000002', 'Final Fight SNES'); const calls = [];
    const e = engine(async (route, params) => { calls.push([route, params]);
      if (route === 'amazon/catalog') return { candidates: params.upc ? [candidate('B000000003', 'Final Fight Guy')] : [a, b, candidate('B000000004', 'Final Fight Sega CD', ['Sega CD'])] };
      return offer(params.asin === a.asin ? a : b, params.asin === a.asin ? 4000 : 2200);
    });
    const result = await e.fetch(); assert.equal(result.asin, b.asin); assert.equal(result.url, b.url);
    assert.equal(result.matchMethod, 'title/platform search'); assert.equal(result.offers[0].price, 2200);
    assert.equal(calls[1][1].q, 'Final Fight Super Nintendo'); assert.equal(calls.length, 6);
    e.ctx.result = result; e.run('amazonSet=true');
    const html = e.run('floorAmazonHtml({product,condition:"loose",amazon:result},{from:"amazon"})');
    assert.ok(html.includes(b.url)); assert.ok(!html.includes('B000000003')); assert.ok(html.includes('Compared 2 verified'));
  });
  await test('missing UPC searches directly and requires positive platform evidence', async () => {
    const calls = [], good = candidate('B000000001', 'Final Fight - Super NES', []);
    const e = engine(async (route, params) => { calls.push([route, params]);
      if (route === 'amazon/catalog') return { candidates: [candidate('B000000002', 'Final Fight', []), good] };
      return { ...offer(good, params.cond === 'new' ? 4500 : 2500), condition: params.cond === 'new' ? 'New' : 'Used' };
    });
    const result = await e.fetch({ ...product, upc: '' }, 'new'); assert.equal(result.asin, good.asin);
    assert.equal(calls.length, 4, 'The separate CIB floor also compares Renewed');
    assert.equal(result.offers[0].price,4500);assert.equal(result.references.used.offers[0].price,2500);
    assert.ok(result.rejected[0].reason.includes('platform'));
  });
  await test('offer response identity is rechecked even after a matching catalog result', async () => {
    const e = engine(async (route, params) => route === 'amazon/catalog' ? { candidates: params.upc ? [candidate('B000000001')] : [] }
      : offer(candidate('B000000001', 'Final Fight Guy'), 50000));
    const r = await e.fetch(); assert.equal(r.found, false); assert.ok(r.matchNotes.some(n => n.includes('No verified')));
  });
  await test('failed lookups are retried and cache keys include product identity and condition', async () => {
    let fail = true, calls = 0;
    const e = engine(async (route, params) => { calls++; if (fail) throw Error('Temporary API failure');
      return route === 'amazon/catalog' ? { candidates: [candidate('B000000001')] } : offer(candidate('B000000001'), 2500); });
    await assert.rejects(e.fetch(), /Temporary/); fail = false;
    await e.fetch(); const looseCalls = calls; await e.fetch(product, 'cib'); assert.ok(calls > looseCalls, 'Loose and CIB have separate result caches'); const after = calls; await e.fetch(product, 'cib'); assert.equal(calls, after);
    await e.fetch(product, 'new'); assert.equal(calls, after + 4);
    const other = await e.fetch({ ...product, id: '2', 'product-name': 'Final Fight Guy' });
    assert.equal(other.found, false); assert.ok(calls > after + 2);
  });
  await test('fallback preserves condition, specific premiums and the lowest-offer baseline', async () => {
    const p = { ...product, 'release-date': '2019-11-15', 'product-name': 'Pokemon Shield', 'console-name': 'Nintendo Switch' };
    const good = candidate('B000000001', 'Pokemon Shield - Nintendo Switch', ['Nintendo Switch']);
    const e = engine(async (route, params) => route === 'amazon/catalog' ? { candidates: params.upc ? [] : [good] } : offer(good, 6000));
    e.ctx.result = await e.fetch(p, 'cib'); e.ctx.p = p;
    const r = e.run('floorResult({product:p,condition:"cib",sales:{cib:[{title:"Pokemon Shield Nintendo Switch complete",price:5000}]},amazon:result})');
    assert.equal(r.b.basis, 6000); assert.equal(r.premium.pct, 10); assert.equal(r.r.price, 6500);
    assert.ok(r.b.checks.some(n => n.includes('title/platform')));
  });
  await test('unpriced UPC match searches other listings and does not mislabel a missing price', async () => {
    const good = candidate('B000000001');
    const e = engine(async (route, params) => route === 'amazon/catalog' ? { candidates: params.upc ? [good] : [] } : offer(good, null));
    const r = await e.fetch(); assert.equal(r.found, true); assert.equal(r.asin, good.asin); assert.equal(r.offers.length, 0); assert.equal(r.searched, true);
  });
  await test('more than 24 matching offers finish automatically while failed offer checks remain partial', async () => {
    const candidates = Array.from({length:26},(_,i)=>candidate('B'+String(i).padStart(9,'0')));
    const many = engine(async (route, params) => route === 'amazon/catalog' ? {candidates}
      : offer(candidates.find(c=>c.asin===params.asin),params.asin===candidates.at(-1).asin?2000:2500));
    const completeMany = await many.fetch(); assert.equal(completeMany.incomplete, undefined);
    assert.equal(completeMany.asin,candidates.at(-1).asin, 'last offer can supply the lowest price without Continue');
    many.ctx.result = completeMany;
    assert.equal(many.run('floorAmazonLowest({product,condition:"loose",amazon:result})'),2000);
    const broken = engine(async (route, params) => {
      if (route === 'amazon/catalog') return { candidates: [candidate('B000000001'), candidate('B000000002')] };
      if (params.asin === 'B000000002') throw Error('Offer lookup failed'); return offer(candidate('B000000001'), 99900);
    });
    const partial = await broken.fetch(); assert.equal(partial.incomplete,true); assert.match(partial.searchError,/Offer lookup failed/);
  });
  await test('Lollipop Chainsaw PS3 finds renewed offers only after regular listings are unpriced', async () => {
    const p = { ...product, 'product-name': 'Lollipop Chainsaw', 'console-name': 'Playstation 3' };
    const regular = candidate('B000000001', 'Lollipop Chainsaw - PS3', ['PlayStation 3']);
    const renewed = candidate('B000000002', 'Lollipop Chainsaw - PS3 (Renewed)', ['PlayStation 3']);
    const calls = [];
    const e = engine(async (route, params) => {
      calls.push([route, params]);
      if (route === 'amazon/catalog') return { candidates: params.q?.endsWith('renewed') ? [renewed] : [regular, renewed] };
      if (params.asin === regular.asin) return offer(regular, null);
      return { ...offer(renewed, params.cond === 'new' ? 9999 : 11000), condition: params.cond === 'new' ? 'New' : 'Used' };
    });
    const result = await e.fetch(p, 'cib');
    assert.equal(result.asin, renewed.asin); assert.equal(result.renewedFallback, true); assert.equal(result.offers[0].price, 9999);
    assert.deepEqual(calls.filter(([route])=>route==='amazon/catalog').map(([,p])=>p.q || p.upc),
      [product.upc,'Lollipop Chainsaw Playstation 3','Lollipop Chainsaw Playstation 3 renewed']);
    assert.equal(calls.filter(([route]) => route === 'amazon/offers').length, 4);
    e.ctx.result = result; e.ctx.p = p;
    const priced = e.run('floorResult({product:p,condition:"cib",sales:{cib:[{title:"Lollipop Chainsaw PS3 complete",price:12999}]},amazon:result})');
    assert.equal(priced.b.basis, 12999); assert.equal(priced.b.from, 'sale');
    assert.equal(priced.b.referenceMin, 12999); assert.equal(priced.r.price, 13000);
    assert.ok(priced.b.checks.some(n => n.includes('Renewed fallback')));
    e.run('amazonSet=true');
    assert.match(e.run('floorAmazonHtml({product:p,condition:"cib",amazon:result},{from:"amazon"})'), /Amazon Renewed fallback offers/);
  });
  await test('regular priced offers always take priority over cheaper or higher renewed offers', async () => {
    for (const viaSearch of [false, true]) {
      const good = candidate('B000000001'), renewed = candidate('B000000002', 'Final Fight SNES (Renewed)');
      const e = engine(async (route, params) => {
        if (route === 'amazon/catalog') {
          assert.ok(!params.q?.endsWith('renewed'));
          return { candidates: viaSearch && params.upc ? [renewed] : [renewed, good] };
        }
        assert.equal(params.asin, good.asin); return offer(good, 2500);
      });
      const result = await e.fetch(); assert.equal(result.asin, good.asin); assert.equal(result.renewedFallback, false);
    }
  });
  await test('used/CIB Amazon reference uses cheaper New while premiums and source floors remain intact', async () => {
    const p={...product,'release-date':'2019-11-15','product-name':'Pokemon Shield','console-name':'Nintendo Switch'};
    const good=candidate('B000000001','Pokemon Shield Nintendo Switch',['Nintendo Switch']);
    const e=engine(async(route,params)=>{
      if(route==='amazon/catalog') return {candidates:[good]};
      return {...offer(good,params.cond==='new'?6000:9000),condition:params.cond==='new'?'New':'Used'};
    });
    const result=await e.fetch(p,'cib');assert.equal(result.newReference,true);assert.equal(result.renewedFallback,false);
    assert.equal(result.offers[0].price,6000);e.ctx.p=p;e.ctx.result=result;e.run('amazonSet=true');
    const cur='{product:p,condition:"cib",sales:{cib:[{title:"Pokemon Shield Nintendo Switch CIB",price:5000}]},amazon:result}';
    const priced=e.run(`floorResult(${cur})`);assert.equal(priced.premium.pct,10);assert.equal(priced.r.price,6500);
    assert.match(e.run(`floorAmazonHtml(${cur},{from:"amazon"})`),/Amazon new offers/);
    assert.equal(e.run('floorResult({product:{...p,"gamestop-price":10000},condition:"cib",sales:{cib:[]},amazon:result}).b.basis'),10000);
    assert.equal(e.run('floorResult({product:p,condition:"cib",sales:{cib:[{title:"Pokemon Shield Nintendo Switch CIB",price:11000}]},amazon:result}).b.basis'),11000);
  });
  await test('CIB selects the lower eligible Used or New price, preferring Used on a tie', async () => {
    for(const newPrice of [1500,2500,9000]) {
      const good=candidate('B000000001');
      const e=engine(async(route,params)=>route==='amazon/catalog'?{candidates:[good]}:offer(good,params.cond==='new'?newPrice:2500));
      const result=await e.fetch(product,'cib');assert.equal(result.offers[0].price,Math.min(newPrice,2500));assert.equal(result.newReference,newPrice<2500);
    }
  });
  await test('They Always Run CIB uses 29.99 New over 41.99 Like New and rounds to 30', async () => {
    const p={id:'they-run','product-name':'They Always Run','console-name':'Playstation 4','cib-price':1635,'gamestop-price':1499};
    const good=candidate('B000000001','They Always Run Playstation 4',['Playstation 4']);
    const e=engine(async(route,params)=>route==='amazon/catalog'?{candidates:[good]}:
      {...offer(good,null),condition:params.cond==='new'?'New':'Used',offers:[{price:params.cond==='new'?2999:4199,sub:params.cond==='new'?'new':'like_new'}]});
    e.ctx.result=await e.fetch(p,'cib');e.ctx.p=p;e.run('amazonSet=true');
    assert.equal(e.ctx.result.newReference,true);
    assert.equal(e.run('floorResult({product:p,condition:"cib",amazon:result,sales:{cib:[{price:2254,title:"They Always Run PS4 CIB"}]}}).r.price'),3000);
    assert.match(e.run('floorAmazonReferencesHtml({product:p,condition:"cib",amazon:result},{from:"amazon"},true)'),/Amazon New.*\$29.99.*selected/);
  });
  await test('separate Used/New links retain their prices and distinguish the selected reference from the shelf baseline', async () => {
    const used=candidate('B000000001'),fresh=candidate('B000000002');
    const e=engine(async(route,params)=>route==='amazon/catalog'?{candidates:[used,fresh]}
      : {...offer(params.asin===used.asin?used:fresh,params.cond==='used'?(params.asin===used.asin?4000:5000):(params.asin===fresh.asin?3000:6000)),condition:params.cond==='new'?'New':'Used'});
    const result=await e.fetch(product,'cib');assert.equal(result.references.used.asin,used.asin);assert.equal(result.references.new.asin,fresh.asin);
    assert.equal(result.asin,fresh.asin);assert.equal(result.offers[0].price,3000, "Cheaper New prices CIB, with both references visible");
    e.ctx.result=result;e.run('amazonSet=true');
    const html=e.run('floorAmazonReferencesHtml({product,condition:"cib",amazon:result},{from:"sale"})');
    assert.ok(html.includes(used.url)&&html.includes(fresh.url));assert.match(html,/\$40\.00/);assert.match(html,/\$30\.00/);
    assert.match(html,/Selected Amazon reference/);assert.doesNotMatch(html,/Sets baseline/);
    assert.match(e.run('floorAmazonReferencesHtml({product,condition:"cib",amazon:result},{from:"amazon"})'),/Sets baseline/);
    const pinned=e.run('floorAmazonReferencesHtml({product,condition:"cib",amazon:result},{from:"amazon"},true)');
    assert.match(pinned,/Amazon Used/);assert.match(pinned,/Amazon New/);assert.match(pinned,/selected/);
    e.ctx.result.incomplete=true;
    assert.doesNotMatch(e.run('floorAmazonReferencesHtml({product,condition:"cib",amazon:result},{from:"sale"},true)'),/selected/);
  });
  await test('Used comparisons on a sealed item never price it and a display-only failure does not block New', async () => {
    const good=candidate('B000000001');
    for(const fail of [false,true]) {
      const e=engine(async(route,params)=>{
        if(route==='amazon/catalog')return {candidates:[good]};
        if(params.cond==='used'&&fail)throw Error('Used unavailable');
        return {...offer(good,params.cond==='new'?6000:1000),condition:params.cond==='new'?'New':'Used'};
      });
      const result=await e.fetch(product,'new');assert.equal(result.incomplete,undefined);assert.equal(result.offers[0].price,6000);
      e.ctx.result=result;
      assert.equal(e.run('floorAmazonLowest({product,condition:"new",amazon:result})'),6000);
      const html=e.run('floorAmazonReferencesHtml({product,condition:"new",amazon:result},{from:"amazon"})');
      if(fail)assert.match(html,/Unavailable: Used unavailable/);else assert.match(html,/\$10\.00/);
    }
  });
  await test('CIB compares delivered Renewed against New even when regular Used is absent', async () => {
    for(const [newPrice,renewedPrice,usedPrice,expected] of [[7394,7024,null,'renewed'],[6000,7024,null,null],
      [6000,null,null,null],[6000,6000,null,null],[7394,7024,5500,'used'],[7394,7024,8000,'renewed'],
      [9000,8500,9500,'new'],[6000,6000,7000,'new']]) {
      const p={...product,'cib-price':4000};
      const regular=candidate('B000000001'),renewed=candidate('B000000002','Final Fight SNES (Renewed)');let renewedChecked=false;
      const e=engine(async(route,params)=>{
        if(route==='amazon/catalog') {if(params.q?.endsWith('renewed')){renewedChecked=true;return {candidates:[renewed]};}return {candidates:[regular]};}
        const item=params.asin===regular.asin?regular:renewed;
        return {...offer(item,item===regular?(params.cond==='new'?newPrice:usedPrice):renewedPrice),condition:params.cond==='new'?'New':'Used'};
      });
      const result=await e.fetch(p,'cib');assert.equal(renewedChecked,true);
      assert.equal(!!result.renewedFallback,expected==='renewed');
      e.ctx.result=result;assert.equal(e.run('floorAmazonLowest({product:p,condition:"cib",amazon:result})'),
        ({renewed:renewedPrice,used:usedPrice,new:newPrice})[expected] ?? null);
      assert.equal(result.references.new.offers[0].price,newPrice);
    }
  });
  await test('New-only CIB reference still excludes wrong games and foreign editions', async () => {
    const good=candidate('B000000001','Final Fight SNES Factory Sealed'),bad=candidate('B000000002','Final Fight Guy SNES Factory Sealed'),french=candidate('B000000003','Final Fight French Version SNES Factory Sealed');
    const e=engine(async(route,params)=>{
      if(route==='amazon/catalog') return {candidates:[good,bad,french]};
      assert.equal(params.asin,good.asin);return {...offer(good,params.cond==='new'?6000:null),condition:params.cond==='new'?'New':'Used'};
    });
    const result=await e.fetch(product,'cib');assert.equal(result.references.new.asin,good.asin);e.ctx.result=result;assert.equal(e.run('floorAmazonLowest({product,condition:"cib",amazon:result})'),null);
    assert.ok(result.rejected.some(r=>r.asin===bad.asin));assert.ok(result.rejected.some(r=>r.asin===french.asin));
  });
  await test('New-only Amazon does not raise Loose/CIB, retains display, and still prices sealed inventory', async () => {
    const p={'product-name':'LEGO Marvel Super Heroes 2','console-name':'Xbox One','loose-price':814,'cib-price':814,'new-price':1200};
    const good=candidate('B000000001','LEGO Marvel Super Heroes 2 Xbox One',['Xbox One']);
    for(const condition of ['loose','cib','new']) {
      const e=engine(async(route,params)=>route==='amazon/catalog'?{candidates:[good]}:
        {...offer(good,params.cond==='new'?2400:null),condition:params.cond==='new'?'New':'Used'});
      e.ctx.result=await e.fetch(p,condition);e.ctx.p=p;e.ctx.condition=condition;e.run('amazonSet=true');
      const cur='{product:p,condition,amazon:result,sales:{loose:[],cib:[],new:[]}}';
      assert.equal(e.run(`floorAmazonLowest(${cur})`),condition==='new'?2400:null);
      const priced=e.run(`floorResult(${cur})`);
      assert.equal(priced.b.from,condition==='new'?'amazon':'pricecharting');
      assert.equal(priced.b.basis,condition==='new'?2400:814);
      const html=e.run(`floorAmazonReferencesHtml(${cur},floorResult(${cur}).b)`);
      assert.match(html,/\$24\.00/);
      if(condition!=='new') {
        assert.match(html,/Reference only · no eligible Used offer/);
        assert.doesNotMatch(html,/Sets baseline/);
        assert.match(e.run(`floorAmazonHtml(${cur},floorResult(${cur}).b)`),/New only; reference only/);
      }
    }
  });
  await test('Loose waits for New failures to recover and does not reuse an incomplete higher Used price', async () => {
    const good=candidate('B000000001');let fail=true,usedCalls=0;
    const e=engine(async(route,p)=>{
      if(route==='amazon/catalog')return {candidates:[good]};
      if(p.cond==='used'){usedCalls++;return {...offer(good,4500),condition:'Used'};}
      if(fail)throw Error('New lookup rate limited');return {...offer(good,2800),condition:'New'};
    });
    e.ctx.result=await e.fetch();assert.equal(e.ctx.result.incomplete,true);
    assert.equal(e.run('floorAmazonLowest({product,condition:"loose",amazon:result})'),null);
    fail=false;e.ctx.result=await e.fetch();assert.equal(e.ctx.result.incomplete,undefined);
    assert.equal(e.run('floorAmazonLowest({product,condition:"loose",amazon:result})'),2800);assert.equal(usedCalls,1);
  });
  await test('Loose leaves New-only reference-only and retains Renewed when both regular conditions lack offers', async () => {
    for(const fresh of [3000,null]) {
      const regular=candidate('B000000001'),renewed=candidate('B000000002','Final Fight SNES (Renewed)');let renewedChecked=false;
      const e=engine(async(route,p)=>{
        if(route==='amazon/catalog'){if(p.q?.endsWith('renewed')){renewedChecked=true;return {candidates:[renewed]};}return {candidates:[regular]};}
        return {...offer(p.asin===regular.asin?regular:renewed,p.asin===regular.asin?(p.cond==='new'?fresh:null):2000),condition:p.cond==='new'?'New':'Used'};
      });
      e.ctx.result=await e.fetch();assert.equal(renewedChecked,fresh===null);
      assert.equal(e.run('floorAmazonLowest({product,condition:"loose",amazon:result})'),fresh ? null : 2000);
    }
  });
  await test('CIB waits for a failed New check, then resumes to select the cheaper New price', async () => {
    const good=candidate('B000000001');let fail=true,usedCalls=0;
    const e=engine(async(route,params)=>{
      if(route==='amazon/catalog')return {candidates:[good]};
      if(params.cond==='used'){usedCalls++;return offer(good,9000);}
      if(fail)throw Error('New offers unavailable');return {...offer(good,6000),condition:'New'};
    });
    e.ctx.result=await e.fetch(product,'cib');assert.equal(e.ctx.result.incomplete,true);
    assert.equal(e.run('floorAmazonLowest({product,condition:"cib",amazon:result})'),null);assert.equal(usedCalls,1);
    fail=false;e.ctx.result=await e.fetch(product,'cib');assert.equal(e.ctx.result.incomplete,undefined);
    assert.equal(e.run('floorAmazonLowest({product,condition:"cib",amazon:result})'),6000);assert.equal(usedCalls,1);
  });
  await test('renewed fallback still rejects wrong games, platforms, imports, editions, bundles and digital copies', async () => {
    const bad = [candidate('B000000001', 'Final Fight Guy (Renewed)'), candidate('B000000002', 'Final Fight Sega CD (Renewed)', ['Sega CD']),
      candidate('B000000003', 'Final Fight French Version (Renewed)'), candidate('B000000004', 'Final Fight Special Edition (Renewed)'),
      candidate('B000000005', 'Final Fight + Street Fighter Bundle (Renewed)'), candidate('B000000006', 'Final Fight Digital Download Code (Renewed)'),
      candidate('B000000007', 'Final Fight (Renewed)', [])];
    const e = engine(async (route, params) => {
      assert.equal(route, 'amazon/catalog'); return { candidates: params.q?.endsWith('renewed') ? bad : [] };
    });
    const result = await e.fetch(); assert.equal(result.found, false); assert.equal(result.rejected.length, bad.length);
  });
  await test('renewed fallback rechecks offer identity and cannot price sealed copies', async () => {
    const renewed = candidate('B000000001', 'Final Fight SNES (Renewed)');
    const e = engine(async (route, params) => route === 'amazon/catalog' ? { candidates: [renewed] }
      : offer({ ...renewed, title: 'Final Fight Guy SNES (Renewed)' }, 99900));
    assert.equal((await e.fetch()).found, false);
    const sealed = engine(async (route, params) => {
      assert.equal(route, 'amazon/catalog'); assert.ok(!params.q?.endsWith('renewed')); return { candidates: [renewed] };
    });
    assert.equal((await sealed.fetch(product, 'new')).found, false);
    sealed.ctx.result = { ...offer(renewed, 2500), renewedFallback: true };
    assert.equal(sealed.run('floorAmazonLowest({product,condition:"new",amazon:result})'), null);
  });
  await test('renewed failures and missing prices are not represented as a priced fallback', async () => {
    const renewed = candidate('B000000001', 'Final Fight SNES (Renewed)');
    const e = engine(async (route) => route === 'amazon/catalog' ? { candidates: [renewed] } : offer(renewed, null));
    const result = await e.fetch(); assert.equal(result.offers.length, 0);
    assert.ok(result.matchNotes.some(n => n.includes('no Amazon price used')));
    const failed = engine(async (route, params) => {
      if (route === 'amazon/catalog') return { candidates: [renewed] };
      if (params.cond === 'new') throw Error('Renewed lookup failed'); return offer(renewed, 9000);
    });
    const partial = await failed.fetch(); assert.equal(partial.incomplete,true); assert.match(partial.searchError,/Renewed lookup failed/);
    failed.ctx.result=partial;
    assert.equal(failed.run('floorAmazonLowest({product,condition:"loose",amazon:result})'),null);
  });
  await test('specific premiums remain applied after the three-source maximum with Renewed', async () => {
    const p = { ...product, 'release-date': '2019-11-15', 'product-name': 'Pokemon Shield', 'console-name': 'Nintendo Switch' };
    const renewed = candidate('B000000001', 'Pokemon Shield Nintendo Switch (Renewed)', ['Nintendo Switch']);
    const e = engine(async (route) => route === 'amazon/catalog' ? { candidates: [renewed] } : offer(renewed, 6000));
    e.ctx.result = await e.fetch(p, 'cib'); e.ctx.p = p;
    const result = e.run('floorResult({product:p,condition:"cib",sales:{cib:[{title:"Pokemon Shield Nintendo Switch",price:9000}]},amazon:result})');
    assert.equal(result.b.basis, 9000); assert.equal(result.premium.pct, 10); assert.equal(result.r.price, 10000);
  });
  await test('Renewed and regular Amazon both use the three-source maximum', () => {
    const e = engine(async () => { throw Error('No network needed'); });
    e.ctx.result = { ...offer(candidate('B000000001', 'Final Fight SNES (Renewed)'), 9999), renewedFallback: true };
    let priced = e.run('floorResult({product:{...product,"gamestop-price":11000},condition:"cib",sales:{cib:[{title:"Final Fight SNES complete",price:12999}]},amazon:result})');
    assert.equal(priced.b.basis, 12999); assert.equal(priced.b.from, 'sale'); assert.equal(priced.r.price, 13000);
    priced = e.run('floorResult({product:{...product,"gamestop-price":14000},condition:"cib",sales:{cib:[{title:"Final Fight SNES complete",price:12999}]},amazon:result})');
    assert.equal(priced.b.from, 'gamestop'); assert.equal(priced.b.basis, 14000);
    e.ctx.result = offer(candidate('B000000001'), 9999);
    priced = e.run('floorResult({product,condition:"cib",sales:{cib:[{title:"Final Fight SNES complete",price:12999}]},amazon:result})');
    assert.equal(priced.b.basis, 12999); assert.equal(priced.r.price, 13000);
  });
  await test('specific discounts and missing-manual rules outrank the renewed baseline', () => {
    const e = engine(async () => { throw Error('No network needed'); });
    e.ctx.p = { ...product, 'product-name': 'Pokemon Black', 'console-name': 'Nintendo DS', 'gamestop-price': 14500 };
    e.ctx.result = { ...offer(candidate('B000000001', 'Pokemon Black Nintendo DS (Renewed)', ['Nintendo DS']), 15000), renewedFallback: true };
    const discounted = e.run('floorResult({product:p,condition:"cib",sales:{cib:[{title:"Pokemon Black Nintendo DS complete",price:20000}]},amazon:result})');
    assert.equal(discounted.b.basis, 20000); assert.equal(discounted.premium.pct, -14); assert.equal(discounted.r.price, 17000);
    e.ctx.result = { ...offer(candidate('B000000001', 'Final Fight SNES (Renewed)'), 9999), renewedFallback: true };
    const manual = e.run('floorResult({product,condition:"cib",manualMissing:true,sales:{cib:[{title:"Final Fight SNES complete",price:12999}]},amazon:result})');
    assert.equal(manual.b.basis, 12999); assert.ok(manual.r.price < 12999);
  });
  await test('priced barcode matches still compare title results, every known UPC, and subsequent catalog pages', async () => {
    const calls = [], a = candidate('B000000001'), b = candidate('B000000002'), c = candidate('B000000003');
    const e = engine(async (route, params) => {
      calls.push([route, params]);
      if (route === 'amazon/catalog') {
        if (params.upc) return { candidates: [params.upc === '123456789012' ? a : b] };
        return params.pageToken ? { candidates: [a, c] } : { candidates: [a], more: true, nextToken: 'page-two' };
      }
      const item = [a,b,c].find(x => x.asin === params.asin);
      return offer(item, {B000000001:4000,B000000002:3000,B000000003:2500}[item.asin]);
    });
    const r = await e.fetch({...product,upc:'123456789012, 123456789013'});
    assert.equal(r.asin,c.asin); assert.equal(r.offers[0].price,2500);
    assert.equal(calls.filter(([route]) => route === 'amazon/offers').length,6, 'each ASIN and condition requested once');
    assert.ok(calls.some(([,p]) => p.pageToken === 'page-two'));
  });
  await test('variant and standard Amazon prices stay separate while standard price can raise the baseline', async () => {
    const p = {...product,'product-name':'Final Fight [Special Edition]'};
    const special = candidate('B000000001','Final Fight Special Edition SNES'), regular = candidate('B000000002','Final Fight SNES');
    const e = engine(async (route, params) => route === 'amazon/catalog' ? {candidates:[special,regular]}
      : offer(params.asin === special.asin ? special : regular,params.asin === special.asin ? 2000 : 2500));
    const r = await e.fetch(p,'cib');
    assert.equal(r.asin,special.asin); assert.equal(r.offers[0].price,2000);
    assert.equal(r.standard.asin,regular.asin); assert.equal(r.standard.offers[0].price,2500);
    e.ctx.variant = p; e.ctx.result = r;
    assert.equal(e.run('floorResult({product:variant,condition:"cib",sales:{cib:[]},amazon:result}).r.price'),2500);
  });
  await test('missing edition uses standard Amazon fallback and exposes its condition prices without relabeling the match', async () => {
    const p = {...product, 'product-name':'Witcher 3: Wild Hunt [With Bonus Content]', 'console-name':'Playstation 4'};
    const regular = candidate('B000000002', 'Witcher 3 Wild Hunt PS4', ['Playstation 4']);
    const calls = [];
    const e = engine(async (route, params) => {
      calls.push([route, params]);
      return route === 'amazon/catalog' ? {candidates:[regular]} : offer(regular, params.cond === 'used' ? 4000 : 5000);
    });
    const r = await e.fetch(p,'cib');
    assert.equal(r.found,false,'standard listing does not become a false edition match');
    assert.equal(r.standard.asin,regular.asin);
    assert.ok(calls.some(([route,p]) => route === 'amazon/catalog' && p.q === 'Witcher 3: Wild Hunt Playstation 4'));
    e.ctx.result=r;e.ctx.variant=p;
    e.run('amazonSet=true; example={product:variant,condition:"cib",sales:{cib:[]},amazon:result}; basis=floorResult(example).b;');
    assert.equal(e.run('floorResult(example).r.price'),4000);
    assert.equal(e.run('basis.from'),'standard');
    const pin=e.run('floorAmazonReferencesHtml(example,basis,true)'), body=e.run('floorAmazonHtml(example,basis)');
    assert.match(pin,/Standard Amazon Used/); assert.match(pin,/\$40\.00/); assert.match(pin,/\$50\.00/);
    assert.ok(pin.includes(regular.url));
    assert.match(body,/Standard-game Amazon fallback/); assert.match(body,/Sets baseline/);
    assert.match(body,/No verified Amazon match for this edition/);
    assert.match(e.run('floorStandardHtml(basis)'),/Used · Very good/);
    e.run('example.amazon.standard.incomplete=true; basis=floorResult(example).b');
    assert.doesNotMatch(e.run('floorAmazonReferencesHtml(example,basis,true)'),/Standard Amazon/,'incomplete checks cannot become a usable fallback');
  });
  await test('variant and standard searches overlap, share requests and still wait for both prices', async () => {
    const p={...product,upc:'','product-name':'Final Fight [Special Edition]'};
    const special=candidate('B000000001','Final Fight Special Edition SNES'), regular=candidate('B000000002','Final Fight SNES');
    const calls=[];let release,finished=false;
    const gate=new Promise(resolve=>{release=resolve;});
    const e=engine(async(route,params)=>{
      calls.push([route,params]);
      if(route==='amazon/offers') return offer(params.asin===special.asin?special:regular,params.asin===special.asin?2000:2500);
      if(params.q.includes('Special Edition')) {await gate;return {candidates:[special]};}
      return {candidates:[regular]};
    });
    const pending=e.fetch(p,'cib').then(r=>{finished=true;return r;});
    await new Promise(setImmediate);
    assert.ok(calls.some(([r,v])=>r==='amazon/offers'&&v.asin===regular.asin),'standard offer starts while specific edition is still searching');
    assert.equal(finished,false,'cannot finish until both searches resolve');
    release();const result=await pending;
    assert.equal(result.asin,special.asin);assert.equal(result.standard.asin,regular.asin);
    assert.equal(calls.filter(([r,v])=>r==='amazon/catalog'&&v.q==='Final Fight Super Nintendo').length,1,'overlapping base-title request is sent once');
    e.ctx.result=result;e.ctx.p=p;
    assert.equal(e.run('floorResult({product:p,condition:"cib",sales:{cib:[]},amazon:result}).r.price'),2500);
  });
  await test('truncated catalogs and failed later pages cannot silently claim the lowest Amazon match', async () => {
    const incomplete = engine(async (route, params) => route === 'amazon/catalog'
      ? {candidates:[candidate('B000000001')],more:true} : offer(candidate('B000000001'),2500));
    const partial = await incomplete.fetch(); assert.equal(partial.incomplete,true); assert.match(partial.searchError,/incomplete/);
    const failed = engine(async (route, params) => {
      if (route !== 'amazon/catalog') return offer(candidate('B000000001'),2500);
      if (params.pageToken) throw Error('Later catalog page failed');
      return {candidates:[candidate('B000000001')],more:true,nextToken:'next'};
    });
    const failedPartial = await failed.fetch(); assert.equal(failedPartial.incomplete,true); assert.match(failedPartial.searchError,/Later catalog page failed/);
    failed.ctx.result=failedPartial; failed.run('amazonSet=true');
    const cur='{product,condition:"loose",sales:{loose:[{title:"Final Fight SNES Cartridge Only",price:2000}]},amazon:result}';
    assert.equal(failed.run(`floorResult(${cur}).r.price`),2000, 'partial Amazon cannot silently raise baseline');
    const html=failed.run(`floorAmazonHtml(${cur},{from:"sale"})`);
    assert.ok(html.includes('$25.00') && html.includes('reference only') && html.includes('Retry Amazon'));
    assert.ok(!html.includes('lowest matching offer used'));
  });
  await test('warm catalog pages reuse the matching query and still compare later offers', async () => {
    const a=candidate('B000000001'), b=candidate('B000000002');
    const e=engine(async(route,params)=>{
      if(route==='amazon/offers') return offer(params.asin===a.asin?a:b,params.asin===a.asin?5000:2000);
      if(params.upc) return {candidates:[a]};
      assert.ok(!params.pageToken, 'cached pages should not require another request');
      return {candidates:[],more:true,nextToken:'two',cachedPages:[
        {token:'two',page:{candidates:[],more:true,nextToken:'three'}},
        {token:'three',page:{candidates:[b]}}]};
    });
    const result=await e.fetch();
    assert.equal(result.incomplete,undefined);
    assert.equal(result.asin,b.asin);
    assert.equal(result.offers[0].price,2000);
  });
  await test('large searches finish every page automatically without repeating completed requests', async () => {
    const a=candidate('B000000001'), b=candidate('B000000002'), calls=[];
    const e=engine(async(route,params)=>{
      calls.push([route,params]);
      if(route==='amazon/offers') return offer(params.asin===a.asin?a:b,params.asin===a.asin?5000:2000);
      if(params.upc) return {candidates:[a]};
      const page=Number(params.pageToken||1);
      return {candidates:page===35?[b]:[],more:page<35,nextToken:page<35?String(page+1):''};
    });
    const complete=await e.fetch();
    assert.equal(complete.incomplete,undefined); assert.equal(complete.asin,b.asin); assert.equal(complete.offers[0].price,2000);
    assert.equal(calls.filter(([r])=>r==='amazon/catalog').length,36, 'barcode plus every title page checked once');
    assert.equal(calls.filter(([r,p])=>r==='amazon/offers'&&p.asin===a.asin).length,2);
    const before=calls.length; await e.fetch(); assert.equal(calls.length,before,'completed result cached');
    e.ctx.result=complete;
    assert.equal(e.run('floorAmazonLowest({product,condition:"loose",amazon:result})'),2000);
  });
  await test('WWE Deluxe reaches Renewed after large regular searches without a Continue click', async () => {
    const p={...product,'product-name':'WWE 2K22 [Deluxe Edition]','console-name':'Playstation 4'};
    const regular=candidate('B000000001','WWE 2K22 Deluxe Edition - PlayStation 4',['PlayStation 4']);
    const renewed=candidate('B000000002','WWE 2K22 Deluxe Edition - PlayStation 4 (Renewed)',['PlayStation 4']);
    const e=engine(async(route,params)=>{
      if(route==='amazon/offers') return offer(params.asin===regular.asin?regular:renewed,params.asin===regular.asin?null:7024);
      if(params.upc) return {candidates:[regular]};
      const page=Number(params.pageToken||1), isRenewed=params.q.endsWith('renewed');
      return {candidates:isRenewed&&page===12?[renewed]:[],more:page<12,nextToken:page<12?String(page+1):''};
    });
    const result=await e.fetch(p,'cib');
    assert.equal(result.incomplete,undefined); assert.equal(result.standard.incomplete,undefined);
    assert.equal(result.asin,renewed.asin); assert.equal(result.renewedFallback,true);
    e.ctx.result=result;e.ctx.p=p;
    assert.equal(e.run('floorResult({product:p,condition:"cib",sales:{cib:[{title:"WWE 2K22 Deluxe Edition PS4",price:3498}]},amazon:result}).r.price'),7000);
  });
  await test('unpriced partial matches do not claim Amazon has no offers', async () => {
    const good=candidate('B000000001');let fail=true;
    const e=engine(async(route,params)=>{
      if(route==='amazon/offers') return offer(good,null);
      if(params.upc) return {candidates:[good]};
      if(fail) throw Error('Amazon temporarily unavailable');return {candidates:[]};
    });
    e.ctx.result=await e.fetch();e.run('amazonSet=true');
    let html=e.run('floorAmazonHtml({product,condition:"cib",amazon:result},{from:"sale"})');
    assert.match(html,/No priced offer found yet; Amazon search is incomplete/);
    assert.doesNotMatch(html,/No used offers on Amazon right now|No matching used offers returned/);
    fail=false;e.ctx.result=await e.fetch();
    html=e.run('floorAmazonHtml({product,condition:"cib",amazon:result},{from:"sale"})');
    assert.match(html,/No matching used offers returned by Amazon/);assert.doesNotMatch(html,/search is incomplete/);
  });
  await test('runaway pagination stops at the safety cap without an automatic retry loop', async () => {
    const good=candidate('B000000001');let pages=0;
    const e=engine(async(route,params)=>{
      if(route==='amazon/offers') return offer(good,2500);
      if(params.upc) return {candidates:[good]};
      pages++;return {candidates:[],more:true,nextToken:String(pages+1)};
    });
    const result=await e.fetch();assert.equal(pages,50);assert.equal(result.incomplete,true);
    assert.match(result.searchError,/50 pages/);e.ctx.result=result;
    assert.equal(e.run('floorAmazonLowest({product,condition:"loose",amazon:result})'),null);
  });
  await test('failed pages retry from saved progress and broken tokens are refetched', async () => {
    const a=candidate('B000000001'); let fail=true, firstPages=0, offers=0;
    const e=engine(async(route,params)=>{
      if(route==='amazon/offers'){offers++;return offer(a,2500);}
      if(params.upc) return {candidates:[]};
      if(!params.pageToken){firstPages++;return {candidates:[a],more:true,nextToken:'next'};}
      if(fail) throw Error('Temporary page failure'); return {candidates:[]};
    });
    assert.equal((await e.fetch()).incomplete,true); fail=false;
    assert.equal((await e.fetch()).incomplete,undefined); assert.equal(firstPages,1); assert.equal(offers,2);
    let calls=0;
    const token=engine(async(route)=>route==='amazon/offers'?offer(a,2500)
      : (++calls===1?{candidates:[a],more:true}:{candidates:[a]}));
    assert.equal((await token.fetch()).incomplete,true);
    assert.equal((await token.fetch()).incomplete,undefined); assert.equal(calls,3,'bad UPC page refetched, then title searched');
  });
  await test('catalog pages continue during offer I/O and final pricing waits for every matching member', async () => {
    const a=candidate('B000000001'), b=candidate('B000000002');
    let release, reachedLater;
    const gate=new Promise(r=>release=r), later=new Promise(r=>reachedLater=r);
    const e=engine(async(route,params)=>{
      if(route==='amazon/offers'){await gate;return offer(params.asin===a.asin?a:b,params.asin===a.asin?3000:2500);}
      if(params.pageToken){reachedLater();return {candidates:[b]};}
      if(params.upc)return {candidates:[a],more:true,nextToken:'later'};
      return {candidates:[a,b]};
    });
    let finished=false;const pending=e.fetch().then(r=>{finished=true;return r;});
    await later;assert.equal(finished,false);release();
    const result=await pending;e.ctx.result=result;
    assert.equal(result.incomplete,undefined);
    assert.equal(e.run('floorAmazonLowest({product,condition:"loose",amazon:result})'),2500);
  });
  await test('automatic Amazon retry resumes failed pages once and keeps successful offers cached', async () => {
    const a=candidate('B000000001');let later=0,first=0,offers=0,notices=0;
    const e=engine(async(route,params)=>{
      if(route==='amazon/offers'){offers++;return offer(a,2500);}
      if(params.upc)return {candidates:[]};
      if(!params.pageToken){first++;return {candidates:[a],more:true,nextToken:'later'};}
      if(++later===1)throw Error('Temporary later-page failure');
      return {candidates:[]};
    });
    e.ctx.condition='loose';e.ctx.onRetry=()=>notices++;
    e.ctx.result=await e.run('fetchFloorAmazonRetry(product,"loose",{request,onRetry,pause:async()=>{}})');
    assert.equal(notices,1);assert.equal(later,2);assert.equal(first,1);assert.equal(offers,2);
    assert.equal(e.ctx.result.incomplete,undefined);assert.equal(e.ctx.result.retryAttempted,undefined);
    assert.equal(e.run('floorAmazonLowest({product,condition:"loose",amazon:result})'),2500);
  });
  await test('automatic Amazon retry recovers a failed offer without refetching successful members', async () => {
    const a=candidate('B000000001');let used=0,fresh=0,catalogs=0;
    const e=engine(async(route,params)=>{
      if(route==='amazon/catalog'){catalogs++;return {candidates:[a]};}
      if(params.cond==='used'){used++;return offer(a,3000);}
      if(++fresh===1)throw Error('Offer throttled');
      return {...offer(a,2000),condition:'New'};
    });
    e.ctx.condition='loose';
    const result=await e.run('fetchFloorAmazonRetry(product,"loose",{request,pause:async()=>{}})');
    assert.equal(used,1);assert.equal(fresh,2);assert.equal(catalogs,2);
    assert.equal(result.newReference,true);assert.equal(result.offers[0].price,2000);
  });
  await test('persistent Amazon failures stop after one retry and partial prices stay excluded', async () => {
    const a=candidate('B000000001');let attempts=0;
    const e=engine(async(route,params)=>{
      if(route==='amazon/offers')return offer(a,2500);
      if(params.upc)return {candidates:[]};
      if(params.pageToken){attempts++;throw Error('Still unavailable');}
      return {candidates:[a],more:true,nextToken:'later'};
    });
    e.ctx.condition='loose';e.ctx.result=await e.run('fetchFloorAmazonRetry(product,"loose",{request,pause:async()=>{}})');
    assert.equal(attempts,2);assert.equal(e.ctx.result.incomplete,true);assert.equal(e.ctx.result.retryAttempted,true);
    assert.equal(e.ctx.result.offers[0].price,2500);
    assert.equal(e.run('floorAmazonLowest({product,condition:"loose",amazon:result})'),null);
    e.run('amazonSet=true');
    assert.match(e.run('floorAmazonHtml({product,condition:"loose",amazon:result},{})'),/Still incomplete after one automatic retry/);
    let failures=0;
    const failed=engine(async()=>{failures++;throw Error('Offline');});
    const value=await failed.run('fetchFloorAmazonRetry({...product,upc:""},"loose",{request,pause:async()=>{}})');
    assert.equal(failures,2);assert.equal(value.error,'Offline');assert.equal(value.retryAttempted,true);
  });
  await test('completed empty Amazon searches do not retry and cancellation prevents recovery work', async () => {
    let reads=0,notices=0;
    const e=engine(async()=>{reads++;return {candidates:[]};});
    e.ctx.onRetry=()=>notices++;
    await e.run('fetchFloorAmazonRetry(product,"loose",{request,onRetry,pause:async()=>{}})');
    assert.equal(notices,0);assert.equal(reads,3,'UPC, title and Renewed each searched once');
    let attempts=0;const cancelled=engine(async()=>{attempts++;throw Error('Offline');});
    cancelled.ctx.stop=false;
    await cancelled.run('fetchFloorAmazonRetry({...product,upc:""},"loose",{request,cancelled:()=>stop,onRetry:()=>{stop=true;},pause:async()=>{}})');
    assert.equal(attempts,1,'No retry after switching lookup');
  });
  await test('API credit exhaustion keeps Amazon unverified without repeating the failed identity review', async () => {
    const a=candidate('B000000001');
    let reads=0;
    const e=engine(async(route,params)=>{
      if(route==='amazon/catalog')return {candidates:[a]};
      if(route==='floor/ai-amazon'){
        reads++;
        throw Object.assign(Error('API credits exhausted.'),{status:429});
      }
      return offer(a,2500);
    });
    const r=await e.run('floorAiSet=true;fetchFloorAmazonRetry(product,"loose",{request,pause:async()=>{}})');
    assert.equal(r.identityUnavailable,true);
    assert.equal(r.apiLimit,'API credits exhausted');
    assert.equal(r.found,false);
    assert.equal(reads,1);
  });
  await test('standard-game Amazon recovery is independent and first partial details survive transport failure', async () => {
    const e=engine(async()=>{});let attempts=0;
    e.ctx.fetchStub=async()=>++attempts===1?{found:false,standard:{error:'Temporary failure'}}:{found:false,standard:{found:false}};
    e.run('fetchFloorAmazon=fetchStub');
    const recovered=await e.run('fetchFloorAmazonRetry(product,"cib",{pause:async()=>{}})');
    assert.equal(attempts,2);assert.equal(recovered.standard.error,undefined);
    attempts=0;const a={...offer(candidate('B000000001'),2500),incomplete:true,searchError:'First failure'};
    e.ctx.fetchStub=async()=>{if(++attempts===1)return a;throw Error('Second failure');};e.run('fetchFloorAmazon=fetchStub');
    const retained=await e.run('fetchFloorAmazonRetry(product,"cib",{pause:async()=>{}})');
    assert.equal(retained.offers[0].price,2500);assert.equal(retained.incomplete,true);assert.equal(retained.searchError,'Second failure');
  });
  await test('New also loads an independent CIB comparison, sharing successful catalog and offer reads', async () => {
    const calls=[];
    const e=engine(async(route,params)=>{
      calls.push([route,JSON.stringify(params)]);
      if(route==='amazon/catalog')return {candidates:[candidate('B000000001')]};
      return {...offer(candidate('B000000001'),params.cond==='new'?3000:4000),condition:params.cond==='new'?'New':'Used'};
    });
    const a=await e.fetch(product,'new');
    assert.equal(a.condition,'New');assert.equal(a.cibComparison.condition,'New','CIB keeps cheaper-New policy');
    assert.equal(a.cibComparison.references.used.offers[0].price,4000);
    assert.equal(a.cibComparison.references.new.offers[0].price,3000);
    assert.equal(new Set(calls.map(JSON.stringify)).size,calls.length,'condition comparisons do not duplicate identical HTTP reads');
    await e.fetch(product,'cib');
    assert.equal(new Set(calls.map(JSON.stringify)).size,calls.length,'CIB result stays cached for condition switch');
  });
  await test('New retries a failed CIB comparison once and preserves its review status if still incomplete', async () => {
    const e=engine(async()=>{});let attempts=0;
    e.ctx.fetchStub=async()=>({found:true,condition:'New',cibComparison:++attempts===1?{incomplete:true}:{found:false}});
    e.run('fetchFloorAmazon=fetchStub');
    const done=await e.run('fetchFloorAmazonRetry(product,"new",{pause:async()=>{}})');
    assert.equal(attempts,2);assert.equal(done.cibComparison.incomplete,undefined);
    attempts=0;e.ctx.fetchStub=async()=>{attempts++;return {found:true,cibComparison:{found:false,standard:{error:'offline'}}};};
    e.run('fetchFloorAmazon=fetchStub');
    const partial=await e.run('fetchFloorAmazonRetry(product,"new",{pause:async()=>{}})');
    assert.equal(attempts,2);assert.equal(partial.cibComparison.standard.retryAttempted,true);
    assert.equal(partial.cibComparison.standard.error,'offline');
  });
  console.log(`${checks} Amazon matching checks passed.`);
})().catch(e => { console.error(e); process.exitCode = 1; });

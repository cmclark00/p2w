/* Run with node scripts/test-floor-pricing.cjs [stock.csv lines.csv transactions.csv].
   Reads the real calculator functions; optional exports stay outside the repository. */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const source = fs.readFileSync(path.join(__dirname, '../trade-in/app.js'), 'utf8');
const elements = new Map();
const element = (selector) => {
  if (!elements.has(selector)) elements.set(selector, { value: '', innerHTML: '', textContent: '', hidden: false,
    listeners: {}, addEventListener(type, handler) { this.listeners[type] = handler; }, focus() {}, scrollIntoView() {} });
  return elements.get(selector);
};
const context = vm.createContext({ console, Date, URL, AbortSignal, setTimeout, clearTimeout, crypto: require('node:crypto').webcrypto,
  window: { addEventListener() {} },
  localStorage: { getItem: () => null, setItem: () => {} },
  document: { querySelector: element, listeners: [], addEventListener(type, handler) { this.listeners.push({ type, handler }); } },
});
vm.runInContext(fs.readFileSync(path.join(__dirname, '../trade-in/dead-games.js'), 'utf8'), context);
vm.runInContext(source.replace(/\binit\(\);\s*$/, ''), context);
const run = (js) => vm.runInContext(js, context);
const json = (js) => JSON.parse(JSON.stringify(run(js)));
const invoke = (name, ...args) => run(`${name}(...${JSON.stringify(args)})`);
let checks = 0;
test('GBA printed titles keep the floor guide, release and stock link separate', () => {
  const p = {id:'2490','product-name':'River City Ransom','console-name':'GameBoy Advance'};
  const nes = {...p,'console-name':'NES'};
  const check = (title,product=p) => invoke('floorSaleListingMismatch',{title,directEbay:true},product);
  for (const q of ['River City Ransom EX','River City Ransom EX GBA','Game Boy Advance River City Ransom Ex'])
    assert.equal(invoke('floorGuideQuery',q),'River City Ransom GBA');
  for (const q of ['River City Ransom NES','River City Ransom EX Nintendo DS','Street Fighter EX GBA'])
    assert.equal(invoke('floorGuideQuery',q),q);
  assert.equal(invoke('floorEbaySearchQuery',p),'River City Ransom GBA');
  assert.equal(invoke('floorReviewGame',p),'River City Ransom EX');
  assert.equal(invoke('floorReviewGame',nes),'River City Ransom');
  assert.match(invoke('floorStockLink',p,null),/123264\.html$/);
  assert.equal(invoke('floorStockLink',p,'existing'),'existing');
  assert.equal(invoke('floorStockLink',nes,null),null);
  assert.equal(invoke('floorStockLink',{...p,'console-name':'JP GameBoy Advance'},null),null);
  assert.equal(invoke('floorStockLink',{...p,'product-name':"Yoshi's Island: Super Mario Advance 3"},null).endsWith('/122885.html'),true);
  assert.equal(invoke('floorListingMismatch','River City Ransom EX - Game Boy Advance',p),null);
  for (const title of ['River City Ransom EX (Nintendo Game Boy Advance, GBA 2004) Cartridge Only',
    'Atlus River City Ransom EX Nintendo Game Boy Advance T NTSC-U/C Cartridge Only',
    'USED AUTHENTIC USA GAME CART ONLY -) RIVER CITY RANSOM EX (- GBA',
    'River City Ransom EX CART ONLY (Nintendo Game Boy Advance) TESTED, Free Ship',
    'River City Ransom GBA Cartridge Only']) {
    assert.equal(check(title),null,title);
    assert.equal(invoke('floorLooseConditionMismatch',title,'loose',p),null,title);
  }
  for (const title of ['River City Ransom EX Cartridge Only','River City Ransom NES Cartridge Only',
    'River City Ransom EX GBA NES','River City Ransom EX GBA + Double Dragon Advance',
    'River City Ransom EX 2 GBA','River City Ransom EX Deluxe Edition GBA',
    'River City Ransom Underground GBA','River City Ransom EX GBA JP Import',
    'River City Ransom EX GBA Box Only','River City Ransom EX GBA NO GAME'])
    assert.ok(check(title),title);
  assert.ok(check('River City Ransom EX GBA',nes));
  assert.ok(check('Metroid Fusion EX GBA',{...p,'product-name':'Metroid Fusion'}));
  for (const title of ['River City Ransom EX Nintendo Game Boy Advance (GBA) Cartridge & Manual!',
    'River City Ransom EX (Nintendo Game Boy Advance, 2004) - FAST SHIP!'])
    assert.ok(invoke('floorLooseConditionMismatch',title,'loose',p),title);
});
test('Floor title aliases keep release, generation, packaging and installment evidence', () => {
  for (const [game,alias,rival] of [
    ['Advance Wars 2','Advance Wars 2 Black Hole Rising','Advance Wars 2 Black Flag'],
    ['Super Mario World: Super Mario Advance 2','Super Mario Advance 2','Super Mario Advance 3'],
    ["Yoshi's Island: Super Mario Advance 3",'Super Mario Advance 3','Super Mario Advance 2'],
    ['Super Mario Advance 4: Super Mario Bros. 3','Super Mario Advance 4','Super Mario Advance 3'],
    ['Final Fantasy V Advance','Final Fantasy V FF5','Final Fantasy V FFVI'],
    ['Final Fantasy IV Advance','FFIV','FFVI'],
    ['Final Fantasy VI Advance','Final Fantasy 6 Advance FFVI','Final Fantasy V']
  ]) {
    const p={'product-name':game,'console-name':'GameBoy Advance'};
    const mismatch=title=>invoke('floorSaleListingMismatch',{title,directEbay:true},p);
    assert.ok(!mismatch(alias+' GBA Cartridge Only'),alias);
    assert.ok(!invoke('floorAmazonCandidateMismatch',{title:alias+' GBA',platforms:['Game Boy Advance']},p,'loose',true,true),alias);
    assert.ok(mismatch(rival+' GBA Cartridge Only'),rival);
    assert.ok(mismatch(alias+' Nintendo DS Cartridge Only'));
    assert.ok(mismatch(alias+' GBA No Game'));
    if (alias.startsWith('Super Mario Advance')) assert.equal(invoke('floorEbaySearchQuery',p),alias+' GBA');
    if (game==='Advance Wars 2') assert.equal(invoke('floorShortQuery',p,[1,2]),'');
  }
  const system={'console-name':'Sega 32X','product-name':'Virtua Racing Deluxe'};
  assert.ok(!invoke('floorListingMismatch','Virtua Racing Deluxe Sega Genesis 32X CIB',system));
  assert.ok(invoke('floorListingMismatch','Virtua Racing Deluxe Sega Genesis 32X x2',system));
});
test('Floor editor rejects invalid drafts, and matching offers survive a second search', () => {
  for (const amount of ['19..99','', '0', '1.001', '-3', '1e2']) assert.equal(invoke('floorEntryCents',amount),null);
  assert.equal(invoke('floorEntryCents','$1,200.99'),120099);
  const a={id:'333333333333',date:'2026-12-07',price:3600,state:'sold',title:'Game',conditionText:'Used'};
  const page=row=>({result:{state:'ready',sales:[row]}});
  const hidden=page({...a,state:'offer'});
  const read=row=>invoke('floorComparisonEvidence',page(row),hidden).result.sales[0].state;
  assert.equal(read(a),'offer');
  assert.equal(read({...a,date:'2026-12-08'}),'sold');
  assert.equal(a.state,'sold');
  const premium={floorPremiums:[{phrase:'pokemon red',system:'GameBoy',pct:25}]};
  assert.equal(invoke('floorPricingRule','Pokemon Red','Game Boy',premium)?.pct,25);
});
{
  const cur = { product: {id:'123','product-name':'Example RPG','console-name':'Playstation','cib-price':2100},
    quickPricingEnabled:true, condition:'cib', salesLoading:true, sales:{cib:[]} };
  run('floorAiSet = true');
  const original = run('settings.floorPremiums');
  run("settings.floorPremiums = [{phrase:'Example RPG',pct:25}]");
  try {
    assert.equal(invoke('floorResult', cur).r, null, 'the condition average cannot become a label while sales are loading');
    cur.salesLoading = false;
    cur.sales.cib = [{title:'Example RPG PS1 CIB',price:3999}];
    assert.equal(invoke('floorResult', cur).b.from, 'sale');
    assert.equal(invoke('floorResult', cur).r.price, 5000, 'store sale receives the existing premium exactly once');
    assert.equal(invoke('floorResult', cur).b.waiting, false);
  } finally {
    context.oldPremiums = original;
    run('floorAiSet = false; settings.floorPremiums = oldPremiums');
  }
}
function test(name, fn) { fn(); checks++; console.log(`PASS ${name}`); }
test('Bare inventories and activation keys cannot supply physical game evidence', () => {
  for (const [name,system,platform,media] of [
    ['God of War','Playstation 4','PS4','Disc'],['Mario Kart 8 Deluxe','Nintendo Switch','Nintendo Switch','Cartridge']
  ]) {
    const p={'product-name':name,'console-name':system,genre:'Action',id:'113'};
    const base=name+' '+platform+' ';
    for (const suffix of ['Manual Case','Case Manual','Box and Manual','Activation Code','Digital Activation Key','Download Voucher','DLC Code']) {
      const title=base+suffix;
      assert.ok(invoke('floorSaleListingMismatch',{title},p,title,true),title);
      for (const condition of ['new','cib']) {
        const sales={[condition]:[{title,price:2200}]};
        const c={condition,product:p,sales,quickSales:{sales}};
        for (const path of ['floorSales','floorQuickSales']) assert.ok(invoke(path,c)[0].odd,title+' '+path);
      }
    }
    for (const suffix of ['CIB '+media+' Case Manual',media+' CIB with DLC Code','No Manual','Factory Sealed','CIB no DLC','With Case Manual'])
      assert.equal(invoke('floorGameMediaMismatch',base+suffix,p),null,base+suffix);
    const title=base+' Factory Sealed Brand New';
    assert.ok(!invoke('floorSales',{condition:'new',product:p,sales:{new:[{title,price:2200}]}})[0].odd,title);
  }
});
test('A full retail subtitle can match the guide without admitting a sequel or a loose box', () => {
  const p={'product-name':'Boktai The Sun in Your Hands','console-name':'GameBoy Advance',genre:'Action'};
  const matches=title=>!invoke('floorSales',{condition:'cib',product:p,sales:{cib:[{title,price:11000}]}})[0].odd;
  assert.ok(matches('Boktai The Sun Is In Your Hand GBA CIB'));
  assert.ok(!matches('Boktai 2 Solar Boy Django GBA Complete'));
  assert.ok(!matches('Boktai The Sun Is In Your Hand GBA Box Only'));
});
test('Complete multi-disc media can be loose while packaging and missing discs stay excluded', () => {
  for (const [title,n] of [['Chrono Cross',2],['Legend of Dragoon',4]]) {
    const product={'product-name':title,'console-name':'Playstation','loose-price':2000};
    const name=title+' PS1 Complete Game All '+n+' Discs (Discs only)';
    for (const suffix of ['', ' Case Included', ' With Manual', ' Missing Disc 2',' CIB']) {
      const sales={loose:[{title:name+suffix,price:3499,date:new Date().toISOString().slice(0,10)}]};
      const cur={product,sales,condition:'loose',quickPricingEnabled:true,quickSales:{sales}};
      for (const fn of ['floorSales','floorQuickSales']) assert.equal(!!invoke(fn,cur)[0]?.odd,!!suffix,name+suffix);
    }
  }
});
test('Title approval cannot supply an absent installment number from the console name', () => {
  for(const [series,n,roman,sys] of [['Virtua Fighter',2,'II','Sega Saturn'],['Max Payne',3,'III','Playstation 3']]) {
    const p={'product-name':series+' '+n,'console-name':sys};
    const check=label=>invoke('floorListingMismatch',series+' '+label+' '+sys+' CIB',p,'',true);
    assert.ok(check(''));
    assert.equal(check(n),null);
    assert.equal(check(roman),null);
  }
});
test('A title review can confirm the right initials but cannot borrow a number from delivery or stock', () => {
  for (const [series,code,n,sys] of [['Breath of Fire','BOF',2,'GameBoy Advance'],['Mortal Kombat','MK',3,'Super Nintendo']]) {
    const p={'product-name':series+' '+n,'console-name':sys};
    const check=label=>invoke('floorListingMismatch',label+' '+sys+' CIB',p,'',true);
    const other=n===2?3:2;
    for(const label of [code,code+other,series+other,series+' '+n+' '+code+other,series+' '+n+' months warranty',
      series+' '+n+' day shipping',series+' qty '+n,series+' '+n+' sold']) assert.ok(check(label),label);
    for(const label of [series+' '+code+n,series+' '+n+' '+code+n,code+n,series+n,series+' '+n+' '+n+' day shipping'])
      assert.equal(check(label),null,label);
  }
});
test('PSP media and year are metadata, while movies, bundles and the wrong condition still fail', () => {
  for (const name of ['Ridge Racer','Lumines','Daxter']) {
    const p={'product-name':name,'console-name':'PSP','loose-price':1499};
    for (const [text,reject] of [['UMD 2005) Disc Only',false],['UMD Video 2005) Disc Only',true],
      ['UMD 2005) Disc Only & Grand Theft Auto 3',true],['UMD 2005) Disc Only with manual',true]]) {
      const sales={loose:[{title:name+' (Sony PSP, '+text,price:1250,date:new Date().toISOString().slice(0,10)}]};
      const c={product:p,sales,condition:'loose',quickPricingEnabled:true,quickSales:{sales}};
      for (const method of ['floorQuickSales','floorSales']) assert.equal(!!invoke(method,c)[0]?.odd,reject,text);
    }
  }
});
test('Loose media distinguishes shipping protection from original artwork and partial disc sales', () => {
  for (const [name,system] of [['Rez','Playstation 2'],['Black','Xbox'],['Blue Dragon','Xbox 360']]) {
    const p={'product-name':name,'console-name':system,'loose-price':1499};
    for (const [suffix,excluded] of [
      ['Disc Only and Generic Case',false], ['Disc Only, GameStop Generic Case',false],
      ['Disc Only in Generic Case with Manual',true], ['Disc Only with Jewel Case',true],
      ['Cover Art And Disc Only',true], ['Disc Only with Original Artwork',true],
      ['Disc 1 ('+system+') NO TRACKING - DISC ONLY 6675',true],
      ['Disc 2 Untracked - Disc Only',true], ['Disc 2 has light scratches - Disc Only',false],
      ...(name === 'Blue Dragon' ? [['3 Discs Only',false]] : []),
    ]) {
      const title=name+' '+system+' '+suffix;
      const sales={loose:[{title,price:1250,date:new Date().toISOString().slice(0,10)}]};
      const c={product:p,sales,condition:'loose',quickPricingEnabled:true,quickSales:{sales}};
      for (const method of ['floorQuickSales','floorSales']) assert.equal(!!invoke(method,c)[0]?.odd,excluded,title);
    }
    assert.ok(invoke('floorQuickLooseQuote','Disc only. Ships in a generic case.',p));
    assert.ok(invoke('floorQuickLooseQuote','The original case and manual are not included.',p));
    assert.equal(invoke('floorQuickLooseQuote','Game only. Tested.',p),'');
    for (const text of ['Disc only. Includes original artwork.', 'Disc 1 only.', 'Disc only. Manual included.'])
      assert.ok(invoke('floorQuickLooseConflict',text,p),text);
  }
});
test('Copy counts and joined grading labels are distinct from player counts, discs and seller stock', () => {
  for(const [name,system] of [['Rock Band 3','Xbox 360'],['Tetris','GameBoy'],['NBA Jam','Super Nintendo']]){
    const p={'product-name':name,'console-name':system};
    const check=text=>invoke('floorListingMismatch',name+' '+system+' CIB '+text,p,'',true);
    for(const extra of ['2 copies','two game copies','PSA9.6','CGC9','WATA8.5','VGA85+'])
      assert.ok(check(extra),name+' '+extra);
    for(const ok of ['2 players','1-4 players','2 copies sold','two copies available','2 discs','Ungraded'])
      assert.equal(check(ok),null,name+' '+ok);
  }
});

test('Included rhythm instruments and extra controllers cannot set game-only prices', () => {
  for(const [name,system,gear] of [['Rock Band 3','Xbox 360','Wireless Guitar'],['DJ Hero (game only)','Playstation 3','Turntable'],
    ['Wii Party U','Wii U','Wii Remote'],['Virtua Tennis','Sega Dreamcast','Controller'],['Rock Band 4','Playstation 4','Fender Stratocaster']]){
    const p={'product-name':name,'console-name':system,'cib-price':1800};
    const check=text=>{
      const title=name.split(' (')[0]+' '+system+' CIB '+text;
      const sales={cib:[{title,price:2500,date:new Date().toISOString().slice(0,10)}]};
      return !!invoke('floorSales',{product:p,sales,condition:'cib'})[0]?.odd;
    };
    for(const extra of [gear+' included','2x '+gear,'Includes two '+gear+'s','With '+gear])assert.ok(check(extra),name+' '+extra);
    for(const ok of ['compatible with '+gear,'without '+gear,gear+' sold separately',gear+' not included'])assert.ok(!check(ok),name+' '+ok);
  }
});

test('Vintage cartridge games retain the exact platform after a favorable title or cover review', () => {
  for (const [name,system,wrong] of [['Q*bert','Atari 2600','Atari 5200'],['Pac-Man','Atari 5200','Atari 2600'],['Dig Dug','Atari 7800','Atari 5200']]) {
    const p={'product-name':name,'console-name':system};
    const title=tag=>name+' ('+tag+', 1983) Cartridge Only';
    const reason=tag=>invoke('floorListingMismatch',title(tag),p,'',true);
    const confirm=tag=>invoke('floorAmazonPlatformConfirmed',{platforms:[tag]},p);
    assert.equal(invoke('floorListingMismatch',title(system),p),null);
    assert.equal(confirm(system),true);
    assert.equal(reason(system+' works on '+wrong),null);
    for(const tag of [wrong,'ColecoVision','Intellivision','Atari Jaguar','Atari Lynx','NES','PS1',system+'/'+wrong.slice(-4)]) {
      assert.ok(reason(tag),tag);
      assert.equal(confirm(tag),false,tag);
    }
  }
});

test('Numbered contents statements overrule a loose quote and a matching Amazon cover', () => {
  for (const [name,platform] of [['Final Fantasy VII','Playstation'],['Lost Odyssey','Xbox 360']]) {
    const p={'product-name':name,'console-name':platform};
    assert.equal(invoke('floorQuickLooseQuote','Disc only. Original insert included.',p),'');
    for (const line of ['Only the first disc is included.', 'You get the second disc only.', 'Comes with just disc two.', 'Only disc 2 of 3 is included.']) {
      assert.equal(invoke('floorQuickLooseQuote','Disc only. '+line,p),'',line);
      for (const condition of ['cib','loose','new']) {
        const amazon={title:name,platforms:[platform],found:true,regionDetails:[line],amazonIdentity:{decision:'match',source:'image',coverPlatform:platform}};
        assert.match(invoke('floorAmazonMismatch',{product:p,condition,amazon}),/incomplete disc set/i,line);
      }
    }
    for (const line of ['Only disc two has been resurfaced.', 'Only disc 2 is scratched.', 'Please insert disc 2 to continue.', 'All discs are included. Disc 2 of 3 is included.', 'You receive all discs.', 'Disc one and two are included.']) {
      assert.equal(invoke('floorQuickLooseQuote','Disc only. '+line,p),'Disc only',line);
      assert.equal(invoke('floorAmazonDescriptionMismatch',{regionDetails:[line]},p,'loose'),null,line);
    }
  }
});

test('Pristine describes the loose media only when adjacent to the media label', () => {
  for(const [name,system,media] of [['Legend of Legaia','Playstation','Disc'],['Bubble Bobble','NES','Cart'],['Wario Land 4','GameBoy Advance','Cartridge']]) {
    const p={'product-name':name,'console-name':system,'loose-price':1499};
    const check=suffix=>{
      const sales={loose:[{title:name+' '+system+' '+suffix,price:1250,date:new Date().toISOString().slice(0,10)}]};
      const c={product:p,sales,condition:'loose',quickPricingEnabled:true,quickSales:{sales}};
      return ['floorQuickSales','floorSales'].map(method=>!!invoke(method,c)[0]?.odd);
    };
    const label='Pristine '+media+' Only';
    assert.deepEqual(check(label+' Authentic Tested And Works'),[false,false],name);
    assert.deepEqual(check(label+' Not For Parts Or Repair'),[false,false],name);
    for(const suffix of [label+' Parts or Repair',label+' Parts/Repair',label+' with manual','Pristine Edition '+media+' Only',label+' Japanese Import'])
      assert.deepEqual(check(suffix),[true,true],name+' '+suffix);
    assert.ok(invoke('floorQuickLooseConflict',media+' only. The game is parts or repair.',p));
  }
});

test('Genuine media labels keep the exact game and platform requirements', () => {
  for (const [name,system,media,wrong] of [["Yoshi's Island DS",'Nintendo DS','Game Cartridge','Disc'],
    ['Sonic Advance','GameBoy Advance','Cartridge','Disc'], ['Tekken 2','Playstation','Disc','Cartridge']]) {
    const p={'product-name':name,'console-name':system,'loose-price':1499};
    const check=title=>{
      const sales={loose:[{title,price:1250,date:new Date().toISOString().slice(0,10)}]};
      const c={product:p,sales,condition:'loose',quickPricingEnabled:true,quickSales:{sales}};
      return ['floorQuickSales','floorSales'].map(method=>!!invoke(method,c)[0]?.odd);
    };
    assert.deepEqual(check(system+' '+name+' Genuine '+media+' Only'),[false,false],name);
    for(const suffix of ['Genuine '+wrong+' Only','Genuine Sequel '+media+' Only','Genuine '+media+' Only No manual. Case included.'])
      assert.deepEqual(check(system+' '+name+' '+suffix),[true,true],name+' '+suffix);
  }
});

test('Physical CD only is loose media, while soundtrack, demo and bonus discs do not price the game',()=>{
  for(const [name,system] of [['Burning Rangers','Sega Saturn'],['Jet Grind Radio','Sega Dreamcast'],['Folklore','Playstation 3']]) {
    const p={'product-name':name,'console-name':system};
    const title=name+' '+system+' Authentic CD Only US';
    const s={title,price:6000};
    assert.equal(invoke('floorDirectCondition',{...s,conditionText:'Pre-Owned'},p),'loose');
    for (const condition of ['loose','cib','new']) {
      const sales={[condition]:[s]}, c={product:p,condition,sales,quickSales:{sales}};
      assert.equal(invoke('floorSales',c)[0].odd,condition!=='loose',title);
      assert.equal(invoke('floorQuickSales',c)[0].odd,condition!=='loose',title);
      assert.equal(!!invoke('floorAmazonDescriptionMismatch',{regionDetails:['CD only.']},p,condition),condition!=='loose');
    }
    for(const suffix of ['soundtrack CD only','Bonus disc only','OST only','Demo CD only','audio CD only']) {
      const bad=name+' '+system+' '+suffix;
      assert.ok(invoke('floorSaleListingMismatch',{title:bad},p,bad,true),bad);
      assert.ok(invoke('floorAmazonDescriptionMismatch',{regionDetails:[suffix]},p,'loose'),bad);
    }
  }
  assert.ok(invoke('floorLooseConditionMismatch','Sonic CD Sega CD only','loose',{'product-name':'Sonic CD','console-name':'Sega CD'}));
  for(const [name,system] of [['Muramasa Rebirth','Playstation Vita'],['Vanquish','Xbox 360']]) {
    const p={'product-name':name,'console-name':system};
    for (const extra of ['with New Soundtrack','with brand new sound track','w/ sealed strategy guide','plus additional controller']) {
      const bad=name+' '+system+' '+extra;
      assert.ok(invoke('floorSaleListingMismatch',{title:bad},p,bad,true),bad);
    }
    assert.equal(invoke('floorListingMismatch',name+' '+system+' CIB with manual',p),null);
  }
});
test('Loose game cards include Vita and explicit cartridge-only typos without relaxing disc evidence', () => {
  for (const [name,platform,tag,label] of [
    ['Shining Force II','Sega Genesis','Sega Genesis','CARTRIGE ONLY!!! HAS LABEL DAMAGE'],
    ['Kirbys Dream Land 2','GameBoy','GameBoy','Catridge Only'],
    ['Wario Land 3','GameBoy Color','GBC','Cartrigde-only'],
    ['Donkey Kong 64','Nintendo 64','(Nintendo 64 N64, 1999)','Cartrifge Only'],
    ['Gravity Rush','Playstation Vita','PS Vita','Game Only'],
    ['Tearaway','Playstation Vita','Sony PlayStation Vita','Game Only']
  ]) {
    const product={'product-name':name,'console-name':platform};
    const title=name+' '+tag+' '+label;
    const row = {title,price:1100};
    assert.equal(invoke('floorLooseConditionMismatch',title,'loose',product),null,title);
    assert.equal(invoke('floorDirectCondition',{...row,conditionText:'Pre-Owned'},product),'loose',title);
    for (const condition of ['loose','cib','new']) {
      const sales={[condition]:[row]};
      const c={product,condition,sales,quickSales:{sales}};
      assert.equal(invoke('floorQuickSales',c)[0].odd,condition!=='loose',title+' '+condition);
      assert.equal(invoke('floorSales',c)[0].odd,condition!=='loose',title+' '+condition);
    }
    assert.ok(invoke('floorLooseConditionMismatch',title+' with manual','loose',product),title);
    assert.ok(invoke('floorLooseConditionMismatch',name+' '+tag+' memory card only','loose',product),title);
  }
  for (const platform of ['PSP','Playstation','Unknown'])
    assert.ok(invoke('floorLooseConditionMismatch','Example Game Only','loose',{'product-name':'Example','console-name':platform}));
});
test('Official subtitles match short catalog records without dropping other game or edition words', () => {
  for (const [name, platform, full, tag] of [
    ['Baten Kaitos','Gamecube','Baten Kaitos: Eternal Wings and the Lost Ocean','Nintendo GameCube'],
    ['Mercenaries','Xbox','Mercenaries: Playground of Destruction','OG Xbox'],
    ['Mercenaries','Playstation 2','Mercenaries Playground of Destruction','PS2'],
    ['Scarface','Xbox','Scarface: The World Is Yours','Xbox']
  ]) {
    const p = {'product-name':name, 'console-name':platform};
    const title = full + ' ' + tag + ' CIB';
    assert.equal(invoke('floorSaleListingMismatch',{title},p),null,title);
    assert.equal(invoke('floorListingMismatch',name+' '+tag,{...p,'product-name':full}),null,title);
    assert.equal(invoke('floorQuickSales',{product:p,condition:'cib',quickSales:{sales:{cib:[{title,price:1900}]}}})[0].odd,false,title);
    for (const extra of [' + Metal Gear Solid',' Japanese Import',' Limited Edition',' & Jak 3']) {
      assert.ok(invoke('floorSaleListingMismatch',{title:title+extra},p,title+extra,true),title+extra);
    }
  }
  const p = {'product-name':'Baten Kaitos','console-name':'Gamecube'};
  for (const title of ['Namco Baten Kaitos Eternal Wings & Lost Ocean GameCube CIB',
    'Baten Kaitos Eternal Wings and the Lost Ocean Nintendo GameCube CIB2-Disc Tested']) {
    assert.equal(invoke('floorListingMismatch',title,p),null,title);
  }
  assert.ok(invoke('floorListingMismatch','Baten Kaitos Eternal Wings & the Lost Ocean Switch',
    {...p,'console-name':'Nintendo Switch'}));
});
test('A catalog conjunction cannot hide extra games even when title review is positive', () => {
  for (const [name, platform, tag, extra] of [
    ['Ratchet & Clank Going Commando','Playstation 2','PS2',' & Jak and Daxter PS2 CIB'],
    ['Jak and Daxter The Precursor Legacy','Playstation 2','PS2',' PS2 & Ratchet and Clank'],
    ['Ratchet & Clank Size Matters','PSP','PSP',' and Jak 3 PSP'],
    ['Pikmin 1 + 2','Nintendo Switch','Switch',' & Super Mario Odyssey Switch']
  ]) {
    const p = {'product-name':name,'console-name':platform};
    const game = name.replace(' & ',' and ').replace(' + ',' & ');
    assert.equal(invoke('floorSaleListingMismatch',{title:game+' '+tag+' CIB with case & manual'},p),null,game);
    const title = game + extra;
    assert.ok(invoke('floorSaleListingMismatch',{title},p,title,true),title);
  }
});
test('Collections keep included titles while two separately identified products cannot raise the price', () => {
  for (const [name,system,tag] of [
    ['God of War Collection','Playstation 3','PS3'],['Sonic Classic Collection','Nintendo DS','DS'],
    ['Halo The Master Chief Collection','Xbox One','Xbox One'],['Borderlands The Handsome Collection','Playstation 4','PS4']
  ]) {
    const p={'product-name':name,'console-name':system};
    const one=name+' '+tag+' CIB';
    for (const both of [tag+' The Witcher Wild Hunt 3 & '+one,one+' and Dark Souls III '+tag]) {
      assert.match(invoke('floorListingMismatch',both,p,'',true),/Multiple-game/,both);
      assert.ok(invoke('floorAmazonCandidateMismatch',{title:both,platforms:[system]},p,'cib',true),both);
    }
    for (const title of [one,one+' & '+tag+' Disc 1 Manual',one+' & '+tag+' Includes Dark Souls 3',
        one+' & '+tag+' '+name.split(' ')[0]+' Adventure 2'])
      assert.equal(invoke('floorListingMismatch',title,p,'',true),null,title);
  }
});
test('Catalog evidence can explain a named bonus disc but never another release, a missing game or seller extras', () => {
  for (const [series,system,tag] of [['Bayonetta','Wii U','Wii U'],['Example Story','Playstation 3','PS3']]) {
    const p={id:'52','product-name':series+' 2','console-name':system};
    const t=series+' 2 + Bonus '+series+' 1 Disc ('+tag+') Complete/CIB with Manual';
    for(const discContents of [null,{id:'51',bonus:series+' 1'},{id:'52',bonus:'Different 1'},{id:'52',bonus:series+' 3'}])
      assert.ok(invoke('floorListingMismatch',t,{...p,discContents},'',true),t);
    p.discContents={id:'52',bonus:series+' 1'};
    assert.equal(invoke('floorListingMismatch',t,p),null,t);
    for(const suffix of [' Japanese Import',' + Halo 3',' & Mario Kart 8',' Deluxe Edition',' disc only',' missing disc'])
      assert.ok(invoke('floorListingMismatch',t+suffix,p,'',true),t+suffix);
    assert.ok(invoke('floorListingMismatch',t.replace('1 Disc','3 Disc'),p,'',true));
    assert.ok(invoke('floorListingMismatch',t+' Bonus Not Included',p,'',true));
    const single={...p,'product-name':series+' 2 (Single Disc)',discContents:null};
    assert.ok(invoke('floorListingMismatch',t,single,'',true));
    assert.ok(invoke('floorListingMismatch',series+' 2 Single Disc Version '+tag+' CIB',p,'',true));
    assert.ok(invoke('floorListingMismatch',series+' 2 '+tag+' 2 Disc Set CIB',single,'',true));
    assert.equal(invoke('floorListingMismatch',series+' 2 Disc Only '+tag,single,'',true),null);
    assert.equal(invoke('floorListingMismatch',series+' 2 '+tag+' 2 Disc Set CIB',p,'',true),null);
  }
});
test('Paired releases recognize their own plus sign in either order and keep third games excluded', () => {
  for(const [left,right,system,tag] of [['Sega GT 2002','JSRF','Xbox','Xbox'],['Alpha Road','Beta Racer','Playstation 2','PS2']]) {
    const p={id:'33','product-name':left+' & '+right,'console-name':system,discContents:{id:'33',pair:true}};
    for(const title of [left+' + '+right,right+' + '+left,right+' & '+left]){
      const t=title+' '+tag+' CIB';
      assert.equal(invoke('floorListingMismatch',t,p,'',true),null,t);
      assert.ok(invoke('floorListingMismatch',t+' + Halo 3',p,'',true),t);
      assert.ok(invoke('floorListingMismatch','Dark Souls 3 & '+t,p,'',true),t);
    }
    for(const t of [left,right,left+' & Diablo 3'])assert.ok(invoke('floorListingMismatch',t+' '+tag,p,'',true),t);
  }
  const p={'product-name':'Super Mario Bros and Duck Hunt','console-name':'NES'};
  for(const t of ['Super Mario Bros + Duck Hunt','Duck Hunt + Super Mario Bros'])
    assert.equal(invoke('floorListingMismatch',t+' NES Cartridge Only',p),null,t);
});
test('Title approval cannot admit a separate numbered game listed first or a standalone expansion', () => {
  for (const [name,system,tag] of [
    ['Dark Souls III','Playstation 4','PS4'],
    ['Sonic Rush Adventure','Nintendo DS','DS'],
    ['Resident Evil 5','Xbox 360','Xbox 360']
  ]) {
    const p={'product-name':name,'console-name':system};
    const single=name+' '+tag+' CIB';
    for(const title of [tag+' The Witcher Wild Hunt 3 & '+single, 'Diablo II and '+single,
      single+' & Diablo II',single+' DLC only',single+' expansion disc only',single+' standalone expansion'])
      assert.ok(invoke('floorListingMismatch',title,p,'',true),title);
    for(const title of [single,'Disc 1 & '+single,'Day 1 & '+single,single+' No DLC',
      single+' DLC only available separately',single+' with DLC','Capcom '+single])
      assert.equal(invoke('floorListingMismatch',title,p,'',true),null,title);
  }
  for (const [name,system] of [['Pikmin 1 + 2','Nintendo Switch'],['Ratchet and Clank','Playstation 2'],
    ['Example Game Standalone Expansion','Playstation 4'],['Borderlands The Handsome Collection','Playstation 4']]) {
    const p={'product-name':name,'console-name':system};
    assert.equal(invoke('floorListingMismatch',name+' '+system+' CIB',p,'',true),null,name);
  }
});
test('Truncated competing subtitles require two distinctive adjacent catalog words on the selected system', () => {
  for(const [base,system,tag,short,tail] of [
    ['Xenoblade Chronicles 2','Nintendo Switch','Switch','Torna Golden','Country'],
    ['Example Game','Playstation 4','PS4','Shattered Crystal','Kingdom']
  ]) {
    const p={id:'1','product-name':base,'console-name':system};
    const other={...p,id:'2','product-name':base+' '+short+' '+tail};
    const title=base+' '+tag+' '+short+' First Print CIB';
    assert.equal(invoke('floorListingMismatch',title,p,'',true),null);
    p.otherCatalogTitles=invoke('floorCatalogExtensions',p,[other]);
    assert.match(invoke('floorListingMismatch',title,p,'',true),/listed separately/);
    assert.match(invoke('floorAmazonCandidateMismatch',{title,platforms:[system]},p,'cib',true),/listed separately/);
    assert.equal(invoke('floorListingMismatch',base+' '+short.split(' ')[0]+' '+tag,p,'',true),null);
    assert.equal(invoke('floorListingMismatch',base+' '+tag+' CIB',p),null);
    other.otherCatalogTitles=invoke('floorCatalogExtensions',other,[p]);
    assert.equal(invoke('floorListingMismatch',other['product-name']+' '+tag+' CIB',other),null);
  }
});
test('Broad search keeps distinctive sibling subtitles separate across the same series', () => {
  for (const [name,platform,other] of [
    ['Final Fantasy Tactics','Playstation','Final Fantasy IX'],
    ['Final Fantasy Tactics','Playstation','Final Fantasy Anthology'],
    ['Need for Speed Carbon','Xbox 360','Need for Speed Most Wanted'],
    ['Metal Gear Solid Peace Walker','PSP','Metal Gear Solid Portable Ops']
  ]) {
    const p={id:'11','product-name':name,'console-name':platform};
    const sibling={...p,id:'12','product-name':other};
    const title=other+' '+platform+' Complete CIB';
    p.otherCatalogTitles=invoke('floorCatalogExtensions',p,[p,sibling]);
    assert.match(invoke('floorListingMismatch',title,p,'',true),/listed separately/);
    assert.equal(invoke('floorListingMismatch',name+' '+platform+' CIB',p),null);
    assert.equal(invoke('floorCatalogExtensions',p,[{...sibling,'console-name':'Wii'}]).length,0);
  }
  const anthology={id:'1','product-name':'Final Fantasy Anthology','console-name':'Playstation'};
  anthology.otherCatalogTitles=invoke('floorCatalogExtensions',anthology,[{...anthology,id:'2','product-name':'Final Fantasy II'}]);
  for (const text of ['2 discs','two discs','2 PS1 discs','2 playable discs'])
    assert.equal(invoke('floorListingMismatch','Final Fantasy '+text+' Anthology PS1 CIB',anthology,'',true),null);
  assert.match(invoke('floorListingMismatch','Final Fantasy II Disc Only PS1',anthology,'',true),/listed separately/);
  const sample={id:'1','product-name':'Example Series Tactics','console-name':'Playstation'};
  for (const label of ['Edition','HD','Standard','Collectors Edition','Remake','Special','Limited Edition','Tactics [Greatest Hits]'])
    assert.equal(invoke('floorCatalogExtensions',sample,[{...sample,id:'2','product-name':'Example Series '+label}]).length,0,label);
});
test('A repeated series acronym cannot hide an entire competing release, even with a transposition', () => {
  for (const [series, suffix, platform, initials, typo] of [
    ['Need for Speed','Heat','Playstation 4','NFS','NSF'],
    ['God of War','Ragnarok','Playstation 4','GOW','GWO'],
    ['Prince of Persia','The Forgotten Sands','Playstation 3','POP','PPO']
  ]) {
    const p={id:'21','product-name':series,'console-name':platform};
    const other={...p,id:'22','product-name':series+' '+suffix};
    p.otherCatalogTitles=invoke('floorCatalogExtensions',p,[p,other]);
    for (const tag of [initials,typo]) {
      const title=series+' '+platform+' '+tag+' '+suffix+' CIB';
      assert.match(invoke('floorListingMismatch',title,p,'',true),/listed separately/,title);
      assert.match(invoke('floorAmazonCandidateMismatch',{title,platforms:[platform]},p,'cib',true),/listed separately/,title);
      assert.doesNotMatch(String(invoke('floorListingMismatch',series+' '+tag+' CIB',p,'',true)),/listed separately/);
      assert.doesNotMatch(String(invoke('floorListingMismatch',series+' XYZ '+suffix,p,'',true)),/listed separately/);
      assert.equal(invoke('floorListingMismatch',other['product-name']+' '+platform+' CIB',other),null);
    }
  }
});
test('A same-platform catalog sibling cannot be restored through a system tag or a missing subtitle', () => {
  for (const [series, subtitle, system, tag] of [
    ['Persona 5','Royal','Playstation 4','PS4'],
    ['Shin Megami Tensei IV','Apocalypse','Nintendo 3DS','3DS'],
    ['Phoenix Wright Ace Attorney','Justice for All','Nintendo DS','DS'],
  ]) {
    const base={id:'1','product-name':series,'console-name':system};
    const full={...base,id:'2','product-name':series+' '+subtitle};
    for (const [p,other,conflict] of [[base,full,series+' '+system+' '+subtitle],[full,base,series+' '+tag]]) {
      const title=conflict+' Complete CIB';
      // The search can return after we have already checked the same title.
      invoke('floorListingMismatch',title,p,'',true);
      p.otherCatalogTitles=invoke('floorCatalogExtensions',p,[p,other]);
      assert.match(invoke('floorListingMismatch',title,p,'',true),/listed separately/,title);
      assert.match(invoke('floorAmazonCandidateMismatch',{title,platforms:[system]},p,'cib',true),/listed separately/,title);
      assert.equal(invoke('floorListingMismatch',p['product-name']+' '+tag+' CIB',p),null);
      const foreign=invoke('floorCatalogExtensions',p,[{...other,'console-name':'Wii'}]);
      assert.equal(foreign.length,0);
      assert.doesNotMatch(String(invoke('floorListingMismatch',title,{...p,otherCatalogTitles:foreign},'',true)),/listed separately/);
    }
  }
});
test('AI title quotes must add identity evidence and cannot change an installment in a shortened name', () => {
  for (const [series,short,tag,system] of [
    ['Shin Megami Tensei Persona','Persona','PS2','Playstation 2'],
    ['Shin Megami Tensei','Megami Tensei','3DS','Nintendo 3DS'],
  ]) {
    const p={'product-name':series+' IV','console-name':system};
    for(const quote of ['CIB',tag,system,'Tested','C.I.B.','2017','Complete In Box']) assert.equal(invoke('floorAiIdentityQuote',quote,p),false,quote);
    assert.equal(invoke('floorAiIdentityQuote',short+' IV',p),true);
    assert.equal(invoke('floorListingMismatch',short+' 4 '+tag+' CIB',p,'',true),null);
    assert.match(invoke('floorListingMismatch',short+' 3 '+tag+' CIB',p,'',true),/numbered sequel/);
  }
  assert.equal(invoke('floorAiIdentityQuote','1942',{'product-name':'1942'}),true);
});
test('A positive title decision still needs the edition or its abbreviation', () => {
  for (const [name,system,tag,edition,alias] of [
    ['Persona 5','Playstation 4','PS4','Steelbook Edition','Steelbook'],
    ['Persona 4','Playstation 2','PS2','Greatest Hits','GH'],
    ['Shin Megami Tensei IV','Nintendo 3DS','3DS','Limited Edition','LE'],
    ['Example Game','Playstation 3','PS3','Game of the Year Edition','GOTY'],
    ['Example Series','Playstation 3','PS3','Collectors Edition','CE'],
    ['Gran Turismo 6','Playstation 3','PS3','Anniversary Edition','Anniv. Ed.'],
  ]) {
    const p={'product-name':name+' ['+edition+']','console-name':system};
    const title=name+' '+tag+' CIB';
    assert.ok(invoke('floorListingMismatch',title,p,'',true),title);
    assert.equal(invoke('floorListingMismatch',title+' '+alias,p,'',true),null,alias);
    assert.ok(invoke('floorListingMismatch',title+' '+alias+' Japan Import',p,'',true));
  }
});

test('A known distinct catalog title blocks a mistaken AI restoration on the same system', () => {
  for (const [name, platform, tag, sibling] of [
    ['Baten Kaitos','Gamecube','GameCube','Origins'],
    ['Doom','Playstation 4','PS4','Eternal'],
    ['Example Series','PSP','PSP','New Horizons']
  ]) {
    const p = {id:'1','product-name':name,'console-name':platform};
    const other = {...p,id:'2','product-name':name+' '+sibling};
    p.otherCatalogTitles = invoke('floorCatalogExtensions',p,[p,other,
      {...other,id:'3','product-name':name+' [Greatest Hits]'},
      {...other,id:'4','console-name':'Wii','product-name':name+' Unrelated'},
      {...other,id:'5','product-name':name+' Remake'}]);
    assert.equal(p.otherCatalogTitles.length,1,name);
    const title = name+' '+sibling+' '+tag+' CIB';
    assert.match(invoke('floorSaleListingMismatch',{title},p,title,true),/listed separately/,title);
    assert.equal(invoke('floorSaleListingMismatch',{title:name+' '+tag+' CIB'},p),null);
    assert.equal(invoke('floorQuickSales',{product:p,condition:'cib',quickSales:{sales:{cib:[{title,price:2900}]}}},true)[0].odd,true,title);
  }
  for (const [name, platform, title] of [
    ['Mercenaries','Playstation 2','Mercenaries 2 World in Flames PS2'],
    ['Max Payne','Xbox','Max Payne II Fall of Max Payne Xbox']
  ]) {
    const p = {'product-name':name,'console-name':platform};
    assert.ok(invoke('floorSaleListingMismatch',{title},p,title,true),title);
    assert.equal(invoke('floorSaleListingMismatch',{title:name+' 2 Disc '+platform},p,name+' 2 Disc '+platform,true),null);
  }
});
test('Explicit release regions, disclaimers and applied translations stay distinct', () => {
  for(const [name,platform,tag] of [
    ['Tekken 3','Playstation','PS1'],['Grandia','Playstation','PS1'],['Panzer Dragoon','Sega Saturn','Sega Saturn'],
    ['Tekken 4','Playstation 2','PS2'],['Kingdom Hearts','Playstation 2','PS2']
  ]) {
    const domestic={'product-name':name,'console-name':platform};
    const japan={...domestic,'console-name':'JP '+platform};
    const groups=[
      [domestic,['USA Not PAL','NTSC-U/C Not Japanese','US Version Not An Import','USA English Subtitles',
        'Not a Fan Translation','Fan Translation Manual']],
      [japan,['JAP Version','JAP Edition','JAP Import','JAP','Region Free JAP']],
      [null,['USA PAL Not Japanese','Ships From USA Not PAL','USA Not PAL No Disc','JAP Version USA',
        'JAP Version + Extra Game','Not JAP Version','Fan Translation','English Patched',
        'English Patch Applied','Japan English Fan Translation','English Translation Patch']]
    ];
    for (const [wanted,notes] of groups) for (const note of notes) {
      const title=name+' '+tag+' CIB '+note, sale={title,price:2800};
      for (const product of [domestic,japan]) {
        const cur={product,condition:'cib',sales:{cib:[sale]}};
        assert.equal(invoke('floorQuickSales',{...cur,quickSales:cur})[0].odd,product!==wanted,title);
        for (const reviewed of [false,true])
          assert.equal(!!invoke('floorSaleListingMismatch',sale,product,title,reviewed),product!==wanted,title);
      }
    }
  }
});
test('A trailing reprint disclaimer is not a positive edition label', () => {
  for (const [name,platform,tag,label] of [
    ['Halo 2','Xbox','Xbox','Platinum Hits'],['Gears of War','Xbox 360','Xbox 360','Platinum Hits'],
    ['Sonic Adventure','Sega Dreamcast','Dreamcast','Sega All Stars'],
    ['Tekken 3','Playstation','PS1','Greatest Hits'],['Tekken 4','Playstation 2','PS2','Greatest Hits'],
    ['Gran Turismo 5','Playstation 3','PS3','Greatest Hits'],['Bloodborne','Playstation 4','PS4','PlayStation Hits']
  ]) {
    const base=name+' '+tag+' ';
    const original={'product-name':name,'console-name':platform};
    const reprint={...original,'product-name':name+' ['+label+']'};
    for (const [suffix,wanted] of [
      ['CIB Not '+label,original],['CIB Non-'+label,original],['Black Label CIB Not the '+label+' Version',original],
      ['CIB '+label,reprint],['CIB '+label+' NOT Black Label',reprint],
      ['CIB '+label+' Not '+label,null],['CIB Black Label '+label,null],['CIB No '+label,null],
      ['Case Only Not '+label,null],['CIB PAL Not '+label,null],['CIB + Controller Not '+label,null]
    ]) {
      const title=base+suffix,sale={title,price:2800};
      for (const product of [original,reprint]) {
        const cur={product,condition:'cib',sales:{cib:[sale]}};
        assert.equal(invoke('floorQuickSales',{...cur,quickSales:cur})[0].odd,product!==wanted,title);
        for (const reviewed of [true,false])
          assert.equal(!!invoke('floorSaleListingMismatch',sale,product,title,reviewed),product!==wanted,title);
      }
    }
    for (const suffix of ['Not '+label+' Case','Non-'+label+' Edition Tested','Not Black Label'])
      assert.ok(invoke('floorSaleListingMismatch',{title:base+'CIB '+suffix},reprint),suffix);
  }
});
test('Included Nintendo devices stay separate from compatibility, requirements and named packages', () => {
  for (const [name,platform,tag,device] of [
    ['Wii Sports Resort','Wii','Nintendo Wii','Wii Motion Plus'],
    ['Super Mario 3D World','Wii U','Wii U','GamePad'],
    ['Super Mario Odyssey','Nintendo Switch','Nintendo Switch','Joy-Cons'],
    ['Mario Kart DS','Nintendo DS','Nintendo DS','Stylus'],
    ['Mario Kart 7','Nintendo 3DS','Nintendo 3DS','Stylus']
  ]) {
    const product={'product-name':name,'console-name':platform};
    const base=name+' '+tag+' CIB ';
    const bundle=['with #','Includes #','# Included','with OEM #','and #','w/ #'];
    const standard=['works only with #','compatible with #','tested with #','can be played with #',
      'does not come with #','requires #','# not included','no # included','with # support'];
    for (const suffix of [...bundle,...standard]) {
      const title=base+suffix.replace('#',device), sale={title,price:3900};
      const cur={product,condition:'cib',sales:{cib:[sale]}};
      const reject=bundle.includes(suffix);
      assert.equal(invoke('floorQuickSales',{...cur,quickSales:cur})[0].odd,reject,title);
      for (const reviewed of [false,true])
        assert.equal(!!invoke('floorSaleListingMismatch',sale,product,title,reviewed),reject,title);
    }
    const pack={...product,'product-name':name+' [With '+device+']'};
    assert.equal(invoke('floorSaleListingMismatch',{title:base+'with '+device},pack),null,device);
  }
});
test('A backwards compatibility claim cannot change the physical release generation', () => {
  for (const [name,system,tag,other,newer] of [
    ['Resident Evil 4','Playstation 4','PS4','Playstation 5','PS5'],
    ['Chrono Trigger','Nintendo DS','Nintendo DS','Nintendo 3DS','3DS'],
    ['Pikmin 1 + 2','Nintendo Switch','Nintendo Switch','Nintendo Switch 2','Switch 2'],
    ['Sonic Colors','Wii','Wii','Wii U','Wii U']
  ]) {
    const p={'product-name':name,'console-name':system}, different={...p,'console-name':other};
    for (const suffix of [' / '+newer+' compatible',' plays on '+newer,' compatible with '+newer,' also works on '+newer]) {
      const title=name+' '+tag+suffix;
      assert.equal(invoke('floorSaleListingMismatch',{title},p),null,title);
      assert.equal(invoke('floorSaleListingMismatch',{title},different,title,true),'Different platform',title);
      assert.equal(invoke('floorListingMismatch',title,different),'Different platform',title);
    }
  }
  for(const system of ['Playstation 4','Playstation 5']) {
    const p={'product-name':'Resident Evil 4 Remake','console-name':system};
    const title='Resident Evil 4 Remake PS4 / PS5 CIB';
    assert.ok(invoke('floorSaleListingMismatch',{title},p,title,true));
  }
});
test('Original and remake dates in sold titles require the selected release and physical platform', () => {
  for(const [name,year,earlier] of [['Resident Evil 4','2023','2016'],['Final Fantasy VII','2020','1997']]){
    const p={'product-name':name+' Remake','console-name':'Playstation 4','release-date':year+'-03-24',hasRemakeSibling:true};
    const base={...p,'product-name':name,'release-date':earlier+'-01-01'};
    const title=name+' (Sony Playstation 4, '+year+') Tested';
    const sale={title,price:2499};
    assert.equal(invoke('floorSaleListingMismatch',sale,p),null,title);
    assert.equal(invoke('floorSaleListingMismatch',sale,p,title,true),null,title);
    assert.ok(invoke('floorSaleListingMismatch',sale,base,title,true));
    for(const product of [p,base]) {
      const cur={product,condition:'cib',sales:{cib:[sale]}};
      for(const row of [invoke('floorSales',cur)[0],invoke('floorQuickSales',{...cur,quickSales:cur})[0]])
        assert.equal(row.odd,product===base,title);
    }
    assert.equal(invoke('floorSaleListingMismatch',{title:name+' Remake PS4 CIB'},p),null);
    for(const wrong of [name+' PS4',name+' PS4 Remastered',name+' PS4 '+earlier,name+' Remake PS4 '+earlier,
      name+' PS5 '+year,name+' PS4 '+year+' PAL',name+' PS4 '+year+' Deluxe Edition',name+' PS4 '+year+' + Fallout 4',
      name+' PS4 Remake PS5 '+year,name+' '+year,name+' PS4 '+earlier+' '+year]) {
      assert.ok(invoke('floorSaleListingMismatch',{title:wrong},p,wrong,true),wrong);
    }
    assert.ok(invoke('floorSaleListingMismatch',{title:name+' PS4 Remake'},base,undefined,true));
    assert.ok(invoke('floorSaleListingMismatch',sale,{...p,'release-date':null},title,true));
  }
});
test('Disc counts and publisher credits preserve all other game checks', () => {
  for (const [name,system] of [['Metal Gear Solid Twin Snakes','Gamecube'],['Resident Evil','Gamecube'],['Lost Odyssey','Xbox 360']]) {
    const p={'product-name':name,'console-name':system};
    for(const title of ['Mint Discs '+name+' '+system+' Complete CIB w/ Manual',name+' '+system+' 2 Discs In Box Tested Working'])
      assert.equal(invoke('floorSaleListingMismatch',{title},p),null,title);
    for(const title of [name+' '+system+' Disc 2 Only',name+' '+system+' 2 Discs In Box + Strategy Guide',name+' '+system+' PAL'])
      assert.ok(invoke('floorSaleListingMismatch',{title},p,title,true),title);
  }
});
test('Physical key cards retain the title, year range and exact platform after review', () => {
  const p={'product-name':'Street Fighter 6: Years 1-2 Fighters Edition','console-name':'Nintendo Switch 2'};
  for (const title of [
    'Nintendo Switch 2 - CAPCOM: Street Fighter 6 Years 1-2 Fighters Edition Tested',
    'Street Fighter 6 Year 1-2 Fighters Edition for Nintendo Switch 2 (Key Card)',
    'Street Fighter 6 Years 1-2 Fighters Edition Switch 2 - KEY CARD - Cartridge Only'
  ]) assert.equal(invoke('floorSaleListingMismatch',{title},p),null,title);
  for (const title of ['Street Fighter 6 Years 2-3 Fighters Edition Nintendo Switch 2',
    'Street Fighter 6 Year 1-3 Fighters Edition Nintendo Switch 2','Capcom Street Fighter 6 Nintendo Switch 2',
    'Street Fighter 6 Year 1-2 Fighters Edition for Nintendo Switch',
    'Street Fighter 6 Year 1-2 Fighters Edition Nintendo Switch 2 Code Only']) {
    for (const ai of [false,true]) assert.ok(invoke('floorSaleListingMismatch',{title},p,title,ai),title);
  }
});
test('Publisher credits and paired rating labels leave imports and other versions excluded', () => {
  for (const [name,system,tag] of [['The Last Story','Wii','T-Teen'],['Rune Factory Frontier','Wii','E10+'],
    ['Story of Seasons','Nintendo 3DS','E10+'],['No More Heroes','Wii','M-Mature']]) {
    const p={'product-name':name,'console-name':system};
    const title='XSEED Games '+name+' '+system+' '+tag+' NTSC-U/C';
    assert.equal(invoke('floorListingMismatch',title,p),null,title);
    for (const extra of [' Japanese Import',' Deluxe Edition',' + Mario Kart Wii Game'])
      assert.ok(invoke('floorListingMismatch',title+extra,p),title+extra);
  }
});
test('Publisher credits preserve exact editions and never complete a partial disc set', () => {
  for (const [name,platform,title] of [
    ['Dead Space 2','Xbox 360','Electronic Arts Dead Space 2 Xbox 360 CIB'],
    ['Resident Evil 4 Remake','Playstation 5','Capcom Resident Evil 4 Remake PS5'],
    ['Dead Space 2','Xbox 360','Electronic Arts Dead Space 2 2-Disc Set Horror Shooter M - Microsoft Xbox 360']
  ]) assert.equal(invoke('floorSaleListingMismatch',{title},{'product-name':name,'console-name':platform}),null,title);
  const p={'product-name':'Dead Space 2','console-name':'Xbox 360'};
  for (const title of ['Dead Space 2 Disc 1 Microsoft Xbox 360 EA Visceral Games Loose Disc Only',
    'Dead Space 2 Disc 2 Xbox 360 EA Disc Only','Electronic Arts Dead Space 2 PAL Xbox 360',
    'Electronic Arts Dead Space 2 Xbox 360 Platinum Hits'])
    assert.ok(invoke('floorSaleListingMismatch',{title},p,title,true),title);
});
test('Game play results and cleaned media contradict New while compatibility and case cleaning do not', () => {
  for (const [name,system,title] of [
    ['Brute Force','Xbox','Brute Force (Microsoft Xbox, 2003) CIB! W/ Manual & Insert! Works Great!'],
    ['Mario Party 7','Gamecube','Mario Party 7 Nintendo GameCube 2005 COMPLETE WORKS FINE'],
    ['Star Ocean Till the End of Time','Playstation 2','Star Ocean Till the End of Time PS2 PlayStation 2 CIB - Disc Cleaned']
  ]) {
    const p={'product-name':name,'console-name':system,'cib-price':1000};
    const row={title,price:1400};
    const cur={product:p,condition:'new',sales:{new:[row],cib:[row]}};
    assert.ok(invoke('floorSales',cur)[0].odd,title);
    assert.ok(invoke('floorQuickSales',{...cur,quickSales:cur})[0].odd,title);
    assert.equal(invoke('floorSales',{...cur,condition:'cib'})[0].odd,false,title);
    assert.ok(invoke('floorOdd',{title:name+' Factory Sealed with controllers',price:1400},'new',null,p));
    for (const suffix of ['works well with original hardware','works great on this system','outer case cleaned','disc never polished'])
      assert.equal(invoke('floorOdd',{title:name+' Factory Sealed '+suffix,price:1400},'new',null,p),false,suffix);
  }
});
test('Non-retail pressings stay separate from retail copies in every grade and after title or photo review', () => {
  for (const [name, system, title] of [
    ["Jeanne d'Arc", 'PSP', "Jeanne d'Arc PSP, Factory Sealed Promo"],
    ['PaRappa the Rapper 2', 'Playstation 2', 'PaRappa the Rapper 2 (PlayStation 2, PS2 2002) FACTORY SEALED! - Promo Copy'],
    ['Returnal', 'Playstation 5', 'Returnal PS5 Pre-Release Review Copy'],
    ['Brute Force', 'Xbox', 'Brute Force Xbox Kiosk Demo'],
    ['Pilotwings', 'Super Nintendo', 'Pilotwings SNES For Display Only'],
    ['Paper Mario: The Origami King','Nintendo Switch','Paper Mario: The Origami King Switch Sample Cartridge'],
  ]) {
    const p = { 'product-name':name, 'console-name':system, 'cib-price':1000 };
    const sale = { title, price:1200, date:'2026-12-01' };
    assert.match(invoke('floorSaleListingMismatch',sale,p,title,true), /edition/i);
    for (const condition of ['new', 'loose', 'cib']) {
      const c = {product:p,condition,sales:{[condition]:[sale]}};
      assert.ok(invoke('floorSales',c)[0].odd,title);
      assert.ok(invoke('floorQuickSales',{...c,quickSales:c})[0].odd,title);
      assert.ok(invoke('floorAmazonCandidateMismatch',{title,platforms:[system],amazonIdentity:{decision:'match'}},p,condition,true),title);
      assert.match(invoke('floorAmazonDescriptionMismatch',{regionDetails:['This listing is for a promotional copy.']},p,condition),/non-retail/);
    }
  }
});
test('Retail promo inserts and selected promotional versions retain ordinary platform and edition checks', () => {
  const p = {'product-name':'Blue Dragon','console-name':'Xbox 360'};
  for (const title of ['Blue Dragon xbox 360 Complete 3 Discs, Case, Promo inserts, And Manual',
    'Blue Dragon Xbox 360 CIB with promo poster','Blue Dragon Xbox 360 CIB Not a Promo']) {
    assert.equal(invoke('floorListingMismatch',title,p),null,title);
    assert.equal(invoke('floorAmazonCandidateMismatch',{title,platforms:['Xbox 360'],regionDetails:['Includes a promo card.','Platform for Display: Xbox 360']},p,'cib',true),null,title);
  }
  const selected = { 'product-name':'Monster Hunter Freedom [Promo Not For Resale]', 'console-name':'PAL PSP' };
  const t = 'Monster Hunter Freedom PSP Promo Not for Resale PAL';
  assert.equal(invoke('floorListingMismatch',t,selected),null);
  for (const bad of [t.replace('Promo ',''), t.replace('Not for Resale ',''), t.replace('PSP','PS2'),t.replace('PAL','NTSC-U')])
    assert.ok(invoke('floorListingMismatch',bad,selected,'',true),bad);
});
test('NFR shorthand follows the selected release in quick and researched comparisons', () => {
  for (const [name, system, suffix] of [
    ['Sonic the Hedgehog 2', 'Sega Genesis', 'Genesis'],
    ['Mario Kart 64', 'Nintendo 64', 'N64'],
  ]) {
    const standard = { 'product-name':name, 'console-name':system, 'cib-price':1299 };
    const promo = { ...standard, 'product-name':name + ' [Not for Resale]' };
    const normal = { title:name + ' ' + suffix + ' CIB', price:1100 };
    for (const label of ['NFR', 'N.F.R.', 'NotForResale', 'Not-for-Resale', 'Not for Resale']) {
      const special = { title:name + ' ' + label + ' ' + suffix + ' CIB', price:1999 };
      assert.match(invoke('floorSaleListingMismatch',special,standard,special.title,true), /edition|reprint/i);
      assert.equal(invoke('floorSaleListingMismatch',special,promo), null);
      assert.match(invoke('floorSaleListingMismatch',normal,promo), /edition/i);
      const quick = invoke('floorQuickSales', { product:standard, condition:'cib', quickSales:{ sales:{ cib:[normal,special] } } });
      assert.match(quick[0].exclusion, /edition|reprint/i);
      assert.equal(quick[1].odd,false);
    }
  }
});
test('Seller possessives can match a catalog missing its apostrophe without changing nearby games', () => {
  for (const [name,system,title] of [
    ['Rhythm Thief & The Emperors Treasure','Nintendo 3DS',"Rhythm Thief & the Emperor's Treasure, Complete Rare Nintendo 3DS Game"],
    ['Luigis Mansion 3','Nintendo Switch',"Luigi's Mansion 3 Switch CIB"],
    ['Zelda Links Awakening DX','GameBoy Color','Zelda Link\u2019s Awakening DX GBC CIB'],
    ['Tony Hawks Pro Skater 2','Playstation',"Tony Hawk's Pro Skater 2 PS1 Complete"]
  ]) {
    const p={id:'11','product-name':name,'console-name':system,'cib-price':1000};
    const c={product:p,condition:'cib',sales:{cib:[{title,price:1400}]}};
    assert.equal(invoke('floorSales',c)[0].odd,false,title);
    assert.equal(invoke('floorQuickSales',{...c,quickSales:c})[0].odd,false,title);
    assert.equal(invoke('floorAmazonCandidateMismatch',{title,platforms:[system]},p,'cib',true),null,title);
    for (const suffix of [' Japanese Import',' Collector Edition',' + Mario Kart 8'])
      assert.ok(invoke('floorListingMismatch',title+suffix,p),title+suffix);
    const other=name.replace(/([a-z]{3,})s\b/i,"$1's")+' Retribution';
    p.otherCatalogTitles=invoke('floorCatalogExtensions',p,[{...p,id:'12','product-name':other}]);
    assert.match(invoke('floorListingMismatch',other,p,'',true),/separately/,other);
  }
  assert.ok(invoke('floorListingMismatch',"Luigi's Mansion 2 Switch CIB",{'product-name':'Luigis Mansion 3','console-name':'Nintendo Switch'}));
  assert.ok(invoke('floorListingMismatch','Dragon SNES CIB',{'product-name':'Dragons','console-name':'Super Nintendo'}));
});
test('A catalog game with named equipment requires exactly that equipment in either order', () => {
  for (const [name,system,title] of [
    ['Donkey Konga w/ Bongo','Gamecube','Donkey Konga + Bongo Controller Bundle (Gamecube, 2004) Complete Tested w Manual'],
    ['Donkey Konga w/ Bongo','Gamecube','Donkey Konga With Bongos (Nintendo GameCube, 2005)'],
    ["Wii Zapper with Link's Crossbow Training",'Wii',"Link's Crossbow Training (Nintendo Wii, 2007) w/ Zapper"],
    ['Wii Fit U with Fit Meter','Wii U','Wii Fit U Wii U CIB with Fit Meter'],
    ['Wii Fit U with Balance Board and Fit Meter','Wii U','Wii Fit U Nintendo Wii U CIB with Balance Board + Fit Meter'],
    ['Mario Kart Live: Home Circuit [Mario Set]','Nintendo Switch','Mario Kart Live Home Circuit Mario Set Nintendo Switch Complete'],
    ["Link's Crossbow Training",'Wii',"Link's Crossbow Training Wii No Zapper"],
  ]) {
    const product={id:'101','product-name':name,'console-name':system,'cib-price':1900};
    const c={product,condition:'cib',sales:{cib:[{title,price:2100}]}};
    assert.equal(invoke('floorSales',c)[0].odd,false,title);
    assert.equal(invoke('floorQuickSales',{...c,quickSales:c})[0].odd,false,title);
    assert.equal(invoke('floorAmazonCandidateMismatch',{title,platforms:[system]},product,'cib',true),null,title);
  }
});
test('A game title on equipment, a partial set or another set cannot return via AI or Amazon', () => {
  for (const [name,system,titles] of [
    ['Mario Kart Live: Home Circuit [Mario Set]','Nintendo Switch',['Mario Kart Live Home Circuit Mario Set Nintendo Switch - Car Only','Mario Kart Live Home Circuit Luigi Set Nintendo Switch Complete']],
    ['Guitar Hero: On Tour (game only)','Nintendo DS',['Guitar Hero On Tour Nintendo DS Hand Grip Controller Only','Guitar Hero On Tour Nintendo DS With Grip']],
    ['Kinect Adventures','Xbox 360',['Xbox 360 Kinect Adventures sensor only','Xbox 360 Kinect Adventures with Kinect Sensor']],
    ["Link's Crossbow Training",'Wii',["Link's Crossbow Training Wii Zapper Only","Link's Crossbow Training Wii with Zapper","Nintendo Wii Links Crossbow Training Brand New Sealed & New Zapper Gun","Link's Crossbow Training Nintendo Wii Zelda OEM Zapper Gun"]],
    ['Wii Fit U with Fit Meter','Wii U',['Wii Fit U Wii U CIB','Wii Fit U Wii U No Fit Meter CIB','Wii Fit U Wii U CIB Does Not Include Fit Meter','Wii Fit U with Balance Board and Fit Meter Wii U','Wii Fit U Wii U with two Fit Meters']],
    ['Wii Fit U with Balance Board and Fit Meter','Wii U',['Wii Fit U Nintendo Wii U CIB with Fit Meter']],
    ['Donkey Konga w/ Bongo','Gamecube',['Donkey Konga 1 & 2 with Bongos Nintendo GameCube CIB','Donkey Konga CIB Gamecube','Donkey Konga GameCube 2 DK Bongos','Donkey Konga with Bongos Gamecube No Disc','Donkey Konga with Bongos Gamecube No Game','Donkey Konga with Bongos GameCube Japanese import','Donkey Konga GameCube DK Bongos']],
  ]) for (const title of titles) {
    const product={id:'102','product-name':name,'console-name':system,'cib-price':1900};
    const c={product,condition:'cib',sales:{cib:[{title,price:2100}]}};
    assert.ok(invoke('floorSales',c)[0].odd,title);
    assert.ok(invoke('floorQuickSales',{...c,quickSales:c})[0].odd,title);
    assert.ok(invoke('floorSaleListingMismatch',{title},product,title,true),title);
    assert.ok(invoke('floorAmazonCandidateMismatch',{title,platforms:[system],amazonIdentity:{decision:'match'}},product,'cib',true),title);
  }
});
test('Omitted or compatible equipment does not count as extra equipment', () => {
  const p={'product-name':'Wii Fit U (game only)','console-name':'Wii U'};
  for (const title of ['Wii Fit U Game, Does Not Include Fit Meter or Wii Balance Board','Wii Fit U CIB compatible with Fit Meter','Wii Fit U CIB no Wii Balance Board'])
    assert.equal(invoke('floorExtraPeripheral',title,p),false,title);
  assert.equal(invoke('floorExtraPeripheral','Wii Fit U CIB no Fit Meter but includes Wii Balance Board',p),true);
});
test('Game only may describe omitted peripherals only with separate boxed evidence', () => {
  for(const [name,system,title,extra] of [
    ['Donkey Konga (Game only)','Gamecube','Donkey Konga (Game only) GC CIB W/ Manual - GameCube','with matching bongos'],
    ['Wii Fit U (game only)','Wii U','Wii Fit U Game Only For Nintendo Wii U CIB Tested & Working','with pedometer'],
    ['Rock Band 3','Xbox 360','Rock Band 3 Xbox 360 Game Only CIB','with Fender Stratocaster'],
    ['Dance Dance Revolution Extreme','Playstation 2','Dance Dance Revolution Extreme (Sony PlayStation 2, 2008) CIB TESTED Game Only','with dance mat']
  ]) {
    const p={'product-name':name,'console-name':system,'cib-price':1000};
    const accepted=t=>{
      const c={product:p,condition:'cib',sales:{cib:[{title:t,price:1099}]}};
      const ok=!invoke('floorSales',c)[0].odd;
      assert.equal(!invoke('floorQuickSales',{...c,quickSales:c})[0].odd,ok,t);
      return ok;
    };
    assert.ok(accepted(title),title);
    for(const bad of [title.replace('CIB',''),title+' '+extra,title+' Disc Only',title+' no case',title+' No Manual'])
      assert.equal(accepted(bad),false,bad);
    assert.ok(invoke('floorSaleListingMismatch',{title},p,title+' '+extra,true));
    assert.ok(invoke('floorLooseConditionMismatch',title,'loose',p),title);
  }
  for (const [name,system] of [['Ring Fit Adventure','Nintendo Switch'],['MotorStorm','Playstation 3']]) {
    const p={'product-name':name,'console-name':system};
    assert.ok(invoke('floorOdd',{title:name+' '+system+' Game Only CIB'},'cib',null,p));
  }
});
test('catalog possessives and Game Boy Color aliases preserve platform, sequel, and edition checks', () => {
  const zelda = { 'product-name':"Zelda Link's Awakening DX", 'console-name':'GameBoy Color' };
  const luigi = { 'product-name':"Luigi\u2019s Mansion 3", 'console-name':'Nintendo Switch' };
  const crystal = { 'product-name':'Pokemon Crystal', 'console-name':'GameBoy Color' };
  const reject = (product,title) => assert.ok(invoke('floorSaleListingMismatch',{title},product),title);
  const accept = (product,title) => assert.equal(invoke('floorSaleListingMismatch',{title},product),null,title);
  accept(zelda,'The Legend of Zelda Links Awakening DX Gameboy Color CIB');
  accept(zelda,'Zelda Links Awakening DX GBC CIB');
  accept(luigi,'Luigis Mansion 3 Nintendo Switch Complete');
  accept(crystal,'Pokemon Crystal GBC CIB Game Boy Blue Suicune Cart Original');
  assert.equal(invoke('floorAmazonPlatformConfirmed',{title:'Pokemon Crystal', platforms:['GBC']},crystal),true);
  reject(zelda,'The Legend of Zelda Links Awakening GBC CIB');
  reject(zelda,'Zelda Links Awakening DX Game Boy Advance');
  reject(zelda,'Zelda Links Awakening DX GBC Japanese Import');
  reject(luigi,'Luigis Mansion 2 HD Switch');
  reject(luigi,'Luigis Mansion 3 Nintendo Switch + Mario Kart 8');
  reject({ 'product-name':'Tetris', 'console-name':'GameBoy' },'Tetris GBC CIB');
  reject({ 'product-name':'Dragon', 'console-name':'GameBoy Color' },'Dragons GBC');
});
test('a separate ownership note does not make a lot or hide a second game', () => {
  for (const [name,system,platform] of [['Pokemon Emerald','GameBoy Advance','GBA'],['Gotcha Force','Gamecube','GameCube'],['Rule of Rose','Playstation 2','PS2']]) {
    const p={'product-name':name,'console-name':system};
    const title=name+' '+platform+' Complete CIB';
    for (const note of ['One Owner','Original Owner','Single-owner']) {
      const marked=title+', '+note;
      assert.equal(invoke('floorSaleListingMismatch',{title:marked},p),null,marked);
      for (const other of [marked+' + Super Mario World',title+' + Super Mario World, '+note,marked+' + Tony Hawk 2']) {
        assert.ok(invoke('floorSaleListingMismatch',{title:other},p,other,true),other);
      }
    }
  }
});

test('an additional subtitle stays reviewable without admitting an explicit second game', () => {
  const product = { 'product-name':'Donkey Kong Country 2', 'console-name':'Super Nintendo' };
  const title = "Donkey Kong Country 2 Diddy's Kong Quest SNES CIB";
  assert.match(invoke('floorSaleListingMismatch',{title},product), /extension/);
  assert.equal(invoke('floorSaleListingMismatch',{title},product,title,true),null);
  const lot = title + ' + Donkey Kong Country 3';
  assert.ok(invoke('floorSaleListingMismatch',{title:lot},product,lot,true));
});
test('split catalog compounds and US market labels cannot create a Gold edition or conceal a different release', () => {
  for (const [name, platform, listing] of [
    ['Pokemon HeartGold Version','Nintendo DS','Pokemon Heart Gold Version Nintendo DS CIB'],
    ['Pokemon SoulSilver Version','Nintendo DS','Pokemon Soul Silver Version DS CIB'],
    ['BioShock Infinite','Xbox 360','Bio Shock Infinite Xbox 360 CIB'],
    ['Persona 4 Golden','Playstation Vita','Persona 4 Golden PS Vita US Edition CIB'],
    ['Kid Icarus Uprising','Nintendo 3DS','Kid Icarus Uprising (Nintendo 3DS, 2012) US Edition Complete'],
  ]) {
    const p = { 'product-name':name, 'console-name':platform };
    assert.equal(invoke('floorListingMismatch',listing,p), null,listing);
    assert.ok(invoke('floorListingMismatch',listing + ' Non-US Edition',p));
    assert.ok(invoke('floorListingMismatch',listing + ' Deluxe Edition',p));
    assert.ok(invoke('floorListingMismatch',listing + ' UK Edition',p));
  }
  const standard = { 'product-name':'Resident Evil 5','console-name':'Xbox 360' };
  assert.match(invoke('floorListingMismatch','Resident Evil 5 Gold Version Xbox 360 CIB',standard),/edition/i);
  assert.ok(invoke('floorListingMismatch','Resident Evil 5 US Edition Deluxe Xbox 360',standard));
});
test('A factory Pak is allowed only with the matching retail game, never as loose evidence', () => {
  for(const [name,pak,wrong] of [
    ['Pokemon Stadium','Transfer','Rumble'],
    ['Donkey Kong 64','Expansion','Transfer'],
    ['Star Fox 64','Rumble','Expansion']
  ]) {
    const p={'product-name':name,'console-name':'Nintendo 64'};
    const base=name+' Nintendo 64 N64 CIB';
    for(const title of [base+' + '+pak+' Pak',base+' with '+pak+' Pack Big Box',base+' w/ '+pak+' Pak']) {
      assert.equal(invoke('floorListingMismatch',title,p),null,title);
      assert.equal(invoke('floorOdd',{title},'cib',null,p),false,title);
      assert.equal(invoke('floorOdd',{title},'loose',null,p),true,title);
    }
    for(const title of [base+' with '+wrong+' Pack',base+' with 2 '+pak+' Paks',base+' + '+pak+' Pak Only',
      name+' N64 '+pak+' Pak tested',base+' with '+pak+' Pak Japan Import',base+' + '+pak+' Pak + Mario Kart 64'])
      assert.ok(invoke('floorListingMismatch',title,p,'',true),title);
  }
  const unrelated={'product-name':'Pokemon Stadium 2','console-name':'Nintendo 64'};
  assert.ok(invoke('floorListingMismatch','Pokemon Stadium 2 N64 CIB + Transfer Pak',unrelated,'',true));
});
test('Numbered disc subtitles, replacement batteries, publisher credits and New descriptions', () => {
  for(const [name,platform,title] of [
    ['Metal Gear Solid 3 Subsistence','Playstation 2','Metal Gear Solid 3 Subsistence PS2 Disc 2 PERSISTENCE Only'],
    ['Final Fantasy VII','Playstation','Final Fantasy VII PS1 Disc 3 (Game Disc) Only'],
    ['Halo 3 ODST','Xbox 360','Halo 3 ODST Xbox 360 Disc 2 Multiplayer Only']
  ]) {
    const p={'product-name':name,'console-name':platform};
    assert.ok(invoke('floorListingMismatch',title,p,'',true),title);
    for(const suffix of [' Both Discs',' Disc 1 and 2 Only',' Disc 2 has only minor scratches',' Disc 2 sleeve only'])
      assert.equal(invoke('floorPartialDiscSet',name+suffix,p),false,suffix);
  }
  for(const [name,platform] of [['Pokemon Emerald','GameBoy Advance'],['Golden Sun','GameBoy Advance']]) {
    const p={'product-name':name,'console-name':platform}, title=name+' GBA CIB + NEW BATTERY! Tested';
    assert.equal(invoke('floorListingMismatch',title,p),null,title);
    assert.ok(invoke('floorOdd',{title},'new',null,p));
    assert.ok(invoke('floorOdd',{title:name+' GBA CIB New Save Batt'},'new',null,p));
    assert.ok(invoke('floorListingMismatch',title+' + Another Game',p));
  }
  for(const [name,platform] of [['Pokemon Stadium','Nintendo 64'],['Kingdom Hearts 2','Playstation 2']]) {
    const p={'product-name':name,'console-name':platform}, base=name+' '+platform;
    assert.equal(invoke('floorOdd',{title:base+' NEW GAME W/INSERTS'},'cib',null,p),true);
    for(const suffix of [' Like New Game',' New Game Case',' New Game Save File'])
      assert.equal(invoke('floorOdd',{title:base+suffix},'cib',null,p),false,suffix);
  }
  const p={'product-name':'Kingdom Hearts 2','console-name':'Playstation 2'};
  assert.equal(invoke('floorListingMismatch','Kingdom Hearts II PS2 PlayStation 2 Square Enix Tested -FREE SHIP',p),null);
  assert.ok(invoke('floorListingMismatch','Kingdom Hearts II PS2 Square Enix Greatest Hits',p,'',true));
});
test('separately packaged releases require the matching contents even after identity review', () => {
  for (const [name, platform, label, marker] of [
    ['Kid Icarus Uprising','Nintendo 3DS','Big Box','Big Box'],
    ['Example Party','Wii','Big Box','Big-Box'],
    ['Pokemon HeartGold Version','Nintendo DS','Pokewalker','Poke Walker'],
    ['Pokemon SoulSilver Version','Nintendo DS','Pokewalker','Pok\u00e9walker'],
  ]) {
    const standard = { 'product-name':name,'console-name':platform,'cib-price':1200 };
    const special = { ...standard, 'product-name':name + ' [' + label + ']' };
    const plain = name + ' ' + platform + ' CIB';
    const title = plain + ' + ' + marker;
    const compare = (text,p) => invoke('floorSaleListingMismatch',{title:text},p,text,true);
    assert.match(compare(title,standard),/package/i);
    assert.match(compare(plain,special),/package/i);
    assert.match(compare(plain + ' without the ' + marker,special),/package/i);
    assert.match(compare(plain + ' ' + marker + ' only',special),/package/i);
    assert.equal(invoke('floorListingMismatch',title,special),null);
    assert.equal(invoke('floorListingMismatch',plain,standard),null);
    assert.ok(compare(title + ' + another game',special));
    assert.ok(compare(title + ' PAL',special));
    const cur = { product:standard, condition:'cib', quickSales:{sales:{cib:[{title,price:1999}]}} };
    assert.match(invoke('floorQuickSales',cur)[0].exclusion,/package/i);
    assert.match(invoke('floorAmazonMismatch',{...cur,amazon:{found:true,title,platforms:[platform]}}),/package/i);
  }
  assert.equal(invoke('floorListingMismatch','EarthBound Super Nintendo Complete Big Box',
    {'product-name':'EarthBound','console-name':'Super Nintendo'}),null);
});
test('PSP UMD-only sales can confirm loose games while movies and pairs stay excluded', () => {
  for (const name of ['Patapon', 'Star Ocean First Departure']) {
    const product = { 'product-name':name, 'console-name':'PSP', 'loose-price':1275 };
    for (const media of ['UMD ONLY','UMD Disc Only','UMD Game Disc Only']) {
      const sale = { title:name + ' Sony PSP ' + media, price:1700 };
      const cur = { product, condition:'loose', sales:{loose:[sale]}, quickSales:{sales:{loose:[sale]}} };
      assert.equal(invoke('floorSales',cur)[0].odd,false);
      assert.equal(invoke('floorQuickSales',cur)[0].odd,false);
      assert.equal(invoke('floorOdd',sale,'cib',null,product),true);
    }
    for (const suffix of ['UMD Movie Only','UMD Video Disc Only','Movie UMD Only','UMD Film']) {
      const title = name + ' Sony PSP ' + suffix;
      assert.ok(invoke('floorSaleListingMismatch',{title},product,title,true));
    }
  }
  assert.ok(invoke('floorListingMismatch','Patapon & Patapon 2 UMD Only Both Tested Working Sony PSP',
    {'product-name':'Patapon','console-name':'PSP'}));
});
test('Quick pricing retains its own region but conflicting labels override it', () => {
  for (const [name,platform,tag] of [
    ['Mario Kart World','Nintendo Switch 2','Switch 2'],['Mario Party 6','Gamecube','Gamecube'],['Rhythm Heaven Fever','Wii','Wii']
  ]) {
    const title=name+' '+tag+' Game';
    const us={id:'100','product-name':name,'console-name':platform,'cib-price':1200};
    const pal={...us,id:'101','console-name':'PAL '+platform};
    const sale={title,price:1300,sourcePcId:'101',sourcePcConsole:pal['console-name']};
    const quick=(row)=>invoke('floorQuickSales',{product:pal,condition:'cib',quickSales:{sales:{cib:[row]}}})[0];
    assert.equal(invoke('floorSaleListingMismatch',sale,pal,title,true),null);
    assert.equal(invoke('floorSaleListingMismatch',sale,us,title+' USA ESRB',true),null);
    assert.ok(invoke('floorSaleListingMismatch',{title},us,title+' JAPANESE Ver Video Gaming',true));
    assert.ok(invoke('floorSaleListingMismatch',{title},us,title+' Italian Ver.',true));
    assert.ok(!quick(sale).odd,title);
    assert.ok(quick({...sale,sourcePcId:'102'}).odd);
    assert.ok(quick({...sale,title:title+' ESRB E'}).odd);
    assert.ok(quick({...sale,title:title+' USA'}).odd);
    assert.equal(invoke('floorListingMismatch',title+' ESRB E',us),null);
  }
});
test('bare case replacements stay distinct from games with replacement cases', () => {
  for (const [name,platform,tag] of [['Tekken 3','Playstation','PS1'],['Tekken 4','Playstation 2','PS2'],
    ['Mario Kart 8 Deluxe','Nintendo Switch','Nintendo Switch'],['Halo Campaign Evolved','Xbox Series X','Xbox Series X']]) {
    const p={'product-name':name,'console-name':platform};
    for (const suffix of ['Case Replacement','Replacement Case','Replacement Game Case','Replacement Case and Manual']) {
      const title=name+' '+tag+' '+suffix;
      for (const reviewed of [false,true])
        assert.ok(invoke('floorSaleListingMismatch',{title},p,title,reviewed),title);
    }
    for (const suffix of ['With Replacement Case','CIB Replacement Case','Game with Original Case','Disc with Replacement Case'])
      assert.equal(invoke('floorBarePackaging',name+' '+tag+' '+suffix,p),null,suffix);
  }
});

test('terminal game disclaimers exclude packaging without rejecting condition notes', () => {
  for (const [name,platform] of [['Tekken 3','Playstation'],['Metal Gear Solid 2','Playstation 2'],['Diddy Kong Racing DS','Nintendo DS']]) {
    const product={'product-name':name,'console-name':platform};
    for (const suffix of ['Case and Inserts No Media','Not the Game!','(No Game Media)']) {
      const title=name+' '+suffix;
      for (const reviewed of [false,true])
        assert.equal(invoke('floorSaleListingMismatch',{title},product,title,reviewed),'Missing game media',title);
    }
    for (const suffix of ['No media damage','Not the Game of the Year Edition','Manual Included','CIB with Original Case'])
      assert.equal(invoke('floorOmittedGame',name+' '+suffix,product),false,suffix);
  }
});

test('Collector coins bundled with the game do not price the standard copy', () => {
  const p={'product-name':'Halo: Campaign Evolved','console-name':'Xbox Series X'};
  const base='Halo Campaign Evolved - Xbox Series X Brand New';
  const check=title=>invoke('floorSaleListingMismatch',{title,directEbay:true},p);
  assert.equal(check(base),null);
  for(const suffix of [' with Collector Coin',' w/ Collector’s Coin',' Includes Collectors Coins'])
    assert.ok(check(base+suffix),suffix);
  assert.equal(invoke('floorExtraMismatch',base+' with Collector Coin','Halo Campaign Evolved [Collector Coin]'),false);
  assert.equal(invoke('floorExtraMismatch',base+' without Collector Coin',p['product-name']),false);
});
test('Hinokami Chronicles accepts the full franchise name without admitting the sequel or other releases', () => {
  const p={'product-name':'Demon Slayer: The Hinokami Chronicles','console-name':'Xbox Series X'};
  const check=title=>invoke('floorSaleListingMismatch',{title,directEbay:true},p);
  const base='Demon Slayer -Kimetsu No Yaiba- The Hinokami Chronicles';
  assert.equal(check('DEMON SLAYER KIMETSU NO YAIBA THE HINOKAMI CHRONICLES - Xbox Series X, Brand New'),null);
  assert.equal(check(base+' Xbox One/Series X - Sealed'),null);
  assert.equal(check('Demon Slayer Kimetsu No Yaiba The Hinokami Chronicles Xbox One & Series X'),null);
  for(const suffix of [' Xbox One and Series',' Xbox One & Series X + PS5',' 2 Xbox One & Series X',' Xbox One & Series X Game Lot of 6'])
    assert.ok(check(base+suffix),suffix);
  for(const suffix of [' 2 Xbox Series X',' II Xbox Series X',' Xbox One',' PS5',' Deluxe Edition Xbox Series X',' + Sweep the Board Xbox Series X'])
    assert.ok(check(base+suffix),suffix);
  assert.ok(check('Demon Slayer Kimetsu No Yaiba Sweep the Board Xbox Series X'));
});
test('Cobra Kai Karate Kid Saga preserves the Xbox release and excludes sequels, lots and other platforms', () => {
  const p={'product-name':'Cobra Kai: The Karate Kid Saga Continues','console-name':'Xbox One'};
  const check=title=>invoke('floorSaleListingMismatch',{title,directEbay:true},p);
  const base='Cobra Kai Karate Kid Saga';
  for(const title of [base+' (Xbox One Series X)',base+' - Microsoft Xbox One','Cobra Kai: The Karate Kid Saga Continues Xbox One'])
    assert.equal(check(title),null,title);
  for(const title of ['Cobra Kai Xbox One','Cobra Kai 2 Dojos Rising Xbox One','Cobra Kai The Karate Kid Xbox One',
    base+' 2 Xbox One',base+' Dojos Rising Xbox One',base+' PS4',base+' Xbox Series X',
    base+' Xbox One + Power Rangers',base+' Xbox One PAL',base+' Xbox One Deluxe Edition'])
    assert.ok(check(title),title);
  const sealed={title:'NEW SEALED '+base+' - Microsoft Xbox One',directEbay:true};
  assert.equal(invoke('floorOdd',sealed,'cib',null,p),true);
  assert.equal(invoke('floorOdd',sealed,'new',null,p),false);
});
test('EA publisher credits preserve explicit game evidence and reject bare manuals', () => {
  const p={'product-name':'Looney Tunes Back in Action','console-name':'Gamecube'};
  const check=(title,product=p)=>invoke('floorSaleListingMismatch',{title,directEbay:true},product);
  for(const title of ['Nintendo GameCube Looney Tunes Back In Action EA Manual Included CIB',
    'EA Looney Tunes: Back in Action GameCube 2003 Manual Included NTSC-U/C E',
    'Electronic Arts Looney Tunes: Back in Action GameCube Manual Included E',
    'EA Looney Tunes Back in Action GameCube + Manual'])
    assert.equal(check(title),null,title);
  for(const title of ['Electronic Arts Looney Tunes: Back in Action GameCube Manual E NTSC-U/C 2003',
    'EA Looney Tunes: Back in Action Nintendo GameCube Manual 2003 E NTSC-U/C',
    'Looney Tunes Back in Action GameCube EA Manual','Looney Tunes Back in Action GameCube Manual EA',
    'EA Looney Tunes Back in Action GameCube CIB PAL','EA Looney Tunes Back in Action PS2 CIB',
    'Looney Tunes Back in Action GameCube + EA Sports FIFA 2004'])
    assert.ok(check(title),title);
  const ps2={...p,'product-name':'Burnout 3 Takedown','console-name':'Playstation 2'};
  assert.equal(check('EA Burnout 3 Takedown PS2 Complete CIB',ps2),null);
  assert.ok(check('EA Burnout 3 Takedown PS2 Manual',ps2));
});

test('Pokémon GO accessory names distinguish Plus + from the original and Switch console bundles', () => {
  const p={'product-name':'Nintendo Pokemon Go Plus +','console-name':'Nintendo Switch',genre:'Accessories'};
  const old={...p,'product-name':'Nintendo Pokemon Go Plus'};
  const check=(title,product=p)=>invoke('floorSaleListingMismatch',{title,directEbay:true},product);
  for(const title of ["Nintendo Switch Pokémon Let's Go Pikachu Console w/ Pokeball Plus *READ DESC*",
    "Nintendo Switch Pokemon Let's Go Eevee with Poke Ball Plus",'Nintendo Pokemon Go Plus',
    'Nintendo Pokemon GO Plus + wristband','Nintendo Pokemon GO Plus+ Case Only',
    'Pokemon GO Plus+ Silicone Cover','Charging Case for Pokémon Go Plus+','Pokemon Go Plus+ for parts',
    'Nintendo Pokemon GO Plus+ + Nintendo Switch Console','Nintendo Pokemon GO Plus+ + 2 Games'])
    assert.ok(check(title),title);
  for(const title of ['Nintendo Pokémon GO Plus +','Nintendo Pokemon Go Plus Plus','Pokémon GO Plus+',
    'Nintendo Pokemon GO ++ Tested','Pokemon GO Plus + Nintendo Official']){
    assert.equal(check(title),null,title);
    assert.ok(check(title,old),title);
  }
  assert.equal(check('Nintendo Pokémon GO Plus',old),null);
});

test('soundtrack bundles do not imply extra games or Wii controllers', () => {
  const p={'product-name':'Zelda Skyward Sword [Soundtrack Bundle]','console-name':'Wii'};
  const check=(title,product=p)=>invoke('floorSaleListingMismatch',{title,directEbay:true},product);
  const game='The Legend of Zelda: Skyward Sword Wii';
  for(const suffix of ['w/ Gold Zelda Wii Remote','with Wiimote Controller','w/ Gold Wii controller',
    'W/ Music CD + Twilight Princess Cib Wii','+ Super Smash Bros. Brawl (Nintendo Wii) MINT',
    'No Music CD','Bundle Version Gold Remote Plus Soundtrack CD'])
    assert.ok(check(game+' '+suffix),suffix);
  for(const suffix of ['Complete W/Music CD 25th Anniversary','CIB + Music CD','with CD No Remote',
    'with Music CD Wii Remote required','CIB w/ OST'])
    assert.equal(check(game+' '+suffix),null,suffix);
  const other={...p,'product-name':'Example Game [Soundtrack Bundle]'};
  for(const suffix of ['Pristine Tested 1Y Guarantee','CIB, Inserts, Nintendo, Refurbished','Game IOB W/Manual Tested Works']){
    assert.ok(check(game+' '+suffix),suffix);
    assert.equal(check(game+' '+suffix,{...p,'product-name':'Zelda Skyward Sword'}),null,suffix);
  }
  assert.ok(check('Example Game Wii CIB',other));
  assert.equal(check('Example Game Wii CIB with CD',other),null);
  for(const bundle of [p,other]){
    const base=invoke('floorStandardGame',bundle);
    const title=base['product-name']+' Wii CIB';
    assert.equal(check(title,base),null);
    for(const suffix of [' with CD Refurbished & Tested',' w/ Music Disc',' + OST']){
      assert.ok(check(title+suffix,base),suffix);
      assert.equal(check(title+suffix,bundle),null,suffix);
    }
    assert.equal(check(title+' with CD',{...base,hasSoundtrackEdition:false}),null);
  }
  assert.ok(check('Example Game PS1 CIB with CD',{'product-name':'Example Game [OST Bundle]','console-name':'Playstation'}));
  const music='Nintendo Wii - Legend of Zelda: Skyward Sword [Music CD Bundle] - CIB - Refurb';
  assert.equal(check(music),null);
  for(const title of [music,music.replace('Music CD','Soundtrack')]){
    assert.equal(invoke('floorOdd',{title,directEbay:true},'cib',null,p),false);
    assert.equal(invoke('floorOdd',{title:title+' Game Lot Bundle',directEbay:true},'cib',null,p),true);
  }
  assert.ok(check(music,{...p,'product-name':'Zelda Skyward Sword'}));
  assert.equal(check('Legend of Zelda Skyward Sword Nintendo Wii 25th Anniversary TESTED CIB w/CD'),null);
  assert.equal(check('Example Game Wii [Music CD Bundle] CIB',other),null);
  assert.equal(check('Example Game Wii CIB w/Music Disc',other),null);
  assert.ok(check('Example Game Wii CIB w/ 25th Anniversary CD',other));
  for(const suffix of ['Complete CIB w/Music Disc','CIB Complete w/ 25th Anniversary CD & Manual','25th Anniversary W/ Music CD CIB'])
    assert.equal(check(game+' '+suffix),null,suffix);
  for(const suffix of ['Music Disc Only','No Music Disc','25th Anniversary CD Missing','No 25th Anniversary CD',
    '25th Anniversary W/ Music CD + Twilight Princess','w/Music Disc PAL','w/ 25th Anniversary CD and Gold Wii Remote'])
    assert.ok(check(game+' '+suffix),suffix);
  for(const suffix of ['No CD','Soundtrack missing','Music CD not included','Soundtrack CD only',
    '[Music CD Bundle] + Twilight Princess','[Music CD Bundle] PAL','[Music CD Bundle] with Wii Remote'])
    assert.ok(check(game+' '+suffix),suffix);
  assert.ok(check('Example Game Wii with Wii Remote',other));
  assert.equal(check('Example Game Wii with Music CD',other),null);
  assert.equal(invoke('floorWiiExtras',game+' with Wii Remote',{...p,'product-name':'Zelda Skyward Sword [Remote Bundle]'}),false);
});

test('Flashback Classics Xbox One printed contents do not describe a seller lot', () => {
  const p={'product-name':'Atari Flashback Classics Vol 2','console-name':'Xbox One'};
  const first={...p,'product-name':'Atari Flashback Classics Vol 1'};
  const check=(title,product=p)=>invoke('floorSaleListingMismatch',{title,directEbay:true},product);
  const name='Atari Flashback Classics Vol 2 Xbox One';
  const other='Atari Flashback Classics Vol 1 Microsoft Xbox One Video Game 50 Games On 1 Disc';
  assert.equal(check(other,first),null);
  assert.ok(check(other));
  assert.equal(check('SEALED Atari Flashback Classics Vol. 2 Xbox One 50 Games E NTSC-U/C 2016'),null);
  assert.equal(check(name+' 50 Games Retro Arcade Collection NEW'),null);
  for(const suffix of ['2 Games','50 Games Lot','50 Games + Vol 1','Bundle 50 Games','with 50 games','50 Games PS4'])
    assert.ok(check(name+' '+suffix),suffix);
  assert.ok(check('Atari Flashback Classics Vol 3 Xbox One 50 Games'));
  assert.ok(check('Halo 5 Xbox One 50 Games', {...p,'product-name':'Halo 5'}));
});

test('print ad posters and glossy poster prints cannot verify as games', () => {
  for (const [name,platform,title] of [
    ['Ratchet: Deadlocked','Playstation 2','Ratchet: Deadlocked PS2 2006 Print Ad/Poster Official EB Games Ratchet & Clank'],
    ['Metal Gear Solid 2 Substance','Playstation 2','Poster Metal Gear Solid 2 Substance PS2 Glossy Unframed Poster Print G0692'],
    ['Tekken 3','Playstation','Tekken 3 PS1 Print Ad Poster']
  ]) {
    const p={'product-name':name,'console-name':platform};
    for (const reviewed of [false,true])
      assert.match(invoke('floorSaleListingMismatch',{title},p,title,reviewed),/poster/i,title);
    for (const note of ['CIB w/ original poster','CIB with Print Ad Poster','with original print ad/poster'])
      assert.equal(invoke('floorSaleListingMismatch',{title:name+' '+note},p),null,note);
  }
});

test('Promotional posters are not standalone game sales but may accompany a complete game', () => {
  for (const [name,platform,title] of [
    ['Halo: Campaign Evolved','Xbox Series X','HALO CAMPAIGN EVOLVED 2026 RARE AUST ORIG DS XBOX SERIES X PROMO GAMES POSTER'],
    ['Tekken 4','Playstation 2','Tekken 4 PS2 Promotional Poster'],
    ['Spyro the Dragon','Playstation','Spyro the Dragon PS1 Promo Games Poster']
  ]) {
    const p={'product-name':name,'console-name':platform};
    assert.match(invoke('floorSaleListingMismatch',{title},p),/poster/i);
    for (const extras of ['CIB with promo poster','w/Promo Poster','with original promo poster'])
      assert.equal(invoke('floorSaleListingMismatch',{title:name+' '+platform+' '+extras},p),null);
  }
});

test('A complete game can list included cover art without admitting bare packaging or prints', () => {
  for (const [name,platform,tag] of [
    ['Resident Evil 2','Playstation','PS1'],['Spyro the Dragon','Playstation','PS1'],
    ['Tekken 4','Playstation 2','PS2'],['Ratchet & Clank Going Commando','Playstation 2','PS2']
  ]) {
    const product={'product-name':name,'console-name':platform};
    const games=['Complete + Cover Artwork','CIB + Original Cover Art','Game Disc + Case + Cover Art + Manual',
      'CIB + Cover Art + Original Manual','CIB with Poster'];
    const excluded=['Original Box Art','Box Art & Manual','Case + Box Art','Case + Cover Art + Manual',
      'Complete Case + Cover Art + Manual','CIB + Box Art Print','CIB + Cover Art Poster',
      'CIB + Custom Cover Art','CIB + Cover Art + Another Game','CIB + Cover Art Only','CIB + Cover Art + Bonus Disc'];
    for (const suffix of [...games,...excluded]) {
      const title=name+' '+tag+' '+suffix, sale={title,price:2000};
      const cur={product,condition:'cib',sales:{cib:[sale]}};
      const reject=excluded.includes(suffix);
      assert.equal(invoke('floorQuickSales',{...cur,quickSales:cur})[0].odd,reject,title);
      for (const reviewed of [false,true])
        assert.equal(!!invoke('floorSaleListingMismatch',sale,product,title,reviewed),reject,title);
    }
  }
});
test('Boxed game downloads stay separate from physical copies with expired or bonus content', () => {
  for (const [name,platform,tag] of [
    ['Horizon Forbidden West','Playstation 5','PS5'],['God of War Ragnarok','Playstation 4','PS4'],
    ['Super Mario Odyssey','Nintendo Switch','Switch'],['Halo Infinite','Xbox Series X','Xbox Series X']
  ]) {
    const product={'product-name':name,'console-name':platform};
    const allowed=['CIB + DLC Code Used','CIB + Bonus DLC Code Expired','CIB + DLC Code Redeemed',
      'CIB No Digital Copy','CIB Includes Digital Copy','CIB Digital Copy Not Included',
      'CIB Digital Copy of the Manual','CIB Bonus Download Card','CIB With Download Card for DLC','CIB Download Code Used'];
    const denied=['CIB Digital Game Code','Digital Game Download','CIB Full Game Download Code','Full Game Voucher',
      'CIB Full Game Code + DLC Code Used','Digital Copy','Download Card','Factory Sealed Game Download Card',
      'Factory Sealed Digital Game Code','CIB + Controller + DLC Code Used','CIB + Other Game + DLC Code Used'];
    for (const suffix of [...allowed,...denied]) {
      const title=name+' '+tag+' '+suffix,sale={title,price:2800};
      const condition=suffix.startsWith('Factory')?'new':'cib';
      const cur={product,condition,sales:{[condition]:[sale]}};
      assert.equal(invoke('floorQuickSales',{...cur,quickSales:cur})[0].odd,denied.includes(suffix),title);
      for (const reviewed of [false,true])
        assert.equal(!!invoke('floorSaleListingMismatch',sale,product,title,reviewed),denied.includes(suffix),title);
    }
  }
});
test('Bare cover art, inserts and download vouchers cannot become game prices', () => {
  for (const [name,platform,tag] of [
    ['Fire Emblem Path of Radiance','Gamecube','Gamecube'],['Horizon Zero Dawn [Complete Edition]','Playstation 4','PS4'],
    ['Donkey Kong Bananza','Nintendo Switch 2','Switch 2'],['Pikmin 1 + 2','Nintendo Switch','Nintendo Switch']
  ]) {
    const p={'product-name':name,'console-name':platform};
    const base=name+' '+tag+' ';
    for (const suffix of ['Case & Artwork Only','Cover Art','Manual & Inserts Only','Only Box',
      'Download Code Only','DLC Code Only','Memory Card Only','Registration Card Only','Code In A Box','Digital Download','Digital Copy Only']) {
      const title=base+suffix, sale={title,price:3400,cibUsedEvidence:true};
      assert.ok(invoke('floorSaleListingMismatch',sale,p,title,true),title);
      assert.ok(invoke('floorListingMismatch',title,p),title);
      const cur={product:p,condition:'cib',sales:{cib:[sale]}};
      assert.ok(invoke('floorQuickSales',{...cur,quickSales:cur})[0].odd,title);
    }
    for (const suffix of ['CIB with Cover Art','CIB','CIB Download Code Used'])
      assert.equal(invoke('floorListingMismatch',base+suffix,p),null,base+suffix);
  }
});
test('Publisher credits and extended platform labels do not obscure valid game titles', () => {
  for (const [name,platform,title] of [
    ['EarthBound','Super Nintendo','EarthBound (Super Nintendo Entertainment System, 1995) SNES CIB GOOD'],
    ['Star Fox','Super Nintendo','Star Fox Super Nintendo Entertainment System CIB'],
    ['Contra','NES','Contra Nintendo Entertainment System Complete'],
    ['Panzer Dragoon Saga','Sega Saturn','RARE Panzer Dragoon Saga (Saturn) CIB - Authentic Good Condition'],
    ['Dragon Force','Sega Saturn','Working Designs Dragon Force Sega Saturn Complete Disc Case Manual NTSC-U/C'],
    ['Daxter','PSP','Daxter Sony PSP Portable Complete CIB W/ Manual Black Label']
  ]) {
    const p={'product-name':name,'console-name':platform};
    assert.equal(invoke('floorListingMismatch',title,p),null,title);
    assert.ok(invoke('floorListingMismatch',title+' Japan Import',p,'',true),title);
  }
  const nes={'product-name':'Contra','console-name':'NES'};
  assert.ok(invoke('floorListingMismatch','Contra Super Nintendo Entertainment System CIB',nes,'',true));
  const saturn={'product-name':'Dragon Force','console-name':'Sega Saturn'};
  assert.ok(invoke('floorListingMismatch','Working Designs Dragon Force II Sega Saturn',saturn));
});
test('Packaging inventory, loose shorthand and separate sequel pairs are not complete games', () => {
  for (const [name,platform,bad,pass] of [
    ['EarthBound','Super Nintendo','Earthbound Box - Super Nintendo SNES AUTHENTIC RARE','EarthBound Super Nintendo CIB Box and Manual'],
    ['Dragon Force','Sega Saturn','Dragon Force BOX MANUAL 1996 Authentic Sega Saturn','Dragon Force Sega Saturn with Box Manual Game Disc Tested'],
    ['Star Fox','Super Nintendo','Star Fox Super Nintendo SNES 1996 Instruction Manual Booklet Only','Star Fox SNES CIB Booklet only has minor wear'],
    ['Daxter','PSP','Daxter PSP instruction booklet only','Daxter PSP Complete in Box with Manual'],
    ['Final Fantasy','PSP','Final Fantasy PSP Game 1 And II','Final Fantasy PSP Game Complete'],
    ['Sonic the Hedgehog','Sega Genesis','Sonic the Hedgehog Sega Genesis Games 1 & 2','Sonic the Hedgehog Sega Genesis Complete']
  ]) {
    const p={'product-name':name,'console-name':platform};
    assert.ok(invoke('floorListingMismatch',bad,p,'',true),bad);
    assert.equal(invoke('floorListingMismatch',pass,p),null,pass);
  }
  for(const [name,platform,title] of [
    ['Metroid Prime Trilogy','Wii','Metroid Prime Trilogy Nintendo Wii JUST DISC'],
    ['Daxter','PSP','Daxter Sony PSP only the UMD tested'],
    ['Star Fox','Super Nintendo','Star Fox SNES Just the cartridge']
  ]) {
    const p={'product-name':name,'console-name':platform};
    assert.equal(invoke('floorLooseConditionMismatch',title,'loose',p),null,title);
    assert.equal(invoke('floorOdd',{title},'cib',null,p),true,title);
    assert.equal(invoke('floorOdd',{title,cibUsedEvidence:true},'cib',null,p),false,title);
    assert.equal(invoke('floorOdd',{title:name+' complete only the disc has light wear'},'cib',null,p),false);
  }
  const collection={'product-name':'Pikmin 1 + 2','console-name':'Nintendo Switch'};
  assert.equal(invoke('floorNumberedGameBundle','Pikmin 1 + 2 Switch Games 1 and 2',collection),false);
});
test('Loose labels and physical card-only evidence respect platform and used policy', () => {
  for (const [name,platform,title] of [
    ['Donkey Kong Bananza','Nintendo Switch 2','Donkey Kong Bananza Nintendo Switch 2 card only TESTED'],
    ['Pikmin 1 + 2','Nintendo Switch','Pikmin 1 + 2 Nintendo Switch Game Card Only'],
    ['Pokemon Legends: Z-A','Nintendo Switch 2','Pokemon Legends ZA Nintendo Switch 2 Loose'],
    ['Mario Party 7','Gamecube','Mario Party 7 Gamecube Loose Tested and Working'],
    ['Bloodborne','Playstation 4','Loose Bloodborne Sony PlayStation 4 PS4 TESTED'],
    ['Rhythm Heaven Fever','Wii','Rhythm Heaven Fever Wii Disc Only ESRB E']
  ]) {
    const p={'product-name':name,'console-name':platform};
    assert.equal(invoke('floorListingMismatch',title,p),null,title);
    assert.equal(invoke('floorLooseConditionMismatch',title,'loose',p),null,title);
    assert.equal(invoke('floorOdd',{title},'cib',null,p),true,title);
    assert.equal(invoke('floorOdd',{title,cibUsedEvidence:true},'cib',null,p),false,title);
    assert.equal(invoke('floorOdd',{title},'loose',null,p),false,title);
    assert.ok(invoke('floorLooseConditionMismatch',title+' with manual','loose',p));
  }
  assert.ok(invoke('floorListingMismatch','Bloodborne PS4 Card Only',{'product-name':'Bloodborne','console-name':'Playstation 4'}));
  assert.ok(invoke('floorListingMismatch','Pokemon Legends ZA Nintendo Switch 2 Loose',
    {'product-name':'Pokemon Legends: Z-A','console-name':'Nintendo Switch'}));
});
test('PS4 abbreviated Hits releases remain separate from originals', () => {
  for (const name of ['Horizon Zero Dawn [Complete Edition]','Bloodborne']) {
    const p={'product-name':name,'console-name':'Playstation 4'};
    for (const suffix of ['PS Hits PS4','PS4 Hits','Playstation 4 Hits']) {
      const title=name+' '+suffix;
      assert.ok(invoke('floorListingMismatch',title,p,'',true),title);
    }
    assert.equal(invoke('floorListingMismatch',name+' PS4',p),null);
  }
  assert.ok(invoke('floorListingMismatch','Horizon Zero Dawn Complete Edition Hits - Sony PlayStation 4',
    {'product-name':'Horizon Zero Dawn [Complete Edition]','console-name':'Playstation 4'},'',true));
  assert.equal(invoke('floorListingMismatch','Bloodborne PS4 Hits CIB',
    {'product-name':'Bloodborne [PlayStation Hits]','console-name':'Playstation 4'}),null);
});
test('Explicitly omitted games and generic cartridge shipping cases stay separate from retail packaging', () => {
  for (const [name,platform,tag] of [
    ['Pokemon Ruby','Gameboy Advance','GBA'],['Mario Kart DS','Nintendo DS','Nintendo DS'],
    ['Super Mario 64','Nintendo 64','N64'],['Super Mario Odyssey','Nintendo Switch','Switch'],
    ['Kirby Air Ride','Gamecube','GameCube']
  ]) {
    const product={'product-name':name,'console-name':platform};
    const base=name+' '+tag+' ';
    const quick=(title,condition)=>{
      const cur={product,condition,sales:{[condition]:[{title,price:2300}]}};
      return invoke('floorQuickSales',{...cur,quickSales:cur})[0];
    };
    for (const suffix of ['Complete Minus Game','CIB minus game & manual',
      tag==='GameCube'?'CIB minus the game disc':'CIB minus the cartridge']) {
      const title=base+suffix;
      assert.equal(invoke('floorSaleListingMismatch',{title},product,title,true),'Missing game media',title);
      assert.equal(quick(title,'cib').exclusion,'Missing game media',title);
    }
    for (const suffix of ['Complete minus game manual','CIB minus game case','Complete minus disc sleeve'])
      assert.equal(invoke('floorOmittedGame',base+suffix,product),false,suffix);
    if(tag==='GameCube') continue;
    for (const suffix of ['Game Only w/ Generic Case','Cartridge Only, Generic Case','Cart Only in Generic Case']) {
      const title=base+suffix;
      assert.equal(quick(title,'loose').odd,false,title);
      assert.ok(quick(title,'cib').odd,title);
    }
    for (const extra of ['Generic Case & Manual','Generic Case + Cover Art','Original Case','Replacement Case'])
      assert.ok(quick(base+'Game Only w/ '+extra,'loose').odd,extra);
  }
});
test('All discs is a media description, but not all discs means a partial game', () => {
  for (const [name,platform,tag,count] of [
    ['Lost Odyssey','Xbox 360','Xbox 360',4],['Panzer Dragoon Saga','Sega Saturn','Sega Saturn',4],
    ['Final Fantasy VII','Playstation','PS1',3],['Metal Gear Solid','Playstation','PS1',2]
  ]) {
    const product={'product-name':name,'console-name':platform};
    const base=name+' '+tag+' ';
    for (const [suffix,condition,other] of [
      ['All Discs Included CIB','cib','loose'],['All Discs 1-'+count+' Disc Only','loose','cib'],
      ['All Discs Only','loose','cib']
    ]) {
      const title=base+suffix;
      assert.equal(invoke('floorSaleListingMismatch',{title},product),null,title);
      assert.equal(invoke('floorOdd',{title},condition,null,product),false,title);
      assert.ok(invoke('floorOdd',{title},other,null,product),title);
    }
    for (const suffix of ['Not all discs included','Not all '+count+' discs included','All game disks are not present']) {
      const title=base+suffix;
      for (const reviewed of [false,true])
        assert.equal(invoke('floorSaleListingMismatch',{title},product,title,reviewed),'Incomplete game disc set',title);
    }
    for (const suffix of ['All Discs missing sleeves','Not all discs tested','All Discs missing manual'])
      assert.equal(invoke('floorPartialDiscSet',base+suffix,product),false,suffix);
    for (const suffix of ['All Discs + Another Game','All Discs Japan Import'])
      assert.ok(invoke('floorSaleListingMismatch',{title:base+suffix},product),suffix);
  }
});
test('Numbered replacement discs never price a complete set, even on a positive title review', () => {
  for (const [name,platform,tag] of [
    ['Lost Odyssey','Xbox 360','Xbox 360'],['Final Fantasy VII','Playstation','PS1'],
    ['Blue Dragon','Xbox 360','Xbox 360'],['Metal Gear Solid','Playstation','PS1']
  ]) {
    const product={'product-name':name,'console-name':platform};
    const base=name+' '+tag+' ';
    for (const suffix of ['Disc 1 Only','Disc #2 only','Missing Disc 3','2 of 4 discs','Disc 1 Replacement',
      'Replacement Disc 1','No Disc 2','CIB Disc 4 missing','only disc 1','disc 2 not included','Only Disk Two','Game Disc 1 of 4 Only',
      'Disc 1 & 2 missing','Disc 1 and Disc 2 missing','Disks 2, 3 are not included','Discs 1 and 2 of 3','Discs 1, 2 & 3 of 4 only']) {
      const title=base+suffix, sale={title,price:1900};
      assert.equal(invoke('floorSaleListingMismatch',sale,product,title,true),'Incomplete game disc set',title);
      assert.equal(invoke('floorListingMismatch',title,product),'Incomplete game disc set',title);
      const cur={product,condition:'loose',sales:{loose:[sale]}};
      assert.ok(invoke('floorQuickSales',{...cur,quickSales:cur})[0].odd,title);
    }
    for (const suffix of ['Disc 1 & 2 only','Discs 1-4 only','Disc 1 and Disc 2 only','2 Disc Set','All 4 Discs',
      '4 of 4 discs','disc only','No Disc Scratches','missing manual 4 discs','missing disc 2 sleeve',
      'Disc 2 has scratches','Disc 1 only has light scratches','Disc 1 missing manual',
      'Discs 1, 2 & 3 of 3','Disc 1 & 2 missing sleeves','Discs 1 and 2 of 3 have scratches','Discs 1/2/3 complete',
      'Discs 1 & 2 missing box','Discs 1 and 2 of 4 only have scratches','Discs 1 & 2 missing original paper sleeves']) {
      assert.equal(invoke('floorPartialDiscSet',base+suffix,product),false,suffix);
    }
    assert.equal(invoke('floorListingMismatch',base+'Complete CIB',product),null);
    assert.equal(invoke('floorPartialDiscSet',base+'Disc 1 Only',{...product,'product-name':name+' Disc 1'}),false);
  }
});
test('Explicit multi-disc contents are comparable but individual replacements are not', () => {
  for (const [name,platform,tag] of [
    ['Blue Dragon','Xbox 360','Xbox 360'],['Legend of Dragoon','Playstation','PS1'],
    ['Mass Effect 2','Xbox 360','Xbox 360'],['Cyberpunk 2077','Xbox One','Xbox One']
  ]) {
    const product={'product-name':name,'console-name':platform};
    for(const suffix of ['Disc 2 Disk only','Disc 2 of 3','Disc 3/3 Only','Missing Discs 2 and 3','Discs 1 & 2 of 3 only']){
      const title=name+' '+tag+' '+suffix;
      assert.equal(invoke('floorSaleListingMismatch',{title},product,title,true),'Incomplete game disc set',title);
    }
    for (const suffix of ['Complete w/ all 3 Discs & Manual','CIB W/ Manual & All (3) Discs','With discs 1-3 CIB','Includes , Both Discs']){
      const title=name+' '+tag+' '+suffix;
      assert.equal(invoke('floorSaleListingMismatch',{title},product),null,title);
    }
    for(const suffix of ['Discs 1, 2 & 3 only','Disc 1 2 3 Only','All 3 Discs, no case, no manual']){
      const title=name+' '+tag+' '+suffix;
      const sale={title,price:1599};
      for(const condition of ['new','loose','cib']){
        const cur={product,condition,sales:{[condition]:[sale]}};
        assert.equal(invoke('floorSales',cur)[0].odd,condition!=='loose',title+' '+condition);
        assert.equal(invoke('floorQuickSales',{...cur,quickSales:cur})[0].odd,condition!=='loose',title+' '+condition);
      }
    }
    for(const note of ['Disc 2 of 3 has light scratches','Disc 1 & Disc 2 Disk Only','Disc 1 only has light scratches']){
      assert.equal(invoke('floorPartialDiscSet',name+' '+tag+' '+note,product),false,note);
    }
    assert.equal(invoke('floorOdd',{title:name+' CIB No Case Cracks'},'cib',null,product),false);
    assert.equal(invoke('floorOdd',{title:name+' No Case',cibUsedEvidence:true},'cib',null,product),false,'Preserve direct higher-used rule');
  }
});
test('Repeated platform fields cannot hide a second game or a conflicting sequel after a seller prefix', () => {
  for(const [name,system,title] of [
    ['Ape Escape','Playstation','Ape Escape (SONY PlayStation 1, 1999) Donkey Kong Country PS1 COMPLETE NEW MINT'],
    ['Klonoa Door to Phantomile','Playstation','Klonoa: Door to Phantomile (Sony PlayStation 1, 1997) Metal Gear Solid PS1 CIB'],
    ['Voodoo Vince','Xbox','Voodoo Vince (Microsoft Xbox) Donkey Kong Country Xbox Complete'],
    ['Jumping Flash','Playstation','Robbit mon Dieu / Jumping Flash 3 (Sony Playstation 1) PS1 complete, US seller'],
    ['Mega Man','NES','Acme Mega Man II NES CIB']
  ]) {
    const product={'product-name':name,'console-name':system,'cib-price':5200};
    const c={product,condition:'cib',sales:{cib:[{title,price:5500}]}};
    assert.ok(invoke('floorSales',c,true)[0].odd,title);
    assert.ok(invoke('floorQuickSales',{...c,quickSales:c},true)[0].odd,title);
    assert.ok(invoke('floorSaleListingMismatch',{title},product,title,true),title);
    assert.ok(invoke('floorAmazonCandidateMismatch',{title,platforms:[system]},product,'cib',true),title);
  }
  for(const [name,system,title] of [
    ['Klonoa Door to Phantomile','Playstation','Klonoa: Door to Phantomile (Sony PlayStation 1, 1997) Authentic Complete CIB PS1'],
    ['Jumping Flash','Playstation','Jumping Flash (Sony PlayStation 1, 1995) - Complete w/ Registration Card PS1 CIB'],
    ['Voodoo Vince','Xbox','Voodoo Vince (Microsoft Xbox) Complete w/Manual - Tested ,- Xbox Exclusive']
  ]) assert.equal(invoke('floorListingMismatch',title,{'product-name':name,'console-name':system}),null,title);
});
test('Reprint shorthand before a parenthesized system stays with its actual edition', () => {
  for(const [name,system,title] of [
    ['Ratchet & Clank Future: Tools of Destruction','Playstation 3','Ratchet and Clank Future: Tools of Destruction GH (Sony PlayStation 3, 2010) PS3'],
    ['Kingdom Hearts','Playstation 2','Kingdom Hearts GH (Sony PlayStation 2) CIB']
  ]) {
    const product={'product-name':name,'console-name':system};
    assert.match(invoke('floorListingMismatch',title,product,'',true),/reprint/,title);
    assert.equal(invoke('floorListingMismatch',title,{...product,'product-name':name+' [Greatest Hits]'}),null,title);
  }
});
test('PS reprint shorthand and bare packaging cannot be restored by a positive review', () => {
  for(const [name,tag] of [['Legend of Dragoon','PS1'],['Metal Gear Solid','PS1'],['Kingdom Hearts','PS2']]){
    const product={'product-name':name,'console-name':tag==='PS2'?'Playstation 2':'Playstation'};
    for(const title of [name+' '+tag+' GH CIB COMPLETE',name+' GH / '+tag+' Tested']){
      assert.match(invoke('floorListingMismatch',title,product,'',true),/reprint/);
      assert.equal(invoke('floorListingMismatch',title,{...product,'product-name':name+' [Greatest Hits]'}),null,title);
    }
    assert.equal(invoke('floorListingMismatch',name+' '+tag+' CIB',product),null);
  }
  assert.equal(invoke('floorListingMetadataTitle','Guitar Hero GH PS2',{'product-name':'Guitar Hero','console-name':'Playstation 2'}),'Guitar Hero GH PS2');
  for(const [name,system] of [['Zelda Oracle of Seasons','GameBoy Color'],['Halo The Master Chief Collection','Xbox One'],['Soul Sacrifice','Playstation Vita']]){
    const p={'product-name':name,'console-name':system};
    for(const suffix of ['Box and Documentation ONLY','Box & Holder ONLY','BOX W/ Cardboard Tray ONLY','Cover Art Sleeve OEM']){
      const title=name+' '+system+' '+suffix;
      assert.ok(invoke('floorListingMismatch',title,p,'',true),title);
      assert.match(invoke('floorAmazonMismatch',{product:p,condition:'cib',amazon:{found:true,title,platforms:[system]}}),/Packaging|Cover art/,title);
    }
    for(const suffix of ['CIB With Cover Art Sleeve','Complete With Box & Holder','CIB Box and Documentation Only Minor Wear']){
      assert.equal(invoke('floorListingMismatch',name+' '+system+' '+suffix,p),null,suffix);
    }
  }
});
test('Foil packaging stays separate in either direction, even after a positive title check', () => {
  for (const game of ['Zelda Oracle of Ages','Zelda Oracle of Seasons','Example Adventure']) {
    const regular={'product-name':game,'console-name':'GameBoy Color'};
    const foil={...regular,'product-name':game+' [1st Print Foil Box]'};
    for (const [target,other,suffixes] of [
      [foil,regular,['1st Print Foil Box','First Printing Foil','Foil Box']],
      [regular,foil,['','Non-foil Box','Foil Card']]
    ]) for (const suffix of suffixes) {
      const title=game+' GBC CIB '+suffix;
      assert.equal(invoke('floorSaleListingMismatch',{title},target),null,title);
      for (const reviewed of [false,true])
        assert.match(invoke('floorSaleListingMismatch',{title},other,title,reviewed),/foil packaging/i,title);
      assert.equal(invoke('floorQuickSales',{product:other,condition:'cib',quickSales:{sales:{cib:[{title,price:5000}]}}},true)[0].odd,true);
    }
  }
});
test('Replacement batteries stay distinct from service listings and aftermarket games', () => {
  for (const [name,platform,tag] of [
    ['Shining Force','Sega Genesis','Sega Genesis'],['Sonic Chaos','Sega Game Gear','Game Gear'],
    ['Pokemon Crystal','Gameboy Color','GBC'],['Metroid Fusion','Gameboy Advance','GBA']
  ]) {
    const product={'product-name':name,'console-name':platform};
    const allowed=['Authentic Cart Only With Replacement Battery','Cartridge Only w/ Replacement Battery',
      'Cart Only Non OEM Battery','Cart Only Not an Aftermarket Copy','Cart Only Aftermarket Cartridge Shell'];
    const excluded=['Replacement Battery','Battery Replacement Service','Cart Only Needs Replacement Battery',
      'Does Not Save Cart Only With Replacement Battery','Cart Only Aftermarket Copy',
      'Cart Only Non-OEM Game','Cart Only Aftermarket Cartridge'];
    for (const suffix of [...allowed,...excluded]) {
      const title=name+' '+tag+' '+suffix, sale={title,price:3500};
      const cur={product,condition:'loose',sales:{loose:[sale]}};
      const reject=excluded.includes(suffix);
      assert.equal(!!invoke('floorQuickSales',{...cur,quickSales:cur})[0].odd,reject,title);
      for (const reviewed of [false,true])
        assert.equal(!!invoke('floorSaleListingMismatch',sale,product,title,reviewed),reject,title);
    }
    assert.ok(invoke('floorCopyConcern','This is an aftermarket cartridge.',product,true));
    for (const line of ['This is an aftermarket cartridge label.','This is not an aftermarket copy.',
      'The game has a non-OEM battery.','Return it if it is an aftermarket copy.'])
      assert.equal(invoke('floorCopyConcern',line,product,true),null,line);
  }
});
test('Save defects are separate from replaced batteries and a new battery is not a sealed game', () => {
  for(const [name,system] of [['Pokemon Crystal','GameBoy Color'],['Super Mario Land 2','GameBoy'],['Metroid Fusion','GameBoy Advance']]){
    const p={'product-name':name,'console-name':system};
    for(const suffix of ['Dry Battery','Dead Save Battery','Battery Has Run Dry','Needs Rep Battery','Needs a Replacement Battery','Battery needs to be replaced','Does Not Save',"Won't Hold a Save"]){
      assert.match(invoke('floorListingMismatch',name+' '+system+' CIB '+suffix,p,'',true),/save condition/i);
    }
    for(const suffix of ['New Battery','Replaced dead battery','Dry Battery Replaced','No Battery Issues','Battery Works','Does not need a new battery']){
      assert.equal(invoke('floorGameFaultMismatch',name+' '+system+' '+suffix,p),null,suffix);
    }
    assert.equal(invoke('floorOdd',{title:name+' New Save Battery'},'new',null,p),true);
    assert.equal(invoke('floorOdd',{title:name+' New Save Battery'},'cib',null,p),false);
    assert.equal(invoke('floorListingMismatch','Nice! '+name+' '+system+' CIB Complete',p),null);
  }
});
test('Condition, publisher and genre metadata do not override adjacent editions or sequels', () => {
  for (const [name,platform,title] of [
    ['Contra','NES','Contra Nintendo NES Cleaned, Tested & Authentic'],
    ['Duck Tales','NES','Disneys DuckTales (Nintendo NES, 1989, Capcom) CIB Complete - Tested'],
    ['Duck Tales','NES',"Disney's DuckTales Nintendo NES Capcom Cartridge Only Tested Working"],
    ["Demon's Souls",'Playstation 3','Demons Souls Sony PlayStation 3 PS3 Atlus Action RPG CIB Complete'],
    ['Red Dead Redemption','Xbox 360','Rockstar Games Red Dead Redemption Xbox 360 2010 Complete CIB w/ Manual NTSC-U/C'],
    ['Marvel vs Capcom','Playstation','Marvel vs Capcom PS1 CIB']
  ]) {
    const product={'product-name':name,'console-name':platform};
    assert.equal(invoke('floorListingMismatch',title,product),null,title);
  }
  const standard={'product-name':'Uncharted 2: Among Thieves','console-name':'Playstation 3'};
  for (const edition of ['GOY','Game of Year','GOTY']) {
    const title='Uncharted 2: Among Thieves '+edition+' PS3 Complete CIB';
    assert.ok(invoke('floorSaleListingMismatch',{title},standard,title,true),edition);
  }
  assert.ok(invoke('floorListingMismatch','Disneys DuckTales 2 Nintendo NES Cleaned Tested',
    {'product-name':'Duck Tales','console-name':'NES'}));
});
test('New buckets reject tested games and reseals but retain unopened copies across platforms', () => {
  for (const [name,platform,tag] of [
    ['Astro Bot','Playstation 5','PS5'],['Forza Horizon 3','Xbox One','Xbox One'],
    ['Metroid Dread','Nintendo Switch','Nintendo Switch'],['Starfield','Xbox Series X','Xbox Series X']
  ]) {
    const product={'product-name':name,'console-name':platform};
    const base=name+' '+tag+' ';
    const rows=(suffix,condition)=>invoke('floorSales',{product,condition,sales:{[condition]:[{title:base+suffix,price:2500}]}})[0];
    for (const suffix of ['Tested Working','CIB TESTED','Played & Tested','Resurfaced','Not New','Like New',
      'New (Other)','Re-sealed','Brand New Sealed Reseal','Rewrapped','Seal Broken','Not Factory Sealed',
      'No Shrink Wrap','Sealed Graded PSA 9.4','Open Box','Used','New Unsealed']) {
      const sale={title:base+suffix};
      assert.equal(invoke('floorOdd',sale,'new',null,product),true,sale.title);
      assert.equal(rows(suffix,'new').odd,true,sale.title);
    }
    for (const suffix of ['Factory Sealed','BNIB','NIB','Unopened','Never Opened','Shrink Wrapped','Brand New Sealed']) {
      assert.equal(rows(suffix,'new').odd,false,base+suffix);
      assert.equal(rows(suffix,'cib').odd,true,base+suffix);
    }
    for(const suffix of ['Not Sealed','CIB Not Factory Sealed','New (Other)','Complete Tested'])
      assert.equal(rows(suffix,'cib').odd,false,base+suffix);
    assert.equal(invoke('floorOdd',{title:base+'Factory Sealed Never Played'},'new',null,product),false);
  }
});
test('A numbered pair needs both games even after an affirmative identity review', () => {
  for (const [name,system,stem,tag] of [
    ['Pikmin 1 + 2','Nintendo Switch','Pikmin','Nintendo Switch'],
    ["Tony Hawk's Pro Skater 1 and 2",'Playstation 4',"Tony Hawk's Pro Skater",'PS4'],
    ['Grandia 1 + 2','Nintendo Switch','Grandia','Nintendo Switch'],
  ]) {
    const p={'product-name':name,'console-name':system,'cib-price':4600};
    for (const connector of ['1+2','1 & 2','1 and 2','I & II','One and Two']) {
      const title=stem+' '+connector+' '+tag+' CIB';
      assert.equal(invoke('floorSaleListingMismatch',{title},p),null,title);
      assert.equal(invoke('floorAmazonCandidateMismatch',{title,platforms:[system]},p,'cib',true),null,title);
    }
    for (const suffix of ['','1','2','4','1 2 3','1 + 3','1 + 2 and '+stem+' 4']) {
      const title=stem+' '+suffix+' '+tag+' CIB';
      const c={product:p,condition:'cib',sales:{cib:[{title,price:5500}]}};
      assert.ok(invoke('floorSales',c,true)[0].odd,title);
      assert.ok(invoke('floorQuickSales',{...c,quickSales:c},true)[0].odd,title);
      assert.ok(invoke('floorSaleListingMismatch',{title},p,title,true),title);
      assert.ok(invoke('floorAmazonCandidateMismatch',{title,platforms:[system]},p,'cib',true),title);
    }
  }
});
test('First-game shorthand needs a matching system and cannot admit a sequel or trilogy', () => {
  for (const [name,system,tag] of [['Mega Man','NES','Nintendo NES'],['Sonic the Hedgehog','Sega Genesis','Sega Genesis'],
    ['Devil May Cry','Playstation 2','PS2'],['Donkey Kong Country','Super Nintendo','SNES'],['Bayonetta','Nintendo Switch','Nintendo Switch']]) {
    const product={'product-name':name,'console-name':system,'cib-price':2500};
    const title=name+' 1 '+tag+' Complete CIB';
    const c={product,condition:'cib',sales:{cib:[{title,price:2800}]}};
    assert.equal(invoke('floorSales',c)[0].odd,false,title);
    assert.equal(invoke('floorQuickSales',{...c,quickSales:c})[0].odd,false,title);
    assert.equal(invoke('floorAmazonCandidateMismatch',{title,platforms:[system]},product,'cib',true),null,title);
    assert.ok(invoke('floorListingMismatch',name+' 1 CIB',product));
    for(const label of ['2','II','3','1 2 3 Trilogy','1-6','1 & 2','1 Japanese import','1 Greatest Hits']) {
      const bad=name+' '+label+' '+tag+' CIB';
      assert.ok(invoke('floorSaleListingMismatch',{title:bad},product,bad,true),bad);
    }
    const sequel={...product,'product-name':name+' 2'};
    assert.ok(invoke('floorSaleListingMismatch',{title},sequel,title,true));
    assert.ok(invoke('floorSaleListingMismatch',{title},sequel,name+' 3 '+tag,true));
    assert.equal(invoke('floorSaleListingMismatch',{title},sequel,name+' II '+tag,true),null);
  }
});
test('A New label in the middle of a title stays out of used even when the original reports sold', () => {
  for(const [name,platform,title] of [
    ['Pikmin 1 + 2','Nintendo Switch','PIKMIN 1+2 Nintendo Switch NEW Strategy Puzzle Remastered 2023 GameCube RARE CIB'],
    ['Folklore','Playstation 3','Folklore Sony PlayStation 3 New PS3'],
    ['Wii Fit U with Fit Meter','Wii U','Wii Fit U With Fit Meter (Nintendo Wii U, 2013) NEW Complete in Box']
  ]) {
    const p={'product-name':name,'console-name':platform};
    const sale={title,price:6718,cibUsedEvidence:true,url:'https://www.ebay.com/itm/123456789012'};
    assert.ok(invoke('floorOdd',sale,'cib',null,p));
    assert.ok(invoke('floorOdd',sale,'loose',null,p));
    assert.equal(invoke('floorOdd',sale,'new',null,p),false);
    const orig={id:'123456789012',title,state:'sold',price:sale.price,conditionText:'Pre-Owned'};
    assert.equal(invoke('floorEbayResult',{...sale,title:name+' '+platform},p,orig,'cib').state,'mismatch');
  }
  const p={'product-name':'Crazy Taxi','console-name':'Sega Dreamcast'};
  for(const suffix of ['Like New','New (Other) Pristine','New Jewel Case','New in Open Box','New Save Batt','New Case'])
    assert.equal(invoke('floorOdd',{title:'Crazy Taxi Sega Dreamcast CIB '+suffix},'cib',null,p),false,suffix);
});
test('Repeated sequel numbers cannot be restored for the original even on positive review', () => {
  for (const [name,platform,tag,number,roman] of [['Shinobi','Sega Game Gear','SEGA GAME GEAR',2,'II'],
      ['Metal Gear Solid','Playstation 2','PS2',3,'III'],['Twisted Metal','Playstation','PS1',4,'IV']]) {
    const product={'product-name':name,'console-name':platform};
    for (const pair of [roman+' '+number,number+' '+roman]) {
      const title=tag+' '+name+' '+pair+' Complete CIB';
      assert.equal(invoke('floorSaleListingMismatch',{title},product,title,true),'Different numbered sequel',title);
      assert.equal(invoke('floorSaleListingMismatch',{title},{...product,'product-name':name+' '+number},title,true),null,title);
    }
    assert.equal(invoke('floorListingMismatch',name+' '+tag+' Complete CIB',product),null);
  }
  const sub='Super Mario Land 2: 6 Golden Coins Nintendo Game Boy Complete';
  assert.equal(invoke('floorSaleListingMismatch',{title:sub},{'product-name':'Super Mario Land 2','console-name':'GameBoy'},sub,true),null);
});
test('NES cartridge revisions are checked before title recovery across all sources', () => {
  for (const name of ['Kid Icarus','Legend of Zelda','Metroid','Super Mario Bros']) {
    const base={'product-name':name,'console-name':'NES','cib-price':13000};
    const five={...base,'product-name':name+' [5 Screw]'};
    const three={...base,'product-name':name+' [3 Screw]'};
    const sold=(text,price=12000)=>({title:name+' '+text,price,url:'https://www.ebay.com/itm/123456789012'});
    const scan=(product,sale)=>({product,condition:'cib',sales:{cib:[sale]}});
    const rejection=(product,sale)=>{
      const c=scan(product,sale);
      assert.ok(invoke('floorSaleListingMismatch',sale,product,sale.title,true),sale.title);
      assert.ok(invoke('floorSales',c)[0].odd,sale.title);
      assert.ok(invoke('floorQuickSales',{...c,quickSales:c})[0].odd,sale.title);
      assert.ok(invoke('floorAmazonCandidateMismatch',{title:sale.title,platforms:['NES']},product,'cib',true),sale.title);
      assert.equal(invoke('floorEbayResult',sale,product,{...sale,id:'123456789012',state:'sold'},'cib').state,'mismatch');
    };
    for(const text of ['Nintendo NES 5-Screw CIB Tested','Five Screw NES CIB','NES 5 Screw Complete']) {
      const s=sold(text);
      rejection(base,s);rejection(three,s);
      const c=scan(five,s);
      assert.equal(invoke('floorSales',c)[0].odd,false,s.title);
      assert.equal(invoke('floorQuickSales',{...c,quickSales:c})[0].odd,false,s.title);
      assert.equal(invoke('floorAmazonCandidateMismatch',{title:s.title,platforms:['NES']},five,'cib',true),null);
    }
    const old=sold('3-Screw NES Complete CIB');
    for (const product of [base,three]) assert.equal(invoke('floorSales',scan(product,old))[0].odd,false);
    rejection(five,old);
    for(const text of ['NES CIB','NES Not a 5 Screw CIB','NES 3/5 Screw','NES 5 Screw + 3 Screw Complete','NES 5 Screw PAL','NES 5 Screw + Contra Complete'])
      rejection(five,sold(text));
    assert.ok(invoke('floorSaleListingMismatch',{...sold('NES CIB'),sourcePcName:five['product-name']},base));
    assert.ok(invoke('floorSales',scan(five,sold('NES 5 Screw Box Only')))[0].odd);
    assert.ok(invoke('floorSales',scan(five,sold('NES 5 Screw Sealed New')))[0].odd);
  }
  const kid={'product-name':'Kid Icarus','console-name':'NES'};
  const s={title:'Nintendo Kid Icarus (Nintendo NES) w/ Box & Manual 1987 5 screw non-hangtab',price:78777};
  assert.match(invoke('floorSaleListingMismatch',s,kid,s.title,true),/Different NES cartridge revision/);
});
test('A printed retail subtitle or repeated edition descriptor keeps every other release check', () => {
  for (const [name,platform,title] of [
    ['Mario Kart 8 Deluxe','Nintendo Switch','Mario Kart 8 -- Deluxe Edition (Nintendo Switch, 2017) CIB With Case Video Game'],
    ['Zelda Wind Waker HD','Wii U','The Legend of Zelda: The Wind Waker HD Edition (Nintendo Wii U) Complete CIB'],
    ['The Last of Us Remastered','Playstation 4','The Last of Us Remastered Edition PS4 Complete'],
    ['Pokemon Yellow','GameBoy','Pok\u00e9mon Yellow Version Special Pikachu Edition Nintendo Game Boy CIB COMPLETE']
  ]) {
    const product={'product-name':name,'console-name':platform,'cib-price':3000};
    assert.equal(invoke('floorSaleListingMismatch',{title},product),null,title);
    assert.equal(invoke('floorAmazonCandidateMismatch',{title,platforms:[platform]},product,'cib',true),null,title);
    for (const suffix of [' Steelbook',' Limited Edition',' Japanese Import',' Box Only']) {
      const row={title:title+suffix,price:3000};
      assert.ok(invoke('floorSales',{product,condition:'cib',sales:{cib:[row]}},true)[0].odd,row.title);
    }
  }
  for (const [name,platform,wrong] of [
    ['Mario Kart 8','Wii U','Mario Kart 8 Deluxe Edition Nintendo Wii U'],
    ['Kirby Triple Deluxe','Nintendo 3DS','Kirby Triple Deluxe 3DS with Steelbook'],
    ['Super Smash Bros Ultimate','Nintendo Switch','Super Smash Bros Ultimate Nintendo Switch Steelbook'],
    ['Pokemon Red','GameBoy','Pokemon Red Version Special Pikachu Edition Nintendo Game Boy'],
    ['Pokemon Yellow','Nintendo Switch','Pokemon Yellow Version Special Pikachu Edition Nintendo Switch']
  ]) assert.ok(invoke('floorListingMismatch',wrong,{'product-name':name,'console-name':platform},'',true),wrong);
});
test('Bare box and inserts cannot be rescued by title review, but complete copies keep their inserts', () => {
  for (const [name,platform,title] of [
    ['Pokemon Pinball','GameBoy Color','Pokemon Pinball Gameboy Color GBC Authentic Box + Insert Nintendo 1999'],
    ['Mario Kart Super Circuit','GameBoy Advance','Mario Kart Super Circuit (Nintendo Game Boy Advance) Authentic GBA Box & Inserts'],
    ['Pokemon Yellow','GameBoy','Nintendo Pokemon Yellow Version Special Pikachu Edition Game Boy Box + Insert'],
    ['Pokemon Yellow','GameBoy','Nintendo Game Boy Pokemon Yellow Version Special Pikachu Edition Original Box!']
  ]) {
    const product={'product-name':name,'console-name':platform,'cib-price':3000};
    assert.ok(invoke('floorSaleListingMismatch',{title},product,title,true),title);
    const full=name+' '+platform+' CIB with Original Box & Inserts';
    assert.equal(invoke('floorSaleListingMismatch',{title:full},product),null,full);
  }
});
test('A printed handheld code is neither an extra game nor evidence of included media', () => {
  for (const [name,system,code] of [
    ['Tetris','GameBoy','DMG-TR-USA'],
    ["Kirby's Dream Land",'GameBoy','DMG-KY-USA-1'],
    ['Wario Land 3','GameBoy Color','CGB-AW8A-USA'],
    ['Mario Kart DS','Nintendo DS','NTR-AMCE-USA'],
    ['Metroid Fusion','GameBoy Advance','AGB-AMTE-USA']
  ]) {
    const product={'product-name':name,'console-name':system};
    const manual=system+' Manual - '+name+' ('+code+')';
    const cart=name+' '+system+' '+code+' Authentic Cartridge Only Tested';
    const complete=name+' '+system+' '+code+' CIB with Manual';
    for(const title of [manual,cart,complete]) {
      const condition=title===cart?'loose':'cib';
      const sales={[condition]:[{title,price:1750}]};
      const cur={product,condition,sales,quickSales:{sales}};
      for(const path of ['floorSales','floorQuickSales']) for(const preview of [false,true])
        assert.equal(!!invoke(path,cur,preview)[0].odd,title===manual,path+' '+title);
    }
    const check=title=>invoke('floorSaleListingMismatch',{title},product,title,true);
    assert.match(check(manual),/manual listed/i);
    assert.ok(check(cart.replace('USA','EUR')));
    assert.ok(check(cart.replace('USA','JPN')));
    assert.ok(check(cart+' + extra game bundle'));
    assert.ok(check(complete+' [Limited Edition]'));
  }
  const gb={'product-name':'Tetris','console-name':'GameBoy'};
  assert.ok(invoke('floorListingMismatch','Tetris Game Boy DMG-TR-USA 2 Cartridge Only',gb,'',true));
  assert.ok(invoke('floorListingMismatch','Tetris Game Boy DMG-01 Console with game',gb,'',true));
  const compatible='Tetris Game Boy for DMG-01 console with game and manual';
  assert.equal(invoke('floorIncludedConsole',compatible,gb),false);
  assert.equal(invoke('floorListingMismatch',compatible,gb,'',true),null);
});
test('A trailing action adventure genre beside condition details does not require a title override', () => {
  for(const [name,platform,description] of [
    ['Ghost of Tsushima','Playstation 4','Playstation PS4 - Ghost of Tsushima Action & Adventure - NEW SEALED GAME'],
    ['Uncharted 2 Among Thieves','Playstation 3','Uncharted 2 Among Thieves Sony PlayStation 3 PS3 Action Adventure Game Disc Only'],
    ['Donkey Kong Country Returns','Wii','Nintendo Donkey Kong Country Returns Wii Multiplayer Action Adventure Disc Only']
  ]){
    const product={'product-name':name,'console-name':platform};
    assert.equal(invoke('floorListingMismatch',description,product),null,description);
    for(const suffix of [' PAL',' Collector Edition',' + extra game bundle'])
      assert.ok(invoke('floorListingMismatch',description+suffix,product,'',true),description+suffix);
    assert.ok(invoke('floorListingMismatch',name+' '+platform+' Action Adventure Reborn',product));
  }
});
test('Platform normalization keeps rating and genre fields distinct from extra games', () => {
  for(const [name,platform,listing,other] of [
    ['Persona 4: Dancing All Night','Playstation Vita','Persona 4: Dancing All Night Sony PS Vita - T, Atlus, NTSC-U/C','Persona 5'],
    ['Sonic the Hedgehog 2','Sega Game Gear','SEGA Sonic the Hedgehog 2 Sega Game Gear 1 Player Platformer Cartridge','Sonic Blast'],
    ['Super Mario 3D Land','Nintendo 3DS','Super Mario 3D Land Nintendo 3DS 1 Player Platformer Cartridge','Mario Kart 7'],
    ['Mega Man X2','Super Nintendo','Mega Man X2 SNES E, Capcom, NTSC-U/C','Mega Man X3']
  ]) {
    const product={'product-name':name,'console-name':platform,'cib-price':4500};
    for(const title of [listing,listing+' + '+other,listing+' PAL',listing+' Case Only']) {
      const c={product,condition:'cib',sales:{cib:[{title,price:4200}]}};
      assert.equal(!invoke('floorSales',c)[0].odd,title===listing,title);
      assert.equal(!invoke('floorQuickSales',{...c,quickSales:c})[0].odd,title===listing,title);
      assert.equal(!invoke('floorAmazonCandidateMismatch',{title,platforms:[platform]},product,'cib',true),title===listing,title);
    }
  }
});

test('Damaged disc and hub claims stay separate from cracked outer cases', () => {
  for (const [name,platform] of [['Virtual-On Cyber Troopers','Sega Saturn'],['Final Fight CD','Sega CD'],['Gran Turismo 7','Playstation 5']]) {
    const product={'product-name':name,'console-name':platform,'loose-price':3000};
    for(const label of ['Disc Only small crack','Disc has a hairline crack','Cracked disc','Crack on the disc','Disc only hub crack']) {
      const title=name+' '+platform+' '+label;
      assert.match(invoke('floorSaleListingMismatch',{title},product,title,true),/Damaged disc/,title);
      const c={product,condition:'loose',sales:{loose:[{title,price:2800}]}};
      assert.ok(invoke('floorQuickSales',{...c,quickSales:c},true)[0].odd,title);
      assert.ok(invoke('floorAmazonCandidateMismatch',{title,platforms:[platform]},product,'loose',true),title);
    }
    for(const detail of ['No cracks','Cracked case','Disc only crack in case','Cracked disc case','Disc is crack free','Cracked jewel case'])
      assert.equal(invoke('floorGameFaultMismatch',name+' '+detail,product),null,detail);
  }
});

test('Catalog subtitles retain console, sequel, extra item and condition checks', () => {
  for(const [name,platform,title,wrong] of [
    ['Eternal Champions','Sega CD','Eternal Champions: Challenge From the Dark Side Sega CD','Eternal Champions Sega Genesis'],
    ['Double Dragon II','NES','Acclaim Double Dragon II: The Revenge NES','Double Dragon III NES']
  ]) {
    const product={'product-name':name,'console-name':platform,'cib-price':4500};
    for(const label of [title,wrong,title+' + Controller',title+' Manual Only',title+' PAL']) {
      const c={product,condition:'cib',sales:{cib:[{title:label,price:4200}]}};
      assert.equal(!invoke('floorSales',c,true)[0].odd,label===title,label);
      assert.equal(!invoke('floorQuickSales',{...c,quickSales:c},true)[0].odd,label===title,label);
      assert.equal(!invoke('floorAmazonCandidateMismatch',{title:label,platforms:[platform]},product,'cib',true),label===title,label);
    }
  }
});

test('Episode and version numbers survive title review and cannot mix with the base game', () => {
  const ps2='Playstation 2', dc='Sega Dreamcast', ds='Nintendo DS';
  const first='Xenosaga: Episode I Der Wille zur Macht';
  const second='Xenosaga Episode II Jenseits von Gut und B\u00f6se';
  const third='Xenosaga: Episode III 3 -- Also Sprach Zarathustra';
  for (const [name,system,valid,invalid] of [
    ['Xenosaga',ps2,[first,'Xenosaga Episode 1'],[second,third,'Xenosaga Episode 1-3']],
    ['Xenosaga 2',ps2,[second,'Xenosaga Episode II 2'],[first,third,'Xenosaga Episode II & III']],
    ['Xenosaga 3',ps2,[third,'Xenosaga Episode III'],[first,second,third+' + '+second,'Xenosaga Episode Episode I','Xenosaga Episode III II']],
    ['Phantasy Star Online',dc,['Phantasy Star Online'],['Phantasy Star Online Ver. 2','Phantasy Star Online Version 2']],
    ['Phantasy Star Online Version 2',dc,['Phantasy Star Online Ver. 2','Phantasy Star Online V2'],['Phantasy Star Online','Phantasy Star Online Ver. 1']],
    ['Pokemon Black',ds,['Pokemon Black Version'],['Pokemon Black Version 2']],
    ['Pokemon White Version 2',ds,['Pokemon White 2','Pokemon White Version 2'],['Pokemon White Version','Pokemon White Version 3']],
    ['P.N. 03','Gamecube',['PN03','P.N.03 Product Number 03'],['PN03 + Pikmin']],
    ['Ys Seven','PSP',['Ys Seven (Ys VII)'],['Ys Seven + Ys VIII']]
  ]) {
    const product={'product-name':name,'console-name':system,'cib-price':3400};
    for(const label of [...valid,...invalid]) {
      const ok=valid.includes(label), title=label+' '+system+' CIB';
      const c={product,condition:'cib',sales:{cib:[{title,price:3300}]}};
      assert.equal(!invoke('floorSales',c)[0].odd,ok,name+' '+title);
      assert.equal(!invoke('floorQuickSales',{...c,quickSales:c},true)[0].odd,ok,'quick '+name+' '+title);
      assert.equal(!invoke('floorSaleListingMismatch',{title},product,title,true),ok,'reviewed '+name+' '+title);
      assert.equal(!invoke('floorAmazonCandidateMismatch',{title,platforms:[system]},product,'cib',true),ok,'Amazon '+name+' '+title);
    }
  }
});

test('Loose media must fit the target platform', () => {
  for (const [name,platform,right,wrong] of [
    ['Xenosaga','Playstation 2','Disc','Cartridge'],
    ['Ys Seven','PSP','UMD','Cart'],
    ['Pikmin 1 + 2','Nintendo Switch','Cartridge','Disc'],
    ['Tactics Ogre: The Knight of Lodis','GameBoy Advance','Cart','UMD']
  ]) {
    const product={'product-name':name,'console-name':platform,'loose-price':2000};
    for (const media of [right,wrong]) {
      const title=name+' '+platform+' '+media+' Only';
      const c={product,condition:'loose',sales:{loose:[{title,price:1800}]}};
      assert.equal(!invoke('floorSales',c,true)[0].odd,media===right,title);
      assert.equal(!invoke('floorQuickSales',{...c,quickSales:c},true)[0].odd,media===right,title);
      assert.equal(!invoke('floorAmazonCandidateMismatch',{title,platforms:[platform]},product,'loose',true),media===right,title);
    }
  }
});

test('Xbox Series X compatibility labels do not admit other bundles or digital formats', () => {
  for (const name of ['Diablo IV','Call of Duty: Modern Warfare III']) {
    const edition='Cross-Gen Bundle Xbox Series X / Xbox One';
    for (const [suffix,ok,platform='Xbox Series X'] of [
      [edition,true],['Cross Gen Bundle (Xbox One/Series X) Tested',true],
      ['Cross-Gen Bundle Xbox One',false],[edition,false,'Xbox One'],
      ...['Console','Digital Code','+ Controller','+ Steelbook','+ Elden Ring','+ Game Pass','Bundle'].map(t=>[edition+' '+t,false])
    ]) {
      const title=name+' '+suffix;
      const product={'product-name':name,'console-name':platform,'cib-price':3000};
      const c={product,condition:'cib',sales:{cib:[{title,price:2500}]}};
      assert.equal(!invoke('floorSales',c,true)[0].odd,ok,title);
      assert.equal(!invoke('floorQuickSales',{...c,quickSales:c},true)[0].odd,ok,title);
      assert.equal(!invoke('floorSaleListingMismatch',{title},product,title,true),ok,title);
      assert.equal(!invoke('floorAmazonCandidateMismatch',{title,platforms:[platform]},product,'cib',true),ok,title);
    }
  }
});

test('Only played once is usage, not loose-media evidence', () => {
  for (const [name,platform,media] of [
    ['Super Mario Bros. Wonder','Nintendo Switch','Game'],
    ['Gran Turismo 7','Playstation 5','Disc'],
    ['Knack II','Playstation 4','Disk']
  ]) {
    const product={'product-name':name,'console-name':platform,'loose-price':2000};
    for(const [detail,loose] of [[' (Only Played Once!)',false],[' Only Used Twice',false],[' Only, Played Once',true]]) {
      const title=name+' '+platform+' '+media+detail;
      const c={product,condition:'loose',sales:{loose:[{title,price:2000}]}};
      assert.equal(!invoke('floorSales',c)[0].odd,loose,title);
      assert.equal(!invoke('floorQuickSales',{...c,quickSales:c})[0].odd,loose,title);
      assert.equal(invoke('floorOdd',{title},'new',null,product),true,title);
    }
  }
});

test('Games do not inherit handheld or console sale prices in either listing order', () => {
  for (const [name,platform,title] of [
    ['Pokemon Yellow','GameBoy','Pokemon Yellow (Nintendo Game Boy, 1999) CIB With Game Boy Color'],
    ['Sonic Advance','GameBoy Advance','Nintendo Game Boy Advance - Clear Glacier With Sonic Advance'],
    ['Columns','Sega Game Gear','Sega Game Gear Boxed Handheld Console With Columns'],
    ['Tetris','GameBoy','Nintendo Game Boy DMG-01 Original Console 100% CIB Complete in Box w/Tetris READ'],
    ['Tetris','GameBoy','Original Nintendo Gameboy DMG-01 Gray Complete in Box w/ Tetris'],
    ['Super Mario World','Super Nintendo','Rare HTF SNES Super Nintendo APU-01 Console, Super Mario World, clean, CIB'],
    ['Glover','Nintendo 64','Glover (Nintendo 64) CIB with Nintendo 64'],
    ['Tetris','GameBoy','Tetris Game Boy DMG-01 Console with game'],
    ['Mario Kart DS','Nintendo DS','Mario Kart DS NTR-001 system w/game included'],
    ['Forza Horizon 4','Xbox One','Xbox One S White with Forza Horizon 4']
  ]) {
    const product={'product-name':name,'console-name':platform,'cib-price':3000};
    const c={product,condition:'cib',sales:{cib:[{title,price:4500}]}};
    assert.ok(invoke('floorSales',c,true)[0].odd,title);
    assert.ok(invoke('floorQuickSales',{...c,quickSales:c},true)[0].odd,title);
    assert.ok(invoke('floorSaleListingMismatch',{title},product,title,true),title);
    assert.ok(invoke('floorAmazonCandidateMismatch',{title,platforms:[platform]},product,'cib',true),title);
  }
  for (const [name,platform,title] of [
    ['Sonic Advance','GameBoy Advance','Sonic Advance GBA works with Game Boy Advance SP'],
    ['New Super Mario Bros','Nintendo DS','Nintendo DS New Super Mario Bros CIB compatible with Nintendo 3DS'],
    ['Super Mario World','Super Nintendo','Super Mario World for Super Nintendo Entertainment System CIB with Manual'],
    ['Pokemon Yellow','GameBoy','Pokemon Yellow Nintendo Game Boy With Game Boy Color box protector'],
    ['Pokemon Yellow','GameBoy','Pokemon Yellow Version First Print CIB Authentic DMG-APSE-USA Complete']
  ]) {
    const product={'product-name':name,'console-name':platform,'cib-price':3000};
    assert.equal(invoke('floorIncludedConsole',title,product),false,title);
    assert.equal(invoke('floorSales',{product,condition:'cib',sales:{cib:[{title,price:3500}]}})[0].odd,false,title);
  }
});
test('Ranked console sets cannot lead a standalone game search even without the word console', () => {
  for(const [name,platform,bad,good] of [
    ['Mario Kart 8 Deluxe','Nintendo Switch','Nintendo Switch Mario Kart Deluxe 8 Blue and Red Joy-Con Controllers','Mario Kart 8 Deluxe Nintendo Switch 2017 Video Game w/ Original Case'],
    ['Mario Kart 8 Deluxe','Nintendo Switch','Nintendo Switch Original good condition with Mario Kart 8 Deluxe','Nintendo Switch Mario Kart 8 Deluxe good condition with case'],
    ['Mario Kart 8 Deluxe','Nintendo Switch','Nintendo switch with mario kart 8 deluxe and case','Nintendo Switch Mario Kart 8 Deluxe with case'],
    ['Tekken 4','Playstation 2','PS2 w/ Tekken 4 and controller','Tekken 4 PS2 w/ manual and case'],
    ['Super Mario Odyssey','Nintendo Switch','Nintendo Switch with Super Mario Odyssey','Super Mario Odyssey for Nintendo Switch with original case'],
    ['Super Mario Odyssey','Nintendo Switch','Nintendo Switch Super Mario Odyssey Red Joy-Con Controllers','Super Mario Odyssey Nintendo Switch compatible with Red Joy-Con Controllers'],
    ['Donkey Kong 64','Nintendo 64','Nintendo 64 Donkey Kong Full Set - Jungle Green CIB Plus Expansion Pak','Donkey Kong 64 Nintendo 64 CIB with Expansion Pak'],
    ['Donkey Kong 64','Nintendo 64','Nintendo 64 Donkey Kong Boxed Console Pak','Donkey Kong 64 game from the boxed console pak'],
    ['Tekken 4','Playstation 2','Tekken 4 PS2 Boxed Console Pack','Tekken 4 PS2 game for console'],
    ['Tekken 4','Playstation 2','PS2 Excellent condition with Tekken 4','PS2 Tekken 4 excellent condition with manual CIB']
  ]) {
    const product={'product-name':name,'console-name':platform,'cib-price':3000};
    for(const title of [bad,good]) {
      assert.equal(invoke('floorIncludedConsole',title,product),title===bad,title);
      if(title===bad) assert.match(invoke('floorSaleListingMismatch',{title,directEbay:true},product),/bundle|hardware/i,title);
    }
  }
});
test('Separate Jumper Pak offers stay out of game-only research', () => {
  const product={'product-name':'Donkey Kong 64','console-name':'Nintendo 64','cib-price':12000};
  for (const title of ['Vintage N64 Donkey Kong 64 Nintendo 64 Game Complete w Jumper Pak CIB',
    'Donkey Kong 64 CIB with OEM Jumper Pack']) {
    assert.match(invoke('floorSaleListingMismatch',{title,directEbay:true},product),/peripheral|bundle/i,title);
  }
  for (const note of ['with Expansion Pak','compatible with Jumper Pak','without Jumper Pak','with Jumper Pak sold separately'])
    assert.equal(invoke('floorExtraPeripheral','Donkey Kong 64 CIB '+note,product),false,note);
});
test('Plain handheld platform before the game does not make its case or manual a console bundle', () => {
  for (const [name,platform,title,hardware] of [
    ['Pokemon X','Nintendo 3DS','Nintendo 3DS Pokemon X CIB with manual','Nintendo 3DS XL with Pokemon X'],
    ['Daxter','PSP','PSP Daxter Complete with manual','PSP 2001 w/ Daxter CIB'],
    ['Mario Kart Super Circuit','GameBoy Advance','GBA Mario Kart Super Circuit + Manual CIB','GBA SP + Mario Kart Super Circuit'],
    ['Sonic Advance','GameBoy Advance','Game Boy Advance Sonic Advance + Case & Manual Complete in Box','Game Boy Advance SP with Sonic Advance']
  ]) {
    const product={'product-name':name,'console-name':platform,'cib-price':3000};
    for(const label of [title,hardware,title+' with charger']) {
      const c={product,condition:'cib',sales:{cib:[{title:label,price:3500}]}};
      assert.equal(invoke('floorSales',c,true)[0].odd,label!==title,label);
      assert.equal(invoke('floorQuickSales',{...c,quickSales:c},true)[0].odd,label!==title,label);
      assert.equal(!!invoke('floorAmazonCandidateMismatch',{title:label,platforms:[platform]},product,'cib',true),label!==title,label);
    }
  }
});
test('An insert and manual together still need evidence of the game', () => {
  for (const [name,platform,title] of [
    ['Glover','Nintendo 64','N64 Glover Instruction Booklet & Operation Card Nintendo 64 Manual'],
    ['Glover','Nintendo 64','Glover Nintendo 64 N64 Operation Card Insert P-NUS-NGVE-USA'],
    ['Voodoo Vince','Xbox','Voodoo Vince Microsoft Xbox Manual and Registration Card'],
    ['Sonic Adventure','Sega Dreamcast','Sonic Adventure Dreamcast Instruction Card Insert']
  ]) {
    const product={'product-name':name,'console-name':platform};
    assert.match(invoke('floorSaleListingMismatch',{title},product,title,true),/Paper inserts/,title);
    for (const suffix of ['Complete In Box CIB with Operation Card','Game + Registration Card','with Instruction Card','Memory Card','CIB Manual and Registration Card']) {
      assert.equal(invoke('floorGameMediaMismatch',name+' '+platform+' '+suffix,product),null,suffix);
    }
  }
});
test('A lone manual remains unconfirmed with rating and region labels, but game contents stay eligible', () => {
  for (const [name,platform,bare] of [
    ['Paper Mario: The Thousand-Year Door','Nintendo Switch','Nintendo Paper Mario: The Thousand-Year Door Switch 2024 Manual NTSC-U/C'],
    ['Kameo Elements of Power','Xbox 360','Microsoft Kameo: Elements of Power Xbox 360 T NTSC-U/C 2005 Manual'],
    ['Vanquish','Xbox 360','XBOX 360 Instruction Booklet/MANUAL for Vanquish'],
    ['F-Zero GX','Gamecube','Nintendo F-Zero GX - Nintendo GameCube, NTSC-U/C (US/Canada), T, Manual']
  ]) {
    const p={'product-name':name,'console-name':platform};
    const s={title:bare,price:2000};
    assert.match(invoke('floorSaleListingMismatch',s,p,bare,true),/Manual listed/,bare);
    const c={product:p,condition:'cib',sales:{cib:[s]}};
    assert.ok(invoke('floorSales',c)[0].odd);
    assert.ok(invoke('floorQuickSales',{...c,quickSales:c})[0].odd);
    for(const suffix of ['E10+ Manual','Booklet & Manual','Manual + Booklet']) {
      assert.match(invoke('floorGameMediaMismatch',name+' '+platform+' '+suffix,p),/Manual listed/,suffix);
    }
    for(const suffix of ['w/ Manual','Manual Included','+ Manual','No manual','Complete with manual']) {
      const title=name+' '+platform+' '+suffix;
      assert.equal(invoke('floorGameMediaMismatch',title,p),null,title);
    }
  }
});
test('Sonic and Knuckles flap wording preserves an attached cartridge-only label', () => {
  const p={'product-name':'Sonic & Knuckles','console-name':'Sega Genesis'};
  const title='Sonic and Knuckles (Sega Genesis, 1994) With FlapCartridge Only Authentic Tested';
  const sale={title,conditionText:'Pre-Owned',price:3600};
  assert.equal(invoke('floorDirectCondition',sale,p),'loose');
  assert.equal(invoke('floorOdd',sale,'cib',null,p),true);
  assert.equal(invoke('floorLooseConditionMismatch',title.replace('FlapC','Flap C'),'loose',p),null);
  for(const extra of [' With Box',' With Manual'])
    assert.ok(invoke('floorLooseConditionMismatch',title+extra,'loose',p));
  for(const extra of [' + Sonic 3',' + Controller'])
    assert.ok(invoke('floorSaleListingMismatch',{...sale,title:title+extra,directEbay:true},p));
  assert.ok(invoke('floorLooseConditionMismatch',title.split('Cartridge')[0],'loose',p));
});
test('Publisher and genre tags do not establish game contents in PlayStation manual listings', () => {
  for(const [name,platform,title] of [
    ['Blood Omen: Legacy of Kain','Playstation','Activision Blood Omen: Legacy of Kain PS1 Action-Adventure Manual NTSC-U/C 1996'],
    ['Prince of Persia: The Sands of Time','Playstation 2','Ubisoft Prince of Persia: The Sands of Time PS2 2003 Action-Adventure T Manual'],
    ['Tekken 3','Playstation','Namco Tekken 3 Sony PlayStation 1 PS1 NTSC-U/C T-Teen Fighting Manual'],
    ['Ratchet: Deadlocked','Playstation 2','Sony Ratchet: Deadlocked PS2 NTSC-U/C T (2005) Manual, Multiplayer, Online'],
    ['Metal Gear Solid 2: Sons of Liberty','Playstation 2','Metal Gear Solid 2: Sons of Liberty PS2 2001 NTSC-U Case Manual']
  ]) {
    const p={'product-name':name,'console-name':platform};
    assert.match(invoke('floorGameMediaMismatch',title,p),/manual listed/i,title);
    for(const note of ['Game / Manual','Disc + Manual','CIB','with Manual','Manual Included','No Manual'])
      assert.equal(invoke('floorGameMediaMismatch',title.replace('Manual',note),p),null,note);
  }
});
test('Portable platform words confirm the game system but do not turn a manual into a game', () => {
  for (const [name,platform,tag] of [['Shinobi','Sega Game Gear','SEGA GAME GEAR'],['Columns','Game Gear','GameGear'],
      ['Tetris','GameBoy','Nintendo Game Boy'],['Metal Gear Solid','Playstation','Sony PS1']]) {
    const product={'product-name':name,'console-name':platform};
    for (const label of [name+' '+tag+' manual',tag+' '+name+' Original Instruction Booklet',name+' '+tag+' Sega Manual']) {
      assert.match(invoke('floorSaleListingMismatch',{title:label},product,label,true),/Manual listed/,label);
      const cur={product,condition:'cib',sales:{cib:[{title:label,price:1299}]}};
      assert.ok(invoke('floorQuickSales',{...cur,quickSales:cur})[0].odd,label);
    }
    if (platform==='Playstation') {
      const wrong=tag+' '+name+' Cartridge Only';
      assert.match(invoke('floorSaleListingMismatch',{title:wrong},product),/media conflicts/,wrong);
    }
    for (const suffix of ['with Manual','no manual','Case Manual Game','CIB Complete',platform==='Playstation'?'Disc Only':'Cartridge Only']) {
      const title=tag+' '+name+' '+suffix;
      assert.equal(invoke('floorSaleListingMismatch',{title},product),null,title);
    }
    if (platform.includes('Gear')) {
      assert.equal(invoke('floorLooseConditionMismatch',name+' '+tag+' Game Only','loose',product),null);
      assert.equal(invoke('floorListingMismatch',name+' Sega Genesis CIB',product,'',true),'Different platform');
      assert.equal(invoke('floorListingMismatch',name+' '+tag+' CIB',{...product,'console-name':'Sega Genesis'},'',true),'Different platform');
      assert.equal(invoke('floorAmazonPlatformConfirmed',{title:name,platforms:['Game Gear']},product),true);
      assert.equal(invoke('floorAmazonPlatformConfirmed',{title:name,platforms:['Sega Genesis']},product),false);
    }
  }
});
test('Multi-disc loose copies stay apart from boxed catalog rows and individual replacement discs', () => {
  for (const name of ['Parasite Eve','Metal Gear Solid','Resident Evil 2']) {
    const product={'product-name':name,'console-name':'Playstation'};
    assert.ok(invoke('floorSaleListingMismatch',{title:name+' PS1 Disc 1 + 2 Only + Extra Game'},product));
    for (const suffix of ['PS1 Disc 1 + 2 Only','PS1 Discs 1, 2 Only','PS1 Discs Only','PlayStation One Disks 1 and 2 Only','PS1 Disc 1 & 2 Only','PS1 2-Discs Only']) {
      const title=name+' '+suffix, sale={title,price:6000};
      for (const condition of ['loose','cib']) {
        const cur={product,condition,sales:{[condition]:[sale]}};
        assert.equal(!!invoke('floorSales',cur)[0].odd,condition==='cib',title+' '+condition);
        assert.equal(!!invoke('floorQuickSales',{...cur,quickSales:cur})[0].odd,condition==='cib',title);
      }
      assert.equal(invoke('floorOdd',{...sale,cibUsedEvidence:true},'cib',null,product),false,title);
    }
    for (const suffix of ['Disc One Sony Playstation 1 PS1 Loose Disc Only','Disk 2 PS1 Disk Only']) {
      const title=name+' '+suffix;
      assert.equal(invoke('floorSaleListingMismatch',{title},product,title,true),'Incomplete game disc set');
    }
    for (const suffix of ['Disc Two PS1 Loose Disc One','Disc 1 & Disc 2 PS1 Disc Only','PS1 Both Play Discs Tested Working']) {
      assert.equal(invoke('floorPartialDiscSet',name+' '+suffix,product),false,suffix);
    }
  }
});
test('Standalone wording and Xbox publisher credits keep one game, not a combo disc or second title', () => {
  for (const [name,platform,label,bundle] of [
    ['JSRF Jet Set Radio Future','Xbox','JSRF: Jet Set Radio Future Stand Alone (Microsoft Xbox, 2002) Complete','JSRF Jet Set Radio Future / Sega GT 2002 Xbox'],
    ['Conker Live and Reloaded','Xbox','Microsoft Game Studios Conker Live & Reloaded Xbox Shooter Tested & Working','Conker Live & Reloaded Xbox + Halo Combat Evolved'],
    ['Minecraft','Xbox 360','Microsoft Studios Minecraft Xbox 360 Edition 2013','Minecraft Xbox 360 Combo Disc With Other Games'],
    ['Pokemon Scarlet','Nintendo Switch','Nintendo Pokemon Scarlet Nintendo Switch RPG Multiplayer Tested & Works','Pokemon Scarlet & Sword(Nintendo Switch) Cartridge Only'],
    ['Pokemon Violet','Nintendo Switch','Pokemon Violet Nintendo Switch Tested and Working','Pokemon Violet & Scarlet Nintendo Switch CIB'],
    ['Left 4 Dead 2','Xbox 360','Left 4 Dead 2 Standalone Xbox 360 CIB','Left 4 Dead 2 & Portal Xbox 360 CIB']
  ]) {
    const p={'product-name':name,'console-name':platform};
    assert.equal(invoke('floorListingMismatch',label,p),null,label);
    assert.ok(invoke('floorSaleListingMismatch',{title:bundle},p,bundle,true),bundle);
    for(const contents of ['Manual','Inserts','Booklet','Case','Reg Card','Poster','Map','Cover Art']) {
      const title=name+' & '+contents+' '+platform+' Complete CIB';
      assert.equal(invoke('floorNamedGameBundle',title,p),false,title);
    }
  }
  assert.equal(invoke('floorListingMismatch','JSRF Jet Set Radio Future Standalone Expansion Xbox',
    {'product-name':'JSRF Jet Set Radio Future','console-name':'Xbox'})!==null,true);
});
test('Original seal is inconsistent with opened contents, while an outer case flaw alone is inconclusive', () => {
  for(const [name,platform] of [['Crazy Taxi','Sega Dreamcast'],['ToeJam and Earl','Sega Genesis'],['Tekken','Playstation']]) {
    const p={'product-name':name,'console-name':platform};
    for(const suffix of ['Near Mint Disc New Jewel Case','Manual Is Missing Cover Page','With Replacement Case','Disc Has Light Scratches','Manual Was Replaced']){
      assert.equal(invoke('floorOdd',{title:name+' '+suffix},'new',null,p),true,suffix);
    }
    for(const suffix of ['Factory Sealed Case Cracked','New Jewel Case Version Sealed','Sealed No Replacement Case','Factory Sealed No Disc Scratches']){
      assert.equal(invoke('floorOdd',{title:name+' '+suffix},'new',null,p),false,suffix);
    }
  }
});
test('Cut seals and explicit denials of use stay separate in quick and original-page checks', () => {
  for (const [name,platform,tag] of [
    ['Tekken 3','Playstation','PS1'],['Kingdom Hearts','Playstation 2','PS2'],['Halo 2','Xbox','Xbox'],
    ['Mario Kart DS','Nintendo DS','Nintendo DS'],['Sonic Adventure','Sega Dreamcast','Dreamcast']
  ]) {
    const product={'product-name':name,'console-name':platform};
    const opened=['Factory Seal Cut','Factory Seal Has Been Slit','Factory Seal Was Cut Open','Factory Seal Open'];
    const sealed=['Factory Seal Not Cut','Factory Sealed Not Played','Factory Sealed Not Used',
      'Factory Sealed No Reseal','Factory Seal Is Not Broken'];
    const conflicts=['Factory Sealed Not Used Disc Polished','Factory Sealed No Reseal Tested',
      'Factory Sealed Not Played Open Box','Factory Sealed Not Used Rewrapped','Not Played','Not Used',
      'Factory Sealed No Reseal Seal Cut','Factory Sealed Not Tested'];
    for (const suffix of [...opened,...sealed,...conflicts]) {
      const title=name+' '+tag+' '+suffix;
      const sale={id:'123456789012',url:'https://www.ebay.com/itm/123456789012',title,price:4900};
      const cur={product,condition:'new',sales:{new:[sale]}};
      const original={...sale,state:'sold',conditionText:'Brand New'};
      assert.equal(invoke('floorQuickSales',{...cur,quickSales:cur})[0].odd,!sealed.includes(suffix),title);
      assert.equal(invoke('floorEbayResult',sale,product,original,'new').state==='sold',sealed.includes(suffix),title);
      if (!conflicts.includes(suffix))
        assert.equal(invoke('floorOdd',sale,'cib',null,product),sealed.includes(suffix),title);
    }
  }
});
test('Missing wrap conflicts with a New claim, while gift and shipping wrap are separate', () => {
  for(const [name,system,tag] of [['Prince of Persia The Sands of Time','Playstation 2','PS2'],
    ['Tekken 3','Playstation','PS1'],['Fallout 4','Xbox One','Xbox One']]) {
    const product={'product-name':name,'console-name':system};
    const base=name+' ('+tag+') Brand New Sealed! ';
    const sale={id:'123456789012',url:'https://www.ebay.com/itm/123456789012',title:base+'Not Wrapped.',price:5000};
    const cur={product,condition:'new',sales:{new:[sale]}};
    assert.ok(invoke('floorQuickSales',{...cur,quickSales:cur})[0].odd);
    assert.notEqual(invoke('floorEbayResult',sale,product,{...sale,state:'sold',conditionText:'Brand New'},'new').state,'sold');
    for(const note of ['Not Wrapped.','Not Shrink Wrapped','No Plastic Wrap','Without Shrinkwrap','Not Wrapped In Plastic',
      'No original wrap','Not in original shrink wrap','Seal completely removed','Cellophane replaced',
      'Aftermarket wrap','Replacement wrap','New seal applied','Factory wrap has been replaced'])
      assert.equal(invoke('floorOdd',{title:base+note},'new',null,product),true,base+note);
    for(const note of ['Not Gift Wrapped','Not Wrapped In Bubble Wrap','Not Rewrapped','No Wrap Tears','No Plastic Wrap Damage','No Shrink Wrap Tears',
      'No original wrap damage','Not a replacement wrap','No new seal applied','Cellophane intact','Seal never replaced'])
      assert.equal(invoke('floorOdd',{title:base+note},'new',null,product),false,base+note);
  }
});
test('Factory seal shorthand is different from a broken seal or an unsealed game', () => {
  for (const [name,platform] of [['Halo Combat Evolved','Xbox'],['Left 4 Dead 2','Xbox 360'],['Pokemon Violet','Nintendo Switch']]) {
    const product={'product-name':name,'console-name':platform};
    for (const [note,opened] of [['Fact Seal',false],['Factory Seal',false],['Factory Seal Broken',true],['No Factory Seal',true],['Factory Seal Removed',true]]) {
      const sale={title:name+' '+platform+' '+note};
      assert.equal(invoke('floorOdd',sale,'cib',null,product),!opened,sale.title);
      assert.equal(invoke('floorOdd',sale,'new',null,product),opened,sale.title);
    }
  }
});
test('Compact platform labels keep generations separate even when a system is part of the game name', () => {
  for (const [name,system,labels,wrong] of [
    ['Dragon Quest IX Sentinels of the Starry Skies','Nintendo DS',['NintendoDS','NDS'],'Nintendo3DS'],
    ['Diddy Kong Racing DS','Nintendo DS',['NintendoDS','NDS'],'Nintendo 3DS'],
    ['Kid Icarus Uprising','Nintendo 3DS',['N3DS','Nintendo3DS'],'NDS'],
    ['Mario Kart DS','Nintendo DS',['NDS'],'N3DS'],
    ['Pikmin 2','Gamecube',['Game Cube','GCN','NGC'],'Wii'],
    ['Persona 5 Royal','Playstation 4',['PlayStation4'],'Playstation5'],
    ['Super Mario Odyssey','Nintendo Switch',['NintendoSwitch'],'Switch2'],
    ['Donkey Kong Bananza','Nintendo Switch 2',['Switch2','NintendoSwitch2'],'NintendoSwitch']
  ]) {
    const p={'product-name':name,'console-name':system};
    for(const tag of labels) assert.equal(invoke('floorListingMismatch',name+' '+tag+' CIB',p),null,name+' '+tag);
    const title=name+' '+wrong+' CIB';
    assert.equal(invoke('floorSaleListingMismatch',{title},p,title,true),'Different platform',title);
    const cur={product:p,condition:'cib',sales:{cib:[{title,price:4100}]}};
    assert.equal(invoke('floorQuickSales',{...cur,quickSales:cur},true)[0].odd,true,title);
  }
});
test('Explicit game guide bundles remain separate from manuals and missing-guide notes', () => {
  for (const [name,platform,tag] of [['Donkey Kong 64','Nintendo 64','N64'],['Tekken 3','Playstation','PS1'],
    ['Tekken 4','Playstation 2','PS2'],['Diddy Kong Racing DS','Nintendo DS','DS']]) {
    const product={'product-name':name,'console-name':platform};
    const bundles=[name+' '+tag+' CIB with Game Guide',name+' '+tag+' CIB and Game Guide'];
    if (tag==='N64') bundles.push('Donkey Kong 64 CIB, Expansion Pak, And Game Guide. Authentic, Tested, WORKS!');
    for (const reviewed of [false,true]) {
      for (const title of bundles) assert.ok(invoke('floorSaleListingMismatch',{title},product,title,reviewed),title);
      for (const note of ['Manual/Guide','without the Game Guide','with instruction manual','with Game Guide Missing']) {
        const title=name+' '+tag+' CIB '+note;
        assert.equal(invoke('floorSaleListingMismatch',{title},product,title,reviewed),null,title);
      }
    }
  }
});
test('Guide books remain separate on positive title review and seller number repetitions retain the installment', () => {
  for (const [name,tag,system] of [['Metal Gear Solid 4 Guns of the Patriots','PS3','Playstation 3'],
      ['Pikmin 2','GameCube','Gamecube'],['Sonic Rush','NDS','Nintendo DS']]) {
    const product={'product-name':name,'console-name':system};
    for(const book of ['Official Guide','Official Strategy Guide','Prima Official Game Guide',"Official Player's Guide",'Walkthrough Guide']) {
      const title=name+' '+tag+' '+book;
      assert.ok(invoke('floorSaleListingMismatch',{title},product,title,true),title);
    }
    assert.equal(invoke('floorSaleListingMismatch',{title:name+' '+tag+' Complete with instruction manual'},product),null);
    for (const note of ['No Strategy Guide','Official Guide Missing','Without the Official Game Guide']) {
      const title=name+' '+tag+' CIB '+note;
      assert.equal(invoke('floorSaleListingMismatch',{title},product,title,true),null,title);
    }
  }
  for (const [name,repeat] of [['Yakuza 0','Zero'],['Tekken 7','Seven'],['Persona 5','Five']]) {
    const product={'product-name':name,'console-name':'Playstation 4'};
    assert.equal(invoke('floorListingMismatch',name+' '+repeat+' PS4 CIB',product),null);
    assert.ok(invoke('floorListingMismatch',name+' '+repeat+' PS4 Greatest Hits',product));
    assert.ok(invoke('floorListingMismatch',name+' '+repeat+' PS5',product,'',true));
  }
});
test('CIB excludes unopened and New condition tags without treating New titles or Like New as sealed', () => {
  for (const [name,platform,listing] of [
    ['Zelda Breath of the Wild [Special Edition]','Nintendo Switch','Zelda Breath of the Wild Special Edition Switch'],
    ['Metroid Samus Returns','Nintendo 3DS','Metroid Samus Returns Nintendo 3DS'],
    ['Demon Souls','Playstation 5','Demon Souls PS5']
  ]) {
    const p={'console-name':platform,'product-name':name};
    for(const title of ['New '+listing,listing+' NEW',listing+' New Unopened',listing+' BNIB']) {
      assert.equal(invoke('floorOdd',{title,cibUsedEvidence:true},'cib',null,p),true,title);
      assert.equal(invoke('floorOdd',{title},'new',null,p),false,title);
    }
    for(const title of [listing+' Like New',listing+' New (Other)',listing+' New Case',listing+' CIB'])
      assert.equal(invoke('floorOdd',{title},'cib',null,p),false,title);
  }
  for(const name of ['New Super Mario Bros','New Pokemon Snap','New Super Lucky\'s Tale'])
    assert.equal(invoke('floorOdd',{title:name+' CIB'},'cib',null,{'product-name':name,'console-name':'Nintendo Switch'}),false,name);
});
test('Format, compatibility and percentage details differ from extra items and packaging inventories', () => {
  for (const [name,platform,yes,no] of [
    ['Metroid Samus Returns','Nintendo 3DS','Nintendo Metroid Samus Returns Nintendo 3DS Amiibo Compatible','Metroid Samus Returns 3DS Manual & Case, E10+ NTSC-U/C 2017'],
    ['Super Smash Bros','Wii U','Super Smash Bros Wii U Amiibo Compatible CIB','Super Smash Bros Wii U with Amiibo'],
    ['Final Fantasy VI Advance','GameBoy Advance','Final Fantasy VI Advance Game Boy Advance 100% CIB Tested','Final Fantasy VI Advance Game Boy Advance /W Strategy Guide'],
    ['Zelda Breath of the Wild [Special Edition]','Nintendo Switch','Zelda Breath of the Wild Special Edition Switch 100% Complete','Legend of Zelda Breath of the Wild Special Edition Switch /W Strategy Guide Used'],
    ['God of War Chains of Olympus','PSP','Sony God of War Chains of Olympus PSP UMD w/ Manual Rated M NTSC Complete CIB','God of War Chains of Olympus PSP Greatest Hits Rated M CIB'],
    ['Daxter','PSP','Daxter PSP UMD CIB Rated E NTSC','Daxter PSP Manual + Case']
  ]) {
    const p={'console-name':platform,'product-name':name};
    assert.equal(invoke('floorSaleListingMismatch',{title:yes},p),null,yes);
    assert.ok(invoke('floorSaleListingMismatch',{title:no},p),no);
  }
});
test('Reprint and modified game labels survive positive title reviews without erasing game names', () => {
  for (const name of ['Sonic Adventure','Crazy Taxi']) {
    const p={'product-name':name,'console-name':'Sega Dreamcast'};
    const edition={...p,'product-name':name+' [Sega All Stars]'};
    const original=name+' Sega Dreamcast CIB';
    for (const label of ['All Stars Version','Sega All Stars','All-Stars Edition']) {
      const title=name+' '+label+' Sega Dreamcast CIB';
      assert.match(invoke('floorListingMismatch',title,p,'',true),/reprint/);
      assert.equal(invoke('floorListingMismatch',title,edition),null);
      assert.match(invoke('floorListingMismatch',original,edition,'',true),/reprint/);
      assert.equal(invoke('floorListingMismatch',original+' Not Sega All Stars',p),null);
      assert.equal(invoke('floorStandardGame',edition),null);
    }
  }
  const racing={'product-name':'Sonic & Sega All-Stars Racing','console-name':'Wii'};
  assert.equal(invoke('floorListingMismatch','Sonic & Sega All-Stars Racing Wii Complete',racing),null);
  for (const [game,system,bad] of [
    ['Streets of Rage 2','Sega Genesis','Sailor Moon Senshi Wars (Streets of Rage 2 Hack) Sega Genesis'],
    ['Sonic the Hedgehog','Sega Genesis','Sonic the Hedgehog Sega Genesis ROM Hack CIB'],
    ['Pokemon Emerald','Gameboy Advance','Pokemon Emerald GBA Romhack Cartridge']
  ]) {
    const p={'product-name':game,'console-name':system};
    assert.match(invoke('floorListingMismatch',bad,p,'',true),/hack/);
    assert.equal(invoke('floorListingMismatch',game+' '+system+' Complete',p),null);
  }
  for(const [name,title] of [['.hack Infection','.hack Infection PS2 CIB'],['Devil May Cry','Devil May Cry PS2 Hack and Slash Complete']]){
    assert.equal(invoke('floorListingMismatch',title,{'product-name':name,'console-name':'Playstation 2'}),null);
  }
});
test('Catalog compound titles, genre, print and condition details do not confer the wrong system or seal', () => {
  for(const [game,system,title,other] of [
    ['LittleBigPlanet','Playstation Vita','Little Big Planet PS Vita Complete','Little Big Planet PS3'],
    ['LittleBigPlanet 3','Playstation 4','Little Big Planet 3 PS4 CIB','Little Big Planet 2 PS4 CIB'],
    ['Sonic Adventure 2','Sega Dreamcast','Sonic Adventure 2 Sega Dreamcast E-Rated CIB','Sonic Adventure 2 GameCube E-Rated CIB'],
    ['Crazy Taxi','Sega Dreamcast','Crazy Taxi (Sega Dreamcast SDC, 2000) CIB','Crazy Taxi 2 Dreamcast Complete'],
    ['Gunstar Heroes','Sega Genesis','VTG Gunstar Heroes (Sega Genesis, 1993) Complete','VTG Gunstar Heroes (Sega Genesis, 1993) PAL Complete'],
    ['Streets of Rage 2','Sega Genesis','Streets of Rage 2 Sega Genesis 16-Bit Complete','Streets of Rage 2 Sega Genesis 16-Bit Complete NFR'],
    ['Mario Kart 8 Deluxe','Nintendo Switch','Nintendo Mario Kart 8 Deluxe Switch Multiplayer Online E 2017 NTSC-U/C','Nintendo Mario Kart 8 Deluxe Switch Multiplayer Online E 2017 NTSC-J'],
    ['Mario Kart 8 Deluxe','Nintendo Switch','Nintendo Mario Kart 8 Deluxe Nintendo Switch Racing, Multiplayer/Online E NTSC','Mario Kart 8 Deluxe Switch Racing, Multiplayer/Online E NTSC + Zelda'],
    ['Mario Kart 8 Deluxe','Nintendo Switch','Nintendo Mario Kart 8 Deluxe Nintendo Switch Racing Game w/ Case','Mario Kart 8 Deluxe Nintendo Switch + Racing Game w/ Case'],
    ['Gran Turismo 5','Playstation 3','Gran Turismo 5 PS3 Racing Game With Case','Gran Turismo 5 Prologue PS3 Racing Game With Case'],
    ['Mario Kart 8','Wii U','Mario Kart 8 Wii U Racing E Manual Case Multiplayer NTSC','Mario Kart 8 Deluxe Switch Racing E Manual Case']
  ]){
    const p={'product-name':game,'console-name':system};
    assert.equal(invoke('floorListingMismatch',title,p),null,title);
    assert.ok(invoke('floorListingMismatch',other,p),other);
    const copy=game+' '+system;
    for(const wording of ['Like New In Box','Like-New In Box','Almost New In Box']){
      const listing={title:copy+' '+wording};
      assert.equal(invoke('floorOdd',listing,'cib',null,p),false,listing.title);
      assert.equal(invoke('floorOdd',listing,'new',null,p),true,listing.title);
    }
    for(const label of ['New In Box','Like New in Box Factory Sealed']){
      assert.equal(invoke('floorOdd',{title:copy+' '+label},'cib',null,p),true);
    }
  }
});
test('Exact joined words, publisher and genre metadata retain platform, edition and game checks', () => {
  const labels = [
    ['Nintendo DS','Mario Kart DS','Mariokart DS Nintendo DS Complete with Case and Manual','Mariokart 7 Nintendo 3DS CIB'],
    ['Playstation','Final Fantasy VII','FinalFantasy VII PS1 CIB','FinalFantasy VIII PS1 CIB'],
    ['Gamecube',"Luigi's Mansion","Nintendo Luigi's Mansion GameCube Action & Adventure Video Game CIB TESTED",
      "Luigi's Mansion GameCube Player's Choice Action & Adventure Video Game CIB"],
    ['Playstation 2','Jak and Daxter The Precursor Legacy','Sony Jak and Daxter The Precursor Legacy PS2 Action & Adventure Tested',
      'Jak and Daxter The Precursor Legacy PS2 Greatest Hits Action & Adventure Tested'],
    ['Xbox 360','Portal 2','Valve Portal 2 Xbox 360 Puzzle E10+ NTSC-U/C Manual Disc/Case','Valve Portal 2 Xbox 360 PAL Complete'],
    ['Xbox 360','Left 4 Dead','Valve Left 4 Dead Xbox 360 CIB','Valve Left 4 Dead 2 Xbox 360 CIB'],
  ];
  for (const [platform, name, yes, no] of labels) {
    const p = {'console-name':platform, 'product-name':name};
    assert.equal(invoke('floorSaleListingMismatch',{title:yes},p), null, yes);
    assert.ok(invoke('floorSaleListingMismatch',{title:no},p), no);
  }
});
test('Bare packaging inventories cannot supply a game, including in verified or AI-reviewed results', () => {
  for (const [platform,name,bare,full] of [
    ['Nintendo DS','Mario Kart DS','Case, Manual and Inserts Mario Kart DS Nintendo DS Authentic','Mario Kart DS Nintendo DS with case/manual'],
    ['Playstation 2','Jak and Daxter The Precursor Legacy','Jak and Daxter The Precursor Legacy PS2 Case/Manual','Jak and Daxter The Precursor Legacy PS2 Game, Case/Manual'],
    ['Xbox 360','The Orange Box','The Orange Box Xbox 360 Case + Manual','The Orange Box Xbox 360 CIB Case + Manual']
  ]) {
    const p = {'console-name':platform,'product-name':name,'cib-price':2000};
    const sale = {title:bare,price:2500,url:'https://www.ebay.com/itm/123456789011'};
    const quick = {product:{...p,'cib-price':1200},condition:'cib',quickSales:{sales:{cib:[sale,{...sale,title:full,price:1250}]}}};
    const quickRows = invoke('floorQuickSales',quick);
    assert.match(quickRows[0].exclusion,/game unconfirmed/);
    assert.equal(quickRows[1].odd,false,full);
    assert.match(invoke('floorSaleListingMismatch',sale,p,bare+' No Disc',true), /Missing game media/);
    assert.equal(invoke('floorSaleListingMismatch',sale,p,full+' No Disc Scratches',true),null);
    assert.doesNotMatch(invoke('floorSaleListingMismatch',sale,p,full+' Game Missing Manual',true)||'', /Missing game media/);
    assert.match(invoke('floorSaleListingMismatch',sale,p,bare,true), /game unconfirmed/, bare);
    assert.equal(invoke('floorEbayResult',sale,p,{id:'123456789011',state:'sold',price:2500,title:bare},'cib').state,'mismatch',bare);
    assert.equal(invoke('floorSaleListingMismatch',{title:full},p),null,full);
  }
});
test('Broader discovery preserves platform, release, episode and sequel checks', () => {
  const p = {'product-name':'Minecraft: Story Mode Complete Adventure','console-name':'Xbox 360'};
  assert.equal(invoke('floorEbaySearchQuery', p), 'Minecraft Adventure 360');
  assert.equal(invoke('floorShortQuery', p, [0]), 'Minecraft 360');
  const check = title => invoke('floorSaleListingMismatch', {title}, p);
  for (const title of [
    'Telltale Games Minecraft Story Mode - The Complete Adventure for Xbox 360',
    'Minecraft Story Mode Telltale Games - The Complete Adventure Xbox 360',
    'Minecraft Story Mode The Complete Adventure Microsoft Xbox 360 EX+NM COMPLETE!',
    'Microsoft Minecraft Story Mode Complete Adventure Xbox 360 E10+ Complete',
    'Microsoft Minecraft: Story Mode - The Complete Adventure Edition Xbox 360',
    'Minecraft: Story Mode The Complete Adventure Xbox 360 Complete Edition',
    'Minecraft Story Mode Complete Adventure XB360 CIB',
    'Minecraft Story Mode Complete Adventure 360 CIB',
    'Xbox 360 Minecraft Story Mode The Complete Adventure Episodes 1-8 Game'
  ]) assert.equal(check(title), null, title);
  for (const title of [
    'Minecraft Story Mode Xbox 360', 'Minecraft Story Mode Season Pass Xbox 360',
    'Minecraft Story Mode Complete Adventure Xbox One', 'Minecraft Adventure 360',
    'Minecraft Story Mode The Complete Adventure Xbox 360 Episodes 1-5',
    'Minecraft Story Mode The Complete Adventure Xbox 360 Special Edition',
    'Xbox 360 Minecraft Story Mode The Complete Adventure & Season 2',
    'Minecraft Story Mode The Complete Adventure Xbox 360 Game Season Two',
    'Minecraft Story Mode Complete Adventure Xbox 360 Game Season Pass'
  ]) assert.ok(check(title), title);
  const wolf = {'product-name':'The Wolf Among Us','console-name':'Playstation 3'};
  assert.equal(invoke('floorSaleListingMismatch',{title:'Telltale Games The Wolf Among Us PS3 CIB'},wolf),null);
  assert.ok(invoke('floorSaleListingMismatch',{title:'Telltale Games The Wolf Among Us Complete Edition PS3'},wolf));
  const subtitle = {'product-name':'Naruto: Ultimate Ninja Storm Connections','console-name':'Playstation 4'};
  assert.equal(invoke('floorEbaySearchQuery', subtitle), 'Naruto Connections PS4');
  const long = {'product-name':'Naruto: Ultimate Ninja Storm 4 Road to Boruto','console-name':'Xbox 360'};
  assert.match(invoke('floorEbaySearchQuery',long), /Storm 4 Road to Boruto 360$/);
});
test('PS1 long-box sales stay with the selected packaging across full and quick pricing', () => {
  const p = { id:'4924', 'product-name':'WWF Wrestlemania The Arcade Game', 'console-name':'Playstation', 'cib-price':2699 };
  const long = { ...p, id:'38504', 'product-name':p['product-name'] + ' [Long Box]' };
  const sales = [
    { price:7999, title:p['product-name'] + ' Long Box PS1 Registration Complete CIB Tested' },
    { price:6997, title:p['product-name'] + ' Long Box PS1 + Registration Card Complete' },
    { price:6269, title:p['product-name'] + ' PS1 Longbox PlayStation 1 CIB Complete' },
    { price:6136, title:p['product-name'] + ' PS1 Long-box PlayStation 1 Complete - Mint Disc' },
    { price:3000, title:p['product-name'] + ' PS1 CIB' },
  ];
  for (const sale of sales.slice(0, 4)) {
    assert.match(invoke('floorSaleListingMismatch', sale, p, sale.title, true), /long box/);
  }
  const cur = { product:p, condition:'cib', sales:{ cib:sales }, quickSales:{ sales:{ cib:sales } } };
  assert.equal(invoke('floorQuickSales', cur, true).find(s => !s.exclusion).price, 3000);
  assert.equal(invoke('floorSales', cur, true).find(s => !s.odd && !s.mismatch).price, 3000);
  assert.match(invoke('floorSaleListingMismatch', { ...sales[4], sourcePcName:long['product-name'] }, p), /long box/);
  assert.equal(invoke('floorSaleListingMismatch', sales[0], long), null);
  assert.ok(invoke('floorOdd', {title:p['product-name'] + ' PS1 missing original long box'}, 'cib', null, long));
  assert.match(invoke('floorSaleListingMismatch', sales[4], long, sales[4].title, true), /unconfirmed/);
  const doom = { ...p, 'product-name':'Doom' };
  assert.equal(invoke('floorListingMismatch','Doom PS1 CIB',doom),null);
  assert.match(invoke('floorListingMismatch','Long Case Doom PS1 CIB',doom),/long box/);
  assert.equal(invoke('floorListingMismatch','Longbox Doom PS1 CIB',{ ...doom,'product-name':'Doom [Long Box]' }),null);
  assert.ok(invoke('floorListingMismatch','Doom PS1 Longbox Greatest Hits',{ ...doom,'product-name':'Doom [Long Box]' }));
  for (const game of [p, doom]) {
    const cur = { product:{ ...game, hasLongBoxEdition:true }, condition:'cib', amazon:{ found:true, title:game['product-name'] + ' PS1',
      asin:'B000000001', lowest:7274, amazonIdentity:{ decision:'match', ps1Case:'long_box' } } };
    assert.match(invoke('floorAmazonMismatch',cur),/long box/);
    assert.equal(invoke('floorAmazonLowest',cur),null);
    cur.amazon.amazonIdentity = { decision:'match' };
    assert.match(invoke('floorAmazonMismatch',cur),/case format unconfirmed/);
    cur.amazon.amazonIdentity.ps1Case = 'jewel_case';
    assert.equal(invoke('floorAmazonMismatch',cur),null);
    cur.product['product-name'] += ' [Long Box]';
    assert.match(invoke('floorAmazonMismatch',cur),/jewel case/);
    cur.amazon.amazonIdentity.ps1Case = 'long_box';
    assert.equal(invoke('floorAmazonMismatch',cur),null);
  }
});
test('Lunar collector audit recognizes spelling and factory contents but keeps incomplete and extra-item exclusions', () => {
  const p = {id:'45141','product-name':"Lunar 2 Eternal Blue Complete [Collector's Edition]",'console-name':'Playstation','cib-price':19948};
  const accepted = [
    'PlayStation Lunar 2 Eternal Blue Complete Collectors Edition PS1 2000 Vintage',
    "Lunar 2: Eternal Blue Complete PS1 2000 collector's Ed. W/ Pendant Standees CIB",
    'Lunar 2: Eternal Blue Complete Collector’s Edition PS1, Pendant Included',
    'Lunar 2 Eternal Blue Complete PS1 Collector’s Edition Big Box Omake 4 Discs',
    "Lunar 2: Eternal Blue Complete Collector's Box (PS1, 2000)",
    'Lunar 2 Eternal Blue Complete (PlayStation 1, PS1) w/ Pendant - CIB - Mint Discs',
    'Lunar 2 Eternal Blue Complete PS1 CIB Complete in Box 2000 with Pendant',
    'Lunar 2 Eternal Blue Complete CIB w pendant, map, book figurines soundtrack MINT',
    'Lunar 2 Eternal Blue Complete CIB w/pendant, map, book, figurines, soundtrack',
    'Lunar 2: Eternal Blue Complete (PS1) ☆100% Complete☆ (Pendant, Map, Book, Sndtk)',
    "Lunar 2 Eternal Blue Complete Collector's Edition PS1 & ALL PARTS Excellent Cond.",
    'Lunar 2 Eternal Blue Complete PS1 with Pendant and Hardcover Manual',
  ];
  for (const title of accepted) {
    assert.equal(invoke('floorListingMismatch',title,p),null,title);
    assert.equal(invoke('floorOdd',{title},'cib',null,p),false,title);
  }
  for (const suffix of ['No Pendant','Missing Disc1','without map','standees missing','No Outer Box','Missing Game Disc','No Amulet']) {
    assert.equal(invoke('floorOdd',{title:`Lunar 2 Eternal Blue Complete Collectors Edition PS1 ${suffix}`,cibUsedEvidence:true},'cib',null,p),true,suffix);
  }
  assert.equal(invoke('floorEbaySearchQuery',p),'Lunar 2 Eternal Blue PS1');
  const rows = accepted.map((title,i)=>({title,price:30000-i*1000}));
  rows.push({title:"Lunar 2 Eternal Blue Complete Collector's Edition PS1 No Pendant",price:50000});
  const result = invoke('floorResult',{product:p,condition:'cib',sales:{cib:rows}});
  assert.equal(result.r.price,30000,'Recovered comparable evidence sets the price; incomplete higher sales cannot');
  for (const title of [
    'Lunar 2 Eternal Blue Complete PS1 CIB',
    'Lunar 2: Eternal Blue Complete PlayStation 1, 2000 & ALL PARTS Excellent Cond.',
    'Lunar 2 Eternal Blue Complete (PS1) w/ Pendant - CIB With Hard Strategy Guide',
    'Lunar 2 Eternal Blue Complete PS1 with Pendant + Hardcover Strategy Guide',
    "Lunar 2 Eternal Blue Complete Collector's Edition PS1 + Official Strategy Guide",
    "Lunar 2 Eternal Blue Complete Collector's Edition PS1 + Lunar Silver Star Story",
    "Lunar 2 Eternal Blue Complete Collector's Edition Sega Saturn",
    "Lunar 2 Eternal Blue Complete Collector's Edition PS1 PAL",
    "Lunar 2 Eternal Blue Complete Collector's Edition PS1 Pendant Only",
    "Lunar 2 Eternal Blue Complete Collector's Edition PS1 Disc1 Only",
  ]) assert.ok(invoke('floorListingMismatch',title,p) || invoke('floorOdd',{title},'cib',null,p),title);
});
test('Lunar photo audits recover exact collector listings without bypassing sold or condition checks', () => {
  const p = {id:'45141','product-name':"Lunar 2 Eternal Blue Complete [Collector's Edition]",'console-name':'Playstation','cib-price':19948};
  const rows = [
    {title:'Lunar 2: Eternal Blue Complete CiB (PlayStation 1, 2000)',url:'https://www.ebay.com/itm/960102474559?nordt=true',price:24999},
    {title:'Lunar 2: Eternal Blue Complete (Sony PlayStation 2000) Complete In Box Tested',url:'https://www.ebay.com/itm/158302226948',price:20000},
  ];
  for (const sale of rows) {
    const id = sale.url.match(/itm\/(\d+)/)[1];
    assert.equal(invoke('floorSaleListingMismatch',sale,p),null);
    assert.match(invoke('floorListingMismatch',sale.title,p),/contents unconfirmed/,'Unaudited titles still require contents evidence');
    assert.ok(invoke('floorSaleListingMismatch',{...sale,url:'https://www.ebay.com/itm/111111111111'},p),'Another listing cannot inherit a photo review');
    assert.ok(invoke('floorSaleListingMismatch',sale,p,`${sale.title} No Pendant`),'Changed titles cannot inherit a photo review');
    assert.ok(invoke('floorSaleListingMismatch',sale,{...p,'console-name':'Sega Saturn'}),'Audit cannot cross platforms');
    for (const state of ['ended','offer']) {
      const evidence = invoke('floorEbayResult',sale,p,{id,title:sale.title,state,price:sale.price,confirmedUnsold:true},'cib');
      assert.equal(evidence.state,state,'Contents evidence does not promote ended/offer to sold');
      const filtered = invoke('floorSales',{product:p,condition:'cib',sales:{cib:[sale]},ebayChecks:{results:{[id]:evidence}}});
      assert.equal(filtered[0].odd,true,'Known non-price evidence remains excluded');
    }
  }
});

test('named editions retain discovery terms and publisher credits preserve the exact game', () => {
  const sith = {'product-name':'Star Wars: The Force Unleashed [Ultimate Sith Edition]', 'console-name':'Xbox 360'};
  assert.equal(invoke('floorEbaySearchQuery',sith),'Force Unleashed Sith 360');
  const title = 'Star Wars The Force Unleashed Ultimate Sith Edition Xbox 360';
  for (const sale of ['LucasArts '+title+' CIB', 'Xbox 360 Star Wars: The Force Unleashed [Ultimate Sith Edition] With Cards'])
    assert.equal(invoke('floorListingMismatch',sale,sith), null, sale);
  for (const sale of ['LucasArts Star Wars The Force Unleashed Xbox 360 CIB', title+' PAL', 'LucasArts '+title+' + Force Unleashed 2'])
    assert.ok(invoke('floorListingMismatch',sale,sith),sale);
  const game = {'product-name':'Thrillville', 'console-name':'Playstation 2'};
  assert.equal(invoke('floorListingMismatch','LucasArts Thrillville PS2 CIB',game),null);
  assert.ok(invoke('floorListingMismatch','LucasArts Thrillville Off the Rails PS2 CIB',game));
});

test('short eBay discovery queries retain full matching and recognize the original Xbox Scarface name', () => {
  const p={'product-name':'Scarface the World is Yours','console-name':'Xbox','cib-price':3500};
  assert.equal(invoke('floorEbaySearchQuery',p),'Scarface Xbox');
  for (const title of ['Scarface Xbox CIB','Scarface - Microsoft Xbox - Complete Tested','Scarface: The World Is Yours Xbox CIB'])
    assert.equal(invoke('floorListingMismatch',title,p),null,title);
  for (const title of ['Scarface Money Power Respect PSP','Scarface Xbox 360','Scarface Xbox + Halo 2',
    'Scarface Xbox with Strategy Guide','Scarface Xbox PAL','Scarface 2 Xbox'])
    assert.ok(invoke('floorListingMismatch',title,p),title);
  assert.equal(invoke('floorEbaySearchQuery',{'product-name':'The Evil Within [Fighting Chance Pack]','console-name':'Xbox One'}),'Evil Within Xbox One');
  const metal={'product-name':'Metal Gear Solid 3: Snake Eater','console-name':'Playstation 2'};
  assert.equal(invoke('floorEbaySearchQuery',metal),'Metal Gear Solid 3 PS2');
  assert.ok(invoke('floorListingMismatch','Metal Gear Solid 2 PS2',metal));
  const skyrim={'product-name':'Elder Scrolls V: Skyrim [Special Edition]','console-name':'Playstation 4'};
  assert.equal(invoke('floorEbaySearchQuery',skyrim),'Elder Scrolls V PS4');
  assert.ok(invoke('floorListingMismatch','Elder Scrolls V Skyrim Special Edition Steelbook PS4',skyrim));
  assert.equal(invoke('floorEbaySearchQuery',{'product-name':'Halo: Reach','console-name':'Xbox 360'}),'Halo Reach 360');
});

test('standard PSP Liberty City Stories excludes the unpatched UMD but retains normal black labels', () => {
  const p = {'product-name':'Grand Theft Auto Liberty City Stories','console-name':'PSP','cib-price':3235};
  const name = p['product-name'] + ' PSP';
  for (const suffix of ['2005 CIB Unpatched V1.05 Black Label','CIB v1.05','Un-patched CIB','Version 1.05']) {
    for (const reviewed of [false,true]) assert.match(invoke('floorListingMismatch', name+' '+suffix,p,'',reviewed),/disc revision/);
  }
  for (const suffix of ['Black Label CIB Complete Map Manual','2005 CIB','Case Manual & Map and game - PSP complete'])
    assert.equal(invoke('floorListingMismatch',name+' '+suffix,p),null);
  const cur = {product:p,condition:'cib',quickSales:{sales:{cib:[
    {title:name+' Unpatched V1.05 Black Label',price:8570},{title:name+' Black Label CIB Complete Map Manual',price:6499}]}}};
  assert.deepEqual(Array.from(invoke('floorQuickSales',cur).filter(row=>!row.odd),row=>row.price),[6499]);
  const sold = (id, title, price, shipping) => ({id, title, price, shipping, url:'https://www.ebay.com/itm/'+id,
    state:'sold', conditionText:'New (Other)', date:new Date().toISOString().slice(0,10)});
  const direct = [sold('147695262232',name+' 2005 CIB Unpatched V1.05 Black Label',7999,571),
    sold('158365858173',p['product-name']+' Case Manual & Map and game - PSP complete',6000,681),
    sold('267808804130',name+' Black Label CIB Complete Map Manual',6499,0)];
  const scan = {product:p,condition:'cib',sales:{cib:[]},amazon:{found:false},directEbay:{result:{state:'ready',sales:direct}},
    ebayChecks:{results:Object.fromEntries(direct.map(s=>[s.id,invoke('floorEbayResult',s,p,s,'cib')]))}};
  const result = invoke('floorResult',scan);
  assert.equal(result.b.sale.price,6681);
  assert.equal(result.r.price,6500);
});

test('Brawl ESRB metadata retains the game while conflicting listings stay excluded', () => {
  const p={'product-name':'Super Smash Bros. Brawl','console-name':'Wii','cib-price':1964};
  const title='Super Smash Bros. Brawl Nintendo Wii T - Teen CIB Manual Included, Tested';
  assert.equal(invoke('floorListingMismatch',title,p),null);
  assert.equal(invoke('floorOdd',{title},'cib',null,p),false);
  for (const bad of [title+' PAL',title+' + Mario Kart',title+' with Strategy Guide',
    'Super Smash Bros. Melee Gamecube T - Teen', 'Super Smash Bros Wii U T - Teen',
    title+' Factory Sealed',title+' Case Only'])
    assert.ok(invoke('floorListingMismatch',bad,p) || invoke('floorOdd',{title:bad},'cib',null,p),bad);
});

test('Deadpool Xbox 360 publisher and rating metadata do not exclude matching copies', () => {
  const p={'product-name':'Deadpool','console-name':'Xbox 360','cib-price':4450};
  const accepted=[
    'Deadpool Xbox 360 Marvel Activision Complete w/ Insert (box damage) game mint',
    'CIB Activision Deadpool M Rated Xbox 360 NTSC-U/C Action & Adventure',
    'Deadpool (M) - Microsoft Xbox 360 Tested Works CIB Clean Disc',
    'Marvel Deadpool Microsoft Xbox 360 CIB Complete w/Manual 2013 Activision',
    'Deadpool Xbox 360 Activision 2013 M Rated NTSC-U/C Complete w/ Case Manual',
    'CIB Activision Deadpool M Rated Xbox 360 Action & Adventure (Tested and Working)',
    'Activision Deadpool Xbox 360 2013 NTSC-U/C M (Mature) Manual Included',
  ];
  for (const title of accepted) {
    assert.equal(invoke('floorListingMismatch',title,p),null,title);
    assert.equal(invoke('floorOdd',{title},'cib',null,p),false,title);
  }
  for (const title of ['Marvel Deadpool Xbox One Activision','Activision Deadpool PS3',
    'Marvel Deadpool Xbox 360 PAL','Deadpool 2 Xbox 360 Activision',
    'Marvel Deadpool Xbox 360 + Wolverine','Deadpool Xbox 360 with Strategy Guide',
    'Deadpool Xbox 360 Marvel Activision Untested','Deadpool Xbox 360 Marvel Case Only',
    'Deadpool Xbox 360 Marvel Factory Sealed'])
    assert.ok(invoke('floorListingMismatch',title,p) || invoke('floorOdd',{title},'cib',null,p),title);
  const sales=accepted.map((title,i)=>({title,price:4501-i*100}));
  assert.equal(invoke('floorSales',{product:p,condition:'cib',sales:{cib:sales}}).filter(s=>!s.odd).length,7);
});

test('Vanguard publisher credit preserves matching while guides and unrelated products stay excluded', () => {
  const p = {'product-name':'Vanguard Bandits','console-name':'Playstation','cib-price':24092};
  for (const title of [
    'Working Designs Vanguard Bandits PlayStation 1 Manual Included Role Playing',
    'Working Designs Vanguard Bandits PS1 Manual Included Tactical RPG T NTSC 2000',
    'Working Designs Vanguard Bandits Sony PlayStation 1 Manual NTSC-U/C',
  ]) assert.equal(invoke('floorListingMismatch',title,p),null,title);
  for (const title of [
    'Working Designs Vanguard Bandits (Sony PlayStation 1) T Guide Manual',
    'Working Designs Vanguard Bandits PS1 with Strategy Guide',
    'Working Designs Vanguard Bandits PS1 + Lunar Silver Star Story',
    'Working Designs Vanguard Bandits Sega Saturn',
    'Working Designs Vanguard Bandits PS1 PAL',
  ]) assert.ok(invoke('floorListingMismatch',title,p),title);
});

test('Extra assorted games or multiple extra platforms cannot establish a single game sale', () => {
  for (const [name, system, loose, extra] of [
    ['The Simpsons Hit and Run','Gamecube','The Simpsons Hit & Run - Nintendo GameCube - Disc Only','plus assorted Xbox, Wii'],
    ['Golden Compass','PSP','Golden Compass PSP UMD only','+ assorted DS, GBA games'],
    ['Gran Turismo 3','Playstation 2','Gran Turismo 3 PS2 disc only','with assorted games'],
  ]) {
    const product = {'product-name':name,'console-name':system};
    const looseRows = [loose,loose+' '+extra].map(title=>({title,price:1000}));
    const cur = {product,condition:'loose',sales:{loose:looseRows},quickSales:{sales:{loose:looseRows}}};
    for (const path of ['floorSales','floorQuickSales']) {
      const result = invoke(path,cur);
      assert.ok(!result[0].odd,path+' '+loose);
      assert.ok(result[1].odd,path+' '+extra);
    }
    assert.ok(invoke('floorSaleListingMismatch',looseRows[1],product,looseRows[1].title,true));
    assert.equal(invoke('floorGameMediaMismatch',loose+' with assorted scratches',product) || null,null);
  }
});

test('Luigi audit excludes game-themed skins and Mario Maker bundle before outlier pricing', () => {
  const p={id:'65419','product-name':"Luigi's Mansion 3",'console-name':'Nintendo Switch','release-date':'2019-10-31','loose-price':2924,'gamestop-price':3499};
  const bundle='Luigi’s Mansion 3 & Super Mario Maker 2 - Nintendo Switch Cartridge Only';
  for(const title of [bundle,"Luigi's Mansion 3 and Super Mario Maker 2 Nintendo Switch",
    "Super Mario Maker 2 & Luigi's Mansion 3 Nintendo Switch",
    "Luigi's Mansion 3 Game Skin for Nintendo Switch Lite Console",
    "Luigi's Mansion 3 Vinyl Decal Nintendo Switch",
    "Luigi's Mansion 3 Protective Case Nintendo Switch",
    "Luigi's Mansion 3 Screen Protector Nintendo Switch"]) {
    assert.ok(invoke('floorListingMismatch',title,p),title);
  }
  for(const title of ["Luigi's Mansion 3 Nintendo Switch Cartridge Only",
    "Luigi's Mansion 3 Nintendo Switch Tested & Working",
    "Luigi's Mansion 3 Nintendo Switch with Original Case & Manual"]) {
    assert.equal(invoke('floorListingMismatch',title,p),null,title);
  }
  assert.equal(invoke('floorListingMismatch','Skins Game Super Nintendo',{'product-name':'Skins Game','console-name':'Super Nintendo'}),null,'A game title containing Skins is still a game');
  const titles=[bundle,"Luigi's Mansion 3 (Nintendo Switch)Cartridge Only Tested & Working 1 YR Warranty",
    ...Array(4).fill("Luigi's Mansion 3 Nintendo Switch Game Cartridge Only")];
  const prices=[6750,5500,2999,2900,2899,2874];
  const cur={product:p,condition:'loose',sales:{loose:titles.map((title,i)=>({title,price:prices[i]}))}};
  const sales=invoke('floorSales',cur);
  assert.ok(sales.find(s=>s.price===6750).odd,'Bundle is invalid even when its sale price was real');
  assert.ok(sales.find(s=>s.price===5500).outlier,'Removing the bundle exposes the isolated high cartridge sale');
  assert.equal(invoke('floorResult',cur).r.price,3500,'Existing GameStop floor and rounding remain');
});
test('FFIX audit retains publisher and registration wording but excludes guide bundles and other releases', () => {
  const p = {'product-name':'Final Fantasy IX','console-name':'Playstation','cib-price':3495};
  for (const title of [
    'Squaresoft Final Fantasy IX (PS1, 2000) - Complete',
    'SquareSoft Final Fantasy IX (Sony PlayStation 1 PS1) Complete CIB 4-Disc Manual',
    'Final Fantasy IX RPG FF9 for PS1 Playstation 1',
    'Final Fantasy IX (PlayStation, PS1) Complete w/Manual + Reg Free Shipping',
    'Final Fantasy IX (Sony PlayStation 1, 2000) Complete CIB + Reg Tested Working',
  ]) assert.equal(invoke('floorListingMismatch',title,p),null,title);
  for (const title of [
    'Final Fantasy IX Black Label for PS1 With Official Strategy Guide - CLEAN!',
    'Final Fantasy IX PS1 + Original Strategy Guide',
    'Final Fantasy IX PS1 + Reg + Final Fantasy VIII',
    'Final Fantasy VIII PS1 RPG FF8',
    'Final Fantasy IX PS1 Greatest Hits CIB',
    'Final Fantasy IX PS1 PAL CIB',
  ]) assert.ok(invoke('floorListingMismatch',title,p),title);
  const special = {...p,'product-name':'Final Fantasy IX [Special Edition]'};
  assert.ok(invoke('floorListingMismatch','Final Fantasy IX Special Edition PS1 with Official Strategy Guide',special));
  assert.equal(invoke('floorOdd',{title:'Squaresoft Final Fantasy IX PS1 factory sealed'},'cib',null,p),true);
});
test('PS4 Walking Dead GOTY accepts its first-season retail name, not other seasons or bundles', () => {
  const p = {'product-name':'The Walking Dead [Game of the Year]','console-name':'Playstation 4'};
  for (const title of [
    'The Walking Dead: The Complete First Season Plus 400 Days (PS4)',
    'The Walking Dead: Season 1 Plus 400 Days (Sony PlayStation 4, 2013) PS4 Game',
    'The Walking Dead The Complete First Season - Sony Playstation 4 PS4 Complete CIB',
    'The Walking Dead: The Complete First Season Plus 400 Days (PS4) 1 Year Warranty',
    'The Walking Dead Game of the Year PS4 CIB',
  ]) assert.equal(invoke('floorListingMismatch',title,p),null,title);
  for (const title of [
    'The Walking Dead The Complete Second Season PS4',
    'The Walking Dead The Complete First Season Plus 400 Days PS4 and Season 2',
    'The Walking Dead The Complete First Season Plus 400 Days Xbox One',
    'The Walking Dead The Complete First Season Plus 400 Days PS4 PAL Italian',
    'The Walking Dead Definitive Series PS4',
    'The Walking Dead Collection PS4',
  ]) assert.ok(invoke('floorListingMismatch',title,p),title);
  assert.ok(invoke('floorListingMismatch','The Walking Dead Complete First Season PS3',{...p,'console-name':'Playstation 3'}));
});
test('PS4 Mass Effect Legendary Edition excludes optional SteelBook sales', () => {
  const product = { 'product-name': 'Mass Effect Legendary Edition', 'console-name': 'Playstation 4' };
  for (const title of [
    'Mass Effect Legendary Edition PS4 with Steelbook',
    'Mass Effect Legendary Edition Steelbook & Game (PlayStation 4 PS4) COMPLETE CIB',
    'Mass Effect Legendary Edition PlayStation 4, 2021, Complete in Box Steel Book',
    'Mass Effect Legendary Edition PS4 Steel-Book CIB',
  ]) assert.equal(invoke('floorListingMismatch', title, product), 'Different steelbook edition', title);
  assert.equal(invoke('floorListingMismatch', 'Mass Effect Legendary Edition PS4 PlayStation 4 CIB Complete In Box!', product), null);
  assert.equal(invoke('floorListingMismatch', 'Mass Effect Legendary Edition PS4 Steelbook CIB',
    { ...product, 'product-name': 'Mass Effect Legendary Edition [Steelbook Edition]' }), null);
});
test('Skyrim Special Edition does not imply a steelbook', () => {
  const p = {'product-name':'Elder Scrolls V: Skyrim [Special Edition]','console-name':'Playstation 4'};
  for (const title of ["Elder Scrolls V: Skyrim -- Special Edition Steelbook (Sony PlayStation 4, 2016)",
    'The Elder Scrolls V Skyrim Special Edition PS4 Steelbook CIB Complete Manual RPG'])
    assert.equal(invoke('floorListingMismatch',title,p),'Different steelbook edition');
  assert.equal(invoke('floorListingMismatch','The Elder Scrolls V Skyrim Special Edition PS4 CIB',p),null);
  assert.equal(invoke('floorListingMismatch','The Elder Scrolls V Skyrim Special Edition Steelbook PS4 CIB',
    {...p,'product-name':'Elder Scrolls V Skyrim [Special Edition Steelbook]'}),null);
});
const stockHeader = 'stock_code,item_name,category,item_type,condition,sub_condition,quantity,sell_price,pc_retail_loose_sell,pc_retail_cib_sell,pc_retail_new_sell';
const lineHeader = 'transaction_number,date_local,transaction_type,line_mode,item_name,category,item_type,condition,sub_condition,quantity,line_subtotal';
const txHeader = 'transaction_number,date_local,transaction_type,purchases_total,line_count';
// Matching/rounding fixtures do not invent a market value. Reference-based
// tests provide an explicit condition-specific PriceCharting value below.
const item = { 'release-date': '2010-01-01', 'product-name': 'Example Game', 'console-name': 'Playstation 4', 'retail-cib-sell': 1999, 'cib-price': null, 'gamestop-price': 0 };
const cur = (product = item, extra = {}) => {
  const result = { product, condition: 'cib', manualMissing: false, sales: { cib: [{ title: `${product['product-name']} complete`, price: 1999, date: '2026-10-01' }] }, pick: null, typed: null, ...extra };
  // Normal offer fixtures have a matching catalog title; explicit empty/null titles exercise missing evidence.
  if (result.amazon?.found) result.amazon = { title: product['product-name'], ...result.amazon,
    offers: result.amazon.offers?.map(o => ({ sub: result.condition === 'new' ? 'new' : result.condition === 'loose' ? 'good' : 'very_good', ...o })) };
  return result;
};

test('Shelf premiums preserve half cents before rounding to a shelf tier', () => {
  const game = {...item,'product-name':'Pokemon SoulSilver','console-name':'Nintendo DS','cib-price':41150};
  const result = invoke('floorResult',cur(game,{sales:{cib:[{title:'Pokemon SoulSilver Nintendo DS complete',price:41150}]}}));
  assert.equal(result.r.premiumBasis,46500);
  assert.equal(result.r.price,47000);
  assert.equal(invoke('floorPrice',41149,{premium:{pct:13}}).price,46000);
  assert.equal(invoke('floorPrice',24130,{premium:{pct:15}}).price,28000);
  assert.equal(invoke('floorPremiumBasis',1004,{pct:-12.5}),879);
  assert.equal(invoke('floorToyPrice',8850,{family:'amiibo',premium:{pct:13}}).premiumBasis,10001);
});
test('Small CIB samples explain a high sale without changing eligibility or accepting an unclear offer', () => {
  for (const name of ['Ratchet & Clank Going Commando','Jak and Daxter The Precursor Legacy']) {
    const game = {...item,'product-name':name,'console-name':'Playstation 2','cib-price':1597,'gamestop-price':999};
    const sample = prices => cur(game,{sales:{cib:prices.map(price=>({price,title:name+' PS2 CIB'}))},
      amazon:{found:false,rejected:[{title:name,aiDecision:'unclear',reason:'Cover <unclear>'}]}});
    const scan = sample([4850,1597,1499]);
    scan.sales.cib.push({price:4800,title:name+' PS2 Greatest Hits CIB'});
    const result = invoke('floorResult',scan);
    assert.equal(result.r.price,5000);
    assert.ok(result.b.ebayReview);
    assert.match(result.b.highSaleWarning,/48\.50.*3 eligible sales.*15\.97/);
    assert.equal(invoke('floorResult',sample([4850,1597,1499,1400])).r.price,1500);
    assert.ok(!invoke('floorResult',sample([4850,4700])).b.highSaleWarning);
    assert.ok(!invoke('floorResult',{...scan,typed:5000}).b.highSaleWarning);
    const previous = run('amazonSet');
    try {
      run('amazonSet = true');
      assert.match(invoke('floorAmazonHtml',scan,result.b),/Cover &lt;unclear&gt;/);
    } finally {run('amazonSet = '+previous);}
  }
});
test('trade game and box without manual is distinct, persists, and totals its component estimate', () => {
  const result = json(`(() => {
    const previousLines = trade.lines, previousCommit = commit, previousFlash = flash, previousHardware = hardware;
    try {
      trade.lines = []; hardware = []; commit = () => {}; flash = () => {};
      const product = {id:'no-manual-test','product-name':'Example Adventure','console-name':'Playstation 2',
        'loose-price':2000,'box-only-price':800,'manual-only-price':1000,'cib-price':4000,'new-price':6000,'retail-loose-buy':1200,'retail-cib-buy':2400,'retail-new-buy':3600};
      addPcProduct(product, 'cib'); addPcProduct(product, TRADE_NO_MANUAL); addPcProduct(product, TRADE_NO_MANUAL);
      const saved = JSON.parse(JSON.stringify(trade.lines));
      const line = {...saved.find(tradeNoManual)}, complete = saved.find(l => !tradeNoManual(l));
      const selected = conditionSelect(line), label = conditionLabel(line), items = tradeItems();
      const ref = tradePcValue(line), snap = tradePcSnapshot();
      setTradeCondition(line,'loose'); const loose = {...line};
      setTradeCondition(line,TRADE_NO_MANUAL); setTradeCondition(line,'new'); const sealed = {...line};
      setTradeCondition(line,TRADE_NO_MANUAL); setTradeCondition(line,'cib');
      return {saved,selected,label,items,ref,snap,loose,sealed,complete,reset:line,
        hardware:conditionSelect({source:'pc',category:'console',condition:'cib'}),
        floorConditions:GAME_CONDITIONS,buttonValue:basisPrice(product,TRADE_NO_MANUAL)};
    } finally { trade.lines=previousLines;commit=previousCommit;flash=previousFlash;hardware=previousHardware; }
  })()`);
  assert.equal(result.saved.length,2,'Complete and no-manual copies must not merge');
  assert.equal(result.saved.find(l=>l.manualMissing).qty,2,'Identical no-manual copies can merge');
  assert.equal(result.complete.qty,1);
  assert.equal(result.label,'Game + box, no manual');
  assert.match(result.selected, /value="no-manual" selected/);
  assert.ok(result.items.some(i=>i.condition===result.label),'Saved trade and receipt use the explicit label');
  assert.equal(result.ref,2800,'Component estimate is distinct from full CIB');
  assert.equal(result.snap.total,9600);
  assert.equal(result.snap.items.find(i=>i.condition===result.label).valuation,'loose-plus-box');
  for (const l of [result.loose,result.sealed,result.reset]) assert.equal(l.manualMissing,false,'Changing condition clears missing manual');
  assert.ok(!result.hardware.includes('no-manual'));
  assert.deepEqual(Object.keys(result.floorConditions),['loose','cib','new'],'Floor Pricing conditions are unaffected');
  assert.ok(result.buttonValue>0,'Search result can display the derived buying basis');
});

test('no-manual trade pricing uses game-specific components through the existing buying rule', () => {
  const line={source:'pc',category:'game',condition:'cib',manualMissing:true,name:'Example Adventure',platform:'Playstation 2',qty:1,
    prices:{'loose-price':2000,'box-only-price':800,'manual-only-price':1000,'cib-price':4000,'retail-cib-buy':2400},deductions:[]};
  const settings=json('clone(DEFAULT_SETTINGS)'); settings.guide.enabled=false;
  settings.rules.game={basis:'retail-buy',cashPct:50,creditPct:75};
  let p=invoke('priceLine',line,settings);
  assert.equal(p.base,1680); assert.equal(p.cash,840); assert.equal(p.credit,1260);
  assert.equal(invoke('priceLine',{...line,manualMissing:false},settings).base,2400);
  assert.equal(invoke('priceLine',{...line,condition:'loose'},settings).base,null,'No-manual flag cannot substitute for missing Loose buy price');
  const fallback={...line,prices:{...line.prices,'box-only-price':0}};
  assert.equal(invoke('tradeNoManualValue',fallback).method,'cib-minus-manual');
  assert.equal(invoke('priceLine',fallback,settings).base,2400);
  assert.equal(invoke('priceLine',fallback,settings).cash,200,'Full $10 manual cost comes off $12 CIB cash');
  const capped={...line,prices:{...line.prices,'box-only-price':5000}};
  assert.equal(invoke('tradeNoManualValue',capped).value,4000);
  assert.equal(invoke('priceLine',capped,settings).base,2400);
  for(const prices of [{...line.prices,'box-only-price':0,'manual-only-price':0},
    {...line.prices,'box-only-price':0,'manual-only-price':5000},{'loose-price':2000}]) {
    assert.equal(invoke('tradeNoManualValue',{...line,prices}),null);
    assert.equal(invoke('priceLine',{...line,prices},settings).cash,null,'Insufficient component evidence requires a price');
  }
  assert.equal(invoke('priceLine',{...line,category:'pokemon'},settings).base,2800,'Market-based categories use the estimate directly');
  assert.equal(invoke('priceLine',{...line,cashOverride:1000},settings).cash,1000,'Agreed cash still wins');
  assert.equal(invoke('priceLine',{...line,deductions:['broken-case']},settings).base,1680);
  assert.equal(invoke('priceLine',{...line,deductions:['broken-case']},settings).cash,690,'Existing damage deduction is applied once');
  const flatSettings=JSON.parse(JSON.stringify(settings)); flatSettings.guide.enabled=true;
  const sport={...line,name:'Madden NFL 16',prices:{...line.prices,'loose-price':500,'box-only-price':100,'cib-price':1000}};
  assert.equal(invoke('priceLine',sport,flatSettings).cash,25,'Boxed sports guide rule still has priority');
});

test('no-manual completion reserves full delivered cost, compares as-is, and preserves overrides', () => {
  const settings=json('clone(DEFAULT_SETTINGS)'); settings.guide.enabled=false;
  settings.rules.game={basis:'retail-buy',cashPct:50,creditPct:75};
  const line={source:'pc',category:'game',condition:'cib',manualMissing:true,name:'Example Adventure',platform:'Playstation 2',qty:1,
    prices:{'loose-price':1000,'box-only-price':500,'manual-only-price':800,'cib-price':8000,'retail-cib-buy':6000},deductions:[]};
  let p=invoke('priceLine',line,settings);
  assert.equal(p.cash,2200); assert.equal(p.credit,3300); assert.equal(p.noManual.method,'complete-copy');
  assert.equal(invoke('priceLine',{...line,deductions:['broken-case']},settings).cash,2050,'Damage deducted once before manual cost');
  p=invoke('priceLine',{...line,manualCost:1000},settings);
  assert.equal(p.cash,2000); assert.equal(p.noManual.costSource,'staff-delivered-cost');
  assert.equal(invoke('priceLine',{...line,manualCost:0},settings).cash,3000,'An on-hand free manual may cost zero');
  p=invoke('priceLine',{...line,manualCost:3500},settings);
  assert.equal(p.cash,562); assert.equal(p.noManual.method,'sell-as-is','Expensive manuals cannot wipe out viable as-is value');
  p=invoke('priceLine',{...line,manualCost:3500,prices:{...line.prices,'box-only-price':0}},settings);
  assert.equal(p.cash,null,'No completion budget or independent as-is evidence requires review');
  p=invoke('priceLine',{...line,prices:{...line.prices,'manual-only-price':0}},settings);
  assert.equal(p.cash,562); assert.equal(p.noManual.manualCost,null);
  assert.equal(invoke('priceLine',{...line,cashOverride:2500},settings).cash,2500);
  assert.equal(invoke('priceLine',{...line,creditBonus:100},settings).credit,4400);
  assert.equal(invoke('priceLine',{...line,override:2000},settings).cash,1000,'Typed item value remains explicit');
  const pending=invoke('priceLine',{...line,pending:true},settings); assert.equal(pending.cash,null);
  const missing={...line,prices:{'manual-only-price':800,'retail-cib-buy':6000}};
  assert.equal(invoke('priceLine',missing,settings).cash,2200,'Completion offer does not require box-only data');
  assert.equal(invoke('tradePcValue',missing),null,'No fabricated market reference from the cash offer');
  assert.equal(invoke('isPlain',{...line,manualCost:800}),false,'Quoted copies do not merge with automatic ones');
});

test('PriceCharting console buying values pay credit with cash divided by 1.2, preserving guide offers', () => {
  const settings=json('DEFAULT_SETTINGS');
  const line={id:'ps3-credit-test',source:'pc',name:'Playstation 3 System 60GB',platform:'Playstation 3',
    category:'console',condition:'cib',qty:1,deductions:[],prices:{
      'retail-loose-buy':19550,'retail-cib-buy':36660,'retail-new-buy':165000,
      'loose-price':35500,'cib-price':55500,'new-price':250000}};
  for(const [condition,value] of [['loose',19550],['cib',36660],['new',165000]]) {
    const p=invoke('priceLine',{...line,condition},settings);
    assert.equal(p.base,value); assert.equal(p.credit,value);
    assert.equal(p.cash,Math.floor(value/1.2+1e-9));
  }
  const guide={...line,source:'hw',hwId:'ps3-test-guide',hwPrices:{complete:20000,unit:15000,parts:2000}};
  for(const condition of ['cib','new']) {
    const p=invoke('priceLine',{...guide,condition},settings);
    assert.equal(p.credit,line.prices['retail-'+condition+'-buy']);
    assert.equal(p.cash,Math.floor(p.credit/1.2+1e-9));
  }
  for(const [condition,cash,credit] of [['complete',20000,24000],['unit',15000,18000],['parts',2000,2000]]) {
    const p=invoke('priceLine',{...guide,condition},settings);
    assert.equal(p.cash,cash);assert.equal(p.credit,credit,'fixed guide payouts stay unchanged');
  }
  const deducted=invoke('priceLine',{...line,deductions:['no-power']},settings);
  assert.equal(deducted.credit,35160);assert.equal(deducted.cash,29300);
  const typed=invoke('priceLine',{...line,cashOverride:30000},settings);
  assert.equal(typed.cash,30000);assert.equal(typed.credit,36000);
  const bonus=invoke('priceLine',{...line,creditBonus:30},settings);
  assert.equal(bonus.cash,30550);assert.equal(bonus.credit,39715);
  const override=invoke('priceLine',{...line,override:36000},settings);
  assert.equal(override.cash,30000);assert.equal(override.credit,36000);
  const parts=invoke('priceLine',{...line,condition:'parts'},settings);
  assert.equal(parts.cash,5325);assert.equal(parts.credit,5325);
  for(const extra of [{pending:true},{failed:true},{prices:{}}]) {
    const p=invoke('priceLine',{...line,...extra},settings);
    assert.equal(p.cash,null);assert.equal(p.credit,null);
  }
  // Restored open/held lines use the corrected rule; market totals are not payouts.
  const saved=run('trade.lines');
  try {
    context.ps3Line=JSON.parse(JSON.stringify({...line,qty:2}));run('trade.lines=[ps3Line]');
    assert.equal(run('tradeTotals().cash'),61100);
    assert.equal(run('tradeTotals().credit'),73300,'existing whole-dollar total rounding remains');
    assert.equal(run('tradeItems()[0].cash'),30550);
    assert.equal(run('tradeItems()[0].credit'),36660);
    assert.equal(invoke('tradePcValue',line),55500,'market value stays separate');
  } finally { context.savedLines=saved;run('trade.lines=savedLines'); }
});

test('PriceCharting handhelds use credit as the buying value, including restored and guide CIB/New lines', () => {
  const settings=json('DEFAULT_SETTINGS');
  const line={id:'handheld-credit-test',source:'pc',name:'New Nintendo 3DS XL Majora Special Edition',
    platform:'Nintendo 3DS',category:'handheld',condition:'cib',qty:1,deductions:[],prices:{
      'retail-loose-buy':24000,'retail-cib-buy':36660,'retail-new-buy':48000,
      'loose-price':40000,'cib-price':55500,'new-price':65000}};
  for(const [condition,value] of [['loose',24000],['cib',36660],['new',48000]]) {
    const p=invoke('priceLine',{...line,condition},settings);
    assert.equal(p.base,value);assert.equal(p.credit,value);
    assert.equal(p.cash,Math.floor(value/1.2+1e-9));
  }
  const guide={...line,source:'hw',hwId:'handheld-test-guide',hwPrices:{complete:20000,unit:15000,parts:2000}};
  for(const condition of ['cib','new']) {
    const p=invoke('priceLine',{...guide,condition},settings);
    assert.equal(p.credit,line.prices['retail-'+condition+'-buy']);
    assert.equal(p.cash,Math.floor(p.credit/1.2+1e-9));
  }
  for(const [condition,cash,credit] of [['complete',20000,24000],['unit',15000,18000],['parts',2000,2000]]) {
    const p=invoke('priceLine',{...guide,condition},settings);
    assert.equal(p.cash,cash);assert.equal(p.credit,credit,'fixed handheld guide payouts stay unchanged');
  }
  const parts=invoke('priceLine',{...line,condition:'parts'},settings);
  assert.equal(parts.cash,6000);assert.equal(parts.credit,6000);
  const typed=invoke('priceLine',{...line,cashOverride:30000},settings);
  assert.equal(typed.cash,30000);assert.equal(typed.credit,36000);
  const saved=run('trade.lines');
  try {
    context.handheldLine=JSON.parse(JSON.stringify(line));run('trade.lines=[handheldLine]');
    assert.equal(run('tradeItems()[0].cash'),30550);
    assert.equal(run('tradeItems()[0].credit'),36660);
    assert.equal(invoke('tradePcValue',line),55500,'market reference remains independent of the offer');
  } finally { context.savedLines=saved;run('trade.lines=savedLines'); }
});

test('PriceCharting accessories use credit buying values while guide cash minimums and exceptions survive', () => {
  const settings=json('DEFAULT_SETTINGS');
  const line={id:'accessory-credit-test',source:'pc',name:'Xbox One Elite Wireless Controller',
    platform:'Xbox One',category:'accessory',condition:'cib',qty:1,deductions:[],prices:{
      'retail-loose-buy':3600,'retail-cib-buy':4800,'retail-new-buy':6000,
      'loose-price':6000,'cib-price':8000,'new-price':10000}};
  for(const name of [line.name,'Xbox 360 Wireless Network Adapter','Nintendo GameCube Memory Card','Disney Infinity Portal']) {
    assert.equal(invoke('guessCategory',name),'accessory');
    for(const [condition,value] of [['loose',3600],['cib',4800],['new',6000]]) {
      const p=invoke('priceLine',{...line,name,condition},settings);
      assert.equal(p.base,value);assert.equal(p.credit,value);assert.equal(p.cash,value/1.2);
    }
  }
  const guide={...line,source:'hw',hwId:'accessory-test-guide',hwPrices:{unit:2000,parts:500}};
  for(const [condition,cash,credit] of [['unit',2000,2400],['thirdparty',400,480],['parts',500,500],['cib',4000,4800],['new',5000,6000]]) {
    const p=invoke('priceLine',{...guide,condition},settings);
    assert.equal(p.cash,cash,condition);assert.equal(p.credit,credit,condition);
  }
  for(const prices of [{},{'retail-cib-buy':1800,'retail-new-buy':2000}]) {
    const cib=invoke('priceLine',{...guide,prices,condition:'cib'},settings);
    assert.equal(cib.cash,2200);assert.equal(cib.credit,2640,'Working cash +10% minimum preserved');
    const sealed=invoke('priceLine',{...guide,prices,condition:'new'},settings);
    assert.equal(sealed.cash,2420);assert.equal(sealed.credit,2904,'New remains CIB +10%');
  }
  const newFloor=invoke('priceLine',{...guide,condition:'new',prices:{'retail-cib-buy':4800,'retail-new-buy':4000}},settings);
  assert.equal(newFloor.cash,4400);assert.equal(newFloor.credit,5280,'higher PC CIB value also raises New minimum');
  const parts=invoke('priceLine',{...line,condition:'parts'},settings);
  assert.equal(parts.cash,900);assert.equal(parts.credit,900);
  const flat=invoke('priceLine',{...line,name:'Logitech G29 Steering Wheel'},settings);
  assert.equal(flat.cash,500);assert.equal(flat.credit,500,'fixed wheel exception wins');
  const typed=invoke('priceLine',{...line,cashOverride:3000},settings);
  assert.equal(typed.cash,3000);assert.equal(typed.credit,3600);
  const bonus=invoke('priceLine',{...line,creditBonus:30},settings);
  assert.equal(bonus.cash,4000);assert.equal(bonus.credit,5200);
  const deducted=invoke('priceLine',{...line,deductions:['no-power']},settings);
  assert.equal(deducted.cash,2750);assert.equal(deducted.credit,3300);
  for(const extra of [{pending:true},{failed:true},{prices:{}}]) {
    const p=invoke('priceLine',{...line,...extra},settings);
    assert.equal(p.cash,null);assert.equal(p.credit,null);
  }
  const saved=run('trade.lines');
  try {
    context.accessoryLine=JSON.parse(JSON.stringify({...line,qty:2}));run('trade.lines=[accessoryLine]');
    assert.equal(run('tradeTotals().cash'),8000);assert.equal(run('tradeTotals().credit'),9600);
    assert.equal(run('tradeItems()[0].cash'),4000);assert.equal(run('tradeItems()[0].credit'),4800);
    assert.equal(invoke('tradePcValue',line),8000,'market reference remains unchanged');
  } finally { context.savedLines=saved;run('trade.lines=savedLines'); }
});

test('every trade category separates PC credit from cash while explicit guide and flat payouts stay intact', () => {
  // Exercise persisted settings too: the old Other 100/100 setting must not
  // turn a PC credit quote back into cash, or change manually entered offers.
  const settings=invoke('mergeSettings',json('DEFAULT_SETTINGS'));
  const line={id:'category-audit',source:'pc',name:'Example Adventure',platform:'Nintendo DS',
    category:'other',condition:'cib',qty:1,deductions:[],prices:{
      'retail-loose-buy':12000,'retail-cib-buy':12000,'retail-new-buy':12000,
      'loose-price':20000,'cib-price':20000,'new-price':20000}};
  const expected={game:[8400,12600],pokemon:[10000,15000],console:[10000,12000],
    handheld:[10000,12000],accessory:[10000,12000],other:[10000,12000]};
  assert.deepEqual(Object.keys(expected),Object.keys(json('CATEGORIES')),'cover every selectable category');
  for(const [category,[cash,credit]] of Object.entries(expected)) {
    for(const condition of ['loose','cib','new']) {
      const p=invoke('priceLine',{...line,category,condition},settings);
      assert.equal(p.cash,cash,category+' '+condition);assert.equal(p.credit,credit,category+' '+condition);
    }
  }
  const guide={...line,source:'hw',hwId:'other-audit',hwPrices:{complete:10000,unit:8000,parts:1000}};
  for(const condition of ['cib','new']) {
    const p=invoke('priceLine',{...guide,condition},settings);
    assert.equal(p.cash,10000);assert.equal(p.credit,12000);
  }
  for(const [condition,value] of [['complete',10000],['unit',8000],['parts',1000]]) {
    const p=invoke('priceLine',{...guide,condition},settings);
    assert.equal(p.cash,value);assert.equal(p.credit,value,'Other guide retains its explicit flat payout');
  }
  for(const extra of [{source:'custom',cashOverride:5000},{source:'bulk',bulkTotal:5000}]) {
    const p=invoke('priceLine',{...line,...extra},settings);
    assert.equal(p.cash,5000);assert.equal(p.credit,5000);
  }
  const override=invoke('priceLine',{...line,cashOverride:5000},settings);
  assert.equal(override.cash,5000);assert.equal(override.credit,6000);
  const parts=invoke('priceLine',{...line,condition:'parts'},settings);
  assert.equal(parts.cash,3000);assert.equal(parts.credit,3000);
  const saved=run('trade.lines');
  try {
    context.otherAuditLine=JSON.parse(JSON.stringify(line));run('trade.lines=[otherAuditLine]');
    assert.equal(run('tradeItems()[0].cash'),10000);assert.equal(run('tradeItems()[0].credit'),12000);
    assert.equal(invoke('tradePcValue',line),20000);
  } finally { context.savedLines=saved;run('trade.lines=savedLines'); }
});

test('hyphenated game counts reject console bundles across sources without excluding normal console equipment', () => {
  const p={'product-name':'Atari 5200 Console','console-name':'Atari 5200',genre:'Systems','loose-price':10000};
  const wrong=[
    'Atari 5200 Console 4 Port w/ Power Adapter/Switch /2 joysticks, 8-games, Manuals',
    'ATARI 5200 SUPER SYSTEM w/ POWER ADAPTER/SWITCH /2 JOYSTICKS, 5-GAMES, MANUALS',
    'Atari 5200 Console with eight-games and manuals',
    'Atari 5200 Console with 5–games',
    'Atari 5200 Console with 5—video-games',
    'Atari 5200 Console with 8 games',
  ];
  for(const title of wrong) {
    assert.equal(invoke('floorListingMismatch',title,p),'Multiple-game lot or bundle',title);
    assert.equal(invoke('floorSaleListingMismatch',{title,sourcePcId:'atari'},p),'Multiple-game lot or bundle');
    assert.equal(invoke('floorAmazonLowest',cur(p,{condition:'loose',amazon:{found:true,title,offers:[{price:19800,sub:'good'}]}})),null);
    assert.equal(invoke('floorGsFor',cur({...p,'gamestop-price':19800},{condition:'loose',gamestopStock:{state:'in',title}})),null);
  }
  for(const title of ['Atari 5200 Console 4 Port with Power Adapter and 2 joysticks, Manuals',
    'Atari 5200 Console - Console Only - Tested','Atari 5200 Console 2-Port Tested']) {
    assert.equal(invoke('floorListingMismatch',title,p),null,title);
    assert.equal(invoke('floorGameCounts',title).length,0);
  }
  const compilation={'product-name':'Example 8-Game Collection','console-name':'Nintendo Switch'};
  assert.notEqual(invoke('floorListingMismatch','Example 8-Game Collection Nintendo Switch',compilation),'Multiple-game lot or bundle');
  const c=cur(p,{condition:'loose',sales:{loose:[
    {title:wrong[0],price:19800,date:'2026-11-04'},
    {title:wrong[1],price:17500,date:'2026-11-01'},
    {title:'Atari 5200 Console - Console Only - Tested',price:15760,date:'2026-10-06'},
  ]}});
  const eligible=invoke('floorSales',c).filter(s=>!s.odd);
  assert.equal(eligible.length,1);assert.equal(eligible[0].price,15760,'bundles cannot remain eligible to set the price');
});

test('console exclusion audit keeps normal equipment and rejects accessories, faults, and game bundles', () => {
  const p={'product-name':'Atari 5200 System','console-name':'Atari 5200',genre:'Systems','loose-price':6896};
  const valid=[
    'Atari 5200 Game Console with Power Supply & Controllers',
    'Atari 5200 Super system 2 Port Console With Controllers tested and working',
    'Atari 5200 2 Port Console 1 Joystick Controller and OEM Power Adapter RF Box',
    'Atari 5200 Video Game Console System - Black (CX5200)',
    'Atari 5200 Video Game Console Black (System) Console w/ cables AO4077663 working',
    'Atari 5200 Console with Power Supply + Controller',
    'Atari 5200 Console with original stickers',
    'Atari 5200 Console original sticker intact',
  ];
  for(const title of valid) {
    assert.equal(invoke('floorListingMismatch',title,p),null,title);
    const rows=invoke('floorSales',cur(p,{condition:'loose',sales:{loose:[{title,price:8000,date:'2026-11-01'}]}}));
    assert.equal(rows[0].odd,false,title);
  }
  const wrong=[
    'Competition Pro Joystick Controller for Atari 5200 System 15 Pin - TESTED',
    'Vintage OEM Atari 5200 Console Controller Keypad Joystick EP 163 Untested',
    'Test Cartridge Atari 5200 Video Game Console Diagnostic Cart Salt 1.1 Atari Age',
    'Atari 5200 Gaming System American Superhero Sticker (3.25" x 3")',
    'Atari 5200 System Untested',
    'Broken Atari 5200 Console',
    'Atari 5200 Console And Games. Tested Working',
  ];
  for(const title of wrong) {
    assert.ok(invoke('floorListingMismatch',title,p),title);
    assert.equal(invoke('floorSales',cur(p,{condition:'loose',sales:{loose:[{title,price:8000,date:'2026-11-01'}]}}))[0].odd,true,title);
    assert.equal(invoke('floorAmazonLowest',cur(p,{condition:'loose',amazon:{found:true,title,offers:[{price:8000,sub:'good'}]}})),null,title);
    assert.equal(invoke('floorGsFor',cur({...p,'gamestop-price':8000},{condition:'loose',gamestopStock:{state:'in',title}})),null,title);
  }
  assert.equal(invoke('floorOdd',{title:'Example Game PS4 with controller'},'loose',null,item),true,'game bundle exclusions stay intact');
});

test('stock handhelds exclude capture modifications and other named editions across sources', () => {
  const p={'product-name':'New Nintendo 3DS XL Red','console-name':'Nintendo 3DS',genre:'Systems','loose-price':27930};
  const wrong=[
    'New Nintendo 3DS XL With Pre Installed - Loopy Capture Card, Red',
    'New Nintendo 3DS XL Handheld Game Console RED-001 Happy Home Designer',
    'New Nintendo 3DS XL Red Capture Board Installed',
    'New Nintendo 3DS XL Red Katsukity',
    'New Nintendo 3DS XL Red Modded',
    'New Nintendo 3DS XL Handheld Console RED-001 Blue',
    'New Nintendo 3DS XL Handheld Console RED-001',
    'New Nintendo 3DS XL Red Pokemon Edition',
    'for LCD Screws Hole Soft Cover for Nintendo New 3DS XL LL Console Front Back Screw Rubber Feet Cover (Red OEM)',
    'Replacement Housing Shell for New Nintendo 3DS XL Red',
    'Stylus for New Nintendo 3DS XL Red',
    'Carrying Case for New Nintendo 3DS XL Red',
  ];
  for(const title of wrong) {
    assert.ok(invoke('floorSaleListingMismatch',{title},p),title);
    assert.equal(invoke('floorAmazonLowest',cur(p,{condition:'loose',amazon:{found:true,title,offers:[{price:50000,sub:'good'}]}})),null,title);
    assert.equal(invoke('floorGsFor',cur({...p,'gamestop-price':50000},{condition:'loose',gamestopStock:{state:'in',title}})),null,title);
  }
  for(const title of ['New Nintendo 3DS XL Red Console US Model - Tested! Charger Stylus',
    'New Nintendo 3DS XL Red with carrying case', 'New Nintendo 3DS XL Red with screen protector',
    'New Nintendo 3DS XL Red RED-001 Tested', 'Nintendo New 3DS XL 4GB Handheld Gaming System - Red - (Fair Condition)']) {
    assert.equal(invoke('floorListingMismatch',title,p),null,title);
  }
  const rows=invoke('floorSales',cur(p,{condition:'loose',sales:{loose:[
    ...wrong.map(title=>({title,price:50153,date:'2026-11-01'})),
    {title:'New Nintendo 3DS XL Red Console Tested',price:35000,date:'2026-11-01'}]}}));
  assert.equal(invoke('floorAutoSale',rows).sale.price,35000,'Only stock red system may drive the recommendation');
  assert.equal(invoke('floorConsoleListingMismatch','New Nintendo 3DS XL Happy Home Designer', {...p,'product-name':'New Nintendo 3DS XL Happy Home Designer'}),null);
  assert.equal(invoke('floorConsoleListingMismatch','New Nintendo 3DS XL Red Loopy Capture Card', {...p,'product-name':'New Nintendo 3DS XL Red Loopy Capture Card'}),null);
});

test('console cart counts and named games cannot hide in ordinary equipment lists', () => {
  const p={'product-name':'Atari 5200 System','console-name':'Atari 5200',genre:'Systems','loose-price':6896};
  const wrong=[
    'Atari 5200 4 Port Console + OEM Power Supply 14 Game Carts, Manuels',
    'Atari 5200 Console with 14 carts',
    'Atari 5200 Console with 14-cartridges',
    'Atari 5200 Console + two game cartridges',
    'Atari 5200 Console + set of 14 game carts',
    'Atari 5200 Console + cartridges pack of 14',
    'Atari 5200 2 Port Console with 2 Controllers, PSU, and Pac Man Cartridge',
    'Atari 5200 4 Port Console with 2 Controllers, PSU, RF Switch Box, and Pac Man',
    'Atari 5200 Console with 2 Controllers, PSU, and Space Invaders',
    'Atari 5200 Console + Super Breakout Cartridge',
    'Atari 5200 2-Port Console with 2 Joystick & Game Tested Working with RF Adapter',
    'Atari 5200 Console with a cartridge',
    'Atari 5200 Console includes one game',
    'Atari 5200 Console W/ Games',
    'Atari 5200 Console includes Pac Man cartridge',
    'Atari 5200 4 Port Console Rare * Model W/ VCS Adapter Tested All Wires & Ctrls',
    'J-437 VINTAGE ORIGINAL ATARI 5200 GAME CONSOLE WITH TRACK BALL & CONTROLLERS',
  ];
  for (const title of wrong) {
    assert.match(invoke('floorListingMismatch',title,p),/bundle/i,title);
    assert.match(invoke('floorSaleListingMismatch',{title,sourcePcId:'31661'},p),/bundle/i,title);
    assert.equal(invoke('floorAmazonLowest',cur(p,{condition:'loose',amazon:{found:true,title,offers:[{price:20000,sub:'good'}]}})),null,title);
    assert.equal(invoke('floorGsFor',cur({...p,'gamestop-price':20000},{condition:'loose',gamestopStock:{state:'in',title}})),null,title);
  }
  const valid=[
    'Atari 5200 4 Port Console with 2 Controllers, PSU, RF Switch Box',
    'Atari 5200 SuperSystem Console Original Box Power Supply Manual No Joysticks',
    'Atari 5200 4 Port Console + OEM Power Supply TESTED WORKS needs controllers',
    'Atari 5200 Console with 2 controllers, PSU, tested and working perfectly',
    'Atari 5200 Console with controller and no game cartridges',
    'Atari 5200 Console with controller and cartridge slot cleaned',
    'Atari 5200 Console with controller and no VCS adapter',
    'Atari 5200 Console with controller without trackball',
    'Atari 5200 Console includes no games',
    'Atari 5200 Console includes cartridge slot cleaned',
  ];
  for (const title of valid) {
    assert.equal(invoke('floorListingMismatch',title,p),null,title);
    assert.equal(invoke('floorSales',cur(p,{condition:'loose',sales:{loose:[{title,price:10000,date:'2026-11-01'}]}}))[0].odd,false,title);
  }
  const rows=invoke('floorSales',cur(p,{condition:'loose',sales:{loose:[
    ...wrong.map((title,i)=>({title,price:20000-i,date:'2026-11-01'})),
    {title:valid[0],price:10000,date:'2026-11-01'},
  ]}}));
  assert.equal(rows.filter(s=>!s.odd&&!s.outlier).length,1,'Only the actual console can set pricing or stop the search');
  assert.equal(invoke('floorAutoSale',rows).sale.price,10000);
  const packIn={...p,'product-name':'Atari 5200 Console [Pac Man Bundle]'};
  assert.equal(invoke('floorConsoleExtraGame','Atari 5200 Console Pac Man Bundle with controllers and Pac Man Cartridge',packIn),false,'Selected factory package contents remain recognized');
  assert.equal(invoke('floorGameCounts','Final Fantasy VIII 4 discs PS1 CIB').length,0,'Normal multi-disc games are not cartridge lots');
});

test('Xbox model letters cannot satisfy a game Roman numeral or admit another numbered game', () => {
  const p={...item,id:'35676','product-name':'Mortal Kombat X','console-name':'Xbox One','new-price':1100};
  const wrong=[
    'Mortal Kombat 11 Ultimate & Cyberpunk 2077 Xbox One Series x/S Disc',
    'Mortal Kombat 11 - Xbox One - Rated M - 2019 Fighting - HDR Xbox One X Enhanced',
    'Mortal Kombat 11 Ultimate Xbox One Series X',
    'Mortal Kombat 11 Ultimate Xbox One/Series X|S',
    'Mortal Kombat 11 (Xbox One) Series X/S Video Game',
    'Mortal Kombat Legacy Kollection Xbox One Series X',
    'Mortal Kombat XL - Microsoft Xbox One Game (Also Playable on Series X)',
    'Mortal Kombat X & XL - Microsoft Xbox One',
    'Mortal Kombat 11 And Mortal Kombat X Xbox One New and Sealed',
  ];
  for(const title of wrong) {
    assert.ok(invoke('floorListingMismatch',title,p),title);
    assert.equal(invoke('floorAmazonLowest',cur(p,{amazon:{found:true,title,offers:[{price:3004,sub:'very_good'}]}})),null,title);
    assert.equal(invoke('floorGsFor',cur({...p,'gamestop-price':3004},{gamestopStock:{state:'in',title}})),null,title);
  }
  for(const title of ['Mortal Kombat X Xbox One X Enhanced','Mortal Kombat X Xbox One Series X/S Disc',
    'Mortal Kombat X (Xbox One) Series X/S Video Game','Mortal Kombat 10 Xbox One X',
    'Warner Bros. Mortal Kombat X Online Play M Microsoft Xbox One Fighting 2015',
    'Warner Bros. Mortal Kombat X (Xbox One) M NTSC-U/C 2015 Multiplayer w/ Case',
    'Mortal Kombat X For Xbox One Fighting Game','Mortal Kombat X Xbox One STILL SEALED!',
    'Mortal Kombat X Xbox One Unreal Engine','Mortal Kombat X for Xbox One #MortalKombatX #XboxOne',
    'Mortal Kombat X MKX Xbox One Series X Tested Original Case Disc 2015 NetherRealm',
    'Mortal Kombat X Xbox One Warner Bros Tested and Works',
    'Mortal Kombat X for Xbox One, Whv Games',
    'B2G1 Free Mortal Kombat X Xbox One Disc In Case Tested Very Good Mint Disc']) {
    assert.equal(invoke('floorListingMismatch',title,p),null,title);
  }
  for(const [name,title] of [['Final Fantasy X','Final Fantasy XII Xbox One X'],['Mega Man X','Mega Man 11 Xbox One Series X/S']]) {
    assert.ok(invoke('floorListingMismatch',title,{...p,'product-name':name}),title);
  }
  const direct=wrong.slice(0,2).map((title,i)=>({id:String(100000000000+i),url:'https://www.ebay.com/itm/'+(100000000000+i),title,
    price:i?700:2397,shipping:i?580:607,conditionText:'Brand New',state:'sold',date:'2026-10-20'}));
  direct.push({id:'100000000002',url:'https://www.ebay.com/itm/100000000002',title:'Mortal Kombat X Xbox One Brand New Factory Sealed US Version',price:2194,shipping:0,conditionText:'Brand New',state:'sold',date:'2026-10-20'});
  const c=cur(p,{condition:'new',sales:{new:[],cib:[]},directEbay:{result:{state:'ready',sales:direct}}});
  assert.equal(invoke('floorSales',c).filter(s=>!s.odd).length,1);
  assert.equal(invoke('floorResult',c).b.sale.price,2194,'wrong game/bundle cannot set the baseline');
  assert.equal(invoke('floorResult',c).r.price,2000,'normal rounding and New/CIB floor remain intact');
  assert.equal(invoke('floorListingMismatch','Mortal Kombat X PS4',p),'Different platform');
  assert.ok(invoke('floorListingMismatch','Mortal Kombat X Xbox One PAL',p));
  for(const title of ['MKX Xbox One','Mortal Kombat 11 MKX Xbox One X',
    'B2G1 Free Mortal Kombat X & Mortal Kombat 11 Xbox One Bundle',
    'Warner Bros Mortal Kombat X Xbox One + Cyberpunk 2077']) assert.ok(invoke('floorListingMismatch',title,p),title);
});

test('Crusader cartridge audit accepts publisher credits without accepting boxes, imports or other games', () => {
  const p = {...item,'product-name':'Crusader of Centy','console-name':'Sega Genesis'};
  for (const title of [
    'SEGA GENESIS - CRUSADER OF CENTY - ATLUS - ULTRA RARE GAME CART ONLY',
    'Crusader of Centy Sega Genesis Atlus Official Authentic Cartridge Tested Works',
    'ATLUS Crusader of Centy Sega Genesis 1994',
    'Crusader of Centy (Sega Genesis, 1994) Authentic Game only Tested Working',
  ]) assert.equal(invoke('floorListingMismatch',title,p),null,title);
  assert.equal(invoke('floorLooseConditionMismatch','Crusader of Centy (Sega Genesis, 1994) Authentic Game only Tested Working','loose',p),null);
  for (const title of [
    'Crusader of Centy game only with original box',
    'Crusader of Centy cartridge and manual',
    'Crusader of Centy authentic cartridge tested',
  ]) assert.ok(invoke('floorLooseConditionMismatch',title,'loose',p),title);
  const boxed = 'Atlus Crusader of Centy w/ Box for Sega Genesis, Rated KA Kids to Adults';
  assert.equal(invoke('floorListingMismatch',boxed,p),null);
  assert.ok(invoke('floorLooseConditionMismatch',boxed,'loose',p));
  for (const title of ['Atlus Crusader of Centy and Light Crusader Sega Genesis',
    'Atlus Crusader of Centy Japanese Version Sega Genesis',
    'Atlus Crusader of Centy Reproduction Sega Genesis'])
    assert.ok(invoke('floorListingMismatch',title,p) || invoke('floorOdd',{title},'loose',null,p),title);
  const disc = {...item,'product-name':'PaRappa the Rapper','console-name':'Playstation'};
  assert.ok(invoke('floorLooseConditionMismatch','PaRappa the Rapper PS1 Game Only NTSC-U/C Tested Black Label','loose',disc));
});

test('audited seller metadata does not masquerade as sequels, publishers, or bundles', () => {
  const farm={...item,'product-name':'Farming Simulator 22','console-name':'Xbox Series X'};
  const wanted={...item,'product-name':'Wanted: Dead'};
  const matches=[
    [farm,'GIANTS Farming Simulator 22 Xbox Series X|S/Xbox One E NTSC-U/C Smart Delivery'],
    [farm,'GIANTS Software Farming Simulator 22 Smart Delivery, E - Xbox One/Series X|S'],
    [farm,'Farming Simulator 22 GIANTS Software Xbox Series X|S One 4K Multiplayer Manual'],
    [farm,'Farming Simulator 22 - Xbox One/ Xbox Series X - Same Day Dispatch T48 !!'],
    [farm,'Farming Simulator 22 - Xbox One Games Xbox Series X Complete With Instructions'],
    [farm,'Farming Simulator 22 XBOX Series X/XBOX One!!!!! NEW + original packaging!!!!!'],
    [farm,'Farming Simulator 22 - Xbox One, Series X | 4K | Lightly Used'],
    [farm,'Farming Simulator 22 Xbox One & Xbox Series X Sim Video Game & Case Microsoft'],
    [farm,'Farming Simulator 22 (Xbox Series X) VideoGames Expertly Refurbished Product'],
    [farm,'Farming Simulator 22 Microsoft Xbox One/Series X Video Game IOB W/Manual'],
    [wanted,'Wanted: Dead ~ Playstation 4 Videogame, Library Discard, Free Shipping'],
    [wanted,'U and I Entertainment - Wanted: Dead - PlayStation 4'],
    [wanted,'110 Industries Wanted: Dead PS4, Shooter, M, (2023) PS5 Upgrade, Disc+Case'],
  ];
  for(const [product,title] of matches) {
    assert.equal(invoke('floorListingMismatch',title,product),null,title);
    assert.equal(invoke('floorSales',cur(product,{sales:{cib:[{title,price:2000}]}}))[0].mismatch,null,title);
  }
  const pal={...farm,'console-name':'PAL Xbox Series X'};
  assert.equal(invoke('floorListingMismatch','FARMING SIMULATOR 22 - Neuf Xbox One Xbox Series X',pal,'PAL Xbox Series X'),null);
  for(const title of [
    'Farming Simulator 19 And 22 Xbox Series X W/ Case & Game',
    'GIANTS Farming Simulator 25 Xbox Series X Smart Delivery',
    'Farming Simulator 22 Xbox Series X Platinum Edition Smart Delivery',
    'Farming Simulator 22 Xbox Series X + original packaging + Another Game',
    'Farming Simulator 22 Xbox Series X, Library Discard, Hollow Realization',
    'Farming Simulator 22 Xbox Series X Italian Version Smart Delivery',
  ]) assert.ok(invoke('floorListingMismatch',title,farm),title);
  assert.ok(invoke('floorListingMismatch','110 Industries Wanted: Dead PS5',wanted));
  assert.ok(invoke('floorLoosePackagingMismatch','Farming Simulator 22 Xbox Series X + original packaging','loose',farm));
  assert.equal(invoke('floorSales',cur(farm,{condition:'new',sales:{new:[{title:'Farming Simulator 22 Xbox Series X Lightly Used',price:2000}]}}))[0].odd,true,'metadata cannot erase condition checks');
});

test('publisher and multiplayer metadata retain Contra sales without admitting other editions or games', () => {
  const product={...item,'product-name':'Contra Rogue Corps','console-name':'Xbox One'};
  const title='Contra: Rogue Corps Xbox One Konami M 4K UHD HDR Multiplayer Online';
  for(const value of [title,'Konami Contra Rogue Corps Xbox One Online Multiplayer','Contra Rogue Corps Xbox One Multiplayer Online']) {
    assert.equal(invoke('floorListingMismatch',value,product),null,value);
    assert.equal(invoke('floorSaleListingMismatch',{title:value},product),null,value);
    assert.equal(invoke('floorAmazonMismatch',{title:value,platforms:['Xbox One']},product),null,value);
  }
  for(const value of [
    'Contra Rogue Corps Xbox One Locked and Loaded Edition',
    'Contra Rogue Corps Xbox One Lock & Loaded Edition',
    'Contra Operation Galuga Xbox One Konami M 4K UHD HDR Multiplayer Online',
    'Contra Rogue Corps PlayStation 4 Konami M 4K UHD HDR Multiplayer Online',
    'Contra Rogue Corps Xbox One + Halo Infinite Multiplayer Online',
  ]) assert.ok(invoke('floorListingMismatch',value,product),value);
  const online={...product,'product-name':'Phantasy Star Online'};
  assert.ok(invoke('floorListingMismatch','Phantasy Star Xbox One Multiplayer Online',online),'Online remains part of the selected identity');
  const classics={...product,'product-name':'Konami Classics Volume 1','console-name':'Xbox 360'};
  assert.ok(invoke('floorListingMismatch','Classics Volume 1 Xbox 360',classics),'Publisher in a selected title is required');
  const sales=invoke('floorSales',cur(product,{sales:{cib:[{title,price:700,date:new Date().toISOString().slice(0,10)}]}}));
  assert.equal(sales[0].odd,false,'Correctly matched sale remains eligible');
});

test('sports below $20 use normal rounding then subtract $5 once, preserving exceptions and higher tiers', () => {
  const product={...item,'product-name':'Madden NFL 17'};
  for(const [raw,want] of [[499,500],[700,500],[999,500],[1000,500],[1200,500],[1495,1000],[1500,1000],[1600,1000],[1700,1000],[1999,1500],[2000,2000],[2200,2000],[3495,3500],[14500,15000],[52500,55000]]) {
    for(const source of ['sale','amazon','gamestop','pricecharting']) {
      const c=cur({...product,'cib-price':source==='pricecharting'?raw:null,'gamestop-price':source==='gamestop'?raw:0},
        {sales:{cib:source==='sale'?[{title:'Madden NFL 17 PS4 CIB',price:raw}]:[]},
          amazon:source==='amazon'?{found:true,condition:'Used',offers:[{price:raw,sub:'very_good'}]}:{found:false}});
      const r=invoke('floorResult',c);
      const expected=want;
      assert.equal(r.r.price,expected,`${source} ${raw}`);
      if(r.r.sportsDiscount)assert.match(invoke('floorMath',r.b,r.r),/sports under \$20/);
    }
  }
  const base=cur(product,{sales:{cib:[{title:'Madden NFL 17 PS4 CIB',price:1999}]}});
  assert.equal(invoke('floorResult',{...base,product:{...product,'gamestop-price':1999}}).r.price,1500,'discount follows all market floors exactly once');
  assert.equal(invoke('floorPrice',1600,{shitbox:true,sportsAdjustment:true,gs:2500}).price,2500,'higher market floor is not discounted');
  assert.equal(invoke('floorResult',{...base,typed:1999}).r.price,2000,'typed prices retain existing behavior');
  for(const name of ['Wii Sports','NFL Street','NBA Street','NFL Blitz','Example Game']) {
    assert.equal(invoke('floorResult',cur({...item,'product-name':name,'console-name':name==='Wii Sports'?'Wii':'Playstation 2'},{sales:{cib:[{title:name+' CIB',price:1999}]}})).r.price,2000,name);
  }
  assert.equal(invoke('floorResult',cur({...item,genre:'Sports'},{sales:{cib:[{title:'Example Game CIB',price:1999}]}})).r.price,1500,'genre classification also works');
  const premium=invoke('floorPrice',1900,{shitbox:true,sportsAdjustment:true,premium:{pct:10}});
  assert.equal(premium.premiumBasis,2090);assert.equal(premium.price,2000,'premium applies before threshold and rounding');
  const manual=invoke('floorPrice',1900,{shitbox:true,sportsAdjustment:true,manualMissing:true});
  const ordinary=invoke('floorPrice',1900,{shitbox:true,manualMissing:true});
  assert.equal(manual.full,ordinary.full);assert.equal(manual.ded,ordinary.ded);
  assert.equal(manual.price,Math.max(500,ordinary.price-500),'existing manual deduction precedes sports subtraction');
  const shown=invoke('floorResult',cur(product,{sales:{cib:[{title:'Madden NFL 17 PS4 CIB',price:1600}]}}));
  assert.match(invoke('floorMath',shown.b,shown.r),/nearest \$5 rounding: \$15.00 → sports under \$20 −\$5.00: \$10.00/);
  const sealed=invoke('floorResult',cur(product,{condition:'new',sales:{
    new:[{title:'Madden NFL 17 PS4 sealed',price:1600}],cib:[{title:'Madden NFL 17 PS4 CIB',price:1900}]}}));
  assert.equal(sealed.r.price,1500,'New CIB floor compares already-adjusted prices without subtracting again');
});

test('New games have the complete CIB recommendation as a final floor, with one premium and rounding pass', () => {
  const p = {...item,'product-name':'Resident Evil 3','cib-price':2000,'new-price':3000};
  const input = cur(p,{condition:'new',sales:{new:[{title:'Resident Evil 3 PS4 sealed',price:2999}],
    cib:[{title:'Resident Evil 3 PS4 CIB',price:3999}]}});
  const before=JSON.stringify(input), result=invoke('floorResult',input);
  assert.equal(result.r.price,4000);assert.equal(result.r.beforeCibFloor,3000);
  assert.equal(result.b.sale.price,2999,'CIB does not replace the selected sealed sale');
  assert.equal(invoke('floorSales',input).length,1,'New evidence list remains condition-specific');
  assert.match(invoke('floorMath',result.b,result.r),/held at CIB price \$40.00/);
  assert.equal(invoke('floorBasisInfo',result.b).cibReference.price,4000);
  assert.equal(JSON.stringify(input),before,'comparison does not mutate source evidence');
  const high={...input,sales:{...input.sales,new:[{title:'Resident Evil 3 PS4 sealed',price:5999}]}};
  assert.equal(invoke('floorResult',high).r.price,6000,'already higher New is unchanged');
  assert.equal(invoke('floorResult',{...input,typed:2500}).r.price,2500,'staff override remains explicit');
  const dirty={...input,manualMissing:true,cibComparison:{pick:0,typed:90000,manualMissing:true}};
  assert.equal(invoke('floorResult',dirty).r.price,4000,'CIB floor is complete and automatic');
  const bad={...input,sales:{...input.sales,cib:[
    {title:'Resident Evil 3 PS4 + Resident Evil 2 bundle',price:5500},
    {title:'Resident Evil 3 PS4 CIB',price:3999}]}};
  assert.equal(invoke('floorResult',bad).r.price,4000,'wrong bundles never set the CIB floor');
  for (const name of ['Pokemon Emerald','Shin Megami Tensei IV']) {
    const product={...item,'product-name':name,'console-name':'Nintendo 3DS'};
    const c=cur(product,{condition:'new',sales:{new:[{title:name+' sealed',price:3000}],cib:[{title:name+' CIB',price:4020}]}});
    const cib=invoke('floorResult',{...c,condition:'cib'});
    const fresh=invoke('floorResult',c);
    assert.equal(fresh.r.price,cib.r.price,'specific premium is not applied twice: '+name);
  }
  const highTier={...input,product:{...p,'cib-price':40000,'new-price':40000},
    sales:{new:[{title:'Resident Evil 3 PS4 sealed',price:40200}],cib:[{title:'Resident Evil 3 PS4 CIB',price:52800}]}};
  assert.equal(invoke('floorResult',highTier).r.price,55000,'higher rounding tier remains a single pass');
  const pending={...input,cibComparison:{directEbay:{condition:'cib',loading:true}}};
  assert.equal(invoke('floorResult',pending).r,null);assert.equal(invoke('floorResult',pending).b.cibWaiting,true);
  const unverified={...input,cibComparison:{directEbay:{condition:'cib',result:{state:'unknown',sales:[]}}}};
  assert.equal(invoke('floorResult',unverified).b.cibReview,true,'failed CIB checks stay visible');
});

test('New CIB floor uses separate Amazon, standard edition and stock evidence', () => {
  const amazon={found:true,title:'Example Game',condition:'New',offers:[{price:2999,sub:'new'}],
    cibComparison:{found:true,title:'Example Game',condition:'Used',offers:[{price:3999,sub:'very_good'}]}};
  const c=cur(item,{condition:'new',sales:{new:[],cib:[]},amazon});
  assert.equal(invoke('floorResult',c).r.price,4000);
  const p={...item,'product-name':'Example Game [Deluxe Edition]'};
  const edition=cur(p,{condition:'new',sales:{new:[{title:'Example Game Deluxe Edition PS4 sealed',price:3000}],cib:[]},
    standardGame:{product:item,sales:{new:[],cib:[{title:'Example Game CIB',price:4500}]}}});
  assert.equal(invoke('floorResult',edition).r.price,4500,'existing standard-game floor still applies');
  const stock={...c,product:{...item,'gamestop-price':5999}};
  assert.equal(invoke('floorResult',{...stock,gamestopStock:{state:'out',title:'Example Game'}}).r.price,4000);
  assert.equal(invoke('floorResult',{...stock,gamestopStock:{state:'in'}}).r.price,6000);
});

test('Nintendo Selects uses its own market evidence even with an $80.33 regular-edition sale', () => {
  const name = 'Zelda Ocarina of Time 3D';
  const date = new Date().toISOString().slice(0, 10);
  const regular = { ...item, id: '901', 'product-name': name, 'console-name': 'Nintendo 3DS', 'cib-price': 3300 };
  const selects = { ...regular, id: '902', 'product-name': name + ' [Nintendo Selects]', 'cib-price': 2975, 'gamestop-price': 3499 };
  const ordinarySale = { title: name + ' Nintendo 3DS CIB', price: 8033, date };
  const editionSale = { id: '100000000902', url: 'https://www.ebay.com/itm/100000000902', title: name + ' Nintendo Selects Nintendo 3DS CIB',
    price: 3999, shipping: 667, date, conditionText: 'Pre-Owned', sellerCountry: 'United States', state: 'sold' };
  const input = cur(selects, {
    sales: { cib: [ordinarySale] },
    standardGame: { product: regular, sales: { cib: [ordinarySale] } },
    directEbay: { result: { state: 'ready', sales: [editionSale] } },
    gamestopStock: { state: 'in' },
    amazon: { found: true, offers: [{ price: 4744, sub: 'very_good' }] },
  });
  const priced = invoke('floorResult', input);
  assert.equal(invoke('floorOwnBasis', cur(regular, { sales: { cib: [ordinarySale] } })).basis, 8033);
  assert.equal(invoke('floorStandardGame', selects), null);
  assert.equal(invoke('floorStandardGame', { ...selects, 'product-name': name + ' (Nintendo Selects)' }), null);
  assert.equal(priced.b.from, 'amazon');
  assert.equal(priced.b.basis, 4744);
  assert.equal(priced.r.price, 4500);
  assert.equal(priced.b.standardReference, undefined);
});

test('Amazon-driven prices through $80 use the same nearest $5 rounding as other sources', () => {
  for(const [raw,want] of [[1000,1000],[1200,1000],[1299,1500],[1300,1500],[1495,1500],[2500,2500],[2700,2500],[2799,3000],[2800,3000],[2999,3000],[3299,3500],[3300,3500],[7799,8000],[7800,8000],[8000,8000]]) {
    const r=invoke('floorResult',cur(item,{sales:{cib:[]},amazon:{found:true,offers:[{price:raw}],lowest:raw}}));
    assert.equal(r.b.from,'amazon');assert.equal(r.r.price,want,`${raw} cents`);
    assert.equal(r.r.amazonRounding,true);
    if(raw!==want && raw>=1000) assert.match(invoke('floorMath',r.b,r.r),/nearest \$5 rounding/);
  }
  for(const raw of [8001,8200,14500,40200,50000,50001,52499,52500]) {
    assert.equal(invoke('floorPrice',raw,{amazonRounding:true}).price,invoke('floorPrice',raw,{}).price,'Higher tiers stay intact');
  }
  const shared={sales:{cib:[{title:'Example Game CIB',price:2799}]},amazon:{found:true,offers:[{price:2700}],lowest:2700}};
  const ebay=invoke('floorResult',cur(item,shared));assert.equal(ebay.b.from,'amazon');assert.equal(ebay.r.price,2500,'Nearby Amazon takes priority');
  const gs=invoke('floorResult',cur({...item,'gamestop-price':2799},{...shared,sales:{cib:[]}}));assert.equal(gs.b.from,'gamestop');assert.equal(gs.r.price,3000);
  const typed=invoke('floorResult',cur(item,{...shared,typed:2799}));assert.equal(typed.r.price,3000);
  const renewed=invoke('floorResult',cur(item,{sales:{cib:[]},amazon:{found:true,title:'Example Game (Renewed)',renewedFallback:true,condition:'New',offers:[{price:2799,sub:'new'}],lowest:2799}}));
  assert.equal(renewed.b.from,'amazon');assert.equal(renewed.r.price,3000,'Renewed follows the selected Amazon source');
  const variant=cur({...item,id:'201','product-name':'Example Game [Deluxe Edition]'},{sales:{cib:[]},
    standardGame:{product:{...item,id:'200'},sales:{cib:[]}},
    amazon:{found:false,standard:{found:true,title:'Example Game',condition:'Used',offers:[{price:2799,sub:'very_good'}],lowest:2799}}});
  const standard=invoke('floorResult',variant);assert.equal(standard.b.from,'standard');assert.equal(standard.b.standardReference.from,'amazon');assert.equal(standard.r.price,3000);
  const sealed=invoke('floorResult',cur(item,{condition:'new',sales:{new:[]},amazon:{found:true,condition:'New',offers:[{price:2799,sub:'new'}],lowest:2799}}));
  assert.equal(sealed.b.from,'amazon');assert.equal(sealed.r.price,3000);
  const premium=invoke('floorPrice',2500,{amazonRounding:true,premium:{pct:10}});assert.equal(premium.premiumBasis,2750);assert.equal(premium.price,3000,'Premium applies before source-specific rounding');
  const manual=invoke('floorPrice',3799,{amazonRounding:true,manualMissing:true});assert.equal(manual.full,4000);assert.equal(manual.ded,500);assert.equal(manual.price,3500);
  const floors=invoke('floorPrice',2799,{amazonRounding:true,referenceMin:2799,gs:2700});assert.equal(floors.price,3000,'Reference minimum cannot undo Amazon rounding');
});

test('loose Switch GameStop rule requires matching in-stock evidence and confirmed publisher', () => {
  const p = {...item, 'product-name':'Pokemon Adventure', 'console-name':'Nintendo Switch', 'release-date':'2017-03-03', 'gamestop-price':3499, 'loose-price':999};
  const publisher = {asin:'B000000001',title:'Pokemon Adventure Nintendo Switch',publishers:['Nintendo'],publisherSource:'amazon-publisher'};
  const c = cur(p, {condition:'loose', quickPricingEnabled:true, gamestopStock:{state:'in',title:publisher.title},
    amazon:{found:false,publisherCandidates:[publisher]},sales:{loose:[{title:'Pokemon Adventure Nintendo Switch cartridge only',price:7500}]}});
  for (const system of ['Nintendo Switch','Nintendo Switch 2']) {
    const selected = {...c,product:{...p,'console-name':system},gamestopStock:{state:'in',title:`Pokemon Adventure ${system}`},
      amazon:{publisherCandidates:[{...publisher,title:`Pokemon Adventure ${system}`}]}};
    const first = invoke('floorResult',selected);
    assert.equal(first.r.price,3500); assert.equal(first.r.exact,undefined); assert.equal(first.premium,null);
    assert.equal(first.b.from,'switchgs'); assert.equal(invoke('floorQuickPricing',selected),false);
    assert.equal(invoke('floorBasisInfo',first.b).gamestopPrice,3499);
    assert.match(invoke('floorMath',first.b,first.r),/matched.*nearest \$5 shelf rounding: \$35.00/);
    const third = invoke('floorResult',{...selected,amazon:{publisherCandidates:[{...publisher,title:`Pokemon Adventure ${system}`,publishers:['Ubisoft']}]}});
    assert.equal(third.r.price,3000,'Publisher metadata decides the discount before shelf rounding');
    assert.equal(third.b.switchDiscount,500); assert.equal(third.premium,null);
    assert.equal(invoke('floorResult',{...selected,typed:2345}).r.price,2500,'Typed Switch price uses normal shelf rounding');
    for (const [gs, firstPrice, thirdPrice] of [[999,1000,500],[3499,3500,3000],[3249,3000,2500],[3250,3500,3000],[7999,8000,7500],[8499,8000,8000],[9999,10000,9000]]) {
      const priced={...selected,product:{...selected.product,'gamestop-price':gs}};
      assert.equal(invoke('floorResult',priced).r.price,firstPrice,`First party ${gs}`);
      assert.equal(invoke('floorResult',{...priced,amazon:{publisherCandidates:[{...publisher,title:`Pokemon Adventure ${system}`,publishers:['Ubisoft']}]}}).r.price,thirdPrice,`Third party ${gs}`);
    }
  }
  for (const stock of [{state:'out',title:publisher.title},{state:'unknown'},{state:'in'},
    {state:'in',title:'Different Game Nintendo Switch'},{state:'in',title:publisher.title,mismatch:true}]) {
    const fallback={...c,gamestopStock:stock};
    assert.equal(invoke('floorSwitchGsBasis',fallback),null,JSON.stringify(stock));
    assert.equal(invoke('floorQuickPricing',fallback),false,'Pokemon keeps its normal specific-premium research');
  }
  const unavailable={...c,product:{...p,'gamestop-price':0}};
  assert.equal(invoke('floorSwitchGsBasis',unavailable),null,'Missing price uses normal pricing');
  assert.equal(invoke('floorQuickPricing',{...c,product:{...p,'product-name':'Example Adventure'},gamestopStock:{state:'out',title:'Example Adventure Nintendo Switch'}}),true,'Ordinary under-$15 games return to quick pricing');
  for (const amazon of [{loading:true},{error:'offline'},{incomplete:true,publisherCandidates:[publisher]},
    {publisherCandidates:[{...publisher,title:'Different Game Nintendo Switch'}]},
    {publisherCandidates:[{...publisher,publishers:['Nintendo','Ubisoft']}]}]) {
    const r=invoke('floorResult',{...c,amazon});assert.equal(r.r,null);assert.ok(r.b.waiting||r.b.need);
  }
  const pending={...c,gamestopStock:{state:'loading'}};
  assert.equal(invoke('floorResult',pending).r,null);assert.equal(invoke('floorEstimate',pending),null);
  const cheap={...c,product:{...p,'gamestop-price':499},amazon:{publisherCandidates:[{...publisher,publishers:['Ubisoft']}]}};
  assert.match(invoke('floorResult',cheap).b.need,/zero or negative/);
  for(const condition of ['cib','new']) assert.equal(invoke('floorSwitchGsBasis',{...c,condition}),null);
  for(const name of ['Nintendo Switch Console','Nintendo Switch Pro Controller'])
    assert.equal(invoke('floorSwitchGsBasis',{...c,product:{...p,'product-name':name}}),null);
  const recent={...c,quickPricingEnabled:false,product:{...p,'release-date':new Date().toISOString().slice(0,10)},
    amazon:{publisherCandidates:[publisher],msrpCandidates:[{...publisher,msrp:5999,msrpSource:'amazon-list-price'}]}};
  assert.equal(invoke('floorResult',recent).r.price,3500,'Rounded in-stock rule takes priority over recent MSRP');
  assert.equal(invoke('floorResult',{...recent,gamestopStock:{state:'out',title:publisher.title}}).r.price,5500,'Out of stock restores the normal MSRP rule');
});

test('recent pre-owned Switch games round MSRP minus $5 without additional pricing adjustments', () => {
  const release = new Date().toISOString().slice(0,10);
  const product = {...item, 'product-name':'Pokemon New Adventure', 'console-name':'Nintendo Switch', 'release-date':release, 'gamestop-price':12000};
  const candidate = {asin:'B000000001', title:'Pokemon New Adventure Nintendo Switch', platforms:['Nintendo Switch'], msrp:5999, msrpSource:'amazon-list-price'};
  const publisher = {...candidate,publishers:['Nintendo'],publisherSource:'amazon-manufacturer'};
  const base = cur(product,{manualMissing:true,amazon:{found:true,publisherCandidates:[publisher],msrpCandidates:[candidate]},sales:{cib:[{title:'Pokemon New Adventure Complete',price:15000}]}});
  for (const platform of ['Nintendo Switch','Nintendo Switch 2']) {
    for (const condition of ['cib','loose']) {
      for (const [msrp, expected] of [[5999,5500],[6999,6500],[7999,7500],[8999,8000],[9999,9000],[59999,60000]]) {
        const c={...base,condition,product:{...product,'console-name':platform},amazon:{found:true,publisherCandidates:[{...publisher,title:`Pokemon New Adventure ${platform}`,platforms:[platform]}],msrpCandidates:[{...candidate,title:`Pokemon New Adventure ${platform}`,platforms:[platform],msrp}]}};
        const r=invoke('floorResult',c);
        assert.equal(r.r.price,expected);assert.equal(r.r.beforeShelfRound,msrp-500);assert.equal(r.r.exact,undefined);assert.equal(r.premium,null);assert.equal(r.r.ded,0);
        assert.equal(r.b.from,'msrp');assert.equal(invoke('floorBasisInfo',r.b).msrp,msrp);
        assert.match(invoke('floorMath',r.b,r.r),/shelf rounding/);
      }
    }
  }
  assert.equal(invoke('floorResult',{...base,typed:5499}).r.price,5500,'Explicit staff price uses normal shelf rounding');
  const conflict={...base,amazon:{...base.amazon,msrpCandidates:[candidate,{...candidate,asin:'B000000002',msrp:6999}]}};
  assert.ok(invoke('floorResult',conflict).r.price>0,'Conflicting MSRP uses an automatic market price');
  assert.equal(invoke('floorResult',conflict).b.msrpReview,true);
  assert.equal(invoke('floorResult',conflict).b.need,undefined);
  assert.equal(invoke('floorResult',{...conflict,typed:5499}).r.price,5500,'Manual resolution of an MSRP conflict rounds normally');
  for (const amazon of [null,{found:false},{error:'offline'},{...base.amazon,incomplete:true},{...base.amazon,loading:true},
    {found:true,lowest:5999,msrp:5999},
    {found:true,msrpCandidates:[{...candidate,title:'Pokemon New Adventure Deluxe Edition Nintendo Switch'}]},
    {found:true,msrpCandidates:[{...candidate,title:'Pokemon New Adventure Nintendo Switch (Renewed)'}]},
    {found:true,msrpCandidates:[{...candidate,title:'Pokemon Other Adventure Nintendo Switch'}]},
    {found:true,msrpCandidates:[{...candidate,title:'Pokemon New Adventure PlayStation 5',platforms:['PlayStation 5']}]},
    {found:true,msrpCandidates:[candidate,{...candidate,asin:'B000000002',msrp:6999}]},
    {found:true,msrpCandidates:[{...candidate,msrpSource:'seller-price'}]}]) {
    const r=invoke('floorResult',{...base,amazon:amazon ? {publisherCandidates:[publisher],...amazon} : amazon});
    if (amazon?.loading) { assert.equal(r.r,null); assert.ok(r.b.waiting); }
    else { assert.ok(r.r?.price>0,JSON.stringify(amazon)); assert.equal(r.b.need,undefined); assert.equal(r.b.msrpReview,true); assert.notEqual(r.b.from,'msrp'); }
  }
  assert.equal(invoke('floorResult',{...base,amazon:{...base.amazon,msrpCandidates:[candidate,{...candidate,asin:'B000000002'}]}}).r.price,5500);
  assert.equal(invoke('floorEstimate',{...base,amazon:{loading:true}}),null);
  assert.equal(invoke('floorResult',{...base,amazon:{found:false,standard:base.amazon}}).b.msrpReview,true,'Standard edition MSRP cannot replace edition MSRP; market fallback is automatic');
  assert.equal(invoke('floorResult',{...base,product:{...product,'release-date':''}}).b.msrpReview,true);
  run('amazonSandbox=true');assert.equal(invoke('floorResult',base).b.msrpReview,true);run('amazonSandbox=false');
  assert.equal(invoke('floorRecentSwitch',{...base,condition:'new'}),null);
  assert.equal(invoke('floorRecentSwitch',{...base,product:{...product,'release-date':'2010-01-01'}}),null);
  assert.equal(invoke('floorRecentSwitch',{...base,product:{...product,'product-name':'Nintendo Switch Console',genre:'Systems'}}),null);
  assert.equal(invoke('floorRecentSwitch',{...base,product:{...product,'console-name':'Playstation 5'}}),null);
  const luigi={...product,'product-name':"Luigi's Mansion 2 HD",'release-date':'2024-06-27'};
  const luigiPublisher={...publisher,title:"Luigi's Mansion 2 HD Nintendo Switch"};
  const luigiMsrp={...candidate,title:luigiPublisher.title};
  const realNow=Date.now;
  try { Date.now=()=>Date.parse('2026-10-27T12:00:00Z');
    assert.equal(invoke('floorResult',cur(luigi,{amazon:{found:true,publisherCandidates:[luigiPublisher],msrpCandidates:[luigiMsrp]}})).r.price,5500,'Luigi qualifies without a title-specific exception');
  } finally { Date.now=realNow; }
  for(const publishers of [[],['Unknown'],['Nintendo Switch'],['Nintendo','Ubisoft']]) {
    assert.equal(invoke('floorResult',{...base,amazon:{...base.amazon,publisherCandidates:[{...publisher,publishers}]}}).b.msrpReview,true,'Unknown/conflicting publisher uses automatic market pricing with later review');
  }
  assert.equal(invoke('floorResult',{...base,amazon:{...base.amazon,publisherCandidates:[{...publisher,publisherSource:'brand'}]}}).b.msrpReview,true,'Brand is not publisher evidence');
  const thirdParty={...base,amazon:{...base.amazon,publisherCandidates:[{...publisher,publishers:['Ubisoft']}]}};
  assert.notEqual(invoke('floorResult',thirdParty).b.from,'msrp','Third parties retain market pricing');
  assert.notEqual(invoke('floorResult',{...thirdParty,product:{...product,'release-date':''}}).b.from,'msrp','Third-party market pricing does not require release metadata');
  const rabbids={...product,'product-name':'Mario + Rabbids Sparks of Hope'};
  const rabbidsCur=cur(rabbids,{amazon:{found:true,publisherCandidates:[{...publisher,title:'Mario + Rabbids Sparks of Hope Nintendo Switch',publishers:['Ubisoft']}],msrpCandidates:[{...candidate,title:'Mario + Rabbids Sparks of Hope Nintendo Switch'}]}});
  assert.equal(invoke('floorSwitchPublisher',rabbidsCur),'other');
  assert.notEqual(invoke('floorResult',rabbidsCur).b.from,'msrp','Nintendo characters do not imply Nintendo publication');
  assert.equal(invoke('floorSwitchPublisher',{...base,amazon:{...base.amazon,publisherCandidates:[{...publisher,title:'Different Game Nintendo Switch'}]}}),'unknown','Publisher evidence must match the actual game');

  assert.equal(invoke('floorResult',{...thirdParty,manualMissing:false,typed:5499}).r.price,5500,'Third-party typed prices retain normal rounding');
  const now=Date.parse('2026-10-27T12:00:00Z');
  assert.ok(invoke('floorRecentSwitch',{...base,product:{...product,'release-date':'2023-10-27'}},now));
  assert.equal(invoke('floorRecentSwitch',{...base,product:{...product,'release-date':'2023-10-26'}},now),null);
  for(const date of ['', '2026-02-30','2027-01-01']) assert.ok(invoke('floorRecentSwitch',{...base,product:{...product,'release-date':date}},now).need);
  assert.ok(invoke('floorRecentSwitch',{...base,product:{...product,'release-date':'2021-02-28'}},Date.parse('2024-02-29T12:00:00Z')).release);
});

test('toys-to-life portals are accessories, including unfinished trades, without disc-only offers', () => {
  const settings = json('DEFAULT_SETTINGS');
  for (const name of ['Disney Infinity Portal', 'Disney Infinity Base', 'Disney Infinity 3.0 USB Base',
    'Skylanders Giants Portal of Power', 'Skylanders Trap Team Traptanium Portal', 'Portal of Power',
    'LEGO Dimensions Toy Pad', 'LEGO Dimensions Toypad']) {
    assert.equal(invoke('guessCategory', name), 'accessory', name);
    const line = {source:'pc', category:'accessory', name, platform:'Xbox One', condition:'loose', qty:1,
      prices:{'loose-price':1396,'retail-loose-buy':380}, deductions:[]};
    assert.equal(invoke('guideCheck', {...line,category:'game'}, settings), null, 'Old game classification must not trigger disc tiers');
    const price = invoke('priceLine', line, settings);
    assert.equal(price.cash,316); assert.equal(price.credit,380); assert.equal(price.flat,false);
  }
  for (const name of ['Portal', 'Portal 2', 'Disney Infinity', 'Disney Infinity 3.0', 'Skylanders Trap Team',
    'Disney Infinity Starter Pack with Portal', 'Disney Infinity Game with Portal', 'Skylanders Portal Bundle',
    'LEGO Dimensions Starter Pack', 'Skylanders Portal with Game']) {
    assert.equal(invoke('guessCategory',name),'game',name);
  }
  const migrated=json(`(() => {
    const oldLines=trade.lines;
    try {
      trade.lines=[{id:'portal',source:'pc',name:'Disney Infinity Portal',category:'game',condition:'loose',qty:2,
        prices:{'retail-loose-buy':380,'loose-price':1396},override:450,cashOverride:300,creditBonus:25,
        deductions:['resurface'],manualMissing:true,manualCost:100,guideFlag:'sports'},
        {id:'game',source:'pc',name:'Portal 2',category:'game',condition:'loose',qty:1},
        {id:'custom',source:'custom',name:'Disney Infinity Portal',category:'other',cashOverride:200}];
      migrateToyPortalLines(); const first=JSON.stringify(trade.lines); migrateToyPortalLines();
      return {lines:trade.lines,unchanged:JSON.stringify(trade.lines)===first};
    } finally {trade.lines=oldLines;}
  })()`);
  const portal=migrated.lines[0];
  assert.equal(portal.category,'accessory'); assert.equal(portal.condition,'loose'); assert.equal(portal.qty,2);
  assert.equal(portal.override,450); assert.equal(portal.cashOverride,300); assert.equal(portal.creditBonus,25);
  assert.equal(portal.prices['retail-loose-buy'],380); assert.deepEqual(portal.deductions,[]);
  assert.ok(!('guideFlag' in portal)); assert.ok(!('manualMissing' in portal));
  assert.equal(migrated.lines[1].category,'game'); assert.equal(migrated.lines[2].category,'other');
  assert.equal(migrated.unchanged,true);
});

test('loose PSP games use normal trade offers while other disc-only tiers stay intact', () => {
  const settings = json('DEFAULT_SETTINGS');
  const line = { source: 'pc', category: 'game', name: 'LocoRoco', platform: 'PSP', condition: 'loose',
    prices: { 'loose-price': 1500, 'retail-loose-buy': 1000, 'cib-price': 1500, 'retail-cib-buy': 1200 }, deductions: [] };
  for (const platform of ['PSP', 'PAL PSP', 'JP PSP']) {
    for (const value of [500, 1000, 2000, 2500]) {
      const psp = { ...line, platform, prices: { ...line.prices, 'loose-price': value } };
      const price = invoke('priceLine', psp, settings);
      assert.equal(price.guide, null); assert.equal(price.flat, false);
      assert.equal(price.cash, 700); assert.equal(price.credit, 1050);
    }
    assert.equal(invoke('guideCheck', { ...line, platform, name: 'Madden NFL 07' }, settings), null);
  }
  for (const platform of ['Playstation', 'Playstation 2', 'Playstation 4', 'Xbox 360', 'Gamecube', 'Wii', 'Sega CD', 'PAL Playstation 2']) {
    for (const [value, flat] of [[500, 50], [1000, 100], [2000, 100]]) {
      const price = invoke('priceLine', { ...line, platform, prices: { ...line.prices, 'loose-price': value } }, settings);
      assert.equal(price.cash, flat); assert.equal(price.credit, flat); assert.equal(price.guide.outlier, true);
    }
    assert.equal(invoke('guideCheck', { ...line, platform, name: 'Madden NFL 07' }, settings).flat, 10);
  }
  assert.equal(invoke('priceLine', { ...line, condition: 'cib' }, settings).cash, 840);
  assert.equal(invoke('guideCheck', { ...line, name: 'Madden NFL 07', condition: 'cib' }, settings).flat, 25);
});

test('New and used evidence stay separated across Amazon, GameStop and PriceCharting', () => {
  const p={...item,'gamestop-price':9999};
  assert.equal(invoke('floorGsFor',{product:p,condition:'new'}),null);
  assert.equal(invoke('floorGsFor',{product:p,condition:'cib'}),9999);
  for(const condition of ['loose','cib']) {
    for(const a of [{condition:'New'},{offerCondition:'new',newReference:true}]) {
      assert.equal(invoke('floorAmazonLowest',cur(p,{condition,amazon:{found:true,...a,lowest:8000,offers:[{price:8000,sub:'new'}]}})),8000);
    }
  }
  for(const a of [{condition:'Used',offers:[{price:8000,sub:'like_new'}]},
    {condition:'New',offers:[{price:8000,sub:'very_good'}]},
    {condition:'New',renewedFallback:true,offers:[{price:8000,sub:'new'}]}]) {
    assert.equal(invoke('floorAmazonLowest',cur(p,{condition:'new',amazon:{found:true,lowest:8000,...a}})),null);
  }
  for(const title of ['Example Game Used','Example Game Pre-Owned','Example Game Open box','Example Game Unsealed','Example Game Like New']) {
    assert.equal(invoke('floorSales',cur(p,{condition:'new',sales:{new:[{price:9000,title}]}}))[0].odd,true,title);
  }
  assert.equal(invoke('floorSales',cur(p,{sales:{cib:[{price:9000,title:'Example Game Brand New Sealed'}]}}))[0].odd,true);
});

test('eBay and Amazon exclude language, region, edition, extras and platform mismatches before pricing', () => {
  const titles = ['Example Game (French Version) PS4', 'Example Game - Version Française',
    'Example Game [Spanish]', 'Example Game Edición Española PS4', 'Example Game - French - PS4', 'Example Game French PS4',
    'Example Game German Edition', 'Example Game (Italian Version)', 'Example Game Japanese Import',
    'Example Game PAL UK', 'Example Game PEGI', 'Example Game NTSC-J',
    'Example Game Special Edition', 'Example Game Collectors Edition', 'Example Game Greatest Hits',
    'Example Game with bonus disc', 'Example Game + figurine', 'Example Game with soundtrack',
    'Example Game with art book', 'Example Game Bonus Disc', 'Example Game + Another Game', 'Example Game PS5'];
  for (const title of titles) {
    const example = cur(item, { sales: { cib: [{ title, price: 6000 }, { title: 'Example Game PS4 CIB', price: 1000 }] },
      amazon: { found: true, title, lowest: 7000, offers: [{ price: 7000 }] } });
    const result = invoke('floorResult', example);
    assert.equal(result.b.basis, 1000, title); assert.equal(result.r.price, 1000, title);
    assert.equal(invoke('floorAmazonLowest', example), null, title);
    assert.ok(result.b.checks.some((s) => s.includes('Amazon excluded')), title);
    assert.ok(result.b.checks.some((s) => s.includes('title/variant mismatch')), title);
  }
});

test('foreign language labels and codes cannot price standard inventory in any source', () => {
  const product = { ...item, 'product-name': 'The Last of Us Remastered', 'gamestop-price': 9999 };
  const titles = ['THE LAST OF US Remastered PS4 Sony PlayStation 4 ITALIAN - FIRST PRINT',
    'The Last Of Us Remastered PS4 GAME for Playstation 4 Multi Language (ITA)',
    'The Last Of Us Remastered PS4 ITA CIB', 'The Last Of Us Remastered Italian First Print PS4',
    'The Last Of Us Remastered PS4 French CIB', 'The Last Of Us Remastered (FRA) PS4',
    'The Last Of Us Remastered PS4 ESP Complete', 'The Last Of Us Remastered [GER] PS4',
    'The Last Of Us Remastered PS4 JPN Sealed'];
  for (const title of titles) {
    assert.match(invoke('floorListingMismatch', title, product), /language\/packaging variant/, title);
    assert.equal(invoke('floorAmazonLowest', cur(product, { amazon: { found: true, title, offers: [{ price: 9999 }] } })), null, title);
    assert.equal(invoke('floorSales', cur(product, { sales: { cib: [{ title, price: 9699 }] } }))[0].odd, true, title);
    assert.equal(invoke('floorGsFor', cur(product, { gamestopStock: { state: 'in', title } })), null, title);
  }
  assert.equal(invoke('floorListingMismatch', 'PS4 It Takes Two CIB', { ...item, 'product-name': 'It Takes Two' }), null);
  assert.equal(invoke('floorListingMismatch', 'The Italian Job PS2 CIB', { ...item, 'product-name': 'The Italian Job', 'console-name': 'Playstation 2' }), null);
  assert.equal(invoke('floorListingMismatch', 'The Last Of Us Remastered PS4 Italian Version',
    { ...product, 'product-name': 'The Last of Us Remastered [Italian Version]' }), null, 'Explicitly selected imports still require a matching variant');
});

test('long game names reject sequel and subtitle extensions across sources', () => {
  const product = { ...item, 'product-name': 'Dynasty Warriors: Gundam', 'console-name': 'Playstation 3' };
  for (const suffix of ['Reborn', '2', '3', 'II', 'Reborn PS3 CIB', 'PS3 Reborn', 'Sony PlayStation 3 Reborn']) {
    const title = `Dynasty Warriors Gundam ${suffix}`;
    assert.match(invoke('floorListingMismatch', title, product), /Different game/);
    assert.equal(invoke('floorAmazonLowest', cur(product, { amazon: { found: true, title, offers: [{ price: 9000 }] } })), null);
  }
  for (const title of ['Dynasty Warriors Gundam PS3 CIB', 'Dynasty Warriors: Gundam Complete Tested Working'])
    assert.equal(invoke('floorListingMismatch', title, product), null);
  assert.equal(invoke('floorListingMismatch', 'Dynasty Warriors Gundam Reborn PS3 CIB',
    {...product,'product-name':'Dynasty Warriors: Gundam Reborn'}), null);
  assert.equal(invoke('floorListingMismatch', 'Dynasty Warriors Gundam Special Edition PS3 + Poster',
    {...product,'product-name':'Dynasty Warriors: Gundam [Special Edition]'}), null);
});

test('shared title matcher rejects other games containing the selected name, including prefixes', () => {
  const product={...item,'product-name':'Creatures','console-name':'Playstation','cib-price':1274};
  const wrong=['Nightmare Creatures (Sony PlayStation 1 PS1, 1997)',
    'SONY PLAYSTATION 1 PS1 Nightmare Creatures',
    'Nightmare Creatures (PlayStation 1 PS1) Game Disc Only, Tested & Works',
    'Nightmare PS1 Creatures CIB'];
  for (const title of wrong) {
    assert.match(invoke('floorListingMismatch',title,product),/Different game/,title);
    assert.equal(invoke('floorAmazonLowest',cur(product,{amazon:{found:true,title,offers:[{price:3743}]}})),null);
    assert.equal(invoke('floorGsFor',cur({...product,'gamestop-price':3743},{gamestopStock:{state:'in',title}})),null);
    const direct={id:'123456789012',title,price:2854,shipping:889,date:'2026-10-01',state:'sold',conditionText:'Pre-Owned',sellerCountry:'Canada'};
    const example=cur(product,{sales:{cib:[{title:'Creatures - Sony PS1 Playstation 1 - Complete CIB - Tested',price:1499,date:'2026-10-01'}]},directEbay:{result:{state:'ready',sales:[direct]}}});
    assert.equal(invoke('floorSales',example)[0].odd,true,'Sold status cannot override wrong identity');
    assert.equal(invoke('floorResult',example).r.price,1500,'Wrong-game sale cannot drive price');
    assert.equal(invoke('floorResult',{...example,amazon:{found:true,title:'Creatures PS1',offers:[{price:2330,sub:'very_good'}]}}).r.price,2500,'Matching Amazon remains eligible after wrong sales are removed');
    example.sales.cib.unshift({title,price:3743,date:'2026-10-01'});
    assert.equal(invoke('floorResult',{...example,directEbay:undefined}).r.price,1500,'PC rows use the same identity check');
  }
  for (const title of ['Creatures - Sony PS1 Playstation 1 - Complete CIB - Tested','Sony PlayStation 1 PS1 Creatures CIB','RARE Authentic Creatures PS1 Complete','1997 Creatures PS1'])
    assert.equal(invoke('floorListingMismatch',title,product),null,title);
  for (const [name,title,system] of [['Battlefront','Star Wars Battlefront PS4','Playstation 4'],['Doom','Ultimate Doom PS1','Playstation'],['Tetris','Super Tetris SNES','Super Nintendo'],['Creatures','Creatures 2 PS1','Playstation']]) {
    assert.match(invoke('floorListingMismatch',title,{...item,'product-name':name,'console-name':system}),/Different game/,title);
  }
  assert.equal(invoke('floorListingMismatch','Super Nintendo Tetris CIB',{...item,'product-name':'Tetris','console-name':'Super Nintendo'}),null,'Full platform prefixes remain metadata');
  for (const [name,title] of [['Rainbow Six Siege',"Tom Clancy's Rainbow Six Siege PS4 CIB"],['Civilization VI',"Sid Meier's Civilization VI PS4"],['Cars','Disney Pixar Cars PS4'],['Zelda Link to the Past','The Legend of Zelda A Link to the Past']])
    assert.equal(invoke('floorListingMismatch',title,{...item,'product-name':name}),null,'Optional credit: '+title);
  assert.equal(invoke('floorListingMismatch',wrong[0],{...product,'product-name':'Nightmare Creatures'}),null,'The full selected title still matches');
});

test('Joined Greatest Hits platform text identifies only the reprint', () => {
  for (const [name,system,suffix] of [['Ratchet Deadlocked','Playstation 2','Sony PlayStation 2 Tested CIB PS2'],
    ['Tekken 3','Playstation','PS1 Complete CIB']]) {
    const p={...item,'product-name':name,'console-name':system};
    const gh={...p,'product-name':name+' [Greatest Hits]'};
    const title=name+' Greatest Hits'+suffix;
    const row={title,id:'123456789012',isoDate:invoke('floorSaleAgeWindow').today,count:1,price:1400,directEbay:true};
    assert.ok(invoke('compCandidate',row,gh,'cib'),title);
    for(const review of [false,true]){
      assert.ok(invoke('floorSaleListingMismatch',row,p,title,review));
      assert.equal(invoke('floorSaleListingMismatch',row,gh,title,review),null);
      assert.ok(invoke('floorSaleListingMismatch',row,gh,title.replace('Hits','Hitsville '),review));
    }
  }
});

test('Bethesda credits and a trailing RPG metadata list preserve the selected Elder Scrolls release', () => {
  const p={...item,'product-name':'Elder Scrolls Online: Morrowind','console-name':'Xbox One'};
  const title='Bethesda The Elder Scrolls Online: Morrowind for Xbox One, M, RPG, Online MP';
  const row={title,grade:'Brand New',count:1,price:933,isoDate:invoke('floorSaleAgeWindow').today,id:'123456789012'};
  assert.ok(invoke('compCandidate',row,p,'new'));
  assert.equal(invoke('floorSaleListingMismatch',row,p,title,true),null);
  assert.equal(invoke('floorSaleListingMismatch',{title:'Bethesda Elder Scrolls Online Summerset Xbox One, M, RPG, Online MP'},
    {...p,'product-name':'Elder Scrolls Online: Summerset'}),null);
  for(const t of [title.replace('Morrowind','Summerset'),title.replace('Xbox One','PS4'),
    title.replace('Morrowind','Morrowind & Tamriel Unlimited'),title.replace('Morrowind','Morrowind Collectors Edition'),
    title.replace('Xbox One','Xbox One, Fallout 4'),'Skyrim '+title])
    assert.ok(invoke('floorSaleListingMismatch',{title:t,directEbay:true},p),t);
});

test('Bethesda before Fallout retains edition, title and grade checks', () => {
  const game = { ...item, 'product-name':'Fallout 76 [Tricentennial Edition]', 'console-name':'Xbox One' };
  const base = 'Bethesda Fallout 76 Tricentennial Edition';
  for (const [title, grade, condition] of [[base+' (M) Xbox One 2018 CIB Manual','Pre-Owned','cib'],[base+' Xbox One *New Sealed*','Brand New','new']]) {
    const row = {title,grade,count:1,price:1299,isoDate:invoke('floorSaleAgeWindow').today,id:'123456789012'};
    assert.ok(invoke('compCandidate',row,game,condition),title);
    assert.ok(invoke('floorSaleListingMismatch',row,{...game,'product-name':'Fallout 76'}),title);
    assert.ok(invoke('floorSaleListingMismatch',{title:'Skyrim '+title},game),title);
  }
  for (const title of ['Bethesda Fallout 4 Xbox One',base+' PS4',base+' Xbox One Case Only'])
    assert.ok(invoke('floorSaleListingMismatch',{title},game),title);
  assert.ok(invoke('floorOdd',{title:base+' Xbox One New Sealed'},'cib',null,game));
});

test('seller descriptions and PS4 upgrade wording do not create another title or PS5 copy', () => {
  const product={...item,'product-name':'Wanted: Dead'};
  for(const title of ['Wanted: Dead ~ Playstation 4 Videogame - mint FREE US SHIPPING',
    'Wanted: Dead Playstation 4 / PS4 (PS5 Upgrade Available)',
    'Wanted: Dead - Sony Playstation 4 (Gently Used)',
    'Wanted Dead PS4 with free PlayStation 5 upgrade included',
    'Wanted: Dead ~ Playstation 4 Videogame - PS4']) {
    assert.equal(invoke('floorListingMismatch',title,product),null,title);
    assert.equal(invoke('floorAmazonLowest',cur(product,{amazon:{found:true,title,offers:[{price:2500,sub:'very_good'}]}})),2500,title);
    assert.equal(invoke('floorGsFor',cur({...product,'gamestop-price':2500},{gamestopStock:{state:'in',title}})),2500,title);
    assert.equal(invoke('floorSales',cur(product,{sales:{cib:[{title,price:2500,date:'2026-10-01'}]}}))[0].odd,false,title);
  }
  for(const title of ['Wanted Dead 2 PS4', 'Wanted Dead Reborn PS4', 'Wanted Dead PS4 + Red Dead Redemption',
    'Wanted Dead Collector Edition PS4', 'Wanted Dead PS5', 'Wanted Dead PS5 Upgrade Available',
    'Wanted Dead PS4 PS5 Upgrade Available Reborn'])assert.ok(invoke('floorListingMismatch',title,product),title);
  assert.equal(invoke('floorListingMismatch','Wanted Dead PS4 PS5 Upgrade Available',{...product,'console-name':'Playstation 5'}),'Different platform');
  assert.ok(invoke('floorListingMismatch','Example Game PS4 PS5 Upgrade Available Reborn',item));
  assert.equal(invoke('floorListingMismatch','Example Game PS4 Videogame Gently Used',item),null,'General matching, no Wanted-specific rule');
});

test('Catalog initials and shortened words preserve actual sale titles across games and systems', () => {
  for (const [name,system,title] of [
    ['Grand Theft Auto IV','Xbox 360','GTA IV Xbox 360 CIB'],
    ['Grand Theft Auto IV','Xbox 360','G.T.A. IV Xbox 360'],
    ['Final Fantasy VII','Playstation','FF7 PS1 CIB'],
    ['Final Fantasy VII','Playstation','FFVII PS1'],
    ["Tony Hawk's Pro Skater 2",'Playstation','THPS2 PS1'],
    ['Metal Gear Solid 3 Snake Eater','Playstation 2','MGS3 Snake Eater PS2'],
    ['Resident Evil 4','Gamecube','RE4 Gamecube'],
    ['Sonic Adventure 2','Dreamcast','Sonic Adv. 2 Dreamcast'],
    ['The Legend of Zelda Breath of the Wild','Nintendo Switch','Zelda BOTW Switch'],
    ['The Legend of Zelda Tears of the Kingdom','Nintendo Switch','Zelda TOTK Switch'],
    ['Castlevania Symphony of the Night','Playstation','Castlevania SOTN PS1'],
    ['Call of Duty Black Ops II','Xbox 360','COD Black Ops 2 Xbox 360'],
    ['Need for Speed Most Wanted','Playstation 2','NFS Most Wanted PS2'],
    ['God of War Ragnarok','Playstation 5','GOW Ragnarok PS5'],
    ['Emerald City Adventures Midnight Harbor','Playstation 4','ECA Midnight Harbor PS4']
  ]) {
    const product={...item,'product-name':name,'console-name':system};
    const sales={cib:[{title,price:2500}]};
    const scan=cur(product,{sales,quickSales:{sales}});
    for (const compare of ['floorSales','floorQuickSales']) {
      const row=invoke(compare,scan)[0];
      assert.equal(row.title,title);
      assert.ok(!row.odd,title+' '+compare+' '+(row.mismatch||row.exclusion));
    }
    assert.equal(invoke('floorAmazonCandidateMismatch',{title},product,'cib',true),null,title);
  }
});
test('Initials cannot override release, platform, condition, catalog or transaction evidence', () => {
  const p={...item,'product-name':'Final Fantasy VII','console-name':'Playstation'};
  for (const title of ['FFVIII PS1','FF7 PS4','FF7 PS1 PS4','FF VII PS1 Greatest Hits','FF7 PS1 PAL',
    'FF7 Japanese Import PS1','FF7 PS1 + FFVIII PS1','FF7 PS1 Disc 1 only','FF7 PS1 for parts','FF7 PS1 case only']) {
    assert.ok(invoke('floorSales',cur(p,{sales:{cib:[{title,price:4000}]}}),true)[0].odd,title);
  }
  assert.equal(invoke('floorListingMismatch','FF7 PS1',p),null);
  assert.ok(invoke('floorListingMismatch','FF7',p),'a number alone does not establish platform');
  assert.match(invoke('floorListingMismatch','NFS Most Wanted Black Edition PS2',
    {'product-name':'Need for Speed Most Wanted','console-name':'Playstation 2',otherCatalogTitles:['need speed most wanted black edition']},'',true),/listed separately/);
  const sale={id:'111222333444',title:'FFVII PS1 CIB',price:3000,url:'https://www.ebay.com/itm/111222333444'};
  for (const state of ['ended','offer','sold'])
    assert.equal(invoke('floorEbayResult',sale,p,{...sale,state},'cib').state,state);
  assert.equal(invoke('floorEbayResult',sale,p,{...sale,title:'FFVIII PS1 CIB',state:'sold'},'cib').state,'mismatch');
  assert.ok(invoke('floorListingMismatch','GTA V Xbox 360',{'product-name':'Grand Theft Auto IV','console-name':'Xbox 360'},'',true));
  assert.ok(invoke('floorListingMismatch','Sonic Adv 3 Dreamcast',{'product-name':'Sonic Adventure 2','console-name':'Dreamcast'},'',true));
});
test('Retail pairs search both games once and keep UMD sale evidence intact', () => {
  const p = {id:'53929', 'product-name':"Syphon Filter: Logan's Shadow & Killzone: Liberation [Dual Pack]", 'console-name':'PSP', 'cib-price':2133};
  const games = "Syphon Filter: Logan's Shadow + Killzone: Liberation";
  assert.equal(invoke('floorEbaySearchQuery',p),'Syphon Filter Killzone PSP');
  assert.equal(invoke('floorShortQuery',p,[0,1]),'');
  assert.equal(invoke('floorStandardGame',p),null);
  const sold = {state:'sold',conditionText:'Pre-Owned',locationSource:'ebay-located-in',date:new Date().toISOString().slice(0,10)};
  const sales = [
    {...sold,id:'136213739033',sellerCountry:'Canada',title:'SONY PSP - UMD Dual Pack: '+games,price:1039,shipping:1181},
    {...sold,id:'267816611612',sellerCountry:'United States',title:'UMD Dual Pack: '+games+' Sony PSP',price:1297,shipping:540}
  ];
  const state = cur(p,{sales:{cib:[]},directEbay:{result:{state:'ready',sales}}});
  const rows = invoke('floorSales',state);
  assert.equal(rows.length,2);
  for (const [i,sale] of rows.entries()) {
    assert.equal(sale.title,sales[i].title);
    assert.equal(sale.price,sales[i].price + sales[i].shipping);
    assert.equal(sale.verification.state,'search');
    assert.equal(invoke('floorEbaySearchMatches',sale),true);
    assert.equal(sale.mismatch,null);
    assert.equal(sale.odd,false);
  }
  const r = invoke('floorResult',state).r;
  assert.equal(r.premiumBasis,2220);
  assert.equal(r.price,2000);
  for (const [product,title] of [
    [p,'PSP UMD Dual-Pack: '+games+' CIB'],
    [p,'Nice! PSP Dual Pack: '+games+' (Sony)'],
    [p,'Dual Pack: Killzone Liberation / Syphon Filter Logans Shadow - PSP'],
    [{...p,'product-name':'Secret Agent Clank & Daxter [Dual Pack]'},'PSP UMD Dual Pack Daxter + Secret Agent Clank'],
    [{...p,'product-name':'Secret Agent Clank / Daxter [Twin Pack]'},'PSP UMD TwinPack Daxter + Secret Agent Clank'],
    [{...p,'product-name':'Syphon Filter: Dark Mirror & SOCOM Fireteam Bravo [Dual Pack]'},'UMD Dual Pack: Syphon Filter Dark Mirror & SOCOM Fireteam Bravo PSP'],
    [{'product-name':'Pokemon Sword & Pokemon Shield [Double Pack]','console-name':'Nintendo Switch'},'Pokemon Sword and Shield Double Pack Nintendo Switch']
  ]) {
    assert.equal(invoke('floorListingMismatch',title,product),null,title);
    assert.equal(invoke('floorOdd',{title},'cib',null,product),false,title);
    assert.equal(invoke('floorStandardGame',product),null);
  }
  const pack = 'PSP UMD Dual Pack '+games;
  for (const [product,title] of [
    [p,'NEW UMD Dual Pack: '+games+' (Sony...'],
    [{'product-name':'Miami Vice','console-name':'PSP'},'NEW Miami Vice PSP']
  ]) {
    const row = {...sales[0],title,price:2499,shipping:0};
    const sample = cur(product,{sales:{cib:[]},directEbay:{result:{state:'ready',sales:[row]}}});
    const excluded = invoke('floorSales',sample)[0];
    assert.ok(excluded.odd);
    assert.match(excluded.mismatch,/Condition conflict/,title);
    assert.equal(invoke('floorSaleGroup',excluded),'condition');
    row.title=title.replace(/^NEW /,'Like New ');
    assert.equal(invoke('floorSales',sample)[0].odd,false,row.title);
    row.title=title.replace(/^NEW /,'')+' Like New';
    assert.equal(invoke('floorSales',sample)[0].odd,false,row.title);
  }
  for (const title of [games+' Sony PSP Complete Tested', 'Sony PSP Lot '+games+' CIB MINT',
    "PSP UMD Dual Pack Syphon Filter Logan's Shadow", 'PSP UMD Dual Pack Syphon Filter + SOCOM',
    'PSP Twin Pack '+games, 'PS Vita Dual Pack '+games, pack+' / Xbox One', pack+' PAL', pack+' Limited Edition',
    games+' PSP not a dual pack', pack+' not complete', pack+' game 2 only', pack+' No UMD PSP',
    pack+' + Daxter', pack+' + Camo Pack', pack+' DLC Expansion', pack+' No Killzone', pack+' disc 1 only', pack+' Killzone missing'])
    assert.ok(invoke('floorListingMismatch',title,p,'',true),title);
  for (const title of [pack+' + charger',pack+' + PSP console',pack+' lot of 2','PSP 3000 UMD Dual Pack '+games])
    assert.equal(invoke('floorOdd',{title},'cib',null,p),true,title);
  assert.ok(invoke('floorListingMismatch',pack,{...p,'product-name':"Syphon Filter: Logan's Shadow"},'',true));
});

test('Short series names retain installment, subtitle and separate release checks during review', () => {
  const p = { 'product-name':"Crash Bandicoot 4: It's About Time", 'console-name':'Playstation 4' };
  for (const title of ["Crash 4: It's About Time PS4", 'PS4 Crash4 Its About Time', 'Crash IV: It’s About Time PS4']) {
    const reason = invoke('floorListingMismatch',title,p);
    assert.match(reason,/needs confirmation/,title);
    assert.equal(invoke('floorUnrelatedSuggestion',title,p,reason),false);
    assert.equal(invoke('floorListingMismatch',title,p,'',true),null,title);
  }
  for (const title of ["Crash 5: It's About Time", "Crash: It's About Time", "Crash 4: It's About Time PAL",
    "Crash 4: It's About Time PS5", "Crash 4: It's About Time PS4 / Xbox One", "Crash 4: It's About Time Limited Edition"])
    assert.ok(invoke('floorListingMismatch',title,p,'',true),title);
  assert.match(invoke('floorListingMismatch',"Crash 4: It's About Time PS4",
    {...p,otherCatalogTitles:['crash 4 it about time']},'',true),/listed separately/);
  assert.ok(invoke('floorAmazonCandidateMismatch',{title:"Crash 4: It's About Time",platforms:['PlayStation 4']},
    p,'cib',true),'unreviewed publisher and MSRP references must stay excluded');
  const product = { ...p, 'gamestop-price':2999, 'cib-price':1740, 'release-date':'2020-10-02' };
  const image = { decision:'match', source:'image', coverPlatform:'PlayStation 4' };
  for (const [price,amazonIdentity,expected] of [[2291,image,3000],[3299,image,3500],[3299,null,3000]]) {
    const result = invoke('floorResult',cur(product,{
      gamestopStock:{state:'in',title:p['product-name']+' - PlayStation 4'},
      sales:{cib:[{title:p['product-name']+' PS4 CIB',price:2482}]},
      amazon:{found:true,title:"Crash 4: It's About Time",platforms:['PlayStation 4'],offers:[{price}],amazonIdentity}
    }));
    assert.equal(result.r.price,expected);
  }
});
test('Ambiguous initials stay reviewable without establishing a sale', () => {
  for (const [name,system,title] of [['God of War III','Playstation 3','GOW3 PS3'],
    ['Mortal Kombat X','Xbox One','MKX Xbox One'],['The Legend of Zelda Breath of the Wild','Nintendo Switch','BOTW Switch']]) {
    const product={'product-name':name,'console-name':system};
    const mismatch=invoke('floorListingMismatch',title,product);
    assert.match(mismatch,/needs confirmation/,title);
    assert.equal(invoke('floorSaleGroup',{mismatch}),'abbreviation');
    assert.equal(invoke('floorUnrelatedSuggestion',title,product,mismatch),false);
    assert.equal(invoke('floorListingMismatch',title,product,'',true),null,title);
    assert.ok(invoke('floorListingMismatch',title+' PAL',product,'',true));
  }
});
test('Game credits and feature copy preserve the named release across systems', () => {
  for (const [name,system,title] of [
    ['Cave Story+','Nintendo Switch','Cave Story+ Nintendo Switch (Nicalis)'],
    ['Rayman Legends','Playstation 4','Rayman Legends PS4 (Ubisoft) CIB'],
    ['Rayman Legends','Playstation 4','Ubisoft: Rayman Legends PS4 CIB'],
    ['Mega Man X','Super Nintendo','Mega Man X SNES - Capcom'],
    ['Super Mario Maker','Wii U','Super Mario Maker Wii U - Design and Share Your Own Levels'],
    ['LittleBigPlanet','Playstation 3','LittleBigPlanet PS3 - Create & Share Your Levels']
  ]) {
    const product = {'product-name':name,'console-name':system};
    assert.equal(invoke('floorSaleListingMismatch',{title},product),null,title);
    for (const bad of [title+' + Another Game',title+' PAL',title+' Case Only']) {
      const scan = {product,condition:'cib',sales:{cib:[{title:bad,price:4200}]}};
      assert.ok(invoke('floorSales',scan,true)[0].odd,bad);
    }
  }
  const p = {'product-name':'Capcom Classics Collection','console-name':'Playstation 2'};
  assert.equal(invoke('floorListingMetadataTitle','Capcom Classics Collection PS2',p),'Capcom Classics Collection PS2');
  assert.ok(invoke('floorSaleListingMismatch',{title:'Classics Collection PS2'},p));
  assert.equal(invoke('floorEbaySearchQuery',{'product-name':'Super Smash Bros. for Nintendo 3DS','console-name':'Nintendo 3DS'}),'Super Smash Bros. Nintendo 3DS');
});

test('KORG sale replay separates older matches, bundles, unrelated parts and unverifiable sales', () => {
  const name='KORG Gadget for Nintendo Switch';
  const product={...item,id:'444744','product-name':name,'console-name':'Nintendo Switch','cib-price':7101};
  assert.equal(invoke('floorEbaySearchQuery',product),name.replace(' for ',' '));
  const copy=' - Write and Play Your Music';
  const tails=[copy,copy+' Synth',copy+' Synth NICALIS',copy+' USA',copy+' RARE',' - Nicalis',' (Nicalis) - NTSC Region'];
  for (const suffix of tails) {
    const title=name+suffix;
    assert.equal(invoke('floorSaleListingMismatch',{title},product),null,title);
  }
  for (const suffix of [copy+' + Another Game',copy+' 2',copy+' PAL',' - Nicalis Deluxe Edition',
    ' - Nicalis + Binding of Isaac',' Complete w/Manual + Patch & Tweak With Korg Book']) {
    const title=name+suffix;
    assert.ok(invoke('floorSaleListingMismatch',{title},product,title,true),title);
  }
  const {today}=invoke('floorSaleAgeWindow');
  const card=(id,title,price,shipping)=>({id,title,price,shipping,date:today,state:'sold',conditionText:'Pre-Owned',
    sellerCountry:'United States',locationSource:'ebay-located-in',url:'https://www.ebay.com/itm/'+id});
  const label=name+' w manual and case - Nicalis Multiplayer';
  const sales=[card('147646583196',label+' PreOwned',7299,565),{...card('147684121972',label,7000,577),conditionText:'New (Other)'},
    {...card('111111111111',label+' PreOwned',6500,603),state:'offer'}];
  const unrelated=['Nintendo Switch 2 - System for parts','Nintendo Switch and PlayStation accessories for parts',
    'Nintendo Switch for Parts or Repair','Nintendo Switch Lite Console Grey - For Parts Or Repair',
    'Nintendo Switch 2 Joycons AS-IS FOR PARTS','Used Untested MarioKart 8 Deluxe for Nintendo Switch','Nintendo Switch Console Only / For Parts Only'];
  const other=unrelated.map((title,i)=>card(String(222222222220+i),title,9000+i,0));
  const old=tails.map((tail,i)=>({title:name+tail,price:8000-i,date:'2024-06-12'}));
  const scan=cur(product,{sales:{cib:[...old,{title:name+' with case and manual',price:7500,date:today}]},
    directEbay:{result:{state:'ready',sales:[...sales,...other,card('333333333333',name+' Untested',9500,0)]}},ebayChecks:{results:{}}});
  const rows=invoke('floorSales',scan);
  for (const sale of sales.slice(0,2)) {
    const row=rows.find(s=>s.id===sale.id);
    scan.ebayChecks.results[sale.id]=invoke('floorEbayResult',row,product,sale,'cib');
  }
  const {b,r}=invoke('floorResult',scan);
  const checked=invoke('floorSales',scan);
  const {groups}=invoke('floorSalesSections',checked,b);
  assert.equal(groups.suggestions.length,7);
  assert.ok(groups.suggestions.every(s=>s.odd && /condition/i.test(s.mismatch)));
  assert.equal(groups.condition.length,1);
  assert.equal(groups.condition[0].title,name+' Untested');
  assert.equal(groups.age.length,tails.length);
  assert.equal(groups.verification[0].verification.state,'offer');
  assert.ok(b.checks.some(note=>note.startsWith('1 eBay listing excluded from automatic pricing')));
  assert.equal(b.sale.price,7864);
  assert.equal(r.price,8000);
});

test('unrelated direct eBay results stay reviewable separately without changing eligibility', () => {
  const product={...item,'product-name':'Wanted: Dead'};
  const result={state:'ready',sales:[{id:'123456789099',title:'Red Dead Redemption PS4',price:4500,shipping:500,
    date:'2026-10-01',state:'sold',conditionText:'Pre-Owned',sellerCountry:'United States'}]};
  const example=cur(product,{directEbay:{result}}), sales=invoke('floorSales',example), b=invoke('floorBasis',example);
  assert.ok(sales[0].odd);assert.ok(sales[0].unrelatedSuggestion);assert.equal(b.basis,1999);
  let html=invoke('floorSalesHtml',example,sales,b);
  assert.ok(html.includes('Unrelated eBay results (1)'));assert.ok(!html.includes('Different game / sequel'));
  assert.ok(!html.includes('Red Dead Redemption'));assert.ok(!html.includes('Excluded listings (1)'));
  example.openSaleGroups={suggestions:true};html=invoke('floorSalesHtml',example,sales,b);
  assert.ok(html.includes('Red Dead Redemption'));assert.ok(html.includes('data-sale="1"'));
  context.toggleCur=example;run('floorCur=toggleCur');
  const body={innerHTML:''}, detail={dataset:{saleGroup:'suggestions',saleCondition:'cib'},open:true,querySelector:()=>body};
  context.toggleEvent={target:detail};run('onFloorSalesToggle(toggleEvent)');assert.ok(body.innerHTML.includes('Red Dead Redemption'));
  detail.open=false;run('onFloorSalesToggle(toggleEvent)');assert.equal(body.innerHTML,'');run('floorCur=null');
});

test('limited history keeps pending old matches accessible and labels PC fallback without changing prices', () => {
  const previousDate=context.Date;
  context.Date=class extends Date {static now(){return Date.parse('2026-10-31T12:00:00Z');}};
  try {
    const product={...item,'product-name':'Vernal Edge','cib-price':1999};
    const sales={cib:[{title:'Vernal Edge PS4',price:1999,date:'2026-01-19'},
      {title:'Vernal Edge Playstation 4',price:1499,date:'2025-06-28'},
      {title:'Vernal Edge PS5',price:5000,date:'2026-10-10'}]};
    const example=cur(product,{sales,directEbay:{result:{state:'unknown',sales:[]}}});
    const rows=invoke('floorSales',example), result=invoke('floorResult',example), before=JSON.stringify(rows);
    assert.equal(result.r.price,2000);assert.equal(result.b.from,'pricecharting');
    const html=invoke('floorSalesHtml',example,rows,result.b);
    assert.ok(html.includes('Limited sales history'));assert.ok(html.includes('0 usable matching sales'));
    assert.ok(html.includes('2026-01-19'));assert.ok(html.includes('PriceCharting average fallback: $19.99'));
    assert.ok(html.includes('Older matching sales · reference only (2)'));assert.ok(html.includes('Excluded listings (1)'));
    assert.equal(JSON.stringify(rows),before,'Presentation must not mutate eligibility');
    example.openSaleGroups={history:true};
    const opened=invoke('floorSalesHtml',example,rows,result.b);
    assert.ok(opened.includes('2025-06-28'));assert.ok(opened.includes('Historical · reference only'));
    example.directEbay={result:{state:'ready',sales:[]}};
    assert.ok(invoke('floorSales',example).filter(s=>!s.mismatch).every(s=>s.ageInfo.retained),'Completed sparse search still uses slow-selling rule');
    const recent=Array.from({length:3},(_,i)=>({title:'Vernal Edge PS4',price:2000+i,date:`2026-10-${10+i}`}));
    example.sales={cib:[...sales.cib,...recent]};
    assert.ok(!invoke('floorSalesHtml',example,invoke('floorSales',example),invoke('floorBasis',example)).includes('Limited sales history'));
  } finally {context.Date=previousDate;}
});

test('sales display keeps eligible rows visible and groups excluded rows without changing selection', () => {
  const sales = Array.from({length:10},(_,i)=>({i,title:`Eligible ${i}`,price:2000-i,date:'2026-10-01'}));
  const reasons = ['Different game, sequel, or unconfirmed title extension','Different special edition or reprint',
    'Italian language/packaging variant','Different platform','Bundle or extra items','Box/case included — not loose'];
  reasons.forEach((mismatch,i)=>sales.push({i:i+10,title:`Excluded ${i}`,price:9999,odd:true,mismatch}));
  sales.push({i:16,title:'Ended sale',price:9999,odd:true,verification:{state:'ended'}});
  sales.push({i:17,title:'High outlier',price:9999,outlier:{nextPrice:2000}});
  sales.push({i:18,title:'Other excluded',price:9999,odd:true});
  const b={from:'sale',sale:sales[0]}, example=cur();
  const html=invoke('floorSalesHtml',example,sales,b);
  assert.equal((html.match(/data-sale="/g)||[]).length,8,'Only eight eligible rows initially, no hidden row DOM');
  assert.ok(html.includes('Excluded listings (9)')); assert.ok(html.includes('Show all 10 eligible sales'));
  assert.ok(!html.includes(' open')); assert.ok(!html.includes('Excluded 0'));
  for (const key of ['game','variant','foreign','platform','bundle','condition','verification','outlier','other'])
    assert.ok(html.includes(`data-sale-group="${key}"`));
  example.showAll=true;example.openSaleGroups={excluded:true,game:true};
  const opened=invoke('floorSalesHtml',example,sales,b);
  assert.equal((opened.match(/data-sale="/g)||[]).length,11);
  assert.ok(opened.includes('Excluded 0'));assert.ok(!opened.includes('Excluded 1'));
  assert.ok(opened.includes('Show fewer eligible sales'));
  const manuallyChosen=invoke('floorSalesSections',sales,{from:'sale',sale:sales[10]});
  assert.ok(manuallyChosen.eligible.some(s=>s.i===10),'Manually chosen excluded row stays visible');
  assert.ok(!manuallyChosen.groups.game);
  assert.ok(invoke('floorSaleTable',[{i:50,title:'<img src=x onerror=alert(1)>',price:100}],{}).includes('&lt;img'));
});

test('excluded group toggles populate on demand and preserve review state across renders', () => {
  const example=cur(item,{openSaleGroups:{excluded:true},sales:{cib:[{title:'Example Game PS4 CIB',price:2000},
    {title:'Example Game PS4 Italian Version',price:8000,url:'https://www.ebay.com/itm/123456789012'}]}});
  context.toggleCur=example;run('floorCur=toggleCur');
  const body={innerHTML:''}, detail={dataset:{saleGroup:'foreign',saleCondition:'cib'},open:true,querySelector:()=>body};
  context.toggleEvent={target:detail};run('onFloorSalesToggle(toggleEvent)');
  assert.ok(body.innerHTML.includes('Italian Version'));assert.ok(body.innerHTML.includes('123456789012'));
  assert.equal(run('floorCur.openSaleGroups.foreign'),true);
  example.openSaleGroups.excluded=true;
  assert.ok(invoke('floorSalesHtml',example,invoke('floorSales',example),invoke('floorBasis',example)).includes('data-sale-group="foreign" data-sale-condition="cib" open'));
  detail.open=false;run('onFloorSalesToggle(toggleEvent)');assert.equal(body.innerHTML,'');
  assert.equal(run('floorCur.openSaleGroups.foreign'),false);
  detail.open=true;detail.dataset.saleCondition='new';run('onFloorSalesToggle(toggleEvent)');assert.equal(body.innerHTML,'');
  run('floorCur=null');
});

test('90-day evidence window excludes old sales but retains labeled scarce-sale history', () => {
  const previousDate=context.Date;
  context.Date=class extends Date { static now(){return Date.parse('2026-10-27T12:00:00Z');} };
  try {
    assert.equal(invoke('floorSaleAgeWindow').cutoff,'2026-07-29');
    assert.equal(invoke('floorSaleAgeWindow',Date.parse('2026-08-31T12:00:00Z')).cutoff,'2026-06-02');
    const sale=(i,date,price)=>({title:'Example Game PS4 CIB',date,price,url:`https://www.ebay.com/itm/${100000000000+i}`});
    const old=sale(1,'2026-07-28',5000), recent=[sale(2,'2026-07-29',2000),sale(3,'2026-09-01',1900),sale(4,'2026-10-01',1800)];
    const example=cur(item,{sales:{cib:[old,...recent]},ebayChecks:{results:{'100000000002':{state:'sold',price:2000}}}}), snapshot=JSON.stringify(example.sales);
    const rows=invoke('floorSales',example);
    assert.equal(rows[0].exclusion,'Older than 90 days');
    assert.equal(invoke('floorSaleGroup',rows[0]),'age');
    assert.equal(invoke('floorResult',example).r.price,2000);
    assert.equal(rows.find(s=>s.date==='2026-07-29').odd,false,'90-day boundary is inclusive');
    assert.equal(JSON.stringify(example.sales),snapshot,'Never mutate cached evidence');
    assert.equal(invoke('floorSales',cur(item,{sales:{cib:[sale(1,'2023-10-26',5000)]}}))[0].odd,true);
    const sparse=cur(item,{sales:{cib:[old,...recent.slice(0,2)]}});
    assert.equal(invoke('floorResult',sparse).r.price,5000);
    assert.equal(invoke('floorSales',sparse)[0].ageInfo.retained,true);
    assert.ok(invoke('floorBasis',sparse).checks.some(s=>s.includes('slow-selling')));
    assert.ok(invoke('floorSaleTable',invoke('floorSales',sparse),{}).includes('Older sale · slow-selling evidence'));
    const duplicate=cur(item,{sales:{cib:[old,recent[0],recent[0],recent[1]]}});
    assert.equal(invoke('floorSales',duplicate)[0].ageInfo.recentCount,2,'Duplicates do not establish sales frequency');
    const mismatch=cur(item,{sales:{cib:[old,...recent.slice(0,2),{...recent[2],title:'Example Game PS4 French Version'}]}});
    assert.equal(invoke('floorSales',mismatch)[0].ageInfo.retained,true,'Wrong variants do not count as recent matches');
    for (const issue of [{failed:true},{serviceError:true},{partial:true},{pending:true},{}]) {
      sparse.directEbay={result:{state:'ready',sales:[]},shortSearch:{query:'Example PS4',...issue}};
      const rows=invoke('floorSales',sparse), blocked=Object.keys(issue).length>0;
      assert.equal(rows[0].odd,blocked,'An unread alternate page cannot establish scarcity');
      assert.equal(invoke('floorLimitedHistoryHtml',sparse,rows,{}).includes('Search incomplete'),blocked);
    }
    sparse.directEbay={result:{state:'ready',sales:[]},shortSearch:{failed:true}};
    assert.equal(invoke('floorSales',sparse)[0].odd,false,'No alternate query was sent');
    sparse.directEbay={result:{state:'ready',sales:[],more:true}};
    assert.equal(invoke('floorSales',sparse)[0].ageInfo.pending,true,'First-page scarcity is not proof of a slow seller');
    assert.equal(invoke('floorSales',sparse)[0].odd,true);
    assert.equal(invoke('floorResult',{...example,pick:0}).r.price,5000,'Staff can still explicitly review and include an older row');
  } finally {context.Date=previousDate;}
});

test('slow sellers retain unavailable old PC sales without claiming verified sales or relaxing other checks', () => {
  const previousDate=context.Date;
  context.Date=class extends Date {static now(){return Date.parse('2026-10-27T12:00:00Z');}};
  try {
    const product={...item,'product-name':"Fight'N Rage",'cib-price':2516};
    const row=(i,price,date='2024-05-23')=>({title:"Fight'N Rage PS4 CIB",price,date,url:`https://www.ebay.com/itm/${200000000000+i}`});
    const example=cur(product,{sales:{cib:[row(1,5499),row(2,4949),row(3,3499)]},
      ebayChecks:{results:{'200000000001':{state:'unknown',skipped:true},'200000000002':{state:'ended'},'200000000003':{state:'ended'}}},
      directEbay:{result:{state:'ready',sales:[],more:false}}});
    const snapshot=JSON.stringify(example), rows=invoke('floorSales',example);
    assert.ok(!rows[0].odd && rows[0].historicalInfo.retained && rows[0].verification.state==='historical');
    assert.ok(rows.slice(1).every(s=>s.odd && s.verification.state==='ended' && !s.historicalCandidate),'Ended pages stay excluded even for sparse old history');
    const result=invoke('floorResult',example);
    assert.equal(result.r.price,5500); assert.equal(result.b.ebayReview,true);
    const html=invoke('floorSaleTable',rows,result.b);
    assert.ok(html.includes('floor-sale-date-old'));assert.ok(html.includes('Historical · not verified'));
    assert.ok(!html.includes('Sold price verified'));assert.equal(JSON.stringify(example),snapshot);
    for(const state of ['ended','offer','price','mismatch','location']) {
      const checks={results:{...example.ebayChecks.results,'200000000001':{state}}};
      assert.ok(invoke('floorSales',{...example,ebayChecks:checks})[0].odd,state);
    }
    const knownUnsold={results:{'200000000001':{state:'ended',confirmedUnsold:true}}};
    assert.ok(invoke('floorSales',{...example,ebayChecks:knownUnsold})[0].odd);
    const high={...example,sales:{cib:[row(1,7749),row(2,4949)]}};
    assert.ok(invoke('floorSales',high)[0].outlier,'3x PC guard still applies to historical evidence');
    const recent=[row(4,3000,'2026-09-01'),row(5,2999,'2026-10-01'),row(6,2900,'2026-10-20')];
    assert.ok(invoke('floorSales',{...example,sales:{cib:[...example.sales.cib,...recent]}})[0].odd,'Three recent matches disable historical exception');
    for(const state of [{loading:true},{result:{state:'ready',sales:[],more:true}},{result:{state:'ready',sales:[],partial:true}},{result:{state:'unknown',sales:[]}}]) {
      assert.ok(invoke('floorSales',{...example,directEbay:state})[0].historicalInfo.pending,'Incomplete search must not establish scarcity');
    }
    const fresh={...example,sales:{cib:[row(1,5499,'2026-10-01')]}};
    assert.ok(invoke('floorSales',fresh)[0].odd,'Recent unreadable pages remain excluded');
    const withinWindow={...example,sales:{cib:[row(1,5499,'2026-08-01'),...recent]},ebayChecks:{results:{}}};
    assert.equal(invoke('floorSales',withinWindow)[0].odd,false,'Untested history within 90 days keeps its existing eligibility');
    withinWindow.ebayChecks.results['200000000001']={state:'ended'};
    assert.equal(invoke('floorSales',withinWindow)[0].odd,true,'Restoring an archived failed check still requires a slow seller');
    assert.equal(invoke('floorOutsideEbayWindow',{date:'2026-07-29'}),false,'90-day boundary is not older than window');
    assert.equal(invoke('floorOutsideEbayWindow',{date:'2026-07-28'}),true);
    for(const date of [null,'invalid','2026-02-30','2027-01-01'])assert.equal(invoke('floorOutsideEbayWindow',{date}),false);
  } finally {context.Date=previousDate;}
});

test('Overseas sales are excluded while North American shipping and premiums remain intact', () => {
  const product={...item,'product-name':'Rainbow Six Siege','cib-price':531,'gamestop-price':199};
  const direct=[[695,2596],[385,1730],[356,1170],[900,598],[1439,0]].map(([price,shipping],i)=>({
    id:String(200000000000+i),url:`https://www.ebay.com/itm/${200000000000+i}`,price,shipping,
    title:'Rainbow Six Siege PS4 CIB',date:'2026-10-12',state:'sold',conditionText:'Pre-Owned',sellerCountry:i<3?'Australia':'Canada',locationSource:'ebay-located-in'}));
  const example=cur(product,{sales:{cib:[]},directEbay:{result:{state:'ready',sales:direct}},amazon:{found:true,title:'Rainbow Six Siege PS4',offers:[{price:1088,sub:'very_good'}]}});
  const rows=invoke('floorSales',example);
  assert.equal(rows.filter(s=>s.exclusion==='Seller outside North America').length,3);
  assert.equal(invoke('floorSaleGroup',rows[0]),'location');
  assert.equal(invoke('floorResult',example).b.basis,1498);
  assert.equal(invoke('floorResult',example).r.price,1500,'Confirmed overseas rows cannot drive the price');
  const oldPremiums=json('settings.floorPremiums');
  try {run('settings.floorPremiums=[{phrase:"Rainbow Six Siege",pct:50}]');
    assert.equal(invoke('floorResult',example).r.price,2000,'Specific premium applies before nearest-$5 rounding');
  } finally {context.restorePremiums=oldPremiums;run('settings.floorPremiums=restorePremiums');}
  direct[0].sellerCountry='Canada';
  assert.equal(invoke('floorResult',example).r.price,1500,'Canadian sale is eligible by location but exceeds 3x this game market value');
  assert.equal(invoke('floorResult',{...example,product:{...product,'cib-price':1200}}).r.price,3500,'Canadian shipping still counts when total is below the market threshold');
  direct[0].sellerCountry=null;
  assert.equal(invoke('floorSaleLocation',direct[0]),'unknown','Do not infer location from high shipping');
  for(const country of ['United States','Canada','Mexico','Toronto, Canada','Puerto Rico'])
    assert.equal(invoke('floorSaleLocation',{sellerCountry:country,locationSource:'ebay-located-in'}),'north-america');
  for(const country of ['Australia','Italy','United Kingdom','Japan','Brazil','Germany'])
    assert.equal(invoke('floorSaleLocation',{sellerCountry:country,locationSource:'ebay-located-in'}),'outside-north-america');
});

test('Rating labels do not hide a legitimate title, import, later edition or subtitle', () => {
  for (const [name,system] of [['Xenoblade Chronicles 2','Nintendo Switch'],['Dark Cloud 2','Playstation 2'],['Fable II','Xbox 360']]) {
    const p = {...item,'product-name':name,'console-name':system};
    const title = name+' ('+system+') ESRB';
    assert.equal(invoke('floorListingMismatch',title+' Sealed',p),null);
    assert.equal(invoke('floorListingMismatch',title+' Complete CIB',p),null);
    for (const tail of [' Japanese Import', ' Deluxe Edition', ' Unrelated Subtitle', ' + Other Game Bundle'])
      assert.ok(invoke('floorListingMismatch',title+tail,p),title+tail);
    assert.ok(invoke('floorListingMismatch',title,{...p,'console-name':'JP '+system}));
  }
  assert.equal(invoke('floorListingMismatch','Nintendo Xenoblade Chronicles 2 (Nintendo Switch) ESRB Sealed',
    {...item,'product-name':'Xenoblade Chronicles 2','console-name':'Nintendo Switch'}),null);
});

test('Current seller origin survives overlapping reads and differs from the delivery destination', () => {
  const origin=sellerCountry=>({sellerCountry,locationSource:'ebay-located-in'});
  for (const place of ['United States, Ships to Italy','Toronto, Canada M5V 2T6','United States 37912-0001'])
    assert.equal(invoke('floorSaleLocation',origin(place)),'north-america',place);
  for (const place of ['Japan, Delivery to Canada','London, UK · Ships to United States'])
    assert.equal(invoke('floorSaleLocation',origin(place)),'outside-north-america',place);
  for (const [name,platform] of [['Perfect Dark','Nintendo 64'],['Dark Cloud 2','Playstation 2']]) {
    const product={...item,'product-name':name,'console-name':platform,'cib-price':3000};
    const canada={id:'280000000001',url:'https://www.ebay.com/itm/280000000001',title:name+' '+platform+' CIB',
      date:invoke('floorSaleAgeWindow').today,price:2499,shipping:1250,state:'sold',conditionText:'Pre-Owned',...origin('Canada')};
    const japan={...canada,...origin('Japan')};
    const sample=(a,b,check)=>cur(product,{sales:{cib:[]},ebayChecks:{results:check?{[canada.id]:check}:{}},
      directEbay:{result:{state:'ready',sales:[a]},shortSearch:{sales:[b]}}});
    for (const [first,second] of [[canada,japan],[japan,canada]]) {
      const row=verdict=>invoke('floorSales',sample(first,second,verdict))[0];
      assert.equal(row().exclusion,'Seller outside North America');
      assert.equal(row({state:'sold',price:2499,...origin('Not specified')}).odd,true);
      assert.equal(row({state:'sold',price:2499,...origin('Canada')}).odd,false);
    }
    assert.equal(invoke('floorSales',sample(canada,{...japan,price:999}))[0].odd,false);
    const missing={...canada,shipping:null};
    assert.equal(invoke('floorMergeCurrentEvidence',missing,{...canada,...origin('Toronto, Canada')}).shipping,1250);
    assert.equal(invoke('floorMergeCurrentEvidence',missing,{...canada,...origin('United States')}).shipping,null);
    assert.equal(invoke('floorMergeCurrentEvidence',missing,{...canada,date:'2020-09-03'}).shipping,null);
    assert.equal(invoke('floorMergeCurrentEvidence',{...canada,shipping:0},canada).shipping,0);
  }
});

test('matching variants and ordinary packaging remain eligible while unconfirmed special editions do not', () => {
  for (const title of ['Example Game PS4 CIB with manual', 'Example Game with original case and inserts',
    'Example Game (English Version) PS4', 'Example Game USA NTSC-U ESRB', 'Example Game PS4 / PS5 compatible']) {
    assert.equal(invoke('floorListingMismatch', title, item), null, title);
  }
  assert.equal(invoke('floorListingMismatch', 'Assassins Creed Unity French Revolution PS4', { ...item, 'product-name': 'Assassins Creed Unity' }), null);
  for (const [name, system, title] of [
    ['Example Game [French Version]', 'Playstation 4', 'Example Game PS4 Version Française'],
    ['Example Game [Spanish]', 'Playstation 4', 'Example Game Spanish Version PS4'],
    ['Example Game [Special Edition]', 'Playstation 4', 'Example Game Special Edition PS4'],
    ['Example Game', 'PAL Playstation 4', 'Example Game PS4 PAL'],
    ['Example Game', 'JP Playstation 4', 'Example Game PS4 Japanese Import'],
    ['Guitar Hero Live [Bundle]', 'Wii U', 'Guitar Hero Live Wii U Bundle with guitar'],
  ]) assert.equal(invoke('floorListingMismatch', title, { ...item, 'product-name': name, 'console-name': system }), null, title);
  assert.ok(invoke('floorListingMismatch', 'Example Game PS4', { ...item, 'product-name': 'Example Game [Special Edition]' }));
});

test('named sets cannot price a standalone game even with the same edition and a verified sale', () => {
  const name = 'Xenoblade Chronicles: Definitive Edition';
  const game = { ...item, 'product-name':name, 'console-name':'Nintendo Switch', 'cib-price':3949 };
  const set = { ...game, 'product-name':name + ' [Works Set]' };
  const special = { title:name + ' Definitive Works Set Complete NSW', date:'2026-10-29', price:11683 };
  const ordinary = { title:name + ' -Nintendo Switch', date:'2026-10-08', price:6442 };
  for (const reviewed of [false,true]) {
    assert.equal(invoke('floorSaleListingMismatch',special,game,special.title,reviewed),'Different special edition set');
    assert.equal(invoke('floorSaleListingMismatch',special,set,special.title,reviewed),null);
    assert.equal(invoke('floorSaleListingMismatch',ordinary,set,ordinary.title,reviewed),'Selected edition set unconfirmed');
    assert.equal(invoke('floorSaleListingMismatch',ordinary,game,ordinary.title,reviewed),null);
    assert.equal(invoke('floorListingMismatch','Example Game PS4 Special Box Set Complete',item,'',reviewed),'Different special edition set');
    assert.equal(invoke('floorListingMismatch','Example Game Premium Set PS4',item,'',reviewed),'Different special edition set');
  }
  assert.equal(invoke('floorListingMismatch',name + ' Definitive Works Set + Artbook Nintendo Switch',set),null);
  assert.equal(invoke('floorListingMismatch','Example Game PS4 Tested Works Complete',item),null);
  const sales = { cib:[special, ordinary] };
  const current = cur(game,{ sales, quickSales:{sales} });
  current.ebayChecks = {results:{[invoke('floorSaleKey',special)]:{state:'sold'}, [invoke('floorSaleKey',ordinary)]:{state:'sold'}}};
  for (const preview of [false,true]) {
    const rows = invoke('floorSales',current,preview);
    assert.equal(invoke('floorSaleGroup',rows.find(s => s.price === 11683)),'variant');
    assert.equal(rows.find(s => !s.odd && !s.mismatch).price,6442);
    assert.equal(invoke('floorQuickSales',current,preview).find(s => s.price === 11683).exclusion,'Different special edition set');
  }
  assert.equal(invoke('floorResult',current).b.basis,6442);
});

test('matching special editions keep plausible pack-ins without accepting other editions or seller bundles', () => {
  const product = { ...item, 'product-name': "Example Game [Collector's Edition]" };
  for (const contents of ['with bonus poster', '+ collectible poster + mini art book',
    'includes original soundtrack CD and art cards', 'with steelbook case + statue',
    '+ bonus disc + exclusive pin', 'with original map + patches + keychain']) {
    const title = `Example Game Collector's Edition PS4 CIB ${contents}`;
    assert.equal(invoke('floorListingMismatch', title, product), null, title);
    assert.equal(invoke('floorOdd', { title }, 'cib', null, product), false, title);
    assert.equal(invoke('floorResult', cur(product, { sales: { cib: [{ title, price: 5000 }] } })).b.basis, 5000, title);
    assert.equal(invoke('floorAmazonLowest', cur(product, { amazon: { found: true, title, offers: [{ price: 5000 }] } })), 5000, title);
    assert.ok(invoke('floorListingMismatch', title, item), 'Collector edition must not price the standard game');
  }
  for (const title of [
    "Example Game PS4 + bonus poster", // no confirmation of the selected edition
    "Example Game Limited Edition PS4 + poster",
    "Example Game Collector's Edition PS4 + poster + another game",
    "Example Game Collector's Edition PS4 + artbook + controller",
    "Example Game Collector's Edition PS4 + poster + extra soundtrack",
    "Example Game Collector's Edition PS4 + figurine from another game",
    "Example Game Collector's Edition PS4 + artbook only",
    "Example Game Collector's Edition PS4 + soundtrack CD only",
    "Example Game Collector's Edition PS4 + poster French Version",
    "Example Game Collector's Edition PS4 bundle with extras",
  ]) assert.ok(invoke('floorListingMismatch', title, product), title);
  assert.equal(invoke('floorOdd', { title: "Example Game Collector's Edition PS4 CIB + signed poster" }, 'cib', null, product), true);
  assert.equal(invoke('floorOdd', { title: "Example Game Collector's Edition PS4 disc only + poster" }, 'cib', null, product), true);
  const deluxe = { ...item, 'product-name': 'Example Game [Deluxe Edition]' };
  assert.equal(invoke('floorListingMismatch', 'Example Game Deluxe Edition PS4 + bonus poster', deluxe), null);
  for (const title of ['Example Game Deluxe Edition Steelbook PS4 CIB',
    'Example Game Deluxe Edition PS4 Steel Book Case + bonus poster',
    'Example Game Deluxe Edition Steelbook Edition PS4 CIB']) {
    assert.equal(invoke('floorListingMismatch', title, deluxe), null, title);
    assert.equal(invoke('floorAmazonLowest', cur(deluxe, { amazon: { found: true, title, offers: [{ price: 5000 }] } })), 5000, title);
    assert.ok(invoke('floorListingMismatch', title, item), 'Plain games still reject steelbook editions');
  }
  for (const title of ['Example Game Steelbook PS4', 'Example Game Collector\'s Edition Steelbook PS4',
    'Example Game Deluxe Edition PS4 + extra steelbook', 'Example Game Deluxe Edition PS4 Steelbook only']) {
    assert.ok(invoke('floorListingMismatch', title, deluxe), title);
  }
});

test('Steelbook Edition accepts steelbook titles without the generic Edition word', () => {
  const product = { ...item, 'product-name': 'The Order: 1886 [Steelbook Edition]' };
  for (const title of [
    'PLAYSTATION 4 - THE ORDER 1886 Game STEELBOOK w/Stickers PS4',
    'The Order 1886 Steelbook Case PlayStation 4 PS4 Game Clean Disc + Manual',
    'The Order 1886 PS4 Steelbook CIB (Sony PlayStation 4, 2015) Complete w/ Stickers',
    'PS4 Playstation The Order 1886 Steelbook with Stickers',
    'The Order 1886 (Sony Playstation 4, 2015) Steelbook + Original Case CIB Complete',
    'The Order 1886 PS4 Steel Book CIB',
    'The Order 1886 PS4 Steel-Book CIB',
  ]) {
    assert.equal(invoke('floorListingMismatch', title, product), null, title);
    assert.equal(invoke('floorOdd', {title}, 'cib', null, product), false, title);
    assert.equal(invoke('floorAmazonLowest', cur(product, {amazon:{found:true,title,offers:[{price:4000}]}})),4000,title);
    assert.equal(invoke('floorResult', cur(product,{sales:{cib:[{title,price:4000}]}})).b.basis,4000,title);
    assert.ok(invoke('floorListingMismatch',title,{...product,'product-name':'The Order: 1886'}),'standard copy still rejects steelbooks');
  }
  for (const title of ['The Order 1886 PS4 CIB', 'The Order 1886 Collectors Edition PS4 Steelbook',
    'The Order 1886 Steelbook PS4 French Version', 'The Order 1886 Steelbook Xbox One']) {
    assert.ok(invoke('floorListingMismatch',title,product),title);
  }
  assert.equal(invoke('floorOdd',{title:'The Order 1886 PS4 Steelbook case only'},'cib',null,product),true);
  assert.equal(invoke('floorListingMismatch','The Order 1886 Steelbook PS4 CIB',{...product,'product-name':'The Order: 1886 [Steel Book Edition]'}),null);
});

test('original paper pack-ins remain CIB evidence for eBay and Amazon', () => {
  const product = { ...item, 'product-name': 'Terminator', 'console-name': 'Sega CD' };
  for (const title of [
    'The Terminator (Sega CD, 1993) CIB w/ Reg Card Manual Foam, Near Mint Vintage',
    'Terminator + Registration Card Sega CD CIB',
    'Terminator Sega CD CIB + reg. card + original poster + manual',
    'Terminator Sega CD complete plus warranty card and map',
    'Terminator Sega CD with original inserts + foam insert',
    'Terminator + poster Sega CD complete',
    'Terminator + fold-out map Sega CD complete',
  ]) {
    assert.equal(invoke('floorListingMismatch', title, product), null, title);
    assert.equal(invoke('floorOdd', { title }, 'cib'), false, title);
    const example = cur(product, { sales: { cib: [{ title, price: 25000 }] } });
    assert.equal(invoke('floorResult', example).b.basis, 25000, title);
    assert.equal(invoke('floorAmazonLowest', cur(product, { amazon: { found: true, title, offers: [{ price: 25000 }] } })), 25000, title);
  }
});

test('CIB disc, case and manual combinations are ordinary contents, including the Alice screenshot', () => {
  const product = { ...item, 'product-name': 'Alice: Madness Returns', 'console-name': 'Playstation 3' };
  const title = 'Alice: Madness Returns PlayStation 3 PS3 Complete Disc + Case + Manual';
  for (const listing of [title,
    'Alice Madness Returns PS3 Complete Case + Manual + Game Disc',
    'Alice Madness Returns PS3 CIB Disc + Original Jewel Case + Instruction Booklet',
    'Alice Madness Returns PS3 Complete Manual + Box + Disc',
    'Alice Madness Returns PS3 Complete Disc plus Case and Manual']) {
    assert.equal(invoke('floorListingMismatch', listing, product), null, listing);
    assert.equal(invoke('floorSales', cur(product, { sales: { cib: [{ title: listing, price: 13995 }] } }))[0].odd, false, listing);
    assert.equal(invoke('floorAmazonLowest', cur(product, { amazon: { found: true, title: listing, offers: [{ price: 13995 }] } })), 13995, listing);
  }
  const example = cur(product, { sales: { cib: [{ title, price: 13995 }, { title: 'Alice Madness Returns PS3 CIB', price: 12800 }] },
    amazon: { found: true, title: 'Alice Madness Returns PS3', offers: [{ price: 12898 }] } });
  assert.equal(invoke('floorResult', example).b.basis, 13995);
  assert.equal(invoke('floorResult', example).r.price, 14000);
  for (const extra of [' + Another Game', ' + Controller', ' + Bonus Disc', ' + Soundtrack', ' + Figurine', ' + Steelbook', ' French Version', ' Special Edition'])
    assert.ok(invoke('floorListingMismatch', title + extra, product), extra);
  for (const incomplete of ['Case + Manual Only', 'Disc Only + Case, No Manual'])
    assert.equal(invoke('floorSales', cur(product, { sales: { cib: [{ title: 'Alice Madness Returns PS3 ' + incomplete, price: 13995 }] } }))[0].odd, true, incomplete);
  assert.ok(invoke('floorListingMismatch', 'Skylanders Trigger Happy + Game Disc', { 'product-name': 'Trigger Happy', 'console-name': 'Skylanders' }), 'A game disc bundled with a figure is still an extra');
  assert.ok(invoke('floorListingMismatch', 'Nintendo Switch Console + Game Cartridge', { 'product-name': 'Nintendo Switch Console', 'console-name': 'Nintendo Switch', genre: 'Systems' }), 'A game bundled with hardware is still an extra');
});

test('boxed games cannot drive loose pricing, including the Splatterhouse 3 screenshot', () => {
  const product = { 'product-name': 'Splatterhouse 3', 'console-name': 'Sega Genesis', 'loose-price': 8000, 'gamestop-price': 9499 };
  const boxed = 'Splatterhouse 3 Sega Genesis Authentic Cartridge And Box- Tested+works';
  const example = cur(product, { condition: 'loose', gamestopStock: { state: 'out', title: 'Splatterhouse 3 Sega Genesis' }, sales: { loose: [
    { title: boxed + ' See Proof', price: 17999 }, { title: boxed, price: 14500 },
    ...[11999, 10999].map(price => ({ title: 'Splatterhouse 3 Sega Genesis 1993 Authentic Game Cartridge Only Tested Working!', price })),
    { title: 'Splatterhouse 3 (Sega Genesis, 1993)', price: 10500 },
  ] } });
  const rows = invoke('floorSales', example);
  assert.ok(rows.slice(0, 2).every(row => row.odd && row.mismatch === 'Box/manual included — not loose' && !row.outlier));
  assert.ok(rows.slice(2, 4).every(row => !row.odd));
  assert.match(rows[4].mismatch, /Loose condition unconfirmed/);
  assert.equal(invoke('floorResult', example).b.basis, 11999);
  assert.equal(invoke('floorResult', example).r.price, 12000);
  for (const suffix of ['Cartridge And Box', 'Cart & Original Box', 'Cartridge + Box', 'Game w/Box', 'Game with original case',
    'Boxed No Manual', 'Complete In Box', 'CIB', 'C.I.B.', 'Disc + Case + Manual', 'Cartridge with instruction booklet']) {
    const title = 'Splatterhouse 3 ' + suffix;
    assert.equal(invoke('floorOdd', { title }, 'loose', null, product), true, title);
    assert.equal(invoke('floorOdd', { title }, 'cib', null, product), false, title);
  }
  for (const suffix of ['Cartridge Only', 'Cartridge No Box', 'Cart without original box or manual', 'Loose no box/manual',
    'Cartridge Box and Manual Not Included', 'Game only box missing', 'Cartridge no case no manual', 'Cartridge Tested Working'])
    assert.equal(invoke('floorOdd', { title: 'Splatterhouse 3 ' + suffix }, 'loose', null, product), false, suffix);
  assert.equal(invoke('floorOdd', { title: 'Splatterhouse 3 No Manual With Original Box' }, 'loose', null, product), true);
  for (const name of ['The Orange Box', 'LEGO Star Wars The Complete Saga'])
    assert.equal(invoke('floorOdd', { title: name + ' Disc Only Tested' }, 'loose', null, { ...item, 'product-name': name }), false, name);
  // Amazon's used catalog remains shared by Loose/CIB; explicit sale packaging does not redefine it.
  assert.equal(invoke('floorAmazonLowest', cur(product, { condition: 'loose', amazon: { found: true, title: boxed, offers: [{ price: 13000 }] } })), 13000);
  const ebaySale = { title: 'Splatterhouse 3', price: 14500, url: 'https://www.ebay.com/itm/123456789012' };
  assert.equal(invoke('floorEbayResult', ebaySale, product, { id: '123456789012', title: boxed, state: 'sold', price: 14500 }, 'loose').state, 'mismatch');
});

test('missing packaging at the end of a sold title cannot verify CIB', () => {
  for (const [name, platform] of [['Mario Kart 8 Deluxe','Nintendo Switch'], ['Tekken 4','Playstation 2'], ['Tekken 3','Playstation']]) {
    const product = { ...item, 'product-name': name, 'console-name': platform };
    const sale = { title: name, price: 4400, url: 'https://www.ebay.com/itm/123456789012' };
    for (const suffix of ['Case missing!', 'Box is missing', 'Case and manual are missing', 'Packaging missing']) {
      const title = name + ' ' + suffix;
      assert.equal(invoke('floorEbayResult', sale, product, { id: '123456789012', title, state: 'sold', price: 4400 }, 'cib', true).state, 'mismatch', title);
    }
    for (const suffix of ['With original case', 'Case missing manual', 'Case is missing inserts'])
      assert.equal(invoke('floorExplicitLooseMedia', name + ' ' + suffix, product), false, suffix);
  }
});

test('printed pack-ins do not drive loose pricing but remain valid CIB evidence', () => {
  const product = { ...item, 'product-name': 'PaRappa the Rapper', 'console-name': 'Playstation', 'loose-price': 9004 };
  const title = 'PaRappa the Rapper (Sony PlayStation 1 PS1 1997) WITH POSTER. TESTED GREAT!';
  const rows = invoke('floorSales', cur(product, { condition: 'loose', sales: { loose: [
    { title, price: 17898 }, { title: 'PaRappa the Rapper PS1 Disc Only', price: 10000 },
  ] } }));
  assert.equal(rows[0].mismatch, 'Printed inserts included — not loose');
  assert.equal(rows[0].odd, true);
  assert.equal(rows[1].odd, false);
  for (const suffix of ['WITH POSTER', 'w/ original map', '+ registration card', 'with inserts']) {
    const listing = 'PaRappa the Rapper PS1 ' + suffix;
    assert.ok(invoke('floorLoosePackagingMismatch', listing, 'loose', product), suffix);
    assert.equal(invoke('floorOdd', { title: listing }, 'cib', null, product), false, suffix);
  }
  for (const suffix of ['No Poster Tested Working', 'without original poster or manual', 'Poster not included', 'no inserts', 'missing registration card'])
    assert.equal(invoke('floorLoosePackagingMismatch', 'PaRappa the Rapper PS1 ' + suffix, 'loose', product), null, suffix);
  const sale = { title, price: 17898, url: 'https://www.ebay.com/itm/407268457499' };
  assert.equal(invoke('floorEbayResult', sale, product, { id: '407268457499', title, state: 'sold', price: 17898 }, 'loose').state, 'mismatch');
});

test('loose games require explicit packaging evidence across PC, direct search and item checks', () => {
  const product = { ...item, 'product-name': 'PaRappa the Rapper', 'console-name': 'Playstation', 'loose-price': 9004 };
  const title = 'PaRappa the Rapper PS1 No Poster Tested Working';
  const url = 'https://www.ebay.com/itm/407322258475';
  const example = cur(product, { condition: 'loose', sales: { loose: [
    { title, price: 15934, url }, { title: 'PaRappa the Rapper PS1 Disc Only Tested', price: 10000 },
  ] } });
  assert.match(invoke('floorSales', example)[0].mismatch, /Loose condition unconfirmed/);
  assert.equal(invoke('floorResult', example).b.basis, 10000);
  const direct = { state: 'ready', sales: [{ id: '407322258475', title, url, price: 14999, shipping: 935, conditionText: 'Pre-Owned', state: 'sold' }] };
  assert.match(invoke('floorSales', { ...example, directEbay: { result: direct } })[0].mismatch, /Loose condition unconfirmed/, 'PC category cannot confirm the matching direct row');
  const checked = { id: '407322258475', title, state: 'sold', price: 15934 };
  assert.equal(invoke('floorEbayResult', example.sales.loose[0], product, checked, 'loose').state, 'unknown');
  for (const suffix of ['No Poster Tested Working', 'No Manual', 'Tested Working', 'Cartridge Tested', 'Disc Tested', 'Game Only', 'Only the Game', 'Game Only Tested Black Label Z', 'Black Label'])
    assert.match(invoke('floorLooseConditionMismatch', 'PaRappa the Rapper PS1 ' + suffix, 'loose', product), /unconfirmed/);
  for (const suffix of ['Disc Only', 'Game Only No Case', 'Disc Only Black Label', 'Loose', 'Cartridge Only', 'UMD Only', 'No Case', 'Without Original Box', 'Box and Manual Not Included', 'Disc Only No Poster'])
    assert.equal(invoke('floorLooseConditionMismatch', 'PaRappa the Rapper PS1 ' + suffix, 'loose', product), null, suffix);
  for (const suffix of ['Disc Only With Case', 'Loose CIB', 'No Manual With Case', 'Game Only With Poster'])
    assert.ok(invoke('floorLooseConditionMismatch', 'PaRappa the Rapper PS1 ' + suffix, 'loose', product), suffix);
  assert.equal(invoke('floorLooseConditionMismatch', title, 'cib', product), null);
  assert.equal(invoke('floorLooseConditionMismatch', 'Bash', 'loose', { 'product-name': 'Bash', 'console-name': 'Skylanders' }), null);
  assert.equal(invoke('floorLooseConditionMismatch', 'Xbox One Controller', 'loose', { 'product-name': 'Xbox One Controller', 'console-name': 'Xbox One', genre: 'Accessories' }), null);
  assert.equal(invoke('floorSaleGroup', invoke('floorSales', example)[0]), 'condition');
});

test('ambiguous game-only history cannot beat an explicit loose sale or stop its verification', () => {
  const product = { ...item, 'product-name': 'PaRappa the Rapper', 'console-name': 'Playstation', 'loose-price': 9004 };
  const title = 'PaRappa the Rapper PS1 Game Only NTSC-U/C Tested Black Label Z';
  const url = 'https://www.ebay.com/itm/398247034954';
  const example = cur(product, { condition: 'loose', sales: { loose: [{ title, price: 15000, date: '2026-08-04', url }] },
    directEbay: { result: { state: 'ready', sales: [{ id: '298560637650',
      title: 'PaRappa The Rapper (PS1 1997) - Rhythm Game - Disc ONLY - TESTED',
      url: 'https://www.ebay.com/itm/298560637650', price: 9999, shipping: 607,
      conditionText: 'Pre-Owned', state: 'sold', date: '2026-08-22' }] } } });
  for (const checks of [undefined, { results: { '398247034954': { state: 'ended' } } }]) {
    const evaluated = { ...example, ebayChecks: checks };
    const sales = invoke('floorSales', evaluated);
    assert.match(sales[0].mismatch, /Loose condition unconfirmed/);
    assert.equal(sales[0].odd, true);
    assert.equal(sales[0].historicalCandidate, false, 'Age cannot restore an invalid condition');
    assert.equal(invoke('floorResult', evaluated).b.basis, 10606);
    assert.equal(invoke('floorSaleKey', invoke('floorEbayDriver', evaluated).sale), '298560637650', 'Verify the real loose candidate next');
  }
});

test('explicitly faulty games are excluded across sources without rejecting cosmetic or negated faults', () => {
  const product = { ...item, 'product-name': 'PaRappa the Rapper', 'console-name': 'Playstation', 'loose-price': 9004 };
  const bad = ['READ PARTIALLY WORKS', 'Partially Working', 'Not Working', 'Not Fully Working',
    'Does Not Read', "Doesn't Play", 'Wont Load', 'Skips', 'Freezing', 'Read Errors', 'For Parts', 'Unplayable'];
  for (const suffix of bad) {
    const title = `PaRappa the Rapper PS1 Disc Only ${suffix}`;
    assert.match(invoke('floorListingMismatch', title, product), /Faulty/, suffix);
    for (const condition of ['loose', 'cib']) {
      const example = cur(product, { condition, sales: { [condition]: [{ title, price: 5995 }] } });
      const sale = invoke('floorSales', example)[0];
      assert.equal(sale.odd, true, suffix);
      assert.equal(invoke('floorSaleGroup', sale), 'condition');
    }
    const sale = { title, price: 5995, url: 'https://www.ebay.com/itm/128121297341' };
    assert.equal(invoke('floorEbayResult', sale, product, { id: '128121297341', title, state: 'sold', price: 5995 }, 'loose').state, 'mismatch');
  }
  for (const suffix of ['READ', 'Light Scratches Tested Working', 'No Skipping', 'Without Freezing', 'Does Not Skip', "Doesn't Freeze", 'No Read Errors', 'No Disc Rot', 'No Skipping or Freezing'])
    assert.equal(invoke('floorGameFaultMismatch', `PaRappa the Rapper PS1 Disc Only ${suffix}`, product), null, suffix);
  assert.equal(invoke('floorGameFaultMismatch', 'Broken Sword PS1 Disc Only', { ...product, 'product-name': 'Broken Sword' }), null);
  const pokemon = { ...product, 'product-name': 'Pokemon X', 'console-name': 'Nintendo 3DS' };
  assert.match(invoke('floorListingMismatch', 'Pokemon X Nintendo 3DS Cartridge Only Partially Works', pokemon), /Faulty/, 'Premiums cannot admit defective evidence');
});

test('pack-ins do not excuse separate extras, variants, incomplete copies or high-sale outliers', () => {
  const product = { ...item, 'product-name': 'Terminator', 'console-name': 'Sega CD' };
  for (const title of [
    'Terminator Sega CD + reg card + another game',
    'Terminator Sega CD + poster + soundtrack',
    'Terminator Sega CD + manual + controller',
    'Terminator Sega CD + poster + Sonic',
    'Terminator Sega CD + poster Special Edition',
    'Terminator Sega CD + reg card French Version',
    'Terminator Sega CD 5 games + poster',
    'Terminator Sega CD + movie poster',
    'Terminator Sega CD + collectible poster',
  ]) assert.ok(invoke('floorListingMismatch', title, product), title);
  assert.equal(invoke('floorOdd', { title: 'Terminator Sega CD disc only + reg card' }, 'cib'), true);
  assert.equal(invoke('floorOdd', { title: 'Terminator Sega CD reproduction + poster' }, 'cib'), true);
  const example = cur(product, { sales: { cib: [
    { title: 'Terminator Sega CD CIB + reg card + poster', price: 50000 },
    ...[20000, 21000, 22000, 23000, 24000].map((price) => ({ title: 'Terminator Sega CD CIB', price })),
  ] } });
  const result = invoke('floorResult', example);
  assert.equal(result.b.basis, 24000);
  assert.ok(result.b.checks.some((s) => s.includes('outlier')));
});

test('named collections cannot raise the standard game price, including the Valor screenshot', () => {
  const product = { ...item, 'product-name': 'Call of Duty WWII', 'console-name': 'Playstation 4', 'gamestop-price': 999 };
  const titles = [
    'Call of Duty WWII Valor Collection Valor Great Condition PS4 Playstation 4',
    'Call of Duty WWII Valor Collection Valor Great Condition PS4 Statue',
    'Call of Duty WWII VALOR Collection WW2 Ps4 ArmyPatches Cod Zombies Used Game',
    'Call of Duty: WWII Valor Collection PS4',
    'Call of Duty: WWII WW2 Valor Collection (Sony Playstation 4, 2017) Open Box +',
    'Call of Duty WWII Valor Collection (PS4 PlayStation 4) - CIB Complete, Very good',
    'Call of Duty WWII Valor Collection PS4 Statue WWII with Bloodraven Sword Pin',
    'Call of Duty WWII Unknown Named Collection PS4',
  ];
  const example = cur(product, { sales: { cib: [...titles.map(title => ({ title, price: 10000 })),
    { title: 'Call of Duty WWII PS4 CIB', price: 1200 }] },
    amazon: { found: true, title: titles[0], offers: [{ price: 15000 }] } });
  assert.equal(invoke('floorResult', example).b.basis, 1200);
  assert.equal(invoke('floorResult', example).r.price, 1000);
  assert.equal(invoke('floorAmazonLowest', example), null);
  assert.equal(invoke('floorEstimate', { ...example, salesLoading: true }).price, 1000);
  for (const title of titles) assert.ok(invoke('floorListingMismatch', title, product), title);
  const valor = { ...product, 'product-name': 'Call of Duty WWII [Valor Collection]' };
  assert.equal(invoke('floorListingMismatch', titles[0], valor), null);
  for (const title of ['Call of Duty WWII PS4 CIB', 'Call of Duty WWII Other Collection PS4'])
    assert.ok(invoke('floorListingMismatch', title, valor), title);
  for (const suffix of ['from my collection', 'from my personal collection', 'personal collection', 'add to your collection'])
    assert.equal(invoke('floorListingMismatch', 'Call of Duty WWII PS4 CIB ' + suffix, product), null, suffix);
  assert.ok(invoke('floorListingMismatch', titles[0] + ' from my personal collection', product));
  for (const name of ['Halo Master Chief Collection', 'Sonic Mega Collection Plus', 'Castlevania Anniversary Collection'])
    assert.equal(invoke('floorListingMismatch', name + ' PS4 CIB', { ...product, 'product-name': name }), null, name);
  const savedPremiums = run('settings.floorPremiums');
  run('settings.floorPremiums=[{phrase:"Call of Duty WWII",pct:20}]');
  assert.equal(invoke('floorResult', example).r.price, 1500, '1200 + 20% rounds once to 1500');
  assert.equal(invoke('floorResult', cur(valor, { sales: { cib: [{ title: titles[0], price: 10000 }] } })).r.price, 12000);
  context.savedCollectionTestPremiums = savedPremiums;
  run('settings.floorPremiums=savedCollectionTestPremiums');
});

test('short catalog names keep the season, tour, and numbered handheld game', () => {
  for (const [name,system,good,bad] of [
    ['Tiger Woods 2005','Xbox','Tiger Woods PGA Tour 2005','Tiger Woods PGA Tour 2004'],
    ['Madden 2005','Playstation 2','Madden NFL 05','Madden NFL 06'],
    ['Just Dance 2017','Wii','Just Dance 17','Just Dance 16'],
    ['Tony Hawk','GameBoy Color',"Tony Hawk's Pro Skater","Tony Hawk's Pro Skater 2"],
    ['Tony Hawk 2','GameBoy Advance',"Tony Hawk’s Pro Skater 2","Tony Hawk’s Pro Skater 3"]
  ]) {
    const p = { ...item, 'product-name':name, 'console-name':system };
    const check = label => invoke('floorListingMismatch',label+' - '+system+' CIB',p);
    assert.equal(check(good), null, good);
    for (const other of [bad, good+' and '+bad, good+' PAL', good+' Deluxe Edition']) assert.ok(check(other),other);
    assert.equal(invoke('floorAmazonCandidateMismatch',{title:good,platforms:[system]},p,'cib',true),null,good);
    assert.ok(invoke('floorAmazonCandidateMismatch',{title:bad,platforms:[system]},p,'cib',true),bad);
  }
});
test('a repeated full name can also hide a different subtitle before or after the selected game', () => {
  for (const [name,subtitle,system] of [
    ["Assassin's Creed",'Black Flag','Xbox 360'],
    ["Dragon's Dogma",'Dark Arisen','Playstation 3'],
    ['Castlevania Aria of Sorrow','Revisited','GameBoy Advance']
  ]) {
    const p = { ...item, 'product-name':name, 'console-name':system };
    for (const label of [name+' & '+name+' '+subtitle,name+' '+subtitle+' and '+name])
      assert.ok(invoke('floorListingMismatch',label+' '+system+' CIB',p,'',true),label);
    for (const extra of ['Manual','Map','Black Label','Original Case'])
      assert.equal(invoke('floorListingMismatch',name+' and '+name+' '+extra+' '+system+' CIB',p),null,extra);
  }
});
test('repeated series names can hide a second game with a different subtitle', () => {
  for (const [name,other,system] of [
    ['Tony Hawk American Sk8land',"Tony Hawk's Pro Skater 2",'Nintendo DS'],
    ['Grand Theft Auto Liberty City Stories','Grand Theft Auto Vice City Stories','PSP'],
    ['Super Mario Galaxy','Super Mario Sunshine','Wii'],
    ['Fire Emblem Awakening','Fire Emblem Fates Conquest','Nintendo 3DS']
  ]) {
    const p = { ...item, 'product-name':name, 'console-name':system };
    for (const list of [name+' and '+other,other+' & '+name,name+' + '+other]) {
      const title = list+' '+system+' CIB';
      assert.ok(invoke('floorListingMismatch',title,p),title);
      assert.ok(invoke('floorListingMismatch',title,p,'',true),title);
    }
    for (const note of ['Tested and Working','with Manual & Inserts','& '+name+' Manual'])
      assert.equal(invoke('floorListingMismatch',name+' '+note+' '+system+' CIB',p),null,name+' '+note);
  }
});
test('separate quantities and edition markers survive review without dropping single copies', () => {
  for (const [name,system] of [["Dragon's Dogma 2",'Playstation 5'],["Assassin's Creed",'Xbox 360'],["Kirby's Epic Yarn",'Wii']]) {
    const p = { ...item, 'product-name':name, 'console-name':system };
    for (const label of ['2 Pack '+name,name+' 2-pack',name+' x2','2x '+name,name+' Pack of 2',name+' LTD Edt',name+' Limited Ed.',name+' Walmart Variant',name+' Target Edition',name+' Black Flag',name+' Black Ops']) {
      const title = label+' '+system+' CIB';
      assert.ok(invoke('floorListingMismatch',title,p,'',true),title);
    }
    for (const note of ['Black Label','Black Case','Black Disc','with Manual and Map','Original Pack-in Inserts','2 copies sold','2x discs','2x maps','with Walmart sticker']) {
      const reason = invoke('floorGameAccessoryMismatch',name+' '+note+' '+system,p);
      assert.notEqual(reason,'Multiple copies of the game',note);
    }
    for (const note of ['Non Factory Sealed','non-factory seal','non sealed','non factory shrink wrap'])
      assert.equal(invoke('floorOdd',{title:name+' '+note},'new',null,p),true,note);
    for (const note of ['Brand New Factory Sealed','New Sealed Never Opened','New Factory Sealed, non smoking home'])
      assert.equal(invoke('floorOdd',{title:name+' '+note},'new',null,p),false,note);
  }
});
test('Only eligible complete game listings with sealed inserts reenter CIB, once', () => {
  for(const [name,system] of [['Kid Icarus Uprising','Nintendo 3DS'],['Splatoon 2','Nintendo Switch']]) {
    const p = { ...item, id:'321', 'product-name':name, 'console-name':system };
    const row = {title:name+' '+system+' Complete CIB with Sealed AR Cards', sourcePcId:'321',
      sourceCondition:'new', price:2999, date:'2026-11-10', url:'https://www.ebay.com/itm/139000000001'};
    const input = {cib:[],new:[row,{...row}]};
    const list = invoke('floorCatalogConditionRows',input,'cib',p);
    assert.equal(list.length,1);
    assert.equal(list[0].sourceCondition,'new');
    assert.equal(input.cib.length,0);
    assert.equal(input.new[0].recovered,undefined);
    assert.equal(invoke('floorCatalogConditionRows',{...input,cib:[row]},'cib',p).length,1);
    for(const change of [{sourcePcId:'456'},{url:''},{title:row.title+' Japanese Import'},
      {title:row.title+' Game Factory Sealed'},{title:row.title+' No Game'},
      {title:name+' '+system+' Sealed AR Cards Only'},{title:row.title.replace('Complete CIB','Not CIB')},
      {title:row.title+' Limited Edition'},{title:row.title.replace('Complete CIB','')}])
      assert.equal(invoke('floorCatalogConditionRows',{new:[{...row,...change}]},'cib',p).length,0,JSON.stringify(change));
  }
});
test('Distinguish games with sealed insert cards from sealed games and merchandise', () => {
  for (const [name,system] of [['Kid Icarus Uprising','Nintendo 3DS'],['Splatoon 2','Nintendo Switch'],['Halo Wars 2','Xbox One']]) {
    const p = { ...item, 'product-name':name, 'console-name':system };
    const base = name+' '+system+' ';
    for (const note of ['Complete with Sealed AR Cards','CIB w/ Unopened Promo Card','CIB Sealed Cards Works Tested']) {
      const title = base+note;
      assert.equal(invoke('floorOdd',{title},'cib',null,p),false,title);
      assert.equal(invoke('floorOdd',{title},'new',null,p),true,title);
    }
    for (const note of ['Factory Sealed with Sealed AR Cards','Brand New Sealed with AR cards']) {
      const title = base+note;
      assert.equal(invoke('floorOdd',{title},'cib',null,p),true,title);
      assert.equal(invoke('floorOdd',{title},'new',null,p),false,title);
    }
    for (const note of ['New Sealed AR Cards Only','AR Cards','CIB Action Figure','Brand New Sealed Headset','Wireless Headset Compatible With Nintendo Switch','Gaming Headphones','Charging Dock','Plush','Wall Poster']) {
      assert.ok(invoke('floorListingMismatch',base+note,p,'',true),note);
    }
    for (const note of ['CIB Complete with AR Cards','No Headset','Headset required','Works with Wireless Headset','VR Headset sold separately']) {
      assert.equal(invoke('floorGameAccessoryMismatch',base+note,p),null,note);
    }
    assert.equal(invoke('floorListingMismatch',name+' Wireless Headset Sold Separately '+system+' CIB',p),null,name);
  }
});
test('New checks read explicit seal and play claims in context', () => {
  for (const [name,system] of [['Crackdown','Xbox 360'],['Just Dance 4','Wii'],['Horizon Zero Dawn','Playstation 4']]) {
    const p = { ...item, 'product-name':name, 'console-name':system };
    const base = name+' '+system+' ';
    for (const note of ['New Re-Wrap','New Store Sealed','New Seal Has Been Removed','New Not Original Seal','New Re-Shrink Wrapped','New Never Played But Opened','New Never Opened Disc Tested','Not A Reseal - Used']) {
      assert.equal(invoke('floorOdd',{title:base+note},'new',null,p),true,note);
    }
    for (const note of ['New Sealed Never Opened or Played','Factory Sealed Not A Re-seal','Factory Sealed Never Before Used','New Not Rewrapped','Never Tested Or Played']) {
      assert.equal(invoke('floorOdd',{title:base+note},'new',null,p),false,note);
    }
    assert.ok(invoke('floorListingMismatch',name+' Remastered '+system,p,'',true),name);
    assert.equal(invoke('floorListingMismatch',name+' Remastered '+system,{...p,'product-name':name+' Remastered'}),null,name);
  }
});
test('PS1 Tony Hawk accepts its Pro Skater title without admitting sequels, bundles or graded copies', () => {
  const product = { ...item, id: '12916', 'product-name': 'Tony Hawk', 'console-name': 'Playstation', 'cib-price': 1649 };
  const titles = ["Tony Hawk's Pro Skater PlayStation PS1 CIB Tested", 'Tony Hawks Pro Skater (Sony PlayStation 1, 1999) Complete',
    'Tony Hawk’s Pro Skater 1 PS1 CIB', "Tony Hawk's Pro Skater I PS1 CIB", 'Tony Hawk (Sony PlayStation 1 PS1, 1999)',
    'Tony Hawk Pro-Skater PS1 Complete'];
  for (const title of titles) {
    assert.equal(invoke('floorListingMismatch', title, product), null, title);
    const sample = cur(product, { sales: { cib: [{ title, price: 2499, date: '2026-10-19' }] } });
    assert.equal(invoke('floorSales', sample)[0].odd, false, title);
    assert.equal(invoke('floorResult', sample).b.basis, 2499, 'Valid full-name sale can set the baseline');
    assert.equal(invoke('floorAmazonCandidateMismatch', { title, platforms: ['Playstation'] }, product, 'cib', true), null, title);
  }
  for (const title of ["Tony Hawk's Pro Skater 2 PS1 CIB", "Tony Hawk's Pro Skater 3 PS1 CIB", "Tony Hawk's Pro Skater IV PS1 CIB",
    "Tony Hawk's Pro Skater 1 & 2 PlayStation PS1 CIB", 'Tony Hawks Pro Skater I + II PS1 CIB',
    'Tony Hawk Pro Skater 1 and 2 PS1 CIB', 'Tony Hawk Underground PS1', 'Tony Hawk Pro Skater HD PS1',
    'Tony Hawk Pro Skater PS4', 'Tony Hawk Pro Skater Italian PS1', 'Tony Hawk Pro Skater Greatest Hits PS1',
    'Tony Hawk Pro Skater, Crash Bandicoot PS1', 'Nightmare Tony Hawk Pro Skater PS1']) {
    assert.ok(invoke('floorListingMismatch', title, product), title);
  }
  for (const title of ["Tony Hawk’s Pro Skater PlayStation PS1 Original Complete PSA 9.2",
    'Tony Hawk Pro Skater PS1 WATA 9.0 CIB', 'Tony Hawk Pro Skater PS1 CGC 9.8',
    'Tony Hawk Pro Skater PS1 New Sealed', 'Tony Hawk Pro Skater PS1 Case Only']) {
    assert.equal(invoke('floorSales', cur(product, { sales: { cib: [{ title, price: 2499 }] } }))[0].odd, true, title);
  }
  assert.ok(invoke('floorListingMismatch', titles[0], { ...product, 'product-name': 'Tony Hawk 2' }), 'Original cannot price sequel');
  assert.ok(invoke('floorListingMismatch', 'Tony Hawk Pro Skater PS2', { ...product, 'console-name': 'Playstation 2' }), 'Alias is PS1-specific');
  assert.equal(invoke('floorListingMismatch', titles[4], { ...product, 'product-name': "Tony Hawk's Pro Skater" }), null, 'Alias works both ways');
  assert.equal(invoke('floorListingMismatch', 'Tony Hawk Pro Skater Greatest Hits PS1', { ...product, 'product-name': 'Tony Hawk [Greatest Hits]' }), null);
  assert.ok(invoke('floorListingMismatch', titles[0], { ...product, 'product-name': 'Tony Hawk [Greatest Hits]' }), 'Selected reprint still requires its own edition');
});

test('GBA Link to the Past includes Four Swords without treating it as a sequel or bundle', () => {
  const product = { ...item, 'product-name': 'Zelda Link to the Past', 'console-name': 'GameBoy Advance' };
  const titles = [
    'Legend of Zelda: A Link to the Past/Four Swords GBA',
    'The Legend of Zelda: A Link to the Past Four Swords Gameboy Advance Game Tested',
    'Legend of Zelda: A Link to the Past Four Swords (Game Boy Advance) GBA TESTED',
    'The Legend of Zelda A Link to the Past/Four Swords GameBoy Advance - Tested',
    'Zelda A Link to the Past + Four Swords GBA cartridge only',
    'Zelda Link to the Past & 4 Swords Nintendo Game Boy Advance',
    'Zelda Link to the Past and Four Swords GBA',
  ];
  for (const title of titles) {
    const example = cur(product, { condition: 'loose', sales: { loose: [{ title: title + ' Cartridge Only', price: 5939 }] } });
    assert.equal(invoke('floorListingMismatch', title, product), null, title);
    assert.equal(invoke('floorSales', example)[0].odd, false, title);
    assert.equal(invoke('floorResult', example).b.basis, 5939, title);
    assert.equal(invoke('floorAmazonCandidateMismatch', { title, platforms: ['GameBoy Advance'] }, product, 'loose', true), null, title);
  }
  const manual = 'Zelda A Link to the Past Four Swords GBA Game Boy Advance & Manual Tested';
  assert.equal(invoke('floorListingMismatch', manual, product), null);
  assert.ok(invoke('floorLoosePackagingMismatch', manual, 'loose', product), 'included manual is still not a loose comp');
  for (const title of [
    'Zelda Four Swords Adventures GameCube', 'Zelda Four Swords GBA',
    'Zelda Link to the Past Four Swords Adventures GBA',
    'Zelda Link to the Past + Four Swords + Minish Cap GBA',
    'Zelda Link to the Past Four Swords Players Choice GBA',
    'Zelda Link to the Past Four Swords French Version GBA',
    'Zelda Link to the Past Four Swords Super Nintendo',
  ]) assert.ok(invoke('floorListingMismatch', title, product), title);
  assert.ok(invoke('floorListingMismatch', titles[0], { ...product, 'console-name': 'Super Nintendo' }), 'alias is GBA-specific');
  assert.equal(invoke('floorListingMismatch', titles[0], { ...product, 'product-name': 'Zelda Link to the Past & Four Swords' }), null);
  assert.equal(invoke('floorAmazonPlatformConfirmed', { title: titles[0] }, product), true, 'GBA abbreviation confirms platform');
  const renewed = cur(product, { condition: 'loose', sales: { loose: [{ title: titles[0], price: 5939 }] },
    amazon: { found: true, renewedFallback: true, title: 'The Legend of Zelda: A Link to the Past (Includes Four Swords Adventure) (Renewed)', offers: [{ price: 6399 }] } });
  assert.equal(invoke('floorResult', renewed).b.basis, 6399);
  assert.equal(invoke('floorResult', renewed).r.price, 6500, 'existing Renewed and rounding rules remain unchanged');
});

test('audit mismatches cannot drive eBay or Amazon baselines', () => {
  for (const [name, system, title, good, price] of [
    ['Final Fight', 'Super Nintendo', 'Final Fight Guy - Nintendo Super NES', 'Final Fight Super Nintendo cartridge tested', 2969],
    ['Terminator', 'Sega CD', '5 Sega CD Games (Andoid Assault,Lunar,Silpheed,Terminator & Vay) for juanmle-84', 'Terminator Sega CD complete', 20000],
    ['Nintendo Switch 2 Console', 'Nintendo Switch 2', '**PRE-SALE/PREORDER** Nintendo Switch 2 Console The Legend of Zelda 40th Edition', 'Nintendo Switch 2 System', 49900],
    ['Time Crisis 4', 'Playstation 3', 'Time Crisis 4 (With Gun) - Sony PlayStation 3 COMPLETE WITH GUN AND SENSORS PS3', 'Time Crisis 4 PS3 complete', 1500],
    ['Halo 3', 'Xbox 360', 'Halo 3 ODST Xbox 360', 'Halo 3 Xbox 360 complete', 2000],
    ['Pokemon Sword', 'Nintendo Switch', 'Pokemon Shield Nintendo Switch', 'Pokemon Sword Nintendo Switch complete', 5000],
  ]) {
    const product = { ...item, 'product-name': name, 'console-name': system };
    const example = cur(product, { sales: { cib: [{ title, price: 99900 }, { title: good, price }] },
      amazon: { found: true, title, offers: [{ price: 99900 }] } });
    const result = invoke('floorResult', example);
    assert.equal(result.b.basis, price, name);
    assert.equal(result.b.sale.title, good, name);
    assert.ok(result.b.checks.some((s) => s.includes('Amazon excluded')), name);
    assert.ok(invoke('floorSales', example).find((s) => s.title === title).mismatch, name);
    if (name === 'Pokemon Sword') { assert.equal(result.premium.pct, 10); assert.equal(result.r.price, 5500); }
  }
});

test('helper status reports installed versions and capability readiness without claiming absent means uninstalled', () => {
  assert.equal(invoke('floorHelperStatusInfo', null).text, 'Not connected');
  const capability = { available: true, protocol: 2, targeted: 1, search: 1, pagination: 1, location: 1, searchRetry: 1, recentSearch: 1 };
  for (const version of ['1.1.28', '1.2.0', '2.0.0']) {
    const status = invoke('floorHelperStatusInfo', { ...capability, version });
    assert.equal(status.state, 'connected'); assert.equal(status.text, `Connected · v${version}`);
  }
  for (const version of ['1.1.3', '1.1.4', '1.1.5', '1.1.6', '1.1.8', '1.1.9', '1.1.10', '1.1.11', '1.1.12', '1.1.13', '1.1.14', '1.1.15', '1.1.16', '1.1.17', '1.1.18', '1.1.19', '1.1.20', '1.1.21', '1.1.22', '1.1.23', '1.1.24', '1.1.25', '1.1.26', '1.1.27', '1.0.99', undefined, '<script>']) {
    const status = invoke('floorHelperStatusInfo', { ...capability, version });
    assert.equal(status.state, 'update'); assert.ok(status.text.includes('Update needed'));
    assert.ok(!status.text.includes('<script>'));
  }
  assert.equal(invoke('floorHelperStatusInfo', { ...capability, version: '1.1.5', targeted: 0 }).state, 'update');
  assert.equal(invoke('floorHelperStatusInfo', { ...capability, version: '1.1.5', protocol: 1 }).state, 'update');
  assert.equal(invoke('floorHelperStatusInfo', { ...capability, version: '1.1.9', searchRetry: 0 }).state, 'update');
  assert.equal(invoke('floorHelperStatusInfo', { ...capability, version: '1.1.13', recentSearch: 0 }).state, 'update');
});

test('Xbox model wording is not a sequel or bundle, across titles and pricing sources', () => {
  for (const name of ['Farming Simulator 22', 'Halo Infinite', 'Forza Horizon 5']) {
    const p = { ...item, 'product-name': name, 'console-name': 'Xbox Series X' };
    for (const platform of ['Xbox Series X', 'Xbox Series S', 'Xbox Series X|S', 'Xbox Series X/S',
      'Xbox One / Series X', 'Xbox Series X/One', 'Xbox Series X ONE', 'Xbox One & Xbox Series X', 'Xbox Series X and Xbox One']) {
      for (const title of [`${name} (${platform}, 2021) Complete`, `${platform} Video Game ${name} TESTED COMPLETE w/Manual`, `${name} ${platform} Brand New Sealed`]) {
        assert.equal(invoke('floorListingMismatch', title, p), null, title);
        assert.equal(invoke('floorAmazonMismatch', { product: p, condition: /Brand New/.test(title) ? 'new' : 'cib', amazon: {found:true,title,offers:[]} }), null, title);
      }
    }
    for (const title of [`${name} PS5`, `${name} Xbox Series X Reborn`, `Nightmare ${name} Xbox Series X`, `${name} Xbox Series X ITALIAN`, `${name} Xbox Series X Platinum Edition`]) {
      assert.ok(invoke('floorListingMismatch', title, p), title);
    }
  }
  const farm = { ...item, 'product-name': 'Farming Simulator 22', 'console-name': 'Xbox Series X', 'cib-price': 2217, 'new-price': 3300 };
  for (const title of ['Farming Simulator 2022 (Xbox Series X / Xbox One) CIB', 'GIANTS Software Farming Simulator 22 Xbox Series X|S/Xbox One 4K E']) {
    assert.equal(invoke('floorListingMismatch',title,farm),null,title);
  }
  for (const title of ['Farming Simulator 2025 Xbox Series X', 'GIANTS Software Farming Simulator 19 Xbox Series X', 'GIANTS Software Halo Infinite Xbox Series X']) {
    assert.ok(invoke('floorListingMismatch',title,farm),title);
  }
  const cibTitle='Farming Simulator 22 Xbox One Xbox Series X Complete w/ Manual Tested';
  const newTitle='Farming Simulator 22 Xbox Series X Brand New Sealed';
  const input=cur(farm,{sales:{cib:[{title:cibTitle,price:2869,date:'2026-10-30'}, {title:newTitle,price:5100,date:'2026-10-30'}],new:[{title:newTitle,price:3099,date:'2026-10-30'}]}});
  const cibSales=invoke('floorSales',input);
  assert.equal(cibSales.find(s=>s.title===cibTitle).odd,false,'CIB accepts the ordinary Xbox title');
  assert.equal(cibSales.find(s=>s.title===newTitle).odd,true,'Brand New cannot enter CIB after identity fixes');
  assert.equal(invoke('floorSales',{...input,condition:'new'})[0].odd,false,'sealed identity is accepted for New');
  assert.equal(invoke('floorListingMismatch','Final Fantasy X Xbox Series X',{...farm,'product-name':'Final Fantasy X'}),null,'game Roman numeral survives');
  assert.ok(invoke('floorListingMismatch','Final Fantasy IX Xbox Series X',{...farm,'product-name':'Final Fantasy X'}),'different Roman numeral remains a different game');
});

test('G Generation short titles retain platform, installment and independent sold-price checks', () => {
  const product = {id:'11456835','product-name':'SD Gundam G Generation Genesis','console-name':'Nintendo Switch','cib-price':4480};
  const title = 'SD Gundam G Gen Genesis';
  const soldCard = (id,title,price,shipping) => ({id,title,price,shipping,date:invoke('floorSaleAgeWindow').today,
    state:'sold',conditionText:'Pre-Owned',sellerCountry:'United States',locationSource:'ebay-located-in',url:'https://www.ebay.com/itm/'+id});
  const top = soldCard('205773466959',title,5999,0);
  const next = {...soldCard('377617028808','SD Gundam G Generation Genesis (English/Korean Subtitles) Nintendo Switch',4500,1040),conditionText:'New (Other)'};
  const scan = cur(product,{sales:{cib:[]},directEbay:{result:{state:'ready',sales:[top,next]}},ebayChecks:{results:{}}});
  const [candidate,other] = invoke('floorSales',scan);
  assert.equal(candidate.title,title);
  assert.equal(candidate.odd,false);
  assert.equal(candidate.verification.state,'search');
  assert.equal(candidate.unrelatedSuggestion,false);
  const checks = scan.ebayChecks.results;
  checks[next.id] = invoke('floorEbayResult',other,product,next,'cib');
  const check = change => invoke('floorEbayResult',candidate,product,{...top,...change},'cib');
  const out = check({state:'unknown',statusText:'This item is out of stock.'});
  assert.equal(out.state,'unknown');
  checks[top.id] = {...out,skipped:true};
  assert.equal(invoke('floorSaleGroup',invoke('floorSales',scan)[0]),'verification');
  assert.equal(invoke('floorResult',scan).r.price,5500,'an unreadable original does not raise the price');
  assert.equal(check({state:'offer'}).state,'offer');
  assert.equal(check({price:5499}).state,'price');
  assert.equal(check({title:title+' PS4'}).state,'mismatch');
  checks[top.id] = check({state:'sold'});
  assert.equal(invoke('floorResult',scan).r.price,6000,'only with a confirmed sold price');
  assert.ok(invoke('floorSaleListingMismatch',soldCard('205773466960',title,5999,0),product),'another item needs platform evidence');
  assert.equal(invoke('floorListingMismatch',title+' Nintendo Switch CIB',product),null);
  const rays = {...product,id:'other','product-name':'SD Gundam G Generation Cross Rays'};
  for (const alias of ['SD Gundam G Gen Cross Rays Switch','SD Gundam G Generation Crossrays Switch']) {
    assert.equal(invoke('floorListingMismatch',alias,rays),null);
    assert.ok(invoke('floorListingMismatch',alias,product,'',true));
  }
  for (const otherTitle of ['SD Gundam G Generation Crossrays Platinum Edition Switch Game (2019)',
    'SD Gundam G Generation Cross Rays Platinum Edition Nintendo Switch English CIB',
    'SD Gundam G Generation Cross Rays Platinum Edition - Nintendo Switch - CIB',
    '#018 - SD Gundam G Generation PLatinum Nintendo Switch',
    'SD Gundam G Generation Cross Rays (Nintendo Switch, 2019) JPN Tested Working',
    'Bandai Namco SD Gundam G Generation Cross Rays - Nintendo Switch - NTSC-Japan',
    'Bandai Namco SD Gundam G Generation Cross Rays Platinum (Switch) ADV16 NTSC-J',
    'SD Gundam G Generation Cross Drive Nintendo DS (Japan) JPN',title+' Switch + Cross Rays',title+' Switch Japanese Version'])
    assert.ok(invoke('floorSaleListingMismatch',{...top,title:otherTitle},product,otherTitle,true),otherTitle);
});

test('Gundam Genesis Switch keeps both verified English sales through search, original checks and pricing', () => {
  const name = 'SD Gundam G Generation Genesis';
  const product = {id:'11456835', 'product-name':name, 'console-name':'Nintendo Switch', 'cib-price':4480};
  const sold = (id,title,price,shipping) => ({id,title,price,shipping,state:'sold',date:invoke('floorSaleAgeWindow').today,
    conditionText:'New (Other)',sellerCountry:'United States',locationSource:'ebay-located-in',url:'https://www.ebay.com/itm/'+id});
  const cards = [
    sold('377600314518',name+' (Asia English) - Nintendo Switch - CIB - TESTED!',4000,683),
    sold('377617028808',name+' (English/Korean Subtitles) Nintendo Switch',4500,1040)
  ];
  const scan = cur(product,{sales:{cib:[]},directEbay:{result:{state:'ready',sales:cards}},ebayChecks:{results:{}}});
  assert.equal(invoke('floorReviewPlatform',product),'Asian English Nintendo Switch');
  assert.equal(invoke('floorDirectCondition',cards[1],product),null,'subtitles do not prove packaging');
  for (const row of invoke('floorSales',scan)) {
    assert.equal(row.odd,false,row.mismatch || row.title);
    assert.equal(row.verification.state,'search','a matching title is not a verified sale');
    const original = cards.find(c => c.id === row.id);
    const check = invoke('floorEbayResult',row,product,original,'cib');
    assert.equal(check.state,'sold');
    scan.ebayChecks.results[row.id] = check;
    assert.equal(invoke('floorEbayResult',row,product,{...original,state:'offer'},'cib').state,'offer');
    assert.equal(invoke('floorEbayResult',row,product,{...original,title:original.title+' Japanese Version'},'cib').state,'mismatch');
  }
  const eligible = invoke('floorSales',scan).filter(s => !s.odd && s.verification?.state === 'sold');
  assert.deepEqual(Array.from(eligible,s=>s.price),[5540,4683]);
  assert.equal(invoke('floorResult',scan).r.price,5500,'higher used sale with shipping, usual rounding');
  assert.equal(invoke('floorQuickSales',cur(product,{quickSales:{sales:{cib:cards}}})).filter(s=>!s.odd).length,2);
  const different = {...product,id:'other'};
  assert.ok(invoke('floorListingMismatch',cards[0].title,different),'no cache leak to same-named record');
  assert.equal(invoke('floorListingMismatch',cards[0].title,product),null);
  assert.equal(invoke('floorReviewPlatform',different),'Nintendo Switch');
  assert.ok(invoke('floorListingMismatch',name+' PS4 Asia English Region 3 CIB Art Book',product));
  for (const sep of [' / ', ' + ', ' | ', ', '])
    assert.match(invoke('floorListingMismatch',cards[0].title+sep+'SD Gundam G Generation Cross Rays',product),/Multiple-game/);
  for (const label of ['Japan Game','Japanese Only','(No English/Korean Subtitles)','(Korean Version)',
    'Asia English PAL','Asian English ESRB','Asia English Japanese-only','Asia English + Cross Rays','Asia English Deluxe Edition',
    'Asia English PS4 Art Book','English/Korean Subtitles + Monster Hunter','Korean/Chinese Subtitles'])
    assert.ok(invoke('floorListingMismatch',name+' Nintendo Switch '+label,product),label);
});

test('Asian English labels respect the selected release and subtitle lists do not join separate games', () => {
  for (const [id,game,system,platform] of [
    [3216007,'Super Robot Wars T','Nintendo Switch','Switch'],
    [4200272,'Super Robot Wars T','Playstation 4','PS4'],
    [7880822,'Super Robot Wars V','Asian English Switch','Switch'],
    [596257,'Final Fantasy IX','Asian English Switch','Switch']
  ]) {
    const p = {id,'product-name':game,'console-name':system};
    for (const label of ['Asian English','Asia English','English/Asia Version','Asia Korean/English Subtitles'])
      assert.equal(invoke('floorListingMismatch',game+' '+platform+' '+label+' CIB',p),null,game+' '+label);
    for (const label of ['Asia English / Another Game','Asia English Japanese Version','Asia English + Extra Game'])
      assert.ok(invoke('floorListingMismatch',game+' '+platform+' '+label,p),game+' '+label);
    if (system.startsWith('Asian')) assert.ok(invoke('floorListingMismatch',game+' Switch English/Korean Subtitles',p),'no region proof');
  }
  const us = {'product-name':'Mario Kart 8 Deluxe','console-name':'Nintendo Switch'};
  const title = 'Mario Kart 8 Deluxe Nintendo Switch ';
  for (const label of ['(English/French/Spanish Subtitles)','Japanese & English Subs','English/Korean Subtitles'])
    assert.equal(invoke('floorListingMismatch',title+label,us),null,label);
  for (const label of ['(Asia English)','English/Korean Version','English/Korean Subtitles PAL',
    'English/Korean Subtitles / Splatoon 2','Japanese Only','English/Korean Subtitles Korean Edition'])
    assert.ok(invoke('floorListingMismatch',title+label,us),label);
});

test('Missing Manual is packaging information, not a subtitle or proof of a loose copy', () => {
  for(const [name,platform,tag] of [['Diddy Kong Racing DS','Nintendo DS','Nintendo DS'],['Tekken 4','Playstation 2','PS2'],
    ['Blood Omen Legacy of Kain','Playstation','PS1'],['Forza Motorsport 4','Xbox 360','Xbox 360']]){
    const p={'product-name':name,'console-name':platform};
    const card={id:'123456789012',price:1999,count:1,isoDate:invoke('floorSaleAgeWindow').today,grade:'Pre-Owned'};
    const check=(suffix,grade='cib')=>invoke('compCandidate',{...card,title:name+' '+tag+' '+suffix},p,grade);
    const quick=suffix=>invoke('floorQuickSales',{product:{...p,'cib-price':2000},condition:'cib',
      quickSales:{sales:{cib:[{title:name+' '+tag+' '+suffix,date:card.isoDate,price:card.price,url:'https://www.ebay.com/itm/'+card.id}]}}})[0];
    for(const suffix of ['Missing Manual Great Shape!','Missing the Manual','No Manual']){
      assert.ok(check(suffix),name+' '+suffix);
      assert.equal(check(suffix,'loose'),false);
      assert.equal(quick(suffix).odd,false,name+' '+suffix);
    }
    for(const suffix of ['No Disc Missing Manual','Manual Only Missing Manual','No Cartridge No Manual','Case Only Missing Manual'])
      assert.ok(quick(suffix).odd,name+' '+suffix);
    assert.equal(check('No Disc No Manual'),false);
    assert.ok(check('No Case Missing Manual','loose'));
    if(platform!=='Nintendo DS')assert.ok(check('No Disc Scratches Missing Manual'));
    for(const prefix of ['Case Only','Manual Only','No Game','No Disc','No Cartridge','Missing Disc','Disc Only','Cartridge Only','No Case','PAL','Greatest Hits','+ Another Game'])
      assert.equal(check(prefix+' Missing Manual Great Shape!'),false,name+' '+prefix);
  }
});
test('Game Boy hardware keeps matching packaging separate from extra games', () => {
  const p={'product-name':'Game Boy Color Grape','console-name':'GameBoy Color',genre:'Systems'};
  const game='Nintendo Game Boy Color Purple Grape Complete in Box';
  const match=(title,product=p)=>invoke('floorSaleListingMismatch',{title,directEbay:true},product);
  for(const suffix of [' with Game Boy Color manual',' w/ Game Boy Color Box',' includes Gameboy Color manual'])
    assert.equal(match(game+suffix),null,suffix);
  for(const suffix of [' includes a game',' includes Pokemon Yellow cartridge',' with Game Boy Color manual + game',' w/ games',' with Game Boy Advance manual'])
    assert.ok(match(game+suffix),suffix);
});

test('UKV packaging identifies a UK release even inside a Nintendo booklet code', () => {
  const p={'product-name':'Game Boy Color Grape','console-name':'GameBoy Color',genre:'Systems'};
  const game='Nintendo Game Boy Color Purple Grape Complete in Box';
  const match=(title,product=p)=>invoke('floorSaleListingMismatch',{title,directEbay:true},product);
  for(const suffix of [' CGB-UKV-1',' UKV']){
    assert.match(match(game+suffix),/region/);
    assert.equal(match(game+suffix,{...p,'console-name':'PAL GameBoy Color'}),null);
  }
  for(const suffix of ['', ' CGB-USA-1',' CGB-001'])assert.equal(match(game+suffix),null);
  const cart={'product-name':'Tetris','console-name':'GameBoy'};
  assert.match(match('Tetris Nintendo Game Boy UKV',cart),/region/);
  assert.equal(invoke('floorRegionMismatch','Tetris UKVersionLabel',cart),null);
});

test('selected PAL releases use matching region evidence without admitting unrelated imports or games', () => {
  const pal = {...item,id:'220','product-name':'Farming Simulator 22','console-name':'PAL Xbox Series X','cib-price':2800,'new-price':3700};
  const us = {...pal,id:'221','console-name':'Xbox Series X'};
  for (const title of ['Farming Simulator 22 Xbox Series X PAL', 'Farming Simulator 22 Xbox Series X PEGI 3',
    'Farming Simulator 22 Xbox Series X UK Version', 'Farming Simulator 22 Xbox Series X European',
    'Farming Simulator 22 Xbox Series X UK', 'Farming Simulator 22 Xbox Series X PAL Italian Version']) {
    assert.equal(invoke('floorListingMismatch',title,pal),null,title);
    assert.equal(invoke('floorAmazonMismatch',{product:pal,condition:'cib',amazon:{found:true,title,offers:[]}}),null,title);
    assert.ok(invoke('floorListingMismatch',title,us),'PAL cannot price US copy: '+title);
  }
  const ordinary='Farming Simulator 22 Xbox Series X CIB';
  assert.match(invoke('floorListingMismatch',ordinary,pal),/region/,'direct listing needs region evidence');
  assert.match(invoke('floorAmazonMismatch',{product:pal,condition:'cib',amazon:{found:true,title:ordinary}}),/region/,'Amazon cannot borrow PC region');
  assert.equal(invoke('floorListingMismatch',ordinary,pal,pal['console-name']),null,'recorded PAL catalog fills omitted region');
  assert.match(invoke('floorListingMismatch',ordinary,pal,us['console-name']),/region/,'US catalog does not prove PAL');
  for (const suffix of ['USA ESRB','NTSC-J Japanese Import','Asia English Version']) {
    assert.ok(invoke('floorListingMismatch',ordinary+' '+suffix,pal,pal['console-name']),suffix+' overrides catalog');
  }
  const italian={...pal,'product-name':'Farming Simulator 22 [Italian Version]'};
  assert.ok(invoke('floorListingMismatch',ordinary+' PAL French Version',italian),'named language still must match');
  assert.match(invoke('floorListingMismatch','Thrustmaster SimTask FarmStick Joystick for Farming Simulator 25, Xbox Series X',pal),/selected game or product/,'wrong game is not a region error');
  for(const condition of ['cib','new']) {
    const title=ordinary+(condition==='new'?' Brand New Sealed':'');
    const row={title,price:3000,date:'2026-10-25',url:'https://www.ebay.com/itm/123456789012',sourcePcId:pal.id,sourcePcConsole:pal['console-name']};
    const input=cur(pal,{condition,sales:{[condition]:[row]}});
    assert.equal(invoke('floorSales',input)[0].odd,false,'PAL own page accepted for '+condition);
    const checked=invoke('floorEbayResult',row,pal,{id:'123456789012',state:'sold',title,price:3000,conditionText:condition==='new'?'Brand New':'Pre-Owned'},condition);
    assert.equal(checked.state,'sold','same listing check retains catalog context');
    const direct={...input,directEbay:{result:{state:'ready',sales:[{id:'123456789012',title,price:3000,shipping:0,state:'sold',conditionText:condition==='new'?'Brand New':'Pre-Owned',sellerCountry:'United States'}]}}};
    assert.equal(invoke('floorSales',direct)[0].odd,false,'deduplicated same ID retains catalog provenance');
    direct.directEbay.result.sales[0].title=title+' USA ESRB';
    assert.equal(invoke('floorSales',direct)[0].odd,true,'direct conflict still overrides catalog');
  }
  const outside=cur(pal,{directEbay:{result:{state:'ready',sales:[{id:'123456789013',title:ordinary+' PAL',price:3000,shipping:0,state:'sold',conditionText:'Pre-Owned',sellerCountry:'Italy',locationSource:'ebay-located-in'}]}}});
  assert.equal(invoke('floorSales',outside).find(s=>s.directEbay).odd,false,'PAL copies can use matching overseas sales');
  for (const [system, label, country] of [['PAL Playstation 4','PAL','United Kingdom'],['JP Playstation 4','NTSC-J Japanese Import','Japan']]) {
    const p={...item,'console-name':system};
    const title='Example Game PS4 CIB '+label;
    const row={title,price:3000,date:invoke('floorSaleAgeWindow').today,url:'https://www.ebay.com/itm/123456789014',sellerCountry:country,locationSource:'ebay-located-in'};
    const input=cur(p,{sales:{cib:[row]}});
    assert.equal(invoke('floorSales',input)[0].odd,false,'matching import seller '+country);
    const result={id:'123456789014',title,price:3000,state:'sold',conditionText:'Pre-Owned',sellerCountry:country,locationSource:'ebay-located-in'};
    assert.equal(invoke('floorEbayResult',row,p,result,'cib').state,'sold');
    assert.equal(invoke('floorEbayResult',row,p,{...result,state:'ended'},'cib').state,'ended');
    assert.equal(invoke('floorEbayResult',row,p,{...result,state:'offer'},'cib').state,'offer');
    assert.equal(invoke('floorEbayResult',row,p,{...result,conditionText:'Brand New'},'cib').state,'mismatch');
    assert.equal(invoke('floorEbayResult',row,p,{...result,title:'Example Game PS4 CIB USA ESRB'},'cib').state,'mismatch');
    input.ebayChecks={results:{'123456789014':{state:'location'}}};
    assert.equal(invoke('floorSales',input)[0].verification.state,'unknown','saved location exclusion must be rechecked');
    assert.equal(invoke('floorEbayCandidates',input,1).length,1,'recheck the newly eligible driver');
  }
  const domesticRow={title:'Example Game PS4 CIB',price:3000,date:'2026-11-01',url:'https://www.ebay.com/itm/123456789014',sellerCountry:'United Kingdom',locationSource:'ebay-located-in'};
  assert.equal(invoke('floorSales',cur(item,{sales:{cib:[domesticRow]}}))[0].exclusion,'Seller outside North America','US inventory keeps existing seller rule');
  const warning=invoke('floorSearchWarnings',{state:'ready',partial:true,issues:[{code:'location'}]},pal);
  assert.ok(!warning[0].detail.includes('Only North American'));
});

test('game sets and a separate base game cannot price a single subtitled sequel', () => {
  const product = {...item, 'product-name':'Doom Eternal', 'console-name':'Xbox One', 'cib-price':1461};
  const titles = [
    'Doom & Doom Eternal Xbox One Game Set of 2. Excellent Condition w Manual. Tested',
    'Doom Eternal Xbox One Game Set of Two',
    'Doom Eternal Xbox One set of 2 games',
    'Doom Eternal Xbox One game pack of 3',
    'Doom & Doom Eternal Xbox One CIB',
    'Doom Eternal & Doom Xbox One CIB',
  ];
  for (const title of titles) {
    assert.match(invoke('floorListingMismatch',title,product),/^Multiple-game/,title);
    assert.match(invoke('floorAmazonMismatch',{product,condition:'cib',amazon:{found:true,title}}),/^Multiple-game/,title);
  }
  for (const title of ['Doom Eternal - Microsoft Xbox One - Video Game',
    'Doom Eternal Xbox One Complete Disc + Case + Manual',
    'Doom Eternal Xbox One CIB with 2 inserts']) {
    assert.equal(invoke('floorListingMismatch',title,product),null,title);
  }
  assert.equal(invoke('floorNamedGameBundle','Ratchet & Clank PS4 CIB',
    {...product,'product-name':'Ratchet & Clank','console-name':'Playstation 4'}),false,'official title conjunction is not a bundle');
  assert.equal(invoke('floorNamedGameBundle','Doom & Doom Eternal Collection Xbox One',
    {...product,'product-name':'Doom & Doom Eternal Collection'}),false,'selected compilation retains its titles');
  assert.deepEqual(Array.from(invoke('floorGameCounts','Final Fantasy 2 games')),['2']);
  assert.deepEqual(Array.from(invoke('floorGameCounts','Example Game set of two')),['2']);
  assert.deepEqual(Array.from(invoke('floorGameCounts','Doom Eternal Xbox One 2 disc set')),[],'multiple discs are not multiple games');
  const single='Doom Eternal - Microsoft Xbox One - Video Game';
  const input=cur(product,{sales:{cib:[{title:titles[0],price:3800},{title:single,price:3046}]}});
  assert.equal(invoke('floorAutoSale',invoke('floorSales',input)).sale.price,3046,'PriceCharting must skip the two-game set');
  input.sales.cib=[];
  input.directEbay={result:{state:'ready',sales:[titles[0],single].map((title,i)=>({
    id:String(123456789060+i),title,price:i ? 2499 : 3000,shipping:i ? 547 : 800,state:'sold',
    conditionText:'Pre-Owned',sellerCountry:'United States',locationSource:'ebay-located-in',
  }))}};
  assert.equal(invoke('floorAutoSale',invoke('floorSales',input)).sale.price,3046,'verified direct-search bundle must not drive pricing');
  assert.equal(invoke('floorResult',input).r.price,3000,'normal rounding and premiums stay intact');
});

test('abbreviated sequel bundles cannot price an unnumbered first game', () => {
  const product = {...item, 'product-name':'Dragon Ball Xenoverse', 'console-name':'Xbox One', 'cib-price':888};
  const titles = [
    'Dragon Ball Xenoverse And Xenoverse 2 Microsoft Xbox One 2013 Bandai Namco Games',
    'Dragon Ball Xenoverse & Xenoverse II Xbox One CIB',
    'Xenoverse 2 and Dragon Ball Xenoverse Xbox One CIB',
    'Dragon Ball Xenoverse + Dragon Ball Xenoverse 2 Xbox One',
  ];
  for (const title of titles) {
    assert.match(invoke('floorListingMismatch',title,product),/^Multiple-game/,title);
    assert.match(invoke('floorAmazonMismatch',{product,condition:'cib',amazon:{found:true,title}}),/^Multiple-game/,title);
  }
  const single = 'Dragon Ball XenoVerse (Microsoft Xbox One, 2015) FREE SHIPPING';
  for (const title of [single, 'Dragon Ball Xenoverse Xbox One Complete Disc + Case + Manual',
    'Dragon Ball Xenoverse Xbox One CIB with 2 inserts']) {
    assert.equal(invoke('floorListingMismatch',title,product),null,title);
  }
  assert.equal(invoke('floorNamedGameBundle','Dragon Ball Xenoverse 2 & Xenoverse II Xbox One',
    {...product,'product-name':'Dragon Ball Xenoverse 2'}),false,'same sequel number is not a bundle');
  assert.equal(invoke('floorNamedGameBundle','Dragon Ball Xenoverse and Xenoverse 2 Collection Xbox One',
    {...product,'product-name':'Dragon Ball Xenoverse Collection'}),false,'selected collections retain their games');
  assert.equal(invoke('floorNamedGameBundle','Star Wars Battlefront and Battlefront II Xbox One',
    {...product,'product-name':'Star Wars Battlefront'}),true,'general abbreviated-series rule');
  const input=cur(product,{sales:{cib:[{title:titles[0],price:1879},{title:single,price:1424}]}});
  assert.equal(invoke('floorAutoSale',invoke('floorSales',input)).sale.price,1424,'PriceCharting skips the bundle');
  input.sales.cib=[];
  input.directEbay={result:{state:'ready',sales:[titles[0],single].map((title,i)=>({
    id:String(123456789080+i),title,price:i ? 1424 : 999,shipping:i ? 0 : 880,state:'sold',
    conditionText:'Pre-Owned',sellerCountry:'United States',locationSource:'ebay-located-in',
  }))}};
  assert.equal(invoke('floorAutoSale',invoke('floorSales',input)).sale.price,1424,'verified bundle cannot win or stop search');
});

test('two-digit and repeated-series bundles are excluded before selecting a price', () => {
  const p={...item,'product-name':'Farming Simulator 22','console-name':'Xbox Series X'};
  for(const title of ['Farming Simulator 19 And 22 Xbox Series X W/ Case & Game',
    'Farming Simulator 22 & Farming Simulator 19 Platinum - Xbox Series X - Xbox One',
    'Farming Simulator 2022 & Farming Simulator 2019 Xbox Series X',
    'Farming Simulator 22 / 25 Xbox Series X']) {
    assert.equal(invoke('floorListingMismatch',title,p),'Multiple-game lot or bundle',title);
    assert.equal(invoke('floorAmazonMismatch',{product:p,condition:'cib',amazon:{found:true,title}}),'Multiple-game lot or bundle',title);
    assert.equal(invoke('floorSales',cur(p,{sales:{cib:[{title,price:3500}]}}))[0].odd,true,title);
  }
  assert.equal(invoke('floorListingMismatch','Farming Simulator 22, 2021 Xbox Series X',p),null,'release year is not another game');
  assert.equal(invoke('floorNumberedGameBundle','Farming Simulator 22 Xbox Series X discs 1 & 2',p),false,'disc numbers are not games');
});

test('scattered title words, reverse quantity lots and foreign carts cannot price a single Pokemon game', () => {
  const product = { ...item, 'product-name': 'Pokemon X', 'console-name': 'Nintendo 3DS', 'cib-price': 3863 };
  const titles = [
    'Pokemon Ultra Sun, Ultra Moon, Sun, Moon, X, Y, Alpha, Omega - Unlocked All 807+',
    'Pokemon Ultra Sun, Ultra Moon, Sun, Moon, X, Y, Alpha, Omega - Unlocked All 807',
    'Pokemon Games 17 x Nintendo DS NDS 3DS Authentic Japanese Carts Only',
    'Pokemon Games 17 × Nintendo DS NDS 3DS Authentic Carts Only',
    'Pokemon X Nintendo 3DS Japanese Carts Only',
  ];
  for (const title of titles) {
    assert.ok(invoke('floorListingMismatch', title, product), title);
    assert.ok(invoke('floorAmazonMismatch', { product, condition: 'cib', amazon: { found: true, title } }), title);
  }
  const single = 'POKEMON X NINTENDO 3DS VIDEO GAME CARTRIDGE WITH CASE BOOKLET DS';
  for (const title of [single, 'Pokemon X (Nintendo 3DS, 2013) - Complete Original - Used - Tested',
    'Pokemon Nintendo 3DS X Version Complete', 'Pokemon X Version Complete In Box Nintendo 3DS 2013 Manual Inserts']) {
    assert.equal(invoke('floorListingMismatch', title, product), null, title);
  }
  assert.match(invoke('floorRegionMismatch', titles[4], product), /Japanese/);
  assert.equal(invoke('floorRegionMismatch', titles[4], {...product, 'console-name':'JP Nintendo 3DS'}), null);
  const example = cur(product, { sales: { cib: [...titles.map(title => ({title,price:56999})), {title:single,price:4995}] } });
  assert.equal(invoke('floorAutoSale', invoke('floorSales', example)).sale.price, 4995);
  const priced = invoke('floorResult', {...example, product:{...product,'gamestop-price':5499},
    amazon:{found:true,title:'Pokemon X Nintendo 3DS',offers:[{price:5654,sub:'like_new'},{price:6499,sub:'new'}]}});
  assert.equal(priced.b.basis,5654,'matching Amazon reference beats the legitimate single-game sale');
  assert.equal(priced.r.price,5500,'screenshot references yield $55 with current rounding and unchanged 3DS premium');
  example.sales.cib = [];
  example.directEbay = { result: { state:'ready', sales: titles.map((title,i) => ({id:String(123456789010+i),
    title,price:56999,shipping:0,state:'sold',conditionText:'Pre-Owned',sellerCountry:'United States',locationSource:'ebay-located-in'})) } };
  assert.ok(invoke('floorSales', example).every(s => s.odd), 'sold badges and specific premiums cannot admit mismatches');
  assert.equal(invoke('floorAutoSale', invoke('floorSales', example)).sale, null);
});

test('subtitled sequel bundles cannot drive pricing or stop direct eBay search', () => {
  const product = { ...item, 'product-name': 'Dark Souls II: Scholar of the First Sin', 'console-name': 'Xbox One' };
  const titles = [
    'Xbox One Dark Souls II: Scholar of the First Sin & Dark Souls III',
    'Xbox One Dark Souls II: Scholar of the First Sin & Dark Souls III The Fire Fades',
    'Dark Souls 3 and Dark Souls 2 Scholar of the First Sin Xbox One',
  ];
  const single = 'Dark Souls II: Scholar of the First Sin Xbox One Complete';
  for (const title of titles) {
    assert.equal(invoke('floorListingMismatch', title, product), 'Multiple-game lot or bundle', title);
    assert.equal(invoke('floorAmazonMismatch', { product, condition: 'cib', amazon: { found: true, title } }), 'Multiple-game lot or bundle', title);
  }
  const example = cur(product, { sales: { cib: [{ title: titles[0], price: 3198 }, { title: single, price: 2534 }] } });
  assert.equal(invoke('floorAutoSale', invoke('floorSales', example)).sale.price, 2534, 'PriceCharting bundle must not set the baseline');
  example.sales.cib = [];
  example.directEbay = { result: { state: 'ready', sales: titles.map((title, i) => ({
    id: String(123456789010 + i), title, price: 3198, shipping: 0, state: 'sold', conditionText: 'Pre-Owned',
    sellerCountry: 'United States', locationSource: 'ebay-located-in',
  })) } };
  assert.ok(invoke('floorSales', example).every(s => s.odd), 'verified sold status cannot make bundled games eligible');
  for (const title of [single, 'Dark Souls II 2 Scholar of the First Sin Microsoft Xbox One LN PERFECT COMPLETE!',
    single + ' with Manual & Map', single + ' discs 1 & 2', single + ' / Dark Souls 2 Scholar of the First Sin']) {
    assert.equal(invoke('floorListingMismatch', title, product), null, title);
  }
  assert.equal(invoke('floorNumberedGameBundle', titles[0], { ...product, 'product-name': 'Dark Souls Trilogy' }), false);
});

test('a built-in plus sign does not admit an extra game or controller in a CIB sale', () => {
  for (const [name,listing] of [
    ['Pikmin 1 + 2','Pikmin 1+2'],
    ['Pikmin 1 + 2','Pikmin 1 Plus 2'],
    ['Grandia 1 + 2','Grandia 1 & 2'],
    ['Mario + Rabbids Kingdom Battle','Mario + Rabbids Kingdom Battle'],
    ["Super Mario 3D World + Bowser's Fury","Super Mario 3D World + Bowsers Fury"],
    ['Super Mario Galaxy + Super Mario Galaxy 2','Super Mario Galaxy + Super Mario Galaxy 2'],
  ]) {
    const p = {'product-name':name,'console-name':'Nintendo Switch','cib-price':4600};
    const game = listing + ' Nintendo Switch CIB';
    for (const suffix of ['', ' + Case + Manual', ' + Free Shipping',' + 1 Year Warranty']) {
      assert.equal(invoke('floorListingMismatch',game+suffix,p),null,game+suffix);
    }
    for (const suffix of [' + Splatoon 3',' & Zelda Tears of the Kingdom',', Mario Kart 8',' + Switch Joy-Cons']) {
      const title = game + suffix;
      assert.match(invoke('floorSaleListingMismatch',{title},p,title,true),/bundle|multiple-game/i,title);
      const q = {product:p,condition:'cib',quickSales:{sales:{cib:[{title,price:9900}]}}};
      assert.equal(invoke('floorQuickSales',q)[0].odd,true,title);
    }
  }
  const product = {'product-name':'Pikmin 1 + 2','console-name':'Nintendo Switch'};
  for (const title of ['Pikmin 1+2+3 Switch','Pikmin 1 + 2 & 3 Switch','Pikmin 1 + 2 Nintendo Switch + Splatoon 3'])
    assert.ok(invoke('floorListingMismatch',title,product,'',true),title);
});
test('standalone New tags in the middle of seller titles do not count as used stock', () => {
  for (const [name,system,title] of [
    ["Super Mario 3D World + Bowser's Fury",'Nintendo Switch',"Super Mario 3D World + Bowser's Fury Nintendo Switch (NEW) Slight Tear At Top"],
    ['Sonic Racing: CrossWorlds','Playstation 5','PS5 Sonic Racing CrossWorlds *NEW*Loose Disc'],
    ['New Super Mario Bros','Nintendo DS','New Super Mario Bros [NEW] DS USA'],
  ]) {
    const p = {'product-name':name,'console-name':system};
    assert.equal(invoke('floorOdd',{title,cibUsedEvidence:true},'cib',null,p),true,title);
    assert.equal(invoke('floorOdd',{title:name+' (Like New) '+system},'cib',null,p),false);
    assert.equal(invoke('floorOdd',{title:name+' (New Case) '+system},'cib',null,p),false);
  }
});
test('two-in-one labels and used-condition shorthand preserve the distinction from extra cartridges', () => {
  for (const name of ['Pikmin 1 + 2','Grandia 1 + 2']) {
    const p={'product-name':name,'console-name':'Nintendo Switch'};
    const listing=name.replace(' + ','+') + ' Nintendo Switch';
    for (const suffix of [' Two Games in One Action Adventure E10+', ' 2 Games in 1 CIB'])
      assert.equal(invoke('floorListingMismatch',listing+suffix,p),null);
    for (const suffix of [' 2 Cartridges',' Three Games in One',' Two games in one + Splatoon 3'])
      assert.ok(invoke('floorListingMismatch',listing+suffix,p,'',true));
    for (const suffix of [' *LOOSE COPY*',' EUC Tested And Working',' (Played One Time)']) {
      const title=listing+suffix;
      assert.equal(invoke('floorListingMismatch',title,p),null,title);
      assert.equal(invoke('floorOdd',{title},'new',null,p),true);
    }
    assert.equal(invoke('floorLooseConditionMismatch',listing+' *LOOSE COPY*','loose',p),null);
    assert.ok(invoke('floorLooseConditionMismatch',listing+' EUC','loose',p));
  }
  assert.ok(invoke('floorListingMismatch','Pikmin 3 Nintendo Switch Two Games in One',
    {'product-name':'Pikmin 3','console-name':'Nintendo Switch'}));
});
test('Numbered compilations keep their own games and reject bundles with more sequels', () => {
  for (const [name,platform,legit,bundle] of [
    ['Pikmin 1 + 2','Nintendo Switch','Pikmin 1 + 2 for Nintendo Switch','Pikmin 1+2, Pikmin 3, Pikmin 4 (Nintendo Switch) CIB / Complete'],
    ['Grandia 1 + 2','Nintendo Switch','Grandia 1 + 2 Nintendo Switch','Grandia 1+2 & Grandia 3 Nintendo Switch'],
    ['Tony Hawk Pro Skater 1 + 2','Playstation 4','Tony Hawk Pro Skater 1+2 PS4','Tony Hawk Pro Skater 1 + 2 and Tony Hawk Pro Skater 4 PS4']
  ]) {
    const p={'product-name':name,'console-name':platform};
    assert.equal(invoke('floorNumberedGameBundle',legit,p),false,legit);
    assert.equal(invoke('floorNumberedGameBundle',bundle,p),true,bundle);
    assert.match(invoke('floorListingMismatch',bundle,p),/Multiple-game/);
  }
  const p={'product-name':'Pikmin 1 + 2','console-name':'Nintendo Switch','cib-price':4600,'gamestop-price':4499,'release-date':'2023-09-22'};
  const rows=[['940090099385','Pikmin 1 + 2 for Nintendo Switch',7300,557],
    ['840165314933','Pikmin 1+2, Pikmin 3, Pikmin 4 (Nintendo Switch) CIB / Complete',12999,699]
  ].map(([id,title,price,shipping])=>({id,title,price,shipping,url:'https://www.ebay.com/itm/'+id,
    state:'sold',conditionText:'Pre-Owned',sellerCountry:'United States',date:new Date().toISOString().slice(0,10)}));
  const card={product:p,condition:'cib',sales:{cib:[]},amazon:{found:false},directEbay:{result:{state:'ready',sales:rows}},
    ebayChecks:{results:{'940090099385':{state:'sold',price:7300}}}};
  const result=invoke('floorResult',card);
  assert.equal(result.b.basis,7857);
  assert.equal(result.r.price,8000);
});

test('Annual games keep the specific season despite other dates or a permissive title review', () => {
  for(const [game,system,same,wrong,extra] of [
    ['NFL Blitz 2000','Nintendo 64','NFL Blitz 2000','NFL Blitz 2001','2001'],
    ['NCAA Football 2006','Playstation 2','NCAA 06 Football','NCAA Football 05','07'],
    ['Madden NFL 25','Playstation 5','Madden 25','Madden NFL 24','24'],
    ['MLB The Show 23','Playstation 4','MLB The Show 2023','MLB The Show 22','22'],
    ['NBA 2K2','Sega Dreamcast','NBA 2K2','NBA 2K','2K1'],
    ['NBA 2K24','Playstation 5','NBA2K24','NBA 2K23','2K23'],
    ['Just Dance 2022','Nintendo Switch','Just Dance 2022','Just Dance 2023','2023']
  ]) {
    const p={'product-name':game,'console-name':system};
    const match=(title,ai=false)=>invoke('floorListingMismatch',title+' ('+system+', 2021) CIB',p,'',ai);
    assert.equal(match(same),null,game);
    for(const title of [wrong,game+' and '+wrong,game+' and '+extra,game+' & '+extra,same+' Deluxe Edition'])
      assert.ok(match(title,true),title);
  }
  const p={'product-name':'NCAA Football 2006','console-name':'Playstation 2'};
  assert.equal(invoke('floorListingMismatch','NCAA Football 06 (Sony PlayStation 2, 2005) CIB Complete W/Manual',p),null);
  for(const name of ['Super Mario 64','Starcraft 64']) {
    const same={'product-name':name,'console-name':'Nintendo 64'};
    assert.equal(invoke('floorAnnualListing',name+' N64 1999',same).title,name+' N64 1999');
  }
});
test('Repeated PlayStation labels keep only the selected generation', () => {
  for(const [game,n] of [['MLB The Show 23',4],['NCAA Football 2006',2],['Madden NFL 25',5]]) {
    const p={'product-name':game,'console-name':'Playstation '+n};
    const match=v=>invoke('floorListingMismatch',game+' (PS'+n+', PLAYSTATION'+v+') BRAND NEW AND FACTORY SEALED',p,'',true);
    assert.equal(match(n),null,game);
    assert.ok(match(n%5+1),game);
  }
});
test('Platinum Family Hits and two-game combos remain separate after title review', () => {
  for (const [game,extra] of [['Viva Pinata','Banjo Kazooie'],['Kung Fu Panda','LEGO Indiana Jones']]) {
    const base={'product-name':game,'console-name':'Xbox 360'};
    const family={...base,'product-name':game+' [Platinum Family Hits]'};
    const match=(p,t)=>invoke('floorListingMismatch',t+' Xbox 360 CIB',p,'',true);
    assert.equal(invoke('floorStandardGame',family),null);
    assert.equal(match(base,game),null);
    assert.ok(match(base,game+' Platinum Family Hits'));
    assert.ok(match(family,game));
    assert.ok(match(family,game+' Platinum Hits'));
    assert.equal(match(family,game+' Platinum Family Hits'),null);
    assert.ok(match(base,extra+' & '+game+' combo'));
    assert.equal(match(base,game+' Case & Manual Combo'),null);
    const combo=extra+' and '+game+' Combo';
    assert.equal(match({...base,'product-name':combo},combo),null);
  }
});
test('GTA IV reprints reject IV and V bundles despite duplicate numerals and intervening labels', () => {
  const p={'product-name':'Grand Theft Auto IV [Platinum Hits]','console-name':'Xbox 360','cib-price':1040};
  const bundles=[
    'Grand Theft Auto IV 4 Platinum Hits & V 5 Xbox 360 Complete With Manual and Map',
    'Grand Theft Auto IV Platinum Hits & V Xbox 360 CIB',
    'Grand Theft Auto IV 4 & V 5 Xbox 360 Platinum Hits',
    'Grand Theft Auto V 5 and IV 4 Platinum Hits Xbox 360',
    'Grand Theft Auto IV Platinum Hits + Grand Theft Auto V Xbox 360',
  ];
  for(const title of bundles) {
    assert.match(invoke('floorListingMismatch',title,p),/Multiple-game/);
    assert.match(invoke('floorSaleListingMismatch',{title,source:'direct-ebay'},p),/Multiple-game/);
    assert.ok(invoke('floorAmazonMismatch',cur(p,{amazon:{found:true,title,offers:[{price:2393}]}})),title);
    const sale={title,price:2393,url:'https://www.ebay.com/itm/123456789077'};
    assert.equal(invoke('floorEbayResult',sale,p,{id:'123456789077',title,price:2393,state:'sold'},'cib').state,'mismatch');
  }
  const single='Grand Theft Auto IV 4 Platinum Hits Xbox 360 Complete With Manual and Map';
  assert.equal(invoke('floorListingMismatch',single,p),null);
  assert.equal(invoke('floorNumberedGameBundle',single+' discs 1 & 2',p),false);
  assert.equal(invoke('floorNumberedGameBundle','Grand Theft Auto IV 4 Platinum Hits & IV 4 Xbox 360',p),false);
  const rows=[{title:bundles[0],price:2393},{title:single,price:1999}];
  assert.equal(invoke('floorQuickBasis',cur(p,{quickSales:{sales:{cib:rows}}})).basis,1999);
  assert.equal(invoke('floorResult',cur(p,{sales:{cib:rows}})).b.basis,1999);
});

test('budget reprints use their own version for quick and full pricing while specific premiums survive', () => {
  const p={'product-name':'Grand Theft Auto IV [Platinum Hits]','console-name':'Xbox 360','cib-price':1040};
  for(const label of ['Platinum Hits','PlayStation Hits','Greatest Hits',"Player's Choice",'Nintendo Selects']) {
    const product={...p,'product-name':`Example Adventure [${label}]`};
    assert.equal(invoke('floorStandardGame',product),null,label);
    assert.equal(invoke('floorQuickPricing',cur(product,{quickPricingEnabled:true})),true,label);
    assert.equal(invoke('floorQuickPricing',cur({...product,'cib-price':1499},{quickPricingEnabled:true})),true);
    assert.equal(invoke('floorQuickPricing',cur({...product,'cib-price':1500},{quickPricingEnabled:true})),false);
  }
  for(const name of ['Example Adventure [Collector\'s Edition]', 'Example Adventure [Platinum Hits] [Deluxe Edition]',
    'Example Adventure Complete Edition [Platinum Hits]'])
    assert.equal(invoke('floorQuickPricing',cur({...p,'product-name':name},{quickPricingEnabled:true})),false,name);
  const title='Grand Theft Auto IV Platinum Hits Xbox 360 Complete';
  const c=cur(p,{quickPricingEnabled:true,quickSales:{sales:{cib:[{title,price:2498}]}},sales:{cib:[{title,price:2498}]},
    standardGame:{product:{...p,'product-name':'Grand Theft Auto IV'},sales:{cib:[{title:'Grand Theft Auto IV Xbox 360 CIB',price:4122}]}},
    amazon:{found:false,standard:{found:true,title:'Grand Theft Auto IV Xbox 360',offers:[{price:4999,sub:'very_good'}]}}});
  assert.equal(invoke('floorResult',c).r.price,2500);
  assert.equal(invoke('floorResult',{...c,researchRequested:true}).b.basis,2498,'Full research ignores stale standard-game results too');
  assert.ok(invoke('floorListingMismatch','Grand Theft Auto IV Xbox 360 CIB',p),'Other-version sales remain excluded');
  const old=json('settings.floorPremiums');
  try {
    run('settings.floorPremiums=[{phrase:"Grand Theft Auto IV",pct:50}]');
    assert.equal(invoke('floorQuickPricing',c),false,'Specific premium still triggers normal research');
    assert.equal(invoke('floorResult',c).r.price,3500,'50% premium and existing rounding still apply to own-edition baseline');
  } finally { run(`settings.floorPremiums=${JSON.stringify(old)}`); }
});

test('numbered sequel pairs are bundles for single games on both eBay and Amazon', () => {
  const product = { ...item, 'product-name': 'Kingdom Hearts', 'console-name': 'Playstation 2' };
  for (const title of ['Kingdom Hearts 1 & 2 (I & II) PS2 - Sony PlayStation 2, 2005 Greatest Hits CIB',
    'Kingdom Hearts I + II PS2 CIB', 'Kingdom Hearts 1 and 2 PS2 Complete',
    'Kingdom Hearts I/II PS2', 'Kingdom Hearts 1, 2 Playstation 2']) {
    assert.equal(invoke('floorListingMismatch', title, product), 'Multiple-game lot or bundle', title);
    assert.equal(invoke('floorAmazonMismatch', { product, condition: 'cib', amazon: { found: true, title, offers: [{ price: 9999 }] } }), 'Multiple-game lot or bundle', title);
    assert.equal(invoke('floorListingMismatch', title, { ...product, 'product-name': 'Kingdom Hearts 2' }), 'Multiple-game lot or bundle');
  }
  for (const [name, title] of [['God of War', 'God of War 1 & 2 PS2 CIB'], ['God of War II', 'God of War I and II PS2'],
    ['Star Wars Battlefront', 'Star Wars Battlefront 1/2 PS2']]) {
    assert.equal(invoke('floorListingMismatch', title, { ...product, 'product-name': name }), 'Multiple-game lot or bundle');
  }
  for (const title of ['Kingdom Hearts PS2 compatible PS1 & PS2', 'Kingdom Hearts PS2 discs 1 & 2',
    'Black Label Kingdom Hearts PlayStation 2 PS2 Complete CIB w/ Reg Card']) {
    assert.equal(invoke('floorNumberedGameBundle', title, product), false, title);
  }
  assert.equal(invoke('floorListingMismatch', 'Kingdom Hearts 1 & 2 PS2 CIB', { ...product, 'product-name': 'Kingdom Hearts 1 & 2' }), null);
  assert.equal(invoke('floorListingMismatch', 'Final Fantasy X/X-2 HD Remaster PS4', { ...item, 'product-name': 'Final Fantasy X/X-2 HD Remaster' }), null);
});

test('preorders, multi-game lots and unknown named editions are held for review', () => {
  for (const title of ['Example Game pre-order', 'Example Game presale', 'Example Game PRE SALE',
    'Example Game Zelda 40th Edition', 'Example Game Mario Red Edition', 'Two PlayStation 4 Games Example Game',
    'Example Game + another game', 'Example Game with gun', 'Example Game and sensors']) {
    assert.ok(invoke('floorListingMismatch', title, item), title);
  }
  const product = { ...item, 'product-name': 'Example Game [Zelda 40th Edition]' };
  assert.ok(invoke('floorListingMismatch', 'Example Game Mario 40th Edition PS4', product));
  assert.equal(invoke('floorListingMismatch', 'Example Game Zelda 40th Edition PS4', product), null);
});

test('named content packs stay filtered in research, Amazon and quick pricing', () => {
  const product = { ...item, 'product-name': 'The Evil Within', 'console-name': 'Xbox One', 'cib-price': 809 };
  const packTitle = 'The Evil Within (Xbox One, 2014) with Fighting Chance Pack Lenticular Slipcover';
  for (const title of [packTitle, 'The Evil Within Xbox One Fighting Chance Pack',
    'The Evil Within Xbox One with Survival Pack', 'The Evil Within Xbox One includes Bonus Pack',
    'The Evil Within Xbox One with Last Chance Content Pack']) {
    assert.equal(invoke('floorListingMismatch', title, product), 'Different named content pack', title);
    assert.equal(invoke('floorAmazonMismatch', cur(product, { amazon: { found: true, title } })), 'Different named content pack', title);
  }
  const selected = { ...product, 'product-name': 'The Evil Within [The Fighting Chance Pack]' };
  assert.equal(invoke('floorListingMismatch', packTitle, selected), null);
  assert.ok(invoke('floorListingMismatch', 'The Evil Within Xbox One CIB', selected));
  assert.ok(invoke('floorListingMismatch', 'The Evil Within Xbox One with Survival Pack', selected));
  for (const title of ['The Evil Within Xbox One Complete with Manual and Original Pack-in Inserts',
    'The Evil Within Xbox One CIB with Lenticular Slipcover', 'The Evil Within Xbox One with original poster']) {
    assert.equal(invoke('floorListingMismatch', title, product), null, title);
  }
  const party = { ...item, 'product-name': 'The Jackbox Party Pack', 'console-name': 'Xbox One' };
  assert.equal(invoke('floorListingMismatch', 'The Jackbox Party Pack Xbox One CIB', party), null);
  for (const [name, title] of [['Example Game', 'Example Game PS4 with Survival Pack'],
    ['Another Game', 'Another Game (PS4, 2014) Ripper Pack'],
    ['Third Game', 'Third Game PS4 includes Last Chance Content Pack']]) {
    assert.equal(invoke('floorListingMismatch', title, { ...item, 'product-name': name }), 'Different named content pack');
  }
  assert.equal(invoke('floorSaleGroup', { mismatch: 'Different named content pack' }), 'variant');
  const sales = { cib: [{ title: packTitle, price: 1529, date: '2026-11-01' },
    { title: 'The Evil Within Xbox One CIB', price: 1299, date: '2026-11-02' }] };
  const quick = invoke('floorQuickBasis', cur(product, { quickSales: { sales } }));
  assert.equal(quick.basis, 1299);
  const full = invoke('floorResult', cur(product, { sales }));
  assert.equal(full.b.basis, 1299);
});

test('quick sales locally reject mismatches and outliers, retain history and remain inspectable', () => {
  const product = { ...item, 'product-name': 'Metal Gear Solid 2', 'console-name': 'Playstation 2', 'cib-price': 999 };
  const rows = [
    { title: 'Metal Gear Solid 2 Sons of Libery PS2 CIB', price: 6000, date: '2020-01-01', odd: true, outlier: {}, verification: { state: 'ended' } },
    { title: 'Metal Gear Solid 2 PS2 bundle', price: 5000 },
    { title: 'Metal Gear Solid 2 PS2 Disc Only', price: 4000 },
    { title: 'Metal Gear Solid 2 PS2 PAL', price: 3000 },
    ...Array.from({ length: 6 }, (_, i) => ({ title: 'Metal Gear Solid 2 Sons of Libery PS2 CIB', price: 2000 - i, date:'2020-01-01', odd:true, verification:{state:'ended'} })),
    { title: 'Invalid price', price: 'bad' }, { title: 'Zero price', price: 0 },
  ];
  const c = cur(product, { quickSales: { sales: { cib: rows, new: [{ title: 'Sealed', price: 20000 }] } },
    sales: { cib: [{ title: 'Stale research', price: 30000 }] }, directEbay: { sales: [{ price: 40000 }] } });
  const basis = invoke('floorQuickBasis', c);
  assert.equal(basis.basis, 2000);
  const sales = invoke('floorQuickSales', c);
  assert.equal(sales.length, 10);
  assert.equal(sales.filter(s => s.odd || s.outlier).length, 4);
  assert.equal(sales.some(s => s.verification), false,'Quick mode does not inherit old verification failures');
  assert.equal(sales.find(s=>s.price===2000).odd,false,'Known subtitle spelling and old history are retained');
  assert.equal(invoke('floorListingMismatch', 'Metal Gear Solid 2 Sons of Liberty PS2 CIB', product), null);
  assert.ok(invoke('floorListingMismatch', 'Metal Gear Solid 2 Substance PS2 CIB', product));
  assert.ok(invoke('floorListingMismatch', 'Metal Gear Solid 2 Sons of Liberty and Metal Gear Solid 3 PS2', product));
  const html = invoke('floorQuickSalesHtml', c, basis);
  assert.match(html, /Sons of Libery/);
  assert.match(html, /2020-01-01/);
  assert.match(html, /Show all 10 PriceCharting sales/);
  assert.doesNotMatch(html, /data-sale="/);
  assert.match(invoke('floorQuickSalesHtml', { ...c, showAll: true }, basis), /\$19\.95/);
  assert.match(invoke('floorQuickSalesHtml', { ...c, quickSales: { error: '<offline>' } }, {}), /&lt;offline&gt;/);
});

test('System in a software title keeps game pricing and review while consoles and accessories retain hardware rules', () => {
  for(const [name,platform] of [['System Shock','Playstation 5'],['Metal Arms Glitch in the System','Xbox']]) {
    const p={...item,'product-name':name,'console-name':platform,genre:'Action & Adventure','cib-price':1200};
    assert.equal(invoke('floorConsoleProduct',p),false);
    assert.equal(invoke('floorIsHardware',p),false);
    assert.equal(invoke('floorQuickPricing',cur(p,{quickPricingEnabled:true})),true);
    assert.equal(invoke('floorIsHardware',{...p,genre:'Systems'}),true);
  }
  for(const name of ['Super Nintendo Entertainment System','Nintendo Switch System','System Controller','System Only','Sega Master System','System Bundle','System PS5 Slim']) {
    const p={...item,'product-name':name,genre:'Action & Adventure'};
    assert.equal(invoke('floorIsHardware',p),true,name);
  }
});

test('quick pricing counts a linked transaction once and keeps distinct copies', () => {
  for (const [game,platform] of [["Mirror's Edge",'Playstation 3'],['The Order: 1886','Playstation 4']]) {
    const product={...item,'product-name':game,'console-name':platform,'cib-price':1425};
    const rows=[2400,1100,1000,900].map((price,i)=>({title:game+' '+platform+' CIB Complete',
      date:'2025-12-20',url:'https://www.ebay.com/itm/'+(112233445566+i),price}));
    const repeated=row=>({...row,url:row.url+'?tracking=1'});
    const card=stock=>cur(product,{quickSales:{sales:{cib:stock}}});
    const doubled=card([rows[0],repeated(rows[0]),...rows.slice(1)]);
    assert.equal(invoke('floorQuickBasis',doubled).basis,1100);
    assert.match(invoke('floorQuickSalesHtml',doubled,{}),/Duplicate eBay sale/);
    assert.equal(invoke('floorQuickBasis',card([...rows.slice(0,3),repeated(rows[2])])).basis,2400);
    assert.equal(invoke('floorQuickBasis',card([...rows,{...rows[0],url:'https://www.ebay.com/itm/123456780000'}])).basis,2400);
    assert.equal(invoke('floorQuickBasis',card([...rows,{...rows[0],date:'2025-12-19'}])).basis,2400);
    assert.equal(rows[0].exclusion,undefined);
  }
});
test('impossible supplied dates stay visible but cannot drive pricing or count as sold evidence', () => {
  const product={...item,'product-name':'Dark Cloud','console-name':'Playstation 2','cib-price':1425};
  const id='123456789011', sale={id,title:'Dark Cloud PS2 Complete CIB',price:2400,state:'sold',url:'https://www.ebay.com/itm/'+id};
  for (const date of ['','2026-02-29','2025-04-31','2099-01-01']) {
    const sales={cib:[{...sale,date},{...sale,url:'https://www.ebay.com/itm/123456789012',date:invoke('floorSaleAgeWindow').today,price:1100}]};
    const c=cur(product,{sales,quickSales:{sales}});
    assert.equal(invoke('floorQuickBasis',c).basis,1100);
    assert.equal(invoke('floorResult',c).b.basis,1100);
    assert.match(invoke('floorSales',c)[0].mismatch,/sale date/);
    assert.equal(invoke('floorEbayPageSales',{sales:[sales.cib[0]]}).length,0);
  }
  assert.equal(invoke('floorEbayPageSales',{sales:[{...sale,date:'2024-02-29'}]}).length,1);
});

test('PS2 Metal Gear Solid 2 title review keeps Substance and The Document separate', () => {
  for (const name of ['Metal Gear Solid 2','Metal Gear Solid 2: Sons of Liberty']) {
    const p={'product-name':name,'console-name':'Playstation 2'};
    for (const title of ['Metal Gear Solid 2 Substance PS2 CIB','The Document of Metal Gear Solid 2 PS2',
      'Document of Metal Gear Solid 2 (PS2, 2002) CIB','Metal Gear Solid II: Substance PS2','MGS2 Substance PS2'])
      for (const reviewed of [false,true])
        assert.ok(invoke('floorSaleListingMismatch',{title},p,title,reviewed),title);
    const title='Metal Gear Solid 2 Sons of Liberty PS2 CIB';
    assert.equal(invoke('floorSaleListingMismatch',{title},p,title,true),null,title);
  }
  for (const name of ['Metal Gear Solid 2 Substance','The Document of Metal Gear Solid 2']) {
    const title=name+' PS2 CIB';
    assert.equal(invoke('floorSaleListingMismatch',{title},{'product-name':name,'console-name':'Playstation 2'},title,true),null,title);
  }
});

test('PS1 Metal Gear Solid review preserves explicit alternate releases', () => {
  const p = {'product-name':'Metal Gear Solid','console-name':'Playstation'};
  for (const variant of ['VR Missions','Special Missions','Integral']) {
    const title = 'Metal Gear Solid: '+variant+' PS1 CIB';
    for (const reviewed of [false,true])
      assert.ok(invoke('floorSaleListingMismatch',{title},p,title,reviewed),title);
    assert.equal(invoke('floorSaleListingMismatch',{title},{...p,'product-name':'Metal Gear Solid '+variant},title,true),null,title);
  }
  for (const title of ['Metal Gear Solid-Vr Missions - Sony PlayStation 1 PS1 Complete w/Manual CIB','Metal Gear Solid PS1 VR Missions'])
    assert.ok(invoke('floorSaleListingMismatch',{title},p,title,true),title);
  for (const title of ['Metal Gear Solid Tactical Espionage Action PS1 CIB','Metal Gear Solid PS1 Black Label Complete 2 Disc'])
    assert.equal(invoke('floorSaleListingMismatch',{title},p,title,true),null,title);
});

test('two different game names before the selected title survive review as a lot', () => {
  for (const [name,platform,title] of [
    ['Mario Kart 8 Deluxe','Nintendo Switch','Super Mario 3D All-Stars, Super Smash Bros. Ultimate, Mario Kart 8 Deluxe'],
    ['Donkey Kong 64','Nintendo 64','Dr Mario, Paper Mario, Donkey Kong 64'],
    ['Tekken 4','Playstation 2','Metal Gear Solid, Metal Gear Rising, Tekken 4 PS2']
  ]) {
    const p={'product-name':name,'console-name':platform};
    assert.ok(invoke('floorSaleListingMismatch',{title},p,title,true),title);
    for (const prefix of ['Original case, original manual, ', 'Excellent condition, fast shipping, ', 'NTSC-U, USA, '])
      assert.equal(invoke('floorNamedGameBundle',prefix+name,p),false,prefix);
  }
  const name='The Good, the Bad, and the Ugly';
  assert.equal(invoke('floorNamedGameBundle',name,{'product-name':name,'console-name':'Playstation'}),false);
});

test('leading copy counts before a platform remain lots after title review', () => {
  for (const [name,platform,title] of [['Donkey Kong 64','Nintendo 64','4 x N64 Donkey Kong 64'],
    ['Tekken 3','Playstation','2× PS1 Tekken 3 CIB'],['Tekken 4','Playstation 2','3x PS2 Tekken 4']]) {
    const p={'product-name':name,'console-name':platform};
    for (const reviewed of [false,true])
      assert.ok(invoke('floorSaleListingMismatch',{title},p,title,reviewed),title);
    for (const single of [name+' CIB',name+' CIB 5 sold', '1 x '+platform+' '+name])
      assert.equal(invoke('floorNamedGameBundle',single,p),false,single);
  }
  for (const name of ['4x4 Evolution','Mega Man X4','4 X 4 EVO'])
    assert.equal(invoke('floorNamedGameBundle',name+' PS2',{'product-name':name,'console-name':'Playstation 2'}),false,name);
});

test('reviewed Switch game titles cannot override console evidence', () => {
  const p={'product-name':'Mario Kart 8 Deluxe','console-name':'Nintendo Switch'};
  for (const title of ['Nintendo Switch with Neon Blue and Red Joy‑Con Mario Kart 8 Deluxe [OPEN BOX]',
    'Nintendo Switch OLED - Flawless! Mario Kart 8 Deluxe - with cases',
    'Nintendo Switch V2 HAC-001(-01) Mario Kart 8 Deluxe Sonic Frontiers Case + Box',
    'Nintendo Switch Red Blue Console MarioKart 8 Deluxe Barely Used Excellent w Box']) {
    for (const reviewed of [false,true])
      assert.match(invoke('floorSaleListingMismatch',{title},p,title,reviewed),/Console\/hardware/,title);
  }
  for (const title of ['Nintendo Switch OLED compatible Mario Kart 8 Deluxe', 'Nintendo Switch Mario Kart 8 Deluxe works on HAC-001',
    'Nintendo Switch OLED with no console included Mario Kart 8 Deluxe', 'Nintendo Switch Mario Kart 8 Deluxe CIB'])
    assert.equal(invoke('floorIncludedConsole',title,p),false,title);
});

test('NBA 2K22 quick pricing rejects the Switch console and high outlier without marketplace research', () => {
  const p={id:'1','product-name':'NBA 2K22','console-name':'Nintendo Switch','release-date':'2021-09-10','cib-price':843};
  const rows=[
    {title:'Nintendo Switch with 2 Neon Blue Joy-Cons HAC-001 Console NBA 2K22 64GB SD Card',price:10999},
    {title:'NBA 2K22 - Nintendo Switch',price:3594},
    {title:'NBA 2K22 Nintendo Switch - Complete CIB',price:1795},
    {title:'NBA 2K22 Nintendo Switch 2021 Cart and Case Great Condition',price:1479},
    {title:'2K NBA 2K22 Sports Basketball Game Online Play Nintendo Switch In-Game Purchases',price:1299},
    {title:'NBA 2K22 for Nintendo Switch Game',price:1200},
  ];
  const c=cur(p,{quickPricingEnabled:true,quickSales:{sales:{cib:rows}}});
  assert.equal(invoke('floorQuickPricing',c),true);
  const sales=invoke('floorQuickSales',c);
  assert.ok(sales[0].odd);assert.ok(sales[1].outlier);
  assert.equal(invoke('floorQuickBasis',c).basis,1795);
  assert.equal(invoke('floorResult',c).r.price,1500,'Nearest $5 then existing sports adjustment');
  const html=invoke('floorQuickSalesHtml',c,invoke('floorQuickBasis',c));
  assert.match(html,/Console NBA 2K22/);assert.match(html,/Above 3× PriceCharting/);
  const bad={...c,quickSales:{sales:{cib:rows.slice(0,2)}}};
  assert.equal(invoke('floorQuickBasis',bad).quickFallback,true);
  assert.equal(invoke('floorQuickBasis',bad).basis,843);
  const isolated={...c,quickSales:{sales:{cib:[2500,1200,1150,1100].map(price=>({title:'NBA 2K22 Nintendo Switch CIB',price}))}}};
  assert.ok(invoke('floorQuickSales',isolated)[0].outlier);
  assert.equal(invoke('floorQuickBasis',{...c,typed:2000}).basis,2000,'Staff override remains explicit');
});

test('normal naming, selected extras and genuine collections remain comparable', () => {
  for (const [name, system, title] of [
    ['Example Game', 'Playstation 4', 'Example Game Standard Edition PS4'],
    ['Resident Evil 4', 'Wii', 'Resident Evil 4 Wii Edition'],
    ['Final Fight Guy', 'Super Nintendo', 'Final Fight Guy - Nintendo Super NES'],
    ['Final Fantasy XII', 'Playstation 2', 'Final Fantasy XII 12 PS2 Complete'],
    ['Final Fantasy XII', 'Playstation 2', 'final fantasy xii ps2 complete'],
    ['Super Smash Bros for Nintendo 3DS', 'Nintendo 3DS', 'Super Smash Brothers Nintendo 3DS'],
    ['Nintendo Switch 2 Console', 'Nintendo Switch 2', 'Nintendo Switch 2 System'],
    ['Star Fox 64', 'Nintendo 64', 'Starfox 64 Nintendo 64 cartridge'],
    ['Marvel Spiderman [Game of the Year]', 'Playstation 4', "Marvel's Spider-Man Game of the Year Edition PS4"],
    ['Zelda Skyward Sword [Soundtrack Bundle]', 'Wii', 'The Legend of Zelda: Skyward Sword with Music CD'],
    ['Time Crisis 4 [With Gun]', 'Playstation 3', 'Time Crisis 4 With Gun PS3'],
    ['Halo The Master Chief Collection', 'Xbox One', 'Halo The Master Chief Collection Xbox One CIB'],
    ['Halo The Master Chief Collection', 'Xbox One', 'Halo The Master Chief Collection Xbox One 6 Games'],
    ['Example 3 Games Collection', 'Playstation 4', 'Example Three PS4 Games Collection'],
  ]) assert.equal(invoke('floorListingMismatch', title, { ...item, 'product-name': name, 'console-name': system }), null, title);
  assert.ok(invoke('floorListingMismatch', 'Zelda Skyward Sword with Music CD and statue', { ...item, 'product-name': 'Zelda Skyward Sword [Soundtrack Bundle]', 'console-name': 'Wii' }));
  assert.ok(invoke('floorListingMismatch', 'Guitar Hero Live Bundle with guitar and statue', { ...item, 'product-name': 'Guitar Hero Live [Bundle]', 'console-name': 'Wii U' }));
  assert.ok(invoke('floorListingMismatch', 'Four PS3 Games Mass Effect Trilogy', { ...item, 'product-name': 'Mass Effect Trilogy', 'console-name': 'Playstation 3' }));
  const collection = { ...item, 'product-name': 'Halo The Master Chief Collection', 'console-name': 'Xbox One' };
  const title = 'Halo The Master Chief Collection Xbox One 6 Games';
  const result = invoke('floorResult', cur(collection, { sales: { cib: [{ title, price: 5200 }] },
    amazon: { found: true, title, offers: [{ price: 4000 }] } }));
  assert.equal(result.b.from, 'sale'); assert.equal(result.b.basis, 5200); assert.equal(result.r.price, 5000);
});

test('Amazon missing-title and renewed/digital matches are excluded and visibly explained', () => {
  run('amazonSet = true;');
  for (const title of ['', null, 'Example Game (Renewed)', 'Example Game Digital Download Code']) {
    const example = cur(item, { amazon: { found: true, title, lowest: 7000, offers: [{ price: 7000 }], url: 'https://www.amazon.com/dp/example' } });
    const result = invoke('floorResult', example);
    assert.equal(result.b.from, 'sale'); assert.equal(result.r.price, 2000);
    const html = invoke('floorAmazonHtml', example, result.b);
    assert.ok(html.includes('Excluded from pricing')); assert.ok(!html.includes('class="picked"'));
    assert.ok(invoke('floorBasisInfo', result.b).reviewNotes.some((s) => s.includes('Amazon excluded')));
  }
  const example = cur(item, { amazon: { found: true, title: 'Example Game [French Version] <script>unsafe</script>', offers: [{ price: 1000 }] } });
  assert.ok(invoke('floorAmazonHtml', example, {}).includes('&lt;script&gt;'));
  run('amazonSet = false;');
});

test('variant exclusions precede premiums and leave matching Amazon offers eligible', () => {
  const product = { ...item, 'product-name': 'Pokemon Shield', 'console-name': 'Nintendo Switch' };
  const example = cur(product, { sales: { cib: [{ title: 'Pokemon Shield Nintendo Switch', price: 5000 },
    { title: 'Pokemon Shield (French Version) Nintendo Switch', price: 9000 }] },
    amazon: { found: true, title: 'Pokemon Shield - Nintendo Switch', offers: [{ price: 6000 }, { price: 10000 }] } });
  const result = invoke('floorResult', example);
  assert.equal(result.b.basis, 6000); assert.equal(result.premium.pct, 10); assert.equal(result.r.price, 6500);
  example.amazon.title = 'Pokemon Shield (French Version) - Nintendo Switch';
  const excluded = invoke('floorResult', example);
  assert.equal(excluded.b.basis, 5000); assert.equal(excluded.r.price, 5500);
});

test('mismatched rhythm-game sales cannot distort the disc-only safety cap', () => {
  const product = { ...item, 'product-name': 'Guitar Hero Live', 'console-name': 'Wii U' };
  const example = cur(product, { sales: { loose: [700, 800, 900].map((price) => ({ price, title: 'Guitar Hero Live Wii U disc only' }))
    .concat([10, 20, 30, 40, 50].map((price) => ({ price, title: 'Guitar Hero Live Wii U French Version disc only' }))), cib: [] } });
  assert.equal(invoke('rhythmDiscSaleCap', example), 2400);
});

test('sold evidence leads on modern, retro and hardware even when PriceCharting is higher', () => {
  for (const product of [{ ...item }, { ...item, 'console-name': 'Playstation 2' }, { ...item, 'product-name': 'DualShock 4 Controller', genre: 'Accessories' }]) {
    const r = invoke('floorResult', cur({ ...product, 'retail-cib-sell': 9900, 'cib-price': 8900 }));
    assert.equal(r.b.from, 'sale'); assert.equal(r.r.price, 2000);
  }
});
test('games with sold evidence and a $500+ reference use sales instead of regular or Renewed Amazon', () => {
  for (const name of ['Rule of Rose', 'Haunting Ground']) {
    const product = { ...item, 'product-name': name, 'console-name': 'Playstation 2' };
    for (const price of [49999, 50000, 130000]) {
      for (const renewedFallback of [false, true]) {
        const result = invoke('floorResult', cur(product, { sales: { cib: [{ title: `${name} complete`, price }] },
          amazon: { found: true, offers: [{ price: 170000 }], renewedFallback } }));
        assert.equal(result.b.expensiveGameBasis, true);
        assert.equal(result.b.basis, price);
        assert.equal(result.r.price, price === 49999 ? 50000 : price);
        assert.equal(result.b.referenceMin, price);
        assert.equal(result.b.renewedReference, false);
      }
    }
  }
});

test('Mega Man 7 uses $450 sold when Amazon is $700 and switches at the raw $500 Amazon boundary', () => {
  const product = { ...item, 'product-name': 'Mega Man 7', 'console-name': 'Super Nintendo' };
  for (const [amazonPrice, expected] of [[49999, 49999], [50000, 50000], [50200,50200], [50201,45000], [70000, 45000]]) {
    const result = invoke('floorResult', cur(product, { sales: { cib: [{ title: 'Mega Man 7 SNES complete', price: 45000 }] },
      amazon: { found: true, offers: [{ price: amazonPrice }, { price: 170000 }] } }));
    assert.equal(result.b.basis, expected);
    if (amazonPrice > 50200) assert.equal(result.r.price, 45000);
  }
});

test('high-value games retain GameStop floors, specific premiums, manual deductions and one final rounding', () => {
  const product = { ...item, 'gamestop-price': 60000 };
  const example = cur(product, { sales: { cib: [{ title: 'Example Game complete', price: 57500 }] },
    amazon: { found: true, offers: [{ price: 170000 }] } });
  assert.equal(invoke('floorResult', example).r.price, 60000);
  const old = json('settings.floorPremiums');
  try {
    context.highGamePremiums = [{ phrase: 'Example Game', pct: 10 }];
    run('settings.floorPremiums = highGamePremiums');
    assert.equal(invoke('floorResult', example).r.price, 65000);
    context.highGamePremiums = [{ phrase: 'Example Game', pct: -10 }];
    run('settings.floorPremiums = highGamePremiums');
    assert.equal(invoke('floorResult', example).r.price, 55000);
  } finally { context.restorePremiums = old; run('settings.floorPremiums = restorePremiums'); }
  const missing = invoke('floorResult', { ...example, manualMissing: true });
  assert.equal(missing.r.ded, 6000); assert.equal(missing.r.price, 55000);
  assert.equal(invoke('floorResult', { ...example, typed: 52500 }).r.price, 55000);
});

test('high-value game threshold needs a valid sale, ignores catalog averages and excludes hardware and figures', () => {
  const amazon = { found: true, offers: [{ price: 170000 }] };
  const product = { ...item, 'cib-price': 130000 };
  for (const sales of [{ cib: [] }, { cib: [{ title: 'Example Game Special Edition complete', price: 130000 }] }]) {
    const result = invoke('floorResult', cur(product, { sales, amazon }));
    assert.equal(!!result.b.expensiveGameBasis, false); assert.equal(result.b.basis, 170000);
  }
  for (const sales of [{ cib: [{ title: 'Example Game complete', price: 40000 }] },
    { cib: [130000, 40000, 39000, 38000].map((price) => ({ title: 'Example Game complete', price })) }]) {
    const lowAmazon = invoke('floorResult', cur(product, { sales, amazon: { found: true, offers: [{ price: 49999 }] } }));
    assert.equal(lowAmazon.b.expensiveGameBasis, false); assert.equal(lowAmazon.b.basis, 49999);
    const highAmazon = invoke('floorResult', cur(product, { sales, amazon }));
    assert.equal(highAmazon.b.expensiveGameBasis, true); assert.equal(highAmazon.b.basis, 40000);
  }
  for (const p of [{ ...item, 'product-name': 'Playstation 5 Console', 'console-name': 'Playstation 5', genre: 'Systems' },
    { ...item, 'product-name': 'Bash - Legendary', 'console-name': 'Skylanders' }]) {
    const result = invoke('floorResult', cur(p, { sales: { cib: [{ title: `${p['product-name']} complete`, price: 60000 }] }, amazon }));
    assert.equal(!!result.b.expensiveGameBasis, false); assert.equal(result.b.basis, 170000);
  }
});

test('a single high outlier cannot drive the price and odd editions do not support it', () => {
  const sales = { cib: Array.from({ length: 30 }, (_, i) => ({ title: 'Example Game complete', price: i === 0 ? 16000 : 1999, date: '2026-10-01' })) };
  sales.cib.push({ title: 'Example Game Steelbook', price: 20000, date: '2026-10-01' });
  const r = invoke('floorResult', cur(item, { sales }));
  assert.equal(r.b.basis, 1999); assert.equal(r.r.price, 2000);
  assert.ok(r.b.checks.some((s) => s.includes('Excluded from automatic pricing possible high sale outlier $160.00')));
});

const highSaleCur = (prices, product = item, extra = {}) => cur(product, {
  sales: { cib: prices.map((price) => ({ price, title: `${product['product-name']} complete`, date: '2026-10-17' })) }, ...extra,
});

test('3x PriceCharting excludes every sale at the boundary using only the selected condition market', () => {
  const product={...item,'product-name':'Final Fantasy IX','loose-price':1000,'cib-price':3000,'new-price':10000,'retail-cib-sell':99999};
  for(const [condition,market,title] of [['loose',1000,'Final Fantasy IX disc only'],['cib',3000,'Final Fantasy IX CIB'],['new',10000,'Final Fantasy IX Brand New Sealed']]) {
    const example=cur(product,{condition,sales:{[condition]:[market*4,market*3+201,market*3+200].map(price=>({title,price}))}});
    const before=JSON.stringify(example), rows=invoke('floorSales',example);
    assert.equal(rows.filter(s=>s.outlier).length,2,condition);
    assert.equal(rows[0].outlier.pcMarket,market);
    assert.equal(rows[1].outlier.pcLimit,market*3+200);
    assert.equal(invoke('floorSaleGroup',rows[0]),'outlier');
    assert.equal(invoke('floorResult',example).b.basis,market*3+200);
    assert.ok(invoke('floorResult',example).b.checks.some(s=>s.includes('3× PriceCharting')));
    assert.equal(JSON.stringify(example),before);
  }
});

test('Pristine Tested warranty language keeps real PS2 candidates subject to original verification', () => {
  const product={...item,'console-name':'Playstation 2','product-name':'Ratchet Deadlocked','cib-price':1649};
  const card={date:invoke('floorSaleAgeWindow').today,conditionText:'New (Other)',state:'sold'};
  const sales=[
    {...card,id:'356524439975',title:'Ratchet Deadlocked - Sony Playstation 2 PS2 Pristine Tested 1Y Guarantee',price:5999,shipping:0},
    {...card,id:'157786502232',title:'Ratchet Deadlocked PS2 Sony PlayStation 2 Complete CIB Black Label',price:4000,shipping:1020}
  ].map(s=>({...s,url:'https://www.ebay.com/itm/'+s.id}));
  const results={'157786502232':{state:'sold',price:4000}};
  const x=cur(product,{sales:{cib:[]},directEbay:{result:{state:'ready',sales}},ebayChecks:{results}});
  assert.equal(invoke('floorEbayCandidates',x,1)[0]?.key,sales[0].id);
  assert.equal(invoke('floorBasis',x).basis,5020);
  results[sales[0].id]={state:'multi-sold',price:5999,unitsSold:4};
  assert.equal(invoke('floorBasis',x).basis,5020);
  results[sales[0].id].unitsSold=5;
  const mixed=invoke('floorBasis',x);
  assert.equal(mixed.basis,5999);
  assert.equal(mixed.ebayReview,true);
  assert.equal(invoke('floorResult',x).r.price,6000);
  assert.match(mixed.checks.join(' '),/listing with 5 sold/);
  for (const row of sales) {
    row.shippingConflict=true;
    assert.ok(invoke('floorSales',x)[0].outlier,'Conflicting delivered prices cannot corroborate a high sale');
    delete row.shippingConflict;
  }
  assert.equal(invoke('floorBasis',x).basis,5999);
  results[sales[0].id].unitsSold=25;
  delete results[sales[1].id];
  assert.equal(invoke('floorEbayCandidates',x,1)[0].key,sales[1].id);
  results[sales[1].id]={state:'multi-sold',price:4000,unitsSold:12};
  assert.ok(invoke('floorSales',x)[0].outlier);
  results[sales[1].id]={state:'sold',price:4000};
  sales[1].shipping=799;
  assert.ok(invoke('floorSales',x)[0].outlier);
  sales[1].shipping=800;
  assert.equal(invoke('floorBasis',x).basis,5999);
  sales[1].shipping=1020;
  results[sales[0].id]={state:'sold',price:5999};
  assert.equal(invoke('floorBasis',x).basis,5999);
  assert.equal(invoke('floorBasis',x).ebayReview,true);
  sales[1].shipping=null;
  assert.ok(invoke('floorSales',x)[0].outlier);
  for(const name of ['Ratchet Deadlocked','Tekken 4','Jak and Daxter']){
    const p={...product,'product-name':name};
    const check=title=>invoke('floorSaleListingMismatch',{title,directEbay:true},p);
    const title=sales[0].title.replace('Ratchet Deadlocked',name);
    assert.equal(check(title),null);
    assert.ok(check(title+' Greatest Hits'));
    assert.ok(check(title.replace('Pristine Tested','Pristine Edition')));
  }
});

test('Tekken 4 verified original can use a lower multi-sold listing but never count its units as sales', () => {
  const product={...item,'console-name':'Playstation 2','product-name':'Tekken 4','cib-price':1498};
  const sales=[
    ['128058739352','TEKKEN 4 - BLACK LABEL - PS2 - COMPLETE CIB - TESTED - PRISTINE CONDITION',5499],
    ['357369773923','Tekken 4 - Sony Playstation 2 PS2 Pristine Tested 1Y Guarantee',4499]
  ].map(([id,title,price])=>({id,title,price,date:invoke('floorSaleAgeWindow').today,shipping:0,
    conditionText:'New (Other)',state:'sold',url:'https://www.ebay.com/itm/'+id}));
  const results={'128058739352':{state:'sold',price:5499},'357369773923':{state:'multi-sold',price:4499,unitsSold:12}};
  const x=cur(product,{sales:{cib:[]},directEbay:{result:{state:'ready',sales}},ebayChecks:{results}});
  const b=invoke('floorBasis',x);
  assert.equal(b.basis,5499);
  assert.equal(b.sale.pcMultiUnits,12);
  assert.equal(b.ebayReview,true);
  assert.equal(invoke('floorResult',x).r.price,5500);
  sales[1].state='offer';
  assert.ok(invoke('floorSales',x)[0].outlier);
});

test('PS1 and PS2 sold titles preserve disc, publisher, genre and print details', () => {
  const check=(name,title,system)=>invoke('floorSaleListingMismatch',{title,directEbay:true},
    {'product-name':name,'console-name':system});
  for (const [name,title] of [
    ['Metal Gear Solid','Metal Gear Solid Tactical Espionage Action (Sony PlayStation 1, 1998) Tested'],
    ['Resident Evil 2','Resident Evil 2 Sony PlayStation 1 PS1 - CIB + Reg Card! PRISTINE + Mint Discs!'],
    ['Blood Omen Legacy of Kain','Sony PlayStation 1 PS1 Disc Only Tested Blood Omen: Legacy of Kain BL'],
    ['Spyro the Dragon','Spyro the Dragon PS1 PlayStation 1 Complete CIB Mint Disc + Warranty Included']
  ]) assert.equal(check(name,title,'Playstation'),null,title);
  for (const [name,title] of [
    ['Ratchet & Clank Going Commando','Ratchet and Clank Going Commando PS2 PlayStation 2 Immaculate Disc Only Tested'],
    ['Grand Theft Auto San Andreas','Grand Theft Auto San Andreas GTA PS2 PlayStation 2 Disc Only Tested Working'],
    ['Final Fantasy X','Final Fantasy X (PlayStation 2 PS2 RPG JRPG) Disc Only'],
    ['Final Fantasy X','Final Fantasy X Sqe - Sony PlayStation 2/CIB']
  ]) assert.equal(check(name,title,'Playstation 2'),null,title);
  assert.ok(check('Final Fantasy X','Final Fantasy X-2 Sqe - Sony PlayStation 2/CIB','Playstation 2'));
  assert.ok(check('Metal Gear Solid','Metal Gear Solid Tactical Espionage Action + Metal Gear Solid 2 PS1','Playstation'));
  assert.ok(check('Spyro the Dragon','Spyro the Dragon PS1 CIB + Memory Card + Warranty Included','Playstation'));
  assert.ok(check('Blood Omen Legacy of Kain [Greatest Hits]','Blood Omen Legacy of Kain PS1 Disc Only BL','Playstation'));
});

test('Game art prints stay out of pricing while included posters and disc grades remain eligible', () => {
  for (const [name,system,platform] of [
    ['Castlevania Symphony of the Night','Playstation','Playstation 1 PS1'],
    ['Tekken 4','Playstation 2','PS2'],
    ['Halo 3','Xbox 360','Xbox 360']
  ]) {
    const p={...item,'product-name':name,'console-name':system};
    const check=(suffix,reviewed=false)=>invoke('floorSaleListingMismatch',{directEbay:true},p,name+' '+platform+' '+suffix,reviewed);
    for (const suffix of ['Game Art Print Poster (B)','Wall Art Print 11x17','Game Poster 12x18']) {
      assert.match(check(suffix),/poster/i);
      assert.match(check(suffix,true),/poster/i);
    }
    for (const suffix of ['Complete CIB w/ Poster','CIB + Reg Card + Clean Disc','Complete + Scratch-Free Disc'])
      assert.equal(check(suffix),null,name+' '+suffix);
    for (const suffix of ['CIB + Bonus Disc','CIB + Clean Disc + Memory Card','CIB + Demo Disc + Clean Disc'])
      assert.ok(check(suffix),name+' '+suffix);
  }
});

test('Blood Omen CIB disc grading keeps shipping and requires original sale checks', () => {
  const p={...item,'product-name':'Blood Omen Legacy of Kain','console-name':'Playstation','cib-price':3000};
  const date=invoke('floorSaleAgeWindow').today;
  const sales=[
    ['Blood Omen Legacy of Kain PlayStation 1 PS1 - CIB+Reg Card! PRISTINE + Mint Disc',5999,613,'New (Other)'],
    ['Blood Omen Legacy of Kain PS1 PlayStation 1 Complete CIB Tested Immaculate Disc',5995,0,'Excellent - Refurbished']
  ].map(([title,price,shipping,conditionText],i)=>({id:String(123456789310+i),title,price,shipping,conditionText,date,
    state:'sold',url:'https://www.ebay.com/itm/'+(123456789310+i)}));
  const x=cur(p,{sales:{cib:[]},directEbay:{result:{state:'ready',sales}}});
  const rows=invoke('floorSales',x);
  assert.deepEqual(Array.from(rows,r=>[r.price,r.verification?.state]),[[6612,'search'],[5995,'search']]);
  assert.equal(invoke('floorEbayCandidates',x,1)[0]?.key,sales[0].id);
  const mismatch=extra=>invoke('floorSaleListingMismatch',{directEbay:true,title:'Blood Omen Legacy of Kain PS1 CIB + '+extra},p);
  for (const extra of ['Near Mint Disc','Pristine Disc','Immaculate Disc']) assert.equal(mismatch(extra),null);
  for (const extra of ['Bonus Disc','Demo Disc','Memory Card','Mint Disc + Soul Reaver','Soul Reaver + Mint Disc',"Collector's Edition"])
    assert.ok(mismatch(extra),extra);
});

test('Domestic region tags preserve PlayStation disc, warranty and print notes without excusing imports', () => {
  for(const [name,platform,title] of [
    ['Blood Omen Legacy of Kain','Playstation','Blood Omen Legacy of Kain PlayStation 1 PS1 - CIB+Reg Card! PRISTINE + Mint Disc'],
    ['Tekken 3','Playstation','NM/M💿 Tekken 3 Complete w/ Reg Card EX Refurb + 1yr Warranty PlayStation 1 PS1'],
    ['Ratchet: Deadlocked','Playstation 2','Sony PlayStation 2 PS2 CIB COMPLETE TESTED Ratchet: Deadlocked BL']
  ]) {
    const p={'product-name':name,'console-name':platform};
    const check=suffix=>invoke('floorSaleListingMismatch',{title:title+' '+suffix,directEbay:true},p);
    for(const suffix of ['USA','US Seller','NTSC-U/C']) assert.equal(check(suffix),null,title+' '+suffix);
    for(const suffix of ['PAL','NTSC-J Japan US Seller','+ Bonus Disc USA','+ Tekken 4 USA']) assert.ok(check(suffix),title+' '+suffix);
  }
});
test('Kingdom Hearts separates advertised prices, hidden offers and supported totals', () => {
  const p={...item,'product-name':'Kingdom Hearts','console-name':'Playstation 2','cib-price':1582};
  const date=invoke('floorSaleAgeWindow').today;
  const sales=[
    ['Kingdom Hearts Black Label Sony PlayStation 2 PS2 2002 Complete w/ Reg Card CIB',1080,'sold','New (Other)'],
    ['Kingdom Hearts (Sony PlayStation 2, 2002) PS2 Black Label SquareSoft CIB',623,'offer','Pre-Owned']
  ].map(([title,shipping,state,conditionText],i)=>({id:String(123456789200+i),price:6999,title,shipping,date,state,conditionText,
    url:'https://www.ebay.com/itm/'+(123456789200+i)}));
  const results=Object.fromEntries(sales.map(s=>[s.id,{state:'sold',price:s.price}]));
  const x=cur(p,{sales:{cib:[]},directEbay:{result:{state:'ready',sales}},ebayChecks:{results}});
  const rows=invoke('floorSales',x);
  assert.equal(rows[0].price,8079);
  assert.equal(rows[0].outlier.pcLimit,4946);
  assert.equal(rows[1].verification.state,'offer');
  assert.ok(rows[1].odd);
  const html=invoke('floorSaleTable',rows,{});
  assert.ok(html.includes('$64.64–$100.98 delivered'));
  assert.ok(html.includes('Paid price hidden'));
  for (const name of ['Kingdom Hearts','Final Fantasy X']) {
    const game={...p,'product-name':name};
    const title=name+' - PlayStation 2, PS2, CIB, w/ Manual, PRO RESURFACED';
    assert.equal(invoke('floorListingMismatch',title,game),null);
    assert.equal(invoke('floorOdd',{title},'new',null,game),true);
    assert.equal(invoke('floorListingMismatch','Square '+name+' PS2 2002 Manual Included Action RPG Fantasy CIB',game),null);
    assert.ok(invoke('floorListingMismatch',name+' (Sony PlayStation 2, 2002) Greatest Hit s',game));
    assert.ok(invoke('floorListingMismatch',name+' II PS2 CIB PRO RESURFACED',game));
  }
});

test('Kingdom Hearts repeated high listings cannot corroborate each other across dates or IDs', () => {
  const product={...item,'product-name':'Kingdom Hearts','console-name':'Playstation 2','cib-price':1582};
  const title='Kingdom Hearts (SONY PlayStation 2, 2002) PS2 COMPLETE PRISTINE CONDITION MINT';
  const today=Date.parse(invoke('floorSaleAgeWindow').today);
  const sales=[15995,15995,15995,4498].map((price,i)=>{
    const id=String(123456789100+i);
    return {id,price,shipping:0,url:'https://www.ebay.com/itm/'+id,state:'sold',
      date:new Date(today-i*86400000*11).toISOString().slice(0,10),
      title:i===3?'Kingdom Hearts / PlayStation 2 PS2 / CIB W Reg Card / Clean / Tested / Read':title,
      conditionText:i===3?'Excellent - Refurbished':'New (Other)',sellerCountry:'United States'};
  });
  const results={};
  const x=cur(product,{manualMissing:true,sales:{cib:[]},directEbay:{result:{state:'ready',sales}},ebayChecks:{results}});
  const rows=()=>invoke('floorSales',x);
  assert.equal(invoke('floorHighCandidate',x),null,'repeated cards alone do not trigger extra reads');
  for(const s of sales) results[s.id]={state:'sold',price:s.price,sellerCountry:'Indianapolis, Indiana, United States',locationSource:'ebay-located-in'};
  assert.equal(rows().filter(s=>s.outlier?.pcLimit===4946 && s.repeatedHigh && !s.odd).length,3);
  assert.equal(invoke('floorBasis',x).basis,4498);
  assert.ok(invoke('floorResult',x).r.price<5000);
  const screen={...x,product:{...product,'gamestop-price':999},amazon:{found:true,
    title:'Kingdom Hearts - PlayStation 2',platforms:['PlayStation 2'],offers:[{price:4990,sub:'very_good'}]}};
  const replay=invoke('floorResult',screen);
  assert.equal(replay.b.from,'amazon');
  assert.equal(replay.r.price,4500,'manual missing with the visible $49.90 offer');
  assert.match(invoke('floorBasis',x).checks.join(' '),/Repeated high listings count as one/);
  x.manualMissing=false;
  sales[1].title=title.toUpperCase().replace('2002','2002!');
  results[sales[2].id].state='multi-sold';
  results[sales[2].id].unitsSold=25;
  assert.equal(invoke('floorBasis',x).basis,4498);
  sales[2].title='Kingdom Hearts PS2 Complete Black Label';
  assert.equal(invoke('floorBasis',x).basis,4498,'same detailed location and price');
  results[sales[2].id].sellerCountry='United States';
  assert.equal(invoke('floorBasis',x).sale.pcMultiUnits,25,'different title and no shared city');
  sales[0].compSeller=sales[1].compSeller='store-a';
  sales[2].compSeller=' Store-A ';
  assert.equal(invoke('floorBasis',x).basis,4498,'mixed-case seller cannot corroborate their own listing');
  sales[2].compSeller='store-b';
  assert.equal(invoke('floorBasis',x).sale.pcMultiUnits,25);
  results[sales[2].id].state='sold';
  assert.equal(invoke('floorBasis',x).sale.pcSupport,2,'one independent peer cannot turn repeats into three sales');
  assert.ok(invoke('floorBasis',x).ebayReview);
});

test('Tekken 4 and Ratchet Deadlocked need distinct verified high sales in one 25% band', () => {
  const date=invoke('floorSaleAgeWindow').today;
  function sample(name, prices) {
    const product={...item,'console-name':'Playstation 2','product-name':name,'cib-price':1498};
    const results={};
    const cib=prices.map((price,i)=>{
      const id=String(123456789000+i);
      results[id]={state:'sold',price};
      return {title:name+' PS2 complete',date,price,url:'https://www.ebay.com/itm/'+id};
    });
    return cur(product,{sales:{cib},ebayChecks:{results}});
  }
  const tek=sample('Tekken 4',[5499,5247,4499]);
  const basis=x=>invoke('floorBasis',x);
  assert.equal(basis(tek).basis,5499);
  assert.equal(basis(tek).sale.pcSupport,3);
  assert.ok(!basis(tek).ebayReview);
  delete tek.ebayChecks.results['123456789002'];
  assert.equal(basis(tek).sale.pcSupport,2);
  assert.equal(basis(tek).ebayReview,true);
  assert.match(basis(tek).checks.join(' '),/corroborated by eBay/);
  tek.ebayChecks.results={};
  assert.equal(invoke('floorEbayCandidates',tek,1)[0].key,'123456789000');
  tek.ebayChecks.results['123456789000']={state:'sold',price:5499};
  assert.equal(invoke('floorEbayCandidates',tek,1)[0].key,'123456789001');
  assert.equal(basis(tek).basis,4499);
  for(const proof of [{state:'offer'},{state:'multi-sold',price:5247},{state:'sold',price:5246},
    {state:'sold',price:5247,textSupport:'sale'},{state:'unknown'}]){
    tek.ebayChecks.results['123456789001']=proof;
    assert.ok(invoke('floorSales',tek)[0].outlier);
  }
  const ratchet=prices=>sample('Ratchet Deadlocked',prices);
  assert.equal(basis(ratchet([5999,4800])).basis,5999);
  assert.equal(basis(ratchet([5999,4800,3900])).sale.pcSupport,2);
  assert.ok(invoke('floorSales',ratchet([5999,4799]))[0].outlier);
  const duplicate=ratchet([5999,5999]);
  duplicate.sales.cib[1].url=duplicate.sales.cib[0].url;
  assert.ok(invoke('floorSales',duplicate)[0].outlier);
  const wrong=ratchet([5999,5100]);
  wrong.sales.cib[1].title+=' Greatest Hits';
  assert.ok(invoke('floorSales',wrong)[0].outlier);
  assert.equal(basis(sample('Final Fantasy X',[5700,5200,1800,1600,1500])).basis,5700);
});

test('PriceCharting guard works with one sale, preserves fallbacks, premiums and staff overrides', () => {
  const product={...item,'product-name':'Final Fantasy IX','cib-price':3000,'gamestop-price':2000};
  const example=highSaleCur([12000,10000,9201,6000,5500,5000],product);
  assert.equal(invoke('floorResult',example).b.basis,6000);
  const old=json('settings.floorPremiums');
  try {
    run('settings.floorPremiums=[{phrase:"Final Fantasy IX",pct:100}]');
    assert.equal(invoke('floorResult',example).r.price,24000,'Specific premium uses the highest valid sale without general outlier exclusions');
    run('settings.floorPremiums=[]');
    assert.equal(invoke('floorResult',{...example,pick:0}).b.basis,12000);
    assert.equal(invoke('floorResult',{...example,typed:13000}).b.from,'typed');
  } finally {run(`settings.floorPremiums=${JSON.stringify(old)}`);}
  const sparse=highSaleCur([9201],{...product,'gamestop-price':0});
  assert.equal(invoke('floorResult',sparse).b.from,'pricecharting');
  assert.equal(invoke('floorResult',sparse).r.price,3000);
  assert.equal(invoke('floorResult',{...sparse,amazon:{found:true,title:'Final Fantasy IX',offers:[{price:4000,sub:'very_good'}]}}).b.from,'amazon');
  for(const market of [undefined,null,0,-1,'unavailable']) {
    const noMarket=highSaleCur([9000],{...product,'cib-price':market});
    assert.equal(invoke('floorResult',noMarket).b.basis,9000,'Missing/invalid market must not create a zero threshold');
  }
});

test('specific pricing rules bypass price-only outliers including zero-percent Pokemon rules', () => {
  const original=json('settings.floorPremiums');
  try {
    for (const [name,system] of [['Pokemon Yellow','GameBoy'],['Pokemon Diamond','Nintendo DS'],["Conker's Bad Fur Day",'Nintendo 64']]) {
      const product={...item,'product-name':name,'console-name':system,'cib-price':1000};
      assert.ok(invoke('floorPricingRule',name,system),'Configured rule exists');
      for(const prices of [[9000,2000,1900,1800],[9000,8500,2000,1900,1800,1700]]) {
        const example=highSaleCur(prices,product);
        assert.equal(invoke('floorSales',example).some(s=>s.outlier),false,'3x and single/group outliers bypassed');
        assert.equal(invoke('floorResult',example).b.basis,9000);
        assert.ok(invoke('floorResult',example).b.checks.some(s=>s.includes('Specific pricing rule')));
      }
    }
    assert.equal(invoke('floorPremium','Pokemon Diamond','Nintendo DS'),null,'0% still means no percentage increase');
    for(const pct of [25,-10,0]) {
      run(`settings.floorPremiums=[{phrase:'Example Game',system:'Playstation 4',pct:${pct}}]`);
      const example=highSaleCur([9000,8500,2000,1900,1800,1700],{...item,'cib-price':1000});
      assert.equal(invoke('floorResult',example).b.basis,9000);
      assert.equal(invoke('floorResult',example).r.premiumBasis,9000*(1+pct/100));
      assert.ok(invoke('floorSales',{...example,product:{...example.product,'console-name':'Playstation 3'}})[0].outlier,'Wrong-system rule cannot exempt another game');
      for(const [change,check] of [[{title:'Example Game PS4, Fallout4'},null],[{title:'Example Game PS4 French'},null],
        [{title:'Example Game PS4 Brand New Sealed'},null],[{sellerCountry:'Italy',locationSource:'ebay-located-in'},null],
        [{},{state:'offer'}],[{},{state:'ended'}]]) {
        const sale={...example.sales.cib[0],...change,url:'https://www.ebay.com/itm/123456789012'};
        const invalid={...example,sales:{cib:[sale,...example.sales.cib.slice(2)]},ebayChecks:{results:{'123456789012':check}}};
        assert.equal(invoke('floorSales',invalid)[0].odd,true,'Specific rule cannot admit invalid evidence: '+JSON.stringify([change,check]));
      }
    }
    run('settings.floorPremiums=[]');
    assert.ok(invoke('floorSales',highSaleCur([9000,2000,1900,1800],{...item,'cib-price':1000}))[0].outlier,'Unconfigured games retain general filters');
  } finally {run(`settings.floorPremiums=${JSON.stringify(original)}`);}
});

test('market guard uses each edition reference and leaves special figure policies intact', () => {
  const standard={...item,id:'100','cib-price':1000};
  const variant={...standard,id:'101','product-name':'Example Game [Deluxe Edition]','cib-price':4000};
  const example=highSaleCur([11000],variant,{standardGame:{product:standard,sales:{cib:[{title:'Example Game CIB',price:10000},{title:'Example Game CIB',price:2500}]}}});
  const result=invoke('floorResult',example);
  assert.equal(result.b.basis,11000,'Use selected edition market, not the cheaper standard game');
  assert.equal(result.b.standardReference.basis,2500,'Standard fallback independently rejects its own high sale');
  for(const system of ['Skylanders','Disney Infinity']) {
    const p={...item,'product-name':'Example Figure','console-name':system,'loose-price':1500};
    const toy=cur(p,{condition:'loose',toyGroup:'uncommon',sales:{loose:[{title:'Example Figure',price:5000}]}});
    assert.equal(invoke('floorResult',toy).b.basis,5000,'Specific toys-to-life policy keeps its own thresholds');
  }
});

test('median check excludes a small high cluster without changing premiums or manual review', () => {
  const product = { ...item, 'product-name': 'Final Fantasy VIII', 'console-name': 'Playstation', 'gamestop-price': 1999 };
  const example = highSaleCur([17500,14995,4499,4400,4299,3800,3599,3500], product,
    { amazon: { found: true, offers: [{price:2799}] } });
  const before = JSON.stringify(example);
  const rows = invoke('floorSales',example);
  assert.equal(rows.filter(s=>s.outlier).length,2);
  assert.equal(rows[0].outlier.median,4349.5);
  assert.equal(rows[1].outlier.groupCount,2);
  assert.equal(rows[0].outlier.nextPrice,4499);
  assert.equal(invoke('floorResult',example).r.price,4500);
  assert.ok(invoke('floorResult',example).b.checks.some(s=>s.includes('eligible-sales median')));
  assert.equal(invoke('floorResult',{...example,pick:0}).r.price,17500);
  const old = json('settings.floorPremiums');
  try {
    run('settings.floorPremiums = [{phrase:"Final Fantasy VIII",pct:50}]');
    const result = invoke('floorResult',example);
    assert.equal(result.b.basis,17500);
    assert.equal(result.premium.pct,50);
    assert.equal(result.r.price,26000);
  } finally { run(`settings.floorPremiums = ${JSON.stringify(old)}`); }
  assert.equal(JSON.stringify(example),before);
});

test('median groups require a minority, three lower comparables and a clear boundary without cascading', () => {
  for (const [prices, count] of [
    [[17500,14995,14000,4499,4400,4299,3800],3],
    [[9000,9000,1000,1000,1000],2],
    [[9000,9000,1000,1000],0],
    [[9000,9000,9000,1000,1000,1000],0],
    [[3000,3000,1000,1000,1000],0],
    [[3200,3200,1000,1000,1000],0],
    [[3201,3201,1000,1000,1000],2],
    [[2999,2999,1000,1000,1000],0],
    [[9000,8500,6000,5000,2000,2000,2000,2000,2000],0],
    [[8000,6000,4000,3000,2999,2900,2800,2700],0],
    [[3000,1600,1000,999,950],1],
  ]) assert.equal(invoke('floorSales',highSaleCur(prices)).filter(s=>s.outlier).length,count,prices.join(','));
  const example=highSaleCur([9000,9000,1000,1000,1000]);
  example.sales.cib[4].title='Example Game Steelbook';
  example.sales.loose=[1000,1000,1000].map(price=>({price,title:'Example Game'}));
  assert.equal(invoke('floorSales',example).filter(s=>s.outlier).length,0,'Wrong editions and other conditions cannot supply support');
});

test('median group detection preserves looser Skylanders and Infinity gaps', () => {
  for(const system of ['Skylanders','Disney Infinity','Playstation 4']) {
    const product={...item,'product-name':'Example Figure','console-name':system};
    const example=highSaleCur([6500,6000,2500,1000,1000,1000,1000],product);
    example.sales.cib.forEach((s,i)=>{s.url=`https://www.ebay.com/itm/${111111111111+i}`;});
    if(system!=='Playstation 4') { example.condition='loose'; example.sales.loose=example.sales.cib; }
    assert.equal(invoke('floorSales',example).filter(s=>s.outlier).length,system==='Playstation 4'?2:0,system);
    example.sales.cib[2].price=2000;
    assert.equal(invoke('floorSales',example).filter(s=>s.outlier).length,2,system);
  }
});

test('named game lists cannot price a single game across sold evidence and Amazon', () => {
  const product = { ...item, 'product-name': 'Sword Art Online: Lost Song' };
  const bundle = 'Sword Art Online: Lost Song, Hollow Realization, PlayStation 4 PS4';
  for (const separator of [', ', ' & ', ' and ', ' / ', ' + ']) {
    const title = `Sword Art Online: Lost Song${separator}Hollow Realization, PlayStation 4 PS4`;
    assert.equal(invoke('floorListingMismatch', title, product), 'Multiple-game title list — review');
    assert.equal(invoke('floorAmazonLowest', cur(product, { amazon: { found: true, title, offers: [{ price: 9999 }] } })), null);
  }
  assert.ok(invoke('floorListingMismatch', 'Doom, Doom Eternal, PS4', { ...item, 'product-name': 'Doom' }));
  for (const title of ['Sword Art Online: Lost Song, PlayStation 4 PS4, Tested Working',
    'Sword Art Online: Lost Song, Complete In Box, Very Good',
    'Sword Art Online: Lost Song PS4 + Case + Manual + Map Poster']) {
    assert.equal(invoke('floorListingMismatch', title, product), null, title);
  }
  assert.equal(invoke('floorListingMismatch', 'Example Game Deluxe Edition + Art Book + Soundtrack, PS4',
    { ...item, 'product-name': 'Example Game [Deluxe Edition]' }), null);
  assert.equal(invoke('floorListingMismatch', 'Legend of Zelda Link to the Past/Four Swords GBA',
    { ...item, 'product-name': 'Zelda Link to the Past', 'console-name': 'GameBoy Advance' }), null);
  assert.equal(invoke('floorListingMismatch', 'Example Adventure Collection, First Adventure, Second Journey, PS4',
    { ...item, 'product-name': 'Example Adventure Collection' }), null);
  const example = cur(product, { sales: { cib: [{ title: bundle, price: 1807 },
    { title: 'Sword Art Online Lost Song PS4 CIB', price: 1500 }] } });
  assert.equal(invoke('floorAutoSale', invoke('floorSales', example)).sale.price, 1500, 'PriceCharting bundle cannot set baseline');
});

test('numbered and compact game names in lists cannot hide behind ordinary pack-in wording', () => {
  const product={...item,'product-name':'Witcher 3: Wild Hunt','cib-price':1695};
  const screenshot='PS4: Witcher 3 Wild Hunt, w/Music+, Fallout4, Diablo 3, FarCry 4, Borderlands 3';
  const titles=[screenshot,'Witcher 3 Wild Hunt, Fallout4','Witcher 3 Wild Hunt, Diablo 3',
    'Witcher 3 Wild Hunt, FarCry IV','Witcher 3 Wild Hunt, Doom, Hades',
    'Witcher 3 Wild Hunt, w/Map, Fallout4, Manual','Witcher 3 Wild Hunt, Art Academy'];
  for(const title of titles) {
    assert.equal(invoke('floorListingMismatch',title,product),'Multiple-game title list — review',title);
    assert.equal(invoke('floorAmazonLowest',cur(product,{amazon:{found:true,title,offers:[{price:4800}]}})),null,title);
    assert.equal(invoke('floorGsFor',cur({...product,'gamestop-price':4800},{gamestopStock:{state:'in',title}})),null,title);
    const example=cur(product,{sales:{cib:[{title,price:4800,date:'2026-10-01'},
      {title:'Witcher 3 Wild Hunt PS4 CIB',price:3041,date:'2026-10-01'}]}});
    assert.equal(invoke('floorResult',example).r.price,3000,'PC title lists cannot drive price');
    example.sales.cib.shift();
    example.directEbay={result:{state:'ready',sales:[{id:'123456789012',title,price:4800,shipping:0,state:'sold',conditionText:'Pre-Owned',date:'2026-10-01',sellerCountry:'United States'}]}};
    assert.equal(invoke('floorResult',example).r.price,3000,'Verified direct sold bundles still excluded');
  }
  for(const title of ['Witcher 3 Wild Hunt PS4, CIB, Soundtrack, Maps, Stickers',
    'Witcher 3 Wild Hunt PS4, Disc 1, Disc 2, Manual',
    'Witcher 3 Wild Hunt PS4, w/Music+, Map, Slipcover',
    'Witcher 3 Wild Hunt PS4, PS5 Compatible, 2015'])
    assert.equal(invoke('floorListingMismatch',title,product),null,title);
  assert.equal(invoke('floorListingMismatch','Example Collection, Fallout4, Diablo 3, PS4',{...item,'product-name':'Example Collection'}),null);
  assert.equal(invoke('floorListingMismatch','Example Game Deluxe Edition, Art Book, Soundtrack CD, Stickers, PS4',{...item,'product-name':'Example Game [Deluxe Edition]'}),null);
});

test('Kingdom Hearts uses the general gap rule while bundles and failed sold checks stay excluded', () => {
  const product = { ...item, 'product-name': 'Kingdom Hearts', 'console-name': 'Playstation 2', 'gamestop-price': 999 };
  const example = highSaleCur([3495, 2600, 2495, 2399, 2000, 1900, 1800, 1700, 1600, 1500], product,
    { amazon: { found: true, title: 'Kingdom Hearts PS2 (Renewed)', renewedFallback: true, offers: [{ price: 1548 }] } });
  example.sales.cib[0] = { price: 3495, title: 'Black Label Kingdom Hearts PlayStation 2 PS2 Complete CIB w/ Reg Card', url: 'https://www.ebay.com/itm/111111111111' };
  example.sales.cib.push({ price: 9999, title: 'Kingdom Hearts 1 & 2 PS2 CIB' });
  const result = invoke('floorResult', example);
  assert.equal(result.b.basis, 3495); assert.equal(result.r.price, 3500);
  assert.equal(invoke('floorSales', example).find(s => s.price === 3495).outlier, undefined);
  assert.ok(!result.b.checks.some(s => s.includes('Kingdom Hearts PS2')));
  assert.equal(invoke('floorEbayCandidates', example, 1)[0].sale.price, 3495, 'Highest sale still gets verified');
  example.sales.cib[0].price = 10000;
  assert.equal(invoke('floorResult', example).b.basis, 2600, 'Kingdom Hearts has no exception for an extreme spike');
  example.sales.cib[0].price = 3495;
  for (const state of ['ended', 'offer', 'mismatch', 'price']) {
    example.ebayChecks = { results: { '111111111111': { state } } };
    assert.equal(invoke('floorResult', example).b.basis, 2600, state);
  }
  example.ebayChecks = { results: { '111111111111': { state: 'unknown', skipped: true, price: 3495 } } };
  assert.equal(invoke('floorResult', example).b.basis, 2600);
  assert.equal(invoke('floorResult', example).b.ebayReview, true);
});

test('Killzone uses the supported baseline without a special discount while other premiums stay active', () => {
  const amazon = { found: true, lowest: 1000, offers: [{ price: 1000 }] };
  const killzone = invoke('floorResult', highSaleCur([1800, 1000, 999, 950], { ...item, 'product-name': 'Killzone: Shadow Fall' }, { amazon }));
  assert.equal(killzone.b.basis, 1000); assert.equal(killzone.premium, null); assert.equal(killzone.r.price, 1000);
  const pokemon = invoke('floorResult', highSaleCur([10000, 5000, 4999, 4500], { ...item, 'product-name': 'Pokemon Shield', 'console-name': 'Nintendo Switch' }));
  assert.equal(pokemon.b.basis, 10000); assert.equal(pokemon.premium.pct, 10); assert.equal(pokemon.r.price, 11000);
});

test('outlier thresholds require both a large relative gap and a $5 gap with three lower comparables', () => {
  for (const [prices, expected] of [
    [[1500, 1000, 999, 950], 1500], [[1700, 1000, 999, 950], 1700], [[1701, 1000, 999, 950], 1000], [[1499, 1000, 999, 950], 1499],
    [[1200, 800, 799, 750], 1200], [[1600, 1000, 999], 1600],
    [[1600, 1600, 1000, 999], 1600], [[1600, 1400, 1200, 1000], 1600],
    [[3000, 1600, 1000, 999, 950], 1600],
  ]) assert.equal(invoke('floorResult', highSaleCur(prices)).b.basis, expected);
  const example = highSaleCur([1800, 1000, 999, 950]);
  example.sales.cib[2].title = 'Example Game Steelbook';
  example.sales.cib[3].title = 'Example Game sealed';
  assert.equal(invoke('floorResult', example).b.basis, 1800);
});

test('Killzone distribution keeps $16 supported by $13 without a broad cluster exclusion', () => {
  // Public PriceCharting CIB table, fetched Oct 17, 2026; the $1.50 Greatest Hits edition is omitted.
  const prices = [300, 750, 598, 1237, 601, 899, 999, 554, 799, 750, 900, 240, 1299, 1179,
    700, 399, 528, 1600, 499, 883, 444, 799, 695, 729, 500, 574, 995, 971, 1300];
  const product = { ...item, 'product-name': 'Killzone Shadow Fall', 'gamestop-price': 999 };
  const example = highSaleCur(prices, product, { amazon: { found: true, lowest: 1000, offers: [{ price: 1000 }] } });
  const result = invoke('floorResult', example);
  assert.equal(result.b.basis, 1600); assert.equal(result.r.price, 1500);
  assert.ok(!invoke('floorSales', example).some(s => s.outlier));
  assert.equal(invoke('floorResult', { ...example, pick: prices.indexOf(1600) }).r.price, 1500);
  // A second nearby high sale supports the high price rather than being discarded recursively.
  example.sales.cib.push({ price: 1550, title: 'Killzone Shadow Fall complete' });
  assert.equal(invoke('floorResult', example).b.basis, 1600);
  assert.equal(invoke('floorResult', example).r.price, 1500);
});

test('a cheaper sales cluster cannot exclude a supported high sale for any title', () => {
  for (const [prices, expected] of [
    [[1600, 1300, 1000, 1000, 999, 950, 900], 1600],
    [[1600, 1300, 1000, 1000, 999, 950, 900, 800], 1600],
    [[1600, 1400, 1000, 1000, 999, 950, 900, 800], 1600],
    [[1400, 1150, 1000, 1000, 999, 950, 900, 800], 1400],
    [[1200, 950, 800, 800, 799, 750, 700, 600], 1200],
    [[3495, 2600, 2495, 2399, 2000, 1900, 1800, 1700, 1600, 1500], 3495],
    [[8000, 6000, 4000, 3000, 2999, 2900, 2800, 2700], 8000],
    [[20000, 6000, 4000, 3000, 2999, 2900, 2800, 2700], 6000],
  ]) assert.equal(invoke('floorResult', highSaleCur(prices)).b.basis, expected);
});

test('outliers are condition-specific, keep original indices, and do not mutate cached sales', () => {
  const example = highSaleCur([1000, 999, 1800, 950]);
  example.sales.loose = [{ price: 10000, title: 'Example Game disc only' }];
  const before = JSON.stringify(example);
  context.cachedExample = example;
  const sales = json('floorSales(cachedExample)');
  assert.equal(sales[0].i, 2); assert.ok(sales[0].outlier);
  assert.equal(invoke('floorResult', example).b.basis, 1000);
  assert.equal(run('JSON.stringify(cachedExample)'), before);
});

test('Amazon and GameStop remain baseline candidates after excluding an eBay outlier', () => {
  const amazon = { found: true, lowest: 1200, offers: [{ price: 1200 }] };
  assert.equal(invoke('floorResult', highSaleCur([1800, 1000, 999, 950], item, { amazon })).b.basis, 1200);
  assert.equal(invoke('floorResult', highSaleCur([1800, 1000, 999, 950], { ...item, 'gamestop-price': 1300 }, { amazon })).b.basis, 1300);
});

test('reviewed outliers can be selected explicitly and returning to automatic excludes them again', () => {
  const example = highSaleCur([1800, 1000, 999, 950], item, { pick: 0 });
  const selected = invoke('floorResult', example);
  assert.equal(selected.b.basis, 1800);
  assert.ok(selected.b.checks.some((s) => s.includes('Manually included possible high sale outlier')));
  run(`floorCur = ${JSON.stringify(example)}; renderFloorPricer();`);
  assert.ok(element('#floorPricer').innerHTML.includes('Possible high outlier'));
  assert.ok(element('#floorPricer').innerHTML.includes('Use automatic price'));
  context.autoEvent = { target: { closest: (selector) => selector === '[data-floor-act]' ? { dataset: { floorAct: 'auto' } } : null } };
  run('onFloorPricerClick(autoEvent);');
  assert.equal(run('floorCur.pick'), null); assert.equal(json('floorResult(floorCur)').b.basis, 1000);
  assert.ok(element('#floorPricer').innerHTML.includes('Excluded from automatic pricing'));
  run('floorCur = null;');
});

test('review warnings survive list metadata, unchanged rechecks and accepting a new price', () => {
  const result = invoke('floorResult', highSaleCur([1800, 1000, 999, 950]));
  const info = invoke('floorBasisInfo', result.b);
  assert.ok(info.reviewNotes.some((s) => s.includes('high sale outlier')));
  for (const price of [1000, 2000]) {
    assert.ok(invoke('recheckHtml', { price, recheck: { price: 1000, ...info } }).includes('high sale outlier'));
  }
  context.reviewItem = { price: 2000, recheck: { price: 1000, ...info } };
  run('useRecheck(reviewItem);');
  assert.ok(json('reviewItem').reviewNotes.some((s) => s.includes('high sale outlier')));
  assert.ok(invoke('floorReviewHtml', { reviewNotes: ['<script>unsafe</script>'] }).includes('&lt;script&gt;'));
});

test('Halo MCC uses the highest supported sale then low-price rounding across systems', () => {
  // PriceCharting product 35300 CIB prices fetched Oct 17, 2026. Previously p90 selected $36.99 -> $40.
  const prices = [5200, 4999, 4499, 3699, 3499, 3385, 3299, 3199, 3099, 3000, 2999, 2999, 2999,
    2997, 2997, 2995, 2995, 2989, 2956, 2900, 2800, 2799, 2775, 2700, 2599, 2500, 2299, 2000, 2000, 2000];
  for (const system of ['Xbox One', 'Playstation 2', 'Unlisted System']) {
    const product = { ...item, 'product-name': 'Halo: The Master Chief Collection', 'console-name': system, 'gamestop-price': 3499 };
    const sales = { cib: prices.map((price) => ({ price, title: 'Halo The Master Chief Collection ' + (system === 'Xbox One' ? 'Xbox One ' : '') + 'CIB' })) };
    const r = invoke('floorResult', cur(product, { sales }));
    assert.equal(r.b.from, 'sale'); assert.equal(r.b.basis, 5200); assert.equal(r.r.price, 5000);
    // Clicking a lower sale cannot undercut the highest valid sale; typed prices are explicit overrides.
    assert.equal(invoke('floorResult', cur(product, { sales, pick: 1 })).r.price, 5000);
  }
});

test('highest-sale selection filters odd listings before ranking and handles sparse sales', () => {
  const sales = { cib: [
    { price: 20000, title: 'Example Game Steelbook' },
    { price: 16000, title: 'Example Game bundle' },
    { price: 12000, title: 'Example Game sealed' },
    { price: 5200, title: 'Example Game complete' },
    { price: 4999, title: 'Example Game complete' },
    { price: 3699, title: 'Example Game complete' },
  ] };
  assert.equal(invoke('floorResult', cur(item, { sales })).b.basis, 5200);
  const one = invoke('floorResult', cur(item, { sales: { cib: [sales.cib[3]] } }));
  assert.equal(one.r.price, 5000); assert.ok(one.b.checks.some((s) => s.includes('Only 1')));
  assert.equal(invoke('floorAutoSale', [{ price: 5200 }, { price: 4999 }]).sale.price, 5200);
  assert.equal(invoke('floorAutoSale', []).sale, null);
});
test('fallback waits for sold evidence and Amazon before using PriceCharting', () => {
  assert.equal(invoke('floorResult', cur(item, { sales: null })).b.waiting, true);
  run('amazonSet = true;');
  assert.equal(invoke('floorResult', cur(item, { sales: { cib: [] }, amazon: { loading: true } })).r, null);
  run('amazonSet = false;');
  const r = invoke('floorResult', cur({ ...item, 'cib-price': 1500 }, { sales: { cib: [] } }));
  assert.equal(r.b.from, 'pricecharting'); assert.equal(r.r.price, 1500);
  assert.ok(r.b.checks.some((s) => s.includes('fallback')));
});
test('GameStop and Amazon precede PriceCharting when no sold evidence exists', () => {
  const amazon = { found: true, lowest: 3000, offers: [{ price: 3000 }] };
  const r = invoke('floorResult', cur({ ...item, 'cib-price': 9900 }, { sales: { cib: [] }, amazon }));
  assert.equal(r.b.from, 'amazon'); assert.equal(r.r.price, 3000);
  const gs = invoke('floorResult', cur({ ...item, 'gamestop-price': 2499, 'cib-price': 9900 }, { sales: { cib: [] }, amazon }));
  assert.equal(gs.b.from, 'amazon'); assert.equal(gs.r.price, 3000);
});
test('missing references require a typed price and failed sales are visibly flagged', () => {
  const empty = { ...item, 'cib-price': 0, 'retail-cib-sell': 9900 };
  const r = invoke('floorResult', cur(empty, { sales: null, salesError: 'Service unavailable' }));
  assert.equal(r.r, null); assert.ok(r.b.need);
  const fallback = invoke('floorResult', cur({ ...item, 'cib-price': 1500 }, { sales: null, salesError: 'Service unavailable' }));
  assert.equal(fallback.b.from, 'pricecharting'); assert.ok(fallback.b.checks.some((s) => s.includes('fallback')));
});
test('Japanese game labels confirm the release without becoming extra title words', () => {
  for (const [name,system,platform] of [['Splatoon 2','Nintendo Switch','Nintendo Switch'],['Kingdom Hearts','Playstation 2','PS2'],
    ['Chrono Trigger','Nintendo DS','NDS']]) {
    const product = {...item,'product-name':name,'console-name':'JP '+system};
    const domestic = {...product,'console-name':system};
    for (const label of ['Japanese Ver.','Japanese Version','Japanese Edition','Japanese Release','JPN','JP Ver.','JP Edition','NTSC-J','CERO A']) {
      for (const title of [label+' '+name+' '+platform, name+' '+platform+' '+label]) {
        assert.equal(invoke('floorSaleListingMismatch',{title,directEbay:true},product),null,title);
        assert.ok(invoke('floorListingMismatch',title,domestic),title);
      }
    }
    for (const label of ['Japanese audio','JP subtitles','Ships from Japan','Made in Japan','not Japanese Version',
      'Japan USA','JP Ver. PAL','JP Deluxe Edition','Japanese Ver. 2','Japanese Edition + extra game']) {
      const title = name+' '+platform+' '+label;
      assert.ok(invoke('floorSaleListingMismatch',{title,directEbay:true},product),title);
    }
  }
});
test('Taiko JP Switch recognizes Drum n Fun while preserving the region, sale proof and other releases', () => {
  const name = 'Taiko no Tatsujin', product = {...item,'product-name':name,'console-name':'JP Nintendo Switch',
    'release-date':'2018-07-19','cib-price':3319};
  const title = "Taiko no Tatsujin Drum 'N Fun for Nintendo Switch Video Game japan used";
  for (const text of [title,"Taiko no Tatsujin Drum 'n' Fun! English Japan Nintendo Switch USED",
    'Taiko no Tatsujin: Drum’n’Fun! Nintendo Switch Japanese Version','Taiko no Tatsujin Switch Ver. Japan',
    'Taiko no Tatsujin Drum n Fun Switch JPN','Nintendo Switch Taiko no Tatsujin Japan w/English option']) {
    assert.equal(invoke('floorSaleListingMismatch',{title:text,directEbay:true},product),null,text);
  }
  const unmarked = name+" Drum 'n' Fun! Nintendo Switch";
  assert.ok(invoke('floorListingMismatch',unmarked,product));
  assert.equal(invoke('floorListingMismatch',unmarked,product,product['console-name']),null);
  for (const text of [name+' Nintendo Switch Japan Rhythm Festival',name+' Japanese Version Dokodon RPG Pack Nintendo Switch',
    name+' Nintendo Switch JP Rhythmic Adventure Pack',name+' Drum n Fun Switch Japan Drum Controller',
    name+' Drum n Fun Switch Japan + drumsticks',name+' Drum n Fun PS4 Japan',name+' Drum n Fun Nintendo Switch JP PEGI',
    name+' Drum n Fun Japanese Version Nintendo Switch Limited Edition']) {
    assert.ok(invoke('floorListingMismatch',text,product,product['console-name'],true),text);
  }
  const sale = {id:'366339056830',title,price:3470,shipping:800,date:invoke('floorSaleAgeWindow').today,
    url:'https://www.ebay.com/itm/366339056830',conditionText:'Very Good',state:'sold',sellerCountry:'Japan',locationSource:'ebay-located-in'};
  const scan = cur(product,{sales:{cib:[]},directEbay:{result:{state:'ready',sales:[sale]}}});
  const candidate = invoke('floorEbayCandidates',scan,1)[0];
  assert.equal(candidate.sale.price,4270); assert.equal(candidate.sale.verification.state,'search');
  for (const state of ['ended','offer']) {
    scan.ebayChecks={results:{[sale.id]:{state}}};
    assert.equal(invoke('floorResult',scan).b.from,'pricecharting');
  }
});

test('Pioneers of Olive Town keeps the $75 Amazon fallback visible and checks the delivered $26.22 sale', () => {
  const name = 'Story of Seasons: Pioneers of Olive Town';
  const product = { ...item, id:'1847441', 'product-name':name, 'console-name':'Nintendo Switch',
    'cib-price':1799, 'gamestop-price':1999, 'release-date':'2021-03-23' };
  const sale = { id:'407266317577', title:name + ' - Nintendo Switch, New (Open Box) Mint', price:1999, shipping:623,
    conditionText:'New (Other)', date:invoke('floorSaleAgeWindow').today, state:'sold', sellerCountry:'United States',
    locationSource:'ebay-located-in', url:'https://www.ebay.com/itm/407266317577' };
  const scan = cur(product, { sales:{cib:[]}, directEbay:{result:{state:'ready',sales:[sale]}}, ebayChecks:{results:{}},
    gamestopStock:{state:'in',title:name+' - Nintendo Switch'},
    amazon:{found:true,title:name+' - Nintendo Switch',asin:'B08PMRRN7K',offers:[{price:7500,sub:'acceptable'}]} });
  assert.equal(invoke('floorEbayCandidates',scan,1)[0].key, sale.id);
  scan.ebayChecks.results[sale.id] = invoke('floorEbayResult',invoke('floorSales',scan)[0],product,sale,'cib');
  const { b, r } = invoke('floorResult',scan);
  assert.equal(b.sale.verification.state,'sold');
  assert.equal(b.from,'sale'); assert.equal(b.referenceMin,2622); assert.equal(r.price,2500);
  assert.ok(b.checks.some(s => /Amazon outlier.*75\.00.*reference only.*26\.22/.test(s)));
  const previous = run('amazonSet');
  let html;
  try { run('amazonSet = true'); html = invoke('floorAmazonHtml',scan,b); }
  finally { run('amazonSet = ' + previous); }
  assert.match(html,/\$75\.00/); assert.match(html,/Reference only · above 2× eBay/);
  assert.doesNotMatch(html,/class="picked"|Sets baseline|Selected Amazon reference|lowest matching offer used|lowest eligible/);
  const history = invoke('floorHistoryDecision',scan,b,r,invoke('floorSales',scan),false);
  assert.equal(history.amazon,7500); assert.match(history.amazonStatus,/outlier, reference only/);
  assert.doesNotMatch(invoke('floorAmazonReferencesHtml',scan,b,true),/· selected/);
  assert.equal(invoke('floorResult',{...scan,typed:4000}).r.price,4000);
});
test('Amazon uses the higher eligible comparison with a strict $2 buffer across game systems and conditions', () => {
  for (const consoleName of ['Playstation 2','Playstation 4']) for (const condition of ['loose','cib','new']) {
    const product = {...item, 'console-name':consoleName, 'gamestop-price':2500};
    const scan = cur(product,{condition,sales:{[condition]:[{title:'Example Game',price:1999}]},
      amazon:{found:true,offers:[{price:condition === 'new' ? 4198 : 5200}]}});
    const atLimit = invoke('floorOwnBasis',scan);
    assert.equal(atLimit.from,'amazon'); assert.equal(atLimit.basis,scan.amazon.offers[0].price);
    scan.amazon.offers[0].price++;
    const above = invoke('floorOwnBasis',scan);
    assert.equal(above.from,condition === 'new' ? 'sale' : 'gamestop');
    assert.equal(above.referenceMin,condition === 'new' ? 1999 : 2500);
  }
});
test('Amazon outliers ignore wrong editions and unavailable stock, preserving fallback without comparisons', () => {
  const product = {...item,'product-name':'Kingdom Hearts','console-name':'Playstation 2','gamestop-price':2000,'cib-price':3000};
  const scan = cur(product,{sales:{cib:[{title:'Kingdom Hearts II PS2 complete',price:5000}]},
    amazon:{found:true,offers:[{price:6000}]}});
  assert.equal(invoke('floorResult',scan).b.from,'gamestop');
  scan.gamestopStock = {state:'out',title:'Kingdom Hearts PS2'};
  assert.equal(invoke('floorResult',scan).b.from,'amazon');
  scan.sales.cib.push({title:'Kingdom Hearts PS2 complete',price:2000});
  scan.amazon.renewedFallback = true;
  const b = invoke('floorResult',scan).b;
  assert.equal(b.renewedReferenceOnly,false); assert.equal(b.renewedReference,false);
  assert.equal(b.from,'sale'); assert.equal(b.amazonOutlier,true);
});
test('an unchecked sale that keeps an extreme Amazon offer eligible must be checked', () => {
  const scan = cur(item,{sales:{cib:[4000,2000].map((price,i)=>({price,title:'Example Game complete',
    url:'https://www.ebay.com/itm/'+(111111111111+i)}))},amazon:{found:true,offers:[{price:7500}]}});
  assert.equal(invoke('floorResult',scan).b.from,'amazon');
  const candidate = invoke('floorEbayCandidates',scan,1)[0];
  assert.equal(candidate.sale.price,4000);
  scan.ebayChecks = {results:{[candidate.key]:{state:'ended'}}};
  assert.equal(invoke('floorResult',scan).b.basis,2000);
  assert.equal(invoke('floorEbayCandidates',scan,1)[0].sale.price,2000);
});
test('game premiums still apply to the sale after excluding an Amazon outlier', () => {
  const product = {...item,'product-name':'Pokemon Shield','console-name':'Nintendo Switch'};
  const scan = cur(product,{sales:{cib:[{title:'Pokemon Shield complete',price:5000}]},
    amazon:{found:true,offers:[{price:10201}]}});
  const result = invoke('floorResult',scan);
  assert.equal(result.b.from,'sale'); assert.equal(result.premium.pct,10); assert.equal(result.r.price,5500);
});

test('Kingdom Hearts uses its higher eligible sale over Renewed and retains eBay verification', () => {
  const product = { 'product-name': 'Kingdom Hearts', 'console-name': 'Playstation 2', 'cib-price': 1915, 'gamestop-price': 999 };
  const example = cur(product, { sales: { cib: [
    { title: 'Kingdom Hearts PS2 Complete', price: 2600, url: 'https://www.ebay.com/itm/111111111111' },
    { title: 'Kingdom Hearts PS2 CIB Complete', price: 2495, url: 'https://www.ebay.com/itm/222222222222' },
    { title: 'Kingdom Hearts PS2 CIB Complete Tested', price: 2399, url: 'https://www.ebay.com/itm/333333333333' }
  ] }, ebayChecks: { results: { '111111111111': { state: 'unknown', price: 2600, skipped: true } } },
  amazon: { found: true, title: 'Kingdom Hearts PS2 (Renewed)', renewedFallback: true, offers: [{ price: 1548 }] } });
  const r = invoke('floorResult', example);
  assert.equal(r.b.from, 'sale'); assert.equal(r.b.basis, 2495); assert.equal(r.r.price, 2500);
  assert.equal(invoke('floorEbayCandidates', example, 1)[0].sale.price, 2495, 'Renewed cannot stop checks of the higher sale');
  assert.equal(r.b.ebayReview, true, 'Skipped higher evidence still needs review');
  example.ebayChecks.results['222222222222'] = { state: 'ended' };
  assert.equal(invoke('floorResult', example).b.basis, 2399, 'Rejected listings stay excluded');
  example.amazon.offers[0].price = 3000;
  assert.equal(invoke('floorResult', example).b.from, 'amazon');
  assert.equal(invoke('floorResult', example).r.price, 3000, 'Renewed can win when it is actually highest');
});

test('Renewed above twice the selected PC condition is reference-only without changing premiums', () => {
  const pandemonium = cur({...item, 'product-name':'Pandemonium 2', 'console-name':'Playstation', 'cib-price':3999}, {
    sales:{cib:[]}, amazon:{found:true,title:'Pandemonium 2 (Renewed)',renewedFallback:true,offers:[{price:8091}]}
  });
  const buffered = invoke('floorResult', pandemonium);
  assert.equal(buffered.b.renewedReferenceOnly, false);
  assert.equal(buffered.b.basis, 8091, '$80.91 is within $2 of twice $39.99');
  assert.equal(buffered.r.price, 8000, 'Above-$80 rounding is unchanged');
  const product = { ...item, 'product-name': 'PaRappa the Rapper', 'console-name': 'Playstation', 'loose-price': 9004, 'cib-price': 14200 };
  const example = cur(product, { condition: 'loose', sales: { loose: [{ title: 'PaRappa the Rapper PS1 Disc Only', price: 10000, url: 'https://www.ebay.com/itm/111111111111' }] },
    amazon: { found: true, title: 'PaRappa the Rapper (Renewed)', renewedFallback: true, offers: [{ price: 22206 }] } });
  const result = invoke('floorResult', example);
  assert.equal(result.b.basis, 10000);
  assert.equal(result.b.renewedReferenceOnly, true);
  assert.equal(invoke('floorEbayCandidates', example, 1)[0].sale.price, 10000, 'Ignored Renewed must not prevent checking the actual driver');
  const html = invoke('floorAmazonReferencesHtml', example, result.b);
  assert.match(html, /\$222\.06/);
  assert.match(html, /Reference only · above 2× PriceCharting/);
  assert.ok(!html.includes('class="picked"'));
  assert.equal(invoke('floorRenewedReferenceOnly', { ...example, condition: 'cib' }), false, 'Use the selected condition, not loose for every condition');
  for (const price of [18008, 18009, 18208, 18209]) {
    const changed = { ...example, amazon: { ...example.amazon, offers: [{ price, sub: 'good' }] } };
    assert.equal(invoke('floorRenewedReferenceOnly', changed), price > 18208, 'Inclusive $2 buffer above 2×');
  }
  assert.equal(invoke('floorRenewedReferenceOnly', { ...example, product: { ...product, 'loose-price': null } }), false);
  assert.equal(invoke('floorRenewedReferenceOnly', { ...example, amazon: { ...example.amazon, renewedFallback: false, title: product['product-name'] } }), false);
  assert.equal(invoke('floorResult', { ...example, sales: { loose: [] } }).b.basis, 9004, 'No remaining sources falls back to PC');
  const pokemon = { ...product, 'product-name': 'Pokemon X', 'console-name': 'Nintendo 3DS' };
  const premium = cur(pokemon, { condition: 'loose', sales: { loose: [{ title: 'Pokemon X Nintendo 3DS Cartridge Only', price: 10000 }] } });
  assert.equal(invoke('floorResult', { ...premium, amazon: { ...example.amazon, title: 'Pokemon X Nintendo 3DS (Renewed)' } }).r.price,
    invoke('floorResult', premium).r.price, 'The specific premium still applies after removing the Renewed reference');
});

test('confirmed out-of-stock GameStop is reference-only across regular, Renewed and high-value pricing', () => {
  const product = { ...item, 'gamestop-price': 10000 };
  const example = cur(product, { sales: { cib: [{ title: 'Example Game complete', price: 5000 }] },
    amazon: { found: true, offers: [{ price: 7000 }] } });
  for (const state of ['in', 'unknown', undefined]) {
    assert.equal(invoke('floorResult', { ...example, gamestopStock: { state, title: 'Example Game' } }).r.price, 10000);
  }
  const out = { ...example, gamestopStock: { state: 'out', title: 'Example Game' } };
  const r = invoke('floorResult', out);
  assert.equal(r.b.basis, 7000); assert.equal(r.b.referenceMin, 7000); assert.equal(r.r.price, 7000);
  assert.ok(r.b.checks.some(s => s.includes('confirmed out of stock')));
  assert.equal(invoke('floorResult', { ...out, amazon: { error: 'Rate limited' } }).r.price, 5000);
  assert.equal(invoke('floorResult', { ...out, amazon: { ...example.amazon, renewedFallback: true } }).r.price, 7000);
  assert.equal(invoke('floorResult', { ...out, product: { ...product, 'gamestop-price': 170000 }, sales: { cib: [{ title: 'Example Game complete', price: 60000 }] } }).r.price, 60000);
  assert.equal(invoke('floorResult', { ...out, gamestopStock: { state: 'out', title: 'Another Game PS4' } }).r.price, 7000, 'Known wrong product cannot set a minimum');
  assert.equal(invoke('floorResult', { ...out, gamestopStock: { state: 'out' } }).r.price, 10000);
});

test('out-of-stock exclusion preserves premiums, discounts, deductions and pending-stock safeguards', () => {
  const product = { ...item, 'product-name': 'Pokemon Shield', 'console-name': 'Nintendo Switch', 'gamestop-price': 10000 };
  const example = cur(product, { sales: { cib: [{ title: 'Pokemon Shield complete', price: 5000 }] },
    amazon: { found: true, offers: [{ price: 7000 }] }, gamestopStock: { state: 'out', title: 'Pokemon Shield Nintendo Switch' } });
  const r = invoke('floorResult', example);
  assert.equal(r.b.basis, 7000); assert.equal(r.premium.pct, 10); assert.equal(r.r.premiumBasis, 7700); assert.equal(r.r.price, 7500); // Amazon $77 is more than $2 below $80.
  const pending = invoke('floorResult', { ...example, gamestopStock: { state: 'loading' } });
  assert.equal(pending.b.waiting, true); assert.equal(pending.r, null);
  assert.equal(invoke('floorResult', { ...example, typed: 5000, gamestopStock: { state: 'loading' } }).r.price, 5000);
  const manual = invoke('floorResult', { ...example, manualMissing: true });
  assert.ok(manual.r.ded > 0); assert.ok(manual.r.price < r.r.price);
  const old = json('settings.floorPremiums');
  try {
    context.outDiscount = [{ phrase: 'Pokemon Shield', pct: -20 }]; run('settings.floorPremiums = outDiscount');
    assert.equal(invoke('floorResult', example).r.price, 5500);
  } finally { context.restorePremiums = old; run('settings.floorPremiums = restorePremiums'); }
});

test('Operation Darkness stays $150 despite expensive higher Amazon offers', () => {
  const product = { ...item, 'product-name': 'Operation Darkness', 'console-name': 'Xbox 360', 'gamestop-price': 9999 };
  const sales = { cib: [15000, 14000, 12000].map((price) => ({ price, title: 'Operation Darkness Xbox 360 complete' })) };
  const amazon = { found: true, lowest: 13400, offers: [13400, 20000, 50000, 90000].map((price) => ({ price })) };
  const r = invoke('floorResult', cur(product, { sales, amazon }));
  assert.equal(r.b.from, 'sale'); assert.equal(r.b.basis, 15000); assert.equal(r.r.price, 15000);
  assert.equal(invoke('floorResult', cur(product, { sales, amazon: { found: true, offers: [] } })).r.price, 15000);
});

test('three-reference baseline applies across tiers and conditions before specific manual deductions', () => {
  for (const system of ['Xbox 360', 'Playstation 5', 'Unlisted System']) {
    for (const condition of ['loose', 'cib', 'new']) {
      for (const manualMissing of [false, true]) {
        for (const [ebay, amazonLow, gs, from] of [[15000, 13400, 10000, 'sale'], [15000, 16400, 10000, 'amazon'], [15000, 13400, 17999, 'gamestop']]) {
          const product = { ...item, 'console-name': system, 'gamestop-price': gs };
          const sales = { [condition]: [{ price: ebay, title: 'Example Game ' + (system === 'Xbox 360' ? 'Xbox 360 ' : '') + ({ loose: 'disc only', cib: 'complete', new: 'sealed' })[condition] }] };
          const amazon = { found: true, lowest: amazonLow, offers: [{ price: 90000 }, { price: amazonLow }, { price: 50000 }] };
          const r = invoke('floorResult', cur(product, { condition, manualMissing, sales, amazon }));
          const expectedFrom = condition === 'new' && from === 'gamestop' ? 'sale' : from;
          assert.equal(r.b.from, expectedFrom);
          const expected = manualMissing && condition === 'cib'
            ? { sale: 13000, amazon: 14000, gamestop: 16000 }[expectedFrom]
            : { sale: 15000, amazon: 16000, gamestop: 18000 }[expectedFrom];
          assert.equal(r.r.price, condition === 'new' && from === 'gamestop' ? 18000 : expected,
            'New retains its own baseline, but cannot finish below the complete CIB price');
        }
      }
    }
  }
});

test('pricer displays the lowest Amazon offer and the winning price without midpoint language', () => {
  const amazon = { found: true, lowest: 16400, offers: [{ price: 90000 }, { price: 16400 }, { price: 50000 }] };
  run(`amazonSet = true; floorCur = ${JSON.stringify(cur({ ...item, 'console-name': 'Xbox 360' }, { amazon }))}; renderFloorPricer();`);
  const html = element('#floorPricer').innerHTML;
  assert.ok(html.includes('<strong>$160.00</strong>'));
  assert.ok(html.includes('<tr class="picked">\n      <td class="num">$164.00'));
  assert.ok(!html.includes('typical'));
  assert.ok(!html.includes('halfway'));
  run('amazonSet = false; floorCur = null;');
});
test('missing-manual rules take priority over the general market baseline', () => {
  assert.equal(invoke('floorResult', cur({ ...item, 'gamestop-price': 4799 }, { manualMissing: true, sales: { cib: [{ title: 'Example Game complete', price: 4999 }] } })).r.price, 4500);
});
test('full lookup blocks adding an automatic price even if retail sell is known', () => {
  const r = invoke('floorResult', cur(item, { fullLoading: true }));
  assert.equal(r.r, null); assert.equal(r.b.waiting, true);
});
test('add action also waits for Amazon on a sales-based price', () => {
  run(`amazonSet = true; floorCur = ${JSON.stringify(cur({ ...item, 'console-name': 'Playstation 2' }, { amazon: { loading: true } }))};`);
  assert.equal(json('floorResult(floorCur)').r, null);
  run('addFloorItem();');
  assert.equal(run('floor.items.length'), 0); assert.equal(run('floorCur != null'), true);
  run('amazonSet = false; floorCur = null;');
});
test('lookup failure is visible and typed prices remain explicit overrides', () => {
  assert.ok(invoke('floorResult', cur(item, { fullError: true })).b.checks.some((s) => s.includes('lookup failed')));
  assert.equal(invoke('floorResult', cur(item, { typed: 1000, fullLoading: true })).r.price, 1000);
});
test('original Elite pricing excludes Series 2 and compatibility cables without changing hardware pricing', () => {
  const p={'product-name':'Xbox One Elite Wireless Controller','console-name':'Xbox One',genre:'Accessories','loose-price':5520};
  const c=cur(p,{condition:'loose',sales:{loose:[
    {price:15346,title:'XBOX Elite Series 2 Wireless Controller for XBOX Series X|S / XBOX One - Black',date:'2026-10-02'},
    {price:14468,title:'Xbox Elite Series-2 Core Wireless Controller for Series X|S / Xbox One - White',date:'2026-09-13'},
    {price:6088,title:'GENUINE MICROSOFT XBOX ONE ELITE WIRELESS CONTROLLER WHITE (Model 1698)',date:'2026-09-30'}
  ]},amazon:{found:true,title:'Replacement Micro USB Charger Cable Compatible with Xbox One Elite Series 1 Wireless Controller',offers:[{price:499,sub:'new'}],newReference:true}});
  const sales=invoke('floorSales',c);
  assert.equal(sales.filter(s=>!s.odd && !s.outlier).length,1);
  assert.equal(invoke('floorAmazonLowest',c),null);
  const clean={...c,amazon:null,sales:{loose:[c.sales.loose[2]]}};
  assert.equal(invoke('floorResult',c).b.basis,6088);
  assert.equal(invoke('floorResult',c).r.price,invoke('floorResult',clean).r.price);
  assert.equal(invoke('floorResult',c).r.price,6000);
});
test('Mario Kart Wii rejects extra wheels and remotes even when the sale price is verified', () => {
  const p={'product-name':'Mario Kart Wii','console-name':'Wii','cib-price':3345,'gamestop-price':3999};
  const bundles=[
    'Mario Kart Wii with 2x Wii Wheels and One Wii Remote - Nintendo Wii',
    'Mario Kart Wii (Nintendo Wii, 2008) CIB Complete w/ Manual & Inserts 2 Wheel NP',
    'Mario Kart Wii Complete with Manual CIB With 4 OEM Wheels TESTED & WORKING',
    'Mario Kart Wii CIB with Two Nintendo Wii Wheels',
    'Mario Kart Wii CIB Wii Wheel x2',
    'Mario Kart Wii CIB with One Wii Remote',
    'Mario Kart Wii CIB with Wiimote and Nunchuck',
    'Mario Kart Wii CIB Wii-Remote Included',
  ];
  const date=new Date().toISOString().slice(0,10);
  for (const title of bundles) {
    assert.match(invoke('floorListingMismatch',title,p),/Bundled extra/);
    assert.match(invoke('floorSaleListingMismatch',{title,source:'direct-ebay'},p),/Bundled extra/);
    assert.ok(invoke('floorAmazonMismatch',cur(p,{amazon:{found:true,title,offers:[{price:7999,sub:'very_good'}]}})),title);
    const sale={title,url:'https://www.ebay.com/itm/123456789030',price:7999};
    assert.equal(invoke('floorEbayResult',sale,p,{id:'123456789030',title,price:7999,state:'sold'},'cib').state,'mismatch');
  }
  const ordinary='Mario Kart Wii Nintendo Wii Complete CIB Pristine Disc Authentic Tested Works';
  for (const title of [ordinary,'Mario Kart Wii CIB with Original Wii Wheel',
    'Mario Kart Wii CIB No Wii Wheel','Mario Kart Wii CIB Wii Remote not included',
    'Mario Kart Wii CIB without Wii Remote','Mario Kart Wii CIB Requires Wii Remote'])
    assert.equal(invoke('floorListingMismatch',title,p),null,title);
  const sales=[...bundles.map((title,i)=>({title,price:7999-i*64,date})),{title:ordinary,price:4495,date}];
  const c=cur(p,{sales:{cib:sales},amazon:{found:true,title:'Mario Kart Wii',offers:[{price:4394,sub:'very_good'}]}});
  assert.equal(invoke('floorSales',c).filter(s=>!s.odd&&!s.outlier).length,1);
  assert.equal(invoke('floorResult',c).r.price,4500,'Screenshot evidence rounds to $45 after removing bundles');
  const direct=cur(p,{sales:{cib:[sales.at(-1)]},directEbay:{result:{state:'ready',sales:bundles.slice(0,3).map((title,i)=>({
    id:String(123456789030+i),title,price:7000,shipping:999,state:'sold',date,conditionText:'Pre-Owned',sellerCountry:'United States'
  }))}}});
  assert.equal(invoke('floorResult',direct).r.price,4500,'Sold search evidence cannot restore an accessory bundle');
  direct.ebayChecks={results:Object.fromEntries(direct.directEbay.result.sales.map(s=>[s.id,{state:'sold',price:s.price}]))};
  assert.equal(invoke('floorResult',direct).r.price,4500,'Previously verified cached bundles must also be excluded');
});

test('stock controllers exclude multiple units and TMR/Hall upgrades across pricing sources', () => {
  const p = {'product-name':'DualSense Wireless Controller [Chroma Teal]','console-name':'Playstation 5',genre:'Accessories','loose-price':4595};
  const rejected = [
    'Two Sony DualSense Wireless Controller for PlayStation 5 - White Chroma Teal',
    'TMR Analogs Custom Glow Chroma Teal Ps5 Sony DualSense Wireless Controller',
    'Sony DualSense Wireless Controller Chroma Teal PS5 upgraded Hall-effect sticks',
    'Sony DualSense Wireless Controller Chroma Teal PS5 HallEffect upgrade',
    'Sony DualSense Wireless Controller Chroma Teal PS5 with Hall Effect joysticks',
    '2x Sony DualSense Wireless Controllers Chroma Teal PS5',
    'Pair of Sony DualSense Wireless Controllers Chroma Teal PS5',
    'Sony DualSense Wireless Controller Chroma Teal PS5 qty 2',
    'Lot of 2 Sony DualSense Wireless Controllers Chroma Teal PS5'
  ];
  for (const title of rejected) {
    assert.ok(invoke('floorListingMismatch',title,p),title);
    assert.ok(invoke('floorSaleListingMismatch',{title,source:'direct-ebay'},p),title);
    assert.ok(invoke('floorAmazonMismatch',cur(p,{amazon:{found:true,title,offers:[{price:7750,sub:'good'}]}})),title);
  }
  const valid = 'Sony DualSense Wireless Controller Chroma Teal PS5 with USB cable';
  assert.equal(invoke('floorListingMismatch',valid,p),null);
  assert.equal(invoke('floorListingMismatch','Sony DualSense Wireless Controller Chroma Teal PS5 with carrying case',p),null);
  for (const title of ['Xbox Elite Series 2 Wireless Controller', 'Sony PlayStation 2 Wireless Controller', 'Wireless Controller 2.4GHz'])
    assert.equal(invoke('floorControllerMismatch',title,p),null,title);
  assert.equal(invoke('floorControllerMismatch','Hall Effect Wireless Controller',{'product-name':'Hall Effect Wireless Controller',genre:'Accessories'}),null,'Selected factory Hall-effect hardware is not a stock-controller upgrade');
  const date = new Date().toISOString().slice(0,10);
  const c = cur(p,{condition:'loose',sales:{loose:[...rejected.map(title=>({title,price:8317,date})),{title:valid,price:4999,date}]}});
  assert.equal(invoke('floorSales',c).filter(s=>!s.odd && !s.outlier).length,1);
  assert.equal(invoke('floorResult',c).b.basis,4999,'The valid single controller sets the baseline');
});

test('Controller generation, quantity, extras and explicit faults stay separate', () => {
  for (const [platform,name,ok,bad] of [
    ['Playstation 4','Playstation 4 Dualshock 4 Black Controller','Sony PS4 DualShock 4 Controller Black','2x Sony PS4 DualShock 4 Controllers Black'],
    ['Xbox 360','Black Xbox 360 Wireless Controller','Xbox 360 Wireless Controller Black','2 Microsoft Xbox 360 Wireless Controllers'],
    ['Nintendo Switch 2','Nintendo Switch 2 Pro Controller','Nintendo Switch 2 Pro Controller','2 Nintendo Switch 2 Pro Controllers'],
    ['Nintendo Switch','Nintendo Switch Pro Controller','Nintendo Switch Pro Controller no stick drift','Nintendo Switch Pro Controller OEM NEW DEFECTIVE Stick Drift'],
    ['Wii','White Wii Remote','White Wii Remote without Nunchuk','Nintendo Wii RVL-003 White Wii Remote W/ Nunchuck OEM Tested'],
    ['Wii','White Wii Remote','White Wii Remote Nunchuk sold separately','2 Wii Remotes'],
    ['Gamecube','Wavebird Wireless Controller','WaveBird Wireless Controller w/ Receiver Dongle','Nintendo GameCube WaveBird Controller DOL-005 Wireless Receiver Dongle OEM']
  ]) {
    const p = {'product-name':name,'console-name':platform,genre:'Accessories'};
    assert.equal(invoke('floorControllerMismatch',ok,p),null,ok);
    assert.ok(invoke('floorControllerMismatch',bad,p),bad);
  }
});
test('Distinguish standard consoles from alternative loading mechanisms and case modifications', () => {
  const nes = {'product-name':'Nintendo NES Console','console-name':'NES',genre:'Systems'};
  const top = {...nes,'product-name':'Nintendo NES Top Loader Console'};
  const slim = {'product-name':'Slim Playstation 2 System','console-name':'Playstation 2',genre:'Systems'};
  assert.ok(invoke('floorConsoleListingMismatch','Nintendo NES-101 Control Deck',nes));
  assert.ok(invoke('floorConsoleListingMismatch','Original Nintendo NES System',top));
  assert.equal(invoke('floorConsoleListingMismatch','Nintendo NES-101 Top Loader Console',top),null);
  assert.equal(invoke('floorConsoleListingMismatch','Nintendo NES Console not a Top Loader',nes),null);
  assert.ok(invoke('floorConsoleListingMismatch','Slim Playstation 2 System w/ Clear Purple Shell',slim));
  assert.equal(invoke('floorConsoleListingMismatch','Slim PlayStation 2 System black tested',slim),null);
});

test('WaveBird quantities and lots cannot price a single controller across sources', () => {
  const p = {id:'3644','product-name':'Wavebird Wireless Controller','console-name':'Gamecube',genre:'Accessories','loose-price':6499};
  // Actual titles from the 2026-12-06 sold search, including the $135.97 PC row.
  const bundles = [
    '2 OEM Nintendo GameCube WaveBird Wireless Controller Platinum Silver w/ Receiver',
    '(2) Nintendo GameCube WaveBird Wireless Controllers & Receivers Tested Gray #2',
    'NICE Nintendo Gamecube Wavebird x2 Platinum Wireless Controller & Receivers',
    'NICE Nintendo Gamecube Wavebird x2 Gray Platinum Wireless Controller & Receivers',
    '2x OEM Wavebird Wireless Controllers with dongles/receivers Nintendo GameCube',
    '2x Official Nintendo GameCube WaveBird Wireless Controllers + 2 Receivers OEM',
    'Two (2) Nintendo Gamecube Wavebird Gray Wireless Controller w/ Receiver Lot',
    'Three (3) Nintendo Gamecube Wavebird Gray Wireless Controller w/ Receiver Lot',
    '*4x* GameCube WaveBird Controllers OEM DOL-005 w/ 4 receivers Tested, Good Stick',
    'Nintendo WaveBird Wireless GameCube Controllers Lot 2 w/ 2 Receivers Gray',
    'Nintendo WaveBird Wireless GameCube Controllers Lot 3 w Receivers Adapter',
    'Nintendo GameCube WaveBird Wireless Controller Lot Gray Silver w/ Receivers OEM',
    'Wavebird Wireless Controller Platinum Silver Receiver Tested GameCube Lot Set',
    'Nintendo Wavebird GameCube Controller + 5 Receivers Fully Tested'
  ];
  for(const product of [p,{...p,'product-name':'Platinum Wavebird Wireless Controller'}]) {
    for(const title of bundles) {
      assert.ok(invoke('floorControllerMismatch',title,product),title);
      assert.ok(invoke('floorListingMismatch',title,product),title);
      assert.ok(invoke('floorSaleListingMismatch',{title,source:'direct-ebay'},product),title);
      assert.ok(invoke('floorAmazonMismatch',cur(product,{amazon:{found:true,title,offers:[{price:13597,sub:'good'}]}})),title);
    }
  }
  const singles = [
    'OEM Gray Nintendo GameCube WaveBird Wireless Controller & Receiver Tested Works',
    'Nintendo GameCube WaveBird Wireless Controller with Receiver DOL-004 OEM Gray',
    'Nintendo Gamecube Wavebird Wireless Controller Platinum DOL-004 WITH Receiver',
    'Nintendo Wavebird Wireless Controller 2.4GHz',
    'Nintendo Wavebird Controller and Receiver 2 Piece Set',
    'Nintendo Wavebird Controller with Receiver Wireless 2002 Gray Tested'
  ];
  for(const title of singles) assert.equal(invoke('floorControllerMismatch',title,p),null,title);
  assert.doesNotMatch(invoke('floorControllerMismatch','Nintendo Wavebird Wireless Controller with 2 AA Batteries',p) || '',/Multiple|bundle|lot/i,'Battery counts are not controller quantities; existing component checks still apply');
  assert.equal(invoke('floorListingMismatch',singles[0],p),null);
  const date=new Date().toISOString().slice(0,10);
  const c=cur(p,{condition:'loose',sales:{loose:[...bundles.map(title=>({title,price:13597,date})),{title:singles[0],price:8999,date}]}});
  assert.equal(invoke('floorSales',c).filter(s=>!s.odd&&!s.outlier).length,1);
  assert.equal(invoke('floorResult',c).b.basis,8999);
  assert.equal(invoke('floorResult',c).r.price,9000);
});

test('Wireless N adapter aliases preserve model and accessory identity across sales sources', () => {
  const p = {'product-name':'Xbox 360 Wireless Network Adapter ABG & N','console-name':'Xbox 360','loose-price':2297};
  const valid = ['Authentic OEM Xbox 360 Wireless N Network Adapter Dual Antenna Wifi Nice Shape!',
    'OEM Microsoft Xbox 360 Wireless Network Adapter WiFi Dual Antenna Model 1398',
    'Xbox 360 Wireless Network Adaptor (Dual Antenna)',
    'Microsoft Xbox 360 Wireless N Networking Adapter Model 1398',
    'Microsoft Xbox 360 Wireless N Adapter',
    'Xbox 360 Wireless Network Adapter A/B/G & N Networks'];
  for (const title of valid) {
    assert.equal(invoke('floorListingMismatch',title,p),null,title);
    assert.equal(invoke('floorSaleListingMismatch',{title,source:'direct-ebay'},p),null,title);
    assert.equal(invoke('floorOdd',{title},'loose',null,p),false,title);
  }
  for (const title of ['Microsoft Xbox 360 Wireless a/b/g Network Adapter White',
    'Microsoft Xbox 360 Wireless Network Adapter Model 1086',
    'Microsoft Xbox 360 Wireless Network Adapter',
    'Wireless USB Gaming Receiver Adapter for Xbox 360 Controllers PC Windows',
    'Xbox 360 Wireless N Network Adapter replacement antenna only',
    'Xbox 360 Wireless N Network Adapter internal circuit board',
    'Xbox 360 Wireless N Network Adapter Model 1398 untested',
    'Xbox 360 Wireless N Network Adapter Model 1398 for parts',
    'Xbox 360 250GB console with Wireless N Network Adapter',
    'Lot of 2 Xbox 360 Wireless N Network Adapters',
    'Datel Xbox 360 Wireless N Network Adapter']) {
    assert.ok(invoke('floorListingMismatch',title,p),title);
  }
  assert.equal(invoke('floorEbaySearchQuery',p),'Xbox 360 Wireless Network Adapter');
  assert.ok(!invoke('floorLinks',p,'loose').ebay.includes('_sacat=139973'),'Hardware must not be restricted to video game discs');
  assert.ok(!invoke('floorLinks',item,'cib').ebay.includes('_sacat='),'Games use the same unrestricted category search as the helper');
  const result=invoke('floorResult',cur(p,{condition:'loose',sales:{loose:[{title:valid[0],price:2999,date:new Date().toISOString().slice(0,10)}]}}));
  assert.equal(result.b.basis,2999,'Recovered matching sales feed the unchanged hardware baseline');
});

test('modern hardware uses sales instead of the game retail-sell rule', () => {
  const r = invoke('floorResult', cur({ ...item, 'product-name': 'DualShock 4 Controller', genre: 'Accessories', 'cib-price': 3000 }, { sales: { cib: [{ price: 4000, title: 'DualShock 4 controller complete', date: '2026-10-01' }] } }));
  assert.equal(r.hw, true); assert.equal(r.b.from, 'sale'); assert.equal(r.r.price, 4000);
});
test('Elite component kit cannot drive pricing over the actual controller sales', () => {
  const p={'product-name':'Xbox One Elite Wireless Controller','console-name':'Xbox One',genre:'Accessories','loose-price':5520};
  const c=cur(p,{condition:'loose',sales:{loose:[
    {price:10650,title:'Xbox One Gears of War Component Kit for Elite Wireless Controller New - Open Box',date:'2026-09-08'},
    {price:9499,title:'OEM Microsoft Xbox One Elite Wireless Controller (HM3-00001) Black VG *No USB',date:'2026-07-15'},
    {price:8672,title:'Microsoft Xbox One Black Elite Wireless Controller Series 1 MODEL1698',date:'2026-09-13'}
  ]}});
  const sales=invoke('floorSales',c);
  assert.equal(sales.find(s=>s.price===10650).odd,true);
  assert.equal(sales.filter(s=>!s.odd && !s.outlier).length,2);
  const result=invoke('floorResult',c);
  assert.equal(result.b.basis,9499);
  assert.equal(result.r.price,9000); // Existing >$80 nearest $10/$25 rounding.
});
test('configured premiums apply on top of the winning market baseline', () => {
  const product = { ...item, 'product-name': 'Pokemon Shield', 'console-name': 'Nintendo Switch', 'gamestop-price': 5500 };
  const r = invoke('floorResult', cur(product, { sales: { cib: [{ price: 5000, title: 'Pokemon Shield complete' }] },
    amazon: { found: true, lowest: 6000, offers: [{ price: 6000 }, { price: 20000 }] } }));
  assert.equal(r.b.from, 'amazon'); assert.equal(r.b.basis, 6000);
  assert.equal(r.premium.pct, 10); assert.equal(r.r.premiumBasis, 6600); assert.equal(r.r.price, 6500);
});
test('specific discounts outrank all three market references and saved settings remain intact', () => {
  const r = invoke('floorResult', cur({ ...item, 'product-name': 'Pokemon Black', 'console-name': 'Nintendo DS', 'gamestop-price': 14500 },
    { sales: { cib: [{ title: 'Pokemon Black complete', price: 14000 }] },
      amazon: { found: true, lowest: 15000, offers: [{ price: 15000 }] } }));
  assert.equal(r.b.basis, 15000); assert.equal(r.premium.pct, -14); assert.equal(r.r.price, 13000);
  assert.equal(invoke('mergeSettings', { version: 9, floorPremiums: [{ phrase: "Conker's Bad Fur Day", pct: 15 }] }).floorPremiums[0].pct, 10);
  assert.equal(invoke('mergeSettings', { version: 9, floorPremiums: [{ phrase: "Conker's Bad Fur Day", pct: 22 }] }).floorPremiums[0].pct, 22);
});
test('settings migration retires the Killzone -45% rule without deleting other custom rules', () => {
  const retired = { phrase: 'Killzone: Shadow Fall', system: 'Playstation 4', pct: -45 };
  const custom = { phrase: 'Killzone Shadow Fall', system: 'Playstation 4', pct: -20 };
  const pokemon = { phrase: 'Pokemon', pct: 12 };
  assert.equal(invoke('floorPremium', retired.phrase, retired.system), null);
  for (const version of [7, 8, 9, 10]) {
    const saved = { version, floorPremiums: [retired, custom, pokemon] };
    const migrated = JSON.parse(JSON.stringify(invoke('mergeSettings', saved)));
    assert.equal(migrated.version, 12);
    assert.deepEqual(migrated.floorPremiums, [custom, pokemon]);
    assert.equal(JSON.stringify(invoke('mergeSettings', migrated).floorPremiums), JSON.stringify([custom, pokemon]));
  }
  assert.equal(JSON.stringify(invoke('mergeSettings', { version: 8, floorPremiums: [pokemon] }).floorPremiums), JSON.stringify([pokemon]));
  assert.equal(invoke('mergeSettings', null).floorPremiums.length, 14);
});
test('longest and system-specific rules win, while zero-percent exemptions retain the baseline', () => {
  const overrides = { floorPremiums: [
    { phrase: 'Example', pct: 10 }, { phrase: 'Example Game', pct: 20 },
    { phrase: 'Example Game', system: 'Playstation 4', pct: 30 },
  ] };
  assert.equal(invoke('floorPremium', 'Example Game', 'Playstation 4', overrides).pct, 30);
  assert.equal(invoke('floorPremium', 'Example Game', 'Xbox 360', overrides).pct, 20);
  const product = { ...item, 'product-name': 'Pokemon Black Version 2', 'console-name': 'Nintendo DS' };
  const r = invoke('floorResult', cur(product, { sales: { cib: [{ price: 5200, title: 'Pokemon Black Version 2 complete' }] } }));
  assert.equal(r.premium, null); assert.equal(r.r.price, 5000);
  assert.equal(invoke('floorResult', cur({ ...product, 'product-name': 'Pokemon Shield', 'console-name': 'Nintendo Switch' }, { typed: 1000 })).r.price, 1000);
});
test('nearest $5 rounding uses cents and half-up ties consistently through $80', () => {
  for (const [raw,want] of [[1200,1000],[1249,1000],[1250,1500],[1495,1500],[1700,1500],[1749,1500],[1750,2000],[2200,2000],[2249,2000],[2250,2500],[2700,2500],[2750,3000],[2799,3000],[5200,5000],[5250,5500],[7700,7500],[7750,8000],[8000,8000]]) {
    for (const options of [{},{amazonRounding:true},{gs:raw,referenceMin:raw}])
      assert.equal(invoke('floorPrice',raw,options).price,want,`${raw} cents`);
  }
  assert.equal(invoke('floorPrice',200,{}).price,1000);
  assert.equal(invoke('floorPrice',200,{shitbox:true}).price,500);
  assert.equal(invoke('floorPrice',5200,{manualMissing:true}).price,4500);
  const p={...item,'product-name':'The Evil Within','console-name':'Xbox One'};
  for(const prices of [[2200],[2200,2100,1900],[2200,1917,1795]]) {
    const c=cur(p,{sales:{cib:prices.map(price=>({price,title:'The Evil Within Xbox One CIB'}))}});
    assert.equal(invoke('floorResult',c).r.price,2000,'No separate single-sale rounding exception');
    assert.match(invoke('floorMath',invoke('floorResult',c).b,invoke('floorResult',c).r),/nearest \$5 rounding/);
  }
});

test('nearby Amazon offers take priority for ordinary games through $80', () => {
  const product = {...item, 'product-name':'Wolfenstein: The New Order', 'console-name':'Xbox One', 'cib-price':990, 'gamestop-price':499};
  const sample = (sale=1705, amazon=1517, p=product) => cur(p, {
    sales:{cib:[{title:p['product-name']+' '+p['console-name']+' CIB',price:sale}]},
    amazon:{found:true,offers:[{price:amazon,sub:'very_good'}]}
  });
  const result=invoke('floorResult',sample());
  assert.equal(result.b.from,'amazon'); assert.equal(result.b.basis,1517);
  assert.equal(result.b.sale.price,1705,'Keep original sold evidence');
  assert.equal(result.r.price,1500,'Wolfenstein screenshot uses $15, not $20');
  assert.match(result.b.checks.join(' '),/within \$2 below/);
  assert.equal(invoke('floorResult',sample(1717)).b.nearbyAmazon,true,'Inclusive $2 gap');
  assert.equal(invoke('floorResult',sample(1718)).b.from,'sale','Larger gap keeps highest-source rule');
  assert.equal(invoke('floorResult',sample(1500)).b.from,'amazon','Higher Amazon still wins normally');
  assert.equal(invoke('floorResult',sample(8000,7800,item)).b.nearbyAmazon,true);
  assert.equal(invoke('floorResult',sample(8001,7801,item)).b.from,'sale','Higher price tier unaffected');
  assert.equal(invoke('floorResult',sample(1705,1517,{...product,'gamestop-price':1699})).b.from,'sale','Do not bypass GameStop minimum');
  for (const extra of [{pick:0},{manualMissing:true}])
    assert.equal(invoke('floorResult',{...sample(),...extra}).b.from,'sale');
  assert.equal(invoke('floorResult',{...sample(),typed:2500}).r.price,2500);
  for(const p of [{...item,'product-name':'Pokemon X','console-name':'Nintendo 3DS'},
    {...item,'product-name':'Pokemon Yellow','console-name':'GameBoy'},
    {...item,'product-name':'Madden NFL 17'}, {...item,'product-name':'Atari 5200 System'}])
    assert.notEqual(invoke('floorResult',sample(1705,1517,p)).b.nearbyAmazon,true,p['product-name']);
  for(const amazon of [{...sample().amazon,title:'Different Game'}, {...sample().amazon,error:'failed'},
    {...sample().amazon,incomplete:true}, {...sample().amazon,newReference:true,references:{used:null}},
    {...sample().amazon,renewedFallback:true,offers:[{price:2100,sub:'new'}]}])
    assert.notEqual(invoke('floorResult',{...sample(),amazon}).b.nearbyAmazon,true,'Only usable matching offers');
  const standard={...item,id:'200'}, variant={...item,id:'201','product-name':'Example Game [Limited Edition]',standardGame:standard};
  const v=cur(variant,{sales:{cib:[]},standardGame:sample(1705,1517,standard),
    amazon:{found:false,standard:sample(1705,1517,standard).amazon}});
  assert.equal(invoke('floorResult',v).r.price,1500,'Standard-game Amazon baseline uses the same preference');
});

test('LEGO DC Super Villains PS4 CIB rounds its winning $14.95 sale to $15', () => {
  const product = { ...item, 'product-name': 'LEGO DC Super Villains', 'cib-price': 1073, 'gamestop-price': 999 };
  const result = invoke('floorResult', cur(product, {
    sales: { cib: [{ title: 'LEGO DC Super Villains PS4 PlayStation 4 Complete - 1 Year Warranty EX Cond', price: 1495, date: '2026-07-13' }] },
    amazon: { found: true, title: 'LEGO DC Super-Villains - PlayStation 4', lowest: 1263, offers: [{ price: 1263 }] },
  }));
  assert.equal(result.b.basis, 1495);
  assert.equal(result.r.price, 1500);
});

test('final shelf prices over $80 through $500 round to the nearest $10 or $25 multiple with ties up', () => {
  for (const [price, expected] of [[7500, 7500], [8000, 8000], [8001, 8000], [8500, 9000],
    [9500, 10000], [10500, 11000], [12000, 12000], [12500, 12500], [12501, 12500],
    [13500, 14000], [14500, 15000], [15000, 15000], [16500, 17000], [17500, 17500],
    [19500, 20000], [22500, 22500], [24500, 25000], [50000, 50000]]) {
    assert.equal(invoke('floorShelfRound', price), expected);
  }
  const r = invoke('floorPrice', 14500, { referenceMin: 14500 });
  assert.equal(r.beforeShelfRound, 14500); assert.equal(r.price, 15000);
  assert.ok(invoke('floorMath', { from: 'sale', basis: 14500 }, r).includes('rounded to nearest $10 or $25 multiple: $150.00'));
});

test('above $500 rounds directly to $50 once, preserving threshold, ties and raw references', () => {
  for (const [basis, expected] of [[49999, 50000], [50000, 50000], [50001, 50000],
    [52100, 50000], [52499, 50000], [52500, 55000], [52501, 55000], [55000, 55000],
    [57499, 55000], [57500, 60000], [57600, 60000], [102499, 100000], [102500, 105000]]) {
    for (const opts of [{}, { gs: basis, referenceMin: basis }]) {
      const r = invoke('floorPrice', basis, opts);
      assert.equal(r.beforeShelfRound, basis);
      assert.equal(r.price, expected);
      const math = invoke('floorMath', { from: 'sale', basis }, r);
      assert.equal((math.match(/rounded/g) || []).length, basis === expected ? 0 : 1, math);
      if (basis > 50000 && basis !== expected) assert.ok(math.includes('rounded to nearest $50'), math);
    }
  }
  const premium = invoke('floorPrice', 47726, { premium: { phrase: 'Example', pct: 10 } });
  assert.equal(premium.beforeShelfRound, 52499); assert.equal(premium.price, 50000);
  const manual = invoke('floorPrice', 58217, { manualMissing: true });
  assert.equal(manual.ded, 6000); assert.equal(manual.beforeShelfRound, 52217); assert.equal(manual.price, 50000);
  const discounted = invoke('floorPrice', 60000, { premium: { phrase: 'Example', pct: -12.5 } });
  assert.equal(discounted.beforeShelfRound, 52500); assert.equal(discounted.price, 55000);
  const below = invoke('floorPrice', 55000, { manualMissing: true });
  assert.equal(below.beforeShelfRound, 49500); assert.equal(below.price, 50000);
  for (const extra of [{}, { pick: 0 }, { typed: 52499 }]) {
    assert.equal(invoke('floorResult', cur(item, { sales: { cib: [{ title: 'Example Game complete', price: 52499 }] }, ...extra })).r.price, 50000);
  }
});

test('clean shelf rounding follows premiums and manual deductions without replacing their rules', () => {
  const premium = invoke('floorPrice', 15000, { premium: { phrase: 'Example', pct: 10 } });
  assert.equal(premium.premiumBasis, 16500); assert.equal(premium.price, 17000);
  const manual = invoke('floorPrice', 16500, { manualMissing: true });
  assert.equal(manual.ded, 2000); assert.equal(manual.beforeShelfRound, 14500); assert.equal(manual.price, 15000);
  assert.equal(invoke('floorPrice', 14500, { manualMissing: true }).price, 12500);
  const discount = invoke('floorPrice', 15000, { premium: { phrase: 'Example', pct: -20 } });
  assert.equal(discount.price, 12000);
});

test('Terminator rounds its raw amount once, including market clamps and manual selections', () => {
  for (const [basis, expected] of [[40200, 40000], [40217, 40000], [40499, 40000], [40500, 41000],
    [40600, 41000], [42200, 42000], [42250, 42500], [42750, 43000]]) {
    for (const opts of [{}, { referenceMin: basis, gs: basis }]) {
      const r = invoke('floorPrice', basis, opts);
      assert.equal(r.full, basis);
      assert.equal(r.beforeShelfRound, basis);
      assert.equal(r.price, expected);
      const math = invoke('floorMath', { from: 'sale', basis }, r);
      assert.equal((math.match(/rounded/g) || []).length, 1, math);
      assert.ok(!math.includes('to $5'), math);
    }
  }
  const product = { ...item, 'product-name': 'Terminator', 'console-name': 'Sega CD' };
  for (const extra of [{}, { pick: 0 }, { typed: 40217 }]) {
    assert.equal(invoke('floorResult', cur(product, { sales: { cib: [{ title: 'Terminator Sega CD CIB + reg card', price: 40217 }] }, ...extra })).r.price, 40000);
  }
  const premium = invoke('floorPrice', 36561, { premium: { phrase: 'Example', pct: 10 } });
  assert.equal(premium.premiumBasis, 40217); assert.equal(premium.price, 40000);
  const manual = invoke('floorPrice', 40217, { manualMissing: true });
  assert.equal(manual.ded, 4000); assert.equal(manual.beforeShelfRound, 36217); assert.equal(manual.price, 36000);
  assert.equal(invoke('floorPrice', 8100, { manualMissing: true }).price, 7000);
});
test('toy category detection uses figure catalogs and leaves same-named games alone', () => {
  for (const [system, family] of [['Skylanders', 'skylanders'], ['Disney Infinity', 'infinity'], ['Amiibo', 'amiibo'], ['Lego Dimensions', 'dimensions'], ['Starlink', 'starlink']]) {
    assert.equal(invoke('floorToyFamily', { 'console-name': system }), family);
  }
  for (const name of ['Skylanders Giants', 'Disney Infinity', 'Animal Crossing Amiibo Festival', 'Lego Dimensions', 'Starlink Battle for Atlas']) {
    assert.equal(invoke('floorToyFamily', { 'product-name': name, 'console-name': 'Wii U' }), null);
  }
});

test('toy rounding uses the 2-to-15-to-5 ladder and amiibo always uses 5s', () => {
  for (const [price, expected] of [[50, 200], [299, 200], [300, 400], [799, 800], [1200, 1200], [1399, 1400],
    [1449, 1400], [1450, 1500], [1499, 1500], [1500, 1500], [1699, 1500], [1750, 2000], [8500, 8500], [40217, 40000]]) {
    assert.equal(invoke('floorToyRound', price, 'skylanders'), expected, String(price));
  }
  for (const [price, expected] of [[200, 500], [600, 500], [750, 1000], [1200, 1000], [1250, 1500], [8500, 8500]]) {
    assert.equal(invoke('floorToyRound', price, 'amiibo'), expected);
  }
});

test('without verified Amazon, common Skylanders and Infinity use loose averages for opened/CIB figures', () => {
  for (const system of ['Skylanders', 'Disney Infinity']) {
    const product = { ...item, 'product-name': 'Bash', 'console-name': system, 'loose-price': 320, 'cib-price': 1250, 'new-price': 1800, 'gamestop-price': 3000 };
    for (const [condition, expected] of [['loose', 400], ['cib', 400], ['new', 2000]]) {
      const r = invoke('floorResult', cur(product, { condition, toyGroup: 'common', manualMissing: true,
        sales: { [condition]: [{ title: 'Bash', price: 4000 }] }, amazon: { found: false } }));
      assert.equal(r.b.from, 'toyaverage'); assert.equal(r.r.price, expected); assert.equal(r.r.ded, 0); assert.equal(r.shitbox, null);
    }
  }
});

test('all figure lines merge opened/CIB sales into loose while preserving sealed and excluding empty boxes', () => {
  for (const system of ['Skylanders', 'Disney Infinity', 'Amiibo', 'Lego Dimensions', 'Starlink']) {
    const product = { 'product-name': 'Bash', 'console-name': system, 'loose-price': 1600, 'cib-price': 9000, 'new-price': 10000 };
    const duplicate = { title: 'Bash CIB', price: 2000, url: 'https://www.ebay.com/itm/123456789012' };
    const used = ['Bash Complete In Box Not Sealed', 'Bash with original box', 'Bash + original box', 'Bash and original packaging', 'Bash MIB', 'Bash brand new open box', 'Bash opened blister'];
    const sales = { loose: [duplicate], cib: [{ ...duplicate, url: duplicate.url + '?tracking=1' }, ...used.map(title => ({ title, price: 2500 })),
      { title: 'Bash original box only', price: 100000 }],
      new: [{ title: 'Bash CIB sealed', price: 8000 }, { title: 'Bash CIB', price: 3000 }] };
    const example = cur(product, { condition: 'cib', sales });
    const rows = invoke('floorSales', example);
    assert.equal(rows.filter(s => s.url?.includes('123456789012')).length, 1, system);
    for (const title of used) assert.equal(rows.find(s => s.title === title)?.odd, false, system + title);
    assert.ok(rows.find(s => s.title.includes('box only')).odd, system);
    assert.ok(!rows.some(s => s.title.includes('CIB sealed')), system);
    assert.equal(invoke('floorResult', example).r.price, 3000, system);
    assert.equal(invoke('floorResult', { ...example, condition: 'new' }).b.basis, 8000, system);
    const link = new URL(invoke('floorLinks', product, 'loose').ebay).searchParams.get('_nkw');
    assert.ok(!link.includes('-cib') && !link.includes('-complete'), system);
    context.example = example;
    run('floorCur = example; renderFloorPricer()');
    assert.match(element('#floorPricer').innerHTML, /data-floor-cond="loose"/);
    assert.match(element('#floorPricer').innerHTML, /data-floor-cond="new"/);
    assert.doesNotMatch(element('#floorPricer').innerHTML, /data-floor-cond="cib"/);
    assert.equal(run('floorCur.condition'), 'loose');
  }
  const game = cur(item, { sales: { loose: [{ title: 'Example Game', price: 1000 }], cib: [{ title: 'Example Game CIB', price: 3000 }] } });
  assert.equal(invoke('floorResult', game).b.basis, 3000, 'Game CIB remains separate');
});

test('accepting a CIB figure recheck updates condition even when the price stays the same', () => {
  const entry = { name: 'Bash', platform: 'Skylanders', condition: 'cib', manualMissing: true, price: 2000,
    recheck: { price: 2000, condition: 'loose', basis: 1800, from: 'sale' } };
  context.entry = entry;
  assert.equal(run('recheckChanged(entry)'), true);
  assert.match(run('recheckHtml(entry)'), /Loose/);
  assert.equal(run('useRecheck(entry)'), true);
  assert.equal(entry.condition, 'loose');
  assert.equal(entry.manualMissing, false);
});

test('uncommon figures use highest eligible sold evidence, preserving variant and outlier checks', () => {
  const product = { ...item, 'product-name': 'Bash', 'console-name': 'Skylanders', 'loose-price': 300, 'gamestop-price': 8000 };
  const r = invoke('floorResult', cur(product, { condition: 'loose', toyGroup: 'uncommon',
    sales: { loose: [{ title: 'Bash', price: 5000 }, { title: 'Bash Legendary', price: 9000 },
      ...[700, 800, 900, 1000].map((price) => ({ title: 'Bash', price }))] },
    amazon: { found: false } }));
  assert.equal(r.b.basis, 1000); assert.equal(r.r.price, 1000); assert.equal(r.b.from, 'sale');
  assert.ok(r.b.checks.some((s) => s.includes('outlier')));
});

test('verified Amazon switches common and uncommon figures to the normal three-source maximum', () => {
  for (const system of ['Skylanders', 'Disney Infinity']) {
    for (const toyGroup of ['common', 'uncommon']) {
      for (const [ebay, amazon, gs, expected, from] of [[2000, 3000, 2500, 3000, 'amazon'], [4000, 3000, 2500, 4000, 'sale'], [2000, 3000, 3500, 3500, 'gamestop']]) {
        const product = { ...item, 'product-name': 'Bash', 'console-name': system, 'loose-price': 600, 'gamestop-price': gs };
        const r = invoke('floorResult', cur(product, { condition: 'loose', toyGroup,
          sales: { loose: [{ title: 'Bash', price: ebay }] }, amazon: { found: true, offers: [{ price: 99900 }, { price: amazon }] } }));
        assert.equal(r.b.basis, expected); assert.equal(r.b.from, from); assert.equal(r.r.price, expected);
        assert.ok(r.b.checks.some((s) => s.includes('Verified Amazon offer')));
      }
    }
  }
});

test('wrong, unpriced, failed or missing Amazon matches retain the figure-only rule', () => {
  const product = { ...item, 'product-name': 'Bash', 'console-name': 'Skylanders', 'loose-price': 600, 'gamestop-price': 3000 };
  for (const amazon of [null, { found: false }, { found: true, offers: [] },
    { found: true, title: 'Bash Legendary', offers: [{ price: 5000 }] },
    { found: true, title: 'Bash 3-Pack', offers: [{ price: 5000 }] },
    { found: true, title: 'Bash French Version', offers: [{ price: 5000 }] },
    { found: true, title: '', offers: [{ price: 5000 }] },
    { found: true, offers: [{ price: 5000 }], error: 'Incomplete offer lookup' }]) {
    const r = invoke('floorResult', cur(product, { condition: 'loose', sales: { loose: [{ title: 'Bash', price: 2000 }] }, amazon }));
    assert.equal(r.b.from, 'toyaverage'); assert.equal(r.r.price, 600);
  }
});

test('figures wait for enabled Amazon checks before publishing either baseline', () => {
  const wasEnabled = run('amazonSet'); run('amazonSet = true');
  try {
    const product = { ...item, 'product-name': 'Bash', 'console-name': 'Skylanders', 'loose-price': 600 };
    for (const amazon of [null, { loading: true }, { found: true, loading: true, offers: [{ price: 3000 }] }]) {
      const r = invoke('floorResult', cur(product, { condition: 'loose', amazon, sales: { loose: [] } }));
      assert.equal(r.r, null); assert.equal(r.b.waiting, true);
    }
    assert.equal(invoke('floorResult', cur(product, { condition: 'loose', amazon: { found: false }, sales: { loose: [] } })).r.price, 600);
  } finally { run(`amazonSet = ${wasEnabled}`); }
});

test('Amazon figure baselines preserve rare minimums, premiums and toy rounding', () => {
  const rare = { ...item, 'product-name': 'Trigger Happy - Swap Force, Spring Time', 'console-name': 'Skylanders', 'new-price': 850 };
  const rareCur = cur(rare, { condition: 'new', sales: { new: [] }, amazon: { found: true, title: 'Springtime Trigger Happy', offers: [{ price: 1800 }] } });
  assert.equal(invoke('floorResult', rareCur).r.price, 2000);
  rareCur.amazon.offers = [{ price: 4299 }];
  assert.equal(invoke('floorResult', rareCur).r.price, 4500);
  const old = json('settings.floorPremiums');
  try {
    run('settings.floorPremiums = [{phrase:"Bash",pct:50}]');
    const p = { ...item, 'product-name': 'Bash', 'console-name': 'Skylanders', 'loose-price': 600 };
    const r = invoke('floorResult', cur(p, { condition: 'loose', sales: { loose: [] }, amazon: { found: true, offers: [{ price: 800 }] } }));
    assert.equal(r.b.basis, 800); assert.equal(r.r.price, 1200);
    run('settings.floorPremiums = [{phrase:"Bash",pct:-50}]');
    assert.equal(invoke('floorResult', cur(p, { condition: 'loose', sales: { loose: [] }, amazon: { found: true, offers: [{ price: 2000 }] } })).r.price, 1000);
  } finally { run(`settings.floorPremiums = ${JSON.stringify(old)}`); }
});

test('Skylanders and Infinity accept higher comparable sales while other categories stay strict', () => {
  for (const system of ['Skylanders', 'Disney Infinity', 'Amiibo', 'Lego Dimensions', 'Playstation 4']) {
    const relaxed = ['Skylanders', 'Disney Infinity'].includes(system);
    const product = { ...item, 'product-name': 'Example Figure', 'console-name': system, 'loose-price': 1500 };
    for (const prices of [[4000, 2000, 1900, 1800], [3200, 2600, 2000, 1900, 1800, 1700, 1600, 1500]]) {
      const example = cur(product, { condition: 'loose', sales: { loose: prices.map((price) => ({ title: system === 'Playstation 4' ? 'Example Figure Disc Only' : 'Example Figure', price })) } });
      const r = invoke('floorResult', example);
      const excluded = !relaxed && prices[0] === 4000;
      assert.equal(r.b.basis, excluded ? prices[1] : prices[0], system);
      assert.equal(!!invoke('floorSales', example)[0].outlier, excluded, system);
    }
  }
});

test('relaxed toy outliers require 3x the next sale and a 25 dollar gap with three lower matches', () => {
  for (const system of ['Skylanders', 'Disney Infinity']) {
    const product = { ...item, 'product-name': 'Example Figure', 'console-name': system, 'loose-price': 1500 };
    for (const [prices, excluded] of [
      [[29999, 10000, 9000, 8000], false], [[30000, 10000, 9000, 8000], true],
      [[3499, 1000, 900, 800], false], [[3500, 1000, 900, 800], true],
      [[3500, 1000, 900], false], [[5000, 1000, 900, 800], true],
    ]) {
      const example = cur(product, { condition: 'loose', sales: { loose: prices.map((price) => ({ title: 'Example Figure', price })) } });
      assert.equal(!!invoke('floorSales', example)[0].outlier, excluded, `${system}: ${prices}`);
    }
  }
});

test('looser toy outliers do not change common averages, rare minimums or identity filtering', () => {
  const product = { ...item, 'product-name': 'Bash', 'console-name': 'Skylanders', 'loose-price': 600 };
  const sales = { loose: [{ title: 'Bash', price: 1600 }, { title: 'Bash', price: 1000 }, { title: 'Bash', price: 900 },
    { title: 'Bash', price: 800 }, { title: 'Bash Legendary', price: 9999 }, { title: 'Bash bundle', price: 8000 }] };
  assert.equal(invoke('floorResult', cur(product, { condition: 'loose', sales })).r.price, 600);
  const uncommon = invoke('floorResult', cur(product, { condition: 'loose', toyGroup: 'uncommon', sales }));
  assert.equal(uncommon.b.basis, 1600); assert.equal(uncommon.r.price, 1500);
  assert.equal(invoke('floorResult', cur(product, { condition: 'loose', toyGroup: 'rare', sales })).r.price, 2000);
});

test('Legendary and staff-classified rare Skylanders have a $20 floor and retain higher rounded prices', () => {
  for (const [name, toyGroup] of [['Trigger Happy - Legendary', undefined], ['Bash', 'rare']]) {
    const product = { ...item, 'product-name': name, 'console-name': 'Skylanders' };
    for (const [price, expected] of [[700, 2000], [1900, 2000], [2000, 2000], [2400, 2500], [8500, 8500]]) {
      const r = invoke('floorResult', cur(product, { condition: 'loose', toyGroup, sales: { loose: [{ title: name, price }] } }));
      assert.equal(r.r.price, expected); assert.equal(r.r.ded, 0);
    }
    assert.equal(invoke('floorResult', cur(product, { condition: 'loose', toyGroup, typed: 1000 })).r.price, 2000);
  }
  const product = { ...item, 'product-name': 'Trigger Happy - Legendary', 'console-name': 'Skylanders' };
  assert.equal(invoke('floorToyGroup', { product, toyGroup: 'common' }), 'rare');
});

test('unknown toy rarity and missing required sources ask for review instead of a made-up baseline', () => {
  const product = { ...item, 'product-name': 'Bash', 'console-name': 'Skylanders', 'cib-price': 0 };
  const unknown = invoke('floorResult', cur(product));
  assert.equal(unknown.r, null); assert.ok(unknown.b.need.includes('Choose Common'));
  assert.equal(invoke('floorResult', cur({ ...product, 'loose-price': 0 }, { condition: 'loose', toyGroup: 'common' })).r, null);
  assert.equal(invoke('floorResult', cur(product, { toyGroup: 'uncommon', sales: { cib: [] } })).r, null);
});

test('the 15 dollar cutoff applies to ordinary figures, while special Skylanders take priority', () => {
  for (const system of ['Skylanders', 'Disney Infinity']) {
    for (const name of ['Bash', 'Bash - Crystal']) {
      for (const [market, group, price] of [[1499, 'common', 1500], [1500, 'uncommon', 3000], [1501, 'uncommon', 3000]]) {
        const product = { ...item, 'product-name': name, 'console-name': system, 'loose-price': market };
        const example = cur(product, { condition: 'loose', toyGroup: 'auto', sales: { loose: [{ title: `${name} figure`, price: 3000 }] } });
        const rare = system === 'Skylanders' && name.includes('Crystal');
        assert.equal(invoke('floorToyGroup', example), rare ? 'rare' : group);
        assert.equal(invoke('floorResult', example).r.price, rare ? 3000 : price);
      }
    }
  }
  const product = { ...item, 'product-name': 'Bash - Crystal', 'console-name': 'Skylanders', 'loose-price': 0, 'new-price': 2000 };
  assert.equal(invoke('floorToyGroup', { product, condition: 'loose' }), 'rare');
  assert.equal(invoke('floorToyGroup', { product: { ...product, 'product-name': 'Bash' }, condition: 'loose' }), 'review');
  assert.equal(invoke('floorToyGroup', { product, condition: 'new' }), 'rare');
  assert.equal(invoke('floorToyGroup', { product, condition: 'new', toyGroup: 'common' }), 'rare');
});

test('rare finishes keep the 20 minimum and named figure variants do not mix', () => {
  for (const name of ['Trigger Happy - Legendary', 'Eye Brawl - Giants, Purple, Metallic', 'Bash - Gold', 'Bash - Chase']) {
    const product = { ...item, 'product-name': name, 'console-name': 'Skylanders', 'loose-price': 500 };
    const r = invoke('floorResult', cur(product, { condition: 'loose', toyGroup: 'auto', sales: { loose: [{ title: `${name} Skylanders figure`, price: 700 }] } }));
    assert.equal(r.toyGroup, 'rare'); assert.equal(r.r.price, 2000);
  }
  const product = { ...item, 'product-name': 'Bash', 'console-name': 'Skylanders' };
  for (const title of ['Skylanders Bash Legendary', 'Bash Skylanders Metallic', 'Bash Series 2 Skylanders']) {
    assert.ok(invoke('floorListingMismatch', title, product));
  }
  assert.equal(invoke('floorListingMismatch', 'Bash Skylanders Figure', product), null);
  assert.equal(invoke('floorListingMismatch', 'Bash Legendary Skylanders Legendary figure', { ...product, 'product-name': 'Bash - Legendary' }), null);
  assert.equal(invoke('floorToyVariant', { ...product, 'product-name': 'Golden Queen - Imaginators' }).rare, false);
});

test('amiibo preserves configured premiums but uses its own rounding and no manual deductions', () => {
  const product = { ...item, 'product-name': 'Pokemon Pikachu', 'console-name': 'Amiibo', 'gamestop-price': 0 };
  const r = invoke('floorResult', cur(product, { manualMissing: true, sales: { cib: [{ title: 'Pokemon Pikachu', price: 1500 }] } }));
  assert.equal(r.premium.pct, 10); assert.equal(r.r.premiumBasis, 1650); assert.equal(r.r.price, 1500); assert.equal(r.r.ded, 0);
  assert.ok(invoke('floorMath', r.b, r.r).includes('toys-to-life $5 step'));
});

test('Mark stash flag follows the selected PriceCharting value while researching and on staff lists', () => {
  const p = { ...item, id: '123', 'product-name': 'Lunar 2 Eternal Blue Complete', 'console-name': 'Playstation',
    'loose-price': 9999, 'cib-price': '10001', 'new-price': 30000 };
  const warning = /Stash separately for Mark/;
  const render = (product, condition, typed, loading = false) => {
    context.stashCard = cur(product, { condition, typed, fullLoading: loading, sales: { [condition]: [] } });
    run('floorCur = stashCard; renderFloorPricer()');
    return element('#floorPricer').innerHTML;
  };
  const oldItems = run('floor.items'), oldDirty = run('floor.dirty'), oldCur = run('floorCur');
  try {
    assert.match(render(p, 'cib', null, true).split('floor-price-context')[0], warning);
    assert.doesNotMatch(render(p, 'loose', 15000), warning);
    assert.doesNotMatch(render({ ...p, 'cib-price': 10000 }, 'cib', 15000), warning);
    assert.doesNotMatch(render({ ...p, 'cib-price': null }, 'cib', 15000), warning);
    assert.match(render({ ...p, 'product-name': 'Halo Reach', 'console-name': 'Xbox 360' }, 'new', 9000), warning);
    assert.match(render(p, 'cib', 8500), warning);
    run('floor.items = []; addFloorItem()');
    assert.equal(run('floor.items[0].price'), 9000, 'ordinary $85 to $90 rounding still applies');
    run('floor.items = JSON.parse(JSON.stringify(floor.items)); renderFloorList()');
    assert.match(element('#floorBody').innerHTML, warning);
    context.window.print = () => {};
    run('printFloorList()');
    assert.match(element('#printArea').innerHTML, warning);
    run('printFloorLabels()');
    assert.doesNotMatch(element('#printArea').innerHTML, warning);
  } finally {
    context.stashPrevious = { oldItems, oldDirty, oldCur };
    run('floor.items = stashPrevious.oldItems; floor.dirty = stashPrevious.oldDirty; floorCur = stashPrevious.oldCur');
    delete context.window.print;
  }
});

test('figure group controls show the actual rule and carry the chosen group into the saved item', () => {
  const product = { ...item, id: '123', 'product-name': 'Bash', 'console-name': 'Skylanders', 'loose-price': 320 };
  context.toyControlCur = cur(product, { condition: 'loose', sales: { loose: [{ title: 'Bash', price: 900 }] } });
  run('floorCur = toyControlCur; renderFloorPricer();');
  assert.ok(element('#floorPricer').innerHTML.includes('Figure pricing group'));
  assert.ok(!element('#floorPricer').innerHTML.includes('Manual missing'));
  assert.ok(!element('#floorPricer').innerHTML.includes('The baseline is the highest'));
  invoke('onFloorPricerChange', { target: { dataset: { floorField: 'toyGroup' }, value: 'common' } });
  assert.equal(run('floorResult(floorCur).r.price'), 400);
  const oldItems = run('floor.items'), oldDirty = run('floor.dirty');
  run('floor.items = []; var toySavedRender = renderFloorList; renderFloorList = () => {};');
  try {
    run('addFloorItem();');
    const saved = json('floor.items[0]');
    assert.equal(saved.toyGroup, 'common'); assert.equal(saved.manualMissing, false); assert.equal(saved.price, 400);
    // This is the same persisted group supplied by the saved-list recheck.
    assert.equal(invoke('floorResult', { ...context.toyControlCur, toyGroup: saved.toyGroup }).r.price, 400);
    run('floor.items = []; floorCur = toyControlCur; floorCur.toyGroup = "auto"; addFloorItem();');
    const automatic = json('floor.items[0]');
    assert.equal(automatic.toyGroup, 'auto');
    assert.equal(invoke('floorToyGroup', { product: { ...product, 'loose-price': 1500 }, condition: 'loose', toyGroup: automatic.toyGroup }), 'uncommon');
  } finally {
    context.toyOldItems = oldItems; context.toyOldDirty = oldDirty;
    run('floor.items = toyOldItems; floor.dirty = toyOldDirty; renderFloorList = toySavedRender; floorCur = null;');
  }
});

test('Seller Hub keeps PS1 and PS2 subtitles and the US sold window across daylight saving', () => {
  for (const [name, system, query] of [
    ['Prince of Persia: The Sands of Time','Playstation 2','Prince of Persia Sands of Time PS2'],
    ['Blood Omen: Legacy of Kain','Playstation','Blood Omen Legacy of Kain PS1']
  ]) {
    const url = new URL(invoke('floorResearchUrl', {'product-name':name,'console-name':system},Date.parse('2026-12-27T14:00:00Z')));
    assert.equal(url.pathname,'/sh/research');
    assert.equal(url.searchParams.get('keywords'),query);
    assert.equal(url.searchParams.get('tabName'),'SOLD');
    assert.equal(url.searchParams.get('startDate'),'1790578800000');
    assert.equal(url.searchParams.get('endDate'),'1798358400000');
  }
});
test('CompSniper preserves sold amounts, grouped averages and unknown shipping without trusting offer or image URLs', () => {
  const usd = amount => ({amount,currency:'USD'});
  const single = {title:'Kingdom Hearts PS2 Black Label SquareSoft CIB',itemId:'206687976733',
    soldUnits:1,recordType:'single_unit_listing',averageSoldPrice:usd('60.00'),soldPrice:usd('60.00'),
    totalSales:usd('60.00'),averageShipping:usd('6.85'),lastSoldDate:'2026-11-27',price:'69.99',
    imageUrl:'https://i.ebayimg.com/00/s/test/$_57.JPG?set_id=123'};
  const grouped = {...single,title:'Ratchet Deadlocked PS2',itemId:'356524439975',soldUnits:4,
    recordType:'listing_aggregate',averageSoldPrice:usd('41.57'),totalSales:usd('166.26'),
    soldPrice:null,averageShipping:null,imageUrl:'https://i.ebayimg.com.example.org/1'};
  const read = (...results) => invoke('compRows',{source:'ebay_sold_history',displayCurrency:'USD',results});
  const [a,b] = read(single,grouped,single);
  assert.equal(a.price,6000);
  assert.equal(a.shipping,685);
  assert.equal(a.photo,single.imageUrl);
  assert.equal(b.photo,undefined);
  assert.equal(b.count,4);
  assert.equal(b.price,4157);
  assert.equal(b.shipping,null);
  assert.equal(b.inconsistent,false);
  assert.equal(read(single,single).length,1);
  for (const patch of [{title:null},{soldPrice:usd('69.99')},{lastSoldDate:'2026-02-30'},
    {soldUnits:2},{itemId:'invalid'},{totalSales:{currency:'CAD',amount:'60.00'}}])
    assert.equal(read({...single,...patch}).length,0);
  const html = invoke('compDetails',{description:'<img onerror=alert()>',images:['javascript:alert(1)',single.imageUrl]});
  assert.ok(!html.includes('<img') && !html.includes('javascript:') && html.includes('Photo 1'));
  assert.ok(invoke('floorSaleListingMismatch',{title:'Ratchet : Deadlocked Official Prima Strategy Guide PS2 DVD Included Clank',directEbay:true},
    {'product-name':'Ratchet Deadlocked','console-name':'Playstation 2'}));
});
test('Seller Hub separates grouped averages, escapes titles and rejects unrelated links or inconsistent totals', () => {
  const row = (href, ...cells) => invoke('floorResearchRow',href,'Prince <img>',[...cells,'–','Nov 22, 2026']);
  const link = 'https://www.ebay.com/itm/356315172427';
  const avg = row(link,'$34.16Fixed price','$0.00100% Free shipping','3','$102.48');
  const one = row(link,'$15.00 Fixed price','$6.13','1','$15.00');
  const html = invoke('floorResearchResults',[avg,one]);
  assert.ok(html.includes('Average of 3 sold') && html.includes('$21.13 shipped') && !html.includes('<img>'));
  assert.equal(row('https://example.com/itm/356315172427','$15.00','$6.13','1','$15.00'),null);
  assert.equal(row(link,'$15.00','$6.13','1','$12.00'),null);
  assert.equal(row(link,'$15.00','–','1','$15.00').shipping,null);
});
test('Seller Hub fallback keeps valid item links but never quotes a range or conflicting average as shipped', () => {
  const id='356315172427';
  for (const name of ['Halo 3 Xbox 360','Returnal PS5','Gran Turismo 6 PS3']) {
    const href='https://ebay.com/itm/'+name.replace(/ /g,'-')+'/'+id+'/?hash=example';
    const read=(changes={},date='Feb 29, 2024',url=href)=>invoke('floorResearchRow',url,name,
      Object.assign(['$39.95Fixed price','$5.00','1','$39.95','–',date],changes));
    const show=r=>invoke('floorResearchResults',[r]);
    assert.equal(read().id,id);
    assert.ok(show(read()).includes('$44.95 shipped'));
    for (const date of ['Feb 29, 2025','Nov 31, 2026','Foo 12, 2026']) assert.equal(read({},date),null);
    for (const bad of [href.replace('ebay.com','ebay.com.example.org'),href.replace(id,'invalid'),
      href.replace('/itm/','/itm/other/')]) assert.equal(read({},undefined,bad),null);
    for (const range of ['$39.95 – $49.95','$39.95 to 49.95','$39.95$49.95']) {
      assert.equal(read({0:range}),null);
      assert.ok(show(read({1:range})).includes('unknown shipping'));
    }
    const grouped={0:'$19.99',1:'$0.00100% Free shipping',2:'5'};
    assert.ok(show(read({...grouped,3:'$99.97'})).includes('Average of 5 sold · $19.99 shipped'));
    const conflict=show(read({...grouped,3:'$400.00'}));
    assert.ok(conflict.includes('Check total') && !conflict.includes('shipped'));
  }
});
test('CSV handles BOM, CRLF, embedded commas/newlines and escaped quotes', () => {
  const r = invoke('fulcrumCsv', '\uFEFFa,b\r\n"Game, \"\"Deluxe\"\"\nEdition",00123\r\n');
  assert.equal(r.rows[0].a, 'Game, "Deluxe"\nEdition'); assert.equal(r.rows[0].b, '00123');
});
test('CSV rejects malformed quoting, duplicate headers and broken rows', () => {
  for (const s of ['a,b\n"broken,1', 'a,a\n1,2', 'a,b\n1,2,3', 'a,b\n"x"bad,2']) assert.throws(() => invoke('fulcrumCsv', s));
});
test('imports reject duplicate stock codes and transaction numbers', () => {
  const row = '001,Example Game,Playstation 4,game,completeInBox,,1,20,15,19.99,25';
  assert.throws(() => invoke('fulcrumImport', `${stockHeader}\n${row}\n${row}`));
  assert.throws(() => invoke('fulcrumImport', `${txHeader}\n1,2026-10-01 12:00:00,Sale,20,1\n1,2026-10-01 12:00:00,Sale,20,1`));
});
test('evidence excludes trades, voids, zero subtotals and unverified headers', () => {
  const rows = [
    '1,2026-10-01 12:00:00,Sale,sale,Example Game,Playstation 4,game,completeInBox,,2,30',
    '2,2026-10-01 12:00:00,,trade,Example Game,Playstation 4,game,completeInBox,,1,0',
    '3,2026-10-01 12:00:00,,sale,Example Game,Playstation 4,game,completeInBox,,1,0',
    '4,2026-10-01 12:00:00,Sale,sale,Example Game,Playstation 4,game,completeInBox,,1,0',
    '5,2026-10-01 12:00:00,Sale,sale,Example Game,Playstation 4,game,completeInBox,,1,90',
    '6,2026-10-01 12:00:00,Return,return,Example Game,Playstation 4,game,completeInBox,,1,-20',
  ];
  context.testData = { stock: [], sales: invoke('fulcrumImport', `${lineHeader}\n${rows.join('\n')}`).rows,
    transactions: invoke('fulcrumImport', `${txHeader}\n1,2026-10-01 12:00:00,Sale,30,1\n2,2026-10-01 12:00:00,,0,1\n3,2026-10-01 12:00:00,,0,1\n4,2026-10-01 12:00:00,Sale,0,1\n6,2026-10-01 12:00:00,Return,-20,1`).rows };
  const r = json('(() => { const d = fulcrumEvidence(testData), g = [...d.groups.values()][0]; return { sales: g.sales, returns: g.returns, unmatched: d.unmatched }; })()');
  assert.equal(r.sales.length, 1); assert.equal(r.sales[0].price, 1500); assert.equal(r.sales[0].qty, 2);
  assert.equal(r.returns, 1); assert.equal(r.unmatched, 1);
});
test('quantity-weighted median and exact edition/region/manual matching', () => {
  assert.equal(invoke('fulcrumMedian', [{ price: 1500, qty: 3 }, { price: 3000, qty: 1 }]), 1500);
  const key = invoke('fulcrumKey', 'Pokemon Red', 'GameBoy', 'cib', false);
  assert.equal(key, invoke('fulcrumKey', 'Pokémon Red', 'GameBoy', 'cib', false));
  for (const [name, sys, manual] of [['Pokemon Red [Japan]', 'GameBoy', false], ['Pokemon Red', 'PAL GameBoy', false], ['Pokemon Red', 'GameBoy', true]]) {
    assert.notEqual(key, invoke('fulcrumKey', name, sys, 'cib', manual));
  }
  assert.equal(invoke('fulcrumGroupKey', { item_type: 'game', condition: 'cartWithManual' }), null);
});
test('transaction import discards customer and payment columns', () => {
  const r = invoke('fulcrumImport', `${txHeader},customer,paid_card\n1,2026-10-01 12:00:00,Sale,20,1,Private Person,20`);
  assert.equal('customer' in r.rows[0], false); assert.equal('paid_card' in r.rows[0], false);
});
test('unloaded sales remain missing instead of appearing as zero sales', () => {
  context.stockOnly = invoke('fulcrumImport', `${stockHeader}\n001,Example Game,Playstation 4,game,completeInBox,,1,40,15,19.99,25`).rows;
  run('Object.assign(fulcrum, { stock: stockOnly, sales: null, transactions: null }); fulcrumData = fulcrumEvidence(); renderFulcrum();');
  assert.ok(element('#fulcrumReview').innerHTML.includes('Not loaded'));
  assert.ok(invoke('fulcrumReference', cur(), 2000).includes('Sales line items not loaded'));
  run('clearFulcrum();');
  assert.equal(run('fulcrumData'), null);
});
test('review-title click keeps search open through document event bubbling', () => {
  run('Object.assign(fulcrum, { stock: stockOnly }); fulcrumData = fulcrumEvidence(); wireFloor();');
  const key = invoke('fulcrumKey', 'Example Game', 'Playstation 4', 'cib', false);
  const button = { dataset: { fulcrumKey: key } };
  const event = { target: { closest(selector) { return selector.includes('[data-fulcrum-key]') ? button : null; } } };
  run('const originalPcSearch = PC.search; PC.search = () => new Promise(() => {});');
  element('#fulcrumReview').listeners.click(event);
  const startedSeq = run('floorSearch.seq');
  for (const entry of context.document.listeners) if (entry.type === 'click') entry.handler(event);
  assert.equal(element('#floorScan').value, 'Example Game Playstation 4');
  assert.equal(element('#floorResults').hidden, false);
  assert.equal(run('floorSearch.loading'), true);
  assert.equal(run('floorSearch.seq'), startedSeq);
  // Ordinary outside clicks must still dismiss the search results.
  for (const entry of context.document.listeners) if (entry.type === 'click') entry.handler({ target: { closest: () => null } });
  assert.equal(element('#floorResults').hidden, true);
  run('PC.search = originalPcSearch; clearFulcrum();');
});

const exportPaths = process.argv.slice(2);
if (exportPaths.length) {
  assert.equal(exportPaths.length, 3, 'Supply stock, sales line items, and transactions exports');
  for (const p of exportPaths) { const parsed = invoke('fulcrumImport', fs.readFileSync(p, 'utf8')); context[parsed.kind] = parsed.rows; }
  run('Object.assign(fulcrum, { stock, sales, transactions }); fulcrumData = fulcrumEvidence(); renderFulcrum();');
  const summary = json(`(() => {
    const groups = [...fulcrumData.groups.values()];
    return { stockRows: stock.length, lineRows: sales.length, transactionRows: transactions.length,
      eligibleGameUnitsSold: groups.reduce((n, g) => n + g.sales.reduce((s, r) => s + r.qty, 0), 0),
      unmatchedHeaders: fulcrumData.unmatched, excludedLines: fulcrumData.excluded,
      soldFrom: fulcrumData.from, soldTo: fulcrumData.to };
  })()`);
  console.log('Export analysis:', JSON.stringify(summary));
  console.log(element('#fulcrumReview').innerHTML.match(/<p[^>]*>(.*?)<\/p>/)?.[1]);
  assert.equal(summary.unmatchedHeaders, 0);
  assert.ok(summary.eligibleGameUnitsSold > 0);
  test('actual exports import, reconcile headers, and render the review queue', () => {});
}
console.log(`${checks} checks passed.`);

async function testAiListingReview() {
  const item = { product: {id:'123','product-name':'Twisted Metal 4','console-name':'Playstation','cib-price':2373},
    condition:'cib', quickPricingEnabled:true, sales:{cib:[
      {title:'Twisted Metal 4 PS1 CIB incl Sweet Tooth diecast',price:5270},
      {title:'Twisted Metal 4 PS1 CIB',price:3999}]},
    amazon:{found:true,title:'Twisted Metal 4 PS1',offers:[{price:4951,sub:'very_good'}]} };
  context.aiItem = item;
  const regular = run('floorResult(aiItem)');
  const requests = [];
  context.reviewApi = async (_, {body}) => {
    requests.push(body);
    assert.ok(body.listings.every(row => Object.keys(row).every(k => ['source','title','reconsider'].includes(k))));
    const index = body.listings.findIndex(row => row.title.includes('diecast'));
    const restored = body.listings.flatMap((row, i) => row.reconsider && row.title.includes('TM4')
      ? [{index:i, quote:'TM4'}] : []);
    return {excluded:index < 0 ? [] : [{index,reason:'Extra bundle items',quote:'Sweet Tooth diecast'}], restored};
  };
  run('floorAiSet = true; const savedApi = api; api = reviewApi');
  try {
    assert.equal(run('floorResult(aiItem).r.price'), regular.r.price);
    const fullReview = run('runFloorAi(aiItem)');
    assert.equal(run('floorResult(aiItem).r'), null, 'hold the shelf price until title decisions arrive');
    await fullReview;
    assert.equal(run('floorSales(aiItem)[0].odd'), true);
    assert.match(run('floorSales(aiItem)[0].mismatch'), /Sweet Tooth diecast/);
    assert.equal(run('floorResult(aiItem).b.from'), 'amazon');
    assert.equal(run('floorResult(aiItem).r.price'), 5000, 'matching Amazon still sets the store price after a rejection');
    await run('runFloorAi(aiItem)');
    assert.equal(requests.length, 1);
    const restored = {title:'TM4 PS1 CIB',price:6995,url:'https://www.ebay.com/itm/123456789001'};
    item.sales.cib.push(restored, {title:'TM4 Sega Saturn CIB',price:7000}, {title:'TM4 PS1 PAL CIB',price:7001},
      {title:'TM4 PS1 CIB',price:19999});
    await run('runFloorAi(aiItem)');
    assert.deepEqual(Array.from(requests[1].listings, r => r.title), ['TM4 PS1 CIB'], 'only recoverable price-relevant exclusions consume review slots');
    assert.equal(run('floorResult(aiItem).r.price'), 7000);
    assert.match(run('floorResult(aiItem).b.checks.join(" ")'), /AI recovered.*TM4/);
    const page = {id:'123456789001', title:restored.title, state:'sold', price:6995};
    const recoveredSale = run('floorResult(aiItem).b.sale');
    assert.equal(invoke('floorEbayResult',recoveredSale,item.product,page,'cib').state, 'sold');
    assert.equal(invoke('floorEbayResult',recoveredSale,item.product,{...page,title:'Different Game'},'cib').state, 'mismatch');
    assert.equal(invoke('floorEbayResult',recoveredSale,item.product,{...page,price:5995},'cib').state, 'price');
    item.ebayChecks = {results:{'123456789001':{state:'ended',confirmedUnsold:true}}};
    assert.equal(run('floorResult(aiItem).r.price'), 5000, 'ended status still wins over an AI title match');
    delete item.ebayChecks;
    restored.title = 'TM4 Xbox CIB';
    assert.equal(run('floorResult(aiItem).r.price'), 5000, 'title changes invalidate recovery');
    item.sales.cib[0].title = 'Twisted Metal 4 PlayStation CIB';
    assert.equal(run('floorSales(aiItem).find(s => s.price === 5270).odd'), false, 'replacement title cannot inherit the rejection');
    item.product['cib-price'] = 1000;
    item.quickSales = {sales:{cib:[{title:'Twisted Metal 4 PS1 CIB',price:1599}, {title:'TM4 PS1 CIB',price:2199}]}};
    const quickReview = run('runFloorAi(aiItem)');
    assert.equal(run('floorResult(aiItem).r'), null, 'the quick price also waits for the review');
    await quickReview;
    assert.equal(run('floorResult(aiItem).b.from'), 'pcsale');
    assert.equal(run('floorResult(aiItem).r.price'), 2000, 'restored quick sale uses ordinary store rounding');
    item.product['cib-price'] = 2373;
    item.sales.cib = [{title:'Twisted Metal 4 PS1 PlayStation 1 + Reg Card Complete - 1 Year Warranty EX Cond',
      price:6995,url:'https://www.ebay.com/itm/123456789002'}];
    item.targetedEbay = {running:true};
    item.ebayChecks = {results:{'123456789002':{state:'pending'}}};
    assert.equal(run('floorResult(aiItem).r'), null, 'the original sale check can still change the price');
    // A quantity on the original item needs a matching sold-search card.
    const directCard = { ...item.sales.cib[0], id:'123456789002', conditionText:'Excellent - Refurbished',
      date:new Date().toISOString().slice(0,10), state:'sold', shipping:0 };
    item.directEbay = {result:{state:'ready',sales:[directCard]}};
    item.ebayChecks.results[directCard.id] = invoke('floorEbayResult', run('floorSales(aiItem)[0]'), item.product,
      {...directCard, state:'multi-sold', unitsSold:2}, 'cib');
    item.targetedEbay.running = false;
    assert.equal(run('floorResult(aiItem).b.multiSoldReview'), true);
    assert.equal(run('floorResult(aiItem).r.price'), 7000, 'the matched $69.95 sale rounds to $70');
    delete item.aiReviews;
    run("api = async () => { throw new Error('AI timed out'); }");
    await run('runFloorAi(aiItem)');
    assert.equal(run('floorResult(aiItem).b.aiUnavailable'), true);
    assert.equal(run('floorResult(aiItem).r.price'), 7000, 'a failed title check releases the rule-based price');
    delete item.directEbay;

    // An extended title can be printed on the original cover. Verify only
    // the highest recoverable leader, keeping console bundles out.
    const brain = { 'product-name':'Brain Age', 'console-name':'Nintendo DS', id:'3998',
      'cib-price':644, 'new-price':1000 };
    const ambiguous = {title:'Brain Age Train Your Brain in Minutes a Day Nintendo DS 2006 New Factory Sealed',
      url:'https://www.ebay.com/itm/377170786596',price:2999};
    const makeScan = () => ({product:brain,condition:'new',quickPricingEnabled:true,quickSales:{sales:{new:[
      {title:'2007 Nintendo DS Lite Crimson/Black Factory Sealed Brain Age Flash Focus Bundle',price:49900,url:'https://www.ebay.com/itm/100000000001'},
      ambiguous,
      {title:'SEALED Brain Age (Nintendo DS, 2005) 3DS BRAND NEW',price:1801},
      {title:'Nintendo DS Brain Age Game New Sealed',price:1499},
    ],cib:[]}}});
    const imageCalls = [];
    const confirmed = {photo:'consistent',photosRead:true,observation:'ESRB E, Nintendo DS, Brain Age, Train Your Brain in Minutes a Day!'};
    let reply = confirmed;
    context.photoApi = async (route,{body}) => {
      if (route === 'floor/ai-price') return {excluded:[]};
      imageCalls.push([route,body.item,body.retryPhoto,body.titlePhoto]);
      return typeof reply === 'function' ? reply(body) : reply;
    };
    run('api = photoApi');
    const checkPhotos = async (scan = makeScan()) => {
      imageCalls.length = 0;
      context.testPhoto = scan;
      await run('runFloorAi(testPhoto)');
      return run('floorQuickSales(testPhoto)');
    };
    const original = {id:'377170786596',state:'sold',title:ambiguous.title,price:2999,conditionText:'Brand New',photos:['example']};
    context.window.P2WEbayHelper = {checkTargeted:async () => original};
    const checked = await checkPhotos();
    assert.deepEqual(imageCalls,[['floor/ai-sale',original.id,false,true]]);
    assert.ok(checked[0].odd && checked[1].titlePhoto.confirmed && !checked[1].outlier);
    assert.equal(run('floorResult(testPhoto).r.price'),3000);
    assert.match(run('floorQuickSalesHtml(testPhoto, floorResult(testPhoto).b)'),/Title confirmed by photos/);
    await run('runFloorAi(testPhoto)');
    assert.equal(imageCalls.length,1,'redraw does not review the same item again');
    const lower = {title:'Brain Age 1 (Nintendo DS, 2006) Brand New Sealed',price:1499};
    context.testPhoto.quickSales.sales.new.push(lower);
    assert.ok(run('floorQuickSales(testPhoto)[1].outlier'),'verified sale and photos cannot override the isolated gap');
    assert.equal(run('floorResult(testPhoto).r.price'),2000);
    const isolated = makeScan();
    isolated.quickSales.sales.new.push(lower);
    await checkPhotos(isolated);
    assert.equal(imageCalls.length,0,'skip original photos for isolated prices');
    context.window.P2WEbayHelper = {checkTargeted:async () => ({...original,state:'ended'})};
    assert.equal((await checkPhotos())[1].odd,true);
    assert.equal(imageCalls.length,0,'ended originals cannot be recovered by a photo');
    context.AbortController = AbortController;
    let pendingRead;
    context.window.P2WEbayHelper = {checkTargeted:(_, signal) => new Promise(resolve => {
      pendingRead = signal;
      signal.addEventListener('abort',() => resolve(original), {once:true});
    })};
    const cancelled = checkPhotos();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(pendingRead.aborted,false);
    run('cancelFloorTitlePhotos(testPhoto)');
    assert.ok(pendingRead.aborted);
    assert.equal((await cancelled)[1].odd,true);
    assert.equal(imageCalls.length,0,'abandoned reads do not start paid photo checks');
    delete context.AbortController;
    delete context.window.P2WEbayHelper;
    const noProof = await checkPhotos();
    context.testPhoto.quickSales.sales.new.push(lower);
    assert.ok(noProof[1].titlePhoto.confirmed && run('floorQuickSales(testPhoto)[1].outlier'),'photo alone cannot verify isolated price');
    assert.equal(run('floorResult(testPhoto).r.price'),2000);
    reply = body => body.retryPhoto ? confirmed : {photo:'unclear',photosRead:false};
    const ordinary = makeScan();
    assert.equal((await checkPhotos(ordinary))[1].odd,false);
    assert.deepEqual(imageCalls.map(row => row[2]),[false,true]);
    assert.equal(run('floorResult(testPhoto).r.price'),3000);
    for (const [response, attempts] of [[{...confirmed,photo:'mismatch'},1],[{...confirmed,photosRead:false},2],
      [{...confirmed,observation:' '},2],[{...confirmed,descriptionConflict:'Game missing'},1]]) {
      reply = response;
      assert.equal((await checkPhotos())[1].odd,true);
      assert.equal(imageCalls.length,attempts);
    }
    reply = confirmed;
    const full = {product:{'product-name':'Spyro: Year of the Dragon','console-name':'Playstation','cib-price':2500},
      condition:'cib', quickPricingEnabled:true, sales:{cib:[
        {title:'Spyro 3: Year of the Dragon PS1 Complete',price:3500,url:'https://www.ebay.com/itm/100000000002'},
        {title:'Spyro: Year of the Dragon PS1 Complete',price:2500}]}};
    context.testPhoto = full;
    await run('runFloorAi(testPhoto)');
    assert.ok(run('floorSales(testPhoto)[0].titlePhoto.confirmed'));
    assert.equal(run('floorSales(testPhoto)[0].verification?.state'),undefined,'a title match never marks the sale sold');
    full.ebayChecks = {results:{'100000000002':{state:'ended',confirmedUnsold:true}}};
    assert.ok(run('floorSales(testPhoto)[0].odd'));
    console.log('PASS original title photos, retry, sale confirmation and separate price checks');

    const boxed = [
      {title:"NINTENDO DS Sesame Street Cookie's Counting Carnival Video Game Original Box",price:1299},
      {title:"Sesame Street: Cookie's Counting Carnival & Elmos A-To-Zoo Adv (With Stylus) DS",price:1159},
      {title:"Sesame Street: Cookie's Counting Carnival - The Videogame (Nintendo DS, 2010)",price:1000},
    ];
    context.boxItem = {product:{id:'30339','product-name':"Sesame Street: Cookie's Counting Carnival",
      'console-name':'Nintendo DS','cib-price':676},condition:'cib',quickPricingEnabled:true,quickSales:{sales:{cib:boxed}}};
    context.boxReview = async (_, {body}) => {
      const index = body.listings.findIndex(row => row.title === boxed[0].title);
      assert.ok(index >= 0);
      return {excluded:[{index,reason:'Accessory or packaging only',quote:'Original Box'}]};
    };
    run('api = boxReview');
    await run('runFloorAi(boxItem)');
    assert.ok(run('Object.values(boxItem.aiReviews).some(s => s.checked.size && !s.failed)'));
    assert.equal(run('floorQuickBasis(boxItem).basis'),1299);
    assert.equal(run('floorResult(boxItem).r.price'),1500);
    assert.match(run('floorQuickSales(boxItem)[1].exclusion'),/Multiple-game/);
    const included = (title, quote='Original Box', condition='cib') =>
      invoke('floorAiIncludedPackaging',condition,{source:'Sale',title},'Accessory or packaging only',quote);
    assert.ok(included('Halo 3 Xbox 360 Disc With Original Case','Original Case'));
    for (const suffix of [' Only',' Empty',' No Cartridge',' Game Not Included',' Missing Disc',' Replacement'])
      assert.equal(included(boxed[0].title + suffix),false,suffix);
    assert.equal(included('Halo 3 Xbox 360 Original Box'),false);
    assert.equal(included(boxed[0].title,'Original Box','loose'),false);
    assert.equal(included(boxed[0].title,'Original Box','new'),false);

    const lego = { 'product-name':'LEGO Lord Of The Rings', 'console-name':'Nintendo DS', id:'33241',
      'cib-price':995, 'new-price':1275 };
    const sealed = [
      {title:'LEGO The Lord of the Rings (Nintendo DS, 2012) New Factory Sealed WB Games OOP',price:2994},
      {title:'Lego The Lord Of the Rings (Nintendo DS, 2009) Brand New Sealed',price:2499},
      {title:'LEGO Lord of the Rings NDS (Brand New Factory Sealed US Version)',price:1849},
      {title:'LEGO Lord Of The Rings Nintendo DS Game NEW Sealed WB Games E Everyone',price:1800},
      {title:'LEGO Lord Of The Rings Nintendo DS Factory Sealed',price:1650},
    ];
    context.yearItem = {product:lego,condition:'new',quickPricingEnabled:true,quickSales:{sales:{new:sealed,cib:[]}}};
    context.yearReview = async (_, {body}) => {
      const index = body.listings.findIndex(row => row.title === sealed[1].title);
      assert.ok(index >= 0);
      return {excluded:[{index,reason:'Different edition',quote:'(Nintendo DS, 2009)'}]};
    };
    run('api = yearReview');
    await run('runFloorAi(yearItem)');
    assert.ok(run('Object.values(yearItem.aiReviews).some(s => s.checked.size && !s.failed)'));
    assert.deepEqual(Array.from(run('floorQuickSales(yearItem)').filter(s=>!s.odd && !s.outlier),s=>s.price).slice(0,2),[2994,2499]);
    assert.equal(run('floorResult(yearItem).r.price'),3000);
    const ignored = (product, title, quote, reason='Different edition') =>
      invoke('floorAiCatalogYearOnly',product,{source:'Sale',title},reason,quote);
    const other = {'product-name':"Uncharted Drake's Fortune",'console-name':'Playstation 3'};
    assert.equal(ignored(other,'Uncharted (Sony PlayStation 3, 2008) Sealed','2008'),true);
    assert.equal(ignored(lego,'LEGO (Nintendo 3DS, 2009)','(Nintendo 3DS, 2009)'),false);
    assert.equal(ignored(lego,'LEGO (Nintendo DS, 2009) Deluxe Edition','Deluxe Edition'),false);
    assert.equal(ignored(lego,sealed[1].title,'(Nintendo DS, 2009)','Different region'),false);
    assert.equal(ignored({...lego,'product-name':'FIFA 2012'},'FIFA (Nintendo DS, 2009)','2009'),false);

    for (const [platform, system, name, numbered] of [
      ['Playstation', 'PS1', 'Spyro: Year of the Dragon', 'Spyro 3: Year of the Dragon'],
      ['Nintendo DS', 'Nintendo DS', 'Phoenix Wright Ace Attorney Trials and Tribulations', 'Phoenix Wright Ace Attorney III: Trials and Tribulations'],
    ]) {
      const title = numbered + ' ' + system + ' Complete';
      const aliasItem = {product:{'product-name':name,'console-name':platform,'cib-price':2500}, condition:'cib', quickPricingEnabled:true,
        sales:{cib:[{title:name + ' ' + system + ' Complete',price:2500},{title,price:3500},
          {title:title + ' + extra game bundle',price:3600}]}};
      context.aliasItem = aliasItem;
      assert.ok(run('floorSales(aliasItem).find(s => s.price === 3500).odd'), 'number alone cannot confirm an alias');
      for (const quote of [system, numbered]) {
        delete aliasItem.aiReviews;
        context.aliasReview = async (_, {body}) => {
          const index = body.listings.findIndex(r => r.title === title && r.reconsider?.includes('known alias'));
          assert.ok(index >= 0, title);
          assert.ok(body.listings[index].reconsider.length <= 120);
          assert.ok(!body.listings.some(r => r.title.includes('extra game bundle')));
          return {excluded:[],restored:[{index,quote}]};
        };
        run('api = aliasReview');
        await run('runFloorAi(aliasItem)');
        assert.equal(run('floorSales(aliasItem).find(s => s.price === 3500).odd'), quote !== numbered, title + ' / ' + quote);
        assert.ok(run('floorSales(aliasItem).find(s => s.price === 3600).odd'));
      }
      assert.ok(invoke('floorListingMismatch',numbered + ' Revenge ' + system,aliasItem.product,'',true));
      assert.ok(invoke('floorListingMismatch',numbered + ' ' + system,
        {...aliasItem.product,'product-name':name+' [Collector\'s Edition]'},'',true));
    }
    assert.equal(invoke('floorNumberedSubtitle','Spyro 2: Ripto’s Rage PS1',{'product-name':'Spyro: Year of the Dragon'}),null);
    assert.equal(invoke('floorNumberedSubtitle','Final Fantasy VIII PS1',{'product-name':'Final Fantasy VII'}),null);
  } finally {
    run('api = savedApi; floorAiSet = false');
  }
  console.log('PASS AI reviews listings and the store rules set both researched and quick prices');
}
testAiListingReview().catch(error => { console.error(error); process.exitCode = 1; });

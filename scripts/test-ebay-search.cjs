'use strict';
const fs = require('node:fs'), vm = require('node:vm'), assert = require('node:assert/strict');
const reader = vm.createContext({ URL, Date });
vm.runInContext(fs.readFileSync('trade-in/browser-helper/ebay-search-reader.js', 'utf8'), reader);
const invoke = (ctx, name, ...args) => { ctx.args = args; return vm.runInContext(`${name}(...args)`, ctx); };
// Values/markup roles observed on live eBay sold search, Oct 26 2026. No seller/account data.
const card = { title: 'The Order 1886 PS4 Game Steelbook PlayStation 4 Tested Clean', url: 'https://www.ebay.com/itm/116915330518?tracking=ignored',
  sold: 'Sold Sep 12, 2026', positive: true, price: '$40.00', condition: 'New (Other)', shipping: '+$6.12 delivery', location: 'Located in United States', details: 'or Best Offer' };
const parse = values => invoke(reader, 'parseEbaySearchCard', { ...card, ...values });
assert.equal(parse().price, 4000); assert.equal(parse().shipping, 612); assert.equal(parse().date, '2026-09-12');
assert.equal(parse().state, 'sold', 'Offering negotiation is not proof an offer was accepted');
for (const title of ['Kingdom Hearts PS2 Black Label CIB','Tekken 4 PS2 CIB']) {
  for (const details of ['Best\u00a0offer accepted','Best Offer\naccepted','Offer accepted','Accepted offer','Accepted a Best Offer','Accepted an offer'])
    assert.equal(parse({title,details}).state,'offer',details);
  for (const details of ['or Best Offer','Offers accepted','Best offer not accepted','No offer accepted','No Best Offer accepted','Best offer available'])
    assert.equal(parse({title,details}).state,'sold',details);
}
const regCard = parse({title:'Kingdom Hearts Black Label Sony PlayStation 2 PS2 2002 Complete w/ Reg Card CIB',
  sold:'Sold Dec 9, 2026', price:'$69.99', shipping:'+$10.80 delivery', details:'or Best Offer'});
assert.equal(regCard.state,'sold');
assert.equal(regCard.price+regCard.shipping,8079);
assert.equal(parse({title:'Kingdom Hearts (Sony PlayStation 2, 2002) PS2 Black Label SquareSoft CIB',
  sold:'Sold Nov 26, 2026', condition:'Pre-Owned', price:'$69.99', shipping:'+$6.23 delivery', struck:true, details:'Best offer accepted'}).state,'offer');
assert.equal(parse().sellerCountry,'United States');
assert.equal(parse({price:'US $ 1,290.75'}).price,129075);
for (const price of ['$1,20.00','$1,2,3.00','US $4.0','$12,95']) assert.equal(parse({price}),null,price);
assert.equal(parse({sold:'Sold Feb 30, 2026'}),null);
assert.equal(parse({sold:'Sold Feb 29, 2024'}).date,'2024-02-29');
for (const shipping of ['+ $5.57 shipping','+US $5.57 delivery','+ US $ 5.57 delivery','+\u00a0$5.57 Shipping'])
  assert.equal(parse({shipping}).shipping,557);
for (const shipping of ['+C $5.57 delivery','+$4,99 shipping','+$5.57 to $12.00 delivery','Free shipping for members','+$2.00 off'])
  assert.equal(parse({shipping}).shipping,null);
assert.equal(invoke(reader,'ebayDeliveryLine',['Free shipping','+$7.00 delivery']),'');

assert.equal(parse({sold:'SOLD DEC 2, 2026'}).date,'2026-12-02');
assert.equal(parse({location:'Located in: Canada'}).sellerCountry,'Canada');
assert.equal(parse({location:'Located in Italy'}).locationSource,'ebay-located-in');
assert.equal(parse({location:'Ships worldwide'}).sellerCountry,null,'Delivery destinations are not seller location');
assert.equal(parse({location:'Located in: Tokyo 101-0001, Japan'}).sellerCountry,'Japan');
assert.equal(parse({location:'Located in Canada M5V 2T6'}).sellerCountry,'Canada');
assert.equal(parse({location:'Located in: United States 37912-0001'}).sellerCountry,'United States');
assert.equal(parse({location:'Located in Japan, Ships to United States'}).sellerCountry,'Japan');
assert.equal(parse({location:'Located in: Canada · Delivery to Italy'}).sellerCountry,'Canada');
assert.equal(parse({location:'Located in: 37912'}).sellerCountry,null);
assert.equal(parse({location:''}).sellerCountry,null);
assert.equal(parse({ struck: true }).state, 'offer');
assert.equal(parse({ details: 'Best offer accepted' }).state, 'offer');
for (const v of [{ sold: 'Ended Sep 12, 2026' }, { sold: '123 sold' }, { positive: false }, { price: '$40.00 to $60.00' },
  { price: 'C $40.00' }, { price: 'EUR 40.00' }, { price: '$0.00' }, { url: 'https://www.ebay.com/p/195265830' },
  { url: 'https://evil.test/itm/116915330518' }, { title: '' }]) assert.equal(parse(v), null, JSON.stringify(v));
const el = (text = '', extra = {}) => ({ textContent: text, getClientRects: () => [1], closest: () => null, ...extra });
const price = el('$40.00', { querySelectorAll: () => [], matches: () => false });
const row = el('', { querySelector(selector) {
  if (selector === '.s-card__title .su-styled-text') return el(card.title, { closest: s => s === 'a' ? ({ href: card.url }) : null });
  if (selector.includes('Sold Item')) return el('Sold Sep 12, 2026', { classList: { contains: () => true } });
}, querySelectorAll(selector) {
  return selector === '.s-card__price' ? [price] : selector === '.s-card__subtitle' ? [el(card.condition)] : [el(card.details), el(card.shipping), el(card.location)];
} });
const query = 'The Order 1886 Steelbook PS4', href = 'https://www.ebay.com/sch/i.html?_nkw=' + encodeURIComponent(query) + '&LH_Sold=1&LH_Complete=1&_sop=16';
const doc = { querySelector: selector => selector === '#srp-results-heading' ? el('1 result for ' + query) : null,
  querySelectorAll: selector => selector.split(', ').includes('#srp-river-results li.s-card') ? [row] : [], defaultView: { getComputedStyle: () => ({ textDecorationLine: '' }) } };
const outageDoc={...doc,querySelector:()=>null,body:{innerText:'SORRY\nSomething went wrong on our end\n0.ref.123\nPlease go back and try again.'}};
const outageResult=invoke(reader,'readEbaySearch',outageDoc,href,query);
assert.equal(outageResult.state,'unknown');
assert.equal(outageResult.serviceError,true);
assert.equal(outageResult.sales.length,0);
for(const changed of [href+'&_nkw=another',href.replace('www.ebay.com','www.ebay.com:81'),
  href.replace('_nkw=', '_missing=')]) {
  assert.equal(invoke(reader,'readEbaySearch',doc,changed,query).state,'unknown');
}
const wrappedError={...outageDoc,body:{innerText:'SORRY!\nSomething went\nwrong on our end\n0.ref.123\nPlease go back and\ntry again.'}};
assert.equal(invoke(reader,'ebaySearchErrorPage',wrappedError),true);
assert.equal(invoke(reader,'ebaySearchErrorPage',{...doc,body:wrappedError.body}),false,'Do not use a seller quote on a results page');
assert.equal(invoke(reader,'ebaySearchErrorPage',{...outageDoc,body:{innerText:'Sorry, try again'}}),false);
const reports=[], readers=[];
const content=vm.createContext({URL, Date, location:{href},document:wrappedError, chrome:{runtime:{id:'helper',onMessage:{addListener(fn){readers.push(fn);}},sendMessage:async m=>reports.push(m)}}});
vm.runInContext(fs.readFileSync('trade-in/browser-helper/ebay-search-reader.js','utf8'),content);
assert.deepEqual(JSON.parse(JSON.stringify(reports)),[{type:'P2W_EBAY_SEARCH_READY'}]);
const statusQuery={type:'P2W_EBAY_SEARCH_STATUS',query};
for(const [request,who] of [[statusQuery,'other'],[{...statusQuery,query:'different query'},'helper']])
  readers[0](request,{id:who},()=>assert.fail('Unrelated request'));
readers[0](statusQuery,{id:'helper'},r=>reports.push(r));
assert.deepEqual(JSON.parse(JSON.stringify(reports[1])),{serviceError:true});
assert.equal(JSON.stringify(reports).includes('0.ref'),false);
assert.equal(invoke(reader, 'readEbaySearch', doc, href, query).sales[0].price, 4000);
assert.equal(invoke(reader,'readEbaySearch',doc,href,query,1,'price',false).state,'unknown');
assert.equal(invoke(reader,'readEbaySearch',doc,href+'&LH_PrefLoc=3',query,1,'price',false).state,'ready');
assert.equal(invoke(reader,'readEbaySearch',doc,href,query,1,'price',true).state,'ready');
for (const title of ['Blood Omen Legacy of Kain PS1','Metal Gear Solid 2 PS2']) {
  const url=href.replace(encodeURIComponent(query),encodeURIComponent(title));
  const next='a.pagination__next[href]';
  const hidden=el('Next',{getClientRects:()=>[]});
  const pageDoc=(count,links=[])=>({...doc,
    querySelector:s=>s===next?links[0]:s.includes('heading')?el(count+' results for '+title):null,
    querySelectorAll:s=>s===next?links:doc.querySelectorAll(s)});
  const read=(d,params='')=>invoke(reader,'readEbaySearch',d,url+params,title,1,'price',true);
  const two=read(pageDoc(250,[hidden,el('Next')]));
  assert.equal(two.more,true,title+' visible second next link');
  assert.equal(two.partial,false);
  for (const r of [read(pageDoc(250)),read(pageDoc(250,[hidden])),read(pageDoc(1),'&_ipg=60'),
      read(pageDoc(1),'&_ipg=120&_ipg=240'),read(pageDoc(1),'&LH_PrefLoc=3')]) {
    assert.equal(r.sales.length,1);
    assert.equal(r.partial,true,title+' cannot establish complete coverage');
  }
  assert.equal(read(pageDoc(1),'&_ipg=120').partial,false);
  assert.equal(read(pageDoc(1)).partial,false);
  const oversized=read({...doc,querySelectorAll:s=>s===next?[]:Array(241).fill(row)});
  assert.equal(oversized.sales.length,240);
  assert.equal(oversized.skipped,1);
  assert.equal(oversized.partial,true);
}
const paidCard = {...row, querySelectorAll: s => s === '.s-card__attribute-row' ? [el('+ $5.57 shipping')] : row.querySelectorAll(s)};
const paidDoc = {...doc,querySelectorAll:()=>[paidCard]};
assert.equal(invoke(reader,'readEbaySearch',paidDoc,href,query).sales[0].shipping,557);

assert.equal(invoke(reader, 'readEbaySearch', doc, href, query).sales[0].sellerCountry,'United States');
const accessibleOnly = {...doc,querySelector:s=>s==='#srp-results-heading'
  ? el('7 results for '+query,{closest:q=>q.includes('.s-clipped')?{}:null}) : null};
assert.equal(invoke(reader,'readEbaySearch',accessibleOnly,href,query).sales.length,1);
const alternateCard = { ...row, querySelector(selector) {
  if (selector === '.s-card__title') return el(card.title);
  if (selector === 'a.s-card__link[href*="/itm/"]') return {href:card.url};
  if (selector === '.s-card__caption .positive') return el('SOLD DEC 2, 2026',{classList:{contains:s=>s==='positive'}});
  return null;
} };
assert.equal(invoke(reader,'readEbaySearch',{...doc,querySelectorAll:()=>[alternateCard]},href,query).sales[0].id,parse().id);
card.condition = 'Very Good - Refurbished';
assert.equal(invoke(reader, 'readEbaySearch', doc, href, query).sales[0].conditionText, card.condition,
  'Existing helper preserves the refurbished grade observed on Urban Chaos');
card.condition = 'New (Other)';
for (const url of [href.replace('LH_Sold=1', 'LH_Sold=0'), 'https://signin.ebay.com/', href.replace('_nkw=', '_wrong=')])
  assert.equal(invoke(reader, 'readEbaySearch', doc, url, query).state, 'unknown');
assert.equal(invoke(reader,'readEbaySearch',doc,href.replace('_sop=16','_sop=13'),query).state,'unknown','Only highest-first pages can justify stopping early');
assert.equal(invoke(reader, 'readEbaySearch', doc, href.replace('_sop=16', '_sop=13'), query, 1, 'recent').order, 'recent');
assert.equal(invoke(reader, 'readEbaySearch', doc, href, query, 1, 'recent').state, 'unknown', 'A price-ranked page is never accepted as newest-first');
assert.equal(invoke(reader,'readEbaySearch',doc,href,query,2).state,'unknown','Wrong page cannot be counted twice');
for(const param of ['LH_Sold=0','LH_Complete=0','_sop=13','_pgn=2']) {
  const base=param.startsWith('_pgn')?href+'&_pgn=1':href;
  assert.equal(invoke(reader,'readEbaySearch',doc,base+'&'+param,query).state,'unknown','Ambiguous '+param);
}
{
  const link=href=>el('',{href});
  const same=link('https://www.ebay.com/itm/title/116915330518?from=photo');
  const other=link('https://www.ebay.com/itm/116915330519');
  const hidden={...other,getClientRects:()=>[]};
  const withLinks=(...links)=>({...row,querySelectorAll:s=>s.includes('href')?links:row.querySelectorAll(s)});
  const check=(...rows)=>invoke(reader,'readEbaySearch',{...doc,querySelectorAll:()=>rows},href,query);
  assert.equal(check(withLinks(same,link(card.url),hidden)).sales.length,1);
  const mixed=check(withLinks(same,other),paidCard);
  assert.equal(mixed.skipped,1);
  assert.equal(mixed.partial,true);
  assert.equal(mixed.sales.length,1);
  assert.equal(mixed.sales[0].shipping,557);
  assert.equal(check(withLinks(other)).state,'unknown');
  assert.equal(parse({url:'https://www.ebay.com/itm/116915330518/suggested/116915330519'}),null);
}
const noCards = { ...doc, querySelectorAll: () => [] };
assert.equal(invoke(reader, 'readEbaySearch', noCards, href, query).state, 'unknown', 'A layout failure is not zero sales');
assert.equal(invoke(reader, 'readEbaySearch', { ...noCards, querySelector: s => s.includes('heading') ? el('0 results for ' + query) : null }, href, query).state, 'ready');
assert.equal(invoke(reader, 'readEbaySearch', { ...doc, querySelector: s => s.includes('next') ? el('next') : doc.querySelector(s) }, href, query).more, true);
price.matches = () => true;
assert.equal(invoke(reader, 'readEbaySearch', doc, href, query).sales[0].state, 'offer'); price.matches = () => false;

const ctx = vm.createContext({ console, URL, Date, AbortSignal, setTimeout, clearTimeout, localStorage: { getItem: () => null, setItem() {} },
  document: { querySelector: () => ({ value: '', innerHTML: '', addEventListener() {} }), addEventListener() {} } });
vm.runInContext(fs.readFileSync('trade-in/dead-games.js', 'utf8'), ctx);
vm.runInContext(fs.readFileSync('trade-in/app.js', 'utf8').replace(/\binit\(\);\s*$/, ''), ctx);
const product = { id: '123', 'product-name': 'The Order: 1886 [Steelbook Edition]', 'console-name': 'Playstation 4', 'cib-price': 2124 };
const sold = {...parse(),date:new Date(Date.now()-864e5).toISOString().slice(0,10)}, ready = rows => ({ state: 'ready', sales: rows, checkedAt: 123456, partial: false, page: 1, sorted: true });
const base = () => ({ product, condition: 'cib', sales: { cib: [{ ...sold, price: 2500, source: undefined, state: undefined }] }, typed: null, pick: null, amazon: { found: false }, directEbay: { result: ready([sold]) } });
const result = c => invoke(ctx, 'floorResult', c);
const rows = c => invoke(ctx, 'floorSales', c);
const crash = {'product-name':'Crash Bandicoot Warped','console-name':'Playstation','cib-price':1999};
const crashTitle = 'Crash Bandicoot 3 Warped PS1 PlayStation 1 Complete - 1YR Warranty - Excellent';
// Listing photos carry the seller title on carousel cards. Catalog subtitles can name another game.
function carouselResult(title, amount, status = 'SOLD NOV 17, 2026') {
  const link = el('', {href: 'https://www.ebay.com/itm/287370420434', querySelectorAll: () => [{alt: title + ' Image 1 of 4'}]});
  const amountEl = el(amount, {matches: () => false});
  return el('', {innerText: [status, 'Sony PlayStation · Catalog title', 'Excellent - Refurbished', amount,
    'Buy It Now', 'Free delivery', 'Located in United States'].join('\n'), querySelector: () => null,
    querySelectorAll: s => s === 'a[href*="/itm/"]' ? [link] : s === '*' ? [amountEl] : []});
}
for (const [title, price] of [[crashTitle, '$42.95'], ['Sorcery Saga: Curse of the Great Curry God for Sony PlayStation Vita CIB', '$32.99']]) {
  const render = card => invoke(reader, 'readEbaySearch', {...doc, querySelectorAll: s =>
    s.includes('#results + ul') ? [card] : []}, href, query);
  const sale = render(carouselResult(title, price)).sales[0];
  assert.equal(sale.title, title); assert.equal(sale.price, Math.round(Number(price.slice(1))*100));
  assert.equal(sale.shipping, 0); assert.equal(sale.conditionText, 'Excellent - Refurbished');
  const paid=carouselResult(title,price);
  paid.innerText=paid.innerText.replace('Free delivery','+ US $ 5.57 delivery');
  assert.equal(render(paid).sales[0].shipping,557);
  paid.innerText+='\n+$9.00 shipping';
  assert.equal(render(paid).sales[0].shipping,null,'Conflicting delivery lines have no known charge');
  const otherCurrency=carouselResult(title,price);
  otherCurrency.innerText=otherCurrency.innerText.replace('Free delivery','+C $5.57 shipping');
  assert.equal(render(otherCurrency).state,'unknown','Never promote a foreign amount as US delivery or price');

  assert.equal(render(carouselResult(title, price, 'Ended Nov 17, 2026')).state, 'unknown');
  assert.equal(render(carouselResult(title, price + ' to $99.95')).state, 'unknown');
  const offer = carouselResult(title, price);
  offer.innerText += '\nBest offer accepted';
  assert.equal(render(offer).sales[0].state, 'offer');
}
const crashSale = {...sold, title:crashTitle, price:4295, conditionText:'Excellent - Refurbished',
  date:new Date().toISOString().slice(0,10), shipping:0};
const crashScan = {...base(), product:crash, sales:{cib:[]}, directEbay:{result:ready([crashSale])}};
const matchedCrash = rows(crashScan)[0];
assert.equal(matchedCrash.odd,false);
assert.equal(invoke(ctx,'floorEbayResult',matchedCrash,crash,{...crashSale,state:'multi-sold',unitsSold:2},'cib').state,'multi-sold');
assert.equal(invoke(ctx,'floorEbayResult',matchedCrash,crash,{...crashSale,state:'offer'},'cib').state,'offer');
for (const title of [crashTitle+' Greatest Hits',crashTitle+' & Crash Bandicoot 2',crashTitle.replace('3 Warped','2 Cortex Strikes Back')]) {
  assert.ok(invoke(ctx,'floorSaleListingMismatch', {...crashSale,title}, crash), title);
}
// Ranked discovery can be broad. Compare only the original game and platform,
// merge the same PC item once and keep delivery in the candidate total.
{
  const p = {id:'37057','product-name':'Minecraft: Story Mode Complete Adventure','console-name':'Xbox 360','cib-price':2872};
  const listing = parse({title:'Minecraft: Story Mode The Complete Adventure Microsoft Xbox 360 EX+NM COMPLETE!',
    price:'$33.99', shipping:'+$9.35 delivery', condition:'Pre-Owned', url:'https://www.ebay.com/itm/206711842833'});
  const candidate = parse({title:'💿REFURBISHED Minecraft: Story Mode: The Complete Adventure (Xbox 360) CIB💿',
    price:'$55.95', shipping:'Free delivery', condition:'Excellent - Refurbished',url:'https://www.ebay.com/itm/336919997054'});
  const others = ['Minecraft Story Mode Complete Adventure Xbox One', 'Minecraft Xbox 360 Edition',
    'Xbox 360 Minecraft Story Mode The Complete Adventure & Season 2'].map((title,i) =>
      ({...listing,title,id:String(900000000000+i),url:'https://www.ebay.com/itm/'+(900000000000+i),price:7999}));
  const cur = {...base(), product:p, sales:{cib:[{url:listing.url,title:listing.title,price:3399,date:listing.date}]},
    directEbay:{result:ready([...others,candidate,listing])}};
  assert.equal(new URL(invoke(ctx,'floorLinks',p,'cib').ebay).searchParams.get('_nkw'),'Minecraft Adventure 360');
  const eligible = rows(cur).filter(s => !s.odd);
  assert.deepEqual(Array.from(eligible,s => s.price),[5595,4334]);
  assert.equal(eligible[0].verification.state,'search');
}
// Urban Chaos: a matching $99.88 CIB sale was lost because eBay labels it refurbished.
const urbanProduct = { id: 'urban-chaos', 'product-name': 'Urban Chaos Riot Response', 'console-name': 'Playstation 2', 'cib-price': 4400, 'loose-price': 3000 };
const refurbishedSale = parse({ title: 'Urban Chaos Riot Response PS2 Complete CIB', price: '$99.88',
  condition: 'Very Good - Refurbished', shipping: 'Free delivery', sold: 'Sold Oct 6, 2026', details: 'Buy It Now' });
const urban = () => ({ ...base(), product: urbanProduct, sales: { cib: [], loose: [], new: [] }, directEbay: { result: ready([refurbishedSale]) } });
for (const grade of ['Very Good - Refurbished', 'Excellent - Refurbished', 'Good - Refurbished', 'Certified Refurbished',
  'Certified - Refurbished', 'Seller refurbished', 'Manufacturer refurbished', 'Refurbished', 'Very Good – Refurbished']) {
  const c = urban(); c.directEbay.result.sales = [{ ...refurbishedSale, conditionText: grade }];
  const sale = rows(c)[0];
  assert.equal(sale.odd, false, grade + ': complete refurbished copy remains eligible for CIB');
  assert.equal(sale.conditionUnknown, false, grade);
  assert.equal(sale.verification.state, 'search', 'Search card is not original-item verification');
  assert.equal(invoke(ctx, 'floorEbayCandidates', c, 2)[0].key, refurbishedSale.id, grade + ': still requires original-item check');
  const checked = invoke(ctx, 'floorEbayResult', sale, urbanProduct,
    { id: sale.id, title: sale.title, state: 'sold', price: 9988, conditionText: grade }, 'cib');
  assert.equal(checked.state, 'sold', grade + ': original-item verifier agrees with search condition handling');
  c.ebayChecks = { results: { [sale.id]: checked } };
  assert.equal(result(c).r.price, 10000, 'Verified $99.88 CIB sale rounds to $100 using existing rules');
  c.condition = 'loose'; assert.equal(rows(c).length, 0, 'Refurbished CIB cannot contaminate Loose');
  c.condition = 'new'; assert.equal(rows(c).length, 0, 'Refurbished cannot contaminate sealed/New');
  assert.equal(invoke(ctx, 'floorEbayResult', sale, urbanProduct,
    { id: sale.id, title: sale.title, state: 'sold', price: 9988, conditionText: grade }, 'new').state, 'mismatch');
}
// Multi-quantity evidence is usable only with a same-ID Sold search and exact item price.
{
  const c = urban(), sale = rows(c)[0];
  const evidence = { id: sale.id, title: sale.title, state: 'multi-sold', unitsSold: 3, price: 9988, conditionText: 'Very Good - Refurbished' };
  const check = (s = sale, e = evidence) => invoke(ctx, 'floorEbayResult', s, urbanProduct, e, 'cib');
  const checked = check(); assert.equal(checked.state, 'multi-sold'); assert.equal(checked.unitsSold, 3);
  c.ebayChecks = { results: { [sale.id]: checked } };
  assert.equal(result(c).r.price, 10000, 'Reviewable $99.88 uses existing rounding');
  assert.equal(result(c).b.ebayReview, true); assert.equal(result(c).b.multiSoldReview, true);
  assert.equal(invoke(ctx, 'floorEbayCandidates', c, 2).length, 0, 'Checked reviewable driver stops repeated tab checks');
  c.targetedEbay = { running: true, attempts: 1 };
  assert.equal(result(c).b.ebayChecking, false, 'A slower backup cannot keep this driver waiting');
  const html = invoke(ctx, 'floorSaleTable', rows(c), result(c).b);
  assert.match(html, /3 sold.*matching search price.*review/); assert.doesNotMatch(html, /Sold price verified/);
  assert.equal(check(sale, { ...evidence, price: 9999 }).state, 'price');
  assert.equal(check(sale, { ...evidence, id: '999999999999' }).state, 'unknown');
  assert.equal(check(sale, { ...evidence, unitsSold: 0 }).state, 'unknown');
  assert.equal(check({ ...sale, directEbay: false }).state, 'unknown', 'PC-only evidence is insufficient');
  assert.equal(check({ ...sale, searchVerification: { state: 'offer' } }).state, 'unknown');
  assert.equal(check(sale, { ...evidence, state: 'offer' }).state, 'offer');
  assert.equal(check(sale, { ...evidence, state: 'ended' }).state, 'ended');
}
for (const grade of ['For parts or not working', 'For parts - Refurbished', 'Unknown', 'Not refurbished'])
  assert.equal(invoke(ctx, 'floorEbayUsedCondition', grade), false, grade);
for (const state of ['ended', 'offer']) {
  const c = urban(); c.ebayChecks = { results: { [refurbishedSale.id]: { state, confirmedUnsold: true } } };
  assert.equal(rows(c)[0].odd, true, 'Refurbished does not override an original-item ' + state + ' result');
}
assert.equal(rows(base()).length, 1, 'Same item dedupes across PriceCharting and eBay');
assert.equal(result(base()).b.basis, 4612, 'Recovered sale includes known shipping exactly once');
assert.equal(result(base()).r.price, 4500, 'Total follows unchanged rounding');
assert.equal(result(base()).b.basis, 4612, 'Repeated pricing does not add shipping again');
assert.equal(invoke(ctx, 'floorEbayResult', rows(base())[0], product, { id:sold.id, title:sold.title, state:'sold', price:4000 }, 'cib').state, 'sold', 'Original-item checks compare item price, not delivered total');
assert.equal(rows(base())[0].verification.state, 'search');
assert.equal(invoke(ctx,'floorEbayResult',rows(base())[0],product,{id:sold.id,title:sold.title,state:'sold',price:4000,sellerCountry:'Rome, Italy',locationSource:'ebay-located-in'},'cib').state,'location');
const foreignCheck=base();foreignCheck.ebayChecks={results:{[sold.id]:{state:'location',sellerCountry:'Italy',locationSource:'ebay-located-in'}}};
assert.equal(rows(foreignCheck)[0].odd,true,'Original-item overseas evidence overrides a sold search card');
assert.equal(invoke(ctx, 'floorEbayCandidates', base(), 2).length, 1, 'Price-driving search card needs an original-item check');
const prior = base(); prior.ebayChecks = { results: { [sold.id]: { state: 'ended' } } };
assert.equal(rows(prior)[0].verification.state, 'ended', 'Original-item check overrides search status');
assert.equal(rows(prior)[0].odd, true);
prior.ebayChecks.results[sold.id] = { state: 'offer' };
assert.equal(rows(prior)[0].odd, true, 'Known hidden accepted price remains excluded');
for (const change of [{ title: 'The Order 1886 PS4 Collectors Edition Statue' }, { title: 'The Order 1886 PS4 Steelbook Case Only No Game' },
  { title: 'Another Game PS4 CIB' }, { title: 'The Order 1886 PS4 Steelbook French Version' }, { state: 'offer' }, { conditionText: 'For parts or not working' }]) {
  const c = base(); c.directEbay.result = ready([{ ...sold, ...change }]); assert.equal(rows(c)[0].odd, true, JSON.stringify(change));
}
const sealed = base(); sealed.directEbay.result = ready([{ ...sold, conditionText: 'Brand New', title: 'The Order 1886 Steelbook PS4 Sealed' }]);
assert.equal(rows(sealed).length, 0, 'New cannot contaminate CIB, including duplicate PC rows');
sealed.condition = 'new'; assert.equal(rows(sealed).length, 1);
const ambiguous = base(); ambiguous.directEbay.result = ready([{ ...sold, title: 'The Order 1886 Playstation 4' }]);
assert.equal(rows(ambiguous)[0].mismatch, 'Different named edition');
const unknown = base(); unknown.product = { ...product, 'product-name': 'The Order: 1886' }; unknown.directEbay.result = ambiguous.directEbay.result;
assert.equal(rows(unknown)[0].conditionUnknown, false); assert.equal(rows(unknown)[0].odd, false, 'Generic used evidence can support CIB pricing');
unknown.sales.cib[0] = { ...sold, title: 'The Order 1886 Playstation 4 CIB' };
assert.equal(rows(unknown)[0].conditionUnknown, false, 'A duplicate keeps valid PC condition evidence when the eBay grade is only generic used');
// A recognized platform shorthand must survive identity checks on the
// correct system and remain disqualifying on another, even after AI review.
for (const [name,platform,aliases] of [
  ['Rare Replay','Xbox One',['XB1','XBONE','XboxOne']],
  ['Sunset Overdrive','Xbox One',['XB1','XBONE','XboxOne']],
  ['Left 4 Dead 2','Xbox 360',['X360','XB360','Xbox360']],
  ['Deadpool','Xbox 360',['X360','XB360','Xbox360']]
]) for (const alias of aliases) {
  const game={'product-name':name,'console-name':platform,'cib-price':1500};
  const title=name+' '+alias;
  const listing=(text,condition='cib')=>rows({...base(),product:game,condition,directEbay:null,
    sales:{[condition]:[{...sold,title:text,price:999}]}})[0];
  assert.equal(listing(title+' Disc Only','loose').odd,false);
  assert.equal(listing(alias+' '+name+' Complete').odd,false);
  const complete=title+' Comes With Case And Game Complete';
  assert.equal(listing(complete).odd,false);
  assert.equal(listing(complete,'loose').odd,true);
  assert.equal(listing(title+' Comes With Case Only').odd,true);
  assert.equal(listing(title+' Comes With Case and Gears of War').odd,true);
  for (const system of ['Xbox','Playstation 4',platform==='Xbox One'?'Xbox 360':'Xbox One'])
    assert.equal(invoke(ctx,'floorListingMismatch',complete,{...game,'console-name':system},'',true),'Different platform');
}
// Duplicate sold cards can complement the same item's shipping or
// location. Never borrow from a different transaction of a reusable ID.
for(const [name,platform] of [['Pikmin 1 + 2','Nintendo Switch'],['Silent Hill 2','Playstation 2'],['Pokemon Stadium','Nintendo 64']]) {
  const p={id:'102','product-name':name,'console-name':platform,'cib-price':4600};
  const original={...sold,title:name+' '+platform+' CIB',conditionText:'Pre-Owned',date:new Date().toISOString().slice(0,10),
    price:3500,shipping:null,sellerCountry:null,locationSource:null};
  const other={...original,shipping:1040,sellerCountry:'Canada',locationSource:'ebay-located-in'};
  const c={...base(),product:p,sales:{cib:[]},directEbay:{result:ready([original]),shortSearch:{sales:[other]}},
    ebayChecks:{results:{[original.id]:{state:'sold',price:3500}}}};
  assert.equal(rows(c).length,1);
  assert.equal(rows(c)[0].price,4540);
  assert.equal(rows(c)[0].verification.state,'sold');
  assert.equal(result(c).r.price,name==='Pokemon Stadium'?5500:4500,'Normal premiums and rounding on delivered total');
  assert.equal(original.shipping,null,'The shared primary card stays unmodified');
  for(const change of [{date:'2022-10-09'},{title:original.title+' PAL'},{conditionText:'Brand New'},{price:3700}]) {
    c.directEbay.shortSearch.sales=[{...other,...change}];
    assert.equal(rows(c)[0].shipping,null);
    assert.equal(rows(c)[0].sellerCountry,null);
  }
  c.directEbay.shortSearch.sales=[{...other,sellerCountry:'Japan'}];
  assert.equal(rows(c)[0].odd,true,'A missing primary location cannot conceal overseas evidence');
  c.directEbay.shortSearch.sales=[{...other,state:'offer'}];
  assert.equal(rows(c)[0].verification.state,'offer');
  c.directEbay.shortSearch.sales=[other];
  c.directEbay.result.sales=[{...original,shipping:0}];
  assert.equal(rows(c)[0].price,3500,'Explicit free shipping is known evidence');
}
const wwe = { id: '456', 'product-name': 'WWE 2K20', 'console-name': 'Playstation 4', 'cib-price': 1000 };
const delivered={...base(),product:wwe,sales:{cib:[]},directEbay:{result:ready([
  {...sold,title:'WWE 2K20 PS4 CIB',conditionText:'Pre-Owned',price:1070,shipping:1173},
  {...sold,id:'123456789012',url:'https://www.ebay.com/itm/123456789012',title:'WWE 2K20 PS4 CIB',conditionText:'Pre-Owned',price:1650,shipping:0}
])}};
assert.equal(rows(delivered)[0].price,2243,'Highest delivered total outranks a higher item-only price');
assert.equal(result(delivered).r.price,2000,'$22.43 delivered follows nearest-$5 rounding');
delivered.directEbay.result.sales[0].shipping=null;
assert.equal(rows(delivered).find(s=>s.id===sold.id).shipping,null,'Unknown shipping stays unknown');
assert.equal(rows(delivered).find(s=>s.id===sold.id).price,1070,'Never invent shipping');
assert.equal(invoke(ctx, 'floorEbaySearchQuery', wwe), 'WWE 2K20 PS4');
assert.equal(new URL(invoke(ctx, 'floorLinks', wwe, 'cib').ebay).searchParams.get('_nkw'), 'WWE 2K20 PS4', 'Manual link has no complete/CIB query restriction');
// Staff links add the selected condition to the helper's ranked discovery query.
const helperUrls = vm.createContext({ chrome: { runtime: { onMessage: { addListener() {} } }, tabs: { onRemoved: { addListener() {} } } } });
vm.runInContext(fs.readFileSync('trade-in/browser-helper/ebay-search-background.js', 'utf8'), helperUrls);
for (const name of ['Example Game [Japan]', 'Example Game (Import)', 'Example Game Import Edition']) {
  const imported = {'product-name':name, 'console-name':'Playstation 4'};
  assert.equal(new URL(invoke(ctx,'floorLinks',imported,'cib').ebay).searchParams.has('LH_PrefLoc'),false);
}
for (const p of [wwe, urbanProduct, product,
  { 'product-name': 'WaveBird Wireless Controller', 'console-name': 'Gamecube' }]) {
  const query = invoke(ctx, 'floorEbaySearchQuery', p);
  const helperUrl = invoke(helperUrls, 'ebaySearchUrl', query);
  assert.equal(new URL(helperUrl).searchParams.get('LH_PrefLoc'), '3');
  assert.equal(invoke(ctx, 'floorEbaySearchUrl', query), helperUrl, 'Cached-result link matches live helper discovery');
  for (const condition of ['loose', 'cib', 'new']) {
    const link = invoke(ctx, 'floorLinks', p, condition).ebay;
    const params = new URL(link).searchParams;
    assert.equal(params.get('LH_ItemCondition'), condition === 'new' ? '1000' : '1500|2000|2010|2020|2030|2500|2750|3000|4000|5000|6000');
    params.delete('LH_ItemCondition');
    assert.deepEqual([...params], [...new URL(helperUrl).searchParams]);
    const html = invoke(ctx, 'floorDirectSearchHtml', {...base(), product:p, condition, directEbay:{
      result:{state:'ready',sales:[],url:helperUrl,sharedCache:'fresh'},shortSearch:{query:'Short PS4'}}});
    const urls = [...html.matchAll(/href="([^"]+)"/g)].map(m=>new URL(m[1].replace(/&amp;/g,'&')));
    assert.deepEqual(urls.map(u=>u.searchParams.get('_nkw')), [query, 'Short PS4']);
    assert.ok(urls.every(u=>u.searchParams.get('LH_PrefLoc') === '3'));
    assert.ok(urls.every(u=>u.searchParams.get('LH_ItemCondition') === new URL(link).searchParams.get('LH_ItemCondition')));
  }
}
assert.equal(invoke(ctx, 'floorEbaySearchQuery', product), 'Order 1886 PS4', 'Discover omitted edition labels; result matching still enforces the selected edition');
for (const title of ['WWE 2K20 PS4 Disc Only', 'WWE 2K20 PS4', 'WWE 2K20 PS4 No Case']) {
  const c={...base(),product:wwe,sales:{cib:[]},directEbay:{result:ready([{...sold,title,conditionText:'Pre-Owned',price:1070,shipping:1173}])}};
  assert.equal(result(c).b.basis,2243,title);assert.equal(rows(c)[0].odd,false);
  c.condition='new';assert.equal(rows(c).filter(s=>!s.odd).length,0,'Used cannot price sealed inventory');
}
for (const title of ['WWE 2K20 PS4 Case Only No Game','WWE 2K20 PS4 Disc Only Bundle with WWE 2K19',
  'WWE 2K20 Deluxe Edition PS4 Disc Only','WWE 2K19 PS4 Disc Only','WWE 2K20 Xbox One Disc Only','WWE 2K20 PS4 Brand New Sealed']) {
  const c={...base(),product:wwe,sales:{cib:[]},directEbay:{result:ready([{...sold,title,conditionText:'Pre-Owned',price:2500}])}};
  assert.equal(rows(c)[0].odd,true,title);
}
const loose={...base(),product:wwe,condition:'loose',sales:{loose:[]},directEbay:{result:ready([{...sold,title:'WWE 2K20 PS4 Complete CIB',conditionText:'Pre-Owned'}])}};
assert.equal(rows(loose).length,0,'CIB cannot inflate loose pricing');
const toy = { 'product-name': 'Sonic Boom - Giants, Glow in the Dark', 'console-name': 'Skylanders', 'loose-price': 977 };
assert.equal(invoke(ctx, 'floorDirectCondition', { title: 'Sonic Boom CIB Original Box', conditionText: 'Pre-Owned' }, toy), 'loose');
const rare = { ...base(), product: toy, condition: 'loose', sales: {}, directEbay: { result: ready([{ ...sold, price: 1500, title: 'Skylanders Giants Glow in the Dark Sonic Boom', conditionText: 'Pre-Owned' }]) } };
rare.directEbay.result.sales[0].shipping=0;
assert.equal(result(rare).r.price, 2000, 'Rare minimum intact');
const pending = base(); pending.directEbay.loading = true; assert.equal(result(pending).b.waiting, true);
pending.typed = 5000; assert.equal(result(pending).r.price, 5000, 'Typed reviewed prices stay usable');
const incomplete = base(); incomplete.directEbay.result.partial = true; assert.equal(result(incomplete).b.searchReview, true);
const standard = base(); standard.directEbay.standard = { result: ready([{ ...sold, id: '999999999999', url: 'https://www.ebay.com/itm/999999999999', title: 'The Order 1886 Playstation 4 CIB', price: 5000 }]) };
assert.equal(result(standard).b.basis, 5612, 'Standard fallback includes delivered direct evidence without allowing variant comps into the standard');

// Search worker validates messages, bounds tab lifetime, shares/cache jobs, and closes only its own tabs.
let listeners = [], onRemove = [], created = [], removed = [], requests = [], timers = new Set(), nextId = 10;
const worker = vm.createContext({ URL, Date, Map, setTimeout: fn => { timers.add(fn); return fn; }, clearTimeout: fn => timers.delete(fn),
  pricingSender: s => s.frameId === 0 && s.url === 'https://play2wingames.com/trade-in/' && Number.isInteger(s.tab?.id),
  chrome: { runtime: { getManifest: () => ({ version: '1.1.9' }), onMessage: { addListener: h => listeners.push(h) } }, tabs: {
    create: async args => { created.push(args); return { id: nextId++ }; }, remove: async id => removed.push(id),
    sendMessage: (id, m) => new Promise(resolve => requests.push({ id, m, resolve })), onRemoved: { addListener: h => onRemove.push(h) } } } });
vm.runInContext(fs.readFileSync('trade-in/browser-helper/ebay-background.js', 'utf8'), worker);
vm.runInContext(fs.readFileSync('trade-in/browser-helper/ebay-search-background.js', 'utf8'), worker);
const sender = { frameId: 0, tab: { id: 1 }, url: 'https://play2wingames.com/trade-in/' };
const send = (query, from = sender, protocol = 2, page = 1) => new Promise(resolve => { if (!listeners[1]({ type: 'P2W_EBAY_SEARCH', query, protocol, page }, from, resolve)) resolve(null); });
const flush = () => new Promise(r => setImmediate(r));
async function checkScarfaceShortSearch() {
  // A sparse full-title search may broaden discovery, but never the comparison product.
  const scarface = {id:'901','product-name':'Scarface: The World Is Yours','console-name':'Playstation 2','cib-price':6500};
  const scarRow = (n,title) => ({...sold, id:String(180000000000+n), url:'https://www.ebay.com/itm/'+(180000000000+n),
    title, date:new Date().toISOString().slice(0,10), conditionText:'Pre-Owned', price:5500, shipping:500});
  const primarySale = scarRow(1,'Scarface The World Is Yours PS2 CIB');
  const recovered = scarRow(2,'Scarface The World Is Yours Sony PlayStation 2 Complete');
  const other = ['Scarface Money Power Respect PSP', 'Scarface The World Is Yours Xbox CIB',
    'Scarface The World Is Yours PS2 Greatest Hits CIB','Scarface The World Is Yours PS2 with Strategy Guide',
    'Scarface The World Is Yours PS2 PAL','Scarface The World Is Yours PS2 case only'].map((t,i)=>scarRow(3+i,t));
  const makeScar = (p=scarface) => ({product:p, condition:'cib', quickPricingEnabled:true, sales:{cib:[]}});
  vm.runInContext('floorAiSet = true',ctx);
  const scarQueries = [];
  const helperScar = {search:async q => {scarQueries.push(q);return ready(q==='Scarface PS2' ? [primarySale,recovered,...other] : [primarySale]);}};
  let proposals=0;
  const propose = async (route,{body}) => {assert.equal(route,'floor/ai-search');assert.equal(body.platform,'Playstation 2');proposals++;return {keep:[0]};};
  const cScar = makeScar();
  const scanScar = c => invoke(ctx,'runFloorEbaySearch',c,()=>{},()=>false,helperScar,null,propose);
  await scanScar(cScar);
  await scanScar(cScar);
  assert.deepEqual(scarQueries,['Scarface The World Is Yours PS2','Scarface PS2']);
  assert.equal(proposals,1);
  assert.deepEqual(Array.from(rows(cScar).filter(s=>!s.odd && !s.outlier),s=>s.id).sort(),[primarySale.id,recovered.id]);
  assert.equal(rows(cScar).find(s=>s.id===recovered.id).price,6000);
  // A shorter search can invalidate the item that stopped the main
  // search. A different extra row must not block continuation on page 2.
  for(const change of [{state:'offer'},{sellerCountry:'Japan',locationSource:'ebay-located-in'}]){
    const overlap=makeScar(), pages=[];
    const ambiguous={...primarySale,sellerCountry:null,locationSource:null};
    const alternate={...recovered,price:2200};
    const scanOverlap=()=>invoke(ctx,'runFloorEbaySearch',overlap,()=>{},()=>false,{
      search:async(q,page)=>{
        const short=q==='Scarface PS2';
        pages.push(short?'short':page);
        if(short)return ready([{...ambiguous,...change},alternate]);
        return {...ready([page===1?ambiguous:scarRow(30,primarySale.title)]),page,more:page===1};
      }
    },null,async()=>({keep:[0]}));
    await scanOverlap();
    assert.equal(rows(overlap).find(s=>s.id===primarySale.id).odd,true);
    await scanOverlap();await scanOverlap();
    assert.deepEqual(pages,[1,'short',2]);
    assert.equal(overlap.directEbay.result.sales.length,2,'Keep the short-only sale out of ranked progress');
    assert.equal(rows(overlap).length,3);
    assert.equal(rows(overlap).find(s=>!s.odd).id,scarRow(30,'').id);
  }
  for(const missing of [false,true]) {
    const c=makeScar();
    const incomplete={...primarySale,shipping:null,sellerCountry:null,locationSource:null};
    const full={...primarySale,shipping:1040,sellerCountry:'Canada',locationSource:'ebay-located-in'};
    await invoke(ctx,'runFloorEbaySearch',c,()=>{},()=>false,{
      search:async q=>q==='Scarface PS2'
        ? {...ready([missing?incomplete:full]),partial:missing}
        : ready(missing?[]:[incomplete])
    },null,async()=>({keep:[0]}));
    const warnings=Array.from(invoke(ctx,'floorSearchReviewWarnings',c),w=>w.label);
    assert.deepEqual(warnings,missing
      ? ['Short search: Some results unreadable','Short search: Shipping unknown','Short search: Seller location unknown'] : []);
    assert.equal(rows(c)[0].shipping,missing?null:1040);
    assert.equal(!!result(c).b.searchReview,missing);
  }
  const unavailableScar = makeScar();
  const pageRequests = [];
  const partialHelper = {search:async (q,p,refresh) => {
    pageRequests.push([p,!!refresh]);
    return refresh ? outageResult : {...ready([primarySale]), partial:true, skipped:2, more:true};
  }};
  for (let i=0;i<2;i++) await invoke(ctx,'runFloorEbaySearch',unavailableScar,()=>{},()=>false,partialHelper,null,propose);
  assert.deepEqual(pageRequests,[[1,false],[1,true]],'Preserve evidence on a failed retry without starting a second query');
  assert.equal(unavailableScar.directEbay.result.sales[0].id,primarySale.id);
  assert.ok(unavailableScar.directEbay.result.issues.some(issue=>issue.code==='service-error'));
  assert.equal(proposals,1,'A failed request is not a sparse query');
  // A second partial response on resume cannot erase other readable rows
  // from the interrupted page. A complete read still replaces membership.
  for(const game of [scarface, {id:'902','product-name':'Blood Omen Legacy of Kain','console-name':'Playstation'}]){
    const c=makeScar(game);
    const title=game===scarface?'Scarface The World Is Yours PS2':'Blood Omen Legacy of Kain PS1';
    const old=scarRow(160,title+' CIB'), newer=scarRow(161,title+' Complete');
    const unrelated=scarRow(162,'Scarface Money Power Respect PSP');
    const scan=async responses=>invoke(ctx,'runFloorEbaySearch',c,()=>{},()=>false,{
      search:async()=>responses.shift()||outageResult
    },null,null);
    const split=sales=>({...ready(sales),partial:true,skipped:3});
    await scan([split([old,unrelated]),outageResult]);
    assert.equal(c.directEbay.result.interruptedAt,1);
    const started=c.directEbay.result.rankedStart;
    invoke(ctx,'prepareFloorSearchRetry',c);
    await scan([split([newer]),outageResult]);
    const joined=c.directEbay.result;
    assert.deepEqual(Array.from(joined.sales,x=>x.id).sort(),[old.id,newer.id,unrelated.id].sort(),'Interrupted partial page retains earlier readable IDs');
    assert.equal(joined.partial,true);
    assert.equal(joined.interruptedAt,1);
    assert.equal(joined.rankedStart,started);
    assert.ok(!invoke(ctx,'floorSales',c).some(x=>x.id===unrelated.id&&!x.odd));
    invoke(ctx,'prepareFloorSearchRetry',c);
    await scan([outageResult,outageResult]);
    assert.equal(c.directEbay.result.sales.length,3,'A subsequent outage preserves both partial reads');
    invoke(ctx,'prepareFloorSearchRetry',c);
    await scan([ready([newer])]);
    assert.deepEqual(Array.from(c.directEbay.result.sales,x=>x.id),[newer.id]);
  }
  {
    const c=makeScar(), scan=async page=>invoke(ctx,'runFloorEbaySearch',c,()=>{},()=>false,{
      search:async()=>{const result=page;page=null;return result||outageResult;}
    },null,null);
    const oldOffer={...primarySale,state:'offer'};
    const marker={...recovered,state:'offer'};
    const retained=scarRow(175,'Scarface The World Is Yours PS2 Complete');
    await scan({...ready([oldOffer,marker,retained]),partial:true,skipped:1});
    invoke(ctx,'prepareFloorSearchRetry',c);
    await scan(ready([{...primarySale,price:3900,shipping:800},recovered,{...retained,url:'https://example.org/unrelated'}]));
    const r=c.directEbay.result;
    assert.equal(r.partial,true,'Retained row cannot conceal a malformed replacement');
    assert.ok(r.issues.some(i=>i.code==='unreadable'));
    assert.equal(r.sales.length,3);
    assert.equal(r.sales.find(s=>s.id===primarySale.id).price,3900);
    assert.equal(r.sales.find(s=>s.id===primarySale.id).state,'sold','Changed transaction replaces old offer');
    assert.equal(r.sales.find(s=>s.id===recovered.id).state,'offer','Unchanged hidden price remains unverified');
    assert.equal(r.sales.find(s=>s.id===retained.id).url,retained.url);
  }
  // The immediate retry may see another sale on a reused listing ID.
  // Old offers apply only to the identical transaction, even on partial pages.
  for (const [game,title,change] of [
    [scarface,'Scarface The World Is Yours PS2 CIB',{price:3900}],
    [{id:'903','product-name':'Blood Omen Legacy of Kain','console-name':'Playstation'},
      'Blood Omen Legacy of Kain PS1 CIB',{date:new Date(Date.now()-86400000).toISOString().slice(0,10)}]
  ]) {
    const c=makeScar(game), original=scarRow(180,title), hidden=scarRow(181,title);
    const latest={...original,...change,shipping:815};
    const firstOnly=scarRow(182,title), wrong=scarRow(183,'Scarface Money Power Respect PSP');
    const reads=[
      {...ready([{...original,state:'offer'},{...hidden,state:'offer'},firstOnly,wrong]),partial:true,skipped:2},
      {...ready([latest,hidden]),partial:true,skipped:1}
    ];
    await invoke(ctx,'runFloorEbaySearch',c,()=>{},()=>false,{search:async()=>reads.shift()},null,null);
    const r=c.directEbay.result;
    assert.equal(reads.length,0);
    assert.equal(r.partial,true);
    assert.equal(r.sales.length,4);
    const current=r.sales.find(row=>row.id===original.id);
    assert.equal(current.state,'sold','A different transaction on the retry must survive the older offer');
    assert.equal(current.date,latest.date);
    assert.equal(current.price,latest.price);
    assert.equal(current.shipping,815);
    assert.equal(r.sales.find(row=>row.id===hidden.id).state,'offer');
    assert.ok(r.sales.some(row=>row.id===firstOnly.id));
    assert.ok(!invoke(ctx,'floorSales',c).some(row=>[hidden.id,wrong.id].includes(row.id)&&!row.odd));
  }
  const firstStarted=unavailableScar.directEbay.result.rankedStart;
  const manualPages=[];
  for(const restored of [false,true]){
    invoke(ctx,'prepareFloorSearchRetry',unavailableScar);
    await invoke(ctx,'runFloorEbaySearch',unavailableScar,()=>{},()=>false,{search:async(q,page)=>{
      manualPages.push(page);
      return restored?ready([recovered]):outageResult;
    }},null,null);
    const r=unavailableScar.directEbay.result;
    assert.equal(r.sales.length,1);
    assert.equal(r.sales[0].id,restored?recovered.id:primarySale.id);
    assert.equal(r.partial,!restored);
    assert.equal(r.rankedStart,firstStarted);
    assert.equal(r.interruptedAt,restored?undefined:1);
  }
  assert.deepEqual(manualPages,[1,1,1],'Reread a partial first page, never skip it');
  // Manual grade links are intentionally narrower than the helper. Only
  // reproduce the exact failed page when its address matches the request.
  for (const [q,mode] of [['Blood Omen Legacy of Kain PS1','recent'],['Metal Gear Solid 2 PS2','price'],['Tekken 4 PS2','paused'],['Tekken 4 PS2','invalid']]) {
    const card=makeScar();
    card.directEbay={result:{state:'unknown',sales:[],issues:[{code:'service-error'}]}};
    const url=invoke(helperUrls,'ebaySearchUrl',q,2,mode==='recent'?'recent':'price');
    const fail=async()=>({...outageResult,url:mode==='invalid'?'https://example.org/':url,paused:mode==='paused'});
    const wrapped=invoke(ctx,'floorComparisonReader',card,{search:fail,searchRecent:fail});
    if(mode==='recent') await wrapped.searchRecent(q,2);
    else await wrapped.search(q,2,true);
    const html=invoke(ctx,'floorDirectSearchHtml',card);
    assert.equal(html.includes('Open failed helper search'),['recent','price'].includes(mode));
    assert.ok(!html.includes('example.org'));
    if (['recent','price'].includes(mode)) assert.ok(html.replaceAll('&amp;','&').includes(url));
    card.directEbay.result=ready([]);
    assert.ok(!invoke(ctx,'floorDirectSearchHtml',card).includes('Open failed helper search'));
  }
  // A disconnected retry cannot erase the service page that prompted it.
  for (const [name,platform] of [['Blood Omen Legacy of Kain','Playstation'],['Metal Gear Solid 2','Playstation 2']]) {
    for (const recovered of [false,true]) {
      const card=makeScar({...scarface,'product-name':name,'console-name':platform});
      const attempts=[];
      await invoke(ctx,'runFloorEbaySearch',card,()=>{},()=>false,{search:async(q,page,refresh)=>{
        attempts.push(page);
        if(page===1) return {...ready([other[0]]),more:true};
        if(!refresh) return {...outageResult,url:invoke(helperUrls,'ebaySearchUrl',q,page)};
        return recovered ? {...ready([other[1]]),page} : {state:'unavailable',disconnected:true,sales:[]};
      }},null,null);
      const r=card.directEbay.result;
      assert.deepEqual(attempts,[1,2,2]);
      assert.equal(r.sales[0].id,other[0].id);
      assert.equal(r.issues.some(i=>i.code==='helper'),!recovered);
      assert.equal(r.issues.some(i=>i.code==='service-error'&&i.page===2),!recovered,name);
      const html=invoke(ctx,'floorDirectSearchHtml',card);
      assert.equal(html.includes('Open failed helper search · page 2'),!recovered);
      assert.equal(html.includes('eBay error page'),!recovered);
    }
  }
  const interruptedScar = makeScar();
  const visits = [];
  await invoke(ctx,'runFloorEbaySearch',interruptedScar,()=>{},()=>false,{search:async(q,page,refresh)=>{
    visits.push([page,!!refresh]);
    return page===1 ? {...ready([other[0]]),more:true} : {...outageResult,url:invoke(helperUrls,'ebaySearchUrl',q,page)};
  }},null,propose);
  assert.deepEqual(visits,[[1,false],[2,false],[2,true]]);
  assert.equal(interruptedScar.directEbay.result.interruptedAt,2);
  assert.match(invoke(ctx,'floorDirectSearchHtml',interruptedScar),/Open failed helper search · page 2/);
  assert.equal(interruptedScar.directEbay.result.sales[0].id,other[0].id);
  assert.equal(proposals,1);
  // A retry on this card may have no working shared progress service.
  // Page one is still valid. Never start the clock over or save stale rows.
  const retryScan = async (item, cache=null) => {
    const pages=[];
    invoke(ctx,'prepareFloorSearchRetry',item);
    await invoke(ctx,'runFloorEbaySearch',item,()=>{},()=>false,{search:async(q,page)=>{
      pages.push(page);
      return {...ready([primarySale]),page};
    }},cache,null);
    return pages;
  };
  const prefix = interruptedScar.directEbay.prefix;
  const cloneRetry = () => ({...interruptedScar,directEbay:{...interruptedScar.directEbay,prefix}});
  const expired=cloneRetry(), renamed=cloneRetry(), changed=cloneRetry(), changedId=cloneRetry();
  const writes=[];
  assert.deepEqual(await retryScan(interruptedScar,async(route,opts)=>{
    if(opts.method==='POST') writes.push(route);
    return {now:Math.floor(Date.now()/1000),entry:null};
  }),[2]);
  assert.deepEqual(writes,[],'Browser recovery cannot refresh a shared timestamp');
  assert.equal(interruptedScar.directEbay.result.sales.length,2);
  assert.equal(interruptedScar.directEbay.result.resumedPages,1);
  assert.equal(interruptedScar.directEbay.result.issues.some(i=>i.code==='service-error'),false);
  assert.equal(interruptedScar.directEbay.result.partial,false);
  assert.equal(interruptedScar.directEbay.result.rankedStart,prefix.page.rankedStart);
  assert.deepEqual(await retryScan(interruptedScar),[1],'Optional refresh restarts a completed scan');
  expired.directEbay.prefix={...prefix,page:{...prefix.page,rankedStart:Date.now()-300001}};
  renamed.product={...scarface,'product-name':'God of War'};
  changed.condition='loose';
  changedId.product={...scarface,id:'902'};
  for(const item of [expired,renamed,changed,changedId])
    assert.deepEqual(await retryScan(item),[1],'Never borrow progress for another search, product, grade or expired window');
  // Each explicit refresh should fetch identical clean ranked pages once.
  // Editions must still select their own matches and request further pages.
  for (const mode of ['fresh','wrong-market','stale','missing-url','partial','wrong-order','malformed']) {
    const item={...base(),sales:{cib:[]},directEbay:null};
    const date=new Date().toISOString().slice(0,10);
    const primary={...sold,date,conditionText:'Pre-Owned'};
    const regular={...primary,id:'356524439975',url:'https://www.ebay.com/itm/356524439975',title:'The Order 1886 PS4 CIB'};
    const pages=[];
    const scan=async()=>{
      invoke(ctx,'prepareFloorSearchRetry',item);
      await invoke(ctx,'runFloorEbaySearch',item,()=>{},()=>false,{search:async(q,page,refresh)=>{
        assert.equal(refresh,true);
        pages.push(page);
        const response={...ready([page===1?primary:regular]),page,more:page===1,
          url:invoke(helperUrls,'ebaySearchUrl',q,page),checkedAt:Math.floor(Date.now()/1000)};
        if (pages.length===1) {
          if(mode==='wrong-market') response.url=invoke(helperUrls,'ebaySearchUrl',q,page,'price',true);
          if(mode==='stale') response.checkedAt-=300;
          if(mode==='missing-url') delete response.url;
          if(mode==='partial') response.partial=true;
          if(mode==='wrong-order') response.order='recent';
          if(mode==='malformed') response.sales.push({...primary,price:0});
        }
        return response;
      }},null,null);
    };
    await scan();
    const retry=['partial','wrong-order','malformed'].includes(mode);
    assert.deepEqual(pages,mode==='fresh'?[1,2]:retry?[1,1,1,2]:[1,1,2],mode);
    const {result,standard}=item.directEbay;
    assert.equal(result.pages,1);
    assert.equal(standard.result.pages,2);
    assert.ok(result.stoppedAtMatch && standard.result.stoppedAtMatch);
    if(mode==='fresh'){
      assert.notEqual(result.sales[0],standard.result.sales[0]);
      assert.equal(standard.result.rankedStart,result.rankedStart);
      await scan();
      assert.deepEqual(pages,[1,2,1,2],'The next explicit refresh gets new pages');
    }
  }
  // A disconnect on the baseline search must leave the edition alone.
  const edition={...base(),sales:{cib:[]},directEbay:null};
  const comparePages=[];
  const comparisonHelper={search:async(q,page)=>{
    comparePages.push(page);
    if(comparePages.length===1) return ready([sold]);
    if(comparePages.length===2) return {...ready([other[0]]),more:true};
    if(comparePages.length===3) return {state:'unavailable',sales:[]};
    return {...ready([scarRow(99,'The Order 1886 PS4 CIB')]),page};
  }};
  const compare=()=>invoke(ctx,'runFloorEbaySearch',edition,()=>{},()=>false,comparisonHelper,null,null);
  await compare();
  const completedEdition=edition.directEbay.result;
  assert.equal(edition.directEbay.standard.result.interruptedAt,2);
  invoke(ctx,'prepareFloorSearchRetry',edition);
  await compare();
  assert.deepEqual(comparePages,[1,1,2,2]);
  assert.equal(edition.directEbay.result,completedEdition);
  assert.equal(edition.directEbay.standard.result.sales.length,2);
  assert.equal(edition.directEbay.standard.result.interruptedAt,undefined);
  const xbox=makeScar({...scarface,'console-name':'Xbox'});
  await scanScar(xbox);
  assert.equal(scarQueries.at(-1),'Scarface Xbox');
  assert.equal(proposals,1,'Already-short Xbox query needs no model request');
  const enough=makeScar();
  enough.directEbay={condition:'cib',result:ready([primarySale,recovered,scarRow(9,primarySale.title)])};
  await scanScar(enough);
  assert.equal(proposals,1,'Three distinct recent matches are sufficient');
  {
    const p={...scarface,'product-name':'Metal Gear Solid 2','cib-price':1499,
      otherCatalogTitles:['metal gear solid 2 sons liberty','metal gear solid 2 substance','metal gear solid 3 snake eater']};
    const c=makeScar(p), queries=[];
    assert.equal(invoke(ctx,'floorQuickPricing',c),true);
    c.researchRequested=true;
    const black={...scarRow(80,'Metal Gear Solid 2 Sons of Liberty PS2 PlayStation 2 Complete CIB Black Label'),
      id:'158312276549',url:'https://www.ebay.com/itm/158312276549',price:5995,shipping:1020};
    const noise=['The Document Of Metal Gear Solid 2 PS2 Complete CIB Near Mint',
      'Metal Gear Solid 2 Substance - Sony Playstation 2 PS2 Pristine Tested',
      'Metal Gear Solid 2: Sons of Liberty (Sony PS2, 2001), W/ Substance and Document.'].map((t,i)=>scarRow(81+i,t));
    await invoke(ctx,'runFloorEbaySearch',c,()=>{},()=>false,{search:async q=>{
      queries.push(q);
      return ready(queries.length===1?[black,...noise]:[black]);
    }},null,async()=>({keep:[0,3]}));
    assert.deepEqual(queries,['Metal Gear Solid 2 PS2','Metal Gear Solid 2 Sons of Liberty PS2']);
    const match=rows(c).filter(s=>!s.odd);
    assert.equal(match.length,1);
    assert.equal(match[0].price,7015);
    assert.equal(match[0].outlier.pcLimit,4697);
    assert.equal(invoke(ctx,'floorEbayResult',match[0],p,{...black,conditionText:'Very Good'},'cib').state,'sold');
    const research={...makeScar(p),researchRequested:true};
    const direct=scarRow(101,'Metal Gear Solid 2 PS2 CIB PlayStation 2 2001 Tested and Working FAST SHIPPING');
    const titled=scarRow(102,'Metal Gear Solid 2 Sons of Liberty PS2 PlayStation 2 Complete CIB W/ Reg Card');
    direct.price=3399; direct.shipping=0;
    titled.price=2299;
    research.sales.cib=[103,104,105].map(n=>({...scarRow(n,titled.title),price:1699}));
    const reads=[];
    const scan=()=>invoke(ctx,'runFloorEbaySearch',research,()=>{},()=>false,{search:async q=>{
      reads.push(q);
      return ready(q===queries[0]?[direct]:[direct,titled,...noise]);
    }},null,async()=>{throw Error('The PS2 retail subtitle is already known');});
    await scan();await scan();
    assert.deepEqual(reads,queries);
    assert.match(invoke(ctx,'floorDirectSearchHtml',research),/5 unique listings before filtering .*1 primary, 4 short search only.*1 primary page\b/);
    assert.match(invoke(ctx,'floorDirectSearchHtml',c),/4 unique listings before filtering .*4 primary, 0 short search only/);
    assert.equal(rows(research).filter(s=>!s.odd&&!s.outlier).length,5);
    research.targetedEbay={serviceError:true};
    const held=rows(research);
    const html=invoke(ctx,'floorSalesHtml',research,held,{});
    assert.ok(html.includes('Matching listings awaiting verification (5)'));
    assert.equal(invoke(ctx,'floorSalesSections',held,{}).eligible.length,0);
    assert.equal(invoke(ctx,'floorSaleGroup',held.find(s=>s.id===titled.id)),'interrupted');
  }
  // A transient suggestion outage does not invalidate the built-in platform spelling.
  for(const [name,system,num] of [['Blood Omen Legacy of Kain','Playstation',1],['Tekken 4','Playstation 2',2],['Ratchet Deadlocked','Playstation 2',2]]) {
    const p={...scarface,'product-name':name,'console-name':system};
    const primary=name+' PS'+num, alternate=name+' PlayStation '+num;
    for(const status of [503,0,429,403]){
      const c=makeScar(p), calls=[];
      const find=()=>invoke(ctx,'runFloorEbaySearch',c,()=>{},()=>false,{search:async(q,page,refresh,signal,worldwide)=>{
        calls.push([q,page,worldwide]);
        return ready(q===primary?[]:[scarRow(88,alternate+' Complete CIB'),scarRow(89,alternate+' Manual Only')]);
      }},null,async()=>{throw Object.assign(Error('API credits exhausted.'),{status,networkError:!status});});
      await find();await find();
      const temporary=status===503||!status;
      assert.deepEqual(calls,[[primary,1,false],...(temporary?[[alternate,1,false]]:[])],name+' '+status);
      if(temporary){
        const usable=rows(c).filter(s=>!s.odd&&!s.outlier);
        assert.equal(usable.length,1);
        assert.equal(usable[0].verification.state,'search');
        assert.equal(usable[0].title,alternate+' Complete CIB');
      }
    }
  }
  for (const [name,system,number] of [['Blood Omen Legacy of Kain','Playstation',1],['Tekken 4','Playstation 2',2]]) {
    const p={...scarface,'product-name':name,'console-name':system};
    const primary=name+' PS'+number, expanded=name+' PlayStation '+number;
    const card=scarRow(90,expanded+' Complete CIB');
    for (const mode of ['same','changed','offer','catalog','moved']) {
      const c=makeScar(p), queries=[];
      if (mode==='catalog') c.sales.cib=[91,92,93].map(n=>({...scarRow(n,card.title),price:2000}));
      let refresh=false;
      const scan=()=>invoke(ctx,'runFloorEbaySearch',c,()=>{},()=>false,{search:async q=>{
        queries.push(q);
        if(q===primary)return ready(refresh&&mode==='moved'?[card]:[]);
        return ready([!refresh?card:mode==='changed'?{...card,price:5100}:mode==='offer'?{...card,state:'offer'}:card]);
      }},null,async()=>({keep:[]}));
      await scan();
      assert.deepEqual(queries,[primary,expanded],mode);
      assert.match(invoke(ctx,'floorDirectSearchHtml',c),/1 unique listing before filtering .*0 primary, 1 short search only/);
      const row=rows(c).find(s=>s.id===card.id);
      assert.equal(row.verification.state,'search');
      assert.equal(invoke(ctx,'floorEbayResult',row,p,card,'cib').state,'sold');
      if(mode==='catalog')continue;
      const proof={state:'unknown',skipped:true,retryUnreadable:true,price:row.price};
      c.ebayChecks={results:{[card.id]:proof}};
      assert.equal(invoke(ctx,'floorEbayCandidates',c,1).length,0);
      invoke(ctx,'prepareFloorSearchRetry',c);
      refresh=true;
      await scan();
      const next=invoke(ctx,'floorEbayCandidates',c,1);
      assert.equal(next.length,mode==='same'||mode==='moved'?1:0,mode);
      if(next.length) assert.equal(next[0].prior,proof);
      assert.equal(c.ebayChecks.results[card.id],proof);
    }
  }
  for (const [name,platform,bad,good,expected] of [
    ['Wii Sports Resort','Wii',[0],[0,1],'Wii Sports'],
    ['Mario Kart Wii','Wii',[2],[0,1],'Mario Kart Wii'],
    ['Nintendo Switch Sports','Nintendo Switch',[0,1],[2],'Sports Nintendo Switch'],
    ['Sega Rally Championship','Sega Saturn',[0],[0,1],'Sega Rally Sega Saturn'],
  ]) {
    const p = {...scarface,'product-name':name,'console-name':platform};
    for (const keep of [bad,good]) {
      const queries=[];
      const helper={search:async q=>{queries.push(q);return ready([]);}};
      await invoke(ctx,'runFloorEbaySearch',makeScar(p),()=>{},()=>false,helper,null,async()=>({keep}));
      const primary=invoke(ctx,'floorEbaySearchQuery',p);
      assert.deepEqual(queries,keep===bad?[primary]:[primary,expected],name);
    }
  }
  const numbered={...scarface,'product-name':'Metal Gear Solid 3: Snake Eater'};
  assert.equal(invoke(ctx,'floorShortQuery',numbered,[0,1]),'');
  assert.equal(invoke(ctx,'floorShortQuery',scarface,[0,99]),'');
  // An explicit refresh can replace a price under the same listing ID.
  // A matching title alone never verifies the new amount.
  for (const change of [{price:4900},{shipping:999},{price:4900,state:'offer'},{price:4900,title:recovered.title}]) {
    const c=makeScar();
    const scan=card=>invoke(ctx,'runFloorEbaySearch',c,()=>{},()=>false,{search:async()=>ready([card])},null,null);
    await scan(primarySale);
    const proof=invoke(ctx,'floorEbayResult',rows(c)[0],c.product,primarySale,c.condition);
    assert.equal(proof.state,'sold');
    proof.photoMatched=true;
    c.ebayChecks={results:{[primarySale.id]:proof}};
    invoke(ctx,'prepareFloorSearchRetry',c);
    await scan({...primarySale,...change});
    assert.ok(rows(c)[0].odd);
    const candidates=invoke(ctx,'floorEbayCandidates',c,1);
    assert.equal(candidates.length,change.state||change.title?0:1);
    if(candidates.length)assert.equal(candidates[0].prior,proof);
    assert.equal(c.ebayChecks.results[primarySale.id],proof);
  }
  // A failed ranked refresh must respect a newer identical hidden offer
  // from the shared snapshot, including previously verified fallback rows.
  for(const [name,platform,title] of [
    ['Tekken 4','Playstation 2','Tekken 4 PS2 Complete CIB'],
    ['Blood Omen Legacy of Kain','Playstation','Blood Omen Legacy of Kain PS1 CIB']
  ]) for(const mode of ['same','changed','stale','invalid','short','later-page','timeout']) {
    const c=makeScar({id:'982','product-name':name,'console-name':platform,'cib-price':3500});
    const card={...primarySale,title}, low={...recovered,title,price:3300};
    const initial=mode==='short'?[low]:[card,low];
    await invoke(ctx,'runFloorEbaySearch',c,()=>{},()=>false,{search:async()=>ready(initial)},null,null);
    if(mode==='short') c.directEbay.shortSearch={query:name,sales:[card]};
    c.ebayChecks={results:{[card.id]:{state:'sold',price:card.price},[low.id]:{state:'sold',price:low.price}}};
    assert.ok(rows(c).some(r=>r.id===card.id&&!r.odd));
    const prior=c.directEbay, now=Math.floor(Date.now()/1000);
    const offer={...card,state:'offer',price:mode==='changed'?4100:card.price};
    const snapshot={checkedAt:mode==='invalid'?now+60:now-(mode==='stale'?361:1),more:false,coverageId:null,sales:[offer]};
    const cache=async(route,{params,method})=>{
      assert.notEqual(method,'POST');
      return {now,fresh:true,entry:route==='ebay/sales-cache'&&!params.query.startsWith('[')?snapshot:null};
    };
    invoke(ctx,'prepareFloorSearchRetry',c);
    let release;
    const read=invoke(ctx,'runFloorEbaySearch',c,()=>{},()=>false,{search:async(q,p)=> {
      if(mode==='timeout')return new Promise(resolve=>{release=resolve;});
      if(mode==='later-page'&&p===1)return {...ready([other[0]]),more:true};
      return mode==='same'?outageResult:{state:'unknown',sales:[]};
    }},cache,null);
    if(mode==='timeout'){
      await flush();
      const win=c.marketWindow={condition:'cib',controller:new AbortController(),ebayController:new AbortController()};
      invoke(ctx,'expireFloorMarket',c,win);
      release(ready([]));
    }
    await read;
    const row=rows(c).find(s=>s.id===card.id);
    if(mode==='later-page'){assert.ok(!row);assert.equal(c.directEbay.result.interruptedAt,2);}
    else {
      const blocked=!['changed','invalid'].includes(mode);
      assert.equal(!!row.odd,blocked,name+' failed refresh '+mode);
      assert.equal(row.searchVerification.state,blocked?'offer':'search');
      assert.ok(rows(c).some(s=>s.id===low.id&&!s.odd),name+' lower verified card '+mode);
    }
    assert.equal((mode==='short'?prior.shortSearch.sales:prior.result.sales)[0].state,'sold');
  }
  // A staff refresh that gets no valid page must not erase the last
  // checked sale or forget evidence from a secondary query. New evidence
  // always wins, including a genuine empty result and a hidden offer.
  for (const [name, platform] of [['Pikmin 1 + 2','Nintendo Switch'],['Gravity Rush','Playstation Vita'],
    ['Skies of Arcadia','Sega Dreamcast']]) {
    const p={id:'823','product-name':name,'console-name':platform,'cib-price':4600};
    const card={...primarySale,title:name+' '+platform+' CIB',price:3500,shipping:1040};
    const c=makeScar(p);
    c.sales.cib=[{title:card.title,date:card.date,price:3500,url:'https://www.ebay.com/itm/180000000779'}];
    c.ebayChecks={results:{[card.id]:{state:'sold',price:3500},'180000000779':{state:'sold',price:3500}}};
    const read=helper=>invoke(ctx,'runFloorEbaySearch',c,()=>{},()=>false,helper,null,null);
    const refresh=helper=>{invoke(ctx,'prepareFloorSearchRetry',c);return read(helper);};
    await read({search:async()=>({...ready([card]),partial:true,skipped:1})});
    assert.equal(rows(c)[0].verification.state,'sold',name);
    assert.equal(result(c).r.price,4500,name);
    assert.equal(c.directEbay.result.url,invoke(ctx,'floorLinks',p,'cib').ebay);
    const start=c.directEbay.openedAt;
    let calls=0;
    await refresh({search:async(q,page,retry)=>{calls++;return retry?outageResult:{...ready([]),page:3};}});
    assert.equal(calls,2);
    assert.equal(result(c).r.price,4500,name);
    assert.equal(rows(c)[0].verification.state,'sold');
    assert.equal(result(c).b.searchReview,true);
    assert.match(invoke(ctx,'floorDirectSearchHtml',c),/Earlier results retained/);
    assert.match(invoke(ctx,'floorDirectSearchHtml',c),/eBay error page/);
    await refresh(null);
    assert.equal(c.directEbay.openedAt,start);
    assert.equal(rows(c)[0].price,4540);
    let done;
    const late=refresh({search:()=>new Promise(resolve=>{done=resolve;})});
    await flush();
    const win=c.marketWindow={condition:'cib',expired:false,controller:new AbortController(),ebayController:new AbortController()};
    invoke(ctx,'expireFloorMarket',c,win);
    done(ready([{...card,state:'offer'}]));
    await late;
    assert.equal(rows(c)[0].price,4540);
    assert.equal(rows(c)[0].verification.state,'sold');
    assert.equal(c.directEbay.openedAt,start);
    c.marketWindow=null;
    await refresh({search:async()=>ready([{...card,state:'offer'}])});
    assert.ok(rows(c).find(s=>s.id===card.id).odd,'A successful update replaces prior evidence');
    assert.doesNotMatch(invoke(ctx,'floorDirectSearchHtml',c),/Earlier results retained/);
    await refresh({search:async()=>ready([])});
    assert.equal(rows(c).some(s=>s.directEbay),false);
    assert.equal(result(c).r.price,3500,'A verified empty result may return to the lower catalog sale');
    for (const why of ['expired','id','title','condition']) {
      const change=makeScar(p);
      const scan=answer=>invoke(ctx,'runFloorEbaySearch',change,()=>{},()=>false,{search:async()=>answer},null,null);
      await scan(ready([card]));
      if (why==='expired') change.directEbay.openedAt=Date.now()-300001;
      if (why==='id') change.product={...p,id:'822'};
      if (why==='title') change.product={...p,'product-name':name+' [Limited Edition]'};
      if (why==='condition') change.condition='loose';
      invoke(ctx,'prepareFloorSearchRetry',change);
      await scan({state:'unavailable',sales:[]});
      assert.equal(change.directEbay.result.sales.length,0,why);
    }
  }
  {
    const c=makeScar();
    const hidden={...primarySale,state:'offer'};
    await invoke(ctx,'runFloorEbaySearch',c,()=>{},()=>false,{
      search:async q=>ready(q==='Scarface PS2'?[hidden,recovered]:[primarySale])
    },null,async()=>({keep:[0]}));
    invoke(ctx,'prepareFloorSearchRetry',c);
    await invoke(ctx,'runFloorEbaySearch',c,()=>{},()=>false,{search:async()=>({state:'unavailable',sales:[]})},null,null);
    assert.ok(rows(c).find(s=>s.id===primarySale.id).odd);
    assert.equal(rows(c).find(s=>s.id===recovered.id).price,6000);
  }
  // Manual refresh must bypass the worker's five-minute page cache and
  // twenty-second timeout cache. A fresh query can lose an offer marker
  // or miss the only confirmed short-only original during an outage.
  for (const [name,system] of [['Castlevania Symphony of the Night','Playstation'],['Horizon Forbidden West','Playstation 5']]) {
    const p={...scarface,'product-name':name,'console-name':system};
    const small=invoke(ctx,'floorShortQuery',p,[0,1]);
    const item=scarRow(60,name+' '+system+' Complete CIB');
    const visible={...item,price:8000}, hidden={...visible,state:'offer'};
    const extra={...scarRow(61,item.title),price:6100};
    const lower={...scarRow(62,item.title),price:3000};
    for (const mode of ['offline','unconfirmed','partial','removed','offer','relisted','old','changed','wrong','no-proposal','suggestion-failed','suggestion-expired','suggestion-removed']) {
      let stage=0;
      const c=makeScar(p),reads=[];
      const get=()=>invoke(ctx,'runFloorEbaySearch',c,()=>{},()=>false,{
        search:async(q,page,refresh,signal,worldwide)=>{
          assert.equal(worldwide,false,'Both ranked and short searches use North America');
          const alternate=stage && mode==='no-proposal' && system==='Playstation' && q===name+' PlayStation 1';
          reads.push([alternate?'expanded':q===small,!!refresh]);
          if(q!==small)return ready([stage && mode==='relisted'?{...visible,date:new Date(Date.now()-86400000).toISOString().slice(0,10),price:7950}:visible,lower]);
          if(!stage)return {...ready([extra,hidden]),checkedAt:Math.floor(Date.now()/1000)};
          if(mode==='removed'||mode==='relisted'||mode==='suggestion-removed')return ready([]);
          if(mode==='offer')return ready([{...extra,state:'offer'}]);
          if(mode==='changed')return ready([{...extra,price:2125}]);
          if(mode==='wrong')return ready([{...extra,title:'Unrelated game Xbox 360'}]);
          if(mode==='partial')return {...ready([]),partial:true,skipped:1};
          return {state:'unknown',sales:[]};
        }
      },null,async()=>{
        if(stage && mode.startsWith('suggestion-'))throw Object.assign(Error('Unavailable'),{status:503});
        return {keep:stage && mode==='no-proposal'?[]:[0,1]};
      });
      await get();await get();
      const old=rows(c).find(s=>s.id===extra.id);
      assert.equal(old.price,6600);
      assert.ok(rows(c).find(s=>s.id===item.id).odd);
      if(mode!=='unconfirmed')c.ebayChecks={results:{[extra.id]:invoke(ctx,'floorEbayResult',old,p,extra,'cib')}};
      if(mode==='old'||mode==='suggestion-expired')c.directEbay.shortSearch.readAt=Date.now()-300001;
      const issued=c.directEbay.shortSearch.readAt;
      stage++;
      invoke(ctx,'prepareFloorSearchRetry',c);
      await get();await get();
      const followup=mode==='no-proposal' && system==='Playstation' ? [['expanded',true]]
        : ['no-proposal','suggestion-expired'].includes(mode)?[]:[[true,true]];
      assert.deepEqual(reads,[[false,false],[true,false],[false,true],...followup]);
      const refreshed=rows(c).find(s=>s.id===item.id);
      assert.equal(refreshed.searchVerification.state,mode==='relisted'?'search':'offer',mode);
      const kept=['offline','partial','suggestion-failed'].includes(mode);
      assert.equal(!!c.directEbay.shortSearch.retained,kept,mode);
      assert.equal(invoke(ctx,'floorSearchReviewWarnings',c).some(w=>/Earlier confirmed sales retained/.test(w.label)),kept);
      assert.equal(rows(c).some(s=>s.id===extra.id&&s.price===6600&&!s.odd),kept,mode);
      if(kept){
        assert.equal(c.directEbay.shortSearch.readAt,issued);
        assert.equal(rows(c).find(s=>s.id===extra.id).verification.state,'sold');
      }
    }
  }
  const failedShort=makeScar();
  await invoke(ctx,'runFloorEbaySearch',failedShort,()=>{},()=>false,{
    search:async q=>q==='Scarface PS2' ? outageResult : ready([primarySale])
  },null,propose);
  assert.equal(failedShort.directEbay.shortSearch.serviceError,true);
  assert.equal(failedShort.directEbay.result.sales[0].id,primarySale.id);
  assert.doesNotMatch(invoke(ctx,'floorDirectSearchHtml',failedShort),/0 short search only/);
  assert.equal(invoke(ctx,'floorSearchReviewWarnings',failedShort)[0].label,'Short search: eBay error page');
  assert.equal(invoke(ctx,'floorResult',failedShort).b.searchReview,true);
  const stale=makeScar();
  stale.directEbay={condition:'cib',result:ready([])};
  await invoke(ctx,'runFloorEbaySearch',stale,()=>{},()=>false,{search:async()=>{stale.condition='loose';return ready([recovered]);}},null,propose);
  assert.equal(stale.directEbay.shortSearch,undefined);
  vm.runInContext('floorAiSet = false',ctx);
}
(async () => {
  // Stagger the readers so the helper's in-flight dedupe cannot conceal
  // duplicate New/CIB requests. An eBay service page is never cached there.
  const originalTimer=ctx.setTimeout;
  // Cancelling an item during item recovery must not open another tab.
  {
    let release, reads=0;
    ctx.setTimeout=(fn,ms)=>{assert.equal(ms,3000);release=fn;};
    const helper={search:async()=>outageResult,checkTargeted:async()=>{reads++;return sold;}};
    const abort=new AbortController();
    const c={product,condition:'cib',marketWindow:{condition:'cib',ebayController:abort}};
    await invoke(ctx,'floorPacedEbayRead',helper,null,async()=>outageResult);
    const pending=invoke(ctx,'floorComparisonItem',c,helper,sold.url,false);
    const other=invoke(ctx,'floorComparisonItem',{...c,marketWindow:null},helper,sold.url,false);
    assert.equal(reads,0);
    abort.abort();release();
    assert.equal((await pending).reason,'cancelled');
    assert.equal((await other).id,sold.id);
    assert.equal(reads,1);
  }
  // Search and item checks recover independently, each with one probe across games.
  {
    let now=Date.now(), release, finish, calls=0;
    ctx.Date=class extends Date {static now(){return now;}};
    ctx.setTimeout=(fn,ms)=>{assert.equal(ms,3000);releases.push(fn);};
    const releases=[];
    const helper={search:async()=>{calls++;return outageResult;},
      checkTargeted:async()=>{calls++;return new Promise(resolve=>{finish=resolve;});}};
    const search=invoke(ctx,'floorComparisonReader',{product,condition:'cib'},helper);
    await search.search('Burnout 3 PS2',1,false);
    const item=invoke(ctx,'floorComparisonItem',{},helper,sold.url,false);
    await new Promise(setImmediate);
    assert.equal(calls,2, "Search delay must not stall item checks");
    finish({state:"unknown",reason:"ebay-service-error"});
    await item;
    const queued=search.search("Kuon PS2",1,false);
    assert.equal(releases.length,2);
    releases.forEach(fn=>fn());
    await queued;
    assert.equal(calls,3);
    assert.equal(invoke(ctx,'floorEbayCooldown',helper),0);
    await invoke(ctx,'floorPacedEbayRead',helper,null,async()=>outageResult);
    const timers=[];
    ctx.setTimeout=(fn,ms)=>{assert.equal(ms,8100);timers.push(fn);};
    const cases=['both','search','items','changed','typed','manual','cancelled'].map(mode=>{
      const c={product,condition:'cib',marketWindow:{condition:'cib'},
        directEbay:{condition:'cib',result:{state:'unknown',issues:mode==='items'?[]:[{code:'service-error'}]}},
        targetedEbay:{serviceError:mode!=='search'}};
      ctx.activeCard=c;
      vm.runInContext('floorCur=activeCard',ctx);
      let renders=0;
      const schedule=()=>invoke(ctx,'floorScheduleEbayRecovery',c,helper,()=>renders++);
      assert.ok(schedule());assert.ok(schedule());
      return {mode,c,schedule,count:()=>renders};
    });
    assert.equal(timers.length,cases.length);
    now+=7999;
    assert.equal((await search.search('Mario Kart 8 Deluxe Switch',1,true)).paused,true);
    assert.equal(calls,3,'Changing game or requesting a refresh cannot create another burst');
    now++;
    for(const [i,{mode,c,schedule,count}] of cases.entries()){
      ctx.activeCard=c;
      vm.runInContext('floorCur=activeCard',ctx);
      if(mode==='changed') c.condition='loose';
      if(mode==='typed') c.typed=1999;
      if(mode==='manual') c.directEbay=null;
      if(mode==='cancelled') vm.runInContext('floorCur=null',ctx);
      timers[i]();
      assert.equal(count(),i<3?1:0,mode);
      if(i<3){
        assert.equal(!!c.forceRankedEbaySearch,mode!=='items');
        assert.equal(c.targetedEbay===null,mode!=='search');
      }
      assert.equal(schedule(),false);
    }
    // A parallel verification can finish after the search backoff expires.
    // The unchanged card still gets one retry, even on a late render.
    for (const kind of ['search','item']) {
      const late={product,condition:'cib',marketWindow:{condition:'cib'},
        directEbay:{condition:'cib',result:{issues:kind==='search'?[{code:'service-error'}]:[]}},
        targetedEbay:{running:true,serviceError:kind==='item'}};
      ctx.activeCard=late;
      vm.runInContext('floorCur=activeCard',ctx);
      let fire, renders=0;
      ctx.setTimeout=(fn,ms)=>{assert.equal(ms,100);fire=fn;};
      const schedule=()=>invoke(ctx,'floorScheduleEbayRecovery',late,helper,()=>renders++);
      assert.equal(schedule(),false);
      now+=3500;
      late.targetedEbay.running=false;
      assert.equal(schedule(),true,'Late '+kind+' completion must not skip recovery');
      fire();
      assert.equal(renders,1);
      assert.equal(schedule(),false);
    }
    // One recovery budget for New and its independent CIB comparison.
    for (const mode of ['search','item','both','shared','short','replaced','manual','busy','edited']) {
      const ps1=mode==='item'||mode==='short';
      const c={condition:'new',marketWindow:{condition:'new'},sales:{new:[],cib:[]},
        product:{id:'485','product-name':ps1?'Blood Omen Legacy of Kain':'Tekken 4',
          'console-name':ps1?'Playstation':'Playstation 2','cib-price':3200,'new-price':6000}};
      const failed={state:'unknown',issues:[{code:'service-error'}]};
      const primary=c.directEbay={condition:'new',result:mode==='shared'?failed:ready([sold])};
      const original=c.targetedEbay={};
      const cib=c.cibComparison=invoke(ctx,'floorCibCur',c);
      const checked=cib.ebayChecks={results:{[sold.id]:{state:'sold'}}};
      cib.directEbay={condition:'cib',result:['item','short'].includes(mode)?ready([]):failed};
      if(mode==='short') cib.directEbay.shortSearch={serviceError:true};
      cib.targetedEbay={serviceError:['item','both'].includes(mode)};
      ctx.activeCard=c;
      vm.runInContext('floorCur=activeCard',ctx);
      let fire,scheduled=0,renders=0;
      ctx.setTimeout=(fn,ms)=>{assert.equal(ms,100);scheduled++;fire=fn;};
      const schedule=()=>invoke(ctx,'floorScheduleEbayRecovery',c,helper,()=>renders++);
      assert.ok(schedule(),'Comparison-only failure should recover: '+mode);
      assert.ok(schedule());
      assert.equal(scheduled,1);
      if(mode==='replaced') c.cibComparison={...cib};
      if(mode==='manual') cib.directEbay=null;
      if(mode==='busy') cib.targetedEbay.running=true;
      if(mode==='edited') c.typed=5500;
      fire();
      const cancelled=['replaced','manual','busy','edited'].includes(mode);
      assert.equal(renders,cancelled?0:1,mode);
      assert.equal(c.directEbay===primary,mode!=='shared');
      assert.equal(c.targetedEbay,original);
      assert.equal(cib.ebayChecks,checked);
      if(!cancelled) {
        assert.equal(cib.directEbay===null,mode!=='item');
        assert.equal(cib.targetedEbay===null,['item','both'].includes(mode));
        assert.equal(schedule(),false);
      }
    }
    vm.runInContext('floorCur=null',ctx);
    helper.search=async()=>{calls++;return ready([sold]);};
    assert.equal((await search.search('Kuon PS2',1,false)).state,'ready');
    assert.equal(invoke(ctx,'floorEbayCooldown',helper),0);
    assert.equal(calls,4);
    ctx.Date=Date;
  }
  ctx.setTimeout=(fn,ms)=>ms===1500 ? setImmediate(fn) : originalTimer(fn,ms);
  for(const [name,system] of [['Pikmin 1 + 2','Nintendo Switch'],['Mischief Makers','Nintendo 64'],['Puppeteer','Playstation 3']]) {
    const makeNew=()=>({product:{id:'453','product-name':name,'console-name':system,'cib-price':4600,'new-price':8000},
      condition:'new',sales:{cib:[],new:[]},amazon:{found:false},marketWindow:{condition:'new'}});
    const grade=(id,price,conditionText)=>({...sold,id,price,conditionText,date:new Date().toISOString().slice(0,10),
      url:'https://www.ebay.com/itm/'+id,shipping:0,title:name+' '+system+(conditionText==='Pre-Owned'?' CIB':' Brand New Sealed')});
    const items=[grade('123456789999',4500,'Pre-Owned'),grade('123456789888',8100,'Brand New')];
    let outage=true;
    const calls=[];
    const helper={search:async(q,page,refresh)=>{calls.push(refresh);return outage?outageResult:ready(items);}};
    const scan=c=>invoke(ctx,'runFloorEbaySearch',c,()=>{},()=>false,helper,null,null);
    const sealed=makeNew(),boxed=sealed.cibComparison=invoke(ctx,'floorCibCur',sealed);
    await scan(boxed);await scan(sealed);
    assert.deepEqual(calls,[false,true],name+' shares one delayed retry');
    for(const c of [sealed,boxed])assert.ok(invoke(ctx,'floorSearchServiceError',c.directEbay.result));
    outage=false;
    const resumeTime=Date.now()+60001;
    ctx.Date=class extends Date {static now(){return resumeTime;}};
    for(const c of [sealed,boxed])invoke(ctx,'prepareFloorSearchRetry',c);
    await scan(sealed);await scan(boxed);
    ctx.Date=Date;
    assert.deepEqual(calls,[false,true,false]);
    for(const [c,amount] of [[sealed,8100],[boxed,4500]]) {
      const eligible=rows(c).filter(x=>!x.odd);
      assert.equal(eligible.length,1);
      assert.equal(eligible[0].price,amount,name);
    }
    const next=makeNew();
    await scan(next);
    assert.equal(calls.length,4,'Another scan gets a new window');
    const companion=invoke(ctx,'floorCibCur',next);
    invoke(ctx,'prepareFloorSearchRetry',companion);
    await scan(companion);
    assert.equal(calls.length,5,'An explicit retry bypasses the earlier read');
    const separate=makeNew();
    const first=invoke(ctx,'floorComparisonReader',separate,helper);
    const second=invoke(ctx,'floorComparisonReader',invoke(ctx,'floorCibCur',separate),helper);
    await first.search('test',1,false);
    await second.search('test',2,false);
    await second.search('different',1,false);
    assert.equal(calls.length,8,'Both page and query must match');
    await second.search('test',1,false);
    assert.equal(calls.length,8);
  }
  ctx.setTimeout=originalTimer;
  await checkScarfaceShortSearch();
  const recent={product:{id:'12','product-name':'Example Adventure','console-name':'Nintendo Switch','release-date':new Date().toISOString().slice(0,10)},condition:'cib',amazon:{loading:true}};
  let fixedSearchCalls=0;
  await invoke(ctx,'runFloorEbaySearch',recent,()=>{},()=>false,{search:async()=>{fixedSearchCalls++;}});
  assert.equal(fixedSearchCalls,0,'Pending MSRP check skips automatic sold-search tabs');
  recent.amazon={found:false};
  await invoke(ctx,'runFloorEbaySearch',recent,()=>{},()=>false,{search:async()=>{fixedSearchCalls++;return ready([]);}});
  assert.equal(fixedSearchCalls,1,'Unavailable MSRP automatically resumes normal sold search instead of requiring staff input');

  const searchCur=()=>({...base(),product:{...wwe,'cib-price':3000},sales:{cib:[]},directEbay:undefined});
  for(const [title,system] of [['Blood Omen Legacy of Kain','Playstation'],['Tekken 4','Playstation 2']]){
    const paused={...searchCur(),product:{...wwe,id:'234','product-name':title,'console-name':system}};
    let opened=0;
    ctx.pausedHelper={search:async()=>{opened++;return ready([]);}};
    vm.runInContext('floorSearchPauses.set(pausedHelper,{until:Date.now()+8000})',ctx);
    await invoke(ctx,'runFloorEbaySearch',paused,()=>{},()=>false,ctx.pausedHelper,null,null);
    assert.equal(opened,0);
    const html=invoke(ctx,'floorDirectSearchHtml',paused);
    assert.match(html,/Search paused/);
    assert.doesNotMatch(html,/ebay-service-error|Open failed helper search|eBay error page/);
    assert.ok(invoke(ctx,'floorSearchServiceError',paused.directEbay.result),'Retain recovery eligibility');
    const labels=invoke(ctx,'floorSearchReviewWarnings',paused).map(w=>w.label).join(' ');
    assert.match(labels,/Search paused/);
    const short=invoke(ctx,'floorShortSearchIssues',{query:title,serviceError:true,paused:true});
    assert.equal(invoke(ctx,'floorSearchWarnings',short,paused.product)[0].label,'Search paused');
    // Keep earlier sales, but describe the latest attempt when the same
    // page alternates between local backoff and a real service error.
    const again={...searchCur(),product:paused.product};
    const scan=helper=>invoke(ctx,'runFloorEbaySearch',again,()=>{},()=>false,helper,null,null);
    await scan({search:async()=>ready([{...sold,date:new Date().toISOString().slice(0,10),title:title+' '+system+' Complete CIB'}])});
    const initial=again.directEbay.result;
    for(const blocked of [true,false,true]){
      invoke(ctx,'prepareFloorSearchRetry',again);
      const helper={search:async(q,page)=>({...outageResult,url:invoke(helperUrls,'ebaySearchUrl',q,page)})};
      if(blocked)vm.runInContext('floorSearchPauses.set(pausedHelper,{until:Date.now()+8000})',ctx);
      await scan(blocked?ctx.pausedHelper:helper);
      const warnings=invoke(ctx,'floorSearchReviewWarnings',again).map(w=>w.detail).join(' ');
      assert.equal(warnings.includes('Search paused'),blocked,title);
      assert.equal(warnings.includes('eBay error page'),!blocked,title);
      assert.equal(warnings.includes('Retried once'),!blocked,title);
      assert.equal(invoke(ctx,'floorDirectSearchHtml',again).includes('Open failed helper search'),!blocked);
      assert.equal(again.directEbay.result.sales[0].id,sold.id);
      assert.equal(opened,0);
    }
    assert.equal(initial.issues.length,0);
    delete ctx.pausedHelper;
  }
  // A register can stop live search tabs without suspending original checks.
  for(const [name,system] of [['Prince of Persia Sands of Time','Playstation 2'],['Blood Omen Legacy of Kain','Playstation']]){
    const game={...searchCur(),product:{...wwe,'product-name':name,'console-name':system}};
    const calls=[], ctrl=new AbortController();
    game.marketWindow={condition:'cib',ebayController:ctrl};
    const helper={search:async(q,page,refresh,signal)=>{
      calls.push(page);
      if(calls.length===1)return new Promise(resolve=>signal.addEventListener('abort',()=>resolve({state:'unknown',reason:'cancelled'})));
      return ready([]);
    },checkTargeted:async()=>({state:'ended',id:'123456789123'})};
    const scan=c=>invoke(ctx,'runFloorEbaySearch',c,()=>{},()=>false,helper,null,null);
    ctx.AbortController=AbortController;
    const task=scan(game);
    await flush();
    invoke(ctx,'setFloorSearchHold',true,game);
    await task;
    assert.equal(ctrl.signal.aborted,false);
    assert.equal(game.directEbay.loading,false);
    assert.match(invoke(ctx,'floorDirectSearchHtml',game),/Live eBay searches paused/);
    assert.equal(invoke(ctx,'floorSearchOutage',game.directEbay),false);
    assert.equal(result(game).b.ebayReview,true);
    const next={...game,directEbay:null};
    await scan(next);
    assert.deepEqual(calls,[1]);
    assert.equal((await invoke(ctx,'floorReadOriginal',game,helper,'https://www.ebay.com/itm/123456789123',false,false,null)).state,'ended');
    invoke(ctx,'setFloorSearchHold',false,next);
    await scan(next);
    assert.deepEqual(calls,[1,1]);
    assert.equal(next.directEbay.result.state,'ready');
    // Resume before the cancelled helper read has settled. The next render
    // should retry once, while another render must not start a third tab.
    calls.length=0;
    const fast={...game,directEbay:null};
    const inFlight=scan(fast);
    await flush();
    invoke(ctx,'setFloorSearchHold',true,fast);
    invoke(ctx,'setFloorSearchHold',false,fast);
    await inFlight;
    await scan(fast);
    await scan(fast);
    assert.deepEqual(calls,[1,1],name);
    assert.equal(fast.directEbay.result.state,'ready');
    delete ctx.AbortController;
  }
  const erroredSearch=searchCur(), outageCalls=[];
  await invoke(ctx,'runFloorEbaySearch',erroredSearch,()=>{},()=>false,{search:async(q,p,refresh)=>{
    outageCalls.push(!!refresh);
    return outageResult;
  }});
  assert.deepEqual(outageCalls,[false,true]);
  assert.equal(erroredSearch.directEbay.result.partial,true);
  assert.equal(erroredSearch.directEbay.result.issues.at(-1).code,'service-error');
  assert.match(invoke(ctx,'floorSearchWarnings',erroredSearch.directEbay.result,wwe)[0].label,/eBay error page/);
  const comp=(n,grade,title)=>({...sold,id:String(100000000000+n),url:`https://www.ebay.com/itm/${100000000000+n}`,title,conditionText:grade,price:5000-n*100,shipping:0});
  const day = offset => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);
  const anchor = { ...comp(10, 'Pre-Owned', 'WWE 2K20 PS4 CIB'), date: day(-8) };
  // A late short-result card changes a reviewed item's delivered total.
  // Revisit the original once. An accepted offer, a different transaction
  // or a new mismatch cannot increase the shelf price.
  for(const [game,system] of [['Juiced 2 Hot Import Nights','Playstation 3'],['Mario Tennis','GameBoy Color']]) {
    for(const mode of ['delivered','offer','changed','ended','free','stale']) {
      const p={'product-name':game,'console-name':system,'cib-price':2200};
      const card={...anchor,title:game+' '+system+' Complete CIB',price:3299,shipping:null};
      const other={...card,shipping:mode==='free'?0:699};
      if(mode==='offer')other.state='offer';
      if(mode==='changed')other.date=day(-5);
      if(mode==='stale')other.title+=' PAL';
      const c={...base(),product:p,sales:{cib:[]},directEbay:{condition:'cib',result:ready([card])}};
      const proof=invoke(ctx,'floorEbayResult',rows(c)[0],p,card,'cib');
      assert.equal(proof.state,'sold');
      c.ebayChecks={results:{[card.id]:{...proof,photoMatched:true}}};
      c.directEbay.shortSearch={sales:[other]};
      const reads=[];
      const helper={targetedAvailable:async()=>true,checkTargeted:async(url,signal,fresh)=>{
        reads.push(fresh);
        return {...card,state:mode==='ended'?'ended':'sold',confirmedUnsold:mode==='ended'};
      }};
      for(let pass=0;pass<2;pass++)await invoke(ctx,'runFloorTargetedEbay',c,()=>{},()=>false,helper);
      assert.deepEqual(reads,['delivered','ended'].includes(mode)?[true]:[],game+' '+mode);
      if(mode==='delivered')assert.equal(result(c).r.price,4000);
      else assert.notEqual(result(c).r.price,4000);
      assert.equal(card.shipping,null);
    }
  }
  // Replay the observed US Juiced 2 sale at the $15 research boundary.
  {
    const game={id:'123456','product-name':'Juiced 2 Hot Import Nights','console-name':'Playstation 3','cib-price':1500};
    const c={product:game,condition:'cib',sales:{cib:[]},quickPricingEnabled:true};
    const match=parse({title:'Juiced 2 Hot Import Nights PS3 Complete CIB',price:'$23.99',shipping:'+$6.50 delivery',
      condition:'Pre-Owned',sold:'Sold Sep 18, 2026',url:'https://www.ebay.com/itm/188909866321'});
    match.date=day(-10);
    const wrong=Array.from({length:10},(_,i)=>({...comp(i,'Pre-Owned','Juiced 2 Hot Import Nights Xbox 360 Complete'),date:day(-5)}));
    const requests=[], keys=[];
    const cache=async(route,{params})=>{keys.push(params);return {now:Math.floor(Date.now()/1000),entry:null};};
    const helper={search:async(q,p,r,s,worldwide)=>{
      requests.push([p,r,worldwide]);return {...ready([...wrong,match]),partial:true,skipped:1};},
      targetedAvailable:async()=>true,checkTargeted:async url=>url.includes(match.id) ? {...match,state:'sold'} : null};
    await invoke(ctx,'runFloorEbaySearch',c,()=>{},()=>false,helper,cache,null);
    assert.deepEqual(requests,[[1,false,false]],'North America discovery stays broad regardless of seller grade');
    assert.ok(keys.length && keys.every(k=>!('store' in k) && k.query.endsWith(' [NA]')));
    const legacy={product:game,condition:'cib',sales:{cib:[]}};
    const beforeLegacy=keys.length;
    await invoke(ctx,'runFloorEbaySearch',legacy,()=>{},()=>false,{...helper,northAmerica:false},cache);
    assert.equal(keys.length,beforeLegacy,'Older helpers cannot share worldwide offsets with filtered registers');
    assert.equal(legacy.directEbay.result.state,'ready');
    assert.ok(c.directEbay.result.partial && c.directEbay.result.issues.some(i=>i.code==='unreadable'));
    await invoke(ctx,'runFloorTargetedEbay',c,()=>{},()=>false,helper);
    assert.equal(c.ebayChecks.results[match.id].state,'sold');
    assert.equal(result(c).b.basis,3049);
    assert.equal(result(c).r.price,3000);
    const other=searchCur(), attempts=[];
    await invoke(ctx,'runFloorEbaySearch',other,()=>{},()=>false,{search:async(q,p,r)=>{
      attempts.push(r);return r ? ready([anchor]) : {...ready(wrong),partial:true,skipped:1};
    }},null,null);
    assert.deepEqual(attempts,[false,true],'Still retry if every card is mismatched');
  }
  const older = { ...comp(12, 'Pre-Owned', 'WWE 2K20 PS4 CIB'), date: day(-9) };
  const removedSale = { ...comp(11, 'Pre-Owned', 'WWE 2K20 PS4 CIB'), date: day(-1) };
  const newSale = { ...comp(7, 'Pre-Owned', 'WWE 2K20 PS4 CIB'), date: day(0) };
  const sameDaySale = { ...comp(13, 'Pre-Owned', 'WWE 2K20 PS4 CIB'), date: day(-2) };
  let now = Math.floor(Date.now() / 1000), entry = null;
  const ranked = [], recentPages = [], writes = [];
  // Partial pages, a deadline and repeated disconnects do not silently
  // erase earlier rows or remove their warnings on an explicit retry.
  // Expiry during the delayed retry must keep an observed service page.
  for (const [name,system] of [['Blood Omen Legacy of Kain','Playstation'],['Tekken 4','Playstation 2']]) {
    for (const mode of ['error','disconnect','wrong-url']) {
      const game={...searchCur(),product:{...wwe,id:'234','product-name':name,'console-name':system}};
      const win=game.marketWindow={condition:'cib',expired:false,ebayController:new AbortController()};
      const pages=[];
      const progress=()=>{
        if(game.directEbay?.retryPage===2 && !win.expired)invoke(ctx,'expireFloorMarket',game,win);
      };
      await invoke(ctx,'runFloorEbaySearch',game,progress,()=>false,{search:async(q,page)=>{
        pages.push(page);
        if(page===1)return {...ready([anchor]),more:true};
        if(mode==='disconnect')return {state:'unavailable',disconnected:true,sales:[]};
        return {...outageResult,url:invoke(helperUrls,'ebaySearchUrl',q,mode==='wrong-url'?1:2)};
      }},null,null);
      assert.deepEqual(pages,[1,2]);
      assert.equal(game.directEbay.timedOut,true);
      assert.equal(game.directEbay.result.sales[0].id,anchor.id);
      const text=invoke(ctx,'floorDirectSearchHtml',game);
      assert.match(text,/Search time limit reached/);
      assert.equal(text.includes('eBay error page'),mode!=='disconnect',name+' '+mode);
      assert.equal(text.includes('Open failed helper search · page 2'),mode==='error');
      assert.ok(!game.directEbay.result.retriedPages?.includes(2));
    }
  }
  {
    const game={...base(),sales:{cib:[]},directEbay:null};
    const win=game.marketWindow={condition:'cib',expired:false,ebayController:new AbortController()};
    let opened=0;
    await invoke(ctx,'runFloorEbaySearch',game,()=>{
      if(game.directEbay?.retryPage && !win.expired)invoke(ctx,'expireFloorMarket',game,win);
    },()=>false,{search:async(q,p)=>++opened===1?ready([sold]):{...outageResult,url:invoke(helperUrls,'ebaySearchUrl',q,p)}},null,null);
    assert.equal(opened,2);
    assert.equal(invoke(ctx,'floorSearchServiceError',game.directEbay.result),false);
    assert.match(invoke(ctx,'floorDirectSearchHtml',game),/Standard game: eBay error page.*Open failed helper search/);
  }
  const earlyTimeout=searchCur();
  let finishEarly;
  const earlyFlight=invoke(ctx,'runFloorEbaySearch',earlyTimeout,()=>{},()=>false,{
    search:async(q,p,refresh)=>refresh?new Promise(resolve=>{finishEarly=resolve;}):{...ready([anchor]),partial:true,skipped:1}
  },null,null);
  await flush();
  const earlyDeadline=earlyTimeout.marketWindow={condition:'cib',expired:false};
  assert.equal(invoke(ctx,'expireFloorMarket',earlyTimeout,earlyDeadline),true);
  finishEarly(ready([removedSale]));
  await earlyFlight;
  assert.equal(earlyTimeout.directEbay.result.sales[0].id,anchor.id,'A timeout during the retry retains the first readable cards');
  assert.equal(earlyTimeout.directEbay.prefix.page.pages,0);
  assert.equal(earlyTimeout.directEbay.result.partial,true);
  const waiting=searchCur(), waitingPages=[];
  let finish, restored=false;
  const waitHelper={search:async(q,page)=>{
    waitingPages.push(page);
    if(page===1) return {...ready([comp(1,'Pre-Owned','WWE 2K21 PS4 CIB')]),partial:true,more:true};
    if(!finish) return new Promise(resolve=>{finish=resolve;});
    return restored ? {...ready([anchor]),page} : {state:'unavailable',sales:[]};
  }};
  const waitScan=()=>invoke(ctx,'runFloorEbaySearch',waiting,()=>{},()=>false,waitHelper,null,null);
  const waitingFlight=waitScan();
  await flush();
  const deadline=waiting.marketWindow={condition:'cib',expired:false,controller:new AbortController(),ebayController:new AbortController()};
  assert.equal(invoke(ctx,'expireFloorMarket',waiting,deadline),true);
  finish({...ready([removedSale]),page:2});
  await waitingFlight;
  assert.equal(waiting.directEbay.result.sales.length,1);
  waiting.marketWindow=null;
  const started=waiting.directEbay.prefix.page.rankedStart;
  for(const up of [false,true]) {
    restored=up;
    invoke(ctx,'prepareFloorSearchRetry',waiting);
    await waitScan();
    assert.equal(waiting.directEbay.result.rankedStart,started);
    assert.equal(waiting.directEbay.result.sales.length,up?2:1);
    assert.ok(waiting.directEbay.result.partial);
    assert.ok(waiting.directEbay.result.issues.some(i=>i.page===1 && i.code==='unspecified'));
    assert.equal(waiting.directEbay.result.issues.some(i=>i.code==='helper'),!up);
  }
  assert.deepEqual(waitingPages,[1,1,2,2,2]);
  assert.equal(waiting.directEbay.result.sales.some(s=>s.id===removedSale.id),false,'late result ignored');
  const checkpointReads = [];
  const requestCache = async (route, options) => {
    if (route === 'ebay/search-progress') {
      checkpointReads.push(options.params);
      return { now, entry: null, fresh: false };
    }
    assert.equal(route, 'ebay/sales-cache');
    if (options.params.query === '[unreadable cards] WWE 2K20 PS4 [NA]' && options.method !== 'POST') return { now, entry: null, fresh: false };
    assert.equal(options.params.query, 'WWE 2K20 PS4 [NA]');
    if (options.method !== 'POST') return { now, entry, fresh: now - (entry?.checkedAt || 0) < 300 };
    writes.push(options.body);
    entry = { ...options.body, checkedAt: options.body.startedAt, revision: String(writes.length) };
  };
  const cacheHelper = {
    search: async (q, page) => {
      ranked.push(page);
      return { ...ready([anchor, removedSale, { ...sameDaySale, price: sameDaySale.price - 100 }]), page, more: true };
    },
    searchRecent: async (q, page) => {
      recentPages.push(page);
      return { ...ready(page === 1 ? [newSale, sameDaySale] : [older]), page, more: true, order: 'recent' };
    },
  };
  const cachedScan = (cur, helper = cacheHelper, request = requestCache) =>
    invoke(ctx, 'runFloorEbaySearch', cur, () => {}, () => false, helper, request);
  await cachedScan(searchCur());
  assert.deepEqual(ranked, [1]);
  assert.equal(writes[0]?.coverageId, anchor.id, 'Clean ranked evidence seeds the shared cache');
  const warm = searchCur();
  await cachedScan(warm);
  assert.equal(warm.directEbay.result.sharedCache, 'fresh');
  assert.deepEqual(ranked, [1], 'Fresh shared evidence skips ranked page tabs on another scan');
  assert.deepEqual(recentPages, []);
  assert.equal(checkpointReads.length, 1, 'A fast fresh hit skips the extra checkpoint read');
  assert.ok(invoke(ctx, 'floorEbayCandidates', warm, 2).some(candidate => candidate.key === anchor.id), 'Cached drivers still receive original-item verification');

  // A stalled cache lookup must not take five seconds before Chrome opens. The real API passes this signal to fetch.
  const timeoutSignals = [], lookupSignals = [];
  const blocked = { ...searchCur(), marketWindow: { retry:false } };
  let rankedStarts = 0;
  ctx.AbortSignal = { timeout(ms) {
    const timer = new AbortController();
    timeoutSignals.push({ms,timer});
    return timer.signal;
  }};
  try {
    const lookupRun = cachedScan(blocked, {search:async()=>{
      rankedStarts++; return ready([anchor]);
    }}, async (route, options) => {
      const signal = options.signal;
      lookupSignals.push(signal);
      await new Promise(resolve => signal.addEventListener('abort',resolve,{once:true}));
      // Ignore even a late successful response after the common deadline.
      return {now,entry,fresh:true};
    });
    await new Promise(resolve=>setTimeout(resolve,220));
    assert.equal(lookupSignals.length,3);
    assert.equal(new Set(lookupSignals).size,1);
    assert.equal(timeoutSignals[0].ms,4000);
    assert.equal(rankedStarts,0);
    timeoutSignals[0].timer.abort();
    await lookupRun;
    assert.equal(rankedStarts,1);
    assert.equal(blocked.directEbay.result.sharedCache,undefined);
    assert.equal(blocked.directEbay.result.sales[0].id,anchor.id);
    assert.match(blocked.directEbay.cacheNote,/lookup unavailable/);
    const manual = {...searchCur(),marketWindow:{retry:true}};
    await cachedScan(manual,cacheHelper,requestCache);
    assert.equal(manual.directEbay.result.sharedCache,'fresh');
    assert.deepEqual(timeoutSignals.slice(1).map(t=>t.ms),[5000,5000]);
  } finally { ctx.AbortSignal = AbortSignal; }

  // Hold both snapshot reads, then the final write, independently of the helper.
  const slow = searchCur();
  const { promise: snapshotsReady, resolve: releaseSnapshots } = Promise.withResolvers();
  const { promise: writeDone, resolve: releaseWrite } = Promise.withResolvers();
  let checkpointsStarted = 0, writeStarted = false;
  const slowScan = cachedScan(slow, { search: async () => ready([anchor]) }, async (route, options) => {
    if (route === 'ebay/search-progress') checkpointsStarted++;
    else if (options.method === 'POST') { writeStarted = true; await writeDone; }
    else await snapshotsReady;
    return { now, entry: null, fresh: false };
  });
  await new Promise(resolve => setTimeout(resolve, 250));
  assert.equal(checkpointsStarted, 1, 'A slow snapshot lookup overlaps the resume check');
  releaseSnapshots();
  await flush();
  assert.equal(checkpointsStarted, 1, 'The ranked scan reuses the same checkpoint read');
  assert.ok(writeStarted);
  assert.equal(slow.directEbay.loading, false, 'A shared write cannot hold this register in search');
  assert.ok(invoke(ctx, 'floorEbayCandidates', slow, 2).some(candidate => candidate.key === anchor.id),
    'The original listing is ready for verification before the shared write finishes');
  releaseWrite();
  await slowScan;
  now += 320;
  // An error page while checking a stale snapshot is already a failed
  // request. A fresh ranked page is the retry, not another pair of tabs.
  for (const recover of [false,true]) {
    const failedCache = searchCur(), attempts = [];
    const snapshot = async (route, options) => {
      if (options.method === 'POST') {
        assert.ok(recover,'A failed refresh must not be saved as new evidence');
        return {};
      }
      if (route === 'ebay/search-progress') return {now,entry:null,fresh:false};
      return {now,entry:options.params.query.startsWith('[') ? null : entry,fresh:false};
    };
    await cachedScan(failedCache,{
      searchRecent:async () => { attempts.push('recent'); return outageResult; },
      search:async (q,page,refresh) => {
        attempts.push([page,refresh]);
        return recover ? ready([anchor]) : {state:'unknown',sales:[]};
      },
    },snapshot);
    assert.deepEqual(attempts,['recent',[1,true]]);
    const found = failedCache.directEbay.result;
    assert.equal(found.sharedCache,undefined);
    assert.equal(found.sales.length,recover ? 1 : 0);
    assert.equal(found.issues.some(issue=>issue.code==='service-error'),!recover);
  }
  const updated = searchCur();
  await cachedScan(updated);
  assert.deepEqual(recentPages, [1, 2], 'The cutoff day is fully read before stopping');
  assert.deepEqual(ranked, [1], 'A successful incremental refresh skips ranked search');
  assert.equal(updated.directEbay.result.sharedCache, 'refreshed');
  assert.deepEqual(Array.from(updated.directEbay.result.sales, s => s.id), [anchor.id, newSale.id, sameDaySale.id]);
  assert.equal(updated.directEbay.result.sales.find(s => s.id === sameDaySale.id).price, sameDaySale.price, 'New evidence replaces the old copy by item ID');
  assert.equal(writes.at(-1)?.mode, 'recent');
  assert.equal(writes.at(-1)?.revision, '1');
  assert.match(invoke(ctx, 'floorDirectSearchHtml', updated), /Run full search/);

  now += 320;
  await cachedScan(searchCur(), {
    ...cacheHelper, searchRecent: async () => ({ ...ready([older, newSale]), order: 'recent', more: false }),
  });
  assert.deepEqual(ranked, [1, 1], 'Out-of-order refresh falls back to ranked search');
  assert.equal(writes.at(-1)?.mode, 'full');
  now += 320;
  const weakerCoverage = searchCur();
  await cachedScan(weakerCoverage, {
    ...cacheHelper, searchRecent: async () => ({
      ...ready([{ ...anchor, price: anchor.price - 100, date: day(0) }]), order: 'recent', more: false
    }),
  });
  assert.deepEqual(ranked, [1, 1, 1], 'A lower anchor price invalidates the ranked coverage');
  assert.equal(weakerCoverage.directEbay.result.sharedCache, undefined);
  // A cached accepted offer remains hidden when the newest-first page
  // stops showing its strike-through. A later sale of the ID is independent.
  for (const same of [true,false]) {
    const current = {...anchor,date:day(0)};
    const old = {...current,state:'offer',date:same?current.date:day(-1)};
    const c = searchCur();
    const request = async (route,{params,method}) => method==='POST' || params.query.startsWith('[')
      ? {now,entry:null} : {now,fresh:false,entry:{checkedAt:now-320,coverageId:null,more:false,sales:[old]}};
    await cachedScan(c,{search:async()=>ready([]),searchRecent:async()=>({...ready([current]),order:'recent',more:false})},request);
    assert.equal(c.directEbay.result.sharedCache,'refreshed');
    assert.equal(rows(c)[0].verification.state,same?'offer':'search');
    assert.equal(current.state,'sold');
  }
  // A verified page number alone cannot authorize resuming past a filter gap.
  for(const [name,system,title] of [
    ['Tekken 4','Playstation 2','Tekken 4 PS2 CIB Complete'],
    ['Blood Omen Legacy of Kain','Playstation','Blood Omen Legacy of Kain PS1 CIB Complete']
  ]) for(const mode of ['local','shared','legacy','failed-again','ordinary']) {
    const make=()=>({...searchCur(),product:{id:'981','product-name':name,'console-name':system,'cib-price':3500}});
    const c=make(), calls=[], saved=[];
    const wrong={...older,title:title+' Manual Only',price:4900,shipping:0};
    const low={...anchor,title,price:3100,shipping:0};
    const high={...newSale,title,price:3900,shipping:0};
    const reason=invoke(reader,'readEbaySearch',doc,href+'&_ipg=60',query).reason;
    let retry=false;
    const helper={search:async(q,page,refresh)=>{
      calls.push(page);
      if(retry&&mode!=='failed-again')return {...ready([page===1?high:low]),page,more:false};
      if(retry||page===2)return {state:'unavailable',sales:[]};
      return {...ready([wrong]),page,partial:true,more:true,skipped:1,reason:mode==='ordinary'?'Some result cards could not be read.':reason};
    }};
    const cache=async(route,{method,body})=>{
      if(method==='POST'){if(route==='ebay/search-progress')saved.push(body);return {};}
      const old={checkedAt:now,fullAt:now,pages:1,more:true,sales:[wrong],issues:[{code:'page-unverified',page:1}],retriedPages:[1]};
      return {now,fresh:true,entry:retry&&mode==='legacy'&&route==='ebay/search-progress'?old:null};
    };
    await cachedScan(c,helper,cache);
    assert.equal(c.directEbay.result.interruptedAt,2);
    assert.deepEqual(calls,[1,1,2]);
    retry=true;calls.length=0;
    const next=['shared','legacy'].includes(mode)?make():c;
    if(next===c)invoke(ctx,'prepareFloorSearchRetry',next);
    await cachedScan(next,helper,cache);
    assert.deepEqual(calls,[mode==='ordinary'?2:1],name+' '+mode);
    assert.equal(saved.length,mode==='ordinary'?1:0);
    if(mode==='failed-again'){
      assert.equal(next.directEbay.result.sales[0].title,wrong.title);
      assert.equal(next.directEbay.result.partial,true);
    }else assert.equal(rows(next).find(s=>!s.odd&&!s.outlier)?.price,mode==='ordinary'?3100:3900);
  }
  // Helper 1.1.27 can report both a coverage gap and a skipped card.
  // The latter alone may refresh a review-only snapshot, the former cannot.
  for(const [name,system,title] of [
    ['Tekken 4','Playstation 2','Tekken 4 PS2 CIB Complete'],
    ['Blood Omen Legacy of Kain','Playstation','Blood Omen Legacy of Kain PS1 CIB Complete']
  ]) for(const mode of ['recent-gap','ranked-gap','recovered','ordinary']) {
    const c={...searchCur(),product:{id:'981','product-name':name,'console-name':system,'cib-price':3500}};
    const low={...anchor,title,price:3100,shipping:0};
    const high={...newSale,title,price:3900,shipping:0};
    const stale={checkedAt:now-320,fullAt:now-800,coverageId:low.id,more:false,sales:[low]};
    const reason=invoke(reader,'readEbaySearch',doc,href+'&_ipg=60',query).reason;
    const gap={partial:true,skipped:1,reason,more:false};
    const requests=[],saved=[];
    await cachedScan(c,{
      searchRecent:async()=>({...ready([low]),order:'recent',...gap,
        reason:mode==='ordinary'?'Some result cards could not be read.':reason}),
      search:async(q,page,refresh)=>{
        requests.push(page);
        return {...ready([high,low]),more:false,...(mode==='ranked-gap'||(mode==='recovered'&&!refresh)?gap:{})};
      }
    },async(route,{params,method,body})=>{
      if(method==='POST'){saved.push(body.mode);return {};}
      return {now,fresh:false,entry:route==='ebay/sales-cache'&&params.query.startsWith('[')?stale:null};
    });
    assert.deepEqual(requests,mode==='ordinary'?[]:mode==='recent-gap'?[1]:[1,1],name+' '+mode);
    assert.deepEqual(saved,mode==='ordinary'?['recent']:mode==='ranked-gap'?[]:['full']);
    assert.equal(rows(c).find(s=>!s.odd&&!s.outlier)?.price,mode==='ordinary'?3100:3900);
    assert.equal(c.directEbay.result.issues.some(i=>i.code==='page-unverified'),mode==='ranked-gap');
  }
  // A partial newest-first read cannot establish date coverage. Its valid
  // overlapping rows can still establish postage or conflict with seller origin.
  for(const [name,system,title] of [
    ['Tekken 4','Playstation 2','Tekken 4 PS2 CIB Complete'],
    ['Blood Omen Legacy of Kain','Playstation','Blood Omen Legacy of Kain PS1 CIB Complete']
  ]) for(const mode of ['shipping','overseas','changed','wrong-order','second-page-failed','offer']) {
    const c={...searchCur(),product:{id:'981','product-name':name,'console-name':system,'cib-price':3500}};
    const low={...anchor,title,price:3100,shipping:0};
    const high={...newSale,title,price:2899,shipping:mode==='overseas'?650:null,
      sellerCountry:'Canada',locationSource:'ebay-located-in'};
    const evidence={...high,shipping:650,sellerCountry:mode==='overseas'?'Japan':'Canada',
      date:mode==='changed'?day(-1):high.date,state:mode==='offer'?'offer':'sold'};
    const old={...high,shipping:2900};
    const stale={checkedAt:now-320,fullAt:now-800,coverageId:low.id,more:true,sales:[low,old]};
    const requests=[];
    await cachedScan(c,{
      searchRecent:async(q,page)=>{
        requests.push('recent'+page);
        if(page===2)return {state:'unknown',sales:[]};
        const more=mode==='second-page-failed';
        return {...ready([evidence]),page,order:mode==='wrong-order'?'price':'recent',more,partial:!more,skipped:more?0:1};
      },
      search:async()=>{requests.push('ranked');return ready([high,low]);}
    },async(route,{params,method})=>method==='POST'?{}:{now,fresh:false,entry:route==='ebay/sales-cache'&&!params.query.startsWith('[')?stale:null});
    assert.deepEqual(requests,mode==='second-page-failed'?['recent1','recent2','ranked']:['recent1','ranked']);
    const winner=rows(c).find(s=>!s.odd&&!s.outlier);
    assert.equal(winner?.price,['shipping','second-page-failed'].includes(mode)?3549:3100,name+' '+mode);
    assert.equal(c.directEbay.result.sharedCache,undefined);
    assert.equal(old.shipping,2900);
    assert.equal(high.shipping,mode==='overseas'?650:null);
  }
  // A new high sale can enter on a recent refresh without replacing the
  // older ranked anchor. A skipped card cannot prove it disappeared.
  for (const [name,platform,title] of [
    ['Super Mario Sunshine','Gamecube','Super Mario Sunshine Nintendo GameCube CIB Complete'],
    ['Soul Calibur','Sega Dreamcast','Sega Dreamcast Game Soul Calibur CIB Complete In Box']
  ]) {
    const product = {id:'873','product-name':name,'console-name':platform,'cib-price':3500};
    const baseline = {...anchor,title,price:3100,shipping:0};
    const top = {...newSale,title,price:2899,shipping:650};
    for (const mode of ['skipped','shipping','clean','unrelated','present','offer','removed','lower','duplicate','missing-on-page-two','mixed','relisted']) {
      const c = {...searchCur(),product};
      const prior = mode==='unrelated' ? {...top,title:title+' + extra game bundle'} : mode==='lower' ? {...top,price:1400} : top;
      const stale = {checkedAt:now-320,fullAt:now-800,coverageId:baseline.id,more:false,sales:[baseline,prior]};
      const writes=[], pages=[];
      const read = async (route,{params,method,body})=>{
        if(method==='POST'){writes.push(body.mode);return {};}
        return {now,fresh:false,entry:params.query.startsWith('[')?stale:null};
      };
      const helper={
        searchRecent:async(q,page)=>{
          const two=mode==='missing-on-page-two';
          const changed = mode==='present'?[top]:mode==='offer'?[{...top,state:'offer'}]:
            mode==='shipping'?[{...top,shipping:null}]:mode==='duplicate'?[top,top]:[];
          if (mode==='mixed'||mode==='relisted') changed.push({...top,id:older.id,url:older.url,price:4050,state:'offer'});
          const cards=two&&page===1?[{...top,id:older.id,url:older.url,price:1000}]:[...changed,baseline];
          const skip=two?page===2:!['clean','shipping','duplicate'].includes(mode);
          return {...ready(cards),page,order:'recent',partial:skip,skipped:Number(skip),more:two&&page===1};
        },
        search:async(q,p)=>{
          pages.push(p);
          const cards=mode==='removed'?[baseline]:[top,baseline];
          if (mode==='mixed'||mode==='relisted')
            cards.unshift({...top,id:older.id,url:older.url,price:4050,date:mode==='mixed'?top.date:day(-1)});
          return {...ready(cards),page:p,more:false};
        }
      };
      await cachedScan(c,helper,read);
      const rerank=['skipped','shipping','removed','duplicate','missing-on-page-two','mixed','relisted'].includes(mode);
      assert.deepEqual(pages,rerank?[1]:[],name+' '+mode+' ranked pages');
      assert.deepEqual(writes,[rerank?'full':'recent'],mode);
      const winner=rows(c).find(s=>!s.odd&&!s.outlier);
      assert.equal(winner.price,['clean','unrelated','offer','removed','lower'].includes(mode)?3100:mode==='relisted'?4700:3549,mode);
      assert.equal(c.directEbay.result.partial,!rerank,mode);
      assert.equal(stale.sales[1],prior);
    }
    // The newest-first page can omit our coverage marker and send us
    // back to ranked search. Keep this scan's evidence, never stale fees.
    for (const [country,rankedCountry,fee,expected] of [
      ['Toronto, Canada','Canada',null,3549], ['Japan','Canada',null,3100],
      ['Italy',null,650,3100], ['Canada','Canada',0,3100],
      ['United States','Canada',null,3100]
    ]) {
      const recent={...top,sellerCountry:country,locationSource:'ebay-located-in'};
      const ranked={...top,sellerCountry:rankedCountry,locationSource:rankedCountry?'ebay-located-in':null,shipping:fee};
      const old={...top,shipping:2950,sellerCountry:'United States',locationSource:'ebay-located-in'};
      const entry={checkedAt:now-320,fullAt:now-800,coverageId:baseline.id,more:true,sales:[{...baseline,date:day(-1)},old]};
      const c={...searchCur(),product};
      let refreshed=0,reranked=0;
      await cachedScan(c,{
        searchRecent:async()=>{refreshed++;return {...ready([recent]),order:'recent',more:false};},
        search:async()=>{reranked++;return ready([ranked,baseline]);}
      },async(route,{params,method})=>method==='POST'?{}:{now,fresh:false,entry:params.query.startsWith('[')?entry:null});
      assert.equal(refreshed,1);
      assert.equal(reranked,1);
      assert.equal(rows(c).find(s=>!s.odd&&!s.outlier)?.price,expected,name+' '+country+' '+rankedCountry+' '+fee);
      assert.equal(old.shipping,2950);
      assert.equal(ranked.shipping,fee);
    }
  }
  const manual = searchCur();
  manual.forceRankedEbaySearch = true;
  await cachedScan(manual);
  assert.deepEqual(ranked, [1, 1, 1, 1], 'Manual full search bypasses fresh shared data');

  const rejectedCache = searchCur();
  await cachedScan(rejectedCache);
  rejectedCache.ebayChecks = { results: { [anchor.id]: { state: 'ended', confirmedUnsold: true } } };
  await cachedScan(rejectedCache, {
    ...cacheHelper, search: async (q, page) => {
      ranked.push(page);
      return { ...ready([newSale]), page, more: false };
    },
  });
  assert.deepEqual(ranked, [1, 1, 1, 1, 1], 'Rejected cached coverage starts a ranked search at page one');
  assert.equal(rejectedCache.directEbay.result.sharedCache, undefined);
  assert.match(invoke(ctx, 'floorDirectSearchHtml', rejectedCache), /Direct eBay .*rechecked after shared cache match failed verification/);

  // A shared match must still survive original-item verification. The register
  // should explain why it switched back to a ranked read, even with skipped cards.
  for (const [name, system, tag, high, low, freight, guide] of [
    ['Kuon', 'Playstation 2', 'PS2', 230000, 220000, 728, 202498],
    ['Burnout 3 Takedown', 'Xbox', 'Xbox', 3795, 3199, 0, 1564],
    ['Mario Kart 8 Deluxe', 'Nintendo Switch', 'Switch', 10880, 4227, 3051, 3800],
  ]) {
    const game = {...searchCur(), product:{id:'987654', 'product-name':name, 'console-name':system, 'cib-price':guide}};
    const pair = [high, low].map((price, i) => ({
      ...comp(200+i, 'Pre-Owned', name+' '+tag+' Complete CIB Tested'), price, shipping:i ? freight : 0, date:day(-2-i)
    }));
    const record = {checkedAt:now, more:true, coverageId:pair[0].id, sales:pair};
    const request = async (route, {params, method}) => {
      if (method === 'POST') return {};
      return {now, fresh:true, entry:route === 'ebay/sales-cache' && params.query.startsWith('[unreadable cards] ') ? record : null};
    };
    let reads = 0;
    const reader = {search:async () => { reads++; return {...ready(pair), more:true}; }};
    await cachedScan(game, reader, request);
    assert.equal(game.directEbay.result.sharedCache,'fresh',name);
    assert.equal(reads,0);
    assert.match(invoke(ctx, 'floorDirectSearchHtml', game), /Shared eBay cache .*checked/);
    game.ebayChecks = {results:{[pair[0].id]:{state:'unknown', skipped:true, price:high}}};
    await cachedScan(game, reader, request);
    assert.ok(reads > 0,name);
    assert.match(invoke(ctx, 'floorDirectSearchHtml', game), /rechecked after shared cache match failed verification/);
    assert.ok(!invoke(ctx,'floorSales',game).some(row => row.id === pair[0].id && !row.odd && !row.outlier && !row.exclusion),name);
  }

  // A second scan can reuse the other cards from the same ranked pages.
  // An unreadable original is never a verified transaction or a final rejection.
  for (const [name, system, tag, high, low, guide] of [
    ['Mario Kart 8 Deluxe', 'Nintendo Switch', 'Switch', 8491, 5900, 3800],
    ['Burnout 3 Takedown', 'Xbox', 'Xbox', 3795, 3199, 1564],
  ]) {
    const create = () => ({...searchCur(), product:{id:'37433', 'product-name':name, 'console-name':system, 'cib-price':guide}});
    const title = name+' '+tag+' Complete CIB Tested';
    const first = {...comp(301,'Pre-Owned',title),price:high,date:day(-3)};
    const bundle = {...comp(302,'Pre-Owned',title+' Bundle Lot of 4 Games'),price:high-1,date:day(-2)};
    const second = {...comp(303,'Pre-Owned',title),price:low,date:day(-1)};
    const record = {checkedAt:now,fullAt:now,more:true,coverageId:first.id,sales:[first,bundle,second]};
    const request = async (route,{params,method}) => method === 'POST' ? {} : {now,fresh:true,
      entry:route === 'ebay/sales-cache' && params.query.startsWith('[unreadable cards] ') ? record : null};
    const calls = [];
    let searches = 0;
    const helper = {
      search:async()=>{ searches++; return {...ready([second]),more:false}; },
      targetedAvailable:async()=>true,
      checkTargeted:async url=>{
        calls.push(url);
        return url === first.url ? {state:'unknown',source:'browser-helper'}
          : {...second,state:'sold',source:'browser-helper'};
      }
    };
    for (let scan=0; scan<2; scan++) {
      const game = create();
      await cachedScan(game,helper,request);
      await invoke(ctx,'runFloorTargetedEbay',game,()=>{},()=>false,helper);
      await cachedScan(game,helper,request);
      assert.equal(searches,0,name+' reuses the ranked pages');
      assert.equal(game.ebayChecks.results[first.id].recentlyUnreadable,!!scan);
      assert.equal(game.ebayChecks.results[second.id].state,'sold');
      assert.equal(result(game).b.basis,low);
      assert.equal(result(game).b.ebayReview,true);
      if (scan) assert.match(result(game).b.photoWarning,/last 5 minutes/);
      assert.equal(game.directEbay.result.partial,true);
      assert.equal(game.directEbay.result.coverageId,first.id);
      assert.ok(rows(game).find(row=>row.id===bundle.id)?.odd);
      const snapshot = game.directEbay.result;
      const remains = (changes, list=rows(game)) => invoke(ctx,'floorRankedMatchRemains',{...snapshot,...changes},list);
      assert.equal(remains({originalRankedRows:false}),false,'Cheaper recent-only evidence cannot replace ranked coverage');
      assert.equal(remains({originalRankedRows:false,more:false}),true);
      assert.equal(remains({},rows(game).map(row=>row.id===second.id ? {...row,shipping:null} : row)),false);
      assert.equal(remains({},rows(game).filter(row=>row.id!==second.id)),false);
    }
    assert.deepEqual(calls,[first.url,second.url,second.url],name+' checks the next original on both scans');
  }

  const offlineCache = searchCur();
  await cachedScan(offlineCache, cacheHelper, async () => { throw Error('cache offline'); });
  assert.deepEqual(ranked, [1, 1, 1, 1, 1, 1], 'A cache outage falls back to the ordinary helper');
  assert.match(invoke(ctx, 'floorDirectSearchHtml', offlineCache), /Shared cache lookup unavailable/);

  // The register reported 832 readable cards over seven pages and a skipped
  // card on loose Elden Ring. Even after the page retry, retain that warning.
  const elden = () => ({ ...searchCur(), condition: 'loose', sales: { loose: [] },
    product: { id: '3219371', 'product-name': 'Elden Ring', 'console-name': 'Playstation 5', 'loose-price': 2566 } });
  const disc = { ...anchor, id: '398351749982', url: 'https://www.ebay.com/itm/398351749982',
    title: 'Elden Ring (Sony PlayStation 5 PS5, 2022) Disc Only', price: 2499, shipping: 650 };
  const snapshots = new Map(), eldenPages = [], eldenRecent = [];
  const eldenCache = async (route, { params, method, body }) => {
    assert.equal(params.id, '3219371');
    assert.equal(params.condition, 'loose');
    const key = route === 'ebay/search-progress' ? 'progress' : params.query;
    const entry = snapshots.get(key);
    if (method !== 'POST') return { now, entry, fresh: entry && now - entry.checkedAt < 300 };
    assert.equal(body.revision, entry?.revision ?? null);
    await flush(); // An immediate second scan must see the completed write.
    snapshots.set(key, { ...body, revision: String(now), checkedAt: body.startedAt, fullAt: body.startedAt });
  };
  const eldenHelper = {
    search: async (q, page) => {
      assert.equal(q, 'Elden Ring PS5');
      eldenPages.push(page);
      const sales = Array.from({ length: page === 7 ? 112 : 120 }, (_, i) => {
        const id = String(100000001000 + (page - 1) * 120 + i);
        return { ...disc, id, url: 'https://www.ebay.com/itm/' + id, title: 'Elden Ring PS5 Complete CIB' };
      });
      if (page === 7) sales[0] = disc;
      return { ...ready(sales), page, more: true, partial: page === 2, skipped: page === 2 ? 1 : 0 };
    },
    searchRecent: async (q, page) => {
      eldenRecent.push(page);
      return { ...ready([{ ...disc, id: newSale.id, url: newSale.url, date: day(0) }, disc]),
        order: 'recent', more: true, partial: true, skipped: 1 };
    }
  };
  const coldElden = elden();
  await cachedScan(coldElden, eldenHelper, eldenCache);
  assert.equal(coldElden.directEbay.result.sales.length, 832);
  assert.deepEqual(eldenPages, [1, 2, 2, 3, 4, 5, 6, 7]);
  assert.equal(snapshots.has('Elden Ring PS5 [NA]'), false, 'Legacy clients must never see this snapshot as clean');
  for (const status of ['fresh', 'refreshed']) {
    const repeat = elden();
    await cachedScan(repeat, eldenHelper, eldenCache);
    assert.equal(repeat.directEbay.result.sharedCache, status);
    assert.equal(repeat.directEbay.result.partial, true);
    assert.match(invoke(ctx, 'floorDirectSearchHtml', repeat), /Some results unreadable/);
    assert.equal(eldenPages.length, 8, 'Repeat scans never reopen the seven ranked pages');
    assert.deepEqual(eldenRecent, status === 'fresh' ? [] : [1]);
    if (status === 'refreshed') assert.ok(repeat.directEbay.result.sales.some(s => s.id === newSale.id));
    now += 320;
  }
  snapshots.clear(); eldenPages.length = 0;
  let helperDown = true;
  const interruptedHelper = { ...eldenHelper, search: async (q, page) => {
    if (page === 6 && helperDown) {
      eldenPages.push(page);
      return { state: 'unavailable', sales: [] };
    }
    const value = await eldenHelper.search(q, page);
    if (page === 2) value.sales = value.sales.slice(4);
    return value;
  } };
  const interrupted = elden();
  await cachedScan(interrupted, interruptedHelper, eldenCache);
  assert.equal(interrupted.directEbay.result.sales.length, 596);
  assert.match(invoke(ctx, 'floorDirectSearchHtml', interrupted), /saved progress through page 5/);
  assert.equal(snapshots.size, 1, 'Interrupted pagination only writes search progress');
  assert.deepEqual(Array.from(snapshots.get('progress').issues, issue => issue.code), ['unreadable']);
  const interruptedStart = now;
  now += 10;
  helperDown = false; eldenPages.length = 0;
  const resumed = elden();
  await cachedScan(resumed, interruptedHelper, eldenCache);
  assert.deepEqual(eldenPages, [6, 7], 'A new lookup continues with the failed page');
  assert.equal(resumed.directEbay.result.sales.length, 828);
  assert.equal(snapshots.get('[unreadable cards] Elden Ring PS5 [NA]').startedAt, interruptedStart);
  assert.match(invoke(ctx, 'floorDirectSearchHtml', resumed), /resumed on page 6/);
  assert.doesNotMatch(invoke(ctx, 'floorDirectSearchHtml', resumed), /Helper not connected/);
  const afterRecovery = elden();
  await cachedScan(afterRecovery, interruptedHelper, eldenCache);
  assert.equal(afterRecovery.directEbay.result.sharedCache, 'fresh');
  assert.deepEqual(eldenPages, [6, 7], 'The next lookup uses the completed shared result');
  snapshots.delete('[unreadable cards] Elden Ring PS5 [NA]');
  now += 300; eldenPages.length = 0;
  await cachedScan(elden(), interruptedHelper, eldenCache);
  assert.equal(eldenPages[0], 1, 'Expired ranked pagination cannot skip pages');
  const tony={...searchCur(),product:{id:'12916','product-name':'Tony Hawk','console-name':'Playstation','cib-price':1649}}, tonyPages=[];
  await invoke(ctx,'runFloorEbaySearch',tony,()=>{},()=>false,{search:async(q,page)=>{
    tonyPages.push(page);
    assert.equal(q,'Tony Hawk PS1','Broad search still finds abbreviated titles');
    return {...ready([
      {...comp(91,'Pre-Owned',"Tony Hawk's Pro Skater 1 & 2 PS1 CIB"),price:4000},
      {...comp(92,'New (Other)',"Tony Hawk’s Pro Skater PlayStation PS1 Original Complete PSA 9.2"),price:3500},
      {...comp(93,'Pre-Owned',"Tony Hawks Pro Skater PS1 Complete Tested"),price:2499},
    ]),page,more:true};
  }});
  assert.deepEqual(tonyPages,[1],'Recognized Pro Skater sale stops the search without scanning lower pages');
  assert.equal(tony.directEbay.result.stoppedAtMatch,true);
  assert.equal(result(tony).b.basis,2499,'Bundle and PSA slab cannot outrank the matching ungraded game');
  assert.equal(rows(tony).filter(s=>!s.odd&&!s.outlier).length,1);
  const pageCalls=[];const paged=searchCur();
  await invoke(ctx,'runFloorEbaySearch',paged,()=>{},()=>false,{search:async(q,page)=>{
    pageCalls.push(page);return {...ready(page===1?[comp(1,'Brand New','WWE 2K20 PS4 Brand New'),comp(2,'Pre-Owned','WWE 2K20 & WWE 2K19 PS4 Bundle')]:[comp(3,'Pre-Owned','WWE 2K20 PS4 CIB')]),page,more:true};
  }});
  assert.deepEqual(pageCalls,[1,2]);assert.equal(paged.directEbay.result.stoppedAtMatch,true);assert.equal(paged.directEbay.result.partial,false,'Unread lower pages are not a failure after a sorted match');
  assert.equal(invoke(ctx,'floorSearchReviewWarnings',paged).length,0,'Intentional stopping has no warning');
  const rejected = paged.directEbay.result.sales.find(s => s.conditionText === 'Pre-Owned' && !s.title.includes('Bundle'));
  paged.ebayChecks = { results: { [rejected.id]: { state:'ended', confirmedUnsold:true } } };
  const resumedPages=[];
  await invoke(ctx,'runFloorEbaySearch',paged,()=>{},()=>false,{search:async(q,page)=>{
    resumedPages.push(page);return {...ready([comp(4,'Pre-Owned','WWE 2K20 PS4 CIB')]),page,more:true};
  }});
  assert.deepEqual(resumedPages,[3],'Rejected page candidates resume at the next page without restarting');
  assert.ok(paged.directEbay.result.sales.some(s=>s.id===rejected.id),'Rejected evidence remains reviewable');
  await invoke(ctx,'runFloorEbaySearch',paged,()=>{},()=>false,{search:async()=>{throw Error('Must stop with an eligible candidate');}});
  for (const [mode, label] of [['location','Seller location unknown'], ['shipping','Shipping unknown'],
    ['skipped','Some results unreadable'], ['partial','Search details need review']]) {
    const c=searchCur();let readCount=0;
    await invoke(ctx,'runFloorEbaySearch',c,()=>{},()=>false,{search:async(q,page)=>{readCount++;return {
      ...ready([{...comp(1,'Pre-Owned','WWE 2K20 PS4 CIB'),shipping:mode==='shipping'?null:0,
        sellerCountry:mode==='location'?null:'United States',locationSource:'ebay-located-in'}]),page,more:true,
      skipped:mode==='skipped'?2:0,partial:mode==='partial'
    };}});
    assert.equal(readCount,['location','shipping'].includes(mode)?1:2,'Missing location/shipping alone never opens retry tabs');
    const warnings=invoke(ctx,'floorSearchReviewWarnings',c);
    assert.equal(warnings.length,1,mode);assert.equal(warnings[0].label,label,mode);
    assert.ok(invoke(ctx,'floorDirectSearchHtml',c).includes(label));
    assert.ok(result(c).b.checks.some(text=>text.includes(warnings[0].detail)),'Review notes explain action');
    const before=result(c).r.price;
    const legacy=JSON.parse(JSON.stringify(c));delete legacy.directEbay.result.issues;
    assert.equal(result(legacy).r.price,before,'Diagnostics never change shelf price');
    assert.equal(result(legacy).b.searchReview,result(c).b.searchReview,'Same review policy');
    if(mode==='skipped')assert.ok(warnings[0].detail.includes('page 1'));
  }
  const combined=searchCur();
  combined.directEbay={result:{...ready([]),partial:true,issues:[{code:'unreadable',page:1},{code:'unreadable',page:2}]},
    standard:{result:{...ready([]),partial:true,issues:[{code:'location'}]}}};
  const combinedWarnings=invoke(ctx,'floorSearchReviewWarnings',combined);
  assert.equal(combinedWarnings.length,2);assert.ok(combinedWarnings[0].detail.includes('pages 1, 2'));
  assert.equal(combinedWarnings[1].label,'Standard game: Seller location unknown');
  assert.ok(invoke(ctx,'floorDirectSearchHtml',combined).includes('Standard game: Seller location unknown'));
  const legacyWarning=invoke(ctx,'floorSearchWarnings',{...ready([]),partial:true})[0];
  assert.ok(legacyWarning.detail.includes('did not report a specific cause'),'Do not invent a reason for older results');
  const marketLimited={...searchCur(),product:wwe}, marketPages=[];
  await invoke(ctx,'runFloorEbaySearch',marketLimited,()=>{},()=>false,{search:async(q,page)=>{
    marketPages.push(page);return {...ready([{...comp(page,'Pre-Owned','WWE 2K20 PS4 CIB'),price:page===1?2701:1500,shipping:page===1?500:0}]),page,more:true};
  }});
  assert.deepEqual(marketPages,[1,2],'A sold price plus shipping above 3x market plus $2 cannot stop pagination');
  assert.equal(result(marketLimited).b.basis,1500);
  assert.equal(rows(marketLimited)[0].outlier.pcLimit,3200);
  const savedPricingRules=vm.runInContext('settings.floorPremiums',ctx);
  try {
    vm.runInContext('settings.floorPremiums=[{phrase:"WWE 2K20",pct:0}]',ctx);
    const specific={...searchCur(),product:wwe}, specificPages=[];
    await invoke(ctx,'runFloorEbaySearch',specific,()=>{},()=>false,{search:async(q,page)=>{
      specificPages.push(page);return {...ready([{...comp(page,'Pre-Owned','WWE 2K20 PS4 CIB'),price:3000}]),page,more:true};
    }});
    assert.deepEqual(specificPages,[1],'A specific rule can stop at a valid sold match at 3x PC');
    assert.equal(result(specific).b.basis,3000);
  } finally {ctx.savedPricingRules=savedPricingRules;vm.runInContext('settings.floorPremiums=savedPricingRules',ctx);}
  const sao = {...searchCur(), product:{...wwe,'cib-price':3000,'product-name':'Sword Art Online: Lost Song'}};
  const saoPages=[];
  await invoke(ctx,'runFloorEbaySearch',sao,()=>{},()=>false,{search:async(q,page)=>{
    saoPages.push(page);return {...ready([comp(page,'New (Other)',page===1
      ?'Sword Art Online: Lost Song, Hollow Realization, PlayStation 4 PS4'
      :'Sword Art Online: Lost Song PS4 CIB')]),page,more:true};
  }});
  assert.deepEqual(saoPages,[1,2],'Named bundle must not stop the sold search');
  assert.equal(invoke(ctx,'floorSales',sao)[0].mismatch,'Multiple-game title list — review');
  assert.equal(invoke(ctx,'floorAutoSale',invoke(ctx,'floorSales',sao)).sale.title,'Sword Art Online: Lost Song PS4 CIB');
  const lastOfUs = {...searchCur(),product:{...wwe,'cib-price':3000,'product-name':'The Last of Us Remastered'}};
  const languagePages=[];
  await invoke(ctx,'runFloorEbaySearch',lastOfUs,()=>{},()=>false,{search:async(q,page)=>{
    languagePages.push(page);return {...ready(page===1
      ?[comp(1,'Pre-Owned','THE LAST OF US Remastered PS4 Sony PlayStation 4 ITALIAN - FIRST PRINT'),
        comp(2,'Pre-Owned','The Last Of Us Remastered PS4 GAME for Playstation 4 Multi Language (ITA)')]
      :[comp(3,'Pre-Owned','The Last Of Us Remastered PS4 CIB USA')]),page,more:true};
  }});
  assert.deepEqual(languagePages,[1,2],'Foreign variants cannot stop pagination');
  assert.equal(invoke(ctx,'floorAutoSale',invoke(ctx,'floorSales',lastOfUs)).sale.title,'The Last Of Us Remastered PS4 CIB USA');
  const gundam={...searchCur(),product:{...wwe,'cib-price':3000,'product-name':'Dynasty Warriors: Gundam','console-name':'Playstation 3'}};
  const gundamPages=[];
  await invoke(ctx,'runFloorEbaySearch',gundam,()=>{},()=>false,{search:async(q,page)=>{
    gundamPages.push(page);return {...ready([comp(page,'Pre-Owned',page===1
      ?'Dynasty Warriors Gundam Reborn PS3 CIB':'Dynasty Warriors Gundam PS3 CIB')]),page,more:true};
  }});
  assert.deepEqual(gundamPages,[1,2],'A sequel cannot stop the original game search');
  const creatures={...searchCur(),product:{...wwe,'cib-price':1274,'product-name':'Creatures','console-name':'Playstation'}};
  const creaturePages=[];
  await invoke(ctx,'runFloorEbaySearch',creatures,()=>{},()=>false,{search:async(q,page)=>{
    creaturePages.push(page);return {...ready([{...comp(page,'Pre-Owned',page===1
      ?'Nightmare Creatures (Sony PlayStation 1 PS1, 1997)':'Creatures Sony PS1 CIB'),price:page===1?3743:1499}]),page,more:true};
  }});
  assert.deepEqual(creaturePages,[1,2],'A longer title containing the selected name cannot stop search');
  assert.equal(result(creatures).r.price,1500);
  const witcher={...searchCur(),product:{...wwe,'cib-price':1695,'product-name':'Witcher 3: Wild Hunt'}};
  const witcherPages=[];
  await invoke(ctx,'runFloorEbaySearch',witcher,()=>{},()=>false,{search:async(q,page)=>{
    witcherPages.push(page);return {...ready([{...comp(page,'Pre-Owned',page===1
      ?'PS4: Witcher 3 Wild Hunt, w/Music+, Fallout4, Diablo 3, FarCry 4, Borderlands 3'
      :'Witcher 3 Wild Hunt PS4 CIB'),price:page===1?4800:3041}]),page,more:true};
  }});
  assert.deepEqual(witcherPages,[1,2],'Numbered game list cannot stop pagination');
  assert.equal(result(witcher).r.price,3000);
  const geo=searchCur(), geoPages=[];
  await invoke(ctx,'runFloorEbaySearch',geo,()=>{},()=>false,{search:async(q,page)=>{
    geoPages.push(page);return {...ready([{
      ...comp(page,'Pre-Owned','WWE 2K20 PS4 CIB'),sellerCountry:page===1?'Italy':'Canada',locationSource:'ebay-located-in',shipping:2596
    }]),page,more:true};
  }});
  assert.deepEqual(geoPages,[1,2],'Overseas sales cannot stop search; Canadian shipping can');
  assert.equal(invoke(ctx,'floorAutoSale',rows(geo)).sale.sellerCountry,'Canada');
  const oldDate=ctx.Date, savedDay=sold.date;
  sold.date='2026-09-12';
  ctx.Date=class extends Date{static now(){return Date.parse('2026-10-27T12:00:00Z');}};
  try {
    const aging=searchCur(), agePages=[];
    await invoke(ctx,'runFloorEbaySearch',aging,()=>{},()=>false,{search:async(q,page)=>{
      agePages.push(page);return {...ready(page===1
        ?[{...comp(1,'Pre-Owned','WWE 2K20 PS4 CIB'),date:'2025-10-01'},comp(2,'Pre-Owned','WWE 2K20 PS4 CIB')]
        :[comp(3,'Pre-Owned','WWE 2K20 PS4 CIB'),comp(4,'Pre-Owned','WWE 2K20 PS4 CIB')]),page,more:true};
    }});
    assert.deepEqual(agePages,[1,2],'Old first-page evidence cannot falsely establish a slow seller');
    assert.equal(rows(aging)[0].exclusion,'Older than 90 days');
    const scarce=searchCur(), scarcePages=[];
    await invoke(ctx,'runFloorEbaySearch',scarce,()=>{},()=>false,{search:async(q,page)=>{
      scarcePages.push(page);return {...ready(page===1?[{...comp(1,'Pre-Owned','WWE 2K20 PS4 CIB'),date:'2025-10-01'}]:[]),page,more:page===1};
    }});
    assert.deepEqual(scarcePages,[1,2]);assert.equal(rows(scarce)[0].ageInfo.retained,true,'Older evidence allowed after a scarce search exhausts');
  } finally {ctx.Date=oldDate;sold.date=savedDay;}
  const newPages=[];paged.condition='new';
  await invoke(ctx,'runFloorEbaySearch',paged,()=>{},()=>false,{search:async(q,page)=>{newPages.push(page);return {...ready([comp(1,'Brand New','WWE 2K20 PS4 Brand New')]),page,more:true};}});
  assert.deepEqual(newPages,[1],'Condition change searches for its own highest match');
  const exhausted=searchCur();let count=0;
  await invoke(ctx,'runFloorEbaySearch',exhausted,()=>{},()=>false,{search:async(q,page)=>{count++;return {...ready([comp(page,'Brand New','WWE 2K20 PS4 Brand New')]),page,more:page<3};}});
  assert.equal(count,3);assert.equal(exhausted.directEbay.result.partial,false);assert.equal(exhausted.directEbay.result.stoppedAtMatch,undefined);
  for(const mode of ['repeat','failed','wrong-page']) {
    const c=searchCur();let count=0;
    await invoke(ctx,'runFloorEbaySearch',c,()=>{},()=>false,{search:async(q,page)=>{count++;if(page===2&&mode==='failed')throw Error('Blocked');return {...ready([comp(1,'Brand New','WWE 2K20 PS4 Brand New')]),page:mode==='wrong-page'?1:page,more:true};}});
    assert.equal(count,mode==='repeat'?2:3,mode);assert.equal(c.directEbay.result.partial,true,mode);assert.equal(c.directEbay.result.sales.length,1,'Keep prior evidence without duplicates');
    const warning=invoke(ctx,'floorSearchReviewWarnings',c)[0];
    assert.equal(warning.label,mode==='repeat'?'No new results on next page':mode==='failed'?'Search page unavailable':'Search page not verified');
    assert.ok(warning.detail.includes('page 2'));
  }
  for (const mode of ['failed','unreadable','invalid-row','wrong-page']) {
    const c=searchCur(), calls=[];
    await invoke(ctx,'runFloorEbaySearch',c,()=>{},()=>false,{search:async(q,page,refresh)=>{
      calls.push({page,refresh:!!refresh});
      if(calls.length===1){
        if(mode==='failed')throw Error('Transient failure');
        return {...ready(mode==='invalid-row'?[{id:'bad'}]:[comp(1,'Pre-Owned','WWE 2K20 PS4 CIB')]),
          page:mode==='wrong-page'?2:page,skipped:mode==='unreadable'?1:0};
      }
      return {...ready([comp(2,'Pre-Owned','WWE 2K20 PS4 CIB')]),page};
    }});
    assert.deepEqual(calls,[{page:1,refresh:false},{page:1,refresh:true}],mode);
    assert.equal(c.directEbay.result.partial,false,mode);
    assert.equal(invoke(ctx,'floorSearchReviewWarnings',c).length,0,'Recovered page clears its warning');
    assert.equal(c.directEbay.result.sales.length,1,'A complete reread replaces first-attempt rows');
  }
  for (const mode of ['failed','partial','unsupported']) {
    const c=searchCur();let count=0;
    await invoke(ctx,'runFloorEbaySearch',c,()=>{},()=>false,{search:async(q,page,refresh)=>{
      count++;
      if(refresh&&mode==='failed')throw Error('Still unavailable');
      if(refresh&&mode==='unsupported')return {state:'unavailable',retryUnsupported:true};
      return {...ready([comp(refresh?2:1,'Pre-Owned','WWE 2K20 PS4 CIB')]),page,partial:true,skipped:1};
    }});
    assert.equal(count,2,'Only one retry per page');
    assert.equal(c.directEbay.result.partial,true,'Persistent unreadable results still need review');
    assert.equal(c.directEbay.result.sales.length,mode==='partial'?2:1,'Retain usable evidence from both attempts');
    const details=invoke(ctx,'floorSearchReviewWarnings',c).map(w=>w.detail).join(' ');
    assert.equal(details.includes('Retried once'),mode!=='unsupported','Old helpers never claim fresh reads');
  }
  const duplicates=searchCur();
  await invoke(ctx,'runFloorEbaySearch',duplicates,()=>{},()=>false,{search:async()=>ready([anchor,{...anchor,state:'offer'}])},null,null);
  assert.equal(rows(duplicates).length,1);
  assert.equal(rows(duplicates)[0].verification.state,'offer','Same-page accepted offer wins');
  // A complete retry still has the same blind spots on individual cards.
  for (const [name,platform,title] of [
    ['Pikmin 1 + 2','Nintendo Switch','Pikmin 1+2 Switch CIB Tested'],
    ['Metroid Prime','Gamecube','Metroid Prime Nintendo GameCube CIB Complete'],
    ['Sonic Adventure','Sega Dreamcast','Sonic Adventure Sega Dreamcast CIB'],
  ]) {
    const p={id:'101','product-name':name,'console-name':platform,'cib-price':4600};
    const card={...anchor,price:4299,shipping:650,title};
    const run=async(first,next)=>{
      const c={...searchCur(),product:p};
      const dropped={...first,id:newSale.id,url:newSale.url,price:5500};
      await invoke(ctx,'runFloorEbaySearch',c,()=>{},()=>false,{
        search:async(q,page,refresh)=>refresh?ready([next]):{...ready([first,dropped]),partial:true,skipped:1}
      },null,null);
      assert.ok(!c.directEbay.result.issues.some(i=>i.code==='unreadable'));
      assert.equal(rows(c).length,1,'Do not retain missing IDs after a complete retry');
      return rows(c)[0];
    };
    const sparse={...card,shipping:null};
    assert.equal((await run(card,sparse)).price,4949,'A clean retry should keep explicit shipping for the same sale');
    assert.equal(sparse.shipping,null,'Never mutate a helper response');
    assert.equal((await run({...card,state:'offer'},card)).verification.state,'offer','A lost strike-through cannot establish a sale');
    const offered={...card,state:'offer'};
    const wrapped={...card,title:title.replace(' ','\n'),conditionText:'Pre\u2011Owned'};
    assert.equal((await run(offered,wrapped)).verification.state,'offer','Wrapped title on a complete retry');
    assert.equal((await run(card,{...wrapped,shipping:null})).shipping,null,'Formatting cannot supply missing shipping');
    const memory=invoke(ctx,'floorOfferMemory');
    memory.take([offered]);
    const other={result:ready([]),shortSearch:{sales:[offered]}};
    for (const [next,expected] of [
      [wrapped,true],[{...card,title:title.replace(' ','\u00a0  ')},true],
      [{...wrapped,price:4100},false],[{...wrapped,date:day(-3)},false],
      [{...wrapped,id:newSale.id,url:newSale.url},false],[{...wrapped,conditionText:'New (Other)'},false],
      [{...wrapped,title:title+' Limited Edition'},false],[{...wrapped,title:title.replace(' ','')},false]
    ]) {
      const current={...next,shipping:0,sellerCountry:'Canada'};
      const comparison=invoke(ctx,'floorComparisonEvidence',{result:ready([current])},other);
      for(const row of [memory.protect([current])[0],comparison.result.sales[0],
        invoke(ctx,'floorMergeCurrentEvidence',current,offered)]) {
        assert.equal(row.state,expected?'offer':'sold',JSON.stringify(next));
        assert.equal(row.shipping,0);
        assert.equal(row.sellerCountry,'Canada');
        assert.equal(row.title,current.title);
      }
      assert.equal(invoke(ctx,'floorNewOfferEvidence',{directEbay:other},
        {...current,directEbay:true,itemPrice:current.price}),expected);
      assert.equal(current.state,'sold');
    }
    assert.equal((await run(card,{...card,shipping:0})).price,4299,'New explicit shipping wins');
    for(const changed of [{price:4100},{date:day(-3)},{title:title+' Tested'},{conditionText:'New (Other)'},{sellerCountry:'Canada'}]) {
      assert.equal((await run(card,{...sparse,...changed})).shipping,null,'Never borrow shipping after a change');
    }
  }
  const retryCancelled=searchCur();let retryCalls=0;
  const changedEvidence=searchCur();
  await invoke(ctx,'runFloorEbaySearch',changedEvidence,()=>{},()=>false,{search:async(q,page,refresh)=>({
    ...ready([{...comp(1,'Pre-Owned','WWE 2K20 PS4 CIB'),state:refresh?'offer':'sold'}]),page,partial:true,skipped:1
  })});
  assert.equal(rows(changedEvidence).length,1,'Retries deduplicate the same listing');
  assert.equal(rows(changedEvidence)[0].odd,true,'Fresh accepted-offer evidence cannot resurrect an earlier sold price');
  await invoke(ctx,'runFloorEbaySearch',retryCancelled,()=>{
    if(retryCancelled.directEbay?.retryPage)retryCancelled.condition='new';
  },()=>false,{search:async()=>{retryCalls++;return {...ready([]),partial:true};}});
  assert.equal(retryCalls,1,'Condition change before retry opens no extra tab');
  assert.equal(retryCancelled.directEbay.result,undefined,'Cancelled attempt never publishes');
  const retryLate=searchCur();let releaseRetry;
  const retryFlight=invoke(ctx,'runFloorEbaySearch',retryLate,()=>{},()=>false,{search:async(q,p,refresh)=>
    refresh?new Promise(resolve=>releaseRetry=resolve):{...ready([]),partial:true}});
  await flush();retryLate.typed=5000;releaseRetry(ready([comp(1,'Pre-Owned','WWE 2K20 PS4 CIB')]));await retryFlight;
  assert.equal(retryLate.directEbay.result,undefined,'Late retry cannot overwrite a manual price');
  const switched=searchCur();let release;const inFlight=invoke(ctx,'runFloorEbaySearch',switched,()=>{},()=>false,{search:()=>new Promise(r=>release=r)});
  switched.condition='new';release(ready([comp(1,'Pre-Owned','WWE 2K20 PS4 CIB')]));await inFlight;
  assert.equal(switched.directEbay.result,undefined,'Stale CIB completion cannot publish into New');
  let calls = 0;
  const c = base(); delete c.directEbay;
  const helper = { search: async q => { calls++; return ready(q.includes('Steelbook') ? [sold] : []); } };
  await invoke(ctx, 'runFloorEbaySearch', c, () => {}, () => false, helper);
  assert.equal(calls, 2, 'Edition and standard searches both run');
  await invoke(ctx, 'runFloorEbaySearch', c, () => {}, () => false, helper); assert.equal(calls, 2, 'Renders reuse search, all conditions share it');
  const absent = base(); delete absent.directEbay; await invoke(ctx, 'runFloorEbaySearch', absent, () => {}, () => false, null);
  assert.equal(absent.directEbay.loading, false); assert.equal(result(absent).b.searchReview, true);
  assert.equal(invoke(ctx,'floorSearchReviewWarnings',absent)[0].label,'Helper did not respond during search');
  const cancelled = base(); delete cancelled.directEbay; let stop = false, updates = 0;
  await invoke(ctx, 'runFloorEbaySearch', cancelled, () => updates++, () => stop, { search: async () => { stop = true; return ready([sold]); } });
  assert.equal(updates, 1, 'Cancelled lookup does not redraw another game');
  assert.equal(await send(query, { ...sender, frameId: 1 }), null);
  assert.equal((await send(query, sender, 1)).state, 'unknown');
  for(const page of [0,51,'2',-1,1.5]) assert.equal((await send(query,sender,2,page)).state,'unknown');
  const a = send(query), b = send(query), other = send('Road Redemption PS4'); await flush();
  assert.equal(created.length, 1); assert.equal(created[0].active, false);
  assert.equal(new URL(created[0].url).searchParams.get('LH_Sold'), '1'); assert.equal(new URL(created[0].url).searchParams.get('_sop'), '16');
  assert.equal(new URL(created[0].url).searchParams.get('LH_PrefLoc'),'3');
  assert.equal(new URL(created[0].url).searchParams.has('LH_ItemCondition'),false,'Read all seller grades');
  {
  const slowTab={tab:{id:10},frameId:0,url:created[0].url};
  const beforeReady=new Set(timers);
  const announce=()=>listeners[1]({type:'P2W_EBAY_SEARCH_READY'},slowTab,()=>{});
  announce();
  assert.equal([...timers].filter(t=>!beforeReady.has(t)).length,1,'One reader timer replaces the navigation timer');
  const observed=new Set(timers);
  announce();
  assert.deepEqual(timers,observed,'Repeated ready messages cannot extend the deadline');
  }
  requests[0].resolve(ready([sold])); await a; await b; await flush();
  assert.equal(created.length, 2); assert.ok(removed.includes(10));
  assert.equal((await send(query)).sales.length, 1); assert.equal(created.length, 2, 'Five-minute cache avoids repeat searches');
  onRemove[1](11); assert.equal((await other).state, 'unknown'); await flush();
  assert.ok(removed.includes(11)); assert.ok(!removed.includes(1)); assert.equal(timers.size, 0, 'All queue and active watchdogs cleared');
  const timeout = send('Unreachable Game PS4'); await flush(); for (const fn of [...timers]) fn();
  assert.equal((await timeout).state, 'unknown'); await flush(); assert.equal(timers.size, 0);
  const badLayout = send('Unreadable sold layout PS4'); await flush();
  const reason = 'The helper could not identify the sold-results heading on the eBay page.';
  requests.at(-1).resolve({state:'unknown',sales:[],reason});
  assert.equal((await badLayout).reason,reason);
  const delayed = send('Pikmin 1 + 2 Nintendo Switch'); await flush();
  const firstRead=requests.at(-1), firstLength=requests.length, tabCount=created.length;
  const announce={type:'P2W_EBAY_SEARCH_READY'};
  const searchTab={tab:{id:firstRead.id},frameId:0,url:created.at(-1).url};
  listeners[1](announce,searchTab,()=>{});
  listeners[1](announce,searchTab,()=>{});
  firstRead.resolve(undefined); await flush();
  assert.equal(requests.length,firstLength+1,'Readiness during a failed send must reach the reader once');
  assert.equal(requests.at(-1).id,firstRead.id);
  assert.equal(created.length,tabCount,'Do not open another search tab');
  listeners[1](announce,searchTab,()=>{});
  requests.at(-1).resolve(outageResult);
  assert.equal((await delayed).serviceError,true,'Never turn a service page into a new search');
  await flush();
  assert.equal(requests.length,firstLength+1);
  assert.equal(timers.size,0);
  const unrelated = send('Lost Odyssey 360'); await flush();
  const otherRead=requests.at(-1), beforeUnrelated=requests.length;
  const targetTab={tab:{id:otherRead.id},frameId:0,url:created.at(-1).url};
  listeners[1](announce,{...targetTab,url:searchTab.url},()=>{});
  listeners[1](announce,{...targetTab,frameId:1},()=>{});
  otherRead.resolve(undefined); await flush();
  assert.equal(requests.length,beforeUnrelated,'Wrong query and child frames do not qualify');
  listeners[1](announce,targetTab,()=>{}); await flush();
  requests.at(-1).resolve(ready([]));
  assert.equal((await unrelated).state,'ready');
  for (const q of ['Pikmin 1 + 2 Nintendo Switch','Chrono Trigger DS']) {
    const altered=send(q); await flush();
    const req=requests.at(-1), size=requests.length;
    req.resolve(undefined); await flush();
    const owner={tab:{id:req.id},frameId:0,url:'https://www.ebay.com/sch/i.html?_nkw='+encodeURIComponent(q)+'&_from=R40'};
    for(const other of [{...owner,frameId:1},{...owner,tab:{id:1}},{...owner,url:owner.url.replace('_nkw=','_nkw=x')},
        {...owner,url:owner.url.replace('www.ebay.com','unrelated.example')}])
      listeners[1](reports[0],other,()=>{});
    assert.equal(requests.length,size);
    listeners[1](announce,owner,()=>{});
    assert.equal(removed.includes(req.id),false);
    listeners[1](announce,owner,()=>{});
    assert.equal(requests.at(-1).m.type,'P2W_EBAY_SEARCH_STATUS');
    assert.equal(requests.at(-1).id,req.id);
    content.location.href=owner.url;
    readers[0](requests.at(-1).m,{id:'helper'},status=>requests.at(-1).resolve({...status,state:'ready',sales:[sold]}));
    const failed=await altered;
    assert.equal(failed.state,'unknown');
    assert.equal(failed.serviceError,true);
    assert.equal(failed.sales.length,0);
    assert.equal(requests.length,size+1);
    assert.ok(removed.includes(req.id));
    const retry=send(q); await flush();
    assert.equal(requests.length,size+2,'No cached outage');
    requests.at(-1).resolve(ready([]));
    assert.equal((await retry).state,'ready');
    await flush();
  }
  // A status-only answer from a previous document must never close a
  // recovered tab. Unknown replies during a redirect cannot hide an outage.
  for(const [q,mode] of [['Blood Omen Legacy of Kain PS1','late'],['Tekken 4 PS2','early'],['Ratchet Deadlocked PS2','overlap']]) {
    const scan=send(q); await flush();
    const initial=requests.at(-1), expected={tab:{id:initial.id},frameId:0,url:created.at(-1).url};
    const shifted={...expected,url:'https://www.ebay.com/sch/i.html'};
    const count=created.length;
    if(mode==='late'){initial.resolve(undefined);await flush();}
    listeners[1](announce,shifted,()=>{});
    const probe=requests.at(-1);
    assert.equal(probe.m.type,'P2W_EBAY_SEARCH_STATUS');
    if(mode==='early'){
      initial.resolve({state:'unknown',sales:[]});await flush();
      assert.ok(!removed.includes(initial.id),'Wait for the explicit error verdict');
      probe.resolve({serviceError:true,sales:[sold]});
      const error=await scan;
      assert.equal(error.serviceError,true);assert.equal(error.sales.length,0);
    }else{
      listeners[1](announce,expected,()=>{});
      probe.resolve({serviceError:true});await flush();
      assert.ok(!removed.includes(initial.id),'Stale redirect error must not close the restored search');
      if(mode==='overlap'){initial.resolve({state:'unknown',sales:[]});await flush();}
      const current=requests.at(-1);
      assert.equal(current.m.type,'P2W_EBAY_SEARCH_READ');
      current.resolve(ready([sold]));
      assert.equal((await scan).state,'ready');
    }
    await flush();
    assert.equal(created.length,count);
    assert.equal(timers.size,0);
  }
  // A same-tab redirect can lose the entire query. Only the outage
  // boolean can return, never unrelated cards or error reference text.
  for (const [q,tail] of [['Puppeteer PS3',''],['Jeanne d Arc PSP','?_nkw=&amp=0']]) {
    const pending=send(q); await flush();
    const initial=requests.at(-1),size=requests.length;
    initial.resolve(undefined);await flush();
    const owner={tab:{id:initial.id},frameId:0,url:'https://www.ebay.com/sch/i.html'+tail};
    for(const wrong of [{...owner,frameId:1},{...owner,tab:{id:1}},
      {...owner,url:'https://www.ebay.com/sch/i.html?_nkw=&_nkw=other'},
      {...owner,url:'https://www.ebay.com/sch/i.html?_nkw=unrelated'},
      {...owner,url:owner.url.replace('www.ebay.com','other.example')}])listeners[1](announce,wrong,()=>{});
    assert.equal(requests.length,size);
    listeners[1](announce,owner,()=>{});
    const status=requests.at(-1);
    assert.equal(status.m.type,'P2W_EBAY_SEARCH_STATUS');
    assert.equal(status.m.query,'');
    content.location.href=owner.url;
    content.document=doc;
    readers[0](status.m,{id:'helper'},reply=>assert.deepEqual(JSON.parse(JSON.stringify(reply)),{serviceError:false}));
    content.document=outageDoc;
    readers[0](status.m,{id:'helper'},reply=>status.resolve({...reply,sales:[sold]}));
    const failed=await pending;
    assert.equal(failed.serviceError,true);
    assert.equal(failed.sales.length,0);
    assert.equal(requests.length,size+1);
    assert.ok(removed.includes(initial.id));
    assert.equal(timers.size,0);
  }
  const pageListeners = new Set(), messages = [];
  const pageWindow = { addEventListener: (t, f) => pageListeners.add(f), removeEventListener: (t, f) => pageListeners.delete(f),
    postMessage: data => queueMicrotask(() => { for (const f of [...pageListeners]) f({ data, source: pageWindow, origin: 'https://play2wingames.com' }); }) };
  let oldHelper = false, legacySearch = false;
  let missNextPing = false, offline = false;
  const bridge = vm.createContext({ window: pageWindow, location: { origin: 'https://play2wingames.com' }, crypto: require('node:crypto').webcrypto, setTimeout, clearTimeout,
    chrome: { runtime: { sendMessage: m => {
      messages.push(m);
      if (offline && m.type==='P2W_EBAY_CAPABILITY') return Promise.resolve(null);
      if (missNextPing && m.type === 'P2W_EBAY_CAPABILITY') { missNextPing = false; return Promise.resolve(null); }
      if (oldHelper) return Promise.resolve({ available: true, protocol: 2, targeted: 1 });
      if (legacySearch && m.type==='P2W_EBAY_CAPABILITY') return Promise.resolve({available:true,version:'1.1.8',protocol:2,targeted:1,search:1,pagination:1,location:1});
      return new Promise(resolve => { for (const h of listeners) if (h(m, sender, resolve)) return; resolve(null); });
    } } } });
  vm.runInContext(fs.readFileSync('trade-in/browser-helper/bridge.js', 'utf8'), bridge);
  vm.runInContext(fs.readFileSync('trade-in/stock-helper-client.js', 'utf8'), bridge);
  assert.equal((await pageWindow.P2WEbayHelper.search(query)).sales[0].price, 4000);
  assert.equal(messages.at(-1).type, 'P2W_EBAY_SEARCH'); assert.equal(pageListeners.size, 2, 'Request listeners clean up');
  const pageTwo=pageWindow.P2WEbayHelper.search(query,2);await flush();
  assert.equal(new URL(created.at(-1).url).searchParams.get('_pgn'),'2','Page travels through client, bridge and worker');
  requests.at(-1).resolve({...ready([sold]),page:2});assert.equal((await pageTwo).page,2);
  assert.equal((await pageWindow.P2WEbayHelper.search(query,2)).sales[0].sellerCountry,'United States','Worker preserves observed country');
  const beforeCachedPage=created.length;assert.equal((await pageWindow.P2WEbayHelper.search(query,2)).page,2);assert.equal(created.length,beforeCachedPage,'Cache separates pages');
  missNextPing = true;
  assert.equal((await pageWindow.P2WEbayHelper.search(query,2)).page, 2, 'One missed capability reply does not interrupt pagination');
  assert.deepEqual(messages.slice(-3).map(m => m.type), ['P2W_EBAY_CAPABILITY', 'P2W_EBAY_CAPABILITY', 'P2W_EBAY_SEARCH']);
  const fresh=pageWindow.P2WEbayHelper.search(query,2,true), sharedFresh=pageWindow.P2WEbayHelper.search(query,2,true);
  await flush();assert.equal(created.length,beforeCachedPage+1,'Fresh retry bypasses cache but coalesces concurrent requests');
  assert.equal(messages.filter(m=>m.type==='P2W_EBAY_SEARCH').at(-1).refresh,true,'Fresh flag crosses the bridge');
  requests.at(-1).resolve({...ready([sold]),page:2});await fresh;await sharedFresh;
  const afterFresh=created.length;await pageWindow.P2WEbayHelper.search(query,2);
  assert.equal(created.length,afterFresh,'Successful retry refreshes cache for normal requests');
  {
    const page=refresh=>pageWindow.P2WEbayHelper.search(query,2,refresh);
    const refresh=page(true);await flush();
    const overlap=page(false);await flush();
    assert.equal(created.length,afterFresh+1,'No duplicate tabs for refresh');
    requests.at(-1).resolve(outageResult);
    assert.equal((await refresh).serviceError,true);
    assert.equal((await overlap).serviceError,true,'No stale rows during refresh');
    await flush();
    const recovery=page(false);await flush();
    assert.equal(created.length,afterFresh+2,'Old cached results cannot hide a service error');
    requests.at(-1).resolve({...ready([]),page:2});
    assert.equal((await recovery).sales.length,0);
    await flush();assert.equal((await page(false)).sales.length,0);
    assert.equal(created.length,afterFresh+2);
  }
  const abortRanked=new AbortController(), abortRecent=new AbortController();
  const opened=created.length;
  const currentPage=pageWindow.P2WEbayHelper.search('Pikmin 1 2 Switch',1,false,abortRanked.signal);
  const waitingPage=pageWindow.P2WEbayHelper.searchRecent('Mario Kart 8 Deluxe Switch',1,abortRecent.signal);
  await flush();
  const staleSearch=requests.at(-1);
  assert.equal(created.length,opened+1,'Second page queued while first tab is running');
  abortRecent.abort(); await flush();
  assert.equal((await waitingPage).reason,'cancelled');
  abortRanked.abort(); await flush();
  assert.equal((await currentPage).reason,'cancelled');
  assert.ok(removed.includes(staleSearch.id));
  assert.equal(created.length,opened+1,'No tab for abandoned queued page');
  assert.equal(timers.size,0);
  staleSearch.resolve(ready([sold])); await flush();
  const activePage=pageWindow.P2WEbayHelper.search('Pikmin 1 2 Switch');
  await flush();
  assert.equal(created.length,opened+2,'Rescan has no cached cancellation');
  requests.at(-1).resolve(ready([sold])); assert.equal((await activePage).state,'ready');
  await flush();
  assert.equal(pageListeners.size,2);
  const serviceQuery = 'Final Fantasy VII PS1';
  const failedPage = pageWindow.P2WEbayHelper.search(serviceQuery,2);
  await flush();
  requests.at(-1).resolve(outageResult);
  assert.equal((await failedPage).serviceError,true,'The helper bridge preserves service failures');
  const afterFailure = created.length;
  const nextRun = pageWindow.P2WEbayHelper.search(serviceQuery,2);
  await flush();
  assert.equal(created.length,afterFailure+1,'A service failure must not poison the search cache');
  requests.at(-1).resolve({...ready([]),page:2});
  assert.equal((await nextRun).state,'ready');
  const recentRequest = pageWindow.P2WEbayHelper.searchRecent(query, 2);
  await flush();
  assert.equal(new URL(created.at(-1).url).searchParams.get('_sop'), '13', 'Newest-first mode crosses the client and worker boundary');
  assert.equal(requests.at(-1).m.order, 'recent');
  requests.at(-1).resolve({ ...ready([sold]), page: 2, order: 'recent' });
  assert.equal((await recentRequest).order, 'recent');
  assert.equal((await pageWindow.P2WEbayHelper.search(query, 2)).order, 'price', 'The worker separates ranked and recent results');
  assert.equal(new URL(created.at(-1).url).searchParams.get('LH_PrefLoc'),'3');
  const overseas=pageWindow.P2WEbayHelper.search(query,2,false,undefined,true);
  await flush();
  assert.equal(new URL(created.at(-1).url).searchParams.has('LH_PrefLoc'),false);
  assert.equal(requests.at(-1).m.worldwide,true);
  requests.at(-1).resolve({...ready([sold]),page:2});
  assert.equal((await overseas).state,'ready');
  // Reproduce a green header immediately followed by an unanswered search.
  const client = pageWindow.P2WEbayHelper, statuses = [];
  worker.chrome.runtime.getManifest = () => JSON.parse(fs.readFileSync('trade-in/browser-helper/manifest.json','utf8'));
  client.onStatus = h => statuses.push(invoke(ctx,'floorHelperStatusInfo',h).state);
  messages.length=0;
  const [header,available]=await Promise.all([client.status(),client.targetedAvailable()]);
  assert.equal(client.northAmerica,true);
  assert.equal(header.version,worker.chrome.runtime.getManifest().version); assert.ok(available);
  assert.equal(messages.length,1,'Concurrent checks share one live handshake');
  offline=true;
  const lost=await client.search(query);
  assert.equal(lost.disconnected,true);
  assert.doesNotMatch(lost.reason,/1\.1\.|update|download/i);
  assert.deepEqual(statuses,['connected','missing']);
  assert.equal(messages.length,3,'Only a delayed recheck, no search tabs on lost contact');
  offline=false;
  await client.status();
  assert.equal(statuses.at(-1),'connected');
  ctx.setTimeout=(fn,ms)=>ms===1500 ? setImmediate(fn) : originalTimer(fn,ms);
  for(const [name,platform,correct,wrong] of [
    ['Vanquish','Playstation 3','Vanquish PS3 Complete CIB','Vanquish Xbox 360 Complete CIB'],
    ['WWE 2K20','Playstation 4','WWE 2K20 PS4 Complete CIB','WWE 2K19 PS4 Complete CIB']
  ]){
    const c=searchCur();
    c.product={...c.product,'product-name':name,'console-name':platform};
    const calls=[];
    await invoke(ctx,'runFloorEbaySearch',c,()=>{},()=>false,{search:async(q,p,refresh)=>{
      calls.push([q,p,refresh]);
      return calls.length===1 ? lost : ready([{...anchor,title:correct},{...newSale,title:wrong}]);
    }},null,null);
    assert.equal(calls.length,2);
    assert.deepEqual(calls[0],calls[1]);
    assert.ok(rows(c).some(r=>r.title===correct && !r.odd));
    assert.ok(!rows(c).some(r=>r.title===wrong && !r.odd));
    assert.doesNotMatch(invoke(ctx,'floorDirectSearchHtml',c),/helper did not respond|update needed/i);
  }
  const dropped=searchCur(); let attempts=0;
  await invoke(ctx,'runFloorEbaySearch',dropped,()=>{},()=>false,{search:async()=>{ attempts++; return lost; }},null,null);
  assert.equal(attempts,2);
  assert.match(invoke(ctx,'floorDirectSearchHtml',dropped),/Retry search/);
  assert.doesNotMatch(invoke(ctx,'floorDirectSearchHtml',dropped),/download|update|1\.1\.8/i);
  ctx.setTimeout=originalTimer;
  legacySearch=true;messages.length=0;
  assert.equal((await pageWindow.P2WEbayHelper.search(query,2,true)).retryUnsupported,true);
  assert.equal(messages.length,1,'Helper without fresh-read capability receives only a ping');
  assert.equal((await pageWindow.P2WEbayHelper.search(query,2)).page,2,'Existing helper still supports normal cached searches');
  messages.length = 0;
  assert.equal((await pageWindow.P2WEbayHelper.searchRecent(query)).state, 'unavailable');
  assert.equal(messages.length, 1, 'Legacy helpers receive only a capability ping for incremental searches');
  legacySearch=false;
  oldHelper = true; messages.length = 0;
  const outdated=await client.search(query);
  assert.equal(outdated.state,'unavailable');
  assert.ok(outdated.helperUpdate);
  const incompatible=searchCur();
  await invoke(ctx,'runFloorEbaySearch',incompatible,()=>{},()=>false,{search:async()=>outdated},null,null);
  assert.equal(invoke(ctx,'floorSearchReviewWarnings',incompatible)[0].label,'Helper update needed');
  assert.equal(statuses.at(-1),'update');
  assert.equal(messages.length, 1, 'Old worker receives only a capability ping, never a search tab request');
  console.log('Direct eBay sold parsing, conditions, deduplication, baseline/premiums, cancellation, tab queue/cache/timeouts passed.');
})().catch(e => { console.error(e); process.exitCode = 1; });

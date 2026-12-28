'use strict';
const fs = require('node:fs'), vm = require('node:vm'), assert = require('node:assert/strict');
const root = 'trade-in/browser-helper/';
const manifest = JSON.parse(fs.readFileSync(root + 'manifest.json', 'utf8'));
let readHandler, tick, now = 0, clicks = 0, timerCleared = false;
const reader = vm.createContext({ URL, Date: { now: () => now },
  setInterval(fn) { tick = fn; return 1; }, clearInterval() { timerCleared = true; },
  chrome: { runtime: { id: 'helper', onMessage: { addListener(h) { readHandler = h; } }, sendMessage: async () => {} } } });
vm.runInContext(fs.readFileSync(root + 'ebay-reader.js', 'utf8'), reader);
// Minimal DOM fixture follows original eBay item markup, not the collapsed SOLD card.
const el = (text = '', visible = true, strike = false) => ({ textContent: text,
  getClientRects: () => visible ? [1] : [], matches: () => strike, querySelector: () => null, querySelectorAll: () => [] });
function fixture({ title = 'Skylanders Giants Glow In The Dark Sonic Boom', conversions = [], status = 'This listing sold on Mon, Oct 19 at 10:00 AM.', price = 'US $18.00', offer = false, condition = '', location = '', quantity = '', hiddenQuantity = false,
  strike = false, hiddenStrike = false, hiddenSold = false, summary = false, conflict = false, hiddenPrice = false, duplicatePrice = false } = {}) {
  const primary = el(), section = el(), main = el();
  primary.querySelectorAll = s => s === '.x-price-primary__price' ? [el(price, !hiddenPrice), ...(duplicatePrice ? [el(price)] : [])]
    : [el(price, true, strike), el('$99.99', !hiddenStrike && strike, strike)];
  section.querySelector = () => primary;
  section.querySelectorAll = s => s === '.x-price-approx .x-price-approx__price' ? conversions : offer ? [el(offer === true ? 'Best offer accepted' : offer)] : [];
  const qty = el(quantity, !hiddenQuantity); qty.querySelectorAll = () => [el(quantity, !hiddenQuantity)];
  main.querySelector = s => s === 'h1.x-item-title__mainTitle' ? el(title) : s === '.x-item-condition-text' ? el(condition) : s === '.x-price-section' ? section : s === '.x-quantity' ? qty : null;
  main.querySelectorAll = () => location ? [el(location)] : [];
  return { readyState: 'complete', defaultView: { getComputedStyle: () => ({ textDecorationLine: '' }) },
    querySelector: selector => selector === '#mainContent' && !summary ? main : null,
    querySelectorAll: s => s === 'button' ? [] : [el(status, !hiddenSold), ...(conflict ? [el('This listing has ended.')] : [])] };
}
function parse(options, url = 'https://www.ebay.com/itm/404870222598') {
  reader.doc = fixture(options); reader.href = url;
  return vm.runInContext('readEbaySale(doc, "404870222598", href)', reader);
}
assert.equal(parse().state, 'sold'); assert.equal(parse().price, 1800);
assert.equal(parse({price:'US $1,234.99'}).price,123499);
{
  const cad = { title:'Attack On Titan - Sony PlayStation 4, PS4 - GREAT CONDITION',
    status:'This listing sold on Fri, Oct 30 at 8:01 PM.', price:'C $54.99', conversions:[el('US $38.24')] };
  assert.equal(parse(cad).state,'sold');
  assert.equal(parse(cad).price,3824);
  assert.equal(parse({...cad,title:'Zelda Skyward Sword Wii',price:'CAD $39.99',conversions:[el('US $27.81')]}).price,2781);
  for (const conversions of [[],[el('US $38.24',false)],[el('US $38.24',true,true)],
    [el('US $38.24'),el('US $39.00')],[el('$38.24')],[el('US $0.00')]])
    assert.equal(parse({...cad,conversions}).state,'unknown');
  assert.equal(parse({...cad,price:'AU $54.99'}).state,'unknown');
  assert.equal(parse({...cad,offer:true}).state,'offer');
  assert.equal(parse({...cad,status:'This listing has ended.'}).state,'ended');
  assert.equal(parse({...cad,price:'US $54.99'}).price,5499);
}
{
  const href='https://www.ebay.com/itm/404870222598';
  const original=fixture(), find=original.querySelector;
  const read=()=>reader.readEbaySale(original,'404870222598',href);
  for (const other of [href,href.replace('itm/','itm/Title/'),'/itm/404870222598?foo=1','https://www.ebay.com/p/999999999']) {
    original.querySelector=s=>s.includes('canonical')?{href:other}:find(s);
    assert.equal(read().state,'sold','Same original or no item ID');
  }
  original.querySelector=s=>s.includes('canonical')?{href:'/itm/Other/404870222599'}:find(s);
  assert.equal(read().state,'unknown','A replacement item must never verify this sale');
  original.querySelector=find;
  for (const url of [href.replace('itm','suggested/itm'),href.replace('.com/', '.com:81/'),href+'1'])
    assert.equal(reader.readEbaySale(original,'404870222598',url).state,'unknown');
  const recommendation=text=>({...el(text),closest:s=>s.includes('carousel')?{}:null});
  original.querySelectorAll=()=>[recommendation('This listing sold.')];
  assert.equal(read().state,'unknown','No sold evidence from suggested items');
  original.querySelectorAll=()=>[el('This item sold.'),recommendation('This listing was ended by the seller')];
  assert.equal(read().state,'sold','Suggested ended listing does not invalidate the original');
}
assert.equal(parse({price:'US $35,00'}).state,'unknown');

for(const status of ['This item sold out.', 'This listing sold on another site.', 'This listing was sold previously and relisted.']) {
  const value=parse({status});
  assert.equal(value.state,'unknown',status);
  assert.equal(value.statusText,undefined,'No other-market sale may be elevated by AI');
}
assert.equal(parse({status:'This item was sold.'}).state,'sold');
assert.equal(parse({status:'This listing sold on Monday, September 14, 2026 at 2:48 AM.'}).state,'sold');
assert.equal(parse({status:'This item sold out.',quantity:'Out of Stock 3 sold'}).state,'multi-sold');
const shortStatus='Item sold on Fri, Nov 20 at 3:06 PM.';
assert.equal(parse({status: shortStatus,price:'US $73.00',condition:'Very Good\nVery Good'}).state,'sold');
assert.equal(parse({status: shortStatus,condition:'Like New\nLike New'}).conditionText,'Like New');
assert.equal(parse({status: shortStatus,condition:'Brand New\nBrand New'}).conditionText,'Brand New');
assert.equal(parse({status:shortStatus,offer:true}).state,'offer');
assert.equal(parse({status:shortStatus,strike:true}).state,'offer');
for(const fields of [{conflict:true},{hiddenPrice:true},{summary:true},{hiddenSold:true},{status:'Item sold on another site'}])
  assert.equal(parse({status:shortStatus,...fields}).state,'unknown');
reader.doc={...fixture({summary:true}),body:{innerText:'SORRY\nSomething went wrong on our end\n0.ref.123\nPlease go back and try again.'}};
const servicePage=vm.runInContext('readEbaySale(doc, "404870222598", href)',reader);
assert.equal(servicePage.state,'unknown');
assert.equal(servicePage.reason,'ebay-service-error');
reader.doc.body.innerText='SORRY!\nSomething went\nwrong on our end\n0.ref.123\nPlease go back and\ntry again.';
assert.equal(vm.runInContext('readEbaySale(doc, "404870222598", href)',reader).reason,'ebay-service-error');
reader.doc = fixture({status:'Sold on October 19.'});
reader.href = 'https://www.ebay.com/itm/404870222598';
const gallery = reader.doc.querySelector('#mainContent');
const image = (url, visible = true) => ({...el('',visible), currentSrc:url});
const galleryUrl = 'https://i.ebayimg.com/images/g/Ab~-Example/s-l1600.webp';
gallery.querySelectorAll = selector => selector.includes('ux-image-carousel') ? [
  image(galleryUrl), image(galleryUrl.replace('1600','64')), image(galleryUrl.replace('Ab','Cd'),false),
  {...image(galleryUrl.replace('Ab','Ef')),alt:'Stock photo'}, image('https://example.org/unrelated.jpg')] : [];
const evidence = vm.runInContext('readEbaySale(doc,"404870222598",href)',reader);
assert.equal(evidence.state,'unknown');
assert.equal(evidence.statusText,'Sold on October 19.');
assert.deepEqual(Array.from(evidence.photos),[galleryUrl]);
// GT6, eBay 318756451646: #mainContent has the price but no images.
// Its sibling #PicturePanel has thumbnails and 3 original carousel images.
{
  const doc=fixture({price:'US $59.88',status:'This listing sold on Mon, Oct 5 at 7:57 PM.',condition:'Like New'});
  const main=doc.querySelector('#mainContent'), lookup=main.querySelector;
  main.querySelector=s=>s==='h1.x-item-title__mainTitle' ? el('Gran Turismo 6 Anniversary Edition PlayStation 3 PS3 Racing Game') : lookup(s);
  const originals=['C7MAAeSwRqBqhlFL','lrQAAeSwhq5qhlFr','EkEAAeSwzkRqhlFr'].map(id=>'https://i.ebayimg.com/images/g/'+id+'/s-l1600.webp');
  const panel={querySelectorAll:s=>s.includes('ux-image-carousel-item') ? [
    {...image(galleryUrl),alt:'Stock photo'}, image('https://example.org/other.jpg'),
    ...originals.map(url=>({...image(url.replace('1600','960')),getAttribute:k=>k==='data-zoom-src'?url:null}))
  ]:[]};
  doc.querySelector=s=>s==='#PicturePanel'?panel:s==='#mainContent'?main:null;
  reader.splitDoc=doc;
  const split=vm.runInContext('readEbaySale(splitDoc,"318756451646","https://www.ebay.com/itm/318756451646?nordt=true&rt=nc")',reader);
  assert.equal(split.state,'sold');
  assert.equal(split.price,5988);
  assert.deepEqual(Array.from(split.photos),originals);
  doc.querySelector=s=>s==='#PicturePanel'?panel:null;
  assert.equal(vm.runInContext('readEbaySale(splitDoc,"318756451646","https://www.ebay.com/itm/318756451646")',reader).state,'unknown');
}

assert.equal(parse({status:'This item has not sold'}).statusText,undefined);
assert.equal(parse({condition:'Brand New: unopened'}).conditionText,'Brand New');
assert.equal(parse({condition:'New (Other): opened box'}).conditionText,'New (Other)');
assert.equal(parse({condition:'Used: tested'}).conditionText,'Used');
assert.equal(parse({condition:'Very Good - Refurbished: tested'}).conditionText,'Very Good - Refurbished');
const multi = { status: 'This item is out of stock.', quantity: 'Out of Stock · 3 sold', price: 'US $99.88' };
assert.equal(parse({ ...multi, quantity: 'Out of Stock3 sold' }).unitsSold, 3, 'Adjacent live availability spans have no textContent separator');
assert.equal(parse(multi).state, 'multi-sold');
assert.equal(parse(multi).unitsSold, 3);
assert.equal(parse(multi).price, 9988);
function originalWithCounter(panelText) {
  const original = fixture({...multi,quantity:'',price:'US $42.95'});
  const main = original.querySelector('#mainContent');
  const find = main.querySelector;
  main.querySelector = selector => selector === 'input#qtyTextBox'
    ? {...el(''),parentElement:{innerText:panelText,parentElement:main}} : find(selector);
  reader.doc = original;
  return vm.runInContext('readEbaySale(doc,"404870222598",href)', reader);
}
assert.equal(originalWithCounter('Quantity:\nOut of Stock · 2 sold').unitsSold, 2);
assert.equal(originalWithCounter('Out of Stock').state, 'unknown');
assert.equal(originalWithCounter('Out of Stock · 2 sold · 3 sold').state, 'unknown');
for (const change of [{ quantity: 'Out of Stock' }, { quantity: '0 sold' }, { hiddenQuantity: true },
  { quantity: '3 sold 4 sold' }, { hiddenPrice: true }, { price: 'US $99.88 to $120.00' }])
  assert.equal(parse({ ...multi, ...change }).state, 'unknown');
assert.equal(parse({ ...multi, offer: true }).state, 'offer');
assert.equal(parse({ ...multi, strike: true }).state, 'offer');
assert.equal(parse({ ...multi, status: 'This listing has ended.' }).state, 'ended');
assert.equal(parse({location:'Located in: Toronto, Canada'}).sellerCountry,'Toronto, Canada');
assert.equal(parse({location:'Located in: Rome, Italy'}).locationSource,'ebay-located-in');
assert.equal(parse({location:'Delivery to Italy'}).sellerCountry,undefined);
assert.equal(parse({location:'Located in Naples, Italy · Ships to United States'}).sellerCountry,'Naples, Italy');
assert.equal(parse({location:'Located in: Canada, Delivery to Italy'}).sellerCountry,'Canada');
assert.equal(parse({ price: 'US $1,300.00' }).price, 130000);
assert.equal(parse({ status: 'This listing has ended.' }).state, 'ended');
assert.equal(parse({ status: 'This listing has ended.' }).confirmedUnsold, undefined);
const sellerEnded = 'This listing was ended by the seller on Tue, Oct 27 at 12:23 AM because the item is no longer available.';
assert.equal(parse({ status: sellerEnded }).confirmedUnsold, true);
assert.equal(parse({ offer: true }).state, 'offer', 'SOLD badge must not override accepted offer');
for (const title of ['Kingdom Hearts PS2 Black Label CIB','Tekken 4 PS2 CIB']) {
  for (const offer of ['Best\u00a0offer accepted','Best Offer\naccepted','Offer accepted','Accepted offer','Accepted a Best Offer','Accepted an offer'])
    assert.equal(parse({title,offer}).state,'offer',offer);
  for (const offer of ['or Best Offer','Offers accepted','Best offer not accepted','No offer accepted','No Best Offer accepted','Best offer available'])
    assert.equal(parse({title,offer}).state,'sold',offer);
}
assert.equal(parse({ strike: true }).state, 'offer');
assert.equal(parse({ hiddenStrike: true }).state, 'sold', 'Hidden/unrelated old prices do not exclude a sale');
for (const options of [{ summary: true }, { hiddenSold: true }, { conflict: true }, { hiddenPrice: true },
  { duplicatePrice: true }, { price: 'C $18.00' }, { price: 'US $0.00' }, { status: 'This listing is active' }]) assert.equal(parse(options).state, 'unknown');
for (const url of ['https://evil.test/itm/404870222598', 'https://www.ebay.com/itm/999999999999']) assert.equal(parse({}, url).state, 'unknown');
// Real Road Redemption archive layout (167370273675): visible condensed ENDED
// card, hidden full item and no price panel. Ignore recommendations and SOLD summaries.
function archivedCard(status = 'Ended', hidden = false, missingTitle = false) {
  const card = el('', !hidden);
  card.querySelector = selector => selector.includes('__title') ? (missingTitle ? null : el('Road Redemption - Sony PlayStation 4', !hidden)) : el(status, !hidden);
  return { querySelectorAll: () => [], querySelector: selector => selector === '.x-vi-evo-cvip-container--condensed .x-item-condensed-card' ? card : null };
}
reader.doc = archivedCard(); reader.href = 'https://www.ebay.com/itm/167370273675?nordt=true&rt=nc';
const archivedRead = () => vm.runInContext('readEbaySale(doc, "167370273675", href)', reader);
assert.equal(archivedRead().state, 'ended');
assert.equal(archivedRead().title, 'Road Redemption - Sony PlayStation 4');
reader.doc.querySelectorAll = () => [el(sellerEnded)];
assert.equal(archivedRead().confirmedUnsold, true, 'Seller-ended banner survives condensed archive layout');
for (const [status, hidden, missingTitle] of [['Sold', false, false], ['Ended', true, false], ['Ended', false, true], ['123 sold', false, false]]) {
  reader.doc = archivedCard(status, hidden, missingTitle);
  assert.equal(archivedRead().state, 'unknown');
}
reader.doc = archivedCard(); reader.href = 'https://www.ebay.com/p/8617';
assert.equal(archivedRead().state, 'unknown', 'A catalog redirect cannot identify an original ended sale');
reader.doc = fixture({ status: 'This listing has ended.' });
const endedMain = reader.doc.querySelector('#mainContent');
endedMain.querySelector = selector => selector === 'h1.x-item-title__mainTitle' ? el('Road Redemption - Sony PlayStation 4') : null;
reader.href = 'https://www.ebay.com/itm/167370273675';
assert.equal(archivedRead().state, 'ended', 'Full ended page does not need a price');
reader.location = { pathname: '/itm/404870222598', href: 'https://www.ebay.com/itm/404870222598' };
reader.document = fixture({ summary: true });
reader.document.querySelectorAll = s => s === 'button' ? [{ ...el('See original listingSee original listing'), click() { clicks++; reader.document = fixture({ offer: true }); } }] : [];
let readResult;
assert.equal(readHandler({ type: 'P2W_EBAY_READ', id: '404870222598' }, { id: 'other' }, () => {}), false);
assert.equal(readHandler({ type: 'P2W_EBAY_READ', id: '404870222598' }, { id: 'helper' }, v => readResult = v), true);
for (now = 500; now <= 4000; now += 500) tick();
assert.equal(clicks, 1); assert.equal(readResult.state, 'offer'); assert.equal(timerCleared, true);
readResult = null; timerCleared = false; now = 0; reader.document = fixture({ summary: true });
readHandler({ type: 'P2W_EBAY_READ', id: '404870222598' }, { id: 'helper' }, v => readResult = v);
for (now = 500; now <= 18500; now += 500) tick();
assert.equal(readResult.state, 'unknown'); assert.equal(timerCleared, true);

const sender = { url: 'https://play2wingames.com/trade-in/', frameId: 0, tab: { id: 1 } };
let handler, removedHandler, nextId = 10, created = [], removed = [], pending = [], watchdogs = new Set();
const background = vm.createContext({ URL, Date, Map,
  setTimeout(fn) { watchdogs.add(fn); return fn; }, clearTimeout(fn) { watchdogs.delete(fn); },
  pricingSender: s => s.url === sender.url && s.frameId === 0 && Number.isInteger(s.tab?.id),
  chrome: { runtime: { getManifest: () => manifest, onMessage: { addListener(h) { handler = h; } } }, tabs: {
    create: async args => { created.push(args); return { id: nextId++ }; },
    remove: async id => { removed.push(id); },
    sendMessage: (id, message) => new Promise((resolve,reject) => pending.push({ id, message, resolve, reject })),
    onRemoved: { addListener(h) { removedHandler = h; } },
  } } });
vm.runInContext(fs.readFileSync(root + 'ebay-background.js', 'utf8'), background);
const flush = () => new Promise(r => setImmediate(r));
const url = id => `https://www.ebay.com/itm/${id}`;
const send = (message, from = sender) => new Promise(resolve => { if (!handler(message, from, resolve)) resolve(null); });
const check = id => send({ type: 'P2W_EBAY_CHECK', url: url(id), protocol: 2, mode: 'manual' });
const result = (job, extra = {}) => ({ id: job.message.id, title: 'Example Game PS4', state: 'sold', price: 1800, ...extra });
(async () => {
  assert.equal((await send({ type: 'P2W_EBAY_CAPABILITY' })).version, manifest.version);
  assert.equal((await send({ type: 'P2W_EBAY_CAPABILITY' })).protocol, 2);
  assert.equal(await send({ type: 'P2W_EBAY_CHECK', url: url('404870222598') }, { ...sender, url: 'https://evil.test/' }), null);
  assert.equal(await send({ type: 'P2W_EBAY_CHECK', url: url('404870222598') }, { ...sender, frameId: 1 }), null);
  for (const bad of ['https://evil.test/itm/404870222598', 'http://ebay.com/itm/404870222598', 'https://user@ebay.com/itm/404870222598',
    'https://ebay.com:123/itm/404870222598', 'https://ebay.com/sch/test', 'https://ebay.com/itm/123']) assert.equal((await send({ type: 'P2W_EBAY_CHECK', url: bad, protocol: 2, mode: 'manual' })).state, 'unknown');
  for (const stale of [{}, { protocol: 1, mode: 'manual' }, { protocol: 2, mode: 'automatic' }])
    assert.equal((await send({ type: 'P2W_EBAY_CHECK', url: url('334736933439'), ...stale })).state, 'unknown');
  assert.equal(created.length, 0);
  const one = check('404870222598'), duplicate = check('404870222598'), two = check('404870222599'), three = check('404870222600');
  await flush(); assert.equal(created.length, 2); assert.ok(created.every(c => c.active === false));
  assert.equal(created[0].url, 'https://www.ebay.com/itm/404870222598?nordt=true&rt=nc', 'Original-item redirect controls survive URL cleanup');
  pending[0].resolve(result(pending[0], { state: 'offer' }));
  assert.equal((await one).state, 'offer'); assert.equal((await duplicate).price, null);
  await flush(); assert.equal(created.length, 3); assert.deepEqual(removed, [10]);
  pending[1].resolve(result(pending[1], { id: '999999999999' })); assert.equal((await two).state, 'unknown');
  pending[2].resolve(result(pending[2])); assert.equal((await three).price, 1800); await flush();
  assert.equal((await check('404870222598')).state, 'offer'); assert.equal(created.length, 3, 'Cache prevents re-opening checked listings');
  const endedCheck = check('137429791286'); await flush();
  pending.at(-1).resolve(result(pending.at(-1), { state: 'ended', confirmedUnsold: true }));
  assert.equal((await endedCheck).confirmedUnsold, true, 'Worker forwards explicit seller-ended evidence');
  await flush();
  const timed = check('404870222601'); await flush(); for (const timer of [...watchdogs]) timer();
  assert.equal((await timed).state, 'unknown'); await flush(); assert.equal(watchdogs.size, 0);
  const closed = check('404870222602'); await flush(); removedHandler(15);
  assert.equal((await closed).state, 'unknown'); await flush();
  const abandoned = check('404870222603'); await flush(); removedHandler(1); await flush();
  assert.ok(removed.includes(16), 'Closing requesting page cancels its temporary tabs');
  void abandoned;
  const multiCheck = check('404870222604'); await flush();
  pending.at(-1).resolve(result(pending.at(-1), { state: 'multi-sold', unitsSold: 3, price: 9988 }));
  const multiValue = await multiCheck;
  assert.equal(multiValue.state, 'multi-sold'); assert.equal(multiValue.unitsSold, 3); assert.equal(multiValue.price, 9988);
  await flush();
  // A multi-unit item can change while the browser worker is still alive.
  const targetedMulti = () => send({ type:'P2W_EBAY_CHECK', url:url('404870222604'), protocol:2, mode:'targeted' });
  const priorTabs = created.length;
  assert.equal((await targetedMulti()).price,9988);
  assert.equal(created.length,priorTabs,'Fresh checks stay shared');
  const rechecked = check('404870222604'), sameRead = targetedMulti(); await flush();
  assert.equal(created.length,priorTabs+1,'An explicit recheck reads the current multi-unit listing once');
  pending.at(-1).resolve(result(pending.at(-1), { state:'multi-sold', unitsSold:4, price:7999 }));
  assert.equal((await rechecked).price,7999);
  assert.equal((await sameRead).unitsSold,4,'Simultaneous automation joins the new read');
  await flush();
  vm.runInContext("ebayCache.get('404870222604').checkedAt -= 301",background);
  const newCard = targetedMulti(); await flush();
  assert.equal(created.length,priorTabs+2,'A multi-unit read expires with the sold-search window');
  pending.at(-1).resolve(result(pending.at(-1), { state:'multi-sold', unitsSold:5, price:7499 }));
  assert.equal((await newCard).price,7499); await flush();
  assert.equal((await targetedMulti()).unitsSold,5);
  vm.runInContext("ebayCache.get('404870222600').checkedAt -= 301",background);
  assert.equal((await check('404870222600')).state,'sold','Single-sale cache unaffected');
  assert.equal(created.length,priorTabs+2);
  // A manual refresh after a price change can land on an error.
  // Never replay the old mutable counter as though it had been read again.
  const lostMulti=check('404870222604'); await flush();
  pending.at(-1).resolve({state:'unknown',id:'404870222604',reason:'ebay-service-error'});
  assert.equal((await lostMulti).reason,'ebay-service-error'); await flush();
  const priorRecovery=created.length;
  const freshMulti=targetedMulti(); await flush();
  assert.equal(created.length,priorRecovery+1,'Read again after a failed refresh');
  pending.at(-1).resolve(result(pending.at(-1),{state:'multi-sold',unitsSold:6,price:6999}));
  assert.equal((await freshMulti).price,6999);await flush();
  assert.equal((await targetedMulti()).unitsSold,6);
  assert.equal(created.length,priorRecovery+1,'Share the recovered result');
  const badMulti = check('404870222605'); await flush();
  pending.at(-1).resolve(result(pending.at(-1), { state: 'multi-sold', unitsSold: 0 }));
  assert.equal((await badMulti).state, 'unknown'); await flush();
  const outage = check('404870222606'); await flush();
  pending.at(-1).resolve({id:'404870222606',state:'unknown',reason:'ebay-service-error'});
  assert.equal((await outage).reason,'ebay-service-error'); await flush();
  const beforeRetry=created.length;
  const recovered=check('404870222606'); await flush();
  assert.equal(created.length,beforeRetry+1,'Service errors must not poison the retry cache');
  pending.at(-1).resolve(result(pending.at(-1)));
  assert.equal((await recovered).state,'sold'); await flush();
  const beforeManual = created.length;
  const automatic = () => send({ type:'P2W_EBAY_CHECK', url:url('404870222601'), protocol:2, mode:'targeted' });
  assert.equal((await automatic()).state,'unknown');
  assert.equal(created.length,beforeManual,'A timeout still throttles background checks');
  const retry = check('404870222601'), repeat = check('404870222601'); await flush();
  assert.equal(created.length,beforeManual + 1,'Manual retry after a timeout opens one fresh listing');
  pending.at(-1).resolve(result(pending.at(-1)));
  assert.equal((await retry).state,'sold'); assert.equal((await repeat).state,'sold'); await flush();
  assert.equal((await automatic()).state,'sold');
  assert.equal(created.length,beforeManual + 1,'A successful retry replaces the unknown state');
  const racing = check('404870222608'); await flush();
  const firstSend = pending.at(-1), beforeSend = pending.length, tabsBeforeReady = created.length;
  const signal = { type:'P2W_EBAY_READY' };
  const fromItem = {frameId:0,tab:{id:firstSend.id},url:created.at(-1).url};
  handler(signal,fromItem,()=>{}); handler(signal,fromItem,()=>{});
  assert.equal(pending.length,beforeSend,'No concurrent item reads');
  firstSend.reject(Error('Previous document had no receiver')); await flush();
  assert.equal(pending.length,beforeSend+1,'READY during a rejected send must not be lost');
  assert.equal(pending.at(-1).id,firstSend.id);
  assert.equal(created.length,tabsBeforeReady,'No new page load');
  pending.at(-1).resolve(result(pending.at(-1)));
  assert.equal((await racing).state,'sold'); await flush();
  assert.equal(watchdogs.size,0);
  // An eBay error page can strip the item's ID. Accept one outage flag
  // on this worker's own top-level tab and no replacement sale details.
  {
    const redirected=check('404870222610');await flush();
    const request=pending.at(-1), count=pending.length;
    request.resolve(undefined);await flush();
    const redirect={tab:{id:request.id},url:'https://www.ebay.com/itm/',frameId:0};
    for(const other of [{...redirect,frameId:1},{...redirect,tab:{id:1}},{...redirect,url:'https://example.org/itm/'},{...redirect,url:'https://www.ebay.com/sch/i.html'}])
      handler(signal,other,()=>{});
    assert.equal(pending.length,count);
    handler(signal,redirect,()=>{});handler(signal,redirect,()=>{});
    assert.equal(pending.length,count+1);
    const probe=pending.at(-1);
    assert.deepEqual(JSON.parse(JSON.stringify(probe.message)),{type:'P2W_EBAY_ITEM_STATUS'});
    const previous=[reader.document,reader.location];
    reader.location={href:redirect.url,pathname:'/itm/'};
    reader.document={...fixture({summary:true}),body:{innerText:'Sorry! Something went wrong on our end. 0.abc Please go back and try again.'}};
    readHandler(probe.message,{id:'other'},()=>assert.fail('Wrong sender'));
    readHandler(probe.message,{id:'helper'},v=>{
      assert.equal(JSON.stringify(v),'{"serviceError":true}');
      probe.resolve(v);
    });
    [reader.document,reader.location]=previous;
    const error=await redirected;await flush();
    assert.equal(error.reason,'ebay-service-error');
    assert.equal(error.price,undefined);
    assert.equal(watchdogs.size,0);
    const recovered=check('404870222610');await flush();
    const retry=pending.at(-1);
    assert.equal(retry.message.type,'P2W_EBAY_READ');
    handler(signal,{...redirect,tab:{id:retry.id},url:url('404870222699')},()=>{});
    const staleStatus=pending.at(-1);
    assert.equal(staleStatus.message.type,'P2W_EBAY_ITEM_STATUS');
    handler(signal,{...redirect,tab:{id:retry.id},url:url('404870222610')},()=>{});
    staleStatus.resolve({serviceError:true});await flush();
    retry.resolve(result(retry));
    assert.equal((await recovered).state,'sold','Do not let a late error replace a matching original');
  }
  {
    const race=check('404870222611');await flush();
    const initial=pending.at(-1);
    handler(signal,{frameId:0,tab:{id:initial.id},url:'https://www.ebay.com/itm/'},()=>{});
    const probe=pending.at(-1);
    initial.resolve({state:'unknown'});await flush();
    probe.resolve({serviceError:true});await flush();
    assert.equal((await race).reason,'ebay-service-error','Redirect outage survives stale item unknown');
    assert.equal(watchdogs.size,0);
  }
  const disposed=check('404870222609'); await flush();
  const abandonedSend=pending.at(-1), countAtClose=pending.length;
  handler(signal,{...fromItem,tab:{id:abandonedSend.id},url:created.at(-1).url},()=>{});
  removedHandler(abandonedSend.id); abandonedSend.reject(Error('Tab closed')); await flush();
  assert.equal((await disposed).state,'unknown');
  assert.equal(pending.length,countAtClose,'Late readiness cannot revive a closed job');
  const listeners = new Set();
  const pageWindow = { addEventListener: (_, fn) => listeners.add(fn), removeEventListener: (_, fn) => listeners.delete(fn),
    postMessage: data => queueMicrotask(() => { for (const fn of [...listeners]) fn({ source: pageWindow, origin: 'https://play2wingames.com', data }); }) };
  const bridge = vm.createContext({ window: pageWindow, location: { origin: 'https://play2wingames.com' }, crypto: require('node:crypto').webcrypto,
    setTimeout, clearTimeout, chrome: { runtime: { sendMessage: message => send(message) } } });
  vm.runInContext(fs.readFileSync(root + 'bridge.js', 'utf8'), bridge);
  vm.runInContext(fs.readFileSync('trade-in/stock-helper-client.js', 'utf8'), bridge);
  const bridgeOutage = pageWindow.P2WEbayHelper.checkTargeted(url('404870222607'));
  await flush();
  pending.at(-1).resolve({id:'404870222607',state:'unknown',reason:'ebay-service-error'});
  assert.equal((await bridgeOutage).reason,'ebay-service-error','Item worker errors must reach the app without being reclassified as a disconnected helper');
  await flush();
  // Deadline/replacement withdraws the scan only. Another caller for
  // the same item keeps its tab and a cancelled result cannot poison cache.
  const buyer = pageWindow.P2WEbayHelper;
  const early = new AbortController();
  early.abort();
  const beforeAbort=created.length;
  assert.equal((await buyer.checkTargeted(url('404870222710'),early.signal)).reason,'cancelled');
  assert.equal(created.length,beforeAbort);
  const cancelOne = new AbortController();
  const gone = buyer.checkTargeted(url('404870222711'),cancelOne.signal);
  const kept = buyer.checkTargeted(url('404870222711'));
  await flush();
  assert.equal(created.length,beforeAbort+1);
  const sharedRead = pending.at(-1);
  cancelOne.abort(); await flush();
  assert.equal((await gone).reason,'cancelled');
  assert.ok(!removed.includes(sharedRead.id));
  sharedRead.resolve(result(sharedRead));
  assert.equal((await kept).state,'sold');
  const cancelLast = new AbortController();
  const stale = buyer.checkTargeted(url('404870222712'),cancelLast.signal);
  await flush(); const staleRead=pending.at(-1);
  const nonce=vm.runInContext('ebayJobs.get("404870222712").waiters[0].nonce',background);
  await send({type:'P2W_EBAY_CANCEL',nonce,protocol:2},{...sender,tab:{id:222}});
  assert.ok(!removed.includes(staleRead.id),'Another pricing tab cannot cancel the owner');
  cancelLast.abort(); await flush();
  assert.equal((await stale).reason,'cancelled');
  assert.ok(removed.includes(staleRead.id));
  staleRead.resolve(result(staleRead)); await flush();
  const again=buyer.checkTargeted(url('404870222712'));
  await flush();
  assert.notEqual(pending.at(-1).id,staleRead.id);
  pending.at(-1).resolve(result(pending.at(-1)));
  assert.equal((await again).state,'sold');
  await flush();
  const wave = [721,722,723].map(i=>check('404870222'+i));
  await flush();
  const beforeQueueTimeout=created.length;
  vm.runInContext('ebayJobs.get("404870222723").queueTimer()',background);
  assert.equal((await wave[2]).state,'unknown');
  for (const read of pending.slice(-2)) read.resolve(result(read));
  await Promise.all(wave); await flush();
  assert.equal(created.length,beforeQueueTimeout,'Expired waiting listing never opens');
  assert.equal(watchdogs.size,0);
  const tabsBeforeStatus = created.length;
  assert.equal((await pageWindow.P2WEbayHelper.status()).version, manifest.version);
  assert.equal(created.length, tabsBeforeStatus, 'Version status ping never opens listing tabs');
  assert.equal(await pageWindow.P2WEbayHelper.available(), true);
  assert.equal(await pageWindow.P2WEbayHelper.targetedAvailable(), true);
  assert.equal((await pageWindow.P2WEbayHelper.checkTargeted(url('404870222598'))).state, 'offer');
  assert.equal((await pageWindow.P2WEbayHelper.check(url('404870222598'))).state, 'offer');
  assert.equal(listeners.size, 2, 'Request listeners cleaned up');
  let pingCount = 0;
  bridge.chrome.runtime.sendMessage = async message => {
    if (message.type === 'P2W_EBAY_CAPABILITY' && ++pingCount === 1) return { state:'unknown' };
    return send(message);
  };
  assert.equal((await pageWindow.P2WEbayHelper.checkTargeted(url('404870222598'))).state, 'offer');
  assert.equal(pingCount, 2, 'A missed capability check gets one retry');
  bridge.chrome.runtime.sendMessage = async () => ({state:'unknown'});
  assert.equal((await pageWindow.P2WEbayHelper.checkTargeted(url('404870222598'))).reason, 'helper-disconnected');
  let oldRequests = 0;
  bridge.chrome.runtime.sendMessage = async message => {
    if (message.type === 'P2W_EBAY_CAPABILITY') return { available: true, version: '1.1.0' };
    oldRequests++; return { state: 'unknown' };
  };
  assert.equal(await pageWindow.P2WEbayHelper.available(), false, 'Old helpers fail the capability handshake');
  assert.equal((await pageWindow.P2WEbayHelper.status()).version, '1.1.0', 'Older helper versions remain visible for update guidance');
  assert.equal((await pageWindow.P2WEbayHelper.check(url('334736933439'))).reason, 'helper-update-required');
  assert.equal((await pageWindow.P2WEbayHelper.checkTargeted(url('334736933439'))).reason, 'helper-update-required');
  assert.equal(oldRequests, 0, 'No tab-creating request is sent to an old helper, even through direct check()');
  assert.equal(listeners.size, 2);
  listeners.clear(); assert.equal(await pageWindow.P2WEbayHelper.available(), false); assert.equal(listeners.size, 0);
  console.log('eBay original-listing parsing, expansion, timeout, URL/sender validation, two-tab queue, cache, cleanup and bridge checks passed.');
})().catch(e => { console.error(e); process.exitCode = 1; });

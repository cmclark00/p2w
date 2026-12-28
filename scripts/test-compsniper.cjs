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
  ctx.cur = game('Kingdom Hearts');
  const kh = sale('206687976733','Kingdom Hearts PS2 Black Label SquareSoft CIB','60.00');
  const wrong = sale('117502830866','Kingdom Hearts II PS2 CIB','98.00');
  const grouped = {...kh,itemId:'206687976734',soldUnits:4,recordType:'listing_aggregate',totalSales:money('240.00'),soldPrice:null};
  const gallery = Array.from({length:10},(_,n)=>'https://i.ebayimg.com/images/g/img'+n+'/s-l1600.webp');
  const calls = [];
  ctx.request = async (route,{body})=>{
    assert.equal(route,'floor/compsniper');
    calls.push(body);
    if (!body.itemId) return {data:{source:'ebay_sold_history',displayCurrency:'USD',results:[kh,wrong,grouped]}};
    assert.equal(body.itemId,kh.itemId);
    return {data:{itemId:kh.itemId,title:kh.title,status:'sold',condition:'Used',price:'69.99',
      seller:'A',images:['https://bad.example.com/evil',...gallery]}};
  };
  run('compEnabled=true;api=request');
  await run('runFloorEbaySearch(cur)');
  await run('runFloorEbaySearch(cur)');
  assert.equal(calls.length,2);
  assert.equal(run('cur.directEbay.result.sales.length'),1);
  assert.equal(run('floorSales(cur)[0].price'),6685);
  assert.equal(run('compOriginal(floorSales(cur)[0]).photos.length'),10);
  await run('runFloorTargetedEbay(cur)');
  assert.equal(run('floorSales(cur)[0].verification.state'),'sold');
  assert.equal(run('floorSales(cur)[0].verification.price'),6000);
  ctx.tek=game('Tekken 4');
  const tek=sale('377599142843','Tekken 4 Sony PlayStation 2 CIB Complete Refurbished & Tested Free Shipping','47.22');
  tek.averageShipping=null;
  ctx.page={source:'ebay_sold_history',displayCurrency:'USD',results:[tek]};
  ctx.detail={itemId:tek.itemId,title:tek.title,status:'ended',quantitySold:0,price:'52.47',condition:'Excellent - Refurbished',seller:'B',images:gallery};
  assert.equal(run('compCard(compRows(page)[0],detail,"cib").price'),4722);
  assert.equal(run('compCard(compRows(page)[0],{...detail,title:"Tekken 3"},"cib")'),null);
  assert.equal(run('compCard(compRows(page)[0],detail,"new")'),null);
  assert.ok(run('floorGameMediaMismatch("Tekken 3 PS1 Video Game Box Cover Fuzzy Sweatshirt",tek.product)'));
  assert.ok(run('floorGameMediaMismatch("Kingdom Hearts PS2 Hoodie",cur.product)'));
  assert.equal(run('floorGameMediaMismatch("Kingdom Hearts PS2 CIB",cur.product)'),null);
  await run('api=async()=>{throw Error("unavailable")};runFloorEbaySearch(tek)');
  assert.equal(ctx.tek.compFallback,true);
  assert.equal(ctx.tek.directEbay.result.state,'unavailable');
  console.log('PASS CompSniper primary, deduplication, verification, editions, prices, photos and fallback');
})().catch(e=>{console.error(e);process.exitCode=1;});

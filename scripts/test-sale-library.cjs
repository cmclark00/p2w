'use strict';
// Two registers with an offline API. Optional recorded data via stdin.
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const today=new Date().toISOString().slice(0,10);
const title='Tekken 4 PS2 Black Label Complete CIB';
const original={itemId:'128058739352',title,status:'sold',soldDate:today,condition:'Like New',price:'54.99',
  seller:'abc',quantitySold:1,currency:'USD',description:'Original <script>bad()</script> case',images:['https://i.ebayimg.com/images/g/abc~a/s-l1600.jpg']};
const fixture={d:original,item:{itemId:original.itemId,title,soldPrice:'54.99',shippingType:'free',shippingPrice:'0',endedAt:today,
  condition:'New (Other)',sellerUsername:'abc',itemLocation:'United States'},price:5499,date:today};
const data=process.argv.includes('--recorded')?JSON.parse(fs.readFileSync(0,'utf8')):[fixture];
const save=[];
const code=fs.readFileSync('trade-in/app.js','utf8').replace(/\binit\(\);\s*$/,'');
const register=()=>{
  const ctx=vm.createContext({console,Date,URL,URLSearchParams,setTimeout,clearTimeout,AbortController,AbortSignal,
    document:{querySelector:()=>null,addEventListener(){}},localStorage:{getItem:()=>null}});
  const run=s=>vm.runInContext(s,ctx);
  run(code);
  ctx.cur={product:{id:'5878','product-name':'Tekken 4','console-name':'Playstation 2','cib-price':3000},
    condition:'cib',sales:{cib:[]},amazon:{found:false},quickPricingEnabled:true};
  run("auth.enabled=true; auth.role='staff'; compEnabled=true");
  return {ctx,run};
};
(async()=>{
  const a=register(),b=register();
  const routes=[];
  a.ctx.stub=async(path,{body})=>{routes.push(path);if(body)save.push(body);return {rows:[]}};
  a.run("api=stub");
  await new Promise(done=>{a.ctx.done=done;a.run("loadSaleBook(cur,done)")});
  for (const {item,d,price,date} of data) {
    Object.assign(a.ctx,{item,d,price,date});
    a.run("var card=compSearchCard({id:item.itemId,title:item.title,isoDate:date,price},item,'cib'); var sale={...card,directEbay:true,itemPrice:price,price:price+(card.shipping||0),searchVerification:{state:'search'}}");
    const match=a.run("compDetailProof(sale,d)");
    if (!match) {assert.notEqual(d.status,'sold');continue;}
    a.ctx.match=match;
    a.run("recordSaleEvidence(cur,sale,match,floorEbayResult(sale,cur.product,match,'cib'))");
  }
  assert.ok(save.length);
  const stored=JSON.parse(execFileSync('php',['scripts/test-sale-library.php','--replay'],{input:JSON.stringify(save),encoding:'utf8'}));
  assert.ok(stored[0].verified);
  b.ctx.stub=async path=>{routes.push(path);return {rows:stored}};
  b.run('api=stub');
  await new Promise(done=>{b.ctx.done=done;b.run('loadSaleBook(cur,done)')});
  // With AI checks enabled, price-only evidence cannot bypass photo review.
  b.run('floorAiSet=true');
  assert.equal(b.run('floorSales(cur).length'),0);
  b.run('cur.saleBook.rows[0].photoMatched=true');
  const rows=b.run('floorSales(cur)');
  assert.equal(rows.length,1);
  assert.equal(rows[0].verification.state,'sold');
  assert.ok(rows[0].verification.savedAt);
  assert.equal(rows[0].price,5499);
  assert.equal(b.run('floorBasis(cur).sale?.price'),5499);
  assert.equal(b.run('floorEbayCandidates(cur,1).length'),0);
  // A second register must still recognize repeat sellers above the market guard.
  b.run(`var repeats={...cur,product:{...cur.product,'cib-price':1700},saleBook:{...cur.saleBook,
    rows:['Clean','Excellent','NM'].map((label,j)=>({...cur.saleBook.rows[0],
      id:String(128058739352+j),seller:'abc',title:cur.saleBook.rows[0].title+' '+label,price:5499-100*j}))}}`);
  assert.equal(b.run('floorBasis(repeats).sale?.price'),5299);
  assert.equal(b.run('floorSales(repeats).filter(x=>x.outlier).length'),2);
  b.run("repeats.saleBook.rows[1].seller='another'");
  assert.equal(b.run('floorBasis(repeats).sale?.price'),5499);
  assert.equal(b.run('floorSales(repeats)[0].pcSupport'),2);
  b.run("var quick={...cur,product:{...cur.product,'cib-price':899},quickSales:{error:'HTTP 403'}}");
  assert.ok(b.run("floorQuickPricing(quick)"));
  assert.equal(b.run("floorQuickSales(quick)[0]?.savedProof?.state"),'sold');
  assert.equal(b.run("floorQuickSales({...quick,condition:'loose'}).length"),0);
  assert.equal(b.run("floorQuickSales({...quick,quickSales:{sales:{cib:[]}}}).length"),0);
  assert.match(b.run("floorQuickSalesHtml(quick,floorQuickBasis(quick))"),/retry-pc/);
  assert.ok(b.run("floorQuickBasis(quick).quickFallback")); // high outlier
  assert.equal(b.run("floorQuickBasis({...quick,saleBook:{...quick.saleBook,rows:[{...quick.saleBook.rows[0],price:1499}]}}).basis"),1499);
  b.ctx.s=rows[0];
  const html=b.run('saleViewerHtml(cur.saleBook.rows[0])');
  assert.match(html,/54\.99/);
  assert.match(html,/i\.ebayimg\.com/);
  assert.match(html,/Verified item price<\/dt><dd>\$54\.99/);
  assert.match(html,/Delivered<\/dt><dd>\$54\.99/);
  for (const flag of [{inferred:true},{inferredStatus:true},{textSupport:'seller'},{originalPrice:5400}]) {
    b.ctx.flag=flag;
    const view=b.run("saleViewerHtml({title:'Game',state:'sold',price:5499,shipping:0,...flag})");
    assert.doesNotMatch(view,/Verified item price|Sold price verified/);
    assert.match(view,/Delivered<\/dt><dd>Unconfirmed/);
  }
  b.ctx.indirect={...rows[0],verification:{state:'sold',price:5499,inferredStatus:true}};
  assert.match(b.run('floorHistorySale(indirect).why'),/Indirect evidence/);
  assert.match(b.run('floorSaleTable([indirect],{})'),/Indirect evidence/);
  assert.match(b.run('saleLink(indirect)'),/inferredStatus/);
  const offer=b.run("saleViewerHtml({title:'Demon Slayer',state:'offer',price:1100,advertised:1250,shipping:786})");
  assert.match(offer,/Reported item price<\/dt><dd>\$11\.00/);
  assert.match(offer,/Ranked listing price<\/dt><dd>\$12\.50/);
  assert.match(offer,/Delivered<\/dt><dd>Unconfirmed/);
  assert.doesNotMatch(offer,/Verified item price|\$18\.86|Displayed price only/);
  const search=b.run("saleViewerHtml({title:'Crysis 3',state:'search',price:540,advertised:600,shipping:565})");
  assert.match(search,/Reported total<\/dt><dd>\$11\.05/);
  assert.match(search,/Ranked listing price<\/dt><dd>\$6\.00/);
  for(const state of ['ended','unknown','price','changed','mismatch']){
    b.ctx.issue=state;
    const view=b.run("saleViewerHtml({state:issue,price:540,advertised:600,originalPrice:590,shipping:565})");
    assert.match(view,/Original page price<\/dt><dd>\$5\.90/);
    assert.match(view,/Delivered<\/dt><dd>Unconfirmed/);
    assert.doesNotMatch(view,/Verified item price|\$11\.05/);
  }
  assert.doesNotMatch(html,/<script>/);
  assert.match(b.run('saleLink(s)'),/Saved verification/);
  const modal={showModal(){this.open=true}}, body={innerHTML:'',insertAdjacentHTML(_,val){this.innerHTML=val+this.innerHTML}};
  b.ctx.document.querySelector=q=>q==='#saleViewer'?modal:q==='#saleViewerBody'?body:null;
  b.run('openSaleLibrary(cur)');
  assert.ok(modal.open);
  assert.match(body.innerHTML,/data-entry="0"/);
  body.onclick({target:{closest:()=>({dataset:{entry:'0'},hasAttribute:()=>false})}});
  assert.match(body.innerHTML,/54\.99/);
  assert.match(body.innerHTML,/Seller description/);
  modal.onclose();
  assert.equal(body.innerHTML,'');
  b.run("openSaleLibrary(cur,{id:s.id,title:s.title,date:s.date,price:s.itemPrice,state:'sold'})");
  assert.match(body.innerHTML,/Listing photo/);
  modal.onclose();
  b.run("openSaleLibrary(cur,{id:s.id,title:s.title,date:s.date,price:s.itemPrice,state:'sold',shipping:599})");
  assert.match(body.innerHTML,/Conflicting evidence/);
  assert.match(body.innerHTML,/Delivered<\/dt><dd>Unconfirmed/);
  assert.doesNotMatch(body.innerHTML,/Verified item price|\$60\.98/);
  modal.onclose();
  b.run("cur.saleBook.live.set(s.id,{...cur.saleBook.rows[0],state:'offer',status:'offer',verified:false});openSaleLibrary(cur,{id:s.id,title:s.title,date:s.date,price:s.itemPrice,state:'search',shipping:0})");
  assert.match(body.innerHTML,/Accepted offer/);
  assert.match(body.innerHTML,/Delivered<\/dt><dd>Unconfirmed/);
  modal.onclose();
  b.run("cur.saleBook.live.clear()");
  b.run("cur.saleBook.live.set(s.id,{...cur.saleBook.rows[0],state:'sold',note:'Sold price verified',photoMatched:true})");
  for (const state of ['search','offer','mismatch','unknown','sold']) {
    b.ctx.statusCase=state;
    b.run("openSaleLibrary(cur,{id:s.id,title:s.title,date:s.date,price:s.itemPrice,state:statusCase,shipping:0})");
    assert.match(body.innerHTML,/Listing photo/);
    if (state==='sold') assert.match(body.innerHTML,/Photos matched/);
    else assert.doesNotMatch(body.innerHTML,/Sold price verified|Photos matched|Verified item price/);
    modal.onclose();
  }
  b.run("cur.saleBook.live.clear()");
  assert.doesNotMatch(b.run("saleViewerHtml({state:'offer',photos:['javascript:evil'],description:'<b>Reader</b>'})"),/<b>|javascript:evil/);
  assert.equal(b.run("saleBookMerge({...cur,condition:'loose'},[]).length"),0);
  assert.equal(b.run("saleBookMerge({...cur,compUsage:{fresh:true}},[]).length"),0);
  assert.equal(b.run("saleBookMerge({...cur,product:{...cur.product,id:'999'}},[]).length"),0);
  b.ctx.plainCard={...rows[0],savedProof:null};
  assert.equal(rows[0].compSeller,stored[0].seller);
  assert.equal(b.run("saleBookMerge(cur,[{...plainCard,compSeller:'other'}])[0].savedConflict"),true);
  b.run("var imported={...cur,saleBook:{...cur.saleBook,rows:[{...cur.saleBook.rows[0],seller:' ABC '}]}}");
  assert.ok(b.run("saleBookMerge(imported,[plainCard])[0].savedProof"));
  assert.equal(b.run("saleBookMerge(imported,[])[0].compSeller"),'abc');
  b.run("imported.compEvidence=new Map([[plainCard.id,[{date:plainCard.date,title:plainCard.title,seller:'abc'}]]])");
  assert.ok(b.run("saleBookMerge(imported,[])[0].savedProof"));
  b.run("imported.compEvidence.get(plainCard.id)[0].seller='another'");
  assert.equal(b.run("saleBookMerge(imported,[]).length"),0);
  assert.equal(b.run("saleBookMerge({...cur,saleBook:{...cur.saleBook,rows:[{...cur.saleBook.rows[0],seller:''}]}},[plainCard])[0].compSeller"),stored[0].seller);
  assert.equal(b.run("floorSaleKey(plainCard)"),stored[0].id);
  for(const change of ["price:6000,itemPrice:6000","shipping:799","state:'offer'","date:'2023-01-01'","title:'Tekken 5'"]) {
    const result=b.run("saleBookMerge(cur,[{...plainCard,"+change+"}])");
    assert.equal(result.length,1);
    assert.ok(!result[0].savedProof && result[0].savedConflict);
  }
  assert.equal(b.run('saleBookMerge(cur,[plainCard]).length'),1);
  // The old receipt must not restore a struck asking price, even when the
  // hidden offer is the only ranked hit and the search falls back.
  const searchOffer=async (changes={},history=[])=>{
    b.ctx.offered={...fixture.item,itemId:stored[0].id,title:stored[0].title,endedAt:stored[0].date,bestOfferAccepted:true,...changes};
    b.ctx.query=async(route,{body})=>{
      assert.equal(route,'floor/compsniper');
      return {cached:true,data:body.sort==='ranked'?{items:[b.ctx.offered]}:
        {source:'ebay_sold_history',displayCurrency:'USD',results:history}};
    };
    b.run("var probe={...cur,researchRequested:true,directEbay:null}");
    await b.run('compPrimary(probe,()=>{},()=>false,query)');
    return b.run('floorSales(probe)');
  };
  assert.equal((await searchOffer()).length,0);
  assert.ok(b.run("floorSales({...probe,directEbay:{result:{state:'ready',sales:[{...plainCard,price:5499}]}}})[0].odd"));
  assert.equal((await searchOffer({soldPrice:'69.99'}))[0].savedProof.state,'sold');
  assert.equal((await searchOffer({endedAt:'2024-01-01'}))[0].savedProof.state,'sold');
  const resolved={soldPrice:'69.99',acceptedOfferPriceStatus:'found',acceptedOfferPriceCurrency:'USD',acceptedOfferPrice:'44.00'};
  await searchOffer(resolved);
  assert.equal(b.run('saleBookMerge({...probe,directEbay:null},[]).length'),0,'resolved offer contradicts a saved price even off shortlist');
  for(const changes of [{acceptedOfferPrice:'54.99'},{acceptedOfferPriceCurrency:'CAD'},{acceptedOfferPrice:'69.99'},
      {acceptedOfferPriceStatus:'unknown'},{endedAt:'2024-01-01'}]){
    await searchOffer({...resolved,...changes});
    assert.ok(b.run('saleBookMerge({...probe,directEbay:null},[])[0].savedProof'));
  }
  // A filtered row can still contradict the original even when the entire
  // provider search falls back. Never resurrect it from the saved library.
  for(const change of [{condition:'Brand New'},{itemLocation:'Australia'},{title:'Tekken 5 PS2 CIB'}]){
    assert.equal((await searchOffer({bestOfferAccepted:false,...change})).length,0);
    assert.ok((await searchOffer({bestOfferAccepted:false,...change,endedAt:'2024-01-01'}))[0].savedProof);
  }
  assert.ok((await searchOffer({bestOfferAccepted:false}))[0].savedProof);
  const cash=amount=>({currency:'USD',amount});
  const history=price=>[{itemId:stored[0].id,title:stored[0].title,soldUnits:1,lastSoldDate:stored[0].date,recordType:'single_unit_listing',
    averageSoldPrice:cash(price),soldPrice:cash(price),totalSales:cash(price),averageShipping:cash('0.00')}];
  const offList=()=>b.run('saleBookMerge({...probe,directEbay:null},[])');
  const postage={bestOfferAccepted:false,shippingPrice:'8.00',shippingCurrency:'USD',shippingType:'paid'};
  await searchOffer(postage);
  assert.equal(offList().length,0,'ranked postage contradicts saved free delivery off shortlist');
  for(const change of [{shippingCurrency:'CAD'},{shippingPrice:null},{shippingPrice:'2.00'},{endedAt:'2024-01-01'}]){
    await searchOffer({...postage,...change});
    assert.ok(offList()[0].savedProof);
  }
  await searchOffer({endedAt:'2024-01-01'},[{...history('54.99')[0],averageShipping:cash('8.00')}]);
  assert.equal(offList().length,0,'single-unit history postage contradicts saved free delivery');
  await searchOffer({endedAt:'2024-01-01'},history('54.99'));
  assert.ok(offList()[0].savedProof);
  assert.equal((await searchOffer({},history('54.99'))).length,0);
  const aggregate={...history('41.00')[0],recordType:'listing_aggregate',soldUnits:2,soldPrice:null,totalSales:cash('82.00')};
  assert.equal((await searchOffer({endedAt:'2024-01-01'},[aggregate])).length,0);
  // A lower sale omitted by the shortlist must still invalidate an older
  // verification. Unrelated dates or an unresolved offer alone do not.
  const xbox={...stored[0],title:'Cobra Kai Xbox One',date:'2026-12-17',conditionText:'Pre-Owned',originalGrade:'Very Good'};
  b.ctx.xbox=xbox;
  const conflict=change=>{
    b.ctx.evidence=new Map([[xbox.id,[{title:xbox.title,date:xbox.date,grade:'Very Good',...change}]]]);
    return b.run('saleBookContradicted({compEvidence:evidence},xbox)');
  };
  assert.equal(conflict({price:null}),false);
  assert.equal(conflict({price:xbox.price-1}),true);
  assert.equal(conflict({date:'2026-12-16',grade:'Brand New'}),true);
  assert.equal(conflict({date:'2026-12-15',grade:'Brand New'}),false);
  assert.equal(conflict({history:true,date:'2026-12-18',grouped:true}),true);
  assert.equal(conflict({history:true,date:'2026-12-19',grouped:true}),false);
  const lower=await searchOffer({},history('41.00'));
  assert.equal(lower[0].itemPrice,4100);
  assert.ok(!lower[0].savedProof);
  const retry=units=>b.run(`recordSaleEvidence(cur,s,{id:s.id,state:'unknown',detailStatus:'sold',detailUnits:${units},detailPrice:s.itemPrice},{state:'unknown'})`);
  retry(1);
  assert.equal(b.run('saleBookMerge(cur,[]).length'),1);
  // Explicit contradictions must outlive the tab even when price, status
  // and quantity agree. Ordinary unreadable retries preserve the verdict.
  for (const reason of ['cache-conflict','detail-conflict','offer','cancelled','detail-unconfirmed']) {
    const writes=[];
    b.ctx.capture=async(path,{body})=>{assert.equal(path,'floor/sale-library');writes.push(body);return {}};
    b.ctx.reason=reason;
    b.run(`api=capture;recordSaleEvidence(cur,s,{id:s.id,reason,state:reason==='offer'?'offer':'unknown',
      detailStatus:reason==='offer'?'offer':'sold',detailUnits:1,detailPrice:s.itemPrice},
      {state:reason==='offer'?'offer':'unknown'})`);
    const keep=['cancelled','detail-unconfirmed'].includes(reason);
    assert.equal(b.run('saleBookMerge(cur,[]).length'),Number(keep),reason);
    if(reason==='cancelled')assert.equal(writes.length,0);
    const reloaded=JSON.parse(execFileSync('php',['scripts/test-sale-library.php','--replay'],
      {input:JSON.stringify([...save,...writes]),encoding:'utf8'}));
    assert.equal(reloaded[0].verified,keep,reason);
    b.run('delete cur.saleBook.invalidated;api=stub');
  }
  retry(4);
  retry(1);
  assert.equal(b.run('saleBookMerge(cur,[]).length'),0);
  b.run('delete cur.saleBook.invalidated');
  b.run("cur.saleBook.rows[0].date='2020-01-01'");
  assert.equal(b.run('floorSales(cur).length'),0);
  assert.ok(routes.every(x=>x==='floor/sale-library'));
  console.log('PASS two-register replay, price, reuse, condition, conflict, gallery, age, no marketplace calls.',data.length,'records,',stored[0].photos.length,'photos');
})().catch(e=>{console.error(e);process.exitCode=1});

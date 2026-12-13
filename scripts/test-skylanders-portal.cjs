'use strict';
const fs = require('node:fs'), vm = require('node:vm'), assert = require('node:assert/strict');
const code = fs.readFileSync('trade-in/skylanders.js','utf8');
const names = JSON.parse(fs.readFileSync('trade-in/skylander-ids.json','utf8'));
const nodes = new Map(), timers = new Map(), reports = [], searches = [];
let next = 0, listener, choice;
function element() {
  return {children:[], dataset:{}, addEventListener(k, f) {this[k]=f;},
    append(...children) {this.children.push(...children);}, replaceChildren() {this.children=[];}};
}
const get = id => {
  if (!nodes.has(id)) nodes.set(id, element());
  return nodes.get(id);
};
const device = {
  vendorId:0x1430, productId:0x0150, opened:false,
  async open() {this.opened=true;}, async close() {this.opened=false;},
  async sendReport(id,data) {assert.equal(id,0); assert.equal(data.length,32); reports.push([...data]);},
  addEventListener(k,f) {listener=f;}, removeEventListener() {listener=null;}
};
const hid = {async requestDevice({filters}) {
  assert.equal(filters.length,1); assert.equal(filters[0].vendorId,device.vendorId);
  assert.equal(filters[0].productId,device.productId);
  return choice;
}, addEventListener(k,f) {this[k]=f;}};
let receive, picked, rejectClaim = false;
const frames = [];
const xbox = {
  vendorId:0x1430, productId:0x1f17, opened:false,
  async open(){this.opened=true;}, async close(){this.opened=false;},
  async selectConfiguration(value){assert.equal(value,1);this.configuration={};},
  async claimInterface(value){assert.equal(value,0);if(rejectClaim)throw Error('busy');},
  transferIn(ep,size){assert.equal(ep,1);assert.equal(size,32);return new Promise(resolve=>{receive=resolve;});},
  async transferOut(ep,data){frames.push([ep,...data]);return {status:'ok',bytesWritten:data.length};}
};
let usbChoice = xbox;
const one = {
  ...xbox, productId:0x09aa,
  configuration:{interfaces:[{interfaceNumber:3,alternate:{
    interfaceClass:255,interfaceSubclass:0x47,interfaceProtocol:0xd0,
    endpoints:['in','out'].map((direction,i)=>({endpointNumber:4+i,direction,type:'interrupt',packetSize:64}))
  }}]},
  async claimInterface(id){assert.equal(id,3);},
  transferIn(ep,size){assert.equal(ep,4);assert.equal(size,64);return new Promise(resolve=>{receive=resolve;});}
};
async function gip(data,flags=0,op=0x21,length=data.length) {
  const msg = new Uint8Array(68);
  msg.set([op,flags,7,length,...data],4);
  receive({status:'ok',data:new DataView(msg.buffer,4,4+data.length)});
  await nextTurn();
}
const usb = {async requestDevice({filters}) {picked=filters;return usbChoice;},addEventListener(k,f){this[k]=f;}};
const nextTurn=()=>new Promise(resolve=>setImmediate(resolve));
async function packet(data) {
  const msg=new Uint8Array(36);
  msg.set([11,20,...data],4);
  receive({status:'ok',data:new DataView(msg.buffer,4,32)});
  await nextTurn();
}
const window = element();
vm.runInNewContext(code, {window,document:{getElementById:get,createElement:element},navigator:{hid,usb},
  AbortSignal, setInterval, clearInterval, setTimeout(fn,ms) {timers.set(++next,{fn,ms});return next;},clearTimeout(id) {timers.delete(id);},
  fetch:async url=>{assert.match(url,/^skylander-ids\.json/);return {ok:true,json:async()=>names};}});
get('toySeries').value='skylanders';
get('skyOne').textContent='Connect Xbox One (beta)';
const tester = window.P2WSkylanders.mount((...a)=>searches.push(a));
const tick = time=>{for(const [id,t] of [...timers]) if(t.ms===time){timers.delete(id);t.fn();}};
const send = data=>{const buf=new Uint8Array(36); buf.set(data,4); listener({data:new DataView(buf.buffer,4,32)});};
const status = n=>{send([0x53,n]);tick(100);};
function respond(slot,id,variant,flags=0x10) {
  const b=new Uint8Array(19);
  b.set([0x51,flags+slot,1,id&255,id>>8]); b[15]=variant&255; b[16]=variant>>8; b[18]=17;
  send(b);
}
const result=()=>get('skyResults').children;
const title=()=>get('skyTitle').textContent;
(async()=>{
  choice=[]; await get('skyConnect').click(); assert.equal(device.opened,false);
  choice=[device];await get('skyConnect').click();
  assert.equal(device.opened,true);
  for(const [id,model] of [[[1,52],/Nintendo 3DS.*Giants/],[[2,2],/Nintendo 3DS.*SWAP Force/],
    [[1,72],/Wii U.*Giants/],[[2,3],/SWAP Force/],[[2,10,3,2],/SuperChargers/],
    [[2,10,5,8],/Imaginators/],[[2,24],/Traptanium/],[[2,255],/unconfirmed/]]) {
    send([82,...id]);assert.match(get('skyModelName').textContent,model);
  }
  tick(3500);assert.match(title(),/No status/);
  status(0);assert.match(title(),/Place a figure/);
  status(3);status(1);
  assert.equal(reports.filter(row=>row[0]===0x51).length,1);
  respond(0,16,0,0);assert.equal(result().length,0);
  respond(0,16,0,0x20);assert.equal(result().length,0);
  respond(0,16,0,0x20);assert.equal(result()[0].children[0].children[0].textContent,'Spyro');
  for(const b of result()[0].children[1].children)b.click();
  assert.deepEqual(searches,[['trade','Skylanders Spyro'],['floor','Skylanders Spyro']]);
  status(0);respond(0,16,0);assert.equal(result().length,0);
  status(1);respond(0,112,5634);respond(0,112,4614);assert.match(title(),/Could not confirm/);
  status(0);status(1);respond(0,112,6321);respond(0,112,6321);
  assert.match(title(),/not in the catalog/);assert.equal(result()[0].children.length,1);
  status(0);status(5);
  for(let i=0;i<2;i++) {respond(1,1004,8192);respond(0,2004,8192);}
  assert.equal(result()[0].children[0].children[0].textContent,'Blast Zone');
  status(1);assert.match(title(),/both halves/);
  status(5);respond(1,1015,8192);respond(1,1015,8192);
  assert.match(title(),/Different SWAP/);assert.equal(result().length,2);
  status(0);status(1);tick(1500);tick(1500);assert.equal(get('skyState').textContent,'Detected only');
  status(0);status(1);send(Array.from([0x51,0x10,1]));assert.equal(result().length,0);
  hid.disconnect({device});assert.equal(device.opened,false);assert.equal(timers.size,0);
  assert.equal(listener,null);
  await get('skyConnect').click();tester.disconnect();assert.equal(timers.size,0);
  assert.ok(reports.every(([op,,block])=>op===0x52 || op===0x41 || (op===0x51 && block===1)));
  await get('skyXbox').click();await nextTurn();
  assert.equal(picked.length,1);assert.equal(picked[0].productId,xbox.productId);
  assert.equal(picked[0].vendorId,xbox.vendorId);assert.equal(get('skyConnect').disabled,true);
  await packet([83,1,0,0,0]);tick(100);
  assert.deepEqual(frames.map(f=>f[3]),[82],'Wait for model before activating');
  await packet([82,2,26]);tick(650);
  assert.match(get('skyModelName').textContent,/Xbox 360.*Traptanium.*021A/);
  assert.match(get('skyCompatibility').textContent,/traps/);
  await packet([83,1,0,0,0]);tick(100);
  await packet([81,16,1,19]);assert.equal(result().length,0);
  await packet([81,16,1,19]);assert.equal(result()[0].children[0].children[0].textContent,'Trigger Happy');
  assert.deepEqual(frames.map(f=>f[3]),[82,65,81,81]);
  assert.ok(frames.every(f=>f.length===21 && f[0]===2 && f[1]===11 && f[2]===20 && (f[3]!==81 || f[5]===1)));
  usb.disconnect({device:xbox});
  assert.equal(xbox.opened,false);assert.equal(result().length,0);assert.equal(get('skyModel').hidden,true);
  await packet([83,1,0,0,0]);assert.equal(timers.size,0);
  await get('skyXbox').click();await nextTurn();tick(650);
  assert.deepEqual(frames.slice(-2).map(f=>f[3]),[82,65],'Readers without model replies still activate');
  tester.disconnect();
  rejectClaim=true;await get('skyXbox').click();assert.match(title(),/Could not open Xbox/);
  assert.equal(xbox.opened,false);assert.equal(get('skyConnect').disabled,false);
  usbChoice=one; frames.length=0;
  await get('skyOne').click();await nextTurn();
  assert.deepEqual(Array.from(picked,f=>[f.vendorId,f.productId]),[[0x1430,0x09aa],[0x1430,0x09ab]]);
  assert.equal(get('skyXbox').disabled,true);
  assert.deepEqual(frames[0],[5,5,32,1,1,0]);
  assert.deepEqual(frames[1].slice(0,6),[5,33,0,2,30,82]);
  await gip([82,2,39],0,33,30); // truncated
  await gip([82,2,39],32);await gip([82,2,39],1);await gip([82,2,39],0,32);
  assert.equal(frames.length,2);
  await gip([82,2,39],16);
  assert.deepEqual(frames[2],[5,1,32,7,9,0,33,0,3,0,0,0,0,0]);
  assert.match(get('skyModelName').textContent,/Xbox One.*Traptanium.*0227/);
  await gip([83,1,0,0,0]);tick(100);
  const reply=[81,16,1,19,...Array(15).fill(0)];
  await gip(reply);assert.equal(result().length,0);
  await gip(reply);assert.equal(result()[0].children[0].children[0].textContent,'Trigger Happy');
  const reads=frames.filter(f=>f[1]===33);
  assert.deepEqual(reads.map(f=>f[5]),[82,65,81,81]);
  assert.ok(reads.every(f=>f.length===35 && f[0]===5 && (f[5]!==81 || f[7]===1)));
  get('toySeries').value='infinity';get('toySeries').change();
  assert.equal(one.opened,false);assert.equal(result().length,0);assert.equal(timers.size,0);
  assert.equal(get('skyOne').textContent,'Connect Xbox One (beta)');
  await gip([83,1,0,0,0]);assert.equal(timers.size,0);
  for (const [line,name,query] of [['infinity',' Jack   Sparrow ','Disney Infinity Jack Sparrow'],
    ['amiibo','amiibo Link','amiibo Link'],['dimensions','Gandalf','LEGO Dimensions Gandalf']]) {
    get('toySeries').value=line;get('toySeries').change();
    assert.equal(get('skyPanel').hidden,true);assert.equal(get('toyName').value,'');
    for(const value of ['trade','floor']){
      get('toyName').value=name;get('toyForm').submit({preventDefault(){},submitter:{value}});
      assert.deepEqual(searches.pop(),[value,query]);
    }
  }
  get('toySeries').value='skylanders';get('toySeries').change();
  assert.equal(get('skyPanel').hidden,false);
  one.productId=0x09ab; await get('skyOne').click();await nextTurn();
  await gip([82,2,20,3,2]);assert.match(get('skyModelName').textContent,/Xbox One.*SuperChargers/);
  usb.disconnect({device:one});assert.equal(one.opened,false);
  const count=frames.length;
  one.configuration.interfaces=[];await get('skyOne').click();
  assert.equal(one.opened,false);assert.match(title(),/interface unavailable/);
  usbChoice=xbox;await get('skyOne').click();
  assert.equal(xbox.opened,false);assert.equal(frames.length,count);
  console.log('PASS simulated Xbox One frames, USB and 3DS models, series switching and four catalog handoffs');
  console.log('PASS Xbox 360 framing, portal models, ID confirmation, detach and busy device');
  console.log('PASS read-only portal, missing/unstable reads, ID confirmation, variant and SWAP safety, handoffs, unplug and cleanup');
})().catch(e=>{tester.disconnect();console.error(e);process.exitCode=1;});

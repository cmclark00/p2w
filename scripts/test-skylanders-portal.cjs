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
const window = element();
vm.runInNewContext(code, {window,document:{getElementById:get,createElement:element},navigator:{hid},
  AbortSignal, setInterval, clearInterval, setTimeout(fn,ms) {timers.set(++next,{fn,ms});return next;},clearTimeout(id) {timers.delete(id);},
  fetch:async url=>{assert.match(url,/^skylander-ids\.json/);return {ok:true,json:async()=>names};}});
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
  tick(3500);assert.match(title(),/No status/);
  status(0);assert.match(title(),/Place a figure/);
  status(3);status(1);
  assert.equal(reports.filter(row=>row[0]===0x51).length,1);
  respond(0,16,0,0);assert.equal(result().length,0);
  respond(0,16,0,0x20);assert.equal(result().length,0);
  respond(0,16,0,0x20);assert.equal(result()[0].children[0].children[0].textContent,'Spyro');
  for(const b of result()[0].children[1].children)b.click();
  assert.deepEqual(searches,[['trade','Spyro'],['floor','Spyro']]);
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
  console.log('PASS read-only portal, missing/unstable reads, ID confirmation, variant and SWAP safety, handoffs, unplug and cleanup');
})().catch(e=>{tester.disconnect();console.error(e);process.exitCode=1;});

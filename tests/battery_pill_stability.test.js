const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
const source = html.match(/  async function initBatteryPill\(\)\{[\s\S]*?(?=  function initNetworkPill\(\)\{)/)[0];
async function setup(overrides = {}, supported = true) {
  let now = 0, writes = 0, classWrites = 0, label = '', tick;
  const listeners = new Map(), classes = new Set();
  const batt = { level: .85, charging: true, chargingTime: 1500, dischargingTime: Infinity, ...overrides,
    addEventListener(name, fn) { listeners.set(name, fn); } };
  const pill = { style: {}, get textContent() { return label; }, set textContent(v) { label = v; writes++; },
    classList: { contains: x => classes.has(x), toggle(x, force) { classWrites++; if(force) classes.add(x); else classes.delete(x); } } };
  const ctx = { document: { getElementById: () => pill }, navigator: supported ? { getBattery: async () => batt } : {},
    performance: { now: () => now }, setInterval(fn, ms) { assert.equal(ms, 60000); tick = fn; } };
  await vm.runInNewContext(source + '\ninitBatteryPill()', ctx);
  return { batt, pill, classes, get writes(){return writes;}, get classWrites(){return classWrites;},
    event(name, delta = 0) { now += delta; listeners.get(name)(); }, tick(delta=60000) { now += delta; tick(); } };
}
test('full charge ignores changing estimates, including infinity and zero', async () => {
  const x = await setup({level:1});
  for (const n of [0, 10, Infinity, 10000, NaN]) {x.batt.chargingTime=n; x.event('chargingtimechange',60000);}
  assert.match(x.pill.textContent,/100% • Fully charged/); assert.equal(x.writes,1); assert.equal(x.classWrites,0);
});
test('full latch holds 99/98%, clears below 98% and on unplug', async () => {
  const x=await setup({level:1});
  for(const level of [.99,.98]) {x.batt.level=level; x.event('levelchange'); assert.match(x.pill.textContent,/Fully charged/);}
  x.batt.level=.97; x.event('levelchange'); assert.match(x.pill.textContent,/to full/);
  x.batt.level=1; x.event('levelchange'); x.batt.charging=false; x.event('chargingchange'); assert.match(x.pill.textContent,/Unplugged/);
  x.batt.level=.99; x.batt.charging=true; x.event('chargingchange'); assert.doesNotMatch(x.pill.textContent,/Fully charged/);
});
test('five-minute rounding and minute throttling, latest value picked up by timer',async()=>{
  const x=await setup(); assert.match(x.pill.textContent,/~25m to full/);
  x.batt.chargingTime=1201; x.event('chargingtimechange',1000); assert.equal(x.writes,1);
  x.batt.level=.86; x.event('levelchange',1000); assert.match(x.pill.textContent,/86% • ~25m/);
  x.tick(58000); assert.match(x.pill.textContent,/~20m to full/);
  x.batt.chargingTime=1202; x.tick(); assert.equal(x.writes,3);
});
test('invalid estimates fall back, long estimates stay bounded',async()=>{
  const x=await setup({chargingTime:Infinity}); assert.match(x.pill.textContent,/Charging$/);
  for(const n of [NaN,0,-10]) {x.batt.chargingTime=n; x.tick(); assert.match(x.pill.textContent,/Charging$/);}
  assert.equal(x.writes,1); x.batt.chargingTime=100000000; x.tick(); assert.match(x.pill.textContent,/24h\+ to full/);
});
test('unplugging updates immediately, low battery warnings keep existing thresholds',async()=>{
  const x=await setup(); x.batt.charging=false; x.batt.dischargingTime=3600; x.event('chargingchange'); assert.match(x.pill.textContent,/~1h left/);
  x.batt.level=.25; x.event('levelchange'); assert.match(x.pill.textContent,/Low battery/); assert.ok(x.classes.has('pill--warn'));
  x.batt.level=.10; x.event('levelchange'); assert.ok(x.classes.has('pill--bad')); assert.ok(!x.classes.has('pill--warn'));
  x.batt.charging=true; x.event('chargingchange'); assert.ok(!x.classes.has('pill--bad'));
});
test('unsupported battery API hides pill; unknown level is not zero',async()=>{
  const x=await setup({},false); assert.equal(x.pill.style.display,'none');
  const y=await setup({level:NaN,charging:false}); assert.match(y.pill.textContent,/--%/); assert.equal(y.classes.size,0);
});
test('stable width, no wrap, tabular digits, and version marker',()=>{
  const css=html.match(/#batteryPill\s*\{[^}]+\}/)[0];
  for(const re of [/width:\s*196px/,/box-sizing:\s*border-box/,/white-space:\s*nowrap/,/font-variant-numeric:\s*tabular-nums/,/flex-shrink:\s*0/]) assert.match(css,re);
  assert.match(sw,/const VERSION = 'v\d+\.\d+\.\d+-\d{4}-\d{2}-\d{2}';[^\n]*EAGLENEST_BATTERY_PILL_STABILITY_V1/);
});

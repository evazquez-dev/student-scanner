const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const src=fs.readFileSync(path.join(__dirname,'../admin/office_arrival_popups.js'),'utf8');
const start=src.indexOf('  function locker(e){');
const end=src.indexOf('  function link(e,arrived)',start);
assert.ok(start>=0&&end>start,'locker formatter must exist');
const locker=vm.runInNewContext(src.slice(start,end)+'\nlocker');
test('Regents Prep popup shows Purple and original locker',()=>{
 assert.equal(locker({regents_prep:true,locker_known:true,locker_color:'Purple',locker_number:'',locker_color_original:'Blue',locker_number_original:'24'}),'Purple · Regents Prep\nOriginal locker: Blue #24');
 assert.equal(locker({regents_prep:true,locker_color_effective:'Purple',locker_number_effective:'',locker_color_original:'Purple',locker_number_original:'17'}),'Purple · Regents Prep\nOriginal locker: Purple #17');
 assert.equal(locker({regents_prep:true,locker_color:'Purple',locker_number:'',locker_color_original:'',locker_number_original:''}),'Purple · Regents Prep\nOriginal locker: Unassigned');
});
test('legacy and normal popup formatting remains safe',()=>{
 assert.equal(locker({locker_color:'Blue',locker_number:'24',locker_color_effective:'Purple',locker_number_effective:''}),'Purple · Regents Prep\nOriginal locker: Blue #24');
 assert.equal(locker({regents_prep:false,locker_color:'Purple',locker_number:'17'}),'Purple #17');
 assert.equal(locker({locker_color:'Blue',locker_number:'24'}),'Blue #24');
 assert.equal(locker({locker_known:false,locker_color:'Blue'}),'Locker information unavailable');
 assert.equal(locker({}),'Locker unassigned');
 assert.match(src,/\.enOfficeAlert \.enLocker\{white-space:pre-line/);
});

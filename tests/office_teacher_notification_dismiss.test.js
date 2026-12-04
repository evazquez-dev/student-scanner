const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const src=fs.readFileSync(path.join(__dirname,'../admin/office_arrival_popups.js'),'utf8');
const start=src.indexOf('  const isTask='),end=src.indexOf('  const clock=',start);
assert.ok(start>=0&&end>start);
const renderFilter=src.match(/const legacy=events\.filter\(e=>isLegacy\(e\)&&!dismissed\.has\(legacyKey\(e\)\)\);/)[0];
function fixture(account='office@example.org',db=new Map(),time=Date.parse('2026-12-04T15:00:00Z'),blocked=false){
 let renders=0,now=time;const storage={getItem:k=>{if(blocked)throw Error('blocked');return db.get(k)},setItem:(k,v)=>{if(blocked)throw Error('blocked');db.set(k,v)}};
 const ctx=vm.createContext({document:{currentScript:{dataset:{popupAccount:account}}},localStorage:storage,Date:{now:()=>now},window:{addEventListener:()=>{}},render:()=>renders++});
 const api=vm.runInContext(`(()=>{let stopped=false;${src.slice(start,end)}\nreturn {dismiss:dismissTeacherNotification,visible:events=>{readDismissed();${renderFilter}return [...events.filter(isTask),...events.filter(isGeneral),...legacy];}}})()`,ctx);
 return {...api,db,setTime:v=>now=v,renders:()=>renders};
}
const pickup={kind:'pickup',osis:'123456789',requested_at:'2026-12-04T14:55:00Z'},ret={...pickup,kind:'return'},arrival={...pickup,source:'office_arrival'},general={...pickup,source:'office_general',kind:'general'},newer={...pickup,requested_at:'2026-12-04T15:01:00Z'};
test('dismiss hides only exact teacher request, not new arrival, general, return or newer teacher request',()=>{const f=fixture();f.dismiss(pickup);assert.deepEqual(Array.from(f.visible([pickup,arrival,general,ret,newer])),[arrival,general,ret,newer]);assert.equal(f.renders(),1);});
test('dismiss survives reload for same account, but does not affect another staff account',()=>{const f=fixture();f.dismiss(pickup);assert.equal(fixture('office@example.org',f.db).visible([pickup]).length,0);assert.equal(fixture('other@example.org',f.db).visible([pickup]).length,1);});
test('arrival tasks cannot be dismissed through teacher-request helper',()=>{const f=fixture();f.dismiss(arrival);f.dismiss(general);assert.equal(f.db.size,0);assert.deepEqual(Array.from(f.visible([arrival,general,pickup])),[arrival,general,pickup]);});
test('dismiss still works in memory when browser storage is unavailable, and expires',()=>{const f=fixture('office@example.org',new Map(),Date.parse('2026-12-04T15:00:00Z'),true);f.dismiss(pickup);assert.equal(f.visible([pickup]).length,0);f.setTime(Date.parse('2026-12-06T15:00:01Z'));assert.equal(f.visible([pickup]).length,1);});
test('dismiss action is bound only to informational teacher branch and makes no server mutation',()=>{assert.match(src,/card\.append\(link\(e,false\)\);const dismiss=el\('button','Dismiss notification'\)/);assert.match(src,/dismiss\.onclick=\(\)=>dismissTeacherNotification\(e\)/);const fn=src.slice(src.indexOf('  function dismissTeacherNotification'),src.indexOf("  window.addEventListener('storage'"));assert.doesNotMatch(fn,/fetch\(|act\(|office_popup_action/);assert.match(src,/events\.filter\(isTask\)/);});

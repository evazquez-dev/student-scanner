const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const html = fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');
function section(a,b){const i=html.indexOf(a),j=html.indexOf(b,i);assert.ok(i>=0&&j>i,`Missing ${a}`);return html.slice(i,j);}
const debug=section('  function isScannerEnter_(e)', '  // Class-mode state');
const handler=section('  function keepFocus(){','  keepFocus(); setInterval(keepFocus, 1000);');
function fixture(){
  let keydown,submit,loc='Main Office',modal=false,scans=[],samples=[],logs=[],fidelity=[];
  const input={value:'',selectionStart:0,selectionEnd:0,focus(){document.activeElement=this},setSelectionRange(a,b){this.selectionStart=a;this.selectionEnd=b},dispatchEvent(){}};
  const form={addEventListener(type,fn){assert.equal(type,'submit');submit=fn}};
  const document={activeElement:input,getElementById:id=>id==='manualForm'?form:null};
  const c={document,manualInput:input,window:{addEventListener(type,fn,capture){assert.equal(type,'keydown');assert.equal(capture,true);keydown=fn}},IS_MODAL_OPEN:false,getComputedStyle:()=>({display:'none'}),INPUT_SESSION:{},PENDING_INPUT_METHOD:'unknown',DEBUG_LAST_TS:0,DEBUG_BUFFER:'',DEBUG_EVENTS:[],performance:{now:()=>1000},Date,Event:class{},InputEvent:class{},getLocation:()=>loc,isDebugLocation:l=>l==='debug',debugLogLine:v=>logs.push(v),apiDebugLog:v=>samples.push(v),classifyInputMethod_:()=> 'manual',clearManualInput:()=>{input.value=''},resetInputSession:()=>{c.INPUT_SESSION={}},emitKioskFidelityEvent:(...v)=>fidelity.push(v),onScan:v=>scans.push(v)};
  vm.createContext(c);vm.runInContext(debug+handler,c);
  function key(key,code,extra={}){let prevented=0;keydown({key,code,keyCode:0,preventDefault(){prevented++},...extra});return prevented;}
  return {c,input,scans,samples,logs,fidelity,key,setLoc:v=>{loc=v},setModal:v=>{modal=v;c.IS_MODAL_OPEN=modal},type:v=>{input.value=v;input.setSelectionRange(v.length,v.length)},submit:()=>submit({preventDefault(){}})};
}
test('NumpadEnter keyCode 0 explicitly submits once; native submit after clear cannot duplicate',()=>{const f=fixture();f.type('123456789');assert.equal(f.key('Enter','NumpadEnter'),1);assert.deepEqual(f.scans,['123456789']);assert.equal(f.input.value,'');f.submit();assert.equal(f.scans.length,1);assert.equal(f.fidelity.length,1);});
test('regular Enter, code-only NumpadEnter and legacy keyCode all route to the same handler',()=>{const f=fixture();for(const [key,code,extra] of [['Enter','Enter',{}],['Unidentified','NumpadEnter',{}],['Unidentified','',{keyCode:13}]]){f.type('12345');assert.equal(f.key(key,code,extra),1);}assert.equal(f.scans.length,3);});
test('on-screen form submit remains functional and repeated/blank Enter does not send',()=>{const f=fixture();f.type('12345');assert.equal(f.key('Enter','NumpadEnter',{repeat:true}),1);assert.equal(f.scans.length,0);f.submit();f.key('Enter','NumpadEnter');assert.deepEqual(f.scans,['12345']);});
test('Num Lock off digits are shimmed, ordinary digits remain native, debug captures normalized buffer without a live scan',()=>{const f=fixture();assert.equal(f.key('End','Numpad1'),1);assert.equal(f.input.value,'1');assert.equal(f.key('2','Numpad2'),0);f.setLoc('debug');f.key('End','Numpad1');f.key('ArrowDown','Numpad2');f.key('3','Numpad3');f.key('Enter','NumpadEnter');assert.equal(f.samples[0].buffer,'123');assert.equal(f.samples[0].events[0].key,'End');f.type('12345');f.submit();assert.equal(f.scans.length,0);});
test('modal, composition and modifier Enter remain untouched',()=>{const f=fixture();f.type('12345');f.setModal(true);assert.equal(f.key('Enter','NumpadEnter'),0);f.setModal(false);assert.equal(f.key('Enter','NumpadEnter',{isComposing:true}),0);assert.equal(f.key('Enter','NumpadEnter',{ctrlKey:true}),0);assert.equal(f.scans.length,0);assert.equal(f.input.value,'12345');});

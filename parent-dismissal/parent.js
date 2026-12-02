/* EAGLENEST_PARENT_DISMISSAL_V23 — no staff login or roster access. */
(()=>{'use strict';const $=id=>document.getElementById(id),key='eaglenest.parentDismissal.v23',base=document.querySelector('meta[name=api-base]').content;
const words={en:{title:'Early Dismissal',intro:'Select your student and complete the sign-out form. Submitting records their departure from school.',student:'Student name',grade:'Grade',guardian:'Parent / guardian first and last name',reason:'Reason for dismissal',submit:'Submit and sign out',clear:'Clear form',help:'If your student is not listed, please see Main Office staff.',choose:'Select your student…',thanks:'Thank you!',done:'Your student’s dismissal has been recorded.',restart:'Return to home',error:'Dismissal not confirmed. Please see Main Office staff before leaving.',loading:'Loading…',empty:'No students are waiting for dismissal. Tap again to refresh.',listError:'Could not refresh student names. Tap again or see Main Office staff.'},es:{title:'Salida anticipada',intro:'Seleccione a su estudiante y complete el formulario. Al enviarlo se registra su salida de la escuela.',student:'Nombre del estudiante',grade:'Grado',guardian:'Nombre y apellido del padre, madre o tutor',reason:'Motivo de la salida anticipada',submit:'Enviar y registrar salida',clear:'Borrar formulario',help:'Si su estudiante no aparece, consulte al personal de la oficina.',choose:'Seleccione a su estudiante…',thanks:'¡Gracias!',done:'La salida de su estudiante ha sido registrada.',restart:'Volver al inicio',error:'No se confirmó la salida. Consulte al personal de la oficina antes de salir.',loading:'Cargando…',empty:'No hay estudiantes esperando la salida. Toque de nuevo para actualizar.',listError:'No se pudieron actualizar los nombres. Toque de nuevo o consulte al personal de la oficina.'}};
let lang='en',config=null,rows=[],busy=false,seq=0,resetTimer=null,lastInteraction=Date.now(),listValid=false,loading=false,pickerOpen=false,pickerWaiting=false;try{config=JSON.parse(localStorage.getItem(key)||'null')}catch{}
const t=()=>words[lang];function localize(){for(const [id,k] of Object.entries({title:'title',intro:'intro',studentLabel:'student',gradeLabel:'grade',guardianLabel:'guardian',reasonLabel:'reason',submit:'submit',clear:'clear',help:'help',thanks:'thanks',doneMessage:'done',restart:'restart'}))$(id).textContent=t()[k];document.documentElement.lang=lang;$('en').setAttribute('aria-pressed',String(lang==='en'));$('es').setAttribute('aria-pressed',String(lang==='es'));if($('student').options[0])$('student').options[0].textContent=t().choose;renderPicker();}
async function api(action,extra={},cfg=config){const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),25000);try{const r=await fetch(new URL('/parent-dismissal/action',base),{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({action,...cfg,...extra}),cache:'no-store',credentials:'omit',signal:controller.signal});const j=await r.json();if(!r.ok||!j.ok){const e=Error(j.error||'unavailable');e.status=r.status;throw e;}return j;}finally{clearTimeout(timer);}}
function screen(id){for(const x of ['setup','formScreen','done'])$(x).hidden=x!==id;}
function clear(keepPicker=false){if(!keepPicker)closePicker();$('signout').reset();$('student').value='';$('grade').textContent='—';$('status').textContent='';lastInteraction=Date.now();grade();}
function grade(){const r=rows.find(x=>x.id===$('student').value);$('grade').textContent=r?.grade||'—';$('submit').disabled=busy||!listValid||!r;renderPicker();}
// EAGLENEST_PARENT_DISMISSAL_LIVE_DROPDOWN_V1: do not expose stale choices while a tap refreshes.
function closePicker(){pickerOpen=false;pickerWaiting=false;$('studentChoices').hidden=true;$('studentToggle').setAttribute('aria-expanded','false');$('studentChoices').replaceChildren();}
function renderPicker(){
  const selected=rows.find(r=>r.id===$('student').value);$('studentToggleText').textContent=selected?studentText(selected):t().choose;
  $('studentToggle').disabled=busy;$('studentToggle').setAttribute('aria-expanded',String(pickerOpen));
  const box=$('studentChoices');box.hidden=!pickerOpen;if(!pickerOpen)return;
  if(pickerWaiting||!listValid||!rows.length){const p=document.createElement('p');p.setAttribute('role','status');p.textContent=pickerWaiting?t().loading:!listValid?t().listError:t().empty;box.replaceChildren(p);return;}
  const signature=JSON.stringify([lang,$('student').value,rows.map(r=>[r.id,r.name,r.grade])]);if(box.dataset.signature===signature&&box.querySelector('button'))return;box.dataset.signature=signature;
  box.replaceChildren(...rows.map(r=>{const b=document.createElement('button');b.type='button';b.textContent=studentText(r);b.setAttribute('aria-pressed',String(r.id===$('student').value));b.onclick=()=>{if(busy||pickerWaiting||!listValid||!rows.some(x=>x.id===r.id))return;$('student').value=r.id;closePicker();grade();$('studentToggle').focus();};return b;}));
}
function studentText(r){return r.name+(r.grade?' · '+r.grade:'');}
async function load(force=false){
  if(!config||busy||!$('done').hidden||(!force&&loading))return;
  const n=++seq;loading=true;if(force){listValid=false;pickerWaiting=true;grade();}
  try{const j=await api('list');if(n!==seq||busy)return;
    const before=$('student').value;rows=Array.isArray(j.students)?j.students:[];listValid=true;pickerWaiting=false;
    $('student').replaceChildren(new Option(t().choose,''),...rows.map(r=>new Option(studentText(r),r.id)));
    if(rows.some(r=>r.id===before))$('student').value=before;else if(before)clear(true);
    grade();screen('formScreen');$('status').textContent='';
  }catch(e){if(n!==seq||busy)return;listValid=false;pickerWaiting=false;
    if(e.status===403){config=null;rows=[];localStorage.removeItem(key);$('student').replaceChildren(new Option(t().choose,''));clear();grade();screen('setup');}
    else{$('status').textContent=t().listError;grade();}
  }finally{if(n===seq)loading=false;}
}
$('studentToggle').onclick=()=>{if(busy||!config)return;if(pickerOpen){closePicker();return;}pickerOpen=true;pickerWaiting=true;listValid=false;grade();load(true);};
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&pickerOpen){closePicker();$('studentToggle').focus();}});
document.addEventListener('pointerdown',e=>{if(pickerOpen&&!$('studentPicker').contains(e.target))closePicker();});
document.addEventListener('visibilitychange',()=>{if(!document.hidden)load();});
$('pair').onclick=async()=>{const cfg={office_id:$('office').value.trim(),credential:$('credential').value.trim()};try{await api('list',{},cfg);localStorage.setItem(key,JSON.stringify(cfg));config=cfg;$('credential').value='';await load();}catch{$('status').textContent='Pairing failed. Ask Main Office staff.';}};
$('student').onchange=grade;$('clear').onclick=()=>{clear();grade();};$('en').onclick=()=>{lang='en';localize()};$('es').onclick=()=>{lang='es';localize()};
$('signout').onsubmit=async e=>{e.preventDefault();if(busy||!listValid||!$('signout').reportValidity())return;const id=$('student').value;if(!rows.some(r=>r.id===id))return;closePicker();busy=true;seq++;loading=false;listValid=false;grade();$('submit').disabled=true;$('clear').disabled=true;const submission_id=crypto.randomUUID(),guardian=$('guardian').value.trim(),reason=$('reason').value.trim();$('status').textContent=t().loading;let ok=false;try{const j=await api('submit',{id,submission_id,guardian,reason});ok=j.status==='dismissed';}catch{try{const r=await api('receipt',{id,submission_id});ok=r.status==='dismissed';}catch{}}busy=false;$('clear').disabled=false;clear();if(ok){screen('done');clearTimeout(resetTimer);resetTimer=setTimeout(restart,12000);}else{await load();$('status').textContent=t().error;}};
function restart(){clearTimeout(resetTimer);clear();screen('formScreen');load();}$('restart').onclick=restart;
for(const event of ['input','pointerdown','keydown'])document.addEventListener(event,()=>lastInteraction=Date.now());setInterval(()=>{if(!busy&&Date.now()-lastInteraction>90000){clear();grade();}load();},10000);
localize();if(config)load();else screen('setup');})();

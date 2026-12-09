/* EAGLENEST_FASC_LIVE_ROOMS_V1 */
(()=>{
 'use strict';
 const path='/admin/conferences/rooms', by=id=>document.getElementById(id);
 const el=(tag,text)=>{const x=document.createElement(tag);if(text!=null)x.textContent=text;return x;};
 const button=(label,fn)=>{const x=el('button',label);x.type='button';x.addEventListener('click',fn);return x;};
 const who=()=>String(access?.email||'').toLowerCase();
 const eventId=()=>{const id=String(bundle?.event?.event_id||'');return by('eventSelect')?.value===id?id:'';};
 const viewAs=()=>access?.view_as?.active===true||access?.view_as?.read_only===true;
 let root,heading,own,detail,search,rows,source,overwrite,reuse,feedback,state=null,key='',busy=false,seq=0,request=0,dirty=new Map(),lastSignature='';
 const status=t=>{feedback.textContent=t||'';};
 function mount(){
   root=el('section');root.id='fascRoomsPanel';root.className='card';root.hidden=true;root.style.cssText='padding:16px;margin:8px 0;border:1px solid var(--border,#778);border-radius:12px';
   heading=el('h2','Conference rooms');own=el('div');own.style.cssText='font-size:1.15rem;font-weight:600;margin:8px 0';
   feedback=el('p');feedback.setAttribute('role','status');
   detail=el('details');detail.append(el('summary','Manage all conference rooms'));const explain=el('p','Room-only changes are live and do not modify bookings or appointment slots.');explain.className='muted small';detail.append(explain);
   const reuseBox=el('div');reuseBox.style.cssText='display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:12px 0';source=el('select');source.setAttribute('aria-label','Previous conference');overwrite=el('input');overwrite.type='checkbox';const label=el('label');label.append(overwrite,document.createTextNode(' Replace existing rooms'));reuse=button('Reuse rooms',copy);reuseBox.append(source,label,reuse);detail.append(reuseBox);
   search=el('input');search.type='search';search.placeholder='Search staff / room';search.setAttribute('aria-label','Search conference staff');search.addEventListener('input',renderRows);rows=el('div');rows.style.cssText='max-height:420px;overflow:auto';detail.append(search,rows);root.append(heading,own,detail,feedback);
   by('fascManageRoomsBtn')?.addEventListener('click',()=>{detail.open=true;root.scrollIntoView({behavior:'smooth',block:'nearest'});void refresh();});
 }
 function place(){const mode=document.body.dataset.fascLiveMode;const host=mode==='live'?by('fascLiveRoot'):mode==='manage'?by('eventDetails'):null;if(!host){root.hidden=true;return false;}if(root.parentElement!==host){if(mode==='live'){const hero=host.querySelector('.fascLiveHero');if(hero)hero.after(root);else host.prepend(root);}else host.append(root);}return true;}
 function makeRow(r,personal=false){const wrap=el('div');wrap.style.cssText='display:flex;gap:8px;flex-wrap:wrap;align-items:center;padding:8px 0;border-bottom:1px solid var(--border,#778)';
   const name=el('strong',personal?'My conference room':r.staff_name||r.staff_email);name.style.minWidth='160px';const saved=el('span',r.location||'Room not set');saved.style.fontWeight='600';saved.dataset.roomEmail=r.staff_email;wrap.append(name,saved);
   if(!state.can_edit||viewAs())return wrap;
   const email=r.staff_email, input=el('input');input.type='text';input.maxLength=120;input.placeholder='Room number / location';input.setAttribute('aria-label',`Conference room for ${r.staff_name||email}`);input.value=dirty.get(email)?.value??r.location;const save=button('Save room',()=>setRoom(email,input.value));
   input.addEventListener('input',()=>{const prior=dirty.get(email);if(input.value===r.location&&(!prior||prior.expected===r.location)){dirty.delete(email);}else{dirty.set(email,{value:input.value,expected:prior?.expected??r.location});}save.disabled=busy||!dirty.has(email);});
   input.addEventListener('keydown',e=>{if(e.key==='Enter'&&!save.disabled){e.preventDefault();save.click();}});save.disabled=busy||!dirty.has(email);wrap.append(input,save,button('Reset',()=>{dirty.delete(email);render(true);}));
   if(dirty.has(email)&&dirty.get(email).expected!==r.location)wrap.append(el('span','Room changed elsewhere; reset before saving.'));
   return wrap;
 }
 function renderRows(){rows.replaceChildren();if(!state)return;const q=search.value.trim().toLowerCase();for(const r of state.rows||[]){if(r.staff_email===who())continue;if(`${r.staff_name} ${r.staff_email} ${r.location}`.toLowerCase().includes(q))rows.append(makeRow(r));}if(!rows.childElementCount)rows.append(el('p','No matching staff.'));}
 function render(force=false){if(!state)return;const signature=JSON.stringify([state.rows,state.sources,state.can_edit,state.can_manage,state.viewer_email]);if(!force&&signature===lastSignature)return;lastSignature=signature;
   const active=document.activeElement;if(!force&&root.contains(active)&&active.tagName==='INPUT'&&active.type==='text'){for(const node of root.querySelectorAll('[data-room-email]')){const row=state.rows.find(r=>r.staff_email===node.dataset.roomEmail);if(row)node.textContent=row.location||'Room not set';}lastSignature='';return;}
   const me=(state.rows||[]).find(r=>r.staff_email===who());own.replaceChildren();if(me)own.append(makeRow(me,true));else own.append(el('span','Assign rooms for participating staff.'));detail.hidden=!state.can_manage&&!access?.can?.conference_event_admin;if(!detail.hidden){const old=source.value;source.replaceChildren(new Option('Choose earlier conference',''));for(const s of state.sources||[])source.add(new Option(`${s.event_date} — ${s.title}`,s.event_id));if([...source.options].some(o=>o.value===old))source.value=old;source.disabled=!state.can_manage||busy;overwrite.disabled=!state.can_manage||busy;reuse.disabled=!state.can_manage||busy;renderRows();}
 }
 async function refresh(){if(!root||!place()||!who()||!eventId()){if(root)root.hidden=true;return;}const id=eventId(),k=`${who()}|${id}|${viewAs()}`;if(k!==key){key=k;seq++;request++;busy=false;state=null;dirty.clear();lastSignature='';root.hidden=true;detail.open=false;search.value='';overwrite.checked=false;status('');}if(busy)return;const token=seq,n=++request;try{const r=await api(`${path}?event_id=${encodeURIComponent(id)}`);if(token!==seq||n!==request||eventId()!==id)return;state=r;root.hidden=false;render();}catch(e){if(token!==seq||n!==request)return;if(e.status===403||e.status===404){root.hidden=true;state=null;}else if(state)status('Room refresh failed: '+e.message);}}
 async function write(payload,success){if(busy||!state||viewAs()||!state.can_edit||!eventId()||state.event.event_id!==eventId())return;const token=seq,id=eventId();busy=true;request++;status('Saving room changes…');render(true);try{const r=await api(path,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({event_id:id,...payload})});if(token!==seq||eventId()!==id)return;if(payload.action==='set')dirty.delete(payload.staff_email);else dirty.clear();status(success(r));}catch(e){if(token===seq)status('Could not save: '+(e.message==='conference_room_changed_refresh'?'Room changed elsewhere. Reset and try again.':e.message));}finally{if(token===seq){busy=false;lastSignature='';await refresh();render(true);}}}
 function setRoom(email,value){const d=dirty.get(email);if(!d)return;write({action:'set',staff_email:email,location:value,expected_location:d.expected},r=>`Room saved: ${r.location||'Room not set'}.`);}
 function copy(){if(!source.value||!state?.can_manage||viewAs())return;if(dirty.size){status('Save or reset your pending room edits first.');return;}if(!confirm(overwrite.checked?'Replace matching staff rooms with nonblank rooms from the selected conference?':'Fill only blank rooms using the selected conference?'))return;write({action:'reuse',source_event_id:source.value,overwrite:overwrite.checked},r=>`${r.updated} room assignment(s) copied. Bookings and slots unchanged.`);}
 function init(){mount();const prior=renderBundle;renderBundle=function(){prior();void refresh();};document.addEventListener('visibilitychange',()=>{if(!document.hidden)void refresh();});new MutationObserver(()=>{void refresh();}).observe(document.body,{attributes:true,attributeFilter:['data-fasc-live-mode']});setInterval(()=>{if(!document.hidden)void refresh();},10000);void refresh();}
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});else init();
})();

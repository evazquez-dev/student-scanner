/* EAGLENEST_STAFF_LAPTOPS_V1 — loaded only inside existing Device Management. */
(() => {
'use strict';
const base='/admin/device-management/';
const statuses=['available','in_use','needs_repair','under_repair','missing','retired'];
const conditions=['excellent','good','fair','damaged','unusable'];
let selected='',query='',status='',generation=0;
window.EAGLENEST_STAFF_LAPTOPS={async render(root,c){
 const {api,h,showDialog,field,selectField,optionList,textArea,row,statusBadge,nice,progressForm,showError}=c;
 const version=++generation;
 const valid=()=>root.isConnected&&generation===version&&document.querySelector('[data-tab="staff-laptops"]')?.classList.contains('active');
 const hidden=(name,value)=>`<input type="hidden" name="${h(name)}" value="${h(value)}">`;
 const btn=(action,label)=>`<button type="button" class="dmButton dmSmall" data-staff-action="${h(action)}">${h(label)}</button>`;
 const opts=(items,value)=>optionList(items,value);
 const no=(text)=>`<div class="dmEmpty">${h(text)}</div>`;
 const name=d=>d.asset_tag||d.serial_number||'Laptop';
 let devices=[],detail=null;
 function register(d){
  showDialog(d?'Edit staff laptop':'Register staff laptop',(d?hidden('device_id',d.id):'')+
   row(field('Asset tag','asset_tag',d?.asset_tag),field('Serial number','serial_number',d?.serial_number))+
   row(field('Manufacturer','manufacturer',d?.manufacturer||'Lenovo'),field('Model','model',d?.model))+
   row(field('Campus','campus',d?.campus),selectField('Condition','condition',opts(conditions,d?.condition||'good')))+
   (d?selectField('Operational status','operational_status',opts(statuses,d.operational_status)):'')+
   textArea('Notes','notes',d?.notes),d?'staff_device_update':'staff_device_create');
 }
 async function assign(d){
  const data=await api(base+'staff-roster');if(!valid())return;
  const people=data.staff||[];if(!people.length)throw new Error('No staff in the current EagleNEST academic roster. Update the staff upload first.');
  const repairing=['needs_repair','under_repair'].includes(d.operational_status)||d.open_ticket_id;
  const allOptions=people.map(p=>`<option value="${h(p.email)}">${h(p.name)} · ${h(p.email)}</option>`).join('');
  showDialog('Assign staff laptop',hidden('device_id',d.id)+`<p>${h(name(d))}</p><label>Find staff by name or email<input id="dmStaffFind" type="search" autocomplete="off"></label><label>Staff member<select name="staff_email" required><option value="">Select staff member…</option>${allOptions}</select></label>`+
   selectField('Assignment type', 'kind',opts(repairing?['primary']:['primary','loaner'],'primary'))+
   (repairing?'<p class="dmHint">Records the primary owner without closing the repair.</p>':'')+textArea('Notes','notes'),'staff_assignment_issue','Assign laptop');
  const form=document.getElementById('dmForm'),select=form.querySelector('[name="staff_email"]');
  form.querySelector('#dmStaffFind').oninput=e=>{const q=e.target.value.toLowerCase(),previous=select.value;select.innerHTML='<option value="">Select staff member…</option>'+people.filter(p=>(p.name+' '+p.email).toLowerCase().includes(q)).map(p=>`<option value="${h(p.email)}">${h(p.name)} · ${h(p.email)}</option>`).join('');if([...select.options].some(o=>o.value===previous))select.value=previous;};
 }
 function end(a){showDialog('Return staff laptop',hidden('assignment_id',a.id)+`<p>${h(a.staff_name)} · ${h(a.staff_email)}</p>`+
  selectField('Reason','reason',opts(['returned','replaced','departed','lost','other'],'returned'))+
  selectField('Condition on return','condition_in','<option value="">Not inspected</option>'+opts(conditions,''))+textArea('Notes','notes'),'staff_assignment_end','Record return');}
 function ticket(d){showDialog('Report staff laptop issue',hidden('device_id',d.id)+`<p>${h(name(d))}</p>`+
  row(selectField('Issue type','category',opts(['screen','keyboard','power','physical','software','missing','other'],'screen')),selectField('Priority','priority',opts(['low','normal','high'],'normal')))+
  selectField('Device physically with IT?','possession',opts(['yes','no','unknown'],'unknown'))+field('Issue title (optional)','title')+textArea('Reported problem','description'),'ticket_create','Create ticket');}
 async function close(t){const r=await api(base+'staff-devices');if(!valid())return;const ds=r.staff_devices||[];
  showDialog('Resolve '+t.ticket_number,hidden('ticket_id',t.id)+selectField('Outcome','outcome',opts(['repaired','found','replaced','retired','unrepairable','no_fault','other'],'repaired'))+textArea('Final resolution','resolution')+
  selectField('Replacement laptop (only for Replaced)','replacement_device_id','<option value="">No replacement</option>'+ds.filter(d=>d.id!==t.device_id).map(d=>`<option value="${h(d.id)}">${h(name(d))} · ${h(d.current_staff_name||d.operational_status)}</option>`).join(''))+
  '<p class="dmHint">End the original assignment before retirement. Replacement ticket links do not automatically transfer ownership; return the original and assign the new laptop separately.</p>','ticket_close','Close ticket');}
 root.innerHTML=`<section class="dmPanel"><div class="dmRowHeading"><div><h2 class="dmTitle">Staff Laptops</h2><p class="dmMuted dmSmall">Lenovo inventory, staff assignments and shared repair workflow.</p></div>${btn('new','+ Register laptop')}</div><div class="dmToolbar"><input id="dmStaffLaptopSearch" type="search" placeholder="Staff name, email, serial or asset tag" value="${h(query)}"><select id="dmStaffLaptopStatus"><option value="">All statuses</option>${opts(statuses,status)}</select>${btn('search','Search')}</div><div id="dmStaffLaptopRows">Loading…</div><div id="dmStaffLaptopDetail"></div></section>`;
 const list=root.querySelector('#dmStaffLaptopRows'),details=root.querySelector('#dmStaffLaptopDetail');
 async function draw(){
  const p=new URLSearchParams({q:query,status});const data=await api(base+'staff-devices?'+p);if(!valid())return;
  devices=data.staff_devices||[];
  list.innerHTML=(data.truncated?'<p class="dmHint">First 500 matches shown. Narrow your search.</p>':'')+(devices.length?`<div class="dmTableWrap"><table class="dmTable"><thead><tr><th>Asset / Serial</th><th>Model</th><th>Assigned staff</th><th>Condition</th><th>Status</th><th></th></tr></thead><tbody>${devices.map(d=>`<tr><td>${h(name(d))}<div class="dmSmall dmMuted">${h(d.serial_number)}</div></td><td>${h([d.manufacturer,d.model].filter(Boolean).join(' '))}</td><td>${h(d.current_staff_name||'Unassigned')}<div class="dmSmall dmMuted">${h(d.current_staff_email||'')} ${h(d.assignment_kind||'')}</div></td><td>${statusBadge(d.condition)}</td><td>${statusBadge(d.operational_status)}</td><td><button class="dmButton dmSmall" type="button" data-staff-action="details" data-staff-id="${h(d.id)}">Details</button></td></tr>`).join('')}</tbody></table></div>`:no('No staff laptops match.'));
  if(selected)await drawDetail(selected);
 }
 async function drawDetail(id){const data=await api(base+'staff-device?id='+encodeURIComponent(id));if(!valid()||selected!==id)return;detail=data;
  const d=data.device,a=(data.assignments||[]).find(a=>!a.returned_at),open=(data.tickets||[]).find(t=>t.status!=='closed');
  details.innerHTML=`<article class="dmMiniCard"><div class="dmRowHeading"><h3>${h(name(d))} · ${h(d.model||'Staff laptop')}</h3>${btn('dismiss','Close details')}</div><p>${h(d.serial_number)} · ${h(d.campus||'Campus unspecified')} · ${statusBadge(d.operational_status)}</p><p>${h(d.notes||'')}</p><p><b>${h(a?.staff_name||'Unassigned')}</b> ${h(a?.staff_email||'')} ${h(a?.kind||'')}</p><div class="dmDetailActions">${btn('edit','Edit laptop')}${a?btn('return','Return / end assignment'):['available','in_use','needs_repair','under_repair'].includes(d.operational_status)?btn('assign','Assign staff'):''}${!open&&d.operational_status!=='retired'?btn('ticket','Report issue'):''}</div><h3>Assignment history</h3>${(data.assignments||[]).map(x=>`<div class="dmEvent"><b>${h(x.staff_name)}</b> · ${h(x.staff_email)} · ${h(x.kind)}<div>${h(nice(x.assigned_at))} → ${x.returned_at?h(nice(x.returned_at)):'Current'} ${h(x.end_reason)}</div><div class="dmSmall dmMuted">${h(x.notes)}</div></div>`).join('')||no('No assignments yet.')}<h3>Repair history</h3>${(data.tickets||[]).map(t=>`<div class="dmEvent"><b>${h(t.ticket_number)} · ${h(t.title)}</b> ${statusBadge(t.status)}<p>${h(t.description)} · ${h(t.staff_name||'No staff linked at report')}</p><p>${h(t.diagnosis)} ${h(t.resolution)} ${h(t.outcome)}</p>${(data.updates||[]).filter(u=>u.ticket_id===t.id).map(u=>`<div class="dmSmall">${h(nice(u.at_iso))} · ${h(u.status_to)} · ${h(u.note)} ${h(u.parts)}</div>`).join('')}${t.status!=='closed'?btn('progress','Update repair')+btn('resolve','Resolve ticket'):''}</div>`).join('')||no('No repair tickets.')}</article>`;
 }
 async function search(){query=root.querySelector('#dmStaffLaptopSearch').value;status=root.querySelector('#dmStaffLaptopStatus').value;selected='';await window.EAGLENEST_STAFF_LAPTOPS.render(root,c);}
 root.querySelector('#dmStaffLaptopSearch').onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();search().catch(showError);}};
 root.querySelector('#dmStaffLaptopStatus').onchange=()=>search().catch(showError);
 root.querySelector('section').onclick=async e=>{const b=e.target.closest('[data-staff-action]');if(!b)return;try{
  const action=b.dataset.staffAction,d=detail?.device,a=detail?.assignments?.find(a=>!a.returned_at),t=detail?.tickets?.find(t=>t.status!=='closed');
  if(action==='search')await search();else if(action==='new')register();else if(action==='details'){selected=b.dataset.staffId;await drawDetail(selected);}else if(action==='dismiss'){selected='';detail=null;details.replaceChildren();}else if(action==='edit'&&d)register(d);else if(action==='assign'&&d)await assign({...d,open_ticket_id:t?.id});else if(action==='return'&&a)end(a);else if(action==='ticket'&&d)ticket(d);else if(action==='progress'&&t)progressForm(t);else if(action==='resolve'&&t)await close(t);
 }catch(err){showError(err);}};
 try{await draw();}catch(err){if(valid()){list.textContent='Unable to load staff laptops.';showError(err);}}
}};
})();

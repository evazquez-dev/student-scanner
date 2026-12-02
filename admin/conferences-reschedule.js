/* EAGLENEST_FASC_RESCHEDULE_V1 — shared dialog for conferences and Student Contacts */
(()=>{
 const path='/admin/conferences/booking/reschedule';
 const fmt=iso=>new Date(iso).toLocaleString('en-US',{timeZone:'America/New_York',weekday:'short',month:'short',day:'numeric',hour:'numeric',minute:'2-digit'});
 const local=iso=>{const parts=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date(iso)).map(p=>[p.type,p.value]));return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;};
 // Resolve a New York wall time explicitly; reject nonexistent/ambiguous DST times.
 function nyIso(value){const t=Date.parse(value+':00Z');if(!Number.isFinite(t))return '';const matches=[4,5].map(h=>new Date(t+h*3600000).toISOString()).filter(x=>local(x)===value);return matches.length===1?matches[0]:'';}
 function el(tag,txt){const node=document.createElement(tag);if(txt!=null)node.textContent=txt;return node;}
 async function post(fetcher,payload){return fetcher(path,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(payload)});}
 async function open({bookingId,api,onSaved}){
  const options=await post(api,{booking_id:bookingId,mode:'options'}), b=options.booking;
  const dlg=el('dialog');dlg.style.cssText='width:min(520px,92vw);max-height:85vh;overflow:auto;padding:22px;border:1px solid #94a3b8;border-radius:12px;background:var(--card,#fff);color:var(--text,#172033)';
  const form=el('form');form.style.cssText='display:grid;gap:12px';dlg.append(form);
  form.append(el('h2','Reschedule FaSC'),el('p',`${b.student_name||'Student'} — current appointment: ${fmt(b.start_iso)} – ${fmt(b.end_iso)} (ET)`));
  const field=(title,control)=>{const l=el('label');l.style.cssText='display:grid;gap:5px';l.append(el('span',title),control);form.append(l);return control;};
  let slot,start,end;
  if(b.kind==='conference_slot'){
   slot=el('select');slot.required=true;slot.append(new Option('Choose a new time',''));for(const s of options.slots||[])slot.append(new Option(`${fmt(s.start_iso)} – ${fmt(s.end_iso)}`,s.slot_id));field('New available time (ET)',slot);
   if(!options.slots?.length)form.append(el('p','No open slots in this teacher’s schedule. The existing appointment will remain booked.'));
  }else{start=el('input');start.type='datetime-local';start.required=true;start.value=local(b.start_iso);field('New start (New York time)',start);end=el('input');end.type='datetime-local';end.required=true;end.value=local(b.end_iso);field('New end (New York time)',end);start.addEventListener('change',()=>{const s=nyIso(start.value);if(s)end.value=local(new Date(Date.parse(s)+Date.parse(b.end_iso)-Date.parse(b.start_iso)).toISOString());});}
  const reason=el('select');reason.required=true;for(const [v,t] of [['','Select a reason'],['input_error','Incorrect time originally entered'],['family_request','Family requested another time'],['staff_conflict','Staff scheduling conflict'],['other','Other']])reason.append(new Option(t,v));field('Reason',reason);
  const detail=el('textarea');detail.maxLength=500;detail.rows=2;field('Additional details (required for Other)',detail);reason.addEventListener('change',()=>{detail.required=reason.value==='other';});
  form.append(el('p','The original communication and booking details will be preserved. No automatic family message or calendar update will be sent.'));
  const status=el('p');status.setAttribute('role','status');form.append(status);
  const actions=el('div');actions.style.cssText='display:flex;gap:8px;justify-content:flex-end';const cancel=el('button','Close');cancel.type='button';cancel.onclick=()=>dlg.close();const save=el('button','Save new time');save.type='submit';save.className='primary';if(slot&&!options.slots?.length)save.disabled=true;actions.append(cancel,save);form.append(actions);
  dlg.addEventListener('close',()=>dlg.remove());document.body.append(dlg);dlg.showModal();
  form.addEventListener('submit',async e=>{e.preventDefault();const data={booking_id:bookingId,expected_slot_id:b.slot_id,expected_start_iso:b.start_iso,expected_end_iso:b.end_iso,reason:reason.value,detail:detail.value.trim()};if(slot)data.slot_id=slot.value;else{data.start_iso=nyIso(start.value);data.end_iso=nyIso(end.value);if(!data.start_iso||!data.end_iso||data.end_iso<=data.start_iso){status.textContent='Choose valid, unambiguous New York start and end times.';return;}}
   save.disabled=true;cancel.disabled=true;status.textContent='Saving…';try{await post(api,data);}catch(err){status.textContent=`Could not reschedule: ${err.message||err}. Refresh the schedule if the result is uncertain; a rejected move does not release the original appointment.`;save.disabled=false;cancel.disabled=false;return;}
   status.textContent='Appointment updated.';try{await onSaved?.();}catch(err){alert('Appointment saved, but the display could not refresh. Reload the page.');}dlg.close();});
  dlg.addEventListener('cancel',e=>{if(cancel.disabled)e.preventDefault();});
 }
 window.EagleNESTFaSCReschedule={open,fmt};
})();

/* EAGLENEST_FASC_FAMILY_ARRIVALS_V2 — native Live View and Student Support Desk panels. */
/* EAGLENEST_FASC_ARRIVAL_PERMISSIONS_V3 — read-only admin arrival log. */
(()=>{
 'use strict';
 const endpoint='/admin/conferences/arrivals/';
 const byId=id=>document.getElementById(id);
 const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n;};
 const time=v=>v?new Date(v).toLocaleTimeString([],{hour:'numeric',minute:'2-digit',timeZone:'America/New_York'}):'—';
 const button=(label,fn)=>{const b=el('button',label);b.type='button';b.addEventListener('click',fn);return b;};
 const currentMode=()=>document.body.dataset.fascLiveMode;
 const viewer=()=>typeof access!=='undefined'?access:null;
 const viewAs=()=>viewer()?.view_as?.active===true||viewer()?.view_as?.read_only===true;
 const accountKey=()=>JSON.stringify([viewer()?.email||'',viewAs(),viewer()?.actor_email||'']);
 const actionButton=(label,fn)=>{const b=button(label,fn);b.disabled=viewAs();if(b.disabled)b.title='View As is read-only';return b;};
 const nativeId=()=>String(byId('eventSelect')?.value||'');
 const nativeEvents=()=>typeof events!=='undefined'&&Array.isArray(events)?events:[];
 const visitText=v=>v?.state==='present'?`In building · ${time(v.arrived_at_iso)}`:v?.state==='left'?`Arrived ${time(v.arrived_at_iso)} · Left ${time(v.ended_at_iso)}`:'Not checked in';
 const canMutateVisits=s=>s?.can_manage_arrivals===true&&s?.can_check_in===true;
 let panels={},available=[],desk=false,selected='',previousNative='',manualExtra=false,listing=false,lastList=0,account='',started=false,requestedMode='',generation=0;
 function section(parent,label){const s=el('section');s.style.cssText='padding:12px;border:1px solid var(--border,#778);border-radius:10px;margin-top:12px';s.append(el('h3',label));parent.append(s);return s;}
 function line(parent,title,detail){const row=el('div');row.style.cssText='padding:10px 0;border-bottom:1px solid var(--border,#778)';row.append(el('strong',title));if(detail)row.append(el('div',detail,'muted small'));parent.append(row);return row;}
 function activePanel(){return currentMode()==='live'?panels.live:currentMode()==='support'&&desk?panels.desk:null;}
 function current(p,id,token){return p===activePanel()&&selected===id&&generation===token&&accountKey()===account;}
 function message(p,text){p.feedback.textContent=text||'';}
 function clear(p){p.state=null;resetAttendanceReport(p);p.sequence++;p.searchSequence++;p.loading=false;p.results.replaceChildren();p.summary.replaceChildren();p.recent.replaceChildren();p.watches.replaceChildren();p.history.replaceChildren();p.search.value='';message(p,'');}
 function reset(){generation++;Object.values(panels).forEach(clear);}
 function choose(id,extra=false){if(id!==selected||extra!==manualExtra){selected=id;manualExtra=extra;reset();}syncPickers();}
 function syncPickers(){const natives=new Set(nativeEvents().map(e=>String(e.event_id)));for(const p of Object.values(panels)){const rows=available.map(e=>[String(e.event_id),`${e.event_date} — ${e.title} (${e.status})${natives.has(String(e.event_id))?'':' · arrivals only'}`]);const signature=JSON.stringify(rows);if(p.optionSignature!==signature){p.optionSignature=signature;p.picker.replaceChildren(new Option('Select FaSC event',''));for(const [id,label] of rows)p.picker.append(new Option(label,id));}p.picker.value=selected;p.context.textContent=manualExtra?'Arrival-only event: the scheduling and support-case workspace is not changed.':selected?'Uses the same event as the conference workspace.':'Select a conference event.';p.root.hidden=p.kind==='desk'&&!desk;}}
 function reconcile(){const n=nativeId();const changed=n!==previousNative;previousNative=n;const allowed=id=>available.some(e=>String(e.event_id)===id);if(changed&&allowed(n))choose(n,false);else if(!manualExtra&&allowed(n))choose(n,false);else if(!allowed(selected)||(!manualExtra&&changed)){const date=new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());const next=available.find(e=>e.status==='active'&&e.event_date===date)||available.find(e=>e.status==='active')||available[0];const id=String(next?.event_id||'');choose(id,!!id&&id!==n);}syncPickers();}
 async function pick(p){const id=p.picker.value;if(!id){choose('',true);return;}const native=nativeEvents().some(e=>String(e.event_id)===id);if(!native){choose(id,true);await refresh(p);return;}choose(id,false);const s=byId('eventSelect');if(s&&s.value!==id){s.value=id;previousNative=id;try{await loadBundle(id);}catch(e){message(p,'Conference could not be loaded: '+e.message);}}if(activePanel()===p)await refresh(p);}
 async function list(force=false){if(listing||!viewer()?.email||(!force&&Date.now()-lastList<60000))return;listing=true;const who=account;try{const data=await api(endpoint+'events');if(who!==account||accountKey()!==account)return;available=Array.isArray(data.events)?data.events:[];desk=data.desk===true;lastList=Date.now();reconcile();}catch(e){if(who===account){available=[];desk=false;choose('',false);const p=activePanel();if(p)message(p,'Arrival events unavailable: '+e.message);}}finally{listing=false;}}
 const get=(id,kind,extra={})=>api(endpoint+kind+'?'+new URLSearchParams({event_id:id,...extra}));
 async function write(p,action,fields={}){if(p.busy||!selected||p!==activePanel()||viewAs())return;if(['check_in','check_out','undo'].includes(action)&&(p.kind!=='desk'||!canMutateVisits(p.state)))return;const id=selected,token=generation;p.busy=true;message(p,'Saving…');try{const r=await api(endpoint+'save',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({event_id:id,action,...fields})});if(current(p,id,token)){message(p,r.already_present?'Already checked in — no duplicate created.':'Saved.');await refresh(p,true);await search(p);}}catch(e){if(current(p,id,token))message(p,'Could not save: '+e.message);}finally{p.busy=false;}}
 // EAGLENEST_FASC_COVERAGE_WATCHLIST_V1 — routing is separate from explicit watch requests.
 function renderCoverageDestinations(row,r){
  const destinations=Array.isArray(r.coverage_destinations)?r.coverage_destinations:[];
  for(const a of destinations){
   const box=el('div',null,'family-coverage-destination');box.style.cssText='margin:6px 0;padding:8px;border:1px solid var(--border,#778);border-radius:6px';
   box.append(el('strong',`Conference coverage: ${a.staff_name||'Staff'}`));
   box.append(el('div',`Covering ${a.advisor_name||'advisor'} · ${a.location||'Room not set'}`,'small'));
   box.append(el('div',a.appointment_start_iso?`Appointment: ${time(a.appointment_start_iso)}`:`Coverage window: ${a.start_time}–${a.end_time}`,'muted small'));
   row.append(box);
  }
 }
 // EAGLENEST_FASC_DIRECTION_REQUESTS_V1 — shared search/recent desk treatment.
 function renderDirectionRequests(row,r){
  const requests=Array.isArray(r.direct)?r.direct:[];
  if(!requests.length)return;
  const box=el('div',null,'family-direction-requests');
  box.style.cssText='margin:8px 0;padding:10px 12px;border:2px solid #b7791f;border-radius:8px;background:rgba(234,179,8,.13);overflow-wrap:anywhere';
  box.append(el('strong',`${requests.length} outstanding teacher request${requests.length===1?'':'s'}`));
  if(r.visit?.state==='left')box.append(el('div','Family has left — requests remain outstanding.','muted small'));
  for(const a of requests){
   const item=el('div',null);item.style.cssText='margin-top:6px';
   item.append(el('strong',`Please direct family to ${a.staff_name||'Staff'}`));
   const location=el('div',a.location?`Conference room: ${a.location}`:'Conference room: Room not set','small');
   item.append(location);box.append(item);
  }
  row.append(box);
 }
 function visitButtons(p,row,r){if(p.kind!=='desk'||!(canMutateVisits(p.state)||(viewAs()&&p.state?.would_check_in===true)))return;const v=r.visit;if(v?.state==='present'){row.append(actionButton('Check out',()=>write(p,'check_out',{visit_id:v.visit_id})),actionButton('Undo check-in',()=>{if(confirm('Undo this family arrival?'))write(p,'undo',{visit_id:v.visit_id});}));}else{row.append(actionButton(v?.state==='left'?'Check in again':'Check in family',()=>write(p,'check_in',{student_number:r.student_number})));if(v?.state==='left')row.append(actionButton('Undo previous arrival',()=>{if(confirm('Void the previous arrival?'))write(p,'undo',{visit_id:v.visit_id});}));}}
 function render(p){const s=p.state;if(!s)return;updateAttendanceReport(p);p.summary.replaceChildren();p.recent.replaceChildren();p.watches.replaceChildren();p.history.replaceChildren();if(p.kind==='desk'){
  if(!s.desk){p.root.hidden=true;return;}const manage=s.can_manage_arrivals===true||(viewAs()&&s.would_manage_arrivals===true);p.heading.textContent=manage?'Family arrivals — school entry':'Family arrivals — arrival log';p.description.textContent=manage?'Check families into the school. This does not create a support visit or complete a conference. Check siblings in separately.':'Read-only schoolwide family arrival log. You can view arrival history, counts, and student arrival status.';p.findHeading.textContent=manage?'Find a student to check in':'Find a student in the arrival log';p.search.setAttribute('aria-label',p.findHeading.textContent);if(s.summary){const x=s.summary;p.summary.append(el('p',`Booked students: ${x.booked} · Checked in: ${x.arrived} · In building: ${x.present} · Walk-ins: ${x.walk_ins} · Completed bookings: ${x.completed}`));for(const g of x.grades||[])p.summary.append(el('div',`Grade ${g.grade}: ${g.arrived}/${g.expected} required advisees arrived · ${g.completed} completed bookings`));}if(viewAs())p.summary.append(el('p','View As — read-only. No arrival or watchlist actions will be saved.','muted'));else if(!manage)p.summary.append(el('p','Read-only access — check-in, check-out, and undo are restricted to Super Admins and High School Office Staff.','muted'));else if(!s.can_check_in)p.summary.append(el('p','Check-in is available on the active event date (New York time).','muted'));for(const r of s.recent||[]){const row=line(p.recent,r.student_name,`${r.grade?'Grade '+r.grade+' · ':''}${visitText(r.visit)}${r.visit?.walk_in?' · Walk-in':''}`);renderCoverageDestinations(row,r);renderDirectionRequests(row,r);visitButtons(p,row,r);}if(!p.recent.childElementCount)p.recent.append(el('p','No family arrivals yet.','muted'));return;
 }
 for(const r of s.watches||[]){const row=line(p.watches,r.student_name,`${r.mode==='direct'?'Direct family to me':'Notify only'} · ${visitText(r.visit)}${r.met_at_iso?' · Spoke with family '+time(r.met_at_iso):''}`);if(s.event.status==='active'){if(!r.met_at_iso){row.append(actionButton('Start / resume walk-in',async()=>{if(viewAs()||p.busy)return;try{const hub=window.EagleNESTFaSCLiveHub;if(!hub?.startWatchWalkIn)throw Error('Refresh EagleNEST to load the walk-in workspace.');await hub.startWatchWalkIn({event_id:s.event.event_id,student_number:r.student_number,student_name:r.student_name});}catch(e){message(p,e.message);}}));}row.append(actionButton(r.mode==='direct'?'Change to notify only':'Request family be directed to me',()=>write(p,'watch',{student_number:r.student_number,mode:r.mode==='direct'?'notify':'direct'})));if(!r.met_at_iso&&r.visit)row.append(actionButton('Spoke with family',()=>write(p,'met',{student_number:r.student_number})));row.append(actionButton('Remove watch',()=>write(p,'remove_watch',{student_number:r.student_number})));}}
 if(!p.watches.childElementCount)p.watches.append(el('p','No manual watch entries. Your advisees, scheduled conferences and assigned conference coverage are still included automatically. Search above to add other students or request family direction.','muted'));
 for(const a of s.alerts||[]){const row=line(p.history,a.student_name,`${a.coverage?'Conference coverage · ':a.automatic?'Conference/advisory · ':''}${a.watched?'Watchlist · ':''}${time(a.arrived_at_iso)} · ${a.state==='present'?'In building':'Left'}${a.acknowledged_at_iso?' · Acknowledged':''}`);if(!a.acknowledged_at_iso)row.append(actionButton('Acknowledge',()=>write(p,'ack',{visit_id:a.visit_id})));}if(!p.history.childElementCount)p.history.append(el('p','No family arrival alerts yet.','muted'));
 }
 async function refresh(p,force=false){if(!p||p!==activePanel()||!selected||(p.loading&&!force))return;const id=selected,token=generation,n=++p.sequence;p.loading=true;try{const s=await get(id,'state');if(!current(p,id,token)||n!==p.sequence)return;p.state=s;render(p);}catch(e){if(current(p,id,token)&&n===p.sequence){clear(p);message(p,'Could not load arrivals: '+e.message);}}finally{if(n===p.sequence)p.loading=false;}}
 // EAGLENEST_FASC_AUTOMATIC_WATCH_LABELS_V1 — automatic alerts do not require a manual watch.
 function renderWatchSearchActions(p,row,r){
  const reasons=Array.isArray(r.automatic_arrival_reasons)?r.automatic_arrival_reasons:[];
  const labels=[];
  if(reasons.includes('advisory'))labels.push('Your advisee');
  if(reasons.includes('appointment'))labels.push('Scheduled conference');
  if(reasons.includes('coverage'))labels.push('Conference coverage');
  if(labels.length){
   const note=el('div',`Already included — automatic arrival notifications (${labels.join(' · ')}).`,'small');
   note.style.cssText='font-weight:600;margin:6px 0';
   row.append(note);
   if(r.watching)row.append(el('div','Also on your manual watchlist. Manage or remove that entry below.','muted small'));
   row.append(actionButton('Request family be directed to me',()=>write(p,'watch',{student_number:r.student_number,mode:'direct'})));
   return;
  }
  row.append(actionButton(r.watching?'Update watch request':'Watch family arrival',()=>write(p,'watch',{student_number:r.student_number,mode:p.watchMode.value})));
 }
 async function search(p){const id=selected,token=generation,term=p.search.value.trim(),n=++p.searchSequence;p.results.replaceChildren();if(!id||term.length<2||!p.state||p!==activePanel())return;try{const data=await get(id,'search',{q:term});if(!current(p,id,token)||n!==p.searchSequence)return;for(const r of data.rows||[]){const row=line(p.results,`${r.student_name} (${r.student_number})`,`${r.grade?'Grade '+r.grade+' · ':''}${p.kind==='desk'||r.watching||r.automatic_arrival_reasons?.includes('coverage')?visitText(r.visit):''}`);if(p.kind==='desk'){if(!p.state.desk)continue;for(const a of r.appointments||[]){const covered=(r.coverage_destinations||[]).find(c=>c.advisor_email===a.staff_email&&c.appointment_start_iso===a.start_iso&&a.status==='scheduled');row.append(el('div',covered?`Appointment: ${time(a.start_iso)} · ${covered.staff_name} (covering ${a.staff_name||a.staff_email}) · ${covered.location||'Room not set'} · ${a.status}`:`Appointment: ${time(a.start_iso)} · ${a.staff_name||a.staff_email} · ${a.location||'Room not set'} · ${a.status}`));}if(!r.appointments?.length)row.append(el('div','No appointment — walk-in'));for(const a of r.owners||[]){const covered=(r.coverage_destinations||[]).some(c=>c.advisor_email===a.email);row.append(el('div',`Advisor: ${a.name||a.email}${covered?' · Coverage assigned':a.location?' · '+a.location:''}`));}renderCoverageDestinations(row,r);renderDirectionRequests(row,r);visitButtons(p,row,r);}else if(p.state.event.status==='active')renderWatchSearchActions(p,row,r);}if(!p.results.childElementCount)p.results.append(el('p','No matching students in your authorized roster.','muted'));}catch(e){if(current(p,id,token)&&n===p.searchSequence)p.results.append(el('p','Search failed: '+e.message));}}
 // EAGLENEST_FASC_FAMILY_ATTENDANCE_EXPORT_V1
 // On-demand reads, never part of the periodic arrival polling.
 function reportRows(data,mode){return data.students.filter(r=>mode==='full'||(mode==='checked'?r.checked_in:r.required_student&&!r.checked_in));}
 function csvCell(value){let s=String(value??'');if(/^[\s]*[=+\-@\t\r\n]/.test(s))s="'"+s;return '"'+s.replace(/"/g,'""')+'"';}
 function reportCsv(rows){const header=['OSIS','Student Name','Grade','Required for Event','Family Checked In','First Arrival (NY time)','Last Arrival (NY time)'];const stamp=v=>v?new Date(v).toLocaleString('en-US',{timeZone:'America/New_York',hour12:true}):'';return '\ufeff'+[header,...rows.map(r=>[r.student_number,r.student_name,r.grade,r.required_student?'Yes':'No',r.checked_in?'Yes':'No',stamp(r.first_arrival_iso),stamp(r.last_arrival_iso)])].map(row=>row.map(csvCell).join(',')).join('\r\n')+'\r\n';}
 function downloadReport(data,mode,rows){const blob=new Blob([reportCsv(rows)],{type:'text/csv;charset=utf-8'}),url=URL.createObjectURL(blob),a=el('a');a.href=url;a.download=`FaSC_${String(data.event.event_date).replace(/[^0-9-]/g,'')}_${String(data.event.event_id).replace(/[^a-zA-Z0-9_-]/g,'_').slice(0,80)}_${mode==='checked'?'checked-in':mode==='missing'?'no-check-in':'full'}.csv`;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);}
 function updateAttendanceReport(p){if(!p.report)return;const allowed=p.kind==='desk'&&p.state?.desk===true&&!viewAs()&&!!selected;p.report.hidden=!allowed;for(const b of p.reportButtons)b.disabled=!allowed||!!p.reportTask;}
 function resetAttendanceReport(p){if(!p.report)return;p.reportTask=null;p.reportStatus.textContent='';p.reportCopy.hidden=true;p.reportCopy.value='';updateAttendanceReport(p);}
 async function runAttendanceReport(p,mode,copy=false){
  if(p.reportTask||p.kind!=='desk'||!p.state?.desk||viewAs()||!selected||p!==activePanel())return;
  const id=selected,token=generation,task={};p.reportTask=task;p.reportCopy.hidden=true;p.reportCopy.value='';p.reportStatus.textContent='Loading family attendance report…';updateAttendanceReport(p);
  const stillCurrent=()=>p.reportTask===task&&current(p,id,token)&&p.state?.desk===true&&!viewAs();
  try{
   const data=await get(id,'report');if(!stillCurrent())return;
   if(data?.ok!==true||String(data.event?.event_id)!==id||!Array.isArray(data.students)||!data.counts)throw Error('Invalid report response. Refresh the page and try again.');
   const c=data.counts,summary=`${c.required} required students · ${c.checked_in} checked in · ${c.missing} without check-in · ${c.extra_arrivals} arrivals outside the required roster.`;
   if(!c.required&&mode!=='checked'){p.reportStatus.textContent='No required-student roster is stored for this event. Missing-family and full exports are unavailable; checked-in students can still be exported.';return;}
   const rows=reportRows(data,mode);
   if(!copy){downloadReport(data,mode,rows);p.reportStatus.textContent=`Downloaded ${rows.length} students. ${summary}`;return;}
   if(!rows.length){p.reportStatus.textContent=`No OSIS numbers to copy. ${summary}`;return;}
   const value=rows.map(r=>r.student_number).join('\n');
   // Clipboard access can be denied after an asynchronous fetch (especially Safari).
   // Keep a selectable, event-scoped fallback rather than claiming a successful copy.
   p.reportCopy.value=value;p.reportCopy.hidden=false;
   try{if(!navigator.clipboard?.writeText)throw Error('Clipboard unavailable');await navigator.clipboard.writeText(value);if(!stillCurrent())return;p.reportCopy.hidden=true;p.reportCopy.value='';p.reportStatus.textContent=`Copied ${rows.length} OSIS numbers. ${summary}`;}
   catch{if(!stillCurrent())return;p.reportCopy.focus();p.reportCopy.select();p.reportStatus.textContent=`${rows.length} OSIS numbers ready. Press Ctrl/Cmd+C to copy the selected list. ${summary}`;}
  }catch(e){if(stillCurrent())p.reportStatus.textContent='Could not export family attendance: '+e.message;}
  finally{if(p.reportTask===task){p.reportTask=null;updateAttendanceReport(p);}}
 }
 function mountAttendanceReport(p){
  p.report=section(p.root,'Export Family Attendance');p.report.hidden=true;
  p.report.append(el('p','Uses the selected FaSC event’s required-student roster and recorded family check-ins, including walk-ins. Undone arrivals do not count.','muted small'));
  const bar=el('div',null,'toolbar');bar.style.cssText='display:flex;flex-wrap:wrap;gap:8px;justify-content:flex-start';
  p.reportButtons=[button('Download checked-in CSV',()=>runAttendanceReport(p,'checked')),button('Download no-check-in CSV',()=>runAttendanceReport(p,'missing')),button('Download full CSV',()=>runAttendanceReport(p,'full')),button('Copy OSIS — no check-in',()=>runAttendanceReport(p,'missing',true)),button('Copy OSIS — checked in',()=>runAttendanceReport(p,'checked',true))];
  for(const b of p.reportButtons){b.disabled=true;bar.append(b);}p.report.append(bar);
  p.reportStatus=el('p','','small');p.reportStatus.setAttribute('role','status');p.reportStatus.setAttribute('aria-live','polite');p.report.append(p.reportStatus);
  p.reportCopy=el('textarea');p.reportCopy.readOnly=true;p.reportCopy.hidden=true;p.reportCopy.rows=6;p.reportCopy.style.width='100%';p.reportCopy.setAttribute('aria-label','OSIS numbers to copy');p.report.append(p.reportCopy);
 }
 function make(kind,parent){const root=el('section',null,'card');root.id=kind==='live'?'familyArrivalWatchPanel':'familyArrivalDeskPanel';root.hidden=true;root.style.cssText='padding:16px;border:1px solid var(--border,#778);border-radius:12px;scroll-margin-top:80px';const p={root,kind,sequence:0,searchSequence:0,loading:false,busy:false};p.heading=el('h2',kind==='live'?'My family arrival watchlist':'Family arrivals — arrival log');p.description=el('p',kind==='live'?'Your advisees, scheduled conferences and assigned conference coverage already trigger arrival alerts. Use this watchlist for additional students or to request that families be directed to you. Watchlist actions are separate from conference completion.':'View family arrivals for this conference.','muted');root.append(p.heading,p.description);p.picker=el('select');p.picker.setAttribute('aria-label','Family arrivals conference event');p.context=el('p','','muted small');root.append(p.picker,button('Refresh arrivals',async()=>{await list(true);await refresh(p,true);await search(p);}),p.context);p.feedback=el('div');p.feedback.setAttribute('role','status');root.append(p.feedback);p.summary=el('div');root.append(p.summary);const find=section(root,kind==='desk'?'Find a student in the arrival log':'Find a student to watch');p.findHeading=find.querySelector('h3');p.search=el('input');p.search.type='search';p.search.placeholder='Student name or OSIS';p.search.setAttribute('aria-label',kind==='desk'?'Find a student in the arrival log':'Find a student to watch');find.append(p.search);if(kind==='live'){p.watchMode=el('select');p.watchMode.setAttribute('aria-label','Watch request mode');p.watchMode.append(new Option('Notify me only','notify'),new Option('Direct family to me','direct'));find.append(p.watchMode);}p.results=el('div');find.append(p.results);p.watches=el('div');p.history=el('div');p.recent=el('div');if(kind==='live'){section(root,'My watchlist').append(p.watches);section(root,'My arrival history').append(p.history);}else section(root,'Recent family arrivals').append(p.recent);if(kind==='desk'){mountAttendanceReport(p);parent.prepend(root);}else parent.append(root);p.picker.addEventListener('change',()=>pick(p));let timer;p.search.addEventListener('input',()=>{p.searchSequence++;clearTimeout(timer);timer=setTimeout(()=>search(p),250);});return p;}
 async function synchronize(force=false){if(!started)return;const who=accountKey();if(who!==account){account=who;available=[];desk=false;lastList=0;selected='';previousNative='';manualExtra=false;reset();syncPickers();}if(!viewer()?.email)return;const m=currentMode();if(m!==requestedMode){requestedMode=m;generation++;for(const p of Object.values(panels)){p.sequence++;p.searchSequence++;p.loading=false;p.results.replaceChildren();}}await list(force);reconcile();const p=activePanel();if(p){await refresh(p,force);if(p.search.value.trim().length>=2)await search(p);}}
 function mount(){if(started)return;const live=byId('fascLiveRoot'),support=byId('fascSupportRoot');if(!live||!support)return;started=true;panels.live=make('live',live);panels.desk=make('desk',support);const previous=renderBundle;renderBundle=function(){previous();void synchronize();};new MutationObserver(()=>{if(currentMode()!==requestedMode)void synchronize(true);}).observe(document.body,{attributes:true,attributeFilter:['data-fasc-live-mode']});document.addEventListener('visibilitychange',()=>{if(!document.hidden)void synchronize(true);});setInterval(()=>{if(!document.hidden&&activePanel()&&!activePanel().busy)void synchronize();},12000);void synchronize(true);}
 // Both native hubs are constructed at DOMContentLoaded. Wait for their real roots, not main.wrap.
 function boot(){mount();if(!started){const observer=new MutationObserver(()=>{mount();if(started)observer.disconnect();});observer.observe(document.body,{childList:true,subtree:true});setTimeout(()=>observer.disconnect(),30000);}}
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',boot,{once:true});else boot();
})();

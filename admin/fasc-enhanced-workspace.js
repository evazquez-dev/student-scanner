/* EAGLENEST_FASC_ENHANCED_WORKSPACE_V3 — read-only academic summary and family routing. */
(()=>{
 'use strict';
 const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n;};
 const value=v=>v==null||String(v).trim()===''||!Number.isFinite(Number(v))?'—':new Intl.NumberFormat('en-US',{maximumFractionDigits:2}).format(Number(v));
 const time=v=>{const d=new Date(v||'');return Number.isFinite(+d)?new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',hour:'numeric',minute:'2-digit'}).format(d):'Time unavailable';};
 const byId=id=>document.getElementById(id);
 let current=null,timer=null;
 function reset(){if(timer){clearInterval(timer);timer=null;}if(current){current.handoff?.replaceChildren();current.credits?.replaceChildren();current.handoff&&(current.handoff.hidden=true);current.credits&&(current.credits.hidden=true);}current=null;}
 function isCurrent(ctx){return current===ctx&&ctx.isCurrent()&&ctx.handoff?.isConnected&&ctx.credits?.isConnected;}
 function details(title,open=false){const n=el('details',null,'fascEnhancedDetails');n.open=open;n.append(el('summary',title));return n;}
 function metric(label,v){const n=el('div',null,'fascEnhancedMetric');n.append(el('span',label),el('strong',v));return n;}
 function table(headers,rows){const wrap=el('div',null,'fascEnhancedTable'),t=el('table'),h=el('thead'),hr=el('tr'),body=el('tbody');for(const x of headers){const th=el('th',x);th.scope='col';hr.append(th);}h.append(hr);for(const row of rows){const tr=el('tr');for(const x of row)tr.append(el('td',x));body.append(tr);}t.append(h,body);wrap.append(t);return wrap;}
 function renderHandoff(root,result,completed){
  const items=Array.isArray(result?.destinations)?result.destinations:[];
  root.dataset.completed=String(completed);root.dataset.outstanding=String(items.length>0);
  const heading=el('h4',completed?'Conference completed — where next?':'Family handoff');root.replaceChildren(heading);
  if(!items.length){root.append(el('p','No remaining conference stops or outstanding requests for other staff.','fascEnhancedOk'));return;}
  root.append(el('p',`${items.length} ${items.length===1?'destination':'destinations'} remaining · current rooms`,'muted small'));
  for(const d of items){const row=el('div',null,'fascHandoffDestination');const name=el('strong',d.staff_name||'Staff');const location=el('span',d.location?`Conference room: ${d.location}`:'Room not set — confirm with office','fascHandoffRoom');row.append(name,location);
   for(const a of d.appointments||[])row.append(el('span',`Scheduled appointment · ${time(a.start_iso)}${a.end_iso?' – '+time(a.end_iso):''}`,'small'));
   if(d.direction_requested)row.append(el('span','Teacher requested to see this family','fascHandoffRequest'));
   root.append(row);
  }
  root.append(el('p','Informational only. Completing this meeting does not check the family out or fulfill another staff member’s request.','muted small'));
 }
 function renderAcademic(root,data){
  const a=data?.audit,p=data?.projection;if(!a?.credit||!p)throw Error('Academic summary unavailable');const c=a.credit;
  const head=el('h4','Graduation & credit progress');root.replaceChildren(head,el('p',`Grade ${value(a.grade)} · Class of ${a.expected_grad_year??'—'} · ${a.diploma||'Diploma plan unavailable'}`,'muted small'));
  if(globalThis.EagleNESTCreditMilestones?.render)root.append(globalThis.EagleNESTCreditMilestones.render(c,p,a.grade,true));
  else root.append(el('p',`${value(c.official_total)} official credits · ${value(p.official_plus_on_track)} projected year-end · ${value(c.required_total)} career requirement`));
  const metrics=el('div',null,'fascEnhancedMetrics');metrics.append(metric('At-risk potential',p.finalized?'Year finalized':value(p.totals?.at_risk)),metric('Unknown potential',p.finalized?'Year finalized':value(p.totals?.unknown)),metric('Career credits required',value(c.required_total)));root.append(metrics);
  const cat=details('Credit requirements by subject',true);cat.append(table(['Subject','Official earned','Projected additional','Career required'],(c.by_category||[]).map(r=>[r.category,value(r.earned),p.available&&!p.finalized?value(p.by_category?.[r.category]??0):'—',value(r.required)])),el('p','Subject requirements span the entire high school career. Forecasts are additional, not official awards. Surplus elective allocation is available in the full Graduation Tracker.','muted small'));root.append(cat);
  const risk=details('Courses with credits at risk / pending',true);const rows=(p.rows||[]).filter(r=>r.status==='at_risk'||r.status==='unknown');
  if(rows.length)risk.append(table(['Course','Y1','Potential credits','Status'],rows.map(r=>[r.course_name||r.course_number||'Course',r.y1==null?'—':value(r.y1)+'%',value(r.potential),r.status==='at_risk'?'At risk':'Pending / review'])));
  else risk.append(el('p',p.finalized?'Academic year finalized.':p.available?'No identified at-risk or unknown courses in this forecast.':'Forecast unavailable.','muted small'));root.append(risk);
  const exam=a.exam,ex=details(`Regents requirements${exam?` · ${value(exam.count)}/${value(exam.required)}`:''}`,false);
  if(exam){ex.append(table(['Requirement','Met','Required'],(exam.groups||[]).map(r=>[r.label,value(r.met_count),value(r.required)])));if(Array.isArray(exam.list)&&exam.list.length)ex.append(table(['Exam','Best score','Planning evidence'],exam.list.map(r=>[r.name,value(r.best),r.special?.length?'Verify special code':r.passed?'Met':r.best==null?'Pending':'Not met'])));ex.append(el('p','Planning evidence is not diploma certification.','muted small'));}else ex.append(el('p','Regents information unavailable.'));root.append(ex);
  const seal=data.seal,s=details('Seal of Biliteracy · optional diploma distinction',false);
  if(seal){for(const [label,g] of [['English',seal.english],['World language (Spanish)',seal.spanish]]){if(!g)continue;const row=el('div',null,'fascEnhancedSeal');row.append(el('strong',`${label}: ${value(g.acquired)} / 3 working points`),el('span',`${value(g.official_acquired)} official + ${value(g.staff_acquired)} staff-confirmed · ${value(g.projected)} / 3 projected`,'muted small'));const bar=el('div',null,'fascEnhancedSealBar');for(let i=0;i<3;i++){const seg=el('i');if(i<Number(g.acquired))seg.className='earned';else if(i<Number(g.projected))seg.className='projected';bar.append(seg);}row.append(bar);if(g.needs_project)row.append(el('span','Project opportunity','muted small'));s.append(row);}if(seal.review||!seal.mappings_confirmed)s.append(el('p','Evidence needs review.','muted small'));s.append(el('p','Working points may include staff-confirmed evidence; final Seal award is not certified.','muted small'));}
  else s.append(el('p','Seal data unavailable.','muted small'));root.append(s);
  if(a.review||p.review||data.source?.stale)root.append(el('p','Some credit, projection or exam evidence needs review. Verify with Academic Counseling.','fascHandoffRequest'));
  if(data.published_at){const d=new Date(data.published_at);if(Number.isFinite(+d))root.append(el('p','Academic snapshot: '+d.toLocaleString(),'muted small'));}
 }
 async function refreshHandoff(ctx){
  if(!isCurrent(ctx)||ctx.busy||!ctx.isVisible())return;
  ctx.busy=true;const root=ctx.handoff;
  try{const params=new URLSearchParams({event_id:ctx.eventId,student_number:ctx.osis});if(ctx.sourceId){params.set('source_kind',ctx.sourceKind);params.set('source_id',ctx.sourceId);}const r=await ctx.api('/admin/conferences/handoff?'+params.toString());if(!isCurrent(ctx))return;if(r.event_id!==ctx.eventId||String(r.student_number)!==ctx.osis)throw Error('Context changed');renderHandoff(root,r,ctx.completed());}
  catch(e){if(isCurrent(ctx)){root.dataset.completed=String(ctx.completed());root.dataset.outstanding='false';root.replaceChildren(el('h4','Family handoff'),el('p','Next destinations unavailable for this student or event. Refresh or confirm with the office.','muted small'));}}
  finally{ctx.busy=false;}
 }
 async function loadCredits(ctx){try{const params=new URLSearchParams({osis:ctx.osis,conference_summary:'1'});const r=await ctx.api('/admin/academic-audit/student-lookup-progress?'+params.toString());if(!isCurrent(ctx))return;if(String(r.audit?.student_number)!==ctx.osis)throw Error('Context changed');renderAcademic(ctx.credits,r);}catch(e){if(isCurrent(ctx))ctx.credits.replaceChildren(el('h4','Graduation & credit progress'),el('p','Credit information is unavailable in your authorized academic scope, or the data source is unavailable. Existing grades and attendance are unaffected.','muted small'));}}
 function start(config){reset();const handoff=byId('fascEnhancedHandoff'),credits=byId('fascEnhancedCredits');if(!handoff||!credits||!config.eventId||!config.osis||!config.allowed)return;const ctx={...config,handoff,credits,busy:false};current=ctx;handoff.hidden=false;credits.hidden=false;handoff.replaceChildren(el('h4','Family handoff'),el('p','Loading remaining destinations…','muted small'));credits.replaceChildren(el('h4','Graduation & credit progress'),el('p','Loading authorized academic summary…','muted small'));void refreshHandoff(ctx);void loadCredits(ctx);timer=setInterval(()=>{if(!isCurrent(ctx)){if(current===ctx)reset();return;}void refreshHandoff(ctx);},12000);}
 function focus(){if(current&&isCurrent(current))current.handoff.scrollIntoView({behavior:'smooth',block:'start'});}
 globalThis.EagleNESTFaSCEnhancedWorkspace=Object.freeze({start,reset,focus,renderHandoff,renderAcademic});
})();

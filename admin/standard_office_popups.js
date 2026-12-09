/* EAGLENEST_STANDARD_OFFICE_POPUPS_V1 — persistent physical occupancy, not dismissible arrival alerts. */
(()=>{'use strict';
  const SURFACE='standard_office_popup',POLL_MS=5000;
  const el=(tag,value,cls)=>{const n=document.createElement(tag);if(value!=null)n.textContent=value;if(cls)n.className=cls;return n;};
  const pageTarget=path=>({'offices.html':'*','counselor_dashboard.html':'counselor_dashboard','dean_dashboard.html':'dean_dashboard','counselor_academic.html':'academic_dashboard','esas.html':'*','visitor_desk.html':'*','office_kiosk.html':'*'})[String(path||'').split('/').pop().toLowerCase()]||'';
  const visibleGroups=(groups,target)=>target==='*'?[]:groups.filter(g=>g?.office&&g.office.dashboard!==target&&Array.isArray(g.students)&&g.students.length);
  const visitKey=(o,v)=>`${o.id}:${v.date}:${v.id}`;
  const clock=iso=>{const d=new Date(iso);return Number.isFinite(d.getTime())?d.toLocaleTimeString('en-US',{hour:'numeric',minute:'2-digit',timeZone:'America/New_York'}):'—';};
  const elapsed=iso=>{const ms=Date.now()-Date.parse(iso);return Number.isFinite(ms)?Math.max(0,Math.floor(ms/60000)):null;};
  const errorText=e=>({office_access_changed:'Office assignment changed.',visit_changed_refresh:'The student’s visit changed. Refresh and verify.',student_not_in_this_office:'Student is no longer in this office.',visit_details_changed_refresh:'Another staff member saved changes. Copy your unsaved text, then reopen the visit.',office_checkout_not_confirmed_refresh:'Checkout could not be confirmed. Verify the current location before retrying.'})[e.message]||String(e.message||e);
  let controller=null;
  function start(adminFetch,{account,readOnly=false}={}){
    if(controller)return controller;
    const actor=String(account||'').trim().toLowerCase(),target=pageTarget(location.pathname);
    if(typeof adminFetch!=='function'||!actor||target==='*')return;
    let stopped=false,interval=null,inFlight=false,again=false,seq=0,groups=[],canPull=false,stale=true,minimized=false,root=null,dialog=null;
    let working=new Set(),errors=new Map(),known=new Set();
    const button=(label,fn,disabled=false,cls='')=>{const b=el('button',label,cls);b.type='button';b.disabled=disabled;b.onclick=fn;return b;};
    async function api(op,payload={}){
      if(readOnly&&!['catalog','popup_visit'].includes(op))throw Error('View As is read-only');
      const isFeed=op==='catalog';
      const r=await adminFetch(isFeed?`/admin/offices/catalog?surface=${SURFACE}`:'/admin/offices/action',isFeed?{method:'GET'}:{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({op,surface:SURFACE,popup_actor:actor,...payload})});
      const j=await r.json().catch(()=>null);
      if(!r.ok||!j?.ok)throw Object.assign(new Error(j?.error||`HTTP ${r.status}`),{status:r.status});
      return j;
    }
    function mount(){
      if(root)return root;
      const style=el('style');style.textContent=`
        #enStandardOfficePopups{position:fixed;z-index:2147483641;left:16px;bottom:16px;width:min(350px,calc(100vw - 32px));max-height:min(64vh,600px);display:flex;flex-direction:column;color:#f1f5f9;background:#111827;border:1px solid #60a5fa;border-radius:13px;box-shadow:0 8px 26px #0005;font:13px system-ui,sans-serif;overflow:hidden;color-scheme:dark}
        #enStandardOfficePopups[hidden],#enStandardOfficePopups:empty{display:none!important}#enStandardOfficePopups button,#enStandardOfficeDialog button{font:inherit;cursor:pointer;border:1px solid #94a3b8;background:transparent;color:inherit;border-radius:7px;padding:7px 10px}#enStandardOfficePopups button:disabled,#enStandardOfficeDialog button:disabled{opacity:.5;cursor:not-allowed}#enStandardOfficePopups .enSOHeader{display:flex;justify-content:space-between;align-items:center;gap:6px;padding:10px 12px;background:#1e293b}#enStandardOfficePopups .enSOHeader strong{font-size:14px}#enStandardOfficePopups .enSOBody{overflow:auto;overscroll-behavior:contain;padding:0 10px 10px}#enStandardOfficePopups h3{font-size:12px;color:#93c5fd;margin:12px 1px 5px}#enStandardOfficePopups .enSOCard{border:1px solid #475569;border-radius:9px;margin:6px 0;padding:9px;display:grid;gap:5px}#enStandardOfficePopups .enSOCard strong{font-size:15px;overflow-wrap:anywhere}#enStandardOfficePopups .enSOMeta{font-size:12px;opacity:.85}#enStandardOfficePopups .enSOActions{display:flex;flex-wrap:wrap;gap:6px}#enStandardOfficePopups .enSOActions button{flex:1 1 auto}#enStandardOfficePopups .enSOCheckout{background:#166534;color:white;border-color:#22c55e}#enStandardOfficePopups .enSOWarn,#enStandardOfficeDialog .enSOWarn{color:#fbbf24;font-weight:600}#enStandardOfficePopups .enSOError,#enStandardOfficeDialog .enSOError{color:#fda4af}#enStandardOfficePopups a{color:#93c5fd}#enStandardOfficeDialog{width:min(440px,92vw);max-width:92vw;padding:18px;border:1px solid #64748b;border-radius:13px;background:#111827;color:#f1f5f9;color-scheme:dark;box-sizing:border-box}#enStandardOfficeDialog h3{margin:0 0 12px}#enStandardOfficeDialog form{display:grid;gap:10px}#enStandardOfficeDialog select,#enStandardOfficeDialog textarea{display:block;width:100%;box-sizing:border-box;font:inherit;margin-top:4px}#enStandardOfficeDialog .enSOActions{display:flex;justify-content:flex-end;gap:8px}#enStandardOfficeDialog::backdrop{background:#0008}
        :root[data-theme=light] #enStandardOfficePopups,:root[data-theme=light] #enStandardOfficeDialog{background:white;color:#0f172a;color-scheme:light}:root[data-theme=light] #enStandardOfficePopups .enSOHeader{background:#e2e8f0}:root[data-theme=light] #enStandardOfficePopups h3,:root[data-theme=light] #enStandardOfficePopups a{color:#1d4ed8}:root[data-theme=light] #enStandardOfficePopups .enSOWarn,:root[data-theme=light] #enStandardOfficeDialog .enSOWarn{color:#92400e}:root[data-theme=light] #enStandardOfficePopups .enSOError,:root[data-theme=light] #enStandardOfficeDialog .enSOError{color:#b91c1c}
        @media(max-width:700px){#enStandardOfficePopups{left:8px;bottom:8px;width:min(350px,calc(100vw - 16px));max-height:48vh}body:has(#eaglenestOfficeArrivalPopups:not(:empty)) #enStandardOfficePopups{top:64px;bottom:auto;max-height:30vh}}`;
      document.head.append(style);root=el('aside');root.id='enStandardOfficePopups';root.hidden=true;root.setAttribute('aria-label','My office occupancy');document.body.append(root);return root;
    }
    function render(){
      if(stopped)return;
      const visible=visibleGroups(groups,target),count=visible.reduce((n,g)=>n+g.students.length,0);
      if(!root&&!count)return;
      const r=mount(),oldBody=r.querySelector('.enSOBody'),scroll=oldBody?.scrollTop||0,focus=document.activeElement?.dataset?.actionKey;
      r.hidden=count===0;if(!count){r.replaceChildren();return;}
      const head=el('div',null,'enSOHeader');head.append(el('strong',`My offices · ${count} in office${readOnly?' · View As':''}`));
      const toggle=button(minimized?'Expand':'Minimize',()=>{minimized=!minimized;render();});toggle.dataset.actionKey='toggle';toggle.setAttribute('aria-expanded',String(!minimized));head.append(toggle);r.replaceChildren(head);
      if(minimized){if(stale)head.append(el('span','Stale','enSOWarn'));return;}
      const body=el('div',null,'enSOBody');
      if(stale)body.append(el('p','Connection unavailable — last known occupancy. Actions paused until refreshed.','enSOWarn'));
      for(const {office,students} of visible){
        body.append(el('h3',`${office.name}${office.room?' · Room '+office.room:''} (${students.length})`));
        for(const v of students){
          const key=visitKey(office,v),busy=working.has(key),disabled=stale||busy,mins=elapsed(v.started_at),card=el('article',null,'enSOCard');
          card.append(el('strong',v.name||v.osis),el('div',[v.grade?'Grade '+v.grade:'',`In ${clock(v.started_at)}`,mins==null?'':`${mins} min`].filter(Boolean).join(' · '),mins!=null&&mins>=office.threshold?'enSOWarn':'enSOMeta'));
          if(v.pull?.kind==='pull')card.append(el('div',v.pull.mine?'Staff Pull: yours':`Staff Pull: ${v.pull.title||v.pull.owner||'another staff member'}`,'enSOMeta'));
          if(v.pull?.kind==='other_hold')card.append(el('div','Another hold is active','enSOMeta'));
          const actions=el('div',null,'enSOActions');
          const note=button('Visit notes',()=>openNotes(office,v),disabled||!v.notes_available);note.dataset.actionKey=key+':notes';actions.append(note);
          const checkout=button('Check out',()=>depart(office,v,false),disabled||readOnly,'enSOCheckout');checkout.dataset.actionKey=key+':out';actions.append(checkout);
          if(canPull&&v.pull?.kind==='pull'&&v.pull.mine){const release=button('Release & check out',()=>depart(office,v,true),disabled||readOnly);release.dataset.actionKey=key+':release';actions.append(release);}
          card.append(actions);if(!v.notes_available)card.append(el('div','Visit record unavailable for notes.','enSOMeta'));if(errors.has(key))card.append(el('div',errors.get(key),'enSOError'));body.append(card);
        }
      }
      const link=el('a','Open My Offices');link.href='./offices.html';body.append(link);r.append(body);body.scrollTop=scroll;
      if(focus)for(const b of r.querySelectorAll('button'))if(b.dataset.actionKey===focus){b.focus({preventScroll:true});break;}
    }
    function clear(){groups=[];known.clear();errors.clear();root?.replaceChildren();if(root)root.hidden=true;if(dialog){dialog.close();dialog=null;}}
    function stop(){stopped=true;seq++;clearInterval(interval);interval=null;clear();}
    function accessFailure(e){return e.status===401||e.message==='popup_actor_changed'||e.message==='offices_unavailable_in_practice_mode'||e.message==='standard_office_popup_forbidden'||e.message==='view_as_read_only';}
    async function poll(){
      if(stopped||document.hidden)return;
      if(inFlight||working.size){again=true;return;}
      inFlight=true;const n=++seq;
      try{const j=await api('catalog');if(stopped||n!==seq)return;if(String(j.actor_email||'').toLowerCase()!==actor){stop();return;}if(!Array.isArray(j.offices))throw Error('Invalid occupancy response');
        groups=j.offices;canPull=j.can_pull===true||(readOnly&&j.would_can_pull===true);stale=false;const next=new Set(visibleGroups(groups,target).flatMap(g=>g.students.map(v=>visitKey(g.office,v))));if([...next].some(k=>!known.has(k)))minimized=false;known=next;for(const k of errors.keys())if(!next.has(k))errors.delete(k);render();
      }catch(e){if(!stopped&&n===seq){if(e.status===403||accessFailure(e)){stop();return;}stale=true;render();}}
      finally{inFlight=false;if(again){again=false;if(!stopped&&!working.size)void poll();}}
    }
    function stillHere(o,v){return groups.some(g=>g.office.id===o.id&&g.students.some(x=>x.id===v.id&&x.date===v.date&&x.osis===v.osis));}
    function begin(o,v){const k=visitKey(o,v);if(stopped||stale||working.has(k)||!stillHere(o,v))return null;working.add(k);errors.delete(k);seq++;render();return k;}
    function finish(k){working.delete(k);if(stopped)return;render();void poll();}
    async function depart(o,v,release){
      if(readOnly||stopped||stale||working.has(visitKey(o,v))||!stillHere(o,v))return;
      const prompt=release?`Confirm ${v.name} has physically left your office and release your Staff Pull?`:`Confirm ${v.name} has physically left your office?${v.pull?.kind==='pull'?' The Staff Pull will remain active.':v.pull?.kind==='other_hold'?' The other hold will remain active.':''}`;
      if(!confirm(prompt))return;const k=begin(o,v);if(!k)return;
      try{
        if(release)await api('office_pull',{office_id:o.id,action:'release_checkout',osis:v.osis,expected_visit_id:v.id,expected_held_by_since:v.pull?.since||''});
        else await api('action',{office_id:o.id,action:'out',code:v.osis,expected_visit_id:v.id,method:'manual',request_id:crypto.randomUUID()});
        if(!stopped){groups=groups.map(g=>g.office.id===o.id?{...g,students:g.students.filter(x=>visitKey(o,x)!==k)}:g);window.dispatchEvent(new Event('eaglenest-standard-office-popup-resolved'));}
      }catch(e){if(accessFailure(e)){stop();return;}errors.set(k,errorText(e)+' — refresh and verify before retrying.');stale=true;}
      finally{finish(k);}
    }
    async function openNotes(o,v){
      if(dialog)return;const k=begin(o,v);if(!k)return;
      try{const j=await api('popup_visit',{office_id:o.id,osis:v.osis,date:v.date,visit_id:v.id});if(stopped)return;if(dialog)return;edit(j.office,j.visit);}
      catch(e){if(accessFailure(e)){stop();return;}errors.set(k,errorText(e));}
      finally{finish(k);}
    }
    function edit(o,v){
      const d=el('dialog');dialog=d;d.id='enStandardOfficeDialog';const form=el('form');form.append(el('h3','Visit details — '+v.name),el('p',o.name));
      const reasonLabel=el('label','Visit reason (optional)'),reason=el('select');reason.append(new Option('Quick check-in',''),...[...new Set([...(o.reasons||[]),v.reason].filter(Boolean))].map(x=>new Option(x,x)));reason.value=v.reason||'';reasonLabel.append(reason);
      const noteLabel=el('label','Private office note (optional)'),note=el('textarea');note.rows=5;note.maxLength=2000;note.value=v.office_note||'';noteLabel.append(note);
      const status=el('div',null,'enSOError');status.setAttribute('role','status');const actions=el('div',null,'enSOActions'),cancel=button('Cancel',()=>d.close()),save=el('button','Save details');save.type='submit';save.disabled=readOnly;reason.disabled=readOnly;note.readOnly=readOnly;if(readOnly)status.textContent='View As — read-only';actions.append(cancel,save);form.append(reasonLabel,noteLabel,status,actions);d.append(form);document.body.append(d);
      d.addEventListener('close',()=>{d.remove();if(dialog===d)dialog=null;},{once:true});d.addEventListener('cancel',e=>{if(save.disabled&&!readOnly)e.preventDefault();});
      form.onsubmit=async e=>{e.preventDefault();if(readOnly||stopped||save.disabled)return;const k=visitKey(o,v);save.disabled=true;cancel.disabled=true;working.add(k);seq++;
        try{await api('annotate',{office_id:o.id,date:v.date,visit_id:v.id,revision:v.annotation_revision,reason:reason.value,note:note.value});if(!stopped)d.close();}
        catch(e){if(accessFailure(e)){stop();return;}status.textContent=errorText(e);}
        finally{save.disabled=false;cancel.disabled=false;finish(k);}};
      d.showModal();
    }
    function resume(){if(!stopped&&interval)return;stopped=false;stale=true;interval=setInterval(()=>void poll(),POLL_MS);void poll();}
    document.addEventListener('visibilitychange',()=>{if(!document.hidden&&!stopped)void poll();});
    window.addEventListener('pagehide',stop);window.addEventListener('pageshow',e=>{if(e.persisted)resume();});
    controller={stop,refresh:poll};resume();return controller;
  }
  if(typeof window!=='undefined')window.EagleNESTStandardOfficePopups=Object.freeze({start,stop:()=>controller?.stop(),refresh:()=>controller?.refresh()});
  // Pure helpers are exported only under Node for focused regression tests.
  if(typeof module==='object'&&module.exports)module.exports={pageTarget,visibleGroups,visitKey};
})();

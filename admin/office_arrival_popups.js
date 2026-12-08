/* EAGLENEST_OFFICE_PHONE_POPUP_V2 — actionable server-backed tasks and brief general arrivals. */
(()=>{'use strict';
  if(/\/esas\.html$/i.test(location.pathname||''))return;
  const base=(document.querySelector('meta[name="api-base"]')?.content||location.origin).replace(/\/*$/,'')+'/';
  const keys=['ss_admin_session_sid_v1','admin_session_v1','teacher_att_admin_session_v1','staff_pull_admin_session_v1','phone_pass_admin_session_v1'];
  const taskKey=e=>`${e.office_id}:${e.date}:${e.visit_id}`;
  const isTask=e=>e.source==='office_arrival',isGeneral=e=>e.source==='office_general';
  // EAGLENEST_TEACHER_PHONE_NOTIFICATION_DISMISS_V1 — personal, browser-local notification only.
  const isLegacy=e=>!isTask(e)&&!isGeneral(e)&&['pickup','return'].includes(e.kind);
  const account=String(document.currentScript?.dataset?.popupAccount||'').trim().toLowerCase();
  const dismissStore=account?`eaglenest:phone-request-dismiss:v1:${account}`:'';
  const dismissTTL=48*60*60*1000, dismissLimit=500;
  const dismissed=new Map();
  const legacyKey=e=>isLegacy(e)?JSON.stringify([String(e.osis||''),e.kind,String(e.requested_at||'')]):'';
  function readDismissed(){
    const now=Date.now();
    if(dismissStore)try{
      const saved=JSON.parse(localStorage.getItem(dismissStore)||'[]');
      if(Array.isArray(saved))for(const entry of saved){
        if(Array.isArray(entry)&&typeof entry[0]==='string'&&Number.isFinite(entry[1])&&entry[1]>now&&entry[1]<=now+dismissTTL)dismissed.set(entry[0],Math.max(dismissed.get(entry[0])||0,entry[1]));
      }
    }catch{}
    for(const [key,until] of dismissed)if(until<=now)dismissed.delete(key);
    const recent=[...dismissed].sort((a,b)=>b[1]-a[1]).slice(0,dismissLimit);
    dismissed.clear();for(const entry of recent)dismissed.set(...entry);
  }
  function dismissTeacherNotification(e){
    if(!isLegacy(e))return;
    readDismissed();dismissed.set(legacyKey(e),Date.now()+dismissTTL);readDismissed();
    if(dismissStore)try{localStorage.setItem(dismissStore,JSON.stringify([...dismissed]));}catch{}
    render();
  }
  window.addEventListener('storage',e=>{if(dismissStore&&e.key===dismissStore&&!stopped)render();});
  const clock=iso=>{const d=new Date(iso);return Number.isFinite(d.getTime())?d.toLocaleTimeString('en-US',{timeZone:'America/New_York',hour:'numeric',minute:'2-digit'}):'';};
  const el=(tag,txt,cls)=>{const n=document.createElement(tag);if(txt!=null)n.textContent=txt;if(cls)n.className=cls;return n;};
  let timer=null,stopped=true,sequence=0,root=null,events=[],stale=true,working=new Set(),errors=new Map();
  function headers(json=false){const h=new Headers();let sid=window.EAGLENEST_AUTH?.getSid?.();try{if(!sid)for(const k of keys){sid=sessionStorage.getItem(k)||localStorage.getItem(k);if(sid)break;}}catch{}if(sid)h.set('x-admin-session',sid);if(json)h.set('content-type','application/json');return h;}
  function mount(){if(root)return root;const style=el('style');style.textContent=`
    #eaglenestOfficeArrivalPopups{position:fixed;z-index:2147483643;right:18px;bottom:18px;width:min(390px,calc(100vw - 36px));max-height:min(75vh,720px);overflow:auto;overscroll-behavior:contain;display:flex;flex-direction:column;gap:10px;pointer-events:auto;color-scheme:dark;scrollbar-width:thin}
    #eaglenestOfficeArrivalPopups:empty{display:none}.enOfficeAlert{padding:14px;border:1px solid #b7791f;border-radius:15px;background:#111827;color:#f1f5f9;box-shadow:0 8px 25px #0005;flex:none;font:inherit}.enOfficeAlert[data-kind=return],.enOfficeAlert[data-kind=general]{border-color:#60a5fa}.enOfficeAlert[data-kind=general]{padding:11px}.enOfficeAlert h3{font-size:18px;margin:5px 0;color:inherit}.enOfficeAlert p{margin:5px 0;font-size:13px;color:inherit}.enOfficeAlert .enEyebrow{font-size:11px;letter-spacing:.07em;text-transform:uppercase;font-weight:800;color:#fbbf24}.enOfficeAlert[data-kind=return] .enEyebrow,.enOfficeAlert[data-kind=general] .enEyebrow{color:#93c5fd}.enOfficeAlert .enLocker{white-space:pre-line;overflow-wrap:anywhere;font-size:19px;font-weight:800;background:#1e293b;border-radius:8px;padding:8px;margin:8px 0}.enOfficeAlert button{width:100%;padding:9px 10px;border:1px solid #94a3b8;border-radius:8px;background:transparent;color:inherit;font:inherit;font-weight:700;cursor:pointer;margin-top:7px;text-align:center}.enOfficeAlert button.enPrimary{background:#166534;border-color:#22c55e;color:white}.enOfficeAlert button:disabled{opacity:.55;cursor:not-allowed}.enOfficeAlert .enError{color:#fda4af}.enOfficeAlert a{color:#93c5fd;font-size:12px}.enOfficeAlert .enMuted{opacity:.8;font-size:12px}
    :root[data-theme=light] .enOfficeAlert{background:#fff;color:#0f172a;box-shadow:0 8px 25px #0f172a25;color-scheme:light}:root[data-theme=light] .enOfficeAlert .enLocker{background:#f1f5f9}:root[data-theme=light] .enOfficeAlert .enEyebrow{color:#92400e}:root[data-theme=light] .enOfficeAlert[data-kind=return] .enEyebrow,:root[data-theme=light] .enOfficeAlert[data-kind=general] .enEyebrow,:root[data-theme=light] .enOfficeAlert a{color:#1d4ed8}:root[data-theme=light] .enOfficeAlert .enError{color:#b91c1c}
    @media(max-width:600px){#eaglenestOfficeArrivalPopups{right:10px;bottom:10px;width:calc(100vw - 20px)}}`;
    document.head.append(style);root=el('section');root.id='eaglenestOfficeArrivalPopups';root.setAttribute('aria-label','Main Office notifications');document.body.append(root);return root;}
  // EAGLENEST_PURPLE_LOCKER_POPUP_V1 — effective location and original assignment are distinct.
  function locker(e){
    if(e.locker_known===false)return 'Locker information unavailable';
    const clean=v=>String(v??'').trim();
    const c=clean(e.locker_color_effective??e.locker_color),n=clean(e.locker_number_effective??e.locker_number);
    const originalColor=clean(e.locker_color_original??e.locker_color),originalNumber=clean(e.locker_number_original??e.locker_number);
    const label=(color,number)=>[color,number?`#${number}`:''].filter(Boolean).join(' ');
    // Older teacher-request events have raw and effective fields but no Regents Prep flag.
    const prep=e.regents_prep===true||(e.regents_prep==null&&c.toLowerCase()==='purple'&&!n&&!!(originalNumber||(originalColor&&originalColor.toLowerCase()!=='purple')));
    if(prep)return `${label(c,n)||'Purple'} · Regents Prep\nOriginal locker: ${label(originalColor,originalNumber)||'Unassigned'}`;
    return label(c,n)||'Locker unassigned';
  }
  function link(e,arrived){const a=el('a',arrived?'Open Main Office Dashboard':'Open Phone Pass');const u=new URL(arrived?'./main_office.html':'./phone_pass.html',location.href);if(arrived)u.searchParams.set('office',e.office_id);a.href=u.toString();return a;}
  function button(card,e,label,outcome,primary=false){const b=el('button',label,primary?'enPrimary':'');b.type='button';b.disabled=stale||working.has(taskKey(e));b.onclick=()=>act(e,outcome);card.append(b);}
  function render(){if(stopped)return;const r=mount(),focus=document.activeElement,focused=focus?.dataset?.actionKey,scroll=r.scrollTop;const frag=document.createDocumentFragment();
    readDismissed();
    const legacy=events.filter(e=>isLegacy(e)&&!dismissed.has(legacyKey(e)));const ordered=[...events.filter(isTask),...events.filter(isGeneral),...(/\/phone_pass\.html$/i.test(location.pathname)?[]:legacy.slice(0,1))];
    for(const e of ordered){const card=el('article',null,'enOfficeAlert');card.dataset.kind=e.kind;const general=isGeneral(e),task=isTask(e),ret=e.kind==='return';
      card.append(el('div',general?'Main Office · New arrival':`Main Office · Phone ${ret?'return':'pickup'}`, 'enEyebrow'),el('h3',e.name||'Student'));
      if(general){card.append(el('p',[e.grade?`Grade ${e.grade}`:'','General check-in',clock(e.arrived_at)].filter(Boolean).join(' · ')),el('p','Student is in the Main Office waiting.'),el('p','No action required','enMuted'));}
      else if(task){const k=taskKey(e);card.append(el('p',`Arrived ${clock(e.arrived_at)||'—'}${e.date?' · '+e.date:''}`,'enMuted'),el('div',locker(e),'enLocker'));
        if(e.phone_note)card.append(el('p',e.phone_note));
        if(e.review){card.append(el('p',e.reason==='prior_day'?'Unresolved alert from a previous day.':e.reason==='student_left'?'Student is no longer in this visit.': 'Phone or visit state has changed. Verify what happened before closing.'),el('p','Acknowledging will not change phone custody or student location.','enMuted'));button(card,e,'Reviewed — close alert','acknowledge');}
        else{card.append(el('p',e.flow==='free_pickup'?'Daily Free Pass · Eligible for pickup':e.flow==='pickup'?'Teacher-requested pickup':e.flow==='return'?'Phone currently in student’s possession':'No eligible pickup — do not hand over phone.'));
          if(['pickup','free_pickup','return'].includes(e.flow))button(card,e,ret?'Student returned phone':'Student picked up phone','confirm',true);
          button(card,e,ret?'Left without returning phone':'Left without phone','left');}
        if(stale)card.append(el('p','Connection unavailable — actions paused until refreshed.','enError'));
        if(errors.has(k))card.append(el('p',errors.get(k),'enError'));card.append(link(e,true));
        for(const b of card.querySelectorAll('button'))b.dataset.actionKey=k+':'+b.textContent;
      }else{card.append(el('p',ret?'Teacher sent student to return their phone.':'Teacher sent student to pick up their phone.'),el('div',locker(e),'enLocker'));if(e.phone_note)card.append(el('p',e.phone_note));if(legacy.length>1)card.append(el('p',`${legacy.length-1} other pending teacher requests`,'enMuted'));card.append(link(e,false));const dismiss=el('button','Dismiss notification');dismiss.type='button';dismiss.dataset.actionKey='dismiss:'+legacyKey(e);dismiss.onclick=()=>dismissTeacherNotification(e);card.append(dismiss);}
      frag.append(card);
    }
    r.replaceChildren(frag);r.scrollTop=scroll;if(focused){for(const b of r.querySelectorAll('button'))if(b.dataset.actionKey===focused){b.focus({preventScroll:true});break;}}
  }
  async function act(e,outcome){const k=taskKey(e);if(stopped||stale||working.has(k))return;const text=outcome==='confirm'?(e.kind==='return'?'Confirm the student physically returned their phone and left the office?':'Confirm the student physically picked up their phone and left the office?'):outcome==='left'?'Confirm the student left without completing the phone handoff? Phone custody will not change.':'Close this alert after reviewing what happened? Phone custody and physical location will not change.';if(!window.confirm(text+' Any active staff pull remains in effect.'))return;
    working.add(k);errors.delete(k);render();try{const response=await fetch(new URL('/admin/phone_pass/office_popup_action',base),{method:'POST',headers:headers(true),credentials:'include',cache:'no-store',body:JSON.stringify({office_id:e.office_id,visit_id:e.visit_id,date:e.date,osis:e.osis,outcome,flow:e.flow,version:e.version})});const data=await response.json().catch(()=>null);if(!response.ok||!data?.ok)throw Error(data?.error||`HTTP ${response.status}`);events=events.filter(x=>!(isTask(x)&&taskKey(x)===k));sequence++;window.dispatchEvent(new Event('eaglenest-office-popup-resolved'));}catch(err){errors.set(k,`${err.message} — refresh and verify before retrying.`);}finally{working.delete(k);render();await poll();}}
  async function poll(){if(stopped)return;const seq=++sequence;try{const r=await fetch(new URL('/admin/phone_pass/pickup_popup',base),{method:'GET',headers:headers(),credentials:'include',cache:'no-store'});const data=await r.json().catch(()=>null);if(stopped||seq!==sequence)return;if(r.status===401||r.status===403||data?.enabled===false){stop();return;}if(!r.ok||!data?.ok)throw Error('feed unavailable');const next=Array.isArray(data.events)?data.events:[];stale=data.office_arrivals_unavailable===true;events=stale?[...events.filter(isTask),...next.filter(e=>!isTask(e)&&!isGeneral(e))]:next;const current=new Set(events.filter(isTask).map(taskKey));for(const k of errors.keys())if(!current.has(k))errors.delete(k);render();}catch{if(!stopped&&seq===sequence){stale=true;events=events.filter(isTask);render();}}}
  function start(){stopped=false;clearInterval(timer);poll();timer=setInterval(()=>{if(!document.hidden)poll();},5000);}
  function stop(){stopped=true;sequence++;clearInterval(timer);timer=null;events=[];errors.clear();root?.replaceChildren();}
  window.EagleNESTPhonePickupPopup={start,stop,refresh:poll};document.addEventListener('visibilitychange',()=>{if(!document.hidden&&!stopped)poll();});window.addEventListener('pagehide',stop,{once:true});start();
})();

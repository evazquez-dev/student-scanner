// EAGLENEST_OFFICES_PHASE1_3 — shared staff-only controls for both office surfaces.
(()=>{'use strict';
const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n;};
function pullLabel(p){return p?.kind==='pull'?(p.mine?'Pulled by you':`Pulled by ${p.title||p.owner||'another staff member'}${p.title&&p.owner?' · '+p.owner:''}`):p?.kind==='other_hold'?'Another hold is active':'';}
function studentLink(v){const a=el('a','Student Lookup');const u=new URL('./student_view.html',location.href);u.searchParams.set('osis',v.osis);u.searchParams.set('name',v.name||'');a.href=u.toString();a.target='_blank';a.rel='noopener';return a;}
function append(row,v,{active,canManage,canPull,checkout,performPull,checkoutLabel='Check out'}){ // EAGLENEST_OFFICE_DEPARTURE_V24
  const p=v.pull,label=pullLabel(p);if(active&&label)row.append(el('div',label,'muted op-muted'));
  row.append(studentLink(v));
  if(!active||!canManage)return;
  const add=(label,fn)=>{const b=el('button',label);b.type='button';b.onclick=fn;row.append(b);};
  add(checkoutLabel,()=>{if(p?.kind==='pull'&&!confirm('Check out physically? The Staff Pull will remain active.'))return;checkout();});
  if(!canPull||!p)return;
  if(p.kind==='none')add('Claim for pull',()=>performPull('claim',v));
  if(p.kind==='pull'&&p.mine){add('Release pull',()=>performPull('release',v));add('Release & check out',()=>performPull('release_checkout',v));}
}
function payload(action,v,officeId){return {office_id:officeId,action,osis:v.osis,expected_visit_id:v.id,expected_held_by_since:v.pull?.since||''};}
function message(action){return action==='claim'?'Staff Pull confirmed.':action==='release'?'Staff Pull released; office location unchanged.':'Staff Pull released and office checkout confirmed.';}
window.EAGLENEST_OFFICE_STAFF_ACTIONS=Object.freeze({append,payload,message});
})();

// EAGLENEST_STAFF_FIDELITY_COLLECTION_HEALTH_V1 — read-only super-admin aggregate view.
(()=>{'use strict';const $=id=>document.getElementById(id);let context,sequence=0;
const el=(t,text,cls)=>{const n=document.createElement(t);if(text!=null)n.textContent=String(text);if(cls)n.className=cls;return n;};
const DIAG_LABEL={observed:'Observed within window',older:'Older observation (outside window)',none_found:'No stored observation found',source_unavailable:'Source unavailable',read_failed:'Diagnostic read failed',planned:'Planned'};
const CONFIG_LABEL={enabled:'Configuration enabled',disabled:'Configuration disabled',requires_live_mode:'Enabled, requires live mode',not_flag_controlled:'Not flag-controlled',unknown:'Configuration unknown'};
const fmtAge=s=>{if(s==null)return '—';const d=Math.floor(s/86400);if(d>=1)return d+'d ago';const h=Math.floor(s/3600);if(h>=1)return h+'h ago';return Math.max(0,Math.floor(s/60))+'m ago';};
const fmtTime=v=>v?new Date(v).toLocaleString():'—';
const stateChip=(prefix,value)=>el('span',`${prefix}: ${value}`,'ch-chip ch-state-'+value);
function table(head,rows){const t=el('table'),h=el('thead'),hr=el('tr');head.forEach(x=>hr.append(el('th',x)));h.append(hr);t.append(h);const b=el('tbody');for(const r of rows){const tr=el('tr');r.forEach(x=>tr.append(el('td',x==null?'—':String(x))));b.append(tr);}t.append(b);return t;}
function card(item){const c=el('article',null,'ch-card');const head=el('header');head.append(el('h3',item.label),el('span',item.group,'ch-muted'));c.append(head);
 const chips=el('div',null,'ch-chips');chips.append(stateChip('Evidence',item.diagnostic.state),stateChip('Config',item.config.state));c.append(chips);
 const facts=el('div',null,'ch-facts');
 const addFact=(label,value)=>{const f=el('div',null,'ch-fact');f.append(el('b',label+' '),el('span',value));facts.append(f);};
 addFact('Latest observation',fmtTime(item.latest?.observed_at_iso));
 addFact('Observation age',fmtAge(item.latest?.age_seconds));
 addFact('Window observations',item.window?.observation_count==null?'—':String(item.window.observation_count));
 const sf=item.latest?.source_freshness;addFact('Source freshness',sf?`${sf.kind} · ${fmtTime(sf.at_iso)}${sf.age_days==null?'':` (${sf.age_days}d)`}`:'Not available');
 addFact('Collection trigger',item.trigger||'—');
 addFact('Attempt history',item.attempt_history||'unknown');
 addFact('Config basis',item.config?.basis||'—');
 c.append(facts);
 const d=el('details');d.append(el('summary','Aggregate diagnostics'));
 d.append(table(['Aggregate','Value'],Object.entries(item.aggregates||{}).map(([k,v])=>[k,v])));
 d.append(el('p','Observation counts and ages use the actual observation/publication time. A window count of zero means no observation was stored in the last 30 days; it is not evidence that no observation has ever been stored.','ch-limited'));
 if(item.limitations?.length)d.append(el('p','Limitations: '+item.limitations.join(', '),'ch-limited'));
 c.append(d);return c;}
function render(data){const s=data.summary||{},ds=s.diagnostic_states||{},cs=s.config_states||{};
 const grid=$('chSummary');grid.replaceChildren();
 const metrics=[['Implemented',s.implemented],['Planned',s.planned],['Observed',ds.observed],['Older',ds.older],['No observation',ds.none_found],['Unavailable',ds.source_unavailable],['Read failed',ds.read_failed]];
 for(const [label,value] of metrics){const m=el('div',null,'ch-metric');m.append(el('strong',value==null?'—':String(value)),el('span',label));grid.append(m);}
 const cfg=el('p','Config states — '+Object.entries(cs).map(([k,v])=>`${k}: ${v}`).join(' · '),'ch-muted');grid.after(cfg);
 $('chGenerated').textContent='Generated '+fmtTime(data.generated_at_iso)+' · contract v'+data.contract_version;
 const impl=$('chImplemented');impl.replaceChildren();
 const planned=$('chPlanned');planned.replaceChildren();
 for(const item of data.collectors||[]){if(item.schema_kind==='planned')planned.append(card(item));else impl.append(card(item));}
 if(!impl.childNodes.length)impl.append(el('p','No implemented collectors reported.','ch-muted'));
 if(!planned.childNodes.length)planned.append(el('p','No planned collectors reported.','ch-muted'));}
async function load(){const seq=++sequence;$('chRefresh').disabled=true;$('chMessage').textContent='Loading collection health…';
 try{const r=await context.adminFetch('/admin/staff_fidelity/collection_health');const j=await r.json().catch(()=>({}));if(seq!==sequence)return;
  if(!r.ok||!j.ok){$('chApp').hidden=true;const msg={collection_health_disabled:'This dashboard is not activated.',live_history_unavailable_in_practice:'Not available in Practice Mode.',system_mode_unknown:'System mode is not recognized; this dashboard is unavailable.',system_mode_store_missing:'System mode configuration is unavailable.',system_mode_check_failed:'System mode configuration could not be checked.',view_as_read_only:'Read-only while viewing as another user.',super_admin_required:'System administrator sign-in required.',forbidden:'System administrator sign-in required.'}[j.error]||('Unable to load collection health ('+(j.error||('HTTP '+r.status))+').');$('chMessage').textContent=msg;return;}
  $('chApp').hidden=false;render(j);$('chMessage').textContent='Collection health loaded. No operational data was modified.';
 }catch(e){if(seq!==sequence)return;$('chApp').hidden=true;$('chMessage').textContent='Unable to load collection health: '+e.message;}
 finally{if(seq===sequence)$('chRefresh').disabled=false;}}
async function boot(){for(let i=0;i<80;i++){context=window.EAGLENEST_GLOBAL_SEARCH_CONTEXT;if(context)break;await new Promise(r=>setTimeout(r,250));}
 const a=context?.access;if(!context||a?.role!=='super_admin'||a?.can?.super_admin!==true||a?.view_as?.active||a?.view_as?.read_only||new URLSearchParams(location.search).get('demo')==='1'){$('chMessage').textContent='System administrator sign-in required. Exit View as Teacher or Demo Mode.';return;}
 $('chRefresh').onclick=()=>load();await load();}boot();})();

/* EAGLENEST_CREDIT_MILESTONES_V1 — presentation only; never awards credits. */
(()=>{
 'use strict';
 const milestones=Object.freeze([11,22,33,44]);
 const amount=v=>v==null||String(v).trim()===''||!Number.isFinite(Number(v))||Number(v)<0?null:Number(v);
 const fmt=v=>v==null?'—':new Intl.NumberFormat('en-US',{maximumFractionDigits:2}).format(v);
 const round=v=>Math.round(v*1e6)/1e6;
 function model(credit={},projection={},grade){
  const g=Number(grade),target=Number.isInteger(g)&&g>=9&&g<=12?milestones[g-9]:null;
  const official=amount(credit.official_total),career=amount(credit.required_total)??44;
  const finalized=projection.finalized===true;
  const additional=!finalized&&projection.available===true?amount(projection.totals?.on_track):null;
  const forecast=official!=null&&additional!=null?round(official+additional):null;
  const review=projection.review===true||(amount(projection.totals?.unknown)??0)>0||Number(credit.missing_records||0)>0;
  const known=finalized?official:forecast;
  const gap=target!=null&&known!=null?Math.max(0,round(target-known)):null;
  let label='Grade milestone unavailable',tone='neutral';
  if(target!=null){
   if(official==null){label='Official credits unavailable';tone='pending';}
   else if(official>=target){label='Grade milestone already earned';tone='good';}
   else if(known==null){label='Year-end forecast unavailable';tone='pending';}
   else if(gap===0){label=finalized?'Grade milestone earned':review?'Known forecast meets milestone · review':'Projected to meet grade milestone';tone=review&&!finalized?'pending':'good';}
   else{label=`${fmt(gap)} ${gap===1?'credit':'credits'} ${finalized?'below':review?'known forecast gap to':'to'} grade milestone${review?' · review':''}`;tone=review?'pending':'risk';}
  }
  return {grade:target==null?null:g,target,start:target==null?null:target-11,official,additional,forecast,career,finalized,review,gap,label,tone};
 }
 function node(tag,text,cls){const e=document.createElement(tag);if(text!=null)e.textContent=text;if(cls)e.className=cls;return e;}
 function bar(m){
  const scale=44,track=node('div',null,'en-credit-milestone-track');
  const pct=v=>100*Math.max(0,Math.min(scale,v))/scale;
  const earned=pct(m.official??0),projected=pct(m.forecast??m.official??0);
  const a=node('span',null,'en-credit-milestone-earned');a.style.width=earned+'%';
  const b=node('span',null,'en-credit-milestone-projected');b.style.left=earned+'%';b.style.width=Math.max(0,projected-earned)+'%';track.append(a,b);
  for(const value of milestones){const line=node('span',null,'en-credit-milestone-line'+(value===m.target?' is-target':''));line.style.left=pct(value)+'%';track.append(line);}
  const labels=node('div',null,'en-credit-milestone-labels');
  for(const value of milestones){const l=node('span',String(value),value===m.target?'is-target':'');l.style.left=pct(value)+'%';labels.append(l);}
  const holder=node('div',null,'en-credit-milestone-graph');holder.setAttribute('role','img');holder.setAttribute('aria-label',`Official earned ${fmt(m.official)} credits; ${m.forecast==null?'year-end forecast unavailable':`projected year-end ${fmt(m.forecast)} credits`}; ${m.target==null?'grade milestone unavailable':`grade ${m.grade} milestone ${m.target} credits`}; planning milestones 11, 22, 33, 44.`);holder.append(track,labels);return holder;
 }
 function render(credit,projection,grade,expanded=false){
  const m=model(credit,projection,grade),root=node('div',null,'en-credit-milestone'+(expanded?' is-expanded':''));
  root.append(node('strong',m.target==null?'Credit progress':`Grade ${m.grade} goal: ${m.target} credits`,'en-credit-milestone-title'));
  const main=m.finalized?`${fmt(m.official)} earned`:m.forecast!=null?`${fmt(m.forecast)} projected by year end`:`${fmt(m.official)} earned`;
  root.append(node('div',main,'en-credit-milestone-main'));
  if(m.target!=null)root.append(node('span',m.label,'en-credit-milestone-status ca-chip ca-tone-'+m.tone));
  root.append(bar(m));
  const amounts=node('div',null,'en-credit-milestone-legend');
  amounts.append(node('span',`${fmt(m.official)} official earned`,'is-earned'));
  if(m.additional!=null)amounts.append(node('span',`+${fmt(m.additional)} projected additional`,'is-projected'));
  else if(!m.finalized)amounts.append(node('span','Forecast unavailable'));
  root.append(amounts,node('div',`${fmt(m.official)} / ${fmt(m.career)} official career credits`,'en-credit-milestone-career'));
  if(expanded){if(m.target!=null)root.append(node('div',`Start-of-year benchmark: ${m.start} · End-of-year milestone: ${m.target}`,'en-credit-milestone-career'));root.append(node('p','Milestones are even-paced planning benchmarks, not annual graduation requirements. Current-year projections are not earned credits. Career credit gaps and subject/exam requirements remain separate.','ca-muted'));}
  return root;
 }
 globalThis.EagleNESTCreditMilestones=Object.freeze({model,render});
})();

// EAGLENEST_COURSE_ATTENDANCE_UI_V2 — shared, no global fetch/session changes.
(() => {
  if(window.EagleNESTCourseAttendance)return;
  const esc=v=>String(v??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;');
  const labels={present:'Present',late:'Late',absent:'Absent',excused:'Excused',excused_late:'Excused late',iss:'ISS',oss:'OSS',review:'Needs review',unrecorded:'Unrecorded',unverified:'Unverified'};
  const status=s=>labels[s]||String(s||'Unknown').replaceAll('_',' ');
  const pct=n=>n==null?'—':`${Number(n).toFixed(1)}%`;
  const clock=iso=>iso&&Number.isFinite(Date.parse(iso))?new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',hour:'numeric',minute:'2-digit'}).format(new Date(iso)):'—';
  const date=d=>String(d||'—');
  function coverageLabel(c){const v=c.coverage_v2;if(!v)return '';const n=Number(v.reconstructed_sessions||0),r=Number(v.resolved_sessions||0),legacy=Number(v.legacy_sessions||0),issues=Number(v.section_issues||0);return ` · PS ${r}/${n} resolved${legacy?' · '+legacy+' v1 fallback':''}${issues?' · '+issues+' mapping issues':''}${v.global_unimported_school_days?' · partial year':''}`;}
  function courseCoverage(c){const v=c.coverage_v2;if(!v)return '';return `<div class="muted small" style="margin:5px 0 8px">PowerSchool reconstructed records: ${Number(v.resolved_sessions||0)} of ${Number(v.reconstructed_sessions||0)} resolved (${esc(pct(v.record_coverage_pct))}). ${Number(v.review_sessions||0)} review/unrecorded; ${Number(v.legacy_sessions||0)} v1 fallback; ${Number(v.section_issues||0)} section issue(s). ${v.global_unimported_school_days?`${Number(v.global_unimported_school_days)} known school day(s) not yet imported. `:''}Record coverage is not proof that the original historical meeting pattern was unchanged. My Courses includes current section owners where historical staff mapping is unavailable.</div>`;}

  const badge=(s)=>`<span class="meetingPeriodChip ${s==='present'?'pass':s==='late'||s==='absent'?'fail':s==='review'||s==='unrecorded'?'missing':'neutral'}">${esc(status(s))}</span>`;
  function mount(host,{load,initialPreset='marking_period',auto=true}={}){
    if(!host||typeof load!=='function')return;
    const token={};host.__courseAttendanceToken=token;
    host.innerHTML=`<div class="courseAttendanceControls" style="display:flex;gap:8px;flex-wrap:wrap;align-items:end;margin:10px 0"><label>Attendance window <select data-ca-window><option value="marking_period">Current quarter</option><option value="q1">Q1</option><option value="q2">Q2</option><option value="q3">Q3</option><option value="q4">Q4</option><option value="ytd">School year to date</option><option value="custom">Custom dates</option></select></label><span data-ca-custom hidden><label>From <input type="date" data-ca-start></label> <label>Through <input type="date" data-ca-end></label></span><button type="button" class="btn" data-ca-load>Load attendance</button></div><div data-ca-msg class="muted small" role="status"></div><div data-ca-filters hidden style="display:flex;gap:12px;flex-wrap:wrap;margin:8px 0"><label><input type="checkbox" data-ca-mine> My courses only</label><label>Sessions <select data-ca-status><option value="all">All</option><option value="late">Late</option><option value="absent">Absent</option><option value="excused_late">Excused late</option><option value="excused">Excused</option><option value="present">Present</option><option value="review">Needs review</option><option value="unrecorded">Unrecorded</option><option value="unverified">Unverified mapping</option></select></label></div><div data-ca-output></div>`;
    const q=s=>host.querySelector(s),w=q('[data-ca-window]'),custom=q('[data-ca-custom]'),msg=q('[data-ca-msg]'),out=q('[data-ca-output]'),filters=q('[data-ca-filters]'),mine=q('[data-ca-mine]'),sf=q('[data-ca-status]');
    w.value=initialPreset;if(!w.value)w.value='marking_period';let seq=0,data=null;
    function alive(n){return host.isConnected&&host.__courseAttendanceToken===token&&seq===n}
    function sessionRow(s){const explanation=[`Official: ${status(s.official_status)} (${s.official_source||'no official source'})`,...(s.ps_section_id?[`PowerSchool SectionID ${s.ps_section_id} · CCID ${s.official_ccid} · period ID ${s.ps_period_id}`,`Enrollment ${s.date_enrolled} through (exclusive) ${s.date_left}`,`PowerSchool bell ${s.ps_start}–${s.ps_end} · displayed bell ${s.operational_bell_source||'unavailable'}`,`Room source: ${s.room_source||'unavailable'}`,`Historical pattern reconstructed from PowerSchool section meetings; last read ${s.source_read_at_iso||'—'}`]:s.historical_source==='eaglenest_v1_fallback'?['V1 dated fallback; PowerSchool v2 day not imported']:[]),`Teacher: ${status(s.teacher_status)}${s.teacher_recorded_at_iso?' at '+clock(s.teacher_recorded_at_iso):''}`,`First accepted scan: ${clock(s.first_checkin_at_iso)} (${s.scan_count||0} accepted scan(s))`,...(s.flags||[]).map(f=>String(f).replaceAll('_',' '))];return `<tr><td>${esc(date(s.school_date))}</td><td>${esc(s.period_local)} · ${esc(s.room||"—")}</td><td>${esc(s.start||'—')}–${esc(s.end||'—')}${s.operational_bell_source==='powerschool_bell_only'?' <small>(PS)</small>':''}</td><td>${esc(clock(s.arrival_at_iso))}${!s.arrival_at_iso&&s.first_checkin_at_iso?' <small>(later check-in only)</small>':''}</td><td>${badge(s.status)}${!s.mapping_verified?' <small>Unverified section</small>':''}</td><td>${s.scan_late_minutes==null?'—':esc(s.scan_late_minutes)+' min'}</td><td><details><summary>Evidence</summary>${explanation.map(x=>`<div>${esc(x)}</div>`).join('')}</details></td></tr>`}
    function render(){if(!data)return;const expanded=new Set([...out.querySelectorAll('details[data-ca-id][open]')].map(x=>x.dataset.caId));const selected=sf.value;
      const courses=(data.courses||[]).filter(c=>!mine.checked||c.mine);
      out.innerHTML=courses.map(c=>{const t=c.totals||{},sessions=(c.sessions||[]).filter(s=>selected==='all'||(selected==='unverified'?!s.mapping_verified:s.status===selected));const weeks=c.weekly_tardies||[],max=Math.max(1,...weeks.map(x=>Number(x.late)||0));const trend=weeks.length?`<div aria-label="Weekly tardies">${weeks.map(x=>`<div style="display:flex;align-items:center;gap:8px;margin:3px 0"><span style="min-width:90px">${esc(x.week)}</span><span style="height:9px;background:#b7791f;width:${Math.max(0,Math.min(100,Number(x.late)/max*55))}%;border-radius:4px"></span><span>${Number(x.late)}${x.eligible==null?'':` / ${Number(x.eligible)} recorded`}</span></div>`).join('')}</div>`:'<p class="muted small">No verified unexcused tardies in this window.</p>';
      return `<details class="historySnapshot" data-ca-id="${esc(c.id)}" ${expanded.has(c.id)?'open':''}><summary><strong>${esc(c.course)}</strong> · ${esc(c.section_code||'Section unverified')}${c.mine?' · My course':''} · ${esc(pct(c.attendance_pct))} attendance · ${Number(t.late||0)} tardies · ${Number(t.absent||0)} absences${c.mapping_verified?'':' · Not counted'}${esc(coverageLabel(c))}</summary><div style="padding:8px 0"><div class="muted small">${esc((c.teachers||[]).join(', ')||'Teacher mapping unavailable')} · ${Number(c.scheduled_sessions||0)} reconstructed / fallback sessions</div>${courseCoverage(c)}<div class="detailKpis" style="display:flex;flex-wrap:wrap;gap:8px;margin:8px 0">${[['Present',t.present],['Late',t.late],['Absent',t.absent],['Excused',t.excused],['Excused late',t.excused_late],['ISS',t.iss],['OSS',t.oss],['Review',t.review],['Unrecorded',t.unrecorded],['Unverified',t.unverified]].map(([l,n])=>`<span class="pill">${esc(l)}: ${Number(n||0)}</span>`).join('')}</div><p class="small">${esc(pct(c.tardy_pct))} tardy rate · ${Number(c.last_five_tardies||0)} tardies in last five displayed meetings · ${Number(c.known_late_minutes||0)} known late minutes (${Number(c.known_late_sessions||0)}/${Number(t.late||0)} tardies measured) · Average ${c.avg_late_minutes==null?'—':Number(c.avg_late_minutes).toFixed(1)+' min'}</p><h4>Weekly tardies</h4>${trend}<div style="overflow-x:auto"><table><thead><tr><th>Date</th><th>Period / Room</th><th>Bell</th><th>First arrival scan</th><th>Status</th><th>Scan lateness</th><th>Evidence</th></tr></thead><tbody>${sessions.map(sessionRow).join('')}</tbody></table>${sessions.length?'':'<p class="muted">No sessions match the filter.</p>'}</div></div></details>`}).join('')||'<p class="muted">No courses match the filter or available dated evidence.</p>';
      const unmapped=data.unmapped_official_periods||[];if(unmapped.length&&!mine.checked)out.innerHTML+=`<details class="historySnapshot"><summary>${unmapped.length} official periods without reliable course matching (not counted)</summary><div style="overflow-x:auto"><table><thead><tr><th>Date</th><th>Period</th><th>Official status</th><th>Reason</th></tr></thead><tbody>${unmapped.map(s=>`<tr><td>${esc(s.school_date)}</td><td>${esc(s.period_local)}</td><td>${badge(s.official_status)}</td><td>${esc(String(s.reason).replaceAll('_',' '))}${s.ps_section_code?` · ${esc(s.ps_section_code)}`:''}${s.ccid?` · CCID ${esc(s.ccid)}`:''}</td></tr>`).join('')}</tbody></table></div></details>`;
    }
    async function refresh(){const n=++seq,preset=w.value;const start=q('[data-ca-start]').value,end=q('[data-ca-end]').value;data=null;out.replaceChildren();filters.hidden=true;if(preset==='custom'&&(!start||!end||start>end)){msg.textContent='Choose a valid date range.';return}msg.textContent='Loading historical course attendance…';try{const res=await load({preset,start,end});if(!alive(n))return;if(!res?.ok)throw Error(res?.error||'Course attendance unavailable');data=res;const c=data.coverage||{};const notes=[['missing_day_context','days without historical schedules'],['unverified_day_context','days with unverified schedules'],['missing_staffing','days without dated teacher mapping'],['missing_meeting_import','days without completed official meeting import'],['unverified_membership','days with unverified enrollment'],['no_schedule','days with no instructional schedule']].filter(([k])=>(c[k]||[]).length).map(([k,l])=>`${c[k].length} ${l}`);msg.textContent=data.version===2?`${data.start||'—'} through ${data.end||'—'} · ${Number(c.ps_v2_imported_school_days||0)}/${Number(c.observed_school_days||0)} known school days imported from PowerSchool · ${Number(c.ps_v2_reconstructed_sessions||0)} PS sessions · ${Number(c.ps_v2_legacy_sessions||0)} v1 fallback · ${Number(c.ps_v2_student_pattern_issues||0)} missing section patterns · ${Number(c.ps_v2_student_explicit_orphans||0)} unmatched explicit records${(c.ps_v2_unidentified_explicit_days||[]).length?' · '+c.ps_v2_unidentified_explicit_days.length+' school day(s) with unidentified explicit records':''}${(c.ps_v2_student_no_row_dates||[]).length?' · '+c.ps_v2_student_no_row_dates.length+' instructional day(s) without a student row (may be outside enrollment)':''}${c.ps_v2_v1_evidence_unavailable?' · Dated v1 evidence unavailable':''}. Current section-meeting patterns applied to dated enrollments; historical pattern changes are not independently verified. Scanner/teacher evidence gaps: ${notes.join('; ')||'none reported'}. Attendance excludes excused, review and missing records.`:`${data.start||'—'} through ${data.end||'—'} · ${Number(c.observed_school_days||0)} known school days${notes.length?' · Coverage: '+notes.join('; '):''}. Attendance rate excludes excused, review and missing records; unknown historical dates cannot be counted.`;filters.hidden=false;render()}catch(e){if(alive(n)){msg.textContent=String(e?.message||e).includes('course_attendance_disabled')?'Course Attendance is not enabled yet.':`Course attendance unavailable: ${e?.message||e}`}}}
    w.addEventListener('change',()=>{custom.hidden=w.value!=='custom';if(w.value!=='custom')refresh();else{++seq;out.replaceChildren();filters.hidden=true;msg.textContent='Choose a date range and select Load attendance.'}});q('[data-ca-load]').addEventListener('click',refresh);mine.addEventListener('change',render);sf.addEventListener('change',render);if(auto)refresh();else msg.textContent='Choose a window and select Load attendance.';
  }
  window.EagleNESTCourseAttendance={mount};
})();

// EAGLENEST_GRADES_ATTENDANCE_HUB_V1
(() => {
  'use strict';
  const $=(id)=>document.getElementById(id);
  const state={tab:'overview',seq:0,studentOsis:'',studentTab:'grades',studentSeq:0,attendance:null,grades:null}; // EAGLENEST_STUDENT_MODAL_TERM_SWITCH_V1

  const tabs=[...document.querySelectorAll('[data-ga-tab]')];
  const overviewPanel=$('overviewPanel'),dailyPanel=$('dailyAttendancePanel'),meetingPanel=$('meetingAttendancePanel');
  const gradesStatusWrap=$('gradesStatusWrap'),gradesResultsCard=$('gradesResultsCard');
  const teacherKpis=$('teacherKpis'),adminKpis=$('adminKpis'),windowControls=$('attendanceWindowControls');
  const preset=$('attendanceWindowPreset'),customWrap=$('attendanceCustomDates'),customStart=$('attendanceStart'),customEnd=$('attendanceEnd'),windowResolved=$('attendanceWindowResolved');

  function api(){return window.EagleNESTGradesPage||null;}
  function esc(v){return String(v??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;')}
  function pct(v){return v!==null&&v!==undefined&&v!==''&&Number.isFinite(Number(v))?`${Number(v).toFixed(Number(v)%1?1:0)}%`:'—'}
  function niceDate(v){const s=String(v||'');if(!/^\d{4}-\d{2}-\d{2}$/.test(s))return s||'—';const d=new Date(`${s}T12:00:00`);return d.toLocaleDateString([],{month:'short',day:'numeric',year:'numeric'})}
  function qualityText(row){
    const q=row?.data_quality||{},parts=[];
    if(q.outside_coverage)parts.push('outside coverage');
    if((q.missing_daily_dates||[]).length)parts.push(`${q.missing_daily_dates.length} daily missing`);
    if((q.missing_meeting_dates||[]).length)parts.push(`${q.missing_meeting_dates.length} meeting missing`);
    if(Number(q.unknown_meeting_count||0))parts.push(`${q.unknown_meeting_count} unknown meetings`);
    return parts.length?parts.join(' · '):'Complete';
  }
  function gradeSignal(row){
    if(!row)return'<span class="muted">No grade rows</span>';
    if(Number(row.below_passing_count||0)>0)return`<span class="attentionTag">${Number(row.below_passing_count)} below ${esc(window.EagleNESTGradesPage?.passingScore?.()??70)}%</span>`;
    if(Number(row.missing_count||0)>0)return`<span class="missingTag">${Number(row.missing_count)} missing</span>`;
    return'<span class="okTag">On track</span>';
  }
  function dailySignal(row){
    if(!row)return'<span class="missingTag">No data</span>';
    const bits=[pct(row.daily?.percentage)];
    if(Number(row.daily?.absent_days||0))bits.push(`${Number(row.daily.absent_days)} absent`);
    if(Number(row.daily?.late_days||0))bits.push(`${Number(row.daily.late_days)} late`);
    return `<span class="${row.daily?.status==='NOT_MET'?'attentionTag':row.daily?.status==='PENDING_DATA'?'missingTag':'okTag'}">${esc(bits.join(' · '))}</span>`;
  }
  function meetingSignal(row){
    if(!row)return'<span class="missingTag">No data</span>';
    const bits=[`${pct(row.meeting?.percentage)} on time`];
    if(Number(row.meeting?.not_on_time_meetings||0))bits.push(`${Number(row.meeting.not_on_time_meetings)} not on time`);
    return `<span class="${row.meeting?.status==='NOT_MET'?'attentionTag':row.meeting?.status==='PENDING_DATA'?'missingTag':'okTag'}">${esc(bits.join(' · '))}</span>`;
  }

  function scopeParams(){
    const p=api()?.scopeParams?.();
    return p instanceof URLSearchParams?p:new URLSearchParams();
  }
  function attendanceParams(){
    const p=scopeParams();
    p.set('preset',preset?.value||'marking_period');
    if((preset?.value||'')==='custom'){
      if(customStart?.value)p.set('start',customStart.value);
      if(customEnd?.value)p.set('end',customEnd.value);
    }
    return p;
  }
  async function getJson(path,params){
    const u=new URL(path,document.querySelector('meta[name="api-base"]')?.content||location.origin);
    if(params)for(const [k,v] of params)u.searchParams.append(k,v);
    const r=await api().fetch(u);
    const j=await r.json().catch(()=>null);
    if(!r.ok||!j?.ok)throw new Error(j?.error||`HTTP ${r.status}`);
    return j;
  }
  function applyWindowMeta(data){
    const w=data?.window||{};
    if(windowResolved)windowResolved.textContent=w?.start&&w?.end
      ? `${w.label||'Attendance window'} · ${niceDate(w.start)} – ${niceDate(w.end)}${w.fallback?' · fallback range':''}`
      : 'Attendance window unavailable';
  }

  function applyVisibility(){
    const grades=state.tab==='grades';
    const admin=api()?.isAdminMode?.()===true;
    if(teacherKpis)teacherKpis.hidden=!grades||admin;
    if(adminKpis)adminKpis.hidden=!grades||!admin;
    if(gradesResultsCard)gradesResultsCard.hidden=!grades;
    if(gradesStatusWrap)gradesStatusWrap.hidden=!grades;
    if(windowControls)windowControls.hidden=grades;
    if(overviewPanel)overviewPanel.hidden=state.tab!=='overview';
    if(dailyPanel)dailyPanel.hidden=state.tab!=='daily';
    if(meetingPanel)meetingPanel.hidden=state.tab!=='meeting';
    tabs.forEach(btn=>{
      const active=btn.dataset.gaTab===state.tab;
      btn.classList.toggle('active',active);
      btn.setAttribute('aria-selected',active?'true':'false');
    });
  }
  function setTab(tab){
    if(!['overview','grades','daily','meeting'].includes(tab))return;
    state.tab=tab;
    applyVisibility();
    if(tab!=='grades')reload();
  }

  function renderOverview(att,grades){
    applyWindowMeta(att);
    const gradeBy=new Map((grades?.rows||[]).map(r=>[String(r.osis),r]));
    const attBy=new Map((att?.rows||[]).map(r=>[String(r.osis),r]));
    const osis=[...new Set([...gradeBy.keys(),...attBy.keys()])];
    const rows=osis.map(id=>({grade:gradeBy.get(id),att:attBy.get(id)})).sort((a,b)=>{
      const ga=String(a.att?.grade_level||a.grade?.grade_level||''),gb=String(b.att?.grade_level||b.grade?.grade_level||'');
      return ga.localeCompare(gb,undefined,{numeric:true})||String(a.att?.name||a.grade?.name||'').localeCompare(String(b.att?.name||b.grade?.name||''),undefined,{sensitivity:'base'});
    });
    $('overviewKpiStudents').textContent=String(rows.length);
    $('overviewKpiGrades').textContent=String((grades?.rows||[]).filter(r=>Number(r.below_passing_count||0)>0||Number(r.missing_count||0)>0).length);
    $('overviewKpiDaily').textContent=String(att?.summary?.daily_below_target_students||0);
    $('overviewKpiMeeting').textContent=String(att?.summary?.meeting_below_target_students||0);
    $('overviewMeta').textContent=`${rows.length} student(s) · Daily target ${Number(att?.settings?.daily_threshold_pct??90)}% · Meeting on-time target ${Number(att?.settings?.class_threshold_pct??90)}%`;
    if(!rows.length){$('overviewResults').innerHTML='<div class="empty">No students match this scope and filter.</div>';return;}
    $('overviewResults').innerHTML=`<table><thead><tr><th>Student</th><th>Grade</th><th>Grades</th><th>Daily Attendance</th><th>Meeting Attendance</th><th>Data</th></tr></thead><tbody>${rows.map(({grade,att})=>{
      const row=att||grade||{},name=att?.name||grade?.name||row.osis,level=att?.grade_level||grade?.grade_level||'—';
      return `<tr><td><button class="studentBtn gaStudent" data-osis="${esc(row.osis)}" data-student-tab="grades" type="button">${esc(name)}</button><div class="muted small mono">${esc(row.osis)}</div></td><td>${esc(level)}</td><td>${grades?.reporting_terms?.source_available===false?'<span class="missingTag">No '+esc(grades?.reporting_terms?.selected_term||'term')+' snapshot</span>':gradeSignal(grade)}</td><td>${dailySignal(att)}</td><td>${meetingSignal(att)}</td><td><span class="small muted">${esc(att?qualityText(att):'No attendance data')}</span></td></tr>`;
    }).join('')}</tbody></table>`;
    wireStudentButtons($('overviewResults'));
  }

  function renderDaily(data){
    state.attendance=data;applyWindowMeta(data);
    const s=data?.summary||{};
    $('dailyKpiStudents').textContent=String(s.students||0);
    $('dailyKpiAttendance').textContent=pct(s.daily_percentage);
    $('dailyKpiOnTime').textContent=pct(s.daily_on_time_percentage);
    $('dailyKpiAbsent').textContent=String(s.daily_absent_days||0);
    $('dailyKpiLate').textContent=String(s.daily_late_days||0);
    $('dailyMeta').textContent=`${Number(s.students||0)} student(s) · Official PowerSchool daily attendance · target ${Number(data?.settings?.daily_threshold_pct??90)}%`;
    const rows=data?.rows||[];
    if(!rows.length){$('dailyResults').innerHTML='<div class="empty">No students match this scope and filter.</div>';return;}
    $('dailyResults').innerHTML=`<table><thead><tr><th>Student</th><th>Grade</th><th>Attendance</th><th>On-time arrival</th><th>Present</th><th>Absent</th><th>Late</th><th>Known days</th><th>Data</th></tr></thead><tbody>${rows.map(r=>`<tr><td><button class="studentBtn gaStudent" data-osis="${esc(r.osis)}" data-student-tab="daily" type="button">${esc(r.name||r.osis)}</button><div class="muted small mono">${esc(r.osis)}</div></td><td>${esc(r.grade_level||'—')}</td><td>${dailySignal(r)}</td><td>${pct(r.daily?.on_time_percentage)}</td><td>${Number(r.daily?.attended_days||0)}</td><td>${Number(r.daily?.absent_days||0)}</td><td>${Number(r.daily?.late_days||0)}</td><td>${Number(r.daily?.denominator_days||0)}</td><td><span class="small muted">${esc(qualityText(r))}</span></td></tr>`).join('')}</tbody></table>`;
    wireStudentButtons($('dailyResults'));
  }

  function renderMeeting(data){
    state.attendance=data;applyWindowMeta(data);
    const s=data?.summary||{};
    $('meetingKpiStudents').textContent=String(s.students||0);
    $('meetingKpiOnTimePct').textContent=pct(s.meeting_percentage);
    $('meetingKpiOnTime').textContent=String(s.meeting_on_time||0);
    $('meetingKpiNotOnTime').textContent=String(s.meeting_not_on_time||0);
    $('meetingMeta').textContent=`${Number(s.students||0)} student(s) · Full-day absences are excluded from the class on-time denominator · target ${Number(data?.settings?.class_threshold_pct??90)}%`;
    const rows=data?.rows||[];
    if(!rows.length){$('meetingResults').innerHTML='<div class="empty">No students match this scope and filter.</div>';return;}
    $('meetingResults').innerHTML=`<table><thead><tr><th>Student</th><th>Grade</th><th>On-time %</th><th>On time</th><th>Not on time</th><th>Known meetings</th><th>Excluded for full-day absence</th><th>Data</th></tr></thead><tbody>${rows.map(r=>`<tr><td><button class="studentBtn gaStudent" data-osis="${esc(r.osis)}" data-student-tab="meeting" type="button">${esc(r.name||r.osis)}</button><div class="muted small mono">${esc(r.osis)}</div></td><td>${esc(r.grade_level||'—')}</td><td>${meetingSignal(r)}</td><td>${Number(r.meeting?.on_time_meetings||0)}</td><td>${Number(r.meeting?.not_on_time_meetings||0)}</td><td>${Number(r.meeting?.denominator_meetings||0)}</td><td>${Number(r.meeting?.excluded_full_day_absence_meetings||0)}</td><td><span class="small muted">${esc(qualityText(r))}</span></td></tr>`).join('')}</tbody></table>`;
    wireStudentButtons($('meetingResults'));
  }

  function wireStudentButtons(root){
    root?.querySelectorAll('.gaStudent').forEach(btn=>btn.addEventListener('click',()=>{
      const osis=btn.dataset.osis,tab=btn.dataset.studentTab||'grades';
      api()?.openStudent?.(osis);
      setStudentTab(tab);
    }));
  }

  async function reload(){
    if(!api()?.ready?.())return;
    const seq=++state.seq;
    const p=attendanceParams();
    try{
      if(state.tab==='overview'){
        $('overviewResults').innerHTML='<div class="empty">Loading grades and attendance…</div>';
        const gp=scopeParams();gp.set('status','all');gp.set('term',api()?.term?.()||'');
        const [att,grades]=await Promise.all([
          getJson('/admin/grades/attendance/students',p),
          getJson('/admin/grades/students',gp)
        ]);
        if(seq!==state.seq)return;
        state.attendance=att;state.grades=grades;renderOverview(att,grades);
      }else if(state.tab==='daily'){
        $('dailyResults').innerHTML='<div class="empty">Loading daily attendance…</div>';
        const att=await getJson('/admin/grades/attendance/students',p);if(seq!==state.seq)return;renderDaily(att);
      }else if(state.tab==='meeting'){
        $('meetingResults').innerHTML='<div class="empty">Loading meeting attendance…</div>';
        const att=await getJson('/admin/grades/attendance/students',p);if(seq!==state.seq)return;renderMeeting(att);
      }
    }catch(e){
      if(seq!==state.seq)return;
      const target=state.tab==='overview'?$('overviewResults'):state.tab==='daily'?$('dailyResults'):$('meetingResults');
      if(target)target.innerHTML=`<div class="empty">${esc(e?.message||e)}</div>`;
    }
  }

  function studentStatusLabel(row){
    const state=String(row?.state||'').replaceAll('_',' ');
    return state?state.replace(/\b\w/g,c=>c.toUpperCase()):'—';
  }
  function meetingPeriodHtml(period){
    const status=String(period?.status||'unknown').toLowerCase();
    const cls=['present'].includes(status)?'pass':['late','absent'].includes(status)?'fail':['excused','excused_late','iss','oss'].includes(status)?'neutral':'missing';
    return `<span class="meetingPeriodChip ${cls}">P${esc(period?.period_local||'—')} · ${esc(String(status).replaceAll('_',' '))}</span>`;
  }
  function renderStudentDaily(data){
    const ev=data?.attendance?.daily_attendance_requirement||{},rows=data?.daily_rows||[];
    $('studentDailySummary').innerHTML=`<div class="detailKpis"><span class="pill">${pct(ev.percentage)} attendance</span><span class="pill">${Number(ev.attended_days||0)} present</span><span class="pill">${Number(ev.absent_days||0)} absent</span><span class="pill">${Number(ev.late_days||0)} late</span></div>`;
    $('studentDailyRows').innerHTML=rows.length?`<table><thead><tr><th>Date</th><th>Daily status</th><th>Source</th></tr></thead><tbody>${rows.map(r=>`<tr><td>${esc(niceDate(r.school_date))}</td><td><span class="attendanceState ${esc(r.classification)}">${esc(r.classification)}</span></td><td class="small muted">${esc(r.source||'—')}</td></tr>`).join('')}</tbody></table>`:'<div class="empty">No daily attendance rows in this window.</div>';
  }
  function renderStudentMeeting(data){
    const ev=data?.attendance?.on_time_class_requirement||{},rows=data?.meeting_rows||[];
    $('studentMeetingSummary').innerHTML=`<div class="detailKpis"><span class="pill">${pct(ev.percentage)} on time</span><span class="pill">${Number(ev.on_time_meetings||0)} on time</span><span class="pill">${Number(ev.not_on_time_meetings||0)} not on time</span><span class="pill">${Number(ev.excluded_full_day_absence_meetings||0)} excluded for full-day absence</span></div>`;
    $('studentMeetingRows').innerHTML=rows.length?`<div class="meetingDayList">${rows.map(r=>`<details class="historySnapshot"><summary>${esc(niceDate(r.school_date))} · ${esc(studentStatusLabel(r))}${r.expected_count?` · ${Number(r.on_time_count||0)}/${Number(r.expected_count||0)} on time`:''}${r.official_correction_count?` · ${Number(r.official_correction_count)} official correction(s)`:''}</summary><div class="meetingPeriodChips">${(r.periods||[]).map(meetingPeriodHtml).join('')||'<span class="muted small">No period detail for this date.</span>'}</div></details>`).join('')}</div>`:'<div class="empty">No meeting attendance rows in this window.</div>';
  }
  // EAGLENEST_STUDENT_MODAL_TERM_SWITCH_V1
  // The student modal's term is independent of the main page's attendance preset.
  // Q1..Q4 are sourced from Reporting Terms; Y1 is school-year-to-date.
  let courseScope=null;
  function mountCoursePane(){
    const host=$('studentCoursePane');if(!host||!courseScope)return;
    const base=new URLSearchParams(courseScope);
    window.EagleNESTCourseAttendance.mount(host,{initialPreset:base.get('preset'),load:({preset,start,end})=>{
      const p=new URLSearchParams(base);p.set('course_attendance','1');p.set('preset',preset);p.delete('start');p.delete('end');if(preset==='custom'){p.set('start',start);p.set('end',end)}return getJson('/admin/grades/attendance/student',p);
    }});
  }
  async function loadStudent(osis,selectedTerm=''){
    state.studentOsis=String(osis||'');
    if(!state.studentOsis)return;
    const request=++state.studentSeq;
    const term=String(selectedTerm||api()?.term?.()||'Q1').toUpperCase();
    const modalPreset=term==='Y1'?'ytd':/^Q[1-4]$/.test(term)?term.toLowerCase():'marking_period';
    $('studentAttendanceWindow').textContent=`Attendance: ${term} · Loading…`;
    $('studentDailyRows').innerHTML='<div class="empty">Loading daily attendance…</div>';
    $('studentMeetingRows').innerHTML='<div class="empty">Loading meeting attendance…</div>';
    $('studentDailySummary').replaceChildren();$('studentMeetingSummary').replaceChildren();
    const p=scopeParams();p.set('osis',state.studentOsis);p.set('preset',modalPreset);
    courseScope=new URLSearchParams(p);const courseHost=$('studentCoursePane');if(courseHost){courseHost.__courseAttendanceToken=null;courseHost.replaceChildren();if(state.studentTab==='course')mountCoursePane();}
    // Do not copy the main page's Custom / Rolling / 5-day window into the modal.
    try{
      const data=await getJson('/admin/grades/attendance/student',p);
      if(request!==state.studentSeq)return;
      const w=data.window||{};
      $('studentAttendanceWindow').textContent=`Attendance window: ${term==='Y1'?'Y1 · School year to date':w.label||term} · ${niceDate(w.start)} – ${niceDate(w.end)}`;
      renderStudentDaily(data);renderStudentMeeting(data);
    }catch(error){
      if(request!==state.studentSeq)return;
      $('studentAttendanceWindow').textContent=`Attendance window: ${term} unavailable`;
      $('studentDailyRows').innerHTML=`<div class="empty">${esc(error?.message||error)}</div>`;
      $('studentMeetingRows').innerHTML=`<div class="empty">${esc(error?.message||error)}</div>`;
    }
  }
  function setStudentTab(tab){
    if(!['grades','daily','meeting','course'].includes(tab))tab='grades';
    state.studentTab=tab;
    document.querySelectorAll('[data-student-tab-button]').forEach(btn=>{
      const active=btn.dataset.studentTabButton===tab;btn.classList.toggle('active',active);btn.setAttribute('aria-selected',active?'true':'false');
    });
    $('studentGradesPane').hidden=tab!=='grades';
    $('studentDailyPane').hidden=tab!=='daily';
    $('studentMeetingPane').hidden=tab!=='meeting';
    const courseHost=$('studentCoursePane');if(courseHost){courseHost.hidden=tab!=='course';if(tab==='course'&&!courseHost.hasChildNodes())mountCoursePane();}
  }

  function boot(){
    tabs.forEach(btn=>btn.addEventListener('click',()=>setTab(btn.dataset.gaTab)));
    preset?.addEventListener('change',()=>{
      customWrap.hidden=preset.value!=='custom';
      if(preset.value!=='custom'||(customStart.value&&customEnd.value))reload();
    });
    customStart?.addEventListener('change',()=>{if(customStart.value&&customEnd.value)reload()});
    customEnd?.addEventListener('change',()=>{if(customStart.value&&customEnd.value)reload()});
    document.querySelectorAll('[data-student-tab-button]').forEach(btn=>btn.addEventListener('click',()=>setStudentTab(btn.dataset.studentTabButton)));
    $('searchInput')?.addEventListener('input',()=>{clearTimeout(boot.searchTimer);boot.searchTimer=setTimeout(()=>{if(state.tab!=='grades')reload()},220)});
    $('gradeFilter')?.addEventListener('change',()=>{if(state.tab!=='grades')reload()});
    window.addEventListener('eaglenest-grades-scope-change',()=>{applyVisibility();if(state.tab!=='grades')reload()});
    window.addEventListener('eaglenest-grade-term-change',()=>{if(state.tab!=='grades')reload()}); // EAGLENEST_Q2_Y1_REPORTING_V1
    customWrap.hidden=(preset?.value||'marking_period')!=='custom';
    $('studentDialog')?.addEventListener('close',()=>{courseScope=null;const h=$('studentCoursePane');if(h){h.__courseAttendanceToken=null;h.replaceChildren()}});
    setStudentTab('grades');setTab('overview');
  }
  window.EagleNESTGradesAttendance={loadStudent,setStudentTab,reload,setTab};
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',boot,{once:true});else boot();
})();

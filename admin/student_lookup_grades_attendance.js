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

// EAGLENEST_Q2_Y1_REPORTING_V1
/* EAGLENEST_STUDENT_LOOKUP_GRADES_ATTENDANCE_V1
 * EAGLENEST_COURSE_GRADE_POLICY_V1
 * Student Lookup — current Grades & Attendance summary.
 * Reuses the existing scoped Grades & Attendance endpoints. No new academic
 * authorization path is introduced here.
 */
(() => {
  'use strict';

  const API_BASE = (document.querySelector('meta[name="api-base"]')?.content || '').replace(/\/*$/, '') + '/';
  const ADMIN_SESSION_KEY = 'ss_admin_session_sid_v1';
  const ADMIN_SESSION_LEGACY_KEY = 'teacher_att_admin_session_v1';
  const ADMIN_SESSION_HEADER = 'x-admin-session';
  const $ = (id) => document.getElementById(id);

  let loadedForOsis = '';
  let loadSequence = 0;

  function esc(value) {
    return String(value ?? '').replace(/[&<>"']/g, (c) => ({
      '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'
    }[c]));
  }

  function storedSid() {
    try {
      return String(
        sessionStorage.getItem(ADMIN_SESSION_KEY) ||
        localStorage.getItem(ADMIN_SESSION_KEY) ||
        sessionStorage.getItem(ADMIN_SESSION_LEGACY_KEY) ||
        localStorage.getItem(ADMIN_SESSION_LEGACY_KEY) || ''
      ).trim();
    } catch { return ''; }
  }

  async function adminFetch(path, init = {}) {
    const url = /^https?:/i.test(path) ? path : new URL(String(path).replace(/^\//, ''), API_BASE).toString();
    const headers = new Headers(init.headers || {});
    const sid = storedSid();
    if (sid) headers.set(ADMIN_SESSION_HEADER, sid);
    return fetch(url, { ...init, headers, credentials:'include', cache:'no-store' });
  }

  async function getJson(path) {
    const response = await adminFetch(path, { method:'GET' });
    const data = await response.json().catch(() => null);
    if (!response.ok || !data?.ok) {
      const error = new Error(data?.error || `HTTP ${response.status}`);
      error.status = response.status;
      error.code = String(data?.error || '');
      throw error;
    }
    return data;
  }

  function currentOsis() {
    return String(new URL(location.href).searchParams.get('osis') || '').replace(/\D/g, '').slice(0, 20);
  }

  function fmtDate(value) {
    const text = String(value || '').trim();
    if (!text) return '—';
    const d = /^\d{4}-\d{2}-\d{2}$/.test(text) ? new Date(`${text}T12:00:00`) : new Date(text);
    return Number.isFinite(d.getTime())
      ? d.toLocaleDateString([], { month:'short', day:'numeric', year:'numeric' })
      : text;
  }

  function pct(value) {
    const n = Number(value);
    if (!Number.isFinite(n)) return '—';
    return `${n.toFixed(n % 1 ? 1 : 0)}%`;
  }

  function gradeNumber(row) {
    const raw = row?.grade_numeric;
    if (raw == null || String(raw).trim() === '') return null;
    const n = Number(raw);
    return Number.isFinite(n) && n !== 0 ? n : null;
  }

  function gradeText(row) {
    const n = gradeNumber(row);
    return n == null ? 'Not entered' : `${n.toFixed(n % 1 ? 1 : 0)}%`;
  }

  function gradeKind(row, passing) {
    if (row?.grade_counted === false) return 'excluded';
    const n = gradeNumber(row);
    if (n == null) return 'missing';
    return n >= passing ? 'pass' : 'fail';
  }

  function qualityText(attendance) {
    const q = attendance?.data_quality || {};
    const issues = [];
    if (q.outside_coverage === true) issues.push('outside imported coverage');
    if (Array.isArray(q.missing_daily_dates) && q.missing_daily_dates.length) issues.push(`${q.missing_daily_dates.length} missing daily date(s)`);
    if (Array.isArray(q.missing_meeting_dates) && q.missing_meeting_dates.length) issues.push(`${q.missing_meeting_dates.length} missing meeting date(s)`);
    if (Number(q.unknown_meeting_count || 0) > 0) issues.push(`${Number(q.unknown_meeting_count)} unknown meeting record(s)`);
    return issues.join(' • ');
  }

  function renderGradeCourses(grades, passing) {
    const host = $('lookupAcademicCourses');
    if (!host) return;
    if (!grades.length) {
      host.innerHTML = '<div class="emptyState">No current course grades are stored for this student.</div>';
      return;
    }
    host.innerHTML = grades.map((grade) => {
      const kind = gradeKind(grade, passing);
      return `<article class="lookupAcademicCourse ${kind}">
        <div class="lookupAcademicCourseMain">
          <div class="listMeta">${esc(grade.academic_course_code || grade.course_code || 'Course')}</div>
          <div class="listTitle">${esc(grade.course_name || grade.academic_course_code || grade.course_code || 'Course')}</div>
        </div>
        <strong class="lookupAcademicGrade">${esc(gradeText(grade))}${grade.grade_counted === false ? ' · Not counted' : ''}${Number.isFinite(grade.y1_grade_numeric)?`<small style="display:block;opacity:.8;font-weight:500">Y1 ${Number(grade.y1_grade_numeric).toFixed(1)}%</small>`:''}</strong>
      </article>`;
    }).join('');
    window.EagleNESTGradeBands?.decorateLookupCourses(host, grades);
  }

  function render(gradesData, attendanceData) {
    const grades = gradesData?.student?.grades?.length ? gradesData.student : (gradesData?.year_student || gradesData?.student || null); // EAGLENEST_TERM_AWARE_STUDENT_GRADE_TRENDS_V1
    const settings = gradesData?.settings || {};
    const current = gradesData?.current || {};
    const attendance = attendanceData?.attendance || {};
    const daily = attendance?.daily_attendance_requirement || {};
    const meeting = attendance?.on_time_class_requirement || {};
    const passing = Number(settings.passing_score ?? 70);

    const gradeCount = Number(grades?.counted_course_count ?? (Array.isArray(grades?.grades) ? grades.grades.filter(g => g.grade_counted !== false).length : 0));
    const below = Number(grades?.below_passing_count || 0);
    const missing = Number(grades?.missing_count || 0);
    const passingCount = Number(grades?.passing_count || 0);

    $('lookupAcademicMeta').textContent = [
      gradesData?.reporting_terms?.selected_term ? `Grades: ${gradesData.reporting_terms.selected_term}` : 'Current grades',
      gradesData?.reporting_terms?.source_available && current.snapshot_date ? `snapshot ${fmtDate(current.snapshot_date)}` : 'No current-quarter grade snapshot yet',
      attendanceData?.window?.label || (attendanceData?.window?.start && attendanceData?.window?.end
        ? `${fmtDate(attendanceData.window.start)} – ${fmtDate(attendanceData.window.end)}`
        : 'Current marking period attendance')
    ].filter(Boolean).join(' • ');

    $('lookupGradeStatus').textContent = gradeCount
      ? (below ? `${below} below ${passing}%` : (missing ? 'Passing with missing grades' : 'All entered grades passing'))
      : 'No counted course grades';
    $('lookupGradeStatus').className = `statusBig${!gradeCount ? ' academicWarn' : below ? ' academicBad' : missing ? ' academicWarn' : ' academicGood'}`;
    $('lookupGradeDetail').textContent = gradeCount
      ? `${passingCount} passing • ${below} below passing • ${missing} not entered`
      : `Passing threshold ${passing}% · No counted course grades`;

    $('lookupDailyAttendance').textContent = pct(daily.percentage);
    $('lookupDailyDetail').textContent = `${Number(daily.attended_days || 0)}/${Number(daily.denominator_days || 0)} present • ${Number(daily.absent_days || 0)} absent • ${Number(daily.late_days || 0)} late`;

    $('lookupMeetingAttendance').textContent = pct(meeting.percentage);
    $('lookupMeetingDetail').textContent = `${Number(meeting.on_time_meetings || 0)}/${Number(meeting.denominator_meetings || 0)} on time • ${Number(meeting.not_on_time_meetings || 0)} not on time • ${Number(meeting.excluded_full_day_absence_meetings || 0)} excluded for full-day absence`;

    const quality = qualityText(attendance);
    $('lookupAcademicQuality').textContent = quality
      ? `Attendance data note: ${quality}.`
      : 'Attendance data is complete for the resolved window.';

    const termGrades=Array.isArray(grades?.grades)?grades.grades:[];
    const yearGrades=Array.isArray(gradesData?.year_student?.grades)?gradesData.year_student.grades:[];
    renderGradeCourses(termGrades.length?termGrades:yearGrades, passing);
    if(!termGrades.length && yearGrades.length)
      $('lookupAcademicMeta').textContent += ' • Showing Y1 while current-quarter grades are unavailable';
    $('lookupAcademicContent').hidden = false;
    $('lookupAcademicStatus').textContent = '';
  }

  function renderPartial(gradesResult, attendanceResult) {
    const gradeOk = gradesResult.status === 'fulfilled';
    const attendanceOk = attendanceResult.status === 'fulfilled';

    if (gradeOk && attendanceOk) {
      render(gradesResult.value, attendanceResult.value);
      return;
    }

    const errors = [gradesResult, attendanceResult]
      .filter((r) => r.status === 'rejected')
      .map((r) => r.reason);

    const forbidden = errors.find((e) => e?.status === 403 || ['forbidden', 'student_out_of_scope'].includes(String(e?.code || '')));
    if (forbidden && !gradeOk && !attendanceOk) {
      $('lookupAcademicContent').hidden = true;
      $('lookupAcademicStatus').innerHTML = '<div class="emptyState">Grades &amp; Attendance is not available for this student in your current academic scope.</div>';
      return;
    }

    render(gradeOk ? gradesResult.value : {}, attendanceOk ? attendanceResult.value : {});
    const messages = [];
    if (!gradeOk) messages.push(`Grades unavailable: ${gradesResult.reason?.message || gradesResult.reason}`);
    if (!attendanceOk) messages.push(`Attendance unavailable: ${attendanceResult.reason?.message || attendanceResult.reason}`);
    $('lookupAcademicStatus').textContent = messages.join(' • ');
  }

  async function load(force = false) {
    const osis = currentOsis();
    if (!osis) return;
    if (!force && loadedForOsis === osis) return;
    const seq = ++loadSequence;
    $('lookupCourseAttendancePanel')?.remove();

    $('lookupAcademicContent').hidden = true;
    $('lookupAcademicStatus').innerHTML = '<div class="loadingState">Loading current grades and marking-period attendance…</div>';

    const [gradesResult, attendanceResult] = await Promise.allSettled([
      getJson(`/admin/grades/student?osis=${encodeURIComponent(osis)}`),
      getJson(`/admin/grades/attendance/student?osis=${encodeURIComponent(osis)}&preset=marking_period`)
    ]);

    if (seq !== loadSequence || currentOsis() !== osis) return;
    loadedForOsis = osis;
    renderPartial(gradesResult, attendanceResult);
    // Course details load on demand; same authorized lookup endpoint and current student.
    const academic=$('lookupAcademicContent');
    let coursePanel=$('lookupCourseAttendancePanel');if(coursePanel)coursePanel.remove();
    if(academic&&attendanceResult.status==='fulfilled'){
      coursePanel=document.createElement('details');coursePanel.id='lookupCourseAttendancePanel';coursePanel.className='historySnapshot';
      const summary=document.createElement('summary');summary.textContent='Class Attendance by Course';coursePanel.append(summary);
      const body=document.createElement('div');coursePanel.append(body);academic.append(coursePanel);
      coursePanel.addEventListener('toggle',()=>{if(!coursePanel.open||body.hasChildNodes()||seq!==loadSequence||currentOsis()!==osis)return;
        window.EagleNESTCourseAttendance.mount(body,{auto:true,load:({preset,start,end})=>{
          if(seq!==loadSequence||currentOsis()!==osis)throw Error('Student changed');
          const params=new URLSearchParams({osis,preset,course_attendance:'1'});if(preset==='custom'){params.set('start',start);params.set('end',end)}
          return getJson('/admin/grades/attendance/student?'+params.toString()).then(data=>{if(seq!==loadSequence||currentOsis()!==osis)throw Error('Student changed');return data});
        }});
      });
    }

    // EAGLENEST_TERM_AWARE_STUDENT_GRADE_TRENDS_V1:
    // The Student Lookup default term is the active reporting quarter.
    // History is *never* interpreted as a mixed-quarter student trend.
    if (gradesResult.status === 'fulfilled') {
      const response = gradesResult.value;
      const hasQuarter = !!response?.student?.grades?.length;
      const term = hasQuarter ? (response?.reporting_terms?.selected_term || 'Q1') : 'Y1';
      const shown = hasQuarter ? response.student : (response?.year_student || response?.student);
      getJson(`/admin/grades/student/trends?osis=${encodeURIComponent(osis)}&term=${encodeURIComponent(term)}`)
        .then(trends => {
          if (seq !== loadSequence || currentOsis() !== osis) return;
          window.EagleNESTGradeBands?.decorateLookupCourses(
            $('lookupAcademicCourses'), shown?.grades || [], trends, term);
        })
        .catch(() => {
          if (seq !== loadSequence || currentOsis() !== osis) return;
          window.EagleNESTGradeBands?.decorateLookupCourses(
            $('lookupAcademicCourses'), shown?.grades || [], null, term);
        });
    }
  }

  function academicTabSelected() {
    return $('tabGradesAttendance')?.getAttribute('aria-selected') === 'true';
  }

  function bind() {
    const tab = $('tabGradesAttendance');
    const panel = $('panelGradesAttendance');
    if (!tab || !panel) return;

    tab.addEventListener('click', () => load(false));
    $('refreshGradesAttendanceBtn')?.addEventListener('click', () => load(true));
    $('refreshStudentBtn')?.addEventListener('click', () => {
      if (academicTabSelected()) load(true);
    });

    let tries = 0;
    const timer = setInterval(() => {
      tries += 1;
      try {
        if (typeof access !== 'undefined' && access) {
          const allowed = access?.can?.grades === true;
          tab.hidden = !allowed;
          if (!allowed) panel.hidden = true;
          clearInterval(timer);
          return;
        }
      } catch {}
      if (tries >= 100) clearInterval(timer);
    }, 100);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind, { once:true });
  else bind();
})();

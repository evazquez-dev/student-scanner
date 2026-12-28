// admin/nav.js
(() => {
  const metaApiBase = (document.querySelector('meta[name="api-base"]')?.content || '').trim();
  const API_BASE = (metaApiBase ? metaApiBase.replace(/\/*$/, '') : location.origin) + '/';
  const DEMO_MODE = new URLSearchParams(location.search).get('demo') === '1';

  const LS_OPEN = 'ss_nav_open_v1';
  const LS_SECTION_OPEN = 'ss_nav_sections_open_v1'; // EAGLENEST_COMPACT_ACCORDION_NAV_V1
  const ESAS_TAKEOVER_POLL_MS = 4000;
  // Give authenticated admin pages a consistent installable Staff PWA identity.
  if (!document.querySelector('link[rel="manifest"]')) {
    const manifestLink = document.createElement('link');
    manifestLink.rel = 'manifest';
    manifestLink.href = './manifest.webmanifest';
    document.head.appendChild(manifestLink);
  }


  const sleep = (ms) => new Promise(r => setTimeout(r, ms));

  const BRAND = window.EAGLENEST_BRAND?.name || 'EagleNEST';
  const MODULES = window.EAGLENEST_BRAND?.modules || {
    my_schedule: 'My Schedule',
    my_rosters: 'My Rosters', // EAGLENEST_MY_ROSTERS_V1
    grades: 'Grades & Attendance', // EAGLENEST_GRADES_ATTENDANCE_HUB_V1
    grading: 'Grading', // EAGLENEST_GRADING_V1
    reporting_terms: 'Reporting Terms', // EAGLENEST_REPORTING_TERMS_V1
    teacher_attendance: 'Teacher Attendance',
    teacher_trace_lookup: 'Attendance Trace Lookup',
    attendance_status: 'Attendance Status',
    attendance_evidence_verify: 'Attendance Evidence Verification', // EAGLENEST_ATTENDANCE_EVIDENCE_VERIFY_TEMP_V1
    ps_period_matching: 'PowerSchool Period Matching', // EAGLENEST_PS_PERIOD_MATCHING_V1
    attendance_outreach: 'Attendance Outreach',
    student_status: 'Daily Suspensions', // EAGLENEST_DAILY_STUDENT_STATUS_V1
    outside_lunch: 'Outside Lunch Eligibility', // EAGLENEST_OUTSIDE_LUNCH_V1
    recess_eligibility: 'Recess Eligibility', // EAGLENEST_RECESS_OUTIN_V1
    student_scans: 'Student Scan Report',
    scan_injector: 'Scan Injector',
    student_view: 'Student Snapshot',
    communications: 'Parent & Family Communications',
    calls: 'Calls',
    coverage_planner: 'Coverage Planner',
    student_contacts: 'Student Contacts',
    counselor_dashboard: 'Counselor Dashboard', // EAGLENEST_COUNSELOR_DASHBOARD_V1
    counselor_academic: 'Academic Counseling', // EAGLENEST_COUNSELOR_ACADEMIC_DASHBOARD_V1
    academic_programming: 'Academic Programming', // EAGLENEST_ACADEMIC_PROGRAMMING_V1
    dean_dashboard: 'Dean Dashboard', // EAGLENEST_DEAN_DASHBOARD_V1
    conference_scheduler: 'Student & Family Conferences', // EAGLENEST_FAMILY_CONFERENCES_V1
    contact_review: 'Contact Correction Review',
    hallway: 'Hallway Monitor',
    esas: 'Emergency Accountability',
    visitor_desk: 'Visitor Desk',
    early_dismissal: 'Early Dismissal',
    after_school_monitor: 'After-School Monitor',
    after_school_attendance_audit: 'After-School Attendance', // EAGLENEST_AFTER_SCHOOL_INSPECTOR_STANDALONE_V2
    staff_pull: 'Staff Pull',
    phone_pass: 'Phone Pass',
    phone_free_pass: 'Free Phone Pass', // EAGLENEST_DAILY_FREE_PHONE_PASS_V1
    notifications: 'My Settings',
    incident_creator: 'Incident Creator',
    behavior_history: 'Behavior + Incidents',
    fidelity_dashboard: 'Operational Health',
    mtss: 'MTSS Case Management', // EAGLENEST_MTSS_V1_NAV_LABEL
    attendance_change: 'Attendance Corrections',
    morning_arrival_repair: 'Raw Scan Data', // EAGLENEST_RAW_SCAN_VIEWER_V1
    supervised_lunch: 'Supervised Lunch',
    reflection_hold: 'Reflection Hold',
    dreamer_of_week: 'Dreamer of the Week',
    excused_apply: 'Attendance Corrections', // legacy alias
    admin_roles: 'Role Sources',
    access_control: 'Access Control', // EAGLENEST_ACCESS_CONTROL_V1
    admin: 'System Administration'
  };

  const ADMIN_SESSION_HEADER = 'x-admin-session';
  const NAV_SESSION_KEYS = [
    'early_dismissal_admin_session_v1',
    'esas_admin_session_v1',
    'ss_admin_session_sid_v1',
    'teacher_att_admin_session_v1',
    'my_schedule_admin_session_v1',
    'my_rosters_admin_session_v1', // EAGLENEST_MY_ROSTERS_V1
    'grades_admin_session_v1',
    'grading_admin_session_v1', // EAGLENEST_GRADING_V1
    'reporting_terms_admin_session_v1', // EAGLENEST_REPORTING_TERMS_V1
    'teacher_trace_lookup_admin_session_v1',
    'attendance_status_admin_session_v1',
    'attendance_outreach_admin_session_v1',
    'outside_lunch_admin_session_v1',
    'recess_admin_session_v1',
    'after_school_monitor_admin_session_v1',
    'visitor_desk_admin_session_v1',
    'staff_pull_admin_session_v1',
    'phone_pass_admin_session_v1',
    'phone_free_pass_admin_session_v1',
    'notifications_admin_session_v1',
    'student_scans_admin_session_v1',
    'conference_scheduler_admin_session_v1', // EAGLENEST_FAMILY_CONFERENCES_V1
    'counselor_dashboard_admin_session_v1', // EAGLENEST_COUNSELOR_DASHBOARD_V1
    'dean_dashboard_admin_session_v1', // EAGLENEST_DEAN_DASHBOARD_V1
    'mtss_admin_session_v1', // EAGLENEST_MTSS_V1_NAV_SESSION
    'communications_admin_session_v1',
    'coverage_planner_admin_session_v1',
    'scan_injector_admin_session_v1',
    'behavior_history_admin_session_v1',
    'admin_roles_admin_session_v1',
    'access_control_admin_session_v1', // EAGLENEST_ACCESS_CONTROL_V1
    'attendance_change_admin_session_v1',
    'morning_arrival_repair_admin_session_v1', // EAGLENEST_RAW_SCAN_VIEWER_V1
    'supervised_lunch_admin_session_v1',
    'reflection_hold_admin_session_v1',
    'dreamer_of_week_admin_session_v1',
    'excused_apply_admin_session_v1', // legacy
    'admin_session_v1',
    'admin_session_sid' // legacy generic key
  ];

  function clearStoredAdminSessionSid(){
    try{
      for (const k of NAV_SESSION_KEYS){
        sessionStorage.removeItem(k);
        localStorage.removeItem(k);
      }
    }catch{}
  }

  function getStoredAdminSessionSid(){
    try{
      for (const k of NAV_SESSION_KEYS){
        const v = String(sessionStorage.getItem(k) || localStorage.getItem(k) || '').trim();
        if (v) return v;
      }
    }catch{}
    return '';
  }

  function setStoredAdminSessionSid(sid){
    const v = String(sid || '').trim();
    if (!v) return;
    try{
      for (const k of NAV_SESSION_KEYS){
        sessionStorage.setItem(k, v);
        localStorage.setItem(k, v);
      }
    }catch{}
  }

  function stashAdminSessionFromResponse(resp){
    try{
      const sid = String(
        resp?.headers?.get(ADMIN_SESSION_HEADER) ||
        resp?.headers?.get('X-Admin-Session') ||
        ''
      ).trim();
      if (sid) setStoredAdminSessionSid(sid);
    }catch{}
  }

  async function adminFetch(path, init = {}) {
    const u = new URL(path, API_BASE);
    const headers = new Headers(init.headers || {});
    const sid = getStoredAdminSessionSid();
    if (sid && !headers.has(ADMIN_SESSION_HEADER)) headers.set(ADMIN_SESSION_HEADER, sid);

    const resp = await fetch(u, {
      ...init,
      headers,
      credentials: 'include',
      cache: 'no-store'
    });

    stashAdminSessionFromResponse(resp);
    return resp;
  }


  function isVisitorPage(){
    return /visitor_desk\.html$/i.test(location.pathname || '');
  }

  function isEsasPage(){
    return /esas\.html$/i.test(location.pathname || '');
  }

  function isEsasTakeoverExemptPage(){
    // Visitor Desk must remain usable during an emergency. Public visitor,
    // student, scanner, and kiosk surfaces live outside /admin/ and never load
    // this shared admin navigation guard.
    return isEsasPage() || isVisitorPage();
  }

  let esasTakeoverInFlight = false;
  let esasRedirecting = false;

  async function refreshEsasTakeover(){
    if (DEMO_MODE || isEsasTakeoverExemptPage() || esasRedirecting || esasTakeoverInFlight) return null;
    esasTakeoverInFlight = true;
    try{
      const r = await adminFetch('/admin/esas/status', { method:'GET' });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j?.ok) return null;
      if (j.active === true && j.incident?.incident_id){
        esasRedirecting = true;
        location.replace('./esas.html?takeover=1');
      }
      return j;
    }catch{
      // Never redirect from a guessed or stale client-side state. ESAS takeover
      // requires a fresh authenticated server response.
      return null;
    }finally{
      esasTakeoverInFlight = false;
    }
  }

  let practiceBannerResizeObserver = null;

  function syncPracticeBannerLayout(el){
    if (!el || !document.body) return;
    const height = Math.max(0, Math.ceil(el.getBoundingClientRect().height || 0));
    document.documentElement.style.setProperty('--eaglenest-practice-banner-height', `${height}px`);
    if (!document.body.dataset.practiceBannerOffsetApplied){
      document.body.dataset.practiceBannerOffsetApplied = '1';
      document.body.dataset.practiceBannerOriginalPaddingTop = getComputedStyle(document.body).paddingTop || '0px';
    }
    document.body.style.paddingTop = `calc(${document.body.dataset.practiceBannerOriginalPaddingTop} + ${height}px)`;
  }

  function clearPracticeBannerLayout(){
    try{ practiceBannerResizeObserver?.disconnect(); }catch{}
    practiceBannerResizeObserver = null;
    document.documentElement.style.setProperty('--eaglenest-practice-banner-height', '0px');
    if (document.body?.dataset?.practiceBannerOffsetApplied){
      document.body.style.paddingTop = document.body.dataset.practiceBannerOriginalPaddingTop || '';
      delete document.body.dataset.practiceBannerOffsetApplied;
      delete document.body.dataset.practiceBannerOriginalPaddingTop;
    }
  }

  function renderSystemModeBanner(info){
    let el = document.getElementById('eaglenestSystemModeBanner');
    const practice = info?.practice === true || String(info?.mode || '').toLowerCase() === 'practice';
    if (!practice){
      if (el) el.remove();
      clearPracticeBannerLayout();
      document.documentElement.dataset.systemMode = 'live';
      return;
    }
    document.documentElement.dataset.systemMode = 'practice';
    if (!el){
      el = document.createElement('div');
      el.id = 'eaglenestSystemModeBanner';
      Object.assign(el.style, {
        position:'fixed', left:'0', right:'0', top:'0', zIndex:'2147483646',
        padding:'10px 54px', textAlign:'center', fontWeight:'900', letterSpacing:'.02em',
        background:'#f59e0b', color:'#111827', borderBottom:'2px solid rgba(17,24,39,.4)',
        boxShadow:'0 4px 16px rgba(0,0,0,.28)'
      });
      document.body.appendChild(el);
    }
    el.textContent = isEsasPage()
      ? '🧪 PRACTICE MODE is active elsewhere — ESAS IS LIVE AND PERSISTENT'
      : (isVisitorPage()
          ? '🧪 PRACTICE MODE is active elsewhere — VISITOR MANAGEMENT IS LIVE AND PERSISTENT'
          : '🧪 PRACTICE MODE — activity here is temporary, will be purged, and will NOT be exported. Visitor Management remains LIVE.');

    // Measure the real banner height so wrapped text on phones/tablets also
    // pushes both the page content and the fixed navigation down correctly.
    syncPracticeBannerLayout(el);
    if (!practiceBannerResizeObserver && 'ResizeObserver' in window){
      practiceBannerResizeObserver = new ResizeObserver(() => syncPracticeBannerLayout(el));
      practiceBannerResizeObserver.observe(el);
    }
  }

  let viewAsBannerResizeObserver = null;
  function syncViewAsBannerLayout(el){
    const height = Math.max(0, Math.ceil(el?.getBoundingClientRect?.().height || 0));
    document.documentElement.style.setProperty('--eaglenest-view-as-banner-height', `${height}px`);
  }
  function clearViewAsBanner(){
    try{ viewAsBannerResizeObserver?.disconnect(); }catch{}
    viewAsBannerResizeObserver = null;
    document.getElementById('eaglenestViewAsBanner')?.remove();
    document.documentElement.style.setProperty('--eaglenest-view-as-banner-height', '0px');
    delete document.documentElement.dataset.viewAs;
  }
  function renderViewAsBanner(viewAs){
    if (!viewAs?.active){ clearViewAsBanner(); return; }
    document.documentElement.dataset.viewAs = 'true';
    let el = document.getElementById('eaglenestViewAsBanner');
    if (!el){
      el = document.createElement('div');
      el.id = 'eaglenestViewAsBanner';
      Object.assign(el.style, {
        position:'sticky', top:'var(--eaglenest-practice-banner-height, 0px)', zIndex:'2147483645',
        display:'flex', alignItems:'center', justifyContent:'center', gap:'12px', flexWrap:'wrap',
        padding:'9px 54px', textAlign:'center', fontWeight:'900', letterSpacing:'.01em',
        background:'#7c3aed', color:'#fff', borderBottom:'2px solid rgba(255,255,255,.28)',
        boxShadow:'0 4px 14px rgba(0,0,0,.2)'
      });
      document.body.prepend(el);
    }
    const target = viewAs.target || {};
    const actor = viewAs.actor || {};
    el.replaceChildren();
    const text = document.createElement('span');
    text.textContent = `👁 VIEWING AS: ${target.name || target.email || 'Staff'}${target.email ? ` (${target.email})` : ''} — READ ONLY`;
    const exit = document.createElement('button');
    exit.type = 'button';
    exit.textContent = 'Exit View';
    Object.assign(exit.style, {
      border:'1px solid rgba(255,255,255,.8)', borderRadius:'999px', padding:'5px 12px',
      background:'rgba(255,255,255,.14)', color:'#fff', fontWeight:'900', cursor:'pointer'
    });
    exit.title = actor.email ? `Return to ${actor.email}` : 'Return to Super Admin';
    exit.addEventListener('click', async () => {
      exit.disabled = true;
      try{
        const r = await adminFetch('/admin/session/view_as', {
          method:'POST', headers:{'content-type':'application/json'}, body:JSON.stringify({ email:'' })
        });
        const j = await r.json().catch(()=>({}));
        if (!r.ok || !j?.ok) throw new Error(j?.message || j?.error || `HTTP ${r.status}`);
        location.href = './index.html';
      }catch(e){
        exit.disabled = false;
        alert(`Could not exit View as Teacher: ${e?.message || e}`);
      }
    });
    el.append(text, exit);
    syncViewAsBannerLayout(el);
    if (!viewAsBannerResizeObserver && 'ResizeObserver' in window){
      viewAsBannerResizeObserver = new ResizeObserver(() => syncViewAsBannerLayout(el));
      viewAsBannerResizeObserver.observe(el);
    }
  }

  async function refreshSystemMode(){
    try{
      const r = await fetch(new URL('/system/mode', API_BASE), { cache:'no-store' });
      const j = await r.json().catch(() => ({}));
      if (r.ok && j?.ok){
        renderSystemModeBanner(j);
        try{ window.dispatchEvent(new CustomEvent('eaglenest-system-mode', { detail:j })); }catch{}
        return j;
      }
    }catch{}
    return null;
  }
  function currentFile() {
    const p = (location.pathname || '').split('/').pop() || '';
    return p || 'index.html';
  }

  function wantsOffset() {
    // teacher_attendance has a fixed top-left button; avoid overlap
    return !!(document.getElementById('viewToggleBtn') || document.querySelector('.viewToggle'));
  }

  async function getAccess() {
    if (DEMO_MODE) {
      return {
        ok: true,
        email: 'demo@example.invalid',
        role: 'demo',
        can: {
          teacher_attendance: true,
          my_schedule: true,
          fidelity: true
        }
      };
    }

    // Preferred: one fast call
    try {
      const r = await adminFetch('/admin/access', { method: 'GET' });
      const j = await r.json().catch(() => ({}));
      if (r.ok && j?.ok) return j;
    } catch {}

    // Fallback (if you haven’t deployed worker patch yet): session-check + probe
    try {
      const r = await adminFetch('/admin/session/check', { method: 'GET' });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j?.ok) return { ok:false };

      const role = String(j.role || '');
      const isSuperAdmin = role === 'super_admin';
      const isAdminLike = role === 'super_admin' || role === 'admin';
      const out = {
        ok:true,
        email: j.email || null,
        role,
        actor_email: j.actor_email || j.email || null,
        actor_role: j.actor_role || j.role || null,
        view_as: j.view_as || null,
        can: {
          super_admin: isSuperAdmin,
          admin: isAdminLike,
          admin_dashboard: isSuperAdmin,
          admin_roles: isSuperAdmin,
          hallway: isAdminLike,
          after_school_monitor: isAdminLike,
          staff_pull: isAdminLike,
          visitor_desk: isAdminLike,
          early_dismissal: true,
          teacher_attendance: true,
          grades: true,
          attendance_status: isAdminLike,
          attendance_outreach: isAdminLike,
          coverage_planner: isAdminLike,
          outside_lunch: isAdminLike,
          recess_eligibility: isAdminLike,
          student_scans: true,
          student_view: isSuperAdmin,
          student_contacts: true,
          counselor_dashboard: isSuperAdmin, // EAGLENEST_COUNSELOR_DASHBOARD_V1
          dean_dashboard: isAdminLike, // EAGLENEST_DEAN_DASHBOARD_V1
          contact_review: isAdminLike,
          incident_creator: true,
          notifications: true,
          behavior_history: true,
          supervised_lunch: true,
          reflection_hold: true,
          dreamer_of_week: true,
          dow_manage: isAdminLike,
          phone_pass: isAdminLike,
          phone_free_pass: isAdminLike,
          phone_dashboard: isAdminLike,
          teacher_trace_lookup: isAdminLike,
          attendance_change: isSuperAdmin,
          excused_apply: isSuperAdmin // legacy alias
        }
      };

      try {
        const hr = await adminFetch('/admin/hallway_state_monitor', { method: 'GET' });
        out.can.hallway = hr.ok;
        out.can.after_school_monitor = hr.ok;
      } catch {}
      try {
        const sr = await adminFetch('/admin/staff_pull/options', { method: 'GET' });
        out.can.staff_pull = sr.ok;
      } catch {}
      try {
        const pr = await adminFetch('/admin/phone_pass/options', { method: 'GET' });
        out.can.phone_pass = pr.ok;
      } catch {}

      try {
        const cr = await adminFetch('/admin/calls/config', { method: 'GET' });
        out.can.phone_dashboard = cr.ok;
        if (cr.ok) {
          const cj = await cr.json().catch(() => ({}));
          out.phone_extension = cj?.my_extension || null;
        }
      } catch {}

      return out;
    } catch {
      return { ok:false };
    }
  }

  function mountNav(access) {
    if (document.getElementById('ssNavDrawer') || document.getElementById('ssNavToggle')) return;
    if (!access?.ok) return;

    renderViewAsBanner(access?.view_as || null);
    if (wantsOffset()) document.body.classList.add('ssNav-offset');

    // Toggle
    const btn = document.createElement('button');
    btn.id = 'ssNavToggle';
    btn.type = 'button';
    btn.textContent = '\u2630';
    btn.title = 'Open navigation';
    btn.setAttribute('aria-label', 'Open navigation');

    // Backdrop
    const backdrop = document.createElement('div');
    backdrop.id = 'ssNavBackdrop';

    // Drawer
    const drawer = document.createElement('aside');
    drawer.id = 'ssNavDrawer';
    drawer.setAttribute('role', 'navigation');
    drawer.setAttribute('aria-label', `${BRAND} navigation`);

    const title = document.createElement('div');
    title.className = 'ssNavTitle';
    title.textContent = BRAND;

    const meta = document.createElement('div');
    meta.className = 'ssNavMeta';
    const roleLabel = access.role === 'super_admin'
      ? 'super admin'
      : (access.role === 'admin' ? 'admin' : access.role || '');
    meta.textContent = access?.view_as?.active
      ? `${access.email || '\u2014'}${roleLabel ? ` (${roleLabel})` : ''} · read-only preview`
      : `${access.email || '\u2014'}${roleLabel ? ` (${roleLabel})` : ''}`;

    const linksWrap = document.createElement('div');
    linksWrap.className = 'ssNavLinks';

    const sections = [
      {
        section_key: 'emergency',
        title: 'Emergency',
        always_open: true,
        items: [
          { key:'esas', label: MODULES.esas || 'Emergency Accountability', href:'./esas.html', description:'Live emergency student accountability' },
        ]
      },
      {
        section_key: 'attendance',
        title: 'Attendance & Today',
        items: [
          { key:'my_schedule', label: MODULES.my_schedule || 'My Schedule', href:'./my_schedule.html', description:"Today's classes and schedule" },
          { key:'teacher_attendance', label: MODULES.teacher_attendance || 'Teacher Attendance', href:'./teacher_attendance.html', description:'Class attendance and roster actions' },
          { key:'after_school_attendance_audit', label: MODULES.after_school_attendance_audit || 'After-School Attendance', href:'./after_school_attendance_audit.html', description:'Read-only club and sports team attendance inspections across dates and rooms' },
          { key:'attendance_status', label: MODULES.attendance_status || 'Attendance Status', href:'./attendance_status.html', description:'Period attendance audit and status' },
          { key:'ps_period_matching', access_key:'attendance_status', label:MODULES.ps_period_matching || 'PowerSchool Period Matching', href:'./ps_period_matching.html', description:'Match official PowerSchool meeting periods to local and daily attendance' }, // EAGLENEST_PS_PERIOD_MATCHING_V1
          { key:'attendance_outreach', label: MODULES.attendance_outreach || 'Attendance Outreach', href:'./attendance_outreach.html', description:'Morning absence and late outreach' },
          { key:'student_status', access_key:'attendance_outreach', label: MODULES.student_status || 'Daily Suspensions', href:'./student_status.html', description:'Single-day ISS/OSS operational flags reconciled against live PowerSchool' }, // EAGLENEST_DAILY_STUDENT_STATUS_V1
          { key:'attendance_change', label: MODULES.attendance_change || MODULES.excused_apply || 'Attendance Corrections', href:'./attendance_change.html', description:'Bulk attendance-code corrections' },
          { key:'coverage_planner', label: MODULES.coverage_planner || 'Coverage Planner', href:'./coverage_planner.html', description:"Today's staff coverage gaps" },
        ]
      },
      {
        section_key: 'students_families',
        title: 'Students & Families',
        items: [
          { key:'student_view', label: MODULES.student_view || 'Student Lookup', href:'./student_view.html', description:'Student dashboard, location and attendance' },
          { key:'my_rosters', label: MODULES.my_rosters || 'My Rosters', href:'./my_rosters.html', description:'Reusable student sets, email lists and OSIS exports' }, // EAGLENEST_MY_ROSTERS_V1
          { key:'grades', label: MODULES.grades || 'Grades & Attendance', href:'./grades.html', description:'Student grades, daily attendance, meeting attendance and history' },
          { key:'gradebook_analytics', label:'Gradebook Analytics', href:'./gradebook_analytics.html', description:'Weekly, role-scoped gradebook assignment and score-entry snapshots' },
          // EAGLENEST_STUDENT_ASSIGNMENT_FLAGS_V1
          { key:'student_assignment_flags', access_key:'gradebook_analytics', label:'Student Assignment Flags', href:'./student_assignment_flags.html', description:'Look up student Missing, Absent and Incomplete assignments by section and category' },
          { key:'grading', label: MODULES.grading || 'Grading', href:'./grading.html', description:'Enter, preview and submit PowerTeacher assignment scores' }, // EAGLENEST_GRADING_V1
          { key:'student_scans', label: MODULES.student_scans || 'Student Scan Report', href:'./student_scans.html', description:'Scan and bathroom history' },
          { key:'communications', label: MODULES.communications || 'Parent & Family Communications', href:'./communications.html', description:'Outreach, required communication and follow-ups' },
          { key:'phone_dashboard', label: MODULES.calls || 'Calls', href:'./calls.html', description:'Live calls, recent calls and follow-up logging' },
          { key:'student_contacts', label: MODULES.student_contacts || 'Student Contacts', href:'./student_contacts.html', description:'Family contacts and communication tools' },
          { key:'conference_scheduler', label: MODULES.conference_scheduler || 'Student & Family Conferences', href:'./conferences.html', description:'Conference scheduling and appointments' },
        ]
      },
      {
        section_key: 'support_culture',
        title: 'Support & Culture',
        items: [
          { key:'counselor_dashboard', label: MODULES.counselor_dashboard || 'Counselor Dashboard', href:'./counselor_dashboard.html', description:'Counselor notes and follow-ups' },
          { key:'counselor_academic', label:MODULES.counselor_academic || 'Academic Counseling', href:'./counselor_academic.html', description:'Graduation progress, projected credits and examination planning' },
          { key:'academic_programming', label:'Academic Programming', href:'./academic_programming.html', description:'Next-year course requests and section counts' },
          { key:'uniform_loans', label:'Uniform Loan Tracker', href:'./uniform_loans.html', description:'Borrowed school clothing, returns and dismissal reminders' }, // EAGLENEST_UNIFORM_LOANS_V1
          { key:'dean_dashboard', label: MODULES.dean_dashboard || 'Dean Dashboard', href:'./dean_dashboard.html', description:'Scoped behavior, attendance, incidents, MTSS and Dean follow-ups' }, // EAGLENEST_DEAN_DASHBOARD_V1
          { key:'mtss', label: MODULES.mtss || 'MTSS Case Management', href:'./mtss.html', description:'MTSS tiers, cases and interventions' },
          { key:'supervised_lunch', label: MODULES.supervised_lunch || 'Supervised Lunch', href:'./supervised_lunch.html', description:'Supervised lunch assignments' },
          { key:'reflection_hold', label: MODULES.reflection_hold || 'Reflection Hold', href:'./reflection_hold.html', description:'After-school reflection holds' },
          { key:'incident_creator', label: MODULES.incident_creator || 'Incident Creator', href:'./incident_creator.html', description:'Create and submit incident reports' },
          { key:'behavior_history', label: MODULES.behavior_history || 'Logged Behaviors', href:'./behavior_history.html', description:'Review behavior logs and teacher incident reports' },
          { key:'dreamer_of_week', label: MODULES.dreamer_of_week || 'Dreamer of the Week', href:'./dreamer_of_week.html', description:'Student recognition selections and history' },
        ]
      },
      {
        section_key: 'operations',
        title: 'Operations',
        items: [
          { key:'hallway', label: MODULES.hallway || 'Hallway Monitor', href:'./hallway.html', description:'Live student locations' },
          { key:'mass_student_finder', access_key:'hallway', label:'Mass Student Finder', href:'./mass_student_finder.html', description:'Find a list of students and group by scheduled classroom' },
          { key:'shared_student_lists', access_key:'shared_student_lists_view', label:'Shared Student Lists', href:'./shared_student_lists.html', description:'Shared retrieval boards and saved searches' },
          { key:'nurse_dashboard', label:'Nurse Dashboard', href:'./nurse_dashboard.html', description:'Authorized nurse visits, confidential documentation and pickup referrals' }, // EAGLENEST_NURSE_DASHBOARD_V30_32
          { key:'main_office', label:'Main Office Dashboard', href:'./main_office.html', description:'Main Office visits and Phone Pass arrivals' }, // EAGLENEST_MAIN_OFFICE_PHONE_V21
          { key:'offices', label:'My Offices', href:'./offices.html', description:'Office occupancy and student check-in/out' }, // EAGLENEST_OFFICES_PHASE1
          { key:'staff_pull', label: MODULES.staff_pull || 'Staff Pull', href:'./staff_pull.html', description:'Pull and release students' },
          { key:'phone_pass', label: MODULES.phone_pass || 'Phone Pass', href:'./phone_pass.html', description:'Phone checkout, pickup and return workflow' },
          { key:'phone_free_pass', label: MODULES.phone_free_pass || 'Free Phone Pass', href:'./phone_free_pass.html', description:'Build today’s one-free-pickup student list' },
          { key:'outside_lunch', label: MODULES.outside_lunch || 'Outside Lunch Eligibility', href:'./outside_lunch.html', description:'Permission slips, attendance, grades and exceptions' },
          { key:'recess_eligibility', label: MODULES.recess_eligibility || 'Recess Eligibility', href:'./recess.html', description:'Supervised recess: attendance, grades and return tracking; all grades, no slip' },
          { key:'after_school_monitor', label: MODULES.after_school_monitor || 'After-School Monitor', href:'./after_school_monitor.html', description:'After-school attendance and holds' },
          { key:'visitor_desk', label: MODULES.visitor_desk || 'Visitor Desk', href:'./visitor_desk.html', description:'Visitor check-in, queue and history' },
          { key:'early_dismissal', label: MODULES.early_dismissal || 'Early Dismissal', href:'./early_dismissal.html', description:'Student early-dismissal workflow' },
        ]
      },
      {
        section_key: 'administration',
        title: 'Administration',
        items: [
          { key:'attendance_evidence_verify', access_key:'super_admin', label: MODULES.attendance_evidence_verify || 'Attendance Evidence Verification', href:'./attendance_evidence_verify.html', description:'Temporary Super Admin: date-scoped attendance evidence validation and JSON export' }, // EAGLENEST_ATTENDANCE_EVIDENCE_VERIFY_TEMP_V1
          { key:'teacher_trace_lookup', label: MODULES.teacher_trace_lookup || 'Attendance Trace Lookup', href:'./teacher_trace_lookup.html', description:'Trace attendance submissions and diagnostics' },
          { key:'morning_arrival_repair', label: MODULES.morning_arrival_repair || 'Raw Scan Data', href:'./morning_arrival_repair.html', description:'Read-only viewer for raw D1 scan history with student, location, source and date filters' }, // EAGLENEST_RAW_SCAN_VIEWER_V1
          { key:'contact_review', label: MODULES.contact_review || 'Contact Correction Review', href:'./contact_review.html', description:'Review contact-data correction suggestions' },
          { key:'incentive_trips', label:'Incentive Trip Eligibility', href:'./incentive_trips.html', description:'Configurable behavior, attendance and grade eligibility for incentive trips' }, // EAGLENEST_INCENTIVE_TRIPS_V1
          { key:'reporting_terms', label: MODULES.reporting_terms || 'Reporting Terms', href:'./reporting_terms.html', description:'Configure quarters and academic reporting-term date ranges' }, // EAGLENEST_REPORTING_TERMS_V1
          { key:'exports', label:'Exports', href:'./exports.html', description:'Filtered historical CSV exports across EagleNEST modules' },
          { key:'fidelity_dashboard', label: MODULES.fidelity_dashboard || 'Operational Health', href:'./fidelity.html', description:'Attendance fidelity and operational health' },
          { key:'staff_fidelity_collection_health', access_key:'super_admin', label:'Staff Fidelity · Collection Health', href:'./staff_fidelity_collection_health.html', description:'Read-only collection health evidence for Staff Fidelity sources' }, // EAGLENEST_STAFF_FIDELITY_COLLECTION_HEALTH_V1
          { key:'scan_injector', label: MODULES.scan_injector || 'Scan Injector', href:'./scan_injector.html', description:'Admin scan simulation and testing' },
          // EAGLENEST_ACADEMIC_DATA_FOUNDATION_V1
          { key:'academic_data', access_key:'super_admin', label:'Academic Data Manager', href:'./academic_data.html', description:'PowerSchool academic records, historical backfill and reconciliation' },
          { key:'academic_classification', access_key:'super_admin', label:'Academic Classifications & Reconciliation', href:'./academic_classification.html', description:'Legacy imports, course and exam classification, credit review and retention' },
          { key:'academic_audit', access_key:'super_admin', label:'Academic Audit', href:'./academic_audit.html', description:'Schoolwide and individual graduation planning audits, requirements and reconciliation' },
          { key:'seal_biliteracy', access_key:'seal_biliteracy', label:'Seal of Biliteracy', href:'./seal_biliteracy.html', description:'English and Spanish proficiency points, evidence and planning' }, // EAGLENEST_SEAL_BILITERACY_V1
          // EAGLENEST_DEVICE_MANAGEMENT_V1_NAV
          { key:'device_management', access_key:'super_admin', label:'Device Management', href:'./device_management.html', description:'Chromebook inventory, in-house repairs and permanent loaner history' },
          // EAGLECAST_PHASE2A
          { key:'eaglecast_status', access_key:'super_admin', label:'EagleCast Displays', href:'./eaglecast_status.html', description:'Pair and rename the HS displays, view each display\'s check-ins and settings, and revoke a display' },
          { key:'eaglecast_display', access_key:'super_admin', label:'EagleCast Display Settings', href:'./eaglecast_display.html', description:'Per-screen caption, clock, next-bell and announcement ticker settings with a live preview (draft only)' },
          { key:'eaglecast_import', access_key:'eaglecast_bulletin_import', label:'EagleCast Bulletin Import', href:'./eaglecast_import.html', description:'Save the approved HS bulletin Google Slides URL (hs-daily feeds all three HS displays) and import/preview it for an explicit publish' }, // EAGLECAST_BULLETIN_IMPORT_DELEGATION
          { key:'eaglepage_status', access_key:'super_admin', label:'EaglePAGE · Bell System', href:'./eaglepage_status.html', description:'Read-only Algo 8301 bell-system health: connector and device status, the next scheduled event and the sound inventory' }, // EAGLEPAGE_PHASE2A
          { key:'access_control', label: MODULES.access_control || 'Access Control', href:'./access_control.html', description:'Role policies, individual overrides, effective access and audit' }, // EAGLENEST_ACCESS_CONTROL_V1
          { key:'admin_roles', label: MODULES.admin_roles || 'Role Sources', href:'./admin_roles.html', description:'Manage upstream role and allowlist memberships' },
          { key:'schedule_readiness', access_key:'super_admin', label:'Schedule Readiness', href:'./schedule_readiness.html', description:'Preflight custom schedules and inspect projected student, teacher and room assignments' }, // EAGLENEST_SCHEDULE_READINESS_V1
          { key:'diagnostic_reports', access_key:'super_admin', label:'Diagnostic Reports', href:'./diagnostic_reports.html', description:'Review staff-submitted technical errors and manage diagnostic settings' }, // EAGLENEST_HELP_DIAGNOSTICS_V1
          { key:'admin_dashboard', label: MODULES.admin || 'System Administration', href:'./index.html', description:'System mode and configuration' },
        ]
      }
    ];

    const cur = currentFile();

    const itemIsCurrent = (it) => {
      const targetFile = String(it?.href || '').split('/').pop();
      return it?.key === 'attendance_change'
        ? (cur === 'attendance_change.html' || cur === 'excused_apply.html')
        : !!(targetFile && targetFile === cur);
    };

    const savedSectionOpen = (() => {
      try {
        const raw = JSON.parse(localStorage.getItem(LS_SECTION_OPEN) || '{}');
        return raw && typeof raw === 'object' ? raw : {};
      } catch {
        return {};
      }
    })();

    const saveSectionOpen = (key, open) => {
      if (!key) return;
      savedSectionOpen[key] = !!open;
      try { localStorage.setItem(LS_SECTION_OPEN, JSON.stringify(savedSectionOpen)); } catch {}
    };

    // EAGLENEST_ACCESS_LEVELS_V2_NAV
    // When the Worker publishes an explicit capability, false must stay false.
    // Legacy fallbacks are used only during staggered frontend/Worker deployment.
    const visibleByAccess = (it) => {
      const can = access?.can || {};
      if(it.key==='uniform_loans')return !DEMO_MODE&&(can.dean_dashboard===true||can.super_admin===true||can.main_office===true||can.early_dismissal===true); // EAGLENEST_UNIFORM_LOANS_V1
      if(it.key==='schedule_readiness')return !DEMO_MODE&&access?.role==='super_admin'&&can.super_admin===true&&!access?.view_as?.active&&!access?.view_as?.read_only; // EAGLENEST_SCHEDULE_READINESS_V1
      if(it.key==='staff_fidelity_collection_health')return !DEMO_MODE&&access?.role==='super_admin'&&can.super_admin===true&&!access?.view_as?.active&&!access?.view_as?.read_only; // EAGLENEST_STAFF_FIDELITY_COLLECTION_HEALTH_V1
      if(it.key==='eaglepage_status')return !DEMO_MODE&&access?.role==='super_admin'&&can.super_admin===true&&!access?.view_as?.active&&!access?.view_as?.read_only; // EAGLEPAGE_PHASE2A
      if(it.key==='diagnostic_reports')return !DEMO_MODE&&access?.role==='super_admin'&&can.super_admin===true&&!access?.view_as?.active&&!access?.view_as?.read_only;
      // EAGLECAST_BULLETIN_IMPORT_DELEGATION: visible to Super Admin and to a delegated admin
      // holding the effective capability; hidden in Demo and in read-only View As.
      if(it.key==='eaglecast_import')return !DEMO_MODE&&can.eaglecast_bulletin_import===true&&!access?.view_as?.active&&!access?.view_as?.read_only;
      if(it.key==='counselor_academic'||it.key==='academic_programming'){const role=String(access?.role||'').trim().toLowerCase();if(role==='super_admin'&&can.super_admin===true)return true;if(can[it.key==='counselor_academic'?'academic_counseling_read':'academic_programming_read']===true)return true;if(can.counselor_dashboard!==true)return false;return role==='admin'?can.counselor_admin_review===true&&can.counselor_admin_review_academic===true:can.counselor_notes===true&&can.counselor_academic===true;}
      if(it.key==='shared_student_lists')return can.hallway===true&&can.shared_student_lists_view===true;
      if (Object.prototype.hasOwnProperty.call(can, it.key)) return can[it.key] === true;
      const accessKey = it.access_key || it.key; // EAGLENEST_DAILY_STUDENT_STATUS_V1
      if (accessKey !== it.key && Object.prototype.hasOwnProperty.call(can, accessKey)) return can[accessKey] === true;
      return !!(
        (it.key === 'gradebook_analytics' && can.grades) ||
        (it.key === 'conference_scheduler' && can.student_contacts) ||
        (it.key === 'attendance_change' && can.excused_apply) ||
        (it.key === 'morning_arrival_repair' && can.admin) || // EAGLENEST_RAW_SCAN_VIEWER_V1
        (it.key === 'esas' && !!access?.email)
      );
    };

    const appendNavLink = (parent, it) => {
      const a = document.createElement('a');
      a.className = 'ssNavLink';
      a.href = it.href;

      const left = document.createElement('span');
      left.textContent = it.label;
      a.appendChild(left);

      // Keep the useful descriptor, but move it out of the visible drawer.
      // Hover/focus still exposes it as a native tooltip/accessible label.
      if (it.description) {
        a.title = it.description;
        a.setAttribute('aria-label', `${it.label}. ${it.description}`);
      }

      if (itemIsCurrent(it)) a.setAttribute('aria-current', 'page');
      parent.appendChild(a);
    };

    const appendSection = (section) => {
      const visibleItems = section.items.filter(visibleByAccess);
      if (!visibleItems.length) return;

      const sectionHasCurrent = visibleItems.some(itemIsCurrent);

      if (section.always_open) {
        const sectionEl = document.createElement('div');
        sectionEl.className = 'ssNavSection ssNavSectionAlwaysOpen';

        const sectionTitle = document.createElement('div');
        sectionTitle.className = 'ssNavSectionTitle';
        sectionTitle.textContent = section.title;
        sectionEl.appendChild(sectionTitle);

        const body = document.createElement('div');
        body.className = 'ssNavSectionBody';
        for (const it of visibleItems) appendNavLink(body, it);
        sectionEl.appendChild(body);
        linksWrap.appendChild(sectionEl);
        return;
      }

      const details = document.createElement('details');
      details.className = 'ssNavSection ssNavSectionCollapsible';
      details.dataset.sectionKey = section.section_key;
      details.open = sectionHasCurrent || savedSectionOpen[section.section_key] === true;

      const summary = document.createElement('summary');
      summary.className = 'ssNavSectionTitle';
      const label = document.createElement('span');
      label.textContent = section.title;
      const count = document.createElement('span');
      count.className = 'ssNavSectionCount';
      count.textContent = String(visibleItems.length);
      summary.append(label, count);
      details.appendChild(summary);

      const body = document.createElement('div');
      body.className = 'ssNavSectionBody';
      for (const it of visibleItems) appendNavLink(body, it);
      details.appendChild(body);

      details.addEventListener('toggle', () => saveSectionOpen(section.section_key, details.open));
      linksWrap.appendChild(details);
    };

    for (const section of sections) appendSection(section);

    // EAGLENEST_GLOBAL_SEARCH_V1
    // Reuse the exact access-filtered page model already used by the shared nav.
    // Student and View As searches stay on their existing authenticated endpoints.
    const globalSearchPages = sections.flatMap((section) =>
      section.items
        .filter(visibleByAccess)
        .map((it) => ({
          key: it.key,
          label: it.label,
          href: it.href,
          description: it.description || '',
          section: section.title
        }))
    );
    if (!DEMO_MODE && access?.email && access.email!=='token@internal' && !access?.view_as?.active && !access?.view_as?.read_only) {
      globalSearchPages.push({key:'help_diagnostics',label:'Help & Diagnostics',href:'./help_diagnostics.html',description:'Support, technical errors, send diagnostic report',section:'Help'});
    }
    window.EAGLENEST_GLOBAL_SEARCH_CONTEXT = {
      brand: BRAND,
      access,
      pages: globalSearchPages,
      adminFetch
    };

    // EAGLENEST_HELP_DIAGNOSTICS_V1 — inbox badge, independent of optional browser push.
    if (access?.role==='super_admin' && access?.can?.super_admin===true && !DEMO_MODE && !access?.view_as?.active && !access?.view_as?.read_only) {
      const diagnosticsLabel=linksWrap.querySelector('a[href="./diagnostic_reports.html"] span');
      if(diagnosticsLabel){
        const refreshDiagnosticCount=async()=>{if(document.hidden)return;try{const r=await adminFetch('/admin/help_diagnostics?action=count');const j=await r.json();if(r.ok&&j.ok)diagnosticsLabel.textContent='Diagnostic Reports'+(j.count?' ('+Number(j.count)+' new)':'');}catch{}};
        void refreshDiagnosticCount();
        const diagnosticsTimer=setInterval(refreshDiagnosticCount,120000);
        window.addEventListener('pagehide',()=>clearInterval(diagnosticsTimer),{once:true});
      }
    }
    if (!document.getElementById('eaglenestGlobalSearchStyle')) {
      const style = document.createElement('link');
      style.id = 'eaglenestGlobalSearchStyle';
      style.rel = 'stylesheet';
      style.href = './global_search.css?v=20261007-v1';
      document.head.appendChild(style);
    }

    if (!document.getElementById('eaglenestGlobalSearchScript')) {
      const script = document.createElement('script');
      script.id = 'eaglenestGlobalSearchScript';
      script.src = './global_search.js?v=20261007-v1';
      script.addEventListener('load', () => {
        window.EAGLENEST_GLOBAL_SEARCH?.mount?.(window.EAGLENEST_GLOBAL_SEARCH_CONTEXT);
      });
      document.head.appendChild(script);
    } else {
      window.EAGLENEST_GLOBAL_SEARCH?.mount?.(window.EAGLENEST_GLOBAL_SEARCH_CONTEXT);
    }

    // ===== Collapsible external links =====
    const externalLinks = Array.isArray(access?.external_links) ? access.external_links : [];
    const safeExternalLinks = externalLinks.filter((item) => {
      const label = String(item?.label || '').trim();
      const href = String(item?.url || item?.href || '').trim();
      return !!label && /^https?:\/\//i.test(href);
    });

    if (safeExternalLinks.length) {
      const details = document.createElement('details');
      details.className = 'ssNavSection ssNavSectionCollapsible ssNavExternalSection';
      details.dataset.sectionKey = 'external_links';
      details.open = savedSectionOpen.external_links === true;

      const summary = document.createElement('summary');
      summary.className = 'ssNavSectionTitle';
      const label = document.createElement('span');
      label.textContent = 'External Links';
      const count = document.createElement('span');
      count.className = 'ssNavSectionCount';
      count.textContent = String(safeExternalLinks.length);
      summary.append(label, count);
      details.appendChild(summary);

      const body = document.createElement('div');
      body.className = 'ssNavSectionBody';
      for (const item of safeExternalLinks) {
        const labelText = String(item?.label || '').trim();
        const href = String(item?.url || item?.href || '').trim();
        const a = document.createElement('a');
        a.className = 'ssNavLink ssNavExternalLink';
        a.href = href;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        a.textContent = `${labelText} ↗`;
        a.title = 'Open external link in a new tab';
        body.appendChild(a);
      }
      details.appendChild(body);
      details.addEventListener('toggle', () => saveSectionOpen('external_links', details.open));
      linksWrap.appendChild(details);
    }

    // ===== Theme (shared) =====
    const THEME_KEY = 'ss_theme_v1';
    const LEGACY_THEME_KEYS = ['teacher_att_theme', 'staff_pull_theme'];

    function resolveTheme(){
      // 1) dataset already set?
      const cur = String(document.documentElement?.dataset?.theme || '').trim().toLowerCase();
      if (cur === 'light' || cur === 'dark') return cur;

      // 2) shared key
      let t = '';
      try { t = String(localStorage.getItem(THEME_KEY) || '').trim().toLowerCase(); } catch {}
      if (t === 'light' || t === 'dark') return t;

      // 3) migrate legacy keys
      for (const k of LEGACY_THEME_KEYS){
        try{
          const v = String(localStorage.getItem(k) || '').trim().toLowerCase();
          if (v === 'light' || v === 'dark'){
            try{ localStorage.setItem(THEME_KEY, v); }catch{}
            return v;
          }
        }catch{}
      }

      // 4) system default
      return (window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches)
        ? 'light' : 'dark';
    }

    function applyTheme(theme){
      const t = (String(theme || '').toLowerCase() === 'light') ? 'light' : 'dark';
      document.documentElement.dataset.theme = t;
      try{ localStorage.setItem(THEME_KEY, t); }catch{}
      try{ window.dispatchEvent(new CustomEvent('ss-theme-change', { detail:{ theme:t } })); }catch{}
    }

    // Ensure something is set (in case the page didn't bootstrap early)
    applyTheme(resolveTheme());

    const footer = document.createElement('div');
    footer.className = 'ssNavFooter';

    const themeBtn = document.createElement('button');
    themeBtn.className = 'ssNavBtn';
    themeBtn.type = 'button';

    const syncThemeBtn = () => {
      const t = resolveTheme();
      themeBtn.textContent = (t === 'light') ? '\u2600\ufe0f Light' : '\ud83c\udf19 Dark';
      themeBtn.title = (t === 'light') ? 'Switch to dark mode' : 'Switch to light mode';
      themeBtn.setAttribute('aria-pressed', String(t === 'light'));
    };

    syncThemeBtn();
    themeBtn.addEventListener('click', () => {
      const next = (resolveTheme() === 'light') ? 'dark' : 'light';
      applyTheme(next);
      syncThemeBtn();
    });

    // keep label in sync if another tab/page changes it
    window.addEventListener('storage', (e) => { if (e.key === THEME_KEY) syncThemeBtn(); });
    window.addEventListener('ss-theme-change', syncThemeBtn);

    // ===== Logout =====
    const logoutBtn = document.createElement('button');
    logoutBtn.className = 'ssNavBtn';
    logoutBtn.type = 'button';
    logoutBtn.textContent = 'Logout';
    logoutBtn.addEventListener('click', async () => {
      window.EagleNESTStandardOfficePopups?.stop();
      if (!DEMO_MODE) {
        try { await adminFetch('/admin/session/logout', { method: 'POST' }); } catch {}
      }
      window.EagleNESTDiagnostics?.reset();
      clearStoredAdminSessionSid();
      location.reload();
    });

    if (access?.can?.notifications) {
      const settingsLink = document.createElement('a');
      settingsLink.className = 'ssNavBtn ssNavFooterLink';
      settingsLink.href = './notifications.html';
      settingsLink.textContent = MODULES.notifications || 'My Settings';
      settingsLink.title = 'Notifications, call pop-ups, preferences and personal links';
      if (cur === 'notifications.html') settingsLink.setAttribute('aria-current', 'page');
      footer.appendChild(settingsLink);
    }
    footer.appendChild(themeBtn);
    footer.appendChild(logoutBtn);

    drawer.appendChild(title);
    drawer.appendChild(meta);
    drawer.appendChild(linksWrap);
    drawer.appendChild(footer);

    function setOpen(on) {
      const open = !!on;
      document.body.classList.toggle('ssNav-open', open);
      btn.textContent = open ? '\u2715' : '\u2630';
      btn.title = open ? 'Close navigation' : 'Open navigation';
      btn.setAttribute('aria-label', btn.title);
      try { localStorage.setItem(LS_OPEN, open ? '1' : '0'); } catch {}
    }

    btn.addEventListener('click', () => setOpen(!document.body.classList.contains('ssNav-open')));
    backdrop.addEventListener('click', () => setOpen(false));
    window.addEventListener('keydown', (e) => { if (e.key === 'Escape') setOpen(false); });

    document.body.appendChild(btn);
    document.body.appendChild(backdrop);
    document.body.appendChild(drawer);

    // restore open state
    try { if (localStorage.getItem(LS_OPEN) === '1') setOpen(true); } catch {}
  }

  // EAGLENEST_GRANDSTREAM_PHASE3_PHONE_LIVE
  // EAGLENEST_GRANDSTREAM_LIVE_SCOPE_V1
  async function bootPhoneLive(access){
    if (access?.can?.phone_dashboard !== true) return;
    if (/calls\.html$/i.test(location.pathname || '')) return;
    if (access?.view_as?.active === true || access?.view_as?.read_only === true) return;
    if (document.getElementById('eaglenestPhoneLiveScript')) return;

    // EAGLENEST_CALL_POPUP_PREF_V1
    try {
      const response = await adminFetch('/admin/calls/config', { method:'GET' });
      const config = await response.json().catch(() => null);
      if (!response.ok || !config?.ok || config?.preferences?.show_floating_popups === false) return;
    } catch {
      return; // fail closed: no floating PBX stream when preference cannot be confirmed
    }

    const script = document.createElement('script');
    script.id = 'eaglenestPhoneLiveScript';
    script.src = './phone_live.js';
    script.defer = true;
    document.head.appendChild(script);
  }

  // EAGLENEST_STANDARD_OFFICE_POPUPS_V1 — independent of Main Office / Phone Pass preferences.
  function bootStandardOfficePopup(access){
    if(DEMO_MODE||!access?.can?.standard_office_popup||!access.email)return;
    if(/\/(?:offices|esas|visitor_desk|office_kiosk)\.html$/i.test(location.pathname||''))return;
    if(document.getElementById('eaglenestStandardOfficePopupScript'))return;
    const script=document.createElement('script');
    script.id='eaglenestStandardOfficePopupScript';
    script.src='./standard_office_popups.js?v=20261209-view-as-v2';
    script.addEventListener('load',()=>window.EagleNESTStandardOfficePopups?.start(adminFetch,{account:access.email,readOnly:access?.view_as?.active===true||access?.view_as?.read_only===true}));
    document.head.appendChild(script);
  }

  async function bootPhonePickupPopup(access){
    const campuses=Array.isArray(access?.office_staff_campuses) ? access.office_staff_campuses : [];
    const mainOffice=campuses.some((value)=>String(value||'').trim().toLowerCase()==='high school');
    if(!mainOffice)return;
    // EAGLENEST_OFFICE_PHONE_POPUP_V2: arrival tasks also show on the Phone Pass page.
    if(access?.view_as?.active===true||access?.view_as?.read_only===true)return;
    if(document.getElementById('eaglenestPhonePickupPopupScript'))return;

    try{
      const response=await adminFetch('/admin/phone_pass/popup_preferences',{method:'GET'});
      const pref=await response.json().catch(()=>null);
      if(!response.ok||!pref?.ok||pref?.enabled !== true)return;
    }catch{
      return;
    }

    const script=document.createElement('script');
    script.id='eaglenestPhonePickupPopupScript';
    script.dataset.popupAccount=String(access?.email||'').trim().toLowerCase();
    script.src='./office_arrival_popups.js?v=20261208-purple-original1';
    script.defer=true;
    document.head.appendChild(script);
  }

  // EAGLENEST_PS_PERIOD_MATCHING_V1 — navigation mismatch alert
  async function showPsPeriodMatchingNotice(access){
    if(access?.can?.attendance_status !== true) return;
    if(/ps_period_matching\.html$/i.test(location.pathname||''))return;
    try{
      const r=await adminFetch('/admin/ps_period_matching',{method:'GET'});
      const j=await r.json().catch(()=>null);
      if(!r.ok||!j?.needs_review||!j.bell_schedule_id)return;
      const onceKey='ps_pm_notice_v1:'+j.date+':'+j.bell_schedule_id;
      if(sessionStorage.getItem(onceKey)==='shown')return;
      sessionStorage.setItem(onceKey,'shown');
      const box=document.createElement('aside');
      box.setAttribute('role','status');
      box.style.cssText='position:fixed;bottom:20px;right:20px;z-index:30000;max-width:360px;background:#16263d;color:#fff;border:1px solid #fbbf24;border-radius:14px;box-shadow:0 10px 35px #0005;padding:16px;font:14px system-ui,sans-serif;';
      const title=document.createElement('strong');title.textContent='PowerSchool period matching needed';
      const detail=document.createElement('p');detail.style.cssText='margin:9px 0 12px;line-height:1.45';
      detail.textContent='Today’s PowerSchool bell schedule has '+j.missing.length+' unresolved period(s). Meeting attendance pushes will wait for approval.';
      const a=document.createElement('a');a.href='./ps_period_matching.html';a.textContent='Review period matching';
      a.style.cssText='display:inline-block;color:#dbeafe;text-decoration:underline;font-weight:700';
      const close=document.createElement('button');close.type='button';close.textContent='Dismiss';
      close.style.cssText='margin-left:12px;background:transparent;color:#fff;border:1px solid #64748b;border-radius:7px;padding:5px;cursor:pointer';
      close.addEventListener('click',()=>box.remove());box.append(title,detail,a,close);document.body.append(box);
    }catch(_){}
  }

  // The inspector capability is roster-derived, not a generic teacher permission.
  // Check the same authenticated, read-only catalog that guards report requests.
  async function hydrateAfterSchoolAuditAccess(access){
    if(!access?.ok||DEMO_MODE)return;
    if(!access.can||typeof access.can!=='object')access.can={};
    access.can.after_school_attendance_audit=false; // fail closed on network errors
    if(access.can.my_rosters!==true&&access.can.admin!==true&&access.can.super_admin!==true)return;
    try{
      const response=await adminFetch('/admin/after_school_attendance_audit/rosters',{method:'GET'});
      const body=await response.json().catch(()=>null);
      access.can.after_school_attendance_audit=response.ok&&body?.ok===true&&body.can_inspect===true;
    }catch{}
  }

  async function bootNav() {
    // Poll briefly so it appears right after a user logs in via popup
    for (let i = 0; i < 40; i++) {
      const access = await getAccess();
      if (access?.ok) {
        void window.EagleNESTDiagnostics?.configure(access,adminFetch);
        const esas = await refreshEsasTakeover();
        if (esas?.active === true && esas?.incident?.incident_id) return;
        await hydrateAfterSchoolAuditAccess(access);
        // EAGLENEST_SEAL_STAFF_EVIDENCE_V11
        if(!access.can||typeof access.can!=='object')access.can={};
        access.can.seal_biliteracy=false;
        if(!DEMO_MODE&&!access.view_as?.active&&!access.view_as?.read_only){try{const r=await adminFetch('/admin/academic-audit/seal-access',{method:'GET'});const j=await r.json();access.can.seal_biliteracy=r.ok&&j.ok===true&&j.allowed===true;}catch{}}
        if (!access.can || typeof access.can !== 'object') access.can = {};
        access.can.nurse_dashboard = !DEMO_MODE && access.can.nurse_dashboard===true && access.view_as?.active!==true;
        access.can.offices = false;
        access.can.main_office = false;
        access.can.standard_office_popup = false;
        if (!DEMO_MODE) {
          try {
            const r = await adminFetch('/admin/offices/catalog', {method:'GET'});
            const j = await r.json().catch(()=>null);
            access.can.offices = r.ok && j?.can_access === true;
            access.can.main_office = r.ok && j?.can_main_office === true;
            access.can.standard_office_popup = r.ok && Array.isArray(j?.offices) && j.offices.some(o=>o.active===true&&o.assigned===true&&o.profile==='standard');
          } catch {}
        }
        mountNav(access);
        void showPsPeriodMatchingNotice(access);
        await bootPhoneLive(access);
        bootStandardOfficePopup(access);
        await bootPhonePickupPopup(access);
        // EAGLENEST_FASC_FAMILY_ARRIVALS_V1 — authenticated staff only, no demo or View As.
        if (!DEMO_MODE && access?.can?.conference_scheduler === true && !access?.view_as?.active && !access?.view_as?.read_only && !document.getElementById('eaglenestFascArrivalPopupScript')) {
          const script=document.createElement('script');
          script.id='eaglenestFascArrivalPopupScript';
          script.src='./fasc-arrival-popups.js?v=20261207-v1';
          script.addEventListener('load',()=>window.EagleNESTFascArrivalPopups?.start(adminFetch));
          document.head.appendChild(script);
        }
        return;
      }
      await sleep(500);
    }
  }

  function bootModeWatcher(){
    refreshSystemMode();
    setInterval(refreshSystemMode, 60 * 1000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshSystemMode(); });
  }

  function bootEsasTakeoverWatcher(){
    if (isEsasTakeoverExemptPage()) return;
    refreshEsasTakeover();
    setInterval(refreshEsasTakeover, ESAS_TAKEOVER_POLL_MS);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshEsasTakeover(); });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => { bootModeWatcher(); bootEsasTakeoverWatcher(); bootNav(); });
  } else {
    bootModeWatcher();
    bootEsasTakeoverWatcher();
    bootNav();
  }
})();

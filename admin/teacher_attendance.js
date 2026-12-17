// Teacher Attendance page
// - Auth: same cookie-based admin session flow as hallway.js
// - Data sources:
//    1) /admin/meeting/preview?room=...&period=...&when=mid|end  (scheduled + AttendanceDO evidence)
//    2) /admin/hallway_state  (names + current zone/location today)

const API_BASE = (document.querySelector('meta[name="api-base"]')?.content || '')
  .replace(/\/*$/, '') + '/';
const GOOGLE_CLIENT_ID = document.querySelector('meta[name="google-client-id"]')?.content || '';
const ADMIN_SESSION_KEY = 'teacher_att_admin_session_v1';
const ADMIN_SESSION_HEADER = 'x-admin-session';
const THEME_KEY = 'ss_theme_v1';
const URL_PARAMS = new URLSearchParams(window.location.search);
const DEMO_MODE = URL_PARAMS.get('demo') === '1';
const DEMO_FIXTURE_URL = './demo/teacher_attendance_demo.json';
const themeToggleBtn = document.getElementById('themeToggleBtn');

// Mobile view toggle (Attendance vs Out/In Organizer)
const VIEW_KEY = 'teacher_att_view'; // 'attendance' | 'organizer'
const SECRET_BEHAVIOR_ENDPOINT = '/admin/behavior/log';
const SECRET_BEHAVIOR_MENU_ENDPOINT = '/admin/behavior/menu';
const BEHAVIOR_RECENT_ENDPOINT = '/admin/behavior/recent';
const PHONE_PASS_CONTEXT_ENDPOINT = '/admin/phone_pass/context';
const PHONE_PASS_OPTIONS_ENDPOINT = '/admin/phone_pass/options';
const PHONE_PASS_GRANT_ENDPOINT = '/admin/phone_pass/grant';
const PHONE_PASS_SEND_BACK_ENDPOINT = '/admin/phone_pass/send_to_return';
const SECRET_BEHAVIOR_NAMESPACE = 'TASecretBehavior';
const SECRET_MENU_CACHE_PREFIX = 'ta_behavior_menu_cache_v1:';
const BEHAVIOR_LOG_FILTER_KEY = 'ta_behavior_log_filters_v1';
const INCIDENT_CREATOR_FALLBACK_URL = './incident_creator.html';
const COMMUNICATION_LOG_FALLBACK_URL = './student_contacts.html';
const DEMO_BEHAVIOR_MENU_PAYLOAD = {
  submenus: ['Positive', 'Negative', 'Incident Creator'],
  options_by_submenu: {
    Positive: ['On task', 'Helping peer', 'Strong participation'],
    Negative: ['Off task', 'Disrespectful', 'Phone out']
  },
  incident_creator: { label: 'Incident Creator', url: INCIDENT_CREATOR_FALLBACK_URL },
  ny_date: getNYDateISO_()
};
const viewToggleBtn = document.getElementById('viewToggleBtn');

// Organizer DOM (optional; only present if you added the Organizer markup in HTML)
const outInBox  = document.getElementById('outInBox');
const outInHint = document.getElementById('outInHint');
const outListEl = document.getElementById('outList');
const inListEl  = document.getElementById('inList');
const outCountEl = document.getElementById('outCount');
const inCountEl  = document.getElementById('inCount');
const rosterCountText = document.getElementById('rosterCountText');
const inClassCountText = document.getElementById('inClassCountText');
let FIDELITY_TEACHER_PAGE_LOADED = false;
let demoFixturePromise = null;
let DEMO_SESSION_STATE = null;
let DEMO_SUBMITTED_CODES = {};
let googleIdentityScriptPromise = null;

function emitTeacherFidelityEvent(eventType, extra = {}){
  if (DEMO_MODE) return;
  const currentRoom = normRoom(roomInput?.value || '');
  const currentPeriod = normPeriod(periodInput?.value || '');
  const extraMetadata = (extra && extra.metadata) || {};
  const extraEvent = { ...(extra || {}) };
  delete extraEvent.metadata;
  adminFetch('/admin/fidelity_events', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      event: {
        ...extraEvent,
        event_type: eventType,
        event_at_iso: new Date().toISOString(),
        source_app: 'admin_teacher_attendance',
        page: 'teacher_attendance',
        room: currentRoom,
        period_local: currentPeriod,
        metadata: {
          page_mode: PAGE_MODE || 'class',
          room: currentRoom,
          period_local: currentPeriod,
          ...extraMetadata
        }
      }
    })
  }).catch(() => {});
}

/******************** Secret behavior menu (persistent across refresh) ********************/
const SECRET_FLAG_KEY = 'ta_secret_behavior_enabled_v2';
const SECRET_DEFAULT_ENABLED = true;

const SECRET_MENU = {
  enabled: false,
  open: false,
  x: 0,
  y: 0,
  student: null, // { osis, name, date, room, periodLocal }
  path: [],
  el: null
};

let SECRET_BEHAVIOR_UI_STATE = 'idle';
let SECRET_BEHAVIOR_LIVE_TIMER = null;
let SECRET_BEHAVIOR_LOGGED_UNTIL = 0;
let SECRET_PHONE_STATE = {
  osis: '',
  loaded: false,
  loading: false,
  error: '',
  lockerColor: '',
  lockerNumber: '',
  phoneOut: false,
  pickupRequested: false,
  returnRequested: false,
  phoneOutSince: '',
  phoneOutByEmail: '',
  returnRequestedByEmail: ''
};
let DEMO_BEHAVIOR_LOGS = [];
let BEHAVIOR_LOG_ROWS = [];
let BEHAVIOR_LOG_CONTEXT = { date: '', room: '', periodLocal: '' };
let BEHAVIOR_LOG_ERROR = '';
let SECRET_MENU_MODEL = {
  loaded: false,
  loading: false,
  error: '',
  nyDate: '',
  fetchedAt: '',
  submenus: [],
  optionsBySubmenu: {},
  incidentCreator: {
    label: 'Incident Creator',
    url: INCIDENT_CREATOR_FALLBACK_URL
  }
};

function isSecretEnabled(){
  if (SECRET_MENU.enabled) return true;
  try {
    const raw = localStorage.getItem(SECRET_FLAG_KEY);
    if (raw === '1') return true;
    if (raw === '0') return false;
  } catch {}
  return SECRET_DEFAULT_ENABLED;
}
function setSecretEnabled(v){
  SECRET_MENU.enabled = !!v;
  try { localStorage.setItem(SECRET_FLAG_KEY, SECRET_MENU.enabled ? '1' : '0'); } catch {}
  if (!SECRET_MENU.enabled) closeSecretMenu();
  renderSecretMenu();
}

function getNYDateISO_(){
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/New_York',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).formatToParts(new Date());
    const y = parts.find(p => p.type === 'year')?.value || '';
    const m = parts.find(p => p.type === 'month')?.value || '';
    const d = parts.find(p => p.type === 'day')?.value || '';
    return `${y}-${m}-${d}`;
  } catch {
    const dt = new Date();
    const y = dt.getFullYear();
    const m = String(dt.getMonth() + 1).padStart(2, '0');
    const d = String(dt.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
}

function escapeHtml_(v){
  return String(v ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function phoneLockerLabel_(rec, fallback = true){
  const color = String(rec?.locker_color_effective ?? rec?.locker_color ?? rec?.lockerColor ?? '').trim();
  const number = String(rec?.locker_number_effective ?? rec?.locker_number ?? rec?.lockerNumber ?? '').trim();
  if (color && number) return `Locker ${color} #${number}`;
  if (color) return `Locker ${color}`;
  if (number) return `Locker #${number}`;
  return fallback ? 'Locker not assigned' : '';
}

function slugifyBehaviorPart_(v){
  return String(v || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 80);
}

function makeBehaviorEventKey_(submenu, option){
  const sub = slugifyBehaviorPart_(submenu || 'behavior');
  const opt = slugifyBehaviorPart_(option || submenu || 'event');
  if (!sub && !opt) return 'behavior_event';
  if (!sub) return opt;
  if (!opt) return sub;
  return `${sub}__${opt}`;
}

function secretMenuCacheKey_(nyDate){
  return `${SECRET_MENU_CACHE_PREFIX}${String(nyDate || '')}`;
}

function readSecretMenuCache_(nyDate){
  try {
    const raw = localStorage.getItem(secretMenuCacheKey_(nyDate));
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

function writeSecretMenuCache_(nyDate, payload){
  try {
    localStorage.setItem(secretMenuCacheKey_(nyDate), JSON.stringify(payload || {}));
  } catch {}
}

function normalizeBehaviorMenuPayload_(raw, nyDate){
  const data = raw && typeof raw === 'object' ? raw : {};

  const rawOptions = data.options_by_submenu && typeof data.options_by_submenu === 'object'
    ? data.options_by_submenu
    : {};

  const submenus = [];
  const seen = new Set();
  const addSubmenu = (v) => {
    const label = String(v || '').trim();
    if (!label) return;
    const key = label.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    submenus.push(label);
  };

  if (Array.isArray(data.submenus)) {
    for (const s of data.submenus) addSubmenu(s);
  }
  for (const k of Object.keys(rawOptions)) addSubmenu(k);

  const incidentRaw = data.incident_creator && typeof data.incident_creator === 'object'
    ? data.incident_creator
    : {};
  const incidentLabel = String(incidentRaw.label || 'Incident Creator').trim() || 'Incident Creator';
  const incidentUrl = String(incidentRaw.url || INCIDENT_CREATOR_FALLBACK_URL).trim() || INCIDENT_CREATOR_FALLBACK_URL;

  addSubmenu(incidentLabel);

  const optionsBySubmenu = {};
  for (const submenu of submenus) {
    const matchKey = Object.keys(rawOptions).find(k => String(k || '').trim().toLowerCase() === submenu.toLowerCase());
    const src = matchKey ? rawOptions[matchKey] : [];
    const opts = Array.isArray(src) ? src : [];

    const list = [];
    const optSeen = new Set();
    for (const x of opts) {
      const label = String(x || '').trim();
      if (!label) continue;
      const key = label.toLowerCase();
      if (optSeen.has(key)) continue;
      optSeen.add(key);
      list.push(label);
    }
    optionsBySubmenu[submenu] = list;
  }

  return {
    loaded: true,
    loading: false,
    error: '',
    nyDate: String(data.ny_date || nyDate || getNYDateISO_()),
    fetchedAt: String(data.fetched_at || new Date().toISOString()),
    submenus,
    optionsBySubmenu,
    incidentCreator: {
      label: incidentLabel,
      url: incidentUrl
    }
  };
}

function isIncidentCreatorSubmenu_(submenuLabel){
  const sub = String(submenuLabel || '').trim().toLowerCase();
  if (!sub) return false;
  const inc = String(SECRET_MENU_MODEL?.incidentCreator?.label || 'Incident Creator').trim().toLowerCase();
  if (sub === inc) return true;
  return sub === 'incident creator';
}

function optionsForSubmenu_(submenuLabel){
  const sub = String(submenuLabel || '').trim();
  const map = SECRET_MENU_MODEL?.optionsBySubmenu || {};
  const exact = Object.keys(map).find(k => String(k || '').trim().toLowerCase() === sub.toLowerCase());
  const arr = exact ? map[exact] : [];
  return Array.isArray(arr) ? arr : [];
}

async function ensureSecretMenuModel({ force = false } = {}){
  const nyDate = getNYDateISO_();
  if (DEMO_MODE) {
    SECRET_MENU_MODEL = normalizeBehaviorMenuPayload_({
      ...DEMO_BEHAVIOR_MENU_PAYLOAD,
      ny_date: nyDate,
      fetched_at: new Date().toISOString()
    }, nyDate);
    return SECRET_MENU_MODEL;
  }

  // Do not treat a fallback/error model as a successful live sync.
  // A pre-auth request can legitimately return no_session; once auth exists, retry.
  if (!force && SECRET_MENU_MODEL.loaded && !SECRET_MENU_MODEL.error && SECRET_MENU_MODEL.nyDate === nyDate) return SECRET_MENU_MODEL;

  if (!force) {
    const cached = readSecretMenuCache_(nyDate);
    if (cached) {
      SECRET_MENU_MODEL = normalizeBehaviorMenuPayload_(cached, nyDate);
      return SECRET_MENU_MODEL;
    }
  }

  SECRET_MENU_MODEL.loading = true;
  SECRET_MENU_MODEL.error = '';
  renderSecretMenu();

  try {
    const u = new URL(SECRET_BEHAVIOR_MENU_ENDPOINT, API_BASE);
    u.searchParams.set('ny_date', nyDate);

    const r = await adminFetch(u, { method: 'GET' });
    const data = await r.json().catch(() => ({}));
    if (!r.ok || !data?.ok) {
      throw new Error(data?.error || `behavior/menu HTTP ${r.status}`);
    }

    SECRET_MENU_MODEL = normalizeBehaviorMenuPayload_(data, nyDate);
    writeSecretMenuCache_(nyDate, data);
    return SECRET_MENU_MODEL;
  } catch (err) {
    SECRET_MENU_MODEL.loading = false;
    SECRET_MENU_MODEL.error = err?.message || String(err);
    if (!SECRET_MENU_MODEL.loaded) {
      // fallback so the menu is still usable
      SECRET_MENU_MODEL = normalizeBehaviorMenuPayload_({
        submenus: ['test', 'Incident Creator'],
        options_by_submenu: { test: ['test'] },
        incident_creator: { label: 'Incident Creator', url: INCIDENT_CREATOR_FALLBACK_URL },
        ny_date: nyDate
      }, nyDate);
      SECRET_MENU_MODEL.error = err?.message || String(err);
    }
    throw err;
  } finally {
    SECRET_MENU_MODEL.loading = false;
    if (SECRET_MENU.open) renderSecretMenu();
  }
}

function resetSecretPhoneState_(osis = ''){
  SECRET_PHONE_STATE = {
    osis: String(osis || '').trim(),
    loaded: false,
    loading: false,
    error: '',
    lockerColor: '',
    lockerNumber: '',
    phoneOut: false,
    pickupRequested: false,
    returnRequested: false,
    phoneOutSince: '',
    phoneOutByEmail: '',
    returnRequestedByEmail: ''
  };
}

function applySecretPhoneState_(state, osis = '', roster = null){
  const st = state && typeof state === 'object' ? state : {};
  SECRET_PHONE_STATE = {
    osis: String(osis || SECRET_PHONE_STATE.osis || '').trim(),
    loaded: true,
    loading: false,
    error: '',
    lockerColor: String(roster?.locker_color_effective ?? roster?.locker_color ?? ''),
    lockerNumber: String(roster?.locker_number_effective ?? roster?.locker_number ?? ''),
    phoneOut: st.phone_out === true,
    pickupRequested: st.phone_pickup_requested === true,
    returnRequested: st.phone_return_requested === true,
    phoneOutSince: String(st.phone_out_since || ''),
    phoneOutByEmail: String(st.phone_out_by_email || ''),
    returnRequestedByEmail: String(st.phone_return_requested_by_email || '')
  };
}

function applyPhoneIndicatorState_(osis, phoneOut, returnRequested = false){
  const id = String(osis || '').trim();
  if (!id) return;

  const rowData = ROW_DATA?.get?.(id);
  if (rowData) {
    rowData.phoneOutActive = !!phoneOut;
    rowData.phoneReturnRequested = !!(phoneOut && returnRequested);
  }

  document.querySelectorAll('[data-phone-icon-osis]').forEach((el) => {
    if (String(el.dataset.phoneIconOsis || '').trim() !== id) return;
    el.hidden = !phoneOut;
    el.title = returnRequested
      ? 'Student currently has their phone • return requested'
      : 'Student currently has their phone';
    el.setAttribute('aria-label', el.title);
  });
}

function makePhoneIndicator_(osis, phoneOut, returnRequested = false){
  const icon = document.createElement('span');
  icon.className = 'phoneOutIcon';
  icon.dataset.phoneIconOsis = String(osis || '').trim();
  icon.textContent = '📱';
  icon.hidden = !phoneOut;
  icon.title = returnRequested
    ? 'Student currently has their phone • return requested'
    : 'Student currently has their phone';
  icon.setAttribute('aria-label', icon.title);
  return icon;
}

async function loadSecretPhoneState_({ force = false } = {}){
  const student = SECRET_MENU.student || {};
  const osis = String(student.osis || '').trim();
  if (!osis) return null;
  if (!force && SECRET_PHONE_STATE.loading && SECRET_PHONE_STATE.osis === osis) return null;
  if (!force && SECRET_PHONE_STATE.loaded && SECRET_PHONE_STATE.osis === osis) return SECRET_PHONE_STATE;

  if (DEMO_MODE) {
    if (SECRET_PHONE_STATE.osis !== osis) resetSecretPhoneState_(osis);
    SECRET_PHONE_STATE.loaded = true;
    SECRET_PHONE_STATE.loading = false;
    renderSecretMenu();
    return SECRET_PHONE_STATE;
  }

  if (SECRET_PHONE_STATE.osis !== osis) resetSecretPhoneState_(osis);
  SECRET_PHONE_STATE.loading = true;
  SECRET_PHONE_STATE.error = '';
  renderSecretMenu();

  try {
    const u = new URL(PHONE_PASS_CONTEXT_ENDPOINT, API_BASE);
    u.searchParams.set('osis', osis);
    const r = await adminFetch(u, { method: 'GET' });
    const data = await r.json().catch(() => ({}));
    if (!r.ok || !data?.ok) throw new Error(data?.error || `phone_pass/context HTTP ${r.status}`);
    applySecretPhoneState_(data.state || null, osis, data.roster || null);
    return SECRET_PHONE_STATE;
  } catch (err) {
    SECRET_PHONE_STATE.loading = false;
    SECRET_PHONE_STATE.loaded = false;
    SECRET_PHONE_STATE.error = err?.message || String(err);
    throw err;
  } finally {
    if (SECRET_MENU.open && String(SECRET_MENU.student?.osis || '') === osis) renderSecretMenu();
  }
}

function secretPhoneMenuHtml_(baseBtnStyle, subtle){
  const ps = SECRET_PHONE_STATE || {};
  const osis = String(SECRET_MENU.student?.osis || '').trim();
  if (!osis) return '';

  const sep = '<div style="height:1px;background:rgba(255,255,255,.14);margin:6px 4px;"></div>';
  if (ps.osis !== osis || ps.loading || (!ps.loaded && !ps.error)) {
    return `${sep}<div style="${subtle}">📱 Checking phone status…</div>`;
  }
  if (ps.error) {
    return `${sep}<div style="${subtle};color:#ffb3b3;">📱 Phone status unavailable</div>`;
  }

  const status = ps.phoneOut
    ? (ps.returnRequested ? '📱 Phone out • student sent to return' : '📱 Phone out')
    : (ps.pickupRequested ? '📱 Student sent to pick up phone' : '📱 Phone in locker');
  const statusHtml = `<div style="${subtle}">${escapeHtml_(status)}</div>`;
  const lockerHtml = `<div style="${subtle};font-weight:800;">${escapeHtml_(phoneLockerLabel_({ lockerColor: ps.lockerColor, lockerNumber: ps.lockerNumber }))}</div>`;

  if (!ps.phoneOut) {
    if (ps.pickupRequested) {
      return `${sep}${statusHtml}${lockerHtml}<button data-act="phone" data-phone-action="pickup_requested" disabled style="${baseBtnStyle}font-weight:600;opacity:.55;cursor:not-allowed;">Student Sent to Pick Up Phone</button>`;
    }
    return `${sep}${statusHtml}${lockerHtml}<button data-act="phone" data-phone-action="grant" style="${baseBtnStyle}font-weight:600;">Send Student to Pickup Phone</button>`;
  }
  if (ps.returnRequested) {
    return `${sep}${statusHtml}${lockerHtml}<button data-act="phone" data-phone-action="requested" disabled style="${baseBtnStyle}font-weight:600;opacity:.55;cursor:not-allowed;">Student Sent to Return Phone</button>`;
  }
  return `${sep}${statusHtml}${lockerHtml}<button data-act="phone" data-phone-action="send_back" style="${baseBtnStyle}font-weight:600;">Send Student to Return Phone</button>`;
}

async function performSecretPhoneAction_(action){
  const student = SECRET_MENU.student || {};
  const osis = String(student.osis || '').trim();
  if (!osis) throw new Error('No student selected');

  const act = String(action || '').trim();
  if (DEMO_MODE) {
    if (act === 'grant') {
      applySecretPhoneState_({ phone_out: false, phone_pickup_requested: true, phone_pickup_requested_at: new Date().toISOString(), phone_pickup_requested_by_email: 'demo@local', phone_return_requested: false }, osis);
      applyPhoneIndicatorState_(osis, false, false);
      return { ok: true, demo: true };
    }
    if (act === 'send_back') {
      applySecretPhoneState_({ phone_out: true, phone_return_requested: true, phone_return_requested_at: new Date().toISOString(), phone_return_requested_by_email: 'demo@local' }, osis);
      applyPhoneIndicatorState_(osis, true, true);
      return { ok: true, demo: true };
    }
    return { ok: true, demo: true };
  }

  const endpoint = act === 'send_back' ? PHONE_PASS_SEND_BACK_ENDPOINT : PHONE_PASS_GRANT_ENDPOINT;
  const payload = {
    osis,
    source: 'teacher_attendance',
    room: String(student.room || ''),
    periodLocal: String(student.periodLocal || ''),
    date: String(student.date || '')
  };
  const r = await adminFetch(endpoint, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload)
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok || !data?.ok) throw new Error(data?.message || data?.error || `phone action HTTP ${r.status}`);
  await loadSecretPhoneState_({ force: true }).catch(() => {});
  applyPhoneIndicatorState_(osis, SECRET_PHONE_STATE.phoneOut, SECRET_PHONE_STATE.returnRequested);
  return data;
}

function initSecretMenu(){
  // idempotent init (avoid duplicate listeners/menu)
  if (SECRET_MENU.el) {
    SECRET_MENU.enabled = isSecretEnabled();
    renderSecretMenu();
    return;
  }

  SECRET_MENU.enabled = isSecretEnabled();

  const el = document.createElement('div');
  el.id = 'taSecretMenu';
  el.style.position = 'fixed';
  el.style.display = 'none';
  el.style.zIndex = '99999';
  el.style.minWidth = '210px';
  el.style.maxWidth = '320px';
  el.style.background = 'var(--card-bg, #111827)';
  el.style.color = 'var(--fg, #e5e7eb)';
  el.style.border = '1px solid var(--card-border, rgba(255,255,255,.18))';
  el.style.borderRadius = '10px';
  el.style.boxShadow = '0 10px 30px rgba(0,0,0,.35)';
  el.style.padding = '6px';
  el.style.backdropFilter = 'blur(6px)';
  document.body.appendChild(el);
  SECRET_MENU.el = el;

  // menu click
  el.addEventListener('click', async (e) => {
    const btn = e.target.closest('button[data-act]');
    if (!btn) return;

    const act = String(btn.getAttribute('data-act') || '').trim();
    const dec = (name) => {
      try { return decodeURIComponent(String(btn.getAttribute(name) || '')); } catch { return String(btn.getAttribute(name) || ''); }
    };

    if (act === 'phone') {
      const phoneAction = dec('data-phone-action').trim();
      if (!phoneAction || phoneAction === 'requested' || SECRET_PHONE_STATE.loading) return;
      SECRET_PHONE_STATE.loading = true;
      SECRET_PHONE_STATE.error = '';
      renderSecretMenu();
      try {
        await performSecretPhoneAction_(phoneAction);
        const nm = String(SECRET_MENU.student?.name || 'Student').trim() || 'Student';
        setStatus(true, phoneAction === 'grant' ? `Student sent to pick up phone: ${nm}` : `Phone return requested for ${nm}`);
      } catch (err) {
        SECRET_PHONE_STATE.loading = false;
        SECRET_PHONE_STATE.error = err?.message || String(err);
        setErr(SECRET_PHONE_STATE.error);
        setStatus(false, 'Phone action failed');
      } finally {
        if (SECRET_MENU.open) renderSecretMenu();
      }
      return;
    }

    if (act === 'submenu') {
      const submenu = dec('data-submenu').trim();
      if (!submenu) return;
      SECRET_MENU.path = [submenu];
      renderSecretMenu();
      return;
    }

    if (act === 'back') {
      SECRET_MENU.path = [];
      renderSecretMenu();
      return;
    }

    if (act === 'incident') {
      const url = dec('data-url').trim() || SECRET_MENU_MODEL?.incidentCreator?.url || INCIDENT_CREATOR_FALLBACK_URL;
      closeSecretMenu();
      if (DEMO_MODE) {
        setStatus(true, 'Demo incident no-op');
        return;
      }
      if (!url) {
        setErr('Incident Creator URL is not configured yet.');
        return;
      }
      const target = new URL(url, window.location.href);
      const student = SECRET_MENU.student || {};
      if (student.osis) target.searchParams.set('osis', String(student.osis));
      if (student.name) target.searchParams.set('name', String(student.name));
      if (student.date) target.searchParams.set('date', String(student.date));
      if (student.room) target.searchParams.set('room', String(student.room));
      if (student.periodLocal) target.searchParams.set('periodLocal', String(student.periodLocal));
      target.searchParams.set('source', 'teacher_attendance');
      window.location.assign(target.toString());
      return;
    }

    if (act === 'communication') {
      closeSecretMenu();
      if (DEMO_MODE) {
        setStatus(true, 'Demo communication no-op');
        return;
      }
      const target = new URL(COMMUNICATION_LOG_FALLBACK_URL, window.location.href);
      const student = SECRET_MENU.student || {};
      if (student.osis) target.searchParams.set('osis', String(student.osis));
      if (student.name) target.searchParams.set('name', String(student.name));
      if (student.date) target.searchParams.set('date', String(student.date));
      if (student.room) target.searchParams.set('room', String(student.room));
      if (student.periodLocal) target.searchParams.set('periodLocal', String(student.periodLocal));
      target.searchParams.set('source', 'teacher_attendance');
      target.searchParams.set('action', 'log-communication');
      window.location.assign(target.toString());
      return;
    }

    if (act !== 'event' && act !== 'test') return;

    const submenu = dec('data-submenu').trim();
    const option = dec('data-option').trim() || (act === 'test' ? 'test' : submenu);

    // Close immediately on click (even before network returns)
    closeSecretMenu();

    // Show pending until at least the next refresh
    clearBehaviorLiveTimer();
    SECRET_BEHAVIOR_LOGGED_UNTIL = 0;
    SECRET_BEHAVIOR_UI_STATE = 'pending';
    setStatus(true, 'Pending behavior log');

    try {
      if (act === 'test') {
        await sendSecretBehaviorTest();
      } else {
        const eventLabel = option || submenu || 'Behavior';
        const eventKey = makeBehaviorEventKey_(submenu || 'behavior', eventLabel);
        await sendSecretBehaviorEvent({
          eventKey,
          eventLabel,
          submenu,
          option: eventLabel
        });
      }
      // Keep pending text until refresh paints final status
      SECRET_BEHAVIOR_UI_STATE = 'await_refresh';
      if (DEMO_MODE) setLiveStatusFromBehaviorState();
    } catch(err){
      clearBehaviorLiveTimer();
      SECRET_BEHAVIOR_LOGGED_UNTIL = 0;
      SECRET_BEHAVIOR_UI_STATE = 'idle';
      setErr(err?.message || String(err));
      setStatus(false, 'Behavior log failed');
    }
  });

  // click-away closes
  document.addEventListener('pointerdown', (e) => {
    if (!SECRET_MENU.open) return;
    if (SECRET_MENU.el && SECRET_MENU.el.contains(e.target)) return;
    closeSecretMenu();
  }, true);

  // ESC closes
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && SECRET_MENU.open) closeSecretMenu();
  });

  // keep menu on-screen
  window.addEventListener('resize', () => {
    if (SECRET_MENU.open) renderSecretMenu();
  });

  // console-only controls
  window[SECRET_BEHAVIOR_NAMESPACE] = {
    on(){ setSecretEnabled(true); return `${SECRET_BEHAVIOR_NAMESPACE}: ON`; },
    off(){ setSecretEnabled(false); return `${SECRET_BEHAVIOR_NAMESPACE}: OFF`; },
    toggle(){ setSecretEnabled(!isSecretEnabled()); return `${SECRET_BEHAVIOR_NAMESPACE}: ${isSecretEnabled() ? 'ON' : 'OFF'}`; },
    status(){ return { enabled: isSecretEnabled(), open: SECRET_MENU.open, student: SECRET_MENU.student, path: SECRET_MENU.path, menu: SECRET_MENU_MODEL }; },
    async reloadMenu(){
      await ensureSecretMenuModel({ force: true });
      return SECRET_MENU_MODEL;
    },
    async test(osis){
      const key = String(osis || '').trim();
      if (!key) throw new Error('osis_required');
      const row = ROW_DATA.get(key);
      if (!row) throw new Error(`osis_not_in_current_view:${key}`);
      SECRET_MENU.student = {
        osis: String(row.osis || key),
        name: String(row.name || ''),
        date: String(dateText?.textContent || ''),
        room: normRoom(roomInput?.value || ''),
        periodLocal: normPeriod(periodInput?.value || '')
      };
      return sendSecretBehaviorTest();
    }
  };
}

function openSecretMenuAtEvent(ev, studentCtx){
  if (!isSecretEnabled()) return;
  ev.preventDefault();
  ev.stopPropagation();

  SECRET_MENU.open = true;
  SECRET_MENU.x = ev.clientX;
  SECRET_MENU.y = ev.clientY;
  SECRET_MENU.student = studentCtx;
  SECRET_MENU.path = [];
  resetSecretPhoneState_(studentCtx?.osis || '');
  renderSecretMenu();

  void loadSecretPhoneState_().catch(() => {
    // The behavior menu still works if phone status cannot be loaded.
  });

  void ensureSecretMenuModel().catch((err) => {
    // Keep UI usable even if menu fetch fails.
    if (SECRET_MENU.open) {
      setErr(`Behavior menu sync failed: ${err?.message || err}`);
      renderSecretMenu();
    }
  });
}

function closeSecretMenu(){
  SECRET_MENU.open = false;
  SECRET_MENU.path = [];
  if (SECRET_MENU.el) SECRET_MENU.el.style.display = 'none';
}

function renderSecretMenu(){
  const el = SECRET_MENU.el;
  if (!el) return;

  const canShow = isSecretEnabled() && SECRET_MENU.open && SECRET_MENU.student;
  if (!canShow){
    el.style.display = 'none';
    return;
  }

  const s = SECRET_MENU.student;
  const header = `
    <div style="font-size:11px;opacity:.85;padding:4px 6px 8px 6px;line-height:1.25;border-bottom:1px solid rgba(255,255,255,.14);margin-bottom:6px;">
      <div style="font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml_(s.name || '(Unknown)')}</div>
      <div style="opacity:.75;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml_(s.osis || '')}</div>
    </div>
  `;

  const baseBtnStyle = 'width:100%;text-align:left;padding:7px 8px;border:0;border-radius:6px;cursor:pointer;background:transparent;color:inherit;';
  const subtle = 'font-size:11px;opacity:.75;padding:4px 8px;';

  const loading = SECRET_MENU_MODEL.loading && !SECRET_MENU_MODEL.loaded
    ? `<div style="${subtle}">Loading behavior menu…</div>`
    : '';

  const activeSubmenu = String(SECRET_MENU.path?.[0] || '').trim();
  let body = '';

  if (activeSubmenu) {
    const opts = optionsForSubmenu_(activeSubmenu);
    const encodedSub = encodeURIComponent(activeSubmenu);

    const backBtn = `<button data-act="back" style="${baseBtnStyle}font-size:12px;opacity:.9;">← Back</button>`;
    const title = `<div style="font-size:12px;font-weight:600;opacity:.9;padding:4px 8px 6px 8px;">${escapeHtml_(activeSubmenu)}</div>`;

    let optsHtml = '';
    if (opts.length) {
      optsHtml = opts.map(opt => {
        const encodedOpt = encodeURIComponent(opt);
        return `<button data-act="event" data-submenu="${encodedSub}" data-option="${encodedOpt}" style="${baseBtnStyle}">${escapeHtml_(opt)}</button>`;
      }).join('');
    } else {
      // if submenu has no children, treat submenu itself as the event
      optsHtml = `<button data-act="event" data-submenu="${encodedSub}" data-option="${encodedSub}" style="${baseBtnStyle}">${escapeHtml_(activeSubmenu)}</button>`;
    }

    body = `${backBtn}${title}${optsHtml}`;
  } else {
    const subs = Array.isArray(SECRET_MENU_MODEL.submenus) ? SECRET_MENU_MODEL.submenus : [];

    if (!subs.length) {
      body = `
        <button data-act="test" data-submenu="test" data-option="test" style="${baseBtnStyle}">test</button>
      `;
    } else {
      body = subs.map(sub => {
        const submenu = String(sub || '').trim();
        if (!submenu) return '';

        const encodedSub = encodeURIComponent(submenu);
        const opts = optionsForSubmenu_(submenu);

        if (isIncidentCreatorSubmenu_(submenu)) {
          const url = encodeURIComponent(String(SECRET_MENU_MODEL?.incidentCreator?.url || INCIDENT_CREATOR_FALLBACK_URL));
          return `<button data-act="incident" data-submenu="${encodedSub}" data-url="${url}" style="${baseBtnStyle}">${escapeHtml_(submenu)}</button>`;
        }

        if (opts.length > 0) {
          return `<button data-act="submenu" data-submenu="${encodedSub}" style="${baseBtnStyle}display:flex;align-items:center;justify-content:space-between;"><span>${escapeHtml_(submenu)}</span><span style="opacity:.7;">›</span></button>`;
        }

        return `<button data-act="event" data-submenu="${encodedSub}" data-option="${encodedSub}" style="${baseBtnStyle}">${escapeHtml_(submenu)}</button>`;
      }).join('');
    }

    // Communication logging is a local app action, not a Behavior_Log event.
    // Keep it available beside Incident Creator even if the behavior menu payload changes.
    body += `<button data-act="communication" style="${baseBtnStyle}">Log Communication</button>`;

    // Phone control uses the same live phone-pass state as the dedicated Phone Pass page.
    // Teachers may allow pickup or request that an already-out phone be sent back;
    // Ops still performs the final Student Returned Phone step from Phone Pass.
    body += secretPhoneMenuHtml_(baseBtnStyle, subtle);
  }

  const err = SECRET_MENU_MODEL.error
    ? `<div style="${subtle};color:#ffb3b3;">Menu sync issue: ${escapeHtml_(SECRET_MENU_MODEL.error)}</div>`
    : '';

  el.innerHTML = `${header}${loading}${body}${err}`;

  // clamp to viewport with actual rendered size
  el.style.display = 'block';
  el.style.left = '0px';
  el.style.top = '0px';

  const rect = el.getBoundingClientRect();
  const w = Math.max(120, Math.ceil(rect.width || 220));
  const h = Math.max(80, Math.ceil(rect.height || 120));
  const x = Math.max(8, Math.min(SECRET_MENU.x, window.innerWidth - w - 8));
  const y = Math.max(8, Math.min(SECRET_MENU.y, window.innerHeight - h - 8));

  el.style.left = `${x}px`;
  el.style.top = `${y}px`;
}

async function sendSecretBehaviorEvent({ eventKey, eventLabel, submenu = '', option = '' } = {}){
  const s = SECRET_MENU.student;
  if (!s?.osis) throw new Error('No student selected');

  const key = String(eventKey || '').trim().toLowerCase();
  const label = String(eventLabel || '').trim() || key;
  if (!key) throw new Error('event_required');

  const payload = {
    date: String(s.date || ''),
    room: String(s.room || ''),
    periodLocal: String(s.periodLocal || ''),
    osis: String(s.osis || ''),
    name: String(s.name || ''),
    eventKey: key,
    eventLabel: label,
    source: 'teacher_attendance_secret_menu',
    whenISO: new Date().toISOString(),
    meta: {
      ui: 'secret_menu',
      ver: 2,
      submenu: String(submenu || ''),
      option: String(option || label || '')
    }
  };

  if (DEMO_MODE) {
    const demoEntry = { ...payload, demo: true, loggedAtISO: new Date().toISOString() };
    DEMO_BEHAVIOR_LOGS.push(demoEntry);
    window.__TA_DEMO_BEHAVIOR_LOGS = DEMO_BEHAVIOR_LOGS;
    appendBehaviorLogEntry_(demoEntry, { expandIfFirst: true });
    return { ok: true, demo: true, noop: true };
  }

  const r = await adminFetch(SECRET_BEHAVIOR_ENDPOINT, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload)
  });

  const data = await r.json().catch(() => ({}));
  if (!r.ok || !data?.ok) {
    throw new Error(data?.error || `behavior/log HTTP ${r.status}`);
  }
  appendBehaviorLogEntry_(data?.behavior_log || {
    ...payload,
    submission_id: data?.submission_id || '',
    behavior_id: data?.behavior_id || '',
    event_key: key,
    event_label: label
  }, { expandIfFirst: true });
  return data;
}

async function sendSecretBehaviorTest(){
  return sendSecretBehaviorEvent({
    eventKey: 'test',
    eventLabel: 'test',
    submenu: 'test',
    option: 'test'
  });
}

function behaviorLogContext_(date, room, periodLocal){
  return {
    date: String(date || '').trim(),
    room: normRoom(room),
    periodLocal: normPeriod(periodLocal)
  };
}

function sameBehaviorLogContext_(a, b){
  return String(a?.date || '').trim() === String(b?.date || '').trim()
    && normRoom(a?.room || '').toLowerCase() === normRoom(b?.room || '').toLowerCase()
    && normPeriod(a?.periodLocal || '').toLowerCase() === normPeriod(b?.periodLocal || '').toLowerCase();
}

function normalizeBehaviorLogRow_(row){
  const src = row && typeof row === 'object' ? row : {};
  const meta = src.meta && typeof src.meta === 'object' && !Array.isArray(src.meta) ? src.meta : {};
  return {
    submission_id: String(src.submission_id || src.submissionId || '').trim(),
    behavior_id: String(src.behavior_id || src.behaviorId || '').trim(),
    whenISO: String(src.whenISO || src.when_iso || src.loggedAtISO || new Date().toISOString()).trim(),
    date: String(src.date || '').trim(),
    room: normRoom(src.room || ''),
    periodLocal: normPeriod(src.periodLocal || src.period_local || src.period || ''),
    osis: String(src.osis || '').trim(),
    name: String(src.name || '').trim(),
    event_key: String(src.event_key || src.eventKey || '').trim(),
    event_label: String(src.event_label || src.eventLabel || src.event_key || src.eventKey || '').trim(),
    actor_email: String(src.actor_email || src.actorEmail || '').trim(),
    submenu: String(src.submenu || meta.submenu || '').trim(),
    option: String(src.option || meta.option || '').trim()
  };
}

function behaviorLogRowMatchesContext_(row, ctx){
  const r = normalizeBehaviorLogRow_(row);
  return sameBehaviorLogContext_(r, ctx);
}

function behaviorLogRowId_(row){
  const r = normalizeBehaviorLogRow_(row);
  return r.behavior_id || r.submission_id || `${r.whenISO}|${r.osis}|${r.event_key}`;
}

function behaviorLogCategory_(row){
  const r = normalizeBehaviorLogRow_(row);
  const text = `${r.submenu} ${r.event_key} ${r.event_label}`.toLowerCase();
  if (text.includes('positive')) return 'positive';
  if (text.includes('negative')) return 'negative';
  return 'other';
}

function getBehaviorLogFilters_(){
  try {
    const raw = localStorage.getItem(BEHAVIOR_LOG_FILTER_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    if (parsed && typeof parsed === 'object') {
      return {
        positive: parsed.positive !== false,
        negative: parsed.negative !== false
      };
    }
  } catch {}
  return { positive: true, negative: true };
}

function setBehaviorLogFilters_(filters){
  const next = {
    positive: filters?.positive !== false,
    negative: filters?.negative !== false
  };
  try { localStorage.setItem(BEHAVIOR_LOG_FILTER_KEY, JSON.stringify(next)); } catch {}
  renderBehaviorLogSection_();
}

function behaviorLogRowVisible_(row, filters = getBehaviorLogFilters_()){
  const category = behaviorLogCategory_(row);
  if (category === 'positive') return filters.positive !== false;
  if (category === 'negative') return filters.negative !== false;
  return true;
}

function sortBehaviorLogRows_(rows){
  return [...rows].sort((a, b) => {
    const at = String(a?.whenISO || '');
    const bt = String(b?.whenISO || '');
    return bt.localeCompare(at) || String(b?.submission_id || '').localeCompare(String(a?.submission_id || ''));
  });
}

function setBehaviorLogRows_(ctx, rows){
  BEHAVIOR_LOG_CONTEXT = behaviorLogContext_(ctx?.date, ctx?.room, ctx?.periodLocal);
  BEHAVIOR_LOG_ROWS = sortBehaviorLogRows_((Array.isArray(rows) ? rows : []).map(normalizeBehaviorLogRow_));
  BEHAVIOR_LOG_ERROR = '';
  renderBehaviorLogSection_();
}

function appendBehaviorLogEntry_(row, { expandIfFirst = false } = {}){
  const normalized = normalizeBehaviorLogRow_(row);
  const ctx = behaviorLogContext_(normalized.date, normalized.room, normalized.periodLocal);
  if (!ctx.date || !ctx.room || !ctx.periodLocal) return;
  if (!sameBehaviorLogContext_(ctx, BEHAVIOR_LOG_CONTEXT)) {
    BEHAVIOR_LOG_CONTEXT = ctx;
    BEHAVIOR_LOG_ROWS = [];
  }
  const id = behaviorLogRowId_(normalized);
  const next = BEHAVIOR_LOG_ROWS.filter((item) => behaviorLogRowId_(item) !== id);
  next.unshift(normalized);
  BEHAVIOR_LOG_ROWS = sortBehaviorLogRows_(next).slice(0, 200);
  BEHAVIOR_LOG_ERROR = '';
  if (expandIfFirst && BEHAVIOR_LOG_ROWS.length === 1) {
    const category = behaviorLogCategory_(normalized);
    const filters = getBehaviorLogFilters_();
    if (category === 'positive' && filters.positive === false) {
      setBehaviorLogFilters_({ ...filters, positive: true });
      return;
    }
    if (category === 'negative' && filters.negative === false) {
      setBehaviorLogFilters_({ ...filters, negative: true });
      return;
    }
  }
  renderBehaviorLogSection_();
}

function clearBehaviorLogSection_(){
  BEHAVIOR_LOG_ROWS = [];
  BEHAVIOR_LOG_CONTEXT = { date: '', room: '', periodLocal: '' };
  BEHAVIOR_LOG_ERROR = '';
  renderBehaviorLogSection_();
}

function renderBehaviorLogSection_(){
  if (!behaviorLogBox || !behaviorLogList) return;
  const hasRows = BEHAVIOR_LOG_ROWS.length > 0;
  const hasError = !!BEHAVIOR_LOG_ERROR;
  behaviorLogBox.hidden = !hasRows && !hasError;
  if (behaviorLogBox.hidden) return;

  const filters = getBehaviorLogFilters_();
  const visibleRows = BEHAVIOR_LOG_ROWS.filter((row) => behaviorLogRowVisible_(row, filters));
  if (behaviorLogCount) {
    behaviorLogCount.textContent = visibleRows.length === BEHAVIOR_LOG_ROWS.length
      ? `${BEHAVIOR_LOG_ROWS.length} logged`
      : `${visibleRows.length} shown • ${BEHAVIOR_LOG_ROWS.length} logged`;
  }
  if (behaviorLogPositiveBtn) {
    behaviorLogPositiveBtn.textContent = filters.positive ? 'Positive: Hide' : 'Positive: Show';
    behaviorLogPositiveBtn.setAttribute('aria-pressed', String(filters.positive));
  }
  if (behaviorLogNegativeBtn) {
    behaviorLogNegativeBtn.textContent = filters.negative ? 'Negative: Hide' : 'Negative: Show';
    behaviorLogNegativeBtn.setAttribute('aria-pressed', String(filters.negative));
  }

  behaviorLogList.hidden = false;

  if (hasError) {
    behaviorLogList.innerHTML = `<div class="behaviorLogEmpty">${escapeHtml_(BEHAVIOR_LOG_ERROR)}</div>`;
    return;
  }

  if (!hasRows) {
    behaviorLogList.innerHTML = '<div class="behaviorLogEmpty">No behaviors logged yet.</div>';
    return;
  }

  if (!visibleRows.length) {
    behaviorLogList.innerHTML = '<div class="behaviorLogEmpty">Positive and negative behaviors are hidden.</div>';
    return;
  }

  behaviorLogList.innerHTML = visibleRows.map((row) => {
    const r = normalizeBehaviorLogRow_(row);
    const eventLabel = r.event_label || r.event_key || 'Behavior';
    const name = r.name || '(Unknown)';
    const details = [
      r.osis,
      fmtClock(r.whenISO),
      r.submenu && r.submenu !== eventLabel ? r.submenu : ''
    ].filter(Boolean).join(' • ');
    return `
      <div class="behaviorLogItem">
        <div class="behaviorLogMain">
          <div class="behaviorLogName">${escapeHtml_(name)}</div>
          <div class="behaviorLogMeta">${escapeHtml_(details)}</div>
        </div>
        <div class="behaviorLogEvent">${escapeHtml_(eventLabel)}</div>
      </div>
    `;
  }).join('');
}

async function refreshBehaviorLogForContext_(ctx){
  const scope = behaviorLogContext_(ctx?.date, ctx?.room, ctx?.periodLocal);
  if (!scope.date || !scope.room || !scope.periodLocal || PAGE_MODE === 'after_school') {
    clearBehaviorLogSection_();
    return;
  }

  BEHAVIOR_LOG_CONTEXT = scope;

  if (DEMO_MODE) {
    const rows = DEMO_BEHAVIOR_LOGS
      .map(normalizeBehaviorLogRow_)
      .filter((row) => behaviorLogRowMatchesContext_(row, scope));
    setBehaviorLogRows_(scope, rows);
    return;
  }

  const u = new URL(BEHAVIOR_RECENT_ENDPOINT, API_BASE);
  u.searchParams.set('date', scope.date);
  u.searchParams.set('room', scope.room);
  u.searchParams.set('periodLocal', scope.periodLocal);
  u.searchParams.set('limit', '100');

  try {
    const r = await adminFetch(u, { method: 'GET' });
    const data = await r.json().catch(() => ({}));
    if (!r.ok || !data?.ok) throw new Error(data?.error || `behavior/recent HTTP ${r.status}`);
    setBehaviorLogRows_(scope, Array.isArray(data.rows) ? data.rows : []);
  } catch (err) {
    BEHAVIOR_LOG_ERROR = `Logged behaviors could not load: ${err?.message || err}`;
    renderBehaviorLogSection_();
  }
}

// Last rendered context (for organizer view)
let LAST_CTX = null;           // { date, room, period }
let LAST_SESSION_STATE = null; // object returned by /admin/class_session/state
let LAST_SESSION_STATE_READY = false;

function getTheme(){
  const t = String(document.documentElement?.dataset?.theme || '').trim().toLowerCase();
  return (t === 'light') ? 'light' : 'dark';
}

function setTheme(theme){
  const t = (String(theme || '').toLowerCase() === 'light') ? 'light' : 'dark';
  document.documentElement.dataset.theme = t;
  try{ localStorage.setItem(THEME_KEY, t); }catch{}
  updateThemeToggleUI();
}

function updateThemeToggleUI(){
  if(!themeToggleBtn) return;
  const t = getTheme();
  themeToggleBtn.textContent = (t === 'light') ? '☀️ Light' : '🌙 Dark';
  themeToggleBtn.title = (t === 'light') ? 'Switch to dark mode' : 'Switch to light mode';
  themeToggleBtn.setAttribute('aria-pressed', String(t === 'light'));
}

function initThemeToggle(){
  if(!themeToggleBtn) return;
  // dataset is set early in HTML; just sync UI + wire click handler
  updateThemeToggleUI();
  themeToggleBtn.addEventListener('click', () => {
    setTheme(getTheme() === 'light' ? 'dark' : 'light');
  });
}

/******************** Mobile view toggle + Organizer ********************/
function isMobileNow(){
  try { return window.matchMedia('(max-width: 900px)').matches; } catch { return false; }
}
function getView(){
  const v = String(localStorage.getItem(VIEW_KEY) || 'attendance').toLowerCase().trim();
  return (v === 'organizer') ? 'organizer' : 'attendance';
}
function setView(v){
  const vv = (String(v||'').toLowerCase().trim() === 'organizer') ? 'organizer' : 'attendance';
  localStorage.setItem(VIEW_KEY, vv);
  applyView();
}
function applyView(){
  // Mobile-only behavior; desktop always stays in table view
  if (!isMobileNow()) {
    if (tableBox) tableBox.style.display = '';
    if (outInBox) outInBox.style.display = DEMO_MODE ? 'block' : 'none';
    return;
  }
  const v = getView();
  const bulkBar = document.getElementById('bulkBar');
  
  if (bulkBar) bulkBar.style.display = (v === 'attendance') ? '' : 'none';
  if (tableBox) tableBox.style.display = (v === 'attendance') ? '' : 'none';
  if (outInBox) outInBox.style.display = (v === 'organizer') ? 'block' : 'none';

  // Optional: swap label/icon so it's obvious what you'll switch to
  if (viewToggleBtn) viewToggleBtn.textContent = (v === 'organizer') ? '📋 Attendance' : '🧭 Organizer';

  if (v === 'organizer') renderOutInOrganizer();
}
function initViewToggle(){
  if (!viewToggleBtn) return; // user hasn't added the HTML button
  viewToggleBtn.addEventListener('click', () => {
    setView(getView() === 'organizer' ? 'attendance' : 'organizer');
  });

  // Re-apply view if screen size changes
  try{
    const mq = window.matchMedia('(max-width: 900px)');
    mq.addEventListener?.('change', applyView);
  }catch(_){}

  applyView();
}

function getSessionOutRec(osis){
  const key = String(osis || '').trim();
  if (!key) return null;

  // The Worker owns effective ClassSession semantics. Prefer its normalized
  // projection so every consumer agrees that "no first-in" means OUT since the
  // scheduled bell. Keep the fallback for a rolling deploy against an older
  // Worker.
  const effective = LAST_SESSION_STATE?.effective_out_by_osis?.[key] || null;
  if (effective) return effective;

  const rec = LAST_SESSION_STATE?.students?.[key] || null;
  if (!rec && LAST_SESSION_STATE?.effective_default_out) {
    return LAST_SESSION_STATE.effective_default_out;
  }
  if (rec?.out?.isOut) return rec.out;
  if (!rec?.firstInISO && LAST_SESSION_STATE?.default_out_since_iso) {
    return { isOut:true, outSinceISO:LAST_SESSION_STATE.default_out_since_iso, reason:'period_start_no_in', derived:true };
  }
  return rec?.out || null;
}
function applyToggleResultToSessionState(state, osis, res){
  if (!state || !osis || !res) return;
  const key = String(osis || '').trim();
  if (!key) return;
  state.students = state.students || {};
  state.students[key] = state.students[key] || { osis:key };
  state.students[key].out = state.students[key].out || {};
  state.students[key].out.isOut = !!res.isOut;
  if (res.isOut && res.outSinceISO) state.students[key].out.outSinceISO = res.outSinceISO;
  else delete state.students[key].out.outSinceISO;

  state.effective_out_by_osis = state.effective_out_by_osis || {};
  state.effective_out_by_osis[key] = {
    isOut: !!res.isOut,
    outSinceISO: res.isOut ? (res.outSinceISO || null) : null,
    reason: res.isOut ? 'teacher_toggle' : '',
    source: 'teacher',
    byEmail: '',
    derived: false
  };
}

function isStudentOut(osis){
  const o = getSessionOutRec(osis);
  return !!(o && o.isOut);
}
function getOutSince(osis){
  const o = getSessionOutRec(osis);
  return o?.outSinceISO || null;
}


function getSessionFirstInISO(osis){
  const key = String(osis || '').trim();
  if (!key) return null;
  return LAST_SESSION_STATE?.students?.[key]?.firstInISO || null;
}
function hasSessionFirstIn(osis){
  return !!getSessionFirstInISO(osis);
}

function zoneBlocksOutIn(_zone){
  // Holds/Staff Pull are obligations, not physical location. They never disable
  // a teacher's explicit Out/In observation after attendance has been submitted.
  return false;
}

function renderTeacherClassCounts({ total = null, inClass = null } = {}){
  const hasTotalOverride = total !== null && total !== undefined && Number.isFinite(Number(total));
  const rosterTotal = hasTotalOverride
    ? Number(total)
    : (Array.isArray(lastMergedRows) ? lastMergedRows.length : 0);

  if (rosterCountText) rosterCountText.textContent = `Roster: ${rosterTotal}`;

  if (!inClassCountText) return;
  const hasInClassOverride = inClass !== null && inClass !== undefined && Number.isFinite(Number(inClass));
  if (hasInClassOverride) {
    inClassCountText.textContent = `In class: ${Number(inClass)}`;
    return;
  }
  if (PAGE_MODE !== 'class' || !LAST_SESSION_STATE_READY) {
    inClassCountText.textContent = 'In class: —';
    return;
  }

  const rows = Array.isArray(lastMergedRows) ? lastMergedRows : [];
  let count = 0;
  for (const row of rows) {
    const osis = String(row?.osis || '').trim();
    if (osis && hasSessionFirstIn(osis) && !isStudentOut(osis)) count += 1;
  }
  inClassCountText.textContent = `In class: ${count}`;
}

// Organizer renderer: OUT first, then IN.
function renderOutInOrganizer(){
  if (!outInBox || !outListEl || !inListEl) return;

  // Need a recently-rendered table context (room/period/date)
  const ctx = LAST_CTX || {
    date: (dateText?.textContent || ''),
    room: normRoom(roomInput?.value || ''),
    period: normPeriod(periodInput?.value || '')
  };

  const date = String(ctx.date || '').trim();
  const room = String(ctx.room || '').trim();
  const period = String(ctx.period || '').trim();

  // Same gating as the table column
  const cur = String(CURRENT_PERIOD_LOCAL || '').trim();
  const arrival = String(ARRIVAL_PERIOD_LOCAL || '').trim();
  const allowOutIn = isOutInOpenPeriod(period);

  const merged = Array.isArray(lastMergedRows) ? lastMergedRows : [];
  const outs = [];
  const ins  = [];

  for (const r of merged){
    const osis = String(r?.osis || '').trim();
    if (!osis) continue;
    const out = isStudentOut(osis);
    const item = { r, osis, isOut: out, outSinceISO: getOutSince(osis) };
    (out ? outs : ins).push(item);
  }

  // Hint
  if (outInHint){
    if (!allowOutIn) {
      outInHint.textContent =
        `Out/In is enabled only for the active period or the next Arrival Window.\nSelected: P${period || '—'} • Current: P${cur || '—'} • Arrival: P${arrival || '—'}`;
    } else if (isArrivalPeriod(period)) {
      outInHint.textContent = `Arrival Open for P${period}. Positive early check-ins may use Out/In after first-IN.`;
    } else {
      outInHint.textContent = `Out/In is enabled (current period P${cur}). OUT students appear first.`;
    }
  }

  if (outCountEl) outCountEl.textContent = String(outs.length);
  if (inCountEl)  inCountEl.textContent  = String(ins.length);
  renderTeacherClassCounts();

  function makeRow({ r, osis, isOut, outSinceISO }){
    const wrap = document.createElement('div');
    wrap.className = 'outInRow ' + (isOut ? 'outInRow--out' : 'outInRow--in');

    const info = document.createElement('div');
    info.className = 'outInInfo';

    const nm = document.createElement('div');
    nm.className = 'outInName';
    nm.textContent = r?.name || '(Unknown)';

    const meta = document.createElement('div');
    meta.className = 'outInMeta';
    const code = (r?.chosen || 'A');
    const tail = outSinceISO ? ` • since ${outSinceISO}` : '';
    meta.textContent = `${osis} • ${codeLabel(code)}${tail}`;

    const nameLine = document.createElement('div');
    nameLine.className = 'outInNameLine';
    nameLine.appendChild(nm);
    nameLine.appendChild(makePhoneIndicator_(osis, r?.phoneOutActive, r?.phoneReturnRequested));

    info.appendChild(nameLine);
    info.appendChild(meta);

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn btn-mini ' + (isOut ? 'btn-in' : 'btn-out');
    btn.dataset.osis = String(osis || '').trim();
    btn.textContent = (isOut && outSinceISO) ? `IN ${elapsedFromISO(outSinceISO)}` : (isOut ? 'IN' : 'OUT');

    const codeIsPL = isClassPresenceCode(code);
    const hasFirstIn = hasSessionFirstIn(osis);
    const blocked = zoneBlocksOutIn(r?.zone);
    const canToggle = allowOutIn && codeIsPL && hasFirstIn && !blocked;
    btn.disabled = !canToggle;
    btn.title = canToggle
      ? ((isOut && outSinceISO) ? `Out since ${outSinceISO}` : 'Toggle Out/In')
      : (blocked
          ? 'Disabled while student is With Staff'
          : (!allowOutIn
              ? 'Pick the active period or Arrival Window to enable Out/In'
              : (!codeIsPL
                  ? 'Mark Present, Late, or Excused Late to enable Out/In'
                  : 'Submit Present/Late/Excused Late first, or have the student scan the classroom kiosk')));

    btn.addEventListener('click', async () => {
      if (btn.disabled) return;
      btn.disabled = true;
      const beforeLabel = btn.textContent;
      btn.textContent = 'Saving…';
      try{
        const res = await toggleClassSessionOutIn({ date, room, periodLocal: period, osis });

        if (!LAST_SESSION_STATE) LAST_SESSION_STATE = { ok:true, students:{}, effective_out_by_osis:{} };
        applyToggleResultToSessionState(LAST_SESSION_STATE, osis, res);
        LAST_SESSION_STATE_READY = true;

        // Update table row button too (if present)
        const ui = ROW_UI.get(osis);
        if (ui?.outInBtn){
          ui.outInBtn.className = 'btn btn-mini ' + (res.isOut ? 'btn-in' : 'btn-out');
          ui.outInBtn.textContent = outBtnLabelFor(osis);
          ui.outInBtn.dataset.toggleTitle =
            (res.isOut && res.outSinceISO) ? `Out since ${res.outSinceISO}` : 'Toggle Out/In';

          const rowRec = ROW_DATA.get(osis);
          const codeIsPL = isClassPresenceCode(rowRec?.chosen);
          const hasFirstIn = hasSessionFirstIn(osis);
          const blocked = zoneBlocksOutIn(rowRec?.zone);
          const canToggleNow = allowOutIn && codeIsPL && hasFirstIn && !blocked;
          ui.outInBtn.disabled = !canToggleNow;
          ui.outInBtn.title = canToggleNow
            ? (ui.outInBtn.dataset.toggleTitle || 'Toggle Out/In')
            : (blocked
                ? 'Disabled while student is With Staff'
                : (!allowOutIn
                    ? 'Pick the active period or Arrival Window to enable Out/In'
                    : (!codeIsPL
                        ? 'Mark Present, Late, or Excused Late to enable Out/In'
                        : 'Submit Present/Late/Excused Late first, or have the student scan the classroom kiosk')));
        }

        renderOutInOrganizer(); // reorder OUT/IN groups
        setErr('');
        setStatus(true, `${r?.name || osis} marked ${res.isOut ? 'OUT' : 'IN'}${res.historical_closeout ? ' (period closeout)' : ''}.`);
      } catch(e){
        setErr(e?.message || String(e));
        setStatus(false, 'Error');

        // restore enabled state if still allowed
        const rowRec = ROW_DATA.get(osis) || r;
        const codeNow = (rowRec?.chosen || 'A');
        const codeIsPL = isClassPresenceCode(codeNow);
        const hasFirstIn = hasSessionFirstIn(osis);
        const blocked = zoneBlocksOutIn(rowRec?.zone);
        const canToggleNow = allowOutIn && codeIsPL && hasFirstIn && !blocked;
        btn.disabled = !canToggleNow;
        if (!canToggleNow) {
          btn.title = blocked
            ? 'Disabled while student is With Staff'
            : (!allowOutIn
                ? 'Pick the active period or Arrival Window to enable Out/In'
                : (!codeIsPL
                    ? 'Mark Present, Late, or Excused Late to enable Out/In'
                    : 'Submit Present/Late/Excused Late first, or have the student scan the classroom kiosk'));
        }
        if (btn.textContent === 'Saving…') btn.textContent = beforeLabel;
      }
    });

    wrap.appendChild(info);
    wrap.appendChild(btn);
    return wrap;
  }

  outListEl.innerHTML = '';
  inListEl.innerHTML  = '';

  for (const it of outs) outListEl.appendChild(makeRow(it));
  for (const it of ins)  inListEl.appendChild(makeRow(it));
}

const loginCard  = document.getElementById('loginCard');
const loginOut   = document.getElementById('loginOut');
const appShell   = document.getElementById('appShell');
const demoBanner = document.getElementById('demoBanner');

const statusDot  = document.getElementById('statusDot');
const statusText = document.getElementById('statusText');
const dateText   = document.getElementById('dateText');
const refreshText= document.getElementById('refreshText');
const currentPeriodText = document.getElementById('currentPeriodText');
const chairReminder = document.getElementById('chairReminder');
const attendanceReadOnlyNotice = document.getElementById('attendanceReadOnlyNotice');
const resourceBookingNotice = document.getElementById('resourceBookingNotice');
const tableBox = document.getElementById('tableBox');
const outInHeader = document.getElementById('outInHeader');

const roomInput  = document.getElementById('roomInput');
const periodInput= document.getElementById('periodInput');
const afterSchoolActivityField=document.getElementById('afterSchoolActivityField'); // EAGLENEST_MY_ROSTER_SPECIAL_ACTIONS_V1
const afterSchoolActivityInput=document.getElementById('afterSchoolActivityInput');
const afterSchoolExtraBox=document.getElementById('afterSchoolExtraBox');
const afterSchoolExtraSearch=document.getElementById('afterSchoolExtraSearch');
const afterSchoolExtraResults=document.getElementById('afterSchoolExtraResults');
// const whenSelect = document.getElementById('whenSelect');
const refreshBtn = document.getElementById('refreshBtn');
const submitBtn = document.getElementById('submitBtn');
const submitBtnBottom = document.getElementById('submitBtnBottom');

// After-school toggle button (only visible during after-school window)
const afterSchoolBtn = document.getElementById('afterSchoolBtn');
const periodField = document.getElementById('periodField');

// Table header cells (for mode-specific labels)
const thSel = document.getElementById('thSel');
const thStudent = document.getElementById('thStudent');
const thOsis = document.getElementById('thOsis');
const thCode = document.getElementById('thCode');
const thScan = document.getElementById('thScan');

const selectAllCb = document.getElementById('selectAllCb');
const bulkSelectedCountEl = document.getElementById('bulkSelectedCount');
const bulkCodeSelect = document.getElementById('bulkCodeSelect');

const errBox     = document.getElementById('errBox');
const optionsDiagBox = document.getElementById('optionsDiag');
const subtitleRight = document.getElementById('subtitleRight');
const rowsEl     = document.getElementById('rows');
const behaviorLogBox = document.getElementById('behaviorLogBox');
const behaviorLogPositiveBtn = document.getElementById('behaviorLogPositiveBtn');
const behaviorLogNegativeBtn = document.getElementById('behaviorLogNegativeBtn');
const behaviorLogCount = document.getElementById('behaviorLogCount');
const behaviorLogList = document.getElementById('behaviorLogList');

const DEBUG = false;
const debugEl = document.getElementById('debugLog');

let IS_AUTHED = false;
let CURRENT_PERIOD_LOCAL = ''; // active period only
let ARRIVAL_PERIOD_LOCAL = ''; // next period during passing/arrival window

// ---------- After-school teacher view (room-only) ----------
const MODE_KEY = 'teacher_att_mode_v1'; // 'class' | 'after_school'
const AS_ROOM_KEY = 'teacher_att_as_room';
const AS_ACTIVITY_KEY='teacher_att_as_activity'; // EAGLENEST_MY_ROSTER_SPECIAL_ACTIONS_V1
let PAGE_MODE = 'class';
let AFTER_SCHOOL_ELIGIBLE = false;      // Worker schedule says we're in after-school window
let AFTER_SCHOOL_OPTS_CACHE = null;     // /admin/after_school/options
let AFTER_SCHOOL_ACTIVITIES_CACHE=[];
let LAST_CLASS_PICK = { room: '', period: '' };

// Real advisor-mode periods (backend buckets by advisor label)
const ADVISOR_PERIODS = new Set(['FM1','FM2','ADV']);

// Lunch periods: UI shows advisor label, but API calls must use the real room (Caf / 315 / etc)
const LUNCH_ADVISOR_UI_PERIODS = new Set(['LCH1','LCH2']);

let TEACHER_OPTS_CACHE = null;

const roomLabelEl = document.querySelector('label[for="roomInput"]');
const physicalRoomField = document.getElementById('physicalRoomField');
const physicalRoomText = document.getElementById('physicalRoomText');

// Advisor names are UI labels. Backend attendance/ClassSession buckets always use physical rooms.
let UI_ADVISOR_LABEL = '';
let UI_LUNCH_ADVISOR_LABEL = '';

function periodKey(p){
  return String(p||'').trim().toUpperCase();
}

function isAdvisorPeriod(p){
  return ADVISOR_PERIODS.has(periodKey(p));
}

function isLunchAdvisorUiPeriod(p){
  return LUNCH_ADVISOR_UI_PERIODS.has(periodKey(p));
}

function periodOptionFor(periodLocal){
  const key = String(periodLocal || '').trim();
  const items = Array.isArray(TEACHER_OPTS_CACHE?.period_options) ? TEACHER_OPTS_CACHE.period_options : [];
  return items.find((item) => String(item?.value ?? '') === key) || null;
}

function periodPhaseFor(periodLocal){
  return String(periodOptionFor(periodLocal)?.phase || '').trim().toLowerCase();
}

function isAttendancePeriodEditable(periodLocal){
  const p = String(periodLocal || '').trim();
  if (!p) return false;
  const item = periodOptionFor(p);
  // Compatibility fallback: older option payloads may not include `editable`.
  // The Worker submit endpoint remains authoritative and rejects future writes.
  if (!item || typeof item !== 'object') return true;
  if (typeof item.editable === 'boolean') return item.editable;
  return item.started !== false;
}

function isSelectedAttendancePeriodEditable(){
  if (PAGE_MODE !== 'class') return false;
  return isAttendancePeriodEditable(normPeriod(periodInput?.value || ''));
}

function renderAttendanceReadOnlyState(){
  if (!attendanceReadOnlyNotice) return;
  const p = normPeriod(periodInput?.value || '');
  const viewOnly = PAGE_MODE === 'class' && !!p && !isAttendancePeriodEditable(p);
  attendanceReadOnlyNotice.hidden = !viewOnly;
  if (!viewOnly) return;
  attendanceReadOnlyNotice.textContent =
    `👁 View only — ${p} has not started yet. You can view the roster now; attendance editing will unlock when the arrival window or period begins.`;
}

function isArrivalPeriod(periodLocal){
  const p = String(periodLocal || '').trim();
  return !!p && (p === String(ARRIVAL_PERIOD_LOCAL || '').trim() || periodPhaseFor(p) === 'arrival');
}

function isOutInOpenPeriod(periodLocal){
  const p = String(periodLocal || '').trim();
  return !!p && (p === String(CURRENT_PERIOD_LOCAL || '').trim() || isArrivalPeriod(p));
}

function resolveRoomForApi(periodLocal, pickedLabel){
  const p = periodKey(periodLocal);
  const picked = String(pickedLabel||'').trim();
  UI_ADVISOR_LABEL = '';
  UI_LUNCH_ADVISOR_LABEL = '';

  if (!picked) return '';

  if (isAdvisorPeriod(p)) {
    UI_ADVISOR_LABEL = picked;
    const map = TEACHER_OPTS_CACHE?.advisor_to_room?.[p] || {};
    // Fail closed instead of silently using the advisor label as an AttendanceDO room bucket.
    return String(map?.[picked] || '').trim();
  }

  if (isLunchAdvisorUiPeriod(p)) {
    UI_LUNCH_ADVISOR_LABEL = picked;
    const map = TEACHER_OPTS_CACHE?.lunch_advisor_to_room?.[p] || {};
    const resolved = String(map?.[picked] || '').trim();
    return resolved || picked; // existing lunch fallback
  }

  return picked;
}

function selectedAdvisorLabelForApi(periodLocal){
  const p = periodKey(periodLocal);
  if (isAdvisorPeriod(p)) return String(UI_ADVISOR_LABEL || '').trim();
  if (isLunchAdvisorUiPeriod(p)) return String(UI_LUNCH_ADVISOR_LABEL || '').trim();
  return '';
}

function renderPhysicalRoomContext(){
  if (!physicalRoomField || !physicalRoomText) return;
  const p = periodKey(periodInput?.value || '');
  const advisorMode = isAdvisorPeriod(p);
  physicalRoomField.hidden = !advisorMode;
  if (!advisorMode) {
    physicalRoomText.textContent = '—';
    return;
  }

  const picked = String(roomInput?.value || '').trim();
  const map = TEACHER_OPTS_CACHE?.advisor_to_room?.[p] || {};
  const physicalRoom = String(map?.[picked] || '').trim();
  physicalRoomText.textContent = physicalRoom || '—';
}

// EAGLENEST_TEACHER_ATT_SCHEDULE_SCOPED_V1
// Only show groups with at least one student in the selected local period.
// Advisory and lunch keep their existing advisor-label -> physical-room behavior.
// EAGLENEST_TEACHER_ATT_CUSTOM_PERIOD_CASE_V1
function attendanceRoomChoicesForPeriod(opts, periodLocal) {
  // The Worker keys physical-room rosters by the exact bell period ID.
  // Uppercase only when classifying special advisory/lunch periods.
  const rawPeriod = String(periodLocal || '').trim();
  const pKey = periodKey(rawPeriod);
  if (isLunchAdvisorUiPeriod(pKey)) return opts?.lunch_advisors_by_period?.[pKey] || [];
  if (isAdvisorPeriod(pKey)) return opts?.advisors_by_period?.[pKey] || [];
  const byPeriod = opts?.rooms_by_period;
  if (Array.isArray(byPeriod?.[rawPeriod])) return byPeriod[rawPeriod];
  // Demo fixtures may predate the new Worker response shape.
  if (DEMO_MODE) return opts?.rooms || [];
  // Fail closed: don't restore the ALL rooms list if the Worker is outdated.
  return [];
}

function applyRoomDropdownFromOpts(opts, preferredRoom = ''){
  const period = String(periodInput?.value || '').trim();

  const pKey = periodKey(period);

  const lunchUi = isLunchAdvisorUiPeriod(pKey);
  const advisorMode = lunchUi || isAdvisorPeriod(pKey);

  const items = attendanceRoomChoicesForPeriod(opts, period);

  if (roomLabelEl) roomLabelEl.textContent = advisorMode ? 'Advisor' : 'Room';

  // Direct My Schedule links carry the physical room plus ?advisor=Name.
  // During ADV/FM, the visible dropdown value is the advisor label.
  const advisorFromUrl = isAdvisorPeriod(pKey)
    ? String(qs().get('advisor') || '').trim()
    : '';
  const teacherDefaults = isAdvisorPeriod(pKey)
    ? (opts?.teacher_advisors_by_period?.[pKey] || [])
    : [];

  // Keep an explicit/current selection if it still exists. Otherwise, for a
  // linked teacher with exactly one advisory in this period, auto-select it.
  const current = String(advisorFromUrl || preferredRoom || roomInput.value || '').trim();
  let keep = current && items.some(x => String(x) === current) ? current : '';
  if (!keep && teacherDefaults.length === 1) {
    const ownAdvisor = String(teacherDefaults[0] || '').trim();
    if (ownAdvisor && items.some(x => String(x) === ownAdvisor)) keep = ownAdvisor;
  }

  fillSelect(roomInput, items, advisorMode ? 'Select advisor…' : 'Select room…', keep);
  renderPhysicalRoomContext();
  renderResourceBookingNotice();

  // If we had to clear it, also clear saved room so we don't “stick” wrong mode
  if (!keep) {
    try { localStorage.setItem('teacher_att_room', ''); } catch {}
    try { sessionStorage.setItem('teacher_att_room', ''); } catch {}
  }
}

// Cosmetic labels for attendance codes (keep values as API payload codes)
const CODE_LABELS = { P: 'Present', L: 'Late', A: 'Absent', E: 'Excused', EL: 'Excused Late', LE: 'Excused Late' };
function codeLabel(code){
  const c = String(code || '').trim().toUpperCase();
  return CODE_LABELS[c] || (c || '—');
}
function normalizeAttendanceCode(code){
  const c = String(code || '').trim().toUpperCase();
  return c === 'LE' ? 'EL' : c;
}
function isClassPresenceCode(code){
  const c = normalizeAttendanceCode(code);
  return c === 'P' || c === 'L' || c === 'EL';
}
function isSystemLockedAttendanceCode(code){
  return normalizeAttendanceCode(code) === 'EL';
}
function isSystemLockedAttendanceRow(row){
  if (!row) return false;
  return [
    row.chosen,
    row.baseline,
    row.scanSuggested,
    row.snapshotLetter
  ].some(isSystemLockedAttendanceCode);
}

function onAuthed(){
  IS_AUTHED = true;
  hide(loginCard);
  show(appShell);
  bootTeacherAttendance();
}

function dbg(...args){
  if(!DEBUG) return;
  const ts = new Date().toISOString();
  const msg = args.map(a => typeof a === 'string' ? a : JSON.stringify(a, null, 2)).join(' ');
  console.log('[teacher_att]', msg);
  if (debugEl){
    debugEl.style.display = 'block';
    debugEl.textContent += `[${ts}] ${msg}\n`;
  }
}

function show(el){ if(el) el.style.display='block'; }
function hide(el){ if(el) el.style.display='none'; }
function setStatus(ok, msg){
  statusDot.className = 'pill-dot ' + (ok ? 'pill-dot--ok' : 'pill-dot--bad');
  statusText.textContent = msg;
}

function cloneJson(value){
  return JSON.parse(JSON.stringify(value));
}

async function loadDemoFixture(){
  if (!demoFixturePromise) {
    demoFixturePromise = fetch(DEMO_FIXTURE_URL, { cache:'no-store' })
      .then(async (resp) => {
        const data = await resp.json().catch(() => null);
        if (!resp.ok || !data?.ok) throw new Error(`Demo fixture failed to load: HTTP ${resp.status}`);
        return data;
      });
  }
  return demoFixturePromise;
}

function demoPreviewKey(room, period){
  return `${String(room || '').trim()}|${String(period || '').trim()}`;
}

async function getDemoSessionState(date, room, periodLocal){
  const fixture = await loadDemoFixture();
  const key = demoPreviewKey(room, periodLocal);
  if (!DEMO_SESSION_STATE) DEMO_SESSION_STATE = {};
  if (!DEMO_SESSION_STATE[key]) {
    const base = fixture.class_sessions?.[key] || { ok:true, students:{} };
    DEMO_SESSION_STATE[key] = cloneJson(base);
  }
  const state = cloneJson(DEMO_SESSION_STATE[key]);
  state.ok = true;
  state.date = String(date || fixture.date || getNYDateISO_()).slice(0, 10);
  state.room = String(room || '');
  state.periodLocal = String(periodLocal || '');
  return state;
}

async function getDemoPreview(room, period, opts = {}){
  const fixture = await loadDemoFixture();
  const key = demoPreviewKey(room, period);
  const preview = fixture.previews?.[key] || fixture.previews?.[fixture.default_preview_key] || {};
  const rows = opts.forceCompute ? (preview.computed_rows || []) : (preview.snapshot_rows || []);
  const out = cloneJson(rows);
  if (!opts.forceCompute) {
    out.forEach((row) => {
      const osis = String(row?.osis || '').trim();
      if (osis && DEMO_SUBMITTED_CODES[osis]) row.codeLetter = DEMO_SUBMITTED_CODES[osis];
    });
  }
  return {
    ok: true,
    demo: true,
    date: String(fixture.date || getNYDateISO_()).slice(0, 10),
    room: String(room || fixture.default_room || ''),
    period_local: String(period || fixture.default_period || ''),
    rows: out
  };
}

function clearBehaviorLiveTimer(){
  if (SECRET_BEHAVIOR_LIVE_TIMER) {
    clearTimeout(SECRET_BEHAVIOR_LIVE_TIMER);
    SECRET_BEHAVIOR_LIVE_TIMER = null;
  }
}

function scheduleBehaviorLiveReset(ms = 7000){
  clearBehaviorLiveTimer();
  SECRET_BEHAVIOR_LIVE_TIMER = setTimeout(() => {
    SECRET_BEHAVIOR_LIVE_TIMER = null;
    const loggedLabel = DEMO_MODE ? 'Demo behavior logged' : 'Behavior logged';
    if (SECRET_BEHAVIOR_UI_STATE !== 'idle') return;
    if ((statusText?.textContent || '').trim() !== loggedLabel) return;
    SECRET_BEHAVIOR_LOGGED_UNTIL = 0;
    setStatus(true, DEMO_MODE ? 'Demo' : 'Live');
  }, ms);
}

function setLiveStatusFromBehaviorState(){
  // First successful refresh after a behavior click: confirm logged once
  if (SECRET_BEHAVIOR_UI_STATE === 'await_refresh') {
    const HOLD_MS = 7000;
    SECRET_BEHAVIOR_LOGGED_UNTIL = Date.now() + HOLD_MS;
    setStatus(true, DEMO_MODE ? 'Demo behavior logged' : 'Behavior logged');
    SECRET_BEHAVIOR_UI_STATE = 'idle';
    scheduleBehaviorLiveReset(HOLD_MS);
    return;
  }

  // If request is still in-flight, keep pending label
  if (SECRET_BEHAVIOR_UI_STATE === 'pending') {
    setStatus(true, 'Pending behavior log');
    return;
  }

  // Keep "Behavior logged" visible for the full hold window,
  // even if another refresh happens before the timer expires.
  if (SECRET_BEHAVIOR_LOGGED_UNTIL > Date.now()) {
    setStatus(true, DEMO_MODE ? 'Demo behavior logged' : 'Behavior logged');
    return;
  }

  setStatus(true, DEMO_MODE ? 'Demo' : 'Live');
}

function loadGoogleIdentityScript(){
  if (window.google?.accounts?.id) return Promise.resolve();
  if (googleIdentityScriptPromise) return googleIdentityScriptPromise;
  googleIdentityScriptPromise = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error('Google script failed to load'));
    document.head.appendChild(script);
  });
  return googleIdentityScriptPromise;
}

async function waitForGoogle(timeoutMs = 8000){
  await loadGoogleIdentityScript();
  const start = Date.now();
  while(!window.google?.accounts?.id){
    if(Date.now()-start > timeoutMs) throw new Error('Google script failed to load');
    await new Promise(r=>setTimeout(r,50));
  }
  return window.google.accounts.id;
}

function getStoredAdminSessionSid(){
  try{
    return String(
      sessionStorage.getItem(ADMIN_SESSION_KEY) ||
      localStorage.getItem(ADMIN_SESSION_KEY) ||
      ''
    ).trim();
  }catch{
    return '';
  }
}

function setStoredAdminSessionSid(sid){
  const v = String(sid || '').trim();
  if (!v) return;
  try{ sessionStorage.setItem(ADMIN_SESSION_KEY, v); }catch{}
  try{ localStorage.setItem(ADMIN_SESSION_KEY, v); }catch{}
}

function clearStoredAdminSessionSid(){
  try{ sessionStorage.removeItem(ADMIN_SESSION_KEY); }catch{}
  try{ localStorage.removeItem(ADMIN_SESSION_KEY); }catch{}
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

// Always include cookie + optional header session for iOS cross-origin fallback
async function adminFetch(pathOrUrl, init = {}){
  if (DEMO_MODE) throw new Error('Demo mode blocks live admin requests.');
  const u = pathOrUrl instanceof URL ? pathOrUrl : new URL(pathOrUrl, API_BASE);

  const headers = new Headers(init.headers || {});
  const sid = getStoredAdminSessionSid();
  if (sid && !headers.has(ADMIN_SESSION_HEADER)) {
    headers.set(ADMIN_SESSION_HEADER, sid);
  }

  const resp = await fetch(u, {
    ...init,
    headers,
    credentials: 'include',
    cache: 'no-store'
  });

  // capture/refesh SID when Worker sends it
  stashAdminSessionFromResponse(resp);

  // Only clear SID when it's truly expired/bad, not every 401
  if (resp.status === 401) {
    try {
      const j = await resp.clone().json().catch(() => null);
      const err = String(j?.error || '').toLowerCase();
      if (err === 'expired' || err === 'bad_session') {
        clearStoredAdminSessionSid();
      }
    } catch {}
  }

  return resp;
}

// ---------- After-school view helpers ----------
function getStoredMode(){
  const v = String(localStorage.getItem(MODE_KEY) || '').toLowerCase().trim();
  return (v === 'after_school') ? 'after_school' : 'class';
}

function setStoredMode(mode){
  if (DEMO_MODE) return;
  const m = (String(mode||'') === 'after_school') ? 'after_school' : 'class';
  try{ localStorage.setItem(MODE_KEY, m); }catch{}
}


async function fetchAfterSchoolActivities(){
  if(DEMO_MODE)return {ok:true,date:getNYDateISO_(),activities:[]};
  const r=await adminFetch('/admin/after_school/activities',{method:'GET'});const data=await r.json().catch(()=>null);
  if(!r.ok||!data?.ok)throw new Error(data?.error||`after_school/activities HTTP ${r.status}`);return data;
}
function selectedAfterSchoolActivity(){const id=String(afterSchoolActivityInput?.value||'').trim();return AFTER_SCHOOL_ACTIVITIES_CACHE.find(x=>String(x?.roster_id||'')===id)||null;}
function fillAfterSchoolActivitySelect(preferred=''){
  if(!afterSchoolActivityInput)return;afterSchoolActivityInput.innerHTML='<option value="">General After-School (by room)</option>';
  const clubs=AFTER_SCHOOL_ACTIVITIES_CACHE.filter(x=>x.action_type==='club'),sports=AFTER_SCHOOL_ACTIVITIES_CACHE.filter(x=>x.action_type==='sports_team');
  for(const [label,items] of [['Clubs',clubs],['Sports Teams',sports]]){if(!items.length)continue;const group=document.createElement('optgroup');group.label=label;for(const row of items){const option=document.createElement('option');option.value=String(row.roster_id||'');option.textContent=`${row.name}${row.home_room?` — ${row.home_room}`:' — No default location'}`;group.appendChild(option);}afterSchoolActivityInput.appendChild(group);}
  if(preferred&&AFTER_SCHOOL_ACTIVITIES_CACHE.some(x=>String(x.roster_id)===String(preferred)))afterSchoolActivityInput.value=preferred;
}
async function startAfterSchoolActivity(rosterId,room=''){const r=await adminFetch('/admin/after_school/activity/start',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({roster_id:rosterId,room})});const data=await r.json().catch(()=>null);if(!r.ok||!data?.ok)throw new Error(data?.error||`activity/start HTTP ${r.status}`);return data;}
async function syncAfterSchoolActivity(rosterId,room=''){const r=await adminFetch('/admin/after_school/activity/sync',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({roster_id:rosterId,room})});const data=await r.json().catch(()=>null);if(!r.ok||!data?.ok)throw new Error(data?.error||`activity/sync HTTP ${r.status}`);return data;}
async function fetchAfterSchoolActivity(rosterId,room=''){const u=new URL('/admin/after_school/activity',API_BASE);u.searchParams.set('roster_id',rosterId);if(room)u.searchParams.set('room',room);const r=await adminFetch(u,{method:'GET'});const data=await r.json().catch(()=>null);if(!r.ok||!data?.ok)throw new Error(data?.error||`activity HTTP ${r.status}`);return data;}
async function toggleAfterSchoolActivity({rosterId,osis,to,room=''}){const r=await adminFetch('/admin/after_school/activity/toggle',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({roster_id:rosterId,osis,to,room})});const data=await r.json().catch(()=>null);if(!r.ok||!data?.ok)throw new Error(data?.error||`activity/toggle HTTP ${r.status}`);return data;}
async function searchAfterSchoolExtras(q){const u=new URL('/admin/after_school/activity/search',API_BASE);u.searchParams.set('q',q);const r=await adminFetch(u,{method:'GET'});const data=await r.json().catch(()=>null);if(!r.ok||!data?.ok)throw new Error(data?.error||`activity/search HTTP ${r.status}`);return data;}
function renderAfterSchoolExtraSearch(){if(!afterSchoolExtraBox)return;afterSchoolExtraBox.classList.toggle('active',PAGE_MODE==='after_school'&&!!selectedAfterSchoolActivity());if(PAGE_MODE!=='after_school'||!selectedAfterSchoolActivity()){if(afterSchoolExtraResults)afterSchoolExtraResults.innerHTML='';}}
let AFTER_SCHOOL_EXTRA_TIMER=null;
async function runAfterSchoolExtraSearch(){const q=String(afterSchoolExtraSearch?.value||'').trim();if(!selectedAfterSchoolActivity()||q.length<2){if(afterSchoolExtraResults)afterSchoolExtraResults.innerHTML='';return;}try{const data=await searchAfterSchoolExtras(q);afterSchoolExtraResults.innerHTML=(data.results||[]).map(row=>`<div class="afterSchoolExtraHit"><div><b>${escapeHtml_(row.name||row.osis)}</b><div class="muted">${escapeHtml_(row.osis)} · Grade ${escapeHtml_(row.grade||'—')}</div></div><button type="button" class="btn btn-mini" data-activity-extra="${escapeHtml_(row.osis)}">Add present</button></div>`).join('')||'<div class="muted">No matches.</div>';}catch(e){afterSchoolExtraResults.innerHTML=`<div class="muted">${escapeHtml_(e?.message||e)}</div>`;}}

async function fetchAfterSchoolOptions(){
  if (DEMO_MODE) {
    const fixture = await loadDemoFixture();
    return cloneJson(fixture.after_school_options || { ok:true, after_school_mode:false, eligible:false, rooms:[] });
  }
  const r = await adminFetch('/admin/after_school/options', { method:'GET' });
  const data = await r.json().catch(()=>null);
  if (!r.ok || !data?.ok) {
    throw new Error(data?.error || `after_school/options HTTP ${r.status}`);
  }
  return data;
}

async function fetchAfterSchoolRoom(homeRoomLabel, dateOpt){
  if (DEMO_MODE) {
    const fixture = await loadDemoFixture();
    const rows = fixture.after_school_rooms?.[String(homeRoomLabel || '').trim()] || [];
    return {
      ok: true,
      demo: true,
      date: String(dateOpt || fixture.date || getNYDateISO_()).slice(0, 10),
      homeRoomLabel,
      students: cloneJson(rows)
    };
  }
  const u = new URL('/admin/after_school/room', API_BASE);
  u.searchParams.set('room', String(homeRoomLabel || '').trim());
  if (dateOpt) u.searchParams.set('date', String(dateOpt));

  const r = await adminFetch(u, { method:'GET' });
  const data = await r.json().catch(()=>null);
  if (!r.ok || !data?.ok) {
    throw new Error(data?.error || `after_school/room HTTP ${r.status}`);
  }
  return data;
}

async function afterSchoolToggle({ date, homeRoomLabel, osis, to }){
  if (DEMO_MODE) {
    return { ok:true, demo:true, date, homeRoomLabel, osis, in_room: String(to || '').toLowerCase() === 'in' };
  }
  // Prefer the admin endpoint (cookie-auth). If it doesn't exist yet, fall back to public log.
  try{
    const r = await adminFetch('/admin/after_school/toggle', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ date, room: homeRoomLabel, osis, to })
    });

    if (r.status === 404) throw new Error('no_admin_toggle');
    const data = await r.json().catch(()=>null);
    if (!r.ok || !data?.ok) {
      throw new Error(data?.error || `after_school/toggle HTTP ${r.status}`);
    }
    return data;
  } catch(e){
    // Fallback: use public action=log endpoint (requires ORIGIN_OK)
    if (String(e?.message || '').includes('no_admin_toggle') || String(e?.message || '').includes('404')){
      const whenISO = new Date().toISOString();
      const params = new URLSearchParams();
      params.set('action', 'log');
      params.set('whenISO', whenISO);
      params.set('date', String(date || ''));
      params.set('code', String(osis || ''));
      params.set('osis', String(osis || ''));
      params.set('source', 'teacher_attendance');
      params.set('device_id', 'teacher_attendance');

      const target = (String(to||'').toLowerCase() === 'out') ? 'out' : 'in';
      if (target === 'out') {
        params.set('location', 'Hallway');
        params.set('allowed', 'class_out:Teacher');
      } else {
        params.set('location', String(homeRoomLabel || '').trim());
        params.set('allowed', 'after_school:Teacher');
      }

      const rr = await fetch(API_BASE, {
        method: 'POST',
        headers: { 'content-type':'application/x-www-form-urlencoded;charset=UTF-8' },
        body: params.toString(),
        cache: 'no-store'
      });

      if (!rr.ok) {
        const t = await rr.text().catch(()=> '');
        throw new Error(`toggle_fallback_failed HTTP ${rr.status} ${t}`);
      }
      return { ok:true, did:'fallback' };
    }
    throw e;
  }
}

function setAfterSchoolButtonUI(){
  if (!afterSchoolBtn) return;
  if (!AFTER_SCHOOL_ELIGIBLE) {
    afterSchoolBtn.style.display = 'none';
    return;
  }
  afterSchoolBtn.style.display = '';
  afterSchoolBtn.textContent = (PAGE_MODE === 'after_school') ? '📚 Class View' : '🌙 After School';
  afterSchoolBtn.title = (PAGE_MODE === 'after_school')
    ? 'Switch back to the normal class-period view'
    : 'Switch to after-school homeroom view (room-only)';
}

function buildAfterSchoolRoomList(asOpts){
  const assigned = (asOpts?.assigned_rooms || [])
    .map(x => String(x?.label || '').trim())
    .filter(Boolean);
  const all = (asOpts?.rooms || []).map(x => String(x || '').trim()).filter(Boolean);
  const seen = new Set();
  const out = [];
  for (const r of [...assigned, ...all]) {
    const k = r.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(r);
  }
  return out;
}

function applyAfterSchoolRoomDropdown(asOpts, preferredRoom = ''){
  const items = buildAfterSchoolRoomList(asOpts);
  const activity=selectedAfterSchoolActivity();
  if(activity?.home_room&&!items.some(x=>String(x).toLowerCase()===String(activity.home_room).toLowerCase()))items.unshift(activity.home_room);
  if (roomLabelEl) roomLabelEl.textContent = activity ? 'Location (optional)' : 'Room';
  fillSelect(roomInput, items, activity ? 'No location / select later…' : 'Select room…', preferredRoom);
}

function applyModeUI(){
  const isAS = (PAGE_MODE === 'after_school');

  // Toggle layout bits
  if (periodField) periodField.style.display = isAS ? 'none' : '';
  if (afterSchoolActivityField) afterSchoolActivityField.hidden=!isAS;
  renderAfterSchoolExtraSearch();
  if (periodInput) periodInput.disabled = !!isAS;

  // Submitting/bulk is class-only
  const bulkBar = document.getElementById('bulkBar');
  if (submitBtn) submitBtn.style.display = isAS ? 'none' : '';
  if (submitBtnBottom) submitBtnBottom.style.display = isAS ? 'none' : '';
  if (bulkBar) bulkBar.style.display = isAS ? 'none' : '';

  // Hide the mobile organizer button in after-school mode (it is class-session based)
  if (viewToggleBtn) viewToggleBtn.style.display = isAS ? 'none' : '';
  if (outInBox) outInBox.style.display = isAS ? 'none' : (DEMO_MODE ? 'block' : (isMobileNow() && getView() === 'organizer' ? 'block' : 'none'));

  // Table shape
  if (tableBox) tableBox.classList.toggle('afterSchoolMode', !!isAS);

  // Header labels
  if (thStudent) thStudent.textContent = 'Student';
  if (thCode) thCode.textContent = isAS ? 'Current' : 'Code';
  if (outInHeader) outInHeader.textContent = isAS ? 'In/Out' : 'Out/In';

  setAfterSchoolButtonUI();
  renderChairReminder();
  renderAttendanceReadOnlyState();
  updateBulkUI();
  updateSubmitButtons();
}

async function refreshAfterSchoolEligibility(){
  try{
    const [opts,activities]=await Promise.all([fetchAfterSchoolOptions(),fetchAfterSchoolActivities().catch(()=>({activities:[]}))]);
    AFTER_SCHOOL_OPTS_CACHE = opts;
    AFTER_SCHOOL_ACTIVITIES_CACHE=Array.isArray(activities?.activities)?activities.activities:[];
    AFTER_SCHOOL_ELIGIBLE = !!opts?.after_school_mode;
  }catch(_){
    AFTER_SCHOOL_ELIGIBLE = false;
    AFTER_SCHOOL_OPTS_CACHE = null;
    AFTER_SCHOOL_ACTIVITIES_CACHE=[];
  }

  // If the window ended, force back to class view
  if (!AFTER_SCHOOL_ELIGIBLE && PAGE_MODE === 'after_school') {
    PAGE_MODE = 'class';
    setStoredMode('class');
  }

  setAfterSchoolButtonUI();
  applyModeUI();
}

async function enterAfterSchoolMode(){
  // Save class picks so we can restore
  LAST_CLASS_PICK = {
    room: String(roomInput?.value || '').trim(),
    period: String(periodInput?.value || '').trim()
  };

  PAGE_MODE = 'after_school';
  setStoredMode('after_school');

  if (!AFTER_SCHOOL_OPTS_CACHE) {
    await refreshAfterSchoolEligibility();
  }

  const savedActivity=(qs().get('activity')||'').trim()||localStorage.getItem(AS_ACTIVITY_KEY)||'';
  fillAfterSchoolActivitySelect(savedActivity);
  const activity=selectedAfterSchoolActivity();
  const savedAsRoom =
    (qs().get('room') || '').trim() ||
    (activity?.home_room||'') ||
    sessionStorage.getItem(AS_ROOM_KEY) ||
    localStorage.getItem(AS_ROOM_KEY) ||
    (!activity?LAST_CLASS_PICK.room:'') ||
    '';

  applyAfterSchoolRoomDropdown(AFTER_SCHOOL_OPTS_CACHE, savedAsRoom);
  try{ periodInput.value = ''; }catch{}
  applyModeUI();

  // Activity rosters can be taken even with no location.
  if (roomInput.value.trim() || selectedAfterSchoolActivity()) {
    await refreshOnce();
  }
}

async function exitAfterSchoolMode(){
  PAGE_MODE = 'class';
  setStoredMode('class');

  // Restore dropdowns from cached teacher options
  try{
    if (TEACHER_OPTS_CACHE) {
      const periodItems = Array.isArray(TEACHER_OPTS_CACHE.period_options)
        ? TEACHER_OPTS_CACHE.period_options
        : (TEACHER_OPTS_CACHE.periods || []);

      const remembered = String(LAST_CLASS_PICK.period || '').trim();
      const preferredPeriod = String(TEACHER_OPTS_CACHE.current_period_local || '').trim()
        || String(TEACHER_OPTS_CACHE.arrival_period_local || '').trim()
        || remembered;
      fillSelect(periodInput, periodItems, 'Select period…', preferredPeriod);
      applyRoomDropdownFromOpts(TEACHER_OPTS_CACHE, LAST_CLASS_PICK.room || '');
    }
  }catch(_){
    // ignore
  }

  applyModeUI();

  // Refresh immediately if room+period are set
  if (roomInput.value.trim() && periodInput.value.trim()) {
    await refreshOnce();
  }
}

async function fetchClassSessionState(date, room, periodLocal){
  if (DEMO_MODE) return getDemoSessionState(date, room, periodLocal);
  const u = new URL('/admin/class_session/state', API_BASE);
  u.searchParams.set('date', String(date || ''));
  u.searchParams.set('room', String(room || ''));
  u.searchParams.set('periodLocal', String(periodLocal || ''));

  const r = await adminFetch(u, { method:'GET' });
  const data = await r.json().catch(()=>null);
  if(!r.ok || !data?.ok) {
    throw new Error(data?.error || `class_session/state HTTP ${r.status}`);
  }
  return data;
}

function classSessionToggleErrorMessage_(data, status){
  const code = String(data?.error || "").trim();
  if (code === "student_not_in_selected_roster") {
    return "This student is no longer in the selected room/period roster. Refresh the page and try again.";
  }
  if (code === "no_first_in") {
    return "The server has no first-IN record for this student. Refresh or submit Present/Late first.";
  }
  if (code === "class_session_toggle_not_open") {
    const reason = String(data?.closeout_reason || "").trim();
    if (reason === "closeout_grace_expired") {
      return "This class is closed for Out/In changes; the 10-minute return closeout window has ended.";
    }
    if (reason === "not_currently_out") {
      return "No change was made because the student is no longer marked OUT for this class.";
    }
    return "This period is not open for this Out/In change.";
  }
  return code || `class_session/toggle HTTP ${status}`;
}

async function toggleClassSessionOutIn({ date, room, periodLocal, osis }){
  if (DEMO_MODE) {
    const key = demoPreviewKey(room, periodLocal);
    await getDemoSessionState(date, room, periodLocal);
    const state = DEMO_SESSION_STATE[key] || (DEMO_SESSION_STATE[key] = { ok:true, students:{} });
    state.students = state.students || {};
    const sid = String(osis || '').trim();
    const rec = state.students[sid] || (state.students[sid] = { osis: sid });
    rec.firstInISO = rec.firstInISO || new Date().toISOString();
    rec.out = rec.out || {};
    rec.out.isOut = !rec.out.isOut;
    if (rec.out.isOut) rec.out.outSinceISO = new Date().toISOString();
    else delete rec.out.outSinceISO;
    return { ok:true, demo:true, osis: sid, isOut: !!rec.out.isOut, outSinceISO: rec.out.outSinceISO || '' };
  }
  const r = await adminFetch('/admin/class_session/toggle', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      date,
      room,
      periodLocal,
      osis,
      advisor: selectedAdvisorLabelForApi(periodLocal)
    })
  });
  const data = await r.json().catch(()=>null);
  if(!r.ok || !data?.ok) {
    const err = new Error(classSessionToggleErrorMessage_(data, r.status));
    err.code = String(data?.error || "");
    err.detail = data || null;
    throw err;
  }
  if (data?.superseded) {
    const err = new Error("No change was made because a newer class movement already exists. Refresh the page to see the latest state.");
    err.code = "class_session_toggle_superseded";
    err.detail = data;
    throw err;
  }
  return data;
}

async function populateDropdowns(){
  const opts = await fetchTeacherOptions();
  TEACHER_OPTS_CACHE = opts;
  renderCurrentPeriod(opts);

  const savedPeriod = localStorage.getItem('teacher_att_period') || '';

  // ROOM: always blank on load (no default room)
  fillSelect(roomInput, [], 'Select room…', '');

  const periodItems = Array.isArray(opts.period_options) ? opts.period_options : (opts.periods || []);

  // Prefer Active, then Arrival Open, then the teacher's last viewed period.
  // Future periods are intentionally selectable in view-only mode.
  const preferredPeriod = String(opts.current_period_local || '').trim()
    || String(opts.arrival_period_local || '').trim()
    || savedPeriod;
  fillSelect(periodInput, periodItems, 'Select period…', preferredPeriod);
  renderAttendanceReadOnlyState();
  renderResourceBookingNotice();
}

async function fetchTeacherOptions(){
  if (DEMO_MODE) {
    const fixture = await loadDemoFixture();
    return cloneJson(fixture.options || { ok:true, rooms:[], periods:[], period_options:[] });
  }
  const endpoint = _optionsEndpoint();
  const apiOrigin = _apiOrigin();
  const sameOrigin = (apiOrigin === location.origin);

  let r;
  try{
    r = await adminFetch('/admin/teacher_att/options', { method:'GET' });
  }catch(cause){
    const e = new Error('teacher_att/options request failed');
    e.diag = {
      endpoint,
      status: 0,
      statusText: 'FETCH_FAILED',
      apiOrigin,
      pageOrigin: location.origin,
      sameOrigin,
      cause: String(cause?.message || cause || '')
    };
    throw e;
  }

  const raw = await r.text().catch(() => '');
  let data = null;
  try { data = raw ? JSON.parse(raw) : null; } catch {}

  if(!r.ok || !data?.ok){
    const e = new Error(data?.error || `teacher_att/options HTTP ${r.status}`);
    e.diag = {
      endpoint,
      status: r.status,
      statusText: r.statusText || '',
      apiOrigin,
      pageOrigin: location.origin,
      sameOrigin,
      bodySnippet: String(raw || '').replace(/\s+/g, ' ').slice(0, 260)
    };
    throw e;
  }

  return data; // { periods:[...], rooms:[...], ... }
}

function fillSelect(el, items, placeholder, preferredValue){
  if(!el) return;

  el.innerHTML = '';

  const ph = document.createElement('option');
  ph.value = '';
  ph.textContent = placeholder || 'Select…';
  el.appendChild(ph);

  for(const item of (items || [])){
    const opt = document.createElement('option');

    if(item && typeof item === 'object'){
      const value = (item.value ?? item.id ?? item.local ?? '');
      const label = (item.label ?? item.text ?? value);
      const hasPeriodState = Object.prototype.hasOwnProperty.call(item, 'started')
        || Object.prototype.hasOwnProperty.call(item, 'editable')
        || Object.prototype.hasOwnProperty.call(item, 'phase');
      const viewOnly = hasPeriodState
        && (item.editable === false || (typeof item.editable !== 'boolean' && item.started === false));
      opt.value = String(value);
      opt.textContent = String(label);
      // Future attendance periods remain selectable so teachers can inspect the roster.
      // `disabled` is reserved for truly unavailable options, not view-only periods.
      opt.disabled = item.disabled === true && !viewOnly;
    } else {
      opt.value = String(item);
      opt.textContent = String(item);
    }

    el.appendChild(opt);
  }

  if(preferredValue != null && String(preferredValue).trim() !== ''){
    const pv = String(preferredValue).trim();
    el.value = pv;

    // If it didn't stick (value not found), try first token fallback
    // e.g. "4 (10:48 AM - 11:42 AM)" -> "4"
    if(!el.value && pv){
      const head = pv.split(/\s+/)[0];
      if(head && head !== pv) el.value = head;
    }
  }
}


function selectedPhysicalRoomForResourceBooking_(){
  const p=periodKey(periodInput?.value||'');
  const picked=String(roomInput?.value||'').trim();
  if(!p||!picked)return '';
  if(isAdvisorPeriod(p)){
    return String(TEACHER_OPTS_CACHE?.advisor_to_room?.[p]?.[picked]||'').trim();
  }
  if(isLunchAdvisorUiPeriod(p)){
    return String(TEACHER_OPTS_CACHE?.lunch_advisor_to_room?.[p]?.[picked]||picked).trim();
  }
  return picked;
}

// EAGLENEST_RESOURCE_ASSET_RFID_V1_TEACHER_UI
function renderResourceBookingNotice(){
  if(!resourceBookingNotice)return;
  if(PAGE_MODE!=='class'){
    resourceBookingNotice.hidden=true;
    resourceBookingNotice.innerHTML='';
    return;
  }
  const bookingError=String(TEACHER_OPTS_CACHE?.resource_booking_error||'').trim(); // EAGLENEST_CHROMECART_SYNC_HEALTH_V1
  if(bookingError){
    resourceBookingNotice.innerHTML='<div class="resourceBookingNoticeRow isMismatch"><strong>⚠️ ChromeCart reservation status unavailable</strong><span>Could not load bookings. Please contact the main office.</span></div>';
    resourceBookingNotice.hidden=false;
    return;
  }
  const p=periodKey(periodInput?.value||'');
  const byPeriod=TEACHER_OPTS_CACHE?.resource_bookings_by_period||{};
  const rows=Array.isArray(byPeriod?.[p])?byPeriod[p]:[];
  if(!p||rows.length===0){
    resourceBookingNotice.hidden=true;
    resourceBookingNotice.innerHTML='';
    return;
  }
  const selectedRoom=selectedPhysicalRoomForResourceBooking_();
  const html=rows.map((booking)=>{
    const resource=String(booking?.resource||'ChromeCart').trim()||'ChromeCart';
    const bookedRoom=String(booking?.room||'').trim();
    const reservationMismatch=!!selectedRoom&&!!bookedRoom&&selectedRoom.toLowerCase()!==bookedRoom.toLowerCase();
    const assetLocation=String(booking?.asset_location||'').trim();
    const assetLabel=String(booking?.asset_location_label||(/^office:/i.test(assetLocation)?'Office':assetLocation)).trim();
    const assetSeen=String(booking?.asset_last_scanned_at_iso||'').trim();
    const assetMismatch=!!assetLocation&&!!bookedRoom&&assetLocation.toLowerCase()!==bookedRoom.toLowerCase();
    const anyMismatch=reservationMismatch||assetMismatch;
    const reservationDetail=reservationMismatch
      ? `Booked for Room ${bookedRoom}; selected class is Room ${selectedRoom}.`
      : (bookedRoom?`Reserved for Room ${bookedRoom}.`:'Reserved for this period.');
    let assetDetail='No kiosk scan has been recorded for this cart yet.';
    if(assetLocation){
      const when=assetSeen?fmtClock(assetSeen):'';
      assetDetail=`Last seen: ${assetLabel}${when?` at ${when}`:''}.`;
      if(assetMismatch) assetDetail=`⚠️ ${assetDetail} Reservation is for Room ${bookedRoom}.`;
    }
    return `<div class="resourceBookingNoticeRow ${anyMismatch?'isMismatch':''}">
      <strong>💻 ${escapeHtml_(resource)} is reserved for this period</strong>
      <span>${reservationMismatch?'⚠️ ':''}${escapeHtml_(reservationDetail)}</span>
      <span>${escapeHtml_(assetDetail)}</span>
    </div>`;
  }).join('');
  resourceBookingNotice.innerHTML=html;
  resourceBookingNotice.hidden=false;
}

function qs(){
  return new URLSearchParams(location.search);
}

function zoneToChipClass(zone){
  switch(String(zone||'')){
    case 'hallway': return 'chip--hall';
    case 'bathroom': return 'chip--bath';
    case 'class': return 'chip--class';
    case 'lunch': return 'chip--lunch';
    case 'with_staff': return 'chip--staff';
    case 'after_school': return 'chip--class';
    case 'off_campus': return 'chip--off';
    default: return '';
  }
}

function zoneToDotClass(zone){
  switch(String(zone||'')){
    case 'hallway': return 'zoneDot--hall';
    case 'bathroom': return 'zoneDot--bath';
    case 'class': return 'zoneDot--class';
    case 'lunch': return 'zoneDot--lunch';
    case 'with_staff': return 'zoneDot--staff';
    case 'after_school': return 'zoneDot--class';
    case 'off_campus': return 'zoneDot--off';
    default: return '';
  }
}

function fmtClock(iso){
  if(!iso) return '—';
  const d = new Date(iso);
  if(Number.isNaN(d.getTime())) return iso;
  return d.toLocaleTimeString([], { hour:'2-digit', minute:'2-digit' });
}

function normRoom(s){
  return String(s||'').trim();
}
function normPeriod(s){
  return String(s||'').trim();
}

function overrideKey(date, room, period){
  return `teacher_att_override:${date}:${room.toLowerCase()}:${period}`;
}

/******************** Out elapsed timer (Out/In button) ********************/
let OUT_ELAPSED_TIMER = null;

function formatElapsedMs(ms){
  ms = Math.max(0, ms || 0);
  const totalSec = Math.floor(ms / 1000);
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  if (h > 0) return `${h}:${String(m).padStart(2,'0')}:${String(s).padStart(2,'0')}`;
  return `${m}:${String(s).padStart(2,'0')}`;
}

function elapsedFromISO(iso){
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return '';
  return formatElapsedMs(Date.now() - t);
}

function outBtnLabelFor(osis){
  const out = getSessionOutRec(osis);
  const isOut = !!out?.isOut;
  const since = out?.outSinceISO || '';
  if (isOut && since) return `IN ${elapsedFromISO(since)}`;
  return isOut ? 'IN' : 'OUT';
}

function tickOutElapsed(){
  // Table buttons
  try{
    for (const [osis, ui] of (ROW_UI || new Map()).entries()){
      if (!ui?.outInBtn) continue;
      const out = getSessionOutRec(osis);
      if (out?.isOut && out?.outSinceISO) {
        ui.outInBtn.textContent = `IN ${elapsedFromISO(out.outSinceISO)}`;
      } else {
        ui.outInBtn.textContent = out?.isOut ? 'IN' : 'OUT';
      }
    }
  }catch(_){}

  // Organizer buttons (mobile view)
  try{
    if (outInBox && outInBox.style.display !== 'none'){
      outInBox.querySelectorAll('button[data-osis]').forEach(btn => {
        const osis = String(btn.dataset.osis || '').trim();
        if (!osis) return;
        btn.textContent = outBtnLabelFor(osis);
      });
    }
  }catch(_){}
}

function startOutElapsedTicker(){
  if (OUT_ELAPSED_TIMER) return;
  OUT_ELAPSED_TIMER = setInterval(tickOutElapsed, 1000);
  tickOutElapsed(); // immediate paint
}

function loadOverrides(date, room, period){
  try{
    const raw = localStorage.getItem(overrideKey(date, room, period));
    const obj = raw ? JSON.parse(raw) : null;
    return obj && typeof obj === 'object' ? obj : {};
  }catch{
    return {};
  }
}

function saveOverrides(date, room, period, obj){
  try{
    localStorage.setItem(overrideKey(date, room, period), JSON.stringify(obj || {}));
  }catch{}
}

// Persist checkbox selection across auto-refreshes (scoped to date + room + period)
function selectionKey(date, room, period){
  return `teacher_att_selected:${String(date||'')}:${String(room||'').toLowerCase()}:${String(period||'')}`;
}

function loadSelection(date, room, period){
  try{
    const raw = localStorage.getItem(selectionKey(date, room, period));
    const arr = raw ? JSON.parse(raw) : null;
    if (!Array.isArray(arr)) return new Set();
    return new Set(arr.map(x => String(x||'').trim()).filter(Boolean));
  }catch{
    return new Set();
  }
}

function saveSelection(date, room, period, set){
  try{
    const arr = Array.from(set || []).map(x => String(x||'').trim()).filter(Boolean);
    localStorage.setItem(selectionKey(date, room, period), JSON.stringify(arr));
  }catch{}
}

function setErr(msg){
  if(!msg){
    errBox.style.display='none';
    errBox.textContent='';
    return;
  }
  errBox.style.display='block';
  errBox.textContent = String(msg);
}

function _apiOrigin(){
  try { return new URL(API_BASE).origin; } catch { return '(invalid api-base)'; }
}
function _optionsEndpoint(){
  try { return new URL('/admin/teacher_att/options', API_BASE).toString(); }
  catch { return '/admin/teacher_att/options'; }
}
function _isIOS(){
  const ua = navigator.userAgent || '';
  return /iPad|iPhone|iPod/.test(ua) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}
function _isSafari(){
  const ua = navigator.userAgent || '';
  return /Safari/i.test(ua) && !/Chrome|CriOS|FxiOS|EdgiOS|OPiOS|Android/i.test(ua);
}
function clearOptionsDiag(){
  if(!optionsDiagBox) return;
  optionsDiagBox.style.display = 'none';
  optionsDiagBox.className = 'diag';
  optionsDiagBox.textContent = '';
}
function setOptionsDiag(level, lines){
  if(!optionsDiagBox) return;
  optionsDiagBox.style.display = 'block';
  optionsDiagBox.className = `diag ${level === 'bad' ? 'diag--bad' : 'diag--warn'}`;
  optionsDiagBox.textContent = Array.isArray(lines) ? lines.join('\n') : String(lines || '');
}

function showOptionsSnapshot(opts, context){
  const periodItems = Array.isArray(opts?.period_options)
    ? opts.period_options
    : (Array.isArray(opts?.periods) ? opts.periods : []);

  const rooms = Array.isArray(opts?.rooms) ? opts.rooms : [];
  const advisorCount = Object.values(opts?.advisors_by_period || {})
    .reduce((n, arr) => n + (Array.isArray(arr) ? arr.length : 0), 0);
  const lunchAdvisorCount = Object.values(opts?.lunch_advisors_by_period || {})
    .reduce((n, arr) => n + (Array.isArray(arr) ? arr.length : 0), 0);

  const roomLikeTotal = rooms.length + advisorCount + lunchAdvisorCount;

  // Only show warning when options are suspiciously empty.
  if (periodItems.length === 0 || roomLikeTotal === 0) {
    const apiOrigin = _apiOrigin();
    const sameOrigin = (apiOrigin === location.origin);

    setOptionsDiag('warn', [
      `⚠️ Dropdown options diagnostics (${context})`,
      `Time: ${new Date().toLocaleString()}`,
      `Endpoint: ${_optionsEndpoint()}`,
      `Periods: ${periodItems.length}`,
      `Rooms: ${rooms.length}`,
      `Advisor options: ${advisorCount}`,
      `Lunch-advisor options: ${lunchAdvisorCount}`,
      `Page origin: ${location.origin}`,
      `API origin: ${apiOrigin}`,
      `Same origin: ${sameOrigin ? 'yes' : 'no'}`,
      `iOS: ${_isIOS() ? 'yes' : 'no'} | Safari: ${_isSafari() ? 'yes' : 'no'}`,
      `Hint: Empty options + cross-origin often means cookie/session issues on iOS Safari.`
    ]);
  } else {
    clearOptionsDiag();
  }
}

function showOptionsError(err, context){
  const d = err?.diag || {};
  const apiOrigin = d.apiOrigin || _apiOrigin();
  const sameOrigin = (typeof d.sameOrigin === 'boolean') ? d.sameOrigin : (apiOrigin === location.origin);
  const statusLabel = d.status
    ? `${d.status}${d.statusText ? ` ${d.statusText}` : ''}`
    : 'network/cors';

  const lines = [
    `❌ Dropdown options diagnostics (${context})`,
    `Time: ${new Date().toLocaleString()}`,
    `Endpoint: ${d.endpoint || _optionsEndpoint()}`,
    `Result: ${statusLabel}`,
    `Message: ${err?.message || 'Unknown error'}`,
    `Page origin: ${location.origin}`,
    `API origin: ${apiOrigin}`,
    `Same origin: ${sameOrigin ? 'yes' : 'no'}`,
    `iOS: ${_isIOS() ? 'yes' : 'no'} | Safari: ${_isSafari() ? 'yes' : 'no'}`
  ];

  if (!sameOrigin) {
    lines.push('Hint: Cross-site cookie auth can fail on iOS Safari.');
  }
  if (d.bodySnippet) {
    lines.push(`Response snippet: ${d.bodySnippet}`);
  }

  setOptionsDiag('bad', lines);
}

let lastRefreshTs = 0;
let lastMergedRows = []; // for CSV button

/******************** Bulk selection + apply ********************/
let SELECTED_OSIS = new Set();
let CURRENT_OSIS_LIST = [];         // [osis,...] for current rendered view
let ROW_UI = new Map();             // osis -> { rowEl, cbEl, selEl, outInBtn }
let ROW_DATA = new Map();           // osis -> row record object

/******************** Bulk phone pickup from Teacher Attendance ********************/
const BULK_PHONE_PICKUP_CONCURRENCY = 4;
let BULK_PHONE_PICKUP_STATE = {
  loaded: false,
  loading: false,
  canGrant: false,
  running: false,
  lastAttemptAt: 0,
  error: '',
  knownStudents: new Set(),
  phoneRosterByOsis: new Map()
};

function bulkPhonePickupSelectedRows_(){
  return Array.from(SELECTED_OSIS || []).map((osis) => {
    const id = String(osis || '').trim();
    const row = ROW_DATA?.get?.(id) || (lastMergedRows || []).find((item) => String(item?.osis || '').trim() === id) || null;
    const phoneRoster = BULK_PHONE_PICKUP_STATE.phoneRosterByOsis.get(id) || null;
    return {
      osis: id,
      name: String(row?.name || id || 'Student').trim() || id || 'Student',
      locker: phoneLockerLabel_(phoneRoster)
    };
  }).filter((row) => row.osis);
}

function bulkPhonePickupContext_(){
  const periodLocal = normPeriod(periodInput?.value || '');
  const picked = normRoom(roomInput?.value || '');
  const room = normRoom(resolveRoomForApi(periodLocal, picked));
  return {
    date: String(dateText?.textContent || '').trim(),
    room,
    periodLocal
  };
}

function ensureBulkPhonePickupControls_(){
  const actions = bulkCodeSelect?.closest?.('.bulkActions') || document.querySelector('#bulkBar .bulkActions');
  if (!actions) return null;

  let button = document.getElementById('bulkPhonePickupBtn');
  if (!button) {
    button = document.createElement('button');
    button.id = 'bulkPhonePickupBtn';
    button.type = 'button';
    button.className = 'btn bulkPhonePickupBtn';
    button.hidden = true;
    button.disabled = true;
    button.textContent = '📱 Send selected for phone pickup';
    if (submitBtnBottom && submitBtnBottom.parentElement === actions) actions.insertBefore(button, submitBtnBottom);
    else actions.appendChild(button);
    button.addEventListener('click', openBulkPhonePickupConfirm_);
  }

  let backdrop = document.getElementById('bulkPhonePickupBackdrop');
  if (!backdrop) {
    const style = document.createElement('style');
    style.id = 'bulkPhonePickupStyles';
    style.textContent = `
      .bulkPhonePickupBtn{border-color:rgba(56,189,248,.65)}
      .bulkPhonePickupBtn[hidden]{display:none!important}
      .bulkPhonePickupBackdrop{position:fixed;inset:0;z-index:2147483600;background:rgba(2,6,23,.76);display:grid;place-items:center;padding:16px}
      .bulkPhonePickupBackdrop[hidden]{display:none!important}
      .bulkPhonePickupModal{width:min(640px,100%);max-height:90vh;overflow:auto;border:1px solid var(--card-border);background:var(--card-bg);color:var(--fg);border-radius:18px;box-shadow:0 24px 80px rgba(0,0,0,.48);padding:18px}
      .bulkPhonePickupModal h2{margin:0 0 7px;font-size:1.15rem}
      .bulkPhonePickupLead{color:var(--muted);line-height:1.45;margin-bottom:12px}
      .bulkPhonePickupList{display:grid;gap:6px;max-height:260px;overflow:auto;margin:10px 0 14px;padding:8px;border:1px solid var(--card-border);border-radius:12px;background:var(--control-bg)}
      .bulkPhonePickupStudent{display:flex;justify-content:space-between;gap:10px;padding:7px 8px;border-bottom:1px solid rgba(148,163,184,.15)}
      .bulkPhonePickupStudent:last-child{border-bottom:0}
      .bulkPhonePickupStudent span:last-child{color:var(--muted);font-variant-numeric:tabular-nums}
      .bulkPhonePickupResult{margin:10px 0;padding:10px 12px;border-radius:12px;border:1px solid var(--card-border);background:var(--control-bg);line-height:1.45}
      .bulkPhonePickupResult[hidden]{display:none!important}
      .bulkPhonePickupProgress{color:var(--muted);font-size:.84rem;min-height:20px;margin-top:8px}
      .bulkPhonePickupActions{display:flex;justify-content:flex-end;gap:8px;flex-wrap:wrap;margin-top:14px}
      @media(max-width:900px){.bulkPhonePickupActions .btn{flex:1 1 160px}.bulkPhonePickupStudent{display:block}.bulkPhonePickupStudent span:last-child{display:block;margin-top:2px}}
    `;
    document.head.appendChild(style);

    backdrop = document.createElement('div');
    backdrop.id = 'bulkPhonePickupBackdrop';
    backdrop.className = 'bulkPhonePickupBackdrop';
    backdrop.hidden = true;
    backdrop.innerHTML = `
      <section class="bulkPhonePickupModal" role="dialog" aria-modal="true" aria-labelledby="bulkPhonePickupTitle">
        <h2 id="bulkPhonePickupTitle">Send students for phone pickup?</h2>
        <div id="bulkPhonePickupLead" class="bulkPhonePickupLead"></div>
        <div id="bulkPhonePickupList" class="bulkPhonePickupList"></div>
        <div id="bulkPhonePickupResult" class="bulkPhonePickupResult" hidden></div>
        <div id="bulkPhonePickupProgress" class="bulkPhonePickupProgress" aria-live="polite"></div>
        <div class="bulkPhonePickupActions">
          <button id="bulkPhonePickupCancel" class="btn" type="button">Cancel</button>
          <button id="bulkPhonePickupConfirm" class="btn btn-primary" type="button">Confirm & Send</button>
        </div>
      </section>`;
    document.body.appendChild(backdrop);
    backdrop.addEventListener('click', (event) => {
      if (event.target === backdrop) closeBulkPhonePickupConfirm_();
    });
    document.getElementById('bulkPhonePickupCancel')?.addEventListener('click', closeBulkPhonePickupConfirm_);
    document.getElementById('bulkPhonePickupConfirm')?.addEventListener('click', () => runBulkPhonePickup_().catch((error) => {
      const result = document.getElementById('bulkPhonePickupResult');
      if (result) {
        result.hidden = false;
        result.textContent = `Could not send phone pickup requests: ${error?.message || error}`;
      }
      BULK_PHONE_PICKUP_STATE.running = false;
      updateBulkPhonePickupUI_();
    }));
  }

  return { button, backdrop };
}

function updateBulkPhonePickupUI_(){
  const ui = ensureBulkPhonePickupControls_();
  if (!ui) return;

  const editable = PAGE_MODE === 'class' && isSelectedAttendancePeriodEditable();
  const count = editable ? SELECTED_OSIS.size : 0;
  const canShow = BULK_PHONE_PICKUP_STATE.loaded && BULK_PHONE_PICKUP_STATE.canGrant && PAGE_MODE === 'class';

  ui.button.hidden = !canShow;
  ui.button.disabled = !canShow || count === 0 || BULK_PHONE_PICKUP_STATE.running;
  ui.button.textContent = count > 0
    ? `📱 Send ${count} for phone pickup`
    : '📱 Send selected for phone pickup';

  if (!DEMO_MODE && IS_AUTHED && !BULK_PHONE_PICKUP_STATE.loaded && !BULK_PHONE_PICKUP_STATE.loading
      && Date.now() - Number(BULK_PHONE_PICKUP_STATE.lastAttemptAt || 0) > 30000) {
    void refreshBulkPhonePickupCapability_().catch(() => {});
  }
}

async function refreshBulkPhonePickupCapability_(){
  if (DEMO_MODE || !IS_AUTHED || BULK_PHONE_PICKUP_STATE.loading) {
    updateBulkPhonePickupUI_();
    return BULK_PHONE_PICKUP_STATE;
  }

  BULK_PHONE_PICKUP_STATE.loading = true;
  BULK_PHONE_PICKUP_STATE.lastAttemptAt = Date.now();
  try {
    const response = await adminFetch(PHONE_PASS_OPTIONS_ENDPOINT, { method:'GET' });
    const data = await response.json().catch(() => null);
    if (!response.ok || !data?.ok) throw new Error(data?.error || `phone_pass/options HTTP ${response.status}`);
    BULK_PHONE_PICKUP_STATE.loaded = true;
    BULK_PHONE_PICKUP_STATE.canGrant = data.can_grant === true;
    BULK_PHONE_PICKUP_STATE.error = '';
    const phoneStudents = Array.isArray(data.students) ? data.students : [];
    BULK_PHONE_PICKUP_STATE.knownStudents = new Set(
      phoneStudents.map((row) => String(row?.osis || '').trim()).filter(Boolean)
    );
    BULK_PHONE_PICKUP_STATE.phoneRosterByOsis = new Map(
      phoneStudents
        .map((row) => [String(row?.osis || '').trim(), row])
        .filter(([osis]) => !!osis)
    );
  } catch (error) {
    BULK_PHONE_PICKUP_STATE.loaded = false;
    BULK_PHONE_PICKUP_STATE.canGrant = false;
    BULK_PHONE_PICKUP_STATE.error = String(error?.message || error || 'phone_pass_options_failed');
  } finally {
    BULK_PHONE_PICKUP_STATE.loading = false;
    updateBulkPhonePickupUI_();
  }
  return BULK_PHONE_PICKUP_STATE;
}

function openBulkPhonePickupConfirm_(){
  if (!BULK_PHONE_PICKUP_STATE.canGrant || BULK_PHONE_PICKUP_STATE.running) return;
  const selected = bulkPhonePickupSelectedRows_();
  if (!selected.length) {
    setErr('Select one or more students first.');
    return;
  }

  const ui = ensureBulkPhonePickupControls_();
  if (!ui) return;
  const lead = document.getElementById('bulkPhonePickupLead');
  const list = document.getElementById('bulkPhonePickupList');
  const result = document.getElementById('bulkPhonePickupResult');
  const progress = document.getElementById('bulkPhonePickupProgress');
  const confirm = document.getElementById('bulkPhonePickupConfirm');
  const cancel = document.getElementById('bulkPhonePickupCancel');

  if (lead) {
    lead.innerHTML = `<strong>${selected.length} student${selected.length === 1 ? '' : 's'}</strong> will be checked and sent to pick up their phone. Students who already have their phone or already have an active pickup request will be skipped. Attendance selections will stay exactly as they are.`;
  }
  if (list) {
    list.innerHTML = selected.map((row) => `<div class="bulkPhonePickupStudent"><strong>${escapeHtml_(row.name)}</strong><span>${escapeHtml_(row.locker)} • ${escapeHtml_(row.osis)}</span></div>`).join('');
  }
  if (result) {
    result.hidden = true;
    result.innerHTML = '';
  }
  if (progress) progress.textContent = '';
  if (confirm) {
    confirm.disabled = false;
    confirm.textContent = `Confirm & Send ${selected.length}`;
  }
  if (cancel) cancel.textContent = 'Cancel';
  ui.backdrop.hidden = false;
  setTimeout(() => confirm?.focus?.(), 0);
}

function closeBulkPhonePickupConfirm_(){
  if (BULK_PHONE_PICKUP_STATE.running) return;
  const backdrop = document.getElementById('bulkPhonePickupBackdrop');
  if (backdrop) backdrop.hidden = true;
}

async function getBulkPhonePickupContext_(osis){
  const url = new URL(PHONE_PASS_CONTEXT_ENDPOINT, API_BASE);
  url.searchParams.set('osis', String(osis || '').trim());
  const response = await adminFetch(url, { method:'GET' });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data?.ok) throw new Error(data?.error || `phone_pass/context HTTP ${response.status}`);
  return data;
}

async function sendBulkPhonePickupOne_(student, context){
  const osis = String(student?.osis || '').trim();
  if (!osis) return { status:'failed', student, reason:'missing_osis' };

  if (BULK_PHONE_PICKUP_STATE.knownStudents.size && !BULK_PHONE_PICKUP_STATE.knownStudents.has(osis)) {
    return { status:'skipped', student, reason:'not available in Phone Pass roster' };
  }

  try {
    const existing = await getBulkPhonePickupContext_(osis);
    const state = existing?.state || {};
    if (state.phone_out === true) {
      return { status:'skipped', student, reason:'already has phone' };
    }
    if (state.phone_pickup_requested === true) {
      return { status:'skipped', student, reason:'already sent for pickup' };
    }

    const response = await adminFetch(PHONE_PASS_GRANT_ENDPOINT, {
      method:'POST',
      headers:{ 'content-type':'application/json' },
      body: JSON.stringify({
        osis,
        source:'teacher_attendance_bulk',
        room:String(context?.room || ''),
        periodLocal:String(context?.periodLocal || ''),
        date:String(context?.date || '')
      })
    });
    const data = await response.json().catch(() => null);
    if (!response.ok || !data?.ok) throw new Error(data?.error || `phone_pass/grant HTTP ${response.status}`);
    return { status:'sent', student };
  } catch (error) {
    return { status:'failed', student, reason:String(error?.message || error || 'request_failed') };
  }
}

async function runBulkPhonePickup_(){
  if (BULK_PHONE_PICKUP_STATE.running || !BULK_PHONE_PICKUP_STATE.canGrant) return;
  const selected = bulkPhonePickupSelectedRows_();
  if (!selected.length) return;

  BULK_PHONE_PICKUP_STATE.running = true;
  updateBulkPhonePickupUI_();

  const confirm = document.getElementById('bulkPhonePickupConfirm');
  const cancel = document.getElementById('bulkPhonePickupCancel');
  const progress = document.getElementById('bulkPhonePickupProgress');
  const result = document.getElementById('bulkPhonePickupResult');
  if (confirm) {
    confirm.disabled = true;
    confirm.textContent = 'Sending…';
  }
  if (cancel) cancel.disabled = true;
  if (result) {
    result.hidden = true;
    result.innerHTML = '';
  }

  const context = bulkPhonePickupContext_();
  const results = new Array(selected.length);
  let nextIndex = 0;
  let completed = 0;

  const runner = async () => {
    while (true) {
      const index = nextIndex++;
      if (index >= selected.length) return;
      results[index] = await sendBulkPhonePickupOne_(selected[index], context);
      completed += 1;
      if (progress) progress.textContent = `Checking/sending ${completed} of ${selected.length}…`;
    }
  };

  try {
    const workers = Array.from({ length: Math.min(BULK_PHONE_PICKUP_CONCURRENCY, selected.length) }, () => runner());
    await Promise.all(workers);

    const sent = results.filter((row) => row?.status === 'sent');
    const skipped = results.filter((row) => row?.status === 'skipped');
    const failed = results.filter((row) => row?.status === 'failed');

    if (result) {
      const detailRows = [...skipped, ...failed];
      const detail = detailRows.length
        ? `<div style="margin-top:8px">${detailRows.map((row) => `<div><strong>${escapeHtml_(row?.student?.name || row?.student?.osis || 'Student')}</strong> — ${escapeHtml_(row?.status === 'skipped' ? 'Skipped' : 'Failed')}: ${escapeHtml_(row?.reason || 'unknown')}</div>`).join('')}</div>`
        : '';
      result.hidden = false;
      result.innerHTML = `<strong>${sent.length} sent</strong> • ${skipped.length} skipped • ${failed.length} failed${detail}`;
    }
    if (progress) progress.textContent = 'Complete.';

    const statusText = `Phone pickup: ${sent.length} sent${skipped.length ? `, ${skipped.length} skipped` : ''}${failed.length ? `, ${failed.length} failed` : ''}.`;
    setStatus(failed.length === 0, statusText);
    if (failed.length) setErr('Some phone pickup requests failed. Review the confirmation window for details; successful requests were still sent.');
    else setErr('');

    emitTeacherFidelityEvent('teacher_phone_pickup_bulk', {
      success: failed.length === 0,
      metadata: {
        selected_count: selected.length,
        sent_count: sent.length,
        skipped_count: skipped.length,
        failed_count: failed.length
      }
    });
  } finally {
    BULK_PHONE_PICKUP_STATE.running = false;
    updateBulkPhonePickupUI_();
    if (confirm) {
      confirm.disabled = true;
      confirm.textContent = 'Sent';
    }
    if (cancel) {
      cancel.disabled = false;
      cancel.textContent = 'Close';
    }
  }
}
/******************** End bulk phone pickup ********************/


// (legacy secret-menu block removed; using initSecretMenu/SECRET_MENU only)

function countChanges(){
  if (!isSelectedAttendancePeriodEditable()) return 0;
  return (lastMergedRows || [])
    .filter(r => !isSystemLockedAttendanceRow(r))
    .filter(r => (normalizeAttendanceCode(r.chosen || 'A') !== normalizeAttendanceCode(r.baseline || 'A')))
    .length;
}

function updateSubmitButtons(){
  const editable = isSelectedAttendancePeriodEditable();
  const n = editable ? countChanges() : 0;
  const label = !editable ? 'View only' : (n ? `Submit changes (${n})` : 'Submit changes');

  if (submitBtn){
    submitBtn.disabled = !editable || n === 0;
    submitBtn.textContent = label;
  }
  if (submitBtnBottom){
    submitBtnBottom.disabled = !editable || n === 0;
    submitBtnBottom.textContent = label;
  }
}

function updateBulkUI(){
  const editable = isSelectedAttendancePeriodEditable();
  const n = editable ? SELECTED_OSIS.size : 0;

  if (!editable && SELECTED_OSIS.size) SELECTED_OSIS.clear();

  if (bulkSelectedCountEl){
    bulkSelectedCountEl.textContent = `${n} selected`;
  }
  if (bulkCodeSelect){
    bulkCodeSelect.disabled = !editable || n === 0;

    // if nothing can be selected, force dropdown back to "Unselected…"
    if (!editable || n === 0) bulkCodeSelect.value = '';
  }

  if (selectAllCb){
    const total = CURRENT_OSIS_LIST.length;
    selectAllCb.disabled = !editable || total === 0;
    if (!editable || !total){
      selectAllCb.checked = false;
      selectAllCb.indeterminate = false;
    } else {
      selectAllCb.checked = (n === total);
      selectAllCb.indeterminate = (n > 0 && n < total);
    }
  }

  updateBulkPhonePickupUI_();
}

function clearSelection(){
  SELECTED_OSIS.clear();
  for (const osis of CURRENT_OSIS_LIST){
    const ui = ROW_UI.get(osis);
    if (ui?.cbEl) ui.cbEl.checked = false;
  }
  updateBulkUI();

  // persist for this view
  const date = dateText.textContent || '';
  const picked = normRoom(roomInput.value);
  const periodLocal = normPeriod(periodInput.value);
  const room = normRoom(resolveRoomForApi(periodLocal, picked));
  saveSelection(date, room, periodLocal, SELECTED_OSIS);
}

function stageBulkCodeToSelected(){
  setErr('');

  const picked = normRoom(roomInput.value);
  const periodLocal = normPeriod(periodInput.value);
  const room = normRoom(resolveRoomForApi(periodLocal, picked));
  const date = dateText.textContent || '';

  if (!isAttendancePeriodEditable(periodLocal)) {
    setErr('This period is view-only until the arrival window or period begins.');
    if (bulkCodeSelect) bulkCodeSelect.value = '';
    return;
  }

  const codeLetter = String(bulkCodeSelect?.value || '').trim().toUpperCase();
  const osisList = Array.from(SELECTED_OSIS);

  // Require an explicit bulk choice
  if (!codeLetter) return;

  if (!osisList.length){
    setErr('Select one or more students first.');
    // reset dropdown back to Unselected so it doesn’t look “applied”
    if (bulkCodeSelect) bulkCodeSelect.value = '';
    return;
  }

  if (!room || !periodLocal){
    setErr('Room + Period are required.');
    if (bulkCodeSelect) bulkCodeSelect.value = '';
    return;
  }

  if (!['P','L','A'].includes(codeLetter)){
    setErr('Pick an attendance code (P/L/A).');
    if (bulkCodeSelect) bulkCodeSelect.value = '';
    return;
  }
  if (isArrivalPeriod(periodLocal) && codeLetter !== 'P'){
    setErr('Arrival Window is Present-only. Late/Absent become available at the bell.');
    if (bulkCodeSelect) bulkCodeSelect.value = '';
    return;
  }

  // Update local state + UI (same style as individual dropdown changes)
  const overrides = loadOverrides(date, room, periodLocal);
  let stagedCount = 0;
  let lockedSkipped = 0;

  for (const osis of osisList){
    const r = ROW_DATA.get(osis);
    const ui = ROW_UI.get(osis);
    if (!r || !ui) continue;
    if (isSystemLockedAttendanceRow(r)) {
      lockedSkipped++;
      continue;
    }

    r.chosen = codeLetter;
    stagedCount++;

    if (ui.selEl){
      ui.selEl.value = codeLetter;
      ui.selEl.className = 'codeSelect codeSelect--' + codeLetter;
    }

    const snapL = normalizeAttendanceCode(r.snapshotLetter || '');
    const scanL = normalizeAttendanceCode(r.scanSuggested || '');
    const baseL = normalizeAttendanceCode(r.baseline || '');
    const pickL = normalizeAttendanceCode(r.chosen || 'A');
    const mismatch = (baseL === 'E' || baseL === 'EL') ? (pickL !== baseL) : (!!snapL && !!scanL && snapL !== scanL);
    r._mismatch = mismatch;
    const changed  = (normalizeAttendanceCode(r.chosen || 'A') !== normalizeAttendanceCode(r.baseline || 'A'));

    if (ui.rowEl){
      ui.rowEl.className =
        'row' + (mismatch ? ' row--mismatch' : '') + (changed ? ' row--changed' : '');
    }

    // Save locally as “only if changed”, otherwise clear
    if (changed) overrides[osis] = codeLetter;
    else delete overrides[osis];

    // Enable Out/In only if Present or Late
    if (ui.outInBtn){
      const codeIsPL = isClassPresenceCode(codeLetter);
      const hasFirstIn = hasSessionFirstIn(osis);
      const blocked = zoneBlocksOutIn(r?.zone);
      const canToggle = codeIsPL && hasFirstIn && !blocked;
      ui.outInBtn.disabled = !canToggle;
      ui.outInBtn.title = canToggle
        ? (ui.outInBtn.dataset.toggleTitle || 'Toggle Out/In')
        : (blocked
            ? 'Disabled while student is With Staff'
            : (!codeIsPL
                ? 'Mark Present, Late, or Excused Late to enable Out/In'
                : 'Submit Present/Late/Excused Late first, or have the student scan the classroom kiosk'));
    }
  }

  saveOverrides(date, room, periodLocal, overrides);

  // IMPORTANT: Submit changes remains the only thing that writes to Worker + logs.
  updateSubmitButtons();
  renderOutInOrganizer();

  // Force deliberate next choice
  if (bulkCodeSelect) bulkCodeSelect.value = '';

  const skipMsg = lockedSkipped ? ` (${lockedSkipped} system-locked EL skipped)` : '';
  setStatus(true, `Staged ${stagedCount} student(s) as ${codeLabel(codeLetter)}${skipMsg} — click Submit changes.`);
  updateBulkUI();
  // After staging bulk changes, clear selection so checkboxes uncheck
  clearSelection();        // clears SELECTED_OSIS, unchecks row checkboxes, persists selection
  if (bulkCodeSelect) bulkCodeSelect.value = '';  // back to "Unselected…"
}
/******************** End bulk selection ********************/


function tickRefreshLabel(){
  if(!lastRefreshTs){
    refreshText.textContent = 'Never';
    return;
  }
  const diffSec = Math.round((Date.now()-lastRefreshTs)/1000);
  refreshText.textContent = `Refreshed ${diffSec}s ago`;
}

async function fetchRosterSnapshotMap(){
  if (DEMO_MODE) {
    const fixture = await loadDemoFixture();
    const data = fixture.hallway_state || { date: fixture.date || getNYDateISO_(), by_location:{}, rows:[] };
    const map = new Map();
    const byLoc = data.by_location || {};
    for (const arr of Object.values(byLoc)) {
      if (!Array.isArray(arr)) continue;
      for (const s of arr) {
        const osis = String(s?.osis || '').trim();
        if (osis) map.set(osis, cloneJson(s));
      }
    }
    if (Array.isArray(data.rows)) {
      for (const s of data.rows) {
        const osis = String(s?.osis || '').trim();
        if (osis && !map.has(osis)) map.set(osis, cloneJson(s));
      }
    }
    return { date: data.date || fixture.date || getNYDateISO_(), map };
  }
  const r = await adminFetch('/admin/hallway_state', { method:'GET' });
  const data = await r.json().catch(()=>null);
  if(!r.ok || !data?.ok) {
    const extra = data?.message ? ` — ${data.message}` : '';
    throw new Error((data?.error || `hallway_state HTTP ${r.status}`) + extra);
  }

  // Build osis->student record map
  // hallway_state groups; safest is to walk all arrays we can find
  const map = new Map();

  const byLoc = data.by_location || {};
  for(const arr of Object.values(byLoc)){
    if(!Array.isArray(arr)) continue;
    for(const s of arr){
      const osis = String(s?.osis || '').trim();
      if(!osis) continue;
      map.set(osis, s);
    }
  }

  // Also: sometimes a flat list exists; keep it if present
  if(Array.isArray(data.rows)){
    for(const s of data.rows){
      const osis = String(s?.osis || '').trim();
      if(!osis) continue;
      if(!map.has(osis)) map.set(osis, s);
    }
  }

  try {
    const p = await adminFetch('/admin/teacher_att/presence_exceptions', { method:'GET' });
    const pj = await p.json().catch(() => null);
    if (p.ok && pj?.ok && pj?.by_osis && typeof pj.by_osis === 'object') {
      for (const [osisRaw, statusRaw] of Object.entries(pj.by_osis)) {
        const osis = String(osisRaw || '').trim();
        if (!osis) continue;
        const rec = map.get(osis) || { osis };
        rec.presence_exception = String(statusRaw || '').trim().toLowerCase();
        map.set(osis, rec);
      }
    }
  } catch {}

  return { date: data.date, map };
}

async function fetchPreview(room, period, whenType, opts = {}){
  if (DEMO_MODE) return getDemoPreview(room, period, opts);
  const u = new URL('/admin/meeting/preview', API_BASE);
  u.searchParams.set('room', room);
  u.searchParams.set('period', period);
  u.searchParams.set('when', whenType);

  if (opts.fresh) u.searchParams.set('fresh', '1');
  if (opts.date) u.searchParams.set('date', String(opts.date));
  if (opts.forceCompute) u.searchParams.set('force_compute', '1');
  if (opts.ignoreOverrides) u.searchParams.set('ignore_overrides', '1');
  if (opts.advisor) u.searchParams.set('advisor', String(opts.advisor));

  const r = await adminFetch(u, { method:'GET' });
  const data = await r.json().catch(()=>null);
  if(!r.ok || !data?.ok) {
    const extra = data?.message ? ` — ${data.message}` : '';
    throw new Error((data?.error || `meeting/preview HTTP ${r.status}`) + extra);
  }
  return data;
}
async function sendPhoneToReturn(osis){
  if (DEMO_MODE) return { ok:true, demo:true, osis };
  const r = await adminFetch('/admin/phone_pass/send_to_return', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ osis })
  });
  const data = await r.json().catch(()=>null);
  if(!r.ok || !data?.ok){
    throw new Error(data?.error || `phone_pass/send_to_return HTTP ${r.status}`);
  }
  return data;
}
function renderRows({ date, room, period, whenType, snapshotRows, computedRows, snapshotMap, sessionState }){
  rowsEl.innerHTML = '';
  lastMergedRows = [];
  // keep secret menu state across refresh
  renderSecretMenu();

  // reset selection + per-row element refs
  ROW_UI = new Map();
  ROW_DATA = new Map();
  CURRENT_OSIS_LIST = [];
  LAST_SESSION_STATE_READY = !!sessionState;
  LAST_SESSION_STATE = sessionState || LAST_SESSION_STATE;
  // restore selection for this view (survives auto-refresh)
  SELECTED_OSIS = loadSelection(date, room, period);
  updateBulkUI();

  const attendanceEditable = isAttendancePeriodEditable(period);
  renderAttendanceReadOnlyState();

  // Only show Out/In for the current period/arrival window.
  const cur = String(CURRENT_PERIOD_LOCAL || '').trim();
  const allowOutIn = isOutInOpenPeriod(period);
  const showRpBadge = isLastScheduledPeriodLocal(period);

  // Collapse the Out/In column + hide header when not allowed
  if (tableBox) tableBox.classList.toggle('noOutIn', !allowOutIn);
  if (outInHeader) outInHeader.style.display = allowOutIn ? '' : 'none';

  // Map rows by OSIS for stable snapshot + computed scan suggestion
  const snapBy = new Map();
  for (const r of (snapshotRows || [])){
    const osis = String(r?.osis || '').trim();
    if (!osis) continue;
    snapBy.set(osis, { codeLetter: normalizeAttendanceCode(r.codeLetter || '') || 'A' });
  }

  const compBy = new Map();
  for (const r of (computedRows || [])){
    const osis = String(r?.osis || '').trim();
    if (!osis) continue;
    compBy.set(osis, {
      codeLetter: normalizeAttendanceCode(r.codeLetter || '') || 'A',
      evidence: r.evidence || null
    });
  }

  // For “end”: if a final snapshot exists, that’s the baseline (what will be sent).
  // If no snapshot exists yet (current/unfinished period), baseline is the scan-computed suggestion.
  const haveSnapshot = snapBy.size > 0;

  // Future periods are view-only: never let cached local attendance overrides alter
  // what the teacher sees before the attendance window opens.
  const overrides = attendanceEditable ? loadOverrides(date, room, period) : {};
  let overridesPruned = false;

  // Union keys
  const allOsis = new Set([...snapBy.keys(), ...compBy.keys()]);
  const merged = [];
  for (const osis of allOsis){
    const snapRec = snapBy.get(osis) || null;
    const compRec = compBy.get(osis) || null;

    const snap = snapshotMap.get(osis) || null;
    const name = snap?.name || '(Unknown)';
    const zone = snap?.zone || '';
    const locLabel = snap?.locLabel || snap?.loc || '';
    // EAGLENEST_STAFF_PULL_TEACHER_BADGE_V1
    const physicalLocLabel = snap?.physical_loc_label || '';
    const staffPullActive = snap?.staff_pull_active === true;
    const staffPullHolder = String(snap?.staff_pull_holder || '').trim();
    const regentsPrep = !!(snap?.regents_prep || snap?.rp);
    const phoneOutActive = !!(snap?.phone_out === true && String(snap?.date || '').trim() === String(date || '').trim());
    const phoneReturnRequested = !!(snap?.phone_return_requested === true && phoneOutActive);
    // TEACHER_ATTENDANCE_DAYTIME_PRESENCE_EXCEPTIONS_V1
    // The Worker already calculates these from physical-presence evidence. Carry
    // the result into the normal daytime roster instead of dropping it here.
    const presenceException = String(snap?.presence_exception || '').trim().toLowerCase();

    const snapshotLetter = normalizeAttendanceCode(snapRec?.codeLetter || '');
    const scanSuggested  = normalizeAttendanceCode(compRec?.codeLetter || '');
    const evidence = compRec?.evidence || null;

    const scanTime = evidence?.lastISO || evidence?.firstISO || null;
    const scanStatus = evidence?.status || (scanSuggested === 'A' ? 'Absent' : '');
    const scanRoom = evidence?.room || '';

    const baseline = normalizeAttendanceCode((haveSnapshot ? snapshotLetter : scanSuggested) || 'A');
    const systemLocked = [baseline, snapshotLetter, scanSuggested].some(isSystemLockedAttendanceCode);

    // UI “chosen” starts from baseline unless user previously tweaked locally
    const chosen = systemLocked ? 'EL' : normalizeAttendanceCode(overrides[osis] || baseline || 'A');
    if (systemLocked && Object.prototype.hasOwnProperty.call(overrides, osis)) {
      delete overrides[osis];
      overridesPruned = true;
    }

    merged.push({
      osis,
      name,
      zone,
      locLabel,
      physicalLocLabel,
      staffPullActive,
      staffPullHolder,
      regentsPrep,
      phoneOutActive,
      phoneReturnRequested,
      presenceException,
      snapshotLetter,
      scanSuggested,
      baseline,
      chosen,
      systemLocked,
      scanTime,
      scanStatus,
      scanRoom
    });
  }
  if (overridesPruned) saveOverrides(date, room, period, overrides);

  // Sort by name then OSIS
  merged.sort((a,b) => {
    const an = String(a.name||'').toLowerCase();
    const bn = String(b.name||'').toLowerCase();
    if(an !== bn) return an.localeCompare(bn);
    return String(a.osis).localeCompare(String(b.osis));
  });

  // Bulk selection context for this view
  CURRENT_OSIS_LIST = merged.map(r => r.osis);
  // prune selection to what's visible now
  const visible = new Set(CURRENT_OSIS_LIST);
  let pruned = false;
  for (const osis of Array.from(SELECTED_OSIS)){
    const row = merged.find(r => r.osis === osis);
    if (!attendanceEditable || !visible.has(osis) || isSystemLockedAttendanceRow(row)) {
      SELECTED_OSIS.delete(osis);
      pruned = true;
    }
  }
  if (pruned) saveSelection(date, room, period, SELECTED_OSIS);
  updateBulkUI();

  // helper: refresh Submit button state (global)
  // NOTE: updateSubmitButtons() uses lastMergedRows

  for(const r of merged){
    const computeMismatch = () => {
      const snapL = normalizeAttendanceCode(r.snapshotLetter || '');
      const scanL = normalizeAttendanceCode(r.scanSuggested || '');
      const baseL = normalizeAttendanceCode(r.baseline || '');
      const pickL = normalizeAttendanceCode(r.chosen || 'A');

      // Excused-style baselines should not show red by default.
      // Show red only when a user changes away from that excused status.
      if (baseL === 'E' || baseL === 'EL') return pickL !== baseL;

      return !!snapL && !!scanL && (snapL !== scanL);
    };

    const mismatch = computeMismatch();
    const changed  = normalizeAttendanceCode(r.chosen || 'A') !== normalizeAttendanceCode(r.baseline || 'A');

    const row = document.createElement('div');
    row.className = 'row' + (mismatch ? ' row--mismatch' : '') + (changed ? ' row--changed' : '');

    // stash mismatch flag for bulk updater
    r._mismatch = mismatch;

    // selection checkbox (left column)
    const c0 = document.createElement('div');
    c0.className = 'selCell';
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = attendanceEditable && SELECTED_OSIS.has(r.osis);
    if (!attendanceEditable) {
      cb.checked = false;
      cb.disabled = true;
      cb.title = 'View only — attendance editing opens when the arrival window or period begins.';
      SELECTED_OSIS.delete(r.osis);
    } else if (r.systemLocked) {
      cb.checked = false;
      cb.disabled = true;
      cb.title = 'Excused Late is system-controlled and cannot be changed by teachers.';
      SELECTED_OSIS.delete(r.osis);
    }
    cb.addEventListener('change', () => {
      if (!attendanceEditable || r.systemLocked) return;
      if (cb.checked) SELECTED_OSIS.add(r.osis);
      else SELECTED_OSIS.delete(r.osis);
      updateBulkUI();
      saveSelection(date, room, period, SELECTED_OSIS);
    });
    c0.appendChild(cb);

    let outInBtn = null; // set only if allowOutIn column is rendered

    const c1 = document.createElement('div');
    c1.className = 'name';

    const top = document.createElement('div');
    top.className = 'top';

    const student = document.createElement('div');
    student.className = 'student';
    student.textContent = r.name;
    student.style.cursor = 'pointer';
    student.addEventListener('click', (ev) => {
      openSecretMenuAtEvent(ev, {
        osis: r.osis,
        name: r.name,
        date,
        room,
        periodLocal: period
      });
    });

    // Optional right-click support too:
    student.addEventListener('contextmenu', (ev) => {
      openSecretMenuAtEvent(ev, {
        osis: r.osis,
        name: r.name,
        date,
        room,
        periodLocal: period
      });
    });

    const dot = document.createElement('span');
    dot.className = 'zoneDot ' + zoneToDotClass(r.zone);
    const label = r.zone ? String(r.zone).replace(/_/g,' ') : 'unknown';
    dot.title = label;
    dot.setAttribute('aria-label', label);

    top.appendChild(dot);      // ✅ shows on mobile (CSS)
    top.appendChild(student);
    top.appendChild(makePhoneIndicator_(r.osis, r.phoneOutActive, r.phoneReturnRequested));
    if (r.staffPullActive) {
      const staffChip = document.createElement('span');
      staffChip.className = 'chip chip--staff';
      staffChip.textContent = 'With Staff';
      staffChip.title = r.staffPullHolder
        ? `Current Staff Pull: ${r.staffPullHolder}` : 'Current Staff Pull (today)';
      top.appendChild(staffChip);
    }

    // TEACHER_ATTENDANCE_DAYTIME_PRESENCE_EXCEPTIONS_V1
    // Exception badges describe what EagleNEST actually knows. They do not infer
    // absence from a missing scan, and LEFT EARLY remains more specific than the
    // generic off-campus location produced by Early Dismissal.
    const presenceCode = String(r.presenceException || '').trim().toLowerCase();
    const presenceLabels = {
      left_early: 'LEFT EARLY',
      off_campus: 'OFF CAMPUS',
      missed_am_scan: 'MISSED AM SCAN',
      not_seen_today: 'NOT SEEN TODAY'
    };
    if (presenceLabels[presenceCode]) {
      const presenceChip = document.createElement('span');
      presenceChip.className = 'chip';
      presenceChip.dataset.presenceException = presenceCode;
      presenceChip.textContent = presenceLabels[presenceCode];
      presenceChip.style.fontWeight = '900';
      presenceChip.style.letterSpacing = '0.02em';
      if (presenceCode === 'left_early') {
        presenceChip.style.borderColor = 'rgba(56,189,248,0.62)';
        presenceChip.style.background = 'var(--bath-soft)';
        presenceChip.title = 'An active Early Dismissal record exists for this student today.';
      } else if (presenceCode === 'off_campus') {
        presenceChip.style.borderColor = 'rgba(239,68,68,0.62)';
        presenceChip.style.background = 'var(--bad-soft)';
        presenceChip.title = 'Student is explicitly off campus.';
      } else if (presenceCode === 'missed_am_scan') {
        presenceChip.style.borderColor = 'rgba(245,158,11,0.62)';
        presenceChip.style.background = 'var(--warn-soft)';
        presenceChip.title = 'Physical scan evidence exists today, but no morning entrance scan is recorded.';
      } else {
        presenceChip.style.borderColor = 'rgba(239,68,68,0.45)';
        presenceChip.style.background = 'var(--bad-soft)';
        presenceChip.title = 'No morning entrance scan or other physical scan evidence is recorded today.';
      }
      top.appendChild(presenceChip);
    }

    // LEFT EARLY / OFF CAMPUS already communicate the off-campus state more
    // clearly, so do not render a second generic "off campus" chip beside them.
    if (r.zone && !(r.zone === 'off_campus' && (presenceCode === 'left_early' || presenceCode === 'off_campus'))) {
      const chip = document.createElement('span');
      chip.className = 'chip ' + zoneToChipClass(r.zone);
      chip.textContent = String(r.zone).replace(/_/g, ' ');
      top.appendChild(chip);   // ✅ shows on desktop (CSS)
    }

    if (showRpBadge && r.regentsPrep) {
      const rpChip = document.createElement('span');
      rpChip.className = 'chip chip--rp';
      rpChip.textContent = 'RP';
      rpChip.title = 'Regents Prep';
      top.appendChild(rpChip);
    }

    const sub = document.createElement('div');
    sub.className = 'subline';

    // Normalize labels so "RM 112" / "Room 112" / "112" compare cleanly
    const normRoomKey = (s) => String(s || '')
      .toLowerCase()
      .trim()
      .replace(/\s+/g, '')
      .replace(/^rm/, '')
      .replace(/^room/, '')
      .replace(/[^a-z0-9]/g, '');

    const selectedRoomKey = normRoomKey(room);

    // Only highlight wrong-room when viewing the CURRENT period (same rule as Out/In)
    const isCurrentPeriodView = allowOutIn;

    // Determine wrong-room: student is in class zone, has a locLabel, and it doesn't match selected room
    const studentRoomKey = normRoomKey(r.physicalLocLabel);
    const isWrongRoomNow =
      isCurrentPeriodView &&
      !r.staffPullActive &&
      String(r.zone || '') === 'class' &&
      !!studentRoomKey &&
      !!selectedRoomKey &&
      (studentRoomKey !== selectedRoomKey);

    // Build subline as spans so we can style only the location part
    let added = false;
    const addSep = () => {
      if (added) sub.appendChild(document.createTextNode(' • '));
      added = true;
    };
    const addTextPart = (text, className) => {
      addSep();
      const span = document.createElement('span');
      if (className) span.className = className;
      span.textContent = text;
      sub.appendChild(span);
    };

    if (r.locLabel) {
      addTextPart(r.locLabel, isWrongRoomNow ? 'sublinePart--wrongRoom' : '');
    }

    if (r.scanRoom && r.scanRoom.toLowerCase() !== room.toLowerCase()) {
      addTextPart(`scan@${r.scanRoom}`, '');
    }

    if (mismatch) {
      const baseL = normalizeAttendanceCode(r.baseline || '');
      const pickL = normalizeAttendanceCode(r.chosen || 'A');
      if ((baseL === 'E' || baseL === 'EL') && pickL !== baseL) {
        addTextPart(`changed from ${codeLabel(baseL)}`, '');
      } else if (!((baseL === 'E' || baseL === 'EL') && pickL === baseL)) {
        addTextPart(`mismatch (scan:${codeLabel(r.scanSuggested)} vs snap:${codeLabel(r.snapshotLetter)})`, '');
      }
    }

    if (!added) sub.textContent = '—';

    c1.appendChild(top);
    c1.appendChild(sub);

    if (r.phoneOutActive) {
      const actionLine = document.createElement('div');
      actionLine.className = 'actionLine';

      const lockerHint = document.createElement('div');
      lockerHint.className = 'muted';
      lockerHint.style.fontSize = '0.76rem';
      lockerHint.style.fontWeight = '800';
      lockerHint.textContent = phoneLockerLabel_(
        BULK_PHONE_PICKUP_STATE.phoneRosterByOsis.get(String(r.osis || '').trim()) || {}
      );
      actionLine.appendChild(lockerHint);

      const phoneBtn = document.createElement('button');
      phoneBtn.type = 'button';
      phoneBtn.className = 'btn btn-mini btn-primary';
      phoneBtn.textContent = r.phoneReturnRequested ? 'Student Sent to Return' : 'Send Student to Return Phone';
      phoneBtn.disabled = !!r.phoneReturnRequested;
      phoneBtn.title = r.phoneReturnRequested
        ? 'Phone return has already been requested'
        : 'Mark this student as sent to return their phone';
      phoneBtn.addEventListener('click', async () => {
        phoneBtn.disabled = true;
        try {
          await sendPhoneToReturn(r.osis);
          setStatus(true, `Sent ${r.name} to return phone.`);
          if (window.__refreshing) return;
          window.__refreshing = true;
          await refreshOnce();
        } catch (e) {
          phoneBtn.disabled = false;
          setErr(e?.message || String(e));
          setStatus(false, 'Error');
        } finally {
          window.__refreshing = false;
        }
      });
      actionLine.appendChild(phoneBtn);
      c1.appendChild(actionLine);
    }

    const c2 = document.createElement('div');
    c2.className = 'mono muted hide-sm';
    c2.textContent = r.osis;

    const c3 = document.createElement('div');
    const sel = document.createElement('select');
    const currentCode = r.systemLocked ? 'EL' : normalizeAttendanceCode(r.chosen || r.baseline || 'A');
    const specialOptions = [];
    if (!r.systemLocked) {
      for (const v of [r.chosen, r.baseline, r.scanSuggested, r.snapshotLetter]) {
        const c = normalizeAttendanceCode(v);
        if (c === 'E' && !specialOptions.includes(c)) specialOptions.push(c);
      }
    }
    const arrivalMode = isArrivalPeriod(period);
    const baselineCode = normalizeAttendanceCode(r.baseline || 'A') || 'A';
    const selectOptions = r.systemLocked
      ? ['EL']
      : arrivalMode
        ? Array.from(new Set([baselineCode, 'P']))
        : ['P','L','A', ...specialOptions];

    for(const opt of selectOptions){
      const o = document.createElement('option');
      o.value = opt;
      o.textContent = codeLabel(opt);
      sel.appendChild(o);
    }

    sel.value = selectOptions.includes(currentCode) ? currentCode : (selectOptions[0] || 'A');
    r.chosen = sel.value;
    sel.className = 'codeSelect codeSelect--' + (r.chosen || 'A');
    sel.title = `Baseline: ${codeLabel(r.baseline)} • Scan: ${codeLabel(r.scanSuggested)} • Snapshot: ${codeLabel(r.snapshotLetter)}`;
    if (!attendanceEditable) {
      sel.disabled = true;
      sel.title = 'View only — attendance editing opens when the arrival window or period begins.';
    } else if (r.systemLocked) {
      sel.disabled = true;
      sel.title = 'Excused Late is system-controlled and cannot be changed by teachers.';
    }

    sel.addEventListener('change', () => {
      if (!attendanceEditable) {
        sel.value = normalizeAttendanceCode(r.baseline || 'A') || 'A';
        r.chosen = sel.value;
        return;
      }
      if (r.systemLocked) {
        sel.value = 'EL';
        r.chosen = 'EL';
        return;
      }
      r.chosen = normalizeAttendanceCode(sel.value || 'A');

      // update color
      sel.className = 'codeSelect codeSelect--' + r.chosen;

      // Save locally as “only if changed”, otherwise clear
      const obj = loadOverrides(date, room, period);
      if (normalizeAttendanceCode(r.chosen) !== normalizeAttendanceCode(r.baseline || 'A')){
        obj[r.osis] = r.chosen;
      } else {
        delete obj[r.osis];
      }
      saveOverrides(date, room, period, obj);

      // Update row styles + submit state
      const mismatchNow = computeMismatch();
      r._mismatch = mismatchNow;
      row.className = 'row' + (mismatchNow ? ' row--mismatch' : '') + (normalizeAttendanceCode(r.chosen || 'A') !== normalizeAttendanceCode(r.baseline || 'A') ? ' row--changed' : '');
      updateSubmitButtons();

      // Enable Out/In only if Present or Late AND first scan into room exists
      if (outInBtn){
        const codeIsPL = isClassPresenceCode(r.chosen);
        const hasFirstIn = hasSessionFirstIn(r.osis);
        const blocked = zoneBlocksOutIn(r.zone);
        const canToggle = codeIsPL && hasFirstIn && !blocked;
        outInBtn.disabled = !canToggle;
        if (canToggle) {
          outInBtn.title = outInBtn.dataset.toggleTitle || 'Toggle Out/In';
        } else {
          outInBtn.title = blocked
            ? 'Disabled while student is With Staff'
            : (!codeIsPL
                ? 'Mark Present, Late, or Excused Late to enable Out/In'
                : 'Submit Present/Late/Excused Late first, or have the student scan the classroom kiosk');
        }
      }
      renderOutInOrganizer();
    });

    c3.style.textAlign = 'center';
    c3.appendChild(sel);

    // store per-row refs for bulk actions
    const uiRef = { rowEl: row, cbEl: cb, selEl: sel, outInBtn: null };
    ROW_UI.set(r.osis, uiRef);
    ROW_DATA.set(r.osis, r);

    const c4 = document.createElement('div');
    c4.className = 'hide-sm';
    c4.textContent = r.scanTime ? fmtClock(r.scanTime) : '—';

    row.appendChild(c0);
    row.appendChild(c1);
    row.appendChild(c2);
    row.appendChild(c3);
    row.appendChild(c4);

    // Out/In only if selected period matches current period
    if (allowOutIn) {
      const c5 = document.createElement('div');
      c5.className = 'hide-sm';

      const sessRec = sessionState?.students ? sessionState.students[r.osis] : null;
      const effectiveOut = getSessionOutRec(r.osis);
      const isOut = !!effectiveOut?.isOut;
      const outSinceISO = effectiveOut?.outSinceISO || null;

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn btn-mini ' + (isOut ? 'btn-in' : 'btn-out');
      btn.dataset.osis = String(r.osis || '').trim();
      btn.textContent = (isOut && outSinceISO) ? `IN ${elapsedFromISO(outSinceISO)}` : (isOut ? 'IN' : 'OUT');
      btn.title = (isOut && outSinceISO) ? `Out since ${outSinceISO}` : 'Toggle Out/In';

      // store "real" tooltip so we can restore after being disabled
      btn.dataset.toggleTitle = btn.title;

      // Enable Out/In only if Present or Late
      outInBtn = btn;
      try{ uiRef.outInBtn = btn; }catch{}
      const codeIsPL = isClassPresenceCode(r.chosen);
      const hasFirstIn = !!(sessRec && sessRec.firstInISO);
      const blocked = zoneBlocksOutIn(r.zone);
      const canToggleInitial = codeIsPL && hasFirstIn && !blocked;
      btn.disabled = !canToggleInitial;
      if (!canToggleInitial) {
        btn.title = blocked
          ? 'Disabled while student is With Staff'
          : (!codeIsPL
              ? 'Mark Present, Late, or Excused Late to enable Out/In'
              : 'Submit Present/Late/Excused Late first, or have the student scan the classroom kiosk');
      }

      btn.addEventListener('click', async () => {
        btn.disabled = true;
        const beforeLabel = btn.textContent;
        btn.textContent = 'Saving…';
        try{
          const res = await toggleClassSessionOutIn({ date, room, periodLocal: period, osis: r.osis });
          if (!sessionState) sessionState = { ok:true, students:{}, effective_out_by_osis:{} };
          applyToggleResultToSessionState(sessionState, r.osis, res);
          LAST_SESSION_STATE = sessionState;
          LAST_SESSION_STATE_READY = true;

          btn.className = 'btn btn-mini ' + (res.isOut ? 'btn-in' : 'btn-out');
          btn.textContent = outBtnLabelFor(r.osis);

          // refresh "real" tooltip
          btn.dataset.toggleTitle = (res.isOut && res.outSinceISO) ? `Out since ${res.outSinceISO}` : 'Toggle Out/In';
          btn.title = btn.dataset.toggleTitle;
          renderOutInOrganizer();
          setErr('');
          setStatus(true, `${r.name || r.osis} marked ${res.isOut ? 'OUT' : 'IN'}${res.historical_closeout ? ' (period closeout)' : ''}.`);
        } catch(e) {
          setErr(e?.message || String(e));
          setStatus(false, 'Out/In change failed');
          btn.textContent = beforeLabel;
        } finally {
          // stay disabled unless Present/Late, first-in exists, and student is not With Staff
          const codeIsPL = isClassPresenceCode(r.chosen);
          const hasFirstInNow = !!(sessionState?.students?.[r.osis]?.firstInISO || sessRec?.firstInISO || hasSessionFirstIn(r.osis));
          const blocked = zoneBlocksOutIn(r.zone);
          const canToggleNow = codeIsPL && hasFirstInNow && !blocked;
          btn.disabled = !canToggleNow;
          if (!canToggleNow) {
            btn.title = blocked
              ? 'Disabled while student is With Staff'
              : (!codeIsPL
                  ? 'Mark Present, Late, or Excused Late to enable Out/In'
                  : 'Submit Present/Late/Excused Late first, or have the student scan the classroom kiosk');
          } else {
            btn.title = btn.dataset.toggleTitle || 'Toggle Out/In';
          }
          if (btn.textContent === 'Saving…') btn.textContent = beforeLabel;
        }
      });

      c5.appendChild(btn);
      row.appendChild(c5);
    }

    rowsEl.appendChild(row);
    lastMergedRows.push(r);
  }

  const advisorDisplay = selectedAdvisorLabelForApi(period);
  const roomDisplay = advisorDisplay
    ? (advisorDisplay === room ? advisorDisplay : `${advisorDisplay} (${room})`)
    : room;

  subtitleRight.textContent =
    `${roomDisplay} • P${period} • ${whenType} • ${merged.length} students` +
    (haveSnapshot ? ' • (snapshot)' : ' • (live)') +
    (attendanceEditable ? '' : ' • VIEW ONLY') +
    (allowOutIn ? '' : ' • (Out/In hidden)');

  // cache last context for Organizer view
  LAST_CTX = { date, room, period };
  LAST_SESSION_STATE = sessionState || LAST_SESSION_STATE;

  tickOutElapsed();
  renderOutInOrganizer();

  updateBulkUI();
  updateSubmitButtons();
  renderSecretMenu();
}

async function submitChanges(){
  if (PAGE_MODE === 'after_school') return;
  setErr('');
  const picked = normRoom(roomInput.value);          // advisor label during lunch
  const periodLocal = normPeriod(periodInput.value);
  const room = normRoom(resolveRoomForApi(periodLocal, picked)); // real room for API
  const whenType = 'end';
  const date = dateText.textContent || '';

  if(!room || !periodLocal){
    setErr('Room + Period are required.');
    return;
  }

  if (!isAttendancePeriodEditable(periodLocal)) {
    setErr('This period is view-only until the arrival window or period begins.');
    updateSubmitButtons();
    return;
  }

  // Only send rows whose CHOSEN differs from BASELINE
  const changes = (lastMergedRows || [])
    .filter(r => !isSystemLockedAttendanceRow(r))
    .filter(r => (normalizeAttendanceCode(r.chosen || 'A') !== normalizeAttendanceCode(r.baseline || 'A')))
    .map(r => ({ osis: String(r.osis), codeLetter: normalizeAttendanceCode(r.chosen || 'A') }));

  if (!changes.length){
    setErr('No changes to submit.');
    return;
  }

  if (submitBtn){ submitBtn.disabled = true; submitBtn.textContent = 'Submitting…'; }
  if (submitBtnBottom){ submitBtnBottom.disabled = true; submitBtnBottom.textContent = 'Submitting…'; }
  try{
    if (DEMO_MODE) {
      for (const change of changes) {
        DEMO_SUBMITTED_CODES[String(change.osis || '').trim()] = normalizeAttendanceCode(change.codeLetter || 'A');
      }
      saveOverrides(date, room, periodLocal, {});
      setStatus(true, `Demo saved ${changes.length} change${changes.length === 1 ? '' : 's'}.`);
      await refreshOnce();
      return;
    }

    const r = await adminFetch('/admin/teacher_att/submit', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        date,
        room,
        periodLocal,
        whenType,
        advisor: selectedAdvisorLabelForApi(periodLocal),
        changes
      })
    });

    const data = await r.json().catch(()=>null);
    if(!r.ok || !data?.ok){
      throw new Error(data?.error || `submit HTTP ${r.status}`);
    }

    const failedRows = Array.isArray(data?.rowResults)
      ? data.rowResults.filter((row) => row && row.applied === false && row.osis)
      : [];
    const failedSet = new Set(failedRows.map((row) => String(row.osis || '').trim()).filter(Boolean));
    const remainingOverrides = {};
    for (const change of changes) {
      const osis = String(change?.osis || '').trim();
      if (osis && failedSet.has(osis)) remainingOverrides[osis] = normalizeAttendanceCode(change.codeLetter || 'A');
    }
    // Only successful rows are cleared. Any row the server rejected stays staged.
    saveOverrides(date, room, periodLocal, remainingOverrides);

    const failureMessage = failedRows.length
      ? (() => {
          const reasons = Array.from(new Set(failedRows.map((row) => String(row.error || 'not_applied'))));
          return `${failedRows.length} change${failedRows.length === 1 ? '' : 's'} still need attention: ${reasons.join(', ')}`;
        })()
      : '';

    const appliedCount = Number(data?.applied_count || 0);
    const msg = failedRows.length
      ? `Saved ${appliedCount}; ${failedRows.length} not applied.`
      : data?.mode === 'arrival_window'
        ? 'Present check-ins saved for the Arrival Window.'
        : data?.deferred
          ? (data?.mode === 'past_pending_end'
              ? 'Saved. This will be included when the period-end snapshot runs.'
              : 'Saved. Will be included in the period-end snapshot.')
          : (data?.gas?.ok
              ? 'Saved. PowerSchool update queued.'
              : (data?.gas ? 'Saved, but the PowerSchool queue handoff failed.' : 'Saved.'));
    setStatus(failedRows.length === 0, msg);
    await refreshOnce();
    if (failureMessage) setErr(failureMessage);
  } catch (err) {
    emitTeacherFidelityEvent('teacher_attendance_submit_error', {
      success: false,
      error_code: 'submit_failed',
      error_message: err?.message || String(err),
      metadata: {
        date,
        change_count: changes.length
      }
    });
    throw err;
  } finally {
    updateSubmitButtons();
  }
}

function shortZoneLabel(zone){
  const z = String(zone || '').trim();
  if (!z) return 'Unknown';
  if (z === 'off_campus') return 'Off Campus';
  if (z === 'with_staff') return 'With Staff';
  if (z === 'after_school') return 'After School';
  return z.replace(/_/g, ' ').replace(/\b\w/g, m => m.toUpperCase());
}


function renderAfterSchoolActivityRows(data){
  if(tableBox)tableBox.classList.add('afterSchoolMode');if(thStudent)thStudent.textContent='Student';if(thCode)thCode.textContent='Membership / Current';if(outInHeader)outInHeader.textContent='Attendance';
  rowsEl.innerHTML='';lastMergedRows=[];LAST_SESSION_STATE_READY=false;const list=Array.isArray(data?.students)?data.students:[];
  for(const r of list){const osis=String(r?.osis||'').trim();if(!osis)continue;const row=document.createElement('div');row.className='row';const c1=document.createElement('div');c1.className='name';const top=document.createElement('div');top.className='top';const dot=document.createElement('span');dot.className='zoneDot '+zoneToDotClass(r?.zone||'');dot.title=shortZoneLabel(r?.zone||'');const student=document.createElement('div');student.className='student';student.textContent=String(r?.name||'(Unknown)');const badge=document.createElement('span');badge.className='activityBadge'+(r?.extra_today?' extra':'');badge.textContent=r?.extra_today?'Extra today':'Rostered';top.append(dot,student,badge);const sub=document.createElement('div');sub.className='subline';sub.textContent=`${osis} • ${r?.location_label||shortZoneLabel(r?.zone||'')}${r?.attended?' • Attended today':''}`;c1.append(top,sub);
    const c2=document.createElement('div');c2.className='mono muted';c2.textContent=`${r?.membership_type==='extra'?'EXTRA':'BASE'} • ${r?.currently_in_room?'IN LOCATION':String(r?.attendance_status||'expected').toUpperCase()}`;
    const c3=document.createElement('div'),btn=document.createElement('button');btn.type='button';if(r?.off_campus&&r?.attendance_status!=='present'){btn.className='btn btn-mini';btn.textContent='OFF';btn.disabled=true;btn.title='Student is currently off campus.';}else{const present=r?.attendance_status==='present';btn.className='btn btn-mini '+(present?'btn-out':'btn-in');btn.textContent=present?'OUT':'HERE';btn.title=present?'Mark no longer in this activity':'Mark present in this activity';btn.addEventListener('click',async()=>{btn.disabled=true;const room=normRoom(roomInput?.value||'');try{await toggleAfterSchoolActivity({rosterId:data.activity.roster_id,osis,to:present?'out':'in',room});if(room)await afterSchoolToggle({date:data.date,homeRoomLabel:room,osis,to:present?'out':'in'});}catch(e){setErr(e?.message||String(e));setStatus(false,'Error');}finally{if(!window.__refreshing){window.__refreshing=true;refreshOnce().catch(()=>{}).finally(()=>window.__refreshing=false);}}});}c3.appendChild(btn);row.append(c1,c2,c3);rowsEl.appendChild(row);}
  const a=data?.activity||{},c=data?.counts||{},room=data?.session?.actual_room||'';subtitleRight.textContent=`${a.name||'Activity'} • ${a.action_label||'After School'}${room?` • ${room}`:' • No location'} • ${Number(c.base||0)} rostered + ${Number(c.extras||0)} extras`;renderTeacherClassCounts({total:Number(c.total||0),inClass:Number(c.present||0)});dateText.textContent=data?.date||'—';
}
async function refreshAfterSchoolActivityOnce(){setErr('');const activity=selectedAfterSchoolActivity();if(!activity)return;const room=normRoom(roomInput?.value||'');lastRefreshTs=Date.now();tickRefreshLabel();setStatus(true,'Loading activity…');await startAfterSchoolActivity(activity.roster_id,room);if(room)await syncAfterSchoolActivity(activity.roster_id,room);const data=await fetchAfterSchoolActivity(activity.roster_id,room);renderAfterSchoolActivityRows(data);clearBehaviorLogSection_();setLiveStatusFromBehaviorState();}

function renderAfterSchoolRows({ date, homeRoomLabel, rows }){
  if (tableBox) tableBox.classList.add('afterSchoolMode');

  // header labels (3 cols: Student • Current • In/Out)
  if (thStudent) thStudent.textContent = 'Student';
  if (thCode) thCode.textContent = 'Current';
  if (outInHeader) outInHeader.textContent = 'In/Out';

  rowsEl.innerHTML = '';
  lastMergedRows = [];
  LAST_SESSION_STATE_READY = false;

  const list = Array.isArray(rows) ? rows : [];

  // Sort by name
  list.sort((a,b) => String(a?.name||'').localeCompare(String(b?.name||''), undefined, { sensitivity:'base' }));

  for (const r of list){
    const osis = String(r?.osis || '').trim();
    if (!osis) continue;

    const inRoom = !!r?.in_room;
    const zone = String(r?.zone || '').trim();
    const locLabel = String(r?.locLabel || r?.loc || '').trim();

    const row = document.createElement('div');
    row.className = 'row';

    // c1: Student block
    const c1 = document.createElement('div');
    c1.className = 'name';

    const top = document.createElement('div');
    top.className = 'top';

    const dot = document.createElement('span');
    dot.className = 'zoneDot ' + zoneToDotClass(zone);
    dot.title = shortZoneLabel(zone);
    dot.setAttribute('aria-label', shortZoneLabel(zone));

    const student = document.createElement('div');
    student.className = 'student';
    student.textContent = String(r?.name || '(Unknown)');

    top.appendChild(dot);
    top.appendChild(student);

    if (zone) {
      const chip = document.createElement('span');
      chip.className = 'chip ' + zoneToChipClass(zone);
      chip.textContent = String(zone).replace(/_/g, ' ');
      top.appendChild(chip);
    }

    const sub = document.createElement('div');
    sub.className = 'subline';
    const nowTxt = locLabel ? locLabel : shortZoneLabel(zone);
    sub.textContent = `${osis} • Now: ${nowTxt}`;

    c1.appendChild(top);
    c1.appendChild(sub);

    // c2: Current
    const c2 = document.createElement('div');
    c2.className = 'mono muted';
    c2.textContent = inRoom ? 'IN ROOM' : shortZoneLabel(zone);
    const presenceCode = String(snap?.presence_exception || '').trim().toLowerCase();
    const presenceLabels = {
      left_early: 'LEFT EARLY',
      off_campus: 'OFF CAMPUS',
      missed_am_scan: 'MISSED AM SCAN',
      not_seen_today: 'NOT SEEN TODAY'
    };
    if (presenceLabels[presenceCode]) {
      c2.textContent = presenceLabels[presenceCode];
      c2.classList.remove('muted');
      c2.style.fontWeight = '900';
      c2.title = presenceCode === 'missed_am_scan'
        ? 'Physical scan evidence exists today, but no morning entrance scan is recorded.'
        : presenceCode === 'not_seen_today'
          ? 'No morning entrance scan or other physical scan evidence is recorded today.'
          : presenceCode === 'left_early'
            ? 'An active Early Dismissal record exists for this student today.'
            : 'Student is explicitly off campus.';
    }

    // c3: In/Out button
    const c3 = document.createElement('div');
    const btn = document.createElement('button');
    btn.type = 'button';

    const isOffCampus = (zone === 'off_campus');
    if (isOffCampus) {
      // Student scanned out at Front Entrance — keep listed under home room,
      // but don't allow teachers to override back to IN from the page.
      btn.className = 'btn btn-mini';
      btn.textContent = 'OFF';
      btn.title = 'Off Campus — student scanned out (Front Entrance)';
      btn.disabled = true;
    } else {
      btn.className = 'btn btn-mini ' + (inRoom ? 'btn-out' : 'btn-in');
      btn.textContent = inRoom ? 'OUT' : 'IN';
      btn.title = inRoom ? 'Send to Hallway' : 'Bring back into the room';

      btn.addEventListener('click', async () => {
        btn.disabled = true;
        try{
          await afterSchoolToggle({ date, homeRoomLabel, osis, to: inRoom ? 'out' : 'in' });
        }catch(e){
          setErr(e?.message || String(e));
          setStatus(false, 'Error');
        }finally{
          // Re-pull so we reflect real scans (bathroom, off-campus, etc.)
          if (window.__refreshing) return;
          window.__refreshing = true;
          refreshOnce().catch(()=>{}).finally(() => (window.__refreshing = false));
        }
      });
    }

    c3.appendChild(btn);

    row.appendChild(c1);
    row.appendChild(c2);
    row.appendChild(c3);
    rowsEl.appendChild(row);
  }

  subtitleRight.textContent = `${String(homeRoomLabel || '').trim()} • After School • ${list.length} students`;
  renderTeacherClassCounts({
    total: list.length,
    inClass: list.filter((row) => !!row?.in_room).length
  });
  dateText.textContent = date || '—';
}

async function refreshClassOnce(){
  setErr('');
  const picked = normRoom(roomInput.value); // advisor label during lunch
  const period = normPeriod(periodInput.value);
  const room = normRoom(resolveRoomForApi(period, picked)); // real room for API
  const whenType = 'end';

  if(!room || !period){
    setErr('Room + Period are required.');
    return;
  }

  lastRefreshTs = Date.now();
  tickRefreshLabel();
  setStatus(true, 'Loading…');

  // Advisor/FM and lunch views pass the UI label separately while room stays physical.
  const advisor = selectedAdvisorLabelForApi(period);

  const [snap, snapView, computed] = await Promise.all([
    fetchRosterSnapshotMap(),
    fetchPreview(room, period, whenType, { forceCompute:false, advisor }),
    fetchPreview(room, period, whenType, { forceCompute:true, ignoreOverrides:true, advisor })
  ]);

  const date = (snap && snap.date) || (snapView && snapView.date) || (computed && computed.date) || '—';
  dateText.textContent = date;

  let sessionState = null;
  try{
    sessionState = await fetchClassSessionState(date, room, period);
  }catch(_){
    sessionState = null;
  }

  // ensure normal layout class
  if (tableBox) tableBox.classList.remove('afterSchoolMode');

  renderRows({
    date,
    room,
    period,
    whenType,
    snapshotRows: Array.isArray(snapView?.rows) ? snapView.rows : [],
    computedRows: Array.isArray(computed?.rows) ? computed.rows : [],
    snapshotMap: (snap && snap.map) ? snap.map : new Map(),
    sessionState
  });
  await refreshBehaviorLogForContext_({ date, room, periodLocal: period });

  setLiveStatusFromBehaviorState();
  emitTeacherFidelityEvent('teacher_period_loaded', {
    success: true,
    metadata: {
      date,
      row_count: Array.isArray(lastMergedRows) ? lastMergedRows.length : 0,
      refresh_mode: 'class'
    }
  });
}

async function refreshAfterSchoolOnce(){
  if(selectedAfterSchoolActivity())return refreshAfterSchoolActivityOnce();
  setErr('');
  const homeRoomLabel = normRoom(roomInput.value);
  if (!homeRoomLabel){
    setErr('Room is required for General After-School. Select an Activity to take attendance without a location.');
    return;
  }

  lastRefreshTs = Date.now();
  tickRefreshLabel();
  setStatus(true, 'Loading…');

  const data = await fetchAfterSchoolRoom(homeRoomLabel);
  const date = String(data?.date || '').trim();
  renderAfterSchoolRows({ date, homeRoomLabel, rows: (data?.students || data?.rows || []) });
  clearBehaviorLogSection_();
  setLiveStatusFromBehaviorState();
  emitTeacherFidelityEvent('teacher_period_loaded', {
    success: true,
    metadata: {
      date,
      row_count: Array.isArray(data?.students || data?.rows) ? (data.students || data.rows).length : 0,
      refresh_mode: 'after_school'
    }
  });
}

async function refreshOnce(){
  if (PAGE_MODE === 'after_school') return refreshAfterSchoolOnce();
  return refreshClassOnce();
}

document.addEventListener('visibilitychange', () => {
  if (!IS_AUTHED) return;
  if (document.hidden) stopAutoRefresh();
  else startAutoRefresh();
});

let CURRENT_PERIOD_TIMER = null;

function renderCurrentPeriod(opts){
  if(!currentPeriodText) return;

  const cur = String(opts?.current_period_local || '').trim();
  const arrival = String(opts?.arrival_period_local || '').trim();
  CURRENT_PERIOD_LOCAL = cur;
  ARRIVAL_PERIOD_LOCAL = arrival;

  const po = opts?.period_options;
  const pretty = (value) => {
    let label = String(value || '');
    if (Array.isArray(po)) {
      const found = po.find(x => String(x?.value) === String(value || ''));
      if (found?.label) label = String(found.label);
    }
    return label;
  };

  if (cur) currentPeriodText.textContent = `Current: ${pretty(cur)}`;
  else if (arrival) currentPeriodText.textContent = `Next: ${pretty(arrival)} — Arrival Open`;
  else currentPeriodText.textContent = 'Current: —';
  renderChairReminder(opts);
}

function getLastScheduledPeriodLocal(){
  const configured = String(TEACHER_OPTS_CACHE?.last_period_local || '').trim();
  if (configured) return configured;
  const items = Array.isArray(TEACHER_OPTS_CACHE?.period_options)
    ? TEACHER_OPTS_CACHE.period_options
    : (Array.isArray(TEACHER_OPTS_CACHE?.periods) ? TEACHER_OPTS_CACHE.periods : []);
  if (!items.length) return '';
  const last = items[items.length - 1];
  if (last && typeof last === 'object') return String(last.value || '').trim();
  return String(last || '').trim();
}

function isLastScheduledPeriodLocal(periodLocal){
  const current = String(periodLocal || '').trim();
  const last = getLastScheduledPeriodLocal();
  return !!current && !!last && current === last;
}

function isChairReminderActive(opts = TEACHER_OPTS_CACHE){
  if (PAGE_MODE === 'after_school') return false;
  if (!opts || opts.chairs_reminder_enabled === false) return false;
  if (opts.chairs_reminder_active === true) return true;
  const cur = String(opts.current_period_local || CURRENT_PERIOD_LOCAL || '').trim();
  const last = String(opts.last_period_local || getLastScheduledPeriodLocal() || '').trim();
  return !!cur && !!last && cur === last;
}

function renderChairReminder(opts = TEACHER_OPTS_CACHE){
  if (!chairReminder) return;
  chairReminder.hidden = !isChairReminderActive(opts);
}

function syncPeriodOptionStates(opts){
  if (!periodInput) return;
  const items = Array.isArray(opts?.period_options) ? opts.period_options : [];
  const nextPeriods = items.map((item) => String(item?.value ?? item ?? '').trim()).filter(Boolean);
  const shownPeriods = Array.from(periodInput.options || []).map((opt) => String(opt.value || '')).filter(Boolean);
  const changed = nextPeriods.length !== shownPeriods.length
    || nextPeriods.some((p, i) => p !== shownPeriods[i]);
  if (changed && PAGE_MODE === 'class') {
    const current = String(periodInput.value || '').trim();
    const active = String(opts?.current_period_local || '').trim();
    const arrival = String(opts?.arrival_period_local || '').trim();
    const keep = nextPeriods.includes(current) ? current
      : nextPeriods.includes(active) ? active
      : nextPeriods.includes(arrival) ? arrival : '';
    fillSelect(periodInput, items, 'Select period…', keep);
    try { localStorage.setItem('teacher_att_period', keep); } catch {}
  }
  const byValue = new Map(items.map((item) => [String(item?.value ?? ''), item]));
  for (const opt of Array.from(periodInput.options || [])) {
    if (!opt.value) continue;
    const item = byValue.get(String(opt.value));
    if (!item) continue;
    const viewOnly = item.editable === false || (typeof item.editable !== 'boolean' && item.started === false);
    opt.disabled = item.disabled === true && !viewOnly;
    if (item.label != null) opt.textContent = String(item.label);
  }
  // A new schedule/day can also change the room roster while the tab stays open.
  if (PAGE_MODE === 'class' && roomInput) {
    const expected = attendanceRoomChoicesForPeriod(opts, periodInput.value).map(String);
    const shown = Array.from(roomInput.options || []).map((opt) => String(opt.value || '')).filter(Boolean);
    if (changed || expected.length !== shown.length || expected.some((r, i) => r !== shown[i])) {
      applyRoomDropdownFromOpts(opts, String(roomInput.value || '').trim());
    }
  }
  renderAttendanceReadOnlyState();
  renderResourceBookingNotice();
}

function startCurrentPeriodTicker(){
  if(CURRENT_PERIOD_TIMER) return;

  // Update periodically so it stays correct as periods change
  CURRENT_PERIOD_TIMER = setInterval(async () => {
    if(!IS_AUTHED) return;
    try{
      const selectedPeriod = normPeriod(periodInput?.value || '');
      const wasEditable = selectedPeriod ? isAttendancePeriodEditable(selectedPeriod) : false;
      const opts = await fetchTeacherOptions();
      TEACHER_OPTS_CACHE = opts;
      renderCurrentPeriod(opts);
      syncPeriodOptionStates(opts);
      const nowEditable = selectedPeriod ? isAttendancePeriodEditable(selectedPeriod) : false;
      if (PAGE_MODE === 'class' && selectedPeriod && wasEditable !== nowEditable
          && roomInput?.value?.trim() && periodInput?.value?.trim()) {
        await refreshOnce();
      }
    }catch(_){}

    // Keep after-school eligibility + button in sync as the schedule shifts
    try{ await refreshAfterSchoolEligibility(); }catch(_){}
  }, 60000);
}

async function bootDemoTeacherAttendance(){
  hide(loginCard);
  show(appShell);
  if (demoBanner) demoBanner.hidden = false;
  document.body.classList.add('demoMode');
  IS_AUTHED = true;
  PAGE_MODE = 'class';
  setStoredMode('class');
  setStatus(true, 'Demo');

  const fixture = await loadDemoFixture();
  const opts = await fetchTeacherOptions();
  TEACHER_OPTS_CACHE = opts;
  renderCurrentPeriod(opts);
  startCurrentPeriodTicker();

  const urlRoom = (qs().get('room') || '').trim();
  const urlPeriod = (qs().get('period') || '').trim();
  const preferredPeriod = urlPeriod || String(fixture.default_period || opts.current_period_local || opts.arrival_period_local || '').trim();
  const preferredRoom = urlRoom || String(fixture.default_room || '').trim();
  const periodItems = Array.isArray(opts.period_options) ? opts.period_options : (opts.periods || []);

  fillSelect(periodInput, periodItems, 'Select period…', preferredPeriod);
  applyRoomDropdownFromOpts(opts, preferredRoom);
  showOptionsSnapshot(opts, 'demo');
  await refreshAfterSchoolEligibility();
  applyModeUI();

  LAST_UI_PICK.room = roomInput.value.trim();
  LAST_UI_PICK.period = periodInput.value.trim();
  startAutoRefresh();

  if (roomInput.value.trim() && periodInput.value.trim()) await refreshOnce();
}

async function bootTeacherAttendance(){
  initThemeToggle();
  initViewToggle();
  initSecretMenu();
  // Behavior menu requires an authenticated admin session. Sync it only after
  // session/check or Google login succeeds.
  startOutElapsedTicker();
  // Secret console API is registered by initSecretMenu()

  // Restore mode preference (will only activate after-school if Worker says we're in that window)
  PAGE_MODE = getStoredMode();
  if (DEMO_MODE) PAGE_MODE = 'class';

  // Prefill from URL (?room=316&period=3) or localStorage
  const p = qs();
  const roomQ = (PAGE_MODE === 'after_school')
    ? (
        p.get('room') ||
        sessionStorage.getItem(AS_ROOM_KEY) ||
        localStorage.getItem(AS_ROOM_KEY) ||
        ''
      )
    : (
        p.get('room') ||
        sessionStorage.getItem('teacher_att_room') ||
        localStorage.getItem('teacher_att_room') ||
        ''
      );

  const perQ  = (PAGE_MODE === 'after_school')
    ? ''
    : (
        p.get('period') ||
        sessionStorage.getItem('teacher_att_period') ||
        localStorage.getItem('teacher_att_period') ||
        ''
      );
  roomInput.value = roomQ;
  periodInput.value = perQ;

  // Keep last non-empty room/period across browser reload (Cmd+R / Ctrl+R)
  window.addEventListener('beforeunload', () => {
    if (DEMO_MODE) return;
    try{
      const r = String(roomInput?.value || '').trim();
      const p = String(periodInput?.value || '').trim();
      if (PAGE_MODE === 'after_school') {
        if (r) sessionStorage.setItem(AS_ROOM_KEY, r);
      } else {
        if (r) sessionStorage.setItem('teacher_att_room', r);
        if (p) sessionStorage.setItem('teacher_att_period', p);
      }
    }catch{}
  });

  // Teachers always operate on END
  if (!DEMO_MODE) localStorage.removeItem('teacher_att_when');

  afterSchoolActivityInput?.addEventListener('change',(ev)=>{
    if(PAGE_MODE!=='after_school')return;const activity=selectedAfterSchoolActivity();try{localStorage.setItem(AS_ACTIVITY_KEY,String(afterSchoolActivityInput.value||''));}catch{}const preferred=activity?.home_room||'';applyAfterSchoolRoomDropdown(AFTER_SCHOOL_OPTS_CACHE,preferred);renderAfterSchoolExtraSearch();if(ev?.isTrusted)scheduleUserPickRefresh();
  });
  afterSchoolExtraSearch?.addEventListener('input',()=>{clearTimeout(AFTER_SCHOOL_EXTRA_TIMER);AFTER_SCHOOL_EXTRA_TIMER=setTimeout(runAfterSchoolExtraSearch,180);});
  afterSchoolExtraResults?.addEventListener('click',async(ev)=>{const btn=ev.target.closest('[data-activity-extra]');if(!btn)return;const activity=selectedAfterSchoolActivity();if(!activity)return;btn.disabled=true;const osis=String(btn.dataset.activityExtra||''),room=normRoom(roomInput?.value||'');try{const activityResult=await toggleAfterSchoolActivity({rosterId:activity.roster_id,osis,to:'in',room});if(room)await afterSchoolToggle({date:activityResult?.date||getNYDateISO_(),homeRoomLabel:room,osis,to:'in'});afterSchoolExtraSearch.value='';afterSchoolExtraResults.innerHTML='';await refreshOnce();}catch(e){setErr(e?.message||String(e));setStatus(false,'Error');}finally{btn.disabled=false;}});

  roomInput.addEventListener('change', (ev) => {
    const v = roomInput.value.trim();
    renderPhysicalRoomContext();
    renderResourceBookingNotice();
    try {
      if (!DEMO_MODE) {
        if (PAGE_MODE === 'after_school') localStorage.setItem(AS_ROOM_KEY, v);
        else localStorage.setItem('teacher_att_room', v);
      }
    } catch {}

    // Auto-refresh on real user pick only, and only if changed
    if (ev?.isTrusted && v !== LAST_UI_PICK.room) {
      LAST_UI_PICK.room = v;
      scheduleUserPickRefresh();
    }
  });

  periodInput.addEventListener('change', (ev) => {
    if (PAGE_MODE === 'after_school') return;
    const v = periodInput.value.trim();
    if (!DEMO_MODE) localStorage.setItem('teacher_att_period', v);

    // Period can change advisor-mode room list; update rooms first
    if (TEACHER_OPTS_CACHE) applyRoomDropdownFromOpts(TEACHER_OPTS_CACHE);
    renderAttendanceReadOnlyState();
    renderResourceBookingNotice();
    updateBulkUI();
    updateSubmitButtons();

    // Auto-refresh on real user pick only, and only if changed
    if (ev?.isTrusted && v !== LAST_UI_PICK.period) {
      LAST_UI_PICK.period = v;
      scheduleUserPickRefresh();
    }
  });

  afterSchoolBtn?.addEventListener('click', () => {
    if (!AFTER_SCHOOL_ELIGIBLE) return;
    const go = (PAGE_MODE === 'after_school') ? exitAfterSchoolMode : enterAfterSchoolMode;
    go().catch(err => {
      console.error(err);
      setErr(err?.message || String(err));
      setStatus(false, 'Error');
    });
  });

  refreshBtn.addEventListener('click', () => refreshOnce().catch(err => {
    console.error(err);
    setErr(err?.message || String(err));
    setStatus(false, 'Error');
  }));

  behaviorLogPositiveBtn?.addEventListener('click', () => {
    const filters = getBehaviorLogFilters_();
    setBehaviorLogFilters_({ ...filters, positive: !filters.positive });
  });

  behaviorLogNegativeBtn?.addEventListener('click', () => {
    const filters = getBehaviorLogFilters_();
    setBehaviorLogFilters_({ ...filters, negative: !filters.negative });
  });

  submitBtn?.addEventListener('click', () => submitChanges().catch(err => {
    console.error(err);
    setErr(err?.message || String(err));
    setStatus(false, 'Error');
  }));


  submitBtnBottom?.addEventListener('click', () => submitChanges().catch(err => {
    console.error(err);
    setErr(err?.message || String(err));
    setStatus(false, 'Error');
    updateSubmitButtons();
  }));

  bulkCodeSelect?.addEventListener('change', (ev) => {
    // Only on real user changes (avoid programmatic resets)
    if (ev && ev.isTrusted === false) return;
    stageBulkCodeToSelected();
  });

  selectAllCb?.addEventListener('change', () => {
    if (!isSelectedAttendancePeriodEditable()) {
      selectAllCb.checked = false;
      SELECTED_OSIS.clear();
      updateBulkUI();
      return;
    }
    const on = !!selectAllCb.checked;
    if (!on) {
      SELECTED_OSIS.clear();
      for (const osis of CURRENT_OSIS_LIST){
        const ui = ROW_UI.get(osis);
        if (ui?.cbEl) ui.cbEl.checked = false;
      }
    } else {
      SELECTED_OSIS = new Set(CURRENT_OSIS_LIST);
      for (const osis of CURRENT_OSIS_LIST){
        const ui = ROW_UI.get(osis);
        if (ui?.cbEl) ui.cbEl.checked = true;
      }
    }
    updateBulkUI();
    // persist selection for this view
    saveSelection(
      dateText.textContent || '',
      normRoom(roomInput.value),
      normPeriod(periodInput.value),
      SELECTED_OSIS
    );
  });

  if (DEMO_MODE) {
    await bootDemoTeacherAttendance();
    setInterval(tickRefreshLabel, 1000);
    return;
  }

  try{
    const r = await adminFetch('/admin/session/check', { method:'GET' });
    const data = await r.json().catch(()=>({}));
    if (data?.sid) setStoredAdminSessionSid(String(data.sid));
    if(!r.ok || !data.ok) throw new Error(data.error || `HTTP ${r.status}`);

    hide(loginCard);
    show(appShell);
    IS_AUTHED = true;
    setStatus(true, 'Live');
    void refreshBulkPhonePickupCapability_().catch(() => {});

    // Session is confirmed. Replace any stale no_session/expired fallback.
    if (isSecretEnabled()) {
      void ensureSecretMenuModel({ force: true }).catch(() => {});
    }

    // Populate dropdowns (PeriodLocal + Class Rooms)
    try{
      const opts = await fetchTeacherOptions();
      TEACHER_OPTS_CACHE = opts;

      // Always show current period in the header pill
      renderCurrentPeriod(opts);
      startCurrentPeriodTicker();

      const savedRoom =
        sessionStorage.getItem('teacher_att_room') ||
        localStorage.getItem('teacher_att_room') ||
        '';

      const savedPeriod =
        sessionStorage.getItem('teacher_att_period') ||
        localStorage.getItem('teacher_att_period') ||
        '';

      // Prefer URL params if present, otherwise prefer Worker current period, otherwise fall back
      const urlRoom   = (qs().get('room')   || '').trim();
      const urlPeriod = (qs().get('period') || '').trim();

      const preferredRoom   = urlRoom || savedRoom || '';
      const preferredPeriod =
        urlPeriod ||
        savedPeriod ||
        String(opts.current_period_local || '').trim() ||
        '';

      // Support period labels with time ranges if provided by Worker
      const periodItems = Array.isArray(opts.period_options) ? opts.period_options : (opts.periods || []);

      fillSelect(periodInput, periodItems, 'Select period…', preferredPeriod);
      applyRoomDropdownFromOpts(opts, preferredRoom);
      showOptionsSnapshot(opts, 'boot');

      LAST_UI_PICK.room = roomInput.value.trim();
      LAST_UI_PICK.period = periodInput.value.trim();

      // After-school eligibility (button only shows during the after-school window)
      await refreshAfterSchoolEligibility();

      // If the user last used after-school view and it's currently available, enter it now
      if (PAGE_MODE === 'after_school' && AFTER_SCHOOL_ELIGIBLE) {
        await enterAfterSchoolMode();
      } else {
        PAGE_MODE = 'class';
        applyModeUI();
      }
    }catch(e){
      console.warn('options load failed', e);
      showOptionsError(e, 'boot');
    }


    startAutoRefresh();

    if (!FIDELITY_TEACHER_PAGE_LOADED) {
      FIDELITY_TEACHER_PAGE_LOADED = true;
      emitTeacherFidelityEvent('teacher_page_loaded', {
        success: true,
        metadata: {
          authed: true
        }
      });
    }

    // Auto-refresh once if selections are already picked
    if (PAGE_MODE === 'after_school') {
      if (roomInput.value.trim()) await refreshOnce();
    } else {
      if(roomInput.value.trim() && periodInput.value.trim()) await refreshOnce();
    }
  }catch(e){
    clearStoredAdminSessionSid();
    // Need login
    hide(appShell);
    show(loginCard);

    try{
      if(!GOOGLE_CLIENT_ID){
        loginOut.textContent = 'Missing google-client-id meta.';
        return;
      }
      const gsi = await waitForGoogle();
      gsi.initialize({
        client_id: GOOGLE_CLIENT_ID,
        callback: onGoogleCredential,
        ux_mode: 'popup',
        use_fedcm_for_prompt: true
      });
      gsi.renderButton(document.getElementById('g_id_signin'), { theme:'outline', size:'large' });
      loginOut.textContent = '—';
    }catch(err){
      loginOut.textContent = `Google init failed: ${err?.message || err}`;
    }
  }

  setInterval(tickRefreshLabel, 1000);
}

if (document.readyState === 'loading') {
  window.addEventListener('DOMContentLoaded', () => bootTeacherAttendance().catch(console.error));
} else {
  bootTeacherAttendance().catch(console.error);
}

let LAST_UI_PICK = { room: '', period: '' };
let _pickRefreshT = null;

function scheduleUserPickRefresh(){
  if (_pickRefreshT) clearTimeout(_pickRefreshT);
  _pickRefreshT = setTimeout(() => {
    const room = normRoom(roomInput?.value);
    const period = normPeriod(periodInput?.value);
    const activityId=String(afterSchoolActivityInput?.value||'').trim();
    if (PAGE_MODE === 'after_school') { if (!room && !activityId) return; }
    else if (!room || !period) return;

    if (window.__refreshing) return;
    window.__refreshing = true;

    refreshOnce()
      .catch(err => {
        console.error(err);
        setErr(err?.message || String(err));
        setStatus(false, 'Error');
      })
      .finally(() => (window.__refreshing = false));
  }, 50);
}

let autoTimer = null;

function startAutoRefresh() {
  stopAutoRefresh();
  autoTimer = setInterval(() => {
    // Keep secret popup open until user acts/clicks away
    if (isSecretEnabled() && SECRET_MENU.open) {
      renderSecretMenu();
      return;
    }

    // don’t overlap requests
    if (window.__refreshing) return;
    window.__refreshing = true;
    refreshOnce()
      .catch(err => {
        console.error(err);
        setStatus(false, 'Auto-refresh error');
      })
      .finally(() => (window.__refreshing = false));
  }, 7000); // 7s is a good default
}

function stopAutoRefresh() {
  if (autoTimer) clearInterval(autoTimer);
  autoTimer = null;
}

async function onGoogleCredential(resp){
  try{
    loginOut.textContent = 'Signing in...';

    const r = await adminFetch('/admin/session/login_google', {
      method:'POST',
      headers:{ 'content-type':'application/x-www-form-urlencoded;charset=UTF-8' },
      body: new URLSearchParams({ id_token: resp.credential }).toString()
    });

    const data = await r.json().catch(()=>({}));

    // IMPORTANT: read from r (fetch response), not resp (google callback payload)
    const sidFromHeader = (r.headers.get("x-admin-session") || r.headers.get("X-Admin-Session") || "").trim();
    const sidFromBody = typeof data?.sid === "string" ? data.sid.trim() : "";

    if (sidFromBody) {
      setStoredAdminSessionSid(sidFromBody);
    } else if (sidFromHeader) {
      setStoredAdminSessionSid(sidFromHeader);
    }

    window.__TA_LAST_LOGIN_DIAG = {
      status: r.status,
      sidFromHeader: !!sidFromHeader,
      sidFromBody: !!sidFromBody,
      expose: r.headers.get("access-control-expose-headers") || ""
    };

    if(!r.ok || !data.ok) throw new Error(data.error || `HTTP ${r.status}`);

    hide(loginCard);
    show(appShell);
    setStatus(true, 'Live');
    IS_AUTHED = true;

    // New login is established. Force a fresh live behavior menu sync.
    if (isSecretEnabled()) {
      void ensureSecretMenuModel({ force: true }).catch(() => {});
    }

    // ✅ NOW populate period + room immediately (same logic as bootTeacherAttendance)
    try{
      // tiny yield helps some browsers commit Set-Cookie before the next fetch
      await new Promise(res => setTimeout(res, 0));

      // small retry (handles rare cookie race / transient fetch hiccup)
      let opts = null;
      for(let i=0;i<3;i++){
        try{
          opts = await fetchTeacherOptions();
          break;
        }catch(e){
          if(i===2) throw e;
          await new Promise(res => setTimeout(res, 200*(i+1)));
        }
      }

      TEACHER_OPTS_CACHE = opts;

      // Current period pill
      renderCurrentPeriod(opts);
      startCurrentPeriodTicker();

      const savedRoom =
        sessionStorage.getItem('teacher_att_room') ||
        localStorage.getItem('teacher_att_room') ||
        '';

      const savedPeriod =
        sessionStorage.getItem('teacher_att_period') ||
        localStorage.getItem('teacher_att_period') ||
        '';

      const q = new URLSearchParams(location.search);
      const urlRoom   = (q.get('room') || '').trim();
      const urlPeriod = (q.get('period') || '').trim();

      const preferredRoom = urlRoom || savedRoom || '';
      const preferredPeriod =
        urlPeriod ||
        savedPeriod ||
        String(opts.current_period_local || '').trim() ||
        '';

      const periodItems = Array.isArray(opts.period_options) ? opts.period_options : (opts.periods || []);

      fillSelect(periodInput, periodItems, 'Select period…', preferredPeriod);
      applyRoomDropdownFromOpts(opts, preferredRoom);
      showOptionsSnapshot(opts, 'post-login');

      LAST_UI_PICK.room = roomInput.value.trim();
      LAST_UI_PICK.period = periodInput.value.trim();

      // persist + trigger any dependent UI logic
      try{ periodInput.dispatchEvent(new Event('change')); }catch{}
      try{ roomInput.dispatchEvent(new Event('change')); }catch{}
    }catch(e){
      console.warn('options load failed', e);
      showOptionsError(e, 'post-login');
    }

    startAutoRefresh();

    if (!FIDELITY_TEACHER_PAGE_LOADED) {
      FIDELITY_TEACHER_PAGE_LOADED = true;
      emitTeacherFidelityEvent('teacher_page_loaded', {
        success: true,
        metadata: {
          authed: true,
          login_flow: 'google'
        }
      });
    }

    // Auto-refresh once if room+period are set
    if(roomInput.value.trim() && periodInput.value.trim()){
      await refreshOnce();
    }
  }catch(e){
    hide(appShell);
    show(loginCard);
    loginOut.textContent = `Login failed: ${e?.message || e}`;
  }
}

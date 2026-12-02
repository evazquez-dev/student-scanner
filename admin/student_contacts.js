/* admin/student_contacts.js */
function meta(name) {
  return document.querySelector(`meta[name="${name}"]`)?.content || '';
}

const API_BASE = (meta('api-base') || '').replace(/\/*$/, '') + '/';
const GOOGLE_CLIENT_ID = meta('google-client-id') || '';
const ADMIN_SESSION_KEY = 'ss_admin_session_sid_v1';
const ADMIN_SESSION_LEGACY_KEY = 'teacher_att_admin_session_v1';
const ADMIN_SESSION_HEADER = 'x-admin-session';
const PAGE_PARAMS = new URLSearchParams(window.location.search);
const PAGE_SOURCE = String(PAGE_PARAMS.get('source') || 'student_contacts').trim() || 'student_contacts';
const PAGE_PROXY_MODE = PAGE_PARAMS.get('proxy') === '1'; // EAGLENEST_FAMILY_COMMUNICATIONS_PROXY_V2
const PAGE_PREFILL_CATEGORY = String(PAGE_PARAMS.get('category') || '').trim();
const PAGE_PREFILL_CAMPAIGN_ID = String(PAGE_PARAMS.get('campaign_id') || '').trim(); // EAGLENEST_CAMPAIGN_LOG_PREFILL_V1
const PAGE_PREFILL_CAMPAIGN_STUDENT = String(PAGE_PARAMS.get('osis') || '').trim();
const PAGE_PREFILL_CONTACT_ASSOC_ID = String(PAGE_PARAMS.get('contact_assoc_id') || '').trim();
const PAGE_PREFILL_COMM_METHOD = String(PAGE_PARAMS.get('comm_method') || '').trim();
const PAGE_PREFILL_COMM_DIRECTION = String(PAGE_PARAMS.get('comm_direction') || '').trim();
const PAGE_PREFILL_COMM_AT = String(PAGE_PARAMS.get('comm_at') || '').trim();
const PAGE_PREFILL_COMM_OUTCOME = String(PAGE_PARAMS.get('comm_outcome') || '').trim();
const PAGE_PREFILL_COMM_NOTES = String(PAGE_PARAMS.get('comm_notes') || '').trim();
const DEFAULT_COMMUNICATION_CATEGORIES = ['Attendance','Behavior','Academic','Enrollment','Positive Contact','General','Other'];
let communicationCategories = DEFAULT_COMMUNICATION_CATEGORIES.slice();
let showDeletedCommunications = false; // COMMUNICATION_SOFT_DELETE_V1

function getStoredAdminSessionSid() {
  try {
    return String(
      sessionStorage.getItem(ADMIN_SESSION_KEY) ||
      localStorage.getItem(ADMIN_SESSION_KEY) ||
      sessionStorage.getItem(ADMIN_SESSION_LEGACY_KEY) ||
      localStorage.getItem(ADMIN_SESSION_LEGACY_KEY) ||
      ''
    ).trim();
  } catch {
    return '';
  }
}

function setStoredAdminSessionSid(sid) {
  const value = String(sid || '').trim();
  try {
    for (const key of [ADMIN_SESSION_KEY, ADMIN_SESSION_LEGACY_KEY]) {
      if (value) {
        sessionStorage.setItem(key, value);
        localStorage.setItem(key, value);
      } else {
        sessionStorage.removeItem(key);
        localStorage.removeItem(key);
      }
    }
  } catch {}
}

async function adminFetch(pathOrUrl, init = {}) {
  const url = pathOrUrl instanceof URL ? pathOrUrl : new URL(pathOrUrl, API_BASE);
  const headers = new Headers(init.headers || {});
  const sid = getStoredAdminSessionSid();
  if (sid && !headers.has(ADMIN_SESSION_HEADER)) headers.set(ADMIN_SESSION_HEADER, sid);

  const response = await fetch(url, {
    ...init,
    headers,
    credentials: 'include',
    cache: 'no-store'
  });

  const responseSid = String(response.headers.get('x-admin-session') || '').trim();
  if (responseSid) setStoredAdminSessionSid(responseSid);
  return response;
}

const $ = (id) => document.getElementById(id);
const loginCard = $('loginCard');
const loginOut = $('loginOut');
const app = $('app');
const studentSearch = $('studentSearch');
const searchMenu = $('searchMenu');
const searchStatus = $('searchStatus');
const studentHeader = $('studentHeader');
const studentName = $('studentName');
const studentMeta = $('studentMeta');
const contactCount = $('contactCount');
const contactsEl = $('contacts');
const emptyState = $('emptyState');
const syncStamp = $('syncStamp');
const communicationHistoryCard = $('communicationHistoryCard');
const communicationHistory = $('communicationHistory');

const editBackdrop = $('editBackdrop');
const editTitle = $('editTitle');
const editSubtitle = $('editSubtitle');
const editName = $('editName');
const editRelationship = $('editRelationship');
const editPhone = $('editPhone');
const editEmail = $('editEmail');
const editNote = $('editNote');
const publishSuggestion = $('publishSuggestion');
const editError = $('editError');
const saveEdit = $('saveEdit');
const resetEdits = $('resetEdits');

const commBackdrop = $('commBackdrop');
const commTitle = $('commTitle');
const commSubtitle = $('commSubtitle');
const commAt = $('commAt');
const commMethod = $('commMethod');
const commDirection = $('commDirection');
const commCategory = $('commCategory');
const commOutcome = $('commOutcome');
const commIncident = $('commIncident');
const commNotes = $('commNotes');
const commFollowUp = $('commFollowUp');
const followUpFields = $('followUpFields');
const commFollowUpAt = $('commFollowUpAt');
const commFollowUpOwner = $('commFollowUpOwner');
const commError = $('commError');
const saveComm = $('saveComm');


// EAGLENEST_VISITOR_APPOINTMENTS_V1
let visitorAppointments = [];
let appointmentTargetContact = null;
// EAGLENEST_CONFERENCE_ALTERNATE_MEETING_V1
let appointmentConferenceRows = [];

function appointmentConferenceStatusLabel_(value) {
  return ({
    no_outreach: 'No outreach', contacted: 'Contacted', family_reached: 'Family reached',
    booked: 'Already booked', completed: 'Completed', no_show: 'No show', needs_rescheduling: 'Needs rescheduling'
  })[String(value || '')] || String(value || '');
}

function selectedAppointmentConference_() {
  const id = String(document.getElementById('meetingConferenceEvent')?.value || '');
  return appointmentConferenceRows.find((row) => String(row?.event?.event_id || '') === id) || null;
}

function applyAppointmentConferenceSelection_() {
  const row = selectedAppointmentConference_();
  const hint = document.getElementById('meetingConferenceHint');
  if (!row) {
    if (hint) hint.textContent = 'Use this when the family needs an alternate date or time. The meeting stays a normal EagleNEST meeting but counts toward the selected conference event.';
    return;
  }
  const advisorEmail = String(row?.advisor?.advisor_email || '').trim();
  if (advisorEmail) document.getElementById('meetingHostEmail').value = advisorEmail;
  const purpose = document.getElementById('meetingPurpose');
  if (purpose && (!purpose.value.trim() || /^(family meeting|meeting)$/i.test(purpose.value.trim()))) {
    purpose.value = `Student & Family Conference — ${currentData?.student_name || currentStudent?.name || currentStudent?.osis || 'Student'}`;
  }
  if (hint) {
    const date = String(row?.event?.event_date || '').trim();
    hint.textContent = `Linked to ${row?.event?.title || 'Student & Family Conferences'}${date ? ` (${date})` : ''}. The alternate meeting may be scheduled outside the standard conference date/time.`;
  }
}

async function loadAppointmentConferenceOptions_() {
  const field = document.getElementById('meetingConferenceField');
  const select = document.getElementById('meetingConferenceEvent');
  if (!field || !select) return;
  field.hidden = true;
  appointmentConferenceRows = [];
  select.replaceChildren(new Option('Not related to a conference', ''));
  const osis = String(currentStudent?.osis || document.getElementById('meetingStudentNumber')?.value || '').trim();
  if (!osis) return;
  try {
    const r = await adminFetch(`/admin/conferences/student_context?student_number=${encodeURIComponent(osis)}`);
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j?.ok) return;
    appointmentConferenceRows = (Array.isArray(j.conferences) ? j.conferences : [])
      .filter((row) => row?.requirement?.configured === true && row?.can_log_book === true);
    for (const row of appointmentConferenceRows) {
      const eventId = String(row?.event?.event_id || '');
      if (!eventId) continue;
      const status = String(row?.status || '');
      const option = new Option(`${row?.event?.title || 'Conference'} — ${appointmentConferenceStatusLabel_(status)}`, eventId);
      option.disabled = status === 'booked' || status === 'completed';
      select.appendChild(option);
    }
    field.hidden = appointmentConferenceRows.length === 0;
  } catch {
    field.hidden = true;
  }
}

function splitVisitorName_(raw) {
  const value = String(raw || '').trim().replace(/\s+/g, ' ');
  if (!value) return { first: '', last: '' };
  if (value.includes(',')) {
    const [last, ...rest] = value.split(',');
    return { first: rest.join(' ').trim(), last: last.trim() };
  }
  const parts = value.split(' ');
  if (parts.length === 1) return { first: parts[0], last: '' };
  return { first: parts.slice(0, -1).join(' '), last: parts.at(-1) };
}

function googleCalendarUrl_(appointment) {
  const start = new Date(String(appointment?.start_iso || ''));
  const end = new Date(String(appointment?.end_iso || ''));
  if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime())) return '';
  const stamp = (d) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
  const visitor = [appointment?.visitor_first_name, appointment?.visitor_last_name].filter(Boolean).join(' ');
  const subject = String(appointment?.purpose || 'Meeting').trim() || 'Meeting';
  const context = String(appointment?.student_name || visitor).trim();
  const title = context && !subject.toLowerCase().includes(context.toLowerCase()) ? `${subject} — ${context}` : subject;
  const details = [
    visitor ? `Visitor: ${visitor}` : '',
    appointment?.relationship ? `Relationship: ${appointment.relationship}` : '',
    appointment?.student_name ? `Student: ${appointment.student_name}${appointment.student_number ? ` (${appointment.student_number})` : ''}` : '',
    appointment?.host_email ? `Host: ${appointment.host_email}` : '',
    appointment?.conference_event_title ? `Student & Family Conference: ${appointment.conference_event_title}` : '',
    'Scheduled through EagleNEST Visitor Appointments.'
  ].filter(Boolean).join('\n');
  const u = new URL('https://calendar.google.com/calendar/render');
  u.searchParams.set('action', 'TEMPLATE');
  u.searchParams.set('text', title);
  u.searchParams.set('dates', `${stamp(start)}/${stamp(end)}`);
  if (appointment?.location) u.searchParams.set('location', appointment.location);
  u.searchParams.set('details', details);
  u.searchParams.set('ctz', 'America/New_York');
  return u.toString();
}

function fmtAppointment_(appointment) {
  const d = new Date(String(appointment?.start_iso || ''));
  return Number.isFinite(d.getTime()) ? d.toLocaleString([], { weekday:'short', month:'short', day:'numeric', hour:'numeric', minute:'2-digit' }) : String(appointment?.start_iso || '');
}

function renderMyAppointments_() {
  const root = document.getElementById('myAppointments');
  if (!root) return;
  if (!visitorAppointments.length) {
    root.innerHTML = '<div class="muted small">No upcoming meetings scheduled or hosted by you.</div>';
    return;
  }
  root.innerHTML = visitorAppointments.map((a) => {
    const visitor = [a.visitor_first_name, a.visitor_last_name].filter(Boolean).join(' ');
    const active = a.status === 'scheduled' || a.status === 'arrived';
    const linked = Boolean(String(a.conference_event_id || '').trim());
    const conference = linked ? `<div class="muted small"><strong>Student &amp; Family Conference:</strong> ${esc(a.conference_event_title || 'Linked conference event')}</div>` : '';
    const conferenceActions = linked && active
      ? '<button class="btn secondary appointmentCompleteBtn" type="button">Complete</button><button class="btn secondary appointmentNoShowBtn" type="button">No show</button>'
      : '';
    return `<article class="appointmentItem" data-appointment-id="${esc(a.appointment_id)}">
      <div class="appointmentTop"><div><strong>${esc(visitor || 'Visitor')}</strong><div class="muted small">${esc(fmtAppointment_(a))}${a.location ? ` • ${esc(a.location)}` : ''}</div></div><span class="countPill">${esc(a.status || 'scheduled')}</span></div>
      <div class="small">${esc(a.purpose || 'Meeting')}${a.student_name ? ` • Student: ${esc(a.student_name)}` : ''}</div>
      ${conference}
      <div class="muted small">Host: ${esc(a.host_email || '—')}</div>
      <div class="appointmentActions"><button class="btn secondary appointmentCalendarBtn" type="button">📅 Add to my calendar</button>${conferenceActions}${active ? '<button class="btn secondary appointmentCancelBtn" type="button">Cancel appointment</button>' : ''}</div>
    </article>`;
  }).join('');
}

async function loadMyAppointments_() {
  const root = document.getElementById('myAppointments');
  if (root) root.innerHTML = '<div class="muted small">Loading upcoming meetings…</div>';
  try {
    const r = await adminFetch('/admin/visitor_appointments/mine');
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j?.ok) throw new Error(j?.error || `HTTP ${r.status}`);
    visitorAppointments = Array.isArray(j.rows) ? j.rows : [];
    renderMyAppointments_();
  } catch (e) {
    if (root) root.innerHTML = `<div class="errorText">Could not load appointments: ${esc(e?.message || e)}</div>`;
  }
}

function openAppointment_(contact = null) {
  appointmentTargetContact = contact;
  const name = splitVisitorName_(contact?.display?.name || contact?.source?.display_name || '');
  const next = new Date(Date.now() + 60 * 60 * 1000);
  next.setMinutes(Math.ceil(next.getMinutes() / 15) * 15, 0, 0);
  document.getElementById('meetingVisitorFirst').value = name.first;
  document.getElementById('meetingVisitorLast').value = name.last;
  document.getElementById('meetingRelationship').value = String(contact?.display?.relationship || '').replace(/^not set$/i, '');
  document.getElementById('meetingOrganization').value = '';
  document.getElementById('meetingPhone').value = contact?.display?.phone || '';
  document.getElementById('meetingEmail').value = contact?.display?.email || '';
  document.getElementById('meetingStudentName').value = currentData?.student_name || currentStudent?.name || '';
  document.getElementById('meetingStudentNumber').value = currentStudent?.osis || '';
  document.getElementById('meetingStart').value = localDateTimeValue(next);
  document.getElementById('meetingDuration').value = '30';
  document.getElementById('meetingHostEmail').value = access?.email || '';
  document.getElementById('meetingLocation').value = '';
  document.getElementById('meetingPurpose').value = currentStudent ? 'Family meeting' : 'Meeting';
  document.getElementById('meetingDeskNotes').value = '';
  const conferenceField = document.getElementById('meetingConferenceField');
  const conferenceSelect = document.getElementById('meetingConferenceEvent');
  if (conferenceField) conferenceField.hidden = true;
  if (conferenceSelect) conferenceSelect.replaceChildren(new Option('Not related to a conference', ''));
  appointmentConferenceRows = [];
  void loadAppointmentConferenceOptions_();
  document.getElementById('appointmentSubtitle').textContent = contact
    ? `${currentData?.student_name || currentStudent?.name || currentStudent?.osis || ''} • ${contact?.display?.name || 'Contact'}`
    : 'Use this for an outside guest or a visitor who is not in Student Contacts.';
  document.getElementById('appointmentError').hidden = true;
  document.getElementById('appointmentBackdrop').hidden = false;
  setTimeout(() => document.getElementById('meetingVisitorFirst').focus(), 0);
}

function closeAppointment_() {
  document.getElementById('appointmentBackdrop').hidden = true;
  appointmentTargetContact = null;
}

async function saveAppointment_() {
  const err = document.getElementById('appointmentError');
  const button = document.getElementById('saveAppointment');
  const startValue = document.getElementById('meetingStart').value;
  const startIso = localInputToIso(startValue);
  const startMs = Date.parse(startIso);
  const duration = Math.max(15, Number(document.getElementById('meetingDuration').value || 30));
  const first = document.getElementById('meetingVisitorFirst').value.trim();
  const last = document.getElementById('meetingVisitorLast').value.trim();
  const hostEmail = document.getElementById('meetingHostEmail').value.trim();
  if (!first || !last || !Number.isFinite(startMs) || !hostEmail) {
    err.textContent = 'Visitor first/last name, meeting time, and host email are required.';
    err.hidden = false;
    return;
  }
  button.disabled = true;
  err.hidden = true;
  const payload = {
    visitor_first_name: first,
    visitor_last_name: last,
    visitor_phone: document.getElementById('meetingPhone').value.trim(),
    visitor_email: document.getElementById('meetingEmail').value.trim(),
    relationship: document.getElementById('meetingRelationship').value.trim(),
    organization: document.getElementById('meetingOrganization').value.trim(),
    student_number: document.getElementById('meetingStudentNumber').value.trim(),
    student_name: document.getElementById('meetingStudentName').value.trim(),
    contact_assoc_id: appointmentTargetContact?.contact_assoc_id || '',
    contact_snapshot: appointmentTargetContact ? {
      contact_assoc_id: appointmentTargetContact?.contact_assoc_id || '',
      person_id: appointmentTargetContact?.person_id || appointmentTargetContact?.source?.person_id || '',
      display: appointmentTargetContact?.display || {},
      source: appointmentTargetContact?.source || {}
    } : { outside_guest: true },
    start_iso: startIso,
    end_iso: new Date(startMs + duration * 60000).toISOString(),
    host_email: hostEmail,
    host_name: '',
    location: document.getElementById('meetingLocation').value.trim(),
    purpose: document.getElementById('meetingPurpose').value.trim() || 'Meeting',
    desk_notes: document.getElementById('meetingDeskNotes').value.trim(),
    conference_event_id: document.getElementById('meetingConferenceEvent')?.value || '',
    source: 'student_contacts'
  };
  try {
    const r = await adminFetch('/admin/visitor_appointments/create', {
      method:'POST', headers:{'content-type':'application/json'}, body:JSON.stringify({ appointment: payload })
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j?.ok) throw new Error(j?.error || `HTTP ${r.status}`);
    closeAppointment_();
    await loadMyAppointments_();
    searchStatus.textContent = `Meeting scheduled for ${fmtAppointment_(j.appointment)}${j.appointment?.conference_event_title ? ` and linked to ${j.appointment.conference_event_title}` : ''}. Use “Add to my calendar” below if you want it on Google Calendar.`;
  } catch (e) {
    err.textContent = `Could not schedule meeting: ${e?.message || e}`;
    err.hidden = false;
  } finally {
    button.disabled = false;
  }
}

async function cancelAppointment_(appointment) {
  if (!appointment?.appointment_id || !confirm(`Cancel the appointment with ${appointment.visitor_first_name} ${appointment.visitor_last_name}?`)) return;
  const r = await adminFetch('/admin/visitor_appointments/cancel', {
    method:'POST', headers:{'content-type':'application/json'}, body:JSON.stringify({ appointment_id: appointment.appointment_id })
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j?.ok) throw new Error(j?.error || `HTTP ${r.status}`);
  await loadMyAppointments_();
}

async function updateAppointmentOutcome_(appointment, status) {
  if (!appointment?.appointment_id) return;
  const label = status === 'completed' ? 'mark this conference meeting complete' : 'mark this conference meeting as a no show';
  if (!confirm(`${label}?`)) return;
  const r = await adminFetch('/admin/visitor_appointments/status', {
    method:'POST', headers:{'content-type':'application/json'}, body:JSON.stringify({ appointment_id: appointment.appointment_id, status })
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j?.ok) throw new Error(j?.error || `HTTP ${r.status}`);
  await loadMyAppointments_();
  searchStatus.textContent = status === 'completed' ? 'Conference meeting marked complete.' : 'Conference meeting marked no show.';
}


let access = null;
let currentStudent = null;
let currentData = null;
let currentCommunications = [];
let editing = null;
let communicatingWith = null;
// D1_COMMUNICATION_SUBMISSION_V1
let communicationSubmissionId = '';
let debounceTimer = null;

function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
}

function formatSync(iso) {
  if (!iso) return 'PowerSchool sync: —';
  const d = new Date(iso);
  return Number.isFinite(d.getTime())
    ? `PowerSchool sync: ${d.toLocaleString()}`
    : `PowerSchool sync: ${iso}`;
}

function formatDateTime(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isFinite(d.getTime()) ? d.toLocaleString() : String(iso);
}

function localDateTimeValue(date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function localInputToIso(value) {
  const d = new Date(value);
  return Number.isFinite(d.getTime()) ? d.toISOString() : '';
}

// D1_COMMUNICATION_SUBMISSION_V1
function makeClientSubmissionId(prefix = 'communication') {
  try {
    if (globalThis.crypto?.randomUUID) return `${prefix}:${crypto.randomUUID()}`;
  } catch {}
  return `${prefix}:${Date.now().toString(36)}:${Math.random().toString(36).slice(2, 12)}`;
}

async function waitForGoogle(timeoutMs = 8000) {
  const start = Date.now();
  while (!window.google?.accounts?.id) {
    if (Date.now() - start > timeoutMs) throw new Error('Google sign-in failed to load');
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  return google.accounts.id;
}

async function getAccess() {
  const r = await adminFetch('/admin/access');
  if (!r.ok) return null;
  const j = await r.json().catch(() => null);
  return j?.ok ? j : null;
}

async function doLogin(idToken) {
  const r = await adminFetch('/admin/session/login_google', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded;charset=UTF-8' },
    body: new URLSearchParams({ id_token: idToken }).toString()
  });
  const j = await r.json().catch(() => null);
  if (j?.sid) setStoredAdminSessionSid(j.sid);
  if (!r.ok || !j?.ok) throw new Error(j?.error || `HTTP ${r.status}`);
}

function showSearchMenu(items) {
  searchMenu.innerHTML = '';
  if (!items?.length) {
    searchMenu.style.display = 'none';
    return;
  }
  for (const item of items) {
    const button = document.createElement('button');
    button.type = 'button';
    button.innerHTML = `<strong>${esc(item.name || '—')}</strong> <span class="muted">(${esc(item.osis)})</span>${item.email ? `<div class="small muted">${esc(item.email)}</div>` : ''}`;
    button.addEventListener('click', () => selectStudent(item));
    searchMenu.appendChild(button);
  }
  searchMenu.style.display = 'block';
}

async function searchStudents(query) {
  const q = String(query || '').trim();
  if (q.length < 2) {
    showSearchMenu([]);
    searchStatus.textContent = 'Type at least 2 characters.';
    return;
  }
  searchStatus.textContent = 'Searching…';
  const r = await adminFetch(`/admin/roster/search?q=${encodeURIComponent(q)}`);
  const j = await r.json().catch(() => null);
  if (!r.ok || !j?.ok) {
    searchStatus.textContent = `Search error: ${j?.error || r.status}`;
    showSearchMenu([]);
    return;
  }
  searchStatus.textContent = `${j.results?.length || 0} match(es)`;
  showSearchMenu(j.results || []);
}

function parseArray(raw) {
  try {
    const value = JSON.parse(raw || '[]');
    return Array.isArray(value) ? value : [];
  } catch {
    return [];
  }
}

function consensusBadges(contact) {
  const badges = [];
  for (const [field, value] of Object.entries(contact.consensus || {})) {
    if (Number(value.match_count || 0) >= 2) {
      badges.push(`<span class="badge consensus">${Number(value.match_count)} staff agree on ${esc(field)}</span>`);
    }
  }
  return badges.join('');
}

function mineBadges(contact) {
  return Object.keys(contact.my_overrides || {})
    .map((field) => `<span class="badge mine">My ${esc(field)} edit</span>`)
    .join('');
}

function qualityBadges(contact) {
  const badges = [];
  if (!contact.source?.name) badges.push('<span class="badge quality">PowerSchool name missing</span>');
  const rel = String(contact.source?.relationship || '').trim().toLowerCase();
  if (!rel || rel === 'not set') badges.push('<span class="badge quality">Relationship not set</span>');
  if (!contact.source?.phone && !contact.source?.email) badges.push('<span class="badge quality">No primary phone/email</span>');
  return badges.join('');
}

function phoneMarkup(contact) {
  const shown = String(contact.display?.phone || '').trim();
  const all = parseArray(contact.source?.phones_json);
  let html = shown ? `<a href="tel:${esc(shown.replace(/[^+\d]/g, ''))}">${esc(shown)}</a>` : '—';
  if (all.length > 1) {
    html += `<div class="sourceHint">${all.map((p) => esc(`${p.number || ''}${p.type ? ` (${p.type})` : ''}${p.preferred ? ' • preferred' : ''}`)).join('<br>')}</div>`;
  }
  if (contact.my_overrides?.phone && contact.source?.phone !== shown) {
    html += `<div class="sourceHint">PowerSchool: ${esc(contact.source?.phone || '—')}</div>`;
  }
  return html;
}

function emailMarkup(contact) {
  const shown = String(contact.display?.email || '').trim();
  const all = parseArray(contact.source?.emails_json);
  let html = shown ? `<a href="mailto:${esc(shown)}">${esc(shown)}</a>` : '—';
  if (all.length > 1) {
    html += `<div class="sourceHint">${all.map((e) => esc(`${e.email || ''}${e.type ? ` (${e.type})` : ''}${e.primary ? ' • primary' : ''}`)).join('<br>')}</div>`;
  }
  if (contact.my_overrides?.email && contact.source?.email !== shown) {
    html += `<div class="sourceHint">PowerSchool: ${esc(contact.source?.email || '—')}</div>`;
  }
  return html;
}

function directStudentCommunicationTarget() {
  const name = String(
    currentData?.student_name
    || currentStudent?.name
    || currentStudent?.osis
    || 'Student'
  ).trim() || 'Student';
  return {
    direct_student: true,
    contact_assoc_id: '',
    display: {
      name: `Student — ${name}`,
      relationship: 'Student'
    }
  };
}

function renderDirectStudentCommunicationCard() {
  if (!currentStudent) return;
  const name = String(currentData?.student_name || currentStudent.name || currentStudent.osis || 'Student').trim() || 'Student';
  const card = document.createElement('article');
  card.className = 'card contactCard directStudentContactCard';
  card.dataset.communicationTarget = 'student';
  card.innerHTML = `
    <div class="contactTop">
      <div>
        <div class="contactName">${esc(name)}</div>
        <div class="relationship">Student</div>
      </div>
      <div class="priority">Direct</div>
    </div>
    <div class="detailList">
      <div class="detail">
        <div class="detailLabel">Use for</div>
        <div class="detailValue">A conversation or message directly with the student, not a parent, guardian, or other contact.</div>
      </div>
    </div>
    <div class="badges"><span class="badge mine">Student direct</span></div>
    <div class="cardActions">
      <button class="btn primary commBtn" type="button">Log student communication</button>
    </div>`;
  card.querySelector('.commBtn').addEventListener('click', () => openCommunication(directStudentCommunicationTarget()));
  contactsEl.appendChild(card);
}

function renderContacts() {
  const rows = currentData?.contacts || [];
  contactsEl.innerHTML = '';
  emptyState.hidden = !!currentStudent;
  studentHeader.hidden = !currentStudent;
  communicationHistoryCard.hidden = !currentStudent;
  if (!currentStudent) return;

  studentName.textContent = currentData?.student_name || currentStudent.name || '—';
  studentMeta.textContent = `OSIS ${currentStudent.osis}${rows[0]?.grade_level ? ` • Grade ${rows[0].grade_level}` : ''}`;
  contactCount.textContent = `${rows.length} contact${rows.length === 1 ? '' : 's'}`;
  syncStamp.textContent = formatSync(currentData?.synced_at_iso);

  renderDirectStudentCommunicationCard();

  if (!rows.length) {
    emptyState.hidden = false;
    emptyState.textContent = 'No PowerSchool family contacts found for this student. You can still log a direct student communication above.';
    return;
  }

  for (const [index, contact] of rows.entries()) {
    const card = document.createElement('article');
    card.className = 'card contactCard';
    const displayName = contact.display?.name || contact.source?.display_name || 'Unnamed Contact';
    const displayRel = String(contact.display?.relationship || '').trim();
    const relShown = (!displayRel || displayRel.toLowerCase() === 'not set') ? 'Relationship not set' : displayRel;
    const nameSourceHint = contact.my_overrides?.name && contact.source?.name !== displayName
      ? `<div class="sourceHint">PowerSchool: ${esc(contact.source?.name || 'No name')}</div>` : '';
    const relSourceHint = contact.my_overrides?.relationship && contact.source?.relationship !== displayRel
      ? `<div class="sourceHint">PowerSchool: ${esc(contact.source?.relationship || 'Not set')}</div>` : '';
    const recommendedRank = Number(contact.eaglenest_rank || (index + 1));
    const tierLabel = String(contact.eaglenest_tier_label || relShown || 'Contact');
    const psPriority = String(contact.contact_priority || '').trim();
    const recommendationMeta = [tierLabel, psPriority ? `PS priority ${psPriority}` : ''].filter(Boolean).join(' • ');

    card.innerHTML = `
      <div class="contactTop">
        <div>
          <div class="contactName">${esc(displayName)}</div>${nameSourceHint}
          <div class="relationship">${esc(relShown)}</div>${relSourceHint}
        </div>
        <div class="priority">Recommended #${esc(recommendedRank)}<div class="sourceHint">${esc(recommendationMeta)}</div></div>
      </div>
      <div class="detailList">
        <div class="detail"><div class="detailLabel">Phone</div><div class="detailValue">${phoneMarkup(contact)}</div></div>
        <div class="detail"><div class="detailLabel">Email</div><div class="detailValue">${emailMarkup(contact)}</div></div>
      </div>
      <div class="badges">${mineBadges(contact)}${consensusBadges(contact)}${qualityBadges(contact)}</div>
      <div class="cardActions">
        <button class="btn secondary editBtn" type="button">Edit / Suggest correction</button>
        <button class="btn secondary scheduleBtn" type="button">Schedule meeting</button>
        <button class="btn secondary conferenceBtn" type="button">Book conference</button>
        <button class="btn primary commBtn" type="button">Log communication</button>
      </div>`;

    card.querySelector('.editBtn').addEventListener('click', () => openEditor(contact));
    card.querySelector('.scheduleBtn').addEventListener('click', () => openAppointment_(contact));
    card.querySelector('.conferenceBtn').addEventListener('click', () => { // EAGLENEST_FAMILY_CONFERENCES_V1
      const u = new URL('./conferences.html', location.href);
      u.searchParams.set('osis', currentStudent?.osis || '');
      u.searchParams.set('name', currentData?.student_name || currentStudent?.name || '');
      if (contact?.contact_assoc_id) u.searchParams.set('contact_assoc_id', contact.contact_assoc_id);
      location.href = u.toString();
    });
    card.querySelector('.commBtn').addEventListener('click', () => openCommunication(contact));
    contactsEl.appendChild(card);
  }
}

let contactLoadSequence = 0;
const CONTACT_LOADING_DELAY_MS = 220;

async function loadContacts() {
  if (!currentStudent) return;

  const requestSequence = ++contactLoadSequence;
  const studentNumber = String(currentStudent.osis || '');
  let loadingShown = false;
  const loadingTimer = setTimeout(() => {
    if (requestSequence !== contactLoadSequence) return;
    loadingShown = true;
    contactsEl.classList.add('loading');
    searchStatus.textContent = 'Loading contacts…';
  }, CONTACT_LOADING_DELAY_MS);

  try {
    const r = await adminFetch(`/admin/contacts/student?student_number=${encodeURIComponent(studentNumber)}`);
    const j = await r.json().catch(() => null);
    if (requestSequence !== contactLoadSequence) return;
    if (!r.ok || !j?.ok) throw new Error(j?.error || `HTTP ${r.status}`);
    currentData = j;
    searchStatus.textContent = '';
    renderContacts();
  } catch (e) {
    if (requestSequence !== contactLoadSequence) return;
    searchStatus.textContent = `Contact load failed: ${e.message || e}`;
    contactsEl.innerHTML = '';
    emptyState.hidden = false;
    emptyState.textContent = `Could not load contacts: ${e.message || e}`;
  } finally {
    clearTimeout(loadingTimer);
    if (requestSequence === contactLoadSequence && loadingShown) {
      contactsEl.classList.remove('loading');
    }
  }
}

async function loadCommunicationHistory() {
  if (!currentStudent) return;
  communicationHistory.innerHTML = '<div class="muted small">Loading communications…</div>';
  try {
    const url = new URL('/admin/communications/student', API_BASE);
    url.searchParams.set('student_number', currentStudent.osis);
    url.searchParams.set('limit', '50');
    if (isCommunicationAdmin() && showDeletedCommunications) url.searchParams.set('include_deleted', '1');
    const r = await adminFetch(url);
    const j = await r.json().catch(() => null);
    if (!r.ok || !j?.ok) throw new Error(j?.error || `HTTP ${r.status}`);
    currentCommunications = j.rows || [];
    renderCommunicationHistory();
  } catch (e) {
    communicationHistory.innerHTML = `<div class="errorText">Could not load communication history: ${esc(e.message || e)}</div>`;
  }
}

function isCommunicationAdmin() {
  const role = String(access?.role || '').trim().toLowerCase();
  return role === 'super_admin' || role === 'admin';
}

function canDeleteCommunication(row) {
  if (access?.view_as?.active || row?.is_deleted) return false;
  if (isCommunicationAdmin()) return true;
  return String(row?.actor_email || '').trim().toLowerCase() === String(access?.email || '').trim().toLowerCase();
}

function canRestoreCommunication(row) {
  return !access?.view_as?.active && isCommunicationAdmin() && row?.is_deleted === true;
}

async function setCommunicationDeleted(row, deleted, button) {
  if (!row?.communication_id) return;
  let reason = '';
  if (deleted) {
    const entered = prompt('Mark this communication deleted? It will disappear from normal staff views. Optional reason:', '');
    if (entered === null) return;
    reason = entered.trim();
  } else if (!confirm('Restore this deleted communication to normal staff views?')) {
    return;
  }

  if (button) button.disabled = true;
  try {
    const endpoint = deleted ? '/admin/communications/delete' : '/admin/communications/restore';
    const r = await adminFetch(endpoint, {
      method:'POST',
      headers:{'content-type':'application/json'},
      body:JSON.stringify({
        communication_id:row.communication_id,
        student_number:row.student_number || currentStudent?.osis || '',
        reason
      })
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j?.ok) throw new Error(j?.error || `HTTP ${r.status}`);
    await loadCommunicationHistory();
  } catch (e) {
    alert(`Could not ${deleted ? 'delete' : 'restore'} communication: ${e?.message || e}`);
    if (button) button.disabled = false;
  }
}

function ensureDeletedCommunicationToggle() {
  if (!isCommunicationAdmin() || document.getElementById('showDeletedCommunications')) return;
  const head = communicationHistoryCard?.querySelector('.historyHead');
  const refresh = document.getElementById('refreshHistory');
  if (!head || !refresh) return;
  const toggle = document.createElement('button');
  toggle.id = 'showDeletedCommunications';
  toggle.type = 'button';
  toggle.className = 'btn secondary';
  toggle.textContent = 'Show deleted';
  toggle.addEventListener('click', async () => {
    showDeletedCommunications = !showDeletedCommunications;
    toggle.textContent = showDeletedCommunications ? 'Hide deleted' : 'Show deleted';
    await loadCommunicationHistory();
  });
  refresh.insertAdjacentElement('beforebegin', toggle);
}

function canEditCommunicationCategory(row) {
  if (access?.view_as?.active || row?.is_deleted) return false;
  const role = String(access?.role || '').trim();
  if (role === 'super_admin' || role === 'admin') return true;
  return String(row?.actor_email || '').trim().toLowerCase() === String(access?.email || '').trim().toLowerCase();
}

function openCommunicationCategoryEditor(item, row) {
  item.querySelector('.historyCategoryEditor')?.remove();
  const editor = document.createElement('div');
  editor.className = 'historyCategoryEditor';
  const select = document.createElement('select');
  const current = String(row?.category || '').trim();
  const seen = new Set();
  for (const category of communicationCategories) {
    const value = String(category || '').trim();
    if (!value || seen.has(value.toLowerCase())) continue;
    seen.add(value.toLowerCase());
    select.appendChild(new Option(value, value));
  }
  if (current && !seen.has(current.toLowerCase())) select.appendChild(new Option(`${current} (current)`, current));
  select.value = current;

  const save = document.createElement('button');
  save.type = 'button';
  save.className = 'btn primary';
  save.textContent = 'Save category';
  const cancel = document.createElement('button');
  cancel.type = 'button';
  cancel.className = 'btn secondary';
  cancel.textContent = 'Cancel';
  const status = document.createElement('span');
  status.className = 'historyCategoryStatus';

  cancel.addEventListener('click', () => editor.remove());
  save.addEventListener('click', async () => {
    const category = String(select.value || '').trim();
    if (!category) return;
    save.disabled = true;
    select.disabled = true;
    status.textContent = 'Saving…';
    try {
      const r = await adminFetch('/admin/communications/category', {
        method:'POST',
        headers:{'content-type':'application/json'},
        body:JSON.stringify({
          communication_id: row.communication_id,
          student_number: row.student_number || currentStudent?.osis || '',
          category
        })
      });
      const j = await r.json().catch(()=>({}));
      if (!r.ok || !j?.ok) throw new Error(j?.error || `HTTP ${r.status}`);
      await loadCommunicationHistory();
    } catch (e) {
      status.textContent = `Could not change category: ${e?.message || e}`;
      save.disabled = false;
      select.disabled = false;
    }
  });

  editor.append(select, save, cancel, status);
  item.appendChild(editor);
}

function renderCommunicationHistory() {
  communicationHistory.innerHTML = '';
  if (!currentCommunications.length) {
    communicationHistory.innerHTML = '<div class="muted small">No communications have been logged for this student yet.</div>';
    return;
  }
  for (const row of currentCommunications) {
    const item = document.createElement('article');
    item.className = 'historyItem';
    const follow = row.follow_up_needed
      ? `<div class="historyFollow">Follow-up: ${row.follow_up_resolved_at_iso ? `resolved ${esc(formatDateTime(row.follow_up_resolved_at_iso))}${row.follow_up_resolved_by_email ? ` by ${esc(row.follow_up_resolved_by_email)}` : ''}` : `${esc(row.follow_up_at_iso ? formatDateTime(row.follow_up_at_iso) : 'needed')}${row.follow_up_owner_email ? ` • ${esc(row.follow_up_owner_email)}` : ''}`}</div>`
      : '';
    const categoryAudit = row.category_updated_at_iso
      ? `<div class="historyCategoryAudit">Category last changed${row.previous_category ? ` from ${esc(row.previous_category)}` : ''} → ${esc(row.category || '')} by ${esc(row.category_updated_by_email || '—')} on ${esc(formatDateTime(row.category_updated_at_iso))}.</div>`
      : '';
    const deletedAudit = row.is_deleted
      ? `<div class="historyCategoryAudit"><strong>Deleted</strong>${row.deleted_by_email ? ` by ${esc(row.deleted_by_email)}` : ''}${row.deleted_at_iso ? ` on ${esc(formatDateTime(row.deleted_at_iso))}` : ''}${row.delete_reason ? ` • ${esc(row.delete_reason)}` : ''}</div>`
      : '';
    item.innerHTML = `
      <div class="historyTop">
        <div>
          <div class="historyWho">${esc(row.contact_display_name || 'General / No specific contact')}</div>
          <div class="historyMeta">${esc(row.method)} • ${esc(row.direction)} • ${esc(row.category)} • ${esc(row.outcome)}</div>
        </div>
        <div class="historyMeta">${esc(formatDateTime(row.contact_at_iso || row.created_at_iso))}</div>
      </div>
      <div class="historyNotes">${esc(row.notes)}</div>
      ${follow}
      ${Array.isArray(row.fulfilled_campaign_ids) && row.fulfilled_campaign_ids.length ? `<div class="historyMeta">Requirements fulfilled: ${row.fulfilled_campaign_ids.map(esc).join(', ')}</div>` : ''}
      ${categoryAudit}
      ${deletedAudit}
      <div class="historyMeta">Logged by ${esc(row.actor_email || '—')}${row.related_incident_id ? ` • Incident ${esc(row.related_incident_id)}` : ''} • ${esc(row.communication_id || '')}</div>`;
    if (row.is_deleted) item.style.opacity = '0.72';
    const canChange = canEditCommunicationCategory(row);
    const canDelete = canDeleteCommunication(row);
    const canRestore = canRestoreCommunication(row);
    if (canChange || canDelete || canRestore) {
      const actions = document.createElement('div');
      actions.className = 'historyActions';
      if (canChange) {
        const change = document.createElement('button');
        change.type = 'button';
        change.className = 'btn secondary';
        change.textContent = 'Change category';
        change.addEventListener('click', () => openCommunicationCategoryEditor(item, row));
        actions.appendChild(change);
      }
      if (canDelete) {
        const remove = document.createElement('button');
        remove.type = 'button';
        remove.className = 'btn secondary';
        remove.textContent = 'Mark deleted';
        remove.addEventListener('click', () => setCommunicationDeleted(row, true, remove));
        actions.appendChild(remove);
      }
      if (canRestore) {
        const restore = document.createElement('button');
        restore.type = 'button';
        restore.className = 'btn secondary';
        restore.textContent = 'Restore';
        restore.addEventListener('click', () => setCommunicationDeleted(row, false, restore));
        actions.appendChild(restore);
      }
      item.appendChild(actions);
    }
    communicationHistory.appendChild(item);
  }
}

// EAGLENEST_FASC_RESCHEDULE_V1 — independent of the communication save flow.
async function refreshFaSCReschedule_(osis){
  const host=document.getElementById('fascRescheduleHost');if(!host)return;host.replaceChildren();
  try{
    const response=await adminFetch(`/admin/conferences/student_context?student_number=${encodeURIComponent(osis)}`);
    const data=await response.json();if(!response.ok||!data.ok||String(currentStudent?.osis)!==osis)return;
    const call=async(path,init)=>{const r=await adminFetch(path,init);const j=await r.json().catch(()=>({}));if(!r.ok||!j.ok)throw new Error(j.error||`HTTP ${r.status}`);return j;};
    for(const row of data.conferences||[]){
      if(row.booking?.status!=='scheduled'||row.event?.status!=='active')continue;
      // Ask the server to verify permission, including co-advisors and scoped GTLs.
      try{await call('/admin/conferences/booking/reschedule',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({mode:'options',booking_id:row.booking.booking_id})});}catch{continue;}
      if(String(currentStudent?.osis)!==osis)return;
      const btn=document.createElement('button');btn.type='button';btn.textContent=`Reschedule FaSC — ${row.event.title||'Conference'} (${window.EagleNESTFaSCReschedule.fmt(row.booking.start_iso)})`;
      btn.addEventListener('click',async()=>{try{await window.EagleNESTFaSCReschedule.open({bookingId:row.booking.booking_id,api:call,onSaved:async()=>{await refreshFaSCReschedule_(osis);await loadCommunicationHistory();await loadMyAppointments_();}});}catch(e){alert(`Could not open rescheduling: ${e.message}`);}});host.append(btn);
    }
  }catch(e){console.warn('FaSC reschedule availability',e);}
}

async function selectStudent(item) {
  currentStudent = { osis: String(item.osis || ''), name: item.name || '', email: item.email || '' };
  currentData = null;
  studentSearch.value = currentStudent.name || currentStudent.osis;
  showSearchMenu([]);

  // Update the student context immediately, but avoid flashing a loading state
  // for normal Worker/KV lookups that complete in a fraction of a second.
  studentHeader.hidden = false;
  communicationHistoryCard.hidden = false;
  studentName.textContent = currentStudent.name || '—';
  studentMeta.textContent = `OSIS ${currentStudent.osis}`;
  refreshFaSCReschedule_(currentStudent.osis);
  contactCount.textContent = '';
  syncStamp.textContent = '';
  contactsEl.innerHTML = '';
  contactsEl.classList.remove('loading');
  emptyState.hidden = true;
  searchStatus.textContent = '';

  const u = new URL(location.href);
  u.searchParams.set('osis', currentStudent.osis);
  history.replaceState(null, '', u);

  // Contact cards take the fast Worker/KV path. Communication history remains
  // independent so it cannot block the contact list from rendering.
  const contactsPromise = loadContacts();
  loadCommunicationHistory().catch(() => {});
  await contactsPromise;
}

function openEditor(contact) {
  editing = contact;
  editTitle.textContent = 'Edit contact for me';
  editSubtitle.textContent = `${contact.student_name || currentData?.student_name || ''} • Contact priority ${contact.contact_priority || '—'}`;
  editName.value = contact.display?.name || '';
  if (!contact.source?.name && /^Unnamed(?:\s+.*)?$/i.test(editName.value)) editName.value = '';
  editRelationship.value = (String(contact.display?.relationship || '').toLowerCase() === 'not set') ? '' : (contact.display?.relationship || '');
  editPhone.value = contact.display?.phone || '';
  editEmail.value = contact.display?.email || '';
  editNote.value = '';
  publishSuggestion.checked = true;
  editError.hidden = true;
  editBackdrop.hidden = false;
  setTimeout(() => editName.focus(), 0);
}

function closeEditor() {
  editBackdrop.hidden = true;
  editing = null;
}

function changedFields() {
  if (!editing) return [];
  const values = {
    name: editName.value.trim(),
    relationship: editRelationship.value.trim(),
    phone: editPhone.value.trim(),
    email: editEmail.value.trim()
  };
  const current = {
    name: String(editing.display?.name || '').trim(),
    relationship: String(editing.display?.relationship || '').trim(),
    phone: String(editing.display?.phone || '').trim(),
    email: String(editing.display?.email || '').trim()
  };
  if (!editing.source?.name && /^Unnamed(?:\s+.*)?$/i.test(current.name)) current.name = '';
  if (current.relationship.toLowerCase() === 'not set') current.relationship = '';
  return Object.keys(values)
    .filter((field) => values[field] !== current[field] && values[field])
    .map((field) => ({ field, value: values[field] }));
}

async function saveChanges() {
  const changes = changedFields();
  if (!changes.length) {
    editError.textContent = 'No changes to save.';
    editError.hidden = false;
    return;
  }
  saveEdit.disabled = true;
  resetEdits.disabled = true;
  editError.hidden = true;
  try {
    for (const change of changes) {
      const r = await adminFetch('/admin/contacts/suggest', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          student_number: editing.student_number,
          contact_assoc_id: editing.contact_assoc_id,
          field: change.field,
          value: change.value,
          note: editNote.value.trim(),
          publish_suggestion: publishSuggestion.checked
        })
      });
      const j = await r.json().catch(() => null);
      if (!r.ok || !j?.ok) throw new Error(j?.error || `HTTP ${r.status}`);
    }
    closeEditor();
    await loadContacts();
  } catch (e) {
    editError.textContent = `Could not save: ${e.message || e}`;
    editError.hidden = false;
  } finally {
    saveEdit.disabled = false;
    resetEdits.disabled = false;
  }
}

async function resetMyEdits() {
  if (!editing) return;
  if (!confirm('Reset all of your personal edits for this contact? Shared correction suggestions already submitted will remain in the review history.')) return;
  resetEdits.disabled = true;
  editError.hidden = true;
  try {
    const r = await adminFetch('/admin/contacts/override/clear', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        student_number: editing.student_number,
        contact_assoc_id: editing.contact_assoc_id
      })
    });
    const j = await r.json().catch(() => null);
    if (!r.ok || !j?.ok) throw new Error(j?.error || `HTTP ${r.status}`);
    closeEditor();
    await loadContacts();
  } catch (e) {
    editError.textContent = `Could not reset: ${e.message || e}`;
    editError.hidden = false;
  } finally {
    resetEdits.disabled = false;
  }
}

function renderCommunicationCategoryOptions(categories){
  const clean = Array.isArray(categories)
    ? categories.map((value) => String(value || '').trim()).filter(Boolean)
    : [];
  communicationCategories = clean.length ? clean : DEFAULT_COMMUNICATION_CATEGORIES.slice();
  const previous = String(commCategory.value || '').trim();
  commCategory.replaceChildren();
  for (const category of communicationCategories) {
    commCategory.appendChild(new Option(category, category));
  }
  const preferred = communicationCategories.includes(previous)
    ? previous
    : (communicationCategories.includes('General') ? 'General' : communicationCategories[0]);
  commCategory.value = preferred || '';
}

async function loadCommunicationCategories(){
  try {
    const r = await adminFetch('/admin/communication_categories', { method:'GET' });
    const j = await r.json().catch(() => null);
    if (!r.ok || !j?.ok || !Array.isArray(j.categories) || !j.categories.length) throw new Error(j?.error || `HTTP ${r.status}`);
    renderCommunicationCategoryOptions(j.categories);
  } catch {
    renderCommunicationCategoryOptions(DEFAULT_COMMUNICATION_CATEGORIES);
  }
}

// EAGLENEST_COMMUNICATION_REQUIREMENTS_V1
const commFaSCBooking = window.EagleNESTFaSCBookingV4?.create({
  host:document.getElementById('commFaSCBooking'),
  context:()=>({
    student_number:currentStudent?.osis || '',
    student_name:currentData?.student_name || currentStudent?.name || '',
    contact_display_name:communicatingWith?.display?.name || '',
    contact_relationship:communicatingWith?.display?.relationship || '',
    contact_assoc_id:communicatingWith?.contact_assoc_id || '',
    contact_phone:communicatingWith?.display?.phone || '',
    contact_email:communicatingWith?.display?.email || '',
    actor_email:access?.email || '',
    notes:commNotes.value.trim()
  }),
  post: async (path, body) => {
    const r=await adminFetch(path,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
    const data=await r.json().catch(()=>({}));
    if(!r.ok || !data.ok)throw new Error(data.error || `HTTP ${r.status}`);
    return data;
  }
}); // EAGLENEST_FASC_COMMUNICATION_BRIDGE_V4
const commRequirements = window.EagleNESTRequirementPicker?.create({
  host: document.getElementById('commRequirementPicker'),
  onChange: ({selectedRows}) => commFaSCBooking?.setSelected(selectedRows),
  fetchData: async (studentNumber, contactDate) => {
    const r = await adminFetch(`/admin/communications/requirements/options?student_number=${encodeURIComponent(studentNumber)}&contact_date=${encodeURIComponent(contactDate)}`);
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.ok) throw new Error(j.error || `HTTP ${r.status}`);
    return j;
  }
});

// Only preselect the campaign when logging for the student originally linked
// from Parent & Family Communications. All real eligibility is still returned
// by the existing server-side requirements/options endpoint.
function campaignPrefillOptions() {
  const osis = String(currentStudent?.osis || '').trim();
  return PAGE_SOURCE === 'communications' && PAGE_PREFILL_CAMPAIGN_ID &&
    osis && osis === PAGE_PREFILL_CAMPAIGN_STUDENT
    ? { autoCampaignId: PAGE_PREFILL_CAMPAIGN_ID } : {};
}

function openCommunication(contact = null, prefill = {}) {
  if (!currentStudent) return;
  if (access?.can?.communication_log !== true) { alert('Communication Logging is not enabled for your account.'); return; }
  communicatingWith = contact;
  communicationSubmissionId = makeClientSubmissionId('communication');
  const isDirectStudent = contact?.direct_student === true;
  const label = isDirectStudent ? 'Student (direct)' : (contact?.display?.name || 'General / No specific contact');
  const relationship = isDirectStudent ? '' : (contact?.display?.relationship || '');
  commTitle.textContent = 'Log communication';
  const proxyActive = PAGE_PROXY_MODE && access?.can?.communications_proxy === true;
  commSubtitle.textContent = `${currentData?.student_name || currentStudent.name || currentStudent.osis} • ${label}${relationship && relationship.toLowerCase() !== 'not set' ? ` (${relationship})` : ''}${proxyActive ? ' • Proxy mode — recorded as you' : ''}`;
  commAt.value = localDateTimeValue();
  commMethod.value = isDirectStudent ? 'In Person' : 'Phone';
  commDirection.value = 'Outgoing';
  const requestedCategory = communicationCategories.find((value) => String(value).toLowerCase() === PAGE_PREFILL_CATEGORY.toLowerCase());
  commCategory.value = requestedCategory || (communicationCategories.includes('General') ? 'General' : (communicationCategories[0] || ''));
  commOutcome.value = 'Spoke/Connected';
  commIncident.value = '';
  commNotes.value = String(prefill.notes || '').slice(0, 4000);
  if (prefill.method && [...commMethod.options].some((o) => o.value === prefill.method)) commMethod.value = prefill.method;
  if (prefill.direction && [...commDirection.options].some((o) => o.value === prefill.direction)) commDirection.value = prefill.direction;
  if (prefill.outcome && [...commOutcome.options].some((o) => o.value === prefill.outcome)) commOutcome.value = prefill.outcome;
  if (prefill.at && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(prefill.at)) commAt.value = prefill.at.slice(0, 16);
  commFollowUp.checked = false;
  followUpFields.hidden = true;
  commFollowUpAt.value = '';
  commFollowUpOwner.value = access?.email || '';
  commError.hidden = true;
  commRequirements?.load(currentStudent.osis, (commAt.value || '').slice(0,10), campaignPrefillOptions());
  commRequirements?.setOutcome(commOutcome.value);
  commBackdrop.hidden = false;
  setTimeout(() => commNotes.focus(), 0);
}

function closeCommunication() {
  commBackdrop.hidden = true;
  commRequirements?.clear();
  communicatingWith = null;
  communicationSubmissionId = '';
}

async function saveCommunication() {
  if (!currentStudent) return;
  if (!commNotes.value.trim()) {
    commError.textContent = 'Communication notes are required.';
    commError.hidden = false;
    return;
  }
  let fascBooking = null;
  try { fascBooking = commFaSCBooking?.prepare() || null; }
  catch (error) { commError.textContent=String(error.message || error);commError.hidden=false;return; }
  saveComm.disabled = true;
  commError.hidden = true;
  try {
    const payload = {
      submission_id: communicationSubmissionId || (communicationSubmissionId = makeClientSubmissionId('communication')),
      student_number: currentStudent.osis,
      student_name: currentData?.student_name || currentStudent.name || '',
      contact_assoc_id: communicatingWith?.direct_student ? '' : (communicatingWith?.contact_assoc_id || ''),
      contact_display_name: communicatingWith?.direct_student
        ? `Student — ${currentData?.student_name || currentStudent.name || currentStudent.osis}`
        : (communicatingWith?.display?.name || 'General / No specific contact'),
      contact_relationship: communicatingWith?.direct_student
        ? 'Student'
        : (communicatingWith?.display?.relationship || ''),
      contact_phone: communicatingWith?.direct_student ? '' : (communicatingWith?.display?.phone || ''),
      contact_email: communicatingWith?.direct_student ? '' : (communicatingWith?.display?.email || ''),
      person_id: communicatingWith?.person_id || communicatingWith?.source?.person_id || '',
      contact_snapshot: communicatingWith?.direct_student
        ? { direct_student: true }
        : (communicatingWith
          ? {
              contact_assoc_id: communicatingWith?.contact_assoc_id || '',
              person_id: communicatingWith?.person_id || communicatingWith?.source?.person_id || '',
              display: communicatingWith?.display || {},
              source: communicatingWith?.source || {},
              my_overrides: communicatingWith?.my_overrides || {}
            }
          : { general_contact: true }),
      contact_at_iso: localInputToIso(commAt.value),
      method: commMethod.value,
      direction: commDirection.value,
      category: commCategory.value,
      fulfilled_campaign_ids: commRequirements?.selected() || [], // EAGLENEST_COMMUNICATION_REQUIREMENTS_V1
      outcome: commOutcome.value,
      notes: commNotes.value.trim(),
      follow_up_needed: commFollowUp.checked,
      follow_up_at_iso: commFollowUp.checked ? localInputToIso(commFollowUpAt.value) : '',
      follow_up_owner_email: commFollowUp.checked ? commFollowUpOwner.value.trim() : '',
      related_incident_id: commIncident.value.trim(),
      source: PAGE_SOURCE,
      proxy_mode: PAGE_PROXY_MODE && access?.can?.communications_proxy === true
    };
    const r = await adminFetch('/admin/communications/create', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const j = await r.json().catch(() => null);
    if (!r.ok || !j?.ok) throw new Error(j?.error || `HTTP ${r.status}`);
    if (fascBooking) {
      try { await commFaSCBooking.book(fascBooking); }
      catch (error) { throw new Error(`Communication saved (${j.communication_id || 'recorded'}), but FaSC booking failed: ${error.message || error}. Update the booking details and save again; the communication submission ID prevents a second log.`); }
    }
    closeCommunication();
    await loadCommunicationHistory();
  } catch (e) {
    commError.textContent = `Could not save communication: ${e.message || e}`;
    commError.hidden = false;
  } finally {
    saveComm.disabled = false;
  }
}

async function boot() {
  studentSearch.addEventListener('input', (e) => {
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => searchStudents(e.target.value), 180);
  });
  studentSearch.addEventListener('focus', () => {
    if (searchMenu.children.length) searchMenu.style.display = 'block';
  });
  document.addEventListener('click', (e) => {
    if (e.target !== studentSearch && !searchMenu.contains(e.target)) showSearchMenu([]);
  });

  $('closeEdit').addEventListener('click', closeEditor);
  $('cancelEdit').addEventListener('click', closeEditor);
  saveEdit.addEventListener('click', saveChanges);
  resetEdits.addEventListener('click', resetMyEdits);
  editBackdrop.addEventListener('click', (e) => { if (e.target === editBackdrop) closeEditor(); });

  $('scheduleOtherGuest').addEventListener('click', () => openAppointment_(null));
  $('refreshAppointments').addEventListener('click', loadMyAppointments_);
  $('closeAppointment').addEventListener('click', closeAppointment_);
  $('cancelAppointment').addEventListener('click', closeAppointment_);
  $('saveAppointment').addEventListener('click', saveAppointment_);
  $('meetingConferenceEvent')?.addEventListener('change', applyAppointmentConferenceSelection_);
  $('appointmentBackdrop').addEventListener('click', (e) => { if (e.target === $('appointmentBackdrop')) closeAppointment_(); });
  $('myAppointments').addEventListener('click', (e) => {
    const item = e.target.closest('[data-appointment-id]');
    if (!item) return;
    const appointment = visitorAppointments.find((row) => String(row.appointment_id) === String(item.dataset.appointmentId));
    if (!appointment) return;
    if (e.target.closest('.appointmentCalendarBtn')) { const url = googleCalendarUrl_(appointment); if (url) window.open(url, '_blank', 'noopener'); }
    else if (e.target.closest('.appointmentCompleteBtn')) updateAppointmentOutcome_(appointment, 'completed').catch((err) => alert(`Could not update appointment: ${err?.message || err}`));
    else if (e.target.closest('.appointmentNoShowBtn')) updateAppointmentOutcome_(appointment, 'no_show').catch((err) => alert(`Could not update appointment: ${err?.message || err}`));
    else if (e.target.closest('.appointmentCancelBtn')) cancelAppointment_(appointment).catch((err) => alert(`Could not cancel appointment: ${err?.message || err}`));
  });

  $('logGeneralComm').addEventListener('click', () => openCommunication(null));
  $('refreshHistory').addEventListener('click', loadCommunicationHistory);
  $('closeComm').addEventListener('click', closeCommunication);
  $('cancelComm').addEventListener('click', closeCommunication);
  saveComm.addEventListener('click', saveCommunication);
  commAt.addEventListener('change', () => commRequirements?.load(currentStudent?.osis || '', (commAt.value || '').slice(0,10), campaignPrefillOptions()));
  commOutcome.addEventListener('change', () => commRequirements?.setOutcome(commOutcome.value));
  commFollowUp.addEventListener('change', () => {
    followUpFields.hidden = !commFollowUp.checked;
    if (commFollowUp.checked && !commFollowUpAt.value) {
      const next = new Date(Date.now() + 24 * 60 * 60 * 1000);
      commFollowUpAt.value = localDateTimeValue(next);
    }
  });
  commBackdrop.addEventListener('click', (e) => { if (e.target === commBackdrop) closeCommunication(); });

  access = await getAccess();
  if (!access) {
    loginOut.textContent = 'Please sign in.';
    const gsi = await waitForGoogle();
    gsi.initialize({
      client_id: GOOGLE_CLIENT_ID,
      ux_mode: 'popup',
      callback: async (response) => {
        try {
          loginOut.textContent = 'Signing in…';
          await doLogin(response.credential);
          location.reload();
        } catch (e) {
          loginOut.textContent = `Login failed: ${e.message || e}`;
        }
      }
    });
    gsi.renderButton($('g_id_signin'), { theme: 'outline', size: 'large' });
    return;
  }

  if (!access?.can?.student_contacts) throw new Error('forbidden');
  if (PAGE_PROXY_MODE && access?.can?.communications_proxy !== true) throw new Error('communications_proxy_forbidden');
  loginCard.hidden = true;
  app.hidden = false;
  ensureDeletedCommunicationToggle();
  await loadCommunicationCategories();

  const bootUrl = new URL(location.href);
  const osis = bootUrl.searchParams.get('osis');
  if (osis) {
    await selectStudent({
      osis,
      name: bootUrl.searchParams.get('name') || '',
      email: ''
    });

    if (bootUrl.searchParams.get('action') === 'log-communication') {
      // Consume the one-time action so a refresh does not reopen the modal.
      const requestedAssoc = PAGE_PREFILL_CONTACT_ASSOC_ID;
      const requestedContact = requestedAssoc
        ? (currentData?.contacts || []).find((row) => String(row?.contact_assoc_id || '') === requestedAssoc) || null
        : null;
      const cleanUrl = new URL(location.href);
      cleanUrl.searchParams.delete('action');
      for (const key of ['category','contact_assoc_id','comm_method','comm_direction','comm_at','comm_outcome','comm_notes','proxy']) cleanUrl.searchParams.delete(key);
      history.replaceState(null, '', cleanUrl);
      openCommunication(requestedContact, {
        method: PAGE_PREFILL_COMM_METHOD || 'Phone',
        direction: PAGE_PREFILL_COMM_DIRECTION || 'Outgoing',
        at: PAGE_PREFILL_COMM_AT,
        outcome: PAGE_PREFILL_COMM_OUTCOME || 'Spoke/Connected',
        notes: PAGE_PREFILL_COMM_NOTES
      });
    }
  }
}

boot().catch((e) => {
  loginOut.textContent = String(e?.message || e);
});

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..', '..');
const index = fs.readFileSync(path.join(ROOT, 'cf-redcake/red-cake-77d5/src/index.js'), 'utf8');
const route = fs.readFileSync(path.join(ROOT, 'cf-redcake/red-cake-77d5/src/routes/phone-pass.js'), 'utf8');
const service = fs.readFileSync(path.join(ROOT, 'cf-redcake/red-cake-77d5/src/services/phone-pass.js'), 'utf8');
const worker = fs.readFileSync(path.join(ROOT, 'cf-redcake/red-cake-77d5/src/routes/compatibility.js'), 'utf8');
const push = fs.readFileSync(path.join(ROOT, 'cf-redcake/red-cake-77d5/src/services/push-notifications.js'), 'utf8');
const classSessionDO = fs.readFileSync(path.join(ROOT, 'cf-redcake/red-cake-77d5/src/durable-objects/class-session.js'), 'utf8');
const classSessionClient = fs.readFileSync(path.join(ROOT, 'cf-redcake/red-cake-77d5/src/services/class-session-client.js'), 'utf8');
const studentLocationPhonePass = fs.readFileSync(path.join(ROOT, 'cf-redcake/red-cake-77d5/src/durable-objects/student-location-phone-pass.js'), 'utf8');
const hallwayState = fs.readFileSync(path.join(ROOT, 'cf-redcake/red-cake-77d5/src/routes/hallway-state.js'), 'utf8');
const earlyDismissalRoute = fs.readFileSync(path.join(ROOT, 'cf-redcake/red-cake-77d5/src/routes/early-dismissal.js'), 'utf8');
const accessRoute = fs.readFileSync(path.join(ROOT, 'cf-redcake/red-cake-77d5/src/routes/access-management.js'), 'utf8');
const adminSessionService = fs.readFileSync(path.join(ROOT, 'cf-redcake/red-cake-77d5/src/services/admin-session.js'), 'utf8');
const accessService = fs.readFileSync(path.join(ROOT, 'cf-redcake/red-cake-77d5/src/services/access-management.js'), 'utf8');

// EAGLENEST_PHONE_PASS_ACCESS_CONTROL_AUTHORITY_V1
// Phone Pass route authorization is now driven by the effective Access Control
// capabilities on base.data. Legacy allowlists remain inherited/default sources
// inside admin-session/access-policy, not a second route-level authorization gate.

test('all operational Phone Pass paths are intercepted before legacy fallback', () => {
  for (const endpoint of ['options','context','mine','active','grant','send_to_return','return']) {
    assert.match(route, new RegExp(`/admin/phone_pass/${endpoint.replace(/[.*+?^${}()|[\\]\\]/g, '\\$&')}`));
  }
  assert.match(index, /PHONE_PASS_PATHS\.has\(path\)/);
  assert.match(index, /handlePhonePassRequest\(req, env, ctx\)/);
});

test('Phone Pass writes retain origin and View-as mutation guards', () => {
  assert.match(route, /mutationOriginAllowed\(req, env\)/);
  assert.match(route, /viewAsReadOnlyResponse\(response, access\)/);
  assert.match(route, /const guard = mutationGuard\(req, env, base\.response, base\.data\)/);
});

test('shared Teacher Attendance permissions and Access-Control-authoritative final return are preserved', () => {
  assert.match(route, /requestSource === 'teacher_attendance'/);
  assert.match(route, /viaTeacherAttendance/);
  assert.match(route, /viaPhonePassPage/);
  assert.match(route, /hasCapability\(base\.data, 'phone_pass_grant'\)/);
  assert.match(route, /phone_out_by_email/);
  assert.match(route, /phone_pass_send_back_not_owner/);
  assert.match(route, /hasCapability\(base\.data, 'phone_pass_return'\)/);
  assert.match(route, /error: 'hallway_monitor_forbidden'/);
  assert.match(route, /context[\s\S]{0,650}any authenticated staff member/);
  assert.doesNotMatch(route, /canGrantPhonePass\(env, who\.email\)/);
  assert.doesNotMatch(route, /canReturnPhonePass\(env, who\.email\)/);
});

test('Practice mode uses isolated StudentLocation, log buffer, audit, and scan records', () => {
  assert.match(service, /studentViewOperationalDoName\(modeInfo, 'GLOBAL'\)/);
  assert.match(service, /studentViewOperationalDoName\(modeInfo, `LOG:\$\{date\}`/);
  assert.match(service, /`\$\{PRACTICE_KV_PREFIX\}\$\{date\}:practice_record:scan:/);
  assert.match(service, /expirationTtl: PRACTICE_KV_TTL_SEC/);
  assert.match(service, /reason: 'practice_mode'/);
  assert.match(route, /!modeInfo\?\.practice/);
});

test('phone return notifications use the extracted shared push service and remain privacy-safe', () => {
  assert.match(service, /sendPushCategoryToEmails/);
  assert.match(service, /PUSH_CATEGORY_PHONE_RETURN_REQUESTS/);
  assert.match(service, /body: 'A student has been sent to return a phone\. Tap to open Phone Pass\.'/);
  assert.doesNotMatch(service, /body:\s*`[^`]*\$\{studentName\}/);
});

test('legacy Phone Pass operational implementation is removed after verified smoke', () => {
  for (const endpoint of ['options','context','mine','active','grant','send_to_return','return']) {
    assert.doesNotMatch(worker, new RegExp(`path === "\\/admin\\/phone_pass\\/${endpoint}"`));
  }
  for (const helper of [
    'notifyPhoneReturnRequestedToOps_',
    'phonePassCaps_',
    'requirePhonePassGrant_',
    'requirePhonePassReturn_',
    'isPhonePassActiveToday_'
  ]) {
    assert.doesNotMatch(worker, new RegExp(helper));
  }

  // Shared access/config machinery now belongs to the modular session/access services.
  assert.doesNotMatch(worker, /async function loadPhonePassGrantAllowlist_/);
  assert.doesNotMatch(worker, /async function canGrantPhonePass_/);
  assert.match(adminSessionService, /export async function canGrantPhonePass/);
  assert.match(accessService, /PHONE_PASS_GRANT_KEY/);
  assert.doesNotMatch(worker, /path === "\/admin\/phone_pass_group"/);
  assert.match(accessRoute, /\/admin\/phone_pass_group/);
  assert.match(push, /PUSH_CATEGORY_PHONE_RETURN_REQUESTS/);
});


test('Early Dismissal consumes extracted Phone Pass context directly', () => {
  assert.match(earlyDismissalRoute, /import \{ getPhonePassContext \} from '\.\.\/services\/phone-pass\.js';/);
  assert.match(earlyDismissalRoute, /getPhonePassContext\(env, modeInfo,/);
  assert.doesNotMatch(earlyDismissalRoute, /baseWorker\.fetch\(new Request\(url\.toString\(\),[\s\S]{0,200}phone_pass\/context/);
});


test('Phone Pass state is atomic, date-independent, and physical-evidence ordered', () => {
  assert.match(service, /https:\/\/student-loc\/phone_pass/);
  assert.doesNotMatch(service, /https:\/\/student-loc\/update/);
  assert.match(studentLocationPhonePass, /phone_state_date/);
  assert.match(service, /phoneStateDate\(state\)/);
  assert.match(studentLocationPhonePass, /physical_superseded/);
  assert.match(studentLocationPhonePass, /locationEvidenceTimestamp_\(prev\)/);
});

test('Phone Pass Arrival Window and physical classroom return are ClassSession-owned', () => {
  assert.match(service, /https:\/\/do\/phone_pass_event/);
  assert.match(service, /phase: sched\.mode === 'transition' \? 'transition' : 'active'/);
  assert.match(classSessionDO, /phonePassIntervals/);
  assert.match(classSessionClient, /source: "phone_pass_interval"/);
  assert.match(classSessionDO, /for \(const intervals of \[rec\.staffPullIntervals, rec\.phonePassIntervals\]\)/);
});

test('Teacher Attendance phone mutations validate authoritative current context and dynamic Supervised Lunch', () => {
  assert.match(route, /validateTeacherPhonePassContext/);
  assert.match(service, /loadSupervisedLunchAssignments/);
  assert.match(service, /teacher_phone_student_not_in_context/);
  assert.match(service, /\['in_class', 'transition'\]/);
});

test('Phone Pass grant authorization fails closed without an allowlist', () => {
  assert.match(service, /return !!allow && allow\.has\(normalized\)/);
});


test('Teacher-facing phone indicators are gated by phone_state_date rather than physical state.date', () => {
  assert.match(hallwayState, /phone_state_date: s\.phone_state_date \|\| null/);
  assert.match(hallwayState, /String\(s\.phone_state_date \|\| ""\)\.trim\(\) === date && s\.phone_out === true/);
  assert.match(hallwayState, /String\(s\.phone_state_date \|\| ""\)\.trim\(\) === date && s\.phone_return_requested === true/);
});

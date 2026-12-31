const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..', '..');
const holdPolicy = fs.readFileSync(path.join(ROOT, 'cf-redcake/red-cake-77d5/src/services/student-hold-policy.js'), 'utf8');
const attendanceCodePolicy = fs.readFileSync(path.join(ROOT, 'cf-redcake/red-cake-77d5/src/services/attendance-code-policy.js'), 'utf8');
const attendanceDOClient = fs.readFileSync(path.join(ROOT, 'cf-redcake/red-cake-77d5/src/services/attendance-do-client.js'), 'utf8');
const transitions = fs.readFileSync(path.join(ROOT, 'cf-redcake/red-cake-77d5/src/services/scheduled-location-transitions.js'), 'utf8');
const classSessionDO = fs.readFileSync(path.join(ROOT, 'cf-redcake/red-cake-77d5/src/durable-objects/class-session.js'), 'utf8');
const staffPull = fs.readFileSync(path.join(ROOT, 'cf-redcake/red-cake-77d5/src/durable-objects/student-location-staff-pull.js'), 'utf8');
const reflectionHoldDO = fs.readFileSync(path.join(ROOT, 'cf-redcake/red-cake-77d5/src/durable-objects/student-location-reflection-hold.js'), 'utf8');
const reflection = fs.readFileSync(path.join(ROOT, 'cf-redcake/red-cake-77d5/src/services/reflection-hold.js'), 'utf8');

test('SAFETY: Staff Pull cannot overwrite a different staff owner', () => {
  assert.match(staffPull, /error: existingIsReflection \? "different_hold_active" : "already_held"/);
  assert.match(staffPull, /error: "not_holder"/);
  assert.match(staffPull, /allow_admin_override/);
});

test('SAFETY: Staff Pull and Reflection Hold do not manufacture physical location evidence', () => {
  assert.doesNotMatch(staffPull, /location_evidence_at:\s*whenISO/);
  assert.doesNotMatch(reflectionHoldDO, /location_evidence_at:\s*whenISO/);
  assert.match(staffPull, /held_date: date/);
});

test('SAFETY: passing-time Staff Pull cannot mark the upcoming class OUT before the bell', () => {
  const block = classSessionDO.slice(classSessionDO.indexOf('if (path === "/staff_pull_event"'), classSessionDO.indexOf('if (path === "/physical_evidence"'));
  assert.match(block, /phase !== "transition"/);
  assert.match(block, /clippedStartISO/);
});

test('SAFETY: release grace expires and cannot erase a tardy that predates Staff Pull', () => {
  assert.match(attendanceCodePolicy, /atMs > untilMs/);
  assert.match(attendanceDOClient, /late_predates_staff_pull/);
  assert.match(attendanceDOClient, /lateEvidenceMs < pullStartMs - 2e3/);
});

test('SAFETY: Reflection Hold state failures cannot be reported as successful mutations', () => {
  assert.match(reflection, /if \(!response\.ok \|\| !data\?\.ok\)/);
  assert.match(reflection, /reflection_hold_do_http_/);
  assert.doesNotMatch(reflection, /student-loc\/update/);
});

test('SAFETY: end-of-day reset cannot synthesize Off Campus through an active exit obligation', () => {
  const resetStart = transitions.indexOf('async function maybeAfterSchoolOffCampusReset');
  assert.notEqual(resetStart, -1);
  const reset = transitions.slice(resetStart);
  const activeHold = holdPolicy.slice(holdPolicy.indexOf('function activeHoldInfo_(state, date)'), holdPolicy.indexOf('function isReflectionHoldState_'));
  assert.match(reset, /activeHoldInfo_\(cur, dateISO\)/);
  assert.match(reset, /afterSchoolExitHoldFor_/);
  assert.match(activeHold, /held_by_email/);
  assert.match(activeHold, /held_date/);
});

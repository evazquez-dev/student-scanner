const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ROOT = path.resolve(__dirname, '..', '..');
const worker = fs.readFileSync(path.join(ROOT, 'cf-redcake/red-cake-77d5/src/worker.js'), 'utf8');
const studentLocationRuntime = fs.readFileSync(path.join(ROOT, 'cf-redcake/red-cake-77d5/src/services/student-location-runtime.js'), 'utf8');
const scanHandler = fs.readFileSync(path.join(ROOT, 'cf-redcake/red-cake-77d5/src/routes/authoritative-scan-event.js'), 'utf8');
const studentLocation = fs.readFileSync(path.join(ROOT, 'cf-redcake/red-cake-77d5/src/durable-objects/student-location.js'), 'utf8');
const scanEvent = fs.readFileSync(path.join(ROOT, 'cf-redcake/red-cake-77d5/src/durable-objects/student-location-scan-event.js'), 'utf8');
const classSessionDO = fs.readFileSync(path.join(ROOT, 'cf-redcake/red-cake-77d5/src/durable-objects/class-session.js'), 'utf8');
const classSessionClient = fs.readFileSync(path.join(ROOT, 'cf-redcake/red-cake-77d5/src/services/class-session-client.js'), 'utf8');
const staffPull = fs.readFileSync(path.join(ROOT, 'cf-redcake/red-cake-77d5/src/durable-objects/student-location-staff-pull.js'), 'utf8');
const teacherClassSession = fs.readFileSync(path.join(ROOT, 'cf-redcake/red-cake-77d5/src/routes/teacher-class-session.js'), 'utf8');
const afterSchoolRoomAttendance = fs.readFileSync(path.join(ROOT, 'cf-redcake/red-cake-77d5/src/routes/after-school-room-attendance.js'), 'utf8');
const teacherSubmit = fs.readFileSync(path.join(ROOT, 'cf-redcake/red-cake-77d5/src/routes/teacher-attendance-submit.js'), 'utf8');
const teacher = fs.readFileSync(path.join(ROOT, 'student-scanner/admin/teacher_attendance.js'), 'utf8');
const teacherRead = fs.readFileSync(path.join(ROOT, 'cf-redcake/red-cake-77d5/src/services/teacher-attendance-read.js'), 'utf8');
const phone = fs.readFileSync(path.join(ROOT, 'cf-redcake/red-cake-77d5/src/services/phone-pass.js'), 'utf8');
const reflection = fs.readFileSync(path.join(ROOT, 'cf-redcake/red-cake-77d5/src/services/reflection-hold.js'), 'utf8');
const scanner = fs.readFileSync(path.join(ROOT, 'student-scanner/index.html'), 'utf8');

test('SAFETY: hold obligations cannot overwrite credible physical location', () => {
  assert.match(staffPull, /state_zone: prev\.zone \|\| null/);
  assert.match(staffPull, /state_loc: prev\.loc \|\| null/);
  assert.doesNotMatch(staffPull, /next\.zone\s*=/);
  assert.doesNotMatch(staffPull, /next\.loc\s*=/);
  assert.doesNotMatch(staffPull, /zone: "hallway",\s*loc: "hallway",\s*source: "staff_release"/);
  assert.doesNotMatch(worker, /zone: "hallway",\s*loc: "hallway",\s*source: "staff_release"/);
  assert.doesNotMatch(reflection, /legacyPatch = [\s\S]{0,80}zone: 'hallway'/);
  assert.match(afterSchoolRoomAttendance, /With Staff: \$\{staffLabel\}/);
});

test('SAFETY: Teacher IN is intentional and future periods are viewable but cannot be edited', () => {
  assert.match(teacher, /hasFirstIn/);
  assert.match(teacher, /Submit Present\/Late\/Excused Late first/);
  assert.match(teacher, /opt\.disabled = item\.disabled === true && !viewOnly/);
  assert.match(teacher, /if \(!attendanceEditable\)[\s\S]*sel\.disabled = true/);
  assert.match(teacher, /if \(!isAttendancePeriodEditable\(periodLocal\)\)/);
  assert.match(teacherSubmit, /error: "period_not_started_yet"/);
});

test('SAFETY: generic and test scanners cannot mutate production state', () => {
  assert.match(scanHandler, /result_action: "test_scan"/);
  assert.match(scanHandler, /result_action: "unconfigured_scan"/);
  assert.match(scanHandler, /mode: "noop"/);
  assert.match(scanner, /SCANNER NOT CONFIGURED/);
  assert.match(scanner, /NO STATE CHANGE/);
});

test('SAFETY: denied lunch and blocked exit preserve physical hallway evidence', () => {
  assert.match(scanEvent, /NOT ALLOWED — HALLWAY/);
  assert.match(scanEvent, /DENIED EXIT/);
  assert.match(scanEvent, /basePatch\("hallway", "hallway"/);
});

test('SAFETY: bathroom cross-location scans self-heal instead of rejecting newer evidence', () => {
  assert.match(scanEvent, /auto_closed_previous_bathroom/);
  assert.match(scanEvent, /Previous bathroom auto-closed/);
});

test('SAFETY: phone workflow separates sent-to-pickup from physical handoff', () => {
  assert.match(phone, /action = sentByTeacher \? 'send_to_pickup' : 'pickup'/);
  assert.match(phone, /location = sentByTeacher \? 'Hallway' : PHONE_LOCATION/);
  assert.match(phone, /PHONE_LOCATION/);
  assert.match(phone, /projectPhoneAwayEvidence/);
  assert.match(studentLocation, /if \(path === "\/phone_pass"\)/);
});


test('SAFETY: LiveLocation uses a dedicated physical-evidence clock and rejects stale direct writers', () => {
  assert.match(studentLocationRuntime, /function locationEvidenceTimestamp_/);
  assert.match(studentLocationRuntime, /location_evidence_at/);
  assert.match(studentLocation, /superseded_by_at: currentEvidenceAt/);
  assert.match(studentLocation, /locationUpdateCarriesEvidence_/);
});

test('SAFETY: attendance history cannot backdate ClassSession physical state', () => {
  assert.match(teacherSubmit, /ClassSession uses the actual staff[\s\S]{0,120}observation time instead/);
  assert.match(teacherSubmit, /reason: "historical_attendance_only"/);
  assert.doesNotMatch(teacherSubmit, /source: "teacher_override",\s*byEmail: who\.email \|\| ""\s*}\);[\s\S]{0,200}whenISO: scanISO \|\| whenISO/);
});

test('SAFETY: ClassSession toggle enforces first-in inside the Durable Object', () => {
  assert.match(classSessionDO, /if \(!rec\.firstInISO\) return jsonResponse\(\{ ok: false, error: "no_first_in", osis \}, 409\)/);
  assert.match(teacherClassSession, /if \(data\.superseded\) return adminJson\(req, data, 200\)/);
});

test('SAFETY: effective OUT-from-bell semantics are server-owned', () => {
  assert.match(classSessionClient, /function effectiveClassSessionOut_/);
  assert.match(classSessionClient, /source: "derived_period_start"/);
  assert.match(teacherClassSession, /data\.effective_out_by_osis/);
  assert.match(teacher, /LAST_SESSION_STATE\?\.effective_out_by_osis/);
  assert.match(teacher, /LAST_SESSION_STATE\?\.effective_default_out/);
  assert.match(teacherRead, /data\.effective_default_out = effectiveClassSessionOut\(null, defaultOutSinceISO\)/);
  assert.match(teacherRead, /data\.effective_out_by_osis\[osis\] = effectiveClassSessionOut\(rec, defaultOutSinceISO\)/);
  assert.match(teacherRead, /periodLocal\.toUpperCase\(\) === 'AFTER_SCHOOL'/);
});

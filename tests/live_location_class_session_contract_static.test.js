const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ROOT = path.resolve(__dirname, '..', '..');
const worker = fs.readFileSync(path.join(ROOT, 'cf-redcake/red-cake-77d5/src/worker-runtime.js'), 'utf8');
const locationCatalog = fs.readFileSync(path.join(ROOT, 'cf-redcake/red-cake-77d5/src/services/location-catalog-store.js'), 'utf8');
const studentLocationRuntime = fs.readFileSync(path.join(ROOT, 'cf-redcake/red-cake-77d5/src/services/student-location-runtime.js'), 'utf8');
const scanHandler = fs.readFileSync(path.join(ROOT, 'cf-redcake/red-cake-77d5/src/routes/authoritative-scan-event.js'), 'utf8');
const legacyScanLog = fs.readFileSync(path.join(ROOT, 'cf-redcake/red-cake-77d5/src/routes/legacy-scan-log.js'), 'utf8');
const liveLocationUpdate = fs.readFileSync(path.join(ROOT, 'cf-redcake/red-cake-77d5/src/services/live-location-update.js'), 'utf8');
const studentLocation = fs.readFileSync(path.join(ROOT, 'cf-redcake/red-cake-77d5/src/durable-objects/student-location.js'), 'utf8');
const scanEvent = fs.readFileSync(path.join(ROOT, 'cf-redcake/red-cake-77d5/src/durable-objects/student-location-scan-event.js'), 'utf8');
const classSessionDO = fs.readFileSync(path.join(ROOT, 'cf-redcake/red-cake-77d5/src/durable-objects/class-session.js'), 'utf8');
const classSessionClient = fs.readFileSync(path.join(ROOT, 'cf-redcake/red-cake-77d5/src/services/class-session-client.js'), 'utf8');
const attendance = fs.readFileSync(path.join(ROOT, 'cf-redcake/red-cake-77d5/src/durable-objects/attendance.js'), 'utf8');
const studentLocationPhonePass = fs.readFileSync(path.join(ROOT, 'cf-redcake/red-cake-77d5/src/durable-objects/student-location-phone-pass.js'), 'utf8');
const staffPull = fs.readFileSync(path.join(ROOT, 'cf-redcake/red-cake-77d5/src/durable-objects/student-location-staff-pull.js'), 'utf8');
const teacherClassSession = fs.readFileSync(path.join(ROOT, 'cf-redcake/red-cake-77d5/src/routes/teacher-class-session.js'), 'utf8');
const afterSchoolRoomAttendance = fs.readFileSync(path.join(ROOT, 'cf-redcake/red-cake-77d5/src/routes/after-school-room-attendance.js'), 'utf8');
const teacherSubmit = fs.readFileSync(path.join(ROOT, 'cf-redcake/red-cake-77d5/src/routes/teacher-attendance-submit.js'), 'utf8');
const teacher = fs.readFileSync(path.join(ROOT, 'student-scanner/admin/teacher_attendance.js'), 'utf8');
const teacherRead = fs.readFileSync(path.join(ROOT, 'cf-redcake/red-cake-77d5/src/services/teacher-attendance-read.js'), 'utf8');
const phone = fs.readFileSync(path.join(ROOT, 'cf-redcake/red-cake-77d5/src/services/phone-pass.js'), 'utf8');
const reflection = fs.readFileSync(path.join(ROOT, 'cf-redcake/red-cake-77d5/src/services/reflection-hold.js'), 'utf8');

test('LiveLocation remains physical while Staff Pull is an annotation/obligation', () => {
  assert.match(afterSchoolRoomAttendance, /With Staff: \$\{staffLabel\}/);
  assert.doesNotMatch(worker, /zone: "hallway",\s*loc: "hallway",\s*source: "staff_release"/);
  assert.doesNotMatch(liveLocationUpdate, /zone: "hallway",\s*loc: "hallway",\s*source: "staff_release"/);
  assert.doesNotMatch(staffPull, /zone: "hallway",\s*loc: "hallway",\s*source: "staff_release"/);
  assert.match(staffPull, /state_zone: prev\.zone \|\| null/);
  assert.match(staffPull, /state_loc: prev\.loc \|\| null/);
  assert.doesNotMatch(staffPull, /next\.zone\s*=/);
  assert.doesNotMatch(staffPull, /next\.loc\s*=/);
  assert.doesNotMatch(reflection, /const legacyPatch = [^\n]+\? \{\s*zone: 'hallway'/s);
});

test('legacy scanner LiveLocation dispatch keeps waitUntil and the applied-write release gate', () => {
  assert.match(worker, /^import \{ createLiveLocationUpdater \} from '\.\/services\/live-location-update\.js';$/m);
  assert.match(legacyScanLog, /ctx\.waitUntil\(updateCurrentLocationKV\(env, params, ctx\)\)/);
  assert.match(liveLocationUpdate, /if \(didUpdateDO && clearHoldReason === "class_scan_ok" && ctx\)/);
});

test('ClassSession derives OUT from the bell and Teacher IN stays intentional', () => {
  assert.match(teacher, /LAST_SESSION_STATE\?\.default_out_since_iso/);
  assert.match(teacher, /period_start_no_in/);
  assert.match(teacher, /const canToggle = allowOutIn && codeIsPL && hasFirstIn && !blocked/);
  assert.match(teacher, /Submit Present\/Late\/Excused Late first, or have the student scan the classroom kiosk/);
  assert.match(teacher, /opt\.disabled = item\.disabled === true && !viewOnly/);
  assert.match(teacher, /function isAttendancePeriodEditable/);
});

test('Holds do not disable teacher physical observations', () => {
  assert.match(teacher, /function zoneBlocksOutIn\(_zone\)[\s\S]*return false/);
});

test('authoritative scanner projection has explicit no-op/test, rear entrance, lunch-denied hallway and bathroom self-heal contracts', () => {
  assert.match(locationCatalog, /function scanEventIsCampusEntrance_/);
  assert.match(locationCatalog, /rear entrance|rear_entrance/i);
  assert.match(scanHandler, /unconfigured_scan/);
  assert.match(scanHandler, /SCANNER NOT CONFIGURED/);
  assert.match(scanHandler, /test_scan/);
  assert.match(scanEvent, /auto_closed_previous_bathroom/);
  assert.match(scanEvent, /NOT ALLOWED — HALLWAY/);
  assert.match(scanHandler, /projectClassSessionFromScanEvidence_/);
});

test('Phone Pass separates sent-to-pickup from physical pickup and both are student evidence', () => {
  assert.match(phone, /action = sentByTeacher \? 'send_to_pickup' : 'pickup'/);
  assert.match(phone, /location = sentByTeacher \? 'Hallway' : PHONE_LOCATION/);
  assert.match(phone, /https:\/\/student-loc\/phone_pass/);
  assert.match(studentLocationPhonePass, /physicalSource = "phone_pass_pickup"/);
  assert.match(studentLocationPhonePass, /targetLabel = "Cellphone Locker"/);
  assert.match(phone, /projectPhoneAwayEvidence/);
  assert.match(teacher, /Send Student to Pickup Phone/);
  assert.match(teacher, /Send Student to Return Phone/);
});

test('Teacher Late preserves earlier real late scan evidence while teacher-only Late remains emulated', () => {
  assert.match(attendance, /preservePhysicalLate/);
  assert.match(attendance, /prev\?\.emulatedScan !== true/);
  assert.match(attendance, /computeEmulatedScanISO/);
});


test('LiveLocation has one chronological physical-evidence clock across scanners and staff observations', () => {
  assert.match(studentLocationRuntime, /function locationEvidenceTimestamp_/);
  assert.match(studentLocationRuntime, /location_evidence_at/);
  assert.match(studentLocationRuntime, /location_evidence_source/);
  assert.match(studentLocation, /superseded_by_at: currentEvidenceAt/);
  assert.match(studentLocationRuntime, /conservative migration barrier/);
});

test('Teacher Attendance keeps attendance scan time separate from ClassSession observation time', () => {
  assert.match(teacherSubmit, /ClassSession uses the actual staff[\s\S]{0,120}observation time instead/);
  assert.match(teacherSubmit, /observationISO: whenISO, attendanceScanISO: scanISO/);
  assert.match(teacherSubmit, /reason: "historical_attendance_only"/);
});

test('ClassSession toggle rule is enforced in the Durable Object and stale toggles are superseded', () => {
  assert.match(classSessionDO, /if \(!rec\.firstInISO\) return jsonResponse\(\{ ok: false, error: "no_first_in", osis \}, 409\)/);
  assert.match(classSessionDO, /return jsonResponse\(\{ ok: true, osis, superseded: true, isOut:/);
  assert.match(teacherClassSession, /const error = String\(data\?\.error \|\| "toggle_failed"\)/);
});

test('effective OUT-from-bell state is computed on the server and consumed by Teacher Attendance', () => {
  assert.match(classSessionClient, /function effectiveClassSessionOut_/);
  assert.match(classSessionClient, /source: "derived_period_start"/);
  assert.match(teacherClassSession, /data\.effective_default_out = effectiveClassSessionOut_/);
  assert.match(teacherClassSession, /data\.effective_out_by_osis\[osis\] = effectiveClassSessionOut_/);
  assert.match(teacher, /LAST_SESSION_STATE\?\.effective_out_by_osis\?\.\[key\]/);
  assert.match(teacher, /LAST_SESSION_STATE\?\.effective_default_out/);
  assert.match(teacherRead, /data\.effective_default_out = effectiveClassSessionOut\(null, defaultOutSinceISO\)/);
  assert.match(teacherRead, /data\.effective_out_by_osis\[osis\] = effectiveClassSessionOut\(rec, defaultOutSinceISO\)/);
  assert.match(teacherRead, /periodLocal\.toUpperCase\(\) === 'AFTER_SCHOOL'/);
});

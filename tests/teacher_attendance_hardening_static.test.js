const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..', '..');
const worker = fs.readFileSync(path.join(ROOT, 'cf-redcake/red-cake-77d5/src/worker-runtime.js'), 'utf8');
const scheduleTiming = fs.readFileSync(path.join(ROOT, 'cf-redcake/red-cake-77d5/src/services/schedule-timing.js'), 'utf8');
const meetingPreview = fs.readFileSync(path.join(ROOT, 'cf-redcake/red-cake-77d5/src/services/attendance-meeting-preview.js'), 'utf8');
const cron = fs.readFileSync(path.join(ROOT, 'cf-redcake/red-cake-77d5/src/services/attendance-snapshot-cron.js'), 'utf8');
const attendance = fs.readFileSync(path.join(ROOT, 'cf-redcake/red-cake-77d5/src/durable-objects/attendance.js'), 'utf8');
const teacherClassSession = fs.readFileSync(path.join(ROOT, 'cf-redcake/red-cake-77d5/src/routes/teacher-class-session.js'), 'utf8');
const teacherSubmit = fs.readFileSync(path.join(ROOT, 'cf-redcake/red-cake-77d5/src/routes/teacher-attendance-submit.js'), 'utf8');
const teacher = fs.readFileSync(path.join(ROOT, 'student-scanner/admin/teacher_attendance.js'), 'utf8');
const teacherRead = fs.readFileSync(path.join(ROOT, 'cf-redcake/red-cake-77d5/src/services/teacher-attendance-read.js'), 'utf8');
const gas = fs.readFileSync(path.join(ROOT, 'Google Apps Script/clasp-projects/ps-meeting-attendance/Code.js'), 'utf8');

test('passing time is modeled as Arrival Window, not two current periods', () => {
  assert.match(scheduleTiming, /function teacherAttendancePeriodPhase_/);
  assert.match(teacherSubmit, /attendancePhase === "arrival"/);
  assert.match(teacherSubmit, /isCurrentPeriodSubmit = attendancePhase === "active"/);
  assert.match(teacherSubmit, /isArrivalPeriodSubmit = attendancePhase === "arrival"/);
  assert.match(teacherRead, /arrival_period_local: arrivalPeriodLocal/);
  assert.match(teacher, /Arrival Open/);
});

test('Arrival Window permits positive early evidence but does not start OUT-from-bell early', () => {
  assert.match(teacherSubmit, /arrival_window_present_only/);
  assert.match(teacherSubmit, /isCurrentPeriodSubmit \|\| isArrivalPeriodSubmit/);
  assert.match(teacherRead, /phase === 'active' || phase === 'past'/);
  assert.match(teacherRead, /defaultOutSinceISO = phase === 'active' || phase === 'past'/);
  assert.match(scheduleTiming, /if \(ctx\?\.mode === "transition" && String\(ctx\.next\?\.id \?\? ""\) === id\) return "arrival"/);
  assert.match(teacherSubmit, /arrivalWindow: isArrivalPeriodSubmit/);
  assert.match(attendance, /preserveArrivalObservation/);
});

test('future periods are selectable for roster viewing but attendance controls remain read-only', () => {
  assert.match(teacherRead, /editable = phase !== 'future'/);
  assert.match(teacherRead, /disabled: false/);
  assert.match(teacherRead, /\[view only\]/);
  assert.match(teacher, /function isAttendancePeriodEditable/);
  assert.match(teacher, /opt\.disabled = item\.disabled === true && !viewOnly/);
  assert.match(teacher, /View only — attendance editing opens when the arrival window or period begins/);
  assert.match(teacher, /if \(!isAttendancePeriodEditable\(periodLocal\)\)/);
  assert.doesNotMatch(teacher, /safeSavedPeriod/);
  assert.doesNotMatch(teacher, /safeRemembered/);
});

test('Teacher Attendance submit validates authoritative class membership', () => {
  assert.match(meetingPreview, /function teacherAttendanceScheduledOsisSet_/);
  assert.match(teacherSubmit, /student_not_in_selected_roster/);
  assert.match(teacherSubmit, /advisorLabel/);
  assert.match(worker, /getSupervisedLunchAssignmentsForTeacher_/);
  assert.match(teacher, /advisor: selectedAdvisorLabelForApi\(periodLocal\)/);
});

test('advisor UI labels resolve to physical attendance buckets for reads and writes', () => {
  assert.match(teacherRead, /function buildAdvisorUiMaps/);
  assert.match(teacherRead, /advisor_to_room: advisorMaps\.advisor_to_room/);
  assert.match(teacher, /TEACHER_OPTS_CACHE\?\.advisor_to_room/);
  assert.match(teacher, /function selectedAdvisorLabelForApi/);
  assert.match(teacher, /const advisor = selectedAdvisorLabelForApi\(period\)/);
  assert.match(meetingPreview, /const physicalRoom = String\(classesMem\?\.classes/);
  assert.match(meetingPreview, /matchedPhysicalRoom/);
  assert.match(teacherRead, /legacyRoom = advisorLabel/);
  assert.match(teacherRead, /attendanceRows\.push\(\.\.\.legacyQuery\.rows\)/);
});

test('Teacher ClassSession toggle is server-gated with safe post-bell IN-only closeout', () => {
  assert.match(teacherClassSession, /class_session_toggle_today_only/);
  assert.match(teacherClassSession, /TEACHER_CLASS_SESSION_CLOSEOUT_GRACE_MIN = 10/);
  assert.match(teacherClassSession, /teacherClassSessionTogglePolicy_/);
  assert.match(teacherClassSession, /historicalCloseout \? "https:\/\/do\/set" : "https:\/\/do\/toggle"/);
  assert.match(teacherClassSession, /isOut: false/);
  assert.match(teacherClassSession, /if \(!togglePolicy\.historicalCloseout\)/);
  assert.match(teacherClassSession, /class_session_toggle_not_open/);
  assert.match(teacherClassSession, /student_not_in_selected_roster/);
  assert.match(teacher, /classSessionToggleErrorMessage_/);
  assert.match(teacher, /Saving…/);
  assert.match(teacher, /Out\/In change failed/);
});

test('table and organizer consume the same effective ClassSession projection', () => {
  assert.match(teacher, /function getSessionOutRec/);
  assert.match(teacher, /const effectiveOut = getSessionOutRec\(r\.osis\)/);
  assert.match(teacher, /applyToggleResultToSessionState/);
  assert.match(teacher, /effective_out_by_osis/);
});

test('partial Teacher Attendance failures remain staged in the browser', () => {
  assert.match(teacherSubmit, /const rowResults = \[\]/);
  assert.match(teacherSubmit, /applied_osis:/);
  assert.match(teacherSubmit, /failed_osis:/);
  assert.match(teacher, /Only successful rows are cleared/);
  assert.match(teacher, /remainingOverrides/);
});

test('failed final GAS batches have an automatic durable-snapshot retry path', () => {
  assert.match(cron, /doneVal !== "done_gas_failed"/);
  assert.match(cron, /source: "cron_final_retry"/);
  assert.match(cron, /requestId: `final:\$\{date\}:\$\{periodLocal\}`/);
  assert.doesNotMatch(teacherSubmit, /endDoneState === "done_gas_failed" \|\|\s*endDoneState === "empty"/);
});

test('GAS dedupe records completion only after durable acceptance', () => {
  assert.match(gas, /WORKER_PUSH_RECEIPTS_PROP/);
  assert.match(gas, /getWorkerPushReceipt_/);
  assert.match(gas, /rememberWorkerPushReceipt_/);
  assert.doesNotMatch(gas, /cache\.put\(k, '1', 120\)/);
  const writePos = gas.indexOf('const wrote = upsertWorkerRowsIntoScansToday_(rows)');
  const rememberPos = gas.lastIndexOf('rememberWorkerPushReceipt_(requestId, result)');
  assert.ok(writePos >= 0 && rememberPos > writePos, 'receipt must be stored after Scans_Today acceptance');
});

test('Teacher Attendance wording reflects queued PowerSchool work', () => {
  assert.match(teacher, /PowerSchool update queued/);
  assert.match(teacher, /PowerSchool queue handoff failed/);
  assert.doesNotMatch(teacher, /Saved\. Updates sent \(delta only\)\./);
});

test('teacher attendance telemetry counts numeric row errors correctly', () => {
  assert.match(teacherSubmit, /row_error_count: rowErrors,/);
  assert.doesNotMatch(teacherSubmit, /row_error_count: rowErrors\.length/);
});

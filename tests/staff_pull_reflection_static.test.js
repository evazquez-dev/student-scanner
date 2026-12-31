const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..', '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

const worker = read('cf-redcake/red-cake-77d5/src/worker.js');
const index = read('cf-redcake/red-cake-77d5/src/index.js');
const attendanceCodePolicy = read('cf-redcake/red-cake-77d5/src/services/attendance-code-policy.js');
const attendanceDOClient = read('cf-redcake/red-cake-77d5/src/services/attendance-do-client.js');
const physicalSchedule = read('cf-redcake/red-cake-77d5/src/services/physical-schedule.js');
const transitions = read('cf-redcake/red-cake-77d5/src/services/scheduled-location-transitions.js');
const holdPolicy = read('cf-redcake/red-cake-77d5/src/services/student-hold-policy.js');
const meetingPreview = read('cf-redcake/red-cake-77d5/src/services/attendance-meeting-preview.js');
const studentLocation = read('cf-redcake/red-cake-77d5/src/durable-objects/student-location.js');
const classSessionDO = read('cf-redcake/red-cake-77d5/src/durable-objects/class-session.js');
const classSessionClient = read('cf-redcake/red-cake-77d5/src/services/class-session-client.js');
const staffPullDO = read('cf-redcake/red-cake-77d5/src/durable-objects/student-location-staff-pull.js');
const reflectionHoldDO = read('cf-redcake/red-cake-77d5/src/durable-objects/student-location-reflection-hold.js');
const staffPullRoute = read('cf-redcake/red-cake-77d5/src/routes/staff-pull.js');
const reflectionService = read('cf-redcake/red-cake-77d5/src/services/reflection-hold.js');
const reflectionRoute = read('cf-redcake/red-cake-77d5/src/routes/reflection-hold.js');
const teacherRead = read('cf-redcake/red-cake-77d5/src/services/teacher-attendance-read.js');
const staffPullUi = read('student-scanner/admin/staff_pull.js');

function between(src, start, end) {
  const a = src.indexOf(start);
  assert.notEqual(a, -1, `missing start marker: ${start}`);
  const b = src.indexOf(end, a + start.length);
  assert.notEqual(b, -1, `missing end marker: ${end}`);
  return src.slice(a, b);
}

test('Staff Pull mutations are atomic obligations rather than generic location overwrites', () => {
  const doBlock = between(studentLocation, 'if (path === "/staff_pull")', 'if (path === "/reflection_hold")');
  assert.match(doBlock, /if \(req\.method !== "POST"\) return new Response\("Method not allowed", \{ status: 405 \}\)/);
  assert.match(doBlock, /return handleStudentLocationStaffPull\(this, req, studentLocationStaffPullDeps\)/);
  assert.match(staffPullDO, /held_date: date/);
  assert.match(staffPullDO, /staff_pull_intervals/);
  assert.match(staffPullDO, /already_held/);
  assert.match(staffPullDO, /not_holder/);
  assert.doesNotMatch(staffPullDO, /next\.zone\s*=/);
  assert.doesNotMatch(staffPullDO, /next\.loc\s*=/);

  const dispatch = between(index, 'const denied = await enforceAccessPolicyForRoute(req, env, ctx);', 'return baseWorker.fetch(req, env, ctx);');
  assert.match(dispatch, /if \(denied\) return denied;[\s\S]*?if \(isStaffPullPath\(path\) && req\.method !== 'OPTIONS'\) \{[^}]*return dispatchStaffPullRequest\(path, req, prepared\.env, ctx, staffPullRouteDeps\)/);
  const viewAsGate = index.indexOf('const previewDenied = await enforceViewAsRequest(req, env, ctx);');
  assert.ok(viewAsGate >= 0 && viewAsGate < index.indexOf(dispatch));
  assert.match(staffPullRoute, /\["\/admin\/staff_pull\/pull", \{ method: "POST", handle: handleStaffPull \}\]/);
  assert.match(staffPullRoute, /\["\/admin\/staff_pull\/release", \{ method: "POST", handle: handleStaffPullRelease \}\]/);
  assert.match(staffPullRoute, /return route\.handle\(req, env, ctx, who, deps\)/);

  const releaseStart = 'export async function handleStaffPullRelease(';
  const pull = between(staffPullRoute, 'export async function handleStaffPull(', releaseStart);
  const release = staffPullRoute.slice(staffPullRoute.indexOf(releaseStart));
  for (const handler of [pull, release]) {
    assert.match(handler, /applyStaffPullObligation_\(/);
    assert.match(handler, /classSessionStaffPullEvent_\(/);
    assert.doesNotMatch(handler, /sendLocationToDO\(env, state\)/);
    assert.doesNotMatch(handler, /classSessionGetRecord_/);
  }
});

test('Staff Pull schedule context uses authoritative dynamic Supervised Lunch room resolution', () => {
  const sched = between(physicalSchedule, 'async function computeNowNextScheduleForOsis(', 'function to12Clock(');
  assert.match(sched, /loadSupervisedLunchAssignments/);
  assert.match(sched, /effectivePhysicalScheduleSlotForOsis_/);
  assert.doesNotMatch(sched, /resolvedScheduleSlotForOsis_\(osis, pid/);
});

test('Staff Pull release grace is time-bounded and cannot repair a tardy from before the pull', () => {
  const grace = between(attendanceCodePolicy, 'function staffReleaseGraceMatchesClass_', 'return { staffReleaseGraceApplies_, staffReleaseGraceMatchesClass_ }');
  assert.match(grace, /staff_release_late_grace_until/);
  assert.match(grace, /atMs > untilMs/);

  const repair = between(attendanceDOClient, 'async function maybeExcuseLateAfterStaffRelease_', 'async function resolveSubmittedAttendanceCode_');
  assert.match(repair, /pullStartISO/);
  assert.match(repair, /late_predates_staff_pull/);
  assert.match(repair, /lateEvidenceMs < pullStartMs - 2e3/);
  assert.match(repair, /preserveScan: true/);
});

test('Staff Pull history persists after release and uses configured cutoff for full-period evidence', () => {
  const evidence = between(meetingPreview, 'function staffPullPeriodEvidence_', 'async function teacherAttendanceScheduledOsisSet_');
  assert.match(evidence, /liveRec\?\.staff_pull_intervals/);
  assert.match(evidence, /live_staff_pull_interval/);
  assert.match(evidence, /staff_pull_cutoff_to_period_end/);
  assert.match(evidence, /staff_pull_partial_period/);
  assert.match(evidence, /lateGraceMinutes/);
});

test('Arrival Window Staff Pull never mutates OUT before the bell but derives OUT when the period becomes active', () => {
  const endpoint = between(classSessionDO, 'if (path === "/staff_pull_event"', 'if (path === "/physical_evidence"');
  assert.match(endpoint, /phase !== "transition"/);
  assert.match(endpoint, /clippedStartISO/);
  assert.match(endpoint, /rec\.staffPullIntervals\.splice\(openIndex, 1\)/);

  const effective = between(classSessionClient, 'function effectiveClassSessionOut_', 'export function createClassSessionClient');
  const modular = between(teacherRead, 'function effectiveClassSessionOut(', 'export async function loadTeacherAttendanceModeInfo');
  for (const block of [effective, modular]) {
    assert.match(block, /staffPullIntervals/);
    assert.match(block, /staff_pull_interval/);
    assert.match(block, /if \(defaultSince\)/);
  }
});

test('Reflection Hold uses an atomic obligation endpoint and fails closed when state is unavailable', () => {
  assert.match(reflectionService, /https:\/\/student-loc\/reflection_hold/);
  assert.doesNotMatch(reflectionService, /https:\/\/student-loc\/update/);
  assert.match(reflectionService, /student_location_all_http_/);
  assert.match(reflectionService, /reflection_hold_do_http_/);
  assert.match(reflectionRoute, /reflection_hold_state_unavailable/);
});

test('Reflection Hold ownership is independent of physical state date and physical evidence', () => {
  const options = between(reflectionService, 'export async function buildReflectionHoldOptions', 'export async function previewReflectionHold');
  assert.doesNotMatch(options, /String\(state\.date \|\| ''\) !== date/);

  assert.match(reflectionHoldDO, /after_school_reflection_hold_active/);
  assert.match(reflectionHoldDO, /already_held/);
  assert.match(reflectionHoldDO, /not_owned_by_current_user/);
  assert.doesNotMatch(reflectionHoldDO, /^\s*updated_at:\s*whenISO/m);
});

test('after-school baseline reset respects Staff Pull, Reflection Hold, Regents Prep, and Late Arrival obligations', () => {
  const reset = between(transitions, 'async function maybeAfterSchoolOffCampusReset', 'return { flushClassLocationsToHallway, maybeAfterSchoolOffCampusReset };');
  const activeHold = between(holdPolicy, 'function activeHoldInfo_(state, date)', 'function isReflectionHoldState_');
  assert.match(reset, /activeHoldInfo_\(cur, dateISO\)/);
  assert.match(activeHold, /held_date/);
  assert.match(activeHold, /held_by_email/);
  assert.match(reset, /afterSchoolExitHoldFor_/);
  assert.ok(reset.indexOf('afterSchoolExitHoldFor_') > reset.indexOf('if (cur && cur.date === dateISO)'));
});

test('Staff Pull UI separates physical evidence freshness from obligation ownership', () => {
  assert.match(staffPullUi, /function physicalEvidenceISO/);
  assert.match(staffPullUi, /location_evidence_at/);
  assert.match(staffPullUi, /function isStaffHoldToday/);
  assert.match(staffPullUi, /No confirmed physical-location evidence today/);
  assert.match(staffPullUi, /Hold ownership is independent from the physical-evidence clock/);
});


test('newer expected-room physical evidence outranks an otherwise open Staff Pull in effective ClassSession', () => {
  const effective = between(classSessionClient, 'function effectiveClassSessionOut_', 'export function createClassSessionClient');
  const modular = between(teacherRead, 'function effectiveClassSessionOut(', 'export async function loadTeacherAttendanceModeInfo');
  for (const block of [effective, modular]) {
    assert.match(block, /lastExpectedPhysicalEvidenceISO/);
    assert.match(block, /requested_at_iso/);
    assert.match(block, /physicalReturnAfterPull/);
  }

  const classSession = between(classSessionDO, 'if (path === "/scan_event" && req.method === "POST")', 'if (path === "/mark_first_in"');
  assert.match(classSession, /lastExpectedPhysicalEvidenceISO = whenISO/);
});

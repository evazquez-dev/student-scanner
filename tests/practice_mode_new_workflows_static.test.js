const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..', '..');
const worker = fs.readFileSync(path.join(root, 'cf-redcake/red-cake-77d5/src/routes/after-school-room-attendance.js'), 'utf8');
const studentLocationRuntime = fs.readFileSync(path.join(root, 'cf-redcake/red-cake-77d5/src/services/student-location-runtime.js'), 'utf8');
const workerRequest = fs.readFileSync(path.join(root, 'cf-redcake/red-cake-77d5/src/services/worker-request.js'), 'utf8');
const practiceMode = fs.readFileSync(path.join(root, 'cf-redcake/red-cake-77d5/src/services/practice-mode.js'), 'utf8');
const scanLog = fs.readFileSync(path.join(root, 'cf-redcake/red-cake-77d5/src/services/scan-log.js'), 'utf8');
const classSessionDO = fs.readFileSync(path.join(root, 'cf-redcake/red-cake-77d5/src/durable-objects/class-session.js'), 'utf8');
const staffPullDO = fs.readFileSync(path.join(root, 'cf-redcake/red-cake-77d5/src/durable-objects/student-location-staff-pull.js'), 'utf8');
const staffPullRoute = fs.readFileSync(path.join(root, 'cf-redcake/red-cake-77d5/src/routes/staff-pull.js'), 'utf8');
const afterSchoolRoomAttendance = fs.readFileSync(path.join(root, 'cf-redcake/red-cake-77d5/src/routes/after-school-room-attendance.js'), 'utf8');
const index = fs.readFileSync(path.join(root, 'cf-redcake/red-cake-77d5/src/index.js'), 'utf8');
const teacherTraces = fs.readFileSync(path.join(root, 'cf-redcake/red-cake-77d5/src/services/teacher-attendance-traces.js'), 'utf8');
const diagnostics = fs.readFileSync(path.join(root, 'cf-redcake/red-cake-77d5/src/routes/attendance-diagnostics.js'), 'utf8');
const incidents = fs.readFileSync(path.join(root, 'cf-redcake/red-cake-77d5/src/routes/incidents.js'), 'utf8');
const dow = fs.readFileSync(path.join(root, 'cf-redcake/red-cake-77d5/src/services/dreamer-of-week.js'), 'utf8');
const phonePassRoute = fs.readFileSync(path.join(root, 'cf-redcake/red-cake-77d5/src/routes/phone-pass.js'), 'utf8');
const phonePass = fs.readFileSync(path.join(root, 'cf-redcake/red-cake-77d5/src/services/phone-pass.js'), 'utf8');
const reflectionRoute = fs.readFileSync(path.join(root, 'cf-redcake/red-cake-77d5/src/routes/reflection-hold.js'), 'utf8');
const reflection = fs.readFileSync(path.join(root, 'cf-redcake/red-cake-77d5/src/services/reflection-hold.js'), 'utf8');
const reflectionHoldDO = fs.readFileSync(path.join(root, 'cf-redcake/red-cake-77d5/src/durable-objects/student-location-reflection-hold.js'), 'utf8');

// Shared operational state must be date/mode scoped. New movement workflows
// depend on these helpers, so this is the central isolation boundary.
assert.match(practiceMode, /function operationalDoName_\(env, liveName, date = ""\)/);
assert.match(practiceMode, /function operationalKvKey_\(env, liveKey, date = ""\)/);
assert.match(studentLocationRuntime, /async function sendLocationToDO\(env, state\)/);
assert.match(studentLocationRuntime, /env\.STUDENT_LOC\.idFromName\(operationalDoName_\(env, "GLOBAL"\)\)/);
assert.match(studentLocationRuntime, /async function _getLiveLocationsFromDO\(env\)/);
assert.match(scanLog, /async function enqueueLogRow\(env, ctx, row\)/);
assert.match(scanLog, /env\.LOG_BUFFER\.idFromName\(operationalDoName_\(env, `LOG:\$\{dateKey\}`, dateKey\)\)/);

// Dreamer of the Week is now modular. Its operational selections, cycles,
// history, archives, and audits must all use the same Practice namespace.
assert.match(index, /handleDreamerOfWeekRequest/);
assert.match(index, /path\.startsWith\('\/admin\/dow\/'\)/);
assert.match(dow, /const PRACTICE_KV_PREFIX = 'practice:v1:'/);
assert.match(dow, /const PRACTICE_KV_TTL_SEC = 36 \* 60 \* 60/);
assert.match(dow, /return `\$\{PRACTICE_KV_PREFIX\}\$\{date\}:\$\{key\}`/);
assert.match(dow, /dowOperationalKey\(modeInfo, `\$\{DOW_CYCLE_KEY_PREFIX\}\$\{band\}`\)/);
assert.match(dow, /dowOperationalKey\(modeInfo, `\$\{DOW_SELECTION_KEY_PREFIX\}\$\{band\}:\$\{cycleId\}:`\)/);
assert.match(dow, /dowOperationalKey\(modeInfo, DOW_HISTORY_COUNTS_KEY\)/);
assert.match(dow, /dowOperationalKey\(modeInfo, `\$\{DOW_ARCHIVE_KEY_PREFIX\}\$\{band\}:\$\{cycle\.cycle_id\}`\)/);
assert.match(dow, /fail_closed: true/);

// Reflection Hold is modular and uses mode-scoped StudentLocation state for create/update/release.
for (const route of ['confirm', 'update', 'release']) {
  assert.match(reflectionRoute, new RegExp(`'/admin/reflection_hold/${route}'`));
}
assert.match(reflection, /action: 'update'/);
assert.match(reflection, /action: mode/);
assert.match(reflectionHoldDO, /obligation_source: action === "confirm" \? "after_school_reflection_hold" : "after_school_reflection_hold_update"/);
assert.match(reflectionHoldDO, /obligation_source: action === "cancel" \? "after_school_reflection_hold_cancel" : "after_school_reflection_hold_release"/);

// After-school manual movement reuses the mode-scoped location and log stack.
assert.match(worker, /path === "\/admin\/after_school\/toggle"/);
assert.match(afterSchoolRoomAttendance, /await updateCurrentLocationKV\(env, params, ctx\)/);
assert.match(afterSchoolRoomAttendance, /source: "teacher_attendance"/);

// Staff Pull uses the same mode-scoped StudentLocation/ClassSession/log stack.
assert.match(workerRequest, /async function prepareWorkerRequest\(req, env, path\) \{[\s\S]*?const systemModeInfo = await getSystemMode_\(env\);\s*return \{ env: modeAwareEnv_\(env, systemModeInfo\), systemModeInfo \};/);
assert.match(index, /const prepared = await prepareWorkerRequest\(req, env, path\);\s*if \(prepared instanceof Response\) return prepared;\s*return dispatchStaffPullRequest\(path, req, prepared\.env, ctx, staffPullRouteDeps\);/);
for (const route of ['pull', 'release']) {
  assert.ok(staffPullRoute.includes(`["/admin/staff_pull/${route}", { method: "POST",`));
}
assert.match(staffPullDO, /source: "staff_pull"/);
assert.match(staffPullDO, /row\.release_source = "staff_release"/);
assert.match(staffPullDO, /obligation_source: "staff_release"/);
assert.match(classSessionDO, /open\.release_reason = "staff_release"/);

// Phone Pass is modular; state, logs, audits and notifications remain Practice-scoped.
for (const route of ['grant', 'send_to_return', 'return']) {
  assert.match(phonePassRoute, new RegExp(`'/admin/phone_pass/${route}'`));
}
assert.match(phonePass, /action = sentByTeacher \? 'send_to_pickup' : 'pickup'/);
assert.match(phonePass, /source = sentByTeacher \? 'phone_pass_send_to_pickup' : \(freePass \? 'phone_free_pass_pickup' : 'phone_pass_pickup'\)/);
assert.match(phonePass, /allowed = sentByTeacher \? 'phone_pickup_requested' : \(freePass \? 'phone_free_pass_used' : 'phone_out'\)/);
assert.match(phonePass, /'phone_pass_send_to_return'/);
assert.match(phonePass, /'phone_pass_return'/);
assert.match(phonePass, /studentViewOperationalDoName\(modeInfo, 'GLOBAL'\)/);
assert.match(phonePass, /studentViewOperationalDoName\(modeInfo, `LOG:\$\{date\}`/);
assert.match(phonePass, /reason: 'practice_mode'/);
assert.match(phonePassRoute, /!modeInfo\?\.practice/);

// Operational notifications are simulated in Practice Mode rather than sent.
assert.match(incidents, /if \(practice\) \{\s*deanNotification = \{ ok: true, simulated: true,[^}]*reason: 'practice_mode' \}/);

// The trace writer scopes Practice writes via operationalKvKey_. The
// Practice reader must list that same namespace.
assert.match(teacherTraces, /const key = operationalKvKey_\(env, teacherTraceLookupKey_\(date, submissionId, getNYCDate\), date\)/);
assert.match(index, /handleAttendanceDiagnosticsRequest/);
assert.match(index, /path === '\/admin\/teacher_att_trace_lookup'/);
assert.match(diagnostics, /const PRACTICE_KV_PREFIX = 'practice:v1:'/);
assert.match(diagnostics, /return `\$\{PRACTICE_KV_PREFIX\}\$\{d\}:TA_TRACE:\$\{d\}:`/);
assert.match(diagnostics, /if \(!practice\) return baseWorker\.fetch\(req, env, ctx\)/);
assert.match(diagnostics, /mode: 'practice',[\s\S]{0,100}practice: true,[\s\S]{0,100}fail_closed: true/);
assert.match(diagnostics, /history_scope: 'practice_only'/);

// Visitor Management remains the one intentional live operational exception.
assert.match(index, /const handleVisitorDevice = isVisitorKiosk \? handleVisitorKioskRoute_ : handleVisitorPrintAgentRoute_;\s*return handleVisitorDevice\(req, liveModeEnv_\(prepared\.env\), ctx, path\)/);
assert.match(index, /if \(path\.startsWith\('\/admin\/visitor\/'\) && req\.method !== 'OPTIONS'\) \{[^}]*return handleVisitorAdminRoute_\(req, liveModeEnv_\(prepared\.env\), ctx, path\);\s*\}/);

console.log('practice_mode_new_workflows_static.test.js: PASS');

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..', '..');
const attendanceConfig = fs.readFileSync(path.join(root, 'cf-redcake', 'red-cake-77d5', 'src', 'services', 'attendance-config.js'), 'utf8');
const scanLog = fs.readFileSync(path.join(root, 'cf-redcake', 'red-cake-77d5', 'src', 'services', 'scan-log.js'), 'utf8');
const handler = fs.readFileSync(path.join(root, 'cf-redcake', 'red-cake-77d5', 'src', 'routes', 'authoritative-scan-event.js'), 'utf8');
const classSessionDO = fs.readFileSync(path.join(root, 'cf-redcake', 'red-cake-77d5', 'src', 'durable-objects', 'class-session.js'), 'utf8');
const classSessionClient = fs.readFileSync(path.join(root, 'cf-redcake', 'red-cake-77d5', 'src', 'services', 'class-session-client.js'), 'utf8');
const html = fs.readFileSync(path.join(root, 'student-scanner', 'index.html'), 'utf8');

function between(src, start, end) {
  const a = src.indexOf(start);
  assert.notEqual(a, -1, `missing start marker: ${start}`);
  const b = src.indexOf(end, a + start.length);
  assert.notEqual(b, -1, `missing end marker: ${end}`);
  return src.slice(a, b);
}

test('attendance config is cached in-isolate and late-minute lookup reuses it', () => {
  assert.match(attendanceConfig, /ATT_CFG_CACHE_TTL_MS = 15e3/);
  const cfg = between(attendanceConfig, 'async function getAttendanceCfg(env, kv)', 'async function getLateMinutes');
  assert.match(cfg, /cache\.value/);
  assert.match(cfg, /now - cache\.ts < ATT_CFG_CACHE_TTL_MS/);
  assert.match(cfg, /cache = \{ ts: now, value \}/);

  const late = between(attendanceConfig, 'async function getLateMinutes(env, kv)', 'async function handleAttendanceConfigRequest');
  assert.match(late, /await getAttendanceCfg\(env, kv\)/);
  assert.doesNotMatch(late, /kv\.get\(ATT_CFG_KEY/);
});

test('common kiosk scans use lazy LiveLocation reads instead of a mandatory global DO GET', () => {
  assert.match(handler, /const ensureLive = async \(\) =>/);
  assert.doesNotMatch(handler, /let live = null;\s*try \{ live = await getStudentLocState_/);
  assert.match(handler, /normalizeSeniorOutInState\(await ensureLive\(\), date\)/);
  assert.match(handler, /normalizeGymOutInState\(await ensureLive\(\), date\)/);
  assert.match(handler, /computeSuperLunchGateAccess_\(osis, cls, await ensureLive\(\), date\)/);
  // Scheduled sessions merge an overlay while keeping the original lazy live read.
  const standardExit = /afterSchoolExitHoldFor_\(rec,\s*await ensureLive\(\),\s*date/;
  const unifiedExit = /afterSchoolExitHoldFor_\(rec,\s*\{\s*\.\.\.\(await ensureLive\(\)\s*\|\|\s*\{\}\),\s*\.\.\.\(sessionHoldOverlay\s*\|\|\s*\{\}\)\s*\},\s*date/;
  assert.ok(standardExit.test(handler) || unifiedExit.test(handler),
    'After-school exit gate must preserve the lazy ensureLive() read');
  if (unifiedExit.test(handler)) {
    // New scheduled holds must fail closed if their DB/activation step fails.
    assert.match(handler, /student_sessions_exit_lookup_failed/);
    assert.match(handler, /student_sessions_hold_activation_failed/);
  }
});

test('authoritative class scans do not re-read/rewrite ClassSession and post-state work runs in parallel', () => {
  assert.match(handler, /classSessionAlreadyAuthoritative/);
  // EAGLENEST_ATTENDANCE_AFTER_SCAN_BATCH3_YESNO_V3: first physical check-in is a ClassSession-owned action.
  assert.match(handler, /"class_first", "class_repeat", "class_back", "class_physical_checkin", "class_out", "class_cancelled", "class_superseded"/);
  // EAGLENEST_EARLY_DISMISSAL_FRONT_ENTRANCE_GUARD_V1: a preserved departure scan
  // must not project a phantom ClassSession location change.
  // EAGLENEST_OFFICES_PHASE1_3: retain both protections, not a weaker substring match.
  assert.match(handler, /if \(!classSessionAlreadyAuthoritative && actionResult\?\.action !== "early_dismissal_scan_preserved" && \(!isOfficeScanner \|\| actionResult\?\.state_applied === true\)\)/);
  assert.match(handler, /markClassSession: false/);
  assert.match(handler, /Promise\.all\(\[projectionTask, attendanceTask, logTask\]\)/);
});

test('confirmed logging keeps durable acknowledgement on the critical path but defers enrichment to LogBuffer flush', () => {
  const enqueue = between(scanLog, 'async function enqueueLogRowConfirmed_', 'return { enrichLogPayload_');
  assert.match(enqueue, /deferEnrichment = false/);
  assert.match(enqueue, /if \(!deferEnrichment \|\| isPracticeMode_\(env\)\)/);

  const logDo = fs.readFileSync(path.join(root, 'cf-redcake', 'red-cake-77d5', 'src', 'durable-objects', 'log-buffer.js'), 'utf8');
  assert.match(logDo, /const preparedRows = \[\]/);
  assert.match(logDo, /await enrichLogPayload_\(this\.env, prepared\)/);

  assert.match(handler, /\{ deferEnrichment: true \}/);
});

test('Worker and kiosk expose performance timings without adding a per-scan telemetry request', () => {
  assert.match(handler, /student_location_ms/);
  assert.match(handler, /class_session_ms/);
  assert.match(handler, /attendance_ms/);
  assert.match(handler, /log_enqueue_ms/);
  assert.match(handler, /worker_total_ms/);
  assert.match(handler, /performance: \{ \.\.\.perf \}/);

  const api = between(html, 'async function apiScanEvent(event)', 'let __SCAN_QUEUE_FLUSHING');
  assert.match(api, /client_round_trip_ms/);
  assert.match(api, /recordScanPerformance_/);
  assert.doesNotMatch(api, /action:\s*['"]fidelity['"]/);

  assert.match(html, /scan_rtt_p50_ms/);
  assert.match(html, /scan_rtt_p95_ms/);
  assert.match(html, /worker_p95_ms/);
  assert.match(html, /\.\.\.scanPerfHeartbeatMeta_\(\)/);
});


test('non-class physical projection uses one ClassSession physical_evidence call instead of read then set', () => {
  const projection = between(classSessionClient, 'async function projectClassSessionFromScanEvidence_', 'return {\n    classSessionDOFor,');
  assert.match(projection, /classSessionApplyPhysicalEvidence_/);
  assert.doesNotMatch(projection, /classSessionGetRecord_/);
  assert.doesNotMatch(projection, /classSessionMarkFirstIn/);
  assert.doesNotMatch(projection, /classSessionSetOutIn/);

  const doBlock = between(classSessionDO, 'if (path === "/physical_evidence"', 'if (path === "/set"');
  assert.match(doBlock, /defaultOutSinceISO/);
  assert.match(doBlock, /awayRequiresFirstIn/);
  assert.match(doBlock, /first_in_improved/);
});

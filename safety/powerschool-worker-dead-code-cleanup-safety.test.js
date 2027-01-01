const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..', '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

const worker = read('cf-redcake/red-cake-77d5/src/worker-runtime.js');
const dispatch = read('cf-redcake/red-cake-77d5/src/routes/compatibility.js');
const maintenance = read('cf-redcake/red-cake-77d5/src/services/worker-maintenance.js');
const attendanceAdmin = read('cf-redcake/red-cake-77d5/src/routes/attendance-admin.js');
const meetingPreview = read('cf-redcake/red-cake-77d5/src/services/attendance-meeting-preview.js');
const cron = read('cf-redcake/red-cake-77d5/src/services/attendance-snapshot-cron.js');
const delivery = read('cf-redcake/red-cake-77d5/src/services/powerschool-attendance-delivery.js');
const index = read('cf-redcake/red-cake-77d5/src/index.js');
const wrangler = read('cf-redcake/red-cake-77d5/wrangler.jsonc');

test('abandoned Worker-side PowerSchool meeting sender scaffolding stays removed', () => {
  assert.doesNotMatch(worker, /\bMeetingSentDO\b/);
  assert.doesNotMatch(index, /\bMeetingSentDO\b/);
  assert.doesNotMatch(worker, /\benv\.PS_CLIENT_ID\b/);
  assert.doesNotMatch(worker, /\benv\.PS_CLIENT_SECRET\b/);
  assert.doesNotMatch(worker, /\benv\.PS_YEAR_ID\b/);
  assert.doesNotMatch(worker, /\benv\.PS_QNAME_MEETING_EXISTING\b/);

  for (const key of [
    'PS_BASE_URL',
    'PS_CLIENT_ID',
    'PS_SCHOOL_ID',
    'PS_YEAR_ID',
    'PS_PROGRAM_ID',
    'PS_ATT_MODE_CODE',
    'PS_PQ_PAGE_SIZE',
    'PS_QNAME_MEETING_EXISTING'
  ]) {
    assert.doesNotMatch(wrangler, new RegExp(`"${key}"\\s*:`));
  }
  assert.doesNotMatch(wrangler, /"binding"\s*:\s*"MEETING_STATE"/);
});

test('working Meeting Attendance GAS bridge and attendance computation stay intact', () => {
  assert.match(delivery, /async function pushFinalToGAS\b/);
  assert.match(delivery, /\benv\.WORKER_PUSH_URL\b/);
  assert.match(delivery, /\benv\.WORKER_PUSH_SECRET\b/);
  assert.match(worker, /const pushFinalToGAS = createPowerSchoolAttendanceDelivery\(/);
  assert.doesNotMatch(worker, /function (?:buildGasRowsFromPreview|chunkRowsForGasPush_|pushFinalToGAS)\b/);
  assert.match(wrangler, /"WORKER_PUSH_URL"\s*:/);
  assert.match(dispatch, /path === "\/admin\/meeting\/preview"/);
  assert.match(attendanceAdmin, /path === "\/admin\/attendance\/final_export"/);
  assert.match(cron, /async function runAttendanceSnapshotCron\b/);
  assert.match(maintenance, /ctx\.waitUntil\(runAttendanceSnapshotCron\(env\)\)/);
  assert.match(meetingPreview, /function computeMeetingPreview\b/);
  assert.match(dispatch, /if \(path === "\/internal\/contact-cache\/push"\) \{\s+return await handleContactCachePush\(req, env, "shard"\)/);
});

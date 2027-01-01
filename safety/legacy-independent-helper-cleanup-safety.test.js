const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..', '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const fidelityEvents = read('cf-redcake/red-cake-77d5/src/services/fidelity-events.js');
const worker = read('cf-redcake/red-cake-77d5/src/worker-runtime.js');
const attendanceAdmin = read('cf-redcake/red-cake-77d5/src/routes/attendance-admin.js');
const scheduleTiming = read('cf-redcake/red-cake-77d5/src/services/schedule-timing.js');
const delivery = read('cf-redcake/red-cake-77d5/src/services/powerschool-attendance-delivery.js');
const meetingPreview = read('cf-redcake/red-cake-77d5/src/services/attendance-meeting-preview.js');
const adminSessionService = read('cf-redcake/red-cake-77d5/src/services/admin-session.js');
const accessService = read('cf-redcake/red-cake-77d5/src/services/access-management.js');
const academicService = read('cf-redcake/red-cake-77d5/src/services/academic-roster.js');
const dowService = read('cf-redcake/red-cake-77d5/src/services/dreamer-of-week.js');
const reflectionService = read('cf-redcake/red-cake-77d5/src/services/reflection-hold.js');
const afterSchoolService = read('cf-redcake/red-cake-77d5/src/services/after-school-monitor.js');
const lunchService = read('cf-redcake/red-cake-77d5/src/services/supervised-lunch.js');

const REMOVED_HELPERS = [
  'supervisedLunchLastSetKey',
  'saveSupervisedLunchAssignments',
  'getSupervisedLunchLastSet_',
  'putSupervisedLunchLastSet_',
  'supervisedLunchEligibleStudentsForPeriod_',
  'afterSchoolMonitorHoldList_',
  'afterSchoolMonitorRow_',
  'reflectionHoldLocationOptions_',
  'resolveReflectionHoldRoom_',
  'reflectionHoldRosterRows_',
  'loadPhonePassGrantAllowlist_',
  'canGrantPhonePass_',
  'compileAndSaveAcademicRoster_',
  'rebuildAcademicRosterFromStoredSource_',
  'dowNormalizeBand_',
  'dowBandForGrade_',
  'dowBandLabel_',
  'dowCycleKey_',
  'dowSelectionPrefix_',
  'dowSelectionKey_',
  'listKvJsonPrefix_',
  'ensureDowCycle_',
  'dowCurrentSelections_',
  'buildDowSelectionStats_',
  'loadDowHistoryCounts_',
  'dowStudentPublic_',
  'dowRelevantCourseCodes_',
  'dowCompletenessForBand_',
  'buildDowState_',
  'setDowRecipient_',
  'resetDowBand_',
  'viewAsPublicPayload_',
  'listViewAsStaff_',
  'setAdminSessionViewAs_'
];

test('SAFETY: helpers orphaned by independent modular routes stay out of worker.js', () => {
  for (const helper of REMOVED_HELPERS) {
    assert.doesNotMatch(worker, new RegExp(`\\b${helper.replace(/[.*+?^${}()|[\\]\\\\]/g, '\\$&')}\\b`), `${helper} returned to worker.js`);
  }
});

test('SAFETY: canonical modular owners remain present for removed helper families', () => {
  assert.match(lunchService, /loadSupervisedLunchAssignments/);
  assert.match(lunchService, /saveSupervisedLunchAssignments/);
  assert.match(afterSchoolService, /export async function buildAfterSchoolMonitorSnapshot/);
  assert.match(reflectionService, /export async function previewReflectionHold/);
  assert.match(adminSessionService, /export async function canGrantPhonePass/);
  assert.match(accessService, /PHONE_PASS_GRANT_KEY/);
  assert.match(academicService, /export async function rebuildAcademicRosterFromStoredSource/);
  assert.match(dowService, /export async function buildDowState/);
  assert.match(adminSessionService, /export async function viewAsPublicPayload/);
});

test('SAFETY: Teacher Attendance and still-bridged shared helpers remain untouched', () => {
  assert.match(attendanceAdmin, /path === "\/admin\/teacher_att\/submit"/);
  assert.match(attendanceAdmin, /path === "\/admin\/class_session\/toggle"/);
  assert.match(delivery, /async function pushFinalToGAS/);
  assert.match(meetingPreview, /function computeMeetingPreview/);
  assert.match(scheduleTiming, /function effectiveBellScheduleForDateISO/);
  assert.match(fidelityEvents, /function captureFidelityEvents_/);
});

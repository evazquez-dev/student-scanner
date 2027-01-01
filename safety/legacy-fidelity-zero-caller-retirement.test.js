import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// File-relative URL imports make these tests independent of process.cwd.
const worker = readFileSync(new URL('../../cf-redcake/red-cake-77d5/src/worker-runtime.js', import.meta.url), 'utf8');
const maintenance = readFileSync(new URL('../../cf-redcake/red-cake-77d5/src/services/worker-maintenance.js', import.meta.url), 'utf8');
const incidentCompat = readFileSync(new URL('../../cf-redcake/red-cake-77d5/src/routes/incident-compatibility.js', import.meta.url), 'utf8');
const otherCompat = readFileSync(new URL('../../cf-redcake/red-cake-77d5/src/routes/push-notifications-compatibility.js', import.meta.url), 'utf8');
const fidelityBufferDO = readFileSync(new URL('../../cf-redcake/red-cake-77d5/src/durable-objects/fidelity-event-buffer.js', import.meta.url), 'utf8');
const fidelityEvents = readFileSync(new URL('../../cf-redcake/red-cake-77d5/src/services/fidelity-events.js', import.meta.url), 'utf8');
const classSessionDO = readFileSync(new URL('../../cf-redcake/red-cake-77d5/src/durable-objects/class-session.js', import.meta.url), 'utf8');
const visitorDeskDO = readFileSync(new URL('../../cf-redcake/red-cake-77d5/src/durable-objects/visitor-desk.js', import.meta.url), 'utf8');
const index = readFileSync(new URL('../../cf-redcake/red-cake-77d5/src/index.js', import.meta.url), 'utf8');
const route = readFileSync(new URL('../../cf-redcake/red-cake-77d5/src/routes/fidelity-dashboard.js', import.meta.url), 'utf8');
const staffPullRoute = readFileSync(new URL('../../cf-redcake/red-cake-77d5/src/routes/staff-pull.js', import.meta.url), 'utf8');
const service = readFileSync(new URL('../../cf-redcake/red-cake-77d5/src/services/fidelity-d1.js', import.meta.url), 'utf8');

const dead = [
  'fetchFidelityRangeDashboardFromGas_',
  'fetchFidelityScoreSnapshotMetaFromGas_',
  'fallbackFidelityScoreSnapshotMetaFromCache_',
  'buildFidelityRangeDashboardFromSnapshots_',
  'putCachedFidelityDashboard_',
  'maybePersistFidelityDailyScoreSnapshot_',
];

test('SAFETY: orphaned legacy Fidelity fallback functions are physically absent', () => {
  for (const name of dead) {
    assert.equal((worker + maintenance + incidentCompat + otherCompat).includes(name), false, `${name} must not return to worker.js`);
  }
});

test('SAFETY: D1 Fidelity endpoints stay modularly owned before legacy fallback', () => {
  assert.match(index, /FIDELITY_DASHBOARD_PATHS\.has\(path\)/);
  assert.match(index, /handleFidelityDashboardRequest\(req, env, ctx, baseWorker\)/);
  assert.ok(index.indexOf('FIDELITY_DASHBOARD_PATHS.has(path)') < index.indexOf('return baseWorker.fetch(req, env, ctx);'));
  for (const path of ['/admin/fidelity_dashboard', '/admin/fidelity_range_dashboard', '/admin/fidelity_score_snapshot_meta', '/admin/kiosk_health']) {
    assert.ok(route.includes(`'${path}'`), `Missing modular Fidelity route ${path}`);
  }
  for (const fn of ['buildFidelityDashboardD1(', 'fidelityRangeSummaryD1(', 'fidelitySnapshotMetaD1(']) {
    assert.ok(route.includes(fn), `Modular route missing ${fn}`);
    assert.ok(service.includes(fn), `D1 service missing ${fn}`);
  }
  assert.match(route, /loadBaseAccess\(/);
  assert.match(route, /isAllowed\(access\)/);
});

test('SAFETY: shared state, incident config, and scheduled Worker behavior survive', () => {
  assert.match(classSessionDO, /export class ClassSessionDO\b/);
  assert.match(visitorDeskDO, /return class VisitorDeskDO\b/);
  assert.match(fidelityBufferDO, /return class FidelityEventBufferDO\b/);
  assert.match(fidelityEvents, /__EAGLENEST_FIDELITY_D1_V2__/);
  assert.match(worker, /const FidelityEventBufferDO = createFidelityEventBufferDO\(deliverFidelityEvents\)/);
  for (const symbol of [
    'const StudentLocationDO = createStudentLocationDO(',
    'async function scheduled(event, env, ctx)',
    'if (path === "/admin/incident/config")',
    'if (path === "/admin/incident/create")',
    'if (path === "/admin/push/config")',
  ]) {
    assert.ok((worker + maintenance + incidentCompat + otherCompat).includes(symbol), `Protected Worker capability missing ${symbol}`);
  }
  assert.match(index, /return dispatchStaffPullRequest\(path, req, prepared\.env, ctx, staffPullRouteDeps\);/);
  assert.match(staffPullRoute, /\["\/admin\/staff_pull\/pull", \{ method: "POST", handle: handleStaffPull \}\]/);
});

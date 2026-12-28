// EAGLEPAGE_PHASE2A — static guards for the bell-system dashboard.
//
// Confirms the dashboard is super-admin-only in the nav, uses the canonical
// session (no token in the URL), calls the read-only status route, and that the
// local rehearsal page loads no Google sign-in. Auto-discovered by `npm test`.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

test('the nav registers EaglePAGE under Administration, super-admin only', () => {
  const nav = read('admin/nav.js');
  assert.match(nav, /key:'eaglepage_status'\s*,\s*access_key:'super_admin'/);
  assert.match(nav, /href:'\.\/eaglepage_status\.html'/);
  assert.match(nav, /it\.key==='eaglepage_status'[^\n]*can\.super_admin===true[^\n]*!access\?\.view_as\?\.active/);
});

test('the dashboard page uses the shared session and super-admin module', () => {
  const html = read('admin/eaglepage_status.html');
  assert.match(html, /<script src="\.\/shared_auth\.js"><\/script>/);
  assert.match(html, /<body data-module="super_admin">/);
  const js = read('admin/eaglepage_status.js');
  assert.match(js, /\/admin\/eaglepage\/status/);
  assert.match(js, /x-admin-session/);
  assert.match(js, /dataset\?\.localRehearsal/); // local rehearsal hook lives in the JS
  assert.doesNotMatch(js, /searchParams\.get\(['"]sid['"]\)/); // no session token read from the URL
  // Live update: the open dashboard refreshes itself and expires freshness labels.
  assert.match(js, /setInterval\(renderAll, TICK_MS\)/);
  assert.match(js, /setInterval\(\(\) => \{ if \(!document\.hidden\) load\(\); \}, REFRESH_MS\)/);
  assert.match(js, /freshness_seconds/);
  assert.match(js, /CONNECTOR_STATES\[headlineState\]/);
  assert.match(js, /Last reported/);
  // The headline is recomputed on the render tick (not only on refresh).
  assert.match(js, /function liveHeadline\(/);
  assert.match(js, /const headlineState = liveHeadline\(data, elapsed, reportStale\)/);
  // A failed refresh keeps the error visible and marks the snapshot last known.
  assert.match(js, /let loadError = null/);
  assert.match(js, /if \(loadError\) \{ renderFailure\(\); return; \}/);
  assert.match(js, /Last known — not current/);
  assert.match(js, /__EAGLEPAGE_TIMING__/);
});

test('the local rehearsal page loads no Google sign-in and targets a local API', () => {
  const html = read('eaglepage_local/index.html');
  assert.match(html, /data-local-rehearsal="1"/);
  assert.match(html, /http:\/\/localhost:8787\//);
  assert.match(html, /id="epBells"/);
  assert.doesNotMatch(html, /accounts\.google\.com/);
  assert.doesNotMatch(html, /shared_auth\.js/);
  assert.doesNotMatch(html, /getSid/);
});

test("the dashboard renders the device-local \"Today's bells\" section", () => {
  const html = read('admin/eaglepage_status.html');
  assert.match(html, /id="epBells"/);
  assert.match(html, /Today's bells/);
  const js = read('admin/eaglepage_status.js');
  assert.match(js, /function renderBells\(/);
  assert.match(js, /renderBells\(lastData, elapsed\)/);
  assert.match(js, /renderBells\(lastData, elapsed, true\)/);
  // Rollover (pending) and a verified empty day are distinct states.
  assert.match(js, /state === 'pending'/);
  assert.match(js, /state === 'empty'/);
  // The verified next-event shape (Name|Action|Device date and time|Sound) plus a fallback.
  assert.match(js, /function formatNextEvent\(/);
  assert.match(js, /split\('\|'\)/);
  assert.match(js, /epEventFields/);
  assert.match(read('admin/eaglepage_status.css'), /\.epBellsList/);
  // The refresh tick computes the device-local (ET) date itself and hides prior-day
  // rows even when the rollover re-read fails (never the browser's own timezone).
  assert.match(js, /function deviceToday\(/);
  assert.match(js, /timeZone: 'America\/New_York'/);
  assert.match(js, /bells\.date && bells\.date !== today/);
});


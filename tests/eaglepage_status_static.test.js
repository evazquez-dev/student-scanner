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


test('the dashboard renders the Phase 3A read-only schedule comparison preview', () => {
  const html = read('admin/eaglepage_status.html');
  assert.match(html, /aria-label="Schedule comparison preview"/);
  assert.match(html, /id="epPreviewSources"/);
  assert.match(html, /id="epPreviewCustom"/);
  assert.match(html, /id="epPreviewResult"/);
  assert.match(html, /id="epPreviewFlags"/);
  assert.match(html, /data-choice="eaglenest"/);
  assert.match(html, /data-choice="powerschool"/);
  assert.match(html, /data-choice="custom"/);
  assert.match(html, /data-choice="no_bells"/);

  const js = read('admin/eaglepage_status.js');
  assert.match(js, /\/admin\/eaglepage\/schedule_preview/);
  assert.match(js, /const PREVIEW_LEAD_SECONDS = 7/);
  assert.match(js, /const previewApplyLead = \(seconds\) =>/);
  assert.match(js, /function customComparison\(/);
  assert.match(js, /function startPreview\(/);
  assert.match(js, /removal_candidates/);
  assert.match(js, /startPreview\(\);/);
  // Every preview choice (including the custom rows) is in memory only.
  assert.doesNotMatch(js, /localStorage\.setItem\(/);
  assert.match(read('admin/eaglepage_status.css'), /\.epPreviewTable/);

  const rehearsal = read('eaglepage_local/index.html');
  assert.match(rehearsal, /aria-label="Schedule comparison preview"/);
});

test('the preview is evidence-gated and scoped to the selected date', () => {
  const js = read('admin/eaglepage_status.js');
  // Evidence-gated correspondence: a Match or a Time shift needs an approved pair.
  assert.match(js, /approved_correspondence/);
  assert.match(js, /unverified_candidate: 'Unverified candidate'/);
  assert.match(js, /unmatched_observed: 'Unmatched Algo event'/);
  assert.match(js, /last_observed: 'Last observed'/);
  assert.doesNotMatch(js, /missing_on_device/);
  // The Custom comparison applies the same owner-approved rule, never a shared time.
  assert.match(js, /function customComparison\(usable, fresh\)/);
  assert.doesNotMatch(js, /observed\.find\(\(item\) => previewSeconds\(item\.time\) === row\.audible_seconds/);
  // Date-scoped drafts: a new date opens with its own draft (default choice) and
  // the prior date's preview is hidden while the new one loads.
  assert.match(js, /const previewDrafts = new Map\(\)/);
  assert.match(js, /const draftFor = \(date\) =>/);
  assert.match(js, /const currentChoice = \(\) => draftFor\(previewDate\)\.choice/);
  assert.match(js, /function selectPreviewDate\(/);
  assert.match(js, /function syncChoiceButtons\(/);
  assert.match(js, /Loading preview for/);
  // Superseded responses and errors are ignored.
  assert.match(js, /const token = \(previewRequestSeq \+= 1\)/);
  assert.match(js, /if \(token !== previewRequestSeq\) return;/);
  // Stale empty results are presented as last observed, not current.
  assert.match(js, /last reported an empty day/);
});

test('the dashboard and rehearsal pages pin the Phase 3A asset version', () => {
  // Both actual pages must request the Phase 3A build of the shared preview assets;
  // a stale cache key would serve the pre-remediation JavaScript and CSS.
  const pages = ['admin/eaglepage_status.html', 'eaglepage_local/index.html'];
  for (const page of pages) {
    const html = read(page);
    assert.match(html, /eaglepage_status\.js\?v=20261228-phase3a/, `${page} must pin the Phase 3A JavaScript`);
    assert.match(html, /eaglepage_status\.css\?v=20261228-phase3a/, `${page} must pin the Phase 3A stylesheet`);
    assert.doesNotMatch(html, /20261228-phase2a/, `${page} must not pin the stale Phase 2A cache key`);
  }
});


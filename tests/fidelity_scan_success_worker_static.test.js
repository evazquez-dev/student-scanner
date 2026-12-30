const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..', '..');
const events = fs.readFileSync(path.join(root, 'cf-redcake', 'red-cake-77d5', 'src', 'services', 'fidelity-events.js'), 'utf8');
const handler = fs.readFileSync(path.join(root, 'cf-redcake', 'red-cake-77d5', 'src', 'routes', 'authoritative-scan-event.js'), 'utf8');
const service = fs.readFileSync(path.join(root, 'cf-redcake', 'red-cake-77d5', 'src', 'services', 'fidelity-d1.js'), 'utf8');
const kiosk = fs.readFileSync(path.join(root, 'student-scanner', 'index.html'), 'utf8');
const fidelityUi = fs.readFileSync(path.join(root, 'student-scanner', 'admin', 'fidelity.js'), 'utf8');

test('successful physical scan Fidelity is owned by the authoritative Worker path', () => {
  assert.match(events, /async function captureAuthoritativeScanSuccessFidelity_/);
  assert.match(events, /event_id:\s*`scan:\$\{eventId\}`/);
  assert.match(events, /event_type:\s*"kiosk_scan_success"/);
  assert.match(events, /event_at_iso:\s*whenISO/);
  assert.match(events, /ny_date:\s*date/);
  assert.match(events, /authoritative_source:\s*"worker_scan_event"/);

  const calls = handler.match(/captureAuthoritativeScanSuccessFidelity_\(/g) || [];
  assert.ok(calls.length >= 2, 'expected class-needs-reason and final-success calls');
});

test('successful scan Fidelity uses the immutable scan event identity for retry dedupe', () => {
  assert.match(service, /const scanEventId = d1Clean\(meta\?\.scan_event_id,\s*160\)/);
  assert.match(service, /eventType === 'kiosk_scan_success' && scanEventId/);
  assert.match(service, /return `scan:\$\{scanEventId\}`/);
  assert.match(events, /const explicitSchoolDate = cleanFidelityStr_\(merged\.ny_date \|\| merged\.school_date,\s*10\)/);
  assert.match(events, /ny_date:\s*schoolDate/);
});

test('current kiosk shell no longer owns successful-scan Fidelity delivery', () => {
  assert.doesNotMatch(kiosk, /emitKioskFidelityEvent\('kiosk_scan_success'/);
  assert.match(kiosk, /Successful physical-scan Fidelity is Worker-owned/);
  assert.match(kiosk, /emitKioskFidelityEvent\('kiosk_scan_error'/);
});

test('historical Fidelity view describes observations rather than current activity', () => {
  assert.match(fidelityUi, /Devices observed/);
  assert.match(fidelityUi, /seen on selected date/);
  assert.match(fidelityUi, /last seen that day/);
  assert.match(fidelityUi, /Reported online/);
  assert.match(fidelityUi, /observed on selected date/);
});

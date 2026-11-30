// EAGLENEST_RAW_SCAN_VIEWER_V1
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here=path.dirname(fileURLToPath(import.meta.url));
const scannerRoot=path.resolve(here,'..');
const repoRoot=path.resolve(scannerRoot,'..');

test('former morning arrival page is now a read-only admin raw scan viewer',()=>{
  const html=fs.readFileSync(path.join(scannerRoot,'admin/morning_arrival_repair.html'),'utf8');
  const js=fs.readFileSync(path.join(scannerRoot,'admin/morning_arrival_repair.js'),'utf8');
  const nav=fs.readFileSync(path.join(scannerRoot,'admin/nav.js'),'utf8');
  const index=fs.readFileSync(path.join(repoRoot,'cf-redcake/red-cake-77d5/src/index.js'),'utf8');
  const route=fs.readFileSync(path.join(repoRoot,'cf-redcake/red-cake-77d5/src/routes/morning-arrival-historical-repair.js'),'utf8');
  const service=fs.readFileSync(path.join(repoRoot,'cf-redcake/red-cake-77d5/src/services/raw-scan-viewer.js'),'utf8');

  assert.match(html,/Raw Scan Data/);
  assert.match(html,/Read-only D1 viewer/);
  assert.doesNotMatch(html,/Apply selected Late|writes to PowerSchool|Historical Audit & Repair/);
  assert.match(js,/\/admin\/raw_scans\/query/);
  assert.match(js,/\/admin\/raw_scans\/meta/);
  assert.match(js,/\/admin\/raw_scans\/detail/);
  assert.doesNotMatch(js,/morning_arrival_repair\/apply/);
  assert.match(nav,/Raw Scan Data/);
  assert.match(nav,/morning_arrival_repair\.html/);
  assert.match(index,/MORNING_ARRIVAL_REPAIR_PATHS/);
  assert.match(route,/base\.data\.role !== 'super_admin' && base\.data\.role !== 'admin'/);
  assert.match(route,/admin_required/);
  assert.match(route,/req\.method !== 'GET'/);
  // EAGLENEST_OFFICES_PHASE1_5: read corrected interpretations, never mutate raw evidence.
  const migration=fs.readFileSync(path.join(repoRoot,'cf-redcake/red-cake-77d5/migrations/20261130_scanner_location_corrections.sql'),'utf8');
  assert.match(service,/FROM scanner_location_effective_events/);
  assert.match(service,/original_location, original_allowed, repair_id/);
  assert.match(migration,/CREATE VIEW IF NOT EXISTS scanner_location_effective_events/);
  assert.match(migration,/FROM scan_events s LEFT JOIN scanner_location_corrections c ON c\.event_id=s\.event_id/);
  assert.match(migration,/s\.location AS original_location,s\.allowed AS original_allowed/);
  assert.doesNotMatch(service,/\b(?:UPDATE\s+scan_events|DELETE\s+FROM\s+scan_events|INSERT\s+(?:OR\s+\w+\s+)?INTO\s+scan_events)\b/i);
  assert.doesNotMatch(migration,/\b(?:UPDATE\s+scan_events|DELETE\s+FROM\s+scan_events|INSERT\s+(?:OR\s+\w+\s+)?INTO\s+scan_events)\b/i);
  assert.match(service,/student_name/);
  assert.match(service,/location = \?/);
  assert.match(service,/source = \?/);
  assert.match(service,/device_id = \?/);
  assert.match(service,/SELECT \*/);
  assert.doesNotMatch(route,/sendPowerSchool|mutationOriginAllowed|applyMorningArrival/);
});

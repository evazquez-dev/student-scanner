const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = fs.readFileSync(path.join(__dirname, '../admin/student_view.js'), 'utf8');
const start = source.indexOf('function getNYDateISO(){');
const end = source.indexOf('function currentPeriodId(){', start);
assert.ok(start >= 0 && end > start);
const context = vm.createContext({});
vm.runInContext(source.slice(start, end), context);
const current = context.currentLocationForToday;
const today = '2026-12-04';

test('same-day locations are preserved, including office and dismissal records', () => {
  for (const zone of ['class', 'office', 'early_dismissal', 'outside']) {
    const loc = { zone, location_label: zone, updated_at: '2026-12-04T15:30:00Z' };
    assert.equal(current(loc, today), loc);
  }
});
test('stale, future, missing and invalid timestamps are not current', () => {
  for (const updated_at of ['2026-12-03T15:30:00Z', '2026-12-05T15:30:00Z', '', null, undefined, 'bad timestamp']) {
    assert.equal(current({ loc: '205', updated_at }, today), null);
  }
  assert.equal(current(null, today), null);
});
test('New York midnight, not UTC midnight, determines the date', () => {
  assert.equal(current({ updated_at: '2026-12-04T04:59:59Z' }, today), null);
  assert.ok(current({ updated_at: '2026-12-04T05:00:00Z' }, today));
  assert.ok(current({ updated_at: '2026-12-05T04:59:59Z' }, today));
  assert.equal(current({ updated_at: '2026-12-05T05:00:00Z' }, today), null);
  assert.ok(current({ updated_at: '2026-07-04T04:00:00Z' }, '2026-07-04'));
});
test('overview and incident room fallback use the same freshness check', () => {
  assert.match(source, /const loc = currentLocationForToday\(data\.location\)/);
  assert.match(source, /No location recorded today/);
  assert.match(source, /locZone\.textContent = loc \?/);
  assert.match(source, /locUpdated\.textContent = loc \?/);
  assert.match(source, /const loc = currentLocationForToday\(dashboard\?\.location\) \|\| \{\}/);
});

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..', '..');
const route = fs.readFileSync(path.join(ROOT, 'cf-redcake/red-cake-77d5/src/routes/phone-pass.js'), 'utf8');
const service = fs.readFileSync(path.join(ROOT, 'cf-redcake/red-cake-77d5/src/services/phone-pass.js'), 'utf8');
const studentLocationPhonePass = fs.readFileSync(path.join(ROOT, 'cf-redcake/red-cake-77d5/src/durable-objects/student-location-phone-pass.js'), 'utf8');
const frontend = fs.readFileSync(path.join(ROOT, 'student-scanner/admin/phone_pass_return_actions.js'), 'utf8');

test('retroactive Phone Pass return is an Access-Control guarded final-return mutation', () => {
  assert.match(route, /\/admin\/phone_pass\/retroactive_return/);
  assert.match(route, /confirmRetroactivePhoneReturn/);
  const start = route.indexOf("if (path === '/admin/phone_pass/retroactive_return')");
  const end = route.indexOf("if (path === '/admin/phone_pass/return')", start);
  assert.ok(start >= 0 && end > start, 'Retroactive route handler not found');
  const handler = route.slice(start, end);
  assert.match(handler, /hasCapability\(base\.data, 'phone_pass_return'\)/);
  assert.doesNotMatch(handler, /canReturnPhonePass\(env, who\.email\)/);
  assert.match(handler, /hallway_monitor_forbidden/);
  assert.match(route, /const guard = mutationGuard\(req, env, base\.response, base\.data\)/);
});

test('retroactive return closes phone workflow but never rewrites live-location evidence', () => {
  assert.match(studentLocationPhonePass, /"retroactive_return"/);
  assert.match(studentLocationPhonePass, /const preserveLiveLocation = action === "retroactive_return"/);
  assert.match(studentLocationPhonePass, /if \(!preserveLiveLocation && !physicalSuperseded\)/);
  assert.match(studentLocationPhonePass, /phone_out = false/);
  assert.match(studentLocationPhonePass, /phone_returned_at = whenISO/);
  assert.match(studentLocationPhonePass, /phone_return_mode = action === "retroactive_return" \? "retroactive" : "live"/);
  // V2 permits physical checkout only for a guarded office popup handoff.
  assert.match(studentLocationPhonePass, /live_location_unchanged: preserveLiveLocation && !popupCheckout/);
  assert.match(studentLocationPhonePass, /physical_applied: popupCheckout \|\| \(!preserveLiveLocation && !physicalSuperseded\)/);
  assert.match(studentLocationPhonePass, /const popupCheckout = officeGuard\?\.popup === true/);
});

test('retroactive service path is audit-only and reports no physical mutation', () => {
  const start = service.indexOf('export async function confirmRetroactivePhoneReturn');
  const end = service.indexOf('export async function confirmPhoneReturn', start);
  assert.ok(start >= 0 && end > start, 'Retroactive service function not found');
  const fn = service.slice(start, end);

  assert.match(fn, /action: 'retroactive_return'/);
  assert.match(fn, /writePhoneAudit\(env, modeInfo, actor\?\.email, 'phone_pass_retroactive_return'/);
  assert.match(fn, /live_location_unchanged: true/);
  assert.match(fn, /physical_applied: false/);
  assert.doesNotMatch(fn, /enqueuePhoneLog/);
});

test('Phone Pass UI labels retroactive return as exceptional and requires explicit confirmation', () => {
  assert.match(frontend, /Retroactive Return/);
  assert.match(frontend, /\/admin\/phone_pass\/retroactive_return/);
  assert.match(frontend, /window\.confirm/);
  assert.match(frontend, /will NOT change the student.s live location/i);
  assert.match(frontend, /Use this only when the phone was returned earlier/i);
});

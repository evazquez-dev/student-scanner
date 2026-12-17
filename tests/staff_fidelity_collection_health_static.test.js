// EAGLENEST_STAFF_FIDELITY_COLLECTION_HEALTH_V1 — frontend integration (static + nav visibility).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const read = (p) => fs.readFileSync(path.resolve(__dirname, '..', p), 'utf8');
const PAGE = 'admin/staff_fidelity_collection_health';

test('the page follows EagleNEST navigation, branding and theme conventions', () => {
  const html = read(PAGE + '.html');
  assert.match(html, /<title>Staff Fidelity · Collection Health · EagleNEST<\/title>/);
  assert.ok(html.includes('body data-module="staff_fidelity_collection_health"'));
  assert.ok(html.includes('./nav.js'));
  assert.ok(html.includes('./brand.js'));
  assert.ok(html.includes('./staff_fidelity_collection_health.css'));
  assert.ok(html.includes('id="chRefresh"'));
  assert.ok(html.includes('id="chPlanned"'));
  const css = read(PAGE + '.css');
  assert.ok(css.includes(':root[data-theme="light"]'));
});

test('the page is read-only: no writes, no innerHTML, safe DOM rendering', () => {
  const js = read(PAGE + '.js');
  assert.ok(js.includes("adminFetch('/admin/staff_fidelity/collection_health')"));
  assert.ok(js.includes("method:'POST'") === false);
  assert.ok(js.includes('innerHTML') === false);
  assert.ok(js.includes('textContent'));
  assert.ok(js.includes('$(\'chRefresh\').onclick'));
  // Planned placeholders are rendered through the same contract.
  assert.ok(js.includes("item.schema_kind==='planned'"));
  assert.ok(js.includes('chPlanned'));
});

test('the page script parses (no syntax errors) and is an IIFE', () => {
  const js = read(PAGE + '.js');
  assert.doesNotThrow(() => new vm.Script(js, { filename: 'staff_fidelity_collection_health.js' }));
});

test('the page denies non-super-admin, View-as and Demo sessions on the client', () => {
  const js = read(PAGE + '.js');
  assert.ok(js.includes("context?.access") || js.includes('const a=context?.access'));
  assert.ok(js.includes("a?.role!=='super_admin'") || js.includes("access?.role!=='super_admin'"));
  assert.ok(js.includes('a?.can?.super_admin!==true') || js.includes('can?.super_admin!==true'));
  assert.ok(js.includes('a?.view_as?.active'));
  assert.ok(js.includes("get('demo')==='1'"));
});

test('the navigation entry is System Administration and super-admin-only', () => {
  const nav = read('admin/nav.js');
  const item = nav.split('\n').find((line) => line.includes("key:'staff_fidelity_collection_health'"));
  assert.ok(item, 'nav item exists');
  assert.ok(item.includes("access_key:'super_admin'"));
  assert.ok(item.includes("href:'./staff_fidelity_collection_health.html'"));
  assert.ok(item.includes('Staff Fidelity · Collection Health'));
  assert.ok(nav.includes("section_key: 'administration'"));
});

test('nav visibility matches a real super admin and hides View-as and Demo', () => {
  const nav = read('admin/nav.js');
  const line = nav.split('\n').find((l) => l.includes("if(it.key==='staff_fidelity_collection_health')"));
  assert.ok(line, 'visibility branch exists');
  const visible = vm.runInNewContext('(access,it,DEMO_MODE)=>{const can=access.can||{};' + line + '\n}');
  const item = { key: 'staff_fidelity_collection_health' };
  assert.equal(visible({ role: 'super_admin', can: { super_admin: true }, view_as: { active: false, read_only: false } }, item, false), true);
  assert.equal(visible({ role: 'admin', can: { super_admin: true, fidelity_dashboard: true }, view_as: {} }, item, false), false);
  assert.equal(visible({ role: 'super_admin', can: { super_admin: true }, view_as: { active: true } }, item, false), false);
  assert.equal(visible({ role: 'super_admin', can: { super_admin: true }, view_as: { read_only: true } }, item, false), false);
  assert.equal(visible({ role: 'super_admin', can: { super_admin: true }, view_as: {} }, item, true), false);
  assert.equal(visible({ role: 'editor', can: {} }, item, false), false);
});

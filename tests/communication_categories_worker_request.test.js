// EAGLENEST_COMMUNICATION_CATEGORIES_V1
// Worker request-level regression tests: exercise the REAL worker.fetch handler
// for the Parent Communication Categories settings endpoint
// (/admin/communication_categories) and the legacy contact logging path
// (/admin/communications/create). Asserts status codes and that rejected
// requests never write to KV.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const root = path.resolve(__dirname, '..', '..');
const workerUrl = pathToFileURL(path.join(root, 'cf-redcake/red-cake-77d5/src/worker.js')).href;

const CATEGORIES_KEY = 'communication_categories_v1';
const REQUIRED_KEY = 'required_communication_campaigns_v1';
const SYSTEM_MODE_KEY = 'system:mode:v1';
const CONFIGURED = ['0', 'false', 'Attendance'];

let workerPromise = null;
function worker() {
  if (!workerPromise) workerPromise = import(`${workerUrl}?worker_request=${Date.now()}_${Math.random()}`).then((m) => m.default);
  return workerPromise;
}

class FakeKV {
  constructor(seed = {}, { throwOn = [] } = {}) {
    this.map = new Map(Object.entries(seed).map(([k, v]) => [String(k), typeof v === 'string' ? v : JSON.stringify(v)]));
    this.puts = [];
    this.throwOn = new Set(throwOn.map(String));
  }
  async get(key, options) {
    const name = String(key);
    if (this.throwOn.has(name)) throw new Error(`kv_read_failed:${name}`);
    const raw = this.map.get(name);
    if (raw == null) return null;
    if (options?.type === 'json') {
      try { return JSON.parse(raw); } catch { return null; }
    }
    return raw;
  }
  async put(key, value, options) {
    this.map.set(String(key), String(value));
    this.puts.push({ key: String(key), value: String(value), options: options || null });
  }
  async delete(key) { this.map.delete(String(key)); }
  async list({ prefix = '', cursor, limit = 1000 } = {}) {
    const names = Array.from(this.map.keys()).filter((k) => k.startsWith(String(prefix))).sort();
    const start = cursor ? Number(cursor) || 0 : 0;
    const slice = names.slice(start, start + limit);
    const next = start + slice.length;
    return { keys: slice.map((name) => ({ name })), list_complete: next >= names.length, cursor: next < names.length ? String(next) : undefined };
  }
}

// Session-authenticated environment with a super_admin session and a chosen mode.
function makeEnv({ mode = 'live', categories = null, required = null, throwOn = [] } = {}) {
  const seed = {
    [SYSTEM_MODE_KEY]: { mode, practice_day: '2026-12-29' },
    'admin:sessions:super-sid': { email: 'boss@school.org', role: 'super_admin', exp: Date.now() + 60 * 60 * 1000 }
  };
  if (categories) seed[CATEGORIES_KEY] = { v: 1, ts: 1, categories };
  if (required) seed[REQUIRED_KEY] = required;
  const kv = new FakeKV(seed, { throwOn });
  return { kv, env: { ROSTER: kv, ADMIN_ALLOWLIST: 'boss@school.org', ADMIN_TOKEN: 'internal-token' } };
}

function adminRequest(pathname, body) {
  return new Request(`https://worker.example${pathname}`, {
    method: 'POST',
    headers: new Headers({ 'x-admin-session': 'super-sid', 'content-type': 'application/json' }),
    body: JSON.stringify(body)
  });
}

async function callWorker(env, req) {
  const w = await worker();
  const ctx = { waitUntil() {}, passThroughOnException() {} };
  const res = await w.fetch(req, env, ctx);
  const json = await res.json().catch(() => null);
  return { status: res.status, json };
}

function writesTo(kv, key) {
  return kv.puts.filter((p) => p.key === key);
}

test('JSON numeric/boolean category values are rejected with 400 and no writes', async () => {
  for (const value of [0, false]) {
    const { kv, env } = makeEnv({ mode: 'practice', categories: CONFIGURED });
    const { status, json } = await callWorker(env, adminRequest('/admin/communications/create', { student_number: '123456789', category: value }));
    assert.equal(status, 400, `category=${String(value)} must be rejected`);
    assert.equal(json.error, 'invalid_category');
    assert.deepEqual(json.allowed_categories, CONFIGURED);
    assert.equal(kv.puts.length, 0, `category=${String(value)} must not write`);
  }
});

test('string categories "0" and "false" remain valid in Practice Mode', async () => {
  for (const value of ['0', 'false']) {
    const { kv, env } = makeEnv({ mode: 'practice', categories: CONFIGURED });
    const { status, json } = await callWorker(env, adminRequest('/admin/communications/create', { student_number: '123456789', category: value }));
    assert.equal(status, 200, `category="${value}" must be accepted`);
    assert.equal(json.ok, true);
    assert.equal(json.practice, true);
    assert.equal(json.category, value);
    assert.ok(kv.puts.some((p) => p.key.startsWith('practice:v1:') && p.key.includes('practice_record:communication')),
      `category="${value}" must write a practice record`);
  }
});

test('a valid Super Admin save writes the categories document', async () => {
  const { kv, env } = makeEnv({ mode: 'live' });
  const { status, json } = await callWorker(env, adminRequest('/admin/communication_categories', { categories: ['Attendance', 'Behavior'] }));
  assert.equal(status, 200);
  assert.equal(json.ok, true);
  assert.deepEqual(json.categories, ['Attendance', 'Behavior']);
  assert.equal(writesTo(kv, CATEGORIES_KEY).length, 1);
});

test('settings save returns 409 when a required campaign uses a removed category (no writes)', async () => {
  const required = { v: 1, campaigns: [{ campaign_id: 'x', name: 'X', category: 'Removed', start_date: '2026-12-01', due_date: '2026-12-31' }] };
  const { kv, env } = makeEnv({ mode: 'live', required });
  const { status, json } = await callWorker(env, adminRequest('/admin/communication_categories', { categories: ['Attendance', 'Behavior'] }));
  assert.equal(status, 409);
  assert.equal(json.error, 'category_in_use_by_required_campaign');
  assert.deepEqual(json.categories_in_use, ['Removed']);
  assert.equal(kv.puts.length, 0, '409 must not write to KV');
});

test('settings save returns 503 when the required-campaign lookup fails (no writes)', async () => {
  const { kv, env } = makeEnv({ mode: 'live', throwOn: [REQUIRED_KEY] });
  const { status, json } = await callWorker(env, adminRequest('/admin/communication_categories', { categories: ['Attendance', 'Behavior'] }));
  assert.equal(status, 503);
  assert.equal(json.error, 'required_campaign_check_failed');
  assert.equal(kv.puts.length, 0, '503 must not write to KV');
});

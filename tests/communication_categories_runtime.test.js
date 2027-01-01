// EAGLENEST_COMMUNICATION_CATEGORIES_V1
// Focused regression coverage for the extracted Parent Communication Categories
// service (src/services/communication-categories.js) plus static guards for the
// required-campaign 409/503 check, dispatch, authorization and audit.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const root = path.resolve(__dirname, '..', '..');
const serviceUrl = pathToFileURL(path.join(root, 'cf-redcake/red-cake-77d5/src/services/communication-categories.js')).href;
const worker = fs.readFileSync(path.join(root, 'cf-redcake/red-cake-77d5/src/routes/communication-categories.js'), 'utf8');
const dispatch = fs.readFileSync(path.join(root, 'cf-redcake/red-cake-77d5/src/routes/compatibility.js'), 'utf8');
const communications = fs.readFileSync(path.join(root, 'cf-redcake/red-cake-77d5/src/routes/communications-legacy.js'), 'utf8');
const requiredCampaigns = fs.readFileSync(path.join(root, 'cf-redcake/red-cake-77d5/src/services/required-communications.js'), 'utf8');

const KEY = 'communication_categories_v1';
const DEFAULTS = ['Attendance', 'Behavior', 'Academic', 'Enrollment', 'Positive Contact', 'General', 'Other'];

async function service() {
  const nonce = `${Date.now()}-${Math.random()}`;
  return import(`${serviceUrl}?v=${nonce}`);
}

class FakeKV {
  constructor(seed = {}) {
    this.map = new Map(Object.entries(seed).map(([k, v]) => [String(k), typeof v === 'string' ? v : JSON.stringify(v)]));
    this.puts = [];
  }
  async get(key, options) {
    const raw = this.map.get(String(key));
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
}


test('older stored entries and fallback defaults are preserved', async () => {
  const { COMMUNICATION_CATEGORIES_KEY, DEFAULT_COMMUNICATION_CATEGORIES, loadCommunicationCategories } = await service();
  assert.equal(COMMUNICATION_CATEGORIES_KEY, KEY);
  assert.deepEqual(DEFAULT_COMMUNICATION_CATEGORIES, DEFAULTS);

  // Missing store, empty store, and read failure all fall back to defaults.
  assert.deepEqual(await loadCommunicationCategories({}), DEFAULTS);
  assert.deepEqual(await loadCommunicationCategories(undefined), DEFAULTS);
  assert.deepEqual(await loadCommunicationCategories({ ROSTER: new FakeKV() }), DEFAULTS);
  const throwing = { ROSTER: { get: async () => { throw new Error('kv_unavailable'); } } };
  assert.deepEqual(await loadCommunicationCategories(throwing), DEFAULTS);

  // Legacy object entries ({ label }/{ name }) convert, preserve order, collapse
  // whitespace, clamp length, and dedupe case-insensitively.
  const old = new FakeKV({ [KEY]: { v: 1, categories: [{ label: 'Custom A' }, { name: 'Custom B' }, 'Attendance', { label: '  Attendance  ' }, { label: 'X'.repeat(100) }] } });
  const loaded = await loadCommunicationCategories({ ROSTER: old });
  assert.deepEqual(loaded, ['Custom A', 'Custom B', 'Attendance', 'X'.repeat(80)]);
});

test('a valid Super Admin save persists the legacy KV document shape and reloads', async () => {
  const { saveCommunicationCategories, loadCommunicationCategories } = await service();
  const kv = new FakeKV();
  const categories = ['Attendance', 'Behavior', 'Academic'];
  const doc = await saveCommunicationCategories({ ROSTER: kv }, categories, 'admin@school.org');

  assert.equal(doc.v, 1);
  assert.equal(typeof doc.ts, 'number');
  assert.match(doc.updated_at_iso, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
  assert.equal(doc.updated_by, 'admin@school.org');
  assert.deepEqual(doc.categories, categories);

  assert.equal(kv.puts.length, 1);
  assert.equal(kv.puts[0].key, KEY);
  const persisted = JSON.parse(kv.puts[0].value);
  assert.deepEqual(persisted, doc);
  assert.equal(persisted.ts, doc.ts);

  assert.deepEqual(await loadCommunicationCategories({ ROSTER: kv }), categories);
});

test('duplicate, blank-only, and malformed submissions are rejected', async () => {
  const { validateCommunicationCategoriesSubmission } = await service();

  const duplicate = validateCommunicationCategoriesSubmission(['Attendance', 'attendance']);
  assert.equal(duplicate.ok, false);
  assert.equal(duplicate.error, 'invalid_or_duplicate_category');
  assert.match(duplicate.detail, /unique \(case-insensitive\)/);

  const blank = validateCommunicationCategoriesSubmission(['   ', '']);
  assert.equal(blank.ok, false);
  assert.equal(blank.error, 'category_required');

  const notArray = validateCommunicationCategoriesSubmission(undefined);
  assert.equal(notArray.ok, false);
  assert.equal(notArray.error, 'categories_array_required');

  const ok = validateCommunicationCategoriesSubmission(['Attendance', { label: 'Behavior' }, 'Academic']);
  assert.deepEqual(ok, { ok: true, categories: ['Attendance', 'Behavior', 'Academic'] });
});

test('the 40-category cap and 80-character limit are preserved', async () => {
  const { COMMUNICATION_CATEGORIES_MAX, COMMUNICATION_CATEGORY_MAX_LEN, sanitizeCommunicationCategories, validateCommunicationCategoriesSubmission } = await service();
  assert.equal(COMMUNICATION_CATEGORIES_MAX, 40);
  assert.equal(COMMUNICATION_CATEGORY_MAX_LEN, 80);

  const unique = (n) => Array.from({ length: n }, (_, i) => `Category ${i + 1}`);
  assert.equal(sanitizeCommunicationCategories(unique(41)).length, 40);
  assert.equal(validateCommunicationCategoriesSubmission(unique(40)).ok, true);
  assert.equal(validateCommunicationCategoriesSubmission(unique(41)).error, 'invalid_or_duplicate_category');

  const long = validateCommunicationCategoriesSubmission(['N'.repeat(120)]);
  assert.equal(long.ok, true);
  assert.equal(long.categories[0].length, 80);
});

test('rejected submissions never reach persistence', async () => {
  const { validateCommunicationCategoriesSubmission, saveCommunicationCategories } = await service();
  const kv = new FakeKV();
  const env = { ROSTER: kv };
  // Mirrors the worker guard: validate, and only persist when validation passes.
  for (const submission of [['Attendance', 'attendance'], ['   '], undefined]) {
    const validation = validateCommunicationCategoriesSubmission(submission);
    assert.equal(validation.ok, false);
    if (validation.ok) await saveCommunicationCategories(env, validation.categories, 'admin@school.org');
  }
  assert.equal(kv.puts.length, 0, 'Rejected submissions must not write to KV');
});

test('an unconfigured category is rejected in the legacy contact logging path', async () => {
  const { resolveCommunicationCategory } = await service();
  const configured = ['Attendance', 'Behavior', 'Academic', 'General'];
  assert.equal(resolveCommunicationCategory(configured, 'Math'), null);
  assert.equal(resolveCommunicationCategory(configured, ''), null);
  assert.equal(resolveCommunicationCategory(configured, '   '), null);
  assert.equal(resolveCommunicationCategory([], 'Attendance'), null);
  // Case-insensitive canonicalization keeps the configured casing.
  assert.equal(resolveCommunicationCategory(configured, '  attendance '), 'Attendance');
  // Legacy coercion: falsy JSON (0/false) collapses to '' and never matches a
  // configured "0"/"false" string, while the strings remain valid.
  assert.equal(resolveCommunicationCategory(['0', 'false'], 0), null);
  assert.equal(resolveCommunicationCategory(['0', 'false'], false), null);
  assert.equal(resolveCommunicationCategory(['0', 'false'], '0'), '0');
  assert.equal(resolveCommunicationCategory(['0', 'false'], 'false'), 'false');
});

test('worker keeps dispatch, auth, audit, and the required-campaign 409/503 guard', () => {
  for (const name of ['loadCommunicationCategories', 'validateCommunicationCategoriesSubmission', 'saveCommunicationCategories']) {
    assert.match(worker, new RegExp(`import \\{[^}]*\\b${name}\\b[^}]*\\} from '\\.\\.\\/services\\/communication-categories\\.js';`));
  }
  assert.match(communications, /import \{[^}]*resolveCommunicationCategory[^}]*\} from '\.\.\/services\/communication-categories\.js';/);
  assert.match(dispatch, /if \(path === "\/admin\/communication_categories"\) \{/);
  assert.match(worker, /const who = await requireAdminOrToken\(req, env\)/);
  assert.match(worker, /const who = await requireAdminOrRoles\(req, env, \[\]\)/);
  assert.match(worker, /writeAudit\(env, who\.email \|\| who\.via \|\| "unknown", "update_communication_categories"/);
  assert.match(requiredCampaigns, /const REQUIRED_COMMUNICATIONS_KEY = 'required_communication_campaigns_v1';/);
  assert.match(worker, /error: "category_in_use_by_required_campaign"/);
  assert.match(worker, /\}, 409\);/);
  assert.match(worker, /error: "required_campaign_check_failed"/);
  assert.match(worker, /\}, 503\);/);

  // The extracted legacy helpers and constants are gone from the monolith.
  assert.doesNotMatch(worker, /sanitizeCommunicationCategories_/);
  assert.doesNotMatch(worker, /loadCommunicationCategories_/);
  assert.doesNotMatch(worker, /var COMMUNICATION_CATEGORIES_KEY/);
  assert.doesNotMatch(worker, /var DEFAULT_COMMUNICATION_CATEGORIES/);
});

test('validation and the required-campaign guard run before any category save', () => {
  const post = worker.slice(worker.indexOf('const payload = await req.json()'));
  const validateAt = post.indexOf('validateCommunicationCategoriesSubmission');
  const guardAt = post.indexOf('category_in_use_by_required_campaign');
  const saveAt = post.indexOf('saveCommunicationCategories');
  const auditAt = post.indexOf('"update_communication_categories"');
  assert.ok(validateAt >= 0 && guardAt > validateAt && saveAt > guardAt && auditAt > saveAt,
    'Order must be: validate -> required-campaign 409 guard -> save -> audit');
});

test('Live and Practice Mode share the same validated canonical category', () => {
  const create = communications.slice(communications.indexOf('if (path === "/admin/communications/create")'));
  const resolveAt = create.indexOf('resolveCommunicationCategory(configuredCategories, body.category)');
  const rejectAt = create.indexOf('error: "invalid_category", allowed_categories: configuredCategories');
  const assignAt = create.indexOf('body.category = canonicalCategory');
  const practiceAt = create.indexOf('if (isPracticeMode_(env)) {');
  const practiceAuditAt = create.indexOf('"communication_create_practice"');
  const gasAt = create.indexOf('gasPostFormJson');
  assert.ok(resolveAt >= 0 && rejectAt > resolveAt && assignAt > rejectAt && practiceAt > assignAt,
    'Category must be resolved, rejected, and canonicalized before the mode branch');
  assert.match(create, /const configuredCategories = await loadCommunicationCategories\(env\);/);
  assert.ok(practiceAuditAt > practiceAt && gasAt > practiceAt, 'Both Practice and Live logging paths remain');
});


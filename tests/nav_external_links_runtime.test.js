// Focused runtime parity comparison for GET/POST /admin/nav_external_links.
// Exercises the real handler through BOTH the legacy Worker (src/worker.js) and
// the canonical public entry point (src/index.js), using each entry point's own
// recorded baseline, plus synthetic sessions and an in-memory KV.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const root = path.resolve(__dirname, '..', '..');
const WORKER_URL = pathToFileURL(path.join(root, 'cf-redcake/red-cake-77d5/src/worker.js')).href;
const INDEX_URL = pathToFileURL(path.join(root, 'cf-redcake/red-cake-77d5/src/index.js')).href;

const NAV = '/admin/nav_external_links';
const ALLOWED_ORIGIN = 'https://admin.example.com';
const DISALLOWED_ORIGIN = 'https://evil.example.com';
const EXP = Date.now() + 60 * 60 * 1000;
const LINK_BODY = { links: [{ label: 'New', url: 'https://example.org/new' }] };

// Records raw put() options so "absent" (undefined) can be distinguished from {}.
class FakeKV {
  constructor(seed = {}) {
    this.map = new Map(Object.entries(seed).map(([k, v]) => [k, typeof v === 'string' ? v : JSON.stringify(v)]));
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
    this.puts.push({ key: String(key), options });
    this.map.set(String(key), String(value));
  }
  async delete(key) { this.map.delete(String(key)); }
}

function seed(mode = 'live') {
  return {
    'system:mode:v1': { mode },
    'admin:sessions:super-sid': { email: 'boss@school.org', role: 'super_admin', exp: EXP },
    'admin:sessions:editor-sid': { email: 'teacher@school.org', role: 'editor', exp: EXP },
    'admin:sessions:viewas-sid': { email: 'boss@school.org', role: 'super_admin', exp: EXP, view_as_email: 'teacher@school.org' },
    'external_nav_links_v1': { links: [{ label: 'Default', url: 'https://example.org/x' }] }
  };
}

function makeEnv(mode = 'live') {
  return {
    ROSTER: new FakeKV(seed(mode)),
    ADMIN_TOKEN: 'internal-token',
    ADMIN_ALLOWLIST: 'boss@school.org',
    ORIGIN_OK: ALLOWED_ORIGIN
  };
}

function makeRequest(pathname, { method = 'GET', sid = '', token = '', origin = '', body = null } = {}) {
  const headers = new Headers();
  if (sid) headers.set('x-admin-session', sid);
  if (token) headers.set('x-admin-token', token);
  if (origin) headers.set('origin', origin);
  if (body != null) headers.set('content-type', 'application/json');
  return new Request(`https://worker.example${pathname}`, {
    method,
    headers,
    body: body == null ? undefined : JSON.stringify(body)
  });
}

const CTX = { waitUntil() {} };

async function call(worker, options, { mode = 'live', env } = {}) {
  const useEnv = env || makeEnv(mode);
  const response = await worker.fetch(makeRequest(NAV, options), useEnv, CTX);
  const text = await response.text();
  let body = null;
  try { body = text ? JSON.parse(text) : null; } catch { body = text; }
  return { status: response.status, headers: response.headers, body, env: useEnv };
}

async function entryPoints() {
  const nonce = `${Date.now()}-${Math.random()}`;
  const legacy = (await import(`${WORKER_URL}?v=${nonce}`)).default;
  const canonical = (await import(`${INDEX_URL}?v=${nonce}`)).default;
  return { legacy, canonical };
}

// Each entry point is checked against its own baseline: the canonical index.js
// entry intercepts View-as writes before the legacy preamble, so its read-only
// body omits view_as_email while the legacy Worker includes it.
const ENTRIES = [
  { key: 'legacy', label: 'legacy worker.js', viewAsHasEmail: true },
  { key: 'canonical', label: 'canonical index.js', viewAsHasEmail: false }
];

test('nav_external_links preserves status, body, headers and authorization on both entry points', async () => {
  const points = await entryPoints();
  for (const entry of ENTRIES) {
    const worker = points[entry.key];
    const at = (m) => `${entry.label} / ${m}`;

    const opt = await call(worker, { method: 'OPTIONS', origin: ALLOWED_ORIGIN });
    assert.equal(opt.status, 204, at('OPTIONS status'));
    assert.equal(opt.headers.get('access-control-allow-origin'), ALLOWED_ORIGIN, at('OPTIONS ACAO'));
    assert.equal(opt.headers.get('access-control-allow-credentials'), 'true', at('OPTIONS credentials'));
    assert.match(opt.headers.get('access-control-allow-methods') || '', /GET,POST,OPTIONS/, at('OPTIONS methods'));

    for (const [who, opts] of [['super', { sid: 'super-sid' }], ['token', { token: 'internal-token' }], ['editor', { sid: 'editor-sid' }]]) {
      const r = await call(worker, opts);
      assert.equal(r.status, 200, at(`GET ${who}`));
      assert.deepEqual(r.body, { ok: true, links: [{ label: 'Default', url: 'https://example.org/x' }], count: 1 }, at(`GET ${who}`));
    }

    const unauth = await call(worker, { method: 'POST', body: LINK_BODY });
    assert.equal(unauth.status, 401, at('POST unauth'));
    assert.deepEqual(unauth.body, { ok: false, error: 'no_session' }, at('POST unauth'));

    const superPost = await call(worker, { method: 'POST', sid: 'super-sid', body: LINK_BODY });
    assert.equal(superPost.status, 200, at('POST super'));
    assert.deepEqual(superPost.body.links, [{ label: 'New', url: 'https://example.org/new' }], at('POST super links'));
    assert.equal(superPost.body.count, 1, at('POST super count'));
    assert.equal(typeof superPost.body.ts, 'number', at('POST super ts'));

    for (const [who, opts] of [['editor', { sid: 'editor-sid' }], ['token', { token: 'internal-token' }]]) {
      const r = await call(worker, { method: 'POST', ...opts, body: LINK_BODY });
      assert.equal(r.status, 403, at(`POST ${who}`));
      assert.deepEqual(r.body, { ok: false, error: 'forbidden_role' }, at(`POST ${who}`));
    }

    const viewAs = await call(worker, { method: 'POST', sid: 'viewas-sid', body: LINK_BODY });
    assert.equal(viewAs.status, 403, at('POST view-as'));
    assert.equal(viewAs.body.error, 'view_as_read_only', at('POST view-as'));
    if (entry.viewAsHasEmail) {
      assert.equal(viewAs.body.view_as_email, 'teacher@school.org', at('POST view-as email'));
    } else {
      assert.equal(viewAs.body.view_as_email, undefined, at('POST view-as email'));
    }

    const put = await call(worker, { method: 'PUT', origin: ALLOWED_ORIGIN });
    assert.equal(put.status, 405, at('PUT'));
    assert.deepEqual(put.body, { ok: false, error: 'method_not_allowed' }, at('PUT'));
    assert.equal(put.headers.get('access-control-allow-origin'), ALLOWED_ORIGIN, at('PUT CORS'));

    const badNoSession = await call(worker, { method: 'POST', origin: DISALLOWED_ORIGIN, body: LINK_BODY });
    assert.equal(badNoSession.status, 403, at('POST bad-origin no-session'));
    assert.deepEqual(badNoSession.body, { ok: false, error: 'origin_forbidden' }, at('POST bad-origin no-session'));
    assert.equal(badNoSession.headers.get('access-control-allow-origin'), null, at('POST bad-origin no-session CORS'));

    const badWithSession = await call(worker, { method: 'POST', sid: 'super-sid', origin: DISALLOWED_ORIGIN, body: LINK_BODY });
    assert.equal(badWithSession.status, 403, at('POST bad-origin super'));
    assert.deepEqual(badWithSession.body, { ok: false, error: 'origin_forbidden' }, at('POST bad-origin super'));
  }
});

test('nav_external_links writes config with absent options and audit {} in Live and Practice', async () => {
  const points = await entryPoints();
  for (const entry of ENTRIES) {
    const worker = points[entry.key];
    for (const mode of ['live', 'practice']) {
      const at = `${entry.label} / ${mode}`;
      const r = await call(worker, { method: 'POST', sid: 'super-sid', body: LINK_BODY }, { mode });
      assert.equal(r.status, 200, at);

      const config = r.env.ROSTER.puts.find((p) => p.key === 'external_nav_links_v1');
      assert.ok(config, `${at}: config write present`);
      assert.equal(config.options, undefined, `${at}: config write has absent options`);
      assert.equal(config.key.startsWith('practice:v1:'), false, `${at}: config key not practice-prefixed`);
      const stored = JSON.parse(r.env.ROSTER.map.get('external_nav_links_v1'));
      assert.deepEqual(stored.links, [{ label: 'New', url: 'https://example.org/new' }], at);

      const audit = r.env.ROSTER.puts.find((p) => p.key.startsWith('audit:'));
      assert.ok(audit, `${at}: audit write present`);
      assert.deepEqual(audit.options, {}, `${at}: audit write options {}`);
      assert.equal(audit.key.startsWith('practice:v1:'), false, `${at}: audit key not practice-prefixed`);
      const record = JSON.parse(r.env.ROSTER.map.get(audit.key));
      assert.equal(record.action, 'update_external_nav_links', at);
      assert.equal(record.practice, false, at);
      assert.deepEqual(record.payload, { count: 1 }, at);
    }
  }
});

test('nav_external_links retains the full normalized Unicode URL (>2048 chars) on POST, and GET keeps existing normalization', async () => {
  const points = await entryPoints();
  const rawUrl = 'https://example.org/' + '\u00e9'.repeat(1000);
  const normalized = new URL(rawUrl).href;
  assert.ok(normalized.length > 2048, 'normalized URL must exceed 2048 characters');

  for (const entry of ENTRIES) {
    const worker = points[entry.key];
    const at = entry.label;
    const env = makeEnv('live');

    const post = await call(worker, { method: 'POST', sid: 'super-sid', body: { links: [{ label: 'Unicode', url: rawUrl }] } }, { env });
    assert.equal(post.status, 200, at);
    assert.equal(post.body.links.length, 1, at);
    assert.equal(post.body.links[0].url, normalized, `${at}: POST response retains full normalized URL`);
    assert.ok(post.body.links[0].url.length > 2048, `${at}: POST response URL length`);

    const stored = JSON.parse(env.ROSTER.map.get('external_nav_links_v1'));
    assert.equal(stored.links[0].url, normalized, `${at}: stored document retains full normalized URL`);
    assert.ok(stored.links[0].url.length > 2048, `${at}: stored document URL length`);

    // GET re-runs sanitizeExternalLinks, which slices the raw value to 2048
    // before normalizing — the pre-existing (truncating) behavior is preserved.
    const get = await call(worker, { sid: 'super-sid' }, { env });
    assert.equal(get.status, 200, at);
    assert.equal(get.body.links[0].url, new URL(normalized.slice(0, 2048)).href, `${at}: GET keeps existing slice-then-normalize behavior`);
    assert.notEqual(get.body.links[0].url, normalized, `${at}: GET does not return the un-truncated URL`);
  }
});

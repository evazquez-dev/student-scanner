// EAGLENEST_UNIFIED_ADVISORY_TEST_FIX_V1
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { mock } = require('node:test');

const workerPath = path.resolve(__dirname, '../../cf-redcake/red-cake-77d5/src/worker.js');
const indexPath = path.join(path.dirname(workerPath), 'index.js');
const workerSource = fs.readFileSync(workerPath, 'utf8');
const indexSource = fs.readFileSync(indexPath, 'utf8');
const visitorRouteSource = fs.readFileSync(path.join(path.dirname(workerPath), 'routes/visitor-desk.js'), 'utf8');
const legacyDismissalSource = fs.readFileSync(path.join(path.dirname(workerPath), 'routes/legacy-early-dismissal.js'), 'utf8');
const visitorDeskSource = fs.readFileSync(path.join(path.dirname(workerPath), 'durable-objects/visitor-desk.js'), 'utf8');
const wrangler = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../cf-redcake/red-cake-77d5/wrangler.jsonc'), 'utf8'));

async function loadWorker() {
  const src = workerSource
    // The test loads an instrumented Worker from a data: URL, which has no
    // filesystem base. Resolve every relative static import against worker.js.
    .replace(/^(import[ \t]+[^;\r\n]*?\bfrom[ \t]*)(['"])(\.{1,2}\/[^'"\r\n]+)\2/gm,
      (_match, prefix, _quote, specifier) =>
        prefix + JSON.stringify(pathToFileURL(path.resolve(path.dirname(workerPath), specifier)).href))
    .replace('export {\n', 'export {\n  allowedCorsOrigin_,\n  badAdminMutationOrigin_,\n  parseReturningPassScan_,\n  returningPhotoCurrent_,\n  visitorGasProfilePayload_,\n  visitorGasVisitPayload_,\n  visitorNycMonth_,\n  visitorPhotoKey_,\n  visitorRecordPolicy,\n');
  return import(`data:text/javascript;base64,${Buffer.from(src).toString('base64')}`);
}

class FakeStorage {
  constructor() {
    this.map = new Map();
    this.alarmAt = 0;
  }
  async get(key) { return structuredClone(this.map.get(key)); }
  async put(key, value) {
    if (key && typeof key === 'object' && !(key instanceof String)) {
      Object.entries(key).forEach(([k, v]) => this.map.set(k, v));
      return;
    }
    this.map.set(key, value);
  }
  async delete(key) {
    if (Array.isArray(key)) {
      key.forEach((k) => this.map.delete(k));
      return;
    }
    this.map.delete(key);
  }
  async list(opts = {}) {
    const prefix = opts.prefix || '';
    const out = new Map();
    for (const [k, v] of this.map.entries()) {
      if (!prefix || k.startsWith(prefix)) out.set(k, v);
      if (opts.limit && out.size >= opts.limit) break;
    }
    return out;
  }
  async setAlarm(ms) { this.alarmAt = ms; }
}

class FakeState {
  constructor(storage = new FakeStorage()) { this.storage = storage; }
  blockConcurrencyWhile(fn) { return fn(); }
}

class FakeR2 {
  constructor({ failPut = false } = {}) {
    this.failPut = failPut;
    this.map = new Map();
    this.deleted = [];
    this.reads = [];
  }
  async put(key, body, opts) {
    if (this.failPut) throw new Error('r2 down');
    this.map.set(key, { body, opts });
  }
  async get(key) {
    this.reads.push(key);
    const rec = this.map.get(key);
    return rec ? { body: new Blob([rec.body]), httpMetadata: { contentType: 'image/jpeg' } } : null;
  }
  async delete(key) {
    this.deleted.push(key);
    this.map.delete(key);
  }
}

function req(pathname, body) {
  return new Request(`https://visitor.local${pathname}`, {
    method: body ? 'POST' : 'GET',
    headers: body ? { 'content-type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined
  });
}

async function doJson(instance, pathname, body) {
  const resp = await instance.fetch(req(pathname, body));
  const data = await resp.json();
  return { resp, data };
}

function doStub(instance) {
  return {
    idFromName() { return 'visitor-global'; },
    get() {
      return {
        fetch(url, init) {
          return instance.fetch(new Request(url, init));
        }
      };
    }
  };
}

function ctx() {
  return { waitUntil(p) { if (p && typeof p.catch === 'function') p.catch(() => {}); } };
}

const workerOrigin = 'https://worker.example';
const deskOrigin = 'https://eaglenest.example.org';

function visitorRequests(entry, instance, { onDoRequest, r2 = new FakeR2() } = {}) {
  const roster = new Map([['system:mode:v1', JSON.stringify({ mode: 'practice' })]]);
  const audits = [];
  const calls = [];
  const env = {
    ORIGIN_OK: deskOrigin,
    ADMIN_TOKEN: 'admin-token',
    VISITOR_PRINT_AGENT_TOKEN: 'print-agent-token',
    VISITOR_PHOTOS: r2,
    VISITOR_DESK_DO: {
      idFromName(name) {
        assert.equal(name, 'GLOBAL');
        return name;
      },
      get() {
        return doStub({
          async fetch(request) {
            const url = new URL(request.url);
            const call = {
              path: url.pathname + url.search,
              method: request.method,
              body: request.body ? await request.clone().json() : null
            };
            calls.push(call);
            return onDoRequest?.(call) ?? instance.fetch(request);
          }
        }).get();
      }
    },
    ROSTER: {
      async get(key, options) {
        const value = roster.get(key) ?? null;
        return options?.type === 'json' ? JSON.parse(value) : value;
      },
      async put(key, value) {
        audits.push({ key, ...JSON.parse(value) });
      }
    }
  };
  const pending = [];
  const context = { waitUntil(promise) { pending.push(promise); } };
  return {
    env, roster, audits, calls, pending,
    send(pathname, { headers = {}, body, method = body === undefined ? 'GET' : 'POST' } = {}) {
      const requestHeaders = new Headers({ origin: deskOrigin, ...headers });
      if (body !== undefined) requestHeaders.set('content-type', 'application/json');
      return entry.fetch(new Request(workerOrigin + pathname, {
        method, headers: requestHeaders, body: body === undefined ? undefined : JSON.stringify(body)
      }), env, context);
    },
    fetch(request) { return entry.fetch(request, env, context); }
  };
}

function fakeJpeg(bytes = 64) {
  const arr = new Uint8Array(bytes);
  arr[0] = 0xff;
  arr[1] = 0xd8;
  arr[2] = 0xff;
  arr[3] = 0xe0;
  return arr;
}

async function pairKiosk(instance) {
  const code = await doJson(instance, '/create_pair_code', { actor_email: 'security@example.org', label: 'iPad' });
  assert.equal(code.data.ok, true);
  const pair = await doJson(instance, '/pair', { code: code.data.code, label: 'iPad', ip: '192.0.2.10' });
  assert.equal(pair.data.ok, true);
  return pair.data.kiosk_credential;
}

async function pairedKioskVisit(instance, visitor = {}) {
  const credential = await pairKiosk(instance);
  const payload = {
    visitor_first_name: 'Retry',
    visitor_last_name: 'Guest',
    date_of_birth: '1980-01-01',
    visitor_type: 'school_guest',
    purpose: 'meeting',
    ...visitor
  };
  const submit = await doJson(instance, '/submit', { kiosk_credential: credential, dedupe_key: 'same-submit', visitor: payload });
  assert.equal(submit.data.ok, true);
  return { credential, visit: submit.data.visit, dedupe: 'same-submit' };
}

(async () => {
  const mod = await loadWorker();
  const { default: entry, VisitorDeskDO } = await import(pathToFileURL(indexPath).href);
  const worker = await import(pathToFileURL(workerPath).href);
  assert.equal(VisitorDeskDO, worker.VisitorDeskDO);
  assert.equal(VisitorDeskDO.name, 'VisitorDeskDO');

  {
    const { send, calls, audits, pending } = visitorRequests(entry);
    const fallback = mock.method(worker.default, 'fetch');
    const devicePaths = [
      '/visitor/kiosk/pair',
      '/visitor/kiosk/submit',
      '/visitor/kiosk/photo',
      '/visitor/kiosk/returning_scan',
      '/visitor/kiosk/returning_checkout',
      '/visitor/kiosk/badge_checkout',
      '/visitor/kiosk/idnyc_diagnostics',
      '/visitor/print-agent/claim',
      '/visitor/print-agent/complete',
      '/visitor/print-agent/photo'
    ];
    for (const devicePath of devicePaths) {
      const isKiosk = devicePath.startsWith('/visitor/kiosk/');
      const response = await send(devicePath, {
        method: 'PUT',
        headers: { 'x-visitor-print-agent': 'print-agent-token' }
      });
      assert.equal(response.status, 405, devicePath);
      assert.deepEqual(await response.json(), { ok: false, error: 'method_not_allowed' }, devicePath);
      assert.equal(response.headers.get('access-control-allow-origin'), isKiosk ? deskOrigin : null, devicePath);
      assert.equal(response.headers.get('access-control-allow-credentials'), null, devicePath);
    }
    assert.equal(fallback.mock.callCount(), 0, 'all ten device paths dispatch directly');

    for (const unknownPath of ['/visitor/kiosk/unknown', '/visitor/print-agent/claim/']) {
      const response = await send(unknownPath);
      assert.equal(response.status, 200, unknownPath);
      assert.deepEqual(await response.json(), { error: 'forbidden' }, unknownPath);
      assert.equal(response.headers.get('access-control-allow-origin'), deskOrigin, unknownPath);
    }

    for (const [devicePath, credentialHeader] of [
      ['/visitor/kiosk/submit', 'x-visitor-kiosk'],
      ['/visitor/print-agent/claim', 'x-visitor-print-agent']
    ]) {
      const headers = {
        'access-control-request-method': 'POST',
        'access-control-request-headers': `content-type, ${credentialHeader}`
      };
      const response = await send(devicePath, { method: 'OPTIONS', headers });
      assert.equal(response.status, 204);
      assert.equal(await response.text(), '');
      assert.equal(response.headers.get('access-control-allow-origin'), deskOrigin);
      assert.equal(response.headers.get('access-control-allow-credentials'), null);
      assert.equal(response.headers.get('access-control-allow-methods'), 'GET,POST,OPTIONS');
      assert.ok(response.headers.get('access-control-allow-headers').split(/,\s*/).includes(credentialHeader));
      assert.equal(response.headers.get('vary'), 'Origin');

      const denied = await send(devicePath, {
        method: 'OPTIONS',
        headers: { ...headers, origin: 'https://unconfigured.example.org' }
      });
      assert.equal(denied.status, 403);
      assert.equal(denied.headers.get('access-control-allow-origin'), null);
      assert.equal(denied.headers.get('vary'), 'Origin');
    }
    assert.deepEqual(fallback.mock.calls.map(({ arguments: [request] }) => [
      request.method, new URL(request.url).pathname
    ]), [
      ['GET', '/visitor/kiosk/unknown'],
      ['GET', '/visitor/print-agent/claim/'],
      ['OPTIONS', '/visitor/kiosk/submit'],
      ['OPTIONS', '/visitor/kiosk/submit'],
      ['OPTIONS', '/visitor/print-agent/claim'],
      ['OPTIONS', '/visitor/print-agent/claim']
    ]);
    fallback.mock.restore();
    assert.deepEqual(calls, []);
    assert.deepEqual(audits, []);
    assert.deepEqual(pending, []);
  }

  {
    assert.equal(fs.existsSync(path.resolve(__dirname, '../../cf-redcake/.env.production')), false, 'local production secret file must not be packaged');
    const photoBinding = (wrangler.r2_buckets || []).find((b) => b.binding === 'VISITOR_PHOTOS');
    assert.ok(photoBinding, 'wrangler.jsonc should define VISITOR_PHOTOS R2 binding');
    assert.equal(photoBinding.bucket_name, 'eaglenest-visitor-photos');
    assert.equal(wrangler.durable_objects.bindings.find((b) => b.name === 'VISITOR_DESK_DO')?.class_name, VisitorDeskDO.name);
    assert.ok(wrangler.migrations.find((m) => m.tag === 'v7')?.new_sqlite_classes.includes(VisitorDeskDO.name));
  }

  {
    const visitorHttpSource = workerSource + indexSource + visitorRouteSource + legacyDismissalSource;
    assert.doesNotMatch(visitorHttpSource, /student_pickup/, 'Visitor Worker must not expose Visitor Student Pickup behavior');
    assert.doesNotMatch(visitorDeskSource, /student_pickup/, 'Visitor Desk state must not include Student Pickup behavior');
    assert.doesNotMatch(visitorHttpSource, /\/admin\/visitor\/link_student/, 'Visitor student-link route must be removed');
    assert.doesNotMatch(visitorHttpSource, /\/admin\/visitor\/student_search/, 'Visitor student search route must be removed');
    assert.doesNotMatch(visitorHttpSource, /\/admin\/visitor\/student_pickup_complete/, 'Visitor pickup route must be removed');
    assert.doesNotMatch(visitorDeskSource, /\/pickup_begin|\/pickup_complete|\/pickup_fail/, 'VisitorDeskDO pickup routes must be removed');
    assert.match(legacyDismissalSource, /function\s+applyEarlyDismissalEntries_/, 'standalone Early Dismissal helper must remain');
  }

  {
    const { sanitizeVisitorPatch_, sanitizeVisitorVerification_ } = mod.visitorRecordPolicy;
    const patch = sanitizeVisitorPatch_({ visitor_first_name: 'Maria' });
    assert.deepEqual(patch, { visitor_first_name: 'Maria' });
    assert.equal(Object.prototype.hasOwnProperty.call(patch, 'student_osis'), false);

    const clear = sanitizeVisitorPatch_({ destination: null });
    assert.deepEqual(clear, { destination: '' });

    const dob = sanitizeVisitorPatch_({ date_of_birth: '1980-01-02' });
    assert.deepEqual(dob, { date_of_birth: '1980-01-02' });

    const badDob = sanitizeVisitorPatch_({ date_of_birth: '1980-02-31' });
    assert.deepEqual(badDob, { date_of_birth: '' });

    const verification = sanitizeVisitorVerification_({ id_verified: false }, 'security@example.org');
    assert.equal(verification.id_verified, false);
    assert.equal(verification.id_verified_at, '');
    assert.equal(verification.id_verified_by, '');
    assert.equal(verification.id_document_type, '');
  }

  {
    const instance = new VisitorDeskDO(new FakeState(), {});
    await instance.ready;
    const missingDob = await doJson(instance, '/staff_create', {
      actor_email: 'security@example.org',
      visitor: {
        visitor_first_name: 'Missing',
        visitor_last_name: 'DOB',
        visitor_type: 'school_guest',
        purpose: 'meeting'
      }
    });
    assert.equal(missingDob.resp.status, 400);
    assert.equal(missingDob.data.missing.includes('date_of_birth'), true);

    const futureDob = await doJson(instance, '/staff_create', {
      actor_email: 'security@example.org',
      visitor: {
        visitor_first_name: 'Future',
        visitor_last_name: 'DOB',
        date_of_birth: '2099-01-01',
        visitor_type: 'school_guest',
        purpose: 'meeting'
      }
    });
    assert.equal(futureDob.resp.status, 400);
    assert.equal(futureDob.data.missing.includes('date_of_birth_future'), true);
  }

  {
    const env = { ORIGIN_OK: 'https://eaglenest.example.org, https://other.example.org/' };
    const good = new Request('https://worker.example/admin/visitor/state', { headers: { origin: 'https://eaglenest.example.org' } });
    const bad = new Request('https://worker.example/admin/visitor/state', { method: 'POST', headers: { origin: 'https://evil.example.org' } });
    assert.equal(mod.allowedCorsOrigin_(good, env), 'https://eaglenest.example.org');
    assert.equal(mod.allowedCorsOrigin_(bad, env), '');
    assert.equal(mod.badAdminMutationOrigin_(bad, env, '/admin/visitor/state'), true);
  }

  {
    const payload = mod.visitorGasVisitPayload_({
      visit_id: 'vis_1',
      photo_id: 'photo_safe',
      photo_base64: 'data:image/jpeg;base64,abc',
      image_data: 'raw-bytes',
      image_base64: 'abc',
      date_of_birth: '1980-01-01',
      badge_checkout_token: 'secret',
      returning_claim: 'claim_secret',
      returning_pass_token: 'ENVISITOR:secret'
    });
    assert.deepEqual(payload, { visit_id: 'vis_1', photo_id: 'photo_safe', date_of_birth: '1980-01-01' });

    const profilePayload = mod.visitorGasProfilePayload_({
      profile_id: 'vprof_1',
      visitor_first_name: 'Parent',
      visitor_last_name: 'Guest',
      date_of_birth: '1980-01-01',
      visitor_type: 'parent_guardian',
      credential_hash: 'hash_only',
      plaintext_token: 'ENVISITOR:do-not-store',
      qr_text: 'ENVISITOR:do-not-store',
      latest_photo_id: 'photo_abc',
      latest_photo_month: '2026-08'
    });
    assert.equal(profilePayload.credential_hash, 'hash_only');
    assert.equal(JSON.stringify(profilePayload).includes('ENVISITOR'), false, 'GAS profile payload must not include plaintext reusable token');
    assert.equal(JSON.stringify(profilePayload).includes('do-not-store'), false, 'GAS profile payload must strip transient QR text');
    assert.equal(mod.parseReturningPassScan_(`ENVISITOR:${'A'.repeat(64)}`).ok, true);
    assert.equal(mod.parseReturningPassScan_('ENVISIT:' + 'A'.repeat(43)).ok, false);
  }

  {
    const state = new FakeState();
    const instance = new VisitorDeskDO(state, {
      VISITOR_GAS_URL: 'https://visitor-gas.invalid/exec',
      VISITOR_GAS_SHARED_SECRET: 'test-secret'
    });
    await instance.ready;
    const originalFetch = global.fetch;
    global.fetch = async () => new Response(JSON.stringify({ ok: false, error: 'gas_down' }), { status: 503 });
    const created = await doJson(instance, '/staff_create', {
      actor_email: 'security@example.org',
      direct_admit: true,
      visitor: {
        visitor_first_name: 'John',
        visitor_last_name: 'Smith',
        date_of_birth: '1980-01-01',
        visitor_type: 'vendor_contractor',
        purpose: 'meeting',
        photo_required_override: true
      }
    });
    assert.equal(created.data.ok, true);
    await instance.alarm();
    let jobs = await state.storage.list({ prefix: 'persist:' });
    assert.equal(jobs.size, 1);
    assert.equal([...jobs.values()][0].attempts, 1);

    const checkedOut = await doJson(instance, '/checkout', { visit_id: created.data.visit.visit_id, actor_email: 'security@example.org' });
    assert.equal(checkedOut.data.ok, true);
    jobs = await state.storage.list({ prefix: 'persist:' });
    assert.equal(jobs.size, 1);
    assert.equal([...jobs.values()][0].action, 'updateVisitorCheckOut');
    assert.equal([...jobs.values()][0].visit.status, 'checked_out');

    const repeated = await doJson(instance, '/checkout', { visit_id: created.data.visit.visit_id, actor_email: 'security@example.org' });
    assert.equal(repeated.data.ok, true);
    assert.equal(repeated.data.already, true);
    assert.equal((await state.storage.list({ prefix: 'persist:' })).size, 1);

    global.fetch = async () => new Response(JSON.stringify({ ok: true }), { status: 200 });
    await instance.alarm();
    assert.equal((await state.storage.list({ prefix: 'persist:' })).size, 0);
    global.fetch = originalFetch;
  }

  {
    const state = new FakeState();
    const instance = new VisitorDeskDO(state, {});
    await instance.ready;
    const code = await doJson(instance, '/create_pair_code', { actor_email: 'security@example.org', label: 'iPad' });
    const pair = await doJson(instance, '/pair', { code: code.data.code, label: 'iPad', ip: '192.0.2.10' });
    const direct = await doJson(instance, '/staff_create', {
      actor_email: 'security@example.org',
      direct_admit: true,
      visitor: {
        visitor_first_name: 'Temp',
        visitor_last_name: 'Badge',
        date_of_birth: '1980-01-01',
        visitor_type: 'school_guest',
        purpose: 'meeting',
        photo_required_override: true
      }
    });
    assert.equal(direct.data.visit.status, 'checked_in');
    assert.ok(direct.data.visit.badge_checkout_token);
    const r2 = new FakeR2();
    const { send, audits, calls, pending } = visitorRequests(entry, instance, { r2 });
    const storageWrites = ['put', 'delete', 'setAlarm'].map(method => mock.method(state.storage, method));
    const photoWrites = ['put', 'delete'].map(method => mock.method(r2, method));
    const submitPath = '/visitor/kiosk/submit';
    const visitor = {
      visitor_first_name: 'Retry',
      visitor_last_name: 'Guest',
      date_of_birth: '1980-01-01',
      visitor_type: 'school_guest',
      purpose: 'meeting'
    };
    const body = { visitor, dedupe_key: 'worker-submit' };
    const headers = { 'x-visitor-kiosk': pair.data.kiosk_credential };
    const methodDenied = await send(submitPath);
    assert.equal(methodDenied.status, 405);
    const missingCredential = await send(submitPath, { body });
    assert.equal(missingCredential.status, 401);
    assert.equal((await missingCredential.json()).error, 'kiosk_credential_required');
    assert.deepEqual(calls, []);
    const badHeaders = { 'x-visitor-kiosk': 'not-a-paired-kiosk' };
    const forbidden = await send(submitPath, { headers: badHeaders, body });
    assert.equal(forbidden.status, 403);
    assert.equal((await forbidden.json()).error, 'kiosk_forbidden');
    for (const write of [...storageWrites, ...photoWrites]) {
      assert.equal(write.mock.callCount(), 0);
      write.mock.restore();
    }
    assert.deepEqual(audits, []);
    assert.equal(pending.length, 0);

    const submission = await send(submitPath, { headers, body });
    assert.equal(submission.status, 200);
    assert.equal(submission.headers.get('access-control-allow-origin'), deskOrigin);
    assert.equal(submission.headers.get('access-control-allow-credentials'), null);
    const submitted = await submission.json();
    const replay = await send(submitPath, { headers, body });
    assert.equal(replay.status, 200);
    const duplicate = await replay.json();
    assert.equal(duplicate.duplicate, true);
    assert.equal(duplicate.visit.visit_id, submitted.visit.visit_id);
    assert.equal(pending.length, 1, 'duplicate submission does not schedule an audit');
    await Promise.all(pending);
    assert.equal(audits[0].action, 'visitor_submit');
    assert.equal(audits[0].payload.visit_id, submitted.visit.visit_id);
    assert.equal(audits[0].payload.duplicate, false);

    const checkoutPath = '/visitor/kiosk/badge_checkout';
    const rejectedCheckout = await send(checkoutPath, { headers: badHeaders, body: { qr_text: 'invalid' } });
    assert.equal(rejectedCheckout.status, 403, 'kiosk authorization precedes badge validation');
    assert.equal(calls.at(-1).path, '/kiosk_auth');
    const checkoutBody = { qr_text: `ENVISIT:${direct.data.visit.badge_checkout_token}` };
    const checkoutResp = await send(checkoutPath, { headers, body: checkoutBody });
    assert.equal(checkoutResp.status, 200);
    const checkout = await checkoutResp.json();
    assert.equal(checkout.visit.status, 'checked_out');
    const repeated = await send(checkoutPath, { headers, body: checkoutBody });
    assert.equal(repeated.status, 200);
    assert.equal((await repeated.json()).already, true);
    assert.deepEqual(calls.slice(-2), [
      { path: '/kiosk_auth', method: 'POST', body: { kiosk_credential: pair.data.kiosk_credential } },
      { path: '/checkout', method: 'POST', body: {
        checkout_token: direct.data.visit.badge_checkout_token, actor_email: 'visitor_kiosk'
      } }
    ]);
    assert.equal(pending.length, 3, 'both successful badge checkout responses schedule an audit');
    await Promise.all(pending);
    assert.deepEqual(audits.slice(1).map(({ action, who, payload }) => [action, who, payload.visit_id]), [
      ['visitor_badge_checkout', 'visitor_kiosk', direct.data.visit.visit_id],
      ['visitor_badge_checkout', 'visitor_kiosk', direct.data.visit.visit_id]
    ]);
    for (const audit of audits) {
      assert.match(audit.key, /^audit:/);
      assert.equal(audit.practice, false);
      assert.equal(JSON.stringify(audit).includes(direct.data.visit.badge_checkout_token), false);
    }
  }

  {
    const state = new FakeState();
    const instance = new VisitorDeskDO(state, {});
    await instance.ready;
    const { credential, visit, dedupe } = await pairedKioskVisit(instance, {
      visitor_first_name: 'Returning',
      visitor_middle_name: 'Q',
      visitor_last_name: 'Parent',
      visitor_type: 'parent_guardian',
      purpose: 'meeting',
      returning_opt_in: true
    });
    const otherCredential = await pairKiosk(instance);
    const photoRequest = {
      visit_id: visit.visit_id,
      kiosk_credential: credential,
      dedupe_key: dedupe,
      source: 'kiosk_camera'
    };
    for (const invalid of [{ kiosk_credential: otherCredential }, { dedupe_key: 'wrong-submit' }]) {
      const denied = await doJson(instance, '/authorize_photo', { ...photoRequest, ...invalid });
      assert.equal(denied.resp.status, 403);
      assert.equal(denied.data.error, 'photo_visit_forbidden');
    }
    const authorized = await doJson(instance, '/authorize_photo', photoRequest);
    assert.equal(authorized.resp.status, 200);
    assert.equal(authorized.data.visit.visit_id, visit.visit_id);
    assert.equal(authorized.data.old_photo_id, '');

    const photoId = 'photo_' + 'a'.repeat(40);
    const attached = await doJson(instance, '/attach_photo', {
      ...photoRequest,
      photo_id: photoId
    });
    assert.equal(attached.data.ok, true);
    const admitted = await doJson(instance, '/admit', { visit_id: visit.visit_id, actor_email: 'security@example.org' });
    assert.equal(admitted.data.ok, true);
    const afterAdmission = await doJson(instance, '/authorize_photo', photoRequest);
    assert.equal(afterAdmission.resp.status, 403);
    assert.equal(afterAdmission.data.error, 'photo_visit_forbidden');
    assert.match(admitted.data.returning_pass.qr_text, /^ENVISITOR:[A-Za-z0-9_-]{64,220}$/);
    assert.equal(admitted.data.profile.visitor_type, 'parent_guardian');
    assert.equal(admitted.data.profile.latest_photo_id, photoId);
    assert.equal(admitted.data.profile.latest_photo_month, mod.visitorNycMonth_(new Date().toISOString()));
    const plaintextToken = admitted.data.returning_pass.qr_text.slice('ENVISITOR:'.length);
    const storageJson = JSON.stringify([...state.storage.map.entries()]);
    assert.equal(storageJson.includes(admitted.data.returning_pass.qr_text), false, 'DO storage must not persist ENVISITOR plaintext');
    assert.equal(storageJson.includes(plaintextToken), false, 'DO storage must not persist reusable token plaintext');
    assert.equal(storageJson.includes('profile_cred:'), true, 'DO storage should index only a hashed credential');

    const r2 = new FakeR2();
    await r2.put(mod.visitorPhotoKey_(photoId), fakeJpeg(), { httpMetadata: { contentType: 'image/jpeg' } });
    const env = { VISITOR_DESK_DO: doStub(instance), VISITOR_PHOTOS: r2 };
    assert.equal((await mod.returningPhotoCurrent_(env, admitted.data.profile)).current, true);
    assert.equal((await mod.returningPhotoCurrent_({ VISITOR_PHOTOS: new FakeR2() }, admitted.data.profile)).reason, 'photo_expired');
    assert.equal((await mod.returningPhotoCurrent_(env, { ...admitted.data.profile, latest_photo_month: '2026-01' })).reason, 'photo_month_stale');
    await doJson(instance, '/checkout', { visit_id: admitted.data.visit.visit_id, actor_email: 'security@example.org' });

    const scanResp = await entry.fetch(new Request('https://worker.example/visitor/kiosk/returning_scan', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-visitor-kiosk': credential },
      body: JSON.stringify({ qr_text: admitted.data.returning_pass.qr_text })
    }), env, ctx());
    const scan = await scanResp.json();
    assert.equal(scanResp.status, 200);
    assert.equal(scan.mode, 'checkin');
    assert.equal(scan.photo_current, true, 'current-month profile photo with live R2 object should be reusable');
    assert.equal(JSON.stringify(scan).includes(plaintextToken), false, 'kiosk scan response must not echo reusable token');

    const returningVisitor = {
      visitor_first_name: scan.profile.visitor_first_name,
      visitor_middle_name: scan.profile.visitor_middle_name,
      visitor_last_name: scan.profile.visitor_last_name,
      date_of_birth: scan.profile.date_of_birth,
      visitor_type: 'parent_guardian',
      purpose: 'meeting',
      returning_claim: scan.claim
    };
    const wrongKiosk = await doJson(instance, '/submit', {
      kiosk_credential: otherCredential,
      dedupe_key: 'returning-claim-submit',
      visitor: returningVisitor
    });
    assert.equal(wrongKiosk.resp.status, 403);
    assert.equal(wrongKiosk.data.error, 'kiosk_forbidden');
    assert.equal((await state.storage.get(`return_claim:${scan.claim}`)).used_at, '');

    const returningSubmit = await entry.fetch(new Request('https://worker.example/visitor/kiosk/submit', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-visitor-kiosk': credential },
      body: JSON.stringify({
        dedupe_key: 'returning-claim-submit',
        visitor: returningVisitor
      })
    }), env, ctx());
    const returningData = await returningSubmit.json();
    assert.equal(returningSubmit.status, 200);
    assert.equal(returningData.visit.visitor_profile_id, admitted.data.profile.profile_id);
    assert.equal(returningData.visit.photo_id, photoId);
    assert.equal(returningData.visit.photo_source, 'returning_profile_reuse');
    assert.equal(r2.map.size, 1, 'reused monthly photo should not upload a duplicate JPEG');
    assert.ok((await state.storage.get(`return_claim:${scan.claim}`)).used_at);

    const replay = await doJson(instance, '/submit', {
      kiosk_credential: credential,
      dedupe_key: 'returning-claim-submit',
      visitor: returningVisitor
    });
    assert.equal(replay.data.duplicate, true);
    assert.equal(replay.data.visit.visit_id, returningData.visit.visit_id);

    const reusedClaimAgain = await doJson(instance, '/submit', {
      kiosk_credential: credential,
      dedupe_key: 'returning-claim-reuse',
      visitor: returningVisitor
    });
    assert.equal(reusedClaimAgain.resp.status, 409, 'returning check-in claims should be single-use after successful submit');
    assert.equal(reusedClaimAgain.data.error, 'returning_claim_used');

    const replacement = await entry.fetch(new Request(
      `${workerOrigin}/admin/visitor/photo?visit_id=${returningData.visit.visit_id}`, {
      method: 'POST',
      headers: {
        'content-type': 'image/jpeg',
        'x-admin-token': 'admin-token'
      },
      body: fakeJpeg()
    }), { ...env, ADMIN_TOKEN: 'admin-token' }, ctx());
    assert.equal(replacement.status, 200);
    const replacementData = await replacement.json();
    assert.equal(replacementData.old_photo_id, photoId);
    assert.equal(replacementData.old_photo_source, 'returning_profile_reuse');
    assert.notEqual(replacementData.visit.photo_id, photoId);
    assert.equal(r2.map.has(mod.visitorPhotoKey_(photoId)), true);
    assert.deepEqual(r2.deleted, []);

    const secondAdmit = await doJson(instance, '/admit', { visit_id: returningData.visit.visit_id, actor_email: 'security@example.org' });
    assert.equal(secondAdmit.data.ok, true);
    const activeScanResp = await entry.fetch(new Request('https://worker.example/visitor/kiosk/returning_scan', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-visitor-kiosk': credential },
      body: JSON.stringify({ qr_text: admitted.data.returning_pass.qr_text })
    }), env, ctx());
    const activeScan = await activeScanResp.json();
    assert.equal(activeScan.mode, 'active');
    assert.equal(activeScan.checkout_claim.startsWith('rclaim_'), true);
    const checkoutResp = await entry.fetch(new Request('https://worker.example/visitor/kiosk/returning_checkout', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-visitor-kiosk': credential },
      body: JSON.stringify({ checkout_claim: activeScan.checkout_claim })
    }), env, ctx());
    const checkoutData = await checkoutResp.json();
    assert.equal(checkoutResp.status, 200);
    assert.equal(checkoutData.visit.status, 'checked_out');

    const replaced = await doJson(instance, '/returning_replace', { profile_id: admitted.data.profile.profile_id, actor_email: 'security@example.org' });
    assert.equal(replaced.data.ok, true);
    assert.notEqual(replaced.data.returning_pass.qr_text, admitted.data.returning_pass.qr_text);
    const oldAfterReplace = await entry.fetch(new Request('https://worker.example/visitor/kiosk/returning_scan', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-visitor-kiosk': credential },
      body: JSON.stringify({ qr_text: admitted.data.returning_pass.qr_text })
    }), env, ctx());
    assert.notEqual(oldAfterReplace.status, 200, 'replaced reusable pass must invalidate old token');
    const revoked = await doJson(instance, '/returning_revoke', { profile_id: admitted.data.profile.profile_id, actor_email: 'security@example.org' });
    assert.equal(revoked.data.profile.status, 'revoked');
    const revokedScan = await entry.fetch(new Request('https://worker.example/visitor/kiosk/returning_scan', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-visitor-kiosk': credential },
      body: JSON.stringify({ qr_text: replaced.data.returning_pass.qr_text })
    }), env, ctx());
    assert.notEqual(revokedScan.status, 200, 'revoked reusable pass must fail future scans');
  }

  {
    const state = new FakeState();
    const instance = new VisitorDeskDO(state, {
      VISITOR_GAS_URL: 'https://visitor-gas.invalid/exec',
      VISITOR_GAS_SHARED_SECRET: 'test-secret'
    });
    await instance.ready;
    const originalFetch = global.fetch;
    const originalNow = Date.now;
    const sent = [];
    let now = Date.now();
    Date.now = () => now;
    global.fetch = async (url, { body }) => {
      const form = new URLSearchParams(body);
      sent.push({ url, action: form.get('action'), payload: JSON.parse(form.get('payload')) });
      if (sent.length === 1) throw new Error('network detail must not leak');
      return Response.json({ ok: true });
    };
    try {
      const created = await doJson(instance, '/staff_create', {
        actor_email: 'security@example.org',
        visitor: {
          visitor_first_name: 'Network',
          visitor_last_name: 'Failure',
          date_of_birth: '1980-01-01',
          visitor_type: 'school_guest',
          purpose: 'meeting'
        }
      });
      assert.equal(created.data.ok, true);
      const visitId = created.data.visit.visit_id;
      const persistKey = `persist:${visitId}`;
      const queued = await state.storage.get(persistKey);
      assert.equal((await state.storage.get(`visit:${visitId}`)).status, 'waiting');
      assert.equal(queued.action, 'createVisitor');
      assert.equal(queued.attempts, 0);
      assert.equal(created.data.persistence.pending_count, 1);
      assert.equal(state.storage.alarmAt, now + 1_000);
      assert.equal(sent.length, 0);

      now = state.storage.alarmAt;
      await instance.alarm();
      const retry = await state.storage.get(persistKey);
      assert.equal(retry.attempts, 1);
      assert.equal(retry.last_error, 'visitor_gas_network_error');
      assert.equal(retry.next_attempt_ms, now + 60_000);
      assert.equal(state.storage.alarmAt, retry.next_attempt_ms);
      assert.deepEqual(sent, [{
        url: 'https://visitor-gas.invalid/exec',
        action: 'createVisitor',
        payload: { visit: queued.visit }
      }]);

      await instance.alarm();
      assert.equal(sent.length, 1, 'alarm must respect the persisted backoff');
      now = retry.next_attempt_ms;
      await instance.alarm();
      assert.equal(sent.length, 2);
      assert.deepEqual(sent[1], sent[0]);
      assert.equal(await state.storage.get(persistKey), undefined);
      const { data } = await doJson(instance, '/state');
      assert.deepEqual(data.persistence, { ok: true, pending_count: 0, oldest_pending_at: '', next_retry_at: '' });
      assert.equal(data.waiting[0].visit_id, visitId);
    } finally {
      global.fetch = originalFetch;
      Date.now = originalNow;
    }
  }

  {
    const state = new FakeState();
    const instance = new VisitorDeskDO(state, {});
    await instance.ready;
    const now = Date.now();
    await state.storage.put('pair:111111', { expires_at_ms: now - 2 * 24 * 60 * 60 * 1000 });
    await state.storage.put('pair:222222', { expires_at_ms: now + 10 * 60 * 1000 });
    await state.storage.put('pair_attempt:192.0.2.1', { attempts: [now - 20 * 60 * 1000], locked_until_ms: now - 1 });
    await state.storage.put('dedupe:kiosk:old', { visit_id: 'visit_old', created_at_ms: now - 4 * 24 * 60 * 60 * 1000 });
    await state.storage.put('dedupe:kiosk:legacy', 'visit_legacy');
    await state.storage.put('checkout_used:oldhash', { visit_id: 'visit_old', used_at: new Date(now - 15 * 24 * 60 * 60 * 1000).toISOString() });
    await state.storage.put('checkout:activehash', { visit_id: 'visit_active', created_at: new Date(now - 30 * 24 * 60 * 60 * 1000).toISOString() });
    await state.storage.put('rate:kiosk', [now - 2 * 60 * 1000]);
    await instance._cleanupTemporaryKeys(now);
    assert.equal(await state.storage.get('pair:111111'), undefined);
    assert.notEqual(await state.storage.get('pair:222222'), undefined);
    assert.equal(await state.storage.get('pair_attempt:192.0.2.1'), undefined);
    assert.equal(await state.storage.get('dedupe:kiosk:old'), undefined);
    assert.deepEqual(await state.storage.get('dedupe:kiosk:legacy'), { visit_id: 'visit_legacy', created_at_ms: now });
    assert.equal(await state.storage.get('checkout_used:oldhash'), undefined);
    assert.notEqual(await state.storage.get('checkout:activehash'), undefined);
    assert.equal(await state.storage.get('rate:kiosk'), undefined);
  }

  {
    const instance = new VisitorDeskDO(new FakeState(), {});
    await instance.ready;
    const { credential, visit, dedupe } = await pairedKioskVisit(instance, {
      visitor_first_name: 'Maria',
      visitor_last_name: 'Rodriguez'
    });
    const r2 = new FakeR2();
    const env = { VISITOR_DESK_DO: doStub(instance), VISITOR_PHOTOS: r2 };
    const uploadReq = new Request('https://worker.example/visitor/kiosk/photo', {
      method: 'POST',
      headers: {
        'content-type': 'image/jpeg',
        'x-visitor-kiosk': credential,
        'x-visitor-visit': visit.visit_id,
        'x-visitor-dedupe': dedupe
      },
      body: fakeJpeg()
    });
    const resp = await entry.fetch(uploadReq, env, ctx());
    const data = await resp.json();
    assert.equal(resp.status, 200);
    assert.equal(data.ok, true);
    assert.equal(data.visit.photo_source, 'kiosk_camera');
    const keys = [...r2.map.keys()];
    assert.equal(keys.length, 1);
    assert.match(data.visit.photo_id, /^photo_[A-Za-z0-9_-]{40,}$/);
    assert.equal(keys[0], mod.visitorPhotoKey_(data.visit.photo_id));
    assert.match(keys[0], /^visitor-photos\/photo_[A-Za-z0-9_-]+\.jpg$/);
    assert.equal(keys[0].includes('visit_'), false);
    assert.equal(keys[0].includes('Maria'), false);
    assert.equal(keys[0].includes('Rodriguez'), false);
    assert.equal(keys[0].includes(visit.visit_id), false);

    const replaceReq = new Request('https://worker.example/visitor/kiosk/photo', {
      method: 'POST',
      headers: {
        'content-type': 'image/jpeg',
        'x-visitor-kiosk': credential,
        'x-visitor-visit': visit.visit_id,
        'x-visitor-dedupe': dedupe
      },
      body: fakeJpeg()
    });
    const replaced = await entry.fetch(replaceReq, env, ctx());
    assert.equal(replaced.status, 200);
    assert.equal((await instance.state.storage.list({ prefix: 'visit:' })).size, 1);
    assert.equal(r2.deleted.length, 1);
  }

  {
    const instance = new VisitorDeskDO(new FakeState(), {});
    await instance.ready;
    const { credential, visit } = await pairedKioskVisit(instance);
    const r2 = new FakeR2();
    const env = { VISITOR_DESK_DO: doStub(instance), VISITOR_PHOTOS: r2 };
    const missingDedupe = new Request('https://worker.example/visitor/kiosk/photo', {
      method: 'POST',
      headers: { 'content-type': 'image/jpeg', 'x-visitor-kiosk': credential, 'x-visitor-visit': visit.visit_id },
      body: fakeJpeg()
    });
    const denied = await entry.fetch(missingDedupe, env, ctx());
    assert.equal(denied.status, 403);
    assert.equal(r2.map.size, 0);

    const getDenied = await entry.fetch(new Request('https://worker.example/visitor/kiosk/photo'), env, ctx());
    assert.equal(getDenied.status, 405);
  }

  {
    const instance = new VisitorDeskDO(new FakeState(), {});
    await instance.ready;
    const { credential, visit, dedupe } = await pairedKioskVisit(instance);
    const r2 = new FakeR2();
    const env = { VISITOR_DESK_DO: doStub(instance), VISITOR_PHOTOS: r2 };
    const invalidMime = new Request('https://worker.example/visitor/kiosk/photo', {
      method: 'POST',
      headers: {
        'content-type': 'text/html',
        'x-visitor-kiosk': credential,
        'x-visitor-visit': visit.visit_id,
        'x-visitor-dedupe': dedupe
      },
      body: '<h1>not a photo</h1>'
    });
    const mimeResp = await entry.fetch(invalidMime, env, ctx());
    assert.equal(mimeResp.status, 415);
    assert.equal((await mimeResp.json()).error, 'photo_type_not_allowed');
    assert.equal(r2.map.size, 0);

    const svgAsJpeg = new Request('https://worker.example/visitor/kiosk/photo', {
      method: 'POST',
      headers: {
        'content-type': 'image/jpeg',
        'x-visitor-kiosk': credential,
        'x-visitor-visit': visit.visit_id,
        'x-visitor-dedupe': dedupe
      },
      body: '<svg></svg>'
    });
    const svgResp = await entry.fetch(svgAsJpeg, env, ctx());
    assert.equal(svgResp.status, 415);
    assert.equal((await svgResp.json()).error, 'photo_type_not_allowed');
    const oversized = await entry.fetch(new Request(svgAsJpeg.url, {
      method: 'POST', headers: svgAsJpeg.headers, body: fakeJpeg(513 * 1024)
    }), env, ctx());
    assert.equal(oversized.status, 413);
    assert.equal((await oversized.json()).error, 'photo_too_large');
    assert.equal(r2.map.size, 0);
  }

  {
    const instance = new VisitorDeskDO(new FakeState(), {});
    await instance.ready;
    const { credential, visit, dedupe } = await pairedKioskVisit(instance);
    const env = { VISITOR_DESK_DO: doStub(instance), VISITOR_PHOTOS: new FakeR2({ failPut: true }) };
    const failReq = new Request('https://worker.example/visitor/kiosk/photo', {
      method: 'POST',
      headers: {
        'content-type': 'image/jpeg',
        'x-visitor-kiosk': credential,
        'x-visitor-visit': visit.visit_id,
        'x-visitor-dedupe': dedupe
      },
      body: fakeJpeg()
    });
    const failed = await entry.fetch(failReq, env, ctx());
    const data = await failed.json();
    assert.equal(failed.status, 503);
    assert.equal(data.error, 'photo_storage_failed');
    const current = await doJson(instance, `/visit?visit_id=${encodeURIComponent(visit.visit_id)}`);
    assert.equal(current.data.visit.photo_id, '');
  }

  {
    const instance = new VisitorDeskDO(new FakeState(), {});
    await instance.ready;
    const { send, roster, calls, audits, pending } = visitorRequests(entry, instance);
    const securityEmail = 'security@example.org';
    const headers = { 'x-admin-session': 'synthetic-staff-session' };
    const pairPath = '/admin/visitor/kiosk_pair_code';
    const unknownPath = '/admin/visitor/unknown';
    const body = { label: 'Practice test kiosk' };
    roster.set('admin:sessions:synthetic-staff-session', JSON.stringify({ email: securityEmail, role: 'editor' }));
    assert.equal((await (await send('/system/mode')).json()).mode, 'practice');

    const noSession = await send(pairPath, { body });
    assert.equal(noSession.status, 401);
    assert.equal((await noSession.json()).error, 'no_session');
    const noPermission = await send(pairPath, { headers, body });
    assert.equal(noPermission.status, 403);
    assert.equal((await noPermission.json()).error, 'visitor_desk_forbidden');

    roster.set('visitor_desk_allowlist_v1', JSON.stringify({ emails: [securityEmail] }));
    roster.set('admin:sessions:synthetic-preview-session', JSON.stringify({
      email: 'admin@example.org', role: 'super_admin', view_as_email: securityEmail
    }));
    const preview = await send(pairPath, {
      headers: { 'x-admin-session': 'synthetic-preview-session' }, body
    });
    assert.equal(preview.status, 403);
    assert.equal((await preview.json()).error, 'view_as_read_only');
    const badOrigin = await send(pairPath, {
      headers: { ...headers, origin: 'https://unapproved.example.org' }, body
    });
    assert.equal(badOrigin.status, 403);
    assert.equal((await badOrigin.json()).error, 'origin_forbidden');
    assert.equal(badOrigin.headers.get('access-control-allow-origin'), null);

    const signedOutUnknown = await send(unknownPath);
    assert.equal(signedOutUnknown.status, 401);
    assert.deepEqual(await signedOutUnknown.json(), { ok: false, error: 'no_session' });
    const authorizedUnknown = await send(unknownPath, { headers });
    assert.equal(authorizedUnknown.status, 404);
    assert.deepEqual(await authorizedUnknown.json(), { ok: false, error: 'not_found' });
    const wrongMethod = await send('/admin/visitor/state', { method: 'POST', headers });
    assert.equal(wrongMethod.status, 405);

    const baseFetch = mock.method(worker.default, 'fetch');
    try {
      const preflight = await send(pairPath, {
        method: 'OPTIONS',
        headers: { 'access-control-request-method': 'POST', 'access-control-request-headers': 'x-admin-session' }
      });
      assert.equal(preflight.status, 204);
      assert.equal(preflight.headers.get('access-control-allow-origin'), deskOrigin);
      assert.equal(preflight.headers.get('access-control-allow-credentials'), 'true');
      assert.match(preflight.headers.get('access-control-allow-headers'), /\bx-admin-session\b/);
      assert.equal(await preflight.text(), '');
      assert.equal(baseFetch.mock.callCount(), 1, 'preflight uses the legacy Worker');
      baseFetch.mock.resetCalls();

      assert.deepEqual(calls, []);
      assert.deepEqual(pending, []);
      assert.deepEqual(audits, []);

      const stateResponse = await send('/admin/visitor/state', { headers });
      assert.equal(stateResponse.status, 200);
      assert.equal(stateResponse.headers.get('access-control-allow-origin'), deskOrigin);
      assert.equal(stateResponse.headers.get('access-control-allow-credentials'), 'true');
      assert.equal((await stateResponse.json()).print_agent.configured, true);

      const paired = await send(pairPath, { headers, body });
      assert.equal(paired.status, 200);
      assert.equal(paired.headers.get('access-control-allow-origin'), deskOrigin);
      assert.equal(paired.headers.get('access-control-allow-credentials'), 'true');
      assert.equal((await paired.json()).ok, true);
      assert.equal(baseFetch.mock.callCount(), 0, 'Visitor Desk read and mutation dispatch directly');
    } finally {
      baseFetch.mock.restore();
    }
    assert.deepEqual(calls, [
      { path: '/state', method: 'GET', body: null },
      { path: '/create_pair_code', method: 'POST', body: { actor_email: securityEmail, label: 'Practice test kiosk' } }
    ]);
    assert.equal(pending.length, 1);
    await Promise.all(pending);
    assert.equal(audits.length, 1);
    assert.match(audits[0].key, /^audit:/);
    assert.equal(audits[0].practice, false);
    assert.equal(audits[0].action, 'visitor_kiosk_pair_code');
    assert.equal(audits[0].who, securityEmail);
  }

  {
    // UTC has rolled over to January 2, while New York is still on January 1.
    const now = '2026-01-02T02:00:00.000Z';
    mock.timers.enable({ apis: ['Date'], now: Date.parse(now) });
    try {
      const state = new FakeState();
      const instance = new VisitorDeskDO(state, {});
      const credential = await pairKiosk(instance);
      const { send, roster, calls, pending } = visitorRequests(entry, instance);
      const actor = 'security@example.org';
      const staffHeaders = { 'x-admin-session': 'synthetic-staff-session' };
      const kioskHeaders = { 'x-visitor-kiosk': credential };
      roster.set('admin:sessions:synthetic-staff-session', JSON.stringify({ email: actor, role: 'editor' }));
      roster.set('visitor_desk_allowlist_v1', JSON.stringify({ emails: [actor] }));

      async function post(path, headers, body, status, expectedCall) {
        const before = calls.length;
        const response = await send(path, { headers, body });
        assert.equal(response.status, status, path);
        assert.deepEqual(calls.slice(before), expectedCall ? [{ method: 'POST', ...expectedCall }] : [], path);
        return response.json();
      }

      const kioskPath = '/visitor/kiosk/submit';
      const staffPath = '/admin/visitor/staff_create';
      const requiredError = (...missing) => ({ ok: false, error: 'missing_required_fields', missing });
      for (const [path, headers] of [[kioskPath, kioskHeaders], [staffPath, staffHeaders]]) {
        const malformed = await post(path, headers, { visitor: { date_of_birth: '1980-02-31' } }, 400);
        assert.deepEqual(malformed, requiredError('first_name', 'last_name', 'date_of_birth', 'visitor_type', 'purpose'));
        const future = await post(path, headers, { visitor: { date_of_birth: '2026-01-02' } }, 400);
        assert.deepEqual(future, requiredError('first_name', 'last_name', 'date_of_birth_future', 'visitor_type', 'purpose'));
      }

      const visitor = {
        first_name: '  Ｔest  ', middle_name: ' Q ', last_name: ' Guest ',
        date_of_birth: '2026-01-01', visitor_type: 'School Guest', purpose: 'School-Event',
        organization: ' Test   Group ', destination: ' Front Desk ', person_department: ' Main Office ',
        host_email: ' HOST@EXAMPLE.ORG ', additional_detail: ' Synthetic  visit ', id_verified: 'yes'
      };
      const normalized = {
        language: 'en', visitor_first_name: 'Test', visitor_middle_name: 'Q', visitor_last_name: 'Guest',
        date_of_birth: '2026-01-01', visitor_type: 'school_guest', purpose: 'school_event',
        organization: 'Test Group', returning_opt_in: false, returning_claim: '', destination: 'Front Desk',
        host_name: 'Main Office', host_email: 'host@example.org', notes: 'Synthetic visit'
      };
      const unverified = {
        id_verified: false, id_document_type: '', id_issuing_jurisdiction: '',
        id_expired: false, id_verified_at: '', id_verified_by: ''
      };
      const verified = {
        ...unverified, id_verified: true, id_document_type: 'Driver License / State ID',
        id_verified_at: now, id_verified_by: actor
      };
      const persistence = (pending_count) => ({
        ok: false, pending_count, oldest_pending_at: now, next_retry_at: ''
      });
      async function storedVisit(id) {
        const { returning_claim_id, ...visit } = await state.storage.get(`visit:${id}`);
        assert.equal(returning_claim_id, '');
        return visit;
      }

      const kiosk = await post(kioskPath, kioskHeaders, { visitor, dedupe_key: ' synthetic ' }, 200, {
        path: '/submit',
        body: { kiosk_credential: credential, dedupe_key: 'synthetic', returning_claim: '', visitor: normalized }
      });
      const kioskVisit = await storedVisit(kiosk.visit.visit_id);
      assert.deepEqual(kiosk, {
        ok: true, visit: kioskVisit, profile: null, photo_reused: false, persistence: persistence(1)
      });
      assert.equal(kioskVisit.id_verified, false);
      assert.equal(kioskVisit.date_of_birth, '2026-01-01');

      const staff = await post(staffPath, staffHeaders, { visitor }, 200, {
        path: '/staff_create',
        body: { actor_email: actor, direct_admit: false, visitor: { ...normalized, ...verified, photo_required_override: false } }
      });
      const staffVisit = await storedVisit(staff.visit.visit_id);
      assert.deepEqual(staff, {
        ok: true, visit: staffVisit, direct_admit: false, print_job: null, persistence: persistence(2)
      });
      for (const [key, value] of Object.entries(verified)) assert.equal(staffVisit[key], value);

      const visit_id = staffVisit.visit_id;
      const update = (op, patch) => ({ path: '/update', body: { op, visit_id, actor_email: actor, patch } });
      const editPath = '/admin/visitor/edit';
      const verifyPath = '/admin/visitor/verify';
      const editPatch = { host_name: 'Updated Office', notes: '' };
      const edited = await post(editPath, staffHeaders, {
        visit_id, patch: { person_department: ' Updated Office ', notes: null, additional_detail: 'Ignored alias' }
      }, 200, update('edit', editPatch));
      const editedVisit = { ...staffVisit, ...editPatch };
      assert.deepEqual(edited, { ok: true, visit: editedVisit, persistence: persistence(2) });
      assert.deepEqual(await storedVisit(visit_id), editedVisit);

      for (const [input, date_of_birth, missing] of [
        ['1980-02-31', '', 'date_of_birth'],
        ['2026-01-02', '2026-01-02', 'date_of_birth_future'],
        [null, '', 'date_of_birth']
      ]) {
        const rejected = await post(editPath, staffHeaders, {
          visit_id, patch: { date_of_birth: input }
        }, 400, update('edit', { date_of_birth }));
        assert.deepEqual(rejected, requiredError(missing));
        assert.deepEqual(await storedVisit(visit_id), editedVisit);
      }

      const cleared = await post(verifyPath, staffHeaders, {
        visit_id, verification: { id_verified: 'no', id_document_type: 'Ignored', id_expired: 'yes' }
      }, 200, update('verify', unverified));
      // Storage still supplies the update timestamp and actor for an unverified record.
      const clearedVisit = { ...editedVisit, ...unverified, id_verified_at: now, id_verified_by: actor };
      assert.deepEqual(cleared, { ok: true, visit: clearedVisit, persistence: persistence(2) });
      const reverified = await post(verifyPath, staffHeaders, {
        visit_id, verification: { id_verified: 'y' }
      }, 200, update('verify', verified));
      assert.deepEqual(reverified, {
        ok: true, visit: { ...clearedVisit, ...verified }, persistence: persistence(2)
      });
      assert.deepEqual(await storedVisit(visit_id), reverified.visit);
      await Promise.all(pending);
    } finally {
      mock.timers.reset();
    }
  }

  {
    const instance = new VisitorDeskDO(new FakeState(), {});
    await instance.ready;
    const { credential, visit, dedupe } = await pairedKioskVisit(instance);
    const r2 = new FakeR2();
    const { fetch, calls, pending } = visitorRequests(entry, instance, {
      r2,
      onDoRequest({ path, body }) {
        if (path === '/authorize_photo') assert.equal(r2.map.size, 0);
        if (path === '/attach_photo') {
          assert.equal(r2.map.size, 1, 'R2 write precedes attachment');
          const stored = r2.map.get(mod.visitorPhotoKey_(body.photo_id));
          assert.deepEqual(stored.opts.httpMetadata, { contentType: 'image/jpeg', cacheControl: 'private, no-store' });
          assert.ok(Number.isFinite(Date.parse(body.photo_captured_at)));
          return Response.json({ ok: false, error: 'photo_visit_forbidden' }, { status: 403 });
        }
      }
    });
    const upload = (key, body = fakeJpeg()) => new Request(`${workerOrigin}/visitor/kiosk/photo`, {
      method: 'POST',
      headers: {
        'content-type': 'image/jpeg',
        'x-visitor-kiosk': credential,
        'x-visitor-visit': visit.visit_id,
        'x-visitor-dedupe': key
      },
      body
    });

    const unauthorized = await fetch(upload('wrong-dedupe', '<svg/>'));
    assert.equal(unauthorized.status, 403, 'authorization precedes decoding the photo');
    assert.equal((await unauthorized.json()).error, 'photo_visit_forbidden');
    assert.deepEqual(calls.map(({ path }) => path), ['/authorize_photo']);
    assert.equal(r2.map.size, 0);
    assert.deepEqual(r2.deleted, []);

    const rejected = await fetch(upload(dedupe));
    assert.equal(rejected.status, 403);
    assert.deepEqual(await rejected.json(), { ok: false, error: 'photo_visit_forbidden' });
    const authorization = {
      visit_id: visit.visit_id, source: 'kiosk_camera', actor_email: '',
      kiosk_credential: credential, dedupe_key: dedupe
    };
    assert.deepEqual(calls[1], { path: '/authorize_photo', method: 'POST', body: authorization });
    const { photo_id, photo_captured_at } = calls[2].body;
    assert.deepEqual(calls[2], {
      path: '/attach_photo', method: 'POST', body: { ...authorization, photo_id, photo_captured_at }
    });
    assert.equal(r2.map.size, 0, 'failed attachment is cleaned up before returning');
    assert.deepEqual(r2.deleted, [mod.visitorPhotoKey_(photo_id)]);
    assert.equal(pending.length, 0, 'failed upload schedules no audit');
    const current = await doJson(instance, `/visit?visit_id=${visit.visit_id}`);
    assert.equal(current.data.visit.photo_id, '');
  }

  {
    const photoId = 'photo_' + 'a'.repeat(40);
    const r2 = new FakeR2();
    const key = mod.visitorPhotoKey_(photoId);
    await r2.put(key, fakeJpeg(), { httpMetadata: { contentType: 'image/jpeg' } });
    const env = {
      ADMIN_TOKEN: 'admin-token',
      VISITOR_PRINT_AGENT_TOKEN: 'print-agent-token',
      VISITOR_PHOTOS: r2,
      ORIGIN_OK: deskOrigin
    };
    const adminPhotoPath = `${workerOrigin}/admin/visitor/photo?photo_id=${photoId}`;
    const agentPhotoPath = `${workerOrigin}/visitor/print-agent/photo?photo_id=${photoId}`;
    const deniedAdmin = await entry.fetch(new Request(adminPhotoPath, {
      headers: { 'x-visitor-print-agent': 'print-agent-token' }
    }), env, ctx());
    assert.equal(deniedAdmin.status, 401);
    const deniedAgent = await entry.fetch(new Request(agentPhotoPath, {
      headers: { 'x-admin-token': 'admin-token' }
    }), env, ctx());
    assert.equal(deniedAgent.status, 401);
    assert.deepEqual(r2.reads, []);

    const authedHistoryPhoto = new Request(`https://worker.example/admin/visitor/photo?photo_id=${encodeURIComponent(photoId)}`, {
      headers: { 'x-admin-token': 'admin-token', origin: deskOrigin }
    });
    const resp = await entry.fetch(authedHistoryPhoto, env, ctx());
    assert.equal(resp.status, 200);
    assert.equal(resp.headers.get('content-type'), 'image/jpeg');
    assert.equal(resp.headers.get('cache-control'), 'private, no-store');
    assert.equal(resp.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(resp.headers.get('access-control-allow-origin'), deskOrigin);
    assert.equal(resp.headers.get('access-control-allow-credentials'), 'true');
    assert.deepEqual(new Uint8Array(await resp.arrayBuffer()), fakeJpeg());

    const agentPhoto = await entry.fetch(new Request(agentPhotoPath, {
      headers: { 'x-visitor-print-agent': 'print-agent-token', origin: deskOrigin }
    }), env, ctx());
    assert.equal(agentPhoto.status, 200);
    assert.equal(agentPhoto.headers.get('content-type'), 'image/jpeg');
    assert.equal(agentPhoto.headers.get('cache-control'), 'private, no-store');
    assert.equal(agentPhoto.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(agentPhoto.headers.get('access-control-allow-origin'), null);
    assert.deepEqual(new Uint8Array(await agentPhoto.arrayBuffer()), fakeJpeg());
    assert.deepEqual(r2.reads, [key, key]);

    const expired = new Request(`https://worker.example/admin/visitor/photo?photo_id=${encodeURIComponent(('photo_' + 'b'.repeat(40)))}`, {
      headers: { 'x-admin-token': 'admin-token' }
    });
    const expiredResp = await entry.fetch(expired, env, ctx());
    const expiredData = await expiredResp.json();
    assert.equal(expiredResp.status, 404);
    assert.equal(expiredData.error, 'photo_expired');

    const invalid = new Request('https://worker.example/admin/visitor/photo?photo_id=../photo_bad', {
      headers: { 'x-admin-token': 'admin-token' }
    });
    const invalidResp = await entry.fetch(invalid, env, ctx());
    assert.equal(invalidResp.status, 400);
  }

  {
    const instance = new VisitorDeskDO(new FakeState(), {});
    await instance.ready;
    const created = await doJson(instance, '/staff_create', {
      actor_email: 'security@example.org',
      direct_admit: true,
      visitor: {
        visitor_first_name: 'No',
        visitor_last_name: 'Photo',
        date_of_birth: '1980-01-01',
        visitor_type: 'school_guest',
        purpose: 'meeting'
      }
    });
    assert.equal(created.resp.status, 409);
    assert.equal(created.data.error, 'photo_required');

    const overridden = await doJson(instance, '/staff_create', {
      actor_email: 'security@example.org',
      direct_admit: true,
      visitor: {
        visitor_first_name: 'Override',
        visitor_last_name: 'Guest',
        date_of_birth: '1980-01-01',
        visitor_type: 'school_guest',
        purpose: 'meeting',
        photo_required_override: true
      }
    });
    assert.equal(overridden.data.ok, true);
    assert.equal(overridden.data.visit.status, 'checked_in');
    assert.equal(overridden.data.visit.photo_required_override, true);
  }

  {
    const state = new FakeState();
    const instance = new VisitorDeskDO(state, {});
    const credential = await pairKiosk(instance);
    const visitor = {
      visitor_first_name: 'Retry',
      visitor_last_name: 'Guest',
      date_of_birth: '1980-01-01',
      visitor_type: 'school_guest',
      purpose: 'meeting'
    };
    const submission = { kiosk_credential: credential, dedupe_key: 'same-submit', visitor };
    const one = await doJson(instance, '/submit', submission);
    assert.equal(one.data.ok, true);

    const savedMeta = await state.storage.get('meta');
    let finishStartup;
    const startup = new Promise((resolve) => { finishStartup = resolve; });
    const restartedState = new FakeState(state.storage);
    restartedState.blockConcurrencyWhile = async (fn) => {
      await startup;
      return fn();
    };
    const restarted = new VisitorDeskDO(restartedState, {});
    const pendingState = doJson(restarted, '/state');
    const beforeStartup = await Promise.race([pendingState, new Promise((resolve) => setImmediate(resolve))]);
    finishStartup();
    assert.equal(beforeStartup, undefined, 'fetch waits for persisted metadata to load');
    const { data: restored } = await pendingState;
    assert.deepEqual(restored.waiting, [one.data.visit]);

    const two = await doJson(restarted, '/submit', submission);
    assert.equal(two.data.ok, true);
    assert.equal(two.data.duplicate, true);
    assert.equal(one.data.visit.visit_id, two.data.visit.visit_id);
    assert.equal((await state.storage.list({ prefix: 'visit:' })).size, 1);
    const three = await doJson(restarted, '/submit', { ...submission, dedupe_key: 'new-submit' });
    assert.equal(three.data.ok, true);
    assert.equal(three.data.visit.visit_id.split('_')[2], String(savedMeta.seq + 1).padStart(6, '0'));
    assert.equal((await state.storage.get('meta')).seq, savedMeta.seq + 1);
  }

  {
    const state = new FakeState();
    const instance = new VisitorDeskDO(state, {});
    await instance.ready;
    const created = await doJson(instance, '/staff_create', {
      actor_email: 'security@example.org',
      direct_admit: true,
      visitor: {
        visitor_first_name: 'Auto',
        visitor_last_name: 'Print',
        date_of_birth: '1980-01-01',
        visitor_type: 'school_guest',
        purpose: 'meeting',
        photo_required_override: true
      }
    });
    assert.equal(created.data.ok, true);
    assert.equal(created.data.print_job.status, 'queued');
    const { send, env, calls, audits, pending } = visitorRequests(entry, instance);
    const claimPath = '/visitor/print-agent/claim';
    const completePath = '/visitor/print-agent/complete';
    const storageWrites = ['put', 'delete', 'setAlarm'].map(method => mock.method(state.storage, method));
    const photoWrites = ['put', 'delete'].map(method => mock.method(env.VISITOR_PHOTOS, method));
    const headers = { 'x-visitor-print-agent': 'print-agent-token' };
    delete env.VISITOR_PRINT_AGENT_TOKEN;
    const unavailable = await send(claimPath);
    assert.equal(unavailable.status, 503);
    assert.equal((await unavailable.json()).error, 'visitor_print_agent_not_configured');
    env.VISITOR_PRINT_AGENT_TOKEN = 'print-agent-token';
    const missing = await send(claimPath);
    assert.equal(missing.status, 401);
    assert.equal((await missing.json()).error, 'visitor_print_agent_token_required');
    const forbidden = await send(claimPath, { headers: { 'x-visitor-print-agent': 'wrong-token' } });
    assert.equal(forbidden.status, 403);
    assert.equal((await forbidden.json()).error, 'visitor_print_agent_forbidden');
    assert.equal((await send(claimPath, { headers })).status, 405);
    assert.equal((await send(completePath, { body: { success: true } })).status, 401);
    assert.deepEqual(calls, []);
    assert.equal(pending.length, 0);

    for (const write of [...storageWrites, ...photoWrites]) {
      assert.equal(write.mock.callCount(), 0);
      write.mock.restore();
    }
    assert.deepEqual(audits, []);

    const agent = {
      agent_id: 'front-desk-test',
      printer_name: 'Brother QL-820NWBc',
      host_name: 'VISITOR-DESK',
      version: 'test'
    };
    const claimResponse = await send(claimPath, {
      headers, body: { ...agent, agent_id: '  front-desk-test  ', extra: 'ignored' }
    });
    assert.equal(claimResponse.status, 200);
    assert.equal(claimResponse.headers.get('content-type'), 'application/json; charset=utf-8');
    assert.equal(claimResponse.headers.get('cache-control'), 'no-store, max-age=0');
    assert.equal(claimResponse.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(claimResponse.headers.get('access-control-allow-origin'), null);
    const claim = await claimResponse.json();
    assert.equal(claim.ok, true);
    assert.equal(claim.job.job_id, created.data.print_job.job_id);
    assert.equal(claim.job.status, 'claimed');
    const { visit } = created.data;
    assert.deepEqual(claim.badge, {
      visit_id: visit.visit_id,
      name: 'Auto Print',
      destination: visit.destination,
      purpose: 'meeting',
      badge_code: visit.badge_code,
      check_in_at: visit.check_in_at,
      photo_id: '',
      qr_text: `ENVISIT:${visit.badge_checkout_token}`
    });
    assert.deepEqual(calls[0], { path: '/print_agent_claim', method: 'POST', body: agent });
    assert.equal(pending.length, 0);
    const competingClaim = await doJson(instance, '/print_agent_claim', { agent_id: 'other-desk-test' });
    assert.equal(competingClaim.data.job, null);
    const competingCompletion = await doJson(instance, '/print_agent_complete', {
      job_id: claim.job.job_id,
      agent_id: 'other-desk-test',
      success: true
    });
    assert.equal(competingCompletion.resp.status, 409);
    assert.equal(competingCompletion.data.error, 'print_job_claimed_by_other_agent');
    assert.equal((await state.storage.get(`printjob:${claim.job.job_id}`)).status, 'claimed');
    const complete = { ...agent, job_id: claim.job.job_id, success: true, error: '' };
    const doneResponse = await send(completePath, {
      headers, body: { ...complete, printer_name: `  ${agent.printer_name}  `, extra: 'ignored' }
    });
    assert.equal(doneResponse.status, 200);
    const done = await doneResponse.json();
    assert.equal(done.ok, true);
    assert.equal(done.job.status, 'sent');
    assert.deepEqual(calls[1], { path: '/print_agent_complete', method: 'POST', body: complete });
    assert.equal(pending.length, 1);
    await Promise.all(pending);
    assert.equal(audits.length, 1);
    assert.match(audits[0].key, /^audit:/);
    assert.equal(audits[0].practice, false);
    assert.equal(audits[0].action, 'visitor_badge_auto_print');
    assert.equal(audits[0].who, `visitor_print_agent:${agent.agent_id}`);
    assert.deepEqual(audits[0].payload, {
      visit_id: visit.visit_id, print_job_id: claim.job.job_id, reprint: false, printer_name: agent.printer_name
    });

    const repeated = await doJson(instance, '/print_agent_complete', {
      job_id: claim.job.job_id,
      agent_id: 'front-desk-test',
      success: true
    });
    assert.equal(repeated.data.already, true);
    assert.deepEqual(repeated.data.job, done.job);
    const empty = await doJson(instance, '/print_agent_claim', { agent_id: 'front-desk-test' });
    assert.equal(empty.data.job, null);

    const reprint = await doJson(instance, '/reprint', { visit_id: created.data.visit.visit_id });
    assert.equal(reprint.data.ok, true);
    assert.equal(reprint.data.print_job.reprint, true);
    assert.notEqual(reprint.data.print_job.job_id, created.data.print_job.job_id);
  }


  {
    // Scanner Lab pairing must be diagnostics-only, short-lived, invisible from
    // the normal paired-kiosk list, and unusable for visitor mutations.
    const state = new FakeState();
    const instance = new VisitorDeskDO(state, {});
    await instance.ready;
    const code = await doJson(instance, '/create_pair_code', { actor_email: 'security@example.org', label: 'Lab Diagnostics' });
    const pair = await doJson(instance, '/pair', {
      code: code.data.code,
      label: 'Scanner Lab Diagnostics',
      ip: '192.0.2.46',
      diagnostics_only: true
    });
    assert.equal(pair.data.ok, true);
    assert.equal(pair.data.diagnostics_only, true);
    assert.match(String(pair.data.expires_at || ''), /^\d{4}-\d{2}-\d{2}T/);
    assert.equal(await instance._findKioskByCredential(pair.data.kiosk_credential), null);
    assert.equal((await instance._findKioskByCredential(pair.data.kiosk_credential, { allowDiagnosticsOnly: true }))?.diagnostics_only, true);

    const listedKiosks = await doJson(instance, '/kiosks');
    assert.equal(listedKiosks.data.kiosks.length, 0);

    const rejectedSubmit = await doJson(instance, '/submit', {
      kiosk_credential: pair.data.kiosk_credential,
      visitor: {
        visitor_first_name: 'Should',
        visitor_last_name: 'Fail',
        date_of_birth: '1980-01-01',
        visitor_type: 'school_guest',
        purpose: 'test'
      }
    });
    assert.equal(rejectedSubmit.data.ok, false);
    assert.equal(rejectedSubmit.data.error, 'kiosk_forbidden');

    const diag = await doJson(instance, '/idnyc_diagnostic', {
      kiosk_credential: pair.data.kiosk_credential,
      diagnostic: { source: 'scanner_lab_production', parser_success: false }
    });
    assert.equal(diag.data.ok, true);
  }

  {
    // Regression: the kiosk diagnostics route must not be swallowed by the
    // badge-checkout route before it reaches the diagnostics Durable Object API.
    const state = new FakeState();
    const instance = new VisitorDeskDO(state, {});
    await instance.ready;
    const code = await doJson(instance, '/create_pair_code', { actor_email: 'security@example.org', label: 'Lab iPad' });
    const pair = await doJson(instance, '/pair', { code: code.data.code, label: 'Lab iPad', ip: '192.0.2.45', diagnostics_only: true });
    const env = { VISITOR_DESK_DO: doStub(instance) };
    const resp = await entry.fetch(new Request('https://worker.example/visitor/kiosk/idnyc_diagnostics', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-visitor-kiosk': pair.data.kiosk_credential },
      body: JSON.stringify({ diagnostic: {
        source: 'scanner_lab_production',
        ocr_engine: 'tesseract',
        parser_success: false,
        birth_anchor_found: true,
        birth_candidate_found: true,
        birth_candidate_shape: 'DD/DD/DDDD',
        birth_candidate_corrected: true,
        birth_rejection: 'invalid_calendar'
      } })
    }), env, ctx());
    const data = await resp.json();
    assert.equal(resp.status, 200);
    assert.equal(data.ok, true);
    const listed = await doJson(instance, '/idnyc_diagnostics?limit=10');
    assert.equal(listed.data.diagnostics.length, 1);
    assert.equal(listed.data.diagnostics[0].birth_candidate_shape, 'DD/DD/DDDD');
  }

  {
    const state = new FakeState();
    const instance = new VisitorDeskDO(state, {});
    await instance.ready;
    const code = await doJson(instance, '/create_pair_code', { actor_email: 'security@example.org', label: 'iPad' });
    const pair = await doJson(instance, '/pair', { code: code.data.code, label: 'iPad', ip: '192.0.2.44' });
    const saved = await doJson(instance, '/idnyc_diagnostic', {
      kiosk_credential: pair.data.kiosk_credential,
      diagnostic: {
        source: 'scanner_lab_production',
        ocr_engine: 'tesseract',
        text_length: 140,
        line_count: 11,
        parser_success: false,
        name_anchor_found: false,
        name_strategy: 'none',
        birth_anchor_found: true,
        birth_strategy: 'birth_anchor_no_date',
        birth_anchor_fuzzy: true,
        birth_candidate_found: true,
        birth_candidate_shape: 'DD/DD/DDDD',
        birth_candidate_corrected: true,
        birth_rejection: 'invalid_calendar',
        birth_cluster_date_count: 2,
        birth_cluster_gap_years: 43,
        date_candidate_count: 2,
        labels: { name: false, birth: true, expiration: true, evil: true },
        parsed_fields: { first_name: false, last_name: false, birth_date: false },
        line_classes: ['TITLE', 'ID_NUMBER', 'ALPHA_CANDIDATE', 'DATE_VALUE', 'LEAK_ME'],
        raw_ocr_text: 'JANE DOE 01/02/1980',
        visitor_first_name: 'JANE',
        date_of_birth: '1980-01-02'
      }
    });
    assert.equal(saved.data.ok, true);
    const listed = await doJson(instance, '/idnyc_diagnostics?limit=10');
    assert.equal(listed.data.ok, true);
    assert.equal(listed.data.diagnostics.length, 1);
    const diag = listed.data.diagnostics[0];
    assert.equal(diag.labels.birth, true);
    assert.equal(diag.labels.expiration, true);
    assert.equal(diag.birth_candidate_shape, 'DD/DD/DDDD');
    assert.equal(diag.birth_candidate_corrected, true);
    assert.equal(diag.birth_rejection, 'invalid_calendar');
    assert.equal(diag.birth_cluster_date_count, 2);
    assert.equal(diag.birth_cluster_gap_years, 43);
    assert.equal(diag.line_classes.includes('LEAK_ME'), false);
    const serialized = JSON.stringify(diag);
    assert.equal(serialized.includes('JANE'), false);
    assert.equal(serialized.includes('1980-01-02'), false);
    assert.equal(serialized.includes('raw_ocr_text'), false);
    const cleared = await doJson(instance, '/idnyc_diagnostics_clear', {});
    assert.equal(cleared.data.ok, true);
    assert.equal(cleared.data.deleted, 1);
  }

  {
    assert.match(indexSource, /VISITOR_KIOSK_PATHS\.has\(path\)/, 'Entry point must use the kiosk path list');
    assert.match(visitorRouteSource, /export const VISITOR_KIOSK_PATHS = new Set\(\[[^\]]*'\/visitor\/kiosk\/idnyc_diagnostics'/, 'Kiosk path list must include NYCID diagnostics');
  }

  {
    assert.match(visitorRouteSource, /VISITOR_PRINT_AGENT_TOKEN/, 'Worker should require a dedicated print-agent secret');
    assert.match(indexSource, /VISITOR_PRINT_AGENT_PATHS\.has\(path\)/, 'Entry point must use the print-agent path list');
    assert.match(visitorRouteSource, /export const VISITOR_PRINT_AGENT_PATHS = new Set\(\[\s*'\/visitor\/print-agent\/claim',\s*'\/visitor\/print-agent\/complete',\s*'\/visitor\/print-agent\/photo'\s*\]\)/, 'Print-agent path list must include claim, complete, and token-scoped photo');
  }

  console.log('visitor_worker_repair tests passed');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});

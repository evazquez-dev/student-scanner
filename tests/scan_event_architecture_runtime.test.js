const test = require('node:test');
const assert = require('node:assert/strict');
const { pathToFileURL } = require('node:url');
const path = require('node:path');

const workerSrc = path.resolve(__dirname, '..', '..', 'cf-redcake', 'red-cake-77d5', 'src');
const workerUrl = pathToFileURL(path.join(workerSrc, 'worker.js')).href;
const indexUrl = pathToFileURL(path.join(workerSrc, 'index.js')).href;
let workerModPromise;
function loadWorker(){
  if (!workerModPromise) workerModPromise = import(workerUrl + `?scan_event_runtime=${Date.now()}`);
  return workerModPromise;
}

const CLASS_SESSION_NOW = '2026-09-03T16:00:00.000Z';
function classSessionTest(name, run) {
  test(name, async (t) => {
    t.mock.timers.enable({ apis: ['Date'], now: Date.parse(CLASS_SESSION_NOW) });
    const { ClassSessionDO } = await import(indexUrl);
    await run(ClassSessionDO, t);
  });
}

class MockStorage {
  constructor(){ this.map = new Map(); }
  async get(key){ return this.map.get(key); }
  async put(key, value){
    if (key && typeof key === 'object' && !Array.isArray(key)) {
      for (const [k,v] of Object.entries(key)) this.map.set(k,v);
    } else {
      this.map.set(key, value);
    }
  }
  async delete(key){ this.map.delete(key); }
  async deleteAll(){ this.map.clear(); }
  async list({prefix=''}={}){ return new Map([...this.map].filter(([k]) => String(k).startsWith(prefix))); }
  async setAlarm(){}
  async getAlarm(){ return null; }
}
function mockState(){
  const storage = new MockStorage();
  return { storage, blockConcurrencyWhile: async fn => await fn() };
}
function trackedClassSessionState() {
  const state = mockState();
  const operations = [];
  const { storage } = state;
  const { get, put } = storage;
  storage.get = async (key) => structuredClone(await get.call(storage, key));
  storage.put = async (key, value) => {
    await put.call(storage, key, structuredClone(value));
    operations.push(['put', key, structuredClone(value)]);
  };
  return { state, operations };
}
async function doPost(obj, pathname, body){
  const r = await obj.fetch(new Request(`https://do${pathname}`, {
    method:'POST', headers:{'content-type':'application/json'}, body:JSON.stringify(body)
  }));
  const text = await r.text();
  let json = null;
  try { json = JSON.parse(text); } catch {}
  return { status:r.status, ok:r.ok, text, json };
}

test('StudentLocationDO de-duplicates scan IDs and refuses an older event to rewind bathroom state', async () => {
  const { StudentLocationDO } = await loadWorker();
  const state = mockState();
  const obj = new StudentLocationDO(state, {});
  const base = { osis:'1', date:'2026-09-01', mode:'bathroom', location:'Bathroom (First Floor)', student_name:'A', sex:'M', capacity:2 };

  const first = await doPost(obj, '/scan_event', { ...base, event_id:'evt-a', whenISO:'2026-09-01T15:00:00.000Z' });
  assert.equal(first.json.result.action, 'bathroom_in');

  const duplicate = await doPost(obj, '/scan_event', { ...base, event_id:'evt-a', whenISO:'2026-09-01T15:00:00.000Z' });
  assert.equal(duplicate.json.duplicate, true);
  assert.equal(duplicate.json.result.action, 'bathroom_in');

  const second = await doPost(obj, '/scan_event', { ...base, event_id:'evt-b', whenISO:'2026-09-01T15:05:00.000Z' });
  assert.equal(second.json.result.action, 'bathroom_out');

  const stale = await doPost(obj, '/scan_event', { ...base, event_id:'evt-old', whenISO:'2026-09-01T15:02:00.000Z' });
  assert.equal(stale.json.result.action, 'superseded');
  const saved = await state.storage.get('s:1');
  assert.equal(saved.zone, 'hallway');
  assert.equal(saved.last_scan_event_id, 'evt-b');
});

test('AttendanceDO lets recovered earlier Present evidence repair Late and never the reverse', async () => {
  const { AttendanceDO } = await loadWorker();
  const state = mockState();
  const obj = new AttendanceDO(state, {});
  const base = { date:'2026-09-01', periodLocal:'1', osis:'1', room:'101' };

  await doPost(obj, '/record', { ...base, whenISO:'2026-09-01T13:40:00.000Z', status:'Late', codeLetter:'L' });
  await doPost(obj, '/record', { ...base, whenISO:'2026-09-01T13:31:00.000Z', status:'Present', codeLetter:'P' });
  let rec = await state.storage.get('2026-09-01|1|1');
  assert.equal(rec.scanCodeLetter, 'P');
  assert.equal(rec.firstISO, '2026-09-01T13:31:00.000Z');

  await doPost(obj, '/record', { ...base, whenISO:'2026-09-01T13:45:00.000Z', status:'Late', codeLetter:'L' });
  rec = await state.storage.get('2026-09-01|1|1');
  assert.equal(rec.scanCodeLetter, 'P');
});

classSessionTest('ClassSessionDO makes the second class scan a two-step event and finalizes the same ID with a reason', async (ClassSessionDO) => {
  const { state, operations } = trackedClassSessionState();
  const obj = new ClassSessionDO(state, {});

  const first = await doPost(obj, '/scan_event', { osis:'1', event_id:'class-1', whenISO:'2026-09-01T14:00:00.000Z' });
  assert.equal(first.json.result.action, 'class_first');

  const prompt = await doPost(obj, '/scan_event', { osis:'1', event_id:'class-2', whenISO:'2026-09-01T14:05:00.000Z' });
  assert.equal(prompt.json.result.action, 'class_needs_reason');

  const final = await doPost(obj, '/scan_event', { osis:'1', event_id:'class-2', whenISO:'2026-09-01T14:05:00.000Z', reason:'Bathroom' });
  assert.equal(final.json.result.action, 'class_out');
  assert.equal(final.json.result.reason, 'Bathroom');

  const duplicate = await doPost(obj, '/scan_event', { osis:'1', event_id:'class-2', whenISO:'2026-09-01T14:05:00.000Z', reason:'Bathroom' });
  assert.equal(duplicate.json.duplicate, true);
  assert.deepEqual(duplicate.json.result, final.json.result);
  assert.equal(operations.length, 3);
  assert.deepEqual(operations[1][2].students['1'].scanEventCache.map(row => row.id), ['class-1']);
  assert.equal(operations[1][2].students['1'].pendingScanPrompt.event_id, 'class-2');
  const finalized = operations[2][2].students['1'];
  assert.equal(finalized.pendingScanPrompt, undefined);
  assert.deepEqual(finalized.scanEventCache.map(row => row.id), ['class-1', 'class-2']);

  const older = await doPost(obj, '/scan_event', { osis:'1', event_id:'older', whenISO:'2026-09-01T14:02:00.000Z' });
  assert.deepEqual(older.json, { ok:true, result:{
    action:'class_superseded', superseded:true, state_applied:false, label:'SYNCED',
    detail:'Older class scan preserved; live class state unchanged'
  } });
  assert.equal(operations.length, 4);
  assert.deepEqual(operations[3][2].students['1'].out, finalized.out);
  assert.deepEqual(operations[3][2].students['1'].scanEventCache.map(row => row.id), ['class-1', 'class-2', 'older']);
});


classSessionTest('wrong-room OUT before first arrival is cleared by the first correct-room scan and cannot remain derived OUT from the bell', async (ClassSessionDO) => {
  const { effectiveClassSessionOut_ } = await loadWorker();
  const state = mockState();
  const obj = new ClassSessionDO(state, {});

  // Mirrors Juliet: Period starts, wrong-room evidence arrives first, so the
  // scheduled class is OUT from the bell even though firstInISO does not exist.
  let r = await doPost(obj, '/physical_evidence', {
    osis:'juliet',
    expected:false,
    whenISO:'2026-09-03T14:03:29.000Z',
    defaultOutSinceISO:'2026-09-03T14:01:00.000Z',
    reason:'class_denied',
    source:'scan_evidence'
  });
  assert.equal(r.json.isOut, true);
  assert.equal(r.json.outSinceISO, '2026-09-03T14:01:00.000Z');
  assert.equal(r.json.firstInISO, null);

  // First valid scheduled-room scan must be FIRST, not BACK.
  r = await doPost(obj, '/scan_event', {
    osis:'juliet',
    event_id:'juliet-room-206',
    whenISO:'2026-09-03T14:06:37.000Z'
  });
  assert.equal(r.status, 200);
  assert.equal(r.json.result.action, 'class_first');
  assert.equal(r.json.result.cleared_pre_first_out, true);

  const raw = await state.storage.get('state');
  const rec = raw.students.juliet;
  assert.equal(rec.firstInISO, '2026-09-03T14:06:37.000Z');
  assert.equal(rec.out.isOut, false);
  assert.equal(rec.out.outSinceISO, undefined);

  const effective = effectiveClassSessionOut_(rec, '2026-09-03T14:01:00.000Z');
  assert.equal(effective.isOut, false);
  assert.equal(effective.derived, false);
});

class LogBufferStorage extends MockStorage {
  alarmAt = null;
  commits = [];
  failNextCommit = false;

  async list({ prefix, limit }) {
    const entries = await super.list({ prefix });
    return new Map([...entries].sort(([a], [b]) => a.localeCompare(b)).slice(0, limit));
  }

  async setAlarm(at) { this.alarmAt = at; }

  async transaction(run) {
    const staged = new Map(this.map);
    const operations = [];
    await run({
      async put(key, value) {
        operations.push(['put', key]);
        staged.set(key, value);
      },
      async delete(keys) {
        for (const key of [keys].flat()) {
          operations.push(['delete', key]);
          staged.delete(key);
        }
      }
    });
    if (this.failNextCommit) {
      this.failNextCommit = false;
      throw new Error('synthetic commit failure');
    }
    this.map = staged;
    this.commits.push(operations);
  }
}

const firstQueueKey = 'q:000000000001';
const firstReceiptKey = `d1audit:${firstQueueKey}`;
const firstRetryKey = `d1retry:${firstQueueKey}`;
const firstAMKey = `amretry:${firstQueueKey}`;

function logRow(logId, overrides = {}) {
  return {
    whenISO: '2026-09-01T12:05:00.000Z', code: '123456789',
    location: 'Test', log_id: logId,
    resolved: JSON.stringify({ osis: '123456789', student_name: 'Synthetic Student' }),
    ...overrides
  };
}

async function logBufferFixture(t, { d1Only = false, gas, d1 } = {}) {
  const { LogBufferDO } = await import(indexUrl);
  assert.equal(LogBufferDO, (await import(workerUrl)).LogBufferDO);
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-09-01T12:06:00.000Z') });
  const storage = new LogBufferStorage();
  const state = { storage, blockConcurrencyWhile: async fn => await fn() };
  const gasRequests = [];
  const mockFetch = t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(url, 'https://scanner-gas.example.test');
    assert.equal(init.method, 'POST');
    const body = new URLSearchParams(init.body);
    const request = { action: body.get('action'), rows: JSON.parse(body.get('rows')) };
    gasRequests.push(request);
    assert.ok(gas, 'unexpected GAS request');
    return Response.json(await gas(request));
  });
  const batch = t.mock.fn(async statements => {
    assert.ok(d1, 'unexpected D1 write');
    return d1(statements);
  });
  const env = {
    SCAN_D1_ONLY: String(d1Only),
    GAS_URL: 'https://scanner-gas.example.test',
    GAS_SHARED_SECRET: 'synthetic',
    EAGLENEST_DB: {
      prepare(sql) { return { bind: (...args) => ({ sql, args }) }; },
      batch
    }
  };
  const restart = () => new LogBufferDO(state, env);
  return { obj: restart(), restart, storage, gasRequests, mockFetch, batch };
}

function d1Inserted(statements) {
  return statements.map(() => ({ meta: { changes: 1 } }));
}

test('LogBufferDO dedupes across restarts and restores sequence and alarm age from metadata', async t => {
  const { obj, restart, storage } = await logBufferFixture(t);
  const row = logRow('stable-log-id');
  const firstAt = Date.now();
  assert.deepEqual((await doPost(obj, '/enqueue', row)).json, { ok: true });
  assert.equal(storage.alarmAt, firstAt + 5000);
  assert.equal((await storage.get(firstQueueKey)).received_at_iso, new Date(firstAt).toISOString());
  assert.deepEqual(await storage.get('dedupe:stable-log-id'), { at: firstAt });

  t.mock.timers.tick(30000);
  const restarted = restart();
  assert.deepEqual((await doPost(restarted, '/enqueue', row)).json, { ok: true, duplicate: true });
  assert.equal(storage.alarmAt, firstAt + 5000);
  assert.deepEqual((await doPost(restarted, '/enqueue', logRow('next-id'))).json, { ok: true });
  assert.equal(storage.alarmAt, Date.now() + 1);
  assert.equal((await storage.get(firstQueueKey)).log_id, 'stable-log-id');
  assert.equal((await storage.get('q:000000000002')).log_id, 'next-id');
  assert.deepEqual(await storage.get('meta'), {
    seq: 2, firstAt, lastEnqAt: Date.now(), practice: false, practice_day: ''
  });
});

for (const d1Only of [false, true]) {
  test(`LogBufferDO queries and holds Practice rows without external writes (D1-only: ${d1Only})`, async t => {
    const { obj, storage, mockFetch, batch } = await logBufferFixture(t, { d1Only });
    const practice = { practice: true, practice_day: '2026-09-01' };
    await doPost(obj, '/enqueue', logRow('practice-latest', { ...practice, whenISO: '2026-09-01T12:04:00.000Z' }));
    await doPost(obj, '/enqueue', logRow('practice-earlier', { ...practice, whenISO: '2026-09-01T12:00:00.000Z' }));
    assert.equal(storage.alarmAt, null);
    await doPost(obj, '/enqueue', logRow('live'));

    const query = url => obj.fetch(new Request(`https://do/query${url}`)).then(r => r.json());
    const { rows } = await query('?osis=123456789&limit=1');
    assert.deepEqual(rows.map(({ logId, name }) => [logId, name]), [['practice-latest', 'Synthetic Student']]);
    assert.deepEqual((await query('?osis=123456780')).rows, []);
    assert.deepEqual((await query('?limit=10')).rows.map(row => row.logId), ['practice-earlier', 'practice-latest']);

    const { json } = await doPost(obj, '/flush');
    assert.equal(json.practice, true);
    assert.equal(json.persisted_externally, false);
    assert.equal(json.queued, 3);
    assert.equal((await storage.list({ prefix: 'q:' })).size, 3);
    assert.equal((await storage.get('meta')).lastPracticeHoldAt, Date.now());
    assert.equal(storage.commits.length, 0);
    assert.equal(mockFetch.mock.callCount(), 0);
    assert.equal(batch.mock.callCount(), 0);
  });
}

test('LogBufferDO atomically retires GAS-acknowledged rows and recovers D1 on an alarm', async t => {
  let recoverD1 = false;
  const { obj, restart, storage, gasRequests, batch } = await logBufferFixture(t, {
    gas: () => ({ ok: true, appended: 1 }),
    d1: statements => {
      if (!recoverD1) throw new Error('synthetic D1 failure');
      return d1Inserted(statements);
    }
  });
  await doPost(obj, '/enqueue', logRow('gas-ack'));

  const { json } = await doPost(obj, '/flush');
  assert.equal(json.appended, 1);
  assert.equal(json.d1_retry_status, 'retry_scheduled');
  assert.deepEqual(storage.commits[0], [
    ['put', firstReceiptKey], ['put', firstRetryKey], ['delete', firstQueueKey]
  ]);
  assert.equal(await storage.get(firstQueueKey), undefined);
  const [request] = gasRequests;
  assert.equal(request.action, 'log_batch');
  assert.equal(JSON.parse(request.rows[0].resolved).schedule_date, '2026-09-01');
  const retry = await storage.get(firstRetryKey);
  assert.equal(retry.receipt_key, firstReceiptKey);
  assert.deepEqual(retry.rows, request.rows);
  assert.equal(retry.attempts, 1);
  const receipt = await storage.get(firstReceiptKey);
  assert.equal(receipt.gas_ok, true);
  assert.equal(receipt.gas_appended, 1);
  assert.equal(receipt.d1_ok, false);
  assert.equal(receipt.d1_status, 'pending_retry');

  const restarted = restart();
  const cleared = await doPost(restarted, '/clear_all');
  assert.equal(cleared.status, 409);
  assert.equal(cleared.json.error, 'refusing_to_clear_unrecovered_d1_scan_events');
  assert.deepEqual(await storage.get(firstRetryKey), retry);
  assert.equal(storage.alarmAt, Date.now() + 10000);
  t.mock.timers.setTime(storage.alarmAt);
  await restarted.alarm();
  assert.equal((await storage.get(firstRetryKey)).attempts, 2);
  assert.equal(storage.alarmAt, Date.now() + 20000);

  recoverD1 = true;
  t.mock.timers.setTime(storage.alarmAt);
  await restarted.alarm();
  assert.equal(await storage.get(firstRetryKey), undefined);
  const recovered = await storage.get(firstReceiptKey);
  assert.equal(recovered.d1_ok, true);
  assert.equal(recovered.d1_status, 'recovered');
  assert.equal(recovered.retry_count, 3);
  assert.equal(recovered.d1_inserted_on_retry, 1);
  assert.equal(batch.mock.callCount(), 4);
  assert.equal(gasRequests.length, 1);
  assert.equal((await doPost(restarted, '/clear_all')).json.cleared, true);
});

test('LogBufferDO keeps the original batch queued when the receipt transaction fails', async t => {
  const { obj, storage, gasRequests } = await logBufferFixture(t, {
    gas: () => ({ ok: true, appended: 2 }),
    d1: () => { throw new Error('synthetic D1 failure'); }
  });
  await doPost(obj, '/enqueue', logRow('rollback-a'));
  await doPost(obj, '/enqueue', logRow('rollback-b'));
  const queued = await storage.list({ prefix: 'q:' });
  storage.failNextCommit = true;

  const { json } = await doPost(obj, '/flush');
  assert.equal(json.error, 'scan_receipt_transaction_failed');
  assert.deepEqual(gasRequests[0].rows.map(row => row.log_id), ['rollback-a', 'rollback-b']);
  assert.equal(storage.commits.length, 0);
  assert.deepEqual(await storage.list({ prefix: 'q:' }), queued);
  assert.equal(await storage.get(firstReceiptKey), undefined);
  assert.equal(await storage.get(firstRetryKey), undefined);
  assert.equal(storage.alarmAt, Date.now() + 10000);
});

test('LogBufferDO coalesces flush and alarm while D1-only delivery retries AM_Att_Only independently', async t => {
  const entered = Promise.withResolvers();
  const release = Promise.withResolvers();
  let acceptAM = false;
  const { obj, restart, storage, gasRequests, batch } = await logBufferFixture(t, {
    d1Only: true,
    d1: async statements => {
      entered.resolve();
      await release.promise;
      return d1Inserted(statements);
    },
    gas: ({ rows }) => ({ ok: true, received: rows.length, accepted: acceptAM ? rows.length : 0 })
  });
  await doPost(obj, '/enqueue', logRow('morning', { location: 'Front Entrance (Morning)' }));
  await doPost(obj, '/enqueue', logRow('other-location'));

  const flush = doPost(obj, '/flush');
  await entered.promise;
  const otherFlush = doPost(obj, '/flush');
  const alarm = obj.alarm();
  await new Promise(resolve => setImmediate(resolve));
  release.resolve();
  const [{ json }, other] = await Promise.all([flush, otherFlush, alarm]);
  assert.deepEqual(other.json, json);
  assert.equal(json.appended, 2);
  assert.equal(json.am_status, 'retry_scheduled');
  assert.equal(json.scan_storage, 'd1_only');
  assert.deepEqual(storage.commits[0], [
    ['put', firstReceiptKey], ['put', firstAMKey],
    ['delete', firstQueueKey], ['delete', 'q:000000000002']
  ]);
  assert.equal((await storage.list({ prefix: 'q:' })).size, 0);
  const outbox = await storage.get(firstAMKey);
  assert.equal(outbox.attempts, 1);
  assert.equal(outbox.receipt_key, firstReceiptKey);
  assert.deepEqual(outbox.rows.map(row => row.log_id), ['morning']);
  assert.equal((await storage.get(firstReceiptKey)).am_status, 'pending_retry');
  assert.equal(storage.alarmAt, Date.now() + 10000);

  acceptAM = true;
  t.mock.timers.setTime(storage.alarmAt);
  await restart().alarm();
  assert.equal(await storage.get(firstAMKey), undefined);
  assert.equal((await storage.get(firstReceiptKey)).am_status, 'succeeded');
  assert.equal(batch.mock.callCount(), 1);
  assert.deepEqual(gasRequests, [
    { action: 'am_att_only_batch', rows: outbox.rows },
    { action: 'am_att_only_batch', rows: outbox.rows }
  ]);
});

test('LogBufferDO leaves all D1-only queue rows in place on partial acknowledgment', async t => {
  const { obj, storage, mockFetch, batch } = await logBufferFixture(t, {
    d1Only: true, d1: d1Inserted
  });
  await doPost(obj, '/enqueue', logRow('accepted', { location: 'Front Entrance (Morning)' }));
  // The real D1 normalizer skips a row with no scan code.
  await doPost(obj, '/enqueue', logRow('unacknowledged', { code: '' }));
  const queued = await storage.list({ prefix: 'q:' });

  const { json } = await doPost(obj, '/flush');
  assert.equal(json.error, 'scan_d1_write_failed');
  assert.equal(json.queued, 2);
  assert.equal(batch.mock.callCount(), 1);
  const [statements] = batch.mock.calls[0].arguments;
  assert.deepEqual(statements.map(s => s.args[0]), ['accepted']);
  assert.deepEqual(await storage.list({ prefix: 'q:' }), queued);
  assert.equal(storage.commits.length, 0);
  assert.equal(mockFetch.mock.callCount(), 0);
  assert.equal(storage.alarmAt, Date.now() + 10000);
});


test('Bathroom state self-heals when a newer physical scan is at a different bathroom', async () => {
  const { StudentLocationDO } = await loadWorker();
  const state = mockState();
  const obj = new StudentLocationDO(state, {});
  const common = { osis:'2', date:'2026-09-01', mode:'bathroom', student_name:'B', sex:'F', capacity:2 };
  await doPost(obj, '/scan_event', { ...common, event_id:'bath-a', whenISO:'2026-09-01T15:00:00.000Z', location:'Bathroom (First Floor)' });
  const moved = await doPost(obj, '/scan_event', { ...common, event_id:'bath-b', whenISO:'2026-09-01T15:05:00.000Z', location:'Bathroom (Second Floor)' });
  assert.equal(moved.json.result.action, 'bathroom_in');
  assert.equal(moved.json.result.auto_closed_previous_bathroom, 'Bathroom (First Floor)');
  const saved = await state.storage.get('s:2');
  assert.equal(saved.zone, 'bathroom');
  assert.equal(saved.loc, 'Bathroom (Second Floor)');
  assert.equal(saved.bathroom_visits, 2);
});

classSessionTest('ClassSession read repairs legacy expected-room evidence that was missing firstInISO', async (ClassSessionDO) => {
  const { effectiveClassSessionOut_ } = await loadWorker();
  const { state, operations } = trackedClassSessionState();
  await state.storage.put('state', {
    v:1,
    updatedAtISO:'2026-09-03T15:00:00.000Z',
    students:{
      juliet:{
        osis:'juliet',
        lastExpectedPhysicalEvidenceISO:'2026-09-03T14:06:37.000Z',
        out:{ isOut:false, source:'scan_event' },
        lastEventISO:'2026-09-03T14:06:37.000Z'
      }
    }
  });
  const obj = new ClassSessionDO(state, {});

  const response = await obj.fetch(new Request('https://do/state'));
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.students.juliet.firstInISO, '2026-09-03T14:06:37.000Z');
  assert.equal(body.students.juliet.firstInSource, 'legacy_expected_physical_repair');

  const effective = effectiveClassSessionOut_(body.students.juliet, '2026-09-03T14:01:00.000Z');
  assert.equal(effective.isOut, false);
  assert.equal(effective.derived, false);

  const persisted = await state.storage.get('state');
  assert.equal(persisted.students.juliet.firstInISO, '2026-09-03T14:06:37.000Z');
  assert.deepEqual(operations.slice(1), [['put', 'state', persisted]]);
  assert.deepEqual(body, { ok:true, ...persisted });
  assert.equal(persisted.updatedAtISO, CLASS_SESSION_NOW);
  await obj.fetch(new Request('https://do/state'));
  assert.equal(operations.length, 2);
});

classSessionTest('ClassSession OUT clock starts once and later away evidence does not reset it', async (ClassSessionDO) => {
  const state = mockState();
  const obj = new ClassSessionDO(state, {});
  await doPost(obj, '/mark_first_in', { osis:'3', whenISO:'2026-09-01T14:05:00.000Z', source:'classroom' });
  let out = await doPost(obj, '/set', { osis:'3', isOut:true, whenISO:'2026-09-01T14:20:00.000Z', outSinceISO:'2026-09-01T14:20:00.000Z', reason:'bathroom' });
  assert.equal(out.json.outSinceISO, '2026-09-01T14:20:00.000Z');
  out = await doPost(obj, '/set', { osis:'3', isOut:true, whenISO:'2026-09-01T14:25:00.000Z', outSinceISO:'2026-09-01T14:25:00.000Z', reason:'hallway' });
  assert.equal(out.json.outSinceISO, '2026-09-01T14:20:00.000Z');
});


test('LiveLocation physical evidence ordering survives newer Staff Pull metadata and rejects older physical rewinds', async () => {
  const { StudentLocationDO } = await loadWorker();
  const state = mockState();
  const obj = new StudentLocationDO(state, {});

  let r = await doPost(obj, '/update', {
    osis:'4', date:'2026-09-01', zone:'class', loc:'101', location_label:'101',
    source:'teacher_att_submit', updated_at:'2026-09-01T15:10:00.000Z'
  });
  assert.equal(r.json.applied, true);
  let saved = await state.storage.get('s:4');
  assert.equal(saved.location_evidence_at, '2026-09-01T15:10:00.000Z');
  assert.equal(saved.loc, '101');

  r = await doPost(obj, '/update', {
    osis:'4', date:'2026-09-01', source:'staff_pull', updated_at:'2026-09-01T15:12:00.000Z',
    held_by_email:'staff@example.org', held_by_title:'Counselor', held_by_since:'2026-09-01T15:12:00.000Z'
  });
  assert.equal(r.json.applied, true);
  saved = await state.storage.get('s:4');
  assert.equal(saved.location_evidence_at, '2026-09-01T15:10:00.000Z');
  assert.equal(saved.loc, '101');
  assert.equal(saved.held_by_email, 'staff@example.org');

  // This physical scan happened after the last physical observation but before
  // the newer Staff Pull metadata update. The overlay must not hide it.
  r = await doPost(obj, '/scan_event', {
    osis:'4', date:'2026-09-01', mode:'bathroom', location:'Bathroom (First Floor)',
    student_name:'D', sex:'M', capacity:2, event_id:'evt-physical-1511',
    whenISO:'2026-09-01T15:11:00.000Z'
  });
  assert.equal(r.json.result.action, 'bathroom_in');
  saved = await state.storage.get('s:4');
  assert.equal(saved.zone, 'bathroom');
  assert.equal(saved.location_evidence_at, '2026-09-01T15:11:00.000Z');
  assert.equal(saved.held_by_email, 'staff@example.org');

  // An older direct physical writer is also rejected by the same evidence clock.
  r = await doPost(obj, '/update', {
    osis:'4', date:'2026-09-01', zone:'class', loc:'099', location_label:'099',
    source:'teacher_att_submit', updated_at:'2026-09-01T15:09:00.000Z'
  });
  assert.equal(r.json.superseded, true);
  assert.equal(r.json.applied, false);
  saved = await state.storage.get('s:4');
  assert.equal(saved.zone, 'bathroom');
  assert.equal(saved.loc, 'Bathroom (First Floor)');
  assert.equal(saved.location_evidence_at, '2026-09-01T15:11:00.000Z');
});

classSessionTest('ClassSession observation chronology rejects backdated attendance time but accepts the later real staff observation', async (ClassSessionDO) => {
  const state = mockState();
  const obj = new ClassSessionDO(state, {});

  await doPost(obj, '/mark_first_in', { osis:'5', whenISO:'2026-09-01T14:05:00.000Z', source:'classroom_scan' });
  await doPost(obj, '/set', {
    osis:'5', isOut:true, whenISO:'2026-09-01T14:20:00.000Z',
    outSinceISO:'2026-09-01T14:20:00.000Z', reason:'bathroom', source:'scan_evidence', guardOrder:true
  });

  // Simulates the old bug: a teacher submits later but Attendance's emulated
  // scanISO is 14:10. Guarded ClassSession state must not rewind to that time.
  let r = await doPost(obj, '/set', {
    osis:'5', isOut:false, whenISO:'2026-09-01T14:10:00.000Z',
    reason:'teacher_present', source:'teacher_override', guardOrder:true
  });
  assert.equal(r.json.superseded, true);
  let raw = await state.storage.get('state');
  assert.equal(raw.students['5'].out.isOut, true);
  assert.equal(raw.students['5'].out.outSinceISO, '2026-09-01T14:20:00.000Z');
  assert.equal(raw.students['5'].lastEventISO, '2026-09-01T14:20:00.000Z');

  // Actual submit/observation time is later and legitimately returns the student IN.
  await doPost(obj, '/mark_first_in', { osis:'5', whenISO:'2026-09-01T14:25:00.000Z', source:'teacher_override' });
  r = await doPost(obj, '/set', {
    osis:'5', isOut:false, whenISO:'2026-09-01T14:25:00.000Z',
    reason:'teacher_present', source:'teacher_override', guardOrder:true
  });
  assert.equal(r.json.isOut, false);
  raw = await state.storage.get('state');
  assert.equal(raw.students['5'].firstInISO, '2026-09-01T14:05:00.000Z');
  assert.equal(raw.students['5'].lastEventISO, '2026-09-01T14:25:00.000Z');

  // A teacher observation with no prior room evidence starts first-in at the
  // observation time, not at a backdated attendance boundary.
  await doPost(obj, '/mark_first_in', { osis:'6', whenISO:'2026-09-01T14:25:00.000Z', source:'teacher_override' });
  raw = await state.storage.get('state');
  assert.equal(raw.students['6'].firstInISO, '2026-09-01T14:25:00.000Z');
});

classSessionTest('ClassSession teacher toggle fails closed without first-in and stale toggles cannot reverse newer evidence', async (ClassSessionDO) => {
  const state = mockState();
  const obj = new ClassSessionDO(state, {});

  let r = await doPost(obj, '/toggle', { osis:'7', whenISO:'2026-09-01T14:10:00.000Z', source:'teacher' });
  assert.equal(r.status, 409);
  assert.equal(r.json.error, 'no_first_in');
  let raw = await state.storage.get('state');
  assert.ok(!raw || !raw.students?.['7']);

  await doPost(obj, '/mark_first_in', { osis:'7', whenISO:'2026-09-01T14:12:00.000Z', source:'teacher_override' });
  r = await doPost(obj, '/toggle', { osis:'7', whenISO:'2026-09-01T14:20:00.000Z', source:'teacher' });
  assert.equal(r.status, 200);
  assert.equal(r.json.isOut, true);
  assert.equal(r.json.outSinceISO, '2026-09-01T14:20:00.000Z');

  r = await doPost(obj, '/toggle', { osis:'7', whenISO:'2026-09-01T14:15:00.000Z', source:'teacher' });
  assert.equal(r.status, 200);
  assert.equal(r.json.superseded, true);
  raw = await state.storage.get('state');
  assert.equal(raw.students['7'].out.isOut, true);
  assert.equal(raw.students['7'].out.outSinceISO, '2026-09-01T14:20:00.000Z');
});

test('effective ClassSession state derives scheduled OUT from bell but not after-school OUT before a home exists', async () => {
  const { effectiveClassSessionOut_ } = await loadWorker();
  const bell = '2026-09-01T13:30:00.000Z';

  assert.deepEqual(effectiveClassSessionOut_(null, bell), {
    isOut:true,
    outSinceISO:bell,
    reason:'period_start_no_in',
    source:'derived_period_start',
    byEmail:'',
    derived:true
  });

  const inRec = { osis:'8', firstInISO:'2026-09-01T13:35:00.000Z', out:{ isOut:false, source:'scan_evidence' } };
  const effectiveIn = effectiveClassSessionOut_(inRec, bell);
  assert.equal(effectiveIn.isOut, false);
  assert.equal(effectiveIn.derived, false);

  const outRec = {
    osis:'8', firstInISO:'2026-09-01T13:35:00.000Z',
    out:{ isOut:true, outSinceISO:'2026-09-01T13:50:00.000Z', reason:'bathroom', source:'scan_evidence', byEmail:'' }
  };
  const effectiveOut = effectiveClassSessionOut_(outRec, bell);
  assert.equal(effectiveOut.isOut, true);
  assert.equal(effectiveOut.outSinceISO, '2026-09-01T13:50:00.000Z');
  assert.equal(effectiveOut.derived, false);

  const afterSchoolMissing = effectiveClassSessionOut_(null, null);
  assert.equal(afterSchoolMissing.isOut, false);
  assert.equal(afterSchoolMissing.derived, false);
});

classSessionTest('Staff Pull keeps one ClassSession OUT clock through release until positive room-return evidence', async (ClassSessionDO) => {
  const state = mockState();
  const obj = new ClassSessionDO(state, {});

  await doPost(obj, '/mark_first_in', { osis:'9', whenISO:'2026-09-01T14:05:00.000Z', source:'classroom_scan' });
  let r = await doPost(obj, '/set', {
    osis:'9', isOut:true, whenISO:'2026-09-01T14:20:00.000Z',
    outSinceISO:'2026-09-01T14:20:00.000Z', reason:'staff_pull', source:'staff_pull'
  });
  assert.equal(r.json.outSinceISO, '2026-09-01T14:20:00.000Z');

  r = await doPost(obj, '/set', {
    osis:'9', isOut:true, whenISO:'2026-09-01T14:25:00.000Z',
    reason:'staff_release', source:'staff_release'
  });
  assert.equal(r.json.isOut, true);
  assert.equal(r.json.outSinceISO, '2026-09-01T14:20:00.000Z');

  r = await doPost(obj, '/set', {
    osis:'9', isOut:false, whenISO:'2026-09-01T14:30:00.000Z',
    reason:'physical_location_evidence', source:'scan_evidence', guardOrder:true
  });
  assert.equal(r.json.isOut, false);
  const raw = await state.storage.get('state');
  assert.equal(raw.students['9'].out.isOut, false);
  assert.equal(raw.students['9'].staffPullIntervals.length, 1);
  assert.equal(raw.students['9'].staffPullIntervals[0].start_at_iso, '2026-09-01T14:20:00.000Z');
  assert.equal(raw.students['9'].staffPullIntervals[0].end_at_iso, '2026-09-01T14:25:00.000Z');
});


test('legacy LiveLocation rows use updated_at as a conservative migration barrier until dedicated evidence is stamped', async () => {
  const { StudentLocationDO } = await loadWorker();
  const state = mockState();
  await state.storage.put('s:10', {
    osis:'10',
    date:'2026-09-01',
    zone:'class',
    loc:'101',
    location_label:'101',
    source:'staff_pull',
    updated_at:'2026-09-01T15:12:00.000Z',
    last_scan_event_at:'2026-09-01T15:00:00.000Z',
    held_by_email:'staff@example.org',
    held_by_since:'2026-09-01T15:12:00.000Z'
  });
  const obj = new StudentLocationDO(state, {});

  // We cannot reconstruct the pre-upgrade teacher/overlay ordering perfectly,
  // so the newest legacy updated_at is intentionally the safe rollout barrier.
  let r = await doPost(obj, '/scan_event', {
    osis:'10', date:'2026-09-01', mode:'bathroom',
    location:'Bathroom (First Floor)', student_name:'Legacy', sex:'M', capacity:2,
    event_id:'legacy-old', whenISO:'2026-09-01T15:11:00.000Z'
  });
  assert.equal(r.json.result.action, 'superseded');
  let saved = await state.storage.get('s:10');
  assert.equal(saved.loc, '101');
  assert.equal(saved.location_evidence_at, undefined);

  // The next explicit physical observation establishes the dedicated clock.
  r = await doPost(obj, '/update', {
    osis:'10', date:'2026-09-01', zone:'class', loc:'102', location_label:'102',
    source:'teacher_att_submit', updated_at:'2026-09-01T15:13:00.000Z'
  });
  assert.equal(r.json.applied, true);
  saved = await state.storage.get('s:10');
  assert.equal(saved.location_evidence_at, '2026-09-01T15:13:00.000Z');

  // Once migrated, later overlay metadata no longer moves the physical clock.
  await doPost(obj, '/update', {
    osis:'10', date:'2026-09-01', source:'staff_pull_update',
    updated_at:'2026-09-01T15:14:00.000Z', held_by_title:'Counselor'
  });
  r = await doPost(obj, '/scan_event', {
    osis:'10', date:'2026-09-01', mode:'bathroom',
    location:'Bathroom (Second Floor)', student_name:'Legacy', sex:'M', capacity:2,
    event_id:'legacy-new', whenISO:'2026-09-01T15:13:30.000Z'
  });
  assert.equal(r.json.result.action, 'bathroom_in');
  saved = await state.storage.get('s:10');
  assert.equal(saved.loc, 'Bathroom (Second Floor)');
  assert.equal(saved.location_evidence_at, '2026-09-01T15:13:30.000Z');
  assert.equal(saved.held_by_email, 'staff@example.org');
});

test('AttendanceDO keeps the actual teacher observation time for Arrival Window Present', async () => {
  const { AttendanceDO } = await loadWorker();
  const state = mockState();
  const obj = new AttendanceDO(state, {});
  const whenISO = '2026-09-02T12:47:00.000Z';

  const result = await doPost(obj, '/override', {
    date:'2026-09-02',
    periodLocal:'2',
    room:'101',
    osis:'arrival-teacher',
    codeLetter:'P',
    byEmail:'teacher@example.org',
    whenISO,
    arrivalWindow:true
  });

  assert.equal(result.status, 200);
  assert.equal(result.json.ok, true);
  assert.equal(result.json.scanISO, whenISO);
  const rec = await state.storage.get('2026-09-02|2|arrival-teacher');
  assert.equal(rec.firstISO, whenISO);
  assert.equal(rec.lastISO, whenISO);
  assert.equal(rec.scanCodeLetter, 'P');
});



test('after-school classroom home is atomically first-write-wins across kiosk rooms', async () => {
  const { StudentLocationDO } = await loadWorker();
  const state = mockState();
  const obj = new StudentLocationDO(state, {});
  const common = { osis:'after-1', date:'2026-09-02', mode:'after_school_class', student_name:'After School' };

  const first = await doPost(obj, '/scan_event', {
    ...common, event_id:'after-room-101', whenISO:'2026-09-02T19:00:00.000Z', location:'101'
  });
  assert.equal(first.json.result.action, 'after_school_in');
  assert.equal(first.json.result.after_school_home_established, true);

  const second = await doPost(obj, '/scan_event', {
    ...common, event_id:'after-room-102', whenISO:'2026-09-02T19:00:01.000Z', location:'102'
  });
  assert.equal(second.json.result.action, 'after_school_wrong_room');
  assert.equal(second.json.result.after_school_home_established, false);

  let saved = await state.storage.get('s:after-1');
  assert.equal(saved.after_school_home_room, '101');
  assert.equal(saved.loc, '102');

  const backHome = await doPost(obj, '/scan_event', {
    ...common, event_id:'after-room-101-back', whenISO:'2026-09-02T19:00:02.000Z', location:'101'
  });
  assert.equal(backHome.json.result.action, 'after_school_in');
  saved = await state.storage.get('s:after-1');
  assert.equal(saved.after_school_home_room, '101');
  assert.equal(saved.loc, '101');
});

classSessionTest('ClassSession cancel finalizes the same second-scan event without creating OUT state', async (ClassSessionDO) => {
  const state = mockState();
  const obj = new ClassSessionDO(state, {});

  await doPost(obj, '/scan_event', {
    osis:'cancel-1', event_id:'cancel-first', whenISO:'2026-09-02T14:00:00.000Z'
  });
  const prompt = await doPost(obj, '/scan_event', {
    osis:'cancel-1', event_id:'cancel-second', whenISO:'2026-09-02T14:05:00.000Z'
  });
  assert.equal(prompt.json.result.action, 'class_needs_reason');

  const cancel = await doPost(obj, '/scan_event', {
    osis:'cancel-1', event_id:'cancel-second', whenISO:'2026-09-02T14:05:00.000Z', reason:'__CANCEL__'
  });
  assert.equal(cancel.json.result.action, 'class_cancelled');
  assert.equal(cancel.json.result.state_applied, false);

  const duplicate = await doPost(obj, '/scan_event', {
    osis:'cancel-1', event_id:'cancel-second', whenISO:'2026-09-02T14:05:00.000Z', reason:'__CANCEL__'
  });
  assert.equal(duplicate.json.duplicate, true);
  assert.equal(duplicate.json.result.action, 'class_cancelled');

  const raw = await state.storage.get('state');
  assert.equal(raw.students['cancel-1'].out.isOut, false);
  assert.equal(raw.students['cancel-1'].pendingScanPrompt, undefined);
});


classSessionTest('ClassSession physical_evidence atomically derives scheduled OUT from the bell and returns IN on positive room evidence', async (ClassSessionDO) => {
  const state = mockState();
  const obj = new ClassSessionDO(state, {});

  let r = await doPost(obj, '/physical_evidence', {
    osis:'perf-phys-1',
    expected:false,
    whenISO:'2026-09-02T14:08:00.000Z',
    defaultOutSinceISO:'2026-09-02T14:00:00.000Z',
    reason:'morning_in',
    source:'scan_evidence'
  });
  assert.equal(r.status, 200);
  assert.equal(r.json.isOut, true);
  assert.equal(r.json.outSinceISO, '2026-09-02T14:00:00.000Z');

  r = await doPost(obj, '/physical_evidence', {
    osis:'perf-phys-1',
    expected:true,
    whenISO:'2026-09-02T14:12:00.000Z',
    reason:'physical_location_evidence',
    source:'scan_evidence'
  });
  assert.equal(r.status, 200);
  assert.equal(r.json.isOut, false);
  assert.equal(r.json.firstInISO, '2026-09-02T14:12:00.000Z');
});

classSessionTest('ClassSession physical_evidence preserves the first OUT clock and delayed positive evidence can improve firstIn without rewinding current state', async (ClassSessionDO) => {
  const state = mockState();
  const obj = new ClassSessionDO(state, {});

  await doPost(obj, '/physical_evidence', {
    osis:'perf-phys-2',
    expected:true,
    whenISO:'2026-09-02T14:05:00.000Z',
    source:'scan_evidence'
  });

  let r = await doPost(obj, '/physical_evidence', {
    osis:'perf-phys-2',
    expected:false,
    whenISO:'2026-09-02T14:20:00.000Z',
    defaultOutSinceISO:'2026-09-02T14:00:00.000Z',
    reason:'bathroom_in',
    source:'scan_evidence'
  });
  assert.equal(r.json.isOut, true);
  assert.equal(r.json.outSinceISO, '2026-09-02T14:20:00.000Z');

  r = await doPost(obj, '/physical_evidence', {
    osis:'perf-phys-2',
    expected:false,
    whenISO:'2026-09-02T14:25:00.000Z',
    defaultOutSinceISO:'2026-09-02T14:00:00.000Z',
    reason:'hallway',
    source:'scan_evidence'
  });
  assert.equal(r.json.outSinceISO, '2026-09-02T14:20:00.000Z');

  r = await doPost(obj, '/physical_evidence', {
    osis:'perf-phys-2',
    expected:true,
    whenISO:'2026-09-02T14:03:00.000Z',
    source:'scan_evidence'
  });
  assert.equal(r.json.superseded, true);
  assert.equal(r.json.first_in_improved, true);

  const raw = await state.storage.get('state');
  assert.equal(raw.students['perf-phys-2'].firstInISO, '2026-09-02T14:03:00.000Z');
  assert.equal(raw.students['perf-phys-2'].out.isOut, true);
  assert.equal(raw.students['perf-phys-2'].out.outSinceISO, '2026-09-02T14:20:00.000Z');
  assert.equal(raw.students['perf-phys-2'].lastEventISO, '2026-09-02T14:25:00.000Z');
});

classSessionTest('after-school physical_evidence does not manufacture OUT before a home first-IN exists', async (ClassSessionDO) => {
  const state = mockState();
  const obj = new ClassSessionDO(state, {});

  let r = await doPost(obj, '/physical_evidence', {
    osis:'perf-after-1',
    expected:false,
    whenISO:'2026-09-02T19:01:00.000Z',
    defaultOutSinceISO:'2026-09-02T19:01:00.000Z',
    reason:'away_from_after_school_home',
    source:'scan_evidence',
    awayRequiresFirstIn:true
  });
  assert.equal(r.json.skipped, true);
  assert.equal(r.json.reason, 'no_first_in');

  r = await doPost(obj, '/physical_evidence', {
    osis:'perf-after-1',
    expected:true,
    whenISO:'2026-09-02T19:02:00.000Z',
    source:'scan_evidence',
    awayRequiresFirstIn:true
  });
  assert.equal(r.json.isOut, false);

  r = await doPost(obj, '/physical_evidence', {
    osis:'perf-after-1',
    expected:false,
    whenISO:'2026-09-02T19:05:00.000Z',
    defaultOutSinceISO:'2026-09-02T19:05:00.000Z',
    reason:'away_from_after_school_home',
    source:'scan_evidence',
    awayRequiresFirstIn:true
  });
  assert.equal(r.json.isOut, true);
  assert.equal(r.json.outSinceISO, '2026-09-02T19:05:00.000Z');
});

classSessionTest('ClassSession expires stored state only after 18 hours, before any legacy repair', async (ClassSessionDO) => {
  const { state, operations } = trackedClassSessionState();
  const obj = new ClassSessionDO(state, {});
  const previous = {
    v:1,
    updatedAtISO:'2026-09-02T22:00:00.000Z',
    students:{ '1':{ osis:'1', out:{ isOut:true } } }
  };
  await state.storage.put('state', previous);
  let response = await obj.fetch(new Request('https://do/state'));
  assert.deepEqual(await response.json(), { ok:true, ...previous });
  assert.equal(operations.length, 1);

  previous.updatedAtISO = '2026-09-02T21:59:59.999Z';
  previous.students['1'].lastExpectedPhysicalEvidenceISO = '2026-09-02T21:55:00.000Z';
  await state.storage.put('state', previous);
  response = await obj.fetch(new Request('https://do/state'));
  assert.equal(response.status, 200);
  const fresh = { v:1, students:{}, updatedAtISO:CLASS_SESSION_NOW, resetFromISO:previous.updatedAtISO };
  assert.deepEqual(await response.json(), { ok:true, ...fresh });
  assert.deepEqual(operations.slice(2), [['put', 'state', fresh]]);
});

classSessionTest('ClassSession distinguishes cafeteria scans, classroom scans, and ordered physical returns for away intervals', async (ClassSessionDO) => {
  const { state, operations } = trackedClassSessionState();
  const obj = new ClassSessionDO(state, {});
  const osis = '1';
  const bell = '2026-09-03T14:00:00.000Z';
  const started = '2026-09-03T14:10:00.000Z';
  const cafeteria = '2026-09-03T14:15:00.000Z';
  const classroom = '2026-09-03T14:20:00.000Z';
  const returned = '2026-09-03T14:25:00.000Z';
  const laterFirstIn = '2026-09-03T14:05:00.000Z';
  const read = async () => (await state.storage.get('state')).students[osis];

  await doPost(obj, '/mark_first_in', { osis, whenISO:laterFirstIn, source:'test_fixture' });
  for (const route of ['/staff_pull_event', '/phone_pass_event']) {
    const response = await doPost(obj, route, { osis, action:'start', whenISO:started, periodStartISO:bell, phase:'active' });
    assert.equal(response.status, 200);
    assert.equal(response.json.isOut, true);
    assert.equal(response.json.interval_open, true);
  }

  const before = await read();
  const stale = await doPost(obj, '/physical_evidence', { osis, expected:true, whenISO:bell });
  assert.deepEqual(stale.json, {
    ok:true, osis, superseded:true, firstInISO:bell, first_in_improved:true, isOut:true, outSinceISO:started
  });
  const after = await read();
  assert.deepEqual(after, { ...before, firstInISO:bell, firstInSource:'scan_evidence' });
  const writeCount = operations.length;
  const staleAway = await doPost(obj, '/physical_evidence', { osis, expected:false, whenISO:laterFirstIn });
  assert.equal(staleAway.json.superseded, true);
  assert.equal(staleAway.json.first_in_improved, false);
  assert.equal(operations.length, writeCount);

  const caf = await doPost(obj, '/scan_event', { osis, event_id:'caf', caf_lunch:true, whenISO:cafeteria });
  assert.equal(caf.json.result.action, 'class_back');
  let record = await read();
  assert.equal(record.staffPullIntervals[0].end_at_iso, '');
  assert.equal(record.phonePassIntervals[0].end_at_iso, '');

  const room = await doPost(obj, '/scan_event', { osis, event_id:'room', allow_repeat:true, whenISO:classroom });
  assert.equal(room.json.result.action, 'class_repeat');
  record = await read();
  assert.deepEqual(record.staffPullIntervals[0], {
    ...before.staffPullIntervals[0], end_at_iso:classroom,
    release_source:'staff_pull_class_scan_auto_release', release_reason:'physical_classroom_scan', release_byEmail:'system'
  });
  assert.equal(record.phonePassIntervals[0].end_at_iso, '');

  await doPost(obj, '/staff_pull_event', { osis, action:'start', whenISO:classroom, phase:'active' });
  const evidence = await doPost(obj, '/physical_evidence', { osis, expected:true, whenISO:returned });
  assert.deepEqual(evidence.json, { ok:true, osis, firstInISO:bell, first_in_improved:false, isOut:false, outSinceISO:null });
  record = await read();
  for (const interval of [record.staffPullIntervals[1], record.phonePassIntervals[0]]) {
    assert.equal(interval.end_at_iso, returned);
    assert.equal(interval.release_source, 'scan_evidence');
    assert.equal(interval.release_reason, 'physical_location_evidence');
    assert.equal(interval.release_byEmail, '');
  }
  assert.equal(record.lastEventISO, returned);
});

classSessionTest('ClassSession guarded mutations persist before logging and preserve restore and clear payloads', async (ClassSessionDO, t) => {
  const { state, operations } = trackedClassSessionState();
  const obj = new ClassSessionDO(state, {});
  const osis = '1';
  const other = '2';
  const firstIn = '2026-09-03T14:00:00.000Z';
  const outSince = '2026-09-03T14:10:00.000Z';
  const observed = '2026-09-03T14:12:00.000Z';
  const whenISO = '2026-09-03T14:20:00.000Z';
  const byEmail = 'fixture@example.test';
  const before = { osis, firstInISO:firstIn, lastEventISO:firstIn, out:{ isOut:false } };
  await state.storage.put('state', { v:1, students:{ [osis]:before }, updatedAtISO:firstIn });
  operations.length = 0;
  t.mock.method(console, 'log', (tag, payload) => operations.push(['log', tag, JSON.parse(payload)]));

  async function post(route, body, status, json) {
    const response = await doPost(obj, route, body);
    assert.equal(response.status, status);
    assert.deepEqual(response.json, json);
  }
  function expectLog(expected) {
    assert.deepEqual(operations.shift(), ['log', '[outin_mutation]', expected]);
  }
  async function expectWrite(students) {
    const expected = { v:1, students, updatedAtISO:CLASS_SESSION_NOW };
    assert.deepEqual(operations.shift(), ['put', 'state', expected]);
    assert.deepEqual(await state.storage.get('state'), expected);
  }

  const source = 'test_set';
  const reason = 'Bathroom';
  const emptyOut = { isOut:false, outSinceISO:null, reason:'', source:'', byEmail:'' };
  const out = { isOut:true, outSinceISO:outSince, reason, source, byEmail };
  const afterSet = { ...before, out, lastEventISO:observed, staffPullIntervals:[] };
  await post('/set', { osis, whenISO:observed, outSinceISO:outSince, isOut:true, source, reason, byEmail, guardOrder:true },
    200, { ok:true, osis, isOut:true, outSinceISO:outSince });
  await expectWrite({ [osis]:afterSet });
  expectLog({ kind:'class_session_set', osis, whenISO:observed, requestedIsOut:true, source, reason, byEmail, previous:emptyOut, next:out });
  for (const route of ['/set', '/toggle']) {
    await post(route, { osis, whenISO:outSince, isOut:false, guardOrder:true },
      200, { ok:true, osis, superseded:true, isOut:true, outSinceISO:outSince });
  }
  await post('/toggle', { osis:other, whenISO }, 409, { ok:false, error:'no_first_in', osis:other });
  assert.deepEqual(operations, []);

  const flush = { whenISO, isOut:true, reason:'period_flush_no_scan', source:'period_end_flush', byEmail };
  await post('/bulk_set', { updates:[{ osis, ...flush }, { osis:other, ...flush }, {}] },
    200, { ok:true, applied:1, skipped:1 });
  const flushLog = { kind:'class_session_bulk_set', whenISO, requestedIsOut:true, source:flush.source, reason:flush.reason, byEmail };
  const otherOut = { isOut:true, outSinceISO:whenISO, reason:flush.reason, source:flush.source, byEmail };
  const otherRecord = { osis:other, out:otherOut, lastEventISO:whenISO };
  await expectWrite({ [osis]:afterSet, [other]:otherRecord });
  expectLog({ ...flushLog, osis, skipped:true, skipReason:'period_flush_blocked_by_first_in', previous:out });
  expectLog({ ...flushLog, osis:other, skipped:false, previous:emptyOut, next:otherOut });

  const metadata = { osis, whenISO, source:'test_staff', byEmail };
  const afterToggle = { ...afterSet, lastEventISO:whenISO, out:{ isOut:false, source:metadata.source, byEmail } };
  await post('/toggle', metadata, 200, { ok:true, osis, isOut:false, outSinceISO:null });
  await expectWrite({ [osis]:afterToggle, [other]:otherRecord });
  expectLog({ kind:'class_session_toggle', ...metadata, previous:out, next:{ ...emptyOut, source:metadata.source, byEmail } });

  await post('/restore', { ...metadata, rec:{ ...before, osis:'ignored' } }, 200, { ok:true, osis, restored:true, cleared:false });
  await expectWrite({ [osis]:before, [other]:otherRecord });
  expectLog({ kind:'class_session_restore', ...metadata, previous:afterToggle, next:before });
  await post('/restore', { ...metadata, osis:other, rec:null }, 200, { ok:true, osis:other, restored:false, cleared:true });
  await expectWrite({ [osis]:before });
  expectLog({ kind:'class_session_restore', ...metadata, osis:other, previous:otherRecord, next:null });

  await post('/clear', metadata, 200, { ok:true, osis, cleared:true });
  await expectWrite({});
  expectLog({ kind:'class_session_clear', ...metadata, previous:before, next:null });
  await post('/clear', metadata, 200, { ok:true, osis, cleared:false, skipped:true });
  expectLog({ kind:'class_session_clear', ...metadata, previous:null, next:null, skipped:true, skipReason:'no_existing_record' });
  assert.deepEqual(operations, []);
});

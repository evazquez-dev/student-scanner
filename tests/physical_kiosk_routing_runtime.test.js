const test = require('node:test');
const assert = require('node:assert/strict');
const { pathToFileURL } = require('node:url');
const path = require('node:path');

const workerSrc = path.resolve(__dirname, '..', '..', 'cf-redcake', 'red-cake-77d5', 'src');
const workerUrl = pathToFileURL(path.join(workerSrc, 'worker.js')).href;

async function loadWorkerFresh(){
  return import(workerUrl + `?physical_kiosk_routing=${Date.now()}_${Math.random()}`);
}

function envFixture(records = [], reads = []){
  const bell = {
    tz:'America/New_York',
    periods:[
      { id:'2', start:'11:00', end:'11:50' },
      { id:'LCH1', start:'12:00', end:'12:30' }
    ]
  };
  const classes = {
    classes:{ '1001':{ '2':'201', 'LCH1':'Caf' } },
    courses:{ '1001':{ '2':'Math', 'LCH1':'LUNCH' } }
  };
  const supervised = {
    assignments:[{
      teacherEmail:'teacher@example.org',
      periodLocal:'LCH1',
      room:'405',
      label:'Supervised Lunch (405)',
      osisList:['1001']
    }]
  };
  const values = new Map([
    ['bell_schedule_v1', JSON.stringify(bell)],
    ['student_classes_v1', JSON.stringify(classes)],
    ['att_cfg_v1', { late_min:8, webapp_schedule_mode:'special' }],
    ['supervised_lunch_v1:2026-09-02', supervised],
    ...records
  ]);
  return {
    LATE_MINUTES:'8',
    ROSTER:{
      async get(key, type){
        reads.push(key);
        const value = values.get(String(key));
        if (value == null) return null;
        const wantsJson = type === 'json' || type?.type === 'json';
        if (wantsJson) return typeof value === 'string' ? JSON.parse(value) : value;
        return typeof value === 'string' ? value : JSON.stringify(value);
      }
    }
  };
}

test('Supervised Lunch overrides Caf during the active lunch period', async () => {
  const { kioskAccessForOsis } = await loadWorkerFresh();
  const env = envFixture();

  const supervised = await kioskAccessForOsis(env, '1001', '405', 30, 12 * 60 + 5, '2026-09-02');
  const cafeteria = await kioskAccessForOsis(env, '1001', 'Caf', 30, 12 * 60 + 5, '2026-09-02');

  assert.equal(supervised.mode, 'in_class');
  assert.equal(supervised.periodLocal, 'LCH1');
  assert.equal(supervised.allowed, true);
  assert.equal(supervised.shouldRoom, '405');
  assert.equal(supervised.course, 'Supervised Lunch (405)');
  assert.equal(supervised.supervisedLunch, true);

  assert.equal(cafeteria.allowed, false);
  assert.equal(cafeteria.shouldRoom, '405');
});

test('Supervised Lunch overrides Caf during the Arrival Window before lunch', async () => {
  const { kioskAccessForOsis } = await loadWorkerFresh();
  const env = envFixture();

  // Period 2 ends 11:50, LCH1 begins 12:00. At 11:55 the next period is
  // the Arrival Window and positive Present evidence may be recorded early.
  const supervised = await kioskAccessForOsis(env, '1001', '405', 30, 11 * 60 + 55, '2026-09-02');
  const cafeteria = await kioskAccessForOsis(env, '1001', 'Caf', 30, 11 * 60 + 55, '2026-09-02');

  assert.equal(supervised.mode, 'transition');
  assert.equal(supervised.periodLocal, 'LCH1');
  assert.equal(supervised.allowed, true);
  assert.equal(supervised.shouldRoom, '405');
  assert.equal(supervised.course, 'Supervised Lunch (405)');
  assert.equal(supervised.attendance, 'Present');
  assert.equal(supervised.supervisedLunch, true);

  assert.equal(cafeteria.allowed, false);
  assert.equal(cafeteria.shouldRoom, '405');
});

test('kiosk preserves the configured late threshold and the After School response', async () => {
  const { kioskAccessForOsis } = await loadWorkerFresh();
  const env = envFixture();
  const at = minutes => kioskAccessForOsis(env, '1001', '405', undefined, minutes, '2026-09-02');

  assert.equal((await at(12 * 60 + 8)).attendance, 'Present');
  assert.equal((await at(12 * 60 + 9)).attendance, 'Late');
  assert.deepEqual(await at(12 * 60 + 30), {
    mode: 'after_school',
    allowed: true,
    shouldRoom: '405',
    attendance: 'After School',
    late_min: 8,
    after_school_end_min: 16 * 60 + 30
  });
});

test('warm lunch routing reuses the same date and mode, then reloads on either change', async t => {
  const { kioskAccessForOsis } = await loadWorkerFresh();
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-09-02T16:05:00Z') });
  const first = '2026-09-02';
  const next = '2026-09-03';
  const liveFirst = 'supervised_lunch_v1:' + first;
  const liveNext = 'supervised_lunch_v1:' + next;
  const practiceNext = 'practice:v1:' + next + ':' + liveNext;
  const reads = [];
  const alternate = {
    teacher_email: ' Teacher@example.org ', period_local: ' lch1 ',
    roomLabel: 'RM 406', osis_list: ['1001', ' 1001 '],
  };
  const cfg = { late_min: 8, webapp_schedule_mode: 'special' };
  const env = envFixture([
    [liveNext, []],
    [practiceNext, [{ ...alternate, roomLabel: 'RM 404' }, alternate]],
    ['att_cfg_v1', cfg],
    ['student_classes_v1', {
      classes: { 1001: { LCH1: 'Caf' } },
      courses: { 1001: { LCH1: 'Lunch' } },
      lunch_dual: { 1001: { LCH1: {
        original_room: 'Lunch', original_label: 'Lunch (Caf)',
        special_room: 'RM 300', special_label: 'Scheduled Lunch (300)',
      } } },
    }],
  ], reads);
  const practice = { ...env, __SYSTEM_MODE: { mode: 'practice', practice_day: next } };
  const check = async (scope, date, room, course, supervisedLunch, minutes = 12 * 60 + 5) => {
    const result = await kioskAccessForOsis(scope, '1001', room, 30, minutes, date);
    assert.deepEqual(
      [result.periodLocal, result.allowed, result.shouldRoom, result.course, result.supervisedLunch, result.attendance],
      ['LCH1', true, room, course, supervisedLunch, 'Present']
    );
  };

  await check(env, first, '405', 'Supervised Lunch (405)', true);
  await check(env, first, '405', 'Supervised Lunch (405)', true, 11 * 60 + 55);
  await check(env, next, '300', 'Scheduled Lunch (300)', false);
  await check(practice, next, '406', 'Supervised Lunch (406)', true);
  await check(practice, next, '406', 'Supervised Lunch (406)', true, 11 * 60 + 55);
  assert.equal((await kioskAccessForOsis(practice, '1001', '300', 30, 11 * 60 + 55, next)).allowed, false);

  cfg.webapp_schedule_mode = 'original';
  t.mock.timers.tick(15_001);
  await check(env, next, 'Caf', 'Lunch (Caf)', false);
  await check(env, first, '405', 'Supervised Lunch (405)', true);
  assert.deepEqual(reads.filter(key => key.includes('supervised_lunch_v1:')), [
    liveFirst, liveNext, practiceNext, liveNext, liveFirst,
  ]);
});

test('scanner lookup, authoritative scan, and student dashboard use physical routing through src/index.js', async t => {
  const date = '2026-09-02';
  const osis = '000000123';
  const student = { email: 'student@example.org', osis, name: 'Synthetic Student' };
  const lunchCourse = 'Supervised Lunch (405)';
  const whenISO = date + 'T11:45:00.000Z';
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse(whenISO) });
  const outbound = t.mock.method(globalThis, 'fetch', () => {
    throw new Error('Unexpected outbound fetch');
  });
  const env = envFixture([
    ['roster_v1', { ts: whenISO, rows: [{ o: osis, n: student.name }] }],
    ['student:sessions:synthetic', student],
    ['locs_v1', { locations: [{ name: '310', mode: 'class' }] }],
    ['bell_schedule_v1', { tz: 'America/New_York', periods: [
      { id: '0', start: '07:30', end: '08:00' },
      { id: 'ADV', start: '08:00', end: '08:32' },
      { id: '2', start: '11:00', end: '11:50' },
      { id: 'LCH1', start: '12:00', end: '12:30' },
      { id: '3', start: '12:35', end: '13:15' }
    ] }],
    ['student_classes_v1', {
      classes: { [osis]: { 0: '101', ADV: '310', 2: '201', LCH1: 'Caf', 3: '222' } },
      courses: { [osis]: { 0: 'Period 0 Course', ADV: 'Advisory', 2: 'Math', LCH1: 'LUNCH', 3: 'Science' } }
    }],
    ['supervised_lunch_v1:' + date, { assignments: [{
      teacherEmail: 'teacher@example.org', periodLocal: 'LCH1', room: '405',
      label: lunchCourse, osisList: [osis]
    }] }]
  ]);
  const calls = [];
  const namespace = (binding, respond) => ({
    idFromName: name => name,
    get: name => ({
      async fetch(input, options) {
        const url = new URL(input);
        const body = options?.body ? JSON.parse(options.body) : undefined;
        calls.push({ binding, name, path: url.pathname, query: Object.fromEntries(url.searchParams), body });
        return Response.json(respond(url.pathname));
      }
    })
  });
  const attendance = { status: 'Present' };
  const session = { firstInISO: date + 'T16:01:00.000Z' };
  env.STUDENT_LOC = namespace('student', path => path === '/get' ? null : {
    ok: true, duplicate: false,
    result: { action: 'class_first', allowed: 'class_present', state_applied: true }
  });
  env.ATTENDANCE_DO = namespace('attendance', () => ({ ok: true, row: attendance }));
  env.CLASS_SESSION_DO = namespace('session', () => ({ ok: true, rec: session }));
  env.LOG_BUFFER = namespace('log', () => ({ ok: true }));
  env.FIDELITY_EVENT_BUFFER = namespace('fidelity', () => ({ ok: true }));

  const { default: worker } = await import(pathToFileURL(path.join(workerSrc, 'index.js')).href);
  const request = async (route, init) => {
    const pending = [];
    const response = await worker.fetch(new Request('https://worker.example.invalid' + route, init), env, {
      waitUntil(promise) { pending.push(promise); }
    });
    await Promise.all(pending);
    const data = await response.json();
    assert.equal(response.status, 200, JSON.stringify(data));
    return data;
  };
  const post = fields => request('/', {
    method: 'POST',
    headers: { origin: 'http://localhost:8080' },
    body: new URLSearchParams({ code: osis, ...fields })
  });
  const current = body => [body.current_period, body.current_room, body.current_course_section];

  const stale = await post({ action: 'lookup', debug_hhmm: '07:45' });
  assert.equal(stale.found, true);
  assert.deepEqual(current(stale), ['0', '101', 'Period 0 Course']);
  const lunch = await post({ action: 'lookup', debug_hhmm: '12:05' });
  assert.equal(lunch.found, true);
  assert.deepEqual(current(lunch), ['LCH1', '405', lunchCourse]);
  assert.deepEqual(calls.map(({ binding, name, path, query }) => [binding, name, path, query]), [
    ['student', 'GLOBAL', '/get', { osis }],
    ['student', 'GLOBAL', '/get', { osis }]
  ]);

  calls.length = 0;
  t.mock.timers.setTime(Date.parse(date + 'T16:05:00.000Z'));
  const scan = await post({
    action: 'scan_event', event_id: 'physical-routing-test', whenISO, location: '310',
    device_id: 'synthetic-kiosk', input_method: 'rfid'
  });
  assert.equal(scan.ok, true);
  assert.equal(scan.period_id, 'ADV');
  assert.deepEqual(current(scan.resolved), ['ADV', '310', 'Advisory']);
  assert.equal(scan.resolved.class_now, '310');
  const scanCall = calls.find(call => call.binding === 'student' && call.path === '/scan_event');
  assert.equal(scanCall.body.mode, 'class');
  const classContext = scanCall.body.class_context;
  assert.deepEqual([classContext.period_id, classContext.room, classContext.should_room, classContext.attendance],
    ['ADV', '310', '310', 'Present']);
  const record = calls.find(call => call.binding === 'attendance' && call.path === '/record');
  assert.equal(record.name, 'att:' + date);
  assert.deepEqual([record.body.periodLocal, record.body.room, record.body.whenISO, record.body.status],
    ['ADV', '310', whenISO, 'Present']);
  const log = calls.find(call => call.binding === 'log' && call.path === '/enqueue').body;
  assert.equal(log.period_id, 'ADV');
  assert.deepEqual(current(JSON.parse(log.resolved)), ['ADV', '310', 'Advisory']);

  calls.length = 0;
  const dashboard = await request('/student/dashboard', { headers: { cookie: 'stu_sess=synthetic' } });
  assert.equal(dashboard.ok, true);
  assert.equal(dashboard.date, date);
  assert.equal(dashboard.schedule.mode, 'in_class');
  assert.deepEqual(dashboard.schedule.now, {
    periodLocal: 'LCH1', room: '405', course: lunchCourse,
    start: '12:00', end: '12:30', range: '12:00 PM - 12:30 PM'
  });
  assert.deepEqual(dashboard.schedule.window.map(({ periodLocal, room, course }) => [periodLocal, room, course]), [
    ['2', '201', 'Math'],
    ['LCH1', '405', lunchCourse],
    ['3', '222', 'Science']
  ]);
  assert.deepEqual(dashboard.attendance, attendance);
  assert.deepEqual(dashboard.session, session);
  assert.deepEqual(calls.map(({ binding, name, path, query }) => [binding, name, path, query]), [
    ['student', 'GLOBAL', '/get', { osis }],
    ['attendance', 'att:' + date, '/get', { date, periodLocal: 'LCH1', osis }],
    ['session', 'cs:' + date + ':405:LCH1', '/one', { osis }]
  ]);
  assert.equal(outbound.mock.callCount(), 0);
});

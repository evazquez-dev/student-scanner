// EAGLENEST_TEACHER_ATT_CUSTOM_PERIOD_CASE_V1
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = fs.readFileSync(path.join(__dirname, '../admin/teacher_attendance.js'), 'utf8');

function extract(name) {
  const match = source.match(new RegExp('^function ' + name + '\\([^\\n]*\\)\\s*\\{[\\s\\S]*?^\\}', 'm'));
  assert.ok(match, `Missing function ${name}`);
  return match[0];
}

function setup(demo = false) {
  const periodInput = { value: 'Test1', options: [{ value: 'Test1' }, { value: 'Test2' }] };
  const roomInput = { value: '', options: [] };
  const roomLabelEl = {};
  const opts = {
    rooms: ['999'],
    rooms_by_period: { Test1: ['205', '211'], Test2: ['309'], TEST1: ['777'], '1': ['101'], Empty: [] },
    advisors_by_period: { ADV: ['Advisor A'], FM1: ['Advisor B'] },
    teacher_advisors_by_period: { ADV: ['Advisor A'] },
    lunch_advisors_by_period: { LCH1: ['Lunch'], LCH2: ['Advisor C'] },
    period_options: [{ value: 'Test1', editable: false, started: false }, { value: 'Test2', editable: false, started: false }]
  };
  const context = vm.createContext({
    DEMO_MODE: demo, PAGE_MODE: 'class', ADVISOR_PERIODS: new Set(['ADV','FM1']),
    LUNCH_ADVISOR_UI_PERIODS: new Set(['LCH1','LCH2']), TEACHER_OPTS_CACHE: opts,
    periodInput, roomInput, roomLabelEl, qs: () => new URLSearchParams(),
    fillSelect: (el, items, placeholder, keep) => {
      el.options = [{ value: '', textContent: placeholder }, ...items.map(x => ({ value: String(x?.value ?? x) }))];
      el.value = keep;
    },
    renderPhysicalRoomContext() {}, renderResourceBookingNotice() {}, renderAttendanceReadOnlyState() {},
    localStorage: { setItem() {} }, sessionStorage: { setItem() {} }
  });
  const functions = ['periodKey','isAdvisorPeriod','isLunchAdvisorUiPeriod','periodOptionFor','isAttendancePeriodEditable', 'attendanceRoomChoicesForPeriod','applyRoomDropdownFromOpts','syncPeriodOptionStates'];
  vm.runInContext(functions.map(extract).join('\n'), context);
  return { context, opts, periodInput, roomInput, roomLabelEl };
}
const arr = value => Array.from(value);
const choices = (x, key) => arr(x.context.attendanceRoomChoicesForPeriod(x.opts, key));
const shown = x => x.roomInput.options.map(o => o.value).filter(Boolean);

test('custom IDs use exact case; no accidental merging or fallback', () => {
  const x = setup();
  assert.deepEqual(choices(x, 'Test1'), ['205','211']);
  assert.deepEqual(choices(x, 'Test2'), ['309']);
  assert.deepEqual(choices(x, 'TEST1'), ['777']);
  assert.deepEqual(choices(x, ' Test1 '), ['205','211']);
  assert.deepEqual(choices(x, 'test1'), []);
  assert.deepEqual(choices(x, 'Empty'), []);
  assert.deepEqual(choices(x, 'missing'), []);
  assert.deepEqual(choices(x, '1'), ['101']);
});

test('initial dropdown and period changes retain the exact room scope, even before class', () => {
  const x = setup();
  x.context.applyRoomDropdownFromOpts(x.opts, '211');
  assert.deepEqual(shown(x), ['205','211']);
  assert.equal(x.roomInput.value, '211');
  assert.equal(x.roomLabelEl.textContent, 'Room');
  assert.equal(x.context.isAttendancePeriodEditable('Test1'), false);
  x.periodInput.value = 'Test2';
  x.context.applyRoomDropdownFromOpts(x.opts, '211');
  assert.deepEqual(shown(x), ['309']);
  assert.equal(x.roomInput.value, '');
});

test('period ticker refresh uses original ID and retains valid selection', () => {
  const x = setup();
  x.context.applyRoomDropdownFromOpts(x.opts, '211');
  x.opts.rooms_by_period.Test1 = ['211','212'];
  x.context.syncPeriodOptionStates(x.opts);
  assert.deepEqual(shown(x), ['211','212']);
  assert.equal(x.roomInput.value, '211');
  assert.equal(x.periodInput.options[0].disabled, false);
  assert.equal(x.context.isAttendancePeriodEditable('Test1'), false);
});

test('advisory, lunch, uppercase testing IDs and demo behavior remain intact', () => {
  const x = setup();
  assert.deepEqual(choices(x, 'adv'), ['Advisor A']);
  assert.deepEqual(choices(x, 'FM1'), ['Advisor B']);
  assert.deepEqual(choices(x, 'lch1'), ['Lunch']);
  assert.deepEqual(choices(x, 'LCH2'), ['Advisor C']);
  x.periodInput.value = 'ADV';
  x.context.applyRoomDropdownFromOpts(x.opts);
  assert.equal(x.roomLabelEl.textContent, 'Advisor');
  assert.equal(x.roomInput.value, 'Advisor A');
  assert.deepEqual(choices(setup(true), 'missing'), ['999']);
});

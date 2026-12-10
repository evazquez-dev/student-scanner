const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..', '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const index = read('cf-redcake/red-cake-77d5/src/index.js');
const route = read('cf-redcake/red-cake-77d5/src/routes/student-scans.js');
const service = read('cf-redcake/red-cake-77d5/src/services/student-scans.js');

test('Student Scans modular route owns roster and scans-query report reads', () => {
  assert.match(index, /handleStudentScansRequest/);
  assert.match(route, /STUDENT_SCANS_PATHS/);
  assert.match(route, /handleRoster/);
  assert.match(route, /handleScansQuery/);
});

test('Student Scans service preserves Practice merge and Live GAS contracts', () => {
  assert.match(service, /action: 'roster'/);
  assert.match(service, /action: 'scans_query'/);
  assert.match(service, /const merged = new Map\(\)/);
  assert.match(service, /listStudentScanCorrections/);
  assert.match(service, /Math\.min\(Math\.max\(Number\(max \|\| 5000\)/);
});


test('Student Scans UI distinguishes Daily Attendance corrections from cutoff corrections', () => {
  const ui = read('student-scanner/admin/student_scans.js');
  assert.match(ui, /Daily Attendance Correction/);
  assert.match(ui, /replace_daily_attendance_scan_time/);
  assert.match(ui, /isDailyAttendanceCorrection/);
  // V3.2: verify the physical-history behavior instead of requiring a deleted cutoff helper.
  const start=ui.indexOf('function annotatePhysicalScans(');
  const end=ui.indexOf('function setText(',start);
  assert.ok(start>=0&&end>start);
  const code=ui.slice(start,end);
  const vm=require('node:vm');
  const date='2026-12-10';
  const rows=[
    {whenISO:'2026-12-10T12:38:35.000Z',location:'Front Entrance (Morning)',logId:'entrance'},
    {whenISO:'2026-12-10T13:05:00.000Z',location:'314',logId:'class'}
  ];
  const cutoff={date,whenISO:'2026-12-10T13:15:00.000Z',type:'excused_mark_off_campus',effect:'ignore_earlier_scans_for_date'};
  const daily={date,whenISO:'2026-12-10T12:55:00.000Z',type:'daily_attendance_correction',effect:'replace_daily_attendance_scan_time',originalLogId:'entrance'};
  const evaluate=corrections=>vm.runInNewContext(code+'\napplyCorrections(rows, corrections)',{
    rows,corrections,dtParts:()=>({dateKey:date})
  });
  for(const effect of ['ignore_earlier_scans_for_date','location_transition_only']) {
    const actual=evaluate([{...cutoff,effect},daily]);
    assert.equal(actual.length,rows.length);
    for(let i=0;i<rows.length;i++) {
      assert.equal(actual[i].logId,rows[i].logId);
      assert.equal(actual[i].whenISO,rows[i].whenISO);
    }
    assert.match(actual[0].correctionNote,/Before location correction/);
    assert.match(actual[0].correctionNote,/Daily arrival adjusted/);
    assert.doesNotMatch(actual[1].correctionNote,/Daily arrival adjusted/);
  }
  const reversed=evaluate([{...cutoff,reversed:true},{...daily,active:false}]);
  assert.equal(reversed.length,rows.length);
  assert.equal(reversed[0].correctionNote,'');
  assert.equal(reversed[1].correctionNote,'');
  assert.match(ui,/const morning = computeMorning\(rows, corrections\)/);
});

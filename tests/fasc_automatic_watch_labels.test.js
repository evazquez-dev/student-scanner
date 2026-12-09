/* EAGLENEST_FASC_AUTOMATIC_WATCH_LABELS_V1 — exercise actual renderer without a browser. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const admin = path.resolve(__dirname, '../admin');
const js = fs.readFileSync(path.join(admin, 'conference-family-arrivals.js'), 'utf8');
const html = fs.readFileSync(path.join(admin, 'conferences.html'), 'utf8');
function render(r, mode = 'notify', readOnly = false) {
  const calls = [], items = [];
  const start = js.indexOf(' function renderWatchSearchActions(');
  const end = js.indexOf(' async function search(p){', start);
  assert.ok(start >= 0 && end > start);
  const context = {
    el: (tag, text, cls) => ({tag, text, cls, style: {}}),
    actionButton: (text, click) => ({tag:'button', text, click, disabled: readOnly}),
    write: (_p, action, fields) => calls.push({action, ...fields}),
    p: {watchMode:{value: mode}}, row: {append: (...els) => items.push(...els)},
    r: {student_number:'123456789', ...r}
  };
  vm.runInNewContext(js.slice(start,end)+'\nrenderWatchSearchActions(p,row,r);',context);
  return {items, calls, buttons:items.filter(i=>i.tag==='button')};
}
test('automatic advisor, scheduled conference, and dual reasons show one direct-only action', () => {
  for (const [reasons, labels] of [[['advisory'],['Your advisee']], [['appointment'],['Scheduled conference']], [['advisory','appointment'],['Your advisee','Scheduled conference']]]) {
    const {items, buttons, calls} = render({automatic_arrival_reasons: reasons});
    assert.match(items[0].text,/Already included/);
    for (const label of labels) assert.ok(items[0].text.includes(label));
    assert.equal(buttons.length,1);
    assert.equal(buttons[0].text,'Request family be directed to me');
    buttons[0].click();
    assert.equal(calls[0].mode,'direct');
    assert.equal(calls[0].student_number,'123456789');
  }
});
test('manual watch controls still work; older worker responses and existing watch entries remain usable', () => {
  for(const mode of ['notify','direct']) {
    const {buttons,calls} = render({automatic_arrival_reasons:[]},mode);
    assert.equal(buttons[0].text,'Watch family arrival');buttons[0].click();assert.equal(calls[0].mode,mode);
  }
  assert.equal(render({watching:true}).buttons[0].text,'Update watch request');
  const existing=render({watching:true,automatic_arrival_reasons:['advisory']});
  assert.match(existing.items[1].text,/manual watchlist/);
  assert.equal(existing.buttons[0].text,'Request family be directed to me');
  assert.equal(render({automatic_arrival_reasons:['advisory']},'notify',true).buttons[0].disabled,true);
});
test('live search uses renderer; desk and View As safeguards remain; asset cache is bumped',()=>{
  assert.match(js,/else if\(p.state.event.status==='active'\)renderWatchSearchActions\(p,row,r\)/);
  assert.match(js,/visitButtons\(p,row,r\);\}else if/);
  assert.match(js,/b.disabled=viewAs\(\)/);
  assert.match(html,/conference-family-arrivals\.js\?v=20261209-view-as-v2-auto-watch-v1/);
});

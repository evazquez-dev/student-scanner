const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const source=n=>fs.readFileSync(path.resolve(__dirname,'../admin/'+n),'utf8');
test('office has its own filter, default selection, grouping and chip',()=>{
 const js=source('hallway.js'),html=source('hallway.html');
 assert.match(js,/DEFAULT_ACTIVE_ZONES = new Set\(\['hallway', 'bathroom', 'office'\]\)/);
 assert.match(js,/key: 'office',\s*label: 'In Office'/);
 assert.match(js,/case 'office':\s*return 'zone-chip--office'/);
 assert.match(js,/selection.groupWithStaff \? 'With Staff' : s.zone === 'office' \? 'Offices'/);
 assert.match(html,/\.summary-item--office\s*\{/);assert.match(html,/\.zone-chip--office\s*\{/);
});

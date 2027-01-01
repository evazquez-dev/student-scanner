const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const worker = fs.readFileSync(path.resolve(root, '../cf-redcake/red-cake-77d5/src/routes/compatibility.js'), 'utf8');
const contactRoutes = fs.readFileSync(path.resolve(root, '../cf-redcake/red-cake-77d5/src/routes/student-contacts.js'), 'utf8');
const cache = fs.readFileSync(path.resolve(root, '../cf-redcake/red-cake-77d5/src/services/contact-cache.js'), 'utf8');
const behavior = fs.readFileSync(path.resolve(root, '../cf-redcake/red-cake-77d5/src/routes/behavior-legacy.js'), 'utf8');
const maintenance = fs.readFileSync(path.resolve(root, '../cf-redcake/red-cake-77d5/src/services/worker-maintenance.js'), 'utf8');
const contacts = fs.readFileSync(path.join(root, 'admin/student_contacts.js'), 'utf8');
const nightly = fs.readFileSync(path.resolve(root, '../Google Apps Script/clasp-projects/powerschool-nightly-sync/code.js'), 'utf8');

assert.match(cache, /CONTACT_CACHE_META_KEY/);
assert.match(worker, /path === "\/internal\/contact-cache\/push"/);
assert.match(worker, /path === "\/internal\/contact-cache\/commit"/);
assert.match(contactRoutes, /getContactCacheStudent_\(env, studentNumber/);
assert.match(behavior, /cache_source: "worker_kv_daily_snapshot"/);
assert.match(behavior, /BEHAVIOR_MENU_CACHE_KEY/);
assert.match(maintenance, /refreshBehaviorMenuCache_\(env, getNYCDate\(\)\)/);

assert.match(worker, /if \(path === "\/admin\/contacts\/student"\)[\s\S]{0,100}return await handleStudentContacts\(/);
const contactsRoute = contactRoutes.indexOf('export async function handleStudentContacts(');
const contactsFast = contactRoutes.indexOf('getContactCacheStudent_(env, studentNumber', contactsRoute);
const contactsGas = contactRoutes.indexOf('action: "contact_list"', contactsRoute);
assert(contactsRoute >= 0 && contactsFast > contactsRoute && contactsGas > contactsFast, 'Contact KV fast path must run before GAS fallback');

assert.match(behavior, /if \(path === "\/admin\/behavior\/menu"\)[\s\S]{0,500}return await handleLegacyBehaviorMenu\(/);
const menuRoute = behavior.indexOf('export async function handleLegacyBehaviorMenu(');
const menuKv = behavior.indexOf('env.ROSTER.get(BEHAVIOR_MENU_CACHE_KEY', menuRoute);
const menuRefresh = behavior.indexOf('refreshBehaviorMenuCache_(env, nyDate)', menuRoute);
assert(menuRoute >= 0 && menuKv > menuRoute && menuRefresh > menuKv, 'Behavior menu KV fast path must run before GAS refresh');

assert.match(nightly, /Configure Worker contact-cache secret/);
assert.match(nightly, /Push Contacts to Worker cache now/);
assert.match(nightly, /pushContactsToWorkerCache_\(\{ interactive: false \}\)/);
assert.match(nightly, /\/internal\/contact-cache\/push/);
assert.match(nightly, /\/internal\/contact-cache\/commit/);

assert.match(contacts, /CONTACT_LOADING_DELAY_MS = 220/);
assert.match(contacts, /setTimeout\(\(\) => \{/);
assert.match(contacts, /requestSequence !== contactLoadSequence/);
assert.match(contacts, /Contact cards take the fast Worker\/KV path/);
console.log('fast_contacts_behavior_menu_static.test.js: PASS');

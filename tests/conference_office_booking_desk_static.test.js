// EAGLENEST_UNIFIED_ADVISORY_TEST_FIX_V1
// EAGLENEST_GTL_PROXY_LEGACY_STATIC_COMPAT_V2: legacy static assertions now cover both original office and GTL scoped permissions.
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const root = path.resolve(__dirname, '..', '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

const page = read('student-scanner/admin/conferences.js');
const html = read('student-scanner/admin/conferences.html');
const required = read('student-scanner/admin/conferences-required.js');
const route = read('cf-redcake/red-cake-77d5/src/routes/family-conferences.js');

assert.match(page, /EAGLENEST_GTL_BOOKING_PROXY_PATCH_V1/);
assert.match(page, /function isGtlBookingDesk\(\)/);
assert.match(page, /function isBookingDesk\(\)/);
assert.match(page, /conference_booking_proxy/);
assert.match(page, /conference_event_admin/);
// EAGLENEST_FASC_RESCHEDULE_V1: the booking desk now has separate actions.
const deskActions = page.match(/if\(isBookingDesk\(\)\)return `([^`]+)`;/)?.[1];
assert.ok(deskActions, 'booking desk action template exists');
assert.match(deskActions, /data-book-action="reschedule"[^>]*>Reschedule<\/button>/);
assert.match(deskActions, /data-book-action="cancelled"[^>]*>Cancel<\/button>/);
assert.doesNotMatch(deskActions, /data-book-action="(?:complete|no_show|undo_completion)"/);
assert.match(page, /if\(action==='reschedule'\)/);
assert.match(page, /EagleNESTFaSCReschedule\.open\(/);
assert.match(page, /canViewAllLanes\(\).*staff_email/s);

assert.match(html, /Conference Booking Proxy:/);
assert.match(html, /Conference Booking Proxies can choose any participating advisor or staff lane/i);

assert.match(required, /function reqIsBookingDesk\(\)/);
assert.match(required, /function reqIsBookingDesk\(\)\{return !reqIsAdmin\(\)&&isBookingDesk\(\);\}/);
assert.match(required, /if\(isGtlBookingDesk\(\)\)slots=slots\.filter\(slot=>\(row\.advisor_owners\|\|\[\{email:row\.advisor_email\}\]\)\.some\(o=>o\.email===slot\.staff_email\)\);/);
assert.match(required, /conference_event_admin/);
assert.match(required, /Conference booking desk/);
assert.match(required, /if\(!reqCanViewAll\(\)\)slots=slots\.filter/);

assert.match(route, /const bookingProxy = isConferenceBookingProxy\(access\) && !isAdmin/);
assert.match(route, /const canViewAllConferenceLanes = isAdmin \|\| bookingProxy/);
assert.match(route, /listedEvents\.filter\(\(event\) => String\(event\?\.status \|\| ''\) === 'active'\)/);
assert.match(route, /gtlBookingGrant = gtlBookingProxy && \(await assertGtlConferenceBooking\(/);
assert.match(route, /createConferenceBooking\(env, bookingInput, actorEmail, isAdmin \|\| bookingProxy \|\| gtlBookingGrant\)/);
assert.match(route, /scopedGtlConferenceBundle\(result, gtlScope\)/);
assert.match(route, /conference_booking_desk_cancel_only/);
// EAGLENEST_FASC_V7_TEST_FIX: office can cancel OR restore an actual no-show;
// it must not gain permission to complete, mark no-show, or modify unrelated statuses.
assert.match(route, /gtlStatusGrant = gtlBookingProxy && \(await assertGtlConferenceBookingStatus\(/);
// EAGLENEST_FASC_UNDO_COMPLETION_V1_TEST_FIX: preserve the booking-only guard and
// verify that completion corrections cannot inherit office/GTL booking privileges.
assert.match(route, /const undoCompletion = String\(body\?\.status \|\| ''\) === 'undo_completion';/);
assert.match(route, /if \(undoCompletion && bookingProxy && !isAdmin\) return jsonUsingBaseHeaders\(accessResponse, \{ ok:false, error:'conference_undo_booking_proxy_forbidden' \}, 403\);/);
// EAGLENEST_FASC_LIVE_RELIABILITY_BOOKING_DESK_TEST_FIX_V1
// Start is a separate action and must never inherit booking-desk authority.
assert.match(route, /const startLive = String\(body\?\.status \|\| ''\) === 'start_live';/);
assert.match(route, /if \(startLive && bookingProxy && !isAdmin\) return jsonUsingBaseHeaders\(accessResponse,\s*\{ok:false,error:'conference_live_booking_proxy_forbidden'\},403\);/);
assert.match(route, /if \(!undoCompletion && !startLive && \(bookingProxy \|\| gtlStatusGrant\) && !\['cancelled','reopen'\]\.includes\(String\(body\?\.status \|\| ''\)\)\)/);
assert.match(route, /isAdmin \|\| \(!undoCompletion && !startLive && \(bookingProxy \|\| gtlStatusGrant\)\),\s*body\?\.expected_updated_at_iso/);
assert.match(route, /result\.completion_undone \? 'conference_booking_completion_undone'/);
const bookingService = read('cf-redcake/red-cake-77d5/src/services/family-conferences.js');
assert.match(bookingService, /if \(nextStatus === 'reopen'\)/);
assert.match(bookingService, /booking\.status !== 'no_show'/);
assert.match(bookingService, /conference_reopen_slot_no_longer_reserved/);
assert.match(bookingService, /if \(nextStatus === 'undo_completion'\)/);
assert.match(bookingService, /booking\.status !== 'completed'/);
assert.match(bookingService, /conference_undo_stale_refresh/);
assert.match(bookingService, /conference_undo_conflict_refresh/);
const undoUi = page.match(/function canUndoConferenceCompletion\(b\)\{([\s\S]*?)\n\}/)?.[1];
assert.ok(undoUi, 'completion undo permission helper exists');
assert.match(undoUi, /if\(access\?\.can\?\.conference_booking_proxy===true\)return false;/);
assert.match(route, /studentLookupBookingProxy/);
assert.match(route, /validateStudentConferenceAdvisorSlot/);

console.log('conference_booking_proxy_static.test.js: PASS');

// @ts-check
// @lane unit
/**
 * calendar-drawer.test.mjs — the Calendar's menu is built for the session saved when it is built, and
 * a rebuild takes the old one down first and builds it for the session saved NOW.
 * Run with: node --test --experimental-test-module-mocks test/calendar-drawer.test.mjs
 *
 * The drawer itself (`nav-panel.js`) is replaced by a recorder, so these assert what the Calendar ASKS for and in what
 * order: a rebuild that built before resetting would leave two drawers, and one that reused the load-time identity would
 * show the person who signed in in place a menu with no name and no Sign out. The page-access rules are the real ones.
 */

import { test, describe, beforeEach, mock } from 'node:test';
import assert from 'node:assert/strict';

/** Everything the drawer was asked to do, in order. @type {Array<{ op: string, opts?: any }>} */
let calls = [];
/** @type {{ name: string }|null} */ let session = null;

mock.module('../nav-panel.js', { namedExports: {
    initNavPanel: (/** @type {any} */ opts) => { calls.push({ op: 'init', opts }); },
    resetNavPanel: () => { calls.push({ op: 'reset' }); },
} });
mock.module('../session.js', { namedExports: { getSession: () => session } });

const { CONFIG, teamMembers } = await import('../roster-data.js');
const { inventedRow, serveInventedRows, INVENTED_NAME: MEMBER } = await import('../test-fixtures/invented-members.mjs');
const { canOpenNewlink } = await import('../auth-policy.js');
const drawer = await import('../calendar-drawer.js');

const ADMIN = CONFIG.ADMIN_NAMES[0];
/** An ordinary colleague: no admin and no manager. */
serveInventedRows(teamMembers, [inventedRow()]);

/** Page hooks that record their use. */
function hooks() {
    const used = /** @type {string[]} */ ([]);
    return {
        used,
        deps: {
            authReady: Promise.resolve(),
            onLogoClick: () => used.push('about'),
            onSignOut: () => used.push('signOut'),
            canReadDocuments: () => true,
            onReadNotice: () => true,
        },
    };
}

beforeEach(() => { calls = []; session = null; });

describe('calendarDrawerOptions — the drawer a session gets', () => {
    test('nobody signed in: no name, no Sign out, no admin pills', () => {
        const { deps } = hooks();
        const o = drawer.calendarDrawerOptions(null, deps);
        assert.equal(o?.memberName, null);
        assert.equal(o?.onSignOut, null, 'no member footer for nobody');
        assert.equal(o?.isAdmin, false);
        assert.equal(o?.currentPage, 'calendar');
    });

    test('a member: their name, and a Sign out that runs the page\'s own sign-out', () => {
        const { deps, used } = hooks();
        const o = drawer.calendarDrawerOptions({ name: MEMBER }, deps);
        assert.equal(o?.memberName, MEMBER);
        assert.equal(o?.isAdmin, false);
        assert.equal(o?.canOpenNewlink, canOpenNewlink(MEMBER), 'pill gates come from the page-access rules');
        assert.equal(typeof o?.onSignOut, 'function');
        o?.onSignOut?.();
        assert.deepEqual(used, ['signOut']);
    });

    test('the admin gets the admin pill', () => {
        const o = drawer.calendarDrawerOptions({ name: ADMIN }, hooks().deps);
        assert.equal(o?.isAdmin, true);
    });

    test('the hooks pass through unchanged — they do not depend on who is signed in', () => {
        const { deps } = hooks();
        const o = drawer.calendarDrawerOptions({ name: MEMBER }, deps);
        assert.equal(o?.authReady, deps.authReady);
        assert.equal(o?.onLogoClick, deps.onLogoClick);
        assert.equal(o?.canReadDocuments, deps.canReadDocuments);
        assert.equal(o?.onReadNotice, deps.onReadNotice, 'a notice re-opened from the menu would do nothing');
    });
});

describe('wiring and rebuilding', () => {
    test('a rebuild before the page has wired the drawer does nothing', async () => {
        const fresh = await import('../calendar-drawer.js?unwired');
        assert.equal(fresh.rewireCalendarDrawer(), false);
        assert.deepEqual(calls, [], 'no reset of a drawer that was never built');
    });

    test('the page\'s one call builds the drawer for the session saved then', () => {
        session = null;
        drawer.wireCalendarDrawer(hooks().deps);
        assert.deepEqual(calls.map(c => c.op), ['init']);
        assert.equal(calls[0].opts.memberName, null);
    });

    test('after a sign-in without a reload, a rebuild takes the old drawer down FIRST, then builds it for the member', () => {
        const { deps, used } = hooks();
        session = null;                               // the Calendar loaded locked
        drawer.wireCalendarDrawer(deps);
        session = { name: ADMIN };                     // signed in in place
        assert.equal(drawer.rewireCalendarDrawer(), true);
        assert.deepEqual(calls.map(c => c.op), ['init', 'reset', 'init'], 'reset before init, or two drawers');
        const rebuilt = calls[2].opts;
        assert.equal(rebuilt.memberName, ADMIN, 'the name read NOW, not the one the page loaded with');
        assert.equal(rebuilt.isAdmin, true);
        assert.equal(typeof rebuilt.onSignOut, 'function');
        rebuilt.onLogoClick();
        rebuilt.onSignOut();
        assert.deepEqual(used, ['about', 'signOut'], 'the same page hooks as the first build');
    });

    test('a rebuild after the session has gone builds the signed-out drawer again', () => {
        session = { name: MEMBER };
        drawer.wireCalendarDrawer(hooks().deps);
        session = null;
        drawer.rewireCalendarDrawer();
        assert.equal(calls.at(-1)?.opts.memberName, null);
        assert.equal(calls.at(-1)?.opts.onSignOut, null);
    });
});

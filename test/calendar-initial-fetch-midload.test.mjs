// @ts-check
// @lane unit
/**
 * calendar-initial-fetch.js — the page coming back into view WHILE the first load is still out.
 *
 * calendar-initial-fetch.test.mjs mocks `_initialFetchInProgress` as false, and a module mock's export
 * is a snapshot, so that file cannot reach the mid-load branch of the visibilitychange handler. This
 * one mocks it TRUE. The branch repaints "so the calendar is not blank" — and it drew with no access
 * check, so a Calendar locked mid-load was redrawn behind its lock card.
 *
 * Run: node --experimental-test-module-mocks scripts/run-tests.mjs test/calendar-initial-fetch-midload.test.mjs
 */
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';

let hasAccess = true;
/** The months `releaseStaleMonths` hands back. @type {string[]} */ let due = [];
mock.module('../calendar-overrides.js', { namedExports: {
    _initialFetchInProgress: true,   // the first load is still out
    setInitialFetchInProgress() {},
    addFetchedMonths() {}, releaseFirstLoadMonths() {}, oweRecheck() {},
    releaseStaleMonths: () => due,
    fetchOverridesForRange: () => new Promise(() => {}),   // never answers: the load stays in progress
    fetchOverridesForRangeFromCache: () => new Promise(() => {}),
    issueReadTicket: () => ({ grant: 0, seq: 0 }),
    answerStillWanted: () => hasAccess,
    hasOverrideAccess: () => hasAccess,
} });
const _realRosterData = await import('../roster-data.js?real');
mock.module('../roster-data.js', { namedExports: {
    ..._realRosterData,   // the shipped module; only CONFIG's bounds are replaced
    CONFIG: { MIN_YEAR: 2024, MAX_YEAR: 2040 },
} });

/** @type {Record<string, Function[]>} */ const listeners = {};
const el = () => ({ classList: { add() {}, remove() {}, contains: () => false }, setAttribute() {}, appendChild() {}, remove() {} });
/** @type {any} */ (globalThis).document = {
    hidden: false,
    getElementById: () => el(),
    querySelector: () => null,
    createElement: el,
    addEventListener: (/** @type {string} */ evt, /** @type {Function} */ fn) => { (listeners[evt] ??= []).push(fn); },
    removeEventListener() {},
    body: el(),
};
/** @type {any} */ (globalThis).MutationObserver = class { observe() {} disconnect() {} };

const { initInitialFetch } = await import('../calendar-initial-fetch.js');

test('back in view mid-load: a Calendar that holds access repaints, a locked one draws nothing', (t) => {
    t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });   // the load never settles
    let drawn = 0, reread = 0, teamView = false;
    initInitialFetch({ isTeamViewMode: () => teamView, draw: () => { drawn++; }, refetchTeamView: () => { reread++; } });
    const back = () => { for (const fn of listeners.visibilitychange ?? []) fn(); };

    document.hidden = true;
    back();
    assert.equal(drawn, 0, 'put away, not come back: nothing is drawn or read for nobody');
    document.hidden = false;
    back();
    assert.equal(drawn, 1, 'with access, the mid-load return repaints so the calendar is not blank');

    hasAccess = false;
    back();
    teamView = true;
    back();
    assert.equal(drawn, 1, 'a Calendar locked mid-load was redrawn behind its card');

    hasAccess = true;
    back();
    assert.equal(drawn, 2, 'and Team View repaints once access is back');

    // A month the load does not hold has grown old: read again once, not redrawn as well.
    due = ['2027-04'];
    back();
    assert.deepEqual([drawn, reread], [2, 1], 'Team View was repainted from what is held, not read again');
    teamView = false;
    back();
    assert.deepEqual([drawn, reread], [3, 1], 'the month on screen was not redrawn, or was drawn twice');
});

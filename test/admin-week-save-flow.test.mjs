// @ts-check
// @lane unit
/**
 * admin-week-save-flow.test.mjs — one press of Change a Shift's Save (admin-week-save-flow.js), through the
 * real handler with the modules it calls mocked.
 * Run with: node --experimental-test-module-mocks scripts/run-tests.mjs test/admin-week-save-flow.test.mjs   (part of test:unit)
 *
 * WHAT ONLY THIS FILE CAN SEE: the ORDER the handler runs in. The batch is collected from the rows BEFORE the
 * waits for the records and the clerks' allowance figures (the second can take seconds), and the save that lands
 * redraws every row. So the week must be held still from the press, not only from the commit: a day unpicked or
 * edited during "Checking the allowance…" was written as collected, and the edit lost.
 *
 * Real: the handler, and the day rules (admin-shift-rules.js). Mocked: what the rows ask (admin-week-collect.js),
 * the planner (admin-al-week-save.js, held by its own suite), the cache and the commit (admin-overrides.js), whose
 * `setSaveInFlight` here keeps the real one's contract — the week is inert while a save in flight says `grid`
 * (admin-week-editor.test.mjs pins that half). Names are invented.
 */

import { describe, it, beforeEach, mock } from 'node:test';
import assert from 'node:assert/strict';

/** What the page's week held still looks like, as the real `setSaveInFlight` sets it. */
const page = { inFlight: false, weekHeld: false };
/** Every call, in order — the waits and the commit. @type {string[]} */ let order = [];
/** The allowance wait, released by hand. @type {{ promise: Promise<any>, release: (v?: any) => void }} */ let figures;
/** @type {any[][]} */ let committed = [];
/** Whether this member's records were read. */ let authority = true;
/** What each planning of the batch was handed. @type {any[]} */ let planned = [];
/** The allowance figures' state as the planner is asked it. @type {'loaded'|'checking'|'stale'|'unchecked'} */ let figState = 'checking';
/** The member's day map and the collected rest-day answers: the planner must be handed THESE, not copies or blanks. */
const DAY_MAP = new Map([['2026-12-08', { type: 'shift', value: '06:00-14:00' }]]);
const SWAP_ANSWERS = new Map([['2026-12-08', 'shift']]);

function held() {
    /** @type {(v?: any) => void} */ let release = () => {};
    const promise = new Promise(r => { release = r; });
    return { promise, release };
}

mock.module('../admin-overrides.js', {
    namedExports: {
        executeSave: async (/** @type {any[]} */ toSave, /** @type {any[]} */ toDelete) => { order.push('commit'); committed.push([toSave, toDelete]); },
        validateShiftRules: () => [],
        formatDisplay: (/** @type {string} */ s) => s,
        setSaveInFlight: (/** @type {boolean} */ on, { grid = false } = {}) => {
            page.inFlight = !!on; page.weekHeld = !!on && grid;
            order.push(on ? `in flight${grid ? ', week held' : ''}` : 'released');
        },
        whenOverridesReady: async () => { order.push('records ready'); },
        hasOverrideAuthorityFor: () => authority,
        buildMemberDateMap: () => DAY_MAP,
        getAllOverrides: () => [],
        refusedLine: (/** @type {string[]} */ d) => `changed: ${d.join(', ')}`,
    },
});
mock.module('../admin-override-store.js', {
    namedExports: {
        allowanceFiguresState: () => figState,
        allowanceFiguresHeld: () => false,
        whenAllowanceFigures: () => { order.push('waiting for the allowance'); return figures.promise; },
    },
});
mock.module('../admin-week-row-state.js', { namedExports: { _syncAlSwap: () => {} } });
mock.module('../admin-week-collect.js', {
    namedExports: {
        collectWeekRows: () => ({ toSave: [{ memberName: WHO, date: '2026-12-08', type: 'annual_leave', value: 'AL' }],
            toDelete: [], errors: [], swapAnswers: SWAP_ANSWERS }),
        restDayRefusal: (/** @type {string} */ d) => `refused ${d}`,
    },
});
mock.module('../admin-al-week-save.js', {
    namedExports: {
        planAlWeekSave: (/** @type {any} */ a) => (planned.push(a), { toSave: a.toSave, skipped: [], keptLeave: [], unanswered: [], changedUnder: [], overage: null }),
    },
});

const WHO = 'Q. Tester';
const { createWeekSave } = await import('../admin-week-save-flow.js');

/** The handles the page hands in: enough for the handler, recording what it says. */
function build() {
    /** @type {string[]} */ const errors = [];
    const weekGrid = /** @type {any} */ ({ querySelectorAll: () => [], querySelector: () => null });
    const save = createWeekSave({
        doc: /** @type {any} */ ({ querySelector: () => null }), weekGrid,
        fieldMember: /** @type {any} */ ({ value: WHO }),
        showError: (m) => { errors.push(m); }, hideFeedback: () => {}, askOverAllowance: () => { order.push('asked'); },
    });
    return { save, errors };
}

beforeEach(() => {
    order = []; committed = []; figures = held(); authority = true; planned = []; figState = 'checking';
    page.inFlight = false; page.weekHeld = false;
});

describe('Save holds the week still from the press', () => {
    it('while the allowance figures are still on their way, the week cannot be changed under the collected batch', async () => {
        const { save, errors } = build();
        const pressed = save();
        // Let the handler reach its waits.
        await new Promise(r => setImmediate(r));
        assert.deepEqual(order, ['in flight, week held', 'records ready', 'waiting for the allowance']);
        assert.equal(page.weekHeld, true, 'the grid and bulk bar are inert during the wait, not live');
        assert.equal(committed.length, 0, 'nothing written yet');
        figures.release('loaded');
        await pressed;
        assert.deepEqual(errors, []);
        assert.equal(committed.length, 1, 'the batch is written once the figures are in');
        assert.equal(page.inFlight, false, 'and the page is given back on the way out');
        assert.equal(page.weekHeld, false);
    });

    it('is given back on a refusal after the wait too: the finally releases the held week', async () => {
        const { save, errors } = build();
        authority = false;   // the member's records still unread when the wait ends
        figures.release('unchecked');
        await save();
        assert.equal(errors.length, 1, 'the refusal is said');
        assert.equal(committed.length, 0, 'nothing written');
        assert.equal(page.weekHeld, false, 'the week is live again');
        assert.equal(page.inFlight, false);
    });
});

describe('the leave planner is handed what the page knows', () => {
    // A harness that discards cannot see: the planner's own rules are tested in admin-al-week-save.test.mjs, and
    // this is the WIRING — that the save hands it the member's day map, the rest-day answers the rows collected,
    // and whether the clerks' figures were really checked. Each was once only passed, never asserted.
    it('the day map and the rest-day answers reach the planner as collected', async () => {
        figures.release('loaded');
        figState = 'loaded';
        await build().save();
        assert.ok(planned.length >= 1, 'the batch was planned');
        assert.equal(planned[0].ovByDate, DAY_MAP, 'the member\'s own day map, so a swapped-in shift costs a day');
        assert.equal(planned[0].swapAnswers, SWAP_ANSWERS, 'the answers the rows gave, or an accepted rest day is refused');
        assert.equal(planned[0].memberName, WHO);
    });

    it('figures not freshly read are planned as unchecked; "stale" included, since a failed refresh is not a check', async () => {
        for (const [state, unchecked] of /** @type {const} */ ([['loaded', false], ['stale', true], ['unchecked', true], ['checking', true]])) {
            planned = []; figures = held(); figures.release(state); figState = state;
            await build().save();
            assert.equal(planned[0]?.figuresUnchecked, unchecked, state);
        }
    });
});

// @ts-check
// @lane unit
/**
 * admin-week-save-flow.test.mjs — one press of Change a Shift's Save (admin-week-save-flow.js), through the
 * real handler with the modules it calls mocked.
 * Run with: node --experimental-test-module-mocks scripts/run-tests.mjs test/admin-week-save-flow.test.mjs   (part of test:unit)
 *
 * WHAT ONLY THIS FILE CAN SEE: the ORDER the handler runs in. The batch is collected from the rows BEFORE the waits for the records and the clerks'
 * figures, and the save that lands redraws every row, so the week is held still from the press: a day edited during "Checking the allowance…" was lost.
 *
 * Real: the handler, and the day rules. Mocked: what the rows ask, the plan round those rules (admin-week-plan.test.mjs), the cache and the commit,
 * whose `setSaveInFlight` keeps the real one's contract (admin-week-editor.test.mjs). Every fake answers for the member chosen and nobody else, and
 * records what it is asked, or the handler could ask about the wrong person with this file green. Names are invented.
 */

import { describe, it, beforeEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { teamMembers } from '../roster-data.js';
import { inventedRow, serveInventedRows } from '../test-fixtures/invented-members.mjs';

const WHO = 'Q. Tester';
/** On the roster, and started on Wednesday 2 December 2026: the day rules and the planner read the row itself. */
const ROW = inventedRow({ name: WHO, startDate: new Date(2026, 11, 2) });
serveInventedRows(teamMembers, [ROW]);

/** What the page's week held still looks like, as the real `setSaveInFlight` sets it. */
const page = { inFlight: false, weekHeld: false };
/** Every call, in order — the waits and the commit. @type {string[]} */ let order = [];
/** The allowance wait, released by hand. @type {{ promise: Promise<any>, release: (v?: any) => void }} */ let figures;
/** @type {any[][]} */ let committed = [];
/** Whether this member's records were read. */ let authority = true;
/** Why their last read failed, as the store says it. @type {false|'offline'|'error'} */ let loadFailed = false;
/** What each planning of the batch was handed. @type {any[]} */ let planned = [];
/** The allowance figures' state as the planner is asked it. @type {'loaded'|'checking'|'stale'|'unchecked'} */ let figState = 'checking';
/** The member's day map and the collected rest-day answers: the planner must be handed THESE, not copies or blanks. */
const DAY_MAP = new Map([['2026-12-08', { type: 'shift', value: '06:00-14:00' }]]);
const SWAP_ANSWERS = new Map([['2026-12-08', true]]);
/** Every record the page holds. */ const ALL_RECORDS = [{ memberName: WHO, date: '2026-12-08', type: 'shift', value: '06:00-14:00' }];
/** What the rows' collector was asked. @type {any[]} */ let collectCalls = [];
/** The rows whose rest-day warning was drawn again. @type {any[]} */ let warned = [];
/** Were the clerks' figures only held from an earlier read? */ let figuresHeld = false;
/** What the rest-gap and shift-length rules answer, and what they were asked. @type {string[]} */ let ruleErrors = [];
/** @type {string[]} */ let broken = [];
/** Is this the admin? */ let isAdmin = false;
/** The override question, as the bar was handed it. @type {any[]} */ let overrides = [];
/** What the rows collect. @type {any[]} */ let collected;
/** The saved records the rows ask to REMOVE, and what the rows refuse. Both were fixed at "none" until the test audit
 *  (22 Dec 2026), so nothing here could see a removal dropped on its way to the rules, the planner or the commit. */
/** @type {string[]} */ let collectedDeletes = [];
/** @type {string[]} */ let collectedErrors = [];
/** The rest days the planner says nobody has answered for. @type {string[]} */ let unanswered = [];
/** The member chosen at the top of the page. */ let chosen = '';
/** Days the planner says changed under the page. @type {string[]} */ let changedUnder = [];
/** What the planner answers beyond the batch: the days it leaves alone, those still holding leave, and an overage.
 *  @type {{ toSave?: any[], skipped: string[], keptLeave: string[], overage: any }} */ let plan;
/** What the over-allowance bar was handed. @type {any[]} */ let asked = [];

function held() {
    /** @type {(v?: any) => void} */ let release = () => {};
    const promise = new Promise(r => { release = r; });
    return { promise, release };
}

mock.module('../admin-overrides.js', {
    namedExports: {
        executeSave: async (/** @type {any[]} */ ...args) => { order.push('commit'); committed.push(args); },
        formatDisplay: (/** @type {string} */ s) => s,
        setSaveInFlight: (/** @type {boolean} */ on, { grid = false } = {}) => {
            page.inFlight = !!on; page.weekHeld = !!on && grid;
            order.push(on ? `in flight${grid ? ', week held' : ''}` : 'released');
        },
        whenOverridesReady: async () => { order.push('records ready'); },
        hasOverrideAuthorityFor: (/** @type {string} */ m) => m === WHO && authority,
        buildMemberDateMap: (/** @type {string} */ m) => (m === WHO ? DAY_MAP : new Map()),
        getAllOverrides: () => ALL_RECORDS,
        refusedLine: (/** @type {string[]} */ d) => `changed: ${d.join(', ')}`,
    },
});
mock.module('../admin-override-store.js', {
    namedExports: {
        allowanceFiguresState: () => figState,
        loadFailedFor: () => loadFailed,
        allowanceFiguresHeld: () => figuresHeld,
        whenAllowanceFigures: () => { order.push('waiting for the allowance'); return figures.promise; },
        // A deleted day's older hand-made copy goes with it: `a` here has one, `a-older`.
        withManualDuplicates: (/** @type {string[]} */ ids) => new Set(ids.flatMap(id => (id === 'a' ? ['a', 'a-older'] : [id]))),
    },
});
/** What each day on screen was drawn from. */ const DRAWN = new Map([['2026-12-08', null]]);
mock.module('../admin-week-row-state.js', { namedExports: { warnRestDay: (/** @type {any} */ row) => { warned.push(row); }, drawnDays: () => DRAWN } });
mock.module('../admin-week-collect.js', {
    namedExports: {
        collectWeekRows: (/** @type {any} */ a) => (collectCalls.push(a), { toSave: collected, toDelete: collectedDeletes, errors: collectedErrors, swapAnswers: SWAP_ANSWERS }),
        restDayRefusal: (/** @type {string} */ d) => `refused ${d}`,
    },
});
const { checkDayRules } = await import('../admin-shift-rules.js');
mock.module('../admin-week-plan.js', {
    namedExports: {
        weekPlan: (/** @type {any} */ a) => { planned.push(a); order.push('planned');
            const { toSave } = a.asked;
            return { days: checkDayRules({ toSave, member: ROW, formatDate: a.formatDate, ovByDate: a.ovByDate, whose: a.whose }),
                rules: { errors: ruleErrors, broken, failedDates: ruleErrors.length ? toSave.map((/** @type {any} */ e) => e.date) : [] },
                changed: changedUnder, leave: { toSave, ...plan, unanswered } }; },
    },
});

const { createWeekSave } = await import('../admin-week-save-flow.js');

/** The handles the page hands in: enough for the handler, recording what it says and which rows it marks. `rows` are
 *  the days drawn; the grid and the page both find a row by its date, as admin.html's do. */
function build(/** @type {string[]} */ dates = []) {
    /** @type {string[]} */ const errors = [];
    const rows = dates.map(date => { const marks = new Set();
        return { dataset: /** @type {Record<string, string>} */ ({ date }), marks, classList: { add: (/** @type {string} */ c) => marks.add(c), remove: (/** @type {string} */ c) => marks.delete(c) } }; });
    const one = (/** @type {string} */ sel) => rows.find(r => sel === `.day-row[data-date="${r.dataset.date}"]`) ?? null;
    const weekGrid = /** @type {any} */ ({ querySelector: one,
        querySelectorAll: (/** @type {string} */ sel) => (sel === '.day-row' ? rows : sel === '.day-row.row-error' ? rows.filter(r => r.marks.has('row-error')) : []) });
    const save = createWeekSave({
        weekGrid,
        fieldMember: /** @type {any} */ ({ get value() { return chosen; } }),
        showError: (m) => { errors.push(m); }, hideFeedback: () => { errors.length = 0; }, askOverAllowance: (o) => { order.push('asked'); asked.push(o); },
        mayOverride: () => isAdmin, askOverride: (o) => { overrides.push(o); }, whose: () => reader,
    });
    /** The dates of the rows marked as refused. */
    const marked = () => rows.filter(r => r.marks.has('row-error')).map(r => r.dataset.date);
    return { save, errors, rows, marked };
}

/** Whose week it is to the reader (admin-app.js). */
let reader = /** @type {'their'|'your'} */ ('their');

beforeEach(() => {
    reader = 'their';
    broken = []; isAdmin = false; overrides = []; loadFailed = false;
    order = []; committed = []; figures = held(); authority = true; planned = []; figState = 'checking';
    ruleErrors = []; changedUnder = []; plan = { skipped: [], keptLeave: [], overage: null }; asked = [];
    collected = [{ memberName: WHO, date: '2026-12-08', type: 'annual_leave', value: 'AL' }];
    page.inFlight = false; page.weekHeld = false;
    collectedDeletes = []; collectedErrors = []; unanswered = []; chosen = WHO;
    collectCalls = []; warned = []; figuresHeld = false;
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

    // Audit, 24 Dec 2026: a read that had FAILED was called "Still loading… try again in a moment", which no moment cures.
    it('a member whose read failed is told how to read them again, not to wait', async () => {
        const { save, errors } = build();
        authority = false; loadFailed = 'error';
        figures.release('unchecked');
        await save();
        assert.match(errors[0], /^Couldn’t load this person’s saved changes — open Saved Changes and select Try again\./);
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
        assert.equal(planned[0].asked.swapAnswers, SWAP_ANSWERS, 'the answers the rows gave, or an accepted rest day is refused');
        assert.equal(planned[0].memberName, WHO);
    });

    it('every record the page holds, and whether the figures are only held from before', async () => {
        figures.release('loaded'); figState = 'loaded'; figuresHeld = true;
        await build().save();
        assert.equal(planned[0].overrides, ALL_RECORDS, 'the year\'s leave, and the days round the week, are read from these: none reads as no leave taken');
        assert.equal(planned[0].figures.figuresLastChecked, true);
    });

    it('the rows are collected for the member chosen: that name is what every record is written under', async () => {
        figures.release('loaded'); figState = 'loaded';
        await build(['2026-12-08']).save();
        assert.equal(collectCalls.length, 1);
        assert.equal(collectCalls[0].memberName, WHO);
        assert.deepEqual([...collectCalls[0].rows].map(r => r.dataset.date), ['2026-12-08'], 'from the grid\'s own day rows');
    });

    it('figures not freshly read are planned as unchecked; "stale" included, since a failed refresh is not a check', async () => {
        for (const [state, unchecked] of /** @type {const} */ ([['loaded', false], ['stale', true], ['unchecked', true], ['checking', true]])) {
            planned = []; figures = held(); figures.release(state); figState = state;
            await build().save();
            assert.equal(planned[0]?.figures.figuresUnchecked, unchecked, state);
        }
    });
});

// THE RULE TESTED, THE WIRING NOT (audit, 16 Dec 2026): the rules and the plan round them are held by their
// own suites, but deleting the line that turns their answer into a refusal left every lane green. These go through
// the real handler: the rules' answer stops the save, is said, and nothing is planned or written.
// @guards week-save-rules-refuse
describe('Save refuses what the 12-hour rules refuse', () => {
    const SHIFT = { memberName: WHO, date: '2026-12-08', type: 'shift', value: '06:00-19:00' };
    for (const [rule, line, kind, tail = ''] of [
        ['the longest shift', '2026-12-08: shift is 13 hours long — the longest allowed is 12 hours', 'length'],
        ['the shortest rest', '2026-12-08: only 9 hours’ rest after the 2026-12-07 shift — there must be at least 12 hours’ rest', 'rest', '. If it’s right, ask G.\u00a0Miller to save it.'],
        ['the October night', '2027-10-30: shift is 13 hours long, as the clocks go back — the longest allowed is 12 hours', 'clocks', '. If it’s right, ask G.\u00a0Miller to save it.'],
        ['the most days in a row', '2026-12-01 to 2026-12-14: 14 days at work in a row — the most allowed is 13', 'run', '. If it’s right, ask G.\u00a0Miller to save it.'],
    ]) {
        it(`${rule}: refused at Save, said, and nothing written`, async () => {
            collected = [SHIFT];
            ruleErrors = [line]; broken = [kind];
            figures.release('loaded'); figState = 'loaded';
            const { save, errors } = build();
            await save();
            assert.deepEqual(errors, [line + tail], 'the rule’s own words, and who can save it, are what the page says');
            assert.equal(overrides.length, 0, 'nobody but the admin is offered an override');
            assert.equal(committed.length, 0, 'nothing written');
            assert.equal(page.inFlight, false, 'and the page is given back');
        });
    }

    it('the rules are asked about the batch the rows collected, for this member, after the records are read', async () => {
        collected = [SHIFT];
        figures.release('loaded'); figState = 'loaded';
        await build().save();
        assert.equal(planned.length, 1);
        assert.equal(planned[0].asked.toSave, collected, 'the collected batch itself');
        assert.equal(planned[0].drawn, DRAWN, 'and what each row was drawn from');
        assert.equal(planned[0].memberName, WHO);
        assert.ok(order.indexOf('records ready') < order.indexOf('planned'), order.join(' → '));
        assert.equal(committed.length, 1, 'no refusal: written');
    });
});

// ONLY THE ADMIN MAY OVERRIDE (owner, 24 Dec 2026): the rest, the days in a row and October's 13-hour night (25 Dec), never a shift too long by the clock.
describe('the admin is asked, and an override runs the whole save again', () => {
    const SHIFT = { memberName: WHO, date: '2026-12-08', type: 'shift', value: '06:00-14:00' };
    const REST = 'only 9 hours’ rest', RUN = '14 days in a row';
    const press = async () => { collected = [SHIFT]; figures.release('loaded'); figState = 'loaded'; isAdmin = true; const p = build(['2026-12-08']); await p.save(); return p; };

    it('asked, nothing written; the override writes what the rows hold then', async () => {
        ruleErrors = [REST]; broken = ['rest'];
        const { errors, rows, marked } = await press();
        assert.deepEqual([errors, committed.length, page.inFlight, marked()], [[], 0, false, [rows[0].dataset.date]]);
        assert.deepEqual([overrides[0].msg, overrides[0].sub], ['Override this rule for Q.\u00a0Tester?', REST], 'the usual words');
        overrides[0].onCancel();
        assert.deepEqual(errors.splice(0), [REST], 'and a Cancel leaves them on the page, beside the day it marked');
        ruleErrors = []; overrides[0].onCancel(); ruleErrors = [REST];
        assert.deepEqual(errors, [], 'put right in Saved Changes beside the question, there is nothing left to say');
        const later = { ...SHIFT, value: '07:00-15:00' };
        collected = [later];
        await overrides[0].resume();
        assert.deepEqual(committed.map(c => c[0]), [[later]], 'collected again, not a batch held from before');
        assert.equal(overrides.length, 1, 'and asked once');
        assert.deepEqual(marked(), [], 'a day overridden is no longer drawn as refused');
    });
    it('two warnings stand on a line each', async () => {
        ruleErrors = [REST, RUN]; broken = ['rest', 'run'];
        await press();
        assert.deepEqual([overrides[0].msg, overrides[0].sub], ['Override these rules for Q.\u00a0Tester?', `• ${REST}\n• ${RUN}`]);
    });
    it('a warning that was not on the bar is asked, never overridden unread', async () => {
        ruleErrors = [REST]; broken = ['rest'];
        await press();
        ruleErrors = [REST, RUN]; broken = ['rest', 'run'];
        await overrides[0].resume();
        assert.deepEqual([committed.length, overrides.length], [0, 2]);
        await overrides[1].resume();
        assert.equal(committed.length, 1);
    });
    it('no longer the admin when the rules are asked again: a new warning is refused', async () => {
        ruleErrors = [REST]; broken = ['rest'];
        const { errors } = await press();
        isAdmin = false; ruleErrors = [RUN]; broken = ['run'];
        await overrides[0].resume();
        assert.deepEqual([committed.length, errors.length], [0, 1]);
    });
    it('the longest shift is refused to the admin too, and with it the rest of the save', async () => {
        ruleErrors = ['shift is 13 hours long', REST]; broken = ['length', 'rest'];
        const { errors } = await press();
        assert.deepEqual([errors, overrides.length, committed.length], [['shift is 13 hours long · only 9 hours’ rest'], 0, 0]);
    });
    it('leave over the allowance is still its own question after an override', async () => {
        ruleErrors = [REST]; broken = ['rest'];
        await press();
        plan = { skipped: [], keptLeave: [], overage: { headline: 'Over', detail: 'by 1' } };
        await overrides[0].resume();
        assert.deepEqual([asked.length, committed.length], [1, 0]);
    });
});

describe('Save refuses an absence on Christmas Day or Boxing Day (owner, 16 Dec 2026)', () => {
    // Real `checkDayRules`: as the Absence card skips both days, the grid refuses them. Asked once the records are in,
    // because work recorded there makes the difference (owner, 24 Dec 2026).
    for (const date of ['2026-12-25', '2026-12-26']) {
        it(date, async () => {
            collected = [{ memberName: WHO, date, type: 'sick', value: 'SICK' }];
            figures.release('loaded');
            const { save, errors } = build();
            await save();
            assert.equal(errors.length, 1);
            assert.match(errors[0], /^Can’t save — .*an absence cannot be recorded on (Christmas|Boxing) Day$/);
            assert.equal(committed.length, 0);
            assert.ok(order.indexOf('records ready') !== -1 && order.at(-1) === 'released', order.join(', '));
        });
    }

    it('over work recorded on Boxing Day it is saved: the page\'s own records are asked', async () => {
        collected = [{ memberName: WHO, date: '2026-12-26', type: 'sick', value: 'SICK' }];
        figures.release('loaded'); figState = 'loaded';
        DAY_MAP.set('2026-12-26', { type: 'rdw', value: '07:00-15:00' });
        try {
            const { save, errors } = build();
            await save();
            assert.deepEqual([errors, committed.length], [[], 1]);
        } finally { DAY_MAP.delete('2026-12-26'); }
    });

    it('an absence on Christmas Eve is saved', async () => {
        collected = [{ memberName: WHO, date: '2026-12-24', type: 'sick', value: 'SICK' }];
        figures.release('loaded'); figState = 'loaded';
        const { save, errors } = build();
        await save();
        assert.deepEqual(errors, []);
        assert.equal(committed.length, 1);
    });
});

describe('Save refuses a day before the member\'s start date', () => {
    // The rule is `checkDayRules`' (admin-shift-rules.test.mjs). It can only be asked of the member's roster row, which
    // the handler looks up: not found, every day of the first week was writable, and never shown on the Calendar.
    it('the Tuesday before a Wednesday start is refused and its row marked; the start date itself is saved', async () => {
        collected = [{ memberName: WHO, date: '2026-12-01', type: 'shift', value: '06:00-14:00' }, { memberName: WHO, date: '2026-12-02', type: 'shift', value: '06:00-14:00' }];
        figures.release('loaded'); figState = 'loaded';
        const { save, errors, marked } = build(['2026-12-01', '2026-12-02']);
        await save();
        assert.deepEqual(errors, ['Can’t save — 2026-12-01: before their start date, so a change here would never show on the Calendar']);
        assert.deepEqual(marked(), ['2026-12-01'], 'the refused row is the one marked');
        assert.equal(committed.length, 0);
        collected = collected.slice(1);
        await save();
        assert.deepEqual([errors, marked()], [[], []], 'nothing more refused, and the old sentence and mark go at the next press');
        assert.equal(committed.length, 1);
    });
    it('a member on their own week is told of their own start date', async () => {
        reader = 'your';
        collected = [{ memberName: WHO, date: '2026-12-01', type: 'shift', value: '06:00-14:00' }];
        figures.release('loaded'); figState = 'loaded';
        const { save, errors } = build(['2026-12-01']);
        await save();
        assert.match(errors[0], /before your start date/);
    });
});

describe('a day the planner says changed under the page is refused, not written', () => {
    it('named in the commit\'s own words, its row marked, and nothing written', async () => {
        changedUnder = ['2026-12-08'];
        figures.release('loaded'); figState = 'loaded';
        const { save, errors, marked } = build(['2026-12-07', '2026-12-08']);
        await save();
        assert.deepEqual(errors, ['changed: 2026-12-08']);
        assert.deepEqual(marked(), ['2026-12-08']);
        assert.equal(committed.length, 0);
    });
});

// THE DAYS THE PLAN LEAVES ALONE REACH THE RECEIPT (audit, Dec 2026). Leave staged on Christmas Day or Boxing Day for a
// member due at work is never written (`planAlWeekSave`'s `skipped`), and the receipt names each day — "Nothing to
// record for …", never "0 changes saved" (admin-save-receipt.js). That needs the commit to be HANDED the days: with the
// last two arguments dropped from the `executeSave` call every lane stayed green, because this harness recorded two.
describe('the days the plan leaves alone are handed to the commit and to the over-allowance bar', () => {
    it('a save of only Christmas leave hands the commit nothing to write and both days to name', async () => {
        collected = [{ memberName: WHO, date: '2026-12-25', type: 'annual_leave', value: 'AL' },
                     { memberName: WHO, date: '2026-12-26', type: 'annual_leave', value: 'AL' }];
        plan = { toSave: [], skipped: ['2026-12-25', '2026-12-26'], keptLeave: ['2026-12-26'], overage: null };
        figures.release('loaded'); figState = 'loaded';
        const { save, errors } = build();
        await save();
        assert.deepEqual(errors, []);
        assert.deepEqual(committed, [[[], [], ['2026-12-25', '2026-12-26'], ['2026-12-26']]],
            'toSave, toDelete, the days left alone and the subset still holding leave');
    });

    it('an over-allowance question holds nothing: yes runs the whole save again, and writes what the PLAN writes now', async () => {
        const [leave] = collected;
        plan = { toSave: [leave], skipped: [], keptLeave: [], overage: { headline: 'over', detail: 'by one' } };
        figures.release('loaded'); figState = 'loaded';
        const { save, errors } = build();
        await save();
        assert.equal(committed.length, 0, 'nothing written while the bar asks');
        assert.deepEqual([asked.length, asked[0].msg, asked[0].sub], [1, 'over', 'by one'], 'the plan\'s own words are what the bar asks');
        collected = [leave, { memberName: WHO, date: '2026-12-25', type: 'annual_leave', value: 'AL' }];
        plan = { ...plan, skipped: ['2026-12-25'] }; order = [];
        await asked[0].resume();
        assert.ok(!order.includes('waiting for the allowance'), 'waited for once already: a yes held for five seconds more');
        assert.deepEqual(committed, [[[leave], [], ['2026-12-25'], []]]);
        assert.deepEqual([asked.length, errors], [1, []], 'the question it answered is not asked again');
    });

    // 2 Jan 2027: a manager's "Save anyway" wrote a short rest, made while the question was up by deleting a record in Saved Changes beside it.
    it('a rule broken while it is up is still a refusal, and the admin’s question', async () => {
        plan = { skipped: [], keptLeave: [], overage: { headline: 'over', detail: 'by one' } };
        figures.release('loaded'); figState = 'loaded';
        for (isAdmin of [false, true]) {
            ruleErrors = []; broken = []; asked = []; overrides = [];
            const { save, errors } = build();
            await save();
            ruleErrors = ['Tue: only 11 hours’ rest']; broken = ['rest'];
            await asked[0].resume();
            assert.equal(committed.length, 0);
            assert.deepEqual([errors.length, overrides.length], isAdmin ? [0, 1] : [1, 0]);
        }
        await overrides[0].resume();
        assert.deepEqual([committed.length, asked.length], [1, 1], 'overridden, and the allowance agreed already: neither is asked twice');
        asked = []; overrides = []; committed = [];
        await build().save(); await overrides[0].resume(); await asked[0].resume();
        assert.deepEqual([committed.length, overrides.length, asked.length], [1, 1, 1], '…nor the other way round');
    });

    it('over by more than it said, it asks again; what a re-check has since shown is what was agreed to', async () => {
        plan = { skipped: [], keptLeave: [], overage: { headline: 'over', detail: 'by one' } };
        figures.release('loaded'); figState = 'loaded';
        await build().save();
        plan = { ...plan, overage: { headline: 'over', detail: 'by two' } };
        await asked[0].resume();
        assert.deepEqual([committed.length, asked.map(a => a.sub)], [0, ['by one', 'by two']]);
        plan = { ...plan, overage: { headline: 'over', detail: 'by three' } };
        asked[1].recheck();
        await asked[1].resume();
        assert.deepEqual([committed.length, asked.length], [1, 2]);
    });

    it('asked again when the clerks\' figures land, the bar gets the plan\'s answer NOW, over the same rows', async () => {
        plan = { skipped: [], keptLeave: [], overage: { headline: 'over', detail: 'by one' } };
        figures.release('loaded'); figState = 'checking';
        await build().save();
        figState = 'loaded'; plan = { ...plan, overage: null };   // the figures landed, and the leave fits after all
        assert.equal(asked[0].recheck(), null);
        assert.equal(planned.at(-1).figures.figuresUnchecked, false, 'planned afresh, on the figures as they are now');
        assert.equal(planned.at(-1).asked.toSave, collected);
    });
});

// ── A REMOVAL, and the four refusals: dropped from any one of these calls, this file once stayed green (test audit, 22 Dec 2026) ──
describe('a saved record the rows ask to remove travels the whole way', () => {
    it('reaches the plan and the commit — with nothing to write beside it', async () => {
        collected = []; collectedDeletes = ['m_2026-12-08_Q.%20Tester'];
        figures.release('loaded'); figState = 'loaded';
        const { save, errors } = build();
        await save();
        assert.deepEqual(errors, [], 'a removal alone is a change: never "No changes to save"');
        assert.deepEqual(planned[0]?.removed, ['m_2026-12-08_Q.%20Tester'], 'the rest rule must not measure against a shift being removed, and the leave day it frees is given back');
        assert.deepEqual(committed, [[[], ['m_2026-12-08_Q.%20Tester'], [], []]]);
    });

    // Left out, the older copy counted as what the day still held: a shift the save removes refused the one beside it, and
    // leave it gives back was still charged (27 Dec 2026).
    it('and so does its older copy — the save widens its own list', async () => {
        collected = []; collectedDeletes = ['a'];
        figures.release('loaded'); figState = 'loaded';
        await build().save();
        assert.deepEqual(planned[0]?.removed, ['a', 'a-older']);
        assert.deepEqual(committed, [[[], ['a'], [], []]]);
    });
});

describe('Save refuses, says why, and writes nothing', () => {
    /** One press, to its end. @returns {Promise<string[]>} */
    const press = async () => {
        figures.release('loaded'); figState = 'loaded';
        const { save, errors } = build();
        await save();
        return errors;
    };

    it('what a row refuses is said under "Can’t save", every row’s line, before anything is read', async () => {
        collectedErrors = ['day A: fill in both times', 'day B: start and end times are the same'];
        assert.deepEqual(await press(), ['Can’t save — day A: fill in both times · day B: start and end times are the same']);
        assert.equal(committed.length, 0);
        assert.deepEqual(order, ['released'], 'refused before the waits');
    });

    it('nothing staged at all: "No changes to save"', async () => {
        collected = [];
        assert.deepEqual(await press(), ['No changes to save.']);
        assert.equal(committed.length, 0);
        assert.equal(planned.length, 0);
    });

    it('no member chosen: asked to choose one, and nothing is written', async () => {
        chosen = '';
        assert.deepEqual(await press(), ['Choose a name at the top first.']);
        assert.equal(committed.length, 0);
    });

    it('a rest day nobody has answered for is refused by its date, not written as free or as a leave day', async () => {
        unanswered = ['2026-12-12'];
        figures.release('loaded'); figState = 'loaded';
        const { save, errors, rows, marked } = build(['2026-12-11', '2026-12-12']);
        await save();
        assert.deepEqual(errors, ['refused 2026-12-12']);
        assert.deepEqual(marked(), ['2026-12-12']);
        assert.deepEqual(warned, [rows[1]], 'the warning the refusal names is put on the row, where it was not drawn');
        assert.equal(committed.length, 0, 'the batch was written past an open question');
        assert.equal(asked.length, 0);
    });
});

it('a save that breaks says so, writes nothing, and gives the week back', async () => {
    figures = { ...figures, promise: Promise.reject(new Error('broken')) };
    const { save, errors } = build();
    await save();
    assert.match(errors[0] ?? '', /^Something went wrong — reload the page and try again\./);
    assert.deepEqual([committed.length, page.inFlight, page.weekHeld], [0, false, false]);
});

// @ts-check
// @lane unit
/**
 * admin-period-delete.test.mjs — a Recorded-dates row's ✕ (admin-period-delete.js), through the real
 * delete with every page handle and Firebase call injected.
 * Run with: node --experimental-test-module-mocks scripts/run-tests.mjs test/admin-period-delete.test.mjs   (part of test:unit)
 *
 * Until 25 Nov 2026 this lived inside admin-app.js, which imports Firebase, so its one guarded rule —
 * the control is in flight from the confirming tap, before anything is awaited — was a search of the
 * coordinator's source text. Here it is asserted by tapping twice while the session wait is held.
 *
 * Real: which records a period holds and the line that says so (`periodDelete`), the failure wording
 * (`deleteFailureLine`, admin-override-store.js, loaded with its Firebase module mocked), the feedback
 * line and its fade. Mocked: the over-allowance planner (its rule is admin-al-week-save.test.mjs's; what
 * only this file can see is that the delete ASKS it and what it does with the answer). Names are invented.
 */

import { describe, it, beforeEach, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';

mock.module('../firebase-client.js', {
    namedExports: Object.fromEntries(['db', 'collection', 'query', 'where', 'orderBy', 'limit', 'getDocs', 'getDoc', 'doc',
        'runTransaction', 'writeBatch', 'whenOwnWritesSentFor', 'COLLECTIONS'].map(n => [n, () => { throw new Error(`${n} is not used here`); }])),
});
mock.module('../session.js', { namedExports: { sessionReady: Promise.resolve() } });
/** What the planner answers, and every question it was asked. @type {any} */ let _overage = null;
/** @type {any[]} */ let _planned = [];
let _figures = 'loaded';
mock.module('../admin-al-week-save.js', {
    namedExports: { planAlDelete: (/** @type {any} */ args) => { _planned.push(args); return _overage; } },
});

const { createPeriodDelete } = await import('../admin-period-delete.js');
const { CONFIG, getBaseShift } = await import('../roster-data.js');
const { inventedRow } = await import('../test-fixtures/invented-members.mjs');
const { DELETE_REFUSED, CHANGED_ELSEWHERE_LINE } = await import('../admin-override-store.js');

const WHO = 'Q. Tester';
const leave = (/** @type {string} */ date) => ({ id: `${WHO}|${date}`, memberName: WHO, date, type: 'annual_leave', value: 'AL', source: 'manual' });

/** A node enough for `setStatus` (status-text.js), whose textContent reads back the whole line. */
function fakeEl() {
    /** @type {any[]} */ let kids = [];
    let own = '';
    const doc = { createElement: () => ({ textContent: '', setAttribute() {}, addEventListener() {} }), createTextNode: (/** @type {string} */ t) => ({ textContent: t }) };
    return /** @type {any} */ ({
        className: '', disabled: false, ownerDocument: doc, focused: 0, scrolled: 0,
        get textContent() { return own + kids.map(k => k.textContent).join(''); },
        set textContent(v) { own = String(v ?? ''); kids = []; },
        appendChild(/** @type {any} */ k) { kids.push(k); return k; },
        focus() { this.focused++; },
        scrollIntoView() { this.scrolled++; },
        /** @type {Record<string, string>} */ attrs: {},
        setAttribute(/** @type {string} */ k, /** @type {string} */ v) { this.attrs[k] = v; },
    });
}

/** A held promise, released by hand — the session wait a second tap could arrive during. */
function held() {
    /** @type {(v?: any) => void} */ let release = () => {};
    const promise = new Promise(r => { release = r; });
    return { promise, release };
}

/** @type {any[]} */ let overrides;
/** @type {string[]} */ let order;
/** @type {any[][]} */ let commits;
/** @type {any[]} */ let confirms;
/** @type {string[]} */ let toasts;
/** @type {(shown: any[]) => Promise<Set<string>>} */ let commit;
/** What the Undo was given to put back. @type {any[]} */ let undoes;

/** The rows each delete handed the week grid. @type {any[][]} */ let synced;
/** Rest days on the member's line, for `isRestGap` — asked of that member alone. @type {string[]} */ let restDays;
const members = [{ name: 'A. Other' }, { name: WHO }];
const isRead = (/** @type {string} */ name) => name === WHO;

function build({ sessionReady = Promise.resolve(), signedIn = () => true, cleared = () => /** @type {string[]} */ ([]) } = {}) {
    return createPeriodDelete({
        getOverrides: () => overrides, members, isRestGap: (iso, m) => m?.name === WHO && restDays.includes(iso), isRead,
        allowance: { state: () => _figures, held: () => _figures === 'stale' },
        showConfirm: (q) => { confirms.push(q); },
        sessionReady, signedIn,
        commit: (shown) => { commits.push(shown); order.push('commit'); return commit(shown); },
        landDelete: (ids, draw) => { order.push(`removed ${[...ids].join(',')}`); draw(); },
        afterDelete: () => { order.push('redrawn'); },
        syncWeek: (rows) => { order.push('week'); synced.push(rows); return cleared(); },
        offerUndo: (_line, landed, m) => { toasts.push(m); undoes.push(...(landed.removed ?? [])); },
    });
}

beforeEach(() => {
    _figures = 'loaded';
    overrides = [leave('2026-11-02'), leave('2026-11-03')];
    order = []; commits = []; confirms = []; toasts = []; undoes = []; synced = []; restDays = []; _planned = []; _overage = null;
    commit = async () => new Set();
    mock.timers.enable({ apis: ['setTimeout'] });
});
afterEach(() => { mock.timers.reset(); });

describe('a period delete', () => {
    it('deletes the rows the period listed, in ONE commit, then redraws the page and the week, and says so', async () => {
        const del = build(), fb = fakeEl(), btn = fakeEl();
        await del('annual_leave', WHO, '2026-11-02', '2026-11-03', fb, btn, 2, { resume: () => {} });
        assert.deepEqual(commits.map(c => c.map((/** @type {any} */ o) => o.date)), [['2026-11-02', '2026-11-03']]);
        assert.deepEqual(order, ['commit', `removed ${WHO}|2026-11-02,${WHO}|2026-11-03`, 'redrawn', 'week']);
        assert.match(fb.textContent, /Deleted 2 days of Annual Leave for Q\. Tester/);
        assert.equal(fb.className, 'feedback success');
        assert.deepEqual(toasts, [fb.textContent], 'and the toast says the same, since the line can be a screen above the row');
        assert.equal(fb.attrs['aria-live'], 'off', 'so it is heard from there, once');
        assert.deepEqual(synced, commits, 'the week is handed the rows that went, or their days go on comparing with records that are gone');
        assert.equal(btn.disabled, false, 'the control is given back');
        assert.deepEqual(undoes, commits[0], 'and the Undo can put each of them back');
    });

    it('a day a colleague had already cancelled is not one the Undo puts back', async () => {
        commit = async () => new Set([overrides[0].id]);
        await build()('annual_leave', WHO, '2026-11-02', '2026-11-03', fakeEl(), fakeEl(), 2, { resume: () => {} });
        assert.deepEqual(undoes.map(o => o.date), ['2026-11-03']);
    });

    it('says so where the days left behind now cost the new year: a Spare week over New Year, its December deleted', async () => {
        const NY = ['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02'];
        const spare = Array.from({ length: CONFIG.MAIN_ROSTER_WEEKS }, (_, w) => inventedRow({ name: WHO, currentWeek: w + 1 }))
            .find(m => NY.every(d => getBaseShift(m, new Date(`${d}T12:00:00`)) === 'SPARE'));
        assert.ok(spare, 'premise: some week is Spare over New Year 2026/27');
        members[1] = /** @type {any} */ (spare);
        try {
            overrides = NY.map(leave);
            const del = build(), fb = fakeEl();
            await del('annual_leave', WHO, NY[0], NY[3], fb, fakeEl(), 4, { resume: () => {} });
            assert.match(fb.textContent, /^✓ Deleted 4 days of Annual Leave for Q\. Tester — 4 days back to 2026, 2 days from 2027$/);
            assert.deepEqual(toasts, [fb.textContent]);
            // …before the sentence about a Sunday that went with it, not after its full stop (1 Jan 2027).
            const at = { seconds: 1_790_000_000 };
            overrides = [...NY.map(d => ({ ...leave(d), createdAt: at })), { id: 'sun', memberName: WHO, date: '2026-12-27', type: 'correction', value: 'RD', source: 'manual', createdAt: at }];
            await build()('annual_leave', WHO, NY[0], NY[3], fb, fakeEl(), 4, { resume: () => {} });
            assert.match(fb.textContent, /for Q\. Tester — 4 days back to 2026, 2 days from 2027\. Sun 27 Dec, set as a rest day for this leave, is back on the roster\.$/);
            // An absence taken off leave a roster upload still holds: the days said are leave's, not absence's.
            overrides = [{ ...leave(NY[0]), source: 'roster_import' }, ...NY.slice(1, 5).map(leave), { id: 'ill', memberName: WHO, date: NY[0], type: 'sick', value: 'SICK', source: 'manual', createdAt: at }];
            await build()('sick', WHO, NY[0], NY[0], fb, fakeEl(), 1, { resume: () => {} });
            assert.match(fb.textContent, /^✓ Deleted 1 .*absence.* — Annual Leave: 1 day from 2026, 1 day back to 2027$/i);
        } finally { members[1] = { name: WHO }; }
    });

    // Which Sundays go with a period is decided on the MEMBER'S rest days (`computePeriodDeleteIds`): a booking to the
    // Friday, whose Sunday was set as a rest day with it, reaches that Sunday across the Saturday only if theirs is one.
    it('takes the Sunday the booking set as a rest day, reached across the member\'s own Saturday off', async () => {
        const at = { seconds: 1_790_000_000 };
        const friday = { ...leave('2026-11-06'), createdAt: at };
        const sunday = { id: 'sun', memberName: WHO, date: '2026-11-08', type: 'correction', value: 'RD', source: 'manual', createdAt: at };
        overrides = [friday, sunday];
        restDays = ['2026-11-07'];
        await build()('annual_leave', WHO, '2026-11-06', '2026-11-06', fakeEl(), fakeEl(), 1, { resume: () => {} });
        assert.deepEqual(commits.map(c => c.map((/** @type {any} */ o) => o.id)), [[friday.id, 'sun']]);
        commits.length = 0; restDays = [];   // CONTROL: the Saturday is a working day, so the Sunday is another week's
        await build()('annual_leave', WHO, '2026-11-06', '2026-11-06', fakeEl(), fakeEl(), 1, { resume: () => {} });
        assert.deepEqual(commits.map(c => c.map((/** @type {any} */ o) => o.id)), [[friday.id]]);
    });

    // A line naming a staged change the delete cleared is meant to stay until the next message, so it starts no
    // fade of its own — and an earlier delete's fade, still pending, must not take it down either (5 Dec 2026).
    it('a line naming a cleared change outlives an earlier delete’s fade', async () => {
        /** @type {string[]} */ let clears = [];
        const del = build({ cleared: () => clears }), fb = fakeEl(), btn = fakeEl();
        await del('annual_leave', WHO, '2026-11-02', '2026-11-02', fb, btn, 1, { resume: () => {} });
        mock.timers.tick(5000);
        assert.equal(fb.className, 'feedback success', 'premise: the first line is still up, its fade pending');
        clears = ['2026-11-03'];
        await del('annual_leave', WHO, '2026-11-03', '2026-11-03', fb, btn, 1, { resume: () => {} });
        assert.match(fb.textContent, /cleared/, 'premise: the line names the cleared change');
        assert.equal(fb.attrs['aria-live'], 'polite', 'which the toast does not, so it is heard here');
        mock.timers.tick(60000);
        assert.equal(fb.className, 'feedback success', 'the first delete’s fade took the cleared-change line down');
    });

    it('is in flight from the confirming tap: a second tap during the session wait starts no second delete', async () => {
        const wait = held();
        const del = build({ sessionReady: wait.promise }), fb = fakeEl(), btn = fakeEl();
        const first = del('annual_leave', WHO, '2026-11-02', '2026-11-03', fb, btn, 2, { resume: () => {} });
        assert.equal(btn.disabled, true, 'disabled before anything is awaited');
        assert.equal(btn.textContent, '…');
        // The list's two-tap reads `disabled`: a disabled control takes no tap, so a second delete never starts.
        assert.equal(commits.length, 0);
        wait.release();
        await first;
        assert.equal(commits.length, 1);
        assert.equal(btn.disabled, false);
    });

    it('signed out while the session restored: says so, deletes nothing, and gives the control back', async () => {
        const del = build({ signedIn: () => false }), fb = fakeEl(), btn = fakeEl();
        await del('annual_leave', WHO, '2026-11-02', '2026-11-03', fb, btn, 2, { resume: () => {} });
        assert.deepEqual(commits, []);
        assert.match(fb.textContent, /signed out — please sign in again/);
        assert.equal(fb.className, 'feedback error', 'without its class the line is hidden');
        assert.equal(btn.disabled, false);
    });

    it('a failed delete says it could not DELETE — never "Couldn\'t save" — and a refusal shows its own line', async () => {
        const del = build(), btn = fakeEl();
        commit = async () => { throw new Error('network'); };
        const fb = fakeEl();
        await del('annual_leave', WHO, '2026-11-02', '2026-11-03', fb, btn, 2, { resume: () => {} });
        assert.equal(fb.textContent, '⚠ Couldn’t delete — check your connection and try again.');
        assert.doesNotMatch(fb.textContent, /save/i);
        assert.equal(fb.className, 'feedback error');
        assert.equal(fb.attrs['aria-live'], 'polite', 'only this line says it');
        assert.deepEqual(order, ['commit'], 'nothing is redrawn as deleted');
        assert.deepEqual([fb.scrolled, toasts], [1, []], 'the line can be a screen above the row, and there is no toast: it is brought into view');

        commit = async () => { throw Object.assign(new Error('x'), { code: DELETE_REFUSED, line: CHANGED_ELSEWHERE_LINE }); };
        const fb2 = fakeEl();
        await del('annual_leave', WHO, '2026-11-02', '2026-11-03', fb2, btn, 2, { resume: () => {} });
        assert.equal(fb2.textContent, `⚠ ${CHANGED_ELSEWHERE_LINE}Reload the page`, 'with the button an installed app has no other way to press');
        assert.equal(btn.disabled, false);
    });

    it('asks the over-allowance question first, deleting nothing; "Save anyway" deletes the rows shown at the first tap', async () => {
        _overage = { headline: 'This leaves 2027 one over', detail: 'by 1 day' };
        overrides = [{ ...leave('2026-11-02'), id: 'abs-1', type: 'sick', value: 'SICK' }];
        const del = build(), fb = fakeEl(), btn = fakeEl();
        /** @type {any} */ let resumedWith = null;
        const r = await del('sick', WHO, '2026-11-02', '2026-11-03', fb, btn, 2, { resume: (atPress) => { resumedWith = atPress; } });
        assert.equal(r, 'asked');
        assert.deepEqual(commits, []);
        assert.equal(confirms.length, 1);
        assert.deepEqual([confirms[0].msg, confirms[0].yes], ['This leaves 2027 one over', 'Delete anyway']);
        assert.equal(confirms[0].owner, 'sick', 'the Absence list\'s question is the Absence card\'s');
        assert.equal(btn.focused, 1, 'the ✕ holds focus, for the bar\'s Cancel to return to');
        assert.deepEqual(_planned[0].rows.map((/** @type {any} */ o) => o.id), ['abs-1'], 'the planner is asked about the rows shown');
        assert.deepEqual([_planned[0].members, _planned[0].isRead], [members, isRead], '…of the roster\'s members, and only where their records were read');

        // Answered: what was on screen at the first tap goes, whatever the cache holds now.
        confirms[0].resume();
        const shownAtPress = [leave('2026-11-02')];
        overrides = [];
        await del('annual_leave', WHO, '2026-11-02', '2026-11-03', fb, btn, 1, { resume: () => {}, atPress: { shown: shownAtPress, said: '✓ Deleted 1 day of Annual Leave for Q. Tester' } });
        assert.ok(resumedWith, 'the bar\'s answer runs the delete again');
        assert.deepEqual(commits, [shownAtPress]);
        assert.equal(_planned.length, 1, 'and does not ask a second time');
    });

    // As the week grid's save asks it: on the clerks' figures as the page holds them, and asked again when they
    // arrive (admin-confirm-bar.js → `recheck`). Here the page holds an earlier read of them, and the latest by the re-check.
    it('asks on the clerks\' figures as the page holds them, and hands the bar the same question as its re-check', async () => {
        _overage = { headline: 'Q. Tester’s 2027 allowance couldn’t be checked against the clerks’ leave sheet', detail: 'By the app’s own figure' };
        _figures = 'stale';
        const del = build(), fb = fakeEl(), btn = fakeEl();
        await del('annual_leave', WHO, '2026-11-02', '2026-11-03', fb, btn, 2, { resume: () => {} });
        assert.deepEqual(_planned.map(p => [p.figuresUnchecked, p.figuresLastChecked]), [[true, true]], 'an earlier read: unchecked, and last checked');
        const recheck = confirms[0].recheck;
        assert.equal(typeof recheck, 'function', 'the bar is handed a re-check');
        overrides = [...overrides, leave('2026-11-04')];   // the cache moved on while the bar was up
        _figures = 'loaded';
        _overage = null;
        assert.equal(recheck(), null, 'its answer is the planner\'s, asked again');
        assert.equal(_planned[1].figuresUnchecked, false, 'on the figures held by then');
        assert.deepEqual(_planned[1].rows.map((/** @type {any} */ o) => o.date), ['2026-11-02', '2026-11-03'], 'about the rows shown at the tap');
        assert.equal(_planned[1].overrides, overrides, 'against the records the page holds now');
        assert.deepEqual(commits, [], 'a re-check deletes nothing');
    });

    // A period whose rows have all gone from the page since its card was drawn has nothing to delete. With that return
    // taken out the handler committed an empty list and reported a delete, this suite green (test audit, 22 Dec 2026).
    it('a period with no rows left on the page deletes nothing and says nothing', async () => {
        overrides = [];
        const del = build(), fb = fakeEl(), btn = fakeEl();
        await del('annual_leave', WHO, '2026-11-02', '2026-11-03', fb, btn, 2, { resume: () => {} });
        assert.deepEqual(commits, []);
        assert.deepEqual(order, []);
        assert.equal(fb.textContent, '');
        assert.deepEqual(toasts, []);
        assert.equal(btn.disabled, false);
    });
});

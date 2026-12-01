// @lane hygiene
/**
 * admin-leave-year.test.mjs — the Annual Leave card's "which year's allowance" panel (v25.18).
 * Run: node scripts/run-tests.mjs test/admin-leave-year.test.mjs   (part of `npm run test:hygiene`)
 *
 * The markup is pure, so what a reader is OFFERED is tested without a page: which button is pressed,
 * which is refused and why, and that the figures say what `alPosition` says. The wiring — that a tap
 * reaches the save, and the save the right year — is the browser's, in e2e/admin-leave-booking.spec.js.
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { leaveYearPanelHtml, leftWords, initLeaveYearPanel } from '../admin-leave-year.js';

/** One January group as `leaveYearChoices` returns it. */
const group = (/** @type {any} */ over = {}) => ({
    january: 2027, prev: 2026, prevOpen: true,
    days: [{ date: '2027-01-05', from: 2027 }, { date: '2027-01-06', from: 2026 }],
    positions: { 2026: { remaining: 3 }, 2027: { remaining: 30 } },
    ...over,
});
/** The `<button>` for a date and year, as a string. */
const button = (/** @type {string} */ html, /** @type {string} */ date, /** @type {number} */ year) =>
    html.match(new RegExp(`<button[^>]*data-date="${date}" data-year="${year}"[^>]*>`))?.[0] ?? '';

describe('what the panel offers', () => {
    test('each day offers both years, with the one it comes out of pressed', () => {
        const html = leaveYearPanelHtml([group()]);
        assert.match(button(html, '2027-01-05', 2027), /aria-pressed="true"/);
        assert.match(button(html, '2027-01-05', 2026), /aria-pressed="false"/);
        assert.match(button(html, '2027-01-06', 2026), /aria-pressed="true"/);
        assert.match(html, /Tue 5 Jan/);
    });

    test('both years\' figures, in the words a reader uses', () => {
        assert.match(leaveYearPanelHtml([group()]), /2026: 3 days left · 2027: 30 days left/);
        assert.equal(leftWords(1), '1 day left');
        assert.equal(leftWords(0), '0 days left');
        assert.equal(leftWords(-2), '2 over');
    });

    test('THE CAP: with the earlier year full, it is refused on a day still on the later year — and says why', () => {
        const html = leaveYearPanelHtml([group({ prevOpen: false, positions: { 2026: { remaining: 0 }, 2027: { remaining: 30 } } })]);
        assert.match(button(html, '2027-01-05', 2026), / disabled/);
        assert.match(html, /2026 has no days left, so no more days can be moved to 2026\./);
        assert.doesNotMatch(html, /stay on 2027/, 'untrue of a day already moved to 2026 (external review of v26.55)');
    });

    test('a day already moved can always move FORWARD again, even with the earlier year full', () => {
        const html = leaveYearPanelHtml([group({ prevOpen: false, positions: { 2026: { remaining: 0 }, 2027: { remaining: 30 } } })]);
        assert.doesNotMatch(button(html, '2027-01-06', 2027), / disabled/);
        assert.doesNotMatch(button(html, '2027-01-06', 2026), / disabled/, 'its own pressed year is not refused either');
    });

    // Review, 1 Dec 2026: the earlier year's room was the CODE's figure while the clerks' was unread or failed.
    test('THE CLERKS\' FIGURES UNCHECKED: the earlier year is closed on a day still on the later one, and says why', () => {
        const html = leaveYearPanelHtml([group()], { unchecked: true });
        assert.match(button(html, '2027-01-05', 2026), / disabled/);
        assert.doesNotMatch(button(html, '2027-01-06', 2027), / disabled/, 'moving forward is never held');
        assert.doesNotMatch(button(html, '2027-01-06', 2026), / disabled/, 'nor a day’s own pressed year');
        assert.match(html, /The allowance figures could not be checked yet, so no more days can be moved to 2026 for now\./);
        assert.doesNotMatch(leaveYearPanelHtml([group()]), /could not be checked/);
    });

    test('while a day saves, both its buttons are disabled — and only that day\'s', () => {
        const html = leaveYearPanelHtml([group()], { busyDate: '2027-01-05' });
        assert.match(button(html, '2027-01-05', 2026), / disabled/);
        assert.match(button(html, '2027-01-05', 2027), / disabled/);
        assert.doesNotMatch(button(html, '2027-01-06', 2027), / disabled/);
    });

    test('each day\'s pair is a labelled group, so a screen reader hears which day it is choosing for', () => {
        assert.match(leaveYearPanelHtml([group()]), /role="group" aria-label="Which year’s allowance Tue 5 Jan comes out of"/);
    });
});

describe('the wiring, with a stand-in page', () => {
    /** A tiny element: enough DOM for the panel to draw into and be clicked. */
    function fakeEl() {
        /** @type {any} */
        const el = { hidden: true, innerHTML: '', textContent: '', className: '', listeners: /** @type {any[]} */ ([]) };
        el.addEventListener = (/** @type {string} */ _t, /** @type {any} */ fn) => el.listeners.push(fn);
        return el;
    }
    const MEMBER = { name: 'G. Miller', role: 'CEA', rosterType: 'main', currentWeek: 3 };
    const deps = (/** @type {any} */ over = {}) => ({
        root: fakeEl(), body: fakeEl(), feedback: fakeEl(),
        getMember: () => MEMBER, hasAuthority: () => true,
        getOverrides: () => [{ memberName: 'G. Miller', date: '2027-01-05', type: 'annual_leave', value: 'AL' }],
        todayStr: () => '2026-11-03',
        save: async () => {}, onSaved: () => {}, failureMessage: () => 'failed',
        ...over,
    });

    test('hidden while the switch is off — for everyone, whatever they hold', () => {
        const g = /** @type {any} */ (globalThis);
        const was = g.__E2E;
        g.__E2E = { leaveYearChoice: false };   // pinned off: the constant has been ON since v25.19
        try {
            const d = deps();
            initLeaveYearPanel(d).refresh();
            assert.equal(d.root.hidden, true);
            assert.equal(d.body.innerHTML, '');
        } finally {
            if (was === undefined) delete g.__E2E; else g.__E2E = was;
        }
    });

    test('ON by default — with nothing pinned, a member with January leave sees the panel', () => {
        const g = /** @type {any} */ (globalThis);
        const was = g.__E2E;
        delete g.__E2E;
        try {
            const d = deps();
            initLeaveYearPanel(d).refresh();
            assert.equal(d.root.hidden, false);
            assert.match(d.body.innerHTML, /data-date="2027-01-05"/);
        } finally {
            if (was !== undefined) g.__E2E = was;
        }
    });

    test('with the switch on, a tap saves THAT day on THAT year — and the default year saves as nothing', async () => {
        const g = /** @type {any} */ (globalThis);
        const was = g.__E2E;
        g.__E2E = { leaveYearChoice: true };
        try {
            /** @type {any[]} */
            const saved = [];
            const d = deps({ save: async (/** @type {any} */ a) => { saved.push(a); } });
            const panel = initLeaveYearPanel(d);
            panel.refresh();
            const tap = async (/** @type {number} */ year) => {
                const btn = { disabled: false, dataset: { date: '2027-01-05', year: String(year) },
                    getAttribute: () => 'false' };
                await d.body.listeners[0]({ target: { closest: () => btn } });
            };
            await tap(2026);
            await tap(2027);
            assert.deepEqual(saved, [
                { memberName: 'G. Miller', date: '2027-01-05', leaveYear: 2026 },
                { memberName: 'G. Miller', date: '2027-01-05', leaveYear: null },
            ]);
            assert.match(d.feedback.textContent, /now comes out of 2027’s allowance/);
        } finally {
            if (was === undefined) delete g.__E2E; else g.__E2E = was;
        }
    });

    test('a member picked while the save is out: the line says whose day it was, and their panel is not held', async () => {
        // Invented members. A manager who switched member mid-save had "Saved — Tue 5 Jan …" drawn under the
        // next member's panel, about a day that was not theirs, and that member's same day greyed out.
        const g = /** @type {any} */ (globalThis);
        const was = g.__E2E;
        g.__E2E = { leaveYearChoice: true };
        try {
            const A = { ...MEMBER, name: 'A. Person' }, B = { ...MEMBER, name: 'B. Person' };
            let shown = A;
            /** @type {() => void} */ let land = () => {};
            /** @type {() => void} */ let refuse = () => {};
            const d = deps({
                getMember: () => shown,
                getOverrides: () => [A, B].map(m => ({ memberName: m.name, date: '2027-01-05', type: 'annual_leave', value: 'AL' })),
                save: () => new Promise((resolve, reject) => { land = () => resolve([]); refuse = () => reject(new Error('x')); }),
            });
            const panel = initLeaveYearPanel(d);
            panel.refresh();
            const tap = () => d.body.listeners[0]({ target: { closest: () =>
                ({ disabled: false, dataset: { date: '2027-01-05', year: '2026' }, getAttribute: () => 'false' }) } });
            let saving = tap();
            shown = B; panel.refresh();   // the page's member switch
            assert.doesNotMatch(button(d.body.innerHTML, '2027-01-05', 2026), / disabled/, 'B\'s day is not the one being saved');
            land(); await saving;
            assert.equal(d.feedback.textContent, 'Saved — A. Person’s Tue 5 Jan now comes out of 2026’s allowance.');
            // …and a refusal, the same: it is about A's day.
            shown = A; panel.refresh();
            saving = tap();
            shown = B; panel.refresh();
            refuse(); await saving;
            assert.equal(d.feedback.textContent, 'A. Person’s Tue 5 Jan: failed');
            // CONTROL: on the member's own panel the line is as it always was.
            shown = A; panel.refresh();
            saving = tap();
            land(); await saving;
            assert.equal(d.feedback.textContent, 'Saved — Tue 5 Jan now comes out of 2026’s allowance.');
        } finally {
            if (was === undefined) delete g.__E2E; else g.__E2E = was;
        }
    });

    test('unread records show nothing — an unread member and one with no leave look alike', () => {
        const g = /** @type {any} */ (globalThis);
        const was = g.__E2E;
        g.__E2E = { leaveYearChoice: true };
        try {
            const d = deps({ hasAuthority: () => false });
            initLeaveYearPanel(d).refresh();
            assert.equal(d.root.hidden, true);
        } finally {
            if (was === undefined) delete g.__E2E; else g.__E2E = was;
        }
    });

    test('A MOVE BACK WAITS FOR THE CLERKS\' FIGURES, and is refused when they cannot be checked — a move forward never waits', async () => {
        const g = /** @type {any} */ (globalThis);
        const was = g.__E2E;
        g.__E2E = { leaveYearChoice: true };
        try {
            /** @type {any[]} */ const saved = [];
            let state = 'unchecked';
            let waited = 0;
            const allowance = { state: () => state, whenReady: async () => { waited++; } };
            const d = deps({ save: async (/** @type {any} */ a) => { saved.push(a); }, allowance });
            const panel = initLeaveYearPanel(d);
            panel.refresh();
            assert.match(d.body.innerHTML, /could not be checked yet/);
            const tap = async (/** @type {number} */ year) => {
                const btn = { disabled: false, dataset: { date: '2027-01-05', year: String(year) }, getAttribute: () => 'false' };
                await d.body.listeners[0]({ target: { closest: () => btn } });
            };
            // A tap drawn before the figures failed: waited for, asked again, refused, nothing saved.
            await tap(2026);
            assert.deepEqual([saved, waited], [[], 1]);
            assert.match(d.feedback.textContent, /Not moved — the allowance figures could not be checked/);
            // Forward is never held.
            await tap(2027);
            assert.deepEqual([saved.length, waited], [1, 1]);
            // The figures land meanwhile: the wait is asked again, and the move goes.
            state = 'stale';
            await tap(2026);
            assert.equal(saved.length, 1, "'stale' is not a check");
            allowance.whenReady = async () => { waited++; state = 'loaded'; };
            await tap(2026);
            assert.deepEqual(saved.at(-1), { memberName: 'G. Miller', date: '2027-01-05', leaveYear: 2026 });
            assert.doesNotMatch(d.body.innerHTML, /could not be checked yet/);
        } finally {
            if (was === undefined) delete g.__E2E; else g.__E2E = was;
        }
    });
});

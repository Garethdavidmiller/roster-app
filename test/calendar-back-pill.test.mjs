// @lane unit
/**
 * calendar-back-pill.test.mjs — the gold "Back to this month / week" pill above the Calendar's bar.
 * Run: node scripts/run-tests.mjs test/calendar-back-pill.test.mjs
 *
 * Two halves. `backPillState` is the rule (when the pill shows, and which words), as a table. `initBackPill` is the
 * wiring, driven through a real DOM (fake-dom.mjs): what the pill says, that a press reaches the page's action with
 * the right kind, and that FOCUS never drops to the page when a press takes the reader to now and the pill goes.
 * The browser half (the pill's place over the bar in every layout, the views redrawing it) is
 * e2e/calendar-travel-bar.spec.js.
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { domFrom, installDom } from './fake-dom.mjs';
import { backPillState, initBackPill, BACK_PILL_WORDS } from '../calendar-back-pill.js';

const NOW = new Date(2026, 11, 21, 10, 0);   // Monday 21 December 2026

describe('backPillState — when the pill shows, and what it says', () => {
    /** @type {Array<[string, Parameters<typeof backPillState>[0], 'month'|'week'|null]>} */
    const rows = [
        ['this month: nothing to go back to', { teamView: false, offThisWeek: false, firstRun: false, month: 11, year: 2026, now: NOW }, null],
        ['next month', { teamView: false, offThisWeek: false, firstRun: false, month: 0, year: 2027, now: NOW }, 'month'],
        ['an earlier month of the same year', { teamView: false, offThisWeek: false, firstRun: false, month: 3, year: 2026, now: NOW }, 'month'],
        ['the same month a year on', { teamView: false, offThisWeek: false, firstRun: false, month: 11, year: 2027, now: NOW }, 'month'],
        ['behind the first-run prompt the month is hidden', { teamView: false, offThisWeek: false, firstRun: true, month: 0, year: 2027, now: NOW }, null],
        ['Team View on this week', { teamView: true, offThisWeek: false, firstRun: false, month: 0, year: 2027, now: NOW }, null],
        ['Team View on another week', { teamView: true, offThisWeek: true, firstRun: false, month: 11, year: 2026, now: NOW }, 'week'],
        ['Team View draws a first run itself, so its way back still shows', { teamView: true, offThisWeek: true, firstRun: true, month: 11, year: 2026, now: NOW }, 'week'],
    ];
    for (const [name, input, want] of rows) test(name, () => assert.equal(backPillState(input), want));

    test('its words name where it goes, and the two views say it alike', () => {
        assert.deepEqual(BACK_PILL_WORDS, { month: 'Back to this month', week: 'Back to this week' });
    });
});

describe('initBackPill — the wiring', () => {
    /** A page with the pill, a display to watch and a Next arrow, and a state the test sets. */
    function page() {
        const { document, window } = domFrom(`<main><div id="calendarDisplay"><button id="nextMonth">›</button></div></main>
            <nav class="sp-bar"><button type="button" id="backPill" hidden><span class="back-pill-arrow" aria-hidden="true">↩</span><span class="back-pill-word">Back to this month</span></button></nav>`);
        const restore = installDom(document, window);
        if (!globalThis.MutationObserver) globalThis.MutationObserver = /** @type {any} */ (class { observe() {} });
        /** @type {'month'|'week'|null} */
        let state = null;
        /** @type {Array<'month'|'week'>} */
        const presses = [];
        const pill = /** @type {HTMLElement} */ (document.getElementById('backPill'));
        const api = initBackPill({
            pill, watch: document.getElementById('calendarDisplay'),
            state: () => state,
            press: (kind) => { presses.push(kind); state = null; },
            fallbackFocus: () => document.getElementById('nextMonth'),
        });
        return { document, pill, api, presses, set: (/** @type {'month'|'week'|null} */ s) => { state = s; api.refresh(); }, restore };
    }

    test('hidden on now, shown away, with the words for the view', () => {
        const p = page();
        try {
            assert.equal(p.pill.hidden, true, 'on this month it is not there');
            p.set('month');
            assert.equal(p.pill.hidden, false);
            assert.equal(p.pill.querySelector('.back-pill-word')?.textContent, 'Back to this month');
            p.set('week');
            assert.equal(p.pill.querySelector('.back-pill-word')?.textContent, 'Back to this week');
            assert.equal(p.pill.dataset.kind, 'week');
            p.set(null);
            assert.equal(p.pill.hidden, true);
        } finally { p.restore(); }
    });

    test('a press reaches the page\'s action with the kind on screen, and the pill goes', () => {
        const p = page();
        try {
            p.set('week');
            p.pill.click();
            assert.deepEqual(p.presses, ['week']);
            assert.equal(p.pill.hidden, true, 'now on this week: nothing left to go back to');
        } finally { p.restore(); }
    });

    test('focus moves to the Next arrow when the pill goes from under it — never to the page', () => {
        const p = page();
        try {
            p.set('month');
            p.pill.focus();
            assert.equal(p.document.activeElement, p.pill, 'premise: the keyboard is on the pill');
            p.pill.click();
            assert.equal(p.document.activeElement?.id, 'nextMonth');
        } finally { p.restore(); }
    });

    test('a pill hidden while focus is elsewhere leaves focus where it is', () => {
        const p = page();
        try {
            p.set('month');
            const next = /** @type {HTMLElement} */ (p.document.getElementById('nextMonth'));
            next.focus();
            p.set(null);
            assert.equal(p.document.activeElement, next);
        } finally { p.restore(); }
    });
});

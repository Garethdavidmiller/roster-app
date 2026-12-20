// @lane unit
/**
 * trains-cards.test.mjs — Find a train as the page keeps it, on the REAL page: trains.html's own markup parsed (fake-dom.mjs),
 * the real coordinator (trains-app.js) started on it with only its sign-in and app chrome mocked, and the clock pinned. The
 * answer left on screen as the minutes pass is the answer a fresh question would get, and what its reader opened or focused
 * survives the minute's redraw.
 * Run: node --experimental-test-module-mocks scripts/run-tests.mjs test/trains-cards.test.mjs
 *
 * The minute is the coordinator's own (trains-app.js → `onEachMinute`, `turnIfNewDay`): the test runs the callback the page
 * scheduled, never a copy of it (Trains check, 18 Dec 2026 — a hand copy here proved its own ordering, not the page's). A
 * question is typed into the box and Entered, as a reader does. The rules each answer is built from are
 * trains-journey.test.mjs's; the browser's own layer (focus on a touch screen, real timers) is e2e/trains.spec.js.
 *
 * The guards, each proven by putting its line back as it was (scripts/mutate.mjs):
 *   - the answer's key takes the minute by the same rule as `lookupFollowsClock` (`followsClock`): the old condition,
 *     without an unclear question, left "Which did you mean?" up after one reading had moved on;
 *   - `setAnswer` puts back an opened "Where it stops" by its train, and the focus on it, or on the answer's first line;
 *   - the minute redraws the lookup only after asking whether the day has turned (`turnIfNewDay`), and then on today's kind.
 */
import { test, describe, beforeEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { domFrom, installDom } from './fake-dom.mjs';

/** The very same node — asserted without printing either: a failure that formats a DOM node prints the whole page.
 *  @param {unknown} actual @param {unknown} expected @param {string} [message] */
const isNode = (actual, expected, message) => assert.ok(actual === expected, message ?? 'not the node expected');

// The page's own markup, its scripts inert.
const PAGE = readFileSync(new URL('../trains.html', import.meta.url), 'utf8');
const { document, window } = domFrom(PAGE.slice(PAGE.indexOf('>', PAGE.indexOf('<body')) + 1, PAGE.lastIndexOf('</body>')));
installDom(document, window);
/** @type {any} */ (globalThis).window = window;
/** @type {any} */ (globalThis).history = { state: null, pushState() {}, replaceState() {}, back() {} };
Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
// Focus, as a browser keeps it: linkedom has none. What is focused, while it is still on the page; otherwise <body>.
/** @type {HTMLElement|null} */ let focused = null;
Object.defineProperty(document, 'activeElement', { configurable: true, get: () => (focused?.isConnected ? focused : document.body) });
/** @type {any} */ (window).HTMLElement.prototype.focus = function () { focused = this; };

let NOW = 0;
Date.now = () => NOW;
/** The page's minute: the callback trains-app.js last scheduled for the next minute (`onEachMinute`). */
let minute = () => {};
const realSetTimeout = globalThis.setTimeout;
/** @type {any} */ (globalThis).setTimeout = (/** @type {() => void} */ fn, /** @type {number} */ ms, /** @type {any[]} */ ...rest) =>
    ms >= 1000 ? ((minute = fn), 0) : realSetTimeout(fn, ms, ...rest);

// The sign-in and the app's chrome: the page starts as it does for a signed-in member.
const noop = () => {};
mock.module('../session.js', { namedExports: { getSession: () => ({ name: 'A Member' }), sessionReady: Promise.resolve(true),
    reconcileExpiredIdentity: () => Promise.resolve(), ACCESS_DECISION_BUDGET_MS: 1 } });
mock.module('../page-session.js', { namedExports: { signOutAndLeave: noop } });
mock.module('../page-start.js', { namedExports: { startPage: (/** @type {{ run: (m: string) => void }} */ o) => { o.run('A Member'); return true; } } });
mock.module('../login-core.js', { namedExports: { SHARED_SCREEN: '' } });
mock.module('../auth-policy.js', { namedExports: { navGatesFor: () => ({}) } });
mock.module('../nav-panel.js', { namedExports: { initNavPanel: noop } });
mock.module('../overlay.js', { namedExports: { initCardCollapse: () => ({ setOpen: noop }) } });
mock.module('../card-collapse.js', { namedExports: { openCard: noop } });
mock.module('../about-lightbox.js', { namedExports: { initAboutLightbox: () => null, wireHeaderLogo: noop } });
mock.module('../tips-lightbox.js', { namedExports: { initTipsLightbox: noop } });
mock.module('../sw-register.js', { namedExports: { registerServiceWorker: noop } });
mock.module('../perf-reporter.js', { namedExports: { markPageReady: noop } });
mock.module('../satin-dress-cards.js', { namedExports: { startSatinPage: noop } });

const cards = await import('../trains-cards.js');
const { parseQuestion } = await import('../trains-question.js');

const box = /** @type {HTMLInputElement} */ (document.getElementById('trLookupInput'));
const res = /** @type {HTMLElement} */ (document.getElementById('trLookupResult'));
/** A page state for the cards called directly (the station box, `focusAnswer`). @type {import('../trains-cards.js').PageState} */
const state = { day: 'SX', view: 'changes', station: null, sdir: 'dep', grid: 'dec', allHeads: false, allTrains: false, showTrains: false, pickerOpen: true, gridCol: null };

/** The clock at a UTC instant, and the page come back to it (`visibilitychange`), drawn for that day. @param {string} iso */
const at = (iso) => { NOW = Date.parse(iso); document.dispatchEvent(new window.Event('visibilitychange')); };
NOW = Date.parse('2026-12-15T09:00:00Z');
(await import('../trains-app.js')).init();
/** Ask afresh: the box cleared and Entered, then the question typed and Entered. @param {string} q */
const ask = (q) => {
    for (const value of ['', q]) {
        box.value = value;
        box.dispatchEvent(Object.assign(new window.Event('keydown'), { key: 'Enter' }));
    }
    return res.innerHTML;
};
/** A minute passes, and the page's own minute runs. */
const tick = () => { NOW += 60_000; minute(); };

describe('the answer left on screen is the answer asked now', () => {
    /**
     * Ask `q` at `from`, then for `minutes` minutes let the page's minute redraw it, and compare it each minute with the
     * same question asked afresh — the audit's sweep (Trains audit, 15 Dec 2026), on the windows where it found the defect.
     * @param {string} q @param {string} from @param {number} minutes @returns {string[]} the minutes where they differ
     */
    const stale = (q, from, minutes) => {
        at(from);
        ask(q);
        /** @type {string[]} */ const differ = [];
        for (let i = 0; i < minutes; i++) {
            tick();
            const kept = res.innerHTML;
            if (ask(q) !== kept) differ.push(new Date(NOW).toISOString().slice(0, 16));
        }
        return differ;
    };

    test('an unclear question with a time is worked out again as its readings move on: "get to aylesbury from 10am"', () => {
        // 09:56 on Tuesday 15 December: "Which did you mean?", until 09:57, when both readings lead to one train — and at
        // 10:28 the arriving reading has moved on past the 10:27, so the box asks again. Kept, each stayed up a minute late.
        assert.deepEqual(stale('get to aylesbury from 10am', '2026-12-15T09:50:00Z', 45), []);
        // …and on the books' last Saturday, 15 May 2027 (British Summer Time: 07:45Z is 08:45 in London).
        assert.deepEqual(stale('get to aylesbury from 10am', '2027-05-15T07:45:00Z', 50), []);
    });

    // Every kind of question the box takes, across the morning's busy half hour and across 03:00, when the railway day turns.
    const QUESTIONS = ['aylesbury', 'aylesbury 17:15', 'aylesbury 5.15', 'aylesbury by 17:15', 'aylesbury leaving by 17:15',
        'aylesbury before 17:15', 'first train to aylesbury', 'last train to aylesbury', 'first train to aylesbury by 9am',
        'get to aylesbury from 10am', 'from aylesbury', 'from aylesbury after 9am', 'aylesbury arriving after 17:00', '17:15', '5.15',
        'today 10:00', 'aylesbury tonight', 'aylesbury 00:30', 'aylesbury tomorrow', 'high wycombe at 1am', 'banbury half five',
        'oxford by 3am', 'aylesbury tonight 1am', 'aylesbury after 2am'];
    for (const [from, minutes] of /** @type {const} */ ([['2026-12-15T09:45:00Z', 25], ['2026-12-16T02:50:00Z', 15]])) {
        test(`every kind of question, minute by minute from ${from.slice(0, 16)}`, () => {
            for (const q of QUESTIONS) assert.deepEqual(stale(q, from, minutes), [], q);
        });
    }

    test('ONE rule says whether the minute moves an answer: the redraw and the answer\'s key ask the same question', () => {
        const ten = new Date(2026, 11, 15, 10, 0);
        for (const [q, follows] of /** @type {const} */ ([['aylesbury', true], ['get to aylesbury from 10am', true], ['aylesbury by 17:15', true],
            ['aylesbury 5.15', true], ['last train to aylesbury', true], ['aylesbury 17:15', false], ['aylesbury after 17:15', false], ['17:15', false]])) {
            assert.equal(cards.followsClock(parseQuestion(q, ten), ten), follows, q);
        }
        // In the small hours every station's answer follows the clock: a time typed turns its date as it passes.
        const one = new Date(2026, 11, 16, 1, 0);
        assert.equal(cards.followsClock(parseQuestion('aylesbury 17:15', one), one), true);
        assert.equal(cards.followsClock(parseQuestion('17:15', one), one), false, 'a time alone names no station');
    });
});

describe('what the reader opened, and where their focus was, survive the minute', () => {
    beforeEach(() => { focused = null; });
    /** The "Where it stops" under the train leaving at `dep`. @param {string} dep */
    const stopsOf = (dep) => /** @type {HTMLElement|undefined} */ ([...res.querySelectorAll('details.tr-jr-stops')]
        .find(d => d.parentElement?.querySelector('.tr-jr-time')?.textContent === dep));
    /** The trains listed, by when each leaves. */
    const listed = () => [...res.querySelectorAll('.tr-jr-time')].map(n => n.textContent);

    test('a train\'s stops, opened, stay open as the train above it leaves and the list moves up', () => {
        at('2026-12-15T10:20:00Z');
        ask('aylesbury');
        assert.deepEqual(listed().slice(0, 2), ['10:27', '10:57'], 'premise: the 10:27, then the 10:57');
        stopsOf('10:57')?.setAttribute('open', '');
        tick(); tick(); tick(); tick(); tick(); tick(); tick(); tick();   // 10:28: the 10:27 has gone
        assert.equal(listed()[0], '10:57', 'premise: the list has moved up');
        assert.equal(stopsOf('10:57')?.hasAttribute('open'), true, 'the 10:57\'s stops, still open');
        assert.equal(res.querySelectorAll('details.tr-jr-stops[open]').length, 1, 'and no other train\'s');
    });

    test('focus on a train\'s stops stays on them; on a train that has left, it goes to the answer\'s first line, never the page', () => {
        at('2026-12-15T10:20:00Z');
        ask('aylesbury');
        stopsOf('10:57')?.querySelector('summary')?.focus();
        for (let i = 0; i < 8; i++) tick();
        isNode(document.activeElement, stopsOf('10:57')?.querySelector('summary'), 'the 10:57\'s, redrawn');

        at('2026-12-15T10:20:00Z');
        ask('aylesbury');
        stopsOf('10:27')?.querySelector('summary')?.focus();
        for (let i = 0; i < 8; i++) tick();
        assert.ok(!stopsOf('10:27'), 'premise: the 10:27 has gone');
        isNode(document.activeElement, res.firstElementChild, 'the answer\'s first line');
        assert.equal(res.firstElementChild?.getAttribute('tabindex'), '-1', 'focusable for it, never a Tab stop');
    });

    test('focusAnswer: the answer\'s first line, and nothing with no answer', () => {
        at('2026-12-15T10:20:00Z');
        ask('aylesbury');
        assert.equal(cards.focusAnswer(), true);
        isNode(document.activeElement, res.firstElementChild);
        ask('');
        assert.equal(cards.focusAnswer(), false);
    });
});

describe('the station box', () => {
    test('a search that matches nothing says nothing under the chips; one that matches says to pick', () => {
        at('2026-12-15T10:20:00Z');
        const input = /** @type {HTMLInputElement} */ (document.getElementById('trStationInput'));
        const card = /** @type {HTMLElement} */ (document.getElementById('trStation'));
        for (const [typed, hint] of /** @type {const} */ ([['zzzz', false], ['ayl', true], ['zzzz', false]])) {
            input.value = typed;
            cards.renderStationPicks(state);
            cards.renderStationCard(state);
            assert.equal(!!card.querySelector('.tr-pick-hint'), hint, typed);
            // Typing begun, it does not ask to start typing (polish pass 1, 19 Dec 2026).
            if (hint) assert.equal(card.querySelector('.tr-pick-hint')?.textContent, 'Pick a station above.', typed);
            assert.equal(document.querySelectorAll('#trStationPicks button[data-station]').length > 0, hint, `${typed}: the chips`);
        }
    });
});

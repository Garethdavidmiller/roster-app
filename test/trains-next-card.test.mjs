// @lane unit
/**
 * trains-next-card.test.mjs — Next out as drawn (trains-next-card.js → `renderNext`), on a real parsed page (fake-dom.mjs)
 * at pinned instants: the words of its clock line and rows on a holiday, where the list says it stops, and what a redraw
 * keeps — the rows, the focus — as the minute moves the list on.
 * Run: node --experimental-test-module-mocks scripts/run-tests.mjs test/trains-next-card.test.mjs
 *
 * Which trains are listed is trains-next.test.mjs's; the card in a browser is e2e/trains.spec.js → "Next out".
 * The guards, each proven by deleting its line (scripts/mutate.mjs): the focus fallback, the unchanged-skip, the
 * sentence-case "weekday", and the journey planner in the line where the list stops.
 */
import { test, describe, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { domFrom, installDom } from './fake-dom.mjs';

/** The very same node — asserted without printing either: a failure that formats a DOM node prints the whole page.
 *  @param {unknown} actual @param {unknown} expected @param {string} [message] */
const isNode = (actual, expected, message) => assert.ok(actual === expected, message ?? 'not the node expected');

const { document, window } = domFrom(`<span id="trNextHint"></span><p id="trFestive" hidden></p>
    <span id="trNextChevron" tabindex="0" role="button"></span><div id="trNext"></div>`);
installDom(document, window);
/** @type {HTMLElement|null} */ let focused = null;
Object.defineProperty(document, 'activeElement', { configurable: true, get: () => (focused?.isConnected ? focused : document.body) });
/** @type {any} */ (window).HTMLElement.prototype.focus = function () { focused = this; };

let NOW = 0;
Date.now = () => NOW;
const { renderNext } = await import('../trains-next-card.js');
const { londonNow } = await import('../trains-change.js');
const { JOURNEY_PLANNER_URL } = await import('../trains-change.js');

const box = /** @type {HTMLElement} */ (document.getElementById('trNext'));
const hint = /** @type {HTMLElement} */ (document.getElementById('trNextHint'));
/** Draw the card at a UTC instant. @param {string} iso @param {{ more: boolean }} state */
const draw = (iso, state) => { NOW = Date.parse(iso); renderNext(londonNow(), state); };
const rows = () => /** @type {HTMLElement[]} */ ([...box.querySelectorAll('.tr-next-row')]);
const firstSummary = () => box.querySelector('.tr-next-row summary');

beforeEach(() => { focused = null; box.innerHTML = ''; });

describe('the words', () => {
    // Saturday and Sunday are names; a weekday is not, so mid-phrase it is lower case (Trains audit, 15 Dec 2026).
    for (const [iso, day] of [['2026-12-28T10:00:00Z', 'The Christmas bank holiday'], ['2027-01-01T10:00:00Z', 'New Year’s Day']]) {
        test(`${day}: "Usual weekday times shown", and each row "Usual weekday" in place of a countdown`, () => {
            draw(iso, { more: false });
            assert.equal(hint.textContent, `It is 10:00 · ${day} · Usual weekday times shown`);
            assert.ok(rows().length > 0, 'premise: the ordinary weekday\'s trains are listed');
            for (const row of rows()) assert.equal(row.querySelector('.tr-next-day')?.textContent, 'Usual weekday');
            assert.equal(box.querySelectorAll('.tr-next-in').length, 0, 'no countdown under reference times');
        });
    }
    test('as a title it keeps its capital: "Weekday timetable"', () => {
        draw('2026-12-15T10:00:00Z', { more: false });
        assert.equal(hint.textContent, 'It is 10:00 · Weekday timetable · Scheduled times only');
    });
    test('Boxing Day keeps "Saturday", a name', () => {
        draw('2026-12-26T13:00:00Z', { more: false });
        assert.equal(hint.textContent, 'It is 13:00 · Boxing Day · Usual Saturday times shown');
    });

    // Every other holiday line names where those trains are (owner, 15 Dec 2026).
    for (const [iso, day] of [['2026-12-27T23:30:00Z', 'The Christmas bank holiday'], ['2026-12-31T23:30:00Z', 'New Year’s Day']]) {
        test(`where the list stops short of ${day}, it says those trains are the journey planner's`, () => {
            draw(iso, { more: false });
            const stopped = box.querySelector('.tr-next-stopped');
            assert.equal(stopped?.textContent, `${day}’s trains are not on this page. Check the journey planner.`);
            const link = stopped?.querySelector('a');
            assert.equal(link?.getAttribute('href'), JOURNEY_PLANNER_URL);
            assert.equal(link?.getAttribute('target'), '_blank');
            assert.match(link?.getAttribute('rel') ?? '', /noopener/);
        });
    }
});

describe('what a redraw keeps', () => {
    test('"Show fewer" pressed after the longer list shrank: the button goes, and focus goes to the first row, not the page', () => {
        const state = { more: false };
        draw('2026-12-24T22:30:00Z', state);
        state.more = true;
        draw('2026-12-24T22:30:00Z', state);
        assert.equal(rows().length, 8, 'premise: Show two more added two');
        draw('2026-12-24T22:41:00Z', state);   // the list runs into Christmas Day: six left
        const more = /** @type {HTMLElement} */ (document.getElementById('trNextMore'));
        assert.equal(more.textContent, 'Show fewer');
        more.focus();
        state.more = false;
        draw('2026-12-24T22:41:00Z', state);
        assert.equal(document.getElementById('trNextMore'), null, 'premise: six shown, none more — no button');
        isNode(document.activeElement, firstSummary(), 'the first row, not <body>');
    });

    test('focus on a row whose train leaves goes to the first row; on one still listed, stays on it', () => {
        const state = { more: false };
        draw('2026-12-14T17:31:00Z', state);
        const [first, second] = rows();
        assert.equal(first.querySelector('.tr-next-time')?.textContent, '17:33', 'premise: the 17:33 first');
        const secondKey = second.dataset.key;
        /** @type {HTMLElement} */ (second.querySelector('summary')).focus();
        draw('2026-12-14T17:32:00Z', state);
        assert.equal(/** @type {HTMLElement} */ (document.activeElement).closest('.tr-next-row')?.getAttribute('data-key'), secondKey, 'the same train');
        /** @type {HTMLElement} */ (firstSummary()).focus();
        draw('2026-12-14T17:34:00Z', state);   // the 17:33 has gone
        assert.notEqual(rows()[0].querySelector('.tr-next-time')?.textContent, '17:33', 'premise: it has left');
        isNode(document.activeElement, firstSummary(), 'the new first row, not <body>');
    });

    test('with no rows left, the focus goes to the card\'s chevron', () => {
        const state = { more: false };
        draw('2026-12-24T22:55:00Z', state);
        assert.ok(rows().length > 0, 'premise: Christmas Eve\'s last trains');
        /** @type {HTMLElement} */ (firstSummary()).focus();
        draw('2026-12-25T10:00:00Z', state);
        assert.equal(rows().length, 0, 'premise: Christmas Day, no trains');
        isNode(document.activeElement, document.getElementById('trNextChevron'));
    });

    test('a draw that changes nothing writes nothing: the same rows, an opened one still open', () => {
        const state = { more: false };
        draw('2026-12-14T17:31:00Z', state);
        const before = rows();
        before[1].querySelector('details')?.setAttribute('open', '');
        draw('2026-12-14T17:31:30Z', state);   // a press on another card, the same minute
        /** Whether the rows on the page are the very nodes drawn before. */
        const same = () => rows().length === before.length && rows().every((n, i) => n === before[i]);
        assert.equal(same(), true, 'the very same nodes');
        draw('2026-12-14T17:32:00Z', state);   // the minute: a real change
        assert.equal(same(), false, 'redrawn');
        assert.equal(rows()[1].querySelector('details')?.hasAttribute('open'), true, 'and the opened train still open, by its key');
    });
});

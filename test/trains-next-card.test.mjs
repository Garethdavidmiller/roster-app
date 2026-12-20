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
    <span id="trNextChevron" tabindex="0" role="button"></span><div id="trNext"></div><p id="trNextLiveLead"></p>`);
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
        test(`${day}: "Usual weekday times shown", and each row "Usual" in place of a countdown`, () => {
            draw(iso, { more: false });
            assert.equal(hint.textContent, `It is 10:00 · ${day} · Usual weekday times shown`);
            assert.ok(rows().length > 0, 'premise: the ordinary weekday\'s trains are listed');
            for (const row of rows()) assert.equal(row.querySelector('.tr-next-day')?.textContent, 'Usual');
            assert.equal(box.querySelectorAll('.tr-next-in').length, 0, 'no countdown under reference times');
        });
    }
    test('as a title it keeps its capital: "Weekday timetable"', () => {
        draw('2026-12-15T10:00:00Z', { more: false });
        assert.equal(hint.textContent, 'It is 10:00 · Weekday timetable · Scheduled times only');
    });
    // One form for "Show more" on the page (polish pass 2, 19 Dec 2026): What changed said "Show 4 more", this "Show six more".
    test('Show more says what it adds in figures, as What changed\'s does', () => {
        draw('2026-12-14T17:31:00Z', { more: false });
        assert.equal(document.getElementById('trNextMore')?.textContent, 'Show 6 more');
    });
    // Christmas Day: the line above the card (#trFestive) says no trains run and sends the reader to the planner, so the
    // card adds nothing under it; without that line, the card says both (polish pass 2: "…check the journey planner"
    // stood under "…check the journey planner").
    test('on Christmas Day, under the Christmas line, the card does not send the reader to the planner again', () => {
        const festive = /** @type {HTMLElement} */ (document.getElementById('trFestive'));
        festive.hidden = false;
        try {
            draw('2026-12-25T10:00:00Z', { more: false });
            assert.equal(rows().length, 0, 'premise: no trains');
            assert.equal(box.querySelectorAll('a').length, 0, box.textContent ?? '');
        } finally { festive.hidden = true; }
        draw('2026-12-25T10:00:00Z', { more: false });
        assert.match(box.textContent ?? '', /^No Chiltern trains run on Christmas Day\.\s*For Boxing Day’s trains, check the journey planner/);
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

// THE PLANNER ONCE PER CARD (polish pass 2's review, 19 Dec 2026). Under the Christmas line (#trFestive), which says
// "…check the journey planner", each note keeps its fact and drops its own planner; without that line it keeps it.
describe('each row names its next two stops', () => {
    // Two, not three (owner, 20 Dec 2026: "a lot of white space"): a third name wrapped the line to three on a phone at
    // larger text, so only four trains showed. The named stops are the first two of the row's own opened list, and the count
    // is the rest; "N more" is held together, so a line never ends on the number alone.
    test('the first two stops by name, then the rest counted', () => {
        draw('2026-12-14T17:31:00Z', { more: false });
        let checked = 0;
        for (const row of rows()) {
            const calls = row.querySelector('.tr-next-calls')?.textContent ?? '';
            const dest = row.querySelector('.tr-next-dest')?.textContent ?? '';
            const stops = [...row.querySelectorAll('.tr-next-stops li')].map(li => (li.textContent ?? '').replace(/^\S+\s+/, '')).filter(n => n !== dest);
            if (stops.length < 3) continue;
            assert.equal(calls, `Calls at ${stops[0]}, ${stops[1]} and ${stops.length - 2}\u00a0more`, `${dest}: ${calls}`);
            checked++;
        }
        assert.ok(checked >= 3, 'premise: rows with three stops or more');
    });
});

describe('under the Christmas line, the card points to the journey planner no more', () => {
    const festive = /** @type {HTMLElement} */ (document.getElementById('trFestive'));
    for (const [iso, what, fact] of [
        ['2026-12-26T13:00:00Z', 'Boxing Day, 13:00', /Boxing Day’s trains are not on this page — these are an ordinary Saturday’s\./],
        ['2026-12-28T10:00:00Z', 'the Christmas bank holiday', /The Christmas bank holiday’s trains are not on this page/],
        ['2027-01-01T10:00:00Z', 'New Year\'s Day', /New Year’s Day’s trains are not on this page/],
        ['2026-12-26T01:00:00Z', '01:00 on 26 December', /^No Chiltern trains run on Christmas Day\.$/],
        ['2026-12-24T23:58:00Z', 'Christmas Eve after its last train', /^No Chiltern trains run on Christmas Day\.$/],
        ['2026-12-31T23:50:00Z', 'New Year\'s Eve, 23:50', /New Year’s Day’s trains are not on this page\.$/],
    ]) {
        test(`${what}: the fact, and no planner of its own under the line — with it, without the line`, () => {
            festive.hidden = false;
            try {
                draw(iso, { more: false });
                assert.match(box.textContent?.trim() ?? '', fact);
                assert.equal(box.querySelectorAll('a').length, 0, box.textContent ?? '');
            } finally { festive.hidden = true; }
            draw(iso, { more: false });
            assert.equal(box.querySelectorAll(`a[href="${JOURNEY_PLANNER_URL}"]`).length, 1, 'no line above: the card says where');
        });
    }
});

// "NOT LIVE" ONCE ON EVERY DAY (polish pass 2's review): the clock line on an ordinary day; the line over Realtime Trains
// where the clock line names a holiday or usual times instead.
describe('the card says once, on every day with trains listed, that its times are not live', () => {
    const lead = /** @type {HTMLElement} */ (document.getElementById('trNextLiveLead'));
    for (const [iso, where] of [['2026-12-15T10:00:00Z', 'hint'], ['2026-12-26T13:00:00Z', 'lead'], ['2027-01-01T10:00:00Z', 'lead'],
        ['2026-12-31T23:50:00Z', 'lead'], ['2026-12-25T10:00:00Z', 'neither']]) {
        test(`${iso}: said in the ${where}`, () => {
            draw(iso, { more: false });
            const said = [/Scheduled times only/.test(hint.textContent ?? ''), /not live/.test(lead.textContent ?? '')];
            assert.deepEqual(said, where === 'hint' ? [true, false] : where === 'lead' ? [false, true] : [false, false], `${hint.textContent} | ${lead.textContent}`);
            assert.match(lead.textContent ?? '', /For delays, platforms and cancellations:$/);
            if (where === 'neither') assert.equal(rows().length, 0, 'premise: no times to say it of');
        });
    }
});

// BETWEEN MIDNIGHT AND 03:00 (an outside review of v29.64, 17 Dec 2026). The railway day is the evening before's, the
// calendar day the colleague's: at 00:00 on New Year's Day the card counted down "in 1 min" to the evening before's last
// trains and, under them, said New Year's Day's trains were not on the page; at 00:00 on 2 January it still called the
// day New Year's Day. Each holiday the reviewer tried, both ways round.
describe('after midnight, around a holiday', () => {
    /** The words under every row, in order. */
    const under = () => rows().map(r => r.querySelector('.tr-next-in') ? 'a countdown' : r.querySelector('.tr-next-day')?.textContent);
    const stopped = () => box.querySelector('.tr-next-stopped')?.textContent;
    for (const [iso, day, kind, rest] of [
        ['2027-01-01T00:00:00Z', 'New Year’s Day', 'weekday', 'New Year’s Day'],
        ['2026-12-28T00:00:00Z', 'The Christmas bank holiday', 'Sunday', 'the Christmas bank holiday'],
        ['2027-03-26T00:00:00Z', 'Good Friday', 'weekday', 'Good Friday'],
    ]) {
        test(`at ${iso}, ON ${day}: the evening before's last trains are reference times, not a countdown, and the rest of its trains are elsewhere`, () => {
            draw(iso, { more: false });
            assert.equal(hint.textContent, `It is 00:00 · ${day} · Usual ${kind} times shown`);
            assert.ok(rows().length > 0, 'premise: the evening before\'s last trains are listed');
            assert.deepEqual([...new Set(under())], ['Usual']);
            assert.equal(stopped(), `The rest of ${rest}’s trains are not on this page. Check the journey planner.`);
        });
    }
    for (const [iso, day, clock] of [
        ['2027-01-02T00:00:00Z', 'New Year’s Day', '00:00'],
        ['2026-12-29T00:10:00Z', 'The Christmas bank holiday', '00:10'],
        ['2027-03-27T00:00:00Z', 'Good Friday', '00:00'],
    ]) {
        test(`at ${iso}, the day AFTER ${day}: its late trains are named as its, not as today, and nothing is counted down`, () => {
            draw(iso, { more: false });
            assert.equal(hint.textContent, `It is ${clock} · ${day}’s late trains · Usual weekday times shown`);
            const words = under();
            assert.ok(words.includes('Usual') && words.includes('Today'), `premise: its late trains, then the morning's — ${words}`);
            assert.ok(!words.includes('a countdown'), `no countdown: ${words}`);
        });
    }
    test('an ordinary midnight still counts down, and says nothing of a holiday', () => {
        draw('2026-12-16T00:10:00Z', { more: false });
        assert.equal(hint.textContent, 'It is 00:10 · Weekday timetable · Scheduled times only');
        assert.equal(under()[0], 'a countdown');
        assert.equal(stopped(), undefined);
    });
    test('the evening BEFORE a holiday counts down to its last trains, and the holiday is still to come', () => {
        draw('2026-12-31T23:50:00Z', { more: false });
        assert.equal(under()[0], 'a countdown');
        assert.equal(stopped(), 'New Year’s Day’s trains are not on this page. Check the journey planner.');
    });
});

// THE SAME DECISION FOR THE SAME TRAIN, AND A CLOCK LINE THAT DESCRIBES WHAT IS SHOWN (an outside review of v29.65,
// 17 Dec 2026). The 00:01 to Oxford was "in 2 min" at 23:59 and "Usual" a minute later; at 00:11 on 2 January the line said
// "New Year's Day's late trains · Usual weekday times shown" over Saturday's mornings, and over nothing on New Year's Day.
describe('the clock line describes the trains shown, and a train reads the same either side of midnight', () => {
    const words = () => rows().map(r => r.querySelector('.tr-next-in') ? 'a countdown' : r.querySelector('.tr-next-day')?.textContent);
    const leads = () => [...box.querySelectorAll('.tr-lead')].map(e => e.textContent);
    test('the 00:01 to Oxford is "Usual" at 23:59 on New Year\'s Eve, as at 00:00 on New Year\'s Day', () => {
        const oxford = () => rows().find(r => r.dataset.key === '2026-12-31 00:01 OXF')?.querySelector('.tr-next-in, .tr-next-day')?.textContent;
        draw('2026-12-31T23:59:00Z', { more: false });
        assert.equal(oxford(), 'Usual');
        assert.equal(hint.textContent, 'It is 23:59 · New Year’s Day from midnight · Usual weekday times shown');
        draw('2027-01-01T00:00:00Z', { more: false });
        assert.equal(oxford(), 'Usual');
    });
    test('at 23:50 on New Year\'s Eve its own 23:57 still counts down, and the line says the times after midnight are usual ones', () => {
        draw('2026-12-31T23:50:00Z', { more: false });
        assert.deepEqual(words(), ['a countdown', 'Usual', 'Usual', 'Usual']);
        assert.equal(hint.textContent, 'It is 23:50 · Weekday timetable · Usual times from midnight');
    });
    for (const [iso, kind] of [['2027-01-02T00:11:00Z', 'Saturday'], ['2026-12-27T01:00:00Z', 'Sunday'], ['2027-03-27T00:11:00Z', 'Saturday']]) {
        test(`at ${iso}, the holiday's last train gone, the line describes the ${kind} morning listed — and says nothing of the holiday`, () => {
            draw(iso, { more: false });
            assert.equal(hint.textContent, `It is ${iso.slice(11, 16)} · ${kind} timetable · Scheduled times only`);
            assert.deepEqual(leads(), [], 'a holiday\'s "these are an ordinary day\'s" over the next day\'s trains');
            assert.ok(rows().length > 0 && words().every(w => w === 'Today'), String(words()));
        });
    }
    test('on New Year\'s Day with nothing listed, the line names the day and says no times are shown', () => {
        draw('2027-01-01T00:11:00Z', { more: false });
        assert.equal(rows().length, 0, 'premise: nothing left before New Year\'s Day\'s own trains');
        assert.equal(hint.textContent, 'It is 00:11 · New Year’s Day');
        assert.equal(box.querySelector('.tr-next-stopped')?.textContent, 'The rest of New Year’s Day’s trains are not on this page. Check the journey planner.');
    });
});

describe('what a redraw keeps', () => {
    test('"Show fewer" pressed after the longer list shrank: the button goes, and focus goes to the first row, not the page', () => {
        const state = { more: false };
        draw('2026-12-24T22:30:00Z', state);
        state.more = true;
        draw('2026-12-24T22:30:00Z', state);
        assert.equal(rows().length, 8, 'premise: Show 2 more added two');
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

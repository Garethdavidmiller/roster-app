// @lane hygiene
/**
 * trains-questions.test.mjs — every question in test/trains-questions.mjs, read by the page's own reader.
 * Run with: node scripts/run-tests.mjs test/trains-questions.test.mjs   (no mocks; part of test:hygiene)
 *
 * WHY ONE LIST (external reviews, v27.65–v27.71): "by", then "before", then "departing before" were each read the
 * wrong way, and each fix for one way of asking could quietly change another, because the ways of asking sat in many
 * small tests. So every question anybody has asked of Find a train is in ONE data file, and a change to
 * `parseQuestion` (trains-question.js) is checked against all of them at once. A failure prints a table — the question,
 * the reading the list expects, the reading it got — so it can be read without opening this file.
 *
 * Three checks:
 *   - the reading: place, way, what the time means, the time, the "either" offer, "last train" and the day named —
 *     through `parseQuestion` with the clock at the line's `asked` (12:00 when it names none), and the station found as
 *     the page finds it (`findStation`, in `searchOrder`) — under BOTH timetables' order, so a reading that would turn
 *     on 13 December fails today;
 *   - the answer: each question with a station, typed into the page's own path (trains-cards.js → `lookupAnswer`) on
 *     Monday 30 November 2026 at the line's clock, gives a train (or, where the line says 'none', none that day and the
 *     next day's first) — and the line's first train, where it names one. An unclear question the page ASKS about is
 *     answered through its chips, each asked in turn;
 *   - the list itself: no question twice, every code a station, every field a value the reader can give.
 *
 * The guards proven by breaking them (scripts/mutate.mjs): "before" out of the deadline words, and "leaving" out of
 * the leave words, each fail the reading check — as do "for", "arr" and "latest" out of theirs, the dash, "last train",
 * the lead-in words, the spoken times, the 12-hour clock and the day words, each broken in turn (30 Nov 2026); and a town
 * with two stations asked, punctuation round a time, minutes past or to an hour, "5 10", figures parted by a word and a
 * dash stuck to London, each broken in turn (1 Dec 2026).
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseQuestion, questionText, findStation } from '../trains-question.js';
import { lookupAnswer } from '../trains-cards.js';
import { domFrom } from './fake-dom.mjs';
import { searchOrder } from '../trains-station-search.js';
import { TIMETABLES, STATIONS } from '../trains-data.js';
import { QUESTIONS } from './trains-questions.mjs';

/** Equal matches in the page's search order (`searchOrder`), on each timetable: a reading is checked under BOTH, so one
 *  that would turn on 13 December — "bicester" was Bicester Village before it and Bicester North after — fails here. */
const ORDERS = /** @type {const} */ ([['now', searchOrder(TIMETABLES, false)], ['from 13 December', searchOrder(TIMETABLES, true)]]);
/** Monday 30 November at a line's `asked` clock, 'HH:MM' — midday when it names none. @param {string} [asked] */
const askedAt = (asked = '12:00') => new Date(2026, 10, 30, Number(asked.slice(0, 2)), Number(asked.slice(3)));
/** A station code, as a line writes one: three capital letters. */
const CODE = /^[A-Z]{3}$/;

/** @typedef {import('./trains-questions.mjs').TrainQuestion} TrainQuestion */

/** The reading as one line of text, for the table. @param {Omit<TrainQuestion, 'ask'|'first'|'known'|'note'|'asked'>} r */
const shown = (r) => [r.place || "''", r.dir, r.cue || "''", r.time ?? 'null', r.either ? 'either' : '', r.unclear ? `unclear ${r.unclear}` : '', r.last ? 'last' : '',
    r.day ? `day ${r.day}` : '', r.which ? `which ${r.which}` : '', r.offers ? `offers ${r.offers}` : '', r.unused ? `unused “${r.unused}”` : ''].filter(Boolean).join(' ');

/**
 * What the page makes of a typed line at the line's clock: the reader's answer, with the station found — under each
 * timetable's search order. Where the two differ, the place reads "<now> | from 13 December: <then>", so the table names it.
 * @param {TrainQuestion} row
 */
function reading(row) {
    const q = parseQuestion(row.ask, askedAt(row.asked));
    const [[, first], ...rest] = ORDERS.map(([label, prefer]) => {
        const found = q.place ? findStation(q.place, STATIONS, prefer) : null;
        return [label, { place: found?.crs ?? q.place, which: found?.which?.join(' '), offers: found && !found.crs && !found.which ? found.closest[0] : undefined,
            unused: found?.unused }];
    });
    const turns = rest.filter(([, f]) => JSON.stringify(f) !== JSON.stringify(first)).map(([label, f]) => ` | ${label}: ${shown({ ...f, dir: q.dir, cue: q.cue, time: q.time })}`);
    return { ...first, place: first.place + turns.join(''), dir: q.dir, cue: q.cue, time: q.time, either: q.either ? /** @type {const} */ (true) : undefined, unclear: q.unclear || undefined,
        last: q.last || undefined, day: q.day || undefined, clock: q.clock };
}

/** Rows as a table, each column as wide as its widest cell. @param {string[][]} rows */
function table(rows) {
    const widths = rows[0].map((_, c) => Math.max(...rows.map(r => r[c].length)));
    return rows.map(r => r.map((cell, c) => cell.padEnd(widths[c])).join(' │ ').trimEnd()).join('\n');
}

test('every question is read as the list says', (t) => {
    const wrong = QUESTIONS.map(row => [row.ask, shown(row), shown(reading(row))]).filter(([, want, got]) => want !== got);
    assert.equal(wrong.length, 0, `${wrong.length} of ${QUESTIONS.length} questions are read differently:\n\n`
        + table([['question', 'expected', 'got'], ...wrong.map(([ask, want, got]) => [`“${ask}”`, want, got])]) + '\n');
    // Said on every run, so the owner's list of readings still to decide stays in sight.
    for (const row of QUESTIONS.filter(r => r.known === 'wrong')) t.diagnostic(`known wrong: “${row.ask}” — ${row.note ?? ''}`);
});

test('every question with a station gets a train from the page on Monday 30 November, and the first train where the line names one', () => {
    /** @type {string[][]} */
    const wrong = [];
    /** The page's answer to `typed` at the line's clock, with the day tab on Monday's kind (trains-cards.js → `lookupAnswer`,
     *  the box's own path): its first train, or why it has none. @param {string} typed @param {Date} now */
    const firstOf = (typed, now) => {
        const { journey: j } = lookupAnswer(typed, 'SX', now);
        if (!j) return null;
        const first = j.trains[0]?.dep ?? 'none';
        return { first, got: j.missing ? `cannot answer (${j.missing})` : first === 'none' && !j.next?.trains.length ? 'no train that day or the next' : first };
    };
    for (const row of QUESTIONS) {
        // A time alone, no station, or a time the box cannot read: the page answers with something else (the time
        // lookup, "Did you mean", the time hint), so there is no journey to check.
        if (!CODE.test(row.place) || (row.cue && !row.time)) continue;
        const now = askedAt(row.asked);
        // An unclear question whose readings give different trains is ASKED, never answered (`Question.unclear`): each
        // chip's question is asked in turn and must be answered, and the line's own reading (its `cue`) is the one checked.
        const { html } = lookupAnswer(row.ask, 'SX', now);
        const chips = /** @type {HTMLElement[]} */ ([...domFrom(html).document.querySelectorAll('button[data-ask]')]).map(b => b.dataset.ask ?? '');
        const asked = row.unclear && chips.length && !firstOf(row.ask, now) ? chips : [row.ask];
        const answers = asked.map(q => ({ q, a: firstOf(q, now) }));
        for (const { q, a } of answers) if (!a) wrong.push([`“${row.ask}”`, `${shown(row)} → a journey`, `“${q}” is not answered with one`]);
        const own = answers.find(({ q }) => asked.length === 1 || parseQuestion(q, now).cue === row.cue)?.a;
        if (!own) { if (asked.length > 1) wrong.push([`“${row.ask}”`, `${shown(row)} → a chip with its reading`, chips.join(' / ')]); continue; }
        const want = row.first ?? (own.first === 'none' ? 'a train that day' : own.first);
        if (own.got !== want) wrong.push([`“${row.ask}”`, `${shown(row)} → ${want}`, own.got]);
    }
    assert.equal(wrong.length, 0, `${wrong.length} answers are not what the list says:\n\n`
        + table([['question', 'reading → first train', 'got'], ...wrong]) + '\n');
});

test('the list itself: no question twice, every code a station, every field a value the reader gives', () => {
    // The same words asked at another clock are another question: "5.15" is 17:15 at noon and 05:15 at 04:00.
    const asks = QUESTIONS.map(r => `${r.ask} @${r.asked ?? '12:00'}`);
    assert.deepEqual(asks.filter((a, i) => asks.indexOf(a) !== i), [], 'a question listed twice');
    for (const row of QUESTIONS) {
        for (const code of [row.place, row.offers, ...(row.which ?? '').split(' ')].filter(c => c && CODE.test(c))) assert.ok(STATIONS[/** @type {string} */ (code)], `“${row.ask}”: ${code} is no station`);
        assert.ok(['out', 'in'].includes(row.dir), `“${row.ask}”: dir`);
        assert.ok(['after', 'arriveAfter', 'by', 'leaveBy', 'guess', ''].includes(row.cue), `“${row.ask}”: cue`);
        assert.ok(row.time === null || /^([01]\d|2[0-3]):[0-5]\d$/.test(row.time), `“${row.ask}”: time is 'HH:MM' or null`);
        assert.ok(row.asked === undefined || /^([01]\d|2[0-3]):[0-5]\d$/.test(row.asked), `“${row.ask}”: asked is 'HH:MM'`);
        assert.ok(row.day === undefined || /^(today|tonight|tomorrow|(mon|tues|wednes|thurs|fri|satur|sun)day|(\d{4}-)?\d\d-\d\d)$/.test(row.day), `“${row.ask}”: day`);
        assert.ok(row.first === undefined || row.first === 'none' || /^\d\d:\d\d$/.test(row.first), `“${row.ask}”: first`);
        assert.ok(row.known === undefined || ['wrong', 'gap'].includes(row.known), `“${row.ask}”: known`);
        assert.ok(row.known !== 'wrong' || row.note, `“${row.ask}”: a known fault says what is wrong`);
    }
    assert.ok(QUESTIONS.length >= 200, 'the list came back short');
});

// A station chip ("Or did you mean", "Which Bicester?") writes the question back and asks it again (`questionText`). Every
// question must come back with the reading it went in with: "quarter to twelve pm" came back as "quarter to twelve am",
// 23:45 (external review, 3 Dec 2026), and "10 then 5" as "10 5", 13:05. A guess comes back as "after", the reading it took.
test('every question asked again through a station chip keeps its reading', () => {
    /** @param {ReturnType<typeof parseQuestion>} q */
    // `unclear` too, as the generated test's key has it: an unclear question must come back unclear (Trains audit, 15 Dec 2026).
    const key = (q) => [q.time, q.cue === 'guess' ? 'after' : q.cue, q.dir, q.day, q.last, q.first, q.either, q.unclear, q.half].join(' | ');
    /** @type {string[][]} */
    const wrong = [];
    for (const row of QUESTIONS) {
        if (!CODE.test(row.place)) continue;
        const now = askedAt(row.asked);
        const q = parseQuestion(row.ask, now);
        const chip = questionText(STATIONS[row.place] ?? row.place, q);
        const again = parseQuestion(chip, now);
        if (key(again) !== key(q)) wrong.push([`“${row.ask}”`, `“${chip}”`, key(q), key(again)]);
    }
    assert.equal(wrong.length, 0, `${wrong.length} questions change through a chip:\n\n` + table([['question', 'chip writes', 'reading', 'then'], ...wrong]) + '\n');
});

// @lane hygiene
/**
 * trains-questions.test.mjs — every question in test/trains-questions.mjs, read by the page's own reader.
 * Run with: node scripts/run-tests.mjs test/trains-questions.test.mjs   (no mocks; part of test:hygiene)
 *
 * WHY ONE LIST (external reviews, v27.65–v27.71): "by", then "before", then "departing before" were each read the
 * wrong way, and each fix for one way of asking could quietly change another, because the ways of asking sat in many
 * small tests. So every question anybody has asked of Find a train is in ONE data file, and a change to
 * `parseQuestion` (trains-journey.js) is checked against all of them at once. A failure prints a table — the question,
 * the reading the list expects, the reading it got — so it can be read without opening this file.
 *
 * Three checks:
 *   - the reading: place, way, what the time means, the time, and the "either" offer — through `parseQuestion`, with
 *     the station found as the page finds it (`findStation`, busiest first on the running timetable);
 *   - the answer: each expected reading, put to `journey` on Monday 30 November 2026 with the real timetables, gives a
 *     train (or, where the line says 'none', none that day and the next day's first) — and the line's first train,
 *     where it names one;
 *   - the list itself: no question twice, every code a station, every field a value the reader can give.
 *
 * The guards proven by breaking them (scripts/mutate.mjs): "before" out of the deadline words, and "leaving" out of
 * the leave words, each fail the reading check.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseQuestion, findStation, journey } from '../trains-journey.js';
import { busiestStations } from '../trains-stations.js';
import { TIMETABLES, STATIONS, CHANGE_DATE, FURTHER_CHANGES_UNTIL, DEC_VALID_UNTIL } from '../trains-data.js';
import { QUESTIONS } from './trains-questions.mjs';

const dates = { change: CHANGE_DATE, festiveUntil: FURTHER_CHANGES_UNTIL, validUntil: DEC_VALID_UNTIL };
/** Equal matches busiest first, on the timetable running on the date below, as the page orders them. */
const prefer = busiestStations(TIMETABLES.now.SX.dep, Infinity);
/** Monday 30 November 2026, at midday so no clock change moves it: a weekday on the timetable before 13 December. */
const MONDAY = new Date(2026, 10, 30, 12);
/** A station code, as a line writes one: three capital letters. */
const CODE = /^[A-Z]{3}$/;

/** @typedef {import('./trains-questions.mjs').TrainQuestion} TrainQuestion */

/** The reading as one line of text, for the table. @param {Omit<TrainQuestion, 'ask'|'first'|'known'|'note'>} r */
const shown = (r) => [r.place || "''", r.dir, r.cue || "''", r.time ?? 'null', r.either ? 'either' : '',
    r.offers ? `offers ${r.offers}` : '', r.unused ? `unused “${r.unused}”` : ''].filter(Boolean).join(' ');

/** What the page makes of a typed line: the reader's answer, with the station found. @param {string} ask */
function reading(ask) {
    const q = parseQuestion(ask);
    const found = q.place ? findStation(q.place, STATIONS, prefer) : null;
    return { place: found?.crs ?? q.place, dir: q.dir, cue: q.cue, time: q.time, either: q.either ? /** @type {const} */ (true) : undefined,
        offers: found && !found.crs ? found.closest[0] : undefined, unused: found?.unused };
}

/** Rows as a table, each column as wide as its widest cell. @param {string[][]} rows */
function table(rows) {
    const widths = rows[0].map((_, c) => Math.max(...rows.map(r => r[c].length)));
    return rows.map(r => r.map((cell, c) => cell.padEnd(widths[c])).join(' │ ').trimEnd()).join('\n');
}

test('every question is read as the list says', (t) => {
    const wrong = QUESTIONS.map(row => [row.ask, shown(row), shown(reading(row.ask))]).filter(([, want, got]) => want !== got);
    assert.equal(wrong.length, 0, `${wrong.length} of ${QUESTIONS.length} questions are read differently:\n\n`
        + table([['question', 'expected', 'got'], ...wrong.map(([ask, want, got]) => [`“${ask}”`, want, got])]) + '\n');
    // Said on every run, so the owner's list of readings still to decide stays in sight.
    for (const row of QUESTIONS.filter(r => r.known === 'wrong')) t.diagnostic(`known wrong: “${row.ask}” — ${row.note ?? ''}`);
});

test('every expected reading gets an answer on Monday 30 November, and the first train where the line names one', () => {
    /** @type {string[][]} */
    const wrong = [];
    for (const row of QUESTIONS) {
        // A time alone, no station, or a time the box cannot read: the page answers with something else (the time
        // lookup, "Did you mean", the time hint), so there is no journey to check.
        if (!CODE.test(row.place) || (row.cue && !row.time)) continue;
        const j = journey({ crs: row.place, at: row.time, date: MONDAY, timetables: TIMETABLES, dates, dir: row.dir,
            by: row.cue === 'by', leaveBy: row.cue === 'leaveBy' });
        const first = j.trains[0]?.dep ?? 'none';
        const got = j.missing ? `cannot answer (${j.missing})` : first === 'none' && !j.next?.trains.length ? 'no train that day or the next' : first;
        const want = row.first ?? (first === 'none' ? 'a train that day' : first);
        if (got !== want) wrong.push([`“${row.ask}”`, `${shown(row)} → ${want}`, got]);
    }
    assert.equal(wrong.length, 0, `${wrong.length} answers are not what the list says:\n\n`
        + table([['question', 'reading → first train', 'got'], ...wrong]) + '\n');
});

test('the list itself: no question twice, every code a station, every field a value the reader gives', () => {
    const asks = QUESTIONS.map(r => r.ask);
    assert.deepEqual(asks.filter((a, i) => asks.indexOf(a) !== i), [], 'a question listed twice');
    for (const row of QUESTIONS) {
        for (const code of [row.place, row.offers].filter(c => c && CODE.test(c))) assert.ok(STATIONS[/** @type {string} */ (code)], `“${row.ask}”: ${code} is no station`);
        assert.ok(['out', 'in'].includes(row.dir), `“${row.ask}”: dir`);
        assert.ok(['after', 'by', 'leaveBy', 'guess', ''].includes(row.cue), `“${row.ask}”: cue`);
        assert.ok(row.time === null || /^([01]\d|2[0-3]):[0-5]\d$/.test(row.time), `“${row.ask}”: time is 'HH:MM' or null`);
        assert.ok(row.first === undefined || row.first === 'none' || /^\d\d:\d\d$/.test(row.first), `“${row.ask}”: first`);
        assert.ok(row.known === undefined || ['wrong', 'gap'].includes(row.known), `“${row.ask}”: known`);
        assert.ok(row.known !== 'wrong' || row.note, `“${row.ask}”: a known fault says what is wrong`);
    }
    assert.ok(QUESTIONS.length >= 200, 'the list came back short');
});

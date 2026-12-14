// @lane hygiene
/**
 * trains-next.test.mjs — "Next out" (trains-next.js), the next trains to leave Marylebone: the page's own rules (the railway
 * day, the timetable a date runs on, Christmas, the books' end) applied to the front card, so it can never disagree with
 * Find a train. The card's drawing and wiring are e2e/trains.spec.js → "Next out, and the page as the timetable".
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { nextOut, countdownWords, NEXT_COUNT } from '../trains-next.js';
import { londonNow, serviceMinutes } from '../trains-change.js';
import { holidayOf } from '../trains-render-journey.js';
import { TIMETABLES, CHANGE_DATE, FURTHER_CHANGES_UNTIL, DEC_VALID_UNTIL } from '../trains-data.js';

const DATES = { change: CHANGE_DATE, festiveUntil: FURTHER_CHANGES_UNTIL, validUntil: DEC_VALID_UNTIL };
/** Next out at a UTC instant, read on London's clock as the page reads it. @param {string} iso @param {number} [count] */
const at = (iso, count) => nextOut(londonNow(new Date(iso)), { timetables: TIMETABLES, dates: DATES, count, holidayOf });
/** Is this train in that book's day? @param {'now'|'dec'} side @param {'SX'|'SO'|'SU'} kind @param {{dep: string, to: string}} t */
const inBook = (side, kind, t) => TIMETABLES[side][kind].dep.some((/** @type {any[]} */ r) => r[0] === t.dep && r[1] === t.to);

describe('Next out', () => {
    test('the next six, soonest first, none already gone', () => {
        const r = at('2026-12-14T17:31:00Z');
        assert.equal(r.trains.length, NEXT_COUNT);
        assert.equal(r.kind, 'SX');
        assert.ok(r.trains.every(t => t.inMinutes >= 0 && t.day === null));
        assert.deepEqual(r.trains.map(t => t.inMinutes), [...r.trains.map(t => t.inMinutes)].sort((a, b) => a - b));
        assert.equal(r.trains[0].inMinutes, serviceMinutes(r.trains[0].dep) - serviceMinutes('17:31'));
        assert.equal(at('2026-12-14T17:31:00Z', 12).trains.length, 12, 'Show six more');
    });

    // A train's date is what names it, with its time and end (an outside review, 14 Dec 2026): its words change at midnight
    // ("Tomorrow" → "Today") while it is the same train, and the card keyed an opened row by those words.
    test('a train keeps one date through midnight while its words change from Tomorrow to Today', () => {
        const before = at('2026-12-14T23:59:00Z', 12).trains.find(t => t.dep === '05:55');
        const after = at('2026-12-15T00:00:00Z', 12).trains.find(t => t.dep === '05:55');
        assert.deepEqual([before?.day, after?.day], ['Tomorrow', 'Today']);
        assert.equal(before?.date, '2026-12-15');
        assert.equal(after?.date, before?.date);
        assert.equal(at('2026-12-14T17:31:00Z').trains[0].date, '2026-12-14', 'today\'s trains carry today\'s date');
    });

    test('from the timetable that DATE runs on: the old books until 12 December, December’s from the 13th', () => {
        const before = at('2026-12-12T10:00:00Z'), after = at('2026-12-13T10:00:00Z');
        assert.ok(before.trains.every(t => inBook('now', 'SO', t)), 'Saturday 12th: the old Saturday book');
        assert.ok(after.trains.every(t => inBook('dec', 'SU', t)), 'Sunday 13th: December’s Sunday book');
        assert.equal(after.festive, true, 'and inside the weeks Chiltern’s further changes cover');
    });

    test('just after midnight it is still the evening before’s railway day', () => {
        // 01:00 on Sunday 20 December is Saturday night's railway day: Saturday's book, no train marked with a day.
        const r = at('2026-12-20T01:00:00Z');
        assert.equal(r.kind, 'SO');
        for (const t of r.trains.filter(x => x.day === null)) assert.ok(inBook('dec', 'SO', t), `${t.dep} is Saturday's`);
    });

    test('when the day’s trains run out, the list carries on into the morning, each marked with its day', () => {
        const r = at('2026-12-18T23:40:00Z');
        assert.equal(r.trains.length, NEXT_COUNT);
        const later = r.trains.filter(t => t.day !== null);
        assert.ok(later.length > 0, 'premise: Friday night runs out within six trains');
        assert.ok(later.every(t => t.day === 'Tomorrow'), JSON.stringify(later.map(t => t.day)));
        assert.ok(later.every(t => inBook('dec', 'SO', t)), 'and they are Saturday’s');
        // Asked after midnight, the morning is the CALENDAR's today.
        assert.ok(at('2026-12-19T01:30:00Z').trains.filter(t => t.day !== null).every(t => t.day === 'Today'));
    });

    test('Christmas: the list stops short of Christmas Day, and Christmas Day has none', () => {
        const eve = at('2026-12-24T23:30:00Z');
        assert.equal(eve.stoppedAt, 'Christmas Day');
        assert.ok(eve.trains.every(t => t.day === null), 'nothing from Christmas Day is offered');
        const day = at('2026-12-25T10:00:00Z');
        assert.equal(day.holiday, 'Christmas Day');
        assert.deepEqual(day.trains, []);
    });

    test('on the books’ last evening the list stops where they end, and says so', () => {
        // 15 May 2027 is the last day December's books cover; its evening runs out with no next day to carry on into.
        const eve = at('2027-05-15T22:30:00Z');
        assert.equal(eve.ended, false);
        assert.equal(eve.booksEnd, true);
        assert.ok(eve.trains.every(t => t.day === null), 'nothing from a day past the books');
        const late = at('2027-05-15T23:59:00Z');   // 00:59 London, still the 15th's railway day
        assert.equal(late.booksEnd, true);
        assert.equal(at('2026-12-14T17:31:00Z').booksEnd, false, 'an ordinary evening is not the end');
    });

    test('once both timetables have ended it offers nothing', () => {
        const r = at('2027-05-16T10:00:00Z');
        assert.equal(r.ended, true);
        assert.deepEqual(r.trains, []);
    });
});

describe('countdownWords', () => {
    test('as a colleague says it', () => {
        assert.equal(countdownWords(0), 'Now');
        assert.equal(countdownWords(-1), 'Now');
        assert.equal(countdownWords(4), 'in 4 min');
        assert.equal(countdownWords(59), 'in 59 min');
        assert.equal(countdownWords(60), 'in 1 h');
        assert.equal(countdownWords(65), 'in 1 h 05');
    });
});

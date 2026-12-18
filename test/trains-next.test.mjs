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
import { TIMETABLES, CHANGE_DATE, FURTHER_CHANGES_UNTIL, DEC_VALID_UNTIL } from '../trains-data.js';

const DATES = { change: CHANGE_DATE, festiveUntil: FURTHER_CHANGES_UNTIL, validUntil: DEC_VALID_UNTIL };
/** Next out at a UTC instant, read on London's clock as the page reads it. @param {string} iso @param {number} [count] */
const at = (iso, count) => nextOut(londonNow(new Date(iso)), { timetables: TIMETABLES, dates: DATES, count });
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
        // 00:02 on Sunday 20 December is Saturday night's railway day: Saturday's book, and its 00:10 is still to come —
        // listed unmarked, as tonight's. (At 01:00 no train of the night was left, so the loop below asserted nothing.)
        const r = at('2026-12-20T00:02:00Z');
        assert.equal(r.kind, 'SO');
        const tonight = r.trains.filter(x => x.day === null);
        assert.ok(tonight.length > 0, 'premise: a Saturday-night train is still to leave at 00:02');
        assert.equal(tonight[0].dep, '00:10');
        assert.equal(tonight[0].date, '2026-12-19', 'the railway day it runs on is Saturday’s');
        for (const t of tonight) assert.ok(inBook('dec', 'SO', t), `${t.dep} is Saturday's`);
        // …and the morning after it is Sunday's, marked "Today": asked after midnight, the calendar's today.
        assert.ok(r.trains.filter(x => x.day !== null).every(t => t.day === 'Today' && inBook('dec', 'SU', t)));
    });

    // A train leaving THIS minute is still on the board, as "Now" — not dropped a minute before it goes.
    test('a train leaving this very minute is listed, at no minutes', () => {
        const dep = at('2026-12-14T17:31:00Z').trains[0].dep;
        const r = at(`2026-12-14T${dep}:00Z`);
        assert.deepEqual([r.trains[0].dep, r.trains[0].inMinutes, countdownWords(r.trains[0].inMinutes)], [dep, 0, 'Now']);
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
        // "Stopped where the books end" is a LATER day's note; today past them is `ended`, said once.
        assert.equal(r.booksEnd, false);
    });

    // TODAY'S HOLIDAY STILL LISTS ITS ORDINARY TRAINS (v29.30): the books do not hold a bank holiday's own trains, and the
    // card shows the ordinary day's under the page's note rather than nothing — `holiday` names the day for that note.
    test('on a holiday the books do not cover, today’s ordinary trains are still listed, and the holiday is named', () => {
        for (const [iso, name] of [['2026-12-26T10:00:00Z', 'Boxing Day'], ['2026-12-28T10:00:00Z', 'the Christmas bank holiday'], ['2027-01-01T10:00:00Z', 'New Year’s Day']]) {
            const r = at(iso);
            assert.equal(r.trains.length, NEXT_COUNT, `${iso}: the ordinary day's trains`);
            assert.ok(r.trains.every(t => t.day === null), `${iso}: all of today's`);
            assert.equal(r.holiday, name);
            assert.equal(r.stoppedAt, null, `${iso}: today is never "stopped short of"`);
        }
    });

    // THE SHARED DECISION, PER TRAIN (outside reviews of v29.64 and v29.65, 17 Dec 2026): a train's time is a reference
    // where the railway day it is filed under, or the date it leaves on, is a holiday (`referenceOf`, trains-service-day.js)
    // — so the same 00:01 to Oxford is "Usual" at 23:59 on New Year's Eve and at 00:00 on New Year's Day alike.
    test('each train carries its own reference: the same 00:01 either side of midnight, and nothing on an ordinary night', () => {
        const oxford = (/** @type {string} */ iso) => at(iso, 12).trains.find(t => t.dep === '00:01' && t.date === '2026-12-31');
        for (const iso of ['2026-12-31T23:59:00Z', '2027-01-01T00:00:00Z']) {
            const t = oxford(iso);
            assert.ok(t, `premise: the 00:01 is listed at ${iso}`);
            assert.equal(t.reference, 'New Year’s Day', iso);
            assert.equal(t.filed, null, `${iso}: filed under New Year's Eve`);
        }
        const before = at('2026-12-31T23:50:00Z', 6).trains;
        assert.equal(before[0].dep, '23:57'); assert.equal(before[0].reference, null, 'New Year\'s Eve\'s own 23:57 counts down');
        assert.ok(at('2026-12-16T00:10:00Z', 6).trains.every(t => t.reference === null), 'an ordinary night');
        // After a holiday's last train, the morning's are the next day's own: Saturday, nothing a reference.
        const after = at('2027-01-02T00:11:00Z', 6).trains;
        assert.ok(after.length > 0 && after.every(t => t.reference === null && t.kind === 'SO' && t.filed === null), JSON.stringify(after.map(t => [t.dep, t.kind, t.reference])));
        // Boxing Day's own trains are filed under it.
        const boxing = at('2026-12-26T13:00:00Z', 1).trains[0];
        assert.deepEqual([boxing.reference, boxing.filed, boxing.kind], ['Boxing Day', 'Boxing Day', 'SO']);
    });

    test('stoppedToday: the holiday the list stops at is already the calendar day', () => {
        for (const [iso, stoppedToday] of [['2027-01-01T00:00:00Z', true], ['2026-12-31T23:50:00Z', false], ['2026-12-28T00:00:00Z', true]]) {
            assert.equal(at(/** @type {string} */ (iso), 6).stoppedToday, stoppedToday, /** @type {string} */ (iso));
        }
    });

    // The Christmas note is TODAY's: a train removed from tomorrow's list (Christmas Eve's after-midnight trains, read on
    // the 23rd as the list rolls on) is not a train missing from today's.
    test('the Christmas flag is today’s alone: the 23rd rolling into Christmas Eve is not flagged', () => {
        const r = at('2026-12-23T23:30:00Z');
        assert.ok(r.trains.some(t => t.day !== null), 'premise: the 23rd’s list rolls on into Christmas Eve');
        assert.equal(r.christmas, false);
        assert.equal(at('2026-12-24T23:30:00Z').christmas, true, 'Christmas Eve’s own after-midnight trains are');
    });
});

// THAT DATE'S TRAINS ONLY (the header): a Monday never lists a Tuesday-to-Thursday train, and a Tuesday never a
// Mondays-and-Fridays one. December's books carry no day codes, so a hand-made timetable carries them here.
describe('Next out on a weekday with trains that run only on some weekdays', () => {
    const day = (/** @type {any[]} */ rows) => ({ dep: rows, arr: [] });
    const sx = [['17:40', 'OXF', '', 'MFX', ''], ['17:45', 'OXF', '', 'MFO', ''], ['17:50', 'OXF', '', '', '']];
    const book = { SX: day(sx), SO: day([]), SU: day([]) };
    const timetables = { now: book, dec: book };
    test('Monday lists the Mondays-and-Fridays train and not the Tuesday-to-Thursday one; Tuesday the other way round', () => {
        const r = nextOut(londonNow(new Date('2026-12-14T17:30:00Z')), { timetables, dates: DATES, count: 5 });
        assert.deepEqual(r.trains.map(t => `${t.day ?? 'Mon'} ${t.dep}`), ['Mon 17:45', 'Mon 17:50', 'Tomorrow 17:40', 'Tomorrow 17:50', 'Wed 16 Dec 17:40']);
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

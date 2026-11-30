// @ts-check
// @lane hygiene
/**
 * team-overlap.test.mjs — "Who's on with me?" (team-overlap.js): which colleagues' duties overlap a
 * member's shift, for how long, and in what order. Pure arithmetic, so every rule in the module's header
 * is pinned at its boundary here: the midnight crossing, the previous day's overnight, the member's own
 * overnight meeting tomorrow's earlies, touching ends, and the order. Part of test:hygiene.
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { shiftSpan, workedTimes, clockAt, whoIsOnWith, togetherWords, DAY_MINUTES } from '../team-overlap.js';
import { readFileSync } from 'node:fs';
import { resolveEffectiveShift, hoursSlotTime } from '../override-utils.js';

describe('shiftSpan: a shift as minutes from its own midnight', () => {
    test('an ordinary day shift', () => {
        assert.deepEqual(shiftSpan('06:00-15:00'), { start: 360, end: 900 });
    });
    test('rule 1: a shift whose end is before its start runs into the next day', () => {
        assert.deepEqual(shiftSpan('22:00-06:00'), { start: 1320, end: DAY_MINUTES + 360 });
    });
    test('an end equal to the start is a full day, not nothing', () => {
        assert.deepEqual(shiftSpan('06:00-06:00'), { start: 360, end: DAY_MINUTES + 360 });
    });
    test('a one-digit hour reads as the shift time it is', () => {
        assert.deepEqual(shiftSpan('6:30-14:00'), { start: 390, end: 840 });
    });
    test('anything that is not a shift time is null', () => {
        for (const v of ['RD', 'AL', 'SICK', '', null, undefined, 'TRG 09:00-17:00', '25:00-26:00']) {
            assert.equal(shiftSpan(/** @type {any} */ (v)), null, String(v));
        }
    });
});

describe('workedTimes: the times of a resolved day, or none', () => {
    test('a timed shift is its own times', () => {
        assert.equal(workedTimes({ shift: '14:00-22:30' }), '14:00-22:30');
    });
    test('Rest Day Working takes the recorded time, and without one has no times', () => {
        assert.equal(workedTimes({ shift: 'RDW', rdwTime: '07:00-15:00' }), '07:00-15:00');
        assert.equal(workedTimes({ shift: 'RDW', rdwTime: '' }), null);
    });
    // Through the REAL ladder: `workedTimes` is handed `resolveEffectiveShift`'s answer, never a bare value.
    const other = (/** @type {string} */ value, /** @type {string} */ base) =>
        resolveEffectiveShift({ type: 'other', value }, base, false, false);
    test('an Other day counts with the time it carries', () => {
        assert.equal(workedTimes(other('TRG 09:00-17:00', '06:00-14:00')), '09:00-17:00');
        assert.equal(workedTimes(other('TRG RDW 09:00-17:00', 'RD')), '09:00-17:00');
    });
    test('rule 6: an Other day with no time of its own on a working day is on the BASE shift\'s times', () => {
        assert.equal(workedTimes(other('TRG', '06:00-14:00')), '06:00-14:00');
        assert.equal(workedTimes(other('IND', '14:00-22:00')), '14:00-22:00');
    });
    test('rule 6: the times are the hours slot the Calendar cell prints, for every kind of day', () => {
        const cases = [
            ['shift', '07:00-15:00', 'RD', '07:00-15:00'], ['rdw', '08:00-16:00', 'RD', '08:00-16:00'],
            ['rdw', 'RDW', 'RD', 'RDW'], ['other', 'TRG', '06:00-14:00', '06:00-14:00'], ['other', 'TRG', 'RD', 'RDW'],
            ['other', 'MEET', '06:00-14:00', ''], ['other', 'ASSESS 10:00-12:00', '06:00-14:00', '10:00-12:00'],
        ];
        for (const [type, value, base, slot] of cases) {
            const day = resolveEffectiveShift({ type, value }, base, false, false);
            assert.equal(hoursSlotTime(day.shift, day.rdwTime), slot, `the hours slot for ${type} ${value} on ${base}`);
            assert.equal(workedTimes(day), shiftSpan(slot) ? slot : null, `${type} ${value} on ${base}`);
        }
    });
    test('rule 6: the Calendar cell reads its hours slot through the same rule — no second copy', () => {
        // calendar-renderer.js loads the Firebase SDK, so it is read rather than imported here.
        const src = readFileSync(new URL('../calendar-renderer.js', import.meta.url), 'utf8');
        const body = src.slice(src.indexOf('export function dayCellParts'), src.indexOf('export function dayCellName'));
        assert.match(body, /const displayTime = hoursSlotTime\(shift, rdwTime\);/, 'dayCellParts no longer reads hoursSlotTime');
        assert.match(src, /const timesWorked = workedTimes\(\{ shift, rdwTime \}\);/, 'the day panel\'s times are not the ladder\'s');
    });
    test('rule 7: an Other day whose times are unknown has none — a rest-day one, a Meeting on a working day', () => {
        assert.equal(workedTimes(other('TRG', 'RD')), null, 'a rest-day Training day has no times of its own');
        assert.equal(workedTimes(other('MEET', '06:00-14:00')), null, 'a Meeting does not take the base shift\'s time');
    });
    test('rest, spare, leave and an absence are never worked', () => {
        for (const shift of ['RD', 'OFF', 'SPARE', 'AL', 'SICK']) assert.equal(workedTimes({ shift }), null, shift);
    });
});

describe('the clock text', () => {
    test('clockAt wraps past midnight onto the 24-hour clock', () => {
        assert.equal(clockAt(0), '00:00');
        assert.equal(clockAt(DAY_MINUTES + 75), '01:15');
        assert.equal(clockAt(-60), '23:00');
    });
});

describe('whoIsOnWith', () => {
    test('the owner\'s own example: 14:00–22:30 with 06:00–15:00 is together 14:00–15:00', () => {
        const { together, timesUnknown } = whoIsOnWith('14:00-22:30', [{ key: 'A', day: '06:00-15:00', worksDay: true }]);
        assert.equal(together.length, 1);
        assert.deepEqual(together[0].spans.map(s => [s.day, s.from, s.to]), [[0, '14:00', '15:00']]);
        assert.equal(together[0].minutes, 60);
        assert.deepEqual(timesUnknown, []);
    });

    test('rule 4: touching ends are NOT together, and the colleague is in no list (the grid shows them)', () => {
        const { together, timesUnknown } = whoIsOnWith('14:00-22:00', [{ key: 'A', day: '06:00-14:00', worksDay: true }]);
        assert.deepEqual(together, []);
        assert.deepEqual(timesUnknown, []);
    });

    test('no overlap at all: never together, and not "times not recorded" either — their times are known', () => {
        const { together, timesUnknown } = whoIsOnWith('06:00-12:00', [{ key: 'A', day: '15:00-23:00', worksDay: true }]);
        assert.deepEqual(together, []);
        assert.deepEqual(timesUnknown, []);
    });

    test('somebody not working that day is in neither list', () => {
        const { together, timesUnknown } = whoIsOnWith('06:00-12:00', [{ key: 'A', worksDay: false }]);
        assert.deepEqual(together, []);
        assert.deepEqual(timesUnknown, []);
    });

    test('rule 2: a colleague\'s overnight from the DAY BEFORE overlaps this morning, attributed to that day', () => {
        const { together, timesUnknown } = whoIsOnWith('05:00-13:00', [{ key: 'N', prev: '22:00-06:00', worksDay: false }]);
        assert.equal(together.length, 1, 'the previous night\'s shift was not read');
        assert.deepEqual(together[0].spans.map(s => [s.day, s.time, s.from, s.to]), [[-1, '22:00-06:00', '05:00', '06:00']]);
        assert.deepEqual(timesUnknown, []);
    });

    test('rule 2 needs the midnight crossing: yesterday\'s day shift never overlaps today', () => {
        const { together } = whoIsOnWith('05:00-13:00', [{ key: 'D', prev: '04:00-12:00' }]);
        assert.deepEqual(together, []);
    });

    test('rule 1: the member\'s own midnight crossing overlaps a colleague\'s late finish on the same day', () => {
        const { together } = whoIsOnWith('21:00-05:00', [{ key: 'L', day: '15:00-23:00', worksDay: true }]);
        assert.deepEqual(together[0].spans.map(s => [s.day, s.from, s.to]), [[0, '21:00', '23:00']]);
    });

    test('rule 1: two overnights overlap across midnight, and the stretch reads on the clock', () => {
        const { together } = whoIsOnWith('22:00-06:00', [{ key: 'X', day: '23:00-07:00', worksDay: true }]);
        assert.deepEqual(together[0].spans.map(s => [s.from, s.to]), [['23:00', '06:00']]);
        assert.equal(together[0].minutes, 7 * 60);
    });

    test('rule 3: the member\'s own overnight meets the NEXT day\'s early, attributed to that day', () => {
        const { together, timesUnknown } = whoIsOnWith('21:00-05:00', [{ key: 'E', next: '04:00-12:00', worksDay: false }]);
        assert.equal(together.length, 1, 'the next day\'s early was not read');
        assert.deepEqual(together[0].spans.map(s => [s.day, s.from, s.to]), [[1, '04:00', '05:00']]);
        assert.deepEqual(timesUnknown, []);
    });

    test('rule 3 needs the midnight crossing: tomorrow\'s early never meets a shift that ends today', () => {
        const { together } = whoIsOnWith('14:00-22:00', [{ key: 'E', next: '04:00-12:00' }]);
        assert.deepEqual(together, []);
    });

    test('two stretches with one colleague are both listed, earliest first, and their minutes add', () => {
        const { together } = whoIsOnWith('05:00-23:00', [{ key: 'B', prev: '22:00-06:00', day: '20:00-04:00', worksDay: true }]);
        assert.deepEqual(together[0].spans.map(s => [s.day, s.from, s.to]), [[-1, '05:00', '06:00'], [0, '20:00', '23:00']]);
        assert.equal(together[0].minutes, 4 * 60);
    });

    test('rule 5: in order of the colleague\'s start, a tie to whoever finishes first, then the order given', () => {
        const { together } = whoIsOnWith('14:00-22:30', [
            { key: 'late',       day: '20:30-23:00', worksDay: true },   // starts 20:30
            { key: 'long',       day: '13:00-21:00', worksDay: true },   // starts 13:00
            { key: 'early',      day: '06:00-15:00', worksDay: true },   // starts 06:00
            { key: 'mid',        day: '12:00-16:00', worksDay: true },   // starts 12:00, ends 16:00
            { key: 'mid-same',   day: '12:00-16:00', worksDay: true },   // the same shift — after 'mid', as given
            { key: 'mid-short',  day: '12:00-15:00', worksDay: true },   // starts 12:00, finishes first
        ]);
        assert.deepEqual(together.map(t => t.key), ['early', 'mid-short', 'mid', 'mid-same', 'long', 'late']);
    });

    test('rule 5: yesterday\'s overnight starts before midnight, so it comes before today\'s earliest', () => {
        const { together } = whoIsOnWith('05:00-13:00', [
            { key: 'today',     day: '04:00-12:00', worksDay: true },
            { key: 'overnight', prev: '22:00-06:00' },
        ]);
        assert.deepEqual(together.map(t => t.key), ['overnight', 'today']);
        assert.equal(together[0].spans[0].starts, 22 * 60 - DAY_MINUTES);
    });

    test('rule 7: working with no times recorded is its own group, never "not at the same time"', () => {
        const { together, timesUnknown } = whoIsOnWith('07:00-15:00', [
            { key: 'rdw', day: null, worksDay: true },                       // Rest Day Working, no time
            { key: 'apart', day: '15:00-23:00', worksDay: true },            // known times, apart: in no list
        ]);
        assert.deepEqual(together, []);
        assert.deepEqual(timesUnknown, ['rdw']);
    });

    test('a member with no shift times has nobody on with them', () => {
        assert.deepEqual(whoIsOnWith('RD', [{ key: 'A', day: '06:00-15:00', worksDay: true }]), { together: [], timesUnknown: [], mayOverlap: [] });
    });

    // RULE 8 (review, 30 Nov 2026): a colleague RESTING today who worked the night before with no times recorded
    // was never considered, so an early member could be told "Nobody on at the same time" beside somebody who may
    // still be on from last night. Untimed work on a NEIGHBOURING day that could reach the member's shift is a
    // possible overlap: named apart, so the card's line says only what is known.
    test('rule 8: yesterday’s untimed work may still be on this morning; tomorrow’s may meet an overnight', () => {
        const morning = whoIsOnWith('05:00-13:00', [
            { key: 'night-untimed', prev: null, worksPrev: true, worksDay: false },
            { key: 'resting', prev: null, worksPrev: false, worksDay: false },
        ]);
        assert.deepEqual(morning.together, []);
        assert.deepEqual(morning.timesUnknown, [], 'not working TODAY, so not "also working"');
        assert.deepEqual(morning.mayOverlap, ['night-untimed']);
        const overnight = whoIsOnWith('21:00-05:00', [{ key: 'tomorrow-untimed', next: null, worksNext: true }]);
        assert.deepEqual(overnight.mayOverlap, ['tomorrow-untimed']);
    });

    test('rule 8 needs a reach: an afternoon is past any duty begun yesterday, and a day shift never meets tomorrow', () => {
        // A working day is never planned past 12 hours, so a duty begun yesterday is over by noon.
        assert.deepEqual(whoIsOnWith('14:00-22:00', [{ key: 'N', worksPrev: true, worksNext: true }]).mayOverlap, []);
        assert.deepEqual(whoIsOnWith('11:59-20:00', [{ key: 'N', worksPrev: true }]).mayOverlap, ['N'], 'just before noon');
        assert.deepEqual(whoIsOnWith('12:00-20:00', [{ key: 'N', worksPrev: true }]).mayOverlap, [], 'from noon');
        // Known overlap or known unknown hours today wins: never in two groups.
        const both = whoIsOnWith('05:00-13:00', [{ key: 'T', day: '06:00-14:00', worksDay: true, worksPrev: true },
            { key: 'U', day: null, worksDay: true, worksPrev: true }]);
        assert.deepEqual([both.together.map(t => t.key), both.timesUnknown, both.mayOverlap], [['T'], ['U'], []]);
        // Yesterday's TIMED work is answered by its times (rule 2), never "may overlap".
        assert.deepEqual(whoIsOnWith('05:00-13:00', [{ key: 'D', prev: '04:00-12:00', worksPrev: true }]).mayOverlap, []);
    });
});

describe('togetherWords: the stretch together, said against the member\'s own shift', () => {
    const say = (/** @type {string} */ mine, /** @type {any} */ c) => togetherWords(mine, whoIsOnWith(mine, [{ key: 'x', worksDay: true, ...c }]).together[0].spans[0]);
    test('the whole of the member\'s shift', () => {
        assert.equal(say('14:45-23:55', { day: '14:45-23:55' }), 'whole shift');
        assert.equal(say('14:45-23:55', { day: '14:00-23:59' }), 'whole shift');
    });
    test('a colleague who leaves first, and one who arrives later', () => {
        assert.equal(say('14:00-22:30', { day: '06:00-15:00' }), 'until 15:00');
        assert.equal(say('14:00-22:30', { day: '20:30-06:00' }), 'from 20:30');
    });
    test('a stretch inside the member\'s shift is the stretch itself', () => {
        assert.equal(say('14:00-23:55', { day: '15:00-23:00' }), '15:00–23:00');
    });
    test('across midnight: yesterday\'s overnight leaves at 06:00, tomorrow\'s early arrives at 04:00', () => {
        assert.equal(say('05:00-13:00', { prev: '22:00-06:00' }), 'until 06:00');
        assert.equal(say('21:00-05:00', { next: '04:00-12:00' }), 'from 04:00');
    });
});

// @lane hygiene
// What a move onto a new line does to booked leave, and what puts it right (al-line-move.js).
// Every person here is invented; the lines are the main link's own, found by the shape a test needs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lineMoveFor, nextLineMove, withoutMove } from '../al-line-move.js';
import { CONFIG, getBaseShift } from '../roster-data.js';
import { formatISO, isSunday, parseISODate } from '../date-format.js';
import { isRestShift } from '../override-utils.js';
import { consumesEntitlement } from '../al-entitlement.js';

const NAME = 'Z. Invented', TODAY = '2027-01-04', FROM = new Date(2027, 1, 7);   // a Sunday
const WEEKS = CONFIG.MAIN_ROSTER_WEEKS;
const mover = (was, now, from = FROM) => ({ name: NAME, role: 'CEA', rosterType: 'main', currentWeek: was,
    rosterChanges: [{ from, rosterType: 'main', currentWeek: now }] });
const leave = (date, more = {}) => ({ id: `${NAME}_${date}`, memberName: NAME, date, type: 'annual_leave', value: 'AL', source: 'manual', ...more });
const add = (iso, n) => { const d = parseISODate(iso); return formatISO(new Date(d.getFullYear(), d.getMonth(), d.getDate() + n)); };
const days = (start, n) => Array.from({ length: n }, (_, i) => add(start, i));
const works = (m, d) => !isSunday(d) && !isRestShift(getBaseShift(m, parseISODate(d)));
const run = (member, records) => lineMoveFor({ member, change: member.rosterChanges.at(-1), records, todayStr: TODAY });

/** The first pair of lines and Monday where `fits(old, now)` is true. */
function find(fits) {
    for (let was = 1; was <= WEEKS; was++) for (let now = 1; now <= WEEKS; now++) {
        const m = mover(was, now), o = withoutMove(m, m.rosterChanges[0]);
        for (let w = 0; w < 4; w++) {
            const mon = add('2027-02-08', 7 * w), shape = who => days(mon, 6).map(d => works(who, d) ? 'W' : '-').join('');
            if (fits(shape(o), shape(m), m, mon)) return { m, o, mon };
        }
    }
    throw new Error('premise: no line of that shape');
}

test('a booked day that becomes rest comes back, and a rest day inside the holiday that now works is added', () => {
    // Worked Monday and Friday with rest between on the old line; on the new, one of the booked days is rest.
    const { m, o, mon } = find((a, b) => /^W.*-.*W/.test(a) && [...a].some((c, i) => c === 'W' && b[i] === '-')
        && [...a].some((c, i) => c === '-' && b[i] === 'W' && i > 0 && i < a.lastIndexOf('W')));
    const booked = days(mon, 6).filter(d => works(o, d));
    const move = run(m, booked.map(d => leave(d)));
    assert.deepEqual(move.back, booked.filter(d => !works(m, d)));
    const inside = days(mon, 6).filter(d => d > booked[0] && d < booked.at(-1) && !booked.includes(d));
    assert.deepEqual(move.add.map(a => a.date), inside.filter(d => works(m, d)));
    assert.ok(move.back.length && move.add.length, 'premise: both happen here');
    const [y] = move.years;
    assert.equal(y.year, 2027);
    assert.equal(y.after - y.before, move.back.length - move.add.length, 'each day back is one more left, each added one fewer');
});

test('the rest days just outside a holiday that now work are named, never added', () => {
    const { m, o, mon } = find((a, b) => a.endsWith('W-') && b[5] === 'W');
    const booked = days(mon, 5).filter(d => works(o, d)), sat = add(mon, 5);
    const move = run(m, booked.map(d => leave(d)));
    assert.ok(move.beside.includes(sat));
    assert.ok(!move.add.some(a => a.date === sat));
});

test('leave marked as a swapped working day comes back when the new line rests there, and is listed as marked', () => {
    const { m, mon } = find((a, b) => a[2] === '-' && b[2] === '-');
    const wed = add(mon, 2);
    const move = run(m, [leave(wed, { replacedType: 'shift' })]);
    assert.deepEqual([move.back, move.marked], [[wed], [wed]]);
    assert.equal(move.years[0].after - move.years[0].before, 1);
    // The same day unmarked was free before the move and still is: nothing changed, so nothing is said.
    assert.deepEqual(run(m, [leave(wed)]).back, []);
});

test('a day inside the holiday that holds another record is named and left alone', () => {
    const { m, o, mon } = find((a, b) => a.startsWith('W-') && b[1] === 'W' && a.slice(2).includes('W'));
    const booked = days(mon, 6).filter(d => works(o, d)), tue = add(mon, 1);
    for (const type of ['rdw', 'correction', 'sick']) {
        const move = run(m, [...booked.map(d => leave(d)), { id: 'x', memberName: NAME, date: tue, type, value: type === 'rdw' ? '07:00-15:00' : type === 'sick' ? 'SICK' : 'RD', source: 'manual' }]);
        assert.ok(move.held.includes(tue), type);
        assert.ok(!move.add.some(a => a.date === tue), type);
    }
});

test('a holiday that starts before the move is joined up, and only its days from the move on are touched', () => {
    let seen = 0;
    for (let was = 1; was <= WEEKS; was++) for (let now = 1; now <= WEEKS; now++) {
        const m = mover(was, now), o = withoutMove(m, m.rosterChanges[0]);
        const booked = days('2027-02-01', 13).filter(d => works(o, d));
        if (!booked.length) continue;
        const move = run(m, booked.map(d => leave(d)));
        for (const d of [...move.add.map(a => a.date), ...move.back, ...move.beside]) assert.ok(d >= move.from, d);
        if (move.add.length && move.holidays[0].start < move.from) seen++;
    }
    assert.ok(seen, 'premise: some holiday crosses the start');
});

test('every line to every line: afterwards no holiday has a hole, no leave sits on new rest, and a second look finds nothing', () => {
    let moved = 0;
    for (let was = 1; was <= WEEKS; was++) for (let now = 1; now <= WEEKS; now++) {
        const m = mover(was, now), o = withoutMove(m, m.rosterChanges[0]);
        const booked = [...days('2027-02-15', 13), ...days('2027-06-07', 5)].filter(d => works(o, d));
        const before = booked.map(d => leave(d));
        const move = run(m, before);
        const after = [...before.filter(r => !move.back.includes(r.date)), ...move.add.map(a => leave(a.date))];
        const on = new Set(after.map(r => r.date));
        for (const h of move.holidays) for (let d = h.start; d <= h.end; d = add(d, 1)) if (works(m, d)) assert.ok(on.has(d), `${was}→${now} ${d}: a shift inside the holiday`);
        for (const d of on) assert.ok(works(m, d), `${was}→${now} ${d}: leave left on a rest day`);
        const again = run(m, after);
        assert.deepEqual([again.add, again.back], [[], []], `${was}→${now}: a second look`);
        const costs = after.filter(r => consumesEntitlement(m, r.date, new Map(after.map(x => [x.date, x])))).length;
        const y = move.years.find(x => x.year === 2027);
        assert.equal(y.after - y.before, before.filter(r => consumesEntitlement(o, r.date, new Map(before.map(x => [x.date, x])))).length - costs, `${was}→${now}: the allowance`);
        if (move.add.length || move.back.length) moved++;
    }
    assert.ok(moved > WEEKS, 'premise: most moves change something');
});

test('a January day added inside a holiday paid from last year is paid from last year too', () => {
    const from = new Date(2027, 0, 17);
    let seen = 0;
    for (let was = 1; was <= WEEKS; was++) for (let now = 1; now <= WEEKS; now++) {
        const m = mover(was, now, from), o = withoutMove(m, m.rosterChanges[0]);
        const booked = days('2027-01-18', 6).filter(d => works(o, d));
        const last = run(m, booked.map(d => leave(d, { leaveYear: 2026 }))), own = run(m, booked.map(d => leave(d)));
        for (const a of last.add) { assert.equal(a.leaveYear, 2026); seen++; }
        for (const a of own.add) assert.equal(a.leaveYear, null);
    }
    assert.ok(seen, 'premise: some day is added');
});

test('a swapped day of the old line, before the move, is never taken back', () => {
    let seen = 0;
    for (let was = 1; was <= WEEKS; was++) for (let now = 1; now <= WEEKS; now++) {
        const m = mover(was, now), o = withoutMove(m, m.rosterChanges[0]);
        const span = days('2027-02-01', 13), swapped = span.filter(d => d < '2027-02-07' && !isSunday(d) && !works(o, d));
        const move = run(m, span.filter(d => !isSunday(d)).map(d => leave(d, swapped.includes(d) ? { replacedType: 'shift' } : {})));
        for (const d of swapped) { assert.ok(!move.back.includes(d) && !move.marked.includes(d), `${was}→${now} ${d}`); seen++; }
    }
    assert.ok(seen, 'premise: some last week holds a swapped rest day');
});

test('a rest day recorded over a working day joins the two halves of a holiday', () => {
    const { m, mon } = find((a, b) => a.startsWith('WWW') && b[1] === 'W');
    const rest = { id: 'c', memberName: NAME, date: add(mon, 1), type: 'correction', value: 'RD', source: 'manual' };
    const move = run(m, [leave(mon), rest, leave(add(mon, 2))]);
    assert.deepEqual(move.held, [rest.date]);
});

test('25 and 26 December are neither added nor taken back', () => {
    const from = new Date(2027, 11, 5);
    for (let now = 1; now <= WEEKS; now++) {
        const m = mover(1, now, from), move = run(m, days('2027-12-20', 11).filter(d => !isSunday(d)).map(d => leave(d)));
        for (const d of [...move.back, ...move.add.map(a => a.date), ...move.beside]) assert.ok(!/12-2[56]$/.test(d), d);
    }
});

test('the next move is the nearest one still ahead, today included; a person with none has none', () => {
    const c = d => ({ from: parseISODate(d), rosterType: 'main', currentWeek: 1 });
    const m = { ...mover(1, 2), rosterChanges: [c('2026-03-01'), c('2027-05-02'), c('2027-02-07')] };
    assert.equal(formatISO(nextLineMove(m, TODAY).from), '2027-02-07');
    assert.equal(formatISO(nextLineMove(m, '2027-02-07').from), '2027-02-07');
    assert.equal(nextLineMove(m, '2027-05-03'), null);
    assert.equal(nextLineMove({ name: NAME }, TODAY), null);
    assert.deepEqual(m.rosterChanges.map(x => formatISO(x.from)), ['2026-03-01', '2027-05-02', '2027-02-07'], 'the member table is not re-ordered');
});

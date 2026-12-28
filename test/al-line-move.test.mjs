// @lane hygiene
// What a move onto a new line does to booked leave, and what puts it right (al-line-move.js).
// Every person here is invented; the lines are the main link's own, found by the shape a test needs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lineMoveFor, lineMovesToCheck, withoutMove } from '../al-line-move.js';
import { CONFIG, getBaseShift } from '../roster-data.js';
import { formatISO, isSunday, parseISODate } from '../date-format.js';
import { isRestShift } from '../override-utils.js';
import { alPosition, consumesEntitlement } from '../al-entitlement.js';
import { isChristmasLeaveDay } from '../christmas-leave.js';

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

test('a booked day that becomes rest has its leave taken off, and a rest day inside the holiday that now works is added', () => {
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
    // …unless something is already saved on it: a Rest Day Working they agreed to is not a day to ask about.
    const rdw = { id: 'x', memberName: NAME, date: sat, type: 'rdw', value: '07:00-15:00', source: 'manual' };
    assert.ok(!run(m, [...booked.map(d => leave(d)), rdw]).beside.includes(sat));
});

test('leave marked as a swapped working day comes back when the new line rests there, and is listed as marked', () => {
    const { m, mon } = find((a, b) => a[2] === '-' && b[2] === '-');
    const wed = add(mon, 2);
    const move = run(m, [leave(wed, { replacedType: 'shift' })]);
    assert.deepEqual([move.back, move.marked], [[wed], [wed]]);
    assert.equal(move.years[0].after - move.years[0].before, 1);
    // Unless the admin keeps it: a swap agreed since the move looks the same. It is still named, and still costs its day.
    const kept = lineMoveFor({ member: m, change: m.rosterChanges[0], records: [leave(wed, { replacedType: 'shift' })], todayStr: TODAY, keep: new Set([wed]) });
    assert.deepEqual([kept.back, kept.marked, kept.years[0].after - kept.years[0].before], [[], [wed], 0]);
    assert.deepEqual(kept.holidays.map(h => h.marked), [[wed]]);
    // The same day unmarked was free before the move and still is: nothing changed, so nothing is said.
    assert.deepEqual(run(m, [leave(wed)]).back, []);
});

test('leave the old line never charged and the new one does is NAMED with the allowance either side, and nothing is changed', () => {
    const { m, o, mon } = find((a, b) => a[2] === '-' && b[2] === 'W');
    const wed = add(mon, 2), both = days(add(mon, -21), 60).filter(d => works(o, d) && works(m, d));
    const move = run(m, [leave('2026-12-01'), leave(both[0]), leave(wed), leave(both.at(-1))]);   // a holiday either side: the day is still named once
    assert.deepEqual([move.costs, move.holidays.map(h => h.costs), move.add, move.back, move.marked, move.left], [[wed], [[wed]], [], [], [], []]);
    assert.deepEqual(move.years.map(y => [y.year, y.after - y.before]), [[2027, -1]]);
    // A day this card added is on the old line's rest day too: it was named when it was added, and what it costs has been said.
    const after = lineMoveFor({ member: m, change: m.rosterChanges[0], records: [leave(wed)], todayStr: TODAY, added: new Set([wed]) });
    assert.deepEqual([after.costs, after.years[0].after - after.years[0].before], [[], 0]);
    // Leave over Rest Day Working is free on every line, and a day already gone is nobody's to mention.
    assert.deepEqual(run(m, [leave(wed, { replacedType: 'rdw' })]).costs, []);
    assert.deepEqual(lineMoveFor({ member: m, change: m.rosterChanges[0], records: [leave(wed)], todayStr: add(wed, 1) }).costs, []);
});

test('every line to every line, leave on every day of a fortnight: the allowance never falls with no day named', () => {
    let spare = 0, fell = 0;
    for (let was = 1; was <= WEEKS; was++) for (let now = 1; now <= WEEKS; now++) {
        const m = mover(was, now), o = withoutMove(m, m.rosterChanges[0]), booked = days('2027-02-15', 13).filter(d => !isSunday(d));
        const move = run(m, booked.map(d => leave(d)));
        const y = move.years.find(x => x.year === 2027);
        if (y.after >= y.before) continue;
        fell++;
        assert.ok(move.costs.length >= y.before - y.after, `${was}→${now}: ${y.before} to ${y.after}, naming ${move.costs}`);
        if (move.costs.some(d => works(o, d))) spare++;   // past a Spare week's four on the old line, not a rest day
    }
    assert.ok(fell && spare, 'premise: a rest day that now works, and a Spare week that is no longer one');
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

test('checked after the start day, only the days from today on are touched', () => {
    const { m, o, mon } = find((a, b) => a.startsWith('W') && a[5] === 'W' && /^-W.*-/.test(b.slice(0, 2) + b.slice(3)) && a[1] === '-' && b[1] === 'W');
    const records = days(mon, 6).filter(d => works(o, d)).map(d => leave(d));
    const ahead = run(m, records);
    assert.ok(ahead.back.includes(mon) && ahead.add.some(a => a.date === add(mon, 1)), 'premise: both of the first two days change');
    const late = lineMoveFor({ member: m, change: m.rosterChanges[0], records, todayStr: add(mon, 2) });
    assert.deepEqual(late.back, ahead.back.filter(d => d >= add(mon, 2)));
    assert.deepEqual(late.add, ahead.add.filter(a => a.date >= add(mon, 2)));
});

test('a day already given back is still part of its holiday, so the holiday stays one and its neighbours are still named', () => {
    const { m, o, mon } = find((a, b) => a.startsWith('WWWWW-') && b[2] === '-' && b[5] === 'W');
    const booked = days(mon, 5), wed = add(mon, 2), sat = add(mon, 5);
    assert.ok(booked.every(d => works(o, d)), 'premise');
    const before = run(m, booked.map(d => leave(d)));
    assert.ok(before.back.includes(wed) && before.beside.includes(sat), 'premise: Wednesday comes back, Saturday beside it is named');
    const records = booked.filter(d => !before.back.includes(d)).map(d => leave(d));
    assert.ok(records.length, 'premise: some of it stays leave');
    const read = gaveBack => lineMoveFor({ member: m, change: m.rosterChanges[0], records, todayStr: TODAY, gaveBack });
    const after = read(new Set(before.back));
    assert.deepEqual([after.holidays.map(h => [h.start, h.end]), after.back, after.beside], [[[mon, add(mon, 4)]], [], before.beside]);
    assert.notDeepEqual(read(new Set()).holidays.map(h => [h.start, h.end]), [[mon, add(mon, 4)]], 'without it, the holiday is broken by the day it gave back');
    // A day given back and since used for something else is that something else.
    const shift = { ...leave(wed), type: 'shift', value: '06:00-14:00' };
    assert.deepEqual(lineMoveFor({ member: m, change: m.rosterChanges[0], records: [...records, shift], todayStr: TODAY, gaveBack: new Set(before.back) }).back, []);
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
    let seen = 0, newYear = 0;
    for (let was = 1; was <= WEEKS; was++) for (let now = 1; now <= WEEKS; now++) {
        const m = mover(was, now, from), o = withoutMove(m, m.rosterChanges[0]);
        const booked = days('2027-01-18', 6).filter(d => works(o, d));
        const last = run(m, booked.map(d => leave(d, { leaveYear: 2026 }))), own = run(m, booked.map(d => leave(d)));
        for (const a of last.add) { assert.equal(a.leaveYear, 2026); seen++; }
        for (const a of own.add) assert.equal(a.leaveYear, null);
        // Over New Year, 2 January added beside a booked 31 December: December's year is not January's.
        const m2 = mover(was, now, new Date(2026, 11, 27)), o2 = withoutMove(m2, m2.rosterChanges[0]);
        const over = lineMoveFor({ member: m2, change: m2.rosterChanges[0], todayStr: '2026-12-20', records: days('2026-12-28', 13).filter(d => works(o2, d)).map(d => leave(d)) });
        for (const a of over.add) assert.equal(a.leaveYear, null, `${was}→${now} ${a.date}`);
        if (over.add.some(a => a.date === '2027-01-02') && works(o2, '2026-12-31')) newYear++;
    }
    assert.ok(seen && newYear, 'premise: some day is added, and one of them just after New Year');
    // Booked from both years: the day added goes with the booked day NEAREST it, not the first.
    const pair = (() => { for (let was = 1; was <= WEEKS; was++) for (let now = 1; now <= WEEKS; now++) {
        const m = mover(was, now, from), week = days('2027-01-18', 6), old = week.map(d => works(withoutMove(m, m.rosterChanges[0]), d));
        const at = week.findIndex((d, i) => i > 1 && old[0] && old.slice(1, i + 1).every(w => !w) && old[i + 1] && works(m, d));
        if (at > 0) return { m, first: week[0], day: week[at], next: week[at + 1] };
    } throw new Error('premise: no line of that shape'); })();
    const two = run(pair.m, [leave(pair.first), leave(pair.next, { leaveYear: 2026 })]);
    assert.equal(two.add.find(a => a.date === pair.day)?.leaveYear, 2026);
    // …nor the last: here the day added is next to the first of the two, and the other is days away.
    const early = (() => { for (let was = 1; was <= WEEKS; was++) for (let now = 1; now <= WEEKS; now++) {
        const m = mover(was, now, from), week = days('2027-01-18', 6), old = week.map(d => works(withoutMove(m, m.rosterChanges[0]), d));
        const next = old.indexOf(true, 1);
        if (old[0] && next > 2 && works(m, week[1])) return { m, first: week[0], day: week[1], next: week[next] };
    } throw new Error('premise: no line of that shape'); })();
    const first = run(early.m, [leave(early.first, { leaveYear: 2026 }), leave(early.next)]);
    assert.equal(first.add.find(a => a.date === early.day)?.leaveYear, 2026);
});

test('a holiday that ends just before the move still names the rest day after the start day that now works, and never a day gone', () => {
    // Booked to the Friday or the Saturday; the new line starts on the Sunday, and the Monday was rest and now works.
    const ends = { '2027-02-05': 0, '2027-02-06': 0 }; let gone = 0;
    for (let was = 1; was <= WEEKS; was++) for (let now = 1; now <= WEEKS; now++) {
        const m = mover(was, now), o = withoutMove(m, m.rosterChanges[0]);
        const records = days('2027-02-01', 6).filter(d => works(o, d)).map(d => leave(d)), last = records.at(-1)?.date;
        if (!(last in ends) || works(o, '2027-02-08') || !works(m, '2027-02-08')) continue;
        const move = run(m, records);
        assert.ok(move.beside.includes('2027-02-08'), `week ${was} to week ${now}, to ${last}`);
        assert.deepEqual([move.add, move.back], [[], []]);
        ends[last]++;
        // Checked on the Tuesday, the Monday has been worked: nothing to ask about it now.
        const later = lineMoveFor({ member: m, change: m.rosterChanges[0], records, todayStr: '2027-02-09' });
        assert.ok(later.beside.every(d => d >= '2027-02-09'), `${later.beside}`);
        gone++;
    }
    assert.ok(ends['2027-02-05'] && ends['2027-02-06'] && gone, 'premise: some line does each');
});

test('no more January days are charged to last year than it has left: the rest come from their own year', () => {
    const from = new Date(2027, 0, 17);
    let capped = 0, mixed = 0;
    /** Last year spent to the day, by the app's own count: the same whatever line the member moves to. */
    const spent = (/** @type {any} */ o) => {
        const records = days('2027-01-18', 6).filter(d => works(o, d)).map(d => leave(d, { leaveYear: 2026 }));
        for (const d of days('2026-01-05', 300).filter(x => works(o, x))) {
            if (alPosition({ overrides: records, member: o, year: 2026, todayStr: TODAY }).remaining === 0) break;
            records.push(leave(d));
        }
        return records;
    };
    for (let was = 1; was <= WEEKS; was++) for (let now = 1, records = null; now <= WEEKS; now++) {
        const m = mover(was, now, from);
        records ??= spent(withoutMove(m, m.rosterChanges[0]));
        const move = run(m, records);
        const last = move.years.find(y => y.year === 2026);
        if (!last || !move.add.length) continue;
        assert.equal(last.before, 0, 'premise: last year is spent');
        assert.ok(last.after >= 0, `week ${was} to week ${now}: 2026 is never taken past its allowance`);
        capped += move.add.filter(a => a.leaveYear === null).length;
        // Where a day given back leaves last year room for some of them, the EARLIEST are the ones it pays for.
        const paid = move.add.map(a => a.leaveYear === 2026);
        if (paid.includes(false)) assert.equal(last.after, 0, `week ${was} to week ${now}: and every day it has left is used first`);
        assert.deepEqual(paid, [...paid].sort((a, b) => Number(b) - Number(a)), `week ${was} to week ${now}: ${JSON.stringify(move.add)}`);
        if (paid.includes(true) && paid.includes(false)) mixed++;
    }
    assert.ok(capped, 'premise: some day had to come from its own year');
    assert.ok(mixed, 'premise: some move has days on either side of the cap');
});

test('a day can be left as it is: said once by this confirmation, then named and never offered again', () => {
    const { m, o, mon } = find((a, b) => /^W.*-.*W/.test(a) && [...a].some((c, i) => c === '-' && b[i] === 'W' && i > 0 && i < a.lastIndexOf('W')));
    const booked = days(mon, 6).filter(d => works(o, d)).map(d => leave(d));
    const at = more => lineMoveFor({ member: m, change: m.rosterChanges[0], records: booked, todayStr: TODAY, ...more });
    const all = at({}), day = all.add[0].date, skipped = at({ skip: new Set([day]) }), after = at({ left: new Set([day]) });
    assert.deepEqual([skipped.leaving, skipped.add], [[day], all.add.slice(1)]);
    assert.ok(skipped.holidays[0].add.includes(day), 'still on the list, to be ticked again');
    assert.equal(skipped.years[0].after, all.years[0].after + 1, 'and it costs nothing');
    assert.deepEqual([after.left, after.leaving, after.add, after.holidays[0].left], [[day], [], all.add.slice(1), [day]]);
    assert.ok(!after.holidays[0].add.includes(day));

    // A marked day the same: kept by this one, then left.
    const s = find((a, b) => a[2] === '-' && b[2] === '-'), wed = add(s.mon, 2), marked = [leave(wed, { replacedType: 'shift' })];
    const ask = more => lineMoveFor({ member: s.m, change: s.m.rosterChanges[0], records: marked, todayStr: TODAY, ...more });
    assert.deepEqual([ask({ keep: new Set([wed]) }).leaving, ask({ keep: new Set([wed]) }).back], [[wed], []]);
    assert.deepEqual([ask({}).leaving, ask({}).back], [[], [wed]]);
    assert.deepEqual([ask({ left: new Set([wed]) }).left, ask({ left: new Set([wed]) }).marked, ask({ left: new Set([wed]) }).back], [[wed], [], []]);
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

test('a rest day recorded over a working day joins the two halves of a holiday; a day they work between them does not', () => {
    const { m, mon } = find((a, b) => a.startsWith('WWW') && b.startsWith('WWW'));
    const rest = { id: 'c', memberName: NAME, date: add(mon, 1), type: 'correction', value: 'RD', source: 'manual' };
    const halves = [leave(mon), leave(add(mon, 2))], move = run(m, [...halves, rest]);
    assert.deepEqual([move.held, move.holidays.map(h => h.held)], [[rest.date], [[rest.date]]], 'and the holiday is listed for it alone');
    // Two single days off with a shift between: adding leave there would take a day they chose to work.
    const apart = run(m, halves);
    assert.deepEqual([apart.add, apart.holidays], [[], []], 'nothing is offered, and a holiday the move leaves alone is not listed');
    assert.deepEqual(run(m, [{ ...rest, type: 'sick', value: 'SICK' }]).holidays, [], 'an absence on its own is no holiday');
    // Days to give back, nothing to add beside them: still listed, or the button would take back leave the card never names.
    const gone = find((a, b, _m, d) => a[0] === 'W' && b[0] === '-' && !run(_m, [leave(d)]).beside.length);
    assert.deepEqual(run(gone.m, [leave(gone.mon)]).holidays.map(h => h.back), [[gone.mon]]);
});

test('25 and 26 December are neither added nor taken back', () => {
    // 2028: a Monday and a Tuesday. (In 2027 the 26th is a Sunday, which is left out for a reason of its own.)
    const from = new Date(2028, 11, 3), xmas = /^2028-12-2[56]$/;
    assert.ok(!isSunday('2028-12-25') && !isSunday('2028-12-26'), 'premise');
    let due = 0, changed = 0;
    for (let now = 1; now <= WEEKS; now++) {
        const m = mover(1, now, from), fortnight = days('2028-12-18', 13).filter(d => !isSunday(d));
        if (['2028-12-25', '2028-12-26'].some(d => isChristmasLeaveDay(m, parseISODate(d)))) due++;
        // Leave recorded on them, plain or over a shift, and a holiday booked round them.
        for (const records of [fortnight.map(d => leave(d)), fortnight.map(d => leave(d, xmas.test(d) ? { replacedType: 'shift' } : {})),
            fortnight.filter(d => !xmas.test(d)).map(d => leave(d))]) {
            const move = run(m, records);
            changed += move.back.length;
            for (const d of [...move.back, ...move.add.map(a => a.date), ...move.beside, ...move.marked]) assert.ok(!xmas.test(d), `week 1 to week ${now}: ${d}`);
        }
    }
    assert.ok(due && changed, 'premise: some new line is due at work on them, and other days of the fortnight do come back');
});

test('the moves checked are the one they are on, for four weeks, and the next one ahead, today included', () => {
    const c = d => ({ from: parseISODate(d), rosterType: 'main', currentWeek: 1 });
    const m = { ...mover(1, 2), rosterChanges: [c('2026-03-01'), c('2027-05-02'), c('2027-02-07')] };
    const on = day => lineMovesToCheck(m, day).map(({ change, until }) => [formatISO(change.from), until]);
    assert.deepEqual([on(TODAY), on('2027-02-07')], [[['2027-02-07', null]], [['2027-02-07', null]]]);
    assert.deepEqual(on('2027-02-08'), [['2027-02-07', '2027-05-02'], ['2027-05-02', null]], 'one just made is not dropped for one ahead, and ends where that starts');
    assert.deepEqual([on('2027-03-08'), on('2027-05-30'), on('2027-05-31')], [[['2027-05-02', null]], [['2027-05-02', null]], []]);
    // Both begun: the first decides no day from today on.
    assert.deepEqual(lineMovesToCheck({ ...m, rosterChanges: [c('2027-02-07'), c('2027-02-14')] }, '2027-02-20').map(x => formatISO(x.change.from)), ['2027-02-14']);
    assert.deepEqual(lineMovesToCheck({ name: NAME }, TODAY), []);
    assert.deepEqual(m.rosterChanges.map(x => formatISO(x.from)), ['2026-03-01', '2027-05-02', '2027-02-07'], 'the member table is not re-ordered');
});

test('two moves close together: the first is put right up to the day the second starts, as if it were the only one', () => {
    const NEXT = '2027-02-21', day = '2027-02-09';
    let changed = 0, held = 0;
    for (let was = 1; was <= WEEKS; was++) for (let now = 1; now <= WEEKS; now++) {
        const only = mover(was, now), change = only.rosterChanges[0], then = { from: parseISODate(NEXT), rosterType: 'main', currentWeek: 1 + now % WEEKS };
        const m = { ...only, rosterChanges: [change, then] }, o = withoutMove(only, change);
        const records = days('2027-02-15', 13).filter(d => works(o, d)).map(d => leave(d));
        const alone = lineMoveFor({ member: only, change, records, todayStr: day }), first = lineMoveFor({ member: m, change, until: NEXT, records, todayStr: day });
        const before = ds => ds.filter(d => d < NEXT);
        assert.deepEqual([first.add.map(a => a.date), first.back, first.beside], [before(alone.add.map(a => a.date)), before(alone.back), before(alone.beside)], `${was}→${now}`);
        const second = lineMoveFor({ member: m, change: then, records, todayStr: day });
        assert.ok([...second.add.map(a => a.date), ...second.back, ...second.beside].every(d => d >= NEXT), 'and no day is in both');
        const asBooked = { ...only, rosterChanges: [then] };   // without the first move, and with the second
        for (const y of first.years) assert.equal(y.before, alPosition({ overrides: records, member: asBooked, year: y.year, todayStr: day }).remaining, `${was}→${now}`);
        if (first.add.length || first.back.length) changed++;
        // Leave after the second one starts is the second's to count: it never moves the first one's figures.
        const later = lineMoveFor({ member: m, change, until: NEXT, records: records.filter(r => r.date >= NEXT), todayStr: day }).years[0];
        if (later) { assert.equal(later.before, later.after, `${was}→${now}`); held++; }
    }
    assert.ok(changed && held, 'premise');
});

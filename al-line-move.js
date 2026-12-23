// @ts-check
/**
 * al-line-move.js — what a move onto a new line does to the leave a person has already booked, and what puts it right
 * (docs/ROADMAP.md → Booked leave when a link changes). Pure: nothing here reads or writes.
 *
 * ── WHY ── Leave is booked against the line of the day. A dated `rosterChanges` entry moves the rest days under it, and
 * from the moment that entry ships every later day is read on the NEW line: a booked day can fall on rest, and a day
 * inside a holiday that was rest can become a shift nobody booked off.
 *
 * ── THE TWO DECISIONS (owner, 22 Dec 2026) ── A holiday stays off AS A WHOLE, at the new line's cost: every day inside it
 * that now works becomes leave (`add`). A booked day that is now rest COMES BACK: its leave is removed (`back`).
 *
 * ── WHAT A HOLIDAY IS ── Booked days joined across days that were rest ON THE OLD LINE, first booked day to last. The rest
 * days just OUTSIDE it that now work are named (`beside`), never written (owner, 22 Dec 2026: "just point them out"):
 * nobody asked for them off, and they cost leave.
 *
 * ── A "SWAPPED" MARK DOES NOT SURVIVE THE MOVE ── Leave carrying `replacedType: 'shift'` costs a day even on rest, because
 * the person was at work there on the old line. On a rest day of the new line that is no longer so, so the day comes back
 * like any other — but a swap agreed AFTER the move looks exactly the same, so each is listed in `marked` and the card
 * asks: one named in `keep` stays leave.
 *
 * ── A DAY CAN BE LEFT AS IT IS (owner, 23 Dec 2026) ── Leave booked AFTER the move, for the new line, looks exactly like
 * leave booked before it: a Friday and a Monday off with the Saturday meant to be worked. So each day to add, and each
 * marked day, can be left (`skip`, `keep`); the save records which (`leaving`), and from then on they are `left`: named,
 * never offered again.
 *
 * ── A MOVE IS CHECKED FOR FOUR WEEKS AFTER IT TOO ── The moves ship in a release, and the leave is put right after it:
 * somebody missed before the start day must not drop off the card on it. Only days from today on are touched.
 *
 * ── NEVER TOUCHED ── A day before the move or already gone, a Sunday, 25 and 26 December; leave that was already free on the old line and
 * still is; and a day inside a holiday that holds any other record (an absence, Rest Day Working, a correction): it is
 * somebody's own entry, so it is named (`held`).
 */

import { getBaseShift } from './roster-data.js';
import { formatISO, isSunday, parseISODate } from './date-format.js';
import { isRestShift, isBeforeMemberStart, mergeBookedPeriods, winnersByDate } from './override-utils.js';
import { alPosition, costsWithoutSpareCap } from './al-entitlement.js';
import { isValidLeaveYear, leaveYearOf } from './leave-year.js';

/** @typedef {import('./roster-data.js').TeamMember} TeamMember */
/** @typedef {NonNullable<TeamMember['rosterChanges']>[number]} LineChange */
/**
 * @typedef {{ start: string, end: string, add: string[], back: string[], beside: string[], held: string[], marked: string[], left: string[] }} MovedHoliday
 *   one holiday the move touches, ISO dates ascending. `add` holds every day offered, a skipped one too
 * @typedef {{ year: number, before: number|null, after: number|null }} YearLeft  days left of a year's allowance
 * @typedef {{ name: string, from: string, holidays: MovedHoliday[], add: Array<{ date: string, leaveYear: number|null }>,
 *             back: string[], marked: string[], held: string[], beside: string[], left: string[], leaving: string[], years: YearLeft[] }} LineMove
 *   `left`: days answered "leave it" before; `leaving`: the days this confirmation would leave (header);
 *   `before`: what the person has left as booked, on the old line; `after`: on the new line, once `add` and `back` are done
 */

const LEAVE = 'annual_leave';
/** How far outside a holiday its own rest days are looked for: longer than any run of rest a line has. */
const BESIDE_MAX = 14;
/** @param {string} date @param {number} n @returns {string} */
const shiftDay = (date, n) => { const d = parseISODate(date); return formatISO(new Date(d.getFullYear(), d.getMonth(), d.getDate() + n)); };

/** How long after its start day a move is still checked (header). */
const CHECKED_AFTER_DAYS = 28;

/**
 * The move whose leave is to be checked: the next one still ahead of a person, today's included, or else the latest of
 * the last four weeks (header). Null where there is neither.
 * @param {TeamMember|null|undefined} member @param {string} todayStr @returns {LineChange|null}
 */
export function lineMoveToCheck(member, todayStr) {
    const since = shiftDay(todayStr, -CHECKED_AFTER_DAYS);
    const near = (member?.rosterChanges ?? []).filter(c => formatISO(c.from) >= since).sort((a, b) => +a.from - +b.from);
    return near.find(c => formatISO(c.from) >= todayStr) ?? near.at(-1) ?? null;
}

/**
 * The person as they would be had the move never been made: that change, and any after it, taken away.
 * @param {TeamMember} member @param {LineChange} change @returns {TeamMember}
 */
export function withoutMove(member, change) {
    return { ...member, rosterChanges: (member.rosterChanges ?? []).filter(c => +c.from < +change.from) };
}

/** A day that can hold leave at all. (25 and 26 December are rest on every line and cost nothing: getBaseShift, costsWithoutSpareCap.) @param {TeamMember} m @param {string} d @returns {boolean} */
const holdsLeave = (m, d) => !isSunday(d) && !isBeforeMemberStart(m, parseISODate(d));
/** Does the line itself work this day? @param {TeamMember} m @param {string} d @returns {boolean} */
const lineWorks = (m, d) => holdsLeave(m, d) && !isRestShift(getBaseShift(m, parseISODate(d)));

/**
 * What the move does to one person's booked leave, and what puts it right (header).
 * @param {{ member: TeamMember, change: LineChange, records: any[], todayStr: string, keep?: Set<string>, gaveBack?: Set<string>, skip?: Set<string>, left?: Set<string> }} a
 *   `records`: every record the person has, as the server holds them; `keep`: the marked days that stay leave (header);
 *   `gaveBack`: days this check has already given back, still part of their holiday, so it stays one holiday and the days
 *   beside it are still named; `skip`: days to add that are to be left; `left`: days answered so before (header)
 * @returns {LineMove}
 */
export function lineMoveFor({ member, change, records, todayStr, keep = new Set(), gaveBack = new Set(), skip = new Set(), left = new Set() }) {
    const from = formatISO(change.from);
    const first = from > todayStr ? from : todayStr;
    const old = withoutMove(member, change);
    const held = winnersByDate(records, member.name);
    const booked = [...held].filter(([d, r]) => r.type === LEAVE && holdsLeave(member, d)).map(([d]) => d).sort();
    // Days off in the old line, or by a rest day recorded over it: what joins two booked days into one holiday.
    const gapWasRest = (/** @type {string} */ d) => !lineWorks(old, d) || held.get(d)?.type === 'correction';
    const cost = { old: (/** @type {string} */ d) => costsWithoutSpareCap(old, d, held), now: (/** @type {string} */ d) => lineWorks(member, d) };

    /** The run of the old line's rest days next to a holiday, walked from its edge. @param {string} edge @param {number} step @param {string} [stop] @returns {string[]} */
    const restBeside = (edge, step, stop = '') => {
        /** @type {string[]} */ const run = [];
        for (let d = shiftDay(edge, step); run.length < BESIDE_MAX && d >= stop && gapWasRest(d) && !held.has(d); d = shiftDay(d, step)) run.push(d);
        return run;
    };

    /** @type {LineMove} */
    const out = { name: member.name, from, holidays: [], add: [], back: [], marked: [], held: [], beside: [], left: [], leaving: [], years: [] };
    const inHoliday = [...booked, ...[...gaveBack].filter(d => !held.has(d))].sort();
    for (const { start, end } of mergeBookedPeriods(inHoliday, gapWasRest, d => shiftDay(d, 1))) {
        /** @type {MovedHoliday} */ const h = { start, end, add: [], back: [], beside: [], held: [], marked: [], left: [] };
        for (let d = start < first ? first : start; d <= end; d = shiftDay(d, 1)) {
            const record = held.get(d);
            if (record?.type === LEAVE) {
                if (!cost.old(d) || cost.now(d)) continue;
                if (record.replacedType && left.has(d)) { h.left.push(d); continue; }
                if (record.replacedType) h.marked.push(d);
                if (!(record.replacedType && keep.has(d))) h.back.push(d);
            } else if (cost.now(d)) {
                (record ? h.held : left.has(d) ? h.left : h.add).push(d);
            }
        }
        // Forward from a holiday that ended before the move too: its last rest days can reach over the start day.
        h.beside = [...restBeside(start, -1, first), ...restBeside(end, 1)].filter(d => d >= first && cost.now(d)).sort();
        if (h.add.length || h.back.length || h.beside.length || h.held.length || h.marked.length || h.left.length) out.holidays.push(h);
        out.add.push(...h.add.filter(d => !skip.has(d)).map(d => ({ date: d, leaveYear: yearFor(d, booked, held) })));
        out.leaving.push(...h.add.filter(d => skip.has(d)), ...h.marked.filter(d => keep.has(d)));
        out.left.push(...h.left);
        out.back.push(...h.back); out.held.push(...h.held); out.beside.push(...h.beside); out.marked.push(...h.marked);
    }
    settleYears(out, () => yearsLeft({ member, old, records, move: out, todayStr }));
    return out;
}

/**
 * The allowances once put right, with no more January days charged to last year than it has left (leave-year.js, decision 3):
 * past that, the latest goes back to its own year first. Fills `move.years`.
 * @param {LineMove} move @param {() => YearLeft[]} left  the allowances, for `move` as it stands
 */
function settleYears(move, left) {
    move.years = left();
    for (let i = move.add.length - 1; i >= 0; i--) {
        const { date, leaveYear } = move.add[i];
        if (leaveYear === null || (move.years.find(y => y.year === leaveYear)?.after ?? 0) >= 0) continue;
        move.add[i] = { date, leaveYear: null };
        move.years = left();
    }
}

/**
 * Which year pays for a January day added inside a holiday: the one the nearest booked day of January is paid from.
 * @param {string} date @param {string[]} booked @param {Map<string, any>} held @returns {number|null} null: the day's own year
 */
function yearFor(date, booked, held) {
    const near = booked.filter(d => d.slice(0, 7) === date.slice(0, 7))
        .sort((a, b) => Math.abs(+parseISODate(a) - +parseISODate(date)) - Math.abs(+parseISODate(b) - +parseISODate(date)))[0];
    const year = near ? leaveYearOf({ ...held.get(near), date: near }) : null;
    return year !== null && year !== Number(date.slice(0, 4)) && isValidLeaveYear(date, year) ? year : null;
}

/** The person's records once the move is put right. @param {any[]} records @param {LineMove} move @returns {any[]} */
function recordsAfterMove(records, move) {
    const back = new Set(move.back);
    return [...records.filter(r => !(r.memberName === move.name && r.type === LEAVE && back.has(r.date))),
        ...move.add.map(({ date, leaveYear }) => ({ memberName: move.name, date, type: LEAVE, value: 'AL', source: 'manual', leaveYear }))];
}

/**
 * Days left of each allowance the move reaches: as booked on the old line, and on the new line once put right.
 * @param {{ member: TeamMember, old: TeamMember, records: any[], move: LineMove, todayStr: string }} a @returns {YearLeft[]}
 */
function yearsLeft({ member, old, records, move, todayStr }) {
    const after = recordsAfterMove(records, move);
    const years = new Set([...records, ...after].filter(r => r.memberName === move.name && r.type === LEAVE && r.date >= move.from).map(r => leaveYearOf(r)));
    return [...years].filter(y => typeof y === 'number').sort().map(year => ({ year,
        before: alPosition({ overrides: records, member: old, year, todayStr }).remaining,
        after: alPosition({ overrides: after, member, year, todayStr }).remaining }));
}

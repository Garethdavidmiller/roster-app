// @ts-check
/**
 * al-line-move.js — what a move onto a new line does to the leave a person has already booked, and what puts it right
 * (docs/ROADMAP.md → Booked leave when a link changes). Pure: nothing here reads or writes.
 *
 * ── WHY ── From the moment a dated `rosterChanges` entry ships, every later day is read on the NEW line: a booked day
 * can fall on rest, and a day inside a holiday that was rest can become a shift nobody booked off.
 *
 * ── THE TWO DECISIONS (owner, 22 Dec 2026) ── A holiday stays off AS A WHOLE, at the new line's cost: every day inside
 * it that now works becomes leave (`add`). A booked day that is now rest COMES BACK: its leave is removed (`back`).
 *
 * ── WHAT A HOLIDAY IS ── Booked days joined across days that were rest ON THE OLD LINE, first booked day to last. The
 * rest days just OUTSIDE it that now work are named (`beside`), never written (owner, 22 Dec 2026: "just point them
 * out"): nobody asked for them off, and they cost leave.
 *
 * ── A "SWAPPED" MARK DOES NOT SURVIVE THE MOVE ── Leave carrying `replacedType: 'shift'` costs a day even on rest,
 * because the person was at work there on the old line. On a rest day of the new line that is no longer so, and the day
 * comes back. But a swap agreed AFTER the move looks exactly the same, so each is listed in `marked` and the card asks:
 * one named in `keep` stays leave.
 *
 * ── A DAY CAN BE LEFT AS IT IS (owner, 23 Dec 2026) ── Leave booked AFTER the move, for the new line, looks exactly
 * like leave booked before it. So each day to add, and each marked day, can be left (`skip`, `keep`); the save records
 * which (`leaving`), and from then on they are `left`: named, never offered again.
 *
 * ── A MOVE IS CHECKED FOR FOUR WEEKS AFTER IT TOO ── Somebody missed before the start day must not drop off the card
 * on it. Only days from today on are touched. ANOTHER MOVE AHEAD DOES NOT TAKE ITS PLACE: each is checked over the days
 * its own line decides, so the first runs up to the day the next one starts (`until`).
 *
 * ── LEAVE THAT STARTS TO COST A DAY IS NAMED (`costs`) ── Leave that was free on the old line (its rest day, or past a
 * Spare week's four) and is charged on the new one takes the allowance down with nothing to put right: it stays off, at
 * the new line's cost, as the rest of the holiday does. Not a day this card added.
 *
 * ── NEVER TOUCHED ── A day before the move or already gone, a Sunday, 25 and 26 December; leave free on both lines; and
 * a day inside a holiday that holds any other record (an absence, Rest Day Working, a correction): it is somebody's own
 * entry, so it is named (`held`).
 */

import { getBaseShift } from './roster-data.js';
import { formatISO, isSunday, parseISODate } from './date-format.js';
import { isRestShift, isBeforeMemberStart, mergeBookedPeriods, winnersByDate } from './override-utils.js';
import { alPosition, consumesEntitlement, costsWithoutSpareCap } from './al-entitlement.js';
import { isValidLeaveYear, leaveYearOf } from './leave-year.js';

/** @typedef {import('./roster-data.js').TeamMember} TeamMember */
/** @typedef {NonNullable<TeamMember['rosterChanges']>[number]} LineChange */
/**
 * @typedef {{ start: string, end: string, add: string[], back: string[], costs: string[], beside: string[], held: string[], marked: string[], left: string[] }} MovedHoliday
 *   one holiday the move touches, ISO dates ascending. `add` holds every day offered, a skipped one too
 * @typedef {{ year: number, before: number|null, after: number|null }} YearLeft  days left of a year's allowance
 * @typedef {{ name: string, from: string, holidays: MovedHoliday[], add: Array<{ date: string, leaveYear: number|null }>,
 *             back: string[], costs: string[], marked: string[], held: string[], beside: string[], left: string[], leaving: string[], years: YearLeft[] }} LineMove
  *   `left`: days answered "leave it" before; `leaving`: those this confirmation would leave; `before`: what the person
  *   has left as booked, on the old line — or as it stands, once this card has put some of it right; `after`: on the new
  *   line, once `add` and `back` are done
  */

const LEAVE = 'annual_leave';
/** How far outside a holiday its rest days are looked for: longer than any run of rest a line has. */
const BESIDE_MAX = 14;
/** @param {string} date @param {number} n @returns {string} */
const shiftDay = (date, n) => { const d = parseISODate(date); return formatISO(new Date(d.getFullYear(), d.getMonth(), d.getDate() + n)); };

/** How long after its start day a move is still checked (header). */
const CHECKED_AFTER_DAYS = 28;

/**
 * The moves whose leave is to be checked: the one the person is on now, where it is one of the last four weeks, and the
 * next one ahead, today's included.
 * @param {TeamMember|null|undefined} member @param {string} todayStr
 * @returns {Array<{ change: LineChange, until: string|null }>} `until`: the start day of the next one, which decides
 *   every day from there; null for the last
 */
export function lineMovesToCheck(member, todayStr) {
    const since = shiftDay(todayStr, -CHECKED_AFTER_DAYS);
    const near = (member?.rosterChanges ?? []).filter(c => formatISO(c.from) >= since).sort((a, b) => +a.from - +b.from);
    const ahead = near.findIndex(c => formatISO(c.from) >= todayStr);
    return (ahead < 0 ? near : near.slice(0, ahead + 1))
        .map((change, i, all) => ({ change, until: all[i + 1] ? formatISO(all[i + 1].from) : null }))
        .filter(({ until }) => until === null || until > todayStr);
}

/** The person as they would be without that change, and any after it — or, given `until`, with those that start then or later.
 * @param {TeamMember} member @param {LineChange} change @param {string|null} [until] @returns {TeamMember} */
export function withoutMove(member, change, until = null) {
    return { ...member, rosterChanges: (member.rosterChanges ?? []).filter(c => +c.from < +change.from || (until !== null && formatISO(c.from) >= until)) };
}

/** A day that can hold leave at all. (25 and 26 December are rest on every line and cost nothing.)
 * @param {TeamMember} m @param {string} d @returns {boolean} */
const holdsLeave = (m, d) => !isSunday(d) && !isBeforeMemberStart(m, parseISODate(d));
/** Does the line itself work this day? @param {TeamMember} m @param {string} d @returns {boolean} */
const lineWorks = (m, d) => holdsLeave(m, d) && !isRestShift(getBaseShift(m, parseISODate(d)));

/**
 * What the move does to one person's booked leave, and what puts it right (header).
 * @param {{ member: TeamMember, change: LineChange, until?: string|null, records: any[], todayStr: string, keep?: Set<string>, gaveBack?: Set<string>, added?: Set<string>, skip?: Set<string>, left?: Set<string> }} a
 *   `until`: the day another move takes over (`lineMovesToCheck`);
 *   `records`: every record the person has, as the server holds them; `keep`: the marked days that stay leave;
 *   `gaveBack`: days this check has already given back, still part of their holiday, so it stays one holiday; `added`:
 *   days it has already added; `skip`: days to add that are to be left; `left`: days answered so before
 * @returns {LineMove}
 */
export function lineMoveFor({ member, change, until = null, records, todayStr, keep = new Set(), gaveBack = new Set(), added = new Set(), skip = new Set(), left = new Set() }) {
    const from = formatISO(change.from);
    const first = from > todayStr ? from : todayStr;
    const old = withoutMove(member, change);
    /** Is this a day the move decides, and not gone? @param {string} d */
    const decides = d => d >= first && (until === null || d < until);
    const held = winnersByDate(records, member.name);
    const booked = [...held].filter(([d, r]) => r.type === LEAVE && holdsLeave(member, d)).map(([d]) => d).sort();
    // A rest day on the old line, or one recorded over it, joins two booked days into one holiday.
    const gapWasRest = (/** @type {string} */ d) => !lineWorks(old, d) || held.get(d)?.type === 'correction';
    const cost = { old: (/** @type {string} */ d) => costsWithoutSpareCap(old, d, held), now: (/** @type {string} */ d) => lineWorks(member, d) };

    /** The run of the old line's rest days next to a holiday. @param {string} edge @param {number} step @param {string} [stop] @returns {string[]} */
    const restBeside = (edge, step, stop = '') => {
        /** @type {string[]} */ const run = [];
        for (let d = shiftDay(edge, step); run.length < BESIDE_MAX && d >= stop && gapWasRest(d) && !held.has(d); d = shiftDay(d, step)) run.push(d);
        return run;
    };

    /** @type {LineMove} */
    const out = { name: member.name, from, holidays: [], add: [], back: [], costs: [], marked: [], held: [], beside: [], left: [], leaving: [], years: [] };
    const inHoliday = [...booked, ...[...gaveBack].filter(d => !held.has(d))].sort();
    for (const { start, end } of mergeBookedPeriods(inHoliday, gapWasRest, d => shiftDay(d, 1))) {
        /** @type {MovedHoliday} */ const h = { start, end, add: [], back: [], costs: [], beside: [], held: [], marked: [], left: [] };
        for (let d = start < first ? first : start; d <= end && decides(d); d = shiftDay(d, 1)) {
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
        h.beside = [...restBeside(start, -1, first), ...restBeside(end, 1)].filter(d => decides(d) && cost.now(d)).sort();
        out.holidays.push(h);
        out.add.push(...h.add.filter(d => !skip.has(d)).map(d => ({ date: d, leaveYear: yearFor(d, booked, held) })));
        out.leaving.push(...h.add.filter(d => skip.has(d)), ...h.marked.filter(d => keep.has(d)));
        out.left.push(...h.left);
        out.back.push(...h.back); out.held.push(...h.held); out.beside.push(...h.beside); out.marked.push(...h.marked);
    }
    // Asked of the leave as it will stand: a day added or given back moves what a Spare week's four fall on.
    const settled = winnersByDate(recordsAfterMove(records, out), member.name);
    const startsToCost = (/** @type {string} */ d) => held.get(d)?.type === LEAVE && settled.get(d)?.type === LEAVE && !added.has(d)
        && !consumesEntitlement(old, d, held) && consumesEntitlement(member, d, settled);
    for (const h of out.holidays) {
        h.costs = booked.filter(d => decides(d) && d >= h.start && d <= h.end && startsToCost(d));
        out.costs.push(...h.costs);
    }
    out.holidays = out.holidays.filter(h => [h.add, h.back, h.costs, h.beside, h.held, h.marked, h.left].some(days => days.length));
    const was = added.size + gaveBack.size ? member : withoutMove(member, change, until);
    settleYears(out, () => yearsLeft({ member, was, records, move: out, todayStr }));
    return out;
}

/**
 * Fills `move.years`, with no more January days charged to last year than it has left (leave-year.js, decision 3): past
 * that, the latest goes back to its own year first.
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
 * @param {string} date @param {string[]} booked @param {Map<string, any>} held @returns {number|null} null: its own year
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
 * Days left of each allowance the move reaches: as booked, read on `was`'s line, and on the new line once put right.
 * @param {{ member: TeamMember, was: TeamMember, records: any[], move: LineMove, todayStr: string }} a @returns {YearLeft[]}
 */
function yearsLeft({ member, was, records, move, todayStr }) {
    const after = recordsAfterMove(records, move);
    const years = new Set([...records, ...after].filter(r => r.memberName === move.name && r.type === LEAVE && r.date >= move.from).map(r => leaveYearOf(r)));
    return [...years].filter(y => typeof y === 'number').sort().map(year => ({ year,
        before: alPosition({ overrides: records, member: was, year, todayStr }).remaining,
        after: alPosition({ overrides: after, member, year, todayStr }).remaining }));
}

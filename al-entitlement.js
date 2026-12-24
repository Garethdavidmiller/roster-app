// @ts-check
/**
 * al-entitlement.js — which annual-leave days count against a member's entitlement for a year, and where they
 * stand: taken, booked, remaining.
 *
 * ONE MODULE, NOT FOUR FILTERS: with the existing-AL set built in several places by different rules, the banner
 * and the save path disagree.
 *
 * **A Sunday never counts** — the read-side face of `SUNDAY_FORBIDDEN_TYPES`: a document that got past the
 * write paths cannot spend a day.
 * **A day whose BASE shift is a rest day never counts**, or a spurious "over entitlement" bar would rise.
 * **A day before the member joined never counts — a rule of its own**: a record carrying its OWN evidence
 * (`replacedType`) is answered before the base is asked, so `isBeforeMemberStart` comes first.
 *
 * A January day carrying `leaveYear` counts against the year before (leave-year.js), so `countedAlDates` reads
 * the NEXT January too and counts every day to `leaveYearOf` its winning record; a date-prefix filter would
 * count a moved day twice.
 */

import { getBaseShift, isChristmasRD } from './roster-data.js';
import { isSunday, parseISODate, formatISO } from './date-format.js';
import { getALEntitlement, dispatcherBaseAL, allowanceRole, gradeAllowance } from './al-contract.js';
import { storedAllowance } from './al-allowance-figures.js';
import { isRestShift, isContractedWorkOverride, contractEvidence, isBeforeMemberStart, winnersByDate } from './override-utils.js';
import { leaveYearOf, offeredJanuaries } from './leave-year.js';
import { isChristmasClosureDate, boxingDayLieuDays, boxingDayForAllowance, allowanceYearsOf } from './christmas-leave.js';
import { roleOn } from './roster-roles.js';
/** @typedef {import('./roster-data.js').TeamMember} TeamMember */

/**
 * A member's WHOLE allowance for a year — the one door every surface reads: the contract figure plus the day in
 * lieu for a worked Boxing Day, in the year it is SPENT (`boxingDayLieuYear`). No entitlement stays `null`.
 * Not inside `getALEntitlement` because christmas-leave.js imports al-contract.js.
 * @param {TeamMember|null|undefined} member
 * @param {number|string} year
 * @param {Array<any>} [overrides] the member's overrides
 * @returns {number|null}
 */
export function entitlementFor(member, year, overrides = []) {
    const y = parseInt(String(year), 10);
    const contract = getALEntitlement(member, y);
    if (contract === null) return null;
    const { carried, late } = boxingDayLieuSplit(member, y, overrides);
    return contract + carried + late;
}

/**
 * WHERE A YEAR'S ALLOWANCE COMES FROM — the one answer this module's captions read. A sheet figure in a joining
 * year is still a joining year, so the captions also read `proRatedAL` themselves.
 *   'sheet'    — the clerks' leave sheet (`alAllowances`) replaces the code's figure;
 *   'joining'  — the member table's figure for a joining year (`proRatedAL`);
 *   'contract' — the grade's figure, with a Dispatcher's credited `lieuDays`;
 *   null       — no allowance on record.
 * A Boxing Day's day in lieu goes on top of any of the three. Whether a sheet figure is fresh belongs to the
 * page's READ, so it stays the caller's (`entitlementNote`'s `sheetLastChecked`).
 * @param {TeamMember|null|undefined} member @param {number|string} year
 * @returns {'sheet'|'joining'|'contract'|null}
 */
export function allowanceSource(member, year) {
    const y = parseInt(String(year), 10);
    if (!member || getALEntitlement(member, y) === null) return null;
    if (storedAllowance(member.name, y) !== null) return 'sheet';
    return member.proRatedAL?.[y] !== undefined ? 'joining' : 'contract';
}

/**
 * WHICH ALLOWANCE HOLDS THE DAY IN LIEU FOR WORKING BOXING DAY `boxingYear` — that year's, the next, or
 * `null` (owner decision). Valid for a year from 27 December and SPENT WHERE IT IS NEEDED: its own year when
 * leave from 27 December on (a January day charged back included) is more than the year's allowance covers
 * without it; otherwise the next year, to 31 December. The year's own leave goes FIRST (unused leave is lost;
 * the day in lieu keeps). Derived, never stored. Every grade alike, Dispatchers included (owner decision).
 * THE COST IS A CHAIN: each year depends on the day carried from the Boxing Day before, back to the first
 * Christmas these rules apply to, so a surface needs the member's records from then on.
 * @param {TeamMember|null|undefined} member
 * @param {number|string} boxingYear  the Boxing Day's year
 * @param {Array<any>} [overrides] the member's overrides
 * @returns {number|null}  the allowance year holding the day
 */
export function boxingDayLieuYear(member, boxingYear, overrides = []) {
    const b = parseInt(String(boxingYear), 10);
    if (!member || !Number.isFinite(b)) return null;
    if (!boxingDayLieuDays(member, b + 1, overrides)) return null;   // none earned (every Boxing Day before the rules too)
    const contract = getALEntitlement(member, b);
    if (contract === null) return b + 1;                             // no allowance that year to run past
    const carried = boxingDayLieuYear(member, b - 1, overrides) === b ? 1 : 0;
    const counted = countedAlDates({ overrides, member, year: b });
    const afterIt = [...counted].some(d => d >= `${b}-12-27`);
    return afterIt && counted.size > contract + carried ? b : b + 1;
}

/**
 * `year`'s Boxing Day days in lieu by origin: `carried` (the Boxing Day before, unless spent that December)
 * and `late` (this year's own, spent on later leave). Each 0 or 1.
 * @param {TeamMember|null|undefined} member @param {number|string} year @param {Array<any>} [overrides]
 * @returns {{ carried: number, late: number }}
 */
function boxingDayLieuSplit(member, year, overrides = []) {
    const y = parseInt(String(year), 10);
    return {
        carried: boxingDayLieuYear(member, y - 1, overrides) === y ? 1 : 0,
        late: boxingDayLieuYear(member, y, overrides) === y ? 1 : 0,
    };
}

/**
 * `year`'s Boxing Day days in lieu (0–2): what `entitlementFor` adds. The leave sheet's comparison takes it off
 * (al-leave-compare.js → `allowanceSet`), as a stored figure never holds it.
 * @param {TeamMember|null|undefined} member @param {number|string} year @param {Array<any>} [overrides]
 * @returns {number}
 */
export function boxingDayLieuIn(member, year, overrides = []) {
    const { carried, late } = boxingDayLieuSplit(member, year, overrides);
    return carried + late;
}

/**
 * EVERY YEAR WHOSE ALLOWANCE A CHANGE TO RECORDS ON `dates` CAN MOVE, ascending. `allowanceYearsOf` names the
 * date's year and the next, but the chain runs on: December leave that moves year Y's day in lieu back into Y
 * takes Y+1's carried day, so Y+1 may spend its own, and Y+2 loses that one, for as long as each Boxing Day was
 * WORKED. So a year is added while the Boxing Day before it earned a day in lieu in any picture given. Naming
 * one year too many changes no answer: it compares equal before and after.
 * @param {TeamMember|null|undefined} member @param {Iterable<string>} dates ISO dates of the changed records
 * @param {Array<Array<any>>} pictures the overrides before and after the change; a day earned in either counts
 * @returns {number[]}
 */
export function allowanceYearsReached(member, dates, pictures) {
    const years = /** @type {Set<number>} */ (new Set());
    for (const date of dates) {
        const own = allowanceYearsOf(date);
        let last = own[own.length - 1];
        own.forEach(y => years.add(y));
        // `last`'s Boxing Day: if it earned a day in lieu, a change in `last` can move it into `last + 1`.
        while (pictures.some(ovs => boxingDayLieuDays(member, last + 1, ovs))) years.add(++last);
    }
    return [...years].sort((a, b) => a - b);
}

/**
 * Does a record on `date` lower the allowance (the day in lieu its work earned going with the work)? Asked of
 * `entitlementFor` with and without it, so there is no second copy of the earning rule.
 * A TOTAL across every year the day can reach (`allowanceYearsReached`): December leave can move the day between
 * years without lowering anything, and a chain cut short could hide a fall.
 * `written` defaults to leave; an absence takes it back the same way. Here, not in admin-al-projection.js, because
 * al-swapped-days.js needs it and that module imports al-swapped-days.js.
 * @param {TeamMember} member @param {string} date @param {Map<string, any>|null|undefined} ovByDate
 * @param {{type: string, value: string}} [written]
 * @returns {boolean}
 */
export function lowersAllowance(member, date, ovByDate, written = { type: 'annual_leave', value: 'AL' }) {
    const held = ovByDate && typeof ovByDate.values === 'function' ? [...ovByDate.values()].filter(Boolean) : [];
    const leave = { memberName: member.name, date, ...written, createdAt: { seconds: 4102444800 } };
    const withLeave = [...held.filter(o => o.date !== date), leave];
    let before = 0, after = 0;
    for (const year of allowanceYearsReached(member, [date], [held, withLeave])) {
        const was = entitlementFor(member, year, held), now = entitlementFor(member, year, withLeave);
        if (was === null || now === null) continue;
        before += was; after += now;
    }
    return after < before;
}

/**
 * Does AL on this date consume `member`'s entitlement? Both halves of the overage projection must ask: the
 * week-grid save has no `isWorkingDate` filter, so it calls this.
 * @param {TeamMember|null|undefined} member
 * @param {string} date ISO `YYYY-MM-DD`
 * @param {Map<string, any>|null} [ovByDate] the overrides in play, by date. Omit only where there genuinely are
 *        none: without it a swapped-in day reads as a rest day.
 * @returns {boolean}
 */
export function consumesEntitlement(member, date, ovByDate = null) {
    if (!costsWithoutSpareCap(member, date, ovByDate)) return false;
    // A SPARE WEEK NEVER COSTS MORE THAN FOUR, its days as rostered (owner decision).
    return !pastSpareWeekCap(member, date, ovByDate);
}

/**
 * The most leave one Spare week costs (owner decision): four days' work of 35 hours, rostered Monday to
 * Saturday, so a whole week off would otherwise be charged six. THE CAP FOLLOWS THE WEEK AS ROSTERED (owner
 * decision), however many days a roster upload has since named (`rosteredSpareDay`).
 */
export const SPARE_WEEK_MAX_DAYS = 4;

/**
 * Whose Spare week the cap covers: CEA AND CES ONLY, BY THE GRADE HELD ON THE DAY (owner decision). A Dispatcher's Spare
 * days each cost one. @param {TeamMember|null|undefined} member @param {string} date @returns {boolean}
 */
const hasSpareCap = (member, date) => ['CEA', 'CES'].includes(String(roleOn(member, parseISODate(date))));

/**
 * Is the work under `date` still a SPARE turn? What the booking preview CALLS the day (admin-al-spare-note.js),
 * not what the cap counts (`rosteredSpareDay`).
 * @param {TeamMember|null|undefined} member @param {string} date @param {Map<string, any>|null|undefined} ovByDate
 * @returns {boolean}
 */
export function spareUnderneath(member, date, ovByDate) {
    if (!hasSpareCap(member, date)) return false;
    const ov = ovByDate && typeof ovByDate.get === 'function' ? ovByDate.get(date) : null;
    const evidence = contractEvidence(ov);
    // Only evidence that SAYS something about the contract answers; an absence or leave as what was replaced
    // says nothing, so the base decides, as in `costsWithoutSpareCap`.
    if (evidence && evidence.type && isContractedWorkOverride({ type: evidence.type }) !== null) return evidence.type === 'spare_shift';
    return getBaseShift(member, parseISODate(date)) === 'SPARE';
}

/**
 * Is `date` in a SPARE WEEK as the base roster has it — the days the cap of four counts (owner decision)?
 * THE BASE ROSTER, NOT THE RECORD: leave over an assigned Spare day keeps only `replacedType: 'shift'`, like any
 * swapped-in day; only the member's line knows the week was Spare. Read a day at a time, so partial Spare lines,
 * mid-week `rosterChanges` and 25/26 December behave. A Spare turn saved over a base working day is NOT a Spare
 * week.
 * @param {TeamMember|null|undefined} member @param {string} date
 * @returns {boolean}
 */
export function rosteredSpareDay(member, date) {
    return hasSpareCap(member, date) && getBaseShift(member, parseISODate(date)) === 'SPARE';
}

/**
 * Monday to Saturday of the week holding `date` (a Sunday never costs, so either week convention agrees).
 * @param {string} date @returns {string[]}
 */
export function spareWeekDays(date) {
    const d = parseISODate(date);
    const monday = new Date(d.getFullYear(), d.getMonth(), d.getDate() - ((d.getDay() + 6) % 7));
    return Array.from({ length: 6 }, (_, i) => formatISO(new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + i)));
}

/**
 * Has this Spare week spent its four days BEFORE `date`? The first four leave days in date order cost one each,
 * the rest nothing (owner decision); only days that would cost on their own count.
 * @param {TeamMember|null|undefined} member @param {string} date @param {Map<string, any>|null|undefined} ovByDate
 * @returns {boolean}
 */
function pastSpareWeekCap(member, date, ovByDate) {
    if (!rosteredSpareDay(member, date)) return false;
    let before = 0;
    for (const day of spareWeekDays(date)) {
        if (day >= date) break;
        const ov = ovByDate && typeof ovByDate.get === 'function' ? ovByDate.get(day) : null;
        if (ov?.type === 'annual_leave' && rosteredSpareDay(member, day) && costsWithoutSpareCap(member, day, ovByDate)) before++;
    }
    return before >= SPARE_WEEK_MAX_DAYS;
}

/**
 * Would leave on `date` cost a day ON ITS OWN, ignoring the Spare cap? Separate so the cap cannot recurse.
 * @param {TeamMember|null|undefined} member @param {string} date @param {Map<string, any>|null|undefined} ovByDate
 * @returns {boolean}
 */
export function costsWithoutSpareCap(member, date, ovByDate) {
    if (!member || !date) return false;
    if (isSunday(date)) return false;
    // Before a record's own evidence is asked (header).
    if (isBeforeMemberStart(member, parseISODate(date))) return false;
    // CHRISTMAS DAY AND BOXING DAY NEVER COST A DAY, FROM 2026 (owner decision): the station is closed. For a
    // DOCUMENT recorded there; derived Christmas leave never reaches this. Earlier years keep their counts.
    if (isChristmasClosureDate(date)) return false;

    // The day is (or is about to be) AL, so the question is what is UNDERNEATH it.
    const ov = ovByDate && typeof ovByDate.get === 'function' ? ovByDate.get(date) : null;
    const base = getBaseShift(member, parseISODate(date));
    // AL has replaced what it covered, so `replacedType` is the only record of it, as for an ABSENCE carrying a
    // chain; any other override answers directly. The BASE goes in too: Other or Spare on a base rest day is
    // rest-day working, free like RDW (owner decision).
    const contracted = isContractedWorkOverride(contractEvidence(ov), base);
    if (contracted !== null) return contracted;

    // No override information: the base roster decides.
    return !isRestShift(base);
}

/**
 * The AL dates that consume `member`'s entitlement in `year`.
 * @param {object} args
 * @param {Array<{memberName?:string, type?:string, date?:string}>} args.overrides every override the page holds;
 *        filtered here. The AL docs among them carry `replacedType`.
 * @param {TeamMember|null|undefined} args.member the team-member OBJECT, not the name
 * @param {string|number} args.year the year whose ALLOWANCE is counted, so next January's moved days are in and
 *        this January's are not
 * @returns {Set<string>} ISO dates, deduplicated
 */
export function countedAlDates({ overrides, member, year }) {
    const y = parseInt(String(year), 10);
    const yearStr = String(y);
    const nextJanuary = `${y + 1}-01-`;
    const out = /** @type {Set<string>} */ (new Set());
    if (!member || !Array.isArray(overrides) || !Number.isFinite(y)) return out;

    // ONE WINNER PER DATE across ALL the member's overrides: duplicates are real (two devices, an offline
    // retry), and an orphan AL beside a newer non-AL winner must not count. The window is this year, next January,
    // and the last days of the December BEFORE: never counted here, but they can share a Spare week with this
    // January's first days, and the week's four is spent in date order.
    const inWindow = (/** @type {{ date?: unknown }|null|undefined} */ o) => {
        const d = o?.date;
        return typeof d === 'string' && (d.startsWith(yearStr) || d.startsWith(nextJanuary)
            || (d >= `${y - 1}-12-26` && d.startsWith(`${y - 1}-12-`)));
    };
    const winnerByDate = winnersByDate(overrides.filter(inWindow), member.name);
    for (const [date, winner] of winnerByDate) {
        if (winner.type !== 'annual_leave') continue;
        // Asked of the WINNER, so an orphaned copy carrying a stale `leaveYear` cannot move a day.
        if (leaveYearOf({ ...winner, date }) !== y) continue;
        if (!consumesEntitlement(member, date, winnerByDate)) continue;
        out.add(date);
    }
    return out;
}

/**
 * Where a member stands on annual leave for a year: on or before `todayStr` TAKEN, after it BOOKED; both
 * consume. `remaining` may be NEGATIVE ("N over allowance"), never clamped.
 * @param {object} args
 * @param {Array<{memberName?:string, type?:string, date?:string}>} args.overrides
 * @param {TeamMember|null|undefined} args.member
 * @param {string|number} args.year
 * @param {string} args.todayStr `YYYY-MM-DD` — passed in, never read from a clock
 * @returns {{entitlement:number|null, taken:number, booked:number, remaining:number|null}}
 *   entitlement/remaining are null when there is no entitlement on record: render neither.
 */
export function alPosition({ overrides, member, year, todayStr }) {
    const entitlement = entitlementFor(member, year, overrides);
    const dates = countedAlDates({ overrides, member, year });

    let taken = 0;
    let booked = 0;
    for (const d of dates) {
        if (d <= todayStr) taken++;
        else booked++;
    }
    // No entitlement stays null, or `null - 1 - 0` renders as a real figure. Taken and booked are facts about
    // recorded days, whatever the entitlement.
    if (entitlement === null) return { entitlement: null, taken, booked, remaining: null };
    return { entitlement, taken, booked, remaining: entitlement - taken - booked };
}

/**
 * How a `remaining` figure is SHOWN on every surface. OVER, NOT MINUS (owner): past the allowance the figure
 * loses its minus and the words say "over" ("-16 REMAINING" reads as an error code). Tones: 0 or over `none`,
 * 1–5 `low`, more `ok`.
 * @param {number} remaining entitlement less taken and booked — may be negative
 * @returns {{ tone: 'none'|'low'|'ok', over: boolean, figure: string, label: 'Remaining'|'Over', short: 'left'|'over' }}
 *   `figure` never has a minus; `label` is its caption; `short` the word after it on a chip ("12 left")
 */
export function balanceFace(remaining) {
    // No figure: a dash, never "0 left". Every caller tests for null first; this holds the line for one that does not.
    if (typeof remaining !== 'number' || !Number.isFinite(remaining)) return { tone: 'none', over: false, figure: '—', label: 'Remaining', short: 'left' };
    const over = remaining < 0;
    return {
        tone: remaining <= 0 ? 'none' : remaining <= 5 ? 'low' : 'ok',
        over,
        figure: String(Math.abs(remaining)),
        label: over ? 'Over' : 'Remaining',
        short: over ? 'over' : 'left',
    };
}

/**
 * The January leave days that may come out of the PREVIOUS year's allowance, grouped by January, with both
 * years' positions (leave-year.js has the owner's decisions). Listed when the WINNING record is AL on an offered
 * January and the day spends leave. `prevOpen` is the cap: a day moves back only while the previous year has a
 * day left, or stays at 0 or above once moved (`movesBackWithin`); a moved day may always move forward. No
 * entitlement on record for either year → left out.
 * @param {{ overrides: any[], member: any, todayStr: string }} args
 * @returns {Array<{ january: number, prev: number,
 *                   days: Array<{ date: string, from: number }>,
 *                   positions: Record<number, ReturnType<typeof alPosition>>,
 *                   prevOpen: boolean }>}
 */
export function leaveYearChoices({ overrides, member, todayStr }) {
    /** @type {any[]} */
    const out = [];
    if (!member || !Array.isArray(overrides)) return out;
    const winners = winningEntriesOfType(overrides, member.name, 'annual_leave');
    for (const january of offeredJanuaries(todayStr)) {
        const prefix = `${january}-01-`;
        const inJanuary = winners.filter(o => o.date.startsWith(prefix));
        // EVERY winning leave day, not January's alone: a Spare week over New Year spends its four in date order
        // from the December days.
        const byDate = new Map(winners.map(o => [o.date, o]));
        const days = inJanuary
            .filter(o => consumesEntitlement(member, o.date, byDate))
            .map(o => ({ date: o.date, from: leaveYearOf(o) }));
        if (!days.length) continue;
        const prev = january - 1;
        const prevPos = alPosition({ overrides, member, year: prev, todayStr });
        const ownPos  = alPosition({ overrides, member, year: january, todayStr });
        if (prevPos.remaining === null || ownPos.remaining === null) continue;
        out.push({ january, prev, days, positions: { [prev]: prevPos, [january]: ownPos },
                   prevOpen: prevPos.remaining >= 1 || movesBackWithin(overrides, member, inJanuary, days, prev, todayStr) });
    }
    return out;
}

/**
 * With the earlier year's figure at 0 or under, can one more January day still move back? It can when the move
 * itself brings that year's Boxing Day day in lieu in (`boxingDayLieuYear`; owner decision: "a January day charged
 * back included"). Asked by TRYING the move on the first day still on its own year, and allowed when the earlier
 * year stays at 0 or above (owner decision). The later year loses the carried day and the day's cost together,
 * so its figure does not move.
 * @param {any[]} overrides @param {TeamMember} member @param {any[]} inJanuary the January's winning leave records
 * @param {Array<{date: string, from: number}>} days the days listed @param {number} prev @param {string} todayStr
 * @returns {boolean}
 */
function movesBackWithin(overrides, member, inJanuary, days, prev, todayStr) {
    const next = days.find(d => d.from !== prev);
    const winner = next && inJanuary.find(o => o.date === next.date);
    if (!winner) return false;
    const moved = overrides.map(o => (o === winner ? { ...o, leaveYear: prev } : o));
    const after = alPosition({ overrides: moved, member, year: prev, todayStr }).remaining;
    return after !== null && after >= 0;
}

/**
 * A Dispatcher's entitlement as `{ base, lieu, boxingDay }`, or `null` for anybody else or no entitlement.
 * NOT `entitlement - 22`: that gives a mid-year joiner "22 base + -8 BH lieu". The parts are derived from
 * `entitlementFor`; `al-entitlement.test.mjs` pins `base + lieu + boxingDay === entitlement`. `proRated` lets the
 * caption explain a "12 base".
 * A FIGURE FROM THE CLERKS' SHEET (owner decision) splits the same way (lieu = what it exceeds the base by;
 * below the base, all base) — except in a JOINING year, where it is never split: the gap to the code's
 * pro-rating is the clerks' arithmetic, not a bank holiday worked.
 * @param {{ member: any, year: number|string, overrides: any[] }} args
 * @returns {{ base: number, lieu: number, boxingDay: number, boxingDayYears: number[], proRated: boolean, fromSheet: boolean } | null}
 */
export function dispatcherBreakdown({ member, year, overrides }) {
    const y = parseInt(String(year), 10);
    // The grade that decides the YEAR (owner decision), not `role` today: the figure `entitlementFor` returns is
    // a Dispatcher's only then.
    if (!member || allowanceRole(member, y) !== 'Dispatcher') return null;
    const entitlement = entitlementFor(member, y, overrides);
    // Without this, `entitlement - base` would invent a lieu count from null.
    if (entitlement === null) return null;

    // A BOXING DAY IN LIEU IS NOT A BANK-HOLIDAY DAY, so it stays out of `lieu`, which is read off the total.
    const split = boxingDayLieuSplit(member, y, overrides);
    const boxingDay = split.carried + split.late;
    const proRated = member.proRatedAL?.[y] !== undefined;
    const fromSheet = allowanceSource(member, y) === 'sheet';
    // A JOINING YEAR'S STORED FIGURE IS ALL BASE (above).
    if (fromSheet && proRated) {
        return { base: entitlement - boxingDay, lieu: 0, boxingDay, boxingDayYears: boxingDayYearsOf(y, split), proRated: true, fromSheet };
    }
    // The figure getALEntitlement starts from; a stored figure below it is all base.
    const base = Math.min(dispatcherBaseAL(member, y), fromSheet ? entitlement - boxingDay : Infinity);
    return { base, lieu: entitlement - base - boxingDay, boxingDay, boxingDayYears: boxingDayYearsOf(y, split),
        proRated: proRated && base === dispatcherBaseAL(member, y), fromSheet };
}

/**
 * The one line explaining what an entitlement is made of, or `null` for the plain contract figure — printed by
 * the Admin banner and the Calendar's leave panel alike.
 * A Dispatcher with credited `lieuDays`: `22 + 2 days in lieu for bank holidays worked`, `(pro-rated)` in a
 * joining year, `+ 1 for working Boxing Day 2026` when earned. Anybody else: a line only when the figure differs
 * from the grade's. Never "+ 0 for bank holidays worked": the app counts none (al-contract.js).
 * A FIGURE FROM THE CLERKS' SHEET that differs says so (owner decision); one the page could not REFRESH
 * (`sheetLastChecked`) says "…when last checked", because the plain words claim the sheet's figure NOW.
 * THE LINE NAMES THE BOXING DAY'S YEAR: under 2027, "for working Boxing Day" alone reads as one yet to happen.
 * @param {{ member: any, year: number|string, overrides: any[], sheetLastChecked?: boolean }} args
 * @returns {string|null}
 */
export function entitlementNote({ member, year, overrides, sheetLastChecked = false }) {
    if (!member) return null;
    const split = dispatcherBreakdown({ member, year, overrides });
    if (split && split.lieu > 0) {
        const parts = [`${split.base}${split.proRated ? ' (pro-rated)' : ''}`,
            `${split.lieu} ${split.lieu === 1 ? 'day' : 'days'} in lieu for bank holidays worked`];
        for (const by of split.boxingDayYears) parts.push(`1 for working Boxing Day ${by}${lateWords(by, year)}`);
        // This branch returns before the words below, so "when last checked" must be said here too.
        return parts.join(' + ') + (split.fromSheet && sheetLastChecked ? ', from the clerks’ leave sheet when last checked' : '');
    }
    if (entitlementFor(member, year, overrides) === null) return null;
    const y = parseInt(String(year), 10);
    /** @type {string[]} */ const parts = [];
    const source = allowanceSource(member, y);
    const grade = gradeAllowance(member, y);
    // The start date's year, or one the member table pro-rates.
    const joining = (member.startDate instanceof Date && member.startDate.getFullYear() === y) || member.proRatedAL?.[y] !== undefined;
    if (source === 'sheet') {
        const stored = storedAllowance(member.name, y);
        if (stored !== grade) parts.push(`${joining && grade !== null && stored !== null && stored < grade ? `Pro-rated for starting part way through ${y}, from` : 'From'} the clerks’ leave sheet${sheetLastChecked ? ' when last checked' : ''}`);
    } else if (source === 'joining') parts.push(`Pro-rated for starting part way through ${y}`);
    for (const by of boxingDayYearsOf(y, boxingDayLieuSplit(member, y, overrides))) {
        parts.push(`${parts.length ? 'includes' : 'Includes'} 1 day in lieu for working Boxing Day ${by}${lateWords(by, y)}`);
    }
    return parts.length ? parts.join('; ') : null;
}

/** The Boxing Days whose day in lieu `year` holds, oldest first. @param {number} year @param {{carried: number, late: number}} split */
function boxingDayYearsOf(year, split) {
    return [...(split.carried ? [boxingDayForAllowance(year)] : []), ...(split.late ? [year] : [])];
}

/** A day in lieu spent in its own year says so, or it reads as one earned for the year after.
 *  @param {number} boxingYear @param {number|string} year */
function lateWords(boxingYear, year) {
    return boxingYear === Number(year) ? ', taken on leave after it that December' : '';
}

/**
 * The member's overrides of one `type`, ascending by date. **Resolve the winner FIRST, then ask what it is**:
 * filtering the raw collection lists an orphan `annual_leave` under a NEWER `shift` as leave, and disagrees with
 * the banner.
 * @param {Array<any>} overrides every override the page holds
 * @param {string} memberName
 * @param {string} type `'annual_leave'` | `'sick'` | …
 * @returns {Array<any>}
 */
export function winningEntriesOfType(overrides, memberName, type) {
    if (!Array.isArray(overrides)) return [];
    return [...winnersByDate(overrides, memberName).values()]
        .filter(o => o.type === type)
        .sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : 0);
}

/**
 * SINGLE SOURCE: is `dateStr` a WORKING day for the member? For every AL/absence range operation, previews and
 * writes alike, which must not disagree. Sunday → never; an override → worked iff its value is not a rest
 * shift; else the base shift.
 * @param {TeamMember|null|undefined} memberObj
 * @param {string} dateStr  YYYY-MM-DD
 * @param {Map<string, any>|null} [ovByDate]  from buildMemberDateMap; absent means "no override"
 * @returns {boolean}
 */
export function isWorkingDate(memberObj, dateStr, ovByDate = null) {
    // Layer 3 of the Sunday rule (CLAUDE.md): `recordRangeOverrides` writes a range's leave or absence only on
    // days this calls worked (through `rangeWriteDates`), so neither is written on a Sunday.
    if (isSunday(dateStr)) return false;
    const ov = ovByDate && typeof ovByDate.get === 'function' ? ovByDate.get(dateStr) : null;
    // A Spare turn saved on 25 or 26 December is not work: the two days can never be spare days, in any year
    // (owner decision), so it is the rest day underneath.
    if (ov) return !isRestShift(ov.value) && !(ov.value === 'SPARE' && isChristmasRD(parseISODate(dateStr)));
    return !isRestShift(getBaseShift(memberObj, parseISODate(dateStr)));
}

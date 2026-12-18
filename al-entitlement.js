// @ts-check
/**
 * al-entitlement.js — Which annual-leave days count against a member's entitlement for a year, and where they
 * stand: taken, booked, remaining.
 *
 * ONE MODULE, NOT FOUR FILTERS: the existing-AL set feeding `projectAnnualLeaveOverage` built in four places
 * with different rules is how the banner and the save path came to disagree.
 *
 * **A Sunday never counts** — the read-side face of `SUNDAY_FORBIDDEN_TYPES`: a document that got past the
 * write paths cannot spend a day.
 * **A day whose BASE shift is a rest day never counts.** New dates pass `isWorkingDate`; an existing set that
 * kept rest days would raise a spurious "over entitlement" bar.
 * **A day before the member joined never counts — a rule of its own**: a record carrying its OWN evidence
 * (`replacedType`) is answered before the base is asked, so `isBeforeMemberStart` comes first (as the
 * calendar and al-leave-compare.js do; the test pins both halves).
 *
 * A January day carrying `leaveYear` counts against the year before (leave-year.js), so `countedAlDates`
 * reads the NEXT January too and counts every day to `leaveYearOf` its winning record — a date-prefix filter
 * would count a moved day twice.
 *
 * `alPosition` splits at `todayStr`: on or before today TAKEN, after BOOKED; both consume. The date is passed
 * in, keeping this pure and the boundary testable.
 */

import { getBaseShift, isChristmasRD } from './roster-data.js';
import { isSunday, parseISODate, formatISO } from './date-format.js';
import { getALEntitlement, dispatcherBaseAL, allowanceRole, gradeAllowance } from './al-contract.js';
import { storedAllowance } from './al-allowance-figures.js';
import { isRestShift, isContractedWorkOverride, contractEvidence, shouldReplaceOverride, isBeforeMemberStart, winnersByDate } from './override-utils.js';
import { leaveYearOf, offeredJanuaries } from './leave-year.js';
import { isChristmasClosureDate, boxingDayLieuDays, boxingDayForAllowance, allowanceYearsOf } from './christmas-leave.js';
import { roleOn } from './roster-roles.js';
/** @typedef {import('./roster-data.js').TeamMember} TeamMember */

/**
 * A member's WHOLE allowance for a year — the one door every surface reads. The contract figure
 * (`getALEntitlement`) plus the day in lieu for a worked Boxing Day, in the year it is SPENT
 * (`boxingDayLieuYear`). No entitlement stays `null`.
 * Not inside `getALEntitlement` because christmas-leave.js imports al-contract.js; christmas-leave.test.mjs
 * fails if any other module calls `getALEntitlement`, as a second door would leave the earned day out.
 * @param {TeamMember|null|undefined} member  teamMembers entry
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
 * WHERE A YEAR'S ALLOWANCE COMES FROM — one answer, decided here, that every surface and test reads instead of
 * working it out again (an outside audit of v29.65 asked for the source to be a property of the calculation):
 *   'sheet'    — the clerks' leave sheet, confirmed on Operations (`alAllowances`), replaces the code's figure;
 *   'joining'  — the member table's own figure for a joining year (`proRatedAL`), typed by hand;
 *   'contract' — the grade's figure, with a Dispatcher's credited `lieuDays`;
 *   null       — no allowance on record (`entitlementFor` is null).
 * A day in lieu for a worked Boxing Day is added on top of any of the three (`boxingDayLieuSplit`). Whether a sheet
 * figure is fresh or this device's last copy belongs to the page's READ, not the year, so it stays the caller's
 * (`entitlementNote`'s `sheetLastChecked`).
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
 * `null` (owner, 25 Nov 2026). Valid for a year from 27 December and SPENT WHERE IT IS NEEDED: its own year
 * when leave from 27 December on (a January day charged back included) is more than the year's allowance
 * covers without it; otherwise the next year, to 31 December. The year's own leave goes FIRST (unused leave
 * is lost; the day in lieu keeps). Derived, never stored.
 * THE COST IS A CHAIN, AND EVERY SURFACE MUST READ IT WHOLE: each year depends on the day carried from the
 * Boxing Day before, back to the first Christmas these rules apply to, so a surface needs the member's
 * records from then on. Every grade alike, Dispatchers included (owner, 29 Nov 2026).
 * @param {TeamMember|null|undefined} member  teamMembers entry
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
 * `year`'s Boxing Day days in lieu (0–2): what `entitlementFor` adds. The leave sheet's comparison takes it
 * off to compare the contract alone (al-leave-compare.js → `allowanceSet`), as a stored figure never holds
 * it. @param {TeamMember|null|undefined} member @param {number|string} year @param {Array<any>} [overrides]
 * @returns {number}
 */
export function boxingDayLieuIn(member, year, overrides = []) {
    const { carried, late } = boxingDayLieuSplit(member, year, overrides);
    return carried + late;
}

/**
 * EVERY YEAR WHOSE ALLOWANCE A CHANGE TO RECORDS ON `dates` CAN MOVE, ascending — `allowanceYearsOf` and the
 * rest of the Boxing Day chain after it (admin audit, 16 Dec 2026). `allowanceYearsOf` names the date's year and
 * the next, but the chain does not stop there: December leave that moves year Y's day in lieu back into Y takes
 * Y+1's carried day, so Y+1 may spend its own Boxing Day's day in lieu itself, and Y+2 loses that one — on, a
 * year at a time, while each Boxing Day was WORKED. So a year is added while the Boxing Day before it earned a
 * day in lieu in any picture given (`boxingDayLieuDays`); a Boxing Day earns one only from a record, so it ends.
 * A year it names that nothing moved compares equal before and after, so naming one too many changes no answer.
 * @param {TeamMember|null|undefined} member @param {Iterable<string>} dates ISO dates of the changed records
 * @param {Array<Array<any>>} pictures the overrides before and after the change — a day earned in either counts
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
 * `entitlementFor` with and without it, so no second copy of the earning rule. A Dispatcher's bank holiday
 * earns nothing here (`lieuDays` is the clerks' figure).
 * A TOTAL across every year the day can reach (`allowanceYearsReached`, the whole Boxing Day chain): December
 * leave can move the day between years without lowering anything, and a chain cut short could hide a fall.
 * `written` defaults to leave; an absence takes it back the same way (`projectAbsenceRange`). Here because
 * the Absence writer's module (al-swapped-days.js) is imported by that one.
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
 * Does AL on this date consume `member`'s entitlement? Exported because BOTH halves of the overage projection
 * must ask: the week-grid save has no `isWorkingDate` filter, so it calls this.
 * @param {TeamMember|null|undefined} member the team-member object
 * @param {string} date ISO `YYYY-MM-DD`
 * @param {Map<string, any>|null} [ovByDate] the overrides in play, keyed by date. Omit only where
 *        there genuinely are none to hand — without it a swapped-in day reads as a rest day.
 * @returns {boolean}
 */
export function consumesEntitlement(member, date, ovByDate = null) {
    if (!costsWithoutSpareCap(member, date, ovByDate)) return false;
    // …AND A SPARE WEEK NEVER COSTS MORE THAN FOUR (owner, 21 Nov 2026), its days as rostered
    // (owner, 22 Nov 2026): `pastSpareWeekCap`.
    return !pastSpareWeekCap(member, date, ovByDate);
}

/**
 * The most leave one Spare week costs (owner, 21 Nov 2026): four days' work of 35 hours, rostered Monday to
 * Saturday, so a whole week off was charged six. Each day costs one; the week stops at four.
 * THE CAP FOLLOWS THE WEEK AS ROSTERED (owner, 22 Nov 2026), however many days a roster upload has since
 * named (`rosteredSpareDay`).
 */
export const SPARE_WEEK_MAX_DAYS = 4;

/**
 * Is the work under `date` still a SPARE turn? Read as `consumesEntitlement` reads it: a record's own
 * evidence first (`contractEvidence`), else the base. What the booking preview CALLS the day
 * (admin-al-spare-note.js) — not what the cap counts (`rosteredSpareDay`).
 * @param {TeamMember|null|undefined} member @param {string} date @param {Map<string, any>|null|undefined} ovByDate
 * @returns {boolean}
 */
export function spareUnderneath(member, date, ovByDate) {
    // CEA AND CES ONLY (owner, 21 Nov 2026). Their Spare week is four days' work of 35 hours, which is
    // what the cap is for; a Dispatcher's Spare days each cost one day, as they always did.
    const role = roleOn(member, parseISODate(date));
    if (role !== 'CEA' && role !== 'CES') return false;
    const ov = ovByDate && typeof ovByDate.get === 'function' ? ovByDate.get(date) : null;
    const evidence = contractEvidence(ov);
    // Evidence that SAYS something about the contract answers; an absence or leave carried as what was
    // replaced says nothing, so the base roster decides — as `costsWithoutSpareCap` reads the same day.
    if (evidence && evidence.type && isContractedWorkOverride({ type: evidence.type }) !== null) return evidence.type === 'spare_shift';
    return getBaseShift(member, parseISODate(date)) === 'SPARE';
}

/**
 * Is `date` in a SPARE WEEK as the base roster has it — the days the cap of four counts (owner, 22 Nov 2026)?
 * THE BASE ROSTER, NOT THE RECORD: leave over an assigned Spare day keeps only `replacedType: 'shift'`, like
 * any swapped-in day; the member's line knows the week was Spare. Read a day at a time, so partial Spare
 * lines, mid-week `rosterChanges` and 25/26 December (rest) behave. A Spare turn saved over a base working
 * day is NOT a Spare week.
 * CEA AND CES ONLY, BY THE GRADE HELD ON THE DAY (owner, 21 Nov 2026); a Dispatcher's Spare days each cost
 * one. Exported for the booking preview's Spare line.
 * @param {TeamMember|null|undefined} member @param {string} date
 * @returns {boolean}
 */
export function rosteredSpareDay(member, date) {
    const d = parseISODate(date);
    const role = roleOn(member, d);
    if (role !== 'CEA' && role !== 'CES') return false;
    return getBaseShift(member, d) === 'SPARE';
}

/**
 * Monday to Saturday of the week holding `date` (a Sunday never costs, so either week convention gives the
 * same days).
 * @param {string} date @returns {string[]}
 */
export function spareWeekDays(date) {
    const d = parseISODate(date);
    const monday = new Date(d.getFullYear(), d.getMonth(), d.getDate() - ((d.getDay() + 6) % 7));
    return Array.from({ length: 6 }, (_, i) => formatISO(new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + i)));
}

/**
 * Has this Spare week spent its four days BEFORE `date`? The first four leave days in date order cost one
 * each, the rest nothing (owner, 21 Nov 2026: "1 a day, at most 4"); only days that would cost on their own
 * count.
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
 * Would leave on `date` cost a day ON ITS OWN, ignoring the Spare cap? The cap asks this of earlier days, so
 * it cannot recurse.
 * @param {TeamMember|null|undefined} member @param {string} date @param {Map<string, any>|null|undefined} ovByDate
 * @returns {boolean}
 */
export function costsWithoutSpareCap(member, date, ovByDate) {
    if (!member || !date) return false;
    if (isSunday(date)) return false;
    // Before the member joined, nothing costs a day — a record's own evidence included (header).
    if (isBeforeMemberStart(member, parseISODate(date))) return false;
    // CHRISTMAS DAY AND BOXING DAY NEVER COST A DAY, FROM 2026 (owner, 5 Nov 2026): the station is closed.
    // For a DOCUMENT recorded there, including one over a swapped working day; derived Christmas leave never
    // reaches this. Earlier years keep their counts.
    if (isChristmasClosureDate(date)) return false;

    // The day is (or is about to be) AL-overridden, so the question is what is UNDERNEATH it.
    const ov = ovByDate && typeof ovByDate.get === 'function' ? ovByDate.get(date) : null;
    const base = getBaseShift(member, parseISODate(date));
    // AL has replaced what it covered, so `replacedType` is the only record of it — as for an ABSENCE
    // carrying a chain; any other override answers directly. Type alone classifies (no path keeps the
    // replaced VALUE; `correction` is always 'RD'). The BASE goes in too: Other/Spare on a base rest day is
    // rest-day working, free like RDW (owner, 10 Nov 2026).
    const contracted = isContractedWorkOverride(contractEvidence(ov), base);
    if (contracted !== null) return contracted;

    // No override information — the base roster decides. (Leave dated before the member joined
    // never gets this far: the start-date test above answers it, evidence or none.)
    return !isRestShift(base);
}

/**
 * The AL dates that consume `member`'s entitlement in `year`.
 * @param {object} args
 * @param {Array<{memberName?:string, type?:string, date?:string}>} args.overrides every override the
 *        page holds — filtered here, so no caller has to remember which fields matter. The AL docs
 *        among them carry `replacedType`, which is how a swapped-in day is still recognised as
 *        contracted work after the AL doc replaced the `shift` doc that said so.
 * @param {TeamMember|null|undefined} args.member the team-member OBJECT (needed for the base-shift lookup), not the name
 * @param {string|number} args.year calendar year — the year whose ALLOWANCE is being counted, which
 *        is why next January's moved days are in the answer and this January's moved days are not
 * @param {Set<string>|null} [args.exclude] dates to leave out because the caller is re-accounting
 *        them — the ones a batch is about to overwrite or delete. Omit for "everything on record". NO PRODUCTION
 *        CALLER PASSES IT (admin audit, 16 Dec 2026, D2): every save now counts the picture after it
 *        (`overridesAfterSave`); only a test reads it.
 * @returns {Set<string>} ISO dates, deduplicated
 */
export function countedAlDates({ overrides, member, year, exclude = null }) {
    const y = parseInt(String(year), 10);
    const yearStr = String(y);
    // Next January is read because a day there may come out of THIS year's allowance.
    const nextJanuary = `${y + 1}-01-`;
    const out = /** @type {Set<string>} */ (new Set());
    if (!member || !Array.isArray(overrides) || !Number.isFinite(y)) return out;

    // ONE WINNER PER DATE across ALL the member's overrides: duplicates are real (two devices, an offline
    // retry), and an orphan AL beside a newer non-AL winner must not count. `shouldReplaceOverride`, as
    // everywhere else.
    const winnerByDate = /** @type {Map<string, any>} */ (new Map());
    for (const o of overrides) {
        if (!o || o.memberName !== member.name) continue;
        // …and the last days of the December BEFORE, never counted here but possibly sharing a Spare
        // week with this January's first days: the week's four is spent in date order.
        if (!o.date) continue;
        const weekBefore = o.date >= `${y - 1}-12-26` && o.date.startsWith(`${y - 1}-12-`);
        if (!(o.date.startsWith(yearStr) || o.date.startsWith(nextJanuary) || weekBefore)) continue;
        if (exclude && exclude.has(o.date)) continue;
        if (shouldReplaceOverride(winnerByDate.get(o.date), o)) winnerByDate.set(o.date, o);
    }
    for (const [date, winner] of winnerByDate) {
        if (winner.type !== 'annual_leave') continue;
        // The year this day's ALLOWANCE is — its own, or the year before for a moved January day.
        // Asked of the WINNER, so an orphaned copy carrying a stale `leaveYear` cannot move a day.
        if (leaveYearOf({ ...winner, date }) !== y) continue;
        if (!consumesEntitlement(member, date, winnerByDate)) continue;
        out.add(date);
    }
    return out;
}

/**
 * Where a member stands on annual leave for a year. `remaining` may be NEGATIVE — over-booked is a real state
 * the banner shows as "N over allowance", never clamped.
 * @param {object} args
 * @param {Array<{memberName?:string, type?:string, date?:string}>} args.overrides
 * @param {TeamMember|null|undefined} args.member the team-member object
 * @param {string|number} args.year
 * @param {string} args.todayStr today as `YYYY-MM-DD` — passed in, never read from a clock
 * @returns {{entitlement:number|null, taken:number, booked:number, remaining:number|null}}
 *   entitlement/remaining are null when the role has no entitlement on record — render neither.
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
    // NO ENTITLEMENT ON RECORD PROPAGATES AS null, IT DOES NOT BECOME A NUMBER. `entitlement - taken
    // - booked` on null is `0 - 1 - 0`, an invented figure rendered as confidently as a real one.
    // Taken and booked are still counted: they are facts about recorded days, whatever the entitlement.
    if (entitlement === null) return { entitlement: null, taken, booked, remaining: null };
    return { entitlement, taken, booked, remaining: entitlement - taken - booked };
}

/**
 * How a `remaining` figure is SHOWN on every surface. OVER, NOT MINUS (owner): past the allowance the figure
 * loses its minus and the words say "over" ("-16 REMAINING" read as an error code), same red. Tones: 0 or
 * over `none`, 1–5 `low`, more `ok`. Give it a number — null means no entitlement and the caller shows no
 * figure.
 * @param {number} remaining entitlement less taken and booked — may be negative
 * @returns {{ tone: 'none'|'low'|'ok', over: boolean, figure: string, label: 'Remaining'|'Over', short: 'left'|'over' }}
 *   `figure` the number to print (never with a minus); `label` the figure's caption ("Remaining" /
 *   "Over"); `short` the word after it where the space is a chip's ("12 left" / "3 over").
 */
export function balanceFace(remaining) {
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
 * years' positions (leave-year.js has the owner's decisions). Listed when the WINNING record is AL on an
 * offered January and the day spends leave. `prevOpen` is the cap: a day moves back only while the previous
 * year has a day left — or stays at 0 or above once moved, its Boxing Day day in lieu counted
 * (`movesBackWithin`); a moved day may always move forward. Positions come from `alPosition`, as the
 * banner's. No entitlement on record for either year → left out.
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
        // The winners are all annual leave, so this map is exactly what `consumesEntitlement` reads.
        // It holds EVERY winning leave day, not January's alone: a Spare week over New Year spends its
        // four in date order from the December days (as `countedAlDates` reads the December before).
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
 * With the earlier year's figure at 0 (or under), can one more January day still move back (admin audit,
 * 16 Dec 2026, B2)? It can when the move itself brings that year's Boxing Day day in lieu in: a day charged
 * back is leave after 27 December in the earlier year's allowance, so it can spend the day in lieu there
 * (`boxingDayLieuYear`; owner, 25 Nov 2026: "a January day charged back included"). Asked by TRYING the move
 * — the first day still on its own year, `leaveYear` set on its winning record — and allowed when the earlier
 * year stays at 0 or above (owner's call taken as recommended). The later year loses that carried day and
 * the day's cost together, so its figure does not move. No day left to move → nothing to allow.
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
 * `lieu` is the clerks' bank-holiday days in lieu (`dispatcherLieuDays`).
 * NOT `entitlement - 22`: that gave a mid-year joiner "22 base + -8 BH lieu". The parts are DERIVED from
 * `entitlementFor`; `al-entitlement.test.mjs` pins `base + lieu + boxingDay === entitlement`. `proRated` lets
 * the caption explain a "12 base".
 * A FIGURE FROM THE CLERKS' SHEET (owner, 30 Nov 2026) splits the same way (lieu = what it exceeds the base
 * by; below the base, all base, `fromSheet`) — except in a JOINING year, where it is never split: the gap to
 * the code's pro-rating is the clerks' arithmetic, not a bank holiday worked.
 * @param {{ member: any, year: number|string, overrides: any[] }} args
 * @returns {{ base: number, lieu: number, boxingDay: number, boxingDayYears: number[], proRated: boolean, fromSheet: boolean } | null}
 */
export function dispatcherBreakdown({ member, year, overrides }) {
    const y = parseInt(String(year), 10);
    // The grade that decides the YEAR (al-contract.js, owner 16 Nov 2026), not `role` today: the caption
    // must split the figure `entitlementFor` returns, and that figure is a Dispatcher's only then.
    if (!member || allowanceRole(member, y) !== 'Dispatcher') return null;
    const entitlement = entitlementFor(member, y, overrides);
    // A year before the Dispatcher joined has no entitlement on record (getALEntitlement), so there
    // is nothing to split — without this, `entitlement - base` would invent a lieu count from null.
    if (entitlement === null) return null;

    // A BOXING DAY IN LIEU IS NOT A BANK-HOLIDAY DAY (it is the app's own rule, christmas-leave.js), so it
    // stays out of `lieu`, which is read off the total.
    const split = boxingDayLieuSplit(member, y, overrides);
    const boxingDay = split.carried + split.late;
    const proRated = member.proRatedAL?.[y] !== undefined;
    const fromSheet = allowanceSource(member, y) === 'sheet';
    // A JOINING YEAR'S STORED FIGURE IS ALL BASE (30 Nov 2026): a sheet 13 beside the code's 12 is the
    // clerks' joiner figure, not a day in lieu nobody credited.
    if (fromSheet && proRated) {
        return { base: entitlement - boxingDay, lieu: 0, boxingDay, boxingDayYears: boxingDayYearsOf(y, split), proRated: true, fromSheet };
    }
    // The figure getALEntitlement starts from — one formula; a stored figure below it is all base (above).
    const base = Math.min(dispatcherBaseAL(member, y), fromSheet ? entitlement - boxingDay : Infinity);
    return { base, lieu: entitlement - base - boxingDay, boxingDay, boxingDayYears: boxingDayYearsOf(y, split),
        proRated: proRated && base === dispatcherBaseAL(member, y), fromSheet };
}

/**
 * The one line explaining what an entitlement is made of, or `null` for the plain contract figure — printed
 * by the Admin banner and the Calendar's leave panel alike.
 * A Dispatcher with credited `lieuDays`: `22 + 2 days in lieu for bank holidays worked`, `(pro-rated)` in a
 * joining year, `+ 1 for working Boxing Day 2026` when earned — words, not abbreviations. Anybody else: a
 * line only when the figure differs from the grade's (a joining year, a Boxing Day earned). Never "+ 0 for
 * bank holidays worked": the app counts none (al-contract.js).
 * A FIGURE FROM THE CLERKS' SHEET that differs says so ("From the clerks’ leave sheet"; owner, 30 Nov 2026).
 * One the page could not REFRESH (`sheetLastChecked`) says "…when last checked" — the plain words claim the
 * sheet's figure NOW.
 * THE LINE NAMES THE BOXING DAY'S YEAR: under 2027, "for working Boxing Day" alone reads as one yet to happen
 * (`lateWords`).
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
        // The sheet's figure the page could not refresh says so here too (review, 1 Dec 2026): this branch returned
        // before the words below, so a Dispatcher's line claimed the sheet's figure NOW.
        return parts.join(' + ') + (split.fromSheet && sheetLastChecked ? ', from the clerks’ leave sheet when last checked' : '');
    }
    if (entitlementFor(member, year, overrides) === null) return null;
    const y = parseInt(String(year), 10);
    /** @type {string[]} */ const parts = [];
    const source = allowanceSource(member, y);
    const grade = gradeAllowance(member, y);
    // A joining year: the start date's, or a year the member table pro-rates (a Dispatcher joiner's split above).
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

/** A day in lieu spent in its own year says so: under that year's allowance, "for working Boxing Day 2026" alone
 *  would read as a day earned for the year after. @param {number} boxingYear @param {number|string} year */
function lateWords(boxingYear, year) {
    return boxingYear === Number(year) ? ', taken on leave after it that December' : '';
}

/**
 * The member's overrides of one `type` AFTER resolving which document wins each date. Filtering the raw
 * collection lists an orphan `annual_leave` under a NEWER `shift` as leave, while the banner correctly leaves
 * it out. **Resolve the winner FIRST, then ask what it is.**
 * @param {Array<any>} overrides every override the page holds
 * @param {string} memberName
 * @param {string} type `'annual_leave'` | `'sick'` | …
 * @returns {Array<any>} the winning documents of that type, ascending by date
 */
export function winningEntriesOfType(overrides, memberName, type) {
    if (!Array.isArray(overrides)) return [];
    return [...winnersByDate(overrides, memberName).values()]
        .filter(o => o.type === type)
        .sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : 0);
}

/**
 * SINGLE SOURCE: is `dateStr` a WORKING day for the member? For every AL/absence range operation — previews
 * and save/write paths alike, which must not disagree (RDW over a base rest day, say). Sunday → never; an
 * override → worked iff its value is not a rest shift; else the base shift.
 * @param {TeamMember|null|undefined} memberObj  teamMembers entry
 * @param {string} dateStr  YYYY-MM-DD
 * @param {Map<string, any>|null} [ovByDate]  from buildMemberDateMap. Omit only where there are none to
 *        hand — like `consumesEntitlement`'s, an absent map means "no override", never a crash.
 * @returns {boolean}
 */
export function isWorkingDate(memberObj, dateStr, ovByDate = null) {
    // Layer 3 of the Sunday rule (CLAUDE.md): `recordRangeOverrides` writes a range's leave or absence only on the days
    // this calls worked (through `rangeWriteDates`), so neither is written on a Sunday — both are in
    // `SUNDAY_FORBIDDEN_TYPES` (override-utils.js).
    if (isSunday(dateStr)) return false;
    const ov = ovByDate && typeof ovByDate.get === 'function' ? ovByDate.get(dateStr) : null;
    // A Spare turn saved on 25 or 26 December is not work: the two days can never be spare days, in
    // any year (owner, 19 Nov 2026), so it is the rest day underneath.
    if (ov) return !isRestShift(ov.value) && !(ov.value === 'SPARE' && isChristmasRD(parseISODate(dateStr)));
    return !isRestShift(getBaseShift(memberObj, parseISODate(dateStr)));
}

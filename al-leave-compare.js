// @ts-check
/**
 * al-leave-compare.js — the clerks' leave sheet beside what the app holds, person by person and day by day
 * (docs/DECISIONS.md → The annual leave uploader, phase 1). It DECIDES and writes nothing: "where do the app
 * and the sheet disagree, and why" (AL_WORKBOOK.md §11). Pure; one member's plain-object records at a time.
 *
 * ── THE APP'S OWN RULES, NEVER A RESTATEMENT ── (an early plan's own table got Admin's rules wrong three
 * times.) A day's COST is `consumesEntitlement` on the winning record (`shouldReplaceOverride`); an
 * unrecorded day is `projectAlBooking` (Admin's own question — al-leave-compare.test.mjs pins the two
 * together); standing is `alPosition`; what the app SHOWS is `resolveDayShift`.
 *
 * ── WHAT EACH STATE MEANS ── For every `leave` day on the sheet (counted or not — a misspelt day is still
 * leave, owner decision):
 *   match         the app holds leave there, it costs a day, from the same year's allowance
 *   not-in-app    nothing recorded, and the pattern has them working: the app is a day short
 *   rest-day      nothing recorded, on a rest day — asked whether it was a swapped day where the swap rule
 *                 asks (`swapDecisionDates`, al-swapped-days.js; the range card skips such a day and the week
 *                 grid warns, but the uploader keeps the question)
 *   free-in-app   leave recorded, costing nothing (a rest day; asked about by the same rule)
 *   spare-week    leave on a Spare day past its week's four, costing nothing (owner decision) — explained,
 *                 not "needs a look" (AL_WORKBOOK.md §10 question 17)
 *   other-year    leave that costs a day, charged to the other year's allowance (leave-year.js)
 *   carried       an other-year day the sheet pays for with a day carried forward (below)
 *   differs       a shift, an absence or a rest day recorded instead
 *   worked        RDW, an Other day or a Spare turn recorded there — work, and pay evidence
 *   before-start  before the member's start date, where the app shows and counts nothing
 * On `differs` the Save asks "was it leave?" (al-leave-plan.js; owner decision) for an ABSENCE the
 * Calendar draws (`absenceQuestion`) and a timed SHIFT it draws (`shiftQuestion`) — manual, or a roster
 * upload's in a week already worked (`roster-week`: the next upload would put it back). NOT for a record
 * NEWER THAN THE SHEET (`newerRecord`, or either time unknown) — the sheet could not know of it. Chip, count
 * and "Needs a look" are unchanged; the rest are changed in Admin.
 * A Sunday the sheet marks (`sunday-tag`, or a counted plain name) is `sunday`, with what the app and the
 * pattern say (AL_WORKBOOK.md §4).
 * App-only leave comes from a separate pass over the member's records. Leave after the sheet's last date is
 * `beyond`. A NEXT-January day left on its own year is next year's sheet's, not a difference (it once flagged
 * everyone who booked January in December).
 *
 * ── APP-ONLY LEAVE: WHETHER A SAVE MAY REMOVE IT (owner decision) ── "The workbook is the highest
 * authority", but only where the sheet COULD have held the day. Each app-only day's `removal` verdict, the
 * first that applies:
 *   newer        written AFTER the clerks last saved (or unknown): the sheet may not have it yet. Kept.
 *                (`createdAt` is the LAST write — keeps a little more than it must, the safe side.)
 *   other-year   charged or moved (`leaveYear`) to another year: that year's sheet judges it. Kept.
 *   no-totals    the person has no totals row (AL_WORKBOOK.md §8 defect 10): any day may be over-quota. Kept, all.
 *   undated      the person has undated over-quota days: any day may be one. Kept, all.
 *   roster-week  written by the roster upload in a week not yet over (the next upload would restore it). Not yet;
 *                `afterWeek` is the verdict it falls to after (`remove`, or `replaced`), so its words never say more.
 *   replaced     recorded over something (`replacedType`, often a swap — the only record of it). ASKED per day, never
 *                removed unasked; logged with what it replaced, so Undo restores it whole (`planPerson`; `planUndo`).
 *   remove       none of the above: a confirmed Save removes it.
 * `roster-week` COMES AFTER EVERY REASON THAT KEEPS A DAY FOR GOOD, so a week's end can only
 * make a day removable or asked; still ahead of `replaced`, since the next upload would restore it whatever
 * is answered. Every leave record on the day goes with a removal (`rows`), so a roster copy cannot surface.
 *
 * ── "AGREE" MEANS THE FIGURES AGREE ── The gap between the sheet's corrected figure and the app's is the sum
 * of reasons, each a chip: the allowance, the NEEDS_A_LOOK day states, app-only leave costing this year,
 * `beyond`, undated days. A person needs a look when any is present — and, as a safety net, whenever the
 * figures differ at all (`counts.figures`).
 * THE CARRY-OVER IS AN EXPLAINED DIFFERENCE (AL_WORKBOOK.md §9): the sheet adds carried days to this year's
 * allowance; the app takes the same January days from LAST year's (leave-year.js). So that many moved-back
 * days are `carried`, and come off the sheet's allowance before comparing.
 *
 * ── AN ALLOWANCE THAT DIFFERS CAN BE SET FROM THE SHEET (owner decision) ── The sheet's CONTRACT figure
 * is `sheet.allowance − sheet.joinerReduction` (carries are per day; a Boxing Day day in lieu is the app's
 * own addition). `allowanceSet` sets it against `entitlementFor` less the Boxing Day days, and the Save can
 * store it (`alAllowances`, al-contract.js); stored, the same sheet no longer differs on it.
 * NEVER WHERE THE APP ADDS A BOXING DAY'S DAY ITSELF (`blocked: 'boxing-day'`): whether the sheet's column
 * holds that day is unknown (AL_WORKBOOK.md §10 question 13), and storing could count it twice — so it is
 * shown, not offered. Nor a figure the rules would refuse (`blocked: 'range'`).
 */

import { getBaseShift, isOtherStaff } from './roster-data.js';
import { parseISODate, isSunday } from './date-format.js';
import { isBeforeMemberStart, isOverrideDisplaySuppressed, isChristmasOrBoxingDay, tsToMillis, winnersByDate } from './override-utils.js';
import { consumesEntitlement, costsWithoutSpareCap, alPosition, entitlementFor, entitlementNote, countedAlDates, boxingDayLieuIn } from './al-entitlement.js';
import { allowanceRole, gradeAllowance } from './al-contract.js';
import { storedAllowance, ALLOWANCE_YEARS, ALLOWANCE_MAX } from './al-allowance-figures.js';
import { projectAlBooking } from './admin-al-projection.js';
import { isChristmasLeaveDay, resolveDayShift } from './christmas-leave.js';
import { leaveYearOf } from './leave-year.js';
import { usedRow } from './al-leave-file.js';
/** @typedef {import('./roster-data.js').TeamMember} TeamMember */

/** The states a sheet day can be in, in the order the card lists them. */
export const DAY_STATES = Object.freeze(['not-in-app', 'rest-day', 'free-in-app', 'other-year', 'differs', 'worked',
    'before-start', 'carried', 'match', 'spare-week', 'sunday']);
/** The day states that need somebody to look: every one where the sheet and the app count the day differently. */
export const NEEDS_A_LOOK = Object.freeze(['not-in-app', 'rest-day', 'free-in-app', 'other-year', 'differs', 'worked',
    'before-start']);
/** Every count a person (and the whole file) carries: the day states, then the reasons that are not days. */
export const COUNT_KEYS = Object.freeze([...DAY_STATES, 'app-only', 'beyond', 'undated', 'figures']);
/** Why a Save may or may not remove an app-only day, in the order they are asked (header). */
export const REMOVAL_VERDICTS = Object.freeze(['newer', 'other-year', 'no-totals', 'undated', 'roster-week', 'replaced', 'remove']);
/** Work recorded on a day: never overwritten by an upload, because it is pay evidence (DECISIONS.md → The annual leave uploader). */
const WORK_TYPES = new Set(['rdw', 'other', 'spare_shift']);
/**
 * A timed shift's value, "HH:MM-HH:MM" — the only shift a Save may write leave over (header). Bounded
 * exactly as firestore.rules' overrides create rule bounds a shift's value, so a legacy "25:00-26:00"
 * that the Undo's put-back would be refused is never asked about (al-leave-log.js → `planUndo`).
 */
export const TIMED_SHIFT = /^([01][0-9]|2[0-3]):[0-5][0-9]-([01][0-9]|2[0-3]):[0-5][0-9]$/;

/**
 * Can the app record leave for this person in this year? `null` when it can; otherwise why not, as
 * one of the leave file's own codes (`NOT_IMPORTED_REASONS`). Stage 1 uses it to decide who goes in
 * the file at all; the card asks it again, because the roster may have changed since.
 * @param {TeamMember|null|undefined} member a teamMembers entry, or undefined when the name is not on the roster
 * @param {number} year
 * @returns {null|'leaver'|'manager'|'no-allowance'|'not-in-app'}
 */
export function leaveRecordability(member, year) {
    if (!member) return 'not-in-app';
    const allowance = entitlementFor(member, year);
    // Management is hidden as well, so it is asked first: a manager is not a leaver. And the YEAR
    // decides, not today's grade (owner decision: "role at the time"): a member who moved into
    // Management keeps the allowance of the graded post they held that year (`allowanceRole`), so that
    // year's leave is checked like anybody's. Only a year with no figure on record is a manager's.
    if (member.managerOnly || member.role === 'Management') return allowance === null ? 'manager' : null;
    // An Other Staff login is hidden too, and is not a leaver: the app holds no leave allowance for them.
    if (isOtherStaff(member)) return 'no-allowance';
    if (member.hidden) return 'leaver';
    if (allowance === null) return 'no-allowance';
    return null;
}

/**
 * @typedef {{ shift: string, rdwTime: string, fromPattern: boolean, type: string|null }} DrawnDay
 *   what the Calendar draws: `resolveDayShift`'s shift and time, whether that is the pattern itself
 *   (no record, or one no surface shows), and the type of the record it shows
 * @typedef {{ date: string, kind: string, foundIn: string, countedBySheet: boolean, state: string,
 *             app: { type: string, value: string, source: string|null }|null, pattern: string,
 *             drawn: DrawnDay, sheetYear: number, appYear: number|null, swapQuestion: boolean, absenceQuestion: boolean,
 *             shiftQuestion: boolean, newerRecord: boolean }} DayComparison
 *   `sheetYear` is the year whose allowance the sheet takes the day from: its own, but for a January day named
 *   only on a closed slot (al-leave-file.js → `paidByYearBefore`); `appYear` is the app's (null when it costs nothing);
 *   `swapQuestion` is true where the swap rule asks "was it a swapped working day?" (`swapDecisionDates`, header);
 *   `absenceQuestion` where a `differs` day's record is an absence the Calendar draws, and
 *   `shiftQuestion` where it is a timed shift the Calendar draws, outside a roster week not yet worked (header);
 *   both only for a record written before the clerks saved their copy — `newerRecord` is a day that would be
 *   asked but for that (header)
 * @typedef {{ name: string, grade: string, sheet: { allowance: number, carriedForward: number, used: number,
 *             columnE: number, remaining: number, corrected: number, undated: number, joinerReduction: number, countedTwice: number,
 *             typedUsed: { typed: number, counted: number }|null, doubleSlots: string[] }|null,
 *             app: { entitlement: number|null, taken: number, booked: number, remaining: number|null, note: string|null },
 *             allowanceDiffers: boolean, carried: number, days: DayComparison[],
 *             appOnly: Array<{ date: string, chargedTo: number|null, source: string|null, removal: string, afterWeek: string|null, rows: any[] }>, beyond: string[],
 *             counts: Record<string, number>, figuresGap: number, needsALook: boolean, otherRows: number,
 *             otherCarry: number[], allowanceSet: AllowanceSet|null }} PersonComparison
 * @typedef {{ year: number, sheet: number, app: number, stored: number|null, reason: 'lieu'|'joiner'|'other', lieu: number,
 *             blocked: null|'boxing-day'|'range' }} AllowanceSet
 *   where the allowance differs on the contract figure (header): the sheet's (`sheet`), the app's (`app`, the
 *   Boxing Day's day left out), the figure stored now (`stored`, null for none), why they differ in the sheet's
 *   own parts — a Dispatcher's `lieu` days over 22, a joiner's reduction, or neither — and why it cannot be set
 *   `app.note` is the app's own word on its allowance (`entitlementNote`); `figuresGap` is the sheet's
 *   corrected figure less the app's, 0 when either is missing
 */

/**
 * What the person's rulings say about the row their figures come from (al-leave-file.js header): a typed
 * Used and what the grid gives in its place, and each date a name sits in two slots — for the words.
 * @param {import('./al-leave-file.js').LeavePerson} person @param {number} row
 * @returns {{ typedUsed: { typed: number, counted: number }|null, doubleSlots: string[] }}
 */
function rulingsOn(person, row) {
    /** @type {{ typed: number, counted: number }|null} */ let typedUsed = null;
    /** @type {string[]} */ const doubleSlots = [];
    for (const r of person.rulings ?? []) {
        if (r.row !== row) continue;
        if (r.kind === 'typed-used') typedUsed = { typed: r.typed, counted: r.counted };
        else doubleSlots.push(r.date);
    }
    return { typedUsed, doubleSlots: doubleSlots.sort() };
}

/** A week start later than any date: asked with it, `removalVerdict` treats every week as worked (`afterWeek`). */
const WEEK_NEVER = '9999-12-31';

/**
 * The Sunday that starts the week holding `todayStr` — a week before it has been worked (header).
 * @param {string} todayStr @returns {string}
 */
function weekStartOf(todayStr) {
    const d = parseISODate(todayStr);
    d.setDate(d.getDate() - d.getDay());
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/**
 * May a Save remove this app-only day — and if not, why not (header, the order the owner's answers apply).
 * @param {{ rows: any[], date: string, year: number, clerksMs: number, undated: number, weekStart: string, noTotals?: boolean }} a
 *   `rows`: every leave record of the member's on the day; `noTotals`: the person has no totals row (header)
 * @returns {string} one of REMOVAL_VERDICTS
 */
export function removalVerdict({ rows, date, year, clerksMs, undated, weekStart, noTotals = false }) {
    // Unknown on either side (a record still being written, a copy of unknown age): kept, the safe side.
    if (!(clerksMs > 0) || rows.some(r => !(tsToMillis(r.createdAt) > 0) || tsToMillis(r.createdAt) >= clerksMs)) return 'newer';
    // A day moved to ANOTHER year on purpose is that year's, whatever it costs; one charged to this year on
    // purpose (a next-January day) is inside this sheet's dates and is judged like any other. This is the
    // whole test: a day is charged to another year only through its `leaveYear` (leave-year.js →
    // `leaveYearOf`), and a next-January day left on its own year never reaches this list (above), so a
    // `chargedTo` check beside it could never decide anything (mutation-checked).
    if (rows.some(r => r.leaveYear != null && r.leaveYear !== year)) return 'other-year';
    // No totals row, so no column E: the sheet cannot hold their over-quota leave, and cannot be the
    // authority on a day it had nowhere to put (header; AL_WORKBOOK.md §8 defect 10).
    if (noTotals) return 'no-totals';
    if (undated > 0) return 'undated';
    // After every reason that keeps a day for good, so the week's end can only make it removable or asked
    // about — which `afterWeek` says (header).
    if (date >= weekStart && rows.some(r => (r.source ?? '') === 'roster_import')) return 'roster-week';
    // LAST of the reasons, because it is the only one an answer can override: ahead of the four that keep a
    // day whatever is answered, it would offer to remove leave the sheet could never have held.
    if (rows.some(r => r.replacedType != null)) return 'replaced';
    return 'remove';
}

/**
 * One day of the sheet beside the app: what it is there, and what may be asked about it (header).
 * @param {{ d: any, member: any, winners: Map<string, any>, year: number, weekStart: string, clerksMs: number }} a
 * @returns {DayComparison}
 */
function compareSheetDay({ d, member, winners, year, weekStart, clerksMs }) {
    const { date, kind, foundIn, countedBySheet } = d;
    const ov = winners.get(date) ?? null, sheetYear = d.leaveYear ?? year;
    const day = parseISODate(date), pattern = getBaseShift(member, day);
    const drawn = drawnDay({ member, day, date, ov, pattern });
    const s = kind === 'leave' ? leaveDayState({ member, date, ov, winners, chargedTo: sheetYear })
        : { state: 'sunday', appYear: null, swapQuestion: false };
    // An absence the Calendar DRAWS (header): `drawn.type` is the record shown, so an absence on a
    // Sunday or on a rest day it took no contracted work from — drawn as the rest day — is never asked.
    const overAbsence = s.state === 'differs' && ov?.type === 'sick' && drawn.type === 'sick';
    // A timed shift — never RDW, an Other day or a Spare turn, which are `worked` — and not a roster
    // upload's in a week not yet worked, which the next upload would put back (header). No display check,
    // unlike an absence's: the display rule never hides a shift (`isOverrideDisplaySuppressed`), and a
    // day before the start date is `before-start`, so one would decide nothing (mutation-checked).
    const overShift = s.state === 'differs' && ov?.type === 'shift' && TIMED_SHIFT.test(String(ov.value ?? ''))
        && !(date >= weekStart && (ov.source ?? '') === 'roster_import');
    // Asked only of a record the sheet could have known of: written before the clerks saved, both times
    // known (header). Otherwise it is `newerRecord`, unasked — the mirror of `removalVerdict`'s `newer`.
    const atMs = tsToMillis(ov?.createdAt);
    const older = clerksMs > 0 && atMs > 0 && atMs < clerksMs;
    return { date, kind, foundIn, countedBySheet, sheetYear, ...s,
        absenceQuestion: overAbsence && older, shiftQuestion: overShift && older, newerRecord: (overAbsence || overShift) && !older,
        app: ov && { type: String(ov.type ?? ''), value: String(ov.value ?? ''), source: ov.source ?? null }, pattern, drawn };
}

/**
 * The carry-over (header): the earliest moved-back days first, as many as the sheet carries. They become `carried` in place.
 * @param {DayComparison[]} days in date order @param {number} carriedForward @param {number} year @returns {number} how many
 */
function markCarried(days, carriedForward, year) {
    const moved = days.filter(d => d.state === 'other-year' && d.appYear === year - 1).slice(0, Math.max(0, carriedForward));
    for (const d of moved) d.state = 'carried';
    return moved.length;
}

/**
 * Could the sheet have held this leave of the app's? A record no surface SHOWS is left out: leave on a Sunday (display layer 5,
 * `isOverrideDisplaySuppressed`) or before the start date — neither costs anything or appears anywhere, so listing one would
 * flag a person for a record nobody could find. Nor Christmas Day or Boxing Day, in ANY year: the sheet marks both Closed and
 * never counts them, and the leave file refuses leave there in every year (al-leave-file.js → `isChristmasIso`), so no sheet
 * could ever have held it — a sheet that could not hold a day is no authority on it (header). The app's own rule
 * (`isChristmasClosureDate`) begins only in 2026, so it cannot stand in for this one.
 * @param {TeamMember} member @param {string} date @param {{ type: string, value?: string }} record @param {number} year
 */
function sheetCouldHold(member, date, record, year) {
    const day = parseISODate(date);
    if (isBeforeMemberStart(member, day) || isChristmasOrBoxingDay(date)
        || isOverrideDisplaySuppressed(record, getBaseShift(member, day), isSunday(date), false)) return false;
    // Next January belongs here only when the app takes it from THIS year (header).
    return date <= `${year}-12-31` || leaveYearOf({ ...record, date }) === year;
}

/**
 * Leave the app holds that the sheet does not — the pass a loop over the sheet can never make — and what a Save may do with it.
 * @param {{ winners: Map<string, any>, mine: any[], member: any, year: number, firstDate: string, lastDate: string, onSheet: Set<string>,
 *           columnE: { lump: number, unexplained: number }|null, clerksMs: number, weekStart: string }} a
 * @returns {PersonComparison['appOnly']}
 */
function appOnlyLeave({ winners, mine, member, year, firstDate, lastDate, onSheet, columnE, clerksMs, weekStart }) {
    return [...winners].sort(([a], [b]) => a.localeCompare(b))
        .filter(([date, w]) => w.type === 'annual_leave' && date >= firstDate && date <= lastDate && !onSheet.has(date) && sheetCouldHold(member, date, w, year))
        .map(([date, w]) => {
            const rows = mine.filter(r => r.date === date && r.type === 'annual_leave');
            const asked = { rows, date, year, clerksMs, undated: columnE ? columnE.lump + columnE.unexplained : 0, noTotals: !columnE };
            const removal = removalVerdict({ ...asked, weekStart });
            return { date, source: w.source ?? null, rows, removal,
                // WHICH year's allowance it costs, not only whether: a this-January day moved back costs last
                // year a day, and "costs nothing" would say otherwise.
                chargedTo: consumesEntitlement(member, date, winners) ? leaveYearOf({ ...w, date }) : null,
                // What a roster week not yet worked becomes once it has been: the same question, with the week over (header).
                afterWeek: removal === 'roster-week' ? removalVerdict({ ...asked, weekStart: WEEK_NEVER }) : null };
        });
}

/**
 * The figures of the row a person's come from, or null when the sheet has none for them.
 * @param {import('./al-leave-file.js').LeavePerson} person @param {ReturnType<typeof usedRow>} row @returns {PersonComparison['sheet']}
 */
function sheetFigures(person, row) {
    const e = person.columnE;
    if (!row || !e) return null;
    const { allowance, carriedForward, used, columnE, remaining } = row.printed;
    return { allowance, carriedForward, used, columnE, remaining, corrected: person.corrected?.remaining ?? remaining,
        undated: e.lump + e.unexplained, joinerReduction: e.joinerReduction, countedTwice: e.countedTwice ?? 0,
        // The owner's rulings on this row's defects, which move `corrected` (al-leave-file.js → `rulings`):
        // a Used typed over its count, and the dates its Used counts one name twice.
        ...rulingsOn(person, row.row) };
}

/**
 * How many days are in each state, and whether that is a reason to look — with the safety net (header): the two figures differ
 * and no reason says why.
 * @param {{ days: DayComparison[], appOnly: unknown[], beyond: unknown[], undated: number, allowanceDiffers: boolean, figuresGap: number }} a
 */
function countReasons({ days, appOnly, beyond, undated, allowanceDiffers, figuresGap }) {
    /** @type {Record<string, number>} */ const counts = Object.fromEntries(COUNT_KEYS.map(s => [s, 0]));
    for (const d of days) counts[d.state]++;
    Object.assign(counts, { 'app-only': appOnly.length, beyond: beyond.length, undated });
    const reasons = allowanceDiffers || appOnly.length > 0 || beyond.length > 0 || undated > 0 || NEEDS_A_LOOK.some(s => counts[s] > 0);
    // …except a gap the Spare week's rule explains: the sheet charges a day the app leaves
    // free past the week's four, so the sheet's balance is lower by exactly those days. The days are
    // still listed, and the summary names them for the clerks (AL_WORKBOOK.md §10 question 17).
    const spareExplained = days.filter(d => d.state === 'spare-week' && d.countedBySheet).length;
    counts.figures = !reasons && figuresGap !== 0 && figuresGap !== -spareExplained ? 1 : 0;
    return { counts, needsALook: reasons || counts.figures > 0 };
}

/**
 * One person: their sheet days against their records.
 * @param {{ person: import('./al-leave-file.js').LeavePerson, days: any[], member: any, records: any[], year: number, todayStr: string,
 *           firstDate: string, lastDate: string, clerksLastSaved?: string|null }} args
 *   `clerksLastSaved`: when the clerks last saved the copy (the file's `source.clerksLastSaved`), which
 *   decides whether app-only leave may be removed (header); unknown, none may
 * @returns {PersonComparison}
 */
export function comparePerson({ person, days, member, records, year, todayStr, firstDate, lastDate, clerksLastSaved = null }) {
    const winners = winnersByDate(records, member.name);
    const mine = (records || []).filter(r => r && r.memberName === member.name);
    const weekStart = weekStartOf(todayStr);
    const clerksMs = typeof clerksLastSaved === 'string' ? Date.parse(clerksLastSaved) : NaN;

    const out = [...days].sort((a, b) => a.date.localeCompare(b.date)).map(d => compareSheetDay({ d, member, winners, year, weekStart, clerksMs }));
    const row = usedRow(person), carriedForward = row?.printed.carriedForward ?? 0;
    const carried = markCarried(out, carriedForward, year);
    const appOnly = appOnlyLeave({ winners, mine, member, year, firstDate, lastDate, onSheet: new Set(out.filter(d => d.kind === 'leave').map(d => d.date)),
        columnE: person.columnE, clerksMs, weekStart });
    // Leave the app takes from this year's allowance after the sheet's last date — a January day
    // moved back (leave-year.js). The sheet cannot hold it, and `alPosition` counts it, so it is part
    // of the gap between the two figures and is listed on its own. The app's own count decides it.
    const beyond = [...countedAlDates({ overrides: mine, member, year })].filter(d => d > lastDate).sort();

    const sheet = sheetFigures(person, row);
    const position = alPosition({ overrides: mine, member, year, todayStr });
    // What the sheet allows, set against the app: the joiner's reduction in column E comes off the
    // printed allowance, the days carried forward go on (AL_WORKBOOK.md §5) — less the ones already
    // explained by the carry-over above.
    const allowanceDiffers = !!sheet && position.entitlement !== null
        && sheet.carriedForward - carried + sheet.allowance - sheet.joinerReduction !== position.entitlement;
    const figuresGap = sheet && position.remaining !== null ? sheet.corrected - position.remaining : 0;
    const otherRows = (person.sheetRows ?? []).filter(r => r !== row);
    return { name: person.name, grade: person.grade, sheet,
             app: { ...position, note: entitlementNote({ member, year, overrides: mine }) },
             allowanceDiffers, carried, days: out, appOnly, beyond, figuresGap,
             ...countReasons({ days: out, appOnly, beyond, undated: sheet?.undated ?? 0, allowanceDiffers, figuresGap }),
             otherRows: Math.max(0, (person.sheetRows?.length ?? 0) - 1),
             // Each other row of theirs that carries a different number of days forward: the row used
             // here may have lost them, and only the clerks can say which is right.
             otherCarry: otherRows.map(r => r?.printed?.carriedForward).filter(n => n !== undefined && n !== carriedForward),
             allowanceSet: allowanceDiffers && sheet ? allowanceSetFor({ sheet, member, year, entitlement: /** @type {number} */ (position.entitlement), records: mine }) : null };
}

/**
 * The sheet's contract figure set against the app's, for a person whose allowance differs (header) — null
 * when the contract figures agree, the difference being a carry the app holds no moved day for.
 * @param {{ sheet: { allowance: number, joinerReduction: number }, member: any, year: number, entitlement: number, records: any[] }} a
 * @returns {AllowanceSet|null}
 */
function allowanceSetFor({ sheet, member, year, entitlement, records }) {
    const boxing = boxingDayLieuIn(member, year, records);
    const app = entitlement - boxing;
    const figure = sheet.allowance - sheet.joinerReduction;
    if (figure === app) return null;
    const dispatcher = allowanceRole(member, year) === 'Dispatcher';
    const base = gradeAllowance(member, year) ?? 0;
    const reason = sheet.joinerReduction > 0 ? 'joiner' : dispatcher && figure > base ? 'lieu' : 'other';
    const inRange = Number.isInteger(figure) && figure >= 0 && figure <= ALLOWANCE_MAX
        && year >= ALLOWANCE_YEARS.first && year <= ALLOWANCE_YEARS.last;
    return { year, sheet: figure, app, stored: storedAllowance(member.name, year), reason, lieu: reason === 'lieu' ? figure - base : 0,
        blocked: boxing > 0 ? 'boxing-day' : !inRange ? 'range' : null };
}

/**
 * What the Calendar DRAWS on a day — every surface asks `resolveDayShift`, so the card's words
 * describe what the admin will find there, not the stored record: leave or an absence on a Sunday,
 * and an absence on a rest day, are never drawn, and a timed shift on a Sunday is drawn as RDW.
 * Before the start date nothing is drawn but the pattern's rest day.
 * @param {{ member: any, day: Date, date: string, ov: any, pattern: string }} a
 * @returns {DrawnDay}
 */
function drawnDay({ member, day, date, ov, pattern }) {
    const sunday = isSunday(date);
    const before = isBeforeMemberStart(member, day);
    const xmas = isChristmasOrBoxingDay(date);
    const r = resolveDayShift(before ? null : ov, pattern, sunday, isChristmasLeaveDay(member, day), xmas);
    const shown = !before && !!ov && !isOverrideDisplaySuppressed(ov, pattern, sunday, xmas);
    return { shift: r.shift, rdwTime: r.rdwTime, fromPattern: !shown && !r.christmasLeave, type: shown ? String(ov.type ?? '') : null };
}

/**
 * What one day of sheet leave is in the app.
 * @param {{ member: any, date: string, ov: any, winners: Map<string, any>, chargedTo: number }} a
 * @returns {{ state: string, appYear: number|null, swapQuestion: boolean }}
 */
function leaveDayState({ member, date, ov, winners, chargedTo }) {
    // Before the start date the app shows and counts NOTHING, whatever is stored there: the Calendar,
    // Team Week and the pay suggestions all suppress a record dated before it (`isBeforeMemberStart`),
    // and Admin refuses to save one. So a stray shift there is no difference the app shows — asked
    // first, for any record, rather than only for leave.
    if (isBeforeMemberStart(member, parseISODate(date))) return { state: 'before-start', appYear: null, swapQuestion: false };
    // Does the swap rule ask "was it a swapped working day?" (`swapDecisionDates`, through `projectAlBooking`'s
    // `asked`) — asked of a day holding leave as much as an empty one. The range card skips such a
    // day and the week grid warns; the uploader keeps the question (al-swapped-days.js header). Leave
    // over a correction, RDW, or an Other day or Spare turn on a rest day is settled by its record, never asked.
    const asks = () => projectAlBooking({ member, dates: [date], ovByDate: winners }).asked.includes(date);
    if (ov && ov.type === 'annual_leave') {
        if (!consumesEntitlement(member, date, winners)) {
            // Free because a Spare week's four is spent, not because it is a rest day: never "recorded over a
            // rest day", and never "needs a look".
            if (costsWithoutSpareCap(member, date, winners)) return { state: 'spare-week', appYear: null, swapQuestion: false };
            return { state: 'free-in-app', appYear: null, swapQuestion: asks() };
        }
        const appYear = leaveYearOf({ ...ov, date });
        return { state: appYear === chargedTo ? 'match' : 'other-year', appYear, swapQuestion: false };
    }
    if (ov) return { state: WORK_TYPES.has(ov.type) ? 'worked' : 'differs', appYear: null, swapQuestion: false };
    // Nothing recorded: what WOULD booking it do? The Admin leave card's own answer (header).
    if (asks()) return { state: 'rest-day', appYear: null, swapQuestion: true };
    return { state: 'not-in-app', appYear: null, swapQuestion: false };
}

/**
 * The whole file against the app.
 * @param {{ file: import('./al-leave-file.js').LeaveFile, members: any[], recordsByName: Map<string, any[]>, todayStr: string }} args
 * @returns {{ people: PersonComparison[], notChecked: Array<{ name: string, reason: string }>,
 *             notInFile: Array<{ name: string, reason: string }>, absent: string[],
 *             totals: Record<string, number> }}
 */
export function compareLeaveFile({ file, members, recordsByName, todayStr }) {
    const byName = new Map(members.map(m => [m.name, m]));
    /** @type {Map<string, any[]>} */ const daysByName = new Map();
    for (const d of file.days) daysByName.set(d.name, [...(daysByName.get(d.name) ?? []), d]);

    /** @type {PersonComparison[]} */ const people = [];
    /** @type {Array<{ name: string, reason: string }>} */ const notChecked = [];
    for (const person of file.people) {
        const member = byName.get(person.name);
        const reason = leaveRecordability(member, file.year);
        if (reason) { notChecked.push({ name: person.name, reason }); continue; }
        people.push(comparePerson({ person, days: daysByName.get(person.name) ?? [], member,
            records: recordsByName.get(person.name) ?? [], year: file.year, todayStr,
            firstDate: file.source.firstDate, lastDate: file.source.lastDate, clerksLastSaved: file.source.clerksLastSaved }));
    }
    // Needs-a-look first, each group by name — the order the card shows them in.
    people.sort((a, b) => Number(b.needsALook) - Number(a.needsALook) || a.name.localeCompare(b.name));

    // The file's own lists say what the roster was when the file was made, so each is asked again of TODAY's
    // roster, as the people compared are. "In the app, not on the sheet" keeps only those the app can still
    // record leave for, plus anybody added to the roster since; a person left out of the file is shown with
    // why they would be left out now — and one the app could compare today, but whose days the file does not
    // carry, as `since`.
    const listed = new Set([...file.people.map((/** @type {import('./al-leave-file.js').LeavePerson} */ p) => p.name), ...file.notImported.map((/** @type {{ name: string }} */ n) => n.name)]);
    const recordable = (/** @type {string} */ n) => leaveRecordability(byName.get(n), file.year) === null;
    const absent = new Set(file.absentFromWorkbook.filter(recordable));
    for (const m of members) if (!listed.has(m.name) && leaveRecordability(m, file.year) === null) absent.add(m.name);
    const notInFile = file.notImported.map((/** @type {{ name: string }} */ n) => ({
        name: n.name, reason: leaveRecordability(byName.get(n.name), file.year) ?? 'since' }));

    /** @type {Record<string, number>} */ const totals = Object.fromEntries(COUNT_KEYS.map(s => [s, 0]));
    for (const p of people) for (const [k, v] of Object.entries(p.counts)) totals[k] += v;
    totals.people = people.length;
    totals.needsALook = people.filter(p => p.needsALook).length;
    return { people, notChecked, notInFile, absent: [...absent].sort(), totals };
}

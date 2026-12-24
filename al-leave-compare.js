// @ts-check
/**
 * al-leave-compare.js — the clerks' leave sheet beside what the app holds, person by person and day by day
 * (docs/DECISIONS.md → The annual leave uploader, phase 1). It answers "where do they disagree, and why"
 * (AL_WORKBOOK.md §11) and writes nothing. Pure; one member's plain-object records at a time.
 *
 * ── THE APP'S OWN RULES, NEVER A RESTATEMENT ── A day's COST is `consumesEntitlement` on the winning record; an
 * unrecorded day is `projectAlBooking` (Admin's own question; the test pins the two together); standing is
 * `alPosition`; what the app SHOWS is `resolveDayShift`.
 *
 * ── WHAT EACH STATE MEANS ── For every `leave` day on the sheet, counted or not (a misspelt day is still leave,
 * owner decision):
 *   match         the app holds leave there, it costs a day, from the same year's allowance
 *   not-in-app    nothing recorded, and the pattern has them working: the app is a day short
 *   rest-day      nothing recorded, on a rest day: asked whether it was a swapped day where the swap rule asks
 *                 (`swapDecisionDates`, al-swapped-days.js; only the uploader keeps the question)
 *   free-in-app   leave recorded, costing nothing (a rest day; asked about by the same rule)
 *   spare-week    leave on a Spare day past its week's four, costing nothing (owner decision): explained, not
 *                 "needs a look" (AL_WORKBOOK.md §10 question 17)
 *   other-year    leave that costs a day, charged to the other year's allowance (leave-year.js)
 *   carried       an other-year day the sheet pays for with a day carried forward (below)
 *   differs       a shift, an absence or a rest day recorded instead
 *   worked        RDW, an Other day or a Spare turn recorded there: work, and pay evidence
 *   before-start  before the member's start date, where the app shows and counts nothing
 * On `differs` the Save asks "was it leave?" (al-leave-plan.js; owner decision) for an ABSENCE the Calendar draws
 * (`absenceQuestion`) and a timed SHIFT it draws (`shiftQuestion`): manual, or a roster upload's in a week already
 * worked, as the next upload would put an unworked one back. NOT for a record NEWER THAN THE SHEET (`newerRecord`,
 * or either time unknown): the sheet could not know of it. Everything else is changed in Admin.
 * A Sunday the sheet marks is `sunday`, with what the app and the pattern say (AL_WORKBOOK.md §4).
 * App-only leave comes from a separate pass over the member's records. Leave after the sheet's last date is
 * `beyond`. A NEXT-January day left on its own year is next year's sheet's, not a difference.
 *
 * ── APP-ONLY LEAVE: WHETHER A SAVE MAY REMOVE IT (owner decision) ── "The workbook is the highest authority",
 * but only where the sheet COULD have held the day. The `removal` verdict is the first that applies:
 *   newer        written AFTER the clerks last saved (or unknown): the sheet may not have it yet. Kept.
 *                (`createdAt` is the LAST write, which keeps a little more than it must: the safe side.)
 *   other-year   charged or moved (`leaveYear`) to another year: that year's sheet judges it. Kept.
 *   no-totals    the person has no totals row (AL_WORKBOOK.md §8 defect 10): any day may be over-quota. Kept, all.
 *   undated      the person has undated over-quota days: any day may be one. Kept, all.
 *   roster-week  written by the roster upload in a week not yet over (the next upload would restore it). Not yet;
 *                `afterWeek` is the verdict it falls to after (`remove`, or `replaced`).
 *   replaced     recorded over something (`replacedType`, often a swap, and the only record of it). ASKED per day,
 *                never removed unasked; logged with what it replaced, so Undo restores it whole.
 *   remove       none of the above: a confirmed Save removes it.
 * `roster-week` COMES AFTER EVERY REASON THAT KEEPS A DAY FOR GOOD, so a week's end can only make a day removable
 * or asked; and before `replaced`, since the next upload would restore it whatever is answered. Every leave record
 * on the day goes with a removal (`rows`), so a roster copy cannot surface.
 *
 * ── "AGREE" MEANS THE FIGURES AGREE ── The gap between the sheet's corrected figure and the app's is a sum of
 * reasons, each a chip: the allowance, the NEEDS_A_LOOK day states, app-only leave costing this year, `beyond`,
 * undated days. A person needs a look when any is present and, as a safety net, whenever the figures differ at
 * all (`counts.figures`).
 * THE CARRY-OVER IS AN EXPLAINED DIFFERENCE (AL_WORKBOOK.md §9): the sheet adds carried days to this year's
 * allowance; the app takes the same January days from LAST year's. So that many moved-back days are `carried`, and
 * come off the sheet's allowance before comparing.
 *
 * ── AN ALLOWANCE THAT DIFFERS CAN BE SET FROM THE SHEET (owner decision) ── The sheet's CONTRACT figure is
 * `sheet.allowance − sheet.joinerReduction` (carries are per day; a Boxing Day day in lieu is the app's own
 * addition). `allowanceSet` sets it against `entitlementFor` less the Boxing Day days, and the Save can store it
 * (`alAllowances`, al-contract.js).
 * NEVER WHERE THE APP ADDS A BOXING DAY'S DAY ITSELF (`blocked: 'boxing-day'`): whether the sheet's column holds
 * that day is unknown (AL_WORKBOOK.md §10 question 13), and storing could count it twice. So it is shown, not
 * offered. Nor a figure the rules would refuse (`blocked: 'range'`).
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
/** The day states that need somebody to look: the sheet and the app count the day differently. */
export const NEEDS_A_LOOK = Object.freeze(['not-in-app', 'rest-day', 'free-in-app', 'other-year', 'differs', 'worked',
    'before-start']);
/** Every count a person (and the whole file) carries. */
export const COUNT_KEYS = Object.freeze([...DAY_STATES, 'app-only', 'beyond', 'undated', 'figures']);
/** Why a Save may or may not remove an app-only day, in the order they are asked (header). */
export const REMOVAL_VERDICTS = Object.freeze(['newer', 'other-year', 'no-totals', 'undated', 'roster-week', 'replaced', 'remove']);
/** Work recorded on a day: never overwritten by an upload, because it is pay evidence. */
const WORK_TYPES = new Set(['rdw', 'other', 'spare_shift']);
/**
 * A timed shift's value, the only shift a Save may write leave over (header). Bounded exactly as firestore.rules'
 * overrides create rule, so a legacy "25:00-26:00", whose put-back an Undo would be refused, is never asked about.
 */
export const TIMED_SHIFT = /^([01][0-9]|2[0-3]):[0-5][0-9]-([01][0-9]|2[0-3]):[0-5][0-9]$/;

/**
 * Can the app record leave for this person in this year? `null` when it can; otherwise why not
 * (`NOT_IMPORTED_REASONS`). Stage 1 decides with it who goes in the file; the card asks again, because the roster
 * may have changed since.
 * @param {TeamMember|null|undefined} member undefined when the name is not on the roster
 * @param {number} year
 * @returns {null|'leaver'|'manager'|'no-allowance'|'not-in-app'}
 */
export function leaveRecordability(member, year) {
    if (!member) return 'not-in-app';
    const allowance = entitlementFor(member, year);
    // Management is hidden as well, so it is asked first: a manager is not a leaver. The YEAR decides, not
    // today's grade (owner decision: "role at the time"): a member who moved into Management keeps the allowance
    // of the graded post they held that year (`allowanceRole`).
    if (member.managerOnly || member.role === 'Management') return allowance === null ? 'manager' : null;
    // An Other Staff login is hidden too, and is not a leaver.
    if (isOtherStaff(member)) return 'no-allowance';
    if (member.hidden) return 'leaver';
    if (allowance === null) return 'no-allowance';
    return null;
}

/**
 * @typedef {{ shift: string, rdwTime: string, fromPattern: boolean, type: string|null }} DrawnDay
 *   what the Calendar draws: `fromPattern` with no record, or one no surface shows; `type` of the record it shows
 * @typedef {{ date: string, kind: string, foundIn: string, countedBySheet: boolean, state: string,
 *             app: { type: string, value: string, source: string|null }|null, pattern: string,
 *             drawn: DrawnDay, sheetYear: number, appYear: number|null, swapQuestion: boolean, absenceQuestion:
 *             boolean, shiftQuestion: boolean, newerRecord: boolean }} DayComparison
 *   `sheetYear` is the year whose allowance the sheet takes the day from: its own, but for a January day named only
 *   on a closed slot (al-leave-file.js → `paidByYearBefore`); `appYear` is the app's (null when it costs nothing);
 *   the last four flags are the header's questions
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
  *   where the contract figures differ (header): the app's leaves the Boxing Day's day out, `stored` is the figure
  *   stored now, `reason` is why in the sheet's own parts (a Dispatcher's `lieu` days over 22, a joiner's reduction,
  *   or neither), `blocked` why it cannot be set
  *   `app.note` is the app's own word on its allowance (`entitlementNote`); `figuresGap` is the sheet's
  *   corrected figure less the app's, 0 when either is missing
  */

/**
 * What the person's rulings say about the row their figures come from (al-leave-file.js header), for the words.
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

/** A week start later than any date: `removalVerdict` then treats every week as worked (`afterWeek`). */
const WEEK_NEVER = '9999-12-31';

/** The Sunday that starts the week holding `todayStr`. @param {string} todayStr @returns {string} */
function weekStartOf(todayStr) {
    const d = parseISODate(todayStr);
    d.setDate(d.getDate() - d.getDay());
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/**
 * May a Save remove this app-only day, and if not, why not (header).
 * @param {{ rows: any[], date: string, year: number, clerksMs: number, undated: number, weekStart: string, noTotals?: boolean }} a
 *   `rows`: every leave record of the member's on the day
 * @returns {string} one of REMOVAL_VERDICTS
 */
export function removalVerdict({ rows, date, year, clerksMs, undated, weekStart, noTotals = false }) {
    // Unknown on either side: kept, the safe side.
    if (!(clerksMs > 0) || rows.some(r => !(tsToMillis(r.createdAt) > 0) || tsToMillis(r.createdAt) >= clerksMs)) return 'newer';
    // A day moved to ANOTHER year on purpose is that year's, whatever it costs; one charged to this year on purpose
    // (a next-January day) is judged like any other. A day is charged to another year only through its `leaveYear`,
    // so this is the whole test.
    if (rows.some(r => r.leaveYear != null && r.leaveYear !== year)) return 'other-year';
    // No totals row, so no column E: the sheet had nowhere to put their over-quota leave.
    if (noTotals) return 'no-totals';
    if (undated > 0) return 'undated';
    // After every reason that keeps a day for good (header).
    if (date >= weekStart && rows.some(r => (r.source ?? '') === 'roster_import')) return 'roster-week';
    // LAST of the reasons, because it is the only one an answer can override: any earlier, it would offer to remove
    // leave the sheet could never have held.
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
    // An absence the Calendar DRAWS: one it draws as the rest day underneath (`drawn.type`) is never asked.
    const overAbsence = s.state === 'differs' && ov?.type === 'sick' && drawn.type === 'sick';
    // A timed shift, never RDW, an Other day or a Spare turn (`worked`), and not a roster upload's in a week not yet
    // worked (header). No display check, unlike an absence's: the display rule never hides a shift, and a day before
    // the start date is `before-start`.
    const overShift = s.state === 'differs' && ov?.type === 'shift' && TIMED_SHIFT.test(String(ov.value ?? ''))
        && !(date >= weekStart && (ov.source ?? '') === 'roster_import');
    // Asked only of a record the sheet could have known of (header): the mirror of `removalVerdict`'s `newer`.
    const atMs = tsToMillis(ov?.createdAt);
    const older = clerksMs > 0 && atMs > 0 && atMs < clerksMs;
    return { date, kind, foundIn, countedBySheet, sheetYear, ...s,
        absenceQuestion: overAbsence && older, shiftQuestion: overShift && older, newerRecord: (overAbsence || overShift) && !older,
        app: ov && { type: String(ov.type ?? ''), value: String(ov.value ?? ''), source: ov.source ?? null }, pattern, drawn };
}

/**
 * The carry-over (header): the earliest moved-back days, as many as the sheet carries, become `carried` in place.
 * @param {DayComparison[]} days in date order @param {number} carriedForward @param {number} year @returns {number} how many
 */
function markCarried(days, carriedForward, year) {
    const moved = days.filter(d => d.state === 'other-year' && d.appYear === year - 1).slice(0, Math.max(0, carriedForward));
    for (const d of moved) d.state = 'carried';
    return moved.length;
}

/**
 * Could the sheet have held this leave of the app's? Not a record no surface SHOWS (a Sunday — display layer 5,
 * `isOverrideDisplaySuppressed` — or before the start date), which would flag a person for something nobody could
 * find. Nor Christmas Day or Boxing Day, in ANY year: the sheet marks both Closed. `isChristmasClosureDate` begins
 * only in 2026, so it cannot stand in for that.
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
 * Leave the app holds that the sheet does not, and what a Save may do with it.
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
                // WHICH year's allowance it costs: a this-January day moved back costs last year a day, not nothing.
                chargedTo: consumesEntitlement(member, date, winners) ? leaveYearOf({ ...w, date }) : null,
                // What a roster week becomes once it has been worked (header).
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
        // The owner's rulings on this row's defects, which move `corrected`.
        ...rulingsOn(person, row.row) };
}

/**
 * How many days are in each state, and whether that is a reason to look, with the safety net (header).
 * @param {{ days: DayComparison[], appOnly: unknown[], beyond: unknown[], undated: number, allowanceDiffers: boolean, figuresGap: number }} a
 */
function countReasons({ days, appOnly, beyond, undated, allowanceDiffers, figuresGap }) {
    /** @type {Record<string, number>} */ const counts = Object.fromEntries(COUNT_KEYS.map(s => [s, 0]));
    for (const d of days) counts[d.state]++;
    Object.assign(counts, { 'app-only': appOnly.length, beyond: beyond.length, undated });
    const reasons = allowanceDiffers || appOnly.length > 0 || beyond.length > 0 || undated > 0 || NEEDS_A_LOOK.some(s => counts[s] > 0);
    // …except a gap the Spare week's rule explains: the sheet charges a day the app leaves free past the week's four,
    // so its balance is lower by exactly those days. They are still listed (AL_WORKBOOK.md §10 question 17).
    const spareExplained = days.filter(d => d.state === 'spare-week' && d.countedBySheet).length;
    counts.figures = !reasons && figuresGap !== 0 && figuresGap !== -spareExplained ? 1 : 0;
    return { counts, needsALook: reasons || counts.figures > 0 };
}

/**
 * One person: their sheet days against their records.
 * @param {{ person: import('./al-leave-file.js').LeavePerson, days: any[], member: any, records: any[], year: number, todayStr: string,
 *           firstDate: string, lastDate: string, clerksLastSaved?: string|null }} args
 *   `clerksLastSaved`: decides whether app-only leave may be removed (header); unknown, none may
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
    // Leave the app takes from this year's allowance after the sheet's last date. The sheet cannot hold it and
    // `alPosition` counts it, so it is part of the gap and is listed on its own.
    const beyond = [...countedAlDates({ overrides: mine, member, year })].filter(d => d > lastDate).sort();

    const sheet = sheetFigures(person, row);
    const position = alPosition({ overrides: mine, member, year, todayStr });
    // The joiner's reduction in column E comes off the printed allowance, the days carried forward go on
    // (AL_WORKBOOK.md §5), less the ones the carry-over above explains.
    const allowanceDiffers = !!sheet && position.entitlement !== null
        && sheet.carriedForward - carried + sheet.allowance - sheet.joinerReduction !== position.entitlement;
    const figuresGap = sheet && position.remaining !== null ? sheet.corrected - position.remaining : 0;
    const otherRows = (person.sheetRows ?? []).filter(r => r !== row);
    return { name: person.name, grade: person.grade, sheet,
             app: { ...position, note: entitlementNote({ member, year, overrides: mine }) },
             allowanceDiffers, carried, days: out, appOnly, beyond, figuresGap,
             ...countReasons({ days: out, appOnly, beyond, undated: sheet?.undated ?? 0, allowanceDiffers, figuresGap }),
             otherRows: Math.max(0, (person.sheetRows?.length ?? 0) - 1),
             // Another row carrying a different number of days forward: the row used may have lost them, and only the
             // clerks can say which is right.
             otherCarry: otherRows.map(r => r?.printed?.carriedForward).filter(n => n !== undefined && n !== carriedForward),
             allowanceSet: allowanceDiffers && sheet ? allowanceSetFor({ sheet, member, year, entitlement: /** @type {number} */ (position.entitlement), records: mine }) : null };
}

/**
 * The sheet's contract figure set against the app's (header); null when the contract figures agree, the
 * difference being a carry the app holds no moved day for.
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
 * What the Calendar DRAWS on a day (`resolveDayShift`), so the card's words describe what the admin will find there,
 * not the stored record. Before the start date nothing is drawn but the pattern's rest day.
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
    // Asked first, for any record and not only leave: before the start date the app shows and counts NOTHING,
    // whatever is stored there.
    if (isBeforeMemberStart(member, parseISODate(date))) return { state: 'before-start', appYear: null, swapQuestion: false };
    // The swap rule's question (`swapDecisionDates`, through `asked`), of a day holding leave as much as an empty
    // one. Leave over a correction, RDW, or an Other day or Spare turn on a rest day is settled by its record.
    const asks = () => projectAlBooking({ member, dates: [date], ovByDate: winners }).asked.includes(date);
    if (ov && ov.type === 'annual_leave') {
        if (!consumesEntitlement(member, date, winners)) {
            // Free because a Spare week's four is spent: never "recorded over a rest day", never "needs a look".
            if (costsWithoutSpareCap(member, date, winners)) return { state: 'spare-week', appYear: null, swapQuestion: false };
            return { state: 'free-in-app', appYear: null, swapQuestion: asks() };
        }
        const appYear = leaveYearOf({ ...ov, date });
        return { state: appYear === chargedTo ? 'match' : 'other-year', appYear, swapQuestion: false };
    }
    if (ov) return { state: WORK_TYPES.has(ov.type) ? 'worked' : 'differs', appYear: null, swapQuestion: false };
    // Nothing recorded: what WOULD booking it do (header)?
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
    // Needs-a-look first, each group by name.
    people.sort((a, b) => Number(b.needsALook) - Number(a.needsALook) || a.name.localeCompare(b.name));

    // The file's own lists say what the roster was when it was made, so each is asked again of TODAY's roster.
    // "In the app, not on the sheet" keeps only those the app can still record leave for, plus anybody added since;
    // a person left out of the file is shown with why they would be left out now, or `since` when the app could
    // compare them today but the file does not carry their days.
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

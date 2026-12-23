// @ts-check
/**
 * links-selector-core.js — the Links Selector's rules, with no page attached (links-selector.html).
 *
 * ── WHAT THE PAGE IS FOR ───────────────────────────────────────────────────────────────────────
 *
 * Colleagues asked to SEE a proposal as a calendar (owner decision); since the vote it is the new link, the chosen
 * design alone (newlink-config.js → `chosenProposal`; owner decision: "Winner only"). Choose a starting
 * line, and the page draws your months as the Calendar does — same grid, badges and swipe. The New CEA Link page shows
 * the proposals as WEEK NUMBERS on purpose (newlink-boundary.test.mjs: a proposal must never be read as somebody's
 * roster); this page puts the new link on DATES and is built to be unmistakable instead: its own name, a "not on your
 * roster yet" note on every month, and nobody's records. Nothing here reads or writes Firestore.
 *
 * ── THE ROTATION ───────────────────────────────────────────────────────────────────────────────
 *
 * "Start on line x": in the week beginning Sunday `STARTS` you work line x; each Sunday after you move DOWN one line,
 * and after the last go back to line 1 — as every rotating link turns (roster-data.js → getWeekNumberForDate). So the
 * line on a date is one function of the start line and whole weeks since `STARTS`, and no month can disagree with the
 * one before.
 *
 * ── THE DAYS IT DOES NOT DRAW ──────────────────────────────────────────────────────────────────
 *
 * Before `STARTS` the proposal has no day (owner decision: "Blank days"): today's link still runs then, so `dayOn`
 * is blank, and nothing before the start is counted. The month shows the reader's OWN roster on those days, quietly
 * inside a dashed edge (links-selector-render.js), so the run-up to the change is their own weeks, never a
 * proposal's; a reader with no roster line sees the date alone. No leave, absence or changed shift on any day (owner:
 * "Leave out").
 * Christmas follows the Calendar's rule (christmas-leave.js): on 25 and 26 December a working day shows as
 * never-counted annual leave, anything else as rest.
 *
 * ── WHAT IT REMEMBERS ──────────────────────────────────────────────────────────────────────────
 *
 * The choice travels in the address (`?proposal=MB-26-V6&line=7&month=2027-02`) so a colleague can send the exact view
 * — the MONTH included, since a view sent for February opening on January was easy to miss — and the line is kept on
 * this device so the page reopens where it was left. A choice naming no line, or a proposal that is not the new link, is
 * ignored and said, never guessed; an address with no month, or one outside the page's months, opens on
 * `openingMonth`. The month is never kept on this device: a fresh page starts at today's month.
 */

import { DAYS, ROTATING_LINES, isCoverWeek } from './newlink-proposals.js';
import { isChristmasRD, getBaseShift, getShiftClass, isWorkedShift } from './roster-data.js';
import { isChristmasDueByPattern, isChristmasLeaveDay } from './christmas-leave.js';
import { START_DAY, chosenProposal, PREFERENCE_TO, PREFERENCE_LAST_DAY } from './newlink-config.js';
import { formatWeekdayDate, parseISODate, formatISO } from './date-format.js';
/** @typedef {import('./roster-data.js').TeamMember} TeamMember */

/**
 * The Sunday the new link starts — newlink-config.js → START_DAY, the one setting (whether it is agreed, and the words
 * that say so, are there too: `START_DAY_CONFIRMED`, `startQualifier`).
 */
export const STARTS = START_DAY;

/** The first and last months the page can show: the start's month, and the end of the following year. */
export const FIRST_MONTH = Object.freeze({ year: Number(START_DAY.slice(0, 4)), month: Number(START_DAY.slice(5, 7)) - 1 });
export const LAST_MONTH  = Object.freeze({ year: FIRST_MONTH.year + 1, month: 11 });

const DAY_MS = 86_400_000;

/** `STARTS` as a local-midnight Date. @returns {Date} */
export function startDate() {
    const [y, m, d] = STARTS.split('-').map(Number);
    return new Date(y, m - 1, d);
}

/** Whole days from `a` to `b`, counted on the calendar, so a clock change cannot move a day. @param {Date} a @param {Date} b */
function daysBetween(a, b) {
    return Math.round((Date.UTC(b.getFullYear(), b.getMonth(), b.getDate()) - Date.UTC(a.getFullYear(), a.getMonth(), a.getDate())) / DAY_MS);
}

/**
 * The line worked on `date` by somebody who starts on `startLine`, or null before the link starts.
 * @param {number} startLine 1 to ROTATING_LINES
 * @param {Date} date
 * @returns {number|null}
 */
export function lineOn(startLine, date) {
    const days = daysBetween(startDate(), date);
    if (days < 0) return null;
    const weeks = Math.floor(days / 7);
    return ((startLine - 1 + weeks) % ROTATING_LINES + ROTATING_LINES) % ROTATING_LINES + 1;
}

/**
 * @typedef {{ blank: true }
 *   | { blank: false, shift: string, line: number, christmasLeave: boolean }} SelectorDay
 */

/**
 * What the proposal gives on `date` to somebody starting on `startLine`; `blank` before the link starts. On 25 and 26
 * December the Calendar's rule: a WORKING day is never-counted annual leave (`christmasLeave`), every other day a rest
 * day.
 * @param {{ patterns: Record<string, Record<string, string>> }} proposal
 * @param {number} startLine
 * @param {Date} date
 * @returns {SelectorDay}
 */
export function dayOn(proposal, startLine, date) {
    const line = lineOn(startLine, date);
    if (line === null) return { blank: true };
    // Never a guessed rest day: every line and day of every proposal is held by links-selector-core.test.mjs, so a
    // missing cell is a broken proposal, said loudly, not drawn as a day off.
    const pattern = proposal.patterns[String(line)]?.[DAYS[date.getDay()]];
    if (pattern === undefined) throw new Error(`[selector] no value for week ${line}, ${DAYS[date.getDay()]}`);
    if (isChristmasRD(date)) {
        // The Calendar's own rule, asked of the proposal's value (christmas-leave.js → isChristmasDueByPattern): never on a
        // Sunday, never on a spare day.
        const due = isChristmasDueByPattern(date, pattern);
        return { blank: false, shift: due ? 'AL' : 'RD', line, christmasLeave: due };
    }
    return { blank: false, shift: pattern, line, christmasLeave: false };
}

/** The member before the move onto the new link: its dated `rosterChanges` are released weeks ahead of the start, and from
 *  then on "Your roster today" would be the new link beside itself. @param {TeamMember|null|undefined} member */
const onTodaysLink = (member) => member?.rosterChanges?.some(c => c.from >= startDate())
    ? { ...member, rosterChanges: member.rosterChanges.filter(c => c.from < startDate()) } : member;

/**
 * The reader's OWN roster on `date`, as it is today — for With mine (owner decision: clear
 * labelling). The base roster only, by the Calendar's two rules: `getBaseShift` (pattern, start date, scheduled moves,
 * 25/26 December at rest) and Christmas leave on top (`isChristmasLeaveDay`). Nothing RECORDED — that lives in
 * Firestore behind a claim, and this page reads none of it (owner: "Leave out"); nor which week of a proposal the
 * member would start on, decided later. The page says both.
 * @param {TeamMember|null|undefined} member a teamMembers row
 * @param {Date} date
 * @returns {{ blank: false, shift: string, line: number, christmasLeave: boolean }} never blank: a roster has every day
 */
export function rosterDayOn(member, date) {
    member = onTodaysLink(member);
    const christmasLeave = isChristmasLeaveDay(member, date);
    return { blank: false, shift: christmasLeave ? 'AL' : getBaseShift(member, date), line: 0, christmasLeave };
}

/**
 * Is this line a cover week? `isCoverWeek`'s rule (newlink-proposals.js: spare Monday to Saturday, whatever the Sunday),
 * which the New CEA Link page reads too, so the two cannot count cover weeks differently.
 * @param {{ patterns: Record<string, Record<string, string>> }} proposal @param {number} line
 */
export function isCoverLine(proposal, line) {
    return isCoverWeek(proposal.patterns[String(line)]);
}

/**
 * The line picker's options for a proposal: every line, and which are cover weeks.
 * @param {{ patterns: Record<string, Record<string, string>> }} proposal
 * @returns {Array<{ value: string, label: string }>}
 */
export function lineOptions(proposal) {
    return Array.from({ length: ROTATING_LINES }, (_, i) => {
        const n = i + 1;
        return { value: String(n), label: isCoverLine(proposal, n) ? `Week ${n} · cover week` : `Week ${n}` };
    });
}

/**
 * The lines a month's days fall on, for its header: the first and the last, or null for a month wholly before the start.
 * @param {number} startLine @param {number} year @param {number} month 0-indexed
 * @returns {{ first: number, last: number }|null}
 */
export function monthLines(startLine, year, month) {
    const lastDay = new Date(year, month + 1, 0).getDate();
    let first = null, last = null;
    for (let d = 1; d <= lastDay; d++) {
        const line = lineOn(startLine, new Date(year, month, d));
        if (line === null) continue;
        if (first === null) first = line;
        last = line;
    }
    return first === null || last === null ? null : { first, last };
}

/**
 * The kinds of day a month of the proposal draws, in the Calendar's key words (calendar-overrides.js →
 * getShiftTypesInMonth): 'SPARE' and 'AL' are the two a proposal can have. Read through `dayOn`, as the grid is, so the
 * key never names a day the grid does not show.
 * @param {{ patterns: Record<string, Record<string, string>> }} proposal @param {number} startLine
 * @param {number} year @param {number} month 0-indexed
 * @returns {Set<string>}
 */
export function shiftTypesInMonth(proposal, startLine, year, month) {
    const types = new Set();
    const days = new Date(year, month + 1, 0).getDate();
    for (let d = 1; d <= days; d++) {
        const day = dayOn(proposal, startLine, new Date(year, month, d));
        if (day.blank) continue;
        if (day.shift === 'SPARE') types.add('SPARE');
        else if (day.shift === 'AL') types.add('AL');
    }
    return types;
}

/**
 * @typedef {{ kind: 'before', first: Date, last: Date }
 *   | { kind: 'week', line: number }
 *   | { kind: 'day', date: Date }} TableRow
 */

/**
 * The rows of With mine's table for one month (owner decision: side by side, same month, same week). One row per
 * date from the link's start, each week headed by the new link's week number, and the days before the start folded
 * into one row. Each cell is its column's own `dayAt`, so a column never disagrees with that column's own month.
 * @param {number} startLine @param {number} year @param {number} month 0-indexed
 * @returns {TableRow[]}
 */
export function tableRows(startLine, year, month) {
    /** @type {TableRow[]} */
    const rows = [];
    const days = new Date(year, month + 1, 0).getDate();
    /** @type {Date|null} */ let beforeFirst = null;
    /** @type {Date|null} */ let beforeLast = null;
    for (let d = 1; d <= days; d++) {
        const date = new Date(year, month, d);
        const line = lineOn(startLine, date);
        if (line === null) { beforeFirst ??= date; beforeLast = date; continue; }
        if (beforeFirst && beforeLast) { rows.push({ kind: 'before', first: beforeFirst, last: beforeLast }); beforeFirst = beforeLast = null; }
        if (date.getDay() === 0 || rows.every(r => r.kind !== 'week')) rows.push({ kind: 'week', line });
        rows.push({ kind: 'day', date });
    }
    if (beforeFirst && beforeLast) rows.push({ kind: 'before', first: beforeFirst, last: beforeLast });
    return rows;
}

/**
 * The kinds of day a YEAR of the proposal draws (the Year view's key), by the month's own rule across the months shown.
 * @param {{ patterns: Record<string, Record<string, string>> }} proposal @param {number} startLine @param {number} year
 * @returns {Set<string>}
 */
export function shiftTypesInYear(proposal, startLine, year) {
    const types = new Set();
    for (let m = 0; m < 12; m++) if (inRange(year, m)) for (const t of shiftTypesInMonth(proposal, startLine, year, m)) types.add(t);
    return types;
}

/**
 * ── WHAT A MONTH ADDS UP TO (owner decision) ──────────────────────────────────────────────────────────────────
 *
 * A line of counts under each month, so a colleague reads "2 full weekends off" instead of counting squares, and side
 * by side reads the difference in one row. Each rule the owner's choice:
 * - **Earlies, lates, rest days and full weekends off are always counted**, 0 included ("0 weekends off" is the
 *   answer). Nights, spare days, Sunday shifts and Christmas leave only in a month that has them.
 * - **A full weekend off is a Saturday and the Sunday after, both rest days**, counted in the Saturday's month, so
 *   once.
 * - **A Sunday shift is counted on its own, as overtime** (CLAUDE.md → "Sundays are non-contracted"), never among
 *   earlies and lates, or Sunday turns make the contracted week look busier.
 * - **Only days from the link's start are counted** (`countedDates`), in every column — "Your roster today" over the
 *   SAME days.
 * - **No hours.** A total of hours reads as pay, which this page does not show.
 * Every day is read through the column's own `dayAt`, so a total never disagrees with the days drawn above it.
 * @typedef {{ early: number, late: number, night: number, spare: number, rest: number, weekendsOff: number,
 *   sunday: number, christmasLeave: number }} DayTotals
 */

/**
 * The dates a total counts: every day of the months given that falls on or after the link's start.
 * @param {number} year @param {number} firstMonth 0-indexed @param {number} [lastMonth] 0-indexed, default `firstMonth`
 * @returns {Date[]}
 */
export function countedDates(year, firstMonth, lastMonth = firstMonth) {
    /** @type {Date[]} */
    const dates = [];
    for (let m = firstMonth; m <= lastMonth; m++) {
        const days = new Date(year, m + 1, 0).getDate();
        for (let d = 1; d <= days; d++) {
            const date = new Date(year, m, d);
            if (lineOn(1, date) !== null) dates.push(date);
        }
    }
    return dates;
}

/** A rest day, as the grid draws one. @param {SelectorDay} day */
const isRest = (day) => !day.blank && (day.shift === 'RD' || day.shift === 'OFF');

/**
 * The Calendar's class for a day's kind ('early-shift', 'rest-day' …), by the Calendar's own rule
 * (calendar-renderer.js): a member's fixed early or late (`permanentShift`) wins over a worked day's time, as it does on
 * their Calendar. A proposal has no member, so its days are classed by their times alone.
 * @param {string} shift @param {Partial<TeamMember>|null} [member]
 * @returns {string}
 */
export function dayKind(shift, member = null) {
    const cls = getShiftClass(shift);
    const timed = cls === 'early-shift' || cls === 'late-shift' || cls === 'night-shift';
    return timed && (member?.permanentShift === 'early' || member?.permanentShift === 'late') ? `${member.permanentShift}-shift` : cls;
}

/**
 * Count what `dayAt` gives on `dates` (see "WHAT A MONTH ADDS UP TO", above).
 * @param {(date: Date) => SelectorDay} dayAt a proposal from a week (`dayOn`), or a roster (`rosterDayOn`)
 * @param {ReadonlyArray<Date>} dates
 * @param {Partial<TeamMember>|null} [member] the roster's row, so a fixed early or late counts as it is drawn (`dayKind`)
 * @returns {DayTotals}
 */
export function dayTotals(dayAt, dates, member = null) {
    /** @type {DayTotals} */
    const t = { early: 0, late: 0, night: 0, spare: 0, rest: 0, weekendsOff: 0, sunday: 0, christmasLeave: 0 };
    for (const date of dates) {
        const day = dayAt(date);
        if (day.blank) continue;
        if (date.getDay() === 6 && isRest(day)
            && isRest(dayAt(new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1)))) t.weekendsOff++;
        if (day.christmasLeave) { t.christmasLeave++; continue; }
        const kind = dayKind(day.shift, member);
        if (kind === 'rest-day') t.rest++;
        else if (kind === 'spare-day') t.spare++;
        else if (date.getDay() === 0 && isWorkedShift(day.shift)) t.sunday++;
        else if (kind === 'early-shift') t.early++;
        else if (kind === 'late-shift') t.late++;
        else if (kind === 'night-shift') t.night++;
    }
    return t;
}

/**
 * Each count, in the order a colleague weighs them, with the app's emoji for that kind of day (a weekend takes the ?
 * panel's 🛋️), its words, and its row name in the side-by-side table ("Sunday shifts", the note there saying they are
 * overtime). `always`: named even at 0.
 * @type {ReadonlyArray<{ key: keyof DayTotals, icon: string, one: string, many: string, label: string, always: boolean }>}
 */
const TOTAL_KINDS = Object.freeze([
    { key: 'early', icon: '☀️', one: 'early', many: 'earlies', label: 'Earlies', always: true },
    { key: 'late', icon: '🌙', one: 'late', many: 'lates', label: 'Lates', always: true },
    { key: 'night', icon: '🦉', one: 'night', many: 'nights', label: 'Nights', always: false },
    { key: 'spare', icon: '📋', one: 'spare day', many: 'spare days', label: 'Spare days', always: false },
    { key: 'rest', icon: '🏠', one: 'rest day', many: 'rest days', label: 'Rest days', always: true },
    { key: 'weekendsOff', icon: '🛋️', one: 'full weekend off', many: 'full weekends off', label: 'Full weekends off', always: true },
    { key: 'sunday', icon: '💼', one: 'Sunday shift, overtime', many: 'Sunday shifts, overtime', label: 'Sunday shifts', always: false },
    { key: 'christmasLeave', icon: '🏖️', one: 'day of Christmas leave', many: 'days of Christmas leave', label: 'Christmas leave', always: false },
]);

/**
 * One month's (or year's) totals in words, for the line under it: "7 earlies". Plain plurals, never "early(s)".
 * @param {DayTotals} t
 * @returns {Array<{ key: keyof DayTotals, icon: string, words: string }>}
 */
export function totalsWords(t) {
    return TOTAL_KINDS.filter(k => k.always || t[k.key] > 0)
        .map(k => ({ key: k.key, icon: k.icon, words: `${t[k.key]} ${t[k.key] === 1 ? k.one : k.many}` }));
}

/**
 * Several columns' totals as table rows — a row per count, a number per column ("Earlies 7 9 0"). A count no column has
 * is left out; one any column has shows in every column.
 * @param {ReadonlyArray<DayTotals>} columns
 * @returns {Array<{ key: keyof DayTotals, icon: string, label: string, counts: number[] }>}
 */
export function totalsRows(columns) {
    return TOTAL_KINDS.filter(k => k.always || columns.some(t => t[k.key] > 0))
        .map(k => ({ key: k.key, icon: k.icon, label: k.label, counts: columns.map(t => t[k.key]) }));
}

/** Does the month have days before the link starts — the ones the grid leaves blank? @param {number} year @param {number} month */
export function hasBlankDays(year, month) {
    return lineOn(1, new Date(year, month, 1)) === null;
}

/** Is { year, month } inside the months the page shows? @param {number} year @param {number} month */
export function inRange(year, month) {
    const n = year * 12 + month;
    return n >= FIRST_MONTH.year * 12 + FIRST_MONTH.month && n <= LAST_MONTH.year * 12 + LAST_MONTH.month;
}

/** The month a step lands on: a month, or in the Year view a year — whose month is brought inside the range, so a year only
 *  partly in it can be reached from any month of the next. @param {{ year: number, month: number }} from @param {number} delta @param {boolean} byYear
 *  @param {{ year: number, month: number }} [first] @param {{ year: number, month: number }} [last] */
export function stepMonth(from, delta, byYear, first = FIRST_MONTH, last = LAST_MONTH) {
    const n = from.year * 12 + from.month + delta * (byYear ? 12 : 1);
    const to = { year: Math.floor(n / 12), month: n % 12 };
    if (!byYear) return to;
    if (to.year === first.year) to.month = Math.max(to.month, first.month);
    if (to.year === last.year) to.month = Math.min(to.month, last.month);
    return to;
}

/** The month the page opens on: today's, inside the range — so before the link starts, its first month. @param {Date} [today] */
export function openingMonth(today = new Date()) {
    const y = today.getFullYear(), m = today.getMonth();
    if (inRange(y, m)) return { year: y, month: m };
    return y * 12 + m < FIRST_MONTH.year * 12 + FIRST_MONTH.month ? { ...FIRST_MONTH } : { ...LAST_MONTH };
}

/**
 * The choice to open with: the address's line, else this device's, else line 1 — of the new link, the only proposal
 * there is (`chosen`). A line is taken only when real.
 *
 * `ignored` names each part the ADDRESS gave that could not be used, so the page says so rather than quietly show
 * something else (`ignoredWords`): another proposal (a link shared before the vote), a mistyped line, or a view that is
 * not here — Compare all, retired with the vote, among them. What this device kept is never reported — a stale note is
 * simply replaced.
 *
 * `month` is the address's month, or null when none or unshowable — then `openingMonth`, as for older links. An
 * unshowable month is not in `ignored`: the week shown is still the one sent.
 * @param {string} search the page's `location.search`
 * @param {{ line?: unknown }|null} stored what this device kept
 * @param {{ code: string }} [chosen] the new link; the pages pass nothing
 * @returns {{ line: number, ignored: Array<'proposal'|'line'|'view'>, view: 'month'|'year'|'mine',
 *   month: { year: number, month: number }|null }}
 */
export function initialChoice(search, stored, chosen = chosenProposal()) {
    const params = new URLSearchParams(search || '');
    const num = (/** @type {unknown} */ v) => {
        const n = typeof v === 'number' ? v : typeof v === 'string' && /^\d{1,2}$/.test(v) ? Number(v) : NaN;
        return Number.isInteger(n) && n >= 1 && n <= ROTATING_LINES ? n : null;
    };
    const line = num(params.get('line')) ?? num(stored?.line) ?? 1;
    /** @type {Array<'proposal'|'line'|'view'>} */
    const ignored = [];
    if (params.has('proposal') && params.get('proposal') !== chosen.code) ignored.push('proposal');
    if (params.has('line') && num(params.get('line')) === null) ignored.push('line');
    // Neither the Year nor With mine is where the page OPENS by itself (owner: "not as the default view"): only an address
    // that asks for one — a shared link, or a reload of one — and this device never remembers it.
    const asked = params.get(VIEW_PARAM);
    const view = asked === MINE_VIEW || asked === YEAR_VIEW ? asked : MONTH_VIEW;
    if (asked !== null && asked !== MONTH_VIEW && view === MONTH_VIEW) ignored.push('view');
    return { line, ignored, view, month: parseMonthParam(params.get(MONTH_PARAM)) };
}

/**
 * What the page says when the address named something it could not show, or ''. It says what IS shown instead, so a
 * colleague following a link knows they are not looking at what was sent. "The address", never "the link": on this page
 * the link is the roster, and one word for both confuses.
 * An address naming another proposal was most likely sent before the vote: it says the one shown is the new link,
 * never "isn't on the shortlist", which would be untrue of the two that were.
 * A VIEW it cannot show (Compare all, retired with the vote; With mine for a reader with no roster line, which the page
 * adds) opens the month, and says so after whatever else it says.
 * @param {ReadonlyArray<'proposal'|'line'|'view'>} ignored from `initialChoice`, with 'view' added by the page
 * @param {string} proposalName the new link's name
 * @param {number} line the line shown
 */
export function ignoredWords(ignored, proposalName, line) {
    const proposal = ignored.includes('proposal'), badLine = ignored.includes('line'), view = ignored.includes('view');
    const first = proposal ? `The address you opened names another proposal. ${proposalName} was chosen as the new link, so this shows it${badLine ? `, from week ${line}` : ''}.`
        : badLine ? `The address you opened names a week that isn’t one of the ${ROTATING_LINES}, so this shows week ${line}.`
        : '';
    if (!view) return first;
    return first ? `${first} It shows the month, not the view the address asked for.`
        : 'The address you opened asks for a view that isn’t here for you, so this shows the month.';
}

/**
 * The refusal card's words for a signed-in colleague the page does not admit — the New CEA Link page's audience, so
 * nobody it refuses is waiting for it. Two answers, each true for its reader: an Other Staff login has no roster line;
 * anybody else (a bilingual contract, a Dispatcher) keeps their own link, so the page will never be for them.
 * @param {{ otherStaff: boolean }} who
 * @returns {{ title: string, why: string }}
 */
export function refusalWords({ otherStaff }) {
    const rota = 'the new rota';
    if (otherStaff) return { title: 'The Links Selector is for the CEA roster',
        why: `It shows ${rota} for colleagues on a normal CEA contract. An Other Staff login has no roster line, so there is nothing here for it.` };
    return { title: 'The Links Selector doesn’t apply to your contract',
        why: `It shows ${rota} for colleagues on a normal CEA contract, and yours keeps its own link.` };
}

/** The address's word for the view, and its values: `?view=year` is the Year, `?view=mine` is With mine, and no `view`
 *  is the month. (`?view=compare`, Compare all, went with the vote: such an address opens the month, said.) */
export const VIEW_PARAM = 'view';
export const MONTH_VIEW = 'month';
export const YEAR_VIEW = 'year';
export const MINE_VIEW = 'mine';

/** The address's word for the month on screen: `?month=2027-02`, the year and the month numbered from 1, as the app writes
 *  a month elsewhere (newlink-config.js → STARTS). In the Year view it is the month the page returns to. */
export const MONTH_PARAM = 'month';

/** A month as the address writes it: { year: 2027, month: 1 } → '2027-02'. @param {{ year: number, month: number }} shown month 0-indexed */
export function monthParam({ year, month }) {
    return `${year}-${String(month + 1).padStart(2, '0')}`;
}

/**
 * The month an address names, or null for none, any other spelling, or one outside the months shown (`inRange`) — never
 * an error, never a guess.
 * @param {string|null|undefined} value the address's `month`
 * @returns {{ year: number, month: number }|null} month 0-indexed
 */
export function parseMonthParam(value) {
    const m = typeof value === 'string' ? /^(\d{4})-(\d{2})$/.exec(value) : null;
    if (!m) return null;
    const year = Number(m[1]), month = Number(m[2]) - 1;
    return month >= 0 && month <= 11 && inRange(year, month) ? { year, month } : null;
}

/**
 * The address's query for a choice.
 * @param {{ code: string }} proposal @param {number} line @param {string} [view]
 * @param {{ year: number, month: number }} [shown] the month on screen, 0-indexed; left out, the address names none
 */
export function choiceQuery(proposal, line, view = MONTH_VIEW, shown) {
    return `?proposal=${encodeURIComponent(proposal.code)}&line=${line}${view !== MONTH_VIEW ? `&${VIEW_PARAM}=${view}` : ''}`
        + (shown ? `&${MONTH_PARAM}=${monthParam(shown)}` : '');
}

/** Why the week matters, in one sentence: everyone works every week in turn, so the start sets only WHEN each comes round. */
export const WEEK_WHY = 'This sets when your shifts and weekends off fall.';

/**
 * The ask that goes with it, under the choice and in the ? panel — '' once its last day is over, so the page never asks for
 * what nobody is collecting. An offer, not a duty: "Prefer a week?" (owner decision).
 * @param {Date} [now] @returns {string}
 */
export function preferenceAsk(now = new Date()) {
    if (formatISO(now) > PREFERENCE_LAST_DAY) return '';
    return `Prefer a week? Message ${PREFERENCE_TO} by ${formatWeekdayDate(parseISODate(PREFERENCE_LAST_DAY)).replace(/ /g, '\u00a0')}.`;
}

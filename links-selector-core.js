// @ts-check
/**
 * links-selector-core.js — the Links Selector's rules, with no page attached (links-selector.html).
 *
 * ── WHAT THE PAGE IS FOR ──
 * Seeing the new link as a calendar (owner decision): the chosen design alone (newlink-config.js → `chosenProposal`;
 * owner decision: "Winner only"). Choose a starting line, and the page draws your months as the Calendar does. New CEA
 * Link shows WEEK NUMBERS on purpose, so a proposal is never read as somebody's roster (newlink-boundary.test.mjs);
 * this page puts them on DATES, so it must be unmistakable instead: its own name, a "not on your roster yet" note on
 * every month, and nobody's records. Nothing here reads or writes Firestore.
 *
 * ── THE ROTATION ──
 * "Start on line x": in the week beginning Sunday `STARTS` you work line x; each Sunday after you move DOWN one line,
 * and after the last go back to line 1, as every rotating link turns (roster-data.js → getWeekNumberForDate). The line
 * on a date is one function of the start line and whole weeks since `STARTS`, so no two months can disagree.
 *
 * ── THE DAYS IT DOES NOT DRAW ──
 * Before `STARTS` the proposal has no day (owner decision: "Blank days"): `dayOn` is blank, and nothing then is
 * counted. The month shows the reader's OWN roster on those days (links-selector-render.js), never a proposal's; a
 * reader with no roster line sees the date alone. No leave, absence or changed shift on any day (owner: "Leave out").
 * Christmas follows the Calendar's rule (christmas-leave.js): on 25 and 26 December a working day shows as
 * never-counted annual leave, anything else as rest.
 *
 * ── WHAT IT REMEMBERS ──
 * The choice travels in the address (`?proposal=MB-26-V6&line=7&month=2027-02`), so a colleague can send the exact
 * view, the MONTH included; the line alone is kept on this device. A choice naming no line, or another proposal, is
 * ignored and said, never guessed; an address with no month, or one outside the page's months, opens on `openingMonth`.
 */

import { DAYS, ROTATING_LINES, isCoverWeek } from './newlink-proposals.js';
import { isChristmasRD, getBaseShift, getShiftClass, isWorkedShift } from './roster-data.js';
import { isChristmasDueByPattern, isChristmasLeaveDay } from './christmas-leave.js';
import { START_DAY, chosenProposal, PREFERENCE_TO, PREFERENCE_LAST_DAY } from './newlink-config.js';
import { formatWeekdayDate, parseISODate, formatISO } from './date-format.js';
/** @typedef {import('./roster-data.js').TeamMember} TeamMember */

/**
 * The Sunday the new link starts: newlink-config.js → START_DAY, the one setting (whether it is agreed is there too).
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

/** Whole calendar days from `a` to `b`: a clock change cannot move one. @param {Date} a @param {Date} b */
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
 * December a WORKING day is never-counted annual leave (`christmasLeave`), every other day a rest day.
 * @param {{ patterns: Record<string, Record<string, string>> }} proposal
 * @param {number} startLine
 * @param {Date} date
 * @returns {SelectorDay}
 */
export function dayOn(proposal, startLine, date) {
    const line = lineOn(startLine, date);
    if (line === null) return { blank: true };
    // Never a guessed rest day: a missing cell is a broken proposal, said loudly.
    const pattern = proposal.patterns[String(line)]?.[DAYS[date.getDay()]];
    if (pattern === undefined) throw new Error(`[selector] no value for week ${line}, ${DAYS[date.getDay()]}`);
    if (isChristmasRD(date)) {
        // The Calendar's own rule: never on a Sunday, never on a spare day.
        const due = isChristmasDueByPattern(date, pattern);
        return { blank: false, shift: due ? 'AL' : 'RD', line, christmasLeave: due };
    }
    return { blank: false, shift: pattern, line, christmasLeave: false };
}

/** The member before the move onto the new link: its `rosterChanges` are released weeks ahead of the start, and would
 *  make "Your roster today" the new link beside itself.
 *  @param {TeamMember|null|undefined} member */
const onTodaysLink = (member) => member?.rosterChanges?.some(c => c.from >= startDate())
    ? { ...member, rosterChanges: member.rosterChanges.filter(c => c.from < startDate()) } : member;

/**
 * The reader's OWN roster on `date`, as it is today, for With mine (owner decision: clear labelling). The base roster
 * only, by the Calendar's two rules: `getBaseShift`, and Christmas leave on top (`isChristmasLeaveDay`). Nothing
 * RECORDED, which lives in Firestore behind a claim (owner: "Leave out"); nor which week of a proposal the member would
 * start on, which is decided later. The page says both.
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
 * Is this line a cover week? By `isCoverWeek`, which New CEA Link reads too, so the two cannot count them differently.
 * @param {{ patterns: Record<string, Record<string, string>> }} proposal @param {number} line
 */
export function isCoverLine(proposal, line) {
    return isCoverWeek(proposal.patterns[String(line)]);
}

/**
 * The line picker's options: every line, and which are cover weeks.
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
 * The first and last lines a month's days fall on, or null for a month wholly before the start.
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
 * getShiftTypesInMonth). Read through `dayOn`, as the grid is, so the key never names a day the grid does not show.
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
 * The rows of With mine's table for one month (owner decision: side by side, same month, same week): one row per date
 * from the link's start, each week headed by the new link's week number, the days before the start folded into one row.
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
 * The kinds of day a YEAR of the proposal draws, by the month's own rule across the months shown.
 * @param {{ patterns: Record<string, Record<string, string>> }} proposal @param {number} startLine @param {number} year
 * @returns {Set<string>}
 */
export function shiftTypesInYear(proposal, startLine, year) {
    const types = new Set();
    for (let m = 0; m < 12; m++) if (inRange(year, m)) for (const t of shiftTypesInMonth(proposal, startLine, year, m)) types.add(t);
    return types;
}

/**
 * ── WHAT A MONTH ADDS UP TO (owner decision) ──
 *
 * A line of counts under each month, so a colleague reads "2 full weekends off" instead of counting squares. Each rule
 * is the owner's choice:
 * - **Earlies, lates, rest days and full weekends off are always counted**, 0 included. Nights, spare days, Sunday
 *   shifts and Christmas leave only in a month that has them.
 * - **A full weekend off is a Saturday and the Sunday after, both rest days**, counted in the Saturday's month, so
 *   once.
 * - **A Sunday shift is counted on its own, as overtime** (CLAUDE.md → "Sundays are non-contracted"), never among
 *   earlies and lates, or the contracted week looks busier than it is.
 * - **Only days from the link's start are counted** (`countedDates`), the SAME days in every column.
 * - **No hours.** A total of hours reads as pay, which this page does not show.
 * Every day is read through the column's own `dayAt`, so a total never disagrees with the days drawn above it.
 * @typedef {{ early: number, late: number, night: number, spare: number, rest: number, weekendsOff: number,
 *   sunday: number, christmasLeave: number }} DayTotals
 */

/**
 * The dates a total counts: every day of the months given from the link's start on.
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

/** @param {SelectorDay} day */
const isRest = (day) => !day.blank && (day.shift === 'RD' || day.shift === 'OFF');

/**
 * The Calendar's class for a day's kind ('early-shift', 'rest-day' …), by its own rule (calendar-renderer.js): a
 * member's fixed early or late (`permanentShift`) wins over a worked day's time. A proposal has no member, so its times
 * decide.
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
 * Each count, in the order a colleague weighs them: the app's emoji for that kind of day, its words, and its row name
 * in the side-by-side table. `always`: named even at 0.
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
 * One month's (or year's) totals in words: "7 earlies". Plain plurals, never "early(s)".
 * @param {DayTotals} t
 * @returns {Array<{ key: keyof DayTotals, icon: string, words: string }>}
 */
export function totalsWords(t) {
    return TOTAL_KINDS.filter(k => k.always || t[k.key] > 0)
        .map(k => ({ key: k.key, icon: k.icon, words: `${t[k.key]} ${t[k.key] === 1 ? k.one : k.many}` }));
}

/**
 * Several columns' totals as table rows, a number per column. A count no column has is left out; one any column has
 * shows in every column.
 * @param {ReadonlyArray<DayTotals>} columns
 * @returns {Array<{ key: keyof DayTotals, icon: string, label: string, counts: number[] }>}
 */
export function totalsRows(columns) {
    return TOTAL_KINDS.filter(k => k.always || columns.some(t => t[k.key] > 0))
        .map(k => ({ key: k.key, icon: k.icon, label: k.label, counts: columns.map(t => t[k.key]) }));
}

/** Does the month have days before the link starts? @param {number} year @param {number} month */
export function hasBlankDays(year, month) {
    return lineOn(1, new Date(year, month, 1)) === null;
}

/** Is it one of the months the page shows? @param {number} year @param {number} month */
export function inRange(year, month) {
    const n = year * 12 + month;
    return n >= FIRST_MONTH.year * 12 + FIRST_MONTH.month && n <= LAST_MONTH.year * 12 + LAST_MONTH.month;
}

/** The month a step lands on: a month, or in the Year view a year, whose month is brought inside the range, so a year
 *  only partly in it can be reached from any month of the next.
 *  @param {{ year: number, month: number }} from @param {number} delta @param {boolean} byYear
 *  @param {{ year: number, month: number }} [first] @param {{ year: number, month: number }} [last] */
export function stepMonth(from, delta, byYear, first = FIRST_MONTH, last = LAST_MONTH) {
    const n = from.year * 12 + from.month + delta * (byYear ? 12 : 1);
    const to = { year: Math.floor(n / 12), month: n % 12 };
    if (!byYear) return to;
    if (to.year === first.year) to.month = Math.max(to.month, first.month);
    if (to.year === last.year) to.month = Math.min(to.month, last.month);
    return to;
}

/** The month the page opens on: today's, brought inside the range. @param {Date} [today] */
export function openingMonth(today = new Date()) {
    const y = today.getFullYear(), m = today.getMonth();
    if (inRange(y, m)) return { year: y, month: m };
    return y * 12 + m < FIRST_MONTH.year * 12 + FIRST_MONTH.month ? { ...FIRST_MONTH } : { ...LAST_MONTH };
}

/**
 * The choice to open with: the address's line, else this device's, else line 1, of the new link (`chosen`). A line is
 * taken only when real.
 *
 * `ignored` names each part the ADDRESS gave that could not be used, so the page says so rather than quietly show
 * something else (`ignoredWords`): another proposal, a mistyped line, or a view that is not here. What this device kept
 * is never reported, only replaced.
 *
 * `month` is the address's month, or null when there is none or it cannot be shown; that is not in `ignored`, as the
 * week shown is still the one sent.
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
    // The page never OPENS on Year or With mine by itself (owner: "not as the default view"): only an address asks for
    // one.
    const asked = params.get(VIEW_PARAM);
    const view = asked === MINE_VIEW || asked === YEAR_VIEW ? asked : MONTH_VIEW;
    if (asked !== null && asked !== MONTH_VIEW && view === MONTH_VIEW) ignored.push('view');
    return { line, ignored, view, month: parseMonthParam(params.get(MONTH_PARAM)) };
}

/**
 * What the page says when the address named something it could not show, or ''. It says what IS shown instead. "The
 * address", never "the link": on this page the link is the roster.
 * An address naming another proposal was most likely sent before the vote: it says the one shown was chosen, never
 * "isn't on the shortlist", which would be untrue of two of them. A VIEW it cannot show (With mine for a reader with no
 * roster line, which the page adds, among them) opens the month, and says so last.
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
 * The refusal card's words for a signed-in colleague the page does not admit. Two answers, each true for its reader: an
 * Other Staff login has no roster line; anybody else (a bilingual contract, a Dispatcher) keeps their own link, so
 * never "yet": the page will never be for them.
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

/** The address's word for the view, and its values. No `view` is the month. */
export const VIEW_PARAM = 'view';
export const MONTH_VIEW = 'month';
export const YEAR_VIEW = 'year';
export const MINE_VIEW = 'mine';

/** The address's word for the month on screen: `?month=2027-02`, numbered from 1. In the Year view it is the month the
 *  page returns to. */
export const MONTH_PARAM = 'month';

/** { year: 2027, month: 1 } → '2027-02'. @param {{ year: number, month: number }} shown month 0-indexed */
export function monthParam({ year, month }) {
    return `${year}-${String(month + 1).padStart(2, '0')}`;
}

/**
 * The month an address names, or null for none, any other spelling, or one outside the months shown. Never a guess.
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

/** Why the week matters: everyone works every week in turn, so the start sets only WHEN each comes round. */
export const WEEK_WHY = 'This sets when your shifts and weekends off fall.';

/**
 * The ask that goes with it, or '' once its last day is over, so the page never asks for what nobody is collecting. An
 * offer, not a duty: "Prefer a week?" (owner decision).
 * @param {Date} [now] @returns {string}
 */
export function preferenceAsk(now = new Date()) {
    if (formatISO(now) > PREFERENCE_LAST_DAY) return '';
    return `Prefer a week? Message ${PREFERENCE_TO} by ${formatWeekdayDate(parseISODate(PREFERENCE_LAST_DAY)).replace(/ /g, '\u00a0')}.`;
}

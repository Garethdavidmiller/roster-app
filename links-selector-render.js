// @ts-check
/**
 * links-selector-render.js — one month of a proposal, drawn as the Calendar draws a month (links-selector.html).
 *
 * ── THE CALENDAR'S CELLS, NOT A COPY OF THEM ───────────────────────────────────────────────────
 *
 * Every visible piece comes from calendar-renderer.js's builders — `createDayCell`, `dayCellParts` and `dayCellName`,
 * `shiftWords` and `splitShiftLine`, `dayMarkers` (⭐ 💷 ✂️ 🎄 🐣 📍) — and the grid wears index.css's classes. So a
 * proposal's early turn is the same gold ☀️ cell a member reads on the Calendar, and a change to how the Calendar draws
 * a day reaches this page by itself.
 *
 * It does NOT take `buildCalendarContainer`, which draws a MEMBER (recorded changes, the month's read settling, a
 * stored copy standing in — all of CALENDAR_DATA.md). Handing it a made-up member would put a proposal one argument
 * from the Calendar's data path (newlink-boundary.test.mjs keeps them apart), so the month is assembled here from the
 * same parts. The Calendar's data modules still LOAD as imports of the builders and swipe, inert because this page
 * never grants Calendar access; what is avoided is CALLING the data path.
 *
 * ── WHAT IS DIFFERENT, ON PURPOSE ──────────────────────────────────────────────────────────────
 *
 * - Days before the link starts have no proposal day (links-selector-core.js): a date inside a dashed edge, with the
 *   reader's OWN roster that day drawn quietly in it where they have a roster line (`opts.mine`), never a proposal's.
 * - The header names the proposal's WEEKS ("Weeks 3–7"), where the Calendar names the roster's.
 * - No "As rostered" and no "changed from": nothing is recorded against a proposal.
 * - A cover-week spare day and a Sunday shift carry a day-panel line saying what they are (`data-detail-cover`,
 *   `data-detail-sunday`): the grid is all a colleague has to read it by.
 *
 * ── WITH MINE: SIDE BY SIDE (owner decision: a button, not the default view) ────────────────────────────────
 *
 * `buildSelectorTable` draws the same month for the reader's roster today and the new link, from the same starting
 * week, as ONE TABLE: dates down the side, a column each, so a row reads "this day, under each". (The class names
 * `selector-compare` and `cmp-*` are from an earlier Compare all view.) Not Team Week View's orientation: it scrolls
 * sideways on a phone and splits one day's answers across rows.
 * Its cells ARE Team Week View's (index.css → `.tv-cell`, `.tv-*`) with its words, so a table cell reads as a
 * colleague's day reads there. The heading is the Calendar's own, so the month picker opens from it.
 */

import { MONTH_NAMES, isBankHoliday, isChristmasDay, isEasterSunday, isPayday, isCutoffDate, isWorkedShift, getShiftClass, shiftBadgeParts } from './roster-data.js';
import { escapeHtml } from './html-utils.js';
import { createCalendarHeader, createDayCell, cellFace, drawCellFace, dayCellParts, dayCellName, dayMarkers } from './calendar-renderer.js';
import { shiftWords, splitShiftLine, CHRISTMAS_LEAVE_WORDS, COVER_WEEK_WORDS, SUNDAY_OVERTIME_WORDS } from './shift-words.js';
import { ROTATING_LINES } from './newlink-proposals.js';
import { dayOn, rosterDayOn, monthLines, isCoverLine, tableRows, countedDates, dayTotals, totalsWords, totalsRows, monthParam, dayKind } from './links-selector-core.js';
import { DAY_NAMES as SHORT_DAY_NAMES, DAY_NAMES_FULL as FULL_DAY_NAMES, isSameDay } from './date-format.js';
/** @typedef {import('./roster-data.js').TeamMember} TeamMember */

/** No member is drawn, so no member's `permanentShift` forces a badge: every worked day wears its time's own kind. */
const NO_MEMBER = Object.freeze({});

/**
 * WHAT THE MONTH (OR YEAR) ADDS UP TO (links-selector-core.js), one item a count with its emoji. A list, so a screen
 * reader says how many and reads them one by one.
 * @param {import('./links-selector-core.js').DayTotals} totals
 * @returns {string} HTML
 */
function totalsList(totals) {
    return `<ul class="sel-totals-list">${totalsWords(totals).map(t =>
        `<li class="sel-total sel-total--${t.key}"><span class="sel-total-ico" aria-hidden="true">${t.icon}</span>`
        + `${countOverWord(t.words)}</li>`).join('')}</ul>`;
}

/**
 * A count as its figure over its word ("9" / "earlies"), as Satin draws a total (links-selector.css → `.sp-n`, `.sp-l`);
 * words that do not start with a count stay as they are. Read aloud, it is still "9 earlies".
 * @param {string} words e.g. "9 earlies"
 * @returns {string} HTML
 */
function countOverWord(words) {
    const m = words.trim().match(/^(\d+)\s+(.*)$/);
    if (!m) return `<span>${escapeHtml(words)}</span>`;
    return `<span class="sp-split"><b class="sp-n">${m[1]}</b> <span class="sp-l">${escapeHtml(m[2])}</span></span>`;
}

/**
 * A worked time in a table cell: START OVER END where its column is too narrow for it on one line, as a day in the month
 * draws it, and never broken at its dash. Its parts are spans; whether they stack is a container query in em
 * (links-selector.css), so a time that fits stays on one line. The cell names its day in its own label, so nothing is
 * lost to a screen reader. (Else, at 1.3x text with three columns on a 320px phone, "15:15-23:25" runs out of its
 * cell into the next.)
 * @param {string} shift e.g. "15:15-23:25"
 * @returns {string} HTML
 */
function timeInCell(shift) {
    const m = shift.trim().match(/^(\d\d:\d\d)-(\d\d:\d\d)$/);
    if (!m) return `<span class="cmp-time">${escapeHtml(shift)}</span>`;
    return `<span class="cmp-time sp-split"><span class="sp-t1">${m[1]}</span><span class="sp-dash">-</span><span class="sp-t2">${m[2]}</span></span>`;
}

/**
 * Where the count starts, when it is not the 1st: "from 17 January". @param {ReadonlyArray<Date>} dates the counted days
 * @param {number} year @param {number} firstMonth 0-indexed
 */
function countedFrom(dates, year, firstMonth) {
    const first = dates[0];
    return first && (first.getFullYear() !== year || first.getMonth() !== firstMonth || first.getDate() !== 1)
        ? `from ${first.getDate()}\u00a0${MONTH_NAMES[first.getMonth()]}` : '';   // one line: "17 / January" broke at 320px
}

/**
 * The block under a month or a year: what it adds up to, for the week chosen.
 * @param {string} what "February" or "2027" @param {ReadonlyArray<Date>} dates @param {number} year @param {number} firstMonth
 * @param {import('./links-selector-core.js').DayTotals} totals @param {number} startLine
 * @returns {HTMLElement}
 */
function totalsBlock(what, dates, year, firstMonth, totals, startLine) {
    const block = document.createElement('section');
    block.className = 'sel-totals';
    const from = countedFrom(dates, year, firstMonth);
    block.setAttribute('aria-label', `${what} in total`);
    block.innerHTML = `<p class="sel-totals-head"><strong>${escapeHtml(what)} in total</strong>${from ? `, ${from}` : ''}`
        + ` · starting on Week ${startLine}</p>${totalsList(totals)}`;
    return block;
}

/**
 * The words the Calendar's day cell is NAMED by, in its order, for one proposal day.
 * @param {Date} date @param {string} shift @param {boolean} christmasLeave @param {string} markers
 */
function cellName(date, shift, christmasLeave, markers) {
    const isWorkedDay = isWorkedShift(shift);
    const { badgeWord, timeShown } = dayCellParts(shift, undefined, isWorkedDay, '');
    return dayCellName({
        weekday: FULL_DAY_NAMES[date.getDay()], day: date.getDate(), badgeWord, timeShown,
        fullWords: christmasLeave ? CHRISTMAS_LEAVE_WORDS : shiftWords(shift, NO_MEMBER, false),
        markers, monthYear: `${MONTH_NAMES[date.getMonth()]} ${date.getFullYear()}`,
    });
}

/**
 * One line of the reader's own day before the link starts, drawn from its `data-t` as the Calendar draws a day's words
 * (index-loading.css, "A DAY'S WORDS SHRINK TO FIT IT"): larger text shrinks to the day's width rather than being cut by it.
 * @param {string} words
 */
const wasLine = (words) => `<span class="selector-was-line" data-t="${escapeHtml(words)}"></span>`;

/** A day of the month either side, filling the grid's first or last week. @param {number} n its date */
function fillerCell(n) {
    const cell = document.createElement('div');
    cell.className = 'calendar-day other-month';
    cell.setAttribute('aria-hidden', 'true');
    cell.innerHTML = `<div class="day-number">${n}</div>`;
    return cell;
}

/**
 * A day with no proposal day: today's link still runs. The date, and the reader's own roster that day where they have a
 * roster line, quietly. Still a stop for the Calendar's arrow keys (calendar-keyboard.js), so it can be
 * focused and says what it is; Enter opens nothing. `blankDay` lets a redraw give the keyboard back to it.
 * @param {Date} date @param {TeamMember|null|undefined} mine
 */
function beforeStartCell(date, mine) {
    const d = date.getDate();
    const cell = document.createElement('div');
    cell.className = 'calendar-day selector-blank';
    cell.dataset.blankDay = String(d);
    const was = mine ? rosterDayOn(mine, date).shift : '';
    const wasWords = was ? shiftWords(was, mine ?? NO_MEMBER, false) : '';
    cell.setAttribute('aria-label', `${FULL_DAY_NAMES[date.getDay()]} ${d} — before the new link starts${wasWords ? ` · your roster today: ${wasWords}` : ''} — ${MONTH_NAMES[date.getMonth()]} ${date.getFullYear()}`);
    cell.setAttribute('role', 'img');
    cell.setAttribute('tabindex', '-1');
    cell.dataset.tooltip = 'Before the new link starts';
    let wasHtml = '';
    if (was) {
        const badge = shiftBadgeParts(was, mine ?? undefined);
        cell.classList.add('selector-was');
        cell.dataset.kind = badge.cls.replace(/^badge-/, '');
        // The month cell's own short word for a day with no times (the Calendar's "Rest", "AL", "Spare").
        const lines = /^\d\d:\d\d-\d\d:\d\d$/.test(was) ? was.split('-') : [badge.word];
        wasHtml = `<span class="selector-was-time" aria-hidden="true">${lines.map(wasLine).join('')}</span>`;
    }
    cell.innerHTML = `<div class="day-number">${d}</div>${wasHtml}`;
    return cell;
}

/** The class a marked date's cell wears, as on the Calendar. */
const MARK_CLASS = Object.freeze({ isToday: 'today', isBH: 'bank-holiday', isXmas: 'christmas-day', isEaster: 'easter-day', isPay: 'payday', isCutoff: 'cutoff' });

/**
 * One day of the proposal, as the Calendar draws a day, carrying the pieces the day panel shows as the Calendar's cells
 * carry them — read back by links-selector-app.js.
 * @param {Date} date
 * @param {{ shift: string, line: number, christmasLeave: boolean }} day
 * @param {{ proposalName: string, coverLine: boolean, today: Date }} of  `coverLine`: the day's week is a cover week
 */
function proposalCell(date, { shift, line, christmasLeave }, { proposalName, coverLine, today }) {
    const d = date.getDate();
    const cell = document.createElement('div');
    const isWorkedDay = isWorkedShift(shift);
    const marks = { isToday: isSameDay(date, today), isBH: isBankHoliday(date), isXmas: isChristmasDay(date),
        isEaster: isEasterSunday(date), isPay: isPayday(date), isCutoff: isCutoffDate(date) };
    const markers = dayMarkers(marks);
    const extras = markers.map(m => m.label).join(', ');
    const words = shiftWords(shift, NO_MEMBER, false);   // 'Annual Leave' on Christmas leave too: its shift is 'AL'

    cell.className = `calendar-day ${getShiftClass(shift)}`;
    cell.setAttribute('role', 'button');
    cell.setAttribute('tabindex', '-1');
    cell.setAttribute('aria-label', cellName(date, shift, christmasLeave, extras));
    cell.dataset.detailDay = `${FULL_DAY_NAMES[date.getDay()]} ${d} ${MONTH_NAMES[date.getMonth()]} ${date.getFullYear()}`;
    cell.dataset.detailWeek = `Week ${line}`;
    cell.dataset.detailWho = proposalName;
    cell.dataset.detailShiftValue = shift;
    // The Calendar's desktop hover line (calendar-keyboard.js → initCalendarTooltip): the day's words, then its markers.
    cell.dataset.tooltip = [christmasLeave ? CHRISTMAS_LEAVE_WORDS : words, extras].filter(Boolean).join(' · ');
    // A spare day in a cover week says what a cover week IS, in the day panel — the word "Spare" alone teaches nothing.
    if (shift === 'SPARE' && coverLine) cell.dataset.detailCover = date.getDay() === 0 ? 'sunday' : 'week';
    // A Sunday shift is overtime, never part of the contracted week (CLAUDE.md → "Sundays are non-contracted"), and the
    // New CEA Link page says so beside its grids. Drawn here as a plain early or late, it would read as a contracted one.
    else if (date.getDay() === 0 && isWorkedDay) cell.dataset.detailSunday = 'overtime';
    const split = splitShiftLine(words);
    cell.dataset.detailShiftWords = split.words;
    if (split.time) cell.dataset.detailShiftTime = split.time;
    if (christmasLeave) cell.dataset.detailChristmas = String(d);
    if (markers.length) cell.dataset.detailMarkers = JSON.stringify(markers);
    for (const mark of /** @type {(keyof typeof MARK_CLASS)[]} */ (Object.keys(MARK_CLASS))) if (marks[mark]) cell.classList.add(MARK_CLASS[mark]);
    cell.innerHTML = createDayCell(date, shift, undefined, isWorkedDay, '');
    drawCellFace(cell, cellFace({ shift, isWorkedDay, markers, rest: getShiftClass(shift) === 'rest-day' }));
    return cell;
}

/**
 * One month of `proposal` for somebody starting on `startLine`: a `.calendar-container` the Calendar's swipe and styles
 * already understand.
 * @param {{ code: string, patterns: Record<string, Record<string, string>> }} proposal
 * @param {string} proposalName the name shown, for the day panel
 * @param {number} startLine
 * @param {number} year
 * @param {number} month 0-indexed
 * @param {{ onDayDetail?: (cell: HTMLElement) => void, today?: Date, mine?: TeamMember|null }} [opts]  `mine`: the
 *   reader's own teamMembers row, when they have a roster — a day before the new link starts then carries what their
 *   roster has that day (`rosterDayOn`, the base roster With mine draws), as `data-kind` (the dashed edge in the day's
 *   colour, links-selector.css) and its times or word, quietly under the date.
 * @returns {HTMLElement}
 */
export function buildSelectorMonth(proposal, proposalName, startLine, year, month, opts = {}) {
    const today = opts.today ?? new Date();
    const container = document.createElement('div');
    container.className = 'calendar-container';
    container.dataset.selectorMonth = monthParam({ year, month });

    const lines = monthLines(startLine, year, month);
    const header = document.createElement('div');
    header.className = 'calendar-header';
    // THE CALENDAR'S HEADING, WHOLE (owner decision): the month's name opens the Calendar's month picker
    // (calendar-month-jump.js, given this page's months by links-selector-app.js), and the note names the weeks —
    // "Weeks 3–7", as the Calendar's "CEA Weeks 3–7".
    header.innerHTML = createCalendarHeader(lines?.first ?? '', lines?.last ?? '', lines ? 'Week' : '', month, year, ROTATING_LINES);
    container.appendChild(header);

    const grid = document.createElement('div');
    grid.className = 'calendar-grid';
    grid.addEventListener('click', (e) => {
        const cell = /** @type {HTMLElement|null} */ (/** @type {Element} */ (e.target).closest('.calendar-day'));
        if (!cell || cell.classList.contains('other-month') || cell.classList.contains('selector-blank')) return;
        opts.onDayDetail?.(cell);
    });

    for (const name of SHORT_DAY_NAMES) {
        const h = document.createElement('div');
        h.className = 'day-header';
        h.textContent = name;
        grid.appendChild(h);
    }

    const lead = new Date(year, month, 1).getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const prevLast = new Date(year, month, 0).getDate();
    for (let i = 1; i <= lead; i++) grid.appendChild(fillerCell(prevLast - lead + i));
    for (let d = 1; d <= daysInMonth; d++) {
        const date = new Date(year, month, d);
        const day = dayOn(proposal, startLine, date);
        grid.appendChild(day.blank ? beforeStartCell(date, opts.mine)
            : proposalCell(date, day, { proposalName, coverLine: isCoverLine(proposal, day.line), today }));
    }
    for (let i = 1; i <= (7 - ((lead + daysInMonth) % 7)) % 7; i++) grid.appendChild(fillerCell(i));

    // Roving tabindex, as the Calendar's: today where it is in the month, else the first day that has a shift, else the 1st.
    const cells = [...grid.querySelectorAll('.calendar-day:not(.other-month)')];
    const anchor = cells.find(c => c.classList.contains('today')) ?? cells.find(c => c.getAttribute('role') === 'button') ?? cells[0];
    anchor?.setAttribute('tabindex', '0');

    container.appendChild(grid);
    const dates = countedDates(year, month);
    if (dates.length) container.appendChild(totalsBlock(MONTH_NAMES[month], dates, year, month,
        dayTotals(date => dayOn(proposal, startLine, date), dates), startLine));
    return container;
}

/** Team Week View's cell for a kind of day (calendar-team-view.js → getTeamCellDisplay), by the Calendar's own classes. */
const TV_CLASS = Object.freeze({ 'early-shift': 'tv-early', 'late-shift': 'tv-late', 'night-shift': 'tv-night', 'rest-day': 'tv-rest',
    'spare-day': 'tv-spare', 'al-day': 'tv-al' });

/** The fill a count's numbers sit on: the Team View cell of the kind of day it counts. A Sunday shift is
 *  overtime, so it is Rest Day Working's; a weekend off is rest. */
const TOTAL_FILL = Object.freeze(/** @type {Record<string, string>} */ ({ early: 'tv-early', late: 'tv-late', night: 'tv-night',
    spare: 'tv-spare', rest: 'tv-rest', christmasLeave: 'tv-al', sunday: 'tv-rdw', weekendsOff: 'tv-rest' }));

/**
 * One column of a side-by-side table: a proposal from the chosen week, or the reader's own roster today, whose row
 * (`member`) decides a worked day's kind as the Calendar does (`dayKind`: a fixed early or late wins over the time).
 * @typedef {{ name: string, kind: 'proposal'|'mine', chosen?: boolean, member?: TeamMember|null,
 *   dayAt: (date: Date) => import('./links-selector-core.js').SelectorDay, isCover?: (line: number) => boolean }} TableColumn
 */

/**
 * One day of one column as a cell: Team Week View's text, colour class and spoken words — a cover week's spare day and
 * a Sunday shift say what they are, because a cell is all there is.
 * @param {import('./links-selector-core.js').SelectorDay} day @param {Date} date @param {boolean} cover
 * @param {TeamMember|null} [member] the column's roster row, for With mine's own column
 * @returns {{ html: string, cls: string, label: string }}
 */
function tableCell(day, date, cover, member = null) {
    if (day.blank) return { html: '', cls: '', label: '' };
    const { shift, christmasLeave } = day;
    const cls = TV_CLASS[/** @type {keyof typeof TV_CLASS} */ (dayKind(shift, member))] ?? '';
    if (shift === 'RD' || shift === 'OFF') return { html: '–', cls, label: 'Rest day' };
    if (shift === 'SPARE') return { html: '📋 Spare', cls, label: cover ? 'Spare, a cover week' : 'Spare day' };
    if (shift === 'AL') return { html: '🏖️ AL', cls, label: christmasLeave ? CHRISTMAS_LEAVE_WORDS : 'Annual Leave' };
    const { emoji } = shiftBadgeParts(shift, member ?? undefined);
    const words = shiftWords(shift, member ?? NO_MEMBER, false);
    const sunday = date.getDay() === 0 && isWorkedShift(shift);
    // The emoji and the time on ONE line where the column has the room, the time under it where it has not: never the
    // time broken at its dash.
    return { html: `<span class="cmp-ico" aria-hidden="true">${emoji}</span> ${timeInCell(shift)}`,
        cls, label: sunday ? `${words}, overtime` : words };
}

/**
 * The same month in every column, side by side: a `.calendar-container` with the Calendar's heading and one table — a
 * row per date, a column per `columns` entry — that the swipe moves like a month: the reader's
 * roster and the new link.
 * @param {ReadonlyArray<TableColumn>} columns in order
 * @param {number} startLine @param {number} year @param {number} month 0-indexed
 * @param {{ today?: Date, caption: string, weeksOf: string }} opts  `weeksOf`: whose weeks the heading names, since not
 *   every column runs on them — "Balanced V6 weeks 2–4", your own roster beside it running on its own weeks
 * @returns {HTMLElement}
 */
export function buildSelectorTable(columns, startLine, year, month, opts) {
    const today = opts.today ?? new Date();
    const container = document.createElement('div');
    container.className = 'calendar-container selector-compare';
    container.dataset.selectorMonth = monthParam({ year, month });

    const lines = monthLines(startLine, year, month);
    const header = document.createElement('div');
    header.className = 'calendar-header';
    const weekWord = `${escapeHtml(opts.weeksOf)} week`;
    header.innerHTML = createCalendarHeader(lines?.first ?? '', lines?.last ?? '', lines ? weekWord : '', month, year, ROTATING_LINES);
    container.appendChild(header);

    const monthName = MONTH_NAMES[month];
    const span = columns.length;
    const colClass = (/** @type {TableColumn} */ c) => `${c.chosen ? ' cmp-chosen' : ''}${c.kind === 'mine' ? ' cmp-mine' : ''}`;
    const head = columns.map(c => `<th scope="col" class="cmp-col${colClass(c)}"${c.chosen ? ' aria-current="true"' : ''}>${escapeHtml(c.name)}</th>`).join('');
    const rows = tableRows(startLine, year, month);
    // WHAT A CELL CANNOT SAY, said under the table (staff-copy.md: educate at the point of use): a month's grid has the
    // day panel for it, and these cells open nothing. Only for what this month shows — the day panel's own words.
    let sundayWorked = false, cover = false;
    // Each week is its own row group, headed by its "Week N" row (`scope="rowgroup"`), so a screen reader names the week
    // with each day in it; a row before the first week heading opens a group of its own.
    const rowHtml = (/** @type {typeof rows[number]} */ row) => {
        if (row.kind === 'week') return `<tr class="cmp-week"><th scope="rowgroup" colspan="${span + 1}">Week ${row.line}</th></tr>`;
        if (row.kind === 'before') {
            const dates = row.first.getDate() === row.last.getDate() ? `${row.first.getDate()}` : `${row.first.getDate()}–${row.last.getDate()}`;
            return `<tr class="cmp-before"><th scope="row" class="tv-name-col">${dates}</th>`
                + `<td class="tv-cell cmp-blank" colspan="${span}">Before the new link starts</td></tr>`;
        }
        const { date } = row;
        // The month's holiday markers, which bear on what a rota asks of you — not its pay markers, which do not differ
        // between rotas (the key hides those two here: links-selector.css).
        const marks = [isBankHoliday(date) ? ['⭐', 'bank holiday'] : null, isChristmasDay(date) ? ['🎄', 'Christmas Day'] : null,
            isEasterSunday(date) ? ['🐣', 'Easter Sunday'] : null].filter(Boolean);
        const marksHtml = marks.map(m => ` <span aria-hidden="true">${/** @type {string[]} */ (m)[0]}</span><span class="visually-hidden">, ${/** @type {string[]} */ (m)[1]}</span>`).join('');
        const isToday = isSameDay(date, today);
        const dayHead = `<th scope="row" class="tv-name-col cmp-day${date.getDay() === 0 ? ' cmp-sunday' : ''}${isToday ? ' cmp-today' : ''}">`
            + `<span class="cmp-wd">${SHORT_DAY_NAMES[date.getDay()]}</span> <span class="cmp-dn">${date.getDate()}</span>`
            + `<span class="visually-hidden"> ${monthName}${isToday ? ', today' : ''}</span>${marksHtml}</th>`;
        const cells = columns.map(c => {
            const day = c.dayAt(date);
            const isCover = !day.blank && day.shift === 'SPARE' && !!c.isCover?.(day.line);
            if (!day.blank && date.getDay() === 0 && isWorkedShift(day.shift)) sundayWorked = true;
            if (isCover) cover = true;
            const cell = tableCell(day, date, isCover, c.member);
            return `<td class="tv-cell ${cell.cls}${colClass(c)}" aria-label="${escapeHtml(`${c.name}: ${cell.label}`)}">${cell.html}</td>`;
        }).join('');
        return `<tr>${dayHead}${cells}</tr>`;
    };
    /** @type {string[][]} */
    const groups = [[]];
    for (const row of rows) {
        if (row.kind === 'week' && groups[groups.length - 1].length) groups.push([]);
        groups[groups.length - 1].push(rowHtml(row));
    }
    const body = groups.filter(g => g.length).map(g => `<tbody>${g.join('')}</tbody>`).join('');
    // What each column adds up to, over the SAME days in every column — the days from the link's start — so "Your roster
    // today" is never counted over a longer month than the proposal beside it.
    const dates = countedDates(year, month);
    const from = countedFrom(dates, year, month);
    // A row per count and a number per column, headed like a week: the numbers for one count sit side by side, as the days do.
    const totalsRow = dates.length ? `<tbody class="cmp-totals"><tr class="cmp-week"><th scope="rowgroup" colspan="${span + 1}">`
        + `${escapeHtml(monthName)} in total${from ? `, ${escapeHtml(from)}` : ''}</th></tr>`
        + totalsRows(columns.map(c => dayTotals(c.dayAt, dates, c.member))).map(r =>
            `<tr class="cmp-total-row cmp-total--${r.key}"><th scope="row" class="tv-name-col cmp-total-name">`
            + `${r.icon ? `<span class="cmp-total-ico" aria-hidden="true">${r.icon}</span> ` : ''}${escapeHtml(r.label)}</th>`
            + r.counts.map((n, i) => `<td class="tv-cell cmp-total-n ${TOTAL_FILL[r.key] ?? ''}${colClass(columns[i])}">${n}</td>`).join('')
            + '</tr>').join('')
        + '</tbody>' : '';
    const foot = [
        sundayWorked ? SUNDAY_OVERTIME_WORDS : '',
        cover ? `Spare is a cover week: ${COVER_WEEK_WORDS}` : '',
    ].filter(Boolean).join(' ');

    const wrap = document.createElement('div');
    wrap.className = 'cmp-wrap';
    wrap.innerHTML = `<table class="team-table cmp-table">
        <caption class="visually-hidden">${escapeHtml(opts.caption)}: ${monthName} ${year}</caption>
        <thead><tr><th scope="col" class="tv-name-col">Day</th>${head}</tr></thead>
        ${body}${totalsRow}</table>${foot ? `<p class="cmp-foot">${foot}</p>` : ''}`;
    container.appendChild(wrap);
    return container;
}

/**
 * ONE PROPOSAL'S WHOLE YEAR (owner decision: the same as the Calendar's year view): twelve small months, every day
 * coloured by kind in the app's colours (Team Week View's `.tv-*` fills — early orange, late blue, a pair that stays
 * apart for common colour-blindness), so the RHYTHM shows. A small cell cannot carry a time, so it says it aloud
 * (`aria-label`), and a month's name opens that month. Days before the start are blank: a year is the proposal's alone.
 * @param {{ code: string, patterns: Record<string, Record<string, string>> }} proposal
 * @param {number} startLine @param {number} year
 * @param {{ today?: Date, firstMonth?: number, lastMonth?: number }} [opts] the months of the year the page can show
 * @returns {HTMLElement}
 */
export function buildSelectorYear(proposal, startLine, year, opts = {}) {
    const today = opts.today ?? new Date();
    const container = document.createElement('div');
    container.className = 'calendar-container selector-year';
    container.dataset.selectorYear = String(year);
    const head = document.createElement('div');
    head.className = 'calendar-header';
    // The year's heading in the month's shape (createCalendarHeader): its arrows' places either side of the title.
    head.innerHTML = `<span class="sp-slot" data-slot="prev"></span><div class="sp-title"><h2 class="yr-title">${year}</h2></div><span class="sp-slot" data-slot="next"></span>`;
    container.appendChild(head);

    const grid = document.createElement('div');
    grid.className = 'yr-months';
    const first = opts.firstMonth ?? 0, last = opts.lastMonth ?? 11;
    for (let m = first; m <= last; m++) {
        const monthName = MONTH_NAMES[m];
        const lead = new Date(year, m, 1).getDay();
        const days = new Date(year, m + 1, 0).getDate();
        let cells = '';
        for (let i = 0; i < lead; i++) cells += '<td class="yr-pad" aria-hidden="true"></td>';
        for (let d = 1; d <= days; d++) {
            const date = new Date(year, m, d);
            const day = dayOn(proposal, startLine, date);
            const weekday = FULL_DAY_NAMES[date.getDay()];
            const isToday = isSameDay(date, today) ? ' yr-today' : '';
            if (day.blank) {
                cells += `<td class="yr-day yr-blank" aria-label="${weekday} ${d}: before the new link starts">${d}</td>`;
            } else {
                const cls = TV_CLASS[/** @type {keyof typeof TV_CLASS} */ (getShiftClass(day.shift))] ?? '';
                // A cover week's spare day says so, as the table's cell does (tableCell): "Spare" alone teaches nothing.
                const words = day.christmasLeave ? CHRISTMAS_LEAVE_WORDS
                    : day.shift === 'SPARE' && isCoverLine(proposal, day.line) ? 'Spare, a cover week' : shiftWords(day.shift, NO_MEMBER, false);
                const sunday = date.getDay() === 0 && isWorkedShift(day.shift) ? ', overtime' : '';
                cells += `<td class="yr-day ${cls}${isToday}" aria-label="${weekday} ${d}: ${escapeHtml(words)}${sunday}">${d}</td>`;
            }
            if ((lead + d) % 7 === 0 && d < days) cells += '</tr><tr>';
        }
        const tail = (7 - ((lead + days) % 7)) % 7;
        for (let i = 0; i < tail; i++) cells += '<td class="yr-pad" aria-hidden="true"></td>';
        const section = document.createElement('section');
        section.className = 'yr-month';
        section.innerHTML = `<h3 class="yr-name"><button type="button" class="yr-open" data-year="${year}" data-month="${m}"
                aria-label="${monthName} ${year}: open the month">${monthName}</button></h3>
            <table class="yr-grid"><caption class="visually-hidden">${monthName} ${year}</caption>
                <thead><tr>${SHORT_DAY_NAMES.map(n => `<th scope="col" aria-label="${FULL_DAY_NAMES[SHORT_DAY_NAMES.indexOf(n)]}">${n[0]}</th>`).join('')}</tr></thead>
                <tbody><tr>${cells}</tr></tbody></table>`;
        grid.appendChild(section);
    }
    container.appendChild(grid);
    const dates = countedDates(year, first, last);
    if (dates.length) container.appendChild(totalsBlock(String(year), dates, year, first,
        dayTotals(date => dayOn(proposal, startLine, date), dates), startLine));
    return container;
}

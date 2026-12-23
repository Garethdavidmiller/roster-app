// @ts-check
/**
 * calendar-renderer.js — Calendar cell and container building for index.html.
 *
 * Owns: buildCalendarContainer (the month grid, or the panel that stands in for it) and its parts —
 *   createCalendarHeader, createDayCell, cellFace, drawCellFace, dayCellParts, dayCellName (the words: shift-words.js),
 *   dayMarkers, weekContext, changeProvenance — getSwipeDirection, setSnapshotSource (where the
 *   member's own stored copy is read from), monthOnScreen (what a month shows: the one rule the
 *   grid and the legend both ask) and rovingCellFor (which cell a drawn grid gives focus to).
 * Does NOT own: display state (calendar-app.js), override fetching (calendar-overrides.js),
 *   member selection (calendar-member.js).
 * Edit here for: day cell HTML, calendar grid structure, month header, swipe maths.
 */

import { DAY_NAMES, MONTH_NAMES, isBankHoliday, isChristmasDay, isEasterSunday, isPayday, isCutoffDate, getShiftClass, getShiftBadge, shiftBadgeParts, getWeekNumberForDate, getRosterForMember, resolveMemberRoster, getBaseShift, isWorkedShift, getPatternShift, SWIPE_THRESHOLD, SWIPE_VELOCITY } from './roster-data.js';
import { escapeHtml } from './html-utils.js';
import { isSameDay, formatISO, isSunday, DAY_NAMES_FULL } from './date-format.js';
import { isBeforeMemberStart, isOtherValue, isChristmasOrBoxingDay, isRestShift, hoursSlotTime } from './override-utils.js';
import { isChristmasLeaveDay, resolveDayShift, isUncountedChristmasLeave, allowanceForBoxingDay } from './christmas-leave.js';
import { carriedFrom } from './leave-year.js';
import { workedTimes } from './team-overlap.js';
// The words for a day (shift-words.js) — shared with Team Week View and the Links Selector, so a day reads the same
// on every surface.
import { shiftWords, shiftExplanation, splitShiftLine, CHRISTMAS_LEAVE_WORDS } from './shift-words.js';
import { getCurrentMember } from './calendar-member.js';
import { rosterOverridesCache, monthKey } from './calendar-overrides.js';
import { knowledgeOf, decideDisplay } from './calendar-data-state.js';
/** @typedef {import('./roster-data.js').TeamMember} TeamMember */

/**
 * WHO changed a day, in one short line — or nothing. A ROSTER UPLOAD's `changedBy` is whoever ran it, and
 * naming them would say they chose the shift; a MANUAL change names its person. '' for legacy rows without
 * `changedBy`: an absent line is honest, a guessed colleague's name is not.
 * **"LAST SAVED BY", NOT "CHANGED BY"**: `changedBy` is the LATEST writer (a second manager's range booking
 * rewrites the document), so the app says the weaker, true thing.
 * @param {string|undefined} source     'manual' | 'roster_import'
 * @param {string|undefined} changedBy  the writer's member name
 * @returns {string}
 */
function changeProvenance(source, changedBy) {
    if (source === 'roster_import') return 'From the weekly roster';
    return changedBy ? `Last saved by ${changedBy}` : '';
}

/**
 * WHAT IS TRUE OF THIS DATE — the day markers as icon + name, one authority, using the cell's OWN
 * `::before`/`::after` icons from `index.css` (⭐ 💷 ✂️ 🐣 🎄) — the panel is where a member asks "what is
 * that star?". `Today` gets a glyph of its own (a lone iconless chip reads as one that failed to load).
 * ORDER: what the day IS (Christmas, Easter, bank holiday), then Today, then what it PAYS. Boxing Day
 * deliberately absent, as in the cell (26 December reads as an overtime opportunity). Pure — booleans, so it
 * cannot disagree with the cell's classes.
 * @param {{isToday?:boolean, isBH?:boolean, isXmas?:boolean, isEaster?:boolean, isPay?:boolean, isCutoff?:boolean}} f
 * @returns {{icon:string, label:string}[]}
 */
export function dayMarkers(f) {
    const out = [];
    if (f.isXmas)   out.push({ icon: '🎄', label: 'Christmas Day' });
    if (f.isEaster) out.push({ icon: '🐣', label: 'Easter Sunday' });
    if (f.isBH)     out.push({ icon: '⭐', label: 'Bank holiday' });
    if (f.isToday)  out.push({ icon: '📍', label: 'Today' });
    if (f.isPay)    out.push({ icon: '💷', label: 'Payday' });
    if (f.isCutoff) out.push({ icon: '✂️', label: 'Pay cut-off' });
    return out;
}

/**
 * WHICH ROSTER WEEK THIS DATE FALLS IN — the panel's half of the header's week note (lost on a phone once the
 * panel opens).
 *   · **Never state a week for a FIXED line**: `currentWeek` there is WHICH pattern, not a rotation position.
 *   `weekPrefix` is `''` for exactly those members, the header's own test.
 *   · **Resolve per DATE**: both calls apply `resolveMemberRoster`, so a `rosterChanges` move gives that
 *   day's roster. In a transition month the header drops the label (`isTransitionMonth`) and the panel is the
 *   only place it shows.
 * @param {TeamMember|null|undefined} member the team member record
 * @param {Date} date  the date whose week is wanted
 * @returns {string} e.g. `'CEA Week 15'` — or `''` where the member has no rotating week
 */
export function weekContext(member, date) {
    if (!member || !date) return '';
    const { weekPrefix } = getRosterForMember(member, date);
    if (!weekPrefix) return '';
    return `${weekPrefix} ${getWeekNumberForDate(date, member)}`;
}

/**
 * Whether a month is not the one we are in, asked as it is DRAWN: every way of moving (the arrows, a swipe, the keys,
 * the picker, the date turning at midnight) draws the month, so none has to be followed.
 * @param {number} month 0–11  @param {number} year  @param {Date} [now]
 */
export const isAwayFromNow = (month, year, now = new Date()) => month !== now.getMonth() || year !== now.getFullYear();

/**
 * Builds the HTML string for the calendar's month/week header.
 * Pure — takes explicit params, reads no global state.
 * `cycleWeeks` — the rotation's length, so a month that runs off the end of the cycle and starts it
 * again can say so; omitted, a range is written as it comes.
 * `named` — the Calendar's heading, which carries the name picker on the quiet line beside the weeks; the Links
 * Selector's carries the weeks alone.
 *
 * THE HEADING'S SHAPE (Satin; the Calendar's own since its move to Satin only, docs/SATIN_ONLY_PLAN.md 2.11): a place
 * for each arrow either side of the title, and under the month the quiet line — the name, a dot, the weeks. Each place
 * (`.sp-slot`) is filled once the panel is in the page, with the real control in the month on screen and an inert copy
 * everywhere else (calendar-month-head.js says why that is decided then, not here).
 *
 * `away` — THE WAY BACK TO NOW (owner, 21 Dec 2026): on any month but this one the quiet line reads "📍 Back to this
 * month" where the weeks were, as Admin's week and Pay's payslip do. It takes a line the heading already has, so nothing
 * moves and nothing is covered; the gold pill over the bar it replaced hid part of the key. The weeks stay in the
 * markup, undrawn (`sp-away`, index-loading.css), because a printout's masthead names them (satin-common.js).
 */
export function createCalendarHeader(/** @type {any} */ firstWeekNum, /** @type {any} */ lastWeekNum, /** @type {string} */ weekPrefix, /** @type {number} */ month, /** @type {number} */ year, cycleWeeks = 0, named = false, away = false) {
    let weekDisplay = '';
    if (weekPrefix !== '') {
        if (firstWeekNum === lastWeekNum) {
            weekDisplay = `${weekPrefix} ${firstWeekNum}`;
        } else {
            // Plural: the prefix ends in "Week" — "CEA Week" → "CEA Weeks", "BL Week" → "BL Weeks"
            const pluralPrefix = weekPrefix + 's';
            // En-dash for the range — matches the Team Week View's "19–25 July" strip.
            const span = (/** @type {number} */ a, /** @type {number} */ b) => (a === b ? `${a}` : `${a}–${b}`);
            // A MONTH THAT WRAPS THE CYCLE: one that starts in week 19 of 20 ends in week 3, and "CEA
            // Weeks 19–3" reads as a range run backwards. It is the end of one cycle and the start of
            // the next, so it says both. A THIN space after the comma (owner decision): this is the
            // note's longest form, and on the owner's phone it missed one line by a pixel.
            weekDisplay = firstWeekNum > lastWeekNum && cycleWeeks >= firstWeekNum
                ? `${pluralPrefix} ${span(firstWeekNum, cycleWeeks)},\u2009${span(1, lastWeekNum)}`
                : `${pluralPrefix} ${span(firstWeekNum, lastWeekNum)}`;
        }
    }
    // No "·" between the month and the week note: the note's smaller grey type already sets it
    // apart, and the dot was 8px of the budget that keeps a 360px phone on one line.
    const weeks = `<div class="week-info">
            ${weekDisplay ? `<span class="week-info-text">${weekDisplay}</span>` : ''}
        </div>`;
    // THE DOT SEPARATES THE NAME FROM THE WEEKS, SO IT IS DRAWN ONLY WHEN THERE ARE WEEKS: a member on a fixed line, and
    // any month a roster change runs through, has no week note, and a dot hanging after the name — "A. Name ·" — is
    // forbidden (owner decision; e2e/satin-calendar.spec.js).
    const dot = weekDisplay && !away ? '<span class="sp-dot" aria-hidden="true">·</span>' : '';
    const line = named
        ? `<div class="sp-sub${away ? ' sp-away' : ''}"><span class="sp-slot" data-slot="name"></span>${dot}${weeks}`
            + `${away ? '<span class="sp-slot" data-slot="back"></span>' : ''}</div>`
        : weeks;
    // THE MONTH IS THE PAGE'S SECOND HEADING, for a screen reader only (owner decision): someone who
    // moves by headings jumps from "Marylebone Roster" straight to the month. Its visible name stays the month-jump button,
    // which a heading cannot also be, so the heading is drawn nowhere (.visually-hidden) and changes no layout.
    return '<span class="sp-slot" data-slot="prev"></span><div class="sp-title">'
        + `<h2 class="visually-hidden">${MONTH_NAMES[month]} ${year}</h2>`
        + `<div class="month-year" role="button" tabindex="0" aria-label="Jump to month — currently ${MONTH_NAMES[month]} ${year}">${MONTH_NAMES[month]} ${year}</div>`
        + `${line}</div><span class="sp-slot" data-slot="next"></span>`;
}

/**
 * The WORDS a day cell shows after its date: the badge's word, and the time beneath it when the
 * cell prints one. ONE answer for the cell and for its name, so the name cannot describe a
 * cell other than the one on screen — `createDayCell` renders from it, `dayCellName` speaks from it.
 *
 * RDW and Other days use rdwTime as a side-channel display string (shift itself is a sentinel:
 * 'RDW', or an Other-family value like 'TRG RDW'). Both always keep their OWN badge regardless of
 * permanentShift — distinct pay/day categories, never Early/Late.
 * @param {string} shift
 * @param {string|undefined} permanentShift
 * @param {boolean} isWorkedDay
 * @param {string} [rdwTime]
 * @returns {{ forced: 'late'|'early'|null, badgeWord: string, timeShown: string }}
 */
export function dayCellParts(shift, permanentShift, isWorkedDay, rdwTime = '') {
    const isOther = isOtherValue(shift);
    const forced = shift !== 'RDW' && !isOther && isWorkedDay
        && (permanentShift === 'late' || permanentShift === 'early') ? permanentShift : null;
    const badgeWord = forced === 'late' ? 'Late' : forced === 'early' ? 'Early' : shiftBadgeParts(shift).word;
    const displayTime = hoursSlotTime(shift, rdwTime);
    const timeShown = isWorkedDay && (!permanentShift || shift === 'RDW' || isOther) && displayTime ? displayTime : '';
    return { forced, badgeWord, timeShown };
}

/**
 * A day cell's accessible NAME, which CONTAINS WHAT THE CELL SHOWS, in the order it shows it.
 *
 * WCAG 2.5.3, Label in Name: somebody driving the phone by voice says what they see — "tap 20" —
 * and that works only if those words are in the name, in that order (axe checks it word by word).
 * So the cell's own words come first (weekday, day, badge, time) and the markers and the month
 * after them. Where the badge abbreviates — AL, RDW, Train, Ind, Unknown — the full words follow it,
 * so a screen reader still hears "Annual Leave" and not "A L" alone. Where they would only add
 * "shift" or "day" to the badge's word, they are said when no time stands between, and not otherwise.
 * @param {{ weekday: string, day: number, badgeWord: string, timeShown: string, fullWords: string,
 *   markers: string, monthYear: string }} p
 * @returns {string}
 */
export function dayCellName({ weekday, day, badgeWord, timeShown, fullWords, markers, monthYear }) {
    const shown = [badgeWord, timeShown].filter(Boolean).join(' ');
    const words = splitShiftLine(fullWords).words;
    const plain = new RegExp(`^${badgeWord.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}( (shift|day))?$`, 'i').test(words);
    const spoken = plain ? (timeShown ? shown : words) : `${shown}, ${words}`;
    return `${weekday} ${day} — ${spoken}${markers ? ` — ${markers}` : ''} — ${monthYear}`;
}

/**
 * Builds the inner HTML for a single day cell. Pure — takes explicit params.
 * rdwTime — actual shift time for RDW overrides, since shift='RDW' sentinel.
 */
export function createDayCell(/** @type {Date} */ date, /** @type {string} */ shift, /** @type {string|undefined} */ permanentShift, /** @type {boolean} */ isWorkedDay, rdwTime = '') {
    const { forced, timeShown } = dayCellParts(shift, permanentShift, isWorkedDay, rdwTime);
    const badge = forced === 'late'
        ? '<span class="shift-badge badge-late"><span aria-hidden="true">🌙</span><span>Late</span></span>'
        : forced === 'early'
            ? '<span class="shift-badge badge-early"><span aria-hidden="true">☀️</span><span>Early</span></span>'
            : getShiftBadge(shift);
    // Escape the override value BEFORE inserting the intentional <wbr> — the value can be an
    // unvalidated legacy/Admin-SDK Firestore value, and this goes into innerHTML (the team view
    // escapes the same field). Word-break after the hyphen so "06:20-14:20" wraps as "06:20-"/"14:20".
    const displayTimeHtml = timeShown ? escapeHtml(timeShown).replace('-', '-<wbr>') : '';
    return `
        <div class="day-number">${date.getDate()}</div>
        ${badge}
        ${displayTimeHtml ? `<div class="shift-time">${displayTimeHtml}</div>` : ''}
    `;
}

/**
 * THE CELL'S FACE (Satin; the Calendar's own since its move to Satin only, docs/SATIN_ONLY_PLAN.md 2.11): the date and,
 * in the corner, what the day is or pays; the word on one line and the times even beneath. Worked out from the same
 * parts `createDayCell` draws the badge and time from (`dayCellParts`, `shiftBadgeParts`), so it can never say other than
 * the badge and time the cell carries (both stay, for the cell's name and for print, which draws them). Pure.
 * @param {{ shift: string, permanentShift?: string, isWorkedDay: boolean, rdwTime?: string,
 *   markers: { icon?: string, label?: string }[], rest: boolean }} p  `rest`: the cell is a rest day (`rest-day`)
 * @returns {{ words: [string, string][], corner: string, glyph: string }} each drawn word as [class, words], and the
 *   corner's marks, or else the kind's emoji there ('' for neither)
 */
export function cellFace({ shift, permanentShift, isWorkedDay, rdwTime = '', markers, rest }) {
    const { forced, badgeWord: word, timeShown } = dayCellParts(shift, permanentShift, isWorkedDay, rdwTime);
    const badge = forced === 'late' ? { cls: 'badge-late', emoji: '🌙' } : forced === 'early' ? { cls: 'badge-early', emoji: '☀️' }
        : shiftBadgeParts(shift);
    const t = timeShown.replace(/\s/g, '');
    /** @type {[string, string][]} */
    let words;
    if (/^\d\d:\d\d-\d\d:\d\d$/.test(t)) {
        const [start, end] = t.split('-');
        words = [['sf-kind', word], ['sf-start', start], ['sf-end', end]];
    } else if (t && badge.cls === 'badge-unknown') {
        // A VALUE THE APP CANNOT READ STAYS ON SHOW: it is the only clue a member has to
        // what was meant — "07:00-1500" is a mistyped time. It takes the word's place: "Unknown" is 50px at 11px and a
        // phone's day is 38–46px, so it never fitted. The corner's ❓ says the app could not read it, and the cell's name
        // says "Unknown" in words. Broken after its first hyphen, as a time.
        const cut = t.indexOf('-') + 1;
        words = (cut > 1 && cut < t.length ? [t.slice(0, cut), t.slice(cut)] : [t]).map(piece => /** @type {[string, string]} */ (['sf-raw', piece]));
    } else if (t === 'RDW' && isOtherValue(shift)) {
        // AN OTHER DAY PAID AS RDW SAYS SO (owner decision). Training on a rest day, or one
        // saved with the RDW tick, holds 'RDW' in its hours slot (`resolveEffectiveShift`): the print and the cell's name
        // say it, and both kinds of Other day share one colour, so without this the face could not tell
        // "Training paid as overtime" from "Training". It is drawn where a time would be, under the kind's word.
        words = [['sf-kind', word], ['sf-start', 'RDW']];
    } else {
        words = [['sf-word', word]];
    }
    // THE CORNER SAYS ONE THING (owner decision: the bank holiday's star and the shift's emoji were "fighting for the
    // same position", and Christmas Day's tree was drawn twice). The date stands alone at the top left; the top right
    // holds what the day IS or PAYS when it is something you would otherwise miss — a bank holiday ⭐, Easter 🐣, payday
    // 💷, cut-off ✂️ — and otherwise the shift's emoji, which the day's word already says. Christmas Day's mark is the
    // tree (index.css), its bank holiday included, so it is not repeated here: at the day's foot, or in this corner on a
    // 25 December with times drawn under its word (index-loading.css). The day sheet still lists every marker.
    const christmas = markers.some(m => m.label === 'Christmas Day');
    const corner = markers.filter(m => m.label !== 'Today' && m.label !== 'Christmas Day' && !(christmas && m.label === 'Bank holiday'))
        .map(m => m.icon ?? '').join('');
    return { words, corner, glyph: !corner && !rest ? badge.emoji : '' };
}

/**
 * Draw a cell's face (`cellFace`) into the cell `createDayCell` has just filled: the corner, then the words. A filler day
 * of the next or last month, and a Links Selector day before its proposal starts, have no face.
 *
 * THE WORDS ARE DRAWN, NOT WRITTEN: each one is its span's `data-t`, painted by CSS
 * (`.sf-body [data-t]::before`). The cell's spoken name already says them — "Late 14:00-22:30" — and written as text,
 * start and end on lines of their own read "Late 14:0022:30", which is not in that name, so a voice command naming what
 * it sees could miss the day (WCAG 2.5.3, Label in Name). Drawn, there is nothing to miss; the corner and the words'
 * box are `aria-hidden` too.
 * @param {HTMLElement} cell
 * @param {ReturnType<typeof cellFace>} face
 */
export function drawCellFace(cell, face) {
    const span = (/** @type {string} */ cls) => { const e = document.createElement('span'); e.className = cls; return e; };
    const mark = face.corner ? span('sf-corner') : face.glyph ? span('sf-glyph') : null;
    if (mark) {
        mark.setAttribute('aria-hidden', 'true');
        mark.textContent = face.corner || face.glyph;
        cell.appendChild(mark);
    }
    const body = document.createElement('div');
    body.className = 'sf-body';
    body.setAttribute('aria-hidden', 'true');
    for (const [cls, t] of face.words) {
        const w = span(cls);
        w.dataset.t = t;
        body.appendChild(w);
    }
    cell.appendChild(body);
}

/**
 * Calculate swipe direction from pointer coordinates.
 * Returns 'left', 'right', or null if the gesture doesn't qualify.
 * Commits if distance ≥ SWIPE_THRESHOLD OR velocity ≥ SWIPE_VELOCITY (fast flick).
 */
export function getSwipeDirection(/** @type {number} */ startX, /** @type {number} */ startY, /** @type {number} */ endX, /** @type {number} */ endY, /** @type {number} */ elapsed) {
    const deltaX = endX - startX;
    const deltaY = endY - startY;
    // Swipe must be mostly horizontal (< 30° from horizontal axis)
    const angle = Math.abs(Math.atan2(deltaY, deltaX) * 180 / Math.PI);
    const isHorizontal = angle < 30 || angle > 150;
    if (!isHorizontal) return null;
    const distance = Math.abs(deltaX);
    const velocity = elapsed > 0 ? distance / elapsed : 0;
    if (distance < SWIPE_THRESHOLD && velocity < SWIPE_VELOCITY) return null;
    return deltaX > 0 ? 'right' : 'left';
}

/**
 * The grid we draw INSTEAD of the month when its overrides are not known yet (CALENDAR_DATA.md 1).
 *
 * Deliberately not a skeleton of the real grid: `.calendar-fetching` leaves the shift times legible
 * underneath, reading as "here is your roster" when the truthful message is "this is not your roster
 * yet". A cell that might be wrong must not be on screen at all. The copy names what is missing,
 * because a rest day drawn without its overrides looks exactly like a rest day.
 *
 * THE MONTH'S SHAPE, EMPTY (owner decision: "Turn the prototypes into reality"). Under the message sits a ghost of
 * the month — its weekday row and one empty tile a day, the month's own weeks — with NO times, words or numbers in it:
 * what the month will look like, never what it holds. The page keeps the month's height while it waits, so nothing
 * jumps when the month arrives, and the message is a card over the ghost (index-loading.css, the `body.satinpage
 * .cp-ghost` / `.cp-card` rules). The ghost is `aria-hidden`: a screen reader hears the message alone.
 *
 * @param {'loading'|'unavailable'} display
 * @param {() => void} [onRetry]  omit to draw no button (see buildCalendarContainer's opts)
 * @param {number} [month] 0–11, for the ghost's shape  @param {number} [year]
 * @returns {HTMLElement}
 */
function buildGridPlaceholder(display, onRetry, month, year) {
    const panel = document.createElement('div');
    const failed = display === 'unavailable';
    panel.className = `calendar-pending${failed ? ' calendar-pending--failed' : ''}`;
    // status vs alert: a wait is a passing condition and must not interrupt, a failure is the end of
    // the road for this month and should be spoken when it happens.
    panel.setAttribute('role', failed ? 'alert' : 'status');
    // NEUTRAL WORDS, NOT "YOUR": this panel stands over a colleague's calendar as often as the
    // reader's own. And the failure says WHY the month is held back.
    const card = document.createElement('div');
    card.className = 'cp-card';
    card.innerHTML = failed
        ? '<div class="calendar-pending-emoji" aria-hidden="true">⚠️</div>'
          + '<h2>Couldn’t check this month</h2>'
          + '<p>Annual leave, absences and shift changes couldn’t be loaded, so this month isn’t '
          + 'shown: without them it could show the wrong shifts. If it keeps happening, check the signal, or tell the admin.</p>'
        : '<div class="calendar-pending-emoji" aria-hidden="true">⏳</div>'
          + '<h2>Checking this month</h2>'
          + '<p>Loading annual leave, absences and shift changes.</p>';
    if (failed && onRetry) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'calendar-pending-retry';
        btn.textContent = 'Try again';
        btn.addEventListener('click', () => onRetry());
        card.appendChild(btn);
    }
    if (typeof month === 'number' && typeof year === 'number') panel.appendChild(buildGhostMonth(month, year));
    panel.appendChild(card);
    return panel;
}

/**
 * The month's shape with nothing in it (see `buildGridPlaceholder`): seven weekday marks, then a tile a day from the
 * Sunday the grid starts on to the Saturday it ends on — the days outside the month are spaces, as the real grid's are.
 * @param {number} month 0–11 @param {number} year
 * @returns {HTMLElement}
 */
function buildGhostMonth(month, year) {
    const ghost = document.createElement('div');
    ghost.className = 'cp-ghost';
    ghost.setAttribute('aria-hidden', 'true');
    const lead = new Date(year, month, 1).getDay();
    const days = new Date(year, month + 1, 0).getDate();
    const cells = Math.ceil((lead + days) / 7) * 7;
    let html = '<span class="cp-h"></span>'.repeat(7);
    for (let i = 0; i < cells; i++) html += `<span class="cp-d${i < lead || i >= lead + days ? ' cp-out' : ''}"></span>`;
    ghost.innerHTML = html;
    return ghost;
}

/** What a render that THREW tells the reader: the same words wherever the Calendar fails to draw or start. */
export const RENDER_FAILED_WORDS = Object.freeze({
    heading: 'Couldn’t display this roster',
    body: 'Close the app and open it again. If it keeps happening, contact the admin.',
});

/**
 * The panel drawn when a month's render THROWS — a month HEADING, then the error in place of the grid.
 *
 * THE HEADING IS KEPT FOR THE CONTROLS. The real ‹ › and the name picker live in the month on screen
 * (calendar-month-head.js puts them in its heading's slots). An error panel with no heading would leave them out of
 * the page for the rest of the visit, so a reader whose month could not be drawn could neither
 * move the month nor pick another name, and a reload, which an installed iPhone app cannot do, would be the only way out. With
 * a heading, the watcher puts them back, as it does for every month. Nothing of the roster is read here: the month's name
 * alone, so a heading that fails too is the one thing this cannot draw (the page then falls back to the bare error).
 * @param {number} month 0–11  @param {number} year
 * @returns {HTMLElement}
 */
export function buildRenderErrorPanel(month, year) {
    const container = document.createElement('div');
    container.className = 'calendar-container';
    const header = document.createElement('div');
    header.className = 'calendar-header';
    header.innerHTML = createCalendarHeader(0, 0, '', month, year, 0, true, isAwayFromNow(month, year));
    container.appendChild(header);
    const err = document.createElement('div');
    err.className = 'calendar-error';
    err.setAttribute('role', 'alert');
    err.innerHTML = `<h2><span aria-hidden="true">⚠️</span> ${RENDER_FAILED_WORDS.heading}</h2><p>${RENDER_FAILED_WORDS.body}</p>`;
    container.appendChild(err);
    return container;
}

/** @type {((memberName: string, year: number, month: number) => Map<string, any>|null) | null} */
let _snapshotSource = null;

/**
 * Register where a month's stored own-roster copy comes from. Set once by calendar-app.js (the
 * source itself is calendar-own-copy.js), so every caller of `buildCalendarContainer` — the month
 * render AND the swipe carousel's adjacent panels — gets the same answer.
 * @param {((memberName: string, year: number, month: number) => Map<string, any>|null) | null} fn
 */
export function setSnapshotSource(fn) { _snapshotSource = fn; }

/**
 * WHAT A MONTH SHOWS ON SCREEN — the one rule, asked by the grid AND the legend (two copies could forget the
 * stored copy or disagree).
 * THE MEMBER'S OWN COPY STANDS IN FOR A MONTH STILL LOADING (CALENDAR_DATA.md 17) — `loading` only; a failed
 * month keeps its failure panel. Drawn `stale` and LABELLED, read here, never merged into
 * `rosterOverridesCache`. Whether a copy may be offered is calendar-own-copy.js's decision. The ready metric
 * (calendar-app.js) deliberately does not ask this.
 * @param {TeamMember|null|undefined} member - whose month; null or undefined means no stored copy can apply
 * @param {number} year
 * @param {number} month - 0-indexed
 * @param {Map<string, any>|null} [given] - a copy the caller already holds (the pre-grant paint);
 *   omitted, the registered source is asked (`setSnapshotSource`)
 * @returns {{ display: 'render'|'stale'|'loading'|'unavailable', snapshot: Map<string, any>|null }}
 *   `display` is how the grid draws; `snapshot` is the stored copy it is drawn from, or null
 */
export function monthOnScreen(member, year, month, given) {
    const display = decideDisplay(knowledgeOf(monthKey(year, month)));
    const snapshot = display === 'loading' && member
        ? (given !== undefined ? given : _snapshotSource?.(member.name, year, month) ?? null)
        : null;
    return { display: snapshot ? 'stale' : display, snapshot };
}

/** Two spellings of rest are one: some lines write a rest day 'OFF', and a saved one is always 'RD'. @param {string} a @param {string} b */
const sameShift = (a, b) => a === b || (isRestShift(a) && isRestShift(b));

/**
 * Build and return a populated calendar-container div for an explicit month/year (no global display state
 * mutated).
 * @param {number} month - 0-indexed JS month
 * @param {number} year
 * @param {{ onDayDetail?: Function, onRetryMonth?: Function, member?: any, snapshot?: Map<string, any>|null, checking?: boolean }} [opts]
 *   onDayDetail       — called when ANY day cell is activated, on every pointer type
 *   onRetryMonth      — called as (year, month) from the "Try again" button of the withheld-grid
 *                       panel. Omitted while the first 3-month read runs (calendar-app.js and
 *                       calendar-swipe.js both do), in which case no button is drawn — an inert
 *                       control is worse than none.
 *   checking          — the first 3-month read is still running. A cached month then draws no
 *                       "couldn't check" note: the check has not failed, it has not finished, and
 *                       the sync chip is that read's label.
 *   member            — draw this member rather than the selected one (the pre-grant paint, which
 *                       runs before the member selector exists)
 *   snapshot          — the member's OWN stored copy of this month (calendar-snapshot.js). Omitted,
 *                       the registered source is asked (`setSnapshotSource`).
 */
export function buildCalendarContainer(month, year, opts = {}) {
    const { onDayDetail, onRetryMonth, checking } = opts;
    const member = /** @type {import('./roster-data.js').TeamMember} */ (opts.member ?? getCurrentMember());
    const firstDay = new Date(year, month, 1);
    const lastDay  = new Date(year, month + 1, 0);
    // Resolve the roster descriptor for the displayed month so the week-prefix
    // label (e.g. "CES Week") follows any scheduled rosterChanges transition.
    const roster = getRosterForMember(member, firstDay);
    const today = new Date();
    const calendarContainer = document.createElement('div');
    calendarContainer.className = 'calendar-container';

    const firstWeekNum = getWeekNumberForDate(firstDay, member);
    const lastWeekNum  = getWeekNumberForDate(lastDay,  member);

    // A rosterChanges transition mid-month puts firstDay and lastDay on DIFFERENT rosters, so a
    // "Weeks X–Y" range would mix two numbering schemes (e.g. "CEA Weeks 6–2"). Detect it from the
    // resolved roster descriptor at each month end and suppress the week label for that one month —
    // every day cell is still resolved per-date and correct.
    const rFirst = member ? resolveMemberRoster(member, firstDay) : null;
    const rLast  = member ? resolveMemberRoster(member, lastDay)  : null;
    const isTransitionMonth = !!(rFirst && rLast)
        && (rFirst.rosterType !== rLast.rosterType || rFirst.currentWeek !== rLast.currentWeek);
    const weekPrefix = isTransitionMonth ? '' : roster.weekPrefix;

    const header = document.createElement('div');
    header.className = 'calendar-header';
    header.innerHTML = createCalendarHeader(firstWeekNum, lastWeekNum, weekPrefix, month, year, roster.cycleLength, true,
        isAwayFromNow(month, year));
    calendarContainer.appendChild(header);

    // ── May this month's shifts be drawn at all? (CALENDAR_DATA.md 1, 2) ────────────────────────
    //
    // The base roster below is always available locally — and for anybody with leave, an absence, a
    // changed shift or an RDW it is WRONG. Until a read has settled for this month, drawing the grid
    // states something the app does not know (calendar-data-state.js has the four states).
    //
    // The HEADER is deliberately built first and kept in every state: it carries the month label and
    // it is the mount point for the sync chip (calendar-initial-fetch.js watches for it). Withholding
    // it would take the retry away in exactly the states that need one.
    // The member's own stored copy stands in for a month still loading, drawn `stale` and labelled:
    // `monthOnScreen` holds the rule and its argument.
    const { display: _display, snapshot } = monthOnScreen(member, year, month, opts.snapshot);
    calendarContainer.dataset.overrideState = snapshot ? 'snapshot' : _display;
    if (snapshot) {
        const note = document.createElement('p');
        note.className = 'calendar-snapshot-note';
        note.setAttribute('role', 'status');
        note.textContent = 'Checking for changes…';
        calendarContainer.appendChild(note);
    }
    // A MONTH ANSWERED FROM THIS DEVICE'S CACHE IS LABELLED. `stale` promises "labelled as possibly
    // out of date, with a retry" (calendar-data-state.js). Where the first load's sync chip is on
    // screen it speaks alone (index.css). NOT WHILE THAT FIRST CHECK IS STILL RUNNING (`checking`):
    // nothing has failed; the check has not finished.
    if (_display === 'stale' && !snapshot && !checking) {
        const note = document.createElement('div');
        note.className = 'calendar-stale-note';
        const words = document.createElement('span');
        words.setAttribute('role', 'status');
        words.textContent = 'Saved copy — couldn’t check for changes';
        note.appendChild(words);
        if (onRetryMonth) {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'calendar-stale-retry';
            btn.textContent = 'Try again';
            btn.addEventListener('click', () => onRetryMonth(year, month));
            note.appendChild(btn);
        }
        calendarContainer.appendChild(note);
    }
    if (_display === 'loading' || _display === 'unavailable') {
        calendarContainer.appendChild(buildGridPlaceholder(_display,
            // Wrapped only when there IS one — an always-defined arrow would make the panel
            // draw a button that calls nothing on the callers that deliberately omit it.
            onRetryMonth ? () => onRetryMonth(year, month) : undefined, month, year));
        return calendarContainer;
    }

    const grid = document.createElement('div');
    grid.className = 'calendar-grid';
    // Single delegated click listener — replaces per-cell listener attachment.
    grid.addEventListener('click', (e) => {
        const cell = /** @type {HTMLElement|null} */ (/** @type {Element} */ (e.target).closest('.calendar-day'));
        // Exclude the greyed adjacent-month filler cells: they carry no data-detail-* attributes
        // (and are aria-hidden), so a tap would open a BLANK day-detail lightbox.
        if (!cell || cell.classList.contains('other-month')) return;
        // ONE RULE, EVERY POINTER: clicking a day opens the day panel (owner request — "I want the
        // day detail lightboxes like mobile on desktop"). There is no pointer branch here, and there
        // must not be one again.
        //
        // WHAT IT REPLACED, so nobody restores it by accident: a desktop click on a PAY-MARKED cell
        // jumped straight to the calculator, and a click on any other cell did nothing — the panel,
        // where the app explains what a day IS, was reachable on a mouse only by keyboard. The panel
        // carries the pay route as an explicit "Pay estimate" button (#dayDetailPayBtn,
        // calendar-al-lightbox.js), so the jump is one click deeper rather than lost, and VISIBLE.
        //
        // THE KEYBOARD IS DELIBERATELY UNCHANGED. Enter on a focused pay cell still jumps and
        // falls through to this panel when the jump is refused (calendar-keyboard.js): that is the
        // one route with no pointer to hover and no button to see, so it keeps its express path.
        onDayDetail?.(cell);
    });

    DAY_NAMES.forEach(day => {
        const dayHeader = document.createElement('div');
        dayHeader.className = 'day-header';
        dayHeader.textContent = day;
        grid.appendChild(dayHeader);
    });

    const startDay = firstDay.getDay();
    const prevMonthLastDay = new Date(year, month, 0);
    for (let i = 0; i < startDay; i++) {
        const adjacentMonthCell = document.createElement('div');
        adjacentMonthCell.className = 'calendar-day other-month';
        adjacentMonthCell.setAttribute('aria-hidden', 'true');
        const dayNum = prevMonthLastDay.getDate() - startDay + i + 1;
        adjacentMonthCell.innerHTML = `<div class="day-number">${dayNum}</div>`;
        grid.appendChild(adjacentMonthCell);
    }

    const daysInMonth = lastDay.getDate();
    for (let day = 1; day <= daysInMonth; day++) {
        const currentDate = new Date(year, month, day);

        // getBaseShift handles: Christmas RD, startDate suppression, roster lookup.
        let shift = getBaseShift(member, currentDate);

        // Firestore override — applied after the Christmas check so the base rule holds
        // for Dec 25, while Dec 26 (Boxing Day) can still become RDW for overtime. Resolved
        // via the ONE shared ladder (with Team view + the month legend) so the three consumers
        // can never disagree. An Other day keeps its raw grammar value in `shift` (the badge +
        // label parse it); rdwTime/otherDerivedRdw drive the hours slot.
        const dateStr = formatISO(currentDate);
        // Before the member joined, `getBaseShift` has already suppressed the shift and no override
        // may apply. A NAMED value because the "As rostered" branch below needs the same answer.
        const preStart = isBeforeMemberStart(member, currentDate);
        const override = preStart ? null
            : snapshot ? snapshot.get(dateStr) ?? null
            : rosterOverridesCache.get(`${member.name}|${dateStr}`);
        // WHAT THE ROSTER SAID BEFORE THE CHANGE. Captured here because the next line overwrites
        // `shift` with the effective value — and a rostered turn and a shift given on a SPARE week are
        // different things. `getBaseShift` has already applied start-date suppression, the Christmas
        // rules and any scheduled roster change, so this is the member's real base.
        const baseShift = shift;
        // CHRISTMAS LEAVE (owner decision; CALENDAR_DATA.md 19): due at work on 25 or 26 December by
        // the pattern shows as annual leave that is never counted, wherever nothing is recorded on the
        // day — christmas-leave.js has the rules. `isChristmasLeaveDay` already says no before a start date.
        const christmasDue = isChristmasLeaveDay(member, currentDate);
        const { shift: _effShift, rdwTime, derivedRdw: otherDerivedRdw, christmasLeave } =
            resolveDayShift(override, shift, isSunday(dateStr), christmasDue, isChristmasOrBoxingDay(dateStr));
        shift = _effShift;
        // WHAT THE MEMBER WAS ROSTERED, for the panel's "changed from" pair. `getBaseShift` makes
        // both Christmas days a rest day for everybody, so on a day the member was DUE at work the
        // pair would read "Rest → Annual Leave" about somebody rostered an early turn. The pattern is
        // what they were rostered.
        //
        // …BUT ONCE A RECORD HAS CHANGED THE DAY, WHAT IT CHANGED IS THE LEAVE. Unrecorded, a Christmas
        // day the member was due to work IS annual leave, so a record making it work changed it from
        // leave — compared with the pattern, a shift with the pattern's times would read "As rostered"
        // with no "changed by" line. A record that is itself LEAVE changed nothing from that leave, so
        // it is compared with the pattern again (against 'AL' it read "✓ As rostered" and lost who
        // recorded it). The same holds for ANY record that applies and is not leave — a correction to
        // a rest day, a spare day or an absence over contracted work as well as work — and the panel
        // then names the left badge as the Christmas leave it is, not as the base roster.
        const fromChristmasLeave = christmasDue && !christmasLeave && shift !== 'AL';
        const rosteredShift = christmasDue ? (fromChristmasLeave ? 'AL' : getPatternShift(member, currentDate)) : baseShift;
        // Leave here is never counted, from the pattern or recorded (christmas-leave.js → isUncountedChristmasLeave).
        const christmasNotCounted = isUncountedChristmasLeave(shift, dateStr, christmasLeave);

        const isWorkedDay = isWorkedShift(shift);
        const shiftClass = shift === 'RDW' || isOtherValue(shift)          ? getShiftClass(shift)
                         : isWorkedDay && member.permanentShift === 'late'  ? 'late-shift'
                         : isWorkedDay && member.permanentShift === 'early' ? 'early-shift'
                         : getShiftClass(shift);
        const dayCell = document.createElement('div');
        dayCell.className = `calendar-day ${shiftClass}`;
        dayCell.setAttribute('role', 'button');

        // The FULL word on tap/tooltip/aria (the badge carries the short one). Shared with the
        // base-roster line below, so the two can never describe the same value differently.
        const shiftLabel = christmasNotCounted ? CHRISTMAS_LEAVE_WORDS
            : shiftWords(shift, member, otherDerivedRdw);

        const isToday  = isSameDay(currentDate, today);
        const isBH     = isBankHoliday(currentDate);
        const isXmas   = isChristmasDay(currentDate);
        const isEaster = isEasterSunday(currentDate);
        const isPay    = isPayday(currentDate);
        const isCutoff = isCutoffDate(currentDate);

        // ONE list, two renderings: the hover tooltip's comma sentence and the day panel's icon
        // chips, so they cannot name different days.
        const markers = dayMarkers({ isToday, isBH, isXmas, isEaster, isPay, isCutoff });
        const extras  = markers.map(m => m.label).join(', ');
        const { badgeWord, timeShown } = dayCellParts(shift, member.permanentShift, isWorkedDay, rdwTime);
        dayCell.setAttribute('aria-label', dayCellName({
            weekday: DAY_NAMES_FULL[currentDate.getDay()], day: currentDate.getDate(), badgeWord, timeShown,
            fullWords: shiftLabel, markers: extras, monthYear: `${MONTH_NAMES[month]} ${year}`,
        }));
        dayCell.setAttribute('tabindex', '-1');
        const ttShift = shiftLabel + (shift === 'RDW' && rdwTime ? ` ${rdwTime}` : '');
        const ttParts = [ttShift];
        if (extras) ttParts.push(extras);
        dayCell.dataset.tooltip = ttParts.join(' · ');
        // Structured pieces for the tap-to-view day-detail lightbox (touch devices).
        dayCell.dataset.detailDay   = `${DAY_NAMES_FULL[currentDate.getDay()]} ${currentDate.getDate()} ${MONTH_NAMES[month]} ${year}`;
        // The year on its own, for the panel's "Leave dates" link — never parsed back out of the words.
        dayCell.dataset.detailYear  = String(currentDate.getFullYear());
        // WHOSE DAY THIS IS, for the panel's name line: the member this grid was drawn for, carried
        // by the cell like every other fact the panel shows, so the two cannot disagree.
        dayCell.dataset.detailWho   = member.name;
        // The roster week this date falls in — see `weekContext`, which also owns the one case
        // that must stay silent (a fixed line has no rotating week to state).
        const weekLabel = weekContext(member, currentDate);
        if (weekLabel) dayCell.dataset.detailWeek = weekLabel;
        dayCell.dataset.detailShift = ttShift;
        // The raw effective value, so the panel can lead with the day's OWN kind glyph from
        // `shiftBadgeParts`. Written on every day, changed or not, so the colour is a property of the
        // shift, not of "something happened".
        dayCell.dataset.detailShiftValue = shift;
        // What a Spare, Rest Day Working or Other day means, for the panel's line under the shift.
        const kindNote = shiftExplanation(shift, otherDerivedRdw);
        if (kindNote) dayCell.dataset.detailKindNote = kindNote;
        // THE DATE AND THE TIMES WORKED, for the panel's "Who's on with me" (team-overlap.js): offered only
        // on a day worked WITH times, and read from the same resolved value the cell draws, so the button
        // cannot appear on a rest day, leave or an absence. The times are the ones the hours slot prints
        // (`hoursSlotTime`, through `workedTimes`) — rdwTime included, or a Training day on the base shift's
        // hours would offer no button. The date is ISO, never parsed out of the words.
        dayCell.dataset.detailIso = dateStr;
        const timesWorked = workedTimes({ shift, rdwTime });
        if (timesWorked) dayCell.dataset.detailWorkedTimes = timesWorked;
        // A member whose worked turns all wear one kind (`permanentShift`): the cell's badge says that
        // kind whatever the time, so the panel is told too, or its glyph and pair would name the time's.
        if (member.permanentShift === 'early' || member.permanentShift === 'late') dayCell.dataset.detailPermanentShift = member.permanentShift;
        // Split so the panel can hold the TIME together across a wrap — see `splitShiftLine`.
        // Christmas leave heads the panel as plain "Annual Leave": the line under it says why, and
        // the "(Christmas, not counted)" the tooltip and the cell's name need would say it twice.
        const shiftLine = splitShiftLine(christmasNotCounted ? shiftWords(shift, member, false) : ttShift);
        dayCell.dataset.detailShiftWords = shiftLine.words;
        if (shiftLine.time) dayCell.dataset.detailShiftTime = shiftLine.time;
        // Compared on the VALUES, not the words: a permanent-early member's 06:20 and 07:00 both
        // read "Early shift", so comparing labels would hide exactly the change worth stating.
        // A suppressed override resolves back to the base, so it correctly produces no line.
        if (!sameShift(rosteredShift, shift)) {
            dayCell.dataset.detailBase = shiftWords(rosteredShift, member, false, true);
            // The raw VALUES, not rendered badges: the panel derives colour and emoji from
            // `shiftBadgeParts`, so it cannot give a shift a different colour from the cell that
            // was tapped — and nothing writes markup out of a `data-` attribute.
            dayCell.dataset.detailBaseShift = rosteredShift;
            dayCell.dataset.detailNowShift  = shift;
            // The left badge is the day's Christmas leave, not its base roster — the panel's caption
            // and spoken sentence say which (calendar-al-lightbox.js).
            if (fromChristmasLeave) dayCell.dataset.detailFromChristmas = '1';
            // The new value in full words WITH its time, for the panel's spoken sentence. The base
            // side already states its time for a member whose turns all wear one kind (`alwaysTime`);
            // the headline leaves it out, so "changed to Late shift" said nothing about a change that
            // is only a time. The same words as `ttShift` for every other member.
            dayCell.dataset.detailNowSaid = (christmasNotCounted ? shiftLabel : shiftWords(shift, member, otherDerivedRdw, true))
                + (shift === 'RDW' && rdwTime ? ` ${rdwTime}` : '');
            // Christmas leave is nobody's change — it comes from the roster — so a suppressed
            // document underneath it must not lend it a "changed by" line.
            const by = christmasLeave ? '' : changeProvenance(override?.source, override?.changedBy);
            if (by) dayCell.dataset.detailBy = by;
        } else if (_display === 'render' && !preStart) {
            // NOTHING WAS CHANGED — AND WE ACTUALLY KNOW THAT: "As rostered" is earned only on `render`, the
            // one state backed by a settled server read. On a `stale` month the flag is withheld (the claim
            // calendar-data-state.js exists to stop); silence is not the opposite claim. Decided here, where
            // the comparison and the knowledge are both in hand.
            // `preStart` is the other unearned case: before a start date everything is `RD`, so the panel
            // would confirm a rest day nobody was rostered for. The roster WEEK is still stated (as the
            // header does; `weekContext`).
            dayCell.dataset.detailAsRostered = '1';
        }
        // A January leave day that comes out of LAST year's allowance (leave-year.js). Asked of the
        // effective value as well as the record, so a suppressed or superseded override can never put
        // the line under a day that is not leave.
        const fromYear = shift === 'AL' ? carriedFrom(override, dateStr) : null;
        if (fromYear) dayCell.dataset.detailLeaveYear = String(fromYear);
        // Which Christmas day this leave is, for the panel's one-line explanation; and, on a Boxing
        // Day the member was due to work and DID work, the Boxing Day's year and the year its day in
        // lieu goes to when that December's leave does not need it (christmas-leave.js →
        // allowanceForBoxingDay; where it is spent is boxingDayLieuYear, al-entitlement.js).
        if (christmasLeave) dayCell.dataset.detailChristmas = String(currentDate.getDate());
        // A leave RECORD on a Christmas day — not the pattern's leave, and not counted either.
        else if (christmasNotCounted) dayCell.dataset.detailChristmasRecorded = String(currentDate.getDate());
        else if (christmasDue && currentDate.getDate() === 26 && isWorkedDay) {
            dayCell.dataset.detailBoxingLieu = String(allowanceForBoxingDay(currentDate.getFullYear()));
            dayCell.dataset.detailBoxingYear = String(currentDate.getFullYear());
        }
        if (extras)       dayCell.dataset.detailExtras = extras;
        // JSON rather than a re-parse of the sentence above: the panel needs the icons, and
        // matching them back out of "Bank holiday, Christmas Day" would be a second, silent copy of
        // the label list. Our own data, and the panel still guards the parse.
        if (markers.length) dayCell.dataset.detailMarkers = JSON.stringify(markers);

        if (isToday)  dayCell.classList.add('today');
        if (isBH)     dayCell.classList.add('bank-holiday');
        if (isXmas)   dayCell.classList.add('christmas-day');
        if (isEaster) dayCell.classList.add('easter-day');
        if (isPay) {
            dayCell.classList.add('payday');
            dayCell.dataset.paydayIso = dateStr;
        }
        if (isCutoff) {
            dayCell.classList.add('cutoff');
            dayCell.dataset.cutoffIso = dateStr;
        }

        dayCell.innerHTML = createDayCell(currentDate, shift, member.permanentShift, isWorkedDay, rdwTime);
        drawCellFace(dayCell, cellFace({ shift, permanentShift: member.permanentShift, isWorkedDay, rdwTime, markers,
            rest: shiftClass === 'rest-day' }));
        grid.appendChild(dayCell);
    }

    const totalCells = startDay + daysInMonth;
    const remainingCells = totalCells % 7 === 0 ? 0 : 7 - (totalCells % 7);
    for (let i = 1; i <= remainingCells; i++) {
        const adjacentMonthCell = document.createElement('div');
        adjacentMonthCell.className = 'calendar-day other-month';
        adjacentMonthCell.setAttribute('aria-hidden', 'true');
        adjacentMonthCell.innerHTML = `<div class="day-number">${i}</div>`;
        grid.appendChild(adjacentMonthCell);
    }

    // Roving tabindex — today's cell is the keyboard entry point; others sit at -1
    // so Tab reaches the calendar in one keystroke, then arrows move between days.
    const rovingCells  = [...grid.querySelectorAll('.calendar-day:not(.other-month)')];
    const rovingAnchor = rovingCells.find(c => c.classList.contains('today')) || rovingCells[0];
    if (rovingAnchor) rovingAnchor.setAttribute('tabindex', '0');

    calendarContainer.appendChild(grid);
    return calendarContainer;
}


/**
 * THE CELL A DRAWN GRID GIVES KEYBOARD FOCUS TO, with the roving tabindex moved onto it.
 *
 * `day` is the day the draw was asked to keep (calendar-redraw.js → `focusDay`, a background repaint
 * of the month the reader was arrowing through), matched by the words every in-month cell carries in
 * `data-detail-day` — "Friday 18 September 2026", which names its month and year, so a different
 * month's grid never matches. With no day, or a day this grid does not have, it is the grid's own
 * entry cell (today, else the 1st), exactly as before. The kept cell takes `tabindex="0"` from the
 * anchor, so Tab out and back returns to it, as the arrow keys' roving does.
 *
 * @param {{ querySelectorAll: (sel: string) => ArrayLike<any> }} container  the grid just drawn
 * @param {string|null} day
 * @returns {HTMLElement|null} null when the panel has no day cells ("Checking this month", the failure panel)
 */
export function rovingCellFor(container, day) {
    const cells = /** @type {HTMLElement[]} */ ([...Array.from(container.querySelectorAll('.calendar-day:not(.other-month)'))]);
    const anchor = cells.find(c => c.getAttribute('tabindex') === '0') ?? null;
    const kept = day ? cells.find(c => c.dataset.detailDay === day) : undefined;
    if (!kept || kept === anchor) return anchor;
    anchor?.setAttribute('tabindex', '-1');
    kept.setAttribute('tabindex', '0');
    return kept;
}

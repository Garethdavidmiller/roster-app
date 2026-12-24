// @ts-check
/**
 * calendar-renderer.js — builds a month: the heading, the day cells and the grid, or the panel that stands in for
 * it. Also what a month shows (`monthOnScreen`, the one rule the grid and the legend both ask), swipe direction,
 * and which cell a drawn grid gives focus to (`rovingCellFor`).
 *
 * Does NOT own: display state (calendar-app.js), override fetching (calendar-overrides.js), member selection
 * (calendar-member.js), or the words for a day (shift-words.js).
 */

import { DAY_NAMES, MONTH_NAMES, isBankHoliday, isChristmasDay, isEasterSunday, isPayday, isCutoffDate, getShiftClass, getShiftBadge, shiftBadgeParts, getWeekNumberForDate, getRosterForMember, resolveMemberRoster, getBaseShift, isWorkedShift, getPatternShift, SWIPE_THRESHOLD, SWIPE_VELOCITY } from './roster-data.js';
import { escapeHtml } from './html-utils.js';
import { isSameDay, formatISO, isSunday, DAY_NAMES_FULL } from './date-format.js';
import { isBeforeMemberStart, isOtherValue, isChristmasOrBoxingDay, isRestShift, hoursSlotTime } from './override-utils.js';
import { isChristmasLeaveDay, resolveDayShift, isUncountedChristmasLeave, allowanceForBoxingDay } from './christmas-leave.js';
import { carriedFrom } from './leave-year.js';
import { workedTimes } from './team-overlap.js';
// Shared with Team Week View and the Links Selector, so a day reads the same on every surface.
import { shiftWords, shiftExplanation, splitShiftLine, CHRISTMAS_LEAVE_WORDS } from './shift-words.js';
import { getCurrentMember } from './calendar-member.js';
import { rosterOverridesCache, monthKey } from './calendar-overrides.js';
import { knowledgeOf, decideDisplay } from './calendar-data-state.js';
/** @typedef {import('./roster-data.js').TeamMember} TeamMember */

/**
 * WHO changed a day, in one short line. A ROSTER UPLOAD's `changedBy` is whoever ran it, and naming them would say
 * they chose the shift. '' for rows without `changedBy`: an absent line is honest, a guessed name is not.
 * **"LAST SAVED BY", NOT "CHANGED BY"**: `changedBy` is only the LATEST writer.
 * @param {string|undefined} source 'manual' | 'roster_import'
 * @param {string|undefined} changedBy the writer's member name
 * @returns {string}
 */
function changeProvenance(source, changedBy) {
    if (source === 'roster_import') return 'From the weekly roster';
    return changedBy ? `Last saved by ${changedBy}` : '';
}

/**
 * WHAT IS TRUE OF THIS DATE: the day markers as icon + name, in the cell's OWN icons (`index.css`), because the
 * panel is where a member asks "what is that star?". ORDER: what the day IS, then Today, then what it PAYS. Boxing
 * Day is deliberately absent, as in the cell (26 December reads as an overtime opportunity).
 * @param {{isToday?:boolean, isBH?:boolean, isXmas?:boolean, isEaster?:boolean, isPay?:boolean, isCutoff?:boolean}}
 *   f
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
 * WHICH ROSTER WEEK THIS DATE FALLS IN, for the panel.
 * - **Never state a week for a FIXED line**: `currentWeek` there is WHICH pattern, not a rotation position.
 *   `weekPrefix` is `''` for exactly those members.
 * - **Resolve per DATE**, so a `rosterChanges` move gives that day's roster. In a transition month the header drops
 *   its label and only the panel shows the week.
 * @param {TeamMember|null|undefined} member
 * @param {Date} date
 * @returns {string} e.g. `'CEA Week 15'`, or `''` where the member has no rotating week
 */
export function weekContext(member, date) {
    if (!member || !date) return '';
    const { weekPrefix } = getRosterForMember(member, date);
    if (!weekPrefix) return '';
    return `${weekPrefix} ${getWeekNumberForDate(date, member)}`;
}

/**
 * Whether a month is not the one we are in. Asked as it is DRAWN, since every way of moving draws the month.
 * @param {number} month 0–11 @param {number} year @param {Date} [now]
 */
export const isAwayFromNow = (month, year, now = new Date()) => month !== now.getMonth() || year !== now.getFullYear();

/**
 * The month heading's HTML: a place for each arrow either side of the title, and under it the quiet line of name,
 * dot and weeks. Each place (`.sp-slot`) is filled once the panel is in the page (calendar-month-head.js says why
 * then, not here).
 * `cycleWeeks`: the rotation's length, so a month that wraps the cycle can say so. `named`: the Calendar's heading,
 * with the name picker; the Links Selector's has the weeks alone.
 * `away`: THE WAY BACK TO NOW (owner): on any other month the quiet line reads "📍 Back to this month" where the
 * weeks were, as Admin's week and Pay's payslip do, so nothing moves and nothing is covered. The weeks stay in the
 * markup, undrawn (`sp-away`), because a printout's masthead names them (print-masthead.js).
 */
export function createCalendarHeader(/** @type {any} */ firstWeekNum, /** @type {any} */ lastWeekNum, /** @type {string} */ weekPrefix, /** @type {number} */ month, /** @type {number} */ year, cycleWeeks = 0, named = false, away = false) {
    let weekDisplay = '';
    if (weekPrefix !== '') {
        if (firstWeekNum === lastWeekNum) {
            weekDisplay = `${weekPrefix} ${firstWeekNum}`;
        } else {
            // "CEA Week" → "CEA Weeks"
            const pluralPrefix = weekPrefix + 's';
            const span = (/** @type {number} */ a, /** @type {number} */ b) => (a === b ? `${a}` : `${a}–${b}`);
            // A MONTH THAT WRAPS THE CYCLE: "CEA Weeks 19–3" reads as a range run backwards, so it names the end of
            // one cycle and the start of the next. A THIN space after the comma (owner decision): the longest form
            // misses one line on the owner's phone by a pixel.
            weekDisplay = firstWeekNum > lastWeekNum && cycleWeeks >= firstWeekNum
                ? `${pluralPrefix} ${span(firstWeekNum, cycleWeeks)},\u2009${span(1, lastWeekNum)}`
                : `${pluralPrefix} ${span(firstWeekNum, lastWeekNum)}`;
        }
    }
    // No "·" between the month and the week note: it cost 8px of the budget that keeps a 360px phone on one line.
    const weeks = `<div class="week-info">
            ${weekDisplay ? `<span class="week-info-text">${weekDisplay}</span>` : ''}
        </div>`;
    // THE DOT ONLY WHEN THERE ARE WEEKS: a fixed line, or a month a roster change runs through, has none, and a dot
    // hanging after the name is forbidden (owner decision; e2e/satin-calendar.spec.js).
    const dot = weekDisplay && !away ? '<span class="sp-dot" aria-hidden="true">·</span>' : '';
    const line = named
        ? `<div class="sp-sub${away ? ' sp-away' : ''}"><span class="sp-slot" data-slot="name"></span>${dot}${weeks}`
            + `${away ? '<span class="sp-slot" data-slot="back"></span>' : ''}</div>`
        : weeks;
    // THE MONTH IS THE PAGE'S SECOND HEADING, for a screen reader only (owner decision), for people who move by
    // headings. Its visible name is the month-jump button, which a heading cannot also be.
    return '<span class="sp-slot" data-slot="prev"></span><div class="sp-title">'
        + `<h2 class="visually-hidden">${MONTH_NAMES[month]} ${year}</h2>`
        + `<div class="month-year" role="button" tabindex="0" aria-label="Jump to month — currently ${MONTH_NAMES[month]} ${year}">${MONTH_NAMES[month]} ${year}</div>`
        + `${line}</div><span class="sp-slot" data-slot="next"></span>`;
}

/**
 * The WORDS a day cell shows after its date: the badge's word, and the time if it prints one. ONE answer for the
 * cell (`createDayCell`) and its name (`dayCellName`), so the name cannot describe another cell.
 * RDW and Other days hold a sentinel in `shift`, so their hours come in `rdwTime`; both ALWAYS keep their own badge
 * regardless of permanentShift, being distinct pay categories.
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
 * A day cell's accessible NAME, which CONTAINS WHAT THE CELL SHOWS, in the order it shows it (WCAG 2.5.3, Label in
 * Name): somebody driving the phone by voice says what they see. So the cell's own words come first, then the
 * markers and the month. Where the badge abbreviates (AL, RDW, Train) the full words follow it; where they would
 * only add "shift" or "day", they are said only when no time stands between.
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

/** A day cell's inner HTML. rdwTime: the hours of an RDW or Other day, whose `shift` is a sentinel. */
export function createDayCell(/** @type {Date} */ date, /** @type {string} */ shift, /** @type {string|undefined} */ permanentShift, /** @type {boolean} */ isWorkedDay, rdwTime = '') {
    const { forced, timeShown } = dayCellParts(shift, permanentShift, isWorkedDay, rdwTime);
    const badge = forced === 'late'
        ? '<span class="shift-badge badge-late"><span aria-hidden="true">🌙</span><span>Late</span></span>'
        : forced === 'early'
            ? '<span class="shift-badge badge-early"><span aria-hidden="true">☀️</span><span>Early</span></span>'
            : getShiftBadge(shift);
    // Escape BEFORE inserting the intentional <wbr>: the value can be an unvalidated legacy Firestore value, and
    // this goes into innerHTML.
    const displayTimeHtml = timeShown ? escapeHtml(timeShown).replace('-', '-<wbr>') : '';
    return `
        <div class="day-number">${date.getDate()}</div>
        ${badge}
        ${displayTimeHtml ? `<div class="shift-time">${displayTimeHtml}</div>` : ''}
    `;
}

/**
 * THE CELL'S FACE: the date and, in the corner, what the day is or pays; then the word, with the times beneath.
 * Worked out from the same parts `createDayCell` draws the badge and time from, so the two cannot disagree (both
 * stay, for the cell's name and for print).
 * @param {{ shift: string, permanentShift?: string, isWorkedDay: boolean, rdwTime?: string,
 *   markers: { icon?: string, label?: string }[], rest: boolean }} p `rest`: the cell is a rest day (`rest-day`)
 * @returns {{ words: [string, string][], corner: string, glyph: string }} each drawn word as [class, words], and
 *   the corner's marks, or else the kind's emoji there ('' for neither)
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
        // A VALUE THE APP CANNOT READ STAYS ON SHOW: it is the member's only clue to what was meant ("07:00-1500"
        // is a mistyped time). It takes the word's place, since "Unknown" never fitted a phone's day; the corner's
        // ❓ and the cell's name say the app could not read it. Broken after its first hyphen, as a time.
        const cut = t.indexOf('-') + 1;
        words = (cut > 1 && cut < t.length ? [t.slice(0, cut), t.slice(cut)] : [t]).map(piece => /** @type {[string, string]} */ (['sf-raw', piece]));
    } else if (t === 'RDW' && isOtherValue(shift)) {
        // AN OTHER DAY PAID AS RDW SAYS SO (owner decision), where a time would be. It holds 'RDW' in its hours
        // slot (`resolveEffectiveShift`), and both kinds of Other day share one colour, so the face could not
        // otherwise tell "Training paid as overtime" from "Training".
        words = [['sf-kind', word], ['sf-start', 'RDW']];
    } else {
        words = [['sf-word', word]];
    }
    // THE CORNER SAYS ONE THING (owner decision: the star and the shift's emoji were "fighting for the same
    // position", and Christmas Day's tree was drawn twice). What the day IS or PAYS (⭐ 🐣 💷 ✂️) when it is
    // something you would otherwise miss, else the shift's emoji. Christmas Day's mark is the tree, drawn by
    // index.css or index-loading.css and standing for its bank holiday too, so it is not repeated here. The day
    // sheet still lists every marker.
    const christmas = markers.some(m => m.label === 'Christmas Day');
    const corner = markers.filter(m => m.label !== 'Today' && m.label !== 'Christmas Day' && !(christmas && m.label === 'Bank holiday'))
        .map(m => m.icon ?? '').join('');
    return { words, corner, glyph: !corner && !rest ? badge.emoji : '' };
}

/**
 * Draw a cell's face (`cellFace`) into the cell `createDayCell` has just filled. A filler day, and a Links Selector
 * day before its proposal starts, have no face.
 *
 * THE WORDS ARE DRAWN, NOT WRITTEN: each is its span's `data-t`, painted by CSS (`.sf-body [data-t]::before`).
 * Written as text, start and end on lines of their own read "Late 14:0022:30", which is not in the cell's name, so
 * a voice command naming what it sees could miss the day (WCAG 2.5.3).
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
 * Swipe direction, or null if the gesture doesn't qualify. Commits on distance ≥ SWIPE_THRESHOLD OR velocity ≥
 * SWIPE_VELOCITY (a fast flick).
 */
export function getSwipeDirection(/** @type {number} */ startX, /** @type {number} */ startY, /** @type {number} */ endX, /** @type {number} */ endY, /** @type {number} */ elapsed) {
    const deltaX = endX - startX;
    const deltaY = endY - startY;
    // Mostly horizontal: within 30° of the axis.
    const angle = Math.abs(Math.atan2(deltaY, deltaX) * 180 / Math.PI);
    const isHorizontal = angle < 30 || angle > 150;
    if (!isHorizontal) return null;
    const distance = Math.abs(deltaX);
    const velocity = elapsed > 0 ? distance / elapsed : 0;
    if (distance < SWIPE_THRESHOLD && velocity < SWIPE_VELOCITY) return null;
    return deltaX > 0 ? 'right' : 'left';
}

/**
 * The panel drawn INSTEAD of the month when its overrides are not known yet (CALENDAR_DATA.md 1).
 *
 * Deliberately not the dimmed grid: legible times read as "here is your roster", and a cell that might be wrong
 * must not be on screen at all. The copy names what is missing, because a rest day drawn without its overrides
 * looks exactly like a rest day.
 *
 * THE MONTH'S SHAPE, EMPTY (owner decision: "Turn the prototypes into reality"). Under the message sits a ghost of
 * the month, its weekday row and one empty tile a day, with NO times, words or numbers in it. The page keeps the
 * month's height, so nothing jumps when the month arrives, and the message is a card over the ghost
 * (index-loading.css, `.cp-ghost` and `.cp-card`). The ghost is `aria-hidden`: a screen reader hears the message alone.
 *
 * THE MONTH'S SHAPE, EMPTY (owner decision): under the message sits a ghost of the month with NO times, words or
 * numbers in it: what the month will look like, never what it holds. It keeps the page's height, so nothing jumps
 * when the month arrives. It is `aria-hidden`: a screen reader hears the message alone.
 * @param {'loading'|'unavailable'} display
 * @param {() => void} [onRetry] omit to draw no button (see buildCalendarContainer's opts)
 * @param {number} [month] 0–11, for the ghost's shape @param {number} [year]
 * @returns {HTMLElement}
 */
function buildGridPlaceholder(display, onRetry, month, year) {
    const panel = document.createElement('div');
    const failed = display === 'unavailable';
    panel.className = `calendar-pending${failed ? ' calendar-pending--failed' : ''}`;
    // A wait must not interrupt; a failure should be spoken when it happens.
    panel.setAttribute('role', failed ? 'alert' : 'status');
    // NEVER "YOUR": this panel stands over a colleague's calendar as often as the reader's own. And the failure
    // says WHY the month is held back.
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
 * The month's shape with nothing in it (see `buildGridPlaceholder`): seven weekday marks, then a tile a day; the
 * days outside the month are spaces, as the real grid's are.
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

/** What a render that THREW tells the reader, wherever the Calendar fails to draw or start. */
export const RENDER_FAILED_WORDS = Object.freeze({
    heading: 'Couldn’t display this roster',
    body: 'Close the app and open it again. If it keeps happening, contact the admin.',
});

/**
 * The panel drawn when a month's render THROWS.
 *
 * ITS HEADING IS KEPT FOR THE CONTROLS: the real ‹ › and the name picker live in the month on screen
 * (calendar-month-head.js puts them there). Without one the reader could neither move the month nor pick another
 * name, and an installed iPhone app cannot reload. It reads nothing of the roster.
 * @param {number} month 0–11 @param {number} year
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
 * Register where a month's stored own-roster copy comes from (calendar-own-copy.js). Set once by calendar-app.js,
 * so the month render AND the swipe's adjacent panels get the same answer.
 * @param {((memberName: string, year: number, month: number) => Map<string, any>|null) | null} fn
 */
export function setSnapshotSource(fn) { _snapshotSource = fn; }

/**
 * WHAT A MONTH SHOWS ON SCREEN: the one rule, asked by the grid AND the legend.
 * THE MEMBER'S OWN COPY STANDS IN FOR A MONTH STILL LOADING (CALENDAR_DATA.md 17): `loading` only; a failed month
 * keeps its failure panel. Drawn `stale` and LABELLED, never merged into `rosterOverridesCache`. Whether a copy may
 * be offered is calendar-own-copy.js's decision. The ready metric (calendar-app.js) deliberately does not ask this.
 * @param {TeamMember|null|undefined} member - whose month; null or undefined means no stored copy can apply
 * @param {number} year
 * @param {number} month - 0-indexed
 * @param {Map<string, any>|null} [given] - a copy the caller already holds (the pre-grant paint); omitted, the
 *   registered source is asked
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

/** Some lines write a rest day 'OFF', and a saved one is always 'RD'. @param {string} a @param {string} b */
const sameShift = (a, b) => a === b || (isRestShift(a) && isRestShift(b));

/**
 * The month's week numbers, and the word they are counted under ("CES Week").
 * @param {TeamMember} member @param {Date} firstDay @param {Date} lastDay
 */
function monthWeeks(member, firstDay, lastDay) {
    const { weekPrefix, cycleLength } = getRosterForMember(member, firstDay);
    // A rosterChanges move mid-month puts the two ends on DIFFERENT rosters, so a "Weeks X–Y" range would mix two
    // numbering schemes: the label is dropped for that month. Every day cell is still resolved per date.
    const first = member ? resolveMemberRoster(member, firstDay) : null;
    const last  = member ? resolveMemberRoster(member, lastDay)  : null;
    const changes = !!first && !!last && (first.rosterType !== last.rosterType || first.currentWeek !== last.currentWeek);
    return { first: getWeekNumberForDate(firstDay, member), last: getWeekNumberForDate(lastDay, member), prefix: changes ? '' : weekPrefix, cycleLength };
}

/** The label of the member's own stored copy (`monthOnScreen`). */
function snapshotNote() {
    const note = document.createElement('p');
    note.className = 'calendar-snapshot-note';
    note.setAttribute('role', 'status');
    note.textContent = 'Checking for changes…';
    return note;
}

/**
 * A MONTH ANSWERED FROM THIS DEVICE'S CACHE IS LABELLED, with a retry (calendar-data-state.js). Where the first
 * load's sync chip is on screen it speaks alone (index.css).
 * @param {(() => void)|undefined} onRetry
 */
function staleNote(onRetry) {
    const note = document.createElement('div');
    note.className = 'calendar-stale-note';
    const words = document.createElement('span');
    words.setAttribute('role', 'status');
    words.textContent = 'Saved copy — couldn’t check for changes';
    note.appendChild(words);
    if (onRetry) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'calendar-stale-retry';
        btn.textContent = 'Try again';
        btn.addEventListener('click', onRetry);
        note.appendChild(btn);
    }
    return note;
}

/** A greyed day of the month before or after. @param {number} dayNum */
function fillerCell(dayNum) {
    const cell = document.createElement('div');
    cell.className = 'calendar-day other-month';
    cell.setAttribute('aria-hidden', 'true');
    cell.innerHTML = `<div class="day-number">${dayNum}</div>`;
    return cell;
}

/**
 * What a member's day IS, before any of it is drawn.
 * @param {TeamMember} member @param {Date} date @param {Map<string, any>|null} snapshot the stored copy drawn from,
 *   or null
 */
function resolveDay(member, date, snapshot) {
    const iso = formatISO(date);
    // Before the member joined no override may apply; `getBaseShift` has already suppressed the shift.
    const preStart = isBeforeMemberStart(member, date);
    const override = preStart ? null : snapshot ? snapshot.get(iso) ?? null : rosterOverridesCache.get(`${member.name}|${iso}`);
    const baseShift = getBaseShift(member, date);
    // CHRISTMAS LEAVE (owner decision; CALENDAR_DATA.md 19): christmas-leave.js has the rules, a start date
    // included.
    const christmasDue = isChristmasLeaveDay(member, date);
    // The override, applied AFTER the Christmas check, so Dec 26 can still become RDW for overtime. Through the ONE
    // ladder Team View and the legend share. An Other day keeps its raw value in `shift`, which the badge and label
    // parse; rdwTime/derivedRdw drive the hours slot.
    const { shift, rdwTime, derivedRdw, christmasLeave } = resolveDayShift(override, baseShift, isSunday(iso), christmasDue, isChristmasOrBoxingDay(iso));
    // WHAT THE MEMBER WAS ROSTERED, for the panel's "changed from" pair. `getBaseShift` makes both Christmas days a
    // rest day, so a day the member was DUE to work is compared with the pattern.
    // ONCE A RECORD HAS CHANGED THE DAY, WHAT IT CHANGED IS THE LEAVE: against the pattern, a record of work with
    // the pattern's own times would read "As rostered". That holds for ANY record that applies and is not leave
    // (work, a correction to a rest day, a spare day, an absence), and the panel names the left badge as the
    // Christmas leave. A record that is itself LEAVE is compared with the pattern again.
    const fromChristmasLeave = christmasDue && !christmasLeave && shift !== 'AL';
    const rosteredShift = !christmasDue ? baseShift : fromChristmasLeave ? 'AL' : getPatternShift(member, date);
    return { member, date, iso, preStart, override, shift, rdwTime, derivedRdw, christmasLeave, christmasDue, fromChristmasLeave, rosteredShift,
        // From the pattern or recorded, never counted.
        christmasNotCounted: isUncountedChristmasLeave(shift, iso, christmasLeave), isWorkedDay: isWorkedShift(shift) };
}
/** @typedef {ReturnType<typeof resolveDay>} Day */

/** A member's worked turns may all wear one kind (`permanentShift`), whatever the time. @param {Day} day */
function shiftClassOf({ shift, isWorkedDay, member }) {
    const permanent = isWorkedDay && shift !== 'RDW' && !isOtherValue(shift) && (member.permanentShift === 'late' || member.permanentShift === 'early');
    return permanent ? `${member.permanentShift}-shift` : getShiftClass(shift);
}

/** A rest day worked says its hours beside its name. @param {Day} day */
const rdwHours = ({ shift, rdwTime }) => (shift === 'RDW' && rdwTime ? ` ${rdwTime}` : '');

/**
 * What the panel says of a day whose shift is not the one rostered, or that nothing was changed.
 * @param {Day} day @param {string} shiftLabel @param {boolean} known the month is backed by a settled server read
 * @returns {Record<string, string|undefined>}
 */
function changeDetail(day, shiftLabel, known) {
    const { member, shift, rosteredShift, override, christmasLeave } = day;
    // On the VALUES, not the words: a permanent-early member's 06:20 and 07:00 both read "Early shift", hiding
    // exactly the change worth stating.
    if (sameShift(rosteredShift, shift)) {
        // "As rostered" is earned only by a settled server read; on a `stale` month it is withheld. Nor before a
        // start date, where everything is `RD` and the panel would confirm a rest day nobody was rostered for.
        return { detailAsRostered: known && !day.preStart ? '1' : undefined };
    }
    return {
        detailBase: shiftWords(rosteredShift, member, false, true),
        // The raw VALUES: the panel derives colour and emoji from `shiftBadgeParts`, as the cell does, and nothing
        // writes markup out of a `data-` attribute.
        detailBaseShift: rosteredShift, detailNowShift: shift,
        // The left badge is the day's Christmas leave, not its base roster, and the panel says so.
        detailFromChristmas: day.fromChristmasLeave ? '1' : undefined,
        // The new value WITH its time, for the spoken sentence: "changed to Late shift" says nothing about a change
        // that is only a time.
        detailNowSaid: (day.christmasNotCounted ? shiftLabel : shiftWords(shift, member, day.derivedRdw, true)) + rdwHours(day),
        // Christmas leave comes from the roster, so a suppressed document underneath must not lend it a "changed
        // by" line.
        detailBy: christmasLeave ? undefined : changeProvenance(override?.source, override?.changedBy) || undefined,
    };
}

/**
 * What the panel needs on 25 and 26 December (christmas-leave.js). @param {Day} day
 * @returns {Record<string, string>}
 */
function christmasDetail({ date, christmasLeave, christmasNotCounted, christmasDue, isWorkedDay }) {
    if (christmasLeave) return { detailChristmas: String(date.getDate()) };
    // A leave RECORD on a Christmas day, not counted either.
    if (christmasNotCounted) return { detailChristmasRecorded: String(date.getDate()) };
    // A Boxing Day due and WORKED: its year, and the year its day in lieu goes to unless that December's leave
    // needs it (where it is spent is boxingDayLieuYear, al-entitlement.js).
    const year = date.getFullYear();
    return christmasDue && date.getDate() === 26 && isWorkedDay ? { detailBoxingLieu: String(allowanceForBoxingDay(year)), detailBoxingYear: String(year) } : {};
}

/**
 * Everything the day panel (calendar-al-lightbox.js) says of a day, as the cell's `data-detail-*`. One with nothing
 * to say is left out.
 * @param {Day} day @param {{ markers: ReturnType<typeof dayMarkers>, shiftLabel: string, known: boolean }} drawn
 * @returns {Record<string, string|undefined>}
 */
function panelDetail(day, { markers, shiftLabel, known }) {
    const { member, date, shift } = day;
    const said = shiftLabel + rdwHours(day);
    // Split so the panel can hold the TIME together across a wrap. Christmas leave is plain "Annual Leave" here:
    // the line under it says why.
    const line = splitShiftLine(day.christmasNotCounted ? shiftWords(shift, member, false) : said);
    // A January leave day that comes out of LAST year's allowance (leave-year.js). Asked of the effective value
    // too, so a suppressed override can never put the line under a day that is not leave.
    const fromYear = shift === 'AL' ? carriedFrom(day.override, day.iso) : null;
    return {
        detailDay: `${DAY_NAMES_FULL[date.getDay()]} ${date.getDate()} ${MONTH_NAMES[date.getMonth()]} ${date.getFullYear()}`,
        // For the "Leave dates" link, never parsed back out of the words.
        detailYear: String(date.getFullYear()),
        // WHOSE DAY THIS IS: the member this grid was drawn for.
        detailWho: member.name,
        detailWeek: weekContext(member, date) || undefined,
        detailShift: said,
        // The raw value, so the panel leads with the day's OWN kind glyph. On every day, changed or not: the colour
        // is a property of the shift, not of "something happened".
        detailShiftValue: shift,
        // What a Spare, Rest Day Working or Other day means.
        detailKindNote: shiftExplanation(shift, day.derivedRdw) || undefined,
        // For "Who's on with me" (team-overlap.js), offered only on a day worked WITH times. From the resolved
        // value the cell draws, rdwTime included, or a Training day on the base shift's hours would offer no
        // button.
        detailIso: day.iso,
        detailWorkedTimes: workedTimes({ shift, rdwTime: day.rdwTime }) || undefined,
        // The badge says this kind whatever the time, so the panel is told too.
        detailPermanentShift: member.permanentShift === 'early' || member.permanentShift === 'late' ? member.permanentShift : undefined,
        detailShiftWords: line.words, detailShiftTime: line.time || undefined,
        ...changeDetail(day, shiftLabel, known),
        detailLeaveYear: fromYear ? String(fromYear) : undefined,
        ...christmasDetail(day),
        detailExtras: markers.map(m => m.label).join(', ') || undefined,
        // The panel needs the icons too; it guards the parse.
        detailMarkers: markers.length ? JSON.stringify(markers) : undefined,
    };
}

/**
 * One day's cell.
 * @param {Day} day @param {Date} today @param {boolean} known  the month is backed by a settled server read
 */
function buildDayCell(day, today, known) {
    const { member, date, shift, rdwTime, isWorkedDay } = day;
    const shiftClass = shiftClassOf(day);
    const cell = document.createElement('div');
    cell.className = `calendar-day ${shiftClass}`;
    cell.setAttribute('role', 'button');
    cell.setAttribute('tabindex', '-1');

    const on = { isToday: isSameDay(date, today), isBH: isBankHoliday(date), isXmas: isChristmasDay(date), isEaster: isEasterSunday(date),
        isPay: isPayday(date), isCutoff: isCutoffDate(date) };
    // ONE list for the tooltip and the panel's chips, so they cannot name different days.
    const markers = dayMarkers(on), extras = markers.map(m => m.label).join(', ');
    // The FULL word; the badge carries the short one.
    const shiftLabel = day.christmasNotCounted ? CHRISTMAS_LEAVE_WORDS : shiftWords(shift, member, day.derivedRdw);
    const { badgeWord, timeShown } = dayCellParts(shift, member.permanentShift, isWorkedDay, rdwTime);
    cell.setAttribute('aria-label', dayCellName({
        weekday: DAY_NAMES_FULL[date.getDay()], day: date.getDate(), badgeWord, timeShown,
        fullWords: shiftLabel, markers: extras, monthYear: `${MONTH_NAMES[date.getMonth()]} ${date.getFullYear()}`,
    }));

    const detail = panelDetail(day, { markers, shiftLabel, known });
    cell.dataset.tooltip = [detail.detailShift, extras].filter(Boolean).join(' · ');
    for (const [name, said] of Object.entries(detail)) if (said !== undefined) cell.dataset[name] = said;
    if (on.isPay) cell.dataset.paydayIso = day.iso;
    if (on.isCutoff) cell.dataset.cutoffIso = day.iso;
    const marks = { today: on.isToday, 'bank-holiday': on.isBH, 'christmas-day': on.isXmas, 'easter-day': on.isEaster, payday: on.isPay, cutoff: on.isCutoff };
    for (const [mark, is] of Object.entries(marks)) if (is) cell.classList.add(mark);

    cell.innerHTML = createDayCell(date, shift, member.permanentShift, isWorkedDay, rdwTime);
    drawCellFace(cell, cellFace({ shift, permanentShift: member.permanentShift, isWorkedDay, rdwTime, markers, rest: shiftClass === 'rest-day' }));
    return cell;
}

/**
 * A populated calendar-container for an explicit month and year; no display state is changed.
 * @param {number} month - 0-indexed
 * @param {number} year
 * @param {{ onDayDetail?: Function, onRetryMonth?: Function, member?: any, snapshot?: Map<string, any>|null, checking?: boolean }}
 *   [opts]
 *   onDayDetail: called when ANY day cell is activated, on every pointer type.
 *   onRetryMonth: called as (year, month) from the withheld grid's "Try again". Omitted while the first 3-month
 *   read runs, and then no button is drawn: an inert control is worse than none.
 *   checking: that first read is still running, so a cached month draws no "couldn't check" note. The check has not
 *   failed, and the sync chip is its label.
 *   member: draw this member, not the selected one (the pre-grant paint, which runs before the selector exists).
 *   snapshot: the member's OWN stored copy of this month. Omitted, the registered source is asked.
 */
export function buildCalendarContainer(month, year, opts = {}) {
    const { onDayDetail, onRetryMonth, checking } = opts;
    const member = /** @type {import('./roster-data.js').TeamMember} */ (opts.member ?? getCurrentMember());
    const firstDay = new Date(year, month, 1);
    const lastDay  = new Date(year, month + 1, 0);
    // Wrapped only when there IS one: an always-defined arrow would draw a button that calls nothing.
    const retry = onRetryMonth ? () => onRetryMonth(year, month) : undefined;
    const calendarContainer = document.createElement('div');
    calendarContainer.className = 'calendar-container';

    const weeks = monthWeeks(member, firstDay, lastDay);
    const header = document.createElement('div');
    header.className = 'calendar-header';
    header.innerHTML = createCalendarHeader(weeks.first, weeks.last, weeks.prefix, month, year, weeks.cycleLength, true, isAwayFromNow(month, year));
    calendarContainer.appendChild(header);

    // ── May this month's shifts be drawn at all? (CALENDAR_DATA.md 1, 2) ──
    // The base roster is always available locally, and for anybody with leave, an absence or a changed shift it is
    // WRONG. Until a read has settled, drawing it states something the app does not know.
    // The HEADER is built first and kept in every state: it is the mount point for the sync chip
    // (calendar-initial-fetch.js), so withholding it would take the retry away exactly when it is needed.
    const { display, snapshot } = monthOnScreen(member, year, month, opts.snapshot);
    calendarContainer.dataset.overrideState = snapshot ? 'snapshot' : display;
    if (snapshot) calendarContainer.appendChild(snapshotNote());
    // Not while the first check is still running: nothing has failed.
    else if (display === 'stale' && !checking) calendarContainer.appendChild(staleNote(retry));
    if (display === 'loading' || display === 'unavailable') {
        calendarContainer.appendChild(buildGridPlaceholder(display, retry, month, year));
        return calendarContainer;
    }

    const grid = document.createElement('div');
    grid.className = 'calendar-grid';
    grid.addEventListener('click', (e) => {
        const cell = /** @type {HTMLElement|null} */ (/** @type {Element} */ (e.target).closest('.calendar-day'));
        // A filler cell carries no data-detail-*, so it would open a BLANK panel.
        if (!cell || cell.classList.contains('other-month')) return;
        // ONE RULE, EVERY POINTER: clicking a day opens the day panel (owner: "I want the day detail lightboxes
        // like mobile on desktop"). There must be no pointer branch here. It REPLACED one: a mouse click on a
        // pay-marked cell jumped to the calculator (now the panel's "Pay estimate" button) and on any other cell did
        // nothing. THE KEYBOARD IS DELIBERATELY DIFFERENT: Enter on a focused pay cell jumps, and opens this panel when
        // the jump is refused (calendar-keyboard.js).
        onDayDetail?.(cell);
    });

    DAY_NAMES.forEach(day => {
        const dayHeader = document.createElement('div');
        dayHeader.className = 'day-header';
        dayHeader.textContent = day;
        grid.appendChild(dayHeader);
    });

    const before = firstDay.getDay(), lastOfPrevious = new Date(year, month, 0).getDate(), daysInMonth = lastDay.getDate(), today = new Date();
    for (let i = 1; i <= before; i++) grid.appendChild(fillerCell(lastOfPrevious - before + i));
    for (let day = 1; day <= daysInMonth; day++) grid.appendChild(buildDayCell(resolveDay(member, new Date(year, month, day), snapshot), today, display === 'render'));
    for (let i = 1; i <= (7 - ((before + daysInMonth) % 7)) % 7; i++) grid.appendChild(fillerCell(i));

    // Roving tabindex: Tab reaches the calendar in one keystroke, then arrows move between days.
    const rovingCells  = [...grid.querySelectorAll('.calendar-day:not(.other-month)')];
    const rovingAnchor = rovingCells.find(c => c.classList.contains('today')) || rovingCells[0];
    if (rovingAnchor) rovingAnchor.setAttribute('tabindex', '0');

    calendarContainer.appendChild(grid);
    return calendarContainer;
}


/**
 * THE CELL A DRAWN GRID GIVES KEYBOARD FOCUS TO, with the roving tabindex moved onto it. `day` is the day to keep
 * (calendar-redraw.js → `focusDay`), matched on `data-detail-day`, whose words name the month and year, so another
 * month's grid never matches. With no day, or one this grid lacks, it is the grid's entry cell (today, else the
 * 1st).
 * @param {{ querySelectorAll: (sel: string) => ArrayLike<any> }} container the grid just drawn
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

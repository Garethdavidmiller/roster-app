// @ts-check
/**
 * calendar-team-view.js — Team Week View: its state (on or off, week, grade), the grid, which months the shown week
 * needs, the toggle and the week's announcement.
 *
 * Does NOT own: the personal calendar, the override cache or the overlay history (all handed in); the week's
 * arithmetic and label (calendar-team-week.js); the chrome around the grid (calendar-team-chrome.js).
 *
 * THE "ON WITH" CARD (owner decision): the day panel's "Who’s on with me" opens this view on the date's week
 * (`showWhoIsOn`), the card above the grid (calendar-team-onwith.js). Hide, another week, a date gone past or
 * leaving drops it.
 */

import { CONFIG, teamMembers, byName, DAY_NAMES, MONTH_NAMES, TEAM_GRADES, hasTeamGradeLine, shiftBadgeParts } from './roster-data.js';
import { formatISO, parseISODate, londonNow } from './date-format.js';
import { escapeHtml } from './html-utils.js';
import { shiftWords, CHRISTMAS_LEAVE_WORDS } from './shift-words.js';
import { buildOnWithCard, dayOf } from './calendar-team-onwith.js';
import { getSunday, weekStartForMonth, weekAfterDateChange, getTeamWeekDates, teamWeekLabelPieces, formatTeamWeekLabel } from './calendar-team-week.js';
import { applyTeamViewChrome } from './calendar-team-chrome.js';
import { lsGet, lsSet } from './ls.js';
import { TEAM_VIEW } from './storage-keys.js';
import { lazyImport } from './sw-register.js';
import { watchOverflowHint } from './overflow-hint.js';
import { watchScrollFade } from './overlay-panel-scroll.js';
import { dayShown, isUncountedChristmasLeave } from './christmas-leave.js';
import { worstKnowledge, decideDisplay, withheldWords, forget as forgetOverrideKnowledge } from './calendar-data-state.js';
/** @typedef {import('./roster-data.js').TeamMember} TeamMember */

// Warn once per unknown shift type, not on every render.
const _unknownShiftWarned = new Set();

/**
 * This device has seen the week swiped sideways, so the swipe hint is not drawn again. Used here alone, so not a
 * `storage-keys.js` entry.
 */
const TEAM_SCROLL_SEEN = 'myb_team_scroll_seen';

/**
 * The one row drawn in place of a week whose shifts may not be shown yet, or '': the month's card over the week's own shape
 * with nothing in it, a line for everybody in the grade, so the page does not jump when the week arrives.
 * @param {string} display `decideDisplay`'s answer @param {number} people how many the grade has
 */
function withheldRow(display, people) {
    if (display !== 'unavailable' && display !== 'loading') return '';
    const failed = display === 'unavailable';
    return `<tr><td colspan="8" class="tv-pending"><div class="calendar-pending${failed ? ' calendar-pending--failed' : ''}" role="${failed ? 'alert' : 'status'}">`
        + `<div class="cp-ghost tv-ghost" aria-hidden="true">${`<span class="tv-ghost-name"></span>${'<span class="tv-ghost-day"></span>'.repeat(7)}`.repeat(people)}</div>`
        + `<div class="cp-card">${withheldWords(display, 'week')}${failed ? '<button type="button" class="calendar-pending-retry" id="tvRetry">Try again</button>' : ''}</div></div></td></tr>`;
}

/** The longest a press holds a redraw off. */
const PRESS_MAX_MS = 1500;

/**
 * Bring a day's column to the edge of the names. @param {HTMLElement} tableWrap the week's box @param {number} index 0-6
 * @returns {boolean} false when the table has no such column
 */
function scrollToDay(tableWrap, index) {
    const dayTh = tableWrap.querySelectorAll('th.tv-day-header')[index];
    const nameTh  = tableWrap.querySelector('th.tv-name-col');
    if (!dayTh || !nameTh) return false;
    const wrapLeft  = tableWrap.getBoundingClientRect().left;
    const cellLeft  = dayTh.getBoundingClientRect().left;
    const nameWidth = nameTh.getBoundingClientRect().width;
    // Late in the week this leaves a sliver of the previous day beside the sticky names. Not snapped to a column
    // start: that pushes the day itself off-screen.
    tableWrap.scrollLeft = cellLeft - wrapLeft - nameWidth;
    // A table drawn with GAPS between its cells keeps that gap beside the names, so its gold edge is never
    // under them (owner decision). Measured once the names have stuck.
    const cs = getComputedStyle(/** @type {Element} */ (tableWrap.querySelector('table') ?? tableWrap));
    const gap = cs.borderCollapse === 'separate' ? parseFloat(cs.borderSpacing) || 0 : 0;
    if (gap > 0) {
        const under = nameTh.getBoundingClientRect().right + gap - dayTh.getBoundingClientRect().left;
        if (under > 0) tableWrap.scrollLeft -= under;
    }
    return true;
}

/**
 * @param {object} deps
 * @param {Map<any,any>} deps.rosterOverridesCache keyed "memberName|date"
 * @param {Function} deps.ensureOverridesCached (year, month, renderFn): the SHARED month fetch, used in place of a
 *   per-week query so there is ONE authoritative fetcher per month (see `ensureTeamWeekCached`)
 * @param {Function} deps.monthKey (year, month): the ONE spelling of a month's key. Injected, because a key of this
 *   module's own would silently look up nothing
 * @param {Function} deps.clearFetchedMonth (key): releases a month to be fetched again, for "Try again"
 * @param {Function} deps.getSelectedMemberIndex the member the Calendar is SHOWING, a colleague as readily as the
 *   reader; picks the opening grade
 * @param {Function} deps.isFirstRun
 * @param {() => (string|null|undefined)} [deps.ownName] the member SIGNED IN, whose row is marked as the reader's
 *   own. Omitted, no row is marked
 * @param {Function} deps.renderCalendar called when Team View is dismissed
 * @param {Function} [deps.getDisplayedMonth] () => ({ month, year }), so the grid opens on the month the Calendar
 *   shows (`weekStartForMonth`). Omitted, today's week
 * @param {Date|null} [deps.openOn] the date the page's link named (`getLinkedDate`), whose week `restoreTeamView` opens on
 * @param {Function} [deps.onMonthRead] the repaint for a month read that lands later, whichever surface is live by
 *   then: Team View may have been left, and `refreshFromCache` then does nothing
 * @param {Function} deps._pushOverlayState registers the Back handler
 * @param {Function} deps._clearOverlayHistory removes it when closing via the button
 * @returns {{ toggleTeamView: any, isTeamViewMode: any, restoreTeamView: any, jumpToCurrentWeek: any, refreshFromCache: any, refetchShownWeek: () => void,
 *   showWhoIsOn: (who: { name: string, iso: string }) => void,
 *   isPressed: () => boolean,
 *   followDate: (change: { was: Date, now: Date, away: boolean }) => void, isOffThisWeek: () => boolean, weekShown: () => (Date|null),
 *   isGridShown: () => boolean }}
 */
export function initTeamView({ rosterOverridesCache, ensureOverridesCached, monthKey, clearFetchedMonth,
                                getSelectedMemberIndex, isFirstRun, ownName, renderCalendar, getDisplayedMonth, openOn,
                                onMonthRead, _pushOverlayState, _clearOverlayHistory }) {

    let teamViewMode = false;
    /**
     * The last render's `decideDisplay` verdict, so `isGridShown` answers from the value the render used.
     * @type {'loading'|'unavailable'|'stale'|'render'}
     */
    let _lastRenderDisplay = 'loading';

    /**
     * The swipe hint's watch on the week's box (`watchHintFit`): replaced by every render, disconnected on leaving.
     * @type {ResizeObserver|null}
     */
    let _hintFit = null;
    /** Stops the box's "more below" watch, with the same lifetime. @type {(() => void)|null} */
    let _stopFade = null;

    /**
     * Sunday of the week shown, decided on each open by `weekStartForMonth`. `restoreTeamView` keeps this initial
     * value: the week a link named, or this week for a reader who has navigated nowhere.
     */
    let currentTeamWeekStart = getSunday(openOn ?? londonNow());

    /**
     * When a finger or button went down on the week, 0 once it is up. A redraw between the two takes the control away
     * before its click, and the tap did nothing (audit, 27 Dec 2026). Capped (`PRESS_MAX_MS`), for a release off the grid.
     */
    let _pressedAt = 0;
    const grid = document.getElementById('calendarDisplay');
    grid?.addEventListener('pointerdown', () => { if (teamViewMode) _pressedAt = Date.now(); });
    // A moment after, because a touch's click arrives after its pointerup.
    for (const up of ['pointerup', 'pointercancel']) grid?.addEventListener(up, () => setTimeout(() => { _pressedAt = 0; }, 80));

    /** `followDate` moved the week and nothing has drawn it yet. */
    let _weekMoved = false;

    /** A week is drawn and its scroll to its day (a frame later) has not run yet. */
    let _toDay = false;

    /**
     * The "On with" card: whose shift, on which date (ISO). Null: the plain week grid.
     * @type {{ name: string, iso: string }|null}
     */
    let _onWith = null;
    /** The card has just been opened: the next render focuses its heading. */
    let _focusOnWith = false;

    /**
     * The grade shown: that of the member on the Calendar, decided each time the view OPENS (at load it would fix a
     * first run on the default member), until the reader picks a tab.
     */
    let currentTeamGrade = 'CEA';
    let _gradeChosen = false;
    function openingGrade() {
        if (_gradeChosen) return currentTeamGrade;
        try {
            const idx  = isFirstRun?.() ? -1 : getSelectedMemberIndex();
            const role = idx >= 0 ? teamMembers[idx].role : 'CEA';
            return TEAM_GRADES.includes(role) ? role : 'CEA';
        } catch { return 'CEA'; }
    }

    /**
     * THE SWIPE HINT IS FOR A TABLE THAT SCROLLS: shown only while the week is wider than its box
     * (overflow-hint.js). `hidden` needs its companion rule in index.css, because `.touch-only` sets `display`.
     * Called with nothing, it stops watching.
     *
     * THE BOX ALSO SAYS WHEN MORE NAMES LIE BELOW (owner decision): a grade taller than the screen would end in a
     * row sliced flat, which reads as a fault. The shared fade (`watchScrollFade`, index-team.css → `.has-more`)
     * lets the last row stand whole at the end.
     * @param {HTMLElement|null} wrap the table's scroll box
     * @param {HTMLElement|null} hint
     */
    function watchHintFit(wrap, hint) {
        _hintFit?.disconnect();
        _hintFit = watchOverflowHint(wrap, hint);
        _stopFade?.();
        _stopFade = wrap ? watchScrollFade(wrap) : null;
    }

    /**
     * The day a member is on, as every surface resolves it. The grid's cells and the "On with" card both read it,
     * so the two cannot disagree.
     * @param {TeamMember} member @param {Date} date
     * @returns {{ shift: string, rdwTime: string, derivedRdw: boolean, christmasLeave: boolean }}
     */
    function effectiveDay(member, date) {
        return dayShown(member, date, rosterOverridesCache.get(`${member.name}|${formatISO(date)}`));
    }

    /**
     * A grid cell for a member on a date: escaped markup, its tint class and its words.
     * @returns {{ text: string, cls: string, label?: string }}
     */
    function getTeamCellDisplay(/** @type {TeamMember} */ member, /** @type {Date} */ date) {
        const dateStr  = formatISO(date);
        // An rdw override arrives as 'RDW' with its time in rdwTime.
        const { shift, rdwTime, derivedRdw, christmasLeave } = effectiveDay(member, date);

        // The cell's aria-label, so meaning never depends on colour alone (the rest cell is a coloured "–"): the
        // Calendar's own words for the day, and a worked shift always states its time.
        const label = shift === 'AL' && isUncountedChristmasLeave(shift, dateStr, christmasLeave) ? CHRISTMAS_LEAVE_WORDS
            : shiftWords(shift, derivedRdw) + (shift === 'RDW' && rdwTime ? ` ${rdwTime}` : '');
        // The Calendar's own badge, small: its emoji and SHORT word, or the hours where there are any (index-team.css has
        // a `.tv-*` fill for each kind).
        const { cls, emoji, word, timed } = shiftBadgeParts(shift);
        const kind = cls.replace('badge-', '');
        if (kind === 'rest') return { text: '–', cls: 'tv-rest', label };
        if (kind !== 'unknown') return { text: `${emoji} ${escapeHtml(timed ? shift : (shift === 'RDW' && rdwTime) || word)}`, cls: `tv-${kind}`, label };
        if (!_unknownShiftWarned.has(shift)) { _unknownShiftWarned.add(shift); console.warn('[Team view] Unrecognised shift type:', shift); }
        return { text: escapeHtml(shift), cls: '', label };
    }

    /**
     * Where the reader has the week, for a redraw to put back: across the days, and down the names too when nobody
     * pressed for it (`keepPlace`). Null is "no place"; 0 is one (Sunday in view). A week not yet scrolled to today
     * has none, or a read landing in that frame would hold it at its first day.
     * @param {Element|null} wrap the week's box, before the redraw
     *   @param {{ skipFetch?: boolean, keepPlace?: boolean }} opts
     */
    function placeHeld(wrap, { skipFetch = false, keepPlace = false }) {
        const waiting = _toDay;
        _toDay = false;
        if (!wrap || waiting || !(skipFetch || keepPlace)) return null;
        return { left: wrap.scrollLeft, top: keepPlace ? wrap.scrollTop : 0 };
    }

    /** Everybody with a line in `grade`, in the order they are listed. @param {string} grade */
    const inGrade = grade => teamMembers.filter(m => hasTeamGradeLine(m) && m.role === grade).sort(byName);

    /** A row for everybody on `grade`, their week across it. @param {string} grade @param {Date[]} weekDates @param {number} todayIndex */
    function gradeRows(grade, weekDates, todayIndex) {
        // THE READER'S OWN ROW: the member SIGNED IN, never the picker's choice, who may be a colleague.
        const myName = ownName?.() || null;
        return inGrade(grade).map(member => {
            const cells = weekDates.map((date, i) => {
                const { text, cls, label } = getTeamCellDisplay(member, date);
                const aria = label ? ` aria-label="${escapeHtml(label)}"` : '';
                return `<td class="tv-cell ${cls}${i === todayIndex ? ' tv-today-col' : ''}"${aria}>${text}</td>`;
            }).join('');
            return `<tr${member.name === myName ? ' class="tv-my-row"' : ''}><th scope="row" class="tv-name-col">${escapeHtml(member.name)}</th>${cells}</tr>`;
        }).join('') || '<tr><td colspan="8" class="tv-empty">No staff in this grade</td></tr>';
    }

    /**
     * Render the team week grid for a grade into #calendarDisplay.
     * @param {string} grade 'CEA' | 'CES' | 'Dispatcher'
     * @param {object} [opts]
     * @param {boolean} [opts.skipFetch=false] true when no new read is needed (a grade tab, a read's own repaint),
     *   which prevents a fetch → render → fetch loop
     * @param {boolean} [opts.keepPlace=false] true for a redraw nobody pressed for: the week stays where the reader
     *   has it, down the names as well as across the days
     */
    function renderTeamView(grade, opts = {}) {
        currentTeamGrade = grade;
        const { skipFetch = false } = opts;

        const calendarDisplay = document.getElementById('calendarDisplay');
        if (!calendarDisplay) return;

        const weekDates  = getTeamWeekDates(currentTeamWeekStart);
        const weekLabel  = formatTeamWeekLabel(currentTeamWeekStart);
        const labelHtml  = teamWeekLabelPieces(currentTeamWeekStart).map(p => `<span>${p.trimEnd()}</span>${p.endsWith(' ') ? ' ' : ''}`).join('');
        // The card belongs to ONE date: a week that no longer holds it is the plain grid, and coming back does not
        // bring it.
        if (_onWith && getSunday(dayOf(_onWith.iso)).getTime() !== currentTeamWeekStart.getTime()) _onWith = null;
        const onWithCard = buildOnWithCard({ onWith: _onWith, effectiveDay, cellDisplay: getTeamCellDisplay,
                                             monthKey: /** @type {any} */ (monthKey), today: londonNow() });
        // Whether the date is still offered is the CARD's own question: one that drew nothing is dropped here.
        if (!onWithCard.html) _onWith = null;
        const onWith = _onWith;

        // Read before the innerHTML wipe. Week navigation deliberately resets the scroll to today.
        const place = placeHeld(calendarDisplay.querySelector('.team-table-wrap'), opts);

        // NO "Printed …" HERE: the masthead's stamp is taken at print time (`stampPrintDate`, calendar-app.js); one
        // taken when the grid was drawn could be hours old.

        const todayMidnight = londonNow(); todayMidnight.setHours(0, 0, 0, 0);
        const todayIndex = weekDates.findIndex(d => d.getTime() === todayMidnight.getTime());

        const dayHeaders = weekDates.map((d, i) =>
            `<th scope="col" class="tv-day-header${i === todayIndex ? ' tv-today-col' : ''}">${DAY_NAMES[i]}<span class="tv-day-num">${d.getDate()}</span></th>`
        ).join('');

        // ── May this week's shifts be drawn? ──
        // A week can straddle two months and is only as trustworthy as its LESS-known one, hence worstKnowledge.
        // The chrome stays in every state, so a reader can still move to a week that IS known.
        const _weekMonths  = [...new Set(weekDates.map(d => monthKey(d.getFullYear(), d.getMonth())))];
        const _weekDisplay = decideDisplay(worstKnowledge(_weekMonths));
        // For the page-ready metric: the Calendar's own answer is per DISPLAY MONTH, and a team week can span two.
        _lastRenderDisplay = _weekDisplay;

        const tableBody = withheldRow(_weekDisplay, inGrade(grade).length) || gradeRows(grade, weekDates, todayIndex);

        const gradeBtns = TEAM_GRADES.map(g =>
            `<button class="grade-tab${g === grade ? ' active' : ''}" role="tab" id="gradeTab-${g}" aria-selected="${g === grade}" tabindex="${g === grade ? '0' : '-1'}" aria-controls="gradeTabPanel" data-grade="${g}">${g}</button>`
        ).join('');

        // The browser's tab, and the file name "Save as PDF" offers: it kept the last month's.
        document.title = `Team week ${weekLabel} — Marylebone Roster`;
        calendarDisplay.innerHTML = `
            <div class="team-view-container">
                <div class="tv-print-header">Team Week View · ${grade} · ${weekLabel}</div>
                ${onWithCard.html}
                <div class="grade-tabs-row">
                    <div></div>
                    <div class="grade-tabs" role="tablist" aria-label="Grade selector">${gradeBtns}</div>
                    <div class="grade-tabs-actions">
                        <button type="button" class="btn-card-tips" id="teamHelpBtn" data-card="team-week" aria-label="Tips for Team Week View, and its colour key">?</button>
                    </div>
                </div>
                <div class="team-week-row">
                    <button class="tv-week-nav" id="tvPrevWeek" aria-label="Previous week">‹</button>
                    <div class="team-week-center">
                        <button type="button" class="team-week-text" id="tvWeekJump" aria-label="Jump to a week — currently ${weekLabel}">${labelHtml}</button>
                        <input type="date" autocomplete="off" id="tvWeekDate" class="fieldpick-native" tabindex="-1" aria-hidden="true">
                        ${nowLine()}
                    </div>
                    <button class="tv-week-nav" id="tvNextWeek" aria-label="Next week">›</button>
                </div>
                <div class="team-table-wrap" id="gradeTabPanel" role="tabpanel" tabindex="0" aria-labelledby="gradeTab-${grade}">
                    <table class="team-table" aria-label="${weekLabel}">
                        <thead><tr>
                            <th scope="col" class="tv-name-col">Name</th>${dayHeaders}
                        </tr></thead>
                        <tbody>${tableBody}</tbody>
                    </table>
                </div>
                <p class="tv-scroll-hint touch-only"><span aria-hidden="true">←</span> Swipe table to see all 7 days <span aria-hidden="true">→</span></p>
            </div>`;

        wireGradeTabs(calendarDisplay);

        // "Try again" releases each month the week touches AND forgets what was known, so the next render shows a
        // wait, not the same failure: the press must look like it did something. Rendering WITHOUT skipFetch is
        // what re-reads. The card's own Try again does the same.
        const retry = () => {
            new Set([..._weekMonths, ...onWithCard.months]).forEach(k => { clearFetchedMonth(k); forgetOverrideKnowledge(k); });
            renderTeamView(currentTeamGrade);
            // The redraw takes the button with it: focus goes to the week's label, not to the top of the page.
            /** @type {HTMLElement|null} */ (calendarDisplay.querySelector('#tvWeekJump'))?.focus({ preventScroll: true });
        };
        for (const id of ['#tvRetry', '#tvOnWithRetry']) calendarDisplay.querySelector(id)?.addEventListener('click', retry);

        wireNowLine(calendarDisplay);
        calendarDisplay.querySelector('#tvPrevWeek')?.addEventListener('click', () => stepWeek(-7, '#tvPrevWeek'));
        calendarDisplay.querySelector('#tvNextWeek')?.addEventListener('click', () => stepWeek(7, '#tvNextWeek'));
        wireWeekJump(calendarDisplay);
        // "Who's on with me" asked of a later day this week opened its card over a grid scrolled to today.
        settlePlace(calendarDisplay, place, onWith ? weekDates.findIndex(d => formatISO(d) === onWith.iso) : todayIndex);

        // Focus goes to the week's label, the button being gone.
        calendarDisplay.querySelector('#tvOnWithHide')?.addEventListener('click', () => {
            _onWith = null;
            renderTeamView(currentTeamGrade, { skipFetch: true });
            /** @type {HTMLElement} */ (calendarDisplay.querySelector('#tvWeekJump'))?.focus();
        });
        // Just opened: a screen reader starts at the answer.
        if (_focusOnWith) {
            _focusOnWith = false;
            /** @type {HTMLElement|null} */ (calendarDisplay.querySelector('#tvOnWithTitle'))?.focus();
        }

        if (!skipFetch) {
            // The card's day before and day after through the SAME shared fetch: they can sit in a month outside
            // the week (CALENDAR_DATA.md 6).
            ensureTeamWeekCached([...weekDates, ...onWithCard.dates]);
        }
    }

    /**
     * Click or arrow key switches grade without a new fetch (← → cycle, Home and End go to the ends: the ARIA tabs
     * pattern); the new tab takes focus, or it would fall to the page, where → moves the week. @param {HTMLElement} display
     */
    function wireGradeTabs(display) {
        const choose = (/** @type {Element} */ tab) => {
            const grade = /** @type {HTMLElement} */ (tab).dataset.grade ?? '';
            _gradeChosen = true;
            renderTeamView(grade, { skipFetch: true });
            /** @type {HTMLElement|null} */ (display.querySelector(`.grade-tab[data-grade="${grade}"]`))?.focus({ preventScroll: true });
        };
        const gradeTabList = display.querySelector('.grade-tabs');
        if (!gradeTabList) return;
        gradeTabList.addEventListener('click', e => {
            const tab = /** @type {Element} */ (e.target).closest('.grade-tab');
            if (tab) choose(tab);
        });
        gradeTabList.addEventListener('keydown', e => {
            const ke = /** @type {KeyboardEvent} */ (e);
            if (!['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(ke.key)) return;
            e.preventDefault();
            const tabs = [...gradeTabList.querySelectorAll('.grade-tab')];
            const idx  = tabs.findIndex(t => t === document.activeElement);
            if (idx === -1) return;
            const to = ke.key === 'Home' ? 0 : ke.key === 'End' ? tabs.length - 1
                : (idx + (ke.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length;
            choose(tabs[to]);
        });
    }

    /**
     * Draw another week, announce it, and give focus to the control that asked: the render rebuilds it, so to the
     * NEW node. @param {Date} start @param {string} control its selector
     */
    function showWeek(start, control) {
        currentTeamWeekStart = start;
        renderTeamView(currentTeamGrade);
        announceTeamWeek();
        /** @type {HTMLElement|null} */ (document.getElementById('calendarDisplay')?.querySelector(control) ?? null)?.focus();
    }

    /**
     * ‹ and ›, stopping at the calendar's first and last year. Back is clamped on the week's END, not its start:
     * the week containing 1 January of MIN_YEAR starts the previous December.
     * @param {-7|7} days @param {string} control the arrow's selector
     */
    function stepWeek(days, control) {
        const start = new Date(currentTeamWeekStart);
        start.setDate(start.getDate() + days);
        const end = new Date(start);
        end.setDate(end.getDate() + 6);
        if (days < 0 ? end.getFullYear() < CONFIG.MIN_YEAR : start.getFullYear() > CONFIG.MAX_YEAR) return;
        showWeek(start, control);
    }

    /**
     * THE WEEK LABEL IS THE JUMP TRIGGER, as on Admin: the app's own calendar (date-picker.js) on a hidden `<input
     * type="date">`. The month picker cannot answer this surface: a month names four or five weeks.
     * `min`/`max` are set HERE because they are the SAME bound Prev/Next enforce.
     * @param {HTMLElement} display
     */
    function wireWeekJump(display) {
        const tvJump = /** @type {HTMLElement|null} */ (display.querySelector('#tvWeekJump'));
        const tvDate = /** @type {HTMLInputElement|null} */ (display.querySelector('#tvWeekDate'));
        if (!tvJump || !tvDate) return;
        tvDate.value = formatISO(currentTeamWeekStart);
        tvDate.min   = `${CONFIG.MIN_YEAR}-01-01`;
        tvDate.max   = `${CONFIG.MAX_YEAR}-12-31`;
        // LAZY: `date-picker.js` reaches `overlay.js`, which touches `window` at module scope, so a static import
        // would make this module unloadable in Node, where `hidden-member-visibility.test.mjs` runs the real grid.
        // It also keeps the picker off the Calendar's boot path.
        tvJump.addEventListener('click', async () => {
            // After a release has claimed the page, a failed load reloads onto it (lazyImport).
            try {
                const { openDatePicker } = await lazyImport(() => import('./date-picker.js'));
                openDatePicker(tvDate, { title: 'Jump to a week', week: true });   // the whole week banded, Sunday first
            } catch (err) { console.error('[TeamView] the week picker could not load', err); }
        });
        // `parseISODate` (local NOON), never `new Date(str)`: UTC midnight lands on the previous day, and WEEK,
        // anywhere behind UTC.
        tvDate.addEventListener('change', () => {
            if (!tvDate.value) return;
            const picked = getSunday(parseISODate(tvDate.value));
            if (picked.getTime() === currentTeamWeekStart.getTime()) return;
            showWeek(picked, '#tvWeekJump');
        });
    }

    /**
     * Where the freshly drawn week stands in its box, and the swipe hint under it.
     *
     * The hint shows until the MEMBER first swipes the week sideways. Three scrolls are not that and must not
     * retire it: the APP's own (a pixel or two even on a Sunday); a scroll DOWN the names, which below 1024px
     * happens inside this box; and the box CLAMPING its scroll when a resize leaves the app's place past its new
     * end. So `appLeft` is the place the app last put it, re-read after each of its moves and after a clamp. The
     * clamp is recognised here because a ResizeObserver did not see it in time (measured, Chromium).
     * @param {HTMLElement} display @param {{ left: number, top: number }|null} place `placeHeld`'s
     * @param {number} dayIndex  the day of the week to open on, or -1
     */
    function settlePlace(display, place, dayIndex) {
        const tableWrap = /** @type {HTMLElement|null} */ (display.querySelector('.team-table-wrap'));
        const scrollHint = /** @type {HTMLElement|null} */ (display.querySelector('.tv-scroll-hint'));
        let appLeft = tableWrap ? tableWrap.scrollLeft : 0;
        if (scrollHint && lsGet(TEAM_SCROLL_SEEN)) {
            scrollHint.style.display = 'none';
        } else if (tableWrap && scrollHint) {
            const onScroll = () => {
                if (tableWrap.scrollLeft === appLeft) return;   // the app's own move, or down the names
                if (appLeft > tableWrap.scrollWidth - tableWrap.clientWidth + 1) {   // the place is gone: a clamp
                    appLeft = tableWrap.scrollLeft;
                    return;
                }
                tableWrap.removeEventListener('scroll', onScroll);
                scrollHint.style.display = 'none';
                lsSet(TEAM_SCROLL_SEEN, '1');
            };
            tableWrap.addEventListener('scroll', onScroll, { passive: true });
        }
        watchHintFit(tableWrap, scrollHint);

        if (place && tableWrap) {
            tableWrap.scrollTop = place.top;
            tableWrap.scrollLeft = place.left;
            appLeft = tableWrap.scrollLeft;          // read back: the box clamps and rounds what it is given
        } else if (dayIndex >= 0 && tableWrap) {
            _toDay = true;
            requestAnimationFrame(() => {
                if (!tableWrap.isConnected) return;   // redrawn since: that draw's own frame does this
                _toDay = false;
                if (scrollToDay(tableWrap, dayIndex)) appLeft = tableWrap.scrollLeft;
            });
        }
    }

    /**
     * Ensure the shown week's overrides are cached through the SHARED month fetch, never a per-week query
     * (CALENDAR_DATA.md 6): `reconcileRangeIntoCache` evicts any in-range key its snapshot omits, so a second
     * authoritative reader landing later with a staler snapshot would wipe the grid back to the base roster. A
     * month already fetched is a no-op. One that lands later repaints from cache (`onMonthRead`), so it can never
     * render a stale week.
     * @param {Date[]} weekDates the dates shown, which can straddle two months
     */
    function ensureTeamWeekCached(weekDates) {
        const seen = new Set();
        for (const d of weekDates) {
            const key = monthKey(d.getFullYear(), d.getMonth());
            if (seen.has(key)) continue;
            seen.add(key);
            ensureOverridesCached(d.getFullYear(), d.getMonth(), onMonthRead ?? refreshFromCache);
        }
    }

    /**
     * Re-render from the ALREADY-populated cache, when a month the week needed lands. No re-fetch, or fetch and
     * render would loop.
     */
    function refreshFromCache() {
        if (!teamViewMode) return;
        // A week the date moved the grid to may need a month nobody has read yet: render it WITH the fetch, once.
        const moved = _weekMoved;
        _weekMoved = false;
        redrawInPlace({ skipFetch: !moved, keepPlace: !moved });
    }

    /**
     * A redraw nobody pressed for: the week keeps its place and the control in use keeps the keyboard. The 📍 line
     * can go with the date, and then › has it. @param {{ skipFetch?: boolean, keepPlace?: boolean }} opts
     */
    function redrawInPlace(opts) {
        const id = focusedControlId();
        renderTeamView(currentTeamGrade, opts);
        if (id) (document.getElementById(id) ?? document.getElementById('tvNextWeek'))?.focus({ preventScroll: true });
    }

    /**
     * The id of the Team View control holding focus, or null: every render rebuilds them, so focus is handed to the
     * new node.
     */
    function focusedControlId() {
        const active = document.activeElement;
        return active instanceof HTMLElement && document.getElementById('calendarDisplay')?.contains(active) ? active.id || null : null;
    }

    /**
     * Re-render AND re-read the shown week, for the page coming back into view after `releaseStaleMonths`
     * (invariant 18): `refreshFromCache` does not fetch, and a station PC would show hours-old leave as current.
     */
    function refetchShownWeek() {
        if (!teamViewMode) return;
        redrawInPlace({ keepPlace: true });
    }

    function toggleTeamView() {
        teamViewMode = !teamViewMode;
        lsSet(TEAM_VIEW, teamViewMode ? '1' : '');

        applyTeamViewChrome(teamViewMode);

        if (teamViewMode) {
            _pushOverlayState(toggleTeamView); // Back returns to the calendar
            // The month the reader is ON, not the one the clock is on.
            currentTeamWeekStart = weekStartForMonth(getDisplayedMonth?.(), londonNow());
            renderTeamView(openingGrade());
        } else {
            _onWith = null;
            _clearOverlayHistory(toggleTeamView); // removes THIS overlay's own entry
            watchHintFit(null, null);             // stops watching the box about to go
            renderCalendar();
        }
    }

    function announceTeamWeek() {
        const announcer = document.getElementById('ariaAnnouncer');
        if (!announcer) return;
        announcer.textContent = '';
        // "this week" is SPOKEN: this region is the only thing that fires ON A WEEK CHANGE.
        const isCurrentWeek = !isAnotherWeek();
        requestAnimationFrame(() => {
            announcer.textContent = `Week of ${formatTeamWeekLabel(currentTeamWeekStart, MONTH_NAMES)}${isCurrentWeek ? ' — this week' : ''}`;
        });
    }

    /** On page load, when the user was last in Team View. */
    function restoreTeamView() {
        teamViewMode = true;
        applyTeamViewChrome(teamViewMode);
        // As the toggle does: without a history entry, Back would exit a relaunched PWA instead of returning to the
        // month.
        _pushOverlayState(toggleTeamView);
        renderTeamView(openingGrade());
    }

    const isAnotherWeek = () => currentTeamWeekStart.getTime() !== getSunday(londonNow()).getTime();

    /**
     * THE LINE UNDER THE DATE, ON EVERY WEEK (owner): "This week" or "📍 Back to this week", in Admin's words and
     * place. Always there, so the grid never moves between weeks.
     */
    const nowLine = () => (isAnotherWeek()
        ? '<button type="button" class="back-now" id="tvBackToNow"><span aria-hidden="true">📍</span>Back to this week</button>'
        : '<span class="now-line">This week</span>');
    /** @param {ParentNode} display */
    const wireNowLine = (display) => display.querySelector('#tvBackToNow')?.addEventListener('click', jumpToCurrentWeek);

    /**
     * 📍 Back to this week, and the T key. T is pressed with focus on a control rebuilt here, so focus is handed to
     * the new node; 📍 is not drawn on this week, so a press of it goes to Next.
     */
    function jumpToCurrentWeek() {
        const id = focusedControlId();
        currentTeamWeekStart = getSunday(londonNow());
        renderTeamView(currentTeamGrade);
        announceTeamWeek();
        if (id) /** @type {HTMLElement|null} */ (document.getElementById(id) ?? document.getElementById('tvNextWeek'))?.focus();
    }

    /**
     * The date turned, or the page is back after a long absence: move the week (`weekAfterDateChange`). The repaint
     * that follows is the coordinator's, through the scheduler.
     * @param {{ was: Date, now: Date, away: boolean }} change
     */
    function followDate(change) {
        if (!teamViewMode) return;   // an open decides its own week
        const next = weekAfterDateChange(currentTeamWeekStart, change);
        if (next.getTime() === currentTeamWeekStart.getTime()) return;
        currentTeamWeekStart = next;
        _weekMoved = true;
    }

    /**
     * "Who’s on with me" from the day panel: Team View on `iso`'s week, the card for `name` above the grid. ONE
     * history entry, so one Back returns to the month. The caller must wait for the panel's own Back to land
     * (`whenHistorySettled`), or that Back would take this entry.
     * @param {{ name: string, iso: string }} who
     */
    function showWhoIsOn({ name, iso }) {
        if (!name || !/^\d{4}-\d{2}-\d{2}$/.test(iso || '')) return;
        _onWith = { name, iso };
        _focusOnWith = true;
        currentTeamWeekStart = getSunday(dayOf(iso));
        if (!teamViewMode) {
            teamViewMode = true;
            lsSet(TEAM_VIEW, '1');
            applyTeamViewChrome(teamViewMode);
            _pushOverlayState(toggleTeamView);
            renderTeamView(openingGrade());
        } else {
            renderTeamView(currentTeamGrade);
        }
        announceTeamWeek();
    }

    return {
        toggleTeamView,
        isTeamViewMode:  () => teamViewMode,
        /** Is a press on the week still in hand? For the redraw scheduler. */
        isPressed: () => _pressedAt > 0 && Date.now() - _pressedAt < PRESS_MAX_MS,
        restoreTeamView,
        jumpToCurrentWeek,
        refreshFromCache,
        refetchShownWeek,
        followDate,
        showWhoIsOn,
        /** For the date watcher. */
        isOffThisWeek: () => teamViewMode && isAnotherWeek(),
        /** The Sunday of the week on screen, or null in the month view. */
        weekShown: () => (teamViewMode ? currentTeamWeekStart : null),
        /**
         * Did the last render draw SHIFT DATA, rather than the "checking"/"couldn't check" panel?
         * @returns {boolean}
         */
        isGridShown: () => teamViewMode && _lastRenderDisplay !== 'loading' && _lastRenderDisplay !== 'unavailable',
    };
}

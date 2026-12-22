// @ts-check
/**
 * calendar-team-view.js — Team Week View for index.html.
 *
 * Owns: team view state (mode, current week, grade), grid render, which months the shown week needs, toggle,
 * ARIA week announcement.
 * Does NOT own: personal calendar rendering, override cache population, overlay history management (all
 * passed as deps); the week's arithmetic and label (calendar-team-week.js); the chrome around the grid
 * (calendar-team-chrome.js).
 * Edit here for: team grid layout, grade tab logic, week navigation, cell display, the "On with" card.
 *
 * THE "ON WITH" CARD (owner decision): the day panel's "Who’s on with me" opens this view on the date's
 * week (`showWhoIsOn`), the card above the grid (calendar-team-onwith.js). Its shifts are resolved by
 * `effectiveDay` and drawn by `getTeamCellDisplay`, as the cells are, through the shared fetch; Hide, another
 * week, a date gone past or leaving drops it.
 * Do not edit here for: personal calendar, override cache management, nav structure.
 */

import { CONFIG, teamMembers, DAY_NAMES, MONTH_NAMES, TEAM_GRADES, hasTeamGradeLine, getBaseShift, SHIFT_TIME_REGEX, getShiftKind, shiftBadgeParts } from './roster-data.js';
import { formatISO, isSunday, parseISODate } from './date-format.js';
import { escapeHtml } from './html-utils.js';
import { shiftWords, CHRISTMAS_LEAVE_WORDS } from './shift-words.js';
import { buildOnWithCard, dayOf } from './calendar-team-onwith.js';
import { getSunday, weekStartForMonth, weekAfterDateChange, getTeamWeekDates, formatTeamWeekLabel } from './calendar-team-week.js';
import { applyTeamViewChrome } from './calendar-team-chrome.js';
import { lsGet, lsSet } from './ls.js';
import { TEAM_VIEW } from './storage-keys.js';
import { lazyImport } from './sw-register.js';
import { watchOverflowHint } from './overflow-hint.js';
import { watchScrollFade } from './overlay-panel-scroll.js';
import { isBeforeMemberStart, parseOtherValue, OTHER_FLAVOURS, isChristmasOrBoxingDay } from './override-utils.js';
import { isChristmasLeaveDay, resolveDayShift, isUncountedChristmasLeave } from './christmas-leave.js';
import { worstKnowledge, decideDisplay, forget as forgetOverrideKnowledge } from './calendar-data-state.js';
/** @typedef {import('./roster-data.js').TeamMember} TeamMember */

// Warn at most once per session per unknown shift type — avoids console spam on every render.
const _unknownShiftWarned = new Set();

/** This device has seen the week swiped sideways, so the swipe hint is not drawn again (`renderTeamView`). One
 *  spelling, read and written here alone — so a module constant, not a `storage-keys.js` entry. */
const TEAM_SCROLL_SEEN = 'myb_team_scroll_seen';

/** A name for the grid's narrow column: a word of 13 letters or more may break in its middle, WITH a hyphen (a browser hyphenates
 *  no capitalised word by itself, so it cut one anywhere). @param {string} name @returns {string} escaped */
const breakable = name => escapeHtml(name).replace(/\p{L}{13,}/gu, w => `${w.slice(0, Math.ceil(w.length / 2))}&shy;${w.slice(Math.ceil(w.length / 2))}`);

/**
 * Initialises the Team Week View.
 *
 * @param {object} deps
 * @param {Map<any,any>} deps.rosterOverridesCache   Shared override cache keyed "memberName|date"
 * @param {Function} deps.ensureOverridesCached  Shared month-fetch machinery (calendar-overrides.js):
 *   ensureOverridesCached(year, month, renderFn) — deduped by fetchedMonths, authoritatively fetches
 *   a month's overrides into the shared cache (or no-ops if already fetched) and calls renderFn on a
 *   fresh fetch. The Team view uses THIS (not its own per-week query) so there is ONE authoritative
 *   fetcher per month — see the eviction-race note on renderTeamView.
 * @param {Function} deps.monthKey            monthKey(year, month) — the ONE spelling of a month's
 *   cache/knowledge key. Injected alongside the two functions that consume it rather than re-derived
 *   here: a key of this module's own would silently look up nothing, because the same string has to
 *   match what calendar-overrides.js recorded.
 * @param {Function} deps.clearFetchedMonth   clearFetchedMonth(key) — releases a month so it can be
 *   fetched again. Used by the week's "Try again".
 * @param {Function} deps.getSelectedMemberIndex Returns the index in teamMembers of the member the Calendar
 *   is SHOWING — the picker's choice, a colleague as readily as the reader — which picks the opening grade
 * @param {Function} deps.isFirstRun             True for a brand-new visitor who hasn't picked a name
 * @param {() => (string|null|undefined)} [deps.ownName]  The member SIGNED IN by name, whose row is marked
 *   as the reader's own. Omitted, no row is marked.
 * @param {Function} deps.renderCalendar         Called when team view is dismissed
 * @param {Function} [deps.getDisplayedMonth]    () => ({ month, year }) — the month the CALENDAR is
 *   showing, so switching into the team grid opens on that month rather than dragging the reader
 *   back to today. See `weekStartForMonth`. Optional: omitted, the grid opens on today's week,
 *   which is what it always did.
 * @param {Function} [deps.onMonthRead]  the repaint for a month read that lands later: the
 *   coordinator's SHARED one, which repaints whichever surface is live by then. Team View may have
 *   been left, and `refreshFromCache` then does nothing — a swipe onto that month sat on "Checking
 *   this month" although it had been read. Omitted, `refreshFromCache`.
 * @param {Function} deps._pushOverlayState      Registers Back-button close handler
 * @param {Function} deps._clearOverlayHistory   Removes Back-button handler when closing via button
 * @returns {{ toggleTeamView: any, isTeamViewMode: any, restoreTeamView: any, jumpToCurrentWeek: any, refreshFromCache: any, refetchShownWeek: () => void,
 *   showWhoIsOn: (who: { name: string, iso: string }) => void,
 *   followDate: (change: { was: Date, now: Date, away: boolean }) => void, isOffThisWeek: () => boolean, isGridShown: () => boolean }}
 */
export function initTeamView({ rosterOverridesCache, ensureOverridesCached, monthKey, clearFetchedMonth,
                                getSelectedMemberIndex, isFirstRun, ownName, renderCalendar, getDisplayedMonth,
                                onMonthRead, _pushOverlayState, _clearOverlayHistory }) {

    // ── STATE ─────────────────────────────────────────────────────────────────

    let teamViewMode = false;
    /** What the last team render was allowed to SHOW — the `decideDisplay` verdict for the week, kept
     *  whole rather than as a boolean, so the boot metric's question (is a grid up?) is answered from
     *  the same value the render used. See `isGridShown` below.
     *  @type {'loading'|'unavailable'|'stale'|'render'} */
    let _lastRenderDisplay = 'loading';

    /** The swipe hint's watch on the week table's box — see `watchHintFit`. One per drawn week:
     *  replaced by every render, and disconnected when the Team view is left.
     *  @type {ResizeObserver|null} */
    let _hintFit = null;
    /** Stops the week box's "more below" watch (`watchHintFit`), with the same lifetime as `_hintFit`.
     *  @type {(() => void)|null} */
    let _stopFade = null;

    /** Sunday of the week shown. Re-decided on each open by `weekStartForMonth` (today's week on the current
     *  month, else the month's first week); `restoreTeamView` (a PWA relaunched straight into the grid) keeps
     *  this initial value, because that reader has navigated nowhere. */
    let currentTeamWeekStart = getSunday(new Date());

    /** The date watcher moved the week (`followDate`) and nothing has drawn it yet. */
    let _weekMoved = false;

    /** A week is drawn and its scroll to today has not run yet (it waits a frame). */
    let _toToday = false;

    /** The "On with" card: whose shift, on which date (ISO) — set by `showWhoIsOn`, dropped by Hide, by a
     *  week that no longer holds the date, and by leaving Team View. Null: the plain week grid.
     *  @type {{ name: string, iso: string }|null} */
    let _onWith = null;
    /** The next render puts focus on the card's heading: it has just been opened. */
    let _focusOnWith = false;

    /** Grade tab shown: the grade of the member the Calendar is showing, decided each time the view OPENS
     *  (not once at load, which fixed a first run on the default member) until the reader picks a tab — that
     *  choice then stays. */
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

    // ── HELPERS ───────────────────────────────────────────────────────────────

    // `getSunday`, the week's dates and its label are calendar-team-week.js's.

    /**
     * THE SWIPE HINT IS FOR A TABLE THAT SCROLLS: shown only while the week is wider than its box
     * (overflow-hint.js has the rule and why). The seven days fit from a 768px screen up, and 844px on
     * its side (measured). `hidden` has a companion rule in index.css, because `.touch-only` sets
     * `display`. Called with nothing to stop watching: the Team view's exit.
     *
     * THE BOX ALSO SAYS WHEN MORE NAMES LIE BELOW (owner decision, a phone's screenshot: "Does the area
     * immediately above the bottom menu panel look a bit strange?"). Once the swipe line has been dismissed for
     * good, nothing stands under the box, so a grade taller than the screen ended in a row sliced flat against
     * the card's rounded foot, which reads as a fault rather than as "there is more". The shared fade
     * (overlay-panel-scroll.js → `watchScrollFade`, index-team.css → `.has-more`) fades the foot while names
     * lie below, and lets the last row stand whole at the end.
     * @param {HTMLElement|null} wrap  the table's scroll box
     * @param {HTMLElement|null} hint
     */
    function watchHintFit(wrap, hint) {
        _hintFit?.disconnect();
        _hintFit = watchOverflowHint(wrap, hint);
        _stopFade?.();
        _stopFade = wrap ? watchScrollFade(wrap) : null;
    }

    /**
     * The day a member is on, as every surface resolves it: `getBaseShift`, the shared override cache
     * (never an override before the member's start date) and `resolveDayShift`. The grid's cells and the
     * "On with" card both read it, so the two cannot disagree.
     * @param {TeamMember} member @param {Date} date
     * @returns {{ shift: string, rdwTime: string, derivedRdw: boolean, christmasLeave: boolean }}
     */
    function effectiveDay(member, date) {
        const dateStr  = formatISO(date);
        const baseShiftTV = getBaseShift(member, date);
        const override = !isBeforeMemberStart(member, date) ? rosterOverridesCache.get(`${member.name}|${dateStr}`) : null;
        return resolveDayShift(override, baseShiftTV, isSunday(dateStr), isChristmasLeaveDay(member, date), isChristmasOrBoxingDay(dateStr));
    }

    /**
     * The effective shift display data for a member on a date: cached Firestore overrides over the base roster.
     * @returns {{ text: string, cls: string, label?: string }}
     */
    function getTeamCellDisplay(/** @type {TeamMember} */ member, /** @type {Date} */ date) {
        const dateStr  = formatISO(date);
        // ONE shared override→effective-shift ladder (the calendar renderer and month legend use it too), so
        // the Team view can never disagree with them — including the non-contracted suppression (sick on
        // rest/Sunday, AL/Other on Sunday). `shift` is canonical; an rdw override arrives as 'RDW' with its
        // time in rdwTime, and an Other day's derived-RDW-ness as derivedRdw. Christmas leave shows as on the
        // member's own calendar (christmas-leave.js).
        const { shift, rdwTime, derivedRdw, christmasLeave } = effectiveDay(member, date);

        // `label` is the accessible name (the cell's aria-label), so meaning never depends on colour alone
        // (the rest cell is a coloured "–") and decorative emoji aren't read out — the Calendar's own words
        // for the day (shift-words.js), so a colleague's day reads the same here as on their calendar; a
        // worked shift always states its time.
        const label = shift === 'AL' && isUncountedChristmasLeave(shift, dateStr, christmasLeave) ? CHRISTMAS_LEAVE_WORDS
            : shiftWords(shift, member, derivedRdw, true) + (shift === 'RDW' && rdwTime ? ` ${rdwTime}` : '');
        if (shift === 'RD' || shift === 'OFF') return { text: '–', cls: 'tv-rest', label };
        if (shift === 'SPARE')                 return { text: '📋 Spare', cls: 'tv-spare', label };
        if (shift === 'AL')                    return { text: '🏖️ AL', cls: 'tv-al', label };
        if (shift === 'SICK')                  return { text: '🪑 Absent', cls: 'tv-sick', label };
        // rdw override → shift 'RDW' + its time in rdwTime (a base 'RDW' never exists, so this one path
        // covers every RDW cell).
        if (shift === 'RDW') return { text: `💼 ${escapeHtml(rdwTime || '') || 'RDW'}`, cls: 'tv-rdw', label };
        // 🏷️ + the short flavour word in the tiny cell; the FULL word in the label, as on the calendar.
        const _trg = parseOtherValue(shift);
        if (_trg) return { text: `🏷️ ${OTHER_FLAVOURS[_trg.flavour].badge}`, cls: 'tv-other', label };
        if (SHIFT_TIME_REGEX.test(shift)) {
            const { emoji } = shiftBadgeParts(shift, member);   // the badge's own glyph for the kind
            return { text: `${emoji} ${escapeHtml(shift)}`, cls: `tv-${getShiftKind(shift, member)}`, label };
        }
        if (!_unknownShiftWarned.has(shift)) { _unknownShiftWarned.add(shift); console.warn('[Team view] Unrecognised shift type:', shift); }
        return { text: escapeHtml(shift), cls: '', label };
    }

    // ── RENDER ────────────────────────────────────────────────────────────────

    /**
     * Where the reader has the week, for a redraw to put back: across the days, and down the names too when nobody pressed
     * for the redraw (`keepPlace`). Null is "no place": 0 is one (Sunday in view), and a week drawn but not yet scrolled to
     * today (`_toToday`) has none, or a read landing in that frame would hold the new week at its first day.
     * @param {Element|null} wrap the week's box, before the redraw @param {{ skipFetch?: boolean, keepPlace?: boolean }} opts
     */
    function placeHeld(wrap, { skipFetch = false, keepPlace = false }) {
        const waiting = _toToday;
        _toToday = false;
        if (!wrap || waiting || !(skipFetch || keepPlace)) return null;
        return { left: wrap.scrollLeft, top: keepPlace ? wrap.scrollTop : 0 };
    }

    /**
     * Renders the team week grid for the given grade into #calendarDisplay.
     * Safe to call multiple times (re-render on week/grade change or after Firestore loads).
     *
     * @param {string} grade  'CEA' | 'CES' | 'Dispatcher'
     * @param {object} [opts]
     * @param {boolean} [opts.skipFetch=false]  Pass true when re-rendering without a new
     *   Firestore fetch (grade tab change, or callback re-render after fetch completes).
     *   Prevents the fetch loop: fetch → re-render → fetch → re-render…
     * @param {boolean} [opts.keepPlace=false]  Pass true for a redraw nobody pressed for (`redrawInPlace`): the week stays
     *   where the reader has it, down the names as well as across the days.
     */
    function renderTeamView(grade, opts = {}) {
        currentTeamGrade = grade;
        const { skipFetch = false } = opts;

        const calendarDisplay = document.getElementById('calendarDisplay');
        if (!calendarDisplay) return;

        const weekDates  = getTeamWeekDates(currentTeamWeekStart);
        const weekLabel  = formatTeamWeekLabel(currentTeamWeekStart);
        // The card belongs to ONE date: a week that no longer holds it (Prev, Next, the jump, the date
        // turning), or a date outside the card's days, is the plain grid, and coming back does not bring it.
        if (_onWith && getSunday(dayOf(_onWith.iso)).getTime() !== currentTeamWeekStart.getTime()) _onWith = null;
        const onWithCard = buildOnWithCard({ onWith: _onWith, effectiveDay, cellDisplay: getTeamCellDisplay,
                                             monthKey: /** @type {any} */ (monthKey), today: new Date() });
        // Whether the date is still one the card is offered for is the CARD's own question (`onWithOffered`, asked in
        // `buildOnWithCard`), asked once: a card that drew nothing is dropped here.
        if (!onWithCard.html) _onWith = null;

        // Save the scroll position before the innerHTML wipe, restored for a grade switch or a
        // background redraw. Week navigation deliberately resets scroll to today, so none is kept there.
        const place = placeHeld(calendarDisplay.querySelector('.team-table-wrap'), opts);

        // Who has a line on a team grade (`hasTeamGradeLine`, shared with "Who's on with me"), then this tab's grade.
        const gradeMembers = teamMembers
            .filter(m => hasTeamGradeLine(m) && m.role === grade)
            .sort((a, b) => a.name.localeCompare(b.name));

        // NO "Printed …" HERE: the masthead's stamp, taken at print time (`stampPrintDate`, calendar-app.js),
        // is the true one; a second, taken when the grid was drawn, printed two times on a week left open
        // since the morning.

        const todayMidnight = new Date(); todayMidnight.setHours(0, 0, 0, 0);
        const todayIndex = weekDates.findIndex(d => d.getTime() === todayMidnight.getTime());

        const dayHeaders = weekDates.map((d, i) =>
            `<th scope="col" class="tv-day-header${i === todayIndex ? ' tv-today-col' : ''}">${DAY_NAMES[i]}<span class="tv-day-num">${d.getDate()}</span></th>`
        ).join('');

        // THE READER'S OWN ROW, distinguished — the member SIGNED IN, never the picker's choice (which marked
        // a colleague as "you"). With nobody signed in by name there is no "you", and no row is marked.
        const myName = ownName?.() || null;

        // ── May this week's shifts be drawn? ──────────────────────────────────────────
        // A Sun–Sat week can straddle two months and is only as trustworthy as its LESS-known one — hence
        // worstKnowledge rather than a per-cell check; the best, or the first month's, would render a
        // half-known week as settled, the base-roster-before-overrides defect one surface over.
        // The chrome — grade tabs, week navigation, the help button — stays in every state; only the shift
        // data is withheld, so a reader can still move to a week that IS known.
        const _weekMonths  = [...new Set(weekDates.map(d => monthKey(d.getFullYear(), d.getMonth())))];
        const _weekDisplay = decideDisplay(worstKnowledge(_weekMonths));
        const _withheld    = _weekDisplay === 'loading' || _weekDisplay === 'unavailable';
        // Remembered so the page-ready metric asks THIS surface what is on screen: the Calendar's own answer
        // is per DISPLAY MONTH, and a team week often spans two, which would time the wrong thing in both directions.
        _lastRenderDisplay = _weekDisplay;

        const tableBody = _withheld
            ? `<tr><td colspan="8" class="tv-empty tv-pending" role="${_weekDisplay === 'unavailable' ? 'alert' : 'status'}">`
              + (_weekDisplay === 'unavailable'
                  ? '<span aria-hidden="true">⚠️</span> Couldn’t check this week — annual leave, absences '
                    + 'and shift changes couldn’t be loaded.<button type="button" class="tv-retry" id="tvRetry">Try again</button>'
                  : '<span aria-hidden="true">⏳</span> Checking this week — loading annual leave, absences and shift changes.')
              + '</td></tr>'
            : gradeMembers.length === 0
            ? `<tr><td colspan="8" class="tv-empty">No staff in this grade</td></tr>`
            : gradeMembers.map(member => {
                const cells = weekDates.map((date, i) => {
                    const { text, cls, label } = getTeamCellDisplay(member, date);
                    const aria = label ? ` aria-label="${escapeHtml(label)}"` : '';
                    return `<td class="tv-cell ${cls}${i === todayIndex ? ' tv-today-col' : ''}"${aria}>${text}</td>`;
                }).join('');
                const myRow = member.name === myName ? ' class="tv-my-row"' : '';
                return `<tr${myRow}><th scope="row" class="tv-name-col">${breakable(member.name)}</th>${cells}</tr>`;
            }).join('');

        const gradeBtns = TEAM_GRADES.map(g =>
            `<button class="grade-tab${g === grade ? ' active' : ''}" role="tab" id="gradeTab-${g}" aria-selected="${g === grade}" tabindex="${g === grade ? '0' : '-1'}" aria-controls="gradeTabPanel" data-grade="${g}">${g}</button>`
        ).join('');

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
                    <button class="tv-week-nav" id="tvPrevWeek" aria-label="Prev week">‹</button>
                    <div class="team-week-center">
                        <button type="button" class="team-week-text" id="tvWeekJump" aria-label="Jump to a week — currently ${weekLabel}">${weekLabel}</button>
                        <input type="date" id="tvWeekDate" class="fieldpick-native" tabindex="-1" aria-hidden="true">
                        ${nowLine()}
                    </div>
                    <button class="tv-week-nav" id="tvNextWeek" aria-label="Next week">›</button>
                </div>
                <div class="team-table-wrap" id="gradeTabPanel" role="tabpanel" tabindex="0" aria-labelledby="gradeTab-${grade}">
                    <table class="team-table">
                        <thead><tr>
                            <th scope="col" class="tv-name-col">Name</th>${dayHeaders}
                        </tr></thead>
                        <tbody>${tableBody}</tbody>
                    </table>
                </div>
                <p class="tv-scroll-hint touch-only">← Swipe table to see all 7 days →</p>
            </div>`;

        // Grade tabs — click or arrow key switches grade without a new fetch (← → cycle, Home and End go to the first
        // and the last: the ARIA tabs keyboard pattern); after the re-render the newly active tab
        // takes focus.
        const gradeTabList = calendarDisplay.querySelector('.grade-tabs');
        if (gradeTabList) {
            gradeTabList.addEventListener('click', e => {
                const tab = /** @type {Element} */ (e.target).closest('.grade-tab');
                if (tab) { _gradeChosen = true; renderTeamView(/** @type {HTMLElement} */ (tab).dataset.grade ?? '', { skipFetch: true }); }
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
                const next = /** @type {HTMLElement} */ (tabs[to]);
                _gradeChosen = true;
                renderTeamView(next.dataset.grade ?? '', { skipFetch: true });
                /** @type {HTMLElement} */ (calendarDisplay.querySelector(`.grade-tab[data-grade="${next.dataset.grade ?? ''}"]`))?.focus();
            });
        }

        // "Try again" for a week whose overrides couldn't be read. Releases the claim on each month the week
        // touches AND forgets what was known, so the next render withholds on a wait state rather than
        // repeating the failure copy (the press must look like it did something). Rendering WITHOUT skipFetch
        // is what re-queries. The On-with card's own Try again does the same: it can need a month the grid does not.
        const retry = () => {
            new Set([..._weekMonths, ...onWithCard.months]).forEach(k => { clearFetchedMonth(k); forgetOverrideKnowledge(k); });
            renderTeamView(currentTeamGrade);
            // The redraw takes the button with it: the keyboard goes to the week's label, not to the top of the page.
            /** @type {HTMLElement|null} */ (calendarDisplay.querySelector('#tvWeekJump'))?.focus({ preventScroll: true });
        };
        for (const id of ['#tvRetry', '#tvOnWithRetry']) calendarDisplay.querySelector(id)?.addEventListener('click', retry);

        const tvPrev  = calendarDisplay.querySelector('#tvPrevWeek');
        const tvNext  = calendarDisplay.querySelector('#tvNextWeek');
        wireNowLine(calendarDisplay);
        if (tvPrev) tvPrev.addEventListener('click', () => {
            const d = new Date(currentTeamWeekStart);
            d.setDate(d.getDate() - 7);
            // Clamp on the week's END (Saturday), not its start: the week containing 1 Jan of MIN_YEAR starts
            // the previous December (Sun 31 Dec 2023 for Mon 1 Jan 2024), so a week-start check made 1–6 Jan
            // of MIN_YEAR unreachable.
            const end = new Date(d);
            end.setDate(end.getDate() + 6);
            if (end.getFullYear() < CONFIG.MIN_YEAR) return;
            currentTeamWeekStart = d;
            renderTeamView(currentTeamGrade);
            announceTeamWeek();
            /** @type {HTMLElement} */ (calendarDisplay.querySelector('#tvPrevWeek'))?.focus();
        });
        if (tvNext) tvNext.addEventListener('click', () => {
            const d = new Date(currentTeamWeekStart);
            d.setDate(d.getDate() + 7);
            if (d.getFullYear() > CONFIG.MAX_YEAR) return;
            currentTeamWeekStart = d;
            renderTeamView(currentTeamGrade);
            announceTeamWeek();
            /** @type {HTMLElement} */ (calendarDisplay.querySelector('#tvNextWeek'))?.focus();
        });
        // THE WEEK LABEL IS THE JUMP TRIGGER. Prev/Next move one week, so a week three months out was ~13
        // taps. The Calendar's MONTH+YEAR picker cannot answer this surface's question (a month names four or
        // five weeks; the grid shows one), so this follows ADMIN's week jump: the app's own calendar
        // (date-picker.js), on a label reading "8–14 Sep 2026", a hidden `<input type="date">` holding the value.
        // `min`/`max` are set HERE, not in the markup, because they are the SAME bound Prev/Next enforce — a
        // picker offering a week the arrows refuse would be the app disagreeing with itself. They are read at
        // open time (openDatePicker), so setting them on every render keeps them true.
        const tvJump = /** @type {HTMLElement|null} */ (calendarDisplay.querySelector('#tvWeekJump'));
        const tvDate = /** @type {HTMLInputElement|null} */ (calendarDisplay.querySelector('#tvWeekDate'));
        if (tvJump && tvDate) {
            tvDate.value = formatISO(currentTeamWeekStart);
            tvDate.min   = `${CONFIG.MIN_YEAR}-01-01`;
            tvDate.max   = `${CONFIG.MAX_YEAR}-12-31`;
            // LAZY, for two reasons. `date-picker.js` reaches `overlay.js`, which touches `window` at module
            // scope, so a static import would make this module unloadable in Node — and
            // `hidden-member-visibility.test.mjs` EXECUTES the real grid because this graph has no such
            // dependency. It also keeps the picker off the Calendar's boot path (`nav-guide-search.js`'s argument).
            tvJump.addEventListener('click', async () => {
                // After a release has claimed the page, a failed load reloads onto it (lazyImport).
                try {
                    const { openDatePicker } = await lazyImport(() => import('./date-picker.js'));
                    openDatePicker(tvDate, { title: 'Jump to a week', week: true });   // Sunday-first, week banded — Team View's week is Sun–Sat, like Admin's
                } catch (err) { console.error('[TeamView] the week picker could not load', err); }
            });
            // `change` is what the picker dispatches once a day is picked. Parsed with `parseISODate` (local
            // NOON), never `new Date(str)`: UTC midnight lands on the previous day — and WEEK — anywhere behind UTC.
            tvDate.addEventListener('change', () => {
                if (!tvDate.value) return;
                const picked = getSunday(parseISODate(tvDate.value));
                if (picked.getTime() === currentTeamWeekStart.getTime()) return;
                currentTeamWeekStart = picked;
                renderTeamView(currentTeamGrade);
                announceTeamWeek();
                // The row is rebuilt by that render, so focus goes to the NEW node, not this one.
                /** @type {HTMLElement} */ (calendarDisplay.querySelector('#tvWeekJump'))?.focus();
            });
        }

        // Scroll hint — shown once per device, until the MEMBER first swipes the week sideways. Three scrolls
        // are not that swipe and must not retire it: the APP's own (putting the week back or bringing today
        // into view below — a pixel or two even on a Sunday, so the hint went within a frame, unread); a
        // scroll DOWN the names, which below 1024px happens inside this box (index.css); and the box CLAMPING
        // its scroll when a change of size leaves the app's place past its new end (a tablet turned round, a
        // window widened until the week fits). So a scroll that leaves the week where the app last put it is
        // none of them: `appLeft` is that place, re-read after each of the app's moves and after a clamp. A
        // ResizeObserver did not see the clamp in time (measured, Chromium), so the clamp is recognised here:
        // the app's place is past the box's end.
        const tableWrap = /** @type {HTMLElement|null} */ (calendarDisplay.querySelector('.team-table-wrap'));
        const scrollHint = /** @type {HTMLElement|null} */ (calendarDisplay.querySelector('.tv-scroll-hint'));
        let appLeft = tableWrap ? tableWrap.scrollLeft : 0;
        if (scrollHint && lsGet(TEAM_SCROLL_SEEN)) {
            /** @type {HTMLElement} */ (scrollHint).style.display = 'none';
        } else if (tableWrap && scrollHint) {
            const onScroll = () => {
                if (tableWrap.scrollLeft === appLeft) return;   // the app's own move, or down the names
                if (appLeft > tableWrap.scrollWidth - tableWrap.clientWidth + 1) {   // the place is gone: a clamp
                    appLeft = tableWrap.scrollLeft;
                    return;
                }
                tableWrap.removeEventListener('scroll', onScroll);
                /** @type {HTMLElement} */ (scrollHint).style.display = 'none';
                lsSet(TEAM_SCROLL_SEEN, '1');
            };
            tableWrap.addEventListener('scroll', onScroll, { passive: true });
        }
        // …and only while the week is wider than its box (see `watchHintFit`).
        watchHintFit(tableWrap, scrollHint);

        // Restore scroll: keep position on grade-tab/fetch re-render; scroll today into view on open/week-nav.
        if (place && tableWrap) {
            tableWrap.scrollTop = place.top;
            tableWrap.scrollLeft = place.left;
            appLeft = tableWrap.scrollLeft;          // read back: the box clamps and rounds what it is given
        } else if (todayIndex >= 0 && tableWrap) {
            _toToday = true;
            requestAnimationFrame(() => {
                if (!tableWrap.isConnected) return;   // redrawn since: that draw's own frame does this
                _toToday = false;
                const todayTh = tableWrap.querySelector('th.tv-today-col');
                const nameTh  = tableWrap.querySelector('th.tv-name-col');
                if (todayTh && nameTh) {
                    const wrapLeft  = tableWrap.getBoundingClientRect().left;
                    const cellLeft  = todayTh.getBoundingClientRect().left;
                    const nameWidth = nameTh.getBoundingClientRect().width;
                    // When today is late in the week this lands mid-column, so a sliver of the previous day
                    // shows beside the sticky names. Not snapped to the nearest column start: that
                    // pushes today itself off-screen, the point of this scroll. With a sticky
                    // first column a partial column somewhere is unavoidable; on the far side, away from
                    // today, is the better trade.
                    tableWrap.scrollLeft = cellLeft - wrapLeft - nameWidth;
                    // A table drawn with GAPS between its cells (the new design's border-spacing, under the names'
                    // paper) keeps that gap between the names and today, so today's own gold edge is never under
                    // the names (owner decision: the edge had been lifted above them, and then scrolled across
                    // the names). Measured once the names have stuck.
                    const cs = getComputedStyle(/** @type {Element} */ (tableWrap.querySelector('table') ?? tableWrap));
                    const gap = cs.borderCollapse === 'separate' ? parseFloat(cs.borderSpacing) || 0 : 0;
                    if (gap > 0) {
                        const under = nameTh.getBoundingClientRect().right + gap - todayTh.getBoundingClientRect().left;
                        if (under > 0) tableWrap.scrollLeft -= under;
                    }
                    appLeft = tableWrap.scrollLeft;
                }
            });
        }

        // Hide: the plain week grid, in place; focus to the week's label, the button being gone.
        calendarDisplay.querySelector('#tvOnWithHide')?.addEventListener('click', () => {
            _onWith = null;
            renderTeamView(currentTeamGrade, { skipFetch: true });
            /** @type {HTMLElement} */ (calendarDisplay.querySelector('#tvWeekJump'))?.focus();
        });
        // Just opened from the day panel: its heading takes focus, so a screen reader starts at the answer.
        if (_focusOnWith) {
            _focusOnWith = false;
            /** @type {HTMLElement|null} */ (calendarDisplay.querySelector('#tvOnWithTitle'))?.focus();
        }

        if (!skipFetch) {
            // The card's day before and day after through the SAME shared fetch: a Sunday's overnight
            // from Saturday can sit in last month, outside the week (CALENDAR_DATA.md 6 — no fetcher of its own).
            ensureTeamWeekCached([...weekDates, ...onWithCard.dates]);
        }
    }

    // ── FIRESTORE FETCH ───────────────────────────────────────────────────────

    /**
     * Ensure the shown week's overrides are cached through the SHARED month fetch (`ensureOverridesCached`),
     * never an independent per-week query (CALENDAR_DATA.md 6).
     * WHY: `reconcileRangeIntoCache` is AUTHORITATIVE for its range — it evicts any in-range key its snapshot
     * omits — so a per-week fetch was a second authoritative reconciler racing the initial 3-month fetch,
     * landing LATER with a staler snapshot from the not-yet-synced local cache and wiping the grid back to
     * the base roster. `ensureOverridesCached` is deduped by `fetchedMonths`, so a month the calendar fetch
     * owns is a no-op here and only a genuinely un-fetched month (a week outside the 3-month window) triggers
     * one authoritative fetch. A month that lands later repaints whichever surface is live (`onMonthRead`):
     * in Team View that is `refreshFromCache`, which redraws the CURRENT week/grade from cache, so a late
     * fetch can never render a stale week. A Sun–Sat week can straddle two months, so each distinct month is ensured.
     * @param {Date[]} weekDates  the 7 Sun–Sat dates of the shown week
     */
    function ensureTeamWeekCached(weekDates) {
        const seen = new Set();
        for (const d of weekDates) {
            // The SHARED key spelling: the same string names a month's knowledge state, so one format is the
            // only safe number of formats.
            const key = monthKey(d.getFullYear(), d.getMonth());
            if (seen.has(key)) continue;
            seen.add(key);
            ensureOverridesCached(d.getFullYear(), d.getMonth(), onMonthRead ?? refreshFromCache);
        }
    }

    /**
     * Re-render the grid from the ALREADY-populated shared cache, no re-fetch: called by the initial fetch's
     * success path when team view is active, and by the coordinator's repaint when a month the week needed
     * lands. `skipFetch` avoids a redundant query or a fetch↔render loop. Focus is captured and restored:
     * this async repaint can land right after a keyboard navigation restored focus, and would drop it to <body>.
     */
    function refreshFromCache() {
        if (!teamViewMode) return;
        // A week the date moved the grid to may need a month nobody has read yet: render it WITH the
        // fetch, once (deduped by month, so a held month costs nothing), rather than wait for a press.
        const moved = _weekMoved;
        _weekMoved = false;
        redrawInPlace({ skipFetch: !moved, keepPlace: !moved });
    }

    /**
     * A redraw nobody pressed for (a read landing, the re-check, the return to the app): the week keeps its place and the
     * control in use keeps the keyboard. The 📍 line can go with the date, and then › has it. @param {{ skipFetch?: boolean, keepPlace?: boolean }} opts
     */
    function redrawInPlace(opts) {
        const id = focusedControlId();
        renderTeamView(currentTeamGrade, opts);
        if (id) (document.getElementById(id) ?? document.getElementById('tvNextWeek'))?.focus({ preventScroll: true });
    }

    /** The id of the Team View control holding focus — a render rebuilds every one of them, so the
     *  caller hands focus to the new node by it — or null when focus is elsewhere. */
    function focusedControlId() {
        const active = document.activeElement;
        return active instanceof HTMLElement && document.getElementById('calendarDisplay')?.contains(active) ? active.id || null : null;
    }

    /**
     * Re-render AND re-read the shown week, for the page coming back into view after `releaseStaleMonths`
     * (invariant 18): `refreshFromCache` does not fetch, so a station PC left on Team View showed hours-old
     * leave as current. Rendering without `skipFetch` routes the week through `ensureTeamWeekCached`, which
     * re-reads the released months and repaints as each lands.
     */
    function refetchShownWeek() {
        if (!teamViewMode) return;
        redrawInPlace({ keepPlace: true });
    }

    // ── TOGGLE / CHROME ───────────────────────────────────────────────────────

    /** Toggles between personal calendar and team week view. */
    function toggleTeamView() {
        teamViewMode = !teamViewMode;
        lsSet(TEAM_VIEW, teamViewMode ? '1' : '');

        applyTeamViewChrome(teamViewMode);

        if (teamViewMode) {
            _pushOverlayState(toggleTeamView); // Back returns to calendar
            // The month the reader is ON, not the month the clock is on — see `weekStartForMonth`.
            currentTeamWeekStart = weekStartForMonth(getDisplayedMonth?.(), new Date());
            renderTeamView(openingGrade());
        } else {
            _onWith = null;                       // the card is Team View's, and goes with it
            _clearOverlayHistory(toggleTeamView); // Remove THIS overlay's pushed entry when exiting via button
            watchHintFit(null, null);             // the week's box is about to go: stop watching it
            renderCalendar();
        }
    }

    // ── ARIA / ACCESSIBILITY ──────────────────────────────────────────────────

    /** Announces the current team week to screen readers via #ariaAnnouncer. */
    function announceTeamWeek() {
        const announcer = document.getElementById('ariaAnnouncer');
        if (!announcer) return;
        announcer.textContent = '';
        // "this week" is SPOKEN: the line under the date says it when a reader reaches it, and this
        // region is the only thing that fires ON A WEEK CHANGE — the date alone would drop the state at the one
        // moment it changes.
        const isCurrentWeek = !isAnotherWeek();
        requestAnimationFrame(() => {
            announcer.textContent = `Week of ${formatTeamWeekLabel(currentTeamWeekStart, MONTH_NAMES)}${isCurrentWeek ? ' — this week' : ''}`;
        });
    }

    // ── CONVENIENCE ───────────────────────────────────────────────────────────

    /** Restores team view on page load when the user was previously in it. */
    function restoreTeamView() {
        teamViewMode = true;
        applyTeamViewChrome(teamViewMode);
        // Push the same Back-handler the toggle path uses: a PWA relaunched into team view otherwise has no
        // history entry for hardware Back, so Back exits the app instead of returning to the month calendar.
        _pushOverlayState(toggleTeamView);
        renderTeamView(openingGrade());
    }

    /** Is the week on screen not the one we are in? */
    const isAnotherWeek = () => currentTeamWeekStart.getTime() !== getSunday(new Date()).getTime();

    /** THE LINE UNDER THE DATE, ON EVERY WEEK (owner, 21 Dec 2026): "This week", or "📍 Back to this week" — Admin's own
     *  words, in Admin's place, so the two read alike. Always there, so the grid never moves between weeks. (A gold pill
     *  over the bar stood in for it for a day, and covered the "Swipe table" hint.) */
    const nowLine = () => (isAnotherWeek()
        ? '<button type="button" class="back-now" id="tvBackToNow"><span aria-hidden="true">📍</span>Back to this week</button>'
        : '<span class="now-line">This week</span>');
    /** @param {ParentNode} display */
    const wireNowLine = (display) => display.querySelector('#tvBackToNow')?.addEventListener('click', jumpToCurrentWeek);

    /** Jumps to the current week — 📍 Back to this week, and the T key in team view. T is pressed with
     *  focus on Prev, Next, the week label or a tab, all rebuilt here, so focus is handed to the new node;
     *  📍 is not drawn on this week, so a press of it goes to Next. */
    function jumpToCurrentWeek() {
        const id = focusedControlId();
        currentTeamWeekStart = getSunday(new Date());
        renderTeamView(currentTeamGrade);
        announceTeamWeek();
        if (id) /** @type {HTMLElement|null} */ (document.getElementById(id) ?? document.getElementById('tvNextWeek'))?.focus();
    }

    /** The date turned, or the page is back after a long absence: move the week as the month moves
     *  (`weekAfterDateChange`). The repaint that follows is the coordinator's, through the scheduler.
     *  @param {{ was: Date, now: Date, away: boolean }} change */
    function followDate(change) {
        if (!teamViewMode) return;   // an open decides its own week (`weekStartForMonth`)
        const next = weekAfterDateChange(currentTeamWeekStart, change);
        if (next.getTime() === currentTeamWeekStart.getTime()) return;
        currentTeamWeekStart = next;
        _weekMoved = true;
    }

    /**
     * "Who’s on with me" from the day panel: Team View on `iso`'s week, with the "On with" card for `name`
     * above the grid. Entered as the Team button enters it — the same chrome and ONE history entry, so one
     * Back returns to the month — but on the DATE's week. The caller has waited for the panel's own Back to
     * land (`whenHistorySettled`), or this push would be the entry that Back took.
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
            _pushOverlayState(toggleTeamView); // Back returns to calendar, as from the Team button
            renderTeamView(openingGrade());
        } else {
            renderTeamView(currentTeamGrade);
        }
        announceTeamWeek();
    }

    // ── PUBLIC API ────────────────────────────────────────────────────────────

    return {
        toggleTeamView,
        isTeamViewMode:  () => teamViewMode,
        restoreTeamView,
        jumpToCurrentWeek,
        refreshFromCache,
        refetchShownWeek,
        followDate,
        showWhoIsOn,
        /** Is the grid on screen on a week other than this one? Asked by the date watcher. */
        isOffThisWeek: () => teamViewMode && isAnotherWeek(),
        /** @returns {boolean} did the last team render draw SHIFT DATA, rather than the withheld
         *  "checking"/"couldn't check" panel? False before the first render. */
        isGridShown: () => teamViewMode && _lastRenderDisplay !== 'loading' && _lastRenderDisplay !== 'unavailable',
    };
}

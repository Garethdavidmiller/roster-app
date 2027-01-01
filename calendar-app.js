// @ts-check
/**
 * calendar-app.js — Calendar UI for index.html.
 *
 * Owns: the page's wiring — month navigation, `renderCalendar`, WHEN the first-run prompt and the stale-member banner
 *   show, the access bootstrap that starts the workspace, and the order the page starts in.
 * Does NOT own: rendering, and what a month shows (calendar-renderer.js → `monthOnScreen`), Team Week View
 *   (calendar-team-view.js), the override cache (calendar-overrides.js), member selection (calendar-member.js), swipe
 *   (calendar-swipe.js) and its hint (calendar-swipe-hint.js), shortcuts (calendar-keyboard.js), the month picker
 *   (calendar-month-jump.js), the buttons' boundary state, today's pulse, the month announcement and Admin's date
 *   (calendar-month-nav.js), the prompt's and banner's words (calendar-member-messages.js), About and Team help
 *   (calendar-about.js), the first grant's password step (calendar-first-grant.js), the member's own-roster copy
 *   (calendar-own-copy.js), sync chip + initial fetch (calendar-initial-fetch.js), the AL and day panels
 *   (calendar-al-lightbox.js), the notification strip (calendar-notif-prompt.js).
 */

import { enhanceSelect } from './select-sheet.js';
import { resolveMemberRoster } from './roster-data.js';
import { computeEaster } from './special-days.js';
import { printedNow, londonNow } from './date-format.js';
import { authReady, getLatestNewsletter, getLatestCircular } from './firebase-client.js';
import { checkLatest } from './doc-dates.js';
import { lsGet } from './ls.js';
import { getSession } from './session.js';
import { TEAM_VIEW } from './storage-keys.js';
import { initTeamView } from './calendar-team-view.js';
import { wireCalendarDrawer, rewireCalendarDrawer } from './calendar-drawer.js';
import { _pushOverlayState, _clearOverlayHistory, whenHistorySettled, createLightbox, confirmDialog, landOnPlace } from './overlay.js';
import { printOrExplain, explainNoPrint } from './print-guard.js';
import { initCalendarAbout, initTeamTips } from './calendar-about.js';
import { initCalendarNotices, readNoticeAgain } from './calendar-notices.js';
import { initNoticePhotoViewer } from './notice-photo-viewer.js';
import { registerServiceWorker, reloadWhileHidden } from './sw-register.js';
import { initErrorReporter } from './error-reporter.js';
import { recordUsage } from './usage-reporter.js';
import { recordPageLatency, markPageReady, markMilestone, markAwaitingInput } from './perf-reporter.js';
import { initHuddleViewer } from './calendar-huddle-viewer.js';
import { initDocViewer } from './calendar-doc-viewer.js';
import { rosterOverridesCache, ensureOverridesCached, getShiftTypesInMonth, firstLoadHolds, hasOverrideAccess, setOverrideAccessLostHandler, clearFetchedMonth, monthAnsweredAt } from './calendar-overrides.js';
import { monthKey, forget as forgetOverrideKnowledge, knowledgeOf, decideDisplay, showsRoster } from './calendar-data-state.js';
import { createLegend } from './calendar-legend.js';
import { initCalendarAccess, calendarAccessReady, calendarAuthReady, getAccessType, handleAccessLost } from './calendar-access.js';
import { personalActionsAllowed } from './calendar-access-core.js';
import { getCurrentMember, getSelectedMemberIndex, saveSelectedMember, populateTeamMemberDropdown, validateTeamMembers, takeStaleMemberName, isFirstRun, rebaseSelectionOnSignIn } from './calendar-member.js';
import { buildCalendarContainer, buildRenderErrorPanel, RENDER_FAILED_WORDS, setSnapshotSource, monthOnScreen, rovingCellFor } from './calendar-renderer.js';
import { clearSnapshot } from './calendar-snapshot.js';
import { createOwnCopy } from './calendar-own-copy.js';
import { initMonthJump } from './calendar-month-jump.js';
import { monthPageTitle, updateNavButtonState, pulseToday, announceMonthChange, adminDateFor, payMonthFor } from './calendar-month-nav.js';
import { showStaleMemberBanner, showFirstRunPrompt } from './calendar-member-messages.js';
import { initSwipeHint, dismissSwipeHint } from './calendar-swipe-hint.js';
import { createFirstGrant } from './calendar-first-grant.js';
import { getDisplayMonth, getDisplayYear, getLinkedDate, setDisplayMonth, setDisplayYear, changeDisplay, persistViewedMonth, rebaseMonthOnSignIn, watchLocalDate } from './calendar-state.js';
import { initSwipeHandler, isSwipeCooldown, isSwipeGestureActive, abandonPendingGesture } from './calendar-swipe.js';
import { createRedrawScheduler } from './calendar-redraw.js';
import { initCalendarLightboxes } from './calendar-al-lightbox.js';
import { initInitialFetch } from './calendar-initial-fetch.js';
import { initInstallPrompt } from './install-prompt.js';
import { initNotifPrompt } from './calendar-notif-prompt.js';
import { hasDocumentAccess, documentAccess } from './calendar-doc-access.js';
import { onCalendarAccess } from './calendar-access-state.js';
import { initCalendarTooltip, initCalendarKeyboard, initCalendarShortcuts } from './calendar-keyboard.js';

import { setStatus } from './status-text.js';
import { signOutAndLeave, reloadIfRestoredForSomeoneElse, rebaseRestoreGuard } from './page-session.js';
import './page-shell.js';   // starts itself: the menu, the pop-ups and the printed masthead, before the first month is drawn
import { initMonthHeads } from './calendar-month-head.js';
import { initTravelSheet } from './travel-sheet.js';
// ── THE CALENDAR ACCESS BOOTSTRAP ──
// There is NO anonymous sign-in here, and it must not come back "so telemetry keeps working": no rule accepts an
// anonymous token (AUTH_AND_SESSIONS.md 9). `calendarAccessReady` resolves only when this browser may SEE the roster.
// `_startCalendarWorkspace` is assigned in the init try-block and invoked once, from the grant at the module tail.
/** @type {(() => void)|null} */
let _startCalendarWorkspace = null;

/** How long the boot waits for the local override cache before painting anything: long enough for an IndexedDB read
 *  already started, too short to notice if it misses. */
const CACHE_FIRST_PAINT_MS = 90;

/**
 * Mark the page ready ONLY when a real roster grid is on screen: the first render is often "Checking this month…", a
 * withheld grid, most often on the SLOWEST loads. Safe to call after every render (the first `markPageReady` wins).
 */
function _markReadyIfGridShown() {
    try {
        // NOT BEFORE THE BOOT HAS CHOSEN ITS SURFACE: phase 1 can paint before `restoreTeamView()` has run, and a
        // team-view member would be timed against a Calendar grid they are about to leave.
        if (!redraw.reached('surface')) return;
        // ASK THE SURFACE THAT IS ON SCREEN: Team View gates on the WORST knowledge across the months its week spans.
        if (teamView.isTeamViewMode()) {
            if (teamView.isGridShown()) markPageReady();
            return;
        }
        // NOT `monthOnScreen`, deliberately: it counts the member's stored copy as `stale`, and this mark must time
        // the roster a read put on screen. The copy has its own milestone (`rosterSnapshot`, calendar-own-copy.js).
        const display = decideDisplay(knowledgeOf(monthKey(getDisplayYear(), getDisplayMonth())));
        if (showsRoster(display)) markPageReady();
    } catch { /* the metric must never be able to break the boot */ }
}


// Assigned from `initCalendarAbout(...)` below; the drawer's logo opens the same panel.
/** @type {any} */
let openAboutLightbox = null;

/** Fetched as the day panel offers it, since most visits never see it offered. */
const _periodSheetFile = () => import('./calendar-period-sheet.js');

// A day-cell click opens the day panel; the scheduler's `nameApplied` closes the AL lightbox on a change of member.
// NOT deferred behind Calendar access: this only attaches handlers. The AL read, in its `onOpen`, asks the access state
// first (CALENDAR_DATA.md 3) and REFUSES a cache-served answer (16). The tooltip and keyboard wiring below are the
// same: with `#calendarDisplay` empty they have nothing to act on.
const { openDayDetail, closeALLightbox } = initCalendarLightboxes({ navigateToPaycalc, isTeamView: () => teamView.isTeamViewMode(),
    openWhoIsOn: (who) => teamView.showWhoIsOn(who), openPeriod,
    warmPeriod: () => void _periodSheetFile().catch(() => {}) });   // a failure is said at the tap, which asks again


/**
 * "Your period in numbers" (the day panel, on a pay-marked day). The day panel offers it only on the reader's own calendar, so
 * the member on screen is theirs.
 * @param {string} payday ISO
 */
function openPeriod(payday) {
    const member = getCurrentMember();
    if (!member) return;
    _periodSheetFile().then(m => m.openPeriodSheet({ payday, member, onMonthRead: _repaintAfterMonthRead })).catch(err => {
        console.error('[calendar] the period sheet:', err);
        void confirmDialog({ title: 'Couldn’t open that', message: 'Check your connection, then try again.', cancelLabel: null });
    });
}

// ── TEAM VIEW ──
const teamView = initTeamView({
    rosterOverridesCache,
    ensureOverridesCached,
    monthKey,
    clearFetchedMonth,
    getSelectedMemberIndex,
    isFirstRun,
    // The member signed in by name, never the picker's choice.
    ownName: () => (getAccessType() === 'named' ? getSession()?.name : null),
    renderCalendar,
    getDisplayedMonth: () => ({ month: getDisplayMonth(), year: getDisplayYear() }),
    openOn: getLinkedDate(),
    onMonthRead: _repaintAfterMonthRead,   // a read Team View starts may land after it has been left
    // Its entry waits for a Back still on its way, which would otherwise land beneath it: Team View would stand on the
    // page's own entry, and the next Month would leave the Calendar.
    _pushOverlayState: (/** @type {() => void} */ close) => whenHistorySettled(() => { if (teamView.isTeamViewMode()) _pushOverlayState(close); }),
    _clearOverlayHistory,
});

// ── THE MEMBER'S OWN ROSTER, SHOWN WHILE THE SIGN-IN CHECK RUNS (calendar-own-copy.js) ──
// Offered only on the member's OWN calendar, signed in by name, outside Team View. Its source is registered HERE, at
// module scope, so no render can run before the renderer can ask it.
const ownCopy = createOwnCopy({
    sessionName: () => getSession()?.name,
    accessType: getAccessType,
    isTeamViewMode: () => teamView.isTeamViewMode(),
    currentMemberName: () => /** @type {any} */ (getCurrentMember())?.name,
    cache: rosterOverridesCache,
    answeredAt: monthAnsweredAt,   // dated by its server answer, not by this render
    buildCalendarContainer,
    markMilestone,
});
setSnapshotSource(ownCopy.snapshotFor);

// ── WHEN THE PAGE MAY DRAW (calendar-redraw.js) ──
// Every BACKGROUND repaint goes through `redraw.repaint` and the name picker through `redraw.nameChanged`; a press the
// reader made (Prev, Next, 📍, a key, the month picker, Try again) calls `renderCalendar` itself. Its header says why.
const redraw = createRedrawScheduler({
    gestureLive: isSwipeGestureActive,
    teamViewOn: () => teamView.isTeamViewMode(),
    teamPressed: () => teamView.isPressed(),
    drawCalendar: renderCalendar,
    drawTeam: () => teamView.refreshFromCache(),
    // Read live, so a second pick made during the wait is the one saved.
    saveName: () => saveSelectedMember(parseInt(_teamMemberSelect.value, 10)),
    nameApplied: () => closeALLightbox?.(),   // its figures would be the previous name's
});


// ── MONTH NAVIGATION ──

// All buttons, keys and swipes change month here.
/** @param {any} delta */
function changeMonth(delta) {
    changeDisplay(delta);
    dismissSwipeHint();
}

// Held, not looked up again: on this month its heading has no place for it, so it is out of the page.
const _backToNow = document.getElementById('backToNow');
initMonthHeads({
    prev: document.getElementById('prevMonth'),
    next: document.getElementById('nextMonth'),
    name: /** @type {HTMLElement|null} */ (document.querySelector('#navRow .control-group--stacked')),
    back: _backToNow,
    // The arrows are out of the page for the moment the month is redrawn, so their boundary state is set again after.
    afterMove: updateNavButtonState,
});

// Shown once the Calendar is open, and retired for good by the first month navigation or after 6s.
initSwipeHint({ accessReady: calendarAccessReady, isFirstRun });


// THE ONE GATE FOR EVERY ROUTE TO THE CALCULATOR THAT NAMES A DAY: `personalActionsAllowed` (CALENDAR_DATA.md 14), so
// always call this helper.
/** @param {any} paydayStr */
function navigateToPaycalc(paydayStr) {
    if (!personalActionsAllowed({
        accessType:  getAccessType(),
        sessionName: getSession()?.name,
        shownMember: /** @type {any} */ (getCurrentMember())?.name,
    })) return;
    window.location.href = `./paycalc.html?payday=${paydayStr}`;
}



// ── THE MONTH LEGEND ── calendar-legend.js owns which keys apply, and argues why that belongs to the UPDATE, not a
// render.
const legend = createLegend({
    getCurrentMember,
    // The same records the grid is drawn from, the stored copy included: an 🏖️ day must not show with no AL key.
    getShiftTypesInMonth: (member, y, m) => getShiftTypesInMonth(member, y, m, monthOnScreen(member, y, m).snapshot),
    getDisplayYear,
    getDisplayMonth,
    computeEaster,
    resolveMemberRoster,
    // A loading month drawn from the stored copy IS a grid on screen, so it gets its key too.
    displayVerdict: () => monthOnScreen(getCurrentMember(), getDisplayYear(), getDisplayMonth()).display,
    isTeamViewMode: () => teamView.isTeamViewMode(),
    isFirstRun,
});
const updateLegend = () => legend.update();

/** The banner for a saved name the roster no longer holds, said to the signed-in member as "Your name".
 *  @param {string} staleName @param {string|null} fallbackName @param {boolean} [inTeamView] */
const _showStaleMemberBanner = (staleName, fallbackName, inTeamView = false) =>
    showStaleMemberBanner(staleName, fallbackName, inTeamView, getSession()?.name ?? null);

const START_FAILED_WORDS = `⚠ Couldn’t start the calendar. ${RENDER_FAILED_WORDS.body}`;
/** Say what went wrong at start-up, in the banner above the page. @param {string} words */
function sayInBanner(words) {
    const banner = document.getElementById('errorBanner');
    if (!banner) return;
    setStatus(banner, words);
    banner.classList.add('visible');
}

/** Withdraws the initial sync's failure chip; set once `initInitialFetch` runs. */
let _dismissSyncError = () => {};

/**
 * "Try again" from the withheld-grid panel. Forgets the month BEFORE re-fetching, so the wait state repaints at once;
 * `clearFetchedMonth` releases the claim and re-arms the one-shot failure repaint, so a second failure is reported.
 * @param {number} year
 * @param {number} month - 0-indexed
 */
function retryMonth(year, month) {
    _dismissSyncError();
    const key = monthKey(year, month);
    clearFetchedMonth(key);
    forgetOverrideKnowledge(key);
    // Calendar only: Team View has its own `#tvRetry`.
    renderCalendar();
}

// Used for all non-swipe navigation.
function renderCalendar() {
    try {
        // Every draw replaces #calendarDisplay, where a finger resting on the grid has the months either side parked.
        // Let the gesture go first, or the finger could slide them in a second time (abandonPendingGesture).
        abandonPendingGesture();
        // First run (nobody has chosen a roster, or a signed-in login with no roster row: `isFirstRun`): the
        // choose-a-name prompt, never the default member's roster. Guarded here, it covers EVERY render path. A prompt
        // has no key and no month: leaving Team View has just un-hidden the one, and left its week in the tab's title.
        if (isFirstRun()) { document.title = 'Calendar — Marylebone Roster'; updateLegend(); showFirstRunPrompt(); return; }
        const member = getCurrentMember();

        // A previously selected member removed from the roster: a one-time notice.
        const stale = takeStaleMemberName();
        if (stale) _showStaleMemberBanner(stale, (/** @type {any} */ (member)).name);

        // Whose, and which month, BEFORE anything that reads the row: one that cannot be drawn left the last person's name on the tab and the printout.
        document.querySelector('.header')?.setAttribute('data-member-name', (/** @type {any} */ (member)).name);
        document.title = monthPageTitle();
        updateLegend();

        const calendarDisplay = document.getElementById('calendarDisplay');
        if (!calendarDisplay) throw new Error('Calendar display element not found');

        // A member coming straight back finds this month (kept half an hour: calendar-state.js)
        persistViewedMonth();

        const held = firstLoadHolds(getDisplayYear(), getDisplayMonth());
        const calendarContainer = buildCalendarContainer(getDisplayMonth(), getDisplayYear(), {
            onDayDetail: /** @param {any} cell */ (cell) => openDayDetail?.(cell),
            // No button on a month the first load holds: the header's sync chip is that read's retry, and this render
            // starts no read, so a Try again would leave "Checking" with nothing behind it.
            onRetryMonth: held ? undefined : retryMonth,
            checking: held,   // or it would say "couldn't check", which is false
        });
        // Preserve keyboard focus across the re-render: wiping #calendarDisplay drops focus to <body>, where the arrows
        // become MONTH jumps instead of day steps. preventScroll, so a background re-render can't yank the viewport.
        // A render with no day cells leaves the focus OWED for the grid that follows (`focusWanted` / `focusSettled`).
        // A BACKGROUND repaint refocuses the same DAY; a press takes the new grid's anchor.
        const _active = document.activeElement;
        const _onCell = _active instanceof HTMLElement && _active.classList.contains('calendar-day');
        const _wantsFocus = redraw.focusWanted({
            onCell: _onCell,
            nowhere: !_active || _active === document.body,
            day: _onCell ? (/** @type {HTMLElement} */ (_active).dataset.detailDay ?? null) : null,
        });
        // A keyboard on the month's name or a Try again goes to the new name, not to the top of the page.
        const _onName = !!_active?.matches?.('#calendarDisplay :is(.month-year, .calendar-pending-retry, .calendar-stale-retry)');
        calendarDisplay.innerHTML = '';
        calendarDisplay.appendChild(calendarContainer);
        if (_onName) /** @type {HTMLElement|null} */ (calendarContainer.querySelector('.month-year'))?.focus({ preventScroll: true });
        const _anchor = _wantsFocus ? rovingCellFor(calendarContainer, redraw.focusDay()) : null;
        _anchor?.focus({ preventScroll: true });
        redraw.focusSettled(_wantsFocus, !!_anchor);

        updateNavButtonState();
        ownCopy.save();

        // A no-op if the month is fetched, else a background fetch and re-render. Skipped for a month the first load
        // holds: its answer draws it.
        if (!held) ensureOverridesCached(getDisplayYear(), getDisplayMonth(), _repaintAfterMonthRead);

    } catch (error) {
        console.error('[calendar] Error rendering calendar:', error);
        const calendarDisplay = document.getElementById('calendarDisplay');
        if (calendarDisplay) {
            // WITH A MONTH HEADING, so the real ‹ › and name picker go back into the page (calendar-month-head.js):
            // without one they stay out of it for the rest of the visit. The bare panel is the last fallback.
            let panel;
            try { panel = buildRenderErrorPanel(getDisplayMonth(), getDisplayYear()); } catch (err) {
                console.error('[calendar] the error panel\'s heading:', err);
                panel = document.createElement('div');
                panel.className = 'calendar-error';
                panel.setAttribute('role', 'alert');
                panel.innerHTML = `<h2><span aria-hidden="true">⚠️</span> ${RENDER_FAILED_WORDS.heading}</h2><p>${RENDER_FAILED_WORDS.body}</p>`;
            }
            calendarDisplay.innerHTML = '';
            calendarDisplay.appendChild(panel);
        }
    }
}


// ── EVENT LISTENERS ──

// The one callback for a month read that lands later. ONE identity, because `ensureOverridesCached` keeps its waiters
// by identity, so several waits on a month repaint once. Unguarded by member on purpose: the read is everyone's, Team
// View's included.
function _repaintAfterMonthRead() { redraw.repaint('month-read'); }

// The first load's callback: the same repaint, and then the "usable" timing.
function _repaintAfterFirstLoad() { redraw.repaint('first-load'); _markReadyIfGridShown(); }

const _teamMemberSelect = /** @type {HTMLSelectElement} */ (document.getElementById('teamMemberSelect'));
// The app's OWN sheet, not the OS dropdown; the select stays the value holder.
enhanceSelect(_teamMemberSelect, { title: 'Whose roster are you reading?', placeholder: 'Choose your name', things: ['person', 'people'], searchLabel: 'Search names', createLightbox });
// `?.`: at MODULE SCOPE, before the init try/catch, so a throw here would leave the splash up. The change applies now
// or, mid-swipe, once the gesture ends — never dropped, or the picker would name one member over another's roster.
_teamMemberSelect?.addEventListener('change', () => { redraw.nameChanged(); });


document.getElementById('prevMonth')?.addEventListener('click', (e) => {
    if (isSwipeCooldown()) return;
    // renderCalendar() keeps the first-run prompt up, so changeMonth() would silently drift the hidden month.
    if (isFirstRun()) return;
    // aria-disabled at the boundary is a true no-op, for assistive tech and PageUp via .click().
    if (/** @type {Element} */ (e.currentTarget).getAttribute('aria-disabled') === 'true') return;
    changeMonth(-1);
    renderCalendar();
    announceMonthChange();
});



/**
 * Show this month, pulse today's cell and announce it: 📍 Back to this month, and the T key. The caller has already
 * refused a swipe in progress, Team View and the first-run prompt.
 */
function goToToday() {
    const now = londonNow();
    setDisplayMonth(now.getMonth());
    setDisplayYear(now.getFullYear());
    renderCalendar();
    pulseToday();
    announceMonthChange();
}

_backToNow?.addEventListener('click', () => { if (!isSwipeCooldown()) goToToday(); });
initTravelSheet({ ready: calendarAuthReady });   // its use counts wait for the session

document.getElementById('nextMonth')?.addEventListener('click', (e) => {
    if (isSwipeCooldown()) return;
    if (isFirstRun()) return;
    if (/** @type {Element} */ (e.currentTarget).getAttribute('aria-disabled') === 'true') return;
    changeMonth(1);
    renderCalendar();
    announceMonthChange();
});

// Pay button — opens the calculator on the payslip PAID in the month on screen (Team View's week has one too: `payMonthFor`), or, in the current month once its
// payday has been paid, the next one (`periodPaidInMonth`, paycalc-periods.js). DELIBERATELY NOT `navigateToPaycalc`,
// nor gated by `personalActionsAllowed`: it names no member and no day, and paycalc opens on the reader's OWN data or
// its own sign-in.
document.getElementById('payBtn')?.addEventListener('click', () => {
    window.location.href = `./paycalc.html?month=${payMonthFor(getDisplayYear(), getDisplayMonth(), londonNow(), teamView.weekShown())}`;
});


// Every "today" here is read at render time, so re-render when the date turns; Team View's week moves first.
// (No pay-period strip under the controls — owner decision; payday stays on the 💷/✂️ markers and the day panel.)
watchLocalDate((change) => {
    teamView.followDate(change);
    if (hasOverrideAccess()) redraw.repaint('date-turned');
}, { offToday: () => teamView.isOffThisWeek() });

document.getElementById('adminBtn')?.addEventListener('click', () => {
    location.href = `admin.html?date=${adminDateFor(getDisplayYear(), getDisplayMonth(), londonNow(), teamView.weekShown())}`;
});

document.getElementById('teamViewBtn')?.addEventListener('click', teamView.toggleTeamView);

initTeamTips();

// Modules are deferred: the DOM is parsed, so no DOMContentLoaded wrapper.
try {
    // ── THE CALENDAR WORKSPACE — deferred until access is granted ──
    // Everything that puts ROSTER DATA on screen lives here, and until the first grant it is ABSENT, not hidden (hidden
    // data stays in the DOM for a screen reader, devtools or a missing CSS rule). A re-lock cannot un-build it, so it
    // hides the workspace and EMPTIES the grid (the listeners at the foot).
    // This is a call-ORDER property a future edit could break silently; the SECOND gate, calendar-overrides.js (THE
    // ACCESS GATE), refuses reads at source. Keep both.
    // OUTSIDE on purpose: the header, drawer, guides, About, the splash dismissal, and the document viewers, which read
    // only with the grant (CALENDAR_DATA.md 15).
    _startCalendarWorkspace = async function startCalendarWorkspace() {
        // validateRosterPatterns() already ran as roster-data.js loaded.
        const allErrors = validateTeamMembers();
        if (allErrors.length > 0) {
            console.error('⚠️ ROSTER DATA VALIDATION ERRORS:');
            allErrors.forEach(error => console.error('  - ' + error));
            sayInBanner('⚠ Some roster details couldn’t load — please tell the admin.');
        }

        populateTeamMemberDropdown();
        updateLegend();

        // Before branching on view mode, so team-view users see it too. takeStaleMemberName() is one-shot.
        const staleAtLoad = takeStaleMemberName();
        // The Team View flag is read here because the picker will be hidden. A first run shows nobody, so names nobody.
        if (staleAtLoad) _showStaleMemberBanner(staleAtLoad, isFirstRun() ? null : (/** @type {any} */ (getCurrentMember())).name, lsGet(TEAM_VIEW) === '1');

        // BEFORE the first render: it holds and pre-claims the window's months, or the first render's
        // ensureOverridesCached would fire a COMPETING fetch on every launch.
        const _initialFetch = initInitialFetch({
            isTeamViewMode: () => teamView.isTeamViewMode(),
            draw: _repaintAfterFirstLoad,   // the scheduler asks which surface is on screen, and waits for a swipe
            refetchTeamView: () => teamView.refetchShownWeek(),   // stale months released: re-READ, not repaint
            // BACKGROUND repaints, not the first load's callback, which also times the ready metric.
            repaint: _repaintAfterMonthRead,
            // Phase 2 (the server read) waits for this; phase 1 (the local cache) does not (AUTH_AND_SESSIONS.md → "The
            // two-phase load (E1)"). Already resolved here, but the retry path re-reads it.
            authReady: calendarAccessReady,
            // A read refused because ACCESS has gone reopens the sign-in card instead of looping on the chip's retry.
            onAccessLost: handleAccessLost,
        });
        _dismissSyncError = _initialFetch.dismissSyncError;

        // LET THE LOCAL CACHE WIN THE FIRST PAINT. Phase 1 reads IndexedDB in a few milliseconds on a returning device,
        // and a render fired beside it would flash "Checking this month…". Bounded: a cache MISS resolves false at
        // once, and a slow read falls through at the deadline.
        const _cachePainted = await Promise.race([
            _initialFetch.cacheSettled,
            new Promise(r => setTimeout(r, CACHE_FIRST_PAINT_MS)),
        ]);

        // Restore team view if the user was in it before the refresh.
        if (lsGet(TEAM_VIEW) === '1') {
            teamView.restoreTeamView();
        } else if (_cachePainted !== true) {
            // SKIPPED when phase 1 already painted. Phase 1 always paints the CALENDAR, so only this case can skip.
            renderCalendar();
        }

        redraw.reach('surface');
        _markReadyIfGridShown();
        landOnPlace();   // `#team`, `#leave`: the menu's search, from another page

        initSwipeHandler({
            isTeamViewMode: () => teamView.isTeamViewMode(),
            changeMonth,
            // Deferred: a background fetch can land during a NEW gesture, or after Team View has opened.
            renderCalendar: _repaintAfterMonthRead,
            updateLegend,
            updateNavButtonState,
            openDayDetail: (cell) => openDayDetail?.(/** @type {HTMLElement} */ (cell)),
            onRetryMonth: retryMonth,
            announceMonthChange,
        });
    };

    // The splash comes down either way: OUTSIDE the workspace function DELIBERATELY, or a locked Calendar would sit
    // behind it for ever, its sign-in card never seen. It goes AT ONCE, a frame after the first render.
    const splash = document.getElementById('splash');
    if (splash) requestAnimationFrame(() => splash.remove());

    openAboutLightbox = initCalendarAbout({
        isTeamViewMode: () => teamView.isTeamViewMode(),
        sessionName: () => getSession()?.name,
        accessType: getAccessType,
        isFirstRun,
        currentMemberName: () => /** @type {any} */ (getCurrentMember())?.name,
    });

    initMonthJump({ renderCalendar, announceMonthChange, getAccessType });

    // The arrows PRESS Prev/Next and T is `goToToday`, so a key and a press are one path. Registered before
    // `initCalendarKeyboard` at the module tail.
    initCalendarShortcuts({
        getAccessType,
        isTeamViewMode: () => teamView.isTeamViewMode(),
        isFirstRun,
        jumpToCurrentWeek: () => teamView.jumpToCurrentWeek(),
        goToToday,
        print: () => printOrExplain({ explain: () => explainNoPrint(confirmDialog) }),
    });

} catch (error) {
    console.error('[calendar] Initialisation error:', error);
    // An error banner is more useful than an infinite loading screen
    document.getElementById('splash')?.remove();
    sayInBanner(START_FAILED_WORDS);
}


// KEPT CURRENT, never only at `beforeprint`: iOS Safari sends none for AirPrint, and this page is left open for days, so a month pinned up said it was printed
// when the page was opened (1 Jan 2027). Coming back to it, or touching it, dates it again, as every guide does (guide-print.js).
function stampPrintDate() {
    const header = document.querySelector('.header');
    if (!header) return;
    header.setAttribute('data-print-date', printedNow());   // the shared stamp, never a locale string: every sheet spells a day alike
    // First run: no default member on the print header (this also runs on `beforeprint`). A LOCKED page keeps the
    // attribute and prints no name: the masthead reads it only on an unlocked page (print-masthead.js, printDocument).
    if (isFirstRun()) { header.removeAttribute('data-member-name'); return; }
    header.setAttribute('data-member-name', (/** @type {any} */ (getCurrentMember())).name);
}
stampPrintDate();
window.addEventListener('beforeprint', stampPrintDate);
document.addEventListener('visibilitychange', stampPrintDate);
document.addEventListener('pointerdown', stampPrintDate, { passive: true });

// The delay lets an in-flight render finish, and the reload asks AGAIN whether anyone is looking when it fires.
registerServiceWorker({
    beforeReload: () => setTimeout(() => reloadWhileHidden(), 500),
    bfcache: true,
    // The only page where an update can interrupt PURE READING with nothing to save: hold the reload until the member
    // looks away (sw-register.js says why the pages with confirm dialogs do not get it).
    deferWhileVisible: true,
});

// ── HUDDLE VIEWER ──
// `authReady` (persistence configured) is what the READ needs; `documentAccess` is what PERMITS it (owner decision: the
// Huddle, Circular and Newsletter are behind a sign-in). Separate on purpose: a promise awaited with a bound, and a
// GATE the viewers consult and subscribe to (calendar-doc-access.js).
// `accessDecided` — a cold deep link waits for it before it says "Sign in to read …". It settles at the first ANSWER:
// the grant or a refusal (`onRefused`, below), and NEVER at no answer, when a held tap waits for the connection to
// return (CALENDAR_DATA.md 11). The access module's waits are bounded, so the viewers keep no limit of their own.
/** @type {() => void} */ let _answeredNo = () => {};
const accessDecided = Promise.race([calendarAccessReady, new Promise(r => { _answeredNo = () => r(undefined); })]);
initHuddleViewer({ authReady, accessDecided, docAccess: documentAccess });

// ── CIRCULAR / NEWSLETTER VIEWER ──
initDocViewer({ authReady, docAccess: documentAccess, accessDecided });




// The one-off notification strip and the silent renewal, named sessions only (its header argues the rules).
initNotifPrompt({ authReady: calendarAuthReady, getAccessType });

// AFTER the notification prompt: this strip hides that one when it shows, because on iOS notifications are impossible
// until the app is installed.
initInstallPrompt({ accessReady: calendarAuthReady, getAccessType });

initCalendarTooltip();
initCalendarKeyboard({ openDayDetail });
// These WRITE to Firestore (AUTH_AND_SESSIONS.md 13), so they wait for `calendarAuthReady`, the write gate, not
// `calendarAccessReady`. The cost: a sign-in that FAILS here never reaches the error log.
calendarAuthReady.finally(() => {
    initErrorReporter();
    // The signed-in SESSION name, NOT the selected member: keyed on the selection, a station PC left on the admin's row
    // would drop every staff open there.
    recordUsage('calendar', getSession()?.name || null);
    recordPageLatency('calendar', getSession()?.name || null);
});

// Back after a sign-out elsewhere must not put a member's roster on screen for whoever picks the device up next.
reloadIfRestoredForSomeoneElse();
// The menu, built for the session saved NOW.
wireCalendarDrawer({
    authReady: calendarAuthReady,
    onLogoClick: () => openAboutLightbox?.(),
    onSignOut: () => signOutAndLeave(),
    canReadDocuments: hasDocumentAccess,
    onReadNotice: readNoticeAgain,
});
// THE NEWSLETTER'S ☰ BUTTON FOLLOWS ITS LATEST ISSUE (newsletter-recency.js, owner decision). Asked once a load,
// through the gate a tap passes; every page's drawer then reads the answer this device keeps.
checkLatest('newsletter', { ready: calendarAuthReady, canRead: hasDocumentAccess, fetchLatest: getLatestNewsletter });
// …and the Circular's date for its row (doc-dates.js); the Huddle's comes from its own listener.
checkLatest('circular', { ready: calendarAuthReady, canRead: hasDocumentAccess, fetchLatest: getLatestCircular });

// ── Start the Calendar, or ask for a sign-in ──
// The LAST thing the module does, so a locked visitor still has the drawer, the guides and About. `onEveryGrant` runs
// before `onGranted`, which reaches the `workspace` stage, so the stage tells a boot from a re-grant.

const firstGrant = createFirstGrant({ accessType: getAccessType });

// ── ACCESS LOST, BY WHICHEVER ROUTE ──
// The first load (`onAccessLost`) and a month read (through calendar-overrides.js) both end in `handleAccessLost`,
// which shuts the one access state and THEN puts the card up. What must follow a loss listens for that write in the
// module that owns it; this file shuts no gate (calendar-access-state.js says why). Clearing the stored copy and the
// grid is this file's: the card hides them, but the page would still hold them. Wired before access is decided, so
// neither can be missing when a read is refused.
setOverrideAccessLostHandler(handleAccessLost);
onCalendarAccess(({ open }) => { if (!open) clearSnapshot(); });
onCalendarAccess(({ open }) => { if (!open) document.getElementById('calendarDisplay')?.replaceChildren(); });
// The name list and Team View's week picker too, or a name picked over the card is saved. Only as access is LOST: the sign-in card has a name list of its own.
onCalendarAccess(({ open, changed }) => {
    if (!open && changed) for (const x of document.querySelectorAll('.lb-overlay.visible:is(.picker-sheet-overlay, .dp-overlay) .lb-close')) /** @type {HTMLElement} */ (x).click();
});

initCalendarAccess({
    // Synchronous, so the member's own copy is on screen before the decision's first await.
    paintBeforeDecision: ownCopy.paintBeforeGrant,
    // The page is waiting on a person or the signal, not on itself: the speed sample stops there.
    onAwaitingInput: markAwaitingInput,
    // The answer is NO: the stored copy is deleted (owner decision: "a sign-in that fails" is the refusal). NO ANSWER
    // keeps it, under the no-connection card: a train with no signal is where it helps.
    onRefused: () => { clearSnapshot(); _answeredNo(); },
    // Granted WITHOUT a reload (calendar-access.js → `finishSignIn`): rebuild what this page built at load for whoever
    // was signed in then — the member SELECTION, the menu, and the Back guard. Everything else reads the session when
    // it runs, or is built by the grant.
    onSignedInInPlace: () => { rebaseSelectionOnSignIn(); rebaseMonthOnSignIn(); rewireCalendarDrawer(); rebaseRestoreGuard(); },
    // EVERY grant: what a re-lock takes from the PAGE comes back. The roster reads and documents are already reopened
    // by the grant itself (calendar-access.js → `grant`, THE ONE WRITE).
    onEveryGrant: () => {
        // A RE-grant repaints: `grant()` un-hides the workspace as the re-lock left it, and nothing else asks for a
        // render. Through the ordinary paths on purpose: the month claims are cleared (calendar-overrides.js → A GRANT
        // IS A FRESH START), so the month is re-fetched and narrated honestly. `restoreTeamView` is safe to re-enter.
        if (!redraw.reached('workspace')) return;
        if (teamView.isTeamViewMode()) teamView.restoreTeamView();
        else redraw.repaint('access-returned');
    },
    // ONCE: a second run would re-wire the swipe handler and re-launch the initial fetch.
    onGranted: () => {
        redraw.reach('workspace');
        firstGrant.onFirstGrant();
        // CAUGHT, because the start is async: with no catch, an empty workspace and nothing said. Rethrown on a fresh
        // task so the Error Log records it.
        Promise.resolve(_startCalendarWorkspace?.()).catch(err => {
            console.error('[Calendar] the workspace failed to start', err);
            sayInBanner(START_FAILED_WORDS);
            setTimeout(() => { throw err; }, 0);
        });
    },
}).catch((err) => {
    // A boot that threw is told to the viewers as a refusal. (A returned 'none' is NOT acted on here: it can also be no
    // answer, which keeps the stored copy and the held taps.)
    console.error('[Calendar] the access decision failed', err);
    _answeredNo();
});

// The one-time notices queue behind the forced set-password step.
initCalendarNotices({ after: firstGrant.passwordForceSettled });
initNoticePhotoViewer();

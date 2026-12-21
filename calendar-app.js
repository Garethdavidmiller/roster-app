// @ts-check
/**
 * calendar-app.js — Calendar UI for index.html.
 *
 * Owns: the page's wiring — month navigation (the Prev/Next buttons, the Back pill and `goToToday`, which
 *   the keys press), `renderCalendar` and WHEN the first-run prompt and the stale-member banner show,
 *   and the access bootstrap that starts the workspace.
 * Does NOT own: rendering, and what a month shows (calendar-renderer.js → `monthOnScreen`), Team Week
 *   View (calendar-team-view.js), override cache (calendar-overrides.js), member selection
 *   (calendar-member.js), swipe (calendar-swipe.js) and its one-time hint (calendar-swipe-hint.js), the
 *   keyboard shortcuts (calendar-keyboard.js), the month-jump picker (calendar-month-jump.js), the
 *   buttons' boundary state, today's pulse, the month announcement and Admin's date (calendar-month-nav.js),
 *   the prompt's and the banner's words (calendar-member-messages.js), the About and Team-help panels
 *   (calendar-about.js), the first grant's password step (calendar-first-grant.js), the member's own-roster
 *   copy — paint and save (calendar-own-copy.js), sync chip + initial fetch (calendar-initial-fetch.js), the
 *   AL and day-detail panels (calendar-al-lightbox.js), the notification strip (calendar-notif-prompt.js).
 * Edit here for: event wiring, and the order the page starts in.
 * Do not edit here for: pay maths, admin features, override entry.
 */

import { enhanceSelect } from './select-sheet.js';
import { MONTH_NAMES, computeEaster, resolveMemberRoster } from './roster-data.js';
import { formatClock, printedStamp } from './date-format.js';
import { authReady, getLatestNewsletter, getLatestCircular } from './firebase-client.js';
import { checkLatest } from './doc-dates.js';
import { lsGet } from './ls.js';
import { getSession } from './session.js';   // reconcileExpiredIdentity now runs inside calendar-access.js
import { TEAM_VIEW } from './storage-keys.js';
import { initTeamView } from './calendar-team-view.js';
import { wireCalendarDrawer, rewireCalendarDrawer } from './calendar-drawer.js';
import { _pushOverlayState, _clearOverlayHistory, createLightbox, confirmDialog } from './overlay.js';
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
import { rosterOverridesCache, ensureOverridesCached, getShiftTypesInMonth, _initialFetchInProgress, hasOverrideAccess, setOverrideAccessLostHandler, monthKey, clearFetchedMonth, monthAnsweredAt } from './calendar-overrides.js';
import { forget as forgetOverrideKnowledge, knowledgeOf, decideDisplay, showsRoster } from './calendar-data-state.js';
import { createLegend } from './calendar-legend.js';
import { initCalendarAccess, calendarAccessReady, calendarAuthReady, getAccessType, handleAccessLost } from './calendar-access.js';
import { personalActionsAllowed } from './calendar-access-core.js';
import { getCurrentMember, getSelectedMemberIndex, saveSelectedMember, populateTeamMemberDropdown, validateTeamMembers, takeStaleMemberName, isFirstRun, rebaseSelectionOnSignIn } from './calendar-member.js';
import { buildCalendarContainer, buildRenderErrorPanel, RENDER_FAILED_WORDS, setSnapshotSource, monthOnScreen, rovingCellFor } from './calendar-renderer.js';
import { clearSnapshot } from './calendar-snapshot.js';
import { createOwnCopy } from './calendar-own-copy.js';
import { initMonthJump } from './calendar-month-jump.js';
import { updateNavButtonState, pulseToday, announceMonthChange, adminDateFor } from './calendar-month-nav.js';
import { showStaleMemberBanner, showFirstRunPrompt } from './calendar-member-messages.js';
import { initSwipeHint, dismissSwipeHint } from './calendar-swipe-hint.js';
import { createFirstGrant } from './calendar-first-grant.js';
import { getDisplayMonth, getDisplayYear, setDisplayMonth, setDisplayYear, changeDisplay, persistViewedMonth, watchLocalDate } from './calendar-state.js';
import { initSwipeHandler, isSwipeCooldown, isSwipeGestureActive, abandonPendingGesture } from './calendar-swipe.js';
import { createRedrawScheduler } from './calendar-redraw.js';
import { initCalendarLightboxes } from './calendar-al-lightbox.js';
import { initInitialFetch } from './calendar-initial-fetch.js';
import { initInstallPrompt } from './install-prompt.js';
import { initNotifPrompt } from './calendar-notif-prompt.js';
import { hasDocumentAccess, documentAccess } from './calendar-doc-access.js';
import { onCalendarAccess } from './calendar-access-state.js';
import { applyTextScale } from './text-scale.js';
import { initCalendarTooltip, initCalendarKeyboard, initCalendarShortcuts } from './calendar-keyboard.js';

import { setStatus } from './status-text.js';
import { signOutAndLeave, reloadIfRestoredForSomeoneElse, rebaseRestoreGuard } from './page-session.js';
import { startSatinPage } from './satin-dress-cards.js';
import { initMonthHeads } from './calendar-month-head.js';
import { initBackPill, backPillState } from './calendar-back-pill.js';
import { initTravelSheet } from './travel-sheet.js';
// ── THE CALENDAR ACCESS BOOTSTRAP ───────────────────────────────────────────────────────────────
// There is NO anonymous sign-in here, and it must not come back "so telemetry keeps working": override reads
// need a real member `name` claim, so an anonymous token is accepted by no rule (AUTH_AND_SESSIONS.md 9).
// `calendarAccessReady` (calendar-access.js) resolves only when this browser may actually SEE the roster.
// `_startCalendarWorkspace` is assigned inside the init try-block below and invoked once, from the access
// callback at the module tail — a `let`, so the assignment sits with the code it initialises.
/** @type {(() => void)|null} */
let _startCalendarWorkspace = null;

/** How long the boot waits for the local override cache before painting anything: a chance for the
 *  cache to win, not a loading state — long enough for an IndexedDB read already started, too short to
 *  notice if it misses. */
const CACHE_FIRST_PAINT_MS = 90;

/**
 * Mark the page ready ONLY when a real roster grid is on screen. The first render is often "Checking this
 * month…", a withheld grid — most often on the SLOWEST loads. `render` and `stale` are real grids (current,
 * and labelled last-known); `loading` and `unavailable` are not.
 * Idempotent downstream (the first `markPageReady` wins), so safe to call after every render.
 */
function _markReadyIfGridShown() {
    try {
        // NOT BEFORE THE BOOT HAS CHOSEN ITS SURFACE. On a cache hit phase 1 paints BEFORE
        // `restoreTeamView()` has run, so `isTeamViewMode()` is still false and a team-view member would be
        // timed against a Calendar grid they are about to leave. The boot reaches `surface` the instant it has rendered.
        if (!redraw.reached('surface')) return;
        // ASK THE SURFACE THAT IS ON SCREEN. Team View gates on the WORST knowledge across the months its
        // week spans (often two), so the Calendar's display month would time the wrong thing. What COUNTS as
        // a roster is `showsRoster`, beside the states it reads.
        if (teamView.isTeamViewMode()) {
            if (teamView.isGridShown()) markPageReady();
            return;
        }
        // ASKED WITHOUT THE STORED COPY, deliberately — not `monthOnScreen` (calendar-renderer.js). A loading
        // month the member's own copy stands in for is drawn `stale`, but the copy has a milestone of its own
        // (`rosterSnapshot`, calendar-own-copy.js); counted here, the first mark would time the copy rather
        // than the roster a read put on screen.
        const display = decideDisplay(knowledgeOf(monthKey(getDisplayYear(), getDisplayMonth())));
        if (showsRoster(display)) markPageReady();
    } catch { /* the metric must never be able to break the boot */ }
}

// The version is APP_VERSION in roster-data.js (read by the About lightbox). No override here.

// Assigned from `initCalendarAbout(...)` below; lets the nav-panel drawer logo open the
// same About panel that the header logo opens on the calendar page.
/** @type {any} */
let openAboutLightbox = null;

// Returned by initCalendarLightboxes(): a day-cell click (any pointer) opens the day panel, and the redraw
// scheduler's `nameApplied` (below) closes the AL lightbox on a change of member (its figures would be the
// previous name's). Both are ready before the swipe init.
// NOT deferred behind Calendar access, and checked rather than assumed: this attaches handlers and fetches
// nothing. The AL lightbox reads in its `onOpen`, from `#alBtn` in the bar; that read asks the access state first
// (CALENDAR_DATA.md 3) and REFUSES an answer the offline cache gave (16). The same holds for
// `initCalendarTooltip`/`initCalendarKeyboard` below: with `#calendarDisplay` empty they have nothing to act
// on, so the stored copy painted in the lock slot is read, never used.
const { openDayDetail, closeALLightbox } = initCalendarLightboxes({ navigateToPaycalc, isTeamView: () => teamView.isTeamViewMode(),
    // The day panel's "Who’s on with me": Team Week View on that date's week, overlap card on top.
    openWhoIsOn: (who) => teamView.showWhoIsOn(who) });


// ── TEAM VIEW ──
const teamView = initTeamView({
    rosterOverridesCache,
    ensureOverridesCached,
    monthKey,
    clearFetchedMonth,
    getSelectedMemberIndex,
    isFirstRun,
    // Whose row is marked as the reader's own: the member signed in by name, never the picker's choice.
    ownName: () => (getAccessType() === 'named' ? getSession()?.name : null),
    renderCalendar,
    getDisplayedMonth: () => ({ month: getDisplayMonth(), year: getDisplayYear() }),
    onMonthRead: _repaintAfterMonthRead,   // a read Team View starts may land after it has been left
    _pushOverlayState,
    _clearOverlayHistory,
});

// ── THE MEMBER'S OWN ROSTER, SHOWN WHILE THE SIGN-IN CHECK RUNS (calendar-own-copy.js) ────────────
// Offered only on the member's OWN calendar, signed in by name, outside Team View (that module says when, and
// why it cannot be mistaken for the server's answer). Its source is registered HERE, at module scope, so no
// render can run before the renderer can ask it; the listeners that clear it on a lost grant are below (ACCESS LOST).
const ownCopy = createOwnCopy({
    sessionName: () => getSession()?.name,
    accessType: getAccessType,
    isTeamViewMode: () => teamView.isTeamViewMode(),
    currentMemberName: () => /** @type {any} */ (getCurrentMember())?.name,
    cache: rosterOverridesCache,
    monthKey,
    answeredAt: monthAnsweredAt,   // each kept month is dated by its server answer, not by this render
    buildCalendarContainer,
    markMilestone,
});
setSnapshotSource(ownCopy.snapshotFor);

// ── WHEN THE PAGE MAY DRAW (calendar-redraw.js) ──
// The start-up stage, the ONE wait for a swipe to finish and what the next draw owes: one scheduler (its
// header says why). Every BACKGROUND repaint goes through `redraw.repaint`, the name picker through
// `redraw.nameChanged`; a press the reader made (Prev, Next, the Back pill, a key, the month picker, Try again) calls
// `renderCalendar` itself.
const redraw = createRedrawScheduler({
    gestureLive: isSwipeGestureActive,
    teamViewOn: () => teamView.isTeamViewMode(),
    drawCalendar: renderCalendar,
    drawTeam: () => teamView.refreshFromCache(),
    // Read live, so a second pick made during the wait is the one saved.
    saveName: () => saveSelectedMember(parseInt(_teamMemberSelect.value, 10)),
    nameApplied: () => closeALLightbox?.(),   // its figures would be the previous name's
});


// ── MONTH NAVIGATION ──

// Central month navigation — all buttons, keyboard and swipe go through here.
// State change is pure (calendar-state.js); this wrapper adds the UI side-effect.
/** @param {any} delta */
function changeMonth(delta) {
    changeDisplay(delta);
    dismissSwipeHint();
}

// The phone's text scale, stamped on <html> before anything is laid out, so the action row can go
// compact where five buttons would otherwise wrap (text-scale.js has the reasoning and the numbers).
applyTextScale(document);

// THE NEW DESIGN IS THE CALENDAR'S OWN (docs/SATIN_ONLY_PLAN.md 2.11): index.html carries the body classes,
// the masthead and the bar; index-loading.css the rules; the render code the month's heading and each day's face. What
// still runs here is what the page decides as it lives: the real ‹ › and name picker in the month on screen
// (calendar-month-head.js), and what every page shares — the menu as a rail on a wide screen, Satin's paper, the shared
// pop-ups' marks — started by satin-dress-cards.js until Part 3. Both before the first month is drawn, and before the
// splash lifts (below), so nothing is drawn one way and redrawn another.
try { startSatinPage('calendar'); } catch (err) { console.error('[satin] could not start:', err); }
initMonthHeads({
    prev: document.getElementById('prevMonth'),
    next: document.getElementById('nextMonth'),
    name: /** @type {HTMLElement|null} */ (document.querySelector('#navRow .control-group--stacked')),
    // The page sets the arrows' first/last-month state in the step that redraws the month, while they are, for that
    // moment, out of the page; so it is set again once they are back.
    afterMove: updateNavButtonState,
});

// The one-time swipe hint on a touch screen (calendar-swipe-hint.js): shown once the Calendar is open, and
// retired for good by the first month navigation (`changeMonth`, above) or after 6s.
initSwipeHint({ accessReady: calendarAccessReady, isFirstRun });


// Navigate to the pay calculator for a given payday ISO date string — straight to ./paycalc.html, which signs
// in in place and keeps the query. Always call this helper; never duplicate the nav logic.
// THE ONE GATE FOR EVERY ROUTE TO THE CALCULATOR: `personalActionsAllowed` (calendar-access-core.js carries
// the argument; CALENDAR_DATA.md 14), so a route added later inherits it. Returns whether it went, so a
// refused Enter falls through to the day panel rather than become a dead key (calendar-keyboard.js).
/** @param {any} paydayStr @returns {boolean} */
function navigateToPaycalc(paydayStr) {
    if (!personalActionsAllowed({
        accessType:  getAccessType(),
        sessionName: getSession()?.name,
        shownMember: /** @type {any} */ (getCurrentMember())?.name,
    })) return false;
    window.location.href = `./paycalc.html?payday=${paydayStr}`;
    return true;
}


// The Prev/Next boundary state, today's pulse and the month announcement are calendar-month-nav.js's
// (`updateNavButtonState`, `pulseToday`, `announceMonthChange`), handed to the swipe and the month picker.

// ── THE MONTH LEGEND ────────────────────────────────────────────────────────────────────────────
// `calendar-legend.js` owns which keys apply and whether the legend applies at all, and argues why that
// answer belongs to the legend UPDATE, not to a render.
const legend = createLegend({
    getCurrentMember,
    // The month's keys come from the same records the grid is drawn from — the stored copy while the
    // month loads, as the renderer reads it (an 🏖️ day must not show with no AL key).
    getShiftTypesInMonth: (member, y, m) => getShiftTypesInMonth(member, y, m, monthOnScreen(member, y, m).snapshot),
    getDisplayYear,
    getDisplayMonth,
    computeEaster,
    resolveMemberRoster,
    // A loading month the member's stored copy is drawn for IS a grid on screen — the renderer draws
    // it `stale` — so it gets its key by the same rule.
    displayVerdict: () => monthOnScreen(getCurrentMember(), getDisplayYear(), getDisplayMonth()).display,
    isTeamViewMode: () => teamView.isTeamViewMode(),
    isFirstRun,
});
const updateLegend = () => legend.update();

// The stale-member banner and the first-run prompt are calendar-member-messages.js's; WHEN each shows is
// decided here (the pre-branch init block and `renderCalendar`).
/** The banner for a saved name the roster no longer holds, said to the signed-in member as "Your name".
 *  @param {string} staleName @param {string|null} fallbackName @param {boolean} [inTeamView] */
const _showStaleMemberBanner = (staleName, fallbackName, inTeamView = false) =>
    showStaleMemberBanner(staleName, fallbackName, inTeamView, getSession()?.name ?? null);

/** Withdraws the initial sync's failure chip; set once `initInitialFetch` runs. */
let _dismissSyncError = () => {};

/**
 * "Try again" from the withheld-grid panel, for a month whose overrides could not be read. Forgets the month
 * BEFORE re-fetching, so the wait state repaints at once and a press on a slow connection visibly does
 * something; `clearFetchedMonth` re-arms both the fetch (it releases the claim) and the one-shot failure
 * repaint, so a second failure is reported rather than swallowed.
 * @param {number} year
 * @param {number} month - 0-indexed
 */
function retryMonth(year, month) {
    _dismissSyncError();
    const key = monthKey(year, month);
    clearFetchedMonth(key);
    forgetOverrideKnowledge(key);
    // Calendar only: this button lives on the MONTH panel, which never renders in Team View — that
    // surface has its own `#tvRetry`, wired to the week's own months.
    renderCalendar();
}

// renderCalendar — used for all non-swipe navigation (buttons, keyboard, today).
// Sets data-member-name for print header then builds and inserts fresh container.
function renderCalendar() {
    try {
        // Every draw replaces #calendarDisplay, where a finger resting on the grid has the months either side parked. A
        // press reaches here with the cooldown clear, so the gesture has not yet become a swipe: it is let go first, its
        // panels with it, so the finger cannot then slide them in a second time (calendar-swipe.js → abandonPendingGesture).
        // A background draw never gets here under a finger (calendar-redraw.js).
        abandonPendingGesture();
        // First run (nobody has chosen a roster to show — a new visitor, or a signed-in login with no roster
        // row of its own: Other Staff, a hidden manager; `isFirstRun`): the choose-a-name prompt instead of
        // the default member's roster. Guarding renderCalendar itself covers EVERY render path (init, the initial fetch's
        // re-render, swipe), so the prompt is never overwritten. (H1)
        // The legend is asked too: leaving Team View has just un-hidden it, and a prompt has no key.
        if (isFirstRun()) { updateLegend(); showFirstRunPrompt(); return; }
        const member = getCurrentMember();

        // If the previously-selected member was removed from the roster, show a one-time notice.
        const stale = takeStaleMemberName();
        if (stale) _showStaleMemberBanner(stale, (/** @type {any} */ (member)).name);

        // Update legend for current member and month (Night, 🎄, 🐣 are conditional).
        // It also decides whether the legend is SHOWN at all — see updateLegend.
        updateLegend();

        // Set team member name on header for printing
        const headerElement = document.querySelector('.header');
        if (headerElement) headerElement.setAttribute('data-member-name', (/** @type {any} */ (member)).name);

        const calendarDisplay = document.getElementById('calendarDisplay');
        if (!calendarDisplay) throw new Error('Calendar display element not found');

        document.title = `${MONTH_NAMES[getDisplayMonth()]} ${getDisplayYear()} — Marylebone Roster`;

        // Persist so a member coming straight back finds this month (kept half an hour: calendar-state.js)
        persistViewedMonth();

        const calendarContainer = buildCalendarContainer(getDisplayMonth(), getDisplayYear(), {
            onDayDetail: /** @param {any} cell */ (cell) => openDayDetail?.(cell),
            // No button while the initial 3-month fetch runs: the header's sync chip is the retry for that
            // read, and this render starts no read until it settles, so a Try again would leave "Checking"
            // with nothing behind it.
            onRetryMonth: _initialFetchInProgress ? undefined : retryMonth,
            checking: _initialFetchInProgress,   // the first check is running: "couldn't check" would be false
        });
        // Preserve keyboard focus across the re-render: wiping #calendarDisplay drops focus to <body>, and
        // the shortcuts then treat arrows as MONTH jumps instead of day steps. Here, at the render choke
        // point, it covers both the PageUp/Down month change and the async re-render after it; preventScroll
        // so a background re-render can't yank the viewport.
        // A render with no day cells leaves the focus OWED for the grid that follows (calendar-redraw.js,
        // `focusWanted` / `focusSettled`). A BACKGROUND repaint of the same month refocuses the same DAY
        // (`data-detail-day`, `focusDay`, `rovingCellFor`); a press takes the new grid's anchor.
        const _active = document.activeElement;
        const _onCell = _active instanceof HTMLElement && _active.classList.contains('calendar-day');
        const _wantsFocus = redraw.focusWanted({
            onCell: _onCell,
            nowhere: !_active || _active === document.body,
            day: _onCell ? (/** @type {HTMLElement} */ (_active).dataset.detailDay ?? null) : null,
        });
        calendarDisplay.innerHTML = '';
        calendarDisplay.appendChild(calendarContainer);
        const _anchor = _wantsFocus ? rovingCellFor(calendarContainer, redraw.focusDay()) : null;
        _anchor?.focus({ preventScroll: true });
        redraw.focusSettled(_wantsFocus, !!_anchor);

        updateNavButtonState();
        ownCopy.save();

        // Ensure the displayed month's overrides are cached: a no-op if fetched, else a background fetch and
        // re-render (e.g. beyond the initial 3-month window). Skipped while the initial fetch is in flight —
        // a competing fetch could race it into a blank re-render mid-load.
        if (!_initialFetchInProgress) ensureOverridesCached(getDisplayYear(), getDisplayMonth(), _repaintAfterMonthRead);

    } catch (error) {
        console.error('[calendar] Error rendering calendar:', error);
        const calendarDisplay = document.getElementById('calendarDisplay');
        if (calendarDisplay) {
            // WITH A MONTH HEADING, so the real ‹ › and name picker go back into the page (calendar-month-head.js puts
            // them in the heading's slots): without one they are left out of it for the rest of the visit.
            // The bare panel is the fallback should the heading itself fail.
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

// The one callback for a month read that lands later — ONE identity, because `ensureOverridesCached` keeps
// its waiters by identity, so several waits on a month repaint once. Unguarded by member on purpose: the read
// is everyone's, Team View's included (a read it started still repaints the Calendar after it is left). A
// BACKGROUND repaint, so never under a swiping finger (calendar-redraw.js, rule 1).
function _repaintAfterMonthRead() { redraw.repaint('month-read'); }

// The first load's callback, on whichever surface is on screen: the same kind of repaint, and then
// the "usable" timing, which asks what is actually shown.
function _repaintAfterFirstLoad() { redraw.repaint('first-load'); _markReadyIfGridShown(); }

const _teamMemberSelect = /** @type {HTMLSelectElement} */ (document.getElementById('teamMemberSelect'));
// The member picker opens the app's OWN sheet rather than the OS dropdown (CLAUDE.md → "No native
// <select> POPUP"); the select stays the value holder, so the change handler below is unchanged.
enhanceSelect(_teamMemberSelect, { title: 'Whose roster are you reading?', placeholder: 'Choose your name', searchLabel: 'Search names', createLightbox });
// `?.`: attached at MODULE SCOPE, before the init try/catch, so a throw here (#teamMemberSelect renamed or
// absent) would blank-splash the app.
// The change applies now or, mid-swipe, once the whole gesture ends — never dropped (a dropped change left
// the picker showing one name over another's roster). In Team View the name is saved and the Calendar not
// drawn. calendar-redraw.js, rules 1 to 3.
_teamMemberSelect?.addEventListener('change', () => { redraw.nameChanged(); });


document.getElementById('prevMonth')?.addEventListener('click', (e) => {
    if (isSwipeCooldown()) return;
    // During first run renderCalendar() early-returns to keep the "choose your name" prompt up, so
    // changeMonth() would silently drift the hidden month. No-op the relative nav until a name is chosen.
    if (isFirstRun()) return;
    // aria-disabled is set at the boundary — honour it as a true no-op so AT users
    // (and PageUp via .click()) don't trigger a pointless re-render/announce.
    if (/** @type {Element} */ (e.currentTarget).getAttribute('aria-disabled') === 'true') return;
    changeMonth(-1);
    renderCalendar();
    announceMonthChange();
});



/**
 * Show this month, pulse today's cell and announce it: the Back pill's action, and the T key's
 * (calendar-keyboard.js → `initCalendarShortcuts`). Each caller has already refused a swipe in
 * progress, Team View (which has its own today) and the first-run prompt.
 */
function goToToday() {
    const now = new Date();
    setDisplayMonth(now.getMonth());
    setDisplayYear(now.getFullYear());
    renderCalendar();
    pulseToday();
    announceMonthChange();
}

// The way back to now: the gold pill above the bar, shown while the month or week on screen is not today's
// (calendar-back-pill.js says why it reads the screen rather than the presses). `backPillState` already refuses the
// first-run prompt; a swipe still settling is refused here, as every button on the page refuses it.
initBackPill({
    pill: document.getElementById('backPill'),
    watch: document.getElementById('calendarDisplay'),
    state: () => backPillState({ teamView: teamView.isTeamViewMode(), offThisWeek: teamView.isOffThisWeek(),
        firstRun: isFirstRun(), month: getDisplayMonth(), year: getDisplayYear(), now: new Date() }),
    press: (kind) => { if (isSwipeCooldown()) return; if (kind === 'week') teamView.jumpToCurrentWeek(); else goToToday(); },
    fallbackFocus: () => document.getElementById('tvNextWeek') ?? document.getElementById('nextMonth'),
});
initTravelSheet({ ready: calendarAuthReady });   // its counts wait for the session, as the drawer's do

document.getElementById('nextMonth')?.addEventListener('click', (e) => {
    if (isSwipeCooldown()) return;
    if (isFirstRun()) return;   // don't drift the hidden month behind the first-run prompt
    if (/** @type {Element} */ (e.currentTarget).getAttribute('aria-disabled') === 'true') return;
    changeMonth(1);
    renderCalendar();
    announceMonthChange();
});

// Pay button — opens the calculator on the payslip PAID in the month on screen (its 💷), or, in the current
// month once its payday has been paid, the next one (`periodPaidInMonth`, paycalc-periods.js), for anyone.
// DELIBERATELY NOT `navigateToPaycalc` and not gated by `personalActionsAllowed`, which guards the routes
// that name a DAY (CALENDAR_DATA.md 14): this names no member and no day, and paycalc opens on the reader's
// OWN data or its own sign-in. Tightening that helper does not reach this route.
document.getElementById('payBtn')?.addEventListener('click', () => {
    // paycalc shows its own in-place login for unsigned users — navigate there directly.
    const m = String(getDisplayMonth() + 1).padStart(2, '0');
    window.location.href = `./paycalc.html?month=${getDisplayYear()}-${m}`;
});

// lightboxPrintBtn is wired by the shared about-lightbox.js (calendar-about.js → initCalendarAbout, below).

// Every "today" here is read at render time, so re-render when the date turns (`watchLocalDate`); before the
// first grant the scheduler refuses (rule 4). Team View's week moves first, by the same rule
// (`weekAfterDateChange`).
// (No pay-period strip under the controls — owner decision; payday stays on the 💷/✂️ markers and the day
// panel's Pay estimate.)
watchLocalDate((change) => {
    teamView.followDate(change);
    if (hasOverrideAccess()) redraw.repaint('date-turned');
}, { offToday: () => teamView.isOffThisWeek() });

// Admin opens on today in today's month, else on the first of the month shown (`adminDateFor`).
document.getElementById('adminBtn')?.addEventListener('click', () => {
    location.href = `admin.html?date=${adminDateFor(getDisplayYear(), getDisplayMonth(), new Date())}`;
});

document.getElementById('teamViewBtn')?.addEventListener('click', teamView.toggleTeamView);

// Team Week View's ? opens the shared Tips panel, delegated because its button is redrawn (calendar-about.js).
initTeamTips();

// Modules are always deferred — the DOM is fully parsed before this code runs.
// No DOMContentLoaded wrapper needed; initialize directly.
try {
    // ── THE CALENDAR WORKSPACE — deferred until access is granted ────────────────────────────────
    // Everything that puts ROSTER DATA on screen lives here and runs only once `calendar-access.js` says this
    // browser may see it — the primary gate, and a structural one: until the first grant the member dropdown,
    // grid, Team View and override fetch are ABSENT, not hidden (hidden data stays in the DOM for a screen
    // reader, devtools or a missing CSS rule). A re-lock cannot un-build the workspace, so it hides it and
    // EMPTIES the grid (the listeners at the foot).
    // The SECOND gate is calendar-overrides.js (THE ACCESS GATE), refusing reads at source. Both exist
    // because they fail differently: this is a call-ORDER property a future edit could break silently; that
    // is a refusal it could not.
    // OUTSIDE: the header, the nav drawer, the About panel, the document viewers and the splash dismissal;
    // the guides are reachable without access on purpose. The viewers are wired here but read only with the
    // grant (calendar-doc-access.js, CALENDAR_DATA.md 15).
    _startCalendarWorkspace = async function startCalendarWorkspace() {
        // validateRosterPatterns() already ran at module load in roster-data.js.
        // Only run the team-member shape check here — it's unique to this file.
        const allErrors = validateTeamMembers();
        if (allErrors.length > 0) {
            console.error('⚠️ ROSTER DATA VALIDATION ERRORS:');
            allErrors.forEach(error => console.error('  - ' + error));
            const banner = document.getElementById('errorBanner');
            if (banner) {
                setStatus(banner, '⚠️ Some roster details couldn’t load — please tell the admin.');
                banner.classList.add('visible');
            }
        }

        populateTeamMemberDropdown();
        updateLegend();

        // Show stale-member banner before branching on view mode so team-view users also see it.
        // takeStaleMemberName() is one-shot; renderCalendar() calls it again safely (returns null).
        const staleAtLoad = takeStaleMemberName();
        // Team View is restored below from the same flag, so it is read here: the picker will be hidden.
        // A first run shows nobody — the prompt asks for a name instead (calendar-member.js) — so the line names nobody.
        if (staleAtLoad) _showStaleMemberBanner(staleAtLoad, isFirstRun() ? null : (/** @type {any} */ (getCurrentMember())).name, lsGet(TEAM_VIEW) === '1');

        // Start the initial 3-month fetch BEFORE the first render: it sets _initialFetchInProgress and
        // pre-claims the window's months, so the first render's ensureOverridesCached does not fire a
        // COMPETING fetch for the display month (a duplicate read on every launch).
        const _initialFetch = initInitialFetch({
            isTeamViewMode: () => teamView.isTeamViewMode(),
            // ONE callback for both surfaces; the scheduler asks which is on screen. The fetch can land
            // mid-swipe (an immediate render would freeze the carousel on the old month) or with Team View
            // active, which is repainted from the cache (initInitialFetch's JSDoc: the two-sided stand-down).
            renderCalendar: _repaintAfterFirstLoad,
            renderTeamView: _repaintAfterFirstLoad,
            refetchTeamView: () => teamView.refetchShownWeek(),   // stale months released: re-READ, not repaint
            // A return to the page, the ten-minute check and a Back restore are BACKGROUND repaints, not the
            // first load's: the first load's callback also times the ready metric.
            repaint: _repaintAfterMonthRead,
            // Phase 2 (the server read) waits for this; phase 1 (the local-cache paint) does not —
            // AUTH_AND_SESSIONS.md → "The two-phase load (E1)". Already resolved whenever this runs, but
            // still passed: the retry path re-reads it, and it keeps the gate legible.
            authReady: calendarAccessReady,
            // A read refused because ACCESS has gone reopens the sign-in card instead of looping on the sync
            // chip's retry. ONE call: it shuts the access state before the card goes up, so the local-cache
            // path is never open behind it (ACCESS LOST, below).
            onAccessLost: handleAccessLost,
        });
        _dismissSyncError = _initialFetch.dismissSyncError;

        // ── LET THE LOCAL CACHE WIN THE FIRST PAINT ──────────────────────────────────────────────
        // Phase 1 reads IndexedDB with no network and no session (Auth init still gates it), usually in a few
        // milliseconds on a returning device; a first render fired beside it painted "Checking this month…"
        // and then repainted with data milliseconds away.
        // Bounded and short: a cache MISS resolves false at once and a slow read falls through at the
        // deadline. The one place in the boot where waiting is the faster answer.
        const _cachePainted = await Promise.race([
            _initialFetch.cacheSettled,
            new Promise(r => setTimeout(r, CACHE_FIRST_PAINT_MS)),
        ]);

        // Restore team view if the user was in it before the refresh, else the personal calendar
        // (renderCalendar's own guard shows the first-run prompt). (H1)
        if (lsGet(TEAM_VIEW) === '1') {
            teamView.restoreTeamView();
        } else if (_cachePainted !== true) {
            // SKIPPED when phase 1 already painted, through this same path. Only the non-team case can skip:
            // phase 1 runs before `restoreTeamView`, so it always paints the CALENDAR.
            renderCalendar();
        }

        redraw.reach('surface');   // the ready metric may now time what is on screen
        _markReadyIfGridShown();

        // Swipe gesture handler — see calendar-swipe.js for full implementation.
        initSwipeHandler({
            isTeamViewMode: () => teamView.isTeamViewMode(),
            changeMonth,
            // Deferred: this dep only fires from restoreIncoming's background fetch callback,
            // which can resolve during a NEW gesture — or after Team View has opened.
            renderCalendar: _repaintAfterMonthRead,
            updateLegend,
            updateNavButtonState,
            openDayDetail: (cell) => openDayDetail?.(/** @type {HTMLElement} */ (cell)),
            onRetryMonth: retryMonth,
            announceMonthChange,
        });
    };

    // ── The splash comes down either way ────────────────────────────────────────────────────────
    // Outside the workspace function DELIBERATELY: a locked Calendar would otherwise sit behind the splash
    // for ever, its sign-in card never seen. (splash-watchdog.js is the backstop for the module graph
    // failing, not for this.) It goes AT ONCE, a frame after the first render (index.css's splash block says
    // why there is no fade). Nothing waits for a design now: the page draws in Satin from its first frame (2.11).
    const splash = document.getElementById('splash');
    if (splash) requestAnimationFrame(() => splash.remove());

    // ── ICON LIGHTBOX / ABOUT PANEL ── calendar-about.js: the shared about-lightbox.js, with content that swaps
    // with the team-view mode. Its open is kept so the nav-panel drawer logo opens the same panel.
    openAboutLightbox = initCalendarAbout({
        isTeamViewMode: () => teamView.isTeamViewMode(),
        sessionName: () => getSession()?.name,
        accessType: getAccessType,
        isFirstRun,
        currentMemberName: () => /** @type {any} */ (getCurrentMember())?.name,
    });

    // The month/year jump picker, opened from the month heading: calendar-month-jump.js.
    initMonthJump({ renderCalendar, announceMonthChange, getAccessType });

    // Keyboard shortcuts (desktop): ← → for a month or a week, T for today, P to print
    // (calendar-keyboard.js). The arrows PRESS Prev/Next and T is `goToToday`, so a key and a press are
    // one path. Registered before `initCalendarKeyboard` at the module tail.
    initCalendarShortcuts({
        getAccessType,
        isTeamViewMode: () => teamView.isTeamViewMode(),
        isFirstRun,
        jumpToCurrentWeek: () => teamView.jumpToCurrentWeek(),
        goToToday,
        print: () => printOrExplain({ explain: () => explainNoPrint(confirmDialog) }),   // print-guard.js: a home-screen app on iOS 27 cannot print
    });

} catch (error) {
    console.error('[calendar] Initialisation error:', error);
    // Always hide the splash — an error banner is more useful than an infinite loading screen
    const splashEl = document.getElementById('splash');
    if (splashEl) splashEl.remove();
    const banner = document.getElementById('errorBanner');
    if (banner) {
        setStatus(banner, `⚠️ Couldn’t start the calendar. ${RENDER_FAILED_WORDS.body}`);
        banner.classList.add('visible');
    }
}

// ── INITIAL 3-MONTH FETCH + SYNC CHIP + VISIBILITY GUARD ── calendar-initial-fetch.js, started in the init
// try-block ABOVE the first renderCalendar (see there).

// ── PRINT HEADER — stamp timestamp before printing ──
// iOS Safari fires no beforeprint for AirPrint, so the stamp is also set eagerly on load; beforeprint
// (desktop) updates both attributes to the moment of printing.
function stampPrintDate() {
    // `printedStamp`, not a `dateStyle: 'long'` locale string, so this sheet spells a day as the
    // Team View one does. roster-data.js → "the provenance line every printable surface closes on"
    // has the argument and the other four.
    const now    = new Date();
    const header = document.querySelector('.header');
    if (!header) return;
    header.setAttribute('data-print-date', printedStamp(now, formatClock(now)));
    // First run: don't stamp a default member onto the print header — this also runs on `beforeprint`, and
    // would re-add the name showFirstRunPrompt() cleared. (H1)
    // A LOCKED page keeps the attribute and prints no line: `body:not(.calendar-unlocked) .header::after` (index-loading.css)
    // takes it down, pinned by e2e/print.spec.js → "a locked Calendar is not headed with a member's name".
    if (isFirstRun()) { header.removeAttribute('data-member-name'); return; }
    header.setAttribute('data-member-name', (/** @type {any} */ (getCurrentMember())).name);
}
stampPrintDate();
window.addEventListener('beforeprint', stampPrintDate);

// Small delay so any in-flight render cycle completes before the page tears down — and the reload
// asks AGAIN whether anyone is looking when it fires (the frozen-resume race is in sw-register.js).
registerServiceWorker({
    beforeReload: () => setTimeout(() => reloadWhileHidden(), 500),
    bfcache: true,
    // The opening page, the one staff reported as slow, and the only one where an update can interrupt PURE
    // READING with nothing to save: `deferWhileVisible` holds the reload until the member looks away
    // (sw-register.js says why the pages with confirm dialogs do not get it).
    deferWhileVisible: true,
});

// ── HUDDLE VIEWER — initialised via calendar-huddle-viewer.js ──
// `authReady` (persistence configured) is what the READ needs; `documentAccess` is what PERMITS it (owner
// decision: the Huddle, Circular and Newsletter are behind a sign-in). Separate on purpose: a promise the
// viewers await with a bound, and a GATE they consult and subscribe to — opened by the grant and shut on
// loss, so a locked tap gets a message rather than a read, and a notification tap that met a sign-in card
// finishes once the member signs in. calendar-doc-access.js carries the argument, including why the local
// Firestore cache meant a rules change alone could not do this.
// `accessDecided` — ONE promise for both viewers: a cold deep link waits for it before it says "Sign in to read …",
// the Huddle's as the Circular's. It settles at the first ANSWER on access — the
// grant (`calendarAccessReady`) or a refusal (`onRefused`, below) — and NEVER at no answer, which also ends
// `initCalendarAccess` with 'none': under the no-connection card a held tap waits for the grant the connection's
// return brings (CALENDAR_DATA.md 11), rather than being told to sign in or dropped. Every answer comes from the
// access module's own bounded waits, so the viewers keep no time limit to fall out of step with them (one of their
// own would end under the decision's 10.5 s worst case).
/** @type {() => void} */ let _answeredNo = () => {};
const accessDecided = Promise.race([calendarAccessReady, new Promise(r => { _answeredNo = () => r(undefined); })]);
initHuddleViewer({ authReady, accessDecided, docAccess: documentAccess });

// ── CIRCULAR / NEWSLETTER VIEWER — opened from a #circular/#newsletter notification deep link ──
initDocViewer({ authReady, docAccess: documentAccess, accessDecided });   // same gate, same decision


// `calendarAccessReady` (imported above) gates the initial fetch and the swipe hint; the telemetry
// block below waits on `calendarAuthReady` instead, and says why.


// ── PUSH NOTIFICATIONS — the one-off prompt strip and the silent renewal: calendar-notif-prompt.js ──
// Both access rules the block carries (named only) are argued in that module's header.
initNotifPrompt({ authReady: calendarAuthReady, getAccessType });

// The install strip, wired AFTER the notification prompt above: it hides that strip when it shows — install
// first, because on iOS notifications are impossible until the app is installed. install-prompt.js has the
// precedence rule.
initInstallPrompt({ accessReady: calendarAuthReady, getAccessType });

// Tooltip and keyboard navigation — see calendar-keyboard.js.
initCalendarTooltip();
initCalendarKeyboard({ navigateToPaycalc, openDayDetail });
// Error reporter and usage counter write to Firestore (AUTH_AND_SESSIONS.md 13), so they wait for ACCESS and
// never run on a locked Calendar, where every rule would reject them. The cost: a sign-in that FAILS on this
// page is invisible to the error log and surfaces only in staff reports.
// `calendarAuthReady`, NOT `calendarAccessReady`: every grant now holds a real user so the two coincide, but
// these are writes, and the write gate is the right promise.
calendarAuthReady.finally(() => {
    initErrorReporter();
    // Both take the signed-in SESSION name, NOT the selected member: a selection says whose roster is shown,
    // not who is looking (usage-reporter.js header) — keyed on it, a station PC left on the admin's row dropped
    // every staff open there.
    recordUsage('calendar', getSession()?.name || null);
    recordPageLatency('calendar', getSession()?.name || null);
});

// Back after a sign-out elsewhere must not put a member's roster on screen for whoever picks the
// device up next (page-session.js — every protected page installs the same guard).
reloadIfRestoredForSomeoneElse();
// The menu, built for the session saved NOW — which pills, whose name, Sign out.
// calendar-drawer.js decides it, and can build it again after a sign-in that does not reload.
wireCalendarDrawer({
    authReady: calendarAuthReady,
    onLogoClick: () => openAboutLightbox?.(),
    onSignOut: () => signOutAndLeave(),
    canReadDocuments: hasDocumentAccess,
    onReadNotice: readNoticeAgain,
});
// THE NEWSLETTER'S ☰ BUTTON FOLLOWS ITS LATEST ISSUE (newsletter-recency.js, owner decision). Asked
// HERE, once a load, as the documents open, through the gate a tap passes. Every page's drawer then
// reads the answer this device keeps; a locked Calendar asks nothing.
checkLatest('newsletter', { ready: calendarAuthReady, canRead: hasDocumentAccess, fetchLatest: getLatestNewsletter });
// …and the Circular's date for its row (doc-dates.js), the same way; the Huddle's comes from its own listener.
checkLatest('circular', { ready: calendarAuthReady, canRead: hasDocumentAccess, fetchLatest: getLatestCircular });

// ── Start the Calendar, or ask for a sign-in ─────────────────────────────────────────────────────
// The LAST thing the module does: every shell subsystem above is wired first, so a locked visitor still has
// the drawer, the guides, the documents and About; only `named` builds the workspace.
// Whether a grant is the FIRST is the start-up stage (calendar-redraw.js): `onGranted` reaches `workspace`,
// and `onEveryGrant`, which runs before it, reads that to tell boot from re-grant — on boot the repaint below
// would run against unbuilt state, so it is skipped there and only there.

// The first grant's member-only steps — the claim sweep and the forced set-password step — and the promise the
// notices queue behind (calendar-first-grant.js).
const firstGrant = createFirstGrant({ accessType: getAccessType });

// ── ACCESS LOST, BY WHICHEVER ROUTE ──────────────────────────────────────────────────────────────
// Two routes notice a loss mid-session — the first load (`onAccessLost`, above) and a month read (navigation
// and Team View, through calendar-overrides.js) — and both end in ONE call, `handleAccessLost`, which shuts
// the one access state and THEN puts the card up. What must follow a loss listens for that write in the
// module that owns it; this file shuts no gate (calendar-access-state.js says why).
// Clearing the stored copy (calendar-own-copy.js) and the grid is this file's: the card hides them but the
// page would still hold them; the next grant repaints (`onEveryGrant`). Wired before access is decided, so
// neither can be missing when a read is refused.
setOverrideAccessLostHandler(handleAccessLost);
onCalendarAccess(({ open }) => { if (!open) clearSnapshot(); });
onCalendarAccess(({ open }) => { if (!open) document.getElementById('calendarDisplay')?.replaceChildren(); });

initCalendarAccess({
    // Synchronous, so the member's own copy is on screen before the decision's first await (calendar-own-copy.js).
    paintBeforeDecision: ownCopy.paintBeforeGrant,
    // A sign-in or come-back card means a person is about to type, and the no-connection card that the page waits
    // on the signal: the speed sample stops there (perf-reporter.js → "A sample is time somebody spent waiting").
    // The sign-in card says so itself.
    onAwaitingInput: markAwaitingInput,
    // The answer is NO — nothing held, or the member's account refused: the stored copy is not shown again. NO ANSWER
    // keeps it, under the no-connection card (a train with no signal is where it helps; "a sign-in that fails" (owner
    // decision) is the refusal, and is deleted here).
    onRefused: () => { clearSnapshot(); _answeredNo(); },
    // A sign-in on a card, granted WITHOUT a reload (calendar-access.js → `finishSignIn`): rebuild what
    // this page built at load for whoever was signed in then — the menu (pills, name, Sign out) and
    // the Back guard, so a restore for them is not reloaded for nothing — and the member SELECTION, which the
    // print stamp resolved at load and may have held the default for nobody (calendar-member.js →
    // `rebaseSelectionOnSignIn`). Everything else reads the session when it runs, or is built by the grant.
    onSignedInInPlace: () => { rebaseSelectionOnSignIn(); rewireCalendarDrawer(); rebaseRestoreGuard(); },
    // EVERY grant: what a re-lock takes away comes back when access returns. The roster reads and the
    // documents are reopened by the grant itself, BEFORE this hook (calendar-access.js → `grant`, THE ONE
    // WRITE); what is here is the page's.
    onEveryGrant: () => {
        // A RE-grant also repaints: `grant()` un-hides the workspace as the re-lock left it, and nothing else
        // asks for a render, so a re-granted reader would see the grid from BEFORE the lock. Through the
        // ordinary paths on purpose: the grant has cleared the month claims (calendar-overrides.js → A GRANT
        // IS A FRESH START), so `renderCalendar` re-fetches the display month and narrates it honestly
        // ("Checking this month" → grid). `restoreTeamView` is the team-side equivalent and safe to re-enter
        // (`_pushOverlayState` dedupes its Back handler; the chrome calls are idempotent).
        if (!redraw.reached('workspace')) return;
        if (teamView.isTeamViewMode()) teamView.restoreTeamView();
        else redraw.repaint('access-returned');
    },
    // ONCE: re-running this would re-wire the swipe handler and re-launch the initial 3-month fetch.
    onGranted: () => {
        redraw.reach('workspace');
        firstGrant.onFirstGrant();
        // CAUGHT, because the workspace start is async: an un-awaited call with no catch would leave an empty
        // workspace with nothing said. The catch says so, as the synchronous start's does, and rethrows on a
        // fresh task so the Error Log records it.
        Promise.resolve(_startCalendarWorkspace?.()).catch(err => {
            console.error('[Calendar] the workspace failed to start', err);
            const banner = document.getElementById('errorBanner');
            if (banner) {
                setStatus(banner, `⚠️ Couldn’t start the calendar. ${RENDER_FAILED_WORDS.body}`);
                banner.classList.add('visible');
            }
            setTimeout(() => { throw err; }, 0);
        });
    },
}).catch((err) => {
    // A boot that threw has no answer to wait for: the viewers are told, as for a refusal. (Its 'none' is NOT acted on
    // here otherwise: 'none' is also no answer, which keeps the stored copy and the held taps — `onRefused`, above.)
    console.error('[Calendar] the access decision failed', err);
    _answeredNo();
});

// The page's one-time notices live in calendar-notices.js (the /new-notice skill keeps the table of
// current ones; that header says which left early, and why they left this file). They queue behind
// the forced set-password step (above), the way the paycalc YTD notice does.
initCalendarNotices({ after: firstGrant.passwordForceSettled });
// A notice's photo shows whole on a tap, over its notice (notice-photo-viewer.js).
initNoticePhotoViewer();

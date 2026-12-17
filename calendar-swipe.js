// @ts-check
/**
 * calendar-swipe.js — Pointer Events swipe gesture handler for the calendar carousel.
 *
 * Exports initSwipeHandler(deps) which wires all pointer events on #calendarDisplay.
 * Also exports isSwipeCooldown() so the coordinator can suppress button clicks
 * while a swipe animation is in flight, and isSwipeGestureActive() — broader: from the finger
 * going down until the gesture resolves — which the page hands to calendar-redraw.js, the one place
 * that asks it, so no background draw replaces the carousel under a finger.
 *
 * Design notes:
 * - Adjacent panels are built in pointerdown (not pointermove) so GPU layers are
 *   already promoted by the time horizontal intent is confirmed, eliminating jank.
 * - setPointerCapture is deferred to pointermove (after horizontal intent confirmed)
 *   because iOS Safari suppresses pointermove if captured on pointerdown.
 * - RAF-throttled transform writes keep swipe smooth at 120 Hz (ProMotion).
 * - translate3d instead of translateX for reliable GPU compositing on iOS Safari.
 */

import { CONFIG, MONTH_NAMES, SWIPE_THRESHOLD } from './roster-data.js';
import { getDisplayMonth, getDisplayYear, persistViewedMonth, addMonths } from './calendar-state.js';
import { buildCalendarContainer, getSwipeDirection } from './calendar-renderer.js';
import { ensureOverridesCached, _initialFetchInProgress } from './calendar-overrides.js';

let _swipeCooldown = false;
// True from pointerdown until the gesture RESOLVES (tap / abandon / commit-restore / snap-back / cancel).
// Broader than _swipeCooldown, which turns on only once horizontal INTENT is confirmed — gating on the
// cooldown alone could still wipe the carousel DOM in the pre-intent window (finger down, <5px moved).
let _gestureActive = false;

/** Returns true while a swipe animation is in progress. */
export function isSwipeCooldown() { return _swipeCooldown; }

/** True while a pointer gesture is live on the calendar OR its commit animation is settling. Background
 *  re-renders (a read landing, the date turning, a held change of name) must wait on THIS: renderCalendar
 *  wipes #calendarDisplay, detaching the carousel panels mid-gesture and freezing the grid on the old month
 *  while title and state advance. ONE place asks it: calendar-redraw.js, which holds whatever has to wait
 *  behind a single poll. */
export function isSwipeGestureActive() { return _gestureActive || _swipeCooldown; }

/** The live handler's way to let go of a gesture that has not yet become a swipe (set by `initSwipeHandler`). */
let _abandonPending = () => false;

/**
 * A PRESS LETS GO OF A FINGER THAT HAS NOT YET SWIPED (the Calendar audit's O2, owner 16 Dec 2026). From the finger going
 * down until it moves sideways, the months either side are parked in `#calendarDisplay` and the cooldown is not yet set,
 * so Prev, Next and the keys still work — and their render replaced the panels under the finger, and a drag that then
 * committed moved the month a SECOND time while the panels it slid were out of the page. The press is not refused (the
 * buttons read only the cooldown, a recorded decision): it ends the gesture first, its panels discarded, so the finger's
 * later movement does nothing and the carousel never holds a month the page has left. Called by the page's own render,
 * which every press goes through; once a swipe is under way the cooldown refuses the press before it gets here.
 * @returns {boolean} whether a gesture was let go
 */
export function abandonPendingGesture() { return _abandonPending(); }

/**
 * Wire the Pointer Events swipe gesture handler on #calendarDisplay.
 * @param {{
 *   isTeamViewMode: () => boolean,
 *   changeMonth: (delta: number) => void,
 *   renderCalendar: () => void,
 *   updateLegend: () => void,
 *   updateNavButtonState: () => void,
 *   openDayDetail: ((cell: Element) => void) | null,
 *   onRetryMonth?: (year: number, month: number) => void,
 *   announceMonthChange?: () => void,
 *   firstLoadRunning?: () => boolean,
 *   months?: {
 *     buildPanel: (delta: number) => HTMLElement,
 *     canNavigate: (direction: 'prev'|'next') => boolean,
 *     title: () => string,
 *     settled: () => void,
 *   },
 * }} deps
 *   months — ANOTHER PAGE'S MONTHS, for a page that draws a calendar of its own (the Links Selector, owner 27 Nov
 *   2026: "exactly like the main calendar with swiping"). Omitted — as the Calendar omits it — every one of the four is
 *   the Calendar's own, below, unchanged: its display month, its year bounds, its tab title, and its saved month and
 *   month read once a swipe settles. Given, the gesture is the same code and nothing of the Calendar's is touched — no
 *   display month moved, no month read started, no "last month viewed" overwritten.
 *   firstLoadRunning — whether the first three-month read is still out (default: calendar-overrides.js's own flag). A
 *   seam for the unit test, whose module mock cannot change that flag; the page passes nothing.
 *   announceMonthChange — says the new month in #ariaAnnouncer, as Prev, Next, Today, the keys and
 *   the month picker do: the gesture people use most changed the month in silence.
 *   renderCalendar — the repaint for a month read that lands after the swipe. It must repaint
 *   whichever surface is live (it is the coordinator's shared month-read callback), and is passed
 *   straight through so it dedupes with the coordinator's own wait on the same month.
 *   onRetryMonth — forwarded to buildCalendarContainer so the "Try again" button works on a panel
 *   whose month could not be read. It matters here and not only in calendar-app.js because the
 *   INCOMING panel is not thrown away after a swipe: restoreIncoming strips its carousel class and
 *   it becomes the live view, so a panel built without the callback would leave the committed month
 *   showing a failure with nothing to press.
 */
export function initSwipeHandler({ isTeamViewMode, changeMonth, renderCalendar, updateLegend, updateNavButtonState, openDayDetail, onRetryMonth, announceMonthChange, firstLoadRunning = () => _initialFetchInProgress, months }) {
    const calendarDisplay = document.getElementById('calendarDisplay');
    if (!calendarDisplay) return;

    // Respect prefers-reduced-motion — instant transitions for users who need it
    const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const TRANSITION             = prefersReducedMotion ? 'none' : 'transform 0.35s cubic-bezier(0.4, 0, 0.2, 1)';
    const TRANSITION_DURATION_MS = prefersReducedMotion ? 0 : 350; // Must match the duration in TRANSITION above

    /** @type {HTMLElement|null} */
    let prevPanel = null;
    /** @type {HTMLElement|null} */
    let nextPanel = null;
    let isListening = false;     // True from pointerdown until gesture is resolved (tap or completed swipe)
    let isDragging = false;      // True only after horizontal intent is confirmed in pointermove
    let touchStartX = 0;
    let touchStartY = 0;
    let touchStartTime = 0;
    let gestureW = 0;            // Cached display width — measured on pointerdown, reused throughout gesture
    /** @type {HTMLElement|null} */
    let gestureCurrentPanel = null; // Cached current panel — queried once on pointerdown, reused throughout gesture
    /** @type {number|null} */
    let rafId = null;            // requestAnimationFrame handle — throttles transform writes to one per frame
    let pendingX = 0;            // Most recent deltaX — consumed by the scheduled RAF frame
    let _vibratePrimed = false;  // navigator.vibrate(0) only needs to run once per page lifetime
    let hapticFired = false;
    let lastPointerType = '';    // the last press's pointer — what the contextmenu handler asks

    // Returns true if swiping in the given direction would actually change the month.
    // At the year boundaries, swiping toward the blocked side should always snap back.
    function canNavigate(/** @type {'prev'|'next'} */ direction) {
        if (months) return months.canNavigate(direction);
        if (direction === 'prev') return !(getDisplayYear() === CONFIG.MIN_YEAR && getDisplayMonth() === 0);
        if (direction === 'next') return !(getDisplayYear() === CONFIG.MAX_YEAR && getDisplayMonth() === 11);
        return true;
    }

    // Build a panel for an adjacent month using explicit month/year params —
    // no global state mutation, no risk of corruption if an exception is thrown.
    function buildAdjacentPanel(/** @type {number} */ monthDelta) {
        if (months) return months.buildPanel(monthDelta);
        // Shared rollover + boundary clamp (calendar-state.js) — same arithmetic as changeDisplay.
        const { month: m, year: y } = addMonths(getDisplayMonth(), getDisplayYear(), monthDelta);
        // The same two rules renderCalendar applies while the first 3-month read is running: no Try again (a
        // retry then started no read, leaving a "Checking" panel with nothing behind it), and no "couldn't
        // check", which would not be true.
        const checking = firstLoadRunning();
        return buildCalendarContainer(m, y, {
            onDayDetail: openDayDetail ?? undefined,
            onRetryMonth: checking ? undefined : onRetryMonth,
            checking,
        });
    }

    // Position a panel off-screen without transition. Static layout is in the .carousel-panel CSS class;
    // gestureW is cached on pointerdown, so no layout is recalculated here.
    function parkPanel(/** @type {HTMLElement} */ panel, /** @type {string} */ side) {
        panel.classList.add('carousel-panel');
        panel.style.transition = 'none';
        panel.style.transform  = `translate3d(${side === 'right' ? gestureW : -gestureW}px, 0, 0)`;
        panel.style.willChange = 'transform';
    }

    function discardPanels() {
        if (prevPanel && prevPanel.parentNode) prevPanel.remove();
        if (nextPanel && nextPanel.parentNode) nextPanel.remove();
        prevPanel = null;
        nextPanel = null;
    }

    // Let go of a gesture that has not become a swipe: a vertical move (the page scrolls), a finger lifted outside the
    // grid, or a press of the page's own controls (`abandonPendingGesture`). Nothing has moved yet, so nothing animates.
    function abandonBeforeIntent() {
        if (!isListening || isDragging) return false;
        isListening    = false;
        _gestureActive = false;
        discardPanels();
        if (gestureCurrentPanel) { gestureCurrentPanel.style.willChange = ''; gestureCurrentPanel = null; }
        return true;
    }
    _abandonPending = abandonBeforeIntent;

    // pointerdown — record the start and pre-build the adjacent panels, during the dead zone before
    // horizontal intent is confirmed, so DOM construction and GPU layer promotion are done before dragging
    // starts (built mid-swipe, they caused a jank spike).
    calendarDisplay.addEventListener('pointerdown', (e) => {
        lastPointerType = e.pointerType;
        // A right or middle press is not a swipe — and since a right-click opens the browser's menu (the
        // contextmenu handler below), the menu can take the pointerup that would have ended the gesture,
        // leaving `_gestureActive` set. So it never starts one.
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        if (!e.isPrimary || _swipeCooldown || isTeamViewMode()) return;
        // NO left-edge guard here — the asymmetry with admin-week-swipe.js is deliberate. That module skips
        // `e.clientX < 24` to clear the iOS back-swipe region, but the grids sit differently. MEASURED at
        // 390px: `.week-grid` starts at x=26, so the guard costs admin nothing; `#calendarDisplay` starts at
        // x=3, so the same 24px would swallow 21px of the Sunday column on every device. The guard buys only
        // that iOS Safari does not begin an animation it is about to take over (it takes the gesture either
        // way) — not worth a permanent strip of the app's signature gesture on the Android phones staff use.

        // The month ON SCREEN, asked of the grid's own box (the audit's D1): a document-wide query could take the stored
        // copy in the lock slot, or any other month drawn elsewhere, for the panel the finger is on.
        gestureCurrentPanel = /** @type {HTMLElement|null} */ (calendarDisplay.querySelector(':scope > .calendar-container:not(.carousel-panel)'));
        if (!gestureCurrentPanel) return;

        // Prime the Vibration API once, on the first user gesture: Chrome Android needs a user activation
        // before navigator.vibrate() works, once per page lifetime.
        if (!_vibratePrimed && navigator.vibrate) { navigator.vibrate(0); _vibratePrimed = true; }

        touchStartX    = e.clientX;
        touchStartY    = e.clientY;
        touchStartTime = Date.now();
        isListening    = true;
        isDragging     = false;
        hapticFired    = false;
        _gestureActive = true;   // live from pointerdown — see isSwipeGestureActive

        // Measure width now — avoids a forced layout reflow mid-gesture.
        // Math.ceil eliminates sub-pixel seam on high-DPI screens — do not remove.
        gestureW = Math.ceil(calendarDisplay.getBoundingClientRect().width);

        // Promote current panel to its own compositor layer before dragging starts.
        gestureCurrentPanel.style.willChange = 'transform';

        // Build and park adjacent panels while the finger is still in the dead-zone.
        try {
            if (canNavigate('prev')) {
                prevPanel = buildAdjacentPanel(-1);
                parkPanel(prevPanel, 'left');
                calendarDisplay.appendChild(prevPanel);
            }
            if (canNavigate('next')) {
                nextPanel = buildAdjacentPanel(1);
                parkPanel(nextPanel, 'right');
                calendarDisplay.appendChild(nextPanel);
            }
        } catch (err) {
            console.error('[calendar-swipe] Failed to pre-build adjacent panels:', err);
            discardPanels();
        }
    });

    // pointermove — confirm direction, then track the finger. Deferring setPointerCapture to here (not
    // pointerdown) is the key fix for iOS Safari, which suppresses pointermove if captured on pointerdown.
    calendarDisplay.addEventListener('pointermove', (e) => {
        if (!e.isPrimary || !isListening) return;

        const deltaX = e.clientX - touchStartX;
        const deltaY = e.clientY - touchStartY;

        if (!isDragging) {
            // Dead zone — ignore tiny jitter
            if (Math.abs(deltaX) <= 5 && Math.abs(deltaY) <= 5) return;

            if (Math.abs(deltaY) >= Math.abs(deltaX)) {
                // Vertical intent — abandon; let the browser handle scrolling.
                abandonBeforeIntent();
                return;
            }

            // Horizontal intent confirmed — defer setPointerCapture to here (iOS Safari
            // suppresses pointermove if captured on pointerdown).
            calendarDisplay.setPointerCapture(e.pointerId);
            if (gestureCurrentPanel) gestureCurrentPanel.style.transition = 'none';
            _swipeCooldown = true;
            isDragging    = true;
        }

        if (!gestureCurrentPanel) return;

        const RESISTANCE = 0.3;
        const atPrevBoundary = deltaX > 0 && !prevPanel;
        const atNextBoundary = deltaX < 0 && !nextPanel;
        const effectiveDeltaX = (atPrevBoundary || atNextBoundary)
            ? deltaX * RESISTANCE
            : deltaX;

        // RAF-throttle transform writes: pointermove fires faster than the display refreshes (up to 120 Hz on
        // ProMotion). translate3d, not translateX, because it is more reliably GPU-composited on iOS.
        pendingX = effectiveDeltaX;
        if (!rafId) {
            rafId = requestAnimationFrame(() => {
                rafId = null;
                if (!gestureCurrentPanel) return;
                gestureCurrentPanel.style.transform = `translate3d(${pendingX}px, 0, 0)`;
                if (prevPanel) prevPanel.style.transform = `translate3d(${-gestureW + pendingX}px, 0, 0)`;
                if (nextPanel) nextPanel.style.transform = `translate3d(${gestureW  + pendingX}px, 0, 0)`;
            });
        }

        if (!hapticFired && !atPrevBoundary && !atNextBoundary && Math.abs(deltaX) >= SWIPE_THRESHOLD) {
            if (navigator.vibrate) navigator.vibrate(30);
            hapticFired = true;
        }
    });

    // pointerup — replaces touchend
    calendarDisplay.addEventListener('pointerup', (e) => {
        if (!e.isPrimary || !isListening) return;
        isListening = false;

        if (!isDragging) {
            // Pointer went down and up without confirmed horizontal drag — was a tap.
            if (rafId) { cancelAnimationFrame(rafId); rafId = null; }
            discardPanels();
            if (gestureCurrentPanel) gestureCurrentPanel.style.willChange = '';
            gestureCurrentPanel = null;
            _gestureActive = false;
            return;
        }
        isDragging = false;
        if (rafId) { cancelAnimationFrame(rafId); rafId = null; }

        try { calendarDisplay.releasePointerCapture(e.pointerId); } catch (_) { /* never captured (capture waits for a sideways move), or the pointer has gone */ }

        const current = gestureCurrentPanel;
        if (!current) { discardPanels(); _swipeCooldown = false; _gestureActive = false; return; }

        let direction = getSwipeDirection(touchStartX, touchStartY, e.clientX, e.clientY, Date.now() - touchStartTime);
        const w = gestureW;
        // A swipe with no month to come in — towards a year boundary, or a neighbour that could not be built — SNAPS BACK,
        // animated, as a short drag does (the audit's D9: it used to jump home with no transition).
        if (direction && !(direction === 'left' ? nextPanel : prevPanel)) direction = null;

        if (direction) {
            if (!hapticFired && navigator.vibrate) navigator.vibrate(30);

            const incomingPanel = /** @type {HTMLElement} */ (direction === 'left' ? nextPanel : prevPanel);
            const discardPanel  = direction === 'left' ? prevPanel : nextPanel;

            changeMonth(direction === 'left' ? 1 : -1);
            document.title = months ? months.title() : `${MONTH_NAMES[getDisplayMonth()]} ${getDisplayYear()} — Marylebone Roster`;
            updateLegend();
            updateNavButtonState?.();   // refresh Prev/Next disabled state at year boundaries after a swipe
            announceMonthChange?.();

            current.style.transition       = TRANSITION;
            current.style.transform        = `translate3d(${direction === 'left' ? -w : w}px, 0, 0)`;
            incomingPanel.style.transition = TRANSITION;
            incomingPanel.style.transform  = 'translate3d(0, 0, 0)';

            if (discardPanel && discardPanel.parentNode) discardPanel.remove();

            let _restored = false;
            function restoreIncoming() {
                // Idempotent: the safety timer AND a late transitionend (a backgrounded or janky tab, >50ms
                // after the timer) must not both run, or the second re-nulls the SHARED
                // prev/next/gestureCurrentPanel of a NEW gesture already started, silently dropping that swipe.
                if (_restored) return;
                _restored = true;
                incomingPanel?.removeEventListener('transitionend', onEnd);
                if (incomingPanel) {
                    incomingPanel.classList.remove('carousel-panel');
                    incomingPanel.style.transition = '';
                    incomingPanel.style.transform  = '';
                    incomingPanel.style.willChange = '';
                }
                if (current && current.parentNode) current.remove();
                prevPanel = null;
                nextPanel = null;
                gestureCurrentPanel = null;
                _swipeCooldown = false;
                _gestureActive = false;
                // Another page's months settle by its own rule, and touch nothing of the Calendar's below.
                if (months) { months.settled(); return; }
                // Always persist: ensureOverridesCached is a no-op for pre-cached months and won't call
                // renderCalendar, where persisting normally happens.
                persistViewedMonth();
                // No member or mode guard here: the read is every member's, so whatever is on screen
                // when it lands is waiting on it. The dep routes the repaint to the live surface.
                // NOT WHILE THE FIRST THREE-MONTH READ IS OUT — renderCalendar's own rule, and the panel above was built
                // by it (the audit's B5): a competing read could race the first into a blank redraw mid-load. The first
                // load's repaint reads the month on screen once it settles, as it does after Prev and Next.
                if (!firstLoadRunning()) ensureOverridesCached(getDisplayYear(), getDisplayMonth(), renderCalendar);
            }

            const safetyTimer = setTimeout(restoreIncoming, TRANSITION_DURATION_MS + 50);
            // transitionend BUBBLES — a descendant element finishing any transition would fire this
            // early and snap the slide into place. Only the incoming panel's own `transform` ending
            // counts. (Not {once:true}: a filtered-out descendant event must not consume it.)
            /** @param {TransitionEvent} ev */
            function onEnd(ev) {
                if (ev.target !== incomingPanel || ev.propertyName !== 'transform') return;
                clearTimeout(safetyTimer);
                restoreIncoming();
            }
            incomingPanel.addEventListener('transitionend', onEnd);

        } else {
            // No swipe threshold met — snap back to current month
            current.style.transition = TRANSITION;
            current.style.transform  = 'translate3d(0, 0, 0)';
            current.style.willChange = '';
            if (prevPanel) { prevPanel.style.transition = TRANSITION; prevPanel.style.transform = `translate3d(${-w}px, 0, 0)`; }
            if (nextPanel) { nextPanel.style.transition = TRANSITION; nextPanel.style.transform = `translate3d(${w}px, 0, 0)`;  }
            setTimeout(() => {
                discardPanels();
                gestureCurrentPanel = null;
                _swipeCooldown = false;
                _gestureActive = false;
            }, TRANSITION_DURATION_MS + 50);
        }
    });

    // Pre-intent abandon fallback: before horizontal intent there is NO pointer capture, so a
    // pointerup/pointercancel OUTSIDE #calendarDisplay never reaches the element handlers, and _gestureActive
    // would stay true for ever — blocking every deferred background render and member change. Document-level,
    // bubble phase, so the element handler has already run for on-element ups.
    /** @param {PointerEvent} e */
    function _abandonUncaptured(e) {
        if (!e.isPrimary) return;
        abandonBeforeIntent();
    }
    document.addEventListener('pointerup', _abandonUncaptured);
    document.addEventListener('pointercancel', _abandonUncaptured);

    // pointercancel — fires when OS interrupts the gesture (call, notification, rotate)
    calendarDisplay.addEventListener('pointercancel', (e) => {
        if (!e.isPrimary || !isListening) return;
        isListening    = false;
        isDragging     = false;
        _swipeCooldown = false;
        _gestureActive = false;
        if (rafId) { cancelAnimationFrame(rafId); rafId = null; }

        try { calendarDisplay.releasePointerCapture(e.pointerId); } catch (_) { /* never captured (capture waits for a sideways move), or the pointer has gone */ }

        if (gestureCurrentPanel) {
            gestureCurrentPanel.style.transition = 'none';
            gestureCurrentPanel.style.transform  = '';
            gestureCurrentPanel.style.willChange = '';
            gestureCurrentPanel = null;
        }
        discardPanels();
    });

    // A LONG PRESS OPENS NO MENU; A RIGHT-CLICK DOES. On a touch screen the long-press menu (copy, share,
    // select) lands in the middle of the app's signature gesture, so it is cancelled; on a desktop the
    // right-click menu is the browser's own and stays. The event's own pointer type where the engine gives
    // one, the last press's where it does not (a keyboard menu key gives none). `user-select: none` on the
    // grid stays: the mouse drag-to-page needs it.
    calendarDisplay.addEventListener('contextmenu', (e) => {
        const type = /** @type {{ pointerType?: string }} */ (e).pointerType || lastPointerType;   // not every engine's contextmenu is a PointerEvent
        if (type === 'touch' || type === 'pen') e.preventDefault();
    });
}

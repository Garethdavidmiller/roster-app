// @ts-check
/**
 * calendar-swipe.js — the Pointer Events swipe on #calendarDisplay (`initSwipeHandler`), with two questions for the
 * page: `isSwipeCooldown` (an animation is in flight, so buttons ignore clicks) and `isSwipeGestureActive`
 * (broader: finger down until the gesture resolves, so no background draw replaces the carousel; calendar-redraw.js
 * alone asks it).
 *
 * - Adjacent panels are built on pointerdown, not pointermove: their DOM and GPU layers are ready before dragging
 *   starts, so there is no jank.
 * - setPointerCapture waits for confirmed horizontal intent: iOS Safari suppresses pointermove if captured on
 *   pointerdown.
 * - Transform writes are RAF-throttled, for smoothness at 120 Hz.
 * - translate3d, not translateX, for reliable GPU compositing on iOS Safari.
 */

import { SWIPE_THRESHOLD } from './roster-data.js';
import { monthAtBoundary, monthPageTitle } from './calendar-month-nav.js';
import { getDisplayMonth, getDisplayYear, persistViewedMonth, addMonths } from './calendar-state.js';
import { buildCalendarContainer, getSwipeDirection } from './calendar-renderer.js';
import { ensureOverridesCached, firstLoadHolds } from './calendar-overrides.js';

let _swipeCooldown = false;
// Pointerdown until the gesture RESOLVES. Broader than _swipeCooldown, which turns on only once horizontal INTENT
// is confirmed: the cooldown alone would let a draw wipe the carousel in the window before it.
let _gestureActive = false;

export function isSwipeCooldown() { return _swipeCooldown; }

/**
 * Background re-renders must wait on THIS: renderCalendar wipes #calendarDisplay, detaching the carousel panels
 * mid-gesture and freezing the grid on the old month while title and state advance.
 */
export function isSwipeGestureActive() { return _gestureActive || _swipeCooldown; }

/** Lets go of a gesture that has not yet become a swipe (set by `initSwipeHandler`). */
let _abandonPending = () => false;

/**
 * A PRESS LETS GO OF A FINGER THAT HAS NOT YET SWIPED (owner decision). Until the finger moves sideways the
 * cooldown is not set, so Prev, Next and the keys still work, and their render replaces the panels under the
 * finger: a drag that then commits would move the month a SECOND time. The press is not refused; it ends the
 * gesture first. Called by the page's own render, which every press goes through.
 * @returns {boolean} whether a gesture was let go
 */
export function abandonPendingGesture() { return _abandonPending(); }

/**
 * Wire the swipe on #calendarDisplay.
 * @param {{
 *   isTeamViewMode: () => boolean,
 *   changeMonth: (delta: number) => void,
 *   renderCalendar: () => void,
 *   updateLegend: () => void,
 *   updateNavButtonState: () => void,
 *   openDayDetail: ((cell: Element) => void) | null,
 *   onRetryMonth?: (year: number, month: number) => void,
 *   announceMonthChange?: () => void,
 *   heldByFirstLoad?: (year: number, month: number) => boolean,
 *   months?: {
 *     buildPanel: (delta: number) => HTMLElement,
 *     canNavigate: (direction: 'prev'|'next') => boolean,
 *     title: () => string,
 *     settled: () => void,
 *   },
 * }} deps
 *   months: ANOTHER PAGE'S MONTHS, for a page that draws a calendar of its own (the Links Selector, owner decision:
 *   "exactly like the main calendar with swiping"). Given, nothing of the Calendar's is touched: no display month
 *   moved, no month read started, no "last month viewed" overwritten.
 *   heldByFirstLoad: whether a month is one the first load is still reading. A seam for the unit test; the page passes
 *   nothing.
 *   renderCalendar: the repaint for a month read that lands after the swipe. It must repaint whichever surface is
 *   live, and is passed straight through so it dedupes with the page's own wait on the same month.
 *   onRetryMonth: needed here too, because the INCOMING panel becomes the live view after a swipe: without it a
 *   failed month would show nothing to press.
 */
export function initSwipeHandler({ isTeamViewMode, changeMonth, renderCalendar, updateLegend, updateNavButtonState, openDayDetail, onRetryMonth, announceMonthChange, heldByFirstLoad = firstLoadHolds, months }) {
    const calendarDisplay = document.getElementById('calendarDisplay');
    if (!calendarDisplay) return;

    const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const TRANSITION             = prefersReducedMotion ? 'none' : 'transform 0.35s cubic-bezier(0.4, 0, 0.2, 1)';
    const TRANSITION_DURATION_MS = prefersReducedMotion ? 0 : 350; // must match TRANSITION's

    /** @type {HTMLElement|null} */
    let prevPanel = null;
    /** @type {HTMLElement|null} */
    let nextPanel = null;
    let isListening = false;     // pointerdown until the gesture is resolved
    let isDragging = false;      // only once horizontal intent is confirmed
    let touchStartX = 0;
    let touchStartY = 0;
    let touchStartTime = 0;
    let gestureW = 0;            // the display's width, measured on pointerdown
    /** @type {HTMLElement|null} */
    let gestureCurrentPanel = null; // the month on screen, found on pointerdown
    /** @type {number|null} */
    let rafId = null;            // throttles transform writes to one a frame
    let pendingX = 0;            // the latest deltaX, for that frame
    let _vibratePrimed = false;  // navigator.vibrate(0) runs once per page lifetime
    let hapticFired = false;
    let lastPointerType = '';    // for the contextmenu handler

    // At the year boundaries, a swipe toward the blocked side snaps back.
    function canNavigate(/** @type {'prev'|'next'} */ direction) {
        if (months) return months.canNavigate(direction);
        const { atStart, atEnd } = monthAtBoundary(getDisplayYear(), getDisplayMonth());
        return direction === 'prev' ? !atStart : !atEnd;
    }

    // An adjacent month's panel. No global state is changed, so a throw corrupts nothing.
    function buildAdjacentPanel(/** @type {number} */ monthDelta) {
        if (months) return months.buildPanel(monthDelta);
        const { month: m, year: y } = addMonths(getDisplayMonth(), getDisplayYear(), monthDelta);
        // As renderCalendar on a month the first load is still reading: no Try again (it would start no read) and no
        // "couldn't check" (not yet true).
        const checking = heldByFirstLoad(y, m);
        return buildCalendarContainer(m, y, {
            onDayDetail: openDayDetail ?? undefined,
            onRetryMonth: checking ? undefined : onRetryMonth,
            checking,
        });
    }

    // Off-screen, without a transition. gestureW is cached, so no layout is recalculated.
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

    // A vertical move (the page scrolls), a finger lifted outside the grid, or a press of the page's own controls.
    // Nothing has moved yet, so nothing animates.
    function abandonBeforeIntent() {
        if (!isListening || isDragging) return false;
        isListening    = false;
        _gestureActive = false;
        discardPanels();
        if (gestureCurrentPanel) { gestureCurrentPanel.style.willChange = ''; gestureCurrentPanel = null; }
        return true;
    }
    _abandonPending = abandonBeforeIntent;

    /** Put the month back where it was: no swipe will come of this gesture, however far it had got. @param {PointerEvent} e */
    function letGo(e) {
        isListening    = false;
        isDragging     = false;
        _swipeCooldown = false;
        _gestureActive = false;
        if (rafId) { cancelAnimationFrame(rafId); rafId = null; }

        try { calendarDisplay?.releasePointerCapture(e.pointerId); } catch (_) { /* never captured, or the pointer has gone */ }

        if (gestureCurrentPanel) {
            gestureCurrentPanel.style.transition = 'none';
            gestureCurrentPanel.style.transform  = '';
            gestureCurrentPanel.style.willChange = '';
            gestureCurrentPanel = null;
        }
        discardPanels();
    }

    calendarDisplay.addEventListener('pointerdown', (e) => {
        lastPointerType = e.pointerType;
        // A right or middle press never starts a gesture: the browser's menu can take the pointerup that would have
        // ended it, leaving `_gestureActive` set.
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        if (!e.isPrimary || _swipeCooldown || isTeamViewMode()) return;
        // NO left-edge guard, deliberately, though admin-week-swipe.js skips `e.clientX < 24` for the iOS
        // back-swipe. MEASURED at 390px: its grid starts at x=26, so the guard costs nothing there; this one starts
        // at x=3, and would lose 21px of the Sunday column on every device. iOS takes that gesture either way.

        // Asked of the grid's own box: a document-wide query could take the stored copy in the lock slot.
        gestureCurrentPanel = /** @type {HTMLElement|null} */ (calendarDisplay.querySelector(':scope > .calendar-container:not(.carousel-panel)'));
        if (!gestureCurrentPanel) return;

        // Chrome Android needs a user activation before navigator.vibrate() works, once per page lifetime.
        if (!_vibratePrimed && navigator.vibrate) { navigator.vibrate(0); _vibratePrimed = true; }

        touchStartX    = e.clientX;
        touchStartY    = e.clientY;
        touchStartTime = Date.now();
        isListening    = true;
        isDragging     = false;
        hapticFired    = false;
        _gestureActive = true;

        // Measured now, to avoid a forced reflow mid-gesture. Math.ceil removes a sub-pixel seam on high-DPI
        // screens: do not remove.
        gestureW = Math.ceil(calendarDisplay.getBoundingClientRect().width);

        // Its own compositor layer, before dragging starts.
        gestureCurrentPanel.style.willChange = 'transform';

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

    calendarDisplay.addEventListener('pointermove', (e) => {
        if (!e.isPrimary || !isListening) return;
        // A mouse with no button held is not dragging: its release went somewhere else (Admin's week says the same).
        if (e.pointerType === 'mouse' && e.buttons === 0) { letGo(e); return; }

        const deltaX = e.clientX - touchStartX;
        const deltaY = e.clientY - touchStartY;

        if (!isDragging) {
            // dead zone: ignore jitter
            if (Math.abs(deltaX) <= 5 && Math.abs(deltaY) <= 5) return;

            if (Math.abs(deltaY) >= Math.abs(deltaX)) {
                // Vertical: let the browser scroll.
                abandonBeforeIntent();
                return;
            }

            // Captured only here (see the header).
            try { calendarDisplay.setPointerCapture(e.pointerId); } catch (_) { letGo(e); return; }   // the pointer has already gone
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

    calendarDisplay.addEventListener('pointerup', (e) => {
        if (!e.isPrimary || !isListening) return;
        isListening = false;

        if (!isDragging) {
            // A tap.
            if (rafId) { cancelAnimationFrame(rafId); rafId = null; }
            discardPanels();
            if (gestureCurrentPanel) gestureCurrentPanel.style.willChange = '';
            gestureCurrentPanel = null;
            _gestureActive = false;
            return;
        }
        isDragging = false;
        if (rafId) { cancelAnimationFrame(rafId); rafId = null; }

        try { calendarDisplay.releasePointerCapture(e.pointerId); } catch (_) { /* never captured, or the pointer has gone */ }

        const current = gestureCurrentPanel;
        if (!current) { discardPanels(); _swipeCooldown = false; _gestureActive = false; return; }

        let direction = getSwipeDirection(touchStartX, touchStartY, e.clientX, e.clientY, Date.now() - touchStartTime);
        const w = gestureW;
        // No month to come in (a year boundary, or a neighbour that could not be built) SNAPS BACK, animated, as a
        // short drag does.
        if (direction && !(direction === 'left' ? nextPanel : prevPanel)) direction = null;

        if (direction) {
            if (!hapticFired && navigator.vibrate) navigator.vibrate(30);

            const incomingPanel = /** @type {HTMLElement} */ (direction === 'left' ? nextPanel : prevPanel);
            const discardPanel  = direction === 'left' ? prevPanel : nextPanel;

            changeMonth(direction === 'left' ? 1 : -1);
            document.title = months ? months.title() : monthPageTitle();
            updateLegend();
            updateNavButtonState?.();   // a year boundary may have been reached or left
            announceMonthChange?.();

            current.style.transition       = TRANSITION;
            current.style.transform        = `translate3d(${direction === 'left' ? -w : w}px, 0, 0)`;
            incomingPanel.style.transition = TRANSITION;
            incomingPanel.style.transform  = 'translate3d(0, 0, 0)';

            if (discardPanel && discardPanel.parentNode) discardPanel.remove();

            let _restored = false;
            function restoreIncoming() {
                // Once only: a late transitionend after the safety timer would re-null the SHARED panels of a NEW
                // gesture, silently dropping that swipe.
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
                // Another page's months settle by its own rule.
                if (months) { months.settled(); return; }
                // Always: ensureOverridesCached is a no-op for a cached month, and renderCalendar, which normally
                // persists, does not run.
                persistViewedMonth();
                // No member or mode guard: the read is every member's, and the dep repaints whichever surface is
                // live. Not a month the first load is still reading, as renderCalendar: its own answer draws it.
                if (!heldByFirstLoad(getDisplayYear(), getDisplayMonth())) ensureOverridesCached(getDisplayYear(), getDisplayMonth(), renderCalendar);
            }

            const safetyTimer = setTimeout(restoreIncoming, TRANSITION_DURATION_MS + 50);
            // transitionend BUBBLES: a descendant finishing any transition would snap the slide into place. Not
            // {once:true}, or a filtered-out event would consume it.
            /** @param {TransitionEvent} ev */
            function onEnd(ev) {
                if (ev.target !== incomingPanel || ev.propertyName !== 'transform') return;
                clearTimeout(safetyTimer);
                restoreIncoming();
            }
            incomingPanel.addEventListener('transitionend', onEnd);

        } else {
            // No swipe: snap back.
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

    // Before horizontal intent there is NO pointer capture, so a pointerup OUTSIDE #calendarDisplay never reaches
    // the handlers above and _gestureActive would stay true for ever, blocking every deferred render and member
    // change. Bubble phase, so the element's own handler has already run.
    /** @param {PointerEvent} e */
    function _abandonUncaptured(e) {
        if (!e.isPrimary) return;
        abandonBeforeIntent();
    }
    document.addEventListener('pointerup', _abandonUncaptured);
    document.addEventListener('pointercancel', _abandonUncaptured);

    // The OS took the gesture (a call, a notification, a rotation).
    calendarDisplay.addEventListener('pointercancel', (e) => { if (e.isPrimary && isListening) letGo(e); });

    // A LONG PRESS OPENS NO MENU; A RIGHT-CLICK DOES. On a touch screen the menu would land in the middle of the
    // app's signature gesture; on a desktop it is the browser's own and stays. `user-select: none` on the grid
    // stays too: the mouse drag-to-page needs it.
    calendarDisplay.addEventListener('contextmenu', (e) => {
        const type = /** @type {{ pointerType?: string }} */ (e).pointerType || lastPointerType;   // not every engine's contextmenu is a PointerEvent
        if (type === 'touch' || type === 'pen') e.preventDefault();
    });
}

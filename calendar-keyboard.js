// @ts-check
/**
 * calendar-keyboard.js — Keyboard navigation and hover tooltip for index.html.
 *
 * Owns: arrow-key cell navigation (roving tabindex), PageUp/Down month jump,
 *   Enter/Space cell activation, desktop hover tooltip, and the page's keyboard shortcuts
 *   (`initCalendarShortcuts`: ← → for a month or a week, T for today, P to print).
 * Does NOT own: month navigation state (calendar-state.js), swipe cooldown (calendar-swipe.js), or
 *   what a month change DOES — every key that moves the month presses the page's own control
 *   (`#prevMonth`, `#nextMonth`, `goToToday`), so a key and a press cannot drift apart.
 * Edit here for: keyboard shortcut behaviour, tooltip positioning.
 */

import { isSwipeCooldown } from './calendar-swipe.js';
import { paydayForCutoff } from './roster-data.js';

/** The month's arrows, found once and KEPT. The Satin Calendar moves the real buttons into the
 *  month panel, and a redraw detaches them until calendar-month-head.js puts them back, so a PageDown or ←/→ in
 *  between would look them up, find nothing and be lost. They are written once in index.html and never rebuilt, and a
 *  click on a button out of the page still reaches its handler. @type {Record<string, HTMLElement|null>} */
const _monthArrows = {};
/** @param {'prevMonth'|'nextMonth'} id */
const monthArrow = id => (_monthArrows[id] ||= document.getElementById(id));   // ||=: a miss before the page is built is asked again

/**
 * Initialise the desktop hover tooltip. No-op on touch/pointer-coarse devices.
 * Creates a single floating #calTooltip div and repositions it on mousemove.
 * Reads data-tooltip set per cell by buildCalendarContainer().
 */
export function initCalendarTooltip() {
  if (!window.matchMedia('(hover: hover) and (pointer: fine)').matches) return;
  const tip = document.createElement('div');
  tip.id = 'calTooltip';
  tip.hidden = true;
  tip.setAttribute('aria-hidden', 'true');
  document.body.appendChild(tip);

  // A MOUSE'S PREVIEW, NEVER A FINGER'S. The query above describes the device's PRIMARY pointer, and a
  // touchscreen laptop reports the trackpad — so a tap's compatibility mouseover stuck the tip where the
  // finger had been, back over the grid once the day panel closed. Pointer events name the input that moved,
  // so the tip answers only to a mouse or trackpad; a touch or a pen takes it down.
  let _byMouse = true;
  const notePointer = (/** @type {PointerEvent} */ e) => {
    _byMouse = e.pointerType === 'mouse';
    if (!_byMouse) tip.hidden = true;
  };
  for (const type of ['pointerover', 'pointermove', 'pointerdown']) document.addEventListener(type, /** @type {EventListener} */ (notePointer), true);

  let _tipW = 0, _tipH = 0;
  /** Put the tip beside the pointer, kept inside the window. @param {MouseEvent} e */
  const place = e => {
    tip.style.left = Math.min(e.clientX + 14, window.innerWidth  - _tipW - 8) + 'px';
    tip.style.top  = Math.min(e.clientY + 16, window.innerHeight - _tipH - 8) + 'px';
  };

  // A MOUSEOVER PLACES THE TIP TOO. A panel closing under a still pointer sends a mouseover and no mousemove,
  // so a tip placed only on a move would come back where the LAST move left it: one day's line over the next
  // day's cell.
  document.addEventListener('mouseover', e => {
    if (!_byMouse) { tip.hidden = true; return; }
    const cell = /** @type {HTMLElement|null} */ (/** @type {Element} */ (e.target).closest('.calendar-day[data-tooltip]'));
    if (!cell) { tip.hidden = true; return; }
    tip.textContent = cell.dataset.tooltip ?? '';
    tip.hidden = false;
    const r = tip.getBoundingClientRect();
    _tipW = r.width;
    _tipH = r.height;
    place(e);
  });

  // THE POINTER LEAVING THE WINDOW TAKES THE TIP DOWN: no mouseover follows it there, so otherwise the tip of the last
  // day crossed stays up at the window's edge. A `mouseout` with nowhere to go (`relatedTarget` null) is it.
  document.addEventListener('mouseout', e => { if (!e.relatedTarget) tip.hidden = true; });

  document.addEventListener('mousemove', e => {
    // Re-resolve the cell under the pointer on every move, not only on mouseover: a month change re-renders
    // the grid under a stationary cursor without firing mouseover, and the tip would show the PREVIOUS month's text.
    if (!_byMouse) { tip.hidden = true; return; }
    const cell = /** @type {HTMLElement|null} */ (/** @type {Element} */ (e.target).closest('.calendar-day[data-tooltip]'));
    if (!cell) { tip.hidden = true; return; }
    const text = cell.dataset.tooltip ?? '';
    if (tip.hidden || tip.textContent !== text) {
      tip.textContent = text;
      tip.hidden = false;
      const r = tip.getBoundingClientRect();
      _tipW = r.width; _tipH = r.height;
    }
    place(e);
  });
}

/**
 * Initialise keyboard navigation for calendar day cells (roving tabindex).
 * Arrow keys move focus between cells; PageUp/Down change months; Enter/Space activate.
 *
 * @param {{ navigateToPaycalc: (paydayStr: string) => boolean, openDayDetail: ((cell: HTMLElement) => void)|null }} deps
 *   `navigateToPaycalc` RETURNS whether it went — this module acts on the answer (see the Enter
 *   case), so the boolean is part of the contract and not an incidental return value.
 */
export function initCalendarKeyboard({ navigateToPaycalc, openDayDetail }) {
  document.addEventListener('keydown', e => {
    const focused = /** @type {HTMLElement|null} */ (document.activeElement);
    if (!focused?.classList.contains('calendar-day') || focused.classList.contains('other-month')) return;
    if (isBrowserChord(e)) return;   // as the page shortcuts below refuse it

    // THE FOCUSED DAY'S OWN MONTH: a document-wide list also holds the months a resting finger
    // has parked either side, and the stored copy's, so an arrow could step into a month nobody can see.
    const grid = focused.closest('.calendar-grid') ?? document;
    const cells = /** @type {HTMLElement[]} */ ([...grid.querySelectorAll('.calendar-day:not(.other-month)')]);
    const idx   = cells.indexOf(focused);
    if (idx === -1) return;
    // THE STORED COPY IS READ, NOT USED. The member's own stored roster can be painted in the lock slot
    // before access is decided, with real day cells, so PageUp/Down would click the hidden month buttons and
    // Enter open a day panel before the grant. Arrows still move between its cells, so a screen reader can
    // read it; what ACTS works only in the live workspace.
    const live = !!focused.closest('#calendarDisplay');

    let next;
    switch (e.key) {
      case 'ArrowRight': next = cells[idx + 1]; break;
      case 'ArrowLeft':  next = cells[idx - 1]; break;
      case 'ArrowDown':  next = cells[idx + 7]; break;
      case 'ArrowUp':    next = cells[idx - 7]; break;
      case 'PageDown':
        if (!live) return;
        e.preventDefault();
        // renderCalendar() (run synchronously by the nav button's click handler) preserves keyboard
        // focus itself now — it restores the roving anchor whenever a day cell was focused at wipe
        // time, covering both this sync change AND the async override-fetch re-render on far paging.
        monthArrow('nextMonth')?.click();
        return;
      case 'PageUp':
        if (!live) return;
        e.preventDefault();
        monthArrow('prevMonth')?.click();
        return;
      case 'Enter':
      case ' ':
        if (!live) return;
        e.preventDefault();
        // A REFUSED jump falls through to the day panel rather than swallowing the key: `navigateToPaycalc`
        // declines on a colleague's calendar, and returning here would make Enter a dead key on exactly those
        // days, for keyboard users only.
        if (focused.dataset.paydayIso && navigateToPaycalc(focused.dataset.paydayIso)) return;
        if (focused.dataset.cutoffIso) {
          const payday = paydayForCutoff(focused.dataset.cutoffIso);
          if (payday && navigateToPaycalc(payday)) return;
        }
        openDayDetail?.(/** @type {HTMLElement} */ (focused));
        return;
      default: return;
    }

    if (!next) return;
    e.preventDefault();
    if (isSwipeCooldown()) return;
    focused.setAttribute('tabindex', '-1');
    next.setAttribute('tabindex', '0');
    next.focus();
  });
}

/** A browser chord (Ctrl+P, Alt+← is Back, Ctrl+PageDown the next tab) is the browser's. @param {KeyboardEvent} e */
const isBrowserChord = (e) => e.ctrlKey || e.metaKey || e.altKey;

/** Is the member typing, or choosing, in a box the key belongs to? @param {Element} target */
const isInField = (target) => target.tagName === 'SELECT' || target.tagName === 'INPUT';

/** Is ANYTHING open over the page? Focus sits on a button there, so `isInField` doesn't help, and arrows/t would
 *  change (and PERSIST, via persistViewedMonth) the month behind it, p print it. The Huddle viewer and the nav
 *  drawer are NOT .lb-overlay lightboxes, so they need their own checks. */
const isPageCovered = () => !!document.querySelector('.lb-overlay.visible')
  || !!document.getElementById('huddleViewer')?.classList.contains('visible')
  || !!document.querySelector('.nav-panel.open');

/** @param {KeyboardEvent} e */
const isTodayKey = (e) => e.key === 't' || e.key === 'T';

/**
 * A key in Team View: ← → change the week, T jumps to this one.
 * The week table is a tab stop on a narrow screen so that a keyboard can SCROLL it
 * (axe scrollable-region-focusable) — and ← → are how it scrolls. Turned into week
 * changes, they would re-render the grid and leave the off-screen days out of reach.
 * @param {KeyboardEvent} e @param {() => void} jumpToCurrentWeek
 */
function teamViewKey(e, jumpToCurrentWeek) {
  const arrow = { ArrowLeft: 'tvPrevWeek', ArrowRight: 'tvNextWeek' }[e.key];
  if (arrow && !(/** @type {Element} */ (e.target).closest?.('#gradeTabPanel'))) document.getElementById(arrow)?.click();
  if (isTodayKey(e)) jumpToCurrentWeek();
}

/**
 * The page's keyboard shortcuts, outside the grid: ← → change the month (the week, in Team View), T goes to
 * today, P prints.
 *
 * MONTH NAVIGATION IS WRITTEN ONCE. ← → press `#prevMonth` / `#nextMonth`, as PageUp/PageDown above do, so
 * the button's own guards — the swipe cooldown, the first-run prompt and the year-boundary no-op
 * (`aria-disabled`, set at the boundary during render) — are the key's too; a restated copy re-rendered and
 * announced the clamped month at Dec MAX_YEAR / Jan MIN_YEAR. T is `goToToday`, the heading's 📍 action.
 *
 * Registered BEFORE `initCalendarKeyboard`'s listener (calendar-app.js wires this in its init block, that at
 * the module tail): a key another handler has already taken (`defaultPrevented`, a grade tab's arrows) is left alone.
 * @param {{
 *   getAccessType: () => string,
 *   isTeamViewMode: () => boolean,
 *   isFirstRun: () => boolean,
 *   jumpToCurrentWeek: () => void,
 *   goToToday: () => void,
 *   print: () => void,
 * }} deps
 */
export function initCalendarShortcuts({ getAccessType, isTeamViewMode, isFirstRun, jumpToCurrentWeek, goToToday, print }) {
  document.addEventListener('keydown', (e) => {
    if (e.defaultPrevented || isBrowserChord(e)) return;   // taken already (a grade tab's arrows), or not ours
    // Re-locked (access lost mid-session): the grid is behind the card, and an arrow here moved
    // and PERSISTED the month there, so the member signed back in to a different one.
    if (getAccessType() === 'none') return;
    if (isInField(/** @type {Element} */ (e.target)) || isPageCovered()) return;
    if (isSwipeCooldown()) return; // Don't interrupt a swipe animation
    if (isTeamViewMode()) { teamViewKey(e, jumpToCurrentWeek); return; }
    // Below Team View, which draws a first run itself (no "my row"), so its keys work there.
    if (isFirstRun()) return;      // don't drift the hidden month behind the first-run prompt
    // Guard: when a calendar day cell has focus, arrow keys move between cells
    // (handled by initCalendarKeyboard). Only navigate months when no cell is focused.
    const onCell = !!document.activeElement?.classList.contains('calendar-day');
    if (e.key === 'ArrowLeft'  && !onCell) monthArrow('prevMonth')?.click();
    if (e.key === 'ArrowRight' && !onCell) monthArrow('nextMonth')?.click();
    if (isTodayKey(e)) goToToday();
    if (e.key === 'p' || e.key === 'P') print();
  });
}

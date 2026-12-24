// @ts-check
/**
 * calendar-keyboard.js — Keyboard navigation and hover tooltip for index.html.
 *
 * Owns: arrow-key cell navigation (roving tabindex), PageUp/Down month jump, Enter/Space cell activation, desktop
 *   hover tooltip, and the page's shortcuts (`initCalendarShortcuts`).
 * Does NOT own: month navigation state (calendar-state.js), swipe cooldown (calendar-swipe.js), or what a month change
 *   DOES — every key that moves the month presses the page's own control (`#prevMonth`, `#nextMonth`, `goToToday`), so
 *   a key and a press cannot drift apart.
 */

import { isSwipeCooldown } from './calendar-swipe.js';
import { paydayForCutoff } from './roster-data.js';

/** The month's arrows, found once and KEPT: a redraw takes the real buttons out of the page until
 *  calendar-month-head.js puts them back, and a key pressed in between would find nothing. A click on a detached button
 *  still reaches its handler.
 *  @type {Record<string, HTMLElement|null>} */
const _monthArrows = {};
/** @param {'prevMonth'|'nextMonth'} id */
const monthArrow = id => (_monthArrows[id] ||= document.getElementById(id));   // ||=: a miss before the page is built is asked again

/**
 * Initialise the desktop hover tooltip (one floating #calTooltip). No-op on touch/pointer-coarse devices.
 */
export function initCalendarTooltip() {
  if (!window.matchMedia('(hover: hover) and (pointer: fine)').matches) return;
  const tip = document.createElement('div');
  tip.id = 'calTooltip';
  tip.hidden = true;
  tip.setAttribute('aria-hidden', 'true');
  document.body.appendChild(tip);

  // A MOUSE'S PREVIEW, NEVER A FINGER'S. The query above describes the device's PRIMARY pointer, and a touchscreen
  // laptop reports the trackpad, so a tap's compatibility mouseover would leave the tip stuck over the grid. Pointer
  // events name the input that moved.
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

  // A MOUSEOVER PLACES THE TIP TOO: a panel closing under a still pointer sends no mousemove, and the tip would come
  // back where the LAST move left it, over another day.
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

  // THE POINTER LEAVING THE WINDOW TAKES THE TIP DOWN: a `mouseout` with a null `relatedTarget`.
  document.addEventListener('mouseout', e => { if (!e.relatedTarget) tip.hidden = true; });

  document.addEventListener('mousemove', e => {
    // Re-resolve the cell on every move: a month change re-renders the grid under a still cursor without a mouseover,
    // and the tip would show the PREVIOUS month's text.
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
 *
 * @param {{ navigateToPaycalc: (paydayStr: string) => boolean, openDayDetail: ((cell: HTMLElement) => void)|null }} deps
 *   `navigateToPaycalc` RETURNS whether it went, and the Enter case acts on the answer.
 */
export function initCalendarKeyboard({ navigateToPaycalc, openDayDetail }) {
  document.addEventListener('keydown', e => {
    const focused = /** @type {HTMLElement|null} */ (document.activeElement);
    if (!focused?.classList.contains('calendar-day') || focused.classList.contains('other-month')) return;
    if (isBrowserChord(e)) return;

    // THE FOCUSED DAY'S OWN MONTH: the document also holds the months a resting finger has parked either side, and the
    // stored copy's, so an arrow could step into a month nobody can see.
    const grid = focused.closest('.calendar-grid') ?? document;
    const cells = /** @type {HTMLElement[]} */ ([...grid.querySelectorAll('.calendar-day:not(.other-month)')]);
    const idx   = cells.indexOf(focused);
    if (idx === -1) return;
    // THE STORED COPY IS READ, NOT USED. It can be painted in the lock slot before access is decided, with real day
    // cells: arrows move between them, so a screen reader can read it, but what ACTS works only in the live workspace.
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
        // renderCalendar() preserves the keyboard focus itself.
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
        // A REFUSED jump falls through to the day panel: `navigateToPaycalc` declines on a colleague's calendar, and
        // returning here would make Enter a dead key on those days.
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

/** Is ANYTHING open over the page? Focus sits on a button there, so `isInField` doesn't help, and arrows/t would change
 *  (and PERSIST) the month behind it. The Huddle viewer, the drawer and the set-password step (password-force.js) are
 *  NOT .lb-overlay lightboxes. */
const isPageCovered = () => !!document.querySelector('.lb-overlay.visible')
  || !!document.getElementById('huddleViewer')?.classList.contains('visible')
  || !!document.querySelector('.nav-panel.open')
  || !!document.querySelector('#pwForceOverlay.visible');

/** @param {KeyboardEvent} e */
const isTodayKey = (e) => e.key === 't' || e.key === 'T';

/**
 * A key in Team View: ← → change the week, T jumps to this one. Not over the week table: it is a tab stop on a narrow
 * screen so that a keyboard can SCROLL it, and ← → are how it scrolls.
 * @param {KeyboardEvent} e @param {() => void} jumpToCurrentWeek
 */
function teamViewKey(e, jumpToCurrentWeek) {
  const arrow = { ArrowLeft: 'tvPrevWeek', ArrowRight: 'tvNextWeek' }[e.key];
  if (arrow && !(/** @type {Element} */ (e.target).closest?.('#gradeTabPanel'))) document.getElementById(arrow)?.click();
  if (isTodayKey(e)) jumpToCurrentWeek();
}

/**
 * The page's keyboard shortcuts, outside the grid: ← → change the month (the week, in Team View), T goes to today, P
 * prints.
 *
 * MONTH NAVIGATION IS WRITTEN ONCE. ← → press `#prevMonth` / `#nextMonth`, so the button's own guards — the swipe
 * cooldown, the first-run prompt and the year-boundary no-op (`aria-disabled`) — are the key's too.
 *
 * Registered BEFORE `initCalendarKeyboard`'s listener. A key another handler has taken (`defaultPrevented`) is left
 * alone.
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
    if (e.defaultPrevented || isBrowserChord(e)) return;
    // Re-locked: an arrow here would move and PERSIST the month behind the card.
    if (getAccessType() === 'none') return;
    if (isInField(/** @type {Element} */ (e.target)) || isPageCovered()) return;
    if (isSwipeCooldown()) return;
    if (isTeamViewMode()) { teamViewKey(e, jumpToCurrentWeek); return; }
    // Below Team View, which draws a first run itself, so its keys work there.
    if (isFirstRun()) return;      // don't drift the hidden month behind the first-run prompt
    // With a day cell focused, arrows move between cells (initCalendarKeyboard).
    const onCell = !!document.activeElement?.classList.contains('calendar-day');
    if (e.key === 'ArrowLeft'  && !onCell) monthArrow('prevMonth')?.click();
    if (e.key === 'ArrowRight' && !onCell) monthArrow('nextMonth')?.click();
    if (isTodayKey(e)) goToToday();
    if (e.key === 'p' || e.key === 'P') print();
  });
}

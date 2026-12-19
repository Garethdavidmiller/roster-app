// @ts-check
/**
 * paycalc-sticky-total.js — the bar that keeps the take-home figure on screen.
 *
 * ── WHAT IT IS ──────────────────────────────────────────────────────────────────────────────────
 *
 * A small state machine: inputs are whether the result figure is in the viewport (IntersectionObserver),
 * whether a field is focused, and where the visual viewport sits; outputs are whether `#stickyTotal` shows,
 * how far up it is translated, the height the page's foot reserves for it (`--pc-sticky-h`), and — with the
 * keyboard up — a scroll that moves the field being typed in clear of it. The decisions are the pure
 * `stickyBarShows` and `scrollToClearBar`, unit-tested. It touches no money, no period, no storage and no
 * calculation — the figure inside it is written by `calculate()`, which does not know this file exists.
 *
 * ── THE PART THAT IS EASY TO BREAK, AND HAS BEEN ────────────────────────────────────────────────
 *
 * Every guard below is the fix to a reported iOS behaviour, and each can only skip an update, never invent
 * one:
 *
 *   · NO pagehide-disconnect: an IntersectionObserver survives the bfcache freeze/thaw and the init never
 *     re-runs, so disconnecting on navigate-away froze the bar over the footer after any Back/Forward.
 *   · The bar is PINNED above the iOS keyboard, not hidden behind it: hiding it WAS the staff-reported
 *     "pay total is slow to update on iOS" — the maths was never slow, the figure was invisible.
 *   · focusout defers BOTH the keyboard-up removal and the baseline rebase behind the same check,
 *     because moving between fields fires focusout→focusin and the keyboard never goes down.
 *   · The translate COMPOSES with the desktop centring rule (an iPad soft keyboard satisfies both).
 *   · With the keyboard up, the VISUAL viewport decides whether the bar shows, not the observer, and
 *     the bar moves the focused box clear of itself once.
 *
 * None of this is reproducible in headless or e2e — visual-viewport keyboard behaviour needs a real device —
 * which is why the reasoning is written down beside it.
 */

import { wireIosTap } from './paycalc-inputs.js';

/** The figure counts as on screen from this far below the top edge. The observer's rootMargin and
 *  the visual-viewport test in `stickyBarShows` read the same number, so they cannot disagree. */
const TOP_INSET = 8;
/** The gap kept between a field being typed in and the top of the bar pinned above the keyboard. */
const FIELD_GAP = 8;

/**
 * Whether the take-home bar shows — the whole decision, PURE, so it is tested without a phone.
 *
 * With the keyboard DOWN the observer's answer is the truth. With it UP it is not: the keyboard covers the
 * bottom of the layout viewport without shrinking it, so on the Overtime or Rest Day Working rows the figure
 * the observer called "in view" sat behind the keys, and no bar came. Then the figure counts as seen only
 * where it overlaps the VISUAL viewport. Both rects are in layout-viewport coordinates (what
 * getBoundingClientRect reports, and what visualViewport.offsetTop is measured in).
 *
 * @param {{ inLayoutView: boolean, keyboardUp: boolean,
 *           figure?: { top: number, bottom: number } | null,
 *           visual?: { top: number, height: number } | null }} s
 *   `inLayoutView`: the observer's answer · `figure`: the £ figure's rect ·
 *   `visual`: visualViewport's offsetTop and height. Without both rects, the observer decides.
 * @returns {boolean}
 */
export function stickyBarShows({ inLayoutView, keyboardUp, figure = null, visual = null }) {
  if (!keyboardUp || !figure || !visual) return !inLayoutView;
  const seen = figure.bottom > visual.top + TOP_INSET && figure.top < visual.top + visual.height;
  return !seen;
}

/**
 * How far to scroll so the field being typed in sits clear of the bar pinned above the keyboard —
 * 0 when it already does. PURE. The bar's bottom is the visual viewport's bottom (the translate in
 * `initPaycalcStickyTotal` puts it there), so its top is that less its own height. Never so far that
 * the field's own top leaves the visible area: a field taller than the room keeps its top in view.
 *
 * @param {{ field: { top: number, bottom: number }, visual: { top: number, height: number },
 *           barHeight: number }} a  rects in layout-viewport coordinates, as for `stickyBarShows`
 * @returns {number} pixels to scroll the page DOWN by; never negative
 */
export function scrollToClearBar({ field, visual, barHeight }) {
  const barTop = visual.top + visual.height - barHeight;
  const overlap = field.bottom + FIELD_GAP - barTop;
  if (overlap <= 0) return 0;
  return Math.max(0, Math.min(overlap, field.top - (visual.top + FIELD_GAP)));
}

/**
 * Wire the sticky take-home bar. Safe to call when the elements are absent.
 * @returns {void}
 */
export function initPaycalcStickyTotal() {
  const stickyBar  = document.getElementById('stickyTotal');
  const resultCard = document.querySelector('.result-card');
  if (!stickyBar || !resultCard || !('IntersectionObserver' in window)) return;
  // No desktop skip — the bar runs at every width: it is the ONLY thing keeping the take-home £ in view while
  // scrolling (the result card is not sticky; .claude/rules/paycalc.md → Layout decisions). Defensive
  // single-init guard: init() runs once (paycalc-boot.js) and a bfcache restore thaws rather than re-runs, so
  // this does NOT re-run on Back/Forward — which is why there is deliberately NO pagehide-disconnect (see the
  // header).
  if (stickyBar.dataset.obsInit) return;
  stickyBar.dataset.obsInit = '1';
  // THE PAGE'S FOOT RESERVES THE BAR'S MEASURED HEIGHT (drawing audit B4, 16 Dec 2026). At larger text the bar's words
  // wrap and it grows to 146–177px, and a fixed 70px reserve left the disclaimer under it. `body.sticky-active` and the
  // scroll padding read `--pc-sticky-h` (paycalc-panels.css). A hidden bar measures 0 and keeps the last height, which
  // is the one it will show at; the CSS keeps its fixed floor until the first measure.
  if ('ResizeObserver' in window) {
    new ResizeObserver(() => {
      const h = stickyBar.offsetHeight;
      if (h) document.documentElement.style.setProperty('--pc-sticky-h', `${h}px`);
    }).observe(stickyBar);
  }
  // Observe the £ amount display specifically, not the whole card. threshold:0 fires when it fully leaves the
  // viewport. Show the bar whenever the figure is OFF-SCREEN IN EITHER DIRECTION: the result sits below Hours
  // on mobile, so a "scrolled off the top only" guard suppressed the bar for the whole hours-entry session.
  // Below-the-fold on load deliberately SHOWS the bar — that is the feature.
  const netDisplay = document.getElementById('netDisplay') || resultCard;
  // ONE DECISION, TWO SOURCES: the observer answers for the layout viewport; with the soft keyboard up
  // (`_keyboardUp`, set by `_pinSticky` below) the VISUAL viewport answers instead — `stickyBarShows` holds
  // the rule. Without visualViewport the keyboard is never "up" here and the observer alone decides.
  const _vv = window.visualViewport || null;
  let _inLayoutView = true;
  let _keyboardUp = false;
  /** @type {Element|null} The field already moved clear of the bar, this time it was focused. */
  let _clearedFor = null;
  const _apply = () => {
    const visual = _keyboardUp && _vv ? { top: _vv.offsetTop, height: _vv.height } : null;
    const show = stickyBarShows({ inLayoutView: _inLayoutView, keyboardUp: _keyboardUp,
      figure: visual ? netDisplay.getBoundingClientRect() : null, visual });
    stickyBar.classList.toggle('visible', show);
    document.body.classList.toggle('sticky-active', show);
    // A BAR OVER THE KEYS MUST NOT COVER THE BOX BEING TYPED IN. iOS scrolls a focused field to
    // just above the keyboard — which is where the pinned bar now sits — so move the page by the
    // difference (`scrollToClearBar`). ONCE per field per focus: a member who then scrolls it back
    // under the bar on purpose is not fought, and the scroll this causes cannot re-trigger it.
    const f = document.activeElement;
    if (!show || !visual || !f || f === _clearedFor || !/^(INPUT|TEXTAREA|SELECT)$/.test(f.tagName)) return;
    const dy = scrollToClearBar({ field: f.getBoundingClientRect(), visual, barHeight: stickyBar.offsetHeight });
    if (dy > 0) { _clearedFor = f; window.scrollBy(0, dy); }
  };
  // rAF wrapper prevents class-toggle flicker during iOS momentum scroll, where
  // IntersectionObserver can fire repeatedly within a single frame — coalesced, so a burst of
  // observer and scroll callbacks is one decision per frame.
  let _queued = false;
  const _applySoon = () => {
    if (_queued) return;
    _queued = true;
    requestAnimationFrame(() => { _queued = false; _apply(); });
  };
  const obs = new IntersectionObserver(([entry]) => {
    _inLayoutView = entry.isIntersecting;
    _applySoon();
  }, { threshold: 0, rootMargin: `-${TOP_INSET}px 0px 0px 0px` });
  obs.observe(netDisplay);
  // PIN the sticky bar to the top of the iOS soft keyboard — hiding it WAS the staff-reported "pay total is
  // slow to update on iOS". iOS anchors position:fixed to the LAYOUT viewport, which the keyboard does not
  // shrink, so a fixed-bottom bar sits behind the keyboard; Android resizes the viewport, so the bar rides
  // above it. This gives iOS the same by translating the bar up by the visual-viewport gap (glued on vv
  // resize AND scroll — iOS pans the visual viewport while the keyboard is open). Needs real-iOS
  // verification.
  if (_vv) {
    let _inputFocused = false;
    let _baseVVH = _vv.height;
    const _pinSticky = () => {
      const keyboardUp = window.matchMedia('(pointer: coarse)').matches
          && _inputFocused && (_baseVVH - _vv.height) > 120;
      _keyboardUp = keyboardUp;
      stickyBar.classList.toggle('keyboard-up', keyboardUp);
      // The desktop rule centres the bar with translateX(-50%); an iPad soft keyboard can
      // satisfy both, so compose rather than replace — a bare translateY would throw the
      // bar to the left edge for exactly that user.
      const _centred = window.matchMedia('(min-width: 1024px)').matches ? 'translateX(-50%) ' : '';
      stickyBar.style.transform = keyboardUp
        ? `${_centred}translateY(-${Math.max(0, window.innerHeight - _vv.height - _vv.offsetTop)}px)`
        : '';
      _apply();   // the keyboard moved, so the visible area did: re-decide in the same frame as the pin
    };

    document.addEventListener('focusin', e => {
      _inputFocused = /^(INPUT|TEXTAREA|SELECT)$/.test(/** @type {Element} */ (e.target).tagName);
      // Field to field with the keyboard already up: no viewport event may follow (the new box can
      // already be in view, under the bar), so look at it now.
      if (_keyboardUp) _applySoon();
    });
    // With the keyboard up, scrolling the PAGE moves the figure in and out of the visible area
    // without the observer noticing — the figure can stay inside the layout viewport throughout.
    window.addEventListener('scroll', () => { if (_keyboardUp) _applySoon(); }, { passive: true });

    document.addEventListener('focusout', () => {
      _inputFocused = false;
      _clearedFor = null;
      // Defer BOTH the keyboard-up removal AND the baseline rebase behind the same !_inputFocused check.
      // Moving from one field to the next fires focusout→focusin, the keyboard never goes down, and no
      // visualViewport 'resize' re-adds keyboard-up — so an unconditional removal re-showed the bar floating
      // over the active field while tabbing between hours fields. Rebasing _baseVVH only when the keyboard is
      // genuinely down is the other guard. (Both can only skip a bad update; needs real-iOS verification.)
      setTimeout(() => {
        if (!_inputFocused) {
          _baseVVH = _vv.height;
          _pinSticky();
        }
      }, 300);
    });

    // Touch devices only (checked inside _pinSticky): the >120px shrink heuristic detects the SOFT keyboard.
    // On desktop a window resize or docked DevTools with an input focused is not a keyboard and must not move
    // the bar.
    _vv.addEventListener('resize', _pinSticky, { passive: true });
    _vv.addEventListener('scroll', _pinSticky, { passive: true });
  }
  // ONE TAP WITH THE KEYPAD UP: the bar matters most while a field is being typed in, exactly when iOS
  // cancels its click (the keyboard's dismissal shifts the viewport), so it goes through the calculator's
  // guarded tap (`wireIosTap`, paycalc-inputs.js), letting go of the field first as a native tap would.
  // Instant under prefers-reduced-motion, as Admin's, Operations' and New CEA Link's scrolls already were.
  const goToResult = () => resultCard.scrollIntoView({
    behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
  wireIosTap(stickyBar, goToResult, { releaseFocus: true });
  stickyBar.addEventListener('keydown', e => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault(); // Space must not also scroll the page
      goToResult();
      // Focus goes WITH the scroll (review, 21 Nov 2026): the bar hides once the £ is on screen, and a
      // keyboard user was left focused on a control that had gone. The figure takes focus but stays
      // out of the Tab order (-1), and the scroll above is the only movement.
      const figure = document.getElementById('netDisplay');
      if (figure) { figure.tabIndex = -1; figure.focus({ preventScroll: true }); }
    }
  });
}

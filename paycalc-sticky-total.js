// @ts-check
/**
 * paycalc-sticky-total.js — the bar that keeps the take-home figure on screen.
 *
 * Inputs: whether the result figure is in the viewport (IntersectionObserver), whether a field is focused, and where
 * the visual viewport sits. Outputs: whether `#stickyTotal` shows, how far up it is translated, the height the page's
 * foot reserves for it (`--pc-sticky-h`), and, with the keyboard up, a scroll that moves the field being typed in clear
 * of it. The figure inside it is `calculate()`'s; nothing here touches money or storage.
 *
 * ── EASY TO BREAK ── Each guard below answers a real iOS behaviour, and none is reproducible in headless or e2e:
 * visual-viewport keyboard behaviour needs a real device.
 *
 *   · NO pagehide-disconnect: the init never re-runs after a bfcache thaw, so disconnecting on navigate-away freezes
 *     the bar over the footer after any Back/Forward.
 *   · The bar is PINNED above the iOS keyboard, never hidden behind it: hidden, staff read the pay total as slow to
 *     update.
 *   · focusout defers BOTH the keyboard-up removal and the baseline rebase behind the same check, because moving
 *     between fields fires focusout→focusin and the keyboard never goes down.
 *   · The translate COMPOSES with the desktop centring rule (an iPad soft keyboard satisfies both).
 *   · With the keyboard up, the VISUAL viewport decides whether the bar shows, not the observer.
 */

import { wireIosTap } from './paycalc-inputs.js';
import { scrollMotion } from './card-collapse.js';

/** The figure counts as on screen from this far below the top edge — one number for the observer's rootMargin and
 *  `stickyBarShows`, so they cannot disagree. */
const TOP_INSET = 8;
/** The gap kept between a field being typed in and the top of the bar pinned above the keyboard. */
const FIELD_GAP = 8;

/**
 * Whether the take-home bar shows. PURE.
 *
 * With the keyboard DOWN the observer's answer is the truth. With it UP it is not: the keyboard covers the bottom of
 * the layout viewport without shrinking it, so a figure "in view" can sit behind the keys. Then the figure counts as
 * seen only where it overlaps the VISUAL viewport. Both rects are in layout-viewport coordinates.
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
 * How far to scroll so the field being typed in sits clear of the bar pinned above the keyboard. PURE. Never so far
 * that the field's own top leaves the visible area.
 *
 * @param {{ field: { top: number, bottom: number }, visual: { top: number, height: number },
 *           barHeight: number }} a  rects in layout-viewport coordinates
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
  // The bar runs at every width: it is the ONLY thing keeping the take-home £ in view while scrolling (the result card
  // is not sticky; .claude/rules/paycalc.md → Layout decisions).
  if (stickyBar.dataset.obsInit) return;
  stickyBar.dataset.obsInit = '1';
  // THE PAGE'S FOOT RESERVES THE BAR'S MEASURED HEIGHT: at larger text it wraps to 146–177px, and a fixed reserve would
  // leave the disclaimer under it. A hidden bar measures 0 and keeps the last height; the CSS has a floor until then.
  if ('ResizeObserver' in window) {
    new ResizeObserver(() => {
      const h = stickyBar.offsetHeight;
      if (h) document.documentElement.style.setProperty('--pc-sticky-h', `${h}px`);
    }).observe(stickyBar);
  }
  // The £ figure, not the whole card. The bar shows whenever it is OFF-SCREEN IN EITHER DIRECTION: the result sits
  // below Hours on mobile, so "scrolled off the top only" would hide the bar while hours are being entered.
  const netDisplay = document.getElementById('netDisplay') || resultCard;
  // Without visualViewport the keyboard is never "up" here and the observer alone decides.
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
    // iOS scrolls a focused field to just above the keyboard, where the pinned bar now sits, so move the page by the
    // difference. ONCE per field per focus: a member who scrolls it back under the bar on purpose is not fought.
    const f = document.activeElement;
    if (!show || !visual || !f || f === _clearedFor || !/^(INPUT|TEXTAREA|SELECT)$/.test(f.tagName)) return;
    const dy = scrollToClearBar({ field: f.getBoundingClientRect(), visual, barHeight: stickyBar.offsetHeight });
    if (dy > 0) { _clearedFor = f; window.scrollBy(0, dy); }
  };
  // One decision per frame: the observer can fire repeatedly within one during iOS momentum scroll, and flicker.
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
  // PIN the bar to the top of the iOS soft keyboard. iOS anchors position:fixed to the LAYOUT viewport, which the
  // keyboard does not shrink, so a fixed-bottom bar sits behind it; Android resizes the viewport. Glued on
  // visualViewport resize AND scroll: iOS pans the visual viewport while the keyboard is open.
  if (_vv) {
    let _inputFocused = false;
    let _baseVVH = _vv.height;
    const _pinSticky = () => {
      const keyboardUp = window.matchMedia('(pointer: coarse)').matches
          && _inputFocused && (_baseVVH - _vv.height) > 120;
      _keyboardUp = keyboardUp;
      stickyBar.classList.toggle('keyboard-up', keyboardUp);
      // The desktop rule centres the bar with translateX(-50%), and an iPad soft keyboard can satisfy both: a bare
      // translateY would throw the bar to the left edge.
      const _centred = window.matchMedia('(min-width: 1024px)').matches ? 'translateX(-50%) ' : '';
      stickyBar.style.transform = keyboardUp
        ? `${_centred}translateY(-${Math.max(0, window.innerHeight - _vv.height - _vv.offsetTop)}px)`
        : '';
      _apply();   // the keyboard moved, so the visible area did: re-decide in the same frame as the pin
    };

    document.addEventListener('focusin', e => {
      _inputFocused = /^(INPUT|TEXTAREA|SELECT)$/.test(/** @type {Element} */ (e.target).tagName);
      // Field to field with the keyboard already up may fire no viewport event, so look at it now.
      if (_keyboardUp) _applySoon();
    });
    // With the keyboard up, scrolling moves the figure in and out of the visible area without the observer noticing.
    window.addEventListener('scroll', () => { if (_keyboardUp) _applySoon(); }, { passive: true });

    document.addEventListener('focusout', () => {
      _inputFocused = false;
      _clearedFor = null;
      // BOTH wait behind the same !_inputFocused check: moving from one field to the next fires focusout→focusin with
      // no viewport 'resize' to re-add keyboard-up, so an unconditional removal drops the bar over the active field.
      setTimeout(() => {
        if (!_inputFocused) {
          _baseVVH = _vv.height;
          _pinSticky();
        }
      }, 300);
    });

    // Touch devices only (checked inside _pinSticky): on desktop a window resize with an input focused is not a
    // keyboard.
    _vv.addEventListener('resize', _pinSticky, { passive: true });
    _vv.addEventListener('scroll', _pinSticky, { passive: true });
  }
  // ONE TAP WITH THE KEYPAD UP: iOS cancels the bar's click as the keyboard's dismissal shifts the viewport, so it goes
  // through the guarded tap (`wireIosTap`), letting go of the field first.
  // FOCUS GOES WITH the scroll, whatever pressed it (a screen reader's press is a click): the bar hides once the £ is on
  // screen, and focus left on it would be lost. The figure stays out of the Tab order (-1).
  const goToResult = () => {
    resultCard.scrollIntoView({ behavior: scrollMotion(), block: 'start' });
    const figure = document.getElementById('netDisplay');
    if (figure) { figure.tabIndex = -1; figure.focus({ preventScroll: true }); }
  };
  wireIosTap(stickyBar, goToResult, { releaseFocus: true });
  stickyBar.addEventListener('keydown', e => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault(); // Space must not also scroll the page
      goToResult();
    }
  });
}

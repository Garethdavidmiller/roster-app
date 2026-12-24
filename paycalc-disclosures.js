// @ts-check
/**
 * paycalc-disclosures.js — the Pay page's button-and-panel disclosures: ONE open/close core.
 *
 * Not the collapsible CARDS (overlay.js → initCardCollapse), or when a disclosure opens itself (paycalc-app.js). The
 * disclaimer and the payslip check's extra lines are not built on the core; each keeps its own few lines.
 *
 * One rule: the button's `aria-expanded` follows the panel, on the click AND on a programmatic open. The arrow is never
 * written: `.disclosure-arrow` is turned BY `aria-expanded`, so what is drawn cannot disagree with what is said.
 * Tests: paycalc-disclosures.test.mjs.
 */

/**
 * @typedef {{ onToggle?: (open: boolean, body: HTMLElement) => void }} DisclosureOpts
 *   onToggle — anything else that follows the panel (a label's words, a measured height)
 */

/**
 * Set a disclosure to a SPECIFIC open state, keeping `aria-expanded` in step. Idempotent.
 * @param {string} btnId @param {string} bodyId @param {boolean} open @param {DisclosureOpts} [opts]
 */
export function setDisclosure(btnId, bodyId, open, opts = {}) {
  const btn  = /** @type {HTMLElement|null} */ (document.getElementById(btnId));
  const body = /** @type {HTMLElement|null} */ (document.getElementById(bodyId));
  if (!btn || !body) return;
  body.classList.toggle('open', open);
  btn.classList.toggle('open', open);
  btn.setAttribute('aria-expanded', String(open));
  opts.onToggle?.(open, body);
}

/**
 * Toggle a disclosure (the click path).
 * @param {string} btnId @param {string} bodyId @param {DisclosureOpts} [opts]
 */
function toggleDisclosure(btnId, bodyId, opts = {}) {
  const body = /** @type {HTMLElement|null} */ (document.getElementById(bodyId));
  if (!body) return;
  setDisclosure(btnId, bodyId, !body.classList.contains('open'), opts);
}

/** Hours "more options": the label is CONSTANT; only the arrow turns. */
export function toggleHoursExtra() { toggleDisclosure('hoursShowMore', 'hoursExtra'); }

/** The HPP card's calculation details; the label says what a press will do. */
export function toggleHppNote() {
  toggleDisclosure('hppToggleBtn', 'hppNoteBody', {
    onToggle: open => {
      const l = document.getElementById('hppToggleBtnLabel');
      if (l) l.textContent = open ? 'Hide calculation details ' : 'How is this calculated? ';
    },
  });
}

/** The result card's full breakdown. */
export function toggleBD() { toggleDisclosure('bdBtn', 'bdBody'); }

/** The back-pay card's breakdown: max-height from the rendered height, past the CSS cap; cleared on close to animate
 *  shut. */
export function toggleBpBreakdown() {
  toggleDisclosure('bpBreakdownBtn', 'backPayRows', {
    onToggle: (open, body) => {
      body.style.maxHeight = open ? `${body.scrollHeight}px` : '';
      _bpWatch?.disconnect();
      _bpWatch = null;
      if (open && typeof ResizeObserver === 'function') {
        _bpWatch = new ResizeObserver(refitBpBreakdown);
        _bpWatch.observe(body);
      }
    },
  });
}

/**
 * The open breakdown's size, watched: a turned phone rewraps the rows, and a height measured at the old width clips the
 * last. The PANEL, not the window's `resize`: past 1200px the cards move into columns after that event.
 * @type {ResizeObserver|null}
 */
let _bpWatch = null;

/** Give the open back-pay breakdown the height its rows need NOW. */
function refitBpBreakdown() {
  const body = document.getElementById('backPayRows');
  if (body?.classList.contains('open')) body.style.maxHeight = `${body.scrollHeight}px`;
}

/**
 * The payslip check's extra lines ("Compare more payslip lines"): plain aria-expanded/hidden, no state class. Restoring
 * saved figures opens it too (writeFormData).
 */
export function toggleActualMore() {
  const _b = /** @type {HTMLButtonElement} */ (document.getElementById('actualMoreBtn'));
  const _w = document.getElementById('actualMoreWrap');
  const _open = _b.getAttribute('aria-expanded') === 'true';
  _b.setAttribute('aria-expanded', _open ? 'false' : 'true');
  if (_w) _w.hidden = _open;
}

/** The disclaimer's More/Less: an inline span with no state class, so not the core above. */
export function toggleDisclaimer() {
  const extra  = /** @type {HTMLElement} */ (document.getElementById('disclaimerExtra'));
  const toggle = /** @type {HTMLElement} */ (document.getElementById('disclaimerToggle'));
  const label  = document.getElementById('disclaimerToggleLabel');
  const open   = extra.classList.toggle('open');
  if (label) label.textContent = open ? 'Less' : 'More';
  toggle.setAttribute('aria-expanded', String(open));
}

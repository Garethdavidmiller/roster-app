// @ts-check
/**
 * calendar-month-head.js — the month heading's controls as the page lives: the real ‹ › and name picker in the
 * month on screen, inert copies in every other month panel, and the name's line stacked only when it cannot fit.
 * The Calendar's and the Links Selector's. calendar-renderer.js (`createCalendarHeader`) draws the heading;
 * index-loading.css draws each state.
 *
 * ── THE REAL CONTROLS IN THE MONTH ON SCREEN, COPIES EVERYWHERE ELSE ──
 * The month is redrawn on every change, a swipe builds the months either side, and the member's stored copy
 * (`#calendarSnapshot`, calendar-own-copy.js) is drawn while sign-in is checked. So every heading is drawn with an
 * empty place for each control (`.sp-slot`), and:
 * - every place gets an INERT COPY (`ghost`), so a month waiting beside the screen slides in looking right;
 * - only the panel ON SCREEN gets the REAL controls, moved with their ids, handlers and labels, so every key, swipe
 *   and test that finds them by id still does;
 * - moving them runs `afterMove` (the Calendar's `updateNavButtonState`): the page sets their first/last-month
 *   state while they are, for that moment, out of the page;
 * - a control that had the keyboard's focus is given it back.
 * A MutationObserver answers each drawing before it is painted, and takes its own moves off the queue.
 *
 * ── THE NAME'S LINE STACKS ONLY WHEN IT CANNOT FIT (owner decision: "All longer names are dropping the cea weeks
 * to the next line, which looks bad") ──
 * Only where the sheet's width is too narrow (a 320px phone, larger text) do the weeks go under the name, centred
 * and without the dot (`sp-stack`). Measured from the parts' own widths, so the answer does not depend on the
 * current layout.
 */

/**
 * A copy of a control: looks the same, does nothing, is never focused.
 * @param {HTMLElement} real @param {string} slot @returns {HTMLElement}
 */
export function ghost(real, slot) {
    const g = /** @type {HTMLElement} */ (real.cloneNode(true));
    g.removeAttribute('id');
    for (const d of g.querySelectorAll('[id]')) d.removeAttribute('id');
    g.classList.add('sp-ghost');
    g.dataset.slot = slot;
    g.setAttribute('aria-hidden', 'true');
    g.setAttribute('inert', '');
    return g;
}

/**
 * @typedef {{ prev: HTMLElement|null, next: HTMLElement|null, name?: HTMLElement|null, back?: HTMLElement|null }}
 *   MonthControls
 *   the real controls: the arrows and, on the Calendar, the name picker's group and the way back to this month
 *   (placed only on another month, so on this one the button is out of the page)
 */

/**
 * Fill one heading's empty places with inert copies. A control the page lacks gets a plain stand-in, so the grid
 * keeps its three columns. A filled heading is left alone.
 * @param {Element} heading a `.calendar-header`
 * @param {MonthControls} o
 */
export function fillHeading(heading, o) {
    for (const slot of heading.querySelectorAll('.sp-slot[data-slot]')) {
        const name = /** @type {HTMLElement} */ (slot).dataset.slot ?? '';
        const real = /** @type {HTMLElement|null|undefined} */ (/** @type {Record<string, HTMLElement|null|undefined>} */ (o)[name]);
        if (real) { slot.replaceWith(ghost(real, name)); continue; }
        const plain = document.createElement('span');
        plain.className = 'sp-ghost';
        slot.replaceWith(plain);
    }
}

/**
 * Every heading filled, the real controls in the panel on screen, and each name's line fitted.
 * @param {MonthControls & { lastFocus: { el: Element|null }, afterMove?: () => void, doc?: Document, fit?: (root: Element|null) => void }}
 *   o
 *   `fit` fits the name lines: at once by default; the page's watcher passes one that waits for the frame.
 */
export function placeMonthControls(o) {
    const doc = o.doc ?? document;
    const copy = doc.getElementById('calendarSnapshot');
    if (copy) {
        for (const h of copy.querySelectorAll('.calendar-container > .calendar-header')) fillHeading(h, o);
        nameTheCopy(copy);
        (o.fit ?? stackNameLines)(copy);
    }
    const display = doc.getElementById('calendarDisplay');
    if (!display) return;
    for (const h of display.querySelectorAll(':scope > .calendar-container > .calendar-header')) fillHeading(h, o);
    const live = /** @type {HTMLElement|null} */ (display.querySelector(':scope > .calendar-container:not(.carousel-panel)'));
    if (!live) return;
    let moved = false;
    for (const [slot, real] of /** @type {[string, HTMLElement|null|undefined][]} */ ([['prev', o.prev], ['next', o.next], ['name', o.name], ['back', o.back]])) {
        const g = live.querySelector(`.sp-ghost[data-slot="${slot}"]`);
        if (real && g && !live.contains(real)) {
            g.replaceWith(real);
            moved = true;
        }
    }
    (o.fit ?? stackNameLines)(display);
    if (!moved) return;
    o.afterMove?.();
    // THE WAY BACK, once pressed, is gone: this month draws no place for it. The keyboard goes to Next beside it
    // rather than being dropped to the page.
    const want = o.lastFocus.el === o.back && !o.back?.isConnected ? o.next : o.lastFocus.el;
    if (want && want.isConnected && (!doc.activeElement || doc.activeElement === doc.body)
        && (want === o.prev || want === o.next || want === o.back || o.name?.contains(want))) {
        /** @type {HTMLElement} */ (want).focus({ preventScroll: true });
    }
}

/**
 * Write the stored copy's name into its inert name picker: the copy is drawn before the picker has its names, and
 * would read "Choose your name" over the member's own month. The days carry whose it is.
 * @param {Element} copy `#calendarSnapshot`
 */
export function nameTheCopy(copy) {
    const who = copy.querySelector('.calendar-day[data-detail-who]')?.getAttribute('data-detail-who');
    if (!who) return;
    for (const face of copy.querySelectorAll('.sp-ghost[data-slot="name"] :is(.fieldpick-face, .fieldpick-sizer)')) {
        if (face.textContent !== who) face.textContent = who;
    }
}

/**
 * Stack each name's line that cannot fit (see the header).
 * @param {Element|null} root the month panels' parent
 */
export function stackNameLines(root) {
    for (const s of root?.querySelectorAll('.calendar-header .sp-sub') ?? []) {
        if (!s.clientWidth) continue;   // a hidden panel: nothing to measure
        const parts = [...s.children].filter(c => c instanceof HTMLElement && getComputedStyle(c).display !== 'none' && c.textContent?.trim());
        if (parts.length < 2) continue;   // the name alone
        const gap = parseFloat(getComputedStyle(s).columnGap) || 0;
        const need = parts.reduce((w, c) => w + /** @type {HTMLElement} */ (c).scrollWidth, 0) + gap * (parts.length - 1);
        s.classList.toggle('sp-stack', need > s.clientWidth);
    }
}

/**
 * Start it: once, before the page's first month is drawn.
 * @param {MonthControls & { afterMove?: () => void, doc?: Document }} controls
 */
export function initMonthHeads(controls) {
    const doc = controls.doc ?? document;
    const win = doc.defaultView ?? window;
    /** The last element that had the keyboard's focus. @type {{ el: Element|null }} */
    const lastFocus = { el: null };
    // Out of the controls row at once: that row shows on a first run, and this month's heading has no place for it.
    controls.back?.remove();
    doc.addEventListener('focusin', e => { lastFocus.el = /** @type {Element} */ (e.target); });
    // ONE MEASURE A FRAME. Fitting measures, and doing that on every change forced a layout each time start-up
    // touched the page, holding the stored copy behind the splash. The controls move at once; the fitting waits for
    // the frame, which runs before that frame is painted, so nothing is seen unfitted.
    let fitQueued = false;
    const fit = () => {
        if (fitQueued) return;
        fitQueued = true;
        win.requestAnimationFrame(() => {
            fitQueued = false;
            stackNameLines(doc.getElementById('calendarSnapshot'));
            stackNameLines(doc.getElementById('calendarDisplay'));
        });
    };
    const place = () => {
        try { placeMonthControls({ ...controls, lastFocus, doc, fit }); } catch (err) { console.error('[calendar] the month\'s heading:', err); }
    };
    place();
    // WATCHED ONLY WHERE A MONTH CAN BE DRAWN: all of `body` would run this on every tooltip, announcement and
    // drawer change. The two places are `#calendarDisplay` and the stored copy, which the lock slot mounts as a
    // child of its host (calendar-lock-slot.js).
    const seen = new MutationObserver(() => { place(); seen.takeRecords(); });
    const display = doc.getElementById('calendarDisplay');
    if (display) seen.observe(display, { childList: true, subtree: true, characterData: true });
    seen.observe(doc.querySelector('.container') ?? doc.body, { childList: true });
    // BOTH places: the stored copy can stay up for as long as a train has no signal, and the phone may be turned.
    win.addEventListener('resize', fit);
}

// @ts-check
/**
 * calendar-month-head.js — what the month's heading does as the page lives: the real ‹ › and name picker in the month
 * on screen, inert copies of them in every other month panel, and the name's line stacked only when it cannot fit.
 * The Calendar's, and the Links Selector's, which draws its month with the Calendar's own builders.
 *
 * Owns the run-time decisions the render code cannot make, each from what the page is NOW. With the Calendar Satin
 * only (docs/SATIN_ONLY_PLAN.md 2.11) they are the Calendar's own. The heading's shape is drawn by the render code
 * (calendar-renderer.js → createCalendarHeader: the arrows' places either side of the title, the name and the weeks on
 * the quiet line beneath); index-loading.css draws each state. It writes no data.
 *
 * ── THE REAL CONTROLS IN THE MONTH ON SCREEN, COPIES EVERYWHERE ELSE ─────────────────────────────────────────────────
 *
 * The month is redrawn on every change (calendar-app.js → renderCalendar empties `#calendarDisplay`), a swipe builds the
 * months either side, and the member's stored copy (`#calendarSnapshot`, calendar-own-copy.js) is drawn in the lock
 * slot while sign-in is checked. So every heading is drawn with an empty place for each control (`.sp-slot`), and:
 *   · every place gets an INERT COPY of its control (`ghost`): it looks the same, does nothing and is never focused, so
 *     a month waiting beside the screen slides in looking right;
 *   · only the panel ON SCREEN gets the REAL controls, moved with their ids, handlers and labels, so every key, swipe and
 *     test that finds them by id still does. They left a panel the page has just discarded, so nothing loses them;
 *   · putting the real arrows back runs `afterMove` (the Calendar's `updateNavButtonState`): the page sets their
 *     first/last-month state in the same step that redraws the month, while they are, for that moment, out of the page;
 *   · a control that had the keyboard's focus when the month was redrawn has it given back.
 * A MutationObserver answers each drawing before it is painted (its callback runs at the microtask checkpoint after the
 * change), and takes its own moves off the queue rather than answering them.
 *
 * ── THE NAME'S LINE STACKS ONLY WHEN IT CANNOT FIT (owner decision: "All longer names are dropping the cea weeks to
 * the next line, which looks bad") ──
 * "C. Francisco-Charles ▾ · CEA Weeks 10–14" wrapped and left its "·" hanging. The line has the sheet's width; where even
 * that is too narrow — a 320px phone, larger text — the weeks go under the name, centred, and the dot goes (`sp-stack`).
 * Measured from the parts' own widths, so it answers the same whichever way the line is laid out now; asked again on
 * every drawing and when the window changes size.
 */

/** A copy of a control for a month waiting beside the screen: looks the same, does nothing, is never focused.
 *  @param {HTMLElement} real @param {string} slot @returns {HTMLElement} */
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
 * @typedef {{ prev: HTMLElement|null, next: HTMLElement|null, name?: HTMLElement|null, back?: HTMLElement|null }} MonthControls
 *   the real controls: the arrows and, on the Calendar, the name picker's group and the way back to this month (its place
 *   is drawn only on another month, so on this one the button is out of the page)
 */

/**
 * Fill one heading's empty places with inert copies of the controls. A place whose control the page lacks gets the
 * plain stand-in, so the grid keeps its three columns. Leaves a filled heading alone.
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
 * Every month panel's heading filled, the real controls in the panel on screen, and each name's line fitted.
 * @param {MonthControls & { lastFocus: { el: Element|null }, afterMove?: () => void, doc?: Document, fit?: (root: Element|null) => void }} o
 *   `fit` fits the name lines (default: at once, `stackNameLines`); the page's watcher passes one that waits for the frame.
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
    // THE WAY BACK, PRESSED, HAS NOTHING LEFT TO DO AND IS GONE: this month draws no place for it. A keyboard that pressed it
    // goes to Next, the control beside where the reader is, rather than being dropped to the page.
    const want = o.lastFocus.el === o.back && !o.back?.isConnected ? o.next : o.lastFocus.el;
    if (want && want.isConnected && (!doc.activeElement || doc.activeElement === doc.body)
        && (want === o.prev || want === o.next || want === o.back || o.name?.contains(want))) {
        /** @type {HTMLElement} */ (want).focus({ preventScroll: true });
    }
}

/**
 * The stored copy's name, written into its inert copy of the name picker. The copy is drawn before the picker has its
 * names, so the picker's copy read "Choose your name" over the member's own month; the month's days carry whose it is.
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
 * Stack each name's line that cannot fit (the header says how).
 * @param {Element|null} root the month panels' parent
 */
export function stackNameLines(root) {
    for (const s of root?.querySelectorAll('.calendar-header .sp-sub') ?? []) {
        if (!s.clientWidth) continue;   // not laid out (a hidden panel): nothing to measure
        const parts = [...s.children].filter(c => c instanceof HTMLElement && getComputedStyle(c).display !== 'none' && c.textContent?.trim());
        if (parts.length < 2) continue;   // the name alone: nothing to part it from
        const gap = parseFloat(getComputedStyle(s).columnGap) || 0;
        const need = parts.reduce((w, c) => w + /** @type {HTMLElement} */ (c).scrollWidth, 0) + gap * (parts.length - 1);
        s.classList.toggle('sp-stack', need > s.clientWidth);
    }
}

/**
 * Start it: once, from the page's coordinator, before its first month is drawn. Placed now, then again after every
 * drawing and on every change of the window's width.
 * @param {MonthControls & { afterMove?: () => void, doc?: Document }} controls
 */
export function initMonthHeads(controls) {
    const doc = controls.doc ?? document;
    const win = doc.defaultView ?? window;
    /** The last element that had the keyboard's focus. @type {{ el: Element|null }} */
    const lastFocus = { el: null };
    // Out of the controls row at once: that row is drawn on a first run, and this month's heading has no place for it.
    controls.back?.remove();
    doc.addEventListener('focusin', e => { lastFocus.el = /** @type {Element} */ (e.target); });
    // ONE MEASURE A FRAME. The watcher hears every change to the page, and the name lines are fitted by measuring them; done
    // on every change, that forced a layout each time start-up touched the page, and the stored copy waited longer behind
    // the splash (2.11; with nav-panel.js's first refresh moved after the first frame, 128ms → 103ms in the instant-copy
    // check, e2e/satin-pages.spec.js). The controls still move at once; the fitting waits for the frame, which runs before
    // that frame is painted, so nothing is seen unfitted.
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
    // WATCHED WHERE A MONTH CAN BE DRAWN, NOT THE WHOLE PAGE: on all of `body` this would
    // run on every tooltip's words, every announcement and every drawer change. A month is drawn in two places only: the
    // months in `#calendarDisplay`, and the stored copy, which the lock slot mounts as a child of its host
    // (calendar-lock-slot.js) and fills in the same step, before this hears of it.
    const seen = new MutationObserver(() => { place(); seen.takeRecords(); });
    const display = doc.getElementById('calendarDisplay');
    if (display) seen.observe(display, { childList: true, subtree: true, characterData: true });
    seen.observe(doc.querySelector('.container') ?? doc.body, { childList: true });
    // A change of size refits BOTH places a month is drawn: the stored copy stays up under the no-connection card for as
    // long as a train has no signal, and a phone turned meanwhile must not keep its old stacking there.
    win.addEventListener('resize', fit);
}

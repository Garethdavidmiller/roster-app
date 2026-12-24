// @ts-check
/**
 * card-collapse.js — a card's collapsible header, and the deep link that opens a collapsed card by name.
 *
 * A card is not an overlay, so these live apart from overlay.js, which re-exports them (every page's `import
 * … from './overlay.js'` is unchanged). No imports, and no browser global read at load — only inside a call —
 * so the module loads in Node, where `card-collapse.test.mjs` drives the deep link and `overlay.test.mjs` the toggle.
 */

/**
 * Wire up a collapsible card header: clicking it toggles .open on the body and (optionally) the chevron, with
 * keyboard (Enter/Space) and ARIA support. Safe before the page is fully loaded — a no-op if the header or
 * body is not found.
 * @param {string} headerId   - id of the clickable header element
 * @param {string} bodyId     - id of the collapsible body element
 * @param {string} [chevronId] - optional id of the ▾ chevron element (may be
 *   the headerId itself when the open state lives on the header)
 * @param {Function} [onToggle] - optional callback invoked with the new open
 *   state after every toggle (e.g. pre-fill fields when a card opens)
 */
export function initCardCollapse(headerId, bodyId, chevronId, onToggle) {
    const header  = document.getElementById(headerId);
    const body    = document.getElementById(bodyId);
    // A no-op handle rather than `undefined`, so a caller that wants to open the card later does
    // not have to guard every call site against a card that was not on the page.
    if (!header || !body) return { setOpen() {} };

    // The element whose `.open` class drives the chevron's rotation — the card's chevron span, or the
    // header itself when a caller passes its id.
    const stateEl = chevronId ? document.getElementById(chevronId) : null;

    // The FOCUSABLE toggle control. A card header often contains a Tips/Help <button>, so making the whole
    // header the toggle (role="button") would nest one interactive control in another — WCAG
    // "nested-interactive". So a dedicated chevron/arrow is the control and the header stays non-interactive;
    // the header is the control ONLY when there is no separate affordance at all.
    let control = (stateEl && stateEl !== header) ? stateEl : null;
    if (!control && typeof header.querySelector === 'function') {
        control = /** @type {HTMLElement|null} */ (header.querySelector('.collapse-chevron'));
    }
    const headerIsControl = !control;
    if (headerIsControl) control = header;
    const ctrl = /** @type {HTMLElement} */ (control);

    // ARIA + keyboard reachability on the CONTROL (never on a header that wraps another control).
    const ctag = ctrl.tagName;
    if (ctag !== 'BUTTON' && ctag !== 'A') {
        ctrl.setAttribute('role', 'button');
        if (!ctrl.hasAttribute('tabindex')) ctrl.setAttribute('tabindex', '0');
    }
    if (!ctrl.hasAttribute('aria-controls')) ctrl.setAttribute('aria-controls', bodyId);
    // Give a bare chevron/arrow an accessible name from the card title ("Toggle Work Email"). A heading
    // first, FALLING BACK to the header itself — some sub-cards title with a <span> (admin's "Recorded Annual
    // Leave dates" cards), and their chevron's only name would be "▾". Clone and strip nested buttons (the
    // "?"), the chevron/arrow, hints and aria-hidden nodes, so the name is JUST the title.
    if (!headerIsControl && !ctrl.hasAttribute('aria-label') && typeof header.querySelector === 'function') {
        const src = header.querySelector('h1, h2, h3, h4') || header;
        let name = '';
        if (typeof src.cloneNode === 'function') {
            const clone = /** @type {HTMLElement} */ (src.cloneNode(true));
            clone.querySelectorAll('button, a, .collapse-chevron, .hint, [aria-hidden="true"]')
                .forEach(n => n.remove());
            name = (clone.textContent || '').replace(/\s+/g, ' ').trim();
        }
        if (name) ctrl.setAttribute('aria-label', `Toggle ${name}`);
    }

    /**
     * The ONE place a card's open state is written. `toggle()` and the returned `setOpen` both come through
     * here, because Settings decides a card's state AFTER the card is wired (its data arrives
     * asynchronously), and a second copy of these three lines is how `aria-expanded` ends up disagreeing with `.open`.
     * @param {boolean} open
     */
    function apply(open) {
        /** @type {HTMLElement} */ (body).classList.toggle('open', open);
        if (stateEl && stateEl !== body) stateEl.classList.toggle('open', open);
        ctrl.setAttribute('aria-expanded', String(open));
        if (typeof document.querySelectorAll === 'function') markFoldedRows();   // before the page's own answer, which may measure
        onToggle?.(open);
    }

    function toggle() {
        apply(!(/** @type {HTMLElement} */ (body).classList.contains('open')));
    }

    // Initialise aria-expanded from the current DOM state
    ctrl.setAttribute('aria-expanded', String(body.classList.contains('open')));

    ctrl.addEventListener('click', e => { /** @type {{ stopPropagation?: () => void }} */ (e).stopPropagation?.(); toggle(); });
    ctrl.addEventListener('keydown', e => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(); }
    });

    // Mouse convenience: a click anywhere on the header toggles too — EXCEPT on a nested interactive control
    // (the Tips/Help button, the chevron itself), which handles its own. Skipped when the header IS the
    // control, which already has the handler.
    if (!headerIsControl) {
        header.addEventListener('click', e => {
            const t = /** @type {any} */ (e).target;
            if (t && typeof t.closest === 'function' &&
                t.closest('button, a, [role="button"], input, select, textarea')) return;
            toggle();
        });
    }

    // Lets a caller set the state directly — Settings opens a card once it learns the setting
    // needs attention, which is after this ran. Same code path as a tap.
    return { setOpen: apply };
}

/**
 * FOLDED SECTIONS READ AS ONE LIST (SATIN_DESIGN_LANGUAGE.md §6.2): each folded card is marked `is-folded`, and the first and
 * last of a run of them `is-folded-first` / `is-folded-last`, so the list can round its ends (shared-cards.css, its `.is-folded` rules).
 * By script and not `:has()`: a run is of the cards on SCREEN — a hidden one between two does not break it — and which are
 * hidden no selector can ask. A fold made here (`apply`) marks them again itself; page-shell.js does when a page adds or
 * removes elements or changes a `hidden` or `aria-expanded` attribute, and at no other time. Only classes that changed are written.
 * @param {ParentNode} [root]
 */
export function markFoldedRows(root = document) {
    const cards = /** @type {HTMLElement[]} */ ([...root.querySelectorAll('.card, .content-card')]);
    const drawn = (/** @type {Element} */ e) => e.getClientRects().length > 0;
    const folded = new Set(cards.filter(c => {
        const chevron = c.querySelector(':scope > .card-header-toggle .collapse-chevron');
        return !!chevron && !chevron.classList.contains('open') && drawn(c);
    }));
    /** The next thing drawn on that side. @param {Element} c @param {'previousElementSibling'|'nextElementSibling'} side */
    const beside = (c, side) => { let n = c[side]; while (n && !drawn(n)) n = n[side]; return /** @type {HTMLElement|null} */ (n); };
    for (const c of cards) {
        const is = folded.has(c);
        const ends = { 'is-folded': is, 'is-folded-first': is && !folded.has(/** @type {HTMLElement} */ (beside(c, 'previousElementSibling'))),
                       'is-folded-last': is && !folded.has(/** @type {HTMLElement} */ (beside(c, 'nextElementSibling'))) };
        for (const [cls, on] of Object.entries(ends)) if (c.classList.contains(cls) !== on) c.classList.toggle(cls, on);
    }
}

/**
 * How long a card deep link keeps WATCHING for the page to move under it — not a delay before acting (the
 * corrections happen the moment the page grows: `openCardNamedByHash`), only when we stop listening. A
 * settled page fires no resizes, so watching costs nothing, and this is sized for the slowest device: growth
 * was still arriving ~3s in on a desktop WebKit.
 *
 * ── "STOP WHEN THE PAGE GOES QUIET" WAS TRIED HERE, AND IT IS WORSE ────────────────────
 * The obvious refinement — measure settling from the last thing that moved rather than from a clock — FAILED
 * a third of the time where this passed 12/12. The page grows in BURSTS, and the gap between the first layout
 * and the big one (~670ms) is longer than any quiet window worth having, so the watch ended moments before
 * the growth it existed for. Measured, and recorded because it is a natural idea to have twice.
 */
const DEEP_LINK_WATCH_MS = 4000;

/**
 * Open a collapsed card and bring it into view — through its header's own click, so `initCardCollapse` keeps
 * aria-expanded and the chevron in step and runs whatever the card does on opening (the Pay Calculator's
 * back-pay pre-fill). An open card is only scrolled to. The ONE way a link or button elsewhere on a page
 * opens a card; the deep link below starts with it.
 * @param {string} cardId @param {string} bodyId @param {string} toggleId the card's header
 * @param {{ smooth?: boolean, focusId?: string }} [o] a smooth scroll, and a field to put the cursor in
 * @returns {HTMLElement|null} the card, or null when the page has none
 */
export function openCard(cardId, bodyId, toggleId, { smooth = false, focusId } = {}) {
    const card = document.getElementById(cardId);
    if (!card) return null;
    if (!document.getElementById(bodyId)?.classList.contains('open')) {
        document.getElementById(toggleId)?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    }
    card.scrollIntoView(smooth ? { behavior: 'smooth', block: 'start' } : { block: 'start' });
    if (focusId) /** @type {HTMLElement|null} */ (document.getElementById(focusId))?.focus({ preventScroll: true });
    return card;
}

/**
 * Open a collapsed card when the page's URL fragment names it (`#<cardId>`), and keep it at the top of the
 * screen while the page finishes growing. Call it once the card's collapse is wired (`initCardCollapse`): it
 * opens the card through the same header click a tap would make. Used by the Pay Calculator's
 * `#payTransferCard` (linked from Settings) and the Calendar's Year to Date notice's `#payslipCard`. The
 * fragment IS the card's id, so with no script the browser's own jump still lands on its header.
 *
 * ── THE PAGE IS NOT FINISHED WHEN THIS RUNS, AND THAT IS THE WHOLE PROBLEM ──────────────────────
 * Measured on WebKit at 390×844: the document is ~2,230px tall when the first scroll runs and ~4,750px a
 * second later (the period band, the roster hint bar and the result card arrive late), so that scroll hits
 * the bottom of a page too short and leaves the card at y=1578; only a LATER scroll can finish the job.
 * A fixed delay is a RACE against a growth whose timing nothing controls — land before it and the correction
 * is a no-op, after which nothing tries again (a `setTimeout(…, 400)` lost about a third of the time in a
 * real browser, every time on CI). So the correction follows the GROWTH: a ResizeObserver on <body> fires
 * exactly when the layout that moves the card changes, however slow the device, and costs nothing once
 * settled. Repeated corrections are free: scrolling to a card already at the top is a no-op.
 * The cancel signal is a real GESTURE, not a scrollY delta: growing content above the card makes the
 * browser's scroll anchoring move scrollY, so a delta guard reads "the member scrolled" and suppresses the
 * very correction it exists to allow (measured: it left the card at y=681). Yanking the page under someone
 * already reading is worse than landing low, so the first gesture stops the corrections for good — as does
 * the end of the watch window.
 * @param {string} cardId    the card's element id, and the fragment that names it
 * @param {string} bodyId    its collapsible body
 * @param {string} toggleId  the header `initCardCollapse` wired
 * @param {() => Element|null} [landOn]  what in the card to hold in the middle of the screen, asked at each correction; null: the card's top
 * @returns {boolean} whether the fragment named this card (and it was on the page)
 */
export function openCardNamedByHash(cardId, bodyId, toggleId, landOn = () => null) {
    if (window.location.hash !== `#${cardId}`) return false;
    const card = openCard(cardId, bodyId, toggleId);
    if (!card) return false;

    let userMoved = false;
    /** @type {ResizeObserver | null} */ let observer = null;
    /** @type {any} */ let watch = null;
    // `pointerdown` too, as guide-chips.js has: a desktop scrollbar drag fires none of the other three.
    const gestures = ['pointerdown', 'wheel', 'touchstart', 'keydown'];
    const stop = () => {
        gestures.forEach(e => window.removeEventListener(e, mark));
        observer?.disconnect();
        observer = null;
        clearTimeout(watch);
    };
    function mark() { userMoved = true; stop(); }
    const correct = () => {
        if (userMoved) return;
        const spot = landOn();
        if (spot) spot.scrollIntoView({ block: 'center' }); else card.scrollIntoView({ block: 'start' });
    };

    gestures.forEach(e => window.addEventListener(e, mark, { passive: true, once: true }));
    watch = setTimeout(stop, DEEP_LINK_WATCH_MS);
    if (typeof ResizeObserver === 'function') {
        observer = new ResizeObserver(correct);
        observer.observe(document.body);
    } else {
        // No observer: a single retry, still better than never correcting at all.
        setTimeout(correct, 400);
    }
    return true;
}

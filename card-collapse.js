// @ts-check
/**
 * card-collapse.js — a card's collapsible header, and the deep link that opens a collapsed card by name.
 *
 * Apart from overlay.js, which re-exports them, because a card is not an overlay. No imports, and no browser global
 * read at load, so the module loads in Node (card-collapse.test.mjs, overlay.test.mjs).
 */

/**
 * How a scroll the APP starts should move: gliding, or at once for a reader whose device asks for less motion. A browser
 * does not do this for us: `behavior: 'smooth'` in a script glides whatever the setting says (measured, Chromium and
 * WebKit).
 * @returns {ScrollBehavior}
 */
export const scrollMotion = () => (globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth');

/**
 * Redraw a box without moving the page under the reader. A box emptied and filled in one go still leaves Safari a page
 * shorter by its height for a moment, and a reader near the foot was thrown up the screen: 450px by a save, 2,600px by a
 * delete in Saved Changes (28 Dec 2026). So the box holds its height from before the old content goes until the new is in,
 * and the page is measured at BOTH ends of that: without either one, one of our lists still jumps.
 * @param {HTMLElement} box @param {() => void} draw
 */
export function redrawInPlace(box, draw) {
    box.style.minHeight = `${box.offsetHeight}px`;
    void box.offsetHeight;
    try { draw(); } finally {
        void box.offsetHeight;
        box.style.minHeight = '';
    }
}

/**
 * Take the reader to an answer that landed off their screen: the eye, the keyboard and a screen reader. BOTH moves,
 * because Safari's `focus()` does not scroll to a box that is only focusable from code.
 * @param {HTMLElement} el
 */
export function goToAnswer(el) {
    el.tabIndex = -1;
    el.focus({ preventScroll: true });
    el.scrollIntoView({ block: 'center', behavior: scrollMotion() });
}

/**
 * Wire up a collapsible card header: a click toggles .open on the body and (optionally) the chevron, with
 * keyboard (Enter/Space) and ARIA support. A no-op if the header or body is not found.
 * @param {string} headerId
 * @param {string} bodyId
 * @param {string} [chevronId] - the ▾ element, or the headerId itself when the open state lives on the header
 * @param {Function} [onToggle] - called with the new open state after every toggle
 */
export function initCardCollapse(headerId, bodyId, chevronId, onToggle) {
    const header  = document.getElementById(headerId);
    const body    = document.getElementById(bodyId);
    // A no-op handle, so a caller that opens the card later need not guard against a card not on the page.
    if (!header || !body) return { setOpen() {} };

    // The element whose `.open` class drives the chevron's rotation.
    const stateEl = chevronId ? document.getElementById(chevronId) : null;

    // The FOCUSABLE control is the chevron, not the header: a header often holds a "?" button, and a control inside
    // a control fails WCAG (nested-interactive). The header is the control ONLY when it has no chevron.
    let control = (stateEl && stateEl !== header) ? stateEl : null;
    if (!control && typeof header.querySelector === 'function') {
        control = /** @type {HTMLElement|null} */ (header.querySelector('.collapse-chevron'));
    }
    const headerIsControl = !control;
    if (headerIsControl) control = header;
    const ctrl = /** @type {HTMLElement} */ (control);

    const ctag = ctrl.tagName;
    if (ctag !== 'BUTTON' && ctag !== 'A') {
        ctrl.setAttribute('role', 'button');
        if (!ctrl.hasAttribute('tabindex')) ctrl.setAttribute('tabindex', '0');
    }
    if (!ctrl.hasAttribute('aria-controls')) ctrl.setAttribute('aria-controls', bodyId);
    // Name a bare chevron from the card's title ("Toggle Work Email"): its heading, else the header itself (some
    // sub-cards title with a <span>), with buttons, chevron, hints and aria-hidden nodes stripped out.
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
     * The ONE place a card's open state is written, for a tap and for the returned `setOpen` alike, or
     * `aria-expanded` would come to disagree with `.open`.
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

    ctrl.setAttribute('aria-expanded', String(body.classList.contains('open')));

    ctrl.addEventListener('click', e => { /** @type {{ stopPropagation?: () => void }} */ (e).stopPropagation?.(); toggle(); });
    ctrl.addEventListener('keydown', e => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(); }
    });

    // A click anywhere on the header toggles too, EXCEPT on a nested control, which handles its own.
    if (!headerIsControl) {
        header.addEventListener('click', e => {
            const t = /** @type {any} */ (e).target;
            if (t && typeof t.closest === 'function' &&
                t.closest('button, a, [role="button"], input, select, textarea')) return;
            toggle();
        });
    }

    // For a caller that learns a card's state after wiring it (Settings).
    return { setOpen: apply };
}

/**
 * FOLDED SECTIONS READ AS ONE LIST (SATIN_DESIGN_LANGUAGE.md §6.2): marks each folded card `is-folded`, and the ends of
 * a run `is-folded-first` / `is-folded-last`, so the list can round its ends (shared-cards.css).
 * By script, not `:has()`: a hidden card between two does not break a run, and no selector can ask which are hidden.
 * Called by a fold here (`apply`), and by page-shell.js when a page adds or removes elements or changes a `hidden` or
 * `aria-expanded` attribute. Only classes that changed are written.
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
    // Every card is measured before any is marked: a mark then a measurement makes the browser lay the page out again.
    const marks = cards.map(c => {
        const is = folded.has(c);
        return { 'is-folded': is, 'is-folded-first': is && !folded.has(/** @type {HTMLElement} */ (beside(c, 'previousElementSibling'))),
                 'is-folded-last': is && !folded.has(/** @type {HTMLElement} */ (beside(c, 'nextElementSibling'))) };
    });
    cards.forEach((c, i) => {
        for (const [cls, on] of Object.entries(marks[i])) if (c.classList.contains(cls) !== on) c.classList.toggle(cls, on);
    });
}

/**
 * How long a card deep link keeps WATCHING for the page to move under it — not a delay: corrections happen as the page
 * grows, and a settled page costs nothing. Sized for the slowest device (growth still arrives ~3s in).
 * Do not replace it with "stop when the page goes quiet": the page grows in BURSTS, with gaps (~670ms) longer than any
 * quiet window worth having, so the watch ended just before the growth it exists for.
 */
const DEEP_LINK_WATCH_MS = 4000;

/** …and how long one opened on a page already at rest is followed: only its own opening is still to come. */
const OPENING_WATCH_MS = 1000;

/** Ends the following of the last card: a reader is taken to one place at a time. */
let stopFollowing = () => {};

/**
 * Do `again` whenever the page grows, until the reader moves it, is taken elsewhere, or the time is up.
 *
 * A SCROLL STOPS AT THE END THE PAGE HAS NOW. A card opened a moment before has not grown yet, so near the foot of the page
 * the scroll to it ended up to 476px short, with the room to finish it arriving behind it (Pay, 28 Dec 2026).
 * What cancels it is a real GESTURE, never a scrollY change: growth above the card makes the browser's scroll anchoring
 * move scrollY, which would read as the member scrolling. The first gesture stops it for good, because yanking the page
 * under a reader is worse than landing low.
 * @param {HTMLElement} card @param {() => void} again @param {number} forMs
 */
function followGrowth(card, again, forMs) {
    stopFollowing();
    let over = false;
    /** @type {ResizeObserver | null} */ let observer = null;
    /** @type {any} */ let watch = null;
    // `pointerdown` too: a desktop scrollbar drag fires none of the other three.
    const gestures = ['pointerdown', 'wheel', 'touchstart', 'keydown'];
    const stop = () => {
        over = true;
        gestures.forEach(e => window.removeEventListener(e, stop));
        observer?.disconnect();
        clearTimeout(watch);
    };
    stopFollowing = stop;
    gestures.forEach(e => window.addEventListener(e, stop, { passive: true, once: true }));
    watch = setTimeout(stop, forMs);
    if (typeof ResizeObserver === 'function') {
        observer = new ResizeObserver(() => { if (!over) again(); });
        // The BORDER box: Pay's take-home bar reserves its space as PADDING on <body>, which the default content box never
        // reports, so a bar that arrived after the last card left the landing 67px low (a slow WebKit run, 25 Dec 2026).
        observer.observe(document.body, { box: 'border-box' });
        observer.observe(card);   // a column that scrolls by itself grows and leaves the body as it was
    } else {
        // No observer: a single retry, better than never correcting.
        setTimeout(() => { if (!over) again(); }, 400);
    }
}

/** Bring a card to the top of the screen, and keep it there while it opens. @param {HTMLElement} card @param {ScrollBehavior} [motion] */
function bringToTop(card, motion = 'auto') {
    const go = () => card.scrollIntoView({ block: 'start', behavior: motion });
    go();
    followGrowth(card, go, OPENING_WATCH_MS);
}

/**
 * Take the reader to a card somebody else has opened (a to-do, a notification's link): into view, with the keyboard and
 * a screen reader on its own open-and-close button.
 * @param {HTMLElement|null} card
 */
export function goToCard(card) {
    if (card) bringToTop(card, scrollMotion());
    /** @type {HTMLElement|null|undefined} */ (card?.querySelector('[aria-expanded]'))?.focus({ preventScroll: true });
}

/** The card, open: pressed open if it is folded. Null when the page has none. @param {string} cardId @param {string} bodyId @param {string} toggleId */
function unfold(cardId, bodyId, toggleId) {
    const card = document.getElementById(cardId);
    if (card && !document.getElementById(bodyId)?.classList.contains('open')) {
        document.getElementById(toggleId)?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    }
    return card;
}

/**
 * Open a collapsed card and bring it into view. Through its header's own click, so `initCardCollapse` keeps ARIA and
 * the chevron in step and the card's own opening work runs. An open card is only scrolled to. The ONE way a link or
 * button elsewhere on a page opens a card.
 * @param {string} cardId @param {string} bodyId @param {string} toggleId the card's header
 * @param {{ smooth?: boolean, focusId?: string }} [o] a smooth scroll, and a field to put the cursor in
 * @returns {HTMLElement|null} the card, or null when the page has none
 */
export function openCard(cardId, bodyId, toggleId, { smooth = false, focusId } = {}) {
    const card = unfold(cardId, bodyId, toggleId);
    if (!card) return null;
    bringToTop(card, smooth ? scrollMotion() : 'auto');
    if (focusId) /** @type {HTMLElement|null} */ (document.getElementById(focusId))?.focus({ preventScroll: true });
    return card;
}

/**
 * WHERE A PLACE OF THE MENU'S SEARCH IS ON THIS PAGE (nav-places.js): a card by its id, or the button that opens it, which
 * carries `data-place` for as long as pressing it would. Null when the page has neither, or is not showing it.
 * @param {string} id @returns {HTMLElement|null}
 */
export function placeOnPage(id) {
    const at = /** @type {HTMLElement[]} */ ([...document.querySelectorAll('[data-place]')]).find(b => b.dataset.place === id) ?? document.getElementById(id);
    return at && at.getClientRects().length ? at : null;
}

/** Cards a page draws only once something is chosen, and what to do to have each drawn. @type {Map<string, () => void>} */
const bringers = new Map();
/** Say how this page can bring a card it is not showing (Pay's payslip check, which needs a paid payslip). @param {string} id @param {() => void} bring */
export function bringsPlace(id, bring) { bringers.set(id, bring); }
/** Can the page show this place, now or once asked? @param {string} id */
export const hasPlace = id => !!placeOnPage(id) || bringers.has(id);
/** @param {string} id */
const reach = id => { if (!placeOnPage(id)) bringers.get(id)?.(); return placeOnPage(id); };

/** Go to a place on the page being looked at: open its card, or press its button. @param {string} id */
export function openPlaceHere(id) {
    const at = reach(id);
    if (!at || at.dataset.place) { at?.click(); return; }
    const control = /** @type {HTMLElement|null} */ (at.querySelector('.card-header-toggle [aria-expanded], .card-header-toggle[aria-expanded]'));
    if (control?.getAttribute('aria-expanded') === 'false') control.click();
    // Two frames on: the menu's own Back has just landed, and the browser is still putting the page where it was.
    requestAnimationFrame(() => requestAnimationFrame(() => goToCard(at)));
}

/** The card a fragment has already opened on this load, so a second `landOnPlace` never moves anybody again. @type {string|null} */
let landed = null;

/**
 * Arrive at the place the address names, on ANY page, once its cards are wired. A card with an arrival of its own (Pay's
 * four, Operations' three) has had it by then. A button's fragment is taken off, or a reload would press it again: also where there is nothing to press,
 * the place being the one on screen (`data-place-shown`: Team View left open), or a reload after leaving it pressed it then (1 Jan 2027).
 */
export function landOnPlace() {
    const id = window.location.hash.slice(1);
    const at = id && id !== landed ? reach(id) : null;
    const unmark = () => history.replaceState(history.state, '', window.location.pathname + window.location.search);
    if (!at) { if (id && [...document.querySelectorAll('[data-place-shown]')].some(el => /** @type {HTMLElement} */ (el).dataset.placeShown === id)) unmark(); return; }
    landed = id;
    if (at.dataset.place) { unmark(); at.click(); return; }
    const head = at.querySelector('.card-header-toggle'), body = head?.querySelector('[aria-controls]')?.getAttribute('aria-controls') ?? head?.getAttribute('aria-controls');
    if (head?.id && body) openCardNamedByHash(id, body, head.id);
    else if (at.matches('.card, .content-card')) at.scrollIntoView({ block: 'start' });
}

/**
 * Open a collapsed card when the URL fragment names it (`#<cardId>`), and keep it at the top of the screen while the
 * page finishes growing. Call it once the card's collapse is wired. The fragment IS the card's id, so with no script
 * the browser's own jump still lands on its header.
 *
 * THE PAGE IS NOT FINISHED WHEN THIS RUNS: it can double in height a second later as bands and cards arrive, so the
 * first scroll leaves the card well down the screen. A fixed delay races that growth and loses, so the correction
 * FOLLOWS it (`followGrowth`), free once settled.
 * @param {string} cardId    the card's element id, and the fragment that names it
 * @param {string} bodyId    its collapsible body
 * @param {string} toggleId  the header `initCardCollapse` wired
 * @param {() => Element|null} [landOn]  what in the card to hold in the middle of the screen, asked at each correction; null: the card's top
 * @returns {boolean} whether the fragment named this card (and it was on the page)
 */
export function openCardNamedByHash(cardId, bodyId, toggleId, landOn = () => null) {
    if (window.location.hash !== `#${cardId}`) return false;
    const card = unfold(cardId, bodyId, toggleId);
    if (!card) return false;
    landed = cardId;
    const land = () => { const spot = landOn(); if (spot) spot.scrollIntoView({ block: 'center' }); else card.scrollIntoView({ block: 'start' }); };
    card.scrollIntoView({ block: 'start' });
    followGrowth(card, land, DEEP_LINK_WATCH_MS);
    return true;
}

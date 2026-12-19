// @ts-check
/**
 * admin-deep-link.js — WHERE A HASH ON admin.html ACTUALLY LANDS.
 *
 * Admin is a page of folded cards, so arriving at `admin.html#something` is only useful if the thing named is
 * UNFOLDED when you get there. A link that names a box INSIDE a card — the Calendar's "Leave dates" →
 * the **Recorded Annual Leave dates** box, which has a fold of its own — needs two things opened: the card
 * AROUND the target, and the box's own fold. Miss either and the link silently lands on something folded
 * away; a button that appears to do nothing is worse than no button, so this owns the answer.
 *
 * ── IT DECIDES; THE CALLER PAINTS ──────────────────────────────────────────────────────────────
 *
 * `resolveDeepLink` returns WHICH folds to open and WHAT to scroll to. It opens NOTHING — `admin-app.js`
 * already owns `openCollapsibleCard`, which keeps `aria-expanded` in step, and a second opener would be a
 * second place for that to be forgotten. Taking `doc` as an argument is what lets the whole decision run
 * against a fake document in Node.
 *
 * The SCROLLING is this module's, in `createDeepLinkLanding` — landing is what the module is named for, and
 * unlike the folds there is no other authority over it to keep in step.
 *
 * ── THREE THINGS NOT TO "TIDY" ─────────────────────────────────────────────────────────────────
 *
 *   1. **`NESTED_DEEP_LINKS` is an explicit map, not a guessed selector.** These boxes do not share
 *      the card body's class (`.al-booked-body` against `.card-collapsible-body` — the same
 *      mechanism, different padding), and a link that opens the WRONG fold is worse than one that
 *      opens none. The same shape, and the same reason, as `DEEP_LINK_CARDS` on operations.html.
 *   2. **A nested target scrolls to its CARD FIRST AND TO ITSELF LATER, and both halves matter.**
 *      The box carries `hidden` until its own async render un-hides it, after this runs — so
 *      scrolling straight to it would aim at a zero-height element, and the card is the immediate
 *      answer. But not a sufficient one: the box sits below the banner, the member row, the range
 *      picker, the preview and Save, so landing at the top of the card leaves the thing the link
 *      NAMED off the bottom of the screen (owner report, 6 Sep 2026). Hence `settleOn`: the second
 *      scroll runs when the box actually appears, which the booked-dates renderer knows exactly
 *      (its `onRendered` hook, admin-booked-periods.js), so no timer or observer is needed.
 *
 *      It is deliberately an ID and not an element: the element resolved here is the one that was
 *      hidden, and the caller acts at a different moment.
 *
 *      **AND THE SECOND SCROLL MUST CANCEL THE FIRST** (`landing.settle`). Two smooth scrolls a
 *      frame apart do NOT resolve to the later one: a box near the foot of a short page clamps to
 *      the scroll maximum the page is *already* at, Chrome cancels nothing, and the card's
 *      animation finishes on top of it (measured at 390x844: the box's last 32px below the fold).
 *      An instant scroll to the current position first aborts the animation in flight, and the box
 *      lands whole. Nothing else can see this, which is why the e2e asserts the box's BOTTOM edge
 *      rather than that it scrolled.
 *   3. **The hash is decoded inside a `try`, and never fed to `querySelector`.** A malformed hash
 *      (`#[`, `#%`, `#..`) makes `querySelector` throw a SyntaxError, which on the in-place-login
 *      path is caught into a reload — and the bad hash survives that reload and loops.
 *      `getElementById` cannot throw, and a bad decode is simply no target.
 */

/**
 * Deep-link targets that live INSIDE a card and carry a fold of their own, so arriving at one means
 * opening two things rather than one. Keyed by the target element's id.
 * @type {Record<string, {body: string, chevron: string}>}
 */
export const NESTED_DEEP_LINKS = {
    alBookedBox: { body: 'alBookedBody', chevron: 'alBookedChevron' },
    // The Calendar's "Absence dates" (owner, 19 Dec 2026): the Absence card's own Recorded Absence dates list.
    sickBookedBox: { body: 'sickBookedBody', chevron: 'sickBookedChevron' },
};

/**
 * Work out what a hash should open and where it should land.
 *
 * @param {string} hash  `location.hash`, with or without its leading `#`
 * @param {Document} doc
 * @returns {null | { folds: {body: Element|null, chevron: Element|null}[], scrollTo: Element,
 *   settleOn: string|null }}
 *   `null` when the hash names nothing on the page — no target, nothing to open, nothing to scroll.
 */
export function resolveDeepLink(hash, doc) {
    if (!hash || !doc) return null;
    let target = null;
    try {
        const id = decodeURIComponent(String(hash).replace(/^#/, ''));
        target = id ? doc.getElementById(id) : null;
    } catch { /* a malformed hash decodes to nothing, which IS the "no target" answer */ }
    if (!target) return null;

    // The card AROUND the target — for a link that names a card, that is the target itself.
    const card = /** @type {Element} */ (target.closest?.('.card') || target);
    const folds = [{
        body:    card.querySelector('.card-collapsible-body'),
        chevron: card.querySelector('.collapse-chevron'),
    }];

    const nested = NESTED_DEEP_LINKS[target.id];
    if (nested) {
        folds.push({ body: doc.getElementById(nested.body), chevron: doc.getElementById(nested.chevron) });
    }
    // `settleOn` is the id the caller should scroll to LATER, once the box it names has actually
    // been rendered — see the header. Null for a plain card link, which is on the page already.
    return { folds, scrollTo: nested ? card : target, settleOn: nested ? target.id : null };
}

/** How long a smooth scroll may still be moving (or not yet started) after it is issued — longer than a browser's
 *  own smooth scroll of a page's height. Inside it, the box's scroll jumps rather than glides (`createDeepLinkLanding`). */
export const CARD_SCROLL_IN_FLIGHT_MS = 1000;

/**
 * The SCROLLING half of a deep-link arrival, and the one-shot state behind it.
 *
 * Two scrolls, because a nested target is not on screen when the hash is read — see rule 2 in the
 * header for why both are needed and why the second has to cancel the first.
 *
 * @param {Window} win
 * @returns {{ arrive(resolved: {scrollTo: Element, settleOn: string|null}): void,
 *             settle(boxId: string): void, drop(boxId?: string): void }}
 */
export function createDeepLinkLanding(win) {
    /** The nested target still waiting to be scrolled to, or null. @type {string|null} */
    let pending = null;

    // Two frames: the folds were opened in the same tick, and the first frame still carries the pre-open
    // geometry. The scroll to where we already are aborts any smooth scroll still in flight — without it the
    // earlier one silently wins (header, rule 2).
    //
    // The TWO-ARGUMENT form deliberately: always instant, with no `behavior` enum.
    // `scrollTo({ behavior: 'instant' })` needs a value added to the enum only in 2023 — an engine that does
    // not know it throws a TypeError inside a rAF, where nothing reports it and the second scroll silently
    // stops happening.
    //
    // …AND THAT ABORT IS NOT ENOUGH WHEN THE BOX ARRIVES A FRAME OR TWO AFTER THE CARD SCROLL (19 Dec 2026, found with
    // the Absence list, whose records render the moment they are read): a smooth scroll Chrome has accepted but not yet
    // started moving is not cancelled by a scroll to where the page already is, and the two together left the page
    // where it began, the list 900px below the fold. So the box's scroll is INSTANT while the card's may still be in
    // flight — an instant scroll to somewhere else cancels any animation, in every engine — and smooth after it, as
    // before. No `performance` (a test's window) is the old answer, smooth.
    /** When the last smooth scroll was issued. */
    let smoothAt = Number.NEGATIVE_INFINITY;
    const now = () => (typeof win.performance?.now === 'function' ? win.performance.now() : Number.NaN);
    const scrollTo = (/** @type {Element} */ el, /** @type {boolean} */ settling = false) => {
        win.requestAnimationFrame(() => win.requestAnimationFrame(() => {
            win.scrollTo(win.scrollX, win.scrollY);
            if (settling && now() - smoothAt < CARD_SCROLL_IN_FLIGHT_MS) { el.scrollIntoView({ block: 'start' }); return; }
            el.scrollIntoView({ behavior: 'smooth', block: 'start' });
            smoothAt = now();
        }));
    };

    return {
        /** Land on the card now, and remember the nested box to finish on later. */
        arrive(resolved) { scrollTo(resolved.scrollTo); pending = resolved.settleOn; },

        /**
         * Called the instant a box gains a height — the one moment it can be landed on.
         *
         * ONCE ONLY, and that is the guard worth keeping: the box re-renders on every member change, every
         * save and every delete, and re-scrolling the page on a later render would yank it out from under
         * somebody who is using the card.
         */
        settle(boxId) {
            if (pending !== boxId) return;
            pending = null;
            const el = win.document.getElementById(boxId);
            if (el) scrollTo(el, true);
        },

        /**
         * Give up the second scroll: the box it waits for is not coming. Called when the member's records were READ
         * and the box stayed hidden (nothing listed: only free leave, or Christmas only on a year not shown), and on
         * the first member change. Without it the wait outlived the arrival, and the next booking that showed the box
         * — minutes later, perhaps for somebody else — scrolled the page to it: the yank `settle` exists to prevent
         * (shell audit B4, 16 Dec 2026).
         *
         * NAMED, from a list's own render: the AL and Absence lists render one after the other on every refresh, so a
         * bare drop from the leave list — empty for a member with no leave — cancelled a landing on the ABSENCE list
         * before that list had drawn. With a box id it drops only a wait for that box; bare (a member change), all.
         * @param {string} [boxId]
         */
        drop(boxId) { if (boxId === undefined || pending === boxId) pending = null; },
    };
}

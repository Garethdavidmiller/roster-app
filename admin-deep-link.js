// @ts-check
/**
 * admin-deep-link.js — WHERE A HASH ON admin.html ACTUALLY LANDS.
 *
 * Admin is a page of folded cards, so `admin.html#something` is only useful if the thing named is UNFOLDED on
 * arrival. A link to a box INSIDE a card (the Calendar's "Leave dates") needs two folds opened: the card's and the
 * box's own. Miss either and the link seems to do nothing.
 *
 * `resolveDeepLink` returns WHICH folds to open and WHAT to scroll to, and opens NOTHING: `openCollapsibleCard`
 * (admin-app.js) keeps `aria-expanded` in step, and a second opener would be a second place to forget it. The
 * SCROLLING is this module's (`createDeepLinkLanding`).
 *
 * ── THREE THINGS NOT TO "TIDY" ──
 *   1. **`NESTED_DEEP_LINKS` is an explicit map, not a guessed selector.** These boxes do not share the card body's
 *     class, and opening the WRONG fold is worse than opening none.
 *   2. **A nested target scrolls to its CARD FIRST AND TO ITSELF LATER.** The box is `hidden` until its own async
 *     render, so scrolling straight to it aims at a zero-height element; but it sits below the banner, picker and
 *     Save, so the card's top alone leaves it off the screen. `settleOn` runs the second scroll when the box appears
 *     (`onRendered`, admin-booked-periods.js). It is an ID, not an element, because the caller acts later.
 *      **THE SECOND SCROLL MUST CANCEL THE FIRST** (`settle`). Two smooth scrolls a frame apart do not resolve to the
 *      later one: a box near the foot clamps to the scroll maximum the page is already at, and the card's animation
 *      finishes on top of it. The e2e asserts the box's BOTTOM edge, which is the only thing that shows this.
 *   3. **The hash is decoded inside a `try`, and never fed to `querySelector`.** A malformed hash (`#[`, `#%`) makes
 *     that throw, which on the in-place sign-in path is caught into a reload, and the bad hash survives it and loops.
 *     `getElementById` cannot throw.
 */

import { scrollMotion } from './card-collapse.js';
import { linkableDate } from './roster-data.js';

/**
 * Deep-link targets INSIDE a card with a fold of their own, by element id.
 * @type {Record<string, {body: string, chevron: string}>}
 */
export const NESTED_DEEP_LINKS = {
    alBookedBox: { body: 'alBookedBody', chevron: 'alBookedChevron' },
    // The Calendar's "Absence dates" (owner decision).
    sickBookedBox: { body: 'sickBookedBody', chevron: 'sickBookedChevron' },
};

/**
 * Work out what a hash should open and where it should land.
 *
 * @param {string} hash `location.hash`, with or without its leading `#`
 * @param {Document} doc
 * @returns {null | { folds: {body: Element|null, chevron: Element|null}[], scrollTo: Element,
 *   settleOn: string|null }} `null` when the hash names nothing on the page
 */
export function resolveDeepLink(hash, doc) {
    if (!hash || !doc) return null;
    let target = null;
    try {
        const id = decodeURIComponent(String(hash).replace(/^#/, ''));
        target = id ? doc.getElementById(id) : null;
    } catch { /* a malformed hash decodes to nothing, which IS the "no target" answer */ }
    if (!target) return null;

    // The card AROUND the target, or the target itself.
    const card = /** @type {Element} */ (target.closest?.('.card') || target);
    const folds = [{
        body:    card.querySelector('.card-collapsible-body'),
        chevron: card.querySelector('.collapse-chevron'),
    }];

    const nested = NESTED_DEEP_LINKS[target.id];
    if (nested) {
        folds.push({ body: doc.getElementById(nested.body), chevron: doc.getElementById(nested.chevron) });
    }
    // `settleOn`: what to scroll to once it has rendered (header).
    return { folds, scrollTo: nested ? card : target, settleOn: nested ? target.id : null };
}

/**
 * ONE DAY TO CHANGE: the Calendar's "Change this day" (`?change=2027-01-21`). The week it is in opens as `?date=` would,
 * and once that week is drawn with its saved changes, `open` opens the day's choices and brings it into view.
 *
 * ONCE, and only on the week the link asked for: a later load would open it again under somebody who had moved on. Never
 * on a colleague's week (`own`): the link says "this day" of the reader's OWN calendar. The address becomes a
 * plain `?date=`, or a reload after the save would open the day afresh.
 * @param {Window} win @param {(row: HTMLElement) => void} open
 * @returns {{ date: string|null, settle(grid: ParentNode, on: { date: string, own: boolean }): void }}
 *   `date`: the day asked for, or null
 */
export function createDayArrival(win, open) {
    const asked = new URLSearchParams(win.location.search).get('change');
    const date = linkableDate(asked) ? asked : null;
    let due = date;
    return {
        date,
        settle(grid, on) {
            if (!due) return;
            const row = on.date === due ? /** @type {HTMLElement|null} */ (grid.querySelector(`.day-row[data-date="${due}"]`)) : null;
            if (on.date === due && !row) return;   // still loading, or the read failed: a later load draws it
            due = null;
            try { win.history.replaceState(win.history.state, '', `${win.location.pathname}?date=${date}`); } catch { /* address left as it is */ }
            if (row && on.own) open(row);
        },
    };
}

/** How long a smooth scroll may still be moving, or not yet started: longer than a browser's own scroll of a page's
 *  height. Inside it, the box's scroll jumps rather than glides. */
export const CARD_SCROLL_IN_FLIGHT_MS = 1000;

/**
 * The SCROLLING half of an arrival, and the one-shot state behind it (header, rule 2).
 *
 * @param {Window} win
 * @returns {{ arrive(resolved: {scrollTo: Element, settleOn: string|null}): void,
 *             settle(boxId: string): void, drop(boxId?: string): void }}
 */
export function createDeepLinkLanding(win) {
    /** The nested target still waiting to be scrolled to. @type {string|null} */
    let pending = null;

    // Two frames: the first still carries the geometry from before the folds opened. The scroll to where we already
    // are aborts a smooth scroll in flight. The TWO-ARGUMENT form deliberately: `behavior: 'instant'` throws in an
    // engine that does not know it, inside a rAF where nothing reports it.
    // THAT ABORT IS NOT ENOUGH when the box arrives a frame or two after the card scroll: one Chrome has accepted but
    // not started is not cancelled, and the two leave the page where it began. So the box's scroll is INSTANT while
    // the card's may be in flight, and smooth after it. No `performance` (a test's window): smooth.
    let smoothAt = Number.NEGATIVE_INFINITY;
    const now = () => (typeof win.performance?.now === 'function' ? win.performance.now() : Number.NaN);
    const scrollTo = (/** @type {Element} */ el, /** @type {boolean} */ settling = false) => {
        win.requestAnimationFrame(() => win.requestAnimationFrame(() => {
            win.scrollTo(win.scrollX, win.scrollY);
            if (settling && now() - smoothAt < CARD_SCROLL_IN_FLIGHT_MS) { el.scrollIntoView({ block: 'start' }); return; }
            el.scrollIntoView({ behavior: scrollMotion(), block: 'start' });
            smoothAt = now();
        }));
    };

    return {
        arrive(resolved) { scrollTo(resolved.scrollTo); pending = resolved.settleOn; },

        /**
         * Called the instant a box gains a height. ONCE ONLY: the box re-renders on every member change, save and
         * delete, and a later scroll would yank the page from under somebody using the card.
         */
        settle(boxId) {
            if (pending !== boxId) return;
            pending = null;
            const el = win.document.getElementById(boxId);
            if (el) scrollTo(el, true);
        },

        /**
         * Give up the second scroll: the box is not coming (the member's records were READ and it stayed hidden), or
         * the member changed. Otherwise the next booking that showed the box, minutes later, would scroll the page to
         * it.
         *
         * NAMED from a list's own render: the AL and Absence lists render one after the other, and a bare drop from
         * an empty leave list would cancel a landing on the Absence list before it had drawn. Bare (a member change),
         * it drops any.
         * @param {string} [boxId]
         */
        drop(boxId) { if (boxId === undefined || pending === boxId) pending = null; },
    };
}

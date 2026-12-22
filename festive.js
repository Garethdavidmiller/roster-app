// @ts-check
/**
 * festive.js — Christmas 2026's background pattern: TEMPORARY, and gone by itself after 31 December.
 *
 * ── WHAT IT IS (owner decision) ───────────────────────────────────────────────────────────────
 *
 * A faint pattern of Christmas emoji over the navy behind every app page, "on a temporary basis until
 * December 31st". The picture is one CSS rule in shared-base.css (`html.festive body`); this module only says
 * WHEN, by putting `festive` on <html> while the date in London is in the window. Asked once, as the page
 * loads: a page left open over New Year keeps it until it is next opened, which is harmless.
 *
 * The window is written down, never worked out from "December": the owner asked for this Christmas, so it
 * cannot come back by itself next year. After 31 December the module and the CSS rule can be deleted
 * together (the test in test/festive.test.mjs goes with them); until then nothing needs doing.
 *
 * Imported for its effect by sw-register.js, which every app page's coordinator imports at start-up — so
 * the pattern is there behind a sign-in card too (the drawer's module loads only after one, on some pages).
 * The guide pages do not load it.
 */
// @removeAfter 2027-01-04 festive.js, its rule in shared-base.css (html.festive body), its modulepreloads and test/festive.test.mjs — Christmas 2026 only

/** The first and last day the pattern shows, London's calendar date. */
export const FESTIVE_FROM = '2026-12-01';
export const FESTIVE_UNTIL = '2026-12-31';

/** `now` as London's calendar date, YYYY-MM-DD — the day staff are living in, whatever the device's zone.
 *  @param {Date} now @returns {string} */
export function londonDayKey(now) {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

/** Is `now` inside the window? A date that cannot be read is not. @param {Date} [now] @returns {boolean} */
export function isFestive(now = new Date()) {
    if (!(now instanceof Date) || !Number.isFinite(now.getTime())) return false;
    const day = londonDayKey(now);
    return day >= FESTIVE_FROM && day <= FESTIVE_UNTIL;
}

/** Put `festive` on <html> in the window, and take it off outside it.
 *  @param {Date} [now] @param {{ classList: DOMTokenList }|null|undefined} [root] */
export function markFestive(now = new Date(), root = globalThis.document?.documentElement) {
    root?.classList.toggle('festive', isFestive(now));
}

markFestive();

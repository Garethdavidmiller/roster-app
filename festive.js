// @ts-check
/**
 * festive.js — Christmas 2026's background pattern: TEMPORARY, and gone by itself after 31 December (owner
 * decision: "on a temporary basis until December 31st").
 *
 * A faint pattern of Christmas emoji over the navy behind every app page. The picture is the `html.festive` rules
 * in shared-base.css; this module only says WHEN, by putting `festive` on <html> while the date in London is in the
 * window. The window is written down, never worked out from "December": the owner asked for this Christmas only.
 *
 * Imported for its effect by sw-register.js, so the pattern is there behind a sign-in card too. The guide pages do
 * not load it.
 */
// @removeAfter 2027-01-04 festive.js, every html.festive rule in shared-base.css, its modulepreloads and test/festive.test.mjs — Christmas 2026 only

/** The first and last day the pattern shows, London's calendar date. */
export const FESTIVE_FROM = '2026-12-01';
export const FESTIVE_UNTIL = '2026-12-31';

/**
 * `now` as London's calendar date, YYYY-MM-DD, whatever the device's zone — read as UTC, which London's clock IS from
 * late October to late March, the whole window and its edges. Not `Intl` with a time zone: this runs as every page
 * starts, and building the first formatter was the longest step of the Calendar's own start-up (some 40ms on a fast
 * computer, several times that on a phone). @param {Date} now @returns {string}
 */
export function londonDayKey(now) { return now.toISOString().slice(0, 10); }

/** A date that cannot be read is outside the window. @param {Date} [now] @returns {boolean} */
export function isFestive(now = new Date()) {
    if (!(now instanceof Date) || !Number.isFinite(now.getTime())) return false;
    const day = londonDayKey(now);
    return day >= FESTIVE_FROM && day <= FESTIVE_UNTIL;
}

/** @param {Date} [now] @param {{ classList: DOMTokenList }|null|undefined} [root] */
export function markFestive(now = new Date(), root = globalThis.document?.documentElement) {
    root?.classList.toggle('festive', isFestive(now));
}

markFestive();

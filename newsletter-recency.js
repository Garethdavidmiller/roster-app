// @ts-check
/**
 * newsletter-recency.js — the ☰ menu offers the Marylebone Newsletter only while its latest issue is RECENT.
 *
 * ── WHY IT EXISTS (owner decision) ──
 * With no newsletter for months, the menu offered an old issue as "the latest". So the button hides itself once the
 * latest issue is old, and comes back with the next upload: DERIVED STATE, worked out from the facts, not a setting
 * somebody must remember to change.
 *
 * ── THE RULE ──
 * An issue is recent for SIX WEEKS from its issue date: the date the admin picks when uploading, which is also how the
 * latest is found, so the button can never be judged on one issue and open another. Six weeks, not four, so a monthly
 * newsletter a few days late does not vanish. A date after today is recent; one that cannot be read is not.
 *
 * ── WHERE THE ANSWER COMES FROM ──
 * The CALENDAR alone asks, once per load, when its documents open (the page every member opens first; a read on every
 * page would land where the browser tests count reads). The answer is kept on this device as the latest issue's DATE,
 * never a yes or no, so it still ages correctly offline. The drawer re-reads it every time it opens, and an Operations
 * upload from this device counts as an answer at once. The check and the upload's rule are doc-dates.js's
 * (`checkLatest`, `noteUploaded`).
 *
 * A device that has never asked shows NO button: offering an issue nobody has dated is the fault this exists to stop. A
 * failed read changes nothing. Where storage is refused (iOS private browsing) the answer lasts as long as the page.
 *
 * No DOM, no Firebase. Tests: newsletter-recency.test.mjs.
 */
import { londonNow } from './date-format.js';
import { lsGet, lsSet } from './ls.js';

/** How long an issue stays on the menu, in whole days from its issue date. The copy says "six weeks" in four places
 *  (guide-app-parity.test.mjs holds them to this number). */
export const NEWSLETTER_RECENT_DAYS = 42;

/** Where this device keeps the latest issue's date ('' once the server has said there is none). Per device, not
 *  member. */
export const NEWSLETTER_LATEST_KEY = 'myb_newsletter_latest';

/** This page's copy of the answer, for a device whose storage refuses it. @type {string|null} */
let _memo = null;

/**
 * A 'YYYY-MM-DD' date as a day number, or null when it is not a real date. Counted in UTC from the date's own figures,
 * so a clock change never moves the count by a day.
 * @param {unknown} iso
 * @returns {number|null}
 */
export function isoDayNumber(iso) {
    if (typeof iso !== 'string') return null;
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
    if (!m) return null;
    const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
    const t = Date.UTC(y, mo - 1, d);
    const back = new Date(t);
    // 2026-02-30 is not a date: Date.UTC would roll it on to 2 March. Refused, not corrected.
    if (back.getUTCFullYear() !== y || back.getUTCMonth() !== mo - 1 || back.getUTCDate() !== d) return null;
    return t / 86_400_000;
}

/**
 * Is an issue with this date recent enough for the ☰ menu on `now`'s day?
 * @param {unknown} issueDate  'YYYY-MM-DD'
 * @param {Date} [now]
 * @returns {boolean}
 */
export function isRecentIssue(issueDate, now = londonNow()) {
    const issue = isoDayNumber(issueDate);
    if (issue === null) return false;
    const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / 86_400_000;
    return today - issue < NEWSLETTER_RECENT_DAYS;
}

/** The latest issue's date as this device knows it: '' for none, null for never asked. This page's own answer comes
 *  first: it is the newest, and storage may have refused it. */
function _known() {
    return _memo ?? lsGet(NEWSLETTER_LATEST_KEY);
}

/** `_known`, for the ☰ menu's date beside the row (doc-dates.js). @returns {string|null} */
export function latestNewsletterDate() {
    return _known();
}

/**
 * Should the ☰ menu offer the Marylebone Newsletter now?
 * @param {Date} [now]
 * @returns {boolean}
 */
export function newsletterInMenu(now = londonNow()) {
    return isRecentIssue(_known(), now);
}

/**
 * Keep what the server said is the latest issue: its date, or none at all.
 * @param {unknown} issueDate  the latest issue's `date`, or null when none has been uploaded
 */
export function recordLatestNewsletter(issueDate) {
    const value = typeof issueDate === 'string' ? issueDate : '';
    _memo = value;
    lsSet(NEWSLETTER_LATEST_KEY, value);
    announceDocDates();
}

/** The event the ☰ menu redraws its document rows on: a date the device knows has changed. */
export const DOC_DATES_CHANGED = 'myb-doc-dates-changed';
/** Say a document's date changed. No-op where no window can hear it (a unit test). */
export function announceDocDates() {
    if (typeof window === 'undefined' || typeof window.dispatchEvent !== 'function' || typeof CustomEvent !== 'function') return;
    window.dispatchEvent(new CustomEvent(DOC_DATES_CHANGED));
}

// @ts-check
/**
 * doc-dates.js — the date of the latest Daily Huddle, Weekly Retail Circular and Marylebone Newsletter, as
 * this device last heard it, for the ☰ menu (owner, 27 Nov 2026: "show the issue date in the menu before
 * opening the document, so staff can tell whether it's the one they've already read").
 *
 * ── WHERE EACH DATE COMES FROM ───────────────────────────────────────────────────────────────────
 * Nothing here reads the server on its own. The Newsletter's date is newsletter-recency.js's (which decides
 * whether the row shows at all; this only words it), the Huddle's is what the Calendar's Huddle listener
 * delivers (calendar-huddle-viewer.js), and the Circular's what the Calendar's once-a-load check reads
 * (`checkLatestCircular`), so every page's drawer shows the dates the Calendar last heard. A date this device
 * has never heard is never guessed.
 *
 * ── WHAT A DATE MEANS ────────────────────────────────────────────────────────────────────────────
 * A Huddle's date is the day it plans ("for Sat 28 Nov"); a Circular's or Newsletter's is its issue date
 * ("Fri 27 Nov"). Another year's date carries its year.
 *
 * ── A HUDDLE THE FLOW DELIVERS AFTER MIDDAY IS TOMORROW'S (owner, 27 Nov 2026) ─────────────────────
 * The Power Automate flow files every Huddle under the London date its email ARRIVED, and the evening's
 * Huddle plans the next day. `huddleForDate` works out the day it is for: delivered BY THE FLOW (`uploadedBy`
 * is `HUDDLE_FLOW_UPLOADER`, the value functions/huddle-ingest.js writes), filed under the day it arrived,
 * and arrived at 12:00 London time or later, it is the next day's.
 * ONLY THE FLOW'S. An upload BY HAND names its own day (the admin chose the date on file), though it writes
 * `uploadedAt` too — a hand upload for today at 13:00 must not read "for" tomorrow. A Huddle with no
 * `uploadedBy` is taken as filed (a day this device cannot work out is never guessed); so is any other date —
 * an older one filled in later names its own — so the rule can never move a date twice; and so is a Huddle
 * with no arrival time (a write still pending in this device's cache).
 *
 * Pure apart from `ls.js` (and newsletter-recency.js's store); the read is handed in. Tested by
 * doc-dates.test.mjs.
 */
import { lsGet, lsSet } from './ls.js';
import { latestNewsletterDate, announceDocDates } from './newsletter-recency.js';
import { formatWeekdayDate } from './date-format.js';

/** Where this device keeps each latest date ('' once the server has said there is none). Device-level:
 *  the documents are the same whoever is signed in. */
export const DOC_DATE_KEYS = Object.freeze({ huddle: 'myb_huddle_latest', circular: 'myb_circular_latest' });

/** This page's copies, for a device whose storage refuses them. @type {Record<string, string>} */
const _memo = {};

/**
 * Keep the latest Huddle's or Circular's date as the server gave it.
 * @param {'huddle'|'circular'} kind @param {unknown} issueDate 'YYYY-MM-DD', or null when there is none
 */
export function recordDocDate(kind, issueDate) {
    const value = typeof issueDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(issueDate) ? issueDate : '';
    _memo[kind] = value;
    lsSet(DOC_DATE_KEYS[kind], value);
    announceDocDates();
}

/**
 * This device has just uploaded a Circular (Operations): the latest is now at least this one, so it is kept unless
 * the device already knows a later one — an older issue filed for the record must not stand in for a newer one. The
 * Newsletter's twin (`noteNewsletterUploaded`, newsletter-recency.js); the card hands over the newest date it knows.
 * @param {string} issueDate 'YYYY-MM-DD'
 */
export function noteCircularUploaded(issueDate) {
    if (typeof issueDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(issueDate)) return;
    const known = docDate('circular');
    if (known && known >= issueDate) return;   // ISO dates order as strings
    recordDocDate('circular', issueDate);
}

/**
 * This device has just uploaded a Huddle BY HAND (Operations): its own date, the day it is for — a hand upload names its
 * own day (`huddleForDate`, below) — kept unless the device already knows a later one, the Circular's rule above. Before
 * this an upload left the date the Calendar last heard, so Operations' row (operations-status-chips.js) and the ☰ menu
 * on that page named the Huddle before the one just filed.
 * @param {string} date 'YYYY-MM-DD'
 */
export function noteHuddleUploaded(date) {
    if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return;
    const known = docDate('huddle');
    if (known && known >= date) return;
    recordDocDate('huddle', date);
}

/** 12:00 London time: a Huddle arriving from this hour on is the next day's (owner, 27 Nov 2026). */
export const HUDDLE_NEXT_DAY_FROM_HOUR = 12;

/** The `uploadedBy` the Power Automate flow writes (functions/huddle-ingest.js) — the only uploads whose date
 *  is the day they arrived rather than the day chosen (doc-dates.test.mjs pins the two equal). */
export const HUDDLE_FLOW_UPLOADER = 'power-automate';

/**
 * The day a Huddle is FOR, from the date it is filed under, when it arrived and who put it up ("A HUDDLE THE
 * FLOW DELIVERS AFTER MIDDAY IS TOMORROW'S", above).
 * @param {unknown} date 'YYYY-MM-DD' as filed
 * @param {unknown} uploadedAt when it arrived — a Firestore Timestamp, a Date or milliseconds; absent while pending
 * @param {unknown} uploadedBy who put it up — `HUDDLE_FLOW_UPLOADER` for the flow, a member's name by hand
 * @returns {string|null} 'YYYY-MM-DD', or null when `date` is not a date
 */
export function huddleForDate(date, uploadedAt, uploadedBy) {
    if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
    if (uploadedBy !== HUDDLE_FLOW_UPLOADER) return date;   // by hand, or not known: the day chosen
    const at = /** @type {any} */ (uploadedAt);
    const ms = typeof at?.toMillis === 'function' ? at.toMillis() : at instanceof Date ? at.getTime() : typeof at === 'number' ? at : NaN;
    if (!Number.isFinite(ms)) return date;
    const parts = new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23',
    }).formatToParts(new Date(ms));
    const get = (/** @type {string} */ type) => parts.find(p => p.type === type)?.value ?? '';
    if (`${get('year')}-${get('month')}-${get('day')}` !== date || Number(get('hour')) < HUDDLE_NEXT_DAY_FROM_HOUR) return date;
    const [y, m, d] = date.split('-').map(Number);
    const next = new Date(Date.UTC(y, m - 1, d + 1));
    return next.toISOString().slice(0, 10);
}

/** The latest date this device knows for a kind, or '' when none. @param {'huddle'|'circular'|'newsletter'} kind @returns {string} */
export function docDate(kind) {
    if (kind === 'newsletter') return latestNewsletterDate() ?? '';
    return _memo[kind] ?? lsGet(DOC_DATE_KEYS[kind]) ?? '';
}

/**
 * ── WHETHER THE LATEST HUDDLE OPENS AS A FILE (owner, 11 Dec 2026: "Why does the huddle require an extra button when
 * it is a pdf but the retail circular pops up straight away?") ──────────────────────────────────────────────────────
 * A Huddle the app could turn into a page (`htmlContent`, a Word document converted) is read IN the Calendar's viewer;
 * any other — a PDF, or a Word document whose conversion failed — opens as a file, through the viewer's Open button.
 * The ☰ menu's row opens a FILE Huddle in one tap, as the Circular's does (nav-latest-doc.js), but it must open its tab
 * ON the tap, before any read could say which kind the latest is. So it asks this: what this device last heard, from
 * the same three places as the date (the Calendar's listener, Operations' check, the menu's own read). Unknown is not
 * a file: the row then goes to the viewer, as it always did, and a guess the other way is put right by the read
 * (nav-latest-doc.js hands an in-app Huddle back to the viewer and closes the tab).
 */
export const HUDDLE_FORM_KEY = 'myb_huddle_opens_as';

/**
 * Keep whether the latest Huddle opens as a file ('file') or in the app ('page'); '' when there is none.
 * @param {{ htmlContent?: unknown }|null|undefined} huddle the latest Huddle's record, or null when the server says there is none
 */
export function recordHuddleForm(huddle) {
    const value = !huddle ? '' : (typeof huddle.htmlContent === 'string' && huddle.htmlContent.trim() ? 'page' : 'file');
    _memo.huddleForm = value;
    lsSet(HUDDLE_FORM_KEY, value);
}

/** Did this device last hear that the latest Huddle opens as a file? Unknown is no. @returns {boolean} */
export function huddleOpensAsFile() {
    return (_memo.huddleForm ?? lsGet(HUDDLE_FORM_KEY) ?? '') === 'file';
}

/**
 * The menu's words for a date: "for Fri 28 Nov" (a Huddle), "Fri 27 Nov" (an issue), with the year when it is
 * not this year's; '' when this device does not know it.
 * @param {'huddle'|'circular'|'newsletter'} kind @param {Date} [now]
 * @returns {string}
 */
export function docDateLabel(kind, now = new Date()) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(docDate(kind));
    if (!m) return '';
    const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    if (d.getMonth() !== Number(m[2]) - 1) return '';
    const words = formatWeekdayDate(d, d.getFullYear() !== now.getFullYear());
    return kind === 'huddle' ? `for ${words}` : words;
}

/**
 * Ask the server for the latest Circular's date and keep it — the Newsletter check's twin. Waits for `ready`,
 * asks nothing while the documents are shut, and never rejects: a failed read keeps what the device knew.
 * @param {{ ready: Promise<any>, canRead: () => boolean, fetchLatest: () => Promise<any> }} deps
 */
export async function checkLatestCircular({ ready, canRead, fetchLatest }) {
    try {
        await ready;
        if (!canRead()) return;
        const latest = await fetchLatest();
        recordDocDate('circular', latest?.date ?? null);
    } catch (err) {
        console.warn('[circular] could not check the latest issue; the ☰ menu keeps the date this device knew', /** @type {{ code?: string }|null|undefined} */ (err)?.code ?? err);
    }
}

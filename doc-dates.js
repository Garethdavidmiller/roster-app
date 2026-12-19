// @ts-check
/**
 * doc-dates.js — the date of the latest Daily Huddle, Weekly Retail Circular and Marylebone Newsletter, as
 * this device last heard it, for the ☰ menu (owner, 27 Nov 2026: "show the issue date in the menu before
 * opening the document, so staff can tell whether it's the one they've already read").
 *
 * ── WHERE EACH DATE COMES FROM ───────────────────────────────────────────────────────────────────
 * Nothing here reads the server on its own. The Newsletter's date is newsletter-recency.js's (which decides
 * whether the row shows at all; this only words it). The Huddle's and the Circular's are recorded by whichever of
 * three readers heard last: the Calendar (its Huddle listener, calendar-huddle-viewer.js, and its once-a-load
 * `checkLatest`), the ☰ menu's own read when a row is tapped (nav-latest-doc.js), and Operations' status
 * rows (operations-status-chips.js) — so every page's drawer shows the latest date this device has heard. A date
 * this device has never heard is never guessed.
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
import { latestNewsletterDate, recordLatestNewsletter, announceDocDates } from './newsletter-recency.js';
import { formatWeekdayDate, formatDayMonthYear, parseISODate, londonClock } from './date-format.js';

/** Where this device keeps each latest date ('' once the server has said there is none). Device-level:
 *  the documents are the same whoever is signed in. */
export const DOC_DATE_KEYS = Object.freeze({ huddle: 'myb_huddle_latest', circular: 'myb_circular_latest' });

/** This page's copies, for a device whose storage refuses them. @type {Record<string, string>} */
const _memo = {};

/** @typedef {'huddle'|'circular'|'newsletter'} DocKind */

/**
 * Keep the latest date of a kind as the server gave it. The Newsletter's is newsletter-recency.js's store, which
 * the ☰ button's six-week rule reads; the other two are kept here.
 * @param {DocKind} kind @param {unknown} issueDate 'YYYY-MM-DD', or null when there is none
 */
export function recordDocDate(kind, issueDate) {
    if (kind === 'newsletter') { recordLatestNewsletter(issueDate); return; }
    const value = typeof issueDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(issueDate) ? issueDate : '';
    _memo[kind] = value;
    lsSet(DOC_DATE_KEYS[kind], value);
    announceDocDates();
}

/** Is this a real 'YYYY-MM-DD' date — 2026-02-30 is not? @param {unknown} iso @returns {iso is string} */
function _isRealIso(iso) {
    if (typeof iso !== 'string') return false;
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
    if (!m) return false;
    const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
    return d.toISOString().slice(0, 10) === iso;
}

/**
 * This device has just uploaded a document of this kind (Operations): the latest is now at least this one, so it is
 * kept unless the device already knows a later one — an older issue filed for the record must not stand in for a
 * newer one. The card hands over the newest date it knows (doc-upload.js `onUploaded`): a hand-uploaded Huddle's own
 * day, which is the day it is for (`huddleForDate`, below), or the newer one its receipt has just read. Before this an
 * upload left the date the Calendar last heard, so Operations' row (operations-status-chips.js) and the ☰ menu on that
 * page named the document before the one just filed. ONE rule for the three kinds (docs-notifs-15): it was written
 * three times, in two modules.
 * @param {DocKind} kind @param {string} date 'YYYY-MM-DD'
 */
export function noteUploaded(kind, date) {
    if (!_isRealIso(date)) return;
    const known = docDate(kind);
    if (_isRealIso(known) && known >= date) return;   // ISO dates order as strings
    recordDocDate(kind, date);
}

/** 12:00 London time: a Huddle arriving from this hour on is the next day's (owner, 27 Nov 2026). */
export const HUDDLE_NEXT_DAY_FROM_HOUR = 12;

/** The `uploadedBy` the Power Automate flow writes (functions/huddle-ingest.js) — the only uploads whose date
 *  is the day they arrived rather than the day chosen (doc-dates.test.mjs pins the two equal). */
export const HUDDLE_FLOW_UPLOADER = 'power-automate';

/** An arrival time as milliseconds — a Firestore Timestamp, a Date or a number; NaN for anything else (a write still
 *  pending carries none). @param {unknown} at @returns {number} */
function _millis(at) {
    const a = /** @type {any} */ (at);
    return typeof a?.toMillis === 'function' ? a.toMillis() : a instanceof Date ? a.getTime() : typeof a === 'number' ? a : NaN;
}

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
    const ms = _millis(uploadedAt);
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

/**
 * ── A HAND UPLOAD ASKS BEFORE IT REPLACES A HUDDLE ALREADY FILED (docs-notifs-2, 18 Dec 2026) ──────────────────────
 * A Huddle is filed under its date, and an upload for that date REPLACES whatever is there — the whole record and
 * its file. The trap is the evening: the flow files the next day's plan under TODAY (above), and Operations' card
 * offers today, so an admin correcting "today's" Huddle at 20:00 silently replaced the plan staff were about to read
 * for tomorrow — no warning, a receipt saying all was well, and no notification (an update is not a new Huddle). The
 * card now reads the date first (`getHuddleFiledOn`) and, when a Huddle is there, asks with these words. What the
 * upload DOES is unchanged: the admin chooses.
 *
 * The question for replacing `record`, filed under `date`; null when nothing there holds a file.
 * @param {{ storageUrl?: unknown, uploadedAt?: unknown, uploadedBy?: unknown }|null|undefined} record
 * @param {string} date 'YYYY-MM-DD', the date chosen on the card
 * @param {string|null} [currentUser] the admin uploading, so their own earlier upload reads "You uploaded"
 * @returns {{ title: string, message: string }|null}
 */
export function huddleReplaceQuestion(record, date, currentUser = null) {
    if (!record || typeof record.storageUrl !== 'string' || !record.storageUrl) return null;
    const words = (/** @type {string} */ iso) => formatDayMonthYear(parseISODate(iso));
    const ms = _millis(record.uploadedAt);
    const when = Number.isFinite(ms) ? ` at ${londonClock(ms)}` : '';
    const by = typeof record.uploadedBy === 'string' ? record.uploadedBy.trim() : '';
    const who = by === HUDDLE_FLOW_UPLOADER ? `The Huddle email delivered a Huddle for this date${when}.`
        : by && by === currentUser ? `You uploaded a Huddle for this date${when}.`
        : by ? `${by} uploaded a Huddle for this date${when}.`
        : 'A Huddle is already filed for this date.';
    const forDay = huddleForDate(date, record.uploadedAt, record.uploadedBy);
    const tomorrows = forDay && forDay !== date
        ? ` It arrived after midday, so it is the plan for ${words(forDay)}.`
        : '';
    const instead = tomorrows ? ` If your file is the plan for ${words(/** @type {string} */ (forDay))}, choose that date instead.` : '';
    return {
        title: `Replace the Huddle for ${words(date)}?`,
        message: `${who}${tomorrows} Uploading replaces it with your file.${instead}`,
    };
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
 * Ask the server for the latest date of a kind and keep it — the Calendar's once-a-load check, for the Newsletter (whose
 * date decides whether its ☰ button shows at all, newsletter-recency.js) and the Circular. Waits for `ready` (the
 * page's session), asks nothing while `canRead()` says the documents are shut, and never rejects: a refused or failed
 * read leaves this device's answer as it was. One check for every kind (docs-notifs-15).
 * @param {DocKind} kind
 * @param {{ ready: Promise<any>, canRead: () => boolean, fetchLatest: () => Promise<any> }} deps
 *   fetchLatest — the latest document's data, or null when none has been uploaded (firebase-client.js `getLatest…`,
 *   the same read the ☰ row opens)
 * @returns {Promise<void>}
 */
export async function checkLatest(kind, { ready, canRead, fetchLatest }) {
    try {
        await ready;
        if (!canRead()) return;
        const latest = await fetchLatest();
        recordDocDate(kind, latest?.date ?? null);
    } catch (err) {
        // Kept as it was: a read that could not answer says nothing about the document. Offline this is the normal
        // path (latestIn refuses an empty cache), so it is a warning for a developer, not an error.
        console.warn(`[${kind}] could not check the latest; the ☰ menu keeps the date this device knew`, /** @type {{ code?: string }|null|undefined} */ (err)?.code ?? err);
    }
}

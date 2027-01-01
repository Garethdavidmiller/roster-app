// @ts-check
/**
 * doc-dates.js — the date of the latest Daily Huddle, Weekly Retail Circular and Marylebone Newsletter, as this
 * device last heard it, for the ☰ menu (owner decision: "show the issue date in the menu before opening the document,
 * so staff can tell whether it's the one they've already read").
 *
 * ── WHERE EACH DATE COMES FROM ──
 * Nothing here reads the server on its own. The Newsletter's date is newsletter-recency.js's (which decides whether
 * the row shows; this only words it). The Huddle's and Circular's are recorded by whichever reader heard last: the
 * Calendar (calendar-huddle-viewer.js's listener, and `checkLatest` once a load), the ☰ menu's own read
 * (nav-latest-doc.js), and Operations' status rows (operations-status-chips.js). A date this device has never heard
 * is never guessed.
 *
 * ── WHAT A DATE MEANS ──
 * A Huddle's date is the day it plans ("for Sat 28 Nov"); a Circular's or Newsletter's is its issue date ("Fri 27
 * Nov"). Another year's date carries its year.
 *
 * ── A HUDDLE THE FLOW DELIVERS AFTER MIDDAY IS TOMORROW'S (owner decision) ──
 * The Power Automate flow files every Huddle under the London date its email ARRIVED, and the evening's Huddle plans
 * the next day. So one delivered BY THE FLOW (`uploadedBy` is `HUDDLE_FLOW_UPLOADER`), filed under the day it
 * arrived, at 12:00 London time or later, is the next day's (`huddleForDate`). Everything else is taken as filed: an
 * upload BY HAND names its own day, though it carries `uploadedAt` too; an unknown `uploadedBy` or arrival time (a
 * write still pending) is never guessed at; and a date other than the arrival day already names its own, so the rule
 * can never move a date twice.
 *
 * Pure apart from `ls.js` and newsletter-recency.js's store. Tests: doc-dates.test.mjs.
 */
import { lsGet, lsSet } from './ls.js';
import { latestNewsletterDate, recordLatestNewsletter, announceDocDates, isoDayNumber } from './newsletter-recency.js';
import { formatWeekdayDate, formatDayMonthYear, formatISO, parseISODate, londonClock, londonDate, londonNow } from './date-format.js';

/**
 * Where this device keeps each date ('' once the server has said there is none). Device-level: the documents are the
 * same whoever is signed in.
 */
export const DOC_DATE_KEYS = Object.freeze({ huddle: 'myb_huddle_latest', circular: 'myb_circular_latest' });

/** This page's copies, for a device whose storage refuses them. @type {Record<string, string>} */
const _memo = {};

/** @typedef {'huddle'|'circular'|'newsletter'} DocKind */

/**
 * Keep the latest date of a kind as the server gave it.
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
const _isRealIso = (iso) => isoDayNumber(iso) !== null;

/**
 * This device has just uploaded a document: keep its date unless a later one is already known — an older issue filed
 * for the record must not stand in for a newer one. The card hands over the newest date it knows (doc-upload.js
 * `onUploaded`). `newest`: the server has just said this IS the newest, so its day stands even where this device knew a
 * later one: that was the evening Huddle this upload has replaced.
 * @param {DocKind} kind @param {string} date 'YYYY-MM-DD' @param {boolean} [newest]
 */
export function noteUploaded(kind, date, newest = false) {
    if (!_isRealIso(date)) return;
    if (newest) { recordDocDate(kind, date); return; }
    const known = docDate(kind);
    if (_isRealIso(known) && known >= date) return;   // ISO dates order as strings
    recordDocDate(kind, date);
}

/** 12:00 London time: a Huddle arriving from this hour on is the next day's (owner decision). */
export const HUDDLE_NEXT_DAY_FROM_HOUR = 12;

/**
 * The `uploadedBy` the Power Automate flow writes (functions/huddle-ingest.js; doc-dates.test.mjs pins the two
 * equal).
 */
export const HUDDLE_FLOW_UPLOADER = 'power-automate';

/**
 * An arrival time in milliseconds, from a Firestore Timestamp, a Date or a number; NaN for anything else.
 * @param {unknown} at @returns {number}
 */
function _millis(at) {
    const a = /** @type {any} */ (at);
    return typeof a?.toMillis === 'function' ? a.toMillis() : a instanceof Date ? a.getTime() : typeof a === 'number' ? a : NaN;
}

/**
 * The day a Huddle is FOR (the header's rule).
 * @param {unknown} date 'YYYY-MM-DD' as filed
 * @param {unknown} uploadedAt a Firestore Timestamp, a Date or milliseconds; absent while pending
 * @param {unknown} uploadedBy `HUDDLE_FLOW_UPLOADER` for the flow, a member's name by hand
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
 * ── A HAND UPLOAD ASKS BEFORE IT REPLACES A HUDDLE ALREADY FILED ──
 * An upload REPLACES the whole record and file for its date. The trap is the evening: the flow files the next day's
 * plan under TODAY and the card offers today, so correcting "today's" Huddle at 20:00 would silently replace the plan
 * staff are about to read for tomorrow, with no notification. So the card reads the date first (`getHuddleFiledOn`)
 * and asks with these words; the admin chooses.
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
    const ms = _millis(record.uploadedAt), day = londonDate(ms);
    // The day too, unless it is the day asked about: a file can go up days before or after its date.
    const when = !Number.isFinite(ms) ? '' : `${formatISO(day) === date ? '' : ` on ${formatDayMonthYear(day)}`} at ${londonClock(ms)}`;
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
 * ── WHETHER THE LATEST HUDDLE OPENS AS A FILE (owner decision: "Why does the huddle require an extra button when it
 * is a pdf but the retail circular pops up straight away?") ──
 * A Huddle with `htmlContent` is read IN the Calendar's viewer; any other opens as a file. The ☰ menu opens a FILE
 * Huddle in one tap (nav-latest-doc.js), but must open its tab ON the tap, before a read could say which kind it is —
 * so it asks what this device last heard. Unknown is not a file: the row then goes to the viewer, and a wrong guess
 * the other way is put right by the read.
 */
export const HUDDLE_FORM_KEY = 'myb_huddle_opens_as';

/**
 * Keep whether the latest Huddle opens as a file ('file') or in the app ('page'); '' when there is none.
 * @param {{ htmlContent?: unknown }|null|undefined} huddle null when the server says there is none
 */
export function recordHuddleForm(huddle) {
    const value = !huddle ? '' : (typeof huddle.htmlContent === 'string' && huddle.htmlContent.trim() ? 'page' : 'file');
    _memo.huddleForm = value;
    lsSet(HUDDLE_FORM_KEY, value);
}

/** Unknown is no. @returns {boolean} */
export function huddleOpensAsFile() {
    return (_memo.huddleForm ?? lsGet(HUDDLE_FORM_KEY) ?? '') === 'file';
}

/**
 * The menu's words for a date: "for Fri 28 Nov" (a Huddle), "Fri 27 Nov" (an issue); '' when not known.
 * @param {'huddle'|'circular'|'newsletter'} kind @param {Date} [now]
 * @returns {string}
 */
export function docDateLabel(kind, now = londonNow()) {
    const iso = docDate(kind);
    if (!_isRealIso(iso)) return '';
    const d = parseISODate(iso);
    const words = formatWeekdayDate(d, d.getFullYear() !== now.getFullYear());
    return kind === 'huddle' ? `for ${words}` : words;
}

/**
 * The Calendar's once-a-load check of a kind's latest date. Asks nothing while `canRead()` says the documents are
 * shut, and never rejects: a refused or failed read leaves this device's answer as it was.
 * @param {DocKind} kind
 * @param {{ ready: Promise<any>, canRead: () => boolean, fetchLatest: () => Promise<any> }} deps
 *   `fetchLatest` — the latest document's data, or null when none has been uploaded
 * @returns {Promise<void>}
 */
export async function checkLatest(kind, { ready, canRead, fetchLatest }) {
    try {
        await ready;
        if (!canRead()) return;
        const latest = await fetchLatest();
        recordDocDate(kind, latest?.date ?? null);
    } catch (err) {
        // Normal offline (latestIn refuses an empty cache), so a warning, not an error.
        console.warn(`[${kind}] could not check the latest; the ☰ menu keeps the date this device knew`, /** @type {{ code?: string }|null|undefined} */ (err)?.code ?? err);
    }
}

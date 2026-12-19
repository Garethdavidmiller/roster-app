// @ts-check
/**
 * notice-archive.js — the App Notices archive: what a one-time notice leaves behind once it has been seen,
 * how long it is kept, and when a notice is too old to show at all.
 *
 * RULES — what the archive holds, for how long, how a legacy record migrates, how a posting date is counted;
 * the drawer only renders them, and the pages that archive a notice import the calls from here. The archive
 * is this DEVICE's storage, which Safari wipes and an installed app keeps separately, so an empty archive
 * says nothing about whether notices were posted. Imports only `ls.js`, so it loads in Node.
 */
import { lsGet, lsSet } from './ls.js';
import { MONTH_ABB, formatDayMonthYear } from './date-format.js';

/** localStorage key for the archived notices list. */
const NOTICES_KEY = 'myb_app_notices';
/** Archive entries older than this are pruned from localStorage. */
const ARCHIVE_EXPIRY_DAYS = 180;
/** The archive keeps the newest this many. */
const ARCHIVE_MAX = 50;

/**
 * "D Mon YYYY" → epoch ms, the month read from the app's one table (date-format.js). Anything that is not a string
 * is NaN, never a throw: `isNoticeExpired(undefined)` threw on `.trim()`, and a notice's IIFE that asks it with a
 * missing date would end the wiring of every notice after it. @param {any} str
 */
function _parseNoticeDate(str) {
    if (typeof str !== 'string') return NaN;
    const [d, mon, y] = str.trim().split(/\s+/);
    const m = MONTH_ABB.indexOf(mon);
    return (m === -1) ? NaN : new Date(+y, m, +d).getTime();
}

/**
 * A notice's posting date as the app writes a date with its year: the month in full ("22 October 2026").
 * DISPLAY ONLY: the stored date stays "D Mon YYYY", because it is also the notice's expiry key and
 * `_parseNoticeDate` reads only that form — respelt, `isNoticeExpired('16 November 2026', 1)` is false for
 * ever and the notice never ends. Anything it cannot read comes back as given.
 * @param {string} dateStr  "D Mon YYYY"
 * @returns {string}
 */
export function noticeDateInFull(dateStr) {
    const posted = _parseNoticeDate(String(dateStr ?? ''));
    if (isNaN(posted)) return dateStr ?? '';
    return formatDayMonthYear(new Date(posted));
}

/**
 * Returns true once `days` whole CALENDAR days have begun since a notice's posting date — from the local
 * midnight that starts day `days` after it. Use to silently dismiss stale notices on a new device:
 *   if (isNoticeExpired(NOTICE_DATE))     { lsSet(DONE_KEY, '1'); return; }  // 28-day (default)
 *   if (isNoticeExpired(NOTICE_DATE, 90)) { lsSet(DONE_KEY, '1'); return; }  // 90-day (long)
 * `isNoticeExpired(day, 1)` is "its last day is `day`": offered all that day, gone at the next midnight.
 * COUNTED IN DAYS, NOT MILLISECONDS (docs-notifs-20, 18 Dec 2026): it was 86,400,000 ms a day from local
 * midnight, and the day the clocks change is 23 or 25 hours long — a last day of 25 Oct 2026 ended at 23:00,
 * one of 28 Mar 2027 at 01:00 the next morning. Day numbers come from each date's own figures, in UTC, so
 * no clock change moves them (as newsletter-recency.js `_dayNumber`).
 * @param {string} dateStr - "D Mon YYYY", e.g. "22 Jun 2026"
 * @param {number} [days=28] - expiry window: 28 for short-range, 90 for long-range
 */
export function isNoticeExpired(dateStr, days = 28) {
    const posted = _parseNoticeDate(dateStr);
    if (isNaN(posted)) return false;
    const dayNumber = (/** @type {Date} */ d) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86_400_000;
    return dayNumber(new Date()) - dayNumber(new Date(posted)) >= days;
}

/**
 * Has a record's own last day ("D Mon YYYY", `until`) passed? The whole of that day is still offered, as
 * `isNoticeExpired(day, 1)` counts it. A record without one keeps only the 180-day limit.
 * @param {{ until?: unknown }} n
 */
const _pastItsLastDay = n => typeof n.until === 'string' && isNoticeExpired(n.until, 1);

/**
 * Archive a notice so it appears in the App Notices panel. Call this when the user dismisses a notice
 * lightbox. Entries older than ARCHIVE_EXPIRY_DAYS (180) are pruned automatically.
 * A RECORD MAY END ON A DAY OF ITS OWN (`until`, owner, 5 Dec 2026): the Christmas message leaves App Notices
 * once its last day has passed, on every page, rather than sitting in the list into the spring. It is read
 * here and in `readArchivedNotices`, so the list stops showing it at that midnight whether or not anything
 * is archived again.
 * @param {{ id: string, title: string, section: string, date: string, body: string, until?: string }} notice
 */
export function archiveNotice({ id, title, section, date, body, until }) {
    try {
        const expiryMs = ARCHIVE_EXPIRY_DAYS * 86_400_000;
        const now    = Date.now();
        const nowIso = new Date(now).toISOString();

        // Parse defensively — malformed or non-array stored data must not stop a new
        // notice being saved (it just starts a fresh archive).
        let parsed;
        try { parsed = JSON.parse(lsGet(NOTICES_KEY) || '[]'); } catch { parsed = []; }
        const records = Array.isArray(parsed) ? parsed : [];

        const kept = records
            // Drop non-object members first: a null element would become `{ ...null, archivedAt }`, a
            // content-less record that survives the expiry filter and renders as a blank card.
            .filter(n => n && typeof n === 'object')
            // Stamp legacy records (no archivedAt) with `now` instead of dropping them, or the first archive
            // write after an upgrade wipes the user's whole notice history.
            .map(n => n.archivedAt ? n : { ...n, archivedAt: nowIso })
            .filter(n => {
                const t = new Date(n.archivedAt).getTime();
                return Number.isFinite(t) && (now - t) < expiryMs && !_pastItsLastDay(n);
            });

        // A RE-POST REPLACES ITS OLD RECORD. The same id with a DIFFERENT posting date is the notice run
        // again, and keeping the first record showed the first run's date and words, aged from the FIRST
        // dismissal. The same id and date stays idempotent: a notice may archive on every showing, and that
        // must not refresh its age or move it to the top.
        const existing = kept.filter(n => n.id !== id || n.date === date);
        if (!existing.some(n => n.id === id)) {
            existing.unshift({ id, title, section, date, body, ...(until ? { until } : {}), archivedAt: nowIso });
        }
        // Always write back so the legacy migration and expiry pruning persist even on
        // the idempotent path (the same notice id archived again).
        lsSet(NOTICES_KEY, JSON.stringify(existing.slice(0, ARCHIVE_MAX)));
    } catch (e) {
        console.warn('[Nav] archiveNotice failed:', e);
    }
}

/**
 * Put corrected words on a notice ALREADY in this device's archive — same id and date — keeping its place and
 * age. For words that went out of date while the record is still listed ("the new timetable starts on Sunday
 * 13 December" is wrong from that Sunday, and the archive keeps 180 days). `archiveNotice` cannot do it: the
 * same id and date is idempotent there. A device that never archived the notice gets nothing; one whose
 * record already says this writes nothing. Never throws.
 * @param {{ id: string, date: string, title: string, body: string }} notice
 */
export function reviseArchivedNotice({ id, date, title, body }) {
    try {
        const parsed = JSON.parse(lsGet(NOTICES_KEY) || '[]');
        if (!Array.isArray(parsed)) return;
        let changed = false;
        const revised = parsed.map(n => {
            if (!n || typeof n !== 'object' || n.id !== id || n.date !== date) return n;
            if (n.title === title && n.body === body) return n;
            changed = true;
            return { ...n, title, body };
        });
        if (changed) lsSet(NOTICES_KEY, JSON.stringify(revised));
    } catch (e) {
        console.warn('[Nav] reviseArchivedNotice failed:', e);
    }
}

/**
 * The archive as the App Notices panel lists it, newest first. Never throws: unreadable storage, or valid
 * JSON that is not an array (`{}` from corruption), reads as an empty archive — a non-array once broke the
 * panel with a TypeError on `forEach`. A `null` or bare value in the list is skipped too: the panel reads
 * each entry's fields, and `archiveNotice` drops such members on its next write.
 * @returns {any[]}
 */
export function readArchivedNotices() {
    try {
        const p = JSON.parse(lsGet(NOTICES_KEY) || '[]');
        const now = Date.now(), expiryMs = ARCHIVE_EXPIRY_DAYS * 86_400_000;
        // ONE AGE LIMIT FOR READING AND WRITING: the write prunes, but a device that archived nothing new
        // would go on listing a notice from 300 days ago. A record with no `archivedAt` is a legacy one the
        // next write stamps with today (above), so it is kept here too; one whose `archivedAt` cannot be read
        // is DROPPED here, as the next write drops it.
        const fresh = (/** @type {any} */ n) => {
            if (_pastItsLastDay(n)) return false;   // its own last day has passed (`until`)
            if (!n.archivedAt) return true;
            const t = new Date(n.archivedAt).getTime();
            return Number.isFinite(t) && (now - t) < expiryMs;
        };
        return Array.isArray(p) ? p.filter(n => n && typeof n === 'object' && fresh(n)) : [];
    } catch (_) { return []; }
}

/**
 * THE NOTICES APP NOTICES CAN SHOW AGAIN IN FULL (owner, 4 Dec 2026) — "Read in full" on their record, which opens the
 * notice itself, photo, links and all. Only these: a notice whose words stay true and which asks nothing of the
 * reader. The history notices, and the two that explain a part of the app (Team View, the Links Selector). The
 * install, move, timetable and New link notices are LEFT OUT: their words go out of date, or their buttons act.
 * Every one is a Calendar notice (calendar-notices.js holds the opener for each, and its test holds the two lists
 * equal); from any other page the record leads to the Calendar, which opens it (`readAgainHref`).
 * A notice's 180-day clean-up takes its id off this list with its markup, so a record that outlives it goes back to
 * its summary alone.
 */
export const READ_AGAIN_IDS = Object.freeze(['christmas-carol-2026', 'project-evergreen-2026', 'adrian-shooter-2026', 'baker-street-bank-2026', 'west-hampstead-2026', 'marylebone-platforms-2026', 'marylebone-revamp-2026', 'marylebone-closure-2026', 'watkins-tower-2026', 'beatles-2026', 'great-central-2026', 'balcombe-street-2026', 'links-selector-2026', 'team-view-2026']);

/** Can App Notices show this record's notice again in full? @param {unknown} id @returns {boolean} */
export function noticeReadsAgain(id) {
    return typeof id === 'string' && READ_AGAIN_IDS.includes(id);
}

/** The query that asks the Calendar to show a notice again (calendar-notices.js reads it once, then drops it). */
export const READ_AGAIN_PARAM = 'notice';

/**
 * Where a record's "Read in full" leads from a page that does not hold the notice: the Calendar, asked to open it.
 * Relative, so the Pages mirror's `/roster-app/` path is kept. @param {string} id @returns {string}
 */
export function readAgainHref(id) {
    return `./?${READ_AGAIN_PARAM}=${encodeURIComponent(id)}`;
}

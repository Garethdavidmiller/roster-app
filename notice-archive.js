// @ts-check
/**
 * notice-archive.js — the App Notices archive: what a one-time notice leaves behind once seen, how long it is kept,
 * and when a notice is too old to show.
 *
 * The drawer only renders these RULES; a page that archives a notice imports the calls from here. The archive is this
 * DEVICE's storage, which Safari wipes and an installed app keeps separately, so an empty archive says nothing about
 * whether notices were posted. Imports only leaves, so it loads in Node.
 */
import { lsGet, lsSet } from './ls.js';
import { MONTH_ABB, formatDayMonthYear, formatISO, londonDate } from './date-format.js';

const NOTICES_KEY = 'myb_app_notices';
const ARCHIVE_EXPIRY_DAYS = 180;
const DAY_MS = 86_400_000;
const ARCHIVE_MAX = 50;

/**
 * "D Mon YYYY" → epoch ms. Anything that is not a string is NaN, never a throw: one row with a missing date would end
 * the wiring of every notice after it.
 * @param {any} str
 */
function _parseNoticeDate(str) {
    if (typeof str !== 'string') return NaN;
    const [d, mon, y] = str.trim().split(/\s+/);
    const m = MONTH_ABB.indexOf(mon);
    return (m === -1) ? NaN : new Date(+y, m, +d).getTime();
}

/**
 * A notice's posting date with the month in full ("22 October 2026"); anything unreadable comes back as given.
 * DISPLAY ONLY: the stored date stays "D Mon YYYY", the one form `_parseNoticeDate` reads. Respelt, a last day would
 * never pass and the notice would never end.
 * @param {string} dateStr  "D Mon YYYY"
 * @returns {string}
 */
export function noticeDateInFull(dateStr) {
    const posted = _parseNoticeDate(String(dateStr ?? ''));
    if (isNaN(posted)) return dateStr ?? '';
    return formatDayMonthYear(new Date(posted));
}

/**
 * Is this day ("D Mon YYYY") over IN LONDON? A last day is offered to its last minute and gone from the next midnight there,
 * wherever the phone is: a notice can carry a deadline ("message Howard by Mon 28 Dec"). Read from the calendar, never as 24
 * hours: a clock-change day is 23 or 25 hours long. An unreadable day is not over.
 * @param {string} day
 */
export function dayHasPassed(day) {
    const starts = _parseNoticeDate(day), since = Date.now() - starts;
    // No clock is a day from London's, so only near the end is London asked: a page's first time-zone formatter is slow on a phone.
    if (!(since > 0 && since < 2 * DAY_MS)) return since > 0;
    return formatISO(londonDate(Date.now())) > formatISO(new Date(starts));
}

/**
 * Has a record's own last day (`until`) passed? Without one, only the 180-day limit applies.
 * @param {{ until?: unknown }} n
 */
const _pastItsLastDay = n => typeof n.until === 'string' && dayHasPassed(n.until);

/**
 * Archive a notice so it appears in App Notices, pruning entries older than ARCHIVE_EXPIRY_DAYS.
 * A RECORD MAY END ON A DAY OF ITS OWN (`until`, owner decision): the Christmas message leaves App Notices once its
 * last day has passed. `readArchivedNotices` checks it too, so it goes at that midnight regardless.
 * @param {{ id: string, title: string, section: string, date: string, body: string, until?: string }} notice
 */
export function archiveNotice({ id, title, section, date, body, until }) {
    try {
        const expiryMs = ARCHIVE_EXPIRY_DAYS * DAY_MS;
        const now    = Date.now();
        const nowIso = new Date(now).toISOString();

        // Malformed or non-array stored data must not stop a new notice being saved: it starts a fresh archive.
        let parsed;
        try { parsed = JSON.parse(lsGet(NOTICES_KEY) || '[]'); } catch { parsed = []; }
        const records = Array.isArray(parsed) ? parsed : [];

        const kept = records
            // Drop non-objects first: `{ ...null, archivedAt }` would survive the expiry filter as a blank card.
            .filter(n => n && typeof n === 'object')
            // Stamp a legacy record (no archivedAt) with now; dropping it would wipe the history on the first write.
            .map(n => n.archivedAt ? n : { ...n, archivedAt: nowIso })
            .filter(n => {
                const t = new Date(n.archivedAt).getTime();
                return Number.isFinite(t) && (now - t) < expiryMs && !_pastItsLastDay(n);
            });

        // A RE-POST REPLACES ITS OLD RECORD: the same id with a DIFFERENT date is the notice run again, with new words
        // and a new age. The same id and date is idempotent: a notice may archive on every showing, and that must not
        // refresh its age or move it to the top.
        const existing = kept.filter(n => n.id !== id || n.date === date);
        if (!existing.some(n => n.id === id)) {
            existing.unshift({ id, title, section, date, body, ...(until ? { until } : {}), archivedAt: nowIso });
        }
        // Written back even on the idempotent path, so the legacy stamp and the pruning persist.
        lsSet(NOTICES_KEY, JSON.stringify(existing.slice(0, ARCHIVE_MAX)));
    } catch (e) {
        console.warn('[Nav] archiveNotice failed:', e);
    }
}

/**
 * Put corrected words on a notice ALREADY in this device's archive (same id and date), keeping its place and age: for
 * words that go out of date while the record is still listed. `archiveNotice` cannot, being idempotent there. A device
 * that never archived the notice gets nothing. Never throws.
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
 * The archive as the App Notices panel lists it, newest first. Never throws: unreadable storage, or JSON that is not
 * an array, reads as an empty archive, and a member that is not an object is skipped, because the panel reads fields.
 * @returns {any[]}
 */
export function readArchivedNotices() {
    try {
        const p = JSON.parse(lsGet(NOTICES_KEY) || '[]');
        const now = Date.now(), expiryMs = ARCHIVE_EXPIRY_DAYS * DAY_MS;
        // ONE AGE LIMIT FOR READING AND WRITING: a device that archives nothing new never prunes. A record with no
        // `archivedAt` is a legacy one the next write stamps, so it is kept; an unreadable one is dropped, as there.
        const fresh = (/** @type {any} */ n) => {
            if (_pastItsLastDay(n)) return false;
            if (!n.archivedAt) return true;
            const t = new Date(n.archivedAt).getTime();
            return Number.isFinite(t) && (now - t) < expiryMs;
        };
        return Array.isArray(p) ? p.filter(n => n && typeof n === 'object' && fresh(n)) : [];
    } catch (_) { return []; }
}

/**
 * THE NOTICES APP NOTICES CAN SHOW AGAIN IN FULL (owner decision): "Read in full" on the record opens the notice
 * itself. Only a notice whose words stay true and which asks nothing of the reader: the history notices, Valentine's
 * Day's story, and the two that explain a part of the app (Team View, the Links Selector). The install, move,
 * timetable and New link notices are LEFT OUT: their words go out of date, or their buttons act. Every id is a row of
 * the Calendar's list (calendar-notice-list.js; notice-words.test.mjs holds the two equal), so a notice's 180-day
 * clean-up takes its id off here too, and a record that outlives it shows its summary alone.
 */
export const READ_AGAIN_IDS = Object.freeze(['valentines-2027', 'christmas-carol-2026', 'project-evergreen-2026', 'adrian-shooter-2026', 'baker-street-bank-2026', 'west-hampstead-2026', 'marylebone-platforms-2026', 'marylebone-revamp-2026', 'marylebone-closure-2026', 'watkins-tower-2026', 'beatles-2026', 'great-central-2026', 'balcombe-street-2026', 'links-selector-2026', 'team-view-2026']);

/** Can App Notices show this record's notice again in full? @param {unknown} id @returns {boolean} */
export function noticeReadsAgain(id) {
    return typeof id === 'string' && READ_AGAIN_IDS.includes(id);
}

/** The query that asks the Calendar to show a notice again (calendar-notices.js reads it once and drops it). */
export const READ_AGAIN_PARAM = 'notice';

/**
 * Where "Read in full" leads from a page that does not hold the notice: the Calendar, asked to open it. Relative, so
 * the Pages mirror's `/roster-app/` path is kept.
 * @param {string} id @returns {string}
 */
export function readAgainHref(id) {
    return `./?${READ_AGAIN_PARAM}=${encodeURIComponent(id)}`;
}

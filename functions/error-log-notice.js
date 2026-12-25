'use strict';

/**
 * functions/error-log-notice.js — the RULES of the admin's Error Log notification: which entries count as new, what the
 * notification says, and when one may be sent. Pure; functions/error-log-notify.js does the reads, the send and the
 * record. Tests: error-log-notice.test.mjs.
 *
 * Owner decision: "Do the phone notification, only for my login the master admin". The Operations strip counts real
 * errors only, so the slow-save readings would otherwise arrive silently.
 *
 *   1. AT MOST ONE AN HOUR (`NOTICE_GAP_MS`), counted from the last ATTEMPT, not the last success: a burst rings the
 *      phone once, and a send that reached no device is tried again an hour later.
 *   2. NEW MEANS AFTER THE LAST ENTRY A NOTICE REACHED A DEVICE WITH, so nothing is lost to a phone that could not be
 *      reached: the next notice counts it again.
 *   3. ONLY UNRESOLVED ENTRIES ARE COUNTED: a resolved one has been read. It still moves the line, so it is never
 *      looked at again.
 *   4. A SLOW SAVE IS NAMED APART FROM AN ERROR: both are announced, but a slow save is evidence for the
 *      slow-iPhone-saves investigation, a different kind of news.
 *   5. THE WORDS CARRY COUNTS AND NOTHING ELSE. A push renders on a LOCK SCREEN: no member's name, no page, no message
 *      text, ever.
 *   6. THE FIRST CHECK SEEDS. With no record of a previous notice the line starts NOW: the backlog is not news.
 */

/** The client's spelling of a slow-save entry (client-errors.js → DIAGNOSTIC_PREFIX), copied because a Cloud Function
 * cannot load a browser module; error-log-notice.test.mjs holds the two equal. */
const DIAGNOSTIC_PREFIX = 'Slow save (diagnostic)';

/**
 * Rule 1's hour, counted in checks: one runs every fifteen minutes, so it is the FOURTH after an attempt. The attempt is
 * stamped a second or so after its own check began, so a full hour here made that fourth check wait for the fifth.
 */
const NOTICE_GAP_MS = 55 * 60 * 1000;

/** How many new entries one notice covers. The check reads one more, which PROVES "more than". */
const NOTICE_SCAN_LIMIT = 100;

/** @param {unknown} message @returns {boolean} */
function isSlowSave(message) {
    return typeof message === 'string' && message.startsWith(DIAGNOSTIC_PREFIX);
}

/**
 * Rules 1 and 6: may a notice be considered now?
 * @param {{ announcedThroughMs: number|null, lastAttemptMs: number|null }|null} state  the record, in ms
 * @param {number} nowMs
 * @returns {'seed'|'wait'|'look'}  seed: no record yet, so start the line now and send nothing; wait: attempted within
 *   the hour; look: read what is new
 */
function noticeDue(state, nowMs) {
    if (!state || !Number.isFinite(state.announcedThroughMs)) return 'seed';
    const last = state.lastAttemptMs;
    // |Δ|, not Δ: an attempt stamped far AHEAD of this clock holds for an hour of difference, never for ever.
    if (Number.isFinite(last) && Math.abs(nowMs - /** @type {number} */ (last)) < NOTICE_GAP_MS) return 'wait';
    return 'look';
}

/**
 * Rules 2–4: what the entries after the line amount to.
 * @param {Array<{ message?: unknown, resolved?: unknown }>} entries  oldest first, at most NOTICE_SCAN_LIMIT + 1
 * @returns {{ errors: number, slowSaves: number, more: boolean, examined: number }}
 *   `examined` — how many of `entries` this notice covers; the line moves to the last of them
 */
function summariseNewEntries(entries) {
    const list = Array.isArray(entries) ? entries : [];
    const covered = list.slice(0, NOTICE_SCAN_LIMIT);
    let errors = 0;
    let slowSaves = 0;
    for (const e of covered) {
        if (!e || e.resolved === true) continue;   // rule 3
        if (isSlowSave(e.message)) slowSaves += 1; else errors += 1;
    }
    return { errors, slowSaves, more: list.length > NOTICE_SCAN_LIMIT, examined: covered.length };
}

/**
 * Rules 4 and 5: the notice's words.
 * @param {{ errors: number, slowSaves: number, more: boolean }} summary
 * @returns {{ headline: string, body: string }|null}  null when there is nothing to tell
 */
function noticeWords({ errors, slowSaves, more }) {
    const open = 'Tap to open the Error Log.';
    // Rule 3 FIRST, flood or not, or 101 entries already RESOLVED ring the phone "100+ new".
    const total = errors + slowSaves;
    if (!(total > 0)) return null;
    // A flood is unsplit: the counts cover only the first NOTICE_SCAN_LIMIT, and a split would read as the whole. "At
    // least", never "more than": the entries past the limit are unread here and may all be resolved.
    if (more) return { headline: `Error Log — ${total}+ new`, body: `At least ${total} new ${total === 1 ? 'entry' : 'entries'}. ${open}` };
    const parts = [];
    if (errors > 0) parts.push(`${errors} ${errors === 1 ? 'error' : 'errors'}`);
    if (slowSaves > 0) parts.push(`${slowSaves} ${slowSaves === 1 ? 'slow save' : 'slow saves'}`);
    return { headline: `Error Log — ${total} new`, body: `${parts.join(' and ')}. ${open}` };
}

module.exports = { DIAGNOSTIC_PREFIX, NOTICE_SCAN_LIMIT, isSlowSave, noticeDue, summariseNewEntries, noticeWords };

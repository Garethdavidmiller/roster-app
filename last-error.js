// @ts-check
/**
 * last-error.js — the last error this page caught, remembered for the bug report.
 *
 * error-reporter.js notes every error it catches that its noise filter keeps, whether or not it reaches the
 * Error Log (a repeated, held or over-the-limit one is still the last thing that went wrong), and the About
 * panel's "Report a bug" email quotes it (about-lightbox.js). Matching that line to an Error Log entry is how a
 * colleague's email and the admin's log are read together (owner, 11 Dec 2026).
 *
 * ITS OWN MODULE, WITH NO IMPORTS, because the two that share it must not share their dependencies: the
 * reporter needs Firebase, and the About panel must open, and its email work, on a page whose Firebase never
 * arrived — the very page somebody is most likely to report.
 *
 * Kept for this page load only, in memory: a message can carry a colleague's data (a name in a failed
 * record), and nothing here is stored on the device.
 *
 * @module last-error
 */

/** The longest message quoted, so one runaway error cannot fill the email. */
const MAX_QUOTED = 200;

/** @type {{ message: string, at: Date } | null} */
let _last = null;

/**
 * Remember an error this page caught. Never throws.
 * @param {string} message
 * @param {Date} [at]
 */
export function noteLastError(message, at = new Date()) {
    try {
        const text = String(message ?? '').trim();
        if (text) _last = { message: text.slice(0, MAX_QUOTED), at };
    } catch { /* the reporter's helper must never throw */ }
}

/**
 * The bug report's line for it: the message and the time on the 24-hour clock, or "none" — which is a
 * finding too (the fault was not one the page could catch).
 * @returns {string}
 */
export function lastErrorLine() {
    if (!_last) return 'Last error on this page: none';
    const hh = String(_last.at.getHours()).padStart(2, '0');
    const mm = String(_last.at.getMinutes()).padStart(2, '0');
    return `Last error on this page: ${_last.message} (at ${hh}:${mm})`;
}

/** Forget it — the unit tests' fresh page. */
export function _resetLastErrorForTest() { _last = null; }

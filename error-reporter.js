// @ts-check
/**
 * error-reporter.js — catches uncaught errors, filters noise and duplicates (client-errors.js), and writes the rest
 * to the Firestore `clientErrors` collection, read in the Operations page's Error Log card.
 *
 * ── THE THREE CANONICAL CALL SITES ──
 * Call initErrorReporter() once per page, NEVER bare: without an auth context the rules silently reject every write,
 * so the error log looks HEALTHY because it is broken. Three shapes, because the pages establish identity differently
 * (AUTH_AND_SESSIONS.md invariant 13):
 *
 *   1. `calendar-app.js` waits on `calendarAuthReady` (calendar-access.js), which resolves only once access is
 *      GRANTED to a named member: `calendarAuthReady.finally(() => { initErrorReporter(); … })`. A locked Calendar
 *      never starts the reporter, and nothing signs in anonymously to make it.
 *   2. Pages that expose `sessionReady` — Admin, Settings, Operations, New link and the Links Selector — through ONE
 *      call site, `startSession` in page-start.js: `sessionReady.then(() => { initErrorReporter(); … })`.
 *   3. `paycalc-app.js`, which has no `sessionReady`: `ensureNamedSession(name).catch(() => {}).finally(afterAuth)`,
 *      `afterAuth` running this beside `recordUsage`/`recordPageLatency`. The no-member `else` branch calls
 *      `afterAuth()` directly.
 *
 * ── IT LISTENS FROM THE MOMENT IT LOADS, AND WRITES ONLY ONCE STARTED ──
 * The listeners are attached when this module is evaluated, not by initErrorReporter, or everything thrown while a
 * page loads and its sign-in settles (when most faults happen) is lost. An earlier error is HELD in memory (at most
 * MAX_ERRORS_PER_LOAD) and written when the reporter starts; a page whose sign-in never settles writes nothing.
 *
 * ── AT MOST TEN ERRORS A PAGE LOAD ──
 * The dedup is per MESSAGE, so one fault whose message changes each time would write on every firing. After
 * MAX_ERRORS_PER_LOAD a page load writes ONE more record, saying further errors were not recorded, then nothing. The
 * slow-save diagnostics are not errors and keep their own ceiling of three.
 */

import { APP_VERSION } from './roster-data.js';
import { logClientError, auth } from './firebase-client.js';
import { lsGet } from './ls.js';
import { AUTH_KEY } from './session.js';
import { ERROR_CAPS, shouldReport, DIAGNOSTIC_PREFIX, errorContext, isMidLoadUpdateError } from './client-errors.js';
import { originLabel } from './usage-stats.js';
import { SLOW_SAVE_EVENT } from './slow-save.js';
import { isStandalone } from './display-mode.js';
import { noteLastError } from './last-error.js';

// One write per distinct message.
const _seen = new Set();

export const MAX_ERRORS_PER_LOAD = 10;
/** Not an error message, so it never counts against itself. */
export const ERROR_LIMIT_MESSAGE = `Error limit reached: further errors on this page visit were not recorded (the limit is ${MAX_ERRORS_PER_LOAD})`;
let _written = 0;
let _limitNoted = false;

/** Until initErrorReporter starts it, errors are held, not written. */
let _started = false;
/**
 * @type {{ err: unknown, src: string }[]} Caught before initErrorReporter, oldest first — each written with `caught:
 *   before sign-in` in its context.
 */
const _held = [];

/**
 * The message an error is recorded under. Plain-object rejections (reject({code:…})) are serialised: as "[object
 * Object]" they would share one dedup key and suppress every OTHER object rejection.
 * @param {unknown} err
 */
function _messageOf(err) {
    return (err instanceof Error ? err.message
        : (err !== null && typeof err === 'object')
            ? (() => { try { return JSON.stringify(err).slice(0, 300); } catch { return String(err); } })()
            : String(err ?? '')).trim();
}

/**
 * Every caught error comes through here: noted for the bug report, then written or held. Never throws.
 * @param {unknown} err @param {string} src
 */
function _caught(err, src) {
    try {
        // The bug report quotes the last REAL error, so the filter's noise is kept out of it.
        const message = _messageOf(err);
        if (shouldReport(message, src, location.hostname, err instanceof Error ? (err.stack ?? '') : '')) noteLastError(message);
        if (_started) { _report(err, src); return; }
        if (_held.length < MAX_ERRORS_PER_LOAD) _held.push({ err, src });
    } catch { /* never surface a secondary error from the reporter */ }
}

// At evaluation, not at the start (header). Guarded so a test or tool with no window is a no-op.
if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('error', e => _caught(e.error ?? e.message, e.filename ?? ''));
    window.addEventListener('unhandledrejection', e => _caught(e.reason, location.pathname));
}

/**
 * Apply noise filters then write. Never throws — a throwing reporter would re-enter itself for ever.
 * @param {unknown} err      - Error object, rejection reason, or message string
 * @param {string}  [src=''] - Source URL (from window.onerror) or current pathname
 * @param {boolean} [early=false] - caught before the page's sign-in settled
 * @returns {boolean} whether it was written
 */
function _report(err, src = '', early = false) {
    try {
        const message = _messageOf(err);

        // An unhandledrejection carries no filename, so the STACK alone says which script threw. The filter gets
        // both, unaltered: the IndexedDB rule keys off the Auth script's NAME.
        const stackText = err instanceof Error ? (err.stack ?? '') : '';
        if (!shouldReport(message, src, location.hostname, stackText)) return false;

        const dedupKey = message.slice(0, 120);
        if (_seen.has(dedupKey)) return false;
        _seen.add(dedupKey);

        // The per-load ceiling (header).
        const diagnostic = message.startsWith(DIAGNOSTIC_PREFIX);
        if (!diagnostic && _written >= MAX_ERRORS_PER_LOAD) {
            if (_limitNoted) return false;
            _limitNoted = true;
            _write(ERROR_LIMIT_MESSAGE, '', early);
            return false;
        }
        if (!diagnostic) _written++;
        _write(message, stackText.slice(0, ERROR_CAPS.stack), early);
        return true;
    } catch {
        return false;   // never surface a secondary error from the reporter
    }
}

/**
 * Write one record, every field capped at the rule's size (firestore.rules → clientErrors). Never throws. `context`
 * says where and how the page ran (client-errors.js → errorContext): a fault only on the Pages mirror, or only in the
 * home-screen app, otherwise reads like any other.
 * @param {string} message @param {string} stack @param {boolean} [early]
 */
function _write(message, stack, early = false) {
    try {
        // Guard the parse: a corrupted AUTH_KEY blob would otherwise swallow EVERY error for the session. A blob that
        // PARSES but names no string is broken too — the rule would refuse the whole record — so it reports as
        // 'unknown'.
        let memberName = 'unknown';
        try {
            const name = JSON.parse(lsGet(AUTH_KEY) ?? 'null')?.name;
            if (typeof name === 'string' && name) memberName = name.slice(0, ERROR_CAPS.memberName);
        } catch { /* corrupt blob → 'unknown', still report */ }
        const page       = (location.pathname.replace(/^.*\//, '') || 'index.html').slice(0, ERROR_CAPS.page);

        let context = '';
        // An update that arrived mid-load is labelled, not dropped (isMidLoadUpdateError).
        try { context = errorContext({ address: originLabel(location.hostname), installed: isStandalone(), early, midLoad: isMidLoadUpdateError(message) }); }
        catch { /* a record without its context is still a record */ }
        logClientError({ memberName, page, message: message.slice(0, ERROR_CAPS.message), stack, appVersion: APP_VERSION, userAgent: navigator.userAgent.slice(0, ERROR_CAPS.userAgent), context });
    } catch {
        // Never surface a secondary error from the reporter.
    }
}

/** Start writing: the held errors first, then each as it comes. A second call does nothing. */
export function initErrorReporter() {
    if (_started) return;
    _started = true;
    for (const { err, src } of _held.splice(0)) _report(err, src, true);
    window.addEventListener(SLOW_SAVE_EVENT, e => {
        const d = /** @type {CustomEvent} */ (e).detail;
        if (d?.phase === 'slow') _timeToken(d.id); else _reportSlowSave(d);
    });
}

/** A fresh page load, for the unit tests. */
export function _resetReporterForTest() {
    _seen.clear(); _held.length = 0; _written = 0; _limitNoted = false; _started = false;
    _slowSavesLogged = 0; _tokens.clear();
}

/** A ceiling, so a genuinely bad signal cannot flood the log. */
let _slowSavesLogged = 0;

/**
 * How long a sign-in TOKEN took to arrive, from the moment the save became slow. Firestore cannot send without one,
 * so seconds here means AUTH is the bottleneck; milliseconds with the save still waiting means the CONNECTION is.
 * Caveat: a token that stalled the save and FINISHED before the slow moment also reads as milliseconds. Kept PER SAVE
 * (by the event's `id`), so two slow saves at once cannot borrow each other's timing.
 * @type {Map<number, { ms: number|null, state: string }>}
 */
const _tokens = new Map();

/** @param {number} id */
function _timeToken(id) {
    const user = auth?.currentUser;
    if (!user) { _tokens.set(id, { ms: null, state: 'no signed-in user' }); return; }
    const t0 = Date.now();
    _tokens.set(id, { ms: null, state: 'still waiting' });
    user.getIdToken().then(
        () => { if (_tokens.has(id)) _tokens.set(id, { ms: Date.now() - t0, state: 'ok' }); },
        () => { if (_tokens.has(id)) _tokens.set(id, { ms: Date.now() - t0, state: 'failed' }); });
}

/** The token part of the diagnostic line. @param {number|undefined} id */
function _tokenText(id) {
    const t = (id !== undefined && _tokens.get(id)) || { ms: null, state: 'not measured' };
    return t.state === 'ok' ? `sign-in token ${(/** @type {number} */ (t.ms) / 1000).toFixed(1)}s`
         : t.state === 'failed' ? `sign-in token FAILED after ${(/** @type {number} */ (t.ms) / 1000).toFixed(1)}s`
         : `sign-in token ${t.state}`;
}

/**
 * The background part: how much of the wait the page spent hidden — for an installed iPhone app, FROZEN
 * (`trackHiddenTime`, slow-save.js), which is the phone's doing, not the connection's. An unmeasured figure says so
 * rather than reading as "on screen".
 * @param {unknown} ms
 */
function _hiddenText(ms) {
    if (typeof ms !== 'number' || !Number.isFinite(ms)) return 'background time not measured';
    return ms === 0 ? 'on screen throughout' : `in the background for ${(ms / 1000).toFixed(1)}s`;
}

/**
 * The own-saves part: whether the save first waited for this device's earlier saves to reach the server, how long,
 * and how that ended (`trackOwnWritesWaits`, slow-save.js; `ownWritesSent`, claim-retry.js). "ran out" is the
 * eight-second limit, then what the save's own records showed (`ownWritesSentFor`): "its records clear" (it went on
 * to the server), or "a record still queued" / "records unreadable" (held, or refused if it removed something).
 * "skipped, its records clear" asked its records first and went straight on. Empty when no wait ended during the
 * save, so the field's absence is a finding too. Begins with its own separator for that reason.
 * @param {unknown} w  `{ ms, outcome, count, overlapped? }`, or null
 */
function _ownWritesText(w) {
    const o = /** @type {any} */ (w);
    if (!o || typeof o.ms !== 'number' || !Number.isFinite(o.ms)) return '';
    const several = typeof o.count === 'number' && o.count > 1 ? ` (${o.count} waits)` : '';
    // Another save shared this one's span, so the wait may be that save's.
    const shared = o.overlapped === true ? ', may be an overlapping save’s' : '';
    return ` · own-saves wait ${(o.ms / 1000).toFixed(1)}s, ${o.outcome}${several}${shared}`;
}

/**
 * Record a save the SERVER took longer than SLOW_SAVE_MS to confirm while the browser said it was ONLINE (offline, a
 * slow save is expected). Not an error but a DIAGNOSTIC, in the one log the admin can read, to say which part was
 * slow. Same fields as any error, so the rules need nothing new.
 * @param {{ id?: number, ms?: number, hiddenMs?: number|null, ownWrites?: unknown, onlineWhenSlow?: boolean, batched?: boolean, ok?: boolean }} d
 */
function _reportSlowSave(d) {
    try {
        const token = _tokenText(d?.id);
        if (d?.id !== undefined) _tokens.delete(d.id);
        if (!d || !d.onlineWhenSlow || _slowSavesLogged >= 3) return;
        // "fail", not "refuse": a save can also end on the device, abandoned by a sign-out. Under the message cap at its
        // longest, and the record's `context` says whether it was the installed app.
        const said = _report(`${DIAGNOSTIC_PREFIX}: the save took ${((d.ms ?? 0) / 1000).toFixed(1)}s to ${d.ok === false ? 'fail' : 'be confirmed'} — a ${d.batched ? 'batched ' : ''}save while the phone said it was online · ${_hiddenText(d.hiddenMs)} · ${token}${_ownWritesText(d.ownWrites)}`, location.pathname);
        if (said) _slowSavesLogged++;   // one dropped as a repeat has said nothing, so it spends nothing
    } catch { /* never surface a secondary error from the reporter */ }
}

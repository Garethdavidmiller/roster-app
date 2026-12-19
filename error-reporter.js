// @ts-check
/**
 * error-reporter.js — Lightweight uncaught-error reporter
 *
 * Registers window.onerror and window.onunhandledrejection handlers, filters noise (cross-origin errors,
 * known browser quirks, session-level duplicates), and writes surviving errors to the Firestore
 * `clientErrors` collection, read in the Operations page's Error Log card.
 *
 * Call initErrorReporter() once per page after the Firebase Auth session is established — the write requires
 * a member or the admin.
 *
 * ── THE THREE CANONICAL CALL SITES ─────────────────────────────────────────────────────
 *
 * NEVER call this bare. Without an auth context every write is silently rejected by the rules, so the error
 * log looks HEALTHY because it is broken — the one failure mode a reporter must not have. Three shapes,
 * because the pages establish identity differently:
 *
 *   1. `calendar-app.js` — the page that may have no named user at all. It waits on `calendarAuthReady`
 *      (calendar-access.js), which resolves only once access is GRANTED to a named member, who already holds
 *      a real Firebase identity:
 *
 *          calendarAuthReady.finally(() => { initErrorReporter(); … })
 *
 *      A locked Calendar therefore never starts the reporter, and nothing signs in anonymously to make it:
 *      the rules accept no anonymous session. The access decision runs `reconcileExpiredIdentity()` first, so
 *      a valid named identity is PRESERVED rather than raced or replaced.
 *   2. **Authenticated pages that expose `sessionReady`** — Admin, Settings, Operations, Link Designer,
 *      Trains, New link and the Links Selector, all through ONE call site: the start-up's session step (`startSession`,
 *      page-start.js), `sessionReady.then(() => { initErrorReporter(); … })`.
 *   3. `paycalc-app.js`, which has no `sessionReady`:
 *      `ensureNamedSession(name).catch(() => {}).finally(afterAuth)`, where `afterAuth` runs this alongside
 *      `recordUsage`/`recordPageLatency`. The no-member `else` branch calls `afterAuth()` directly.
 *
 * `AUTH_AND_SESSIONS.md` invariant 13 states the rule; this is where the shapes live.
 *
 * ── IT LISTENS FROM THE MOMENT IT LOADS, AND WRITES ONLY ONCE STARTED (v28.78) ─────────────────────────
 *
 * Until v28.78 the listeners were attached by initErrorReporter, so everything a page threw while it loaded
 * and its sign-in settled was lost — and that is when most faults happen. Now they are attached when this
 * module is evaluated, which is before any page code that imports it runs. An error caught before
 * initErrorReporter is HELD in memory (at most MAX_ERRORS_PER_LOAD) and written when it is called, under
 * the identity that call guarantees. A page whose sign-in never settles writes nothing, exactly as before:
 * the held errors are simply dropped with the page.
 *
 * ── AT MOST TEN ERRORS A PAGE LOAD (v28.78) ─────────────────────────────────────────────────────────────
 *
 * The dedup is per MESSAGE, so one fault whose message changes each time (a date, an id) wrote a record on
 * every firing. After MAX_ERRORS_PER_LOAD records a page load writes ONE more, saying that further errors
 * were not recorded, and then nothing: the log shows a flood happened without being filled by it. The
 * slow-save diagnostics are not errors and keep their own ceiling of three.
 */

import { APP_VERSION } from './roster-data.js';
import { logClientError, auth } from './firebase-client.js';
import { lsGet } from './ls.js';
import { AUTH_KEY } from './session.js';
import { shouldReport, DIAGNOSTIC_PREFIX, errorContext, isMidLoadUpdateError } from './client-errors.js';
import { originLabel } from './usage-stats.js';
import { SLOW_SAVE_EVENT } from './slow-save.js';
import { isStandalone } from './display-mode.js';
import { noteLastError } from './last-error.js';

// Deduplicate within the current page session — one Firestore write per distinct message.
const _seen = new Set();

/** Error records one page load may write; one more says the rest were not recorded. */
export const MAX_ERRORS_PER_LOAD = 10;
/** The record written when the limit is reached. Not an error message, so it never counts against itself. */
export const ERROR_LIMIT_MESSAGE = `Error limit reached: further errors on this page visit were not recorded (the limit is ${MAX_ERRORS_PER_LOAD})`;
let _written = 0;
let _limitNoted = false;

/** Started by initErrorReporter: until then errors are held, not written. */
let _started = false;
/** @type {{ err: unknown, src: string }[]} Errors caught before initErrorReporter, oldest first — each written
 *  with `caught: before sign-in` in its context, so the log can tell a start-up fault from a later one. */
const _held = [];

/**
 * The message an error is recorded under. Plain-object rejections (reject({code:…})) stringify to
 * "[object Object]" — one useless record whose dedup key then suppressed every OTHER object rejection for
 * the session — so they are serialised (bounded).
 * @param {unknown} err
 */
function _messageOf(err) {
    return (err instanceof Error ? err.message
        : (err !== null && typeof err === 'object')
            ? (() => { try { return JSON.stringify(err).slice(0, 300); } catch { return String(err); } })()
            : String(err ?? '')).trim();
}

/**
 * Every caught error comes through here: remembered for the bug report, then written, or held until the
 * reporter starts. Never throws.
 * @param {unknown} err @param {string} src
 */
function _caught(err, src) {
    try {
        // The bug report quotes the last REAL error: the filter's noise (an extension, a browser quirk) would
        // only mislead whoever reads the email.
        const message = _messageOf(err);
        if (shouldReport(message, src, location.hostname, err instanceof Error ? (err.stack ?? '') : '')) noteLastError(message);
        if (_started) { _report(err, src); return; }
        if (_held.length < MAX_ERRORS_PER_LOAD) _held.push({ err, src });
    } catch { /* never surface a secondary error from the reporter */ }
}

// Attached when the module is evaluated, not when it is started (the header says why). Guarded so a test
// or tool that loads this file without a browser window is a no-op.
if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('error', e => _caught(e.error ?? e.message, e.filename ?? ''));
    window.addEventListener('unhandledrejection', e => _caught(e.reason, location.pathname));
}

/**
 * Apply noise filters then write to Firestore.
 * Never throws — a throwing reporter would cause an infinite re-entry loop.
 * @param {unknown} err      - Error object, rejection reason, or message string
 * @param {string}  [src=''] - Source URL (from window.onerror) or current pathname
 * @param {boolean} [early=false] - caught before the page's sign-in settled (held, then written)
 */
function _report(err, src = '', early = false) {
    try {
        const message = _messageOf(err);

        // An unhandledrejection carries no filename, so `src` is the pathname and the STACK is the only thing
        // that says which script threw (an SDK-internal throw names the gstatic file on every frame). The
        // filter is handed both, unaltered — the IndexedDB rule keys off the Auth script's NAME.
        const stackText = err instanceof Error ? (err.stack ?? '') : '';
        if (!shouldReport(message, src, location.hostname, stackText)) return;

        // One report per distinct message per page session — don't flood Firestore if
        // the same bug fires on every keypress or scroll event.
        const dedupKey = message.slice(0, 120);
        if (_seen.has(dedupKey)) return;
        _seen.add(dedupKey);

        // The per-load ceiling (header). A diagnostic is not an error and has its own.
        const diagnostic = message.startsWith(DIAGNOSTIC_PREFIX);
        if (!diagnostic && _written >= MAX_ERRORS_PER_LOAD) {
            if (_limitNoted) return;
            _limitNoted = true;
            _write(ERROR_LIMIT_MESSAGE, '', early);
            return;
        }
        if (!diagnostic) _written++;
        const stack      = (err instanceof Error ? (err.stack ?? '') : '').slice(0, 800);
        _write(message, stack, early);
    } catch {
        // Never surface a secondary error from the reporter itself.
    }
}

/**
 * Write one record, every field capped at the rule's size. Never throws.
 *
 * `context` (v28.79) says where and how the page ran — the address, the design, the installed app, and whether it
 * was caught before sign-in (client-errors.js → errorContext) — because a fault on the Pages mirror, or only in the
 * home-screen app, read the same in the log as any other (the design is always Satin now: below). The rules accept it
 * from v28.78, a release before this writes it (CLAUDE.md → Workflows).
 * @param {string} message @param {string} stack @param {boolean} [early]
 */
function _write(message, stack, early = false) {
    try {
        // Guard the parse: a corrupted AUTH_KEY blob would throw here, and the outer catch would then swallow
        // EVERY error for the session — exactly when this must still write. A blob that PARSES but names no
        // string ({"name":5}) is broken too: the rule takes a string of at most 100 and refuses the whole
        // record otherwise, so it reports as 'unknown'. Every field is capped here at the rule's size
        // (firestore.rules → clientErrors).
        let memberName = 'unknown';
        try {
            const name = JSON.parse(lsGet(AUTH_KEY) ?? 'null')?.name;
            if (typeof name === 'string' && name) memberName = name.slice(0, 100);
        } catch { /* corrupt blob → 'unknown', still report */ }
        const page       = (location.pathname.replace(/^.*\//, '') || 'index.html').slice(0, 100);

        // Fire-and-forget — no await; logClientError swallows its own write errors.
        let context = '';
        // An update that arrived mid-load is labelled, not dropped (client-errors.js → isMidLoadUpdateError).
        // `satin: true`: every device is Satin, and the switch is not asked since the shared layer moved to Satin only
        // (docs/SATIN_ONLY_PLAN.md 2.10). The record still says so, word for word as before, until the machinery goes (Part 3).
        try { context = errorContext({ address: originLabel(location.hostname), satin: true, installed: isStandalone(), early, midLoad: isMidLoadUpdateError(message) }); }
        catch { /* a record without its context is still a record */ }
        logClientError({ memberName, page, message: message.slice(0, 300), stack, appVersion: APP_VERSION, userAgent: navigator.userAgent.slice(0, 150), context });
    } catch {
        // Never surface a secondary error from the reporter itself.
    }
}

/**
 * Start writing: the errors held since the page loaded first, oldest first, then each as it comes.
 * Call once per page after the Firebase Auth session is established; a second call does nothing.
 */
export function initErrorReporter() {
    if (_started) return;
    _started = true;
    for (const { err, src } of _held.splice(0)) _report(err, src, true);
    window.addEventListener(SLOW_SAVE_EVENT, e => {
        const d = /** @type {CustomEvent} */ (e).detail;
        if (d?.phase === 'slow') _timeToken(d.id); else _reportSlowSave(d);
    });
}

/** A fresh page load, for the unit tests: nothing held, written, seen, started, timed or spent from the
 *  slow-save ceiling (a test that inherited a spent ceiling would fail for a reason not its own). */
export function _resetReporterForTest() {
    _seen.clear(); _held.length = 0; _written = 0; _limitNoted = false; _started = false;
    _slowSavesLogged = 0; _tokens.clear();
}

/** Slow saves recorded this page session — a ceiling, so a genuinely bad signal cannot flood the log. */
let _slowSavesLogged = 0;

/**
 * How long a sign-in TOKEN took to arrive, measured from the moment the save became slow. Firestore cannot
 * send a request without one, so this tells the two causes apart: a token that took seconds means AUTH is the
 * bottleneck; milliseconds with the save still waiting means the CONNECTION is. Caveat: timing starts at the
 * slow moment, so a token refresh that stalled the save and FINISHED inside those seconds reads as
 * milliseconds — "milliseconds" means auth is not what is still holding the save, not that it never did.
 * Kept PER SAVE (by the event's `id`), so two slow saves at once cannot borrow each other's timing.
 * @type {Map<number, { ms: number|null, state: string }>}
 */
const _tokens = new Map();

/** Start timing a token for the save that has just become slow. @param {number} id */
function _timeToken(id) {
    const user = auth?.currentUser;
    if (!user) { _tokens.set(id, { ms: null, state: 'no signed-in user' }); return; }
    const t0 = Date.now();
    _tokens.set(id, { ms: null, state: 'still waiting' });
    user.getIdToken().then(
        () => { if (_tokens.has(id)) _tokens.set(id, { ms: Date.now() - t0, state: 'ok' }); },
        () => { if (_tokens.has(id)) _tokens.set(id, { ms: Date.now() - t0, state: 'failed' }); });
}

/** The token half of the diagnostic line, for one save. @param {number|undefined} id */
function _tokenText(id) {
    const t = (id !== undefined && _tokens.get(id)) || { ms: null, state: 'not measured' };
    return t.state === 'ok' ? `sign-in token ${(/** @type {number} */ (t.ms) / 1000).toFixed(1)}s`
         : t.state === 'failed' ? `sign-in token FAILED after ${(/** @type {number} */ (t.ms) / 1000).toFixed(1)}s`
         : `sign-in token ${t.state}`;
}

/**
 * The background half of the diagnostic line, for one save: how much of the wait the page spent hidden — for
 * an installed iPhone app, FROZEN (`trackHiddenTime`, slow-save.js). That time is the phone's doing, not the
 * connection's. A figure that could not be measured says so rather than reading as "on screen".
 * @param {unknown} ms
 */
function _hiddenText(ms) {
    if (typeof ms !== 'number' || !Number.isFinite(ms)) return 'background time not measured';
    return ms === 0 ? 'on screen throughout' : `in the background for ${(ms / 1000).toFixed(1)}s`;
}

/**
 * The own-saves half of the diagnostic line, for one save: whether the save waited for this device's earlier
 * saves to reach the server first, how long, and how that ended (`trackOwnWritesWaits`, slow-save.js; the
 * wait is `ownWritesSent`, claim-retry.js). "ran out" is the eight-second limit, followed by what the save's
 * own records then showed (`ownWritesSentFor`): "its records clear" (the save went on to the server), or "a
 * record still queued" / "records unreadable" (held, or refused if it removed something). "skipped, its
 * records clear" is an online save that asked its records first and went straight on.
 * Nothing at all when no wait ended during the save — a save that checks nothing never waits — so the field's
 * absence is a finding too. Begins with its own separator for that reason.
 * @param {unknown} w  `{ ms, outcome, count, overlapped? }`, or null
 */
function _ownWritesText(w) {
    const o = /** @type {any} */ (w);
    if (!o || typeof o.ms !== 'number' || !Number.isFinite(o.ms)) return '';
    const several = typeof o.count === 'number' && o.count > 1 ? ` (${o.count} waits)` : '';
    // Another save shared this one's span, so the wait heard may be that save's (D-L4, slow-save.js).
    const shared = o.overlapped === true ? ', another save overlapped — the wait may be that save’s' : '';
    return ` · own-saves wait ${(o.ms / 1000).toFixed(1)}s, ${o.outcome}${several}${shared}`;
}

/**
 * Record a save the SERVER took longer than SLOW_SAVE_MS to confirm while the browser said it was ONLINE. Not
 * an error: a DIAGNOSTIC, written to the one log the admin can already read, because an installed iPhone app
 * was slow on every save with full signal and nothing recorded which part. An offline-when-slow save is
 * expected and not recorded. Same fields as any error, so the rules need nothing new.
 * @param {{ id?: number, ms?: number, hiddenMs?: number|null, ownWrites?: unknown, onlineWhenSlow?: boolean, batched?: boolean, ok?: boolean }} d
 */
function _reportSlowSave(d) {
    try {
        const token = _tokenText(d?.id);
        if (d?.id !== undefined) _tokens.delete(d.id);
        if (!d || !d.onlineWhenSlow || _slowSavesLogged >= 3) return;
        _slowSavesLogged++;
        const installed = isStandalone();
        // "fail", not "refuse": a save can also end on the device — abandoned by a sign-out.
        _report(`${DIAGNOSTIC_PREFIX}: the save took ${((d.ms ?? 0) / 1000).toFixed(1)}s to ${d.ok === false ? 'fail' : 'be confirmed'} — a ${d.batched ? 'batched ' : ''}save while the phone said it was online · ${_hiddenText(d.hiddenMs)} · ${token}${_ownWritesText(d.ownWrites)} · installed app: ${installed ? 'yes' : 'no'}`, location.pathname);
    } catch { /* never surface a secondary error from the reporter */ }
}

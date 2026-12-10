// @ts-check
// MYB Roster — Weekly Roster Upload Pipeline
// Handles: file selection, Cloud Function call, AI-parsed shift review,
// conflict detection, and Firestore batch write.
// Called by operations-app.js via initRosterUpload().
//
// READ FIRST: `.claude/rules/roster-import.md` — the contract for this whole pipeline. It holds the
// review's unreadable-cell control, the `UNKNOWN|<raw>` sentinel, the day-drift defence and why its
// three "layers" are not three witnesses, the geometry gate, and what a blank cell means on each
// day. Every rule in it is there because a week was written onto the wrong days, or nearly was.

import { teamMembers, MONTH_ABB, getShiftBadge, escapeHtml, formatISO, isSunday, parseISODate } from './roster-data.js';
import { db, collection, query, where, getDocs, COLLECTIONS } from './firebase-client.js';
import { parseOtherValue } from './override-utils.js';
import { overrideFromSnapshot } from './override-compare.js';
import { shapeClockBoxInPlace, readClockBox, noteClockBoxBefore } from './clock-input.js';
import { paintUnreadableRow, commitEntry, redrawEntry, toggleEntry, entryClick, entryLeftAsRest } from './roster-entry-control.js';
import { normaliseCellValue, shiftValueToOverrideType, isZeroLengthRange } from './roster-cell-rules.js';
import { computeCellStates, RDW_PREFIX, isRdwEncoded, stripRdw, isUnknownEncoded, stripUnknown, collectRosterWrites, reviewOutcome, outcomeHtml, carryReviewAnswers, personSummary } from './roster-review-states.js';
import { reviewRow } from './roster-review-rows.js';
import { formatDisplay } from './admin-period-dates.js';
// RE-EXPORTED, not re-implemented (roster-cell-rules.js, roster-review-states.js): call sites and tests
// still name this module.
export { normaliseCellValue, shiftValueToOverrideType, isZeroLengthRange, computeCellStates };
import { setStatus } from './status-text.js';
import { SIGNED_OUT_CODE, UNCONFIRMED_CODE, UNCONFIRMED_LINE, signedOutLine } from './claim-retry.js';
import { assessRosterAlignment, driftCopy, stopCopy, geometryCopy, defaultWeekEnding } from './roster-alignment.js';
import { saveRosterWrites, IMPORT_CHANGED_CODE, refusalLine } from './roster-import-save.js';

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** How long the browser waits for the roster parse before giving up: the server's own 120s limit
 *  (`parseRosterPDF`'s `timeoutSeconds`) plus headroom, as fetch-timeout.js's table says. Below it,
 *  a parse about to succeed is reported as a failure. Pinned to the server's figure by
 *  operations-roster-upload.test.mjs. */
export const PARSE_ABORT_MS = 130_000;

/** How long the waiting line says a read takes; one that fails sooner cannot have "taken longer".
 *  Exported for operations-roster-upload.test.mjs, which pins `parseFailureLine`'s boundaries against it. */
export const PARSE_EXPECTED_MS = 15_000;
/** The second sentence is for a phone: iOS suspends a page left for another app, request and all. */
const PARSE_WAIT_LINE = `Reading the PDF — this takes about ${PARSE_EXPECTED_MS / 1000} seconds. Keep this screen open until it finishes.`;

/**
 * The words after "Couldn't read the roster: " for a read that failed BEFORE the server answered.
 * SAFARI CALLS EVERY NETWORK FAILURE "Load failed", so "the PDF may be large" sent the admin to shrink a
 * PDF that was fine. It is a DROPPED CONNECTION when the device is offline, the screen was left during the
 * read, or the "Load failed" came before the read could have finished; only a late one, or this page's own
 * timeout while online, is a slow read. Exported for operations-roster-upload.test.mjs.
 * @param {{ name?: string }|null|undefined} err  whatever the read threw @param {{ online: boolean, elapsedMs: number, wasHidden: boolean }} seen
 * @returns {string|null}  null for anything that is not a failure in transit
 */
export function parseFailureLine(err, { online, elapsedMs, wasHidden }) {
    const aborted = err?.name === 'AbortError';
    const msg = err instanceof TypeError ? String(err.message || '') : '';
    const loadFailed = msg.includes('Load failed');
    const unreachable = msg === 'Failed to fetch' || msg.includes('NetworkError');
    if (!aborted && !loadFailed && !unreachable) return null;
    if (!online || (!aborted && (wasHidden || (loadFailed && elapsedMs < PARSE_EXPECTED_MS)))) {
        return 'The connection dropped before it finished. Check your connection, keep this screen open, and try again.';
    }
    if (unreachable) return 'Couldn’t reach the server — check your internet connection or try again later.';
    return 'Reading the PDF took longer than expected. The PDF may be large — try again, or check your connection.';
}

/**
 * The words after "Couldn't read the roster: " for a refusal with no words of its own: `parseRosterPDF`'s
 * own are JSON with a sentence; a non-JSON body is the platform in front of it (a gateway answering a parse
 * past the 120-second limit). Never "contact support": the reader is the admin.
 * @param {number} status @returns {string}
 */
export function statusFailureLine(status) {
    if (status === 504 || status === 408) return 'The server stopped the read because it took too long. Try again — if it happens twice, try again later.';
    if (status === 413) return 'The file is too large for the server to read. Try a smaller PDF.';
    if (status >= 500) return `The server could not finish the read (error ${status}). Try again in a few minutes.`;
    return `The server refused the read (error ${status}). Try again.`;
}

/**
 * Badge HTML (+ raw time for worked shifts) for one shift value in the review table — pure, exported
 * for tests. A worked shift on a Sunday renders as RDW: Sundays are uncontracted, so it is overtime.
 * @param {string} shiftStr
 * @param {string|null} date       ISO date — detects a Sunday worked shift
 * @returns {string} HTML
 */
export function shiftDisplay(shiftStr, date = null) {
    if (isUnknownEncoded(shiftStr)) {
        // WHOSE WORDS. The server upper-cases a cell it cannot read before quoting it (`normaliseShift`), so
        // a value with a lower-case letter is a sentence the import wrote — "no Monday cell was read — check
        // the PDF" — and quoted, it would read as text printed on the roster.
        const said = stripUnknown(shiftStr);
        const words = /[a-z]/.test(said) ? escapeHtml(said) : `couldn’t read “${escapeHtml(said)}”`;
        return `<span class="review-shift-unreadable">⚠ ${words}</span>`;
    }
    if (isRdwEncoded(shiftStr)) {
        const time = stripRdw(shiftStr);
        return `${getShiftBadge('RDW')}<span class="review-shift-time">${escapeHtml(time)}</span>`;
    }
    // Other-family values: the badge alone hid the RDW marker — but TRG vs TRG RDW decides
    // between "nothing to pay" and the 8h RDW default, so the review must show it (and any times).
    const _o = parseOtherValue(shiftStr);
    if (_o && (_o.rdw || _o.time)) {
        const detail = [_o.rdw ? 'RDW' : '', _o.time ?? ''].filter(Boolean).join(' ');
        return `${getShiftBadge(shiftStr)}<span class="review-shift-time">${escapeHtml(detail)}</span>`;
    }
    const isTime = /^\d{2}:\d{2}-\d{2}:\d{2}$/.test(shiftStr);
    const sundayWorked = isTime && date !== null && isSunday(date);
    const badge = getShiftBadge(sundayWorked ? 'RDW' : shiftStr);
    return isTime
        ? `${badge}<span class="review-shift-time">${escapeHtml(shiftStr)}</span>`
        : badge;
}

/**
 * Render a stored MANUAL override value for the review table, restoring the 💼 RDW badge: a stored rdw
 * override's value is the bare time (the RDW-ness is in `type`), so it is re-encoded "RDW|<time>" for
 * shiftDisplay — or a CONFLICT shows a saved RDW as a normal shift. Pure, exported for tests.
 * @param {{manualValue: string|null, manualType?: string|null}} s
 * @returns {string} HTML
 */
export function manualShiftDisplay(s) {
    const v = s.manualValue;
    if (s.manualType === 'rdw' && v && /^\d{1,2}:\d{2}-\d{1,2}:\d{2}$/.test(v)) {
        return shiftDisplay(`${RDW_PREFIX}${v}`);
    }
    return shiftDisplay(/** @type {string} */ (v));
}

// THE SAVE is roster-import-save.js's, re-exported under its old name for the suites that drive it.
export { saveRosterWrites as _saveOverrideBatches } from './roster-import-save.js';

/**
 * Fetch all override documents for a specific set of dates from Firestore.
 * We only fetch dates in the roster week — no need to load the full cache.
 *
 * FAIL CLOSED: a getDocs failure must NOT resolve to "no existing overrides" — the review would mark rows
 * safe while BLIND to manual changes and prior imports, and Save overwrite them. It throws a tagged
 * `conflictReadFailed`; the parse handler stops, says so, and never renders an applyable review.
 *
 * @param {string[]} dates - Array of YYYY-MM-DD strings (the 7 days of the week)
 * @returns {Promise<Array<any>>} Array of override objects { id, memberName, date, value, source, ... }
 */
export async function fetchOverridesForWeek(dates) {
    try {
        const q    = query(collection(db, COLLECTIONS.overrides), where('date', 'in', dates));
        const snap = await getDocs(q);
        // AN OFFLINE-CACHE ANSWER IS NOT AN ANSWER: offline, getDocs answers from the device, which may know
        // nothing of this week (the refusal admin-override-store.js applies to its own reads).
        if (/** @type {{ metadata?: { fromCache?: boolean } }} */ (snap).metadata?.fromCache) throw Object.assign(new Error('served from the offline cache'), { code: 'cached-read' });
        // A record this device saved but has not sent yet is its own copy (override-compare.js).
        return snap.docs.map(/** @param {import('firebase/firestore').QueryDocumentSnapshot} d */ d => overrideFromSnapshot(d));
    } catch (err) {
        console.error('[RosterUpload] Could not fetch existing overrides:', err);
        const e = new Error('CONFLICT_READ_FAILED');
        /** @type {Error & { conflictReadFailed?: boolean }} */ (e).conflictReadFailed = true;
        throw e;
    }
}

/**
 * Initialise the weekly roster upload pipeline.
 * Wires up all DOM event listeners for the Roster Upload card in operations.html.
 *
 * @param {object}   opts
 * @param {string}   opts.currentUser    - Logged-in member name (written to changedBy on saves)
 * @param {string}   opts.parseUrl       - Cloud Function URL for parseRosterPDF
 * @param {Function} opts.getIdToken     - Async function returning the current user's Firebase ID token
 */
export function initRosterUpload({ currentUser, parseUrl, getIdToken }) {

    const esc = escapeHtml;  // local alias

    const card           = document.getElementById('rosterUploadCard');
    const rosterTypeEl   = /** @type {HTMLSelectElement|null} */ (document.getElementById('rosterType'));
    const weekEndingEl   = /** @type {HTMLInputElement|null} */ (document.getElementById('rosterWeekEnding'));
    const fileInput      = /** @type {HTMLInputElement|null} */ (document.getElementById('rosterFileInput'));
    const fileNameEl     = /** @type {HTMLElement} */ (document.getElementById('rosterFileName'));
    const parseBtn       = /** @type {HTMLButtonElement|null} */ (document.getElementById('rosterParseBtn'));
    const parseFeedback  = /** @type {HTMLElement} */ (document.getElementById('rosterParseFeedback'));
    const reviewSection  = /** @type {HTMLElement} */ (document.getElementById('rosterReviewSection'));
    const outcomeEl      = /** @type {HTMLElement} */ (document.getElementById('rosterOutcome'));
    const reviewLabel    = /** @type {HTMLElement} */ (document.getElementById('rosterReviewLabel'));
    let   changeList     = /** @type {HTMLElement} */ (document.getElementById('rosterChangeList'));
    const applyBtn       = /** @type {HTMLButtonElement} */ (document.getElementById('rosterApplyBtn'));
    const cancelBtn      = /** @type {HTMLButtonElement} */ (document.getElementById('rosterCancelBtn'));
    const applyFeedback  = /** @type {HTMLElement} */ (document.getElementById('rosterApplyFeedback'));

    if (!card || !rosterTypeEl || !weekEndingEl || !fileInput || !parseBtn) return;

    // Reveal the card for admin users
    card.style.display = '';

    // In-memory store for the parsed result and computed cell states.
    // Cleared by "Upload a different file", after a Save, and when the safety read fails.
    /** @type {any} */ let _parsedResult = null;      // response from parseRosterPDF Cloud Function
    /** @type {Map<string, any>|null} */ let _cellStates   = null;      // computed Map: "memberName|date" → { state, parsedShift, manualValue, manualId, chosen }
    /** @type {Map<string, any>} */ let _shown = new Map();   // every record the review LOADED, by id: what a deleted one must still be
    /** @type {File|null} */ let _parsedFile = null;  // the PDF that WAS read — the picker may hold a newer one
    // A SAVE STILL WAITING FOR THE SERVER keeps every way to a second one shut: any touch in the review
    // re-runs refreshOutcome, which would hand Save back mid-save, and a roster import mints new ids, so a
    // second press writes a second copy of every row (slow-save.js's rule 2).
    let _saving = false;
    let _readWeek = '';   // the week ending a read in flight was SENT with — see the week's change listener
    const lockForSave = (/** @type {boolean} */ on) => {
        _saving = on; changeList.inert = on; cancelBtn.disabled = on; fileInput.disabled = on;
        parseBtn.disabled = on || !fileInput.files?.length;
    };

    // The week the form offers first: from Thursday the following week, which is the one a Thursday
    // release covers (owner, 10 Nov 2026 — the rule and its reasoning are in roster-alignment.js).
    // ASKED AGAIN while nobody has picked one — as the picker opens and as Read roster is pressed — as the
    // upload cards' dates are (doc-upload.js): set once at load, a page opened on a Wednesday sent Thursday's
    // release with this week's date, and a scanned PDF the server cannot check landed seven days early.
    // A READ ONCE SENT HOLDS ITS WEEK until another file is chosen (5 Dec 2026): a retry — Read roster
    // pressed again, or "Read the roster again" after a refused read — sends the SAME file, so it must send
    // the same week. Without the hold, a read sent at 23:55 on a Wednesday and retried at 00:05 went with
    // the following week, and a scanned PDF the server cannot check landed seven days late.
    let _weekTouched = false;
    let _weekSent = false;
    const _refreshDefaultWeek = () => {
        if (_weekTouched || _weekSent || _readWeek) return;
        const want = defaultWeekEnding(Date.now());
        if (weekEndingEl.value === want) return;
        weekEndingEl.value = want;
        weekEndingEl.dispatchEvent(new CustomEvent('date-refreshed'));   // the picker's label only — not a pick
    };
    _refreshDefaultWeek();
    weekEndingEl.addEventListener('date-picker-opening', _refreshDefaultWeek);

    // ---- Snap any non-Saturday selection to the next Saturday ----
    // HTML date inputs have no day-of-week restriction, so it is enforced here.
    weekEndingEl.addEventListener('change', () => {
        // LOCKED WHILE A READ IS OUT: the date picker's trigger does not follow the input's `disabled`, so a
        // week picked mid-read is put back here, before the trigger re-reads the value — the form must show
        // the week that was SENT, which is the week the review is for.
        if (_readWeek) { weekEndingEl.value = _readWeek; return; }
        _weekTouched = true;
        if (!weekEndingEl.value) return;
        const picked = parseISODate(weekEndingEl.value);
        const day    = picked.getDay(); // 0=Sun … 6=Sat
        if (day !== 6) {
            const daysToSaturday = day === 0 ? 6 : 6 - day;
            picked.setDate(picked.getDate() + daysToSaturday);
            weekEndingEl.value = formatISO(picked);
        }
    });

    // ---- Show chosen filename and enable parse button ----
    fileInput.addEventListener('change', () => {
        const file = fileInput.files?.[0];
        _weekSent = false;   // another file: the week it is for is asked again (above)
        parseFeedback.textContent = '';
        parseFeedback.className   = 'huddle-feedback';
        if (!file) {
            fileNameEl.classList.remove('visible');
            parseBtn.disabled = true;
            return;
        }
        if (!file.name.toLowerCase().endsWith('.pdf')) {
            fileNameEl.classList.remove('visible');
            parseBtn.disabled         = true;
            parseFeedback.textContent = 'Please choose a PDF file';
            parseFeedback.className   = 'huddle-feedback huddle-feedback--err';
            fileInput.value           = '';
            return;
        }
        // HALF the server's 20 MB (`MAX_FILE_BYTES`, functions/index.js), on purpose: this page reads the
        // whole file into memory as base64 before it sends it (`fileToBase64`), so a 20 MB file is about 27
        // MB of text, and briefly a second copy as the prefix is cut — memory an iPhone may not give a page.
        // The lower cap only refuses early, with its own message.
        if (file.size > 10 * 1024 * 1024) {
            fileNameEl.classList.remove('visible');
            parseBtn.disabled         = true;
            parseFeedback.textContent = 'File too large — maximum 10 MB';
            parseFeedback.className   = 'huddle-feedback huddle-feedback--err';
            fileInput.value           = '';
            return;
        }
        fileNameEl.textContent = file.name;
        fileNameEl.classList.add('visible');
        parseBtn.disabled      = false;
    });

    // ---- "Read Roster" button ----
    parseBtn.addEventListener('click', async () => {
        const file       = fileInput.files?.[0];
        _refreshDefaultWeek();
        const weekEnding = weekEndingEl.value;
        const rosterType = rosterTypeEl.value;

        if (!file || !weekEnding) return;

        // Reset UI + lock the form so a mid-parse change to the roster type, week,
        // or file can't silently mismatch the in-flight request (which captured the
        // originals above).
        parseFeedback.textContent = '';
        parseFeedback.className   = 'huddle-feedback';
        reviewSection.classList.remove('visible');
        parseBtn.disabled         = true;
        parseBtn.textContent        = 'Reading…';
        rosterTypeEl.disabled       = true;
        weekEndingEl.disabled       = true;
        fileInput.disabled          = true;
        _readWeek                   = weekEnding;
        _weekSent                   = true;

        // What a failure's words depend on (`parseFailureLine`): when the read went, and if it was left.
        let readStartedAt = 0, leftDuringRead = false;
        const noteLeft = () => { if (document.visibilityState === 'hidden') leftDuringRead = true; };

        try {
            // Convert file to base64 — same technique as ingestHuddle
            const base64 = await fileToBase64(file);

            // Call the Cloud Function
            parseFeedback.textContent = PARSE_WAIT_LINE;
            // A moving indicator alongside the (changing) status text — a 15–130s wait with only static text
            // reads as "stuck", and reloading throws away the whole parse. Removed in the finally so it never
            // lingers; CSS drops the motion under reduced-motion.
            parseFeedback.className   = 'huddle-feedback huddle-feedback--working';

            const idToken = await getIdToken();
            // iOS Safari aborts uncontrolled fetches at ~60s: an explicit AbortController gives a known window
            // and a typed AbortError — ABOVE the server's 120s limit, never below (fetch-timeout.js → "Choosing
            // a budget"), or a parse about to succeed is reported as failed. Pinned by operations-roster-upload.test.mjs.
            const abortCtrl  = new AbortController();
            const abortTimer = setTimeout(() => abortCtrl.abort(), PARSE_ABORT_MS);
            readStartedAt  = Date.now();
            leftDuringRead = document.visibilityState === 'hidden';
            document.addEventListener('visibilitychange', noteLeft);
            try {
                const response = await fetch(parseUrl, {
                    method: 'POST',
                    headers: {
                        'Authorization':  `Bearer ${idToken}`,
                        'Content-Type':   'text/plain',
                        'X-Week-Ending':  weekEnding,
                        'X-Roster-Type':  rosterType,
                    },
                    body: base64,
                    signal: abortCtrl.signal,
                });
                if (!response.ok) {
                    const errData = await response.json().catch(() => ({}));
                    // The server's message is written for the admin ("check the roster type is correct"),
                    // so carry it; a body with no words gets the status's (statusFailureLine).
                    const words = typeof errData.error === 'string' ? errData.error : '';
                    throw Object.assign(new Error(words || `Server error (${response.status})`),
                        { adminLine: words || statusFailureLine(response.status) });
                }
                // THE BODY IS INSIDE THE BOUND TOO. `fetch` resolves on the headers, so a timer cleared there
                // leaves a body that stalls after them on "Reading…" for ever — the hole fetch-timeout.js
                // closes for its own callers.
                _parsedResult = await response.json();
            } finally {
                clearTimeout(abortTimer);
            }
            _parsedFile   = file;
            parseFeedback.textContent = '';

            // Fetch existing overrides for this week from Firestore so we can detect conflicts
            parseFeedback.textContent = 'Checking the changes already saved…';
            const existingOverrides = await fetchOverridesForWeek(_parsedResult.dates);
            _shown = new Map(existingOverrides.map((/** @type {{ id: string }} */ o) => [o.id, o]));
            parseFeedback.textContent = '';

            // Compute cell states and render the review table
            _cellStates = computeCellStates(_parsedResult, existingOverrides);
            renderReviewTable(_parsedResult, _cellStates);

        } catch (err) {
            console.error('[RosterUpload] Parse failed:', err);
            const _err = /** @type {{ conflictReadFailed?: boolean, adminLine?: string, name?: string }} */ (err);
            if (_err.conflictReadFailed) {
                // The PDF parsed fine, but the existing-overrides SAFETY read failed — fail closed:
                // wipe any stale review state so an earlier parse's table can't be applied against
                // this now-unverified upload, and keep the review hidden.
                _cellStates = null;
                reviewSection.classList.remove('visible');
                parseFeedback.textContent = 'Couldn’t check the changes already saved, so the roster was not applied. Check your connection and try again.';
                parseFeedback.className   = 'huddle-feedback huddle-feedback--err';
            } else {
                const inTransit = parseFailureLine(_err, {
                    online: navigator.onLine !== false,
                    elapsedMs: readStartedAt ? Date.now() - readStartedAt : Infinity,
                    wasHidden: leftDuringRead,
                });
                const userMsg = inTransit ?? (_err.adminLine || 'Something unexpected went wrong. Try again.');
                parseFeedback.textContent = `Couldn’t read the roster: ${userMsg}`;
                parseFeedback.className   = 'huddle-feedback huddle-feedback--err';
            }
        } finally {
            document.removeEventListener('visibilitychange', noteLeft);
            // Always stop the working indicator — success clears the text, the error paths swap in
            // the --err class, but the spinner must never outlive the attempt on any path (B1).
            parseFeedback.classList.remove('huddle-feedback--working');
            parseBtn.disabled     = false;
            parseBtn.textContent  = 'Read roster';
            rosterTypeEl.disabled = false;
            weekEndingEl.disabled = false;
            fileInput.disabled    = false;
            _readWeek             = '';
        }
    });

    // ---- "Upload a different file" — or, on a refused read, "Read the roster again" ----
    cancelBtn.addEventListener('click', () => {
        // The refused read's label is now what the button DOES (whole-app fix, Nov 2026): it only ever
        // cleared the form, the chosen PDF with it, so nothing was read until the same file was found.
        const again = [...(_cellStates?.values() ?? [])].some(st => st.rosterBlocked) && !!fileInput.files?.length;
        reviewSection.classList.remove('visible');
        _parsedResult = null;
        _cellStates   = null;
        applyFeedback.textContent = '';
        applyFeedback.className   = 'huddle-feedback';
        if (again) { parseBtn.click(); return; }
        fileInput.value           = '';
        fileNameEl.classList.remove('visible');
        parseBtn.disabled         = true;
    });

    // ---- "Save changes" button ----
    applyBtn.addEventListener('click', async () => {
        if (!_parsedResult || !_cellStates) return;

        // What this Save writes, per row, including the hard gate on a refused read: one pure rule
        // (roster-review-states.js), so the decision is tested by what it returns.
        const toWrite = collectRosterWrites(_cellStates);

        if (toWrite.length === 0) {
            applyFeedback.textContent = 'Nothing to save — all changes are either skipped or already up to date.';
            applyFeedback.className   = 'huddle-feedback';
            return;
        }

        applyBtn.disabled    = true;
        applyBtn.textContent = `Saving ${toWrite.length} change${toWrite.length !== 1 ? 's' : ''}…`;
        applyFeedback.textContent = '';
        lockForSave(true);

        try {
            const refused = await saveRosterWrites(toWrite, currentUser, _shown);
            const applied = toWrite.length - refused;

            // The older copies a written row took with it are SAID, never silent (48-hour review) —
            // as Admin's delete names them. A refused row removed none.
            const dups = toWrite.reduce((n, w) => n + (w.deleteOnly || !(typeof w.value === 'string' && isZeroLengthRange(w.value)) ? (w.alsoDelete?.length ?? 0) : 0), 0);
            applyFeedback.textContent = `Done — ${applied} change${applied !== 1 ? 's' : ''} applied to the roster.`
                + (dups ? ` ${dups} earlier entr${dups === 1 ? 'y' : 'ies'} for the same day${dups === 1 ? '' : 's'} also removed.` : '')
                + (refused ? ` ${refused} with a start time equal to its finish ${refused === 1 ? 'was' : 'were'} not written.` : '');
            applyFeedback.className   = 'huddle-feedback huddle-feedback--ok';

            // Clear the review table so it can't be applied twice
            reviewSection.classList.remove('visible');
            _parsedResult = null;
            _cellStates   = null;
            fileInput.value = '';
            fileNameEl.classList.remove('visible');
            parseBtn.disabled = true;

        } catch (err) {
            console.error('[RosterUpload] Apply failed:', err);
            const _applyErr = /** @type {any} */ (err);
            // A DAY CHANGED SINCE THE READ: the refused part wrote nothing, so the week is read again and the
            // review redrawn (no second read of the PDF; a failed re-read closes it). Every OTHER row keeps the
            // admin's answers, Skip all included (`carryReviewAnswers` — roster-import.md says why).
            if (_applyErr?.code === IMPORT_CHANGED_CODE) {
                try {
                    const skipped = [...changeList.querySelectorAll('.roster-person-section.section-skipped')]
                        .map(sec => /** @type {HTMLElement} */ (sec).dataset.member ?? '');
                    const before = computeCellStates(_parsedResult, [..._shown.values()]);
                    const fresh = await fetchOverridesForWeek(_parsedResult.dates);
                    _shown = new Map(fresh.map((/** @type {{ id: string }} */ o) => [o.id, o]));
                    _cellStates = carryReviewAnswers(/** @type {Map<string, any>} */ (_cellStates), before, computeCellStates(_parsedResult, fresh), skipped).states;   // a Save runs only from a drawn review
                    lockForSave(false);   // before the redraw, which re-arms Save only when nothing is sending
                    renderReviewTable(_parsedResult, _cellStates);
                    for (const member of skipped) {   // pressed again, so a row that changed under it is skipped too
                        /** @type {HTMLElement|null} */ (changeList.querySelector(`.roster-skip-all-btn[data-member="${CSS.escape(member)}"]`))?.click();
                    }
                    applyFeedback.textContent = refusalLine(_applyErr.days, { savedEarlier: _applyErr.savedEarlier, redrawn: true });
                } catch {
                    reviewSection.classList.remove('visible');
                    _parsedResult = null;
                    _cellStates   = null;
                    applyFeedback.textContent = refusalLine(_applyErr.days, { savedEarlier: _applyErr.savedEarlier });
                    applyBtn.textContent = 'Save changes';
                }
                applyFeedback.className = 'huddle-feedback huddle-feedback--err';
                return;
            }
            // A sign-out is AMBIGUOUS even on chunk 1 (the batch may still land): close as partial.
            if (_applyErr?.partialCommit || _applyErr?.code === SIGNED_OUT_CODE) {
                // Earlier chunks committed before the failure — partial import is live in Firestore. CLOSE
                // the review (its remaining rows are now ambiguous against the partially-applied state;
                // reading the roster again re-reads the truth through the fail-closed conflict-read). This
                // page has no Saved Changes list, so none is named.
                reviewSection.classList.remove('visible');
                _parsedResult = null;
                _cellStates   = null;
                applyFeedback.textContent = _applyErr.code === SIGNED_OUT_CODE
                    ? signedOutLine('this roster', 'what was saved by reading the roster again')
                    : 'The connection dropped part-way — some of the roster may already be saved. Read the roster again to check what was saved before applying it again.';
                applyFeedback.className   = 'huddle-feedback huddle-feedback--err';
                applyBtn.disabled    = true;
                applyBtn.textContent = 'Save changes';
                return;
            }
            if (_applyErr?.code === UNCONFIRMED_CODE) {   // an earlier write on this page is unconfirmed
                applyFeedback.textContent = UNCONFIRMED_LINE;
                applyFeedback.className   = 'huddle-feedback huddle-feedback--err';
                applyBtn.disabled    = true;
                applyBtn.textContent = 'Save changes';
                return;
            }
            const detail = _applyErr?.code === 'permission-denied'
                ? 'your session may have expired. Try signing out and back in.'
                : (_applyErr?.message || 'something unexpected went wrong. Read the roster again to see what was saved, then try again.');
            applyFeedback.textContent = `Couldn’t save — ${detail}`;
            applyFeedback.className   = 'huddle-feedback huddle-feedback--err';
            applyBtn.disabled    = false;
            applyBtn.textContent = 'Save changes';
        } finally { lockForSave(false); }
    });

    // ------------------------------------------------------------------
    // HELPERS
    // ------------------------------------------------------------------

    /**
     * Read a File object and return its contents as a base64 string.
     * @param {File} file
     * @returns {Promise<string>}
     */
    function fileToBase64(file) {
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload  = () => {
                // result is "data:application/pdf;base64,AAAA…" — strip the prefix
                const base64 = /** @type {string} */ (reader.result).split(',')[1];
                resolve(base64);
            };
            // Said, not swallowed into the generic line: a phone cannot open a file kept only in the cloud.
            reader.onerror = () => reject(Object.assign(new Error('Could not read the file'), { adminLine:
                'This device couldn’t open the PDF. Choose it again — if it is kept in a cloud folder, save a copy to the device first.' }));
            reader.readAsDataURL(file);
        });
    }

    /**
     * Render the post-parse review UI as a list of per-person cards.
     * Only people with a row to show — a change, a question, or a day the app declined to record.
     * Uses event delegation on changeList so no listener accumulation on re-render.
     *
     * @param {any} parsedResult
     * @param {Map<string, any>}    cellStates
     */
    function renderReviewTable(parsedResult, cellStates) {
        const { dates, parsed, weekEnding } = parsedResult;
        /** A guarded row's inner HTML for `member|date` — answered and skipped through here, and drawn through the
         *  SAME `reviewRow` as the first draw, so a redraw cannot lose what the first one showed. @param {string} key @param {any} s */
        const guardedInner = (key, s) => {
            const date = key.split('|')[1], d = parseISODate(date);
            return reviewRow({ key, s, date, dayName: DAY_NAMES[d.getDay()], dateStr: `${d.getDate()} ${MONTH_ABB[d.getMonth()]}`, shiftDisplay, manualShiftDisplay }).html;
        };

        // Recompute what pressing "Save changes" will actually do, and refresh BOTH the Save
        // button (label carries the running count + disables when nothing will be written) and
        // the plain-language outcome summary above the list. The counts and the words are
        // roster-review-states.js's (`reviewOutcome`, `outcomeHtml`), taken from the Save's own writes.
        function refreshOutcome() {
            if (_saving) return;   // never re-arm Save while one is sending (see lockForSave)
            const o = reviewOutcome(cellStates, entryLeftAsRest);
            // A refused read has no outcome to summarise: "Save 41 changes" beside
            // "nothing has been selected" is what makes a safety gate read as a suggestion.
            if (o.blocked) {
                // The Save button is REMOVED, not relabelled: a disabled control reading "Read the roster
                // again" puts an instruction on a dead control, above the button that actually does that
                // ("Upload a different file") — it looks like the way forward and it is not.
                applyBtn.hidden = true;
                applyBtn.disabled = true;
                cancelBtn?.classList.add('roster-cancel-btn--primary');
                if (cancelBtn) cancelBtn.textContent = 'Read the roster again';
                outcomeEl.hidden = true;
                outcomeEl.innerHTML = '';
                return;
            }
            applyBtn.hidden = false;
            cancelBtn?.classList.remove('roster-cancel-btn--primary');
            if (cancelBtn) cancelBtn.textContent = 'Upload a different file';
            const writes = o.updates + o.clears;
            applyBtn.disabled    = writes === 0;
            applyBtn.textContent = writes === 0 ? 'Nothing to save' : `Save ${writes} change${writes !== 1 ? 's' : ''}`;
            const html = outcomeHtml(o);
            outcomeEl.hidden = !html;
            outcomeEl.innerHTML = html;
        }

        changeList.innerHTML = '';

        // ---- The original roster ----
        // Two silent traps, both easy to walk back into. (1) The button is DELEGATED like every other control
        // here — its own `addEventListener` would not survive the clone at the foot of this function
        // (`cloneNode` copies no listeners), and a dead button looks perfect in a screenshot. (2) It
        // DOWNLOADS: a `blob:` document inherits this page's `object-src 'none'` (measured), which blocks the
        // embed Chrome renders a PDF in, so a tab opened on it paints blank (`noopener` is not involved —
        // measured too). Admitting `blob:` to `object-src` was declined (owner, Sep 2026): a permanent
        // relaxation on every page, both origins, for one button. e2e/operations.spec.js takes delivery of
        // the file, not its button.
        const pdfFile = _parsedFile;
        if (pdfFile) {
            // In parts, so Satin can draw it as a file's row (a tile, the name, the file as the quiet line — owner, 10 Dec
            // 2026: "Is this grey box intended?"); today's design shows the same one line, the brackets drawn by its CSS.
            // The 📄 is not read aloud: the words say what it is.
            changeList.insertAdjacentHTML('beforeend', `<button type="button" class="roster-download-pdf">`
                + `<span class="rdp-icon" aria-hidden="true">📄</span> <span class="rdp-name">Download the original roster</span> `
                + `<span class="rdp-file">${esc(pdfFile.name)}</span></button>`);
        }

        // ---- Cross-check confidence note ----
        // The server's column cross-check FAILS OPEN when the AI omits columnScan — sensible for
        // availability, but the reduced confidence must not be invisible to the admin. Only shown
        // when the field is present and not 'complete', so an older deployed Function stays silent
        // rather than false-alarming. 'not-applicable': the grid placed every day, so there is nothing
        // to double-check.
        if (parsedResult.crossCheck && parsedResult.crossCheck !== 'complete' && parsedResult.crossCheck !== 'not-applicable') {
            const ccNote = document.createElement('div');
            ccNote.className = 'roster-crosscheck-note note-box note-box--amber';
            ccNote.setAttribute('role', 'status');
            // NEVER NAME THE MECHANISM. "The independent column check" was wrong twice: implementation
            // language nobody using the uploader should have to learn, AND — established against three real
            // rosters — not independent at all: a second reading by the same model of the same PDF in the
            // same call, which agrees with the row read precisely when the row read is wrong. Describe what
            // the ADMIN must do, and let OPERATIONS_REFERENCE hold the mechanism.
            setStatus(ccNote, parsedResult.crossCheck === 'unavailable'
                ? '⚠ These days couldn’t be double-checked automatically — compare each one with the PDF before saving, or read the roster again.'
                : '⚠ Some days couldn’t be double-checked automatically — compare those days with the PDF before saving.');
            changeList.appendChild(ccNote);
        }
        // ---- Missing-member note ----
        // The server flags any roster member of this type it never found a row for. A dropped row is
        // invisible in the list below (the person just isn't shown), so surface the names explicitly.
        // Advisory — could be a genuine absence (leaver/starter/other page). Guarded on the field so an older
        // deployed Function stays silent rather than false-alarming.
        if (Array.isArray(parsedResult.missingMembers) && parsedResult.missingMembers.length) {
            const mmNote = document.createElement('div');
            mmNote.className = 'roster-crosscheck-note note-box note-box--amber';
            mmNote.setAttribute('role', 'status');
            const names = parsedResult.missingMembers.map(/** @param {string} n */ n => esc(n)).join(', ');
            mmNote.innerHTML = `<span aria-hidden="true">⚠</span> <strong>Not found in this read:</strong> ${names}. If they should be on this roster, check the PDF — the read may have skipped a row — or read the roster again.`;
            changeList.appendChild(mmNote);
        }
        // ---- A member the read listed more than once ----
        // The server keeps ONE row per name, the first that is not empty (a Dispatch sheet prints an empty
        // placeholder row above the real one), and names each member it skipped a row for: one line per name.
        // An older Function sends no field, which is read as none.
        for (const name of Array.isArray(parsedResult.duplicateMembers) ? parsedResult.duplicateMembers : []) {
            const dupNote = document.createElement('div');
            dupNote.className = 'roster-crosscheck-note note-box note-box--amber';
            dupNote.setAttribute('role', 'status');
            dupNote.innerHTML = `<span aria-hidden="true">⚠</span> ${esc(name)} appeared more than once in the read; the first row that was not empty was used. Check it against the PDF.`;
            changeList.appendChild(dupNote);
        }
        // ---- THE CIRCUIT BREAKER ---- Why several same-direction drifts mean a parser
        // failure rather than a coincidence of rotas: roster-alignment.js.
        const alignment = assessRosterAlignment(parsedResult);
        if (alignment.blocked) {
            const stop = document.createElement('div');
            stop.className = 'roster-alignment-stop';
            stop.setAttribute('role', 'alert');
            // NAME THEM, BUT CAP THE LIST. On a fifteen-person roster this can be eight names, and a
            // banner that runs to four lines of names buries the sentence that matters.
            const shown = alignment.suspects.slice(0, 4).map(/** @param {string} n */ n => esc(n)).join(', ');
            const more  = alignment.suspects.length - 4;
            const who   = more > 0 ? `${shown} and ${more} more` : shown;
            // Words live beside the verdict (roster-alignment.js): a geometry refusal has no direction.
            stop.innerHTML = stopCopy(alignment, who);
            changeList.appendChild(stop);
        }

        // ---- DID THE SECOND WITNESS RUN? ---- The refusals it found are already on the
        // rows above; this is the one thing no row can say for itself — that some rows, or all of
        // them, were never asked about. Silence means it ran on everyone (roster-alignment.js).
        const geoNote = geometryCopy(parsedResult?.geometry);
        if (geoNote) {
            const g = document.createElement('div');
            g.className = 'roster-crosscheck-note note-box note-box--amber';
            g.setAttribute('role', 'status');
            g.innerHTML = geoNote;
            changeList.appendChild(g);
        }

        // ---- Build per-person sections ----
        let sectionsShown = 0;

        for (const entry of parsed) {
            const member = teamMembers.find(m => m.name === entry.memberName && !m.hidden);
            if (!member) continue;

            // Which of this person's days get a row, what the badge counts and whether Skip all is offered:
            // `personSummary` (roster-review-states.js), where the reasons are.
            const { changedDates, pendingCount, canWrite } = personSummary(entry.memberName, dates, cellStates);
            if (changedDates.length === 0) continue;

            const section = document.createElement('div');
            section.className = 'roster-person-section' + (alignment.blocked ? ' roster-blocked' : '');
            section.dataset.member = entry.memberName;

            // Person header. No count and no Skip all where every row is a notice: a "0"
            // badge read as an alert, and Skip all had nothing to skip (owner's screenshot).
            section.innerHTML = `
                <div class="roster-person-header">
                    <span class="roster-person-name">${esc(entry.memberName)}</span>
                    ${pendingCount ? `<span class="roster-change-badge">${pendingCount}</span>` : ''}
                    ${canWrite ? `<button class="roster-skip-all-btn" data-member="${esc(entry.memberName)}" aria-pressed="false">Skip all</button>` : ''}
                </div>`;

            // Day-drift: the one check that does NOT come from the model (roster-alignment.js). The rows
            // start unticked — computeCellStates owns that decision, this states it.
            const drift = alignment.byMember.get(entry.memberName) || null;
            if (drift && !alignment.blocked) {
                section.classList.add('roster-person-suspect');
                const warn = document.createElement('div');
                warn.className = 'roster-shift-warning';
                warn.setAttribute('role', 'alert');
                warn.innerHTML = driftCopy(drift, esc(entry.memberName));
                section.appendChild(warn);
            }

            // One row per changed day
            for (const date of changedDates) {
                const key = `${entry.memberName}|${date}`;
                const s   = cellStates.get(key);
                const dt  = parseISODate(date);
                const dayName = DAY_NAMES[dt.getDay()];
                const dateStr = `${dt.getDate()} ${MONTH_ABB[dt.getMonth()]}`;

                const row = document.createElement('div');
                // The row's markup, per state, is roster-review-rows.js's; the clicks on it are wired below.
                const drawn = reviewRow({ key, s, date, dayName, dateStr, shiftDisplay, manualShiftDisplay });
                row.className   = drawn.className;
                row.dataset.key = key;
                row.innerHTML   = drawn.html;
                section.appendChild(row);
            }
            // A refused read's controls do nothing, so they SAY so: disabled, and off the Tab
            // order, rather than live-looking buttons that ignore a press (whole-app fix, Nov 2026).
            if (alignment.blocked) section.querySelectorAll('button').forEach(b => { b.disabled = true; });

            changeList.appendChild(section);
            sectionsShown++;
        }

        // ---- Event delegation (replace old listener to avoid accumulation) ----
        const newList = /** @type {HTMLElement} */ (changeList.cloneNode(true));
        /** @type {Node} */ (changeList.parentNode).replaceChild(newList, changeList);
        changeList = newList;

        changeList.addEventListener('click', /** @param {MouseEvent} e */ e => {
            const target = /** @type {Element} */ (e.target);
            if (target.closest('.roster-download-pdf')) {
                const file = _parsedFile;   // the file this review was READ from, not whatever is picked now
                if (!file) return;
                const url = URL.createObjectURL(file);
                const a = Object.assign(document.createElement('a'), { href: url, download: file.name });
                document.body.appendChild(a); a.click(); a.remove();
                setTimeout(() => URL.revokeObjectURL(url), 60_000);  // immediate revoke cancels it on Android
                return;
            }
            // Save / skip toggle on a change row's tick (DIFF + REMOVE_IMPORT)
            const tickBtn = /** @type {HTMLElement|null} */ (target.closest('.roster-tick'));
            if (tickBtn) {
                const s = cellStates.get(tickBtn.dataset.key ?? '');
                if (!s) return;
                // A refused read has NO per-row override — a live tick is exactly the
                // escape hatch the breaker exists to close.
                if (s.rosterBlocked) return;
                s.chosen = !s.chosen;
                const approved = s.chosen !== false;
                tickBtn.classList.toggle('off', !approved);
                tickBtn.setAttribute('aria-pressed', String(approved));
                tickBtn.textContent = approved ? '✓' : '';
                /** @type {Element} */ (tickBtn.closest('.roster-change-row')).classList.toggle('is-skipped', !approved);
                refreshOutcome();
                return;
            }

            // A refused read has no per-row anything: conflict choices and Skip-all are as inert as
            // the ticks. Placed here rather than in each branch so a control added later inherits it.
            if (target.closest('.roster-blocked')) return;

            // Skip all / Restore for a person — applies to DIFF/REMOVE and CONFLICT rows alike
            const skipAllBtn = /** @type {HTMLElement|null} */ (target.closest('.roster-skip-all-btn'));
            if (skipAllBtn) {
                const memberName = skipAllBtn.dataset.member ?? '';
                const sec = changeList.querySelector(`.roster-person-section[data-member="${CSS.escape(memberName)}"]`);
                if (!sec) return;
                const nowSkipped = !sec.classList.contains('section-skipped');
                sec.classList.toggle('section-skipped', nowSkipped);
                skipAllBtn.textContent = nowSkipped ? 'Restore' : 'Skip all';
                skipAllBtn.setAttribute('aria-pressed', String(nowSkipped));
                sec.querySelectorAll('.roster-change-row').forEach(/** @param {Element} rowEl */ rowEl => {
                    const rowHtml = /** @type {HTMLElement} */ (rowEl);
                    const s = cellStates.get(rowHtml.dataset.key ?? '');
                    if (!s) return;
                    // inert removes the row's controls from the tab order while skipped,
                    // so they aren't keyboard-focusable behind the dimmed overlay.
                    rowHtml.inert = nowSkipped;
                    if (s.state === 'DIFF' || s.state === 'REMOVE_IMPORT') {
                        // Restore puts back what each row HAD — a drift-suspect row starts unticked
                        // and one the admin unticked stays so; re-ticking both is a silent save.
                        if (nowSkipped) s.preSkip = s.chosen !== false;
                        s.chosen = nowSkipped ? false : (s.preSkip ?? true);
                        const on = s.chosen !== false;
                        const tick = rowEl.querySelector('.roster-tick');
                        if (tick) {
                            tick.classList.toggle('off', !on);
                            tick.setAttribute('aria-pressed', String(on));
                            tick.textContent = on ? '✓' : '';
                        }
                        rowEl.classList.toggle('is-skipped', !on);
                    } else if (s.state === 'CONFLICT') {
                        // Skipping cancels any "use new roster" choice (keep yours = nothing written).
                        s.chosen = 'manual';
                        rowEl.querySelectorAll('.roster-choice-btn').forEach(/** @param {Element} b */ b => {
                            const bHtml = /** @type {HTMLElement} */ (b);
                            const on = bHtml.dataset.pick === 'manual';
                            b.classList.toggle('is-chosen', on);
                            b.setAttribute('aria-pressed', String(on));
                        });
                        const mPill = rowEl.querySelector('.roster-cv-manual');
                        const pPill = rowEl.querySelector('.roster-cv-pdf');
                        if (mPill) mPill.classList.remove('cv-dim');
                        if (pPill) pPill.classList.add('cv-dim');
                    } else if (s.state === 'GUARDED' && nowSkipped && s.chosen != null) {
                        // An ANSWERED rest day writes: "swapped" records the roster's value, and "rest day"
                        // deletes an old import. So Skip all clears the answer, or the skipped, inert section
                        // would still be written by Save. Unanswered writes nothing, and Restore does not
                        // re-answer, for the same reason as the row below.
                        s.chosen = null;
                        rowHtml.innerHTML = guardedInner(rowHtml.dataset.key ?? '', s);
                    } else if (s.state === 'UNREADABLE') {
                        // SKIP ALL MUST SKIP THE ROW THE ADMIN WAS LEAST SURE ABOUT: an UNREADABLE row's
                        // picked reading under a dimmed, `inert` section would still be WRITTEN by Save, its
                        // button keeping its highlight under the overlay. `null` is the state's own "writes
                        // nothing" value, which is what an untouched row already holds. Restoring
                        // (un-skipping) deliberately does NOT re-pick: there is no safe default here, which
                        // is the whole reason the row starts on neither. Every UNREADABLE row, not only one
                        // with readings: an ENTERED value is written from under the overlay too.
                        if (nowSkipped) {
                            s.chosen = null;
                            s.entered = null;
                            s.draft = { type: null, from: '', to: '', open: false };
                            paintUnreadableRow(rowEl, s);
                        }
                    }
                });
                refreshOutcome();
                return;
            }

            // ---- The in-place entry for an unreadable cell ----
            // Any control INSIDE the entry editor: a type pill, an Other flavour, the RDW tick.
            // `entryClick` owns which of those exist and what each does to the draft; this only
            // redraws the control — never the list, see `redrawEntry`'s header for the measurement.
            const entryHit = /** @type {HTMLElement|null} */ (
                target.closest('.roster-entry-pill, .roster-entry-flavour, .roster-entry-rdw-cb, .roster-entry-swap-btn'));
            if (entryHit) {
                const s = cellStates.get(entryHit.dataset.key ?? '');
                if (!s || !entryClick(entryHit, s)) return;
                const pillRow = /** @type {HTMLElement} */ (entryHit.closest('.roster-change-row'));
                redrawEntry(pillRow, entryHit.dataset.key ?? '', s);
                paintUnreadableRow(pillRow, s);
                refreshOutcome();
                return;
            }

            // Keep yours / Use new roster choice on CONFLICT rows
            const choiceBtn = /** @type {HTMLElement|null} */ (target.closest('.roster-choice-btn'));
            if (choiceBtn) {
                const s = cellStates.get(choiceBtn.dataset.key ?? '');
                if (!s) return;

                // The rest-day swap question: redrawn whole, focus back on the pressed button.
                if (choiceBtn.dataset.swap !== undefined) {
                    s.chosen = choiceBtn.dataset.swap === 'yes' ? 'swapped' : 'free';
                    const rowEl = /** @type {any} */ (choiceBtn.closest('.roster-change-row'));
                    rowEl.innerHTML = guardedInner(choiceBtn.dataset.key ?? '', s);
                    rowEl.querySelector(`[data-swap="${choiceBtn.dataset.swap}"]`)?.focus();
                    refreshOutcome();
                    return;
                }

                // UNREADABLE rows use the same control with `data-opt` (an index, or 'skip') rather
                // than `data-pick` — a picked reading, or back to writing nothing.
                if (choiceBtn.dataset.opt !== undefined) {
                    const raw = choiceBtn.dataset.opt;
                    if (raw === 'enter') {
                        // Toggling the editor SHUT does not discard the entry — a re-render would
                        // then wipe a value the admin had already committed, which is the one thing
                        // a disclosure must never do. Only Skip, or picking a reading, un-chooses.
                        // In place, never a re-render — `redrawEntry`'s header has the measurement.
                        const nowOpen = !s.draft?.open;
                        s.draft = { ...(s.draft || { type: null, from: '', to: '' }), open: nowOpen };
                        toggleEntry(/** @type {HTMLElement} */ (choiceBtn.closest('.roster-change-row')),
                            choiceBtn, choiceBtn.dataset.key ?? '', s, nowOpen);
                        return;
                    }
                    // A picked reading or Skip IS the answer, so the entry and its editor go with it: left
                    // open, the editor said "this day will be saved" of a value Save no longer wrote.
                    s.chosen = raw === 'skip' ? null : Number(raw);
                    s.entered = null; s.draft = { type: null, from: '', to: '', open: false };
                    paintUnreadableRow(choiceBtn.closest('.roster-change-row'), s);
                    refreshOutcome();
                    return;
                }

                s.chosen = choiceBtn.dataset.pick;
                const usesPDF = s.chosen === 'pdf';
                /** @type {Element} */ (choiceBtn.closest('.roster-pick')).querySelectorAll('.roster-choice-btn').forEach(/** @param {Element} b */ b => {
                    const bHtml = /** @type {HTMLElement} */ (b);
                    const on = bHtml.dataset.pick === s.chosen;
                    b.classList.toggle('is-chosen', on);
                    b.setAttribute('aria-pressed', String(on));
                });
                // Dim the value that will NOT be written.
                const row    = /** @type {Element} */ (choiceBtn.closest('.roster-change-row'));
                const mPill  = row.querySelector('.roster-cv-manual');
                const pPill  = row.querySelector('.roster-cv-pdf');
                if (mPill) mPill.classList.toggle('cv-dim', usesPDF);
                if (pPill) pPill.classList.toggle('cv-dim', !usesPDF);
                refreshOutcome();
            }
        });

        // A time box changes the draft on every keystroke, not on blur: an admin who types a time and presses
        // Save without leaving the field would otherwise save nothing, with the value visibly on screen.
        // `input` also fires for the native picker.
        // `shape` is the keystroke rule while typing and the settled one when the box is LEFT: a three-digit
        // "240" stays as typed until then, because it may be the start of "2400" (clock-input.js), and only
        // leaving it says it is 02:40.
        const entryTime = (/** @type {Event} */ e, /** @type {(el: HTMLInputElement) => string} */ shape) => {
            const el = /** @type {HTMLInputElement} */ (e.target);
            if (!el.classList?.contains('roster-entry-time')) return;
            const s = cellStates.get(el.dataset.key ?? '');
            if (!s) return;
            const shaped = shape(el);   // a phone keypad has no colon: "0730" → "07:30" as typed
            if (e.type === 'focusout' && shaped === el.value) return;
            el.value = shaped;
            s.draft = { ...s.draft, [el.dataset.part === 'to' ? 'to' : 'from']: el.value };
            commitEntry(s);
            // PATCH THE ROW, do not re-render it: a full render on every keystroke would destroy the input
            // being typed into, and leaving the row alone would leave it reading "couldn't read — check the
            // paper roster" while the summary above had already counted the entry.
            paintUnreadableRow(el.closest('.roster-change-row'), s);
            refreshOutcome();
        };
        // What the box held before each change (clock-input.js rule 7).
        changeList.addEventListener('beforeinput', /** @param {any} e */ e => {
            if (e.target?.classList?.contains('roster-entry-time')) noteClockBoxBefore(e.target);
        });
        changeList.addEventListener('input', /** @param {InputEvent} e */ e => entryTime(e, /** @param {HTMLInputElement} el */ el => shapeClockBoxInPlace(el, e)));
        changeList.addEventListener('focusout', /** @param {FocusEvent} e */ e => entryTime(e, /** @param {HTMLInputElement} el */ el => readClockBox(el).shown));

        // ---- Empty state ----
        if (sectionsShown === 0) {
            // APPENDED, not assigned: the notes above ("Not found in this read: …", the PDF download)
            // still apply when nothing changed, and assigning innerHTML wiped them.
            changeList.insertAdjacentHTML('beforeend', `<div class="roster-no-changes"><span aria-hidden="true">✓</span> The roster matches what’s already saved — no changes needed.</div>`);
        }
        refreshOutcome();   // fills the outcome summary + sets the Save button label/disabled state

        // ---- Week-ending heading (the counts now live in the outcome summary above the list) ----
        reviewLabel.textContent = `Week ending ${formatDisplay(weekEnding)}`;   // the app's one date format

        reviewSection.classList.add('visible');
        applyFeedback.textContent = '';
        applyFeedback.className   = 'huddle-feedback';

        // Move focus to the summary so screen-reader users are told the review is
        // ready after the ~15s parse, and the section scrolls into view.
        reviewLabel.tabIndex = -1;
        reviewLabel.focus();
    }

    // Card collapse is wired centrally in operations-app.js via initCardCollapse.
}


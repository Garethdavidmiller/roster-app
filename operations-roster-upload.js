// @ts-check
/**
 * operations-roster-upload.js — the Weekly Roster card on the Operations page: the COORDINATOR of the import.
 *
 * Owns: the upload form, the call to `parseRosterPDF` and what a failed read says, the safety read of what is already
 * saved (`fetchOverridesForWeek`, fail closed), the Save's receipt and refusals, and whether leaving the page would lose
 * work (`rosterUploadWork`).
 * Does NOT own: the review on the page, drawn and answered (roster-review-table.js); a cell's state, or what Save writes
 * (roster-review-states.js); the guards (roster-cell-rules.js); the checked Save itself (roster-import-save.js).
 *
 * READ FIRST: `.claude/rules/roster-import.md`, the contract for this whole pipeline. Every rule in it is there
 * because a week was written onto the wrong days, or nearly was.
 */

import { formatISO, parseISODate } from './date-format.js';
import { db, collection, query, where, getDocs, COLLECTIONS } from './firebase-client.js';
import { overrideFromSnapshot } from './override-compare.js';
import { isZeroLengthRange } from './roster-cell-rules.js';
import { computeCellStates, collectRosterWrites, carryReviewAnswers, unsavedWork, reviewAnswered } from './roster-review-states.js';
import { createReviewTable, placedByTable } from './roster-review-table.js';
import { formatDisplay } from './admin-period-dates.js';
import { offerReload } from './status-text.js';
import { nameChosenFile } from './file-drop.js';
import { isSignInRefusal } from './operations-reset.js';
import { confirmDialog } from './overlay.js';
import { goToAnswer, scrollMotion } from './card-collapse.js';
import { SIGNED_OUT_CODE, UNCONFIRMED_CODE, UNCONFIRMED_LINE, signedOutLine } from './claim-retry.js';
import { defaultWeekEnding } from './roster-alignment.js';
import { saveRosterWrites, refuseIfUploadedSince, IMPORT_CHANGED_CODE, refusalLine } from './roster-import-save.js';

/** @typedef {import('./roster-review-states.js').CellState} CellState */

/** What `rosterUploadWork` asks; set by `initRosterUpload`. @type {() => import('./unsaved-work.js').WorkState|null} */
let _workAtRisk = () => null;

/**
 * WHAT ROSTER WORK WOULD LEAVING THE PAGE NOW LOSE? 'saving' while a PDF is being read or a Save is sending (sent, no
 * answer yet); 'editing' while a review holds anything not yet saved (`unsavedWork`, roster-review-states.js); null
 * otherwise. The page's sign-out, logo, drawer and unload questions ask it (operations-app.js).
 * @returns {import('./unsaved-work.js').WorkState|null}
 */
export function rosterUploadWork() {
    return _workAtRisk();
}

/**
 * The largest roster PDF this card sends, in MB: HALF the server's cap (`MAX_UPLOAD_MB`, doc-upload.js), because
 * `fileToBase64` reads the whole file into memory, and briefly a second copy of it: memory an iPhone may not give a
 * page. Never ABOVE the server's, or a file is refused after a 15–130 s upload; `npm run generate:copies` refuses to
 * run if it is (upload-cap).
 */
export const MAX_ROSTER_PDF_MB = 10;

/**
 * How long the browser waits for the parse: the server's own 120s limit (`parseRosterPDF`'s `timeoutSeconds`) plus
 * headroom. Below it, a parse about to succeed is reported as a failure. Pinned by operations-roster-upload.test.mjs.
 */
export const PARSE_ABORT_MS = 130_000;

/** An AI read's usual time (a sheet the grid places takes a few seconds); one that fails sooner cannot have "taken longer". */
export const PARSE_EXPECTED_MS = 15_000;
/** The second sentence is for a phone: iOS suspends a page left for another app, request and all. */
const PARSE_WAIT_LINE = 'Reading the PDF — this usually takes a few seconds, sometimes half a minute. Keep this screen open until it finishes.';

/**
 * The words after "Couldn't read the roster: " for a read that failed BEFORE the server answered. SAFARI CALLS EVERY
 * NETWORK FAILURE "Load failed", so it is a DROPPED CONNECTION when the device is offline, the screen was left during
 * the read, or it came before the read could have finished; only a late one, or this page's own timeout while online,
 * is a slow read, where the PDF's size is worth mentioning.
 * @param {{ name?: string }|null|undefined} err  whatever the read threw
 * @param {{ online: boolean, elapsedMs: number, wasHidden: boolean }} seen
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

/** The server does not see this page as the admin any more: its own words for that ("Forbidden — …") are a programmer's. */
const SIGNED_OUT_LINE = 'This page is no longer signed in as the admin. Sign out, sign back in, then try again.';
/** A read that landed while the admin was at work elsewhere on the page. */
const READ_DONE_LINE = 'The roster has been read. Check it below.';

/**
 * The same for a refusal with no words of its own: `parseRosterPDF`'s own are JSON with a sentence, so a non-JSON
 * body is the platform in front of it. Never "contact support": the reader is the admin.
 * @param {number} status @returns {string}
 */
export function statusFailureLine(status) {
    if (status === 504 || status === 408) return 'The server stopped the read because it took too long. Try again — if it happens twice, try again later.';
    if (status === 413) return 'The file is too large for the server to read. Try a smaller PDF.';
    if (status >= 500) return `The server couldn’t finish the read (error ${status}). Try again in a few minutes.`;
    return `The server refused the read (error ${status}). Try again.`;
}

/**
 * Every override document for the roster week's dates.
 *
 * FAIL CLOSED: a failed read must NOT resolve to "no existing overrides", or the review marks rows safe while BLIND
 * to manual changes and prior imports, and Save overwrites them. It throws a tagged `conflictReadFailed`, and the
 * parse handler never renders an applyable review.
 * @param {string[]} dates YYYY-MM-DD, the 7 days of the week
 * @returns {Promise<Array<any>>}
 */
export async function fetchOverridesForWeek(dates) {
    try {
        const q    = query(collection(db, COLLECTIONS.overrides), where('date', 'in', dates));
        const snap = await getDocs(q);
        // AN OFFLINE-CACHE ANSWER IS NOT AN ANSWER: the device may know nothing of this week.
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

/** A Save's receipt. @param {number} applied @param {number} dups older copies removed @param {number} refused zero-length times */
const doneLine = (applied, dups, refused) => `Done — ${applied} change${applied !== 1 ? 's' : ''} applied to the roster.`
    + (dups ? ` ${dups} earlier entr${dups === 1 ? 'y' : 'ies'} for the same day${dups === 1 ? '' : 's'} also removed.` : '')
    + (refused ? ` ${refused} with a start time equal to its finish ${refused === 1 ? 'was' : 'were'} not written.` : '');

/**
 * Wire up the Roster Upload card in operations.html.
 * @param {object}   opts
 * @param {string}   opts.currentUser    - written to changedBy on saves
 * @param {string}   opts.parseUrl       - Cloud Function URL for parseRosterPDF
 * @param {Function} opts.getIdToken     - async, the current user's Firebase ID token
 */
export function initRosterUpload({ currentUser, parseUrl, getIdToken }) {

    const card           = document.getElementById('rosterUploadCard');
    const rosterTypeEl   = /** @type {HTMLSelectElement|null} */ (document.getElementById('rosterType'));
    const weekEndingEl   = /** @type {HTMLInputElement|null} */ (document.getElementById('rosterWeekEnding'));
    const fileInput      = /** @type {HTMLInputElement|null} */ (document.getElementById('rosterFileInput'));
    const fileNameEl     = /** @type {HTMLElement} */ (document.getElementById('rosterFileName'));
    const parseBtn       = /** @type {HTMLButtonElement|null} */ (document.getElementById('rosterParseBtn'));
    const parseFeedback  = /** @type {HTMLElement} */ (document.getElementById('rosterParseFeedback'));
    const reviewSection  = /** @type {HTMLElement} */ (document.getElementById('rosterReviewSection'));
    const reviewLabel    = /** @type {HTMLElement} */ (document.getElementById('rosterReviewLabel'));
    const applyBtn       = /** @type {HTMLButtonElement} */ (document.getElementById('rosterApplyBtn'));
    const cancelBtn      = /** @type {HTMLButtonElement} */ (document.getElementById('rosterCancelBtn'));
    const applyFeedback  = /** @type {HTMLElement} */ (document.getElementById('rosterApplyFeedback'));

    if (!card || !rosterTypeEl || !weekEndingEl || !fileInput || !parseBtn) return;

    card.style.display = '';

    // Cleared by "Upload a different file", after a Save, and when the safety read fails.
    /** @type {any} */ let _parsedResult = null;
    /** @type {Map<string, CellState>|null} */ let _cellStates = null;   // keyed "memberName|date"
    /** @type {Map<string, any>} */ let _shown = new Map();   // every record the review LOADED, by id: what a deleted one must still be
    /** @type {File|null} */ let _parsedFile = null;  // the PDF that WAS read; the picker may hold a newer one
    // A SAVE STILL WAITING FOR THE SERVER keeps every way to a second one shut: any touch in the review re-runs
    // refreshOutcome, which would hand Save back mid-save, and a roster import mints new ids, so a second press
    // writes a second copy of every row (slow-save.js's rule 2).
    let _saving = false;
    let _readWeek = '';   // the week ending a read in flight was SENT with
    const lockForSave = (/** @type {boolean} */ on) => {
        _saving = on; review.setInert(on); cancelBtn.disabled = on; fileInput.disabled = on;
        parseBtn.disabled = on || !fileInput.files?.length;
    };
    const review = createReviewTable({ changeList: /** @type {HTMLElement} */ (document.getElementById('rosterChangeList')),
        outcomeEl: /** @type {HTMLElement} */ (document.getElementById('rosterOutcome')), applyBtn, cancelBtn, isSaving: () => _saving });
    /** The review drawn from the read held now, under its own week, with nothing left of the last Save's words. */
    const showReview = () => {
        review.draw(_parsedResult, /** @type {Map<string, CellState>} */ (_cellStates), _parsedFile);
        reviewLabel.textContent = `Week ending ${formatDisplay(_parsedResult.weekEnding)}`;   // the app's one date format
        reviewSection.classList.add('visible');
        applyFeedback.textContent = '';
        applyFeedback.className   = 'huddle-feedback';
    };
    /** The review off the screen, nothing of it kept, and nothing above it still pointing at it. */
    const closeReview = () => {
        reviewSection.classList.remove('visible');
        _parsedResult = null;
        _cellStates   = null;
        if (parseFeedback.textContent === READ_DONE_LINE) parseFeedback.textContent = '';
    };
    /** A read can take a minute, so its answer takes the keyboard only from where the admin waited, never from a box elsewhere. */
    const waitedHere = () => [document.body, parseBtn, parseFeedback, applyFeedback].some(el => el === document.activeElement);
    // `_readWeek` is set from the press until the read and its safety check settle. `_saving` comes first: the review
    // stays on screen, holding its writes, until the Save settles.
    _workAtRisk = () => {
        if (_readWeek || _saving) return 'saving';
        return _cellStates && reviewSection.classList.contains('visible') && unsavedWork(_cellStates) ? 'editing' : null;
    };

    // The week the form offers first: from Thursday, the following week (owner decision; `defaultWeekEnding`), asked
    // again each time the form is used, or a page left open sends the next release a week early. A PICKED WEEK STAYS,
    // across Saves and files (one sheet a grade, all for one week), until the default is no longer what it was at the
    // pick. It never lapses under a review or a file already chosen, only as ANOTHER file is chosen (a review still open
    // saves under its own week). A READ ONCE SENT HOLDS ITS WEEK while its file is there: a retry sends the SAME file.
    let _pickedUnder = '';   // the default week when a week was picked; '' while none is
    let _weekSent = false;
    const _refreshDefaultWeek = (newFile = false) => {
        const file = !!fileInput.files?.length;
        if (_readWeek || (_weekSent && file)) return;
        const want = defaultWeekEnding(Date.now());
        if (_pickedUnder && (_pickedUnder === want || (!newFile && (file || reviewSection.classList.contains('visible'))))) return;
        _pickedUnder = '';
        if (weekEndingEl.value === want) return;
        weekEndingEl.value = want;
        weekEndingEl.dispatchEvent(new CustomEvent('date-refreshed'));   // the picker's label only — not a pick
    };
    _refreshDefaultWeek();
    weekEndingEl.addEventListener('date-picker-opening', () => _refreshDefaultWeek());
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') _refreshDefaultWeek(); });

    // Snap any other day to the next Saturday: a date input has no day-of-week restriction.
    weekEndingEl.addEventListener('change', () => {
        // LOCKED WHILE A READ IS OUT: the picker's trigger does not follow the input's `disabled`, so a week picked
        // mid-read is put back. The form must show the week that was SENT, which the review is for.
        if (_readWeek) { weekEndingEl.value = _readWeek; return; }
        _pickedUnder = defaultWeekEnding(Date.now());
        if (!weekEndingEl.value) return;
        const picked = parseISODate(weekEndingEl.value);
        const day    = picked.getDay(); // 0=Sun … 6=Sat
        if (day !== 6) {
            const daysToSaturday = day === 0 ? 6 : 6 - day;
            picked.setDate(picked.getDate() + daysToSaturday);
            weekEndingEl.value = formatISO(picked);
        }
    });

    fileInput.addEventListener('change', () => {
        const file = fileInput.files?.[0];
        _weekSent = false;
        _refreshDefaultWeek(true);   // another file: the week it is for is asked again, on screen before it can be read
        parseFeedback.textContent = '';
        parseFeedback.className   = 'huddle-feedback';
        if (!file) {
            nameChosenFile(fileNameEl, null);
            parseBtn.disabled = true;
            return;
        }
        if (!file.name.toLowerCase().endsWith('.pdf')) {
            nameChosenFile(fileNameEl, null);
            parseBtn.disabled         = true;
            parseFeedback.textContent = 'Please choose a PDF file';
            parseFeedback.className   = 'huddle-feedback huddle-feedback--err';
            fileInput.value           = '';
            return;
        }
        if (file.size > MAX_ROSTER_PDF_MB * 1024 * 1024) {
            nameChosenFile(fileNameEl, null);
            parseBtn.disabled         = true;
            parseFeedback.textContent = `File too large — maximum ${MAX_ROSTER_PDF_MB} MB`;
            parseFeedback.className   = 'huddle-feedback huddle-feedback--err';
            fileInput.value           = '';
            return;
        }
        if (file.size === 0) {   // a cloud file not yet on this device: sent, it came back as "Request body is empty"
            nameChosenFile(fileNameEl, null);
            parseBtn.disabled         = true;
            parseFeedback.textContent = 'That PDF is empty — please choose the original file';
            parseFeedback.className   = 'huddle-feedback huddle-feedback--err';
            fileInput.value           = '';
            return;
        }
        nameChosenFile(fileNameEl, file.name);
        parseBtn.disabled      = false;
    });

    /**
     * Reading or choosing another roster takes this review off the screen, so where the admin has answered anything on it,
     * ask first: every answer, untick and typed shift would go. A refused read holds none.
     * @returns {Promise<boolean>} may it go?
     */
    const reviewMayGo = async () => {
        const states = _cellStates;
        if (_workAtRisk() !== 'editing' || !states || !reviewAnswered(states, computeCellStates(_parsedResult, [..._shown.values()]))) return true;
        return (await confirmDialog({ title: 'Close this review?', message: 'Your answers on it have not been saved, and will be lost.',
            confirmLabel: 'Close it', cancelLabel: 'Keep it', danger: true })) && states === _cellStates;
    };

    // ── Read roster ──
    /** Pressed from a review that has just closed ("Read the roster again"), so its place on the page says nothing. */
    let _againFromReview = false;
    parseBtn.addEventListener('click', async () => {
        if (!(await reviewMayGo())) return;
        const file       = fileInput.files?.[0];
        _refreshDefaultWeek();
        const weekEnding = weekEndingEl.value;
        const rosterType = rosterTypeEl.value;

        if (!file || !weekEnding) return;

        // Lock the form, so a change mid-parse cannot mismatch the request, which captured the originals above.
        parseFeedback.textContent = '';
        parseFeedback.className   = 'huddle-feedback';
        const fromReview = _againFromReview || reviewSection.classList.contains('visible');   // the button pressed may be screens below this one
        _againFromReview = false;
        reviewSection.classList.remove('visible');
        // The last Save's receipt goes with the review, or it reads as this read's outcome.
        applyFeedback.textContent = '';
        applyFeedback.className   = 'huddle-feedback';
        parseBtn.disabled         = true;
        parseBtn.textContent        = 'Reading…';
        rosterTypeEl.disabled       = true;
        weekEndingEl.disabled       = true;
        fileInput.disabled          = true;
        _readWeek                   = weekEnding;
        _weekSent                   = true;

        // What a failure's words depend on (`parseFailureLine`).
        let readStartedAt = 0, leftDuringRead = false;
        const noteLeft = () => { if (document.visibilityState === 'hidden') leftDuringRead = true; };

        try {
            const base64 = await fileToBase64(file);

            parseFeedback.textContent = PARSE_WAIT_LINE;
            // A moving indicator: a 15–130s wait with only static text reads as "stuck", and reloading throws away
            // the whole parse. Removed in the finally; CSS drops the motion under reduced-motion.
            parseFeedback.className   = 'huddle-feedback huddle-feedback--working';
            if (fromReview) goToAnswer(parseFeedback);

            const idToken = await getIdToken();
            // No Firebase user even after the restore: the whole PDF would go under "Bearer undefined", to be refused.
            if (!idToken) throw Object.assign(new Error('no admin signed in on this device'), { adminLine:
                'Your admin sign-in couldn’t be confirmed on this device. Sign out, sign back in, then try again.' });
            // iOS Safari aborts uncontrolled fetches at ~60s; an explicit AbortController gives a known window and a
            // typed AbortError. Above the server's limit, never below (`PARSE_ABORT_MS`).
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
                    // The server's words are for the admin, but for a refused sign-in; a body with none gets the status's.
                    const words = typeof errData.error === 'string' ? errData.error : '';
                    throw Object.assign(new Error(words || `Server error (${response.status})`),
                        { adminLine: isSignInRefusal(response) ? SIGNED_OUT_LINE : words || statusFailureLine(response.status) });
                }
                // THE BODY IS INSIDE THE BOUND TOO: `fetch` resolves on the headers, so a timer cleared there leaves
                // a stalled body on "Reading…" for ever.
                _parsedResult = await response.json();
            } finally {
                clearTimeout(abortTimer);
            }
            _parsedFile   = file;
            parseFeedback.textContent = 'Checking the changes already saved…';
            const existingOverrides = await fetchOverridesForWeek(_parsedResult.dates);
            _shown = new Map(existingOverrides.map((/** @type {{ id: string }} */ o) => [o.id, o]));
            parseFeedback.textContent = '';

            _cellStates = computeCellStates(_parsedResult, existingOverrides);
            const here = waitedHere();
            showReview();
            // A screen reader is told, and the review scrolls into view — or it is only said.
            if (here) { reviewLabel.tabIndex = -1; reviewLabel.focus(); } else parseFeedback.textContent = READ_DONE_LINE;

        } catch (err) {
            console.error('[RosterUpload] Parse failed:', err);
            const _err = /** @type {{ conflictReadFailed?: boolean, adminLine?: string, name?: string }} */ (err);
            if (_err.conflictReadFailed) {
                // The PDF parsed, but the existing-overrides SAFETY read failed. Fail closed: wipe the review state,
                // so an earlier parse's table cannot be applied against this unverified upload.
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
            if (waitedHere()) goToAnswer(parseFeedback);
        } finally {
            document.removeEventListener('visibilitychange', noteLeft);
            // The spinner must never outlive the attempt, on any path.
            parseFeedback.classList.remove('huddle-feedback--working');
            parseBtn.disabled     = false;
            parseBtn.textContent  = 'Read roster';
            rosterTypeEl.disabled = false;
            weekEndingEl.disabled = false;
            fileInput.disabled    = false;
            _readWeek             = '';
        }
    });

    // ── "Upload a different file" or, on a refused read another try might mend, "Read the roster again" ──
    cancelBtn.addEventListener('click', async () => {
        if (!(await reviewMayGo())) return;
        // On a refused read the button DOES what its label says, rather than clearing the chosen PDF.
        const again = [...(_cellStates?.values() ?? [])].some(st => st.rosterBlocked) && !placedByTable(_parsedResult) && !!fileInput.files?.length;
        closeReview();
        applyFeedback.textContent = '';
        applyFeedback.className   = 'huddle-feedback';
        if (again) { _againFromReview = true; parseBtn.click(); return; }
        fileInput.value           = '';
        nameChosenFile(fileNameEl, null);
        parseBtn.disabled         = true;
        // The review closed from under them, and the picker it asks for is above it.
        fileInput.focus({ preventScroll: true });
        fileInput.parentElement?.scrollIntoView({ block: 'center', behavior: scrollMotion() });
    });

    // ── Save changes ──
    applyBtn.addEventListener('click', async () => {
        if (!_parsedResult || !_cellStates) return;

        // Includes the hard gate on a refused read (roster-review-states.js).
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
            await refuseIfUploadedSince(_cellStates, _shown, () => fetchOverridesForWeek(_parsedResult.dates));
            const refused = await saveRosterWrites(toWrite, currentUser, _shown);
            const applied = toWrite.length - refused;

            // The older copies a written row took with it are SAID, never silent. A refused row removed none.
            const dups = toWrite.reduce((n, w) => n + (w.deleteOnly || !(typeof w.value === 'string' && isZeroLengthRange(w.value)) ? (w.alsoDelete?.length ?? 0) : 0), 0);
            applyFeedback.textContent = doneLine(applied, dups, refused);
            applyFeedback.className   = 'huddle-feedback huddle-feedback--ok';

            closeReview();   // so it cannot be applied twice
            // The next grade's file, if the admin has already chosen it, stays.
            if (fileInput.files?.[0] === _parsedFile) {
                fileInput.value = '';
                nameChosenFile(fileNameEl, null);
            }

        } catch (err) {
            console.error('[RosterUpload] Apply failed:', err);
            const _applyErr = /** @type {any} */ (err);
            // A DAY CHANGED SINCE THE READ: the refused part wrote nothing, so the week is read again and the review
            // redrawn (no second read of the PDF; a failed re-read closes it). Every OTHER row keeps the admin's
            // answers, Skip all included (`carryReviewAnswers`; roster-import.md says why).
            if (_applyErr?.code === IMPORT_CHANGED_CODE) {
                try {
                    const skipped = review.skipped();
                    const before = computeCellStates(_parsedResult, [..._shown.values()]);
                    const fresh = await fetchOverridesForWeek(_parsedResult.dates);
                    _shown = new Map(fresh.map((/** @type {{ id: string }} */ o) => [o.id, o]));
                    _cellStates = carryReviewAnswers(/** @type {Map<string, CellState>} */ (_cellStates), before, computeCellStates(_parsedResult, fresh), skipped).states;   // a Save runs only from a drawn review
                    lockForSave(false);   // before the redraw, which re-arms Save only when nothing is sending
                    showReview();
                    skipped.forEach(review.skipAll);   // pressed again, so a row that changed under it is skipped too
                    applyFeedback.textContent = refusalLine(_applyErr.days, { savedEarlier: _applyErr.savedEarlier, redrawn: true, left: collectRosterWrites(_cellStates).length });
                } catch {
                    closeReview();
                    applyFeedback.textContent = refusalLine(_applyErr.days, { savedEarlier: _applyErr.savedEarlier });
                    applyBtn.textContent = 'Save changes';
                }
                applyFeedback.className = 'huddle-feedback huddle-feedback--err';
                return;
            }
            // A sign-out is AMBIGUOUS even on chunk 1 (the batch may still land): close as partial.
            if (_applyErr?.partialCommit || _applyErr?.code === SIGNED_OUT_CODE) {
                // Earlier chunks are live in Firestore, so the remaining rows are ambiguous against them: CLOSE the
                // review. Reading the roster again gets the truth through the fail-closed read. This page has no
                // Saved Changes list, so none is named.
                closeReview();
                applyFeedback.textContent = _applyErr.code === SIGNED_OUT_CODE
                    ? signedOutLine('this roster', 'what was saved by reading the roster again')
                    : 'The save stopped part-way, so some of the roster may already be saved. Read the roster again to check what was saved before applying it again.';
                applyFeedback.className   = 'huddle-feedback huddle-feedback--err';
                applyBtn.disabled    = true;
                applyBtn.textContent = 'Save changes';
                return;
            }
            if (_applyErr?.code === UNCONFIRMED_CODE) {   // an earlier write on this page is unconfirmed
                applyFeedback.textContent = UNCONFIRMED_LINE;
                applyFeedback.className   = 'huddle-feedback huddle-feedback--err';
                offerReload(applyFeedback);
                lockForSave(false);
                review.refuseSave();
                return;
            }
            // ONLY OUR OWN WORDS ARE SHOWN: the wait for this device's unsent saves (`unsent`) words its reason for
            // the admin; anything else is Firestore's own English, so it gets the plain sentence.
            const detail = _applyErr?.code === 'permission-denied'
                ? 'your session may have expired. Try signing out and back in.'
                : (_applyErr?.unsent && _applyErr.message) || 'something unexpected went wrong. Read the roster again to see what was saved, then try again.';
            applyFeedback.textContent = `Couldn’t save — ${detail}`;
            applyFeedback.className   = 'huddle-feedback huddle-feedback--err';
            // The review stays, so its button gets its count back.
            lockForSave(false);
            review.refresh();
        } finally {
            lockForSave(false);
            goToAnswer(applyFeedback);   // every outcome is said there, and the review above it has closed or been redrawn
        }
    });


    /** @param {File} file @returns {Promise<string>} its contents as base64 */
    function fileToBase64(file) {
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload  = () => {
                // "data:application/pdf;base64,AAAA…" — strip the prefix.
                const base64 = /** @type {string} */ (reader.result).split(',')[1];
                resolve(base64);
            };
            // Said, not swallowed into the generic line: a phone cannot open a file kept only in the cloud.
            reader.onerror = () => reject(Object.assign(new Error('Could not read the file'), { adminLine:
                'This device couldn’t open the PDF. Choose it again — if it is kept in a cloud folder, save a copy to the device first.' }));
            reader.readAsDataURL(file);
        });
    }
}

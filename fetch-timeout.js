// @ts-check
/**
 * fetch-timeout.js — a bound on every call the app makes to a Cloud Function.
 *
 * Owns: `fetchWithTimeout`, and the one rule for choosing a budget.
 * Does NOT own: what a caller SAYS when the bound fires — see the warning below, which is the part
 *   that actually matters and the part a shared helper cannot decide for you.
 *
 * ── WHY THIS EXISTS ─────────────────────────────────────────────────────────────────────────────
 * Five client calls reached Cloud Functions through a bare `fetch()` with no bound (external review,
 * v20.52). A stalled transport never rejects, so the awaiting UI simply stops: the reset-request
 * button sits on "Sending…" for ever, "Set up accounts" never reports, the roster upload never
 * returns to the review table. None of those are wrong ANSWERS — they are the absence of an answer,
 * which is worse, because the member cannot tell a slow network from a broken app and their only
 * move is to reload and possibly repeat the action.
 *
 * The Calendar's PIN exchange (`calendar-access.js`) kept its own bound from v20.45 until the Sep
 * 2026 review moved it here: that bound, like this one then, was cleared when the HEADERS arrived,
 * so a body that stalled after them hung `res.json()` for ever. The deadline now covers the body
 * read too — see the end of `fetchWithTimeout`.
 *
 * ── CHOOSING A BUDGET: ABOVE THE SERVER'S OWN TIMEOUT, NEVER BELOW ──────────────────────────────
 * Each function declares `timeoutSeconds` (functions/index.js). A client that gives up FIRST turns a
 * slow-but-succeeding operation into a reported failure — which for `setupRosterAuth` or
 * `resetMemberPassword` means telling an admin that a change did not happen while the server is
 * still making it happen. So the budget is the server's ceiling plus headroom, and it is chosen per
 * endpoint rather than shared:
 *
 *   requestPasswordReset  30s server → 35s      parseRosterPDF     120s server → 130s *
 *   resetMemberPassword   60s server → 65s      setupRosterAuth    120s server → 130s
 *   getSignInStats        60s server → 65s      getAccountSetupGaps 60s server → 65s
 *   getDocumentUrl        30s server →  8s †
 *
 *   * the roster upload keeps its own timer to this rule (`PARSE_ABORT_MS`, operations-roster-upload.js);
 *     it does not call this module.
 *   † the deliberate exception: a READ between a tap and a document opening, with the stored url to
 *     fall back on, so waiting long to improve on it is the wrong trade (document-url.js,
 *     `DOCUMENT_URL_TIMEOUT_MS`).
 *
 * That makes the bound long by UI standards, and that is the correct trade: it exists to end an
 * INFINITE wait, not to make a slow call feel fast.
 *
 * ── ⚠️ A TIMEOUT ON A STATE-CHANGING CALL DOES NOT MEAN IT DID NOT HAPPEN ────────────────────────
 * `AbortController` stops us WAITING; it does not stop the server WORKING. A `resetMemberPassword`
 * that times out may still reset the password a second later. So a caller must never turn this
 * error into "that failed" for a write — it has to say it could not confirm, and tell the reader how
 * to check. This is the same distinction `password-force.js` draws between `withTimeout` (safe for
 * reads and idempotent re-auth) and `settleOrTimeout` (required for a write), written down there
 * after the v18.96 review found the honest-reporting bug it prevents. Reads may say "failed" freely.
 *
 * ── THREE OUTCOMES, NOT TWO (v20.56) ────────────────────────────────────────────────────────────
 * A caller may now pass its OWN `signal` — before this, `{...options, signal: ctrl.signal}` silently
 * DROPPED it, so no caller could cancel a request at all and the "caller abort" case existed only in
 * theory. Now it exists, and it has to be told apart from our bound, because the two want opposite
 * copy on screen:
 *
 *   FETCH_TIMEOUT_CODE   our budget expired  → "may still have gone through — go and check"
 *   FETCH_ABORTED_CODE   the caller cancelled → say nothing, or "cancelled"; the user did this
 *   anything else        network / HTTP       → the request did not land
 *
 * The middle one is NOT proof the write did not happen either — aborting stops us listening, not the
 * server working — but it is the one case where the user already knows why, and a scary
 * "your form may have been saved" fired by their own navigation is noise that trains people to
 * ignore the message when it matters. When BOTH fire, the timeout wins: it is the outcome that asks
 * the reader to go and check, and over-checking is the safe direction.
 */

/** Thrown-error `code` when OUR bound fired, as opposed to a network error or an HTTP status. */
export const FETCH_TIMEOUT_CODE = 'myb/fetch-timeout';

/** Thrown-error `code` when the CALLER's own signal aborted the request. Never our bound. */
export const FETCH_ABORTED_CODE = 'myb/fetch-aborted';

/** Fallback budget for a caller that does not name one. Deliberately generous — see the header. */
export const DEFAULT_FETCH_TIMEOUT_MS = 65_000;

/** @returns {Error} the caller-cancelled error, tagged so `isFetchAborted` can spot it. */
function abortedError() {
    const e = new Error('Request cancelled');
    /** @type {{ code?: string }} */ (e).code = FETCH_ABORTED_CODE;
    return e;
}

/**
 * `fetch`, with a deadline — and, since v20.56, with the caller's own `signal` honoured.
 *
 * @param {string} url
 * @param {RequestInit} [options] `options.signal`, when supplied, can cancel the request — the
 *   body read included; the resulting error carries `FETCH_ABORTED_CODE`, never `FETCH_TIMEOUT_CODE`.
 * @param {number} [timeoutMs] budget in ms — pick it from the endpoint's own `timeoutSeconds`
 * @returns {Promise<Response>} whose body reads (`json`/`text`/…) are bounded by the SAME deadline
 * @throws {Error} `.code === FETCH_TIMEOUT_CODE` when our budget expired, `FETCH_ABORTED_CODE` when
 *   the caller cancelled; otherwise whatever fetch threw
 */
export async function fetchWithTimeout(url, options = {}, timeoutMs = DEFAULT_FETCH_TIMEOUT_MS) {
    const callerSignal = options.signal || null;

    // No AbortController (very old browser): still better to make the call than to refuse it. The
    // caller loses the bound, which is exactly where it was before this module existed.
    if (typeof AbortController !== 'function') return fetch(url, options);

    // Already cancelled before we started — never open the connection at all.
    if (callerSignal && callerSignal.aborted) throw abortedError();

    const ctrl = new AbortController();
    let timedOut = false;
    const onCallerAbort = () => { try { ctrl.abort(); } catch { /* noop */ } };
    if (callerSignal) callerSignal.addEventListener('abort', onCallerAbort);
    const timer = setTimeout(() => { timedOut = true; try { ctrl.abort(); } catch { /* noop */ } release(); }, timeoutMs);
    /** The request is over — read, failed or timed out: disarm the bound and stop listening. */
    function release() {
        clearTimeout(timer);
        if (callerSignal) callerSignal.removeEventListener('abort', onCallerAbort);
    }
    // Three-way, and the ORDER is the policy: when the caller cancelled AND our budget expired, the
    // timeout wins, because "go and check" is the safe direction to be wrong in. Ours did not fire,
    // so an abort that reached us came from the caller's signal. Anything else — a network failure,
    // a foreign abort we were never given — passes straight through.
    const classify = (/** @type {any} */ err) => timedOut ? timeoutError(timeoutMs)
        : (callerSignal && callerSignal.aborted) ? abortedError() : err;
    /** @type {Response} */
    let res;
    try {
        res = await fetch(url, { ...options, signal: ctrl.signal });
    } catch (err) {
        release();
        throw classify(err);
    }
    // ── THE BODY IS INSIDE THE DEADLINE TOO (review, Sep 2026) ──────────────────────────────────
    // `fetch` resolves on HEADERS, and the bound used to be cleared there — so a body that stalled
    // after them left `r.json()` waiting for ever, the exact infinite wait this module ends. The
    // timer stays armed until the body has been read (aborting the request aborts its body), and a
    // body cut off by it rejects with OUR timeout code, so callers' copy stays right.
    // …AND SO IS THE CALLER'S SIGNAL (Nov 2026). It was detached when the headers arrived, so a
    // cancel during the body was ignored: the read carried on and resolved, and a request its
    // caller had cancelled was reported as a success. It is now released with the timer.
    const reads = ['json', 'text', 'arrayBuffer', 'blob', 'formData'].filter(m => typeof (/** @type {any} */ (res))?.[m] === 'function');
    if (!reads.length) { release(); return res; }
    for (const m of reads) {
        const read = (/** @type {any} */ (res))[m].bind(res);
        (/** @type {any} */ (res))[m] = () => read().then(
            (/** @type {unknown} */ v) => { release(); return v; },
            (/** @type {unknown} */ err) => { release(); throw classify(err); });
    }
    return res;
}

/**
 * A file's bytes, bounded by how long it goes WITHOUT PROGRESS rather than by the whole download (the New link review,
 * 22 Nov 2026). `fetchWithTimeout`'s one deadline covers headers to last byte, which is right for a Cloud Function's small
 * answer and wrong for a 1.4 MB proposal sheet: below about 260 kbit/s the whole file could never arrive inside 45 seconds,
 * and "Try again" started again from nothing. Here the clock restarts every time data arrives, so a slow line that is still
 * delivering is never cut off, while one that has stopped is, after `stallMs` of silence — the infinite wait this module
 * exists to end, ended the same way: the same codes, so `isFetchTimeout` and `isFetchAborted` read it as they read the rest.
 * A response that is not ok is returned as `{ ok: false, status }` without its body. A platform with no streaming body
 * reads it whole, under the same clock started once.
 * @param {string} url @param {{ signal?: AbortSignal|null }} [options]
 * @param {number} [stallMs] how long without a byte before the read is given up
 * @returns {Promise<{ ok: true, status: number, bytes: Uint8Array } | { ok: false, status: number }>}
 */
export async function fetchBytesWhileArriving(url, { signal = null } = {}, stallMs = DEFAULT_FETCH_TIMEOUT_MS) {
    if (signal && signal.aborted) throw abortedError();
    const ctrl = new AbortController();
    let timedOut = false;
    /** @type {ReturnType<typeof setTimeout>|undefined} */ let timer;
    const arm = () => { clearTimeout(timer); timer = setTimeout(() => { timedOut = true; try { ctrl.abort(); } catch { /* noop */ } }, stallMs); };
    const onCallerAbort = () => { try { ctrl.abort(); } catch { /* noop */ } };
    if (signal) signal.addEventListener('abort', onCallerAbort);
    const classify = (/** @type {any} */ err) => timedOut ? timeoutError(stallMs) : (signal && signal.aborted) ? abortedError() : err;
    arm();
    try {
        const res = await fetch(url, { signal: ctrl.signal });
        if (!res.ok) { try { res.body?.cancel(); } catch { /* noop */ } return { ok: false, status: res.status }; }
        const reader = res.body && typeof res.body.getReader === 'function' ? res.body.getReader() : null;
        if (!reader) return { ok: true, status: res.status, bytes: new Uint8Array(await res.arrayBuffer()) };
        /** @type {Uint8Array[]} */ const parts = [];
        let size = 0;
        for (;;) {
            arm();   // THE CLOCK RESTARTS ON EVERY ARRIVAL
            const { done, value } = await reader.read();
            if (done) break;
            parts.push(value);
            size += value.byteLength;
        }
        const bytes = new Uint8Array(size);
        let at = 0;
        for (const part of parts) { bytes.set(part, at); at += part.byteLength; }
        return { ok: true, status: res.status, bytes };
    } catch (err) {
        throw classify(err);
    } finally {
        clearTimeout(timer);
        if (signal) signal.removeEventListener('abort', onCallerAbort);
    }
}

/** @param {number} timeoutMs @returns {Error} our bound's error, tagged so `isFetchTimeout` spots it. */
function timeoutError(timeoutMs) {
    const e = new Error(`Request timed out after ${Math.round(timeoutMs / 1000)}s`);
    /** @type {{ code?: string }} */ (e).code = FETCH_TIMEOUT_CODE;
    return e;
}

/** True when `err` is the bound firing rather than a network or HTTP failure. */
export function isFetchTimeout(/** @type {unknown} */ err) {
    return !!err && /** @type {import('./claim-retry.js').Caught} */ (err).code === FETCH_TIMEOUT_CODE;
}

/** True when `err` is the CALLER's own cancellation — never our bound. */
export function isFetchAborted(/** @type {unknown} */ err) {
    return !!err && /** @type {import('./claim-retry.js').Caught} */ (err).code === FETCH_ABORTED_CODE;
}

/**
 * The server's REFUSAL inside an error a Cloud Function caller threw, or null (whole-app review, Oct
 * 2026). The admin callers throw `Server responded <status>: <body>`, and the bodies are JSON with an
 * `error` sentence written for the admin ("No Firebase account for … — run Set up accounts first").
 * Operations' Reset turned every one of those into a bare "Retry" button that could never succeed,
 * with the sentence only in the console. A 4xx is an ANSWER — retrying cannot change it — so it is
 * returned with its reason; a 5xx, a network failure or a timeout is not a refusal and returns null.
 * @param {{ message?: string }|null|undefined} err
 * @returns {{ status: number, reason: string }|null}
 */
export function serverRefusal(err) {
    const m = /^Server responded (4\d\d): ([\s\S]*)$/.exec(String(err?.message ?? ''));
    if (!m) return null;
    let reason = m[2].trim();
    try { const parsed = JSON.parse(reason); if (parsed && typeof parsed.error === 'string') reason = parsed.error; } catch { /* not JSON — the body is the reason */ }
    return { status: Number(m[1]), reason: reason || `The server refused the request (${m[1]}).` };
}

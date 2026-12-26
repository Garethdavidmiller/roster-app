// @ts-check
/**
 * fetch-timeout.js — a bound on every call the app makes to a Cloud Function, and on the Identity Toolkit / Firestore
 * REST calls firebase-client.js makes itself.
 *
 * Owns: `fetchWithTimeout` and the rule for choosing a budget; `fetchBytesWhileArriving` (a download bounded by a
 * STALL, not a total — pdf-viewer.js); `serverError`, `serverAnswer` and `serverRefusal`, what an answering endpoint said. Does NOT own what a
 * caller SAYS when the bound fires — see the warning below.
 *
 * ── WHY ──
 * A stalled transport never rejects, so a bare `fetch()` leaves the UI stopped for ever ("Sending…"), and the member
 * cannot tell a slow network from a broken app. The deadline covers the body read too.
 *
 * ── CHOOSING A BUDGET: ABOVE THE SERVER'S OWN TIMEOUT, NEVER BELOW ──
 * Each function declares `timeoutSeconds` (functions/*.js). A client that gives up FIRST reports a slow success
 * as a failure — telling an admin a change did not happen while the server is still making it. So: the server's
 * ceiling plus headroom.
 *
 *   requestPasswordReset  30s server → 35s      parseRosterPDF     120s server → 130s *
 *   resetMemberPassword   60s server → 65s      setupRosterAuth    120s server → 130s
 *   getSignInStats        60s server → 65s      getAccountSetupGaps 60s server → 65s
 *   issueRecoveryCode     60s server → 65s      redeemRecoveryCode  60s server → 65s
 *   getDocumentUrl        30s server →  8s †    rotateDocumentLinks 300s server → 310s
 *
 *   * the roster upload keeps its own timer to this rule (`PARSE_ABORT_MS`, operations-roster-upload.js).
 *   † the deliberate exception: a READ between a tap and a document opening, with the stored url to fall back on
 *   (document-url.js, `DOCUMENT_URL_TIMEOUT_MS`).
 *
 * Long by UI standards, correctly: it ends an INFINITE wait, it does not make a slow call feel fast.
 *
 * ── ⚠️ A TIMEOUT ON A STATE-CHANGING CALL DOES NOT MEAN IT DID NOT HAPPEN ──
 * `AbortController` stops us WAITING, not the server WORKING. So for a write (`resetMemberPassword`) a caller must never
 * say "that failed": it says it could not confirm, and how to check (as `withTimeout` against `settleOrTimeout` in
 * own-password.js). Reads may say "failed" freely.
 *
 * ── THREE OUTCOMES, NOT TWO ──
 * A caller may pass its OWN `signal`, and its cancel wants the opposite copy from our bound:
 *
 *   FETCH_TIMEOUT_CODE   our budget expired  → "may still have gone through — go and check"
 *   FETCH_ABORTED_CODE   the caller cancelled → say nothing, or "cancelled"; the user did this
 *   anything else        network / HTTP       → an HTTP answer is the server's; a dropped line may still have landed
 *
 * When BOTH fire, the timeout wins: over-checking is the safe direction.
 */

/** Thrown-error `code` when OUR bound fired, as opposed to a network error or an HTTP status. */
export const FETCH_TIMEOUT_CODE = 'myb/fetch-timeout';

/** Thrown-error `code` when the CALLER's own signal aborted the request. Never our bound. */
export const FETCH_ABORTED_CODE = 'myb/fetch-aborted';

/** For a caller that names no budget. Deliberately generous. */
export const DEFAULT_FETCH_TIMEOUT_MS = 65_000;

/** @returns {Error} tagged `FETCH_ABORTED_CODE` */
function abortedError() {
    const e = new Error('Request cancelled');
    /** @type {{ code?: string }} */ (e).code = FETCH_ABORTED_CODE;
    return e;
}

/**
 * `fetch`, with a deadline — and with the caller's own `signal` honoured.
 * @param {string} url
 * @param {RequestInit} [options] `options.signal`, when supplied, can cancel the request, body read included
 * @param {number} [timeoutMs] budget in ms — pick it from the endpoint's own `timeoutSeconds`
 * @returns {Promise<Response>} whose body reads (`json`/`text`/…) are bounded by the SAME deadline
 * @throws {Error} `.code === FETCH_TIMEOUT_CODE` when our budget expired, `FETCH_ABORTED_CODE` when the caller
 *   cancelled; otherwise whatever fetch threw
 */
export async function fetchWithTimeout(url, options = {}, timeoutMs = DEFAULT_FETCH_TIMEOUT_MS) {
    const callerSignal = options.signal || null;

    // No AbortController (very old browser): an unbounded call is better than none.
    if (typeof AbortController !== 'function') return fetch(url, options);

    if (callerSignal && callerSignal.aborted) throw abortedError();

    const ctrl = new AbortController();
    let timedOut = false;
    const onCallerAbort = () => { try { ctrl.abort(); } catch { /* noop */ } };
    if (callerSignal) callerSignal.addEventListener('abort', onCallerAbort);
    const timer = setTimeout(() => { timedOut = true; try { ctrl.abort(); } catch { /* noop */ } release(); }, timeoutMs);
    /** The request is over: disarm the bound and stop listening. */
    function release() {
        clearTimeout(timer);
        if (callerSignal) callerSignal.removeEventListener('abort', onCallerAbort);
    }
    // The ORDER is the policy: when both fired, the timeout wins (header). Anything else passes straight through.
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
    // ── THE BODY IS INSIDE THE DEADLINE TOO, AND SO IS THE CALLER'S SIGNAL ──
    // `fetch` resolves on HEADERS, so a bound cleared there would let a stalled body hang `r.json()` for ever, and a
    // cancel during the body would be ignored. Both stay armed until the body is read, and a body cut off rejects
    // with the same codes.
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
 * A file's bytes, bounded by how long it goes WITHOUT PROGRESS rather than by the whole download: one deadline is
 * wrong for a large PDF, which a slow line could never finish in time. The clock restarts whenever data arrives, so
 * only a line that has stopped for `stallMs` is cut off — with the same codes as `fetchWithTimeout`. A response that
 * is not ok comes back without its body. With no streaming body it is read whole, under the one clock.
 * @param {string} url
 * @param {{ signal?: AbortSignal|null }} [options]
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

/** @param {number} timeoutMs @returns {Error} tagged so `isFetchTimeout` spots it */
function timeoutError(timeoutMs) {
    const e = new Error(`Request timed out after ${Math.round(timeoutMs / 1000)}s`);
    /** @type {{ code?: string }} */ (e).code = FETCH_TIMEOUT_CODE;
    return e;
}

/** True when `err` is the bound firing rather than a network or HTTP failure. */
export function isFetchTimeout(/** @type {unknown} */ err) {
    return !!err && /** @type {import('./claim-retry.js').Caught} */ (err).code === FETCH_TIMEOUT_CODE;
}

/**
 * The error a Cloud Function caller throws for an answer that was not a success, and `serverAnswer`, which reads it back.
 * ONE PAIR: with the words built in one file and matched in another, rewording either turned a server's answer into "check
 * your connection". An error with no answer in it (a timeout, no signal) reads as null.
 * @param {number} status @param {string} body @returns {Error}
 */
export const serverError = (status, body) => new Error(`Server responded ${status}: ${body}`);

/** @param {unknown} err @returns {{ status: number, body: string }|null} */
export function serverAnswer(err) {
    const m = /^Server responded (\d{3}): ([\s\S]*)$/.exec(String(/** @type {{ message?: unknown }|null|undefined} */ (err)?.message ?? ''));
    return m ? { status: Number(m[1]), body: m[2] } : null;
}

/**
 * The server's REFUSAL inside such an error, or null.
 * The bodies are JSON with an `error` sentence written for the admin, which must not become a bare "Retry" that can
 * never succeed. A 4xx is an ANSWER, returned with its reason; a 5xx, a network failure or a timeout is not a
 * refusal, and nor is a 408, which is the platform's own timeout and may come while the function still runs.
 * @param {{ message?: string }|null|undefined} err
 * @returns {{ status: number, reason: string }|null}
 */
export function serverRefusal(err) {
    const answer = serverAnswer(err);
    if (!answer || answer.status < 400 || answer.status > 499 || answer.status === 408) return null;
    let reason = answer.body.trim();
    try { const parsed = JSON.parse(reason); if (parsed && typeof parsed.error === 'string') reason = parsed.error; } catch { /* not JSON — the body is the reason */ }
    return { status: answer.status, reason: reason || `The server refused the request (${answer.status}).` };
}

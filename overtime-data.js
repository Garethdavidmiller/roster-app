// @ts-check
/**
 * overtime-data.js — every call the Overtime page makes to the server, and the corrected clock it
 * keeps from their answers.
 *
 * Owns: one wrapper per endpoint, the reviewer's week read, the auth header, the timeout budgets,
 *   and `correctedNow()`.
 * Does NOT own: what any of it MEANS — the words live in overtime-format.js, the rules on the
 * server. No DOM.
 *
 * ── WHY EVERY CALL GOES THROUGH HERE ────────────────────────────────────────────────────────────
 * Three things have to happen identically on every request and are easy to forget on the fourth
 * one: a fresh ID token, a timeout budget ABOVE the endpoint's own ceiling, and — for the two read
 * endpoints — feeding `serverNow` back into the clock. Scattering them across the coordinator is
 * how one call ends up unbounded, which is exactly the defect `fetch-timeout.js` was written for.
 *
 * ── THE TIMEOUT BUDGETS ARE ABOVE THE SERVER'S, NEVER BELOW ─────────────────────────────────────
 * Each endpoint declares `timeoutSeconds: 60`. A client that gives up first turns a slow-but-
 * succeeding write into a reported failure — and for a submission that means telling a member
 * their availability did not save while the server is saving it.
 */

import { fetchWithTimeout, isFetchTimeout, isFetchAborted } from './fetch-timeout.js';
import { auth, db, collection, doc, getDocs } from './firebase-client.js';
import { deriveHistory, isWithdrawn } from './overtime-format.js';
import { clockOffset } from './overtime-clock.js';
import { loadRosterForMembers } from './overtime-roster.js';
import { functionUrl } from './function-url.js';

/** 60s server ceiling + headroom. See the header: the bound ends an infinite wait, nothing more. */
const BUDGET_MS = 65_000;

/**
 * Server-minus-client offset, refreshed by every read. 0 until the first answer arrives.
 *
 * There is deliberately no `clockSynced()` beside it. One was written, on the reasoning that an
 * unsynced page must not claim server-grade certainty — but nothing can read it: the form only
 * exists after `getMyOvertimeState` has returned, and that return is what sets the offset. An
 * exported flag that is structurally always true is worse than none, because the next reader
 * believes it distinguishes something.
 */
let _offset = 0;

/** Corrected server time. Falls back to the device clock, which is better than nothing and known. */
export function correctedNow() {
    return Date.now() + _offset;
}

/**
 * A single POST to an Overtime endpoint.
 *
 * Errors are NORMALISED into one shape so callers branch on a code rather than on a status number
 * and a message; `timeout` in particular must never be flattened into `failed`, because the two
 * want opposite copy on screen (see fetch-timeout.js).
 *
 * @param {string} name endpoint name
 * @param {object} body
 * @param {{ signal?: AbortSignal }} [opts]
 * @returns {Promise<{ ok: true, data: any } | { ok: false, code: string, status?: number, data?: any }>}
 */
async function post(name, body, opts = {}) {
    const first = await postOnce(name, body, opts, false);
    // A STALE CLAIM HEALS ITSELF (whole-app review, Oct 2026). A member given the manager role holds a
    // token minted without it until its hourly refresh, so every call — and every Try again — was
    // refused for up to an hour. One retry on a FRESH token, as Firestore's withClaimRetry does; a
    // second refusal is a real answer.
    if (!first.ok && (first.status === 401 || first.status === 403) && !opts.signal?.aborted) {
        return postOnce(name, body, opts, true);
    }
    return first;
}

/**
 * One attempt of `post`, with the cached token or a forced-fresh one.
 * @param {string} name @param {object} body @param {{ signal?: AbortSignal }} opts @param {boolean} fresh
 * @returns {Promise<{ ok: true, data: any } | { ok: false, code: string, status?: number, data?: any }>}
 */
async function postOnce(name, body, opts, fresh) {
    let token;
    try {
        const user = auth.currentUser;
        if (!user) return { ok: false, code: 'no-session' };
        token = await user.getIdToken(fresh);
    } catch (err) {
        // NO SIGNAL IS NOT AN EXPIRED SIGN-IN (overtime-core-3, Nov 2026). A lapsed hourly token
        // that cannot be refreshed for want of a network was `no-session`, worded "Reload the page
        // and sign in again" — and a reload on a phone throws away the answers not yet submitted.
        // The SDK draws the line itself: a refresh that cannot reach the network (its own timeout
        // included) fails `auth/network-request-failed`, and it treats any OTHER failure as a token
        // that is no longer valid. So `offline` is that one code: nothing was sent, try again.
        const code = /** @type {{ code?: string }|null|undefined} */ (err)?.code === 'auth/network-request-failed' ? 'offline' : 'no-session';
        return { ok: false, code };
    }

    const tSend = Date.now();
    let res;
    try {
        res = await fetchWithTimeout(functionUrl(name), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
            body: JSON.stringify(body || {}),
            signal: opts.signal,
        }, BUDGET_MS);
    } catch (err) {
        // The three-way distinction the copy depends on. A caller-cancelled request is the only one
        // that may be reported as nothing at all; a timeout must never be called a failure.
        if (isFetchTimeout(err))  return { ok: false, code: 'timeout' };
        if (isFetchAborted(err))  return { ok: false, code: 'cancelled' };
        return { ok: false, code: 'network' };
    }
    const tReceive = Date.now();

    let data = null;
    try { data = await res.json(); } catch (err) {
        // fetchWithTimeout bounds the BODY as well as the headers, so a slow body lands here —
        // and must read as the timeout it is, not as a success with no data (every caller then
        // dereferences `r.data` and throws, leaving "Saving…" up with Submit disabled).
        if (isFetchTimeout(err)) return { ok: false, code: 'timeout' };
        if (isFetchAborted(err)) return { ok: false, code: 'cancelled' };
        /* otherwise a body-less error is still an error */
    }
    // Every endpoint answers a success with a JSON body; a 200 without one was cut off in transit.
    if (res.ok && (data === null || typeof data !== 'object')) return { ok: false, code: 'network' };

    if (typeof data?.serverNow === 'number') _offset = clockOffset(data.serverNow, tSend, tReceive);

    if (res.ok) return { ok: true, data };
    return {
        ok: false,
        status: res.status,
        // The server's own machine code where it sent one, so the UI can distinguish a conflict
        // from a closed window from a validation refusal without parsing prose.
        code: (data && data.error) || `http-${res.status}`,
        data,
    };
}

/**
 * A week's phase, as the server works it out from the deadlines (`phaseFor`, functions/overtime-core.js).
 * @typedef {'INITIAL_OPEN'|'FINAL_OPEN'|'CLOSED'} OvertimePhase
 */

/**
 * The member's own saved answers for a week, as `publicHead` (functions/overtime-core.js) sends them.
 * Instants are epoch ms, 0 when the stored one was missing. The form also writes one after a save
 * (overtime-form.js), from the save's answer, so the fields that answer may not carry are optional.
 * @typedef {{ currentRevision: number, days: Record<string, import('./overtime-format.js').OvertimeDay>,
 *             firstAcceptedAt?: number, updatedAt?: number, lastMutationId?: string|null, schemaVersion?: number }} MySubmission
 */

/**
 * One of the member's own weeks as `getMyOvertimeState` sends it (functions/overtime.js): the stored
 * milestones, the phase the server decided, and the member's own saved answers or null. Instants are epoch
 * ms. `phase` is written here too, when a resync sees it move (overtime-app.js).
 * @typedef {{
 *   weekEnding: string, weekStart: string, initialDeadlineAt: number, finalDeadlineAt: number,
 *   draftRosterDate?: string, finalRosterDate?: string, retentionUntil?: number, policyVersion?: number,
 *   audience?: string, openedAt: number|null, phase: OvertimePhase,
 *   participant?: { grade?: string, rosterOrder?: number },
 *   submission: MySubmission|null,
 * }} MyWindow
 */

/** When the member's own state was last read successfully, in server time; null until then. */
let _myStateReadAt = /** @type {number|null} */ (null);

/**
 * When the state on screen was read — what lets a page left hidden across a deadline tell that it
 * crossed one (`shouldResyncClock`). The SERVER's instant, because that is when it decided phases.
 * @returns {number|null}
 */
export function myStateReadAt() { return _myStateReadAt; }

/**
 * The member's own windows, their submissions, and the authoritative clock.
 * @param {{ signal?: AbortSignal, keepReadAt?: boolean }} [opts]  `keepReadAt` for a read whose answer
 *   does NOT replace the state on screen — a submit's reconcile adopts only the submission, so moving
 *   `myStateReadAt` there hid a deadline the screen's phases never crossed (48-hour review).
 * @returns {Promise<{ ok: true, data: { serverNow: number, windows?: MyWindow[] } }
 *                 | { ok: false, code: string, status?: number, data?: any }>}
 */
export async function getMyOvertimeState(opts) {
    const r = await post('getMyOvertimeState', {}, opts);
    if (r.ok && !opts?.keepReadAt) _myStateReadAt = typeof r.data?.serverNow === 'number' ? r.data.serverNow : correctedNow();
    return r;
}

/**
 * The reviewer's planning horizon and retained history.
 * @param {{ signal?: AbortSignal }} [opts]
 */
export function getOvertimeManagerOverview(opts) {
    return post('getOvertimeManagerOverview', {}, opts);
}

/**
 * Preview (`dryRun: true`) or create a weekly window. Reviewer only.
 * The same server code runs either way — the preview is not a separate prediction.
 * @param {string} weekEnding
 * @param {{ dryRun?: boolean, signal?: AbortSignal }} [opts]
 */
export function createOvertimeWindow(weekEnding, { dryRun = false, signal } = {}) {
    return post('createOvertimeWindow', { weekEnding, dryRun }, { signal });
}

/**
 * Stop expecting an answer from one person for one week — or put them back. Reviewer only.
 *
 * The week's population is frozen at creation, which is what makes a response rate mean anything —
 * and it is also why somebody who LEAVES stays in every open week as a permanent non-responder.
 * This is the narrow exception: they stop being expected. Nothing is deleted, and the page says
 * who was withdrawn and by whom, because an exclusion nobody can see is worse than the problem.
 * @param {string} weekEnding
 * @param {string} memberName
 * @param {boolean} withdrawn
 * @param {{ signal?: AbortSignal }} [opts]
 */
export function withdrawOvertimeParticipant(weekEnding, memberName, withdrawn, { signal } = {}) {
    return post('withdrawOvertimeParticipant', { weekEnding, memberName, withdrawn }, { signal });
}

/**
 * Submit or amend availability.
 *
 * `clientMutationId` is generated HERE rather than by the caller, so no call site can forget it —
 * it is what lets a timed-out submission be reconciled afterwards. All of a member's devices share
 * one Firebase uid, so the uid alone cannot tell this phone's lost request from another tab's.
 *
 * @returns the normalised result, plus the `mutationId` that was sent, which the caller must keep
 *   in order to recognise its own write if the response never arrives.
 * @param {string} weekEnding
 * @param {Record<string, any>} days
 * @param {number} ifRevision
 * @param {{ signal?: AbortSignal }} [opts]
 */
export async function submitOvertimeAvailability(weekEnding, days, ifRevision, { signal } = {}) {
    const clientMutationId = newMutationId();
    const r = await post('submitOvertimeAvailability',
        { weekEnding, days, ifRevision, clientMutationId }, { signal });
    return { ...r, mutationId: clientMutationId };
}

/**
 * A random correlation id in the server's accepted alphabet (`[A-Za-z0-9_-]{8,64}`).
 *
 * The `Math.random` fallback matters: without it, a browser with no `crypto.getRandomValues` left
 * the buffer all zeroes, so EVERY submission from that device carried the same id — which still
 * passes the server's format check and quietly breaks the one thing the id exists for. A device
 * reconciling a timeout would match against its own previous request and report "your earlier
 * submission did save" about the wrong one.
 */
function newMutationId() {
    const bytes = new Uint8Array(16);
    const c = /** @type {any} */ (globalThis).crypto;
    if (c && typeof c.getRandomValues === 'function') c.getRandomValues(bytes);
    else for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
    return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
}


// ── The reviewer's direct Firestore read ─────────────────────────────────────────────────────────

/** The Overtime collection root. Server-owned, so it is not in firebase-client's COLLECTIONS map. */
const WINDOWS = 'overtimeWindows';

/**
 * Read everything the reviewer's workspace needs for one week — DIRECTLY from Firestore.
 *
 * The one place this feature reads Firestore from the client. Ordinary members cannot: their path
 * is `getMyOvertimeState`, which resolves participation server-side. Reviewers can, because the
 * rules give `admin`/`manager` read across the tree, and this is the surface that benefits.
 *
 * Revisions are read for every submission rather than lazily, because the late/changed markers are
 * wanted INLINE in the by-day view — a marker that only appears after a drill-down is a marker
 * nobody sees. At a full roster that is one small subcollection read per responder, in parallel.
 *
 * ── AND THE ROSTER, WHICH IS THE POINT OF READING ANY OF IT ─────────────────────────────────────
 *
 * v20.87, external audit. The workspace showed "Available after 15:00" and not what that person is
 * actually rostered to work — so the app knew an operational fact and dropped it at the exact
 * moment somebody had to act on one. It matters most in the case the feature was built for: a
 * member who answered "Rest day · available all day" and has since BEEN given overtime is no use
 * for sickness cover, and nothing on the reviewer's screen said so.
 *
 * The roster is read for the FROZEN PARTICIPANTS, not for everyone: that is who the workspace
 * lists, and asking for anybody else would widen the query for rows nobody draws. It is a separate
 * await from the pair above because it needs their names first.
 *
 * @param {string} weekEnding
 * @param {{ initialDeadlineAt: number }} milestones
 * @param {string[]} [dates] the window's seven dates; omit to skip the roster read entirely
 * @returns {Promise<{ ok: boolean, participants: any[], submissions: Map<string, any>,
 *   roster: Record<string, Record<string, any>> }>}
 */
export async function loadWeekDetail(weekEnding, milestones, dates) {
    try {
        const windowRef = doc(db, WINDOWS, weekEnding);
        const [pSnap, sSnap] = await Promise.all([
            getDocs(collection(windowRef, 'participants')),
            getDocs(collection(windowRef, 'submissions')),
        ]);
        // A CACHE-SERVED READ IS A FAILED LOAD (whole-app review, Nov 2026). With the persistent
        // cache on, an unreachable server does not throw — the cache answers, as of whenever it last
        // heard, and that was painted under a fresh "Availability as at <now>". A clerk rings people
        // from this screen: Retry beats yesterday's answers presented as today's.
        if (pSnap?.metadata?.fromCache || sSnap?.metadata?.fromCache) throw new Error('served from the offline cache');

        /** @type {any[]} */
        const participants = [];
        // `createdAt` is carried through as epoch ms because the WORKSPACE reads it: everyone frozen
        // at creation shares one commit timestamp, so a later one identifies somebody the nightly
        // top-up added afterwards — which is the only way a reviewer can tell a growing denominator
        // from somebody who stopped answering.
        pSnap.forEach((/** @type {import('firebase/firestore').QueryDocumentSnapshot} */ d) => participants.push({
            memberName: d.id, ...d.data(), createdAt: toMillis(d.data().createdAt),
            // Likewise for the withdrawal stamp: the workspace prints when somebody stopped being
            // expected, and an absent field simply reads as 0 — which `isWithdrawn` never consults,
            // because the boolean is the fact and the timestamp is only the caption.
            withdrawnAt: toMillis(d.data().withdrawnAt),
        }));
        participants.sort((a, b) => (a.rosterOrder ?? 0) - (b.rosterOrder ?? 0)
            || String(a.memberName).localeCompare(String(b.memberName)));
        // When the form OPENED: everyone frozen at creation shares its commit stamp, so the earliest
        // is the window's own. A week created after its initial deadline has no one late against it.
        const stamps = participants.map(p => p.createdAt).filter(t => t > 0);
        const openedAt = stamps.length ? Math.min(...stamps) : 0;

        /** @type {any[]} */
        const heads = [];
        // `updatedAt` likewise: the row states how old a declaration is, and a Firestore Timestamp
        // cannot be compared against the corrected clock without this.
        sSnap.forEach((/** @type {import('firebase/firestore').QueryDocumentSnapshot} */ d) => heads.push({
            memberName: d.id, ...d.data(), updatedAt: toMillis(d.data().updatedAt),
        }));

        const withHistory = await Promise.all(heads.map(async (h) => {
            // ── A SINGLE-REVISION HEAD NEEDS NO REVISION READ ──────────────────────────
            //
            // The revisions exist to answer "did this change since the initial deadline?" — and a
            // head at revision 1 cannot have: its one revision IS the head, by construction. The
            // server writes revision 1 with `days` = the head's days and `acceptedAt` =
            // `firstAcceptedAt`, so synthesising it here is exact, not approximate — every field
            // `deriveHistory` reads (initialRevision, lateInitial, changedSinceInitial,
            // dayChangedAt) comes out identical to what the subcollection would have said.
            //
            // Most members submit once, so this removes most of the per-member reads the workspace
            // was paying — the cost that was flagged as "before full launch". It is deliberately
            // NOT a stored summary (the design record refuses those: a stored derivation is a
            // second answer free to disagree with the history it summarises) — nothing is written,
            // the same pure function runs, only the fetch of what we already hold is skipped.
            //
            // Guarded on a positive `firstAcceptedAt`: a head missing it (corrupt, or mid-write) is
            // not a shape worth reasoning about from here, so it takes the real read below.
            const first = toMillis(h.firstAcceptedAt);
            if ((h.currentRevision ?? 0) === 1 && first > 0) {
                return { ...h, history: deriveHistory(
                    [{ revision: 1, days: h.days, acceptedAt: first }],
                    h.days, milestones.initialDeadlineAt, openedAt) };
            }

            /** @type {any[]} */
            const revisions = [];
            /** @type {import('firebase/firestore').QuerySnapshot|null} */
            let rSnap = null;
            try {
                rSnap = await getDocs(collection(doc(windowRef, 'submissions', h.memberName), 'revisions'));
            } catch (_) {
                // A missing revision history is not a missing SUBMISSION. The head still shows what
                // they said; only the "changed since initial" marker is unavailable, so it is simply
                // omitted rather than guessed at.
            }
            // …BUT A CACHE-SERVED HISTORY IS A FAILED LOAD, like the two lists above (overtime-core-5,
            // Nov 2026). The connection can drop between the lists and these reads, and the cache
            // then answers with nothing or with an OLDER history — beside a head the server just
            // sent. That is not an absent marker but a wrong one, painted under a fresh "as at".
            if (rSnap?.metadata?.fromCache) throw new Error('revision history served from the offline cache');
            rSnap?.forEach((/** @type {import('firebase/firestore').QueryDocumentSnapshot} */ d) => {
                const r = d.data();
                revisions.push({ ...r, acceptedAt: toMillis(r.acceptedAt) });
            });
            return { ...h, history: deriveHistory(revisions, h.days, milestones.initialDeadlineAt, openedAt) };
        }));

        // A FAILED roster read is not a failed week. The availability is the record; the roster is
        // context on top of it, and blanking the workspace because the overrides query fell over
        // would take away the thing the reviewer came for in order to withhold the thing they did
        // not have yesterday. The roster then comes back empty, and each row's badge, finding no
        // day for its member, says "Roster unavailable" instead (`rosterBadge`).
        const rosterRead = dates?.length
            // Withdrawn participants are excluded from the roster read as well as from the views:
            // nothing draws their duty, and asking for it would widen a bounded query for rows that
            // are never rendered.
            ? await loadRosterForMembers(
                participants.filter(p => !isWithdrawn(p)).map(p => p.memberName), dates)
            : { knowledge: 'error', byMember: {} };

        return {
            ok: true,
            participants,
            submissions: new Map(withHistory.map(h => [h.memberName, h])),
            roster: rosterRead.byMember,
        };
    } catch (_) {
        return { ok: false, participants: [], submissions: new Map(), roster: {} };
    }
}

/** Firestore Timestamp | number | Date → epoch ms. */
/** @param {any} v */
function toMillis(v) {
    if (v == null) return 0;
    if (typeof v === 'number') return v;
    if (typeof v.toMillis === 'function') return v.toMillis();
    if (v instanceof Date) return v.getTime();
    return 0;
}

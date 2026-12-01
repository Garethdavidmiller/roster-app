// @ts-check
/**
 * overtime-data.js — every call the Overtime page makes to the server, and the corrected clock it keeps from
 * their answers.
 *
 * Owns one wrapper per endpoint, the reviewer's week read, the auth header, the timeout budgets and
 * `correctedNow()`. Does NOT own what any of it MEANS — the words live in overtime-format.js, the rules on
 * the server. No DOM.
 *
 * ── WHY EVERY CALL GOES THROUGH HERE ────────────────────────────────────────────────────────────
 * Three things must happen identically on every request and are easy to forget on the fourth: a fresh ID
 * token, a timeout budget ABOVE the endpoint's ceiling, and — for the two reads — feeding `serverNow` back
 * into the clock. Scattered, one call ends up unbounded, the defect `fetch-timeout.js` exists for.
 *
 * ── THE TIMEOUT BUDGETS ARE ABOVE THE SERVER'S, NEVER BELOW ─────────────────────────────────────
 * Each endpoint declares `timeoutSeconds: 60`. A client that gives up first turns a slow-but-succeeding write
 * into a reported failure — telling a member their availability did not save while the server is saving it.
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
 * Server-minus-client offset, refreshed by every read; 0 until the first answer. Deliberately no
 * `clockSynced()`: the form exists only after `getMyOvertimeState` has returned and set the offset, so the
 * flag would be structurally always true — worse than none, because the next reader believes it distinguishes
 * something.
 */
let _offset = 0;

/** Corrected server time. Falls back to the device clock, which is better than nothing and known. */
export function correctedNow() {
    return Date.now() + _offset;
}

/**
 * A single POST to an Overtime endpoint. Errors are NORMALISED into one shape so callers branch on a code;
 * `timeout` must never be flattened into `failed`, because the two want opposite copy (fetch-timeout.js).
 * @param {string} name endpoint name
 * @param {object} body
 * @param {{ signal?: AbortSignal }} [opts]
 * @returns {Promise<{ ok: true, data: any } | { ok: false, code: string, status?: number, data?: any }>}
 */
async function post(name, body, opts = {}) {
    const first = await postOnce(name, body, opts, false);
    // A STALE CLAIM HEALS ITSELF: a member newly given the manager role holds a token minted without it until
    // its hourly refresh, so every call was refused for up to an hour. One retry on a FRESH token, as
    // Firestore's withClaimRetry does; a second refusal is a real answer.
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
        // NO SIGNAL IS NOT AN EXPIRED SIGN-IN. A lapsed token that cannot refresh for want of a network was
        // `no-session` ("Reload the page and sign in again") — and a reload on a phone throws away
        // unsubmitted answers. The SDK draws the line: a refresh that cannot reach the network (its own
        // timeout included) fails `auth/network-request-failed`, any OTHER failure means the token is no
        // longer valid. So `offline` is that one code: nothing was sent, try again.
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
        // fetchWithTimeout bounds the BODY as well as the headers, so a slow body lands here and must read as
        // a timeout, not a success with no data (every caller dereferences `r.data`, leaving "Saving…" up
        // with Submit disabled).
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
 * (overtime-form.js), so the fields that answer may not carry are optional.
 * @typedef {{ currentRevision: number, days: Record<string, import('./overtime-format.js').OvertimeDay>,
 *             firstAcceptedAt?: number, updatedAt?: number, lastMutationId?: string|null, schemaVersion?: number }} MySubmission
 */

/**
 * One of the member's own weeks as `getMyOvertimeState` sends it (functions/overtime.js): the stored
 * milestones, the server's phase, and the member's own answers or null. Instants are epoch ms. `phase` is
 * also written when a resync sees it move (overtime-app.js).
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
 * When the state on screen was read — how a page left hidden across a deadline knows it crossed one
 * (`shouldResyncClock`). The SERVER's instant, because that is when it decided phases.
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
 * Preview (`dryRun: true`) or create a weekly window. Reviewer only. The same server code runs either way —
 * the preview is not a separate prediction.
 * @param {string} weekEnding
 * @param {{ dryRun?: boolean, signal?: AbortSignal }} [opts]
 */
export function createOvertimeWindow(weekEnding, { dryRun = false, signal } = {}) {
    return post('createOvertimeWindow', { weekEnding, dryRun }, { signal });
}

/**
 * Stop expecting an answer from one person for one week — or put them back. Reviewer only. The population is
 * frozen at creation (which makes a response rate mean anything), so a LEAVER would stay in every open week
 * as a permanent non-responder; this is the narrow exception. Nothing is deleted, and the page says who was
 * withdrawn and by whom — an exclusion nobody can see is worse than the problem.
 * @param {string} weekEnding
 * @param {string} memberName
 * @param {boolean} withdrawn
 * @param {{ signal?: AbortSignal }} [opts]
 */
export function withdrawOvertimeParticipant(weekEnding, memberName, withdrawn, { signal } = {}) {
    return post('withdrawOvertimeParticipant', { weekEnding, memberName, withdrawn }, { signal });
}

/**
 * Submit or amend availability. `clientMutationId` is generated HERE, so no call site can forget it — it is
 * what lets a timed-out submission be reconciled. All of a member's devices share one uid, so the uid cannot
 * tell this phone's lost request from another tab's.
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
 * A random correlation id in the server's alphabet (`[A-Za-z0-9_-]{8,64}`). The `Math.random` fallback
 * matters: without `crypto.getRandomValues` the buffer stayed all zeroes, so every submission carried the
 * same id — passing the format check while a timeout reconcile matched the wrong request and reported "your
 * earlier submission did save".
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
 * Read everything the reviewer's workspace needs for one week — DIRECTLY from Firestore, the one place this
 * feature does. Members cannot (their path is `getMyOvertimeState`, resolved server-side); the rules give
 * `admin`/`manager` read across the tree.
 *
 * Revisions are read for every submission, not lazily: the late/changed markers are wanted INLINE in the
 * by-day view, and a marker behind a drill-down is one nobody sees. One small parallel read per responder.
 *
 * ── AND THE ROSTER, WHICH IS THE POINT OF READING ANY OF IT ─────────────────────────────────────
 *
 * "Available after 15:00" without what that person is rostered to work drops an operational fact at the
 * moment somebody must act on it — most of all for a member who answered "Rest day · available all day" and
 * has since BEEN given overtime. The roster is read for the FROZEN PARTICIPANTS only (whom the workspace
 * lists), as a separate await because it needs their names first.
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
        // A CACHE-SERVED READ IS A FAILED LOAD: with the persistent cache an unreachable server does not
        // throw — the cache answers as of whenever it last heard, painted under a fresh "Availability as at
        // <now>". A clerk rings people from this screen: Retry beats yesterday's answers presented as
        // today's.
        if (pSnap?.metadata?.fromCache || sSnap?.metadata?.fromCache) throw new Error('served from the offline cache');

        /** @type {any[]} */
        const participants = [];
        // `createdAt` is carried as epoch ms because the WORKSPACE reads it: everyone frozen at creation
        // shares one commit timestamp, so a later one marks somebody the nightly top-up added — how a
        // reviewer tells a growing denominator from somebody who stopped answering.
        pSnap.forEach((/** @type {import('firebase/firestore').QueryDocumentSnapshot} */ d) => participants.push({
            memberName: d.id, ...d.data(), createdAt: toMillis(d.data().createdAt),
            // Likewise the withdrawal stamp, printed as when somebody stopped being expected; absent it reads
            // 0, which `isWithdrawn` never consults — the boolean is the fact, the timestamp only the
            // caption.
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
            // A head at revision 1 cannot have changed since the initial deadline: the server writes revision
            // 1 with `days` = the head's days and `acceptedAt` = `firstAcceptedAt`, so synthesising it is
            // exact — every field `deriveHistory` reads comes out identical. Most members submit once, so
            // this saves most per-member reads. It is NOT a stored summary (a stored derivation is a second
            // answer free to disagree with its history): nothing is written, the same pure function runs,
            // only a redundant fetch is skipped.
            //
            // Guarded on a positive `firstAcceptedAt`: a head missing it (corrupt or mid-write) takes the
            // real read below.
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
                // A missing revision history is not a missing SUBMISSION: the head still shows what they
                // said; only the "changed since initial" marker is omitted rather than guessed.
            }
            // …BUT A CACHE-SERVED HISTORY IS A FAILED LOAD, like the lists above: the connection can drop
            // between reads, and the cache then answers with nothing or an OLDER history beside a fresh head
            // — not an absent marker but a wrong one.
            if (rSnap?.metadata?.fromCache) throw new Error('revision history served from the offline cache');
            rSnap?.forEach((/** @type {import('firebase/firestore').QueryDocumentSnapshot} */ d) => {
                const r = d.data();
                revisions.push({ ...r, acceptedAt: toMillis(r.acceptedAt) });
            });
            return { ...h, history: deriveHistory(revisions, h.days, milestones.initialDeadlineAt, openedAt) };
        }));

        // A FAILED roster read is not a failed week. The availability is the record and the roster context;
        // blanking the workspace for it would take away what the reviewer came for. The roster comes back
        // empty, and each row's badge says "Roster unavailable" (`rosterBadge`).
        const rosterRead = dates?.length
            // Withdrawn participants are excluded from the roster read as from the views: nothing draws their
            // duty, and asking would widen a bounded query.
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

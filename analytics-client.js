// @ts-check
/**
 * analytics-client.js — the Firestore I/O for the CLIENT ERROR LOG (`clientErrors`) and the anonymous USAGE and SPEED
 * counters (`analytics/*`): the queries, the merged counter writes, and the best-effort prunes that keep both
 * bounded.
 * Does NOT own any decision: ordering and retention are `client-errors.js`; bucketing, windows and summaries are
 * `usage-stats.js` and `perf-stats.js`; who counts as a new account is `usage-reporter.js`.
 *
 * ── THREE PROPERTIES EVERY FUNCTION HERE KEEPS ──
 * - NO IDENTITY IN A COUNTER. Every `analytics/*` write is an integer increment under a key built from
 *   non-identifying dimensions. A member name may appear in an ERROR record (whose device failed) and nowhere else in
 *   this file.
 * - TELEMETRY NEVER AFFECTS THE APP. Every writer is fire-and-forget with its rejection swallowed, and no prune can
 *   reject the read it rides on.
 * - A PRUNE TAKES ITS CUT-OFF FROM THE SERVER'S CLOCK, NEVER THIS DEVICE'S: it deletes shared data, and one fast
 *   device clock would delete the whole live window (doc-retention.js refuses the same). `trustedNow` is when this
 *   session's ID token was issued — a LOWER bound on the server's now, so it can only delete less; no trusted time,
 *   no prune. What a card SHOWS may read this device's clock: a wrong figure is visible, a wrong deletion is not.
 *
 * A factory because `firebase-client.js` re-exports these, so importing `db` back would be a cycle; with every handle
 * INJECTED it also loads in Node. Tests: `analytics-client.test.mjs`.
 */

import { ERROR_CAPS, orderClientErrors, expiredResolvedIds, capUnresolvedErrors, CLIENT_ERROR_RETENTION_MS } from './client-errors.js';
import { monthKey, prevMonthKey, sumDailyWindow, orderPageCounts, staleDailyKeys, storedCount } from './usage-stats.js';
import { londonNow } from './date-format.js';
import { perfSampleKey, summarisePerf, createPerfBatcher } from './perf-stats.js';

/**
 * A READ THE OFFLINE CACHE ANSWERED IS A FAILED LOAD — for every read the Operations cards paint (these three, and
 * three in firebase-client.js). Offline, the cache answers from this device's copy, empty included, and a card would
 * show that as current ("✓ No errors recorded"). Thrown as `unavailable`, the SDK's own offline code, so the card's
 * "Couldn't load … Try again" takes over and withClaimRetry re-throws it untouched. Call it before any prune, so no
 * delete is decided on the cache's copy.
 * @template T @param {T} snap @returns {T}
 */
export function refuseCachedRead(snap) {
    if (/** @type {{ metadata?: { fromCache?: boolean } }|null|undefined} */ (snap)?.metadata?.fromCache) throw Object.assign(new Error('Read was served from the offline cache'), { code: 'unavailable' });
    return snap;
}

/**
 * @param {{
 *   db: any,
 *   collections: { clientErrors: string, analytics: string },
 *   fs: { doc: Function, getDoc: Function, getDocs: Function, setDoc: Function, addDoc: Function, deleteDoc: Function,
 *         updateDoc: Function, collection: Function, query: Function, where: Function, limit: Function,
 *         serverTimestamp: Function, increment: Function, deleteField: Function, FieldPath: any },
 *   writeWithClaimRetry: <T>(fn: () => Promise<T>) => Promise<T>,
 *   appVersion: string,
 *   trustedNow?: () => Promise<number|null>,
 * }} deps — `trustedNow`: the server's time in ms (header); absent or null, nothing is pruned.
 */
export function buildAnalyticsClient({ db, collections, fs, writeWithClaimRetry, appVersion, trustedNow }) {
    const { doc, getDoc, getDocs, setDoc, addDoc, deleteDoc, updateDoc, collection, query, where, limit,
        serverTimestamp, increment, deleteField, FieldPath } = fs;

    /** The prunes' clock: `trustedNow`, or null — never a rejection, never this device's time. @returns {Promise<number|null>} */
    const pruneClock = () => Promise.resolve().then(() => (trustedNow ? trustedNow() : null))
        .then(t => (typeof t === 'number' && Number.isFinite(t) ? t : null), () => null);


    /**
     * Write an uncaught error — fire-and-forget, never throws.
     * @param {{ memberName: string, page: string, message: string, stack: string, appVersion: string, userAgent: string, context?: string }} data
     */
    function logClientError({ memberName, page, message, stack, appVersion, userAgent, context }) {
        addDoc(collection(db, collections.clientErrors), {
            memberName, page, message, stack, appVersion, userAgent,
            // Optional: left out, not written empty, when the reporter could not say.
            ...(typeof context === 'string' && context ? { context: context.slice(0, ERROR_CAPS.context) } : {}),
            timestamp: serverTimestamp(),
            resolved:  false,
        }).catch(() => {/* swallow — never throw from an error reporter */});
    }

    /**
     * The error log's records (admin-only).
     *
     * Unresolved errors get their OWN equality query, so a pile of resolved records cannot hide them. Every query
     * here is single-field (auto-indexed), which is why none has an `orderBy`: that would need a composite index. So
     * past its cap a list is an arbitrary set, and the card must SAY so: each query asks for `CAP + 1`, and
     * `truncated` / `resolvedTruncated` are set only when the extra row comes back.
     *
     * The prune does not ride on the resolved window: it asks for expired records itself, by `resolvedAt` alone.
     * @returns {Promise<{ errors: Array<{id: string, memberName: string, page: string, message: string, stack: string, appVersion: string, userAgent: string, context?: string, timestamp: import('firebase/firestore').Timestamp, resolved: boolean, resolvedAt?: import('firebase/firestore').Timestamp}>, truncated: boolean, resolvedTruncated: boolean }>}
     */
    async function getClientErrors() {
        const now = Date.now();   // what the card SHOWS — the prune below never reads it
        const UNRESOLVED_CAP = 100;
        const RESOLVED_CAP   = 200;
        const PRUNE_BATCH    = 200;   // per read; the next read takes the rest
        const serverNowP = pruneClock();
        const [unresolvedSnap, resolvedSnap, expiredSnap, serverNow] = await Promise.all([
            getDocs(query(collection(db, collections.clientErrors), where('resolved', '==', false), limit(UNRESOLVED_CAP + 1))),
            getDocs(query(collection(db, collections.clientErrors), where('resolved', '==', true),  limit(RESOLVED_CAP + 1))),
            // The prune's own read — not asked at all without a server time. Caught (a cached answer too): a prune
            // must never take the Error Log down, and it then falls back to the resolved list below.
            serverNowP.then(t => (t === null ? null : getDocs(query(collection(db, collections.clientErrors),
                where('resolvedAt', '<', new Date(t - CLIENT_ERROR_RETENTION_MS)), limit(PRUNE_BATCH))).then(refuseCachedRead)))
                .catch(() => null),
            serverNowP,
        ]);
        for (const snap of [unresolvedSnap, resolvedSnap]) refuseCachedRead(snap);   // before the prune below
        const { shown: unresolvedDocs, truncated } = capUnresolvedErrors(unresolvedSnap.docs, UNRESOLVED_CAP);
        const { shown: resolvedDocs, truncated: resolvedTruncated } = capUnresolvedErrors(resolvedSnap.docs, RESOLVED_CAP);
        /** @param {import('firebase/firestore').QueryDocumentSnapshot} d */ const toRecord = d => ({ id: d.id, ...d.data() });
        const unresolved = unresolvedDocs.map(toRecord);
        const resolved   = resolvedDocs.map(toRecord);
        const expired    = (expiredSnap?.docs ?? []).map(toRecord);

        // Best-effort prune, by the server's clock or not at all: what the expiry read found, plus any in the window
        // above should that read have failed.
        if (serverNow !== null) {
            for (const id of new Set(expiredResolvedIds([...expired, ...resolved], serverNow))) {
                deleteDoc(doc(db, collections.clientErrors, id)).catch(() => {/* best-effort cleanup */});
            }
        }
        return { errors: orderClientErrors(unresolved, resolved, now), truncated, resolvedTruncated };
    }

    /**
     * Mark an error resolved. `resolvedAt` is stamped so retention runs from resolution, not occurrence.
     * @param {string} id
     */
    async function resolveClientError(id) {
        // writeWithClaimRetry: an admin whose ID token predates their claim self-heals instead of meeting a dead
        // button.
        await writeWithClaimRetry(() => setDoc(doc(db, collections.clientErrors, id), { resolved: true, resolvedAt: serverTimestamp() }, { merge: true }));
    }

    // ── Anonymous usage analytics ──
    // Integer counters only: page views in analytics/pv_<YYYY-MM>, active accounts in analytics/activeAccounts.
    // Uniqueness is decided on the client (usage-reporter.js). Why first-party: DECISIONS.md → usage analytics.

    /** @param {string} pageId - stable page id ('calendar', 'admin', 'paycalc', …) */
    function recordPageView(pageId) {
        const m = monthKey(londonNow());
        setDoc(
            doc(db, collections.analytics, `pv_${m}`),
            { month: m, counts: { [pageId]: increment(1) } },
            { merge: true },
        ).catch(() => {/* best-effort analytics */});
    }

    /**
     * Increment the active-account counters: pass the bucket key for each that should tick (usage-reporter.js
     * decides). `fromDay` is the day a rolling count is MOVING from (`rollingMove`): it takes a -1 in the same merge,
     * because two writes could fail halfway.
     * @param {{ month?: string|null, day?: string|null, fromDay?: string|null }} buckets
     * @returns {Promise<boolean>} `false` only when the rules REFUSED the write (`notRefused`)
     */
    function recordActiveAccount({ month = null, day = null, fromDay = null } = {}) {
        /** @type {Record<string, any>} */
        const data = {};
        if (month) data.months = { [month]: increment(1) };
        if (day) {
            data.daily = { [day]: increment(1) };
            if (fromDay && fromDay !== day) data.daily[fromDay] = increment(-1);
        }
        if (!month && !day) return Promise.resolve(true);
        return notRefused(setDoc(doc(db, collections.analytics, 'activeAccounts'), data, { merge: true }));
    }

    /**
     * Did the rules REFUSE this deduped counter write? usage-reporter.js takes its "already counted" flags back only
     * on a refusal, or a load whose session had lapsed is counted nowhere all month. Every other outcome keeps the
     * flag: offline the write is QUEUED and lands later, so waiting for success would queue a second +1. Never
     * rejects.
     * @param {Promise<unknown>} write @returns {Promise<boolean>}
     */
    function notRefused(write) {
        return write.then(() => true, (e) => /** @type {{ code?: string }|null|undefined} */ (e)?.code !== 'permission-denied');
    }

    /**
     * Count one page-load timing in `analytics/perf_<YYYY-MM>`, `{ month, samples: { <key>: int } }`. The key holds
     * only non-identifying dimensions, the duration as a BUCKET. The maths is perf-stats.js.
     * @param {{ page: string, metric: string, bucket: string, mode: string, device: string, flush?: boolean }} sample — `flush` sends it at once
     */
    function recordPerfSample({ page, metric, bucket, mode, device, flush = false }) {
        if (!bucket) return;
        _perfBatch.add(monthKey(londonNow()), perfSampleKey({ version: appVersion, page, metric, bucket, mode, device }));
        // Taken as the page goes: the batcher's own `pagehide` drain has already run, so send it now.
        if (flush) _perfBatch.flush();
    }
    // ONE merged write per open, 1s after its first sample and then at idle, behind the roster's own reads. Keep it
    // SHORT: the pagehide drain is only an async setDoc, and a real unload tears down the write queue with the page,
    // so waiting samples are LOST — a longer delay biases the figures toward long sessions.
    const _perfBatch = createPerfBatcher((m, counts) => setDoc(doc(db, collections.analytics, `perf_${m}`),
        { month: m, samples: Object.fromEntries(Object.entries(counts).map(([k, n]) => [k, increment(n)])) },
        { merge: true }).catch(() => {/* best-effort analytics */}),
    (flush) => { setTimeout(() => (typeof requestIdleCallback === 'function' ? requestIdleCallback(flush, { timeout: 1000 }) : flush()), 1000); });
    try { addEventListener('pagehide', _perfBatch.flush); document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') _perfBatch.flush(); }); } catch { /* no DOM */ }

    /**
     * This month's and last month's timings for the "App speed" card (admin-only): `login` (sign-in to usable), `fcp`
     * (a page first appearing), `pages` (its CODE finishing, 'domReady') and `ready` (its own content on screen).
     * @returns {Promise<{ thisMonth: PerfWindow, lastMonth: PerfWindow }>}
     * @typedef {{ month: string, login: ReturnType<typeof summarisePerf>, fcp: ReturnType<typeof summarisePerf>, pages: ReturnType<typeof summarisePerf>, ready: ReturnType<typeof summarisePerf>, samples: Record<string, number> }} PerfWindow
     */
    async function getPerfStats() {
        const now = londonNow();
        const m = monthKey(now);
        const pm = prevMonthKey(now);
        const [thisSnap, lastSnap] = await Promise.all([
            getDoc(doc(db, collections.analytics, `perf_${m}`)),
            getDoc(doc(db, collections.analytics, `perf_${pm}`)),
        ]);
        for (const snap of [thisSnap, lastSnap]) refuseCachedRead(snap);
        /** @param {import('firebase/firestore').DocumentSnapshot} snap @param {string} month @returns {PerfWindow} */
        const windowFor = (snap, month) => {
            const samples = (snap.exists() ? /** @type {import('firebase/firestore').DocumentData} */ (snap.data()) : {}).samples || {};
            return {
                month,
                login: summarisePerf(samples, { metric: 'loginTotal' }),
                fcp:   summarisePerf(samples, { metric: 'fcp' }),
                pages: summarisePerf(samples, { metric: 'domReady' }),
                // Only pages that mark 'ready' appear here (perf-reporter.markPageReady), so its `total` is
                // legitimately smaller.
                ready: summarisePerf(samples, { metric: 'ready' }),
                // The RAW map, so the card can break one page down (`summarisePerfBy`) without this layer choosing
                // it.
                samples,
            };
        };
        return { thisMonth: windowFor(thisSnap, m), lastMonth: windowFor(lastSnap, pm) };
    }

    /**
     * The "Usage" card's figures (admin-only). Also prunes daily buckets past retention, fire-and-forget.
     * @returns {Promise<{ month: string, prevMonth: string, pageCounts: Array<{page: string, count: number}>, prevPageCounts: Array<{page: string, count: number}>, accountsThisMonth: number, accountsLast30: number, monthsHistory: Record<string, number> }>}
     */
    async function getUsageStats() {
        const now = londonNow();   // what the card SHOWS — the prune below never reads it
        const m = monthKey(now);
        const pm = prevMonthKey(now);
        const [pvSnap, pvPrevSnap, aaSnap, serverNow] = await Promise.all([
            getDoc(doc(db, collections.analytics, `pv_${m}`)),
            getDoc(doc(db, collections.analytics, `pv_${pm}`)),
            getDoc(doc(db, collections.analytics, 'activeAccounts')),
            pruneClock(),
        ]);
        const pruneAt = serverNow === null ? null : new Date(serverNow);   // no server time, no prune (the header)
        // Refused before the prune below, so it never works from the cache's copy.
        for (const snap of [pvSnap, pvPrevSnap, aaSnap]) refuseCachedRead(snap);
        const pv = pvSnap.exists() ? /** @type {import('firebase/firestore').DocumentData} */ (pvSnap.data()) : { counts: {} };
        const pvPrev = pvPrevSnap.exists() ? /** @type {import('firebase/firestore').DocumentData} */ (pvPrevSnap.data()) : { counts: {} };
        const aa = aaSnap.exists() ? /** @type {import('firebase/firestore').DocumentData} */ (aaSnap.data()) : { months: {}, daily: {} };
        const daily = aa.daily || {};

        // FieldPath, never a dotted `daily.<key>`: "2026-06-25" is an INVALID dotted segment, so updateDoc would
        // throw SYNCHRONOUSLY, past the `.catch`, and take the whole Usage card down.
        try {
            const stale = pruneAt ? staleDailyKeys(daily, pruneAt) : [];
            if (stale.length) {
                const ref = doc(db, collections.analytics, 'activeAccounts');
                stale.forEach(k => {
                    updateDoc(ref, new FieldPath('daily', k), deleteField()).catch(() => {/* best-effort */});
                });
            }
        } catch (_e) { /* prune is best-effort — never let it break the usage read */ }

        return {
            month: m,
            prevMonth: pm,
            pageCounts: orderPageCounts(pv.counts || {}),
            prevPageCounts: orderPageCounts(pvPrev.counts || {}),
            accountsThisMonth: storedCount((aa.months || {})[m]),
            accountsLast30: sumDailyWindow(daily, now),
            monthsHistory: aa.months || {},
        };
    }

    return { logClientError, getClientErrors, resolveClientError, recordPageView, recordActiveAccount,
        recordPerfSample, getPerfStats, getUsageStats };
}

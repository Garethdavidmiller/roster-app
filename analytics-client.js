// @ts-check
/**
 * analytics-client.js — the admin's two read-outs of the app itself, and the writers that feed them: the
 * CLIENT ERROR LOG (`logClientError` / `getClientErrors` / `resolveClientError`) and the anonymous USAGE and
 * SPEED counters (`recordPageView`, `recordActiveAccount`, `recordOriginUse`, `recordPerfSample`,
 * `getPerfStats`, `getUsageStats`).
 *
 * Owns: the Firestore I/O around `clientErrors` and `analytics/*` — the queries, the merged counter writes,
 * and the best-effort prunes that keep both bounded.
 * Does NOT own: any decision. Ordering and retention are `client-errors.js`; bucketing, windows and summaries
 * are `usage-stats.js` and `perf-stats.js`; who counts as a new account is `usage-reporter.js`.
 *
 * ── THREE PROPERTIES EVERY FUNCTION HERE KEEPS ─────────────────────────────────────────────────
 *
 *   NO IDENTITY IN A COUNTER. Every `analytics/*` write is an integer increment under a key built from
 *   non-identifying dimensions. A member name may appear in an ERROR record (the admin needs to know whose
 *   device failed) and nowhere else in this file.
 *   TELEMETRY NEVER AFFECTS THE APP. Every writer is fire-and-forget with its rejection swallowed, and every
 *   prune is wrapped so it cannot reject the read it rides on — also why the prunes use `FieldPath`: a dotted
 *   `daily.<date>` path throws SYNCHRONOUSLY, past any `.catch`, and would take the whole Usage card down.
 *   A PRUNE TAKES ITS CUT-OFF FROM THE SERVER'S CLOCK, NEVER THIS DEVICE'S. The three prunes (resolved Error
 *   Log records past 90 days; the active-account and address buckets past 35) delete shared data, and a fast
 *   device clock once deleted the whole live usage window (doc-retention.js refuses the same; the Link
 *   Designer bin's purge was disarmed for it). `trustedNow` is when this session's ID token was issued, by
 *   the token service's clock — a LOWER bound on the server's now, so a cut-off from it can only delete less;
 *   no trusted time, no prune. What a card SHOWS still reads this device's clock: a wrong figure on screen is
 *   visible and costs nothing, a wrong deletion is neither.
 *
 * WHY A FACTORY: as `documents-client.js` — `firebase-client.js` re-exports these, so importing `db` back
 * would be a cycle, and with every Firebase handle INJECTED this file loads in Node
 * (`analytics-client.test.mjs` runs it against a fake Firestore).
 */

import { orderClientErrors, expiredResolvedIds, capUnresolvedErrors, CLIENT_ERROR_RETENTION_MS } from './client-errors.js';
import { monthKey, prevMonthKey, sumDailyWindow, orderPageCounts, staleDailyKeys, originKey, summariseOrigins, staleOriginKeys } from './usage-stats.js';
import { perfSampleKey, summarisePerf, createPerfBatcher } from './perf-stats.js';

/**
 * A READ THE OFFLINE CACHE ANSWERED IS A FAILED LOAD — for every read the Operations cards paint: these three, and the three in firebase-client.js. Once offline, the persistent
 * cache answers from this device's copy, empty included, and the cards showed it as current ("0/51", "✓ No
 * errors recorded", "✓ No outstanding requests" beside a member locked out). Thrown as `unavailable`, the
 * SDK's own code for an offline read, so each card's "Couldn't load … Try again" path takes over and
 * withClaimRetry (which retries only `permission-denied`) re-throws it untouched. Thrown before any prune, so
 * no delete is decided on the cache's copy. Online `fromCache` is false and nothing changes.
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
 * }} deps — `trustedNow`: the server's time in ms as far as it can be proved (the header's third
 *   property); absent, or answering null, and nothing is pruned.
 */
export function buildAnalyticsClient({ db, collections, fs, writeWithClaimRetry, appVersion, trustedNow }) {
    const { doc, getDoc, getDocs, setDoc, addDoc, deleteDoc, updateDoc, collection, query, where, limit,
        serverTimestamp, increment, deleteField, FieldPath } = fs;

    /** The prunes' clock: `trustedNow`, or null — never a rejection, never this device's time. @returns {Promise<number|null>} */
    const pruneClock = () => Promise.resolve().then(() => (trustedNow ? trustedNow() : null))
        .then(t => (typeof t === 'number' && Number.isFinite(t) ? t : null), () => null);

    // ---- Client Error Reporting ----

    /**
     * Write a client-side uncaught error to Firestore.
     * Called by error-reporter.js — fire-and-forget, never throws.
     * @param {{ memberName: string, page: string, message: string, stack: string, appVersion: string, userAgent: string, context?: string }} data
     */
    function logClientError({ memberName, page, message, stack, appVersion, userAgent, context }) {
        addDoc(collection(db, collections.clientErrors), {
            memberName, page, message, stack, appVersion, userAgent,
            // Optional (v28.79): left out, not written empty, when the reporter could not say.
            ...(typeof context === 'string' && context ? { context: context.slice(0, 120) } : {}),
            timestamp: serverTimestamp(),
            resolved:  false,
        }).catch(() => {/* swallow — never throw from an error reporter */});
    }

    /**
     * Fetch client error records for the admin error log (admin-only).
     *
     * Unresolved errors get their OWN equality query, prioritised ahead of resolved ones, so a pile of
     * resolved records cannot hide them. Resolved records come from a bounded query, for display context.
     * Both are single-field equality filters (auto-indexed) — no composite index. Ordering and retention are
     * pure logic in client-errors.js (unit-tested); this is only the I/O.
     *
     * The unresolved query has NO `orderBy` (that needs the composite index this design avoids), so past
     * `UNRESOLVED_CAP` the shown set is an arbitrary 100. That is above the documented volume (< 100
     * unresolved), but this is the admin's "see problems" surface, so an overflow must be surfaced, never
     * silently swallowed (the no-silent-caps rule): we query `CAP + 1` and set `truncated` only when the
     * extra row comes back — exactly 100 is NOT truncated.
     *
     * THE RESOLVED READ HAS THE SAME CAP, AND SAYS SO: unordered, past 200 the "recently resolved" rows are
     * 30 of an arbitrary 200 — `resolvedTruncated` tells the card. The prune does not ride on that window: it
     * asks for expired records itself, by `resolvedAt` alone (a single-field range, auto-indexed).
     * @returns {Promise<{ errors: Array<{id: string, memberName: string, page: string, message: string, stack: string, appVersion: string, userAgent: string, context?: string, timestamp: import('firebase/firestore').Timestamp, resolved: boolean, resolvedAt?: import('firebase/firestore').Timestamp}>, truncated: boolean, resolvedTruncated: boolean }>}
     */
    async function getClientErrors() {
        const now = Date.now();   // what the card SHOWS — the prune below never reads it
        const UNRESOLVED_CAP = 100;
        const RESOLVED_CAP   = 200;
        const PRUNE_BATCH    = 200;   // per read; the next read takes the rest
        const serverNowP = pruneClock();
        // Fetch ONE more than the display cap: if the 101st exists we KNOW there are more than
        // 100 (truncated), whereas a plain limit(100) can't tell "exactly 100" from "100+".
        const [unresolvedSnap, resolvedSnap, expiredSnap, serverNow] = await Promise.all([
            getDocs(query(collection(db, collections.clientErrors), where('resolved', '==', false), limit(UNRESOLVED_CAP + 1))),
            getDocs(query(collection(db, collections.clientErrors), where('resolved', '==', true),  limit(RESOLVED_CAP + 1))),
            // The prune's own read, cut off by the server's clock (the header) — and not asked at all
            // without it. Caught: a prune must never take the Error Log down with it — and a cached
            // answer is caught the same way, so the prune falls back to the resolved list below.
            serverNowP.then(t => (t === null ? null : getDocs(query(collection(db, collections.clientErrors),
                where('resolvedAt', '<', new Date(t - CLIENT_ERROR_RETENTION_MS)), limit(PRUNE_BATCH))).then(refuseCachedRead)))
                .catch(() => null),
            serverNowP,
        ]);
        for (const snap of [unresolvedSnap, resolvedSnap]) refuseCachedRead(snap);   // before the prune below
        // Pure truncation split (client-errors.capUnresolvedErrors, unit-tested — it caps any list):
        // show at most the cap; `truncated` only when the (cap+1)th row came back, i.e. > cap exist.
        const { shown: unresolvedDocs, truncated } = capUnresolvedErrors(unresolvedSnap.docs, UNRESOLVED_CAP);
        const { shown: resolvedDocs, truncated: resolvedTruncated } = capUnresolvedErrors(resolvedSnap.docs, RESOLVED_CAP);
        /** @param {import('firebase/firestore').QueryDocumentSnapshot} d */ const toRecord = d => ({ id: d.id, ...d.data() });
        const unresolved = unresolvedDocs.map(toRecord);
        const resolved   = resolvedDocs.map(toRecord);
        const expired    = (expiredSnap?.docs ?? []).map(toRecord);

        // Best-effort prune of resolved records past the retention window (from resolvedAt): what the
        // expiry read found, plus any in the window above should that read have failed. By the
        // server's clock, or not at all (the header).
        if (serverNow !== null) {
            for (const id of new Set(expiredResolvedIds([...expired, ...resolved], serverNow))) {
                deleteDoc(doc(db, collections.clientErrors, id)).catch(() => {/* best-effort cleanup */});
            }
        }
        return { errors: orderClientErrors(unresolved, resolved, now), truncated, resolvedTruncated };
    }

    /**
     * Mark a client error record as resolved, stamping the resolution time so retention is measured from
     * resolution, not occurrence.
     * @param {string} id - Firestore document ID
     */
    async function resolveClientError(id) {
        // clientErrors is admin-only. Wrap in writeWithClaimRetry so a just-re-provisioned admin whose
        // ID token hasn't refreshed self-heals (force-refresh + retry once) instead of a dead Resolve
        // button — parity with every other admin write path.
        await writeWithClaimRetry(() => setDoc(doc(db, collections.clientErrors, id), { resolved: true, resolvedAt: serverTimestamp() }, { merge: true }));
    }

    // ── Anonymous usage analytics ──────────────────────────────────────────────────
    // Aggregate integer counters only — no member identity is ever stored. Page popularity: one doc per month
    // (analytics/pv_<YYYY-MM>); active-account counts: analytics/activeAccounts. Uniqueness is deduped on the
    // client (usage-reporter.js), so these writes only ever carry "+1". Fire-and-forget; the maths is
    // usage-stats.js. Why first-party: DECISIONS.md → usage analytics.

    /**
     * Increment the anonymous page-view counter for the current month.
     * @param {string} pageId - stable page id ('calendar', 'admin', 'paycalc', …)
     */
    function recordPageView(pageId) {
        const m = monthKey(new Date());
        setDoc(
            doc(db, collections.analytics, `pv_${m}`),
            { month: m, counts: { [pageId]: increment(1) } },
            { merge: true },
        ).catch(() => {/* best-effort analytics */});
    }

    /**
     * Increment the anonymous active-account counters. The caller (usage-reporter.js) has already decided,
     * from client-side dedup, whether this account is new this month and/or has a rolling-window count to
     * place today — pass the bucket key for each that should tick. `fromDay` is the day that count is MOVING
     * from (`rollingMove`): it takes a -1 in the same write. A merge with two increments can never fail
     * halfway, which two writes could.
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
     * A DEDUPED counter write's answer to its caller: did the rules REFUSE it? usage-reporter.js sets its
     * "already counted" flags as it writes, and takes them back only on a refusal — a load whose Firebase
     * session had lapsed was otherwise counted nowhere for the rest of the month, its flags saying it had
     * been. Every other outcome keeps the flag: offline the write is QUEUED and lands later, so waiting for
     * success would let the next load queue a second +1. Never rejects (telemetry never affects the app).
     * @param {Promise<unknown>} write @returns {Promise<boolean>}
     */
    function notRefused(write) {
        return write.then(() => true, (e) => /** @type {{ code?: string }|null|undefined} */ (e)?.code !== 'permission-denied');
    }

    /**
     * Increment the anonymous per-ADDRESS counters — `analytics/origins` = `{ daily: {…} }`, keyed
     * `YYYY-MM-DD|<origin>` and `YYYY-MM-DD|<origin>|pwa`: how far through the move off the Pages mirror we
     * are. No identity: deduped client-side in usage-reporter.js, so the server only sees "+1".
     *
     * A SEPARATE DOC from `activeAccounts`, deliberately. That doc's rule pins it to
     * `hasOnly(['months','daily'])`, and Firestore evaluates the RESULTING document — an extra key there
     * would deny every later write, existing counters included, until the rules deploy caught up (hosting and
     * rules deploy in parallel with no ordering guarantee). Here a rules lag costs only the new metric.
     *
     * The two counters are gated INDEPENDENTLY by the caller: `countVisit` false with `installed` true is an
     * account whose visit is already on today now opening the installed app, and counting the visit again
     * would break the "unique accounts" guarantee. Each counter MOVES: `fromDay` / `fromPwaDay` takes a -1 in
     * the same write — see `recordActiveAccount`.
     * @param {{ day: string, origin: string, installed?: boolean, countVisit?: boolean, fromDay?: string|null, fromPwaDay?: string|null }} o
     * @returns {Promise<boolean>} `false` only when the rules REFUSED the write (`notRefused`)
     */
    function recordOriginUse({ day, origin, installed = false, countVisit = true, fromDay = null, fromPwaDay = null }) {
        if (!day || !origin) return Promise.resolve(true);
        /** @type {Record<string, any>} */
        const daily = {};
        if (countVisit) {
            daily[originKey(day, origin)] = increment(1);
            if (fromDay && fromDay !== day) daily[originKey(fromDay, origin)] = increment(-1);
        }
        if (installed) {
            daily[originKey(day, origin, true)] = increment(1);
            if (fromPwaDay && fromPwaDay !== day) daily[originKey(fromPwaDay, origin, true)] = increment(-1);
        }
        if (!Object.keys(daily).length) return Promise.resolve(true);
        return notRefused(setDoc(doc(db, collections.analytics, 'origins'), { daily }, { merge: true }));
    }

    /**
     * Increment an anonymous page-load latency counter (Project 0): one doc per month,
     * `analytics/perf_<YYYY-MM>`, `{ month, samples: { <key>: int } }`. The key bundles only non-identifying
     * dimensions (app version, page, metric, duration BUCKET, PWA mode, connection class). The maths is
     * perf-stats.js. Fire-and-forget.
     * @param {{ page: string, metric: string, bucket: string, mode: string, conn: string }} sample
     */
    function recordPerfSample({ page, metric, bucket, mode, conn }) {
        if (!bucket) return;
        _perfBatch.add(monthKey(new Date()), perfSampleKey({ version: appVersion, page, metric, bucket, mode, conn }));
    }
    // ONE merged write per open, 1s after its first sample and then at idle — behind the roster's own reads
    // (createPerfBatcher). SHORT on purpose: the pagehide/hidden drain below is only an async setDoc, and on
    // a real unload (a same-tab navigation — the common "open, glance, tap elsewhere") the IndexedDB write
    // queue is torn down with the page, so waiting samples are LOST. A longer delay biased the figures toward
    // long sessions. A backgrounded PWA resumes the write.
    const _perfBatch = createPerfBatcher((m, counts) => setDoc(doc(db, collections.analytics, `perf_${m}`),
        { month: m, samples: Object.fromEntries(Object.entries(counts).map(([k, n]) => [k, increment(n)])) },
        { merge: true }).catch(() => {/* best-effort analytics */}),
    (flush) => { setTimeout(() => (typeof requestIdleCallback === 'function' ? requestIdleCallback(flush, { timeout: 1000 }) : flush()), 1000); });
    try { addEventListener('pagehide', _perfBatch.flush); document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') _perfBatch.flush(); }); } catch { /* no DOM */ }

    /**
     * Read latency for the Operations "App speed" card (admin-only), for THIS month and LAST month (the
     * comparison window). Each carries quick/ok/slow summaries for FOUR metrics: `login` (sign-in to usable),
     * `fcp` (a page first appearing), `pages` (the page's CODE finishing — 'domReady') and `ready` (the
     * page's own content on screen). Computed by perf-stats. No identity is involved.
     * @returns {Promise<{ thisMonth: PerfWindow, lastMonth: PerfWindow }>}
     * @typedef {{ month: string, login: ReturnType<typeof summarisePerf>, fcp: ReturnType<typeof summarisePerf>, pages: ReturnType<typeof summarisePerf>, ready: ReturnType<typeof summarisePerf>, samples: Record<string, number> }} PerfWindow
     */
    async function getPerfStats() {
        const now = new Date();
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
                // 'ready' — the page's content actually on screen (perf-reporter.markPageReady, v20.80).
                // A different population from the three above: only pages that mark it appear here, so
                // its `total` is legitimately smaller and the card says so rather than hiding the bar.
                ready: summarisePerf(samples, { metric: 'ready' }),
                // The RAW map, so the card can break the busiest page down by version / install mode
                // (`summarisePerfBy`) without the data layer deciding which page the admin is asking about. A
                // few hundred small counters, already in memory.
                samples,
            };
        };
        return { thisMonth: windowFor(thisSnap, m), lastMonth: windowFor(lastSnap, pm) };
    }

    /**
     * Read the usage figures for the Operations "Usage" card (admin-only). Also prunes daily buckets outside
     * the retention window, fire-and-forget, so the rolling doc stays bounded.
     * @returns {Promise<{ month: string, prevMonth: string, pageCounts: Array<{page: string, count: number}>, prevPageCounts: Array<{page: string, count: number}>, accountsThisMonth: number, accountsLast30: number, monthsHistory: Record<string, number>, origins: Array<{origin: string, accounts: number, installed: number}>|null }>}
     */
    async function getUsageStats() {
        const now = new Date();   // what the card SHOWS — the prunes below never read it
        const m = monthKey(now);
        const pm = prevMonthKey(now);
        const [pvSnap, pvPrevSnap, aaSnap, orgSnap, serverNow] = await Promise.all([
            getDoc(doc(db, collections.analytics, `pv_${m}`)),
            getDoc(doc(db, collections.analytics, `pv_${pm}`)),
            getDoc(doc(db, collections.analytics, 'activeAccounts')),
            // An ABSENT document is the empty picture: `getDoc` RESOLVES for one, with `exists()` false, and
            // `originDaily` below reads that as no rows. A read that FAILED is not "none": it is `origins: null`,
            // which the card draws as its own "Couldn't load" — never "No opens recorded yet", the answer the
            // server never gave, on the section that is the evidence for retiring an address (Operations audit,
            // 16 Dec 2026). The rest of the card still loads: its figures came back. A REFUSAL still rejects,
            // so `withClaimRetry` sees it and renews the claim, as for the three reads beside it.
            getDoc(doc(db, collections.analytics, 'origins')).catch((/** @type {{ code?: string }|null} */ e) => {
                if (e?.code === 'permission-denied') throw e;
                console.warn('[usage] the addresses read failed:', e?.code ?? e);
                return null;
            }),
            pruneClock(),
        ]);
        const pruneAt = serverNow === null ? null : new Date(serverNow);   // no server time, no prune (the header)
        // Origins too: a CACHED copy is not an absent document but an offline device, whose every figure
        // here is as old as that copy — so it fails the card rather than reading "No opens recorded yet".
        // Before the prunes below, so neither works from the cache's copy.
        for (const snap of [pvSnap, pvPrevSnap, aaSnap, orgSnap]) refuseCachedRead(snap);   // a failed origins read is null: passed through
        const pv = pvSnap.exists() ? /** @type {import('firebase/firestore').DocumentData} */ (pvSnap.data()) : { counts: {} };
        const pvPrev = pvPrevSnap.exists() ? /** @type {import('firebase/firestore').DocumentData} */ (pvPrevSnap.data()) : { counts: {} };
        const aa = aaSnap.exists() ? /** @type {import('firebase/firestore').DocumentData} */ (aaSnap.data()) : { months: {}, daily: {} };
        const daily = aa.daily || {};

        // Best-effort prune of daily buckets past the retention window, in try/catch, with FieldPath (literal
        // segments) — NOT a `daily.<key>` dotted string: "2026-06-25" is an INVALID dotted path segment, so
        // updateDoc would throw SYNCHRONOUSLY, bypass the `.catch`, and break the whole Usage card.
        try {
            const stale = pruneAt ? staleDailyKeys(daily, pruneAt) : [];
            if (stale.length) {
                const ref = doc(db, collections.analytics, 'activeAccounts');
                stale.forEach(k => {
                    updateDoc(ref, new FieldPath('daily', k), deleteField()).catch(() => {/* best-effort */});
                });
            }
        } catch (_e) { /* prune is best-effort — never let it break the usage read */ }

        // Same prune for the per-address counters, on the same terms (FieldPath, never a dotted string —
        // an origin key contains hyphens AND a `|`, so a dotted path would throw synchronously).
        const originDaily = (orgSnap?.exists() ? /** @type {import('firebase/firestore').DocumentData} */ (orgSnap.data()).daily : null) || {};
        try {
            const staleO = pruneAt ? staleOriginKeys(originDaily, pruneAt) : [];
            if (staleO.length) {
                const ref = doc(db, collections.analytics, 'origins');
                staleO.forEach(k => {
                    updateDoc(ref, new FieldPath('daily', k), deleteField()).catch(() => {/* best-effort */});
                });
            }
        } catch (_e) { /* prune is best-effort */ }

        return {
            month: m,
            prevMonth: pm,
            pageCounts: orderPageCounts(pv.counts || {}),
            prevPageCounts: orderPageCounts(pvPrev.counts || {}),
            accountsThisMonth: Number((aa.months || {})[m]) || 0,
            accountsLast30: sumDailyWindow(daily, now),
            monthsHistory: aa.months || {},
            origins: orgSnap ? summariseOrigins(originDaily, now) : null,   // null: the read failed (above)
        };
    }

    return { logClientError, getClientErrors, resolveClientError, recordPageView, recordActiveAccount,
        recordOriginUse, recordPerfSample, getPerfStats, getUsageStats };
}

// @ts-check
/**
 * usage-reporter.js — records anonymous usage to Firestore: page popularity and active-account counts. It decides
 * WHEN to write; firebase-client.js does the I/O. Fire-and-forget: never throws, never blocks rendering.
 *
 * Active accounts are DISTINCT accounts per calendar month and over a rolling 30 days. Uniqueness is deduped HERE
 * (localStorage flags keyed by member name, which never leave the device), so the server only ever receives "+1" and
 * never learns WHO was active, only how many.
 *
 * Call once per page where initErrorReporter() is called, once the Firebase Auth session is being established, so the
 * writes satisfy the analytics rule (`isKnownIdentity`).
 *
 * WHAT THE FIGURES MEAN. They are the card's "Devices in use": one person on two devices, or on an iPhone's
 * Home Screen app and Safari, counts twice. It is the TREND, with a monthly history. The exact count of people is the
 * server's (`getSignInStats`), shown above it; neither replaces the other.
 *
 * ── ONLY THE MEMBER SIGNED IN COUNTS; WHOSE LOADS DO NOT IS `leftOutOfCounts` (usage-stats.js) ──
 * The identity is the SESSION's, never the Calendar's selection, which says whose roster is on screen, not who is
 * looking at it. A load with nobody signed in records the page view and no account.
 *
 * ── A RELEASE RELOAD IS NOT A VISIT ──
 * An update reload (sw-register.js) is not somebody opening a page, so such a load records nothing here.
 * `loadFollowedRelease` is shared with App Speed because the marker can be consumed only once.
 */

import { londonNow } from './date-format.js';
import { recordPageView, recordActiveAccount } from './firebase-client.js';
import { lsGet, lsSet, lsDel } from './ls.js';
import { monthKey, shouldCountMonth, rollingMove, leftOutOfCounts } from './usage-stats.js';
import { loadFollowedRelease } from './perf-reporter.js';

/**
 * Record a page view and, when a member is signed in, count them toward the active-account metric.
 * @param {string} page - stable page id: 'calendar' | 'admin' | 'paycalc' | …
 * @param {string|null} [signedIn] - the member SIGNED IN on this device, or null. One `leftOutOfCounts`
 *   records NOTHING, so the figures reflect real staff.
 */
export function recordUsage(page, signedIn = null) {
    if (leftOutOfCounts(signedIn, page)) return;
    if (loadFollowedRelease()) return;

    try { recordPageView(page); } catch (_e) { /* best-effort */ }

    if (!signedIn) return;
    try {
        const now = londonNow();
        // Dedup keys, keyed by member name; they never leave the device. Not paycalc-namespaced: they hold no
        // financial data. Shared by every page on purpose: a member who reads the calendar and then opens Settings is
        // one account, counted once.
        const monthStoreKey = `myb_usage_m_${signedIn}`;
        const rollStoreKey   = `myb_usage_d30_${signedIn}`;

        const monthHit = shouldCountMonth(lsGet(monthStoreKey), now);
        // The rolling count MOVES to today rather than freezing for 30 days.
        const move = rollingMove(parseInt(lsGet(rollStoreKey) || '', 10), now);
        if (!monthHit && !move) return;

        const written = recordActiveAccount({
            month:   monthHit ? monthKey(now) : null,
            day:     move ? move.add : null,
            fromDay: move ? move.remove : null,
        });
        const undo = [];
        if (monthHit) undo.push(_setFlag(monthStoreKey, monthKey(now)));
        if (move)     undo.push(_setFlag(rollStoreKey, String(Date.now())));
        _undoIfRefused(written, undo);
    } catch (_e) { /* best-effort — usage tracking must never affect the app */ }
}

/**
 * Set a dedup flag, and return how to put it back as it was, only while it still holds what this write set: a refusal
 * that arrives late must not undo a newer flag, or that period is counted again.
 * @param {string} key @param {string} value @returns {() => void}
 */
function _setFlag(key, value) {
    const before = lsGet(key);
    lsSet(key, value);
    return () => {
        if (lsGet(key) !== value) return;
        if (before === null) lsDel(key); else lsSet(key, before);
    };
}

/**
 * A FLAG IS TAKEN BACK WHEN ITS WRITE WAS REFUSED. The flags are set as the write goes, not once it lands: offline
 * the write is queued, and waiting for it would let the next load queue a second "+1". But a write the RULES refuse
 * (no Firebase identity, or one without its claim) never arrives, and a flag left standing would keep that member out
 * of the counts after they signed in.
 * @param {Promise<boolean>|undefined} written resolves false only on a refusal
 * @param {Array<() => void>} undo
 */
function _undoIfRefused(written, undo) {
    Promise.resolve(written).then(ok => { if (ok === false) undo.forEach(u => u()); })
        .catch(() => { /* best-effort */ });
}

/**
 * Record an anonymous "opened" count for a document, guide or Travel link, in the page views' counter store
 * (analytics/pv_<YYYY-MM>.counts). No dedup: every open counts. Item ids (also allowlisted in firestore.rules):
 *   'huddle' | 'circular' | 'newsletter'
 *   'guide-staff' | 'guide-paycalc' | 'guide-railcard' | 'guide-rangers' | 'guide-fip'
 *   'train-board' | 'train-rtt' | 'train-disruptions' | 'train-tfl' | 'train-planner' | 'train-signals'
 *   'travel-sheet' (the Travel sheet opening, travel-sheet.js)
 * nav-panel-markup.js stamps each guide's id from NAV_GUIDES (nav-destinations.js); it is never matched from the
 * href, because './paycalc-guide.html'.includes('guide.html') is true.
 * @param {string} itemId - stable open id (see list above)
 * @param {string|null} [signedIn] - the member SIGNED IN on this device, for the master admin's exclusion; null records
 *   anonymously. Never the Calendar's selected member.
 */
export function recordOpen(itemId, signedIn = null) {
    if (leftOutOfCounts(signedIn)) return;
    try { recordPageView(itemId); } catch (_e) { /* best-effort */ }
}

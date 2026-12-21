// @ts-check
/**
 * usage-reporter.js — records anonymous usage to Firestore (page popularity + active-account counts). The
 * usage analogue of error-reporter.js: a thin layer that decides WHEN to write and lets firebase-client.js do
 * the I/O. Fire-and-forget — never throws, never blocks rendering.
 *
 * Two metrics, both anonymous:
 *   1. Page popularity — every page load increments an anonymous per-page counter.
 *   2. Active accounts — counts DISTINCT accounts active per calendar month and over
 *      a rolling 30 days. Uniqueness is deduped HERE on the client (localStorage
 *      flags keyed by member name, which never leave the device) so the server only
 *      ever receives "+1" — it never learns WHO was active, only how many.
 *
 * Call once per page from the coordinator where initErrorReporter() is called (after the Firebase Auth
 * session is being established), so the writes satisfy the analytics rule, which needs a member or the admin
 * (`isKnownIdentity`).
 *
 * WHAT THE FIGURES MEAN. These are the card's "Member-devices in use" — a member on a device, so one person on
 * two devices, or on an iPhone's Home Screen app and Safari, counts twice: the TREND, with a monthly history.
 * The exact count of people is the server's (`getSignInStats` reads each account's last token refresh), shown
 * above it; the two answer different questions and neither replaces the other.
 *
 * ── ONLY THE MEMBER SIGNED IN COUNTS, AND A SIGNED-IN ADMIN IS LEFT OUT ──────────────────
 *
 * The identity is the SESSION's, never the Calendar's selection: a selection says whose roster is on screen,
 * not who is looking at it, and an exclusion keyed on it dropped real staff opens. A load with nobody signed in
 * records the page view and no account — it has no Firebase identity, so the rules would refuse the count
 * anyway.
 *
 * ── A RELEASE RELOAD IS NOT A VISIT ────────────────────────────────────────
 *
 * An update reload (sw-register.js, usually while hidden) is not somebody opening a page, so such a load
 * records nothing here. `loadFollowedRelease` is the same answer App Speed uses, read once per load because
 * the marker can be consumed only once.
 */

import { recordPageView, recordActiveAccount } from './firebase-client.js';
import { lsGet, lsSet, lsDel } from './ls.js';
import { monthKey, shouldCountMonth, rollingMove } from './usage-stats.js';
import { CONFIG } from './roster-data.js';
import { loadFollowedRelease } from './perf-reporter.js';

/**
 * Record a page view, and — when a member is signed in — count them toward the active-account metric
 * (deduped client-side per month and per rolling window).
 * @param {string} page - stable page id: 'calendar' | 'admin' | 'paycalc' | 'operations' | 'settings' | 'links' | 'newlink'
 * @param {string|null} [signedIn] - the member SIGNED IN on this device, or null. A signed-in admin records
 *        NOTHING, so the figures reflect real staff rather than the developer's test loads.
 */
export function recordUsage(page, signedIn = null) {
    // Exclude the developer/admin's own sessions (CONFIG.ADMIN_NAMES) so usage reflects real staff.
    if (signedIn && CONFIG.ADMIN_NAMES.includes(signedIn)) return;
    if (loadFollowedRelease()) return;

    try { recordPageView(page); } catch (_e) { /* best-effort */ }

    if (!signedIn) return;
    try {
        const now = new Date();
        // Device-level dedup keys, keyed by member name. They never leave the device; the server only sees
        // the increment. Not paycalc-namespaced — per-account guards, not per-member financial data. Shared
        // by every page on purpose: a member who reads the calendar and then opens Settings is one account,
        // counted once.
        const monthStoreKey = `myb_usage_m_${signedIn}`;
        const rollStoreKey   = `myb_usage_d30_${signedIn}`;

        const monthHit = shouldCountMonth(lsGet(monthStoreKey), now);
        // The rolling count MOVES to today rather than freezing for 30 days (`rollingMove`).
        const move = rollingMove(parseInt(lsGet(rollStoreKey) || '', 10), now);
        if (!monthHit && !move) return;

        const written = recordActiveAccount({
            month:   monthHit ? monthKey(now) : null,
            day:     move ? move.add : null,
            fromDay: move ? move.remove : null,
        });
        const undo = [];
        if (monthHit) undo.push(_setFlag(monthStoreKey, monthKey(now)));
        if (move)     undo.push(_setFlag(rollStoreKey, String(now.getTime())));
        _undoIfRefused(written, undo);
    } catch (_e) { /* best-effort — usage tracking must never affect the app */ }
}

/**
 * Set a dedup flag, and return how to put it back as it was — only while it still holds what this write set: a
 * refusal that arrives late must not undo a newer flag another tab, or a later write of this page, has set since
 * (it would count that period again).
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
 * A FLAG IS TAKEN BACK WHEN ITS WRITE WAS REFUSED. The flags are set as the write goes, not once it lands:
 * offline the write is queued and arrives later, and waiting for it would let the next load queue a second
 * "+1". But a write the RULES refuse (no Firebase identity, or one without its claim — a lapsed session on a
 * page that records anyway) never arrives, and a flag left standing kept that member out of the month's
 * count, and the rolling one, after they signed in. So a refusal restores what the flags said before.
 * @param {Promise<boolean>|undefined} written resolves false only on a refusal
 * @param {Array<() => void>} undo
 */
function _undoIfRefused(written, undo) {
    Promise.resolve(written).then(ok => { if (ok === false) undo.forEach(u => u()); })
        .catch(() => { /* best-effort */ });
}

/**
 * Record an anonymous "opened" count for a document or guide. Same counter store as page views
 * (analytics/pv_<YYYY-MM>.counts) and the same write-time admin exclusion. No dedup: every open counts ("how
 * many times"). Item ids (also allowlisted in firestore.rules):
 *   'huddle' | 'circular' | 'newsletter'
 *   'guide-staff' | 'guide-paycalc' | 'guide-railcard' | 'guide-rangers' | 'guide-fip'
 *   'train-board' | 'train-rtt' | 'train-disruptions' | 'train-tfl' | 'train-planner' | 'train-signals'   (NAV_TRAVEL_SITES: the drawer's Travel links, and the same sites in the Calendar's Travel sheet)
 *   'travel-sheet'   (the Calendar bar's 🚆 opening that sheet, calendar-travel-sheet.js)
 * The guide ids come from NAV_GUIDES in nav-destinations.js; nav-panel-markup.js stamps each onto its own
 * link — never matched from the href: './paycalc-guide.html'.includes('guide.html') is true, and a filename
 * is not a stable key.
 * @param {string} itemId - stable open id (see list above)
 * @param {string|null} [signedIn] - the member SIGNED IN on this device, for the admin-exclusion
 *        check; null records anonymously. Never the Calendar's selected member (the header says why).
 */
export function recordOpen(itemId, signedIn = null) {
    if (signedIn && CONFIG.ADMIN_NAMES.includes(signedIn)) return;
    try { recordPageView(itemId); } catch (_e) { /* best-effort */ }
}

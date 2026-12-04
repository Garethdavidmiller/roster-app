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
 * ── ONE IDENTITY FOR BOTH ACCOUNT COUNTS ───────────────────────────────────
 *
 * The account metric and the address counters (`_recordOrigin`) key on the same identity: whoever is acting
 * on this device. Two arguments that must always hold the same value is the drift this codebase writes parity
 * tests about.
 *
 * WHAT THE FIGURES MEAN. "Accounts active" means "accounts that used the app". The gap between it and
 * "Accounts that have signed in" (Firebase Auth's exact count) is mostly members on a session whose sign-in
 * is older than that count's 30-day window (functions/account-reads.js, "WHAT IT DOES NOT MEASURE").
 *
 * WHAT CANNOT COUNT. A device on FIRST RUN has no identity to dedup on: it records a page view and no
 * account, exactly as the address counters do.
 *
 * ── ONLY A SIGNED-IN ADMIN IS LEFT OUT ──────────────────
 *
 * A selection says whose roster is on screen, not who is looking at it, and an exclusion keyed on it dropped
 * real staff opens. So `signedIn` is the only argument trusted to exclude, and `selected` is only ever a
 * dedup key, used when nobody is signed in. An admin SELECTION records the page view but no member-device and
 * no address, because there is no member to name.
 *
 * ── A RELEASE RELOAD IS NOT A VISIT ────────────────────────────────────────
 *
 * An update reload (sw-register.js, usually while hidden) is not somebody opening a page, so such a load
 * records nothing here. `loadFollowedRelease` is the same answer App Speed uses, read once per load because
 * the marker can be consumed only once.
 */

import { recordPageView, recordActiveAccount, recordOriginUse } from './firebase-client.js';
import { lsGet, lsSet, lsDel } from './ls.js';
import { monthKey, dayKey, shouldCountMonth, rollingMove, originLabel } from './usage-stats.js';
import { CONFIG } from './roster-data.js';
import { loadFollowedRelease } from './perf-reporter.js';
import { isStandalone } from './display-mode.js';

/**
 * Record a page view, and — when the acting member can be identified — count them toward
 * the active-account metric (deduped client-side per month and per rolling window).
 * @param {string} page - stable page id: 'calendar' | 'admin' | 'paycalc' | 'operations' | 'settings' | 'links' | 'overtime' | 'trains' | 'newlink'
 * @param {string|null} [signedIn] - the member SIGNED IN on this device, or null. The only identity
 *        the admin exclusion trusts: a signed-in admin records NOTHING, so the figures reflect real
 *        staff rather than the developer's test loads.
 * @param {string|null} [selected] - the Calendar's SELECTED member when nobody is signed in (null
 *        on a first-run device, where the selection is only the default). A dedup key and nothing
 *        else — see the header for why it never excludes.
 */
export function recordUsage(page, signedIn = null, selected = null) {
    // Exclude the developer/admin's own sessions (CONFIG.ADMIN_NAMES) so usage reflects real staff.
    if (signedIn && CONFIG.ADMIN_NAMES.includes(signedIn)) return;
    if (loadFollowedRelease()) return;

    try { recordPageView(page); } catch (_e) { /* best-effort */ }

    // Whoever this device's member-device and address counts belong to. Never an admin: a signed-in
    // one has already returned, and a SELECTED one is a roster on a screen, not a member to count.
    const identity = signedIn || selected || null;
    if (!identity || CONFIG.ADMIN_NAMES.includes(identity)) return;

    // Which ADDRESS is this account using, and is it the installed app? (v19.23 — the migration
    // metric.) Same identity, same dedup rule, same moved "+1" as the account metric below.
    _recordOrigin(identity);

    try {
        const now = new Date();
        // Device-level dedup keys, keyed by member name. They never leave the device; the server only sees
        // the increment. Not paycalc-namespaced — per-account guards, not per-member financial data. The
        // namespace is shared with the older signed-in-only counts on purpose: a member who reads the
        // calendar and then opens Settings is one account, counted once.
        const monthStoreKey = `myb_usage_m_${identity}`;
        const rollStoreKey   = `myb_usage_d30_${identity}`;

        const monthHit = shouldCountMonth(lsGet(monthStoreKey), now);
        // The rolling count MOVES to today rather than freezing for 30 days (v25.00 — `rollingMove`).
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
 * Count this account once per rolling window per ADDRESS, and separately once per window per address for the
 * INSTALLED app — each count sitting on the latest day it was earned.
 *
 * The two flags are independent on purpose: a single flag would freeze whichever mode came first, so anyone
 * who opened a browser tab before the installed app would never be counted as installed — and that is the
 * whole question. localStorage is per-ORIGIN, so each address keeps its own flags for free. One exception: on
 * an iPhone the Home Screen app keeps storage SEPARATE from Safari on the same address, so a member using
 * both counts as two devices (KNOWN_LIMITATIONS → "iPhones keep two separate copies…") — an upper bound
 * there.
 * @param {string} identity the acting member's name (dedup only — never sent)
 */
function _recordOrigin(identity) {
    try {
        const now = new Date();
        const origin = originLabel(location.hostname);
        const installed = isStandalone();

        const seenKey = `myb_origin_seen_${identity}`;
        const pwaKey  = `myb_origin_pwa_${identity}`;
        const seen = rollingMove(parseInt(lsGet(seenKey) || '', 10), now);
        const pwa  = installed ? rollingMove(parseInt(lsGet(pwaKey) || '', 10), now) : null;
        if (!seen && !pwa) return;

        // A pwa-only move still needs the day; no `seen` move simply means today already holds the visit.
        const written = recordOriginUse({
            day: dayKey(now), origin,
            countVisit: !!seen, fromDay: seen ? seen.remove : null,
            installed: !!pwa, fromPwaDay: pwa ? pwa.remove : null,
        });
        const undo = [];
        if (seen) undo.push(_setFlag(seenKey, String(now.getTime())));
        if (pwa)  undo.push(_setFlag(pwaKey,  String(now.getTime())));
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
 * The guide ids come from NAV_GUIDES in nav-destinations.js; nav-panel-markup.js stamps each onto its own
 * link — never matched from the href: './paycalc-guide.html'.includes('guide.html') is true, and a filename
 * is not a stable key.
 * @param {string} itemId - stable open id (see list above)
 * @param {string|null} [signedIn] - the member SIGNED IN on this device, for the admin-exclusion
 *        check; null records anonymously. Never the Calendar's selected member (v25.00 — the header's
 *        "only a signed-in admin is left out" says why).
 */
export function recordOpen(itemId, signedIn = null) {
    if (signedIn && CONFIG.ADMIN_NAMES.includes(signedIn)) return;
    try { recordPageView(itemId); } catch (_e) { /* best-effort */ }
}

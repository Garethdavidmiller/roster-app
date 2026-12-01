// @ts-check
// Safe localStorage wrappers — iOS Safari private mode throws SecurityError on any access.
// Imported by most page modules (grep `from './ls.js'`): nothing calls localStorage directly.
import { isStandalone } from './display-mode.js';
let _lsWarnFired = false;
/** @param {any} err */
function _warnOnce(err) {
    if (_lsWarnFired) return;
    _lsWarnFired = true;
    console.warn('[ls] localStorage unavailable (private browsing?):', err?.message || err);
}
/** @param {string} k */
export function lsGet(k)    { try { return localStorage.getItem(k); }    catch(e) { _warnOnce(e); return null; } }
/** @param {string} k @param {any} v */
export function lsSet(k, v) { try { localStorage.setItem(k, v); }        catch(e) { _warnOnce(e); } }
/** @param {string} k */
export function lsDel(k)    { try { localStorage.removeItem(k); }        catch(e) { _warnOnce(e); } }
/**
 * A localStorage write whose SUCCESS is verified, for a MOVE (write the new key, delete the old). `lsSet`
 * swallows failures on purpose (iOS private mode, full quota), but a migration read that silence as success
 * and deleted the only copy, then marked itself done (reproduced on the CEA-code and namespace migrations).
 * So this reads the value BACK. Not the default: ~200 ordinary preference writes do not need it.
 * @param {string} k
 * @param {any} v
 * @returns {boolean} true only if the value was stored AND reads back identical
 */
export function lsSetVerified(k, v) {
    const want = String(v);
    try {
        localStorage.setItem(k, want);
        return localStorage.getItem(k) === want;
    } catch (e) { _warnOnce(e); return false; }
}

/**
 * Move a value between keys, deleting the source ONLY once the destination is verified.
 *
 * The invariant, and the whole point of the function: **never delete source data until the
 * destination has been read back**. A caller that cannot move the value keeps BOTH sides — the old
 * key stays, so the migration can run again on a later load when storage is working.
 *
 * @param {string} fromKey
 * @param {string} toKey
 * @param {string|null} [value]  what to write (defaults to the source's current value)
 * @returns {boolean} true if the destination now holds the value and the source has been removed
 */
export function lsMove(fromKey, toKey, value) {
    const v = value === undefined ? lsGet(fromKey) : value;
    if (v === null) return false;                 // nothing to move
    if (!lsSetVerified(toKey, v)) return false;   // destination not safe — keep the source
    // A MOVE IS FINISHED ONLY WHEN THE SOURCE IS GONE (external audit of v26.92). A refused removal
    // left both keys and still answered true, so a migration recorded itself complete with the old
    // key still there. Both copies are safe, so nothing is lost: the caller is told, and a later run,
    // finding the destination already filled, only removes the source — it never writes over it.
    return lsDelVerified(fromKey);
}

/**
 * Remove a key and confirm it is gone. True only when a read afterwards finds nothing.
 * @param {string} k
 * @returns {boolean}
 */
export function lsDelVerified(k) {
    try {
        localStorage.removeItem(k);
        return localStorage.getItem(k) === null;
    } catch (e) { _warnOnce(e); return false; }
}

/**
 * A CHECKED read: says whether the read itself worked. `lsGet` answers null both for "nothing there"
 * and for "storage would not answer", which is right for a preference and wrong for any caller whose
 * READ DECIDES A WRITE OR A DELETE — a migration that took "could not read" for "absent" deleted the
 * only copy of a tax code, wrote an older value over a newer one, and recorded itself finished
 * (paycalc-migrations.js). Such a caller acts only on `ok: true`; on `ok: false` it changes nothing.
 * @param {string} k
 * @returns {{ ok: boolean, value: string|null }} `ok` false when the read threw; `value` null when absent (or unread)
 */
export function lsGetChecked(k) {
    try { return { ok: true, value: localStorage.getItem(k) }; }
    catch (e) { _warnOnce(e); return { ok: false, value: null }; }
}

/** Put a key back to what it held before a write: removed if it held nothing. @param {string} k @param {string|null} before */
function _restore(k, before) {
    if (before === null) lsDelVerified(k); else lsSetVerified(k, before);
}

/**
 * Write TWO keys, or neither. `lsSetVerified(a) && lsSetVerified(b)` reports failure but leaves the first key
 * changed — the pay calculator's bulk fill saved Calendar hours without their roster snapshot, reading as
 * hand-entered and unreachable by the retry. **Never leave storage in a state no caller intended**: the first
 * key is put back if the second will not go. The rollback may fail too; `false` is returned either way.
 * @param {string} keyA @param {string} valueA
 * @param {string} keyB @param {string} valueB
 * @returns {boolean} true only when BOTH keys were written and read back
 */
export function lsSetBothVerified(keyA, valueA, keyB, valueB) {
    // A COPY TO PUT BACK, OR NO WRITE AT ALL (external audit of v26.92): a key whose old value could
    // not be read has nothing trustworthy to restore it to, so nothing is written.
    const a = lsGetChecked(keyA);
    const b = lsGetChecked(keyB);
    if (!a.ok || !b.ok) return false;
    const beforeA = a.value;                        // null when the key held nothing
    const beforeB = b.value;
    // A did not VERIFY — which, as for B below, is not the same as A did not LAND. Until v26.95 this
    // returned without putting A back, so an A that landed under a read-back that failed stayed
    // changed beside the old B. Restoring a key that never changed is the cheap direction to be wrong.
    if (!lsSetVerified(keyA, valueA)) { _restore(keyA, beforeA); return false; }
    if (lsSetVerified(keyB, valueB)) return true;
    // B did not VERIFY, which is not the same as B did not LAND. `lsSetVerified` writes and then
    // reads back, and a write that succeeded under a read that failed is indistinguishable from a
    // write that never happened. Rolling back only A would then leave exactly the half-state this
    // function exists to prevent — the OTHER half of it: old A beside new B. So both keys are put
    // back. Restoring a key that never changed is a no-op, which is the cheap direction to be
    // wrong in. (v22.26, external review.)
    _restore(keyA, beforeA);
    _restore(keyB, beforeB);
    return false;
}

/** The key `lsAvailable` writes, reads back and removes at once. Device-level and never a pay key
 *  (no `myb_pc_` prefix), so no backup, inventory or ownership scan can ever count it. */
const PROBE_KEY = 'myb_ls_probe';

/**
 * Will this browser let the app SAVE? True only when a probe write reads back (then removed). A WRITE,
 * because storage refuses in two shapes and a read catches one: a throwing getter (the member meets the
 * sign-in card anyway), or working reads with failing writes (a full quota) — a page renders and loses every
 * figure typed while saying "Saved automatically" (iPhone audit, 7 Nov 2026). Not cached: storage can fill
 * mid-session. One tiny write; ask when wanted, not in a loop.
 * @returns {boolean}
 */
export function lsAvailable() {
    try {
        localStorage.setItem(PROBE_KEY, '1');
        const ok = localStorage.getItem(PROBE_KEY) === '1';
        localStorage.removeItem(PROBE_KEY);
        return ok;
    } catch (e) { _warnOnce(e); return false; }
}

/** Snapshot of all localStorage key names (empty array if storage is unavailable).
 *  Uses the standard length/key(i) enumeration so it never clashes with object
 *  methods, and returns a snapshot so callers can safely delete keys while iterating.
 *  @returns {string[]} */
export function lsKeys() { return lsKeysChecked().keys; }

/**
 * A CHECKED enumeration — `lsKeys` with the failure told apart. `lsKeys` answers `[]` both for "no
 * keys" and for "storage would not list them", so a migration that enumerated nothing recorded
 * itself done over data it had never seen. A caller that will set a flag or delete on the strength
 * of the list acts only on `ok: true`.
 * @returns {{ ok: boolean, keys: string[] }} `ok` false when the enumeration threw part-way; `keys` empty then
 */
export function lsKeysChecked() {
    try {
        const out = [];
        for (let i = 0; i < localStorage.length; i++) {
            const k = localStorage.key(i);
            if (k !== null) out.push(k);
        }
        return { ok: true, keys: out };
    } catch(e) { _warnOnce(e); return { ok: false, keys: [] }; }
}

/** Device flag: what the durability request last knew — `granted`, or the levers that held when it
 *  last asked (`tab`, `installed`, `notifications`, `installed+notifications`). The pre-Nov-2026 value
 *  `1` was written however the request went, and reads as asked in a tab. */
const PERSIST_ASKED_KEY = 'myb_storage_persist_asked';
const PERSIST_GRANTED = 'granted';

/**
 * What can turn a browser's "no" into a "yes" without a prompt: running INSTALLED, and notifications
 * allowed — both on Chrome's list of what earns persistence, and installing is the lever WebKit
 * names. Engagement is on Chrome's list too, but nothing marks the day it changes, and asking on every
 * open would re-raise Firefox's doorhanger for a member who dismissed it without answering.
 * @returns {string[]}
 */
function _persistLevers() {
    const levers = [];
    try {
        if (isStandalone()) levers.push('installed');
    } catch { /* no media queries here — not installed, as far as this can tell */ }
    try {
        if (typeof Notification !== 'undefined' && Notification.permission === 'granted') levers.push('notifications');
    } catch { /* no Notification API — not a lever */ }
    return levers;
}

/**
 * Ask the browser to make this origin's storage DURABLE — once, and once more each time a lever that can
 * change its answer starts to hold (owner, Nov 2026). The pay figures exist only in localStorage; without a
 * grant they are evictable (measured: `persisted()` false, ~820MB quota).
 * On Chromium the grant is by heuristic (installed / engaged), unprompted, and covers the whole ORIGIN.
 * Safari has had the Storage API since iOS 17 and grants by heuristic (e.g. a Home Screen app), so on an
 * iPhone this call is made; whether a tab is granted, or spared Safari's seven-day deletion, is unmeasured
 * (IPHONE_RELEASE_CHECKLIST.md → C; KNOWN_LIMITATIONS → "iPhones keep two separate copies…").
 * ONLY WHEN THERE IS SOMETHING TO LOSE (`keyPrefix`): Firefox shows a doorhanger, which a first-run visitor
 * would meet with nothing at stake.
 * A REFUSAL IS NOT FOR EVER: Chrome's likely first answer, in an uninstalled tab, is a silent no, so a yes
 * ends it and a no is asked again once per lever that starts to hold since (`_persistLevers`) — no nagging
 * (Chrome and Safari never prompt; Firefox remembers its own answer).
 * Fire-and-forget; every branch wrapped.
 * @param {string} keyPrefix only ask once this device holds at least one key starting with it
 * @returns {void}
 */
export function requestPersistentStorage(keyPrefix) {
    try {
        if (!keyPrefix) return;
        const asked = lsGet(PERSIST_ASKED_KEY);
        if (asked === PERSIST_GRANTED) return;                      // durable already — nothing to ask
        if (!lsKeys().some(k => k.startsWith(keyPrefix))) return;   // nothing worth protecting yet
        const levers = _persistLevers();
        // Asked before: ask again only for a lever that has not held at any earlier ask. `1` and
        // `tab` name none.
        const before = asked === null ? null : asked.split('+');
        if (before && levers.every(l => before.includes(l))) return;
        const s = /** @type {any} */ (navigator).storage;
        // No API (older engines, Linux WebKit): nothing recorded, so an update that brings it asks.
        if (!s || typeof s.persist !== 'function') return;
        // Every lever seen at any ask so far, so each one earns ONE more ask, ever. Before the await.
        const seen = [...new Set([...(before ?? []), ...levers])].filter(l => l === 'installed' || l === 'notifications');
        lsSet(PERSIST_ASKED_KEY, seen.join('+') || 'tab');
        s.persist()
            .then((/** @type {boolean} */ granted) => { if (granted) lsSet(PERSIST_ASKED_KEY, PERSIST_GRANTED); })
            .catch(() => { /* refused or unsupported — nothing to do */ });
    } catch { /* storage unavailable — the member has no saved data here anyway */ }
}

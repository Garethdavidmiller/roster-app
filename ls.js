// @ts-check
// Safe localStorage wrappers — iOS Safari private mode throws SecurityError on any access. Nothing calls localStorage
// directly.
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
 * A localStorage write whose SUCCESS is verified by reading it BACK, for a MOVE. `lsSet` swallows failures on
 * purpose, and a migration that read that silence as success would delete the only copy. Not the default: ordinary
 * preference writes do not need it.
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
 * Move a value between keys. **Never delete source data until the destination has been read back**: a caller that
 * cannot move the value keeps the old key, so the migration can run again when storage is working.
 * @param {string} fromKey
 * @param {string} toKey
 * @param {string|null} [value]  what to write (defaults to the source's current value)
 * @returns {boolean} true if the destination now holds the value and the source has been removed
 */
export function lsMove(fromKey, toKey, value) {
    const v = value === undefined ? lsGet(fromKey) : value;
    if (v === null) return false;                 // nothing to move
    if (!lsSetVerified(toKey, v)) return false;   // destination not safe — keep the source
    // A MOVE IS FINISHED ONLY WHEN THE SOURCE IS GONE, else a migration records itself complete with the old key
    // still there. A later run, finding the destination filled, only removes the source.
    return lsDelVerified(fromKey);
}

/**
 * Remove a key. True only when a read afterwards finds nothing.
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
 * A CHECKED read: says whether the read itself worked. `lsGet` answers null both for "nothing there" and for "storage
 * would not answer", which is wrong for any caller whose READ DECIDES A WRITE OR A DELETE: a migration taking "could
 * not read" for "absent" deletes the only copy. Such a caller acts only on `ok: true`.
 * @param {string} k
 * @returns {{ ok: boolean, value: string|null }} `ok` false when the read threw; `value` null when absent (or unread)
 */
export function lsGetChecked(k) {
    try { return { ok: true, value: localStorage.getItem(k) }; }
    catch (e) { _warnOnce(e); return { ok: false, value: null }; }
}

/** Put a key back to what it held before a write (null: nothing). @param {string} k @param {string|null} before */
function _restore(k, before) {
    if (before === null) lsDelVerified(k); else lsSetVerified(k, before);
}

/**
 * Write TWO keys, or neither. **Never leave storage in a state no caller intended**: half a pair (Calendar hours
 * without their roster snapshot, say) misreads as something else, so both are put back if either will not go. The
 * rollback may fail too; `false` is returned either way.
 * @param {string} keyA @param {string} valueA
 * @param {string} keyB @param {string} valueB
 * @returns {boolean} true only when BOTH keys were written and read back
 */
export function lsSetBothVerified(keyA, valueA, keyB, valueB) {
    // A COPY TO PUT BACK, OR NO WRITE AT ALL.
    const a = lsGetChecked(keyA);
    const b = lsGetChecked(keyB);
    if (!a.ok || !b.ok) return false;
    const beforeA = a.value;                        // null when the key held nothing
    const beforeB = b.value;
    // Not VERIFIED is not the same as not LANDED: a write can succeed under a read-back that fails. So a failed key
    // is put back as well as the other one; restoring a key that never changed is a no-op.
    if (!lsSetVerified(keyA, valueA)) { _restore(keyA, beforeA); return false; }
    if (lsSetVerified(keyB, valueB)) return true;
    _restore(keyA, beforeA);
    _restore(keyB, beforeB);
    return false;
}

/** The key `lsAvailable` probes with. No `myb_pc_` prefix, so no backup, inventory or ownership scan counts it. */
const PROBE_KEY = 'myb_ls_probe';

/**
 * Will this browser let the app SAVE? A probe WRITE, because storage can refuse in a second shape that a read misses:
 * working reads with failing writes (a full quota), where a page loses every figure typed while saying "Saved
 * automatically". Not cached: storage can fill mid-session. Not for a loop.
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

/**
 * Every localStorage key name (empty if storage is unavailable). A snapshot, so callers can delete while iterating.
 * @returns {string[]}
 */
export function lsKeys() { return lsKeysChecked().keys; }

/**
 * `lsKeys` with the failure told apart: `[]` also means "storage would not list them", and a migration would record
 * itself done over data it had never seen. A caller that will set a flag or delete on the strength of the list acts
 * only on `ok: true`.
 * @returns {{ ok: boolean, keys: string[] }} `keys` is empty when `ok` is false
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

/**
 * What the durability request last knew: `granted`, or the levers that held when it last asked (`tab`, `installed`,
 * `notifications`, `installed+notifications`). An old value `1` reads as asked in a tab.
 */
const PERSIST_ASKED_KEY = 'myb_storage_persist_asked';
const PERSIST_GRANTED = 'granted';

/**
 * What can turn a browser's "no" into a "yes" without a prompt: running INSTALLED, and notifications allowed.
 * Engagement counts too, but nothing marks the day it changes, and asking on every open would re-raise Firefox's
 * doorhanger.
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
 * Ask the browser to make this origin's storage DURABLE — once, and once more each time a lever that can change its
 * answer starts to hold (owner decision). The pay figures exist only in localStorage, which is evictable without a
 * grant. Chromium and Safari (iOS 17+) grant by heuristic, unprompted; whether a Safari tab is spared its seven-day
 * deletion is unmeasured (KNOWN_LIMITATIONS → "iPhones keep two separate copies…").
 * ONLY WHEN THERE IS SOMETHING TO LOSE (`keyPrefix`): Firefox shows a doorhanger, which a first-run visitor would
 * meet with nothing at stake.
 * A REFUSAL IS NOT FOR EVER: Chrome's likely first answer, in an uninstalled tab, is a silent no, so it is asked
 * again once per lever (`_persistLevers`).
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
        // Ask again only for a lever that held at no earlier ask. `1` and `tab` name none.
        const before = asked === null ? null : asked.split('+');
        if (before && levers.every(l => before.includes(l))) return;
        const s = /** @type {any} */ (navigator).storage;
        // No API: nothing recorded, so an update that brings it asks.
        if (!s || typeof s.persist !== 'function') return;
        // Every lever seen so far, so each earns ONE more ask, ever. Written before the await.
        const seen = [...new Set([...(before ?? []), ...levers])].filter(l => l === 'installed' || l === 'notifications');
        lsSet(PERSIST_ASKED_KEY, seen.join('+') || 'tab');
        s.persist()
            .then((/** @type {boolean} */ granted) => { if (granted) lsSet(PERSIST_ASKED_KEY, PERSIST_GRANTED); })
            .catch(() => { /* refused or unsupported — nothing to do */ });
    } catch { /* storage unavailable — the member has no saved data here anyway */ }
}

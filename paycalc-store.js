// @ts-check
/**
 * paycalc-store.js — the ONE way the Pay Calculator writes or deletes a member's pay data, and the one place
 * that refuses to while the page is unread.
 *
 * Owns: whether a pay-data write may happen now (`setUnread`, `unreadNow`), the writes themselves (ls.js's own helpers,
 * same arguments), and reporting a refusal.
 * Does NOT own: deciding what is unread (paycalc-payslip-saving.js), what the page SAYS about it (paycalc-unread.js), the keys
 * (paycalc-migrations.js), or any read (ls.js).
 *
 * WHY: "nothing writes until a read has worked" (paycalc-unread.js rule 4) kept in every writer is broken by the next
 * writer, which then writes a default over a member's real figures. So the rule lives HERE, once.
 *
 * ── THE RULES ──
 *
 * 1. EVERY PAY-DATA WRITE COMES THROUGH HERE: any key built from `pcPrefix()`/`SK`. `paycalc-store-parity.test.mjs`
 *    fails a paycalc*.js file that calls ls.js's write helpers itself, unless the key is a device flag or the call is
 *    one of its named, argued exemptions (a migration, a load's one-time conversion, a restore).
 * 2. WHILE ANYTHING IS UNREAD, NOTHING IS WRITTEN, and the answer is `false`, as for a write that did not land. The
 *    other way round is NOT symmetric: a true from `paySet`/`payDel` means "not refused", never "read back", so
 *    anything a member is told was kept goes through a Verified writer.
 * 3. A REFUSAL IS REPORTED on the console, once per key while the page stays unread (a re-price runs on every
 *    keystroke). What the MEMBER is told is the page's.
 * 4. A WRITER'S OWN GUARD IS KEPT WHERE IT DOES MORE THAN REFUSE — a message of its own, work skipped. It is not
 *    what keeps the stored figures safe: this is.
 *
 * Tests: paycalc-store.test.mjs, e2e/paycalc-unread.spec.js.
 */
// The namespace, not named imports: a suite that mocks ls.js gives only the helpers its module calls, and a missing
// named import would fail the whole suite at load.
import * as ls from './ls.js';

/** What of the page could not be read (paycalc-unread.js → `UnreadPart`), or null. */
let _unread = /** @type {import('./paycalc-unread.js').UnreadPart|null} */ (null);
/** The keys already reported (rule 3). */
const _reported = new Set();

/**
 * Say what of the page is unread, or null once every read has worked. Called by paycalc-payslip-saving.js alone.
 * @param {import('./paycalc-unread.js').UnreadPart|null} part
 */
export function setUnread(part) {
  _unread = part || null;
  _reported.clear();
}

/** What of the page is unread now, or null. @returns {import('./paycalc-unread.js').UnreadPart|null} */
export function unreadNow() { return _unread; }

/**
 * True, and reported, when a write to `key` must not happen now (rules 2 and 3).
 * @param {string} key
 * @returns {boolean}
 */
function _refused(key) {
  if (!_unread) return false;
  if (!_reported.has(key)) {
    _reported.add(key);
    console.warn(`[paycalc] not written while ${_unread === 'settings' ? 'the settings are' : `"${_unread}" is`} unread: ${key}`);
  }
  return true;
}

/** `lsSet`, refused while unread. @param {string} k @param {any} v @returns {boolean} false when refused */
export function paySet(k, v) {
  if (_refused(k)) return false;
  ls.lsSet(k, v);
  return true;
}

/** `lsDel`, refused while unread. @param {string} k @returns {boolean} false when refused */
export function payDel(k) {
  if (_refused(k)) return false;
  ls.lsDel(k);
  return true;
}

/** `lsSetVerified`, refused while unread. @param {string} k @param {any} v
 *  @returns {boolean} true only if stored and read back — false when refused */
export function paySetVerified(k, v) {
  return !_refused(k) && ls.lsSetVerified(k, v);
}

/** `lsDelVerified`, refused while unread. @param {string} k
 *  @returns {boolean} true only when a read afterwards finds nothing — false when refused */
export function payDelVerified(k) {
  return !_refused(k) && ls.lsDelVerified(k);
}

/**
 * `lsSetBothVerified`, refused while unread — both keys or neither, as there.
 * @param {string} keyA @param {string} valueA @param {string} keyB @param {string} valueB
 * @returns {boolean} true only when BOTH were written and read back — false when refused
 */
export function paySetBothVerified(keyA, valueA, keyB, valueB) {
  // Both are asked, so each refused key is reported; `||` would stop at the first.
  const refused = [_refused(keyA), _refused(keyB)].some(Boolean);
  return !refused && ls.lsSetBothVerified(keyA, valueA, keyB, valueB);
}

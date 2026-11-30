// @ts-check
/**
 * paycalc-store.js — the ONE way the Pay Calculator writes or deletes a member's pay data, and the
 *   one place that refuses to while the page is unread.
 *
 * Owns: whether a pay-data write may happen now (`setUnread`, `unreadNow`), the writes themselves
 *   (`paySet`, `payDel`, `paySetVerified`, `payDelVerified`, `paySetBothVerified` — ls.js's own
 *   helpers, same arguments, same answers), and reporting a refusal.
 * Does NOT own: deciding what is unread (paycalc-app.js → `loadPeriodData`, `_becomeUnread`, from
 *   paycalc-unread.js → `unreadPart`), what the page SAYS about it (paycalc-unread.js), the keys
 *   (paycalc-migrations.js and its siblings build them), or any read: a read goes to ls.js as before.
 *
 * WHY IT EXISTS (review of v27.69). "Nothing writes until a read has worked" (paycalc-unread.js rule
 * 4) was a guard in EVERY writer — the payslip's save, its clear, the setting carried into it, the
 * Settings card, the Year to Date card, the Holiday Pay Premium card — and a review still found three
 * writers that had been missed, each a way to write a default over a member's real figures. A rule
 * every writer must remember is broken by the next writer. So the rule lives HERE, once: a writer
 * that goes through this module is refused while anything is unread, whether or not it remembered.
 *
 * ── THE RULES ─────────────────────────────────────────────────────────────────────────────────
 *
 * 1. EVERY PAY-DATA WRITE COMES THROUGH HERE. A key built from `pcPrefix()`/`SK` (a payslip, its
 *    calendar snapshot, a tax year's Year to Date figures and source, its premium, its back pay, the
 *    settings) is written or deleted only by these functions. `paycalc-store-parity.test.mjs` fails a
 *    paycalc*.js file that calls ls.js's write helpers itself, unless the key is a device flag or the
 *    call is one of its named, argued exemptions (a migration, a load's one-time conversion, a restore).
 * 2. WHILE ANYTHING IS UNREAD, NOTHING IS WRITTEN — and the answer says so. A refused write returns
 *    what the ls.js helper returns for a write that did not land (`false`), so a caller that already
 *    handles "not kept" (a "Not saved" line, a receipt that counts only kept writes) handles a
 *    refusal the same way, and one that ignored the answer still writes nothing.
 * 3. A REFUSAL IS REPORTED, never silent: once per key while the page stays unread, on the console
 *    (a re-price runs on every keystroke). What the MEMBER is told stays the page's: the status line
 *    already says what could not be loaded, with Try again beside it.
 * 4. A WRITER'S OWN GUARD IS KEPT WHERE IT DOES MORE THAN REFUSE — a message of its own, a status line
 *    left alone, work skipped (paycalc-unread.js rule 4 names them). It is no longer what keeps the
 *    stored figures safe: this is.
 *
 * Pure apart from storage; tested by paycalc-store.test.mjs, on the page by e2e/paycalc-unread.spec.js.
 */
// The namespace, not named imports: a unit suite that mocks ls.js gives only the helpers its module calls,
// and a named import of one it left out would fail the whole suite at load, not the call that needs it.
import * as ls from './ls.js';

/** What of the page could not be read (paycalc-unread.js → `UnreadPart`), or null. */
let _unread = /** @type {import('./paycalc-unread.js').UnreadPart|null} */ (null);
/** The keys a refusal has been reported for while the page has stayed unread (rule 3). */
const _reported = new Set();

/**
 * Say what of the page is unread — or null once every read has worked. The coordinator's alone
 * (paycalc-app.js), at the moments it decides it.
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

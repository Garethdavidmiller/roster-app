// @ts-check
/**
 * paycalc-ytd-in-place.js — a year's Taxable Pay typed in the premium card, into an EMPTY Year to Date pair only.
 *
 * The owner's call 8 (19 Dec 2026; evolution plan, Release 5): a member on a 2026/27 payslip can give 2025/26's rough
 * estimate the figure it reads, in the Holiday Pay Premium card, without first finding 2025/26's last payslip.
 *
 * Owns: whether a year's Year to Date pair is empty (`ytdPairFor`), the one PER-YEAR writer of the pair
 *   (`writeYtdPayFor`), and the premium card's use of it (`commitYtdPayInPlace`), which names the year's last payslip.
 * Does NOT own: the Year to Date card's own writer (paycalc-settings.js → `saveSettings`, which writes the VIEWED
 *   year's pair from its boxes), the anchoring rules (paycalc-periods.js), what the premium card shows
 *   (paycalc-hpp-card.js), its wiring (paycalc-card-inputs.js), or the write gate (paycalc-store.js).
 *
 * THREE RULES — each is a way the plan's review (review 3, finding 12) found to move money nobody touched:
 * 1. AN EMPTY PAIR ONLY. Taxable Pay and Tax Paid both blank, each read CHECKED: an unread pair is not an empty one.
 *    Writing Taxable Pay beside an older Tax Paid would leave a pair from two payslips, and re-stamping a pair copied
 *    from 13 Feb would quietly move the 13 Mar take-home, which that pair prices (`takeHomeInputs` uses a pair on
 *    the payslip AFTER its source). A pair with anything in it is the member's, and is left exactly as it is.
 * 2. STAMPED TO THE PAYSLIP THE CARD NAMED, which is the year's LAST: its Year to Date box covers the whole year, so
 *    the rough route reads all of it, and the payslip after it is the next year's first, which reads its own year's
 *    pair, so no take-home moves. The stamp is correctable, as any is, under "From which payslip?".
 * 3. THE SAME BYTES AS THE YEAR TO DATE CARD. Typing the figure into that card on the same payslip stores the Taxable
 *    Pay as typed, Tax Paid as '' (its empty box) and the payslip's number as the source; this stores exactly that,
 *    so the card, its picker and every reader see figures they could have been given there
 *    (e2e/paycalc-ytd-in-place.spec.js diffs the two). Tested by paycalc-ytd-in-place.test.mjs.
 */

import { lsGetChecked } from './ls.js';
import { paySetBothVerified, paySetVerified, paySet, payDel } from './paycalc-store.js';
import { ytdPayKey, ytdTaxKey, ytdSrcKey } from './paycalc-migrations.js';
import { firstPNumOf, lastPNumOf } from './paycalc-calc.js';
import { parseSmartFloatOrNull } from './number-utils.js';
/** @typedef {import('./paycalc-calc.js').TaxYear} TaxYear */
/** @typedef {'written'|'not-empty'|'unread'|'invalid'|'not-positive'|'not-kept'} YtdInPlaceResult */

/** @param {string|null|undefined} v */
const _blank = v => (v ?? '').trim() === '';

/**
 * A tax year's Year to Date pair, read CHECKED: `read` false when either box could not be read, and `empty` only
 * when both were read and both are blank (rule 1). @param {TaxYear} ty @returns {{ read: boolean, empty: boolean }}
 */
export function ytdPairFor(ty) {
  const pay = lsGetChecked(ytdPayKey(ty)), tax = lsGetChecked(ytdTaxKey(ty));
  const read = pay.ok && tax.ok;
  return { read, empty: read && _blank(pay.value) && _blank(tax.value) };
}

/** Put a key back as it was read: absent is deleted, anything else written again. @param {string} k @param {string|null} v */
const _putBack = (k, v) => (v === null ? payDel(k) : paySet(k, v));

/**
 * Write `pay` as `ty`'s Year to Date Taxable Pay, from payslip `srcPNum` — into an EMPTY pair only (rule 1), as the
 * same bytes the Year to Date card stores (rule 3), through the write gate. ALL OR NOTHING: the pair goes in
 * together (`paySetBothVerified`, which puts both back if either does not read back), then its source; a source
 * that does not read back puts the pair and the source back as they were read, so nothing is half-saved and the
 * pair is empty again for a retry.
 * @param {TaxYear} ty @param {string} pay  the figure as typed @param {number} srcPNum  a payslip of `ty`
 * @returns {YtdInPlaceResult} 'written' only when every write read back
 */
export function writeYtdPayFor(ty, pay, srcPNum) {
  const text = String(pay ?? '').trim();
  const n = parseSmartFloatOrNull(text);
  if (n === null || !(srcPNum >= firstPNumOf(ty) && srcPNum <= lastPNumOf(ty))) return 'invalid';
  if (n <= 0) return 'not-positive';
  const payK = ytdPayKey(ty), taxK = ytdTaxKey(ty), srcK = ytdSrcKey(ty);
  const before = { pay: lsGetChecked(payK), tax: lsGetChecked(taxK), src: lsGetChecked(srcK) };
  if (!before.pay.ok || !before.tax.ok || !before.src.ok) return 'unread';
  if (!_blank(before.pay.value) || !_blank(before.tax.value)) return 'not-empty';
  if (!paySetBothVerified(payK, text, taxK, '')) return 'not-kept';
  if (paySetVerified(srcK, String(srcPNum))) return 'written';
  _putBack(payK, before.pay.value); _putBack(taxK, before.tax.value); _putBack(srcK, before.src.value);
  return 'not-kept';
}

/**
 * The premium card's box: `raw` as the year's Taxable Pay, from the year's LAST payslip — the one its label names
 * (rule 2). @param {TaxYear} ty @param {string} raw @returns {YtdInPlaceResult}
 */
export function commitYtdPayInPlace(ty, raw) {
  return writeYtdPayFor(ty, raw, lastPNumOf(ty));
}

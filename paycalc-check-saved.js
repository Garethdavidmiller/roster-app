// @ts-check
/**
 * paycalc-check-saved.js — "Check Your Payslip", the STORED payslips' checks: what earlier ones are still owed, what later ones put right, and the
 * last one still to be checked. The rules are paycalc-check-owed.js's.
 *
 * READS ONLY, but for `agreeWithPayslip`: the one place the check writes a payslip that is not on screen, and only when the member says that payslip was right.
 * A read storage refuses is never "nothing owed" (null).
 */

import { formatISO, MONTH_NAMES } from './date-format.js';
import { taxYearForPeriod } from './paycalc-calc.js';
import { lsGetChecked } from './ls.js';
import { paySetVerified } from './paycalc-store.js';
import { fdShort, isDataEmpty } from './paycalc-format.js';
import { getPeriods, payslipCanBeChecked, payslipMayBeInHand, payslipToCheck, putRightOn, todaysVisiblePeriodNum } from './paycalc-periods.js';
import { isPeriodPriced } from './paycalc-grade-setting.js';
import { gradeRates } from './paycalc-settings.js';
import { gradeAt } from './paycalc-check-rate.js';
import { readPayslipHpp, savedRowHours } from './paycalc-hpp-reads.js';
import { parseSavedPeriod, periodKey, readSavedPeriod } from './paycalc-migrations.js';
import { askText, hoursFields, movedOut, readAsk, readMatch, ASK_FIELD, MATCH_FIELD } from './paycalc-check.js';
import { lateBy, putRight, stillOwed, toAsk } from './paycalc-check-owed.js';

/** @typedef {import('./paycalc-periods.js').Period} Period */
/** @typedef {import('./paycalc-check-owed.js').SavedCheck} SavedCheck */

/** How far back a payslip is remembered, and how far on it is looked for: a year of them, but for the last, or a January's premium would be asked about beside its own. */
const A_YEAR = 12;

/** A payslip's check, as the card keeps it by: one name for the pass that draws it and the Clear that forgets it. @param {Period} p */
export const checkKey = p => formatISO(p.payday);

/** A payslip as a sentence names it: "18 December". @param {Period} p */
export const payslipName = p => `${p.payday.getDate()} ${MONTH_NAMES[p.payday.getMonth()]}`;

/** The payslip a mistake found on `p` now is put right on, which asks about it: "15 January"; '' for one too old to be asked about there. @param {Period} p */
export function nextToAsk(p) { const next = putRightOn(); return next && next.num - p.num <= A_YEAR ? payslipName(next) : ''; }

/** One stored payslip's check, or null where storage refused it. @param {Period} p @returns {SavedCheck|null} */
function savedCheck(p) {
  const { data, unread } = readSavedPeriod(p.num);
  if (unread) return null;
  const saved = data ?? {}, hours = savedRowHours(saved), ask = readAsk(saved[ASK_FIELD]), hpp = 'hpp' in ask.slip ? readPayslipHpp(p) : null;
  if (hpp && !hpp.ok) return null;
  const { bank = saved.actualNet, total = saved.actualGross } = readMatch(saved[MATCH_FIELD]);
  return { num: p.num, key: formatISO(p.payday), payslip: payslipName(p), ask, own: cat => { const { hId, mId } = hoursFields(cat); return Math.round(hours(hId, mId) * 60); },
    premiumDue: !!hpp && hpp.amount > 0 && !hpp.hasActual, matched: bank != null || total != null,
    // A line taken as the payslip's counts only while "Any other payslip adjustment" still holds what it held then (paycalc-check.js → dropStale).
    out: Math.abs((Number(saved.otherAdj) || 0) - ask.carried) < 0.005 ? movedOut(ask.moved).map(o => o.k) : [],
    rateDue: !!gradeAt(ask.rate, gradeRates(taxYearForPeriod(p), p)) };
}
/** The checks of every payslip this member can check from `from` to `to`, oldest first; null where one could not be read. @param {number} from @param {number} to @returns {SavedCheck[]|null} */
function savedChecks(from, to) {
  const all = getPeriods().filter((/** @type {Period} */ x) => x.num >= from && x.num <= to && payslipCanBeChecked(x) && isPeriodPriced(x)).map(savedCheck);
  return all.includes(null) ? null : /** @type {SavedCheck[]} */ (all);
}

/** What the payslips before `p` are still owed, or null: not known; and what later ones put right of its own.
 *  @param {Period} p @returns {{ owed: import('./paycalc-check-owed.js').Owed[]|null, since: ReturnType<typeof putRight> }} */
export function otherPayslips(p) {
  const saved = savedChecks(p.num - A_YEAR, p.num + A_YEAR);
  return { owed: saved && stillOwed(saved, p.num), since: putRight(formatISO(p.payday), (saved ?? []).filter(r => r.num > p.num)) };
}

/** The last payslip, still to be checked or asked about, when `p` is today's and not yet in hand (`payslipToCheck` says why).
 *  @param {Period} p @returns {{ num: number, day: string, ask: string[], owed: import('./paycalc-check-owed.js').Owed[] }|null}
 *    ask — the lines to ask about; owed — an earlier payslip's, to be looked for on it */
export function lastToCheck(p) {
  const due = payslipMayBeInHand(p) || p.num !== todaysVisiblePeriodNum() ? null : payslipToCheck();
  if (!due || !isPeriodPriced(due)) return null;   // one worked in a role with no rates has no check to go to
  // Unreadable: still to check.
  const saved = savedCheck(due), late = lateBy(saved?.ask.late ?? {}), owed = otherPayslips(due).owed ?? [];
  const own = saved ? toAsk(saved.ask.slip, cat => saved.own(cat) + (late[cat] ?? 0), saved.premiumDue) : [];
  const still = owed.filter(o => { const here = saved?.ask.late[o.id]; return here !== undefined && (o.cat === 'hpp' ? !here : here !== o.mins); });
  const ask = [...new Set([...(saved?.rateDue ? ['rate'] : []), ...own, ...(saved?.out ?? []), ...still.map(o => o.cat)])];
  // Its take-home kept is a match; its pay before tax alone, an end too. Something to ask about is said until the week is out.
  return ask.length || !saved?.matched ? { num: due.num, day: fdShort(due.payday), ask, owed: owed.filter(o => !(o.id in (saved?.ask.late ?? {}))) } : null;
}

/**
 * That payslip was right after all: its hours for one line become what it printed, and there is nothing to ask about. What "Payslip: 4h" does on the
 * payslip on screen (paycalc-check.js rule 5), for one that is not.
 * @param {number} num @param {string} cat
 * @returns {((look?: boolean) => boolean)|null} the way back, which never undoes a later change: it says whether it put the payslip back, and with `look` only whether it
 *   still would; null where the device did not keep the change
 */
export function agreeWithPayslip(num, cat) {
  const key = periodKey(num), read = lsGetChecked(key), data = read.ok ? parseSavedPeriod(read.value).data : null, ask = readAsk(data?.[ASK_FIELD]);
  if (!data || !(cat in ask.slip)) return null;
  const { [cat]: shown, ...slip } = ask.slip, mins = Math.max(0, shown - (lateBy(ask.late)[cat] ?? 0)), { hId, mId, noneId } = hoursFields(cat);
  const after = { ...data, [hId]: Math.floor(mins / 60), [mId]: mins % 60, [ASK_FIELD]: askText(slip, ask.kind, ask.late, ask.rate, ask.moved, ask.carried) || null };
  // ITS LAST HOURS TAKEN OFF, IT IS STILL ENTERED, WITH NONE: all noughts alone is "Not entered yet" (`isDataEmpty`), and its whole pay left "This tax year so far" (1 Jan 2027).
  // And none is the figure they gave: kept as a typed 0, or the calendar's hours came back when it was opened.
  const now = JSON.stringify({ ...(isDataEmpty({ ...after, [noneId]: false }) ? { ...after, noSpecialHours: true } : after), [noneId]: !mins });
  return paySetVerified(key, now) ? (look = false) => { const at = lsGetChecked(key); return at.ok && at.value === now && (look || paySetVerified(key, /** @type {string} */ (read.value))); } : null;
}

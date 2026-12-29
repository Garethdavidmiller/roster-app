// @ts-check
/**
 * paycalc-check-names.js — "Check Your Payslip", the two payslips staff can download: what each calls a line, where it prints it, and what
 * the line is. Pure words, read off real ones (owner, 27 Dec 2026). One has an HOURS COLUMN, with a line for each week of an extra; the
 * other has none, and one line for each kind of pay. The rest of their names agree.
 *
 * NEVER name a line nobody has seen on one (paycalc.md → Payslip line names). A bank holiday has been seen on the second alone.
 */

import { lineOf } from './paycalc-check.js';

/** `hours`: it has an Hours column. `plain`: it has none. '': not said yet. @typedef {'hours'|'plain'|''} PayslipKind */

/** A name that is not the same on both. @type {Record<string, { hours: string, plain: string }>} */
const NAMES = {
  bank:  { hours: 'Credited to Bank', plain: 'NET PAY' },
  total: { hours: 'Pay And Allowance Totals', plain: 'Payments' },
  sat:   { hours: 'Basic Pay', plain: 'Ord Basic Pay @1.25' },
};
/** A line, or a total, as this payslip prints it. @param {string} k @param {PayslipKind} kind */
export const nameOf = (k, kind) => NAMES[k]?.[kind || 'hours'] ?? lineOf(k)?.name ?? '';
/** …and where that alone would not say which: with an Hours column, two lines are both "Basic Pay". @param {string} k @param {PayslipKind} kind */
export const fullNameOf = (k, kind) => nameOf(k, kind) + (k === 'sat' && kind === 'hours' ? ' at the higher rate' : '');

/** Where a total is. Until the kind is said, the other's name for it too, and EACH NAME ITS OWN PLACE: "Or Payments, bottom left" alone gave one place for two names, and
 *  bottom left on the payslip with an Hours column is the Year to Date box, whose Taxable Pay is the whole year's. @type {Record<string, Record<PayslipKind, string>>} */
export const PLACE = {
  bank:  { '': 'Or NET PAY, at the bottom', hours: 'At the bottom, in the middle', plain: 'At the bottom, on the right' },
  total: { '': 'In the middle of the page. Or Payments, bottom left', hours: 'In the middle of the page', plain: 'At the bottom, on the left' },
};
/** …and the same inside a sentence. @param {'bank'|'total'} k @param {PayslipKind} kind */
export const placeSaid = (k, kind) => { const at = PLACE[k][kind]; return at.startsWith('Or ') ? at.replace(/^Or /, 'It could be called ') : `It’s ${at[0].toLowerCase()}${at.slice(1)}`.replace('. Or ', ', or it’s called '); };
/** Where the tax code is. @param {PayslipKind} kind */
export const codePlace = kind => (kind === 'plain' ? 'It’s near the top of your payslip, on the right.' : 'It’s in the middle of your payslip, under Tax Details.');

/** The lines seen printed once a week, each dated the Saturday that week ended. @param {string} k @param {PayslipKind} kind */
export const isWeekly = (k, kind) => kind === 'hours' && ['ot', 'rdw', 'sun'].includes(k);

/** What each line is, in one sentence. The hours lines say what counts, as the Hours card's rows do. @type {Record<string, string>} */
const WHAT = {
  basic: 'Your contracted hours, annual leave included, and any Peer Training. Your rostered Saturdays are a second Basic Pay line, at a higher rate, so leave that one out here.',
  sat: 'Your rostered Saturdays, at time and a quarter. It’s the Basic Pay line with the higher rate.',
  bh: 'A bank holiday you were rostered to work, at time and a quarter.',
  bhOt: 'Extra hours on a bank holiday, or a rest day you worked on one.',
  box: 'Boxing Day, at triple time.',
  london: 'Paid every payslip. It can be on two lines: add them together.',
  ot: 'Extra hours on top of a rostered shift.',
  rdw: 'Rest Day Working: a rest day you came in on.',
  sun: 'Every Sunday you worked, rostered or not.',
  bp: 'The lump sum for a pay rise that was backdated. It can be on several lines, so add them together.',
  hpp: 'Extra pay each January for the overtime and rest day pay your annual leave missed.',
  other: 'The figure in “Any other payslip adjustment” on this page.',
  pension: 'It comes off your pay before tax, so it’s printed as a minus, on the last page.',
  tax: 'Up to £2 out is normal rounding, so count it as the same.',
  ni: 'The letter is your category, and nearly everybody’s is A.',
  sl: 'Your student loan. With a Postgraduate Loan too, it can be two lines: add them together.',
};
/** The same, where the payslip with no Hours column prints it its own way. @type {Record<string, string>} */
const WHAT_PLAIN = {
  basic: 'Your contracted hours, annual leave included, and any Peer Training, on two lines: add Basic Pay and Ord Basic Pay @ 1.0 together. Basic Pay is often a minus, so take it off.',
  sat: 'Your rostered Saturdays, at time and a quarter.',
  london: 'Paid every payslip. After an absence there can be two more lines: London Allowance (Abs. payment), a minus, and SSP, the legal minimum for days you were unwell. The three together make this figure.',
  bp: 'The lump sum for a pay rise that was backdated. Add together every line that ends in “(Back Pay)”.',
  pension: 'It comes off your pay before tax, so it’s printed as a minus, at the top of the list.',
};
/** @param {string} k @param {PayslipKind} kind */
export const whatOf = (k, kind) => (kind === 'plain' ? WHAT_PLAIN[k] : undefined) ?? WHAT[k];

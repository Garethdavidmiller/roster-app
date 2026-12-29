// @ts-check
/**
 * paycalc-check-loan.js — "Check Your Payslip", the STUDENT LOAN: which plan the payslip took, and its words. PURE.
 *
 * WHY: a plan chosen wrongly, or never, is far likelier than payroll's mistake (owner, 29 Dec 2026), and nobody knows their plan by heart. Each takes its own
 * amount from the same pay, so the amount says which. NOT EVERY TIME: a Postgraduate Loan now and then takes what a plan does, so both are offered.
 */

import { act, acts, box, nb, next, pair, WHO, why } from './paycalc-check-parts.js';

/** @typedef {{ plan: string, pg: boolean }} Loan  a plan, 'none' for none, and whether a Postgraduate Loan is repaid too
 *  @typedef {{ on: Loan, stopped: string, takes: (l: Loan) => number }} LoanFacts  on — what Your Settings have; stopped — the payslip they say it stopped from, "23 Oct", or ''; takes — what one takes from the pay on this page, whichever they have */

/** @type {Record<string, string>} */
const PLANS = { plan1: 'Plan 1', plan2: 'Plan 2', plan4: 'Plan 4', plan5: 'Plan 5' };
const PG = nb('Postgraduate Loan');
/** @param {Loan} l */
const named = ({ plan, pg }) => (plan in PLANS ? nb(PLANS[plan]) + (pg ? ` with a ${PG}` : '') : `a ${PG}`);
/** …on a button. @param {Loan} l */
const short = ({ plan, pg }) => (plan in PLANS ? nb(PLANS[plan]) + (pg ? ' + Postgraduate' : '') : 'Postgraduate');
/** …and as one word, for what a button does. @param {Loan} l */
export const loanKey = ({ plan, pg }) => plan + (pg ? '+pg' : '');
/** @param {string} key @returns {Loan} */
export const loanOf = key => ({ plan: key.split('+')[0], pg: key.endsWith('+pg') });
/** What was changed, for the note over the next question. @param {Loan} l */
export const loanSaid = l => (loanKey(l) === 'none' ? 'none' : named(l));

/** The loans that take `v` from this pay. One that takes nothing cannot be told from none: only the one they have is kept beside a Postgraduate Loan. A penny either side can move the whole pounds by one, so £1 out counts when nothing takes it exactly. @param {number} v @param {LoanFacts} loan @returns {Loan[]} */
export function loansTaking(v, { on, takes }) {
  const alone = (/** @type {string} */ plan) => takes({ plan, pg: false }), plans = [on.plan in PLANS && !alone(on.plan) ? on.plan : 'none', ...Object.keys(PLANS).filter(p => alone(p) > 0)];
  const all = plans.flatMap(plan => [{ plan, pg: false }, { plan, pg: true }]).filter(l => takes(l) > 0), near = (/** @type {number} */ by) => all.filter(l => Math.abs(takes(l) - v) < by), exact = near(0.005);
  return exact.length ? exact : near(1.005);
}

/** The question. @param {string} name the line's, as the payslip prints it @param {number} money what this page takes @param {boolean} off it is ticked as not taken this time @param {LoanFacts} loan */
export function loanHtml(name, money, off, { stopped }) {
  if (off) return `<p>This page says no student loan was taken this time.</p>${acts(act('withloan', 'It was taken', 'Puts it back'), next)}`;
  if (stopped) return `<p>Your Settings say your student loan stopped from your <strong>${nb(stopped)}</strong> payslip. If yours still has one, change that there.</p>${acts(act('loanstop', 'Open Your Settings'), next)}`;
  return `${money > 0 ? '' : '<p>Your Settings have no student loan.</p>'}${box(`${name} on your payslip (£)`, { none: money > 0 ? 'noloan' : '', hint: 'The amount tells this page which plan it is.' })}`;
}

/** What the amount typed says. @param {number|null} v @param {number} money what this page takes @param {LoanFacts} loan @param {boolean} left the box has been left: half an amount is no plan's @returns {string} */
export function loanWhich(v, money, loan, left) {
  if (!v || v < 0) return '';
  const found = loansTaking(v, loan), same = Math.abs(v - money) < 0.005;
  if (same || found.some(l => loanKey(l) === loanKey(loan.on))) return `<p>${same ? 'That’s the same as this page.' : 'That’s only £1 out, which is rounding.'}</p>${acts(act('count', 'Count it as the same'))}`;
  const use = (/** @type {Loan} */ l, /** @type {string} */ words) => act('plan', words, money ? 'So change Your Settings' : 'Adds it to Your Settings', loanKey(l));
  if (!found.length) return left ? `${why('No plan takes that from the pay on this page, so check the amount.')}${acts(act('loan', 'Open Your Settings'), next)}` : '';
  const mine = act('myloan', money ? `${short(loan.on)} is right` : 'I don’t have a loan', 'So ask about it'), has = money ? named(loan.on) : 'no loan';
  // £1 out counts (loansTaking), so two that are £2 apart can both be found: "the same" was untrue of those.
  const level = found.every(l => Math.abs(loan.takes(l) - loan.takes(found[0])) < 0.005);
  // A button for EACH: three can sit within £1 of each other, and the third was named with no way to choose it.
  if (found.length > 1) return `<p><strong>That could be ${found.map(named).join(', ').replace(/, (?=[^,]*$)/, ' or ')}</strong>: they take ${level ? '' : 'nearly '}the same from this pay. This page has ${has}. Which is right?</p>`
    + `${found.length > 2 ? acts(...found.map(l => use(l, short(l)))) : pair(use(found[0], short(found[0])), use(found[1], short(found[1])))}${acts(mine)}`;
  return `<p><strong>That’s what ${named(found[0])} takes</strong>, and this page has ${has}. Which is right?</p>${pair(use(found[0], money ? `${short(found[0])} is right` : `Use ${short(found[0])}`), mine)}`;
}

/** Left different at the end: whom to ask. @param {LoanFacts} loan */
export const loanAsk = ({ on }) => `If ${loanKey(on) === 'none' ? 'you don’t have a student loan' : `${named(on)} is right`}, ask ${WHO} about it.`;

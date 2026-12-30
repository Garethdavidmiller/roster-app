// @ts-check
/**
 * paycalc-welcome.js — the first-visit welcome's list of the settings an estimate starts from, and its
 * "Mine match — save them" button.
 *
 * WHY: a welcome that only says "check your settings" names none of them, so most never check. It NAMES the grade, tax
 * code, pension and student loan the estimate is priced on, each with one plain sentence, and offers one button to
 * confirm them where they are read.
 *
 * THE RULES (tests: paycalc-welcome.test.mjs, e2e/paycalc-welcome.spec.js):
 *  - THE SAME VALUES SETTINGS SHOWS. Every value is read from the Settings card's own controls (the grade from
 *    `gradeDaysFor`), never from storage or a second default, and repainted on every price.
 *  - NEVER A FIGURE IT DOES NOT HAVE (paycalc.md invariants 1 and 13). A payslip that cannot be priced shows no grade
 *    and no pension figure, nor does a pension box locked because the payslip could not be read ("out of the scheme" is
 *    asked of the timeline, `isPensionOptedOut`, never of the lock). Settings that could not be read show no list, no
 *    button and no "change them"; the welcome says so instead. A blank or unrecognised tax code says the estimate uses
 *    1257L; a blank pension box shows the payslip's default, which the estimate uses.
 *  - NEVER CONFIRM BLIND. The button comes AFTER the list. It runs Save settings itself (`confirmSettings`) and says
 *    what that save says it did — a partial save is never "saved". A warning goes when a later save keeps.
 *  - NO NOTICE WAITS ON IT (owner decision): nothing here gates anything else.
 *
 * Does NOT own: whether the welcome shows (paycalc-settings.js → `paintSettingsForYear`), what is saved
 * (`confirmSettings`).
 */

import { readTaxCode } from './paycalc-calc.js';
import { setStatus } from './status-text.js';
import { parseAmountOrNull } from './number-utils.js';

/** One plain sentence under each setting. */
export const WELCOME_GLOSS = Object.freeze({
  grade:   'Sets your hourly rate.',
  code:    'How much of your pay is tax-free; yours is printed on your payslip.',
  pension: 'Taken before tax; shows as \u201CSmart RPS CR Scheme\u201D.',
  loan:    'Only if your payslip shows a student loan deduction; repaying by direct debit counts as none.',
  unpriced: 'This calculator only has rates for CEA and CES.',
});

/**
 * What the Settings card shows, as the welcome needs it.
 * @typedef {object} WelcomeSettings
 * @property {(string|null)[]} grades  the payslip's grades in order ('cea' | 'ces'; null for a role with no rates)
 * @property {boolean} chosen    the grade is the member's own choice in Settings, not the roster's
 * @property {string}  code      the Tax code box's text
 * @property {boolean} optedOut  not in the scheme on this payslip (the pension timeline, never the box's lock)
 * @property {number|null} pension  the £ the estimate uses — the box's, else the payslip's default — or null when
 *   the box is locked over a payslip that could not be read
 * @property {string}  plan      the Student Loan select's value ('none', 'plan1' …)
 * @property {string}  planName  that option's own words ("Plan 2")
 * @property {boolean} pg        a Postgraduate Loan is ticked
 * @property {boolean} stopped   the loans have stopped being deducted by this payslip (both stop together)
 */

/** @typedef {{ key: 'grade'|'code'|'pension'|'loan', label: string, value: string, gloss: string }} WelcomeLine */

/**
 * The welcome's four lines, in the order a payslip is read. Pure.
 * @param {WelcomeSettings} s
 * @returns {WelcomeLine[]}
 */
export function welcomeDefaults(s) {
  const priced = s.grades.length > 0 && s.grades.every(g => !!g);
  const names = [...new Set(s.grades)].map(g => String(g).toUpperCase());
  const grade = !priced ? 'No rates for your role on this payslip'
    : `${names.join(', then ')} \u2014 ${s.chosen ? 'chosen in Settings' : 'from the roster'}`;

  const read = readTaxCode(s.code);
  const typed = String(s.code ?? '').trim();
  const code = !typed ? 'Not entered \u2014 the estimate uses 1257L'
    : read.recognised ? typed.toUpperCase() : `${typed.toUpperCase()} \u2014 not recognised, so the estimate uses 1257L`;

  const pension = s.optedOut ? 'None \u2014 not in the scheme'
    : priced && s.pension != null ? `\u00A3${s.pension.toFixed(2)} on this payslip`
      : 'Railways Pension Scheme';

  const plan = s.plan && s.plan !== 'none' ? s.planName : '';
  const loans = [plan, s.pg ? 'a Postgraduate Loan' : ''].filter(Boolean);
  const loanWords = loans.length ? loans.join(' and ') : 'None';
  const loan = loans.length && s.stopped ? `${loanWords} \u2014 no longer deducted` : loanWords;

  return [
    { key: 'grade',   label: 'Grade',        value: grade, gloss: priced ? WELCOME_GLOSS.grade : WELCOME_GLOSS.unpriced },
    { key: 'code',    label: 'Tax code',     value: code,  gloss: WELCOME_GLOSS.code },
    { key: 'pension', label: 'Pension',      value: pension, gloss: WELCOME_GLOSS.pension },
    { key: 'loan',    label: 'Student loan', value: loan.charAt(0).toUpperCase() + loan.slice(1), gloss: WELCOME_GLOSS.loan },
  ];
}

/**
 * Read the Settings card's controls as they stand; the grade is the caller's.
 * @param {{ grades: (string|null)[], chosen: boolean, pNum: number|null, optedOut: boolean, pensionDefault: number }} g
 *   optedOut — `isPensionOptedOut(p)`; pensionDefault — `periodDefaultPension(p)`, what a blank box is priced at
 * @returns {WelcomeSettings}
 */
export function readWelcomeSettings({ grades, chosen, pNum, optedOut, pensionDefault }) {
  const input = (/** @type {string} */ id) => /** @type {HTMLInputElement|null} */ (document.getElementById(id));
  const select = (/** @type {string} */ id) => /** @type {HTMLSelectElement|null} */ (document.getElementById(id));
  const amt = input('pensionAmt'), sl = select('studentLoan'), stop = select('slPaidOffFrom');
  // Nothing selected is "not shown", never "No" (paycalc-calc.js → takeHomeInputs).
  const stopFrom = stop && stop.selectedIndex !== -1 ? parseInt(String(stop.value), 10) : NaN;
  const typed = parseAmountOrNull(amt?.value) ?? NaN;   // the estimate's own reader
  // Locked while in the scheme = the payslip could not be read: its figure is unknown, so none is named.
  const pension = amt?.disabled && !optedOut ? null : Number.isFinite(typed) ? typed : pensionDefault;
  const option = sl ? [...sl.options].find(o => o.value === sl.value) : null;   // the chosen plan's own words
  return {
    grades, chosen,
    code: String(input('taxCode')?.value ?? ''),
    optedOut, pension,
    plan: String(sl?.value ?? 'none'),
    planName: String(option?.textContent ?? '').trim(),
    pg: !!input('pgLoanCheck')?.checked,
    stopped: Number.isFinite(stopFrom) && pNum != null && pNum >= stopFrom,
  };
}

/**
 * Paint the list into `#setupDefaults` — or, settings unread, take it, its button and "change them" away, and say why.
 * @param {WelcomeSettings|null} s  null when the settings could not be read
 */
export function paintWelcomeDefaults(s) {
  const list = document.getElementById('setupDefaults');
  if (!list) return;
  for (const id of ['setupDefaults', 'setupConfirmRow', 'setupLeadList', 'setupBannerBody']) {
    const el = document.getElementById(id);
    if (el) el.hidden = !s;
  }
  const unread = document.getElementById('setupLeadUnread');
  if (unread) unread.hidden = !!s;
  if (!s) { list.replaceChildren(); return; }
  const doc = list.ownerDocument;
  list.replaceChildren(...welcomeDefaults(s).map(line => {
    const row = doc.createElement('div');
    row.className = 'sd-row';
    row.dataset.setting = line.key;
    const dt = doc.createElement('dt');
    dt.textContent = line.label;
    const value = doc.createElement('dd');
    value.className = 'sd-value';
    value.textContent = line.value;
    const gloss = doc.createElement('dd');
    gloss.className = 'sd-gloss';
    gloss.textContent = line.gloss;
    row.append(dt, value, gloss);
    return row;
  }));
}

/**
 * "Mine match — save them": Save settings itself, then what that save says it did. Unless refused, the welcome goes, so
 * focus moves to the line — made not live first, so it is read once, as focus. Refused, the welcome and its focus stay,
 * and the live line repeats the Settings card's reason, which may be folded away or far down the page.
 * @param {() => { outcome: 'saved'|'partial'|'refused', line: string }} save  `confirmSettings`, bound by the coordinator
 * @param {string} yearLabel    the tax year being confirmed, "2026/27"
 * @param {() => boolean} [counted]  are the calendar's hours in the estimate already? Asked after the save, so the next step
 *   is never "add your hours" over hours the page has just counted
 */
export function confirmFromWelcome(save, yearLabel, counted = () => false) {
  const { outcome, line: said } = save();
  const line = document.getElementById('setupSaveFeedback');
  if (!line) return;
  const gone = outcome !== 'refused';
  line.classList.toggle('is-ok', outcome === 'saved');
  line.classList.toggle('is-warn', outcome !== 'saved');
  if (gone) line.setAttribute('aria-live', 'off'); else line.removeAttribute('aria-live');
  setStatus(line, outcome === 'saved'
    ? `\u2713 Settings saved for ${yearLabel}. ${counted() ? 'Hours from your calendar are already counted. Next, check them' : 'Next, add your hours'} under Your Hours This Period.` : said);
  if (gone) line.focus({ preventScroll: true });
}

/** A later save of the settings that kept ends the welcome's warning (never its "✓ saved"). */
export function clearWelcomeWarning() {
  const line = document.getElementById('setupSaveFeedback');
  if (line?.classList?.contains('is-warn')) line.textContent = '';
}

/** Take the welcome's line down: the payslip changed, so it is about another moment. */
export function clearWelcomeLine() {
  const line = document.getElementById('setupSaveFeedback');
  if (line) line.textContent = '';
}

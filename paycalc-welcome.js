// @ts-check
/**
 * paycalc-welcome.js — the first-visit welcome's list of the settings an estimate starts from, and its
 * "Mine match — save them" button (Pay Calculator evolution plan, Release 8).
 *
 * WHY IT EXISTS. The welcome said "We've filled in the usual defaults — check your grade and tax code", and
 * named none of them: a member had to find the Settings card (on a desktop ~1,450px below) to learn what
 * the estimate assumed, so most never checked. It now NAMES the grade, the tax code, the pension and the
 * student loan the estimate is priced on, each with one plain sentence (staff-copy.md: Discover → Understand
 * → Act), and offers one button to confirm them where they are read.
 *
 * THE RULES, each one a test in paycalc-welcome.test.mjs and e2e/paycalc-welcome.spec.js:
 *  - THE SAME VALUES SETTINGS SHOWS. Every value is read from the Settings card's own controls (and the grade
 *    from `gradeDaysFor`, which prices the payslip), never from storage or a second default, so the list
 *    cannot disagree with the card beneath it. It is repainted on every price (paycalc-app.js → `calculate`),
 *    so a change in Settings — and the payslip's own pension, painted after the welcome — is followed at once.
 *  - NEVER A FIGURE IT DOES NOT HAVE (paycalc.md invariants 1 and 13). A payslip that cannot be priced shows
 *    no grade and no pension figure (the scheme's name only, as the Settings card's hint names it), nor does a
 *    pension box locked because the payslip could not be read (paycalc-unread.js locks it, so "out of the scheme"
 *    is asked of the pension timeline, `isPensionOptedOut`, never of the lock). Settings that could not be read
 *    show no list, no button and no "change them": the tax code box then holds nothing of the member's
 *    (`loadSettings`), and the welcome says so instead. A blank or unrecognised tax code says the estimate uses
 *    1257L, as the tax line does; a blank pension box shows the payslip's default, which the estimate uses.
 *  - NEVER CONFIRM BLIND (review note 10c). The button comes AFTER the list, whose tax-code line says the code
 *    is printed on your payslip. It runs Save settings itself (`confirmSettings`), so it saves exactly what
 *    that button saves, and says what that save says it did — a partial save is never "saved". A warning it
 *    leaves goes when any later save of the settings keeps (`clearWelcomeWarning`).
 *  - NO NOTICE WAITS ON IT (owner's call 4): nothing here gates anything else.
 *
 * Does NOT own: whether the welcome shows (paycalc-settings.js → `paintSettingsForYear`), what is saved
 * (`confirmSettings`).
 */

import { readTaxCode } from './paycalc-calc.js';
import { setStatus } from './status-text.js';
import { parseSmartFloatOrNull } from './number-utils.js';

/** One plain sentence under each setting (the plan's Appendix C vocabulary). Exported for the tests. */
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
 * The welcome's four lines, in the order a payslip is read: what you are paid at, how it is taxed, what comes
 * off before tax, and the loan. Pure.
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
 * Read the Settings card's controls for the payslip on screen. The grade is the caller's (`gradeDaysFor` and
 * the grade setting live in paycalc-grade-setting.js); everything else is what the card shows now.
 * @param {{ grades: (string|null)[], chosen: boolean, pNum: number|null, optedOut: boolean, pensionDefault: number }} g
 *   optedOut — `isPensionOptedOut(p)`; pensionDefault — `periodDefaultPension(p)`, what a blank box is priced at
 * @returns {WelcomeSettings}
 */
export function readWelcomeSettings({ grades, chosen, pNum, optedOut, pensionDefault }) {
  const input = (/** @type {string} */ id) => /** @type {HTMLInputElement|null} */ (document.getElementById(id));
  const select = (/** @type {string} */ id) => /** @type {HTMLSelectElement|null} */ (document.getElementById(id));
  const amt = input('pensionAmt'), sl = select('studentLoan'), stop = select('slPaidOffFrom');
  // The stop as the card shows it: nothing selected is "not shown", never "No" (paycalc-calc.js → takeHomeInputs).
  const stopFrom = stop && stop.selectedIndex !== -1 ? parseInt(String(stop.value), 10) : NaN;
  const typed = parseSmartFloatOrNull(amt?.value) ?? NaN;   // the estimate's own reader: "151,86" and "12abc" read as it reads them
  // Locked while in the scheme = the payslip could not be read: its own figure is unknown, so none is named.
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
 * Paint the list into `#setupDefaults` — or, settings unread, take the list, its button and "change them" away,
 * and say why in their place.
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
 * The welcome's "Mine match — save them": Save settings itself, then what the member hears — what that save
 * says it did (`confirmSettings`' outcome), never read off the page. Saved, or saved but for a payslip's pension,
 * the welcome goes, so focus would fall to the page: it lands on the line, which is made not live first, so it
 * is read once, as focus. Refused, the welcome stays, focus stays on the button, and the line — live — repeats
 * the Settings card's reason, which may be folded away, or ~1,450px down on a desktop.
 * @param {() => { outcome: 'saved'|'partial'|'refused', line: string }} save  `confirmSettings`, bound by the coordinator
 * @param {string} yearLabel    the tax year being confirmed, "2026/27"
 */
export function confirmFromWelcome(save, yearLabel) {
  const { outcome, line: said } = save();
  const line = document.getElementById('setupSaveFeedback');
  if (!line) return;
  const gone = outcome !== 'refused';
  line.classList.toggle('is-ok', outcome === 'saved');
  line.classList.toggle('is-warn', outcome !== 'saved');
  if (gone) line.setAttribute('aria-live', 'off'); else line.removeAttribute('aria-live');
  setStatus(line, outcome === 'saved'
    ? `\u2713 Settings saved for ${yearLabel}. Next, add your hours under Your Hours This Period.` : said);
  if (gone) line.focus({ preventScroll: true });
}

/** A later save of the settings that kept ends the welcome's warning (never its "✓ saved"). */
export function clearWelcomeWarning() {
  const line = document.getElementById('setupSaveFeedback');
  if (line?.classList?.contains('is-warn')) line.textContent = '';
}

/** Take the welcome's line down — a payslip changed, so what it said is about another moment. */
export function clearWelcomeLine() {
  const line = document.getElementById('setupSaveFeedback');
  if (line) line.textContent = '';
}

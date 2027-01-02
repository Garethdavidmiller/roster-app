// @ts-check
/**
 * paycalc-help.js — the Pay Calculator's `?` panels: what each card's help says.
 *
 * Pure data. Keys match the data-card attribute on each .btn-card-tips in paycalc.html.
 *
 * THE SHAPE IS THE SHARED TIPS PANEL'S (owner decision; tips-lightbox.js). `html` is set with innerHTML, so it may
 * carry <strong>; it is this module's own text, never a member's.
 *
 * Figures and dates are READ from the pay tables (paycalc-calc.js), never typed.
 */

import { TAX_YEARS, GRADES, HPP_PERCENT } from './paycalc-calc.js';
import { currentTaxYear } from './paycalc-periods.js';
import { OTHER_RDW_DEFAULT_MINS } from './other-day.js';

// Says so per grade if the two grades' hours stop matching.
const _ceaContr = GRADES.cea.contr, _cesContr = GRADES.ces.contr;
const CONTRACT_TIP = _ceaContr === _cesContr
    ? `Your contract includes <strong>${_ceaContr} hours per period</strong> at your base rate. You don’t enter those — they’re included automatically as basic pay. (CES and CEA are both ${_ceaContr} hours.)`
    : `Your contract includes your grade’s hours per period at your base rate — <strong>CEA ${_ceaContr}, CES ${_cesContr}</strong>. You don’t enter those — they’re included automatically as basic pay.`;

// WHICH JANUARY CARRIES WHICH YEAR'S PREMIUM is computed, never written: "a January payslip every year" reads as the
// next one, which carries the PREVIOUS year's premium (invariant 4). THIS year is the one holding today's payslip,
// never the newest on the table: next year's is offered before it starts.
const _curTy  = currentTaxYear();
const _prevTy = TAX_YEARS[TAX_YEARS.indexOf(_curTy) - 1] ?? null;
const HPP_WHEN_TIP = 'It is paid as a <strong>single lump sum on the first January payslip after the tax year ends</strong> — '
    + 'it doesn’t appear on any other payslip.'
    + (_prevTy ? `<ul><li>So your January ${_prevTy.hppPaidJan} payslip carries the premium for ${_prevTy.label}, if you worked here then.</li><li>After that, the premium for ${_curTy.label} comes on your January ${_curTy.hppPaidJan} payslip.</li></ul>`
               : ` So the premium for ${_curTy.label} comes on your January ${_curTy.hppPaidJan} payslip.`);

/** @typedef {{ icon: string, html: string, kind?: string }} HelpItem */
/** @typedef {{ heading?: string, items: HelpItem[] }} HelpSection */
/** @type {Record<string, { title: string, icon?: string, guide?: { href: string, label: string }, sections: HelpSection[] }>} */
export const HELP_CONTENT = {
  // THE WHOLE PAGE, IN A MINUTE (owner, 28 Dec 2026): what it is, the steps to a figure, how near that figure comes, and the
  // way to the guide. What one card needs is that card's own panel, below; what a thing IS, and means, is the guide's.
  page: {
    title: 'Pay Calculator',
    icon: '💷',
    guide: { href: './paycalc-guide.html', label: 'Pay Calculator Guide' },
    sections: [
      { heading: 'What it does', items: [
        { icon: '🏦', html: 'Works out your <strong>take-home pay</strong> for one payslip: what should reach your bank after your pension, tax, National Insurance and any student loan. Each payslip covers four weeks.' },
        { icon: '🧾', html: 'It’s an <strong>estimate</strong>. Your payslip is the official figure.' },
      ]},
      { heading: 'How to get your figure', items: [
        { icon: '1️⃣', html: 'Check <strong>Your Settings</strong> against your payslip: your grade, tax code, pension and student loan. Do it once a tax year, or when your tax code changes.' },
        { icon: '2️⃣', html: 'Choose the payslip. The page opens on the one you’re working towards now.' },
        { icon: '3️⃣', html: 'Add the hours that pay extra: Saturdays, Sundays, bank holidays, overtime and rest days worked. <strong>Fill from calendar</strong> does most of it. Your contracted hours are in already.' },
        { icon: '4️⃣', html: 'Read your <strong>estimated take-home</strong>. When the payslip arrives, <strong>Check Your Payslip</strong> compares the two with you.' },
      ]},
      // The £2 is the payslip check's own "same" (paycalc-check.js), which is payroll's rounding.
      { heading: 'How close it comes', items: [
        { icon: '🎯', html: 'Usually <strong>within about £2</strong>, with the right settings, every hour in, and the <strong>Year to Date</strong> figures from the payslip before.' },
        { icon: '⚖️', html: 'Without those figures the tax is rougher, most of all after an unusually high or low payslip.' },
        { icon: '🏖️', html: 'January’s payslip also carries your <strong>Holiday Pay Premium</strong>. This page can only estimate that until the payslip arrives, so expect a bigger gap.' },
        { icon: '🔎', html: 'It counts only what it’s told. A shift left out, or a correction your payslip makes, is a difference you’ll see.' },
      ]},
    ],
  },
  hours: {
    title: 'Your Hours This Period',
    sections: [
      { heading: 'What to enter', items: [
        { icon: '📄', html: CONTRACT_TIP },
        { icon: '💷', html: 'Only enter hours at a <strong>different rate</strong>:<ul><li><strong>Time-and-a-quarter (1.25×)</strong> — rostered Saturdays, bank holidays, overtime, and rest days worked as extra, a Saturday off included.</li><li><strong>Time-and-a-half (1.5×)</strong> — Sundays.</li><li><strong>Triple time (3×)</strong> — Boxing Day.</li></ul>' },
        { icon: '☑️', html: '<strong>None of those on a payslip?</strong> A payslip with only ordinary weekday shifts has nothing to type, because your basic pay is worked out already.<ul><li>Tick <strong>No special-rate hours on this payslip</strong> under the rows, so the payslip counts as entered in <strong>This tax year so far</strong> and your Holiday Pay Premium.</li><li><strong>Fill these from your calendar</strong> ticks it for you on any payslip whose calendar has none. Type hours in later and the tick goes.</li></ul>' },
      ]},
      { heading: 'Sundays, bank holidays and Boxing Day', items: [
        { icon: '☀️', kind: 'rdw', html: 'A Sunday you worked goes in <strong>Sunday Working</strong>, never in Rest Day Working.<ul><li>Sunday is uncontracted, so every Sunday hour is 1.5×, rostered or not, except on 26 December, which is Boxing Day Working.</li><li>Your payslip calls it “RDW Sun&nbsp;1.5”, the one place the two look alike.</li></ul>' },
        { icon: '🏛️', kind: 'al', html: '<strong>Bank holiday rows</strong> appear automatically on a payslip whose dates include one.<ul><li><strong>Bank Holiday Rostered</strong> — contracted shifts on a bank holiday, and a bank holiday swapped for a weekday.</li><li><strong>Bank Holiday Overtime</strong> — hours beyond your rostered shift on a bank holiday, or a rest day on one worked as extra.</li></ul>' },
        { icon: '🎁', kind: 'rdw', html: 'The <strong>Boxing Day Working</strong> row only appears on the January payslip.<ul><li>Boxing Day 3× is for shifts worked on 26 December itself, whatever day of the week it falls on.</li><li>A substitute bank holiday (the weekday given in place of a Christmas Day or Boxing Day that falls at a weekend) is an ordinary bank holiday, never Boxing Day.</li></ul>' },
      ]},
      { heading: 'Filling from your calendar', items: [
        { icon: '🗓️', html: 'If your name is in the roster, the <strong>From your calendar</strong> box at the top of this card shows your special shifts for the payslip — Saturday, Sunday, bank holiday, Bank Holiday Overtime, overtime, Rest Day Working (RDW) and Boxing Day.' },
        { icon: '💾', html: 'Its figures appear in the boxes in gold and count in this estimate straight away, but they are <strong>not saved</strong> yet — <strong>Suggested, not saved</strong> marks them.<ul><li><strong>Fill from calendar</strong>, selecting one of its rows, or typing anything on the payslip saves them.</li><li><strong>Didn’t work one of them?</strong> Type <strong>0</strong> in its hours: the minutes clear too, and it stays 0. A row left empty is filled again the next time you open the payslip.</li><li><strong>Absent from a Rostered Saturday or Bank Holiday Rostered shift?</strong> Leave its hours in: it is paid as if you had worked it.</li><li>Only saved figures count in <strong>This tax year so far</strong>, the Holiday Pay Premium and back pay.</li><li>With values already in, the button reads <strong>Replace with calendar values</strong>: it overwrites them, which can’t be undone. When every figure already matches, there is no button.</li></ul>' },
        // A weekday rest day recorded as an ordinary shift is the ONE swap never guessed; a Saturday or bank holiday
        // swap is predicted, and weekday RDW records are counted (invariant 11).
        { icon: '🔍', html: 'When you’re online, the counts include the shift changes on your calendar — from the weekly roster, or recorded on the Admin page — not just your usual shift pattern.' },
        { icon: '⚠️', html: 'If the card says <strong>⚠ Usual pattern only</strong>, those changes haven’t loaded: the button then fills empty rows only, and leaves figures you’ve entered or saved as they are.' },
        { icon: '🔄', html: 'A rest day you worked counts by how it was recorded.<ul><li>A Saturday or bank holiday recorded as an ordinary shift — a weekday swapped for it — counts as rostered (Rostered Saturday, Bank Holiday Rostered).</li><li>One recorded as Rest Day Working counts as RDW or Bank Holiday Overtime.</li></ul>' },
        { icon: '❓', html: 'One thing it will not guess: a weekday rest day recorded as an ordinary shift.<ul><li>That is usually a swap, which needs nothing here.</li><li>If you came in as extra work, enter the hours in Rest Day Working yourself.</li></ul>' },
      ]},
      { heading: 'Training and other days', items: [
        // Christmas Day and Boxing Day can never be Training or Other days (owner decision), so nothing here routes one
        // to the Boxing Day box.
        { icon: '🎓', kind: 'other', html: 'Training, induction, assessment, team days, union courses and meetings — the <strong>Other</strong> days on your calendar — pay as the day they replace, so one on a normal weekday needs nothing here.<ul><li>The <strong>Peer Training</strong> row is only for days you spent training a colleague.</li></ul>' },
        { icon: '⏱️', kind: 'other', html: `A <strong>training rest-day</strong> pre-fills <strong>${OTHER_RDW_DEFAULT_MINS / 60} hours</strong> as a default — change it to the hours you actually did. It goes into the box the day itself calls for: normally RDW, or <strong>Bank Holiday Overtime</strong> if the day is a bank holiday.` },
        { icon: '➕', kind: 'other', html: 'If training ran past your rostered shift, the extra time is overtime — <strong>Bank Holiday Overtime</strong> on a bank holiday, <strong>Overtime</strong> otherwise. Fill from calendar puts it there when the actual times are on your calendar.' },
      ]},
      { heading: 'Good to know', items: [
        { icon: '✂️', html: 'The <strong>cut-off date</strong> is the last shift date counted on this payslip — shifts <em>on</em> it count. Only shifts <strong>after</strong> it go on the next payslip.' },
        { icon: '⚡', html: 'Each entry updates the estimate and saves as you type. Hours as a decimal are fine: type 7.5 and it becomes 7h 30m.' },
        { icon: '🧾', html: 'When the payslip arrives, the <strong>Check Your Payslip</strong> card compares it with this page.<ul><li>If they match, it lists the hours it counted and asks if any are missing: a shift that isn’t on either matches too.</li><li>If they’re different, it goes down the lines with you, in your payslip’s own words, until you find the one that differs. It’s most often a slip on this page, such as an old tax code or Rest Day Working entered incorrectly.</li><li>A mistake on the payslip is put right on your next one, and it asks you about it then.</li><li>There are two kinds of payslip, one with an Hours column and one without, and it asks which is yours.</li></ul>' },
      ]},
    ],
  },
  settings: {
    title: 'Your Settings',
    sections: [
      { heading: 'Your pay', items: [
        // How a promotion is priced is read here, on demand (invariant 17).
        { icon: '🏷️', html: '<strong>Grade:</strong> CEA = Customer Experience Ambassador, CES = Customer Experience Supervisor.<ul><li><strong>From the roster</strong> (the usual choice) prices each day at the grade you held on it, so a promotion changes your rate from the day it starts, with nothing for you to do.</li><li>Pick CEA or CES yourself only if the roster has your grade wrong or you are acting up, then choose the first payslip it applies to.</li><li>When that ends, pick your usual grade the same way: earlier payslips keep the one you chose.</li></ul>' },
        { icon: '💷', html: `<strong>Hourly rate:</strong> set automatically by your grade — CEA £${GRADES.cea.rate.toFixed(2)}, CES £${GRADES.ces.rate.toFixed(2)}, as payslips print it.<ul><li>A CEA’s pay is worked out at £${GRADES.cea.rate}, so the full breakdown shows that.</li><li>When a pay award is confirmed the new rate applies by itself; older payslips keep the rate you were paid then.</li></ul>` },
        { icon: '🏙️', html: `<strong>London Allowance (£${_curTy.londonAllow.toFixed(2)} a payslip):</strong> a supplement on top of your hourly pay, included for you. Like your hourly rate it <strong>steps when a pay award lands</strong>, and a past payslip keeps the allowance you were paid then.` },
      ]},
      { heading: 'Deductions', items: [
        { icon: '🧾', html: '<strong>Tax code:</strong> HMRC sets it, and it tells payroll how much of your pay is tax-free. Most Marylebone staff are on 1257L.<ul><li><strong>Where it is</strong> — in the middle of your payslip, under Tax Details, or near the top on the right if yours has no Hours column.</li><li><strong>The number</strong> — your tax-free pay for the year without its last digit: 1257L is about £12,570.</li><li><strong>BR</strong> — all of this job’s pay is taxed at 20%, usually because your tax-free pay is used by another job.</li><li><strong>A K code</strong> — tax owed from elsewhere is collected through this job.</li><li><strong>An S in front</strong> — Scottish rates.</li><li><strong>W1, M1 or X after it</strong> — type that too. It means each payslip is taxed on its own, and Year to Date figures are then not used.</li></ul>If you’re unsure, check your payslip, or ask Resources or your manager.' },
        // A typed figure does NOT carry forward: every other payslip takes its own default from PENSION_STEPS.
        { icon: '🏦', html: '<strong>Pension contribution:</strong> your payslip calls this “Smart RPS CR Scheme” — it’s the same thing.<ul><li><strong>Pension is saved separately for each payslip</strong>: the app fills in the usual amount, and moves it when a pay award does.</li><li>If a payslip shows a different figure, type it in while viewing that payslip. It changes that payslip only, so repeat it on each that differs.</li><li>The label next to the field shows which payslip you’re editing.</li></ul>' },
        { icon: '🚫', html: '<strong>Not in the pension scheme:</strong> tick this if you have opted out of or left the Railways Pension Scheme (RPS), then pick the <strong>first payslip with no pension deduction</strong>.<ul><li>Earlier payslips keep the pension they were paid with, so they still match.</li><li>If you rejoin later, untick it while viewing the first payslip that has a deduction again.</li></ul>' },
        { icon: '🎓', html: '<strong>Student loan:</strong> only set a plan if you see a student loan deduction line on your payslip. Your payslip calls it “Student Loans”.<ul><li>If you repay by direct debit (not through your wages), leave this as None.</li><li>If it prints a plan number beside it, choose the matching one. If not, see <strong>Which plan?</strong> below.</li><li>A plan applies to every payslip — if one payslip didn’t deduct it, tick <strong>Student loan was not deducted on this payslip</strong> under Hours → Unusual deductions or corrections.</li></ul>' },
        { icon: '🔢', html: '<strong>Which plan?</strong> It follows where your student finance came from and when your course started.<ul><li><strong>Plan 1</strong> — Northern Ireland, or England or Wales for a course started before September 2012.</li><li><strong>Plan 2</strong> — England for a course started September 2012 to July 2023, or Wales from September 2012.</li><li><strong>Plan 4</strong> — Scotland.</li><li><strong>Plan 5</strong> — England from August 2023. Its repayments only started on 6 April 2026, so it has no effect on 2025/26 payslips.</li></ul>' },
        { icon: '📚', html: '<strong>Postgraduate Loan:</strong> a separate tick, below the plan, for a postgraduate (master’s or doctoral) loan. It is repaid on top of any undergraduate plan, so you can have both.' },
      ]},
    ],
  },
  accuracy: {
    title: 'Year to Date Figures',
    sections: [
      { heading: 'Why they help', items: [
        { icon: '⚖️', html: 'By default, the app divides your tax-free allowance equally across all 13 payslips of the year. That is usually accurate, but can drift after an unusually high or low payslip.' },
        { icon: '🎯', html: 'Entering <strong>Year to Date figures</strong> gives a more accurate estimate, from everything you’ve earned so far this tax year — especially later in the year.' },
      ]},
      { heading: 'Where to find them', items: [
        { icon: '🧾', html: 'Find <strong>“Taxable Pay”</strong> and <strong>“Tax Paid”</strong> in the <strong>Year to Date</strong> box at the bottom left of your payslip, or lower down on the right if yours has no Hours column. There, take the one under Year-to-date, not This Period.' },
        { icon: '🔄', html: 'Update them each time you get a new payslip.' },
        // Say when the figures are NOT used, a code ending W1/M1/X or a misfit (invariant 18), as the chip does.
        { icon: '📌', html: 'The card records <strong>which payslip</strong> the figures came from (it assumes the last payslip already paid — if you copied from a different one, even one about to be paid, choose it).<ul><li>They are used on the payslip <strong>right after</strong> that one only, and a line under its Income Tax says what they changed: usually about the same, and often pounds on a payslip that carries the Holiday Pay Premium or back pay.</li><li>Every other payslip is worked out on its own, as above.</li></ul>' },
        { icon: '⚠️', html: 'They are <strong>not used</strong>:<ul><li>when your tax code ends in W1, M1 or X (each payslip is then taxed on its own), or</li><li>when they don’t fit the tax code in Your Settings — usually because that code differs from the one on the same payslip, or the figures came from a different payslip.</li></ul>The card then reads “not in use” and says why.' },
        { icon: '🏖️', html: 'Your <strong>Taxable Pay</strong> has a second job: it is what the Holiday Pay Premium’s rough estimate reads. <strong>For the premium</strong>, on the card, says whether your premium uses it, on every payslip of that tax year.' },
        { icon: '🏖️', html: 'January payslip with your <strong>Holiday Pay Premium</strong> on it? Enter the confirmed figure in the Holiday Pay Premium card.' },
      ]},
    ],
  },
  hpp: {
    title: 'Holiday Pay Premium (HPP)',
    sections: [
      { heading: 'What it is', items: [
        { icon: '🏖️', html: 'When you take annual leave, Chiltern only pays your <strong>basic contracted rate</strong> — you miss out on overtime, Rest Day Working and Sunday pay for those days.' },
        // ALL overtime, RDW, Sunday, Bank Holiday Overtime and Boxing Day pay counts; only the extra quarter on
        // rostered Saturdays and bank holidays (`_varPayForPeriod`).
        { icon: '➗', html: `To compensate, Chiltern calculate a <strong>Holiday Pay Premium of ${HPP_PERCENT}</strong> (4 weeks’ leave out of 52) of your pay above basic across the whole tax year.<ul><li><strong>Counted</strong> — all of your overtime, Rest Day Working, Sunday, Bank Holiday Overtime and Boxing Day pay, and the extra quarter on rostered Saturdays and bank holidays.</li><li><strong>Not counted</strong> — London Allowance. It’s paid on every payslip, leave included, so it needs no premium.</li></ul>` },
        { icon: '📅', html: HPP_WHEN_TIP },
      ]},
      { heading: 'Using the card', items: [
        // The three labels are the card's own (paycalc.html, #hppModeRow).
        { icon: '🧮', html: `<strong>Where should the estimate come from?</strong> Each year has its own choice; until you make one, a year that has finished with no hours entered here uses the rough estimate.<ul><li><strong>From your payslips in the calculator</strong> is the most accurate — it adds up the hours you’ve entered, as long as your overtime is in them.</li><li><strong>Rough estimate from your Year to Date pay</strong> suits a year with no hours entered here. It is ${HPP_PERCENT} of the part of the Taxable Pay on your Year to Date Figures card above the basic pay and London Allowance you’d expect, after pension.</li><li>That Taxable Pay also holds the premium paid that January, for the year before, so the card asks for it and takes it out first.</li><li>Year to Date figures empty for that year? Once its last payslip can be in your hand, the card takes the Taxable Pay itself.</li><li><strong>Enter the figure yourself</strong> if you already know it.</li></ul>` },
        { icon: '🟢', html: 'On the January payslip that carries it, a <strong>green note</strong> shows the estimated premium. It isn’t added to your take-home until you tick <strong>“Add this to this payslip’s take-home estimate”</strong> on the note.' },
        { icon: '✅', html: 'The card leads with the premium your next January payslip carries, and names its year; the year after it is behind its own button.' },
        { icon: '🧾', html: 'Once that payslip arrives, type its <strong>Holiday Pay Premium</strong> under “When your payslip arrives” — the estimate stays beside it, with the difference.' },
      ]},
    ],
  },
  backpay: {
    title: 'Pay Rise Back Pay',
    sections: [
      { heading: 'How it works', items: [
        { icon: '📈', html: 'Use this when a pay award is <strong>backdated to 1 April</strong>. Chiltern calculate the rate difference across every payslip since April, then pay the total on one payslip.' },
        // The CES rate before the 2025/26 award is not on record, so that box stays blank and editable (invariant 1).
        { icon: '🔒', html: 'For a <strong>confirmed</strong> award the old and new rates come from the record and are locked, and the lump lands on the right payslip automatically.<ul><li>A rate the app has no record of — the CES rate before the 2025/26 award — is left blank for you to type from an old payslip.</li><li>A future award that’s agreed but not yet on payslips shows an estimate you can adjust.</li></ul>' },
        { icon: '✂️', html: 'Once the payslip it lands on <strong>arrives</strong>, you can instead enter the exact amount printed on it, including for the current year’s award. That is from its cut-off date (the ✂️ on your calendar — the last day the payslip counts), before payday.' },
        // April's small row reads as wrong without this.
        { icon: '📅', html: 'April’s payslip is mostly March’s shifts, so this estimate counts <strong>only its days from 1 April</strong> — its row in <strong>Breakdown by payslip</strong> says how many.' },
        { icon: '💷', html: 'The payslip the award is paid on already pays the new rate, so it is not one of the backdated months.' },
        { icon: '⚙️', html: 'Your Settings hourly rate updates by itself once an award is confirmed.' },
      ]},
      { heading: 'On your payslip', items: [
        { icon: '🟢', html: 'The back pay isn’t added to any payslip until you choose. On the payslip it’s due to land, a <strong>green note</strong> appears — tick <strong>“Add this lump sum to this payslip’s take-home estimate”</strong> to include it.' },
        // Payroll taxes cumulatively, so a lump reaches a higher rate only if the year's pay does (not on a week 1 /
        // month 1 code); without Year to Date figures this calculator prices the payslip on its own.
        { icon: '🧾', html: 'Tax and National Insurance come off the lump like any pay, so you receive less than the figure shown here.<ul><li>On most tax codes payroll works your tax out over the whole year so far, so the lump only reaches a higher tax rate if your pay for the year does.</li><li>On a week 1 or month 1 code (W1, M1 or X) it is taxed with that payslip alone.</li><li>With Year to Date figures entered from the payslip before it, this calculator does the same; without them it works that payslip out on its own and may show more tax on the lump than payroll takes.</li></ul>' },
        { icon: '🧩', html: 'On the payslip itself the back pay may not be one line: it can be spread across several, such as Basic Pay, Overtime, RDW and the London Allowance.<ul><li>On a payslip with no Hours column, each of those lines ends in “(Back&nbsp;Pay)”.</li><li>Add them together and type the total under <strong>Enter the amount from your payslip</strong>: the estimate stays beside it, with the difference.</li></ul>' },
      ]},
    ],
  },
};

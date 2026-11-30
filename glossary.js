// @ts-check
/**
 * glossary.js — "Glossary": the roster words a newcomer meets before anybody explains them, one
 * line each, and the one test of whether a piece of help text uses one.
 *
 * WHY (owner, 26 Nov 2026). The app's words are the railway's: RDW, AL, Spare, a pay cut-off, a lieu day, Year
 * to Date. Each page explains its own, where it uses it, and a colleague who meets one somewhere else — at 22:00
 * on a late turn, with nobody to ask — had nowhere to look it up (CLAUDE.md → "Plain English that TEACHES").
 * So the words are defined ONCE, here, and shown in the page's own `?` panel (tips-lightbox.js): from the
 * drawer's Reference zone, and from the foot of any `?` panel whose text uses one of them.
 *
 * ── RULES AN EDIT CAN BREAK ─────────────────────────────────────────────────────────────────────
 *
 * 1. **One line each, in the app's own words.** Each line was taken from what the app already says where the
 *    word appears (the badge key, the day-detail panel, the Christmas rules, the Pay Calculator), so the glossary
 *    cannot teach a second meaning. Change a meaning there and here together.
 * 2. **No pay rate, no allowance figure.** Those live in `docs/PAYCALC_REFERENCE.md` and `al-contract.js` alone; a
 *    copy here would be the stale one. Say what a word MEANS, not what it is worth.
 * 3. **`mentionsGlossaryTerm` is what puts the link on a panel**, so a term added here is found in every panel
 *    without touching one. Its tests are glossary.test.mjs.
 */

/** @typedef {{ term: string, full?: string, group: string, icon: string, line: string }} GlossaryEntry */

/**
 * The panel's headings, in order (owner, 28 Nov 2026: 17 words in one list made HPP or CEA hard to find). Each entry
 * names its own, and the panel draws one section per heading, in this order (tips-lightbox.js).
 */
export const GLOSSARY_GROUPS = Object.freeze(['Days on your calendar', 'Pay', 'Grades and rosters', 'Travel']);

/**
 * The words, by heading, each heading in the order a newcomer meets them. `term` is the word as the app writes it;
 * `full` the words a short form stands for, shown with it ("RD — Rest day"), so a line never opens on a second
 * colon. @type {ReadonlyArray<GlossaryEntry>}
 */
export const GLOSSARY = Object.freeze(/** @type {GlossaryEntry[]} */ ([
    { group: 'Days on your calendar', term: 'Early, Late, Night', icon: '\u2600\ufe0f', line: 'A shift named by its start: Early from 04:00 to 10:59, Late from 11:00 to 20:59, Night from 21:00 to 03:59.' },
    { group: 'Days on your calendar', term: 'Turn', icon: '\ud83d\udd52', line: 'Another word for a shift, as in the late turn or your usual turn.' },
    { group: 'Days on your calendar', term: 'RD', full: 'Rest day', icon: '\ud83c\udfe0', line: 'A day off in your roster pattern.' },
    // A Sunday worked is Rest Day Working too: Sundays are not contracted (CLAUDE.md; the payslip's "RDW Sun 1.5").
    { group: 'Days on your calendar', term: 'RDW', full: 'Rest Day Working', icon: '\ud83d\udcbc', line: 'A shift worked on one of your rest days or on a Sunday, paid as overtime.' },
    // SUNDAY_FORBIDDEN_TYPES (override-utils.js): no leave and no absence on a Sunday; a worked Sunday is RDW.
    { group: 'Days on your calendar', term: 'Sunday', icon: '\ud83d\udcc5', line: 'Not a contracted day: leave and absences are not recorded on one, and a Sunday worked is paid as Rest Day Working.' },
    { group: 'Days on your calendar', term: 'AL', full: 'Annual Leave', icon: '\ud83c\udfd6\ufe0f', line: 'A day of holiday taken from your yearly allowance.' },
    // "Absent", never "sick" (CLAUDE.md): the reason is never stored, and the line says so.
    { group: 'Days on your calendar', term: 'Absent', icon: '\ud83e\ude91', line: 'A day recorded as away from work, for any reason; the app keeps the day, never the reason.' },
    // Not every Spare day is worked: a CEA or CES Spare week is four shifts, set nearer the time (newlink-tips.js;
    // admin-tips.js, "a whole Spare week off uses 4 days, not 6"). A Dispatcher's Spare days are not counted that way.
    { group: 'Days on your calendar', term: 'Spare', icon: '\ud83d\udccb', line: 'On standby: your shift for that day is set nearer the time; a CEA or CES Spare week works four of its days.' },
    // resolveOtherPay (other-day.js): as the day underneath, and on a rest day as Rest Day Working.
    { group: 'Days on your calendar', term: 'Other', icon: '\ud83c\udff7\ufe0f', line: 'Training, induction, an assessment, a team day, union duties or a meeting, paid as the shift it replaces or, on a rest day, as RDW.' },
    // al-swapped-days.js: a rest day with a working day swapped onto it counts for leave; Admin's "record a swap with a colleague".
    { group: 'Days on your calendar', term: 'Swap', icon: '\ud83d\udd04', line: 'A shift exchanged with a colleague, or a working day moved onto a rest day; leave on a swapped day uses your allowance.' },
    { group: 'Days on your calendar', term: 'BH', full: 'Bank holiday', icon: '\ud83c\udfdb\ufe0f', line: 'A public holiday; hours worked on one are paid at a higher rate.' },
    // christmas-leave.js; admin-tips.js: from 2026 somebody due at work on either day is shown on leave, at no cost.
    { group: 'Days on your calendar', term: 'Christmas leave', icon: '\ud83c\udf84', line: 'From 2026, Christmas Day and Boxing Day are shown as leave if your pattern has you at work, without using your allowance.' },
    // Earned by working Boxing Day when the pattern had you at work (`boxingDayLieuDays`, christmas-leave.js); held in
    // that December's allowance or the next year's (`boxingDayLieuYear`, al-entitlement.js), so the line names no year.
    // A Dispatcher's days for bank holidays worked are the roster clerks' figure, not counted (`lieuDays`, al-contract.js).
    { group: 'Days on your calendar', term: 'Lieu day', icon: '\ud83c\udf81', line: 'A day of leave added for working Boxing Day when due at work, or, for a Dispatcher, a bank holiday worked, as the roster clerks record it.' },
    { group: 'Pay', term: 'Pay cut-off', icon: '\u2702\ufe0f', line: 'The last day of shifts paid on the coming payday; shifts after it are paid on the payday after that.' },
    { group: 'Pay', term: 'Year to Date', icon: '\ud83d\udcca', line: 'The running totals on your payslip since the tax year began on 6\u00a0April, such as Taxable Pay and Tax\u00a0Paid.' },
    // The Pay Calculator's header (owner, 28 Nov 2026); paycalc-calc.js: January 2027 carries 2025/26's premium.
    { group: 'Pay', term: 'HPP', full: 'Holiday Pay Premium', icon: '\ud83d\udcb7', line: 'Extra pay for the overtime and rest-day pay your annual leave missed, paid each January for the tax year before.' },
    // The Pay Calculator's back-pay header, in the Glossary's plain form (no contractions).
    { group: 'Pay', term: 'Back pay', icon: '\ud83d\udcc8', line: 'When a pay rise is backdated, what you are owed for the months already worked, paid as one lump on one payslip.' },
    // paycalc-help.js: "a supplement paid alongside your hourly pay … paid every payslip anyway, including while you're on leave".
    { group: 'Pay', term: 'London Allowance', icon: '\ud83c\udfd9\ufe0f', line: 'A fixed supplement paid with your hourly pay on every payslip, including while you are on leave.' },
    { group: 'Pay', term: 'Tax code', icon: '\ud83d\udd22', line: 'The code on your payslip that tells payroll how much of your pay is tax-free; the Pay Calculator explains each kind.' },
    { group: 'Pay', term: 'NI', full: 'National Insurance', icon: '\ud83e\uddfe', line: 'A deduction taken with tax from your pay, which counts towards your State Pension.' },
    // paycalc-help.js / paycalc-guide.html: "Smart RPS CR Scheme", taken off first, so tax, NI and student loan are on less.
    { group: 'Pay', term: 'Pension', icon: '\ud83c\udfe6', line: 'Your railway pension, shown on your payslip as Smart RPS CR Scheme; it comes off first, so less of your pay is taxed.' },
    { group: 'Pay', term: 'Student loan', icon: '\ud83c\udf93', line: 'Repayments taken from your pay when a student loan deduction line is on your payslip; the plan number is printed there.' },
    { group: 'Grades and rosters', term: 'CEA', full: 'Customer Experience Ambassador', icon: '\ud83e\udeaa', line: 'A station grade, with its own roster and pay rate.' },
    { group: 'Grades and rosters', term: 'CES', full: 'Customer Experience Supervisor', icon: '\ud83e\udeaa', line: 'The supervisors\u2019 grade, with its own roster and pay rate.' },
    // The owner's words (28 Nov 2026): "A dispatcher dispatches trains."
    { group: 'Grades and rosters', term: 'Dispatcher', icon: '\ud83e\udeaa', line: 'The grade that dispatches trains, with its own roster.' },
    // The owner (28 Nov 2026): a contract once given to staff needed for tourists, gradually merged into the main CEA grade.
    // Its allowance differs (al-contract.js), but no figure is said here (rule 2).
    { group: 'Grades and rosters', term: 'Bilingual contract', icon: '\ud83d\udde3\ufe0f', line: 'A CEA contract once given to staff who could help tourists in another language, now being merged into the main CEA grade.' },
    // newlink-tips.js's own definition (rule 1).
    { group: 'Grades and rosters', term: 'Link', icon: '\ud83d\udd01', line: 'The set of weeks everyone on a roster works through in turn, one week each, then on to the next.' },
    // newlink-tips.js's "The weeks" panel, word for word.
    { group: 'Grades and rosters', term: 'Cover week', icon: '\ud83d\udccb', line: 'A Spare week: four shifts between Monday and Saturday, set nearer the time, to cover leave and absence.' },
    // fip-guide.html's opening line.
    { group: 'Travel', term: 'FIP', icon: '\ud83c\udf0d', line: 'Your European rail travel benefit as railway staff: discounted or free travel on most European national rail networks.' },
]).map(e => Object.freeze(e)));

/** How an entry's word is shown: the short form with what it stands for, "RD — Rest day". @param {GlossaryEntry} e */
export const glossaryLabel = (e) => e.full ? `${e.term} \u2014 ${e.full}` : e.term;

/** The panel's own title — the drawer row's words, and with no emoji: it is the dialog's name, read out (tips-content.test.mjs). */
export const GLOSSARY_TITLE = 'Glossary';

/**
 * How each word is written where it is used. The short forms count only in capitals, as whole words: "al" inside
 * a word is not AL, "spare" and "absent" in a sentence are the ordinary words, and RD inside RDW is not RD. The rest
 * in any case ("pay cut-off", "a lieu day", "year to date"), with "Annual Leave", "Rest Day Working", "bank holiday"
 * and "Holiday Pay Premium" the long forms of AL, RDW, BH and HPP. A link is "the link" or "today’s link", never a
 * bare "link": "a new link" to a file is a web address (operations-tips.js). Early, Late, Night and Other are not
 * looked for: each is an ordinary word at the start of a sentence.
 */
const SHORT_FORMS = /\b(?:RDW|RD|AL|BH|HPP|CEA|CES|NI|FIP|Spare|Absent)\b/;
const WORDS = /Rest Day Working|\brest days?\b|\bannual leave\b|\bbank holidays?\b|Holiday Pay Premium|\bpay cut-off\b|\blieu\b|\byear to date\b|\bdispatchers?\b|\bcover weeks?\b|\b(?:the|today[’']s) (?:new )?link\b|\bswap(?:s|ped)?\b|\bbilingual\b|\bChristmas leave\b|\b(?:early|late|night|usual) turn\b|\bback pay\b|\bLondon Allowance\b|\btax code\b|\bNational Insurance\b|\bstudent loan\b/i;   // "pay cut-off": Overtime's "cut-off" is its deadline (26 Nov 2026)

/**
 * Does this text use a word the glossary defines? Markup is ignored, so a word inside a tag's attribute is not
 * a mention. @param {string} text @returns {boolean}
 */
export function mentionsGlossaryTerm(text) {
    const words = String(text ?? '').replace(/<[^>]*>/g, ' ');
    return SHORT_FORMS.test(words) || WORDS.test(words);
}

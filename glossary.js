// @ts-check
/**
 * glossary.js — "Glossary": the roster words a newcomer meets before anybody explains them, one line each, and the one
 * test of whether a piece of help text uses one.
 *
 * WHY (owner decision): a colleague who meets RDW or a lieu day at 22:00 on a late turn has nobody to ask (CLAUDE.md →
 * "Plain English that TEACHES"). The words are defined ONCE, here, and shown in the page's own `?` panel
 * (tips-lightbox.js): from the drawer's Reference zone, and from the foot of any `?` panel whose text uses one.
 *
 * ── RULES AN EDIT CAN BREAK ──
 * 1. **One line each, in the app's own words** — what the app already says where the word appears, so the glossary
 *    cannot teach a second meaning. Change a meaning there and here together.
 * 2. **No pay rate, no allowance figure.** Those live in `docs/PAYCALC_REFERENCE.md` and `al-contract.js` alone. Say
 *    what a word MEANS, not what it is worth.
 * 3. **`mentionsGlossaryTerm` is what puts the link on a panel**, so a term added here is found in every panel. Tests:
 *    glossary.test.mjs.
 */

import { COVER_WEEK_WORDS } from './shift-words.js';

/**
 * @typedef {{ term: string, full?: string, group: string, kind?: string, icon: string, line: string, also?: string, match?: ReadonlyArray<RegExp> }} GlossaryEntry
 *   kind — the kind of day it is (`.pn-k--<kind>`, shared-header.css), or `pay` or `travel`: its colour; none for a plain word
 *   also — words somebody might type for it, never shown
 *   match — how the word is written where it is used, for `mentionsGlossaryTerm`; none for a word that is not looked for
 */

/**
 * The panel's headings, in order (owner decision: one long list makes HPP or CEA hard to find).
 */
export const GLOSSARY_GROUPS = Object.freeze(['Days on your calendar', 'Pay', 'Grades and rosters', 'Travel']);

/**
 * The words, by heading, each in the order a newcomer meets them. `term` is the word as the app writes it; `full` what
 * a short form stands for ("RD — Rest day"), so a line never opens on a second colon.
 * @type {ReadonlyArray<GlossaryEntry>}
 */
export const GLOSSARY = Object.freeze(/** @type {GlossaryEntry[]} */ ([
    { group: 'Days on your calendar', term: 'Early, Late, Night', icon: '\u2600\ufe0f', line: 'A shift named by its start: Early from 04:00 to 10:59, Late from 11:00 to 20:59, Night from 21:00 to 03:59.' },
    { group: 'Days on your calendar', term: 'Turn', icon: '\ud83d\udd52', line: 'Another word for a shift, as in the late turn or your usual turn.', match: [/\b(?:early|late|night|usual) turn\b/i] },
    { group: 'Days on your calendar', term: 'RD', full: 'Rest day', icon: '\ud83c\udfe0', kind: 'rest', line: 'A day off in your roster pattern.', match: [/\bRD\b/, /\brest days?\b/i] },
    // A Sunday worked is Rest Day Working too: Sundays are not contracted.
    { group: 'Days on your calendar', term: 'RDW', full: 'Rest Day Working', icon: '\ud83d\udcbc', kind: 'rdw', line: 'A shift worked on one of your rest days or on a Sunday, paid as overtime.', match: [/\bRDW\b/, /Rest Day Working/] },
    // SUNDAY_FORBIDDEN_TYPES (override-utils.js).
    { group: 'Days on your calendar', term: 'Sunday', icon: '\ud83d\udcc5', line: 'Not a contracted day: leave and absences are not recorded on one, and a Sunday worked is paid as Rest Day Working.', match: [/\bSundays\b/i, /\bon a Sunday\b/i, /\ba Sunday (?:worked|shift)\b/i] },
    // Overtime is the extra on a day already worked; a whole day worked on a rest day is RDW (paycalc-help.js).
    { group: 'Days on your calendar', term: 'Overtime', icon: '\u23f1\ufe0f', kind: 'ot', line: 'Extra hours on a day you were already due in; a whole shift on a rest day or a Sunday is Rest Day Working instead.', match: [/\bovertime\b/i] },
    { group: 'Days on your calendar', term: 'AL', full: 'Annual Leave', icon: '\ud83c\udfd6\ufe0f', kind: 'al', line: 'A day of holiday taken from your yearly\u00a0allowance.', match: [/\bAL\b/, /\bannual leave\b/i] },
    // "Absent", never "sick" (CLAUDE.md): the reason is never stored, and the line says so.
    { group: 'Days on your calendar', term: 'Absent', icon: '\ud83e\ude91', kind: 'sick', line: 'A day recorded as away from work, for any reason; the app keeps the day, never the reason.', also: 'sick sickness unwell ill', match: [/\bAbsent\b/] },
    // Not every Spare day is worked: a CEA or CES Spare week is four shifts, set nearer the time (newlink-tips.js). A
    // Dispatcher's Spare days are not counted that way.
    { group: 'Days on your calendar', term: 'Spare', icon: '\ud83d\udccb', kind: 'spare', line: 'On standby: your shift for that day is set nearer the time; a CEA or CES Spare week works four of its days.', match: [/\bSpare\b/] },
    // resolveOtherPay (other-day.js).
    { group: 'Days on your calendar', term: 'Other', icon: '\ud83c\udff7\ufe0f', kind: 'other', line: 'Training, induction, an assessment, a team day, union duties or a meeting, paid as the shift it replaces or, on a rest day, as RDW.' },
    // al-swapped-days.js: a rest day with a working day swapped onto it counts for leave.
    { group: 'Days on your calendar', term: 'Swap', icon: '\ud83d\udd04', line: 'A shift exchanged with a colleague, or a working day moved onto a rest day; leave on a swapped day uses your\u00a0allowance.', match: [/\bswap(?:s|ped)?\b/i] },
    { group: 'Days on your calendar', term: 'BH', full: 'Bank holiday', icon: '\u2b50', kind: 'al', line: 'A public holiday; hours worked on one are paid at a higher rate.', match: [/\bBH\b/, /\bbank holidays?\b/i] },
    // christmas-leave.js: never on a Sunday (`isChristmasDueByPattern`'s rule 2; the Staff Guide says so too).
    { group: 'Days on your calendar', term: 'Christmas leave', icon: '\ud83c\udf84', kind: 'al', line: 'From 2026, Christmas Day and Boxing Day show as leave if your pattern has you at work (never on a Sunday), without using your\u00a0allowance.', match: [/\bChristmas leave\b/i] },
    // Held in that December's allowance or the next year's (`boxingDayLieuYear`, al-entitlement.js), so the line names
    // no year. A Dispatcher's days for bank holidays worked are the roster clerks' figure (`lieuDays`, al-contract.js).
    { group: 'Days on your calendar', term: 'Lieu day', icon: '\ud83c\udf81', kind: 'al', line: 'A day of leave added for working Boxing Day when due at work, or, for a Dispatcher, a bank holiday worked, as the roster clerks record it.', match: [/\blieu\b/i] },
    { group: 'Pay', term: 'Pay cut-off', icon: '\u2702\ufe0f', kind: 'pay', line: 'The last day of shifts paid on the coming payday; shifts after it are paid on the payday after that.', match: [/\bpay cut-off\b/i] },
    { group: 'Pay', term: 'Basic pay', icon: '\ud83d\udcb7', kind: 'pay', line: 'Your contracted hours at your hourly rate, before overtime and the extra paid for weekends and bank holidays.', match: [/\bbasic (?:pay|rate)\b/i] },
    // Pension comes off first, so this is the figure tax is worked out on (paycalc-help.js).
    { group: 'Pay', term: 'Taxable Pay', icon: '\ud83e\uddee', kind: 'pay', line: 'Your pay after your pension comes off, which your tax is worked out on; your payslip shows it for the year so far.', match: [/\bTaxable Pay\b/i] },
    { group: 'Pay', term: 'Year to Date', icon: '\ud83d\udcca', kind: 'pay', line: 'The running totals on your payslip since the tax year began on 6\u00a0April, such as Taxable Pay and Tax\u00a0Paid.', also: 'ytd', match: [/\byear to date\b/i] },
    // The Pay Calculator's header (owner decision); January 2027 carries 2025/26's premium (paycalc-calc.js).
    { group: 'Pay', term: 'HPP', full: 'Holiday Pay Premium', icon: '\ud83c\udfd6\ufe0f', kind: 'pay', line: 'A yearly top-up, because annual leave is paid at your basic rate; it is paid each January for the tax year before.', match: [/\bHPP\b/, /Holiday Pay Premium/i] },
    // The Pay Calculator's back-pay header, in plain form.
    { group: 'Pay', term: 'Back pay', icon: '\ud83d\udcc8', kind: 'pay', line: 'When a pay rise is backdated, what you are owed for the months already worked, paid as one lump on one payslip.', match: [/\bback pay\b/i] },
    // paycalc-help.js.
    { group: 'Pay', term: 'London Allowance', icon: '\ud83c\udfd9\ufe0f', kind: 'pay', line: 'A fixed supplement paid with your hourly pay on every payslip, including while you are on leave.', match: [/\bLondon Allowance\b/i] },
    { group: 'Pay', term: 'Tax code', icon: '\ud83d\udd22', kind: 'pay', line: 'The code on your payslip that tells payroll how much of your pay is tax-free; the Pay Calculator explains each kind.', match: [/\btax code\b/i] },
    { group: 'Pay', term: 'NI', full: 'National Insurance', icon: '\ud83e\uddfe', kind: 'pay', line: 'A deduction taken with tax from your pay, which counts towards your State Pension.', match: [/\bNI\b/, /\bNational Insurance\b/i] },
    // Taken off first, so tax, NI and student loan are worked out on less (paycalc-help.js).
    { group: 'Pay', term: 'Pension', icon: '\ud83c\udfe6', kind: 'pay', line: 'Your railway pension, shown on your payslip as Smart RPS CR Scheme; it comes off first, so less of your pay is taxed.', match: [/\bpension\b/i] },
    { group: 'Pay', term: 'Student loan', icon: '\ud83c\udf93', kind: 'pay', line: 'Repayments payroll takes from your pay for a student loan; your plan depends on where your finance came from and when you started.', match: [/\bstudent loan\b/i] },
    { group: 'Grades and rosters', term: 'CEA', full: 'Customer Experience Ambassador', icon: '\ud83e\udeaa', line: 'A station grade, with its own roster and pay rate.', match: [/\bCEA\b/] },
    { group: 'Grades and rosters', term: 'CES', full: 'Customer Experience Supervisor', icon: '\ud83e\udeaa', line: 'The supervisors\u2019 grade, with its own roster and pay rate.', match: [/\bCES\b/] },
    // The owner's words: "A dispatcher dispatches trains."
    { group: 'Grades and rosters', term: 'Dispatcher', icon: '\ud83e\udeaa', line: 'The grade that dispatches trains, with its own roster.', match: [/\bdispatchers?\b/i] },
    // The owner: a contract once given to staff needed for tourists, gradually merged into the main CEA grade. Its
    // allowance differs (al-contract.js), but no figure is said here (rule 2).
    { group: 'Grades and rosters', term: 'Bilingual contract', icon: '\ud83d\udde3\ufe0f', line: 'A CEA contract once given to staff who could help tourists in another language, now being merged into the main CEA grade.', match: [/\bbilingual\b/i] },
    // The pattern before any change (`getBaseShift`), the words Admin and the day panel use for it (owner decision).
    { group: 'Grades and rosters', term: 'Base roster', icon: '\ud83d\udcc6', line: 'Your usual pattern of shifts and rest days, before leave, an absence or any other change to a day.', match: [/\bbase roster\b/i] },
    // As the Calendar shows it, "CEA Week 6" (calendar-renderer.js). A fixed pattern has no number.
    { group: 'Grades and rosters', term: 'Week number', icon: '\ud83d\uddd3\ufe0f', line: 'Which week of your roster you are on, such as Week 6; each has its own shifts, and you move to the next one every Sunday.', match: [/\bweek number\b/i, /\bWeek \d+\b/] },
    // newlink-tips.js's own definition.
    { group: 'Grades and rosters', term: 'Link', icon: '\ud83d\udd01', line: 'The set of weeks everyone on a roster works through in turn, one week each, then on to the next.', match: [/\b(?:the|today[’']s) (?:new )?link\b/i] },
    // newlink-tips.js's "The weeks" panel.
    { group: 'Grades and rosters', term: 'Cover week', icon: '\ud83e\udd1d', kind: 'spare', line: `A Spare week: ${COVER_WEEK_WORDS}`, match: [/\bcover weeks?\b/i] },
    // fip-guide.html's opening line.
    { group: 'Travel', term: 'FIP', icon: '\ud83c\udf0d', kind: 'travel', line: 'Your European rail travel benefit as railway staff: discounted or free travel on most European national rail networks.', match: [/\bFIP\b/] },
]).map(e => Object.freeze(e)));

/** How an entry's word is shown: the short form with what it stands for, "RD — Rest day". @param {GlossaryEntry} e */
export const glossaryLabel = (e) => e.full ? `${e.term} \u2014 ${e.full}` : e.term;

/** @param {string} s */
const words = s => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f’']/g, '').split(/[^\p{L}\p{N}]+/u).filter(Boolean);

/** Words whose ending is part of them: "training" is not a train. */
const WHOLE = new Set(['training', 'meeting', 'morning', 'evening', 'during', 'news']);
/**
 * A word without its ending, so "swapped" and "swaps" are "swap", and "changed" is "change". Both sides are cut the same
 * way, so what is left need not be a word. The menu's search uses it too (nav-search-match.js, which every page does not load). @param {string} w
 */
export function stem(w) {
    if (WHOLE.has(w) || w.length < 4) return w;
    const cut = w.replace(/(?<=\w{3})(?:ings?|ed)$/, '').replace(/(?<=[^s]{3})s$/, '');
    return cut.replace(/(?<=\w{2})([bdglmnprt])\1$/, '$1').replace(/(?<=\w{3})e$/, '').replace(/(?<=\w{3})y$/, 'i');   // “earlies” and “early” end alike
}

const LITTLE = new Set(['in', 'of', 'the', 'a', 'to', 'for', 'on']);

/**
 * The words a reader's typing finds: `named` where every word typed begins a word of the entry's own name, or is one with another ending (“rest days”, “swaps”:
 * the app writes the plurals itself, and they found nothing), `mentioned` where its meaning is needed too. "al" is Annual Leave first, then the entries that speak of an allowance.
 * @param {string} typed @returns {{ named: GlossaryEntry[], mentioned: GlossaryEntry[] }}
 */
export function findInGlossary(typed) {
    const all = words(typed), asked = all.some(w => !LITTLE.has(w)) ? all.filter(w => !LITTLE.has(w)) : all;   // “days in lieu” is the lieu day
    const has = (/** @type {string} */ text) => { const said = words(text); return asked.length > 0 && asked.every(w => said.some(s => s.startsWith(w) || stem(s) === stem(w))); };
    const isNamed = (/** @type {GlossaryEntry} */ e) => has(`${e.term} ${e.full ?? ''} ${e.also ?? ''}`);
    return {
        named: GLOSSARY.filter(isNamed),
        mentioned: GLOSSARY.filter(e => !isNamed(e) && has(`${e.term} ${e.full ?? ''} ${e.also ?? ''} ${e.line}`)),
    };
}

/** The panel's title — the drawer row's words, with no emoji: it is the dialog's name, read out. */
export const GLOSSARY_TITLE = 'Glossary';

/**
 * Does this text use a word the glossary defines? Markup is ignored. Each entry's `match` is how its word is WRITTEN
 * WHERE IT IS USED: short forms only in capitals and as whole words ("spare" and "absent" in a sentence are ordinary
 * words, and RD inside RDW is not RD), the rest in any case. "the link" or "today’s link", never a bare "link", which
 * may be a web address; a Sunday as the rule ("Sundays"), never a date; "pay cut-off", not "cut-off". Early, Late,
 * Night and Other are not looked for: each is an ordinary word.
 * @param {string} text @returns {boolean}
 */
export function mentionsGlossaryTerm(text) {
    const words = String(text ?? '').replace(/<[^>]*>/g, ' ');
    return GLOSSARY.some(e => (e.match ?? []).some(re => re.test(words)));
}

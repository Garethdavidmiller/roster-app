// @ts-check
/**
 * paycalc-check-html.js — "Check Your Payslip", the words and the markup. Pure: a view in (paycalc-check.js), an HTML
 * string out; the card finds each control by its `data-` name. The pieces are paycalc-check-parts.js; what an EARLIER payslip got wrong, paycalc-check-owed-html.js.
 *
 * NEVER: guess why a line differs; name a payslip line nobody has seen on one; say anything in red; put a £ in the note, which
 * leaves the member's phone; call a match an all-clear (paycalc-check.js rule 8). THE TAX CODE COMES BEFORE THE YEAR TO DATE FIGURES, always (owner): a wrong code makes them worse.
 */

import { fmt, decimalToHM, listWords, plural, HOURS_LABELS } from './paycalc-format.js';
import { fmtHrsMins } from './paycalc-breakdown.js';
import { act, acts, agrees, box, claimWords, dec, face, had, hads, lead, link, LUMP, minsIn, nb, next, pair, row, said, WHO, why } from './paycalc-check-parts.js';
import { loanAsk, loanHtml } from './paycalc-check-loan.js';
import { rateAsk, rateHtml, rateNote, sameHoursHtml, paidAt } from './paycalc-check-rate.js';
import { lookLine, owedHtml, owedLinks, owingHtml, owingNotes, rightedWords, settledHtml, settledLine, sinceWords, whyMore } from './paycalc-check-owed-html.js';
import { formatWeekdayDate } from './date-format.js';
import { PAYDAY_INTERVAL_DAYS } from './special-days.js';
import { lineOf, minsOn, PENCE } from './paycalc-check.js';
import { nameOf, fullNameOf, PLACE, codePlace, isWeekly, whatOf } from './paycalc-check-names.js';

/** @typedef {import('./paycalc-check.js').CheckView} CheckView */
/** @typedef {import('./paycalc-check.js').CheckRow} CheckRow */
/** @typedef {import('./paycalc-check.js').Check} Check */
/** @typedef {import('./paycalc-check-parts.js').CalendarWeek} CalendarWeek */
/**
 * What the words need besides the view.
 * @typedef {{
 *   payslip: string, next: string, kind: import('./paycalc-check-names.js').PayslipKind,
 *   mine: import('./paycalc-check.js').CheckFigures, own: import('./paycalc-check.js').CheckFigures, late: Record<string, number>, looked: number,
 *   since: ReturnType<typeof import('./paycalc-check-owed.js').putRight>, owedWeeks: (o: import('./paycalc-check-owed.js').Owed) => CalendarWeek[]|null,
 *   code: { shown: string, recognised: boolean },
 *   ytd: { copy: string, from: string, next: boolean },
 *   lumps: { k: 'hpp'|'bp', amount: number }[], premium: import('./paycalc-check.js').CheckPremium,
 *   inScheme: boolean, loanOff: boolean, loan: import('./paycalc-check-loan.js').LoanFacts,
 *   weeks: (cat: string) => CalendarWeek[]|null, rates: import('./paycalc-check-rate.js').Rates|null, rate: number,
 * }} CheckFacts
 *   payslip — its payday, "18 December"; next — the same for the one a mistake is put right on, '' where it won't be asked about there; kind — which of the two payslips it is, '' until said; mine — the estimate on this page's own hours (no premium, where the payslip has none), with what this payslip has of an earlier one's; own — without it; late — those minutes, by line;
 *   looked — the £ of the earlier hours being looked for; since — what later payslips put right of this one's; owedWeeks — the calendar's days for an earlier payslip's line; ytd — the payslip whose Year to Date
 *   figures would bring this estimate closer (`copy`), and the one those in use came from (`from`), '' for none; `next`:
 *   this payslip's own can bring the NEXT one closer; lumps — money
 *   this payslip should carry that the estimate leaves out; premium — the one it carries, null for none; inScheme — a pension is being paid; loanOff — "Student loan was not deducted on this payslip" is ticked; loan — Your Settings' loan;
 *   weeks — the calendar's days for an hours line, null where it cannot say; rates — what an hour is paid here, and at another grade; rate — what the payslip paid, where that is to be asked about, else 0
 */

/** A date's day and month as the payslip prints them. @param {Date} d */
const printed = d => `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`;
const settings = act('settings', 'Open Your Settings');

/** The two answers. @param {string} k @param {string} name @param {string} figure @param {'same'|'diff'|null} answer */
const seg = (k, name, figure, answer) => `<div class="pck-seg" role="group" aria-label="${name}, ${figure}. Is it the same on your payslip?">`
  + `<button type="button" data-say="same" data-k="${k}" aria-pressed="${answer === 'same'}">Same</button>`
  + `<button type="button" data-say="diff" data-k="${k}" aria-pressed="${answer === 'diff'}">Different</button></div>`;

/** One of the two totals, asked. @param {'bank'|'total'} k @param {string} name @param {string} where @param {number} figure */
const askTotal = (k, name, where, figure) => `<ul class="pck-list" role="list">${row(k, null, ' pck-line--now pck-line--total')}<div class="pck-row">${face(null, name, where, fmt(figure))}</div>${seg(k, name, fmt(figure), null)}</li></ul>`;
/** One answered: a tap asks it again. @param {'bank'|'total'} k @param {string} name @param {'same'|'diff'|null} answer @param {number} figure @param {string} [sub] */
const saidTotal = (k, name, answer, figure, sub = '') => `${row(k, answer, ' pck-line--total')}<button type="button" class="pck-row" data-again="${k}">${face(answer, name, sub, fmt(figure))}</button></li>`;

/** The payslip's names nobody would guess, said plainly under them, in the colour of their part of the share bar. @type {Record<string, string>} */
const PLAIN = { pension: 'Your pension', tax: 'Income Tax', ni: 'National Insurance' };

/** The calendar's own days for an hours line, a row for each week. A line printed once a week has those rows to find; any other has the days alone.
 *  @param {CalendarWeek[]} weeks @param {string} title @param {boolean} decimals its hours as the payslip prints them */
const weeksHtml = (weeks, title, decimals) => `<div class="pck-weeks"><b>${title}</b>${weeks.map(w =>
  `<span><strong>${printed(w.week)}</strong><span>${w.days.map(d => nb(formatWeekdayDate(d))).join(', ')}</span><span>${decimals ? dec(w.mins / 60) : said(w.mins)}</span></span>`).join('')}</div>`;

/** That payslip has room for fifteen lines, and adds the rest together as "Other" (seen on a pay rise's payslip). Only beside a Same to choose: a line they have just
 *  said IS on theirs has none. */
const IN_OTHER = 'Not there? A full payslip adds some lines together as “Other”. If yours has one, choose Same.';

/** What January's payslip paid of the premium: kept where its own card keeps it. */
const premiumBox = box(`${nameOf('hpp', '')} on your payslip (£)`, { none: 'nohpp' });

/** An hours line's hours, less what it has of an earlier payslip's: the calendar's days are this one's. @param {CheckRow} r @param {CheckFacts} facts @param {Check} check */
const ownHours = ({ line: { k }, hours }, { late }, { slip }) => (hours ?? 0) - (k in slip ? 0 : (late[k] ?? 0) / 60);

/** The lines whose hours come OUT of Basic Pay. It is asked before them, so one missed on the page made Basic Pay "different" first, and the check had them
 *  change that figure, and change it back, before it reached the reason. @type {Record<string, string>} */
const OUT_OF_BASIC = { sat: 'Rostered Saturday', bh: 'Bank holiday' };
/** BASIC PAY SAYS NOTHING OF THE RATE WHILE ONE OF THEM ON THIS PAGE IS NOT YET THE SAME. 6h 30m of a rostered Saturday paid as an ordinary day moves Basic Pay by what
 *  another grade's rate would, to within its pence: it was read as "That’s the CES rate", and "CEA is right" then priced the whole payslip at it and offered a note saying so.
 *  The hours lines still say it, to the penny (`paidAt`, `sameHoursHtml`). @param {CheckView} view */
export const basicUnsure = ({ rows }) => rows.some(r => r.line.k in OUT_OF_BASIC && r.answer !== 'same');
/** …those not yet said to be the same, to go to instead. @param {CheckView} view @param {CheckFacts} facts */
function reasonHtml({ rows, absent }, { kind }) {
  const at = [...rows.filter(r => r.answer !== 'same').map(r => ({ k: r.line.k, go: 'open' })), ...absent.map(l => ({ k: l.k, go: 'extra' }))].filter(({ k }) => k in OUT_OF_BASIC);
  return at.length ? `<p>${at.length > 1 ? 'Rostered Saturday and bank holiday' : OUT_OF_BASIC[at[0].k]} hours come out of Basic Pay. If ${at.length > 1 ? 'one of those lines' : 'that line'} is different too, start there:</p>`
    + `<div class="pck-chips">${at.map(({ k, go }) => `<button type="button" class="btn-action btn-secondary btn-small" data-line="${k}" data-${go}="${k}">${fullNameOf(k, kind)}</button>`).join('')}</div>` : '';
}

/** What to do about a line that differs. @param {CheckRow} row @param {CheckFacts} facts @param {Check} check @param {CheckView} view */
function helpHtml(row, facts, check, view) {
  const { line } = row, k = line.k;
  if (line.hours) {
    const weeks = facts.weeks(k) ?? [];
    return (weeks.length && !agrees(weeks, ownHours(row, facts, check)) ? weeksHtml(weeks, 'Your calendar has these instead', facts.kind === 'hours') : '')
      + (facts.kind === 'plain' ? box(`${nameOf(k, 'plain')} on your payslip (£)`, { none: row.money > 0 ? 'none' : '', hint: row.money > 0 ? IN_OTHER : '' }) : box('Hours on your payslip', { none: (row.hours ?? 0) > 0 ? 'none' : '', hint: isWeekly(k, facts.kind) ? 'More than one line? Add them together.' : '' }));
  }
  if (k === 'basic' || k === 'london') return (k === 'basic' ? reasonHtml(view, facts) : '') + box(`${line.name} on your payslip (£)`, { hint: facts.kind === 'plain' ? (k === 'london' ? IN_OTHER : 'Add the two lines together.') : k === 'london' ? 'There can be more than one line. Add them together.' : '' });
  if (k === 'other') return box('How much is it on yours? (£)');
  if (k === 'pension') return facts.inScheme ? box(`${line.name} on your payslip (£)`)
    : `<p>Your Settings say you’re not in the pension scheme. If your payslip has this line, untick “I’m not in the pension scheme” there.</p>${acts(act('optout', 'Open Your Settings'), next)}`;
  if (k === 'bp') return `<p>Type what your payslip paid in the Pay Rise Back Pay card, and this estimate will use it.</p>${acts(act('bp', 'Open Pay Rise Back Pay'), next)}`;
  if (k === 'hpp') return premiumBox;
  if (k === 'ni') return `<p>This estimate works out letter A. If yours has another letter, that’s why.</p>${acts(next)}`;
  if (k === 'sl') return loanHtml(line.name, row.money, facts.loanOff, facts.loan);
  return taxHtml(facts, check);
}

/** What copying this payslip's own figures is for. */
const NEXT_TIME = 'Copy this payslip’s Year to Date figures, and your next estimate will be closer.';

/** Tax: the code first, then how payroll works it out over the year. @param {CheckFacts} facts @param {Check} check */
function taxHtml({ kind, code, ytd }, check) {
  const where = codePlace(kind);
  if (!code.recognised) return `<p>The Tax Code in Your Settings${code.shown && `, <strong>${code.shown}</strong>,`} isn’t one the calculator recognises, so this estimate uses the standard allowance. ${where}</p>${box('Tax Code on your payslip', { code: true })}`;
  if (check.codeOk === 'no') return `<p>${where}</p>${box('Tax Code on your payslip', { code: true })}`;
  if (check.codeOk !== code.shown) return `<p>Check the Tax Code first. ${where} Is it <strong>${code.shown}</strong>?${/ /.test(code.shown) ? '' : ` It can be printed “${nb(`${code.shown} / 0`)}”.`}</p>${acts(act('codeyes', `Yes, ${code.shown}`), act('codeno', 'No, different'))}`;
  const open = act('ytd', 'Open Year to Date Figures');
  if (ytd.copy) return `<p>The code is right, so it’s how payroll works tax out: over your whole year so far. Copy the Year to Date figures from your <strong>${nb(ytd.copy)}</strong> payslip, and this estimate will too.</p>${acts(open, next)}`;
  if (ytd.from) return `<p>The code is right. This estimate counts your Year to Date figures as copied from your <strong>${nb(ytd.from)}</strong> payslip, so check they came from that one.</p>${acts(open, next)}`;
  return `<p>The code is right, so it’s only how payroll worked your tax out, over your whole year so far.${ytd.next ? ` ${NEXT_TIME}` : ''}</p>${ytd.next ? acts(open, next) : acts(next)}`;
}

/** One line of the walk. @param {CheckRow} r @param {CheckFacts} facts @param {Check} check @param {CheckView} view */
function lineHtml(r, facts, check, view) {
  const { line, answer, now } = r, extra = !r.money && [check.extra, 'sl'].includes(line.k);
  const figure = extra ? '–' : fmt(r.money);
  const sub = extra ? '<span class="pck-chip">Not on this estimate</span>' : line.k === 'basic' && facts.kind === 'plain' ? 'With Ord Basic Pay @ 1.0' : r.hours !== null ? `<span${line.hours ? ' class="pck-chip"' : ''}>${line.k === 'sat' && facts.kind === 'hours' ? 'Saturdays: ' : ''}${facts.kind === 'plain' ? said(Math.round(r.hours * 60)) : `${dec(r.hours)} hours${Number.isInteger(r.hours) ? '' : ` (${fmtHrsMins(r.hours)})`}`}</span>` : PLAIN[line.k] ? `<span class="pck-chip">${PLAIN[line.k]}</span>` : '';
  const shown = extra ? 'diff' : answer, weeks = (now && line.hours && facts.weeks(line.k)) || [], known = agrees(weeks, ownHours(r, facts, check));
  const weekly = isWeekly(line.k, facts.kind), late = line.hours && !(line.k in check.slip) && facts.late[line.k];
  const what = `<p class="pck-what">${whatOf(line.k, facts.kind)}${late ? ` This counts the <strong>${said(Math.abs(late))}</strong> from an earlier payslip too.` : ''}${weekly && !known ? ' Each week has a line of its own.' : ''}</p>${known ? weeksHtml(weeks, weekly ? 'Each line is dated the Saturday its week ended' : 'Your calendar’s days, by the Saturday each week ended', facts.kind === 'hours') : ''}`;
  const words = face(shown, nameOf(line.k, facts.kind), sub, figure);
  // The question in hand has nothing to fold back to, so it is no button: pressed, it could only open again.
  return row(line.k, shown, now ? ' pck-line--now' : '') + (now && !shown ? `<div class="pck-row">${words}</div>` : `<button type="button" class="pck-row" data-open="${line.k}" aria-expanded="${now}">${words}</button>`)
    + (now ? `${what}${extra ? '' : seg(line.k, fullNameOf(line.k, facts.kind), figure, answer)}${shown === 'diff' ? `<div class="pck-help">${helpHtml(r, facts, check, view)}</div>` : ''}` : '') + '</li>';
}

/** A deduction inside a sentence. @type {Record<string, string>} */
const TAKEN = { tax: 'the tax', ni: 'the National Insurance', sl: 'the student loan' };
/** The tax left different at the end: THE CODE FIRST HERE TOO (owner). The Tax line can be folded shut, or left for another, with "Is it 1257L?" unanswered, and with a
 *  code that is out the Year to Date figures make the next estimate worse. Once it is answered, what the figures are for is said beside their button.
 *  @param {CheckFacts} facts @param {Check} check @param {boolean} alone the tax is the only deduction out: "it" can only be the tax
 *  @returns {{ words: string, more: string }} */
function taxEnd({ code, ytd: { copy, next: helpsNext } }, check, alone) {
  if (!code.recognised || check.codeOk !== code.shown) return { words: ` ${alone ? 'It’s' : 'A difference in the tax is'} most often the Tax Code, so check that first.`, more: act('tocode', 'Check the Tax Code') };
  const words = copy ? ` Copy the Year to Date figures from your <strong>${nb(copy)}</strong> payslip, and this estimate will work your tax out as payroll does.` : helpsNext ? ` ${NEXT_TIME}` : '';
  return { words, more: words && act('ytd', 'Open Year to Date Figures') };
}

/** Nothing left to ask in this half. @param {CheckView} view @param {CheckFacts} facts @param {Check} check */
function endHtml(view, facts, check) {
  const chip = (/** @type {string} */ k, /** @type {string} */ words) => `<button type="button" class="btn-action btn-secondary btn-small" data-line="${k}" data-extra="${k}">${words}</button>`;
  const chips = `<div class="pck-chips">${view.absent.map(l => chip(l.k, fullNameOf(l.k, facts.kind))).join('')}${chip('else', 'Something else')}</div>`;
  if (view.half === 'pay') return `<div class="pck-tile" tabindex="-1"><h3 aria-level="4">Yours has a line that isn’t here</h3>`
    + (check.extra === 'else' ? box('How much is it? (£)') : `<p>Look for one that isn’t in the list above. ${facts.kind === 'plain' ? '“Absence Offset” and “Absence Payment” cancel each other out, so leave them.' : 'An absence or a correction can have a line of its own.'} Which is it?</p>${chips}<p class="pck-hint">Can’t find one? Select any line above to check it again. Only pence out is rounding: choose Same.</p>`) + '</div>';
  // The pay before tax matched, so whatever is left is in the deductions; what the pay half found is still said, first.
  const out = view.rows.filter(r => r.answer === 'diff').map(r => r.line.k), tax = out.includes('tax') ? taxEnd(facts, check, out.length === 1) : { words: '', more: '' };
  if (out.length || check.extra === 'else') {
    const found = foundWords(view, check), ask = toAskAbout(view).length > 0, first = !found && !ask;
    // With the tax out too, nothing here can tell that a loan is as well: whoever never chose one was told the tax was all of it.
    const loanToo = out.length > 0 && view.absent.some(l => l.k === 'sl') ? `<p>Does yours take off a student loan too? This page has none.</p><div class="pck-chips">${chip('sl', lineOf('sl')?.name ?? '')}</div>` : '';
    // National Insurance alone has no next step of its own, so whom to ask is said, as it is of any line still out.
    const rest = out.length ? `The ${loanToo ? '' : 'only '}${first ? '' : 'other '}difference${out.length > 1 ? 's are' : ' is'} ${listWords(out.map(k => TAKEN[k]))}.${out.includes('sl') ? ` ${loanAsk(facts.loan)}` : ''}${tax.words}${out.join() === 'ni' ? ` If you don’t know why, ask ${WHO}.` : ''}`
      : `This estimate only takes off tax, National Insurance, your pension and student loans. Your payslip takes off something more, so your bank is that much less. If you don’t know what it’s for, ask ${WHO}.`;
    const more = tax.more + loanToo, then = `<p>${rest}</p>${more}`;
    if (ask) return askHtml(view, facts, check, then);
    return first ? okHtml(PAY_MATCHES, rest, view, facts, more) : okHtml(PAY_MATCHES, found, view, facts, calendarBehind(view, facts, check) + then);
  }
  return `<div class="pck-tile" tabindex="-1"><h3 aria-level="4">Yours takes off something that isn’t here</h3><p>Look for a deduction that isn’t in the list above. Which is it?</p>${chips}</div>`;
}

/** The figures of the lines kept against the payslip. HOURS TAKEN BACK ARE NEVER HOURS WORKED: where they take a figure below nothing, both are said without them (they have
 *  a sentence of their own), or 2h 15m that were not paid read "You worked none, and your payslip shows none". `own`: the member's hours on this payslip, which are the
 *  calendar's; with an earlier payslip's on the line too, `mine` was never the calendar's, and it was called different for ever.
 *  @param {CheckView} view @param {CheckFacts} facts @param {Check} check */
const disputed = (view, facts, check) => view.disputes.filter(cat => cat in HOURS_LABELS).map(cat => {
  const mine = minsOn(facts.mine, cat), theirs = check.slip[cat], back = mine < 0 || theirs < 0 ? Math.min(0, facts.late[cat] ?? 0) : 0;
  return { cat, name: HOURS_LABELS[cat], line: facts.kind ? fullNameOf(cat, facts.kind) : HOURS_LABELS[cat], mine: mine - back, theirs: theirs - back, own: minsOn(facts.own, cat), weeks: facts.weeks(cat) ?? [] };
});
/** What to ask about, by the page's own names: a line with no Hours row (Basic Pay, London Allowance) by the payslip's, which is this page's too. @param {string} cat */
export const askName = cat => (cat === 'hpp' ? `your ${LUMP.hpp}` : cat === 'rate' ? 'your hourly rate' : HOURS_LABELS[cat] ?? lineOf(cat)?.name ?? '');
/** Everything there is to ask about: this payslip's own lines, those taken as the payslip's and still out (`out`), then an earlier one's still not put right. @param {CheckView} view */
const toAskAbout = ({ disputes, out, owed: { owing } }) => [...new Set([...disputes, ...out.map(o => o.k), ...owing.map(o => o.cat)])];
/** …as a heading, and as the folded card's own line. @param {string[]} cats */
const askLine = cats => `Ask ${WHO} about ${listWords(cats.map(askName))}`;

/**
 * The note to copy: what the payslip says, what they worked and when. No £, no name.
 * @param {CheckView} view @param {CheckFacts} facts @param {Check} check @returns {string}
 */
export function noteText(view, facts, check) {
  const lines = disputed(view, facts, check).map(d => `it ${claimWords({ ...d, plain: facts.kind !== 'hours' })}`), owing = owingNotes(view, facts);
  if (facts.rate) lines.unshift(rateNote(facts.rate, facts.rates));
  if (view.disputes.includes('hpp')) lines.unshift(`my ${LUMP.hpp} isn’t on it`);
  lines.push(...view.out.map(({ k, by }) => `it shows ${by < 0 ? 'less' : 'more'} ${lineOf(k)?.name} than I expected`));   // which line, and which way: never by how much
  const rest = owing.map(o => `${o[0].toUpperCase()}${o.slice(1)}`);
  return `Hello. I’ve checked my ${facts.payslip} payslip${lines.length ? `: ${[lines.join('; '), ...rest].join('. ')}` : `, and ${[owing[0], ...rest.slice(1)].join('. ')}`}. Could you look into it, please?`;
}

/** What a line this page has no name for is called. */
export const EXTRA_LINE = 'The extra line';
/** What this check changed, said once it matches. @param {Check['changes']} changes */
const changedWords = changes => (changes.length === 1 ? `${changes[0].name} was the difference. ${changes[0].now}` : changes.length ? `The differences were ${listWords(changes.map(c => c.name.replace(/^(The|Your) /, w => w.toLowerCase())))}.` : '');
/** That line, where there is one: money nobody here can account for. @param {Check} check */
const extraLine = check => check.changes.find(c => c.name === EXTRA_LINE);
const ASK_EXTRA = `If you don’t know what the extra line is for, ask ${WHO}.`;

/** A line taken as the payslip's and still out: by how much, and that NOBODY HAS SAID WHICH IS RIGHT. Whoever knows why (it is theirs to know, never this page's to
 *  guess) has nothing to ask: ABOUT THAT LINE, where hours are asked about beside it, or "you don't need to ask" reads as all of it.
 *  @param {CheckView} view @param {boolean} only it is all that differs @param {boolean} others something else is asked about too @returns {string} */
const outHtml = ({ out }, only, others) => (out.length ? `<p>${out.map(({ k, by }) => `${lineOf(k)?.name} is <strong>${fmt(Math.abs(by))} ${by < 0 ? 'less' : 'more'}</strong> on your payslip than this page works out`).join('. ')}${only ? ', and it’s the only difference' : ''}.`
  + ` If you know why, you don’t need to ask${others ? ` about ${out.length > 1 ? 'them' : 'it'}` : ''}.</p>` : '');
/** The pay before tax the same: never “right”, which would be an all-clear. */
const PAY_MATCHES = 'Your pay before tax matches';

/** What the two agree on, and is it all? Hours missing from BOTH match, and nobody is paid for them (paycalc-check.js rule 8). @param {CheckView} view @param {CheckFacts} facts */
function countedHtml({ step, owed }, { own: { hours, money, peer } }) {
  const chip = (/** @type {string} */ k, /** @type {string} */ name, /** @type {string} */ much) => had(k, `${name} ${nb(much)}`);
  const extras = [...Object.keys(HOURS_LABELS).filter(k => hours[k] > 0).map(k => chip(k, HOURS_LABELS[k], fmtHrsMins(hours[k]))),
    ...(peer ? [chip('basic', 'Peer Training', plural(peer, 'day'))] : []),
    ...(/** @type {const} */ (['hpp', 'bp'])).filter(k => money[k] > 0).map(k => chip(k, `${LUMP[k][0].toUpperCase()}${LUMP[k].slice(1)}`, fmt(money[k]))),
    ...(money.other ? [chip('other', 'Any other payslip adjustment', fmt(money.other))] : [])];
  const both = owed.righted.length ? `${step === 'done' ? 'The rest of it' : PAY_MATCHES.replace(/ matches$/, '')} matches too:` : 'Your payslip and this page both have';
  return `<p>${both} your contracted hours and ${extras.length ? 'these:' : 'no extras.'}</p>${extras.length ? hads(extras) : ''}`
    + `<p><strong>Did you work anything that isn’t here?</strong></p>${act('more', 'Yes, I did')}`;
}
/** A good end. @param {string} head @param {string} words @param {CheckView} view @param {CheckFacts} facts @param {string} [more] */
const okHtml = (head, words, view, facts, more = '') => `<div class="pck-tile pck-tile--ok" tabindex="-1"><h3 aria-level="4"><span aria-hidden="true">✓</span> ${head}</h3>${words && `<p>${words}</p>`}${more}${countedHtml(view, facts)}${whyMore(facts)}</div>`;

/** What neither has: which kind of work, then how much more of it. @param {string} cat '' while it is picked @param {CheckView} view @param {CheckFacts} facts */
function missingHtml(cat, view, facts) {
  if (!cat) return `<div class="pck-tile" tabindex="-1"><h3 aria-level="4">What’s missing?</h3><p>Which kind of work was it?</p><div class="pck-chips">${view.kinds.map(k =>
    `<button type="button" class="btn-action btn-secondary btn-small" data-line="${k}" data-missing="${k}">${HOURS_LABELS[k]}</button>`).join('')}</div><p class="pck-hint">Peer Training? Add its days in Your Hours This Period.</p></div>`;
  const has = minsOn(facts.own, cat);
  return `<ul class="pck-list" role="list">${row(cat, 'diff', ' pck-line--now')}<div class="pck-row">${face(null, HOURS_LABELS[cat], `<span class="pck-chip">This page has ${said(has)}</span>`, '')}</div>`
    + `${box('How many hours are missing?', { hint: 'For example 8, or 7:30 for seven and a half.' })}</li></ul>`;
}

/** No premium on it, and none estimated here: said, with nothing to put in the note. @param {CheckView} view @param {Check} check @returns {string[]} */
const noPremium = (view, check) => ('hpp' in check.slip && !view.disputes.includes('hpp') ? [`There’s no ${LUMP.hpp} on it. It’s paid each January for overtime and rest days in the tax year before, so if you worked any, ask ${WHO}.`] : []);
/** What the check found on the way to a good end. @param {CheckView} view @param {Check} check */
const foundWords = (view, check) => [...rightedWords(view), changedWords(check.changes), extraLine(check) && ASK_EXTRA, ...noPremium(view, check)].filter(Boolean).join(' ');

/** Where the calendar still says otherwise: hours the payslip was right about, and hours of the member's own that it hasn't got.
 *  @param {CheckView} view @param {CheckFacts} facts @param {Check} check */
function calendarBehind(view, facts, check) {
  const now = [...check.changes.map(c => ({ cat: c.cat, name: c.name, mins: c.mins })), ...disputed(view, facts, check).map(d => ({ cat: d.cat, name: d.name, mins: d.own }))];
  const behind = now.filter(c => { const weeks = c.cat ? facts.weeks(c.cat) : null; return weeks && minsIn(weeks) !== c.mins; });
  return behind.length ? `<p>Your calendar still has different hours for ${listWords(behind.map(c => c.name))}. Put them right with Change a Shift, so the two agree.</p>${act('calendar', 'Open your calendar')}` : '';
}

/** Every line the same, or only the pay before tax (`halfway`): the end of a check. @param {CheckView} view @param {CheckFacts} facts @param {Check} check */
function doneHtml(view, facts, check) {
  if (toAskAbout(view).length) return askHtml(view, facts, check);
  if (view.settled.length) return settledHtml(view, facts);
  return okHtml(view.owed.righted.length ? 'It’s been put right' : view.halfway ? PAY_MATCHES : 'Your payslip matches', foundWords(view, check), view, facts, calendarBehind(view, facts, check));
}

/** What is kept against the payslip: what to ask, and the note. It ends every check that has any, or a payslip short of hours is called right
 *  because the tax differs too. @param {CheckView} view @param {CheckFacts} facts @param {Check} check @param {string} [more] what else is out */
function askHtml(view, facts, check, more = '') {
  const list = disputed(view, facts, check), about = toAskAbout(view), extra = extraLine(check), gap = facts.mine.money.net - view.net, { out } = view;
  const off = [...rightedWords(view), ...sinceWords(view, facts), ...(extra ? [`${EXTRA_LINE} was a difference too. ${extra.now} ${ASK_EXTRA}`] : []), ...noPremium(view, check)], alone = !off.length && !more, one = view.step === 'done' && about.length === 1 && !view.owed.owing.length && alone;
  const each = [...(facts.rate ? [rateAsk(facts.rate, facts.rates)] : []), ...list.map(d => `You worked <strong>${said(d.mine)}</strong>${about.length > 1 ? ` of ${d.name}` : ''}, and your payslip shows <strong>${said(d.theirs)}</strong>.`)];
  // The next payslip's check asks about hours and the premium, never a £ line or the rate: said only of what it will ask.
  const asked = about.filter(k => k !== 'rate' && !out.some(o => o.k === k)), sure = asked.length > 0 || about.includes('rate');
  const then = !sure ? 'This payslip can’t be changed now. If it needs putting right, that should be on your next one, ' : 'This payslip can’t be changed now, so it should be put right on your next one, ';
  return `<div class="pck-tile pck-tile--ask" tabindex="-1"><h3 aria-level="4">${askLine(about)}</h3>`
    + (each.length ? `<p>${each.join(' ')} ${Math.abs(gap) < 0.005 ? 'It comes to the same pay' : `That’s about <strong>${fmt(Math.abs(gap))} ${gap > 0 ? 'less' : 'more'}</strong> in your bank`}${one && view.disputes.length === 1 ? ', and it’s the only difference' : ''}.</p>` : '') + outHtml(view, one && out.length === 1, about.length > out.length)
    + (view.disputes.includes('hpp') ? `<p>Your ${LUMP.hpp} isn’t on your payslip, and it’s paid each January. This page’s estimate of it is <strong>${fmt(facts.premium?.estimate ?? 0)}</strong>, before tax.</p>` : '') + owingHtml(view, about.length > 1, alone && !out.length) + off.map(o => `<p>${o}</p>`).join('')
    + `<p class="pck-note" id="payCheckNote">${noteText(view, facts, check).replace(/(\d)(h|) (?=\d+m|[A-Z][a-z]{2}\b)/g, '$1$2\u00a0')}</p>${act('copy', 'Copy this note')}${calendarBehind(view, facts, check)}${more}`
    + (facts.next ? `<p class="pck-hint">${then}${nb(facts.next)}.${asked.length ? ` This check will ask you about ${out.length ? listWords(asked.map(askName)) : 'it'} then.` : ''}</p>` : '') + '</div>';
}

/** Money this payslip should carry and the estimate leaves out: offered before the first question, or the two can never match. */
function lumpsHtml(/** @type {CheckFacts['lumps']} */ lumps) {
  if (!lumps.length) return '';
  const it = lumps.length > 1 ? 'them' : 'it';
  return `<div class="pck-tile" data-line="hpp"><p>This payslip should have your <strong>${listWords(lumps.map(l => LUMP[l.k]))}</strong> on it, and this estimate leaves ${it} out. Add ${it} first, so the two can match.</p>`
    + `${acts(...lumps.map(l => act(`add-${l.k}`, `Add ${fmt(l.amount)}`, lumps.length > 1 ? `Your ${LUMP[l.k]}` : '')))}</div>`;
}
/** What is said of a lump once it is added. @param {'hpp'|'bp'} k */
export const lumpAdded = k => `Your ${LUMP[k]} is added`;

/** The folded card's line while a payslip is still to be checked: its chip says which. */
const TO_CHECK = 'Got this payslip? See if it matches';
/**
 * How the check stands, for the folded card's own line and its tile. The pay before tax the same is an end too: only the deductions
 * are left. Anything to ask about is said from the moment it is found: the card can be left at any point. @param {CheckView} view @param {Check} check @param {boolean} due it is the payslip to check now
 * @param {CheckFacts['since']} since
 * @returns {{ state: 'ok'|'ask'|'todo'|'', hint: string }}
 */
export function headOf(view, check, due, since) {
  const about = toAskAbout(view), { undecided } = view.owed;
  if (about.length) return { state: 'ask', hint: askLine(about) };
  if (view.settled.length) return { state: 'ok', hint: settledLine(view, since) };
  const paid = view.halfway || (view.step === 'lines' && view.half === 'ded' && !view.now && (check.extra === 'else' || view.rows.some(r => r.answer === 'diff')));
  if (paid || view.step === 'done') return { state: 'ok', hint: `✓ ${paid ? PAY_MATCHES : 'It matches'}` };
  return { state: due ? 'todo' : '', hint: undecided.length && (view.step === 'owed' || view.step === 'hpp') ? lookLine(undecided) : TO_CHECK };
}
/** The same for the last payslip, on the next one's page. @param {{ ask: string[], owed: Parameters<typeof lookLine>[0] }} last what is kept of it to ask about, and what an earlier one's to look for @returns {ReturnType<typeof headOf>} */
export const headOfLast = ({ ask, owed }) => (ask.length ? { state: 'ask', hint: askLine(ask) } : { state: 'todo', hint: owed.length ? lookLine(owed) : TO_CHECK });

/** How far out still counts as the same. */
const ROUNDING = { bank: 'Up to £2 out is normal rounding, so count it as the same.', total: 'A few pence out is rounding, so count it as the same.' };
/** The way to the other kind, where this one was the wrong answer. */
const OTHER_KIND = { hours: 'My payslip has no Hours column', plain: 'My payslip has an Hours column' };

/** What the last change did, and the way back. @param {Check} check */
const noteHtml = check => (check.note ? lead(`${check.note}${check.undo ? ` ${link('undo', 'Undo')}` : ''}`) : '');

/** The links under it all. Nothing answered yet is nothing to start again (`anew`): nor is a line taken as the payslip's, which Start again keeps (`restart`), so
 *  with that alone the link did nothing. Which payslip it is can still be changed then. @param {CheckView} view @param {CheckFacts} facts @param {Check} check */
function footHtml(view, facts, check) {
  const { step, half, now, halfway, answers, owed, disputes } = view, about = toAskAbout(view).length > 0;
  const ended = step === 'done' || halfway || (step === 'lines' && half === 'ded' && !now);
  const anew = step === 'done' || !!check.note || check.look || disputes.length + owed.owing.length > 0 || owed.righted.length > 0 || answers.bank !== null || answers.total !== null;
  const links = check.missing !== null ? [link('back', 'Back')] : step === 'owed' ? owedLinks(view, anew) : [anew && link('restart', 'Start again'), ended && about && link('more', 'Something else is missing'),
    (anew || about) && facts.kind && step !== 'done' && link(facts.kind === 'plain' ? 'hours' : 'plain', OTHER_KIND[facts.kind])].filter(Boolean);
  return links.length ? `<p class="pck-foot">${links.join('')}</p>` : '';
}

/** January's premium, asked for before anything is compared: an estimate of it is rarely within £2 (paycalc-check.js rule 2). @param {CheckFacts} facts */
const premiumHtml = ({ kind, premium }) => `<div class="pck-tile" data-line="hpp" tabindex="-1"><h3 aria-level="4">First, your ${LUMP.hpp}</h3>`
  + `<p>${whatOf('hpp', kind)}${premium?.estimate ? ` This page’s estimate is <strong>${fmt(premium.estimate)}</strong>.` : ''} What does your payslip say?</p>${premiumBox}</div>`;

/** Each total's own words: the first asked, and the one after it. @type {Record<'bank'|'total', (first: boolean, rough: boolean) => string>} */
const TOTAL_LEAD = {
  bank: (first, rough) => (first ? `Is this the same on yours? ${ROUNDING.bank}` : `Now what went into your bank. ${rough ? 'It may not match, as this page isn’t using Year to Date figures for the tax.' : ROUNDING.bank}`),
  total: first => (first ? `Start with your pay before tax. This page isn’t using Year to Date figures, so its tax is only rough. ${ROUNDING.total}` : `Now your pay before tax. It tells you which half to look in. ${ROUNDING.total}`),
};

/** The total in hand: asked again after a change, what was just done says it all. @param {'bank'|'total'} k @param {CheckView} view @param {CheckFacts} facts @param {Check} check */
function totalHtml(k, view, facts, check) {
  const first = k === 'bank' ? !view.halfway : view.rough;
  return lumpsHtml(facts.lumps) + (check.note && !check.first ? '' : lead(TOTAL_LEAD[k](first, view.rough)))
    + askTotal(k, nameOf(k, facts.kind), PLACE[k][facts.kind], k === 'bank' ? view.net : view.total);
}
/** The totals answered so far, in the order they are asked. A take-home on record that is not the one above it is said too, never as "on
 *  yours" (paycalc-check.js rule 4). @param {CheckView} view @param {CheckFacts} facts */
function saidTotals({ answers, rough, net, total, keptNet, matchedNet }, { kind }) {
  const before = keptNet ?? matchedNet, theirs = before === null || Math.abs(before - net) < 0.005 ? '' : keptNet === null ? `It matched at ${fmt(before)}` : `${fmt(before)} when you last checked`;
  const said = [answers.bank ? saidTotal('bank', nameOf('bank', kind), answers.bank, net, theirs) : '', answers.total ? saidTotal('total', nameOf('total', kind), answers.total, total) : ''];
  return said.some(Boolean) ? `<ul class="pck-list" role="list">${(rough ? said.reverse() : said).join('')}</ul>` : '';
}

/** Which of the two payslips it is. */
const KIND_TILE = `<div class="pck-tile"><h3 aria-level="4">Does yours have an Hours column?</h3><p>There are two kinds of payslip, and a few lines have different names.</p>${pair(act('hours', 'Yes, it does', 'Hours, Rate and Amount'), act('plain', 'No, just Cash', 'It says NET PAY at the end'))}</div>`;

/**
 * The whole check, as it stands.
 * @param {CheckView} view @param {CheckFacts} facts @param {Check} check
 * @returns {string}
 */
export function checkHtml(view, facts, check) {
  return stepHtml(view, facts, check) + footHtml(view, facts, check);
}
/** @param {CheckView} view @param {CheckFacts} facts @param {Check} check @returns {string} */
function stepHtml(view, facts, check) {
  const note = noteHtml(check);
  if (check.missing !== null) return missingHtml(check.missing, view, facts);
  if (view.step === 'hpp') return note + premiumHtml(facts);
  if (view.step === 'owed') return note + (view.owed.pick ? lumpsHtml(facts.lumps) : '') + owedHtml(view, facts, check.look);
  if (view.step === 'done') return note + doneHtml(view, facts, check);
  // An end to stop at; or, kept from another visit, what is to be asked about: the question alone would show hours they never worked.
  const first = view.step === (view.rough ? 'total' : 'bank'), tile = (view.halfway && check.first) || (!check.note && (view.halfway || (first && toAskAbout(view).length))) ? doneHtml(view, facts, check) : '';
  if (view.step === 'bank') return note + tile + totalHtml('bank', view, facts, check);
  const top = saidTotals(view, facts);
  if (view.step === 'total') return note + tile + top + totalHtml('total', view, facts, check);
  if (view.step === 'kind') return note + top + KIND_TILE;
  return note + top + lead(view.half === 'pay' ? `So it’s one of these. Select the line that’s different. ${ROUNDING.total}` : `${PAY_MATCHES}, so it’s one of these. It’s most often the tax code.`)
    + `<ul class="pck-list" role="list">${view.rows.map(r => lineHtml(r, facts, check, view)).join('')}</ul>${view.now ? '' : endHtml(view, facts, check)}`;
}

/** What a typed £ changes a line by. @param {number} now @param {number} v */
export const moveBy = (now, v) => Math.round((v - now) * 100) / 100;
/** Minutes typed as the payslip prints them ("8.25"), or null. Below nothing for hours taken back ("-2"). @param {number|null} v decimal hours */
export const minsOf = v => { const hm = v === null ? null : decimalToHM(Math.abs(v)); return hm ? Math.sign(/** @type {number} */ (v)) * (hm.h * 60 + hm.m) || 0 : null; };

/** What is said once a box is left holding something that does not read. @param {boolean} hours @param {boolean} [missing] hours on neither: no payslip prints them, and its hint gives 8 and 7:30 */
export const unreadHtml = (hours, missing = false) => why(missing ? 'Type the missing hours, for example 8, or 7:30' : hours ? 'Type the hours as your payslip prints them, for example 8.25' : 'Type the amount in pounds and pence, for example 1,234.56', true);

/** What can be done with a tax code. One that does not read is said once the box is left, as a figure is: "1257" is not one, and is four fifths of typing one.
 *  One that IS the page's own gets no "Use … Changes the Tax Code": nothing would change, and the payslip prints its code as "1257L / 0".
 *  @param {string} text @param {boolean} readsCode @param {boolean} left @param {boolean} same it is the code this page prices on @param {boolean} slash and was typed with the "/ 0" */
function codeWhich(text, readsCode, left, same, slash) {
  if (!readsCode || text.length < 2) return left && text ? why('That isn’t a tax code this page knows. Most look like 1257L.') : '';   // (an empty box reads as the standard code)
  if (same) return `<p>That’s the same Tax Code as this page${slash ? ': the “/ 0” after it changes nothing' : ''}.</p>${acts(act('codeyes', 'Count it as the same'))}`;
  return acts(act('code', `Use ${text}`, 'Changes the Tax Code in Your Settings'));
}
/** What can be done with the hours typed as missing. @param {string} cat @param {number|null} v decimal hours @returns {string} */
export const missingWhich = (cat, v) => { const mins = minsOf(v) ?? 0; return mins > 0 ? acts(act('add-missing', `Add ${said(mins)}`, `To ${HOURS_LABELS[cat]}. We’ll help you ask`)) : ''; };

/** …and with the hours typed for a line. A MINUS is hours taken back, and is all, some or none of those this check counts: more than that, nothing here can say, so nothing
 *  is offered and the box says it does not read. @param {CheckRow} row @param {number} theirs minutes @param {number} mine @param {number} late @param {boolean} plain @param {readonly import('./paycalc-check-owed.js').Owed[]} owing @param {CheckFacts['rates']} rates
 *  @param {boolean} near they were a minute from this page's, on a line printed once a week: read as the same, and said to be rounding @returns {string} */
function hoursWhich(row, theirs, mine, late, plain, owing, rates, near) {
  const shown = Math.round((row.hours ?? 0) * 60);
  if (shown !== mine && theirs === mine) return `<p>That’s the same as yours, so there’s nothing to ask about here.</p>${acts(act('agree', 'Count it as the same'))}`;
  if (shown !== mine && theirs === shown) return `<p>That’s what you said before.</p>${acts(next)}`;
  const part = theirs - (mine - late), due = owing.reduce((n, o) => n + o.mins, 0);   // how much of an earlier payslip's hours that figure leaves room for, and all that is missing
  if (late && part / late >= 0 && part / late < 1) return `<p>${part ? `That has only <strong>${said(Math.abs(part))}</strong> of the ${said(Math.abs(late))} from an earlier payslip.` : `That’s this payslip’s own hours, so the ${said(Math.abs(late))} from an earlier payslip isn’t in them.`}</p>${acts(act('some', part ? 'Count it like that' : 'Leave it out'))}`;
  if (theirs === mine && plain) return `<p>That comes to the same hours as this page. What’s left is pence, which is rounding.</p>${acts(act('count', 'Count it as the same'))}`;
  if (theirs === mine) return sameHoursHtml(row.money, rates, settings, near);
  if (theirs < 0) return '';
  // More than this page by no more than an earlier payslip was short of: “It’s not there” was said of 8h when 5h of it came, and the note then said both.
  const from = due && part / due > 0 && part / due <= 1 ? `<p><strong>Is ${due > 0 ? `the extra ${said(part)}` : `that ${said(-part)} less`} from ${owing.length > 1 ? 'your earlier payslips' : `your ${nb(owing[0].payslip)} payslip`}?</strong> ${owing.length > 1 ? 'They' : 'It'} ${due > 0 ? `${owing.length > 1 ? 'were' : 'was'} short of` : 'paid you for an extra'} ${said(Math.abs(due))}.</p>${acts(act('some', 'Yes, count it', part === due ? 'All of it' : `${said(Math.abs(part))} of the ${said(Math.abs(due))}`))}` : '';
  return `${from}<p><strong>${from ? 'If not, which is right?' : 'Which is right?'}</strong> It’s most often a slip in your calendar or on this page, so check the days you worked first. If they’re right, choose Mine.</p>${pair(act('theirs', `Payslip: ${said(theirs)}`, 'Changes this page'), act('mine', `Mine: ${said(mine < 0 ? mine - late : mine)}`, 'We’ll help you ask'))}`;   // below nothing, the hours taken back are not here, and Mine is their own
}

/**
 * What can be done with the figure in the box, or '' while it does not read.
 * @param {string} k the line it is about ('else': one this page has no name for) @param {number|null} v  the figure typed, null for none
 * @param {string} text  the box's text, for the tax code @param {{ row: CheckRow|undefined, readsCode: boolean, sameCode?: boolean, slash?: boolean, left?: boolean, mine: number, late?: number, owing?: readonly import('./paycalc-check-owed.js').Owed[], spare: number, plain?: boolean, laterPremium?: boolean, rates?: CheckFacts['rates'], paid?: number|null, peer?: number, unsure?: boolean, near?: boolean }} o
 *   sameCode — the code typed is the one this page prices on; slash — and was typed with the payslip's "/ 0" after it; left — the box has been left; plain — its payslip prints no hours, so `v` was worked out from the £ typed; mine — the member's OWN minutes for an hours line, which the row shows only until they keep them against the payslip;
 *   late — those of them that are an earlier payslip's; owing — what earlier payslips are owed of this line; laterPremium — the premium is one an earlier payslip should have had
 *   rates — null once the payslip's rate is to be asked about, so that is not asked twice; paid — the £ typed, null where hours were; peer — the days of Peer Training on this page
 *   spare — what "Any other payslip adjustment" holds that is not yet known to be for a line, nor said not to be for this one
 *   unsure — Basic Pay cannot say what an hour was paid at yet (`basicUnsure`); near — the hours typed were a minute from this page's on a line printed once a week, and are read as them
 * @returns {string}
 */
export function whichHtml(k, v, text, { row, readsCode, sameCode, slash, left, mine, late = 0, owing = [], spare, plain, laterPremium, rates = null, paid = null, peer = 0, unsure, near }) {
  if (k === 'tax') return codeWhich(text, readsCode, !!left, !!sameCode, !!slash);
  if (v === null || (v < 0 && !(row?.line.hours && late < 0))) return '';   // a minus is read only on a line that counts hours taken back
  if (k === 'hpp' && !(row && Math.abs(row.money - v) < 0.005)) return acts(v > 0 ? act('premium', `Use ${fmt(v)}`, laterPremium ? 'Counts it in this check' : 'Puts it on this page') : act('nohpp', 'It’s not there'));
  if (k === 'else') return v > 0 ? pair(act('add', 'It’s extra pay', `Adds ${fmt(v)}`), act('take', 'It’s a minus', `Takes ${fmt(v)} off`)) : '';
  if (!row) return '';
  const other = unsure ? null : paidAt(k, paid, row, rates);
  if (other && rates) return rateHtml(other, rates);
  return row.line.hours ? hoursWhich(row, /** @type {number} */ (minsOf(v)), mine, late, !!plain, owing, rates, !!near) : moneyWhich(k, v, row, spare, rates, peer);
}
/** …and with the £ typed for a line that prints no hours. @param {string} k @param {number} v @param {CheckRow} row @param {number} spare @param {CheckFacts['rates']} rates @param {number} peer @returns {string} */
function moneyWhich(k, v, row, spare, rates, peer) {
  if (k === 'pension') return Math.abs(v + row.money) < 0.005 ? `<p>That’s the same as this page.</p>${acts(act('count', 'Count it as the same'))}`
    : acts(act('pension', `Use ${fmt(v)}`, 'Changes the pension on this payslip'));
  // Which way it goes is always asked: a figure is typed without its sign, and a wrong ± is what this line gets wrong.
  if (k === 'other') return v > 0 ? pair(act('plus', 'It’s extra pay', `Adds ${fmt(v)}`), act('minus', 'It’s a minus', `Takes ${fmt(v)} off`)) : acts(act('plus', 'It’s not there', 'Takes it out'));
  const by = moveBy(row.money, v);
  if (Math.abs(by) <= PENCE) return `<p>That’s ${by ? 'only pence out, which is rounding' : 'the same as this page'}.</p>${acts(act('count', 'Count it as the same'))}`;
  if (spare) return `<p>This page already ${spare < 0 ? `takes ${fmt(-spare)} off` : `adds ${fmt(spare)}`} in “Any other payslip adjustment”. Is that for this line?</p>${acts(act('claim', 'Yes'), act('apart', 'No, something else'))}`;
  const use = act('move', `Use ${fmt(v)}`, by < 0 ? `Takes ${fmt(-by)} off` : `Adds ${fmt(by)}`);
  return k === 'basic' ? basicWhich(use, peerDaysIn(by, rates, peer), peer) : acts(use);
}
/** Basic Pay is more than the hours: days of Peer Training are in it, and a grade is what they are paid at. @param {string} use @param {number} days that would be the difference, or 0 @param {number} peer the days this page has */
function basicWhich(use, days, peer) {
  const both = pair(use, act('settings', 'My hours are right', 'So check your grade'));
  return days ? `<p><strong>Did you do ${days}${peer ? ' more' : ''} day${days > 1 ? 's' : ''} of Peer Training?</strong> That’s training a colleague: it’s paid in Basic Pay, and this page has ${peer ? `only ${peer}` : 'none'}.</p>${acts(act('peer', `Yes, add ${days > 1 ? 'them' : 'it'}`))}<p><strong>If not:</strong></p>${both}` : both;
}
/** The days of Peer Training that make Basic Pay `by` more, two hours each, or 0. @param {number} by @param {CheckFacts['rates']} rates @param {number} peer the days this page has, of the payslip's every day (paycalc-hours-inputs.js → stepPeer) */
export function peerDaysIn(by, rates, peer) {
  const days = rates ? Math.round(by / (2 * rates.rate)) : 0;
  return rates && days > 0 && days + peer <= PAYDAY_INTERVAL_DAYS && Math.abs(by - days * 2 * rates.rate) <= PENCE ? days : 0;
}

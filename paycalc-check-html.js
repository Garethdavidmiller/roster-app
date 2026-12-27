// @ts-check
/**
 * paycalc-check-html.js — "Check Your Payslip", the words and the markup. Pure: a view in (paycalc-check.js), an HTML
 * string out; the card finds each control by its `data-` name.
 *
 * NEVER: guess why a line differs; name a payslip line nobody has seen on one; say anything in red; put a £ in the note, which
 * leaves the member's phone. THE TAX CODE COMES BEFORE THE YEAR TO DATE FIGURES, always (owner): a wrong code makes them worse.
 */

import { fmt, decimalToHM, listWords, HOURS_LABELS } from './paycalc-format.js';
import { fmtHrsMins } from './paycalc-breakdown.js';
import { formatWeekdayDate } from './date-format.js';
import { lineOf, PENCE } from './paycalc-check.js';
import { nameOf, fullNameOf, PLACE, codePlace, isWeekly, whatOf } from './paycalc-check-names.js';

/** @typedef {import('./paycalc-check.js').CheckView} CheckView */
/** @typedef {import('./paycalc-check.js').CheckRow} CheckRow */
/** @typedef {import('./paycalc-check.js').Check} Check */
/** @typedef {{ week: Date, days: Date[], mins: number }} CalendarWeek */
/**
 * What the words need besides the view.
 * @typedef {{
 *   payslip: string, kind: import('./paycalc-check-names.js').PayslipKind,
 *   mine: import('./paycalc-check.js').CheckFigures,
 *   code: { shown: string, recognised: boolean },
 *   ytd: { copy: string, from: string, next: boolean },
 *   lumps: { k: 'hpp'|'bp', amount: number|null }[],
 *   inScheme: boolean, loanOff: boolean,
 *   weeks: (cat: string) => CalendarWeek[]|null,
 * }} CheckFacts
 *   payslip — its payday, "18 December"; kind — which of the two payslips it is, '' until said; mine — the estimate on this page's own hours; ytd — the payslip whose Year to Date
 *   figures would bring this estimate closer (`copy`), and the one those in use came from (`from`), '' for none; `next`:
 *   this payslip's own can bring the NEXT one closer; lumps — money
 *   this payslip should carry that the estimate leaves out (null: no figure yet); inScheme — a pension is being paid; loanOff — "Student loan was not deducted on this payslip" is ticked;
 *   weeks — the calendar's days for an hours line, null where it cannot say
 */

const nb = (/** @type {string} */ s) => s.replaceAll(' ', '\u00a0');
/** Minutes as the page says them: "7h 15m", never split across a line, or "none". @param {number} mins */
const said = mins => (mins > 0 ? nb(fmtHrsMins(mins / 60)) : 'none');
/** Hours as the payslip prints them. @param {number} h */
const dec = h => h.toFixed(2);
/** A date's day and month as the payslip prints them. @param {Date} d */
const printed = d => `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`;
/** An act. `what`: what it changes, on a line of its own. @param {string} act @param {string} words @param {string} [what] */
const act = (act, words, what = '') => `<button type="button" class="btn-action btn-secondary" data-do="${act}">${words}${what ? `<small>${what}</small>` : ''}</button>`;
const acts = (/** @type {string[]} */ ...xs) => `<div class="pck-acts">${xs.join('')}</div>`;
/** Two answers to one question: equal, side by side. */
const pair = (/** @type {string} */ a, /** @type {string} */ b) => `<div class="pck-pair">${a}${b}</div>`;
const next = act('next', 'Carry on to the next line');
const settings = act('settings', 'Open Your Settings');

/** A box to type in. @param {string} label @param {{ hint?: string, code?: boolean, none?: boolean }} [o] */
const box = (label, { hint = '', code = false, none = false } = {}) => `<label class="field-eyebrow" for="payCheckIn">${label}</label>`
  + `<div class="pck-ask"><input type="text" id="payCheckIn" autocomplete="off" enterkeyhint="done" ${code ? 'autocapitalize="characters" spellcheck="false"' : 'inputmode="decimal"'}${hint ? ' aria-describedby="payCheckInHint"' : ''}>`
  + `${none ? act('none', 'It’s not there') : ''}</div>${hint ? `<p class="pck-hint" id="payCheckInHint">${hint}</p>` : ''}<div class="pck-which" id="payCheckWhich"></div>`;

/** The two answers. @param {string} k @param {string} name @param {string} figure @param {'same'|'diff'|null} answer */
const seg = (k, name, figure, answer) => `<div class="pck-seg" role="group" aria-label="${name}, ${figure}. Is it the same on your payslip?">`
  + `<button type="button" data-say="same" data-k="${k}" aria-pressed="${answer === 'same'}">Same</button>`
  + `<button type="button" data-say="diff" data-k="${k}" aria-pressed="${answer === 'diff'}">Different</button></div>`;

/** A line's face: its mark (drawn by the stylesheet), its name with a quiet line under it, and its figure. @param {'same'|'diff'|null} answer @param {string} name @param {string} sub @param {string} figure */
const face = (answer, name, sub, figure) => `<span class="pck-mark" aria-hidden="true"></span>`
  + `<span><span class="pck-name">${name}</span>${sub ? `<span class="pck-sub">${sub}</span>` : ''}</span><span class="pck-amt">${figure}</span>`
  + (answer ? `<span class="visually-hidden">${answer === 'same' ? 'the same on yours' : 'different on yours'}</span>` : '');
/** A line's row: `data-line` is what it wears its colour by. @param {string} k @param {'same'|'diff'|null} answer @param {string} [more] */
const row = (k, answer, more = '') => `<li class="pck-line${answer ? ` pck-line--${answer}` : ''}${more}" data-line="${k}">`;

/** One of the two totals, asked. @param {'bank'|'total'} k @param {string} name @param {string} where @param {number} figure */
const askTotal = (k, name, where, figure) => `<ul class="pck-list">${row(k, null, ' pck-line--now pck-line--total')}<div class="pck-row">${face(null, name, where, fmt(figure))}</div>${seg(k, name, fmt(figure), null)}</li></ul>`;
/** One answered: a tap asks it again. @param {'bank'|'total'} k @param {string} name @param {'same'|'diff'|null} answer @param {number} figure @param {string} [sub] */
const saidTotal = (k, name, answer, figure, sub = '') => `${row(k, answer, ' pck-line--total')}<button type="button" class="pck-row" data-again="${k}">${face(answer, name, sub, fmt(figure))}</button></li>`;

/** The payslip's names nobody would guess, said plainly under them, in the colour of their part of the share bar. @type {Record<string, string>} */
const PLAIN = { pension: 'Your pension', tax: 'Income Tax', ni: 'National Insurance' };

/** The calendar's own days for an hours line, a row for each week. A line printed once a week has those rows to find; any other has the days alone.
 *  @param {CalendarWeek[]} weeks @param {string} title @param {boolean} decimals its hours as the payslip prints them */
const weeksHtml = (weeks, title, decimals) => `<div class="pck-weeks"><b>${title}</b>${weeks.map(w =>
  `<span><strong>${printed(w.week)}</strong><span>${w.days.map(d => nb(formatWeekdayDate(d))).join(', ')}</span><span>${decimals ? dec(w.mins / 60) : said(w.mins)}</span></span>`).join('')}</div>`;

/** @param {CalendarWeek[]} weeks */
const minsIn = weeks => weeks.reduce((n, w) => n + w.mins, 0);
/** Whether the calendar's hours are the hours on this page: only then can it say which lines to look for. @param {CalendarWeek[]} weeks @param {number|null} hours */
const agrees = (weeks, hours) => weeks.length > 0 && minsIn(weeks) === Math.round((hours ?? 0) * 60);

/** That payslip has room for fifteen lines, and adds the rest together as "Other" (seen on a pay rise's payslip). */
const IN_OTHER = 'Not there? A full payslip adds some lines together as “Other”. If yours has one, choose Same.';

/** What to do about a line that differs. @param {CheckRow} row @param {CheckFacts} facts @param {Check} check */
function helpHtml(row, facts, check) {
  const { line } = row, k = line.k;
  if (line.hours) {
    const weeks = facts.weeks(k) ?? [];
    return (weeks.length && !agrees(weeks, row.hours) ? weeksHtml(weeks, 'Your calendar has these instead', facts.kind === 'hours') : '')
      + (facts.kind === 'plain' ? box(`${nameOf(k, 'plain')} on your payslip (£)`, { none: row.money > 0, hint: IN_OTHER }) : box('Hours on your payslip', { none: (row.hours ?? 0) > 0, hint: isWeekly(k, facts.kind) ? 'More than one line? Add them together.' : '' }));
  }
  if (k === 'basic' || k === 'london') return box(`${line.name} on your payslip (£)`, { hint: facts.kind === 'plain' ? (k === 'london' ? IN_OTHER : 'Add the two lines together.') : k === 'london' ? 'There can be more than one line. Add them together.' : '' });
  if (k === 'other') return box('How much is it on yours? (£)');
  if (k === 'pension') return facts.inScheme ? box(`${line.name} on your payslip (£)`)
    : `<p>Your Settings say you’re not in the pension scheme. If your payslip has this line, change it there.</p>${acts(settings, next)}`;
  if (k === 'bp') return `<p>Type what your payslip paid in the Pay Rise Back Pay card, and this estimate will use it.</p>${acts(act('bp', 'Open Pay Rise Back Pay'), next)}`;
  if (k === 'hpp') return `<p>Type what your payslip paid in the Holiday Pay Premium card, and this estimate will use it.</p>${acts(act('hpp', 'Open Holiday Pay Premium'), next)}`;
  if (k === 'ni') return `<p>This estimate works out letter A. If yours has another letter, that’s why.</p>${acts(next)}`;
  if (k === 'sl') return row.money > 0
    ? pair(act('noloan', 'It’s not there', 'Leaves it out'), act('loan', 'It’s there', 'Check your plan'))
    : facts.loanOff ? `<p>This page says no student loan was taken this time.</p>${acts(act('withloan', 'It was taken', 'Puts it back'), next)}`
    : `<p>Check your plan in Your Settings, and this estimate will take it off too.</p>${acts(act('loan', 'Open Your Settings'), next)}`;
  return taxHtml(facts, check);
}

/** Who puts a payslip right (owner, 27 Dec 2026). */
const WHO = 'Resources or your manager';
/** What copying this payslip's own figures is for. */
const NEXT_TIME = 'Copy this payslip’s Year to Date figures, and your next estimate will be closer.';

/** Tax: the code first, then how payroll works it out over the year. @param {CheckFacts} facts @param {Check} check */
function taxHtml({ kind, code, ytd }, check) {
  const where = codePlace(kind);
  if (!code.recognised) return `<p>The Tax Code in Your Settings${code.shown && `, <strong>${code.shown}</strong>,`} isn’t one the calculator recognises, so this estimate uses the standard allowance. ${where}</p>${box('Tax Code on your payslip', { code: true })}`;
  if (check.codeOk === 'no') return `<p>${where}</p>${box('Tax Code on your payslip', { code: true })}`;
  if (check.codeOk !== code.shown) return `<p>Check the Tax Code first. ${where} Is it <strong>${code.shown}</strong>?</p>${acts(act('codeyes', `Yes, ${code.shown}`), act('codeno', 'No, different'))}`;
  const open = act('ytd', 'Open Year to Date Figures');
  if (ytd.copy) return `<p>The code is right, so it’s how payroll works tax out: over your whole year so far. Copy the Year to Date figures from your <strong>${nb(ytd.copy)}</strong> payslip, and this estimate will too.</p>${acts(open, next)}`;
  if (ytd.from) return `<p>The code is right. This estimate counts your Year to Date figures as copied from your <strong>${nb(ytd.from)}</strong> payslip, so check they came from that one.</p>${acts(open, next)}`;
  return `<p>The code is right, so it’s only how payroll worked your tax out, over your whole year so far.${ytd.next ? ` ${NEXT_TIME}` : ''}</p>${ytd.next ? acts(open, next) : acts(next)}`;
}

/** One line of the walk. @param {CheckRow} r @param {CheckFacts} facts @param {Check} check */
function lineHtml(r, facts, check) {
  const { line, answer, now } = r, extra = check.extra === line.k && !r.money;
  const figure = extra ? '–' : fmt(r.money);
  const sub = extra ? 'Not on this estimate' : line.k === 'basic' && facts.kind === 'plain' ? 'With Ord Basic Pay @ 1.0' : r.hours !== null ? `<span${line.hours ? ' class="pck-chip"' : ''}>${line.k === 'sat' && facts.kind === 'hours' ? 'Saturdays: ' : ''}${facts.kind === 'plain' ? said(Math.round(r.hours * 60)) : `${dec(r.hours)} hours${Number.isInteger(r.hours) ? '' : ` (${fmtHrsMins(r.hours)})`}`}</span>` : PLAIN[line.k] ? `<span class="pck-chip">${PLAIN[line.k]}</span>` : '';
  const shown = extra ? 'diff' : answer, weeks = (now && line.hours && facts.weeks(line.k)) || [], known = agrees(weeks, r.hours);
  const weekly = isWeekly(line.k, facts.kind);
  const what = `<p class="pck-what">${whatOf(line.k, facts.kind)}${weekly && !known ? ' Each week has a line of its own.' : ''}</p>${known ? weeksHtml(weeks, weekly ? 'Each line is dated the Saturday its week ended' : 'Your calendar’s days, by the Saturday each week ended', facts.kind === 'hours') : ''}`;
  const words = face(shown, nameOf(line.k, facts.kind), sub, figure);
  // The question in hand has nothing to fold back to, so it is no button: pressed, it could only open again.
  return row(line.k, shown, now ? ' pck-line--now' : '') + (now && !shown ? `<div class="pck-row">${words}</div>` : `<button type="button" class="pck-row" data-open="${line.k}" aria-expanded="${now}">${words}</button>`)
    + (now ? `${what}${extra ? '' : seg(line.k, fullNameOf(line.k, facts.kind), figure, answer)}${shown === 'diff' ? `<div class="pck-help">${helpHtml(r, facts, check)}</div>` : ''}` : '') + '</li>';
}

/** A deduction inside a sentence. @type {Record<string, string>} */
const TAKEN = { tax: 'the tax', ni: 'the National Insurance', sl: 'the student loan' };

/** Nothing left to ask in this half. @param {CheckView} view @param {CheckFacts} facts @param {Check} check */
function endHtml(view, facts, check) {
  const chip = (/** @type {string} */ k, /** @type {string} */ words) => `<button type="button" class="btn-action btn-secondary btn-small" data-line="${k}" data-extra="${k}">${words}</button>`;
  const chips = `<div class="pck-chips">${view.absent.map(l => chip(l.k, fullNameOf(l.k, facts.kind))).join('')}${chip('else', 'Something else')}</div>`;
  if (view.half === 'pay') return `<div class="pck-tile" tabindex="-1"><h3 aria-level="4">Yours has a line that isn’t here</h3>`
    + (check.extra === 'else' ? box('How much is it? (£)') : `<p>Look for one that isn’t in the list above. ${facts.kind === 'plain' ? '“Absence Offset” and “Absence Payment” cancel each other out, so leave them.' : 'An absence or a correction can have a line of its own.'} Which is it?</p>${chips}<p class="pck-hint">Can’t find one? Select any line above to check it again. Only pence out is rounding: choose Same.</p>`) + '</div>';
  // The pay before tax matched, so whatever is left is in the deductions; what the pay half found is still said, first.
  const { copy, next: helpsNext } = facts.ytd, out = view.rows.filter(r => r.answer === 'diff').map(r => r.line.k), taxOut = out.includes('tax');
  if (out.length || check.extra === 'else') {
    const found = [changedWords(check.changes), ...stillOut(check)].filter(Boolean).join(' '), first = !found && !view.disputes.length;
    const rest = out.length ? `The only ${first ? '' : 'other '}difference is ${listWords(out.map(k => TAKEN[k]))}.${taxOut && helpsNext && !copy ? ` ${NEXT_TIME}` : ''}`
      : 'This estimate only takes off tax, National Insurance, your pension and student loans. Your payslip takes off something more, so your bank is that much less.';
    const open = taxOut && (copy || helpsNext) ? act('ytd', 'Open Year to Date Figures') : '', then = `<p>${rest}</p>${open}`;
    if (view.disputes.length) return askHtml(view, facts, check, then);
    return first ? okHtml(payHead(check), rest, open) : okHtml(payHead(check), found, calendarBehind(check.changes, facts) + then);
  }
  return `<div class="pck-tile" tabindex="-1"><h3 aria-level="4">Yours takes off something that isn’t here</h3><p>Look for a deduction that isn’t in the list above. Which is it?</p>${chips}</div>`;
}

/** The figures of the lines kept against the payslip. @param {CheckView} view @param {CheckFacts} facts @param {Check} check */
const disputed = (view, facts, check) => view.disputes.map(cat => ({ cat, name: HOURS_LABELS[cat], line: fullNameOf(cat, facts.kind),
  mine: Math.round((facts.mine.hours[cat] ?? 0) * 60), theirs: check.slip[cat], weeks: facts.weeks(cat) ?? [] }));

/**
 * The note to copy: what the payslip says, what they worked and when. No £, no name.
 * @param {CheckView} view @param {CheckFacts} facts @param {Check} check @returns {string}
 */
export function noteText(view, facts, check) {
  const lines = disputed(view, facts, check).map(d => {
    // The dates only where the calendar's hours are the hours claimed, or they would argue with the figure beside them.
    const days = agrees(d.weeks, d.mine / 60) ? d.weeks.flatMap(w => w.days).map(day => formatWeekdayDate(day)) : [];
    const theirs = d.theirs <= 0 ? `it shows nothing for ${d.line}` : facts.kind === 'plain' ? `it pays me for ${fmtHrsMins(d.theirs / 60)} of ${d.line}` : `it shows ${dec(d.theirs / 60)} hours for ${d.line}`;
    return `${theirs}, and I worked ${d.mine > 0 ? `${fmtHrsMins(d.mine / 60)} of` : 'no'} ${d.name}${days.length ? ` (${listWords(days)})` : ''}`;
  });
  return `Hello. I’ve checked my ${facts.payslip} payslip: ${lines.join('; ')}. Could you look into it, please?`;
}

/** What a line this page has no name for is called. */
export const EXTRA_LINE = 'The extra line';
/** What this check changed, said once it matches. @param {Check['changes']} changes */
const changedWords = changes => (changes.length === 1 ? `${changes[0].name} was the difference. ${changes[0].now}` : changes.length ? `The differences were ${listWords(changes.map(c => c.name.replace(/^The /, 'the ')))}.` : '')
  + (changes.some(c => c.name === EXTRA_LINE) ? ` If you don’t know what the extra line is for, ask ${WHO}.` : '');

/** What is still out on a line with no box of its own. Pence are rounding: nothing to ask about. @param {Check} check @returns {string[]} */
const stillOut = check => Object.entries(check.moved).filter(([, by]) => Math.abs(by) > PENCE + 1e-9).map(([k, by]) => `${lineOf(k)?.name} is ${fmt(Math.abs(by))} ${by < 0 ? 'less' : 'more'} on your payslip than this page works out. If you don’t know why, ask ${WHO}.`);
/** The pay before tax the same, nothing in dispute: right, unless a line of it is still out. @param {Check} check */
const payHead = check => (stillOut(check).length ? 'Your pay before tax matches' : 'Your pay is right');
/** A good end. @param {string} head @param {string} words @param {string} [more] */
const okHtml = (head, words, more = '') => `<div class="pck-tile pck-tile--ok" tabindex="-1"><h3 aria-level="4"><span aria-hidden="true">✓</span> ${head}</h3><p>${words}</p>${more}</div>`;

/** Where the payslip was right and the calendar still says otherwise. @param {Check['changes']} changes @param {CheckFacts} facts */
function calendarBehind(changes, facts) {
  const behind = changes.filter(c => { const weeks = c.cat ? facts.weeks(c.cat) : null; return weeks && minsIn(weeks) !== c.mins; });
  return behind.length ? `<p>Your calendar still has different hours for ${listWords(behind.map(c => c.name))}. Put them right with Change a Shift, so the two agree.</p>${act('calendar', 'Open your calendar')}` : '';
}

/** The bank is the same: the end of a check. @param {CheckView} view @param {CheckFacts} facts @param {Check} check */
function doneHtml(view, facts, check) {
  if (view.disputes.length) return askHtml(view, facts, check);
  return okHtml('Your payslip matches', [changedWords(check.changes), ...stillOut(check)].filter(Boolean).join(' ') || 'There’s nothing else to check.', calendarBehind(check.changes, facts));
}

/** Hours kept against the payslip: what to ask, and the note. It ends every check that has any, or a payslip short of hours is called right
 *  because the tax differs too. @param {CheckView} view @param {CheckFacts} facts @param {Check} check @param {string} [more] what else is out */
function askHtml(view, facts, check, more = '') {
  const list = disputed(view, facts, check), off = stillOut(check), gap = facts.mine.money.net - view.net, only = list.length === 1 && !off.length && !more;
  const each = list.map(d => `You worked <strong>${said(d.mine)}</strong>${list.length > 1 ? ` of ${d.name}` : ''}, and your payslip shows <strong>${said(d.theirs)}</strong>.`);
  return `<div class="pck-tile pck-tile--ask" tabindex="-1"><h3 aria-level="4">Ask ${WHO} about ${listWords(list.map(d => d.name))}</h3><p>${each.join(' ')} That’s about <strong>${fmt(Math.abs(gap))} ${gap > 0 ? 'less' : 'more'}</strong> in your bank${only ? ', and it’s the only difference' : ''}.</p>${off.map(o => `<p>${o}</p>`).join('')}`
    + `<p class="pck-note" id="payCheckNote">${noteText(view, facts, check).replace(/(\d)(h|) (?=\d+m|[A-Z][a-z]{2}\b)/g, '$1$2\u00a0')}</p>${act('copy', 'Copy this note')}${calendarBehind(check.changes, facts)}${more}</div>`;
}

/** @type {Record<'hpp'|'bp', string>} */
const LUMP = { hpp: 'Holiday Pay Premium', bp: 'pay rise back pay' };
/** Money this payslip should carry and the estimate leaves out: offered before the first question, or the two can never match. */
function lumpsHtml(/** @type {CheckFacts['lumps']} */ lumps) {
  if (!lumps.length) return '';
  const it = lumps.length > 1 ? 'them' : 'it';
  return `<div class="pck-tile" data-line="hpp"><p>This payslip should have your <strong>${listWords(lumps.map(l => LUMP[l.k]))}</strong> on it, and this estimate leaves ${it} out. Add ${it} first, so the two can match.</p>`
    + `${acts(...lumps.map(l => (l.amount === null ? act('hpp', 'Open Holiday Pay Premium') : act(`add-${l.k}`, `Add ${fmt(l.amount)}`, lumps.length > 1 ? `Your ${LUMP[l.k]}` : ''))))}</div>`;
}
/** What is said of a lump once it is added. @param {'hpp'|'bp'} k */
export const lumpAdded = k => `Your ${LUMP[k]} is added`;

/** The folded card's line while a payslip is still to be checked: its chip says which. */
export const TO_CHECK = 'Got this payslip? See if it matches';
/**
 * How the check stands, for the folded card's own line and its tile. Every pay line the same is an end too: only the deductions
 * differ, and nothing is left to ask. @param {CheckView} view @param {Check} check @param {boolean} due it is the payslip to check now
 * @returns {{ state: 'ok'|'ask'|'todo'|'', hint: string }}
 */
export function headOf(view, check, due) {
  const ended = view.step === 'done' || (view.step === 'lines' && view.half === 'ded' && !view.now && (check.extra === 'else' || view.rows.some(r => r.answer === 'diff')));
  if (ended && view.disputes.length) return { state: 'ask', hint: `Ask ${WHO} about ${listWords(view.disputes.map(cat => HOURS_LABELS[cat]))}` };
  if (ended) return { state: 'ok', hint: `✓ ${view.step === 'done' ? 'It matches' : payHead(check)}` };
  return { state: due ? 'todo' : '', hint: TO_CHECK };
}

/** The way to the other kind, where this one was the wrong answer. */
const OTHER_KIND = { hours: 'My payslip has no Hours column', plain: 'My payslip has an Hours column' };

/**
 * The whole check, as it stands.
 * @param {CheckView} view @param {CheckFacts} facts @param {Check} check
 * @returns {string}
 */
export function checkHtml(view, facts, check) {
  const undo = check.undo ? ' <button type="button" class="pck-link" data-do="undo">Undo</button>' : '';
  const again = view.step !== 'bank' || check.note ? `<p class="pck-foot"><button type="button" class="pck-link" data-do="restart">Start again</button>${facts.kind && view.step !== 'done' ? `<button type="button" class="pck-link" data-do="${facts.kind === 'plain' ? 'hours' : 'plain'}">${OTHER_KIND[facts.kind]}</button>` : ''}</p>` : '';
  const lead = (/** @type {string} */ words) => `<p class="pck-lead">${words}</p>`;
  if (view.step === 'bank') return lumpsHtml(facts.lumps) + lead(`${check.note || 'Is this the same on yours? Up to £2 out is normal rounding, so count it as the same.'}${undo}`)
    + askTotal('bank', nameOf('bank', facts.kind), PLACE.bank[facts.kind], view.net) + again;
  if (view.step === 'done') return doneHtml(view, facts, check) + again;
  const bank = saidTotal('bank', nameOf('bank', facts.kind), 'diff', view.net, view.keptNet !== null && view.answers.bank === 'diff' && Math.abs(view.keptNet - view.net) >= 0.005 ? `${fmt(view.keptNet)} on yours` : '');
  const note = check.note ? lead(`${check.note}${undo}`) : '';
  if (view.step === 'kind') return `${note}<ul class="pck-list">${bank}</ul><div class="pck-tile"><h3 aria-level="4">Does yours have an Hours column?</h3><p>There are two kinds of payslip, and a few lines have different names.</p>${pair(act('hours', 'Yes, it does', 'Hours, Rate and Amount'), act('plain', 'No, just Cash', 'It says NET PAY at the end'))}</div>${again}`;
  if (view.step === 'total') return `${note}<ul class="pck-list">${bank}</ul>${lead('Now your pay before tax. It tells you which half to look in. A few pence out is rounding, so count it as the same.')}${askTotal('total', nameOf('total', facts.kind), PLACE.total[facts.kind], view.total)}${again}`;
  return `${note}<ul class="pck-list">${bank}${saidTotal('total', nameOf('total', facts.kind), view.answers.total, view.total)}</ul>`
    + lead(view.half === 'pay' ? 'So it’s one of these. Start at the top. A few pence out is rounding, so count it as the same.'
      : `${view.disputes.length || stillOut(check).length ? 'Your pay before tax is the same now' : 'Your pay is right'}, so it’s one of these.`)
    + `<ul class="pck-list">${view.rows.map(r => lineHtml(r, facts, check)).join('')}</ul>${view.now ? '' : endHtml(view, facts, check)}${again}`;
}

/** What a typed £ changes a line by. @param {number} now @param {number} v */
export const moveBy = (now, v) => Math.round((v - now) * 100) / 100;
/** Minutes typed as the payslip prints them ("8.25"), or null. @param {number|null} v decimal hours */
export const minsOf = v => { const hm = v === null ? null : decimalToHM(v); return hm ? hm.h * 60 + hm.m : null; };

/** What is said once a box is left holding something that does not read. @param {boolean} hours */
export const unreadHtml = hours => `<p class="val-warn show is-fault"><span aria-hidden="true">⚠</span> ${hours ? 'Type the hours as your payslip prints them, for example 8.25' : 'Type the amount in pounds and pence, for example 1,234.56'}</p>`;

/**
 * What can be done with the figure in the box, or '' while it does not read.
 * @param {string} k the line it is about ('else': one this page has no name for) @param {number|null} v  the figure typed, null for none
 * @param {string} text  the box's text, for the tax code @param {{ row: CheckRow|undefined, readsCode: boolean, mine: number, spare: number, plain?: boolean }} o
 *   plain — its payslip prints no hours, so `v` was worked out from the £ typed; mine — the member's OWN minutes for an hours line, which the row shows only until they keep them against the payslip;
 *   spare — what "Any other payslip adjustment" holds that is not yet known to be for a line, nor said not to be for this one
 * @returns {string}
 */
export function whichHtml(k, v, text, { row, readsCode, mine, spare, plain }) {
  if (k === 'tax') {
    if (text.length < 2) return '';
    if (!readsCode) return text.length < 4 ? '' : '<p>That isn’t a tax code this page knows. Most look like 1257L.</p>';
    return acts(act('code', `Use ${text}`, 'Changes the Tax Code in Your Settings'));
  }
  if (v === null || v < 0) return '';
  if (k === 'else') return v > 0 ? pair(act('add', 'It’s extra pay', `Adds ${fmt(v)}`), act('take', 'It’s a minus', `Takes ${fmt(v)} off`)) : '';
  if (!row) return '';
  if (row.line.hours) {
    const theirs = /** @type {number} */ (minsOf(v)), shown = Math.round((row.hours ?? 0) * 60);
    if (shown !== mine && theirs === mine) return `<p>That’s the same as yours, so there’s nothing to ask about here.</p>${acts(act('agree', 'Count it as the same'))}`;
    if (shown !== mine && theirs === shown) return `<p>That’s what you said before.</p>${acts(next)}`;
    if (theirs === mine && plain) return `<p>That comes to the same hours as this page. What’s left is pence, which is rounding.</p>${acts(act('count', 'Count it as the same'))}`;
    if (theirs === mine) return `<p>That’s the same as this page. If the money is only pence out, that’s rounding. If it’s more, it’s the rate: check your grade in Your Settings.</p>${acts(act('count', 'Count it as the same'), settings)}`;
    return `<p><strong>Which is right?</strong> It could be either: something missed in your calendar or on this page, or a mistake on the payslip. Check the days you worked.</p>${pair(act('theirs', `Payslip: ${said(theirs)}`, 'Changes this page'), act('mine', `Mine: ${said(mine)}`, 'We’ll help you ask'))}`;
  }
  if (k === 'pension') return Math.abs(v + row.money) < 0.005 ? `<p>That’s the same as this page.</p>${acts(act('count', 'Count it as the same'))}`
    : acts(act('pension', `Use ${fmt(v)}`, 'Changes the pension on this payslip'));
  // Which way it goes is always asked: a figure is typed without its sign, and a wrong ± is what this line gets wrong.
  if (k === 'other') return v > 0 ? pair(act('plus', 'It’s extra pay', `Adds ${fmt(v)}`), act('minus', 'It’s a minus', `Takes ${fmt(v)} off`)) : acts(act('plus', 'It’s not there', 'Takes it out'));
  const by = moveBy(row.money, v);
  if (Math.abs(by) <= PENCE) return `<p>That’s ${by ? 'only pence out, which is rounding' : 'the same as this page'}.</p>${acts(act('count', 'Count it as the same'))}`;
  if (spare) return `<p>This page already ${spare < 0 ? `takes ${fmt(-spare)} off` : `adds ${fmt(spare)}`} in “Any other payslip adjustment”. Is that for this line?</p>${acts(act('claim', 'Yes'), act('apart', 'No, something else'))}`;
  const use = act('move', `Use ${fmt(v)}`, by < 0 ? `Takes ${fmt(-by)} off` : `Adds ${fmt(by)}`);
  return k === 'basic' ? pair(use, act('settings', 'My hours are right', 'So check your grade')) : acts(use);
}

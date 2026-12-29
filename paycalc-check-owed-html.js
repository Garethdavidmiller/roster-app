// @ts-check
/**
 * paycalc-check-owed-html.js — "Check Your Payslip", the words for what an EARLIER payslip got wrong: the question on the next one, how it was
 * answered, and the earlier payslip's own end once it is put right. Pure; the rules are paycalc-check-owed.js's, what is never said paycalc-check-html.js's.
 *
 * IT IS A MONTH LATER, AND FORGOTTEN (owner, 28 Dec 2026). So each says where it is remembered from: which payslip, that they said so when they checked
 * it, and the day it was worked, off the calendar. Never "the missing hours" alone.
 */

import { fmt, listWords, HOURS_LABELS } from './paycalc-format.js';
import { fmtHrsMins } from './paycalc-breakdown.js';
import { nameOf, fullNameOf, placeSaid } from './paycalc-check-names.js';
import { act, box, claimWords, daysOn, face, had, hads, lead, link, LUMP, nb, pair, row, said } from './paycalc-check-parts.js';

/** @typedef {import('./paycalc-check.js').CheckView} CheckView */
/** @typedef {import('./paycalc-check-html.js').CheckFacts} CheckFacts */
/** @typedef {import('./paycalc-check-owed.js').Owed} Owed */

/** Hours, whichever way they are out. @param {number} mins */
const much = mins => said(Math.abs(mins));
const strong = (/** @type {string} */ s) => `<strong>${s}</strong>`;
/** A payslip by its date, in one piece. */
const slip = (/** @type {string} */ s) => strong(nb(s));
const nameIt = (/** @type {string} */ cat) => (cat === 'hpp' ? LUMP.hpp : HOURS_LABELS[cat]);
const once = (/** @type {string[]} */ xs) => [...new Set(xs)];

/** The folded card's line while an earlier payslip's hours are to be looked for on this one: what, and from which. More than one thing is that payslip put right, or it is three lines on a phone.
 *  @param {Pick<Owed, 'cat'|'mins'|'payslip'>[]} items */
export function lookLine(items) {
  const [o] = items, slips = once(items.map(x => x.payslip));
  return `Got this payslip? See if it ${items.length === 1 && o.mins > 0 ? `has the ${nameIt(o.cat)} missing from ${nb(o.payslip)}` : `puts your ${listWords(slips.map(nb))} ${slips.length > 1 ? 'ones' : 'one'} right`}`;
}
/** The minutes of it already put right, on a payslip since: what is left is not what that payslip was short of. @param {Owed} o */
const sinceThen = o => { const n = o.cat === 'hpp' ? 0 : o.own - o.shown - o.mins; return n * o.mins > 0 ? Math.abs(n) : 0; };
/** When it was worked, how much of it was there, and how much has come since. @param {Owed} o @param {CheckFacts['owedWeeks']} owedWeeks */
function workedOn(o, owedWeeks) {
  const days = daysOn(owedWeeks(o) ?? [], o.own).replace(/(\w+) (\d+) (\w+)/g, (_, ...d) => nb(d.slice(0, 3).join(' ')));
  const since = sinceThen(o);
  if (!o.shown && !since) return days && `You worked it on ${days}.`;
  return `${o.shown ? `It showed ${said(o.shown)}, and you` : 'You'} worked ${said(o.own)}${days && ` (${days})`}.${since ? ` ${said(since)} has been put right since.` : ''}`;
}

/** What each earlier payslip got wrong. @param {Owed[]} items @param {CheckFacts['owedWeeks']} owedWeeks */
function wasOut(items, owedWeeks) {
  const slips = once(items.map(o => o.payslip)), short = items.every(o => o.mins > 0), over = items.every(o => o.mins < 0);
  const chips = items.map(o => had(o.cat, `${HOURS_LABELS[o.cat]} ${much(o.mins)}${short || over ? '' : o.mins > 0 ? ' short' : ' too many'}${slips.length > 1 ? `, ${o.payslip}` : ''}`));
  const days = items.map(o => ({ o, on: items.length > 1 ? daysOn(owedWeeks(o) ?? [], o.own) : workedOn(o, owedWeeks) })).filter(d => d.on);
  const which = `your ${listWords(slips.map(slip))} payslip${slips.length > 1 ? 's' : ''}`, left = (short || over) && items.some(sinceThen);   // some of it has come since: this is what is left
  const how = `${which}, ${slips.length > 1 ? 'they' : 'it'} ${short ? `${slips.length > 1 ? 'were' : 'was'} short of` : over ? 'paid too much of' : 'had different hours for'}`;
  return `<p>${left ? `Still ${short ? 'missing' : 'to be taken back'} from ${which}` : `When you checked ${how}`}:</p>${hads(chips)}`
    + (days.length ? `<p class="pck-hint">${days.map(d => (items.length > 1 ? `${HOURS_LABELS[d.o.cat]}: ${d.on}.` : d.on)).join(' ')}</p>` : '');
}

/** The question an earlier payslip leaves for this one. @param {CheckView} view @param {CheckFacts} facts @param {boolean} looked neither figure was theirs */
export function owedHtml({ owed }, { kind, looked: money, premium, owedWeeks }, looked) {
  const { pick, look, undecided } = owed;
  if (pick) {
    const where = placeSaid(pick.k, kind).replace('NET PAY', nb('NET PAY'));
    return `<div class="pck-tile" tabindex="-1"><h3 aria-level="4">${premium ? 'Was' : 'First, was'} this put right?</h3>${wasOut(undecided, owedWeeks)}<p>Which of these is ${strong(nameOf(pick.k, kind))} on this one? ${where}.</p>`
      + `${pair(act('owed-all', fmt(pick.all), undecided.length > 1 ? 'All put right' : 'Put right'), act('owed-none', fmt(pick.none), 'Not yet'))}<p class="pck-hint">${pick.k === 'bank' ? 'Up to £2' : 'A few pence'} out is normal rounding.</p></div>`;
  }
  if (!look) return '';
  if (look.cat === 'hpp') return `<div class="pck-tile" data-line="hpp" tabindex="-1"><h3 aria-level="4">First, your ${LUMP.hpp}</h3><p>It wasn’t on your ${slip(look.payslip)} payslip when you checked it. If it’s on this one, what does it say?</p>${box(`${nameOf('hpp', '')} on your payslip (£)`, { none: 'nohpp' })}</div>`;
  const back = look.mins < 0, name = fullNameOf(look.cat, kind), hours = `${much(look.mins)} from ${look.payslip}`;
  const from = looked ? '' : `When you checked your ${slip(look.payslip)} payslip, it ${back ? 'paid too much of' : 'was short of'} ${HOURS_LABELS[look.cat]}. ${workedOn(look, owedWeeks)} `.replace(/ +/g, ' ');
  return lead(`${from}${looked ? 'Then look' : 'Look'} for ${back ? 'the hours taken back' : 'the missing hours'} on this one. They could have a line of their own${back ? ', as a minus, or be taken off another' : ', or be added to another'}.`)
    + `<ul class="pck-list" role="list">${row(look.cat, null, ' pck-line--now')}<div class="pck-row">${face(null, name, `<span class="pck-chip">${hours}</span>`, fmt(money))}</div>`
    + `<div class="pck-seg" role="group" aria-label="${name}, ${hours}. Is it on this payslip?"><button type="button" data-do="there">It’s there</button><button type="button" data-do="notthere">It’s not there</button></div></li></ul>`;
}
/** The links under it. @param {CheckView} view @param {boolean} begun */
export function owedLinks({ owed: { pick, look, undecided } }, begun) {
  const o = look ?? (undecided.length === 1 ? undecided[0] : null);   // several at once: which of them was right is asked one at a time
  return [begun && link('restart', 'Start again'), pick && link('neither', 'Neither'),
    o && link('wasnt', o.cat === 'hpp' ? 'It was on that one' : o.mins > 0 ? 'It wasn’t short after all' : 'It was right after all')].filter(Boolean);
}

/** What of it this payslip has. @param {CheckView} view @returns {string[]} */
export const rightedWords = ({ owed }) => owed.righted.map(({ cat, mins, here, payslip }) => {
  if (cat === 'hpp') return `The ${LUMP.hpp} missing from your ${nb(payslip)} payslip is on this one: ${strong(fmt(here / 100))}.`;
  const part = here === mins ? '' : `${strong(much(here))} of `, all = part ? much(mins) : strong(much(mins)), name = HOURS_LABELS[cat];
  return `${part}${part ? 'the' : 'The'} ${mins > 0 ? `${all} of ${name} missing from your ${nb(payslip)} payslip is` : `extra ${all} of ${name} from your ${nb(payslip)} payslip has been taken back`} on this one.`;
});
/** Why this payslip pays more than the page, or less: the hours stay on the payslip they were worked on. @param {CheckFacts} facts */
export function whyMore({ mine, own }) {
  const by = mine.money.net - own.money.net;
  return Math.abs(by) < 0.005 ? '' : `<p class="pck-hint">It pays ${fmt(Math.abs(by))} ${by > 0 ? 'more' : 'less'} than this page’s estimate, which counts only this payslip’s own pay.</p>`;
}

/** What of it is still to be put right, and where nobody has looked. @param {CheckView} view @param {boolean} named more than one thing is asked about, so each is named */
export function owingHtml({ owed: { owing }, step, halfway, disputes }, named, rest = false) {
  if (!owing.length) return '';
  const words = owing.map(({ cat, mins, left, payslip }) => {
    if (cat === 'hpp') return `The ${LUMP.hpp} missing from your ${nb(payslip)} payslip isn’t on this one either.`;
    const it = `${strong(much(left))}${named ? ` of ${HOURS_LABELS[cat]}` : ''}`;
    if (left !== mins) return `${it} ${mins > 0 ? 'is still missing' : 'is still to be taken back'} from your ${nb(payslip)} payslip.`;
    return mins > 0 ? `The ${it} missing from your ${nb(payslip)} payslip isn’t on this one either.` : `The extra ${it} from your ${nb(payslip)} payslip hasn’t been taken back on this one.`;
  });
  const unseen = owing.find(o => o.unseen)?.unseen, ending = rest && !disputes.length ? (step === 'done' ? ' The rest of it matches.' : halfway ? ' The rest of your pay before tax matches.' : '') : '';
  return `<p>${words.join(' ')}${ending}</p>` + (unseen ? `<p>It could be on your ${slip(unseen.payslip)} payslip, which hasn’t been checked here. Look there before you ask.</p>${act('unseen', 'Open that payslip')}` : '');
}
/** The same in the note to copy, a payslip at a time. @param {CheckView} view @param {CheckFacts} facts @returns {string[]} */
export function owingNotes({ owed: { owing } }, facts) {
  return once(owing.map(o => o.payslip)).map(payslip => {
    const lines = owing.filter(o => o.payslip === payslip).map(o => {
      if (o.cat === 'hpp') return `has no ${LUMP.hpp}`;
      // Part of it has come: said, or "shows nothing … and I worked 8h, so 3h is still missing" does not add up for whoever reads the note.
      const kind = o.kind || facts.kind, out = o.own - o.shown, part = o.left === out ? '' : `: ${fmtHrsMins(Math.abs(out - o.left) / 60)} has been ${out > 0 ? 'paid' : 'taken back'} since, so ${fmtHrsMins(Math.abs(o.left) / 60)} is still ${o.left > 0 ? 'missing' : 'to be taken back'}`;
      return claimWords({ line: kind ? fullNameOf(o.cat, kind) : HOURS_LABELS[o.cat], name: HOURS_LABELS[o.cat], theirs: o.shown, mine: o.own, plain: kind !== 'hours', weeks: facts.owedWeeks(o) ?? [] }) + part;
    });
    return `it doesn’t put my ${payslip} one right. That one ${lines.join('; it ')}`;
  });
}

/** What later payslips put right of this one's, all of it or some. @param {CheckView} view @param {CheckFacts} facts @returns {string[]} */
export const sinceWords = ({ settled }, { since }) => Object.entries(since).filter(([k]) => k !== 'hpp' || settled.includes(k)).map(([k, { mins, payslips }]) => {
  const on = `on your ${listWords(payslips.map(nb))} payslip${payslips.length > 1 ? 's' : ''}.`;
  if (k === 'hpp') return `Your ${LUMP.hpp} is ${on}`;
  return `${settled.includes(k) ? `The ${mins > 0 ? 'missing' : 'extra'} ${strong(much(mins))} of` : `${strong(much(mins))} of the ${mins > 0 ? 'missing' : 'extra'}`} ${HOURS_LABELS[k]} ${mins > 0 ? 'is' : 'was taken back'} ${on}`;
});
/** This payslip's own end, once a later one has put it right. @param {CheckView} view @param {CheckFacts} facts */
export const settledHtml = (view, facts) => `<div class="pck-tile pck-tile--ok" tabindex="-1"><h3 aria-level="4"><span aria-hidden="true">✓</span> It’s been put right</h3><p>${sinceWords(view, facts).join(' ')}</p></div>`;
/** …and the folded card's line for it. @param {CheckView} view @param {CheckFacts['since']} since */
export function settledLine({ settled }, since) {
  const on = once(settled.flatMap(k => since[k].payslips));
  return on.length === 1 ? `✓ Put right on your ${on[0]} payslip` : '✓ It’s been put right';
}

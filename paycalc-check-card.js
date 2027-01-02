// @ts-check
/**
 * paycalc-check-card.js — "Check Your Payslip" on the page: the taps, what each one writes, and the card's drawing. The
 * rules are paycalc-check.js, the words paycalc-check-html.js.
 *
 *  - A FOLDED CARD NEAR THE TOP (owner, 26 Dec 2026), there only while there is a payslip to check. On the NEXT payslip it names the
 *    last one for a week (payslipToCheck), and opening it goes there; that payslip never has a check of its own yet.
 *  - IT WRITES THROUGH THE PAGE'S OWN BOXES, with the `input` a finger would give them: one save, one merge, one price.
 *  - DIFFERENT SAVES NOTHING: looking never keeps the calendar's gold figures (paycalc.md invariant 11). “Mine” and “It’s not there”
 *    do: the member has said the payslip is short, so what is to be asked about is saved with the payslip (`keepAsk`). A TAP THAT ONLY
 *    TAKES AN ANSWER BACK (Different over a match kept before, an answer asked again, Start again, which payslip is theirs, Undo) keeps the
 *    check's own fields and nothing else (`forgetting`): the page's save would keep the gold figures with them.
 *  - WHAT IS SAVED STANDS OVER WHAT IS REMEMBERED (`asks`). A payslip's check is kept for the visit, and its saved words can change while it is
 *    not on screen (the next payslip's “It wasn’t short after all” and its Undo, another tab). Come back to, it is read again from them: the
 *    remembered one, written back by the next tap, took a dispute off the payslip and the question about it off the next.
 *  - A PASS REDRAWS ONLY WHAT CHANGED, and gives back the text half typed and the focus: the calendar's answer lands while
 *    somebody is typing, and a button redrawn between a press and its release loses the tap.
 *  - UNDO PUTS BACK the page's boxes and every answer, disputes included; what a change saved stays saved, as anything typed does. It is
 *    offered only while every box still holds what the check put there (`WRITES`): it is never the way a later edit is lost.
 *  - A box is never focused for a finger: the keyboard would cover the sentence that says what to type.
 *  - WHAT IS SAID OF AN EARLIER PAYSLIP'S HOURS stays with THIS one (paycalc-check-owed.js rule 3), but for “It wasn’t short after all”, which puts that payslip right.
 */

import { parseAmountOrNull } from './number-utils.js';
import { readTaxCode, shownPennies as pennies } from './paycalc-calc.js';
import { fmt, minutesFieldText, plural, HM_PAIRS, HOURS_LABELS } from './paycalc-format.js';
import { giveRow, isCalendars } from './paycalc-row-owner.js';
import { fmtHrsMins, plainTaxCode, shownTaxCode } from './paycalc-breakdown.js';
import { hoursTextToHM, notKeptLine, TOO_MANY_HOURS } from './paycalc-inputs.js';
import { setDisclosure } from './paycalc-disclosures.js';
import { openCard, initCardCollapse, scrollMotion } from './card-collapse.js';
import { setStatus, speakAfterMount } from './status-text.js';
import { checkView, newCheck, checkFrom, answersNow, clearNote, dropStale, asShown, hoursFields, calendarWeeks, lineOf, minsOn, askText, readAsk, matchText, readMatch, ASK_FIELD, KEPT_FIELD, MATCH_FIELD } from './paycalc-check.js';
import { lateBy, allOf, shareOut } from './paycalc-check-owed.js';
import { agrees, WHY } from './paycalc-check-parts.js';
import { gradeAt } from './paycalc-check-rate.js';
import { isWeekly } from './paycalc-check-names.js';
import { loanKey, loanOf, loanSaid, loanWhich } from './paycalc-check-loan.js';
import { noteOpened } from './overlay-tap.js';
import { basicUnsure, checkHtml, headOf, headOfLast, lumpAdded, whichHtml, missingWhich, unreadHtml, noteText, minsOf, moveBy, peerDaysIn, EXTRA_LINE } from './paycalc-check-html.js';

/** @typedef {import('./paycalc-check.js').CheckFigures} CheckFigures */
/**
 * What a pass hands the check.
 * @typedef {{ key: string, inHand: boolean, day: string, due: boolean, last: { num: number, day: string, ask: string[], owed: import('./paycalc-check-owed.js').Owed[] }|null, payslip: string, next: string, figuresOn: (slip: Record<string, number>, late?: Record<string, number>, rate?: number) => CheckFigures, rates: import('./paycalc-check-rate.js').Rates|null, loan: { on: import('./paycalc-check-loan.js').Loan, stopped: string, takes: (slip: Record<string, number>, late: Record<string, number>, rate: number, loan: import('./paycalc-check-loan.js').Loan) => number },
 *   owed: import('./paycalc-check-owed.js').Owed[]|null, since: ReturnType<typeof import('./paycalc-check-owed.js').putRight>, daysOf: (num: number) => Parameters<typeof calendarWeeks>[0]|null,
 *   hasBh: boolean, hasBox: boolean, premium: import('./paycalc-check.js').CheckPremium, hasBp: boolean, rough: boolean, code: string, recognised: boolean, ytd: { copy: string, from: string, next: boolean },
 *   lumps: { k: 'hpp'|'bp', amount: number }[], days: Parameters<typeof calendarWeeks>[0]|null, settling: boolean }} CheckPass
 *   key — the payslip's own; next — the payday a mistake on it is put right on, "15 January", or ''; day — its payday, "18 Dec"; due — it is the one to check now; last — another is, and this page only names it, with what is kept of it to ask about; figuresOn — the payslip priced on this page's hours with these minutes in place of its own (`hpp`: with no premium), an earlier payslip's on top (`late`), and at another rate (`rate`, 0 for the page's own); rates — paycalc-check-rate.js;
 *   owed — what earlier payslips are still owed, null where one could not be read; since — what later ones put right of this one's; daysOf — an earlier payslip's `days`;
 *   days — the calendar's days, null unless its recorded changes are in hand; settling — they are still being read, so its gold hours may not be on the page yet
 */

const byId = (/** @type {string} */ id) => document.getElementById(id);
const boxOf = (/** @type {string} */ id) => /** @type {HTMLInputElement} */ (byId(id));

/** Put a value in one of the page's boxes as typing would. @param {string} id @param {string} value */
function type(id, value) {
  const el = boxOf(id);
  el.value = value;
  el.dispatchEvent(new Event('input', { bubbles: true }));
}
/** …and in one that is read when it is left. @param {string} id @param {string} value */
function leave(id, value) {
  boxOf(id).value = value;
  boxOf(id).dispatchEvent(new Event('change', { bubbles: true }));
}
/** Tick one of the page's boxes as a tap would. @param {string} id @param {boolean} [on] */
function tick(id, on = true) {
  boxOf(id).checked = on;
  boxOf(id).dispatchEvent(new Event('change', { bubbles: true }));
}

/** Every box of the page a change here can write. */
const WRITES = [...HM_PAIRS.flatMap(p => [p.hId, p.mId]), 'taxCode', 'pensionAmt', 'otherAdj', 'priorHppActualInput', 'slSkipCheck', 'studentLoan', 'pgLoanCheck', 'hppBannerTick', 'bpBannerTick'];
/** What one holds, however it is spelt: a payslip left and come back to has no hours as nothing or "0", and its money to the penny. @param {string} id */
function holds(id) {
  const el = boxOf(id), text = el.value.toUpperCase().replace(/\s+/g, '');
  return el.type === 'checkbox' ? el.checked : parseAmountOrNull(text || '0') ?? text;
}
const held = () => WRITES.map(id => /** @type {const} */ ([id, holds(id)]));

/** The cards an answer can open, with the focus on what it is about: left behind, the next Tab jumps back here. @type {Record<string, () => void>} */
const OPEN = {
  settings: () => openCard('settingsCard', 'settingsBody', 'settingsToggle', { focusId: 'gradeSelectTrigger' }),
  optout:   () => openCard('settingsCard', 'settingsBody', 'settingsToggle', { focusId: 'pensionOptOutCheck' }),
  loan:     () => openCard('settingsCard', 'settingsBody', 'settingsToggle', { focusId: 'studentLoanTrigger' }),
  loanstop: () => openCard('settingsCard', 'settingsBody', 'settingsToggle', { focusId: 'slPaidOffFromTrigger' }),
  ytd:      () => openCard('payslipCard', 'payslipCardBody', 'payslipCardToggle', { focusId: 'ytdPay' }),
  bp:       () => openCard('backPayCard', 'backPayBody', 'backPayCardToggle', { focusId: 'bpAwardScope' }),
  calendar: () => byId('rosterViewLink')?.click(),   // the payslip's own dates
};

/**
 * @param {{ setOther: (v: number) => void, goTo: (num: number) => void, agree: (num: number, cat: string) => ((look?: boolean) => boolean)|null, keepOnly: (fields: string[]) => void, handBack: (cat: string) => void }} deps
 *   setOther — "Any other payslip adjustment" with its ± sign, saved as typing it would be; goTo — put another payslip on the page; agree — an earlier payslip was right:
 *   its hours for that line become what it printed (paycalc-check-saved.js), and the page is worked out again; keepOnly — keep these saved fields of the payslip on
 *   screen as their boxes now hold them, and nothing else of the form; handBack — an Hours row just put back is the calendar's again
 * @returns {{ paint: (pass: CheckPass) => void, forget: (key: string) => void }}
 */
export function createPayslipCheck({ setOther, goTo, agree, keepOnly, handBack }) {
  const root = byId('payCheck'), body = byId('payCheckBody'), spoken = byId('payCheckSay'), chip = byId('payCheckChip'), hint = byId('payCheckHint');
  if (!root || !body || !chip || !hint) return { paint() {}, forget() {} };
  /** Each payslip's check, by its key. @type {Map<string, import('./paycalc-check.js').Check>} */
  const checks = new Map();
  /** What each payslip's ask box held when this card last read or wrote it: holding anything else, it was written elsewhere, and it stands. @type {Map<string, string>} */
  const asks = new Map();
  /** @type {CheckPass|null} */ let pass = null;
  let check = newCheck(), drawn = '', drawnWhich = '', toldWhy = '';
  /** Which of the two payslips theirs is, once said: for every payslip looked at on this visit. @type {import('./paycalc-check-names.js').PayslipKind} */
  let kind = '';
  /** What the last draw was of. @type {{ view: import('./paycalc-check.js').CheckView, facts: import('./paycalc-check-html.js').CheckFacts }|null} */
  let last = null;

  /** The amounts typed off the payslip, from their hidden boxes. @returns {Record<string, number|null>} */
  const kept = () => Object.fromEntries(Object.entries(KEPT_FIELD).map(([k, f]) => [k, parseAmountOrNull(boxOf(`${f}Input`)?.value)]));
  const matched = () => readMatch(boxOf(`${MATCH_FIELD}Input`).value);
  /** The check's own fields changed by a tap that only takes an answer back, while one is in hand. @type {Set<string>|null} */
  let quiet = null;
  /** Put one of the check's own fields in its box, which saves it with the page. Nothing to change writes nothing. @param {string} field @param {string} text */
  const put = (field, text) => {
    const box = boxOf(`${field}Input`);
    if (box.value === text) return;
    if (field === ASK_FIELD && pass) asks.set(pass.key, text);   // before the save's own pass reads the box
    if (quiet) { box.value = text; quiet.add(field); } else type(`${field}Input`, text);
  };
  /** A tap that vouches for nothing: what it changes of the check's own fields is kept with the payslip's saved entries, and the calendar's gold figures are not. @param {() => void} tap */
  const forgetting = tap => { if (quiet) { tap(); return; } const fields = quiet = new Set(); try { tap(); } finally { quiet = null; } if (fields.size) keepOnly([...fields]); };
  /** Keep what is to be asked about, or forget it. */
  const keepAsk = () => put(ASK_FIELD, askNow());
  /** …and where everything is put back or begun again, keep it even if the box holds it already: a pass may have put it there, with no save of its own (`view`). */
  const keepAskAgain = () => { keepAsk(); quiet?.add(ASK_FIELD); };
  /** The lines taken as the payslip's, as they are kept: those ASLEEP too (paycalc-check.js → dropStale). Left out, the next save of the page forgot them, and the box put back was a tick again. */
  const taken = () => check.asleep ?? check;
  const askNow = () => askText(check.slip, kind, check.late, check.rate, taken().moved, taken().carried);
  /** Keep one question's answer as what it was (paycalc-check.js rule 4), or forget it. @param {string} k @param {{ same?: number, typed?: number }} [as] same — this page's figure, said to be near enough; typed — the payslip's own */
  const keep = (k, { same, typed } = {}) => {
    if (!(k in KEPT_FIELD)) return;
    const { [k]: _, ...others } = matched();
    put(MATCH_FIELD, matchText(same === undefined ? others : { ...others, [k]: same }));
    put(/** @type {Record<string, string>} */ (KEPT_FIELD)[k], typed === undefined ? '' : typed.toFixed(2));
  };
  const KEEPS = [...Object.values(KEPT_FIELD), MATCH_FIELD];
  /** What is said aloud, once: the last of two said together, and never words taken back before they were heard. */
  let saying = 0, sayingWords = '';
  const say = (/** @type {string} */ words) => { if (!spoken) return; const mine = ++saying; sayingWords = words; spoken.textContent = ''; speakAfterMount(spoken, () => { if (mine === saying) spoken.textContent = words; }); };
  /** Take back what was said, heard or not yet, unless something has been said since. @param {string} words */
  const unsay = words => { if (spoken && sayingWords === words) { saying++; sayingWords = ''; spoken.textContent = ''; } };
  /** Words said that are A COPY OF THE SCREEN'S (an answer's, an ending's heading). Once the screen has others in their place they are taken back (`unsayGone`): a screen reader can
   *  still reach what was said, and it read "counted as copied from your 25 Sep payslip" under a card that had moved on to another. */
  let copied = '';
  const sayShown = (/** @type {string} */ words) => { const w = words.replace(/\s+/g, ' ').trim(); if (w) { say(w); copied = w; } };
  const unsayGone = () => { if (copied && !(body?.textContent ?? '').replace(/\s+/g, ' ').includes(copied)) { unsay(copied); copied = ''; } };
  /** The device did not keep a change: said in its place on screen, AND ALOUD. `change` has just said it was made, and a screen reader was left with that. */
  const notKept = () => { Object.assign(check, { note: notKeptLine(), undo: null }); draw(); say(check.note.replace(/^⚠\s*/, '')); };
  /** Words that have just appeared ABOVE where the focus was put: said, or only the button under them is heard. @param {string} sel */
  const sayWords = sel => sayShown(body?.querySelector(sel)?.textContent ?? '');
  /** The line the box on screen is about. */
  const asked = () => check.missing || (check.extra === 'else' && !last?.view.now ? 'else' : last?.view.now ?? '');
  const rowNow = () => last?.view.rows.find(r => r.line.k === last?.view.now);
  /** The member's own minutes for a line, whatever the payslip was said to show, and whatever of an earlier payslip's it has. @param {string} k */
  const ownMins = k => (last ? minsOn(last.facts.own, k) : 0);
  /** An earlier payslip's minutes of a line that this one has. @param {string} k */
  const lateMins = k => lateBy(check.late)[k] ?? 0;
  /** This payslip on the hours it is said to show. */
  const priced = (slip = check.slip, late = lateBy(check.late)) => /** @type {CheckPass} */ (pass).figuresOn(slip, late, check.rate);
  /** What is owed of one line. @param {string} k */
  const owedOf = k => (pass?.owed ?? []).filter(o => o.cat === k);
  /** The question in hand is an earlier payslip's missing premium. */
  const latePremium = () => !pass?.premium && owedOf('hpp').length > 0;
  /** Money in "Any other payslip adjustment" that no line is known to be. */
  const spare = () => last?.view.rows.find(r => r.line.k === 'other')?.money ?? 0;

  function view() {
    const p = /** @type {CheckPass} */ (pass), { premium } = p, was = askNow(), { note } = check;
    if (!gradeAt(check.rate, p.rates)) check.rate = 0;   // the page is paid it now
    dropStale(check, { priced, owed: p.owed, premiumKnown: premium?.actual != null, settling: p.settling, byHand: Object.entries(check.wrote).some(([id, v]) => holds(id) !== v) || check.undo?.stands() === false });
    if (note && !check.note && spoken) spoken.textContent = '';   // what was said of it goes too: a screen reader can still reach it
    // The box follows with no save of its own: a pass only draws, and the next save takes it.
    if (askNow() !== was) { boxOf(`${ASK_FIELD}Input`).value = askNow(); asks.set(p.key, askNow()); }
    const late = lateBy(check.late), waiting = (p.owed ?? []).filter(o => !(o.id in check.late) && o.cat !== 'hpp');
    const v = checkView({ figures: priced(), all: waiting.length ? priced(check.slip, lateBy({ ...check.late, ...allOf(waiting, true) })) : undefined, owed: p.owed,
      settled: Object.keys(p.since).filter(k => (k === 'hpp' ? k in check.slip : p.since[k].mins === minsOn(p.figuresOn({}, late), k) - check.slip[k])), check, kept: { ...kept(), hpp: premium?.actual ?? null }, matched: matched(), hasBh: p.hasBh, hasBox: p.hasBox, premium, hasBp: p.hasBp, rough: p.rough, kind });
    const none = /** @type {Record<string, number>} */ ('hpp' in check.slip ? { hpp: 0 } : {}), mine = p.figuresOn(none, late);   // none on the payslip is said on its own, never inside the hours' £
    const own = p.figuresOn(none), { look } = v.owed;
    /** @type {import('./paycalc-check-html.js').CheckFacts} */
    const facts = { payslip: p.payslip, next: p.next, kind, mine: asShown(mine, check.moved), own: asShown(own, check.moved), since: p.since, late,
      looked: look && look.cat !== 'hpp' ? pennies(p.figuresOn({}, { [look.cat]: look.mins }).money[look.cat] - own.money[look.cat]) : 0, owedWeeks: o => { const days = p.daysOf(o.num); return days && calendarWeeks(days, o.cat); }, code: { shown: plainTaxCode(p.code) ? shownTaxCode(p.code) : '', recognised: p.recognised }, ytd: p.ytd,
      lumps: p.lumps.filter(l => !(l.k in check.slip)), premium, inScheme: !boxOf('pensionAmt').disabled, loanOff: boxOf('slSkipCheck').checked, loan: { ...p.loan, takes: l => p.loan.takes(check.slip, late, check.rate, l) }, weeks: cat => p.days && calendarWeeks(p.days, cat), rates: p.rates, rate: check.rate };
    return { view: v, facts };
  }

  /** An hours line's £ for one hour, off the payslip's own pricing of ten. @param {string} k */
  function anHour(k) {
    const { money, hours } = priced({ ...check.slip, [k]: 600 });
    return hours[k] > 0 ? money[k] / hours[k] : 0;
  }

  /** The figure in the box as it was typed, or null: hours as the payslip prints them ("8.25"), or "8:15"; a £ without its minus, which some lines print. A
   *  payslip with no Hours column has only the £ of an hours line, so its hours are worked out from that: never from one typed with a minus, which read as pay.
   *  ON A LINE THAT COUNTS HOURS TAKEN BACK a minus is those hours: its figure here can be one too, and "-2" was refused as not what a payslip prints. */
  function typedRaw() {
    const k = asked(), back = !check.missing && !!lineOf(k)?.hours && lateMins(k) < 0 && /^[-−]/.test(check.draft.trim()), sign = back ? -1 : 1;
    const text = back ? check.draft.trim().replace(/^[-−]\s*/, '') : check.draft.trim(), hours = lineOf(k)?.hours && (kind !== 'plain' || !!check.missing), hm = hours ? hoursTextToHM(text) : null;
    if (hm) return sign * (hm.h + hm.m / 60);
    const v = parseAmountOrNull(lineOf(k)?.hours ? text : text.replace(/^[-−]\s*/, ''));
    if (v === null || hours || !lineOf(k)?.hours) return v === null ? null : sign * v;
    const each = anHour(k);
    return each ? sign * v / each : null;
  }
  /** …and as it is read. A LINE PRINTED ONCE A WEEK is typed as its lines added up, each rounded to a hundredth of an hour: three of 7.67 come to 23.01 for 23h. A minute
   *  from this page's hours, with an earlier payslip's or without, is that rounding and is read as them: "Which is right?" was asked of a payslip that was. */
  function typedNow() {
    const k = asked(), v = typedRaw(), mins = minsOf(v);
    if (mins === null || check.missing || !isWeekly(k, kind)) return v;
    const to = [ownMins(k) + lateMins(k), ownMins(k)].find(t => Math.abs(t - mins) === 1);
    return to === undefined ? v : to / 60;
  }

  const typedMoney = () => parseAmountOrNull(check.draft.trim().replace(/^[-−]\s*/, ''));

  /** The tax code in the box as the one reader reads it, or null while it is not one. A payslip prints "1257L / 0", which IS 1257L: kept as typed it was asked about
   *  again, as a code this page did not have. An empty box, and a bare "/0", read as the standard code and are no code typed. `slash`: it was typed with the "/ 0". */
  const typedCode = () => { const text = check.draft.toUpperCase().replace(/\s+/g, ''), bare = text.replace(/\/0$/, ''), reads = readTaxCode(text); return reads.recognised && reads.code === bare ? { code: reads.code, slash: bare !== text } : null; };

  /** What can be done with a figure that reads. @param {string} k @param {number|null} v @param {NonNullable<typeof last>} now */
  function offerFor(k, v, now) {
    if (check.missing) return missingWhich(k, v);
    if (k === 'sl') return loanWhich(v, rowNow()?.money ?? 0, now.facts.loan, check.left);
    const code = typedCode(), hours = !!lineOf(k)?.hours, minus = v !== null && v < 0;
    return whichHtml(k, v, code ? shownTaxCode(code.code) : check.draft.toUpperCase().replace(/[^A-Z0-9()/-]/g, ''), { row: rowNow(), readsCode: !!code, sameCode: !!code && shownTaxCode(code.code) === now.facts.code.shown, slash: !!code?.slash, left: check.left, mine: ownMins(k) + lateMins(k), late: lateMins(k), owing: owedOf(k), laterPremium: latePremium(), spare: check.apart[k] ? 0 : spare(), plain: kind === 'plain', rates: check.rate ? null : pass?.rates,
      paid: (hours && kind !== 'plain') || minus ? null : typedMoney(), peer: now.facts.own.peer, unsure: k === 'basic' && basicUnsure(now.view), near: typedRaw() !== v });   // a minus is hours, and its £ no rate
  }
  /** What can be done with the text in the box; once it is left, why it cannot be read. */
  function drawWhich() {
    const at = byId('payCheckWhich'), k = asked(), v = typedNow();
    if (!at || !last) { tellWhy(''); unsayGone(); return; }
    const hours = !!lineOf(k)?.hours;
    // A slipped decimal point ("1683" for 16.83) reads as a number nobody works in four weeks: said at once.
    const slipped = k !== 'tax' && check.draft.trim() !== '' && (v === null ? check.left : hours && v >= TOO_MANY_HOURS), offer = slipped ? '' : offerFor(k, v, last);
    // A minus with nothing to offer for it (more taken back than this check counts) is said not to read, as any figure that cannot be used is.
    const unread = slipped || (check.left && v !== null && v < 0 && !offer), html = unread ? unreadHtml(hours && (kind !== 'plain' || !!check.missing), !!check.missing) : offer;
    if (unread) boxOf('payCheckIn').setAttribute('aria-invalid', 'true'); else boxOf('payCheckIn').removeAttribute('aria-invalid');
    // Against what was last drawn: the browser writes the element's own markup back differently, and every read would redraw.
    if (html !== drawnWhich) at.innerHTML = drawnWhich = html;
    tellWhy(at.querySelector(`#${WHY}`)?.textContent?.replace(/^⚠\s*/, '') ?? '');
    unsayGone();
  }
  /**
   * WHICH BOX, AND WHY (WCAG 3.3.1; status-text.js → markFault does the same for a form). Why the box's text cannot be used is the box's own description,
   * before its hint, so somebody who comes back to it hears more than "invalid"; and it is said aloud once, as it appears: the box has been left by then, and
   * the words are under it. Never by a pass that only draws them again; and put right, or the box gone, they are taken back.
   * @param {string} words '' for none
   */
  function tellWhy(words) {
    const box = boxOf('payCheckIn'), was = box?.getAttribute('aria-describedby') ?? '';
    const help = [...(words ? [WHY] : []), ...was.split(/\s+/).filter(id => id && id !== WHY)].join(' ');
    if (box && help !== was) { if (help) box.setAttribute('aria-describedby', help); else box.removeAttribute('aria-describedby'); }
    if (words === toldWhy) return;
    if (words) say(words); else unsay(toldWhy);
    toldWhy = words;
  }

  const fold = initCardCollapse('payCheckToggle', 'payCheckFold', 'payCheckChevron', (/** @type {boolean} */ open) => {
    if (!open) return;
    if (pass?.last) goTo(pass.last.num);   // its own pass draws it
    // All of the first question, clear of the take-home bar. The CARD is what scrolls: a scroll to anything in it moves the fold's own clip.
    const bar = byId('stickyTotal')?.offsetHeight ?? 0;
    if (root.getBoundingClientRect().bottom + body.scrollHeight > window.innerHeight - bar) root.scrollIntoView({ block: 'start', behavior: scrollMotion() });
  });
  /** The folded card's own line, and its tile's status. @param {string} day @param {ReturnType<typeof headOf>} head */
  function drawHead(day, { state, hint: words }) {
    if (!root || !chip || !hint) return;
    root.dataset.state = state;
    if (chip.textContent !== day) chip.textContent = day;
    if (hint.textContent !== words) setStatus(hint, words);   // its tick is drawn, not read out, as on every other card
  }

  /** The question in hand, and what it asks now, clear of the take-home bar. AND THE NOTE OVER IT, where the two fit the screen together: what has just changed, with its
   *  Undo. Brought in alone, the question stopped at the screen's top edge with the note just out of sight above it (three phones of six, measured 29 Dec 2026). */
  const bringIn = () => {
    const el = body.querySelector('.pck-line--now, .pck-list ~ .pck-tile, .pck-tile'), note = body.querySelector('[data-do="undo"]')?.closest('.pck-lead');
    // The note with the air over it (its scroll margin, paycalc-fields.css): where that is above the screen, and the question's foot would still be clear of the bar.
    const air = note ? parseFloat(getComputedStyle(note).scrollMarginTop) || 0 : 0, top = (note?.getBoundingClientRect().top ?? air) - air;
    const both = !!el && top < 0 && el.getBoundingClientRect().bottom - top <= window.innerHeight - (byId('stickyTotal')?.offsetHeight ?? 0);
    (both ? note : el)?.scrollIntoView({ block: 'nearest', behavior: scrollMotion() });
  };
  /** @type {ReturnType<typeof setTimeout>|undefined} */ let typed;
  /** The last press was on a control outside the card: they have gone to it. Safari gives a pressed button no focus to say so. */
  let away = false;
  root.ownerDocument.addEventListener('pointerdown', e => { const at = /** @type {Element} */ (e.target); away = !root.contains(at) && !!at.closest('a, button, input, select, textarea, label, summary, [role="button"]'); }, true);

  /** Put the focus on `el`, which may be words. @param {HTMLElement|null|undefined} el */
  function comeTo(el) {
    if (el && !el.matches('a, button, input, [tabindex]')) el.tabIndex = -1;
    el?.focus({ preventScroll: true });
  }
  /** The way back to where the focus is, for a redraw nobody asked for: the calendar's days come a moment after the words they go in. @returns {(() => void)|null} */
  function placeKept() {
    const at = document.activeElement;
    if (!at || !body?.contains(at)) return null;
    const { id, outerHTML: was } = at, words = at.matches('.pck-line--now') ? '.pck-line--now' : '.pck-tile';
    return () => comeTo(id ? byId(id) : [...body.querySelectorAll('button')].find(b => b.outerHTML === was) ?? body.querySelector(words));
  }

  /** Draw the check, moving the focus to the first of `focus` it now has. @param {string[]} [focus] */
  function draw(focus) {
    if (!pass || !root || !body) return;
    root.hidden = !pass.inHand && !pass.last;
    if (!pass.inHand) {
      if (pass.last) drawHead(pass.last.day, headOfLast(pass.last));
      if (byId('payCheckFold')?.classList.contains('open')) fold.setOpen(false);
      body.innerHTML = drawn = '';
      last = null;
      unsayGone();
      return;
    }
    last = view();
    drawHead(pass.day, headOf(last.view, check, pass.due, pass.since));
    const html = checkHtml(last.view, last.facts, check);
    if (html !== drawn) {
      const back = focus ? null : placeKept();
      body.innerHTML = drawn = html; drawnWhich = '';
      const box = /** @type {HTMLInputElement|null} */ (byId('payCheckIn'));
      if (box) box.value = check.draft;
      back?.();
    }
    drawWhich();
    if (!focus) return;
    const finger = matchMedia('(pointer: coarse)').matches;
    // Not a box under a finger: its keyboard would cover the question. The line itself, then, or the focus falls to the top of the page and a phone's screen reader with it.
    const to = focus.map(s => /** @type {HTMLElement|null} */ (body.querySelector(s))).find(el => el && !(finger && el.matches('input'))) ?? /** @type {HTMLElement|null} */ (body.querySelector('.pck-line--now, .pck-tile'));
    comeTo(to);
    bringIn();
  }

  /** Where the focus goes once an answer is in: the next question's first answer, the box to type in, or the end's words. */
  const NEXT = ['.pck-line--now :is([data-say], [data-do="there"])', '.pck-tile[tabindex]', '.pck-list ~ .pck-tile button', '.pck-link'];
  const HELP = ['#payCheckIn', '.pck-line--now [data-say="diff"]', '.pck-line--now > button.pck-row', '.pck-list ~ .pck-tile'], CODE = ['#payCheckIn', '.pck-help button', '.pck-line--now [data-say="diff"]'];
  /** Forget what was half done on the line in hand. A deduction this page has no name for is an answer, so it stands. */
  const settle = () => { check.draft = ''; check.open = null; check.missing = null; if (check.extra !== 'else' || last?.view.half !== 'ded') check.extra = null; };
  /** An answer to the line in hand, given for the figure it shows NOW: after a write, the new one. @param {string} k @param {'same'|'diff'} said @param {number} [typed] what they typed off the payslip */
  const answer = (k, said, typed) => {
    const m = view().view, fig = k === 'bank' ? m.net : k === 'total' ? m.total : m.rows.find(r => r.line.k === k)?.money ?? asShown(priced(), check.moved).money[k];
    check.said[k] = { said, fig };
    if (said === 'same') { delete check.skip[k]; keep(k, typed === undefined ? { same: Math.abs(fig) } : { typed }); } else keep(k);
  };
  const bankNow = () => priced().money.net;
  /**
   * One change that may be the difference: made, and the bank asked again with what was done.
   * @param {{ told: string, write: () => void, undo: () => void|boolean, ask?: string|null, stands?: () => boolean,
   *   entry?: { name: string, from: string|number|boolean, to: string|number|boolean, now: (from: any) => string, cat?: string, mins?: number } }} c
   *   undo — false: it could not put its part back, and nothing else is; ask — the question over the bank's; null: it has not been asked yet, or needs no asking again; stands — Undo still can
   *   (the boxes are `wrote`'s to say); entry — for the end's words: a thing changed twice is one change, and one put back to how it began is none
   */
  function change({ told, write, undo, ask = ' Is this the same on yours now?', entry, stands = () => true }) {
    const was = answersNow(check), keeps = KEEPS.map(f => boxOf(`${f}Input`).value), boxes = Object.fromEntries(held()), net = bankNow(), line = last?.view.now ?? null;
    write(); keepAsk();
    check.wrote = { ...was.wrote, ...Object.fromEntries(held().filter(([id, v]) => v !== boxes[id])) };
    if (entry) {
      const { name, to, now, ...more } = entry, from = was.changes.find(c => c.name === name)?.from ?? entry.from;
      check.changes = [...was.changes.filter(c => c.name !== name), ...(from === to ? [] : [{ ...more, name, from, now: now(from) }])];
    } else check.changes = was.changes;   // the take-home moving is this change, not the page's
    settle();
    const at = bankNow(), note = `${told}.${ask === null ? '' : Math.abs(at - net) < 0.005 ? ' It makes no difference to this payslip.' : ask}`;
    const back = () => { if (undo() === false) return false; KEEPS.forEach((f, i) => put(f, keeps[i])); Object.assign(check, was, { open: line }); keepAskAgain(); return true; };
    Object.assign(check, { note, at, first: ask === null, undo: Object.assign(back, { stands }) });
    draw(ask === null ? ['.pck-tile[tabindex]', ...NEXT] : NEXT); say(note);   // a note to send, just written, before the question under it
  }

  /** @type {Record<string, (typed: number|null, b?: HTMLElement) => void>} */
  const ACTS = {
    // Begun again, what was ANSWERED goes; what the page still CARRIES stays: a line taken as the payslip's is one for as long as the adjustment holds its money
    // (owner, 29 Dec 2026), and one asleep until it holds it again. Forgotten here, the bank matched at once, and the tick came back over the same difference.
    restart() {
      const { moved, carried, asleep } = check;
      check = Object.assign(newCheck(), { moved, carried, asleep }); checks.set(/** @type {CheckPass} */ (pass).key, check);
      forgetting(() => { for (const f of KEEPS) put(f, ''); keepAskAgain(); }); draw(NEXT);
    },
    hours() { theirKind('hours'); },
    plain() { theirKind('plain'); },
    undo() {
      const back = check.undo; let done = true;
      settle(); forgetting(() => { done = back?.() !== false; });
      // Never "Undone" over something not put back: the device's own words, and Undo stays for another try.
      if (!done) { check.note = notKeptLine(); draw(); say(check.note.replace(/^⚠\s*/, '')); return; }
      clearNote(check); draw(NEXT); say('Undone');   // back on the line that was changed
    },
    next() { const k = asked(); check.skip[k] = true; settle(); draw(NEXT); },
    none() { check.draft = '0'; boxOf('payCheckIn').value = '0'; drawWhich(); /** @type {HTMLElement|null} */ (body?.querySelector('[data-do="mine"]'))?.focus({ preventScroll: true }); sayWords('#payCheckWhich > p'); },
    theirs(v) {
      const k = asked(), shown = minsOf(v) ?? 0, mine = ownMins(k), late = stillLate(k, shown), mins = Math.max(0, shown - late), back = hoursBack(k);
      const now = mins ? fmtHrsMins(mins / 60) : 'none', name = HOURS_LABELS[k];
      change({ told: `${name} is now ${now}, not ${mine ? fmtHrsMins(mine / 60) : 'none'}`, entry: { name, from: mine, to: mins, now: () => `It’s now ${now}.`, cat: k, mins },
        write() { delete check.slip[k]; if (!late) noneOf(k); setHours(k, mins); answer(k, 'same'); }, undo: back });
    },
    mine(v) {
      const k = asked(), mins = minsOf(v) ?? 0;
      change({ told: `With ${mins ? fmtHrsMins(mins / 60) : 'no'} ${mins ? 'of ' : ''}${HOURS_LABELS[k]}, yours should say this`, ask: ' Does it?', undo() {},
        write() { if (!stillLate(k, mins)) noneOf(k); check.slip[k] = mins; answer(k, 'diff'); check.skip[k] = true; } });
    },
    /** The rate is theirs, and the payslip paid another: the rest is worked out at that. */
    rate(_, b) {
      const at = Number(b?.dataset.at);
      change({ told: `At the ${gradeAt(at, pass?.rates ?? null)?.grade} rate, yours should say this`, ask: ' Does it?', undo() {}, write() { check.rate = at; } });
    },
    /** Peer Training is Basic Pay, and has a count of its own on the page. */
    peer(v) {
      const own = last?.facts.own.peer ?? 0, days = peerDaysIn(moveBy(rowNow()?.money ?? 0, v ?? 0), pass?.rates ?? null, own), to = own + days, press = (/** @type {string} */ id) => { for (let i = 0; i < days; i++) byId(id)?.click(); };
      change({ told: `Peer Training is now ${plural(to, 'day')}`, entry: { name: 'Peer Training', from: own, to, now: () => `It’s now ${plural(to, 'day')}.` }, write: () => press('peerPlus'), undo: () => press('peerMinus') });
    },
    /** Which figure is theirs settles it: an earlier payslip's hours are on this one, or none of them are, and the rest of it matches. */
    'owed-all'() { owedAt(true); },
    'owed-none'() { owedAt(false); },
    neither() { const pick = last?.view.owed.pick; check.look = true; check.refused = pick ? [pick.all, pick.none] : []; draw(NEXT); },
    there() { looked(true); },
    notthere() { looked(false); },
    /** Some of an earlier payslip's hours are on this one's line, or none. */
    some(v) {
      const k = asked(), found = (minsOf(v) ?? 0) - ownMins(k), due = owedOf(k).reduce((n, o) => n + o.mins, 0), much = fmtHrsMins(Math.abs(found) / 60);
      change({ told: `${found === due ? `All ${much}` : found ? `Only ${much}` : 'None'} of the ${due < 0 ? 'extra' : 'missing'} ${HOURS_LABELS[k]} is counted now`, undo() {},
        // ALL OF IT is each payslip's own, short or over: shared out oldest first, 4h found of "8h short" and "4h over" went to the first alone, and the end still said to ask.
        write() { delete check.slip[k]; Object.assign(check.late, found === due ? allOf(owedOf(k), true) : shareOut(owedOf(k), found)); answer(k, 'same'); } });
    },
    /** That payslip was right, so its page's hours were not: they are put right there. A premium is a figure to copy, so that is done on its own page. */
    wasnt() {
      const o = last?.view.owed.look ?? last?.view.owed.undecided[0];
      if (!o || o.cat === 'hpp') { if (o) goTo(o.num); return; }
      /** @type {ReturnType<typeof agree>} */ let back = null;
      const time = (/** @type {number} */ mins) => (mins > 0 ? fmtHrsMins(mins / 60) : 'none');
      const behind = agrees(last?.facts.owedWeeks(o) ?? [], o.own / 60) ? '. Your calendar still has the old hours, so put them right with Change a Shift' : '';
      change({ told: `${HOURS_LABELS[o.cat]} on your ${o.payslip} payslip is now ${time(o.shown)}, not ${time(o.own)}${behind}`, ask: null, write() { back = agree(o.num, o.cat); }, undo: () => back?.() ?? true,
        stands: () => back?.(true) ?? true });   // that payslip changed since: Undo would leave it, so it is not offered
      if (!back) notKept();
    },
    unseen() { const at = last?.view.owed.owing.find(o => o.unseen)?.unseen; if (at) goTo(at.num); },
    more() { settle(); check.missing = ''; draw(['.pck-tile[tabindex]']); },
    back() { const again = !!check.missing; settle(); if (again) check.missing = ''; draw(['.pck-tile[tabindex]']); },
    /** Hours neither has: they go on this page, and the payslip is still short of them. */
    'add-missing'(v) {
      const k = asked(), own = ownMins(k), to = own + (minsOf(v) ?? 0), back = hoursBack(k);
      change({ told: `${HOURS_LABELS[k]} is now ${fmtHrsMins(to / 60)} on this page`, ask: null,
        write() { check.slip[k] ??= own + lateMins(k); check.skip[k] = true; setHours(k, to); }, undo: back });
    },
    /** The premium this payslip paid, kept where its own card keeps it, and counted. */
    premium(v) {
      if (latePremium()) { putPremium(v ?? 0, `Your Holiday Pay Premium is ${fmt(v ?? 0)}`); return; }
      const id = 'priorHppActualInput', from = boxOf(id).value, ticked = boxOf('hppBannerTick').checked, to = fmt(v ?? 0), first = last?.view.step === 'hpp';
      change({ told: `Your Holiday Pay Premium is ${to}`, ask: first ? null : undefined, entry: first ? undefined : { name: 'Your Holiday Pay Premium', from, to: (v ?? 0).toFixed(2), now: () => `It’s ${to}.` },
        write() { leave(id, (v ?? 0).toFixed(2)); tick('hppBannerTick'); delete check.said.hpp; }, undo() { tick('hppBannerTick', ticked); leave(id, from); } });
      if (/** @type {CheckPass} */ (pass).premium?.actual == null) notKept();
    },
    nohpp() {
      if (latePremium()) { putPremium(0, 'Your payslip has no Holiday Pay Premium'); return; }
      const id = 'priorHppActualInput', from = boxOf(id).value;   // a figure on record would say it was there
      change({ told: 'Your payslip has no Holiday Pay Premium', ask: last?.view.step === 'hpp' ? null : undefined, undo() { if (from) leave(id, from); },
        write() { if (from) leave(id, ''); check.slip.hpp = 0; check.skip.hpp = true; } });
    },
    agree() { const k = asked(); change({ told: `${HOURS_LABELS[k]} is the same on both`, undo() {}, write() { delete check.slip[k]; answer(k, 'same'); } }); },
    count() { const k = asked(); answer(k, 'same'); settle(); draw(NEXT); },
    move(v) {
      const k = asked(), row = /** @type {import('./paycalc-check.js').CheckRow} */ (rowNow()), by = moveBy(row.money, v ?? 0), wasOther = inTheBox();
      change({ told: `${row.line.name} is now ${fmt(row.money + by)}`, undo: () => setOther(wasOther),
        write() { check.moved[k] = pennies((check.moved[k] ?? 0) + by); carry(wasOther + by); answer(k, 'same'); } });
    },
    // "Yes" changes nothing on the page (the box holds what it held), so it is no `change`: it saves the check's own field alone. IT HAS ITS UNDO ALL THE SAME. A line taken
    // ends the check on the card that asks (owner, 29 Dec 2026), and tapped by mistake the only ways back took out of the box money that was for something else.
    claim(v) {
      const k = asked(), { moved, carried, asleep, changes } = check, was = structuredClone({ moved, carried, asleep, changes, said: check.said[k] ?? null, skip: !!check.skip[k] });
      check.moved[k] = pennies((check.moved[k] ?? 0) + spare()); Object.assign(check, { carried: inTheBox(), asleep: null });
      check.changes = check.changes.filter(c => c.name !== EXTRA_LINE);   // it was this line all along
      const now = view().view.rows.find(r => r.line.k === k)?.money ?? 0, all = Math.abs(now - (v ?? 0)) < 0.005;
      // Which line the box's money is for is kept with the payslip, and vouches for nothing else on the page.
      forgetting(() => { keepAsk(); if (!all) answer(k, 'diff'); });
      if (all) { answer(k, 'same'); settle(); }
      // Only what "Yes" did goes back: an answer given since stands, as nothing it was given for has moved.
      const back = () => {
        const { said, skip, ...rest } = was;
        Object.assign(check, rest, { open: k });
        if (said) check.said[k] = said; else delete check.said[k];
        if (skip) check.skip[k] = true; else delete check.skip[k];
        keepAskAgain(); return true;
      };
      Object.assign(check, { note: `${lineOf(k)?.name} is now ${fmt(now)}.`, at: bankNow(), first: false, undo: Object.assign(back, { stands: () => true }) });
      draw(all ? NEXT : HELP); say(check.note);
    },
    apart() { check.apart[asked()] = true; drawWhich(); /** @type {HTMLElement|null} */ (body?.querySelector('.pck-which button'))?.focus({ preventScroll: true }); },
    plus(v) { addedLine(v ?? 0); },
    minus(v) { addedLine(-(v ?? 0)); },
    pension(v) {
      const was = boxOf('pensionAmt').value, to = (v ?? 0).toFixed(2);
      change({ told: `The pension is now ${fmt(v ?? 0)}`, entry: { name: 'The pension', from: was, to, now: () => `It’s now ${fmt(v ?? 0)}.` },
        write() { type('pensionAmt', to); answer('pension', 'same', v ?? 0); }, undo: () => type('pensionAmt', was) });
    },
    codeyes() { check.codeOk = shownTaxCode(/** @type {CheckPass} */ (pass).code); draw(CODE); sayWords('.pck-help > p'); },
    /** The end's "Check the Tax Code": the Tax line opened at its question, the focus on its first answer, and the question said. */
    tocode() { settle(); check.open = 'tax'; draw(CODE); sayWords('.pck-help > p'); },
    codeno() { check.codeOk = 'no'; check.draft = ''; draw(CODE); },
    code() {
      const typed = typedCode(); if (!typed) return;
      const was = boxOf('taxCode').value, code = shownTaxCode(typed.code);
      check.codeOk = '';   // undone, the question is asked afresh
      change({ told: `The tax code is now ${code}`, entry: { name: 'The tax code', from: was, to: code, now: () => `It’s now ${code}.` },
        write() { type('taxCode', code); check.codeOk = code; }, undo: () => type('taxCode', was) });
    },
    plan(_, b) { putLoan(b?.dataset.at ?? ''); },
    myloan() { answer('sl', 'diff'); check.skip.sl = true; settle(); draw(NEXT); },
    noloan() { loan(false, 'The student loan is left out of this payslip'); setDisclosure('hoursShowMore', 'hoursExtra', true); },
    withloan() { loan(true, 'The student loan is back in this payslip'); },
    'add-hpp'() { addLump('hpp'); },
    'add-bp'() { addLump('bp'); },
    add(v) { extraLine(v ?? 0); },
    take(v) { extraLine(-(v ?? 0)); },
    copy() {
      if (!last) return;
      const btn = body?.querySelector('[data-do="copy"]'), told = (/** @type {string} */ w) => { if (btn) btn.textContent = w; say(w.replace(/^[✓✗] /, '')); };
      // `navigator.clipboard` can be missing outright, which throws before any promise does.
      if (!navigator.clipboard?.writeText) { told('✗ Couldn’t copy'); return; }
      navigator.clipboard.writeText(noteText(last.view, last.facts, check)).then(() => told('✓ Copied'), () => told('✗ Couldn’t copy'));
    },
  };
  /** The late minutes of a line that still stand once the payslip is said to show `shown` for it: none, where even this payslip's own are not all there. @param {string} k @param {number} shown */
  function stillLate(k, shown) { const late = lateMins(k); return late && (shown - ownMins(k)) / late > 1 ? late : 0; }
  /** None of a line's late hours are here after all. @param {string} k */
  function noneOf(k) { Object.assign(check.late, allOf(owedOf(k).filter(o => o.id in check.late), false)); }
  /** @param {boolean} here all of what is owed is on this payslip, or none */
  function owedAt(here) {
    const owed = last?.view.owed, pick = owed?.pick;
    if (!owed || !pick) return;
    Object.assign(check.late, allOf(owed.undecided, here)); clearNote(check);
    keepAsk(); answer(pick.k, 'same'); settle(); draw(NEXT);
    sayShown((body?.querySelector('.pck-tile h3')?.textContent ?? '').replace(/^✓ /, ''));
  }
  /** The line looked for is on this payslip, or is not. @param {boolean} here */
  function looked(here) {
    const o = last?.view.owed.look, at = last?.view.rough ? 'total' : 'bank';
    if (!o) return;
    change({ told: here ? `The ${fmtHrsMins(Math.abs(o.mins) / 60)} from ${o.payslip} is counted now` : `The ${fmtHrsMins(Math.abs(o.mins) / 60)} from ${o.payslip} isn’t counted`, ask: null, undo() {},
      write() {
        Object.assign(check.late, allOf([o], here));
        // The figure it makes was one of the two they turned down: asked again, it would be the same question.
        const { net, total } = priced().money, fig = at === 'bank' ? net : total;
        if (check.refused.some(x => Math.abs(x - fig) < 0.005)) answer(at, 'diff');
      } });
  }
  /** An earlier payslip's premium, found on this one at last, or not. @param {number} v @param {string} told */
  function putPremium(v, told) {
    change({ told, ask: last?.view.step === 'owed' ? null : undefined, undo() {}, write() { for (const o of owedOf('hpp')) check.late[o.id] = Math.round(v * 100); delete check.said.hpp; } });
  }
  /** Which payslip theirs is, asked once: every answer stands, as each was given for a figure. @param {'hours'|'plain'} which */
  function theirKind(which) { kind = which; settle(); forgetting(keepAsk); draw(NEXT); }
  /** What puts an Hours row back as it is now, the page's own "No special-rate hours" with it: unticked by the hours an answer gave, it stayed off after Undo, and the
   *  payslip went to "Not entered yet" (1 Jan 2027). Whose it was goes back too: the calendar's hours came back as the member's, and were paid after the shift
   *  left the calendar (1 Jan 2027). @param {string} k */
  function hoursBack(k) {
    const { hId, mId } = hoursFields(k), h = boxOf(hId).value, m = boxOf(mId).value, none = boxOf('noSpecialCheck').checked, calendars = isCalendars(k);
    return () => { boxOf(mId).value = m; boxOf('noSpecialCheck').checked = none; type(hId, h); if (calendars) handBack(k); };
  }
  /** An Hours row, as typing it would be. @param {string} k @param {number} mins */
  function setHours(k, mins) {
    const { hId, mId } = hoursFields(k);
    giveRow(k, 'member');   // both boxes, before either is written: the calendar's minutes are not these
    boxOf(mId).value = mins % 60 ? minutesFieldText(mins % 60) : '';
    // ITS LAST HOURS TAKEN OFF, it is still entered, with none: the page's own tick says so, or it is "Not entered yet" and its pay leaves "This tax year so far" (1 Jan 2027). Hours put back untick it.
    if (!mins && HM_PAIRS.every(p => p.cat === k || !ownMins(p.cat))) boxOf('noSpecialCheck').checked = true;
    type(hId, String(Math.floor(mins / 60)));   // none is a typed 0, and stays one
  }
  /** What "Any other payslip adjustment" holds, whatever lines it is for. */
  const inTheBox = () => /** @type {CheckPass} */ (pass).figuresOn({}).money.other;
  /** Put `v` in it, with what is moved onto other lines still in it. A line ASLEEP is let go: the box is given a new use here, and woken beside it the two would be counted in one sum. @param {number} v */
  function carry(v) { check.carried = pennies(v); check.asleep = null; setOther(check.carried); }
  /** Take the student loan on this payslip, or leave it out. @param {boolean} taken @param {string} told */
  function loan(taken, told) {
    change({ told, entry: { name: 'The student loan', from: !taken, to: taken, now: () => (taken ? 'It was taken after all.' : 'It wasn’t taken this time. If it has stopped for good, say so in Your Settings.') },
      write: () => tick('slSkipCheck', !taken), undo: () => tick('slSkipCheck', taken) });
  }
  /** The plan the payslip took, in Your Settings: both boxes, and one save. @param {string} to */
  function putLoan(to) {
    const was = loanKey(/** @type {CheckPass} */ (pass).loan.on), name = loanSaid(loanOf(to));
    const set = (/** @type {string} */ key) => { const { plan, pg } = loanOf(key); boxOf('pgLoanCheck').checked = pg; leave('studentLoan', plan); };
    change({ told: `Your student loan is now ${name}`, entry: { name: 'Your student loan', from: was, to, now: () => `It’s now ${name}.` }, write() { set(to); answer('sl', 'same'); }, undo: () => set(was) });
  }
  /** Add a lump to the estimate, as its green note's tick does. @param {'hpp'|'bp'} k */
  function addLump(k) { change({ told: lumpAdded(k), write: () => tick(`${k}BannerTick`), undo: () => tick(`${k}BannerTick`, false) }); }
  /** Put `by` more in the box for a line this page has no name for. @param {number} by @param {string} [told] */
  function extraLine(by, told = `${fmt(Math.abs(by))} ${by > 0 ? 'added' : 'taken off'}`) {
    // The box can hold money for other lines too (`moved`), so the end's words count only this one's.
    const was = inTheBox(), from = spare(), to = pennies(from + by);
    change({ told, entry: { name: EXTRA_LINE, from, to, now: began => `It’s ${fmt(Math.abs(to - began))} ${to > began ? 'more' : 'less'}.` },
      write() { carry(was + by); answer('other', 'same'); }, undo: () => setOther(was) });
  }
  /** The line added before is `to` on the payslip: the box moves by the difference. @param {number} to */
  function addedLine(to) {
    const by = pennies(to - spare());
    if (by) extraLine(by, `${lineOf('other')?.name} is now ${fmt(to)}`); else ACTS.count(null);
  }

  body.addEventListener('input', e => { if (/** @type {HTMLElement} */ (e.target).id === 'payCheckIn') { check.draft = boxOf('payCheckIn').value; check.left = false; drawWhich(); } });
  body.addEventListener('change', e => {
    if (/** @type {HTMLElement} */ (e.target).id !== 'payCheckIn') return;
    check.left = true; drawWhich();
    // The keyboard is down: what it covered. Never under a finger: a tap on an answer leaves the box first. Nor once they have gone to another box
    // or button of the page: it would be scrolled out from under them.
    typed = setTimeout(() => { const { activeElement: at, body: page } = root.ownerDocument; if (!away && (!at || at === page || root.contains(at))) bringIn(); }, 300);
  });
  // Enter held down is one press: each repeat would answer the question that had just come under the focus, and "Same" is kept. (A held Space presses once, as it is let go.)
  body.addEventListener('keydown', e => { if (e.repeat && e.key === 'Enter' && /** @type {Element} */ (e.target).closest('button')) e.preventDefault(); });
  body.addEventListener('click', e => {
    clearTimeout(typed);
    const b = /** @type {HTMLElement|null} */ (/** @type {Element} */ (e.target).closest('button'));
    if (!b || !pass) return;
    noteOpened();   // the next question now stands where this one did: a double tap is one answer (overlay-tap.js)
    const { say: said, k = '', open, again, extra, missing, do: act = '' } = b.dataset;
    if (said) {
      if (said === 'same') answer(k, 'same'); else forgetting(() => answer(k, 'diff'));
      if (said === 'same') settle(); else check.open = lineOf(k) ? k : null;
      if (!lineOf(k)) clearNote(check);
      draw(said === 'diff' && lineOf(k) ? HELP : NEXT);
      if (said === 'same' && (last?.view.step === 'done' || last?.view.halfway)) sayShown((body.querySelector('.pck-tile h3')?.textContent ?? '').replace(/^✓ /, ''));
    } else if (again) {
      delete check.said[again]; forgetting(() => keep(again)); clearNote(check); settle(); draw(NEXT);
    } else if (open) {
      const was = last?.view.now === open;
      settle(); check.open = was ? null : open; if (was) check.skip[open] = true;
      draw([`[data-open="${open}"]`]);
    } else if (extra) {
      check.draft = ''; check.extra = extra; check.open = extra === 'else' ? null : extra;
      draw(HELP);
    } else if (missing) {
      check.draft = ''; check.missing = missing;
      draw(HELP);
    } else if (act in OPEN) OPEN[act]();
    else ACTS[act]?.(typedNow(), b);
  });
  return {
    /** Start that payslip's check afresh: its entries were cleared. It is named, as the one last drawn can be another (a payslip with no rates draws none). @param {string} key */
    forget(key) { checks.delete(key); asks.delete(key); if (key === pass?.key) { check = newCheck(); kind = ''; } },
    paint(p) {
      const text = boxOf(`${ASK_FIELD}Input`)?.value ?? '', mine = text === asks.get(p.key);
      if (p.key !== pass?.key || !mine) {
        const held = readAsk(text);
        check = (mine && checks.get(p.key)) || checkFrom(held.slip, held.late, held.rate, held.moved, held.carried); checks.set(p.key, check); asks.set(p.key, text); check.draft = drawn = '';   // drawn afresh: two payslips can come to the same words, and the box would keep the other's half-typed figure
        kind ||= held.kind;
      }
      pass = p;
      draw();
    },
  };
}

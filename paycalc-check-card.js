// @ts-check
/**
 * paycalc-check-card.js — "Check Your Payslip" on the page: the taps, what each one writes, and the card's drawing. The
 * rules are paycalc-check.js, the words paycalc-check-html.js.
 *
 *  - A FOLDED CARD NEAR THE TOP (owner, 26 Dec 2026), there only while there is a payslip to check. On the NEXT payslip it names the
 *    last one for a week (payslipToCheck), and opening it goes there; that payslip never has a check of its own yet.
 *  - IT WRITES THROUGH THE PAGE'S OWN BOXES, with the `input` a finger would give them: one save, one merge, one price.
 *  - DIFFERENT SAVES NOTHING: looking never keeps the calendar's gold figures (paycalc.md invariant 11).
 *  - A PASS REDRAWS ONLY WHAT CHANGED, and gives back the text half typed and the focus: the calendar's answer lands while
 *    somebody is typing, and a button redrawn between a press and its release loses the tap.
 *  - A box is never focused for a finger: the keyboard would cover the sentence that says what to type.
 */

import { parseAmountOrNull } from './number-utils.js';
import { readTaxCode } from './paycalc-calc.js';
import { fmt, minutesFieldText, HOURS_LABELS } from './paycalc-format.js';
import { fmtHrsMins, shownTaxCode } from './paycalc-breakdown.js';
import { hoursTextToHM } from './paycalc-inputs.js';
import { setDisclosure } from './paycalc-disclosures.js';
import { openCard, initCardCollapse, scrollMotion } from './card-collapse.js';
import { speakAfterMount } from './status-text.js';
import { checkView, newCheck, dropStale, asShown, hoursFields, calendarWeeks, lineOf, KEPT_FIELD } from './paycalc-check.js';
import { checkHtml, headOf, TO_CHECK, lumpAdded, whichHtml, unreadHtml, noteText, minsOf, moveBy, EXTRA_LINE } from './paycalc-check-html.js';

/** @typedef {import('./paycalc-check.js').CheckFigures} CheckFigures */
/**
 * What a pass hands the check.
 * @typedef {{ key: string, inHand: boolean, day: string, due: boolean, last: { num: number, day: string }|null, payslip: string, figuresOn: (slip: Record<string, number>) => CheckFigures,
 *   hasBh: boolean, hasBox: boolean, code: string, recognised: boolean, ytd: { copy: string, from: string, next: boolean },
 *   lumps: { k: 'hpp'|'bp', amount: number|null }[], days: Parameters<typeof calendarWeeks>[0]|null }} CheckPass
 *   key — the payslip's own; day — its payday, "18 Dec"; due — it is the one to check now; last — another is, and this page only names it; figuresOn — the payslip priced on this page's hours with these minutes in place of its own;
 *   days — the calendar's days, null unless its recorded changes are in hand
 */

const byId = (/** @type {string} */ id) => document.getElementById(id);
const boxOf = (/** @type {string} */ id) => /** @type {HTMLInputElement} */ (byId(id));

/** Put a value in one of the page's boxes as typing would. @param {string} id @param {string} value */
function type(id, value) {
  const el = boxOf(id);
  el.value = value;
  el.dispatchEvent(new Event('input', { bubbles: true }));
}
/** Tick one of the page's boxes as a tap would. @param {string} id @param {boolean} [on] */
function tick(id, on = true) {
  boxOf(id).checked = on;
  boxOf(id).dispatchEvent(new Event('change', { bubbles: true }));
}

/** The cards an answer can open. @type {Record<string, () => void>} */
const OPEN = {
  settings: () => openCard('settingsCard', 'settingsBody', 'settingsToggle'),
  loan:     () => openCard('settingsCard', 'settingsBody', 'settingsToggle'),
  ytd:      () => openCard('payslipCard', 'payslipCardBody', 'payslipCardToggle', { focusId: 'ytdPay' }),
  hpp:      () => openCard('hppCard', 'hppCardBody', 'hppCardToggle'),
  bp:       () => openCard('backPayCard', 'backPayBody', 'backPayCardToggle'),
  calendar: () => byId('rosterViewLink')?.click(),   // the payslip's own dates
};

/**
 * @param {{ setOther: (v: number) => void, goTo: (num: number) => void }} deps
 *   setOther — "Any other payslip adjustment" with its ± sign, saved as typing it would be; goTo — put another payslip on the page
 * @returns {{ paint: (pass: CheckPass) => void, forget: () => void }}
 */
export function createPayslipCheck({ setOther, goTo }) {
  const root = byId('payCheck'), body = byId('payCheckBody'), spoken = byId('payCheckSay'), chip = byId('payCheckChip'), hint = byId('payCheckHint');
  if (!root || !body || !chip || !hint) return { paint() {}, forget() {} };
  /** Each payslip's check, by its key. @type {Map<string, import('./paycalc-check.js').Check>} */
  const checks = new Map();
  /** @type {CheckPass|null} */ let pass = null;
  let check = newCheck(), draft = '', left = false, drawn = '', drawnWhich = '';
  /** What the last draw was of. @type {{ view: import('./paycalc-check.js').CheckView, facts: import('./paycalc-check-html.js').CheckFacts }|null} */
  let last = null;

  /** The kept answers, off their hidden boxes. @returns {Record<string, number|null>} */
  const kept = () => Object.fromEntries(Object.entries(KEPT_FIELD).map(([k, f]) => [k, parseAmountOrNull(boxOf(`${f}Input`)?.value)]));
  /** Keep (or forget) what the payslip says for one question. Nothing to change writes nothing. @param {string} k @param {number|null} v */
  const keep = (k, v) => {
    const id = `${(/** @type {Record<string, string>} */ (KEPT_FIELD))[k]}Input`, text = v === null ? '' : v.toFixed(2);
    if (k in KEPT_FIELD && boxOf(id).value !== text) type(id, text);
  };
  const say = (/** @type {string} */ words) => { if (spoken) { spoken.textContent = ''; speakAfterMount(spoken, () => { spoken.textContent = words; }); } };
  /** The line the box on screen is about. */
  const asked = () => check.extra === 'else' && !last?.view.now ? 'else' : last?.view.now ?? '';
  const rowNow = () => last?.view.rows.find(r => r.line.k === last?.view.now);

  function view() {
    const p = /** @type {CheckPass} */ (pass), mine = p.figuresOn({});
    dropStale(check, { mine, net: p.figuresOn(check.slip).money.net });
    const v = checkView({ figures: p.figuresOn(check.slip), check, kept: kept(), hasBh: p.hasBh, hasBox: p.hasBox });
    /** @type {import('./paycalc-check-html.js').CheckFacts} */
    const facts = { payslip: p.payslip, mine: asShown(mine, check.moved), code: { shown: shownTaxCode(p.code), recognised: p.recognised }, ytd: p.ytd,
      lumps: p.lumps, inScheme: !boxOf('pensionAmt').disabled, weeks: cat => p.days && calendarWeeks(p.days, cat) };
    return { view: v, facts };
  }

  /** The figure in the box, or null: hours as the payslip prints them ("8.25"), or "8:15"; a £ without its minus, which some lines print. */
  function typedNow() {
    const text = draft.trim(), hours = lineOf(asked())?.hours, hm = hours ? hoursTextToHM(text) : null;
    return hm ? hm.h + hm.m / 60 : parseAmountOrNull(hours ? text : text.replace(/^[-−]\s*/, ''));
  }

  /** What can be done with the text in the box; once it is left, why it cannot be read. */
  function drawWhich() {
    const at = byId('payCheckWhich'), k = asked(), v = typedNow();
    if (!at || !last) return;
    const code = draft.toUpperCase().replace(/\s+/g, ''), unread = left && k !== 'tax' && v === null && draft.trim() !== '';
    const html = unread ? unreadHtml(!!lineOf(k)?.hours) : whichHtml(k, v, code.replace(/[^A-Z0-9()/-]/g, ''), { row: rowNow(), readsCode: readTaxCode(code).recognised });
    if (unread) boxOf('payCheckIn').setAttribute('aria-invalid', 'true'); else boxOf('payCheckIn').removeAttribute('aria-invalid');
    // Against what was last drawn: the browser writes the element's own markup back differently, and every read would redraw.
    if (html !== drawnWhich) at.innerHTML = drawnWhich = html;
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
    if (hint.textContent !== words) hint.textContent = words;
  }

  /** The question in hand, and what it asks now, clear of the take-home bar. */
  const bringIn = () => body.querySelector('.pck-line--now, .pck-list ~ .pck-tile, .pck-tile')?.scrollIntoView({ block: 'nearest', behavior: scrollMotion() });
  /** @type {ReturnType<typeof setTimeout>|undefined} */ let typed;

  /** Draw the check, moving the focus to the first of `focus` it now has. @param {string[]} [focus] */
  function draw(focus) {
    if (!pass || !root || !body) return;
    root.hidden = !pass.inHand && !pass.last;
    if (!pass.inHand) {
      if (pass.last) drawHead(pass.last.day, { state: 'todo', hint: TO_CHECK });
      if (byId('payCheckFold')?.classList.contains('open')) fold.setOpen(false);
      body.innerHTML = drawn = '';
      last = null;
      return;
    }
    last = view();
    drawHead(pass.day, headOf(last.view, pass.due));
    const html = checkHtml(last.view, last.facts, check);
    if (html !== drawn) {
      const typing = document.activeElement?.id === 'payCheckIn';
      body.innerHTML = drawn = html; drawnWhich = '';
      const box = /** @type {HTMLInputElement|null} */ (byId('payCheckIn'));
      if (box) { box.value = draft; if (typing && !focus) box.focus({ preventScroll: true }); }
    }
    drawWhich();
    if (!focus) return;
    const finger = matchMedia('(pointer: coarse)').matches;
    /** @type {HTMLElement|undefined} */ (focus.map(s => /** @type {HTMLElement|null} */ (body.querySelector(s))).find(el => el && !(finger && el.matches('input'))) ?? undefined)?.focus({ preventScroll: true });
    bringIn();
  }

  /** Where the focus goes once an answer is in: the next question's first answer, the box to type in, or the end's words. */
  const NEXT = ['.pck-line--now [data-say]', '.pck-tile[tabindex]', '.pck-list ~ .pck-tile button', '.pck-link'];
  const HELP = ['#payCheckIn', '.pck-line--now [data-say="diff"]', '.pck-list ~ .pck-tile'], CODE = ['#payCheckIn', '.pck-help button'];
  /** Forget what was half done on the line in hand. */
  const settle = () => { draft = ''; check.open = null; check.extra = null; };
  /** An answer to the line in hand, given for the figure it shows NOW: after a write, the new one. @param {string} k @param {'same'|'diff'} said */
  const answer = (k, said) => {
    const m = view().view, fig = k === 'bank' ? m.net : k === 'total' ? m.total : m.rows.find(r => r.line.k === k)?.money ?? asShown(/** @type {CheckPass} */ (pass).figuresOn(check.slip), check.moved).money[k];
    check.said[k] = { said, fig };
    if (said === 'same') { delete check.skip[k]; keep(k, Math.abs(fig)); } else keep(k, null);
  };
  /** After a change that may be the difference: the bank is asked again, with what was done.
   *  @param {string} note @param {import('./paycalc-check.js').Check['changes'][number]|null} change @param {() => void} undo */
  const askAgain = (note, change, undo) => {
    if (change) check.changes.push(change);
    settle();
    Object.assign(check, { note, at: /** @type {CheckPass} */ (pass).figuresOn(check.slip).money.net, undo: () => { if (change) check.changes.pop(); undo(); } });
    draw(NEXT); say(note);
  };

  /** @type {Record<string, (typed: number|null) => void>} */
  const ACTS = {
    restart() { for (const k of Object.keys(KEPT_FIELD)) keep(k, null); check = newCheck(); checks.set(/** @type {CheckPass} */ (pass).key, check); draft = ''; draw(NEXT); },
    undo() { const back = check.undo; Object.assign(check, { undo: null, note: '' }); back?.(); settle(); draw(NEXT); say('Undone'); },
    next() { const k = asked(); check.skip[k] = true; if (check.extra) check.extra = null; settle(); draw(NEXT); },
    none() { draft = '0'; boxOf('payCheckIn').value = '0'; drawWhich(); /** @type {HTMLElement|null} */ (body?.querySelector('[data-do="mine"]'))?.focus({ preventScroll: true }); },
    theirs(v) {
      const k = asked(), mins = minsOf(v) ?? 0, { hId, mId } = hoursFields(k), was = [boxOf(hId).value, boxOf(mId).value], mine = Math.round((rowNow()?.hours ?? 0) * 60);
      delete check.slip[k];
      boxOf(mId).value = mins % 60 ? minutesFieldText(mins % 60) : '';
      type(hId, mins ? String(Math.floor(mins / 60)) : '');
      answer(k, 'same');
      const now = mins ? fmtHrsMins(mins / 60) : 'none', name = HOURS_LABELS[k];
      askAgain(`${name} is now ${now}, not ${mine ? fmtHrsMins(mine / 60) : 'none'}. Is this the same on yours now?`, { name, now: `It’s now ${now}.`, cat: k, mins },
        () => { boxOf(mId).value = was[1]; type(hId, was[0]); delete check.said[k]; });
    },
    mine(v) {
      const k = asked(), mins = minsOf(v) ?? 0;
      check.slip[k] = mins; answer(k, 'diff'); check.skip[k] = true;
      askAgain(`With ${mins ? fmtHrsMins(mins / 60) : 'no'} ${mins ? 'of ' : ''}${HOURS_LABELS[k]}, yours should say this. Does it?`, null, () => { delete check.slip[k]; delete check.said[k]; delete check.skip[k]; });
    },
    count() { const k = asked(); answer(k, 'same'); settle(); draw(NEXT); },
    move(v) {
      const k = asked(), row = /** @type {import('./paycalc-check.js').CheckRow} */ (rowNow()), by = moveBy(row.money, v ?? 0);
      const wasOther = /** @type {CheckPass} */ (pass).figuresOn({}).money.other, wasMoved = check.moved[k];
      if (k !== 'other') check.moved[k] = Math.round(((wasMoved ?? 0) + by) * 100) / 100;
      carry(wasOther + by);
      answer(k, 'same');
      askAgain(`${row.line.name} is now ${fmt(row.money + by)}. Is this the same on yours now?`, null,
        () => { if (wasMoved === undefined) delete check.moved[k]; else check.moved[k] = wasMoved; carry(wasOther); delete check.said[k]; });
    },
    pension(v) {
      const was = boxOf('pensionAmt').value;
      type('pensionAmt', (v ?? 0).toFixed(2)); answer('pension', 'same');
      askAgain(`The pension is now ${fmt(v ?? 0)}. Is this the same on yours now?`, { name: 'The pension', now: `It’s now ${fmt(v ?? 0)}.` }, () => { type('pensionAmt', was); delete check.said.pension; keep('pension', null); });
    },
    codeyes() { check.codeOk = shownTaxCode(/** @type {CheckPass} */ (pass).code); draw(CODE); },
    codeno() { check.codeOk = 'no'; draft = ''; draw(CODE); },
    code() {
      const was = boxOf('taxCode').value, code = shownTaxCode(draft.toUpperCase().replace(/\s+/g, ''));
      type('taxCode', code); check.codeOk = code;
      askAgain(`The tax code is now ${code}. Is this the same on yours now?`, { name: 'The tax code', now: `It’s now ${code}.` }, () => { type('taxCode', was); check.codeOk = ''; });
    },
    noloan() {
      tick('slSkipCheck'); setDisclosure('hoursShowMore', 'hoursExtra', true);
      askAgain('The student loan is left out of this payslip. Is this the same on yours now?', { name: 'The student loan', now: 'It wasn’t taken this time.' }, () => tick('slSkipCheck', false));
    },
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
  /** Add a lump to the estimate, as its green note's tick does. @param {'hpp'|'bp'} k */
  function addLump(k) { tick(`${k}BannerTick`); askAgain(lumpAdded(k), null, () => tick(`${k}BannerTick`, false)); }
  /** Put `v` in "Any other payslip adjustment", with what is moved onto other lines still in it. @param {number} v */
  function carry(v) { check.carried = Math.round(v * 100) / 100; setOther(check.carried); }
  /** @param {number} by */
  function extraLine(by) {
    const was = /** @type {CheckPass} */ (pass).figuresOn({}).money.other;
    carry(was + by); answer('other', 'same');
    askAgain(`${fmt(Math.abs(by))} ${by > 0 ? 'added' : 'taken off'}. Is this the same on yours now?`,
      { name: EXTRA_LINE, now: `It’s ${fmt(Math.abs(by))} ${by > 0 ? 'more' : 'less'}.` }, () => { carry(was); delete check.said.other; });
  }

  body.addEventListener('input', e => { if (/** @type {HTMLElement} */ (e.target).id === 'payCheckIn') { draft = boxOf('payCheckIn').value; left = false; drawWhich(); } });
  body.addEventListener('change', e => {
    if (/** @type {HTMLElement} */ (e.target).id !== 'payCheckIn') return;
    left = true; drawWhich();
    typed = setTimeout(bringIn, 300);   // the keyboard is down: what it covered. Never under a finger: a tap on an answer leaves the box first
  });
  body.addEventListener('click', e => {
    clearTimeout(typed);
    const b = /** @type {HTMLElement|null} */ (/** @type {Element} */ (e.target).closest('button'));
    if (!b || !pass) return;
    const { say: said, k = '', open, again, extra, do: act = '' } = b.dataset;
    if (said) {
      answer(k, said === 'same' ? 'same' : 'diff');
      if (said === 'same') settle(); else check.open = lineOf(k) ? k : null;
      if (k === 'bank' && said === 'diff') Object.assign(check, { note: '', undo: null });
      draw(said === 'diff' && lineOf(k) ? HELP : NEXT);
      if (k === 'bank' && said === 'same') say('Your payslip matches.');
    } else if (again) {
      delete check.said[again]; keep(again, null); Object.assign(check, { note: '', undo: null }); settle(); draw(NEXT);
    } else if (open) {
      const was = last?.view.now === open;
      settle(); check.open = was ? null : open; if (was) check.skip[open] = true;
      draw([`[data-open="${open}"]`]);
    } else if (extra) {
      draft = ''; check.extra = extra; check.open = extra === 'else' ? null : extra;
      draw(HELP);
    } else if (act in OPEN) OPEN[act]();
    else ACTS[act]?.(typedNow());
  });
  return {
    /** Start this payslip's check afresh: its entries were cleared. */
    forget() { if (pass) checks.delete(pass.key); check = newCheck(); draft = ''; if (pass) checks.set(pass.key, check); },
    paint(p) {
      if (p.key !== pass?.key) { check = checks.get(p.key) ?? newCheck(); checks.set(p.key, check); draft = ''; }
      pass = p;
      draw();
    },
  };
}

// @ts-check
/**
 * paycalc-hours-inputs.js — what typing in, or leaving, one of the Hours card's own boxes does.
 *
 * LISTENER ORDER MATTERS: two on one box run in the order added here (Saturday's cap before the decimal split).
 * Owns the listeners on the hours pairs, the peer stepper, this payslip's two ticks and the adjustment box with its ±
 * sign. Not saving or pricing (`autosave`, handed in), how a field is stored (paycalc-form-data.js), the calendar's
 * figures (paycalc-roster-hint.js) or the Settings card's boxes (paycalc-settings-inputs.js).
 */

import { parseSmartFloat } from './number-utils.js';
import { PAYDAY_INTERVAL_DAYS } from './special-days.js';
import { viewedPeriod } from './paycalc-periods.js';
import { getEffectiveContr } from './paycalc-settings.js';
import { minutesFieldText, HM_PAIRS } from './paycalc-format.js';
import { hhmmDec, clampMins, _decHintEl, decPreview, wireIosTap, hoursTextToHM } from './paycalc-inputs.js';
import { setStatus } from './status-text.js';
import { showPeerDays } from './paycalc-form-data.js';
import { giveRow, isCalendars, isTouched, timesGiven } from './paycalc-row-owner.js';

/**
 * The adjustment's ± sign: the INTENDED sign, kept apart so the box can hold a plain amount. One per page start; the
 * coordinator sets `negative` when a payslip is loaded, merged or cleared.
 * @returns {{ negative: boolean, paint(): void }}
 */
export function createAdjSign() {
  return {
    negative: false,
    paint() {
      const btn = /** @type {HTMLElement} */ (document.getElementById('adjSignBtn'));
      btn.textContent = this.negative ? '−' : '+';
      btn.setAttribute('aria-label', this.negative ? 'Takes off pay — select to add instead' : 'Adds to pay — select to deduct instead');
      btn.classList.toggle('negative', this.negative);
    },
  };
}

/** "7.5" (or "7,5", "7:30") splits into 7 hrs 30 mins on blur, never truncates to 7.
 *  @param {string} hId @param {string} mId @param {() => void} autosave */
function autoDecimalHours(hId, mId, autosave) {
  const box = /** @type {HTMLInputElement} */ (document.getElementById(hId));
  const hm = hoursTextToHM(box.value);
  if (!hm) {
    // A separator with nothing after it ("8.") was priced and stored as whole hours, so the box is tidied to say so.
    const whole = /^\s*(\d+)[.,:]\s*$/.exec(box.value);
    // Never as the page is hidden: somebody back from another app types on, and "7." and "5" would make 75.
    if (whole && !document.hidden) box.value = whole[1];
    return;
  }
  /** @type {HTMLInputElement} */ (document.getElementById(hId)).value = String(hm.h);
  /** @type {HTMLInputElement} */ (document.getElementById(mId)).value = hm.m ? minutesFieldText(hm.m) : '';
  const hint = /** @type {HTMLElement | null} */ (_decHintEl(hId, false));
  if (hint) hint.hidden = true; // the split now shows in the hrs/mins fields
  autosave();
}

/**
 * The Saturday contracted-hours cap. It does not re-price: every caller follows it with `autosave()`.
 * CAPPED WHEN THE BOX IS LEFT, WARNED WHILE TYPING: per keystroke it would cap an edit passing through a larger number
 * ("32" to "36" reads 362). The pay maths caps the hours itself (`capHours`).
 * @param {string} hId
 * @param {string} mId
 * @param {string | null} warnId
 * @param {{ cap?: boolean }} [opts]  `cap: false` while the member is still typing
 * @returns {boolean} whether it REWROTE the boxes, the one case leaving the box must save
 */
function onHhMm(hId, mId, warnId, { cap = true } = {}) {
  if (warnId) {
    const hrs   = hhmmDec(hId, mId);
    const warn  = document.getElementById(warnId);
    const curP  = viewedPeriod();
    const contr = getEffectiveContr(curP);
    if (hrs > contr && !cap) {
      if (warn) { setStatus(warn, `⚠ More than ${contr} hrs, your contracted maximum for this period — it is capped there when you leave the box`); warn.classList.add('show'); }
    } else if (hrs > contr) {
      /** @type {HTMLInputElement} */ (document.getElementById(hId)).value = String(contr);
      /** @type {HTMLInputElement} */ (document.getElementById(mId)).value = minutesFieldText(0);
      if (warn) { setStatus(warn, `⚠ Capped at ${contr} hrs — your contracted maximum for this period`); warn.classList.add('show'); }
      return true;
    } else {
      takeDownSatWarn();
    }
  }
  return false;
}

/** The peer-training count, from 0 to every day a payslip covers: it can be any shift (owner, 1 Jan 2027; it stopped at 10). @param {number} delta @param {() => void} autosave */
function stepPeer(delta, autosave) {
  const el = /** @type {HTMLElement} */ (document.getElementById('peerVal'));
  showPeerDays(String(Math.max(0, Math.min(PAYDAY_INTERVAL_DAYS, +el.textContent + delta))));
  autosave();
}

/** Take Saturday's cap warning down: it is about the payslip that WAS on screen, so a load or a clear starts without
 *  it. ITS WORDS GO TOO: both boxes are described by it, and a screen reader reads a description that is hidden (1 Jan 2027). */
export function takeDownSatWarn() { const warn = document.getElementById('satWarn'); if (!warn) return; warn.classList.remove('show'); warn.textContent = ''; }

/**
 * THE MINUTES GO WITH THE HOURS: 17h 25m with its hours typed 0, or deleted, left 25 minutes saved and paid, which nobody typed (2 Jan 2027). They come back
 * if that was only the start of another figure ("08", or 17 deleted to type 16): for as long as the box is being typed in, and no longer, or a figure typed
 * later would carry minutes nobody can see. Only of a figure that HAD hours, or the calendar's: a 0 typed beside minutes of their own is half an hour, and one
 * over the calendar's half hour is none of it. A FIGURE WRITTEN WHILE THE KEYBOARD STAYS IN THE BOX (a tap on the calendar's row, another window's save) is a
 * new one: what was set aside is not its, and 30 minutes of a 7h 30m came back beside a 9 typed over the calendar's 8h 00m.
 * LOOKING AT ANOTHER APP IS NOT LEAVING THE BOX, though the page lets go of it: 7h 30m with the 7 deleted, a look at the payslip, and 6 typed is 6h 30m.
 * Anything else used on the page first is leaving it, though: 0 typed, another app, a card opened, and the 8 typed later had those 30 minutes.
 * @returns {{ enter: (id: string) => void, leave: () => void, used: (on: EventTarget|null) => void, typed: (id: string) => void }}
 */
function minutesGoWithHours() {
  /** @typedef {{ cat: string, hId: string, mId: string, whole: boolean, left: string, off: string|null, typed: boolean }} TypedRow */
  /** The row whose hours are being typed in: whether the figure had hours, its minutes as they were left, and those taken off it. @type {TypedRow|null} */ let at = null;
  /** …and as it was when the page was put away with the keyboard in the box, and the row's turn then (`timesGiven`). @type {{ row: TypedRow, turn: number }|null} */ let away = null;
  const box = (/** @type {string} */ id) => /** @type {HTMLInputElement} */ (document.getElementById(id));
  const none = (/** @type {string} */ id) => /^[\s0.,:]*$/.test(box(id).value);
  return {
    enter(id) {
      const row = HM_PAIRS.find(p => p.hId === id);
      at = !row ? null : away?.row.hId === id && away.turn === timesGiven(row.cat) ? away.row : { ...row, whole: !none(id), left: box(row.mId).value, off: null, typed: false };
    },
    leave() { away = at && (document.hidden || document.hasFocus?.() === false) ? { row: at, turn: timesGiven(at.cat) } : null; at = null; },
    used(on) { if (away && on !== box(away.row.hId)) away = null; },
    /** Asked BEFORE the row is made theirs. Of the box the keyboard is in, never one the page writes (the payslip check's half hour). */
    typed(id) {
      if (at?.hId !== id) return;
      const minutes = box(at.mId);
      if (isCalendars(at.cat) || (at.typed && !isTouched(at.cat)) || minutes.value !== at.left) Object.assign(at, { whole: true, off: null });
      if (at.whole && none(id)) { at.off ??= minutes.value; minutes.value = ''; }
      else if (at.off !== null) { minutes.value = at.off; at.off = null; }
      Object.assign(at, { typed: true, left: minutes.value });
    },
  };
}

/** Wire the Hours card's rows and the peer stepper. @param {{ autosave: () => void }} deps */
export function wireHoursInputs({ autosave }) {
    // AN EDIT MAKES ITS WHOLE ROW THE MEMBER'S (paycalc-row-owner.js), and the "none" tick every row, in the CAPTURE phase: before the save and the pricing
    // below ask whose it is. On 'input', so what the calendar writes never trips it.
    const card = /** @type {HTMLElement|null} */ (document.getElementById('hoursCard')), pair = minutesGoWithHours();
    card?.addEventListener('input', e => {
      const { id } = /** @type {HTMLElement} */ (e.target);
      pair.typed(id);
      for (const { cat, hId, mId } of HM_PAIRS) if (id === 'noSpecialCheck' || id === hId || id === mId) giveRow(cat, 'member');
    }, true);
    card?.addEventListener('focusin', e => pair.enter(/** @type {HTMLElement} */ (e.target).id));
    card?.addEventListener('focusout', () => pair.leave());
    // A click too: a card's header takes no focus. Never a press, which a scroll back to the row begins with. And a finger on one of Pay's own buttons, which
    // act as it lifts and let no click follow (`wireIosTap`): heard after the button, as that is what tells it from a scroll.
    for (const ev of ['click', 'focusin']) document.addEventListener(ev, e => pair.used(e.target), true);
    document.addEventListener('touchend', e => { if (e.defaultPrevented) pair.used(e.target); });

    // Saturday: warned as typed, capped when either box is left (onHhMm says why).
    /** @type {HTMLElement} */ (document.getElementById('satH')).addEventListener('input', () => { onHhMm('satH','satM','satWarn', { cap: false }); autosave(); });
    /** @type {HTMLElement} */ (document.getElementById('satM')).addEventListener('input', () => { clampMins('satM'); onHhMm('satH','satM','satWarn', { cap: false }); autosave(); });
    for (const id of ['satH', 'satM']) {
      // SAVED ON LEAVING ONLY WHEN THE CAP REWROTE THE BOXES: a save on every blur would also save the display-only
      // gold figures of a box merely tapped and left (invariant 11).
      /** @type {HTMLElement} */ (document.getElementById(id)).addEventListener('blur', () => { if (onHhMm('satH','satM','satWarn')) autosave(); });
    }

    for (const { cat, hId, mId } of HM_PAIRS) {
      if (cat === 'sat') continue;
      /** @type {HTMLElement} */ (document.getElementById(hId)).addEventListener('input', autosave);
      /** @type {HTMLElement} */ (document.getElementById(mId)).addEventListener('input', () => { clampMins(mId); autosave(); });
    }

    // Decimal auto-correction with its live "= 7h 30m" preview.
    HM_PAIRS.forEach(({ hId: h, mId: m }) => {
      /** @type {HTMLElement} */ (document.getElementById(h)).addEventListener('input', () => decPreview(h));
      /** @type {HTMLElement} */ (document.getElementById(h)).addEventListener('blur', () => autoDecimalHours(h, m, autosave));
    });

    // Through wireIosTap, like the period arrows: the field in hand commits first.
    wireIosTap(/** @type {HTMLElement} */ (document.getElementById('peerMinus')), () => stepPeer(-1, autosave), { releaseFocus: true });
    wireIosTap(/** @type {HTMLElement} */ (document.getElementById('peerPlus')),  () => stepPeer(1, autosave), { releaseFocus: true });
}

/**
 * Wire this payslip's two ticks, and the adjustment with its ± sign.
 * @param {{ autosave: () => void, adj: { negative: boolean, paint(): void } }} deps `adj` is the page's `createAdjSign()`
 */
export function wirePayslipExtras({ autosave, adj }) {
    /** @type {HTMLElement} */ (document.getElementById('slSkipCheck')).addEventListener('change', autosave);
    document.getElementById('noSpecialCheck')?.addEventListener('change', autosave);
    /** @type {HTMLElement} */ (document.getElementById('otherAdj')).addEventListener('input', () => {
      // A typed negative sets the sign flag; the field keeps the absolute value.
      const _adjEl = /** @type {HTMLInputElement} */ (document.getElementById('otherAdj'));
      const raw = _adjEl.value;
      const v   = parseSmartFloat(raw);
      if (v < 0) {
        adj.negative = true;
        // String, NOT toFixed: '1.00' leaves the caret after '.00', so typing "-150" would build '1.0050'.
        _adjEl.value = String(Math.abs(v));
      }
      // Positive: leave adj.negative alone, as the ± button is authoritative.
      adj.paint();
      autosave();
    });
    // Through wireIosTap: with the field focused, iOS cancels the click.
    wireIosTap(/** @type {HTMLElement} */ (document.getElementById('adjSignBtn')), () => {
      adj.negative = !adj.negative;
      const input = /** @type {HTMLInputElement} */ (document.getElementById('otherAdj'));
      const val   = parseSmartFloat(input.value);
      // At zero the button marks intent only, so the next number typed shows as negative: nothing is entered yet, and a
      // save would keep the calendar's figures as if it were (paycalc.md invariant 11).
      if (val !== 0) input.value = Math.abs(val).toFixed(2);
      adj.paint();
      if (val !== 0) autosave();
    });
}

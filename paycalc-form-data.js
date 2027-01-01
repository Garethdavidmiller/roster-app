// @ts-check
/**
 * paycalc-form-data.js — the per-period form ↔ saved-data round trip: the saved-period SCHEMA (`emptyPeriodData`),
 * `readFormData` (form → object), `writeFormData` (object → form) and `syncNoSpecialTick`. Not WHEN to save or load
 * (paycalc-payslip-saving.js), the keys (paycalc-migrations.js) or the parsing primitives (paycalc-inputs.js).
 *
 * WHY A MODULE: money defects here share one shape, a ROUND-TRIP ASYMMETRY: a value the form can hold persisted as
 * something it does not mean (a transient blank or a mid-edit "." stored as a permanent £0 pension; a phantom £0
 * `actualNet`; a default pension frozen in place). Only a write→read→write test catches that. `adjNegative` and
 * `periodDefaultPension` are injected, so it needs no coordinator state.
 */

import { hmPair, numVal } from './paycalc-inputs.js';
import { parseAmountOrNull } from './number-utils.js';
import { minutesFieldText, moneyFieldText, HM_PAIRS } from './paycalc-format.js';
import { isSavedPeriodShape } from './paycalc-inventory.js';

// isDataEmpty, which reads this schema's fields, is in paycalc-format.js (no page or Firebase behind it, so it loads in Node).

/**
 * The saved-period schema: what localStorage holds for one pay period.
 *
 * Deliberately has NO `pension` key: absent and null both mean "apply the period's default", while a stored `0` is a
 * genuine opt-out. Adding `pension: 0` here would silently store a permanent £0 pension for every cleared period.
 *
 * `noSpecialHours` is the "No special-rate hours on this payslip" tick: the zeros were checked, so the payslip counts
 * as entered (isDataEmpty). Only ever true beside no hours.
 *
 * @returns {Record<string, any>}
 */
export function emptyPeriodData() {
    return { satH: 0, satM: 0, bhH: 0, bhM: 0, bhOtH: 0, bhOtM: 0, otH: 0, otM: 0, rdwH: 0, rdwM: 0,
             sunH: 0, sunM: 0, boxH: 0, boxM: 0, peer: 0, slSkip: false, otherAdj: 0, noSpecialHours: false,
             actualNet: null, actualGross: null, actualTax: null, actualNi: null, actualPension: null, askAbout: null, matched: null };
}

/** Does the form hold any special-rate hours, read as `readFormData` stores them? */
function _specialHoursOnScreen() {
    return HM_PAIRS.some(({ hId, mId }) => { const r = hmPair(hId, mId); return r.h > 0 || r.m > 0; });
}

/**
 * The "No special-rate hours on this payslip" tick shows only while the payslip holds no special-rate hours. HOURS
 * SUPERSEDE THE TICK, typed or the calendar's gold, so what it shows is what the next save stores and a payslip can
 * never say both. Run on every calculate(). Hidden by the `hidden` CLASS: `.toggle-row`'s `display` out-ranks the
 * attribute.
 */
export function syncNoSpecialTick() {
    const row = document.getElementById('noSpecialRow');
    const tick = /** @type {HTMLInputElement|null} */ (document.getElementById('noSpecialCheck'));
    if (!row || !tick) return;
    const hours = _specialHoursOnScreen();
    row.classList.toggle('hidden', hours);
    if (hours) tick.checked = false;
}

/**
 * What a pension field's text is STORED as: one rule for `readFormData` and `confirmSettings`.
 * Blank or garbage → null (the caller re-applies the default), never 0. A typed "0" is a genuine opt-out.
 * Self-heal: a value EQUAL to this period's default is stored null, so the period follows `PENSION_STEPS`; a custom
 * figure persists. A null `periodDefaultPension` skips the self-heal.
 * @param {string} raw @param {number|null} periodDefaultPension
 * @returns {number|null}
 */
export function pensionToStore(raw, periodDefaultPension) {
    if (String(raw ?? '').trim() === '') return null;
    const v = parseAmountOrNull(raw);
    if (v != null && periodDefaultPension != null && Math.abs(v - periodDefaultPension) < 0.005) return null;
    return v;
}

/**
 * The "Any other payslip adjustment" box, signed by the ± button and ROUNDED TO THE PENNY: the one reading the save and
 * the price on screen both take. Unrounded, a typed 1.005 would come back as "1.00" (invariant 2).
 * @param {boolean} adjNegative the coordinator's ± state
 * @returns {number}
 */
export function readOtherAdj(adjNegative) {
    const r = Math.round(Math.abs(numVal('otherAdj') || 0) * 100) / 100;
    return adjNegative ? -r : r;
}

/** A payslip-actual field: a typed figure, or null for blank or garbage, never a phantom 0.
 * @param {string} id @returns {number|null} */
function _readActual(id) {
    const _el = /** @type {HTMLInputElement|null} */ (document.getElementById(id));
    return (_el && _el.value.trim() !== '') ? parseAmountOrNull(_el.value) : null;
}
/** …and one that holds words. @param {string} id @returns {string|null} */
const _readWords = id => /** @type {HTMLInputElement|null} */ (document.getElementById(id))?.value || null;

/**
 * Read the period form into a saveable object. A LOCKED PENSION BOX IS NOBODY'S FIGURE: in an opt-out spell the
 * disabled box reads £0.00, that payslip's default, and would store null over the member's figure. While locked, the
 * saved figure is carried untouched.
 * @param {{ adjNegative?: boolean, periodDefaultPension?: number|null, savedPension?: number|null }} [opts]
 *   adjNegative — the ± state for `otherAdj`. periodDefaultPension — null skips the self-heal.
 *   savedPension — what this payslip's saved entries hold (null for none), stored again unchanged while the box is
 *   locked. Every caller that SAVES passes it.
 * @returns {Record<string, any>}
 */
export function readFormData({ adjNegative = false, periodDefaultPension = null, savedPension = null } = {}) {
    const _pa = /** @type {HTMLInputElement|null} */ (document.getElementById('pensionAmt'));
    // hmPair, not two intVal reads: an hours box still holding "7.5" is stored as the 7h 30m the blur would write.
    const _hm = (/** @type {string} */ h, /** @type {string} */ m) => {
        const r = hmPair(h, m);
        return { [h]: r.h, [m]: r.m };
    };
    const _noSpecial = /** @type {HTMLInputElement|null} */ (document.getElementById('noSpecialCheck'));
    return {
        ..._hm('satH', 'satM'), ..._hm('bhH', 'bhM'), ..._hm('bhOtH', 'bhOtM'),
        ..._hm('otH', 'otM'), ..._hm('rdwH', 'rdwM'), ..._hm('sunH', 'sunM'), ..._hm('boxH', 'boxM'),
        peer: +(/** @type {HTMLElement} */ (document.getElementById('peerVal'))).textContent,
        slSkip: /** @type {HTMLInputElement} */ (document.getElementById('slSkipCheck')).checked,
        noSpecialHours: !!_noSpecial?.checked && !_specialHoursOnScreen(),
        otherAdj: readOtherAdj(adjNegative),
        pension: _pa?.disabled ? (savedPension ?? null) : pensionToStore(_pa?.value ?? '', periodDefaultPension),
        // Null when blank or garbage: a mid-edit autosave must not store a phantom £0 "actual", which would render a
        // confident, wrong difference row. Deliberately NOT in isDataEmpty: a period holding only these has no hours to
        // compute from.
        actualNet: _readActual('actualNetInput'),
        actualGross:   _readActual('actualGrossInput'),
        actualTax:     _readActual('actualTaxInput'),
        actualNi:      _readActual('actualNiInput'),
        actualPension: _readActual('actualPensionInput'),
        // "Check Your Payslip": what is to be asked about, and what was said to be the same (paycalc-check.js → askText, matchText).
        askAbout: _readWords('askAboutInput'),
        matched: _readWords('matchedInput'),
    };
}

/**
 * A SETTING changed (loan plan, pension scheme) and the payslip on screen carries a field it touches: store ONLY those
 * fields into the saved entries, or null when nothing readable is there. Not `autosave`, which would store the
 * calendar's display-only suggestion (invariant 11) and overwrite unreadable entries.
 * @param {string|null} raw  what storage holds for the payslip
 * @param {Record<string, any>} formNow  `readFormData`'s answer
 * @param {string[]} fields
 * @returns {string|null}
 */
export function settingFieldsWrite(raw, formNow, fields) {
    if (!raw) return null;
    let saved;
    try { saved = JSON.parse(raw); } catch { return null; }
    // The SHARED shape check: `typeof` alone lets a list through, and a damaged period would be rewritten.
    if (!isSavedPeriodShape(saved)) return null;
    const next = { ...saved };
    for (const f of fields) next[f] = formNow[f];
    return JSON.stringify(next);
}

/**
 * A setting's write, planned: `write`, and the `base` the form is in step with once it reads back (the two-tab
 * merge's). THE BASE MOVES WITH THE WRITE, or the next typed save reads this tab's OWN setting as another tab's. It is
 * the OLD base with the same fields carried in, never the stored string, which may hold another tab's figures this form
 * does not show.
 * @param {{ diskRaw: string|null, baseRaw: string|null, formNow: Record<string, any>, fields: string[] }} a
 *   diskRaw — what storage holds for the payslip now; baseRaw — the base before the write.
 * @returns {{ write: string|null, base: string|null }}
 */
export function planSettingWrite({ diskRaw, baseRaw, formNow, fields }) {
    const write = settingFieldsWrite(diskRaw, formNow, fields);
    if (write === null) return { write, base: baseRaw };
    return { write, base: settingFieldsWrite(baseRaw, formNow, fields) ?? baseRaw };
}

/** The peer-training days. It is a line that SPEAKS when it is written, so only a new count is. @param {string} days */
export function showPeerDays(days) {
    const el = document.getElementById('peerVal'), unit = document.getElementById('peerUnit');
    if (el && el.textContent !== days) el.textContent = days;
    if (unit) unit.textContent = days === '1' ? 'day' : 'days';   // on paper only
}

/**
 * Write a saved period back into the form. The caller clears the roster-suggested highlighting FIRST
 * (`clearRosterSuggestedAll()`; importing it here would drag in a large module graph).
 * `only` writes just the named SAVED fields: a merge with another tab's save must not rewrite the box being typed in
 * ("7." would become "7").
 * @param {any} d a saved period object (or `emptyPeriodData()`)
 * @param {{ only?: Set<string> }} [opts]
 * @returns {{ adjNegative: boolean }} the ± state the caller should adopt for `otherAdj`
 */
export function writeFormData(d, { only } = {}) {
    const want = (/** @type {string} */ f) => !only || only.has(f);
    const set = /** @param {string} id @param {any} v */ (id, v) => {
        if (want(id)) /** @type {HTMLInputElement} */ (document.getElementById(id)).value = v || '';
    };
    // Two digits ("05"), DISPLAY ONLY: readFormData parses the box. A saved 0 stays BLANK, which is what "nothing
    // entered" checks look for.
    const mins = /** @param {any} v */ v => (v ? minutesFieldText(v) : '');
    set('satH', d.satH || ''); set('satM', mins(d.satM));
    set('bhH',   d.bhH   || ''); set('bhM',   mins(d.bhM));
    set('bhOtH', d.bhOtH || ''); set('bhOtM', mins(d.bhOtM));
    set('otH',   d.otH   || ''); set('otM',   mins(d.otM));
    set('rdwH', d.rdwH || ''); set('rdwM', mins(d.rdwM));
    set('sunH', d.sunH || ''); set('sunM', mins(d.sunM));
    set('boxH', d.boxH || ''); set('boxM', mins(d.boxM));
    if (want('peer')) showPeerDays(String(d.peer || 0));
    if (want('slSkip')) /** @type {HTMLInputElement} */ (document.getElementById('slSkipCheck')).checked = d.slSkip || false;
    const _noSpecial = /** @type {HTMLInputElement|null} */ (document.getElementById('noSpecialCheck'));
    if (_noSpecial && want('noSpecialHours')) _noSpecial.checked = !!d.noSpecialHours;
    const _rawAdj = d.otherAdj ?? 0;
    const adjNegative = _rawAdj < 0;
    if (want('otherAdj')) /** @type {HTMLInputElement} */ (document.getElementById('otherAdj')).value =
        _rawAdj ? Math.abs(_rawAdj).toFixed(2) : '';
    // Only a saved value: the caller applies the period's default when it is null. `!= null` keeps a pension of 0.
    const pa = /** @type {HTMLInputElement|null} */ (document.getElementById('pensionAmt'));
    if (pa && d.pension != null && want('pension')) pa.value = moneyFieldText(d.pension);
    const an = /** @type {HTMLInputElement|null} */ (document.getElementById('actualNetInput'));
    if (an && want('actualNet')) an.value = d.actualNet != null ? d.actualNet : '';
    const _actuals = [['actualGrossInput', d.actualGross, 'actualGross'], ['actualTaxInput', d.actualTax, 'actualTax'],
        ['actualNiInput', d.actualNi, 'actualNi'], ['actualPensionInput', d.actualPension, 'actualPension']]
        .filter(([, , field]) => want(String(field)));
    for (const [id, v] of _actuals) {
        const _el = /** @type {HTMLInputElement|null} */ (document.getElementById(String(id)));
        if (_el) _el.value = v != null ? String(v) : '';
    }
    for (const field of ['askAbout', 'matched'].filter(want)) {
        const _el = /** @type {HTMLInputElement|null} */ (document.getElementById(`${field}Input`));
        if (_el) _el.value = d[field] ?? '';
    }
    return { adjNegative };
}

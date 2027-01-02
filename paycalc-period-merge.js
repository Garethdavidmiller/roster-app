// @ts-check
/**
 * paycalc-period-merge.js — what a payslip's save may write when another tab has saved it too.
 *
 * Owns: the three-way merge of one payslip's saved entries (`planPeriodSave`) — the version this form was
 * opened from (the BASE), what storage holds NOW (the DISK) and what the form says (the FORM) — and the
 * question put to the member when the merge cannot decide (`periodSaveQuestion`).
 * Does NOT own: reading or writing storage, the dialog, WHEN a save runs (paycalc-payslip-saving.js), or how a
 * field is read from the form (paycalc-form-data.js). Pure.
 * Edit here for: a new saved field's merge unit and plain-English name (`PERIOD_UNITS`).
 *
 * WHY: a save that writes the whole form puts a second tab's stale Saturday back over the first tab's new one,
 * with "Entries saved" in both. A tab can sit open for days, so this is ordinary use, not a race.
 *
 * THE RULE, per unit:
 *   - only this tab changed it since the base  → the form's value;
 *   - only the disk changed it                 → the disk's value (and the form is brought up to it);
 *   - both, to the same value                  → that value;
 *   - both, to different values                → a CONFLICT: nothing is written and the member is
 *                                                asked which to keep. Never a silent pick — unless both would
 *                                                read the same in the question, where this screen's stands.
 * A payslip CLEARED elsewhere is asked about too: merging would write back half of what the other tab removed, and
 * dropping this tab's edit would lose what the member just typed. So is one changed elsewhere into something
 * unreadable. A disk byte-identical to the base takes the form exactly as it is (the single-tab path).
 *
 * AN HOURS ROW IS ONE UNIT, not two fields: merged by field, 8h → 3h in one tab and 8h → 8h 30m in the other
 * makes 3h 30m, a figure nobody typed. Whether its 0 was TYPED goes with it (HM_PAIRS, paycalc-format.js), and a typed 0 in one
 * tab stands over a row emptied in the other: both read "none", and given up for the blank, the calendar's hours came back.
 *
 * A CALENDAR SUGGESTION IS NOT AN EDIT (viewing never saves): a figure another tab TYPED wins over the gold
 * suggestion, unasked.
 *
 * The `storage` event is only a prompt to pull the other tab's figures early: every save checks the disk itself,
 * because a tab can miss the event (asleep, discarded, or still loading).
 */

import { MONTH_NAMES } from './date-format.js';
import { HM_PAIRS, HOURS_LABELS, fmt, listWords } from './paycalc-format.js';
import { movedOut, readAsk, readMatch } from './paycalc-check.js';
import { askName } from './paycalc-check-html.js';
import { emptyPeriodData } from './paycalc-form-data.js';
import { isSavedPeriodShape } from './paycalc-inventory.js';

/**
 * One merge unit: the saved fields it spans, the row's own title on the page, and how its value is said.
 * @typedef {{ id: string, fields: string[], label: string, kind: 'hours'|'money'|'pension'|'tick'|'days'|'ask'|'match' }} PeriodUnit
 */

/**
 * Every saved field, grouped into the units a merge decides. Each `readFormData` key appears exactly once
 * (paycalc-period-merge.test.mjs), or a merged save would silently drop it.
 * @type {PeriodUnit[]}
 */
export const PERIOD_UNITS = [
    ...HM_PAIRS.map(({ cat, hId, mId, noneId }) => /** @type {PeriodUnit} */ ({ id: cat, fields: [hId, mId, noneId], label: HOURS_LABELS[cat], kind: 'hours' })),
    { id: 'peer',           fields: ['peer'],           label: 'Peer Training',                          kind: 'days' },
    { id: 'noSpecialHours', fields: ['noSpecialHours'], label: 'No special-rate hours on this payslip',  kind: 'tick' },
    { id: 'slSkip',         fields: ['slSkip'],         label: 'Student loan was not deducted on this payslip', kind: 'tick' },
    { id: 'otherAdj',       fields: ['otherAdj'],       label: 'Any other payslip adjustment',           kind: 'money' },
    { id: 'pension',        fields: ['pension'],        label: 'Pension contribution',                   kind: 'pension' },
    { id: 'actualNet',      fields: ['actualNet'],      label: 'Take-home on your payslip',              kind: 'money' },
    { id: 'actualGross',    fields: ['actualGross'],    label: 'Pay And Allowance Totals (or Payments) on your payslip', kind: 'money' },
    { id: 'actualPension',  fields: ['actualPension'],  label: 'Pension on your payslip',                kind: 'money' },
    { id: 'actualTax',      fields: ['actualTax'],      label: 'Tax on your payslip',                    kind: 'money' },
    { id: 'actualNi',       fields: ['actualNi'],       label: 'National Insurance on your payslip',     kind: 'money' },
    { id: 'askAbout',       fields: ['askAbout'],       label: 'What to ask about on your payslip',      kind: 'ask' },
    { id: 'matched',        fields: ['matched'],        label: 'What matched on your payslip',           kind: 'match' },
];
/** What can match, as it is said beside the figure it matched at. @type {Record<string, string>} */
const MATCHED = { bank: 'take-home', total: 'pay before tax', pension: 'pension', tax: 'tax', ni: 'National Insurance' };

/** What an ABSENT key means — the saved schema itself (`emptyPeriodData`), never a copy, so a new field cannot
 *  merge as 0. The pension, which the schema leaves out on purpose, reads null ("the period default"). */
const DEFAULTS = /** @type {Record<string, any>} */ ({ ...emptyPeriodData(), pension: null });

/** A field's value, an absent key read as its default.
 *  @param {Record<string, any>|null|undefined} d @param {string} f */
function _field(d, f) {
    const v = d?.[f];
    if (v !== undefined && v !== null) return v;
    return f in DEFAULTS ? DEFAULTS[f] : 0;   // a field the schema does not name (none today)
}

/** Do two periods agree on a unit? @param {PeriodUnit} u @param {any} a @param {any} b */
function _same(u, a, b) {
    return u.fields.every(f => _field(a, f) === _field(b, f));
}

/** One tab's hours beside the other's "No special-rate hours": the hours stand, as they do on the form.
 *  @param {Record<string, any>} d */
function _untickOverHours(d) {
    if (d.noSpecialHours && HM_PAIRS.some(({ hId, mId }) => d[hId] || d[mId])) d.noSpecialHours = false;
}

/** @param {string|null} raw @returns {{ ok: boolean, data: Record<string, any>|null }} */
function _parse(raw) {
    if (raw === null) return { ok: true, data: null };
    try {
        const d = JSON.parse(raw);
        return isSavedPeriodShape(d) ? { ok: true, data: d } : { ok: false, data: null };   // the shared shape check
    } catch { return { ok: false, data: null }; }
}

/**
 * The stored payslip a form was last in step with: the exact string storage held when the form was loaded, or that
 * this tab last wrote and read back (null for nothing stored).
 * @typedef {{ raw: string|null }} PeriodBase
 */

/**
 * One unit both tabs changed to different values.
 * @typedef {{ unit: PeriodUnit, mine: Record<string, any>, theirs: Record<string, any> }} PeriodConflict
 */

/**
 * What a save may do.
 *   - `write`: store `data`; `fromDisk` names the units taken from storage, which the form must be brought up to.
 *   - `conflict`: write nothing yet — ask. `mine` keeps this tab's values for the conflicting units,
 *     `theirs` the stored ones; both carry every other unit merged.
 *   - `cleared`: the payslip was cleared elsewhere since the form was loaded — ask.
 *   - `unreadable`: what storage holds changed and cannot be read — ask before replacing it.
 * @typedef {{ kind: 'write', data: Record<string, any>, fromDisk: string[] }
 *         | { kind: 'conflict', mine: Record<string, any>, theirs: Record<string, any>, fromDisk: string[], conflicts: PeriodConflict[] }
 *         | { kind: 'cleared' }
 *         | { kind: 'unreadable' }} PeriodSavePlan
 */

/**
 * Plan a payslip's save (the header's rule).
 * @param {object} a
 * @param {PeriodBase} a.base      the stored payslip the form was last in step with
 * @param {string|null} a.diskRaw  what storage holds for the payslip now (null for nothing)
 * @param {Record<string, any>} a.form  `readFormData`'s answer
 * @param {Set<string>} [a.suggested]   form fields showing the calendar's suggestion, not a typed figure
 * @returns {PeriodSavePlan}
 */
export function planPeriodSave({ base, diskRaw, form, suggested = new Set() }) {
    if (diskRaw === base.raw) return { kind: 'write', data: form, fromDisk: [] };
    const disk = _parse(diskRaw);
    if (!disk.ok) return { kind: 'unreadable' };
    const was = _parse(base.raw).data;   // an unreadable base was loaded as an empty form: compare against nothing
    if (disk.data === null) return was === null ? { kind: 'write', data: form, fromDisk: [] } : { kind: 'cleared' };
    /** @type {Record<string, any>} */ const merged = { ...form };
    /** @type {string[]} */ const fromDisk = [];
    /** @type {PeriodConflict[]} */ const conflicts = [];
    for (const u of PERIOD_UNITS) {
        const diskChanged = !_same(u, disk.data, was);
        if (!diskChanged) continue;                               // only this tab, or nobody: the form's
        const mineChanged = !_same(u, form, was) && !u.fields.some(f => suggested.has(f));
        const typed0 = u.kind === 'hours' && _field(disk.data, u.fields[2]) && unitValueText(u, form) === unitValueText(u, disk.data);
        if (!mineChanged || typed0) {                              // only the other tab, or its typed 0 beside none here: storage's
            for (const f of u.fields) merged[f] = _field(disk.data, f);
            fromDisk.push(u.id);
        } else if (!_same(u, form, disk.data) && unitValueText(u, form) !== unitValueText(u, disk.data)) {
            // both, differently: ask — but never with the same words on each side, a choice nobody could make
            conflicts.push({ unit: u,
                mine: Object.fromEntries(u.fields.map(f => [f, _field(form, f)])),
                theirs: Object.fromEntries(u.fields.map(f => [f, _field(disk.data, f)])) });
        }
    }
    if (!conflicts.length) { _untickOverHours(merged); return { kind: 'write', data: merged, fromDisk }; }
    const theirs = { ...merged };
    for (const c of conflicts) Object.assign(theirs, c.theirs);
    _untickOverHours(merged); _untickOverHours(theirs);
    return { kind: 'conflict', mine: merged, theirs, fromDisk, conflicts };
}

/**
 * Has this tab changed anything since `base`? A calendar suggestion is not a change. Asked before following another
 * tab's clear: a form with nothing of its own follows at once; one with edits waits for its next save, which asks.
 * @param {PeriodBase} base @param {Record<string, any>} form @param {Set<string>} [suggested]
 * @returns {boolean}
 */
export function formChangedSince(base, form, suggested = new Set()) {
    const was = _parse(base.raw).data;
    return PERIOD_UNITS.some(u => !_same(u, form, was) && !u.fields.some(f => suggested.has(f)));
}

/**
 * The saved field names of `unitIds` — what the form must be brought up to after a merged write.
 * @param {string[]} unitIds @returns {Set<string>}
 */
export function fieldsOfUnits(unitIds) {
    return new Set(PERIOD_UNITS.filter(u => unitIds.includes(u.id)).flatMap(u => u.fields));
}

/** @param {number} n @param {string} one @param {string} many */
const _count = (n, one, many) => `${n} ${n === 1 ? one : many}`;
/** Hours in words, '' for none. @param {number} h @param {number} m */
const _hoursText = (h, m) => [h ? _count(h, 'hr', 'hrs') : '', m ? _count(m, 'min', 'mins') : ''].filter(Boolean).join(' ');

/**
 * A unit's value said plainly: "3 hrs 30 mins", "£12.50", "ticked", "the usual amount".
 * @param {PeriodUnit} u @param {Record<string, any>} v
 * @returns {string}
 */
export function unitValueText(u, v) {
    const x = _field(v, u.fields[0]);
    if (u.kind === 'hours') return _hoursText(+x || 0, +_field(v, u.fields[1]) || 0) || 'none';
    if (u.kind === 'tick') return x ? 'ticked' : 'not ticked';
    if (u.kind === 'days') return +x ? _count(+x, 'day', 'days') : 'none';
    if (u.kind === 'pension' && x === null) return 'the usual amount';
    if (u.kind === 'ask') {   // with the hours the payslip shows, or two tabs that keep different ones read alike
        const { slip, late, rate, moved } = readAsk(x), time = (/** @type {number} */ mins) => (_hoursText(Math.floor(Math.abs(mins) / 60), Math.abs(mins) % 60) || '0 hrs') + (mins < 0 ? ' taken back' : '');
        const taken = movedOut(moved).map(({ k, by }) => `${askName(k)} (${fmt(Math.abs(by))} ${by < 0 ? 'less' : 'more'} on it)`);   // a line taken as the payslip's, still out
        const earlier = Object.entries(late).map(([id, n]) => { const [day, k] = id.split('/'); return `${askName(k)} from the ${+day.slice(8)} ${MONTH_NAMES[+day.slice(5, 7) - 1]} payslip (${k === 'hpp' ? fmt(n / 100) : time(Math.abs(n))} on this one)`; });
        return listWords([...(rate ? [`${askName('rate')} (it shows ${fmt(rate)})`] : []), ...[...HM_PAIRS.map(p => p.cat), 'hpp'].filter(k => k in slip).map(k => askName(k) + (k === 'hpp' ? '' : ` (it shows ${time(slip[k])})`)), ...taken, ...earlier]) || 'nothing';
    }
    if (u.kind === 'match') { const m = readMatch(x); return listWords(Object.keys(MATCHED).filter(k => k in m).map(k => `${MATCHED[k]} at ${fmt(m[k])}`)) || 'nothing'; }
    if (x === null) return 'blank';
    const n = +x;
    if (u.id === 'otherAdj' && !n) return 'none';
    return fmt(n);
}

/**
 * The question for a plan that cannot be written without the member. Confirm keeps what is on THIS screen; Cancel
 * takes the other tab's. Plain text (the dialog sets it as textContent).
 * @param {PeriodSavePlan} plan  a `conflict`, `cleared` or `unreadable` plan
 * @returns {{ title: string, message: string, confirmLabel: string, cancelLabel: string }}
 */
export function periodSaveQuestion(plan) {
    if (plan.kind === 'cleared') return {
        title: 'Cleared in another tab',
        message: 'This payslip’s entries were cleared in another tab after this one opened it. '
            + 'Keep what is on this screen, or leave the payslip cleared?',
        confirmLabel: 'Keep this screen’s', cancelLabel: 'Leave it cleared',
    };
    if (plan.kind === 'unreadable') return {
        title: 'Changed in another tab',
        message: 'This payslip’s saved entries were changed in another tab, and this tab cannot read them. '
            + 'Replace them with what is on this screen?',
        confirmLabel: 'Replace them', cancelLabel: 'Not now',
    };
    if (plan.kind !== 'conflict') throw new Error('periodSaveQuestion: nothing to ask about a plain write');
    const say = (/** @type {PeriodConflict} */ c) =>
        `${c.unit.label}: ${unitValueText(c.unit, c.theirs)} in the other tab, ${unitValueText(c.unit, c.mine)} on this screen`;
    const lead = plan.conflicts.length === 1
        ? 'Another tab saved a different entry on this payslip after this one opened it. '
        : 'Another tab saved different entries on this payslip after this one opened it. ';
    return {
        title: 'Changed in another tab',
        message: lead + plan.conflicts.map(say).join('; ') + '. Which do you want to keep? '
            + 'Anything else either tab changed is kept.',
        confirmLabel: 'Keep this screen’s', cancelLabel: 'Keep the other tab’s',
    };
}

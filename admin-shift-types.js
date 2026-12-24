// @ts-check
/**
 * admin-shift-types.js — the shift-type table the Change-a-Shift surface is built from.
 *
 * ── WHY IT IS ITS OWN MODULE ──
 * The week editor, the Saved Changes list, the save receipt and admin-app.js's bulk bar all read `TYPES` and
 * `PILL_TYPES`. Kept in admin-overrides.js, each would import the coordinator back: a cycle, which
 * `import-graph.test.mjs` refuses. So: pure data, no DOM, and one import, a leaf.
 *
 * **`PILL_TYPES` is the ONE declaration of which pills exist and in what order.** Both pill rows (each day of the
 * week grid, and the bulk bar) are generated from it, and neither may restate the list.
 */

import { OTHER_FLAVOURS, parseOtherValue } from './override-utils.js';

/** @type {Record<string, any>} */
export const TYPES = {
    spare_shift:  { label: 'Spare day',        pill: 'Spare',    fixed: true,  fixedValue: 'SPARE' },
    shift:        { label: 'Shift',            pill: 'Shift',    fixed: false },
    rdw:          { label: 'Rest Day Working', pill: 'RDW',      fixed: false },
    annual_leave: { label: 'Annual Leave',     pill: 'AL',       fixed: true,  fixedValue: 'AL' },
    correction:   { label: 'Set as Rest Day',  pill: 'Rest Day', fixed: true,  fixedValue: 'RD' },
    sick:         { label: 'Absent',           pill: 'Absent',   fixed: true,  fixedValue: 'SICK' },
    // The Other family (`OTHER_FLAVOURS`; OTHER_DAYS.md). NOT fixed, as the time inputs show, but blank times are
    // VALID: pay then uses the base shift on a rostered day, 8h RDW on a rest day. Value composed at save: FLAVOUR["
    // RDW"][" HH:MM-HH:MM"].
    // `timesOptional` is read by the pill handler (no focus on the time box, whose keyboard would cover the flavour
    // chips); the collector, validateShiftRules and the prefill branch on type === 'other'.
    other:        { label: 'Other',            pill: 'Other',    fixed: false, timesOptional: true },
    // No rows for `allocated`, `overtime` or `swap`: no record is of those types. The names live on only as a
    // historic `replacedType` (LEGACY_OVERRIDE_TYPES, override-utils.js).
};

/** The type pills, in order: AL · Shift · RDW · Absent · Rest Day · Other. Do not reorder; it matches admin.html.
 *  Spare is in the Other submenu, not here: a rarely used standby placeholder. It stays its OWN type
 *  (`spare_shift`/'SPARE'): picking it there writes a spare_shift, not an 'other' day. */
export const PILL_TYPES = ['annual_leave', 'shift', 'rdw', 'sick', 'correction', 'other'];

/**
 * A type pill's ACCESSIBLE NAME: what it shows, then what that stands for where the two differ ("RDW, Rest Day
 * Working"), or the full label alone where it already contains what is shown ("Set as Rest Day"). The visible labels
 * stay short, AL above all (.claude/rules/admin.md), so the expansion lives in the name, and a voice user still
 * reaches the pill by what they see (WCAG 2.5.3).
 * @param {string} type @returns {string}
 */
export function pillName(type) {
    const t = TYPES[type];
    if (!t) return type;
    if (t.pill === t.label) return t.pill;
    return new RegExp(`(^|\\s)${t.pill}(\\s|$)`, 'i').test(t.label) ? t.label : `${t.pill}, ${t.label}`;
}

/**
 * One type pill as BOTH pill rows draw it, so they cannot say different things. Named by `pillName` where that
 * differs from what it shows; a day that cannot take a type renames that pill with the reason (admin-day-pills.js).
 * @param {string} type one of PILL_TYPES @returns {string} HTML
 */
export function typePillHtml(type) {
    const shown = TYPES[type]?.pill ?? type, name = pillName(type);
    return `<button class="type-pill-btn pill-${type}" data-type="${type}" aria-pressed="false"${name === shown ? '' : ` aria-label="${name}"`}>${shown}</button>`;
}

// Types a Sunday RD-correction during an AL/absence booking must never overwrite, and that end a run of leave
// (admin-period-dates.js): the WORKED days (`shift`, `rdw`) and a Spare turn, which despite the name is NOT worked
// but is a standby the member was rostered for. No record is of the three retired types (owner decision): do not add
// them back as a defence.
export const WORKED_OVERRIDE_TYPES = new Set(['rdw', 'shift', 'spare_shift']);


/**
 * What a Saved Changes row PRINTS for an override's raw value, or `''` when it would only repeat the badge.
 *
 * A `fixed` type's value is DERIVED from the type: "Annual Leave AL", or **"Absent SICK"**, and `SICK` is a word this
 * app does not put in front of staff. The value is kept wherever it CARRIES something: a shift's times, an Other
 * day's flavour. The test is the `fixed` flag, not a list of types to hide, so a later type is handled by its own
 * declaration.
 *
 * It fails toward SHOWING: an unknown type, or a value that disagrees with its fixed one, is printed, being exactly
 * the row an admin needs to see.
 *
 * AN OTHER DAY PRINTS ITS WORD, NEVER ITS CODE ("Training", not "TRG RDW 09:00-17:00"): the word from
 * `OTHER_FLAVOURS`, then RDW, then the times. A value the grammar cannot read is printed as stored.
 * @param {string} type  the override's type
 * @param {string} value the stored value
 * @returns {string} `''` to print nothing
 */
export function rowValueText(type, value) {
    const meta = TYPES[type];
    if (meta && meta.fixed && meta.fixedValue === value) return '';
    const other = type === 'other' ? parseOtherValue(value) : null;
    if (other) return [OTHER_FLAVOURS[other.flavour].full, other.rdw ? 'RDW' : '', other.time ?? ''].filter(Boolean).join(' ');
    return value ?? '';
}

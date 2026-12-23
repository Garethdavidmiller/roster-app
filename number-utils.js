// @ts-check
/**
 * number-utils.js — reading a number someone TYPED: the iOS keyboard's smart minus and quotes, a pound sign, and
 * thousands or decimal commas. Pure, no imports.
 */

/**
 * Parse a numeric field, normalising the smart hyphens/minus signs and curly quotes iOS keyboards insert
 * (parseFloat would silently give NaN). 0 for empty or unparseable. Single source for paycalc-app.js numVal()
 * and the HPP rate (which must agree with calculate()'s).
 * @param {string|null|undefined} v - Raw field value.
 * @returns {number}
 */
export function parseSmartFloat(v) {
    if (!v) return 0;
    const s = _cleanNumericString(v);
    return _WHOLE_NUMBER.test(s) ? parseFloat(s) || 0 : 0;
}

/**
 * A figure READ WHOLE, or not at all: parseFloat stops at the first character it cannot use, so "12abc" would read as
 * £12 and "1e6" as £1,000,000 while the box shows the text. After the cleaning below (which removes £, spaces,
 * thousands commas and the quotes), the whole string must be a plain signed decimal; anything else is unreadable
 * (0 here, null from `parseSmartFloatOrNull`).
 */
const _WHOLE_NUMBER = /^[-+]?(\d+\.?\d*|\.\d+)$/;

/**
 * Can a money box's text be READ at all? Blank, a figure `parseSmartFloat` reads whole, and the shapes one passes
 * through as it is typed ("-", ".", "12.", and "1,234,5" on its way to 1,234,567) — so nothing flashes a warning on
 * the way to a figure. PURE. The money boxes' twin of the hours boxes' `hoursTextReads` (paycalc-inputs.js): a box
 * that is not read says so under it. A box the member has LEFT is held to `moneyTextComplete` instead.
 * @param {string|null|undefined} v @returns {boolean}
 */
export function moneyTextReads(v) {
    const s = _cleanNumericString(v ?? '');
    return /^[-+]?\d*\.?\d*$/.test(s) || _GROUPS_ON_THE_WAY.test(s.replace(/ /g, ','));
}

/**
 * Thousands commas still being typed: whole groups of three, then a comma with up to two digits of the next group.
 * Only while typing — "1,234,56" left in a box is no figure (`moneyTextComplete`). */
const _GROUPS_ON_THE_WAY = /^[-+]?\d{1,3}(,\d{3})*,\d{0,2}$/;

/**
 * Is a money box's text a FINISHED figure — blank (the member cleared it on purpose), or a figure read whole? What a
 * box is held to once it is LEFT: ".", "-" or "1,234,5" are shapes on the
 * way to a figure while the box is being typed in, and no figure at all once the member has moved on. PURE.
 * @param {string|null|undefined} v @returns {boolean}
 */
export function moneyTextComplete(v) {
    return String(v ?? '').trim() === '' || parseSmartFloatOrNull(v) != null;
}

/**
 * Numeric cleaning: smart hyphens → '-', quotes dropped (a keyboard's stray ’ after a figure); a £ at an end, thousands commas and thousands spaces stripped —
 * parseFloat stops at the first comma or space ("3 105.40" would read as £3). What is not ONE figure keeps the mark that says so, and nothing reads it. `\s` covers pasted
 * no-break/thin spaces. @param {string|null|undefined} v
 */
function _cleanNumericString(v) {
    const raw = String(v)
        .replace(/[‐-―−−]/g, '-')
        .replace(/[‘’'"“”]/g, '')
        .trim()
        .replace(/^([-+]?\s*)£|£$/, '$1')      // ONE pound sign, at an end: "£151 £86.00" is two amounts, and read as £15,186
        .replace(/^([-+]?)\s+/, '$1')
        .replace(/\s+/g, ' ').trim();
    // A space is read only where it GROUPS like thousands ("3 105.40"); "151 86.00" is no one figure. One beside a point,
    // a comma or a sign says nothing and goes.
    const spaced = raw.replace(/ (?=[.,])|(?<=[.,]) /g, '');
    if (spaced.includes(' ') && !/^[-+]?\d{1,3}( \d{3})+([.,]\d*)?$/.test(spaced)) return spaced;
    const s = spaced.replace(/ /g, '');
    // ONE comma with digits after it is a thousands separator only where it sits like one ("1,234");
    // anything else is a DECIMAL comma ("21758,94", ",5", "1.234,56"). Either sign may lead it ("+151,86").
    const one = /^([-+]?)([\d.]*),(\d+)$/.exec(s);
    if (one && !(one[3].length === 3 && /^[1-9]\d{0,2}$/.test(one[2]))) {
        // Its points are thousands points only where they GROUP ("1.234,56"): "151.86,00" read as £15,186.
        if (one[2].includes('.') && !/^\d{1,3}(\.\d{3})+$/.test(one[2])) return s;
        return `${one[1]}${one[2].replace(/\./g, '')}.${one[3]}`;
    }
    // More than one comma is read only where they GROUP like thousands — "1,234,567.89". Anything else keeps its
    // commas, so nothing reads it: "12,34,56" read as 123456 when every comma was simply dropped (the same review).
    if (s.includes(',') && !/^[-+]?\d{1,3}(,\d{3})+(\.\d*)?$/.test(s)) return s;
    return s.replace(/,/g, '');
}

/**
 * parseSmartFloat that returns null, not 0, for empty or unparseable input: a mid-edit "." read as £0 in a
 * Year to Date field would flip computeTax into cumulative mode and collapse Income Tax to £0.00. Signed
 * money fields treat null as "not provided".
 * @param {string|null|undefined} v - Raw field value.
 * @returns {number|null}
 */
export function parseSmartFloatOrNull(v) {
    if (v === null || v === undefined || String(v).trim() === '') return null;
    const s = _cleanNumericString(v);
    return _WHOLE_NUMBER.test(s) ? parseFloat(s) : null;
}

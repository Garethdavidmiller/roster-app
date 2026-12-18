// @ts-check
/**
 * number-utils.js — reading a number someone TYPED: the iOS keyboard's smart minus and quotes, a pound sign, and
 * thousands or decimal commas. Pure, no imports. Moved out of roster-data.js with its importers (an outside audit of
 * v29.65, 17 Dec 2026), as html-utils.js was.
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
    return parseFloat(_cleanNumericString(v)) || 0;
}

/**
 * Numeric cleaning: smart hyphens → '-', quotes normalised; £, thousands commas and EVERY space stripped —
 * parseFloat stops at the first comma or space ("3 105.40" would read as £3). `\s` covers pasted
 * no-break/thin spaces. @param {string|null|undefined} v
 */
function _cleanNumericString(v) {
    const s = String(v)
        .replace(/[‐-―−−]/g, '-')
        .replace(/[‘’]/g, "'")
        .replace(/£/g, '')
        .replace(/\s+/g, '');
    // ONE comma with digits after it is a thousands separator only where it sits like one ("1,234",
    // "21,758"); anything else is a DECIMAL comma ("21758,94", ",5"), and dots before it are thousands
    // separators ("1.234,56").
    const one = /^(-?)([\d.]*),(\d+)$/.exec(s);
    if (one && !(one[3].length === 3 && /^[1-9]\d{0,2}$/.test(one[2]))) {
        return `${one[1]}${one[2].replace(/\./g, '')}.${one[3]}`;
    }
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
    const n = parseFloat(_cleanNumericString(v));
    return Number.isFinite(n) ? n : null;
}

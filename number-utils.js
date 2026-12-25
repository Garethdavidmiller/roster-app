// @ts-check
/**
 * number-utils.js — reading a number someone TYPED: the iOS keyboard's smart minus and quotes, a pound sign, and
 * thousands or decimal commas. Pure, no imports.
 */

/**
 * A typed figure as a number; 0 for empty or unparseable. The one reader behind `numVal` (paycalc-inputs.js)
 * and every money box's store and price,
 * which must agree with calculate()'s.
 * @param {string|null|undefined} v
 * @returns {number}
 */
export function parseSmartFloat(v) {
    if (!v) return 0;
    const s = _cleanNumericString(v);
    return _WHOLE_NUMBER.test(s) ? parseFloat(s) || 0 : 0;
}

/**
 * A figure is READ WHOLE, or not at all: parseFloat stops at the first character it cannot use, so "12abc" would read
 * as £12 and "1e6" as £1,000,000 while the box shows the text. After cleaning, the whole string must be a plain signed
 * decimal; anything else is unreadable (0 here, null from `parseSmartFloatOrNull`).
 */
const _WHOLE_NUMBER = /^[-+]?(\d+\.?\d*|\.\d+)$/;

/**
 * Can a money box's text be READ at all? Blank, a whole figure, or a shape one passes through as it is typed ("-", ".",
 * "12.", "1,234,5"), so nothing flashes a warning on the way. PURE. The twin of the hours boxes' `hoursTextReads`
 * (paycalc-inputs.js). A box the member has LEFT is held to `moneyTextComplete` instead.
 * @param {string|null|undefined} v @returns {boolean}
 */
export function moneyTextReads(v) {
    const s = _cleanNumericString(v ?? '');
    return /^[-+]?\d*\.?\d*$/.test(s) || _GROUPS_ON_THE_WAY.test(s.replace(/ /g, ','));
}

/** Thousands commas still being typed: whole groups of three, then a comma with up to two digits of the next group. */
const _GROUPS_ON_THE_WAY = /^[-+]?\d{1,3}(,\d{3})*,\d{0,2}$/;

/**
 * Is a money box's text a FINISHED amount: blank (cleared on purpose), or read whole? What a box is held to once LEFT:
 * ".", "-", "1,234,56" or "-151.86" is no amount once the member has moved on. The adjustment, the one signed box, moves
 * its minus to the ± button as it is typed. PURE.
 * @param {string|null|undefined} v @returns {boolean}
 */
export function moneyTextComplete(v) {
    return String(v ?? '').trim() === '' || parseAmountOrNull(v) != null;
}

/**
 * Clean typed text: every dash a keyboard or a paste gives for a minus → '-' (smart dashes, the maths minus, the soft
 * hyphen a PDF can copy out, the small and full-width forms), stray curly quotes dropped, and a £ at an end, thousands
 * commas and thousands spaces stripped (parseFloat stops at the first: "3 105.40" would read as £3). What is not ONE
 * figure keeps the mark that says so, so nothing reads it. `\s` covers pasted no-break and thin spaces.
 * @param {string|null|undefined} v
 */
function _cleanNumericString(v) {
    const raw = String(v)
        .replace(/[\u00AD\u2010-\u2015\u2212\uFE63\uFF0D]/g, '-')
        .replace(/[‘’'"“”]/g, '')
        .trim()
        .replace(/^([-+]?\s*)£|£$/, '$1')      // ONE pound sign, at an end: "£151 £86.00" is two amounts, not £15,186
        .replace(/^([-+]?)\s+/, '$1')
        .replace(/\s+/g, ' ').trim();
    // A space is read only where it GROUPS like thousands ("3 105.40"); "151 86.00" is no one figure. One beside a
    // point or a comma says nothing and goes.
    const spaced = raw.replace(/ (?=[.,])|(?<=[.,]) /g, '');
    if (spaced.includes(' ') && !/^[-+]?\d{1,3}( \d{3})+([.,]\d*)?$/.test(spaced)) return spaced;
    const s = spaced.replace(/ /g, '');
    // ONE comma is a thousands separator only where it sits like one ("1,234"); anything else is a DECIMAL comma
    // ("21758,94", ",5", "1.234,56").
    const one = /^([-+]?)([\d.]*),(\d+)$/.exec(s);
    if (one && !(one[3].length === 3 && /^[1-9]\d{0,2}$/.test(one[2]))) {
        // Its points are thousands points only where they GROUP: "151.86,00" is not £15,186.
        if (one[2].includes('.') && !/^\d{1,3}(\.\d{3})+$/.test(one[2])) return s;
        return `${one[1]}${one[2].replace(/\./g, '')}.${one[3]}`;
    }
    // More than one comma is read only where they GROUP ("1,234,567.89"). Otherwise they stay, so "12,34,56" is unread.
    if (s.includes(',') && !/^[-+]?\d{1,3}(,\d{3})+(\.\d*)?$/.test(s)) return s;
    return s.replace(/,/g, '');
}

/**
 * parseSmartFloat with null, not 0, for empty or unparseable input: a mid-edit "." read as £0 in a Year to Date field
 * would flip computeTax into cumulative mode and collapse Income Tax to £0.00. Signed money fields treat null as "not
 * provided".
 * @param {string|null|undefined} v
 * @returns {number|null}
 */
export function parseSmartFloatOrNull(v) {
    if (v === null || v === undefined || String(v).trim() === '') return null;
    const s = _cleanNumericString(v);
    return _WHOLE_NUMBER.test(s) ? parseFloat(s) : null;
}

/**
 * What a box that takes an AMOUNT holds: null for a negative, as for text that is no figure. A deduction copied with its
 * minus ("-151.86") read as £0 is a payslip priced with no pension, and nothing saying so.
 * @param {string|null|undefined} v @returns {number|null}
 */
export function parseAmountOrNull(v) {
    const n = parseSmartFloatOrNull(v);
    return n == null || n < 0 ? null : n + 0;   // + 0: "-0" is 0, never "-0.00"
}

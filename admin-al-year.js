// @ts-check
// admin-al-year.js — WHICH YEAR the Annual Leave figures on admin.html describe.
//
// An entitlement is per year, and the Admin page implies a year in four places at once. This module owns the
// PRECEDENCE between them and nothing else: no DOM, no Firebase, no imports. A wrong year writes nothing wrong (the
// save reads the dates picked), but a manager refuses a leave request from the number on screen.
//
// Two rungs are easy to "tidy" and must not be:
// · A PICKED START DATE outranks the displayed month: it says what is being booked, while the month is only where the
//   reader is looking.
// · The picker's view outranks the Change a Shift week only once it has CROSSED a year, which is why `pickerViewYear`
//   is null until then. Passed unconditionally it would win on page load, over a manager who arrived from a week they
//   were editing.

/**
 * Decide which calendar year the AL figures should be computed for.
 *
 * @param {object} inputs
 * @param {string|null|undefined} inputs.pickedFrom the AL range's start, `YYYY-MM-DD`, or empty/null
 * @param {number|null|undefined} inputs.pickerViewYear the year the picker displays, null until it crosses a year
 * @param {string|null|undefined} inputs.shiftDate the date open on Change a Shift, `YYYY-MM-DD`, or empty/null
 * @param {Date} inputs.today
 * @returns {string} A four-character year, e.g. `'2027'`.
 */
export function alFigureYear({ pickedFrom, pickerViewYear, shiftDate, today }) {
    if (pickedFrom) return String(pickedFrom).substring(0, 4);
    // Null means "the picker has not moved", so test for null, not falsiness.
    if (pickerViewYear != null) return String(pickerViewYear);
    if (shiftDate) return String(shiftDate).substring(0, 4);
    return String(today.getFullYear());
}

'use strict';

/**
 * functions/roster-sheet-grade.js — is this the roster for the grade chosen on the upload form? Tests:
 * index-endpoints.test.mjs. Contract: `.claude/rules/roster-import.md`.
 *
 * WHOSE NAMES THE FILE PRINTS says which roster it is. Sent on with the wrong grade chosen, the AI is given names that
 * are not on it and told to match the closest, so a loose match would put one person's week on another (owner, 25 Dec
 * 2026: refuse it at once). Six real sheets, two of each grade: each printed at least 24 in 25 of its own grade's
 * names, and none of another's.
 *
 * NEVER GUESS: only a file printing MOST of another grade's names, and fewer than a quarter of the chosen one's, is
 * refused. It judges the pages that WERE read, so a picture page among them hides nothing; a file with no text at all
 * (a scanned sheet) says nothing, and is read as before.
 */

const { printsSurname } = require('./roster-geometry');

/** The roster types, in the words of the upload form's own list (operations.html).
 *  @type {Readonly<Record<string, string>>} */
const ROSTER_GRADES = Object.freeze({ cea: 'CEA / Bilingual', ces: 'CES', dispatcher: 'Dispatchers' });

/**
 * @param {{ letters?: string }|null|undefined} geometry
 * @param {Record<string, any>} staff  each grade's names (roster-members.json)
 * @param {string} chosen  the X-Roster-Type the handler has validated
 * @returns {string|null} the admin's sentence, or null to go on
 */
function wrongGradeMessage(geometry, staff, chosen) {
    if (!geometry || !geometry.letters) return null;
    const share = (/** @type {string} */ grade) => {
        const names = Array.isArray(staff[grade]) ? staff[grade] : [];
        return names.length ? names.filter(name => printsSurname(name, geometry)).length / names.length : 0;
    };
    const other = Object.keys(ROSTER_GRADES).find(grade => grade !== chosen && share(grade) > 1 / 2);
    if (!other || share(chosen) >= 1 / 4) return null;
    return `This looks like the roster for ${ROSTER_GRADES[other]}, but you chose ${ROSTER_GRADES[chosen]}. `
        + `Change the roster type to ${ROSTER_GRADES[other]}, then select Read roster.`;
}

module.exports = { ROSTER_GRADES, wrongGradeMessage };

'use strict';

/**
 * functions/roster-sunday-repair.js — the Sunday-anchored day-shift repair (layer 1 of the drift defence), and what
 * happens to a Sunday it could not repair.
 *
 * **`.claude/rules/roster-import.md` IS THE CONTRACT FOR THIS PIPELINE — read it before changing anything here.**
 *
 * ── THREE RULES ──
 * 1. **The empty trailing slot is the blank-Saturday QUESTION.** A row that skipped its blank Sunday ends with nothing
 *    in the Saturday slot, which `buildSafeEntries` turns into the "no Saturday cell was read" question. Only that is
 *    the empty slot: a Saturday reading `RD` is a printed rest code, so its row is disputed rather than shifted.
 * 2. **The partial branch must not overwrite the Sunday claim**: setting Sunday to `RD` would erase the one value the
 *    geometry witness (applied later) could refuse, and a refusal is what unticks the member's whole row. So the claim
 *    stays and the member is returned as DISPUTED; `settleDisputedSundays` runs after the witness.
 * 3. **Only the ROW READ's own Sunday is a Case A claim.** The column cross-check runs first, and where the column scan
 *    misread an empty Sunday as a shift it left a question naming both readings — which, taken for a claim, would move
 *    a correctly read week a day right. The question's pick says what the row read gave, and only that is asked.
 */

const { blankCellMeaning, isPhysicallyBlank, isLoneDash, isNotAvailable, isNotAvailableSunday } = require('./cell-day-rules');
const { reviewLabel } = require('./roster-parse-helpers');

/** The value `buildSafeEntries` writes for a Saturday the model reported empty. */
const BLANK_SATURDAY = blankCellMeaning(6, 'Saturday');

/** The Sunday scan saw NOTHING in the cell — the only reading the PDF grid can contradict (`isPhysicallyBlank`). */
const scanSawEmpty = (/** @type {unknown} */ raw) => isPhysicallyBlank(raw);

/** The Sunday scan saw a printed rest code. OFF is the one the CES and bilingual sheets PRINT; left out, a slid CES or
 * bilingual week is not realigned here. */
const scanSawRestCode = (/** @type {unknown} */ raw) => {
    const s = String(raw).trim().toUpperCase();
    return s === 'RD' || isLoneDash(s) || s === 'OFF' || isNotAvailable(s) || isNotAvailableSunday(s);
};

/**
 * Apply Sunday scan corrections to safe entries (modifies in place). In `sundayScan` the AI commits to what it sees in
 * ONLY the Sunday column. It catches:
 *   Case A — DAY-SHIFT: the AI skips the blank Sunday cell, so the whole row lands one day LEFT and the Saturday slot
 *   is left empty. A one-day RIGHT-shift deterministically undoes exactly that; with Saturday occupied it cannot.
 *   Case B — worked Sunday with RDW stripped — sundayScan="RDW HH:MM" but parsed has plain time.
 * @param {import('./roster-parse-helpers').SafeEntry[]} safeEntries - modified in place
 * @param {Record<string, any>|null|undefined} sundayScan - { memberName: scanValue } from AI output, UNVALIDATED
 * @param {boolean}  hasSundayColumn
 * @param {string[]} dates          - 7 ISO dates; dates[0] is Sunday, dates[6] Saturday
 * @param {Record<string, any>} [choices] - the column cross-check's picks, keyed "memberName|date" (modified in place)
 * @returns {string[]} members whose Sunday claim the scan disputes and nothing could repair
 */
function applySundayScanCorrections(safeEntries, sundayScan, hasSundayColumn, dates, choices) {
    /** @type {string[]} */
    const disputed = [];
    if (!sundayScan || typeof sundayScan !== 'object') return disputed;
    if (!hasSundayColumn) return disputed;
    if (dates.length < 7) return disputed;   // a full Sun→Sat week is required for the shift repair

    const sunDate     = dates[0];
    const satDate     = dates[6];
    const isPlainTime = (/** @type {string} */ v) => /^\d{2}:\d{2}-\d{2}:\d{2}$/.test(v);

    for (const entry of safeEntries) {
        const scanRaw = sundayScan[entry.memberName];
        if (scanRaw === undefined || scanRaw === null) continue;

        const scanStr  = String(scanRaw).trim().toUpperCase();
        const sunShift = entry.shifts[sunDate];
        const sunRead  = String(sunShift).startsWith('UNKNOWN|') ? 'a cell it could not read' : `"${sunShift}"`;   // the log quotes no unread cell: it can be an absence's reason
        const rowSun   = rowReadOf(entry, sunDate, choices);   // header, rule 3

        // Case A: the scan says blank, but the AI put SOMETHING there. OFF is a rest day, not a claim: without it a
        // correct OFF week is right-shifted a day.
        const isBlank = scanSawEmpty(scanStr) || scanSawRestCode(scanStr);
        if (isBlank && rowSun !== 'RD' && rowSun !== 'OFF') {
            const sat = entry.shifts[satDate];
            // ONLY `BLANK_SATURDAY` IS THE EMPTY SLOT (rule 1). With a printed RD counted as empty, a correctly read
            // week whose Sunday the scan mistook for blank would be right-shifted a day with nothing to say so.
            if (sat === BLANK_SATURDAY) {
                // Each day takes the value the AI misplaced one slot earlier; the old (empty) Saturday slot falls off.
                for (let i = 6; i >= 1; i--) entry.shifts[dates[i]] = entry.shifts[dates[i - 1]];
                entry.shifts[sunDate] = 'RD';
                if (choices) shiftChoices(choices, entry.memberName, dates);
                console.warn(`[parseRosterPDF] ${entry.memberName}: sundayScan="${scanRaw}" (blank) but parsed Sunday=${sunRead} and Saturday empty — day-shift detected, RIGHT-shifted the week to realign`);
            } else {
                // Saturday is occupied: leave the claim for the witness (rule 2).
                disputed.push(entry.memberName);
                console.warn(`[parseRosterPDF] ${entry.memberName}: sundayScan="${scanRaw}" (blank) but parsed Sunday=${sunRead} with a non-empty Saturday — left for the PDF grid to settle; a wider shift may remain, CHECK THE REVIEW TABLE`);
            }
            continue;
        }

        // Case B.
        if (scanStr.includes('RDW') && isPlainTime(sunShift)) {
            console.warn(`[parseRosterPDF] ${entry.memberName}: sundayScan says RDW but parsed Sunday="${sunShift}" (plain time) — adding RDW prefix`);
            entry.shifts[sunDate] = `RDW|${sunShift}`;
        }
    }
    return disputed;
}

/**
 * The value the ROW READ gave this member for `date`. Where the column cross-check left a question, its pick keeps both
 * readings as values, the row read first (`applyColumnScanCrossCheck`).
 * @param {{ memberName: string, shifts: Record<string, any> }} entry
 * @param {string} date
 * @param {Record<string, any>} [choices]
 * @returns {any}
 */
function rowReadOf(entry, date, choices) {
    const v = entry.shifts[date];
    const pick = choices ? choices[`${entry.memberName}|${date}`] : undefined;
    return Array.isArray(pick) && typeof v === 'string' && v.startsWith('UNKNOWN|') ? pick[0] : v;
}

/**
 * Move a right-shifted row's picks with its cells (modifies in place). Left behind, a pick would sit on a Sunday that
 * is now RD, and the moved cell, still a question, would offer nothing to choose.
 * @param {Record<string, any>} choices
 * @param {string} memberName
 * @param {string[]} dates  7 ISO dates, Sunday first
 */
function shiftChoices(choices, memberName, dates) {
    const key = (/** @type {string} */ d) => `${memberName}|${d}`;
    for (let i = 6; i >= 1; i--) {
        const moved = choices[key(dates[i - 1])];
        if (moved !== undefined) choices[key(dates[i])] = moved;
        else delete choices[key(dates[i])];
    }
    delete choices[key(dates[0])];
}

/**
 * After the geometry witness: a disputed Sunday goes to review (modifies in place), unless the witness already refused
 * it, or the grid shows its cell OCCUPIED and the scan called it literally EMPTY: then the row read stands, because the
 * physical fact beats a second reading by the same model. A printed rest code or a dash is ink in that cell, so there
 * the grid's "occupied" AGREES with the scan and is no evidence for the worked shift.
 * @param {import('./roster-parse-helpers').SafeEntry[]} safeEntries
 * @param {string[]} disputed   from applySundayScanCorrections
 * @param {{ ran?: boolean, unmatched?: string[] }|null|undefined} geoStats  from applyGeometryWitness
 * @param {string[]} dates
 * @param {Record<string, any>|null|undefined} sundayScan  the model's Sunday scan; without it no row read stands
 */
function settleDisputedSundays(safeEntries, disputed, geoStats, dates, sundayScan) {
    if (!Array.isArray(disputed) || !disputed.length) return;
    const unmatched = new Set((geoStats && geoStats.unmatched) || []);
    for (const entry of safeEntries) {
        if (!disputed.includes(entry.memberName)) continue;
        const v = entry.shifts[dates[0]];
        if (typeof v !== 'string' || v.startsWith('UNKNOWN|')) continue;   // the witness refused it
        const scan = sundayScan && typeof sundayScan === 'object' ? sundayScan[entry.memberName] : undefined;
        if (geoStats && geoStats.ran && !unmatched.has(entry.memberName)
            && scan !== undefined && scanSawEmpty(scan)) continue;   // the grid saw occupied what the scan called empty
        entry.shifts[dates[0]] = `UNKNOWN|${reviewLabel(v)} was read for Sunday, but a second look saw no shift there — check the PDF`;
        console.warn(`[parseRosterPDF] ${entry.memberName}: disputed Sunday "${v}" could not be checked against the PDF grid — sent to review`);
    }
}

module.exports = { applySundayScanCorrections, settleDisputedSundays };

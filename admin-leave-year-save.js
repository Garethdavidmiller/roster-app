// @ts-check
/**
 * admin-leave-year-save.js — the save behind the "which year's allowance" panel.
 *
 * Moves one January leave day between the previous year's allowance (`leaveYear` set) and its own (`leaveYear: null`,
 * the field absent). Nothing else about the day changes. The owner's decisions are in leave-year.js. The CAP on
 * moving back is the panel's to refuse (`leaveYearChoices.prevOpen`): it is a count across documents, which the rules
 * cannot take.
 *
 * ── THE SAME WRITE AS EVERY MANUAL SAVE ──
 * Delete-then-set onto the fixed id (override-id.js), `source: 'manual'` — the only source a member or manager may
 * write — carrying what the record already said: `replacedType`, so a swapped-in day still costs a day, and its
 * `note`.
 *
 * ── A STALE PAGE MAY NOT WRITE A DAY OFF BACK INTO EXISTENCE ──
 * The save is a fresh annual-leave record, so on a page loaded this morning it could resurrect cancelled leave, or
 * write leave over a new shift. So the check and the write are ONE transaction (`commitIfUnchanged`): the record
 * shown must still be there and unchanged, every record deleted must be the one this page loaded, and the fixed id
 * must hold nothing it has not. The fields carried over come from the server's copy, never the page's. A re-import on
 * another device that adds a record beside the one shown is not seen: last writer wins, as for every save.
 */

import { db, doc, serverTimestamp, writeWithClaimRetry, COLLECTIONS } from './firebase-client.js';
import { buildOverrideWrite, buildOverrideCacheRecord, nextReplacedType } from './override-utils.js';
import { manualOverrideId } from './override-id.js';
import { isValidLeaveYear, canChooseLeaveYear } from './leave-year.js';
import { idsReplacedBy, landWrite, commitIfUnchanged, LEAVE_YEAR_CHANGED_LINE } from './admin-override-store.js';
import { buildMemberDateMap, writeBlock, refusedLine } from './admin-overrides.js';
import { renderTable } from './admin-saved-changes.js';
import { syncWeekAfterOwnWrite } from './admin-own-write.js';
import { withSlowSaveNotice } from './slow-save.js';

/** A refusal of this save's own, worded: `saveFailureMessage` shows a `line` as it is, where a bare message would read
 *  "check your connection". @param {string} line */
const refusal = (line) => Object.assign(new Error(line), { line });

/**
 * Move one January leave day to `leaveYear`'s allowance (or back to its own, with null).
 * @param {{ memberName: string, date: string, leaveYear: number|null, changedBy: string }} opts
 * @returns {Promise<string[]>} the day, when the move cleared a change staged on it in Change a Shift
 *   (admin-own-write.js), for the panel to say; otherwise empty
 * @throws {Error} a refusal carrying its `line`, or a Firestore error; `saveFailureMessage` words every one
 */
export async function setLeaveYear({ memberName, date, leaveYear, changedBy }) {
    const blocked = await writeBlock([memberName]);
    if (blocked) throw blocked;
    if (!canChooseLeaveYear(date) || (leaveYear !== null && !isValidLeaveYear(date, leaveYear))) {
        throw refusal('That year can’t be chosen for this day, so nothing was saved.');
    }
    const shown = buildMemberDateMap(memberName).get(date);
    if (!shown || shown.type !== 'annual_leave') {
        throw refusal(LEAVE_YEAR_CHANGED_LINE);
    }

    const fixedId = manualOverrideId(memberName, date);
    const dropped = new Set(idsReplacedBy(memberName, date));
    // AND EVERY OTHER JANUARY LEAVE DAY OF THE YEAR. The cap is a count across them, so two editors moving DIFFERENT
    // days could each see the last day free and take the year over. Checked in the same transaction, the second save
    // is refused.
    const january = `${date.slice(0, 4)}-01-`;
    // EACH SIBLING'S FIXED ID TOO: a move of an IMPORTED day deletes the import and writes at the fixed id, and a
    // record gone is no difference to the check.
    const siblings = [...buildMemberDateMap(memberName).values()]
        .filter(o => o && o.type === 'annual_leave' && String(o.date).startsWith(january) && o.date !== date && o.id)
        .flatMap(o => [o.id, manualOverrideId(memberName, o.date)]);
    /** @type {any} */
    let fields = null;
    /** The day as THIS move leaves it: this editor's annual leave in the chosen year, whatever it replaced gone.
     *  @param {Map<string, any>} latest */
    const movedHere = (latest) => {
        const at = latest.get(fixedId);
        return !!at && at.memberName === memberName && at.date === date && at.type === 'annual_leave' && at.value === 'AL'
            && at.source === 'manual' && at.changedBy === changedBy && (at.leaveYear ?? null) === (leaveYear ?? null)
            && [...dropped].every(id => latest.get(id) === null);
    };
    const { done, latest } = await withSlowSaveNotice(writeWithClaimRetry(() => commitIfUnchanged(
        // Each still what this page loaded for it, or, where it loaded nothing, nothing.
        [shown, ...dropped, fixedId, ...siblings],
        (/** @type {import('./admin-override-store.js').DayWriter} */ tx, /** @type {Map<string, any>} */ latest) => {
            const now = latest.get(shown.id);   // the server's copy
            for (const id of dropped) tx.delete(doc(db, COLLECTIONS.overrides, id));
            fields = { memberName, date, type: 'annual_leave', value: 'AL', note: now.note ?? '', source: 'manual', changedBy,
                       replacedType: nextReplacedType(now, 'annual_leave'), leaveYear };
            tx.set(doc(db, COLLECTIONS.overrides, fixedId), buildOverrideWrite(fields, serverTimestamp()));
        },
        // A re-run after a lost answer reads THIS move, and must not call it a colleague's change (commitIfUnchanged). A
        // SIBLING that changed is named: "This day" would be untrue of the day pressed.
        { mustExist: [shown.id], line: dates => (dates.includes(date) ? LEAVE_YEAR_CHANGED_LINE : refusedLine(dates)), alreadyDone: movedHere })), { held: false });
    const saved = done ? latest.get(fixedId) : null;   // already there: the server's own copy
    const moved = saved ? buildOverrideCacheRecord(fixedId, saved, saved.createdAt) : buildOverrideCacheRecord(fixedId, fields, new Date());

    await landWrite([moved], dropped, renderTable);
    // The week follows the move: a change staged on this day is cleared, never saved over the moved leave
    // (admin-own-write.js).
    return syncWeekAfterOwnWrite([moved]);
}

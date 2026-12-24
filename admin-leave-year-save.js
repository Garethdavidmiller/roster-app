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

import { db, doc, serverTimestamp, auth, writeWithClaimRetry, COLLECTIONS } from './firebase-client.js';
import { sessionReady } from './session.js';
import { buildOverrideWrite, buildOverrideCacheRecord, nextReplacedType } from './override-utils.js';
import { manualOverrideId } from './override-id.js';
import { isValidLeaveYear, canChooseLeaveYear } from './leave-year.js';
import { whenOverridesReady, whenLoadSettled, hasOverrideAuthorityFor, idsReplacedBy, mutateCache,
         commitIfUnchanged, LEAVE_YEAR_CHANGED_LINE } from './admin-override-store.js';
import { buildMemberDateMap } from './admin-overrides.js';
import { renderTable } from './admin-saved-changes.js';
import { syncWeekAfterOwnWrite } from './admin-own-write.js';
import { withSlowSaveNotice } from './slow-save.js';

/**
 * This save's own refusals: `saveFailureMessage` shows a refusal's `line` as it is, where a bare message would read
 * "check your connection".
 */
const REFUSALS = {
    'auth/session-expired': "You’ve been signed out, so nothing was saved — please sign in again.",
    // The range card's cure (admin-range-booking.js `RETRY_LINE`), never a reload, which throws away what is staged
    // in the week grid.
    'cache/load-failed':    "This member’s saved changes couldn’t be loaded, so nothing was saved — open Saved Changes and select ↻ Try again.",
    'leave-year/invalid':   "That year can’t be chosen for this day, so nothing was saved.",
};
/** @param {keyof typeof REFUSALS} code @returns {Error} the code as its message, the words as its `line` */
const refusal = (code) => Object.assign(new Error(code), { line: REFUSALS[code] });

/**
 * Move one January leave day to `leaveYear`'s allowance (or back to its own, with null).
 * @param {{ memberName: string, date: string, leaveYear: number|null, changedBy: string }} opts
 * @returns {Promise<string[]>} the day, when the move cleared a change staged on it in Change a Shift
 *   (admin-own-write.js), for the panel to say; otherwise empty
 * @throws {Error} one of `REFUSALS`' codes, a stale-page refusal carrying `line`, or a Firestore error;
 *   `saveFailureMessage` words every one
 */
export async function setLeaveYear({ memberName, date, leaveYear, changedBy }) {
    await sessionReady;
    await whenOverridesReady();
    if (!hasOverrideAuthorityFor(memberName)) await whenLoadSettled().catch(() => {});
    if (!hasOverrideAuthorityFor(memberName)) throw refusal('cache/load-failed');
    if (!auth.currentUser) throw refusal('auth/session-expired');
    if (!canChooseLeaveYear(date) || (leaveYear !== null && !isValidLeaveYear(date, leaveYear))) {
        throw refusal('leave-year/invalid');
    }
    const shown = buildMemberDateMap(memberName).get(date);
    if (!shown || shown.type !== 'annual_leave') {
        throw Object.assign(new Error(LEAVE_YEAR_CHANGED_LINE), { line: LEAVE_YEAR_CHANGED_LINE });
    }

    const fixedId = manualOverrideId(memberName, date);
    const dropped = new Set(idsReplacedBy(memberName, date, shown.id));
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
        // A re-run after a lost answer reads THIS move, and must not call it a colleague's change
        // (commitIfUnchanged).
        { mustExist: [shown.id], line: LEAVE_YEAR_CHANGED_LINE, alreadyDone: movedHere })), { held: false });
    const saved = done ? latest.get(fixedId) : null;   // already there: the server's own copy
    const docs = [saved ? buildOverrideCacheRecord(fixedId, saved, saved.createdAt) : buildOverrideCacheRecord(fixedId, fields, new Date())];

    // As the other two writes (admin-overrides.js): any load in flight first, then a merge by id, so a snapshot newer
    // than the commit cannot leave the day in the cache twice.
    await whenLoadSettled().catch(() => {});
    const newIds = new Set(docs.map(d => d.id));
    mutateCache(rows => [...rows.filter(o => !dropped.has(o.id) && !newIds.has(o.id)), ...docs]);
    mutateCache(rows => [...rows].sort((a, b) => (b.date || '').localeCompare(a.date || '')));
    renderTable();
    // The week follows the move: a change staged on this day is cleared, never saved over the moved leave
    // (admin-own-write.js).
    return syncWeekAfterOwnWrite(docs);
}

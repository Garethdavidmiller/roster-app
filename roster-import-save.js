// @ts-check
/**
 * roster-import-save.js — what one Save of the weekly roster review writes, and the check it makes before it deletes
 * anything. Read first: `.claude/rules/roster-import.md` — the import's whole contract.
 *
 * ── WHY THE CHECK IS ABOUT WHAT THE IMPORT DELETES, AND NOTHING ELSE ──
 * Between the roster being read and the admin pressing Save, a manager can change one of the same days in Admin ("Two
 * editors on one day", KNOWN_LIMITATIONS.md). A manual record always outranks an import record
 * (`shouldReplaceOverride`), so a record the import ADDS can never hide a colleague's day. A record it DELETES can:
 * "Use new roster" over a manual change, a stale import cleared, a day's older copies swept up (`replaceId`,
 * `alsoDelete`). If a colleague rewrote that record after the read, the delete destroys their newer version.
 *
 * So every part of the Save that deletes is ONE transaction: it re-reads each record it deletes and refuses — writing
 * nothing, `IMPORT_CHANGED_CODE`, naming the days — unless each is still the record the review loaded
 * (`sameOverrideRecord`), or already gone, which harms nobody. A record the review never loaded is refused outright,
 * never deleted on trust.
 *
 * A part that only ADDS records stays a plain batch, held on the device when the signal drops and sent when it returns:
 * it cannot hide anybody's day, and offline-first is the older promise.
 *
 * ── NEW IDS ARE MINTED ONCE, OUTSIDE THE TRANSACTION ──
 * An import record takes a NEW random id (override-id.js says why). Firestore re-runs a transaction's function when a
 * record it read changes before the commit, and after a commit whose answer was lost, so ids minted INSIDE it would
 * write a second copy of every row.
 *
 * ── A PART THAT DELETES IS NEVER HELD OFFLINE ──
 * A transaction needs the server. If it fails without reaching it, whether its commit landed is unknown, so the error
 * is marked `partialCommit` even on the first part: the review closes, and reading the roster again shows what was
 * saved (operations-roster-upload.js).
 *
 * It starts only once THIS DEVICE'S own queued saves have reached the server: a Change a Shift saved offline here is
 * not there yet, so its record would be deleted as already gone, and the queued save would then put it back over the
 * import's. If they have not drained in time the part ends before its transaction starts. Nothing was sent, so that
 * error is NOT `partialCommit` on the first part, and the review stays open.
 *
 * ── ANOTHER UPLOAD OF THE SAME WEEK ──
 * There are two admins, and a second upload's records take ids of their own, which a transaction cannot look up. So the
 * card asks as Save is pressed (`refuseIfUploadedSince`), or every day would be saved twice. Two Saves within the
 * same few seconds still miss each other (KNOWN_LIMITATIONS.md).
 *
 * Pure of the DOM. Tests: operations-roster-upload.test.mjs (the save) and e2e/operations-roster.spec.js (a colleague's
 * edit, end to end).
 */

import { db, collection, doc, writeBatch, runTransaction, serverTimestamp, writeWithClaimRetry, whenOwnWritesSentFor, COLLECTIONS } from './firebase-client.js';
import { ROSTER_IMPORT, isRosterImport, buildOverrideWrite, nextLeaveYear, chunkByWrites, isRestShift, isContractedWorkOverride, contractEvidence } from './override-utils.js';
import { sameOverrideRecord } from './override-compare.js';
import { replacedTypeOnWrite, replacedTypeForSwap } from './al-swapped-days.js';
import { shiftValueToOverrideType, isZeroLengthRange } from './roster-cell-rules.js';
import { isRdwEncoded, stripRdw } from './roster-review-states.js';
import { formatWeekdayDate, parseISODate } from './date-format.js';
import { withSlowSaveNotice } from './slow-save.js';
import { NO_SERVER_CODES as NO_SERVER } from './claim-retry.js';

/** The code of a refusal because a day changed since the read. The error's `days` name them. */
export const IMPORT_CHANGED_CODE = 'roster-import/changed';


/** What the admin reads, after "Couldn't save — ", when this device's earlier saves have not reached the server. */
export const UNSENT_SAVES_DETAIL = 'this device has earlier changes it hasn’t sent yet. Check the connection, then save again.';

/**
 * @typedef {{memberName: string, date: string, value: string|null, baseShift: string, replaceId?: string|null,
 *   alsoDelete?: string[], deleteOnly?: boolean, swapped?: boolean, replacedFrom?: any}} RosterWrite
 */

/**
 * The `replacedType` an import record carries: what the day WAS, which decides whether leave on it costs a day and
 * whether an absence on it shows (`contractEvidence`). Two owner rules (owner decision) on top of what every writer
 * does (`replacedTypeOnWrite`):
 *
 *   1. THE LATER UPLOAD WINS. A record an EARLIER UPLOAD wrote is superseded by this one, so it is no evidence of what
 *      the day was: the base roster is. Carried, an earlier upload's rest day (`correction`) under this upload's leave
 *      on a base working day would make the leave free.
 *   2. LEAVE THE ROSTER PRINTS COUNTS ("that should be treated as annual leave"): on a base REST day, and over an
 *      earlier upload's record, annual leave records contracted work (`shift`), unasked: the sheet is the clerks'
 *      record that the day was leave.
 *
 * A HAND-MADE record that says what the day was — a swapped-in shift, a rest day set by hand, Rest Day Working, an
 * Other day or a Spare turn on a rest day — is still evidence, and carried, so leave written over it ("Use new roster")
 * costs what it always has: a day over the swapped-in shift, nothing over the others (owner decision: "leave whose
 * record carries correction/rdw evidence written by hand stays free"). A hand-made record that says nothing about the
 * contract (an absence with no chain) is no evidence, and rule 2 applies.
 *
 * `leaveYear` is not this: it is carried from the record replaced, whoever wrote it (`nextLeaveYear`).
 * @param {{ replacedFrom?: any, type: string, swapped?: boolean, baseShift: string }} w
 * @returns {string|null}
 */
export function importReplacedType({ replacedFrom, type, swapped = false, baseShift }) {
    const superseded = isRosterImport(replacedFrom);
    const evidence = superseded ? null : (replacedFrom ?? null);
    const handEvidence = !!evidence && isContractedWorkOverride(contractEvidence(evidence), baseShift) !== null;
    if (type === 'annual_leave' && !handEvidence && (isRestShift(baseShift) || superseded)) return replacedTypeForSwap(evidence, type);
    return replacedTypeOnWrite(evidence, type, swapped);
}

/**
 * The days some records are for, each once, in date order: what a refusal names.
 * @param {Array<{ memberName: string, date: string }>} records @returns {Array<{ memberName: string, date: string }>}
 */
function daysOf(records) {
    const byDay = new Map(records.map(({ memberName, date }) => [`${memberName}|${date}`, { memberName, date }]));
    return [...byDay.values()].sort((a, b) => a.date.localeCompare(b.date) || a.memberName.localeCompare(b.memberName));
}

/**
 * Refuse the Save, naming the days, where another upload has written any reviewed day since the review was read (header).
 * With no answer from the server it goes on: a Save that only adds is held on the device, as ever.
 * @param {{ has(key: string): boolean }} reviewed the review's rows, keyed `member|date`
 * @param {Map<string, any>} shown every record the review loaded, by id
 * @param {() => Promise<any[]>} readWeek the week's records as they are held now
 */
export async function refuseIfUploadedSince(reviewed, shown, readWeek) {
    const now = globalThis.navigator?.onLine === false ? [] : await readWeek().catch(() => []);
    const days = daysOf(now.filter(r => isRosterImport(r) && !shown.has(r.id) && reviewed.has(`${r.memberName}|${r.date}`)));
    if (days.length) throw Object.assign(new Error('the week was uploaded again after the read'), { code: IMPORT_CHANGED_CODE, days });
}

/**
 * One part's operations, built ONCE: the deletes, and each new record on an id minted here. A zero-length worked range
 * is refused before anything, its deletes included: the day keeps what it had rather than gaining a shift the maths
 * would read as 24 hours.
 * @param {RosterWrite[]} chunk @param {string} currentUser
 * @returns {{ deletes: Array<{ id: string, memberName: string, date: string }>, sets: Array<{ ref: any, data: any }> }}
 */
function planChunk(chunk, currentUser) {
    /** @type {Array<{ id: string, memberName: string, date: string }>} */ const deletes = [];
    /** @type {Array<{ ref: any, data: any }>} */ const sets = [];
    const stamp = serverTimestamp();
    for (const { memberName, date, value, baseShift, replaceId, deleteOnly, replacedFrom, swapped, alsoDelete } of chunk) {
        const drop = () => {
            if (replaceId) deletes.push({ id: replaceId, memberName, date });
            for (const id of alsoDelete ?? []) deletes.push({ id, memberName, date });
        };
        if (deleteOnly) { drop(); continue; }   // clear, write nothing
        if (typeof value === 'string' && isZeroLengthRange(value)) {
            // No name: the device may be shared, and its console is readable by whoever opens it next.
            console.warn(`[roster-upload] Refused a zero-length shift "${value}" on ${date} — not written`);
            continue;
        }
        const type = shiftValueToOverrideType(/** @type {string} */ (value), date);
        // Firestore stores the plain time; `type` carries the RDW-ness, honoured from the RDW| prefix.
        let savedValue = isRdwEncoded(value) ? stripRdw(value) : value;
        // A correction's canonical value is 'RD' (bilingual OFF, a Sunday AL/SICK…), or the rules refuse the whole
        // part.
        if (type === 'correction') savedValue = 'RD';
        drop();
        // Keep what the replaced record SAID: over a swapped-in day the evidence the member was contracted to work it,
        // over a moved January leave day which year's allowance it comes out of (`importReplacedType` has the import's
        // own rules).
        sets.push({ ref: doc(collection(db, COLLECTIONS.overrides)), data: buildOverrideWrite(
            { memberName, date, type, value: savedValue, note: '', source: ROSTER_IMPORT, changedBy: currentUser,
              replacedType: importReplacedType({ replacedFrom, type, swapped, baseShift }),
              leaveYear: nextLeaveYear(replacedFrom, type, date) },
            stamp) });
    }
    return { deletes, sets };
}

/**
 * Write the reviewed roster changes, in parts of at most ~450 operations: a part that deletes is checked (header), one
 * that only adds is a batch. Each runs inside `writeWithClaimRetry`, so a stale admin claim refreshes and retries once.
 *
 * @param {RosterWrite[]} toWrite                 what the review's Save collected (`collectRosterWrites`)
 * @param {string} currentUser                    written to `changedBy`
 * @param {Map<string, any>} [shown]              every record the review LOADED, by id: what each deleted record must
 *                                                still be
 * @returns {Promise<number>} how many rows were REFUSED as zero-length and not written
 * @throws an error with `code: IMPORT_CHANGED_CODE`, `days` and `savedEarlier` when a part was refused for a changed
 *         day; one marked `partialCommit` when what landed is unknown
 */
export async function saveRosterWrites(toWrite, currentUser, shown = new Map()) {
    const refused = toWrite.filter(w => !w.deleteOnly && typeof w.value === 'string' && isZeroLengthRange(w.value)).length;
    // Counted in OPERATIONS: a row is a delete + a set + a delete per older copy.
    const chunks = chunkByWrites(toWrite, w => 2 + (w.alsoDelete?.length ?? 0));
    let committed = 0;
    for (const chunk of chunks) {
        const { deletes, sets } = planChunk(chunk, currentUser);
        /** @param {import('./admin-override-store.js').DayWriter} w a batch or a transaction */
        const apply = (w) => {
            for (const { id } of deletes) w.delete(doc(db, COLLECTIONS.overrides, id));
            for (const { ref, data } of sets) w.set(ref, data);
        };
        try {
            await withSlowSaveNotice(writeWithClaimRetry(async () => {
                if (!deletes.length) {
                    const batch = writeBatch(db);
                    apply(batch);
                    await batch.commit();
                    return;
                }
                // Its own queued saves first (header): every record this part deletes OR writes is asked, because an
                // older queued write of ours to one it only writes would land after it. Only one still queued waits
                // (claim-retry.js → ownWritesSentFor).
                const touched = [...deletes.map(({ id }) => doc(db, COLLECTIONS.overrides, id)), ...sets.map(({ ref }) => ref)];
                if (!(await whenOwnWritesSentFor(touched))) {
                    throw Object.assign(new Error(UNSENT_SAVES_DETAIL), { code: 'unavailable', unsent: true });
                }
                await runTransaction(db, async (/** @type {import('firebase/firestore').Transaction} */ tx) => {
                    const snaps = await Promise.all(deletes.map(({ id }) => tx.get(doc(db, COLLECTIONS.overrides, id))));
                    const changed = deletes.filter((d, i) => snaps[i].exists() && !sameOverrideRecord(shown.get(d.id), snaps[i].data()));
                    if (changed.length) {
                        throw Object.assign(new Error('a day changed after the roster was read'),
                            { code: IMPORT_CHANGED_CODE, days: daysOf(changed), savedEarlier: committed > 0 });
                    }
                    apply(tx);
                });
            // A TRANSACTION is never held: its slow notice asks the admin to keep the page open, and never says the
            // change will send by itself.
            }), { batched: chunks.length > 1, held: !deletes.length });
            committed++;
        } catch (err) {
            const e = /** @type {any} */ (err);
            if (e?.code === IMPORT_CHANGED_CODE) throw err;
            // Earlier parts committed, or a transaction that never reached the server may have: some of the roster may
            // be saved, so the caller re-reads rather than inviting a second copy (the same holds for a sign-out). An
            // `unsent` part started no transaction.
            if (committed > 0 || (deletes.length && NO_SERVER.has(e?.code) && !e.unsent)) e.partialCommit = true;
            throw err;
        }
    }
    return refused;
}

/**
 * What the admin is told when a Save was refused because days changed after the read. `redrawn`: the review was read
 * again and shows those days as they are now, `left` of its changes still to save (none, where another admin has uploaded
 * the same sheet); otherwise it closed, and reading the roster again is the way back.
 * @param {Array<{ memberName: string, date: string }>} days
 * @param {{ savedEarlier?: boolean, redrawn?: boolean, left?: number }} [opts]
 * @returns {string}
 */
export function refusalLine(days, { savedEarlier = false, redrawn = false, left = 1 } = {}) {
    const name = (/** @type {{ memberName: string, date: string }} */ d) =>
        `${d.memberName} on ${formatWeekdayDate(parseISODate(d.date))}`;
    const shown = days.slice(0, 4).map(name);
    const more = days.length - shown.length;
    const list = more > 0 ? `${shown.join(', ')} and ${more} more`
        : shown.length > 1 ? `${shown.slice(0, -1).join(', ')} and ${shown[shown.length - 1]}` : (shown[0] ?? 'a day');
    const one = days.length <= 1;
    const lead = savedEarlier ? 'Part of the roster was saved, but not the rest' : 'Nothing was saved';
    return `${lead}: ${list} changed after the roster was read. `
        + (redrawn ? `The review now shows ${one ? 'that day' : 'those days'} as ${one ? 'it is' : 'they are'}${left ? ' — check, then save again.' : ', and nothing is left to save.'}`
            : 'Read the roster again to see the latest, then save again.');
}

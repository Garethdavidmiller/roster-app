// @ts-check
/**
 * admin-overrides.js — Change a Shift section of the admin portal.
 *
 * Owns: the two save paths (executeSave, recordRangeOverrides), the shift-rule glue and buildMemberDateMap;
 * re-exports the grid, list, cache and type table for one import site.
 * Does NOT own: the grid (admin-week-editor.js), the list (admin-saved-changes.js), the cache
 * (admin-override-store.js), the rules (admin-shift-rules.js), login, or the AL and absence cards.
 */

import { teamMembers, getBaseShift } from './roster-data.js';
import { parseISODate } from './date-format.js';
import { shouldReplaceOverride, buildOverrideWrite, buildOverrideCacheRecord, nextLeaveYear, chunkByWrites,
         parseOtherValue, OTHER_FLAVOURS } from './override-utils.js';
import { manualOverrideId } from './override-id.js';
import { db, doc, serverTimestamp, auth, writeWithClaimRetry, COLLECTIONS } from './firebase-client.js';
import { saveFailureMessage } from './claim-retry.js';
import { sessionReady } from './session.js';
import { replacedTypeOnWrite, rangeWriteDates } from './al-swapped-days.js';
import { rangeSundayCorrections } from './admin-al-projection.js';
import { checkShiftRules } from './admin-shift-rules.js';
import { buildSaveReceipt } from './admin-save-receipt.js';
import { withSlowSaveNotice } from './slow-save.js';
import { drawnRecords, drawnDays, sendingEntries } from './admin-week-row-state.js';
import { formatDisplay, namedDays, addDays } from './admin-period-dates.js';
import { initOwnWrite, syncWeekAfterOwnWrite } from './admin-own-write.js';
import { TYPES, PILL_TYPES } from './admin-shift-types.js';
import { initSavedChanges, renderTable, resetTableMemberFilter } from './admin-saved-changes.js';
import { initWeekEditor, renderWeekGrid, buildWeekGridInto, updateWeekNavLabel, updateSaveBtn,
         resetStagedRows, _hasStagedEdits, setSaveInFlight, isSaveInFlight, sendingDays, NOT_ON_ROSTER_LINE } from './admin-week-editor.js';
import { resetBulkPills, bulkWorkOnScreen } from './admin-bulk-bar.js';
import { stagedDayChanges } from './admin-day-change.js';
export { TYPES, PILL_TYPES, renderTable, resetTableMemberFilter,
         renderWeekGrid, buildWeekGridInto, updateWeekNavLabel, updateSaveBtn, resetBulkPills, _hasStagedEdits, setSaveInFlight, isSaveInFlight, sendingDays,
         NOT_ON_ROSTER_LINE };
// All but `isOverrideCacheLoaded`, a test seam nothing in the app asks.
import { initOverrideStore, getAllOverrides, setAllOverrides, removeFromCache, mutateCache,
         whenOverridesReady, whenLoadSettled, hasOverrideAuthorityFor,
         loadOverrides, ensureMemberLoaded, idsReplacedBy, withManualDuplicates, commitChecked } from './admin-override-store.js';
export { initOverrideStore, getAllOverrides, setAllOverrides, removeFromCache,
         whenOverridesReady, whenLoadSettled, hasOverrideAuthorityFor,
         loadOverrides, ensureMemberLoaded };

let _currentUser      = '';
/** @type {(msg: string, lines?: string[]) => void} */
let _showSuccess      = () => {};
/** @type {(msg: string) => void} */
let _showError        = () => {};
/** @type {() => void} */
let _onAfterSave      = () => {};  // redraw the AL and absence views after any write
/** @type {() => void} */
let _markChanged      = () => {};

/**
 * Map<dateISO, override> for one member, the winning record per date. Call once per render.
 * @param {string} memberName
 * @returns {Map<string, any>}
 */
export function buildMemberDateMap(memberName) {
    const map = new Map();
    for (const o of getAllOverrides()) {
        if (o.memberName !== memberName) continue;
        const existing = map.get(o.date);
        if (!existing || shouldReplaceOverride(existing, o)) map.set(o.date, o);
    }
    return map;
}

// Re-exported so every call site is unchanged.
export { isWorkingDate } from './al-entitlement.js';


/**
 * Wire up Change a Shift. Called once from admin-app.js after the DOM is ready.
 *
 * @param {object} opts
 * @param {string} opts.currentUser written to changedBy on saves
 * @param {boolean} opts.currentIsAdmin
 * @param {boolean} [opts.currentIsManager] full access, like admin
 * @param {(msg: string, lines?: string[]) => void} opts.showSuccess `lines` is the per-day save receipt
 * @param {(msg: string) => void} opts.showError
 * @param {() => void} opts.onAfterSave called after any write; redraws the AL and absence views
 * @param {() => void} opts.markChanged marks the week grid as having unsaved changes
 * @param {(e: MouseEvent) => void} opts.onEditRow admin-app.js's handleEdit
 * @param {(msg: string, sub: string, pendingSave: null, pendingDelete: string[], resume: () => void,
 *          recheck: () => ({ headline: string, detail: string }|null)) => void} [opts.showALConfirm]
 *   the over-allowance bar, which a Saved Changes delete raises when it lowers an allowance; its last argument is the
 *   question asked again on new figures
 */
export function initOverrides({ currentUser, currentIsAdmin, currentIsManager = false, showSuccess, showError,
                                 onAfterSave, markChanged, onEditRow, showALConfirm }) {
    _currentUser    = currentUser;
    _showSuccess    = showSuccess;
    // Injected, not imported back, or the graph has a cycle (import-graph.test.mjs).
    initWeekEditor({
        canPickMember: currentIsAdmin || currentIsManager,
        markChanged: () => _markChanged(),
        memberDateMap: buildMemberDateMap,
    });
    // Any work on the week keeps a background redraw off it: staged rows, or the bulk bar's ticks and type.
    const holdsWork = () => _hasStagedEdits() || bulkWorkOnScreen();
    initOwnWrite({ build: buildWeekGridInto, redraw: renderWeekGrid, recount: updateSaveBtn, holdsWork, markChanged: () => _markChanged() });
    initSavedChanges({
        currentIsAdmin, currentIsManager, showError,
        onEditRow, onAfterSave: () => _onAfterSave(),
        onOwnWrite: syncWeekAfterOwnWrite,
        formatDate: formatDisplay,
        showALConfirm,
    });
    initOverrideStore({
        renderTable, renderWeekGrid,
        holdsWork,
        onAfterLoad: () => _onAfterSave(),
    });
    _showError      = showError;
    _onAfterSave    = onAfterSave;
    _markChanged    = markChanged;
    // The once-only guard is on the LISTENERS (`initWeekEditor`, `initSavedChanges`); identity is re-assigned on
    // every call and must NOT be guarded.
}

/** A save refused because a day it touches has changed. ONE commit, so nothing in it was saved. Exported for the week
 *  grid's own refusal before the commit (admin-week-save-flow.js). */
export const refusedLine = (/** @type {string[]} */ dates) => `Someone else has changed ${namedDays(dates)} since the page loaded, so nothing was saved. Reload the page to see the latest, then try again.`;
/**
 * Writes a batch of override changes to Firestore and updates the cache, with Save disabled while it runs.
 * @param {Array<{memberName:string, date:string, type:string, value:string, note?:string, existingId?:string,
 *                swapped?:boolean}>} toSave
 *   `existingId` is looked up here from the cache, whatever a caller passes. `swapped` is an INSTRUCTION, not a
 *     field: a rest day declared a swapped-in working day, stripped before the write
 * @param {string[]} toDelete Firestore document IDs to delete
 * @param {string[]} [skipped] dates staged but deliberately NOT written (buildSaveReceipt); with nothing else to
 *   write, this still reports
 * @param {string[]} [keptLeave] the subset of `skipped` that still holds leave afterwards
 */
export async function executeSave(toSave, toDelete = [], skipped = [], keptLeave = []) {
    const fieldMember = /** @type {HTMLSelectElement|null} */ (document.getElementById('fieldMember'));
    const fieldDate   = /** @type {HTMLInputElement|null} */ (document.getElementById('fieldDate'));
    const saveBtn     = /** @type {HTMLButtonElement|null} */ (document.getElementById('saveBtn'));
    const memberName  = fieldMember?.value;
    const savedDate   = fieldDate?.value;
    // Captured BEFORE the write, which removes them. Never `.filter(Boolean)`: an unresolvable id is still a document
    // deleted. AS ITS ROW SHOWED IT, not the cache's copy, which a load under staged edits may have refreshed with a
    // colleague's newer record: comparing with that would delete it.
    const drawn = drawnRecords(document.getElementById('weekGrid')), shownDays = drawnDays(document.getElementById('weekGrid'));
    // Read off the rows before the save redraws them: the receipt says what the preview said (owner decision).
    const changes = stagedDayChanges(document.getElementById('weekGrid'), toSave, shownDays);
    const removedRows = toDelete.map(id => drawn.get(id) ?? getAllOverrides().find(o => o.id === id) ?? null);
    const total       = toSave.length + toDelete.length;

    // NOTHING TO WRITE IS STILL AN OUTCOME: a Save must never do nothing silently.
    if (!total && skipped.length) {
        const only = buildSaveReceipt({ toSave: [], removed: [], memberName: memberName ?? '',
            formatDate: formatDisplay, skipped, keptLeave, describe: () => '' });   // nothing written, so never called
        _showSuccess(only.summary, only.lines);
        resetStagedRows();
        // AND RE-RENDER: `resetStagedRows` does not put back what a PREFILLED row showed, and a blank row would say
        // the day's record had gone.
        if (fieldMember?.value && fieldDate?.value) renderWeekGrid();
        updateSaveBtn();
        return;
    }

    // Disabled BEFORE the first await, or a double-tap during a slow sign-in runs twice. `grid` holds the week still
    // until the batch lands; `sending` keeps what it sends for a kept draft.
    if (saveBtn) { saveBtn.disabled = true; saveBtn.textContent = `Saving ${total} change${total !== 1 ? 's' : ''}…`; } setSaveInFlight(true, { grid: true, sending: sendingEntries(toSave, toDelete, removedRows, memberName) });

    await sessionReady;
    // A snapshot landing after this write would drop it from the cache.
    await whenOverridesReady();
    // A failed load leaves the cache empty: refuse. Asked of EVERY member the batch touches.
    const writeMembers = [...new Set([memberName, ...toSave.map(e => e.memberName)].filter(Boolean))];
    if (writeMembers.some(m => !hasOverrideAuthorityFor(m))) await whenLoadSettled().catch(() => {});   // still LOADING ≠ failed
    if (writeMembers.some(m => !hasOverrideAuthorityFor(m))) {
        _showError(globalThis.navigator?.onLine === false ? "You’re offline, so this member’s saved changes can’t be checked — reconnect, then save."
            : "Couldn’t load this member’s saved changes — open Saved Changes and select ↻ Try again.");
        if (saveBtn) { saveBtn.textContent = 'Save changes'; }
        setSaveInFlight(false);
        return;
    }
    if (!auth.currentUser) {
        _showError("You’ve been signed out — please sign in again.");
        // Before the try/finally, so the button is restored here.
        if (saveBtn) { saveBtn.textContent = 'Save changes'; }
        setSaveInFlight(false);
        return;
    }

    // RE-READ, not trusted: a range booking made while this row sat staged can have replaced its document, and
    // deleting the stale id would leave a duplicate.
    toSave = toSave.map(e => ({ ...e, existingId: buildMemberDateMap(e.memberName).get(e.date)?.id ?? null }));
    const deleteIds = withManualDuplicates(toDelete);   // or a deleted day's older duplicate resurfaces
    try {
        // A re-runnable thunk, so a stale-claim `permission-denied` can be retried: a WriteBatch cannot be committed
        // twice.
        const { docs: newDocs, dropped } = await withSlowSaveNotice(writeWithClaimRetry(async () => {
            /** @type {any[]} */
            let docs = [];
            /** @type {Set<string>} */
            const dropped = new Set(deleteIds);
            const byId = new Map(getAllOverrides().map(o => [o.id, o]));
            /** The writes, onto a batch or a transaction — which may run this again, so nothing carries over.
             *  @param {import('./admin-override-store.js').DayWriter} w */
            const fill = (w) => { docs = []; const gone = new Set(deleteIds); gone.forEach(id => w.delete(doc(db, COLLECTIONS.overrides, id)));
            toSave.forEach(entry => {
                // Read BEFORE the delete below destroys it: on a swapped-in day it is the only record of contracted
                // work, on a moved January day of its year.
                const _under = entry.existingId ? byId.get(entry.existingId) : null;
                // A day answered "swapped" records `shift`, so the entitlement check sees contracted work.
                const replacedType = replacedTypeOnWrite(_under, entry.type, entry.swapped);
                // ONE id per member and date: a colleague's save lands on the same document.
                const fixedId = manualOverrideId(entry.memberName, entry.date);
                for (const id of idsReplacedBy(entry.memberName, entry.date, entry.existingId)) {
                    if (!gone.has(id)) { w.delete(doc(db, COLLECTIONS.overrides, id)); gone.add(id); dropped.add(id); }
                }
                // Both are instructions to this function, not fields of the record.
                const { existingId: _, swapped: _swapped, ...data } = entry;
                const newRef = doc(db, COLLECTIONS.overrides, fixedId);
                const fields = { ...data, source: 'manual', changedBy: _currentUser, replacedType, leaveYear: nextLeaveYear(_under, entry.type, entry.date) };
                w.set(newRef, buildOverrideWrite(fields, serverTimestamp()));
                docs.push(buildOverrideCacheRecord(newRef.id, fields, new Date()));
            }); };
            // EVERY DAY IT TOUCHES must still be what its row showed (else what the page has), checked in ONE
            // transaction. Offline, a save that only writes is held unchecked; a removal waits.
            await commitChecked(fill, { shownFor: (m, d) => (m === memberName && shownDays.has(d) ? shownDays.get(d) : buildMemberDateMap(m).get(d)), line: refusedLine,
                removed: [...removedRows.map((r, i) => r ?? toDelete[i]), ...deleteIds], holdOffline: !deleteIds.size });
            return { docs, dropped };
        }), { held: !deleteIds.size && globalThis.navigator?.onLine === false });

        // A RECEIPT, NOT A COUNT: a bulk apply on the wrong days produces a perfectly plausible count.
        const receipt = buildSaveReceipt({
            toSave, removed: removedRows, memberName: memberName ?? '', skipped, keptLeave, changes,
            formatDate: formatDisplay,
            // An Other day's value is raw grammar (`TRG RDW 09:00-17:00`): name it by its full word.
            describe: e => {
                if (TYPES[e.type]?.fixed) return TYPES[e.type].label;
                if (e.type === 'other') {
                    const o = parseOtherValue(e.value);
                    const word = OTHER_FLAVOURS[o?.flavour ?? '']?.full ?? 'Other';
                    return [word, o?.rdw ? 'RDW' : '', o?.time || ''].filter(Boolean).join(' ');
                }
                return `${TYPES[e.type]?.label ?? e.type}${e.value ? ' ' + e.value : ''}`;
            },
        });
        _showSuccess(receipt.summary, receipt.lines);

        // MERGE BY ID: a read can already hold what was just written, and an append would count the day twice in
        // everything that counts rows.
        const newIds     = new Set(newDocs.map(d => d.id));
        const removedIds = new Set([...dropped].filter(id => !newIds.has(id)));
        const merge = () => mutateCache(rows => {
            const kept = rows.filter(o => !removedIds.has(o.id) && !newIds.has(o.id));
            kept.push(...newDocs);
            kept.sort((a, b) => (b.date || '').localeCompare(a.date || ''));
            return kept;
        });
        // Only the view this save came from. ASKED AT EACH REDRAW: a navigation can land inside the wait below too.
        const sameView = () => !!fieldMember?.value && !!fieldDate?.value
            && fieldMember.value === memberName && fieldDate.value === savedDate;
        // DRAWN AS SAVED NOW, not after the wait: a switched-off row with a saved record reads as a staged REMOVAL,
        // which the Unsaved bar and the kept-draft check would count.
        merge();
        if (sameView()) renderWeekGrid();

        // AND ANY LOAD ALREADY RUNNING LANDS FIRST: it can assign a snapshot older than this write, so merge AGAIN
        // after it. A FAILED load must not fail a committed save.
        await whenLoadSettled().catch(() => {});
        merge();
        renderTable();
        if (sameView()) renderWeekGrid();
        // AFTER the redraw: it asks whether anything is still staged, to forget the kept draft.
        _onAfterSave();

    } catch (err) {
        console.error('[Admin] Save failed:', err);
        _showError(saveFailureMessage(err));
    } finally {
        if (saveBtn) { saveBtn.disabled = false; saveBtn.textContent = 'Save changes'; }
        setSaveInFlight(false);
    }
}


/**
 * The effective shift value for a member on a date: the pending save batch, then the overrides, then the base roster.
 * @param {string} memberName
 * @param {string} dateISO
 * @param {any[]} batch
 * @param {string[]} [toDelete] doc IDs being deleted in the SAME save, skipped so an adjacency check does not
 *   constrain against a shift this save removes
 */
export function getEffectiveShift(memberName, dateISO, batch, toDelete = []) {
    const inBatch = batch.find(e => e.date === dateISO);
    if (inBatch) return inBatch.value;
    let best = null;
    for (const o of getAllOverrides()) {
        if (o.memberName !== memberName || o.date !== dateISO) continue;
        if (toDelete.includes(o.id)) continue;
        if (!best || shouldReplaceOverride(best, o)) best = o;
    }
    if (best) return best.value;
    const member = teamMembers.find(m => m.name === memberName);
    return member ? getBaseShift(member, parseISODate(dateISO)) : 'RD';
}

/**
 * Checks toSave against the shift rules and marks the failing rows with .row-error. The rules are `checkShiftRules`
 * (admin-shift-rules.js, no DOM). This marks exactly the rows it was told failed: re-deriving them from the messages
 * is how a highlight and its sentence disagree.
 * @param {any[]}  toSave
 * @param {string} memberName
 * @param {string[]} [toDelete] as `getEffectiveShift`
 * @returns {string[]} error sentences (empty = valid)
 */
export function validateShiftRules(toSave, memberName, toDelete = []) {
    const weekGrid = document.getElementById('weekGrid');
    const memberObj = teamMembers.find(m => m.name === memberName);
    const { errors, failedDates } = checkShiftRules({
        toSave,
        isFixedType: t => Boolean(TYPES[t]?.fixed),
        resolveShift: iso => getEffectiveShift(memberName, iso, toSave, toDelete),
        baseShiftFor: iso => (memberObj ? getBaseShift(memberObj, parseISODate(iso)) : ''),
        formatDate: formatDisplay,
        shiftDate: addDays,
    });
    failedDates.forEach(date => {
        weekGrid?.querySelector(`.day-row[data-date="${date}"]`)?.classList.add('row-error');
    });
    return errors;
}

/**
 * Writes AL or absence overrides for a date range: never on a rest day or a Sunday (`rangeWriteDates`; owner
 * decision), with RD corrections for Sundays that have a worked base shift. Updates the cache, the table and the week
 * grid (admin-own-write.js).
 *
 * Does NOT handle entitlement checks, UI feedback or picker reset: those are the cards'.
 *
 * @param {object} opts
 * @param {string}   opts.type        'annual_leave' | 'sick'
 * @param {string}   opts.value       'AL' | 'SICK'
 * @param {string}   opts.memberName
 * @param {string[]} opts.dates full date range including rest days
 * @param {string}   opts.changedBy   Written to the Firestore changedBy field
 * @returns {Promise<{workingCount: number, sundayCount: number, cleared: string[]}>} `cleared`: the days whose change
 *   staged in Change a Shift the booking cleared — on an error after part of it landed, `err.cleared`
 * @throws {Error} 'auth/session-expired', 'cache/load-failed', or a Firestore error
 */
export async function recordRangeOverrides({ type, value, memberName, dates, changedBy }) {
    // auth.currentUser is briefly null while a returning session restores: without this wait, a FALSE
    // 'auth/session-expired'.
    await sessionReady;
    // A cold cache would miss an existing roster_import shift (a duplicate) or a worked Sunday (erased by an RD
    // correction); a FAILED read is refused.
    await whenOverridesReady();
    if (!hasOverrideAuthorityFor(memberName)) await whenLoadSettled().catch(() => {});   // still loading ≠ failed
    if (!hasOverrideAuthorityFor(memberName)) throw new Error('cache/load-failed');
    if (!auth.currentUser) throw new Error('auth/session-expired');

    const memberObj = teamMembers.find(m => m.name === memberName);

    const ovByDate = buildMemberDateMap(memberName);

    const workingDates = rangeWriteDates({ type, dates, memberObj, ovByDate });

    // So a rostered Sunday shift does not show through the absence (`rangeSundayCorrections`,
    // admin-al-projection.js).
    const sundayCorrections = rangeSundayCorrections({ dates, memberObj, ovByDate });

    // A Sunday correction only makes sense ALONGSIDE a booking; on its own it would silently erase a worked Sunday.
    if (!workingDates.length) return { workingCount: 0, sundayCount: 0, cleared: [] };

    // CHUNKED under Firestore's 500-writes-per-batch cap, which a year's absence can cross. `chunkByWrites` counts
    // WRITES (a set plus a delete per id), not dates. In DATE order, and a Sunday correction never starts a chunk:
    // one batch is one server timestamp, which is how deleting the period knows the edge Sunday is its own
    // (computePeriodDeleteIds). The cache records share one stamp per batch to match.
    const ops = [
        ...workingDates.map(date => ({ date, type, value })),
        ...sundayCorrections.map(date => ({ date, type: 'correction', value: 'RD' })),
    ].sort((a, b) => a.date.localeCompare(b.date));
    const chunks = chunkByWrites(ops, op => 1 + idsReplacedBy(memberName, op.date, ovByDate.get(op.date)?.id).length,
        { keepWithPrevious: op => op.type === 'correction' });
    /** @type {any[]} */
    const newDocs = [];
    const deletedIds = new Set();
    for (const slice of chunks) {
        let res;
        try {
            res = await withSlowSaveNotice(writeWithClaimRetry(async () => {
                /** @type {any[]} */
                let docs = [];
                let delIds = new Set();
                const stamp  = new Date();
                /** The chunk's writes, onto a batch or a transaction, which may run it again.
                 *  @param {import('./admin-override-store.js').DayWriter} w */
                const fill = (w) => { docs = []; delIds = new Set(); slice.forEach(op => {
                    const existing = ovByDate.get(op.date);
                    // Read BEFORE the delete destroys it, as in executeSave.
                    const replacedType = replacedTypeOnWrite(existing, op.type, false);
                    const fixedId = manualOverrideId(memberName, op.date);
                    for (const id of idsReplacedBy(memberName, op.date, existing?.id)) {
                        if (!delIds.has(id)) { w.delete(doc(db, COLLECTIONS.overrides, id)); delIds.add(id); }
                    }
                    const fields = { memberName, date: op.date, type: op.type, value: op.value, note: '', source: 'manual', changedBy, replacedType, leaveYear: nextLeaveYear(existing, op.type, op.date) };
                    w.set(doc(db, COLLECTIONS.overrides, fixedId), buildOverrideWrite(fields, serverTimestamp()));
                    docs.push(buildOverrideCacheRecord(fixedId, fields, stamp));
                }); };
                // Each day must still hold what this page had for it — checked online, held offline.
                await commitChecked(fill, { shownFor: (_m, d) => ovByDate.get(d), line: refusedLine });
                return { docs, delIds };
            }), { batched: chunks.length > 1, held: globalThis.navigator?.onLine === false });
        } catch (err) {
            // A chunk failed AFTER earlier ones committed: resync so Saved Changes is truthful, and tag the error so
            // the caller can say part may have saved. A first-chunk SIGNED_OUT may still land; the write gate
            // (claim-retry.js) refuses a retry until reload.
            if (newDocs.length || deletedIds.size) {
                const landed = new Set([...deletedIds, ...newDocs.map(d => d.id)]);   // in the cache first, in case the re-read fails
                mutateCache(rows => [...rows.filter(o => !landed.has(o.id)), ...newDocs]);
                try { await loadOverrides({ everyone: false, member: memberName }); } catch { /* best effort, of the BOOKED member; a capped re-read would not cover them */ }
                /** @type {{ partialCommit?: boolean }} */ (err).partialCommit = true;
                /** @type {{ cleared?: ReturnType<typeof syncWeekAfterOwnWrite> }} */ (err).cleared = syncWeekAfterOwnWrite(newDocs);   // the week follows the days that landed
            }
            throw err;
        }
        newDocs.push(...res.docs);
        res.delIds.forEach(id => deletedIds.add(id));
    }

    // Any load already running lands FIRST, then the merge is BY ID, as in executeSave: a duplicated row here is a
    // duplicated DAY of annual leave.
    await whenLoadSettled().catch(() => {});
    const newIds = new Set(newDocs.map(d => d.id));
    mutateCache(rows => [...rows.filter(o => !deletedIds.has(o.id) && !newIds.has(o.id)), ...newDocs]);
    mutateCache(rows => [...rows].sort((a, b) => (b.date || '').localeCompare(a.date || '')));
    renderTable();
    // The week follows the booking: a change staged on a booked day is cleared and named, never saved over the leave.
    const cleared = syncWeekAfterOwnWrite(newDocs);
    return { workingCount: workingDates.length, sundayCount: sundayCorrections.length, cleared };
}

// Lives in admin-period-dates.js; re-exported so its importers are unchanged.
export { formatDisplay };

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
import { isSunday, parseISODate } from './date-format.js';
import { winnersByDate, buildOverrideWrite, buildOverrideCacheRecord, nextLeaveYear, chunkByWrites, isOverrideDisplaySuppressed, isChristmasOrBoxingDay } from './override-utils.js';
import { manualOverrideId } from './override-id.js';
import { db, doc, serverTimestamp, auth, writeWithClaimRetry, COLLECTIONS } from './firebase-client.js';
import { saveFailureMessage, SIGNED_OUT_LINE, isUnknownOutcome } from './claim-retry.js';
import { sessionReady } from './session.js';
import { replacedTypeOnWrite, rangeWriteDates } from './al-swapped-days.js';
import { rangeSundayCorrections } from './admin-al-projection.js';
import { checkShiftRules, checkDaysInARow } from './admin-shift-rules.js';
import { buildSaveReceipt } from './admin-save-receipt.js';
import { withSlowSaveNotice, redrawSlowSaveNotice } from './slow-save.js';
import { drawnRecords, drawnDays, sendingEntries } from './admin-week-row-state.js';
import { formatDisplay, namedDays, addDays } from './admin-period-dates.js';
import { initOwnWrite, syncWeekAfterOwnWrite } from './admin-own-write.js';
import { TYPES, PILL_TYPES, rowValueText } from './admin-shift-types.js';
import { unreadLine } from './admin-override-coverage.js';
import { asksReload } from './status-text.js';
import { initSavedChanges, renderTable, resetTableMemberFilter } from './admin-saved-changes.js';
import { initWeekEditor, renderWeekGrid, buildWeekGridInto, updateWeekNavLabel, updateSaveBtn,
         _hasStagedEdits, setSaveInFlight, keepSending, isSaveInFlight, sendAlone, sendingDays } from './admin-week-editor.js';
import { resetBulkPills, bulkWorkOnScreen } from './admin-bulk-bar.js';
import { stagedDayChanges } from './admin-day-change.js';
export { PILL_TYPES, renderTable, resetTableMemberFilter,
         renderWeekGrid, updateWeekNavLabel, updateSaveBtn, resetBulkPills, _hasStagedEdits, setSaveInFlight, isSaveInFlight, sendAlone, sendingDays };
// All but `isOverrideCacheLoaded`, a test seam nothing in the app asks.
import { initOverrideStore, getAllOverrides, landWrite, loadFailedFor,
         whenOverridesReady, whenLoadSettled, hasOverrideAuthorityFor,
         loadOverrides, ensureMemberLoaded, idsReplacedBy, withManualDuplicates, commitChecked, DELETE_REFUSED } from './admin-override-store.js';
export { getAllOverrides, whenOverridesReady, hasOverrideAuthorityFor,
         loadOverrides, ensureMemberLoaded };

let _currentUser      = '';
let _whose            = /** @type {'their'|'your'} */ ('their');   // to the reader (`unreadLine`)
/** @type {(msg: string, lines?: string[], opts?: { nothing?: boolean }) => void} */
let _showSuccess      = () => {};
/** @type {(msg: string) => void} */
let _showError        = () => {};
/** @type {() => void} */
let _onAfterSave      = () => {};  // redraw the AL and absence views after any write
/** @type {() => void} */
let _markChanged      = () => {};
/** @type {(line: string, landed: import('./admin-undo.js').Landed, said: string) => void} */
let _offerUndo        = () => {};

/**
 * Map<dateISO, override> for one member, the winning record per date. Call once per render.
 * @param {string} memberName
 * @returns {Map<string, any>}
 */
export function buildMemberDateMap(memberName) {
    return winnersByDate(getAllOverrides(), memberName);
}

/**
 * Wire up Change a Shift. Called once from admin-app.js after the DOM is ready.
 * @param {object} opts
 * @param {string} opts.currentUser written to changedBy on saves
 * @param {boolean} opts.currentIsAdmin
 * @param {boolean} [opts.currentIsManager] full access, like admin
 * @param {(msg: string, lines?: string[], opts?: { nothing?: boolean }) => void} opts.showSuccess `lines` is the per-day
 *   save receipt; `nothing`: it wrote nothing
 * @param {(msg: string) => void} opts.showError
 * @param {() => void} opts.onAfterSave called after any write; redraws the AL and absence views
 * @param {() => void} opts.markChanged marks the week grid as having unsaved changes
 * @param {() => void} [opts.clearRefusal] takes down the line that said why a save was refused
 * @param {(e: MouseEvent) => void} opts.onEditRow admin-app.js's handleEdit
 * @param {(line: string, landed: import('./admin-undo.js').Landed, said: string) => void} [opts.offerUndo] says it at the foot, with its Undo (admin-undo.js); `line`: the id of the card's own line
 * @param {() => void} [opts.withdrawUndo]
 * @param {(sending: import('./admin-discard-question.js').Sending) => void} [opts.onSending] a save has gone out or come back
 * @param {(q: { msg: string, sub: string, yes?: string, resume: () => void, recheck: () => ({ headline: string, detail: string }|null) }) => void}
 *   [opts.showALConfirm] the over-allowance bar, which a Saved Changes delete raises when it lowers an allowance
 */
export function initOverrides({ currentUser, currentIsAdmin, currentIsManager = false, showSuccess, showError,
                                 onAfterSave, markChanged, clearRefusal, onEditRow, showALConfirm, offerUndo, withdrawUndo, onSending }) {
    _currentUser    = currentUser;
    _whose          = currentIsAdmin || currentIsManager ? 'their' : 'your';
    _showSuccess    = showSuccess;
    _offerUndo      = offerUndo ?? _offerUndo;
    // Injected, not imported back, or the graph has a cycle (import-graph.test.mjs).
    initWeekEditor({
        canPickMember: currentIsAdmin || currentIsManager,
        markChanged: () => _markChanged(), clearRefusal, onSending,
        memberDateMap: buildMemberDateMap,
    });
    // Any work on the week keeps a background redraw off it: staged rows, or the bulk bar's ticks and type.
    const holdsWork = () => _hasStagedEdits() || bulkWorkOnScreen();
    initOwnWrite({ build: buildWeekGridInto, redraw: renderWeekGrid, recount: updateSaveBtn, holdsWork, markChanged: () => _markChanged() });
    initSavedChanges({
        currentIsAdmin, currentIsManager,
        onEditRow, onAfterSave: () => _onAfterSave(),
        onOwnWrite: syncWeekAfterOwnWrite,
        formatDate: formatDisplay, sendAlone,
        showALConfirm, offerUndo: (landed, said) => _offerUndo('listFeedback', landed, said),
    });
    initOverrideStore({
        renderTable, renderWeekGrid,
        holdsWork,
        onAfterLoad: () => _onAfterSave(), onLanded: withdrawUndo,
    });
    _showError      = showError;
    _onAfterSave    = onAfterSave;
    _markChanged    = markChanged;
    // The once-only guard is on the LISTENERS (`initWeekEditor`, `initSavedChanges`); identity is re-assigned on
    // every call and must NOT be guarded.
}

/**
 * What every save of days waits for, and asks, before it writes. The session first: `auth.currentUser` is briefly null
 * while a returning session restores, so asked too soon it says "signed out" untruly. Then the first load, and any still
 * running: a cold cache would miss an older hand-made copy (a duplicate) or a worked Sunday (erased by a rest-day
 * correction). Still loading is not failed.
 * @param {string[]} members every member the save touches
 * @param {{ act?: string }} [o] what to do again once connected (`unreadLine`)
 * @returns {Promise<(Error & { line: string })|null>} null: go ahead. Else why not, worded (`saveFailureMessage` shows it)
 */
export async function writeBlock(members, { act } = {}) {
    await sessionReady;
    await whenOverridesReady();
    const unread = () => members.find(m => !hasOverrideAuthorityFor(m));
    if (unread() !== undefined) await whenLoadSettled().catch(() => {});
    const refused = (/** @type {string} */ code, /** @type {string} */ line) => Object.assign(new Error(code), { line });
    const who = unread();
    if (who !== undefined) return refused('cache/load-failed', unreadLine(loadFailedFor(who) || 'error', { act, whose: _whose }));
    return auth.currentUser ? null : refused('auth/session-expired', SIGNED_OUT_LINE);
}

/** One commit of days, with the claim retry and the slow-save line, which says it is held on this device once
 *  `commitChecked` has held it (`onHeld`). @template T @param {(onHeld: () => void) => Promise<T>} commit re-runnable
 *  @param {{ batched?: boolean }} [opts] @returns {Promise<T>} */
function commitDays(commit, { batched = false } = {}) {
    let held = false;
    const onHeld = () => { held = true; redrawSlowSaveNotice(); };
    return withSlowSaveNotice(writeWithClaimRetry(() => { held = false; return commit(onHeld); }), { batched, held: () => held });
}

/** A day's row in the week on screen, if it is there. @param {string} date @returns {Element|null|undefined} */
const _dayRow = (date) => document.getElementById('weekGrid')?.querySelector?.(`.day-row[data-date="${date}"]`);

/** A save refused because a day it touches has changed. ONE commit, so nothing in it was saved. Exported for the week
 *  grid's own refusal before the commit (admin-week-save-flow.js). */
export const refusedLine = (/** @type {string[]} */ dates) => asksReload(`Someone else has changed ${namedDays(dates)} since the page loaded, so nothing was saved. Reload the page to see the latest, then try again.`);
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
        _showSuccess(only.summary, only.lines, { nothing: true });
        renderWeekGrid();
        _onAfterSave();   // as every save that lands: a move asked for in the wait is made, the kept draft let go
        return;
    }

    // Disabled BEFORE the first await, or a double-tap during a slow sign-in runs twice. `grid` holds the week still
    // until the batch lands; `sending` keeps what it sends for a kept draft.
    const byKeyboardHere = !!saveBtn && globalThis.document?.activeElement === saveBtn;   // read before it is disabled, which drops the focus
    if (saveBtn) { saveBtn.disabled = true; saveBtn.textContent = `Saving ${total} change${total !== 1 ? 's' : ''}…`; } setSaveInFlight(true, { grid: true, sending: sendingEntries(toSave, toDelete, removedRows, memberName) });

    try {
        const blocked = await writeBlock(/** @type {string[]} */ ([...new Set([memberName, ...toSave.map(e => e.memberName)].filter(Boolean))]), { act: 'save' });
        if (blocked) { _showError(blocked.line); return; }

        // RE-READ, not trusted: a range booking made while this row sat staged can have replaced its document, and
        // deleting the stale id would leave a duplicate.
        toSave = toSave.map(e => ({ ...e, existingId: buildMemberDateMap(e.memberName).get(e.date)?.id ?? null }));
        const held = new Map(toSave.map(e => [e.date, buildMemberDateMap(e.memberName).get(e.date)]));   // for Undo, before a load can bring this save in
        const deleteIds = withManualDuplicates(toDelete);   // or a deleted day's older duplicate resurfaces
        // A re-runnable thunk, so a stale-claim `permission-denied` can be retried: a WriteBatch cannot be committed
        // twice.
        const { docs: newDocs, dropped, goneFirst } = await commitDays(async (onHeld) => {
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
                for (const id of idsReplacedBy(entry.memberName, entry.date)) {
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
            const { goneFirst } = await commitChecked(fill, { shownFor: (m, d) => (m === memberName && shownDays.has(d) ? shownDays.get(d) : buildMemberDateMap(m).get(d)), line: refusedLine,
                removed: [...removedRows.map((r, i) => r ?? toDelete[i]), ...deleteIds], holdOffline: !deleteIds.size, onHeld });
            return { docs, dropped, goneFirst };
        });

        // A RECEIPT, NOT A COUNT: a bulk apply on the wrong days produces a perfectly plausible count.
        const receipt = buildSaveReceipt({
            toSave, removed: removedRows, memberName: memberName ?? '', skipped, keptLeave, changes,
            formatDate: formatDisplay,
            // An Other day's value is raw grammar (`TRG RDW 09:00-17:00`): name it by its full word.
            describe: e => {
                if (TYPES[e.type]?.fixed) return TYPES[e.type].label;
                if (e.type === 'other') return rowValueText(e.type, e.value) || 'Other';
                return `${TYPES[e.type]?.label ?? e.type}${e.value ? ' ' + e.value : ''}`;
            },
        });
        _showSuccess(receipt.summary, receipt.lines);

        // Only the view this save came from.
        const sameView = () => !!fieldMember?.value && !!fieldDate?.value
            && fieldMember.value === memberName && fieldDate.value === savedDate;
        // DRAWN AS SAVED AT ONCE: a switched-off row with a saved record reads as a staged REMOVAL, which the Unsaved bar and
        // the kept-draft check would count.
        landWrite(newDocs, dropped, () => { renderTable(); if (sameView()) renderWeekGrid(); });
        _offerUndo('formFeedback', { written: newDocs, before: (_m, d) => held.get(d), removed: removedRows.filter(r => !goneFirst.has(r?.id ?? '')) }, `✓ ${receipt.summary}`);
        // AFTER the redraw: it asks whether anything is still staged, to forget the kept draft.
        _onAfterSave();

    } catch (err) {
        console.error('[Admin] Save failed:', err);
        if (isUnknownOutcome(err)) keepSending();
        // Marked as every refused day is, so its red row and the line naming it go together when it is let go of.
        const { code, dates = [] } = /** @type {{ code?: string, dates?: string[] }} */ (err ?? {});
        if (code === DELETE_REFUSED) dates.forEach(d => _dayRow(d)?.classList.add('row-error'));
        _showError(saveFailureMessage(err));
    } finally {
        if (saveBtn) { saveBtn.disabled = false; saveBtn.textContent = 'Save changes'; }
        setSaveInFlight(false);
        if (byKeyboardHere) _handFocusOn(saveBtn);
    }
}

/**
 * THE SAVE DOES NOT TAKE THE KEYBOARD WITH IT: disabled while it ran, Save dropped the focus to the top of the page. It
 * goes to the receipt, as the Unsaved bar's Save sends it, or back to Save itself where there is still something to save.
 * @param {HTMLButtonElement|null} saveBtn
 */
function _handFocusOn(saveBtn) {
    const now = globalThis.document?.activeElement;
    if (now && now !== saveBtn && now !== globalThis.document?.body) return;   // already somewhere the reader chose
    (saveBtn && !saveBtn.disabled ? saveBtn : document.getElementById('formFeedback'))?.focus({ preventScroll: true });
}

/**
 * The effective shift value for a member on a date: the pending save batch, then the overrides, then the base roster.
 * @param {string} memberName
 * @param {string} dateISO
 * @param {any[]} batch
 * @param {string[]} [toDelete] doc IDs being deleted in the SAME save, older copies included (`withManualDuplicates`): not constrained against
 */
export function getEffectiveShift(memberName, dateISO, batch, toDelete = []) {
    const inBatch = batch.find(e => e.date === dateISO);
    if (inBatch) return inBatch.value;
    const saved = winnersByDate(getAllOverrides().filter(o => o.date === dateISO && !toDelete.includes(o.id)), memberName).get(dateISO);
    const member = teamMembers.find(m => m.name === memberName);
    const base = member ? getBaseShift(member, parseISODate(dateISO)) : 'RD';
    // A record the Calendar never draws (an old Other day on Boxing Day, old leave on a Sunday) is not what is worked.
    return saved && !isOverrideDisplaySuppressed(saved, base, isSunday(dateISO), isChristmasOrBoxingDay(dateISO)) ? saved.value : base;
}

/**
 * Checks toSave against the shift rules and marks the failing rows with .row-error. The rules are `checkShiftRules` and
 * `checkDaysInARow` (admin-shift-rules.js, no DOM). This marks exactly the rows it was told failed: re-deriving them from the messages
 * is how a highlight and its sentence disagree.
 * @param {any[]}  toSave
 * @param {string} memberName
 * @param {string[]} [toDelete] as `getEffectiveShift`
 * @returns {{ errors: string[], broken: import('./admin-shift-rules.js').ShiftRule[] }} the sentences (empty = valid),
 *   and which rules they are
 */
export function validateShiftRules(toSave, memberName, toDelete = []) {
    const memberObj = teamMembers.find(m => m.name === memberName);
    const resolveShift = (/** @type {string} */ iso) => getEffectiveShift(memberName, iso, toSave, toDelete);
    const shift = checkShiftRules({
        toSave, resolveShift,
        isFixedType: t => Boolean(TYPES[t]?.fixed),
        baseShiftFor: iso => (memberObj ? getBaseShift(memberObj, parseISODate(iso)) : ''),
        formatDate: formatDisplay,
        shiftDate: addDays,
    });
    const run = checkDaysInARow({ toSave, resolveShift, shiftBefore: iso => getEffectiveShift(memberName, iso, []),
        formatDate: formatDisplay, shiftDate: addDays });
    [...shift.failedDates, ...run.failedDates].forEach(date => _dayRow(date)?.classList.add('row-error'));
    return { errors: [...shift.errors, ...run.errors], broken: [...shift.broken, ...run.broken] };
}

/**
 * Writes AL or absence overrides for a date range: never on a rest day or a Sunday (`rangeWriteDates`; owner
 * decision), with RD corrections for Sundays that have a worked base shift. Updates the cache, the table and the week
 * grid (admin-own-write.js).
 *
 * Does NOT handle entitlement checks, UI feedback or picker reset: those are the cards'.
 * @param {object} opts
 * @param {string}   opts.type        'annual_leave' | 'sick'
 * @param {string}   opts.value       'AL' | 'SICK'
 * @param {string}   opts.memberName
 * @param {string[]} opts.dates full date range including rest days
 * @param {string}   opts.changedBy   Written to the Firestore changedBy field
 * @returns {Promise<{workingCount: number, sundayCount: number, cleared: string[], undo?: import('./admin-undo.js').Landed}>}
 *   `cleared`: the days whose change staged in Change a Shift the booking cleared — on an error after part of it
 *   landed, `err.cleared`; `undo`: what putting the booking back takes
 * @throws {Error} `writeBlock`'s refusal, or a Firestore error
 */
export async function recordRangeOverrides({ type, value, memberName, dates, changedBy }) {
    const blocked = await writeBlock([memberName]);
    if (blocked) throw blocked;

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
    const chunks = chunkByWrites(ops, op => 1 + idsReplacedBy(memberName, op.date).length,
        { keepWithPrevious: op => op.type === 'correction' });
    /** @type {any[]} */
    const newDocs = [];
    const deletedIds = new Set();
    for (const slice of chunks) {
        let res;
        try {
            res = await commitDays(async (onHeld) => {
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
                    for (const id of idsReplacedBy(memberName, op.date)) {
                        if (!delIds.has(id)) { w.delete(doc(db, COLLECTIONS.overrides, id)); delIds.add(id); }
                    }
                    const fields = { memberName, date: op.date, type: op.type, value: op.value, note: '', source: 'manual', changedBy, replacedType, leaveYear: nextLeaveYear(existing, op.type, op.date) };
                    w.set(doc(db, COLLECTIONS.overrides, fixedId), buildOverrideWrite(fields, serverTimestamp()));
                    docs.push(buildOverrideCacheRecord(fixedId, fields, stamp));
                }); };
                // Each day must still hold what this page had for it — checked online, held offline.
                await commitChecked(fill, { shownFor: (_m, d) => ovByDate.get(d), line: refusedLine, onHeld });
                return { docs, delIds };
            }, { batched: chunks.length > 1 });
        } catch (err) {
            // A chunk failed AFTER earlier ones committed: resync so Saved Changes is truthful, and tag the error so
            // the caller can say part may have saved. A first-chunk SIGNED_OUT may still land; the write gate
            // (claim-retry.js) refuses a retry until reload.
            if (newDocs.length || deletedIds.size) {
                landWrite(newDocs, deletedIds, () => {});   // first, in case the re-read fails
                await whenLoadSettled().catch(() => {});   // …which must join no older load: what was sent after the failure may be missing from it
                try { await loadOverrides({ everyone: false, member: memberName }); } catch { /* best effort, of the BOOKED member; a capped re-read would not cover them */ }
                /** @type {{ partialCommit?: boolean }} */ (err).partialCommit = true;
                /** @type {{ cleared?: ReturnType<typeof syncWeekAfterOwnWrite> }} */ (err).cleared = syncWeekAfterOwnWrite(newDocs);   // the week follows the days that landed
            }
            throw err;
        }
        newDocs.push(...res.docs);
        res.delIds.forEach(id => deletedIds.add(id));
    }

    landWrite(newDocs, deletedIds);
    // The week follows the booking: a change staged on a booked day is cleared and named, never saved over the leave.
    const cleared = syncWeekAfterOwnWrite(newDocs);
    return { workingCount: workingDates.length, sundayCount: sundayCorrections.length, cleared,
        undo: { written: newDocs, before: (_m, d) => ovByDate.get(d) } };
}

// Lives in admin-period-dates.js; re-exported so its importers are unchanged.
export { formatDisplay };

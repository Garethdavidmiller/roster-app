// @ts-check
/**
 * admin-saved-changes.js — the Saved Changes list: what has been recorded, and un-recording it.
 *
 * A module of its own because its only edit is deletion: a different write path and failure mode from the grid's.
 *
 * ── THE ONE INVARIANT: IT MAY NOT CLAIM COMPLETENESS IT DOES NOT HAVE ──
 * "All staff" is answered from a cache that may hold only the selected member. `coversAllStaff()` is asked at RENDER
 * time, not merely at the toggle: if the load it starts fails or is still running, a later re-render would draw three
 * rows labelled "(all staff)", and a manager asking "has anyone else booked that week?" would act on a false no. The
 * same for ONE member: an empty list for a member never read is "loading" or "couldn't load", not "no changes".
 *
 * The renderers and permissions arrive through `initSavedChanges`, not imports, or there is a cycle.
 *
 * A DELETE THAT LOWERS AN ALLOWANCE ASKS FIRST, AS THE WEEK GRID DOES: deleting a worked Boxing Day takes back its
 * day in lieu, and can leave a balance below zero. Both controls ask `planAlDelete` (admin-al-week-save.js) and raise
 * the grid's over-allowance bar before deleting anything; "Save anyway" deletes. Unread clerks' figures warn that the
 * sheet could not be checked, and are asked again when they arrive (`recheck`, admin-confirm-bar.js).
 */

import { londonNow } from './date-format.js';
import { withoutOutrankedImports } from './override-utils.js';
import { teamMembers } from './roster-data.js';
import { auth, writeWithClaimRetry } from './firebase-client.js';
import { planAlDelete } from './admin-al-week-save.js';
import { figuresTrust, deleteYearsSaid } from './admin-al-projection.js';
import { TYPES } from './admin-shift-types.js';
import { DELETE_ANYWAY } from './admin-confirm-bar.js';
import { redrawInPlace } from './card-collapse.js';
import { savedChangeCardHtml, unreadListHtml, staleListHtml, emptyListHtml, nobodyChosenHtml, listCountText, monthLabel } from './admin-saved-changes-render.js';
import { getAllOverrides, landWrite, isTruncated, coversAllStaff, OVERRIDES_QUERY_CAP, loadOverrides, withManualDuplicates,
         asShown, deleteIfUnchanged, deleteChunks, staleDeleteVerdict, DELETE_REFUSED, deleteFailureLine, hasOverrideAuthorityFor, loadFailedFor,
         allowanceFiguresState, allowanceFiguresHeld } from './admin-override-store.js';
import { asksReload, setStatus, offerReload } from './status-text.js';
import { unconfirmedWriteLine, failureAdvice, SIGNED_OUT_LINE } from './claim-retry.js';
import { withSlowSaveNotice } from './slow-save.js';
import { withClearedDays } from './admin-own-write.js';
import { twoTap, disarmConfirm, focusStillWith } from './two-tap.js';   // shared with the Recorded-dates lists
import { holdFeedback, fadeFeedback } from './feedback-line.js';
import { noteOpened } from './overlay-tap.js';

const BULK_DELETE_CHUNK = 200;   // per transaction, under Firestore's 500

/**
 * Older duplicates cleared alongside: said, never silent. `where` names the day or days they were on (`_olderWhere`).
 * @param {number} n @param {string} [where]
 */
const _olderCopies = (n, where = 'that day') => n > 0 ? `, and ${n} earlier entr${n === 1 ? 'y' : 'ies'} for ${where}` : '';
/**
 * Which of a bulk delete's days its older copies were on: "for that day" about five days names none of them.
 * @param {Array<{ memberName?: string, date?: string }|undefined>} picked the rows ticked
 * @param {Array<{ memberName?: string, date?: string }|undefined>} older their older copies
 */
const _olderWhere = (picked, older) => {
    const days = (/** @type {Array<{ memberName?: string, date?: string }|undefined>} */ rs) => new Set(rs.map(r => `${r?.memberName}|${r?.date}`)).size;
    const pickedDays = days(picked), olderDays = days(older);
    return pickedDays <= 1 ? 'that day' : olderDays === pickedDays ? 'those days' : olderDays === 1 ? 'one of those days' : `${olderDays} of those days`;
};
/** Newest first, then by name, whichever path last touched the cache. @param {any} a @param {any} b */
const _newestFirst = (a, b) => (b.date || '').localeCompare(a.date || '')
    || (a.memberName || '').localeCompare(b.memberName || '') || String(a.id).localeCompare(String(b.id));
/** Why a bulk delete stopped part done: a later chunk found a changed row. */
const PART_REFUSED = asksReload('Someone else has changed one of them since your list loaded. Reload the page to see the latest.');
let _currentIsAdmin   = false;
let _currentIsManager = false;
/** @type {(e: MouseEvent) => void} */        let _onEditRow      = () => {};
/** @type {() => void} */                     let _onAfterSave    = () => {};
/** @type {(rows: any[]) => string[]} */      let _onOwnWrite     = () => [];
/** @type {(landed: import('./admin-undo.js').Landed, said: string) => void} */ let _offerUndo = () => {};
/** @type {(iso: string) => string} */        let formatDisplay   = (s) => s;
/** @type {<T>(write: () => Promise<T>) => Promise<T>} */ let _sendAlone = (write) => write();
/** The page's over-allowance bar; without it a delete asks nothing. `resume` is what "Save anyway" runs, `recheck` the
 *  question asked again on new figures (admin-confirm-bar.js).
 *  @type {((q: { msg: string, sub: string, yes?: string, resume: () => void, recheck: () => ({ headline: string, detail: string }|null) }) => void)|null} */
let _showALConfirm = null;

/** Delegated listeners are attached once per page life. */
let _wired = false;

/**
 * @param {object} deps
 * @param {boolean} deps.currentIsAdmin
 * @param {boolean} deps.currentIsManager
 * @param {(e: MouseEvent) => void} deps.onEditRow
 * @param {() => void} deps.onAfterSave
 * @param {(rows: any[]) => string[]} deps.onOwnWrite `syncWeekAfterOwnWrite`: the days whose staged change it cleared
 * @param {(iso: string) => string} deps.formatDate
 * @param {typeof _sendAlone} deps.sendAlone the page's one write at a time (admin-week-editor.js)
 * @param {typeof _showALConfirm} [deps.showALConfirm]
 * @param {typeof _offerUndo} [deps.offerUndo] says it at the foot, with its Undo (admin-undo.js)
 * @returns {void}
 */
export function initSavedChanges(deps) {
    ({ currentIsAdmin: _currentIsAdmin, currentIsManager: _currentIsManager, onEditRow: _onEditRow, onAfterSave: _onAfterSave, onOwnWrite: _onOwnWrite,
        formatDate: formatDisplay } = deps);
    _sendAlone        = deps.sendAlone ?? _sendAlone;
    _offerUndo        = deps.offerUndo ?? _offerUndo;
    _showALConfirm    = deps.showALConfirm ?? null;
    // Deps every time; wiring once: a second attach would make one tap of the two-tap Delete arm AND execute.
    if (_wired) return;
    _wired = true;
    _initOverridesTable();
}

/**
 * Clear "show all staff" and re-render, when the selected member changes. The month filter starts again from the
 * role's default, or one member with nothing this month leaves every later one on "All months".
 */
export function resetTableMemberFilter() {
    _tableShowAllOverrides = false;
    const filter = document.getElementById('overridesMonthFilter');
    if (filter) delete filter.dataset.initialized;
    renderTable();
}

/** Whether the list is showing every member rather than the selected one. */
let _tableShowAllOverrides = false;

const _mayViewAll = () => _currentIsAdmin || _currentIsManager;   // every member's rows, never self-service

/** The "All staff" button, for whoever may view all, with NOBODY chosen too: it is the only way there and back.
 *  @param {string|undefined} selectedMember @param {boolean} showAll */
function _drawAllStaffButton(selectedMember, showAll) {
    const showAllBtn = document.getElementById('showAllOverridesBtn');
    if (!showAllBtn) return;
    showAllBtn.hidden = !_mayViewAll();
    showAllBtn.textContent = !showAll ? 'All staff' : selectedMember ? 'This person only' : 'Close all staff';
}

/** The months these rows fall in, newest first, the chosen one kept, or the role's default on a new list.
 *  @param {HTMLSelectElement} overridesMonthFilter @param {any[]} memberRows @returns {string} the month now chosen, '' for all */
function _rebuildMonthFilter(overridesMonthFilter, memberRows) {
    const months = [...new Set(memberRows.map(o => (o.date || '').substring(0, 7)))]
        .filter(Boolean).sort((a, b) => b.localeCompare(a));
    const isFirstRender = !overridesMonthFilter.dataset.initialized;
    const today         = londonNow();
    const currentMonth  = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`;
    // Self-service staff check FUTURE leave, so start on "All months"; admin and managers on this month.
    const defaultMonth  = _mayViewAll() ? currentMonth : '';
    const prevValue     = isFirstRender ? defaultMonth : overridesMonthFilter.value;
    overridesMonthFilter.dataset.initialized = '1';
    overridesMonthFilter.innerHTML = '<option value="">All months</option>';
    months.forEach(ym => {
        const opt    = document.createElement('option');
        opt.value    = ym;
        opt.textContent = monthLabel(ym);
        if (ym === prevValue) opt.selected = true;
        overridesMonthFilter.appendChild(opt);
    });
    return overridesMonthFilter.value || '';
}

/** One card per row, the ticks put back by id; returns how many were.
 *  @param {HTMLElement|null} tableBody @param {any[]} rows @param {Set<string>} ticked */
function _drawCards(tableBody, rows, ticked) {
    if (!tableBody) return 0;
    redrawInPlace(tableBody, () => {
        tableBody.innerHTML = '';
        rows.forEach(o => {
            const card = Object.assign(document.createElement('div'), { className: 'override-card' });
            card.dataset.type = o.type || '';   // so a design can draw the change in its kind's colour
            card.innerHTML = savedChangeCardHtml(o, formatDisplay);
            tableBody.appendChild(card);
        });
    });
    if (!ticked.size) return 0;
    const back = /** @type {HTMLInputElement[]} */ ([...tableBody.querySelectorAll('.row-select')]).filter(box => ticked.has(box.dataset.id ?? ''));
    back.forEach(box => { box.checked = true; });
    return back.length;
}

/** Draws the Saved Changes table from the cache: the selected member (or all staff) and the month filter. */
export function renderTable() {
    const tableBody            = document.getElementById('overrideTableBody');
    const overridesMonthFilter = /** @type {HTMLSelectElement|null} */ (document.getElementById('overridesMonthFilter'));
    const selectedMember       = /** @type {HTMLSelectElement|null} */ (document.getElementById('fieldMember'))?.value;
    const say = (/** @type {string} */ id, /** @type {string} */ text) => { const el = document.getElementById(id); if (el) el.textContent = text; };
    // THE TICKS GO WITH THE RECORDS: this runs whenever a load or write lands, and must not throw away a selection or
    // an armed "Delete N?". Re-ticked by id; armed only if all came back.
    const ticked = new Set(/** @type {HTMLElement[]} */ ([...(tableBody?.querySelectorAll('.row-select:checked') ?? [])]).map(cb => cb.dataset.id ?? ''));
    const drawNoRows = (/** @type {string} */ html) => { if (tableBody) tableBody.innerHTML = html; _updateBulkDeleteVisibility(ticked.size > 0); };
    // The header's invariant: `coversAllStaff()` is the LIST's question; `hasOverrideAuthorityFor` every WRITE's.
    const showAll      = _tableShowAllOverrides && coversAllStaff();
    // NOBODY CHOSEN IS NOT "NO CHANGES": a manager's page opens so (applyPermissions, admin-app.js).
    if (!showAll && !selectedMember) {
        _drawAllStaffButton(selectedMember, false);
        say('listCount', ''); say('overridesCountChip', '');
        drawNoRows(nobodyChosenHtml(_mayViewAll()));
        return;
    }
    // One member on screen is named once, at the top.
    const memberFilter = showAll ? '' : (selectedMember || '');
    if (memberFilter) tableBody?.classList.add('oc-single-member'); else tableBody?.classList.remove('oc-single-member');
    // One row a day: a PDF entry under a hand change is not in force, and comes back to the list when that change goes.
    const memberRows   = withoutOutrankedImports(getAllOverrides().filter(o => !memberFilter || o.memberName === memberFilter)).sort(_newestFirst);
    _drawAllStaffButton(selectedMember, showAll);
    // NOT READ IS NOT "NO CHANGES", and before the month filter, which would take its default from nothing. Rows a
    // capped all-staff read left are still listed, under the cap note.
    const unread = !!memberFilter && !hasOverrideAuthorityFor(memberFilter);
    if (unread && !memberRows.length) {
        const failed = loadFailedFor(memberFilter);
        say('listCount', failed ? 'Error' : 'Loading…');
        say('overridesCountChip', '');
        drawNoRows(unreadListHtml(failed));
        return;
    }

    const monthFilter = overridesMonthFilter ? _rebuildMonthFilter(overridesMonthFilter, memberRows) : '';
    const rows = memberRows.filter(o => !monthFilter || (o.date || '').startsWith(monthFilter));
    // The cap note only on a list the CAPPED read drew: a member's own read is complete.
    const capped = isTruncated() && (!memberFilter || unread);
    say('listCount', listCountText(rows.length, showAll, capped ? OVERRIDES_QUERY_CAP : 0));
    // Header chip: empty at zero (:empty hides it), "+" when capped.
    say('overridesCountChip', rows.length ? String(rows.length) + (capped ? '+' : '') : '');

    const stale = memberFilter && loadFailedFor(memberFilter) === 'error' ? staleListHtml(false) : '';   // read before, and its re-read failed
    if (!rows.length) { drawNoRows(stale + emptyListHtml(memberFilter)); return; }
    const kept = _drawCards(tableBody, rows, ticked);
    if (stale) tableBody?.insertAdjacentHTML('afterbegin', stale);
    _updateBulkDeleteVisibility(kept !== ticked.size);
}

/** The bulk toolbar after the ticks changed. @param {boolean} [disarm] false only when the very same rows are ticked */
function _updateBulkDeleteVisibility(disarm = true) {
    const tableBody          = document.getElementById('overrideTableBody');
    const bulkDeleteBtn      = document.getElementById('bulkDeleteBtn');
    const selectAllOverrides = /** @type {HTMLInputElement|null} */ (document.getElementById('selectAllOverrides'));
    const checkedCount = tableBody?.querySelectorAll('.row-select:checked').length ?? 0;
    if (bulkDeleteBtn) { bulkDeleteBtn.style.display = checkedCount > 0 ? 'inline-block' : 'none'; if (disarm && bulkDeleteBtn.classList.contains('confirming')) disarmConfirm(bulkDeleteBtn, 'Delete selected'); }   // a changed selection disarms
    if (selectAllOverrides) {
        const total = tableBody?.querySelectorAll('.row-select').length ?? 0;
        const label = selectAllOverrides.closest('label');
        if (label) label.hidden = total === 0;   // nothing listed, nothing to select
        selectAllOverrides.checked       = total > 0 && checkedCount === total;
        selectAllOverrides.indeterminate = checkedCount > 0 && checkedCount < total;
    }
}

/** Every write to `#listFeedback`: ONE fade per line, cancelled by each new message, so one delete's fade never takes
 *  down the next one's refusal. @param {string} text @param {'success'|'error'} kind @param {number} [fade] and the foot says it too: heard once */
function _sayList(text, kind, fade = 0) {
    const el = document.getElementById('listFeedback');
    if (!el) return;
    holdFeedback(el);
    el.setAttribute('aria-live', fade ? 'off' : 'polite');
    setStatus(el, text); offerReload(el);
    el.className = `list-feedback ${kind}`;
    if (fade) fadeFeedback(el, 'list-feedback', fade);
}

/** A delete rebuilt the list under the focused control: focus the ✕ now in its place, or the line saying what
 *  happened, never <body>. @param {number} pos */
function _refocusAfterDelete(pos) {
    const left = [...(document.getElementById('overrideTableBody')?.querySelectorAll('.btn-delete') ?? [])];
    /** @type {any} */ (left[Math.min(pos, left.length - 1)] ?? document.getElementById('listFeedback'))?.focus();
}

/** The over-allowance question a delete of `rows` (as shown) owes, or null (header). On the figures held NOW, so it is
 *  also the bar's re-check. @param {any[]} rows */
const _deleteOverage = (rows) => planAlDelete({ rows, members: teamMembers, overrides: getAllOverrides(), isRead: hasOverrideAuthorityFor,
    ...figuresTrust({ state: allowanceFiguresState, held: allowanceFiguresHeld }) });

/** …and what it does to each year's leave, said after what went (`deleteYearsSaid`). @param {any[]} rows @param {string} [lead] */
const _yearsMoved = (rows, lead) => deleteYearsSaid({ rows, members: teamMembers, overrides: getAllOverrides(), isRead: hasOverrideAuthorityFor }, lead);

/** A delete has landed: the list and the week follow it, then `_onAfterSave`, which asks whether anything is still staged.
 *  @param {string[]} ids @param {any[]} shown the records deleted @param {string} [said] how a whole delete is said, with
 *  its Undo: gone in 6 seconds unless a change it cleared is named @param {Set<string>} [goneFirst] somebody else's deletes, not the Undo's @returns {string[]} the days whose staged change went */
function _landDelete(ids, shown, said, goneFirst = new Set()) {
    /** @type {string[]} */ const cleared = [];
    landWrite([], ids, () => { renderTable(); cleared.push(..._onOwnWrite(shown)); _onAfterSave(); });
    if (said) { _sayList(withClearedDays(said, cleared), 'success', cleared.length ? 0 : 6000); _offerUndo({ removed: shown.filter(o => !goneFirst.has(o?.id)) }, said); }
    return cleared;
}

/** @param {MouseEvent} e */
async function _handleDelete(e) {
    const btn     = /** @type {HTMLButtonElement|null} */ (/** @type {Element} */ (e.target).closest('.btn-delete'));
    if (!btn) return;
    if (!twoTap(btn, 'Delete?', '✕')) return;   // arms, or the same gesture's second tap (two-tap.js)
    await _deleteRow(btn, false);
}

/**
 * One row's delete. `confirmed` when "Save anyway" answered its question, carrying what was on screen at the FIRST
 * press, so the answer deletes what it was asked about and a colleague's change since is still refused.
 * @param {HTMLButtonElement} btn @param {boolean} confirmed @param {{ ids: string[], shown: any[] }} [atPress]
 */
async function _deleteRow(btn, confirmed, atPress) {
    // Say so, not "check your connection".
    if (!auth.currentUser) { disarmConfirm(btn, '✕'); _sayList(`⚠ ${SIGNED_OUT_LINE}`, 'error'); return; }
    // The row AND any older manual copy of the day, or the older resurfaces. One transaction.
    const ids = atPress?.ids ?? [...withManualDuplicates([btn.dataset.id ?? ''])];
    const shown = atPress?.shown ?? asShown(ids);   // what the transaction compares the server with
    const deleted = shown.find(o => o.id === btn.dataset.id);   // as pressed: a load since may have dropped it
    const years = _yearsMoved(shown, deleted?.type === 'annual_leave' ? '' : undefined);   // before anything goes
    const overage = confirmed || !_showALConfirm ? null : _deleteOverage(shown);
    if (overage && _showALConfirm) {
        disarmConfirm(btn, '✕');
        btn.focus?.();   // the bar's Cancel goes back to the focused element
        _showALConfirm({ msg: overage.headline, sub: overage.detail, yes: DELETE_ANYWAY, resume: () => _deleteRow(btn, true, { ids, shown }), recheck: () => _deleteOverage(shown) });
        return;
    }
    // "Save anyway" had focus and its bar goes: focus follows the delete, as from the ✕.
    const hadFocus = confirmed || document.activeElement === btn;
    const pos = [...(document.getElementById('overrideTableBody')?.querySelectorAll('.btn-delete') ?? [])].indexOf(btn);
    btn.disabled = true;
    btn.textContent = '…';
    try {
        // Compared and deleted in ONE transaction, so a colleague's edit cannot land between.
        const goneFirst = await _sendAlone(() => withSlowSaveNotice(writeWithClaimRetry(() => deleteIfUnchanged(shown)), { held: false }));
        const what = deleted ? ` ${formatDisplay(deleted.date)} (${TYPES[deleted.type]?.label ?? deleted.type}) for ${deleted.memberName}` : '';
        _landDelete(ids, shown, `✓ Deleted${what}${_olderCopies(ids.length - 1)}${years}`, goneFirst);
        if (hadFocus && focusStillWith(btn)) _refocusAfterDelete(pos);
    } catch (err) {
        console.error('[Admin] Delete failed:', err);
        btn.disabled = false;
        disarmConfirm(btn, '✕');
        if (hadFocus && focusStillWith(btn)) btn.focus();
        _sayList(deleteFailureLine(err, 'Couldn’t delete', deleted?.memberName), 'error');
    }
}

function _initOverridesTable() {
    const selectAllOverrides = /** @type {HTMLInputElement|null} */ (document.getElementById('selectAllOverrides'));
    const bulkDeleteBtn      = /** @type {HTMLButtonElement|null} */ (document.getElementById('bulkDeleteBtn'));
    const overridesMonthFilter = document.getElementById('overridesMonthFilter');
    const fieldMember        = /** @type {HTMLSelectElement|null} */ (document.getElementById('fieldMember'));

    // Delegated: one listener per event type, not one per row per render.
    const tableBody = document.getElementById('overrideTableBody');
    if (tableBody) {
        tableBody.addEventListener('click', (e) => {
            const target = /** @type {Element} */ (e.target);
            if (target.closest('.btn-delete')) return _handleDelete(e);
            if (target.closest('.btn-edit'))   return _onEditRow(e);
            // Try again: everybody, or the member on screen NOW — never the default, which after All staff is everybody. The keyboard to the list: the button goes.
            const again = /** @type {HTMLElement|null} */ (target.closest('[data-retry]'));
            if (again) { if (document.activeElement === again) { tableBody.tabIndex = -1; tableBody.focus({ preventScroll: true }); } loadOverrides({ everyone: again.dataset.retry === 'everyone', member: fieldMember?.value ?? '' }); }
        });
        tableBody.addEventListener('change', (e) => {
            if (/** @type {Element} */ (e.target).closest('.row-select')) _updateBulkDeleteVisibility();
        });
    }

    if (selectAllOverrides) {
        selectAllOverrides.addEventListener('change', () => {
            document.getElementById('overrideTableBody')?.querySelectorAll('.row-select')
                .forEach(cb => { /** @type {HTMLInputElement} */ (cb).checked = selectAllOverrides.checked; });
            _updateBulkDeleteVisibility();
        });
    }

    if (bulkDeleteBtn) {
        bulkDeleteBtn.addEventListener('click', async () => {
            const checkedRows = /** @type {HTMLElement[]} */ ([...(document.getElementById('overrideTableBody')?.querySelectorAll('.row-select:checked') ?? [])]);
            if (!checkedRows.length) return;
            const picked = checkedRows.map(cb => /** @type {HTMLElement} */ (cb).dataset.id ?? '');

            // Two-tap confirm, ARMED FOR THIS SELECTION: the count asked about is the count deleted.
            if (!twoTap(bulkDeleteBtn, `Delete ${picked.length}?`, 'Delete selected',
                `Confirm delete ${picked.length} selected change${picked.length !== 1 ? 's' : ''}`, picked.join('|'))) return;
            disarmConfirm(bulkDeleteBtn, 'Delete selected');   // name and class back before "Deleting…"
            await _bulkDelete(bulkDeleteBtn, picked, false);
        });
    }

    /** The ticked rows' delete, as `_deleteRow`.
     *  @param {HTMLButtonElement} bulkDeleteBtn @param {string[]} picked @param {boolean} confirmed
     *  @param {{ chunks: string[][], shown: Map<string, any> }} [atPress] */
    async function _bulkDelete(bulkDeleteBtn, picked, confirmed, atPress) {
        if (!auth.currentUser) {   // as the single delete
            _sayList(`⚠ ${SIGNED_OUT_LINE}`, 'error');
            return;
        }
        const chunks = atPress?.chunks ?? deleteChunks(picked, BULK_DELETE_CHUNK), ids = chunks.flat();   // with their older copies, a day never split
        const shown = atPress?.shown ?? new Map(asShown(ids).map((r, i) => [ids[i], r]));
        const overage = confirmed || !_showALConfirm ? null : _deleteOverage([...shown.values()]), years = _yearsMoved([...shown.values()]);
        if (overage && _showALConfirm) {
            bulkDeleteBtn.focus?.();   // what the bar's Cancel goes back to
            _showALConfirm({ msg: overage.headline, sub: overage.detail, yes: DELETE_ANYWAY, resume: () => _bulkDelete(bulkDeleteBtn, picked, true, { chunks, shown }),
                recheck: () => _deleteOverage([...shown.values()]) });
            return;
        }

        // Focus, if it was here, goes to what happened, or back here when nothing went.
        const hadFocus = confirmed || document.activeElement === bulkDeleteBtn;
        /** @type {HTMLElement|null|undefined} */ let refocus;
        bulkDeleteBtn.disabled = true;
        bulkDeleteBtn.textContent = `Deleting ${picked.length}…`;
        /** @type {string[]} */
        const committed = [], /** @type {Set<string>} */ goneFirst = new Set(); let landed = 0;   // ids, and whole chunks, already deleted
        try {
            // Re-runnable, resuming after the chunks committed. Each chunk is ONE transaction, and several are first
            // checked WHOLE, so only an edit racing the chunks can leave it part done.
            await _sendAlone(() => withSlowSaveNotice(writeWithClaimRetry(async () => {
                const stale = chunks.length > 1 && !landed ? await staleDeleteVerdict([...shown.values()]) : null;
                if (stale) throw Object.assign(new Error(stale), { code: DELETE_REFUSED, line: stale });
                for (const chunk of chunks.slice(landed)) {
                    (await deleteIfUnchanged(chunk.map(id => shown.get(id)))).forEach(id => goneFirst.add(id));
                    committed.push(...chunk); landed++;
                }
            }), { batched: chunks.length > 1, held: false }));
            const older = ids.filter(id => !picked.includes(id)).map(id => shown.get(id));
            _landDelete(ids, [...shown.values()], `✓ Deleted ${picked.length} saved change${picked.length !== 1 ? 's' : ''}${_olderCopies(older.length,
                _olderWhere(picked.map(id => shown.get(id)), older))}${years}`, goneFirst);
            refocus = document.getElementById('listFeedback');
        } catch (err) {
            console.error('[Admin] Bulk delete failed:', err);
            /** @type {string[]} */ let cleared = [];   // the week follows what did land
            if (committed.length) cleared = _landDelete(committed, committed.map(id => shown.get(id)));
            const refused = /** @type {{ code?: string }|null|undefined} */ (err)?.code === DELETE_REFUSED, cause = refused ? PART_REFUSED : failureAdvice(err);   // said for where the fix is (claim-retry.js)
            const unsure = unconfirmedWriteLine(err, 'this delete', 'Saved Changes'), people = new Set([...shown.values()].map(r => r?.memberName));
            // AN UNKNOWN OUTCOME FIRST (it may still land), then PART DONE (a refusal says "nothing was deleted"),
            // then the wording every delete shares.
            _sayList(withClearedDays(committed.length && !unsure
                ? `⚠ Deleted ${picked.filter(id => committed.includes(id)).length} of ${picked.length} before it stopped — the rest are still listed. ${cause[0].toUpperCase()}${cause.slice(1)}`
                : deleteFailureLine(err, 'Couldn’t delete those changes', people.size === 1 ? [...people][0] : ''), cleared), 'error');
            refocus = committed.length ? document.getElementById('listFeedback') : bulkDeleteBtn;
        } finally {
            // RESTORE THE LABEL ON EVERY PATH: no re-render replaces this button. Its VISIBILITY is renderTable's.
            bulkDeleteBtn.disabled = false;
            disarmConfirm(bulkDeleteBtn, 'Delete selected');
        }
        if (hadFocus && focusStillWith(bulkDeleteBtn)) refocus?.focus();
    }

    overridesMonthFilter?.addEventListener('change', renderTable);

    document.getElementById('showAllOverridesBtn')?.addEventListener('click', () => {
        if (!_mayViewAll()) return;  // defence-in-depth: self-service can't view all staff
        noteOpened();   // it now does the opposite: a double tap is one answer (overlay-tap.js)
        // Flip the state the button SHOWS, never the flag alone: a failed or unfinished all-staff read leaves the
        // flag on under an "All staff" label, and the manager's first tap would do nothing.
        const showingAll = _tableShowAllOverrides && coversAllStaff();
        _tableShowAllOverrides = !showingAll;
        // TURNING IT ON NEEDS A FULL READ: the cache holds only the members picked so far.
        if (_tableShowAllOverrides && !coversAllStaff()) {
            loadOverrides({ everyone: true });   // renders on completion, and shows its own retry on failure
            return;
        }
        renderTable();
    });
}

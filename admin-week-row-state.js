// @ts-check
/**
 * admin-week-row-state.js — WHAT A WEEK-GRID ROW LOOKS LIKE IN EACH OF ITS STATES.
 *
 * Owns: turning one `.day-row` on and off; drawing it from its saved record (`prefillRow`) and remembering which
 * record that was (`drawnRecords`, `drawnDays`); keeping in step with its type the RDW warning, the Spare submenu
 * mode, the rest-day warning (`_syncAlSwap`), the rest-day Shift hint and the overwrite badge; and a row's staged
 * state AS DATA: `isStagedRow` (the one test of "is this row staged?") and the reading and putting back of a kept
 * draft's rows (`readWeekDraft` / `applyWeekDraft`, unsaved-draft.js).
 * Does NOT own: which rows exist, which week is shown, the bulk bar, the draft's storage, or any save.
 * A new per-row control that a save reads must be read and put back here too, or a restored draft silently drops it.
 *
 * NO INJECTED DEPENDENCIES: every function takes a row element and reads the DOM under it, over pure imports. If
 * something here starts needing the editor's state or services, it belongs elsewhere.
 */

import { TYPES } from './admin-shift-types.js';
import { parseOtherValue, OTHER_FLAVOURS } from './override-utils.js';
import { setStatus } from './status-text.js';
import { keptRecord, sameKeptRecord } from './override-compare.js';

/**
 * The saved record each row was DRAWN from. A load landing while edits are staged updates the cache and leaves the
 * grid alone, so the cache can hold a colleague's newer record: a removal compared with the cache would delete it. It
 * is compared with what its row SHOWED.
 * @type {WeakMap<Element, any>}
 */
const _drawnFrom = new WeakMap();

/**
 * id → the saved record each row was drawn from: what a staged removal is compared with before it deletes anything
 * (executeSave). A row drawn from nothing is absent.
 * @param {HTMLElement|null} grid
 * @returns {Map<string, any>}
 */
export function drawnRecords(grid) {
    /** @type {Map<string, any>} */
    const out = new Map();
    grid?.querySelectorAll('.day-row').forEach(r => {
        const rec = _drawnFrom.get(r);
        if (rec?.id) out.set(rec.id, rec);
    });
    return out;
}

/**
 * date → the saved record each row was drawn from, or null for a row drawn from nothing: what a day a save WRITES is
 * compared with (`commitChecked`, admin-override-store.js). A date with no row is absent, so "showed nothing" and
 * "not on screen" stay different answers.
 * @param {HTMLElement|null} grid
 * @returns {Map<string, any>}
 */
export function drawnDays(grid) {
    /** @type {Map<string, any>} */
    const out = new Map();
    grid?.querySelectorAll('.day-row').forEach(r => {
        const date = /** @type {HTMLElement} */ (r).dataset?.date;
        if (date) out.set(date, _drawnFrom.get(r) ?? null);
    });
    return out;
}

/**
 * A REFUSED DAY, PUT RIGHT SINCE, here or in Saved Changes, IS NOT REFUSED: its red goes, and with the last red day the sentence that said why. Left up,
 * "Can’t save…" stood beside "You’re about to change 1 day". Save asks it all again.
 * @param {HTMLElement} row
 * @returns {boolean} was it red, and the last one?
 */
export function letOffRefusal(row) {
    if (!row.classList.contains('row-error')) return false;
    row.classList.remove('row-error');
    return !row.parentElement?.querySelector('.day-row.row-error');
}

/**
 * A base shift in a manager's words: an Other day by its full word ("Training", with any times), a spare day as
 * "Spare", a time as itself. Never the raw code: "Originally rostered TRG" means nothing to a manager.
 * @param {string} baseShift
 * @returns {string}
 */
export function rosteredWords(baseShift) {
    const other = parseOtherValue(baseShift);
    if (!other) return baseShift === 'SPARE' ? 'Spare' : baseShift;
    const word = OTHER_FLAVOURS[other.flavour]?.full ?? other.flavour;
    return other.time ? `${word} ${other.time}` : word;
}

/**
 * Show the "originally rostered" warning only when the RDW tick is ON for a day whose base roster is NOT a rest day
 * (owner decision: allow it, as the admin may know the roster is wrong, but say plainly that a rostered shift is
 * being paid as RDW). On a rest day the tick is the normal state.
 * @param {HTMLElement} row
 */
export function _syncOtherRdwWarn(row) {
    const warn = /** @type {HTMLElement|null} */ (row.querySelector('.other-rdw-warn'));
    if (!warn) return;
    const cb = /** @type {HTMLInputElement|null} */ (row.querySelector('.other-rdw-cb'));
    const optsVisible = !(/** @type {HTMLElement|null} */ (row.querySelector('.other-opts'))?.hidden);
    warn.hidden = !(optsVisible && cb?.checked && row.dataset.baseIsRd !== '1');
}

/**
 * Reflect a "Spare" choice inside the Other submenu: a fixed placeholder, no RDW, no times. `.fixed-type` hides the
 * times (and shows "No time needed"), `.other-spare` the RDW tick and hint; any other flavour clears both. The
 * collector writes it as a `spare_shift`/'SPARE' override.
 * @param {HTMLElement} row
 */
export function _syncOtherSpareMode(row) {
    const spareActive = !!row.querySelector('.other-flavour-btn.active[data-flavour="SPARE"]');
    row.classList.toggle('other-spare', spareActive);
    row.classList.toggle('fixed-type',  spareActive);
    const s = /** @type {HTMLInputElement|null} */ (row.querySelector('.day-start'));
    const e = /** @type {HTMLInputElement|null} */ (row.querySelector('.day-end'));
    if (s) s.tabIndex = spareActive ? -1 : 0;
    if (e) e.tabIndex = spareActive ? -1 : 0;
    _syncOtherRdwWarn(row);
}

/**
 * @param {HTMLElement} row
 * @param {HTMLInputElement|null} checkbox
 * @param {NodeListOf<Element>} pills
 * @param {HTMLInputElement|null} startEl
 * @param {HTMLInputElement|null} endEl
 * @param {string} type
 */
export function _activateRow(row, checkbox, pills, startEl, endEl, type) {
    if (checkbox) checkbox.checked = true;
    row.classList.add('active');
    row.classList.remove('selected');
    pills.forEach(p => {
        const on = (/** @type {HTMLElement} */ (p)).dataset.type === type;
        p.classList.toggle('active', on);
        p.setAttribute('aria-pressed', String(on));
    });
    _offAgainUnlessHeld(pills);
    if (TYPES[type]?.fixed) {
        row.classList.add('fixed-type');
        if (startEl) startEl.tabIndex = -1;
        if (endEl) endEl.tabIndex = -1;
    } else {
        row.classList.remove('fixed-type');
        if (startEl) startEl.tabIndex = 0;
        if (endEl) endEl.tabIndex = 0;
    }
    row.classList.remove('other-spare');   // clear any stale Spare mode
    row.dataset.type = type;
    // The Other options show only while the Other pill is active. The RDW tick pre-ticks when the base roster is a
    // rest day (OTHER_DAYS.md decision 8). On BOTH the pill and bulk-apply paths.
    const otherOpts = /** @type {HTMLElement|null} */ (row.querySelector('.other-opts'));
    if (otherOpts) {
        otherOpts.hidden = type !== 'other';
        if (type === 'other') {
            const cb = /** @type {HTMLInputElement|null} */ (row.querySelector('.other-rdw-cb'));
            if (cb && row.dataset.baseIsRd === '1') cb.checked = true;
            // An ordinary Sunday offers Spare alone: one choice is pressed, not asked for.
            const spare = row.dataset.spareOnly === '1' && !row.querySelector('.other-flavour-btn.active')
                ? row.querySelector('.other-flavour-btn[data-flavour="SPARE"]') : null;
            if (spare) { spare.classList.add('active'); spare.setAttribute('aria-pressed', 'true'); }
        }
        _syncOtherRdwWarn(row);
        // Re-selecting Other must re-apply a Spare chip still active, as `other-spare` was just removed: times and
        // the RDW tick would show on a row the collector saves as Spare.
        if (type === 'other') _syncOtherSpareMode(row);
    }
    _syncRdHint(row);
    _syncAlSwap(row);
    _syncOverwriteBadge(row);
}

/**
 * The rest-day warning (owner decision) follows the row on EVERY path: the pill, bulk apply, the checkbox and the
 * bulk tick buttons. Left to the pill alone, bulk-applied leave on a rest day is refused at Save with the question
 * hidden. Shown for staged leave on a day `restDayLeaveDates` warns about; hidden AND cleared otherwise, because a
 * stale acceptance would charge the next pick. A prefilled row is not being booked, so it is not warned. Bulk-applied
 * leave shows it UNACCEPTED: the bulk bar cannot accept it for them.
 * @param {HTMLElement} row
 */
export function _syncAlSwap(row) {
    const box = /** @type {HTMLElement|null} */ (row.querySelector('.col-al-swap'));
    if (!box) return;
    const ask = row.dataset.type === 'annual_leave' && row.dataset.alSwapAsk === '1'
        && !row.classList.contains('prefilled-existing');
    box.hidden = !ask;
    if (ask) return;
    delete row.dataset.alSwap;
    row.querySelectorAll('.al-swap-btn').forEach(b => b.setAttribute('aria-pressed', 'false'));
}

/** Put the warning up on a day found to be a rest day only since its row was drawn (the record that settled it has gone), or the line
 *  beside Save, and Save, would name a button nobody could see. @param {HTMLElement} row */
export function warnRestDay(row) {
    row.dataset.alSwapAsk = '1';
    _syncAlSwap(row);
}

/**
 * The rest-day Shift hint follows the row on EVERY path, as the warning above does (owner decision). Shown for a
 * STAGED Shift on a base rest day; a prefilled row is not being changed, so it is not hinted.
 * @param {HTMLElement} row
 */
function _syncRdHint(row) {
    const hint = /** @type {HTMLElement|null} */ (row.querySelector('.col-rd-hint'));
    if (hint) hint.hidden = !(row.dataset.type === 'shift' && row.dataset.baseIsRd === '1' && !row.classList.contains('prefilled-existing'));
}

/**
 * Sync a row's overwrite badge to its state, relative to the record it was loaded with:
 *   • untouched prefill → "✓ Saved"
 *   • a type staged → "⚠ Updating", overwrites the saved one on Save
 *   • type taken away → "⚠ Removing", deletes it on Save
 * No-op on rows with no saved record (no .overwrite-badge).
 * @param {HTMLElement} row
 */
export function _syncOverwriteBadge(row) {
    const badge = row.querySelector('.overwrite-badge');
    if (!badge) return;
    // setStatus, not a bare assignment, which would announce "warning sign Updating": the glyph sits in an
    // `aria-hidden` span.
    setStatus(badge, row.classList.contains('prefilled-existing') ? '✓ Saved'
        : row.dataset.type ? '⚠ Updating'
        : '⚠ Removing');
}

// ── A SAVED RECORD THE DAY NO LONGER TAKES CAN STILL BE REMOVED (owner decision) ──
// A record saved before a day refused its type (a Spare on Boxing Day, a legacy Sunday leave) sits under a pill
// `restrictDayPills` turned OFF, so selecting its type again would do nothing. The held pill is on for that ONE act:
// pressed, it clears the row, and once it is not the row's type it is off again, so it can never be picked afresh, a
// kept draft cannot put a choice back on it (`applyRowDraft`), and on 25/26 December the Other chips behind it are
// off too. Editing the record's times is still possible: Save's day rules answer that. The reason stays on the pill.

/** Turn the held record's own pill back on, if the day has it off, so selecting it again removes it.
 *  @param {NodeListOf<Element>} pills */
function _onToRemove(pills) {
    pills.forEach(el => {
        const p = /** @type {HTMLButtonElement} */ (el);
        if (!p.classList.contains('active') || !p.disabled) return;
        p.dataset.offLabel = p.getAttribute('aria-label') ?? '';
        p.dataset.removeOnly = '1';
        p.disabled = false;
        p.setAttribute('aria-label', `${p.dataset.offLabel}. Saved here before — select to remove it`);
    });
}

/** A pill turned on only to remove a record goes back off once it is not the row's type.
 *  @param {NodeListOf<Element>} pills */
function _offAgainUnlessHeld(pills) {
    pills.forEach(el => {
        const p = /** @type {HTMLButtonElement} */ (el);
        if (p.dataset.removeOnly !== '1' || p.classList.contains('active')) return;
        p.disabled = true;
        p.setAttribute('aria-label', p.dataset.offLabel ?? '');
        delete p.dataset.removeOnly;
        delete p.dataset.offLabel;
    });
}

/**
 * Draw a row as its saved record puts it (type, Other flavour, RDW tick, times), marked as an untouched prefill, from
 * a clean row, so it also puts back a row edited since. A Spare record shows as Other → Spare. An Other day is read
 * through its grammar: a naive `value.split('-')` would shred 'TRG RDW 08:00-16:00'.
 *
 * UNTICKED (owner decision): a tick means the manager chose the day for "Apply to ticked days" on this visit. Opened
 * ticked, Apply would re-type a saved change unasked.
 * @param {HTMLElement} row
 * @param {{ id?: string, type: string, value?: string }} existing  the record that wins the day
 */
export function prefillRow(row, existing) {
    _drawnFrom.set(row, existing);
    const checkbox = /** @type {HTMLInputElement|null} */ (row.querySelector('.day-cb'));
    const pills    = row.querySelectorAll('.type-pill-btn');
    const startEl  = /** @type {HTMLInputElement|null} */ (row.querySelector('.day-start'));
    const endEl    = /** @type {HTMLInputElement|null} */ (row.querySelector('.day-end'));
    const isSpare  = existing.type === 'spare_shift';
    const meta     = TYPES[isSpare ? 'other' : existing.type];
    _deactivateRow(row, checkbox, pills, startEl, endEl);
    _activateRow(row, checkbox, pills, startEl, endEl, isSpare ? 'other' : existing.type);
    _onToRemove(pills);
    if (checkbox) checkbox.checked = false;
    row.classList.add('prefilled-existing');
    _syncRdHint(row);         // not being changed: no hint
    _syncAlSwap(row);         // not being booked: not asked
    _syncOverwriteBadge(row); // untouched → "✓ Saved"
    const other   = existing.type === 'other' ? parseOtherValue(existing.value) : null;
    const flavour = isSpare ? 'SPARE' : other?.flavour;
    if (flavour) row.querySelectorAll('.other-flavour-btn').forEach(b => {
        const on = /** @type {HTMLElement} */ (b).dataset.flavour === flavour;
        b.classList.toggle('active', on);
        b.setAttribute('aria-pressed', String(on));
    });
    // Any flavour but Spare must SHOW the RDW tick and times: on a Spare-only day, activating Other pressed Spare
    // before this flavour was drawn.
    if (flavour) _syncOtherSpareMode(row);
    if (other) {
        const cb = /** @type {HTMLInputElement|null} */ (row.querySelector('.other-rdw-cb'));
        if (cb && !cb.disabled) cb.checked = other.rdw;
        _syncOtherRdwWarn(row);
    }
    const time = other ? other.time
        : meta && !meta.fixed && existing.value && existing.value.includes('-') ? existing.value : null;
    if (time && startEl && endEl) [startEl.value, endEl.value] = time.split('-');
}

/**
 * THE ONE DAY A LINK ASKED FOR (the Calendar's "Change this day"): ringed as its cell was there, its choices open. A saved
 * day stays UNTICKED, as `prefillRow` drew it: its choices are open already. Any other is ticked, without a `change`
 * event, so the many-days panel stays folded (owner decision): this is one day.
 * The row holds the focus, so a screen reader hears which day it is on; the first press anywhere takes the ring.
 * @param {HTMLElement} row
 */
export function askRow(row) {
    const checkbox = /** @type {HTMLInputElement|null} */ (row.querySelector('.day-cb'));
    if (checkbox && !row.dataset.type) { checkbox.checked = true; row.classList.add('selected'); }
    row.classList.add('asked');
    row.tabIndex = -1;
    const done = () => row.removeAttribute('tabindex');   // Safari would hand it the focus of every press inside it
    row.addEventListener('blur', done, { once: true });
    row.parentElement?.addEventListener('click', done, { once: true });
    row.focus({ preventScroll: true });
}

/**
 * Turn a row off. Clearing `dataset.type` is what stages a DELETE of a saved record, so an untouched saved row must
 * never be deactivated by accident (`_bulkDeselectRow`, admin-bulk-bar.js).
 * @param {HTMLElement} row
 * @param {HTMLInputElement|null} checkbox
 * @param {NodeListOf<Element>} pills
 * @param {HTMLInputElement|null} startEl
 * @param {HTMLInputElement|null} endEl
 */
export function _deactivateRow(row, checkbox, pills, startEl, endEl) {
    if (checkbox) checkbox.checked = false;
    row.classList.remove('active', 'fixed-type', 'selected', 'row-error', 'other-spare');
    pills.forEach(p => { p.classList.remove('active'); p.setAttribute('aria-pressed', 'false'); });
    _offAgainUnlessHeld(pills);
    if (startEl) {
        startEl.value = '';
        startEl.classList.remove('input-error');
        startEl.removeAttribute('aria-invalid');
        startEl.tabIndex = -1;
    }
    if (endEl) {
        endEl.value = '';
        endEl.classList.remove('input-error');
        endEl.removeAttribute('aria-invalid');
        endEl.tabIndex = -1;
    }
    delete row.dataset.type;
    delete row.dataset.timesFromBase;   // the boxes are empty: the next times in them may be a saved record's, or typed
    // NO flavour selected: an explicit pick is required, no silent Training default.
    const otherOpts = /** @type {HTMLElement|null} */ (row.querySelector('.other-opts'));
    if (otherOpts) {
        otherOpts.hidden = true;
        row.querySelectorAll('.other-flavour-btn').forEach(b => {
            b.classList.remove('active');
            b.setAttribute('aria-pressed', 'false');
        });
        const cb = /** @type {HTMLInputElement|null} */ (row.querySelector('.other-rdw-cb'));
        if (cb && !cb.disabled) cb.checked = false;   // a rest day's tick stays: RDW is automatic there
        _syncOtherRdwWarn(row);
    }
    _syncRdHint(row);
    _syncAlSwap(row);
    _syncOverwriteBadge(row);
}

// ── A ROW'S STAGED STATE AS DATA ──
// A kept draft (unsaved-draft.js) is one week's staged rows, read off the grid when the page is hidden and put back
// on the next load.

/**
 * Is this row STAGED, a change or a removal that Save would write? The one test of it: a type that is not its
 * untouched prefill, or a prefilled row whose type was taken away, which leaves nothing on the row to look unsaved.
 * @param {HTMLElement} row
 * @returns {boolean}
 */
export function isStagedRow(row) {
    return row.dataset.type ? !row.classList.contains('prefilled-existing') : !!row.dataset.existingId;
}

/**
 * @typedef {{ date: string, remove?: boolean, type?: string, start?: string, end?: string,
 *             flavour?: string, rdw?: boolean, swap?: string, was?: any }} RowDraft
 */

/**
 * One row's staged state as data, or null for nothing staged: everything the save collector reads from a row
 * (`collectWeekRows`).
 * @param {HTMLElement} row
 * @returns {RowDraft|null}
 */
export function readRowDraft(row) {
    if (!isStagedRow(row)) return null;
    const date = row.dataset.date ?? '';
    if (!row.dataset.type) return { date, remove: true };
    const box = (/** @type {string} */ sel) => /** @type {HTMLInputElement|null} */ (row.querySelector(sel))?.value ?? '';
    const flavour = /** @type {HTMLElement|null} */ (row.querySelector('.other-flavour-btn.active'))?.dataset.flavour ?? '';
    const rdw = !!(/** @type {HTMLInputElement|null} */ (row.querySelector('.other-rdw-cb')))?.checked;
    return { date, type: row.dataset.type, start: box('.day-start'), end: box('.day-end'), flavour, rdw, swap: row.dataset.alSwap ?? '' };
}

/**
 * Put one row back into the staged state `d` describes, through the same two states a tap reaches. False, and the row
 * left as it was, when it can no longer take it: a removal of a record that has gone, or a type this day does not
 * offer.
 * @param {HTMLElement} row
 * @param {RowDraft} d
 * @returns {boolean}
 */
export function applyRowDraft(row, d) {
    const checkbox = /** @type {HTMLInputElement|null} */ (row.querySelector('.day-cb'));
    const pills    = row.querySelectorAll('.type-pill-btn');
    const startEl  = /** @type {HTMLInputElement|null} */ (row.querySelector('.day-start'));
    const endEl    = /** @type {HTMLInputElement|null} */ (row.querySelector('.day-end'));
    const pill = /** @type {HTMLButtonElement|undefined} */ ([...pills].find(p => /** @type {HTMLElement} */ (p).dataset.type === d.type));
    // A pill on only to REMOVE a record (`_onToRemove`) takes nothing a draft could put back.
    if (d.remove ? !row.dataset.existingId : (!pill || pill.disabled || pill.dataset.removeOnly === '1')) return false;
    // …nor an Other flavour the row has turned off (a Spare on Christmas Day, owner decision): it would read as
    // available and Save then refuse it.
    if (d.type === 'other' && d.flavour) {
        const chip = /** @type {HTMLButtonElement|null} */ ([...row.querySelectorAll('.other-flavour-btn')]
            .find(b => /** @type {HTMLElement} */ (b).dataset.flavour === d.flavour) ?? null);
        if (!chip || chip.disabled) return false;
    }
    // Cleared FIRST, as bulk apply does: `_activateRow` shows the rest-day warning only on a row not marked as its
    // prefill.
    row.classList.remove('prefilled-existing');
    if (d.remove) { _deactivateRow(row, checkbox, pills, startEl, endEl); return true; }
    _activateRow(row, checkbox, pills, startEl, endEl, /** @type {string} */ (d.type));
    if (startEl) startEl.value = String(d.start ?? '');
    if (endEl) endEl.value = String(d.end ?? '');
    if (d.type === 'other') {
        row.querySelectorAll('.other-flavour-btn').forEach(b => {
            const on = /** @type {HTMLElement} */ (b).dataset.flavour === d.flavour;
            b.classList.toggle('active', on);
            b.setAttribute('aria-pressed', String(on));
        });
        const cb = /** @type {HTMLInputElement|null} */ (row.querySelector('.other-rdw-cb'));
        if (cb && !cb.disabled) cb.checked = !!d.rdw;
        _syncOtherSpareMode(row);   // re-syncs the RDW warning too
    }
    // Only where the warning shows now, and only an ACCEPTANCE: an older draft may hold a "no", which has no button.
    const asked = !/** @type {HTMLElement|null} */ (row.querySelector('.col-al-swap'))?.hidden;
    if (asked && d.swap === 'yes') {
        row.dataset.alSwap = 'yes';
        row.querySelectorAll('.al-swap-btn').forEach(b => b.setAttribute('aria-pressed', 'true'));
    }
    return true;
}

/**
 * Every staged row of the week on screen, each with `was`, the whole saved record it was edited over (`keptRecord`),
 * so a restore can tell when that has changed. The record the row was DRAWN from, never the cache's: a colleague's
 * newer record as the baseline would put the old edit back over it.
 * @param {ParentNode} grid
 * @returns {RowDraft[]}
 */
export function readWeekDraft(grid) {
    return /** @type {RowDraft[]} */ ([...grid.querySelectorAll('.day-row')]
        .map(r => {
            const d = readRowDraft(/** @type {HTMLElement} */ (r));
            return d && { ...d, was: keptRecord(_drawnFrom.get(r) ?? null) };
        })
        .filter(Boolean));
}

/**
 * One day a save SENDS: `type` and `value` for a day it writes, `removeId` for a record it deletes.
 * @typedef {{ member: string, date: string, type?: string, value?: string, removeId?: string }} SendingDay
 */

/**
 * What a save sends, one entry a day, held while it is in flight (`setSaveInFlight` → `sendingDays`) so a draft kept
 * mid-save can carry it. A deleted id whose row is not known names no day, so it is left out.
 * @param {Array<{ memberName: string, date: string, type: string, value: string }>} toSave
 * @param {string[]} toDelete
 * @param {Array<{ memberName?: string, date?: string }|null>} removedRows  the rows `toDelete` names, index for index
 * @param {string} [member]  whose week it is, for a removed row that does not say
 * @returns {SendingDay[]}
 */
export function sendingEntries(toSave, toDelete, removedRows, member) {
    return [
        ...toSave.map(e => ({ member: e.memberName, date: e.date, type: e.type, value: e.value })),
        ...toDelete.map((id, i) => ({ member: removedRows[i]?.memberName ?? member ?? '', date: removedRows[i]?.date ?? '', removeId: id }))
            .filter(s => s.date),
    ];
}

/**
 * A week as a draft keeps it: its staged rows and, while a save is in flight, what it is sending for `member`, so the
 * next load can tell the rows it has since landed from work still unsaved (`unsavedWeekDraft`).
 * @param {RowDraft[]} rows
 * @param {SendingDay[]|null} sending  `sendingDays()`
 * @param {string} member  the member on screen
 * @returns {{ rows: RowDraft[], sending?: SendingDay[] }}
 */
export function keptWeekDraft(rows, sending, member) {
    const mine = (sending ?? []).filter(s => s.member === member);
    return mine.length ? { rows, sending: mine } : { rows };
}

/**
 * What is still UNSAVED in a kept week (unsaved-draft.js, rule 6), or null. A row whose day now holds exactly what
 * the save in flight was writing, or whose deleted record is gone, is the member's own save, landed: never offered
 * back as "changed since". Every other row is still unsaved, whatever became of the save.
 * @param {any} data  the draft's data, as read back from storage: `{ rows, sending? }`
 * @param {(date: string) => any} recordOn  the record each day holds now (`buildMemberDateMap`)
 * @param {(id: string) => boolean} stillHeld  whether a record with that id is still there
 * @returns {Record<string, any>|null}
 */
export function unsavedWeekDraft(data, recordOn, stillHeld) {
    const rows = Array.isArray(data?.rows) ? data.rows : [];
    /** @type {Map<string, any>} */
    const sent = new Map((Array.isArray(data?.sending) ? data.sending : [])
        .filter((/** @type {any} */ s) => s && typeof s.date === 'string')
        .map((/** @type {any} */ s) => [s.date, s]));
    const landed = (/** @type {any} */ r) => {
        const s = sent.get(r?.date);
        if (!s) return false;
        if (s.removeId) return !!r.remove && !stillHeld(String(s.removeId));
        const now = recordOn(r.date);
        return !r.remove && !!now && now.type === s.type && now.value === s.value;
    };
    const left = rows.filter((/** @type {any} */ r) => !landed(r));
    return left.length ? { ...data, rows: left } : null;
}

/**
 * Is the record a day holds now still the one a kept row was edited over? Compared whole (`sameKeptRecord`). An older
 * draft carries `id|type|value` instead, compared that way for the one day it can live (unsaved-draft.js rule 4), or
 * unchanged days would be named as "changed since".
 * @param {any} was  the row's kept `was`
 * @param {any} now  the record on that day now, or nothing
 * @returns {boolean}
 */
function _stillEditedOver(was, now) {
    if (typeof was === 'string') return was === (now ? `${now.id ?? ''}|${now.type ?? ''}|${now.value ?? ''}` : '');
    return sameKeptRecord(was, now);
}

/**
 * Put a kept week back on the grid. A row is restored only while its saved record is still the one it was edited
 * over, in every field a save compares: a colleague's change, or a booking from another card, is never overwritten by
 * a draft nobody has looked at again. Those days come back in `left`, with any row this week no longer has.
 * @param {ParentNode} grid
 * @param {any} rows      the draft's rows, as read back from storage
 * @param {(date: string) => any} recordOn  the saved record on each day NOW (`buildMemberDateMap`)
 * @returns {{ put: number, left: string[] }}
 */
export function applyWeekDraft(grid, rows, recordOn) {
    const byDate = new Map([...grid.querySelectorAll('.day-row')]
        .map(r => [/** @type {HTMLElement} */ (r).dataset.date, /** @type {HTMLElement} */ (r)]));
    let put = 0;
    /** @type {string[]} */ const left = [];
    for (const d of Array.isArray(rows) ? rows : []) {
        if (!d || typeof d.date !== 'string') continue;
        const row = byDate.get(d.date);
        if (row && _stillEditedOver(d.was, recordOn(d.date)) && applyRowDraft(row, d)) put++;
        else left.push(d.date);
    }
    return { put, left };
}

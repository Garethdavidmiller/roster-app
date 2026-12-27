// @ts-check
/**
 * admin-bulk-bar.js — the week card's bulk bar: tick days, choose a type, "Apply to ticked days".
 *
 * Owns: the type armed on the bar, its count and greyed-out Apply (the rule is admin-bulk-apply.js), the three tick
 * buttons, and the Apply press that stages each ticked row.
 * Does NOT own: the rows' look in each state (admin-week-row-state.js), the grid, the Save button's read of what is
 * staged, or any save (admin-week-editor.js).
 *
 * The editor's recount (`updateSaveBtn`) is INJECTED, not imported, because the editor calls `updateBulkSelCount`
 * from it: importing it back would be a cycle.
 * Tests: test/admin-bulk-bar.test.mjs, e2e/admin-week-grid.spec.js.
 */

import { teamMembers, getBaseShift } from './roster-data.js';
import { isSunday, parseISODate } from './date-format.js';
import { isRestShift, isForbiddenOnSunday, isBeforeMemberStart, isChristmasOrBoxingDay } from './override-utils.js';
import { isWorkingDate } from './al-entitlement.js';
import { formatDisplay } from './admin-period-dates.js';
import { isChristmasWorkRecord } from './christmas-leave.js';
import { TYPES } from './admin-shift-types.js';
import { bulkApplyWaitingFor, bulkAppliedLine } from './admin-bulk-apply.js';
import { _activateRow, _deactivateRow } from './admin-week-row-state.js';
import { setStatus } from './status-text.js';
import { isClockTime } from './clock-input.js';
import { noteOpened } from './overlay-tap.js';

let _bulkActiveType = '';

/** What the editor that wires the bar hands it. */
let _deps = {
    /** @type {(m: string) => Map<string, any>} */ memberDateMap: () => new Map(),
    /** @type {() => void} */ markChanged: () => {},
    /** @type {() => void} */ recount: () => {},
    /** Whose day it is to the reader. @type {undefined|(() => 'their'|'your')} */ whose: undefined,
};

/** What a press of Apply did or refused, said BESIDE the bar: at the card's foot it would sit under the Unsaved bar.
 *  '' clears, and so does the next change to the bar. `note` is neutral, never the green tick: nothing is saved yet. */
const _bulkSay = (/** @type {string} */ msg, /** @type {'error'|'note'} */ tone = 'error') => { const el = document.getElementById('bulkFeedback');
    if (el) { el.className = msg ? `feedback ${tone}` : 'feedback'; setStatus(el, msg ? (tone === 'error' ? '⚠ ' : '') + msg : ''); } };

/** The bulk bar as the grid stands: the count, and Apply greyed out with the reason under it. The editor's
 *  `updateSaveBtn` calls this on every change. */
export function updateBulkSelCount() {
    _bulkSay('');   // whatever a press refused, the bar has changed since
    const ticked = [...(document.getElementById('weekGrid')?.querySelectorAll('.day-cb:checked') ?? [])]
        .map(cb => /** @type {HTMLElement|null} */ (cb.closest('.day-row'))?.dataset.date ?? ''), n = ticked.length;
    const why = bulkApplyWaitingFor(ticked, _bulkActiveType, _leftAloneBy(_bulkActiveType), { whose: _deps.whose?.(), timesWanted: _timesWanted() });
    const count = document.getElementById('bulkSelCount'), hint = document.getElementById('bulkApplyHint');
    const apply = /** @type {HTMLButtonElement|null} */ (document.getElementById('bulkApplyBtn'));
    if (count) count.textContent = n > 0 ? `${n} day${n > 1 ? 's' : ''} selected` : '';
    if (apply) apply.disabled = !!why;
    if (hint && hint.textContent !== why) hint.textContent = why;
}

/** What the two time boxes still need, or ''. HALF A TIME, OR NONE THERE IS (25:00), IS NOT APPLIED: it went onto every
 *  ticked day, and Save then refused each in turn. Both blank is a choice: each day's own times are typed below. */
function _timesWanted() {
    if (!TYPES[_bulkActiveType] || TYPES[_bulkActiveType].fixed) return '';
    const [start, end] = ['bulkStart', 'bulkEnd'].map(id => /** @type {HTMLInputElement|null} */ (document.getElementById(id))?.value ?? '');
    return (!start && !end) || (isClockTime(start) && isClockTime(end)) ? ''
        : 'Finish both times (00:00 to 23:59), or leave both blank and fill in each day below';
}

/** Apply has just done its work: it steps back, so Save changes is the one navy act left. The next change to the bar or
 *  the week lights it again (`updateBulkSelCount`). */
function _restApply() {
    const apply = /** @type {HTMLButtonElement|null} */ (document.getElementById('bulkApplyBtn'));
    if (!apply) return;
    if (document.activeElement === apply) document.getElementById('bulkFeedback')?.focus({ preventScroll: true });   // a disabled button drops the keyboard
    apply.disabled = true;
}

/**
 * Why Apply leaves a ticked day alone for `type`, beyond the Sunday rule: before the start date, or, for Absent, a
 * rest day by `isWorkingDate`, so a shift swapped onto a rest day counts as work. (The Absence card also passes over
 * a rest day's RDW or free leave; the grid records what it is told.)
 * @param {string} type @returns {(date: string) => import('./admin-bulk-apply.js').LeftAlone}
 */
function _leftAloneBy(type) {
    const name   = /** @type {HTMLSelectElement|null} */ (document.getElementById('fieldMember'))?.value ?? '';
    const member = teamMembers.find(m => m.name === name);
    const map    = member && type === 'sick' ? _deps.memberDateMap(name) : null;
    return d => !member ? '' : isBeforeMemberStart(member, parseISODate(d)) ? 'start'
        : !map ? ''
        // Christmas Day and Boxing Day first, as themselves; then rest by the base roster, or set as rest by a SAVED
        // change.
        : isChristmasOrBoxingDay(d) ? (isChristmasWorkRecord(d, map.get(d)) ? '' : 'christmas')
        : isWorkingDate(member, d, map) ? ''
        : isRestShift(getBaseShift(member, parseISODate(d))) ? 'rest' : 'setRest';
}

/**
 * True when the bar holds the admin's own choices: a day ticked, a type pressed or a time typed. A full redraw
 * unticks every day and clears the pills, so a BACKGROUND one (a load landing, or the page's own write) asks this
 * beside the staged rows (`holdsWork`, admin-overrides.js), or those choices vanish mid-use. The unsaved-changes
 * guard does not ask: a tick is not data. OVER A WEEK WITH NO DAYS IT HOLDS NOTHING, or a type left on it would stop
 * the read that week is waiting for, landed or failed, from ever being drawn.
 * @returns {boolean}
 */
export function bulkWorkOnScreen() {
    const grid = document.getElementById('weekGrid');
    if (!grid?.querySelector('.day-row')) return false;
    const typed = (/** @type {string} */ id) => !!(/** @type {HTMLInputElement|null} */ (document.getElementById(id))?.value);
    return !!grid.querySelector('.day-cb:checked') || !!_bulkActiveType || typed('bulkStart') || typed('bulkEnd');
}

/**
 * Clears the active type pill, the times and their inputs, and recounts the "N days selected" line — here, because a
 * week SWIPE settles by calling this on a fresh panel.
 */
export function resetBulkPills() {
    _bulkActiveType = '';
    const bulkTypePills = document.getElementById('bulkTypePills');
    const bulkTimeGroup = document.getElementById('bulkTimeGroup');
    const bulkStart     = /** @type {HTMLInputElement|null} */ (document.getElementById('bulkStart'));
    const bulkEnd       = /** @type {HTMLInputElement|null} */ (document.getElementById('bulkEnd'));
    if (bulkTypePills) bulkTypePills.querySelectorAll('.type-pill-btn').forEach(p => { p.classList.remove('active'); p.setAttribute('aria-pressed', 'false'); });
    if (bulkTimeGroup) bulkTimeGroup.style.display = 'none';
    if (bulkStart) bulkStart.value = '';
    if (bulkEnd)   bulkEnd.value   = '';
    // The LABEL span: the button's textContent would wipe its step-number circle.
    const bulkApplyLabel = document.getElementById('bulkApplyLabel');
    if (bulkApplyLabel) bulkApplyLabel.textContent = 'Apply to ticked days';
    updateBulkSelCount();
}

/**
 * Wire the bar's listeners, ONCE per page life: the editor calls this inside its once-only guard, and the deps read
 * its live state.
 * @param {typeof _deps} deps
 */
export function initBulkBar(deps) {
    _deps = deps;
    const bulkTypePills = document.getElementById('bulkTypePills');
    const bulkTimeGroup = document.getElementById('bulkTimeGroup');
    const bulkStart     = /** @type {HTMLInputElement|null} */ (document.getElementById('bulkStart'));
    const bulkEnd       = /** @type {HTMLInputElement|null} */ (document.getElementById('bulkEnd'));
    const bulkApplyBtn  = /** @type {HTMLButtonElement|null} */ (document.getElementById('bulkApplyBtn'));
    const weekGrid      = document.getElementById('weekGrid');

    if (bulkTypePills) {
        // DELEGATED ON THE CONTAINER: `#bulkTypePills` ships empty and admin-app.js fills it, so per-pill listeners
        // would depend on the order.
        bulkTypePills.addEventListener('click', (e) => {
            const pill = /** @type {HTMLButtonElement|null} */ (
                /** @type {Element} */ (e.target).closest('.type-pill-btn'));
            if (!pill || !bulkTypePills.contains(pill)) return;
            const type    = pill.dataset.type ?? '';
            const already = pill.classList.contains('active');
            resetBulkPills();   // a second press of the same pill stops here…
            noteOpened();       // …which the second half of a double tap is not (overlay-tap.js)
            if (already) return;
            pill.classList.add('active');
            pill.setAttribute('aria-pressed', 'true');
            _bulkActiveType = type; updateBulkSelCount();
            const bulkApplyLabel = document.getElementById('bulkApplyLabel');
            if (bulkApplyLabel) bulkApplyLabel.textContent = `Apply “${TYPES[type]?.label ?? type}” to ticked days`;
            if (bulkTimeGroup) bulkTimeGroup.style.display = (TYPES[type] && !TYPES[type].fixed) ? 'flex' : 'none';
        });
    }

    /**
     * Deselect one row for the tick buttons, which ONLY TICK DAYS: they never unstage an edit or mark the week
     * changed.
     *  · UNTOUCHED prefilled row (existingId + prefilled-existing): uncheck visually only. _deactivateRow would clear
     *    dataset.type and stage a DELETE of the saved doc.
     *  · EDITED row (a saved record changed, or a change staged on an empty day): leave it CHECKED and staged.
     *    Unchecked while the collector still saves it, the box would lie; deactivated, it stages a silent delete or
     *    throws the change away.
     *  · Plain ticked row, nothing staged: deactivate.
     * @param {HTMLElement} row @param {HTMLInputElement} checkbox
     */
    function _bulkDeselectRow(row, checkbox) {
        if (row.dataset.existingId && row.classList.contains('prefilled-existing')) {
            checkbox.checked = false;
            row.classList.remove('selected');
            return;
        }
        if (row.dataset.existingId || row.dataset.type) return;   // an edit: ticked, and still staged
        _deactivateRow(row, checkbox, row.querySelectorAll('.type-pill-btn'),
            /** @type {HTMLInputElement|null} */ (row.querySelector('.day-start')),
            /** @type {HTMLInputElement|null} */ (row.querySelector('.day-end')));
    }

    document.getElementById('bulkSelMonFri')?.addEventListener('click', () => {
        weekGrid?.querySelectorAll('.day-row').forEach(rowEl => {
            const row      = /** @type {HTMLElement} */ (rowEl);
            const dayIdx   = parseISODate((row.dataset.date ?? '')).getDay();
            const checkbox = /** @type {HTMLInputElement|null} */ (row.querySelector('.day-cb'));
            if (!checkbox) return;
            if (dayIdx >= 1 && dayIdx <= 5) {
                checkbox.checked = true;
                if (!row.dataset.type) row.classList.add('selected');
            } else {
                _bulkDeselectRow(row, checkbox);
            }
        });
        // No _markChanged: ticking stages nothing, and a false flag freezes the week swipe.
        _deps.recount();
    });

    document.getElementById('bulkSelWorking')?.addEventListener('click', () => {
        const memberName = /** @type {HTMLSelectElement|null} */ (document.getElementById('fieldMember'))?.value;
        const member = memberName ? teamMembers.find(m => m.name === memberName) : null;
        const selMemberDateMap = memberName ? _deps.memberDateMap(memberName) : null;
        weekGrid?.querySelectorAll('.day-row').forEach(rowEl => {
            const row      = /** @type {HTMLElement} */ (rowEl);
            const dateISO  = row.dataset.date ?? '';
            const checkbox = /** @type {HTMLInputElement|null} */ (row.querySelector('.day-cb'));
            if (!checkbox) return;
            // The cards' rule (`isWorkingDate`): a saved rest-day correction makes a day rest, and a shift swapped
            // onto a rest day makes it worked, as the AL card charges it.
            if (member && selMemberDateMap && isWorkingDate(member, dateISO, selMemberDateMap)) {
                checkbox.checked = true;
                if (!row.dataset.type) row.classList.add('selected');
            } else {
                _bulkDeselectRow(row, checkbox);
            }
        });
        _deps.recount();   // no _markChanged: see bulkSelMonFri
    });

    document.getElementById('bulkSelAll')?.addEventListener('click', () => {
        weekGrid?.querySelectorAll('.day-row').forEach(rowEl => {
            const row      = /** @type {HTMLElement} */ (rowEl);
            const checkbox = /** @type {HTMLInputElement|null} */ (row.querySelector('.day-cb'));
            if (!checkbox) return;
            checkbox.checked = true;
            if (!row.dataset.type) row.classList.add('selected');
        });
        // No _markChanged: see bulkSelMonFri.
        _deps.recount();
    });

    // A time retyped after Apply is a new thing to apply.
    for (const box of [bulkStart, bulkEnd]) box?.addEventListener('input', updateBulkSelCount);

    bulkApplyBtn?.addEventListener('click', () => {
        if (!_bulkActiveType) { _bulkSay('Choose a type in step 2 first, then select Apply.'); return; }
        const typeMeta = TYPES[_bulkActiveType], leftAlone = _leftAloneBy(_bulkActiveType);
        let applied = 0;
        /** @type {string[]} */ const ticked = [];
        /** @type {Array<{ date: string, why: 'sunday' | 'rest' | 'setRest' | 'christmas' | 'start' }>} */ const skipped = [];
        weekGrid?.querySelectorAll('.day-row').forEach(rowEl => {
            const row      = /** @type {HTMLElement} */ (rowEl);
            const checkbox = /** @type {HTMLInputElement|null} */ (row.querySelector('.day-cb'));
            if (!checkbox || !checkbox.checked) return;
            const date = row.dataset.date ?? '';
            ticked.push(date);
            if (isForbiddenOnSunday(_bulkActiveType) && isSunday(date)) { skipped.push({ date, why: 'sunday' }); return; } // Layer 2 of the Sunday rule (`SUNDAY_FORBIDDEN_TYPES`, override-utils.js).
            const why = leftAlone(date);
            if (why) { skipped.push({ date, why }); return; }
            const pills   = row.querySelectorAll('.type-pill-btn');
            const startEl = /** @type {HTMLInputElement|null} */ (row.querySelector('.day-start'));
            const endEl   = /** @type {HTMLInputElement|null} */ (row.querySelector('.day-end'));
            // Cleared FIRST, so _activateRow sees a staged row (the rest-day warning shows only on one).
            row.classList.remove('prefilled-existing');
            // Any acceptance of the rest-day warning goes too (owner decision): the bulk bar may not accept it for a
            // row, so leave applied to a rest day shows it UNACCEPTED and Save refuses the day until it is accepted
            // there.
            delete row.dataset.alSwap;
            row.querySelectorAll('.al-swap-btn').forEach(b => b.setAttribute('aria-pressed', 'false'));
            _activateRow(row, checkbox, pills, startEl, endEl, _bulkActiveType);
            applied++;
            if (typeMeta && !typeMeta.fixed) {
                if (bulkStart?.value && startEl) startEl.value = bulkStart.value;
                if (bulkEnd?.value && endEl)     endEl.value   = bulkEnd.value;
                if (bulkStart?.value) delete row.dataset.timesFromBase;   // typed, so they follow onto Other as a day's own do (admin-week-editor.js)
            }
        });
        // Backstops: Apply is greyed out for both before a press.
        if (!ticked.length) { _bulkSay('Tick some days first — use the buttons above, or tick days in the week below.'); return; }
        if (applied === 0)  { _bulkSay(bulkApplyWaitingFor(ticked, _bulkActiveType, leftAlone) || 'Nothing applied.'); return; }
        _deps.markChanged();
        _deps.recount();
        _bulkSay(bulkAppliedLine(applied, skipped, formatDisplay, _deps.whose?.()), 'note');   // beside the bar, never the save's toast
        _restApply();
    });
}

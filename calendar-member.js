// @ts-check
/**
 * calendar-member.js — whose calendar this page shows: the selection, the picker, and the roster table's start-up
 * check.
 *
 * Does NOT own: display state (calendar-app.js), the override cache (calendar-overrides.js).
 */

import { CONFIG, teamMembers, isOtherStaff, fixedRoster } from './roster-data.js';
import { getSession } from './session.js';
import { lsGet, lsSet, lsDel } from './ls.js';
import { SELECTED_MEMBER } from './storage-keys.js';
import { allowanceRole } from './al-contract.js';
/** @typedef {import('./roster-data.js').TeamMember} TeamMember */

// A saved name the roster no longer holds; `takeStaleMemberName` hands it to the one-time banner.
/** @type {string|null} */
let _staleMemberName = null;

// THIS PAGE'S OWN SELECTION, held once known: read from the shared key (or the signed-in member) the first time it
// is asked for, then changed only by a pick on this page. The picker is filled ONCE, so a grid reading the key on
// every render would draw one person under a picker naming another whenever Admin, in another tab or before a Back,
// rewrote it. The key hands the selection to the NEXT load.
// It is also the backstop for iOS Safari private mode, where lsSet() silently no-ops and a picked name would
// otherwise be asked for on every render. Never set to the default on a first run: nobody chose it, and holding it
// would end the prompt.
/** @type {number|null} */
let _selectedIndexFallback = null;

// Whether the held selection is the DEFAULT nobody chose, held for a signed-out page whose saved member was
// removed. A sign-in on the lock card grants in place, with no reload to resolve the selection again, so
// `rebaseSelectionOnSignIn` lets this go. A pick, or a saved pick still on the roster, is a choice and stays.
let _heldUnchosenDefault = false;

// THIS PAGE'S FIRST RUN, held once decided. A first run holds no selection, so reading the shared key live would
// give a hidden manager who picked a colleague in Admin and pressed Back that colleague's calendar under a picker
// still reading "Choose a name". Only a pick on THIS page (`saveSelectedMember`) or a sign-in on its lock card
// (`rebaseSelectionOnSignIn`) ends it; a key written meanwhile is the next load's.
let _firstRunHeld = false;

/**
 * Consume and clear the stale member name, if any.
 * @returns {string|null}
 */
export function takeStaleMemberName() {
    const stale = _staleMemberName;
    _staleMemberName = null;
    return stale;
}

/** @returns {number} */
export function getDefaultMemberIndex() {
    const idx = teamMembers.findIndex(m => m.name === CONFIG.DEFAULT_MEMBER_NAME && !m.hidden);
    if (idx !== -1) return idx;
    // The default member missing or hidden: the first row the picker OFFERS, never a hidden one. Row 0 only when
    // nobody is visible at all.
    const visible = teamMembers.findIndex(m => !m.hidden);
    return visible !== -1 ? visible : 0;
}

// Captured at MODULE LOAD, before any call to getSelectedMemberIndex() can clear a removed member's key: it keeps
// that cleared key DISTINCT from a true first run.
const _hadSavedMemberAtStart = !!lsGet(SELECTED_MEMBER);

/**
 * True while nobody on this page has a roster to show yet, so the "choose your name" prompt is drawn instead of the
 * default member's roster, which a reader could mistake for their own.
 *
 * Two readers meet it:
 * - a brand-new visitor: no saved member at load or now, and no session;
 * - a SIGNED-IN login with no visible roster row (Other Staff, a hidden manager) and no saved pick of a visible
 *   member (owner decision): the default member is an admin's roster and leave, and the reader never chose it. A
 *   removed member's stale name counts as no pick, so the picker and grid agree before and after it is cleared.
 *
 * A signed-out reader whose saved member was REMOVED had a key at load, so this stays false: they keep the default
 * calendar and the "no longer in the roster" banner.
 *
 * THE SIGNED-OUT ARMS ARE NOT DEAD CODE, although the grid draws only after a named grant: the print stamp resolves
 * the member at module load, BEFORE the access decision, and that answer is what `rebaseSelectionOnSignIn` lets go
 * of.
 * @returns {boolean}
 */
export function isFirstRun() {
    if (_firstRunHeld) return true;
    if (_selectedIndexFallback !== null || _savedMemberIndex() !== -1 || _sessionMemberIndex() !== -1) return false;
    const first = !_hadSavedMemberAtStart || !!getSession()?.name;
    if (first) _firstRunHeld = true;
    return first;
}

/** Index of the saved pick, still on the roster and not hidden, else -1. */
function _savedMemberIndex() {
    const name = lsGet(SELECTED_MEMBER);
    if (!name) return -1;
    return teamMembers.findIndex(m => m.name === name && !m.hidden);
}

/** Index of the signed-in member, on the roster and not hidden, else -1. */
function _sessionMemberIndex() {
    const name = getSession()?.name;
    if (!name) return -1;
    return teamMembers.findIndex(m => m.name === name && !m.hidden);
}

/** @returns {number} */
export function getSelectedMemberIndex() {
    if (_selectedIndexFallback !== null) return _selectedIndexFallback;
    const savedName = lsGet(SELECTED_MEMBER);
    if (savedName) {
        const idx = teamMembers.findIndex(m => m.name === savedName && !m.hidden);
        // On a held first run a key written since is the next load's (`_firstRunHeld`). A STALE key is still
        // cleared below, so the banner says the name left the roster.
        if (idx !== -1 && _firstRunHeld) return getDefaultMemberIndex();
        if (idx !== -1) return (_selectedIndexFallback = idx);
        // A removed member's stale entry. Prefer the signed-in member over the default HERE: the next call, with
        // the key deleted, resolves to them, and the picker and grid would name two people.
        _staleMemberName = savedName;
        lsDel(SELECTED_MEMBER);
        const staleSessIdx = _sessionMemberIndex();
        if (staleSessIdx !== -1) { saveSelectedMember(staleSessIdx); return staleSessIdx; }
        return _defaultSelection();
    }
    // No saved selection: the signed-in member's own calendar.
    const sessIdx = _sessionMemberIndex();
    if (sessIdx !== -1) {
        saveSelectedMember(sessIdx);
        return sessIdx;
    }
    return _defaultSelection();
}

/**
 * The default member, held as this page's selection unless this is a first run.
 * @returns {number}
 */
function _defaultSelection() {
    const idx = getDefaultMemberIndex();
    if (!isFirstRun()) { _selectedIndexFallback = idx; _heldUnchosenDefault = true; }
    return idx;
}

/**
 * A sign-in on a lock card, granted IN PLACE (`calendar-access.js` → `finishSignIn`): forget a DEFAULT held for
 * nobody, so the next ask resolves as a reload would, to the signed-in member's own calendar or, with no visible
 * roster row, the prompt. Kept, it would show the default member's calendar and withhold the reader's own personal
 * actions. A selection somebody CHOSE is kept.
 */
export function rebaseSelectionOnSignIn() {
    _firstRunHeld = false;
    if (!_heldUnchosenDefault) return;
    _selectedIndexFallback = null;
    _heldUnchosenDefault = false;
}

/** Test-only: forget this page's held selection. */
export function _resetSelectionFallbackForTest() {
    _selectedIndexFallback = null;
    _heldUnchosenDefault = false;
    _firstRunHeld = false;
}

/** @param {number} index */
export function saveSelectedMember(index) {
    if (index >= 0 && index < teamMembers.length) {
        _selectedIndexFallback = index;
        _heldUnchosenDefault = false;
        _firstRunHeld = false;
        lsSet(SELECTED_MEMBER, teamMembers[index].name);
    }
}

export function populateTeamMemberDropdown() {
    const select = document.getElementById('teamMemberSelect');
    if (!select) return;
    select.innerHTML = '';
    const firstRun = isFirstRun();
    const selectedIndex = getSelectedMemberIndex();

    // First run: a placeholder, and nobody real pre-selected.
    if (firstRun) {
        const ph = document.createElement('option');
        ph.value = '';
        // No dashes: the picker's 200px cut "— Choose your n…". A signed-in login with no roster row has no name of
        // its own in the list, so it is asked for A name; "your" is for a reader whose session another tab has
        // cleared.
        ph.textContent = getSession()?.name ? 'Choose a name' : 'Choose your name';
        ph.selected = true;
        ph.disabled = true;
        select.appendChild(ph);
    }

    // A flat list for one role, an optgroup each for several.
    const visibleMembers = teamMembers
        .map((member, index) => ({ member, index }))
        .filter(({ member }) => !member.hidden);

    // CONFIG.GRADE_ORDER, as Admin's picker and the sign-in use, never the order a grade first appears in
    // teamMembers (owner decision). A grade the list does not name goes last.
    const gradeRank = (/** @type {string} */ role) => {
        const i = CONFIG.GRADE_ORDER.indexOf(role);
        return i === -1 ? Infinity : i;
    };
    const distinctRoles = [...new Set(visibleMembers.map(({ member }) => member.role || 'CEA'))]
        .sort((a, b) => gradeRank(a) - gradeRank(b));
    const useGroups = distinctRoles.length > 1;

    if (useGroups) {
        distinctRoles.forEach(role => {
            const group = document.createElement('optgroup');
            group.label = role;
            visibleMembers
                .filter(({ member }) => (member.role || 'CEA') === role)
                .forEach(({ member, index }) => {
                    const option = document.createElement('option');
                    option.value = String(index);
                    option.textContent = member.name;
                    if (!firstRun && index === selectedIndex) option.selected = true;
                    group.appendChild(option);
                });
            select.appendChild(group);
        });
    } else {
        visibleMembers.forEach(({ member, index }) => {
            const option = document.createElement('option');
            option.value = String(index);
            option.textContent = member.name;
            if (!firstRun && index === selectedIndex) option.selected = true;
            select.appendChild(option);
        });
    }
}

/** @returns {import('./roster-data.js').TeamMember} */
export function getCurrentMember() {
    const selectedIndex = getSelectedMemberIndex();
    const member = teamMembers[selectedIndex];
    if (!member) {
        console.error(`[calendar-member] Invalid team member index: ${selectedIndex}`);
        return teamMembers[0] || { name: 'Unknown', currentWeek: 1, rosterType: 'main', role: 'CEA' };
    }
    return member;
}

/**
 * A Date at local midnight, as every member date must be: a time component breaks the pro-rata and the day
 * comparisons (.claude/rules/roster-data.md). @param {unknown} d @returns {boolean}
 */
const isMidnightDate = (d) => d instanceof Date && !isNaN(+d) && d.getHours() === 0 && d.getMinutes() === 0
    && d.getSeconds() === 0 && d.getMilliseconds() === 0;

/**
 * Each roster type's cycle length; a `fixed` line has none. A type not listed here is unknown.
 * @type {Readonly<Record<string, number|undefined>>}
 */
const CYCLE_WEEKS = Object.freeze({ main: CONFIG.MAIN_ROSTER_WEEKS, bilingual: CONFIG.BILINGUAL_ROSTER_WEEKS, ces: CONFIG.CES_ROSTER_WEEKS,
                                    dispatcher: CONFIG.DISPATCHER_ROSTER_WEEKS, fixed: undefined });
const knownType = (/** @type {string} */ type) => Object.hasOwn(CYCLE_WEEKS, type);
const knownRole = (/** @type {string} */ role) => /** @type {string[]} */ (CONFIG.GRADE_ORDER).includes(role);
/** A whole number from 1. */
const isWeekNumber = (/** @type {number} */ week) => Number.isInteger(week) && week >= 1;
const pastCycle = (/** @type {string} */ type, /** @type {number} */ week) => { const weeks = CYCLE_WEEKS[type]; return !!weeks && week > weeks; };
/**
 * A FIXED member's currentWeek names a `fixedRoster` pattern, not a week of a cycle: a missing pattern would draw
 * every day blank.
 */
const noFixedPattern = (/** @type {string} */ type, /** @type {number} */ week) => type === 'fixed' && !Object.hasOwn(fixedRoster ?? {}, String(week));

// Each function below answers what is wrong with one part of a member's row, in the order the log lists it.

/** @param {TeamMember} member @returns {string[]} */
function lineErrors({ currentWeek, role, rosterType, startDate }) {
    /** @type {string[]} */
    const errors = [];
    if (!isWeekNumber(currentWeek)) errors.push('Invalid currentWeek');
    if (!role) errors.push('Missing role field (expected "CEA", "CES" etc.)');
    else if (!knownRole(role)) errors.push(`Unknown role "${role}"`);
    if (!knownType(rosterType)) errors.push(`Unknown rosterType "${rosterType}" (expected "main", "bilingual", "fixed", "ces" or "dispatcher")`);
    if (pastCycle(rosterType, currentWeek)) errors.push(`currentWeek ${currentWeek} exceeds ${rosterType} roster weeks (${CYCLE_WEEKS[rosterType]})`);
    if (currentWeek && noFixedPattern(rosterType, currentWeek)) errors.push(`currentWeek ${currentWeek} names no fixed pattern`);
    if (startDate !== undefined && !isMidnightDate(startDate)) errors.push('startDate must be a Date at midnight');
    return errors;
}

const isYear = (/** @type {string} */ y) => /^\d{4}$/.test(y);
/**
 * The entries of a year → days table, or null for anything else. @param {unknown} table
 * @returns {[string, unknown][]|null}
 */
const yearEntries = (table) => table && typeof table === 'object' ? Object.entries(table) : null;
const isYearsToDays = (/** @type {[string, unknown][]|null} */ entries) =>
    !!entries && entries.every(([y, n]) => isYear(y) && Number.isInteger(n) && Number(n) >= 0);

/** @param {TeamMember} member @returns {string[]} */
function allowanceErrors(member) {
    /** @type {string[]} */
    const errors = [];
    if (member.proRatedAL !== undefined && !isYearsToDays(yearEntries(member.proRatedAL))) errors.push('proRatedAL must map a year to a whole number of days');
    // `lieuDays` is a Dispatcher's days in lieu (al-contract.js), read only for a year whose allowance is a
    // Dispatcher's. Any other year is refused, not ignored, and asked per YEAR: a former Dispatcher's later year
    // would be silently dropped.
    if (member.lieuDays !== undefined) {
        const entries = Array.isArray(member.lieuDays) ? null : yearEntries(member.lieuDays);
        if (!isYearsToDays(entries)) errors.push('lieuDays must map a year to a whole number of days');
        for (const [y] of entries ?? []) {
            if (isYear(y) && allowanceRole(member, Number(y)) !== 'Dispatcher') errors.push(`lieuDays ${y} is read only for a year whose allowance is a Dispatcher's`);
        }
    }
    return errors;
}

/**
 * `rosterChanges` and `roleHistory` share a shape: dated entries, ascending, each naming something known.
 * @param {string} field @param {any} list the member's `field`, or undefined @param {string} dateKey the entry's date
 * @param {(e: any) => string|null} check what is wrong with the rest of an entry
 * @returns {string[]}
 */
function datedErrors(field, list, dateKey, check) {
    if (list === undefined) return [];
    if (!Array.isArray(list)) return [`${field} must be an array`];
    /** @type {string[]} */
    const errors = [];
    list.forEach((e, i) => {
        if (!e || !isMidnightDate(e[dateKey])) errors.push(`${field}[${i}].${dateKey} must be a Date at midnight`);
        else if (i > 0 && isMidnightDate(list[i - 1]?.[dateKey]) && +e[dateKey] <= +list[i - 1][dateKey]) errors.push(`${field} must be sorted ascending by ${dateKey}`);
        const wrong = e ? check(e) : 'is empty';
        if (wrong) errors.push(`${field}[${i}] ${wrong}`);
    });
    return errors;
}

/** @param {{ rosterType: string, currentWeek: number }} change a `rosterChanges` entry @returns {string|null} */
function rosterChangeWrong({ rosterType, currentWeek }) {
    if (!knownType(rosterType)) return `has an unknown rosterType "${rosterType}"`;
    return !isWeekNumber(currentWeek) || pastCycle(rosterType, currentWeek) || noFixedPattern(rosterType, currentWeek)
        ? `has an invalid currentWeek ${currentWeek}` : null;
}

/**
 * AN "OTHER STAFF" LOGIN IS ONE SHAPE, AND HOLDS NO ROLE (owner decision: no roster, no admin rights). The flag and
 * the grade travel together: the sign-in groups by the flag, the Pay Calculator and Operations read the grade.
 * `hidden` keeps the row off every staff list. A name on a role list would carry that role's claim from Set up
 * accounts.
 * @param {TeamMember} member @returns {string[]}
 */
function otherStaffErrors(member) {
    const flagged = isOtherStaff(member), graded = member.role === 'Other Staff';
    if (!flagged && !graded) return [];
    /** @type {string[]} */
    const errors = [];
    if (!flagged) errors.push('role "Other Staff" needs otherStaff: true');
    else if (!graded) errors.push('otherStaff needs role "Other Staff"');
    if (member.hidden !== true) errors.push('otherStaff needs hidden: true');
    for (const list of ['ADMIN_NAMES', 'MANAGER_NAMES', 'LINKS_DESIGNERS', 'NEWLINK_PREVIEW']) {
        if ((/** @type {any} */ (CONFIG)[list] || []).includes(member.name)) errors.push(`Other Staff cannot be on CONFIG.${list}`);
    }
    return errors;
}

/**
 * Shape checks on the roster table, logged on the Calendar's start-up. They read the optional fields too: a
 * wrong-shaped `rosterChanges`, `roleHistory`, `proRatedAL` or `lieuDays` would otherwise answer for the wrong days
 * or allowance in silence.
 * @returns {string[]}
 */
export function validateTeamMembers() {
    if (!teamMembers || teamMembers.length === 0) return ['No team members defined'];
    // `memberName` keys every override, so a second row of a name would share the first's.
    const seen = new Set();
    return teamMembers.flatMap((member, index) => {
        const { name } = member;
        const repeated = !!name && seen.has(name);
        seen.add(name);
        const errors = [
            ...(repeated ? ['the name appears more than once'] : []),
            ...lineErrors(member),
            ...allowanceErrors(member),
            ...datedErrors('rosterChanges', member.rosterChanges, 'from', rosterChangeWrong),
            ...datedErrors('roleHistory', member.roleHistory, 'until', (h) => !h.role || !knownRole(h.role) ? `has an unknown role "${h.role}"` : null),
            ...otherStaffErrors(member),
        ].map(wrong => `${name || `Index ${index}`}: ${wrong}`);
        return name ? errors : [`Team member at index ${index} has no name`, ...errors];
    });
}

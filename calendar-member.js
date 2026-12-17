// @ts-check
/**
 * calendar-member.js — Team member selection for index.html.
 *
 * Owns: validateTeamMembers, getDefaultMemberIndex, getSelectedMemberIndex,
 *   saveSelectedMember, populateTeamMemberDropdown, getCurrentMember,
 *   takeStaleMemberName, rebaseSelectionOnSignIn.
 * Does NOT own: display state (calendar-app.js), override cache (calendar-overrides.js).
 * Edit here for: member dropdown logic, stale-name handling.
 */

import { CONFIG, teamMembers, isOtherStaff, fixedRoster } from './roster-data.js';
import { getSession } from './session.js';
import { lsGet, lsSet, lsDel } from './ls.js';
import { SELECTED_MEMBER } from './storage-keys.js';
import { allowanceRole } from './al-contract.js';

// Set when getSelectedMemberIndex() finds a saved name that is no longer in the roster.
// Consumed by renderCalendar() via takeStaleMemberName() to show a one-time banner.
/** @type {string|null} */
let _staleMemberName = null;

// THIS PAGE'S OWN SELECTION, held in memory once it is known (cal-data-2, 10 Nov 2026): read from the shared
// key — or the signed-in member — the first time it is asked for, and after that changed only by a pick on
// this page. The picker is filled ONCE, at start-up, so a grid asking the key on every render drew one person
// under a picker naming another whenever Admin rewrote the key (to whoever it is editing, in another tab or
// before a Back restoring this page from the back/forward cache). The key still hands the selection to the
// NEXT load of the Calendar.
// It is also the backstop for iOS Safari private mode, where lsSet() silently no-ops: a picked name would
// never persist and isFirstRun() would re-show the first-run prompt on every render (H1). The default member
// is never held on a first run — nobody has chosen it, and holding it would end the prompt.
/** @type {number|null} */
let _selectedIndexFallback = null;

// Whether the held selection is the DEFAULT nobody chose — held for a page with nobody signed in, whose saved
// pick named a member since removed. It is a fallback for THAT reader only: a sign-in on the lock card grants
// in place, with no reload to resolve the selection again for the person now signed in, so
// `rebaseSelectionOnSignIn` lets it go. A pick, or a saved pick still on the roster, is a choice and stays.
let _heldUnchosenDefault = false;

// THIS PAGE'S FIRST RUN, held once it is decided (calendar audit B1, 16 Dec 2026). The cal-data-2 hold above keeps
// the page's selection, but a first run holds nothing — nobody chose the default — so `isFirstRun` read the SHARED
// key live on every call. A hidden manager on the "Choose whose roster to see" prompt who picked a colleague in Admin
// and pressed Back came back (from the back/forward cache) to that colleague's calendar drawn under a picker still
// reading "Choose a name". So once this page has answered "first run", only a pick on THIS page
// (`saveSelectedMember`) or a sign-in on its lock card (`rebaseSelectionOnSignIn`) ends it; a key written under it
// is the next load's.
let _firstRunHeld = false;

/**
 * Consume and clear the stale member name (if any).
 * renderCalendar() calls this to detect and announce a removed member.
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
    // The default member missing or hidden: the first row the picker OFFERS, never a hidden row (a manager's, an
    // Other Staff login's) the picker cannot show. Row 0 only when nobody is visible at all.
    const visible = teamMembers.findIndex(m => !m.hidden);
    return visible !== -1 ? visible : 0;
}

// Captured at MODULE LOAD — before ANY code can call getSelectedMemberIndex() (which clears a stale
// removed-member key); ES modules evaluate once, before the importer's body runs. It keeps a cleared-stale
// fallback DISTINCT from a true first run. (H1)
const _hadSavedMemberAtStart = !!lsGet(SELECTED_MEMBER);

/**
 * True while nobody on this page has a roster to show yet, so calendar-app.js shows the "choose your
 * name" prompt instead of the default member's roster (which a reader could mistake for their own).
 * Once a name is picked it is saved and this returns false for the life of the page and after.
 *
 * Two readers meet it:
 * - a brand-new visitor: never had a saved member (at load), none now, and no signed-in session;
 * - a SIGNED-IN login whose name has no visible roster row (an Other Staff login, a hidden manager)
 *   and no saved pick of a visible member (owner decision): the default member is an admin's roster
 *   and leave, and the reader never chose it. A stale saved name left by a removed member counts as
 *   no pick here, so the picker and the grid agree before and after it is cleared.
 *
 * A returning reader with NO session whose saved member was REMOVED had a key at load, so this stays
 * false — they keep the default calendar and the "no longer on the roster" banner. (Onboarding H1.)
 *
 * WHY THE SIGNED-OUT ARMS STAY (audit debt 3): since the staff PIN retired (23 Nov 2026) the grid draws only after a
 * NAMED grant, so a signed-out reader never sees the prompt. They are still asked: the print stamp resolves the
 * member at module load, BEFORE the decision, for a page with nobody signed in yet — and the answer given then is
 * what `rebaseSelectionOnSignIn` lets go of. Removing them would change that load-time answer, not dead code.
 *
 * ONCE TRUE, HELD FOR THE PAGE (`_firstRunHeld`, above): a key another page writes later does not end it.
 * @returns {boolean}
 */
export function isFirstRun() {
    if (_firstRunHeld) return true;
    if (_selectedIndexFallback !== null || _savedMemberIndex() !== -1 || _sessionMemberIndex() !== -1) return false;
    const first = !_hadSavedMemberAtStart || !!getSession()?.name;
    if (first) _firstRunHeld = true;
    return first;
}

/** Index of the saved pick (present, still in the roster, not hidden), else -1. */
function _savedMemberIndex() {
    const name = lsGet(SELECTED_MEMBER);
    if (!name) return -1;
    return teamMembers.findIndex(m => m.name === name && !m.hidden);
}

/** Index of the signed-in member (present, still in the roster, not hidden), else -1. */
function _sessionMemberIndex() {
    const name = getSession()?.name;
    if (!name) return -1;
    return teamMembers.findIndex(m => m.name === name && !m.hidden);
}

/** @returns {number} */
export function getSelectedMemberIndex() {
    // This page's own selection, once it has one — see `_selectedIndexFallback`.
    if (_selectedIndexFallback !== null) return _selectedIndexFallback;
    const savedName = lsGet(SELECTED_MEMBER);
    if (savedName) {
        const idx = teamMembers.findIndex(m => m.name === savedName && !m.hidden);
        // A first run this page has decided draws nobody: a key written under it since (Admin, another tab) is the
        // next load's, not this page's, and is not held as this page's choice (`_firstRunHeld`). A STALE key is still
        // cleared below, so the banner says the name left the roster.
        if (idx !== -1 && _firstRunHeld) return getDefaultMemberIndex();
        if (idx !== -1) return (_selectedIndexFallback = idx);
        // savedName stored but not found — a stale entry from a removed member. Prefer the signed-in member
        // (their OWN calendar) over the default before falling back, or this call marks the default in the
        // dropdown while the next call, with SELECTED_MEMBER deleted, resolves to the session member for the
        // grid + banner: two different people.
        _staleMemberName = savedName;
        lsDel(SELECTED_MEMBER);
        const staleSessIdx = _sessionMemberIndex();
        if (staleSessIdx !== -1) { saveSelectedMember(staleSessIdx); return staleSessIdx; }
        return _defaultSelection();
    }
    // No saved selection — auto-select the signed-in member, so they see their own calendar without
    // triggering a cache clear.
    const sessIdx = _sessionMemberIndex();
    if (sessIdx !== -1) {
        saveSelectedMember(sessIdx);
        return sessIdx;
    }
    return _defaultSelection();
}

/** The default member, held as this page's selection unless this is a first run, where nobody has
 *  chosen it. @returns {number} */
function _defaultSelection() {
    const idx = getDefaultMemberIndex();
    if (!isFirstRun()) { _selectedIndexFallback = idx; _heldUnchosenDefault = true; }
    return idx;
}

/**
 * A sign-in on a lock card, granted IN PLACE (`calendar-access.js` → `finishSignIn`, through the page's
 * `onSignedInInPlace`): forget a DEFAULT this page held for nobody, so the next ask resolves the selection as
 * the reload this replaced would have — to the signed-in member's own calendar, or, for a login with no
 * visible roster row, the "Choose your name" prompt. The selection was resolved at module load (the print
 * stamp asks for it) for a page with nobody signed in; held, it showed the newly signed-in member the
 * default member's calendar and withheld their own personal actions. A selection somebody CHOSE is kept.
 */
export function rebaseSelectionOnSignIn() {
    // A first run held for nobody ends the same way: the reload would have asked again for the person now signed in.
    _firstRunHeld = false;
    if (!_heldUnchosenDefault) return;
    _selectedIndexFallback = null;
    _heldUnchosenDefault = false;
}

/**
 * Test-only: forget this page's held selection so each unit test starts clean (as takeStaleMemberName()
 * resets _staleMemberName in beforeEach). Not used in production.
 */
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
        _firstRunHeld = false;   // a pick on THIS page is what ends a first run
        lsSet(SELECTED_MEMBER, teamMembers[index].name);
    }
}

export function populateTeamMemberDropdown() {
    const select = document.getElementById('teamMemberSelect');
    if (!select) return;
    select.innerHTML = '';
    const firstRun = isFirstRun();
    const selectedIndex = getSelectedMemberIndex();

    // First run: lead with a placeholder and pre-select NOTHING real, so a brand-new
    // visitor is prompted to pick their own name rather than shown someone else's roster.
    if (firstRun) {
        const ph = document.createElement('option');
        ph.value = '';
        // no dashes: inside the picker's 200px it read "— Choose your n…". A signed-in login with no roster row
        // (Other Staff, a hidden manager) has no name of its own in the list, so it is asked for A name (5 Dec 2026).
        // "Choose your name" is for a reader with no session: the picker is built after a named grant, so only a session
        // cleared on this page since (another tab's sign-out) meets it — kept so the words never assume a sign-in.
        ph.textContent = getSession()?.name ? 'Choose a name' : 'Choose your name';
        ph.selected = true;
        ph.disabled = true;
        select.appendChild(ph);
    }

    // Build dropdown — flat list if only one role present, optgroup per role if multiple.
    const visibleMembers = teamMembers
        .map((member, index) => ({ member, index }))
        .filter(({ member }) => !member.hidden);

    // Grades in CONFIG.GRADE_ORDER — the order Admin's picker and the sign-in use — never the order a grade
    // first appears in teamMembers (owner, 18 Nov 2026). A grade the list does not name goes last.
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

/** @returns {import('./roster-data.js').TeamMember} the resolved teamMembers entry — callers read .name/.role/etc. */
export function getCurrentMember() {
    const selectedIndex = getSelectedMemberIndex();
    const member = teamMembers[selectedIndex];
    if (!member) {
        console.error(`[calendar-member] Invalid team member index: ${selectedIndex}`);
        return teamMembers[0] || { name: 'Unknown', currentWeek: 1, rosterType: 'main', role: 'CEA' };
    }
    return member;
}

/** A Date at local midnight — what every member date must be (a time component breaks the pro-rata
 *  and the day comparisons; .claude/rules/roster-data.md). @param {unknown} d @returns {boolean} */
const isMidnightDate = (d) => d instanceof Date && !isNaN(+d) && d.getHours() === 0 && d.getMinutes() === 0
    && d.getSeconds() === 0 && d.getMilliseconds() === 0;

/**
 * Shape checks on the roster table, logged on the Calendar's start-up (calendar-app.js). Cheap and structural
 * (the field reference is .claude/rules/roster-data.md), and they read the optional fields too: a
 * `rosterChanges` entry, a `roleHistory` entry or a `proRatedAL` or `lieuDays` figure in the wrong shape
 * would otherwise be accepted in silence and answer for the wrong days or allowance.
 * @returns {string[]}
 */
export function validateTeamMembers() {
    /** @type {string[]} */
    const errors = [];
    if (!teamMembers || teamMembers.length === 0) {
        errors.push('No team members defined');
        return errors;
    }
    /** @type {Record<string, number|undefined>} */
    const cycle = { main: CONFIG.MAIN_ROSTER_WEEKS, bilingual: CONFIG.BILINGUAL_ROSTER_WEEKS, ces: CONFIG.CES_ROSTER_WEEKS,
                    dispatcher: CONFIG.DISPATCHER_ROSTER_WEEKS, fixed: undefined };
    const grades = /** @type {string[]|undefined} */ (CONFIG.GRADE_ORDER);
    const knownType = (/** @type {string} */ t) => Object.prototype.hasOwnProperty.call(cycle, t);
    // A FIXED member's currentWeek names a `fixedRoster` pattern, not a week of a cycle, so it is bounded
    // by the patterns that exist — unchecked, a missing one drew every day blank.
    const fixedPatterns = new Set(Object.keys(fixedRoster ?? {}));
    const fixedWeekOk = (/** @type {unknown} */ type, /** @type {unknown} */ week) => type !== 'fixed' || fixedPatterns.has(String(week));
    // One name, one member: `memberName` keys every override, so a second row of a name shares the first's.
    const seen = new Set();
    teamMembers.forEach((member, index) => {
        const who = member.name || `Index ${index}`;
        if (!member.name) errors.push(`Team member at index ${index} has no name`);
        else if (seen.has(member.name)) errors.push(`${who}: the name appears more than once`);
        else seen.add(member.name);
        // A whole number, as a `rosterChanges` entry's must be: a `2.5` named no week of any cycle.
        if (!Number.isInteger(member.currentWeek) || member.currentWeek < 1) errors.push(`${who}: Invalid currentWeek`);
        if (!member.role) errors.push(`${who}: Missing role field (expected "CEA", "CES" etc.)`);
        else if (grades && !grades.includes(member.role)) errors.push(`${who}: Unknown role "${member.role}"`);
        if (!knownType(member.rosterType)) {
            errors.push(`${who}: Unknown rosterType "${member.rosterType}" (expected "main", "bilingual", "fixed", "ces" or "dispatcher")`);
        }
        const weeks = cycle[member.rosterType];
        if (weeks && member.currentWeek > weeks) errors.push(`${who}: currentWeek ${member.currentWeek} exceeds ${member.rosterType} roster weeks (${weeks})`);
        if (member.currentWeek && !fixedWeekOk(member.rosterType, member.currentWeek)) errors.push(`${who}: currentWeek ${member.currentWeek} names no fixed pattern`);
        if (member.startDate !== undefined && !isMidnightDate(member.startDate)) errors.push(`${who}: startDate must be a Date at midnight`);
        if (member.proRatedAL !== undefined) {
            const entries = member.proRatedAL && typeof member.proRatedAL === 'object' ? Object.entries(member.proRatedAL) : null;
            if (!entries || entries.some(([y, n]) => !/^\d{4}$/.test(y) || !Number.isInteger(n) || n < 0)) {
                errors.push(`${who}: proRatedAL must map a year to a whole number of days`);
            }
        }
        // `lieuDays` is a Dispatcher's days in lieu as the clerks credit them (al-contract.js); only a year
        // whose allowance is a Dispatcher's reads it (`allowanceRole`), so a year of anybody else's would be
        // a figure nothing shows — refused rather than ignored. Asked per YEAR: "ever a Dispatcher" would let
        // a former Dispatcher's later year through, silently dropped.
        if (member.lieuDays !== undefined) {
            const entries = member.lieuDays && !Array.isArray(member.lieuDays) && typeof member.lieuDays === 'object' ? Object.entries(member.lieuDays) : null;
            if (!entries || entries.some(([y, n]) => !/^\d{4}$/.test(y) || !Number.isInteger(n) || n < 0)) {
                errors.push(`${who}: lieuDays must map a year to a whole number of days`);
            }
            for (const [y] of entries ?? []) {
                if (/^\d{4}$/.test(y) && allowanceRole(member, Number(y)) !== 'Dispatcher') {
                    errors.push(`${who}: lieuDays ${y} is read only for a year whose allowance is a Dispatcher's`);
                }
            }
        }
        // `rosterChanges` and `roleHistory` share a shape: dated entries, ascending, each naming something known.
        const dated = (/** @type {string} */ field, /** @type {string} */ dateKey, /** @type {(e: any) => string|null} */ check) => {
            const list = /** @type {any} */ (member)[field];
            if (list === undefined) return;
            if (!Array.isArray(list)) { errors.push(`${who}: ${field} must be an array`); return; }
            list.forEach((/** @type {any} */ e, /** @type {number} */ i) => {
                if (!e || !isMidnightDate(e[dateKey])) errors.push(`${who}: ${field}[${i}].${dateKey} must be a Date at midnight`);
                else if (i > 0 && isMidnightDate(list[i - 1]?.[dateKey]) && +e[dateKey] <= +list[i - 1][dateKey]) errors.push(`${who}: ${field} must be sorted ascending by ${dateKey}`);
                const wrong = e ? check(e) : 'is empty';
                if (wrong) errors.push(`${who}: ${field}[${i}] ${wrong}`);
            });
        };
        dated('rosterChanges', 'from', (c) => !knownType(c.rosterType) ? `has an unknown rosterType "${c.rosterType}"`
            : (!Number.isInteger(c.currentWeek) || c.currentWeek < 1 || (cycle[c.rosterType] && c.currentWeek > /** @type {number} */ (cycle[c.rosterType]))
               || !fixedWeekOk(c.rosterType, c.currentWeek))
                ? `has an invalid currentWeek ${c.currentWeek}` : null);
        dated('roleHistory', 'until', (h) => (!h.role || (grades && !grades.includes(h.role))) ? `has an unknown role "${h.role}"` : null);
        // AN "OTHER STAFF" LOGIN IS ONE SHAPE, AND HOLDS NO ROLE (owner, 23 Nov 2026: no roster, no admin rights).
        // The flag and the grade travel together, because the sign-in groups by the flag and the Pay Calculator and
        // Operations read the grade; `hidden` keeps the row off every staff list, as it does a manager's; and a
        // name on a role list would carry that role's claim from Set up accounts, which this grade exists not to.
        if (isOtherStaff(member) || member.role === 'Other Staff') {
            if (!isOtherStaff(member)) errors.push(`${who}: role "Other Staff" needs otherStaff: true`);
            else if (member.role !== 'Other Staff') errors.push(`${who}: otherStaff needs role "Other Staff"`);
            if (member.hidden !== true) errors.push(`${who}: otherStaff needs hidden: true`);
            const lists = ['ADMIN_NAMES', 'MANAGER_NAMES', 'LINKS_DESIGNERS', 'NEWLINK_PREVIEW'];
            for (const list of lists) {
                if ((/** @type {any} */ (CONFIG)[list] || []).includes(member.name)) errors.push(`${who}: Other Staff cannot be on CONFIG.${list}`);
            }
        }
    });
    return errors;
}

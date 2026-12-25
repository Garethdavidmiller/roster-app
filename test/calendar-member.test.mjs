// @lane unit
/**
 * Unit tests for calendar-member.js — team member selection logic.
 * Run: node --experimental-test-module-mocks scripts/run-tests.mjs test/calendar-member.test.mjs
 *
 * Tests stale-member detection, session-based auto-selection, hidden-member
 * filtering on BOTH sides (the saved-name lookup and the dropdown the page builds),
 * and validateTeamMembers shape checks.
 */
import { test, describe, mock, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { installMemoryStorage } from '../test-fixtures/memory-storage.mjs';

// Tests live in test/ but address files from the repository root.
const REPO_ROOT_URL = new URL('../', import.meta.url);

const { store } = installMemoryStorage();
let _session = null;

const FAKE_MEMBERS = [
    { name: 'A. Smith', currentWeek: 1, role: 'CEA',        rosterType: 'main' },
    { name: 'B. Jones', currentWeek: 2, role: 'CES',        rosterType: 'ces'  },
    { name: 'C. Brown', currentWeek: 1, role: 'Dispatcher', rosterType: 'dispatcher', hidden: true },
];

// The LIVE roster and the REAL entitlement rule, reached past the mock below: `mock.module` keys on
// the resolved module URL, so `?real` is a different module and is not intercepted, and this import
// runs before any mock is registered. The dropdown tests need both — what the filter has to remove
// is a property of the roster people are actually on, and what removing it would expose is a
// property of `getALEntitlement`. A fixture could state neither.
const { teamMembers: LIVE_MEMBERS, CONFIG: REAL_CONFIG, isOtherStaff, fixedRoster } = await import('../roster-data.js?real');
const { getALEntitlement: realGetALEntitlement } = await import('../al-contract.js?real');

mock.module('../session.js', {
    namedExports: {
        getSession:     () => _session,
        AUTH_KEY:       'myb_auth',
        sessionReady:   Promise.resolve(true),
        resolveSession: () => {},
        saveSession:    () => {},
        clearSession:   () => {},
    },
});
const _realRosterData = await import('../roster-data.js?real');   // spread first: only what is named is replaced
mock.module('../roster-data.js', {
    namedExports: { ..._realRosterData,
        // The real CONFIG (the cycle lengths and grades validateTeamMembers checks against), one name swapped.
        CONFIG:      { ...REAL_CONFIG, DEFAULT_MEMBER_NAME: 'A. Smith' },
        teamMembers: FAKE_MEMBERS,
        isOtherStaff,
        fixedRoster,
    },
});

const {
    takeStaleMemberName, getDefaultMemberIndex,
    getSelectedMemberIndex, saveSelectedMember,
    getCurrentMember, validateTeamMembers, populateTeamMemberDropdown,
    isFirstRun, _resetSelectionFallbackForTest, rebaseSelectionOnSignIn,
} = await import('../calendar-member.js');

const MEMBER_KEY = 'myb_roster_selected_member';

beforeEach(() => {
    store.clear();
    _session = null;
    takeStaleMemberName();               // clear any stale name left by the previous test
    _resetSelectionFallbackForTest();   // clear the in-memory selection backstop between tests
});

// ── getDefaultMemberIndex ─────────────────────────────────────────────────────

describe('getDefaultMemberIndex', () => {
    test('returns the index of DEFAULT_MEMBER_NAME in teamMembers', () => {
        assert.equal(getDefaultMemberIndex(), 0);   // 'A. Smith' is at index 0
    });

    // Calendar audit (debt 5, 16 Dec 2026): the fallback was index 0 whatever row 0 was — a hidden row the picker
    // cannot show, and the grid would draw it under a picker naming somebody else.
    test('the default member missing or hidden: the first VISIBLE row, never a hidden one', () => {
        const saved = FAKE_MEMBERS.slice();
        try {
            FAKE_MEMBERS.length = 0;
            FAKE_MEMBERS.push({ name: 'H. Hidden', currentWeek: 1, role: 'CEA', rosterType: 'main', hidden: true },
                { name: 'V. Visible', currentWeek: 1, role: 'CEA', rosterType: 'main' });
            assert.equal(getDefaultMemberIndex(), 1, 'the fallback was a hidden row');
        } finally { FAKE_MEMBERS.length = 0; FAKE_MEMBERS.push(...saved); }
    });
});

// ── takeStaleMemberName ───────────────────────────────────────────────────────

describe('takeStaleMemberName', () => {
    test('null until a saved name is not found; then that name, ONCE — and the saved key is cleared', () => {
        assert.equal(takeStaleMemberName(), null, 'no stale detection has occurred');
        store.set(MEMBER_KEY, 'Z. Nobody');    // name not in roster
        assert.equal(getSelectedMemberIndex(), 0, 'falls back to the default');
        assert.equal(store.get(MEMBER_KEY), undefined, 'the saved key is cleared');
        assert.equal(takeStaleMemberName(), 'Z. Nobody');
        assert.equal(takeStaleMemberName(), null, 'consumed on the first call, so only one banner path fires');
    });
});

// ── getSelectedMemberIndex ────────────────────────────────────────────────────

describe('getSelectedMemberIndex', () => {
    test('returns the index of a valid saved member name', () => {
        store.set(MEMBER_KEY, 'B. Jones');
        assert.equal(getSelectedMemberIndex(), 1);
    });

    test('treats a hidden saved member as not-found, falls back to default', () => {
        // C. Brown is hidden: true — teamMembers.findIndex skips hidden members.
        store.set(MEMBER_KEY, 'C. Brown');
        const idx = getSelectedMemberIndex();
        assert.equal(idx, 0);   // default
    });

    test('auto-selects the session member when no saved name is stored, and persists the choice', () => {
        _session = { name: 'B. Jones' };
        assert.equal(getSelectedMemberIndex(), 1);
        assert.equal(store.get(MEMBER_KEY), 'B. Jones');
    });

    test('session member that is hidden is not auto-selected (falls back to default)', () => {
        _session = { name: 'C. Brown' };   // hidden
        assert.equal(getSelectedMemberIndex(), 0);
    });

    // Audit R4, adopted: the stale-pick path prefers the signed-in member (`staleSessIdx`) over the default — an
    // admin's roster and leave drawn for a member whose saved pick has left the roster.
    test('a saved pick that has LEFT the roster, with a member signed in: their own calendar, not the default', () => {
        store.set(MEMBER_KEY, 'Z. Leaver');
        _session = { name: 'B. Jones' };
        assert.equal(getCurrentMember().name, 'B. Jones', 'the default member was drawn for a signed-in member');
        assert.equal(takeStaleMemberName(), 'Z. Leaver', 'the banner still says the saved name left');
        assert.equal(store.get(MEMBER_KEY), 'B. Jones', 'and the next load opens on them');
    });

    test('falls back to default when no saved name and no session', () => {
        assert.equal(getSelectedMemberIndex(), 0);
    });
});

// ── saveSelectedMember ────────────────────────────────────────────────────────

describe('saveSelectedMember', () => {
    test('writes the member name to localStorage', () => {
        saveSelectedMember(1);   // B. Jones
        assert.equal(store.get(MEMBER_KEY), 'B. Jones');
    });

    test('out-of-range index does not write to localStorage', () => {
        saveSelectedMember(99);
        assert.equal(store.get(MEMBER_KEY), undefined);
    });
});

// ── isFirstRun (first-run onboarding, H1) ─────────────────────────────────────

describe('isFirstRun', () => {
    // The _hadSavedMemberAtStart (module-load snapshot) axis can't vary within one module instance:
    // the tests below that import the module afresh cover it. These test the two runtime axes plus
    // the in-memory selection backstop.
    test('true for a brand-new visitor: no saved member, no session, nothing picked', () => {
        assert.equal(isFirstRun(), true);
    });

    test('false when a saved member name is present', () => {
        store.set(MEMBER_KEY, 'B. Jones');
        assert.equal(isFirstRun(), false);
    });

    test('false when a signed-in session is present', () => {
        _session = { name: 'B. Jones' };
        assert.equal(isFirstRun(), false);
    });

    // CALENDAR AUDIT B1: a first run is held for the page, as a selection is (cal-data-2). A hidden
    // manager on the "Choose whose roster to see" prompt picked a colleague in ADMIN, which writes the shared key, and
    // pressed Back: the page came back from the back/forward cache and drew that colleague's calendar under a picker
    // still reading "Choose a name". Only a pick on THIS page ends it.
    test('a key written under a first-run page (Admin, another tab) does not end the prompt', () => {
        _session = { name: 'C. Brown' };                     // signed in, no visible row of their own
        const pickerShows = buildPicker();
        assert.equal(pickerShows(), 'Choose a name', 'premise: the prompt and its placeholder');
        store.set(MEMBER_KEY, 'B. Jones');                   // Admin follows whoever it is editing
        // What renderCalendar asks next (calendar-app.js): the prompt, or whose calendar to draw.
        const drawn = isFirstRun() ? null : getCurrentMember().name;
        assert.equal(drawn, null, `the grid now draws ${drawn} under a picker still showing "${pickerShows()}"`);
        assert.equal(getSelectedMemberIndex(), 0, 'the key was held as this page\'s choice');
        saveSelectedMember(1);                               // a pick on THIS page ends it
        assert.equal(isFirstRun(), false);
        assert.equal(getCurrentMember().name, 'B. Jones');
    });

    test('a brand-new visitor\'s first run is held the same way, and a sign-in in place lets it go', () => {
        assert.equal(isFirstRun(), true);
        store.set(MEMBER_KEY, 'B. Jones');                   // another tab picks somebody
        assert.equal(isFirstRun(), true, 'another tab\'s pick ended this page\'s prompt');
        store.delete(MEMBER_KEY);
        _session = { name: 'B. Jones' };                     // a sign-in on the lock card, granted in place
        rebaseSelectionOnSignIn();
        assert.equal(isFirstRun(), false, 'the member who signed in was left on the prompt');
        assert.equal(getCurrentMember().name, 'B. Jones', 'their own calendar, as the reload would have drawn');
    });

    test('false after a name is picked, even if the localStorage write did not persist', () => {
        // Simulate iOS private mode: saveSelectedMember records the in-memory backstop, then we
        // clear the store to mimic lsSet() having silently no-opped. isFirstRun must stay false.
        saveSelectedMember(1);
        store.clear();
        assert.equal(isFirstRun(), false);
    });
});

// ── in-memory selection backstop (private-mode fix) ───────────────────────────

describe('getSelectedMemberIndex — in-memory backstop', () => {
    test('returns the picked index even when the localStorage write did not persist', () => {
        // iOS private mode: lsSet no-ops, so no saved name — the backstop must still return the pick.
        saveSelectedMember(1);   // B. Jones
        store.clear();           // mimic the failed persist
        assert.equal(getSelectedMemberIndex(), 1);
    });
});

// ── THE PICKER AND THE GRID NAME THE SAME PERSON FOR THE LIFE OF THE PAGE (cal-data-2) ─────────
//
// The picker is filled ONCE, at start-up (calendar-app.js), and the grid used to ask the shared key
// on every render — so Admin rewriting that key under a live Calendar (another tab, or a Back that
// restores this page from the back/forward cache) drew one person under a picker naming another, and
// re-picking the named one changed nothing. The page's selection is now held once it is known.
/** The picker as calendar-app.js builds it at start-up; returns the name it shows selected. */
function buildPicker(populate = populateTeamMemberDropdown) {
    /** @type {any[]} */ const opts = [];
    const mk = (/** @type {string} */ tag) => ({ tag, _kids: /** @type {any[]} */ ([]), value: '', textContent: '', selected: false,
        disabled: false, label: '', appendChild(/** @type {any} */ c) { this._kids.push(c); return c; } });
    const select = { appendChild(/** @type {any} */ c) { (c.tag === 'optgroup' ? c._kids : [c]).forEach(o => opts.push(o)); return c; } };
    Object.defineProperty(select, 'innerHTML', { set() { opts.length = 0; }, get() { return ''; } });
    /** @type {any} */ (globalThis).document = { getElementById: (/** @type {string} */ id) => (id === 'teamMemberSelect' ? select : null), createElement: mk };
    populate();
    return () => opts.find(o => o.selected)?.textContent;
}

describe('the selection a live page draws', () => {
    test('a key rewritten under the page does not move the grid off the picker', () => {
        store.set(MEMBER_KEY, 'B. Jones');
        const pickerShows = buildPicker();
        assert.equal(pickerShows(), 'B. Jones');
        store.set(MEMBER_KEY, 'A. Smith');   // Admin, following whoever it is editing
        assert.equal(getCurrentMember().name, pickerShows(),
            'the next render drew the member Admin wrote, under a picker still naming the one on screen');
    });

    test('the signed-in member chosen at start-up is held the same way', () => {
        _session = { name: 'B. Jones' };
        assert.equal(getSelectedMemberIndex(), 1);
        store.set(MEMBER_KEY, 'A. Smith');
        assert.equal(getCurrentMember().name, 'B. Jones');
    });

    test('a pick on THIS page still moves the grid — and still hands the choice to the next load', () => {
        store.set(MEMBER_KEY, 'B. Jones');
        getSelectedMemberIndex();
        saveSelectedMember(0);
        assert.equal(getCurrentMember().name, 'A. Smith');
        assert.equal(store.get(MEMBER_KEY), 'A. Smith', 'the key is how the next Calendar load, and Admin, learn the choice');
    });

    test('a first run holds nothing — the default is not a choice, so the prompt stays', () => {
        assert.equal(getSelectedMemberIndex(), 0);
        assert.equal(isFirstRun(), true, 'asking which member to draw ended the first-run prompt');
    });

    test('the DEFAULT a page fell back to is held too, where it is not a first run', async () => {
        // Whether a member was saved is read once, at module load, so this needs a page of its own
        // that loaded with one saved: a colleague who has since left the roster, the case the
        // "no longer on the roster" banner is for. The picker then shows the default member.
        store.set(MEMBER_KEY, 'Z. Nobody');
        const page = await import('../calendar-member.js?loaded-with-a-saved-member');
        assert.equal(page.getSelectedMemberIndex(), 0, 'premise: the default, after a name that left the roster');
        store.set(MEMBER_KEY, 'B. Jones');                 // another Calendar tab picks somebody
        assert.equal(page.getCurrentMember().name, 'A. Smith', 'the grid moved off the default the picker shows');
    });
});

// ── A LOGIN WITH NO ROSTER ROW IS ASKED FOR A NAME (owner decision) ─────────────────────────────
//
// An Other Staff login (or a manager whose row is hidden) has no roster of its own. Falling back to
// CONFIG.DEFAULT_MEMBER_NAME drew an admin's roster and leave as though they were the reader's, so
// such a login meets the same "choose your name" prompt as a brand-new visitor — until it picks.
describe('a signed-in login with no visible roster row', () => {
    const HIDDEN = { name: 'C. Brown' };   // hidden: true in the fixture

    test('gets the first-run prompt, and asking whom to draw does not end it', () => {
        _session = HIDDEN;
        assert.equal(isFirstRun(), true, 'a login with no roster was shown the default member');
        assert.equal(getSelectedMemberIndex(), 0, 'premise: the index callers fall back to');
        assert.equal(isFirstRun(), true, 'asking which member to draw held the default as a choice');
    });

    test('…and still does when the saved name is its own hidden row: a row nobody can pick is no pick', () => {
        _session = HIDDEN;
        store.set(MEMBER_KEY, 'C. Brown');   // saved before the row was hidden
        assert.equal(isFirstRun(), true, 'the default member was drawn for a login with no roster');
    });

    test('the picker leads with the placeholder and selects nobody', () => {
        _session = HIDDEN;
        const pickerShows = buildPicker();
        assert.equal(pickerShows(), 'Choose a name', 'a login with no name in the list is asked for A name');
    });

    test('a pick ends the prompt, and the next load opens on it', () => {
        _session = HIDDEN;
        saveSelectedMember(1);
        assert.equal(isFirstRun(), false);
        assert.equal(getCurrentMember().name, 'B. Jones');
        assert.equal(store.get(MEMBER_KEY), 'B. Jones');
    });

    test('a saved pick of a visible member still opens on it', () => {
        _session = HIDDEN;
        store.set(MEMBER_KEY, 'B. Jones');
        assert.equal(isFirstRun(), false);
        assert.equal(getCurrentMember().name, 'B. Jones');
    });

    // THE ORDER THIS COULD BREAK: the picker asks isFirstRun BEFORE getSelectedMemberIndex clears a
    // stale saved name, and the grid asks AFTER. A page that loaded holding a removed member's name
    // must give the same answer both times, or the picker selects the default while the grid shows
    // the prompt (or the reverse).
    test('loaded with a removed member saved: the picker and the grid agree, before and after the key is cleared', async () => {
        store.set(MEMBER_KEY, 'Z. Nobody');
        const page = await import('../calendar-member.js?loaded-with-a-removed-member-and-a-hidden-login');
        _session = HIDDEN;
        assert.equal(page.isFirstRun(), true, 'before the stale key is cleared');
        const pickerShows = buildPicker(page.populateTeamMemberDropdown);
        assert.equal(pickerShows(), 'Choose a name', 'the picker selected the default member');
        assert.equal(store.get(MEMBER_KEY), undefined, 'premise: building the picker cleared the stale key');
        assert.equal(page.isFirstRun(), true, 'after the stale key is cleared, the grid would draw the default');
    });

    test('a reader with NO session who loaded with a removed member keeps the default (H1)', async () => {
        store.set(MEMBER_KEY, 'Z. Nobody');
        const page = await import('../calendar-member.js?loaded-with-a-removed-member-signed-out');
        assert.equal(page.isFirstRun(), false);
        assert.equal(page.getSelectedMemberIndex(), 0);
        assert.equal(page.isFirstRun(), false);
    });
});

// ── A SIGN-IN ON THE LOCK CARD, GRANTED IN PLACE ────────────────────────────────────────────────
//
// THE ORDER THIS COULD BREAK. The Calendar loads LOCKED with nobody signed in and a removed member's
// name saved. The print stamp asks for the member at module load, so the stale pick is cleared and
// the DEFAULT held for that nobody. Then a member signs in on the card, and the grant is IN PLACE —
// no reload to resolve the selection again. Held, the default member's calendar was drawn for them,
// under a banner naming the default, with their own personal actions withheld. The page's
// `onSignedInInPlace` lets the unchosen default go; the next ask resolves as the reload would have.
describe('a sign-in on the lock card, granted in place', () => {
    /** A page that loaded holding a removed member's pick, with nobody signed in, and stamped its print header. */
    async function lockedPageAfterLoad(/** @type {string} */ tag) {
        store.set(MEMBER_KEY, 'R. Removed');
        const page = await import(`../calendar-member.js?in-place-${tag}`);
        assert.equal(page.isFirstRun(), false, 'premise: a returning reader, not a first run');
        assert.equal(page.getCurrentMember().name, 'A. Smith', 'premise: the default, held for nobody');
        return page;
    }

    test('a member who signs in is shown their OWN calendar, not the default held for nobody', async () => {
        const page = await lockedPageAfterLoad('member');
        _session = { name: 'B. Jones' };
        page.rebaseSelectionOnSignIn();
        assert.equal(page.isFirstRun(), false);
        assert.equal(page.getCurrentMember().name, 'B. Jones', 'the default member was drawn for the member who signed in');
        assert.equal(store.get(MEMBER_KEY), 'B. Jones', 'and the next load opens on them, as the reload would have');
        assert.equal(page.takeStaleMemberName(), 'R. Removed', 'the banner still says the saved name left the roster');
    });

    test('a login with no visible roster row gets the prompt, as the reload would have given it', async () => {
        const page = await lockedPageAfterLoad('hidden-login');
        _session = { name: 'C. Brown' };   // hidden: true in the fixture
        page.rebaseSelectionOnSignIn();
        assert.equal(page.isFirstRun(), true, 'an admin\'s roster was drawn for a login with none of its own');
    });

    // Owner, 25 Dec 2026: the last person's pick was kept through a sign-out, so the next opened on their month.
    test('the LAST person’s pick is let go: whoever signs in opens on their own calendar', async () => {
        store.set(MEMBER_KEY, 'A. Smith');                       // left by the last person here
        const page = await import('../calendar-member.js?in-place-after-another');
        assert.equal(page.getCurrentMember().name, 'A. Smith', 'premise: the locked page held it');
        store.delete(MEMBER_KEY);                                // what `saveSession` does for somebody not held here
        _session = { name: 'B. Jones' };
        page.rebaseSelectionOnSignIn();
        assert.equal(page.getCurrentMember().name, 'B. Jones', 'the next person opened on the last person’s month');
        assert.equal(page.isFirstRun(), false);
    });

    test('without the rebase the default stands — the hook is what does it', async () => {
        const page = await lockedPageAfterLoad('no-rebase');
        _session = { name: 'B. Jones' };
        assert.equal(page.getCurrentMember().name, 'A. Smith', 'premise: the held default outlives the sign-in on its own');
    });

    test('the SAME person coming back keeps the calendar they had picked', async () => {
        _session = { name: 'A. Smith' };                         // held here, asked only to confirm the password
        store.set(MEMBER_KEY, 'B. Jones');                       // the colleague they were reading, still saved
        const page = await import('../calendar-member.js?in-place-same-person');
        assert.equal(page.getCurrentMember().name, 'B. Jones', 'premise');
        page.rebaseSelectionOnSignIn();
        assert.equal(page.getCurrentMember().name, 'B. Jones', 'a pick was taken away by a sign-in');
    });

    test('the page wires it into the in-place sign-in, before the grant draws anything', () => {
        // calendar-app.js builds the whole page at module scope and cannot be loaded here (as in
        // calendar-access-state.test.mjs), so its one line of wiring is read.
        const app = readFileSync(new URL('calendar-app.js', REPO_ROOT_URL), 'utf8');
        const rebase = /\brebaseSelectionOnSignIn(?: as (\w+))?/.exec(app)?.[1] ?? 'rebaseSelectionOnSignIn';
        assert.match(app, new RegExp(`^\\s*onSignedInInPlace: \\(\\) => \\{ ${rebase}\\(\\);`, 'm'),
            'the in-place sign-in no longer lets the default held for nobody go');
    });
});

// ── getCurrentMember ──────────────────────────────────────────────────────────

describe('getCurrentMember', () => {
    test('returns the member object for the selected index', () => {
        store.set(MEMBER_KEY, 'B. Jones');
        const m = getCurrentMember();
        assert.equal(m.name, 'B. Jones');
    });
});

// ── validateTeamMembers ───────────────────────────────────────────────────────

describe('validateTeamMembers', () => {
    /** Validate `members` in place of the fixture — the same array object the module reads. */
    const validating = (/** @type {any[]} */ members) => {
        const saved = FAKE_MEMBERS.slice();
        FAKE_MEMBERS.length = 0;
        FAKE_MEMBERS.push(...members);
        try { return validateTeamMembers(); } finally { FAKE_MEMBERS.length = 0; FAKE_MEMBERS.push(...saved); }
    };
    const ok = { name: 'D. Invented', currentWeek: 2, rosterType: 'fixed', role: 'CEA' };

    test('the live roster passes every check', () => {
        assert.deepEqual(validating(LIVE_MEMBERS), []);
    });

    test('an Other Staff row in the documented shape passes (roster-member-data.js)', () => {
        assert.deepEqual(validating([{ name: 'Q. Example', currentWeek: 1, rosterType: 'main', role: 'Other Staff', hidden: true, otherStaff: true }]), []);
    });

    test('the optional fields are checked too (Nov 2026) — each wrong shape is named', () => {
        const cases = /** @type {Array<[any, RegExp]>} */ ([
            [{ ...ok, role: 'Supervisor' }, /Unknown role "Supervisor"/],
            // An "Other Staff" login is one shape and holds no role (owner decision).
            [{ ...ok, role: 'Other Staff', hidden: true }, /role "Other Staff" needs otherStaff: true/],
            [{ ...ok, hidden: true, otherStaff: true }, /otherStaff needs role "Other Staff"/],
            [{ ...ok, role: 'Other Staff', otherStaff: true }, /otherStaff needs hidden: true/],
            [{ ...ok, name: REAL_CONFIG.ADMIN_NAMES[0], role: 'Other Staff', hidden: true, otherStaff: true }, /Other Staff cannot be on CONFIG\.ADMIN_NAMES/],
            [{ ...ok, startDate: new Date(2026, 5, 1, 9) }, /startDate must be a Date at midnight/],
            [{ ...ok, startDate: '2026-06-01' }, /startDate must be a Date at midnight/],
            [{ ...ok, proRatedAL: { 2026: 12.5 } }, /proRatedAL must map a year/],
            [{ ...ok, proRatedAL: { '26': 12 } }, /proRatedAL must map a year/],
            [{ ...ok, proRatedAL: 12 }, /proRatedAL must map a year/],
            // A Dispatcher's days in lieu as the clerks credit them (owner decision): a whole number a year, a Dispatcher only.
            [{ ...ok, role: 'Dispatcher', rosterType: 'dispatcher', currentWeek: 1, lieuDays: { 2026: 1.5 } }, /lieuDays must map a year/],
            [{ ...ok, role: 'Dispatcher', rosterType: 'dispatcher', currentWeek: 1, lieuDays: { 2026: -1 } }, /lieuDays must map a year/],
            [{ ...ok, role: 'Dispatcher', rosterType: 'dispatcher', currentWeek: 1, lieuDays: 2 }, /lieuDays must map a year/],
            [{ ...ok, role: 'CEA', lieuDays: { 2026: 2 } }, /lieuDays 2026 is read only for a year whose allowance is a Dispatcher/],
            [{ ...ok, rosterChanges: { from: new Date(2026, 6, 1) } }, /rosterChanges must be an array/],
            // A whole number, as a rosterChanges entry's is (audit debt 6, 16 Dec 2026): 2.5 names no week.
            [{ ...ok, rosterType: 'main', currentWeek: 2.5 }, /Invalid currentWeek/],
            [{ ...ok, rosterType: 'main', currentWeek: '2' }, /Invalid currentWeek/],
            // The base line as well as a move: either would draw a new starter another line's weeks, and say nothing.
            [{ ...ok, rosterType: 'mian', currentWeek: 3 }, /Unknown rosterType "mian"/],
            [{ ...ok, rosterType: 'ces', currentWeek: 11 }, /currentWeek 11 exceeds ces roster weeks/],
            [{ ...ok, rosterChanges: [{ from: new Date(2026, 6, 1), rosterType: 'mian', currentWeek: 3 }] }, /unknown rosterType "mian"/],
            [{ ...ok, rosterChanges: [{ from: new Date(2026, 6, 1), rosterType: 'ces', currentWeek: 11 }] }, /invalid currentWeek 11/],
            [{ ...ok, rosterChanges: [{ from: '2026-07-01', rosterType: 'ces', currentWeek: 1 }] }, /rosterChanges\[0\]\.from must be a Date/],
            [{ ...ok, rosterChanges: [{ from: new Date(2026, 8, 1), rosterType: 'ces', currentWeek: 1 },
                                      { from: new Date(2026, 6, 1), rosterType: 'main', currentWeek: 1 }] }, /sorted ascending by from/],
            [{ ...ok, roleHistory: [{ role: 'Trainee', until: new Date(2026, 6, 1) }] }, /unknown role "Trainee"/],
            [{ ...ok, roleHistory: [{ role: 'CEA', until: new Date(2026, 6, 1, 23, 59) }] }, /until must be a Date at midnight/],
            [{ ...ok, roleHistory: [{ role: 'CEA', until: new Date(2026, 8, 1) }, { role: 'CES', until: new Date(2026, 6, 1) }] }, /sorted ascending by until/],
            // A fixed member's week names a pattern, so it is bounded by the patterns that exist.
            [{ ...ok, currentWeek: Object.keys(fixedRoster).length + 1 }, /names no fixed pattern/],
            [{ ...ok, rosterChanges: [{ from: new Date(2026, 6, 1), rosterType: 'fixed', currentWeek: Object.keys(fixedRoster).length + 1 }] }, /invalid currentWeek/],
        ]);
        for (const [member, expected] of cases) {
            const errors = validating([member]);
            assert.ok(errors.some(e => expected.test(e)), `${JSON.stringify(member)} → ${JSON.stringify(errors)}`);
        }
    });

    test('a name that appears twice is named — every override is keyed on it', () => {
        const errors = validating([ok, { ...ok, currentWeek: 1 }]);
        assert.ok(errors.some(e => /D\. Invented: the name appears more than once/.test(e)), JSON.stringify(errors));
        assert.deepEqual(validating([ok, { ...ok, name: 'E. Other' }]), [], 'two names, no complaint');
    });

    test('and the well-formed optional fields pass', () => {
        assert.deepEqual(validating([{ ...ok, startDate: new Date(2026, 5, 1), proRatedAL: { 2026: 12 },
            roleHistory: [{ role: 'CEA', until: new Date(2026, 6, 1) }],
            rosterChanges: [{ from: new Date(2026, 6, 1), rosterType: 'ces', currentWeek: 10 },
                            { from: new Date(2026, 8, 1), rosterType: 'fixed', currentWeek: 4 }] }]), []);
        assert.deepEqual(validating([{ ...ok, role: 'Dispatcher', rosterType: 'dispatcher', currentWeek: 1, lieuDays: { 2026: 2, 2027: 0 } },
            { ...ok, name: 'E. Former', role: 'CES', lieuDays: { 2025: 1 }, roleHistory: [{ role: 'Dispatcher', until: new Date(2026, 0, 1) }] }]), [],
            'a Dispatcher may carry lieuDays, and a former one for a year whose allowance was a Dispatcher’s');
    });

    // Review, 30 Nov 2026: "ever a Dispatcher" let through a year the allowance never reads lieuDays for.
    test('lieuDays is refused for a year whose allowance is not a Dispatcher’s, and in any shape but a by-year map', () => {
        const former = { ...ok, name: 'E. Former', role: 'CES', roleHistory: [{ role: 'Dispatcher', until: new Date(2026, 6, 1) }] };
        assert.ok(validating([{ ...former, lieuDays: { 2026: 1 } }]).some(e => /lieuDays 2026 is read only/.test(e)),
            'a CES by 31 December 2026 has a CES allowance for 2026, which never reads lieuDays');
        assert.ok(validating([{ ...ok, lieuDays: { 2026: 1 } }]).some(e => /lieuDays 2026 is read only/.test(e)), 'never a Dispatcher');
        for (const lieuDays of [[], [1], 'two', null, { 2026: -1 }, { 2026: 1.5 }, { 26: 1 }]) {
            assert.ok(validating([{ ...ok, role: 'Dispatcher', rosterType: 'dispatcher', currentWeek: 1, lieuDays }])
                .some(e => /lieuDays must map a year/.test(e)), JSON.stringify(lieuDays));
            assert.ok(validating([/** @type {any} */ ({ ...ok, proRatedAL: lieuDays })]).some(e => /proRatedAL must map a year/.test(e)), `proRatedAL ${JSON.stringify(lieuDays)}`);
        }
    });
});

// ── THE PICKER MAY ONLY OFFER PEOPLE WHO ARE ON THE ROSTER ─────────────────────────────────────
//
// One expression builds the list — `.filter(({ member }) => !member.hidden)` — and `hidden` is
// carrying two different jobs at once on the live roster: LEAVERS, and MANAGEMENT accounts that
// exist to sign in and have no rota of their own. Deleting it offers both to everybody, and the two
// costs are different:
//
//   A LEAVER REAPPEARS in fifty pickers, with a roster the app happily projects forward from their
//   last known cycle position. Nothing errors; it reads as a colleague still on the books.
//
//   A MANAGEMENT ROW REACHES `getALEntitlement`'s null branch — the one al-contract.js's "NO ENTITLEMENT
//   ON RECORD" comment says is on no staff picker, because every Management row carries `hidden: true`. That is a guard
//   whose entire safety argument is that nobody can get to it, and THIS LINE is the argument. The
//   branch exists because the fall-through it replaced handed such a row a CEA's 32 days: a
//   complete, plausible leave figure belonging to somebody else. So the filter is not a tidiness
//   rule about who appears in a list — it is what makes a documented reachability claim true.
//
//   The cheap direction, for contrast, is REFUSING somebody who is on the roster: their own name is
//   missing from their own picker, which is loud, immediate and reported the same day.
//
// The fixture cases run on FAKE_MEMBERS; the ones that matter run on the LIVE roster, swapped into
// the same array the module reads, so a hiring or a leaver cannot turn an assertion into a
// tautology. (Measured when written: 54 rows, 10 of them hidden.)
describe('populateTeamMemberDropdown — who the picker offers', () => {
    /** Minimal element: enough for `innerHTML = ''`, `appendChild`, and the fields the module sets. */
    function makeEl(tag) {
        const el = {
            _tag: tag, _children: [],
            value: '', textContent: '', label: '', selected: false, disabled: false,
            appendChild(c) { this._children.push(c); return c; },
        };
        Object.defineProperty(el, 'innerHTML', {
            get() { return ''; },
            set(_v) { el._children.length = 0; },     // the module clears the list this way
        });
        return el;
    }

    /** Build the real dropdown against a fake document; return the flat `<option>` list. */
    function buildDropdown() {
        const select = makeEl('select');
        global.document = {
            getElementById: id => (id === 'teamMemberSelect' ? select : null),
            createElement: tag => makeEl(tag),
        };
        populateTeamMemberDropdown();
        /** @type {any[]} */
        const options = [];
        const walk = node => node._children.forEach(c => (c._tag === 'option' ? options.push(c) : walk(c)));
        walk(select);
        return { select, options };
    }

    /** Run `fn` with `members` standing in for the roster — same array object the module reads. */
    function withRoster(members, fn) {
        const saved = FAKE_MEMBERS.slice();
        FAKE_MEMBERS.length = 0;
        FAKE_MEMBERS.push(...members);
        try { return fn(); } finally {
            FAKE_MEMBERS.length = 0;
            FAKE_MEMBERS.push(...saved);
        }
    }

    /** The names the picker offers — what the reader can actually choose. */
    const offeredNames = () => buildDropdown().options
        .map(o => o.textContent)
        .filter(name => name !== 'Choose your name');

    describe('never offers somebody who is not on the roster', () => {
        test('a hidden member is absent from the list — not merely unselected', () => {
            assert.deepEqual(offeredNames(), ['A. Smith', 'B. Jones']);   // C. Brown is hidden: true
        });

        test('the live roster: every hidden row is filtered out, by name', () => {
            withRoster(LIVE_MEMBERS, () => {
                const offered = new Set(offeredNames());
                const leaked = LIVE_MEMBERS.filter(m => m.hidden && offered.has(m.name))
                    .map(m => `${m.name} (${m.role})`);
                assert.deepEqual(leaked, [],
                    'these rows are hidden and were offered anyway:\n  ' + leaked.join('\n  '));
            });
        });

        test('and the sweep is not vacuous — the live roster really does carry hidden rows', () => {
            assert.ok(LIVE_MEMBERS.some(m => m.hidden),
                'nothing on the roster is hidden, so the filter has nothing to remove and the test '
                + 'above would pass with it deleted — the fixture case still covers the rule');
        });

        test('nobody the entitlement rule cannot answer for can be selected', () => {
            // The reachability claim itself. Every row `getALEntitlement` returns null for must be
            // unreachable through the picker, because a caller that forgets the null test computes
            // `null - taken - booked` — a NUMBER, not NaN, so it renders as a leave balance.
            const unanswerable = LIVE_MEMBERS.filter(m => realGetALEntitlement(m, 2026, []) === null);
            assert.ok(unanswerable.length,
                'precondition: the live roster still has rows with no entitlement on record — if it '
                + 'does not, this test is asserting nothing and the null branch has a new argument');

            withRoster(LIVE_MEMBERS, () => {
                const offered = new Set(offeredNames());
                const reachable = unanswerable.filter(m => offered.has(m.name))
                    .map(m => `${m.name} (${m.role})`);
                assert.deepEqual(reachable, [],
                    'these accounts have no AL entitlement on record and the picker offers them, so '
                    + 'al-contract.js\'s "NO ENTITLEMENT ON RECORD" (on no staff picker) no longer holds:\n  ' + reachable.join('\n  '));
            });
        });
    });

    describe('groups the grades in the order Admin and the sign-in use', () => {
        /** The optgroup labels, top to bottom — the grade order the reader sees. */
        const groupLabels = () => buildDropdown().select._children
            .filter(c => c._tag === 'optgroup').map(c => c.label);

        test('a Dispatcher listed before the first CES still comes after CES', () => {
            // The live roster's own shape when this was found: first-appearance order
            // put Dispatcher second here and third on Admin.
            withRoster([
                { name: 'A. Smith', currentWeek: 1, role: 'CEA',        rosterType: 'main' },
                { name: 'D. Grey',  currentWeek: 1, role: 'Dispatcher', rosterType: 'dispatcher' },
                { name: 'B. Jones', currentWeek: 2, role: 'CES',        rosterType: 'ces' },
            ], () => assert.deepEqual(groupLabels(), ['CEA', 'CES', 'Dispatcher']));
        });

        test('a grade CONFIG.GRADE_ORDER does not name goes last', () => {
            withRoster([
                { name: 'E. White', currentWeek: 1, role: 'Trainee',    rosterType: 'main' },
                { name: 'B. Jones', currentWeek: 2, role: 'CES',        rosterType: 'ces' },
                { name: 'A. Smith', currentWeek: 1, role: 'CEA',        rosterType: 'main' },
            ], () => assert.deepEqual(groupLabels(), ['CEA', 'CES', 'Trainee']));
        });

        test('the live roster: the groups follow CONFIG.GRADE_ORDER exactly', () => {
            withRoster(LIVE_MEMBERS, () => {
                const present = new Set(LIVE_MEMBERS.filter(m => !m.hidden).map(m => m.role || 'CEA'));
                assert.deepEqual(groupLabels(), REAL_CONFIG.GRADE_ORDER.filter(g => present.has(g)),
                    'the Calendar picker must list grades in the order Admin\'s picker and the sign-in do');
            });
        });
    });

    describe('and never refuses somebody who is', () => {
        test('the live roster: every visible member is offered, exactly once', () => {
            withRoster(LIVE_MEMBERS, () => {
                const offered = offeredNames();
                const expected = LIVE_MEMBERS.filter(m => !m.hidden).map(m => m.name);
                assert.deepEqual([...offered].sort(), [...expected].sort(),
                    'the picker must offer every visible member and no name twice');
            });
        });

        test('the live roster: choosing a name chooses THAT person — each option carries its own row\'s index', () => {
            // calendar-app.js saves the option's value as the selection, so one off by the hidden rows above it would
            // draw a colleague's month under the name just picked.
            withRoster(LIVE_MEMBERS, () => {
                const options = buildDropdown().options.filter(o => o.value !== '');
                assert.ok(options.length > 1, 'premise: the picker offers the roster');
                for (const o of options) assert.equal(LIVE_MEMBERS[Number(o.value)]?.name, o.textContent);
            });
        });

        test('a saved member is the SELECTED option, not merely present', () => {
            store.set(MEMBER_KEY, 'B. Jones');
            const chosen = buildDropdown().options.filter(o => o.selected).map(o => o.textContent);
            assert.deepEqual(chosen, ['B. Jones']);
        });

        test('first run selects no real name — only the placeholder', () => {
            const { options } = buildDropdown();
            assert.equal(options[0].textContent, 'Choose your name');
            assert.deepEqual(options.filter(o => o.selected).map(o => o.textContent),
                ['Choose your name'],
                'a brand-new visitor must not be shown somebody else\'s roster as though it were theirs');
        });
    });
});

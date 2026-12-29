// @lane unit
/**
 * Unit tests for calendar-member.js — team member selection logic.
 * Run: node --experimental-test-module-mocks scripts/run-tests.mjs test/calendar-member.test.mjs
 *
 * Whose calendar a page opens on (a saved pick, the signed-in member, the default, nobody yet), who the picker offers,
 * and the shape checks of `validateTeamMembers`.
 */
import { test, describe, mock, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { installMemoryStorage } from '../test-fixtures/memory-storage.mjs';
import { fakeSession } from './lib/fake-session.mjs';

// Tests live in test/ but address files from the repository root.
const REPO_ROOT_URL = new URL('../', import.meta.url);

const { store } = installMemoryStorage();

const FAKE_MEMBERS = [
    { name: 'A. Smith', currentWeek: 1, role: 'CEA',        rosterType: 'main' },
    { name: 'B. Jones', currentWeek: 2, role: 'CES',        rosterType: 'ces'  },
    { name: 'C. Brown', currentWeek: 1, role: 'Dispatcher', rosterType: 'dispatcher', hidden: true },
];

// The LIVE roster and the REAL entitlement rule, reached past the mock below (`?real` is another URL, so not intercepted).
// The picker tests need both: what its filter must remove is a property of the roster people are actually on.
const realRosterData = await import('../roster-data.js?real');
const { teamMembers: LIVE_MEMBERS, CONFIG: REAL_CONFIG, fixedRoster } = realRosterData;
const { getALEntitlement: realGetALEntitlement } = await import('../al-contract.js?real');

const who = fakeSession(mock);
mock.module('../roster-data.js', {
    namedExports: { ...realRosterData,
        // The real CONFIG (the cycle lengths and grades validateTeamMembers checks against), one name swapped.
        CONFIG:      { ...REAL_CONFIG, DEFAULT_MEMBER_NAME: 'A. Smith' },
        teamMembers: FAKE_MEMBERS,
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
    who.signOut();
    takeStaleMemberName();               // clear any stale name left by the previous test
    _resetSelectionFallbackForTest();   // clear the in-memory selection backstop between tests
});

/** Run `fn` with `members` standing in for the roster, in the same array object the module reads. */
function withRoster(/** @type {any[]} */ members, /** @type {Function} */ fn) {
    const saved = FAKE_MEMBERS.slice();
    FAKE_MEMBERS.length = 0; FAKE_MEMBERS.push(...members);
    try { return fn(); } finally { FAKE_MEMBERS.length = 0; FAKE_MEMBERS.push(...saved); }
}

/** The picker as calendar-app.js builds it at start-up: its groups' labels, its options, and the name it shows selected. */
function buildPicker(populate = populateTeamMemberDropdown) {
    /** @type {any[]} */ const options = [], /** @type {string[]} */ groups = [];
    const element = (/** @type {string} */ tag) => ({ tag, kids: /** @type {any[]} */ ([]), value: '', textContent: '', selected: false,
        disabled: false, label: '', appendChild(/** @type {any} */ c) { this.kids.push(c); return c; } });
    const select = {
        appendChild(/** @type {any} */ c) { if (c.tag === 'optgroup') { groups.push(c.label); options.push(...c.kids); } else options.push(c); return c; },
        set innerHTML(/** @type {string} */ _) { options.length = groups.length = 0; }, get innerHTML() { return ''; },   // how the module clears the list
    };
    /** @type {any} */ (globalThis).document = { getElementById: (/** @type {string} */ id) => (id === 'teamMemberSelect' ? select : null), createElement: element };
    populate();
    return { options, groups, shows: () => options.find(o => o.selected)?.textContent };
}

describe('the default member', () => {
    test('is CONFIG.DEFAULT_MEMBER_NAME\'s row; missing or hidden, the first VISIBLE row, never a hidden one', () => {
        assert.equal(getDefaultMemberIndex(), 0);   // 'A. Smith'
        for (const name of ['A. Smith', 'H. Hidden'])
            withRoster([{ ...FAKE_MEMBERS[0], name, hidden: true }, { ...FAKE_MEMBERS[0], name: 'V. Visible' }],
                () => assert.equal(getDefaultMemberIndex(), 1, `${name}: a hidden row, which the picker cannot show`));
    });
});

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

describe('getSelectedMemberIndex', () => {
    test('treats a hidden saved member as not-found, falls back to default', () => {
        store.set(MEMBER_KEY, 'C. Brown');   // hidden: true in the fixture
        assert.equal(getSelectedMemberIndex(), 0);
    });

    test('auto-selects the session member when no saved name is stored, and persists the choice', () => {
        who.signInAs('B. Jones');
        assert.equal(getSelectedMemberIndex(), 1);
        assert.equal(store.get(MEMBER_KEY), 'B. Jones');
    });

    test('a saved pick that has LEFT the roster, with a member signed in: their own calendar, not the default', () => {
        store.set(MEMBER_KEY, 'Z. Leaver');
        who.signInAs('B. Jones');
        assert.equal(getCurrentMember().name, 'B. Jones', 'the default member was drawn for a signed-in member');
        assert.equal(takeStaleMemberName(), 'Z. Leaver', 'the banner still says the saved name left');
        assert.equal(store.get(MEMBER_KEY), 'B. Jones', 'and the next load opens on them');
    });

    test('an index off the end of the roster is not a pick, and saves nothing', () => {
        saveSelectedMember(99);
        assert.equal(store.get(MEMBER_KEY), undefined);
        assert.equal(isFirstRun(), true);
    });
});

describe('isFirstRun', () => {
    // Whether a member was saved is read once, at module load: the tests below that import the module afresh cover that.
    test('true for a brand-new visitor: no saved member, no session, nothing picked', () => {
        assert.equal(isFirstRun(), true);
    });

    test('false when a saved member name is present', () => {
        store.set(MEMBER_KEY, 'B. Jones');
        assert.equal(isFirstRun(), false);
    });

    test('false when a signed-in session is present', () => {
        who.signInAs('B. Jones');
        assert.equal(isFirstRun(), false);
    });

    // A first run is held for the page, as a selection is. Somebody on the "Choose whose roster to see" prompt picks a
    // colleague in ADMIN, which writes the shared key, and presses Back: the page, back from the back/forward cache, must
    // not draw that colleague under a picker still reading "Choose a name". Only a pick on THIS page ends it.
    test('a key written under a first-run page (Admin, another tab) does not end the prompt', () => {
        who.signInAs('C. Brown');                     // signed in, no visible row of their own
        const picker = buildPicker();
        assert.equal(picker.shows(), 'Choose a name', 'premise: the prompt and its placeholder');
        store.set(MEMBER_KEY, 'B. Jones');                   // Admin follows whoever it is editing
        // What renderCalendar asks next (calendar-app.js): the prompt, or whose calendar to draw.
        const drawn = isFirstRun() ? null : getCurrentMember().name;
        assert.equal(drawn, null, `the grid now draws ${drawn} under a picker still showing "${picker.shows()}"`);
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
        who.signInAs('B. Jones');                     // a sign-in on the lock card, granted in place
        rebaseSelectionOnSignIn();
        assert.equal(isFirstRun(), false, 'the member who signed in was left on the prompt');
        assert.equal(getCurrentMember().name, 'B. Jones', 'their own calendar, as the reload would have drawn');
    });

    test('a pick stands even where storage refuses to keep it (iOS private mode)', () => {
        saveSelectedMember(1);
        store.clear();   // the write silently did nothing
        assert.equal(isFirstRun(), false);
        assert.equal(getSelectedMemberIndex(), 1);
    });
});

// THE PICKER AND THE GRID NAME THE SAME PERSON FOR THE LIFE OF THE PAGE. The picker is filled ONCE, at start-up, so a grid that
// asked the shared key on every render drew one person under a picker naming another once Admin had rewritten the key.
describe('the selection a live page draws', () => {
    test('a key rewritten under the page does not move the grid off the picker', () => {
        store.set(MEMBER_KEY, 'B. Jones');
        const picker = buildPicker();
        assert.equal(picker.shows(), 'B. Jones');
        store.set(MEMBER_KEY, 'A. Smith');   // Admin, following whoever it is editing
        assert.equal(getCurrentMember().name, picker.shows(),
            'the next render drew the member Admin wrote, under a picker still naming the one on screen');
    });

    test('the signed-in member chosen at start-up is held the same way', () => {
        who.signInAs('B. Jones');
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
        // A page of its own, loaded with a name saved that has since left the roster: the "no longer on the roster" banner's case.
        store.set(MEMBER_KEY, 'Z. Nobody');
        const page = await import('../calendar-member.js?loaded-with-a-saved-member');
        assert.equal(page.getSelectedMemberIndex(), 0, 'premise: the default, after a name that left the roster');
        store.set(MEMBER_KEY, 'B. Jones');                 // another Calendar tab picks somebody
        assert.equal(page.getCurrentMember().name, 'A. Smith', 'the grid moved off the default the picker shows');
    });
});

// A LOGIN WITH NO VISIBLE ROSTER ROW IS ASKED FOR A NAME (owner decision). Falling back to CONFIG.DEFAULT_MEMBER_NAME would
// draw an admin's roster and leave as though they were the reader's.
describe('a signed-in login with no visible roster row', () => {
    beforeEach(() => { who.signInAs('C. Brown'); });   // hidden: true in the fixture

    test('gets the first-run prompt, and asking whom to draw does not end it', () => {
        assert.equal(isFirstRun(), true, 'a login with no roster was shown the default member');
        assert.equal(getSelectedMemberIndex(), 0, 'premise: the index callers fall back to');
        assert.equal(isFirstRun(), true, 'asking which member to draw held the default as a choice');
    });

    test('…and still does when the saved name is its own hidden row: a row nobody can pick is no pick', () => {
        store.set(MEMBER_KEY, 'C. Brown');   // saved before the row was hidden
        assert.equal(isFirstRun(), true, 'the default member was drawn for a login with no roster');
    });

    test('the picker leads with the placeholder and selects nobody', () => {
        assert.equal(buildPicker().shows(), 'Choose a name', 'a login with no name in the list is asked for A name');
    });

    test('a pick ends the prompt, and the next load opens on it', () => {
        saveSelectedMember(1);
        assert.equal(isFirstRun(), false);
        assert.equal(getCurrentMember().name, 'B. Jones');
        assert.equal(store.get(MEMBER_KEY), 'B. Jones');
    });

    test('a saved pick of a visible member still opens on it', () => {
        store.set(MEMBER_KEY, 'B. Jones');
        assert.equal(isFirstRun(), false);
        assert.equal(getCurrentMember().name, 'B. Jones');
    });

    // The picker asks isFirstRun BEFORE getSelectedMemberIndex clears a stale saved name, and the grid asks AFTER.
    test('loaded with a removed member saved: the picker and the grid agree, before and after the key is cleared', async () => {
        store.set(MEMBER_KEY, 'Z. Nobody');
        const page = await import('../calendar-member.js?loaded-with-a-removed-member-and-a-hidden-login');
        who.signInAs('C. Brown');
        assert.equal(page.isFirstRun(), true, 'before the stale key is cleared');
        assert.equal(buildPicker(page.populateTeamMemberDropdown).shows(), 'Choose a name', 'the picker selected the default member');
        assert.equal(store.get(MEMBER_KEY), undefined, 'premise: building the picker cleared the stale key');
        assert.equal(page.isFirstRun(), true, 'after the stale key is cleared, the grid would draw the default');
    });

    test('a reader with NO session who loaded with a removed member keeps the default', async () => {
        who.signOut();
        store.set(MEMBER_KEY, 'Z. Nobody');
        const page = await import('../calendar-member.js?loaded-with-a-removed-member-signed-out');
        assert.equal(page.isFirstRun(), false);
        assert.equal(page.getSelectedMemberIndex(), 0);
        assert.equal(page.isFirstRun(), false);
    });
});

// A SIGN-IN ON THE LOCK CARD, GRANTED IN PLACE. The Calendar loads LOCKED with a removed member's name saved. The print stamp
// asks for the member at module load, so the stale pick is cleared and the DEFAULT held for nobody. A member then signs in
// with no reload to resolve the selection again: `onSignedInInPlace` lets the unchosen default go.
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
        who.signInAs('B. Jones');
        assert.equal(page.getCurrentMember().name, 'A. Smith', 'premise: the held default outlives the sign-in on its own');
        page.rebaseSelectionOnSignIn();
        assert.equal(page.isFirstRun(), false);
        assert.equal(page.getCurrentMember().name, 'B. Jones', 'the default member was drawn for the member who signed in');
        assert.equal(store.get(MEMBER_KEY), 'B. Jones', 'and the next load opens on them, as the reload would have');
        assert.equal(page.takeStaleMemberName(), 'R. Removed', 'the banner still says the saved name left the roster');
    });

    test('a login with no visible roster row gets the prompt, as the reload would have given it', async () => {
        const page = await lockedPageAfterLoad('hidden-login');
        who.signInAs('C. Brown');   // hidden: true in the fixture
        page.rebaseSelectionOnSignIn();
        assert.equal(page.isFirstRun(), true, 'an admin\'s roster was drawn for a login with none of its own');
    });

    test('the LAST person’s pick is let go: whoever signs in opens on their own calendar', async () => {
        store.set(MEMBER_KEY, 'A. Smith');                       // left by the last person here
        const page = await import('../calendar-member.js?in-place-after-another');
        assert.equal(page.getCurrentMember().name, 'A. Smith', 'premise: the locked page held it');
        store.delete(MEMBER_KEY);                                // what `saveSession` does for somebody not held here
        who.signInAs('B. Jones');
        page.rebaseSelectionOnSignIn();
        assert.equal(page.getCurrentMember().name, 'B. Jones', 'the next person opened on the last person’s month');
        assert.equal(page.isFirstRun(), false);
    });

    test('the SAME person coming back keeps the calendar they had picked', async () => {
        who.signInAs('A. Smith');                         // held here, asked only to confirm the password
        store.set(MEMBER_KEY, 'B. Jones');                       // the colleague they were reading, still saved
        const page = await import('../calendar-member.js?in-place-same-person');
        assert.equal(page.getCurrentMember().name, 'B. Jones', 'premise');
        page.rebaseSelectionOnSignIn();
        assert.equal(page.getCurrentMember().name, 'B. Jones', 'a pick was taken away by a sign-in');
    });

    test('the page wires it into the in-place sign-in, before the grant draws anything', () => {
        // calendar-app.js builds the whole page at module scope and cannot be loaded here, so its one line of wiring is read.
        const app = readFileSync(new URL('calendar-app.js', REPO_ROOT_URL), 'utf8');
        const rebase = /\brebaseSelectionOnSignIn(?: as (\w+))?/.exec(app)?.[1] ?? 'rebaseSelectionOnSignIn';
        assert.match(app, new RegExp(`^\\s*onSignedInInPlace: \\(\\) => \\{ ${rebase}\\(\\);`, 'm'),
            'the in-place sign-in no longer lets the default held for nobody go');
    });
});

describe('validateTeamMembers', () => {
    /** Validate `members` in place of the fixture. */
    const validating = (/** @type {any[]} */ members) => withRoster(members, validateTeamMembers);
    const ok = { name: 'D. Invented', currentWeek: 2, rosterType: 'fixed', role: 'CEA' };

    test('the live roster passes every check', () => {
        assert.deepEqual(validating(LIVE_MEMBERS), []);
    });

    test('an Other Staff row in the documented shape passes (roster-member-data.js)', () => {
        assert.deepEqual(validating([{ name: 'Q. Example', currentWeek: 1, rosterType: 'main', role: 'Other Staff', hidden: true, otherStaff: true }]), []);
    });

    test('the optional fields are checked too — each wrong shape is named', () => {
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
            [{ ...ok, rosterChanges: { from: new Date(2026, 6, 1) } }, /rosterChanges must be an array/],
            // A whole number, as a rosterChanges entry's is: 2.5 names no week.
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

    // A Dispatcher's days in lieu as the clerks credit them (owner decision): a whole number a year, and only a year the allowance reads.
    test('lieuDays is refused for a year whose allowance is not a Dispatcher’s, and in any shape but a by-year map', () => {
        const former = { ...ok, name: 'E. Former', role: 'CES', roleHistory: [{ role: 'Dispatcher', until: new Date(2026, 6, 1) }] };
        assert.ok(validating([{ ...former, lieuDays: { 2026: 1 } }]).some(e => /lieuDays 2026 is read only/.test(e)),
            'a CES by 31 December 2026 has a CES allowance for 2026, which never reads lieuDays');
        assert.ok(validating([{ ...ok, lieuDays: { 2026: 1 } }]).some(e => /lieuDays 2026 is read only/.test(e)), 'never a Dispatcher');
        for (const lieuDays of [[], [1], 'two', 2, null, { 2026: -1 }, { 2026: 1.5 }, { 26: 1 }]) {
            assert.ok(validating([{ ...ok, role: 'Dispatcher', rosterType: 'dispatcher', currentWeek: 1, lieuDays }])
                .some(e => /lieuDays must map a year/.test(e)), JSON.stringify(lieuDays));
            assert.ok(validating([/** @type {any} */ ({ ...ok, proRatedAL: lieuDays })]).some(e => /proRatedAL must map a year/.test(e)), `proRatedAL ${JSON.stringify(lieuDays)}`);
        }
    });
});

// THE PICKER MAY ONLY OFFER PEOPLE WHO ARE ON THE ROSTER. One expression builds the list, `.filter(({ member }) => !member.hidden)`.
// Deleted, a row with no rota reappears in fifty pickers with a roster the app happily projects, and one with no leave
// entitlement on record reaches `getALEntitlement`'s null branch — which al-contract.js says is on no staff picker. The
// cases that matter run on the LIVE roster; a failure names a row by its number, never a colleague.
describe('populateTeamMemberDropdown — who the picker offers', () => {
    const PROMPT = 'Choose your name';
    /** The names the picker offers — what the reader can actually choose. */
    const offeredNames = () => buildPicker().options.map(o => o.textContent).filter(name => name !== PROMPT);
    const rowsOffered = (/** @type {any[]} */ rows) => withRoster(LIVE_MEMBERS, () => {
        const offered = new Set(offeredNames());
        return rows.filter(m => offered.has(m.name)).map(m => LIVE_MEMBERS.indexOf(m));
    });

    describe('never offers somebody who is not on the roster', () => {
        test('a hidden member is absent from the list — not merely unselected', () => {
            assert.deepEqual(offeredNames(), ['A. Smith', 'B. Jones']);   // C. Brown is hidden: true
        });

        test('nobody the entitlement rule cannot answer for can be selected', () => {
            // A caller that forgets the null test computes `null - taken - booked`: a NUMBER, not NaN, so a leave balance.
            const unanswerable = LIVE_MEMBERS.filter(m => realGetALEntitlement(m, 2026, []) === null);
            assert.ok(unanswerable.length, 'precondition: the live roster still has rows with no entitlement on record');
            assert.deepEqual(rowsOffered(unanswerable), [], 'rows with no AL entitlement on record are offered');
        });
    });

    describe('groups the grades in the order Admin and the sign-in use', () => {
        test('a Dispatcher listed before the first CES still comes after CES', () => {
            withRoster([
                { name: 'A. Smith', currentWeek: 1, role: 'CEA',        rosterType: 'main' },
                { name: 'D. Grey',  currentWeek: 1, role: 'Dispatcher', rosterType: 'dispatcher' },
                { name: 'B. Jones', currentWeek: 2, role: 'CES',        rosterType: 'ces' },
            ], () => assert.deepEqual(buildPicker().groups, ['CEA', 'CES', 'Dispatcher']));
        });

        test('within a grade the names run A to Z, and each still chooses its own person', () => {
            const rows = ['T. Brook', 'A. Marsh', 'K. Lane'].map((name, i) => ({ name, currentWeek: i + 1, role: 'CEA', rosterType: 'main' }));
            const pairs = () => buildPicker().options.filter(o => o.textContent !== PROMPT).map(o => [o.textContent, o.value]);
            const wanted = [['A. Marsh', '1'], ['K. Lane', '2'], ['T. Brook', '0']];
            withRoster(rows, () => assert.deepEqual(pairs(), wanted, 'one grade, no headings'));
            withRoster([...rows, { name: 'B. Jones', currentWeek: 2, role: 'CES', rosterType: 'ces' }], () => assert.deepEqual(pairs(), [...wanted, ['B. Jones', '3']]));
        });

        test('a grade CONFIG.GRADE_ORDER does not name goes last', () => {
            withRoster([
                { name: 'E. White', currentWeek: 1, role: 'Trainee',    rosterType: 'main' },
                { name: 'B. Jones', currentWeek: 2, role: 'CES',        rosterType: 'ces' },
                { name: 'A. Smith', currentWeek: 1, role: 'CEA',        rosterType: 'main' },
            ], () => assert.deepEqual(buildPicker().groups, ['CEA', 'CES', 'Trainee']));
        });

        test('the live roster: the groups follow CONFIG.GRADE_ORDER exactly', () => {
            withRoster(LIVE_MEMBERS, () => {
                const present = new Set(LIVE_MEMBERS.filter(m => !m.hidden).map(m => m.role || 'CEA'));
                assert.deepEqual(buildPicker().groups, REAL_CONFIG.GRADE_ORDER.filter(g => present.has(g)),
                    'the Calendar picker must list grades in the order Admin\'s picker and the sign-in do');
            });
        });
    });

    describe('and never refuses somebody who is', () => {
        test('the live roster: every visible member is offered, exactly once', () => {
            withRoster(LIVE_MEMBERS, () => {
                const offered = offeredNames();
                const times = LIVE_MEMBERS.map((m, row) => ({ row, times: offered.filter(n => n === m.name).length, want: m.hidden ? 0 : 1 }));
                assert.deepEqual(times.filter(t => t.times !== t.want), [], 'by row number: offered the wrong number of times');
                assert.equal(offered.length, times.filter(t => t.want).length, 'and nobody else');
                assert.ok(times.some(t => !t.want), 'premise: the live roster carries hidden rows');
            });
        });

        test('the live roster: choosing a name chooses THAT person — each option carries its own row\'s index', () => {
            // calendar-app.js saves the option's value as the selection, so one off by the hidden rows above it would
            // draw a colleague's month under the name just picked.
            withRoster(LIVE_MEMBERS, () => {
                const options = buildPicker().options.filter(o => o.value !== '');
                assert.ok(options.length > 1, 'premise: the picker offers the roster');
                assert.deepEqual(options.filter(o => LIVE_MEMBERS[Number(o.value)]?.name !== o.textContent).map(o => Number(o.value)), [], 'by row number');
            });
        });

        test('a saved member is the SELECTED option, and the only one', () => {
            store.set(MEMBER_KEY, 'B. Jones');
            assert.deepEqual(buildPicker().options.filter(o => o.selected).map(o => o.textContent), ['B. Jones']);
        });

        test('first run selects no real name — only the placeholder', () => {
            const { options } = buildPicker();
            assert.equal(options[0].textContent, PROMPT);
            assert.deepEqual(options.filter(o => o.selected).map(o => o.textContent), [PROMPT],
                'a brand-new visitor must not be shown somebody else\'s roster as though it were theirs');
        });
    });
});

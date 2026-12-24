// @lane hygiene
// @ts-nocheck
/**
 * hidden-member-visibility.test.mjs — a leaver is off the roster everywhere it is LISTED.
 *
 * `hidden: true` is how this app retires somebody. Nothing is deleted — their overrides and their pay
 * namespace stay on record — so the flag is the only thing standing
 * between a person who has left and every surface that lists staff.
 *
 * THE EXPENSIVE DIRECTION IS SHOWING THEM, and it is silent. The non-Management hidden rows in the
 * live roster are a CEA, a CES and a Dispatcher — each shares a grade with people who are still
 * here — so a leak does not produce a strange extra category anybody would query. It produces one
 * more name in an existing optgroup, or one more row in an existing grade tab, drawn from their old
 * base pattern in exactly the style of the colleagues either side of them. A manager then books
 * leave against it, or reads a week as covered by somebody who no longer works here. Nothing
 * errors and nothing looks wrong.
 *
 * Refusing too widely is the cheap direction: a current member vanishing from a picker is reported
 * the same morning.
 *
 * ── WHY THIS IS FIVE COPIES AND NOT ONE ────────────────────────────────────────────────────────
 *
 * The rule is written out five times in the served tree: `calendar-member.js`'s own picker (already
 * guarded, in calendar-member.test.mjs), `calendar-team-view.js`'s grade grid (through `hasTeamGradeLine`
 * in roster-data.js, which "Who's on with me" asks too), and three places in
 * `admin-app.js`. They AGREE — every one is the same `!m.hidden` predicate — and the last block
 * here asserts that they still do rather than taking it on trust, because a divergence is worse
 * than any single wrong copy: two surfaces would then give different answers to "who is on the
 * roster" with nothing between them to say so.
 *
 * They were left as five rather than folded into one exported predicate deliberately. The sites
 * span three served files and eight expressions (four more sit in `calendar-member.js`'s index
 * lookups), the rule is a single negated flag whose meaning is documented on the field itself in
 * `roster-member-data.js`, and `admin-app.js` is a coordinator already near its ratchet cap.
 * Centralising would edit three served files to save one token each — and would protect nothing on
 * its own, because the mutation that actually walked past every suite was a call site dropping the
 * filter altogether. Only a test sees that. So: a test.
 *
 * ── WHAT IS EXECUTED AND WHAT IS PINNED ────────────────────────────────────────────────────────
 *
 * The Team Week View is EXECUTED. Its graph imports no Firebase and it renders through a single
 * `innerHTML` assignment, so the grid a member actually reads can be built here and searched for
 * names that should not be in it.
 *
 * `admin-app.js`'s three are pinned against its source. They sit inside its `init()`
 * behind the session guard, the login overlay and the Firestore client — reachable only by mocking
 * the coordinator's entire import graph, which would test the mocks. Each pin names one site and
 * was verified by deleting the filter it names.
 */

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { publicNames } from './lib/source-scan.mjs';

// Tests live in test/ but address files from the repository root (moved 24 Nov 2026).
const REPO_ROOT_URL = new URL('../', import.meta.url);

const read = f => readFileSync(new URL(`./${f}`, REPO_ROOT_URL), 'utf8');

// ── A document the render can reach, installed before anything is imported ──────────────────────
// The module touches the DOM in six places and only one matters here: it looks up
// `#calendarDisplay` and assigns the whole week's table to its `innerHTML`. Everything else is
// chrome that guards on a missing element, so a document answering `null` to every other id lets
// the render run untouched.
const _display = { innerHTML: '', setAttribute() {}, querySelector: () => null, contains: () => false };
const _lsStore = new Map();
globalThis.localStorage = {
    getItem: k => (_lsStore.has(k) ? _lsStore.get(k) : null),
    setItem: (k, v) => _lsStore.set(k, String(v)),
    removeItem: k => _lsStore.delete(k),
    key: i => [..._lsStore.keys()][i],
    get length() { return _lsStore.size; },
};
globalThis.document = {
    getElementById: id => (id === 'calendarDisplay' ? _display : null),
    querySelector: () => null,
    createElement: () => ({ id: '', textContent: '', remove() {} }),
    head: { appendChild() {} },
    body: { classList: { toggle() {} } },
    activeElement: null,
};
globalThis.requestAnimationFrame = fn => fn();

const { teamMembers, TEAM_GRADES, isOtherStaff, hasTeamGradeLine } = await import('../roster-data.js');
const { initTeamView } = await import('../calendar-team-view.js');
const { weekStartForMonth } = await import('../calendar-team-week.js');
const { noteKnowledge, forget: forgetKnowledge } = await import('../calendar-data-state.js');

const HIDDEN  = teamMembers.filter(m => m.hidden);
const VISIBLE = teamMembers.filter(m => !m.hidden);

// ───────────────────────────────────────────────────────────────────────────────────────────────
// Preconditions — these tests are only worth anything while the roster can actually leak
// ───────────────────────────────────────────────────────────────────────────────────────────────

describe('preconditions', () => {
    test('the live roster still has hidden rows to leak, and visible ones to lose', () => {
        assert.ok(HIDDEN.length > 0,  'nothing below can fail if no member is hidden');
        assert.ok(VISIBLE.length > 0, 'the roster cannot be entirely hidden');
    });

    test('a hidden row shares a grade with current staff, so a leak would blend in', () => {
        // This is what makes the failure silent rather than obvious, and it is why the tests below
        // check NAMES rather than counting categories.
        const staffedGrades = new Set(VISIBLE.map(m => m.role));
        const blending = HIDDEN.filter(m => staffedGrades.has(m.role)).map(m => `${m.name} (${m.role})`);
        assert.ok(blending.length > 0,
            'expected at least one hidden member in a grade that is still staffed — if that ever '
            + 'stops being true the leak becomes visible, and these tests are still correct');
    });
});

// ───────────────────────────────────────────────────────────────────────────────────────────────
// DRAWING A LEAVER — the Team Week View, executed
// ───────────────────────────────────────────────────────────────────────────────────────────────

/**
 * Renders the team grid for one grade and returns the markup it wrote.
 *
 * The opening grade is whichever role the signed-in member holds, so the grade is chosen by handing
 * `getSelectedMemberIndex` the index of a current member of it — the module's own route, not a
 * reach into its internals. `monthKey` is injected, so the test supplies its own spelling and seeds
 * `calendar-data-state` with the same one: the grid is WITHHELD unless the week's months are known,
 * which is a separate rule — the states in calendar-data-state.test.mjs, Team View's use of them in
 * the block after the next one.
 */
function renderTeamGrid(grade) {
    const idx = teamMembers.findIndex(m => !m.hidden && m.role === grade);
    assert.ok(idx >= 0, `no current member holds the grade ${grade} — cannot open that tab`);

    const monthKey = (y, m) => `${y}-${String(m + 1).padStart(2, '0')}`;
    const now = new Date();
    for (let i = -2; i <= 2; i++) {
        const d = new Date(now.getFullYear(), now.getMonth() + i, 1);
        noteKnowledge([monthKey(d.getFullYear(), d.getMonth())], 'authoritative');
    }

    _display.innerHTML = '';
    const tv = initTeamView({
        rosterOverridesCache: new Map(),
        ensureOverridesCached() {},
        monthKey,
        clearFetchedMonth() {},
        getSelectedMemberIndex: () => idx,
        isFirstRun: () => false,
        renderCalendar() {},
        _pushOverlayState() {},
        _clearOverlayHistory() {},
    });
    tv.restoreTeamView();
    assert.ok(tv.isGridShown(),
        `the ${grade} grid withheld its shift data — the harness, not the rule, is wrong`);
    return _display.innerHTML;
}

/** The names the rendered grid actually puts in its row headings. */
const rowNames = html => [...html.matchAll(/class="tv-name-col">([^<]*)</g)]
    .map(m => m[1].replace('&shy;', ''))   // where a long surname may break
    .filter(n => n !== 'Name');

describe('the Team Week View never draws somebody who has left', () => {
    for (const grade of TEAM_GRADES) {
        test(`${grade}: no hidden row appears in the grid — and every CURRENT member of the grade is drawn`, () => {
            // One drawing, both directions: the leak first, named, and then exactly the grade's current staff,
            // because a grid that draws nobody satisfies the leak check alone — and filtering too hard is the
            // other way this rule goes wrong.
            const names = rowNames(renderTeamGrid(grade));
            const leaked = HIDDEN.filter(m => names.includes(m.name)).map(m => `${m.name} (${m.role})`);
            assert.deepEqual(leaked, [],
                `these rows are hidden and were drawn in the ${grade} grid anyway:\n  ` + leaked.join('\n  '));
            const expected = VISIBLE.filter(m => m.role === grade).map(m => m.name).sort();
            assert.ok(expected.length > 0, `premise: the ${grade} grade has current staff to draw`);
            assert.deepEqual([...names].sort(), expected,
                `the ${grade} grid must list every current ${grade} and nobody else`);
        });
    }

    test('a grade whose only members are hidden draws the empty state, not their names', () => {
        // Management is exactly that grade today — every row carries `hidden: true`. It has no tab
        // of its own (TEAM_GRADES is a fixed three), which is the belt; this is the braces, and it
        // is what the filter would have to be doing for the belt to matter.
        const allHiddenGrades = [...new Set(HIDDEN.map(m => m.role))]
            .filter(role => !VISIBLE.some(m => m.role === role));
        assert.ok(allHiddenGrades.length > 0, 'expected at least one wholly-hidden grade (Management)');
        for (const role of allHiddenGrades) {
            assert.ok(!TEAM_GRADES.includes(role),
                `${role} has no current staff but has a grade tab — it would render a grid of leavers`);
        }
    });
});

// ───────────────────────────────────────────────────────────────────────────────────────────────
// …AND A WEEK IT DOES NOT KNOW DRAWS NOBODY AT ALL — CALENDAR_DATA.md invariant 1, on this surface
// ───────────────────────────────────────────────────────────────────────────────────────────────
//
// The harness above seeds every month `authoritative` and asserts the grid IS drawn. This is the other
// direction (10 Nov 2026, contracts-a-2): a week whose overrides have not loaded, or failed to, must
// draw no member row, because a row drawn from the base roster shows a colleague on leave as working.
// Forcing Team View's `_withheld` to false left every suite in every lane green. The week is opened
// through `getDisplayedMonth` on a month that is not this one, so it is the week holding that month's
// 1st — two months, which is what lets the worse-known-month rule be asserted at all.

describe('the Team Week View draws no row for a week it does not know (CALENDAR_DATA.md 1)', () => {
    const monthKey = (y, m) => `${y}-${String(m + 1).padStart(2, '0')}`;
    // The first month after next whose 1st is not a Sunday, so its opening week straddles two months.
    const shown = (() => {
        const now = new Date();
        for (let i = 2; ; i++) {
            const d = new Date(now.getFullYear(), now.getMonth() + i, 1);
            if (d.getDay() !== 0) return { month: d.getMonth(), year: d.getFullYear() };
        }
    })();
    const start = weekStartForMonth(shown, new Date());
    const end = new Date(start); end.setDate(end.getDate() + 6);
    const [EARLIER, LATER] = [start, end].map(d => monthKey(d.getFullYear(), d.getMonth()));

    /** Open Team View on that week with the two months known as given; return what it drew. */
    function openWith(earlier, later) {
        forgetKnowledge();
        if (earlier !== 'unknown') noteKnowledge([EARLIER], earlier);
        if (later !== 'unknown') noteKnowledge([LATER], later);
        _display.innerHTML = '';
        const idx = teamMembers.findIndex(m => !m.hidden && m.role === 'CEA');
        const tv = initTeamView({
            rosterOverridesCache: new Map(), ensureOverridesCached() {}, monthKey, clearFetchedMonth() {},
            getSelectedMemberIndex: () => idx, isFirstRun: () => false, renderCalendar() {},
            getDisplayedMonth: () => shown, _pushOverlayState() {}, _clearOverlayHistory() {},
        });
        tv.toggleTeamView();
        return { html: _display.innerHTML, shown: tv.isGridShown() };
    }

    test('premise: the week straddles two months, and known months draw the whole grade', () => {
        assert.notEqual(EARLIER, LATER, 'the week must span two months for the half-known cases to mean anything');
        const { html, shown: drawn } = openWith('authoritative', 'authoritative');
        assert.equal(drawn, true);
        assert.ok(rowNames(html).length > 0, 'a known week must draw its rows, or the cases below prove nothing');
    });

    test('a week not read yet draws no row — it waits, and says so', () => {
        const { html, shown: drawn } = openWith('unknown', 'unknown');
        assert.equal(drawn, false, 'isGridShown must not report a roster on screen');
        assert.deepEqual(rowNames(html), [], 'a row here is the base roster drawn as though it were known');
        assert.match(html, /Checking this week/);
        assert.match(html, /role="status"/);
    });

    test('a week whose read FAILED draws no row either, and offers Try again', () => {
        const { html, shown: drawn } = openWith('error', 'error');
        assert.equal(drawn, false);
        assert.deepEqual(rowNames(html), []);
        assert.match(html, /Couldn’t check this week/);
        assert.match(html, /id="tvRetry"/);
    });

    test('a week is only as known as its WORSE month — one known month does not draw it', () => {
        for (const [earlier, later] of [['authoritative', 'unknown'], ['unknown', 'authoritative'], ['authoritative', 'error']]) {
            const { html } = openWith(earlier, later);
            assert.deepEqual(rowNames(html), [], `${EARLIER} ${earlier}, ${LATER} ${later}: no row may be drawn`);
        }
    });

    test('a CACHED week is still a grid: a saved copy is drawn, not withheld', () => {
        // The careless fix in the other direction — hiding good data behind a wait that never clears.
        const { html, shown: drawn } = openWith('cached', 'authoritative');
        assert.equal(drawn, true);
        assert.ok(rowNames(html).length > 0);
    });
});

// ───────────────────────────────────────────────────────────────────────────────────────────────
// OFFERING A LEAVER — admin.html's staff pickers, pinned at source
// ───────────────────────────────────────────────────────────────────────────────────────────────

describe('admin.html never offers somebody who has left', () => {
    const src = publicNames(read('admin-app.js'));

    test('the optgroup LIST is built from current members only', () => {
        // Dropping the filter here leaks no name — the per-role list below still refuses — it adds
        // an empty "Management" optgroup to every staff picker on the page. Cheap and visible, and
        // pinned because the fix for it sits one character from the expensive one.
        assert.match(src, /new Set\(teamMembers\.filter\((\w+) => !\1\.hidden\)\.map\((\w+) => \2\.role\)\)/,
            'the optgroup roles must come from non-hidden members — otherwise a grade with nobody '
            + 'left in it still gets a heading in every picker');
    });

    test('the members inside each optgroup are filtered — this is the leak', () => {
        assert.match(src, /teamMembers\.filter\((\w+) => \1\.role === \w+ && !\1\.hidden\)/,
            'the staff pickers must omit hidden members; without it a leaver is offered in the '
            + 'Change a Shift, Annual Leave and Absence pickers, beside real colleagues');
    });

    test('a SAVED member name is re-checked against the roster before it is restored', () => {
        // The saved name outlives the person. Restoring one that is no longer selectable blanks the
        // staff picker (v12.32) — and the moment the option existed again it would silently re-point
        // the page at a leaver.
        assert.match(src, /teamMembers\.find\((\w+) => \1\.name === \w+ && !\1\.hidden\)/,
            'the restored member must still be selectable; a stale name is rejected, not trusted');
    });

    test('every LIST admin-app.js builds out of the roster asks about `hidden`', () => {
        // A guard on three named expressions is worth nothing if a fourth arrives. The rule is
        // about lists, not lookups: `.filter` produces a set of people somebody will be shown,
        // while `.find(m => m.name === …)` resolves ONE record by name and must keep working for a
        // leaver (a manager still reads their saved changes and their entitlement).
        const lists = [...src.matchAll(/teamMembers\.filter\([^\n]*/g)].map(m => m[0]);
        assert.ok(lists.length >= 2, 'expected the two picker lists — has the dropdown moved?');
        const unfiltered = lists.filter(expr => !/hidden/.test(expr));
        assert.deepEqual(unfiltered, [],
            'admin-app.js builds a list of members without asking about `hidden`:\n  ' + unfiltered.join('\n  '));
    });
});

// ───────────────────────────────────────────────────────────────────────────────────────────────
// …AND THE ROW IT MARKS AS THE READER'S OWN IS THE MEMBER SIGNED IN (17 Nov 2026)
// ───────────────────────────────────────────────────────────────────────────────────────────────
//
// Executed through the same harness, because it is the same grid. The mark followed the PICKER: on a
// colleague's calendar it called the colleague "you", and on the staff PIN it marked whoever was
// chosen last on that machine. Two current CEAs are taken from the roster by position, so no name is
// written down here.

describe('the row marked as the reader\'s own is the member signed in — never the picker\'s choice', () => {
    const monthKey = (y, m) => `${y}-${String(m + 1).padStart(2, '0')}`;
    // Names an HTML escape would leave alone, so the drawn heading can be compared with the name.
    const [first, second] = VISIBLE.filter(m => m.role === 'CEA' && /^[A-Za-z. -]+$/.test(m.name));
    const indexOf = m => teamMembers.indexOf(m);

    /** Draw the CEA week with the picker on `shown` and `own` signed in; return the names marked as "mine". */
    function markedRows(shown, own) {
        const now = new Date();
        for (let i = -2; i <= 2; i++) {
            const d = new Date(now.getFullYear(), now.getMonth() + i, 1);
            noteKnowledge([monthKey(d.getFullYear(), d.getMonth())], 'authoritative');
        }
        _display.innerHTML = '';
        const tv = initTeamView({
            rosterOverridesCache: new Map(), ensureOverridesCached() {}, monthKey, clearFetchedMonth() {},
            getSelectedMemberIndex: () => indexOf(shown), isFirstRun: () => false, ownName: () => own,
            renderCalendar() {}, _pushOverlayState() {}, _clearOverlayHistory() {},
        });
        tv.restoreTeamView();
        assert.ok(tv.isGridShown(), 'the CEA grid withheld its rows — the harness, not the rule, is wrong');
        return [..._display.innerHTML.matchAll(/<tr class="tv-my-row"><th scope="row" class="tv-name-col">([^<]*)</g)].map(m => m[1]);
    }

    test('premise: two current CEAs to tell apart', () => {
        assert.ok(first && second, 'the roster no longer has two CEAs with plain names — pick the pair another way');
    });

    test('signed in and reading their own calendar: their row is marked', () => {
        assert.deepEqual(markedRows(first, first.name), [first.name]);
    });

    test('signed in and reading a COLLEAGUE\'s calendar: still their own row, never the colleague\'s', () => {
        assert.deepEqual(markedRows(second, first.name), [first.name],
            'the picker\'s member was marked as the reader\'s own row');
    });

    test('an Other Staff login, or nobody signed in: no row is marked, whoever was chosen last', () => {
        assert.deepEqual(markedRows(second, null), [],
            'a station PC marked the last-chosen colleague as the reader');
    });
});

// ───────────────────────────────────────────────────────────────────────────────────────────────
// THE FIVE COPIES SAY THE SAME THING
// ───────────────────────────────────────────────────────────────────────────────────────────────

describe('the copies agree', () => {
    test('the team grid filters on `hidden` alone, exactly as the admin pickers do', () => {
        const tv = publicNames(read('calendar-team-view.js'));
        assert.match(tv, /teamMembers\.filter\((\w+) => hasTeamGradeLine\(\1\) && \1\.role === \w+\)/,
            'the team grid must filter through `hasTeamGradeLine` — the predicate "Who’s on with me" shares');
        // …and that predicate is `hidden` alone plus the grade, on every live row: a managerOnly or startDate rule
        // grown inside it would change both surfaces at once, with nothing at either call site to show it.
        const differ = teamMembers.filter(m => hasTeamGradeLine(m) !== (!m.hidden && TEAM_GRADES.includes(m.role))).map(m => m.name);
        assert.deepEqual(differ, [], 'hasTeamGradeLine answers differently from "not hidden, a team grade" for:\n  ' + differ.join('\n  '));
    });

    test('no surface excludes managerOnly rows on its own', () => {
        // If one surface starts treating managerOnly as a second reason to omit somebody and
        // another does not, the two give different answers to the same question. Today they are
        // kept out of both because every Management row ALSO carries `hidden`, which is a coupling
        // worth stating rather than discovering.
        for (const f of ['calendar-team-view.js', 'admin-app.js', 'calendar-member.js']) {
            assert.doesNotMatch(read(f), /managerOnly/,
                `${f} has grown its own managerOnly rule — every listing surface must agree, so `
                + 'either all of them exclude it or none of them do');
        }
    });

    test('Other Staff rows are hidden rows too, and never also Management (owner, 23 Nov 2026)', () => {
        // The same coupling for the second login-only grade: `hidden` keeps them off every list, and the sign-in
        // picks them by their own flag — a row with both flags would be offered under two grades.
        const leaky = teamMembers.filter(m => isOtherStaff(m) && (!m.hidden || m.managerOnly)).map(m => m.name);
        assert.deepEqual(leaky, [], 'these Other Staff rows are not hidden, or are also managerOnly:\n  ' + leaky.join('\n  '));
    });

    test('managerOnly rows are hidden rows, which is the only reason they stay out of the lists', () => {
        const leaky = teamMembers.filter(m => m.managerOnly && !m.hidden).map(m => m.name);
        assert.deepEqual(leaky, [],
            'these accounts are managerOnly and NOT hidden, so every picker and the team grid would '
            + 'offer them as staff with no roster of their own:\n  ' + leaky.join('\n  '));
    });
});

// ───────────────────────────────────────────────────────────────────────────────────────────────
// THE TEAM WEEK DRAWS A DAY AS THE CALENDAR DOES — overrides, Sundays and Christmas, through the real grid
// ───────────────────────────────────────────────────────────────────────────────────────────────
// Team View works out every cell through its own `effectiveDay` → `resolveDayShift`, with four inputs: the saved
// change, and whether the date is a Sunday, a Christmas-leave day for that member, or Christmas or Boxing Day.
// Nothing ran that line with a change in the cache, so any of the four could be dropped and every test stayed
// green. This draws the 2026 Christmas week (Sunday 20 to Saturday 26 December) through the real grid, with a
// change in the cache for each input, and reads the cells.

describe('the Team Week View resolves each day as every other surface does', () => {
    const WEEK = ['2026-12-20', '2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24', '2026-12-25', '2026-12-26'];
    const monthKey = (/** @type {number} */ y, /** @type {number} */ m) => `${y}-${String(m + 1).padStart(2, '0')}`;

    /**
     * Draw the week with `changes` in the shared cache and return each named member's seven cells, as markup.
     * @param {string} grade @param {Record<string, any>} changes  "name|iso" → the saved change
     * @param {string} [iso] a day in the week to draw — the Christmas week unless another is asked for
     */
    async function drawChristmasWeek(grade, changes, iso = '2026-12-23') {
        const [y, mo] = iso.split('-').map(Number);
        noteKnowledge([-1, 0, 1].map(d => { const at = new Date(y, mo - 1 + d, 1); return monthKey(at.getFullYear(), at.getMonth()); }), 'authoritative');
        _display.innerHTML = '';
        const idx = teamMembers.findIndex(m => !m.hidden && m.role === grade);
        const tv = initTeamView({
            rosterOverridesCache: new Map(Object.entries(changes)),
            ensureOverridesCached() {}, monthKey, clearFetchedMonth() {},
            getSelectedMemberIndex: () => idx, isFirstRun: () => false, renderCalendar() {},
            _pushOverlayState() {}, _clearOverlayHistory() {},
        });
        tv.showWhoIsOn({ name: teamMembers[idx].name, iso });
        assert.ok(tv.isGridShown(), 'the Christmas week was withheld — the harness, not the rule, is wrong');
        return (/** @type {string} */ name) => {
            const row = _display.innerHTML.match(new RegExp(`<th scope="row" class="tv-name-col">${name.replace('.', '\\.')}</th>(.*?)</tr>`))?.[1];
            assert.ok(row, `${name} has no row in the drawn week`);
            return [...row.matchAll(/<td class="tv-cell[^"]*"[^>]*>(.*?)<\/td>/g)].map(m => m[0]);
        };
    }

    test('a change in the cache is drawn: an absence on a weekday shows as the absence', async () => {
        const m = /** @type {any} */ (teamMembers.find(t => !t.hidden && t.role === 'CEA'));
        const cells = await drawChristmasWeek('CEA', { [`${m.name}|2026-12-22`]: { type: 'sick', value: 'SICK', memberName: m.name, date: '2026-12-22' } });
        assert.match(cells(m.name)[WEEK.indexOf('2026-12-22')], /🪑/, 'the absence saved for Tuesday is not drawn');
    });

    // THE FIFTH INPUT (test audit, 22 Dec 2026): a change is read from the cache only from the member's FIRST DAY on
    // (`isBeforeMemberStart` — "always use this helper", CLAUDE.md). The four tests here each drop one argument of the
    // resolver; the guard on what is handed to it could be replaced by `true` with every lane green, and a turn saved
    // against a new starter before they joined would be drawn in the week their colleagues read. Drawn twice, so the
    // refusal is not the cache failing: the same change on the first day itself IS drawn.
    test('a change saved for a day BEFORE a member started is not drawn — the same change on their first day is', async () => {
        const m = /** @type {any} */ (teamMembers.find(t => !t.hidden && TEAM_GRADES.includes(t.role) && t.startDate && /^[A-Za-z. -]+$/.test(t.name)
            && !(t.startDate.getMonth() === 11 && [25, 26, 27].includes(t.startDate.getDate()))));
        assert.ok(m, 'premise: a current member on a Team View grade has a start date');
        const first = new Date(m.startDate.getFullYear(), m.startDate.getMonth(), m.startDate.getDate(), 12);
        const before = new Date(first); before.setDate(before.getDate() - 1);
        const isoOf = (/** @type {Date} */ d) => `${monthKey(d.getFullYear(), d.getMonth())}-${String(d.getDate()).padStart(2, '0')}`;
        for (const [day, drawn] of /** @type {[Date, boolean][]} */ ([[first, true], [before, false]])) {
            const iso = isoOf(day);
            const cells = await drawChristmasWeek(m.role, { [`${m.name}|${iso}`]: { type: 'rdw', value: '07:00-15:00', memberName: m.name, date: iso } }, iso);
            assert.equal(/💼/.test(cells(m.name)[day.getDay()]), drawn,
                drawn ? `premise: a rest day worked on ${iso}, the first day, is drawn` : `a turn saved for ${iso}, the day before they started, was drawn`);
        }
    });

    test('leave saved on a SUNDAY is not drawn — Sundays are uncontracted, as on the Calendar', async () => {
        const m = /** @type {any} */ (teamMembers.find(t => !t.hidden && t.role === 'CEA'));
        const cells = await drawChristmasWeek('CEA', { [`${m.name}|2026-12-20`]: { type: 'annual_leave', value: 'AL', memberName: m.name, date: '2026-12-20' } });
        assert.doesNotMatch(cells(m.name)[WEEK.indexOf('2026-12-20')], /🏖️/, 'leave on a Sunday was drawn as leave');
    });

    test('a member Christmas leave is due to, with nothing saved, is drawn on leave on Christmas Day', async () => {
        const { isChristmasLeaveDay: due } = await import('../christmas-leave.js');
        const xmas = new Date('2026-12-25T12:00:00');
        const m = teamMembers.find(t => !t.hidden && TEAM_GRADES.includes(t.role) && due(t, xmas));
        assert.ok(m, 'premise: somebody on a Team View grade is due Christmas leave in 2026');
        const cells = await drawChristmasWeek(m.role, {});
        assert.match(cells(m.name)[WEEK.indexOf('2026-12-25')], /🏖️/, 'Christmas leave due with nothing saved is not drawn');
    });

    test('a Spare turn saved on BOXING DAY is not drawn — Spare is never recorded at Christmas', async () => {
        const m = /** @type {any} */ (teamMembers.find(t => !t.hidden && t.role === 'CEA'));
        const cells = await drawChristmasWeek('CEA', { [`${m.name}|2026-12-26`]: { type: 'spare_shift', value: 'SPARE', memberName: m.name, date: '2026-12-26' } });
        assert.doesNotMatch(cells(m.name)[WEEK.indexOf('2026-12-26')], /📋/, 'a Spare turn on Boxing Day was drawn');
    });
});

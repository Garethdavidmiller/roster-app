// @lane hygiene
/**
 * Unit tests for auth-policy.js — the page-authorisation layer (Phase 3).
 * `requirePageAuth` is pure (explicit roles); `requirePage`/`rolesFor` read the real CONFIG.
 * No mocks. Part of test:hygiene.
 */
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { requirePageAuth, requirePage, rolesFor, PAGE_POLICIES, DECISIONS, navGatesFor, canOpenNewlink, canOpenSelector, linkDesignerEnabled } from '../auth-policy.js';
import { CONFIG, teamMembers } from '../roster-data.js';
import { serveInventedRows, inventedRow } from '../test-fixtures/invented-members.mjs';

// Real role names, derived from CONFIG so the tests don't hard-code (and don't break if a name
// changes). A synthetic name guaranteed to hold NO role.
const ADMIN     = CONFIG.ADMIN_NAMES[0];
const MANAGER   = CONFIG.MANAGER_NAMES[0];
// The link designers. The admin alone since 9 Nov 2026 (owner: "hide the link designer page from everyone apart from
// me"), so no real name is a designer and nothing else any more: the designer rows below run over the whole list, and
// the designer-but-not-admin seat is held by claimsForTier (roster-parse-helpers.test.mjs) and by the browser specs,
// which give themselves a designer list of their own (e2e/fixtures.js → withLinksDesigners).
const DESIGNERS = CONFIG.LINKS_DESIGNERS;
const PLAIN     = 'Z. Nobody';   // in no role list

const ROLES = { admin: { admin: true }, manager: { manager: true }, designer: { designer: true }, none: {} };
const snap  = (status, member = null) => ({ status, member });

describe('rolesFor (real CONFIG)', () => {
    test('admin name → admin true', () => assert.equal(rolesFor(ADMIN).admin, true));
    test('manager name → manager true, admin false', () => {
        const r = rolesFor(MANAGER);
        assert.equal(r.manager, true); assert.equal(r.admin, false);
    });
    test('designer follows LINKS_DESIGNERS: every name on it, and nobody outside it', () => {
        assert.ok(DESIGNERS.length > 0, 'somebody can open the Link Designer');
        for (const n of DESIGNERS) assert.equal(rolesFor(n).designer, true, `${n} is on the list`);
        assert.ok(!DESIGNERS.includes(MANAGER), 'premise: the manager below is not a designer');
        assert.equal(rolesFor(MANAGER).designer, false, 'a manager is not thereby a designer');
        assert.equal(rolesFor(PLAIN).designer, false);
    });
    // deepEqual, not a per-flag check: the SHAPE is the contract. `requirePageAuth` reads
    // `roles[r]` for each name in a page's role list, so a flag that quietly stops being returned
    // makes every page requiring it fail closed — and a flag that quietly appears is a new
    // privilege nobody reviewed. Either way the shape is what has to be pinned.
    const NO_ROLES = { admin: false, manager: false, designer: false, newlinkPreview: false, newlinkAudience: false, otherStaff: false };
    test('a name in no list → all false', () => assert.deepEqual(rolesFor(PLAIN), NO_ROLES));
    test('null/undefined → all false', () => {
        assert.deepEqual(rolesFor(null), NO_ROLES);
        assert.deepEqual(rolesFor(undefined), NO_ROLES);
    });
});

// THE CALENDAR IS NAMED-ONLY, BUT NOT AT THIS LAYER (calendar audit, debt 2, 16 Dec 2026). Its own gate
// (calendar-access.js) decides, and only a member's sign-in opens it; the page policy leaves the PAGE open so the lock
// card, the drawer and the guides load for a signed-out reader. `requireNamed: true` here would put the Calendar
// through startPage (page-contract-parity.test.mjs), which its lock cards replace by design.
describe('requirePageAuth — pages whose policy is open (the Calendar\'s own gate decides)', () => {
    for (const status of ['initialising', 'resolving', 'named', 'anonymous', 'signedOut', 'degraded', 'error']) {
        test(`the calendar PAGE loads for any status (${status}) — its access gate, not this policy, opens it`, () => {
            assert.equal(requirePageAuth(snap(status), PAGE_POLICIES.calendar, ROLES.none).decision, 'allow');
        });
    }
    test('guides allow with no auth', () => assert.equal(requirePageAuth(snap('signedOut'), PAGE_POLICIES.guides).decision, 'allow'));
});

describe('requirePageAuth — soft page (paycalc) never blocks', () => {
    test('named → allow (full access)', () => assert.equal(requirePageAuth(snap('named', ADMIN), PAGE_POLICIES.paycalc).decision, 'allow'));
    for (const status of ['initialising', 'resolving', 'anonymous', 'signedOut', 'degraded', 'error']) {
        test(`${status} → soft-allow (local calculator still works)`, () => {
            assert.equal(requirePageAuth(snap(status), PAGE_POLICIES.paycalc).decision, 'soft-allow');
        });
    }
});

describe('requirePageAuth — hard page, no role (admin / settings)', () => {
    const policy = PAGE_POLICIES.admin;   // requireNamed, role null
    test('named (any member) → allow', () => assert.equal(requirePageAuth(snap('named', PLAIN), policy, ROLES.none).decision, 'allow'));
    test('signedOut → login', () => assert.equal(requirePageAuth(snap('signedOut'), policy).decision, 'login'));
    test('anonymous → login (named required)', () => assert.equal(requirePageAuth(snap('anonymous'), policy).decision, 'login'));
    test('error → login', () => assert.equal(requirePageAuth(snap('error'), policy).decision, 'login'));
    for (const status of ['initialising', 'resolving', 'degraded']) {
        test(`${status} → pending (still establishing / transient)`, () => {
            assert.equal(requirePageAuth(snap(status), policy).decision, 'pending');
        });
    }
});

describe('requirePageAuth — hard page WITH role (operations: admin only)', () => {
    const policy = PAGE_POLICIES.operations;   // role ['admin']
    test('named + admin → allow', () => assert.equal(requirePageAuth(snap('named', ADMIN), policy, ROLES.admin).decision, 'allow'));
    test('named + manager → forbidden (managers are NOT admin)', () => assert.equal(requirePageAuth(snap('named', MANAGER), policy, ROLES.manager).decision, 'forbidden'));
    test('named + plain staff → forbidden', () => assert.equal(requirePageAuth(snap('named', PLAIN), policy, ROLES.none).decision, 'forbidden'));
    test('signedOut → login (not forbidden — they could sign in as admin)', () => assert.equal(requirePageAuth(snap('signedOut'), policy).decision, 'login'));
    test('degraded → pending (NOT allow — degraded grants no authority)', () => assert.equal(requirePageAuth(snap('degraded', ADMIN), policy, ROLES.admin).decision, 'pending'));
});

describe('requirePage — convenience over real CONFIG', () => {
    test('operations: admin → allow, manager → forbidden, staff → forbidden', () => {
        assert.equal(requirePage(snap('named', ADMIN),   'operations').decision, 'allow');
        assert.equal(requirePage(snap('named', MANAGER), 'operations').decision, 'forbidden');
        assert.equal(requirePage(snap('named', PLAIN),   'operations').decision, 'forbidden');
    });
    test('links: every designer → allow, a non-designer → forbidden', () => {
        for (const n of DESIGNERS) assert.equal(requirePage(snap('named', n), 'links').decision, 'allow', n);
        assert.equal(requirePage(snap('named', MANAGER), 'links').decision, 'forbidden');
        assert.equal(requirePage(snap('named', PLAIN),   'links').decision, 'forbidden');
    });
    test('admin / settings: any named user → allow', () => {
        assert.equal(requirePage(snap('named', PLAIN), 'admin').decision, 'allow');
        assert.equal(requirePage(snap('named', PLAIN), 'settings').decision, 'allow');
    });
    test('calendar page open (its gate decides), paycalc soft, guides open', () => {
        assert.equal(requirePage(snap('anonymous'), 'calendar').decision, 'allow');
        assert.equal(requirePage(snap('signedOut'), 'paycalc').decision, 'soft-allow');
        assert.equal(requirePage(snap('error'), 'guides').decision, 'allow');
    });
    test('unknown page FAILS CLOSED (named admin required)', () => {
        assert.equal(requirePage(snap('named', ADMIN), 'bogus').decision, 'allow');     // admin clears the strict default
        assert.equal(requirePage(snap('named', PLAIN), 'bogus').decision, 'forbidden'); // non-admin denied
        assert.equal(requirePage(snap('signedOut'),    'bogus').decision, 'login');
    });
    // WHY AN ORDINARY UNKNOWN NAME CANNOT SEE THIS GUARD. `requirePage` looks a page up with
    // `Object.prototype.hasOwnProperty.call`, and the block above — `'bogus'` — answers the same
    // under every wrong spelling of that lookup: `'bogus' in PAGE_POLICIES` is false, and
    // `PAGE_POLICIES['bogus']` is undefined, so the strict default is reached either way. Replacing
    // the guard with a bare index left every one of those assertions green (measured).
    //
    // The names that separate them are the ones JavaScript hands out for free. `PAGE_POLICIES` is an
    // object literal, so it inherits `toString`, `constructor`, `valueOf`, `hasOwnProperty` and
    // `__proto__` — all truthy. A bare index returns one of those as the "policy", `requireNamed` is
    // then undefined on it, and `requirePageAuth` reads that as a PUBLIC page: **allow, to an
    // anonymous visitor.** The guard's whole purpose is that inversion, so this is the only shape of
    // test that can fail when it goes.
    const PROTOTYPE_NAMES = ['toString', 'constructor', 'valueOf', 'hasOwnProperty', '__proto__'];
    test('a page named after an Object.prototype member fails closed, like any other unknown page', () => {
        for (const page of PROTOTYPE_NAMES) {
            assert.equal(requirePage(snap('anonymous'), page).decision, 'login',
                `anonymous/${page} must not be answered as a public page`);
            assert.equal(requirePage(snap('named', PLAIN), page).decision, 'forbidden',
                `named non-admin/${page} must not be allowed`);
            assert.equal(requirePage(snap('named', ADMIN), page).decision, 'allow',
                `${page} must still clear for an admin — fail-closed, not fail-broken`);
        }
    });
    test('and the inherited members really are reachable on PAGE_POLICIES — or the case above is vacuous', () => {
        // The guard-on-the-guard. If PAGE_POLICIES ever became a null-prototype object or a Map,
        // every assertion above would pass without exercising anything, and the lookup could quietly
        // revert to a bare index with nothing to say so.
        for (const page of PROTOTYPE_NAMES) {
            assert.ok(/** @type {any} */ (PAGE_POLICIES)[page],
                `PAGE_POLICIES no longer inherits "${page}" — the prototype-name cases are vacuous`);
            assert.ok(!Object.prototype.hasOwnProperty.call(PAGE_POLICIES, page),
                `"${page}" is now a real page — pick a different inherited name for this case`);
        }
    });
});

describe('invariants', () => {
    test('every decision is one of DECISIONS', () => {
        const all = [];
        for (const page of Object.keys(PAGE_POLICIES)) {
            for (const status of ['initialising', 'resolving', 'named', 'anonymous', 'signedOut', 'degraded', 'error']) {
                all.push(requirePage(snap(status, ADMIN), page).decision);
            }
        }
        for (const d of all) assert.ok(DECISIONS.includes(d), `"${d}" not a valid decision`);
    });
    test('degraded NEVER yields allow on a hard page (no authority while degraded)', () => {
        for (const page of ['admin', 'settings', 'operations', 'links']) {
            const d = requirePage(snap('degraded', ADMIN), page).decision;
            assert.notEqual(d, 'allow', `${page} must not allow under degraded`);
        }
    });
    test('soft page never yields login/forbidden/pending', () => {
        for (const status of ['initialising', 'resolving', 'named', 'anonymous', 'signedOut', 'degraded', 'error']) {
            const d = requirePage(snap(status, ADMIN), 'paycalc').decision;
            assert.ok(d === 'allow' || d === 'soft-allow', `paycalc/${status} → ${d}`);
        }
    });
    test('an open page policy always allows (the Calendar\'s gate decides access)', () => {
        for (const status of ['initialising', 'named', 'anonymous', 'signedOut', 'degraded', 'error']) {
            assert.equal(requirePage(snap(status), 'calendar').decision, 'allow');
        }
    });
    test('every decision carries a non-empty reason string', () => {
        const d = requirePage(snap('named', ADMIN), 'operations');
        assert.equal(typeof d.reason, 'string');
        assert.ok(d.reason.length > 0);
        assert.ok(Object.isFrozen(d));
    });
});

describe('the staff PIN is retired (owner, 23 Nov 2026) — no page admits it', () => {
    // It was a flag beside the policy (`staffPin`, v24.84) that had a page keep a station PC's PIN
    // session. Every page now signs one out on arrival, so the flag must not come back on any page.
    test('no policy carries the old `staffPin` flag, and the module no longer answers for it', async () => {
        assert.deepEqual(Object.keys(PAGE_POLICIES).filter(p => 'staffPin' in PAGE_POLICIES[p]), []);
        const policy = await import('../auth-policy.js');
        assert.equal('admitsStaffPin' in policy, false, 'admitsStaffPin is gone with the PIN');
    });
    test('Trains asks a signed-out browser to sign in, and only that', () => {
        assert.equal(requirePage({ status: 'signedOut', member: null }, 'trains').decision, 'login');
    });
});

// ── THE "OTHER STAFF" GRADE (owner, 23 Nov 2026) ────────────────────────────────────────────────────────────
// A login with no roster and no rights beyond a member's, shown the Calendar, Trains and their own Settings.
// The person here is INVENTED and lives only for the test (tests use invented people only).
describe('the Other Staff grade — the Calendar, Trains and Settings, nothing else', () => {
    const OTHER = 'Q. Example';
    /** @type {any[]} */ let members;
    before(async () => {
        ({ teamMembers: members } = await import('../roster-data.js'));
        members.push({ name: OTHER, currentWeek: 1, rosterType: 'main', role: 'Other Staff', hidden: true, otherStaff: true });
    });
    after(() => { const i = members.findIndex(m => m.name === OTHER); if (i !== -1) members.splice(i, 1); });

    test('rolesFor reads the flag from the member\'s own row, and only that row', () => {
        assert.equal(rolesFor(OTHER).otherStaff, true);
        assert.deepEqual({ ...rolesFor(OTHER), otherStaff: false }, rolesFor(PLAIN), 'no role besides the grade');
        assert.equal(rolesFor(PLAIN).otherStaff, false);
        assert.equal(rolesFor(MANAGER).otherStaff, false, 'a manager is not Other Staff');
    });

    test('the pages: exactly the Calendar, Trains and Settings admit them; every other named page refuses', () => {
        for (const page of Object.keys(PAGE_POLICIES)) {
            const d = requirePage(snap('named', OTHER), page).decision;
            const theirs = PAGE_POLICIES[page].otherStaff === true || !PAGE_POLICIES[page].requireNamed;
            assert.equal(d, theirs ? 'allow' : 'forbidden', `${page}: ${d}`);
        }
        assert.deepEqual(Object.keys(PAGE_POLICIES).filter(p => PAGE_POLICIES[p].otherStaff).sort(),
            ['calendar', 'settings', 'trains'],
            'the grade is the Calendar, Trains and Settings — owner, 23 Nov 2026');
    });

    test('the Pay Calculator refuses them though it is soft — and still never blocks anybody else', () => {
        assert.equal(requirePage(snap('named', OTHER), 'paycalc').decision, 'forbidden');
        assert.equal(requirePage(snap('named', PLAIN), 'paycalc').decision, 'allow');
        assert.equal(requirePage(snap('signedOut'), 'paycalc').decision, 'soft-allow');
    });

    test('Admin refuses them, where it admits a plain member', () => {
        assert.equal(requirePage(snap('named', OTHER), 'admin').decision, 'forbidden');
        assert.equal(requirePage(snap('named', PLAIN), 'admin').decision, 'allow');
    });

    test('only a NAMED session is refused by grade: before identity settles, the usual answers', () => {
        assert.equal(requirePage(snap('resolving', OTHER), 'settings').decision, 'pending');
        assert.equal(requirePage(snap('signedOut', OTHER), 'admin').decision, 'login');
    });
});

// ── THE DRAWER'S PAGE GATES, ON THEIR OWN (mutation audit, Dec 2026) ────────────────────────────────────────────
// nav-gates.test.mjs holds the pills drawn to the pages admitted for every name on the roster — but each half of an
// equality can move with the other, and run with this file alone most of these lines could be inverted with every
// test green: who is on a normal CEA contract, the switch read, the Other Staff gate, which list the selector asks.
// So each gate is asserted here as an ANSWER, for an invented colleague of each kind (test-fixtures/invented-members.mjs).
describe('navGatesFor, canOpenNewlink and canOpenSelector — each gate\'s own answer', () => {
    const CEA       = 'A. Ceaexample';     // a normal CEA contract: the new link's audience
    const BILINGUAL = 'B. Bilexample';     // a CEA on a bilingual contract keeps their own link
    const HIDDEN    = 'C. Hidexample';     // a leaver's hidden row
    const MGR_ROW   = 'D. Mgrexample';     // a manager's login-only row, whatever role it carries
    const DISPATCH  = 'E. Dispexample';    // another grade
    const OTHER     = 'H. Othexample';     // an Other Staff login
    /** @type {() => void} */ let unserve = () => {};
    /** @type {Array<() => void>} */ const restores = [];
    before(() => {
        unserve = serveInventedRows(teamMembers, [
            inventedRow({ name: CEA }),
            inventedRow({ name: BILINGUAL, rosterType: 'bilingual', bilingualContract: true }),
            inventedRow({ name: HIDDEN, hidden: true }),
            inventedRow({ name: MGR_ROW, managerOnly: true, hidden: false }),
            inventedRow({ name: DISPATCH, role: 'Dispatcher', rosterType: 'dispatcher' }),
            inventedRow({ name: OTHER, role: 'Other Staff', hidden: true, otherStaff: true }),
        ]);
    });
    after(() => unserve());
    /** Put a value on CONFIG for one test. @param {string} key @param {unknown} value */
    const withConfig = (key, value) => {
        const had = Object.prototype.hasOwnProperty.call(CONFIG, key), was = /** @type {any} */ (CONFIG)[key];
        if (value === undefined) delete /** @type {any} */ (CONFIG)[key]; else /** @type {any} */ (CONFIG)[key] = value;
        restores.push(() => { if (had) /** @type {any} */ (CONFIG)[key] = was; else delete /** @type {any} */ (CONFIG)[key]; });
    };
    const g = /** @type {any} */ (globalThis);
    const done = () => { restores.splice(0).reverse().forEach(fn => fn()); delete g.__E2E; };

    test('the new link: a normal CEA contract and a manager may open it; a bilingual contract, a leaver, a manager\'s row and another grade may not', () => {
        assert.equal(canOpenNewlink(CEA), true, 'a colleague on a normal CEA contract');
        assert.equal(canOpenNewlink(MANAGER), true, 'a manager');
        for (const name of [BILINGUAL, HIDDEN, MGR_ROW, DISPATCH, OTHER, PLAIN]) assert.equal(canOpenNewlink(name), false, name);
        assert.equal(canOpenNewlink(null), false);
    });

    test('…and so may the admin and a named previewer, though neither is the audience', () => {
        try {
            withConfig('ADMIN_NAMES', [...CONFIG.ADMIN_NAMES, 'F. Adminexample']);
            withConfig('NEWLINK_PREVIEW', ['G. Prevexample']);
            assert.equal(rolesFor('F. Adminexample').newlinkAudience, false, 'premise: an admin with no row is not the audience');
            assert.equal(canOpenNewlink('F. Adminexample'), true, 'the admin');
            assert.equal(canOpenNewlink('G. Prevexample'), true, 'a previewer');
            assert.equal(canOpenSelector('F. Adminexample'), true, 'the selector follows the same list');
            assert.equal(canOpenSelector('G. Prevexample'), true);
        } finally { done(); }
    });

    test('the Links Selector answers exactly as the new link does, for every kind of person', () => {
        for (const name of [ADMIN, MANAGER, CEA, BILINGUAL, HIDDEN, MGR_ROW, DISPATCH, OTHER, PLAIN, null]) {
            assert.equal(canOpenSelector(name), canOpenNewlink(name), String(name));
        }
        assert.equal(canOpenSelector(CEA), true, 'premise: the equality is not all one answer');
        assert.equal(canOpenSelector(PLAIN), false);
    });

    test('navGatesFor carries each answer under its own name', () => {
        assert.equal(navGatesFor(ADMIN).isAdmin, true);
        assert.equal(navGatesFor(MANAGER).isAdmin, false, 'a manager is not the admin');
        assert.equal(navGatesFor(CEA).canOpenNewlink, true);
        assert.equal(navGatesFor(CEA).canOpenSelector, true);
        assert.equal(navGatesFor(DISPATCH).canOpenNewlink, false);
        assert.equal(navGatesFor(DISPATCH).canOpenSelector, false);
        assert.equal(navGatesFor(OTHER).isNotOtherStaff, false, 'an Other Staff login loses Admin and Pay');
        assert.equal(navGatesFor(CEA).isNotOtherStaff, true);
    });

    test('the Link Designer pill follows the switch as well as the list', () => {
        try {
            assert.ok(DESIGNERS.length, 'premise: somebody is a designer');
            g.__E2E = { linkDesignerEnabled: false };
            assert.equal(navGatesFor(DESIGNERS[0]).isLinksDesigner, false, 'paused, the pill leaves every menu');
            g.__E2E = { linkDesignerEnabled: true };
            assert.equal(navGatesFor(DESIGNERS[0]).isLinksDesigner, true, 'switched on, a designer has it');
            assert.equal(navGatesFor(CEA).isLinksDesigner, false, 'and nobody off the list does');
        } finally { done(); }
    });

    test('the switch: the test seam when it is a boolean, else only a literal true in CONFIG — an absent one is OFF', () => {
        try {
            withConfig('LINK_DESIGNER_ENABLED', undefined);
            assert.equal(linkDesignerEnabled(), false, 'a switch nobody set is off');
            withConfig('LINK_DESIGNER_ENABLED', 'yes');
            assert.equal(linkDesignerEnabled(), false, 'only true switches it on');
            withConfig('LINK_DESIGNER_ENABLED', true);
            assert.equal(linkDesignerEnabled(), true);
            g.__E2E = { linkDesignerEnabled: false };
            assert.equal(linkDesignerEnabled(), false, 'the seam, when set, decides');
            withConfig('LINK_DESIGNER_ENABLED', false);
            g.__E2E = { linkDesignerEnabled: 'yes' };
            assert.equal(linkDesignerEnabled(), false, 'a seam that is not a boolean is ignored, and CONFIG decides');
        } finally { done(); }
    });
});

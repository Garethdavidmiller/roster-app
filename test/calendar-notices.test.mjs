// @lane unit
/**
 * calendar-notices.test.mjs — WHO A NOTICE IS ADDRESSED TO, AND WHETHER IT ASKS.
 * Run with: node --experimental-test-module-mocks scripts/run-tests.mjs test/calendar-notices.test.mjs
 *
 * ── WHY THIS FILE EXISTS ────────────────────────────────────────────────────────────────────────
 *
 * `noticeAudienceAllows` is pure and already pinned in `calendar-access-core.test.mjs`. That rule
 * was never the defect: the defect (v21.81) was that every notice on this page opened on the
 * PIN-unlocked station PC, because no notice ASKED. The rule was right and unwired — the named risk
 * in CLAUDE.md, in the one place where being unwired shows a colleague's business to whoever is
 * standing at a shared machine.
 *
 * So the contracts here are about the WIRING, and they are of two kinds on purpose:
 *
 *   · BEHAVIOURAL, driven through `initCalendarNotices` with a fake page and a controllable access
 *     decision — because "does it wait for the decision, and does it leave an out-of-audience device
 *     untouched?" are properties of when things run, not of what any function returns.
 *   · STATIC, over the module's own source — because the module header's promise is about a notice
 *     that does not exist yet ("a notice added later cannot skip the check"), and no behavioural test
 *     can be written against code nobody has written. A notice also has a LIFE: the members-audience
 *     one live when this was written retires at a fixed clock time, and a suite that could only see
 *     the audience gate through it would quietly stop seeing it at all.
 *
 * ── THE FAKES ───────────────────────────────────────────────────────────────────────────────────
 *
 * `calendar-access-core.js` is the REAL module — it is pure, so mocking it would only test the mock.
 * Everything else is faked so the page, the clock and the access decision can be placed exactly.
 */

import { test, describe, mock, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Tests live in test/ but address files from the repository root (moved 24 Nov 2026).
const REPO_ROOT_URL = new URL('../', import.meta.url);

const SOURCE = readFileSync(new URL('./calendar-notices.js', REPO_ROOT_URL), 'utf8');
/** The timetable notices' words and App Notices records, which calendar-notices.js imports (9 Dec 2026). */
const TIMETABLE_WORDS = readFileSync(new URL('./timetable-notice-words.js', REPO_ROOT_URL), 'utf8');

// ── THE PAGE ────────────────────────────────────────────────────────────────────────────────────
/** @type {Set<string>} */ let _present = new Set();
/** Click handlers the notices attach, by `<id>:<type>` — so a test can take the CTA (blocks 5–7). */
/** @type {Map<string, Function>} */ let _listeners = new Map();
/** One element per id for the whole wiring, so a line the install notice hides STAYS hidden (block 5). */
/** @type {Map<string, any>} */ let _els = new Map();
/** Every element a notice pressed (`el.click()`), in order — the Team View notice presses the page's own button. */
/** @type {string[]} */ let _clicks = [];
function fakeEl(/** @type {string} */ id) {
    return { id, hidden: undefined,
             click() { _clicks.push(id); },
             addEventListener(/** @type {string} */ type, /** @type {Function} */ fn) { _listeners.set(`${id}:${type}`, fn); } };
}
global.document = {
    getElementById: (/** @type {string} */ id) => {
        if (!_present.has(id)) return null;
        if (!_els.has(id)) _els.set(id, fakeEl(id));
        return _els.get(id);
    },
};

// ── THE ACCESS DECISION ─────────────────────────────────────────────────────────────────────────
// A thenable rather than a promise, so each test can supply its own gate even though the module
// captures `calendarAccessReady` once, at import.
/** @type {{ promise: Promise<void>, decide: () => void }} */
let _access;
function newAccessGate() {
    /** @type {() => void} */ let decide = () => {};
    const promise = new Promise(res => { decide = () => res(); });
    return { promise, decide };
}
/** @type {'named'|'viewer'|'none'} */
let _accessType = 'none';

// ── THE REST OF THE APP ─────────────────────────────────────────────────────────────────────────
/** @type {Record<string, string>} */ let _store = {};
/** @type {string[]} */              let _reads = [];
/** @type {Array<[string, string]>} */ let _writes = [];
/** @type {any[]} */                 let _archived = [];
/** @type {any[]} */                 let _openedViaHelper = [];
let _directOpens = 0;
/** @type {string[]} */              let _closed = [];
/** Every expiry question's answer: one flag for all of them, or — for a case that needs a notice past its end
 *  while another is not (block 12) — a function of the arguments the module passes `isNoticeExpired`.
 *  @type {boolean | ((day: string, days: number) => boolean)} */
let _expired = false;

mock.module('../ls.js', {
    namedExports: {
        lsGet: (/** @type {string} */ k) => { _reads.push(k); return _store[k] ?? null; },
        lsSet: (/** @type {string} */ k, /** @type {string} */ v) => { _writes.push([k, v]); _store[k] = v; },
        // Storage that keeps a flag (block 15 turns it off): with none, no notice is wired at all.
        lsAvailable: () => _storageWorks,
    },
});
/** Whether storage keeps what is written — false is Safari with every cookie blocked, or a full quota. */
let _storageWorks = true;
/** Every record `reviseArchivedNotice` was handed, on this wiring. @type {any[]} */
let _revised = [];
/** The notices App Notices can show again — READ from notice-archive.js's own list, never restated (block 19). */
const READ_AGAIN = JSON.parse((/export const READ_AGAIN_IDS = Object\.freeze\((\[[^\]]*\])\)/
    .exec(readFileSync(new URL('./notice-archive.js', REPO_ROOT_URL), 'utf8'))?.[1] ?? '[]').replace(/'/g, '"'));
/** The ids this device's archive holds — what `readNoticeAgain` may show again (block 19). Every re-readable one by default:
 *  a member who answered each long ago. @type {string[]} */
let _inArchive = [...READ_AGAIN];
mock.module('../notice-archive.js', {
    namedExports: {
        readArchivedNotices: () => _inArchive.map(id => ({ id })),
        archiveNotice: (/** @type {any} */ n) => { _archived.push(n); },
        reviseArchivedNotice: (/** @type {any} */ n) => { _revised.push(n); },
        noticeReadsAgain: (/** @type {unknown} */ id) => READ_AGAIN.includes(id),
        READ_AGAIN_PARAM: 'notice',
        isNoticeExpired: (/** @type {string} */ day, /** @type {number} */ days) => typeof _expired === 'function' ? _expired(day, days) : _expired,
    },
});
/** The screen is already taken when a notice's moment comes — `openNoticeIfClear` refuses, as the real one
 *  does with another notice or overlay up. @type {boolean} */
let _screenTaken = false;
/** The first notice to open takes the screen, so every later one is refused — the real helper on one load. */
let _oneScreen = false;
/** Every click a notice's link handed to `followLinkOutOf`, with the notice it was handed for (18 Nov 2026). @type {Array<{ lb: any, e: any }>} */
let _followed = [];
mock.module('../overlay.js', {
    namedExports: {
        createLightbox: (/** @type {any} */ cfg) => ({
            _cfg: cfg,
            open() { _directOpens += 1; },      // must never be reached — see the v19.53 rule
            close() { _closed.push(cfg.overlay.id); },
        }),
        // The real one replaces the notice's history entry with the link's page; that is overlay-history.test.mjs's.
        followLinkOutOf: (/** @type {any} */ lb, /** @type {any} */ e) => { _followed.push({ lb, e }); return true; },
        // The real one waits for a close's Back to land (overlay-history.test.mjs); here nothing is pending.
        whenHistorySettled: (/** @type {() => void} */ fn) => fn(),
        // Its real contract: true when it opened the notice, false when the screen was not clear.
        openNoticeIfClear: (/** @type {any} */ lb) => {
            if (_screenTaken) return false;
            _openedViaHelper.push(lb);
            if (_oneScreen) _screenTaken = true;
            return true;
        },
    },
});
// The Year to Date notice asks whose Pay Calculator this is, through the session, when it OPENS.
// `roster-data.js` is left REAL — it is pure, and the roles it holds are the thing being asked.
/** @type {{ name: string } | null} */ let _session = null;
mock.module('../session.js', {
    namedExports: { getSession: () => _session },
});
// The install notice asks install-prompt.js what this browser can do, and tells it when to stand the
// strip down. Faked so a test can BE an iPhone, the mirror or a desktop; the real detection is driven
// in a browser (e2e/calendar-notices.spec.js). Every call is recorded, in order.
/** @type {{ how: 'prompt'|'ios'|'menu', mirror: boolean } | null} */
let _route = { how: 'menu', mirror: false };
/** @type {string[]} */ let _installCalls = [];
/** Is the page served from the GitHub Pages mirror? Only the "move to the main address" notice asks, on every device.
 *  Off by default; the move notice's block turns it on. */
let _onMirror = false;
mock.module('../install-prompt.js', {
    namedExports: {
        installRoute: () => _route,
        onPagesMirror: () => _onMirror,
        promptInstall: () => { _installCalls.push('prompt'); return true; },
        yieldToInstallNotice: () => { _installCalls.push('yield'); },
        releaseInstallNoticeYield: () => { _installCalls.push('release'); },
        retireInstallStrip: () => { _installCalls.push('retire'); },
    },
});
mock.module('../calendar-access.js', {
    namedExports: {
        calendarAccessReady: { then: (/** @type {any} */ fn) => _access.promise.then(fn) },
        getAccessType: () => _accessType,
    },
});


let _n = 0;
/** Wire the notices with the timers under test control, then let the access decision land.
 *  A named access carries a member's session — a CEA, whom the Pay Calculator prices — and the PIN
 *  and a locked page carry none, which is what each of those really holds. */
async function wire({ accessType = 'none', present = NOTICES.map(n => n.overlay), store = {}, expired = /** @type {typeof _expired} */ (false),
                      session = accessType === 'named' ? { name: 'G. Miller' } : null,
                      route = /** @type {typeof _route} */ ({ how: 'menu', mirror: false }), storageWorks = true, mirror = false,
                      inArchive = [...READ_AGAIN] } = {}) {
    _storageWorks = storageWorks;
    _inArchive = inArchive;
    _onMirror = mirror;
    _revised = [];
    _present = new Set(present);
    _accessType = accessType;
    _session = session;
    _route = route;
    _store = { ...store };
    _reads = []; _writes = []; _archived = []; _openedViaHelper = []; _directOpens = 0; _listeners = new Map();
    _els = new Map(); _closed = []; _installCalls = []; _screenTaken = false; _oneScreen = false; _followed = [];
    _clicks = [];
    _expired = expired;
    _access = newAccessGate();
    const mod = await import(`../calendar-notices.js?n=${++_n}`);
    mod.initCalendarNotices();
    return mod;
}
/** Let the access promise settle, then run the notices' 1500ms defer. */
async function settleAccess() {
    _access.decide();
    await _access.promise;
    await drain();
    mock.timers.tick(2000);
}
/** The gate chains a SECOND await after access (`after` — the forced set-password step, v23.21),
 *  so one microtask is no longer enough to reach the defer. Drain a handful rather than count
 *  hops: a count is the kind of number that is right until the next await is added. */
async function drain() { for (let i = 0; i < 8; i++) await Promise.resolve(); }

// THE CLOCK IS PINNED, and to a date rather than to "today", because a notice has a life: the
// members-audience one expires 90 days after posting and the audience matrix below can only be exercised
// while more than one audience is live. Pinning it also removes the class of bug this repo has
// already had twice — an assertion that is true on the day it is written.
//
// A notice posted AFTER this date fails these tests loudly rather than quietly dropping out of the
// matrix. That is the intended behaviour: move the date, do not delete the case.
// Moved on (v24.82) from 10 Sep 2026, when timetable-2026 was posted on 21 Oct. install-app-2026 was
// posted on the 22nd, the day this already reads, so every live notice is in the matrix.
const PINNED_NOW = new Date(2026, 9, 22, 9, 0);   // after timetable-2026's posting and on install-app-2026's
/** The timetable notice's first day, after the October notices ended: a day on which a fresh device is offered
 *  a live notice (blocks 2 and 3). */
const LIVE_DAY = new Date(2026, 10, 16, 9, 0).getTime();

/** Every notice this module carries, as the pairing that decides who sees it. Read from the source
 *  so a notice added later joins the matrix instead of being missed by it. A notice may pass the gate
 *  a further condition (`[,)]` — v24.86), and may FOLLOW another: it is wired only once that
 *  notice's done flag was set on an earlier load, and the matrix has to know which those are. It may
 *  also wait for the Year to Date notice only where that one is the member's to get (`followsPay`,
 *  v24.91) — the Pay Calculator's own test decides, as it does for that notice itself — or for the
 *  install notice only where that one is this DEVICE's to get (`followsInstall`, v25.61), or for the
 *  New link notice only where that one is the MEMBER's (`followsNewlink`, v26.21), or the Team View notice only
 *  where the member is on the roster (`followsTeam`) and the Links Selector notice only where that page admits them
 *  (`followsSelector`, the history notice, 2 Dec 2026). A notice may also
 *  have a final week from which it waits for none of them (`finalWeek`, v26.21). */
/** THE PLAIN NOTICES ARE DATA (16 Dec 2026): rows of `SEASON_NOTICES` and `HISTORY_NOTICES`, which one engine wires
 *  (`_wirePlainNotice`). Imported, never parsed, and turned into the same shape as a hand-written notice's, so every
 *  block below asks the same questions of both. A bare `waitsFor` key is `follows`; `ifTheirs` names the column. */
const { SEASON_NOTICES, HISTORY_NOTICES } = await import('../calendar-notices.js?table');
/** @param {any} row */
function FROM_ROW(row) {
    const waits = (row.waitsFor ?? []).map((/** @type {any} */ w) => typeof w === 'string' ? { key: w } : w);
    const bare = waits.filter((/** @type {any} */ w) => !w.ifTheirs);
    assert.ok(bare.length <= 1, `${row.overlay} waits behind ${bare.length} notices for every member: the matrix reads one`);
    const theirs = (/** @type {string} */ t) => waits.find((/** @type {any} */ w) => w.ifTheirs === t)?.key ?? null;
    return { overlay: row.overlay, audience: 'members', plain: row, doneKey: row.doneKey, follows: bare[0]?.key ?? null,
             followsPay: null, followsInstall: theirs('install'), followsNewlink: null, followsTeam: theirs('team'),
             followsSelector: theirs('selector'), starts: row.starts.getTime(), finalWeek: null };
}
/** A plain notice's row, by overlay, or undefined for a hand-written one. @param {string} overlay */
const ROW_OF = overlay => [...SEASON_NOTICES, ...HISTORY_NOTICES].find(r => r.overlay === overlay);
const HAND_WRITTEN = [...SOURCE.matchAll(/getElementById\('(\w+NoticeLb)'\)[\s\S]*?_openWhenAudienceAllows\(lb, '([a-z-]+)'[,)]/g)]
    .map(m => ({ overlay: m[1], audience: m[2], plain: null, doneKey: null, follows: FOLLOWS_OF(m[1]), followsPay: FOLLOWS_PAY_OF(m[1]),
                 followsInstall: FOLLOWS_INSTALL_OF(m[1]), followsNewlink: FOLLOWS_NEWLINK_OF(m[1]),
                 followsTeam: FOLLOWS_KEY_OF(m[1], 'FOLLOWS_TEAM'), followsSelector: FOLLOWS_KEY_OF(m[1], 'FOLLOWS_SELECTOR'),
                 starts: STARTS_OF(m[1]), finalWeek: FINAL_WEEK_OF(m[1]) }));
/** Every notice, IN WIRING ORDER: the seasonal rows, the hand-written notices, the history rows (block 3 holds the
 *  module to that order). */
const NOTICES = [...SEASON_NOTICES.map(FROM_ROW), ...HAND_WRITTEN, ...HISTORY_NOTICES.map(FROM_ROW)];

// The two October notices (`timetable-2026`, `ytd-figures-2026`) were retired on 22 Nov 2026, and the install notice's
// wait for them — the last thing that named them — went on 16 Dec 2026 (calendar audit D1): it follows nothing now.

/** The IIFE that declares a notice's overlay — its own scope, so a key read from it is that notice's.
 *  (This was an 800-character window before the overlay line, which is right until a notice with a
 *  long comment sits after a short one and the window reaches back into its neighbour.) */
function IIFE_OF(/** @type {string} */ overlay) {
    if (ROW_OF(overlay)) throw new Error(`${overlay} is a row of the plain notices' table: ask its row (ROW_OF), not its source`);
    const at = SOURCE.indexOf(`getElementById('${overlay}')`);
    if (at < 0) throw new Error(`no notice declares ${overlay}`);
    return SOURCE.slice(SOURCE.lastIndexOf('(function () {', at), SOURCE.indexOf('}());', at));
}

/** The notice's own done key, read from the IIFE that declares the overlay — never guessed from its id. */
function DONE_KEY_OF(/** @type {{overlay: string}} */ n) {
    const row = ROW_OF(n.overlay);
    if (row) return row.doneKey;
    const m = /const DONE_KEY\s*=\s*'([^']+)'/.exec(IIFE_OF(n.overlay));
    if (!m) throw new Error(`no DONE_KEY declared in ${n.overlay}'s notice`);
    return m[1];
}

/** The done key of the notice this one waits behind, or null for a notice that waits for none. */
function FOLLOWS_OF(/** @type {string} */ overlay) {
    return /const FOLLOWS\s*=\s*'([^']+)'/.exec(IIFE_OF(overlay))?.[1] ?? null;
}

/** The done key a notice declares under `name` (`FOLLOWS_TEAM`, `FOLLOWS_SELECTOR` …), or null. */
function FOLLOWS_KEY_OF(/** @type {string} */ overlay, /** @type {string} */ name) {
    return new RegExp(`const ${name}\\s*=\\s*'([^']+)'`).exec(IIFE_OF(overlay))?.[1] ?? null;
}

/** The done key of a notice this one waits for only where the Pay Calculator is the member's. */
function FOLLOWS_PAY_OF(/** @type {string} */ overlay) {
    return /const FOLLOWS_PAY\s*=\s*'([^']+)'/.exec(IIFE_OF(overlay))?.[1] ?? null;
}

/** The done key of the install notice, which this one waits for only where that notice is this device's —
 *  a phone or tablet in a browser (`installRoute()`), never a desktop or the installed app (v25.61). */
function FOLLOWS_INSTALL_OF(/** @type {string} */ overlay) {
    return /const FOLLOWS_INSTALL\s*=\s*'([^']+)'/.exec(IIFE_OF(overlay))?.[1] ?? null;
}

/** The done key of the New link notice, which this one waits for only where that notice is the member's —
 *  somebody the New link page lets in (`canOpenNewlink`, v26.21). */
function FOLLOWS_NEWLINK_OF(/** @type {string} */ overlay) {
    return /const FOLLOWS_NEWLINK\s*=\s*'([^']+)'/.exec(IIFE_OF(overlay))?.[1] ?? null;
}

/** The local moment a notice starts (`const STARTS = new Date(y, m, d)`, or `new Date(y, m, d, h, min)` for one that
 *  starts at an hour — the New Year message, 05:00), as a time, or null for one that starts when it ships (v24.94 —
 *  the second timetable notice was the first to have one). A notice not yet due is left out of the rows below and
 *  gets rows of its own with the clock moved to its week. */
function STARTS_OF(/** @type {string} */ overlay) {
    const m = /const STARTS\s*=\s*new Date\((\d+),\s*(\d+),\s*(\d+)(?:,\s*(\d+),\s*(\d+))?\)/.exec(IIFE_OF(overlay));
    return m ? new Date(+m[1], +m[2], +m[3], +(m[4] ?? 0), +(m[5] ?? 0)).getTime() : null;
}
/** Is this notice's start behind the (mocked) clock? */
const due = (/** @type {{ starts: number|null }} */ n) => n.starts === null || Date.now() >= n.starts;

/** The local midnight from which a notice waits for neither the install nor the New link notice
 *  (`const FINAL_WEEK = new Date(y, m, d)` — v26.21, the timetable notice's last week), or null. */
function FINAL_WEEK_OF(/** @type {string} */ overlay) {
    const m = /const FINAL_WEEK\s*=\s*new Date\((\d+),\s*(\d+),\s*(\d+)\)/.exec(IIFE_OF(overlay));
    return m ? new Date(+m[1], +m[2], +m[3]).getTime() : null;
}
/** Has this notice reached the week in which it waits for nobody? */
const inFinalWeek = (/** @type {{ finalWeek: number|null }} */ n) => n.finalWeek !== null && Date.now() >= n.finalWeek;

/** Would the Pay Calculator price this session's member? The real test (pay-audience.js, by the role
 *  at the time — today's, as the notices ask it), from the real roster. */
const { teamMembers, CONFIG, isOtherStaff, hasTeamGradeLine } = await import('../roster-data.js');
const { payCalculatorPrices } = await import('../pay-audience.js');
function payCalcFor(/** @type {{ name: string } | null} */ session) {
    return payCalculatorPrices(teamMembers.find(m => m.name === session?.name) ?? null);
}
/** The role of the REAL roster row a case leans on. The cases below name real people because the
 *  rule under test reads the real roster, so each one first asserts the person is still the kind of
 *  member the case is about (test audit, 7 Nov 2026): when S. Stewart left at v25.05 the manager case
 *  silently became a second "not on the roster" one, green whatever the manager rule did. */
const rosterRole = (/** @type {string} */ name) => teamMembers.find(m => m.name === name)?.role;

/** The real rule — pure, so mocking it would only test the mock. */
const { noticeAudienceAllows } = await import('../calendar-access-core.js');
/** The New link page's own door — real, as the module under test uses it, so a case that leans on it asks it. */
const { canOpenNewlink, canOpenSelector } = await import('../auth-policy.js');
/** Has this session's member a line on a team grade — the Team View notice's audience, as `teamNoticeIsTheirs` asks
 *  it (owner, 16 Dec 2026: `hasTeamGradeLine`, no longer "any row but Other Staff"), read from the real roster. */
const notOtherStaffRowFor = (/** @type {{ name: string } | null} */ session) =>
    hasTeamGradeLine(teamMembers.find(t => t.name === session?.name));

/**
 * An access type at least one live notice is addressed to, DERIVED rather than written down.
 *
 * Block 2 below is about WHEN a notice opens, not who for, so it needs an access type that shows
 * something — and which one that is depends on the notices that happen to be live. It was `'none'`
 * while `sign-in-2026` was `'signed-out'`; retiring it at v23.23 left only a `'members'` notice and
 * turned three timing tests into assertions that nothing opens, which they would have passed
 * whatever the timing did. Deriving it means the next notice cannot repeat that.
 */
const SHOWING_ACCESS = /** @type {const} */ (['named', 'viewer', 'none'])
    .find(t => NOTICES.some(n => noticeAudienceAllows(n.audience, t)));
assert.ok(SHOWING_ACCESS, 'no live notice is addressed to any access type — block 2 would prove nothing');

beforeEach(() => { mock.timers.enable({ apis: ['setTimeout', 'Date'], now: PINNED_NOW }); });
afterEach(() => { mock.timers.reset(); });


describe('1 · a notice reaching somebody it is not addressed to', () => {
    /** @param {'named'|'viewer'|'none'} accessType @param {Record<string, string>} [store] @param {boolean} [mirror] */
    async function shownTo(accessType, store = {}, mirror = false) {
        await wire({ accessType, store, mirror });
        await settleAccess();
        return _openedViaHelper.map(lb => lb._cfg.overlay.id).sort();
    }
    /** Addressed to this access type, not already done, and — for a notice that follows another —
     *  behind one that IS done, or that is not this member's to get. The session is the one `wire`
     *  gives each access type. @param {'named'|'viewer'|'none'} accessType @param {Record<string, string>} [store] */
    function expectedFor(accessType, store = {}) {
        const session = accessType === 'named' ? { name: 'G. Miller' } : null;
        // `followsInstall`: every row here runs on wire()'s default route, a phone browser, where the install notice
        // IS this device's to get — so the wait always applies; block 11 has the desk and the installed app.
        // `followsNewlink` waits only where the New link page would let this member in; `finalWeek` ends both waits.
        return NOTICES.filter(n => noticeAudienceAllows(n.audience, accessType)
            && due(n) && !store[DONE_KEY_OF(n)] && (!n.follows || !!store[n.follows])
            && (!n.followsPay || !!store[n.followsPay] || !payCalcFor(session))
            && (inFinalWeek(n) || ((!n.followsInstall || !!store[n.followsInstall])
                && (!n.followsNewlink || !!store[n.followsNewlink] || !canOpenNewlink(session?.name))))
            && (!n.followsTeam || !!store[n.followsTeam] || !notOtherStaffRowFor(session))
            && (!n.followsSelector || !!store[n.followsSelector] || !canOpenSelector(session?.name)))
            .map(n => n.overlay).sort();
    }

    test('the matrix has notices to be about, and says what it can prove with them', () => {
        // WHAT THE ROWS BELOW PROVE DEPENDS ON HOW MANY AUDIENCES ARE LIVE, and that changed at
        // v23.23 when `sign-in-2026` was retired, leaving one notice and one audience.
        //
        // With one audience the rows still catch a module that never checks at all: a `'members'`
        // notice must be shown to `named` and withheld from `viewer`/`none`, so an ungated module
        // fails three rows. What they can no longer distinguish is a module that HARDCODES
        // members-only from one that reads each notice's declared audience — the two behave
        // identically until a second audience exists. That gap is closed statically instead, by
        // the forwarding contract in block 4, and it closes itself the moment a `'signed-out'`
        // notice returns, because this matrix is derived from the source rather than hand-kept.
        assert.equal(NOTICES.length >= 1, true, `found ${NOTICES.length} notices`);
        assert.deepEqual(NOTICES.filter(n => !n.audience), [], 'every notice declares an audience');
        // A notice whose gate call the pattern cannot read would silently drop out of every row.
        assert.equal(NOTICES.length, (SOURCE.match(/const DONE_KEY\s*=/g) ?? []).length + SEASON_NOTICES.length + HISTORY_NOTICES.length,
            'every notice the module declares is in the matrix — each hand-written one, and each row of the plain table');
    });

    for (const accessType of /** @type {const} */ (['named', 'viewer', 'none'])) {
        test(`${accessType}: exactly the notices addressed to it`, async () => {
            assert.deepEqual(await shownTo(accessType), expectedFor(accessType));
        });
    }

    // A NOTICE THAT FOLLOWS ANOTHER IS ABSENT FROM THE ROWS ABOVE BY DESIGN — they run on a device
    // that has dismissed nothing, which is exactly where a follower stays unwired. So each follower
    // gets rows of its own, on a device whose earlier loads set exactly the flags IT waits for;
    // without them the audience gate would be proved for every notice except the ones that wait
    // (v24.86). One store for all of them stopped working at v24.91, when a follower began waiting
    // for another follower: its flag marks that one done, so neither could be seen in one row.
    test('at least one live notice follows another — or the rows below prove nothing', () => {
        assert.ok(NOTICES.some(n => n.follows), 'no live notice follows another');
    });
    // AND ON ITS OWN FIRST MORNING (4 Dec 2026). The clock above is 22 October, before most of these start,
    // so for a notice not yet due the last assertion only ever proved "not shown before its start" — whatever the
    // access type. Each row now runs at 09:00 on the day its notice starts (or 22 October, if that is later), and says so.
    for (const f of NOTICES.filter(n => n.follows || n.followsInstall || n.followsNewlink || n.followsTeam || n.followsSelector
            || (n.starts !== null && n.starts > PINNED_NOW.getTime()))) {
        for (const accessType of /** @type {const} */ (['named', 'viewer', 'none'])) {
            test(`${accessType}: ${f.overlay}, once the notices it waits for are done, on its first morning`, async () => {
                // Moved, the whole-set comparison is left to the blocks that own that date (`expectedFor` models
                // 22 October's rules, not December's mirror or end dates); the follower's own answer is this row's.
                const moved = f.starts !== null && f.starts > Date.now();
                if (moved) mock.timers.setTime(/** @type {number} */ (f.starts) + 9 * 3_600_000);
                assert.ok(due(f), `premise: ${f.overlay} has started, so this row is about whether it opens`);
                const store = Object.fromEntries([f.follows, f.followsPay, f.followsInstall, f.followsNewlink, f.followsTeam, f.followsSelector].filter(Boolean)
                    .map(k => [/** @type {string} */ (k), '1']));
                // A notice only the GitHub Pages copy shows (`onPagesMirror()` in its own gate) is asked there (block 15).
                const mirrorOnly = !f.plain && /onPagesMirror\(\)/.test(IIFE_OF(f.overlay));
                const shown = await shownTo(accessType, store, mirrorOnly);
                if (!moved) assert.deepEqual(shown, expectedFor(accessType, store));
                assert.equal(shown.includes(f.overlay), noticeAudienceAllows(f.audience, accessType),
                    'the follower itself opens exactly where its audience allows');
            });
        }
    }

    test('a device outside the audience is NOT flagged seen', async () => {
        // The whole point of refusing rather than dismissing: the notice has to survive to arrive
        // when that device is signed in. Flagging it here would burn it on somebody who never saw it.
        await wire({ accessType: 'viewer' });
        await settleAccess();
        const refused = NOTICES.filter(n => !_openedViaHelper.some(lb => lb._cfg.overlay.id === n.overlay));
        assert.equal(refused.length > 0, true, 'the fixture needs a refused notice to be about anything');
        assert.deepEqual(_writes, [], 'a refused notice writes nothing about this device');
    });
});


describe('2 · a notice arriving at the wrong moment', () => {
    // On 22 October nothing live opens on a fresh device any more — the install notice waited for the two
    // October notices, retired since — so these run on 16 November, when the October notices have ended.
    beforeEach(() => { mock.timers.setTime(LIVE_DAY); });
    test('nothing opens before the access decision lands', async () => {
        await wire({ accessType: SHOWING_ACCESS });
        mock.timers.tick(10_000);                          // all the defer in the world
        await Promise.resolve();
        assert.equal(_openedViaHelper.length, 0, 'at wiring time every device looks the same');
        await settleAccess();
        assert.equal(_openedViaHelper.length > 0, true);
    });

    test('nothing opens before the 1500ms defer, which keeps it off the Huddle auto-open', async () => {
        await wire({ accessType: SHOWING_ACCESS });
        _access.decide();
        await _access.promise;
        await drain();
        mock.timers.tick(1400);
        assert.equal(_openedViaHelper.length, 0);
        mock.timers.tick(200);
        assert.equal(_openedViaHelper.length > 0, true);
    });

    test('access taken back INSIDE the defer: nothing opens over the lock card, and nothing is flagged (cal-docs-11)', async () => {
        // Granted, the gate passed, the 1500ms timer armed — then re-locked ("Calendar access has
        // expired"), as a member whose first read is refused is. The audience was asked once, at the
        // grant; the open itself must ask again, or the notice lands on the card it waits to avoid.
        await wire({ accessType: SHOWING_ACCESS });
        _access.decide();
        await _access.promise;
        await drain();
        _accessType = 'none';
        mock.timers.tick(2000);
        assert.equal(_openedViaHelper.length, 0, 'no notice opened on a re-locked Calendar');
        const doneKeys = new Set(NOTICES.map(DONE_KEY_OF));
        assert.deepEqual(_writes.filter(([k]) => doneKeys.has(k)), [],
            'and none is flagged seen, so each arrives intact the next time this device is let in');
    });

    test('a notice opens through openNoticeIfClear, never lightbox.open()', async () => {
        // v19.53: with two overlays up, one Escape ran BOTH onClose callbacks — the buried notice was
        // archived and flagged seen by somebody who never saw it.
        await wire({ accessType: SHOWING_ACCESS });
        await settleAccess();
        assert.equal(_directOpens, 0);
        assert.equal(_openedViaHelper.length > 0, true);
    });
});


describe('3 · one notice silencing another', () => {
    beforeEach(() => { mock.timers.setTime(LIVE_DAY); });   // block 2 says why
    // THE BEHAVIOURAL FORM OF THIS NEEDS TWO NOTICES, and since v23.23 there is one. It is kept as
    // a contract on the STRUCTURE that makes it true, which is the same move the module header's
    // own promise takes: each notice bails with `return`, so as plain blocks those returns would
    // leave `initCalendarNotices` and the first dismissed notice would silence every later one —
    // silently, and only on the devices that had dismissed it. The IIFE is the scope those returns
    // need, and it is checkable with any number of notices, including the next one added.
    test('each notice is its own IIFE, so a `return` cannot leave initCalendarNotices', () => {
        const ids   = SOURCE.match(/const DONE_KEY\s*=/g) ?? [];
        const iifes = SOURCE.match(/\(function \(\) \{/g) ?? [];
        assert.equal(ids.length > 0, true, 'the fixture must not pass by finding no notices');
        assert.equal(iifes.length, ids.length,
            'one IIFE per notice — a notice written as a plain block silences every one after it');
    });

    test('a dismissed notice is not re-read, and does not stop the wiring', async () => {
        // The behavioural half that survives one notice: a device that has dismissed it is left
        // alone, nothing opens, and `initCalendarNotices` still completes rather than throwing.
        // READ FROM THE SOURCE, not derived from the overlay id. This line used to build
        // `myb_notice_al_done` from `alNoticeLb` — a key nothing reads — so the store was ignored,
        // the notice ran normally, and the assertion passed only because the mocked opener never
        // reaches `onOpen`. A test that passes on the wrong key is the shape this repo keeps finding.
        const done = DONE_KEY_OF(NOTICES[0]);
        await wire({ accessType: 'named', store: { [done]: '1' } });
        await settleAccess();
        assert.equal(_writes.length, 0, 'a dismissed notice writes nothing further');
    });

    test('a dismissed notice does not silence the one after it — the behavioural form, back with two (v24.82)', async () => {
        // The shape the IIFE contract above guards, driven for real now that two notices are live:
        // the first is dismissed on this device, and the second must still open.
        assert.ok(NOTICES.length >= 2, `needs two notices to be about anything, found ${NOTICES.length}`);
        // On 16 November the October notices have ended (their ends are in FOLLOWED_ENDS), so the install notice
        // waits for nothing but the timetable notice's turn, dismissed here.
        // The first two DUE on this date: a notice wired ahead of them that starts later (the Christmas message, first
        // in the queue from 22 December) is not about this — it would neither open nor be silenced today.
        const [first, second] = NOTICES.filter(n => (n.starts ?? 0) <= Date.now());
        await wire({ accessType: 'named', store: { [DONE_KEY_OF(first)]: '1' } });
        await settleAccess();
        const opened = _openedViaHelper.map(lb => lb._cfg.overlay.id);
        assert.ok(!opened.includes(first.overlay), 'the dismissed one stays dismissed');
        assert.ok(opened.includes(second.overlay), 'the one after it still opens — a plain block would have returned out of the wiring');
    });

    test('a missing overlay element skips only its own notice', async () => {
        // With one notice this proves the skip is clean — no open, no write, no throw. With two or
        // more it proves the stronger thing: the notice whose markup IS present still runs.
        const [first] = NOTICES.filter(n => (n.starts ?? 0) <= Date.now());   // the first due today (block 3, above)
        // Whatever it waits for answered on earlier loads, so its own markup is the only thing that decides.
        const waitedFor = Object.fromEntries([first.follows, first.followsPay, first.followsInstall, first.followsNewlink]
            .filter(Boolean).map(k => [/** @type {string} */ (k), '1']));
        await wire({ accessType: SHOWING_ACCESS, present: [first.overlay], store: waitedFor });   // any rest's markup absent
        await settleAccess();
        assert.equal(_openedViaHelper.length, noticeAudienceAllows(first.audience, SHOWING_ACCESS) ? 1 : 0,
            'the notice whose markup IS present is unaffected by the ones that are not');

        await wire({ accessType: SHOWING_ACCESS, present: [] });        // every notice's markup absent
        await settleAccess();
        assert.equal(_openedViaHelper.length, 0, 'no markup, no notice — and no throw');
        assert.deepEqual(_writes, [], 'a notice with no markup must not flag the device seen');
    });
});


describe('4 · a notice added later skipping the check', () => {
    // The module header promises this, and the promise is about code nobody has written yet — so it
    // is kept over the source. Both contracts are teeth: each fires on the shape the defect takes.
    test('every notice routes through _openWhenAudienceAllows', async () => {
        const notices = SOURCE.match(/const DONE_KEY\s*=/g) ?? [];
        const gated   = SOURCE.match(/_openWhenAudienceAllows\(/g) ?? [];
        assert.equal(notices.length > 0, true, 'the fixture must not pass by finding no notices');
        // …and ONE more: App Notices' "Read in full" opens a notice again through the same gate (block 19), so a
        // notice shown again is still never shown over a locked Calendar, nor stacked over another overlay.
        // …and ONE for every plain notice: the engine's (`_wirePlainNotice`), which each row of the table runs through.
        assert.equal(gated.length, notices.length + 3, 'one call per hand-written notice, plus the declaration, readNoticeAgain and the engine');
        const engine = /function _wirePlainNotice\([\s\S]*?\n\}/.exec(SOURCE)?.[0] ?? '';
        assert.equal((engine.match(/_openWhenAudienceAllows\(lb, 'members'/g) ?? []).length, 1, 'the engine opens every row through the gate, for members');
        const again = /export function readNoticeAgain\([\s\S]*?\n\}/.exec(SOURCE)?.[0] ?? '';
        assert.match(again, /_openWhenAudienceAllows\(notice, 'members'/, 'the one extra call is readNoticeAgain\'s, for members');
    });

    test('nothing opens a notice by any other route', async () => {
        const body = SOURCE.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, '');
        assert.doesNotMatch(body, /\blb\.open\(/, 'openNoticeIfClear is the only way in (v19.53)');
        // openNoticeIfClear itself may appear exactly once — inside _openWhenAudienceAllows.
        assert.equal((body.match(/openNoticeIfClear\(/g) ?? []).length, 1,
            'calling it per notice would let the next one be wired without the audience check');
    });

    test('the gate FORWARDS each notice\'s declared audience rather than hardcoding one', () => {
        // THE CONTRACT THE ONE-AUDIENCE MATRIX LEANS ON (v23.23 — see block 1). While every live
        // notice is `'members'`, a module that ignored the declaration and demanded a named session
        // would behave identically and pass every behavioural row. What distinguishes them is that
        // the parameter reaches the rule, so that is asserted directly: `noticeAudienceAllows` must
        // be called with the `audience` ARGUMENT, never with a literal.
        const body = SOURCE.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, '');
        assert.match(body, /noticeAudienceAllows\(\s*audience\s*,/,
            'the declared audience must reach the rule — a literal here silently pins every notice to one audience');
        assert.equal((body.match(/noticeAudienceAllows\(/g) ?? []).length, 1,
            'one call, inside _openWhenAudienceAllows — a second is a second policy');
    });

    test('every audience named is one the rule understands', async () => {
        const named = [...SOURCE.matchAll(/_openWhenAudienceAllows\(lb, '([a-z-]+)'[,)]/g)].map(m => m[1]);
        assert.equal(named.length > 0, true);
        for (const a of named) {
            // An unrecognised audience must not silently behave like 'everyone'.
            const seenBySomebody = ['named', 'viewer', 'none'].some(t => noticeAudienceAllows(a, /** @type {any} */ (t)));
            const seenByEverybody = ['named', 'viewer', 'none'].every(t => noticeAudienceAllows(a, /** @type {any} */ (t)));
            assert.equal(seenBySomebody, true, `audience '${a}' reaches nobody`);
            assert.equal(seenByEverybody, a === 'everyone', `audience '${a}' reaches everybody`);
        }
    });
});


describe('5 · the install notice: a phone browser, third in line, and the right "how" (v24.91)', () => {
    // Owner, 22 Oct 2026: remind everyone to install the app on their phone rather than use the web
    // address. Organised by what a wrong answer costs. On a desktop, or inside the installed app, it
    // asks for the impossible. On the load another notice is dismissed it stacks two asks on one
    // visit, which the owner has ruled out. On the GitHub Pages mirror a plain "install" makes installs
    // on the address the app is moving staff off. And a wrong "how" tells a member to press something
    // that is not there — the one failure they cannot work around from the notice itself.
    const INST  = /** @type {{ overlay: string, audience: string, follows: string|null, followsPay: string|null }} */ (NOTICES.find(n => n.overlay === 'installNoticeLb'));
    const DONE  = DONE_KEY_OF(INST);
    const IIFE  = IIFE_OF('installNoticeLb');
    /** The lines it chooses between as it opens — read from the module, so a line added there is in. */
    const LINES = [...SOURCE.matchAll(/^\s+(installNotice\w+):\s/gm)].map(m => m[1]);
    /** A member's phone browser. */
    const SHOWN = { accessType: /** @type {const} */ ('named'), present: [INST.overlay, ...LINES], store: {} };
    const opened = () => /** @type {any} */ (_openedViaHelper.find(lb => lb._cfg.overlay.id === INST.overlay));
    /** Its lines that are showing, once it has opened. */
    const showing = () => LINES.filter(id => _els.get(id)?.hidden === false).sort();

    test('it is in the matrix, addressed to members, with its own key, no snooze, and follows nothing', () => {
        assert.ok(INST, 'found by the same pattern as every other notice');
        assert.equal(INST.audience, 'members', 'the station PC is not a person — nobody should install the staff roster on it');
        assert.match(DONE, /^myb_notice_install_app_2026_done$/);
        assert.doesNotMatch(IIFE, /SNOOZE_KEY/, 'a one-off declares no snooze');
        // The two October notices it followed ended on 31 Oct 2026; the wait, and the dead pay clause it carried, went
        // with them (calendar audit D1, 16 Dec 2026).
        assert.equal(INST.follows, null);
        assert.equal(INST.followsPay, null);
        assert.doesNotMatch(IIFE, /followedDone|payCalcIsTheirs\(\)\)/, 'no wait, and no pay question in its gate');
        assert.match(IIFE, /isNoticeExpired\(NOTICE_DATE, 90\)/, '90 days');
    });

    test('on a member\'s phone browser it opens on the first load — Dispatcher or CEA alike — nothing flagged yet', async () => {
        assert.equal(rosterRole('D. Minto'), 'Dispatcher', 'precondition: D. Minto is no longer a Dispatcher — name a current one');
        for (const name of ['G. Miller', 'D. Minto']) {
            await wire({ ...SHOWN, session: { name } });
            await settleAccess();
            assert.ok(opened(), `${name}: held back`);
            assert.deepEqual(_writes, []);
        }
    });

    test('not on a desktop or in the installed app — and NOT flagged, so their phone\'s browser still gets it', async () => {
        await wire({ ...SHOWN, route: null });
        await settleAccess();
        assert.equal(opened(), undefined);
        assert.deepEqual(_writes, []);
        assert.deepEqual(_installCalls, [], 'not decided, so the strip keeps its own ask');
    });

    test('not on the shared PIN station — and not flagged there', async () => {
        await wire({ ...SHOWN, accessType: 'viewer', session: null });
        await settleAccess();
        assert.equal(opened(), undefined);
        assert.deepEqual(_writes, []);
        assert.deepEqual(_installCalls, []);
    });

    test('decided, it stands the strip down AT ONCE — not 1500ms later, on top of it', async () => {
        await wire(SHOWN);
        _access.decide();
        await _access.promise;
        await drain();
        assert.deepEqual(_installCalls, ['yield'], 'the strip leaves the screen as the notice is decided');
        assert.equal(opened(), undefined, 'while the notice itself is still on its defer');
        mock.timers.tick(1600);
        assert.ok(opened());
        assert.deepEqual(_installCalls, ['yield'], 'opened, it keeps the visit: nothing is given back');
    });

    // REFUSED AT ITS OPEN, IT GIVES THE VISIT BACK (whole-app check, 17 Nov 2026). From 6 December the
    // timetable notice is wired first and waits for nobody, so on a phone browser still owed this one it
    // takes the screen and this one is refused (`openNoticeIfClear`) — after the strip and the
    // notification ask had already left for the visit. Neither came back: no notice, no strip, no ask.
    test('refused at its open — the screen already taken — the strip and the ask are given back, and nothing is flagged', async () => {
        await wire(SHOWN);
        _screenTaken = true;
        await settleAccess();
        assert.equal(opened(), undefined, 'premise: it did not open');
        assert.deepEqual(_installCalls, ['yield', 'release'], 'the strip and the notification ask stayed gone for a visit this notice did not have');
        assert.deepEqual(_writes, [], 'and it is not flagged: it comes back next load');
    });

    test('in the timetable notice\'s final week both are due: it takes the screen, and this one gives the visit back', async () => {
        mock.timers.setTime(new Date(2026, 11, 7, 9, 0).getTime());   // Monday 7 December, its final week
        const TT_SOON = /** @type {{ overlay: string }} */ (NOTICES.find(n => n.overlay === 'timetableSoonNoticeLb'));
        await wire({ ...SHOWN, present: [...SHOWN.present, TT_SOON.overlay] });
        _oneScreen = true;                                    // the first to open has the screen, as on a phone
        await settleAccess();
        assert.deepEqual(_openedViaHelper.map((/** @type {any} */ lb) => lb._cfg.overlay.id), [TT_SOON.overlay],
            'premise: the time-critical reminder goes first, and this one is refused');
        assert.deepEqual(_installCalls, ['yield', 'release'], 'the visit was left with no notice of its own, no strip and no ask');
    });

    /** @type {Array<[NonNullable<typeof _route>, string[], string]>} */
    const ROUTES = [
        [{ how: 'prompt', mirror: false }, ['installNoticeActions', 'installNoticeInstall', 'installNoticePayLead'],
            'Chromium has handed over its offer: one tap, and no "already installed" line, since it offers only where it is not'],
        [{ how: 'menu', mirror: false }, ['installNoticeHave', 'installNoticeMenu', 'installNoticePayLead'],
            'any other phone browser: its own menu'],
        // Two more lines since the iPhone audit (7 Nov 2026): an email or chat app cannot add it, and the
        // Home Screen app's storage is its own. Android shares one storage, so its routes carry neither.
        // "Already on your home screen?" is folded into the iPhone's own line (22 Nov 2026), so the card fits an SE.
        [{ how: 'ios', mirror: false }, ['installNoticeIos', 'installNoticeIosStore', 'installNoticePayIos', 'installNoticePayLead', 'installNoticeSafari'],
            'an iPhone or iPad: Share, then Add to Home Screen — and what does not come with it'],
        // The mirror gets no steps of its own: the main address shows them once the member is there,
        // and with them the card ran past a phone's screen and hid its one button.
        [{ how: 'ios', mirror: true }, ['installNoticeActions', 'installNoticeGo', 'installNoticeMirror', 'installNoticePay', 'installNoticePayLead'],
            'the mirror on an iPhone: the main address, and the pay figures that stay behind'],
        [{ how: 'menu', mirror: true }, ['installNoticeActions', 'installNoticeGo', 'installNoticeMirror', 'installNoticePay', 'installNoticePayLead'],
            'the mirror on Android: the same — never the menu, which would install the mirror'],
    ];
    for (const [route, lines, what] of ROUTES) {
        test(`it says what this browser does — ${what}`, async () => {
            await wire({ ...SHOWN, route });
            await settleAccess();
            opened()._cfg.onOpen();
            assert.deepEqual(showing(), [...lines].sort());
        });
    }

    // NO PAY WORDS FOR SOMEBODY THE PAY PAGE DOES NOT PRICE (App Notices review, 24 Nov 2026). The install notice told an
    // Other Staff login, and a Dispatcher, about "the pay figures you save" and Move Your Pay Data — a page they cannot use.
    // Asked of the Pay page's own function, for the first such member on the roster; on every route, on screen and in
    // App Notices alike.
    const NOT_PRICED = /** @type {string} */ (teamMembers.find(m => !m.hidden && !payCalcFor({ name: m.name }))?.name);
    for (const route of /** @type {Array<NonNullable<typeof _route>>} */ ([{ how: 'ios', mirror: false }, { how: 'menu', mirror: true }, { how: 'prompt', mirror: false }])) {
        test(`no Pay Calculator words for a member the Pay page does not price — ${route.how}${route.mirror ? ' on the mirror' : ''}`, async () => {
            assert.ok(NOT_PRICED, 'precondition: the roster has somebody the Pay page does not price');
            await wire({ ...SHOWN, route, session: { name: NOT_PRICED } });
            await settleAccess();
            opened()._cfg.onOpen();
            assert.deepEqual(showing().filter(id => /Pay/.test(id)), [], 'no line about pay figures');
            // …but the iPhone's sign-in fact is everybody's (review of v26.67): it went with the pay words.
            if (route.how === 'ios' && !route.mirror) assert.ok(showing().includes('installNoticeIosStore'), 'the Home Screen app needs its own sign-in');
            const filed = _archived.find(n => n.id === 'install-app-2026');
            assert.ok(filed, 'archived on open');
            assert.doesNotMatch(filed.body, /pay|Pay Calculator/i, `App Notices keeps no pay words either: "${filed.body}"`);
        });
    }
    test('a member the Pay page prices keeps them, in App Notices too', async () => {
        await wire({ ...SHOWN, route: { how: 'ios', mirror: false } });
        await settleAccess();
        opened()._cfg.onOpen();
        const filed = _archived.find(n => n.id === 'install-app-2026');
        assert.match(filed.body, /pay figures you save/);
        assert.match(filed.body, /Move Your Pay Data/);
    });

    test('the route is read as it OPENS — an offer that arrives after the gate still gets its one tap', async () => {
        await wire(SHOWN);                                    // a phone browser with no offer yet
        _access.decide();
        await _access.promise;
        await drain();
        _route = { how: 'prompt', mirror: false };            // Chromium fires inside the 1500ms
        mock.timers.tick(1600);
        opened()._cfg.onOpen();
        assert.ok(showing().includes('installNoticeInstall'));
    });

    test('should the browser stop answering before it opens, the route the gate saw is used — the mirror stays the mirror', async () => {
        // A tablet whose keyboard is attached in the 1500ms between the gate and the open reads as
        // no route at all. Falling back to a generic "use the menu" there would tell a member on the
        // mirror to install the mirror.
        await wire({ ...SHOWN, route: { how: 'menu', mirror: true } });
        _access.decide();
        await _access.promise;
        await drain();
        _route = null;
        mock.timers.tick(1600);
        opened()._cfg.onOpen();
        assert.deepEqual(showing(), ['installNoticeActions', 'installNoticeGo', 'installNoticeMirror', 'installNoticePay', 'installNoticePayLead']);
    });

    test('the one-tap button spends the offer FIRST, then answers the notice and retires the strip', async () => {
        await wire({ ...SHOWN, route: { how: 'prompt', mirror: false } });
        await settleAccess();
        opened()._cfg.onOpen();
        const tap = _listeners.get('installNoticeInstall:click');
        assert.ok(tap, 'the button has a click handler');
        _installCalls = [];
        tap();
        assert.deepEqual(_installCalls, ['prompt', 'retire'], 'the browser wants the tap behind its prompt, so nothing goes before it');
        assert.deepEqual(_writes, [[DONE, '1']]);
        assert.deepEqual(_closed, [INST.overlay], 'and the notice gets out of the way of the browser\'s dialog');
    });

    test('the mirror\'s link answers it too — the member has acted', async () => {
        await wire({ ...SHOWN, route: { how: 'ios', mirror: true } });
        await settleAccess();
        const go = _listeners.get('installNoticeGo:click');
        assert.ok(go, 'the link has a click handler');
        _installCalls = [];
        go({ type: 'click', button: 0 });
        assert.deepEqual(_writes, [[DONE, '1']]);
        assert.deepEqual(_installCalls, ['retire']);
        assert.equal(_followed.length, 1, 'the mirror\'s link to the main address replaces the notice\'s history entry too');
    });

    test('every close — the ×, the backdrop, Escape — answers it, and the strip does not ask again', async () => {
        // A member who has read the whole case and said "Not now" is not asked again next visit by the
        // one-line version of it. Settings keeps its install card as the place to find it.
        await wire(SHOWN);
        await settleAccess();
        _installCalls = [];
        opened()._cfg.onClose();
        assert.deepEqual(_writes, [[DONE, '1']]);
        assert.deepEqual(_installCalls, ['retire']);
    });

    test('archived on OPEN, with the "how" this browser was shown — and the mirror\'s never says install here', async () => {
        /** @type {Array<[NonNullable<typeof _route>, RegExp]>} */
        const cases = [[{ how: 'ios', mirror: false }, /Share button, then Add to Home Screen/],
                       [{ how: 'menu', mirror: false }, /browser’s menu/],
                       [{ how: 'prompt', mirror: false }, /browser’s menu/],          // the button is spent once used
                       [{ how: 'menu', mirror: true }, /myb-roster\.web\.app/]];
        for (const [route, how] of cases) {
            await wire({ ...SHOWN, route });
            await settleAccess();
            opened()._cfg.onOpen();
            assert.deepEqual(_archived.map(n => [n.id, n.section, n.date]), [['install-app-2026', 'General', '22 Oct 2026']]);
            assert.match(_archived[0].body, how, JSON.stringify(route));
            if (route.mirror) assert.doesNotMatch(_archived[0].body, /browser’s menu|Share/, 'on the mirror the record sends them to the main address');
        }
    });

    // ── WHAT AN iPHONE IS TOLD (iPhone audit, 7 Nov 2026) ──────────────────────────────────────────
    // A Home Screen app on an iPhone keeps storage of its own: the sign-in and the Pay Calculator's
    // figures stay in the browser it was added from. The notice promised the opposite — "your saved
    // pay figures are far less likely to be cleared" — and gave the iPhone only "Share, then Add to
    // Home Screen", which on iOS 26 is behind ••• and in an email or chat app is not there at all.
    /** The text of one of the notice's lines, as the markup gives it. @param {string} id */
    const lineText = (id) => {
        const page = readFileSync(new URL('./index.html', REPO_ROOT_URL), 'utf8');
        const m = new RegExp(`<p class="notice-body" id="${id}" hidden>([\\s\\S]*?)</p>`).exec(page);
        assert.ok(m, `#${id} is not a notice line in index.html`);
        return (m?.[1] ?? '').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ');
    };

    test('it promises durability only for what is saved IN the home screen app — never for what is already saved', async () => {
        const page  = readFileSync(new URL('./index.html', REPO_ROOT_URL), 'utf8');
        const block = page.slice(page.indexOf('id="installNoticeLb"'), page.indexOf('<!-- Annual Leave lightbox'))
            .replace(/<!--[\s\S]*?-->/g, ' ');
        assert.doesNotMatch(block, /your saved pay figures are far less likely/, 'the old promise is back on screen');
        assert.match(block, /pay figures you save in the home screen app are far less likely to be cleared/);
        for (const route of [{ how: 'ios', mirror: false }, { how: 'menu', mirror: false }, { how: 'prompt', mirror: false }, { how: 'menu', mirror: true }]) {
            await wire({ ...SHOWN, route: /** @type {typeof _route} */ (route) });
            await settleAccess();
            opened()._cfg.onOpen();
            assert.doesNotMatch(_archived[0].body, /your saved pay figures are far less likely/, `the App Notices record still promises it (${JSON.stringify(route)})`);
            assert.match(_archived[0].body, /pay figures you save in the home screen app/);
        }
    });

    test('on an iPhone it says where Share is on iOS 26, to open the roster in Safari first, and what stays behind', () => {
        assert.match(lineText('installNoticeIos'), /Tap Share, then Add to Home Screen — on iOS 26 or later, Share is under •••/);
        assert.match(lineText('installNoticeIos'), /Already there\? Open it from your home screen: notifications work only there/,
            'the iPhone line carries "already installed" and where notifications work — there is no separate line for them on this route');
        assert.match(lineText('installNoticeSafari'), /email or a chat\? Open it in Safari first/);
        const pay = lineText('installNoticeIosStore');
        assert.match(pay, /keeps its own storage/, 'it must say WHY the figures do not follow');
        assert.match(pay, /sign in there once/, 'the member is signed out in the Home Screen app, and is not told');
        assert.match(pay, /copy them first with 💾 Move Your Pay Data on the Pay page/, 'and the card that carries them across');
        // The Pay page's card is called exactly this; a renamed card leaves the notice naming nothing.
        assert.match(readFileSync(new URL('./paycalc.html', REPO_ROOT_URL), 'utf8'), /Move Your Pay Data/);
    });

    test('the App Notices record keeps the iPhone lines too — and Android\'s record carries none of them', async () => {
        await wire({ ...SHOWN, route: { how: 'ios', mirror: false } });
        await settleAccess();
        opened()._cfg.onOpen();
        const ios = _archived[0].body;
        for (const said of [/under •••/, /Open it in Safari first/, /sign in there once/, /Move Your Pay Data/]) assert.match(ios, said);
        for (const route of [{ how: 'menu', mirror: false }, { how: 'prompt', mirror: false }]) {
            await wire({ ...SHOWN, route: /** @type {typeof _route} */ (route) });
            await settleAccess();
            opened()._cfg.onOpen();
            assert.doesNotMatch(_archived[0].body, /•••|Safari|sign in there once/, `Android shares one storage — ${route.how} says none of it`);
        }
    });

    test('past its 90 days, a device that never saw it is flagged and shown nothing', async () => {
        await wire({ ...SHOWN, expired: true });
        await settleAccess();
        assert.equal(opened(), undefined);
        assert.deepEqual(_writes, [[DONE, '1']]);
    });

    test('once done, it stays done', async () => {
        await wire({ ...SHOWN, store: { ...SHOWN.store, [DONE]: '1' } });
        await settleAccess();
        assert.equal(opened(), undefined);
        assert.deepEqual(_writes, []);
        assert.deepEqual(_installCalls, []);
    });

    test('every line the markup gives it is one the module shows or hides — none is stranded', () => {
        // A line added to index.html and not here would stay `hidden` on every phone for ever.
        const page  = readFileSync(new URL('./index.html', REPO_ROOT_URL), 'utf8');
        const block = page.slice(page.indexOf('id="installNoticeLb"'), page.indexOf('<!-- Annual Leave lightbox'));
        const ids   = [...block.matchAll(/id="(installNotice\w+)"/g)].map(m => m[1])
            .filter(id => !/^installNotice(Lb|Content|Close|Later)$/.test(id));
        assert.deepEqual([...ids].sort(), [...LINES].sort());
        assert.ok(LINES.length >= 8, `found ${LINES.length} lines — the pattern reading the module has stopped matching`);
    });

    test('the mirror\'s link is the app\'s main address — the one notifications are sent from', () => {
        const page = readFileSync(new URL('./index.html', REPO_ROOT_URL), 'utf8');
        const href = /<a href="([^"]+)" id="installNoticeGo"/.exec(page)?.[1];
        const site = /const STAFF_SITE_URL\s*=\s*'([^']+)'/.exec(readFileSync(new URL('./functions/index.js', REPO_ROOT_URL), 'utf8'))?.[1];
        assert.ok(site, 'STAFF_SITE_URL is still declared where this reads it');
        assert.equal(href, `${site}/`);
    });
});


describe('8 · the timetable notice: from 16 November behind the install and New link notices, first from 6 December, gone on the 13th, members only (v24.94; v26.21)', () => {
    // Owner, 23 Oct 2026: the October notice ended six weeks before the change, and from then nothing in the app said
    // the day was coming. It was to be offered 6–12 December; on 16 Nov 2026 the owner brought it forward to that day,
    // after the two notices already running, and first again in its final week (v26.21). Organised by what a wrong
    // answer costs: early, and it opens before it was posted; late, and it tells people about a Sunday that has passed;
    // flagged on a device that arrives early or is still waiting its turn, and that device never sees it; shown to the
    // PIN station, and a shared PC is told about "your" page; on the load another notice is answered, and two asks
    // share one visit, which the owner has ruled out; waiting for a notice that is never coming, and it is held back
    // until that one ends; and still waiting in its final week, and a phone that never answers the install notice is
    // not told about the Sunday until after it.
    const SOON = /** @type {{ overlay: string, audience: string, follows: string|null, followsInstall: string|null, followsNewlink: string|null, starts: number|null, finalWeek: number|null }} */ (NOTICES.find(n => n.overlay === 'timetableSoonNoticeLb'));
    const INST = /** @type {{ overlay: string }} */ (NOTICES.find(n => n.overlay === 'installNoticeLb'));
    const NL   = /** @type {{ overlay: string }} */ (NOTICES.find(n => n.overlay === 'newlinkNoticeLb'));
    const DONE = DONE_KEY_OF(SOON);
    const IIFE = IIFE_OF('timetableSoonNoticeLb');
    /** The notice for this overlay, if it asked for the screen on this load. @param {string} overlay */
    const asked = (overlay) => /** @type {any} */ (_openedViaHelper.find(lb => lb._cfg.overlay.id === overlay));
    const opened = () => asked(SOON.overlay);
    /** Every notice that asked for the screen on this load, in the order it asked. The first one takes it:
     *  openNoticeIfClear refuses a second while one is up, leaving that one unflagged for the next load. */
    const askedInOrder = () => _openedViaHelper.map(lb => lb._cfg.overlay.id);
    const NOV_15 = new Date(2026, 10, 15, 21, 0).getTime(), VOTE_DAY = new Date(2026, 11, 5, 9, 0).getTime()   // after the New link vote notice's posting day (26 Nov), which this waits for;
    const DEC_5  = new Date(2026, 11, 5, 21, 0).getTime(),  DEC_6  = new Date(2026, 11, 6, 9, 0).getTime();
    const DEC_12 = new Date(2026, 11, 12, 23, 0).getTime();

    /** A device after October — nothing of October's left to answer (the install notice follows nothing now). */
    const AFTER_OCTOBER = {};
    /** A member the New link page lets in (the e2e admin seed), and one it turns away — FOUND, so a leaver cannot
     *  quietly turn one case into the other (the test audit's lesson, 7 Nov 2026). Asked of the page's real door. */
    const FOR_NEWLINK = 'G. Miller';
    const NOT_NEWLINK = /** @type {string} */ (teamMembers.find(m => !m.hidden && !canOpenNewlink(m.name))?.name);
    /** A desk, where there is nothing to install — the installed app is the same — and a phone in a browser. */
    const DESK  = { accessType: /** @type {const} */ ('named'), route: null, store: AFTER_OCTOBER };
    const PHONE = { accessType: /** @type {const} */ ('named'), route: /** @type {typeof _route} */ ({ how: 'menu', mirror: false }), store: AFTER_OCTOBER };

    test('in the matrix, members only, its own key, no snooze, 16 November to the end of 12 December, behind the REAL install and New link keys, wired before the install notice', () => {
        assert.ok(SOON, 'found by the same pattern as every other notice');
        assert.equal(SOON.audience, 'members');
        assert.equal(DONE, 'myb_notice_timetable_soon_2026_done');
        assert.doesNotMatch(IIFE, /SNOOZE_KEY/, 'a one-off declares no snooze');
        assert.equal(SOON.starts, new Date(2026, 10, 16).getTime(), 'STARTS is its posting day, read from the source');
        assert.match(IIFE, /Date\.now\(\) < STARTS\.getTime\(\)\) return;/, 'an early device is left unflagged, not dismissed');
        assert.match(IIFE, /isNoticeExpired\(CHANGE_EVE, 1\)/, 'offered through the whole of the Saturday, gone on the day');
        assert.match(IIFE, /const CHANGE_EVE\s*=\s*'12 Dec 2026'/);
        assert.equal(SOON.finalWeek, new Date(2026, 11, 6).getTime(), 'its final week starts on Sunday 6 December, read from the source');
        assert.equal(SOON.follows, null, 'it waits for nothing unconditionally — a desk never gets the install notice');
        // Restated keys: a rename on either side would leave this notice waiting for a flag nothing writes.
        assert.equal(SOON.followsInstall, DONE_KEY_OF(INST));
        // It waited for the New link "vote now" notice too, until that was retired for the result (7 Dec 2026), posted in
        // its final week, when it waits for nobody: no New link notice is ahead of it now, and no New link key is read.
        assert.equal(SOON.followsNewlink, null);
        assert.doesNotMatch(IIFE, /canOpenNewlink|newlink/i);
        // FIRST in its final week: where it and the install notice are both due, the first to ask takes the screen.
        assert.ok(NOTICES.indexOf(/** @type {any} */ (SOON)) < NOTICES.indexOf(/** @type {any} */ (INST)),
            'wired before the install notice (v24.96)');
        assert.equal(rosterRole(FOR_NEWLINK) !== undefined && canOpenNewlink(FOR_NEWLINK), true, `precondition: the New link page lets ${FOR_NEWLINK} in`);
        assert.ok(NOT_NEWLINK, 'precondition: the roster has somebody the New link page turns away');
    });

    test('every day it is offered, its words are true: they name the date, never "Sunday" or "this weekend" alone (whole-app review, 10 Nov 2026)', () => {
        // Its run holds three Sundays, 22 and 29 November and 6 December. "The new timetable starts on Sunday" read, on
        // each of them, as TODAY, and "This weekend Chiltern’s trains move…" named the wrong weekend on all but its last
        // days; "Sunday 13 December" is true on every day it runs. Read from the page and the module, so the dialog's
        // name, the title on screen and the App Notices record are held together.
        const HTML = readFileSync(new URL('./index.html', REPO_ROOT_URL), 'utf8');
        const at = HTML.indexOf(`id="${SOON.overlay}"`);
        const block = HTML.slice(at, HTML.indexOf('<!-- One-time notice', at));
        const text = (/** @type {string} */ s) => s.replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
        const label = block.match(/aria-label="([^"]+)"/)?.[1] ?? '';
        const title = text(block.match(/class="lightbox-app-name">([\s\S]*?)<\/div>/)?.[1] ?? '');
        // The App Notices record is TIMETABLE_SOON_RECORD (timetable-notice-words.js), which outlives the run by months.
        const archived = /const TIMETABLE_SOON_RECORD = \{[\s\S]*?title: '([^']+)'/.exec(TIMETABLE_WORDS)?.[1] ?? '';
        assert.ok(block.length > 200, 'guard: the notice markup was found');
        for (const [where, words] of [['the dialog name', label], ['the title', title], ['the App Notices record', archived]]) {
            assert.match(words, /Sunday 13 December/, `${where} must name the date: "${words}"`);
        }
        // TENSE-NEUTRAL, unlike the card (App Notices review, 24 Nov 2026): App Notices lists it for 180 days, and
        // "starts on Sunday 13 December" is false from that Sunday on.
        assert.doesNotMatch(archived, /\bstarts\b/, 'the App Notices record must stay true after the 13th');
        assert.doesNotMatch(text(block), /this weekend/i, 'on any day but its last six "this weekend" is the wrong one');
        assert.doesNotMatch(text(block), /\b(?:on|this|next) Sunday\b(?! 13 December)/i, 'a Sunday with no date reads as today on a Sunday');
    });

    test('it names the Trains page\'s new columns by the heading they carry there, every day it runs (lightbox review, 22 Nov 2026)', async () => {
        // It said "the times in the Trains page's second column", and the new times are second only in the train
        // list: the station table opens with a label column, and the last-trains table puts them third. The page
        // heads every such column with `newLabel` (trains-change.js → `timetablePhase`, through trains-cards.js),
        // so the notice names that heading — asked of the page's own function on each day of the run.
        const { timetablePhase } = await import('../trains-change.js');
        const { CHANGE_DATE, FURTHER_CHANGES_UNTIL, DEC_VALID_UNTIL } = await import('../trains-data.js');
        const HTML = readFileSync(new URL('./index.html', REPO_ROOT_URL), 'utf8');
        const at = HTML.indexOf(`id="${SOON.overlay}"`);
        const body = HTML.slice(at, HTML.indexOf('<!-- One-time notice', at))
            .replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ');
        const dates = { change: CHANGE_DATE, festiveUntil: FURTHER_CHANGES_UNTIL, validUntil: DEC_VALID_UNTIL };   // trains-cards.js's own
        const labels = new Set();
        for (let d = new Date(2026, 10, 16); d <= new Date(2026, 11, 12); d.setDate(d.getDate() + 1)) {
            labels.add(timetablePhase(new Date(d), dates).newLabel);
        }
        assert.equal(labels.size, 1, `the page's heading changes during the notice's run: ${[...labels].join(', ')}`);
        const [heading] = labels;
        assert.match(body, new RegExp(`the times in the Trains page’s ${heading} columns are the ones running`),
            `the notice must name the columns the Trains page heads "${heading}"`);
        assert.doesNotMatch(body, /\b(?:first|second|third|fourth|fifth) column\b/i, 'a column by its position is true of one table only');
    });

    test('posted on one date, everywhere — and its button names where it goes, the drawer\'s own route, unbroken (v26.21)', async () => {
        // The polish the owner asked for with the move. The date is the day it went up, in the module, on screen and in
        // App Notices. The button names its destination, as the New link notice's "Open the New link page →" does. And
        // the menu route never wraps between its two halves, on screen or in App Notices.
        const here = new URL('.', REPO_ROOT_URL);
        const HTML = readFileSync(new URL('./index.html', here), 'utf8');
        const at = HTML.indexOf(`id="${SOON.overlay}"`);
        const block = HTML.slice(at, HTML.indexOf('<!-- One-time notice', at));
        assert.match(TIMETABLE_WORDS, /const TIMETABLE_SOON_RECORD = \{\s*id: 'timetable-soon-2026', section: 'Trains', date: '16 Nov 2026',/);
        assert.match(block, /<div class="notice-date">Posted 16 November 2026<\/div>/, 'the card writes the month in full; the record keeps the expiry key');
        const { NAV_PAGES } = await import('../nav-destinations.js');
        const trainsPill = NAV_PAGES.find(p => p.id === 'trains');
        assert.ok(trainsPill, 'the drawer still has a Trains pill');
        const pill = [null, trainsPill.label, trainsPill.url];   // [, label, url], as the reads below index it
        const cta = /<a href="([^"]+)" id="timetableSoonNoticeGo" class="notice-cta">([^<]+)<\/a>/.exec(block);
        assert.ok(cta, 'the button is still a link');
        assert.equal(cta[1], pill[2], 'the link goes where the pill goes');
        assert.equal(cta[2], 'Open the Trains page &rarr;', 'a destination, like the New link notice\'s button');
        assert.ok(block.includes(`<div class="notice-badge notice-badge--trains">${pill[1]}</div>`), 'the badge is the pill, word for word');
        assert.ok(block.includes(`☰&nbsp;then ${pill[1].replace(' ', '&nbsp;')}.`), 'the body names the pill, unbroken');
        mock.timers.setTime(VOTE_DAY);
        await wire({ ...DESK, session: { name: NOT_NEWLINK } });
        await settleAccess();
        opened()._cfg.onOpen();                               // the harness records an open; the lightbox would run this itself
        const filed = _archived.find(n => n.id === 'timetable-soon-2026');
        assert.ok(filed, 'archived on OPEN');
        assert.equal(filed.date, '16 Nov 2026', 'App Notices dates it as the card does');
        assert.ok(filed.body.includes(`☰\u00a0then ${pill[1].replace(' ', '\u00a0')}.`), 'and keeps the route unbroken too');
    });

    test('from 16 November, on a desk, for a member the New link page turns away: it opens at once — nothing flagged yet', async () => {
        mock.timers.setTime(VOTE_DAY);
        await wire({ ...DESK, session: { name: NOT_NEWLINK } });
        await settleAccess();
        assert.deepEqual(askedInOrder(), [SOON.overlay], 'nothing else is theirs to wait for');
        assert.deepEqual(_writes, []);
    });

    test('for a member the New link page lets in, it opens at once too: no New link notice is ahead of it (7 Dec 2026)', async () => {
        mock.timers.setTime(VOTE_DAY);
        await wire({ ...DESK, session: { name: FOR_NEWLINK } });
        await settleAccess();
        assert.deepEqual(askedInOrder(), [SOON.overlay], 'the result notice is not due before its posting day, and is not waited for');
        assert.deepEqual(_writes, []);
    });

    const PHONE_QUEUE = [INST.overlay, NL.overlay, SOON.overlay, 'teamNoticeLb'];
    /** @type {Array<[string, string, string[]]>} */
    const PHONE_ORDERS = [
        // …and the Team View notice last of all, for a member on the roster (block 16).
        ['lets in', FOR_NEWLINK, [INST.overlay, SOON.overlay, 'teamNoticeLb']],   // the result notice is not due yet
        ['turns away', NOT_NEWLINK, [INST.overlay, SOON.overlay, 'teamNoticeLb']],
    ];
    for (const [page, name, order] of PHONE_ORDERS) {
        test(`on a phone, for a member the New link page ${page}: ${order.join(', then ')} — one a load, each the load after the last`, async () => {
            mock.timers.setTime(VOTE_DAY);
            /** @type {Record<string, string>} */ let store = { ...AFTER_OCTOBER };
            for (const next of order) {
                // Only these four in the page: the history and Links Selector notices behind them are blocks 17–19's.
                await wire({ ...PHONE, session: { name }, store, present: PHONE_QUEUE });
                await settleAccess();
                assert.deepEqual(askedInOrder(), [next], `only ${next} asks for the screen on its load`);
                asked(next)._cfg.onClose();
                store = { ..._store };
            }
            await wire({ ...PHONE, session: { name }, store, present: PHONE_QUEUE });
            await settleAccess();
            assert.deepEqual(askedInOrder(), [], 'every one answered: nothing more');
        });
    }

    test('the evening before its posting day: not opened, and NOT flagged, so the same device sees it on the 16th', async () => {
        mock.timers.setTime(NOV_15);
        await wire({ ...DESK, session: { name: NOT_NEWLINK } });
        await settleAccess();
        assert.equal(opened(), undefined);
        assert.deepEqual(_writes.filter(([k]) => k === DONE), []);
    });

    test('the evening before its final week it still waits for the install notice', async () => {
        mock.timers.setTime(DEC_5);
        await wire({ ...PHONE, session: { name: NOT_NEWLINK } });
        await settleAccess();
        assert.deepEqual(askedInOrder(), [INST.overlay]);
    });

    test('from Sunday 6 December it waits for nobody: on a phone that never answered the install notice it asks FIRST, and that one comes the load after', async () => {
        mock.timers.setTime(DEC_6);
        await wire({ ...PHONE, session: { name: NOT_NEWLINK } });
        await settleAccess();
        assert.deepEqual(askedInOrder(), [SOON.overlay, INST.overlay], 'both due, and the time-critical one asks first');
        assert.deepEqual(_writes, []);
        opened()._cfg.onClose();
        await wire({ ...PHONE, session: { name: NOT_NEWLINK }, store: { ..._store } });
        await settleAccess();
        assert.deepEqual(askedInOrder(), [INST.overlay], 'the install notice keeps until January, and comes back now');
    });

    test('nor for the New link notice — which has ended by then, and would come second if it had not', async () => {
        // The harness answers every expiry question with one flag, so the New link notice is still wired here. On a real
        // device it was flagged on the 6th; this is the half of the final week that a wrong date would show first.
        mock.timers.setTime(DEC_6);
        await wire({ ...DESK, session: { name: FOR_NEWLINK } });
        await settleAccess();
        assert.equal(askedInOrder()[0], SOON.overlay, 'it no longer waits for the New link notice to be answered');
    });

    test('late on Saturday 12 December it is still offered', async () => {
        mock.timers.setTime(DEC_12);
        await wire({ ...PHONE, session: { name: FOR_NEWLINK } });
        await settleAccess();
        assert.ok(opened());
    });

    test('once expired, a device that never saw it is flagged and shown nothing', async () => {
        // The harness answers every expiry question with one flag, so every notice retires here; the
        // claim is about THIS one: flagged, not opened.
        mock.timers.setTime(new Date(2026, 11, 13, 9, 0).getTime());
        await wire({ accessType: 'named', expired: true });
        await settleAccess();
        assert.equal(opened(), undefined);
        assert.ok(_writes.some(([k, v]) => k === DONE && v === '1'), 'flagged done without being shown');
    });

    test('not on the shared PIN station, in either part of its run — and not flagged there', async () => {
        for (const day of [VOTE_DAY, DEC_6]) {
            mock.timers.setTime(day);
            await wire({ ...DESK, accessType: 'viewer', session: null });
            await settleAccess();
            assert.equal(opened(), undefined);
            assert.deepEqual(_writes, []);
        }
    });

    test('every dismissal marks it done: the link and the close', async () => {
        mock.timers.setTime(VOTE_DAY);
        await wire({ ...DESK, session: { name: NOT_NEWLINK }, present: [SOON.overlay, 'timetableSoonNoticeGo'] });
        await settleAccess();
        const lb = opened();
        assert.ok(lb);
        _listeners.get('timetableSoonNoticeGo:click')?.();
        assert.deepEqual(_writes, [[DONE, '1']], 'the link marks it done before the page is left');
        _writes = [];
        lb._cfg.onClose();
        assert.deepEqual(_writes, [[DONE, '1']], 'so does a close');
        lb._cfg.onOpen();                                     // the harness records an open; the lightbox would run this itself
        assert.ok(_archived.some(n => n.id === 'timetable-soon-2026'), 'archived on OPEN, before the link can take the member away');
    });
});

describe('9 · every notice key is pre-dismissed by the browser suites\' session seeders (v24.96)', () => {
    // A notice the seeders do not pre-dismiss opens over every real-clock browser journey during its
    // window and intercepts the clicks after it — and the Hosting deploy runs that suite. The final-week
    // notice (6–12 Dec 2026) shipped without its key in the seeders; the 72-hour review found it with a
    // pinned clock before the week did. The keys are read from the notices' own source, so a notice
    // added later joins this contract by existing.
    const KEYS = NOTICES.map(DONE_KEY_OF);   // each hand-written notice's DONE_KEY, and each row's doneKey
    const here = new URL('.', REPO_ROOT_URL);
    // e2e/notice-flags.js keeps the keys ONCE, in CALENDAR_NOTICE_FLAGS, and every seeder reads that list: so a
    // key must be in it, and no seeder may spell a key out instead of reading the list.
    const FLAGS_SRC = readFileSync(new URL('./e2e/notice-flags.js', here), 'utf8');
    const FLAGS_LIST = /export const CALENDAR_NOTICE_FLAGS = Object\.freeze\(\[([\s\S]*?)\]\);/.exec(FLAGS_SRC)?.[1] ?? '';
    const HELPERS = readFileSync(new URL('./e2e/helpers.js', here), 'utf8');
    test('e2e/notice-flags.js lists every notice key once, in CALENDAR_NOTICE_FLAGS', () => {
        assert.ok(FLAGS_LIST, 'CALENDAR_NOTICE_FLAGS is not where this test reads it');
        const missing = KEYS.filter(k => !new RegExp(`['"]${k}['"]`).test(FLAGS_LIST));
        assert.deepEqual(missing, [], `CALENDAR_NOTICE_FLAGS (e2e/notice-flags.js) must list ${missing.join(', ')}, or the notice opens over every journey in its window`);
        assert.match(FLAGS_SRC, /export const NOTICE_FLAGS = Object\.freeze\(\[\.\.\.CALENDAR_NOTICE_FLAGS,/, 'NOTICE_FLAGS must carry every Calendar key');
    });
    test('every seeder in e2e/helpers.js writes the whole list, and suppressCalendarNotices the Calendar\'s', () => {
        const LIST = { seedSession: 'NOTICE_FLAGS', seedSessionOnce: 'NOTICE_FLAGS', seedMember: 'NOTICE_FLAGS',
            seedMemberSession: 'NOTICE_FLAGS', seedCalendarMember: 'NOTICE_FLAGS', suppressCalendarNotices: 'CALENDAR_NOTICE_FLAGS' };
        for (const [fn, list] of Object.entries(LIST)) {
            const at = HELPERS.indexOf(`export function ${fn}(`);
            assert.ok(at >= 0, `${fn} is not in e2e/helpers.js`);
            const body = HELPERS.slice(at, HELPERS.indexOf('\n}\n', at));
            assert.ok(body.includes(`[...${list}]`), `${fn} must hand its init script [...${list}]`);
        }
    });
    // The other seeders outside helpers.js read the list too, and spell no key of their own.
    const SEEDERS = {
        'e2e/visual-harness.js': readFileSync(new URL('./e2e/visual-harness.js', here), 'utf8'),
        'e2e/calendar-access.spec.js': readFileSync(new URL('./e2e/calendar-access.spec.js', here), 'utf8'),  // heldSessionWithReset
    };
    test('the scan is reading real keys', () => {
        assert.ok(KEYS.length >= 3, `found ${KEYS.length} DONE_KEYs in calendar-notices.js`);
        assert.equal(new Set(KEYS).size, KEYS.length, 'no two notices share a key');
        assert.ok(KEYS.every(k => /^myb_notice_[a-z0-9_]+_done$/.test(k)), KEYS.join(', '));
    });
    for (const [file, text] of Object.entries(SEEDERS)) {
        test(`${file} reads NOTICE_FLAGS and sets no notice key of its own`, () => {
            assert.match(text, /import \{[^}]*\bNOTICE_FLAGS\b[^}]*\} from '\.\/notice-flags\.js'/, `${file} must import NOTICE_FLAGS`);
            assert.ok(text.includes('[...NOTICE_FLAGS'), `${file} must hand an init script [...NOTICE_FLAGS]`);
            const spelled = KEYS.filter(k => new RegExp(`setItem\\(['"]${k}['"]|['"]${k}['"]\\s*:`).test(text));
            assert.deepEqual(spelled, [], `${file} spells ${spelled.join(', ')} itself — read the list instead`);
        });
    }
});

describe('10 · every section a notice archives under has its colour in App Notices (v25.00)', async () => {
    // The drawer's App Notices list colours each notice's section chip from `SECTION_MODS`
    // (nav-destinations.js). A section missing there falls back to the neutral grey — which is how both
    // Trains notices, the first of their section, arrived uncoloured. Read from EVERY file that archives
    // a notice, found by searching the tree for the call, so the next page's first notice joins this
    // contract by existing rather than by somebody remembering to list its file here.
    const here = new URL('.', REPO_ROOT_URL);
    const { readdirSync } = await import('node:fs');
    const { SECTION_MODS } = await import('../nav-destinations.js');
    // A file that archives, or one that holds the records another files (timetable-notice-words.js, 9 Dec 2026).
    const ARCHIVERS = readdirSync(here).filter(f => f.endsWith('.js') && f !== 'notice-archive.js')
        .filter(f => /\barchiveNotice\(|_RECORD = \{[^}]*?section:/s.test(readFileSync(new URL(`./${f}`, here), 'utf8')));
    const sections = new Set(ARCHIVERS.flatMap(f =>
        [...readFileSync(new URL(`./${f}`, here), 'utf8').matchAll(/(?:archiveNotice\(\{|_RECORD = \{)[^}]*?section:\s*'([^']+)'/gs)].map(m => m[1])));
    // App Notices' colours: Satin's, in the block that closes shared-cards.css, since the shared layer's move to Satin only
    // (docs/SATIN_ONLY_PLAN.md 2.10) took today's out of shared-nav.css. A colour on every page class, or a page shows grey.
    const css = readFileSync(new URL('./shared-cards.css', here), 'utf8');
    test('the scan is reading real sections, from the files that archive', () => {
        for (const f of ['calendar-notices.js', 'paycalc-lightboxes.js', 'link-designer-orientation.js']) assert.ok(ARCHIVERS.includes(f), `${f} archives a notice: ${ARCHIVERS}`);
        assert.ok(sections.has('Trains') && sections.has('Pay'), [...sections].join(', '));
        assert.equal(SECTION_MODS.Pay, 'pay');
    });
    test('each one (bar "General", deliberately neutral) has a SECTION_MODS entry and a colour', () => {
        const missing = [...sections].filter(s => s !== 'General').filter(s => {
            const mod = SECTION_MODS[s];
            return !mod || !['satinpage', 'satinadmin'].every(b =>
                new RegExp(`body\\.${b} \\.notices-item-section--${mod}(?![\\w-])[^{}]*\\{[^}]*color:`).test(css));
        });
        assert.deepEqual(missing, [], `App Notices would show ${missing.join(', ')} in the neutral grey`);
    });
});

describe('11 · the New link notice: only where the page would let them in, after the install notice — the result, Balanced V6, from 8 Dec 2026 for two weeks (v25.61; the vote notices, v26.90 and 4 Dec 2026; the result, 6 Dec 2026)', () => {
    // Owner, 9 Nov 2026: "a third in sequence on calendar advertising the new links page with a description and link
    // to that page, but only for those who can view that page." Replaced on 26 Nov by the vote notice, on 4 Dec by "vote
    // now", and on 8 Dec 2026 by the result (owner, 6 Dec 2026: "Calendar notice"), each in the same place, for the same
    // people, on a new key. Organised by what a wrong answer costs. Shown to somebody the page turns away, it advertises a
    // door that is shut to them. Waiting for the install notice where that notice is never coming, it reaches nobody at a
    // desk — the managers it is partly for are mostly at a desk. Sharing a visit with another notice breaks the
    // one-at-a-time the owner asked for. Flagged where it was refused, the device that should see it never does. And words
    // that say the choice is still to come, or name another design, tell colleagues something untrue.
    const NL     = /** @type {{ overlay: string, audience: string, follows: string|null, followsInstall: string|null, starts: number|null }} */ (NOTICES.find(n => n.overlay === 'newlinkNoticeLb'));
    const INST   = /** @type {{ overlay: string }} */ (NOTICES.find(n => n.overlay === 'installNoticeLb'));
    const DONE   = DONE_KEY_OF(NL);
    const IIFE   = IIFE_OF('newlinkNoticeLb');
    const LIVE   = new Date(2026, 11, 9, 9, 0).getTime();    // the day after its posting
    const opened = () => /** @type {any} */ (_openedViaHelper.find(lb => lb._cfg.overlay.id === NL.overlay));

    /** Somebody on the roster who fits — FOUND rather than named, so a leaver cannot quietly turn one case into
     *  another (the test audit's lesson: S. Stewart's leaving made a manager case a second "not on the roster" one). */
    function someone(/** @type {string} */ what, /** @type {(m: any) => boolean} */ fits) {
        const m = teamMembers.find(x => !x.hidden && fits(x));
        assert.ok(m, `the roster has no ${what}`);
        return /** @type {any} */ (m).name;
    }
    const roles = (/** @type {string} */ n) => [...CONFIG.ADMIN_NAMES, ...(CONFIG.MANAGER_NAMES || []), ...(CONFIG.NEWLINK_PREVIEW || [])].includes(n);
    const NORMAL_CEA = someone('CEA on a normal contract outside every role list', m => m.role === 'CEA' && !m.bilingualContract && !m.managerOnly && !roles(m.name));
    const BILINGUAL  = someone('CEA on a bilingual contract', m => m.role === 'CEA' && m.bilingualContract && !roles(m.name));
    const DISPATCHER = someone('Dispatcher', m => m.role === 'Dispatcher' && !roles(m.name));
    const MANAGER    = /** @type {string} */ ((CONFIG.MANAGER_NAMES || [])[0]);

    /** A colleague's desktop: nothing to install there, so nothing to wait for. */
    const DESK = { accessType: /** @type {const} */ ('named'), session: { name: NORMAL_CEA }, route: null,
                   present: [NL.overlay, 'newlinkNoticeGo'] };

    test('in the matrix, members only, its own key, no snooze, two weeks from 8 Dec 2026, behind the REAL install key, wired where "vote now" was', () => {
        assert.ok(NL, 'found by the same pattern as every other notice');
        assert.equal(NL.audience, 'members', 'the page is signed-in only');
        assert.equal(DONE, 'myb_notice_newlink_result_2026_done', 'a NEW key: "vote now"\'s would hide this from all who closed that one');
        assert.doesNotMatch(IIFE, /SNOOZE_KEY/, 'a one-off declares no snooze');
        assert.equal(NL.starts, new Date(2026, 11, 8).getTime(), 'STARTS is its posting day, read from the source');
        assert.match(IIFE, /Date\.now\(\) < STARTS\.getTime\(\)\) return;/, 'an early device is left unflagged, not dismissed');
        assert.match(IIFE, /const POSTED\s*=\s*'8 Dec 2026'/);
        assert.match(IIFE, /const DAYS\s*=\s*14;/, 'two weeks (owner, 6 Dec 2026)');
        assert.match(IIFE, /if \(isNoticeExpired\(POSTED, DAYS\)\) \{ lsSet\(DONE_KEY, '1'\); return; \}/, 'past it at wiring: flagged, shown nothing');
        assert.match(IIFE, /\(\) => !isNoticeExpired\(POSTED, DAYS\) &&/, 'and asked again once access is decided');
        assert.doesNotMatch(SOURCE, /const FOLLOWS\w* = 'myb_notice_newlink_vote_open_2026_done'/, '"vote now" is retired: nothing follows its key');
        assert.doesNotMatch(SOURCE, /myb_notice_newlink_vote_open_2026_done:/, '…so FOLLOWED_ENDS keeps no end for it');
        assert.doesNotMatch(SOURCE, /const FOLLOWS\w* = 'myb_notice_newlink_result_2026_done'/, 'and nothing waits for this one');
        assert.equal(NL.follows, null, 'it waits for nothing unconditionally — a desk never gets the install notice');
        assert.equal(NL.followsInstall, DONE_KEY_OF(INST));
        assert.match(IIFE, /canOpenNewlink\(getSession\(\)\?\.name\)/);
        assert.match(SOURCE, /import \{[^}]*\bcanOpenNewlink\b[^}]*\} from '\.\/auth-policy\.js'/);
        const after = NOTICES.slice(NOTICES.findIndex(n => n.overlay === NL.overlay) + 1).map(n => n.overlay);
        assert.deepEqual(after, ['teamNoticeLb', 'selectorNoticeLb', 'historyNoticeLb', 'greatCentralNoticeLb', 'beatlesNoticeLb', 'watkinNoticeLb', 'closureNoticeLb', 'revampNoticeLb', 'platformsNoticeLb', 'westHampsteadNoticeLb', 'bankJobNoticeLb', 'shooterNoticeLb', 'evergreenNoticeLb', 'carolNoticeLb'], 'wired before the fourteen that follow it, as "vote now" was');
    });

    test('before 8 Dec 2026 nothing in the matrix is about it — it gets its rows here instead', () => {
        assert.equal(due(NL), false, 'the pinned clock (22 Oct) is before its posting day');
        assert.equal(roles(NORMAL_CEA) || BILINGUAL === NORMAL_CEA, false, 'precondition: three different people, none on a role list');
        assert.equal(rosterRole(DISPATCHER), 'Dispatcher');
        assert.ok(MANAGER, 'precondition: the roster still names a manager');
    });

    test('on a colleague\'s desktop the day after its posting it opens — and nothing is flagged yet', async () => {
        mock.timers.setTime(LIVE);
        await wire(DESK);
        await settleAccess();
        assert.ok(opened());
        assert.deepEqual(_writes, []);
    });

    test('it opens for EXACTLY the people the page lets in — every name on the roster, asked as the page asks', async () => {
        const { canOpenNewlink } = await import('../auth-policy.js');
        const wrong = [];
        for (const m of teamMembers.filter(x => !x.hidden)) {
            mock.timers.setTime(LIVE);
            await wire({ ...DESK, session: { name: m.name } });
            await settleAccess();
            if (!!opened() !== canOpenNewlink(m.name)) wrong.push(`${m.name}: ${opened() ? 'told' : 'not told'}`);
            if (!opened() && _writes.length) wrong.push(`${m.name}: refused AND flagged`);
        }
        assert.deepEqual(wrong, []);
    });

    test('not for a CEA on a bilingual contract, nor a Dispatcher — and NOT flagged for either', async () => {
        for (const name of [BILINGUAL, DISPATCHER]) {
            mock.timers.setTime(LIVE);
            await wire({ ...DESK, session: { name } });
            await settleAccess();
            assert.equal(opened(), undefined, `${name} is turned away by the page, so is not told about it`);
            assert.deepEqual(_writes, [], `${name}'s device is left unflagged`);
        }
    });

    test('a manager is told — the page is theirs too', async () => {
        mock.timers.setTime(LIVE);
        await wire({ ...DESK, session: { name: MANAGER } });
        await settleAccess();
        assert.ok(opened(), `${MANAGER} is a manager, and the page opened to the managers at v25.60`);
    });

    test('on a phone browser it waits for the install notice — and is NOT flagged; the load after that is answered, it opens', async () => {
        mock.timers.setTime(LIVE);
        await wire({ ...DESK, route: { how: 'menu', mirror: false } });
        await settleAccess();
        assert.equal(opened(), undefined);
        assert.deepEqual(_writes, []);
        await wire({ ...DESK, route: { how: 'ios', mirror: false }, store: { [DONE_KEY_OF(INST)]: '1' } });
        await settleAccess();
        assert.ok(opened());
    });

    test('the evening before its posting day: not opened, and NOT flagged, so the same device sees it on the day', async () => {
        mock.timers.setTime(new Date(2026, 11, 7, 21, 0).getTime());
        await wire(DESK);
        await settleAccess();
        assert.equal(opened(), undefined);
        assert.deepEqual(_writes.filter(([k]) => k === DONE), []);
    });

    /** The real end, as `isNoticeExpired` counts it: midnight at the end of 21 December, fourteen days on. */
    const PAST_END = (/** @type {string} */ day, /** @type {number} */ days) =>
        day === '8 Dec 2026' && days === 14 && Date.now() >= new Date(2026, 11, 22).getTime();

    test('late on 21 December it is still offered', async () => {
        mock.timers.setTime(new Date(2026, 11, 21, 23, 30).getTime());
        await wire({ ...DESK, expired: PAST_END });
        await settleAccess();
        assert.ok(opened());
    });

    test('on a Calendar loaded before its end whose access is decided after it (a slow sign-in), it is not offered — and not flagged', async () => {
        mock.timers.setTime(new Date(2026, 11, 21, 23, 59).getTime());
        await wire({ ...DESK, expired: PAST_END });
        mock.timers.setTime(new Date(2026, 11, 22, 0, 1).getTime());
        await settleAccess();
        assert.equal(opened(), undefined, 'asked again once access is decided');
        assert.deepEqual(_writes, []);
    });

    test('once expired, a device that never saw it is flagged and shown nothing', async () => {
        mock.timers.setTime(new Date(2026, 11, 22, 9, 0).getTime());
        await wire({ ...DESK, expired: PAST_END });
        await settleAccess();
        assert.equal(opened(), undefined);
        assert.ok(_writes.some(([k, v]) => k === DONE && v === '1'), 'flagged done without being shown');
    });

    test('every dismissal marks it done, and it is archived on OPEN under its own section', async () => {
        mock.timers.setTime(LIVE);
        await wire(DESK);
        await settleAccess();
        const lb = opened();
        assert.ok(lb);
        const click = { type: 'click', button: 0 };
        _listeners.get('newlinkNoticeGo:click')?.(click);
        assert.deepEqual(_writes, [[DONE, '1']], 'the link marks it done before the page is left');
        assert.equal(_followed.length, 1, 'the link was left to the browser, which leaves a dead step in Back');
        assert.equal(_followed[0].lb, lb, 'handed over with its OWN notice, whose entry it replaces');
        _writes = [];
        lb._cfg.onClose();
        assert.deepEqual(_writes, [[DONE, '1']], 'so does a close');
        lb._cfg.onOpen();
        const filed = _archived.find(n => n.id === 'newlink-result-2026');
        assert.ok(filed, 'archived on OPEN, before the link can take the member away');
        assert.equal(filed.section, 'New CEA Link', 'filed under the page it is about — coloured in App Notices (block 10)');
    });

    test('its words name the design the page names, the month the link starts, and the real pill — and nothing that dates', async () => {
        const here = new URL('.', REPO_ROOT_URL);
        const html = readFileSync(new URL('./index.html', here), 'utf8');
        const block = html.slice(html.indexOf('id="newlinkNoticeLb"'), html.indexOf('<!--', html.indexOf('id="newlinkNoticeLb"')));
        const text = block.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&rarr;/g, '→').replace(/\s+/g, ' ');
        // The design is the page's own setting (a test may import it; the Calendar may not — newlink-boundary.test.mjs), so
        // the notice and the page cannot name two different designs.
        const { CHOSEN, STARTS, chosenProposal } = await import('../newlink-config.js');
        assert.ok(CHOSEN, 'premise: the page names the chosen design');
        assert.match(text, new RegExp(`The new CEA link: ${CHOSEN} `), 'its title names it');
        assert.match(text, new RegExp(`${CHOSEN} has been chosen as the new CEA link\\.`));
        const [y, mo] = String(STARTS).split('-').map(Number);
        const month = new Date(y, mo - 1, 1).toLocaleString('en-GB', { month: 'long' });
        assert.match(text, new RegExp(`It starts in ${month} ${y}, and until then you work today’s link\\.`), 'the start month is the page\'s');
        assert.ok(block.includes(`href="./newlink.html?weeks=${chosenProposal()?.code}"`), 'its link opens the chosen design\'s weeks');
        const { NAV_PAGES } = await import('../nav-destinations.js');
        const pill = /** @type {any} */ (NAV_PAGES.find(p => p.id === 'newlink'));
        assert.ok(text.includes(`then ${pill.label}`), `the menu route names the pill as the drawer labels it: ${pill.label}`);
        assert.ok(block.includes(`<div class="notice-badge notice-badge--newlink">${pill.label}</div>`), 'the badge is the pill, word for word');
        assert.match(text, /Who starts on which week is decided later\./);
        // Nothing about how the vote was run, nor any other design, nor an exclamation mark.
        const prose = (block.match(/<p class="notice-body">[\s\S]*?<\/p>/g) ?? []).join(' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ');
        assert.doesNotMatch(prose, /\bvot(?:e|ed|ing)\b|ballot|\bwon\b|\bwinner\b|\badmin\b/i);
        const others = ['Balanced V6', 'Level Crossing', 'Middle Ground'].filter(n => n !== CHOSEN);
        for (const o of others) assert.ok(!text.includes(o), `it names no other design: ${o}`);
        assert.doesNotMatch(text, /!/, 'calm: no exclamation marks');
        // App Notices keeps the record for 180 days, long after the link has started.
        mock.timers.setTime(LIVE);
        await wire(DESK);
        await settleAccess();
        opened()?._cfg.onOpen();
        const filed = _archived.find(n => n.id === 'newlink-result-2026');
        assert.ok(filed, 'premise: it was archived');
        assert.ok(filed.title.includes(CHOSEN) && filed.body.startsWith(`${CHOSEN} was chosen`), 'the record names it too');
        assert.doesNotMatch(filed.title + filed.body, /\bsoon\b|\bnow\b|\bnew\b(?!\sCEA\slink)|starts (on|in) |\bvot/i, 'the record says what stays true after the link has started');
    });
});

describe('12 · a follower never waits on a retired notice\'s code (16 Nov 2026)', () => {
    // A follower waited for the followed notice's done flag ALONE, and only that notice's own IIFE sets it — on
    // a dismissal, or as it reaches its expiry branch. The monthly cleanup deletes a notice's markup and code 180
    // days after posting; from then a device that had never answered it would never get the flag, and the
    // notice behind it would wait for ever. The followed notice's END now stands in for its flag
    // (`FOLLOWED_ENDS`), and outlives its code.
    const ENDS = Object.fromEntries([...(/const FOLLOWED_ENDS = \{([\s\S]*?)\n\};/.exec(SOURCE)?.[1] ?? '')
        .matchAll(/(myb_\w+_done):\s*\[([^,\]]+),\s*(\d+(?:\.\d+)?)\]/g)].map(m => [m[1], [m[2].trim(), Number(m[3])]]));
    /** A number, or a constant naming one (`UNTIL_18_00`), read from the notice's own IIFE. @param {string} scope @param {string} expr */
    const days = (scope, expr) => /^[\d.]+$/.test(expr) ? Number(expr)
        : Number(new RegExp(`const ${expr}\\s*=\\s*([\\d.]+);`).exec(scope)?.[1] ?? NaN);
    /** A constant's string value, read from the notice's own IIFE first and the module second. @param {string} scope @param {string} expr */
    const value = (scope, expr) => {
        if (/^'[^']*'$/.test(expr)) return expr.slice(1, -1);
        const re = new RegExp(`const ${expr}\\s*=\\s*'([^']+)'`);
        return re.exec(scope)?.[1] ?? re.exec(SOURCE)?.[1] ?? null;
    };
    const TV = /** @type {{ overlay: string }} */ (NOTICES.find(n => n.overlay === 'teamNoticeLb'));
    const SOON_KEY = /** @type {string} */ (FOLLOWS_OF('teamNoticeLb'));
    /** Past the end of 12 December, and nothing else: the timetable notice is over, the Team View notice is not. */
    const PAST_THE_TIMETABLE = (/** @type {string} */ day, /** @type {number} */ days) => day === '12 Dec 2026' && days === 1;
    const opened = () => _openedViaHelper.some(lb => lb._cfg.overlay.id === TV.overlay);
    /** A member's desk on 14 December, the timetable notice's markup gone — RETIRED as the cleanup retires one. */
    const DEC_14 = { accessType: /** @type {const} */ ('named'), route: null, present: [TV.overlay, 'teamNoticeShow', 'teamViewBtn'] };

    test('every key a live notice follows has an end recorded', () => {
        const followed = new Set(NOTICES.flatMap(n => [n.follows, n.followsPay, n.followsInstall, n.followsNewlink, n.followsTeam, n.followsSelector]).filter(Boolean));
        assert.ok(followed.size > 0, 'guard: some notice follows another');
        for (const key of followed) assert.ok(ENDS[/** @type {string} */ (key)], `${key} is followed and has no end in FOLLOWED_ENDS`);
    });

    test('each recorded end is the one the live notice itself expires on', () => {
        let checked = 0;
        for (const n of NOTICES) {
            const end = ENDS[DONE_KEY_OF(n)];
            if (!end) continue;
            if (n.plain) {   // a row ends with the whole of its `lastDay`: the engine's `isNoticeExpired(n.lastDay, 1)`
                assert.deepEqual([n.plain.lastDay, 1], [value('', end[0]), end[1]], `${n.overlay}: FOLLOWED_ENDS says a follower may stop waiting on a different day from the one the notice ends`);
                checked++;
                continue;
            }
            const scope = IIFE_OF(n.overlay);
            const own = /isNoticeExpired\((\w+|'[^']*'),\s*(\w+|[\d.]+)\)/.exec(scope);
            assert.ok(own, `${n.overlay} declares no expiry`);
            assert.deepEqual([value(scope, own[1]), days(scope, own[2])], [value(scope, end[0]), end[1]],
                `${n.overlay}: FOLLOWED_ENDS says a follower may stop waiting on a different day from the one the notice ends`);
            checked++;
        }
        assert.ok(checked >= 2, `guard: only ${checked} live notices were held to their end`);
    });

    test('with the followed notice RETIRED — markup gone, flag never set — the follower still comes once its end has passed', async () => {
        assert.equal(SOON_KEY, 'myb_notice_timetable_soon_2026_done', 'premise: the Team View notice follows the timetable notice');
        mock.timers.setTime(new Date(2026, 11, 14, 9, 0).getTime());
        await wire({ ...DEC_14, expired: PAST_THE_TIMETABLE });
        await settleAccess();
        assert.ok(opened(), 'the Team View notice waited for a flag only a deleted notice could set');
        assert.deepEqual(_writes, [], 'nothing flagged on the retired notice\'s behalf, and nothing on its own until answered');
    });

    test('…but while the followed notice could still be offered, its flag is still what the follower waits for', async () => {
        mock.timers.setTime(new Date(2026, 11, 14, 9, 0).getTime());
        await wire({ ...DEC_14, expired: false });
        await settleAccess();
        assert.equal(opened(), false);
        await wire({ ...DEC_14, expired: false, store: { [SOON_KEY]: '1' } });
        await settleAccess();
        assert.ok(opened(), 'premise: with the flag it opens');
    });
});

// ── A NOTICE'S LINK LEAVES NO DEAD STEP IN BACK (18 Nov 2026) ─────────────────────────────────────────────
// A notice's call to action was a plain <a href> whose listener only answered the notice, so the page it opened
// stacked on top of the notice's own history entry, and one Back from there landed on a step of the Calendar that
// nothing answered. Every link is wired through `_wireNoticeLink` now, which hands the click to `followLinkOutOf`
// (overlay.js: replace that entry with the page — overlay-history.test.mjs drives it). Read from the MARKUP, so a
// notice added later is held to it; the browser journey is e2e/calendar-notices.spec.js.
//
// …AND A LINK OUT OF THE APP IS THE OTHER SHAPE, HELD AS A RULE (the history notice, 2 Dec 2026). Its article and its
// BBC programme are not the app's pages: they open in a NEW tab, and the Calendar stays where it is. Replacing the
// notice's entry would navigate this tab away; leaving it to `followLinkOutOf` would leave the notice open, unanswered,
// over the Calendar the member comes back to. So every link in a notice is exactly one of:
//   · IN THE APP (a relative address, or one of the app's own two): no target, wired through `_wireNoticeLink`, which
//     replaces the notice's entry with the page;
//   · OUT OF THE APP (any other https host): `target="_blank"` with `rel="noopener"`, and — when it answers the notice
//     — wired through the same `_wireNoticeLink`, which then answers AND closes it and leaves the click to the browser.
//     One with no id is a photo CREDIT: attribution, not an answer, so it sits in `.notice-photo-credit`, opens its
//     tab and leaves the notice as it was.
describe('13 · every notice\'s link replaces the notice\'s history entry — or, out of the app, opens a new tab and leaves the Calendar where it is', () => {
    const page = readFileSync(new URL('./index.html', REPO_ROOT_URL), 'utf8');
    const blocks = [...page.matchAll(/<div id="(\w+NoticeLb)"[\s\S]*?\n {4}<\/div>\n/g)].map(m => ({ overlay: m[1], html: m[0] }));
    /** The app's own two addresses: the main one and the GitHub Pages copy. */
    const APP_HOSTS = new Set(['myb-roster.web.app', 'garethdavidmiller.github.io']);
    const attr = (/** @type {string} */ tag, /** @type {string} */ name) => new RegExp(`\\b${name}="([^"]*)"`).exec(tag)?.[1] ?? null;
    const anchors = blocks.flatMap(b => {
        const credits = [...b.html.matchAll(/<figcaption class="notice-photo-credit">([\s\S]*?)<\/figcaption>/g)].map(m => m[1]).join('');
        return [...b.html.matchAll(/<a\b[^>]*>/g)].map(m => ({ overlay: b.overlay, tag: m[0], id: attr(m[0], 'id'), href: attr(m[0], 'href') ?? '',
            target: attr(m[0], 'target'), rel: attr(m[0], 'rel'), inCredit: credits.includes(m[0]) }));
    });
    const outOfApp = (/** @type {string} */ href) => /^https?:\/\//.test(href) && !APP_HOSTS.has(new URL(href).host);
    const links = anchors.filter(a => a.id).map(a => /** @type {string} */ (a.id));

    test('premise: the notices carry links, in the app and out of it', () => {
        assert.ok(blocks.length >= 5, `index.html: found ${blocks.length} notices`);
        assert.ok(links.length >= 2, `index.html: found ${links.length} notice links`);
        assert.ok(anchors.some(a => !outOfApp(a.href)) && anchors.some(a => outOfApp(a.href)), 'both shapes are on the page');
    });
    for (const id of links) {
        test(`#${id} is wired through _wireNoticeLink, with its own notice`, () => {
            // By hand, or among a plain notice's `links`, which the engine hands to the same helper (block 24).
            const byHand = new RegExp(`_wireNoticeLink\\('${id}', lb, \\w+\\);`).test(SOURCE);
            const asRow = NOTICES.filter(n => n.plain?.links?.includes(id));
            assert.ok(byHand || asRow.length === 1, `#${id} is not wired through the one helper`);
            if (asRow.length) assert.equal(asRow[0].overlay, page.slice(0, page.indexOf(`id="${id}"`)).match(/<div id="(\w+NoticeLb)"/g)?.at(-1)?.slice(9, -1), `#${id} is listed under its own notice`);
        });
    }
    test('no notice wires its link by hand', () => {
        for (const id of links) {
            assert.doesNotMatch(SOURCE, new RegExp(`'${id}'\\)\\?\\.addEventListener\\(`), `#${id} is wired by hand: a hand-wired link is left to the browser`);
        }
    });
    test('a link opens a NEW tab exactly when it leaves the app, and then with rel="noopener"', () => {
        for (const a of anchors) {
            if (outOfApp(a.href)) {
                assert.equal(a.target, '_blank', `${a.overlay}: ${a.href} leaves the app in THIS tab — the Calendar would be gone`);
                assert.match(a.rel ?? '', /\bnoopener\b/, `${a.overlay}: ${a.href} opens a tab that could reach back into the app`);
            } else {
                assert.equal(a.target, null, `${a.overlay}: ${a.href} is the app's own page — it opens in place, replacing the notice's entry`);
            }
        }
    });
    test('a link with no id is a photo credit, and only that', () => {
        for (const a of anchors.filter(x => !x.id)) {
            assert.ok(a.inCredit, `${a.overlay}: ${a.href} is neither wired nor a credit — pressed, nothing would answer the notice`);
            assert.ok(outOfApp(a.href), `${a.overlay}: a credit links out of the app`);
        }
    });

    test('the helper\'s two shapes, driven: out of the app it answers, CLOSES and leaves the click to the browser; in the app it hands the click to followLinkOutOf', async () => {
        const HIST = /** @type {{ overlay: string }} */ (NOTICES.find(n => n.overlay === 'historyNoticeLb'));
        const SEL  = /** @type {{ overlay: string }} */ (NOTICES.find(n => n.overlay === 'selectorNoticeLb'));
        const out = anchors.filter(a => a.overlay === HIST.overlay && a.id).map(a => /** @type {string} */ (a.id));
        assert.deepEqual(out, ['historyNoticeListen', 'historyNoticeGo'], 'premise: the history notice\'s two answering links');
        mock.timers.setTime(new Date(2026, 11, 3, 9, 0).getTime());
        const before = [HIST.follows, HIST.followsTeam, HIST.followsSelector].map(k => [/** @type {string} */ (k), '1']);
        const wireIt = () => wire({ accessType: 'named', route: null, store: Object.fromEntries(before),
                                    present: [HIST.overlay, ...out] });
        for (const id of out) {
            await wireIt();
            await settleAccess();
            assert.ok(_openedViaHelper.some(x => x._cfg.overlay.id === HIST.overlay), 'premise: the notice opened');
            document.getElementById(id).target = '_blank';   // as the markup has it
            let prevented = 0;
            _listeners.get(`${id}:click`)?.({ preventDefault() { prevented++; } });
            assert.deepEqual(_writes, [[DONE_KEY_OF(HIST), '1']], `#${id} answers the notice`);
            assert.deepEqual(_closed, [HIST.overlay], `#${id} closes it — nothing else would, as the Calendar stays`);
            assert.equal(_followed.length, 0, `#${id} is not handed to followLinkOutOf: this tab is going nowhere`);
            assert.equal(prevented, 0, `#${id}: the click is the browser's, so the new tab opens from the member's own tap`);
        }
        // The same helper, the same link, made an in-app one: handed over, and the helper closes nothing itself.
        await wireIt();
        await settleAccess();
        document.getElementById('historyNoticeGo').target = '';
        _listeners.get('historyNoticeGo:click')?.({ preventDefault() {} });
        assert.equal(_followed.length, 1, 'an in-app link replaces the notice\'s entry with its page');
        assert.deepEqual(_closed, [], '…which closes the notice as part of the replace, never here');
    });
});

describe('14 · where storage will not keep a flag, no notice opens — and archived words are corrected (App Notices review, 24 Nov 2026)', () => {
    // A storage that fails every write silently (Safari with every cookie blocked, a full quota) never kept a done flag,
    // so each "one-time" notice opened on every load. And App Notices lists a record for 180 days, longer than some of
    // their words stay true: the records are corrected on every load, whether or not the notice is still offered.
    test('no storage: nothing is wired, opened or written', async () => {
        mock.timers.setTime(LIVE_DAY);
        await wire({ accessType: 'named', storageWorks: false });
        await settleAccess();
        assert.deepEqual(_openedViaHelper, [], 'not one notice opened');
        assert.deepEqual(_writes, [], 'and nothing written');
    });
    test('the control: with storage, the same device gets its notice', async () => {
        mock.timers.setTime(LIVE_DAY);
        await wire({ accessType: 'named' });
        await settleAccess();
        assert.ok(_openedViaHelper.length > 0, 'a notice opened');
    });
    test('every load corrects the eight records whose words went out of date — with or without storage', async () => {
        for (const storageWorks of [true, false]) {
            await wire({ accessType: 'named', storageWorks, store: { myb_notice_timetable_soon_2026_done: '1', myb_notice_newlink_vote_2026_done: '1' } });
            assert.deepEqual(_revised.map(r => r.id).sort(), ['great-central-2026', 'newlink-2026', 'newlink-vote-2026', 'newlink-vote-open-2026', 'team-view-2026', 'timetable-countdown-2026', 'timetable-launch-2026', 'timetable-soon-2026']);
            for (const r of _revised) {
                // "built in 1899": the Great Central record's first day; the notice itself says Marylebone OPENED then.
                // "above your calendar": where 👥 Team was in today's design only; the record is read in either (v28.77).
                assert.doesNotMatch(r.title + r.body, /\bstarts on Sunday|Nothing is decided|built in 1899|Five days|above your calendar/, `${r.id} still says what will stop being true`);
            }
        }
    });
    test('every menu route a record or a notice names is a drawer pill as it is labelled NOW', async () => {
        // A pill renamed (v27.15: "🔁 New link" → "🔁 New CEA Link") left App Notices sending members to a pill
        // the drawer no longer shows. Read from what the page really revises and files, and from the notices' markup.
        const { NAV_PAGES } = await import('../nav-destinations.js');
        const labels = new Set(NAV_PAGES.map(p => p.label));
        await wire({ accessType: 'named', store: { myb_notice_timetable_soon_2026_done: '1', myb_notice_newlink_vote_2026_done: '1' } });
        const plain = (/** @type {string} */ t) => t.replace(/\u00a0|&nbsp;/g, ' ');
        const routes = (/** @type {string} */ t) => [...plain(t).matchAll(/☰ then ([^.<]+)\./g)].map(m => m[1].trim());
        const html = readFileSync(new URL('./index.html', REPO_ROOT_URL), 'utf8');
        const found = [..._revised.flatMap(r => routes(r.body)), ...routes(html)];
        assert.ok(found.includes('🔁 New CEA Link'), 'premise: the New link records name their route');
        assert.ok(_revised.some(r => r.id === 'newlink-vote-2026'), 'premise: the vote record is revised');
        for (const route of found) assert.ok(labels.has(route), `"☰ then ${route}" names no pill in the drawer`);
    });
    test('the record a notice files is the record it corrects', async () => {
        mock.timers.setTime(LIVE_DAY);
        await wire({ accessType: 'named', present: ['timetableSoonNoticeLb'], store: { myb_notice_install_app_2026_done: '1', myb_notice_newlink_vote_open_2026_done: '1' } });
        await settleAccess();
        const lb = /** @type {any} */ (_openedViaHelper.find(l => l._cfg.overlay.id === 'timetableSoonNoticeLb'));
        assert.ok(lb, 'premise: the timetable notice opened');
        lb._cfg.onOpen();
        const filed = _archived.find(n => n.id === 'timetable-soon-2026');
        assert.deepEqual(filed, _revised.find(n => n.id === 'timetable-soon-2026'));
    });
});

describe('15 · the GitHub Pages copy closes at the end of Thursday 17 December: only on the mirror, first, on EVERY Calendar load on the 16th and 17th', () => {
    // Owner, 26 Nov 2026: "a sequential app notice on calendar" for those still on the GitHub Pages copy — reinstall
    // from the main address, and how to move their pay data. Re-posted 9 Dec 2026 with the closing month (January). 16
    // Dec 2026: "replace that with a warning that this version of the app will close tomorrow with how to migrate along
    // with their pay data. The tomorrow part needs to add a sense of urgency"; asked whether it really closes: "Yes, close
    // 17 Dec"; then "The app notice must appear every calendar open today for those affected". Organised by what a wrong
    // answer costs: shown on the main address it tells somebody already there to move; missing a desk or the installed
    // app on the mirror misses the stragglers it is for; marked seen by a close, it stops coming before they have moved;
    // "tomorrow" on the Thursday is false; on an old key, everyone who closed the January notice would never see it.
    const MV   = /** @type {{ overlay: string, audience: string, follows: string|null, followsInstall: string|null, starts: number|null }} */ (NOTICES.find(n => n.overlay === 'moveNoticeLb'));
    const SOON = /** @type {{ overlay: string }} */ (NOTICES.find(n => n.overlay === 'timetableSoonNoticeLb'));
    const INST = /** @type {{ overlay: string }} */ (NOTICES.find(n => n.overlay === 'installNoticeLb'));
    const DONE = DONE_KEY_OF(MV);
    const IIFE = IIFE_OF('moveNoticeLb');
    const at = (/** @type {number} */ day, h = 9, m = 0) => mock.timers.setTime(new Date(2026, 11, day, h, m).getTime());
    const opened = () => /** @type {any} */ (_openedViaHelper.find(lb => lb._cfg.overlay.id === MV.overlay));
    /** The October notices ended (the timetable notices are over by the days these tests run on). */
    const AFTER_TIMETABLE = {};
    const WORDS = ['moveNoticeTitle', 'moveNoticeWhen', 'moveNoticeAfter'];
    const ON_MIRROR = { accessType: /** @type {const} */ ('named'), mirror: true, route: null, store: AFTER_TIMETABLE,
                        present: [MV.overlay, 'moveNoticeGo', 'moveNoticePay', ...WORDS] };
    /** Every end by the real clock (the harness's default ends only October's). */
    const byTheClock = (/** @type {string} */ day, /** @type {number} */ days) => Date.now() >= new Date(day).getTime() + days * 86_400_000;
    const title = () => _els.get('moveNoticeTitle')?.textContent;

    test('in the matrix, members only, a NEW key that no answer sets, 16 December to the end of 17 December, waiting for nobody', () => {
        assert.ok(MV, 'found by the same pattern as every other notice');
        assert.equal(MV.audience, 'members');
        assert.equal(DONE, 'myb_notice_mirror_closes_17dec_2026_done', 'a new notice on the January notice\'s key reaches nobody who closed it');
        assert.doesNotMatch(IIFE, /myb_notice_move_to_main_2026_done|myb_notice_mirror_closing_2026_done/);
        assert.doesNotMatch(IIFE, /SNOOZE_KEY/, 'no snooze');
        assert.equal(MV.starts, new Date(2026, 11, 16).getTime(), 'STARTS is its posting day, read from the source');
        assert.match(IIFE, /const LAST_DAY\s*=\s*'17 Dec 2026'/);
        assert.match(IIFE, /isNoticeExpired\(LAST_DAY, 1\)\) \{ lsSet\(DONE_KEY, '1'\); return; \}/, '\'1\' once its days are over');
        assert.match(IIFE, /if \(lsGet\(DONE_KEY\) === '1'\) return;/, 'the seeders\' flag, and its end, keep it shut');
        assert.equal((IIFE.match(/lsSet\(/g) ?? []).length, 1, 'the one write is the end\'s: no answer marks it seen');
        assert.equal(MV.follows, null, 'first in the queue by its WIRING, never by waiting for an answer');
        assert.equal(MV.followsInstall, null);
        assert.match(IIFE, /onPagesMirror\(\)/, 'the mirror is asked on every device, not through installRoute()');
    });

    test('SECOND (owner, 9 Dec 2026): wired straight after the timetable notices, ahead of every other notice that waits for nobody', () => {
        const order = NOTICES.map(n => n.overlay);
        const at = order.indexOf(MV.overlay);
        assert.deepEqual(order.slice(at - 2, at), ['timetableLaunchNoticeLb', 'timetableCountdownNoticeLb'], `the order: ${order}`);
        assert.ok(at < order.indexOf(SOON.overlay) && at < order.indexOf(INST.overlay), 'ahead of the old timetable notice and the install notice');
    });

    test('the words of each day, whatever the hour: "closes tomorrow" on the 16th, "closes today" on the 17th', async () => {
        const { mirrorClosingWords, MIRROR_CLOSES } = await import('../mirror-move-words.js');
        assert.equal(MIRROR_CLOSES.getTime(), new Date(2026, 11, 18).getTime(), 'local midnight starting Friday 18 December');
        for (const [h, m] of [[0, 0], [9, 0], [23, 59]]) {
            assert.deepEqual(mirrorClosingWords(new Date(2026, 11, 16, h, m).getTime()),
                { title: 'This copy of the app closes tomorrow', closes: 'tomorrow, Thursday 17 December', after: 'Friday' }, `16 Dec ${h}:${m}`);
            assert.deepEqual(mirrorClosingWords(new Date(2026, 11, 17, h, m).getTime()),
                { title: 'This copy of the app closes today', closes: 'at the end of today, Thursday 17 December', after: 'tomorrow' }, `17 Dec ${h}:${m}`);
        }
        // Never offered before the 16th: it names the date there, never a "tomorrow" that is not.
        assert.doesNotMatch(JSON.stringify(mirrorClosingWords(new Date(2026, 11, 15, 9).getTime())), /tomorrow|today/);
    });

    test('on a mirror phone with nothing answered, on the 16th and on the 17th: this notice first, the only one that load', async () => {
        const opens = () => _openedViaHelper.map(lb => lb._cfg.overlay.id);
        for (const day of [16, 17]) {
            at(day);
            await wire({ ...ON_MIRROR, route: /** @type {any} */ ({ how: 'menu', mirror: true }), present: undefined, expired: byTheClock, store: {} });
            _oneScreen = true;
            await settleAccess();
            assert.deepEqual(opens(), [MV.overlay], `${day} Dec: ahead of the install notice and every other notice owed`);
        }
    });

    test('on the mirror it opens on a desk, in the installed app and in a phone browser after the install notice', async () => {
        at(16);
        for (const [what, route, extra] of /** @type {const} */ ([
            ['a desk', null, {}],
            ['the installed app', null, {}],
            ['a phone browser, install notice answered', { how: 'menu', mirror: true }, { [DONE_KEY_OF(INST)]: '1' }],
        ])) {
            await wire({ ...ON_MIRROR, route: /** @type {any} */ (route), store: { ...AFTER_TIMETABLE, ...extra } });
            await settleAccess();
            assert.ok(opened(), `not offered on ${what}`);
            assert.deepEqual(_writes, [], `${what}: nothing flagged before an answer`);
        }
    });

    test('on the main address it never opens — and nothing is flagged', async () => {
        at(16);
        await wire({ ...ON_MIRROR, mirror: false });
        await settleAccess();
        assert.equal(opened(), undefined, 'it told somebody already on the main address to move');
        assert.ok(!_writes.some(([k]) => k === DONE), 'refused, so left unflagged');
    });

    test('a member who closed the January notice, or the first post (26 November), is told', async () => {
        at(16);
        await wire({ ...ON_MIRROR, store: { ...AFTER_TIMETABLE, myb_notice_move_to_main_2026_done: '1', myb_notice_mirror_closing_2026_done: '1' } });
        await settleAccess();
        assert.ok(opened());
    });

    // EVERY CALENDAR LOAD (owner, 16 Dec 2026: "The app notice must appear every calendar open today for those affected").
    test('EVERY LOAD, on Wednesday the 16th and Thursday the 17th: closed or followed, it opens again on the next load — nothing is marked seen', async () => {
        for (const [day, words] of /** @type {const} */ ([
            [16, ['This copy of the app closes tomorrow', 'tomorrow, Thursday 17 December', 'Friday']],
            [17, ['This copy of the app closes today', 'at the end of today, Thursday 17 December', 'tomorrow']]])) {
            for (const [h, how] of /** @type {const} */ ([[7, 'close'], [12, 'link'], [22, 'close']])) {
                at(day, h);
                await wire(ON_MIRROR);
                await settleAccess();
                const lb = opened();
                assert.ok(lb, `${day} Dec ${h}:00: it opens again`);
                lb._cfg.onOpen();
                assert.deepEqual([title(), _els.get('moveNoticeWhen')?.textContent, _els.get('moveNoticeAfter')?.textContent], words, `${day} Dec: the day's words`);
                if (how === 'close') lb._cfg.onClose();
                else _listeners.get('moveNoticeGo:click')?.({ type: 'click', button: 0 });
                assert.deepEqual(_writes, [], `${day} Dec ${h}:00: a ${how} marks nothing seen`);
            }
        }
    });

    test('from Friday the 18th it is flagged unseen (the mirror opens no app by then); before the 16th nothing is offered', async () => {
        at(18, 0, 1);
        await wire({ ...ON_MIRROR, expired: byTheClock });
        await settleAccess();
        assert.equal(opened(), undefined);
        assert.deepEqual(_writes.filter(([k]) => k === DONE), [[DONE, '1']]);
        at(18, 9);
        await wire({ ...ON_MIRROR, store: { ...AFTER_TIMETABLE, [DONE]: '1' }, expired: byTheClock });
        await settleAccess();
        assert.equal(opened(), undefined, 'and not again');
        at(17, 23, 59);
        await wire({ ...ON_MIRROR, expired: byTheClock });
        await settleAccess();
        assert.ok(opened(), 'still offered in the last minute of the Thursday');
        at(15, 23, 59);
        await wire({ ...ON_MIRROR, expired: byTheClock });
        await settleAccess();
        assert.equal(opened(), undefined);
        assert.deepEqual(_writes, [], 'not flagged before its start');
    });

    test('the browser suites\' seeders keep it shut with \'1\', so it opens over no other journey at the mirror', async () => {
        at(16);
        await wire({ ...ON_MIRROR, store: { ...AFTER_TIMETABLE, [DONE]: '1' } });
        await settleAccess();
        assert.equal(opened(), undefined);
    });

    test('it is archived on OPEN, and its link replaces the notice\'s history entry', async () => {
        at(16);
        await wire(ON_MIRROR);
        await settleAccess();
        const lb = opened();
        assert.ok(lb);
        _listeners.get('moveNoticeGo:click')?.({ type: 'click', button: 0 });
        assert.equal(_followed.length, 1);
        assert.equal(_followed[0].lb, lb);
        lb._cfg.onOpen();
        const filed = _archived.find(n => n.id === 'mirror-closing-2026');
        assert.ok(filed, 'archived on OPEN, before the link takes the member to the other address — the January record\'s id, so it replaces it');
        assert.equal(filed.section, 'General');
        assert.equal(filed.date, '16 Dec 2026');
        assert.equal(filed.title, 'The app’s old address closes on 17 December 2026');
        assert.match(filed.body, /^The copy of Marylebone Roster at garethdavidmiller\.github\.io closes on 17 December 2026\. Marylebone Roster’s main address is myb-roster\.web\.app\./);
        assert.doesNotMatch(filed.title + filed.body, /\bsoon\b|tomorrow|today|closed|January|will close|before then/i, 'a date, not a tense: true whenever App Notices is read');
    });

    // PAY WORDS ONLY WHERE THE PAY PAGE PRICES THE MEMBER (external review of v26.92), as the install notice does: a
    // Dispatcher or an Other Staff login has no Pay Calculator figures to move. On screen and in App Notices alike.
    test('a member the Pay page does not price is told nothing about moving pay figures — on screen or in App Notices', async () => {
        const notPriced = teamMembers.find(m => !m.hidden && !payCalcFor({ name: m.name }))?.name;
        assert.ok(notPriced, 'precondition: the roster has somebody the Pay page does not price');
        at(16);
        await wire({ ...ON_MIRROR, session: { name: notPriced } });
        await settleAccess();
        opened()._cfg.onOpen();
        assert.equal(_els.get('moveNoticePay')?.hidden, true, 'the pay paragraph is hidden');
        const filed = _archived.find(n => n.id === 'mirror-closing-2026');
        assert.doesNotMatch(filed.body, /pay/i, `App Notices keeps no pay words either: "${filed.body}"`);
        assert.match(filed.body, /myb-roster\.web\.app/);
    });

    // A COPY FILED UNDER THE OLD WORDS IS CORRECTED FOR ITS READER (review of v26.94): the words depend on who reads, and
    // a front-door sign-in has no session at wiring time, so the correction waits for access — and for a member it can
    // name. It runs whether or not the notice is still due, as the record outlives the notice. The closing record is
    // corrected under BOTH dates it has been filed with — the January notice's 9 December copy said "closes in January
    // 2027" — because `reviseArchivedNotice` matches the id AND the date.
    test('an archived copy is revised to this reader\'s words once access is decided — never before, never for nobody', async () => {
        const notPriced = teamMembers.find(m => !m.hidden && !payCalcFor({ name: m.name }))?.name;
        assert.ok(notPriced, 'precondition: the roster has somebody the Pay page does not price');
        assert.ok(payCalcFor({ name: 'G. Miller' }), 'precondition: G. Miller is somebody the Pay page prices');
        const moveRevisions = () => _revised.filter(r => r.id === 'move-to-main-2026');
        const closingRevisions = () => _revised.filter(r => r.id === 'mirror-closing-2026');
        for (const [name, pay] of /** @type {const} */ ([[notPriced, false], ['G. Miller', true]])) {
            at(16);
            await wire({ ...ON_MIRROR, session: { name }, store: { ...AFTER_TIMETABLE, [DONE]: '1' } });
            assert.deepEqual(moveRevisions(), [], `${name}: not at wiring time, when a front-door sign-in has no session`);
            await settleAccess();
            const [r] = moveRevisions();
            assert.equal(moveRevisions().length, 1, `${name}: revised once`);
            assert.equal(opened(), undefined, 'premise: the notice itself is done and did not open');
            assert.equal(r.date, '26 Nov 2026', 'the date the archived copy carries, which `reviseArchivedNotice` matches on');
            assert.equal(/pay/i.test(r.body), pay, `${name}: "${r.body}"`);
            assert.deepEqual(closingRevisions().map(c => c.date).sort(), ['16 Dec 2026', '9 Dec 2026'], `${name}: the closing record, under both dates`);
            for (const c of closingRevisions()) {
                assert.equal(c.title, 'The app’s old address closes on 17 December 2026');
                assert.doesNotMatch(c.title + c.body, /January/, 'the January words corrected');
                assert.equal(/pay/i.test(c.body), pay, `${name}: "${c.body}"`);
            }
        }
        // Nobody to name — a locked page, or a member grant whose session cannot be read: the record is left alone,
        // rather than stripped of a priced member's pay words.
        for (const [what, extra] of /** @type {const} */ ([['no access', { accessType: 'none' }], ['no session', { session: null }]])) {
            await wire({ ...ON_MIRROR, ...extra, store: { ...AFTER_TIMETABLE, [DONE]: '1' } });
            await settleAccess();
            assert.deepEqual([...moveRevisions(), ...closingRevisions()], [], `${what}: nothing revised`);
        }
    });

    test('a member the Pay page prices is told, and told WHERE to restore — never "there"', async () => {
        at(16);
        await wire(ON_MIRROR);
        await settleAccess();
        opened()._cfg.onOpen();
        assert.equal(_els.get('moveNoticePay')?.hidden, false, 'the pay paragraph shows');
        const filed = _archived.find(n => n.id === 'mirror-closing-2026');
        assert.match(filed.body, /Move Your Pay\u00a0Data/);
        assert.match(filed.body, /restore it at myb-roster\.web\.app/);
        const html = readFileSync(new URL('./index.html', REPO_ROOT_URL), 'utf8');
        assert.match(html, /<p id="moveNoticePay" class="notice-body" hidden>/, 'hidden in the markup until a member is known');
        assert.match(html, /then restore it at <strong class="notice-address">myb-roster\.web\.app<\/strong>\./);
    });

    test('its words: the day\'s title naming the dialog, both addresses, why, how, the Pay page\'s own card, and the install notice\'s link', () => {
        const here = new URL('.', REPO_ROOT_URL);
        const html = readFileSync(new URL('./index.html', here), 'utf8');
        const at = html.indexOf('<div id="moveNoticeLb"');
        const block = html.slice(at, html.indexOf('<!--', at));
        const text = block.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ');
        assert.ok(block.includes('role="dialog" aria-labelledby="moveNoticeTitle"'), 'named by its own title, so what is read out is the day\'s');
        assert.ok(block.includes('<div class="lightbox-app-name" id="moveNoticeTitle">This copy of the app closes tomorrow</div>'), 'the 16th\'s words, until it opens');
        assert.ok(block.includes('<div class="notice-date">Posted 16 December 2026</div>'));
        assert.ok(block.includes('It closes <strong id="moveNoticeWhen">tomorrow, Thursday 17 December</strong>. From <span id="moveNoticeAfter">Friday</span> it will only show a page saying the app has moved.'));
        assert.match(text, /You are using an old copy of Marylebone Roster at garethdavidmiller\.github\.io \./);
        assert.match(text, /Why: two copies split everyone’s sign-in, settings and notifications between two addresses\. From now on the app lives at one\./);
        // Notifications on at the main address AND this copy gone, or each one arrives twice (owner, 26 Nov 2026).
        assert.match(text, /Move now: open myb-roster\.web\.app , sign in, and add it to your home screen\. Turn notifications on there in ☰ then ⚙️ Settings\. Then delete this copy from your home screen, so you don’t get each one twice\./);
        assert.match(text, /Your Pay Calculator figures don’t move by themselves\. Before you go, open the Pay page here/);
        assert.equal((block.match(/class="notice-body"/g) ?? []).length, 4, 'what, why, how, and the pay figures');
        assert.ok(!block.includes('notice-later'), 'no "Not now" button');
        assert.doesNotMatch(text, /!/, 'calm: no exclamation mark');
        // The card's name as the Pay page heads it, emoji and all: a renamed card would send people looking for nothing.
        const pay = readFileSync(new URL('./paycalc.html', here), 'utf8');
        const card = /<h2><span aria-hidden="true">([^<]+)<\/span> (Move Your Pay Data)<\/h2>/.exec(pay);
        assert.ok(card, 'the Pay page still has its Move Your Pay Data card');
        assert.ok(text.includes(`${card[1]} ${card[2]}`), `the notice names the card as the Pay page does: ${card[1]} ${card[2]}`);
        const href = (/** @type {string} */ id) => new RegExp(`href="([^"]+)" id="${id}"`).exec(html)?.[1];
        assert.equal(href('moveNoticeGo'), href('installNoticeGo'), 'one main address, written the same in both notices');
    });
});

describe('16 · see who you are on duty with: Team View, last in the queue, for members on the roster, from 27 Nov (owner, 27 Nov 2026)', () => {
    // "An in sequence app notice on calendar to explain team view — see who you are on duty with or could swap shifts
    // with." Organised by what a wrong answer costs: sharing a visit breaks one-at-a-time; offered to an Other Staff
    // login it asks somebody with no line who they are on with; flagged where refused, that device never sees it; and
    // a button that toggles Team View when it is already showing takes the reader back to the month.
    const TV   = /** @type {{ overlay: string, audience: string, follows: string|null, followsInstall: string|null, starts: number|null }} */ (NOTICES.find(n => n.overlay === 'teamNoticeLb'));
    const SOON = /** @type {{ overlay: string }} */ (NOTICES.find(n => n.overlay === 'timetableSoonNoticeLb'));
    const INST = /** @type {{ overlay: string }} */ (NOTICES.find(n => n.overlay === 'installNoticeLb'));
    const DONE = DONE_KEY_OF(TV);
    const IIFE = IIFE_OF('teamNoticeLb');
    const NOV_27 = new Date(2026, 10, 27, 9, 0).getTime();
    const opened = () => /** @type {any} */ (_openedViaHelper.find(lb => lb._cfg.overlay.id === TV.overlay));
    const AFTER_TIMETABLE = { [DONE_KEY_OF(SOON)]: '1' };
    const ON_DESK = { accessType: /** @type {const} */ ('named'), route: null, store: AFTER_TIMETABLE,
                      present: [TV.overlay, 'teamNoticeShow', 'teamViewBtn'] };

    test('in the matrix, members only, its own key, no snooze, from 27 November for 90 days, after the REAL timetable and install keys, wired last but for the notice that follows it', () => {
        assert.ok(TV, 'found by the same pattern as every other notice');
        assert.equal(TV.audience, 'members');
        assert.equal(DONE, 'myb_notice_team_view_2026_done');
        assert.doesNotMatch(IIFE, /SNOOZE_KEY/, 'a one-off declares no snooze');
        assert.equal(TV.starts, new Date(2026, 10, 27).getTime(), 'STARTS is its posting day, read from the source');
        assert.match(IIFE, /const NOTICE_DATE\s*=\s*'27 Nov 2026'/);
        assert.match(IIFE, /isNoticeExpired\(NOTICE_DATE, 90\)/);
        assert.equal(TV.follows, DONE_KEY_OF(SOON), 'after the timetable notice, which itself waits for the install and New link ones');
        assert.equal(TV.followsInstall, DONE_KEY_OF(INST));
        assert.match(IIFE, /if \(!followedDone\(FOLLOWS\)\) return;/, 'the timetable notice, through its END too — never its flag alone');
        const after = NOTICES.slice(NOTICES.findIndex(n => n.overlay === TV.overlay) + 1);
        assert.deepEqual(after.map(n => n.overlay), ['selectorNoticeLb', 'historyNoticeLb', 'greatCentralNoticeLb', 'beatlesNoticeLb', 'watkinNoticeLb', 'closureNoticeLb', 'revampNoticeLb', 'platformsNoticeLb', 'westHampsteadNoticeLb', 'bankJobNoticeLb', 'shooterNoticeLb', 'evergreenNoticeLb', 'carolNoticeLb'], 'wired last but for the Links Selector and twelve history notices, so it yields to every other one');
        assert.equal(after[0].followsTeam, DONE, 'and the first follows this where it is the member\'s, so the two never share a load');
        assert.equal(after[1].followsTeam, DONE, '…and the second follows this too, where it is the member\'s');
        assert.equal(after[1].followsSelector, DONE_KEY_OF(after[0]), '…and the first, where that one is the member\'s');
    });

    test('on a desk, after the timetable notice, it opens for a member on the roster — nothing flagged yet', async () => {
        mock.timers.setTime(NOV_27);
        await wire(ON_DESK);
        await settleAccess();
        assert.ok(opened());
        assert.deepEqual(_writes, []);
    });

    test('not for an Other Staff login, a manager login with no line, nor a name not on the roster — and NOT flagged for any', async () => {
        const other = teamMembers.find(m => isOtherStaff(m))?.name;
        assert.ok(other, 'precondition: the roster has an Other Staff login');
        // "See who you're on duty with" is not true for somebody Team View does not draw (owner, 16 Dec 2026).
        const manager = teamMembers.find(m => m.managerOnly && !isOtherStaff(m) && !hasTeamGradeLine(m))?.name;
        assert.ok(manager, 'precondition: the roster has a manager login with no line');
        for (const name of [other, manager, 'Not On The Roster']) {
            mock.timers.setTime(NOV_27);
            await wire({ ...ON_DESK, session: { name } });
            await settleAccess();
            assert.equal(opened(), undefined, `${name}: offered`);
            assert.ok(!_writes.some(([k]) => k === DONE), `${name}: refused, so left unflagged`);
        }
    });

    test('it waits for the timetable notice, and on a phone browser for the install notice — unflagged', async () => {
        mock.timers.setTime(NOV_27);
        for (const [what, extra] of /** @type {const} */ ([
            ['the timetable notice still to come', { store: {} }],
            ['a phone browser before the install notice', { route: { how: 'menu', mirror: false } }],
        ])) {
            await wire({ ...ON_DESK, ...extra });
            await settleAccess();
            assert.equal(opened(), undefined, `it shared a visit with ${what}`);
            assert.ok(!_writes.some(([k]) => k === DONE));
        }
    });

    test('NOT on the load the timetable notice is answered — that flag is read at wiring time — and the load after, it opens', async () => {
        mock.timers.setTime(NOV_27);
        // The vote notice answered, so the timetable notice — which waits for it until 6 December — has this load.
        const VOTE = DONE_KEY_OF(/** @type {any} */ (NOTICES.find(n => n.overlay === 'newlinkNoticeLb')));
        await wire({ ...ON_DESK, present: [...ON_DESK.present, SOON.overlay], store: { [VOTE]: '1' } });
        await settleAccess();
        const soon = /** @type {any} */ (_openedViaHelper.find(lb => lb._cfg.overlay.id === SOON.overlay));
        assert.ok(soon, 'premise: the timetable notice has this load');
        soon._cfg.onClose();
        assert.equal(opened(), undefined, 'the second notice of one visit');
        await wire({ ...ON_DESK, store: { ..._store } });
        await settleAccess();
        assert.ok(opened(), 'the next load is its turn');
    });

    test('before 27 November nothing is offered, and nothing flagged', async () => {
        mock.timers.setTime(new Date(2026, 10, 26, 21, 0).getTime());
        await wire(ON_DESK);
        await settleAccess();
        assert.equal(opened(), undefined);
        assert.deepEqual(_writes, []);
    });

    test('"Open Team Week View" answers it, closes it and presses the page\'s own 👥 Team button; the close answers it, and there is no Not now', async () => {
        mock.timers.setTime(NOV_27);
        await wire(ON_DESK);
        await settleAccess();
        const lb = opened();
        _listeners.get('teamNoticeShow:click')?.();
        assert.deepEqual(_writes, [[DONE, '1']]);
        assert.deepEqual(_closed, [TV.overlay]);
        assert.deepEqual(_clicks, ['teamViewBtn'], 'Team View through its own button — its guards and announcement are its own');
        _writes = [];
        lb._cfg.onClose();
        assert.deepEqual(_writes, [[DONE, '1']], 'any close answers it');
        // No "Not now" (owner, 9 Dec 2026): it did what the ✕ does, so the card offered one answer twice.
        assert.equal(_listeners.has('teamNoticeLater:click'), false, 'no Not now beside the ✕');
    });

    test('with Team View already showing, the button leaves it showing — never toggles back to the month', async () => {
        mock.timers.setTime(NOV_27);
        await wire(ON_DESK);
        await settleAccess();
        const doc = /** @type {any} */ (global.document);
        doc.body = { classList: { contains: (/** @type {string} */ c) => c === 'team-view-active' } };
        try {
            _listeners.get('teamNoticeShow:click')?.();
            assert.deepEqual(_clicks, [], 'pressed Team while Team View was up');
            assert.deepEqual(_writes, [[DONE, '1']]);
        } finally { delete doc.body; }
    });

    test('archived on open, in words that stay true — and its body names where Team is, so Not now loses nothing', async () => {
        mock.timers.setTime(NOV_27);
        await wire(ON_DESK);
        await settleAccess();
        opened()._cfg.onOpen();
        const filed = _archived.find(n => n.id === 'team-view-2026');
        assert.ok(filed);
        assert.equal(filed.section, 'Calendar');
        assert.equal(filed.date, '27 Nov 2026');
        // Where Team is, in words that stay true: the bar at the foot of the Calendar (the only design since 2.11).
        assert.match(filed.body, /👥\u00a0Team on the Calendar/);
        assert.doesNotMatch(filed.title + filed.body, /\bnew\b|\bsoon\b|\btoday\b/i, 'nothing that dates');
        const html = readFileSync(new URL('./index.html', REPO_ROOT_URL), 'utf8');
        const at = html.indexOf('id="teamNoticeLb"');
        const text = html.slice(at, html.indexOf('</div>\n    </div>', at)).replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ');
        assert.match(text, /👥 Team , in the bar at the foot of your calendar,/, 'where the button is');
        assert.doesNotMatch(text, /above your calendar/, 'the previous design\'s place went with it (docs/SATIN_ONLY_PLAN.md 2.11)');
        assert.match(text, /📅 Month brings your calendar back/, 'and the way back, in the words the button then shows');
        // The screen's own name, as its About badge and the Team button's spoken label give it.
        assert.match(text, /Open Team Week View &rarr;/, 'its button, with the arrow every "Open …" call to action carries');
        assert.match(readFileSync(new URL('./calendar-team-chrome.js', REPO_ROOT_URL), 'utf8'), /'Switch to Team Week View'/);
        assert.doesNotMatch(text, /resting/, 'one word for it: "on a rest day", the app\'s own');
    });
});

describe('17 · see the proposals as a calendar: the Links Selector, last in the queue, for whoever the page admits, 28 Nov – 11 Dec (owner, 28 Nov 2026)', () => {
    // "An app notice in sequence in Calendar to last 2 weeks letting people know what the links selector is and providing
    // a link to it." Organised by what a wrong answer costs: offered to somebody the page turns away, it invites them
    // through a door that is shut; sharing a visit breaks one-at-a-time; flagged where refused, or before its day, that
    // device never sees it; and words that drift from the page or the drawer send a colleague looking for nothing.
    const SEL  = /** @type {{ overlay: string, audience: string, follows: string|null, followsInstall: string|null, starts: number|null }} */ (NOTICES.find(n => n.overlay === 'selectorNoticeLb'));
    const TV   = /** @type {{ overlay: string }} */ (NOTICES.find(n => n.overlay === 'teamNoticeLb'));
    const INST = /** @type {{ overlay: string }} */ (NOTICES.find(n => n.overlay === 'installNoticeLb'));
    const DONE = DONE_KEY_OF(SEL);
    const IIFE = IIFE_OF('selectorNoticeLb');
    const NOV_30 = new Date(2026, 10, 30, 9, 0).getTime();
    const opened = () => /** @type {any} */ (_openedViaHelper.find(lb => lb._cfg.overlay.id === SEL.overlay));
    const roles = (/** @type {string} */ n) => [...CONFIG.ADMIN_NAMES, ...(CONFIG.MANAGER_NAMES || []), ...(CONFIG.NEWLINK_PREVIEW || [])].includes(n);
    function someone(/** @type {string} */ what, /** @type {(m: any) => boolean} */ fits) {
        const m = teamMembers.find(x => !x.hidden && fits(x));
        assert.ok(m, `the roster has no ${what}`);
        return /** @type {any} */ (m).name;
    }
    const NORMAL_CEA = someone('CEA on a normal contract outside every role list', m => m.role === 'CEA' && !m.bilingualContract && !m.managerOnly && !roles(m.name));
    const BILINGUAL  = someone('CEA on a bilingual contract', m => m.role === 'CEA' && m.bilingualContract && !roles(m.name));
    const SOON = /** @type {{ overlay: string }} */ (NOTICES.find(n => n.overlay === 'timetableSoonNoticeLb'));
    /** A colleague's desktop, every notice before this one answered. */
    const ON_DESK = { accessType: /** @type {const} */ ('named'), session: { name: NORMAL_CEA }, route: null,
                      store: { [DONE_KEY_OF(SOON)]: '1', [DONE_KEY_OF(TV)]: '1' }, present: [SEL.overlay, 'selectorNoticeGo'] };

    test('in the matrix, members only, its own key, no snooze, 28 November to the end of 11 December, after the REAL Team View and install keys, wired last but for the history notice', () => {
        assert.ok(SEL, 'found by the same pattern as every other notice');
        assert.equal(SEL.audience, 'members');
        assert.equal(DONE, 'myb_notice_links_selector_2026_done');
        assert.doesNotMatch(IIFE, /SNOOZE_KEY/, 'a one-off declares no snooze');
        assert.equal(SEL.starts, new Date(2026, 10, 28).getTime(), 'STARTS is its posting day, read from the source');
        assert.match(IIFE, /Date\.now\(\) < STARTS\.getTime\(\)\) return;/, 'an early device is left unflagged, not dismissed');
        // Two weeks (owner): 28 November to 11 December inclusive is fourteen days.
        assert.match(IIFE, /const LAST_DAY\s*=\s*'11 Dec 2026'/);
        assert.match(IIFE, /isNoticeExpired\(LAST_DAY, 1\)/, 'offered through the whole of the Friday, gone on the Saturday');
        assert.equal((new Date(2026, 11, 12).getTime() - new Date(2026, 10, 28).getTime()) / 86_400_000, 14, 'fourteen days offered');
        // As the history notice does (owner, 16 Dec 2026): the timetable notice for everyone, Team View only where that is
        // the member's — the page admits managers with no line, whom the Team View notice is not for.
        assert.equal(SEL.follows, DONE_KEY_OF(SOON), 'after the timetable notice, which every member gets');
        assert.match(IIFE, /if \(!followedDone\(FOLLOWS\)\) return;/, 'the timetable notice, through its END too — never its flag alone');
        assert.equal(/** @type {any} */ (SEL).followsTeam, DONE_KEY_OF(TV), 'after Team View where that is the member\'s');
        assert.match(IIFE, /\(teamNoticeDone \|\| !teamNoticeIsTheirs\(\)\)/, 'Team View\'s own audience question, asked at OPEN time');
        assert.equal(SEL.followsInstall, DONE_KEY_OF(INST));
        // The page's own question, asked of whoever is signed in when it OPENS — never a list of its own.
        assert.match(IIFE, /canOpenSelector\(getSession\(\)\?\.name\)/);
        // Wired last but for the history notice (block 18), which follows THIS one, so the two never share a load.
        const after = NOTICES.slice(NOTICES.findIndex(n => n.overlay === SEL.overlay) + 1);
        assert.deepEqual(after.map(n => n.overlay), ['historyNoticeLb', 'greatCentralNoticeLb', 'beatlesNoticeLb', 'watkinNoticeLb', 'closureNoticeLb', 'revampNoticeLb', 'platformsNoticeLb', 'westHampsteadNoticeLb', 'bankJobNoticeLb', 'shooterNoticeLb', 'evergreenNoticeLb', 'carolNoticeLb'], 'wired last but for the twelve history notices, the first following this, so it yields to every other one');
        assert.equal(after[0].followsSelector, DONE, 'and that one follows this, wherever this is the member\'s');
    });

    test('a colleague the page admits whom the Team View notice is not for — a manager with no line — is not held behind it', async () => {
        // The Team View notice is offered only to a line on a team grade (`teamNoticeIsTheirs`, owner, 16 Dec 2026). The page
        // admits managers with none; a hard wait for that notice would hold this one back from them for good.
        const { canOpenSelector } = await import('../auth-policy.js');
        const names = new Set([...teamMembers.map(m => m.name), ...CONFIG.ADMIN_NAMES, ...(CONFIG.MANAGER_NAMES || []), ...(CONFIG.NEWLINK_PREVIEW || [])]);
        const noLine = [...names].filter(n => canOpenSelector(n) && !hasTeamGradeLine(teamMembers.find(t => t.name === n)));
        assert.ok(noLine.length > 0, 'premise: the page admits somebody with no line');
        for (const name of noLine) {
            mock.timers.setTime(NOV_30);
            await wire({ ...ON_DESK, session: { name }, store: { [DONE_KEY_OF(SOON)]: '1' } });   // Team View never answered
            await settleAccess();
            assert.ok(opened(), `${name}: held behind a notice that is not theirs`);
        }
    });

    test('on a desk, after the Team View notice, it opens for a colleague the page admits — nothing flagged yet', async () => {
        for (const name of [NORMAL_CEA, CONFIG.ADMIN_NAMES[0], /** @type {string} */ ((CONFIG.MANAGER_NAMES || [])[0])]) {
            mock.timers.setTime(NOV_30);
            await wire({ ...ON_DESK, session: { name } });
            await settleAccess();
            assert.ok(opened(), `${name}: not offered`);
            assert.deepEqual(_writes, []);
        }
    });

    test('not for a colleague the page turns away, an Other Staff login, nor a name not on the roster — and NOT flagged', async () => {
        const other = teamMembers.find(m => isOtherStaff(m))?.name;
        assert.ok(other, 'precondition: the roster has an Other Staff login');
        for (const name of [BILINGUAL, other, 'Not On The Roster']) {
            mock.timers.setTime(NOV_30);
            await wire({ ...ON_DESK, session: { name } });
            await settleAccess();
            assert.equal(opened(), undefined, `${name}: offered a page that refuses them`);
            assert.ok(!_writes.some(([k]) => k === DONE), `${name}: refused, so left unflagged`);
        }
    });

    test('it waits for the Team View notice, and on a phone browser for the install notice — unflagged', async () => {
        for (const [what, extra] of /** @type {const} */ ([
            ['the Team View notice still to come', { store: { [DONE_KEY_OF(SOON)]: '1' } }],
            ['a phone browser before the install notice', { route: { how: 'menu', mirror: false } }],
        ])) {
            mock.timers.setTime(NOV_30);
            await wire({ ...ON_DESK, ...extra });
            await settleAccess();
            assert.equal(opened(), undefined, `it shared a visit with ${what}`);
            assert.ok(!_writes.some(([k]) => k === DONE));
        }
    });

    test('NOT on the load the Team View notice is answered — that flag is read at wiring time — and the load after, it opens', async () => {
        mock.timers.setTime(NOV_30);
        await wire({ ...ON_DESK, present: [...ON_DESK.present, TV.overlay, 'teamNoticeShow'], store: { [DONE_KEY_OF(SOON)]: '1' } });
        await settleAccess();
        const team = /** @type {any} */ (_openedViaHelper.find(lb => lb._cfg.overlay.id === TV.overlay));
        assert.ok(team, 'premise: the Team View notice has this load');
        team._cfg.onClose();
        assert.equal(opened(), undefined, 'the second notice of one visit');
        await wire({ ...ON_DESK, store: { ..._store } });
        await settleAccess();
        assert.ok(opened(), 'the next load is its turn');
    });

    test('the evening before 28 November nothing is offered, and nothing flagged; late on 11 December it still is; then it is flagged and shown nothing', async () => {
        mock.timers.setTime(new Date(2026, 10, 27, 21, 0).getTime());
        await wire(ON_DESK);
        await settleAccess();
        assert.equal(opened(), undefined);
        assert.deepEqual(_writes, [], 'an early device is left for its day');

        mock.timers.setTime(new Date(2026, 11, 11, 23, 0).getTime());
        await wire(ON_DESK);
        await settleAccess();
        assert.ok(opened(), 'offered through the whole of its last day');

        mock.timers.setTime(new Date(2026, 11, 12, 9, 0).getTime());
        await wire({ ...ON_DESK, expired: (day, days) => day === '11 Dec 2026' && days === 1 });
        await settleAccess();
        assert.equal(opened(), undefined);
        assert.deepEqual(_writes, [[DONE, '1']], 'past its end, a device that never saw it is flagged and shown nothing');
    });

    test('every dismissal marks it done — the link (through the one helper) and the close; no Not now — and it is archived on OPEN', async () => {
        mock.timers.setTime(NOV_30);
        await wire(ON_DESK);
        await settleAccess();
        const lb = opened();
        lb._cfg.onOpen();
        assert.ok(_archived.some(n => n.id === 'links-selector-2026'), 'archived on OPEN, before the link can take the member away');
        _listeners.get('selectorNoticeGo:click')?.({});
        assert.deepEqual(_writes, [[DONE, '1']], 'the link answers it');
        assert.equal(_followed.length, 1, 'and leaves through followLinkOutOf, replacing the notice\'s history entry');
        _writes = [];
        assert.equal(_listeners.has('selectorNoticeLater:click'), false, 'no Not now beside the ✕ (owner, 9 Dec 2026)');
        lb._cfg.onClose();
        assert.deepEqual(_writes, [[DONE, '1']], 'and any close answers it');
    });

    test('its words say what the page is, its badge and route are the real pill, and the record stays true for 180 days', async () => {
        const here = new URL('.', REPO_ROOT_URL);
        const html = readFileSync(new URL('./index.html', here), 'utf8');
        const at = html.indexOf('id="selectorNoticeLb"');
        const block = html.slice(at, html.indexOf('</div>\n    </div>', at));
        const text = block.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&rarr;/g, '→').replace(/\s+/g, ' ');
        const { NAV_PAGES } = await import('../nav-destinations.js');
        const pill = NAV_PAGES.find(p => p.id === 'selector');
        assert.ok(pill, 'the drawer still has a Links Selector pill');
        assert.ok(block.includes(`<div class="notice-badge notice-badge--selector">${pill.label}</div>`), 'the badge is the pill, word for word');
        assert.ok(text.includes(`then ${pill.label}`), `the menu route names the pill as the drawer labels it: ${pill.label}`);
        assert.ok(block.includes(`href="${pill.url}"`), `the link goes where the pill goes: ${pill.url}`);
        // What you choose, in the page's own word ("week", links-selector-tips.js), and WHY a week is yours to try, in the
        // page's own sentence — a newcomer cannot otherwise tell why they are picking one. Then the reassurance.
        assert.match(text, /the week you’d start on/);
        const tips = readFileSync(new URL('./links-selector-tips.js', here), 'utf8');
        assert.match(tips, /Who starts on which week is decided later/, 'premise: the page says it in these words');
        assert.match(text, /Who starts on which week is decided later, so try a few\./);
        assert.match(text, /Your own roster stays as it is\./);
        assert.doesNotMatch(text, /\bline\b/i, 'one word for it, the page\'s own: a week');
        mock.timers.setTime(NOV_30);
        await wire(ON_DESK);
        await settleAccess();
        opened()._cfg.onOpen();
        const filed = _archived.find(n => n.id === 'links-selector-2026');
        assert.equal(filed.section, 'Links Selector', 'filed under the page it is about — coloured in App Notices (block 10)');
        assert.equal(filed.date, '28 Nov 2026');
        assert.ok(filed.body.includes(`then ${pill.label.replace(/ /g, ' ')}`), 'the record\'s route is the pill, unbroken');
        assert.doesNotMatch(filed.title + filed.body, /\bnew link starts|\bsoon\b|\btoday\b|\bvote\b|\bthree\b/i, 'nothing that dates, and no count');
    });
});

describe('18 · the siege beside the station: local history, last in the queue, for every member, 2 – 31 Dec (owner, 2 Dec 2026)', () => {
    // A piece of the station's own history under a section of its own, 📜 History. Organised by what a wrong answer
    // costs: sharing a visit breaks one-at-a-time; waiting on a notice a member never gets holds it back for good; flagged
    // where refused, or before its day, that device never sees it; a photo the CSP refuses, or one not in the tree, is
    // a broken image on a notice; and words that name a person, or date, break the staff-copy rules.
    const HIST = /** @type {{ overlay: string, audience: string, follows: string|null, followsTeam: string|null, followsSelector: string|null, followsInstall: string|null, starts: number|null }} */ (NOTICES.find(n => n.overlay === 'historyNoticeLb'));
    const SEL  = /** @type {{ overlay: string }} */ (NOTICES.find(n => n.overlay === 'selectorNoticeLb'));
    const TV   = /** @type {{ overlay: string }} */ (NOTICES.find(n => n.overlay === 'teamNoticeLb'));
    const SOON = /** @type {{ overlay: string }} */ (NOTICES.find(n => n.overlay === 'timetableSoonNoticeLb'));
    const [SOON_DONE, TV_DONE, SEL_DONE] = [SOON, TV, SEL].map(n => ({ [DONE_KEY_OF(n)]: '1' }));
    /** Three kinds of member, each a REAL roster row, checked for what they are before a case leans on them. */
    const SELECTOR_COLLEAGUE = 'G. Miller';
    const BILINGUAL = /** @type {string} */ (teamMembers.find(m => !m.hidden && m.role === 'CEA' && m.bilingualContract
        && !CONFIG.ADMIN_NAMES.includes(m.name) && !(CONFIG.MANAGER_NAMES || []).includes(m.name) && !(CONFIG.NEWLINK_PREVIEW || []).includes(m.name))?.name);
    const OTHER_STAFF = /** @type {string} */ (teamMembers.find(m => isOtherStaff(m))?.name);
    /** A manager login with no line: the Links Selector admits them, the Team View notice is not theirs (owner, 16 Dec 2026). */
    const MANAGER_NO_LINE = /** @type {string} */ (teamMembers.find(m => m.managerOnly && !isOtherStaff(m) && !hasTeamGradeLine(m) && canOpenSelector(m.name))?.name);
    const INST = /** @type {{ overlay: string }} */ (NOTICES.find(n => n.overlay === 'installNoticeLb'));
    const DONE = DONE_KEY_OF(HIST);
    const ROW = ROW_OF('historyNoticeLb');   // a row of the plain table: the engine's own duties are block 24's
    const DEC_3 = new Date(2026, 11, 3, 9, 0).getTime();
    const opened = () => /** @type {any} */ (_openedViaHelper.find(lb => lb._cfg.overlay.id === HIST.overlay));
    const here = new URL('.', REPO_ROOT_URL);
    const html = readFileSync(new URL('./index.html', here), 'utf8');
    const at = html.indexOf('<div id="historyNoticeLb"');
    const block = html.slice(at, html.indexOf('\n    </div>\n', at));
    const LINKS = ['historyNoticeGo', 'historyNoticeListen'];
    /** A Links Selector colleague's desktop, every notice of their queue before this one answered. */
    const ON_DESK = { accessType: /** @type {const} */ ('named'), route: null, session: { name: SELECTOR_COLLEAGUE },
                      store: { ...SOON_DONE, ...TV_DONE, ...SEL_DONE }, present: [HIST.overlay, ...LINKS] };

    test('premise: the three kinds of member are what the cases below take them for', () => {
        assert.ok(canOpenSelector(SELECTOR_COLLEAGUE) && notOtherStaffRowFor({ name: SELECTOR_COLLEAGUE }), `${SELECTOR_COLLEAGUE}: a Selector colleague on the roster`);
        assert.ok(BILINGUAL && !canOpenSelector(BILINGUAL) && notOtherStaffRowFor({ name: BILINGUAL }), `${BILINGUAL}: on the roster, turned away by the Selector`);
        assert.ok(OTHER_STAFF && !canOpenSelector(OTHER_STAFF) && !notOtherStaffRowFor({ name: OTHER_STAFF }), `${OTHER_STAFF}: an Other Staff login, neither`);
    });

    test('in the matrix, members only, its own key, no snooze, 2 December to the end of 31 January, after the REAL timetable, Team View, Links Selector and install keys, wired last but for the three history notices after it', () => {
        assert.ok(HIST, 'found by the same pattern as every other notice');
        assert.equal(HIST.audience, 'members');
        assert.equal(DONE, 'myb_notice_balcombe_street_2026_done');
        assert.equal(HIST.starts, new Date(2026, 11, 2).getTime(), 'STARTS is its posting day, read from the source');
        assert.equal(ROW.lastDay, '31 Jan 2027', 'extended to match the Great Central notice (owner, 4 Dec 2026)');
        assert.equal(HIST.follows, DONE_KEY_OF(SOON), 'after the timetable notice, which every member gets');
        assert.equal(HIST.followsTeam, DONE_KEY_OF(TV), 'after Team View where that is the member\'s');
        assert.equal(HIST.followsSelector, DONE_KEY_OF(SEL), 'after the Links Selector notice where that is the member\'s');
        // Each waited for only where it is this reader's — that notice's own audience question, asked at OPEN time (`THEIRS`).
        assert.deepEqual(ROW.waitsFor.slice(1).map((/** @type {any} */ w) => w.ifTheirs), ['team', 'selector', 'install']);
        // …and Team View's question is its own audience, a line on a team grade (owner, 16 Dec 2026), not "any row but Other Staff".
        assert.match(SOURCE, /team:\s*\(\) => teamNoticeIsTheirs\(\),/, 'THEIRS.team is not the Team View notice\'s own audience question');
        assert.equal(HIST.followsInstall, DONE_KEY_OF(INST));
        assert.equal(NOTICES[NOTICES.length - 12].overlay, HIST.overlay, 'wired last but for the eleven history notices that follow it in turn (block 24)');
    });

    // EVERYONE GETS IT, STRAIGHT AFTER THEIR OWN PREVIOUS NOTICE (owner, 2 Dec 2026): each kind of member, with exactly
    // the notices of THEIR queue answered, gets it — and with the last of them still to come, does not.
    for (const [who, name, theirs] of /** @type {const} */ ([
        ['a Links Selector colleague', SELECTOR_COLLEAGUE, ['the timetable', 'Team View', 'Links Selector']],
        ['a bilingual CEA the Links Selector turns away', BILINGUAL, ['the timetable', 'Team View']],
        ['an Other Staff login, whom Team View never asks either', OTHER_STAFF, ['the timetable']],
        ['a manager login with no line, whom the Team View notice is not for', MANAGER_NO_LINE, ['the timetable', 'Links Selector']],
    ])) {
        test(`${who}: straight after ${theirs[theirs.length - 1]} notice — never waiting on one that is not theirs — and not before it`, async () => {
            const FLAG = { 'the timetable': SOON_DONE, 'Team View': TV_DONE, 'Links Selector': SEL_DONE };
            const answered = Object.assign({}, ...theirs.map(t => FLAG[t]));
            mock.timers.setTime(DEC_3);
            await wire({ ...ON_DESK, session: { name }, store: answered });
            await settleAccess();
            assert.ok(opened(), `${name}: held back behind a notice that is not theirs`);
            assert.deepEqual(_writes, [], 'nothing flagged until answered');
            const withoutLast = { ...answered };
            delete withoutLast[Object.keys(FLAG[theirs[theirs.length - 1]])[0]];
            mock.timers.setTime(DEC_3);
            await wire({ ...ON_DESK, session: { name }, store: withoutLast });
            await settleAccess();
            assert.equal(opened(), undefined, `${name}: shared a visit with ${theirs[theirs.length - 1]} notice`);
            assert.ok(!_writes.some(([k]) => k === DONE), 'and left unflagged');
        });
    }

    test('on a phone browser it waits for the install notice too — unflagged', async () => {
        mock.timers.setTime(DEC_3);
        await wire({ ...ON_DESK, route: { how: 'menu', mirror: false } });
        await settleAccess();
        assert.equal(opened(), undefined, 'it shared a visit with the install notice');
        assert.ok(!_writes.some(([k]) => k === DONE));
    });

    test('NOT on the load the Links Selector notice is answered — that flag is read at wiring time — and the load after, it opens', async () => {
        mock.timers.setTime(DEC_3);
        await wire({ ...ON_DESK, present: [...ON_DESK.present, SEL.overlay, 'selectorNoticeGo'], store: { ...SOON_DONE, ...TV_DONE } });
        await settleAccess();
        const sel = /** @type {any} */ (_openedViaHelper.find(lb => lb._cfg.overlay.id === SEL.overlay));
        assert.ok(sel, 'premise: the Links Selector notice has this load');
        sel._cfg.onClose();
        assert.equal(opened(), undefined, 'the second notice of one visit');
        await wire({ ...ON_DESK, store: { ..._store } });
        await settleAccess();
        assert.ok(opened(), 'the next load is its turn');
    });

    test('the evening before 2 December nothing is offered, and nothing flagged; late on 31 January it still is; then it is flagged and shown nothing', async () => {
        mock.timers.setTime(new Date(2026, 11, 1, 21, 0).getTime());
        await wire(ON_DESK);
        await settleAccess();
        assert.equal(opened(), undefined);
        assert.deepEqual(_writes, [], 'an early device is left for its day');

        mock.timers.setTime(new Date(2027, 0, 31, 23, 0).getTime());
        await wire(ON_DESK);
        await settleAccess();
        assert.ok(opened(), 'offered through the whole of its last day');

        mock.timers.setTime(new Date(2027, 1, 1, 9, 0).getTime());
        await wire({ ...ON_DESK, expired: (day, days) => day === '31 Jan 2027' && days === 1 });
        await settleAccess();
        assert.equal(opened(), undefined);
        assert.deepEqual(_writes, [[DONE, '1']], 'past its end, a device that never saw it is flagged and shown nothing');
    });

    test('every dismissal marks it done — either link (out of the app, block 13) and the close; no Not now — and it is archived on OPEN, under History', async () => {
        mock.timers.setTime(DEC_3);
        await wire(ON_DESK);
        await settleAccess();
        const lb = opened();
        lb._cfg.onOpen();
        const filed = _archived.find(n => n.id === 'balcombe-street-2026');
        assert.ok(filed, 'archived on OPEN, before a link can take the member away');
        assert.equal(filed.section, 'History', 'filed under its own section — coloured in App Notices (block 10)');
        assert.equal(filed.date, '2 Dec 2026');
        assert.equal(filed.title, 'The siege beside the station');
        assert.equal(filed.body, 'The Balcombe Street siege, 6 to 12 December 1975, in a flat beside Marylebone station — televised and watched by millions.');
        assert.doesNotMatch(filed.title + filed.body, /\btoday\b|\bthis (week|month)\b|\banniversary\b|\byears? ago\b|!/i, 'nothing that dates');
        for (const id of ['historyNoticeGo', 'historyNoticeListen']) {
            _writes = []; _closed = [];
            document.getElementById(id).target = '_blank';
            _listeners.get(`${id}:click`)?.({ preventDefault() {} });
            assert.deepEqual(_writes, [[DONE, '1']], `#${id} answers it`);
            assert.deepEqual(_closed, [HIST.overlay], `#${id} closes it`);
        }
        // NO "NOT NOW" (owner, 4 Dec 2026): every close retires it, so the button promised a return that never came.
        assert.ok(!block.includes('notice-later'), 'no Not now in the markup');
        assert.ok(!ROW.links.some((/** @type {string} */ id) => /Later/.test(id)), 'and none wired');
        _writes = [];
        lb._cfg.onClose();
        assert.deepEqual(_writes, [[DONE, '1']], 'and any close answers it');
    });

    test('its words: the History badge, the date in full, what happened and where, nobody named, calm', () => {
        assert.ok(block.includes('<div class="notice-badge notice-badge--history">📜 History</div>'));
        assert.ok(block.includes('<div class="lightbox-app-name">The siege beside the station</div>'));
        assert.ok(block.includes('<div class="notice-date">Posted 2 December 2026 <span class="notice-series">· 1 of 12</span></div>'));
        const text = block.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&rarr;/g, '→').replace(/\s+/g, ' ');
        assert.match(text, /On 6 December 1975, four IRA gunmen .* 22b Balcombe Street, beside Marylebone station, .* hostage\./);
        assert.match(text, /millions watched the stand-off on television\./);
        assert.match(text, /on 12 December, and the couple were freed\./);
        assert.doesNotMatch(text, /!/, 'no exclamation marks');
        assert.doesNotMatch(text, /[A-Za-z]'[A-Za-z]/, 'curly apostrophes only');
        // Nobody named (owner): the people in it are "four IRA gunmen" and "the couple", and the only capitalised words
        // in the prose are these — so a name added later fails here without this file having to spell one.
        const capitals = new Set((block.match(/<p class="notice-body">[\s\S]*?<\/p>/g) ?? []).join(' ').replace(/<[^>]+>/g, ' ')
            .match(/\b[A-Z][a-z]+\b/g));
        const PLACES_MONTHS_AND_STARTS = new Set(['After', 'Balcombe', 'December', 'History', 'Listen', 'London', 'Marylebone', 'On', 'Police', 'Street', 'Witness']);
        assert.deepEqual([...capitals].filter(w => !PLACES_MONTHS_AND_STARTS.has(w)), [], 'a capitalised word that is not a place, a month, a sentence\'s start or the programme');
        assert.match(block, /href="https:\/\/en\.wikipedia\.org\/wiki\/Balcombe_Street_siege" id="historyNoticeGo" class="notice-cta" target="_blank" rel="noopener">Read the full story &rarr;</);
        assert.match(block, /href="https:\/\/www\.bbc\.co\.uk\/programmes\/w3ct7474" id="historyNoticeListen" target="_blank" rel="noopener">Listen: BBC Witness History, 9&nbsp;minutes</);
        assert.equal((block.match(/class="notice-cta"/g) ?? []).length, 1, 'ONE gold button; the programme is a quiet link');
    });

    test('its photo: the app\'s own file (the CSP allows no other), WebP, small, its size in the markup, credited and licensed, and served on both origins', () => {
        const img = /<img src="\.\/(images\/notices\/[\w-]+\.webp)" width="(\d+)" height="(\d+)"[^>]*\balt="([^"]+)"/.exec(block);
        assert.ok(img, 'a same-origin WebP with width, height and alt');
        const bytes = readFileSync(new URL(`./${img[1]}`, here));
        assert.equal(bytes.toString('latin1', 0, 4), 'RIFF');
        assert.equal(bytes.toString('latin1', 8, 12), 'WEBP');
        assert.ok(bytes.length < 80_000, `${bytes.length} bytes — a notice's photo stays small`);
        // A lossy VP8 frame's size, so the attributes hold the photo's real shape and the card is laid out — and measured — with it.
        assert.equal(bytes.toString('latin1', 12, 16), 'VP8 ', 'a simple lossy WebP');
        assert.deepEqual([bytes.readUInt16LE(26) & 0x3fff, bytes.readUInt16LE(28) & 0x3fff], [Number(img[2]), Number(img[3])], 'width/height match the file');
        assert.ok(img[4].length > 30, 'alt text describes the photo');
        assert.match(block, /<figcaption class="notice-photo-credit">Balcombe Street, 2007 · <a /, 'the photo\'s own date (owner)');
        assert.match(block, /href="https:\/\/creativecommons\.org\/licenses\/by-sa\/2\.0\/"/, 'the licence is linked');
        assert.match(block, /href="https:\/\/commons\.wikimedia\.org\/wiki\/File:Balcombe_Street_-_geograph\.org\.uk_-_549626\.jpg"[^>]*>Oxyman</, 'the author, linked to the source');
        const credits = readFileSync(new URL('./images/notices/CREDITS.md', here), 'utf8');
        assert.match(credits, /balcombe-street\.webp/);
        assert.match(credits, /Oxyman/);
        assert.match(credits, /CC BY-SA 2\.0/);
        // Served on both origins: Hosting ignores nothing under images/ and no .webp; the Pages mirror publishes the committed tree.
        const ignore = JSON.parse(readFileSync(new URL('./firebase.json', here), 'utf8')).hosting.ignore;
        assert.ok(!ignore.some((/** @type {string} */ p) => /webp|images/.test(p)), `firebase.json ignores it: ${ignore}`);
        assert.doesNotMatch(readFileSync(new URL('./.gitignore', here), 'utf8'), /webp/i, 'git would not commit it, so the mirror would not serve it');
    });
});

describe('19 · when Marylebone ran to Manchester: the second history notice, last in the queue, for every member, 4 Dec – 31 Jan (owner, 4 Dec 2026)', () => {
    // The Balcombe Street notice's shape exactly, so the costs are the same: shown on the load another one is answered,
    // two asks share a visit; flagged before its day, a device never sees it; a photo the CSP refuses is a broken image.
    const GC   = /** @type {{ overlay: string, audience: string, follows: string|null, starts: number|null }} */ (NOTICES.find(n => n.overlay === 'greatCentralNoticeLb'));
    const HIST = /** @type {{ overlay: string }} */ (NOTICES.find(n => n.overlay === 'historyNoticeLb'));
    const DONE = DONE_KEY_OF(GC);
    const ROW = ROW_OF('greatCentralNoticeLb');   // a row of the plain table: the engine's own duties are block 24's
    const DEC_5 = new Date(2026, 11, 5, 9, 0).getTime();
    const opened = () => /** @type {any} */ (_openedViaHelper.find(lb => lb._cfg.overlay.id === GC.overlay));
    const here = new URL('.', REPO_ROOT_URL);
    const html = readFileSync(new URL('./index.html', here), 'utf8');
    const at = html.indexOf('<div id="greatCentralNoticeLb"');
    const block = html.slice(at, html.indexOf('\n    </div>\n', at));
    const ON_DESK = { accessType: /** @type {const} */ ('named'), route: null, session: { name: 'G. Miller' },
                      store: { [DONE_KEY_OF(HIST)]: '1' }, present: [GC.overlay, 'greatCentralNoticeGo', 'greatCentralNoticeWatch'] };

    test('in the matrix, members only, its own key, no snooze, 4 December to the end of 31 January, straight after the REAL Balcombe Street key, wired last but for the two history notices after it', () => {
        assert.ok(GC, 'found by the same pattern as every other notice');
        assert.equal(GC.audience, 'members');
        assert.equal(DONE, 'myb_notice_great_central_2026_done');
        assert.equal(GC.starts, new Date(2026, 11, 4).getTime(), 'STARTS is its posting day');
        assert.equal(ROW.lastDay, '31 Jan 2027');
        assert.equal(GC.follows, DONE_KEY_OF(HIST), 'after the Balcombe Street notice, which waits for the rest of this member\'s queue');
        assert.match(SOURCE, /myb_notice_balcombe_street_2026_done: \['31 Jan 2027', 1\]/, 'whose end FOLLOWED_ENDS records, so it outlives that code');
        assert.equal(NOTICES[NOTICES.length - 11].overlay, GC.overlay, 'wired last but for the ten history notices that follow it in turn (block 24)');
    });

    test('straight after the Balcombe Street notice — and NOT on the load that one is answered, nor before 4 December — unflagged', async () => {
        mock.timers.setTime(DEC_5);
        await wire({ ...ON_DESK, store: {} });
        await settleAccess();
        assert.equal(opened(), undefined, 'waits for the Balcombe Street notice');
        assert.deepEqual(_writes, []);

        await wire(ON_DESK);
        await settleAccess();
        assert.ok(opened(), 'opens once that one is answered');
        assert.deepEqual(_writes, [], 'nothing flagged until answered');

        mock.timers.setTime(new Date(2026, 11, 3, 21, 0).getTime());
        await wire(ON_DESK);
        await settleAccess();
        assert.equal(opened(), undefined);
        assert.deepEqual(_writes, [], 'an early device is left for its day');
    });

    test('late on 31 January it is still offered; on 1 February it is flagged and shown nothing', async () => {
        mock.timers.setTime(new Date(2027, 0, 31, 23, 0).getTime());
        await wire(ON_DESK);
        await settleAccess();
        assert.ok(opened());
        mock.timers.setTime(new Date(2027, 1, 1, 9, 0).getTime());
        await wire({ ...ON_DESK, expired: (day, days) => day === '31 Jan 2027' && days === 1 });
        await settleAccess();
        assert.equal(opened(), undefined);
        assert.deepEqual(_writes.filter(([k]) => k === DONE), [[DONE, '1']]);
    });

    test('either link (out of the app) and the close answer it; no Not now; archived on OPEN, under History, in words that stay true', async () => {
        mock.timers.setTime(DEC_5);
        await wire(ON_DESK);
        await settleAccess();
        const lb = opened();
        lb._cfg.onOpen();
        const filed = _archived.find(n => n.id === 'great-central-2026');
        assert.ok(filed, 'archived on OPEN');
        assert.equal(filed.section, 'History');
        assert.equal(filed.date, '4 Dec 2026');
        assert.equal(filed.title, 'When Marylebone ran to Manchester');
        assert.doesNotMatch(filed.title + filed.body, /\btoday\b|\bthis (week|month)\b|\banniversary\b|\byears? ago\b|!/i, 'nothing that dates');
        for (const id of ['greatCentralNoticeGo', 'greatCentralNoticeWatch']) {
            _writes = []; _closed = [];
            document.getElementById(id).target = '_blank';
            _listeners.get(`${id}:click`)?.({ preventDefault() {} });
            assert.deepEqual(_writes, [[DONE, '1']], `#${id} answers it`);
            assert.deepEqual(_closed, [GC.overlay], `#${id} closes it`);
        }
        assert.ok(!block.includes('notice-later'), 'no Not now');
        _writes = [];
        lb._cfg.onClose();
        assert.deepEqual(_writes, [[DONE, '1']]);
    });

    test('its words: the History badge, the date in full, the line and its closure, calm; its links leave the app', () => {
        assert.ok(block.includes('<div class="notice-badge notice-badge--history">📜 History</div>'));
        assert.ok(block.includes('<div class="lightbox-app-name">When Marylebone ran to Manchester</div>'));
        assert.ok(block.includes('<div class="notice-date">Posted 4 December 2026 <span class="notice-series">· 2 of 12</span></div>'));
        const text = block.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&rarr;/g, '→').replace(/\s+/g, ' ');
        assert.match(text, /Marylebone opened in 1899 as the London end of the Great Central/);
        assert.match(text, /closed to passengers in the Beeching cuts, on 3 September 1966\./);
        assert.doesNotMatch(text, /!/, 'no exclamation marks');
        assert.doesNotMatch(text, /[A-Za-z]'[A-Za-z]/, 'curly apostrophes only');
        assert.match(block, /href="https:\/\/en\.wikipedia\.org\/wiki\/Great_Central_Main_Line" id="greatCentralNoticeGo" class="notice-cta" target="_blank" rel="noopener">Read the full story &rarr;</);
        assert.match(block, /href="https:\/\/player\.bfi\.org\.uk\/free\/film\/watch-great-central-railway-1962-online" id="greatCentralNoticeWatch" target="_blank" rel="noopener">Watch: BFI newsreel from 1962, 5&nbsp;minutes</);
        assert.equal((block.match(/class="notice-cta"/g) ?? []).length, 1, 'ONE gold button; the film is a quiet link');
    });
});

describe('20 · every notice photo: the whole file, small, credited, a button that shows it whole, in a card that may take 92% (owner, 4 Dec 2026)', () => {
    // A photo the CSP refuses, or one not in the tree, is a broken image on a notice; a credit missing is a licence
    // broken. And the card's room is decided by the photo: the 92% cap is for a card that carries one.
    const here = new URL('.', REPO_ROOT_URL);
    const html = readFileSync(new URL('./index.html', here), 'utf8');
    const credits = readFileSync(new URL('./images/notices/CREDITS.md', here), 'utf8');
    const figures = [...html.matchAll(/<figure class="notice-photo">[\s\S]*?<\/figure>/g)].map(m => m[0]);

    test('every history notice carries one, and every card that does is marked to take the extra room', () => {
        assert.equal(figures.length, 12, 'the Balcombe Street, Great Central, Boston Place, Wembley Tower, 1981, 1992, 2020, West Hampstead, Baker Street, Shooter bust, 2006 platforms and Dickens panel photos');
        for (const id of ['historyNoticeContent', 'greatCentralNoticeContent', 'beatlesNoticeContent', 'watkinNoticeContent', 'closureNoticeContent', 'revampNoticeContent', 'platformsNoticeContent', 'westHampsteadNoticeContent', 'bankJobNoticeContent', 'shooterNoticeContent', 'evergreenNoticeContent', 'carolNoticeContent']) {
            assert.match(html, new RegExp(`id="${id}" class="lb-content notice-lb-content notice-lb-content--photo"`), `${id} may take 92%`);
        }
        const cards = (html.match(/class="lb-content notice-lb-content notice-lb-content--photo"/g) ?? []).length;
        assert.equal(cards, figures.length, 'one marked card per photo — never the extra room without the photo it is for');
    });

    for (const [i, name] of [[0, 'Balcombe Street'], [1, 'Great Central'], [2, 'Boston Place (the Beatles)'], [3, 'Wembley Tower (public domain)'], [4, 'Marylebone 1981 (CC BY)'], [5, 'Marylebone 1992'], [6, 'Marylebone 2020'], [7, 'West Hampstead 2021 (CC BY)'], [8, 'Baker Street 2014'], [9, 'Adrian Shooter\'s bust 2024 (CC BY-SA 4.0)'], [10, 'Marylebone platforms 5 and 6, 2006 (public domain, named author)'], [11, 'the Dickens panel, Marylebone Road 2011']]) {
        test(`${name}: the app's own WebP, its real size in the markup, under 80 KB, a button with words for a screen reader, credited`, () => {
            const fig = figures[i];
            const img = /<img src="\.\/(images\/notices\/([\w-]+\.webp))" width="(\d+)" height="(\d+)"[^>]*\balt="([^"]+)"/.exec(fig);
            assert.ok(img, 'a same-origin WebP with width, height and alt');
            const bytes = readFileSync(new URL(`./${img[1]}`, here));
            assert.equal(bytes.toString('latin1', 8, 12), 'WEBP');
            assert.equal(bytes.toString('latin1', 12, 16), 'VP8 ', 'a simple lossy WebP');
            assert.ok(bytes.length < 80_000, `${bytes.length} bytes`);
            assert.deepEqual([bytes.readUInt16LE(26) & 0x3fff, bytes.readUInt16LE(28) & 0x3fff], [Number(img[3]), Number(img[4])], 'width/height match the file');
            assert.ok(credits.includes(`## ${img[2]}`), `CREDITS.md has a section for ${img[2]}`);
            assert.match(fig, /<button type="button" class="notice-photo-open"><span class="visually-hidden">Show the whole photo: <\/span><img /, 'the photo is the button, and says what it does');
            assert.match(fig, /<span class="notice-photo-expand" aria-hidden="true"><svg /, 'the ⤢ mark is drawn, and silent');
            // Six photos, ~313 KB, in overlays nobody may open on this load: a hidden overlay's image is still fetched
            // unless it waits to be shown (4 Dec 2026). The viewer reads `currentSrc || src`, so one never drawn still opens.
            assert.match(fig, /<img src="[^"]+" width="\d+" height="\d+" loading="lazy" /, 'the photo waits to be shown before it downloads');
            // Four credits, by licence: CC BY-SA (2.0 or 4.0) and CC BY name the author (linked to the source) and the
            // licence (linked), and "BY‑SA" never breaks at its hyphen; a public-domain photo of an unknown author links
            // "public domain" to its source, so a reader can still find where it came from, and one whose author released
            // it names them, linked to the source, as a courtesy no licence asks for (owner, 5 Dec 2026: the 2006 platforms).
            const ccBySa = /<figcaption class="notice-photo-credit">[^<]*<a href="https:\/\/(?:commons\.wikimedia\.org\/wiki\/File:[^"]+|www\.geograph\.org\.uk\/photo\/\d+)" target="_blank" rel="noopener">[^<]+<\/a>, <a href="https:\/\/creativecommons\.org\/licenses\/by-sa\/(2\.0|4\.0)\/" target="_blank" rel="noopener">CC&nbsp;BY&#8209;SA&nbsp;\1<\/a><\/figcaption>/;
            const publicDomain = /<figcaption class="notice-photo-credit">(?:[^<]* · <a href="https:\/\/commons\.wikimedia\.org\/wiki\/File:[^"]+" target="_blank" rel="noopener">public&nbsp;domain<\/a>|[^<]* · <a href="https:\/\/commons\.wikimedia\.org\/wiki\/File:[^"]+" target="_blank" rel="noopener">[^<]+<\/a>, public&nbsp;domain)<\/figcaption>/;
            const ccBy = /<figcaption class="notice-photo-credit">[^<]*<a href="https:\/\/(?:commons\.wikimedia\.org\/wiki\/File:[^"]+|www\.geograph\.org\.uk\/photo\/\d+)" target="_blank" rel="noopener">[^<]+<\/a>, <a href="https:\/\/creativecommons\.org\/licenses\/by\/2\.0\/" target="_blank" rel="noopener">CC&nbsp;BY&nbsp;2\.0<\/a><\/figcaption>/;
            assert.ok(ccBySa.test(fig) || ccBy.test(fig) || publicDomain.test(fig), 'credited in one of the three shapes');
            if (ccBy.test(fig)) assert.match(credits.slice(credits.indexOf(`## ${img[2]}`)), /\*\*Licence:\*\* Creative Commons Attribution 2\.0 Generic \(CC BY 2\.0\)/, 'and CREDITS.md names the licence');
            if (publicDomain.test(fig)) assert.match(credits.slice(credits.indexOf(`## ${img[2]}`)), /\*\*Licence:\*\* public domain/, 'and CREDITS.md says why it is public domain');
        });
    }

    test('the viewer is in the page once, with the standard ✕, and nothing names a file it does not have', () => {
        assert.equal((html.match(/id="photoViewerLb"/g) ?? []).length, 1);
        assert.match(html, /<div id="photoViewerLb" class="lb-overlay photo-viewer" role="dialog" aria-label="Photo" aria-modal="true">/);
        assert.match(html, /<button id="photoViewerClose" class="lb-close" type="button" aria-label="Close">✕<\/button>/);
        for (const [, file] of html.matchAll(/src="\.\/(images\/notices\/[^"]+)"/g)) {
            assert.doesNotThrow(() => readFileSync(new URL(`./${file}`, here)), `${file} is in the tree`);
        }
    });
});

describe('21 · App Notices shows a notice again in full — through the one gate, never for a notice that acts or dates (owner, 4 Dec 2026)', () => {
    // What a wrong answer costs: a notice shown over a locked Calendar shows a member's business to whoever is at the
    // device; one stacked over another overlay shares its Escape; a notice whose words have gone out of date, or whose
    // button acts, shown "again" misleads. And "Read in full" on a record this page cannot open is a dead button.
    const BY_ID = /** @type {Record<string, string>} */ ({
        'christmas-carol-2026': 'carolNoticeLb', 'project-evergreen-2026': 'evergreenNoticeLb', 'adrian-shooter-2026': 'shooterNoticeLb', 'baker-street-bank-2026': 'bankJobNoticeLb', 'west-hampstead-2026': 'westHampsteadNoticeLb', 'marylebone-platforms-2026': 'platformsNoticeLb', 'marylebone-revamp-2026': 'revampNoticeLb', 'marylebone-closure-2026': 'closureNoticeLb',
        'watkins-tower-2026': 'watkinNoticeLb', 'beatles-2026': 'beatlesNoticeLb', 'great-central-2026': 'greatCentralNoticeLb', 'balcombe-street-2026': 'historyNoticeLb',
        'links-selector-2026': 'selectorNoticeLb', 'team-view-2026': 'teamNoticeLb',
    });
    const ALL = Object.values(BY_ID);
    const DONE_ALL = Object.fromEntries(NOTICES.map(n => [DONE_KEY_OF(n), '1']));

    test('the list the drawer reads is exactly the notices this page can open again — each by its own record', () => {
        assert.deepEqual([...READ_AGAIN].sort(), Object.keys(BY_ID).sort());
        // Two ways to register: by hand (`_readAgain.set(X_RECORD.id, lb)`), or a plain notice's row, which the engine
        // registers exactly when its record's id is on the list (block 24 holds the engine to that, before its checks).
        const BY_HAND = /_readAgain\.set\((\w+_RECORD)\.id, lb\)/;
        const byHand = [...SOURCE.matchAll(new RegExp(BY_HAND.source, 'g'))].map(m => m[1]);
        const rows = NOTICES.filter(n => n.plain && READ_AGAIN.includes(n.plain.record.id));
        assert.equal(byHand.length + rows.length, READ_AGAIN.length, `one registration per id: ${byHand}, ${rows.map(n => n.overlay)}`);
        for (const [id, overlay] of Object.entries(BY_ID)) {
            const row = ROW_OF(overlay);
            if (row) { assert.equal(row.record.id, id, `${overlay} registers under its own record's id, ${id}`); continue; }
            const iife = IIFE_OF(overlay);
            const rec = BY_HAND.exec(iife)?.[1];
            assert.ok(rec, `${overlay} registers itself`);
            assert.match(SOURCE, new RegExp(`const ${rec} = \\{\\s*id: '${id}'`), `${overlay} registers under its own record's id, ${id}`);
            // BUILT BEFORE "already answered" — or a notice once seen could never be shown again.
            const built = iife.indexOf('createLightbox(');
            const done = iife.indexOf('if (lsGet(DONE_KEY)) return;');
            assert.ok(built >= 0 && done > built, `${overlay}: built before the done check`);
            assert.ok(iife.indexOf('_readAgain.set(') < done, `${overlay}: registered before the done check`);
        }
        for (const n of NOTICES.filter(x => x.plain && !Object.values(BY_ID).includes(x.overlay))) {
            assert.ok(!READ_AGAIN.includes(n.plain.record.id), `${n.overlay} is about its own days: never shown again`);
        }
        for (const left of ['installNoticeLb', 'moveNoticeLb', 'timetableSoonNoticeLb', 'newlinkNoticeLb']) {
            assert.doesNotMatch(IIFE_OF(left), /_readAgain/, `${left} dates or acts: never shown again`);
        }
    });

    for (const [id, overlay] of Object.entries(BY_ID)) {
        test(`${id}: shown again to a member who answered it long ago — at once, through openNoticeIfClear — and nothing is flagged`, async () => {
            mock.timers.setTime(new Date(2027, 2, 1, 9, 0).getTime());   // every one of them past its own end
            const mod = await wire({ accessType: 'named', session: { name: 'G. Miller' }, store: DONE_ALL, present: ALL, expired: true });
            assert.equal(mod.readNoticeAgain(id), true, 'this page holds it');
            _access.decide();
            await _access.promise;
            await drain();
            mock.timers.tick(0);
            const shown = _openedViaHelper.map(lb => lb._cfg.overlay.id);
            assert.deepEqual(shown, [overlay], 'that notice, and only it — none of the queue, all answered');
            assert.equal(_directOpens, 0);
            assert.deepEqual(_writes, [], 'showing it again flags nothing');
        });
    }

    test('never over a locked Calendar, never a notice this page does not hold, never one that is not on the list', async () => {
        mock.timers.setTime(new Date(2026, 11, 5, 9, 0).getTime());
        let mod = await wire({ accessType: 'none', store: DONE_ALL, present: ALL });
        assert.equal(mod.readNoticeAgain('balcombe-street-2026'), true);
        await settleAccess();
        assert.deepEqual(_openedViaHelper, [], 'a locked Calendar: the gate refuses it');

        mod = await wire({ accessType: 'named', store: DONE_ALL, present: ALL });
        for (const id of ['install-app-2026', 'move-to-main-2026', 'nonsense', '']) assert.equal(mod.readNoticeAgain(id), false, `${id || 'empty'}: not one App Notices shows again`);
        mod = await wire({ accessType: 'named', store: DONE_ALL, present: [] });
        assert.equal(mod.readNoticeAgain('balcombe-street-2026'), false, 'no markup, nothing to show');
        await settleAccess();
        assert.deepEqual(_openedViaHelper, []);
    });

    test('asked for by address (?notice=, "Read in full" on another page): taken off the address at once, the rest kept, and opened for a member', async () => {
        /** @type {string[]} */ const replaced = [];
        const g = /** @type {any} */ (globalThis);
        const had = { location: g.location, history: g.history };
        g.location = { href: 'https://myb-roster.web.app/?date=2026-12-05&notice=balcombe-street-2026#x' };
        g.history = { state: { keep: 1 }, replaceState: (/** @type {any} */ st, /** @type {string} */ _t, /** @type {string} */ url) => { replaced.push(`${JSON.stringify(st)} ${url}`); } };
        try {
            mock.timers.setTime(new Date(2026, 11, 5, 9, 0).getTime());
            await wire({ accessType: 'named', session: { name: 'G. Miller' }, store: DONE_ALL, present: ALL });
            await drain();
            assert.deepEqual(replaced, ['{"keep":1} /?date=2026-12-05#x'], 'read once, then taken off — the date and the hash kept, the history state too');
            await settleAccess();
            assert.deepEqual(_openedViaHelper.map(lb => lb._cfg.overlay.id), ['historyNoticeLb']);

            g.location = { href: 'https://myb-roster.web.app/?notice=install-app-2026' };
            replaced.length = 0;
            await wire({ accessType: 'named', session: { name: 'G. Miller' }, store: DONE_ALL, present: [...ALL, 'installNoticeLb'] });
            await drain();
            assert.equal(replaced.length, 1, 'any ?notice= is taken off the address');
            await settleAccess();
            assert.deepEqual(_openedViaHelper, [], 'but a notice not on the list is never opened by it');
        } finally {
            g.location = had.location; g.history = had.history;
        }
    });

    // ONLY A NOTICE THIS DEVICE HAS BEEN SHOWN (owner, 16 Dec 2026; calendar audit B2). Every history notice builds its
    // lightbox before its own date checks, so on 16 December a crafted or forwarded `?notice=christmas-carol-2026` opened
    // the 24 December notice — and closing it set the done flag, so the queue never offered it on that device.
    test('?notice= for a notice not in this device\'s archive opens nothing — not before its day, and its flag is left alone', async () => {
        const g = /** @type {any} */ (globalThis);
        const had = { location: g.location, history: g.history };
        g.location = { href: 'https://myb-roster.web.app/?notice=christmas-carol-2026' };
        g.history = { state: null, replaceState() {} };
        try {
            mock.timers.setTime(new Date(2026, 11, 16, 9, 0).getTime());
            const ARCHIVED_BUT_CAROL = READ_AGAIN.filter((/** @type {string} */ id) => id !== 'christmas-carol-2026');
            const mod = await wire({ accessType: 'named', session: { name: 'G. Miller' }, store: DONE_ALL, present: ALL, inArchive: ARCHIVED_BUT_CAROL });
            await drain();
            await settleAccess();
            assert.deepEqual(_openedViaHelper, [], 'a notice this device was never shown opened by its address');
            assert.equal(mod.readNoticeAgain('christmas-carol-2026'), false, 'and the drawer\'s route refuses it too');
            assert.equal(mod.readNoticeAgain('balcombe-street-2026'), true, 'while one in the archive is still shown again');
            assert.ok(!_writes.some(([k]) => k === 'myb_notice_christmas_carol_2026_done'), 'nothing flagged');
        } finally {
            g.location = had.location; g.history = had.history;
        }
    });
});

describe('21b · a notice whose check throws is skipped quietly, for this load only (calendar audit D4, 16 Dec 2026)', () => {
    // An `alsoWhen` asks other modules (the New link and Selector doors, the Pay audience, the roster). With no catch on
    // the gate's chain a throw there became an unhandled rejection — reported as an app fault — and the notice vanished.
    test('a throw in a notice\'s own question opens nothing, flags nothing and leaves no unhandled rejection', async () => {
        /** @type {unknown[]} */ const unhandled = [];
        const onUnhandled = (/** @type {unknown} */ r) => { unhandled.push(r); };
        process.on('unhandledRejection', onUnhandled);
        const warn = mock.method(console, 'warn', () => {});
        try {
            mock.timers.setTime(new Date(2026, 11, 9, 9, 0).getTime());
            // The New link notice's question reads the session's name; this session cannot say it.
            const throwing = { get name() { throw new Error('the roster could not be read'); } };
            await wire({ accessType: 'named', session: /** @type {any} */ (throwing), route: null, present: ['newlinkNoticeLb', 'newlinkNoticeGo'] });
            await settleAccess();
            await new Promise(r => setImmediate(r));
            assert.deepEqual(_openedViaHelper, [], 'opened on a question that never answered');
            assert.deepEqual(_writes, [], 'flagged, so the next load would never ask again');
            assert.deepEqual(unhandled, [], 'the throw escaped as an unhandled rejection');
            assert.ok(warn.mock.calls.some(c => /check failed/.test(String(c.arguments[0]))), 'and it is said, quietly, in the console');
        } finally {
            process.off('unhandledRejection', onUnhandled);
            warn.mock.restore();
        }
    });
});

describe('22 · the Beatles at Marylebone: the third history notice, after the Great Central one, for every member, 6 Dec – 31 Jan (owner, 4 Dec 2026)', () => {
    // The other history notices' shape, so the same costs: shown on the load another is answered, two asks share a
    // visit; flagged before its Sunday, a device never sees it; a date the sources disagree on, stated as fact.
    const BT = /** @type {{ overlay: string, audience: string, follows: string|null, starts: number|null }} */ (NOTICES.find(n => n.overlay === 'beatlesNoticeLb'));
    const GC = /** @type {{ overlay: string }} */ (NOTICES.find(n => n.overlay === 'greatCentralNoticeLb'));
    const DONE = DONE_KEY_OF(BT);
    const ROW = ROW_OF('beatlesNoticeLb');   // a row of the plain table: the engine's own duties are block 24's
    const DEC_7 = new Date(2026, 11, 7, 9, 0).getTime();
    const opened = () => /** @type {any} */ (_openedViaHelper.find(lb => lb._cfg.overlay.id === BT.overlay));
    const here = new URL('.', REPO_ROOT_URL);
    const html = readFileSync(new URL('./index.html', here), 'utf8');
    const at = html.indexOf('<div id="beatlesNoticeLb"');
    const block = html.slice(at, html.indexOf('\n    </div>\n', at));
    const ON_DESK = { accessType: /** @type {const} */ ('named'), route: null, session: { name: 'G. Miller' },
                      store: { [DONE_KEY_OF(GC)]: '1' }, present: [BT.overlay, 'beatlesNoticeGo'] };

    test('in the matrix, members only, its own key, no snooze, Sunday 6 December to the end of 31 January, straight after the REAL Great Central key', () => {
        assert.ok(BT, 'found by the same pattern as every other notice');
        assert.equal(BT.audience, 'members');
        assert.equal(DONE, 'myb_notice_beatles_2026_done');
        assert.equal(BT.starts, new Date(2026, 11, 6).getTime(), 'STARTS is Sunday 6 December (owner)');
        assert.equal(ROW.lastDay, '31 Jan 2027');
        assert.equal(BT.follows, DONE_KEY_OF(GC), 'after the Great Central notice, which follows the Balcombe Street one');
        assert.match(SOURCE, /myb_notice_great_central_2026_done: \['31 Jan 2027', 1\]/, 'whose end FOLLOWED_ENDS records');
        assert.equal(NOTICES[NOTICES.length - 10].overlay, BT.overlay, 'wired last but for the nine history notices that follow it in turn (block 24)');
    });

    test('straight after the Great Central notice — not before it, not on 5 December — and unflagged until answered', async () => {
        mock.timers.setTime(DEC_7);
        await wire({ ...ON_DESK, store: {} });
        await settleAccess();
        assert.equal(opened(), undefined, 'waits for the Great Central notice');
        await wire(ON_DESK);
        await settleAccess();
        assert.ok(opened());
        assert.deepEqual(_writes, []);
        mock.timers.setTime(new Date(2026, 11, 5, 21, 0).getTime());
        await wire(ON_DESK);
        await settleAccess();
        assert.equal(opened(), undefined, 'the evening before its Sunday');
        assert.deepEqual(_writes, []);
    });

    test('its link (out of the app) and the close answer it; archived on OPEN under History, in words that stay true', async () => {
        mock.timers.setTime(DEC_7);
        await wire(ON_DESK);
        await settleAccess();
        const lb = opened();
        lb._cfg.onOpen();
        const filed = _archived.find(n => n.id === 'beatles-2026');
        assert.ok(filed);
        assert.equal(filed.section, 'History');
        assert.equal(filed.date, '6 Dec 2026');
        assert.doesNotMatch(filed.title + filed.body, /\btoday\b|\bthis (week|month)\b|\banniversary\b|\byears? ago\b|!/i);
        document.getElementById('beatlesNoticeGo').target = '_blank';
        _listeners.get('beatlesNoticeGo:click')?.({ preventDefault() {} });
        assert.deepEqual(_writes, [[DONE, '1']]);
        assert.deepEqual(_closed, [BT.overlay]);
        assert.ok(!block.includes('notice-later'), 'no Not now');
    });

    test('its words: the film, the place, "Sundays in April 1964" (the sources disagree on the first day), calm; the BFI\'s article', () => {
        assert.ok(block.includes('<div class="notice-badge notice-badge--history">📜 History</div>'));
        assert.ok(block.includes('<div class="lightbox-app-name">The Beatles at Marylebone</div>'));
        assert.ok(block.includes('<div class="notice-date">Posted 6 December 2026 <span class="notice-series">· 3 of 12</span></div>'));
        const text = block.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ');
        assert.match(text, /The opening of A Hard Day’s Night , the Beatles running from screaming fans to catch a train, was filmed here on Sundays in April 1964, while the station was closed\./);
        assert.match(text, /The chase alongside a long brick wall is Boston Place, the street beside the station\./);
        assert.doesNotMatch(text, /\b(?:5|12)(?:th)? April\b|!/, 'no single filming day stated as fact, no exclamation marks');
        assert.match(block, /href="https:\/\/www\.bfi\.org\.uk\/features\/how-beatles-london-looks-today-60-years-hard-days-night" id="beatlesNoticeGo" class="notice-cta" target="_blank" rel="noopener">Read the full story &rarr;</);
        assert.match(block, /<figcaption class="notice-photo-credit">Boston Place, 2011 · <a /, 'the photo says what it is: the street, not the Beatles');
    });
});

describe('23 · Wembley’s tower that never was: the fourth history notice, after the Beatles one, for every member, 8 Dec – 31 Jan (owner, 4 Dec 2026)', () => {
    // The other history notices' shape, so the same costs: shown on the load another is answered, two asks share a
    // visit; flagged before its Tuesday, a device never sees it; a height or a year the sources disagree on, stated as fact.
    const WT = /** @type {{ overlay: string, audience: string, follows: string|null, starts: number|null }} */ (NOTICES.find(n => n.overlay === 'watkinNoticeLb'));
    const BT = /** @type {{ overlay: string }} */ (NOTICES.find(n => n.overlay === 'beatlesNoticeLb'));
    const DONE = DONE_KEY_OF(WT);
    const ROW = ROW_OF('watkinNoticeLb');   // a row of the plain table: the engine's own duties are block 24's
    const DEC_9 = new Date(2026, 11, 9, 9, 0).getTime();
    const opened = () => /** @type {any} */ (_openedViaHelper.find(lb => lb._cfg.overlay.id === WT.overlay));
    const here = new URL('.', REPO_ROOT_URL);
    const html = readFileSync(new URL('./index.html', here), 'utf8');
    const at = html.indexOf('<div id="watkinNoticeLb"');
    const block = html.slice(at, html.indexOf('\n    </div>\n', at));
    const ON_DESK = { accessType: /** @type {const} */ ('named'), route: null, session: { name: 'G. Miller' },
                      store: { [DONE_KEY_OF(BT)]: '1' }, present: [WT.overlay, 'watkinNoticeGo'] };

    test('in the matrix, members only, its own key, no snooze, Tuesday 8 December to the end of 31 January, straight after the REAL Beatles key', () => {
        assert.ok(WT, 'found by the same pattern as every other notice');
        assert.equal(WT.audience, 'members');
        assert.equal(DONE, 'myb_notice_watkins_tower_2026_done');
        assert.equal(WT.starts, new Date(2026, 11, 8).getTime(), 'STARTS is Tuesday 8 December (owner)');
        assert.equal(ROW.lastDay, '31 Jan 2027');
        assert.equal(WT.follows, DONE_KEY_OF(BT), 'after the Beatles notice, which follows the Great Central one');
        assert.match(SOURCE, /myb_notice_beatles_2026_done: \['31 Jan 2027', 1\]/, 'whose end FOLLOWED_ENDS records');
        assert.equal(NOTICES[NOTICES.length - 9].overlay, WT.overlay, 'wired last but for the eight history notices that follow it (blocks 25–31)');
    });

    test('straight after the Beatles notice — not before it, not on 7 December — and unflagged until answered', async () => {
        mock.timers.setTime(DEC_9);
        await wire({ ...ON_DESK, store: {} });
        await settleAccess();
        assert.equal(opened(), undefined, 'waits for the Beatles notice');
        await wire(ON_DESK);
        await settleAccess();
        assert.ok(opened());
        assert.deepEqual(_writes, []);
        mock.timers.setTime(new Date(2026, 11, 7, 21, 0).getTime());
        await wire(ON_DESK);
        await settleAccess();
        assert.equal(opened(), undefined, 'the evening before its Tuesday');
        assert.deepEqual(_writes, []);
    });

    test('its link (out of the app) and the close answer it; archived on OPEN under History, in words that stay true', async () => {
        mock.timers.setTime(DEC_9);
        await wire(ON_DESK);
        await settleAccess();
        const lb = opened();
        lb._cfg.onOpen();
        const filed = _archived.find(n => n.id === 'watkins-tower-2026');
        assert.ok(filed);
        assert.equal(filed.section, 'History');
        assert.equal(filed.date, '8 Dec 2026');
        assert.doesNotMatch(filed.title + filed.body, /\btoday\b|\bthis (week|month)\b|\banniversary\b|\byears? ago\b|!/i);
        document.getElementById('watkinNoticeGo').target = '_blank';
        _listeners.get('watkinNoticeGo:click')?.({ preventDefault() {} });
        assert.deepEqual(_writes, [[DONE, '1']]);
        assert.deepEqual(_closed, [WT.overlay]);
        assert.ok(!block.includes('notice-later'), 'no Not now');
    });

    test('its words: Watkin, the line into Marylebone, the first stage, "blown up by 1907", the stadium and our station since 1906, calm; Wikipedia\'s article', () => {
        assert.ok(block.includes('<div class="notice-badge notice-badge--history">📜 History</div>'));
        assert.ok(block.includes('<div class="lightbox-app-name">Wembley’s tower that never was</div>'));
        assert.ok(block.includes('<div class="notice-date">Posted 8 December 2026 <span class="notice-series">· 4 of 12</span></div>'));
        const text = block.replace(/<!--[\s\S]*?-->/g, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ');
        assert.match(text, /Sir Edward Watkin, the railway chairman behind the line into Marylebone, began a tower at Wembley Park in the 1890s to outdo the Eiffel Tower\./);
        assert.match(text, /Only its first stage, about 47 metres high, was built\./);
        assert.match(text, /The ground sank, the money ran out, and it was blown up by 1907\./);
        assert.match(text, /Wembley Stadium was built on the site in 1923\. Our trains have stopped nearby since 1906, at the station first called Wembley Hill\./);
        // The sources give 358 m or 366 m for the plan, and 1904 or 1907 for the dynamite: neither is stated as fact.
        assert.doesNotMatch(text, /\b(?:358|366|1,?175|1,?200)\b|\b(?:in|from) 1904\b|!/, 'no disputed height or demolition year, no exclamation marks');
        assert.match(block, /href="https:\/\/en\.wikipedia\.org\/wiki\/Watkin%27s_Tower" id="watkinNoticeGo" class="notice-cta" target="_blank" rel="noopener">Read the full story &rarr;</);
        assert.match(block, /<figcaption class="notice-photo-credit">Wembley Tower, about 1900 · <a /, 'the photo says what and when');
    });
});

describe('24 · every plain notice — the 📜 History series and the two seasonal messages — is a row, wired by the one engine (Dec 2026; a table since 16 Dec 2026)', () => {
    // What a wrong answer costs: a notice built by hand drifts from the rest — a link that does not answer it, a close
    // that does not retire it, a notice App Notices cannot show again, one that opens on the load another is answered.
    // The engine's duties are proved through each notice's own block (18–33); this holds that every plain notice is a
    // row it runs, that it does each duty in the order that makes it true, and that the rows are wired in their place.
    const html = readFileSync(new URL('./index.html', REPO_ROOT_URL), 'utf8');
    const history = [...html.matchAll(/<div id="(\w+NoticeLb)"[\s\S]*?\n {4}<\/div>\n/g)]
        .filter(m => m[0].includes('notice-badge--history')).map(m => m[1]);

    test('premise: the page carries history notices', () => {
        assert.ok(history.length >= 4, `found ${history.length}`);
    });
    test('each says where it stands in the series, "· N of 12", N its place in that order (owner, 5 Dec 2026)', () => {
        // The numbering is written by hand into each notice's date line, so a notice added, dropped or moved in the
        // order, with its number left as it was, is the failure this catches.
        const ORDER = ['historyNoticeLb', 'greatCentralNoticeLb', 'beatlesNoticeLb', 'watkinNoticeLb', 'closureNoticeLb', 'revampNoticeLb', 'platformsNoticeLb', 'westHampsteadNoticeLb', 'bankJobNoticeLb', 'shooterNoticeLb', 'evergreenNoticeLb', 'carolNoticeLb'];
        const page = readFileSync(new URL('./index.html', new URL('.', REPO_ROOT_URL)), 'utf8');
        ORDER.forEach((overlay, i) => {
            const at = page.indexOf(`<div id="${overlay}"`);
            const date = /<div class="notice-date">Posted \d+ December 2026 <span class="notice-series">· (\d+) of (\d+)<\/span><\/div>/.exec(page.slice(at, at + 1200));
            assert.ok(date, `${overlay} carries its number`);
            assert.deepEqual([Number(date[1]), Number(date[2])], [i + 1, ORDER.length], overlay);
        });
        assert.equal((page.match(/class="notice-series"/g) ?? []).length, ORDER.length, 'and no other notice is numbered');
    });

    test('they are the last notices wired, in their order, each straight after the one before', () => {
        const ORDER = ['historyNoticeLb', 'greatCentralNoticeLb', 'beatlesNoticeLb', 'watkinNoticeLb', 'closureNoticeLb', 'revampNoticeLb', 'platformsNoticeLb', 'westHampsteadNoticeLb', 'bankJobNoticeLb', 'shooterNoticeLb', 'evergreenNoticeLb', 'carolNoticeLb'];
        assert.deepEqual(NOTICES.slice(-ORDER.length).map(n => n.overlay), ORDER, 'the tail of the queue');
        assert.deepEqual([...history].sort(), [...ORDER].sort(), 'every history notice in the markup is in it');
        for (let i = 1; i < ORDER.length; i++) {
            const n = /** @type {{ overlay: string, follows: string|null, starts: number|null }} */ (NOTICES.find(x => x.overlay === ORDER[i]));
            const before = /** @type {{ overlay: string, starts: number|null }} */ (NOTICES.find(x => x.overlay === ORDER[i - 1]));
            assert.equal(n.follows, DONE_KEY_OF(before), `${ORDER[i]} follows ${ORDER[i - 1]}`);
            assert.ok(/** @type {number} */ (n.starts) > /** @type {number} */ (before.starts), `${ORDER[i]} starts after ${ORDER[i - 1]}`);
            assert.match(SOURCE, new RegExp(`${DONE_KEY_OF(before)}: \\['31 Jan 2027', 1\\]`), `${ORDER[i - 1]}'s end is in FOLLOWED_ENDS`);
        }
    });
    for (const overlay of history) {
        test(`${overlay} is a row of HISTORY_NOTICES, whose markup carries the ids the engine reads`, () => {
            assert.ok(HISTORY_NOTICES.some((/** @type {any} */ r) => r.overlay === overlay), `${overlay} is not in the table`);
            assert.doesNotMatch(SOURCE, new RegExp(`getElementById\\('${overlay}'\\)`), 'never built by hand as well');
            const prefix = overlay.replace(/Lb$/, '');
            assert.match(html, new RegExp(`id="${prefix}Content"[\\s\\S]*?id="${prefix}Close"`), 'its content and ✕ carry the ids the engine reads');
        });
    }
    test('every row\'s markup is on the page, with its ids — the seasonal two included', () => {
        for (const r of [...SEASON_NOTICES, ...HISTORY_NOTICES]) {
            const prefix = r.overlay.replace(/Lb$/, '');
            assert.match(html, new RegExp(`<div id="${r.overlay}"[\\s\\S]*?id="${prefix}Content"[\\s\\S]*?id="${prefix}Close"`), r.overlay);
            for (const id of r.links ?? []) assert.ok(html.includes(`id="${id}"`), `${r.overlay}: its link #${id} is in its markup`);
            assert.match(r.lastDay, /^\d{1,2} [A-Z][a-z]{2} \d{4}$/, `${r.overlay}: lastDay is an isNoticeExpired day`);
            assert.ok(r.starts instanceof Date && !Number.isNaN(r.starts.getTime()), `${r.overlay}: starts is a date`);
        }
    });
    test('the engine does each duty, in the order that makes it true', () => {
        const body = /function _wirePlainNotice\([\s\S]*?\n\}/.exec(SOURCE)?.[0] ?? '';
        const at = (/** @type {string} */ text) => { const i = body.indexOf(text); assert.ok(i >= 0, `the engine no longer says: ${text}`); return i; };
        assert.match(body, /onOpen\(\) \{ archiveNotice\(n\.record\); \}/, 'archived on OPEN: a link may leave the app');
        assert.match(body, /onClose\(\) \{ markDone\(\); \}/, 'any close retires it');
        const links = at('for (const id of n.links ?? []) _wireNoticeLink(id, lb, markDone);');
        const again = at('if (noticeReadsAgain(n.record.id)) _readAgain.set(n.record.id, lb);');
        const done = at('if (lsGet(n.doneKey)) return;');
        const ended = at('if (isNoticeExpired(n.lastDay, 1)) { markDone(); return; }');
        const early = at('if (Date.now() < n.starts.getTime()) return;');
        const waits = at('followedDone(w.key)');
        const gate = at("_openWhenAudienceAllows(lb, 'members',");
        assert.ok(links < done && again < done, 'built, linked and registered BEFORE "already answered" — or a notice once seen could never be shown again');
        assert.ok(done < ended && ended < early && early < waits && waits < gate, 'done, ended (flagged unseen), not yet due (UNFLAGGED), waiting, then the gate');
        assert.doesNotMatch(body, /SNOOZE|NoticeLater/, 'a one-off: no snooze, no "Not now"');
    });
    test('the seasonal rows are wired before every hand-written notice, and the history rows after them all', () => {
        const fn = SOURCE.slice(SOURCE.indexOf('export function initCalendarNotices('));
        const season = fn.indexOf('for (const n of SEASON_NOTICES) _wirePlainNotice(n);');
        const history = fn.indexOf('for (const n of HISTORY_NOTICES) _wirePlainNotice(n);');
        assert.ok(season >= 0 && history >= 0, 'both tables are wired');
        assert.ok(season < fn.indexOf('(function () {'), 'the seasonal messages ask for the screen first');
        assert.ok(history > fn.lastIndexOf('}());'), 'the history series comes last');
        assert.equal(NOTICES[0].overlay, SEASON_NOTICES[0].overlay, 'and the matrix reads them in that order');
    });
});

describe('25 · the station that nearly closed (10 Dec) and how the line was rebuilt (12 Dec): history notices five and six (owner, 4 Dec 2026)', () => {
    // The order, the builder and the photos are blocks 20 and 24. Here: their dates, and their words against the sources —
    // what the research could stand behind, and the claims it could not, kept out.
    const here = new URL('.', REPO_ROOT_URL);
    const html = readFileSync(new URL('./index.html', here), 'utf8');
    const words = (/** @type {string} */ overlay) => {
        const at = html.indexOf(`<div id="${overlay}"`);
        return html.slice(at, html.indexOf('\n    </div>\n', at)).replace(/<!--[\s\S]*?-->/g, ' ').replace(/<[^>]+>/g, ' ')
            .replace(/&nbsp;/g, ' ').replace(/&rarr;/g, '→').replace(/\s+/g, ' ');
    };
    const ON_DESK = { accessType: /** @type {const} */ ('named'), route: null, session: { name: 'G. Miller' } };
    const opened = (/** @type {string} */ overlay) => /** @type {any} */ (_openedViaHelper.find(lb => lb._cfg.overlay.id === overlay));

    for (const [overlay, key, day, follows, recordId, recordDate] of /** @type {const} */ ([
        ['closureNoticeLb', 'myb_notice_marylebone_closure_2026_done', 10, 'myb_notice_watkins_tower_2026_done', 'marylebone-closure-2026', '10 Dec 2026'],
        ['revampNoticeLb', 'myb_notice_marylebone_revamp_2026_done', 12, 'myb_notice_marylebone_closure_2026_done', 'marylebone-revamp-2026', '12 Dec 2026'],
    ])) {
        test(`${overlay}: its own key, members only, from ${day} December to the end of 31 January, after ${follows}; not the evening before`, async () => {
            const n = /** @type {{ overlay: string, audience: string, follows: string|null, starts: number|null }} */ (NOTICES.find(x => x.overlay === overlay));
            assert.equal(DONE_KEY_OF(n), key);
            assert.equal(n.audience, 'members');
            assert.equal(n.starts, new Date(2026, 11, day).getTime());
            assert.equal(n.follows, follows);
            assert.equal(ROW_OF(overlay)?.lastDay, '31 Jan 2027');
            mock.timers.setTime(new Date(2026, 11, day - 1, 21, 0).getTime());
            await wire({ ...ON_DESK, store: { [follows]: '1' }, present: [overlay, overlay.replace(/Lb$/, 'Go')] });
            await settleAccess();
            assert.equal(opened(overlay), undefined, 'the evening before its day');
            mock.timers.setTime(new Date(2026, 11, day, 9, 0).getTime());
            await wire({ ...ON_DESK, store: { [follows]: '1' }, present: [overlay, overlay.replace(/Lb$/, 'Go')] });
            await settleAccess();
            const lb = opened(overlay);
            assert.ok(lb, 'on its day, once the one before is answered');
            assert.deepEqual(_writes, [], 'unflagged until answered');
            lb._cfg.onOpen();
            const filed = _archived.find(r => r.id === recordId);
            assert.equal(filed?.section, 'History');
            assert.equal(filed?.date, recordDate);
            assert.doesNotMatch(filed.title + filed.body, /\btoday\b|\bthis (week|month)\b|\banniversary\b|\byears? ago\b|!/i);
        });
    }

    test('the closure: 1984, the coach road, two years, 30 April 1986, and why — never Network SouthEast, never one person', () => {
        const text = words('closureNoticeLb');
        assert.match(text, /The station that nearly closed/);
        assert.match(text, /In March 1984 British Rail announced plans to close Marylebone and the lines into it from Harrow and Northolt\./);
        assert.match(text, /Studies looked at turning the line into a road for coaches, with the station as a coach terminal\./);
        assert.match(text, /Passengers, councils and MPs fought it for two years\. On 30 April 1986 the plan was dropped/);
        // Network SouthEast was launched on 10 June 1986, six weeks AFTER the reprieve; "notices posted at the station"
        // has one source; no single person is named as having saved it.
        assert.doesNotMatch(text, /Network ?SouthEast|NSE|notices? (were )?posted|Chris Green|saved by|!/);
        assert.match(html, /href="https:\/\/archive\.londonreconnections\.com\/2014\/near-terminal-case-saving-marylebone-rail-road-conversion\/" id="closureNoticeGo" class="notice-cta" target="_blank" rel="noopener">/);
    });

    test('the rebuilding: the whole line at once, the 1990 signal box, platforms 2 and 3 on the cab road, Class 165s from 1991 — no cost', () => {
        const text = words('revampNoticeLb');
        assert.match(text, /How the line was rebuilt/);
        assert.match(text, /After the reprieve the Chiltern line was rebuilt as a whole, track, signals and trains together\./);
        assert.match(text, /A new signal box at Marylebone took over in 1990\./);
        assert.match(text, /today’s platforms 2 and 3 were built on the old cab road down the middle of the station/);
        assert.match(text, /From 1991 new Class 165 Turbo trains replaced the 1960s diesels\./);
        assert.match(text, /Two of the original platforms and one of the three roof spans came down, their land later sold for offices/);
        // The sources give £12.5m, £60m, £75m and £85m, and the train shed "span" is unsourced: none is stated. The land
        // was sold in the mid-1990s (the Architects' Journal, 1998), so never "sold to help pay" for the 1980s work.
        assert.doesNotMatch(text, /£|\bmillion\b|help pay|!/);
        assert.match(html, /href="https:\/\/en\.wikipedia\.org\/wiki\/Marylebone_station" id="revampNoticeGo" class="notice-cta" target="_blank" rel="noopener">/);
    });
});

describe('26 · the station meant to be twice the size (14 Dec): history notice seven (owner, 4 Dec 2026)', () => {
    // The order, the builder and the photo are blocks 20 and 24. Here: its day, and its words against the sources —
    // eight planned and four built (Dow, via Wikipedia), never the poorly sourced "ten" or "six extra".
    const html = readFileSync(new URL('./index.html', new URL('.', REPO_ROOT_URL)), 'utf8');
    const at = html.indexOf('<div id="platformsNoticeLb"');
    const block = html.slice(at, html.indexOf('\n    </div>\n', at));
    const text = block.replace(/<!--[\s\S]*?-->/g, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ');
    const KEY = 'myb_notice_marylebone_platforms_2026_done';
    const FOLLOWS = 'myb_notice_marylebone_revamp_2026_done';
    const opened = () => /** @type {any} */ (_openedViaHelper.find(lb => lb._cfg.overlay.id === 'platformsNoticeLb'));
    const ON_DESK = { accessType: /** @type {const} */ ('named'), route: null, session: { name: 'G. Miller' },
                      store: { [FOLLOWS]: '1' }, present: ['platformsNoticeLb', 'platformsNoticeGo'] };

    test('its own key, members only, from Monday 14 December to the end of 31 January, after the rebuilding notice; not the evening before', async () => {
        const n = /** @type {{ overlay: string, audience: string, follows: string|null, starts: number|null }} */ (NOTICES.find(x => x.overlay === 'platformsNoticeLb'));
        assert.equal(DONE_KEY_OF(n), KEY);
        assert.equal(n.audience, 'members');
        assert.equal(n.starts, new Date(2026, 11, 14).getTime());
        assert.equal(n.follows, FOLLOWS);
        assert.equal(NOTICES[NOTICES.length - 6].overlay, 'platformsNoticeLb', 'wired last but for the five history notices after it (blocks 27–31)');
        mock.timers.setTime(new Date(2026, 11, 13, 21, 0).getTime());
        await wire(ON_DESK);
        await settleAccess();
        assert.equal(opened(), undefined, 'the evening before its day');
        mock.timers.setTime(new Date(2026, 11, 14, 9, 0).getTime());
        await wire(ON_DESK);
        await settleAccess();
        const lb = opened();
        assert.ok(lb);
        assert.deepEqual(_writes, []);
        lb._cfg.onOpen();
        const filed = _archived.find(r => r.id === 'marylebone-platforms-2026');
        assert.equal(filed?.section, 'History');
        assert.equal(filed?.date, '14 Dec 2026');
        assert.doesNotMatch(filed.title + filed.body, /\btoday\b|\bthis (week|month)\b|\banniversary\b|\byears? ago\b|!/i);
    });

    test('its words: half the planned platforms, four of eight, nearly four times the estimate, the round building, six today', () => {
        assert.ok(block.includes('<div class="lightbox-app-name">The station meant to be twice the size</div>'));
        assert.ok(block.includes('<div class="notice-date">Posted 14 December 2026 <span class="notice-series">· 7 of 12</span></div>'));
        assert.match(text, /Marylebone opened in 1899 with half the platforms the Great Central planned\./);
        assert.match(text, /The line to London had cost nearly four times its estimate, so only four of eight were built/);
        assert.match(text, /Offices later filled the spare land, and the round building beyond platforms 5 and 6 stands there today\./);
        assert.match(text, /Those two platforms, added in 2006 on old sidings, bring the total to six\./);
        // "Ten platforms" and "six extra" are poorly sourced; nothing says Watkin's retirement caused it, or that 2006
        // "completed" the plan.
        assert.doesNotMatch(text, /\bten\b|six extra|Watkin|complet|!/i);
        assert.match(block, /href="https:\/\/en\.wikipedia\.org\/wiki\/Marylebone_station" id="platformsNoticeGo" class="notice-cta" target="_blank" rel="noopener">/);
    });
});

describe('27 · the interchange that never was (16 Dec): history notice eight, West Hampstead (owner, 4 Dec 2026)', () => {
    // The order, the builder and the photo are blocks 20 and 24. Here: its day, and its words against the sources — the
    // benefits as the promoters argued them and Network Rail confirmed, and the reasons it went nowhere.
    const html = readFileSync(new URL('./index.html', new URL('.', REPO_ROOT_URL)), 'utf8');
    const at = html.indexOf('<div id="westHampsteadNoticeLb"');
    const block = html.slice(at, html.indexOf('\n    </div>\n', at));
    const text = block.replace(/<!--[\s\S]*?-->/g, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ');
    const KEY = 'myb_notice_west_hampstead_2026_done';
    const FOLLOWS = 'myb_notice_marylebone_platforms_2026_done';
    const opened = () => /** @type {any} */ (_openedViaHelper.find(lb => lb._cfg.overlay.id === 'westHampsteadNoticeLb'));
    const ON_DESK = { accessType: /** @type {const} */ ('named'), route: null, session: { name: 'G. Miller' },
                      store: { [FOLLOWS]: '1' }, present: ['westHampsteadNoticeLb', 'westHampsteadNoticeGo'] };

    test('its own key, members only, from Wednesday 16 December to the end of 31 January, after the platforms notice; not the evening before', async () => {
        const n = /** @type {{ overlay: string, audience: string, follows: string|null, starts: number|null }} */ (NOTICES.find(x => x.overlay === 'westHampsteadNoticeLb'));
        assert.equal(DONE_KEY_OF(n), KEY);
        assert.equal(n.audience, 'members');
        assert.equal(n.starts, new Date(2026, 11, 16).getTime());
        assert.equal(n.follows, FOLLOWS);
        assert.equal(NOTICES[NOTICES.length - 5].overlay, 'westHampsteadNoticeLb', 'wired last but for the four history notices after it (blocks 28–31)');
        mock.timers.setTime(new Date(2026, 11, 15, 21, 0).getTime());
        await wire(ON_DESK);
        await settleAccess();
        assert.equal(opened(), undefined, 'the evening before its day');
        mock.timers.setTime(new Date(2026, 11, 16, 9, 0).getTime());
        await wire(ON_DESK);
        await settleAccess();
        const lb = opened();
        assert.ok(lb);
        assert.deepEqual(_writes, []);
        lb._cfg.onOpen();
        const filed = _archived.find(r => r.id === 'west-hampstead-2026');
        assert.equal(filed?.section, 'History');
        assert.equal(filed?.date, '16 Dec 2026');
        assert.doesNotMatch(filed.title + filed.body, /\btoday\b|\bthis (week|month)\b|\banniversary\b|\byears? ago\b|!/i);
    });

    test('its words: through without stopping, the 2001 and 2003 proposals, the benefits, 2007, and Network Rail\'s 2011 reasons', () => {
        assert.ok(block.includes('<div class="lightbox-app-name">The interchange that never was</div>'));
        assert.ok(block.includes('<div class="notice-date">Posted 16 December 2026 <span class="notice-series">· 8 of 12</span></div>'));
        assert.match(text, /Our trains pass West Hampstead’s Jubilee, Thameslink and Overground stations without stopping\./);
        assert.match(text, /In 2001 and 2003 Chiltern proposed platforms there, putting Canary Wharf, the City, Gatwick and Luton one change away, avoiding central London\./);
        assert.match(text, /It was deferred in 2007\. In 2011 Network Rail said it could relieve Marylebone, but given its cost, and more crowding at an already busy Jubilee line station, no backer was found\./);
        // No source says Baker Street or the Metropolitan line would have been relieved; no passenger forecast exists;
        // Chiltern's commercial motive is unsourced; nothing says the idea is dead for good.
        assert.doesNotMatch(text, /Baker Street|Metropolitan|passengers a (day|year)|profit|never will|!/);
        assert.match(block, /href="https:\/\/en\.wikipedia\.org\/wiki\/Stations_in_West_Hampstead" id="westHampsteadNoticeGo" class="notice-cta" target="_blank" rel="noopener">/);
    });
});

describe('28 · the Baker Street bank job (18 Dec): history notice nine (owner, 5 Dec 2026)', () => {
    // The order, the builder and the photo are blocks 20 and 24. Here: its day, and its words against the sources —
    // naming no one (the Balcombe Street rule), and never the disputed D-Notice, the royal secrets or one figure for the haul.
    const html = readFileSync(new URL('./index.html', new URL('.', REPO_ROOT_URL)), 'utf8');
    const at = html.indexOf('<div id="bankJobNoticeLb"');
    const block = html.slice(at, html.indexOf('\n    </div>\n', at));
    const text = block.replace(/<!--[\s\S]*?-->/g, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ');
    const KEY = 'myb_notice_baker_street_bank_2026_done';
    const FOLLOWS = 'myb_notice_west_hampstead_2026_done';
    const opened = () => /** @type {any} */ (_openedViaHelper.find(lb => lb._cfg.overlay.id === 'bankJobNoticeLb'));
    const ON_DESK = { accessType: /** @type {const} */ ('named'), route: null, session: { name: 'G. Miller' },
                      store: { [FOLLOWS]: '1' }, present: ['bankJobNoticeLb', 'bankJobNoticeGo'] };

    test('its own key, members only, from Friday 18 December to the end of 31 January, after West Hampstead; not the evening before', async () => {
        const n = /** @type {{ overlay: string, audience: string, follows: string|null, starts: number|null }} */ (NOTICES.find(x => x.overlay === 'bankJobNoticeLb'));
        assert.equal(DONE_KEY_OF(n), KEY);
        assert.equal(n.audience, 'members');
        assert.equal(n.starts, new Date(2026, 11, 18).getTime());
        assert.equal(n.follows, FOLLOWS);
        assert.equal(NOTICES[NOTICES.length - 4].overlay, 'bankJobNoticeLb', 'wired last but for the three history notices after it (blocks 29–31)');
        mock.timers.setTime(new Date(2026, 11, 17, 21, 0).getTime());
        await wire(ON_DESK);
        await settleAccess();
        assert.equal(opened(), undefined, 'the evening before its day');
        mock.timers.setTime(new Date(2026, 11, 18, 9, 0).getTime());
        await wire(ON_DESK);
        await settleAccess();
        const lb = opened();
        assert.ok(lb);
        assert.deepEqual(_writes, []);
        lb._cfg.onOpen();
        const filed = _archived.find(r => r.id === 'baker-street-bank-2026');
        assert.equal(filed?.section, 'History');
        assert.equal(filed?.date, '18 Dec 2026');
        assert.doesNotMatch(filed.title + filed.body, /\btoday\b|\bthis (week|month)\b|\banniversary\b|\byears? ago\b|!/i);
    });

    test('its words: September 1971, the tunnel, the corner, the radio amateur, hundreds of banks, four jailed — naming no one', () => {
        assert.ok(block.includes('<div class="lightbox-app-name">The Baker Street bank job</div>'));
        assert.ok(block.includes('<div class="notice-date">Posted 18 December 2026 <span class="notice-series">· 9 of 12</span></div>'));
        assert.match(text, /One weekend in September 1971, a gang tunnelled about 40 feet from a leather-goods shop, under a restaurant, into the vault of the Lloyds Bank on the corner of Baker Street and Marylebone Road, near the station\./);
        assert.match(text, /A radio amateur overheard their walkie-talkies and told the police, who checked hundreds of banks, that one included, and missed it\. Four men were jailed; what was taken has never been known\. The story inspired the 2008 film The Bank Job ?\./);
        // No names (the Balcombe Street rule); nothing disputed — the D-Notice, royal or political secrets — and no
        // single figure for the haul (£150,000 to nearly £4m are given).
        assert.doesNotMatch(text, /Wolfe|Stephens?|Tucker|Gavin|Rowlands?|D-Notice|Princess|Margaret|royal|minister|£|\d+ million|!/i);
        assert.match(block, /href="https:\/\/en\.wikipedia\.org\/wiki\/Baker_Street_robbery" id="bankJobNoticeGo" class="notice-cta" target="_blank" rel="noopener">/);
    });
});

describe('29 · the founder of Chiltern Railways (20 Dec): history notice ten, Adrian Shooter (owner, 5 Dec 2026)', () => {
    // The order, the builder and the photo are blocks 20 and 24. Here: its day, and its words against the sources —
    // what he did FOR CHILTERN (owner), never "Sir" (he was CBE), never Oxford (it opened after he retired), and no
    // passenger figure or "most punctual" claim the sources do not carry for his years.
    const html = readFileSync(new URL('./index.html', new URL('.', REPO_ROOT_URL)), 'utf8');
    const at = html.indexOf('<div id="shooterNoticeLb"');
    const block = html.slice(at, html.indexOf('\n    </div>\n', at));
    const text = block.replace(/<!--[\s\S]*?-->/g, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ');
    const KEY = 'myb_notice_adrian_shooter_2026_done';
    const FOLLOWS = 'myb_notice_baker_street_bank_2026_done';
    const opened = () => /** @type {any} */ (_openedViaHelper.find(lb => lb._cfg.overlay.id === 'shooterNoticeLb'));
    const ON_DESK = { accessType: /** @type {const} */ ('named'), route: null, session: { name: 'G. Miller' },
                      store: { [FOLLOWS]: '1' }, present: ['shooterNoticeLb', 'shooterNoticeGo'] };

    test('its own key, members only, from Sunday 20 December to the end of 31 January, after the bank job; not the evening before', async () => {
        const n = /** @type {{ overlay: string, audience: string, follows: string|null, starts: number|null }} */ (NOTICES.find(x => x.overlay === 'shooterNoticeLb'));
        assert.equal(DONE_KEY_OF(n), KEY);
        assert.equal(n.audience, 'members');
        assert.equal(n.starts, new Date(2026, 11, 20).getTime());
        assert.equal(n.follows, FOLLOWS);
        assert.match(SOURCE, /myb_notice_baker_street_bank_2026_done: \['31 Jan 2027', 1\]/, 'whose end FOLLOWED_ENDS records');
        assert.equal(NOTICES[NOTICES.length - 3].overlay, 'shooterNoticeLb', 'wired last but for the Project Evergreen and Christmas Carol notices (blocks 30, 31)');
        mock.timers.setTime(new Date(2026, 11, 19, 21, 0).getTime());
        await wire(ON_DESK);
        await settleAccess();
        assert.equal(opened(), undefined, 'the evening before its day');
        mock.timers.setTime(new Date(2026, 11, 20, 9, 0).getTime());
        await wire(ON_DESK);
        await settleAccess();
        const lb = opened();
        assert.ok(lb);
        assert.deepEqual(_writes, []);
        lb._cfg.onOpen();
        const filed = _archived.find(r => r.id === 'adrian-shooter-2026');
        assert.equal(filed?.section, 'History');
        assert.equal(filed?.date, '20 Dec 2026');
        assert.doesNotMatch(filed.title + filed.body, /\btoday\b|\bthis (week|month)\b|\banniversary\b|\byears? ago\b|\bSir\b|!/i);
    });

    test('its words: 1994, July 1996, the Clubman, the 20-year franchise, doubled, 2011, the bust — and only his Chiltern work', () => {
        assert.ok(block.includes('<div class="lightbox-app-name">The founder of Chiltern Railways</div>'));
        assert.ok(block.includes('<div class="notice-date">Posted 20 December 2026 <span class="notice-series">· 10 of 12</span></div>'));
        assert.match(text, /Adrian Shooter took charge of Chiltern in 1994, and in July 1996 led the managers who took it over from British Rail\. Its Clubman trains, ordered that year, were the first new trains ordered after privatisation\./);
        assert.match(text, /He won Chiltern a 20-year franchise in return for rebuilding the line, and passenger numbers doubled\. He retired in 2011\. His bust beside platform 1 was unveiled in August 2022, months before he died\./);
        // Never "Sir"; not the garden railway, Vivarail, Oxford, a passenger figure, "most punctual" or the illness.
        assert.doesNotMatch(text, /\bSir\b|Darjeeling|garden|Beeches|Vivarail|Oxford|punctual|million|motor neurone|!/i);
        assert.match(block, /href="https:\/\/en\.wikipedia\.org\/wiki\/Adrian_Shooter" id="shooterNoticeGo" class="notice-cta" target="_blank" rel="noopener">/);
    });
});

describe('30 · Project Evergreen (22 Dec): history notice eleven, Chiltern rebuilding its own railway (owner, 5 Dec 2026)', () => {
    // The order, the builder and the photo are blocks 20 and 24. Here: its day, and its words against the sources —
    // no cost (they disagree and the phases overlap), no journey time in minutes (90, 92 and 94 are all given), and
    // not "six platforms" again, which the 14 December notice already says.
    const html = readFileSync(new URL('./index.html', new URL('.', REPO_ROOT_URL)), 'utf8');
    const at = html.indexOf('<div id="evergreenNoticeLb"');
    const block = html.slice(at, html.indexOf('\n    </div>\n', at));
    const text = block.replace(/<!--[\s\S]*?-->/g, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ');
    const KEY = 'myb_notice_project_evergreen_2026_done';
    const FOLLOWS = 'myb_notice_adrian_shooter_2026_done';
    const opened = () => /** @type {any} */ (_openedViaHelper.find(lb => lb._cfg.overlay.id === 'evergreenNoticeLb'));
    const ON_DESK = { accessType: /** @type {const} */ ('named'), route: null, session: { name: 'G. Miller' },
                      store: { [FOLLOWS]: '1' }, present: ['evergreenNoticeLb', 'evergreenNoticeGo'] };

    test('its own key, members only, from Tuesday 22 December to the end of 31 January, after Adrian Shooter; not the evening before', async () => {
        const n = /** @type {{ overlay: string, audience: string, follows: string|null, starts: number|null }} */ (NOTICES.find(x => x.overlay === 'evergreenNoticeLb'));
        assert.equal(DONE_KEY_OF(n), KEY);
        assert.equal(n.audience, 'members');
        assert.equal(n.starts, new Date(2026, 11, 22).getTime());
        assert.equal(n.follows, FOLLOWS);
        assert.match(SOURCE, /myb_notice_adrian_shooter_2026_done: \['31 Jan 2027', 1\]/, 'whose end FOLLOWED_ENDS records');
        assert.equal(NOTICES[NOTICES.length - 2].overlay, 'evergreenNoticeLb', 'wired last but for the Christmas Carol notice (block 31)');
        mock.timers.setTime(new Date(2026, 11, 21, 21, 0).getTime());
        await wire(ON_DESK);
        await settleAccess();
        assert.equal(opened(), undefined, 'the evening before its day');
        mock.timers.setTime(new Date(2026, 11, 22, 9, 0).getTime());
        await wire(ON_DESK);
        await settleAccess();
        const lb = opened();
        assert.ok(lb);
        assert.deepEqual(_writes, []);
        lb._cfg.onOpen();
        const filed = _archived.find(r => r.id === 'project-evergreen-2026');
        assert.equal(filed?.section, 'History');
        assert.equal(filed?.date, '22 Dec 2026');
        assert.doesNotMatch(filed.title + filed.body, /\btoday\b|\bthis (week|month)\b|\banniversary\b|\byears? ago\b|£|!/i);
    });

    test('its words: 1998 to 2002, the second track, platforms 5 and 6, 100 mph, Oxford — no cost, no minutes', () => {
        assert.ok(block.includes('<div class="lightbox-app-name">Project Evergreen</div>'));
        assert.ok(block.includes('<div class="notice-date">Posted 22 December 2026 <span class="notice-series">· 11 of 12</span></div>'));
        assert.match(text, /Project Evergreen was Chiltern rebuilding its own railway\. From 1998 to 2002 it put back the second track between Princes Risborough and Aynho Junction, which British Rail had cut to a single line in 1968\./);
        assert.match(text, /In 2006 it added platforms 5 and 6 at Marylebone, on old train-servicing sidings\. From 2011 trains ran at 100 mph, and in 2016 Chiltern reached Oxford, billed as the first new rail link between a major British city and London in 100 years\./);
        assert.doesNotMatch(text, /£|\d+ million|\bminutes\b|six platforms|taxpayer|!/i);
        assert.match(block, /href="https:\/\/en\.wikipedia\.org\/wiki\/Chiltern_Railways_\(1996%E2%80%932026\)" id="evergreenNoticeGo" class="notice-cta" target="_blank" rel="noopener">/);
    });
});

describe('31 · Dickens and A Christmas Carol (24 Dec): history notice twelve, the last of the series (owner, 5 Dec 2026)', () => {
    // The order, the builder and the photo are blocks 20 and 24. Here: its day, and its words against the sources —
    // the distance said honestly (about 1 km, 14 minutes' walk: never "beside" or "opposite" the station), and no
    // figure for what he earned (£230 and £137 are both given).
    const html = readFileSync(new URL('./index.html', new URL('.', REPO_ROOT_URL)), 'utf8');
    const at = html.indexOf('<div id="carolNoticeLb"');
    const block = html.slice(at, html.indexOf('\n    </div>\n', at));
    const text = block.replace(/<!--[\s\S]*?-->/g, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ');
    const KEY = 'myb_notice_christmas_carol_2026_done';
    const FOLLOWS = 'myb_notice_project_evergreen_2026_done';
    const opened = () => /** @type {any} */ (_openedViaHelper.find(lb => lb._cfg.overlay.id === 'carolNoticeLb'));
    const ON_DESK = { accessType: /** @type {const} */ ('named'), route: null, session: { name: 'G. Miller' },
                      store: { [FOLLOWS]: '1' }, present: ['carolNoticeLb', 'carolNoticeGo'] };

    test('its own key, members only, from Christmas Eve to the end of 31 January, after Project Evergreen; not the evening before', async () => {
        const n = /** @type {{ overlay: string, audience: string, follows: string|null, starts: number|null }} */ (NOTICES.find(x => x.overlay === 'carolNoticeLb'));
        assert.equal(DONE_KEY_OF(n), KEY);
        assert.equal(n.audience, 'members');
        assert.equal(n.starts, new Date(2026, 11, 24).getTime());
        assert.equal(n.follows, FOLLOWS);
        assert.match(SOURCE, /myb_notice_project_evergreen_2026_done: \['31 Jan 2027', 1\]/, 'whose end FOLLOWED_ENDS records');
        assert.equal(NOTICES[NOTICES.length - 1].overlay, 'carolNoticeLb', 'wired last, so it yields to every other notice');
        mock.timers.setTime(new Date(2026, 11, 23, 21, 0).getTime());
        await wire(ON_DESK);
        await settleAccess();
        assert.equal(opened(), undefined, 'the evening before its day');
        mock.timers.setTime(new Date(2026, 11, 24, 9, 0).getTime());
        await wire(ON_DESK);
        await settleAccess();
        const lb = opened();
        assert.ok(lb);
        assert.deepEqual(_writes, []);
        lb._cfg.onOpen();
        const filed = _archived.find(r => r.id === 'christmas-carol-2026');
        assert.equal(filed?.section, 'History');
        assert.equal(filed?.date, '24 Dec 2026');
        assert.doesNotMatch(filed.title + filed.body, /\btoday\b|\bthis (week|month)\b|\banniversary\b|\byears? ago\b|£|!/i);
    });

    test('its words: six weeks in late 1843, the corner of Marylebone Road, 15 minutes\' walk, 19 December, 6,000 by Christmas Eve, 1958, the panel', () => {
        assert.ok(block.includes('<div class="lightbox-app-name">Dickens and A Christmas Carol</div>'));
        assert.ok(block.includes('<div class="notice-date">Posted 24 December 2026 <span class="notice-series">· 12 of 12</span></div>'));
        assert.match(text, /Charles Dickens wrote A Christmas Carol in about six weeks in late 1843, at his house on the corner of Marylebone Road and Marylebone High Street, about 15 minutes’ walk from the station\./);
        assert.match(text, /Published on 19 December, its 6,000 copies sold out by Christmas Eve\. The house came down in 1958; a stone panel on the building there today shows Dickens with Scrooge and his other characters\./);
        assert.doesNotMatch(text, /£|opposite|beside the station|next to the station|!/i);
        assert.match(block, /href="https:\/\/en\.wikipedia\.org\/wiki\/A_Christmas_Carol" id="carolNoticeGo" class="notice-cta" target="_blank" rel="noopener">/);
    });
});

describe('32 · a thought for Christmas (22–27 Dec): first in the queue, for every member (owner, 5 Dec 2026)', () => {
    // "Something to make them think, philosophical perhaps, clever" — unsigned, every member, from 22 December, FIRST:
    // on a day it is due it opens before whatever else is, the history notice of the day included, which waits for the
    // next load. What a wrong answer costs: a greeting stacked over another notice, one that outstays Christmas, or one
    // App Notices offers again in March.
    const html = readFileSync(new URL('./index.html', new URL('.', REPO_ROOT_URL)), 'utf8');
    const at = html.indexOf('<div id="christmasNoticeLb"');
    const block = html.slice(at, html.indexOf('\n    </div>\n', at));
    const text = block.replace(/<!--[\s\S]*?-->/g, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ');
    const ROW = ROW_OF('christmasNoticeLb');   // a row of the plain table: the engine's own duties are block 24's
    const KEY = 'myb_notice_christmas_2026_done';
    const opened = () => _openedViaHelper.map(lb => lb._cfg.overlay.id);
    // Every other notice answered, but the Project Evergreen one, due the same day and waiting its turn.
    const EVERY_OTHER_DONE = Object.fromEntries(NOTICES.filter(n => n.overlay !== 'evergreenNoticeLb' && n.overlay !== 'christmasNoticeLb').map(n => [DONE_KEY_OF(n), '1']));
    const ON_DESK = { accessType: /** @type {const} */ ('named'), session: { name: 'G. Miller' }, store: EVERY_OTHER_DONE };

    test('its own key, members only, wired FIRST, waiting for nobody, from 22 December to the end of the 27th', () => {
        const n = /** @type {{ overlay: string, audience: string, follows: string|null, starts: number|null }} */ (NOTICES.find(x => x.overlay === 'christmasNoticeLb'));
        assert.equal(NOTICES[0].overlay, 'christmasNoticeLb', 'wired first, so on its days it asks for the screen before any other');
        assert.equal(DONE_KEY_OF(n), KEY);
        assert.equal(n.audience, 'members');
        assert.equal(n.starts, new Date(2026, 11, 22).getTime());
        assert.equal(n.follows, null, 'it waits for nobody');
        assert.equal(ROW.lastDay, '27 Dec 2026');
        assert.ok(SEASON_NOTICES.includes(ROW), 'wired before every hand-written notice (block 24)');
        assert.deepEqual(ROW.links ?? [], [], 'no link');
        assert.ok(!READ_AGAIN.includes('christmas-2026'));
    });

    test('on 22 December it opens BEFORE the history notice due that day, which is left unflagged for the next load', async () => {
        mock.timers.setTime(new Date(2026, 11, 21, 21, 0).getTime());
        await wire({ ...ON_DESK, store: { ...EVERY_OTHER_DONE, myb_notice_adrian_shooter_2026_done: '1' } });
        await settleAccess();
        assert.ok(!opened().includes('christmasNoticeLb'), 'not the evening before');
        mock.timers.setTime(new Date(2026, 11, 22, 9, 0).getTime());
        await wire({ ...ON_DESK, store: { ...EVERY_OTHER_DONE, myb_notice_adrian_shooter_2026_done: '1' } });
        await settleAccess();
        assert.equal(opened()[0], 'christmasNoticeLb', 'first to ask for the screen');
        const lb = /** @type {any} */ (_openedViaHelper[0]);
        assert.deepEqual(_writes, [], 'nothing flagged by opening');
        lb._cfg.onOpen();
        const filed = _archived.find(r => r.id === 'christmas-2026');
        assert.equal(filed?.section, 'General', 'filed under the neutral section');
        assert.equal(filed?.date, '22 Dec 2026');
        assert.equal(filed?.until, '27 Dec 2026', 'and leaves App Notices after 27 December (notice-archive.js)');
        lb._cfg.onClose();
        assert.deepEqual(_writes, [[KEY, '1']], 'closing it is the one answer');
    });

    test('after 27 December a device that never saw it is marked done without it, and it opens no more', async () => {
        mock.timers.setTime(new Date(2026, 11, 28, 9, 0).getTime());
        await wire({ ...ON_DESK, expired: (day, days) => day === '27 Dec 2026' && days === 1 });
        await settleAccess();
        assert.ok(!opened().includes('christmasNoticeLb'));
        assert.ok(_writes.some(([k, v]) => k === KEY && v === '1'), 'flagged without being shown');
    });

    test('its words: unsigned, calm, a thought rather than a notice — no link, no button, no exclamation mark', () => {
        assert.ok(block.includes('<div class="notice-badge notice-badge--season">🎄 Christmas</div>'), 'its own gold-edged badge');
        assert.ok(block.includes('<div id="christmasNoticeContent" class="lb-content notice-lb-content notice-lb-content--christmas">'), 'the seasonal card (owner)');
        assert.ok(block.includes('<p class="notice-greeting">Happy Christmas</p>'), 'the greeting set apart at the foot');
        assert.ok(block.includes('<div class="lightbox-app-name">A thought for Christmas</div>'));
        assert.ok(block.includes('<div class="notice-date">Posted 22 December 2026</div>'));
        assert.match(text, /At Christmas, nearly everyone is trying to get somewhere that matters to them\. Most of the people we help on their way, we will never see again, and they will never know our names\./);
        assert.match(text, /Some of them will remember a kind word on a cold platform for years\. Nearly two thousand years ago, Seneca wrote that wherever there is a human being, there is a chance for kindness\. Happy Christmas/);
        assert.doesNotMatch(block, /notice-actions|<a |Gareth|the admin|!/, 'no link, no button, no sign-off');
    });
});

describe('33 · a thought for the New Year (05:00 31 Dec – 3 Jan): the Christmas message\'s sibling (owner, 5 Dec 2026)', () => {
    // "Similarly intelligent classy", from 05:00 on New Year's Eve, "come down after the 3rd of January". Second in the
    // queue, behind the Christmas message (over by then), ahead of every other notice. What a wrong answer costs: a
    // greeting a day early, one that says "tonight" on New Year's Day, or one still in App Notices in February.
    const html = readFileSync(new URL('./index.html', new URL('.', REPO_ROOT_URL)), 'utf8');
    const at = html.indexOf('<div id="newYearNoticeLb"');
    const block = html.slice(at, html.indexOf('\n    </div>\n', at));
    const text = block.replace(/<!--[\s\S]*?-->/g, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ');
    const ROW = ROW_OF('newYearNoticeLb');   // a row of the plain table: the engine's own duties are block 24's
    const KEY = 'myb_notice_new_year_2027_done';
    const opened = () => _openedViaHelper.map(lb => lb._cfg.overlay.id);
    // Every other notice answered but a history notice still due, which must wait its turn.
    const EVERY_OTHER_DONE = Object.fromEntries(NOTICES.filter(n => !['carolNoticeLb', 'newYearNoticeLb'].includes(n.overlay)).map(n => [DONE_KEY_OF(n), '1']));
    const ON_DESK = { accessType: /** @type {const} */ ('named'), session: { name: 'G. Miller' }, store: EVERY_OTHER_DONE };

    test('its own key, members only, wired second (behind Christmas), waiting for nobody, from 05:00 on 31 December to the end of the 3rd', () => {
        const n = /** @type {{ overlay: string, audience: string, follows: string|null, starts: number|null }} */ (NOTICES.find(x => x.overlay === 'newYearNoticeLb'));
        assert.deepEqual(NOTICES.slice(0, 2).map(x => x.overlay), ['christmasNoticeLb', 'newYearNoticeLb']);
        assert.equal(DONE_KEY_OF(n), KEY);
        assert.equal(n.audience, 'members');
        assert.equal(n.starts, new Date(2026, 11, 31, 5, 0).getTime(), '05:00 on New Year\'s Eve (owner)');
        assert.equal(n.follows, null, 'it waits for nobody');
        assert.equal(ROW.lastDay, '3 Jan 2027');
        assert.equal(SEASON_NOTICES.indexOf(ROW), 1, 'wired second, behind Christmas');
        assert.deepEqual(ROW.links ?? [], [], 'no link');
        assert.ok(!READ_AGAIN.includes('new-year-2027'));
    });

    test('not at 04:59 on New Year\'s Eve; at 05:00 it opens before the history notice still due, which waits', async () => {
        mock.timers.setTime(new Date(2026, 11, 31, 4, 59).getTime());
        await wire(ON_DESK);
        await settleAccess();
        assert.ok(!opened().includes('newYearNoticeLb'), 'not a minute early');
        assert.equal(opened()[0], 'carolNoticeLb', 'the Dickens notice, still due, has the screen at 04:59');
        mock.timers.setTime(new Date(2026, 11, 31, 5, 0).getTime());
        await wire(ON_DESK);
        await settleAccess();
        assert.equal(opened()[0], 'newYearNoticeLb', 'first to ask for the screen from 05:00');
        const lb = /** @type {any} */ (_openedViaHelper[0]);
        assert.deepEqual(_writes, [], 'nothing flagged by opening');
        lb._cfg.onOpen();
        const filed = _archived.find(r => r.id === 'new-year-2027');
        assert.equal(filed?.section, 'General');
        assert.equal(filed?.date, '31 Dec 2026');
        assert.equal(filed?.until, '3 Jan 2027', 'and leaves App Notices after the 3rd (notice-archive.js)');
        lb._cfg.onClose();
        assert.deepEqual(_writes, [[KEY, '1']], 'closing it is the one answer');
    });

    test('after 3 January a device that never saw it is marked done without it, and it opens no more', async () => {
        mock.timers.setTime(new Date(2027, 0, 4, 9, 0).getTime());
        await wire({ ...ON_DESK, expired: (day, days) => day === '3 Jan 2027' && days === 1 });
        await settleAccess();
        assert.ok(!opened().includes('newYearNoticeLb'));
        assert.ok(_writes.some(([k, v]) => k === KEY && v === '1'), 'flagged without being shown');
    });

    test('its words: railway time, sourced; what each town gave up, and the promise staff keep; never "tonight"; unsigned', () => {
        assert.ok(block.includes('<div id="newYearNoticeContent" class="lb-content notice-lb-content notice-lb-content--newyear">'), 'the seasonal card (owner)');
        assert.ok(block.includes('<div class="notice-badge notice-badge--season">🕛 New Year</div>'));
        assert.ok(block.includes('<div class="lightbox-app-name">A thought for the New Year</div>'));
        assert.ok(block.includes('<div class="notice-date">Posted 31 December 2026</div>'));
        assert.match(text, /Until the railways came, every town kept its own time, and Bristol ran about ten minutes behind London\. Trains needed one clock, so town by town Britain gave up its own noon, and in 1880 the law followed: one time, so that people could meet\./);
        assert.match(text, /We still keep that time for a living\. Every departure on the board is a promise that someone, somewhere, will be met\. As the country counts down to one shared midnight, may the year ahead keep its promises to you\. Happy New Year/);
        // Shown until the 3rd, so never "tonight"; the building is "the Exchange", not the Corn Exchange.
        assert.doesNotMatch(text, /\btonight\b|Corn Exchange|notice-actions|<a |!/i);
    });
});

describe('34 · the countdown to the new timetable, once a day 8–12 Dec, and the launch on 13–15 Dec: FIRST, and it replaces the timetable notice (owner, 8 and 9 Dec 2026)', () => {
    // 8 Dec: "replace the new timetable starts soon one. It must go first in the sequence on calendar." 9 Dec: "replace the
    // 5 days to the new timetable app notice with a 4 days one for today, 3 days one for tomorrow and so on until we get a
    // new timetable launch notice on Sunday 13th." What a wrong answer costs: a count a day out, a day with no count for a
    // member who answered yesterday's, a member told twice about one timetable, or the notices that waited stuck.
    const html = readFileSync(new URL('./index.html', new URL('.', REPO_ROOT_URL)), 'utf8');
    const blockOf = (/** @type {string} */ id) => { const at = html.indexOf(`<div id="${id}"`); return html.slice(at, html.indexOf('\n    </div>\n', at)); };
    const textOf = (/** @type {string} */ b) => b.replace(/<!--[\s\S]*?-->/g, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ');
    const OVERLAY = 'timetableCountdownNoticeLb', LAUNCH = 'timetableLaunchNoticeLb';
    const KEY = 'myb_notice_timetable_countdown_daily_2026_done', LAUNCH_KEY = 'myb_notice_timetable_launch_2026_done';
    const FIRST_DAYS_KEY = 'myb_notice_timetable_countdown_2026_done';   // the one-off "5 days" of 8 December
    const SOON = /** @type {{ overlay: string }} */ (NOTICES.find(n => n.overlay === 'timetableSoonNoticeLb'));
    const opened = () => _openedViaHelper.map(lb => lb._cfg.overlay.id);
    const lbOf = (/** @type {string} */ id) => /** @type {any} */ (_openedViaHelper.find(l => l._cfg.overlay.id === id));
    const PRESENT = [...NOTICES.map(n => n.overlay), 'timetableCountdownTitle', 'timetableCountdownDate', 'timetableCountdownNoticeGo',
        'timetableLaunchTitle', 'timetableLaunchNoticeGo'];
    // A member's phone browser that has answered nothing since the install notice: the old timetable notice and every
    // notice queued behind it are still owed, and the timetable notices are due.
    const OWED = { accessType: /** @type {const} */ ('named'), session: { name: 'G. Miller' }, present: PRESENT,
                   store: { myb_notice_install_app_2026_done: '1' } };
    const at = (/** @type {number} */ day, h = 9) => mock.timers.setTime(new Date(2026, 11, day, h, 0).getTime());

    test('both have their own key, members only, waiting for nobody, wired first after the two not due until the 22nd: the launch, then the countdown, then the timetable notice', () => {
        const n = (/** @type {string} */ o) => /** @type {{ overlay: string, audience: string, follows: string|null, followsInstall: string|null, followsNewlink: string|null, starts: number|null }} */ (NOTICES.find(x => x.overlay === o));
        assert.equal(DONE_KEY_OF(n(OVERLAY)), KEY);
        assert.equal(DONE_KEY_OF(n(LAUNCH)), LAUNCH_KEY);
        for (const [o, day] of [[OVERLAY, 8], [LAUNCH, 13]]) {
            assert.equal(n(/** @type {string} */ (o)).audience, 'members');
            assert.equal(n(/** @type {string} */ (o)).starts, new Date(2026, 11, /** @type {number} */ (day)).getTime());
            assert.deepEqual([n(/** @type {string} */ (o)).follows, n(/** @type {string} */ (o)).followsInstall, n(/** @type {string} */ (o)).followsNewlink], [null, null, null], `${o} waits for nobody`);
            assert.doesNotMatch(IIFE_OF(/** @type {string} */ (o)), /_readAgain/, `${o} is not offered again from App Notices: its words are the day's`);
        }
        // Then the Pages copy's closing notice, second (owner, 9 Dec 2026), and the old timetable notice it replaces.
        assert.deepEqual(NOTICES.slice(0, 6).map(x => x.overlay), ['christmasNoticeLb', 'newYearNoticeLb', LAUNCH, OVERLAY, 'moveNoticeLb', SOON.overlay]);
        for (const ahead of NOTICES.slice(0, 2)) {
            assert.ok(/** @type {{ starts: number }} */ (ahead).starts > new Date(2026, 11, 15).getTime(), `${ahead.overlay} is not due in their days`);
        }
        const IIFE = IIFE_OF(OVERLAY);
        assert.match(IIFE, /const CHANGE_EVE {2}= '12 Dec 2026';/);
        assert.match(IIFE, /isNoticeExpired\(CHANGE_EVE, 1\)\) \{ lsSet\(DONE_KEY, '1'\); return; \}/);
        assert.equal(/const REPLACES\s*=\s*'([^']+)'/.exec(IIFE)?.[1], DONE_KEY_OF(SOON), 'it replaces the timetable notice, by that notice\'s own key');
        assert.match(IIFE_OF(LAUNCH), /const LAST_DAY {4}= '15 Dec 2026';/);
        assert.match(IIFE_OF(LAUNCH), /isNoticeExpired\(LAST_DAY, 1\)\) \{ lsSet\(DONE_KEY, '1'\); return; \}/);
    });

    test('the words of each day: the count to Sunday 13 December, the launch on and after it, and the date posted — whatever the hour', async () => {
        const { timetableCountdownWords, timetableLaunchWords, postedWords, localDayKey } = await import('../timetable-notice-words.js');
        const CHANGE = new Date(2026, 11, 13);
        const want = ['5 days until the new timetable', '4 days until the new timetable', '3 days until the new timetable',
                      '2 days until the new timetable', 'The new timetable starts tomorrow'];
        want.forEach((w, i) => {
            for (const [h, m] of [[0, 0], [9, 0], [23, 59]]) {
                const now = new Date(2026, 11, 8 + i, h, m).getTime();
                assert.equal(timetableCountdownWords(now, CHANGE), w, `${8 + i} Dec ${h}:${m}`);
                assert.equal(postedWords(now), `Posted ${8 + i} December 2026`);
                assert.equal(localDayKey(now), `2026-12-${String(8 + i).padStart(2, '0')}`);
            }
        });
        assert.equal(timetableCountdownWords(new Date(2026, 11, 9, 9).getTime(), CHANGE), '4 days until the new timetable', 'the owner\'s "4 days", on the 9th');
        // Until the railway day turns at 03:00 the old timetable is still running; from then it is the new one's.
        for (const [h, m] of [[0, 0], [2, 59]]) assert.equal(timetableLaunchWords(new Date(2026, 11, 13, h, m).getTime(), CHANGE), 'The new timetable starts today');
        for (const [h, m] of [[3, 0], [9, 0], [23, 59]]) assert.equal(timetableLaunchWords(new Date(2026, 11, 13, h, m).getTime(), CHANGE), 'The new timetable is now running');
        for (const [h, m] of [[0, 0], [23, 59]]) {
            assert.equal(timetableLaunchWords(new Date(2026, 11, 14, h, m).getTime(), CHANGE), 'The new timetable is now running');
            assert.equal(timetableLaunchWords(new Date(2026, 11, 15, h, m).getTime(), CHANGE), 'The new timetable is now running');
        }
    });

    test('FIRST EVERY DAY (owner, 9 Dec 2026: "It should sit first in the sequence each day"): from the 9th to the 15th, on a device that has answered NOTHING, the day\'s timetable notice takes the screen ahead of every other notice due', async () => {
        for (const [day, want] of /** @type {const} */ ([[9, OVERLAY], [10, OVERLAY], [11, OVERLAY], [12, OVERLAY], [13, LAUNCH], [14, LAUNCH], [15, LAUNCH]])) {
            for (const store of [{}, OWED.store]) {
                at(day);
                await wire({ ...OWED, store });
                _oneScreen = true;                            // the first to ask has the screen, as on a phone
                await settleAccess();
                assert.equal(opened()[0], want, `${day} Dec, ${Object.keys(store).length ? 'install answered' : 'nothing answered'}: ${opened()}`);
                assert.equal(opened().length, 1, `${day} Dec: the only notice this load`);
            }
            // …and again the next load of that day, once it is answered: the queue behind it carries on, the count does not return.
            at(day, 20);
            const answered = want === OVERLAY ? { [KEY]: `2026-12-${String(day).padStart(2, '0')}` } : { [LAUNCH_KEY]: '1' };
            await wire({ ...OWED, store: { ...OWED.store, ...answered, myb_notice_timetable_soon_2026_done: '1' } });
            await settleAccess();
            assert.ok(!opened().includes(want), `${day} Dec: answered, it waits for tomorrow`);
        }
    });

    test('9 December: a member who closed the first day\'s "5 days" is told "4 days" — FIRST, over the timetable notice, nothing flagged by opening', async () => {
        at(9);
        await wire({ ...OWED, store: { ...OWED.store, [FIRST_DAYS_KEY]: '1', myb_notice_timetable_soon_2026_done: '1' } });
        _oneScreen = true;                                    // the first to open has the screen, as on a phone
        await settleAccess();
        assert.deepEqual(opened(), [OVERLAY], 'first to ask for the screen, and the only notice this load');
        assert.deepEqual(_writes, [], 'nothing flagged by opening');
        lbOf(OVERLAY)._cfg.onOpen();
        assert.equal(_els.get('timetableCountdownTitle')?.textContent, '4 days until the new timetable');
        assert.equal(_els.get('timetableCountdownDate')?.textContent, 'Posted 9 December 2026');
    });

    test('ONCE A DAY: answered on the 10th it is gone for the rest of the 10th, and back on the 11th with the next count', async () => {
        at(10);
        await wire(OWED);
        await settleAccess();
        const lb = lbOf(OVERLAY);
        assert.ok(lb, 'premise: it opened');
        lb._cfg.onOpen();
        assert.equal(_els.get('timetableCountdownTitle')?.textContent, '3 days until the new timetable');
        const filed = _archived.find(r => r.id === 'timetable-countdown-2026');
        assert.equal(filed?.section, 'Trains');
        assert.doesNotMatch(`${filed?.title} ${filed?.body}`, /\b[1-5] days\b|\bfive\b|tomorrow|\bnow\b|\bsoon\b/i, 'App Notices keeps it 180 days: words that stay true, whichever day it was first seen');
        lb._cfg.onClose();
        assert.deepEqual(_writes, [[KEY, '2026-12-10'], ['myb_notice_timetable_soon_2026_done', '1']], 'the DAY answered, and the timetable notice with it');
        // Later the same day: not again.
        at(10, 21);
        await wire({ ...OWED, store: { ...OWED.store, [KEY]: '2026-12-10', myb_notice_timetable_soon_2026_done: '1' } });
        await settleAccess();
        assert.ok(!opened().includes(OVERLAY) && !opened().includes(SOON.overlay), 'once a day');
        assert.ok(opened().length > 0, 'and the queue behind the timetable notice carries on');
        // The next morning: the next count.
        at(11);
        await wire({ ...OWED, store: { ...OWED.store, [KEY]: '2026-12-10', myb_notice_timetable_soon_2026_done: '1' } });
        await settleAccess();
        const next = lbOf(OVERLAY);
        assert.ok(next, 'the next day, the next count');
        next._cfg.onOpen();
        assert.equal(_els.get('timetableCountdownTitle')?.textContent, '2 days until the new timetable');
        assert.equal(_els.get('timetableCountdownDate')?.textContent, 'Posted 11 December 2026');
    });

    test('its link answers it the same way, for the day, before it leaves for the Trains page; \'1\' ends it for good', async () => {
        at(12);
        await wire(OWED);
        await settleAccess();
        _listeners.get('timetableCountdownNoticeGo:click')?.({ button: 0 });
        assert.deepEqual(_writes, [[KEY, '2026-12-12'], ['myb_notice_timetable_soon_2026_done', '1']]);
        assert.equal(_followed.length, 1, 'and the link is followed as every notice link is');
        at(12);
        await wire({ ...OWED, store: { ...OWED.store, [KEY]: '1', myb_notice_timetable_soon_2026_done: '1' } });
        await settleAccess();
        assert.ok(!opened().includes(OVERLAY), '\'1\' — its days over, or a seeded browser — ends it');
    });

    test('not on 7 December; after the 12th a device is marked done without it, and the launch notice takes the screen on the 13th', async () => {
        at(7, 21);
        await wire(OWED);
        await settleAccess();
        assert.ok(!opened().includes(OVERLAY) && !opened().includes(LAUNCH), 'not the evening before');
        at(12, 21);
        await wire(OWED);
        await settleAccess();
        assert.ok(!opened().includes(LAUNCH), 'the launch notice not before the Sunday');
        at(13);
        await wire({ ...OWED, expired: (day, days) => day === '12 Dec 2026' && days === 1 });
        _oneScreen = true;
        await settleAccess();
        assert.ok(!opened().includes(OVERLAY), 'the countdown is over');
        assert.ok(_writes.some(([k, v]) => k === KEY && v === '1'), 'and flagged done without being shown');
        assert.deepEqual(opened(), [LAUNCH], 'the launch notice FIRST, the only one this load');
    });

    test('the launch notice: "starts today" until 03:00 on the Sunday, "is now running" from then, its record words that stay true, any answer ends it, and after the 15th it is done without being shown', async () => {
        at(13, 1);   // 01:00: the night's trains are still the old timetable's
        await wire(OWED);
        await settleAccess();
        let lb = lbOf(LAUNCH);
        assert.ok(lb, 'premise: it opened');
        lb._cfg.onOpen();
        assert.equal(_els.get('timetableLaunchTitle')?.textContent, 'The new timetable starts today');
        at(13);      // 09:00: it is running (owner, 13 Dec 2026: "Today the new timetable is live")
        lb._cfg.onOpen();
        assert.equal(_els.get('timetableLaunchTitle')?.textContent, 'The new timetable is now running');
        const filed = _archived.find(r => r.id === 'timetable-launch-2026');
        assert.equal(filed?.section, 'Trains');
        assert.equal(filed?.date, '13 Dec 2026');
        assert.doesNotMatch(`${filed?.title} ${filed?.body}`, /\btoday\b|\bnow\b|\bsoon\b|tomorrow|\bdays?\b/i, 'App Notices keeps it 180 days: words that stay true');
        lb._cfg.onClose();
        assert.deepEqual(_writes, [[LAUNCH_KEY, '1']]);
        at(14);
        await wire(OWED);
        await settleAccess();
        lb = lbOf(LAUNCH);
        lb._cfg.onOpen();
        assert.equal(_els.get('timetableLaunchTitle')?.textContent, 'The new timetable is now running');
        _listeners.get('timetableLaunchNoticeGo:click')?.({ button: 0 });
        assert.deepEqual(_writes, [[LAUNCH_KEY, '1']], 'its link answers it too');
        assert.equal(_followed.length, 1);
        at(16);
        await wire({ ...OWED, expired: (day, days) => day === '15 Dec 2026' && days === 1 });
        await settleAccess();
        assert.ok(!opened().includes(LAUNCH));
        assert.ok(_writes.some(([k, v]) => k === LAUNCH_KEY && v === '1'), 'flagged without being shown');
    });

    test('their words: the Trains badge, the day\'s title and date in the markup, two paragraphs, a link and no "Not now", every Sunday the 13th', () => {
        const countdown = blockOf(OVERLAY), launch = blockOf(LAUNCH);
        assert.ok(countdown.includes('role="dialog" aria-labelledby="timetableCountdownTitle"'), 'named by its own title, so what is read out is the count shown');
        assert.ok(launch.includes('role="dialog" aria-labelledby="timetableLaunchTitle"'));
        assert.ok(countdown.includes('<div class="lightbox-app-name" id="timetableCountdownTitle">4 days until the new timetable</div>'));
        assert.ok(countdown.includes('<div class="notice-date" id="timetableCountdownDate">Posted 9 December 2026</div>'));
        assert.ok(launch.includes('<div class="lightbox-app-name" id="timetableLaunchTitle">The new timetable starts today</div>'));
        assert.ok(launch.includes('<div class="notice-date">Posted 13 December 2026</div>'));
        for (const [name, block] of [['countdown', countdown], ['launch', launch]]) {
            const text = textOf(block);
            assert.ok(block.includes('<div class="notice-badge notice-badge--trains">🚆 Trains</div>'), name);
            assert.equal((block.match(/<p class="notice-body">/g) ?? []).length, 2, `${name}: the news, then the route`);
            assert.match(text, /Open it any time from the menu: ☰ then 🚆 Trains\./, name);
            assert.match(block, /<a href="\.\/trains\.html" id="timetable(Countdown|Launch)NoticeGo" class="notice-cta">Open the Trains page &rarr;<\/a>/, name);
            // No "Not now" beside the ✕ (owner, 9 Dec 2026: "This feels like duplication") — it did what the ✕ does.
            assert.ok(!block.includes('notice-later'), `${name}: no "Not now" button`);
            assert.doesNotMatch(text, /!|this weekend|on Sunday\b(?! 13)/, `${name}: calm, and every Sunday it names is the 13th`);
        }
        assert.match(textOf(countdown), /on Sunday 13 December ?: from that day, the times in the Trains page’s From 13 Dec columns are the ones running\./);
        assert.match(textOf(launch), /run to the new timetable from Sunday 13 December ?\. On the Trains page the new times are in the From 13 Dec columns, beside the old ones\./);
    });
});

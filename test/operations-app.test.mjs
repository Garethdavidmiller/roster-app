// @ts-check
// @lane unit
/**
 * operations-app.js — the coordinator's wiring that a card cannot see from inside itself.
 *
 * 1. EVERY WAY OFF THE PAGE ASKS ABOUT ALL THE WORK ON IT. The drawer's sign-out, the header logo, a drawer or
 *    About-panel link and the unload question asked only about the Annual Leave sheet, so a roster review — or a
 *    PDF still being read — went without a word (Operations audit, 16 Dec 2026). Each of the four is handed ONE
 *    predicate, unsaved-work.js's `workAtRisk`, and it must answer for every card — including one that reports its own work through
 *    unsaved-work.js (the email editor, whose refused address the drawer once lost: an outside audit of v29.65).
 * 2. A SERVICE WORKER UPDATE WAITS FOR ROSTER WORK, asked of the roster module, never read off its markup.
 * 3. BACK TO THE TAB, THE ERROR LOG AND THE DATE CHIPS ARE READ AGAIN — the Error Log with the same options as
 *    its first read, so the re-read still feeds the Needs-attention strip. The reset queue, the sign-in audit and
 *    Account status are read again with them, and the queue is asked NOT to open a card the admin closed.
 *
 * 4. THE PAGE STARTS AS `operations` — THE ADMIN-ONLY POLICY — AND A REFUSED START-UP BUILDS NOTHING. The policy and the
 *    start-up are tested in their own suites; which policy THIS page asks for, and that it stops when refused, is
 *    wiring only this file can see. The mock answered `true` to anything it was asked (test audit, 22 Dec 2026).
 *
 * Every import is mocked: the test drives `init()` through a fake document and records what each seam is given.
 *
 * Run: node --experimental-test-module-mocks scripts/run-tests.mjs test/operations-app.test.mjs
 */
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { fakeSession, quietFirebase } from './lib/fake-session.mjs';

const state = { al: false, alBusy: false, move: false, moveBusy: false, roster: false, writes: 0, docLinks: false, upload: false, admitted: true };
/** What each seam was handed. @type {Record<string, any[]>} */
const seen = {};
const record = (/** @type {string} */ name) => (/** @type {any[]} */ ...args) => { (seen[name] ||= []).push(args); };
const noop = () => {};
const chips = { uploaded: noop, accounts: record('chipsAccounts'), refresh: () => { (seen.chipsRefresh ||= []).push([]); return Promise.resolve(); } };

quietFirebase(mock);
mock.module('../operations-errors.js', { namedExports: { initErrorLog: record('initErrorLog') } });
mock.module('../operations-attention.js', { namedExports: {
    createAttentionStrip: () => ({ report: record('stripReport'), withdraw: record('stripWithdraw') }),
    reportLoginAccounts: (/** @type {any} */ _strip, /** @type {any} */ counts) => record('reportLoginAccounts')(counts),
    withdrawLoginAccounts: () => record('withdrawLoginAccounts')() } });
mock.module('../operations-usage.js', { namedExports: { initUsageCard: noop } });
mock.module('../operations-speed.js', { namedExports: { initPageSpeedCard: noop } });
mock.module('../perf-reporter.js', { namedExports: { markPageReady: noop } });
mock.module('../operations-roster-upload.js', { namedExports: { initRosterUpload: record('initRosterUpload'), rosterUploadWork: () => (state.roster ? 'saving' : null) } });
mock.module('../function-url.js', { namedExports: { functionUrl: (/** @type {string} */ n) => n } });
mock.module('../huddle.js', { namedExports: { initHuddleUpload: record('initHuddleUpload') } });
mock.module('../operations-doc-uploads.js', { namedExports: { initDocumentUploadCards: record('initDocumentUploadCards') } });
mock.module('../operations-doc-links.js', { namedExports: { initDocLinksCard: record('initDocLinksCard'), docLinksRequestInFlight: () => state.docLinks } });
mock.module('../operations-al-sheet.js', { namedExports: {
    initAlSheetCard: noop, alSheetBusy: () => state.alBusy || state.al, alSheetUnsaved: () => state.al } });
mock.module('../operations-line-move.js', { namedExports: {
    initLineMoveCard: record('initLineMoveCard'), lineMoveBusy: () => state.moveBusy || state.move, lineMoveUnsaved: () => state.move } });
mock.module('../operations-accounts.js', { namedExports: {
    initAccountStatus: (/** @type {any[]} */ ...a) => { record('initAccountStatus')(...a); return Promise.resolve({ refresh: record('accountStatusRefresh') }); },
    createResetRequests: (/** @type {any[]} */ ...a) => { record('createResetRequests')(...a); return { load: record('loadResetRequests'), accountsAre: record('accountsAre') }; } } });
mock.module('../operations-account-setup.js', { namedExports: {
    initAuthSetup: (/** @type {any[]} */ ...a) => { record('initAuthSetup')(...a); return { refresh: record('authSetupRefresh') }; } } });
mock.module('../date-picker.js', { namedExports: { initDatePickers: noop } });
mock.module('../select-sheet.js', { namedExports: { initSelectSheets: noop } });
mock.module('../nav-panel.js', { namedExports: { initNavPanel: record('initNavPanel') } });
const session = fakeSession(mock, { name: 'An Admin' });
mock.module('../page-session.js', { namedExports: {
    signOutAndLeave: noop,
    askBeforeSignOut: (/** @type {() => boolean} */ isDirty) => { record('askBeforeSignOut')(isDirty); return noop; },
    leaveAfterAsking: record('leaveAfterAsking'),
    warnOnUnload: record('warnOnUnload'),
    askBeforeLeavingByLink: record('askBeforeLeavingByLink'),
} });
// What the page ASKS to start as is the access decision, so it is kept — and the answer is the test's to give.
mock.module('../page-start.js', { namedExports: { startPage: (/** @type {any} */ o) => { record('startPage')(o); return state.admitted; } } });
mock.module('../auth-policy.js', { namedExports: { navGatesFor: () => ({}) } });
mock.module('../overlay.js', { namedExports: {
    initCardCollapse: () => ({ setOpen: noop }), confirmDialog: noop, createLightbox: noop, registerPopInterceptor: noop,
    suppressNextPop: noop, whenHistorySettled: noop, landOnPlace: noop } });
mock.module('../print-notice.js', { namedExports: { refusePrintKey: noop } });
mock.module('../about-lightbox.js', { namedExports: { initAboutLightbox: () => null, wireHeaderLogo: record('wireHeaderLogo') } });
mock.module('../tips-lightbox.js', { namedExports: { initTipsLightbox: noop } });
mock.module('../operations-tips.js', { namedExports: { CARD_TIPS: {} } });
mock.module('../sw-register.js', { namedExports: { registerServiceWorker: record('registerServiceWorker'), reloadWhenNotBusy: (/** @type {() => boolean} */ busy) => busy() } });
mock.module('../slow-save.js', { namedExports: { writesInFlight: () => state.writes } });
mock.module('../doc-upload.js', { namedExports: { docUploadInFlight: () => state.upload } });
mock.module('../operations-status-chips.js', { namedExports: { initStatusChips: () => chips } });

/** @type {Record<string, Function[]>} */
const docListeners = {};
const anyEl = () => ({ classList: { add: noop }, prepend: noop, scrollIntoView: noop, querySelector: () => null });
/** The card contents asked for by id, since the last clear. @type {string[]} */ const askedFor = [];
/** @type {any} */ (globalThis).document = {
    body: anyEl(), visibilityState: 'visible',
    getElementById: (/** @type {string} */ id) => { askedFor.push(id); return anyEl(); }, querySelector: () => null,
    addEventListener: (/** @type {string} */ type, /** @type {Function} */ fn) => { (docListeners[type] ||= []).push(fn); },
};
/** @type {any} */ (globalThis).window = { addEventListener: noop, matchMedia: () => ({ matches: false }), location: { replace: record('locationReplace') } };
/** @type {any} */ (globalThis).location = { hash: '', pathname: '/operations.html', search: '' };
/** @type {any} */ (globalThis).history = { state: null, replaceState: noop };

const { init } = await import('../operations-app.js');
const { reportWork, workAtRisk, workHeld } = await import('../unsaved-work.js');
init();
await new Promise(r => setTimeout(r, 0));

/** Reset the page's work to none. */
const clear = () => Object.assign(state, { al: false, alBusy: false, move: false, moveBusy: false, roster: false, writes: 0, docLinks: false, upload: false });

test('workAtRisk answers for a card that reports its own work — the email editor — in every state it reports', () => {
    clear();
    let held = /** @type {import('../unsaved-work.js').WorkState|null} */ (null);
    const off = reportWork('a work email', () => held);
    try {
        assert.equal(workAtRisk(), false, 'premise: nothing held');
        for (const s of /** @type {const} */ (['editing', 'saving', 'failed', 'unconfirmed'])) {
            held = s;
            assert.equal(workAtRisk(), true, `a work email ${s} was not asked about`);
        }
        const [[{ isBusy }]] = /** @type {any} */ (seen.registerServiceWorker);
        held = 'failed';
        assert.equal(isBusy(), true, 'a notification tap navigated a refused address away');
    } finally { off(); }
    assert.equal(workAtRisk(), false, 'a report taken off still counted');
});

// Each seam is handed `workAtRisk` itself, so this also pins that the leave sheet and the roster card report into it.
test('every way off the page is handed the one question — sign-out, the logo, a drawer link, the unload', () => {
    for (const seam of ['askBeforeSignOut', 'warnOnUnload', 'askBeforeLeavingByLink', 'leaveAfterAsking']) {
        if (seam === 'leaveAfterAsking') {
            const [[go]] = /** @type {any} */ (seen.wireHeaderLogo);
            go();   // a tap on the header logo
        }
        assert.ok(seen[seam]?.length, `${seam} was never wired`);
        const isDirty = seen[seam][0][0];
        clear(); state.roster = true;
        assert.equal(isDirty(), true, `${seam} does not ask about roster work`);
        clear(); state.al = true;
        assert.equal(isDirty(), true, `${seam} does not ask about the leave sheet`);
        clear(); state.move = true;
        assert.equal(isDirty(), true, `${seam} does not ask about a ticked day on the new-line card`);
        clear(); state.upload = true;
        assert.equal(isDirty(), true, `${seam} leaves with a document half sent`);
        clear(); state.docLinks = true;
        assert.equal(isDirty(), true, `${seam} leaves a Document links run whose report is only on this page`);
        clear();
        assert.equal(isDirty(), false, `${seam} asks with nothing to lose`);
    }
});

// What is lost BESIDE a save still sending is page-session.js's to say, from the same reports (`notSentYet`): here, each card's
// report must be the state it is in, or that question calls one change both saving and unsaved.
test('each card reports the state its work is in: sending, at the server, or not sent at all', () => {
    const states = () => workHeld().map(w => w.state);
    for (const [held, said] of /** @type {const} */ ([['roster', 'saving'], ['upload', 'saving'], ['docLinks', 'server'], ['al', 'editing'], ['move', 'editing']])) {
        clear(); state[held] = true;
        assert.deepEqual(states(), [said], held);
    }
    clear();
});

test('an update reload and a tap wait for roster work, asked of the roster module', () => {
    const [[{ beforeReload, isBusy }]] = /** @type {any} */ (seen.registerServiceWorker);
    clear();
    assert.equal(beforeReload(), false);
    assert.equal(isBusy(), false);
    state.roster = true;
    assert.equal(beforeReload(), true, 'an update reloaded roster work away');
    assert.equal(isBusy(), true, 'a notification tap navigated roster work away');
    clear(); state.writes = 1;
    assert.equal(beforeReload(), true, 'a write on its way holds an update');
    clear(); state.upload = true;
    assert.equal(beforeReload(), true, 'a document upload on its way holds an update (doc-upload.js `docUploadInFlight`)');
    assert.equal(isBusy(), true, 'a notification tap navigated an upload away');
    clear(); state.alBusy = true;
    assert.equal(beforeReload(), true, 'a leave check on screen holds an update');
    assert.equal(isBusy(), false, '…but not a tap: only its unsaved answers do');
    clear(); state.al = true;
    assert.equal(isBusy(), true, 'a notification tap navigated unsaved leave answers away');
    clear(); state.moveBusy = true;
    assert.equal(beforeReload(), true, 'a new-line check on screen holds an update');
    assert.equal(isBusy(), false, '…but not a tap');
    clear(); state.move = true;
    assert.equal(isBusy(), true, 'a notification tap navigated a ticked day away');
    // A Document links check or run on its way: the only report of what a run did is on this page.
    clear(); state.docLinks = true;
    assert.equal(beforeReload(), true, 'an update reloaded the page under a Document links run');
    assert.equal(isBusy(), true, 'a notification tap navigated a Document links run away');
});

test('back to the tab: the Error Log is read again with its first read\'s options, and every other card that can go stale with it', async () => {
    const before = seen.initErrorLog.length;
    const refreshes = seen.chipsRefresh?.length ?? 0;
    assert.deepEqual(seen.loadResetRequests, [[]], 'premise: the load asked for the queue once, and may open its card');
    askedFor.length = 0;
    for (const fn of docListeners.visibilitychange) fn();
    await Promise.resolve();
    // The cards read once, each asked whether it is standing on a failure (`retryIfFailed`, operations-reports.test.mjs).
    assert.deepEqual(askedFor, ['accountStatusContent', 'usageContent', 'pageSpeedContent']);
    assert.deepEqual(seen.loadResetRequests.slice(1), [[{ autoOpen: false }]], 'the return re-opened a card the admin had closed, or never re-read the queue');
    assert.equal(seen.authSetupRefresh?.length, 1, 'the sign-in audit was not asked again');
    assert.equal(seen.accountStatusRefresh?.length, 1, 'Account status was not read again');
    assert.equal(seen.initErrorLog.length, before + 1, 'the Error Log was not read again');
    const [first] = seen.initErrorLog[0];
    const [again] = seen.initErrorLog.at(-1);
    assert.equal(again, first, 'the re-read lost the options that feed the strip');
    assert.equal(typeof first.onAttention, 'function');
    assert.equal((seen.chipsRefresh?.length ?? 0), refreshes + 1, 'the date chips were not asked again');
});

// Each card says what it found through a callback the PAGE writes, so a callback that dropped its answer, or fed the wrong
// item, left the strip silent while every card's own tests passed.
test('what the Error Log and the sign-in audit report reaches the strip and the folded row — and a check that failed takes it back', async () => {
    const [errors] = seen.initErrorLog[0];
    const [audit] = seen.initAuthSetup[0];
    errors.onAttention(2, { truncated: true });
    assert.deepEqual(seen.stripReport, [['errors', 2, { truncated: true }]], 'the count, and that the list was cut');
    errors.onWithdraw();
    assert.deepEqual(seen.stripWithdraw, [['errors']]);
    audit.onAttention({ setUp: 3, leavers: 1 });
    assert.deepEqual(seen.reportLoginAccounts, [[{ setUp: 3, leavers: 1 }]]);
    assert.deepEqual(seen.chipsAccounts, [[{ setUp: 3, leavers: 1 }]]);
    audit.onWithdraw();
    assert.equal(seen.withdrawLoginAccounts.length, 1);
    assert.deepEqual(seen.chipsAccounts.at(-1), [null], 'the folded row went on stating counts nobody can stand behind');
    audit.onAccounts([]);
    assert.deepEqual(seen.accountsAre, [[[]]], 'the password requests are told what the login check found');
    // A run can put somebody back on their surname, so their row must be read again.
    const reads = seen.accountStatusRefresh?.length ?? 0;
    await audit.onRun();
    assert.equal(seen.accountStatusRefresh?.length, reads + 1, 'a reset member\'s row would go on saying "Own"');
});

// ── WHOSE NAME AN UPLOAD IS RECORDED UNDER (test audit, 22 Dec 2026) ────────────────────────────────────────
// The three upload cards do not ask who is signed in: the page hands each the session's name, and each writes it as
// who uploaded the Huddle, the Circular, the Newsletter or the roster. The mocks threw what they were handed away, so
// a page handing every card nobody passed this file; only a browser test saw it.
test('each upload card is handed the name of whoever is signed in — and so is the drawer', () => {
    for (const seam of ['initHuddleUpload', 'initDocumentUploadCards', 'initRosterUpload']) {
        assert.ok(seen[seam]?.length, `${seam} was never called`);
        assert.equal(seen[seam][0][0].currentUser, 'An Admin', `${seam} was not handed the signed-in name`);
    }
    assert.equal(seen.initNavPanel[0][0].memberName, 'An Admin', 'the drawer was not handed the signed-in name');
});

// ── WHO THE PAGE IS FOR (test audit, 22 Dec 2026) ─────────────────────────────────────────────────────────────
// Operations names colleagues — who has no account, who asked for a reset, whose errors — and is the admin's alone.
// auth-policy.test.mjs holds the policy and page-start.test.mjs the start-up; neither can see that THIS page asks for
// that policy, or that it stops when the answer is no. Last in the file: it runs `init()` again.
test('the page starts as `operations`, the admin-only policy, and somebody refused is sent to Admin', () => {
    const [[asked]] = /** @type {any} */ (seen.startPage);
    assert.equal(asked.page, 'operations', 'the page asked to start under another page\'s policy');
    assert.equal(asked.again, init, 'after an in-place sign-in the page is decided afresh');
    asked.refuse();
    assert.deepEqual(seen.locationReplace, [['./admin.html']], 'access control, not a sign-in card: off to Admin, with no way Back');
});

// @guards operations-refused-start-stops
test('a start-up that is refused builds nothing: no card is read, and no drawer is drawn', () => {
    // Not the service worker: that is registered BEFORE the page is decided, on purpose, so a refused visit still updates.
    const CARDS = ['initAuthSetup', 'initAccountStatus', 'createResetRequests', 'initErrorLog', 'initNavPanel'];
    for (const seam of CARDS) assert.ok(seen[seam]?.length, `premise: an admitted start-up reaches ${seam}`);
    const before = Object.fromEntries(CARDS.map(seam => [seam, seen[seam].length]));
    state.admitted = false;
    try { init(); } finally { state.admitted = true; }
    assert.equal(seen.startPage.length, 2, 'premise: the second start-up was asked about');
    assert.deepEqual(Object.fromEntries(CARDS.map(seam => [seam, seen[seam].length])), before,
        'a page refused its start-up went on to read the cards that name colleagues');
});

// Every tool here writes as the admin, so a sign-in that could not be confirmed is said before any of them is used.
// Last: it runs `init()` again.
test('an admin sign-in that could not be confirmed is said at the top of the page', async () => {
    /** @type {any[]} */ const said = [];
    const doc = /** @type {any} */ (globalThis).document, { querySelector, createElement } = doc;
    doc.querySelector = (/** @type {string} */ q) => (/^\.container$/.test(q) ? { prepend: (/** @type {any} */ el) => said.push(el) } : null);
    doc.createElement = () => ({ className: '', textContent: '' });
    session.answer('getFirebaseAuthError', 'auth/user-disabled');
    try { init(); await new Promise(r => setTimeout(r, 0)); } finally { session.answer('getFirebaseAuthError', null); Object.assign(doc, { querySelector, createElement }); }
    assert.deepEqual(said.map(el => el.textContent), ['We couldn’t confirm your admin sign-in. Please sign out and back in before using these tools.']);
});

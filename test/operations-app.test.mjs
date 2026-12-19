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
 *    its first read, so the re-read still feeds the Needs-attention strip.
 *
 * Every import is mocked: the test drives `init()` through a fake document and records what each seam is given.
 *
 * Run: node --experimental-test-module-mocks scripts/run-tests.mjs test/operations-app.test.mjs
 */
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';

const state = { al: false, alBusy: false, roster: false, writes: 0, docLinks: false, retired: false, upload: false };
/** What each seam was handed. @type {Record<string, any[]>} */
const seen = {};
const record = (/** @type {string} */ name) => (/** @type {any[]} */ ...args) => { (seen[name] ||= []).push(args); };
const noop = () => {};
const chips = { uploaded: noop, accounts: noop, refresh: () => { (seen.chipsRefresh ||= []).push([]); return Promise.resolve(); } };

mock.module('../firebase-client.js', { namedExports: { auth: {}, getLatestHuddle: noop, getLatestCircular: noop, getLatestNewsletter: noop,
    db: {}, collection: noop, getDocs: noop, getDoc: noop, doc: noop, writeBatch: noop } });
mock.module('../operations-errors.js', { namedExports: { initErrorLog: record('initErrorLog') } });
mock.module('../operations-attention.js', { namedExports: {
    createAttentionStrip: () => ({ report: noop, withdraw: noop }), reportLoginAccounts: noop, withdrawLoginAccounts: noop } });
mock.module('../operations-usage.js', { namedExports: { initUsageCard: noop } });
mock.module('../operations-speed.js', { namedExports: { initPageSpeedCard: noop } });
mock.module('../perf-reporter.js', { namedExports: { markPageReady: noop } });
mock.module('../operations-roster-upload.js', { namedExports: { initRosterUpload: noop, rosterUploadWork: () => (state.roster ? 'saving' : null) } });
mock.module('../function-url.js', { namedExports: { functionUrl: (/** @type {string} */ n) => n } });
mock.module('../huddle.js', { namedExports: { initHuddleUpload: noop } });
mock.module('../operations-doc-uploads.js', { namedExports: { initDocumentUploadCards: noop } });
mock.module('../operations-doc-links.js', { namedExports: { initDocLinksCard: noop, docLinksRequestInFlight: () => state.docLinks } });
mock.module('../operations-retired-data.js', { namedExports: { initRetiredDataCard: noop, retiredDataRequestInFlight: () => state.retired } });
mock.module('../operations-al-sheet.js', { namedExports: {
    initAlSheetCard: noop, alSheetBusy: () => state.alBusy || state.al, alSheetUnsaved: () => state.al } });
mock.module('../operations-accounts.js', { namedExports: {
    initAccountStatus: () => Promise.resolve({ refresh: noop }), createResetRequests: () => noop } });
mock.module('../operations-account-setup.js', { namedExports: { initAuthSetup: () => ({ refresh: noop }) } });
mock.module('../date-picker.js', { namedExports: { initDatePickers: noop } });
mock.module('../select-sheet.js', { namedExports: { initSelectSheets: noop } });
mock.module('../nav-panel.js', { namedExports: { initNavPanel: record('initNavPanel') } });
mock.module('../session.js', { namedExports: {
    getSession: () => ({ name: 'An Admin' }), sessionReady: Promise.resolve(true), getFirebaseAuthError: () => null,
    reconcileExpiredIdentity: () => Promise.resolve() } });
mock.module('../page-session.js', { namedExports: {
    signOutAndLeave: noop,
    askBeforeSignOut: (/** @type {() => boolean} */ isDirty) => { record('askBeforeSignOut')(isDirty); return noop; },
    leaveAfterAsking: record('leaveAfterAsking'),
    warnOnUnload: record('warnOnUnload'),
    askBeforeLeavingByDrawer: record('askBeforeLeavingByDrawer'),
} });
mock.module('../page-start.js', { namedExports: { startPage: () => true } });
mock.module('../auth-policy.js', { namedExports: { navGatesFor: () => ({}) } });
mock.module('../overlay.js', { namedExports: {
    initCardCollapse: () => ({ setOpen: noop }), confirmDialog: noop, createLightbox: noop, registerPopInterceptor: noop,
    suppressNextPop: noop, whenHistorySettled: noop } });
mock.module('../print-notice.js', { namedExports: { refusePrintKey: noop } });
mock.module('../about-lightbox.js', { namedExports: { initAboutLightbox: () => null, wireHeaderLogo: record('wireHeaderLogo') } });
mock.module('../tips-lightbox.js', { namedExports: { initTipsLightbox: noop } });
mock.module('../operations-tips.js', { namedExports: { CARD_TIPS: {} } });
mock.module('../sw-register.js', { namedExports: { registerServiceWorker: record('registerServiceWorker'), reloadWhenNotBusy: (/** @type {() => boolean} */ busy) => busy() } });
mock.module('../slow-save.js', { namedExports: { writesInFlight: () => state.writes } });
mock.module('../doc-upload.js', { namedExports: { docUploadInFlight: () => state.upload } });
mock.module('../satin-dress-cards.js', { namedExports: { startSatinPage: noop } });
mock.module('../operations-status-chips.js', { namedExports: { initStatusChips: () => chips } });

/** @type {Record<string, Function[]>} */
const docListeners = {};
const anyEl = () => ({ classList: { add: noop }, prepend: noop, scrollIntoView: noop });
/** @type {any} */ (globalThis).document = {
    body: anyEl(), visibilityState: 'visible',
    getElementById: anyEl, querySelector: () => null,
    addEventListener: (/** @type {string} */ type, /** @type {Function} */ fn) => { (docListeners[type] ||= []).push(fn); },
};
/** @type {any} */ (globalThis).window = { addEventListener: noop, matchMedia: () => ({ matches: false }), location: {} };
/** @type {any} */ (globalThis).location = { hash: '', pathname: '/operations.html', search: '' };
/** @type {any} */ (globalThis).history = { state: null, replaceState: noop };

const { init } = await import('../operations-app.js');
const { reportWork, workAtRisk } = await import('../unsaved-work.js');
init();
await new Promise(r => setTimeout(r, 0));

/** Reset the page's work to none. */
const clear = () => Object.assign(state, { al: false, alBusy: false, roster: false, writes: 0, docLinks: false, retired: false, upload: false });

test('workAtRisk answers for the leave sheet AND the roster card', () => {
    clear();
    assert.equal(workAtRisk(), false);
    state.al = true;
    assert.equal(workAtRisk(), true, 'unsaved leave answers');
    clear(); state.roster = true;
    assert.equal(workAtRisk(), true, 'a roster review or a PDF being read');
});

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

test('every way off the page is handed the one question — sign-out, the logo, a drawer link, the unload', () => {
    for (const seam of ['askBeforeSignOut', 'warnOnUnload', 'askBeforeLeavingByDrawer', 'leaveAfterAsking']) {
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
        clear();
        assert.equal(isDirty(), false, `${seam} asks with nothing to lose`);
    }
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
    clear(); state.docLinks = true;
    assert.equal(beforeReload(), true, 'a link check or run out holds an update (operations-doc-links.js)');
    clear(); state.retired = true;
    assert.equal(beforeReload(), true, 'a retired-data check or delete out holds an update (operations-retired-data.js)');
    clear(); state.alBusy = true;
    assert.equal(beforeReload(), true, 'a leave check on screen holds an update');
    assert.equal(isBusy(), false, '…but not a tap: only its unsaved answers do');
    clear(); state.al = true;
    assert.equal(isBusy(), true, 'a notification tap navigated unsaved leave answers away');
});

test('back to the tab: the Error Log is read again with its first read\'s options, and the date chips with it', () => {
    const before = seen.initErrorLog.length;
    const refreshes = seen.chipsRefresh?.length ?? 0;
    for (const fn of docListeners.visibilitychange) fn();
    assert.equal(seen.initErrorLog.length, before + 1, 'the Error Log was not read again');
    const [first] = seen.initErrorLog[0];
    const [again] = seen.initErrorLog.at(-1);
    assert.equal(again, first, 'the re-read lost the options that feed the strip');
    assert.equal(typeof first.onAttention, 'function');
    assert.equal((seen.chipsRefresh?.length ?? 0), refreshes + 1, 'the date chips were not asked again');
});

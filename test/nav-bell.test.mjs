// @lane unit
/**
 * nav-bell.test.mjs — the drawer's notification bell: a refresh never paints over a tap, and the
 * toggle says its state once.
 * Run: node --experimental-test-module-mocks scripts/run-tests.mjs test/nav-bell.test.mjs   (part of `npm run test:unit`)
 *
 * Each drawer open starts a bell refresh it does not wait for. A tap while that refresh was still
 * reading repainted the bell, when the read answered, with the state from BEFORE the tap: 🔕 "off"
 * on a device just subscribed, until the next open (review, 21 Nov 2026). It drives the real
 * `initNavPanel` with `notif.js` answering on promises the test resolves in the losing order.
 */
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { installMemoryStorage } from '../test-fixtures/memory-storage.mjs';

// Tests live in test/ but address files from the repository root (moved 24 Nov 2026).
const REPO_ROOT_URL = new URL('../', import.meta.url);
const R = new URL('./', REPO_ROOT_URL).href;
const defer = () => { let res; const p = new Promise(r => { res = r; }); return { p, res }; };
let peek = async () => 'off-default'; let enable = async () => 'on'; let disable = async () => 'off-default'; let mirror = false;
/** Is the drawer the bell sits in open? The tests that close it mid-wait say so here. */
let isPanelOpen = () => true;
/** Who the boot restore answers with: an account, or null for a session whose account has gone. Each call is recorded with its wait. */
let bootUser = async (/** @type {number|undefined} */ _wait) => /** @type {any} */ ({ uid: 'u' });
/** Whoever is listening for the account, as the SDK tells them: every change, a sign-out (null) included. @type {Set<(u: any) => void>} */
const authListeners = new Set();
mock.module(R + 'firebase-client.js', { namedExports: {
    getLatestCircular: async () => null, getLatestNewsletter: async () => null, getLatestHuddle: async () => null, isSafeStorageUrl: () => true,
    resolveDocumentOpenUrl: () => null, fetchSignedDocumentUrl: async () => null, currentUserAfterBoot: (/** @type {number|undefined} */ wait) => bootUser(wait),
    auth: {}, onAuthStateChanged: (/** @type {any} */ _auth, /** @type {(u: any) => void} */ cb) => { authListeners.add(cb); return () => { authListeners.delete(cb); }; } } });
mock.module(R + 'notif.js', { namedExports: { notifSupported: () => true, peekNotifState: () => peek(),
    enableNotifications: (/** @type {any} */ o) => enable(o), disableNotifications: () => disable(), releaseDevicePush: async () => {}, onPagesMirror: () => mirror } });
mock.module(R + 'overlay.js', { namedExports: { holdPageBehind: () => () => {}, letGoOfTheGone() {}, lockBodyScroll() {}, unlockBodyScroll() {}, pushEntry() {}, suppressNextPop() {}, pinCloseButton() {}, openPlaceHere() {},
    registerPopInterceptor() {}, whenHistorySettled: (fn) => fn(), watchScrollFade: () => () => {}, closeOnBackdropTap() {}, arriving() {}, isPlainClick: () => true, confirmDialog: async () => true } });
installMemoryStorage();   // the real ls.js, over empty memory storage
mock.module(R + 'usage-reporter.js', { namedExports: { recordUsage() {}, recordOpen() {} } });
function el() { const a = new Map(); const on = {}; const self = { on, dataset: {}, style: {}, textContent: '', hidden: false, disabled: false,
    classList: { add() {}, remove() {}, toggle() {}, contains: () => false }, addEventListener: (t, f) => { on[t] = f; }, removeEventListener() {},
    setAttribute: (k, v) => a.set(k, String(v)), removeAttribute: (k) => a.delete(k), getAttribute: (k) => a.get(k) ?? null, hasAttribute: (k) => a.has(k),
    focus() { document.activeElement = self; }, remove() {}, appendChild() {}, querySelector: () => null, querySelectorAll: () => [] }; return self; }
const els = new Map();
globalThis.document = { getElementById: (id) => { if (!els.has(id)) els.set(id, el()); return els.get(id); }, createElement: () => el(), body: el(),
    addEventListener() {}, removeEventListener() {}, querySelector: () => null, querySelectorAll: () => [] };
const location = { pathname: '/admin.html', search: '', hash: '', href: 'https://x/admin.html', replace() {} };
globalThis.window = { addEventListener() {}, removeEventListener() {}, matchMedia: () => ({ matches: false }), setTimeout, clearTimeout, location };
globalThis.location = location; globalThis.history = { pushState() {}, back() {}, state: null };
const { initNavPanel } = await import(R + 'nav-panel.js');
const tick = () => new Promise(r => setTimeout(r, 0));
// THE DRAWER IS BUILT ONCE, HERE, NOT IN THE FIRST TEST (test audit, 22 Dec 2026): the second test read the first one's
// drawer, so run by itself it had no burger to press. Its bell is held too — later tests put bells of their own under
// the same id.
initNavPanel({ currentPage: 'admin', memberName: 'A. Test', onSignOut() {} });
const drawer = { burger: document.getElementById('navMenuBtn'), bell: document.getElementById('navNotifBell'), close: document.getElementById('navPanelClose') };
// Named for what it holds (it was titled with the fault: "…repaints over it").
test('a drawer-open refresh that answers after the tap paints nothing over the tap\'s answer', async () => {
    const { burger, bell, close } = drawer;
    burger.on.click(); await tick(); await tick();
    assert.equal(bell.dataset.notifState, 'off-default');
    close.on.click();
    const P = defer(), E = defer(); peek = () => P.p; enable = () => E.p;
    burger.on.click(); await tick();          // refresh started, its peek still out
    const tap = bell.on.click();              // tap to turn on
    E.res('on'); await tap;                   // enable answers first…
    P.res('off-default'); await tick(); await tick();   // …the stale peek (read before the subscribe) answers after
    assert.equal(bell.dataset.notifState, 'on', 'the tap\'s answer stands: the stale read painted nothing');
    assert.equal(bell.getAttribute('aria-pressed'), 'true');
});

// THE BELL TURNS INTO ITS OPPOSITE UNDER THE FINGER: the second half of a double tap on 🔔 turned them straight back on (27 Dec
// 2026). overlay-tap.js takes no second half once something new is under it, so the bell says when it has turned.
test('once a tap is answered, the second half of a double tap is not a tap of its own', async () => {
    const { isSameGesture } = await import(R + 'overlay-tap.js');
    const { burger, bell, close } = drawer;
    close.on.click(); peek = async () => 'on';
    burger.on.click(); await tick(); await tick();
    const click = (/** @type {number} */ detail) => isSameGesture({ detail, timeStamp: 0, clientX: 0, clientY: 0 });
    assert.equal(click(1), false, 'premise: the first is a tap');
    const D = defer(); disable = () => D.p;
    const tap = bell.on.click();
    assert.equal(click(2), false, 'premise: nothing has turned while it works');
    D.res('off-default'); await tap;
    assert.equal(click(2), true);
    disable = async () => 'off-default';
});

test('the toggle says its state once; checking and blocked are not on/off', async () => {
    const { burger, bell, close } = drawer;
    for (const [state, pressed, label] of [['on', 'true', 'Notifications'], ['off-default', 'false', 'Notifications'],
        ['denied', null, 'Notifications blocked — how to allow them']]) {
        close.on.click(); peek = async () => state;
        burger.on.click(); await tick(); await tick();
        assert.deepEqual([bell.getAttribute('aria-pressed'), bell.getAttribute('aria-label')], [pressed, label], state);
    }
});

test('a BLOCKED bell\'s tap is handed to the drawer it sits in: the visual close, then the info panel with this page\'s route', async () => {
    // The bell left nav-panel.js for nav-bell.js (25 Nov 2026) and reaches the drawer only through the two
    // collaborators it is handed. Driven directly, with both recorded: the order matters (the drawer closes
    // visually, keeping its history entry, before the info panel reuses that entry), and so does the page —
    // on Settings the card that says how is on the page under the drawer, so the route is not the menu's.
    const { wireNavBell } = await import(R + 'nav-bell.js');
    const { setNavRail } = await import(R + 'nav-rail.js');   // beside the page there is no ☰ to press
    for (const [page, route, rail] of /** @type {Array<[string, string, boolean]>} */ ([['admin', '☰ →\u00a0Settings →\u00a0Notifications', false],
        ['admin', 'on. Settings →\u00a0Notifications', true], ['settings', 'The Notifications card on this page', false]])) {
        setNavRail(rail);
        const bell = el(); els.set('navNotifBell', bell); els.set('navNotifIcon', el());
        /** @type {any[]} */ const calls = [];
        const refresh = wireNavBell({ currentPage: page, isPanelOpen: () => isPanelOpen(), _closePanelVisualOnly: () => calls.push('visual close'),
            _openInfo: (/** @type {any} */ t, /** @type {any} */ body) => calls.push([t, body]) });
        peek = async () => 'denied';
        await refresh();
        await bell.on.click();
        assert.equal(calls[0], 'visual close', page);
        assert.equal(calls[1]?.[0], bell, `${page}: the info panel takes its title and icon from the bell itself`);
        assert.ok(String(calls[1]?.[1]).includes(route), `${page}: ${calls[1]?.[1]}`);
        assert.equal(calls.length, 2, `${page}: one tap, one hand-over`);
        setNavRail(false);
    }
});

// ── WHILE A TAP IS IN FLIGHT IT SAYS WHICH WAY, AND A TURN-ON THAT FAILS SAYS SO (owner, 26 Nov 2026) ──────
// "Checking…" named both a first read and a tap, so a screen reader heard the bell "checking" for up to eight
// seconds after the member asked it to turn on. And a permission given whose subscription still failed fell
// back to 🔕 with nothing said; the Settings card says ENABLE_FAILED_LINE, and the bell now says it too, in
// the panel its blocked tap uses, under a heading of its own.
test('a tap names its direction while in flight, from the state before it', async () => {
    const { wireNavBell } = await import(R + 'nav-bell.js');
    for (const [before, label] of [['off-default', 'Notifications — turning on…'], ['off-lapsed', 'Notifications — turning on…'], ['on', 'Notifications — turning off…']]) {
        const bell = el(); els.set('navNotifBell', bell); els.set('navNotifIcon', el());
        const refresh = wireNavBell({ currentPage: 'admin', isPanelOpen: () => isPanelOpen(), _closePanelVisualOnly() {}, _openInfo() {} });
        peek = async () => before;
        await refresh();
        const E = defer(); enable = () => E.p;
        const tap = bell.on.click();
        assert.equal(bell.getAttribute('aria-label'), label, before);
        assert.equal(bell.hasAttribute('aria-pressed'), false, `${before}: a tap in flight is not on or off`);
        E.res('on'); await tap;
    }
    enable = async () => 'on';
});

test('a turn-OFF the browser refused says so, in its own words, and the bell stays on', async () => {
    const { wireNavBell } = await import(R + 'nav-bell.js');
    const { DISABLE_FAILED_LINE } = await import(R + 'notif-card-core.js');
    for (const [answer, opens] of [['on', true], ['off-default', false]]) {
        const bell = el(); els.set('navNotifBell', bell); els.set('navNotifIcon', el());
        /** @type {any[]} */ const calls = [];
        const refresh = wireNavBell({ currentPage: 'admin', isPanelOpen: () => isPanelOpen(), _closePanelVisualOnly() {},
            _openInfo: (/** @type {any} */ t, /** @type {any} */ body) => calls.push([t?.dataset?.infoTitle, body]) });
        peek = async () => 'on';
        await refresh();
        disable = async () => answer;
        await bell.on.click();
        assert.deepEqual(calls, opens ? [['Couldn’t turn notifications off', DISABLE_FAILED_LINE]] : [], answer);
        assert.equal(bell.dataset.notifState, answer);
    }
    disable = async () => 'off-default';
});

test('a turn-on that ends "off-lapsed" opens the info panel with the card\'s failure line; other answers open nothing', async () => {
    const { wireNavBell } = await import(R + 'nav-bell.js');
    const { ENABLE_FAILED_LINE } = await import(R + 'notif-card-core.js');
    for (const [answer, opens] of [['off-lapsed', true], ['on', false], ['off-default', false], ['denied', false]]) {
        const bell = el(); els.set('navNotifBell', bell); els.set('navNotifIcon', el());
        /** @type {any[]} */ const calls = [];
        const refresh = wireNavBell({ currentPage: 'admin', isPanelOpen: () => isPanelOpen(), _closePanelVisualOnly: () => calls.push('visual close'),
            _openInfo: (/** @type {any} */ t, /** @type {any} */ body) => calls.push([t, body]) });
        peek = async () => 'off-default';
        await refresh();
        enable = async () => answer;
        await bell.on.click();
        if (!opens) { assert.deepEqual(calls, [], `${answer}: nothing to explain`); continue; }
        assert.equal(calls[0], 'visual close');
        assert.equal(calls[1]?.[1], ENABLE_FAILED_LINE, 'the same words as the Settings card');
        assert.equal(calls[1]?.[0]?.dataset?.infoTitle, 'Couldn’t turn notifications on', 'its own heading, not the blocked one');
        assert.equal(bell.dataset.notifState, 'off-lapsed', 'and the bell shows what is true');
    }
    // The drawer closed during a slow toggle: the panel would reuse a history entry the drawer has given up.
    const bell = el(); els.set('navNotifBell', bell); els.set('navNotifIcon', el());
    isPanelOpen = () => false;
    /** @type {any[]} */ const calls = [];
    const refresh = wireNavBell({ currentPage: 'admin', isPanelOpen: () => isPanelOpen(), _closePanelVisualOnly: () => calls.push('visual close'),
        _openInfo: () => calls.push('panel') });
    peek = async () => 'off-default';
    await refresh();
    enable = async () => 'off-lapsed';
    await bell.on.click();
    assert.deepEqual(calls, [], 'no panel over a drawer that has closed');
    enable = async () => 'on'; isPanelOpen = () => true;
});

// ── AN OFF BELL ON THE PAGES MIRROR EXPLAINS; AN ON ONE STILL TURNS OFF (owner, 26 Nov 2026) ──────────────────
// A subscription made at the GitHub Pages mirror belongs to an address that will close, and a member who also turns
// them on at the main address gets every broadcast twice. The Settings card and the Calendar strip offered no Turn on
// there; the bell did. Its OFF tap now opens the drawer's info panel with its mirror line, and never asks
// notif.js to subscribe — while an ON bell (a device subscribed there before v26.92) still turns them off. Since the
// mirror closed (18 Dec 2026) the one page it still opens with the drawer is the Pay Calculator's way through.
test('on the Pages mirror an OFF bell opens the info panel with its mirror line and never calls enable', async () => {
    const { wireNavBell } = await import(R + 'nav-bell.js');
    const { MIRROR_OFF_LINE } = await import(R + 'notif-card-core.js');
    assert.equal(MIRROR_OFF_LINE, 'This is the app’s older address, which has closed. Turn notifications on at myb-roster.web.app instead.');
    mirror = true;
    try {
        for (const before of ['off-default', 'off-lapsed']) {
            const bell = el(); els.set('navNotifBell', bell); els.set('navNotifIcon', el());
            /** @type {any[]} */ const calls = [];
            const refresh = wireNavBell({ currentPage: 'admin', isPanelOpen: () => isPanelOpen(), _closePanelVisualOnly: () => calls.push('visual close'),
                _openInfo: (/** @type {any} */ t, /** @type {any} */ body) => calls.push([t, body]) });
            peek = async () => before;
            await refresh();
            assert.equal(bell.hasAttribute('aria-pressed'), false, `${before}: an off bell here is not a toggle`);
            assert.equal(bell.getAttribute('aria-label'), 'Notifications off — where to turn them on', before);
            let enables = 0; enable = async () => { enables++; return 'on'; };
            await bell.on.click();
            assert.equal(enables, 0, `${before}: the mirror tap never asks to subscribe`);
            assert.equal(calls[0], 'visual close', before);
            assert.equal(calls[1]?.[1], MIRROR_OFF_LINE, `${before}: the mirror line`);
            assert.equal(calls[1]?.[0]?.dataset?.infoTitle, 'Turn on at the app’s main address', `${before}: its own heading`);
            assert.equal(calls.length, 2, `${before}: one tap, one hand-over`);
            assert.equal(bell.dataset.notifState, before, `${before}: the bell is left as it was`);
        }
    } finally { mirror = false; enable = async () => 'on'; }
});

test('on the Pages mirror an ON bell still turns notifications off', async () => {
    const { wireNavBell } = await import(R + 'nav-bell.js');
    mirror = true;
    try {
        const bell = el(); els.set('navNotifBell', bell); els.set('navNotifIcon', el());
        /** @type {any[]} */ const calls = [];
        const refresh = wireNavBell({ currentPage: 'admin', isPanelOpen: () => isPanelOpen(), _closePanelVisualOnly: () => calls.push('visual close'),
            _openInfo: () => calls.push('panel') });
        peek = async () => 'on';
        await refresh();
        assert.equal(bell.getAttribute('aria-pressed'), 'true', 'an on bell is a toggle here as anywhere');
        let disables = 0; disable = async () => { disables++; return 'off-default'; };
        await bell.on.click();
        assert.equal(disables, 1, 'the tap turned them off');
        assert.deepEqual(calls, [], 'no panel: turning off needs no explaining');
        assert.equal(bell.dataset.notifState, 'off-default');
        assert.equal(bell.getAttribute('aria-label'), 'Notifications off — where to turn them on', 'and now off, it says where they are turned on');
    } finally { mirror = false; disable = async () => 'off-default'; }
});

// ── A DRAWER CLOSED WHILE THE PANEL'S WORDS WERE BEING FETCHED OPENS NO PANEL (28 Nov 2026) ─────────────────
// Both explaining taps import notif-card-core.js first — on a first visit a network fetch. The off-lapsed path asked
// whether the drawer was open only BEFORE that import, and the mirror path never asked: a drawer closed while it
// landed had the info panel opened over the page, on a history entry the drawer had already given up. Here the drawer
// closes inside the import's wait, after every earlier question has been answered yes.
test('a drawer closed during the import of the panel\'s words: no panel, on the mirror tap and the failed turn-on alike', async () => {
    const { wireNavBell } = await import(R + 'nav-bell.js');
    for (const path of ['mirror', 'off-lapsed']) {
        mirror = path === 'mirror';
        try {
            const bell = el(); els.set('navNotifBell', bell); els.set('navNotifIcon', el());
            // The drawer is open when the tap begins. On the mirror nothing asks before the import, so it is closed
            // straight after the tap's first, synchronous part — inside the import's wait. On a failed turn-on the drawer
            // is asked about once the toggle answers (open: that ask is the old guard), and closed by the next ask.
            let hidden = false, asks = 0;
            isPanelOpen = () => { asks += 1; return !(hidden || (path === 'off-lapsed' && asks > 1)); };
            /** @type {any[]} */ const calls = [];
            const refresh = wireNavBell({ currentPage: 'admin', isPanelOpen: () => isPanelOpen(), _closePanelVisualOnly: () => calls.push('visual close'),
                _openInfo: () => calls.push('panel') });
            peek = async () => 'off-default';
            await refresh();
            enable = async () => 'off-lapsed';
            const tap = bell.on.click();
            if (path === 'mirror') hidden = true;      // the drawer closes while the import is in flight
            await tap;
            if (path === 'off-lapsed') assert.equal(asks, 2, 'premise: asked before the import and again after it');
            assert.deepEqual(calls, [], `${path}: a panel opened over a drawer that had closed`);
            assert.equal(bell.disabled, false, `${path}: the bell is left usable`);
        } finally { mirror = false; enable = async () => 'on'; isPanelOpen = () => true; }
    }
});

// ── THE TAPS THAT MUST DO NOTHING, AND THE BELL WITH NO ACCOUNT BEHIND IT (test audit, 22 Dec 2026) ─────────────
// Four lines of nav-bell.js could each be deleted with this file and nav-panel.test.mjs green: the second tap during
// a toggle (two subscriptions asked for at once), the tap on a bell still checking (a device already subscribed is
// subscribed again), the button disabled while its toggle is out, and the bell hidden while the session's account
// is gone — where a tap subscribed, the rules refused the save, and the bell fell back to off with nothing said.
test('a second tap while a toggle is in flight asks for nothing more, and the bell is disabled until it answers', async () => {
    const { wireNavBell } = await import(R + 'nav-bell.js');
    const bell = el(); els.set('navNotifBell', bell); els.set('navNotifIcon', el());
    const refresh = wireNavBell({ currentPage: 'admin', isPanelOpen: () => isPanelOpen(), _closePanelVisualOnly() {}, _openInfo() {} });
    peek = async () => 'off-default';
    await refresh();
    const E = defer(); let enables = 0; enable = () => { enables++; return E.p; };
    try {
        const first = bell.on.click();
        assert.equal(bell.disabled, true, 'the bell can be pressed again while its toggle is out');
        const second = bell.on.click();           // this fake takes a click while disabled, so the handler's own guard is asked
        E.res('on'); await first; await second;
        assert.equal(enables, 1, 'two taps asked the browser for two subscriptions');
        assert.equal(bell.disabled, false, 'the bell is left dead after its answer');
        assert.equal(bell.dataset.notifState, 'on');
    } finally { enable = async () => 'on'; }
});

// Chrome's quiet prompt is easy to miss and may never settle: the bell stood on "turning on…", dead, for the rest of the
// visit. When it is told is notif.js's (notif.test.mjs).
test('a question the browser never has answered gives the bell back, and says where to look', async () => {
    const { wireNavBell } = await import(R + 'nav-bell.js');
    const { STILL_ASKING_LINE, ENABLE_FAILED_LINE } = await import(R + 'notif-card-core.js');
    const bell = el(); els.set('navNotifBell', bell); els.set('navNotifIcon', el());
    /** @type {any[]} */ const said = [];
    const refresh = wireNavBell({ currentPage: 'admin', isPanelOpen: () => isPanelOpen(), _closePanelVisualOnly() {}, _openInfo: (/** @type {any} */ _t, /** @type {any} */ body) => said.push(body) });
    peek = async () => 'off-default';
    await refresh();
    const settle = async () => { for (let i = 0; i < 6; i++) await tick(); };
    const E = defer(); let stillAsking = () => {}; enable = (/** @type {any} */ o) => { stillAsking = o.stillAsking; return E.p; };
    try {
        const first = bell.on.click(); await settle();
        assert.equal(bell.disabled, true, 'premise: waiting on the browser');
        stillAsking(); await settle();
        assert.deepEqual([bell.disabled, bell.dataset.notifState, bell.getAttribute('aria-label')], [false, 'off-default', 'Notifications']);
        assert.deepEqual(said, [STILL_ASKING_LINE]);
        const second = bell.on.click();
        E.res('off-lapsed'); await first; await second;
        assert.equal(bell.disabled, false);
        assert.deepEqual(said.slice(1), [ENABLE_FAILED_LINE], 'two taps on one question: its failure is said once');
        const yes = defer(), older = defer(); enable = (/** @type {any} */ o) => { stillAsking = o.stillAsking; return yes.p; }; peek = () => older.p;
        const third = bell.on.click(); stillAsking(); await settle();
        yes.res('on'); await third; older.res('off-default'); await settle();
        assert.equal(bell.dataset.notifState, 'on', 'a read begun while the browser was asking was painted over its answer');
    } finally { enable = async () => 'on'; peek = async () => 'off-default'; }
});

test('a tap on a bell still checking does nothing: no toggle either way', async () => {
    const { wireNavBell } = await import(R + 'nav-bell.js');
    const bell = el(); els.set('navNotifBell', bell); els.set('navNotifIcon', el());
    wireNavBell({ currentPage: 'admin', isPanelOpen: () => isPanelOpen(), _closePanelVisualOnly() {}, _openInfo() {} });
    bell.dataset.notifState = 'loading';          // as nav-panel-markup.js draws it, before the first read answers
    let asked = 0; enable = async () => { asked++; return 'on'; }; disable = async () => { asked++; return 'off-default'; };
    try {
        await bell.on.click();
        assert.equal(asked, 0, 'a device that may already be subscribed was toggled before its state was known');
        assert.equal(bell.dataset.notifState, 'loading');
    } finally { enable = async () => 'on'; disable = async () => 'off-default'; }
});

test('no account behind the session: the bell is hidden and unread, and comes back when the account does, however late', async () => {
    const { wireNavBell } = await import(R + 'nav-bell.js');
    const bell = el(); els.set('navNotifBell', bell); els.set('navNotifIcon', el());
    const refresh = wireNavBell({ currentPage: 'admin', isPanelOpen: () => isPanelOpen(), _closePanelVisualOnly() {}, _openInfo() {} });
    let peeks = 0; peek = async () => { peeks++; return 'on'; };
    const tell = (/** @type {any} */ user) => { for (const cb of [...authListeners]) cb(user); };
    /** @type {Array<number|undefined>} */ const waits = [];
    bootUser = async (wait) => { waits.push(wait); return null; };
    authListeners.clear();
    try {
        await refresh(); await refresh();
        assert.equal(bell.hidden, true, 'a bell was offered whose subscription the rules would refuse');
        assert.equal(peeks, 0, 'the state was read for an account that is not there');
        assert.deepEqual([waits, authListeners.size], [[3000, 3000], 1], 'three seconds for the restore, then one listener, however often it is asked');
        tell(null); await tick();
        assert.deepEqual([bell.hidden, waits.length], [true, 2], 'the SDK says "nobody" as soon as it is asked: no bell, and not asked round and round');
        // The restore found nobody, and the page then signed the reader in by itself: a computer's menu never opens to ask again.
        bootUser = async () => ({ uid: 'u' });
        tell({ uid: 'u' }); await tick(); await tick();
        assert.equal(bell.hidden, false, 'an account that came late left the bell hidden until the next open');
        assert.equal(bell.dataset.notifState, 'on', 'and unpainted');
        assert.equal(authListeners.size, 0, 'and nobody is left listening');
    } finally { bootUser = async () => ({ uid: 'u' }); peek = async () => 'off-default'; }
});

// A toggle in flight is covered twice (the bell reads "checking" while it is out, and that tap does nothing); the
// mirror's explaining tap changes no state, so the busy flag alone stops its second tap opening a second panel.
test('on the Pages mirror a second tap while the panel\'s words are being fetched opens no second panel', async () => {
    const { wireNavBell } = await import(R + 'nav-bell.js');
    mirror = true;
    try {
        const bell = el(); els.set('navNotifBell', bell); els.set('navNotifIcon', el());
        /** @type {any[]} */ const calls = [];
        const refresh = wireNavBell({ currentPage: 'admin', isPanelOpen: () => isPanelOpen(), _closePanelVisualOnly: () => calls.push('visual close'),
            _openInfo: () => calls.push('panel') });
        peek = async () => 'off-default';
        await refresh();
        const first = bell.on.click(), second = bell.on.click();
        await first; await second;
        assert.deepEqual(calls, ['visual close', 'panel'], 'two taps, two panels on the drawer\'s one history entry');
        await bell.on.click();
        assert.equal(calls.length, 4, 'and the bell is not left busy: the next tap explains again');
    } finally { mirror = false; }
});

// ── THE KEYBOARD'S PLACE, AND A MENU THAT STANDS BESIDE THE PAGE (menu audit, 27 Dec 2026) ─────────────────────
// Disabling the bell while it asks dropped the keyboard's place to the page behind the menu, so the next Tab started from
// the top. And on a computer the menu never "opens" or closes, so the bell took it as open for ever, and could say its
// piece over App Notices, opened while it waited.
test('the bell takes the keyboard back when its answer is in, unless the reader has moved on or the menu has closed', async () => {
    const { wireNavBell } = await import(R + 'nav-bell.js');
    for (const [now, wants] of /** @type {Array<[string, boolean]>} */ ([['nowhere', true], ['nowhere, and it never had it (Safari gives a tapped button none)', false], ['another control', false], ['nowhere, the menu closed', false]])) {
        const bell = el(), other = el(); els.set('navNotifBell', bell); els.set('navNotifIcon', el());
        const refresh = wireNavBell({ currentPage: 'admin', isPanelOpen: () => isPanelOpen(), _closePanelVisualOnly() {}, _openInfo() {} });
        peek = async () => 'off-default'; await refresh();
        const E = defer(); enable = () => E.p;
        try {
            if (now.includes('never')) /** @type {any} */ (document).activeElement = document.body; else bell.focus();
            const tap = bell.on.click();
            /** @type {any} */ (document).activeElement = now === 'another control' ? other : document.body;   // a disabled control loses it
            if (now.endsWith('closed')) isPanelOpen = () => false;
            E.res('on'); await tap;
            assert.equal(document.activeElement === bell, wants, now);
        } finally { enable = async () => 'on'; isPanelOpen = () => true; }
    }
});

test('beside the page as a rail, the bell explains itself while nothing is over it, and never over what is', async () => {
    const { wireNavBell } = await import(R + 'nav-bell.js');
    const { setNavRail } = await import(R + 'nav-rail.js');
    const nothingOver = document.querySelector;
    isPanelOpen = () => false; setNavRail(true);
    try {
        for (const over of [false, true]) {
            const bell = el(); els.set('navNotifBell', bell); els.set('navNotifIcon', el());
            /** @type {any[]} */ const calls = [];
            const refresh = wireNavBell({ currentPage: 'admin', isPanelOpen: () => isPanelOpen(), _closePanelVisualOnly() {}, _openInfo: () => calls.push('panel') });
            peek = async () => 'off-default'; await refresh();
            enable = async () => 'off-lapsed';
            /** @type {any} */ (document).querySelector = (/** @type {string} */ sel) => (over && sel === '.lb-overlay.open' ? {} : null);
            await bell.on.click();
            assert.deepEqual(calls, over ? [] : ['panel'], over ? 'said over App Notices' : 'a computer\'s bell says nothing');
        }
    } finally { document.querySelector = nothingOver; setNavRail(false); isPanelOpen = () => true; enable = async () => 'on'; }
});

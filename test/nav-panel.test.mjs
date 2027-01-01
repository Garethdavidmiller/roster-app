// @lane unit
/**
 * Unit tests for nav-panel.js — the drawer. The App Notices archive's rules are notice-archive.js's, and
 * are tested in notice-archive.test.mjs.
 * Run with: node --experimental-test-module-mocks scripts/run-tests.mjs test/nav-panel.test.mjs
 *
 * nav-panel.js imports browser-only modules (notif.js, overlay.js, ls.js) that touch window/navigator at
 * load. They are mocked so it imports cleanly in Node; ls.js is backed by an in-memory store the tests use.
 */

import { test, describe, mock, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
// The REAL isSafeStorageUrl, from the import-free storage-utils.js, so the mock below uses production
// behaviour instead of a hand-copied mirror that could drift from the real bucket-allowlist rule.
import { isSafeStorageUrl, officeViewerUrl, resolveDocumentOpenUrl } from '../storage-utils.js';
import { installMemoryStorage } from '../test-fixtures/memory-storage.mjs';
import { domFrom, installDom } from './fake-dom.mjs';
import { fakeSession } from './lib/fake-session.mjs';
import { NAV_GUIDES } from '../nav-destinations.js';
import { isPlainClick } from '../overlay-tap.js';   // a leaf: the real rule of which click leaves the page

// Tests live in test/ but address files from the repository root.
const REPO_ROOT_URL = new URL('../', import.meta.url);

// In-memory localStorage backing the ls.js mock — seeded/read directly by tests.
const { store } = installMemoryStorage();
// Order of the sign-out steps, recorded by the notif.js mock and the page callbacks.
/** @type {string[]} */
const signOutLog = [];

/** What the Circular read answers — a test that opens one replaces it. @type {() => Promise<any>} */
let latestCircular = async () => null;
/** What the short-lived link answers — null, as the app ships, unless a test says otherwise. @type {() => Promise<any>} */
let signedDocumentUrl = async () => null;
mock.module('../firebase-client.js', {
    namedExports: {
        getLatestCircular:    () => latestCircular(),
        getLatestNewsletter:  async () => null,
        getLatestHuddle:      async () => null,
        isSafeStorageUrl,   // the real function (see the import note above) — no mirror to keep in sync
        officeViewerUrl,    // the real function — .docx nav links route through it
        resolveDocumentOpenUrl,  // the real rule too: which url a drawer tap actually opens
        // The drawer mints a short-lived url before setting the pre-opened tab's location. `null`
        // is the state the app ships in (no IAM grant), and is what these tests exercise — the
        // stored url must still open, exactly as it did before the endpoint existed.
        fetchSignedDocumentUrl: () => signedDocumentUrl(),
        currentUserAfterBoot: async () => ({ uid: 'u1' }), auth: {}, onAuthStateChanged: () => () => {},   // the drawer bell asks
    },
});
/** Whether this browser has push at all: only the test that reads the bell turns it on. */
let bellSupported = false;
/** What the bell's read and its turn-on answer — a test that races them replaces them. @type {() => Promise<string>} */
let peekState = async () => 'off-default';
/** @type {() => Promise<string>} */
let enableNotif = async () => 'on';
mock.module('../notif.js', {
    namedExports: {
        notifSupported:      () => bellSupported,
        peekNotifState:      () => peekState(),
        enableNotifications: () => enableNotif(),
        disableNotifications: async () => 'off-default',
        releaseDevicePush:    async () => { signOutLog.push('release'); },
    },
});
/** Body-scroll unlocks the drawer asked for — a close it should not have made shows up here. */
let scrollUnlocks = 0;
/** …and the locks, so a test can say the two balance. */
let scrollLocks = 0;
/** What is holding the page behind out of reach now: each surface with what stands beside it. @type {any[][]} */
let held = [];
/** The popstate echoes the drawer asked overlay.js to absorb: one for each Back it makes itself. */
let popsSuppressed = 0;
/** What waits for the drawer's own Back to land, held until the test lands it; null: it lands at once. @type {Array<() => void>|null} */
let settling = null;
/** The drawer's claim on a popstate, which overlay.js asks before it pops its own stack. @type {Array<() => boolean>} */
const popInterceptors = [];
/** …and whether it holds an entry of its own now, which overlay.js asks before it steps off one. @type {() => boolean} */
let holdsEntry = () => false;
/** What opened by itself, and so took no taps at first. */
let arrivals = 0;
/** How often the page was let go of by what had held it still. */
let letGo = 0;
/** What the drawer asked over the page, in the app's own dialog. @type {any[]} */
const asked = [];
fakeSession(mock, { log: signOutLog, answers: { forgetSession: undefined } });
mock.module('../overlay.js', {
    namedExports: {
        lockBodyScroll: () => { scrollLocks += 1; }, unlockBodyScroll: () => { scrollUnlocks += 1; },
        holdPageBehind: (/** @type {any[]} */ ...what) => { held.push(what); let on = true; return () => { if (on) held.splice(held.indexOf(what), 1); on = false; }; }, letGoOfTheGone: () => { letGo += 1; },
        pushEntry: (/** @type {any} */ state) => history.pushState(state, ''),
        suppressNextPop: () => { popsSuppressed += 1; }, registerPopInterceptor: (/** @type {() => boolean} */ claims, /** @type {() => boolean} */ holds) => { popInterceptors.push(claims); holdsEntry = holds; },   // v16.23 pop-ownership hooks
        isPlainClick, openPlaceHere: () => {}, arriving: () => { arrivals += 1; }, confirmDialog: async (/** @type {any} */ o) => { asked.push(o); return true; },
        whenHistorySettled: (/** @type {() => void} */ fn) => { if (settling) settling.push(fn); else fn(); },
        watchScrollFade: () => () => {},   // the body's "more below" fade — decoration; e2e/pages.spec.js tests it
        pinCloseButton: () => {},          // the info panel’s ✕ kept in reach as it scrolls — layout; e2e/pages.spec.js tests it
        // A tap on a drawer lightbox's backdrop closes it. Which taps count is overlay.js's rule, tested
        // there against the real function; here a click on the backdrop itself is enough.
        closeOnBackdropTap: (/** @type {any} */ overlay, /** @type {() => void} */ close) => {
            overlay.addEventListener('click', (/** @type {any} */ e) => { if (e.target === overlay) close(); });
        },
    },
});
/** Every open counter the drawer fired, as `[id, identity]` — recorded, so a test can say which ones it expects. @type {Array<[string, any]>} */
const opens = [];
mock.module('../usage-reporter.js', {
    namedExports: {
        recordUsage: () => {},
        recordOpen:  (/** @type {string} */ id, /** @type {any} */ who) => { opens.push([id, who]); },   // the drawer's doc/guide open counters
    },
});

/** Each time the drawer's Travel row asked for the Travel sheet. */
let travelSheetOpens = 0;
/** @type {any} What the drawer handed the sheet when it last opened it. */
let travelSheetOpts = null;
/** The sheet's own opening fails, as an import does with no signal. */
let travelSheetBreaks = false;
mock.module('../travel-sheet.js', { namedExports: { openTravelSheet: (/** @type {any} */ o) => { if (travelSheetBreaks) throw new Error('no signal'); travelSheetOpens += 1; travelSheetOpts = o; } } });
const { initNavPanel, resetNavPanel } = await import('../nav-panel.js');
const { createDrawerLightboxes } = await import('../nav-drawer-lightboxes.js');
const { setNavRail } = await import('../nav-rail.js');
const { docDateLabel, huddleOpensAsFile, HUDDLE_FORM_KEY } = await import('../doc-dates.js');
const { newsletterInMenu } = await import('../newsletter-recency.js');
const { archiveNotice, READ_AGAIN_IDS } = await import('../notice-archive.js');

// ── initNavPanel DOM guard ────────────────────────────────────────────────────

describe('initNavPanel', () => {
    test('returns early without throwing when #navMenuBtn is not found', () => {
        global.document = { getElementById: () => null };
        assert.doesNotThrow(() => initNavPanel({ currentPage: 'calendar' }));
    });

    test('pre-initialised burger causes immediate return with no DOM mutations', () => {
        let mutated = false;
        const burger = {
            dataset: { navPanelInit: '1' }, // already initialised
            setAttribute: () => { mutated = true; },
            getAttribute: () => null,
            addEventListener: () => {},
        };
        global.document = { getElementById: id => id === 'navMenuBtn' ? burger : null };
        // Must not throw, must not mutate the element further
        initNavPanel({ currentPage: 'calendar' });
        assert.equal(mutated, false, 'no DOM mutation should occur when navPanelInit is already set');
    });
});

// ── Sign-out: the push record is released only once the page has committed ────
// Sep 2026 re-review: the release ran BEFORE the page's onSignOut, and Link Designer's onSignOut could still
// be cancelled over unsaved work — leaving a signed-in device with no push record.

/** A generic element stub: records listeners; every other DOM call is inert. */
function fakeEl() {
    /** @type {Record<string, Function>} */
    const on = {};
    return {
        on, dataset: {}, style: {}, textContent: '', firstChild: null,
        classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
        // Every listener runs, in the order added, as a browser runs them: the drawer adds two for a click.
        addEventListener: (/** @type {string} */ t, /** @type {Function} */ fn) => { const prev = on[t]; on[t] = prev ? (/** @type {any} */ e) => { prev(e); fn(e); } : fn; },
        removeEventListener() {}, setAttribute() {}, removeAttribute() {}, getAttribute: () => null,
        hasAttribute: () => false, focus() {}, remove() {}, appendChild() {},
        querySelector: () => null, querySelectorAll: () => [],
    };
}

/** Initialise the drawer on a fake page and return its Sign out button. */
function mountDrawer(/** @type {any} */ opts) {
    /** @type {Map<string, any>} */
    const els = new Map();
    global.document = /** @type {any} */ ({
        getElementById: (/** @type {string} */ id) => { if (!els.has(id)) els.set(id, fakeEl()); return els.get(id); },
        createElement: () => fakeEl(), body: fakeEl(),
        addEventListener() {}, removeEventListener() {}, querySelector: () => null, querySelectorAll: () => [],
    });
    // A page that is not the Calendar, so a `./#…` link is a navigation (`_onCalendarPage`).
    const location = { pathname: '/link-designer.html', hash: '', replace() {} };
    global.window = /** @type {any} */ ({ addEventListener() {}, removeEventListener() {}, matchMedia: () => ({ matches: false }), setTimeout, clearTimeout, location });
    /** @type {any} */ (global).location = location;
    global.history = /** @type {any} */ ({ pushState() {}, back() {} });
    initNavPanel({ currentPage: 'links', memberName: 'A. Test', ...opts });
    return els.get('navSignOutBtn');
}

// ── The Admin and Pay pills without gates: kept for nobody signed in ──────────────────────────────
// `isNotOtherStaff` is the one gate `initNavPanel` defaults to TRUE (owner, 23 Nov 2026): a page that passes no
// gates — nobody signed in — must keep Admin and Pay, and only an Other Staff login loses them.
describe('the Other Staff gate defaults to keeping Admin and Pay', () => {
    /** The drawer markup a mount injects. @param {any} opts */
    function injected(opts) {
        /** @type {any[]} */ const made = [];
        global.document = /** @type {any} */ ({
            getElementById: () => fakeEl(),
            createElement: () => { const el = fakeEl(); made.push(el); return el; }, body: fakeEl(),
            addEventListener() {}, removeEventListener() {}, querySelector: () => null, querySelectorAll: () => [],
        });
        const location = { pathname: '/link-designer.html', hash: '', replace() {} };
        global.window = /** @type {any} */ ({ addEventListener() {}, removeEventListener() {}, matchMedia: () => ({ matches: false }), setTimeout, clearTimeout, location });
        /** @type {any} */ (global).location = location;
        global.history = /** @type {any} */ ({ pushState() {}, back() {} });
        initNavPanel({ currentPage: 'links', ...opts });
        return made.map(el => String(el.innerHTML ?? '')).join('');
    }
    test('no gates passed: Admin and Pay are drawn', () => {
        const html = injected({});
        assert.ok(html.includes('./admin.html') && html.includes('./paycalc.html'), 'the drawer was built with both pills');
    });
    // END STAFF PIN IS GONE (owner, 23 Nov 2026): a drawer with nobody signed in draws no footer at all —
    // no Lock button, no "Staff PIN access" — and the option an old caller passed for one is not read.
    test('nobody signed in: no footer, and no staff-PIN button, whatever an old caller passes', () => {
        const html = injected({ memberName: null, onSignOut: null, onLockCalendar: { isViewer: () => true, lock: async () => {} } });
        assert.ok(html.includes('./admin.html'), 'premise: the drawer was built');
        assert.ok(!html.includes('navLockCalendarBtn') && !/staff PIN/i.test(html), 'the End staff PIN button came back');
        assert.ok(!html.includes('nav-panel-footer'), 'a footer was drawn for nobody');
    });
    test('an Other Staff login (isNotOtherStaff false): neither is drawn, Settings still is', () => {
        const html = injected({ memberName: 'Q. Example', isNotOtherStaff: false });
        assert.ok(!html.includes('./admin.html') && !html.includes('./paycalc.html'));
        assert.ok(html.includes('./settings.html'));
    });
});

describe('sign-out releases the device push record only once the page commits', () => {
    beforeEach(() => { signOutLog.length = 0; });

    test('a cancelled sign-out (beforeSignOut → false) releases nothing and signs nobody out', async () => {
        const btn = mountDrawer({ beforeSignOut: async () => false, onSignOut: () => signOutLog.push('signout') });
        await btn.on.click();
        assert.deepEqual(signOutLog, []);
    });

    // @guards sign-out-releases-push
    // The session first: two seconds can pass over the push record, and the page closed in them left the person signed in.
    test('a confirmed sign-out forgets the session at once, releases while Firebase still knows them, then signs out', async () => {
        const btn = mountDrawer({ beforeSignOut: async () => true, onSignOut: () => signOutLog.push('signout') });
        await btn.on.click();
        assert.deepEqual(signOutLog, ['forgetSession', 'release', 'signout']);
    });

    test('a page with no beforeSignOut releases and signs out as before', async () => {
        const btn = mountDrawer({ onSignOut: () => signOutLog.push('signout') });
        await btn.on.click();
        assert.deepEqual(signOutLog, ['forgetSession', 'release', 'signout']);
    });
    test('a second tap while the first is in flight does nothing — and a Cancel re-arms it (v24.53)', async () => {
        /** @type {(v: boolean) => void} */ let answer = () => {};
        let asked = 0;
        const btn = mountDrawer({
            beforeSignOut: () => { asked += 1; return new Promise(res => { answer = res; }); },
            onSignOut: () => signOutLog.push('signout'),
        });
        const first = btn.on.click();
        await btn.on.click();                       // the double tap, during the close fade
        await new Promise(r => setTimeout(r, 0));
        assert.equal(asked, 1, 'one "Sign out anyway?", not two stacked');
        answer(false); await first;
        assert.deepEqual(signOutLog, [], 'cancelled');
        const again = btn.on.click();
        await new Promise(r => setTimeout(r, 0));
        assert.equal(asked, 2, 'after a Cancel the button works again');
        answer(true); await again;
        assert.deepEqual(signOutLog, ['forgetSession', 'release', 'signout'], 'and signs out exactly once');
    });
});

test('a sign-out that throws gives the button back, rather than leaving it dead until a reload', async (t) => {
    const said = t.mock.method(console, 'error', () => {});
    let tries = 0;
    const btn = mountDrawer({ onSignOut: () => { tries += 1; throw new Error('the page could not leave'); } });
    await btn.on.click();
    await btn.on.click();
    assert.equal(tries, 2, 'the second tap was refused as if the first were still in flight');
    assert.match(String(said.mock.calls[0]?.arguments[0]), /sign-out failed/);
});

describe('resetNavPanel consumes a live drawer entry (v25.06, whole-app review)', () => {
    // It cleared the flag and left the entry, so after a relogin the member's next Back popped an
    // entry nothing claimed — one press swallowed.
    test('reset with the drawer OPEN pops its entry; with the drawer closed, nothing', () => {
        /** The reset clone-replaces the burger; the fake element needs the two calls it makes. */
        const resettable = () => Object.assign(/** @type {any} */ (document.getElementById('navMenuBtn')),
            { cloneNode: () => ({ removeAttribute() {}, setAttribute() {} }), replaceWith() {} });
        mountDrawer({ onSignOut: () => {} });
        let backs = 0;
        global.history = /** @type {any} */ ({ pushState() {}, back() { backs += 1; } });
        resettable().on.click();   // opens: pushes the drawer's entry
        letGo = 0;
        resetNavPanel();
        assert.equal(letGo, 1, 'the page an open menu or pop-up held still was left held, its owner gone');
        assert.equal(backs, 1, "the open drawer's entry is consumed");
        mountDrawer({ onSignOut: () => {} });
        global.history = /** @type {any} */ ({ pushState() {}, back() { backs += 1; } });
        resettable();
        resetNavPanel();
        assert.equal(backs, 1, 'a closed drawer has no entry to consume');
    });
});

describe('a drawer-link click with the drawer SHUT closes nothing (48-hour review, Nov 2026)', () => {
    // The document hand-off clicks a drawer link programmatically, and it can run after the drawer
    // closed — under App Notices or the info panel. Closing again there unlocked the scroll
    // those panels still hold and dropped the drawer's history marker.
    test('shut: no close, no unlock — open: the ordinary close', () => {
        mountDrawer({ onSignOut: () => {} });
        const panel = /** @type {any} */ (document.getElementById('navPanel'));
        const link = { tagName: 'A', getAttribute: () => './#circular', target: '' };
        // Only the generic link selector matches — the hand-off link carries none of the special classes.
        const target = { closest: (/** @type {string} */ sel) => (sel === '.nav-panel-pill, .nav-panel-link' ? link : null) };
        const click = () => panel.on.click({ target, button: 0, preventDefault() {} });
        scrollUnlocks = 0;
        click();
        assert.equal(scrollUnlocks, 0, 'the drawer was shut: nothing to close, nothing to unlock');
        /** @type {any} */ (document.getElementById('navMenuBtn')).on.click();   // open it
        click();
        assert.equal(scrollUnlocks, 1, 'open, the same click closes it for the navigation');
    });
});

// ── EVERY WAY OUT OF THE DRAWER TAKES ITS HISTORY ENTRY WITH IT (whole-app check, Nov 2026) ──────────
// The drawer pushes one entry when it opens. A page pill REPLACES it with the destination; everything
// else that left by a link only FORGOT it, so a same-URL entry stayed behind and the next Back press did
// nothing: every Daily Huddle opened from the drawer, every guide or page opened in a new tab.
describe('every way out of the drawer takes its history entry with it', () => {
    /** The page's session promise, which the drawer hands the Travel sheet for its counts. */
    const pageSession = new Promise(() => {});
    /** The drawer on a page at `pathname`, opened, and a click on one of its links. @param {string} pathname */
    function openDrawerAt(pathname) {
        // The module keeps its flags between mounts: clear them against an empty page.
        global.document = /** @type {any} */ ({ getElementById: () => null, addEventListener() {}, removeEventListener() {} });
        resetNavPanel();
        mountDrawer({ onSignOut: () => {}, authReady: pageSession });
        const did = { backs: 0, replaced: /** @type {string[]} */ ([]), prevented: false };
        const location = { pathname, hash: '', replace: (/** @type {string} */ to) => { did.replaced.push(to); } };
        Object.assign(/** @type {any} */ (global.window), { location });
        /** @type {any} */ (global).location = location;
        global.history = /** @type {any} */ ({ pushState() {}, back() { did.backs += 1; } });
        /** @type {any} */ (document.getElementById('navMenuBtn')).on.click();   // open: the drawer pushes its entry
        /** @param {{ href?: string, tagName?: string, ctrlKey?: boolean, guide?: boolean, travel?: boolean }} link
         *  `travel`: the Travel row, a button that opens the Travel sheet */
        const click = ({ href = '', tagName = 'A', ctrlKey = false, guide = false, travel = false }) => {
            const el = { tagName: travel ? 'BUTTON' : tagName, target: '', href: `https://example.test/${href.replace(/^\.\//, '')}`,
                dataset: travel ? { opensOver: 'travel' } : {}, getAttribute: (/** @type {string} */ a) => (a === 'href' ? href : null) };
            const wanted = travel ? ['[data-opens-over]', '.nav-panel-pill, .nav-panel-link'] : guide ? ['.nav-panel-link--guide'] : ['.nav-panel-pill, .nav-panel-link'];
            /** @type {any} */ (document.getElementById('navPanel')).on.click({
                target: { closest: (/** @type {string} */ sel) => (wanted.includes(sel) ? el : null) },
                button: 0, ctrlKey, preventDefault: () => { did.prevented = true; } });
            return did;
        };
        return { click, location };
    }

    for (const path of ['/', '/index.html', '/roster-app/']) {
        test(`the Daily Huddle on the Calendar (${path}) pops the drawer's entry, then sets the hash`, () => {
            const { click, location } = openDrawerAt(path);
            const did = click({ href: './#huddle' });
            assert.equal(did.backs, 1, 'the entry was forgotten, not popped — Back then does nothing once');
            assert.equal(location.hash, '#huddle', 'a hash change under this page, not a navigation');
            assert.deepEqual(did.replaced, [], '`./#huddle` from /index.html would be a path change and a reload');
            assert.equal(did.prevented, true);
        });
    }

    test('from any other page it REPLACES the drawer\'s entry with the Calendar, as a page pill does', () => {
        const did = openDrawerAt('/settings.html').click({ href: './#huddle' });
        assert.deepEqual(did.replaced, ['https://example.test/#huddle']);
        assert.equal(did.backs, 0, 'the page is leaving — nothing to pop');
    });

    test('a click that leaves this page where it is pops the entry: a new tab, the "you are here" pill, a guide', () => {
        assert.equal(openDrawerAt('/settings.html').click({ href: './admin.html', ctrlKey: true }).backs, 1, 'a page opened in a new tab');
        assert.equal(openDrawerAt('/settings.html').click({ tagName: 'SPAN' }).backs, 1, 'the inert pill for this page');
        assert.equal(openDrawerAt('/settings.html').click({ href: './fip-guide.html', ctrlKey: true, guide: true }).backs, 1, 'a guide in a new tab');
        const pill = openDrawerAt('/settings.html').click({ href: './admin.html' });
        assert.deepEqual([pill.backs, pill.replaced.length], [0, 1], 'and a plain pill still replaces it, unchanged');
    });

    // The Travel row opens the Travel sheet over this page: the drawer closes properly (its entry popped, or the
    // sheet's own entry would sit on a dead one), and the sheet is asked for once that Back has landed.
    test('the Travel row closes the drawer and opens the Travel sheet, on any page', async () => {
        for (const path of ['/index.html', '/admin.html']) {
            opens.length = 0;
            travelSheetOpens = 0;
            const did = openDrawerAt(path).click({ travel: true });
            assert.equal(did.backs, 1, 'the drawer\'s entry popped');
            assert.deepEqual(did.replaced, [], 'this page is not navigated anywhere');
            // The sheet's module is loaded on demand: wait for it by time, not by five turns (which a loaded machine
            // outran — one run in six, test audit of 22 Dec 2026). A sheet that never opens still fails, two lines down.
            for (const until = Date.now() + 5_000; Date.now() < until && travelSheetOpens === 0;) await new Promise(r => setTimeout(r, 5));
            await new Promise(r => setTimeout(r, 20));   // …and a moment more, so a SECOND opening would be counted
            assert.equal(travelSheetOpens, 1, `the sheet opened once on ${path}`);
            assert.equal(travelSheetOpts?.ready, pageSession, 'the sheet was not handed the page\'s session, so its counts can be refused and lost');
            assert.deepEqual(opens, [], 'the sheet counts its own opening; the drawer counts nothing');
        }
    });
});

// ── The drawer's two hand-made lightboxes (test audit, 7 Nov 2026) ──
// App Notices and the info panel run their own lifecycle (they share the drawer's history entry,
// so createLightbox cannot own them), and nothing here had ever opened one: deleting their 500 ms
// fallback, or breaking Escape, passed this file, and overlay-parity cannot see them (they import no
// dismissOverlay). Driven through the real drawer: the burger opens it, a tap on the panel's link opens
// the lightbox. Their fade out is overlay-fade.js's, which overlay.js's mock leaves real.

/** An element with a working classList, several listeners per event (`once` honoured), and focus. */
function liveEl(/** @type {string[]} */ classes = []) {
    const cls = new Set(classes);
    /** @type {Map<string, string>} */
    const attrs = new Map();
    /** @type {Record<string, Array<{ fn: Function, once: boolean }>>} */
    const listeners = {};
    /** @type {any} */
    const el = {
        dataset: {}, style: {}, textContent: '', hidden: false, firstChild: null,
        classList: {
            add: (/** @type {string[]} */ ...c) => c.forEach(x => cls.add(x)),
            remove: (/** @type {string[]} */ ...c) => c.forEach(x => cls.delete(x)),
            toggle: (/** @type {string} */ c, /** @type {boolean} */ force) => {
                const on = force ?? !cls.has(c); if (on) cls.add(c); else cls.delete(c); return on;
            },
            contains: (/** @type {string} */ c) => cls.has(c),
        },
        addEventListener: (/** @type {string} */ t, /** @type {Function} */ fn, /** @type {any} */ opts) => {
            (listeners[t] ??= []).push({ fn, once: !!opts?.once });
        },
        removeEventListener: (/** @type {string} */ t, /** @type {Function} */ fn) => {
            listeners[t] = (listeners[t] ?? []).filter(l => l.fn !== fn);
        },
        fire: (/** @type {string} */ t, /** @type {any} */ ev = {}) => {
            for (const l of [...(listeners[t] ?? [])]) { if (l.once) el.removeEventListener(t, l.fn); l.fn(ev); }
        },
        // Attributes are KEPT, so a test can read what the drawer set (`aria-hidden`, below).
        setAttribute: (/** @type {string} */ k, /** @type {any} */ v) => { attrs.set(k, String(v)); },
        removeAttribute: (/** @type {string} */ k) => { attrs.delete(k); },
        getAttribute: (/** @type {string} */ k) => attrs.get(k) ?? null, hasAttribute: (/** @type {string} */ k) => attrs.has(k),
        focus() { /** @type {any} */ (global.document).activeElement = el; },
        remove() {}, appendChild() {}, append() {}, querySelector: () => null, querySelectorAll: () => [],
        cloneNode: () => ({ removeAttribute() {}, setAttribute() {} }), replaceWith() {},
    };
    return el;
}

/** Mount the drawer on a page whose elements behave, and return the handles a test drives.
 *  @param {any} [opts] more `initNavPanel` options */
function mountLive(opts = {}) {
    /** @type {Map<string, any>} */
    const els = new Map([
        ['navInfoLightbox', liveEl(['lb-overlay'])],   // the classes the injected markup gives them
        ['navNoticesLightbox',    liveEl(['lb-overlay'])],
    ]);
    /** @type {Function[]} */
    const keydown = [];
    /** @type {Function[]} */
    const popstate = [];
    const page = {
        backs: 0,
        /** Every open `.lb-overlay` this page holds — what `_overlayAbove` reads. */
        openOverlays: () => [...els.values()].filter(e => e.classList.contains('lb-overlay') && e.classList.contains('open')),
        /** A popstate reaching the drawer's own window listener. */
        popstate: () => popstate.slice().forEach(fn => fn({})),
    };
    global.document = /** @type {any} */ ({
        activeElement: null,
        getElementById: (/** @type {string} */ id) => { if (!els.has(id)) els.set(id, liveEl()); return els.get(id); },
        createElement: () => liveEl(), body: liveEl(),
        addEventListener: (/** @type {string} */ t, /** @type {Function} */ fn) => { if (t === 'keydown') keydown.push(fn); },
        removeEventListener: (/** @type {string} */ t, /** @type {Function} */ fn) => {
            const i = keydown.indexOf(fn); if (t === 'keydown' && i !== -1) keydown.splice(i, 1);
        },
        querySelectorAll: (/** @type {string} */ sel) => (sel === '.lb-overlay.open' ? page.openOverlays() : []),
        querySelector: (/** @type {string} */ sel) => (sel === '.lb-overlay.open' ? page.openOverlays()[0] ?? null : null),
    });
    global.window = /** @type {any} */ ({
        addEventListener: (/** @type {string} */ t, /** @type {Function} */ fn) => { if (t === 'popstate') popstate.push(fn); },
        removeEventListener() {}, matchMedia: () => ({ matches: false }),
        setTimeout: (/** @type {any[]} */ ...a) => setTimeout(...a), clearTimeout: (/** @type {any} */ t) => clearTimeout(t) });
    // `state` is the entry the page is ON — what the drawer reads to tell its own entry from another's.
    global.history = /** @type {any} */ ({ state: null, pushState(/** @type {any} */ s) { this.state = s; }, back() { page.backs += 1; } });
    global.requestAnimationFrame = /** @type {any} */ ((/** @type {Function} */ fn) => { fn(); return 0; });
    resetNavPanel();   // the module keeps its flags between mounts — start each test from a closed drawer
    initNavPanel({ currentPage: 'links', memberName: 'A. Test', onSignOut: () => {}, ...opts });
    const $ = (/** @type {string} */ id) => document.getElementById(id);
    /** Fire a key at every document keydown listener, as the browser would; true if one prevented it. */
    const press = (/** @type {string} */ key) => {
        let prevented = false;
        for (const fn of [...keydown]) fn({ key, shiftKey: false, preventDefault: () => { prevented = true; } });
        return prevented;
    };
    /** Open the drawer, then tap the link whose class is `linkClass`. */
    const openFromDrawer = (/** @type {string} */ linkClass) => {
        /** @type {any} */ ($('navMenuBtn')).fire('click');
        const trigger = { dataset: { infoTitle: 'Rail Staff Travel' } };
        /** @type {any} */ ($('navPanel')).fire('click',
            { target: { closest: (/** @type {string} */ sel) => (sel === linkClass ? trigger : null) }, button: 0, preventDefault() {} });
        page.backs = 0;
        scrollUnlocks = 0;
        scrollLocks = 0;
    };
    return { $, press, openFromDrawer, page, els, keys: () => keydown.length };
}

// The info panel (`#navInfoLightbox`) is reached by a document tap the drawer answers in place: here
// the document gate refusing, which answers at once.
const LIGHTBOXES = [
    { name: 'App Notices', link: '.nav-panel-link--notices',  box: 'navNoticesLightbox',    close: 'navNoticesClose',    opener: 'openNotices',    handle: 'noticesLb', opts: {} },
    { name: 'info panel',  link: '.nav-panel-link--circular', box: 'navInfoLightbox', close: 'navInfoClose', opener: 'openInfo', handle: 'infoLb',      opts: { canReadDocuments: () => false } },
];

// A browser refuses to focus what is still hidden, as the drawer is until its first frame: asked once, focus stayed behind it.
test('the menu takes the keyboard when the browser refuses it at first, and stops asking once it has closed', () => {
    mock.timers.enable({ apis: ['setTimeout'] });
    try {
        for (const closes of [false, true]) {
            const { $, press } = mountLive();
            const close = /** @type {any} */ ($('navPanelClose')), take = close.focus.bind(close);
            /** @type {Function[]} */ const frames = [];
            global.requestAnimationFrame = /** @type {any} */ ((/** @type {Function} */ fn) => { frames.push(fn); return 0; });
            let asks = 0;
            close.focus = () => { asks += 1; if (asks > 2) take(); };
            /** @type {any} */ ($('navMenuBtn')).fire('click');
            frames.splice(0).forEach(fn => fn());
            mock.timers.tick(1_000);
            assert.equal(asks, 1, 'premise: asked, and refused');
            if (closes) press('Escape');
            for (let i = 0; i < 5; i++) frames.splice(0).forEach(fn => fn());
            assert.equal(asks, closes ? 1 : 3);
            assert.equal(document.activeElement === close, !closes);
        }
    } finally { mock.timers.reset(); }
});

describe('the drawer\'s hand-made lightboxes keep the shared lifecycle\'s promises', () => {
    beforeEach(() => mock.timers.enable({ apis: ['setTimeout'] }));
    afterEach(() => mock.timers.reset());

    for (const lb of LIGHTBOXES) {
        test(`${lb.name}: Escape closes it, and gives the drawer's history entry back`, () => {
            const { $, press, openFromDrawer, page } = mountLive(lb.opts);
            openFromDrawer(lb.link);
            assert.equal($(lb.box).classList.contains('open'), true, 'premise: the lightbox opened');
            press('Escape');
            assert.equal($(lb.box).classList.contains('open'), false, 'Escape did nothing — a keyboard user cannot leave');
            assert.equal(page.backs, 1, 'the shared history entry was not popped');
        });

        test(`${lb.name}: a drawer rebuilt with it open (a sign-in in place) frees the page and takes its keys away`, () => {
            const { openFromDrawer, keys } = mountLive(lb.opts);
            openFromDrawer(lb.link);
            assert.ok(keys() > 0, 'premise: it is listening');
            resetNavPanel();
            assert.equal(scrollUnlocks, 1, 'the page behind stayed locked, with nothing over it');
            assert.equal(keys(), 0, 'Escape and Tab still go to a lightbox that is gone');
        });

        test(`${lb.name}: a close whose transitionend never comes still finishes at 500 ms`, () => {
            // iOS suppresses transitionend on a backgrounded tab. Without the fallback the lightbox
            // stays `.visible` over the page with the scroll still locked — the app looks frozen.
            const { $, openFromDrawer } = mountLive(lb.opts);
            openFromDrawer(lb.link);
            $(lb.close).fire('click');
            mock.timers.tick(499);
            assert.equal($(lb.box).classList.contains('visible'), true, 'premise: still fading at 499 ms');
            mock.timers.tick(1);
            assert.equal($(lb.box).classList.contains('visible'), false, 'the lightbox never left the screen');
            assert.equal(scrollUnlocks, 1, 'the page behind stayed locked');
            assert.equal(document.activeElement, $('navMenuBtn'), 'focus was not handed back to the burger');
        });

        test(`${lb.name}: a child's transitionend does not finish the fade; the panel's own does`, () => {
            // transitionend BUBBLES (lightbox review R1-4): the ✕'s press easing back reached the panel's
            // listener and finished its fade early, so the panel vanished instead of fading out.
            const { $, openFromDrawer } = mountLive(lb.opts);
            openFromDrawer(lb.link);
            $(lb.close).fire('click');
            $(lb.box).fire('transitionend', { target: $(lb.close) });
            assert.equal($(lb.box).classList.contains('visible'), true, 'a child\'s transition ended the panel\'s fade');
            assert.equal(scrollUnlocks, 0, 'and released the page under a panel still on screen');
            $(lb.box).fire('transitionend', { target: $(lb.box) });
            assert.equal($(lb.box).classList.contains('visible'), false, 'the panel\'s own fade still finishes it');
            assert.equal(scrollUnlocks, 1);
        });

        test(`${lb.name}: under reduced motion the close finishes at once`, () => {
            // shared.css turns the fade off, so no transitionend comes: waiting for the 500 ms fallback left
            // an invisible layer over the page swallowing every tap, with the scroll still locked (R1-10).
            const { $, openFromDrawer } = mountLive(lb.opts);
            /** @type {any} */ (global.window).matchMedia = (/** @type {string} */ q) => ({ matches: q.includes('reduced-motion') });
            openFromDrawer(lb.link);
            $(lb.close).fire('click');
            assert.equal($(lb.box).classList.contains('visible'), false, 'a reduced-motion close waited for a fade that never runs');
            assert.equal(scrollUnlocks, 1, 'the page behind stayed locked');
            assert.equal(document.activeElement, $('navMenuBtn'), 'focus was not handed back to the burger');
        });

        test(`${lb.name}: a second ✕ tap during the fade closes nothing more`, () => {
            // Two finishers for one lock: with a dialog open beneath, the second unlock released the
            // page behind it. createLightbox has refused a second close since v21.86; these had not.
            const { $, openFromDrawer, page } = mountLive(lb.opts);
            openFromDrawer(lb.link);
            $(lb.close).fire('click');
            $(lb.close).fire('click');                          // the double tap, mid-fade
            $(lb.box).fire('click', { target: $(lb.box) });     // …and a backdrop tap for good measure
            $(lb.box).fire('transitionend', { target: $(lb.box) });
            mock.timers.tick(500);
            assert.equal(scrollUnlocks, 1, 'one open, one unlock');
            assert.equal(page.backs, 1, 'one history entry popped');
        });

        test(`${lb.name}: an overlay opened above it owns the keyboard`, () => {
            // A Huddle viewer opened by a notification tap sits over the archive. One Escape used to
            // close both, and Tab was dragged back into the panel the reader could no longer see.
            const { $, press, openFromDrawer, els } = mountLive(lb.opts);
            openFromDrawer(lb.link);
            const viewer = liveEl(['lb-overlay', 'open']);
            els.set('huddleViewer', viewer);
            assert.equal(press('Tab'), false, 'Tab was trapped into the lightbox underneath');
            assert.notEqual(document.activeElement, $(lb.close));
            press('Escape');
            assert.equal($(lb.box).classList.contains('open'), true, 'one Escape closed the lightbox under the viewer too');
            viewer.classList.remove('open');                    // the viewer closes; now this one is on top
            press('Escape');
            assert.equal($(lb.box).classList.contains('open'), false, 'and once on top, Escape reaches it again');
        });

        // …and Back: a dialog over it (the app-update question, the unsaved-work offer) owns its own Back,
        // and the echo of its own Cancel. Both LAND on the drawer's entry, which the lightbox shares; it
        // used to take every pop for its own while open — closing underneath, the dialog left standing.
        test(`${lb.name}: a pop that lands on the drawer's entry is the dialog's above it — one that leaves it is its own`, () => {
            const { $, openFromDrawer, page } = mountLive(lb.opts);
            openFromDrawer(lb.link);
            const own = history.state;
            const claims = () => popInterceptors.some(fn => fn());
            /** @type {any} */ (history).state = own;            // a dialog above was popped
            assert.equal(claims(), false, 'the drawer claimed the dialog\'s Back: the dialog would stay on screen');
            page.popstate();
            assert.equal($(lb.box).classList.contains('open'), true, 'a pop above it closed the lightbox underneath');
            /** @type {any} */ (history).state = null;           // Back with nothing above: the drawer's entry goes
            assert.equal(claims(), true);
            page.popstate();
            assert.equal($(lb.box).classList.contains('open'), false, 'its own Back must still close it');
        });
    }
});

// ── OPENED TWICE, THE PAGE IS LOCKED ONCE (whole-app check, Dec 2026) ───────────────────────────────────
// Each open locked the page and a close unlocked it once, so two opens (two explaining paths answering one
// tap) and one close left the page fixed under no panel until a reload; and a re-open during the fade had the
// old close's finish take the panel off the screen it had just come back to. Driven through the real
// lifecycle, on its own: the drawer's own flags stay false, so its copy wired over the same DOM stands aside.
describe('a drawer lightbox opened twice leaves one lock to release', () => {
    beforeEach(() => mock.timers.enable({ apis: ['setTimeout'] }));
    afterEach(() => mock.timers.reset());

    /** The lightboxes over a mounted page, with their own open flags. @param {any} opts */
    const build = (opts) => {
        const live = mountLive(opts);
        let infoOpen = false, noticesOpen = false;
        const lbs = /** @type {any} */ (createDrawerLightboxes({
            burger: live.$('navMenuBtn'),
            entry: { isPushed: () => true, push() {}, forget() {} },
            info: { isOpen: () => infoOpen, setOpen: v => { infoOpen = v; } },
            notices: { isOpen: () => noticesOpen, setOpen: v => { noticesOpen = v; } },
        }));
        scrollLocks = 0; scrollUnlocks = 0; held = [];
        return { ...live, lbs };
    };

    for (const lb of LIGHTBOXES) {
        test(`${lb.name}: two opens and one close release the page`, () => {
            const { $, lbs } = build(lb.opts);
            lbs[lb.opener]();
            lbs[lb.opener]();
            $(lb.close).fire('click');
            mock.timers.tick(500);
            assert.equal($(lb.box).classList.contains('visible'), false, 'premise: the panel has gone');
            assert.equal(scrollLocks - scrollUnlocks, 0, 'the page stayed locked under no panel');
            assert.deepEqual(held, [], 'and out of reach');
        });

        test(`${lb.name}: re-opened during its fade, it stays on screen holding one lock`, () => {
            const { $, lbs } = build(lb.opts);
            let followed = false;
            lbs[lb.opener]();
            lbs[lb.handle].close(() => { followed = true; });  // a close with something to open after it ("Read in full")
            lbs[lb.opener]();                                   // back again inside the 500 ms fade
            mock.timers.tick(500);
            assert.equal($(lb.box).classList.contains('visible'), true, 'the old close\'s finish took the re-opened panel away');
            assert.equal(scrollLocks - scrollUnlocks, 1, 'one panel on screen, one lock');
            assert.equal(held.length, 1, 'a screen reader could still read the page behind it');
            assert.equal(followed, false, 'what was to follow the close ran with the panel back on screen');
            $(lb.close).fire('click');
            mock.timers.tick(500);
            assert.equal(scrollLocks - scrollUnlocks, 0);
        });
    }
});

// Two taps on ☰ while the page was busy reached it together: the menu opened twice, locked the page twice, and one close
// left it frozen until a reload (menu audit, 27 Dec 2026).
test('the menu opens once, however often ☰ is pressed, and one close frees the page', () => {
    const { $ } = mountLive();
    scrollLocks = 0; scrollUnlocks = 0; held = [];
    const burger = /** @type {any} */ ($('navMenuBtn'));
    burger.fire('click'); burger.fire('click');
    assert.equal(scrollLocks, 1, 'the page was locked twice');
    assert.deepEqual(held, [[$('navPanel'), $('navPanelOverlay')]], 'the page behind the menu can be read — or its backdrop, tapped to close it, cannot be pressed');
    /** @type {any} */ ($('navPanelClose')).fire('click');
    assert.equal(scrollLocks - scrollUnlocks, 0, 'the page stayed frozen under no menu');
    assert.deepEqual(held, [], 'the page stayed out of reach under no menu');
});

// ── A NOTIFICATION TAPPED WITH THE DRAWER OPEN (18 Nov 2026) ─────────────────────────────────────────────
// A tap is a hash navigation, pushed ON TOP of the drawer's entry, and it fires popstate. The drawer closes and lets go of its
// entry; the step off it is overlay-history.js's (overlay-history.test.mjs), told by the drawer whether it still HOLDS one.
test('a notification tapped with the drawer open closes it, and the drawer no longer holds an entry', () => {
    const live = mountLive();
    /** @type {any} */ (live.$('navMenuBtn')).fire('click');
    assert.ok(history.state?.mybNavPanel, 'premise: the drawer pushed its own entry');
    assert.equal(holdsEntry(), true);
    /** @type {any} */ (history).state = null;   // the tap's entry, above the drawer's
    live.page.popstate();
    assert.equal(live.$('navPanel').classList.contains('open'), false);
    assert.equal(holdsEntry(), false);
});

// ── A CLOSE BEFORE THE FIRST FRAME (15 Nov 2026) ─────────────────────────────────────────────────────
// Each panel fades in on the next frame and moves focus to its ✕ 60 ms later, and a close can come
// first: an Escape before a slow engine draws, or a tab that runs no frames while hidden. Run late, the
// frame faded the closed panel back in over the page and the timer moved focus into it; and the close
// waited 500 ms for a fade that never ran, an invisible layer swallowing every tap. createLightbox
// learnt this in v26.12; these two hand-roll their lifecycle, so they had to learn it separately. The
// frames are HELD here, so each test says when they run. The drawer's own 60 ms focus is the last pair.
describe('a close before the first frame keeps the panel closed', () => {
    beforeEach(() => mock.timers.enable({ apis: ['setTimeout'] }));
    afterEach(() => mock.timers.reset());

    /** Hold every frame until the test runs them. @returns {Function[]} */
    const holdFrames = () => {
        /** @type {Function[]} */ const frames = [];
        global.requestAnimationFrame = /** @type {any} */ ((/** @type {Function} */ fn) => { frames.push(fn); return 0; });
        return frames;
    };

    for (const lb of LIGHTBOXES) {
        test(`${lb.name}: closed before it faded in, it goes at once and stays gone`, () => {
            const { $, openFromDrawer } = mountLive(lb.opts);
            const frames = holdFrames();
            openFromDrawer(lb.link);
            assert.equal($(lb.box).classList.contains('visible'), true, 'premise: the tap opened the panel');
            assert.equal($(lb.box).classList.contains('open'), false, 'premise: its first frame has not run');
            $(lb.close).fire('click');
            assert.equal($(lb.box).classList.contains('visible'), false, 'a panel that never faded in waited for a fade that never ran');
            assert.equal(scrollUnlocks, 1, 'the page behind stayed locked');
            assert.equal(document.activeElement, $('navMenuBtn'), 'focus was not handed back to the burger');
            frames.splice(0).forEach(fn => fn());
            assert.equal($(lb.box).classList.contains('open'), false, 'the late frame faded the closed panel back in');
            mock.timers.tick(60);
            assert.equal(document.activeElement, $('navMenuBtn'), 'a 60 ms timer moved focus into a panel that had closed');
            mock.timers.tick(500);
            assert.equal(scrollUnlocks, 1, 'one open, one unlock');
        });

        test(`${lb.name}: a frame nothing closed still fades it in, and its ✕ takes the focus`, () => {
            const { $, openFromDrawer } = mountLive(lb.opts);
            const frames = holdFrames();
            openFromDrawer(lb.link);
            frames.splice(0).forEach(fn => fn());
            assert.equal($(lb.box).classList.contains('open'), true, 'an open panel never faded in');
            mock.timers.tick(60);
            assert.equal(document.activeElement, $(lb.close), 'the open panel\'s ✕ never took the focus');
        });
    }

    test('the drawer: closed inside 60 ms, its ✕ does not take the focus', () => {
        const { $ } = mountLive();
        /** @type {any} */ ($('navMenuBtn')).fire('click');
        /** @type {any} */ ($('navPanelClose')).fire('click');
        assert.equal(document.activeElement, $('navMenuBtn'), 'premise: the close handed focus to the burger');
        mock.timers.tick(60);
        assert.equal(document.activeElement, $('navMenuBtn'), 'the 60 ms timer moved focus into the closed drawer');
    });

    test('the drawer: left open, its ✕ takes the focus at 60 ms', () => {
        const { $ } = mountLive();
        /** @type {any} */ ($('navMenuBtn')).fire('click');
        mock.timers.tick(60);
        assert.equal(document.activeElement, $('navPanelClose'), 'the open drawer\'s ✕ never took the focus');
    });

    // THE VISUAL-ONLY CLOSE MOVES FOCUS OUT TOO (28 Nov 2026). The drawer closes visually to hand over to one of its
    // lightboxes, and only its ✕/Back closes moved focus out before aria-hidden: from App Notices or the info panel,
    // focus sat on the hidden drawer's ✕ for 60 ms, and stayed there if the lightbox never took it. The burger holds
    // it in between, and the lightbox still takes it at its own 60 ms — moving it out steals nothing.
    for (const lb of LIGHTBOXES) {
        test(`${lb.name}: opened from the drawer, focus leaves the hidden drawer at once and reaches the lightbox's ✕`, () => {
            const { $ } = mountLive(lb.opts);
            /** @type {any} */ ($('navPanel')).contains = (/** @type {any} */ n) => n === $('navPanelClose');
            /** @type {any} */ ($('navMenuBtn')).fire('click');
            mock.timers.tick(60);
            assert.equal(document.activeElement, $('navPanelClose'), 'premise: focus is inside the open drawer');
            /** @type {any} */ ($('navPanel')).fire('click', { target: { closest: (/** @type {string} */ sel) =>
                (sel === lb.link ? { dataset: { infoTitle: 'Rail Staff Travel' } } : null) }, button: 0, preventDefault() {} });
            assert.equal($('navPanel').getAttribute('aria-hidden'), 'true', 'premise: the drawer is hidden');
            assert.equal(document.activeElement, $('navMenuBtn'), 'focus was left inside the hidden drawer');
            mock.timers.tick(60);
            assert.equal(document.activeElement, $(lb.close), 'the lightbox no longer takes the focus');
        });
    }
});

// ── THE 8-SECOND BUDGET COVERS THE WHOLE OPEN (whole-app check, Nov 2026) ─────────────────────────────
// The drawer opens a blank tab on the tap and gives it a location once the Circular is read. The read
// raced 8 s; the short-lived link after it did not — its own timeout starts only once a session and an
// ID token are in hand, and a token refresh on a weak signal is bounded only by the SDK's own network
// timeout, tens of seconds. All that time the blank tab sat there and both document links were dead.
describe('opening the latest Circular stays inside its 8-second budget', () => {
    const STORED = 'https://firebasestorage.googleapis.com/v0/b/myb-roster.appspot.com/o/x.pdf?alt=media&token=e2e';
    beforeEach(() => { mock.timers.enable({ apis: ['setTimeout'] }); opens.length = 0; });
    afterEach(() => { mock.timers.reset(); latestCircular = async () => null; signedDocumentUrl = async () => null; });
    const flush = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };

    test('a short-lived link that has not answered by then gives way to the stored url', async () => {
        const { $ } = mountLive();
        /** @type {string[]} */ const opened = [];
        /** @type {any} */ (global.window).open = () => ({ opener: null, close() {}, location: { set href(/** @type {string} */ v) { opened.push(String(v)); } } });
        latestCircular = async () => ({ date: '2026-12-25', storageUrl: STORED, fileType: 'pdf', storagePath: 'circulars/x.pdf' });
        signedDocumentUrl = () => new Promise(r => setTimeout(() => r(null), 30_000));   // a token refresh stuck on a weak signal
        /** @type {any} */ ($('navMenuBtn')).fire('click');
        const link = liveEl(['nav-panel-link', 'nav-panel-link--circular']);
        /** @type {any} */ ($('navPanel')).fire('click', {
            target: { closest: (/** @type {string} */ sel) => (sel === '.nav-panel-link--circular' ? link : null) }, button: 0, preventDefault() {} });
        await flush();
        mock.timers.tick(7_999); await flush();
        assert.deepEqual(opened, [], 'premise: nothing opens before the budget is spent');
        mock.timers.tick(1); await flush();
        assert.deepEqual(opened, [STORED], 'the blank tab waited past the 8 s budget for a link it does not need');
        assert.equal(link.classList.contains('nav-panel-link--loading'), false, 'and both document links are live again');
        // Counted once, as the Circular, against the SIGNED-IN name (the open counters' admin exclusion reads it —
        // usage-reporter.js), and only now that the document has genuinely opened.
        assert.deepEqual(opens, [['circular', 'A. Test']], 'the open is counted once, against the session');
        assert.equal(store.get('myb_circular_latest'), '2026-12-25', 'and the menu says which issue it was');
    });

    // AN UPLOADED DOCUMENT WHOSE LINK THE APP REFUSES IS NOT "NONE UPLOADED" (whole-app check, 17 Nov 2026).
    // The drawer's fallback said the link's own "No Weekly Retail Circular has been uploaded yet", which sent the member
    // away believing there was nothing to read, and nobody told the admin the link was broken.
    test('a Circular whose stored link is refused says it can\'t be opened, and to tell the admin', async () => {
        const { $ } = mountLive();
        let closed = 0;
        /** @type {any} */ (global.window).open = () => ({ opener: null, close() { closed++; }, location: { set href(/** @type {string} */ _v) { throw new Error('a refused link was opened'); } } });
        latestCircular = async () => ({ storageUrl: 'https://example.invalid/x.pdf', fileType: 'pdf', storagePath: 'circulars/x.pdf' });
        /** @type {any} */ ($('navMenuBtn')).fire('click');
        const link = liveEl(['nav-panel-link', 'nav-panel-link--circular']);
        link.dataset.infoTitle = 'Weekly Retail Circular';
        link.dataset.infoBody = 'No Weekly Retail Circular has been uploaded yet — a new one usually arrives on a Friday.';
        /** @type {any} */ ($('navPanel')).fire('click', {
            target: { closest: (/** @type {string} */ sel) => (sel === '.nav-panel-link--circular' ? link : null) }, button: 0, preventDefault() {} });
        await flush();
        assert.equal(closed, 1, 'the blank tab is closed');
        assert.deepEqual(opens, [], 'a document that did not open is not counted');
        assert.equal($('navInfoBody').textContent, 'The latest Weekly Retail Circular can’t be opened — please tell the admin.');
        assert.equal($('navInfoBody').classList.contains('doc-viewer-error'), true, 'a fault was said as if nothing were wrong');
    });

    test('a tap the document gate refuses opens no tab and counts nothing', async () => {
        const { $ } = mountLive({ canReadDocuments: () => false });
        let tabs = 0;
        /** @type {any} */ (global.window).open = () => { tabs++; return null; };
        /** @type {any} */ ($('navMenuBtn')).fire('click');
        const link = liveEl(['nav-panel-link', 'nav-panel-link--circular']);
        /** @type {any} */ ($('navPanel')).fire('click', {
            target: { closest: (/** @type {string} */ sel) => (sel === '.nav-panel-link--circular' ? link : null) }, button: 0, preventDefault() {} });
        await flush();
        assert.equal(tabs, 0, 'refused before the blank tab, which would close a second later');
        assert.deepEqual(opens, [], 'nothing opened, so nothing is counted');
    });
});

// ── A REFRESH NEVER PAINTS OVER A TAP — IN FLIGHT, OR AFTER ITS ANSWER (24-hour check, 22 Nov 2026) ──
// The drawer closed and reopened during a slow toggle started a refresh numbered ABOVE the tap's, whose
// read began before the toggle settled and answered after it: the old 🔕 was painted over the tap's 🔔 —
// the symptom `_bellGen` was written for. (A tap during the open's own slow read is nav-bell.test.mjs's.)
describe('the bell: a drawer reopened during a slow toggle never paints the state from before the tap', () => {
    afterEach(() => { peekState = async () => 'off-default'; enableNotif = async () => 'on'; });
    const flush = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };
    /** A promise and the hand that settles it. */
    const deferred = () => { /** @type {(v: any) => void} */ let resolve = () => {}; const p = new Promise(r => { resolve = r; }); return { p, resolve }; };

    /** Open the drawer on an "off" bell, tap it with a slow turn-on, close and reopen with a slow read. */
    async function tapThenReopen() {
        const { $ } = mountLive();
        const bell = /** @type {any} */ ($('navNotifBell'));
        /** @type {any} */ ($('navMenuBtn')).fire('click');
        await flush();
        assert.equal(bell.dataset.notifState, 'off-default', 'premise: the bell opens on "off"');
        const toggle = deferred();
        enableNotif = () => toggle.p;
        bell.fire('click');
        assert.equal(bell.dataset.notifState, 'loading', 'premise: the tap shows its working glyph');
        /** @type {any} */ ($('navPanelClose')).fire('click');
        const read = deferred();
        peekState = () => read.p;   // a read begun before the toggle settled: it will answer the OLD state
        /** @type {any} */ ($('navMenuBtn')).fire('click');
        await flush();
        return { bell, toggle, read };
    }

    test('the reopen\'s read answering AFTER the toggle settles does not undo it', async () => {
        const { bell, toggle, read } = await tapThenReopen();
        toggle.resolve('on'); await flush();
        assert.equal(bell.dataset.notifState, 'on', 'premise: the tap painted its answer');
        read.resolve('off-default'); await flush();
        assert.equal(bell.dataset.notifState, 'on', 'a read from before the tap painted 🔕 over a device just subscribed');
        assert.equal(bell.getAttribute('aria-pressed'), 'true');
    });

    test('the reopen\'s read answering WHILE the toggle is in flight leaves the working glyph alone', async () => {
        const { bell, toggle, read } = await tapThenReopen();
        read.resolve('off-default'); await flush();
        assert.equal(bell.dataset.notifState, 'loading', 'a refresh painted over a tap still in flight');
        toggle.resolve('on'); await flush();
        assert.equal(bell.dataset.notifState, 'on');
    });

    test('a toggle that errors still restores the real state, once the tap has let go', async () => {
        const { $ } = mountLive();
        const bell = /** @type {any} */ ($('navNotifBell'));
        /** @type {any} */ ($('navMenuBtn')).fire('click');
        await flush();
        enableNotif = async () => { throw new Error('push service down'); };
        peekState = async () => 'off-lapsed';
        const warn = console.warn; console.warn = () => {};
        try { bell.fire('click'); await flush(); } finally { console.warn = warn; }
        assert.equal(bell.dataset.notifState, 'off-lapsed', 'the failed tap left the bell on its working glyph');
        assert.equal(bell.disabled, false);
    });
});

// ── A SLOW DOCUMENT READ BELONGS TO THE DRAWER IT WAS TAPPED IN (review, 21 Nov 2026) ─────────────────────
// `resetNavPanel` + `initNavPanel` rebuild the drawer (a sign-in in place). A Circular read from the OLD drawer
// that answers afterwards must not close the NEW one's state from under it: its classes stayed "open" while the
// module said shut, and Escape stopped working. Both answers are held — the failure fallback and the new-tab close.
describe('a document read that answers after the drawer was rebuilt leaves the new drawer alone', () => {
    const STORED = 'https://firebasestorage.googleapis.com/v0/b/myb-roster.appspot.com/o/x.pdf?alt=media&token=e2e';
    afterEach(() => { latestCircular = async () => null; });
    const flush = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };

    /** @param {any} answer what the old drawer's read finally answers */
    async function rebuildDuringRead(answer) {
        const { $, press, els } = mountLive();
        /** @type {any} */ (global.window).open = () => ({ opener: null, close() {}, location: { set href(/** @type {string} */ _v) {} } });
        /** @type {(v: any) => void} */ let settle = () => {};
        latestCircular = () => new Promise(r => { settle = r; });
        /** @type {any} */ ($('navMenuBtn')).fire('click');
        const link = liveEl(['nav-panel-link', 'nav-panel-link--circular']);
        link.dataset.infoTitle = 'Weekly Retail Circular';
        /** @type {any} */ ($('navPanel')).fire('click', {
            target: { closest: (/** @type {string} */ sel) => (sel === '.nav-panel-link--circular' ? link : null) }, button: 0, preventDefault() {} });
        await flush();
        // THE REBUILD, as the page does it: the old drawer's elements leave the page, and the burger is replaced.
        const oldPanel = /** @type {any} */ ($('navPanel'));
        for (const id of ['navPanel', 'navPanelOverlay', 'navInfoLightbox', 'navNoticesLightbox']) {
            const el = /** @type {any} */ ($(id));
            el.remove = () => { el.isConnected = false; els.delete(id); };
        }
        /** @type {any} */ ($('navMenuBtn')).cloneNode = () => liveEl();
        /** @type {any} */ ($('navMenuBtn')).replaceWith = (/** @type {any} */ fresh) => { els.set('navMenuBtn', fresh); };
        resetNavPanel();
        initNavPanel({ currentPage: 'links', memberName: 'B. Test', onSignOut: () => {} });
        assert.equal(oldPanel.isConnected, false, 'premise: the old drawer has left the page');
        const panel = /** @type {any} */ ($('navPanel'));
        assert.notEqual(panel, oldPanel, 'premise: a new drawer was built');
        /** @type {any} */ ($('navMenuBtn')).fire('click');
        assert.equal(panel.classList.contains('open'), true, 'premise: the new drawer is open');
        settle(answer); await flush();
        assert.equal(panel.classList.contains('open'), true, 'the new drawer was closed by the old one\'s read');
        press('Escape');
        assert.equal(panel.classList.contains('open'), false, 'Escape no longer closes the new drawer: its state was closed under it');
    }

    test('no document — the failure fallback is dropped', () => rebuildDuringRead(null));
    test('a document that opens in its tab — the old drawer\'s close is dropped', () =>
        rebuildDuringRead({ storageUrl: STORED, fileType: 'pdf', storagePath: 'circulars/x.pdf' }));
});

// ── THE DOCUMENT LINKS ON A PAGE THAT PASSES NO GATE (review, 22 Nov 2026) ───────────────────────────────
// `canReadDocuments` defaulted to "yes", and Pay and Trains passed none. Offline the read answers from the
// device's cache without asking a rule (calendar-doc-access.js), so a drawer wired for nobody opened what an
// earlier visitor's session had left there. The default now asks for a named session — `memberName` — and
// the Pay Calculator passes a gate of its own (Trains did too, until the page retired on 20 Dec 2026).
describe('the drawer\'s documents: a named session, or the page\'s own gate', () => {
    const STORED = 'https://firebasestorage.googleapis.com/v0/b/myb-roster.appspot.com/o/x.pdf?alt=media&token=e2e';
    beforeEach(() => { mock.timers.enable({ apis: ['setTimeout'] }); opens.length = 0; });
    afterEach(() => { mock.timers.reset(); latestCircular = async () => null; signedDocumentUrl = async () => null; });
    const flush = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };
    /** Tap the drawer's Circular row; say how many tabs were asked for and what the info panel says. */
    async function tapCircular(/** @type {any} */ opts) {
        const { $ } = mountLive(opts);
        let tabs = 0, reads = 0;
        latestCircular = async () => { reads++; return { storageUrl: STORED, fileType: 'pdf', storagePath: 'circulars/x.pdf' }; };
        /** @type {any} */ (global.window).open = () => { tabs++; return { opener: {}, close() {}, location: {} }; };
        /** @type {any} */ ($('navMenuBtn')).fire('click');
        const link = liveEl(['nav-panel-link', 'nav-panel-link--circular']);
        link.dataset.infoTitle = 'Weekly Retail Circular';
        /** @type {any} */ ($('navPanel')).fire('click', {
            target: { closest: (/** @type {string} */ sel) => (sel === '.nav-panel-link--circular' ? link : null) }, button: 0, preventDefault() {} });
        await flush();
        return { tabs, reads, said: $('navInfoBody').textContent };
    }

    test('no gate and nobody signed in: refused before any tab or read', async () => {
        const got = await tapCircular({ memberName: null, onSignOut: null });
        assert.equal(got.reads, 0, 'a drawer wired for nobody read the documents — offline, the cache answers without a rule');
        assert.equal(got.tabs, 0);
        assert.match(got.said, /^Sign in to read the Weekly Retail Circular\.$/);
    });

    test('no gate and a member signed in: the read goes ahead, as on every named page', async () => {
        const got = await tapCircular({});
        assert.equal(got.reads, 1, 'the default refused a member on a page with a named session');
        assert.equal(got.tabs, 1);
    });

    test('a page\'s own gate decides, in both directions, whoever the drawer was wired for', async () => {
        assert.equal((await tapCircular({ canReadDocuments: () => false })).reads, 0);
        assert.equal((await tapCircular({ memberName: null, onSignOut: null, canReadDocuments: () => true })).reads, 1,
            'a page whose own gate admits the reader must reach the documents, whoever the drawer was wired for');
    });

    test('Pay passes a gate of its own at every drawer it wires', async () => {
        const { readFileSync } = await import('node:fs');
        for (const file of ['paycalc-app.js']) {
            const src = readFileSync(new URL(`./${file}`, REPO_ROOT_URL), 'utf8');
            const local = /\binitNavPanel as ([\w$]+)/.exec(src)?.[1] ?? 'initNavPanel';   // whatever it imports it as
            const calls = src.split(`${local}({`).slice(1).map(rest => rest.slice(0, rest.indexOf('});')));
            assert.ok(calls.length > 0, `${file}: no initNavPanel call found`);
            for (const call of calls) assert.match(call, /canReadDocuments:/, `${file}: a drawer wired with no document gate`);
        }
    });
});

describe('the pre-opened tab is cut off from this page', () => {
    beforeEach(() => mock.timers.enable({ apis: ['setTimeout'] }));
    afterEach(() => { mock.timers.reset(); latestCircular = async () => null; });
    test('its opener is cleared at once, before the document is read', async () => {
        const { $ } = mountLive();
        /** @type {any} */ const tab = { opener: { a: 'this page' }, close() {}, location: {} };
        /** @type {any} */ (global.window).open = () => tab;
        latestCircular = () => new Promise(() => {});                // still reading
        /** @type {any} */ ($('navMenuBtn')).fire('click');
        const link = liveEl(['nav-panel-link', 'nav-panel-link--circular']);
        /** @type {any} */ ($('navPanel')).fire('click', {
            target: { closest: (/** @type {string} */ sel) => (sel === '.nav-panel-link--circular' ? link : null) }, button: 0, preventDefault() {} });
        assert.equal(tab.opener, null, 'the document tab could script this page (and its signed-in session) through window.opener');
    });
});

describe('the Newsletter the drawer opens is kept for the ☰ menu', () => {
    beforeEach(() => mock.timers.enable({ apis: ['setTimeout'] }));
    afterEach(() => mock.timers.reset());
    const flush = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };
    test('its issue date is recorded, as the Calendar\'s own check records it', async () => {
        const { $ } = mountLive();
        /** @type {any} */ (global.window).open = () => ({ opener: null, close() {}, location: {} });
        store.delete('myb_newsletter_latest');
        /** @type {any} */ ($('navMenuBtn')).fire('click');
        const link = liveEl(['nav-panel-link', 'nav-panel-link--newsletter']);
        /** @type {any} */ ($('navPanel')).fire('click', {
            target: { closest: (/** @type {string} */ sel) => (sel === '.nav-panel-link--newsletter' ? link : null) }, button: 0, preventDefault() {} });
        await flush();
        // The mock answers "none uploaded" — the server's own null, which is an answer and is kept as one.
        assert.equal(store.get('myb_newsletter_latest'), '', 'the drawer\'s read said nothing to the menu that offers it');
    });
});

describe('a refusal from the server asks for a sign-in, and never for a PIN, on every page', () => {
    beforeEach(() => mock.timers.enable({ apis: ['setTimeout'] }));
    afterEach(() => { mock.timers.reset(); latestCircular = async () => null; });
    const flush = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };
    for (const pathname of ['/', '/index.html', '/settings.html']) {   // the Calendar, by both names, and a page that is not it
        test(`on ${pathname}`, async () => {
            const { $ } = mountLive();
            let closed = 0;
            Object.assign(global.window, { location: { pathname }, open: () => ({ opener: null, close() { closed++; }, location: {} }) });
            latestCircular = async () => { throw Object.assign(new Error('refused'), { code: 'permission-denied' }); };
            /** @type {any} */ ($('navMenuBtn')).fire('click');
            const link = liveEl(['nav-panel-link', 'nav-panel-link--circular']);
            /** @type {any} */ ($('navPanel')).fire('click', {
                target: { closest: (/** @type {string} */ sel) => (sel === '.nav-panel-link--circular' ? link : null) }, button: 0, preventDefault() {} });
            await flush();
            const said = $('navInfoBody').textContent;
            assert.match(said, /may have ended/, 'premise: an access refusal');
            assert.match(said, /Sign in again/);
            assert.doesNotMatch(said, /PIN|on the Calendar/, 'the drawer sent its reader to the retired staff PIN');
            assert.equal(closed, 1, 'a blank tab was left over the words that say why');
        });
    }
});

// ── The drawer's parts, driven through what nav-panel.js hands them (the split of 25 Nov 2026) ────────────
// The document rows' open left for nav-latest-doc.js and the two lightboxes for nav-drawer-lightboxes.js.
// Every flag stays nav-panel.js's, so each part reaches the drawer only through what it is handed: a getter
// for the open flag, three moves on the history entry. The suites above drive both through the real
// `initNavPanel`; these hold the hand-over itself, which a part reading the wrong collaborator would break.

describe('nav-latest-doc.js — a late answer acts only while the drawer is the open surface', () => {
    beforeEach(() => mock.timers.enable({ apis: ['setTimeout'] }));
    afterEach(() => mock.timers.reset());
    // EACH ROW ITS OWN FETCH (31.04 check): one flag served all three, so the Newsletter tapped while the Circular was
    // loading was dropped, with nothing on its row to say so.
    for (const tab of [true, false]) test(`two rows tapped one after the other are both answered, ${tab ? 'each in its own tab' : 'and with no tab the last one tapped is shown'}`, async () => {
        const { createLatestDocOpener } = await import('../nav-latest-doc.js');
        const STORED = 'https://firebasestorage.googleapis.com/v0/b/myb-roster.appspot.com/o/x.pdf?alt=media&token=';
        /** @type {string[]} */ const went = [];
        let closes = 0;
        global.window = /** @type {any} */ ({ open: () => (tab ? { opener: null, close() {}, location: { set href(/** @type {string} */ v) { went.push(v); } } } : null) });
        const handoff = { setAttribute() {}, href: '', click() { went.push(this.href); } };
        const opener = createLatestDocOpener({
            panel: /** @type {any} */ ({ isConnected: true, querySelector: () => handoff }), isPanelOpen: () => true,
            closePanel: () => { closes++; }, _closePanelVisualOnly() {}, _openInfo() {},
            canReadDocuments: () => true, authReady: Promise.resolve(), _usageId: null,
        });
        const flush = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };
        /** @type {Record<string, () => void>} */ const answer = {};
        const rows = Object.fromEntries(['circular', 'newsletter'].map(id => [id, liveEl(['nav-panel-link'])]));
        let reads = 0;
        const tap = (/** @type {string} */ id) => opener(rows[id], () => { reads++; return new Promise(r => { answer[id] = () => r({ storageUrl: STORED + id, fileType: 'pdf', storagePath: `${id}/x.pdf` }); }); }, id);
        tap('circular'); tap('newsletter'); tap('circular');
        await flush();
        assert.equal(reads, 2, 'a second row was refused while the first was loading, or one row asked twice');
        assert.ok(rows.newsletter.classList.contains('nav-panel-link--loading'), 'the second row showed no sign it was tapped');
        answer.newsletter(); await flush();
        assert.equal(closes, 0, 'the drawer closed over a row still loading');
        assert.equal(rows.newsletter.classList.contains('nav-panel-link--loading'), false);
        answer.circular(); await flush();
        assert.deepEqual(went, tab ? [STORED + 'newsletter', STORED + 'circular'] : ['./#newsletter'], 'the earlier tap took the page from the later one');
        assert.equal(closes, tab ? 1 : 0);
    });

    // Where no tab opens, showing the document means taking THIS page away, and the answer can be eight seconds behind the tap.
    // Where one does, closing a menu already closed takes back the entry, and the page's hold, of whatever was opened since.
    test('a reader who has closed the menu and gone on keeps the page they are on, and what they opened there', async () => {
        const { createLatestDocOpener } = await import('../nav-latest-doc.js');
        for (const [stays, tab] of [[true, false], [false, false], [false, true]]) {
            /** @type {string[]} */ const went = [];
            let open = true, closes = 0;
            global.window = /** @type {any} */ ({ open: () => (tab ? { opener: null, close() {}, location: {} } : null) });
            const handoff = { setAttribute() {}, href: '', click() { went.push(this.href); } };
            const opener = createLatestDocOpener({
                panel: /** @type {any} */ ({ isConnected: true, querySelector: () => handoff }), isPanelOpen: () => open,
                closePanel() { closes++; }, _closePanelVisualOnly() {}, _openInfo() {},
                canReadDocuments: () => true, authReady: Promise.resolve(), _usageId: null,
            });
            const row = liveEl(['nav-panel-link']);
            opener(row, async () => ({ storageUrl: 'https://firebasestorage.googleapis.com/v0/b/myb-roster.appspot.com/o/x.pdf?alt=media&token=x', fileType: 'pdf', storagePath: 'circulars/x.pdf' }), 'circular');
            open = stays;
            for (let i = 0; i < 20; i++) await Promise.resolve();
            assert.deepEqual(went, stays ? ['./#circular'] : [], stays ? 'the document the reader is waiting for' : 'the page was taken from under them');
            assert.equal(closes, 0);
            assert.equal(row.classList.contains('nav-panel-link--loading'), false);
        }
    });

    test('a session that never settles holds the read two seconds, and a read that never answers holds the tab and the row eight', async () => {
        const { createLatestDocOpener } = await import('../nav-latest-doc.js');
        let reads = 0, closed = 0;
        /** @type {any[]} */ const said = [];
        global.window = /** @type {any} */ ({ open: () => ({ opener: null, close() { closed++; }, location: {} }) });
        const row = liveEl(['nav-panel-link']);
        createLatestDocOpener({
            panel: /** @type {any} */ ({ isConnected: true }), isPanelOpen: () => true, closePanel() {}, _closePanelVisualOnly() {},
            _openInfo: (/** @type {any} */ _t, /** @type {any} */ body) => said.push(body),
            canReadDocuments: () => true, authReady: new Promise(() => {}), _usageId: null,
        })(row, () => { reads++; return new Promise(() => {}); }, 'circular');
        const after = async (/** @type {number} */ ms) => { mock.timers.tick(ms); for (let i = 0; i < 20; i++) await Promise.resolve(); return [reads, closed, row.classList.contains('nav-panel-link--loading')]; };
        assert.deepEqual([await after(1_999), await after(1), await after(5_999), await after(1)], [[0, 0, true], [1, 0, true], [1, 0, true], [1, 1, false]]);
        assert.deepEqual(said, ['Couldn’t connect — check your connection and try again.']);
    });

    test('a refused gate explains itself in the info panel, through the drawer\'s own two calls, and opens no tab', async () => {
        const { createLatestDocOpener } = await import('../nav-latest-doc.js');
        for (const open of [true, false]) {
            /** @type {any[]} */ const calls = [];
            let tabs = 0;
            global.window = /** @type {any} */ ({ open: () => { tabs += 1; return null; } });
            const opener = createLatestDocOpener({
                panel: /** @type {any} */ ({ isConnected: true }), isPanelOpen: () => open,
                closePanel: () => calls.push('close'), _closePanelVisualOnly: () => calls.push('visual close'),
                _openInfo: (/** @type {any} */ _t, /** @type {any} */ body, /** @type {any} */ failed) => { calls.push(body); assert.equal(failed, false, 'a sign-in wanted is no fault'); },
                _onCalendarPage: () => false, canReadDocuments: () => false, authReady: Promise.resolve(), _usageId: null,
            });
            const trigger = /** @type {any} */ ({ dataset: { infoTitle: 'Weekly Retail Circular' } });
            opener(trigger, async () => { calls.push('read'); return null; }, 'circular');
            assert.equal(tabs, 0, 'a refused tap opened a tab');
            assert.deepEqual(calls, open ? ['visual close', 'Sign in to read the Weekly Retail Circular.'] : [],
                open ? 'the refusal was not explained over the drawer' : 'with the drawer shut, nothing may open over the page');
        }
    });
});

describe('nav-drawer-lightboxes.js — the two lightboxes share the drawer\'s ONE history entry', () => {
    /** Build both over a fake page; `log` records every move on the entry, every Back and the focus's return. */
    async function build({ pushed = false, railed = false } = {}) {
        const { createDrawerLightboxes } = await import('../nav-drawer-lightboxes.js');
        /** @type {Map<string, any>} */ const els = new Map();
        global.document = /** @type {any} */ ({
            getElementById: (/** @type {string} */ id) => { if (!els.has(id)) els.set(id, fakeEl()); return els.get(id); },
            addEventListener() {}, removeEventListener() {}, querySelectorAll: () => [],
            activeElement: { isConnected: true, focus: () => log.push('row focus') },
        });
        /** @type {string[]} */ const log = [];
        global.window = /** @type {any} */ ({ matchMedia: () => ({ matches: false }) });
        global.history = /** @type {any} */ ({ pushState() {}, back() { log.push('back'); } });
        global.requestAnimationFrame = /** @type {any} */ (() => 0);
        let entry = pushed, infoOpen = false, noticesOpen = false;
        const lbs = createDrawerLightboxes({
            burger: /** @type {any} */ ({ focus: () => log.push('burger focus'), getClientRects: () => (railed ? [] : [{}]) }),
            entry: { isPushed: () => entry, push: () => { entry = true; log.push('push'); }, forget: () => { entry = false; log.push('forget'); } },
            info: { isOpen: () => infoOpen, setOpen: v => { infoOpen = v; } },
            notices: { isOpen: () => noticesOpen, setOpen: v => { noticesOpen = v; } },
        });
        return { lbs, els, log, isOpen: () => infoOpen };
    }

    test('opened from the open drawer it reuses the entry; its ✕ pops that entry once and gives focus back to the burger', async () => {
        const { lbs, els, log, isOpen } = await build({ pushed: true });
        lbs.openInfo(undefined, 'Couldn’t connect');
        assert.equal(isOpen(), true);
        assert.equal(els.get('navInfoBody').textContent, 'Couldn’t connect');
        assert.deepEqual(log, [], 'an entry was already there: none may be pushed');
        els.get('navInfoClose').on.click();
        els.get('navInfoClose').on.click();   // a second tap during the fade
        assert.deepEqual(log, ['forget', 'back', 'burger focus'], 'one close, one Back');
        assert.equal(isOpen(), false);
    });

    // The bell shares this panel with the documents, and took the navy tile that means one (28 Dec 2026).
    test('the tile is a document\'s only for a document, and the red box only for a fault: neither outlasts its own message', async () => {
        const { lbs, els } = await build({ pushed: true });
        const row = /** @type {any} */ ({ dataset: { infoTitle: 'Weekly Retail Circular', infoPage: 'doc', infoBody: 'none yet' } });
        const bell = /** @type {any} */ ({ dataset: { infoTitle: 'Notifications blocked' } });
        const worn = new Set();
        els.get('navInfoBody').classList.toggle = (/** @type {string} */ c, /** @type {boolean} */ on) => { if (on) worn.add(c); else worn.delete(c); };
        const drawn = () => [els.get('navInfoIcon').dataset.page, worn.has('doc-viewer-error')];
        lbs.openInfo(row, 'Couldn’t connect', true);
        assert.deepEqual(drawn(), ['doc', true]);
        lbs.openInfo(row);
        assert.deepEqual(drawn(), ['doc', false], 'nothing uploaded yet is no fault');
        lbs.openInfo(bell, 'Allow them in your browser.');
        assert.deepEqual(drawn(), ['', false]);
    });

    test('the info panel takes no taps at first: it can come seconds after its tap, under a finger on its way elsewhere', async () => {
        const { lbs } = await build({ pushed: true });
        arrivals = 0;
        lbs.openInfo(undefined, 'Couldn’t connect');
        assert.equal(arrivals, 1);
    });

    test('with no entry it pushes one; Back closes it without popping another', async () => {
        const { lbs, log } = await build({ pushed: false });
        lbs.openInfo(undefined, 'x');
        assert.deepEqual(log, ['push']);
        lbs.infoLb.closeFromBack();
        assert.deepEqual(log, ['push', 'forget', 'burger focus'], 'the browser already popped it: no history.back()');
    });

    test('beside the page as a rail, where the burger is not drawn, focus goes back to the row that opened it', async () => {
        const { lbs, els, log } = await build({ railed: true });
        lbs.openInfo(undefined, 'x');
        els.get('navInfoClose').on.click();
        assert.deepEqual(log, ['push', 'forget', 'back', 'row focus'], 'focus was sent to a button that is not on screen, so it fell to the page');
    });
});

// ── THE DRAWER ON A REAL PAGE (test audit, 22 Dec 2026) ─────────────────────────────────────────────────────────────
// Everything above drives the drawer on elements built by hand, most of them inert, and asks for one thing at a time.
// What the drawer DOES to the page was held by no Node test: of 65 lines deleted or inverted in nav-panel.js one at a
// time, 47 passed every drawer suite — the backdrop tap, the scroll lock, what a screen reader is told, the whole Tab
// trap, a guide's 120 ms hand-over, the rail. Here the real `initNavPanel` draws its real markup into a real DOM
// (fake-dom.mjs), and a test taps what a member taps and presses what they press. Layout is the browser lanes'.
describe('the drawer on a real page', () => {
    /** @type {() => void} */ let restore = () => {};
    afterEach(() => { setNavRail(false); restore(); restore = () => {}; store.delete(HUDDLE_FORM_KEY); store.delete('myb_app_notices'); });

    /**
     * A page at `pathname` with the drawer wired, closed. Timers are the test's to move (`t.mock.timers.tick`).
     * @param {import('node:test').TestContext} t
     * @param {{ pathname?: string, rail?: boolean } & Record<string, any>} [o] `rail`: a wide screen; the rest is `initNavPanel`'s
     */
    function realPage(t, { pathname = '/admin.html', rail = false, ...opts } = {}) {
        t.mock.timers.enable({ apis: ['setTimeout'] });
        const { document, window: view } = domFrom('<header><button id="navMenuBtn" type="button">Menu</button></header><main><a id="outside" href="./elsewhere.html">Elsewhere</a></main>');
        restore = installDom(document, view);
        const went = { backs: 0, pushes: 0, replaced: /** @type {string[]} */ ([]), assigned: /** @type {string[]} */ ([]) };
        /** @type {Record<string, Function[]>} */ const heard = {};
        const location = { pathname, hash: '', search: '', href: `https://roster.test${pathname}`,
            replace: (/** @type {string} */ to) => { went.replaced.push(to); }, assign: (/** @type {string} */ to) => { went.assigned.push(to); } };
        global.window = /** @type {any} */ ({
            addEventListener: (/** @type {string} */ type, /** @type {Function} */ fn) => { (heard[type] ??= []).push(fn); },
            removeEventListener: (/** @type {string} */ type, /** @type {Function} */ fn) => { heard[type] = (heard[type] ?? []).filter(f => f !== fn); },
            matchMedia: () => ({ matches: false }), location,
            setTimeout: (/** @type {any[]} */ ...a) => setTimeout(...a), clearTimeout: (/** @type {any} */ id) => clearTimeout(id) });
        /** @type {any} */ (global).location = location;
        const history = { state: /** @type {any} */ (null), pushState(/** @type {any} */ state) { this.state = state; went.pushes += 1; }, back() { went.backs += 1; } };
        global.history = /** @type {any} */ (history);
        global.requestAnimationFrame = /** @type {any} */ ((/** @type {Function} */ fn) => { fn(); return 0; });
        resetNavPanel();   // the module keeps its flags between mounts: clear the last test's against this page
        setNavRail(rail);
        initNavPanel({ currentPage: 'admin', memberName: 'A. Test', onSignOut: () => {}, isAdmin: true, ...opts });
        Object.assign(went, { backs: 0, pushes: 0 });
        scrollLocks = 0; scrollUnlocks = 0; popsSuppressed = 0; opens.length = 0;
        const $ = (/** @type {string} */ sel) => /** @type {any} */ (document.querySelector(sel));
        // A link's `href` reads whole, as a browser resolves it against the page (the parser hands back the attribute).
        for (const a of document.querySelectorAll('#navPanel a[href]')) {
            Object.defineProperty(a, 'href', { get: () => new URL(/** @type {string} */ (a.getAttribute('href')), location.href).href, configurable: true });
        }
        const panel = $('#navPanel'), backdrop = $('#navPanelOverlay'), burger = $('#navMenuBtn');
        return { document, $, panel, backdrop, burger, went, history, location,
            /** A primary-button tap, as a browser sends it; the event, to ask whether the page stopped it. */
            tap: (/** @type {any} */ el, /** @type {Record<string, any>} */ how = {}) => {
                const e = Object.assign(new Event('click', { bubbles: true, cancelable: true }), { button: 0, ...how });
                el.dispatchEvent(e);
                return e;
            },
            /** A key pressed on the page; true when the page kept the key from the browser. */
            key: (/** @type {string} */ key, shiftKey = false) => {
                const e = Object.assign(new Event('keydown', { bubbles: true, cancelable: true }), { key, shiftKey });
                document.dispatchEvent(e);
                return e.defaultPrevented;
            },
            /** Android Back, landing on the entry beneath the drawer's. */
            back: () => { history.state = null; (heard.popstate ?? []).slice().forEach(fn => fn({})); },
            /** What the page shows and says of the drawer now. */
            drawer: () => ({ shown: [panel.classList.contains('open'), backdrop.classList.contains('open')],
                hidden: [panel.getAttribute('aria-hidden'), backdrop.getAttribute('aria-hidden')], expanded: burger.getAttribute('aria-expanded') }) };
    }
    const SHUT = { shown: [false, false], hidden: ['true', 'true'], expanded: 'false' };
    const OPEN = { shown: [true, true], hidden: [null, null], expanded: 'true' };

    test('the menu button opens it — shown, said to be open, the page behind held still — and a tap on the backdrop closes it and takes its entry', (t) => {
        const p = realPage(t);
        assert.equal(p.burger.getAttribute('aria-haspopup'), 'dialog');
        assert.deepEqual(p.drawer(), SHUT, 'premise: the drawer is drawn closed');
        p.tap(p.burger);
        assert.deepEqual(p.drawer(), OPEN);
        assert.deepEqual([scrollLocks, p.went.pushes], [1, 1], 'the page behind still scrolls, or Back has nothing of the drawer’s to pop');
        p.tap(p.backdrop);
        assert.deepEqual(p.drawer(), SHUT, 'a tap beside the drawer left it open, or left a screen reader told it is');
        assert.deepEqual([scrollUnlocks, p.went.backs, popsSuppressed], [1, 1, 1],
            'closed, the page must scroll again, the drawer’s entry must be popped, and that pop’s echo absorbed — once each');
        assert.ok(p.document.activeElement === p.burger, 'focus was left inside a hidden drawer');
    });

    test('Android Back closes it too: the page scrolls again, and no second Back is spent', (t) => {
        const p = realPage(t);
        p.tap(p.burger);
        p.back();
        assert.deepEqual(p.drawer(), SHUT);
        assert.deepEqual([scrollUnlocks, p.went.backs], [1, 0]);
    });

    // A guide opens in THIS window (a new tab leaves the installed app). The tap closes the drawer; 120 ms later the
    // drawer's entry is replaced by the guide — time for the anonymous count to reach the local queue.
    test('a guide: the tap closes the drawer, and 120 ms on its entry is replaced by the guide, told where to come back to, and counted once', (t) => {
        const p = realPage(t);
        p.tap(p.burger);
        const guide = p.$('.nav-panel-link--guide');
        const tapped = p.tap(guide);
        assert.equal(tapped.defaultPrevented, true, 'the link navigated by itself, stacking the guide on the drawer’s entry');
        assert.deepEqual([p.drawer().shown, scrollUnlocks], [[false, false], 1], 'the drawer stayed up, or the page stayed locked, while the guide loaded');
        t.mock.timers.tick(119);
        assert.deepEqual([p.went.replaced, opens], [[], []], 'it left, or counted, before the 120 ms were up');
        t.mock.timers.tick(1);
        const home = new URL(guide.getAttribute('href'), p.location.href);
        assert.deepEqual(p.went.replaced, [`${home.href}?from=admin.html`], 'the guide’s ← must come back to this page');
        assert.deepEqual(opens, [[guide.dataset.openId, 'A. Test']]);
        assert.deepEqual([p.went.assigned, p.went.backs, scrollUnlocks], [[], 0, 1]);
        // Back from the guide can restore this page as it was left: the entry is spent, so opening the drawer again pushes a new one.
        p.tap(p.burger);
        assert.equal(p.went.pushes, 2, 'the drawer still claims an entry it gave to the guide, so this opening has none and Back leaves the page');
    });

    // COUNTED BY THE ID ON THE LINK, NEVER BY ITS ADDRESS: `paycalc-guide.html` contains `guide.html`, so a match on the
    // address counts one guide as another, and both bars on the Usage card still look plausible.
    test('every guide is counted under its own id', (t) => {
        const p = realPage(t, { rail: true });   // a rail goes at once, so each tap counts before the next
        for (const link of p.document.querySelectorAll('.nav-panel-link--guide')) p.tap(link);
        assert.ok(NAV_GUIDES.length >= 5, 'premise: the guides are listed');
        assert.deepEqual(opens.map(([id]) => id), NAV_GUIDES.map(g => g.openId));
    });

    test('a guide: Back inside the 120 ms cancels the navigation, and nothing is counted', (t) => {
        const p = realPage(t);
        p.tap(p.burger);
        p.tap(p.$('.nav-panel-link--guide'));
        p.back();
        t.mock.timers.tick(500);
        assert.deepEqual([p.went.replaced, p.went.assigned, opens], [[], [], []], 'Back was pressed and the page left anyway');
    });

    // On a wide screen the menu stands as a rail (nav-rail.js): never opened, so it holds no history entry.
    test('a rail: a drawer rebuilt on a wide screen stands as one, its rows are painted without it ever opening, and a guide goes at once', (t) => {
        const p = realPage(t, { rail: true });
        assert.deepEqual([p.panel.getAttribute('role'), p.panel.getAttribute('aria-hidden')], ['navigation', null],
            'the rebuilt drawer was left written closed: on screen, and hidden from a screen reader');
        const dates = [...p.document.querySelectorAll('[data-doc-date]')];
        assert.equal(dates.length, 3, 'premise: the three document rows are dated');
        for (const d of dates) d.textContent = 'out of date';
        t.mock.timers.tick(1);
        assert.deepEqual(dates.map(d => d.textContent), dates.map(d => docDateLabel(/** @type {any} */ (d).dataset.docDate)), 'a rail that never opens was never brought up to date');
        const guide = p.$('.nav-panel-link--guide');
        const tapped = p.tap(guide);
        assert.equal(tapped.defaultPrevented, true);
        assert.deepEqual(p.went.assigned, [`${new URL(guide.getAttribute('href'), p.location.href).href}?from=admin.html`], 'with no entry to replace, the guide is simply gone to');
        assert.deepEqual([opens, p.went.replaced, p.went.backs], [[[guide.dataset.openId, 'A. Test']], [], 0]);
    });

    // A rail never opens, so the open's re-read never comes: after a turn-on in the Settings card the bell beside it said 🔕 until the next page.
    test('a rail\'s bell follows a change made elsewhere on the page, and a drawer torn down stops listening', async (t) => {
        t.after(() => { bellSupported = false; peekState = async () => 'off-default'; });
        bellSupported = true;
        let reads = 0;
        peekState = async () => { reads += 1; return 'on'; };
        const p = realPage(t, { rail: true });
        Object.defineProperty(p.document, 'visibilityState', { value: 'visible', configurable: true });
        const settle = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };
        await settle();
        const before = reads;
        p.document.dispatchEvent(new Event('myb:notif-changed'));
        await settle();
        assert.ok(reads > before, 'the bell was not read again');
        assert.equal(p.$('#navNotifBell').dataset.notifState, 'on');
        resetNavPanel();
        const after = reads;
        p.document.dispatchEvent(new Event('myb:notif-changed'));
        await settle();
        assert.equal(reads, after, 'a drawer that is gone still answered');
    });

    test('the rows that change while the page is open are brought up to date on opening, and when the page comes back into view', (t) => {
        const p = realPage(t);
        const dates = [...p.document.querySelectorAll('[data-doc-date]')], newsletter = p.$('.nav-panel-link--newsletter').parentElement;
        const age = () => { for (const d of dates) d.textContent = 'out of date'; newsletter.hidden = newsletterInMenu(); };
        const rows = () => [dates.map(d => d.textContent), newsletter.hidden];
        const upToDate = [dates.map(d => docDateLabel(/** @type {any} */ (d).dataset.docDate)), !newsletterInMenu()];
        const seen = (/** @type {string} */ state) => { Object.defineProperty(p.document, 'visibilityState', { value: state, configurable: true }); p.document.dispatchEvent(new Event('visibilitychange')); };
        age();
        p.tap(p.burger);
        assert.deepEqual(rows(), upToDate, 'the drawer opened on the dates it was built with');
        age();
        seen('hidden');
        assert.notDeepEqual(rows(), upToDate, 'premise: a page going out of view repaints nothing');
        seen('visible');
        assert.deepEqual(rows(), upToDate, 'back in view, the menu still names the Huddle it knew when the page was left');
    });

    test('the keyboard stays in the open drawer: Tab wraps at each end, focus that got out is brought back, a row not on show is no stop — never under a dialog, or with the drawer shut', (t) => {
        const p = realPage(t);
        const outside = p.$('#outside');
        /** Is the focus on this element? (A yes or no: an element in a failed assertion prints the whole page.) */
        const on = (/** @type {any} */ el) => p.document.activeElement === el;
        outside.focus();
        assert.deepEqual([p.key('Tab'), p.key('Escape'), on(outside), scrollUnlocks], [false, false, true, 0], 'a shut drawer took a key');
        p.tap(p.burger);
        const stops = [...p.panel.querySelectorAll('a[href], button:not([disabled]), input:not([disabled])')];
        const notOnShow = (/** @type {any} */ el) => Object.defineProperty(el, 'offsetParent', { value: null, configurable: true });
        notOnShow(stops.at(-1));   // as a link under the folded Reference heading is
        const first = stops[0], last = stops.at(-2), middle = stops[2];
        last.focus();
        assert.deepEqual([p.key('Tab'), on(first)], [true, true], 'Tab from the last row on show left the drawer');
        assert.deepEqual([p.key('Tab', true), on(last)], [true, true], 'Shift+Tab from the first row left the drawer');
        outside.focus();
        assert.deepEqual([p.key('Tab'), on(first)], [true, true], 'focus outside the drawer was not brought back');
        outside.focus();
        assert.deepEqual([p.key('Tab', true), on(last)], [true, true], 'focus outside the drawer was not brought back by Shift+Tab');
        middle.focus();
        assert.deepEqual([p.key('Tab'), p.key('Tab', true), on(middle)], [false, false, true], 'between the ends the browser moves the focus, not the drawer');
        // A dialog over the drawer ("Leave this page anyway?") owns the keyboard: the drawer answers nothing beneath it.
        const dialog = p.document.body.appendChild(Object.assign(p.document.createElement('div'), { className: 'lb-overlay open' }));
        outside.focus();
        assert.deepEqual([p.key('Tab'), p.key('Escape'), on(outside), p.drawer().shown], [false, false, true, [true, true]], 'the drawer took a key from the dialog over it');
        dialog.remove();
        // So does a full-page card that came up by itself (a password to set): the drawer is `inert` beneath it, and no `.lb-overlay` says so.
        /** @type {any} */ (p.$('#navPanel')).inert = true;
        outside.focus();
        assert.deepEqual([p.key('Tab'), p.key('Escape'), on(outside)], [false, false, true], 'the drawer took Tab from the card over it');
        /** @type {any} */ (p.$('#navPanel')).inert = false;
        for (const stop of stops) notOnShow(stop);
        assert.equal(p.key('Tab'), false, 'with nothing in the drawer to stop on, Tab is the browser’s');
        p.key('Escape');
        assert.deepEqual(p.drawer(), SHUT, 'Escape did not close the drawer');
    });

    // What opens over the page pushes an entry of its own, so the drawer's goes first — and the drawer with it.
    test('the brand closes the drawer and pops its entry, then opens About', (t) => {
        /** @type {any[]} */ const said = [];
        const p = realPage(t, { onLogoClick: () => { said.push([p.drawer().shown, p.went.backs]); } });
        p.tap(p.burger);
        p.tap(p.$('#navPanelBrand'));
        assert.deepEqual(said, [[[false, false], 1]], 'About opened over an open drawer, or on top of the drawer’s entry — or not at all');
    });

    test('Sign out closes the drawer and pops its entry before the page is asked anything', async (t) => {
        /** @type {any[]} */ const said = [];
        const p = realPage(t, { onSignOut: () => { said.push([p.drawer().shown, p.went.backs]); } });
        p.tap(p.burger);
        p.tap(p.$('#navSignOutBtn'));
        for (let i = 0; i < 10; i++) await Promise.resolve();
        assert.deepEqual(said, [[[false, false], 1]], 'the sign-out question was asked over the drawer’s entry: a ghost entry for Back');
    });

    // "Read in full" on a page that is not the Calendar leads to the Calendar, asked to open the notice — by REPLACING
    // the entry App Notices shares with the drawer, as a pill replaces it with its page.
    test('App Notices → Read in full, from another page, replaces the drawer’s entry with the Calendar asked to open that notice', (t) => {
        archiveNotice({ id: READ_AGAIN_IDS[0], title: 'A notice with a photograph', section: 'Calendar', date: '2026-12-01', body: 'The first lines of it.' });
        const p = realPage(t);
        p.tap(p.burger);
        p.tap(p.$('.nav-panel-link--notices'));
        const more = p.$('#navNoticesLightbox .notices-item-more');
        assert.equal(more?.textContent, 'Read in full ›', 'premise: the record is offered again');
        p.tap(more);
        assert.deepEqual(p.went.replaced.map(to => new URL(to, p.location.href).href), [`https://roster.test/?notice=${READ_AGAIN_IDS[0]}`]);
        assert.deepEqual([p.went.assigned, p.went.backs], [[], 0]);
    });

    // "Read in full" is offered only where the Calendar can show the notice: one it still holds, and storage that writes
    // (with a full quota it wires no notice at all, so the button would lead to a Calendar that opens nothing).
    test('App Notices offers “Read in full” only on a notice the Calendar can open again, and never where storage will not write', (t) => {
        const add = (/** @type {string} */ id, /** @type {string} */ title) => archiveNotice({ id, title, section: 'Calendar', date: '2026-12-01', body: 'Its words.' });
        add(READ_AGAIN_IDS[0], 'Still held');
        add('long-gone-2020', 'Only its record is left');
        const p = realPage(t);
        const offered = () => {
            p.tap(p.burger);
            p.tap(p.$('.nav-panel-link--notices'));
            const said = [...p.document.querySelectorAll('#navNoticesLightbox .notices-item')]
                .map((/** @type {any} */ i) => [i.querySelector('.notices-item-title').textContent, !!i.querySelector('.notices-item-more')]);
            p.tap(p.$('#navNoticesClose'));
            t.mock.timers.tick(1000);
            return Object.fromEntries(said);
        };
        assert.deepEqual(offered(), { 'Still held': true, 'Only its record is left': false });
        const storage = /** @type {any} */ (global.localStorage), write = storage.setItem;
        t.after(() => { storage.setItem = write; });
        storage.setItem = () => { throw new Error('QuotaExceededError'); };
        assert.deepEqual(offered(), { 'Still held': false, 'Only its record is left': false });
    });

    // The Daily Huddle opens in one tap when it is a file — for somebody who may read it. Anyone else follows the row's
    // link to the viewer, which says why it is locked; a one-tap open would be a refusal with no viewer to explain it.
    for (const may of [false, true]) {
        test(`the Daily Huddle, when it is a file: ${may ? 'one tap opens it in a tab of its own' : 'to a session that may not read documents it is still the link to its viewer'}`, (t) => {
            store.set(HUDDLE_FORM_KEY, 'file');
            assert.equal(huddleOpensAsFile(), true, 'premise: this device last heard the Huddle is a file');
            const p = realPage(t, { canReadDocuments: () => may });
            let tabs = 0;
            /** @type {any} */ (global.window).open = () => { tabs += 1; return { close() {}, location: {} }; };
            p.tap(p.burger);
            const tapped = p.tap(p.$('.nav-panel-link--huddle'));
            assert.deepEqual([tabs, p.went.replaced, tapped.defaultPrevented], may ? [1, [], true] : [0, ['https://roster.test/#huddle'], true]);
            assert.equal(p.$('#navInfoLightbox').classList.contains('open'), false);
        });
    }

    // Each of these pushes a history entry of its own, or asks a question that does. The drawer's Back is answered LATER, so
    // one pushed in between is the one it takes: the thing opens and closes itself. Every test here had that Back land at
    // once, so the wait could be deleted from any of the five.
    test('what a tap opens next waits for the drawer’s own Back to land: About, the sign-out question, the Huddle’s viewer, the Travel sheet, a notice read again', async (t) => {
        t.after(() => { settling = null; });
        archiveNotice({ id: READ_AGAIN_IDS[0], title: 'A notice with a photograph', section: 'Calendar', date: '2026-12-01', body: 'The first lines of it.' });
        /** @type {string[]} */ const did = [];
        const p = realPage(t, { pathname: '/', onLogoClick: () => did.push('About'), beforeSignOut: () => { did.push('asked'); return false; },
            onReadNotice: () => { did.push('notice'); return true; } });
        const seen = () => [...did, ...(p.location.hash ? [p.location.hash] : [])];
        for (const [row, opens_] of [['#navPanelBrand', 'About'], ['#navSignOutBtn', 'asked'], ['.nav-panel-link--huddle', '#huddle'], ['.nav-panel-link--travel', null], ['.nav-panel-link--notices', 'notice']]) {
            settling = []; did.length = 0; p.location.hash = '';
            const sheets = travelSheetOpens;
            p.tap(p.burger);
            p.tap(p.$(/** @type {string} */ (row)));
            if (opens_ === 'notice') { p.tap(p.$('#navNoticesLightbox .notices-item-more')); t.mock.timers.tick(500); }
            assert.deepEqual([settling.length, seen()], [1, []], `${row}: opened while the drawer’s Back was still on its way`);
            settling.splice(0).forEach(fn => fn());
            for (let i = 0; i < 5; i++) await Promise.resolve();
            assert.deepEqual(seen(), opens_ ? [opens_] : [], `${row}: never opened`);
            // The sheet's own file is still being read: waited for, or it lands in the next test (it did, on a busy machine).
            if (row === '.nav-panel-link--travel') {
                for (const until = Date.now() + 5_000; Date.now() < until && travelSheetOpens === sheets;) await new Promise(r => setImmediate(r));
                assert.equal(travelSheetOpens, sheets + 1, 'the Travel sheet never opened');
            }
        }
    });

    test('a row whose sheet could not be fetched says so, in place of the menu that has gone', async (t) => {
        t.mock.method(console, 'error', () => {});
        const p = realPage(t);
        p.tap(p.burger);
        travelSheetBreaks = true; asked.length = 0;
        try {
            p.tap(p.$('.nav-panel-link--travel'));
            for (const until = Date.now() + 5_000; Date.now() < until && !asked.length;) await new Promise(r => setImmediate(r));
            assert.deepEqual(asked.map(a => [a.title, a.cancelLabel]), [['Couldn’t open that', null]]);
            assert.deepEqual(p.drawer(), SHUT);
        } finally { travelSheetBreaks = false; }
    });
});

// LAST IN THE FILE: what this read learns of the Huddle stays in doc-dates.js, and the drawer's own tests start from storage.
describe('nav-latest-doc.js — a Huddle read in the app', () => {
    // Second check, 25 Dec 2026: the Huddle's tab was closed for the in-app viewer, and a Circular tapped since kept the viewer from opening. Nothing was said.
    test('a Huddle that must be read in the app still opens there when another row was tapped since, wherever each row has its own tab', async () => {
        const { createLatestDocOpener } = await import('../nav-latest-doc.js');
        for (const tab of [true, false]) {
            store.delete(HUDDLE_FORM_KEY);
            /** @type {string[]} */ const went = [];
            global.window = /** @type {any} */ ({ open: () => (tab ? { opener: null, close() { went.push('tab closed'); }, location: { href: '' } } : null) });
            const handoff = { setAttribute() {}, href: '', click() { went.push(this.href); } };
            const opener = createLatestDocOpener({
                panel: /** @type {any} */ ({ isConnected: true, querySelector: () => handoff }), isPanelOpen: () => true,
                closePanel() {}, _closePanelVisualOnly() {}, _openInfo() {},
                canReadDocuments: () => true, authReady: Promise.resolve(), _usageId: null,
            });
            opener(liveEl(['nav-panel-link']), async () => ({ date: '2026-12-25', fileType: 'docx', htmlContent: '<p>x</p>' }), 'huddle');
            opener(liveEl(['nav-panel-link']), () => new Promise(() => {}), 'circular');
            for (let i = 0; i < 20; i++) await Promise.resolve();
            assert.deepEqual(went, tab ? ['tab closed', './#huddle'] : [], tab ? 'the Huddle\'s tab closed and nothing opened' : 'the page is the later tap\'s');
            assert.equal(store.get(HUDDLE_FORM_KEY), 'page', 'the next tap would open a tab for it again');
        }
    });
});

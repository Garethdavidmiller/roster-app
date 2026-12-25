// @lane unit
/**
 * Unit tests for calendar-doc-viewer.js — the #circular / #newsletter notification viewer.
 * Run: node --experimental-test-module-mocks scripts/run-tests.mjs test/calendar-doc-viewer.test.mjs
 *
 * WHY THIS FILE EXISTS. v19.01 gave this path a PLAIN `await authReady`, with a comment arguing the
 * visible "Loading…" made an unbounded wait acceptable. It does not: a loading state says something
 * is happening, it does not make the wait RECOVERABLE. On a stalled connection where persistence
 * setup or `signInAnonymously` never settles, the fetch was never attempted and the viewer sat on
 * "Loading…" indefinitely — from an explicit user action (a notification tap), with no failure ever
 * announced to a screen reader and nothing to press.
 *
 * It shipped because nothing tested this module at all. These tests pin the two properties that
 * matter and would have caught it: the open always REACHES A TERMINAL STATE, and the failure state
 * carries a CONTROL rather than only text.
 */
import { test, describe, mock, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { resolveDocumentOpenUrl as realResolveDocumentOpenUrl } from '../storage-utils.js';

// Tests live in test/ but address files from the repository root (moved 24 Nov 2026).
const REPO_ROOT_URL = new URL('../', import.meta.url);

let _circularImpl = () => Promise.resolve(null);
let _newsletterImpl = () => Promise.resolve(null);
/** Every date the viewer handed the ☰ menu's Newsletter memory (newsletter-recency.js). */
const _recorded = [];
mock.module('../newsletter-recency.js', { namedExports: { recordLatestNewsletter: (d) => { _recorded.push(d); } } });
/** Every Circular date the viewer handed the ☰ menu (doc-dates.js). */
const _circularDates = [];
mock.module('../doc-dates.js', { namedExports: { recordDocDate: (k, d) => { if (k === 'circular') _circularDates.push(d); } } });

// The stub must honour onClose — that callback is what invalidates an in-flight open,
// so a stub that swallows it would make the close tests below pass against broken code.
let _lbClose = () => {};
/** How many times the viewer was opened — a re-open nobody asked for is the thing counted. */
let _lbOpens = 0;
/** Every history step the viewer took, and the pop interceptors it registered (cal-docs-8). */
let _historyCalls = [];
let _interceptors = [];
mock.module('../overlay.js', {
    namedExports: {
        // onOpen and afterClose run as the real lifecycle runs them: before the overlay shows, and
        // once a close has landed — the paint-order raise (cal-docs-6) lives in that pair.
        createLightbox: (cfg) => {
            _lbClose = () => { cfg?.onClose?.(); cfg?.afterClose?.(); };
            return { open() { _lbOpens++; cfg?.onOpen?.(); }, close() { _lbClose(); } };
        },
        registerPopInterceptor: (fn) => { _interceptors.push(fn); },
        suppressNextPop: () => { _historyCalls.push('suppress'); },
        whenHistorySettled: (fn) => fn(),
    },
});
// The short-lived-url fetch. Swapped per test; `null` is the state the app SHIPS in
// (no IAM grant yet), so it is the default here too.
let _signedImpl = () => Promise.resolve(null);
/** Whether the stored link passes the app's allowlist — a document with one that does not is not "none uploaded". */
let _safeLink = true;
mock.module('../firebase-client.js', {
    namedExports: {
        getLatestCircular:   (...a) => _circularImpl(...a),
        getLatestNewsletter: (...a) => _newsletterImpl(...a),
        isSafeStorageUrl:    () => _safeLink,
        officeViewerUrl:     (u) => u,
        fetchSignedDocumentUrl: (...a) => _signedImpl(...a),
        // THE REAL ONE, deliberately. Stubbing the decision would leave this file testing that the
        // viewer calls a function, which is not the question — the question is which url a member
        // ends up opening, and only the real rule answers that.
        resolveDocumentOpenUrl: realResolveDocumentOpenUrl,
    },
});
/** @type {any[][]} every recordOpen call, so the open counter's IDENTITY can be asserted */
const _opens = [];
mock.module('../usage-reporter.js', { namedExports: { recordOpen: (...a) => { _opens.push(a); } } });
// The App Speed document timing (perf-reporter.js): its rules are perf-reporter.test.mjs's, and the page proves the
// viewer settles it (calendar-documents.spec.js); here it records nothing, so the viewer's own behaviour is all that is read.
const _noTiming = Object.freeze({ shown() {}, failed() {}, closed() {}, cancel() {} });
/** What each open asked to be timed from — the WIRING of `fromLoad`, which the timer's own tests cannot see. @type {{ key: string, fromLoad: boolean }[]} */
const _timed = [];
mock.module('../perf-reporter.js', { namedExports: { startDocTiming: (key, _id, { fromLoad = false } = {}) => { _timed.push({ key, fromLoad }); return _noTiming; }, NO_DOC_TIMING: _noTiming } });
// The SESSION, not the Calendar's selected member, is the open counter's identity: on the
// station PC the selection is whichever row was picked last, and excluding on it dropped staff opens.
let _session = null;
mock.module('../session.js', { namedExports: { getSession: () => _session } });

const { initDocViewer } = await import('../calendar-doc-viewer.js');

// ── Minimal fake DOM ──────────────────────────────────────────────────────────
function makeEl() {
    const kids = [], listeners = {}, attrs = {};
    let text = '';
    const el = {
        _children: kids, _attrs: attrs, _parent: null, className: '', type: '', style: {},
        // Setting the text replaces the children, as it does in a browser.
        get textContent() { return text + kids.map(c => (typeof c === 'string' ? c : c.textContent)).join(''); },
        set textContent(v) { text = v; kids.length = 0; },
        get children() { return kids.filter(c => typeof c !== 'string'); },
        appendChild(c) { kids.push(c); c._parent = el; return c; },
        append(...parts) { kids.push(...parts); },
        remove() { const at = el._parent?._children.indexOf(el) ?? -1; if (at >= 0) el._parent._children.splice(at, 1); el._parent = null; },
        addEventListener(e, fn) { (listeners[e] ||= []).push(fn); },
        setAttribute(k, v) { attrs[k] = v; }, focus() {},
        classList: { contains: () => false },
        _fire(e) { (listeners[e] || []).forEach(fn => fn()); },
    };
    return el;
}
let _els;
/** The page's `pagehide`/`pageshow`/`hashchange` listeners, by type. */
let _winListeners;
/** A stand-in sessionStorage, so the carried tap (cal-docs-1) can be read and written. */
let _tabStore;
function setupDOM() {
    _els = { docViewer: makeEl(), docViewerContent: makeEl(), docViewerTitle: makeEl(),
             docViewerStatus: makeEl(), docViewerBody: makeEl(), docViewerClose: makeEl() };
    _els.docViewerBody.appendChild(_els.docViewerStatus);   // the status line starts inside the body (index.html)
    _winListeners = {};
    _tabStore = new Map();
    global.document = {
        getElementById: id => _els[id] ?? null,
        createElement:  () => makeEl(),
        addEventListener() {}, removeEventListener() {},
    };
    global.window = {
        location: { hash: '', pathname: '/', search: '' },
        addEventListener(t, fn) { (_winListeners[t] ||= []).push(fn); },
        open() { return null; },
    };
    // bare globals in browsers, as the module uses them
    global.history = { replaceState() { _historyCalls.push('replace'); }, back() { _historyCalls.push('back'); } };
    global.sessionStorage = {
        getItem: k => (_tabStore.has(k) ? _tabStore.get(k) : null),
        setItem: (k, v) => { _tabStore.set(k, String(v)); },
        removeItem: k => { _tabStore.delete(k); },
    };
}
/** A stored link the REAL `resolveDocumentOpenUrl` opens: any other draws "can't be opened" and never an Open button,
 *  so a test that says no button appeared would pass whatever the viewer did. */
const OPENABLE = (/** @type {string} */ n) => `https://firebasestorage.googleapis.com/v0/b/myb-roster.appspot.com/o/${n}.pdf?token=perm`;
const flush = async (n = 8) => { for (let i = 0; i < n; i++) await Promise.resolve(); };
/** Text of everything currently in the viewer body — its status line first, then any button. */
const bodyText = () => _els.docViewerBody._children.map(c => c.textContent).filter(Boolean).join(' | ');

beforeEach(() => {
    _circularImpl = () => Promise.resolve(null); _signedImpl = () => Promise.resolve(null);
    _newsletterImpl = () => Promise.resolve(null); _recorded.length = 0;
    _historyCalls = []; _interceptors = []; _lbOpens = 0; _safeLink = true;
    setupDOM();
});

describe('doc viewer — THE DOCUMENT GATE: a locked tap reads nothing, and the unlock finishes it', () => {
    test('while locked: the message, and NO fetch — cached or live', async () => {
        let fetched = 0;
        _circularImpl = () => { fetched++; return Promise.resolve(null); };
        global.window.location.hash = '#circular';
        const subs = [];
        initDocViewer({ authReady: Promise.resolve(), docAccess: { has: () => false, onChange: fn => { subs.push(fn); return () => {}; } } });
        await flush();
        assert.equal(fetched, 0, 'a locked viewer must not issue the read — the local cache would answer it');
        assert.match(bodyText(), /Sign in to read the Weekly Retail Circular/);
        assert.equal(subs.length, 1, 'it subscribes to the gate so the unlock can finish the tap');
    });

    test('the grant finishes the held tap — the deep link survives the unlock', async () => {
        let fetched = 0;
        _circularImpl = () => { fetched++; return Promise.resolve(null); };
        let open = false;
        const subs = [];
        global.window.location.hash = '#circular';
        initDocViewer({ authReady: Promise.resolve(), docAccess: { has: () => open, onChange: fn => { subs.push(fn); return () => {}; } } });
        await flush();
        assert.equal(fetched, 0);
        open = true; subs.forEach(fn => fn(true));   // the member signs in
        await flush();
        assert.equal(fetched, 1, 'the read the lock held back runs exactly once');
        assert.match(bodyText(), /No Weekly Retail Circular has been uploaded yet/, 'and its result is on screen');
    });

    test('a tap the reader CLOSED while locked is STILL finished by the sign-in — closing was the only way to reach the form', async () => {
        // The locked message sits over the sign-in card. The first cut dropped the held tap on close,
        // which meant: notification tap → message → close it to type → sign in → nothing. Found by the
        // e2e, where Playwright could not reach the form beneath the overlay (then the PIN card's).
        let fetched = 0;
        _circularImpl = () => { fetched++; return Promise.resolve(null); };
        let open = false;
        const subs = [];
        global.window.location.hash = '#circular';
        initDocViewer({ authReady: Promise.resolve(), docAccess: { has: () => open, onChange: fn => { subs.push(fn); return () => {}; } } });
        await flush();
        _lbClose();   // the reader closes the message to get at the sign-in form beneath it
        await flush();
        open = true; subs.forEach(fn => fn(true));
        await flush();
        assert.equal(fetched, 1, 'the document they came for opens once they are signed in');
    });
});

describe('doc viewer — a LOCK while a document is loading takes it down', () => {
    test('the read in flight renders nothing, and the viewer says what unlocks it', async () => {
        /** @type {(v: any) => void} */ let land = () => {};
        _circularImpl = () => new Promise(r => { land = r; });
        let open = true;
        const subs = [];
        global.window.location.hash = '#circular';
        initDocViewer({ authReady: Promise.resolve(), docAccess: { has: () => open, onChange: fn => { subs.push(fn); return () => {}; } } });
        await flush();
        open = false; subs.forEach(fn => fn(false));   // access lost mid-read
        land({ storageUrl: 'https://firebasestorage.googleapis.com/x', date: '2026-10-01', fileType: 'pdf' });
        await flush();
        assert.doesNotMatch(bodyText(), /Open/, 'a read from before the lock must not offer the document');
        assert.match(bodyText(), /Sign in to read the Weekly Retail Circular/);
        let fetched = 0;
        _circularImpl = () => { fetched++; return Promise.resolve(null); };
        open = true; subs.forEach(fn => fn(true));   // the sign-in it asked for goes in
        await flush();
        assert.equal(fetched, 1, 'the document re-opens — the message asked for a sign-in, so the sign-in must work');
    });
});

describe('doc viewer — a COLD deep link waits for the access decision before calling itself locked', () => {
    // The viewer is wired before the Calendar decides access, so a notification tap that cold-opens
    // the page finds the gate shut simply because nothing has been decided yet — and told a
    // signed-in member to unlock it (then with the staff PIN, since retired) for the second or two the decision took.
    // NO ANSWER IS WAITED ON, NOT TIMED OUT (calendar audit 1-1, 18 Dec 2026): the answer can take 10.5 s (the whole
    // access budget, then the silent sign-in's bound), and an 8 s bound of the viewer's own told a member whose answer
    // was still coming to sign in. Under the no-connection card there is no answer at all, and the card is the message.
    test('unanswered: "Loading…", not the locked message — at 8 s, at a minute — and the grant still finishes the tap', async (t) => {
        t.mock.timers.enable({ apis: ['setTimeout'] });
        let fetched = 0;
        _circularImpl = () => { fetched++; return Promise.resolve(null); };
        const gate = gateOf(false);
        global.window.location.hash = '#circular';
        initDocViewer({ authReady: Promise.resolve(), accessDecided: new Promise(() => {}), docAccess: gate });
        await flush();
        for (const ms of [8000, 2500, 50_000]) {                  // past the old bound, past the worst decision, a minute
            t.mock.timers.tick(ms);
            await flush();
            assert.doesNotMatch(bodyText(), /Sign in to read/, `a member was told to sign in before access was answered (${ms} ms more)`);
            assert.match(bodyText(), /Loading/);
        }
        gate.set(true);                                           // the connection is back: the grant
        await flush();
        assert.equal(fetched, 1, 'the grant did not finish the tap it had waited for');
    });

    // A cold load is never granted yet, so the notification's open always went through the lock, and the grant's open
    // lost `fromLoad`: the Circular and the Newsletter were timed from the grant, the Huddle from the load (24h review).
    test('the grant\'s open of a notification tap is timed from the LOAD, as the Huddle\'s is; a later reopen is not', async () => {
        const gate = gateOf(false);
        global.window.location.hash = '#circular';
        initDocViewer({ authReady: Promise.resolve(), accessDecided: new Promise(() => {}), docAccess: gate });
        await flush();
        _timed.length = 0;
        gate.set(true);
        await flush();
        assert.deepEqual(_timed, [{ key: 'circular', fromLoad: true }]);
        _timed.length = 0;
        gate.set(false); gate.set(true);   // a lock and a sign-in while it was open: the reopen is no longer the load's
        await flush();
        assert.deepEqual(_timed, [{ key: 'circular', fromLoad: false }]);
    });

    test('a REFUSAL that comes after 10 s still says what unlocks it', async (t) => {
        t.mock.timers.enable({ apis: ['setTimeout'] });
        let decide = () => {};
        global.window.location.hash = '#circular';
        initDocViewer({ authReady: Promise.resolve(), accessDecided: new Promise(r => { decide = r; }), docAccess: gateOf(false) });
        await flush();
        t.mock.timers.tick(10_000);
        await flush();
        assert.match(bodyText(), /Loading/, 'premise: nothing decided before the answer');
        decide();
        await flush();
        assert.match(bodyText(), /Sign in to read the Weekly Retail Circular/);
    });

    test('decided LOCKED: only now does it say what unlocks it', async () => {
        let decide = () => {};
        global.window.location.hash = '#circular';
        initDocViewer({ authReady: Promise.resolve(), accessDecided: new Promise(r => { decide = r; }),
            docAccess: { has: () => false, onChange: () => () => {} } });
        await flush();
        decide(); await flush();
        assert.match(bodyText(), /Sign in to read the Weekly Retail Circular/);
    });

    test('decided GRANTED: the held tap reads, and the locked message never appears', async () => {
        let fetched = 0;
        _circularImpl = () => { fetched++; return Promise.resolve(null); };
        let open = false, decide = () => {};
        const subs = [];
        global.window.location.hash = '#circular';
        initDocViewer({ authReady: Promise.resolve(), accessDecided: new Promise(r => { decide = r; }),
            docAccess: { has: () => open, onChange: fn => { subs.push(fn); return () => {}; } } });
        await flush();
        open = true; subs.forEach(fn => fn(true)); decide();   // the grant lands, then the decision settles
        await flush();
        assert.equal(fetched, 1);
        assert.doesNotMatch(bodyText(), /Sign in to read/);
    });

    test('once decided, a LATER locked tap says what unlocks it straight away', async () => {
        /** @type {Function|null} */ let onHash = null;
        global.window.addEventListener = (ev, fn) => { if (ev === 'hashchange') onHash = fn; };
        initDocViewer({ authReady: Promise.resolve(), accessDecided: Promise.resolve(),
            docAccess: { has: () => false, onChange: () => () => {} } });
        await flush();
        global.window.location.hash = '#circular';
        onHash?.();
        assert.match(bodyText(), /Sign in to read the /, 'a tap after the decision sat on "Loading…"');
    });

    test('a waiting tap the reader CLOSED is not re-shown by the decision', async () => {
        let decide = () => {};
        global.window.location.hash = '#circular';
        initDocViewer({ authReady: Promise.resolve(), accessDecided: new Promise(r => { decide = r; }),
            docAccess: { has: () => false, onChange: () => () => {} } });
        await flush();
        _lbClose();
        _els.docViewerStatus.textContent = '';
        decide(); await flush();
        assert.equal(bodyText(), '', 'the decision wrote into a viewer the reader had closed');
    });

    // CLOSED WHILE IT SAID "Loading…", THE TAP IS GIVEN UP (whole-app check, 17 Nov 2026). The held key
    // survives a close so that the sign-in the LOCKED message asks for can finish the tap — but a reader who
    // closed "Loading…" had been asked for nothing, and the grant a moment later (a signed-in member's
    // identity restoring) opened the viewer again by itself, over whatever they had gone back to.
    test('a waiting tap the reader CLOSED is given up — the grant that follows opens nothing and reads nothing', async () => {
        let fetched = 0;
        _circularImpl = () => { fetched++; return Promise.resolve(null); };
        let open = false, decide = () => {};
        const subs = [];
        global.window.location.hash = '#circular';
        initDocViewer({ authReady: Promise.resolve(), accessDecided: new Promise(r => { decide = r; }),
            docAccess: { has: () => open, onChange: fn => { subs.push(fn); return () => {}; } } });
        await flush();
        assert.match(bodyText(), /Loading/, 'premise: undecided, so it waits');
        assert.equal(_lbOpens, 1);
        _lbClose();                                            // "not now"
        open = true; subs.forEach(fn => fn(true)); decide();   // the member's identity restores
        await flush();
        assert.equal(_lbOpens, 1, 'the viewer opened again by itself after the reader had closed it');
        assert.equal(fetched, 0);
    });
});

describe('doc viewer — a document whose stored link the app will not open is not "none uploaded"', () => {
    test('it says the document can\'t be opened and to tell the admin — not that there is nothing to read', async () => {
        _safeLink = false;
        _circularImpl = () => Promise.resolve({ storageUrl: 'https://example.invalid/x.pdf', date: '2026-11-13', fileType: 'pdf' });
        global.window.location.hash = '#circular';
        initDocViewer({ authReady: Promise.resolve() });
        await flush();
        assert.doesNotMatch(bodyText(), /uploaded yet/, 'an uploaded document was reported as never uploaded');
        assert.match(bodyText(), /The latest Weekly Retail Circular can’t be opened — please tell the admin\./);
        assert.doesNotMatch(bodyText(), /Open/, 'and nothing offers the link it refused');
    });

    test('none at all is still "not uploaded yet"', async () => {
        global.window.location.hash = '#circular';
        initDocViewer({ authReady: Promise.resolve() });
        await flush();
        assert.match(bodyText(), /No Weekly Retail Circular has been uploaded yet/);
    });
});

describe('doc viewer — the open must always reach a terminal state', () => {
    test('a never-resolving authReady still reads after 2 s and ends in an answer, not "Loading…" forever', async (t) => {
        t.mock.timers.enable({ apis: ['setTimeout'] });
        let fetched = false;
        _circularImpl = () => { fetched = true; return Promise.resolve(null); };

        // A notification tap lands on the hash, then the module initialises and opens the viewer.
        global.window.location.hash = '#circular';
        initDocViewer({ authReady: new Promise(() => {}) });   // sign-in never settles
        await flush();

        t.mock.timers.tick(2000);      // the bounded auth wait elapses
        await flush();

        assert.equal(fetched, true,
            'past the bounded auth wait the read must be attempted — otherwise the viewer spins forever');
        assert.equal(bodyText(), 'No Weekly Retail Circular has been uploaded yet — a new one usually arrives on a Friday.');
    });

    test('a LATE SUCCESS after the viewer is closed writes nothing and steals no focus', async () => {
        // Dismissal is as much a "no longer wanted" signal as a newer tap, and it was not treated as
        // one: the late resolve appended an Open button into the hidden dialog and called .focus() on
        // it. Invisible to a mouse user; for a keyboard or screen-reader user it drags focus out of
        // whatever the lightbox restored it to, into content that is not on screen.
        let resolveIt;
        _circularImpl = () => new Promise(res => { resolveIt = res; });
        let focused = 0;
        const origCreate = global.document.createElement;
        global.document.createElement = (...a) => {
            const el = origCreate(...a);
            el.focus = () => { focused++; };
            return el;
        };

        global.window.location.hash = '#circular';
        initDocViewer({ authReady: Promise.resolve() });
        await flush();

        _lbClose();                                   // the member closes it while still loading
        resolveIt({ storageUrl: OPENABLE('late'), fileType: 'pdf' });
        await flush();

        assert.equal(focused, 0, 'nothing inside a dismissed dialog may take focus');
        assert.doesNotMatch(bodyText(), /Open /, 'and no button may be appended into it');
    });

    test('a LATE FAILURE after the viewer is closed writes nothing and steals no focus', async () => {
        let rejectIt;
        _circularImpl = () => new Promise((_r, rej) => { rejectIt = rej; });
        let focused = 0;
        const origCreate = global.document.createElement;
        global.document.createElement = (...a) => {
            const el = origCreate(...a);
            el.focus = () => { focused++; };
            return el;
        };

        global.window.location.hash = '#circular';
        initDocViewer({ authReady: Promise.resolve() });
        await flush();

        _lbClose();
        rejectIt(new Error('offline'));
        await flush();

        assert.equal(focused, 0, 'the retry button must not be focused inside a closed viewer');
        assert.doesNotMatch(bodyText(), /Try again/, 'nor rendered into it');
    });

    test('a fetch that NEVER settles still reaches the failure state at the 8s deadline', async (t) => {
        // The other deadline. The test above covers auth never settling (the 2s bound); this covers
        // the read itself hanging — a stalled Firestore request that neither resolves nor rejects.
        // Without the total deadline the viewer sits on "Loading…" exactly as it did before v19.08,
        // just for a different reason, so the two bounds need separate cover.
        t.mock.timers.enable({ apis: ['setTimeout'] });
        _circularImpl = () => new Promise(() => {});   // never settles

        global.window.location.hash = '#circular';
        initDocViewer({ authReady: Promise.resolve() });
        await flush();

        t.mock.timers.tick(2000);      // past the auth bound — the read is attempted and hangs
        await flush();
        assert.doesNotMatch(bodyText(), /Try again/, 'still legitimately loading before the deadline');

        t.mock.timers.tick(6000);      // 8s total
        await flush();

        assert.match(bodyText(), /Try again/,
            'a hung read must land in the recoverable failure state, not spin forever');
    });

    test('the retry button issues a REAL second request', async (t) => {
        // The test below asserts the control exists. That is not the same as it working: an inert
        // button with the right label passes it, and a retry that does nothing is worse than no
        // retry at all — it looks like the app tried and failed twice.
        t.mock.timers.enable({ apis: ['setTimeout'] });
        let calls = 0;
        _circularImpl = () => { calls++; return Promise.reject(new Error('offline')); };

        global.window.location.hash = '#circular';
        initDocViewer({ authReady: Promise.resolve() });
        await flush();
        assert.equal(calls, 1, 'precondition: the first attempt ran and failed');

        const btn = _els.docViewerBody._children.find(c => /Try again/.test(c.textContent));
        assert.ok(btn, 'the retry control is present');
        btn._fire('click');
        await flush();
        t.mock.timers.tick(2000);
        await flush();

        assert.equal(calls, 2, 'pressing it must actually re-read the document');
    });

    test('pressing Try again moves focus to the panel BEFORE the button goes (lightbox review R1-6)', async (t) => {
        // The retry's "Loading…" removes the button that has focus, and focus on a removed node falls to the
        // page: a screen-reader user sat on <body> for the whole wait. The panel takes it first.
        t.mock.timers.enable({ apis: ['setTimeout'] });
        _circularImpl = () => Promise.reject(new Error('offline'));
        global.window.location.hash = '#circular';
        initDocViewer({ authReady: Promise.resolve() });
        await flush();
        const btn = _els.docViewerBody._children.find(c => /Try again/.test(c.textContent));
        /** @type {string[]} */ const order = [];
        _els.docViewerContent.focus = () => { order.push(btn._parent ? 'panel focused, button still there' : 'panel focused after the button went'); };
        btn._fire('click');
        assert.deepEqual(order, ['panel focused, button still there'], 'focus fell to the page as the button was removed');
    });

    test('two quick taps: the first document\'s late answer changes nothing under the second\'s title', async () => {
        // The Circular's read is slow; the reader taps the Newsletter, which answers. Whatever the Circular then
        // says — none, or a file — the Newsletter's own Open button is the one on screen.
        for (const late of [null, { storageUrl: OPENABLE('c'), fileType: 'pdf' }]) {
            setupDOM();
            /** @type {(v: any) => void} */ let land = () => {};
            _circularImpl = () => new Promise(r => { land = r; });
            _newsletterImpl = () => Promise.resolve({ storageUrl: OPENABLE('n'), fileType: 'pdf' });
            global.window.location.hash = '#circular';
            initDocViewer({ authReady: Promise.resolve() });
            await flush();
            global.window.location.hash = '#newsletter';
            _winListeners.hashchange.forEach(fn => fn());
            await flush(20);
            assert.match(_els.docViewerTitle.textContent, /Marylebone Newsletter/);
            assert.match(bodyText(), /^📄 Open Marylebone Newsletter$/, 'premise: the Newsletter answered');
            land(late);
            await flush(20);
            assert.equal(bodyText(), '📄 Open Marylebone Newsletter', 'the superseded Circular wrote under the Newsletter\'s title');
        }
    });

    test('the failure state offers a retry CONTROL, not just text', async (t) => {
        t.mock.timers.enable({ apis: ['setTimeout'] });
        _circularImpl = () => Promise.reject(new Error('offline'));

        global.window.location.hash = '#circular';
        initDocViewer({ authReady: Promise.resolve() });
        await flush();

        const rendered = bodyText();
        assert.match(rendered, /Try again/,
            `the failure state must carry a control a user (and a screen reader) can act on — got: ${rendered}`);
    });
});

// ── THE WIRING, NOT THE RULE ──────────────────────────────────────────────────────────
//
// `storage-utils.test.mjs` proves resolveDocumentOpenUrl chooses correctly. That is not the same
// as this viewer opening what it chose — the coordinator could fetch nothing, pass the wrong
// argument, or discard the result, and every one of those leaves that file green. This block drives
// the real module and asserts what a member's browser is actually handed.
describe('doc viewer — which URL the member actually opens', () => {

    const SIGNED = 'https://storage.googleapis.com/myb-roster.appspot.com/circulars/x.pdf?X-Goog-Expires=900';
    const STORED = 'https://firebasestorage.googleapis.com/v0/b/myb-roster.appspot.com/o/circulars%2Fx.pdf?token=perm';
    const PATH = 'circulars/2026-09-25-a.pdf';
    /** What getDocumentUrl answers for the circular the viewer holds: live, and naming that file. */
    const liveFor = (/** @type {string} */ storagePath) =>
        ({ url: SIGNED, expiresAt: Date.now() + 10 * 60_000, fileType: 'pdf', storagePath });

    /** Open the circular, press its button, and report the url window.open received. */
    async function openedUrl() {
        let got = null;
        const realOpen = global.window.open;
        global.window.open = (u) => { got = u; return null; };
        try {
            global.window.location.hash = '#circular';
            initDocViewer({ authReady: Promise.resolve() });
            await flush();
            const btn = _els.docViewerBody._children.find(c => /Open/.test(c.textContent));
            assert.ok(btn, 'no open control was rendered');
            btn._fire('click');
            await flush();
        } finally { global.window.open = realOpen; }
        return got;
    }

    test('with a signed url available, THAT is what opens — not the permanent one', async () => {
        _circularImpl = () => Promise.resolve({ storageUrl: STORED, fileType: 'pdf', storagePath: PATH });
        _signedImpl   = () => Promise.resolve(liveFor(PATH));
        assert.equal(await openedUrl(), SIGNED,
            'the viewer fetched a short-lived url and then opened the permanent one anyway — which '
            + 'is the whole change, silently undone');
    });

    test('with no signed url, the stored one still opens — a member is never stranded', async () => {
        // The state the app ships in: the IAM grant is not in place, so every call 503s and
        // fetchSignedDocumentUrl returns null. This must be indistinguishable from before v24.19.
        _circularImpl = () => Promise.resolve({ storageUrl: STORED, fileType: 'pdf' });
        _signedImpl   = () => Promise.resolve(null);
        assert.equal(await openedUrl(), STORED);
    });

    test('the open is counted against the SIGNED-IN member, never the selected one', async () => {
        // Nobody signed in (as on the station PC under the retired staff PIN): counted, whatever row is selected — an
        // admin's included, which is exactly the case that used to drop every staff open there.
        _circularImpl = () => Promise.resolve({ storageUrl: STORED, fileType: 'pdf' });
        _opens.length = 0; _session = null;
        await openedUrl();
        assert.deepEqual(_opens, [['circular', null]]);
        // The admin signed in: the reporter is handed the admin's name, and leaves the open out.
        _opens.length = 0; _session = { name: 'G. Miller' };
        await openedUrl();
        assert.deepEqual(_opens, [['circular', 'G. Miller']]);
        _session = null;
    });

    test('the fetch is asked for the right KIND', async () => {
        let asked = null;
        _circularImpl = () => Promise.resolve({ storageUrl: STORED, fileType: 'pdf' });
        _signedImpl   = (k) => { asked = k; return Promise.resolve(SIGNED); };
        await openedUrl();
        assert.equal(asked, 'circular',
            'the endpoint signs the LATEST document of the kind it is given, so a wrong kind here '
            + 'hands the member a url for somebody else\'s document');
    });

    test('a signed url that LAPSED before the tap is passed over for the stored one', async () => {
        // Minted when the viewer opened; the member locked the phone and came back. The click must
        // decide at the TAP, or it hands over a link that no longer works.
        _circularImpl = () => Promise.resolve({ storageUrl: STORED, fileType: 'pdf' });
        _signedImpl   = () => Promise.resolve({ url: SIGNED, expiresAt: Date.now() - 60_000, fileType: 'pdf' });
        assert.equal(await openedUrl(), STORED, 'a lapsed short-lived url was opened');
    });

    test('a signed answer that names no file is passed over — the server has named it since v24.33', async () => {
        _circularImpl = () => Promise.resolve({ storageUrl: STORED, fileType: 'pdf', storagePath: PATH });
        _signedImpl   = () => Promise.resolve({ ...liveFor(PATH), storagePath: null });
        assert.equal(await openedUrl(), STORED);
    });

    test('a signed url for a DIFFERENT upload is passed over — the viewer passes its own path', async () => {
        // The entry point, not the helper: deleting `storagePath: doc.storagePath` from the viewer's
        // call leaves every storage-utils test green, so the wiring is pinned here.
        _circularImpl = () => Promise.resolve({ storageUrl: STORED, fileType: 'pdf', storagePath: 'circulars/2026-09-25-a.pdf' });
        _signedImpl   = () => Promise.resolve({ url: SIGNED, expiresAt: Date.now() + 10 * 60_000, fileType: 'pdf',
            storagePath: 'circulars/2026-09-26-b.pdf' });
        assert.equal(await openedUrl(), STORED, 'the url for a newer upload was opened from this document\'s viewer');
    });

    test('and the same upload opens as the signed url', async () => {
        _circularImpl = () => Promise.resolve({ storageUrl: STORED, fileType: 'pdf', storagePath: 'circulars/2026-09-25-a.pdf' });
        _signedImpl   = () => Promise.resolve({ url: SIGNED, expiresAt: Date.now() + 10 * 60_000, fileType: 'pdf',
            storagePath: 'circulars/2026-09-25-a.pdf' });
        assert.equal(await openedUrl(), SIGNED);
    });

    test('the file opens with noopener: the tab it opens cannot reach back into this page', async () => {
        _circularImpl = () => Promise.resolve({ storageUrl: STORED, fileType: 'pdf' });
        let args = null;
        global.window.open = (...a) => { args = a; return null; };
        global.window.location.hash = '#circular';
        initDocViewer({ authReady: Promise.resolve() });
        await flush();
        _els.docViewerBody._children.find(c => /Open/.test(c.textContent))._fire('click');
        assert.deepEqual(args?.slice(1), ['_blank', 'noopener'], 'the opened document could script this page through window.opener');
    });

    test('the url is minted BEFORE the click, so the gesture is not spent', async () => {
        // The constraint that shaped this design. `window.open` without a user gesture is
        // pop-up-blocked and drops the PWA out of standalone, so the fetch must have finished by
        // the time the button exists — not be started by pressing it.
        let fetched = 0;
        _circularImpl = () => Promise.resolve({ storageUrl: STORED, fileType: 'pdf' });
        _signedImpl   = () => { fetched++; return Promise.resolve(SIGNED); };

        global.window.location.hash = '#circular';
        initDocViewer({ authReady: Promise.resolve() });
        await flush();
        assert.equal(fetched, 1,
            'nothing was minted while the viewer loaded, so the click handler must be doing it — '
            + 'which spends the user gesture and gets the open pop-up-blocked');
    });
});

// ── THE WHOLE-APP REVIEW'S FINDINGS ───────────────────────────────────────────────────
const HELD = 'myb_held_doc_tap';
/** The document gate, as calendar-doc-access.js presents it, with a lever to move it. */
function gateOf(open) {
    let isOpen = open; const subs = [];
    return { has: () => isOpen, onChange: fn => { subs.push(fn); return () => {}; }, set(v) { isOpen = v; subs.forEach(fn => fn(v)); } };
}

describe('cal-docs-1 · a tap the lock is holding survives the sign-in\'s reload', () => {
    test('written down as the page unloads; the reloaded page reads it once, and the grant finishes it', async () => {
        global.window.location.hash = '#circular';
        initDocViewer({ authReady: Promise.resolve(), docAccess: gateOf(false) });
        await flush();
        assert.match(bodyText(), /Sign in to read the /);
        _winListeners.pagehide.forEach(fn => fn());              // the sign-in reloads the page
        assert.match(_tabStore.get(HELD) ?? '', /^\d+\|circular$/, 'the held tap was not written down');

        const kept = new Map(_tabStore);                          // the reloaded page: nothing else survives
        setupDOM(); _tabStore = kept; _lbOpens = 0;
        let fetched = 0;
        _circularImpl = () => { fetched++; return Promise.resolve(null); };
        const gate = gateOf(false);
        let decide = () => {};
        initDocViewer({ authReady: Promise.resolve(), docAccess: gate, accessDecided: new Promise(r => { decide = r; }) });
        await flush();
        assert.equal(_tabStore.has(HELD), false, 'a record is good for one load');
        assert.equal(fetched, 0, 'still undecided: no read, cached or live');
        assert.equal(_lbOpens, 0, 'held, not shown, while the decision is out');
        gate.set(true); decide();                                 // the sign-in's grant, then the decision — the Calendar's order
        await flush();
        assert.equal(fetched, 1, 'the member signed in and the document they tapped for never came');
        assert.match(bodyText(), /No Weekly Retail Circular has been uploaded yet/);
    });

    // FOR THE SIGN-IN'S RELOAD ALONE. The record is written on every unload while the
    // lock holds a tap, so a manual reload — or leaving and coming back inside the minute — carried it too, and met the
    // reader with a "Sign in" message for a tap made on an earlier load. Still locked when decided, it is dropped quietly.
    test('a carried tap the next load decides LOCKED opens nothing, says nothing, and a later sign-in opens nothing', async () => {
        _tabStore.set(HELD, `${Date.now()}|circular`);
        let fetched = 0;
        _circularImpl = () => { fetched++; return Promise.resolve(null); };
        const gate = gateOf(false);
        let decide = () => {};
        initDocViewer({ authReady: Promise.resolve(), docAccess: gate, accessDecided: new Promise(r => { decide = r; }) });
        await flush();
        decide();                                                 // a manual reload: still locked
        await flush();
        assert.equal(_lbOpens, 0, 'the viewer opened on a tap from an earlier load');
        assert.doesNotMatch(bodyText(), /Sign in to read/);
        _winListeners.pagehide.forEach(fn => fn());
        assert.equal(_tabStore.has(HELD), false, 'the dropped tap was written down again');
        gate.set(true);                                           // a sign-in much later
        await flush();
        assert.equal(fetched, 0, 'a tap given up was finished by a sign-in nobody made for it');
    });

    test('a carried tap outlives a slow answer: the grant at 10 s still finishes it', async (t) => {
        t.mock.timers.enable({ apis: ['setTimeout'] });
        _tabStore.set(HELD, `${Date.now()}|circular`);           // the sign-in's reload carried it here
        let fetched = 0;
        _circularImpl = () => { fetched++; return Promise.resolve(null); };
        const gate = gateOf(false);
        let decide = () => {};
        initDocViewer({ authReady: Promise.resolve(), docAccess: gate, accessDecided: new Promise(r => { decide = r; }) });
        await flush();
        t.mock.timers.tick(10_000);                               // the old 8 s bound dropped it here
        await flush();
        gate.set(true); decide();
        await flush();
        assert.equal(fetched, 1, 'a slow answer dropped the tap the sign-in carried');
    });

    test('a FRESH tap on the same document before the decision is answered as a tap of its own', async () => {
        _tabStore.set(HELD, `${Date.now()}|circular`);
        const gate = gateOf(false);
        let decide = () => {};
        initDocViewer({ authReady: Promise.resolve(), docAccess: gate, accessDecided: new Promise(r => { decide = r; }) });
        await flush();
        global.window.location.hash = '#circular';
        _winListeners.hashchange.forEach(fn => fn());             // tapped again on this load, before the decision
        await flush();
        decide();
        await flush();
        assert.match(bodyText(), /Sign in to read the Weekly Retail Circular/, 'a tap made on this load was dropped with the carried one');
    });

    // A record's age and shape are `takeCarriedTap`'s (doc-viewer-common.js), tested at the foot of this file for both viewers.
    test('an open Calendar writes nothing; a bfcache restore drops one', async () => {
        global.window.location.hash = '#circular';
        initDocViewer({ authReady: Promise.resolve(), docAccess: gateOf(true) });
        await flush();
        _winListeners.pagehide.forEach(fn => fn());
        assert.equal(_tabStore.has(HELD), false, 'a tap answered on an open Calendar was carried');

        setupDOM();
        global.window.location.hash = '#newsletter';
        initDocViewer({ authReady: Promise.resolve(), docAccess: gateOf(false) });
        await flush();
        _winListeners.pagehide.forEach(fn => fn());
        assert.ok(_tabStore.has(HELD), 'guard: the locked tap was written down');
        _winListeners.pageshow.forEach(fn => fn({ persisted: true }));
        assert.equal(_tabStore.has(HELD), false, 'back from the back/forward cache the page\'s memory is current');
    });
});

describe('cal-docs-8 · a tap leaves no dead history entry, and is not a Back press', () => {
    test('a tap on an open page takes its own entry back off; a cold deep link\'s is rewritten in place', async () => {
        initDocViewer({ authReady: Promise.resolve() });
        await flush();
        assert.deepEqual(_historyCalls, [], 'nothing to consume on a page opened with no hash');
        global.window.location.hash = '#newsletter';
        _winListeners.hashchange.forEach(fn => fn());
        assert.deepEqual(_historyCalls, ['back', 'suppress'], 'the tap\'s entry was rewritten into a dead copy of the page');

        setupDOM(); _historyCalls = [];
        global.window.location.hash = '#circular';
        initDocViewer({ authReady: Promise.resolve() });
        assert.deepEqual(_historyCalls, ['replace'], 'stepping back from a cold open would leave the app');
    });

    test('the tap\'s own popstate is claimed, so it closes nothing — and only the two document hashes', () => {
        initDocViewer({ authReady: Promise.resolve() });
        assert.equal(_interceptors.length, 1);
        for (const [hash, claimed] of [['#circular', true], ['#newsletter', true], ['', false], ['#huddle', false], ['#staff-pin', false]]) {
            global.window.location.hash = hash;
            assert.equal(_interceptors[0](), claimed, `popstate at "${hash}"`);
        }
    });
});

describe('cal-docs-6 · opened over the Huddle viewer, it is drawn over it', () => {
    test('raised above the Huddle viewer\'s band for that open, and back in its own once closed', async () => {
        _els.huddleViewer = { classList: { contains: c => c === 'visible' } };
        global.window.location.hash = '#circular';
        initDocViewer({ authReady: Promise.resolve() });
        await flush();
        assert.equal(_els.docViewer.style.zIndex, 'calc(var(--z-notice) + 1)',
            'opened under the Huddle viewer while on top of the overlay stack — the tap seems to do nothing');
        _lbClose();
        assert.equal(_els.docViewer.style.zIndex, '');
    });

    test('with no Huddle viewer up it stays in the lightbox band', async () => {
        _els.huddleViewer = { classList: { contains: () => false } };
        global.window.location.hash = '#circular';
        initDocViewer({ authReady: Promise.resolve() });
        await flush();
        assert.ok(!_els.docViewer.style.zIndex, 'raised over nothing');
    });
});

describe('cal-docs-16 · the dialog is named for its document, and its outcome is spoken', () => {
    test('the title names it, the emoji hidden from that name; every message is in the ONE status line', async () => {
        global.window.location.hash = '#newsletter';
        const gate = gateOf(false);
        initDocViewer({ authReady: Promise.resolve(), docAccess: gate });
        await flush();
        const [glyph, words] = _els.docViewerTitle._children;
        assert.equal(glyph._attrs['aria-hidden'], 'true', 'the emoji would be read out as part of the dialog\'s name');
        assert.equal(words, 'Marylebone Newsletter');
        assert.match(_els.docViewerStatus.textContent, /Sign in to read the Marylebone Newsletter/);
        const [line, signIn, ...rest] = _els.docViewerBody._children;
        assert.equal(line, _els.docViewerStatus, 'a message outside the status line is not spoken');
        assert.equal(signIn.textContent, 'Sign in', 'and the way there is a button under it');
        assert.equal(rest.length, 0);
        gate.set(true);
        await flush();
        assert.equal(_els.docViewerStatus.textContent, 'No Marylebone Newsletter has been uploaded yet.');
    });

    test('a document ready to open clears the line: its button takes focus and speaks for itself', async () => {
        _circularImpl = () => Promise.resolve({ fileType: 'pdf',
            storageUrl: 'https://firebasestorage.googleapis.com/v0/b/myb-roster.appspot.com/o/circulars%2Fx.pdf?token=perm' });
        global.window.location.hash = '#circular';
        initDocViewer({ authReady: Promise.resolve() });
        await flush();
        assert.equal(_els.docViewerStatus.textContent, '', '"Loading…" was left standing beside the Open button');
        assert.match(_els.docViewerBody._children.map(c => c.textContent).join(''), /Open Weekly Retail Circular/);
    });

    test('in the markup: named by the title, not "Document"; the status line is a live region', async () => {
        const { readFileSync } = await import('node:fs');
        const html = readFileSync(new URL('./index.html', REPO_ROOT_URL), 'utf8');
        const dialog = html.match(/<div id="docViewer"[^>]*>/)?.[0] ?? '';
        assert.match(dialog, /aria-labelledby="docViewerTitle"/);
        assert.doesNotMatch(dialog, /aria-label="/, 'an aria-label would name it "Document" again, whichever was open');
        assert.match(html, /<div id="docViewerBody"[^>]*><p id="docViewerStatus"[^>]*role="status"/,
            'the status line is the body\'s first child, so its words sit where the messages always were');
    });
});

// ── THE ☰ MENU LEARNS OF A NEWSLETTER THE VIEWER READ ─────────────────────────────
// The menu's Newsletter row follows the latest issue's date, which the Calendar asks once a load — and asks
// nothing before access, so a page a Newsletter notification opened on a lock card left the row hidden
// after the unlock had opened the very issue it was hiding.
describe('a Newsletter read here is kept for the ☰ menu', () => {
    test('the issue read is recorded; the server\'s "none" is recorded as none', async () => {
        _newsletterImpl = () => Promise.resolve({ date: '2026-11-20', storageUrl: 'https://x/n.pdf', fileType: 'pdf' });
        global.window.location.hash = '#newsletter';
        initDocViewer({ authReady: Promise.resolve() });
        await flush();
        assert.deepEqual(_recorded, ['2026-11-20'], 'the issue on screen stayed out of the menu until the next load');
        _newsletterImpl = () => Promise.resolve(null);
        global.window.location.hash = '#newsletter';
        _winListeners.hashchange.forEach(fn => fn());
        await flush();
        assert.deepEqual(_recorded, ['2026-11-20', null]);
    });

    test('a failed read changes nothing, and a Circular is not a Newsletter', async () => {
        _newsletterImpl = () => Promise.reject(Object.assign(new Error('offline'), { code: 'documents/cache-only-empty' }));
        _circularImpl = () => Promise.resolve({ date: '2026-11-20', storageUrl: 'https://x/c.pdf', fileType: 'pdf' });
        global.window.location.hash = '#newsletter';
        initDocViewer({ authReady: Promise.resolve() });
        await flush();
        global.window.location.hash = '#circular';
        _winListeners.hashchange.forEach(fn => fn());
        await flush();
        assert.deepEqual(_recorded, [], 'a read that could not answer said something about the newsletter');
    });

    // …AND SO IS A CIRCULAR'S DATE: the ☰ menu's Circular row kept the date of the issue before the one on screen.
    test('a Circular read here is kept for the ☰ menu\'s date, and a failed read changes nothing', async () => {
        _circularDates.length = 0;
        _circularImpl = () => Promise.resolve({ date: '2026-11-27', storageUrl: 'https://x/c.pdf', fileType: 'pdf' });
        global.window.location.hash = '#circular';
        initDocViewer({ authReady: Promise.resolve() });
        await flush();
        assert.deepEqual(_circularDates, ['2026-11-27'], 'the Circular on screen left the menu on an older date');
        _circularImpl = () => Promise.reject(Object.assign(new Error('offline'), { code: 'documents/cache-only-empty' }));
        global.window.location.hash = '#circular';
        _winListeners.hashchange.forEach(fn => fn());
        await flush();
        assert.deepEqual(_circularDates, ['2026-11-27'], 'a read that could not answer changed the date');
    });
});

// ── D-L1 (v26.60 review): A COPY THIS DEVICE COULD NOT CHECK IS LABELLED ─────────────────────────────
// Offline, the read answers from this device's cache, and an older issue came back as the latest with
// nothing to say so. documents-client.js marks such an answer `fromCache`; the viewer says so in the
// Huddle viewer's words, and still offers the file.
describe('a Circular or Newsletter answered by this device\'s cache alone is labelled a saved copy', () => {
    const SAVED = /Saved copy — couldn’t check for changes/;
    const row = { storageUrl: 'https://firebasestorage.googleapis.com/v0/b/myb-roster.appspot.com/o/circulars%2Fx.pdf?token=perm', date: '2026-11-13', fileType: 'pdf' };

    for (const [hash, label] of [['#circular', 'Weekly Retail Circular'], ['#newsletter', 'Marylebone Newsletter']]) {
        test(`${hash}: the saved copy is named, and still opens`, async () => {
            _circularImpl = _newsletterImpl = () => Promise.resolve({ ...row, fromCache: true });
            global.window.location.hash = hash;
            initDocViewer({ authReady: Promise.resolve() });
            await flush(20);
            assert.match(bodyText(), SAVED, 'an issue this device could not check was shown as the latest');
            assert.match(bodyText(), new RegExp(`Open ${label}`), 'the saved copy can still be opened');
        });
    }

    test('the server\'s answer carries no label — and a later open of one clears an earlier one', async () => {
        _circularImpl = () => Promise.resolve({ ...row, fromCache: true });
        global.window.location.hash = '#circular';
        initDocViewer({ authReady: Promise.resolve() });
        await flush(20);
        assert.match(bodyText(), SAVED, 'premise');
        _circularImpl = () => Promise.resolve({ ...row, fromCache: false });
        global.window.location.hash = '#circular';
        (_winListeners.hashchange ?? []).forEach(fn => fn());
        await flush(20);
        assert.doesNotMatch(bodyText(), SAVED, 'a document the server has just answered with was labelled a saved copy');
        assert.match(bodyText(), /Open Weekly Retail Circular/);
    });
});

// ── THE CALENDAR AUDIT'S TEST GAPS ───────────────────────────────────────────────────────
// Each guard below survived its mutation in every suite; each test is the order of events it is there for.
describe('the guards no test held (calendar audit T3–T5)', () => {
    test('T3 · a close during the SHORT-LIVED URL\'s wait adds no Open button to the closed dialog, and moves no focus', async () => {
        _circularImpl = () => Promise.resolve({ storageUrl: 'https://firebasestorage.googleapis.com/v0/b/x/o/c.pdf', fileType: 'pdf', storagePath: 'circulars/c.pdf' });
        /** @type {(v: any) => void} */ let mint = () => {};
        let focused = 0;
        const origCreate = global.document.createElement;
        global.document.createElement = (...a) => { const el = origCreate(...a); el.focus = () => { focused++; }; return el; };
        global.window.location.hash = '#circular';
        let minting = false;
        _signedImpl = () => { minting = true; return new Promise(r => { mint = r; }); };
        initDocViewer({ authReady: Promise.resolve() });
        await flush(40);                              // the read has answered; only the url is still out
        assert.ok(minting, 'premise: the url is being minted');
        assert.match(bodyText(), /Loading/, 'premise: the document has been read; the url is still being minted');
        _lbClose();                                   // the member closes it while the url is out
        mint(null);
        await flush();
        assert.doesNotMatch(bodyText(), /Open /, 'an Open button was added to a dialog the member had closed');
        assert.equal(bodyText(), 'Loading…', 'the closed dialog was written into after its close');
        assert.equal(focused, 0, 'and focus was dragged into it');
    });

    test('T4 · the decision writes nothing into a viewer the LOCK took down and the reader then closed', async (t) => {
        t.mock.timers.enable({ apis: ['setTimeout'] });   // the hanging read's 8 s deadline, off the real clock
        const gate = gateOf(true);
        let decide = () => {};
        _circularImpl = () => new Promise(() => {});  // still loading when the lock lands
        global.window.location.hash = '#circular';
        initDocViewer({ authReady: Promise.resolve(), docAccess: gate, accessDecided: new Promise(r => { decide = r; }) });
        await flush();
        gate.set(false);                              // re-locked while it loaded
        assert.match(bodyText(), /Sign in to read the Weekly Retail Circular/, 'premise: the lock says what unlocks it');
        _lbClose();                                   // closed, to reach the sign-in form
        _els.docViewerStatus.textContent = '';
        decide(); await flush();
        assert.equal(_els.docViewerStatus.textContent, '', 'the decision wrote into a viewer that was not waiting on it');
    });

    test('T5 · an open made WITH access drops a tap the lock was holding: it is not carried by the next unload', async () => {
        let open = false;
        const subs = [];
        initDocViewer({ authReady: Promise.resolve(), accessDecided: Promise.resolve(),
            docAccess: { has: () => open, onChange: fn => { subs.push(fn); return () => {}; } } });
        await flush();
        global.window.location.hash = '#circular';
        _winListeners.hashchange.forEach(fn => fn());  // a locked tap: held for the sign-in
        await flush();
        _lbClose();
        open = true;                                   // access arrives by a road that tells no one (the gate is read, not heard)
        global.window.location.hash = '#newsletter';
        _winListeners.hashchange.forEach(fn => fn());  // an open made with access
        await flush();
        _winListeners.pagehide.forEach(fn => fn());
        assert.equal(_tabStore.has(HELD), false, 'the old locked tap survived an open made with access, and was carried by the unload');
    });
});

// ── ONE COPY OF WHAT THE TWO VIEWERS SHARE ─────────────────────────────
// The saved-copy pill and its words, the held-tap carry and the hash consumer were written twice, once per viewer.
describe('the two document viewers share one doc-viewer-common.js', () => {
    test('neither viewer keeps its own copy of the saved-copy words, the carry or the history step', async () => {
        const { readFileSync } = await import('node:fs');
        for (const f of ['calendar-doc-viewer.js', 'calendar-huddle-viewer.js']) {
            const src = readFileSync(new URL(`./${f}`, REPO_ROOT_URL), 'utf8');
            assert.match(src, /from '\.\/doc-viewer-common\.js'/, `${f} does not use the shared module`);
            assert.doesNotMatch(src, /couldn’t check for changes/, `${f} spells the saved-copy words itself`);
            assert.doesNotMatch(src, /sessionStorage|history\.back\(\)/, `${f} carries a tap or steps the history itself`);
        }
    });

    test('a carried record is read once, and only a well-formed, recent one is taken', async () => {
        const { takeCarriedTap } = await import('../doc-viewer-common.js');
        _tabStore.set('k', `${Date.now()}|circular`);
        assert.equal(takeCarriedTap('k'), 'circular');
        assert.equal(takeCarriedTap('k'), null, 'a record is good for one load');
        for (const bad of ['circular', `|circular`, `${Date.now() + 5_000}|circular`, `${Date.now() - 61_000}|circular`, 'x|circular']) {
            _tabStore.set('k', bad);
            assert.equal(takeCarriedTap('k'), null, `${bad} was taken`);
            assert.equal(_tabStore.has('k'), false, 'and is removed whatever it says');
        }
    });
});

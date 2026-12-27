// @lane hygiene
/**
 * The overlay layer's Android-Back history STACK (overlay-history.js, through overlay.js's re-exports).
 * Run with: node scripts/run-tests.mjs test/overlay-history.test.mjs
 *
 * It records the popstate handler and counts pushState/back BEFORE importing overlay.js, and imports a FRESH module per test,
 * so the module-level stack never leaks between tests. `history.back()` counts, then fires the handler: the ECHO a browser
 * sends after a programmatic back. `pressBack()` fires it WITHOUT one: a hardware Back, whose entry the browser has already
 * popped, so our code must not pop again.
 */

import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

let popstateHandler = /** @type {null | (() => void)} */ (null);
let pushCount = 0;
let backCount = 0;

global.window = /** @type {any} */ ({
    addEventListener: (/** @type {string} */ type, /** @type {any} */ fn) => {
        if (type === 'popstate') popstateHandler = fn;
    },
    removeEventListener: () => {},
    matchMedia: () => ({ matches: false }),
});
global.history = /** @type {any} */ ({
    pushState: () => { pushCount++; },
    back:      () => { backCount++; popstateHandler?.(); },
});
global.document = /** @type {any} */ ({
    body: {
        // Set-backed so `openNoticeIfClear` can ask whether an overlay is already up.
        classList: (() => { const set = new Set(); return {
            add: (/** @type {string} */ c) => set.add(c),
            remove: (/** @type {string} */ c) => set.delete(c),
            contains: (/** @type {string} */ c) => set.has(c),
        }; })(),
        style: { setProperty() {}, removeProperty() {} },
    },
    addEventListener: () => {}, removeEventListener: () => {},
});

/** Fire a hardware/Android Back press: the browser already popped the entry. */
function pressBack() { popstateHandler?.(); }

// A FRESH overlay.js IS NOT ENOUGH: a cache-busted one re-links the SAME overlay-history.js, whose listener registered once,
// on the first test. So a module loaded under a `?history-test=N` query hands the same query to every relative import it
// makes, and each test gets the whole overlay layer fresh.
registerHooks({
    resolve(specifier, context, nextResolve) {
        const resolved = nextResolve(specifier, context);
        const query = context.parentURL ? new URL(context.parentURL).search : '';
        return query.startsWith('?history-test=') && specifier.startsWith('./')
            ? { ...resolved, url: resolved.url + query }
            : resolved;
    },
});

let _seq = 0;
/** Load a fresh overlay.js instance — and, through the hook above, a fresh overlay-history.js under it
 *  (fresh module-level stack + popstate registration). */
async function freshOverlay() {
    pushCount = 0; backCount = 0; popstateHandler = null;
    document.body.classList.remove('overlay-arriving');   // an earlier test's notice, still within its half second
    return import('../overlay.js?history-test=' + (_seq++));
}

// AN ENTRY NOTHING ANSWERS IS NEVER STOOD ON (menu audit, 27 Dec 2026). A reload with the menu or a lightbox open comes back
// closed, standing on the entry that had pushed; a notification tapped with one open leaves its entry beneath the tap's; and
// Forward leads to a closed thing's. Each was a Back that did nothing.
// It steps off only once LOADED, for a browser answers `history.back()` no sooner; what opens before then takes the entry
// over. Stepping at once let a notice push over the step on its way, and closing the notice left the app (v31.31's CI).
// The history here is a real one: a list and a place in it, whose moves land LATER, as a browser's do.
describe('an entry nothing answers is never stood on', () => {
    const w = /** @type {any} */ (globalThis), h = /** @type {any} */ (history);
    const was = { add: w.window.addEventListener, push: h.pushState, back: h.back };
    const BOX = { mybOverlay: true }, MENU = { mybNavPanel: 1234.5 };
    /** @type {(() => void)|null} */ let load = null;
    /** @type {any[]} */ let entries = [];
    let at = 0, backs = 0;
    const here = () => { h.state = entries[at]; };
    /** The browser moves, and says so once it has. @param {number} n @param {number} [ms] */
    const go = (n, ms = 1) => { setTimeout(() => { if (entries[at + n] === undefined) return; at += n; here(); popstateHandler?.(); }, ms); };
    /** The page comes up on the last of these entries. @param {any[]} states */
    const startsOn = (states) => { entries = [...states]; at = states.length - 1; here(); };
    /** A notification tapped: its `#link` is an entry of its own, and fires a popstate. */
    const tap = () => { entries.splice(at + 1); entries.push(null); at += 1; here(); popstateHandler?.(); };
    /** Turns, not one long wait: each lets a step take its own, so a machine that stalls cannot end the wait between two of them. */
    const settled = async () => { for (let turn = 0; turn < 12; turn++) await new Promise(r => setTimeout(r, 2)); };
    const loaded = () => { w.document.readyState = 'complete'; load?.(); return settled(); };
    beforeEach(() => {
        load = null; backs = 0;
        w.document.readyState = 'loading';
        w.window.addEventListener = (/** @type {string} */ type, /** @type {any} */ fn) => { if (type === 'load') load = fn; else was.add(type, fn); };
        h.pushState = (/** @type {any} */ s) => { entries.splice(at + 1); entries.push(s); at += 1; here(); };
        h.replaceState = (/** @type {any} */ s) => { entries[at] = s; here(); };
        h.back = () => { backs += 1; go(-1); };
    });
    afterEach(() => {
        w.window.addEventListener = was.add; h.pushState = was.push; h.back = was.back; h.state = undefined;
        delete h.replaceState; delete w.document.readyState;
    });

    for (const [left, states, stands] of /** @type {Array<[string, any[], number]>} */ ([
        ['a lightbox', [null, BOX], 0], ['the menu', [null, MENU], 0], ['two things, one over the other', [null, MENU, BOX], 0],
        ['nothing', [null], 0], ['a guide\'s own mark', [null, { mybGuideLanding: true }], 1],
    ])) {
        test(`a reload with ${left} open: once loaded, and never before, the page stands on its own entry`, async () => {
            startsOn(states);
            const { _pushOverlayState } = await freshOverlay();
            await settled();
            assert.equal(at, states.length - 1, 'a step asked for mid-load lands after whatever opens next');
            await loaded();
            assert.deepEqual([at, entries[at]], [stands, states[stands]]);
            const calls = /** @type {string[]} */ ([]);
            _pushOverlayState(() => calls.push('A'));
            assert.equal(at, stands + 1, 'an entry of its own');
            go(-1); await settled();
            assert.deepEqual([calls, at], [['A'], stands], 'the next Back is a Back again');
        });
    }

    test('what opens before the load takes the entry over, and its close leaves neither it nor the one beneath', async () => {
        startsOn([null, BOX, MENU]);
        const { _pushOverlayState, _clearOverlayHistory } = await freshOverlay();
        const close = () => {};
        _pushOverlayState(close);
        assert.deepEqual([at, entries.length], [2, 3], 'an entry was added over the one nobody answers');
        await loaded();
        assert.equal(at, 2, 'the entry is somebody\'s now');
        _clearOverlayHistory(close); await settled();
        assert.equal(at, 0, 'the next Back would do nothing');
    });

    // The first flag for this was set at the start and never put down when Back was pressed mid-load.
    test('Back pressed while the page loads, then two things opened and closed: the page is still there', async () => {
        startsOn([null, null, BOX, MENU]);
        const { _pushOverlayState, _clearOverlayHistory } = await freshOverlay();
        go(-1); await settled();
        assert.equal(at, 2, 'stepped mid-load, onto whatever opens next');
        await loaded();
        assert.equal(at, 1);
        const first = () => {}, second = () => {};
        _pushOverlayState(first); _pushOverlayState(second);
        assert.equal(at, 3, 'the second took the first one\'s entry');
        _clearOverlayHistory(second); await settled();
        _clearOverlayHistory(first); await settled();
        assert.equal(at, 1, 'closing both left the page');
    });

    test('a notification tapped with a lightbox open: it closes, the tap\'s own entry stands, and one Back leaves nothing to press twice', async () => {
        startsOn([null]);
        const { _pushOverlayState } = await freshOverlay();
        await loaded();
        const calls = /** @type {string[]} */ ([]);
        _pushOverlayState(() => calls.push('closed'));
        tap(); await settled();
        assert.deepEqual([calls, at], [['closed'], 2], 'a tapped link stands on its own entry, and is not stepped off');
        go(-1); await settled();
        assert.equal(at, 0, 'Back landed on the closed lightbox\'s entry, and did nothing');
    });

    test('a tap\'s entry taken back off by the page, with a viewer opened as that lands: the viewer takes the dead entry over', async () => {
        startsOn([null]);
        const o = await freshOverlay();
        await loaded();
        let held = false;   // the drawer: it lets go as the tap's pop reaches it
        o.registerPopInterceptor(() => { const mine = held && h.state !== MENU; held = false; return mine; }, () => held);
        o.pushEntry(MENU); held = true;
        tap(); await settled();
        const close = () => {};
        h.back(); o.suppressNextPop(); o.whenHistorySettled(() => o._pushOverlayState(close));   // doc-viewer-common.js
        await settled();
        assert.deepEqual([at, entries[at]], [1, BOX], 'the viewer stood on an entry above the drawer\'s dead one');
        o._clearOverlayHistory(close); await settled();
        assert.equal(at, 0);
    });

    test('two closed in one breath: the first Back lands with the second on its way, and no third is asked for', async () => {
        startsOn([null, null]);
        const { _pushOverlayState, _clearOverlayHistory } = await freshOverlay();
        await loaded();
        const lower = () => {}, upper = () => {};
        _pushOverlayState(lower); _pushOverlayState(upper);
        h.back = () => { backs += 1; go(-1, backs * 10); };
        _clearOverlayHistory(upper); _clearOverlayHistory(lower);
        await settled(); await settled();
        assert.equal(at, 1, 'one Back too many left the page');
    });

    test('Forward onto a closed thing\'s entry comes straight back', async () => {
        startsOn([null]);
        const { _pushOverlayState, _clearOverlayHistory } = await freshOverlay();
        await loaded();
        const close = () => {};
        _pushOverlayState(close); _clearOverlayHistory(close); await settled();
        go(1); await settled();
        assert.equal(at, 0);
    });

    test('an entry the drawer HOLDS is never stepped off as a question over it closes; once it lets go, it is', async () => {
        startsOn([null]);
        const o = await freshOverlay();
        await loaded();
        let held = true;
        o.pushEntry(MENU);
        o.registerPopInterceptor(() => held && h.state !== MENU, () => held);
        const question = () => {};
        o._pushOverlayState(question);
        assert.equal(at, 2, 'the question took the open menu\'s entry');
        o._clearOverlayHistory(question); await settled();
        assert.equal(at, 1, 'the menu is open, and its entry was taken from under it');
        o._pushOverlayState(question); held = false;
        o._clearOverlayHistory(question); await settled();
        assert.equal(at, 0);
    });

    // With reduced motion a question has gone as its Back lands, so "Leave" follows the link in that same moment: the entry
    // is let go of, to be replaced, and a step back there cancelled the page change (Chromium drops a load a Back overtakes).
    test('"Leave" on a question over a lightbox follows the link, and no step back cancels it', async () => {
        startsOn([null]);
        const o = await freshOverlay();
        await loaded();
        const about = () => {}, question = () => {};
        o._pushOverlayState(about); o._pushOverlayState(question);
        /** @type {string[]} */ const left = [];
        const wasLocation = w.location;
        w.location = { href: 'https://example.test/admin.html', origin: 'https://example.test', pathname: '/admin.html', search: '', replace: (/** @type {string} */ to) => left.push(to) };
        try {
            const link = { href: 'https://example.test/', target: '', getAttribute: () => './', hasAttribute: () => false };
            o._clearOverlayHistory(question);
            o.whenHistorySettled(() => o.followLinkOutOf({ close: about }, /** @type {any} */ ({ target: { closest: () => link }, preventDefault() {} })));
            await settled();
            assert.deepEqual([left, at, backs], [['https://example.test/'], 1, 1], 'the page was stepped back as it was leaving');
        } finally { w.location = wasLocation; }
    });
});

describe('overlay history stack — _pushOverlayState / _clearOverlayHistory / popstate', () => {
    test('single overlay: hardware Back invokes its handler, no history.back()', async () => {
        const { _pushOverlayState } = await freshOverlay();
        const calls = [];
        _pushOverlayState(() => calls.push('A'));
        assert.equal(pushCount, 1, 'one entry pushed');
        pressBack();
        assert.deepEqual(calls, ['A']);
        assert.equal(backCount, 0, 'hardware Back must not call history.back()');
    });

    test('single overlay: button close pops the entry and absorbs the echo (handler not re-invoked)', async () => {
        const { _pushOverlayState, _clearOverlayHistory } = await freshOverlay();
        const calls = [];
        _pushOverlayState(() => calls.push('A'));
        _clearOverlayHistory();
        assert.equal(backCount, 1, 'button close issues one history.back()');
        assert.deepEqual(calls, [], 'the echoed popstate must be absorbed, not run the handler');
        pressBack();   // the stack is empty: a later Back is a no-op
        assert.deepEqual(calls, []);
    });

    test('nested overlays: Back closes ONLY the topmost; the next Back closes the lower one', async () => {
        const { _pushOverlayState } = await freshOverlay();
        const calls = [];
        _pushOverlayState(() => calls.push('A'));   // lower (e.g. Team View)
        _pushOverlayState(() => calls.push('B'));   // upper (e.g. a lightbox)
        assert.equal(pushCount, 2, 'each overlay pushes its own entry');
        pressBack();
        assert.deepEqual(calls, ['B'], 'first Back closes only the top overlay');
        pressBack();
        assert.deepEqual(calls, ['B', 'A'], 'second Back closes the lower overlay');
    });

    test('REGRESSION: a top handler that itself calls _clearOverlayHistory does NOT cascade-close the lower overlay', async () => {
        // This is the team-view toggle / lightbox-dismiss pattern: the close handler
        // calls _clearOverlayHistory(). On the Back path that call must be a no-op.
        const { _pushOverlayState, _clearOverlayHistory } = await freshOverlay();
        const calls = [];
        _pushOverlayState(() => calls.push('A'));                        // lower
        _pushOverlayState(() => { calls.push('B'); _clearOverlayHistory(); }); // upper, clears on close
        pressBack();
        assert.deepEqual(calls, ['B'], 'A must survive — no cascade');
        assert.equal(backCount, 0, 'the handler-internal _clearOverlayHistory must not issue a stray history.back()');
        pressBack();
        assert.deepEqual(calls, ['B', 'A'], 'the lower overlay closes on the next Back');
    });

    test('button-close of the top while a lower overlay exists: lower survives, then closes via Back', async () => {
        // e.g. About lightbox ✕ over Team View.
        const { _pushOverlayState, _clearOverlayHistory } = await freshOverlay();
        const calls = [];
        _pushOverlayState(() => calls.push('A'));   // Team View (lower)
        _pushOverlayState(() => calls.push('B'));   // About (upper)
        _clearOverlayHistory();                     // About ✕ (button close of the top)
        assert.equal(backCount, 1);
        assert.deepEqual(calls, [], 'button close does not invoke handlers');
        pressBack();
        assert.deepEqual(calls, ['A'], 'the lower overlay is still registered and Back closes it');
    });

    test('dedupe: re-registering the SAME handler does not stack a duplicate entry', async () => {
        const { _pushOverlayState } = await freshOverlay();
        const h = () => {};
        _pushOverlayState(h);
        _pushOverlayState(h);
        assert.equal(pushCount, 1, 'a repeated open() for the same overlay pushes one entry, not two');
    });

    test('button close then a fresh overlay + Back stays balanced (no leaked suppression)', async () => {
        const { _pushOverlayState, _clearOverlayHistory } = await freshOverlay();
        const calls = [];
        _pushOverlayState(() => calls.push('A'));
        _clearOverlayHistory();                     // absorbs exactly one echo
        _pushOverlayState(() => calls.push('B'));
        pressBack();                                // must run B (suppression already consumed)
        assert.deepEqual(calls, ['B']);
    });

    test('REGRESSION: double button-close of the TOP overlay does NOT pop the overlay beneath it', async () => {
        // e.g. About lightbox (top) over Team View (lower); user double-taps About's ✕ during
        // the 500ms fade. The SECOND _clearOverlayHistory(closeAbout) must find closeAbout already
        // gone and no-op — it must NOT pop closeTV.
        const { _pushOverlayState, _clearOverlayHistory } = await freshOverlay();
        const calls = [];
        const closeTV    = () => calls.push('TV');
        const closeAbout = () => calls.push('About');
        _pushOverlayState(closeTV);
        _pushOverlayState(closeAbout);
        _clearOverlayHistory(closeAbout);   // first ✕ tap
        assert.equal(backCount, 1, 'one history.back() for the real close');
        _clearOverlayHistory(closeAbout);   // second ✕ tap during fade — handler already gone
        assert.equal(backCount, 1, 'the double-tap must NOT issue a second history.back()');
        // Team View survived: a real Back now closes it (and only it).
        pressBack();
        assert.deepEqual(calls, ['TV']);
    });

    test('specific-handler close removes the RIGHT entry when a non-topmost overlay is dismissed', async () => {
        const { _pushOverlayState, _clearOverlayHistory } = await freshOverlay();
        const calls = [];
        const closeA = () => calls.push('A');   // lower
        const closeB = () => calls.push('B');   // upper
        _pushOverlayState(closeA);
        _pushOverlayState(closeB);
        _clearOverlayHistory(closeA);           // dismiss the LOWER one by identity
        assert.equal(backCount, 1);
        // Only closeB remains registered; a Back closes B (not A again).
        pressBack();
        assert.deepEqual(calls, ['B']);
    });
});

// Only the TOPMOST overlay reacts to Escape (v19.53).
//
// Every open overlay attaches its own document-level keydown listener, so one Escape fired all of
// them. Back was already right (one history entry consumed per press) and so was the ✕ (it belongs
// to one overlay) — Escape was the outlier, and the dangerous one: two one-time NOTICES open meant
// one keypress ran both onClose callbacks, archiving and permanently flagging the notice buried
// underneath for someone who never saw it. Proven in a browser before this was written.
describe('_isTopOverlay — which overlay owns the keyboard', () => {
    test('with one overlay open, it is the top', async () => {
        const { _pushOverlayState, _isTopOverlay } = await freshOverlay();
        const a = () => {};
        _pushOverlayState(a);
        assert.equal(_isTopOverlay(a), true);
    });

    test('with two open, only the LAST pushed is the top', async () => {
        const { _pushOverlayState, _isTopOverlay } = await freshOverlay();
        const lower = () => {}, upper = () => {};
        _pushOverlayState(lower);
        _pushOverlayState(upper);
        assert.equal(_isTopOverlay(upper), true, 'the one the user can see');
        assert.equal(_isTopOverlay(lower), false, 'the buried one must ignore the key');
    });

    test('closing the top hands the keyboard back to the one underneath', async () => {
        const { _pushOverlayState, _clearOverlayHistory, _isTopOverlay } = await freshOverlay();
        const lower = () => {}, upper = () => {};
        _pushOverlayState(lower);
        _pushOverlayState(upper);
        _clearOverlayHistory(upper);
        assert.equal(_isTopOverlay(lower), true);
    });

    test('FAILS OPEN: a handler that is not on the stack counts as top', async () => {
        // A suppressed Escape is a user trapped in a dialog they cannot close — strictly worse than
        // an extra close. If we cannot prove an overlay is underneath another, it gets the key.
        const { _pushOverlayState, _isTopOverlay } = await freshOverlay();
        assert.equal(_isTopOverlay(() => {}), true, 'empty stack');
        _pushOverlayState(() => {});
        assert.equal(_isTopOverlay(() => {}), true, 'unregistered handler, non-empty stack');
    });
});

describe('openNoticeIfClear — a one-time notice never opens stacked', () => {
    test('opens when nothing else is up', async () => {
        const { openNoticeIfClear } = await freshOverlay();
        let opened = 0;
        assert.equal(openNoticeIfClear({ open: () => { opened++; } }), true);
        assert.equal(opened, 1);
    });

    test('defers — and does NOT open — when another overlay is already up', async () => {
        const { openNoticeIfClear } = await freshOverlay();
        document.body.classList.add('lb-open');
        let opened = 0;
        assert.equal(openNoticeIfClear({ open: () => { opened++; } }), false);
        assert.equal(opened, 0, 'not opening is the whole point: onClose cannot run, so the ' +
            'notice is never flagged seen and returns on the next load');
        document.body.classList.remove('lb-open');
    });
});


// WHEN HAS A BUTTON-CLOSE LANDED? (v23.61)
// `_clearOverlayHistory` calls `history.back()`; the browser answers with a popstate LATER. A
// dialog opened in between pushes an entry the traversal then pops — it closes itself. Every sheet
// action used to wait out a fixed 320ms for that reason; `whenHistorySettled` and `close()`'s promise
// replace the timer with the two events themselves. The harness above fires the echo SYNCHRONOUSLY
// inside history.back(), which is exactly the case that hides this — so these tests swap in a
// `back()` that does NOT echo, and fire the echo by hand when the test says so.
describe('whenHistorySettled — the popstate echo, not a timer', () => {
    /** history.back() that records the call and leaves the echo to the test. */
    const silentBack = () => { global.history.back = () => { backCount++; }; };

    test('nothing outstanding → runs synchronously (a hardware-Back close has no echo to wait for)', async () => {
        const { whenHistorySettled } = await freshOverlay();
        let ran = 0;
        whenHistorySettled(() => { ran++; });
        assert.equal(ran, 1);
    });

    test('an outstanding echo → waits for it, then runs exactly once, whatever the one before it did', async (t) => {
        const { _pushOverlayState, _clearOverlayHistory, whenHistorySettled } = await freshOverlay();
        const said = t.mock.method(console, 'error', () => {});
        silentBack();
        _pushOverlayState(() => {});
        _clearOverlayHistory();                 // history.back() issued, echo NOT yet arrived
        let ran = 0;
        whenHistorySettled(() => { throw new Error('one caller\'s fault'); });
        whenHistorySettled(() => { ran++; });
        assert.equal(ran, 0, 'the echo is outstanding — a dialog opened now would be popped');
        pressBack();                            // the echo lands
        assert.deepEqual([ran, said.mock.callCount()], [1, 1], 'and both waiters run on it');
        pressBack();                            // a later, unrelated pop
        assert.equal(ran, 1, 'once');
    });

    test('a browser that never sends the echo → the 500ms fallback runs it, and the late echo does not run it again', async () => {
        const { mock } = await import('node:test');
        mock.timers.enable({ apis: ['setTimeout'] });
        try {
            const { _pushOverlayState, _clearOverlayHistory, whenHistorySettled } = await freshOverlay();
            silentBack();
            _pushOverlayState(() => {});
            _clearOverlayHistory();
            let ran = 0;
            whenHistorySettled(() => { ran++; });
            mock.timers.tick(499);
            assert.equal(ran, 0);
            mock.timers.tick(1);
            assert.equal(ran, 1, 'the fallback covers a missing echo, as dismissOverlay covers a missing transitionend');
            pressBack();
            assert.equal(ran, 1, 'the late echo is absorbed without a second run');
        } finally { mock.timers.reset(); }
    });
});

describe('createLightbox — close() resolves when the close has LANDED, both halves', () => {
    // A minimal overlay element: classes, a transitionend listener the test can fire, nothing else.
    function fakeOverlay() {
        const classes = new Set();
        /** @type {Record<string, Function[]>} */ const listeners = {};
        const el = {
            classList: { add: (/** @type {string} */ c) => classes.add(c), remove: (/** @type {string} */ c) => classes.delete(c), contains: (/** @type {string} */ c) => classes.has(c) },
            addEventListener: (/** @type {string} */ t, /** @type {Function} */ fn) => { (listeners[t] ??= []).push(fn); },
            removeEventListener: (/** @type {string} */ t, /** @type {Function} */ fn) => { listeners[t] = (listeners[t] ?? []).filter(f => f !== fn); },
            fade: () => (listeners.transitionend ?? []).slice().forEach(fn => fn({ target: el })),   // the overlay's OWN fade
        };
        return el;
    }
    const microtasks = async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); };
    const silentBack = () => { global.history.back = () => { backCount++; }; };

    async function openOne() {
        const { createLightbox } = await freshOverlay();
        silentBack();
        /** @type {any} */ (global.window).scrollY = 0;
        /** @type {any} */ (global.window).scrollTo = () => {};
        /** @type {any} */ (global).requestAnimationFrame = (/** @type {Function} */ fn) => fn();
        /** @type {any} */ (global.document).activeElement = null;
        const overlay = fakeOverlay();
        let landed = 0;
        const lb = createLightbox({ overlay: /** @type {any} */ (overlay), content: null, closeBtn: null, afterClose: () => { landed++; } });
        lb.open();
        return { lb, overlay, landedCount: () => landed };
    }

    test('fade first, echo second → resolves on the echo', async () => {
        const { lb, overlay, landedCount } = await openOne();
        let resolved = false;
        const p = lb.close().then(() => { resolved = true; });
        overlay.fade();  await microtasks();
        assert.equal(resolved, false, 'the fade alone is not a landing — the echo is still outstanding');
        assert.equal(landedCount(), 0);
        pressBack();     await microtasks();
        assert.equal(resolved, true);
        assert.equal(landedCount(), 1, 'afterClose fires at the same moment');
        await p;
    });

    test('echo first, fade second → resolves on the fade', async () => {
        const { lb, overlay, landedCount } = await openOne();
        let resolved = false;
        lb.close().then(() => { resolved = true; });
        pressBack();     await microtasks();
        assert.equal(resolved, false, 'the echo alone is not a landing — the panel is still fading');
        overlay.fade();  await microtasks();
        assert.equal(resolved, true);
        assert.equal(landedCount(), 1);
    });

    test('a second close() during the fade hands back the SAME landing, not a fresh resolved one', async () => {
        const { lb, overlay } = await openOne();
        const first = lb.close();
        let secondResolved = false;
        lb.close().then(() => { secondResolved = true; });
        await microtasks();
        assert.equal(secondResolved, false, 'a double-tap must not report the close as landed early');
        overlay.fade(); pressBack(); await microtasks();
        assert.equal(secondResolved, true);
        await first;
    });

    // A CLOSE THAT A RE-OPEN OVERTOOK (16 Nov 2026). `open()` during the fade finished the fade at once, but the
    // old landing still waited for the history echo and then ran `afterClose` — and cleared `_settling` — AFTER
    // the re-open, against an overlay that was open again. calendar-doc-viewer.js's afterClose resets the
    // viewer's z-index, so a re-opened viewer slid back under the Huddle.
    test('re-opened DURING the fade: the overtaken close runs no afterClose, though its promise still resolves', async () => {
        const { lb, overlay, landedCount } = await openOne();
        let resolved = false;
        lb.close().then(() => { resolved = true; });
        lb.open();                              // re-open mid-fade: the fade is finished at once
        pressBack(); await microtasks();        // the old close's history echo lands after the re-open
        assert.equal(resolved, true, 'a caller awaiting the old close is still told it is over');
        assert.equal(landedCount(), 0, 'afterClose ran against an overlay that is open again');
        assert.equal(overlay.classList.contains('visible'), true, 'premise: it is open');
        const second = lb.close(); overlay.fade(); pressBack(); await microtasks(); await second;
        assert.equal(landedCount(), 1, 'the re-opened overlay\'s own close lands, once');
    });

    test('re-opened AFTER the fade but before the echo: the same — the close is overtaken, not landed', async () => {
        const { lb, overlay, landedCount } = await openOne();
        lb.close();
        overlay.fade(); await microtasks();     // faded out: not visible, but the echo is still outstanding
        lb.open();
        pressBack(); await microtasks();
        assert.equal(landedCount(), 0);
        let secondResolved = false;
        lb.close().then(() => { secondResolved = true; });
        await microtasks();
        assert.equal(secondResolved, false, 'the new close waits for its own landing, not the overtaken one');
        overlay.fade(); pressBack(); await microtasks();
        assert.equal(secondResolved, true);
        assert.equal(landedCount(), 1);
    });

    test('close() on an overlay that is not open resolves at once and lands nothing', async () => {
        const { lb, overlay, landedCount } = await openOne();
        lb.close(); overlay.fade(); pressBack(); await microtasks();
        assert.equal(landedCount(), 1);
        let resolved = false;
        lb.close().then(() => { resolved = true; });
        await microtasks();
        assert.equal(resolved, true);
        assert.equal(landedCount(), 1, 'no second landing for a close that closed nothing');
    });
});

// WHAT A DIALOG RESOLVES TO (whole-app fix, 10 Nov 2026)
// The REAL confirmDialog, built into a small fake DOM and closed every way a member can close it.
// A DISMISSAL — the backdrop, Escape, Android Back — resolved false, the same as Cancel, and the
// unsaved-work offer's Cancel is Discard: a tap meant for the page landed on the backdrop and deleted
// the kept work (shared-ui-2). And the card stays tappable through its close fade, so a second tap
// re-ran its button: Confirm twice ran `onConfirm` twice, Cancel then Confirm resolved true (shared-ui-7).
describe('confirmDialog — a dismissal, a button, and a second tap during the fade', () => {
    /** @type {Function[]} */ let keydown = [];
    const realAdd = global.document.addEventListener, realRemove = global.document.removeEventListener;
    /** An element with classes, attributes, children and listeners the test can fire. @param {string} tag */
    function el(tag) {
        const cls = new Set(), attrs = /** @type {Record<string, string>} */ ({}), listeners = /** @type {Record<string, Function[]>} */ ({});
        const e = /** @type {any} */ ({
            tagName: tag.toUpperCase(), children: /** @type {any[]} */ ([]), style: /** @type {Record<string, string>} */ ({}),
            set className(/** @type {string} */ v) { cls.clear(); v.split(/\s+/).filter(Boolean).forEach(c => cls.add(c)); },
            get className() { return [...cls].join(' '); },
            classList: { add: (/** @type {string[]} */ ...c) => c.forEach(x => cls.add(x)), remove: (/** @type {string[]} */ ...c) => c.forEach(x => cls.delete(x)),
                contains: (/** @type {string} */ c) => cls.has(c), toggle: (/** @type {string} */ c, /** @type {boolean} */ on) => (on ? cls.add(c) : cls.delete(c)) },
            setAttribute: (/** @type {string} */ k, /** @type {any} */ v) => { attrs[k] = String(v); },
            getAttribute: (/** @type {string} */ k) => attrs[k] ?? null, hasAttribute: (/** @type {string} */ k) => k in attrs,
            appendChild: (/** @type {any} */ c) => { e.children.push(c); c.parent = e; return c; }, remove() {},
            closest: (/** @type {string} */ sel) => (cls.has(sel.slice(1)) ? e : e.parent?.closest(sel) ?? null),
            focus(/** @type {any} */ how) { /** @type {any} */ (global.document).activeElement = e; e.focusedWith = how; },
            addEventListener: (/** @type {string} */ t, /** @type {Function} */ fn) => { (listeners[t] ??= []).push(fn); },
            removeEventListener: (/** @type {string} */ t, /** @type {Function} */ fn) => { listeners[t] = (listeners[t] ?? []).filter(f => f !== fn); },
            fire: (/** @type {string} */ t, /** @type {Record<string, any>} */ event = {}) => (listeners[t] ?? []).slice().forEach(fn => fn({ target: e, preventDefault() {}, ...event })),
        });
        return e;
    }
    /** The dialog's button with this class. @param {any} root @param {string} cls @returns {any} */
    const find = (root, cls) => {
        for (const c of root.children) { if (c.classList.contains(cls)) return c; const d = find(c, cls); if (d) return d; }
        return null;
    };
    const microtasks = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); };
    /** The layers already on screen when a dialog opens, for `querySelectorAll` to find. @type {any[]} */
    let layers = [];
    /** A layer already on screen, at its z-index. @param {{ z: string, lbOverlay?: boolean, modal?: boolean, shown?: boolean, ariaHidden?: boolean }} o */
    const layer = ({ z, lbOverlay = false, modal = false, shown = true, ariaHidden = false }) => {
        const l = el('div');
        if (lbOverlay) l.classList.add('lb-overlay');
        if (modal) l.setAttribute('aria-modal', 'true');
        if (ariaHidden) l.setAttribute('aria-hidden', 'true');
        l.style.zIndex = z;
        l.getClientRects = () => (shown ? [{}] : []);   // a shut sheet is `display: none`: no boxes
        return l;
    };

    beforeEach(() => {
        keydown = [];
        layers = [];
        // The two selectors the layer rule asks for, answered from `layers`.
        /** @type {any} */ (global.document).querySelectorAll = (/** @type {string} */ sel) => layers.filter(l => sel.split(',').some(s =>
            (s.trim() === '.lb-overlay' && l.classList.contains('lb-overlay'))
            || (s.trim() === '[aria-modal="true"]' && l.getAttribute('aria-modal') === 'true')));
        // An inline z-index wins, as in a browser; an `.lb-overlay` is otherwise the lightbox base.
        /** @type {any} */ (global).getComputedStyle = (/** @type {any} */ e) => ({ zIndex: e.style?.zIndex || (e.classList?.contains('lb-overlay') ? '8000' : 'auto') });
        // An echoing Back, as at the top of this file (an earlier block swapped in a silent one).
        global.history.back = () => { backCount++; popstateHandler?.(); };
        Object.assign(global.window, { scrollY: 0, scrollTo: () => {} });
        /** @type {any} */ (global).requestAnimationFrame = (/** @type {Function} */ fn) => fn();
        Object.assign(global.document, {
            activeElement: null, createElement: el,
            addEventListener: (/** @type {string} */ t, /** @type {Function} */ fn) => { if (t === 'keydown') keydown.push(fn); },
            removeEventListener: (/** @type {string} */ t, /** @type {Function} */ fn) => { if (t === 'keydown') keydown = keydown.filter(f => f !== fn); },
        });
        Object.assign(global.document.body, { children: [], appendChild: (/** @type {any} */ c) => { /** @type {any} */ (global.document.body).children.push(c); return c; } });
    });
    afterEach(() => {
        Object.assign(global.document, { addEventListener: realAdd, removeEventListener: realRemove });
        delete (/** @type {any} */ (global.document)).querySelectorAll;
        delete (/** @type {any} */ (global)).getComputedStyle;
    });

    /** Open the real dialog. Reduced motion closes it at once; otherwise the fade waits for `settle()`.
     *  Its first half second, when an offer takes no taps, is over unless `arriving` is asked for.
     *  @param {any} opts @param {{ fade?: boolean, arriving?: boolean }} [how] */
    async function open(opts, { fade = false, arriving = false } = {}) {
        const { confirmDialog } = await freshOverlay();
        /** @type {any} */ (global.window).matchMedia = () => ({ matches: !fade });
        let value = /** @type {any} */ ('pending');
        const p = confirmDialog({ message: 'Restore your unsaved changes from 14:20?', confirmLabel: 'Restore', cancelLabel: 'Discard', ...opts });
        p.then((/** @type {any} */ v) => { value = v; });
        const overlay = /** @type {any} */ (global.document.body).children.at(-1);
        if (!arriving) global.document.body.classList.remove('overlay-arriving');
        return {
            overlay, confirm: find(overlay, 'dialog-btn-confirm'), cancel: find(overlay, 'dialog-btn-cancel'),
            escape: () => keydown.slice().forEach(fn => fn({ key: 'Escape', preventDefault() {} })),
            settle: async () => { overlay.fire('transitionend'); await microtasks(); },
            result: async () => { await microtasks(); return value; },
        };
    }

    for (const [how, dismiss] of /** @type {Array<[string, (d: any) => void]>} */ ([
        ['a tap on the backdrop', (d) => d.overlay.fire('click')],
        ['Escape', (d) => d.escape()],
        ['Android Back', () => pressBack()],
    ])) {
        test(`${how} resolves the caller's dismissResult — and false, a Cancel, when there is none`, async () => {
            const asked = await open({ dismissResult: null });
            dismiss(asked);
            assert.equal(await asked.result(), null, `${how} answered the question — the unsaved-work offer read it as Discard`);
            const plain = await open({});
            dismiss(plain);
            assert.equal(await plain.result(), false, 'every other confirmDialog still reads a dismissal as Cancel');
        });
    }

    test('the buttons are answers whatever a dismissal resolves to: Cancel false, Confirm true', async () => {
        const discard = await open({ dismissResult: null });
        discard.cancel.fire('click');
        assert.equal(await discard.result(), false, 'Discard must still delete — it is the explicit answer');
        const restore = await open({ dismissResult: null });
        restore.confirm.fire('click');
        assert.equal(await restore.result(), true);
    });

    // Only a question the app asks unprompted (its dismissal is NOT its Cancel) holds taps: its "Discard" deletes kept work.
    test('an offer that opens by itself takes no tap for its first half second; a question somebody asked for does at once', async () => {
        const held = () => global.document.body.classList.contains('overlay-arriving');
        const offer = await open({ dismissResult: null }, { arriving: true });
        assert.ok(held(), 'a tap already on its way could land on Discard');
        offer.overlay.fire('click');
        assert.equal(await offer.result(), 'pending', 'a tap meant for the page dismissed the offer');
        offer.escape();
        assert.equal(await offer.result(), null, 'a key is an answer at once');
        global.document.body.classList.remove('overlay-arriving');
        const report = await open({ cancelLabel: null }, { arriving: true });
        assert.ok(held(), 'a report comes when its work is done, and a tap already on its way dismissed it unread');
        report.escape();
        global.document.body.classList.remove('overlay-arriving');
        const asked = await open({}, { arriving: true });
        assert.equal(held(), false, 'the reader pressed something to get this one: it answers at once');
        asked.overlay.fire('click');
        assert.equal(await asked.result(), false);
    });

    test('a second tap during the fade changes nothing — the first answer stands', async () => {
        const flip = await open({}, { fade: true });
        flip.cancel.fire('click');
        flip.confirm.fire('click');                       // the card is still on screen, and tappable
        await flip.settle();
        assert.equal(await flip.result(), false, 'Cancel then Confirm resolved a cancelled dialog as confirmed');

        let opens = 0;
        const twice = await open({ onConfirm: () => { opens++; } }, { fade: true });
        twice.confirm.fire('click');
        twice.confirm.fire('click');
        await twice.settle();
        assert.equal(await twice.result(), true);
        assert.equal(opens, 1, 'a double tap on "Open in Safari" opened two tabs');

        const dismissed = await open({ dismissResult: null }, { fade: true });
        dismissed.overlay.fire('click');
        dismissed.confirm.fire('click');
        await dismissed.settle();
        assert.equal(await dismissed.result(), null, 'a button tapped after a dismissal answered a question nobody saw out');
    });

    // ON TOP OF WHATEVER IS SHOWING (routed from the pwa audit, 10 Nov 2026). A question can open over a
    // layer above the lightbox base — a notification tap asks over whatever is up: the sign-in card, the
    // picker sheet, a notice — and it painted BENEATH that layer while it held the keyboard. It opens one
    // above the highest layer SHOWING (a shut sheet has no boxes, a surface put away is aria-hidden), and
    // over the lightbox base it gains no style at all. The browser half: e2e/pages.spec.js, "asked over a
    // higher layer".
    test('it opens one above the highest layer showing, and over the lightbox base gains no style', async () => {
        const card = () => layer({ z: '9000', modal: true });                        // the sign-in card: modal, not a lightbox
        layers = [card()];
        assert.equal((await open({})).overlay.style.zIndex, '9001', 'the question opened under the sign-in card');
        layers = [layer({ z: '9100', lbOverlay: true }), card()];                    // a sheet, modal or not
        assert.equal((await open({})).overlay.style.zIndex, '9101', 'the question opened under the open sheet');
        layers = [layer({ z: '9100', lbOverlay: true, modal: true, shown: false }),  // a SHUT sheet
            layer({ z: '9500', modal: true, ariaHidden: true }),                         // a surface put away
            card()];
        assert.equal((await open({})).overlay.style.zIndex, '9001', 'a layer that is not showing lifted the question above it');
        layers = [layer({ z: '8000', lbOverlay: true, modal: true }), layer({ z: '7800', modal: true })];   // About, over the drawer
        assert.equal((await open({})).overlay.style.zIndex, undefined, 'a question over the lightbox base gained a style it does not need');
    });

    // A QUESTION WITH ONE OPTION (sign-in audit D1, 13 Nov 2026)
    // Operations → Reset asks whether the member's phone is lost or stolen. `confirmWithOption` is a separate function so
    // every `confirmDialog` caller keeps its boolean; it resolves `{ confirmed, option }`, and the option is reported
    // ONLY when the confirm button was pressed — a ticked box under a Cancel or a dismissal is no choice at all.
    /** The first descendant `pick` accepts. @param {any} root @param {(e: any) => boolean} pick @returns {any} */
    const findBy = (root, pick) => {
        for (const c of root.children) { if (pick(c)) return c; const d = findBy(c, pick); if (d) return d; }
        return null;
    };
    const OPTION = { label: 'Their phone is lost or stolen', hint: 'No reset notice is sent.' };
    /** Open the real dialog with its option, closing at once (reduced motion). @param {any} [opts] */
    async function openWithOption(opts = {}) {
        const { confirmWithOption } = await freshOverlay();
        /** @type {any} */ (global.window).matchMedia = () => ({ matches: true });
        let value = /** @type {any} */ ('pending');
        confirmWithOption({ message: 'Reset this password?', confirmLabel: 'Reset', danger: true, option: OPTION, ...opts })
            .then((/** @type {any} */ v) => { value = v; });
        const overlay = /** @type {any} */ (global.document.body).children.at(-1);
        return {
            overlay, confirm: find(overlay, 'dialog-btn-confirm'), cancel: find(overlay, 'dialog-btn-cancel'),
            box: findBy(overlay, (e) => e.tagName === 'INPUT' && e.type === 'checkbox'),
            row: find(overlay, 'dialog-option'),
            escape: () => keydown.slice().forEach(fn => fn({ key: 'Escape', preventDefault() {} })),
            result: async () => { await microtasks(); return value; },
        };
    }

    test('it resolves { confirmed, option } — the box as it stood when the confirm button was pressed', async () => {
        const plain = await openWithOption();
        assert.equal(plain.box.checked, false, 'the variant must be chosen, never inherited — the box starts unticked');
        plain.confirm.fire('click');
        assert.deepEqual(await plain.result(), { confirmed: true, option: false });
        const lost = await openWithOption();
        lost.box.checked = true;
        lost.confirm.fire('click');
        assert.deepEqual(await lost.result(), { confirmed: true, option: true });
        const carried = await openWithOption({ option: { ...OPTION, checked: true } });
        assert.equal(carried.box.checked, true, 'the question before this one was answered with it ticked');
    });

    for (const [how, decline] of /** @type {Array<[string, (d: any) => void]>} */ ([
        ['Cancel', (d) => d.cancel.fire('click')],
        ['a tap on the backdrop', (d) => d.overlay.fire('click')],
        ['Escape', (d) => d.escape()],
        ['Android Back', () => pressBack()],
    ])) {
        test(`${how} reports no option, whatever the box showed`, async () => {
            const asked = await openWithOption();
            asked.box.checked = true;
            decline(asked);
            assert.deepEqual(await asked.result(), { confirmed: false, option: false },
                `${how} handed back a ticked box nobody confirmed`);
        });
    }

    // The box was thrown away by the second choice, so a reset asked for a LOST phone told that phone (27 Dec 2026).
    test('a second choice confirms nothing: it says it was the one pressed and how the box stood, and a dismissal says neither', async () => {
        const asked = await openWithOption({ other: { label: 'Reset to their surname instead' } });
        const other = find(asked.overlay, 'dialog-other');
        assert.equal(other.textContent, 'Reset to their surname instead');
        asked.box.checked = true;
        other.fire('click');
        assert.deepEqual(await asked.result(), { confirmed: false, option: true, other: true });
        const unticked = await openWithOption({ other: { label: 'x' } });
        find(unticked.overlay, 'dialog-other').fire('click');
        assert.deepEqual(await unticked.result(), { confirmed: false, option: false, other: true });
        const left = await openWithOption({ other: { label: 'x' } });
        left.escape();
        assert.deepEqual(await left.result(), { confirmed: false, option: false });
        assert.equal(find((await openWithOption()).overlay, 'dialog-other'), null, 'a question with none has no spare button');
    });

    test('a box the caller hands back ticked starts ticked, and still counts for nothing on Cancel', async () => {
        const again = await openWithOption({ option: { ...OPTION, checked: true } });
        assert.equal(again.box.checked, true);
        again.cancel.fire('click');
        assert.deepEqual(await again.result(), { confirmed: false, option: false });
        const kept = await openWithOption({ option: { ...OPTION, checked: true } });
        kept.confirm.fire('click');
        assert.deepEqual(await kept.result(), { confirmed: true, option: true });
    });

    test('the box is named by its label, described by its hint, ticked by its whole row, and takes the first focus', async () => {
        const d = await openWithOption();
        assert.equal(d.row.tagName, 'LABEL', 'a row that is not the box\'s <label> is not its touch target');
        assert.ok(d.row.children.includes(d.box), 'the box sits inside its label row');
        const named = findBy(d.overlay, (e) => e.id === d.box.getAttribute('aria-labelledby'));
        const described = findBy(d.overlay, (e) => e.id === d.box.getAttribute('aria-describedby'));
        assert.equal(named?.textContent, OPTION.label, 'the name is the label alone, not a sentence with the hint in it');
        assert.equal(described?.textContent, OPTION.hint);
        assert.equal(/** @type {any} */ (global.document).activeElement, d.box,
            'focus opens on the one choice the dialog asks for, so Space ticks it and Tab reaches the buttons');
        assert.deepEqual(d.box.focusedWith, { preventScroll: true }, 'the question opens at its first line, not scrolled to its box (larger text)');
        const words = find(d.overlay, 'dialog-words'), children = d.overlay.children[0].children;
        assert.deepEqual(words.children, [find(d.overlay, 'dialog-message'), d.row], 'the message and its option scroll as one');
        assert.ok(children.includes(words) && children.indexOf(words) < children.indexOf(find(d.overlay, 'dialog-actions')), 'and read before the buttons');
    });

    test('with no hint the box is described by nothing, rather than by an empty line', async () => {
        const d = await openWithOption({ option: { label: OPTION.label } });
        assert.equal(d.box.getAttribute('aria-describedby'), null);
        assert.equal(find(d.overlay, 'dialog-option-hint'), null);
    });

    test('confirmDialog is unchanged by it: no box, focus on the confirm button, and a boolean', async () => {
        const d = await open({});
        assert.equal(findBy(d.overlay, (e) => e.tagName === 'INPUT'), null, 'a plain confirm grew a box');
        assert.equal(/** @type {any} */ (global.document).activeElement, d.confirm);
        d.confirm.fire('click');
        assert.equal(await d.result(), true);
    });

    // A REPORT HAS NOTHING TO CANCEL (whole-app check, 17 Nov 2026)
    // Operations told the admin what became of a password reset in this dialog, with "Cancel" beside "OK" — and beside a
    // reset that had already happened, Cancel read as a way to undo it. `cancelLabel: null` draws no Cancel at all.
    test('cancelLabel: null draws no Cancel — one answer, which takes the focus — and a dismissal still resolves false', async () => {
        const report = await open({ cancelLabel: null, confirmLabel: 'OK' });
        assert.equal(report.cancel, null, 'a Cancel was drawn beside an outcome that has already happened');
        assert.equal(find(report.overlay, 'dialog-actions').children.length, 1, 'one button, the answer');
        assert.equal(/** @type {any} */ (global.document).activeElement, report.confirm);
        report.confirm.fire('click');
        assert.equal(await report.result(), true);
        const dismissed = await open({ cancelLabel: null });
        dismissed.escape();
        assert.equal(await dismissed.result(), false);
        assert.ok((await open({})).cancel, 'every other confirmDialog keeps its Cancel');
    });

    // A DESTRUCTIVE QUESTION OPENS ON ITS SAFE ANSWER (lightbox review R1-2 / R5-1, 22 Nov 2026)
    // Every `danger: true` dialog opened with focus on its red button, so one stray Enter or Space removed the thing.
    test('a danger dialog opens on Cancel; a danger REPORT, with no Cancel, still on its one answer', async () => {
        const risky = await open({ danger: true, confirmLabel: 'Remove' });
        assert.equal(/** @type {any} */ (global.document).activeElement, risky.cancel,
            'a destructive question opened on its destructive button: one Enter removes the thing');
        const report = await open({ danger: true, cancelLabel: null });
        assert.equal(/** @type {any} */ (global.document).activeElement, report.confirm);
        await open({});
        assert.equal(/** @type {any} */ (global.document).activeElement, find(/** @type {any} */ (global.document.body).children.at(-1), 'dialog-btn-confirm'),
            'a plain question still opens on its answer');
    });

    // NAMED ONCE (lightbox review R1-8)
    // With no title, the message was the dialog's name AND its description, so a screen reader said it twice.
    test('with no title the message names the dialog and describes nothing; with one, the title names it', async () => {
        const untitled = await open({});
        const msg = find(untitled.overlay, 'dialog-message');
        assert.equal(untitled.overlay.getAttribute('aria-labelledby'), msg.id);
        assert.equal(untitled.overlay.getAttribute('aria-describedby'), null, 'the message is read out twice');
        assert.equal(untitled.overlay.getAttribute('aria-label'), null);
        const titled = await open({ title: 'Remove your work email?' });
        assert.equal(titled.overlay.getAttribute('aria-labelledby'), find(titled.overlay, 'dialog-title').id);
        assert.equal(titled.overlay.getAttribute('aria-describedby'), find(titled.overlay, 'dialog-message').id);
    });

    // WHAT THE BUILDER DRAWS, AND THE PROMPT (test audit, 22 Dec 2026)
    // Every test above asks who is focused and what an answer resolves to. None read the dialog: its role, its words,
    // which button is the red one and which comes first could each be deleted with this file green. And `promptDialog`
    // — the Link Designer's every name and custom shift — had no Node test at all, and its browser tests are in a lane
    // that is paused.
    test('a question is a modal alertdialog that says what it was given, Cancel before the answer, red only when destructive; each dialog has its own ids', async () => {
        const d = await open({ title: 'Remove your work email?', danger: true, confirmLabel: 'Remove', cancelLabel: 'Keep it' });
        assert.deepEqual([d.overlay.getAttribute('role'), d.overlay.getAttribute('aria-modal')], ['alertdialog', 'true']);
        assert.deepEqual([find(d.overlay, 'dialog-title').textContent, find(d.overlay, 'dialog-message').textContent],
            ['Remove your work email?', 'Restore your unsaved changes from 14:20?']);
        assert.deepEqual(find(d.overlay, 'dialog-actions').children.map((/** @type {any} */ b) => b.textContent), ['Keep it', 'Remove'],
            'the answer is the LAST button, on the right, and each says what the caller wrote');
        assert.equal(d.confirm.classList.contains('danger'), true, 'a destructive answer is not drawn as one');
        assert.equal((await open({})).confirm.classList.contains('danger'), false, 'an ordinary answer is drawn in red');
        // One page's two dialogs (a question asked over a prompt): the second must not be named by the first one's words.
        const { confirmDialog } = await freshOverlay();
        confirmDialog({ message: 'Save a copy first?' });
        confirmDialog({ message: 'Replace the design?' });
        const [first, second] = /** @type {any} */ (global.document.body).children.slice(-2).map((/** @type {any} */ o) => find(o, 'dialog-message'));
        assert.notEqual(second.id, first.id, 'two dialogs on one page share an id');
        assert.equal(second.id, /** @type {any} */ (global.document.body).children.at(-1).getAttribute('aria-labelledby'));
    });

    // The work an answer starts runs INSIDE the tap. If it throws, the question must still go: left open, the card
    // stays over the page with its promise unresolved, and nothing behind it can be reached.
    test('an answer whose work throws still closes the dialog and settles the caller', async () => {
        const d = await open({ onConfirm: () => { throw new Error('the pop-up was blocked'); } });
        assert.throws(() => d.confirm.fire('click'), /the pop-up was blocked/);
        assert.equal(d.overlay.classList.contains('visible'), false, 'the dialog is still on screen');
        assert.equal(await d.result(), false, 'the caller is still waiting for an answer');
    });

    // Detached AS the close starts, the node never fades and Safari sends no transitionend for it; never detached,
    // every question ever asked stays in the page.
    test('the dialog’s node leaves the page half a second after it closes: not as the fade starts, and not never', async (t) => {
        t.mock.timers.enable({ apis: ['setTimeout'] });
        const d = await open({});
        let removed = 0;
        d.overlay.remove = () => { removed++; };
        d.cancel.fire('click');
        t.mock.timers.tick(499);
        assert.equal(removed, 0, 'removed before the fade could finish');
        t.mock.timers.tick(1);
        assert.equal(removed, 1, 'a closed dialog was left in the page');
    });

    /** Open the real prompt. @param {any} [opts] */
    async function openPrompt(opts = {}) {
        const { promptDialog } = await freshOverlay();
        /** @type {any} */ (global.window).matchMedia = () => ({ matches: true });
        let value = /** @type {any} */ ('pending');
        promptDialog({ message: 'Name for this design:', ...opts }).then((/** @type {any} */ v) => { value = v; });
        const overlay = /** @type {any} */ (global.document.body).children.at(-1);
        const field = findBy(overlay, (e) => e.tagName === 'INPUT');
        return {
            overlay, field, confirm: find(overlay, 'dialog-btn-confirm'), cancel: find(overlay, 'dialog-btn-cancel'),
            /** Press a key in the field; answers whether the page stopped the key's own action. */
            key: (/** @type {string} */ key) => { let stopped = false; field.fire('keydown', { key, preventDefault() { stopped = true; } }); return stopped; },
            escape: () => keydown.slice().forEach(fn => fn({ key: 'Escape', preventDefault() {} })),
            result: async () => { await microtasks(); return value; },
        };
    }

    test('promptDialog asks in a dialog with one text field: what the caller put in it, named by the title — or the message — and holding the focus', async () => {
        const d = await openPrompt({ title: 'New design', defaultValue: 'Option A', placeholder: 'e.g. Option A', maxLength: 40, confirmLabel: 'Create' });
        assert.equal(d.overlay.getAttribute('role'), 'dialog', 'a form is announced as an alert');
        assert.deepEqual([d.field.type, d.field.value, d.field.placeholder, d.field.maxLength, d.field.getAttribute('aria-label')],
            ['text', 'Option A', 'e.g. Option A', 40, 'New design']);
        assert.equal(find(d.overlay, 'dialog-input'), d.field, 'the field is not on the card, or not styled as the dialog’s');
        assert.equal(/** @type {any} */ (global.document).activeElement, d.field, 'the prompt opened with the focus somewhere other than its field');
        assert.deepEqual([d.cancel.textContent, d.confirm.textContent], ['Cancel', 'Create']);
        const bare = await openPrompt();
        assert.deepEqual([bare.field.value, bare.field.getAttribute('aria-label'), bare.confirm.textContent], ['', 'Name for this design:', 'OK'],
            'with no title the field is named by the question');
        assert.deepEqual(['placeholder' in bare.field, 'maxLength' in bare.field], [false, false], 'a limit or a hint nobody asked for');
    });

    test('promptDialog answers with the text as it stands — on its button, and on Enter in the field, which no other key does', async () => {
        const typed = await openPrompt({ defaultValue: 'Option A' });
        typed.field.value = 'Option B';
        typed.confirm.fire('click');
        assert.equal(await typed.result(), 'Option B');
        const entered = await openPrompt();
        entered.field.value = '06:00-14:00';
        assert.equal(entered.key('0'), false, 'a key that is not Enter was swallowed');
        assert.equal(await entered.result(), 'pending', 'a key that is not Enter answered the prompt');
        assert.equal(entered.key('Enter'), true);
        assert.equal(await entered.result(), '06:00-14:00', 'Enter in the field did not answer');
        const empty = await openPrompt();
        empty.confirm.fire('click');
        assert.equal(await empty.result(), '', 'an empty answer is the empty text: null means the question was not answered');
    });

    for (const [how, decline] of /** @type {Array<[string, (d: any) => void]>} */ ([
        ['Cancel', (d) => d.cancel.fire('click')],
        ['a tap on the backdrop', (d) => d.overlay.fire('click')],
        ['Escape', (d) => d.escape()],
        ['Android Back', () => pressBack()],
    ])) {
        test(`promptDialog: ${how} answers null, whatever was typed`, async () => {
            const d = await openPrompt({ defaultValue: 'Option A' });
            decline(d);
            assert.equal(await d.result(), null, `${how} handed back text nobody confirmed`);
        });
    }
});

// A LINK OUT OF THE PAGE FROM INSIDE A LIGHTBOX (18 Nov 2026)
// A notice's call to action and an About panel's page links were plain links: the next page stacked on top of the
// lightbox's own history entry, and one Back from it landed on a step of this page that nothing answered.
// `followLinkOutOf` closes the lightbox WITHOUT popping that entry and replaces it with the link's page, as the
// drawer's links replace the drawer's entry. The wiring of each caller is calendar-notices.test.mjs's and the
// browser journey e2e/calendar-notices.spec.js's and e2e/settings.spec.js's.
describe('followLinkOutOf — the link\'s page takes the lightbox\'s history entry', () => {
    function fakeOverlay() {
        const classes = new Set();
        /** @type {Record<string, Function[]>} */ const listeners = {};
        const el = {
            classList: { add: (/** @type {string} */ c) => classes.add(c), remove: (/** @type {string} */ c) => classes.delete(c), contains: (/** @type {string} */ c) => classes.has(c) },
            addEventListener: (/** @type {string} */ t, /** @type {Function} */ fn) => { (listeners[t] ??= []).push(fn); },
            removeEventListener: (/** @type {string} */ t, /** @type {Function} */ fn) => { listeners[t] = (listeners[t] ?? []).filter(f => f !== fn); },
            fade: () => (listeners.transitionend ?? []).slice().forEach(fn => fn({ target: el })),   // the overlay's OWN fade
        };
        return el;
    }
    /** @type {{ replaced: string[], assigned: string[] }} */ let went;
    /** A lightbox opened on `page` (the Calendar unless said), over `beneath` handlers already on the stack. */
    async function openOne({ beneath = /** @type {Function[]} */ ([]), page = 'https://example.test/' } = {}) {
        const mod = await freshOverlay();
        went = { replaced: [], assigned: [] };
        /** @type {any} */ (global).location = { href: page,
            replace: (/** @type {string} */ u) => { went.replaced.push(u); }, assign: (/** @type {string} */ u) => { went.assigned.push(u); } };
        /** @type {any} */ (global.window).scrollY = 0;
        /** @type {any} */ (global.window).scrollTo = () => {};
        /** @type {any} */ (global).requestAnimationFrame = (/** @type {Function} */ fn) => fn();
        /** @type {any} */ (global.document).activeElement = null;
        for (const fn of beneath) mod._pushOverlayState(fn);
        const overlay = fakeOverlay();
        let closed = 0;
        const lb = mod.createLightbox({ overlay: /** @type {any} */ (overlay), content: null, closeBtn: null, onClose: () => { closed++; } });
        lb.open();
        return { mod, lb, overlay, closedCount: () => closed };
    }
    /** A click on a link whose href attribute is `href`, resolved against the page as a browser does. */
    function click(href, { button = 0, ctrlKey = false, target = '', download = false, prevented = false } = {}) {
        const link = { href: new URL(href, 'https://example.test/').href, target,
            getAttribute: (/** @type {string} */ a) => (a === 'href' ? href : null),
            hasAttribute: (/** @type {string} */ a) => a === 'download' && download };
        const e = { target: { closest: (/** @type {string} */ sel) => (sel === 'a[href]' ? link : null) },
            button, ctrlKey, metaKey: false, shiftKey: false, altKey: false, defaultPrevented: prevented,
            preventDefault() { this.defaultPrevented = true; } };
        return e;
    }

    test('a plain click: the lightbox closes, its entry is REPLACED by the page — no Back is spent on it, and none is left', async () => {
        const below = /** @type {string[]} */ ([]);
        const { mod, lb, overlay, closedCount } = await openOne({ beneath: [() => below.push('team view')] });
        assert.equal(pushCount, 2, 'premise: the lightbox pushed its own entry above the one beneath');
        const e = click('./newlink.html');
        assert.equal(mod.followLinkOutOf(lb, /** @type {any} */ (e)), true);
        assert.equal(e.defaultPrevented, true, 'the browser\'s own push would stack the page on the lightbox\'s entry');
        assert.deepEqual(went.replaced, ['https://example.test/newlink.html'], 'the page takes the lightbox\'s entry');
        assert.deepEqual(went.assigned, []);
        assert.equal(backCount, 0, 'a history.back() before a navigation races it — the replace is what removes the entry');
        assert.equal(closedCount(), 1, 'it closes as any close does: a notice is answered by its onClose');
        assert.equal(overlay.classList.contains('open'), false);
        pressBack();                                          // the entry beneath keeps its own Back
        assert.deepEqual(below, ['team view'], 'the lightbox\'s handler was left on the stack, over the one beneath');
        overlay.fade();
    });

    test('an echo still on its way (the unsaved-work question just closed) is waited for, then the entry is replaced', async () => {
        const { mod, lb, overlay } = await openOne({ page: 'https://example.test/settings.html' });   // About's "Calendar" link
        global.history.back = () => { backCount++; };        // the dialog's echo is left to the test
        const dialog = () => {};
        mod._pushOverlayState(dialog);
        mod._clearOverlayHistory(dialog);                     // "Leave": the dialog closes, its Back is on its way
        mod.followLinkOutOf(lb, /** @type {any} */ (click('./')));
        assert.deepEqual(went.replaced, [], 'a replace now would land on the dialog\'s entry, which the traversal is about to leave');
        pressBack();                                          // the echo lands
        assert.deepEqual(went.replaced, ['https://example.test/'], 'and once it has, the page takes the lightbox\'s entry');
        overlay.fade();
    });

    test('a lightbox closed by then (Back during its fade, the card still tappable) has no entry left: the link is followed as a push', async () => {
        const { mod, lb, overlay } = await openOne();
        pressBack();                                          // Back closed it; the browser took its entry
        mod.followLinkOutOf(lb, /** @type {any} */ (click('./?again=1')));   // this page's address with a query is another page
        assert.deepEqual(went.replaced, [], 'replacing would overwrite the PAGE\'s own entry, losing it from Back');
        assert.deepEqual(went.assigned, ['https://example.test/?again=1']);
        overlay.fade();
    });

    for (const [what, e] of /** @type {Array<[string, any]>} */ ([
        ['a click for a new tab', click('./admin.html', { ctrlKey: true })],
        ['a middle-button click', click('./admin.html', { button: 1 })],
        ['a link that opens a new window', click('https://www.nationalrail.co.uk/', { target: '_blank' })],
        ['a download', click('./roster.pdf', { download: true })],
        ['mail', click('mailto:someone@example.test')],
        ['a fragment of this page', click('#top')],
        ['this same page with a fragment', click('./#huddle')],
        ['a click the page has already handled', click('./admin.html', { prevented: true })],
    ])) {
        test(`left to the browser: ${what}`, async () => {
            const { mod, lb, overlay, closedCount } = await openOne();
            const already = e.defaultPrevented;
            assert.equal(mod.followLinkOutOf(lb, e), false);
            assert.equal(e.defaultPrevented, already, 'it must not stop what the browser does with this click');
            assert.deepEqual([went.replaced, went.assigned, closedCount()], [[], [], 0]);
            lb.close(); overlay.fade();
        });
    }
});

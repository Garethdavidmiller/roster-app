// @ts-check
// @lane hygiene
// splash-watchdog.test.mjs — the RECOVERY CONDITION inside splash-watchdog.js.
//
// ── WHY THIS FILE EXISTS AT ALL ─────────────────────────────────────────────────────────────────
//
// The watchdog is the app's last line: it fires when the ES-module graph never runs, which is
// precisely when nothing else can report a fault. It had no test, and until v20.80 that was
// tolerable because its condition was one line — "is the splash still up?".
//
// It is not one line any more, and the reason is a real hole rather than a refactor. `calendar-app.js`
// dismisses the splash at module-execution time (deliberately — a locked visitor must not be trapped
// behind a loading screen), while the ACCESS DECISION resolves later and asynchronously. So the page
// can reach a state the old condition called healthy — splash gone — while showing nothing at all.
// The watchdog retired at exactly the moment the risky window opened. MEASURED with the auth restore
// held at 3s: splash down at ~700ms, the unlock card at ~3.6s.
//
// The condition is now a judgement with four inputs, and every one of its failure modes is silent in
// the same direction: too strict and the watchdog reloads a healthy page out from under somebody
// mid-read; too loose and it goes back to watching nothing. Both are invisible without assertions.
//
// splash-watchdog.js is a CLASSIC (non-module) IIFE — it cannot be imported, and nothing inside it is
// reachable from outside. So every test here evaluates the WHOLE file, as `<script defer>` does,
// against a fake page, and judges what it DID: whether it stood down, reloaded or drew its panel, and
// what the panel's Reset button removed. Until 25 Nov 2026 `pageIsUsable` and `resetApp` were sliced
// out of the source by brace-matching and run on their own — a copy, which broke on any move of code
// and could not see how the file calls them.
//
// Part of test:hygiene (no mocks).

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { APP_PAGES } from '../scripts/app-pages.mjs';

// Tests live in test/ but address files from the repository root (moved 24 Nov 2026).
const REPO_ROOT_URL = new URL('../', import.meta.url);

const ROOT = fileURLToPath(REPO_ROOT_URL);
const SRC = readFileSync(join(ROOT, 'splash-watchdog.js'), 'utf8');

/**
 * Build a fake page with the splash already gone, holding exactly what `pageIsUsable` reads.
 * @param {{ lock?: boolean|string, snapshot?: boolean, skeleton?: boolean, banner?: 'visible'|'hidden'|'absent', display?: 'filled'|'empty'|'absent' }} state
 */
function fakeDocument({ lock = false, snapshot = false, skeleton = false, banner = 'absent', display = 'absent' } = {}) {
    /** @type {Record<string, any>} */
    const byId = {};
    // A lock card is `section.cal-lock` in the slot, whatever its id (`lock` names one; true is the sign-in card's).
    const lockCard = lock ? { id: typeof lock === 'string' ? lock : 'calendarLock', tagName: 'SECTION', className: 'cal-lock' } : null;
    if (lockCard) byId[lockCard.id] = lockCard;
    // The lock slot holds ONE card at a time (calendar-lock-slot.js): the stored roster or the boot
    // skeleton, by their real ids.
    if (snapshot) byId.calendarSnapshot = { id: 'calendarSnapshot' };
    if (skeleton) byId.calendarBooting = { id: 'calendarBooting' };
    if (banner !== 'absent') {
        byId.errorBanner = { classList: { contains: (/** @type {string} */ c) => banner === 'visible' && c === 'visible' } };
    }
    if (display !== 'absent') {
        byId.calendarDisplay = { firstElementChild: display === 'filled' ? { tag: 'div' } : null };
    }
    return {
        getElementById: (/** @type {string} */ id) => byId[id] || null,
        querySelector: (/** @type {string} */ sel) => (sel === 'section.cal-lock' ? lockCard : null),
    };
}

/**
 * Is a page with the splash gone, in this state, judged usable? The whole file runs against it and its
 * window ends: a usable page stands the watchdog down (no reload), anything else is a stuck launch,
 * which spends the session's one reload. @param {Parameters<typeof fakeDocument>[0]} state
 */
function usableWith(state) {
    const page = fakeDocument(state);
    /** @type {Function[]} */ const timers = [];
    let reloads = 0;
    runWatchdog({
        document: { ...page, visibilityState: 'visible', body: { classList: { contains: () => false }, contains: () => false, appendChild() {} },
                    createElement: el, addEventListener() {}, removeEventListener() {} },
        sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
        location: { reload: () => { reloads++; } },
        setTimeout: (/** @type {Function} */ fn) => timers.push(fn),
        clearTimeout() {},
    });
    assert.equal(timers.length, 1, 'the watchdog armed no window');
    /** @type {Function} */ (timers.pop())();
    return reloads === 0;
}

/**
 * Evaluate the whole of splash-watchdog.js with these as its globals — `navigator`, `window` and
 * `caches` included, so a Node global of the same name never answers for the page's.
 * @param {Record<string, any>} globals
 */
function runWatchdog(globals) {
    const g = { navigator: {}, window: {}, caches: undefined, ...globals };
    new Function(...Object.keys(g), SRC)(...Object.values(g));
}

// ── THE WHOLE FILE, RUN AS THE BROWSER RUNS IT (7 Nov 2026, iPhone audit) ───────────────────────
//
// The conditions are judged one page at a time below. What decides WHEN they are asked is
// the file's own top level — the timer, the visibility listener and the reload flag — and that is
// where the iPhone defect was: one 20s timer from load, so a page reloaded while hidden (as every
// Calendar update is) was judged stuck the moment somebody came back to it. So this evaluates the
// whole file, exactly as `<script defer>` does, against a fake page whose clock and visibility the
// test moves by hand. Nothing in the file is restated here.

/** The element most recently given focus, across every fake page. @type {any} */
let lastFocused = null;

// The window's length and the reload flag's name, as the file USES them: one stuck launch, run to its reload.
const FIRST = launch();
const [TIMEOUT_MS] = FIRST.pending();
FIRST.fire();
const [RELOAD_KEY] = [...FIRST.store.keys()];

/** An element with the surface the watchdog touches, recording what it was given. @param {string} tag */
function el(tag) {
    /** @type {Set<string>} */ const classes = new Set();
    return {
        tag, id: '', textContent: '', type: '', disabled: false,
        /** @type {Record<string, string>} */ style: {},
        /** @type {Record<string, string>} */ attrs: {},
        /** @type {any[]} */ children: [],
        classList: { add: (/** @type {string} */ c) => classes.add(c), remove: (/** @type {string} */ c) => classes.delete(c), contains: (/** @type {string} */ c) => classes.has(c) },
        get firstChild() { return this.children[0] ?? null; },
        get firstElementChild() { return this.children[0] ?? null; },
        setAttribute(/** @type {string} */ k, /** @type {string} */ v) { this.attrs[k] = String(v); },
        appendChild(/** @type {any} */ c) { this.children.push(c); return c; },
        removeChild(/** @type {any} */ c) { this.children = this.children.filter(x => x !== c); return c; },
        /** @type {Record<string, Function[]>} */ listeners: {},
        addEventListener(/** @type {string} */ t, /** @type {Function} */ f) { (this.listeners[t] ||= []).push(f); },
        /** A press: every click listener the file added, run in order. */
        click() { for (const f of this.listeners.click ?? []) f(); },
        focus() { lastFocused = this; },
    };
}

/** Every element at or under `node`. @param {any} node @returns {any[]} */
const allUnder = (node) => [node, ...node.children.flatMap(allUnder)];

/** Every piece of text under an element. @param {any} node @returns {string} */
const textUnder = (node) => [node.textContent, ...node.children.map(textUnder)].join(' ');

/**
 * Load splash-watchdog.js into a fake Calendar and hand back the controls of its world.
 *
 * `page` is what is on screen when a window ends: `stuck` (the splash still up over nothing),
 * `blank` (splash gone, nothing rendered), `usable-under-splash` (rendered, splash never came down)
 * or `healthy` (splash gone, Calendar drawn). `store` is the tab's sessionStorage — pass the same Map
 * to two launches and they are a reload in one tab.
 * `world` is what the Reset button meets: the page's address, the service worker registrations and
 * Cache Storage (`navigator`, `location.pathname`, `window.caches`).
 * @param {{ hidden?: boolean, page?: 'stuck'|'blank'|'usable-under-splash'|'healthy', store?: Map<string, string>,
 *           world?: { navigator?: any, caches?: any, path?: string } }} [o]
 */
function launch({ hidden = false, page = 'stuck', store = new Map(), world = {} } = {}) {
    let state = page;
    let reloads = 0;
    /** @type {{ fn: Function, ms: number, live: boolean }[]} */ const timers = [];
    /** @type {Function[]} */ let onVis = [];
    // The splash as index.html draws it: hidden from a screen reader, and holding its own icon.
    const splash = el('div'); splash.id = 'splash';
    splash.setAttribute('role', 'presentation'); splash.setAttribute('aria-hidden', 'true');
    splash.appendChild(Object.assign(el('img'), { id: 'splash-icon' }));
    const display = el('div'); display.id = 'calendarDisplay';
    /** @type {any[]} */ const built = [];   // a surface the panel had to build, the splash being gone
    const splashUp = () => state === 'stuck' || state === 'usable-under-splash';
    const document = {
        visibilityState: hidden ? 'hidden' : 'visible',
        body: { classList: { contains: () => false }, contains: (/** @type {any} */ e) => e === splash && splashUp(), appendChild: (/** @type {any} */ e) => { built.push(e); } },
        getElementById(/** @type {string} */ id) {
            if (id === 'splash') return splashUp() ? splash : null;
            if (id === 'calendarDisplay') {
                display.children = (state === 'healthy' || state === 'usable-under-splash') ? [el('div')] : [];
                return display;
            }
            return null;
        },
        querySelector: () => null,
        createElement: el,
        addEventListener(/** @type {string} */ t, /** @type {Function} */ f) { if (t === 'visibilitychange') onVis.push(f); },
        removeEventListener(/** @type {string} */ t, /** @type {Function} */ f) { if (t === 'visibilitychange') onVis = onVis.filter(x => x !== f); },
    };
    const sessionStorage = {
        getItem: (/** @type {string} */ k) => (store.has(k) ? store.get(k) : null),
        setItem: (/** @type {string} */ k, /** @type {string} */ v) => { store.set(k, String(v)); },
        removeItem: (/** @type {string} */ k) => { store.delete(k); },
    };
    const location = { pathname: world.path ?? '/roster-app/index.html', reload: () => { reloads++; } };
    const setTimeout = (/** @type {Function} */ fn, /** @type {number} */ ms) => { timers.push({ fn, ms, live: true }); return timers.length; };
    const clearTimeout = (/** @type {number} */ id) => { if (timers[id - 1]) timers[id - 1].live = false; };
    runWatchdog({ document, sessionStorage, location, setTimeout, clearTimeout,
        navigator: world.navigator ?? {}, window: world.caches ? { caches: world.caches } : {}, caches: world.caches });
    const live = () => timers.filter(t => t.live);
    return {
        store,
        reloads: () => reloads,
        /** The recovery panel is up: a splash surface, re-roled and carrying its title. */
        panel: () => [splash, ...built].some(s => s.attrs.role === 'alertdialog' && /couldn.t finish loading/.test(textUnder(s))),
        /** The surface the panel was drawn on, or null. */
        panelEl: () => [splash, ...built].find(s => s.attrs.role === 'alertdialog') ?? null,
        /** The surfaces the panel had to build, the splash being gone. */
        built: () => built,
        /** The delays of the windows still running. */
        pending: () => live().map(t => t.ms),
        /** Every window ever started, ended or not. */
        armed: () => timers.length,
        /** End the running window now — the timer firing. */
        fire() {
            const t = live().pop();
            assert.ok(t, 'no window is running — the watchdog armed nothing');
            t.live = false;
            t.fn();
        },
        /** The member switches away (`away`) or comes back (`back`); `silently` moves no event. */
        look(/** @type {'away'|'back'} */ dir, { silently = false } = {}) {
            document.visibilityState = dir === 'away' ? 'hidden' : 'visible';
            if (!silently) for (const f of [...onVis]) f();
        },
        /** What the Calendar has drawn by now. @param {typeof page} s */
        setPage(s) { state = s; },
    };
}

describe('pageIsUsable — what counts as a working page', () => {
    test('a rendered Calendar is usable', () => {
        assert.equal(usableWith({ display: 'filled' }), true);
    });

    test('an unlock / sign-in card is usable — there is a next step on it', () => {
        // The member sign-in card (v20.79; the retired PIN card had it too) carries this id. It is not a happy
        // outcome, but it is a page the member can act on: reloading over it would be wrong.
        assert.equal(usableWith({ lock: true }), true);
        // …and the card saying the sign-in form could not load, whose id is its own (whole-app review, 24 Nov 2026):
        // an id list missed it, so a working card was reloaded and then covered by the recovery panel.
        assert.equal(usableWith({ lock: 'calendarSignInUnavailable' }), true, 'the sign-in-unavailable card');
    });

    test("the member's own stored roster is usable — it is their shifts, labelled", () => {
        // `calendarSnapshot`, painted before the access decision (CALENDAR_DATA.md 17). Not counting
        // it meant a stored roster still up at 20s was reloaded once and then covered by the
        // recovery panel — the watchdog took away the one thing on screen worth having.
        assert.equal(usableWith({ snapshot: true }), true);
        assert.equal(usableWith({ snapshot: true, display: 'empty' }), true,
            'the empty live container beside it must not outvote it');
    });

    test('a VISIBLE error banner is usable — the app ran and is reporting', () => {
        // calendar-app.js's own catch. Reloading here would destroy the only message on screen.
        assert.equal(usableWith({ banner: 'visible' }), true);
    });

    test('an error banner that is PRESENT but not visible is NOT usable', () => {
        // The banner is static markup in index.html — it exists on every load. Treating its mere
        // presence as a working page would disable the watchdog on every single launch, which is
        // the failure mode nobody would ever notice.
        assert.equal(usableWith({ banner: 'hidden' }), false);
    });

    test('an EMPTY calendar container is NOT usable — this is the blank page (v20.80)', () => {
        // `#calendarDisplay` is static markup too, so existence proves nothing. The whole hole this
        // guard was opened for is a page that has all its containers and none of its content.
        assert.equal(usableWith({ display: 'empty' }), false);
    });

    test('nothing at all is NOT usable', () => {
        assert.equal(usableWith({}), false);
    });

    test('the boot SKELETON does not count as usable', () => {
        // At 20s a skeleton is a load that failed, not one in progress — the bounds inside
        // `resolveAccess` cap the decision far below that. The check reads specific ids and never
        // asks "is anything on the page", which is what keeps this true without a rule for it.
        assert.equal(usableWith({ skeleton: true, display: 'empty' }), false);
    });
});

describe('the watchdog stands down on the RIGHT condition', () => {
    // The regression this file exists for: before v20.80 the guard was a bare early return on the splash
    // (`if (!splash || … || splash.classList.contains('hidden')) return;`), which retired the watchdog at the
    // moment the blank window opened. It must be "splash gone AND something usable"; the cases below RUN the
    // file over a blank page, an empty calendar and nothing at all, and each fails on a splash-only guard.
    test('a splash that has gone over a BLANK page is still judged stuck — run, not read', () => {
        const w = launch({ page: 'blank' });
        w.fire();
        assert.equal(w.reloads(), 1, 'the blank window after the splash is the hole v20.80 closed');
    });

    test('and a usable page under a splash that never came down is stuck too', () => {
        const w = launch({ page: 'usable-under-splash' });
        w.fire();
        assert.equal(w.reloads(), 1, 'a splash still up hides whatever is underneath it');
    });

    test('the panel is an alertdialog a screen reader can NAME, and focus moves into it', () => {
        // The role was switched on an element that had been on the page all along, with no name and
        // no focus move — the case least likely to be announced, at the one moment the app has
        // nothing else to offer. Both surfaces: the splash reused, and one built where it had gone.
        for (const page of /** @type {const} */ (['stuck', 'blank'])) {
            const w = launch({ page, store: new Map([[RELOAD_KEY, '1']]) });   // its one reload spent
            lastFocused = null;
            w.fire();
            const dlg = w.panelEl();
            assert.ok(dlg, `${page}: no recovery panel`);
            const byId = (/** @type {string} */ id) => allUnder(dlg).find(n => n.id === id);
            assert.match(textUnder(byId(dlg.attrs['aria-labelledby']) ?? el('none')), /couldn.t finish loading/,
                `${page}: the dialog is not named from its title`);
            assert.match(textUnder(byId(dlg.attrs['aria-describedby']) ?? el('none')), /didn.t load/,
                `${page}: the dialog is not described by its explanation`);
            assert.equal(dlg.attrs['aria-modal'], 'true');
            assert.equal(dlg.attrs['aria-hidden'], 'false', `${page}: the dialog is still hidden from a screen reader, as the splash was`);
            assert.equal(allUnder(dlg).some(n => n.id === 'splash-icon'), false, `${page}: the splash's own icon was left under the panel`);
            assert.equal(lastFocused?.textContent, 'Reload', `${page}: focus did not move to the dialog's first action`);
            assert.ok(allUnder(dlg).includes(lastFocused), `${page}: the focused control is not inside the dialog`);
        }
    });

    test('the recovery panel can be built where the splash has already gone', () => {
        // The other half: the blank-page case has no splash left to overwrite, so `showRecovery`
        // has to create its own surface. Without this the new condition would detect the fault and
        // then have nowhere to report it — and the surface must cover the screen, because what is
        // under it is a layout that did not finish.
        const w = launch({ page: 'blank', store: new Map([[RELOAD_KEY, '1']]) });
        w.fire();
        const [surface] = w.built();
        assert.ok(surface, 'showRecovery built no surface of its own');
        assert.equal(w.panelEl(), surface, 'the panel was not drawn on the surface it built');
        assert.match(surface.style.cssText ?? '', /position:fixed;inset:0/,
            'the built surface is not full-screen — it would render into a broken layout');
    });
});

// ── A WINDOW IS 20 SECONDS OF THE PAGE BEING SEEN (7 Nov 2026, iPhone audit) ─────────────────────
//
// The Calendar takes its splash down in a requestAnimationFrame, and a hidden page runs none — so a
// page reloaded while hidden (every Calendar update is, on purpose) cannot look healthy until it is
// looked at. Judged on a timer from load, a member coming back more than 20s later met a reload they
// had not asked for, or, with the tab's one reload already spent, a flash of "couldn't finish
// loading" over a page that was fine. Both directions are asserted: a hidden page is never judged,
// and a page stuck in plain view still gets its one reload and then the panel.
describe('the watch — only a page that has been SEEN for a whole window is judged stuck', () => {
    test('guard the guard — a launch arms one window, of ten seconds or more, and a stuck one records its reload', () => {
        assert.ok(TIMEOUT_MS >= 10_000, `the window is ${TIMEOUT_MS} ms — a slow start would be judged stuck`);
        assert.ok(RELOAD_KEY, 'a stuck launch reloaded without recording it');
        assert.deepEqual(launch().pending(), [TIMEOUT_MS]);
    });

    test('a page HIDDEN when its window ends is not judged — no reload, no panel, no flag', () => {
        const w = launch({ page: 'stuck' });
        w.look('away');
        w.fire();
        assert.equal(w.reloads(), 0, 'reloaded a page nobody could see, and so could not have finished');
        assert.equal(w.panel(), false);
        assert.equal(w.store.has(RELOAD_KEY), false, 'a reload was spent on a page that was never judged');
        assert.deepEqual(w.pending(), [], 'and nothing is timed while nobody is looking');
    });

    test('a page hidden with NO event at all is still not judged — the state is read when the window ends', () => {
        // The listener is not the only witness: a window that ends on a hidden page is not judged
        // whether or not anything announced the look away.
        const w = launch({ page: 'stuck' });
        w.look('away', { silently: true });
        w.fire();
        assert.equal(w.reloads(), 0, 'reloaded a hidden page because no visibilitychange had said so');
        assert.equal(w.panel(), false);
        // …and the look back still starts its window: nothing announced the look away, so only the window's own
        // end knows the page is owed one.
        w.look('back');
        assert.deepEqual(w.pending(), [TIMEOUT_MS], 'a page that came back after an unannounced look away was never watched again');
    });

    test('a page that LOADED hidden and is looked at before its window ends gets a window from that look', () => {
        // `reloadWhileHidden` again, with the member back inside 20 seconds: the window from load began out of
        // sight, so its end would judge a page that has been seen for only part of it.
        const w = launch({ page: 'stuck', hidden: true });
        w.look('back');
        assert.equal(w.armed(), 2, 'the window from a hidden load was left to judge a page seen for part of it');
        assert.deepEqual(w.pending(), [TIMEOUT_MS]);
    });

    test('looking again starts a FRESH window from that moment, and a page still stuck at its end is judged', () => {
        const w = launch({ page: 'stuck' });
        w.look('away');
        w.fire();
        w.look('back');
        assert.deepEqual(w.pending(), [TIMEOUT_MS], 'the window runs from the return, not from load');
        w.fire();
        assert.equal(w.reloads(), 1, 'a page stuck in plain view after its fresh window is still recovered');
    });

    test('an update that reloaded the page WHILE HIDDEN is found healthy once it is looked at', () => {
        // The reported case: `reloadWhileHidden` loads the Calendar out of sight, its splash cannot
        // come down until a frame runs, and the member returns minutes later.
        const w = launch({ page: 'stuck', hidden: true });
        w.fire();                       // the window ends with the splash still up — no frame has run
        assert.equal(w.reloads(), 0);
        w.setPage('healthy');           // the first frame after the return takes the splash down
        w.look('back');
        w.fire();
        assert.equal(w.reloads(), 0, 'a healthy page was reloaded out from under the member');
        assert.equal(w.panel(), false, 'the recovery panel flashed over a page that was fine');
        assert.deepEqual(w.pending(), [], 'and the watch has stood down');
    });

    test('a look away DURING the window, back before its end, restarts the window from the return', () => {
        const w = launch({ page: 'stuck' });
        w.look('away');
        w.look('back');
        assert.equal(w.armed(), 2, 'the return did not start a window of its own');
        assert.deepEqual(w.pending(), [TIMEOUT_MS], 'and the window from load was not left running beside it');
    });

    test('a window that ends in view after a look away with no event for the return still starts again', () => {
        // A frozen page resumed: its overdue timer can run before the queued visibilitychange does,
        // with the state already reading visible. It was hidden during the window, so it is not judged.
        const w = launch({ page: 'stuck' });
        w.look('away');
        w.look('back', { silently: true });
        w.fire();
        assert.equal(w.reloads(), 0, 'judged a window the page spent partly out of sight');
        assert.deepEqual(w.pending(), [TIMEOUT_MS], 'a fresh window runs from now instead');
    });

    test('a healthy check gives the reload back — one reload per STUCK launch, not one per tab', () => {
        const store = new Map([[RELOAD_KEY, '1']]);   // an earlier stuck launch in this tab spent it
        const healthy = launch({ page: 'healthy', store });
        healthy.fire();
        assert.equal(store.has(RELOAD_KEY), false, 'the flag outlived a healthy load, so the next stuck launch gets no reload');
        assert.deepEqual(healthy.pending(), [], 'and the watch stands down');
        const next = launch({ page: 'stuck', store });   // a later launch in the same tab, stuck
        next.fire();
        assert.equal(next.reloads(), 1, 'the later stuck launch was sent straight to the panel');
    });

    test('a healthy page is taken as healthy while hidden too — only the STUCK verdict waits', () => {
        const store = new Map([[RELOAD_KEY, '1']]);
        const w = launch({ page: 'healthy', hidden: true, store });
        w.fire();
        assert.equal(store.has(RELOAD_KEY), false);
        assert.deepEqual(w.pending(), [], 'a healthy page waited for a look it did not need');
    });

    test('a page stuck in plain view gets exactly ONE reload, and then the panel', () => {
        const store = new Map();
        const first = launch({ page: 'stuck', store });
        first.fire();
        assert.equal(first.reloads(), 1);
        assert.equal(first.panel(), false, 'the panel came before the reload that might have fixed it');
        assert.deepEqual(first.pending(), []);
        const second = launch({ page: 'stuck', store });   // the reload came back stuck
        second.fire();
        assert.equal(second.reloads(), 0, 'a second automatic reload — the loop the flag exists to stop');
        assert.equal(second.panel(), true, 'a launch still stuck after its reload was left with no way out');
        // The verdict ends the watch. Left running, a look away and back started a window whose end drew the
        // panel again from nothing — over a Reset already under way.
        for (const w of [first, second]) {
            w.look('away');
            w.look('back');
            assert.deepEqual(w.pending(), [], 'a page already judged stuck was put back on watch');
        }
    });

    test('where the browser will not store the flag (private browsing), there is no automatic reload to loop on: the panel at once', () => {
        const refuses = /** @type {any} */ ({ has() { throw new DOMException('refused', 'SecurityError'); }, set() { throw new DOMException('refused', 'SecurityError'); } });
        const w = launch({ page: 'stuck', store: refuses });
        w.fire();
        assert.deepEqual([w.reloads(), w.panel()], [0, true], 'nothing remembers the reload, so every launch would reload again');
    });

    test('the panel\'s Reload button reloads the page', () => {
        const w = launch({ page: 'stuck', store: new Map([[RELOAD_KEY, '1']]) });
        w.fire();
        const button = allUnder(w.panelEl() ?? el('none')).find(n => n.textContent === 'Reload');
        assert.ok(button, 'the recovery panel has no Reload button');
        assert.equal(w.reloads(), 0, 'premise: the panel itself reloaded nothing');
        button.click();
        assert.equal(w.reloads(), 1, 'the one action the panel offers first does nothing');
    });
});

// ── EVERY PAGE BUT THE CALENDAR (owner, 25 Dec 2026) ────────────────────────────────────────────
//
// Audit of v31.01: a phone that had saved part of a release opened Pay just after the next, its files did not fit together,
// and no script ran. The page looked right, said "No entries saved" and kept nothing typed. Only the Calendar watched itself.
describe('a page behind the loading sheet — judged once, as it finishes loading', () => {
    /** @typedef {{ state: string }} Worker */
    /**
     * One load of such a page. `drawn`: its own script ran. `sw`: the worker in charge, and what its update check finds.
     * @param {{ drawn?: boolean, store?: Map<string, string>, sw?: { reg?: any, update?: () => Promise<any> }|null }} [o]
     */
    function open({ drawn = false, store = new Map(), sw = null } = {}) {
        let reloads = 0;
        /** @type {Record<string, Function[]>} */ const on = {};
        /** @type {{ fn: Function, ms: number }[]} */ const timers = [];
        /** @type {any[]} */ const built = [];
        const listen = (/** @type {string} */ t, /** @type {Function} */ f) => { (on[t] ||= []).push(f); };
        const document = { visibilityState: 'visible', documentElement: { classList: { contains: (/** @type {string} */ c) => drawn && c === 'page-drawn' } },
            body: { classList: { contains: (/** @type {string} */ c) => c === 'page-waits' }, contains: () => false, appendChild: (/** @type {any} */ e) => { built.push(e); } },
            getElementById: () => null, querySelector: () => null, createElement: el, addEventListener: listen, removeEventListener() {} };
        runWatchdog({ document, window: { addEventListener: listen }, location: { pathname: '/paycalc.html', reload: () => { reloads++; } },
            sessionStorage: { getItem: (/** @type {string} */ k) => store.get(k) ?? null, setItem: (/** @type {string} */ k, /** @type {string} */ v) => { store.set(k, v); }, removeItem: (/** @type {string} */ k) => { store.delete(k); } },
            setTimeout: (/** @type {Function} */ fn, /** @type {number} */ ms) => timers.push({ fn, ms }), clearTimeout() {},
            navigator: sw ? { serviceWorker: { controller: {}, addEventListener: listen,
                getRegistration: async () => ({ update: sw.update ?? (async () => {}), ...sw.reg }) } } : {} });
        const settle = async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); };
        return { store, timers, reloads: () => reloads, panel: () => built[0] ?? null,
            finishes: async () => { for (const f of on.load ?? []) f(); await settle(); },
            takesOver: async () => { for (const f of on.controllerchange ?? []) f(); await settle(); } };
    }

    test('a page whose script ran is left alone, and gives the tab its reload back', async () => {
        const w = open({ drawn: true, store: new Map([[RELOAD_KEY, '1']]) });
        await w.finishes();
        assert.deepEqual([w.reloads(), w.panel(), w.store.has(RELOAD_KEY)], [0, null, false]);
    });

    test('nothing is timed before it finishes loading: a slow connection is never reloaded', () => {
        const w = open();
        assert.deepEqual([w.timers, w.reloads()], [[], 0]);
    });

    test('a page whose script never ran reloads itself once, and still stuck after that says so, at once', async () => {
        const store = new Map();
        const first = open({ store });
        await first.finishes();
        assert.deepEqual([first.reloads(), first.panel()], [1, null]);
        const second = open({ store });
        lastFocused = null;
        await second.finishes();
        assert.equal(second.reloads(), 0, 'a second automatic reload — the loop the flag exists to stop');
        assert.match(textUnder(second.panel() ?? el('none')), /couldn.t finish loading/);
        assert.equal(lastFocused?.textContent, 'Reload');
        // The sheet hides a page's own parts for three seconds, and a hidden button cannot take focus.
        assert.match(second.panel().style.cssText, /visibility:visible;animation:none/);
    });

    test('a new release on its way takes over first, or the reload would load the same mixture again', async () => {
        for (const reg of [{ installing: {} }, { waiting: {} }, { active: { state: 'activating' } }]) {
            const w = open({ sw: { reg } });
            await w.finishes();
            assert.equal(w.reloads(), 0, `${Object.keys(reg)[0]}: reloaded onto the release that is leaving`);
            await w.takesOver();
            assert.equal(w.reloads(), 1);
        }
    });

    test('nothing newer, no connection, or no answer: it reloads anyway, once', async () => {
        const none = open({ sw: { reg: { active: { state: 'activated' } } } });
        await none.finishes();
        assert.equal(none.reloads(), 1, 'nothing newer');
        const offline = open({ sw: { update: async () => { throw new TypeError('offline'); } } });
        await offline.finishes();
        assert.equal(offline.reloads(), 1, 'offline');
        const silent = open({ sw: { update: () => new Promise(() => {}) } });
        await silent.finishes();
        assert.equal(silent.reloads(), 0, 'premise');
        assert.deepEqual(silent.timers.map(t => t.ms), [8000]);
        silent.timers[0].fn();
        await silent.takesOver();
        assert.equal(silent.reloads(), 1, 'the bound, then a late worker');
    });

    test('every app page loads it, as a classic script before its own: it runs when no module can', () => {
        for (const { file, id } of APP_PAGES) {
            const html = readFileSync(new URL(file, REPO_ROOT_URL), 'utf8'), at = html.indexOf('<script defer src="./splash-watchdog.js"></script>');
            assert.ok(at > 0 && at < html.indexOf('</head>'), `${file} does not load it in its head`);
            // The Calendar is watched by its splash; every other page must be one that marks itself drawn.
            assert.equal(/<body[^>]*\bpage-waits\b/.test(html), id !== 'calendar', `${file}: body.page-waits`);
        }
    });
});

// ── THE RESET'S BLAST RADIUS (v21.86) ───────────────────────────────────────────────────────────
//
// "Reset app" used to unregister EVERY service worker registration on the origin and delete EVERY
// Cache Storage entry. On a dedicated origin that is merely blunt. The GitHub Pages mirror is not
// one — `garethdavidmiller.github.io` can host any number of other pages — so a member tapping
// Reset there would take out an unrelated app's offline data, with no warning and no way back.
//
// The scoping introduces a DRIFT RISK that nothing else in the repo can see: the cache filter is a
// string prefix, and the caches it must match are named in service-worker.js. Rename them and Reset
// silently stops clearing anything, which presents as "the reset button does nothing" on precisely
// the broken device that needed it.
describe('Reset app clears THIS app, and still clears it', () => {
    const SW = readFileSync(new URL('./service-worker.js', REPO_ROOT_URL), 'utf8');

    /**
     * A stuck launch whose one reload is spent, so the recovery panel is up; then its Reset button,
     * pressed. Reports which registrations were unregistered and which caches deleted, read after the
     * microtask queue has drained — the reset returns nothing, it ends in a reload. Its 4-second
     * fallback reload is only queued on the fake clock; `w.fire()` runs it.
     * `noWorkers`: a browser with no service workers at all. `cacheKeys`: Cache Storage's own answer, to hold back.
     * @param {{ path?: string, regs?: {scope: string, script?: string|null, slot?: string, url?: string}[], cacheNames?: string[],
     *           noWorkers?: boolean, cacheKeys?: () => Promise<string[]> }} world
     */
    async function pressReset({ path = '/roster-app/index.html', regs = [], cacheNames, noWorkers = false, cacheKeys }) {
        /** @type {string[]} */ const unregistered = [];
        /** @type {string[]} */ const deleted = [];
        const navigator = {
            serviceWorker: {
                getRegistrations: async () => regs.map(r => {
                    const scriptURL = r.url ?? 'https://x.invalid' + (r.script ?? '/roster-app/service-worker.js');
                    const worker = r.script === null ? null : { scriptURL };
                    return {
                        scope: 'https://x.invalid' + r.scope,
                        active: (r.slot ?? 'active') === 'active' ? worker : null,
                        waiting: r.slot === 'waiting' ? worker : null,
                        installing: r.slot === 'installing' ? worker : null,
                        unregister: async () => { unregistered.push(r.scope + '@' + (r.url ?? r.script ?? '/roster-app/service-worker.js')); },
                    };
                }),
            },
        };
        const caches = cacheNames && { keys: cacheKeys ?? (async () => [...cacheNames]), delete: async (/** @type {string} */ k) => { deleted.push(k); return true; } };
        const w = launch({ page: 'stuck', store: new Map([[RELOAD_KEY, '1']]), world: { navigator: noWorkers ? {} : navigator, caches, path } });
        w.fire();
        const button = allUnder(w.panelEl() ?? el('none')).find(n => /^Still stuck\?/.test(n.textContent));
        assert.ok(button, 'the recovery panel has no Reset button');
        button.click();
        for (let i = 0; i < 8; i++) await Promise.resolve();
        return { unregistered, deleted, reloads: w.reloads(), w, button };
    }
    /** @param {Parameters<typeof pressReset>[0]} world */
    const reset = async (world) => (await pressReset(world)).unregistered;

    test('the caches it clears are the ones the service worker names, and no one else\'s', async () => {
        // Both cache names the SW creates: the versioned app cache and the SDK cache, each read off the
        // SW's own declaration with an example version on the end.
        const ours = ['CACHE_NAME', 'SDK_CACHE_NAME'].map(decl => {
            const name = SW.match(new RegExp('const ' + decl + '\\s*=\\s*`([^`$]*)'))?.[1];
            assert.ok(name, `${decl} not found in service-worker.js`);
            return name + '1.0';
        });
        // `other-myb-roster-v1` holds our prefix in the MIDDLE: only a filter that matches anywhere in the name takes it
        // (review, 25 Nov 2026 — without it, `indexOf(…) !== -1` in place of `=== 0` passed this test).
        const theirs = ['other-app-v3', 'workbox-precache-v2', 'roster-myb-v1', 'other-myb-roster-v1'];
        const { deleted, reloads } = await pressReset({ cacheNames: [...theirs, ...ours] });
        assert.deepEqual(deleted, ours,
            'the reset leaves a cache the SW names in place and appears to do nothing, or takes another app\'s');
        assert.equal(reloads, 1, 'the reset ends in exactly one reload');
    });

    // ── RESET ALWAYS ENDS IN ONE RELOAD (test audit, 22 Dec 2026) ───────────────────────────────
    // The state Reset is for is storage that has wedged, and a cache call that never answers is that state:
    // `Promise.all` then never settles, so only the 4-second timer gets the member out of "Resetting…". With the
    // timer deleted, or the once-only guard, or the press's own two lines, every test here passed.
    test('a reset whose cache work never answers still reloads, four seconds on — once, whatever answers later', async () => {
        /** @type {(names: string[]) => void} */ let answer = () => {};
        const r = await pressReset({ cacheNames: ['myb-roster-v1.0'], cacheKeys: () => new Promise(res => { answer = res; }) });
        assert.equal(r.reloads, 0, 'premise: the cache work is still out, so nothing has reloaded yet');
        assert.equal(r.button.disabled, true, 'Reset can be pressed again while it runs');
        assert.equal(r.button.textContent, 'Resetting…', 'the button does not say the reset has started');
        assert.deepEqual(r.w.pending(), [4000], 'no fallback is waiting: a cache call that hangs leaves the button on "Resetting…" for good');
        r.w.fire();
        assert.equal(r.w.reloads(), 1, 'the fallback did not reload');
        assert.equal(r.w.store.has(RELOAD_KEY), false, 'the fresh start came back with its one automatic reload already spent');
        answer(['myb-roster-v1.0']);
        for (let i = 0; i < 8; i++) await Promise.resolve();
        assert.equal(r.w.reloads(), 1, 'the cache work answering late reloaded the page a second time');
    });

    test('a reset that finishes clears the reload guard, so the fresh start gets its own automatic reload', async () => {
        const r = await pressReset({ cacheNames: ['myb-roster-v1.0'] });
        assert.equal(r.reloads, 1, 'premise: the reset finished');
        assert.equal(r.w.store.has(RELOAD_KEY), false);
        r.w.fire();   // the fallback, late
        assert.equal(r.w.reloads(), 1, 'the fallback reloaded a page the reset had already reloaded');
    });

    test('a browser with no service workers still has its caches cleared, and reloads', async () => {
        const r = await pressReset({ noWorkers: true, cacheNames: ['myb-roster-v1.0', 'other-app-v3'] });
        assert.deepEqual(r.deleted, ['myb-roster-v1.0']);
        assert.equal(r.reloads, 1);
    });

    // ── THE SW FILTER IS RUN, NOT READ ──────────────────────────────────────────────────────────
    // These three used to assert on the SOURCE — that it called `getRegistrations`, that it had a
    // `.filter(`, that it mentioned `r.scope`. Every one of them passed against the bug an external
    // review found: the filter asked whether a registration's scope was a PREFIX of our directory,
    // and a root-scoped worker belonging to a different app on the Pages origin is a prefix of
    // everything. So the reset unregistered it — which is precisely what the filter was added to
    // stop. A test that reads the code can only confirm the author's intention; it cannot see the
    // set that comes out. This one runs the real function over a real registration list.

    test('another app\'s ROOT-scoped worker survives — the case a scope prefix could not see', async () => {
        // `/` is a prefix of `/roster-app/` by definition, so the old rule swept it. On the Pages
        // mirror that is somebody else's offline data, deleted with no warning and no way back.
        const gone = await reset({ regs: [
            { scope: '/', script: '/sw.js' },
            { scope: '/roster-app/', script: '/roster-app/service-worker.js' },
        ]});
        assert.deepEqual(gone, ['/roster-app/@/roster-app/service-worker.js'],
            "only this app's own worker may be unregistered");
    });

    test('and OUR worker is still removed — a filter that removes nothing is not a fix', async () => {
        const gone = await reset({ regs: [{ scope: '/roster-app/', script: '/roster-app/service-worker.js' }] });
        assert.equal(gone.length, 1);
    });

    test('at the app\'s own address, the root, OUR worker is /service-worker.js — the folder is read from where the page is', async () => {
        // Every case above stands on the Pages mirror's `/roster-app/`. The address staff are sent to serves the
        // app from the root, where the script this app registers is `/service-worker.js`: with the mirror's folder
        // written into the filter, Reset there unregistered nothing and every test here passed (test audit, 22 Dec 2026).
        for (const path of ['/', '/index.html']) {
            const gone = await reset({ path, regs: [
                { scope: '/', script: '/service-worker.js' },
                { scope: '/roster-app/', script: '/roster-app/service-worker.js' },
            ] });
            assert.deepEqual(gone, ['/@/service-worker.js'], `at ${path}`);
        }
    });

    test('it is found wherever it sits in the lifecycle', async () => {
        // A registration mid-update has its new worker in `waiting` or `installing` and nothing in
        // `active`. Consulting only `active` would leave the broken registration in place on the
        // one page state most likely to have prompted the reset.
        for (const slot of ['active', 'waiting', 'installing']) {
            const gone = await reset({ regs: [{ scope: '/roster-app/', slot }] });
            assert.equal(gone.length, 1, `a ${slot} worker was not recognised as ours`);
        }
    });

    test('a registration with no worker at all is left alone', async () => {
        // Nothing identifies it, and the filter fails towards doing LESS — the right way round for
        // a destructive action. The cost is a reset that occasionally under-clears; the alternative
        // is deleting somebody else's data.
        const gone = await reset({ regs: [{ scope: '/roster-app/', script: null }] });
        assert.deepEqual(gone, []);
    });

    test('a sibling app in a NEIGHBOURING directory is untouched', async () => {
        const gone = await reset({ regs: [
            { scope: '/other-app/', script: '/other-app/service-worker.js' },
            { scope: '/roster-app-two/', script: '/roster-app-two/service-worker.js' },
        ]});
        assert.deepEqual(gone, []);
    });

    test('a worker whose script address cannot be read is skipped, not swept', async () => {
        // The direction of the filter's failure: what cannot be identified is left alone.
        // Beside one of OURS, which must still go (review, 25 Nov 2026): alone, a filter whose unreadable entry threw and
        // ended the whole sweep removed nothing either, and passed as "skipped".
        const gone = await reset({ regs: [
            { scope: '/roster-app/', url: 'not a url' },
            { scope: '/roster-app/', script: '/roster-app/service-worker.js' },
        ] });
        assert.deepEqual(gone, ['/roster-app/@/roster-app/service-worker.js'],
            'an unparseable script URL must be skipped, not swept — and must not stop our own worker being swept');
    });
});

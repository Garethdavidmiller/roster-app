// @lane unit
/**
 * install-route.test.mjs — installRoute() against the REAL install-prompt.js, under a fake window.
 * Run: node --test --experimental-test-module-mocks test/install-route.test.mjs   (part of `npm run test:unit`)
 *
 * WHY THIS EXISTS (v24.96, the 72-hour review). calendar-notices.test.mjs replaces the whole of
 * install-prompt.js with a mock, so its install-notice matrix proves what the notice DOES with a route
 * and nothing about how the route is DECIDED — and its decisive guard, `isStandalonePWA()` (no notice
 * inside the installed app), had no test anywhere: deleting it left every suite green. This file imports
 * the real module under a window it controls, fires the browser's offer at it, and pins the guard where
 * it lives. (Its Pages-mirror guard went with the mirror: from 18 Dec 2026 mirror-gate.js sends every
 * device there to moved.html before the Calendar loads.)
 */
import { test, describe, mock, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

/** Where every test starts. Reset before each one rather than put back on each test's last line
 *  (test audit, 7 Nov 2026): a failed assertion skipped the put-back and ran the next test on the
 *  wrong browser, so one real failure arrived looking like several. */
const DEFAULTS = Object.freeze({ coarse: true, standalone: false, ios: false });
/** The knobs the module reads, changed per test through getters so the module sees them live. */
const browser = { ...DEFAULTS };
beforeEach(() => { Object.assign(browser, DEFAULTS); });
/** @type {Record<string, Function[]>} */
const listeners = {};
function installFakeBrowser() {
    const win = {
        matchMedia: (/** @type {string} */ q) => ({ matches: q.includes('standalone') ? browser.standalone : q.includes('coarse') ? browser.coarse : false }),
        navigator: { standalone: false },
        addEventListener: (/** @type {string} */ t, /** @type {Function} */ fn) => { (listeners[t] ??= []).push(fn); },
        removeEventListener() {},
    };
    globalThis.window = /** @type {any} */ (win);
    // navigator is a read-only Node global — redefined, not assigned (as notif.test.mjs does).
    Object.defineProperty(globalThis, 'navigator', { configurable: true, writable: true, value: { platform: 'Linux', maxTouchPoints: 1 } });
    const el = () => ({ hidden: false, style: {}, textContent: '', addEventListener() {} });
    globalThis.document = /** @type {any} */ ({ getElementById: () => el() });
    globalThis.getComputedStyle = /** @type {any} */ (() => ({ getPropertyValue: () => '1' }));   // the strip "can be seen"
    globalThis.localStorage = /** @type {any} */ ({ getItem: () => null, setItem() {}, removeItem() {} });
}
installFakeBrowser();
// notif.js imports firebase-client.js, which loads the Firebase SDK from gstatic — not importable in
// Node. install-prompt.js takes two platform reads from it, each answered from the same knobs. The
// guard this file pins is the CALL in install-prompt.js (deleting it still fails here); the reads
// themselves are notif.js's, and notif.test.mjs pins those.
mock.module('../notif.js', { namedExports: {
    isIOS: () => browser.ios,
    isStandalonePWA: () => browser.standalone,
} });
const { installRoute, initInstallPrompt, promptInstall, yieldToInstallNotice, releaseInstallNoticeYield, installNoticeHasTheVisit } = await import('../install-prompt.js');

/**
 * Fire the browser's install offer at the module, as Chrome does, wiring the strip first if no test
 * has. The held offer is module state, so a test that needs one makes its own: the last test below
 * used to borrow the offer the one before it fired, and run alone it read 'menu' (test audit,
 * 7 Nov 2026).
 */
function offerInstall() {
    if (!listeners.beforeinstallprompt?.length) initInstallPrompt({ accessReady: Promise.resolve(), getAccessType: () => 'named' });
    const fire = listeners.beforeinstallprompt?.at(-1);
    assert.ok(fire, 'guard: the strip must be listening for the offer');
    fire({ preventDefault() {}, prompt: async () => {}, userChoice: Promise.resolve({ outcome: 'dismissed' }) });
}

describe('installRoute(): where the install notice may ask, and how', () => {
    test('a fine pointer (a desktop) gets no route: Chrome\'s own offer is left alone there', () => {
        browser.coarse = false;
        assert.equal(installRoute(), null);
    });

    test('a phone browser with no offer: the menu on Android, Share on iOS', () => {
        assert.deepEqual(installRoute(), { how: 'menu' });
        browser.ios = true;
        assert.deepEqual(installRoute(), { how: 'ios' });
    });

    test('once the browser has offered, the route is that offer', () => {
        initInstallPrompt({ accessReady: Promise.resolve(), getAccessType: () => 'named' });
        assert.equal(listeners.beforeinstallprompt?.length, 1, 'the strip listens for the browser\'s offer');
        let prevented = 0;
        listeners.beforeinstallprompt[0]({ preventDefault() { prevented += 1; }, prompt: async () => {}, userChoice: Promise.resolve({ outcome: 'dismissed' }) });
        assert.equal(prevented, 1, 'the offer is held, not let through as Chrome\'s mini-infobar');
        assert.deepEqual(installRoute(), { how: 'prompt' }, 'one tap through the held offer');
    });

    test('the installed-app guard still wins over a held offer', () => {
        offerInstall();
        browser.standalone = true;
        assert.equal(installRoute(), null);
        browser.standalone = false;
        assert.equal(installRoute()?.how, 'prompt', 'and the offer is still held afterwards');
    });
});

describe('the strip, once answered, stays answered for the visit (cal-docs-9, whole-app review 10 Nov 2026)', () => {
    // Chromium fires `beforeinstallprompt` AGAIN when the member cancels the dialog that Install
    // opened — "typically immediately after the userChoice property has resolved" (web.dev,
    // "Customize install"). The handler showed the strip whenever the event arrived, so a member who
    // had just said no was asked again at once, by a fresh button. The header promises the strip
    // "disappears whichever way the member answers".

    /**
     * A page with ONE of each element, kept for the whole test, and a storage that works (or throws).
     * `access` is what the Calendar's access decision says; `promptAvailable` what the stylesheet's
     * `--prompt-available` reads at this width; `store` a device's storage from an earlier visit.
     * @param {{ storageThrows?: boolean, access?: string, promptAvailable?: string, store?: Map<string, string> }} [o]
     */
    function stripPage({ storageThrows = false, access = 'named', promptAvailable = '1', store = new Map() } = {}) {
        /** @type {Record<string, any>} */ const els = {};
        for (const id of ['installPrompt', 'installPromptAction', 'installPromptDismiss', 'installPromptSteps', 'notifPrompt']) {
            /** @type {Record<string, Function>} */ const on = {};
            els[id] = { id, hidden: false, style: { display: '' }, on,
                        addEventListener: (/** @type {string} */ t, /** @type {Function} */ fn) => { on[t] = fn; } };
        }
        globalThis.document = /** @type {any} */ ({ getElementById: (/** @type {string} */ id) => els[id] ?? null });
        globalThis.getComputedStyle = /** @type {any} */ (() => ({ getPropertyValue: () => promptAvailable }));
        globalThis.localStorage = /** @type {any} */ (storageThrows
            ? { getItem() { throw new Error('SecurityError'); }, setItem() { throw new Error('SecurityError'); }, removeItem() {} }
            : { getItem: (/** @type {string} */ k) => store.get(k) ?? null, setItem: (/** @type {string} */ k, /** @type {string} */ v) => { store.set(k, v); }, removeItem() {} });
        // A fresh wiring hears the offer alone — earlier tests' handlers are not this page's. Nor is the offer an
        // earlier test left held: it is module state, and an iPhone page that inherits one shows nothing.
        promptInstall();
        delete listeners.beforeinstallprompt;
        delete listeners.appinstalled;
        initInstallPrompt({ accessReady: Promise.resolve(), getAccessType: () => access });
        let prompts = 0;
        const offer = async () => {
            assert.ok(listeners.beforeinstallprompt?.length, 'premise: this page is listening for the browser\'s offer');
            for (const fn of listeners.beforeinstallprompt ?? []) fn({ preventDefault() {}, prompt: async () => { prompts += 1; }, userChoice: Promise.resolve({ outcome: 'dismissed' }) });
            for (let i = 0; i < 4; i++) await Promise.resolve();   // the accessReady hop
        };
        return { els, store, offer, prompts: () => prompts };   // `store` is empty where storage throws
    }
    const settleAll = () => new Promise(r => setTimeout(r, 0));

    test('Install, then "Cancel" in the browser\'s dialog: the re-fired offer does not bring the strip back', async () => {
        const p = stripPage();
        await p.offer();
        assert.equal(p.els.installPrompt.style.display, 'flex', 'the strip was offered');
        p.els.installPromptAction.on.click();
        assert.equal(p.prompts(), 1, 'Install opened the browser\'s own dialog');
        assert.equal(p.els.installPrompt.style.display, 'none');
        await p.offer();                                   // Chromium fires again after the cancel
        await settleAll();
        assert.equal(p.els.installPrompt.style.display, 'none', 'the member has answered; the strip is not offered again');
    });

    test('× then a re-fired offer: still answered', async () => {
        const p = stripPage();
        await p.offer();
        p.els.installPromptDismiss.on.click();
        await p.offer();
        await settleAll();
        assert.equal(p.els.installPrompt.style.display, 'none');
    });

    test('where storage throws (iOS private mode), the answer still holds for the visit', async () => {
        const p = stripPage({ storageThrows: true });
        await p.offer();
        assert.equal(p.els.installPrompt.style.display, 'flex');
        p.els.installPromptAction.on.click();
        await p.offer();
        await settleAll();
        assert.equal(p.els.installPrompt.style.display, 'none', 'remembered in memory, not only on disk');
    });

    // ── A NOTICE THAT CANNOT OPEN GIVES THE VISIT BACK (whole-app check, 17 Nov 2026) ─────────────────
    // The install notice takes the strip and the notification ask off the screen the moment it is
    // decided, and opens 1.5 s later — unless another notice has the screen by then, which from 6 Dec is
    // the timetable notice. Refused, it left the visit with no ask at all. `releaseInstallNoticeYield`
    // puts back what the yield took, as it was, and a strip the browser offered meanwhile shows then.
    test('given back, what the yield took returns as it was — the strip up, the ask it outranks still down', async () => {
        const p = stripPage();
        await p.offer();
        assert.equal(p.els.installPrompt.style.display, 'flex', 'premise: the strip is up');
        // Not set by hand, as it was: the strip coming up is what takes the notification ask down.
        assert.equal(p.els.notifPrompt.style.display, 'none', 'the strip came up beside the notification ask — two bars over the roster');
        yieldToInstallNotice();
        assert.equal(p.els.installPrompt.style.display, 'none');
        assert.equal(installNoticeHasTheVisit(), true);
        releaseInstallNoticeYield();
        assert.equal(p.els.installPrompt.style.display, 'flex', 'the strip stayed gone for a visit the notice never had');
        assert.equal(p.els.notifPrompt.style.display, 'none', 'and the ask it outranks did not jump up beside it');
        assert.equal(installNoticeHasTheVisit(), false, 'the Calendar\'s notification ask may show again');
        releaseInstallNoticeYield();                       // a second call is no change
        assert.equal(p.els.installPrompt.style.display, 'flex');
    });

    test('the notice takes the notification ask down too, when that is the one on screen — and gives it back', () => {
        const p = stripPage();                             // no offer: the strip never came up
        p.els.notifPrompt.style.display = 'flex';         // the Calendar's notification ask is up
        yieldToInstallNotice();
        assert.equal(p.els.notifPrompt.style.display, 'none', 'the install notice opened with the notification ask still under it');
        releaseInstallNoticeYield();
        assert.equal(p.els.notifPrompt.style.display, 'flex', 'a notice that could not open took the notification ask with it');
    });

    // ── WHO IS ASKED, AND WHAT THEY ARE SHOWN (test audit, 22 Dec 2026) ───────────────────────────────
    // Every case above signs a member in by name, on Chromium, at a phone's width, on a device never asked before.
    // Each guard below could be deleted from install-prompt.js with this file green; the browser suite sees some
    // of them, on the one engine and width it runs.
    test('only somebody signed in by name is asked — on Chromium, and on an iPhone', async () => {
        const chromium = stripPage({ access: 'none' });
        await chromium.offer();
        await settleAll();
        assert.equal(chromium.els.installPrompt.style.display, '', 'the strip was shown with nobody signed in');
        browser.ios = true;
        const iphone = stripPage({ access: 'none' });
        await settleAll();
        assert.equal(iphone.els.installPrompt.style.display, '', 'an iPhone was shown the steps with nobody signed in');
    });

    test('an iPhone, where the browser offers nothing, is shown the steps and no button', async () => {
        browser.ios = true;
        const p = stripPage();
        await settleAll();
        assert.equal(p.els.installPrompt.style.display, 'flex', 'WebKit fires no offer, so the app must decide — and showed nothing');
        assert.equal(p.els.installPromptAction.hidden, true, 'an Install button with nothing behind it');
        assert.equal(p.els.installPromptSteps.hidden, false, 'no instructions, and no button either');
        assert.equal(p.els.notifPrompt.style.display, 'none');
    });

    test('Chromium\'s offer shows the button, not the steps', async () => {
        const p = stripPage();
        p.els.installPromptAction.hidden = true;           // as the iPhone branch, or the markup, may have left them
        p.els.installPromptSteps.hidden = false;
        await p.offer();
        assert.equal(p.els.installPromptAction.hidden, false, 'a real offer with no button to spend it');
        assert.equal(p.els.installPromptSteps.hidden, true, 'the manual steps beside a button that does it in one tap');
    });

    test('Install spends the one offer: afterwards the route is the browser\'s menu, never a second prompt', async () => {
        const p = stripPage();
        await p.offer();
        assert.deepEqual(installRoute(), { how: 'prompt' }, 'premise: the offer is held');
        p.els.installPromptAction.on.click();
        assert.equal(p.prompts(), 1);
        assert.deepEqual(installRoute(), { how: 'menu' }, 'a spent offer was kept: the notice\'s Install would open nothing');
    });

    test('answered on one visit, the device is not asked on the next: nothing is wired, so the browser keeps its own offer', async () => {
        const first = stripPage();
        await first.offer();
        first.els.installPromptDismiss.on.click();
        assert.equal(first.store.size, 1, 'the answer was not written down for the next visit');
        stripPage({ store: first.store });                 // the next visit, on the same device
        assert.equal(listeners.beforeinstallprompt, undefined, 'an answered device was wired again — its offer would be held and the strip put back');
    });

    test('where the strip cannot be seen at this width — or the width cannot be read — the offer is left with the browser', () => {
        for (const flag of ['0', '']) {
            stripPage({ promptAvailable: flag });
            assert.equal(listeners.beforeinstallprompt, undefined,
                `--prompt-available "${flag}": the offer would be held for a strip CSS never shows, so nobody offers the install`);
        }
    });

    test('inside the installed app nothing is wired', () => {
        browser.standalone = true;
        stripPage();
        assert.equal(listeners.beforeinstallprompt, undefined);
        assert.equal(listeners.appinstalled, undefined);
    });

    test('installed from the browser\'s own menu while the page is open: the strip goes, for good, and the offer with it', async () => {
        const p = stripPage();
        await p.offer();
        assert.equal(p.els.installPrompt.style.display, 'flex', 'premise');
        assert.equal(listeners.appinstalled?.length, 1, 'the page does not hear that the app was installed');
        listeners.appinstalled[0]();
        assert.equal(p.els.installPrompt.style.display, 'none', 'the strip went on asking somebody who had just installed');
        assert.equal(p.store.size, 1, 'and would ask again on the next visit');
        assert.deepEqual(installRoute(), { how: 'menu' }, 'the offer for an app already installed was kept');
    });

    test('a strip the browser offered while the notice held the visit shows once it is given back', async () => {
        const p = stripPage();
        yieldToInstallNotice();
        await p.offer();                                   // Chromium's offer arrives during the yield
        assert.equal(p.els.installPrompt.style.display, 'none', 'premise: held back while the notice has the visit');
        releaseInstallNoticeYield();
        assert.equal(p.els.installPrompt.style.display, 'flex', 'the offer made during the yield was lost with it');
    });
});

// @lane hygiene
// @ts-check
/**
 * click-once.test.mjs — e2e/click-once.js: `clickInView`'s bounded click falls back to an in-page click
 * ONLY when no click reached the page, so a toggle is pressed exactly once.
 *
 * The case it exists for (CI WebKit, 18 Dec 2026): Playwright's click landed at +4998ms of its 5000ms and
 * the action still threw, and the old fallback clicked again — the rest-day warning's "Use a leave day"
 * toggle was put back to unaccepted and admin-rest-day-swap.spec.js failed its first attempt. Driven here
 * through the real `clickOnce` against a fake page whose document dispatches clicks as a browser does —
 * a trusted one for Playwright's click, an untrusted one for the in-page `el.click()` — so each way the
 * driven click can end is decided without a browser.
 */
import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { clickOnce } from '../e2e/click-once.js';

/** @type {any} */ const g = globalThis;

/** A document that runs its capture listeners for a click, as a browser's would. */
function fakeDocument() {
    /** @type {Set<(ev: any) => void>} */ const listeners = new Set();
    return {
        listeners,
        addEventListener: (/** @type {string} */ type, /** @type {any} */ fn) => { if (type === 'click') listeners.add(fn); },
        removeEventListener: (/** @type {string} */ type, /** @type {any} */ fn) => { if (type === 'click') listeners.delete(fn); },
        /** @param {boolean} isTrusted */
        dispatchClick(isTrusted) { for (const fn of [...listeners]) fn({ isTrusted }); },
    };
}

/**
 * A toggle button and a Locator-shaped handle on it. `driven` is what Playwright's click does this time.
 * @param {(button: { press: () => void }, doc: ReturnType<typeof fakeDocument>) => Promise<void>} driven
 * @param {{ navigated?: boolean, top?: any, inert?: any, shown?: boolean }} [opts]  the page cannot be asked any more (it navigated on
 *   the click); what is on top of the button's middle (null: it is off screen); the inert box it is in; whether it is shown
 */
function fakeToggle(driven, { navigated = false, top = null, inert = null, shown = true } = {}) {
    const doc = fakeDocument();
    g.document = doc;
    const button = {
        presses: 0,
        /** A press the page receives: the document's listeners see the click, then the button toggles. */
        press() { this.presses++; },
    };
    let asked = 0;
    const locator = {
        page: () => ({
            evaluate: async (/** @type {(arg: string) => any} */ fn, /** @type {string} */ arg) => {
                if (navigated && asked++ > 0) throw new Error('Execution context was destroyed');
                return fn(arg);
            },
        }),
        click: () => driven({ press: () => { doc.dispatchClick(true); button.press(); } }, doc),
        // The in-page fallback, `el.click()`: an UNTRUSTED click through the same document.
        evaluate: async (/** @type {(el: any) => any} */ fn) => fn({ click: () => { doc.dispatchClick(false); button.press(); },
            checkVisibility: () => shown, closest: (/** @type {string} */ sel) => (sel === '[inert]' ? inert : null), contains: () => false,
            getBoundingClientRect: () => ({ left: 0, top: 0, width: 40, height: 40 }), ownerDocument: { elementFromPoint: () => top } }),
    };
    return { button, locator, doc };
}

const timeout = () => Object.assign(new Error('Timeout 5000ms exceeded.'), { name: 'TimeoutError' });

describe('clickOnce — one press, however the driven click ends', () => {
    /** @type {any} */ let savedDocument;
    beforeEach(() => { savedDocument = g.document; delete g.__clickInView; });   // a navigated page's watch is that page's
    afterEach(() => { if (savedDocument === undefined) delete g.document; else g.document = savedDocument; });

    test('THE CI CASE: the click landed and the action still timed out — no second press', async () => {
        const { button, locator } = fakeToggle(async (b) => { b.press(); throw timeout(); });
        await clickOnce(locator);
        assert.equal(button.presses, 1, 'a click that landed was pressed again by the fallback: a toggle is undone');
    });

    test('the click lands a moment AFTER the action gave up — still one press', async () => {
        const { button, locator } = fakeToggle(async (b) => { setTimeout(() => b.press(), 50); throw timeout(); });
        await clickOnce(locator);
        await new Promise(r => setTimeout(r, 100));   // the late click has certainly arrived by now
        assert.equal(button.presses, 1, 'the fallback pressed before the late click arrived: two presses');
    });

    test('no click reached the page — the fallback presses it, once', async () => {
        const { button, locator } = fakeToggle(async () => { throw timeout(); });
        await clickOnce(locator);
        assert.equal(button.presses, 1, 'the fallback exists for exactly this: Playwright never clicked');
    });

    test('a control something covers, an inert box holds, or that is not shown is NOT pressed: the test fails, and says why', async () => {
        const cover = { tagName: 'DIV', id: 'alConfirmBar', getAttribute: () => 'bar', contains: () => false };
        for (const [at, said] of /** @type {const} */ ([[{ top: cover }, /<div id="alConfirmBar" class="bar"> is in the way/], [{ inert: cover }, /an inert <div id="alConfirmBar"/], [{ shown: false }, /it is not shown/]])) {
            const { button, locator } = fakeToggle(async () => { throw timeout(); }, at);
            await assert.rejects(clickOnce(locator), said);
            assert.equal(button.presses, 0, 'a control nobody could press was pressed');
        }
        const own = fakeToggle(async () => { throw timeout(); }, { top: { contains: () => true } });
        await clickOnce(own.locator);
        assert.equal(own.button.presses, 1, 'what holds it is not in its way');
    });

    test('a click Playwright stopped as misdirected is not counted (untrusted at the document) — the fallback presses', async () => {
        // Playwright's hit-target check stops a click on the wrong element before the document sees it; an
        // UNTRUSTED click (a script's) must not read as delivered either.
        const { button, locator, doc } = fakeToggle(async () => { doc.dispatchClick(false); throw timeout(); });
        await clickOnce(locator);
        assert.equal(button.presses, 1);
    });

    test('the driven click succeeds — no fallback', async () => {
        const { button, locator } = fakeToggle(async (b) => { b.press(); });
        await clickOnce(locator);
        assert.equal(button.presses, 1);
    });

    test('a page that navigated on the click cannot be asked — it is not clicked again', async () => {
        const { button, locator } = fakeToggle(async (b) => { b.press(); throw timeout(); }, { navigated: true });
        await clickOnce(locator);
        assert.equal(button.presses, 1);
    });

    test('the watch is gone afterwards: a later click is not recorded, and its listener removes itself', async () => {
        const { locator, doc } = fakeToggle(async (b) => { b.press(); });
        await clickOnce(locator);
        assert.deepEqual(Object.keys(g.__clickInView ?? {}), [], 'a token left behind');
        doc.dispatchClick(true);
        assert.equal(doc.listeners.size, 0, 'a listener outlived its click');
    });
});

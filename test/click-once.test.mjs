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
import { domFrom } from './fake-dom.mjs';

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
 * The button as the page holds it, with the layout answers the test page has none of.
 * @param {{ top?: string|null, inert?: boolean, shown?: boolean, disabled?: boolean }} at the id of what is on top of its middle
 *   (null: it is off screen); whether its week is held still, it is shown, and it is greyed out
 * @param {() => void} onClick
 */
function pageButton({ top = 'save', inert = false, shown = true, disabled = false }, onClick) {
    const { document } = domFrom('<section id="week"><button id="save"><b id="word">Save</b></button></section><div id="bar" class="lb"></div>');
    const el = /** @type {any} */ (document.getElementById('save'));
    document.getElementById('week')?.toggleAttribute('inert', inert);
    Object.assign(document, { elementFromPoint: () => top && document.getElementById(top) });
    return Object.assign(el, { disabled, checkVisibility: () => shown, click: onClick });
}

/**
 * A toggle button and a Locator-shaped handle on it. `driven` is what Playwright's click does this time.
 * @param {(button: { press: () => void }, doc: ReturnType<typeof fakeDocument>) => Promise<void>} driven
 * @param {{ navigated?: boolean } & Parameters<typeof pageButton>[0]} [opts]  navigated: the page cannot be asked any more
 */
function fakeToggle(driven, { navigated = false, ...at } = {}) {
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
        evaluate: async (/** @type {(el: any) => any} */ fn) => fn(pageButton(at, () => { doc.dispatchClick(false); button.press(); })),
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

    test('a control nobody could press is NOT pressed: the test fails, and says why', async () => {
        for (const [at, said] of /** @type {const} */ ([[{ top: 'bar' }, /<div id="bar" class="lb"> is in the way/], [{ inert: true }, /an inert <section id="week"/],
            [{ shown: false }, /not shown/], [{ disabled: true }, /greyed out/]])) {
            const { button, locator } = fakeToggle(async () => { throw timeout(); }, at);
            await assert.rejects(clickOnce(locator), said);
            assert.equal(button.presses, 0, `pressed: ${JSON.stringify(at)}`);
        }
        for (const top of ['word', 'week', null]) {   // its own word, the box it is in, or off screen: not in the way
            const { button, locator } = fakeToggle(async () => { throw timeout(); }, { top });
            await clickOnce(locator);
            assert.equal(button.presses, 1, `not pressed: ${top}`);
        }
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

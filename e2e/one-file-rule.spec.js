// @ts-check
/**
 * one-file-rule.spec.js — THE WATCHER IS AWAKE (one-file-rule.js). It fails a test when another file takes hold of a box that one file has; were it to stop
 * hearing (a box renamed, a browser that words a stack its own way), every test would go on passing. So here the rule is broken on purpose, on the real page,
 * by a script of this test's own.
 */
import { test, expect, freshBrowser } from './fixtures.js';

const TAKES = `const box = id => document.getElementById(id);
window.take = (how, id) => ({ read: () => box(id).value, write: () => { box(id).value = '8'; }, assign: () => Object.assign(box(id), { value: '9' }), mark: () => box(id).classList.add('x') })[how]();`;
/** The page, with the other file in it. @param {import('@playwright/test').Browser} browser @param {import('@playwright/test').TestInfo} info */
async function withAnother(browser, info) {
    const { page, context } = await freshBrowser(browser, info);
    await page.route(/\/zz-another\.js$/, r => r.fulfill({ contentType: 'text/javascript', body: TAKES }));
    await page.goto('/paycalc.html');
    await page.addScriptTag({ type: 'module', url: '/zz-another.js' });
    await page.waitForFunction(() => 'take' in window);
    return { context, take: (/** @type {string} */ how, /** @type {string} */ id) => page.evaluate(([h, i]) => { /** @type {any} */ (window).take(h, i); }, [how, id]), page };
}

test('Pay: an hours box read, written or marked by another file fails the test that did it; another box, and the test’s own hand, do not', async ({ browser }, info) => {
    const fair = await withAnother(browser, info);
    for (const how of ['read', 'write', 'assign', 'mark']) await fair.take(how, 'taxCode');
    await fair.page.evaluate(() => { const box = /** @type {HTMLInputElement} */ (document.getElementById('rdwH')); box.value = box.value || '5'; box.classList.add('x'); });
    await fair.context.close();   // nothing to say
    for (const [how, said] of [['read', '#rdwH read'], ['write', '#rdwH written'], ['assign', '#rdwH written'], ['mark', '#rdwH’s marks']]) {
        const { context, take } = await withAnother(browser, info);
        await take(how, 'rdwH');
        await expect(context.close(), how).rejects.toThrow(`${said}, by zz-another.js`);
    }
});

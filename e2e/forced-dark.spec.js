// @ts-check
/**
 * forced-dark.spec.js: A BROWSER THAT DARKENS PAGES BY ITSELF leaves ours alone, read from the painted pixel.
 *
 * The app has no dark theme (css-tokens.md → No dark mode). Two labels keep one off it, and they say different things
 * on purpose: each page's <meta> says `light dark`, the word Android's engine looks for before it leaves a page's
 * colours to the page; the style sheets say `only light`, which is what keeps the page light. With the <meta> alone, a
 * browser that forces dark darkens every page of ours, so this is the test that fails if the style sheet's half goes.
 *
 * It proves CHROMIUM's forced dark. Samsung Internet's own is not in any engine we can run: a real phone answers that
 * (KNOWN_LIMITATIONS.md → "Samsung Internet's Dark mode"; PHONE_RELEASE_CHECKLIST.md, Android C).
 */
import { test, expect } from './fixtures.js';

test.skip(({ browserName }) => browserName !== 'chromium', 'forcing dark is a switch only Chromium has');
// Added to the project's own launch options, never in place of them.
test.use({ launchOptions: [async ({ launchOptions }, use) => use({ ...launchOptions, args: [...(launchOptions.args ?? []), '--blink-settings=forceDarkModeEnabled=true'] }), { scope: 'worker' }] });

/** The colour a white square is really painted on this page. @param {import('@playwright/test').Page} page */
async function whitePaints(page) {
    await page.evaluate(() => {
        const paper = document.createElement('div');
        paper.style.cssText = 'position:fixed;inset:0 auto auto 0;width:40px;height:40px;background:#ffffff;z-index:2147483647';
        document.body.append(paper);
    });
    const shot = (await page.screenshot({ clip: { x: 20, y: 20, width: 1, height: 1 }, scale: 'css' })).toString('base64');
    return page.evaluate(async src => {
        const img = new Image();
        img.src = `data:image/png;base64,${src}`;
        await img.decode();
        const g = /** @type {CanvasRenderingContext2D} */ (document.createElement('canvas').getContext('2d'));
        g.drawImage(img, 0, 0);
        return [...g.getImageData(0, 0, 1, 1).data].slice(0, 3).join();
    }, shot);
}

for (const phone of /** @type {const} */ (['light', 'dark'])) {
    test.describe(`on a phone set to ${phone}`, () => {
        test.use({ colorScheme: phone });

        test('white stays white on an app page and on a guide', async ({ page }) => {
            await page.setContent('<!doctype html><title>no label</title><body></body>');
            expect(await whitePaints(page), 'premise: the browser is not darkening pages, so nothing here is tested').not.toBe('255,255,255');
            for (const at of ['/', '/paycalc.html', '/staff-guide.html']) {
                await page.goto(at);
                await page.waitForLoadState('load');
                expect(await whitePaints(page), `${at} is darkened`).toBe('255,255,255');
            }
        });
    });
}

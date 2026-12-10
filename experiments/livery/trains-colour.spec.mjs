// @ts-check
// TRAINS IN COLOUR (owner, 10 Dec 2026: "Trains needs redesigning in Satin. Too much white and little use of colour …
// a highly designed, polished and cohesive rework with more colour"). Every state of the page a member meets, on a phone
// and on a laptop, the whole page and its first screen, each measured for colour (colour-share.mjs): `colour` is strong
// colour (a filled badge or button), `tint` any visible hue. Run before and after a change and compare.
//
//   PHASE=before|after LIVERY_CHROMIUM=/opt/pw-browsers/chromium npx playwright test \
//     --config=experiments/livery/playwright.config.mjs --trace off experiments/livery/trains-colour.spec.mjs
//
// Writes out/trains-colour/<PHASE>/<state>-<phone|desk>[-full].png and metrics.json beside them.
import { test, appTab } from '../../e2e/fixtures.js';
import { mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import * as O from './openers.mjs';
import { colourShare } from './colour-share.mjs';

const PHASE = process.env.PHASE || 'before';
const OUT = new URL(`./out/trains-colour/${PHASE}/`, import.meta.url).pathname; mkdirSync(OUT, { recursive: true });
const METRICS = OUT + 'metrics.json';
const save = (/** @type {string} */ k, /** @type {unknown} */ v) => {
    const all = existsSync(METRICS) ? JSON.parse(readFileSync(METRICS, 'utf8')) : {};
    all[k] = v; writeFileSync(METRICS, JSON.stringify(all, null, 1));
};
/** @typedef {import('@playwright/test').Page} Page */

/** [state, what to do once the page is open] */
const STATES = /** @type {Array<[string, (p: Page) => Promise<void>]>} */ ([
    ['page', async () => {}],
    ['lookup', async p => { await p.locator('#trLookupInput').fill('Aylesbury 17:15'); await p.locator('.tr-jr-first').first().waitFor(); await p.waitForTimeout(400); }],
    ['station', async p => {
        await p.locator('.tr-tab[data-view="stations"]').click(); await p.locator('#trStationInput').fill('Aylesbury'); await p.waitForTimeout(300);
        await p.locator('#trStationPicks button').first().click(); await p.waitForTimeout(500);
    }],
    ['grid', async p => { await p.locator('.tr-tab[data-view="grid"]').click(); await p.waitForTimeout(700); }],
    ['stops', async p => {
        await p.locator('#trLookupInput').fill('Aylesbury 17:15'); await p.locator('.tr-jr-first').first().waitFor();
        await p.locator('.tr-jr-first .tr-jr-stops > summary').click(); await p.waitForTimeout(300);
        await p.locator('.tr-jr-first').scrollIntoViewIfNeeded();
    }],
    ['changes', async p => { await p.locator('#trChangesCard').scrollIntoViewIfNeeded(); await p.waitForTimeout(300); }],
]);
const DEVICES = /** @type {Array<[string, {width:number,height:number}, number, boolean]>} */ ([
    ['phone', { width: 390, height: 844 }, 2, true], ['desk', { width: 1280, height: 800 }, 1, false],
]);

for (const [state, act] of STATES) for (const [dev, viewport, dpr, touch] of DEVICES) {
    test(`trains ${state} ${dev}`, async ({ browser }) => {
        test.setTimeout(60_000);
        const ctx = await browser.newContext({ viewport, deviceScaleFactor: dpr, isMobile: touch, hasTouch: touch });
        const page = await appTab(ctx);
        await O.trains(page);
        await act(page);
        const first = await page.screenshot({ path: `${OUT}${state}-${dev}.png` });
        const full = await page.screenshot({ path: `${OUT}${state}-${dev}-full.png`, fullPage: true });
        save(`${state} ${dev}`, { first: await colourShare(page, first), full: await colourShare(page, full) });
        await ctx.close();
    });
}

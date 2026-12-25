// EVERY STATE AND POP-UP THROUGH EVERY WINDOW SIZE (owner, 23 Dec 2026: "deliberately designed in Satin 1.1 at every supported
// window size"). Each is opened ONCE by touch and once with a mouse, then the window is resized with it still open — a tablet
// turned, a split view, a keyboard up, a zoomed laptop, a monitor — so a fault of resizing shows as well as one of size.
// For each size: out/sizes/<phase>/<state>/<size>.png (what is on screen) and a line per fault from `fit()`.
//
//   PHASE=before|after ST=<state prefix,…> SZ=<size,…> LIVERY_CHROMIUM=/opt/pw-browsers/chromium npx playwright test \
//     --config=experiments/livery/playwright.config.mjs --trace off --workers=3 /sizes.spec.mjs
//   python3 -I experiments/livery/sizes-sheet.py <phase>      → one contact sheet per state, and faults.txt
// Zoom is a narrower window drawn larger (1280×800 at 125% is 1024×640): the layout's half of it, not Windows'.
import { test, appTab } from '../../e2e/fixtures.js';
import { STATES } from '../../e2e/satin-states.js';
import { ITEMS } from './coverage-items.mjs';
import { anonymise } from './anonymise.mjs';
import { fit } from './sizes-fit.mjs';
import { mkdirSync, writeFileSync } from 'node:fs';

const PHASE = process.env.PHASE || 'before';
const only = process.env.ST?.split(','), sizes = process.env.SZ?.split(',');   // a size outside the lists (360x780) runs with both inputs
/** [width, height] by input. @type {Record<'touch'|'mouse', Array<[number, number]>>} */
const SIZES = {
    touch: [[768, 1024], [1024, 768], [820, 1180], [1180, 820], [1024, 1366], [1366, 1024], [500, 900], [600, 900], [700, 900], [768, 560], [1180, 420]],
    mouse: [[1366, 768], [1280, 600], [1280, 720], [1440, 900], [1536, 864], [1920, 1080], [2560, 1080], [1199, 700], [1200, 700], [1024, 640], [853, 480], [640, 400]],
};
const ALL = { ...STATES, ...Object.fromEntries(ITEMS.map(([n, , open]) => [`pop-${n}`, open])) };

for (const [state, open] of Object.entries(ALL)) for (const input of /** @type {const} */ (['touch', 'mouse'])) {
    if (only && !only.some(o => state.startsWith(o))) continue;
    test(`${state} ${input}`, async ({ browser }) => {
        test.setTimeout(120_000);
        const known = Object.values(SIZES).flat().map(s => s.join('x'));
        const list = SIZES[input].filter(([w, h]) => !sizes || sizes.includes(`${w}x${h}`)).concat((sizes ?? []).filter(s => !known.includes(s)).map(s => /** @type {[number, number]} */ (s.split('x').map(Number))));
        if (!list.length) return;
        const OUT = new URL(`./out/sizes/${PHASE}/${state}/`, import.meta.url).pathname; mkdirSync(OUT, { recursive: true });
        const ctx = await browser.newContext({ viewport: { width: list[0][0], height: list[0][1] }, hasTouch: input === 'touch', isMobile: input === 'touch', deviceScaleFactor: 1 });
        const page = await appTab(ctx);
        /** @type {string[]} */ const errors = [];
        page.on('pageerror', e => errors.push(String(e).slice(0, 160)));
        await open(page);
        await page.waitForTimeout(400);
        await anonymise(page);
        /** @type {Record<string, unknown>} */ const all = {};
        for (const [w, h] of list) {
            await page.setViewportSize({ width: w, height: h });
            await page.waitForTimeout(350);
            await page.screenshot({ path: `${OUT}${input}-${w}x${h}.png` });
            all[`${w}x${h}`] = await page.evaluate(fit, input);
        }
        writeFileSync(`${OUT}${input}.json`, JSON.stringify({ sizes: all, errors }, null, 1));
        await ctx.close();
    });
}

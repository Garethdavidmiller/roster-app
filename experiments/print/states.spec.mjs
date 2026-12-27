/**
 * states.spec.mjs — EVERY STATE THE APP CAN BE IN, printed (print audit, 27 Dec 2026). capture.spec.mjs prints the documents
 * staff mean to print; this prints whatever is on screen when somebody presses Print, where the blank sheets were.
 * "Background graphics" is off, as browsers leave it. OUT=<dir>; VW=<width> prints from a phone's (412).
 *   npx playwright test states --config=experiments/print/playwright.config.mjs
 */
import { test } from '../../e2e/fixtures.js';
import { STATES } from '../../e2e/satin-states.js';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const OUT = process.env.OUT || '/tmp/print-states', width = Number(process.env.VW) || 1280;
mkdirSync(OUT, { recursive: true });
/** A page with no @page margin of its own prints at the browser's: Chrome's "Default" is about 10mm. */
const margin = { top: '10mm', right: '10mm', bottom: '10mm', left: '10mm' };
for (const [name, open] of Object.entries(STATES)) {
    test(`print ${name}`, async ({ page }) => {
        await page.setViewportSize({ width, height: width < 600 ? 915 : 900 });
        await open(page);
        await page.waitForTimeout(500);
        await page.evaluate(async () => {
            await document.fonts.ready;
            window.dispatchEvent(new Event('beforeprint'));
            await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
        });
        writeFileSync(join(OUT, `${name}.pdf`), await page.pdf({ format: 'A4', preferCSSPageSize: true, printBackground: false, margin }));
    });
}

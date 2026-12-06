// THE GUIDES AND THE GLOSSARY, today's and Satin's. Writes out/guide-<page>-<part>-<mode>.png.
// The guides load none of the app's stylesheets (guide-shell.css alone), so Satin's guide recipe is its own file,
// livery-guides-satin.css, under body.satinguide — built from the same values (paper, the 24px sheet, 18px titles,
// the quiet line, tiles, chips) so a guide reads as part of the app. The glossary is the drawer's Reference → Glossary
// panel (tips-lightbox.js), on the Calendar.
import { test } from '../../e2e/fixtures.js';
import { readFileSync, mkdirSync } from 'node:fs';
import { satinChecks } from './satin-checks.mjs';
const OUT = new URL('./out/', import.meta.url).pathname; mkdirSync(OUT, { recursive: true });
const read = f => readFileSync(new URL('./' + f, import.meta.url), 'utf8');
test.use({ deviceScaleFactor: 3, hasTouch: true, isMobile: true });

const GUIDES = ['staff-guide', 'paycalc-guide', 'railcard-guide', 'rangers-guide', 'fip-guide'];
for (const g of GUIDES) for (const mode of ['current', 'satin']) test(`guide ${g} ${mode}`, async ({ page }) => {
  await page.setViewportSize({ width: 375, height: Number(process.env.SATIN_VH || 812) });
  await page.route('**/__g.css', r => r.fulfill({ status: 200, contentType: 'text/css', body: read('livery-guides-satin.css') }));
  await page.goto(`/${g}.html`); await page.waitForTimeout(900);
  if (mode === 'satin') await page.evaluate(() => new Promise(done => {
    const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = '/__g.css'; l.onload = done; document.head.append(l);
    document.body.classList.add('satinguide');
  }));
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${OUT}guide-${g}-top-${mode}.png` });
  // Further down: the first section's middle, where its cards and tables are.
  await page.evaluate(() => window.scrollTo(0, Math.min(document.documentElement.scrollHeight - innerHeight, innerHeight * 1.6)));
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${OUT}guide-${g}-mid-${mode}.png` });
  if (process.env.G_DUMP) console.log('DUMP', g, await page.evaluate(q => [...document.querySelectorAll(q)].map(e => e.outerHTML.replace(/\s+/g, ' ').slice(0, 600)).join('\n---\n').slice(0, 4000), process.env.G_DUMP));
  await satinChecks(page, `${mode}-guide-${g}`);
});

// "Who's on with me": the day panel's button opens Team Week View on that day's week with the "On with" card
// above the grid. Today's, and in the Satin language (design/satin/index/onwith.css). Writes out/onwith-<mode>.png
// (the first screen) and out/onwith-<mode>-full.png (the whole card).
import { test } from '../../e2e/fixtures.js';
import { openSatinCalendar } from './satin-dress.mjs';
import { readFileSync, mkdirSync, existsSync } from 'node:fs';
import { satinChecks } from './satin-checks.mjs';
const OUT = new URL('./out/', import.meta.url).pathname; mkdirSync(OUT, { recursive: true });
const read = f => existsSync(new URL('./' + f, import.meta.url)) ? readFileSync(new URL('./' + f, import.meta.url), 'utf8') : '';
test.use({ deviceScaleFactor: 3, hasTouch: true, isMobile: true });
for (const mode of ['current', 'satin']) test(`onwith ${mode}`, async ({ page }) => {
  const CSS = read('../../design/satin/index/calendar.css') + read('../../design/satin/index/team.css') + read('../../design/satin/index/day.css') + read('../../design/satin/index/onwith.css');
  await openSatinCalendar(page, { mode: mode === 'satin' ? 'satinsub' : 'current', CSS });
  if (mode === 'satin') await page.evaluate(() => document.body.classList.add('satinteam', 'satinday', 'satinonwith'));
  const cell = page.locator('.calendar-day.today').first();
  await cell.click(); await page.waitForTimeout(900);
  await page.click('#dayDetailTeamBtn'); await page.waitForSelector('#tvOnWith'); await page.waitForTimeout(1300);
  if (mode === 'satin') await page.evaluate(() => {
    // Each role's count (a build writes it); your own tile takes its kind's word colour.
    for (const g of document.querySelectorAll('.tv-onwith-group')) {
      const n = g.querySelectorAll('.tv-onwith-row').length; const r = g.querySelector('.tv-onwith-role'); if (r && n) r.dataset.count = n;
    }
    const p = document.getElementById('tvPrevWeek'), n = document.getElementById('tvNextWeek');
    if (p) p.textContent = '‹'; if (n) n.textContent = '›';
  });
  await page.evaluate(() => window.scrollTo(0, 0)); await page.waitForTimeout(300);
  if (process.env.OW_DUMP) console.log('DUMP', await page.evaluate(() => document.getElementById('tvOnWith').outerHTML.slice(0, 3000)));
  const h = await page.evaluate(() => Math.round(document.getElementById('tvOnWith').getBoundingClientRect().height));
  console.log('H', mode, h);
  await page.screenshot({ path: `${OUT}onwith-${mode}.png` });
  await satinChecks(page, mode === 'satin' ? 'satin-onwith' : 'current-onwith');
  const card = page.locator('#tvOnWith');
  await card.screenshot({ path: `${OUT}onwith-${mode}-card.png` });
});

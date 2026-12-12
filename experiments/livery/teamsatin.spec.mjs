// Team Week View: today's, and in the Satin page's language (design/satin/index/team.css). Writes out/team-<mode>.png.
import { test } from '../../e2e/fixtures.js';
import { openSatinCalendar } from './satin-dress.mjs';
import { readFileSync, mkdirSync, existsSync } from 'node:fs';
import { satinChecks } from './satin-checks.mjs';
const OUT = new URL('./out/', import.meta.url).pathname; mkdirSync(OUT, { recursive: true });
const read = f => existsSync(new URL('./' + f, import.meta.url)) ? readFileSync(new URL('./' + f, import.meta.url), 'utf8') : '';
test.use({ deviceScaleFactor: 3, hasTouch: true, isMobile: true });
for (const mode of ['current', 'satin']) test(`team ${mode}`, async ({ page }) => {
  const CSS = read('../../design/satin/index/calendar.css') + read('../../design/satin/index/team.css');
  await openSatinCalendar(page, { mode: mode === 'satin' ? 'satinsub' : 'current', CSS });
  if (mode === 'satin') await page.evaluate(() => document.body.classList.add('satinteam'));
  await page.click('#teamViewBtn'); await page.waitForSelector('.team-table'); await page.waitForTimeout(1200);
  if (process.env.TEAM_DUMP) console.log('DUMP', await page.evaluate(() => {
    const walk = (el, d) => d > 5 ? '' : `${'  '.repeat(d)}<${el.tagName.toLowerCase()}${el.id ? '#' + el.id : ''}${typeof el.className === 'string' && el.className ? '.' + el.className.trim().replace(/\s+/g, '.') : ''}${el.hidden ? ' hidden' : ''}> ${[...el.childNodes].filter(n => n.nodeType === 3 && n.textContent.trim()).map(n => n.textContent.trim().slice(0, 24)).join(' ')}\n` + [...el.children].slice(0, 4).map(c => walk(c, d + 1)).join('');
    const tv = document.querySelector('.team-table').closest('section, .team-view, [id*="team"]') || document.querySelector('.team-table').parentElement.parentElement;
    return walk(tv, 0);
  }));
  if (mode === 'satin') await page.evaluate(() => {
    // The week arrows: the month's ‹ › (a build writes them so).
    const p = document.getElementById('tvPrevWeek'), n = document.getElementById('tvNextWeek');
    if (p) p.textContent = '‹'; if (n) n.textContent = '›';
  });
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${OUT}team-${mode}.png` });
  await satinChecks(page, mode === 'satin' ? 'satin-team' : 'current-team');
});

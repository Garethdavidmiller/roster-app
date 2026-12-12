// The nav drawer, open over the Calendar: today's, and in the Satin page's language (design/satin/shared/nav.css).
// Writes out/nav-<mode>.png. Run with -g to pick a mode.
import { test } from '../../e2e/fixtures.js';
import { openSatinCalendar } from './satin-dress.mjs';
import { readFileSync, mkdirSync, existsSync } from 'node:fs';
import { satinChecks } from './satin-checks.mjs';
const OUT = new URL('./out/', import.meta.url).pathname; mkdirSync(OUT, { recursive: true });
const read = f => existsSync(new URL('./' + f, import.meta.url)) ? readFileSync(new URL('./' + f, import.meta.url), 'utf8') : '';
test.use({ deviceScaleFactor: 3, hasTouch: true, isMobile: true });
for (const mode of ['current', 'satin']) test(`nav ${mode}`, async ({ page }) => {
  const CSS = read('../../design/satin/index/calendar.css') + read('../../design/satin/shared/nav.css');
  await openSatinCalendar(page, { mode: mode === 'satin' ? 'satinsub' : 'current', CSS });
  if (mode === 'satin') await page.evaluate(() => document.body.classList.add('satinnav'));
  await page.waitForTimeout(300);
  await page.click('#navMenuBtn'); await page.waitForTimeout(900);
  // Sample dates: the test app holds no documents, so the date lines would be empty and hidden.
  await page.evaluate(() => {
    const set = (sel, t) => { const e = document.querySelector(sel); if (e) e.textContent = t; };
    set('#navPanel a.nav-panel-link[href="./#huddle"] .nav-doc-date', 'for Thu 11 Feb');
    set('#navPanel .nav-panel-link--circular .nav-doc-date', 'Mon 8 Feb');
  });
  if (mode === 'satin') await page.evaluate(() => {
    // Each page's emoji onto its own tile (a build writes the tile in the markup).
    for (const p of document.querySelectorAll('.nav-panel-pill')) {
      const t = p.textContent.trim(); const i = t.indexOf(' ');
      p.innerHTML = `<span class="sp-ico" aria-hidden="true">${t.slice(0, i)}</span><span>${t.slice(i + 1)}</span>`;
    }
  });
  await page.waitForTimeout(300);
  if (process.env.NAV_DUMP) console.log('DUMP', await page.evaluate(() => {
    const walk = (el, d) => d > 6 ? '' : `${'  '.repeat(d)}<${el.tagName.toLowerCase()}${el.id ? '#' + el.id : ''}${el.className && typeof el.className === 'string' ? '.' + el.className.trim().replace(/\s+/g, '.') : ''}${el.hidden ? ' hidden' : ''}> ${[...el.childNodes].filter(n => n.nodeType === 3 && n.textContent.trim()).map(n => n.textContent.trim().slice(0, 30)).join(' ')}\n` + [...el.children].map(c => walk(c, d + 1)).join('');
    return walk(document.querySelector('.nav-panel'), 0);
  }));
  await page.screenshot({ path: `${OUT}nav-${mode}.png` });
  await satinChecks(page, `${mode}-nav`);
});

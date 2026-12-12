// The leave (AL) panel, opened from the bar's AL button: today's, and in the Satin language
// (design/satin/index/leave.css). Writes out/al-<mode>.png and logs the sheet's height.
import { test } from '../../e2e/fixtures.js';
import { openSatinCalendar } from './satin-dress.mjs';
import { readFileSync, mkdirSync, existsSync } from 'node:fs';
import { satinChecks } from './satin-checks.mjs';
const OUT = new URL('./out/', import.meta.url).pathname; mkdirSync(OUT, { recursive: true });
const read = f => existsSync(new URL('./' + f, import.meta.url)) ? readFileSync(new URL('./' + f, import.meta.url), 'utf8') : '';
test.use({ deviceScaleFactor: 3, hasTouch: true, isMobile: true });
for (const mode of ['current', 'satin']) test(`al ${mode}`, async ({ page }) => {
  const CSS = read('../../design/satin/index/calendar.css') + read('../../design/satin/index/day.css') + read('../../design/satin/index/leave.css');
  await openSatinCalendar(page, { mode: mode === 'satin' ? 'satinsub' : 'current', CSS });
  if (mode === 'satin') await page.evaluate(() => document.body.classList.add('satinday', 'satinal'));
  await page.click('#alBtn'); await page.waitForTimeout(1300);
  if (mode === 'satin') await page.evaluate(() => {
    // Each action led by its page's tile (a build writes it in the markup).
    const links = document.querySelectorAll('#alLightboxContent .al-lb-link');
    for (const a of links) {
      const admin = /Record/.test(a.textContent); if (admin) a.classList.add('sp-admin');
      a.prepend(Object.assign(document.createElement('span'), { className: 'sp-tile', textContent: admin ? '📝' : '🏖️' }));
    }
  });
  await page.waitForTimeout(300);
  if (process.env.AL_DUMP) console.log('DUMP', await page.evaluate(() => {
    const walk = (el, d) => d > 8 ? '' : `${'  '.repeat(d)}<${el.tagName.toLowerCase()}${el.id ? '#' + el.id : ''}${typeof el.className === 'string' && el.className ? '.' + el.className.trim().replace(/\s+/g, '.') : ''}${el.hidden ? ' hidden' : ''}> ${[...el.childNodes].filter(n => n.nodeType === 3 && n.textContent.trim()).map(n => n.textContent.trim().slice(0, 50)).join(' ')}\n` + [...el.children].map(c => walk(c, d + 1)).join('');
    return walk(document.getElementById('alLightboxContent'), 0);
  }));
  const h = await page.evaluate(() => Math.round(document.getElementById('alLightboxContent').getBoundingClientRect().height));
  console.log('H', mode, h);
  await page.screenshot({ path: `${OUT}al-${mode}.png` });
  await satinChecks(page, `${mode}-al`);
});

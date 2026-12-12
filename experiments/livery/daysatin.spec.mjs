// The day panel (a bottom sheet on a phone): today's, and in the Satin language (design/satin/index/day.css).
// Writes out/day-<mode>-<day>.png. Days: 10 (today, an Early), 12 (payday rest), 23 (AL).
import { test } from '../../e2e/fixtures.js';
import { openSatinCalendar } from './satin-dress.mjs';
import { readFileSync, mkdirSync, existsSync } from 'node:fs';
import { satinChecks } from './satin-checks.mjs';
const OUT = new URL('./out/', import.meta.url).pathname; mkdirSync(OUT, { recursive: true });
const read = f => existsSync(new URL('./' + f, import.meta.url)) ? readFileSync(new URL('./' + f, import.meta.url), 'utf8') : '';
test.use({ deviceScaleFactor: 3, hasTouch: true, isMobile: true });
for (const mode of ['current', 'satin']) for (const day of [10, 12, 23, 11]) test(`day ${mode} ${day}`, async ({ page }) => {
  // DAY 11, CHANGED: an Early rostered, changed to a Late (seeded as the app's own e2e tests seed a change).
  if (day === 11) await page.addInitScript(() => {
    const w = /** @type {any} */ (window); w.__E2E = w.__E2E || {};
    w.__E2E.docs = [{ id: 'ovFeb11', memberName: 'G. Miller', date: '2027-02-11', type: 'shift', value: '14:00-22:30', note: '' }];
  });
  const CSS = read('../../design/satin/index/calendar.css') + read('../../design/satin/index/day.css');
  await openSatinCalendar(page, { mode: mode === 'satin' ? 'satinsub' : 'current', CSS });
  if (mode === 'satin') await page.evaluate(() => document.body.classList.add('satinday'));
  const cell = page.locator('.calendar-day:not(.other-month)').filter({ has: page.locator('.day-number', { hasText: new RegExp(`^${day}`) }) }).first();
  await cell.click(); await page.waitForTimeout(1100);
  if (mode === 'satin') await page.evaluate(() => {
    // The tapped day's kind and today onto the sheet; Today's chip marked as now; each action its page's tile.
    const cell = document.querySelector('.calendar-day.dd-open-day');
    const c = document.getElementById('dayDetailContent');
    // The sheet's kind from its OWN words (what the sheet says), never the grid cell, which the example days repaint.
    const w = document.getElementById('dayDetailShiftWords').textContent;
    c.dataset.kind = /Rest Day Working|RDW/i.test(w) ? 'rdw' : /Early/i.test(w) ? 'early' : /Late/i.test(w) ? 'late'
      : /Night/i.test(w) ? 'night' : /Spare/i.test(w) ? 'spare' : /leave/i.test(w) ? 'al' : /Absent/i.test(w) ? 'sick'
      : /Rest/i.test(w) ? 'rest' : 'other';
    if (cell?.classList.contains('today')) c.dataset.today = '';
    if (!document.getElementById('dayDetailChange').hidden) c.dataset.changed = '';
    for (const chip of document.querySelectorAll('#dayDetailExtras .ddm-chip')) if (/Today/.test(chip.textContent)) chip.classList.add('sp-now');
    const tile = (btn, e) => { if (btn && !btn.querySelector('.sp-tile')) btn.prepend(Object.assign(document.createElement('span'), { className: 'sp-tile', textContent: e })); };
    tile(document.getElementById('dayDetailPayBtn'), '💷');
    tile(document.getElementById('dayDetailLeaveBtn'), '🏖️');
  });
  await page.waitForTimeout(300);
  if (process.env.DAY_DUMP && day === 10) console.log('DUMP', await page.evaluate(() => {
    const walk = (el, d) => d > 7 ? '' : `${'  '.repeat(d)}<${el.tagName.toLowerCase()}${el.id ? '#' + el.id : ''}${typeof el.className === 'string' && el.className ? '.' + el.className.trim().replace(/\s+/g, '.') : ''}${el.hidden ? ' hidden' : ''}> ${[...el.childNodes].filter(n => n.nodeType === 3 && n.textContent.trim()).map(n => n.textContent.trim().slice(0, 40)).join(' ')}\n` + [...el.children].map(c => walk(c, d + 1)).join('');
    return walk(document.getElementById('dayDetailLightbox'), 0);
  }));
  const h = await page.evaluate(() => Math.round(document.getElementById('dayDetailContent').getBoundingClientRect().height));
  console.log('H', mode, day, h);
  await page.screenshot({ path: `${OUT}day-${mode}-${day}.png` });
  if (day === 10 || day === 11) await satinChecks(page, `${mode}-day-${day}`);
});

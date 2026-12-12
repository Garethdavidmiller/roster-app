// The ADMIN page: today's, and in the Satin language (design/satin/shared/cards.css), at 375px on 10 Feb 2027 with
// one saved change (Rest Day Working on Saturday). Writes, per mode (current | satin):
//   out/admin-<mode>.png       the first screen
//   out/admin-<mode>-full.png  the whole page
//   out/admin-<mode>-edit.png  mid-edit: Monday leave, Tuesday a shift with times, today ticked with no type
// and logs each page's height. ADM_DUMP='<selector>' prints that element's structure.
import { test } from '../../e2e/fixtures.js';
import { mkdirSync } from 'node:fs';
import { satinChecks } from './satin-checks.mjs';
import { openAdmin } from './admin-dress.mjs';
const OUT = new URL('./out/', import.meta.url).pathname; mkdirSync(OUT, { recursive: true });
test.use({ deviceScaleFactor: 3, hasTouch: true, isMobile: true });

for (const mode of ['current', 'satin']) {
  test(`admin ${mode}`, async ({ page }) => {
    await openAdmin(page, mode);
    if (process.env.ADM_DUMP) console.log('DUMP', await page.evaluate(sel => document.querySelector(sel)?.outerHTML.slice(0, 4000), process.env.ADM_DUMP));
    if (process.env.ADM_MEASURE) console.log('M', JSON.stringify(await page.evaluate(sels => sels.split(',').map(q => { const r = document.querySelector(q)?.getBoundingClientRect(); return [q, r && Math.round(r.left), r && Math.round(r.right), r && Math.round(r.top), r && Math.round(r.bottom)]; }), process.env.ADM_MEASURE)));
    if (process.env.ADM_STICK) console.log('STICK', await page.evaluate(() => { const sel = document.querySelector('.selectors');
      const chain = []; for (let e = sel.parentElement; e; e = e.parentElement) { const cs = getComputedStyle(e); if (cs.overflow !== 'visible' || cs.overflowX !== 'visible' || cs.overflowY !== 'visible') chain.push(e.tagName + '.' + e.className.split(' ')[0] + ':' + cs.overflow); }
      return JSON.stringify({ locked: document.body.classList.contains('member-locked'), pos: getComputedStyle(sel).position, clip: chain }); }));
    console.log('H', mode, await page.evaluate(() => document.documentElement.scrollHeight));
    await page.screenshot({ path: `${OUT}admin-${mode}${process.env.ADM_W ? '-' + process.env.ADM_W : ''}.png` });
    await page.screenshot({ path: `${OUT}admin-${mode}-full.png`, fullPage: true });
    await satinChecks(page, `${mode}-admin${process.env.ADM_W ? '-' + process.env.ADM_W : ''}`);
  });
  test(`admin ${mode} edit`, async ({ page }) => {
    await openAdmin(page, mode);
    const row = d => page.locator(`.day-row[data-date="2027-02-${d}"]`);
    await page.locator('#day-cb-2027-02-08').check({ force: true });
    await row('08').locator('.pill-annual_leave').click();
    await page.locator('#day-cb-2027-02-09').check({ force: true });
    await row('09').locator('.pill-shift').click();
    await row('09').locator('.day-start').fill('14:00');
    await row('09').locator('.day-end').fill('22:30');
    await row('09').locator('.day-end').blur();
    await page.locator('#day-cb-2027-02-10').check({ force: true });
    await page.waitForTimeout(400);
    await page.evaluate(() => { const g = document.querySelector('.week-grid-header'); window.scrollTo(0, g.getBoundingClientRect().top + window.scrollY - 70); });
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${OUT}admin-${mode}-edit.png` });
    await satinChecks(page, `${mode}-admin-edit`);
  });
}

// THE THREE FOLDED SECTIONS, opened: Record Annual Leave, Record Absence and Saved Changes, with a fuller record.
// Writes out/admin-<mode>-<section>.png (each card) and out/admin-<mode>-sections.png (the page from Leave down).
for (const mode of ['current', 'satin']) test(`admin ${mode} sections`, async ({ page }) => {
  await openAdmin(page, mode, true);
  for (const id of ['alChevron', 'sickChevron', 'overridesChevron']) { await page.locator('#' + id).click(); await page.waitForTimeout(250); }
  // A range chosen in each: three days' leave (15–17 Feb), two days' absence (25–26 Feb).
  const day = (picker, iso) => page.locator(`#${picker} .rp-day[data-iso="${iso}"]`).filter({ visible: true }).first();
  await day('alRangePicker', '2027-02-15').click(); await day('alRangePicker', '2027-02-17').click();
  await day('sickRangePicker', '2027-02-25').click(); await day('sickRangePicker', '2027-02-26').click();
  await page.waitForTimeout(800);
  for (const [card, name] of [['#book-annual-leave', 'leave'], ['#record-sick-days', 'absence'], ['#overridesCard', 'saved']])
    await page.locator(card).screenshot({ path: `${OUT}admin-${mode}-${name}.png` });
  await satinChecks(page, `${mode}-admin-sections`);
  if (process.env.ADM_DUMP) console.log('DUMP', await page.evaluate(sel => document.querySelector(sel)?.outerHTML.replace(/\s+/g, ' ').slice(0, 6000), process.env.ADM_DUMP));
});

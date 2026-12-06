// The ADMIN page: today's, and in the Satin language (livery-admin-satin.css), at 375px on 10 Feb 2027 with
// one saved change (Rest Day Working on Saturday). Writes, per mode (current | satin):
//   out/admin-<mode>.png       the first screen
//   out/admin-<mode>-full.png  the whole page
//   out/admin-<mode>-edit.png  mid-edit: Monday leave, Tuesday a shift with times, today ticked with no type
// and logs each page's height. ADM_DUMP='<selector>' prints that element's structure.
import { test } from '../../e2e/fixtures.js';
import { seedMemberSession, waitForReadsToLand } from '../../e2e/helpers.js';
import { readFileSync, mkdirSync } from 'node:fs';
import { satinChecks } from './satin-checks.mjs';
const OUT = new URL('./out/', import.meta.url).pathname; mkdirSync(OUT, { recursive: true });
const CSS = () => readFileSync(new URL('./livery-admin-satin.css', import.meta.url), 'utf8');
test.use({ deviceScaleFactor: 3, hasTouch: true, isMobile: true });

/** @param {import('@playwright/test').Page} page @param {string} mode */
async function open(page, mode, sections = false) {
  if (sections) await page.addInitScript(() => { /** @type {any} */ (window).__ADM_SECTIONS = true; });
  await page.setViewportSize({ width: Number(process.env.ADM_W || 375), height: Number(process.env.SATIN_VH || 812) });
  await page.clock.setFixedTime(new Date(2027, 1, 10, 9, 0));
  await page.addInitScript(() => {
    const w = /** @type {any} */ (window); w.__E2E = w.__E2E || {};
    w.__E2E.docs = [{ id: 'ovFeb13', memberName: 'G. Miller', date: '2027-02-13', type: 'rdw', value: '07:00-15:00', note: '' }];
    // SECTIONS: a fuller record, so Saved Changes, Leave and Absence have rows to show.
    if (/** @type {any} */ (window).__ADM_SECTIONS) w.__E2E.docs.push(
      { id: 'ovFeb11', memberName: 'G. Miller', date: '2027-02-11', type: 'shift', value: '14:00-22:30', note: '' },
      { id: 'ovFeb23', memberName: 'G. Miller', date: '2027-02-23', type: 'annual_leave', value: 'AL', note: '' },
      { id: 'ovFeb24', memberName: 'G. Miller', date: '2027-02-24', type: 'annual_leave', value: 'AL', note: '' },
      { id: 'ovMar02', memberName: 'G. Miller', date: '2027-03-02', type: 'sick', value: 'SICK', note: '' });
  });
  await page.route('**/__adm.css', r => r.fulfill({ status: 200, contentType: 'text/css', body: CSS() }));
  await seedMemberSession(page, 'G. Miller');
  await page.goto('/admin.html');
  await page.waitForSelector('.day-row', { timeout: 15000 });
  await waitForReadsToLand(page).catch(() => {});
  await page.waitForTimeout(800);
  if (mode === 'satin') await page.evaluate(() => new Promise(done => {
    const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = '/__adm.css'; l.onload = done; document.head.append(l);
    document.body.classList.add('satinadmin');
    // The masthead: the name in two weights (a build writes it).
    const h1 = document.querySelector('.app-header h1');
    h1.innerHTML = '<span class="sp-w1">Marylebone</span><span class="sp-w2">Roster</span>';
    // WHO joins the week's quiet line, as the month's name joins its subtitle (a build renders it there).
    const sub = Object.assign(document.createElement('div'), { className: 'sp-sub' });
    sub.append(document.getElementById('fieldMemberTrigger'), document.getElementById('fieldMember'), document.getElementById('thisWeekBtn'));
    document.querySelector('.week-nav').append(sub);
    // Today's date in the navy pill, as Team's day head and the month's cell draw it (a build renders it).
    const date = document.querySelector('.day-row.today .day-date');
    const txt = date && [...date.childNodes].find(n => n.nodeType === 3 && /\d/.test(n.textContent));
    if (txt) { const [num, ...rest] = txt.textContent.trim().split(' ');
      txt.replaceWith(Object.assign(document.createElement('span'), { className: 'sp-today-num', textContent: num }), ' ' + rest.join(' ')); }
    // A folded section's datum ("2027: 32 left", the Saved count) leads its hint's line (a build renders it there).
    for (const h of document.querySelectorAll('.card-header-toggle')) { const chip = h.querySelector('.card-year-chip'), hint = h.querySelector('.hint'); if (chip && hint) hint.prepend(chip); }
    // The heading sticks for a manager; a hairline marks it only while it is stuck (a build has the same line).
    const sel = document.querySelector('.selectors'); const mark = document.createElement('div'); sel.before(mark);
    new IntersectionObserver(([e]) => sel.classList.toggle('is-stuck', !e.isIntersecting && e.boundingClientRect.top < 0)).observe(mark);
  }));
  await page.waitForTimeout(400);
}

for (const mode of ['current', 'satin']) {
  test(`admin ${mode}`, async ({ page }) => {
    await open(page, mode);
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
    await open(page, mode);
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
  await open(page, mode, true);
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

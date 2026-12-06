// ADMIN, DRESSED: today's page, or the Satin one (livery-admin-satin.css plus the DOM moves a build would make).
// Shared by admin.spec.mjs and adminstates.spec.mjs. 375px, 10 Feb 2027, G. Miller, a saved RDW on Saturday;
// `sections` adds a fuller record (a shift change, two days' leave, an absence).
import { seedMemberSession, waitForReadsToLand } from '../../e2e/helpers.js';
import { readFileSync } from 'node:fs';
const CSS = () => readFileSync(new URL('./livery-admin-satin.css', import.meta.url), 'utf8');

export /** @param {import('@playwright/test').Page} page @param {string} mode */
async function openAdmin(page, mode, sections = false) {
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


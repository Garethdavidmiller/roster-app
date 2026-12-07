// ADMIN, DRESSED: today's page, or the Satin one (livery-admin-satin.css plus the DOM moves a build would make).
// Shared by admin.spec.mjs and adminstates.spec.mjs. 375px, 10 Feb 2027, G. Miller, a saved RDW on Saturday;
// `sections` adds a fuller record (a shift change, two days' leave, an absence).
import { seedMemberSession, waitForReadsToLand } from '../../e2e/helpers.js';
import { readFileSync } from 'node:fs';
const CSS = () => ['./livery-admin-satin.css', './livery-overlays-satin.css'].map(f => readFileSync(new URL(f, import.meta.url), 'utf8')).join('\n');

/* THE TIPS' WORDS, AS APPROVED FOR SATIN (owner, 6 Dec 2026 — SATIN_DESIGN_LANGUAGE.md → Words). Today's three lines
   describe today's colours (a gold row, a gold edge, cream rows) and stay true of the live app until Satin's colours
   ship, so the live file is unchanged; under Satin the page is served these, exactly as a build would write them.
   Each replacement must find its line, or the prototype stops: a search that finds nothing would leave today's
   words on Satin's screen and look like success. */
export const SATIN_TIPS = [
  ['The row turns <strong>gold</strong>, with a gold edge, to show it is ready to save;',
   'The row takes the colour of what it will become — teal for leave, and so on — to show it is ready to save;'],
  ['A ticked day with no type yet has the gold edge only, and saves nothing until it has one.',
   'A ticked day with no type yet is shaded lightly, and saves nothing until it has one.'],
  ['A row already carrying a change is <strong>cream</strong>. Saving over one replaces what was there, so check the cream rows before you save.',
   'A row already carrying a change shows <strong>Saved</strong> beside its date. Saving over one replaces what was there, so check those rows before you save.'],
];

export /** @param {import('@playwright/test').Page} page @param {string} mode */
async function openAdmin(page, mode, sections = false, extraDocs = []) {
  if (sections) await page.addInitScript(() => { /** @type {any} */ (window).__ADM_SECTIONS = true; });
  if (extraDocs.length) await page.addInitScript(d => { /** @type {any} */ (window).__ADM_EXTRA = d; }, extraDocs);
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
    if (/** @type {any} */ (window).__ADM_EXTRA) w.__E2E.docs.push(.../** @type {any} */ (window).__ADM_EXTRA);
  });
  await page.route('**/__adm.css', r => r.fulfill({ status: 200, contentType: 'text/css', body: CSS() }));
  if (mode === 'satin') await page.route('**/admin-tips.js', async r => {
    const res = await r.fetch(); let body = await res.text();
    for (const [was, now] of SATIN_TIPS) {
      if (!body.includes(was)) throw new Error(`admin-tips.js no longer holds: ${was.slice(0, 60)}…`);
      body = body.replace(was, now);
    }
    await r.fulfill({ response: res, body });
  });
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
    // THE YEAR'S LEAVE AS A BAR: what is taken, what is booked and what is left, drawn to the allowance (a build
    // writes it in admin-al-banner.js beside the figures; here it follows them).
    const nums = document.querySelector('#alBanner .al-banner-numbers');
    if (nums && !nums.querySelector('.sp-al-meter')) {
      const meter = Object.assign(document.createElement('div'), { className: 'sp-al-meter', innerHTML: '<i class="sp-t"></i><i class="sp-b"></i>' });
      meter.setAttribute('aria-hidden', 'true'); nums.append(meter);
      const fig = id => Number(document.getElementById(id)?.textContent) || 0;
      const draw = () => {
        const ent = fig('alBannerEntitlement'), t = fig('alBannerTaken'), b = fig('alBannerBooked');
        const pct = n => ent > 0 ? Math.min(100, Math.max(0, n / ent * 100)) : 0;
        meter.style.setProperty('--t', pct(t) + '%'); meter.style.setProperty('--b', Math.min(pct(b), 100 - pct(t)) + '%');
      };
      draw(); new MutationObserver(draw).observe(document.getElementById('alBanner'), { subtree: true, childList: true, characterData: true });
    }
    // The heading sticks for a manager; a hairline marks it only while it is stuck (a build has the same line).
    const sel = document.querySelector('.selectors'); const mark = document.createElement('div'); sel.before(mark);
    new IntersectionObserver(([e]) => sel.classList.toggle('is-stuck', !e.isIntersecting && e.boundingClientRect.top < 0)).observe(mark);
  }));
  await page.waitForTimeout(400);
}


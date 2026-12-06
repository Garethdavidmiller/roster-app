// EVERY POP-UP, today's and Satin's (livery-overlays-satin.css, shared by the Calendar and Admin). Writes
// out/pop-<scene>-<mode>.png. Calendar scenes open on the Calendar; `admin-` scenes on Admin.
// One-time notices are SHOWN with the classes their lightbox sets on open (`visible`, `open`): which notice a device
// is offered depends on dates and flags the test does not own, and the look is what is under test.
import { test } from '../../e2e/fixtures.js';
import { readFileSync, mkdirSync } from 'node:fs';
import { openSatinCalendar } from './satin-dress.mjs';
import { openAdmin } from './admin-dress.mjs';
import { satinChecks } from './satin-checks.mjs';
const OUT = new URL('./out/', import.meta.url).pathname; mkdirSync(OUT, { recursive: true });
const read = f => readFileSync(new URL('./' + f, import.meta.url), 'utf8');
test.use({ deviceScaleFactor: 3, hasTouch: true, isMobile: true });

/** The DOM a build would write for Satin's pop-ups: a notice's section as a page TILE beside its title, its word
 *  leading the date line; the app's name in two weights in About. */
async function satinPopupMarkup(page) {
  await page.evaluate(() => {
    for (const head of document.querySelectorAll('.notice-head')) {
      const badge = head.querySelector('.notice-badge'); if (!badge || head.querySelector('.sp-ptile')) continue;
      const [emoji, ...words] = badge.textContent.trim().split(/\s+/);
      const page = (badge.className.match(/notice-badge--(\w+)/) || [])[1] || 'general';
      const tile = Object.assign(document.createElement('span'), { className: 'sp-ptile', textContent: emoji }); tile.dataset.page = page; tile.setAttribute('aria-hidden', 'true');
      head.prepend(tile);
      const date = head.querySelector('.notice-date');
      if (date) date.textContent = `${words.join(' ')} · ${date.textContent.trim()}`;
    }
    const name = document.querySelector('#iconLightboxContent > .lightbox-app-name');
    if (name && !name.querySelector('.sp-w1')) name.innerHTML = '<span class="sp-w1">Marylebone</span> <span class="sp-w2">Roster</span>';
  });
}
const show = (page, id) => page.evaluate(i => { const o = document.getElementById(i); o.classList.add('visible'); requestAnimationFrame(() => o.classList.add('open')); }, id);
const seedNotices = page => page.addInitScript(() => {
  const now = Date.now();
  try { localStorage.setItem('myb_app_notices', JSON.stringify([
    { id: 'timetable-soon-2026', title: 'The new timetable starts on Sunday', section: 'Trains', date: '16 Nov 2026', body: 'Chiltern’s trains move to the new timetable on Sunday 13 December.', archivedAt: now },
    { id: 'beatles-2026', title: 'The Beatles at Marylebone', section: 'History', date: '6 Dec 2026', body: 'The opening of A Hard Day’s Night was filmed here in 1964.', archivedAt: now - 1000 },
  ])); } catch {}
});

const SCENES = {
  'about':        { page: 'cal', act: p => p.locator('.title-icon').click() },
  'month-jump':   { page: 'cal', act: p => p.locator('.month-year').click() },
  'name-list':    { page: 'cal', act: p => p.locator('#teamMemberSelectTrigger').click() },
  'app-notices':  { page: 'cal', seed: seedNotices, act: async p => {
                      await p.locator('#navMenuBtn').click(); await p.waitForTimeout(400);
                      const link = p.locator('.nav-panel-link--notices');
                      if (!(await link.isVisible())) { await p.locator('#navGuidesToggle').click(); await p.waitForTimeout(300); }
                      await link.click(); } },
  'notice':       { page: 'cal', act: p => show(p, 'timetableSoonNoticeLb') },
  'history-notice': { page: 'cal', act: p => show(p, 'beatlesNoticeLb') },
  'confirm':      { page: 'cal', act: p => p.evaluate(() => import('./overlay.js').then(m => { m.confirmDialog({ title: 'Delete this change?',
                      message: 'Monday 8 February goes back to its rostered shift. You can record it again at any time.', confirmLabel: 'Delete', danger: true }); })) },
  'admin-about':  { page: 'admin', act: async p => { await p.locator('#navMenuBtn').click(); await p.waitForTimeout(400); await p.locator('#navPanelBrand').click(); } },
};

for (const [scene, s] of Object.entries(SCENES)) for (const mode of ['current', 'satin']) test(`pop ${scene} ${mode}`, async ({ page }) => {
  if (s.seed) await s.seed(page);
  if (s.page === 'admin') await openAdmin(page, mode);
  else await openSatinCalendar(page, { mode: mode === 'satin' ? 'satinsub' : 'current', CSS: read('livery-page-satin.css') });
  if (mode === 'satin') await satinPopupMarkup(page);
  await s.act(page);
  await page.waitForTimeout(900);
  // A list's group label carries its count, as "Who's on with me"'s roles do (a build writes it).
  if (mode === 'satin') await page.evaluate(() => { for (const g of document.querySelectorAll('.picker-group')) {
    const l = g.querySelector('.picker-group-label'); if (l) l.dataset.count = String(g.querySelectorAll('.picker-opt').length); } });
  await page.screenshot({ path: `${OUT}pop-${scene}-${mode}.png` });
  await satinChecks(page, `${mode}-pop-${scene}`);
});

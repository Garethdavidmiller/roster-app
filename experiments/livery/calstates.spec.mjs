// THE CALENDAR'S AND THE MENU'S LESS COMMON STATES, today's and Satin's — the ones the earlier passes had not
// photographed. Writes out/cal-<scene>-<mode>.png. Each is SHOWN by the markup and classes the page itself sets
// (the strips' display, the sync chip's class, the stale-name banner's own function), because what is under test
// is the look, not the trigger.
import { test } from '../../e2e/fixtures.js';
import { readFileSync, mkdirSync } from 'node:fs';
import { openSatinCalendar } from './satin-dress.mjs';
import { satinChecks } from './satin-checks.mjs';
const OUT = new URL('./out/', import.meta.url).pathname; mkdirSync(OUT, { recursive: true });
const read = f => readFileSync(new URL('./' + f, import.meta.url), 'utf8');
test.use({ deviceScaleFactor: 3, hasTouch: true, isMobile: true });

const chip = (p, cls, text) => p.evaluate(([c, t]) => { const h = document.querySelector('.calendar-header');
  const b = Object.assign(document.createElement('button'), { type: 'button', className: c, textContent: t }); h.append(b); }, [cls, text]);
const SCENES = {
  'notif-strip':   { act: p => p.evaluate(() => { document.getElementById('notifPrompt').style.display = ''; }) },
  'install-strip': { act: p => p.evaluate(() => { const s = document.getElementById('installPrompt'); s.style.display = ''; document.getElementById('installPromptAction').hidden = false; }) },
  'sync-updating': { act: p => chip(p, 'sync-chip', '↻ Updating shifts…') },
  'sync-failed':   { act: p => chip(p, 'sync-chip sync-chip-error', '⚠ Couldn’t update — try again') },
  'stale-name':    { act: p => p.evaluate(() => import('./calendar-member-messages.js').then(m => m.showStaleMemberBanner('A. Former', 'G. Miller'))) },
  'team-ces':      { act: async (p, mode) => { await p.locator('#teamViewBtn').click(); await p.waitForTimeout(700); await p.locator('.grade-tab', { hasText: 'CES' }).first().click();
                      await p.waitForTimeout(400); if (mode === 'satin') await p.evaluate(() => { const a = document.getElementById('tvPrevWeek'), b = document.getElementById('tvNextWeek'); if (a) a.textContent = '‹'; if (b) b.textContent = '›'; }); } },
  'nav-search':    { act: async (p, mode) => { await p.locator('#navMenuBtn').click(); await p.waitForTimeout(400); await dressNav(p, mode);
                      if (!(await p.locator('#navGuideSearchInput').isVisible())) { await p.locator('#navGuidesToggle').click(); await p.waitForTimeout(300); }
                      await p.locator('#navGuideSearchInput').fill('annual leave'); await p.waitForTimeout(700); } },
  'nav-search-none': { act: async (p, mode) => { await p.locator('#navMenuBtn').click(); await p.waitForTimeout(400); await dressNav(p, mode);
                      if (!(await p.locator('#navGuideSearchInput').isVisible())) { await p.locator('#navGuidesToggle').click(); await p.waitForTimeout(300); }
                      await p.locator('#navGuideSearchInput').fill('zebra crossing'); await p.waitForTimeout(700); } },
};
/** The menu as Satin's navpanel spec dresses it: each page's emoji on its own tile (a build writes the tile). */
const dressNav = (p, mode) => mode === 'satin' && p.evaluate(() => { for (const el of document.querySelectorAll('.nav-panel-pill')) {
  if (el.querySelector('.sp-ico')) continue; const t = el.textContent.trim(); const i = t.indexOf(' ');
  el.innerHTML = `<span class="sp-ico" aria-hidden="true">${t.slice(0, i)}</span><span>${t.slice(i + 1)}</span>`; } });
const CSS = () => ['../../design/satin/index/calendar.css', '../../design/satin/index/team.css', '../../design/satin/shared/nav.css'].map(read).join('\n');
for (const [scene, s] of Object.entries(SCENES)) for (const mode of ['current', 'satin']) test(`cal ${scene} ${mode}`, async ({ page }) => {
  await openSatinCalendar(page, { mode: mode === 'satin' ? 'satinsub' : 'current', CSS: CSS() });
  if (mode === 'satin') await page.evaluate(() => document.body.classList.add('satinteam', 'satinnav'));
  await s.act(page, mode);
  await page.waitForTimeout(800);
  await page.screenshot({ path: `${OUT}cal-${scene}-${mode}.png` });
  if (process.env.CAL_DUMP) console.log('DUMP', scene, await page.evaluate(q => document.querySelector(q)?.outerHTML.replace(/\s+/g, ' ').slice(0, 2500), process.env.CAL_DUMP));
  await satinChecks(page, `${mode}-cal-${scene}`);
});

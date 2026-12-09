// TEMPORARY — photographs every card page's states today and under the colour register (zz-proto.mjs). Not committed.
import { test } from '../../e2e/fixtures.js';
import { CONFIG } from '../../roster-data.js';
import { seedSession, seedMemberSession, seedCalendarMember, suppressCalendarNotices } from '../../e2e/helpers.js';
import { mkdirSync } from 'node:fs';
import { applyProto } from './zz-proto.mjs';
const OUT = new URL('./out/proto/', import.meta.url).pathname; mkdirSync(OUT, { recursive: true });
test.use({ isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
const on = p => p.addInitScript(() => { for (const k of ['myb_satin_calendar', 'myb_notif_prompt_done', 'myb_links_selector_welcome_seen', 'myb_links_welcome_seen']) localStorage.setItem(k, '1'); });
const adm = async p => { await p.clock.setFixedTime(new Date(2026, 11, 21, 9, 0)); await p.addInitScript(() => { const w = /** @type {any} */ (window); w.__E2E = { docs: [
    { id: 'a', memberName: 'G. Miller', date: '2026-12-02', type: 'shift', value: '14:00-22:30', note: '' }, { id: 'b', memberName: 'G. Miller', date: '2026-12-05', type: 'rdw', value: '07:00-15:00', note: '' },
    { id: 'c', memberName: 'G. Miller', date: '2026-12-11', type: 'annual_leave', value: 'AL', note: '' }, { id: 'd', memberName: 'G. Miller', date: '2026-12-15', type: 'sick', value: 'SICK', note: '' },
    { id: 'e', memberName: 'G. Miller', date: '2026-12-23', type: 'rdw', value: '08:00-16:00', note: '' }] }; });
  await seedMemberSession(p, 'G. Miller'); await on(p); await p.goto('/admin.html'); await p.waitForSelector('.day-row'); await p.waitForTimeout(600); };
const row = (p, d) => p.locator(`.day-row[data-date="2026-12-${d}"]`);
const tick = async (p, d) => { await p.locator(`#day-cb-2026-12-${d}`).check({ force: true }); await p.waitForTimeout(150); };
const nl = async p => { await seedMemberSession(p, 'G. Miller'); await on(p); await p.goto('/newlink.html'); await p.locator('.nl-name-title').first().waitFor(); };
const tr = async p => { await p.clock.setFixedTime(new Date(2026, 11, 8, 9, 0)); await seedMemberSession(p, 'G. Miller'); await on(p); await p.goto('/trains.html'); await p.locator('#trChanges *').first().waitFor({ state: 'attached' }); };
const sel = async p => { await p.clock.setFixedTime(new Date('2026-11-27T09:00:00Z')); await seedSession(p, CONFIG.ADMIN_NAMES[0]); await on(p); await p.goto('/links-selector.html?proposal=LC-26-T10&line=7'); await p.locator('.month-year').waitFor(); };

/** name → [open, scroll-to (selector or null for the top), lift] */
export const STATES = {
  'admin-week':    [adm, '.day-row', 60],
  'admin-editing': [async p => { await adm(p); await tick(p, '24'); await row(p, '24').locator('.pill-annual_leave').click(); }, '.day-row', 60],
  'admin-ticked':  [async p => { await adm(p); await tick(p, '22'); }, '.day-row', 60],
  'admin-other':   [async p => { await adm(p); await tick(p, '22'); await row(p, '22').locator('.pill-other').click(); await p.waitForTimeout(150); await row(p, '22').locator('.other-flavour-btn').first().click(); }, '.day-row[data-date="2026-12-21"]', 60],
  'admin-leave':   [async p => { await adm(p); await p.locator('#alChevron').click(); await p.waitForTimeout(300); }, '#book-annual-leave', 70],
  'admin-range':   [async p => { await adm(p); await p.locator('#alChevron').click(); await p.waitForTimeout(300);
                     for (const d of ['2026-12-28', '2026-12-31']) await p.locator(`#alRangePicker .rp-day[data-iso="${d}"]`).filter({ visible: true }).first().click(); }, '#alRangePicker', 120],
  'admin-saved':   [async p => { await adm(p); await p.locator('#overridesChevron').click(); await p.waitForTimeout(400); }, '#overridesCard', 70],
  'settings':      [async p => { await seedMemberSession(p, 'G. Miller'); await on(p); await p.goto('/settings.html'); await p.waitForTimeout(1200);
                     await p.evaluate(() => { for (const c of document.querySelectorAll('.card-collapsible-body.open')) c.closest('.card')?.querySelector('.collapse-chevron')?.click(); }); }, null, 0],
  'settings-lower':[async p => { await seedMemberSession(p, 'G. Miller'); await on(p); await p.goto('/settings.html'); await p.waitForTimeout(1200); }, '#notificationsCard', 70],
  'newlink-means': [async p => { await nl(p); await p.locator('#nlPersonaChips button[data-persona="lates"]').click(); }, '#nlMeansCard', 70],
  'newlink-weeks': [nl, '#nlWeeksCard', 70],
  'selector-jan':  [sel, '.month-year', 70],
  'trains-changes':[tr, '#trChangesCard', 70],
  'trains-sat':    [async p => { await tr(p); await p.locator('.tr-tab[data-day="SO"]').click(); }, '#trChangesCard', 70],
  'trains-station':[async p => { await tr(p); await p.locator('.tr-tab[data-view="stations"]').click(); await p.locator('#trStationInput').fill('Aylesbury'); await p.waitForTimeout(300);
                     await p.locator('#trStationPicks button').first().click(); }, '#trStationsCard', 70],
  'calendar':      [async p => { await seedCalendarMember(p, CONFIG.ADMIN_NAMES[0]); await suppressCalendarNotices(p); await on(p); await p.goto('/'); await p.locator('.calendar-day .sf-body').first().waitFor({ state: 'attached' }); }, null, 0],
};
for (const [name, [open, to, lift]] of Object.entries(STATES)) for (const mode of ['now', 'proto']) test(`${name} ${mode}`, async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 }); await open(page); await page.waitForTimeout(700);
  if (mode === 'proto') await applyProto(page);
  if (to) await page.evaluate(([s, l]) => { const e = document.querySelector(s); if (e) scrollTo(0, e.getBoundingClientRect().top + scrollY - l); }, [to, lift]);
  else await page.evaluate(() => scrollTo(0, 0));
  await page.waitForTimeout(350); await page.screenshot({ path: `${OUT}${name}-${mode}.png` });
});

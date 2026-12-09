// TEMPORARY — whole-page photos of every Satin page, to plan the colour prototype. Not committed.
import { test } from '../../e2e/fixtures.js';
import { CONFIG } from '../../roster-data.js';
import { seedSession, seedMemberSession } from '../../e2e/helpers.js';
import { mkdirSync } from 'node:fs';
const OUT = new URL('./out/whole/', import.meta.url).pathname; mkdirSync(OUT, { recursive: true });
test.use({ isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
const on = p => p.addInitScript(() => { for (const k of ['myb_satin_calendar', 'myb_notif_prompt_done', 'myb_links_selector_welcome_seen', 'myb_links_welcome_seen']) localStorage.setItem(k, '1'); });
const S = {
  newlink: async p => { await seedMemberSession(p, 'G. Miller'); await on(p); await p.goto('/newlink.html'); await p.locator('.nl-name-title').first().waitFor(); },
  trains: async p => { await p.clock.setFixedTime(new Date(2026, 11, 8, 9, 0)); await seedMemberSession(p, 'G. Miller'); await on(p); await p.goto('/trains.html'); await p.locator('#trChanges *').first().waitFor({ state: 'attached' }); },
  'trains-stations': async p => { await S.trains(p); await p.locator('.tr-tab[data-view="stations"]').click(); await p.locator('#trStationInput').fill('Aylesbury'); await p.waitForTimeout(300); await p.locator('#trStationPicks button').first().click(); },
  'trains-grid': async p => { await S.trains(p); await p.locator('.tr-tab[data-view="grid"]').click(); },
  'selector-feb': async p => { await p.clock.setFixedTime(new Date('2027-02-10T09:00:00Z')); await seedSession(p, CONFIG.ADMIN_NAMES[0]); await on(p); await p.goto('/links-selector.html?proposal=LC-26-T10&line=7'); await p.locator('.month-year').waitFor(); },
  guide: async p => { await on(p); await p.goto('/railcard-guide.html?from=admin.html'); },
  'admin-sections': async p => { await p.clock.setFixedTime(new Date(2026, 11, 21, 9, 0)); await p.addInitScript(() => { const w = /** @type {any} */ (window); w.__E2E = { docs: [
      { id: 'a', memberName: 'G. Miller', date: '2026-12-02', type: 'shift', value: '14:00-22:30', note: '' }, { id: 'b', memberName: 'G. Miller', date: '2026-12-05', type: 'rdw', value: '07:00-15:00', note: '' },
      { id: 'c', memberName: 'G. Miller', date: '2026-12-11', type: 'annual_leave', value: 'AL', note: '' }, { id: 'd', memberName: 'G. Miller', date: '2026-12-15', type: 'sick', value: 'SICK', note: '' }] }; });
    await seedMemberSession(p, 'G. Miller'); await on(p); await p.goto('/admin.html'); await p.waitForSelector('.day-row'); await p.waitForTimeout(600);
    for (const id of ['#overridesChevron', '#alChevron']) await p.locator(id).click().catch(() => {}); },
};
for (const [n, open] of Object.entries(S)) test(n, async ({ page }) => { await page.setViewportSize({ width: 375, height: 812 }); await open(page); await page.waitForTimeout(900);
  await page.screenshot({ path: `${OUT}${n}.png`, fullPage: true }); });

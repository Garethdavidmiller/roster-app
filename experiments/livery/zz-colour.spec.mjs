// TEMPORARY — the colour prototype (owner, 8 Dec 2026: "Prototype"). Real app, Satin on; CSS injected. Not committed.
import { test } from '../../e2e/fixtures.js';
import { CONFIG } from '../../roster-data.js';
import { seedMemberSession, seedCalendarMember, suppressCalendarNotices } from '../../e2e/helpers.js';
import { mkdirSync } from 'node:fs';
const OUT = new URL('./out/colour/', import.meta.url).pathname; mkdirSync(OUT, { recursive: true });
test.use({ isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
const on = p => p.addInitScript(() => { for (const k of ['myb_satin_calendar', 'myb_notif_prompt_done']) localStorage.setItem(k, '1'); });

// A — every day row wears its day, as the month's cell does: quiet for the roster, fuller for a change.
const ROWS = `
body.satinadmin .day-row:has(.col-base .badge-early) { --day: var(--orange); }
body.satinadmin .day-row:has(.col-base .badge-late)  { --day: var(--blue-sky); }
body.satinadmin .day-row:has(.col-base .badge-night) { --day: var(--night); }
body.satinadmin .day-row:has(.col-base .badge-spare) { --day: var(--purple); }
body.satinadmin .day-row:has(.col-base .badge-rdw)   { --day: var(--rdw); }
body.satinadmin .day-row:has(.col-base .badge-al)    { --day: var(--al); }
body.satinadmin .day-row:has(.col-base .badge-sick)  { --day: var(--absence); }
body.satinadmin .day-row:has(.col-base .badge-other) { --day: var(--other); }
body.satinadmin .day-row:not(.active):not(.selected):not(.has-override):has(.col-base .shift-badge:not(.badge-rest)) {
  background: color-mix(in oklab, var(--day) 12%, white); box-shadow: inset 0 0 0 1px color-mix(in oklab, var(--day) 40%, white); }
body.satinadmin .day-row.today:not(.active):not(.selected):not(.has-override):has(.col-base .shift-badge:not(.badge-rest)) {
  box-shadow: inset 0 0 0 2px var(--accent-gold); }
body.satinadmin .day-row:has(.col-base .badge-rest):not(.active):not(.selected):not(.has-override) { background: transparent; box-shadow: inset 0 0 0 1px var(--border-mid); }
body.satinadmin .day-row .col-base .shift-badge:not(.badge-rest) { background: white; box-shadow: 0 1px 2px rgba(0,22,48,.08); }
body.satinadmin .day-row.active, body.satinadmin .day-row.has-override, body.satinadmin .day-row.has-override.prefilled-existing {
  background: color-mix(in oklab, var(--k) 18%, white) !important; box-shadow: inset 0 0 0 1.5px color-mix(in oklab, var(--k) 55%, white); }
`;
const STRONG = ROWS + `
body.satinadmin .day-row:not(.active):not(.selected):not(.has-override):has(.col-base .shift-badge:not(.badge-rest)) {
  background: color-mix(in oklab, var(--day) 16%, white); box-shadow: inset 0 0 0 1px color-mix(in oklab, var(--day) 46%, white); }
body.satinadmin .day-row .col-base .shift-badge:not(.badge-rest) { background: white; color: var(--ink); }
body.satinadmin .day-row .col-day .day-name { color: color-mix(in oklab, var(--day, var(--primary-blue)) 30%, var(--primary-blue)); }
`;
// B — Settings' sections as the menu's rows: each its own tile and colour.
const TILES = `
body.satinsettings .card-header h2 > span[aria-hidden="true"] { display: inline-grid; place-items: center; width: 36px; height: 36px; margin-right: 6px;
  border-radius: 10px; font-size: var(--type-large); vertical-align: middle;
  background: color-mix(in oklab, var(--t) 16%, white); box-shadow: inset 0 0 0 1px color-mix(in oklab, var(--t) 46%, white); }
body.satinsettings #contactCard { --t: var(--blue-sky); }
body.satinsettings #passwordCard { --t: var(--accent-gold); }
body.satinsettings #notificationsCard { --t: var(--orange); }
body.satinsettings #deviceCard { --t: var(--green); }
body.satinsettings #satinCard { --t: var(--purple); }
body.satinsettings #payDataCard { --t: var(--al); }
`;
const adm = async p => {
  await p.setViewportSize({ width: 375, height: 812 });
  await p.clock.setFixedTime(new Date(2026, 11, 21, 9, 0));
  await p.addInitScript(() => { const w = /** @type {any} */ (window); w.__E2E = w.__E2E || {}; w.__E2E.docs = [
    ]; });
  await seedMemberSession(p, 'G. Miller'); await on(p);
  await p.goto('/admin.html'); await p.waitForSelector('.day-row'); await p.waitForTimeout(900);
};
const weekShot = async (p, path) => { const y = await p.evaluate(() => document.querySelector('.day-row').getBoundingClientRect().top + scrollY);
  await p.evaluate(y => scrollTo(0, y - 60), y); await p.waitForTimeout(300); await p.screenshot({ path }); };

for (const mode of ['now', 'colour', 'strong']) {
  test(`admin ${mode}`, async ({ page }) => { await adm(page); if (mode !== 'now') await page.addStyleTag({ content: mode === 'strong' ? STRONG : ROWS });
    await page.waitForTimeout(200); await weekShot(page, `${OUT}admin-${mode}.png`); });
  test(`admin editing ${mode}`, async ({ page }) => { await adm(page); if (mode !== 'now') await page.addStyleTag({ content: mode === 'strong' ? STRONG : ROWS });
    await page.locator('#day-cb-2026-12-24').check({ force: true }); await page.waitForTimeout(150);
    await page.locator('.day-row[data-date="2026-12-24"] .pill-annual_leave').click(); await page.waitForTimeout(400);
    await weekShot(page, `${OUT}admin-editing-${mode}.png`); });
  test(`settings ${mode}`, async ({ page }) => { await page.setViewportSize({ width: 375, height: 812 }); await seedMemberSession(page, 'G. Miller'); await on(page);
    await page.goto('/settings.html'); await page.waitForTimeout(900); if (mode === 'colour') await page.addStyleTag({ content: TILES });
    await page.evaluate(() => { for (const c of document.querySelectorAll('.card-collapsible-body.open')) c.closest('.card')?.querySelector('.collapse-chevron')?.click(); });
    await page.waitForTimeout(500); await page.screenshot({ path: `${OUT}settings-${mode}.png` }); });
}
test('calendar', async ({ page }) => { await page.setViewportSize({ width: 375, height: 812 }); await seedCalendarMember(page, CONFIG.ADMIN_NAMES[0]);
  await suppressCalendarNotices(page); await on(page); await page.goto('/'); await page.locator('.calendar-day .sf-body').first().waitFor({ state: 'attached' });
  await page.waitForTimeout(900); await page.screenshot({ path: `${OUT}calendar.png` }); });

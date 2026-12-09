import { test } from '../../e2e/fixtures.js';
import { mkdirSync } from 'node:fs';
import { seedMemberSession } from '../../e2e/helpers.js';
import { satinChecks } from './satin-checks.mjs';
const OUT = new URL('./out/real/', import.meta.url).pathname; mkdirSync(OUT, { recursive: true });
test.use({ deviceScaleFactor: 2, hasTouch: true, isMobile: true });
const W = Number(process.env.SATIN_W || 375);
for (const [name, url, wait] of [['pay', '/paycalc.html', '#netDisplay'], ['settings', '/settings.html', '#settingsSummary'], ['trains', '/trains.html', '#trChanges *'], ['newlink', '/newlink.html', '.sp-page-head']]) for (const mode of (process.env.MODES || 'off,on').split(',')) test(`real ${name} ${mode}`, async ({ page }) => {
  await page.setViewportSize({ width: W, height: 812 });
  await page.clock.setFixedTime(new Date('2026-11-07T09:00:00Z'));
  await seedMemberSession(page, 'G. Miller');
  await page.addInitScript(on => { localStorage.setItem('myb_pc_ns_migrated', '1'); localStorage.setItem('myb_pc_ytd_notice_2_shown', '1'); localStorage.setItem('myb_pc_gmiller_setup', '1');
    localStorage.setItem('myb_trains_overview_seen', '1'); if (on) localStorage.setItem('myb_satin_calendar', '1'); }, mode === 'on');
  await page.goto(url);
  await page.waitForSelector(mode === 'on' ? '.sp-page-head' : wait, { timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(1500);
  if (name === 'pay') { const b = page.locator('#fillFromRosterBtn'); if (await b.isVisible().catch(() => false)) { await b.click(); await page.waitForTimeout(800); } }
  await page.evaluate(() => scrollTo(0, 0));
  await page.screenshot({ path: `${OUT}${name}-${mode}.png` });
  await page.screenshot({ path: `${OUT}${name}-${mode}-full.png`, fullPage: true });
  await satinChecks(page, `real-${name}-${mode}`);
});

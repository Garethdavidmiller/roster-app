import { test } from '../../e2e/fixtures.js';
import { CONFIG } from '../../roster-data.js';
import { seedSession, seedCalendarMember, suppressCalendarNotices } from '../../e2e/helpers.js';
const OUT = new URL('./out/a11y/focus/', import.meta.url).pathname;
test.use({ isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
const on = p => p.addInitScript(() => { for (const k of ['myb_satin_calendar','myb_links_selector_welcome_seen','myb_links_welcome_seen','myb_notif_prompt_done']) localStorage.setItem(k, '1'); });
test('selector trigger', async ({ page }) => { await page.setViewportSize({ width: 375, height: 812 });
  await page.clock.setFixedTime(new Date('2026-11-27T09:00:00Z')); await seedSession(page, CONFIG.ADMIN_NAMES[0]); await on(page);
  await page.goto('/links-selector.html?proposal=LC-26-T10&line=7'); await page.locator('.month-year').waitFor(); await page.waitForTimeout(800);
  const t = page.locator('#selectorProposalTrigger'); await t.scrollIntoViewIfNeeded(); const b = await t.boundingBox();
  const clip = { x: 0, y: b.y - 16, width: 375, height: b.height + 32 };
  await page.screenshot({ path: `${OUT}z-selector-trigger-rest.png`, clip });
  for (let i = 0; i < 30; i++) { await page.keyboard.press('Tab'); if (await page.evaluate(() => document.activeElement?.id) === 'selectorProposalTrigger') break; }
  await page.waitForTimeout(300); const b2 = await t.boundingBox();
  await page.screenshot({ path: `${OUT}z-selector-trigger-focus.png`, clip: { x: 0, y: b2.y - 16, width: 375, height: b2.height + 32 } });
  console.log('active', await page.evaluate(() => document.activeElement?.id));
});
test('dock tabbed', async ({ page }) => { await page.setViewportSize({ width: 375, height: 812 });
  await seedCalendarMember(page, CONFIG.ADMIN_NAMES[0]); await suppressCalendarNotices(page); await on(page); await page.goto('/');
  await page.locator('.calendar-day .sf-body').first().waitFor({ state: 'attached' }); await page.waitForTimeout(800);
  for (let i = 0; i < 30; i++) { await page.keyboard.press('Tab'); if (await page.evaluate(() => document.activeElement?.id) === 'teamViewBtn') break; }
  await page.waitForTimeout(300); const b = await page.locator('#teamViewBtn').boundingBox();
  await page.screenshot({ path: `${OUT}z-dock-team-tabbed.png`, clip: { x: 0, y: b.y - 12, width: 375, height: b.height + 24 } });
});

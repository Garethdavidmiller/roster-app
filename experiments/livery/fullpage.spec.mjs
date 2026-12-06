// The real Calendar page and Team Week View, whole page, at 375px. Writes out/full-<tag>-*.png.
import { test } from '../../e2e/fixtures.js';
import { seedSession, seedMemberSession, seedCalendarMember, suppressCalendarNotices } from '../../e2e/helpers.js';
import { mkdirSync } from 'node:fs';
const OUT = new URL('./out/', import.meta.url).pathname; mkdirSync(OUT, { recursive: true });
const TAG = process.env.REAL_TAG || 'now';
test.use({ deviceScaleFactor: 2, hasTouch: true, isMobile: true });
async function open(page) {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.clock.setFixedTime(new Date(2027, 1, 10, 9, 0));
  await suppressCalendarNotices(page);
  await page.addInitScript(() => { try { localStorage.setItem('myb_notif_prompt_done', '1'); } catch {} });
  await seedSession(page, 'G. Miller'); await seedMemberSession(page, 'G. Miller'); await seedCalendarMember(page);
  await page.goto('/'); await page.waitForSelector('.shift-badge'); await page.waitForTimeout(1000);
}
test('calendar', async ({ page }) => { await open(page); await page.screenshot({ path: `${OUT}full-${TAG}-calendar.png`, fullPage: true }); });
test('team', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: /Team/ }).first().click(); await page.waitForSelector('.team-table'); await page.waitForTimeout(1200);
  await page.screenshot({ path: `${OUT}full-${TAG}-team.png`, fullPage: true });
});

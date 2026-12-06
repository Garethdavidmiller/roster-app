// The REAL app, as built (no prototype stylesheet): the month on a phone at 375 and 320px, today on a
// plain day and on a payday, and Team Week View. Writes out/real-*.png. Run it on two checkouts to compare.
import { test } from '../../e2e/fixtures.js';
import { seedSession, seedMemberSession, seedCalendarMember, suppressCalendarNotices } from '../../e2e/helpers.js';
import { mkdirSync } from 'node:fs';
const OUT = new URL('./out/', import.meta.url).pathname; mkdirSync(OUT, { recursive: true });
const TAG = process.env.REAL_TAG || 'now';
test.use({ deviceScaleFactor: 3, hasTouch: true, isMobile: true });
async function open(page, width, day) {
  await page.setViewportSize({ width, height: 812 });
  await page.clock.setFixedTime(new Date(2027, 1, day, 9, 0));
  await suppressCalendarNotices(page);
  await page.addInitScript(() => { try { localStorage.setItem('myb_notif_prompt_done', '1'); } catch {} });
  await seedSession(page, 'G. Miller'); await seedMemberSession(page, 'G. Miller'); await seedCalendarMember(page);
  await page.goto('/'); await page.waitForSelector('.shift-badge'); await page.waitForTimeout(900);
}
for (const [width, day] of [[375, 10], [320, 12]]) test(`month ${width} day ${day}`, async ({ page }) => {
  await open(page, width, day);
  const grid = page.locator('.calendar-grid').first(); const b = await grid.boundingBox();
  await page.screenshot({ path: `${OUT}real-${TAG}-month-${width}-${day}.png`, clip: { x: 0, y: b.y - 8, width, height: b.height + 16 } });
});
test('team 375', async ({ page }) => {
  await open(page, 375, 10);
  await page.getByRole('button', { name: /Team/ }).first().click(); await page.waitForSelector('.team-table'); await page.waitForTimeout(1200);
  const b = await page.locator('.team-table-wrap').first().boundingBox();
  await page.screenshot({ path: `${OUT}real-${TAG}-team-375.png`, clip: { x: 0, y: b.y - 4, width: 375, height: 260 } });
});
test('day sheet on today 375', async ({ page }) => {
  await open(page, 375, 10);
  await page.locator('.calendar-day.today').click(); await page.waitForTimeout(900);
  await page.screenshot({ path: `${OUT}real-${TAG}-sheet-375.png` });
});
test('legend 375', async ({ page }) => {
  await open(page, 375, 10);
  const l = page.locator('.legend').first(); await l.scrollIntoViewIfNeeded(); await page.waitForTimeout(300);
  await l.screenshot({ path: `${OUT}real-${TAG}-legend-375.png` });
});
test.describe('desktop', () => {
  test.use({ isMobile: false, hasTouch: false, deviceScaleFactor: 2 });
  test('month 1280', async ({ page }) => {
    await open(page, 1280, 10); await page.setViewportSize({ width: 1280, height: 900 }); await page.waitForTimeout(500);
    const b = await page.locator('.calendar-grid').first().boundingBox();
    await page.screenshot({ path: `${OUT}real-${TAG}-month-1280.png`, clip: { x: b.x - 10, y: b.y - 10, width: b.width + 20, height: Math.min(b.height + 20, 520) } });
  });
});

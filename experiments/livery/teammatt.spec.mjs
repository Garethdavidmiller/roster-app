// Team Week View as it is, and with the Matt detail (livery-team-matt.css). Writes out/teammatt-*.png.
import { test } from '../../e2e/fixtures.js';
import { seedSession, seedMemberSession, seedCalendarMember, suppressCalendarNotices } from '../../e2e/helpers.js';
import { readFileSync, mkdirSync } from 'node:fs';
const OUT = new URL('./out/', import.meta.url).pathname; mkdirSync(OUT, { recursive: true });
const CSS = readFileSync(new URL('./livery-team-matt.css', import.meta.url), 'utf8');
test.use({ deviceScaleFactor: 3, hasTouch: true, isMobile: true });
for (const mode of ['current', 'matt']) test(mode, async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.clock.setFixedTime(new Date(2027, 1, 10, 9, 0));
  await page.route('**/__tm.css', r => r.fulfill({ status: 200, contentType: 'text/css', body: CSS }));
  await suppressCalendarNotices(page);
  await page.addInitScript(() => { try { localStorage.setItem('myb_notif_prompt_done', '1'); } catch {} });
  await seedSession(page, 'G. Miller'); await seedMemberSession(page, 'G. Miller'); await seedCalendarMember(page);
  await page.goto('/'); await page.waitForSelector('.shift-badge'); await page.waitForTimeout(800);
  await page.getByRole('button', { name: /Team/ }).first().click(); await page.waitForSelector('.team-table'); await page.waitForTimeout(1200);
  if (mode === 'matt') { await page.evaluate(() => { const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = '/__tm.css'; document.head.append(l); document.body.classList.add('teammatt'); }); await page.waitForTimeout(400); }
  const wrap = page.locator('.team-table-wrap').first();
  const box = await wrap.boundingBox();
  await page.screenshot({ path: `${OUT}teammatt-${mode}.png`, clip: { x: 0, y: box.y - 4, width: 375, height: 330 } });
});

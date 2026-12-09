import { test } from '../../e2e/fixtures.js';
import { mkdirSync } from 'node:fs';
import { seedCalendarMember } from '../../e2e/helpers.js';
const OUT = new URL('./out/calhead/', import.meta.url).pathname; mkdirSync(OUT, { recursive: true });
test.use({ deviceScaleFactor: 2, hasTouch: true, isMobile: true });
for (const w of [375, 320]) for (const who of ['G. Miller', 'C. Francisco-Charles', 'R. Forrester-Blackstock']) test(`head ${w} ${who}`, async ({ page }) => {
  await page.setViewportSize({ width: w, height: 812 });
  await page.clock.setFixedTime(new Date('2026-12-09T09:00:00Z'));
  await seedCalendarMember(page, who);
  await page.addInitScript(() => localStorage.setItem('myb_satin_calendar', '1'));
  await page.goto('/'); await page.waitForSelector('.calendar-day:not(.other-month)'); await page.waitForTimeout(1500);
  const sel = page.locator('#calendarDisplay > .calendar-container:not(.carousel-panel) .calendar-header').first();
  const b = await sel.boundingBox();
  console.log('HEAD', w, who, await page.evaluate(() => { const s = document.querySelector('#calendarDisplay > .calendar-container:not(.carousel-panel) .sp-sub'); return s?.className + ' ' + s?.clientWidth; }));
  await page.screenshot({ path: `${OUT}${w}-${who.replace(/\W+/g, '')}.png`, clip: { x: 0, y: b.y - 8, width: w, height: b.height + 70 } });
});

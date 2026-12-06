import { test } from '../../e2e/fixtures.js';
import { seedSession, seedMemberSession, seedCalendarMember, suppressCalendarNotices } from '../../e2e/helpers.js';
import { readFileSync, mkdirSync } from 'node:fs';
const OUT = new URL('./out/', import.meta.url).pathname; mkdirSync(OUT, { recursive: true });
const CSS = ['livery-craft.css', 'livery-pages.css'].map(f => { try { return readFileSync(new URL('./' + f, import.meta.url), 'utf8'); } catch { return ''; } }).join('\n');
test.use({ deviceScaleFactor: 3, hasTouch: true, isMobile: true });
const PAGES = (process.env.LIVERY_PAGES || 'admin,paycalc,settings,trains,operations').split(',');
const MODES = (process.env.LIVERY_MODES || 'today,livery').split(',');
for (const name of PAGES) for (const mode of MODES) test(`${name} ${mode}`, async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.clock.setFixedTime(new Date(2027, 1, 10, 9, 0));
  await page.route('**/__livery.css', r => r.fulfill({ status: 200, contentType: 'text/css', body: CSS }));
  await suppressCalendarNotices(page);
  await seedSession(page, 'G. Miller'); await seedMemberSession(page, 'G. Miller'); await seedCalendarMember(page);
  await page.goto(`/${name}.html`); await page.waitForTimeout(3500);
  if (mode === 'livery') {
    await page.evaluate(() => { const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = '/__livery.css'; document.head.append(l); document.body.classList.add('craft', 'livery'); });
    await page.waitForTimeout(700);
  }
  await page.screenshot({ path: `${OUT}page-${name}-${mode}.png`, fullPage: true });
});

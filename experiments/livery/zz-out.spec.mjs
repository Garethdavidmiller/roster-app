import { test } from '../../e2e/fixtures.js';
test.use({ deviceScaleFactor: 2, hasTouch: true, isMobile: true });
for (const url of ['/trains.html', '/paycalc.html', '/settings.html', '/newlink.html']) test(`out ${url}`, async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.addInitScript(() => localStorage.setItem('myb_satin_calendar', '1'));
  await page.goto(url); await page.waitForTimeout(1500);
  console.log('HEADS', url, await page.evaluate(() => [...document.querySelectorAll('.sp-door-head')].map(h => (h.classList.contains('sp-page-head') ? 'PAGE ' : 'DOOR ') + (h.checkVisibility() ? 'visible' : 'hidden') + ' ' + h.textContent.trim().slice(0, 30)).join(' | ')));
  await page.screenshot({ path: new URL('./out/real/signedout-' + url.slice(1, -5) + '.png', import.meta.url).pathname });
});

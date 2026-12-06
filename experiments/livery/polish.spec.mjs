// Polish variants on the REAL app (v28.29 Matt), injected as a stylesheet after load. Writes out/polish-*.png.
import { test } from '../../e2e/fixtures.js';
import { seedSession, seedMemberSession, seedCalendarMember, suppressCalendarNotices } from '../../e2e/helpers.js';
import { mkdirSync } from 'node:fs';
const OUT = new URL('./out/', import.meta.url).pathname; mkdirSync(OUT, { recursive: true });
const FIT = `.calendar-day.today{border-color:var(--surface);box-shadow:0 0 0 var(--today-ring,3px) var(--accent-gold),0 4px 14px var(--gold-glow)}
@media (max-width:480px){.calendar-day.today{--today-ring:2px}}
@media (hover:hover) and (pointer:fine){.calendar-day.today:hover{box-shadow:0 0 0 var(--today-ring,3px) var(--accent-gold),0 6px 16px var(--gold-glow)}}`;
const GREY = `.calendar-day .shift-badge.badge-rest>[aria-hidden]{filter:grayscale(1);opacity:.7}`;
const V = {
  v0: '',
  v1: FIT,
  v2: FIT + GREY,
  v3: FIT + GREY + `.calendar-day .shift-badge.badge-rest{box-shadow:none;background:var(--border-light);color:var(--text-mid)}`,
  v4: FIT + GREY + `.calendar-day .shift-badge.badge-rest{box-shadow:none;background:transparent}`,
};
test.use({ deviceScaleFactor: 3, hasTouch: true, isMobile: true });
for (const width of [375, 320]) for (const [k, css] of Object.entries(V)) test(`${width} ${k}`, async ({ page }) => {
  await page.setViewportSize({ width, height: 812 });
  await page.clock.setFixedTime(new Date(2027, 1, 10, 9, 0));
  await suppressCalendarNotices(page);
  await page.addInitScript(() => { try { localStorage.setItem('myb_notif_prompt_done', '1'); } catch {} });
  await seedSession(page, 'G. Miller'); await seedMemberSession(page, 'G. Miller'); await seedCalendarMember(page);
  await page.goto('/'); await page.waitForSelector('.shift-badge'); await page.waitForTimeout(900);
  if (css) await page.addStyleTag({ content: css });
  await page.waitForTimeout(300);
  const b = await page.locator('.calendar-grid').first().boundingBox();
  await page.screenshot({ path: `${OUT}polish-${width}-${k}.png`, clip: { x: 0, y: b.y + 40, width, height: Math.round(b.height * 0.56) } });
});

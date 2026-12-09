// Three directions for the card pages' charm (owner, 8 Dec 2026: "the non-calendar pages lack the charm of the calendar
// as they are mostly white pages"). A prototype: extra CSS and one head injected here, nothing served.
import { test } from '../../e2e/fixtures.js';
import { seedMemberSession } from '../../e2e/helpers.js';
test.use({ deviceScaleFactor: 2, hasTouch: true, isMobile: true });
const OUT = new URL('./out/charm/', import.meta.url).pathname;
const PAGES = {
  trains: { url: '/trains.html', emoji: '🚆', name: 'Trains', line: 'The new timetable starts on Sunday 13 December', wait: '#trChanges *' },
  settings: { url: '/settings.html', emoji: '⚙️', name: 'Settings', line: 'G. Miller · your account and this phone', wait: '#satinCard' },
};
const CSS = {
  head: `
    body.satinadmin main.app { background: linear-gradient(180deg, color-mix(in oklab, var(--page-accent) 11%, white) 0, var(--surface) 170px); }
    .zz-head { display: grid; grid-template-columns: 48px minmax(0,1fr); column-gap: 14px; align-items: center; padding: 18px 16px 14px; }
    .zz-tile { width: 48px; height: 48px; border-radius: 10px; display: grid; place-items: center; font-size: 24px;
      background: color-mix(in oklab, var(--page-accent) 16%, white); box-shadow: inset 0 0 0 1px color-mix(in oklab, var(--page-accent) 46%, white); grid-row: span 2; }
    .zz-name { color: var(--primary-blue); font-size: 20px; font-weight: 700; letter-spacing: -0.02em; line-height: 1.2; }
    .zz-line { color: var(--text-mid); font-size: 13px; font-weight: 600; line-height: 1.35; }
    body.satinadmin main.app > .card:first-of-type, body.satinadmin main.app .card { background: transparent; }`,
  bands: `
    body.satinadmin .card-header-toggle, body.satinadmin .card-header--row { background: color-mix(in oklab, var(--page-accent) 6%, white); }
    body.satinadmin main.app { padding-top: 0; overflow: clip; }`,
  cards: `
    body.satinadmin main.app { background: none; box-shadow: none; padding: 0; display: grid; gap: 10px; }
    body.satinadmin main.app .card, body.satinadmin main.app .tr-controls { background: var(--surface); border-radius: 24px; box-shadow: var(--shadow-3); border-top: 0 !important; margin: 0; }
    body.satinadmin main.app .col-main, body.satinadmin main.app .col-side, body.satinadmin main.app .tr-view { display: grid; gap: 10px; }`,
};
for (const [key, pg] of Object.entries(PAGES)) for (const opt of ['satin', 'head', 'bands', 'cards']) test(`charm ${key} ${opt}`, async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.clock.setFixedTime(new Date(2026, 11, 8, 9, 0));
  await seedMemberSession(page, 'G. Miller');
  await page.addInitScript(() => { localStorage.setItem('myb_satin_calendar', '1'); localStorage.setItem('myb_trains_overview_seen', '1'); });
  await page.goto(pg.url); await page.waitForSelector(pg.wait, { state: 'attached' }); await page.waitForTimeout(1200);
  if (opt !== 'satin') await page.evaluate(([css, opt, pg]) => {
    const s = document.createElement('style'); s.textContent = css; document.head.append(s);
    if (opt === 'head') { const h = document.createElement('div'); h.className = 'zz-head';
      h.innerHTML = `<span class="zz-tile">${pg.emoji}</span><span class="zz-name">${pg.name}</span><span class="zz-line">${pg.line}</span>`;
      document.querySelector('main.app').prepend(h); }
  }, [CSS[opt], opt, pg]);
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${OUT}${key}-${opt}.png` });
});

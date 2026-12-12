// SETTINGS, today's and Satin's. Writes out/settings-<scene>-<mode>.png (and a full-page shot of each).
// Satin Settings is Admin's recipe, not a second one: it loads design/satin/shared/cards.css (the card page's masthead,
// sheet, sections, folded headers, circles and chips) and design/satin/shared/overlays.css, under body.satinadmin, with
// design/satin/settings/screen.css for what only Settings has (the page's tile, the summary, the group labels, its forms).
// States are the e2e settings spec's: the one single-doc read decides the email and the password together.
import { test } from '../../e2e/fixtures.js';
import { readFileSync, mkdirSync } from 'node:fs';
import { seedMemberSession } from '../../e2e/helpers.js';
import { satinChecks } from './satin-checks.mjs';
const OUT = new URL('./out/', import.meta.url).pathname; mkdirSync(OUT, { recursive: true });
const read = f => readFileSync(new URL('./' + f, import.meta.url), 'utf8');
test.use({ deviceScaleFactor: 3, hasTouch: true, isMobile: true });

async function openSettings(page, mode, { configured = false, payKeys = 0, iphone = false, forcePush = true } = {}) {
  await page.setViewportSize({ width: 375, height: Number(process.env.SATIN_VH || 812) });
  await page.clock.setFixedTime(new Date(2027, 1, 10, 9, 0));
  await seedMemberSession(page, 'G. Miller');
  await page.addInitScript(({ configured, payKeys, iphone, forcePush }) => {
    for (let i = 0; i < payKeys; i++) localStorage.setItem(`myb_pc_gmiller_p${40 + i}`, '{}');
    const e = globalThis.__E2E || (globalThis.__E2E = {});
    if (configured) e.getDocData = { workEmail: 'g.miller@chilternrailways.co.uk', passwordSetAt: { toMillis: () => Date.parse('2026-08-01') } };
    Object.defineProperty(navigator, 'userAgent', { configurable: true, value: iphone
      ? 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15'
      : 'Mozilla/5.0 (Linux; Android 13; Pixel 5) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36' });
    if (iphone) { delete window.PushManager; Object.defineProperty(window, 'Notification', { value: undefined, configurable: true }); }
    else if (forcePush) {
      if (!('PushManager' in window)) Object.defineProperty(window, 'PushManager', { value: function () {}, configurable: true });
      if (!('Notification' in window) || !window.Notification) Object.defineProperty(window, 'Notification', { value: { permission: 'default' }, configurable: true });
    }
  }, { configured, payKeys, iphone, forcePush });
  await page.route('**/__set.css', r => r.fulfill({ status: 200, contentType: 'text/css',
    body: ['../../design/satin/shared/cards.css', '../../design/satin/shared/overlays.css', '../../design/satin/settings/screen.css'].map(read).join('\n') }));
  await page.goto('/settings.html');
  await page.waitForSelector('#settingsSummary:not([hidden])', { timeout: 15000 });
  await page.waitForTimeout(1200);
  if (mode === 'satin') await page.evaluate(() => new Promise(done => {
    const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = '/__set.css'; l.onload = done; document.head.append(l);
    document.body.classList.add('satinadmin', 'satinsettings');
    // The masthead: the name in two weights (a build writes it).
    const h1 = document.querySelector('.app-header h1');
    h1.innerHTML = '<span class="sp-w1">Marylebone</span><span class="sp-w2">Roster</span>';
    // A folded section's datum leads its hint's line, as Admin's does (a build renders it there).
    for (const h of document.querySelectorAll('.card-header-toggle')) { const chip = h.querySelector('.card-year-chip'), hint = h.querySelector('.hint');
      if (chip && hint) hint.prepend(chip); }
    // THE PAGE IS ONE SHEET: the summary and the three groups' sections are its contents (a build writes one wrapper).
    const app = document.querySelector('main.app'); app.classList.add('sp-sheet');
  }));
  await page.waitForTimeout(500);
}
const open = (p, id) => p.evaluate(i => { const c = document.getElementById(i); if (!c.querySelector('.card-collapsible-body.open')) c.querySelector('.collapse-chevron')?.click(); }, id);

const SCENES = {
  'todo':        { opts: {}, shot: 'full' },
  'all-set':     { opts: { configured: true }, shot: 'full' },
  'email':       { opts: { configured: true }, act: p => open(p, 'contactCard'), shot: ['#contactCard'] },
  'password':    { opts: { configured: true }, act: p => open(p, 'passwordCard'), shot: ['#passwordCard'] },
  'pw-form':     { opts: {}, shot: ['#passwordCard'] },
  'notifications': { opts: { configured: true }, act: p => open(p, 'notificationsCard'), shot: ['#notificationsCard'] },
  'install':     { opts: { iphone: true, configured: true, payKeys: 2 }, act: p => open(p, 'deviceCard'), shot: ['#deviceCard'] },
  'pay-data':    { opts: { configured: true, payKeys: 3 }, act: p => open(p, 'payDataCard'), shot: ['#payDataCard'] },
};

for (const [scene, s] of Object.entries(SCENES)) for (const mode of ['current', 'satin']) test(`settings ${scene} ${mode}`, async ({ page }) => {
  await openSettings(page, mode, s.opts);
  if (s.act) { await s.act(page); await page.waitForTimeout(500); }
  const path = `${OUT}settings-${scene}-${mode}.png`;
  if (s.shot === 'full') { await page.screenshot({ path, fullPage: true }); }
  else {
    const el = page.locator(s.shot[0]); await el.scrollIntoViewIfNeeded(); await page.waitForTimeout(200);
    const b = await el.boundingBox(); const pad = 10;
    await page.screenshot({ path, fullPage: true, clip: { x: 0, y: Math.max(0, b.y + await page.evaluate(() => scrollY) - pad), width: 375, height: b.height + pad * 2 } });
  }
  if (process.env.SET_DUMP) console.log('DUMP', scene, await page.evaluate(q => document.querySelector(q)?.outerHTML.replace(/\s+/g, ' ').slice(0, 3000), process.env.SET_DUMP));
  await satinChecks(page, `${mode}-settings-${scene}`);
});

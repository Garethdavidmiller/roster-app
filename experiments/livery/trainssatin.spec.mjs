// TRAINS, today's and Satin's. Writes out/trains/<scene>-<mode>.png (375px wide: the screen, the whole page or one card).
// Satin Trains is a CARD PAGE, so it is Admin's recipe (SATIN_DESIGN_LANGUAGE.md §6.2): shared-satin.css gives it the
// masthead, the one sheet, the folded sections, the circles and the pop-ups; design/satin/trains/screen.css (joined into
// trains-satin.css) is only what this page alone has — the lookup, the view and day tracks, the stations, the grid.
// PROTOTYPE: the sheets are served from the livery sources and the page dressed here, as satin-dress-cards.js would.
import { test } from '../../e2e/fixtures.js';
import { mkdirSync, readFileSync } from 'node:fs';
const read = f => readFileSync(new URL('./' + f, import.meta.url), 'utf8');
import { seedMemberSession } from '../../e2e/helpers.js';
import { satinChecks } from './satin-checks.mjs';
const OUT = new URL('./out/trains/', import.meta.url).pathname; mkdirSync(OUT, { recursive: true });
test.use({ deviceScaleFactor: 2, hasTouch: true, isMobile: true });
const W = Number(process.env.SATIN_W || 375);

async function openTrains(page, mode, { day = new Date(2026, 11, 8, 9, 0), signedOut = false, fresh = false } = {}) {
  await page.setViewportSize({ width: W, height: Number(process.env.SATIN_VH || 812) });
  await page.clock.setFixedTime(day);
  if (!signedOut) await seedMemberSession(page, 'G. Miller');
  // Past the first visit unless asked: the overview opens folded from the second visit (trains-app.js).
  if (!fresh) await page.addInitScript(() => { try { localStorage.setItem('myb_trains_overview_seen', '1'); } catch {} });
  if (mode === 'satin') await page.route('**/__tr.css', r => r.fulfill({ status: 200, contentType: 'text/css',
    body: ['../../design/satin/shared/overlays.css', '../../design/satin/shared/nav.css', '../../design/satin/shared/cards.css', '../../design/satin/trains/screen.css'].map(read).join('\n') }));
  await page.goto('/trains.html');
  await page.waitForSelector(signedOut ? '#loginOverlay, .login-overlay' : '#trChanges *', { timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(1200);
  if (mode === 'satin') {
    await page.evaluate(() => new Promise(done => {
      const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = '/__tr.css'; l.onload = done; document.head.append(l);
      document.body.classList.add('satinadmin', 'satintrains', 'satinmast', 'satinnav'); document.body.dataset.satinPage = 'trains';
    }));
    await page.evaluate(() => import('/satin-common.js').then(m => { m.dressSubMasthead(); m.watch(() => m.dressShared()); }));
    await page.waitForTimeout(400);
  }
}
async function shotOf(page, sel, path) {
  const el = page.locator(sel).first(); await page.evaluate(() => scrollTo(0, 0)); await page.waitForTimeout(250);
  const b = await el.boundingBox(); const y = await page.evaluate(() => scrollY); const pad = 8;
  await page.screenshot({ path, fullPage: true, clip: { x: 0, y: Math.max(0, b.y + y - pad), width: W, height: b.height + pad * 2 } });
}
const view = (p, v) => p.locator(`.tr-tab[data-view="${v}"]`).click();
const ask = async (p, q) => { await p.locator('#trLookupInput').fill(q); await p.waitForTimeout(600); };
const pickStation = async (p, name) => { await view(p, 'stations'); await p.locator('#trStationInput').fill(name); await p.waitForTimeout(300);
  await p.locator('#trStationPicks button, #trStationPicks [role="option"]').first().click(); await p.waitForTimeout(500); };

const SCENES = {
  'top':        { shot: 'view' },
  'full':       { shot: 'full' },
  'first':      { opts: { fresh: true }, shot: 'view' },
  'overview':   { opts: { fresh: true }, shot: '#trOverviewCard' },
  'lookup':     { act: p => ask(p, 'Aylesbury 17:15'), shot: '#trLookupCard' },
  'lookup-next':{ act: p => ask(p, 'Gerrards Cross'), shot: '#trLookupCard' },
  'lookup-time':{ act: p => ask(p, '17:15'), shot: '#trLookupCard' },
  'lookup-miss':{ act: p => ask(p, 'Aylsbry'), shot: '#trLookupCard' },
  'lookup-none':{ act: p => ask(p, 'Paddington'), shot: '#trLookupCard' },
  'controls':   { shot: '#trControls' },
  'changes':    { shot: '#trChangesCard' },
  'saturdays':  { act: p => p.locator('.tr-tab[data-day="SO"]').click(), shot: '#trChangesCard' },
  'stations':   { act: p => view(p, 'stations'), shot: 'view' },
  'stations-full': { act: p => view(p, 'stations'), shot: 'full' },
  'station':    { act: p => pickStation(p, 'Gerrards Cross'), shot: 'full' },
  'station-top':{ act: p => pickStation(p, 'Gerrards Cross'), shot: 'view' },
  'last':       { act: async p => { await view(p, 'stations'); }, shot: '#trLastCard' },
  'grid':       { act: p => view(p, 'grid'), shot: 'full' },
  'grid-top':   { act: p => view(p, 'grid'), shot: 'view' },
  'grid-col':   { act: async p => { await view(p, 'grid'); await p.locator('#trPattern th button, #trPattern [data-col]').nth(2).click().catch(() => {}); await p.waitForTimeout(500); }, shot: 'view' },
  'tips':       { act: async p => { await p.locator('#trChangesTips').click(); await p.waitForTimeout(500); }, shot: 'view' },
  'after':      { opts: { day: new Date(2026, 11, 20, 9, 0) }, shot: 'view' },
  'after-full': { opts: { day: new Date(2026, 11, 20, 9, 0) }, shot: 'full' },
  'signin':     { opts: { signedOut: true }, shot: 'view' },
};

const ONLY = process.env.TR_SCENES ? process.env.TR_SCENES.split(',') : Object.keys(SCENES);
const MODES = (process.env.TR_MODES || 'today,satin').split(',');
for (const name of ONLY) for (const mode of MODES) test(`trains ${name} ${mode}`, async ({ page }) => {
  test.setTimeout(60_000);
  const s = SCENES[name];
  await openTrains(page, mode, s.opts || {});
  if (s.act) await s.act(page);
  await page.waitForTimeout(300);
  const path = `${OUT}${name}-${mode}.png`;
  if (s.shot === 'view') { if (!s.noTop) await page.evaluate(() => scrollTo(0, 0)); await page.screenshot({ path }); }
  else if (s.shot === 'full') await page.screenshot({ path, fullPage: true });
  else await shotOf(page, s.shot, path);
  if (process.env.TR_EVAL) console.log(name, mode, await page.evaluate(process.env.TR_EVAL));
  if (mode === 'satin') await satinChecks(page, `trains-${name}`);
});

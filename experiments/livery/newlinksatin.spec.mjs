// NEW CEA LINK, today's and Satin's. Writes out/newlink-<scene>-<mode>.png (375px wide, the whole page or one card).
// Satin New CEA Link is a CARD PAGE, so it is Admin's recipe (SATIN_DESIGN_LANGUAGE.md §6.2): shared-satin.css gives it
// the masthead, the one sheet, the folded sections, the circles and the pop-ups; design/satin/newlink/screen.css (joined into
// newlink-satin.css) is only what this page alone has — the status, the persona tiles, the proposal tabs, the weeks.
// The real switch drives it (satin-dress-cards.js → startSatinPage('newlink')), as on a phone that turned it on.
import { test } from '../../e2e/fixtures.js';
import { mkdirSync, readFileSync } from 'node:fs';
const read = f => readFileSync(new URL('./' + f, import.meta.url), 'utf8');
import { seedMemberSession } from '../../e2e/helpers.js';
import { satinChecks } from './satin-checks.mjs';
const OUT = new URL('./out/newlink/', import.meta.url).pathname; mkdirSync(OUT, { recursive: true });
test.use({ deviceScaleFactor: 2, hasTouch: true, isMobile: true });
const W = Number(process.env.SATIN_W || 375);

async function openNewlink(page, mode, { who = 'G. Miller', chosen = null, day = new Date(2026, 11, 8, 9, 0), signedOut = false } = {}) {
  await page.setViewportSize({ width: W, height: Number(process.env.SATIN_VH || 812) });
  await page.clock.setFixedTime(day);
  if (!signedOut) await seedMemberSession(page, who);
  // THE WINNER, before it is chosen: the page served as a winner PR serves it (newlink-config.js → CHOSEN).
  if (chosen) await page.route('**/newlink-config.js', async r => {
    const res = await r.fetch(); const body = (await res.text()).replace('export const CHOSEN = null;', `export const CHOSEN = ${JSON.stringify(chosen)};`);
    await r.fulfill({ response: res, body });
  });
  // PROTOTYPE: the Satin sheets are served from the livery sources and the page dressed here, as a build would in
  // satin-dress-cards.js — the app itself is untouched until the owner has seen it (owner, 8 Dec 2026: "Prototype first").
  if (mode === 'satin') await page.route('**/__nl.css', r => r.fulfill({ status: 200, contentType: 'text/css',
    body: ['../../design/satin/shared/overlays.css', '../../design/satin/shared/nav.css', '../../design/satin/shared/cards.css', '../../design/satin/newlink/screen.css'].map(read).join('\n') }));
  await page.goto('/newlink.html');
  await page.waitForSelector(signedOut ? '#loginOverlay, .login-overlay' : '#nlStatus :is(p, div, li)', { timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(1200);
  if (mode === 'satin') {
    await page.evaluate(() => new Promise(done => {
      const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = '/__nl.css'; l.onload = done; document.head.append(l);
      document.body.classList.add('satinadmin', 'satinnewlink', 'satinmast', 'satinnav'); document.body.dataset.satinPage = 'newlink';
    }));
    // The masthead's two weights and the shared dressing: the production module, as on a phone with the switch on — and,
    // on every redraw, the way to the Links Selector led by that page's tile, as the Selector's note leads with this page's.
    await page.evaluate(() => import('/satin-common.js').then(m => { m.dressSubMasthead(); m.watch(() => {
      for (const i of document.querySelectorAll('.nl-onward .nl-file-icon')) { i.className = 'sp-ptile'; i.dataset.page = 'selector'; }
      m.dressShared();
    }); }));
    await page.waitForTimeout(400);
  }
}
const openCard = (p, id) => p.evaluate(i => { const c = document.getElementById(i); if (c && !c.querySelector('.card-collapsible-body.open')) c.querySelector('.collapse-chevron')?.click(); }, id);
async function shotOf(page, sel, path) {
  // From the top of the page: a sticky part (the proposals' tabs) photographed mid-scroll stands where the window was.
  const el = page.locator(sel).first(); await page.evaluate(() => scrollTo(0, 0)); await page.waitForTimeout(250);
  const b = await el.boundingBox(); const y = await page.evaluate(() => scrollY); const pad = 8;
  await page.screenshot({ path, fullPage: true, clip: { x: 0, y: Math.max(0, b.y + y - pad), width: W, height: b.height + pad * 2 } });
}

const SCENES = {
  'top':       { shot: 'view' },
  'full':      { shot: 'full' },
  'changes':   { act: p => openCard(p, 'nlChangesCard'), shot: '#nlChangesCard' },
  'common':    { shot: '#nlCommonCard' },
  'differ':    { shot: '#nlDifferCard' },
  'means':     { shot: '#nlMeansCard' },
  'means-pick':{ act: p => p.locator('#nlPersonaChips button').nth(1).click(), shot: '#nlMeansCard' },
  'weeks':     { shot: '#nlWeeksCard' },
  'weeks-tab': { act: p => p.locator('#nlWeeksTabs button').nth(2).click(), shot: '#nlWeeksCard' },
  'say':       { shot: '#nlSayCard' },
  'pack':      { shot: '#nlPackCard' },
  'how':       { act: p => openCard(p, 'nlHowCard'), shot: '#nlHowCard' },
  'tips':      { act: async p => { await p.locator('#nlStatusCard .btn-card-tips').click(); await p.waitForTimeout(500); }, shot: 'view' },
  'not-for-you': { opts: { who: process.env.NL_OTHER || 'D. Irvine' }, shot: 'view' },
  'weeks-stuck': { act: async p => { const y = await p.locator('#nlWeeksPanel tbody tr').nth(10).evaluate(e => e.getBoundingClientRect().top + scrollY); await p.evaluate(t => scrollTo(0, t - 300), y); await p.waitForTimeout(400); }, shot: 'view', noTop: true },
  'won-stuck': { opts: { chosen: 'Level Crossing', day: new Date(2026, 11, 20, 9, 0) }, act: async p => { const y = await p.locator('#nlWeeksPanel tbody tr').nth(10).evaluate(e => e.getBoundingClientRect().top + scrollY); await p.evaluate(t => scrollTo(0, t - 300), y); await p.waitForTimeout(400); }, shot: 'view' },
  'means-all': { act: p => p.locator('#nlPersonaChips button[data-persona="all"]').click(), shot: '#nlMeansCard' },
  'tips-means': { act: async p => { await p.locator('#nlMeansCard .btn-card-tips').click(); await p.waitForTimeout(500); }, shot: 'view' },
  'tips-weeks': { act: async p => { await p.locator('#nlWeeksCard .btn-card-tips').click(); await p.waitForTimeout(500); }, shot: 'view' },
  'signin':    { opts: { signedOut: true }, shot: 'view' },
  'pdf':       { act: async p => { await p.locator('#nlPackList .nl-file').first().click(); await p.waitForTimeout(1500); }, shot: 'view' },
  'waiting':   { opts: { day: new Date(2027, 0, 5, 9, 0) }, shot: 'view' },
  'won-top':   { opts: { chosen: 'Level Crossing', day: new Date(2026, 11, 20, 9, 0) }, shot: 'view' },
  'won-full':  { opts: { chosen: 'Level Crossing', day: new Date(2026, 11, 20, 9, 0) }, shot: 'full' },
  'won-weeks': { opts: { chosen: 'Level Crossing', day: new Date(2026, 11, 20, 9, 0) }, shot: '#nlWeeksCard' },
  'won-started': { opts: { chosen: 'Level Crossing', day: new Date(2027, 1, 1, 9, 0) }, shot: 'view' },
};

for (const [scene, s] of Object.entries(SCENES)) for (const mode of (process.env.NL_MODES || 'current,satin').split(',')) test(`newlink ${scene} ${mode}`, async ({ page }) => {
  await openNewlink(page, mode, s.opts);
  if (s.act) { await s.act(page); await page.waitForTimeout(500); }
  const path = `${OUT}newlink-${scene}-${mode}${process.env.SATIN_TEXT ? '-t' + process.env.SATIN_TEXT : ''}${W !== 375 ? '-' + W : ''}.png`;
  if (s.shot === 'full') await page.screenshot({ path, fullPage: true });
  else if (s.shot === 'view') await page.screenshot({ path });
  else await shotOf(page, s.shot, path);
  if (process.env.NL_DUMP) console.log('DUMP', scene, await page.evaluate(q => document.querySelector(q)?.outerHTML.replace(/\s+/g, ' ').slice(0, 4000), process.env.NL_DUMP));
  // The checks read what is ON SCREEN: bring the card into the window first.
  if (typeof s.shot === 'string' && s.shot.startsWith('#')) { await page.locator(s.shot).first().evaluate(e => e.scrollIntoView({ block: 'start' })); await page.waitForTimeout(300); }
  await satinChecks(page, `${mode}-newlink-${scene}`);
});

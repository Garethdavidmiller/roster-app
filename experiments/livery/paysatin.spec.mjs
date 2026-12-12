// PAY, today's and Satin's. Writes out/pay/<scene>-<mode>.png (375px wide: the screen, the whole page or one card).
// Satin Pay is a CARD PAGE, so it is Admin's recipe (SATIN_DESIGN_LANGUAGE.md §6.2): design/satin/shared/cards.css gives it the
// masthead, the one sheet, the folded sections, the circles and the fields; design/satin/shared/overlays.css its pop-ups;
// design/satin/paycalc/screen.css only what Pay alone has — the take-home, the hours rows, the period, the breakdown.
// PROTOTYPE: the sheets are served from the livery sources and the page dressed here, as satin-dress-cards.js would.
import { test } from '../../e2e/fixtures.js';
import { mkdirSync, readFileSync } from 'node:fs';
import { seedSession } from '../../e2e/helpers.js';
import { satinChecks } from './satin-checks.mjs';
const read = f => readFileSync(new URL('./' + f, import.meta.url), 'utf8');
const OUT = new URL('./out/pay/', import.meta.url).pathname; mkdirSync(OUT, { recursive: true });
test.use({ deviceScaleFactor: 2, hasTouch: true, isMobile: true });
const W = Number(process.env.SATIN_W || 375);
const DAY = new Date('2026-11-07T09:00:00Z');

async function openPay(page, mode, { fresh = false, fill = true, dispatcher = false } = {}) {
  await page.setViewportSize({ width: W, height: Number(process.env.SATIN_VH || 812) });
  await page.clock.setFixedTime(DAY);
  await seedSession(page, dispatcher ? undefined : undefined);
  await page.addInitScript(({ fresh }) => {
    localStorage.setItem('myb_pc_ns_migrated', '1');
    localStorage.setItem('myb_pc_ytd_notice_2_shown', '1');
    if (!fresh) localStorage.setItem('myb_pc_gmiller_setup', '1');
  }, { fresh });
  if (mode === 'satin') await page.route('**/__pay.css', r => r.fulfill({ status: 200, contentType: 'text/css',
    body: ['../../design/satin/shared/overlays.css', '../../design/satin/shared/nav.css', '../../design/satin/shared/cards.css', '../../design/satin/paycalc/screen.css'].map(read).join('\n') }));
  await page.goto('/paycalc.html');
  await page.waitForSelector('#netDisplay', { timeout: 15000 });
  await page.waitForTimeout(1500);
  if (fill) { const b = page.locator('#fillFromRosterBtn'); if (await b.isVisible().catch(() => false)) { await b.click(); await page.waitForTimeout(800); } }
  if (mode === 'satin') {
    await page.evaluate(() => new Promise(done => {
      const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = '/__pay.css'; l.onload = done; document.head.append(l);
      document.body.classList.add('satinadmin', 'satinpay', 'satinmast', 'satinnav'); document.body.dataset.satinPage = 'pay';
    }));
    // The payslip's title drops its number ("· P36"): the chip under it already says it, and with it the title took two
    // lines between the arrows at 375px. The ● (the payslip being paid now) stays, in gold's ink. A build would pass
    // select-sheet a face of its own; the option's words, which the list and a screen reader read, are untouched.
    await page.evaluate(() => import('/satin-common.js').then(m => { m.dressSubMasthead(); m.watch(() => {
      m.dressShared();
      const f = document.querySelector('#periodSelectTrigger .fieldpick-face');
      if (f && / · P\d+$/.test(f.textContent)) f.textContent = f.textContent.replace(/ · P\d+$/, '');
    }); }));
    // THE PAGE'S HEAD (owner, 9 Dec 2026: "There is no actual title saying pay calculator"). The masthead carries only
    // the page's tile, so the sheet opens on the head every Satin thing ABOUT a page wears — the door's and a guide's:
    // the page's tile at 48px, its name at the page-heading 20px, one quiet line. A build writes it; the line is the
    // first clause of the page's own sign-in words (PAYCALC_SIGN_IN_ABOUT), so no new words.
    await page.evaluate(() => {
      if (document.querySelector('.sp-page-head')) return;
      const head = document.createElement('div'); head.className = 'sp-door-head sp-page-head';
      head.innerHTML = '<span class="sp-ptile" data-page="pay" aria-hidden="true">💷</span>'
        + '<h2 class="sp-door-title">Pay Calculator</h2>'
        + '<div class="sp-door-line">Works out your take-home pay from the hours you work.</div>';
      document.querySelector('main').prepend(head);
    });
    // A folded section's datum leads its hint's line, as Admin's does (a build moves it); Year to Date keeps its status
    // chip first, then the year.
    await page.evaluate(() => { for (const h of document.querySelectorAll('.card-header-toggle')) {
      const hint = h.querySelector('.hint'); if (!hint) continue;
      for (const chip of [...h.querySelectorAll('.card-header-actions > .card-year-chip')].reverse()) hint.prepend(chip);
      const st = hint.querySelector('.ytd-status-chip'); if (st) hint.prepend(st); } });
    await page.waitForTimeout(500);
  }
  await page.evaluate(() => scrollTo(0, 0));
}
async function shotOf(page, sel, path) {
  const el = page.locator(sel).first(); await el.scrollIntoViewIfNeeded(); await page.waitForTimeout(250);
  const b = await el.boundingBox(); const y = await page.evaluate(() => scrollY); const pad = 8;
  await page.screenshot({ path, fullPage: true, clip: { x: 0, y: Math.max(0, b.y + y - pad), width: W, height: b.height + pad * 2 } });
}
const openCard = (p, id) => p.evaluate(i => { const c = document.getElementById(i); const t = c?.querySelector('.card-header-toggle');
  if (t && t.getAttribute('aria-expanded') !== 'true') t.click(); }, id);

const SCENES = {
  'top':       { shot: 'view' },
  'full':      { shot: 'full' },
  'first':     { opts: { fresh: true, fill: false }, shot: 'view' },
  'first-full':{ opts: { fresh: true, fill: false }, shot: 'full' },
  'hours':     { shot: '#hoursCard' },
  'result':    { shot: '.result-card' },
  'breakdown': { act: p => p.locator('#bdBtn').click(), shot: '.result-card' },
  'settings':  { act: p => openCard(p, 'settingsCard'), shot: '#settingsCard' },
  'ytd':       { act: p => openCard(p, 'payslipCard'), shot: '#payslipCard' },
  'hpp':       { act: p => openCard(p, 'hppCard'), shot: '#hppCard' },
  'backpay':   { act: p => openCard(p, 'backPayCard'), shot: '#backPayCard' },
  'decimal':   { act: p => openCard(p, 'decimalConverterCard'), shot: '#decimalConverterCard' },
  'transfer':  { act: p => openCard(p, 'payTransferCard'), shot: '#payTransferCard' },
  'tips':      { act: p => p.locator('.btn-card-tips[data-card="hours"]').click(), shot: 'view' },
};

const only = process.env.PAY_SCENES?.split(',');
const modes = process.env.PAY_MODES?.split(',') || ['current', 'satin'];
for (const [scene, s] of Object.entries(SCENES)) for (const mode of modes) {
  if (only && !only.includes(scene)) continue;
  test(`pay ${scene} ${mode}`, async ({ page }) => {
    await openPay(page, mode, s.opts);
    if (s.act) { await s.act(page); await page.waitForTimeout(600); }
    const path = `${OUT}${scene}-${mode}.png`;
    if (s.shot === 'view') await page.screenshot({ path });
    else if (s.shot === 'full') await page.screenshot({ path, fullPage: true });
    else await shotOf(page, s.shot, path);
    if (process.env.PAY_DUMP) console.log('DUMP', scene, await page.evaluate(q => document.querySelector(q)?.outerHTML.replace(/\s+/g, ' ').slice(0, 4000), process.env.PAY_DUMP));
    await satinChecks(page, `${mode}-pay-${scene}`);
  });
}

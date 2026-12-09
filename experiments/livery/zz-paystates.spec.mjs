// Every Pay state, today's beside Satin's, on the REAL app (the switch on). out/paystates/<scene>-<off|on>.png
import { test } from '../../e2e/fixtures.js';
import { mkdirSync } from 'node:fs';
import { seedMemberSession } from '../../e2e/helpers.js';
import { satinChecks } from './satin-checks.mjs';
const OUT = new URL('./out/paystates/', import.meta.url).pathname; mkdirSync(OUT, { recursive: true });
test.use({ deviceScaleFactor: 2, hasTouch: true, isMobile: true });
const W = Number(process.env.SATIN_W || 375);
async function open(page, on, { fresh = false, fill = true, who = 'G. Miller', signedOut = false, day = '2026-11-07T09:00:00Z' } = {}) {
  await page.setViewportSize({ width: W, height: 812 });
  await page.clock.setFixedTime(new Date(day));
  if (!signedOut) await seedMemberSession(page, who);
  await page.addInitScript(({ on, fresh }) => { localStorage.setItem('myb_pc_ns_migrated', '1'); localStorage.setItem('myb_pc_ytd_notice_2_shown', '1');
    if (!fresh) localStorage.setItem('myb_pc_gmiller_setup', '1'); if (on) localStorage.setItem('myb_satin_calendar', '1'); }, { on, fresh });
  await page.goto('/paycalc.html');
  await page.waitForTimeout(2200);
  if (fill) { const b = page.locator('#fillFromRosterBtn'); if (await b.isVisible().catch(() => false)) { await b.click(); await page.waitForTimeout(700); } }
  await page.evaluate(() => scrollTo(0, 0));
}
const card = (p, id) => p.evaluate(i => { const t = document.querySelector(`#${i} .card-header-toggle`); if (t && t.getAttribute('aria-expanded') !== 'true') t.click(); }, id);
async function shot(page, sel, path) {
  if (sel === 'view') return page.screenshot({ path });
  if (sel === 'full') return page.screenshot({ path, fullPage: true });
  const el = page.locator(sel).first(); await el.scrollIntoViewIfNeeded(); await page.waitForTimeout(250);
  const b = await el.boundingBox(); const y = await page.evaluate(() => scrollY); const pad = 8;
  return page.screenshot({ path, fullPage: true, clip: { x: 0, y: Math.max(0, b.y + y - pad), width: W, height: Math.min(b.height + pad * 2, 3000) } });
}
const S = {
  'signed-out':   { o: { signedOut: true }, shot: 'view' },
  'refused':      { o: { who: 'D. Minto' }, shot: 'view' },
  'first':        { o: { fresh: true, fill: false }, shot: 'full' },
  'empty-hours':  { o: { fill: false }, shot: '#hoursCard' },
  'roster-days':  { a: p => p.locator('#rosterDaysToggle').click(), shot: '#rosterHintBar' },
  'more-hours':   { a: p => p.locator('#hoursShowMore').click(), shot: '#hoursCard' },
  'sat-warn':     { a: async p => { await p.locator('#satH').fill('99'); await p.locator('#satH').blur(); }, shot: '#hoursCard' },
  'focus-field':  { a: p => p.locator('#sunH').focus(), shot: 'view' },
  'period-sheet': { a: p => p.locator('#periodSelectTrigger').click(), shot: 'view' },
  'last-year':    { a: p => p.locator('#tyTab0').click(), shot: '.period-controls' },
  'clear-armed':  { a: p => p.locator('#clearBtn').click(), shot: '.period-controls' },
  'tips':         { a: p => p.locator('.btn-card-tips[data-card="hours"]').click(), shot: 'view' },
  'in-hand':      { a: async p => { await p.locator('#prevBtn').click(); await p.waitForTimeout(800); }, shot: '.result-card' },
  'check-typed':  { a: async p => { await p.locator('#prevBtn').click(); await p.waitForTimeout(800); await p.locator('#actualNetInput').fill('2800'); await p.locator('#actualMoreBtn').click(); }, shot: '.result-card' },
  'breakdown':    { a: p => p.locator('#bdBtn').click(), shot: '.result-card' },
  'settings':     { a: p => card(p, 'settingsCard'), shot: '#settingsCard' },
  'ytd':          { a: p => card(p, 'payslipCard'), shot: '#payslipCard' },
  'ytd-filled':   { a: async p => { await card(p, 'payslipCard'); await p.waitForTimeout(300); await p.locator('#ytdPay').fill('18000'); await p.locator('#ytdTax').fill('2500'); await p.locator('#ytdTax').blur(); await p.locator('#ytdSrcSelect').selectOption({ index: 1 }).catch(() => {}); }, shot: '#payslipCard' },
  'hpp-open':     { a: async p => { await card(p, 'hppCard'); await p.waitForTimeout(300); await p.locator('#hppToggleBtn').click(); }, shot: '#hppCard' },
  'backpay-open': { a: async p => { await card(p, 'backPayCard'); await p.waitForTimeout(300); await p.locator('#bpBreakdownBtn').click(); }, shot: '#backPayCard' },
  'decimal':      { a: async p => { await card(p, 'decimalConverterCard'); await p.waitForTimeout(300); await p.locator('#decimalHrsInput').fill('7.75'); }, shot: '#decimalConverterCard' },
  'transfer':     { a: p => card(p, 'payTransferCard'), shot: '#payTransferCard' },
  'foot':         { a: p => p.evaluate(() => scrollTo(0, document.body.scrollHeight)), shot: 'view' },
};
const only = process.env.SC?.split(',');
for (const [k, s] of Object.entries(S)) for (const mode of (process.env.MODES || 'off,on').split(',')) {
  if (only && !only.includes(k)) continue;
  test(`pay ${k} ${mode}`, async ({ page }) => {
    await open(page, mode === 'on', s.o);
    if (s.a) { await s.a(page); await page.waitForTimeout(700); }
    await shot(page, s.shot, `${OUT}${k}-${mode}.png`);
    await satinChecks(page, `${mode}-pay-${k}`);
  });
}

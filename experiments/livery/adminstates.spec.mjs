// ADMIN'S PICKERS AND LESS COMMON STATES, today's and Satin's, each photographed the same way.
// Writes out/state-<scene>-<mode>.png. Run one scene with -g "<scene>".
// Two states cannot be reached without a real allowance overrun or a navigation away with unsaved work: the
// over-allowance question and the unsaved banner. They are SHOWN, with their own markup and today's words,
// by the class and style the page itself sets — the look is what is under test, not the trigger.
import { test } from '../../e2e/fixtures.js';
import { mkdirSync } from 'node:fs';
import { openAdmin } from './admin-dress.mjs';
import { satinChecks } from './satin-checks.mjs';
const OUT = new URL('./out/', import.meta.url).pathname; mkdirSync(OUT, { recursive: true });
test.use({ deviceScaleFactor: 3, hasTouch: true, isMobile: true });

const row = (page, d) => page.locator(`.day-row[data-date="2027-02-${d}"]`);
const tick = async (page, d) => { await page.locator(`#day-cb-2027-02-${d}`).check({ force: true }); await page.waitForTimeout(150); };
/** Photograph a box round several elements (the union of their boxes, with a margin). */
async function shootAround(page, sels, path, pad = 12) {
  const box = await page.evaluate(([s, p]) => {
    const rs = s.map(q => document.querySelector(q)?.getBoundingClientRect()).filter(r => r && r.height);
    const top = Math.min(...rs.map(r => r.top)) - p, bottom = Math.max(...rs.map(r => r.bottom)) + p;
    window.scrollBy(0, top - 70); return true;
  }, [sels, pad]);
  await page.waitForTimeout(250);
  const clip = await page.evaluate(([s, p]) => {
    const rs = s.map(q => document.querySelector(q)?.getBoundingClientRect()).filter(r => r && r.height);
    const top = Math.max(0, Math.min(...rs.map(r => r.top)) - p), bottom = Math.min(innerHeight, Math.max(...rs.map(r => r.bottom)) + p);
    return { x: 0, y: top, width: innerWidth, height: bottom - top };
  }, [sels, pad]);
  await page.screenshot({ path, clip });
  return box;
}

const SCENES = {
  // ── PICKERS ──
  'name-picker':  { act: async p => { await p.locator('#fieldMemberTrigger').click(); }, shot: 'screen' },
  'week-picker':  { act: async p => { await p.locator('#weekNavLabel').click(); }, shot: 'screen' },
  'month-filter': { sections: true, act: async p => { await p.locator('#overridesChevron').click(); await p.waitForTimeout(300); await p.locator('#overridesMonthFilterTrigger').click(); }, shot: 'screen' },
  'tips':         { act: async p => { await p.locator('#change-shift .btn-card-tips').click(); }, shot: 'screen' },
  // ── THE WEEK GRID'S STATES ──
  'other':        { act: async p => { await tick(p, '11'); await row(p, '11').locator('.pill-other').click(); await p.waitForTimeout(150);
                      await row(p, '11').locator('.other-flavour-btn').first().click(); }, shot: ['.day-row[data-date="2027-02-11"]'] },
  'rest-leave':   { act: async p => { await tick(p, '12'); await row(p, '12').locator('.pill-annual_leave').click(); }, shot: ['.day-row[data-date="2027-02-12"]'] },
  'rest-shift':   { act: async p => { await tick(p, '12'); await row(p, '12').locator('.pill-shift').click(); }, shot: ['.day-row[data-date="2027-02-12"]'] },
  'sunday':       { act: async p => { await tick(p, '07'); }, shot: ['.day-row[data-date="2027-02-07"]'] },
  'row-error':    { act: async p => { await tick(p, '09'); await row(p, '09').locator('.pill-shift').click(); await p.waitForTimeout(150); await row(p, '09').locator('.day-start').fill('25:00'); await row(p, '09').locator('.day-end').fill('');
                      await p.locator('#change-shift .btn-save').click(); await p.waitForTimeout(400); }, shot: ['.day-row[data-date="2027-02-09"]', '#change-shift .btn-save'] },
  'preview':      { act: async p => { await tick(p, '08'); await row(p, '08').locator('.pill-annual_leave').click(); await p.waitForTimeout(300); },
                    shot: ['.grid-preview', '#change-shift .btn-save', '#saveBtnHint'] },
  'saved-toast':  { act: async p => { await tick(p, '08'); await row(p, '08').locator('.pill-annual_leave').click(); await p.waitForTimeout(200);
                      await p.locator('#change-shift .btn-save').click(); await p.waitForTimeout(900); }, shot: 'screen' },
  'over-allowance': { act: async p => { await p.evaluate(() => {
                      document.getElementById('alConfirmMsg').textContent = 'This booking would take G. Miller 2 days over their 2027 allowance.';
                      document.getElementById('alConfirmSub').textContent = 'Save anyway if the extra days have been agreed.';
                      document.getElementById('alConfirmBar').classList.add('visible'); }); }, shot: 'screen' },
  'unsaved':      { act: async p => { await tick(p, '08'); await row(p, '08').locator('.pill-annual_leave').click();
                      await p.evaluate(() => { document.getElementById('unsavedBanner').style.display = 'flex'; }); }, shot: 'screen' },
  // ── THE FOLDED SECTIONS' STATES ──
  'delete-confirm': { sections: true, act: async p => { await p.locator('#overridesChevron').click(); await p.waitForTimeout(300);
                      await p.locator('#overrideTableBody .btn-delete').first().click(); await p.waitForTimeout(200); }, shot: ['#overridesCard'] },
  'bulk-delete':  { sections: true, act: async p => { await p.locator('#overridesChevron').click(); await p.waitForTimeout(300);
                      await p.locator('#selectAllOverrides').check({ force: true }); await p.waitForTimeout(200); }, shot: ['#overridesCard'] },
  'recorded-dates': { sections: true, act: async p => { await p.locator('#alChevron').click(); await p.waitForTimeout(300);
                      await p.locator('#book-annual-leave .al-booked-header').click(); await p.waitForTimeout(300); }, shot: ['#book-annual-leave .al-booked-box'] },
};

for (const [scene, s] of Object.entries(SCENES)) for (const mode of ['current', 'satin']) test(`${scene} ${mode}`, async ({ page }) => {
  await openAdmin(page, mode, !!s.sections);
  await s.act(page);
  await page.waitForTimeout(s.shot === 'screen' ? 1000 : 500);   // a pop-up's dim fades in
  if (mode === 'satin') await page.evaluate(() => { for (const g of document.querySelectorAll('.picker-group')) {
    const l = g.querySelector('.picker-group-label'); if (l) l.dataset.count = String(g.querySelectorAll('.picker-opt').length); } });
  const path = `${OUT}state-${scene}-${mode}.png`;
  if (s.shot === 'screen') await page.screenshot({ path });
  else if (s.shot.length === 1 && scene !== 'other' && scene !== 'rest-leave' && scene !== 'rest-shift' && scene !== 'sunday') await page.locator(s.shot[0]).screenshot({ path });
  else await shootAround(page, s.shot, path);
  if (process.env.STATE_DUMP) console.log('DUMP', scene, await page.evaluate(q => document.querySelector(q)?.outerHTML.replace(/\s+/g, ' ').slice(0, 3000), process.env.STATE_DUMP));
  await satinChecks(page, `${mode}-state-${scene}`);
});

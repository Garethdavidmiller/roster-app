// OPERATIONS IN SATIN — today's beside Satin's, every section and state, on the REAL app (owner, 9 Dec 2026: "Can you
// start satin design work in operations please. It must be highly designed. Cohesive. Consistent and polished. Do
// several passes, use screenshots for aesthetic polish and aesthetic consistency with other pages. Check all of the
// page, states and buttons."). Writes out/ops/<scene>-<today|satin>.png (gitignored: colleagues' names) and prints each
// Satin scene's dead space (e2e/satin-space.js). Run one scene with SC=<scene>.
//
//   LIVERY_CHROMIUM=/opt/pw-browsers/chromium npx playwright test --config=experiments/livery/playwright.config.mjs \
//     --trace off experiments/livery/opssatin.spec.mjs --reporter=line
import { test } from '../../e2e/fixtures.js';
import { CONFIG } from '../../roster-data.js';
import { seedSession, stubPerfReads, stubUsageReads, openRosterReview } from '../../e2e/helpers.js';
import { alSheetFixture } from '../../e2e/al-sheet-fixture.js';
import { deadSpace } from '../../e2e/satin-space.js';
import { legacyResidue } from '../../e2e/satin-residue.js';
import { mkdirSync } from 'node:fs';

const OUT = new URL('./out/ops/', import.meta.url).pathname; mkdirSync(OUT, { recursive: true });
const ADMIN = CONFIG.ADMIN_NAMES[0];
test.use({ isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
const W = Number(process.env.OPS_W || 375);

/** @param {import('@playwright/test').Page} p @param {boolean} on */
async function open(p, on, { signedOut = false, review = false, e2e = null, gaps = false } = {}) {
    await p.setViewportSize({ width: W, height: 812 });
    if (on) await p.addInitScript(() => localStorage.setItem('myb_satin_calendar', '1'));
    if (e2e) await p.addInitScript(x => { const w = /** @type {any} */ (window); w.__E2E = Object.assign(w.__E2E || {}, x); }, e2e);
    if (gaps) await p.route('https://europe-west2-myb-roster.cloudfunctions.net/getAccountSetupGaps', r => r.fulfill({ status: 200, contentType: 'application/json',
        headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ setUp: [], leavers: [] }) }));
    if (review) { await seedSession(p, ADMIN); await openRosterReview(p); return; }
    if (!signedOut) { await seedSession(p, ADMIN); await stubPerfReads(p); await stubUsageReads(p); }
    await p.goto('/operations.html');
    await p.waitForTimeout(1800);
}
/** Open every section. @param {import('@playwright/test').Page} p */
const openAll = p => p.evaluate(() => { for (const c of document.querySelectorAll('.card')) { const b = c.querySelector('.card-collapsible-body'); if (b && !b.classList.contains('open')) /** @type {HTMLElement|null} */ (c.querySelector('.card-header-toggle'))?.click(); } });
/** @param {import('@playwright/test').Page} p @param {string} id */
const openCard = (p, id) => p.evaluate(i => { const c = document.getElementById(i); const b = c?.querySelector('.card-collapsible-body'); if (b && !b.classList.contains('open')) /** @type {HTMLElement|null} */ (c?.querySelector('.card-header-toggle'))?.click(); }, id);
/** Photograph one section, open. @param {import('@playwright/test').Page} p @param {string} id @param {string} path */
async function shootCard(p, id, path) {
    const el = p.locator(`#${id}`); await el.scrollIntoViewIfNeeded(); await p.waitForTimeout(300);
    const b = await el.boundingBox(); const y = await p.evaluate(() => scrollY);
    if (!b) return;
    await p.screenshot({ path, fullPage: true, clip: { x: 0, y: Math.max(0, b.y + y - 8), width: W, height: Math.min(b.height + 16, 4000) } });
}
const RESETS = [{ id: 'S. Silva', memberName: 'S. Silva', requestedAt: Date.now() - 3600e3, count: 2, provisioned: true },
    { id: 'M. Robson', memberName: 'M. Robson', requestedAt: Date.now() - 60e3, count: 1, provisioned: true }];
const ERRORS = [{ id: 'err1', memberName: 'G. Miller', page: 'admin.html', message: 'TypeError: cannot read properties of undefined', stack: 'at save (admin.js:12)', appVersion: '28.55', userAgent: 'Mozilla/5.0 (Linux; Android 14)', timestamp: Date.now() - 7200e3, resolved: false }];

/** @type {Record<string, { o?: object, a?: (p: import('@playwright/test').Page) => Promise<unknown>, shot?: string }>} */
const S = {
    'page': { shot: 'full' },
    'all-open': { a: async p => { await openAll(p); await p.waitForTimeout(1500); }, shot: 'full' },
    'signin': { o: { signedOut: true }, shot: 'view' },
    'tips': { a: p => p.locator('.btn-card-tips').first().click(), shot: 'view' },
    'review': { o: { review: true }, shot: 'full' },
    'menu': { a: p => p.locator('#navMenuBtn').click(), shot: 'view' },
    'attention-todo': { o: { e2e: { docsByPath: { resetRequests: RESETS }, docs: ERRORS } }, shot: 'view' },
    'attention-clear': { o: { gaps: true }, shot: 'view' },
    'resets': { o: { e2e: { docsByPath: { resetRequests: RESETS }, docs: [] } }, a: p => openCard(p, 'resetRequestsCard'), shot: '#resetRequestsCard' },
    'reset-ask': { o: { e2e: { docsByPath: { resetRequests: RESETS }, docs: [] } }, a: async p => { await openCard(p, 'resetRequestsCard'); await p.waitForTimeout(500); await p.locator('#resetRequestsContent button').first().click(); }, shot: 'view' },
    'errors': { o: { e2e: { docs: ERRORS } }, a: p => openCard(p, 'errorLogCard'), shot: '#errorLogCard' },
    'accounts': { o: { gaps: true }, a: async p => { await openCard(p, 'accountStatusCard'); await openCard(p, 'authSetupCard'); }, shot: 'full' },
    'set-email': { a: async p => { await openCard(p, 'accountStatusCard'); await p.waitForTimeout(800); await p.locator('.email-set-btn').first().click(); }, shot: '#accountStatusCard' },
    'acct-reset-ask': { a: async p => { await openCard(p, 'accountStatusCard'); await p.waitForTimeout(800); await p.locator('.btn-acct-reset').first().click(); }, shot: 'view' },
    'huddle-chosen': { a: p => p.locator('#huddleFileInput, #huddleUploadCard input[type=file]').first().setInputFiles({ name: 'huddle-9-dec.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 x') }), shot: '#huddleUploadCard' },
    'roster-card': { a: p => openCard(p, 'rosterUploadCard'), shot: '#rosterUploadCard' },
    'leave-sheet': { a: async p => { const fx = await alSheetFixture(); await p.evaluate(r => { /** @type {any} */ (window).__E2E.docsByQuery = { overrides: r }; }, fx.records).catch(() => {});
        await openCard(p, 'alSheetCard'); await p.waitForTimeout(400);
        await p.locator('#alSheetFileInput').setInputFiles({ name: 'leave-2026.leave.json', mimeType: 'application/json', buffer: Buffer.from(fx.text) });
        await p.locator('#alSheetCheckBtn').click(); await p.waitForTimeout(1500); }, shot: '#alSheetCard' },
    'enter-shift': { o: { review: true }, a: async p => { await p.locator('.roster-choice-btn--enter').first().click(); await p.waitForTimeout(500); await p.locator('.roster-change-unreadable').first().scrollIntoViewIfNeeded(); }, shot: 'view' },
    'doc-links': { a: p => openCard(p, 'docLinksCard'), shot: '#docLinksCard' },
    'usage': { a: p => openCard(p, 'usageCard'), shot: '#usageCard' },
    'speed': { a: p => openCard(p, 'pageSpeedCard'), shot: '#pageSpeedCard' },
};
const only = process.env.SC?.split(',');
for (const [k, s] of Object.entries(S)) for (const mode of (process.env.MODES || 'today,satin').split(',')) {
    if (only && !only.includes(k)) continue;
    test(`ops ${k} ${mode}`, async ({ page }) => {
        test.setTimeout(90_000);
        await open(page, mode === 'satin', s.o);
        if (s.a) { await s.a(page); await page.waitForTimeout(700); }
        if (s.shot?.startsWith('#')) await shootCard(page, s.shot.slice(1), `${OUT}${k}-${mode}.png`);
        else {
            if (s.shot !== 'view') await page.evaluate(() => scrollTo(0, 0));
            await page.screenshot({ path: `${OUT}${k}-${mode}.png`, fullPage: s.shot === 'full' });
        }
        if (mode === 'satin') {
            const res = await legacyResidue(page);
            const rs = new Set();
            console.log(`RESIDUE ops ${k}: ${res.length ? '' : 'clear'}\n` + res.filter(x => { const key = x.kind + x.box; if (rs.has(key)) return false; rs.add(key); return true; }).map(x => `  ${x.kind} ${x.box}: ${x.detail}`).join('\n'));
            const f = await deadSpace(page);
            const seen = new Set();
            console.log(`OPS ${k}: ${f.length ? '' : 'clear'}\n` + f.filter(x => { const key = x.kind + x.box + x.detail.replace(/\(y=\d+\)/, ''); if (seen.has(key)) return false; seen.add(key); return true; }).map(x => `  ${x.kind} ${x.box}: ${x.detail}`).join('\n'));
        }
    });
}

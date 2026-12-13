// THE LINK DESIGNER, TODAY'S AND SATIN'S, state by state (owner, 9 Dec 2026: "apply the highly designed, highly
// polished satin design to the links designer including every state and button. It must be an obvious improvement on
// the legacy links designer"). Each scene is photographed both ways to out/ld/<scene>-<mode>.png (gitignored), and
// Satin's prints its dead space (e2e/satin-space.js) and anything still drawn today's way (e2e/satin-residue.js).
// Run one scene with SC=<scene>, one mode with MODES=satin.
import { anonymise } from './anonymise.mjs';
import { test, pauseLinkDesigner } from '../../e2e/fixtures.js';
import { seedSession, seedContractTargets, clickDialogConfirm, sheetAction } from '../../e2e/helpers.js';
import { deadSpace } from '../../e2e/satin-space.js';
import { legacyResidue } from '../../e2e/satin-residue.js';
import { mkdirSync } from 'node:fs';

const OUT = new URL('./out/ld/', import.meta.url).pathname; mkdirSync(OUT, { recursive: true });
const W = Number(process.env.LD_W || 375);
test.use({ isMobile: W < 700, hasTouch: W < 700, deviceScaleFactor: 1 });

/** A design of 26 lines, early and late weeks, for the grid to show. */
const PATTERNS = () => { const p = /** @type {any} */ ({}); for (let i = 1; i <= 26; i++) p[String(i)] = i % 3 === 0
    ? { sun: 'RD', mon: '14:00-22:00', tue: '14:00-22:00', wed: '14:00-22:00', thu: '14:00-22:00', fri: 'RD', sat: 'RD' }
    : i % 3 === 1 ? { sun: 'RD', mon: '06:20-14:20', tue: '06:20-14:20', wed: '06:20-14:20', thu: '06:20-14:20', fri: '06:20-14:20', sat: 'RD' }
    : { sun: '08:00-16:00', mon: 'RD', tue: 'RD', wed: '21:30-06:00', thu: '21:30-06:00', fri: '21:30-06:00', sat: '21:30-06:00' }; return p; };

/** @param {import('@playwright/test').Page} p @param {boolean} on */
async function open(p, on, { signedOut = false, design = true, paused = false, welcome = false } = {}) {
    await p.setViewportSize({ width: W, height: W < 700 ? 812 : 900 });
    if (on) await p.addInitScript(() => localStorage.setItem('myb_satin_calendar', '1'));
    if (!welcome) await p.addInitScript(() => localStorage.setItem('myb_links_welcome_seen', '1'));
    if (paused) await pauseLinkDesigner(p);
    if (design) await p.addInitScript(pats => { const w = /** @type {any} */ (window); w.__E2E = w.__E2E || {};
        w.__E2E.docs = [{ id: 'd1', name: 'Winter link', patterns: pats, updatedAt: 1_750_000_000_000, updatedBy: 'S. Silva' },
            { id: 'd2', name: 'Summer link', patterns: Object.fromEntries(Object.entries(pats).map(([k, v]) => [k, k === '4' || k === '9' ? { ...v, mon: 'SPARE', tue: 'RD' } : v])), updatedAt: 1_749_000_000_000, updatedBy: 'S. Silva' },
            { id: 'd3', name: 'An old try', patterns: {}, updatedAt: 1_740_000_000_000, updatedBy: 'G. Miller', deletedAt: { seconds: 1_760_000_000 }, deletedBy: 'G. Miller' }]; }, PATTERNS());
    if (!signedOut) await seedSession(p, 'G. Miller');
    await p.goto('/link-designer.html');
    await p.waitForTimeout(2200);
}
const openCard = (/** @type {any} */ p, /** @type {string} */ id) => p.evaluate(i => { const c = document.getElementById(i); const b = c?.querySelector('.card-collapsible-body'); if (b && !b.classList.contains('open')) c?.querySelector('.card-header-toggle')?.click(); }, id);

/** @type {Record<string, { o?: object, a?: (p: any) => Promise<unknown>, shot?: 'full'|'view' }>} */
const S = {
    'page': { shot: 'full' },
    'empty': { o: { design: false }, shot: 'full' },
    'signin': { o: { signedOut: true }, shot: 'view' },
    'generator': { a: async p => { await openCard(p, 'generatorCard'); await p.locator('#generatorCard').scrollIntoViewIfNeeded(); }, shot: 'full' },
    'built': { o: { design: false }, a: async p => { await openCard(p, 'generatorCard'); await p.locator('#genApplyBtn').click(); await clickDialogConfirm(p, '.dialog-overlay .dialog-btn-confirm').catch(() => {}); await p.waitForTimeout(1200); }, shot: 'full' },
    // The first VISIBLE one: on a computer, Satin's layout keeps a hidden copy of a control ahead of the shown one.
    'picker': { a: p => p.locator('#designPickerBtn, .design-picker-btn, [aria-haspopup="dialog"]').filter({ visible: true }).first().click(), shot: 'view' },
    'tips': { a: p => p.locator('.btn-card-tips').first().click(), shot: 'view' },
    // Satin on a computer stands the drawer as a rail, with no ☰ to tap: the rail is the menu.
    'menu': { a: async p => { const b = p.locator('#navMenuBtn'); if (await b.isVisible()) await b.click(); }, shot: 'view' },
    'cell': { a: async p => { await p.locator('.shift-cell-btn').nth(9).click(); await p.waitForTimeout(400); }, shot: 'view' },
    'paint': { a: async p => { await p.locator('.brush-chip.type-early').first().click(); await p.waitForTimeout(300); await p.locator('#brushBar').scrollIntoViewIfNeeded(); }, shot: 'view' },
    'more': { a: p => p.locator('#designMoreBtn').click(), shot: 'view' },
    'rename': { a: p => p.locator('#designRenameBtn').click(), shot: 'view' },
    'paused': { o: { paused: true }, shot: 'view' },
    'welcome': { o: { welcome: true }, shot: 'view' },
    'import': { a: p => sheetAction(p, 'importDesignBtn'), shot: 'view' },
    'bin': { a: p => sheetAction(p, 'designBinBtn'), shot: 'view' },
    'compare': { a: async p => { await sheetAction(p, 'compareBtn'); await p.waitForTimeout(800); }, shot: 'full' },
    'coverage': { a: async p => { await p.locator('#coverageCard').scrollIntoViewIfNeeded(); }, shot: 'view' },
    'checks': { a: async p => { await p.locator('#designChecksCard').scrollIntoViewIfNeeded(); }, shot: 'view' },
    'print': { a: async p => { await p.emulateMedia({ media: 'print' }); }, shot: 'full' },
};
const only = process.env.SC?.split(',');
for (const [k, s] of Object.entries(S)) for (const mode of (process.env.MODES || 'today,satin').split(',')) {
    if (only && !only.includes(k)) continue;
    test(`ld ${k} ${mode}`, async ({ page }) => {
        test.setTimeout(90_000);
        await open(page, mode === 'satin', s.o);
        if (s.a) { await s.a(page); await page.waitForTimeout(700); }
        if (s.shot !== 'view') await page.evaluate(() => scrollTo(0, 0));
        await anonymise(page);   // every colleague's name replaced (the legacy design's picture pack is shared)
        await page.screenshot({ path: `${OUT}${k}-${mode}-${W}.png`, fullPage: s.shot === 'full' });
        // SEQ=1: the full page as screens, top to bottom (a long photo is shrunk past reading when viewed).
        if (process.env.SEQ && s.shot === 'full') {
            const h = await page.evaluate(() => document.documentElement.scrollHeight); const vh = page.viewportSize()?.height ?? 812;
            for (let y = 0, i = 0; y < h; y += vh - 60, i++) { await page.evaluate(yy => scrollTo(0, yy), y); await page.waitForTimeout(150);
                await page.screenshot({ path: `${OUT}${k}-${mode}-${W}-s${i}.png` }); }
        }
        if (process.env.VIEW) await page.screenshot({ path: `${OUT}${k}-${mode}-${W}-view.png` });
        if (process.env.DBG) console.log(await page.evaluate(() => { const g = document.getElementById('generatorCard'); const gt = g.getBoundingClientRect().top + scrollY;
            return [...document.querySelectorAll('#linksGridBody > .card-body > *')].map(e => `${e.tagName}#${e.id}.${String(e.className).slice(0, 40)} top=${Math.round(e.getBoundingClientRect().top + scrollY)} off=${/** @type {HTMLElement} */ (e).offsetTop} disp=${getComputedStyle(e).display} h=${Math.round(e.getBoundingClientRect().height)} ${getComputedStyle(e).position}`).join('\n') + `\nGEN ${gt}`; }));
        if (process.env.CLIP) { const [y, h] = process.env.CLIP.split(',').map(Number);
            await page.screenshot({ path: `${OUT}${k}-${mode}-${W}-clip.png`, fullPage: true, clip: { x: 0, y, width: W, height: h } }); }
        if (mode === 'satin') {
            const f = await deadSpace(page); const r = await legacyResidue(page);
            const seen = new Set();
            console.log(`LD ${k}: space ${f.length}, residue ${r.length}\n` + [...f.map(x => `  ${x.kind} ${x.box}: ${x.detail}`), ...r.map(x => `  ${x.kind} ${x.box}: ${x.detail}`)]
                .filter(l => { const key = l.replace(/\(y=-?\d+\)/, ''); if (seen.has(key)) return false; seen.add(key); return true; }).join('\n'));
        }
    });
}

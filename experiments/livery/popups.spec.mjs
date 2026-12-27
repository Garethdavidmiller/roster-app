// EVERY POP-UP OF EVERY SATIN PAGE, on the real app, opened one at a time (owner, 9 Dec 2026: "do an audit of any page,
// screen, state or button that has not been prepared in the satin design"). states.spec.mjs walks what a page becomes
// through its own controls; this opens every `.lb-overlay` each page holds — the notices most of all, which a device
// sees once and nobody photographs — and the Calendar's three document viewers, and reads each for today's marks
// (e2e/satin-residue.js) and dead space (e2e/satin-space.js). Writes out/popups/<page>-<id>.png (gitignored). A pop-up
// is opened with the classes createLightbox sets, so a notice past its dates is still seen. PG=<part of a url> runs one.
//
//   LIVERY_CHROMIUM=/opt/pw-browsers/chromium npx playwright test --config=experiments/livery/playwright.config.mjs \
//     experiments/livery/popups.spec.mjs --reporter=line
import { test } from '../../e2e/fixtures.js';
import { CONFIG } from '../../roster-data.js';
import { seedSession, seedCalendarMember, suppressCalendarNotices, mountNotices } from '../../e2e/helpers.js';
import { deadSpace } from '../../e2e/satin-space.js';
import { legacyResidue } from '../../e2e/satin-residue.js';
import { colourCensus, colourTokens, summarise } from './colour-census.mjs';
import { mkdirSync, writeFileSync } from 'node:fs';

const OUT = new URL(process.env.DESK ? './out/popups-desk/' : './out/popups/', import.meta.url).pathname; mkdirSync(OUT, { recursive: true });
const ADMIN = CONFIG.ADMIN_NAMES[0];
// DESK=1 opens them on a computer (1366×768, a mouse) — the large-screen pass's check (owner, 9 Dec 2026).
const DESK = !!process.env.DESK;
test.use(DESK ? { isMobile: false, hasTouch: false, deviceScaleFactor: 1 } : { isMobile: true, hasTouch: true, deviceScaleFactor: 1 });

const PAGES = ['/', '/admin.html', '/settings.html', '/paycalc.html', '/newlink.html', '/operations.html',
    '/links-selector.html?proposal=LC-26-T10&line=7'];
const only = process.env.PG?.split(',');

for (const url of PAGES) {
    if (only && !only.some(o => url.includes(o))) continue;
    test(`popups ${url}`, async ({ page }) => {
        test.setTimeout(300_000);
        await page.setViewportSize(DESK ? { width: 1366, height: 768 } : { width: 375, height: 812 });
        await page.addInitScript(() => {
            for (const k of ['myb_notif_prompt_done', 'myb_swipe_hint_seen', 'myb_install_prompt_done', 'myb_links_selector_welcome_seen',
                'myb_pc_ns_migrated', 'myb_pc_ytd_notice_2_shown', 'myb_pc_gmiller_setup']) localStorage.setItem(k, '1');
        });
        await seedCalendarMember(page, ADMIN); await suppressCalendarNotices(page); await seedSession(page, ADMIN);
        await page.goto(url);
        await page.waitForTimeout(2500);
        await mountNotices(page, url === '/' ? 'index.html' : url.slice(1).split('?')[0]);   // each is built only when it opens (notice-card.js), so none was here to photograph
        const ids = await page.locator('.lb-overlay[id]').evaluateAll(os => os.filter(o => !o.classList.contains('visible')).map(o => o.id));
        const before = new Set((await legacyResidue(page)).map(f => `${f.kind} ${f.box}`));
        const name = url.replace(/[/?=&.]+/g, '-').replace(/^-|-$/g, '') || 'calendar';
        const lines = [];
        for (const id of ids) {
            await page.evaluate(i => {
                const o = /** @type {HTMLElement} */ (document.getElementById(i));
                o.classList.add('visible'); document.body.classList.add('lb-open');
                requestAnimationFrame(() => o.classList.add('open'));
            }, id);
            await page.waitForTimeout(500);
            await page.screenshot({ path: `${OUT}${name}-${id}.png` });
            writeFileSync(`${OUT}${name}-${id}.colours.txt`, summarise((await page.evaluate(colourCensus, colourTokens())).filter(f => f.inside === id)).join('\n'));   // §0.4 step 6
            const res = (await legacyResidue(page)).filter(f => !before.has(`${f.kind} ${f.box}`));
            const content = await page.locator(`#${id} .lb-content[id]`).first().getAttribute('id', { timeout: 500 }).catch(() => null);
            const sp = content ? await deadSpace(page, { root: `#${content}` }) : [];
            lines.push(`${id}: residue ${res.length}, space ${sp.length}` + [...res, ...sp].map(f => `\n    ${f.kind} ${f.box}: ${f.detail}`).join(''));
            await page.evaluate(i => { const o = /** @type {HTMLElement} */ (document.getElementById(i)); o.classList.remove('open', 'visible'); document.body.classList.remove('lb-open'); }, id);
            await page.waitForTimeout(250);
        }
        if (url === '/') for (const hash of ['#huddle', '#circular', '#newsletter']) {
            await page.evaluate(h => { location.hash = h; }, hash);
            await page.waitForTimeout(1500);
            await page.screenshot({ path: `${OUT}${name}-${hash.slice(1)}.png` });
            const res = (await legacyResidue(page)).filter(f => !before.has(`${f.kind} ${f.box}`));
            lines.push(`${hash}: residue ${res.length}` + res.map(f => `\n    ${f.kind} ${f.box}: ${f.detail}`).join(''));
            await page.evaluate(() => history.back()); await page.waitForTimeout(800);
        }
        console.log(`== ${url} (${ids.length} pop-ups)\n` + lines.join('\n'));
    });
}

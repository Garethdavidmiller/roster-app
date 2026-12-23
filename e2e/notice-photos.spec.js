// @ts-check
/**
 * EVERY NOTICE CARD, PHOTOGRAPHED — run by `npm run notice:photos` (playwright.notice-photos.mjs says why).
 *
 * THE CARDS ARE FOUND, NOT LISTED: every `.lb-overlay` holding a `.notice-lb-content` card on each page below, so a new
 * notice is photographed the day it is added, with nothing to remember. Each is opened the way overlay.js opens one
 * (`lb-open` on the body, then `visible`, then `open` a frame later) rather than through its own gate: a notice's
 * dates, audience and queue are tested elsewhere (calendar-notices.*), and going through them would need a hand-kept
 * table of dates that drifts. What that costs: a line a notice chooses in its own `onOpen` (the install notice's
 * per-device steps) stays as the markup has it, hidden — the contact sheet says so beside that card.
 *
 * Output, gitignored: `e2e/notice-photos/<page>-<card>.png`, and `e2e/notice-photos/index.html`, a contact sheet with each
 * card's title and whether it fits on the screen or scrolls inside itself.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { test, expect } from './fixtures.js';
import { CONFIG, teamMembers } from '../roster-data.js';
import { seedMemberSession, waitForOverlayAtRest } from './helpers.js';

const OUT = new URL('./notice-photos/', import.meta.url);

// A CEA on a normal contract and on no role list: the Pay Calculator prices them, and the New CEA Link is theirs.
// Found, not named, so a leaver cannot break the run.
const roles = [...CONFIG.ADMIN_NAMES, ...(CONFIG.MANAGER_NAMES || []), ...(CONFIG.NEWLINK_PREVIEW || [])];
const WHO = teamMembers.find(m => !m.hidden && !m.managerOnly && !roles.includes(m.name) && m.role === 'CEA' && !m.bilingualContract)?.name;

/** The pages with notices, and what says each has finished opening. */
const PAGES = [
    { page: 'index.html', path: '/', ready: '#calendarDisplay .calendar-day' },
    { page: 'admin.html', path: '/admin.html', ready: '.day-row' },
    { page: 'paycalc.html', path: '/paycalc.html', ready: '#satH' },
];

/** @type {Array<{ page: string, card: string, title: string, file: string, fits: boolean, height: number }>} */
const shot = [];

test.beforeAll(() => { mkdirSync(OUT, { recursive: true }); });

for (const { page: name, path, ready } of PAGES) {
    test(`every notice card on ${name}`, async ({ page }) => {
        expect(WHO, 'the roster has a CEA on a normal contract').toBeTruthy();
        await seedMemberSession(page, WHO);          // a session and an identity; answers every notice, so none opens by itself
        await page.addInitScript(() => { try { localStorage.setItem('myb_pc_ns_migrated', '1'); } catch { /* private mode */ } });
        await page.goto(path);
        await expect(page.locator(ready).first()).toBeVisible();
        const ids = await page.locator('.lb-overlay:has(.notice-lb-content)').evaluateAll(els => els.map(e => e.id));
        expect(ids.length, `${name} has notice cards to photograph`).toBeGreaterThan(0);

        for (const id of ids) {
            // Whatever the page opened itself is put away first, so one card is photographed alone.
            await page.evaluate(async (overlayId) => {
                document.querySelectorAll('.lb-overlay.visible, .lb-overlay.open').forEach(o => o.classList.remove('visible', 'open'));
                const ov = /** @type {HTMLElement} */ (document.getElementById(overlayId));
                ov.querySelectorAll('img[loading="lazy"]').forEach(img => img.setAttribute('loading', 'eager'));
                document.body.classList.add('lb-open');
                ov.classList.add('visible');
                await new Promise(r => requestAnimationFrame(() => r(undefined)));
                ov.classList.add('open');
            }, id);
            const card = page.locator(`#${id} .notice-lb-content`);
            await waitForOverlayAtRest(card);
            const images = card.locator('img');
            for (let i = 0; i < await images.count(); i++) {
                await expect.poll(() => images.nth(i).evaluate(el => /** @type {HTMLImageElement} */ (el).complete), { timeout: 10_000 }).toBe(true);
            }
            const file = `${name.replace(/\.html$/, '')}-${id.replace(/Lb$/, '')}.png`;
            await card.screenshot({ path: new URL(file, OUT).pathname });
            const m = await card.evaluate(el => ({
                title: el.querySelector('.lightbox-app-name')?.textContent?.trim() ?? '(no title)',
                fits: el.scrollHeight <= el.clientHeight + 1,
                height: Math.round(el.getBoundingClientRect().height),
            }));
            shot.push({ page: name, card: id, file, ...m });
            await page.evaluate((overlayId) => {
                document.getElementById(overlayId)?.classList.remove('visible', 'open');
                document.body.classList.remove('lb-open');
            }, id);
        }
    });
}

test.afterAll(() => {
    /** @param {string} s */ const esc = s => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] ?? c);
    const cards = shot.map(s => `<figure><img src="${esc(s.file)}" alt="${esc(s.title)}">
<figcaption><b>${esc(s.title)}</b><br>${esc(s.page)} · #${esc(s.card)} · ${s.fits ? 'fits on the screen' : '<em>scrolls inside the card</em>'}${
        s.card === 'installNoticeLb' ? ' · its per-device steps are chosen as it opens, so none shows here' : ''}</figcaption></figure>`).join('\n');
    writeFileSync(new URL('index.html', OUT), `<!doctype html><meta charset="utf-8"><title>Notice photographs</title>
<style>body{font:15px system-ui,sans-serif;margin:16px;background:#eef1f5;color:#102030}
main{display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:20px;align-items:start}
figure{margin:0}img{width:100%;height:auto;display:block}figcaption{margin-top:6px;line-height:1.4}em{color:#a33}</style>
<h1>Notice photographs</h1><p>${shot.length} cards, ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC, at 390 px.</p>
<main>${cards}</main>`);
});

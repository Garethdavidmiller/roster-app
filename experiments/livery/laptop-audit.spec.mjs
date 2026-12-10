// THE LAPTOP AND DESKTOP AUDIT (owner, 10 Dec 2026: "the large-screen experience was the weakest part of the legacy
// design … whether a colleague can read the roster, change something and confirm the result comfortably on an ordinary
// work laptop"). Chromium (Playwright's, on Linux) with the Satin switch on, a mouse, fixture data, a fixed clock.
// Browser zoom is EMULATED: a 1280×650 window at 150% is a 853×433 CSS viewport drawn at 1.5× — what the page lays out
// for; it is not Windows, so native emoji, scrollbars and the OS's own pickers are not what a Windows laptop shows.
//
//   PHASE=before|after LIVERY_CHROMIUM=/opt/pw-browsers/chromium npx playwright test \
//     --config=experiments/livery/playwright.config.mjs --trace off --workers=1 laptop-audit.spec.mjs
// → out/laptop/<phase>/<page>-<w>x<h>[@zoom].png (the first screen, nothing scrolled; colleagues' names replaced) and
//   out/laptop/<phase>/metrics.json, which laptop-audit.py reads.
import { test, appTab } from '../../e2e/fixtures.js';
import { teamMembers } from '../../roster-data.js';
import * as O from './openers.mjs';
import { mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';

const PHASE = process.env.PHASE || 'before';
const OUT = new URL(`./out/laptop/${PHASE}/`, import.meta.url).pathname; mkdirSync(OUT, { recursive: true });
const ADMIN = O.ADMIN;
test.use({ isMobile: false, hasTouch: false });

/** [label, css width, css height, device scale] — the window, or the window at a zoom (the CSS viewport shrinks by it). */
const VIEWS = [
    ['1280x650', 1280, 650, 1], ['1440x900', 1440, 900, 1], ['1920x1080', 1920, 1080, 1], ['960x720', 960, 720, 1],
    ['1280x650@125', 1024, 520, 1.25], ['1280x650@150', 853, 433, 1.5], ['1280x650@200', 640, 325, 2],
];
const SWEEP = [599, 601, 1023, 1025, 1199, 1201, 1599, 1601];

/** @typedef {import('@playwright/test').Page} Page */
const PAGES = /** @type {Array<[string, string, string]>} */ ([
    // [name, url, the page's main thing — must it be on the first screen?]
    ['calendar', '/', '.calendar-grid'],
    ['team', '/', '.team-table'],
    ['admin', '/admin.html', '#change-shift .day-row'],
    ['pay', '/paycalc.html', '#netDisplay'],
    ['operations', '/operations.html', '#huddleUploadCard'],
    ['settings', '/settings.html', '#contactCard'],
    ['trains', '/trains.html', '#trLookupInput'],
    ['newlink', '/newlink.html', '.nl-name-title'],
    ['selector', '/links-selector.html?proposal=LC-26-T10&line=7', '.calendar-grid'],
    ['guide', '/staff-guide.html', 'main'],
    ['signin', '/admin.html', '#loginOverlay'],
    ['frontdoor', '/', 'main'],
]);
const only = process.env.PG?.split(',');

const anonymise = (/** @type {Page} */ page) => page.evaluate(names => {
    const map = new Map(names.map((n, i) => [n, `Colleague ${i + 1}`]));
    const re = new RegExp(names.map(n => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).sort((a, b) => b.length - a.length).join('|'), 'g');
    const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode(); n; n = walk.nextNode()) if (re.test(n.textContent ?? '')) { re.lastIndex = 0; n.textContent = (n.textContent ?? '').replace(re, m => map.get(m) ?? m); }
}, teamMembers.map(m => m.name).filter(n => n !== ADMIN));

/** Open a page the way its own e2e opens it (openers.mjs), signed in as that page needs. @param {Page} page @param {string} name */
async function open(page, name) {
    const opener = /** @type {Record<string, (p: Page) => Promise<void>>} */ (O)[name === 'operations' ? 'ops' : name];
    await opener(page);
}

/** What a first screen shows and how the page uses the width. */
function measure(/** @type {string} */ key) {
    const vw = innerWidth, vh = innerHeight, se = /** @type {Element} */ (document.scrollingElement);
    const shown = (/** @type {Element} */ e) => e.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && e.getBoundingClientRect().width > 0;
    const main = document.querySelector('main') ?? document.body;
    const boxes = [...main.querySelectorAll('*')].filter(shown);
    const left = Math.min(...boxes.map(e => e.getBoundingClientRect().left)), right = Math.max(...boxes.map(e => e.getBoundingClientRect().right));
    // The longest line of prose, in characters: a paragraph's width over its average glyph (0.5em is Inter's).
    let longest = 0, longestText = '';
    for (const p of document.querySelectorAll('main p, main .hint, main .card-explainer, main li, .lb-content p')) {
        if (!shown(p) || (p.textContent ?? '').trim().length < 60) continue;
        const r = p.getBoundingClientRect(), fs = parseFloat(getComputedStyle(p).fontSize);
        const ch = Math.round(r.width / (fs * 0.5));
        if (ch > longest) { longest = ch; longestText = (p.textContent ?? '').trim().slice(0, 40); }
    }
    // What stays on screen (fixed or stuck) and how much of the height it takes.
    let fixedH = 0; const fixed = [];
    for (const e of document.querySelectorAll('body *')) {
        const cs = getComputedStyle(e);
        if ((cs.position === 'fixed' || cs.position === 'sticky') && shown(e)) {
            const r = e.getBoundingClientRect();
            if (r.height > 20 && r.width > vw * 0.3 && r.top < vh && r.bottom > 0) { fixed.push(`${e.tagName.toLowerCase()}${e.id ? '#' + e.id : ''}.${[...e.classList].slice(0, 2).join('.')} ${Math.round(r.height)}px@${Math.round(r.top)}`); fixedH += Math.min(r.height, vh); }
        }
    }
    const k = key ? document.querySelector(key) : null; const kr = k?.getBoundingClientRect();
    return {
        vw, vh, hScroll: se.scrollWidth > vw + 1 ? se.scrollWidth - vw : 0, docH: se.scrollHeight,
        content: { left: Math.round(left), right: Math.round(right), width: Math.round(right - left) },
        longestLineCh: longest, longestText, fixed, fixedShare: Math.round(100 * fixedH / vh),
        key: k ? { top: Math.round(kr?.top ?? 0), bottom: Math.round(kr?.bottom ?? 0), onFirstScreen: (kr?.top ?? 1e9) < vh, wholeOnFirstScreen: (kr?.bottom ?? 1e9) <= vh } : null,
    };
}
const save = (/** @type {string} */ name, /** @type {object} */ m) => {
    const f = `${OUT}metrics.json`; const all = existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : {};
    all[name] = m; writeFileSync(f, JSON.stringify(all, null, 1));
};

// ── 1. Every page, the first screen, at each window and zoom ──────────────────────────────────────────────────────────
for (const [label, w, h, dpr] of VIEWS) for (const [name, url, key] of PAGES) {
    if (only && !only.includes(name)) continue;
    test(`page ${name} ${label}`, async ({ browser }) => {
        test.setTimeout(60_000);
        const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: dpr });
        const page = await appTab(ctx);
        await open(page, name);
        await anonymise(page);
        await page.screenshot({ path: `${OUT}${name}-${label}.png` });
        save(`${name} ${label}`, await page.evaluate(measure, key));
        await ctx.close();
    });
}

// ── 2. Through the breakpoints: does anything scroll sideways, and which layout is it? ────────────────────────────────
for (const w of SWEEP) for (const [name] of PAGES) {
    if (only && !only.includes(name)) continue;
    // One test per width and page: a page that hangs is named, and the rest are still measured (one loop of twelve
    // ran into its own timeout, whichever page it was).
    test(`sweep ${w} ${name}`, async ({ browser }) => {
        test.setTimeout(30_000);
        const ctx = await browser.newContext({ viewport: { width: w, height: 760 } });
        const page = await appTab(ctx);
        await open(page, name);
        save(`sweep ${w} ${name}`, await page.evaluate(() => ({ hScroll: Math.max(0, document.documentElement.scrollWidth - innerWidth),
            rail: document.body.classList.contains('sp-rail'),
            dock: !!document.querySelector('body.spbar .sp-bar') && getComputedStyle(/** @type {Element} */ (document.querySelector('.sp-bar'))).position !== 'fixed' })));
        await ctx.close();
    });
}

// ── 3. Tasks on the short laptop and a comfortable one ────────────────────────────────────────────────────────────────
for (const [label, w, h] of /** @type {const} */ ([['1280x650', 1280, 650], ['1440x900', 1440, 900]])) {
    test(`task calendar ${label}: next week's shifts, a day's detail, back to the same week`, async ({ browser }) => {
        const ctx = await browser.newContext({ viewport: { width: w, height: h } }); const page = await appTab(ctx);
        await open(page, 'calendar');
        const r = {};
        // Next week: is it on the first screen (this month's last weeks), or must the page scroll?
        r.weeksOnFirstScreen = await page.evaluate(() => [...document.querySelectorAll('.calendar-grid .calendar-day:not(.other-month)')]
            .filter(c => c.getBoundingClientRect().bottom <= innerHeight).length);
        r.daysInMonth = await page.locator('.calendar-grid .calendar-day:not(.other-month)').count();
        const day = page.locator('.calendar-day:not(.other-month)').nth(17);
        await day.click(); await page.waitForTimeout(600);
        r.daySheet = await page.evaluate(() => { const c = document.querySelector('#dayDetailContent'); const b = c?.getBoundingClientRect();
            const acts = [...(c?.querySelectorAll('button, a') ?? [])].filter(a => a.checkVisibility() && !a.classList.contains('lb-close'));
            return b ? { top: Math.round(b.top), bottom: Math.round(b.bottom), fits: b.top >= 0 && b.bottom <= innerHeight,
                actsReachable: acts.every(a => { const q = a.getBoundingClientRect(); return q.bottom <= innerHeight || (c?.scrollHeight ?? 0) > (c?.clientHeight ?? 0); }) } : null; });
        await page.screenshot({ path: `${OUT}task-calendar-day-${label}.png` });
        await page.keyboard.press('Escape'); await page.waitForTimeout(500);
        r.focusBackOnDay = await page.evaluate(() => !!document.activeElement?.closest('.calendar-day'));
        r.scrollAfter = await page.evaluate(() => scrollY);
        save(`task calendar ${label}`, r); await ctx.close();
    });

    test(`task team ${label}: follow a row across the screen`, async ({ browser }) => {
        const ctx = await browser.newContext({ viewport: { width: w, height: h } }); const page = await appTab(ctx);
        await open(page, 'team');
        await anonymise(page);
        await page.screenshot({ path: `${OUT}task-team-${label}.png` });
        const r = await page.evaluate(() => {
            const rows = [...document.querySelectorAll('.team-table tbody tr')].filter(e => e.checkVisibility());
            const first = rows[0]?.getBoundingClientRect();
            const scrollers = [...document.querySelectorAll('body *')].filter(e => e.closest('.team-table') || e.querySelector('.team-table')).filter(e => e.scrollWidth > e.clientWidth + 2 && /auto|scroll/.test(getComputedStyle(e).overflowX));
            return { rows: rows.length, rowsOnFirstScreen: rows.filter(r => r.getBoundingClientRect().bottom <= innerHeight).length,
                rowWidth: first ? Math.round(first.width) : 0, rowHeight: first ? Math.round(first.height) : 0, ownScrollers: scrollers.length,
                headStuck: [...document.querySelectorAll('body *')].filter(e => e.closest('.team-table') || e.querySelector('.team-table')).some(e => getComputedStyle(e).position === 'sticky') };
        });
        save(`task team ${label}`, r); await ctx.close();
    });

    test(`task pay ${label}: change an input, find the result`, async ({ browser }) => {
        const ctx = await browser.newContext({ viewport: { width: w, height: h } }); const page = await appTab(ctx);
        await open(page, 'pay');
        const before = await page.locator('#netDisplay').textContent();
        const field = page.locator('#hoursSection input, .hours-row input, input[id^="sat"], input[type="number"]').first();
        await field.scrollIntoViewIfNeeded(); await field.click(); await field.fill('8'); await page.keyboard.press('Tab'); await page.waitForTimeout(700);
        const r = await page.evaluate(() => {
            const vis = (/** @type {Element|null} */ e) => { if (!e) return null; const b = e.getBoundingClientRect(); return { top: Math.round(b.top), bottom: Math.round(b.bottom), inView: b.top >= 0 && b.bottom <= innerHeight }; };
            const totals = [...document.querySelectorAll('#netDisplay, .pc-bar, .sp-paybar, [class*="take-home"], #stickyNet, .net-bar')].filter(e => e.checkVisibility());
            return { field: vis(document.activeElement?.previousElementSibling ?? document.activeElement), totals: totals.map(t => ({ el: `${t.tagName.toLowerCase()}#${t.id}.${[...t.classList].slice(0, 2).join('.')}`, ...vis(t) })) };
        });
        r.netBefore = before; r.netAfter = await page.locator('#netDisplay').textContent();
        await page.screenshot({ path: `${OUT}task-pay-${label}.png` });
        save(`task pay ${label}`, r); await ctx.close();
    });

    test(`task admin ${label}: next week, stage a change, the save in reach`, async ({ browser }) => {
        const ctx = await browser.newContext({ viewport: { width: w, height: h } }); const page = await appTab(ctx);
        await open(page, 'admin');
        await page.waitForSelector('.week-panel .day-row', { timeout: 10000 });
        const r = {};
        r.rowsOnFirstScreen = await page.evaluate(() => [...document.querySelectorAll('.day-row')].filter(e => e.checkVisibility() && e.getBoundingClientRect().bottom <= innerHeight).length);
        await page.locator('#nextWeekBtn').click({ timeout: 5000 }); await page.waitForTimeout(700);
        const row = page.locator('.week-panel .day-row').nth(5); await row.scrollIntoViewIfNeeded();
        await row.locator('input[type="checkbox"]').first().check({ force: true });   // a day's pills show once it is ticked
        await row.locator('.type-pill-btn[data-type="annual_leave"]').click({ timeout: 5000 }); await page.waitForTimeout(500);
        r.save = await page.evaluate(() => { const s = document.getElementById('saveBtn'); const b = s?.getBoundingClientRect();
            return b ? { top: Math.round(b.top), bottom: Math.round(b.bottom), inView: b.top >= 0 && b.bottom <= innerHeight, disabled: s?.hasAttribute('disabled') } : null; });
        r.stagedRowInView = await row.evaluate(e => { const b = e.getBoundingClientRect(); return b.top >= 0 && b.bottom <= innerHeight; });
        await anonymise(page);
        await page.screenshot({ path: `${OUT}task-admin-${label}.png` });
        save(`task admin ${label}`, r); await ctx.close();
    });

    test(`task ops ${label}: the busiest table, its last row, the reset at the right edge`, async ({ browser }) => {
        const ctx = await browser.newContext({ viewport: { width: w, height: h } }); const page = await appTab(ctx);
        await open(page, 'operations');
        const r = {};
        await page.evaluate(() => { for (const c of document.querySelectorAll('.card[id]')) { const t = c.querySelector('.card-header-toggle'); if (t && !c.querySelector('.card-collapsible-body.open')) /** @type {HTMLElement} */ (t).click(); } });
        await page.waitForTimeout(900);
        const last = page.locator('.acct-row').last();
        r.rows = await page.locator('.acct-row').count();
        if (r.rows) {
            await last.scrollIntoViewIfNeeded();
            const btn = last.locator('button').last();
            r.lastRowButton = await btn.evaluate(b => { const q = b.getBoundingClientRect(); return { right: Math.round(q.right), vw: innerWidth, text: (b.textContent ?? '').trim().slice(0, 30) }; }).catch(() => null);
            await btn.click({ timeout: 4000 }).catch(() => {}); await page.waitForTimeout(700);
            r.dialog = await page.evaluate(() => { const c = [...document.querySelectorAll('.lb-overlay.visible .lb-content')].at(-1); const b = c?.getBoundingClientRect();
                return b ? { top: Math.round(b.top), bottom: Math.round(b.bottom), fits: b.top >= 0 && b.bottom <= innerHeight } : null; });
            await anonymise(page);
            await page.screenshot({ path: `${OUT}task-ops-reset-${label}.png` });
            await page.keyboard.press('Escape'); await page.waitForTimeout(500);
            r.focusBack = await page.evaluate(() => (document.activeElement?.closest('.acct-row') ? 'row' : document.activeElement?.tagName));
        }
        save(`task ops ${label}`, r); await ctx.close();
    });
}

// ── 4. Every pop-up on the short laptop, at 100% and 150%: title, fields and acts in reach ────────────────────────────
for (const [label, w, h, dpr] of /** @type {const} */ ([['1280x650', 1280, 650, 1], ['1280x650@150', 853, 433, 1.5]])) {
    test(`popups ${label}`, async ({ browser }) => {
        test.setTimeout(180_000);
        const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: dpr }); const page = await appTab(ctx);
        const res = {};
        for (const url of ['calendar', 'pay', 'admin', 'operations', 'settings']) {
            await open(page, url);
            const ids = await page.locator('.lb-overlay[id]').evaluateAll(os => os.filter(o => !o.classList.contains('visible')).map(o => o.id));
            for (const id of ids) {
                await page.evaluate(i => { const o = document.getElementById(i); o?.classList.add('visible', 'open'); document.body.classList.add('lb-open'); }, id);
                await page.waitForTimeout(220);
                const m = await page.evaluate(i => {
                    const c = document.querySelector(`#${i} .lb-content`); if (!c || !c.checkVisibility()) return null;
                    const b = c.getBoundingClientRect(); const scrolls = c.scrollHeight > c.clientHeight + 2 && /auto|scroll/.test(getComputedStyle(c).overflowY);
                    const title = c.querySelector('h2, .dialog-title, .lightbox-app-name, .dp-title, .tips-lb-title'); const t = title?.getBoundingClientRect();
                    return { top: Math.round(b.top), bottom: Math.round(b.bottom), h: Math.round(b.height), fits: b.top >= -1 && b.bottom <= innerHeight + 1, scrolls,
                        titleVisible: t ? t.top >= 0 && t.bottom <= innerHeight : null };
                }, id);
                if (m) res[`${url} #${id}`] = m;
                await page.evaluate(i => { const o = document.getElementById(i); o?.classList.remove('visible', 'open'); document.body.classList.remove('lb-open'); }, id);
            }
        }
        save(`popups ${label}`, res); await ctx.close();
    });
}

// ── 5. The keyboard: Tab through the Calendar and Pay; is each stop seen, and does the order follow the screen? ───────
for (const [name, url] of /** @type {const} */ ([['calendar', '/'], ['pay', '/paycalc.html'], ['admin', '/admin.html']])) {
    test(`keys ${name} 1280x650`, async ({ browser }) => {
        const ctx = await browser.newContext({ viewport: { width: 1280, height: 650 } }); const page = await appTab(ctx);
        await open(page, name);
        await page.locator('body').click({ position: { x: 2, y: 2 } }).catch(() => {});
        const stops = [];
        for (let i = 0; i < 30; i++) {
            await page.keyboard.press('Tab');
            stops.push(await page.evaluate(() => {
                const e = document.activeElement; if (!e || e === document.body) return null;
                const cs = getComputedStyle(e), b = e.getBoundingClientRect();
                const ring = (cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) > 0) || /rgb/.test(cs.boxShadow);
                return { el: `${e.tagName.toLowerCase()}${e.id ? '#' + e.id : ''}`, label: (e.getAttribute('aria-label') || e.textContent || '').trim().slice(0, 24),
                    x: Math.round(b.left), y: Math.round(b.top), inView: b.bottom > 0 && b.top < innerHeight, ring };
            }));
        }
        save(`keys ${name}`, stops);
        await ctx.close();
    });
}

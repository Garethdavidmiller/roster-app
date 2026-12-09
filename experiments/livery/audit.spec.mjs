// THE CROSS-PAGE AUDIT — the REAL app with the Satin switch on, every designed page and its main pop-ups, measured
// against the design language (SATIN_DESIGN_LANGUAGE.md §2, §4.2, §5, §7, §8). Written 8 Dec 2026, when the owner
// asked whether any of the Satin work was incomplete ("Do both"): the per-page checks had each passed, but nobody had
// walked every page side by side since the Links Selector and New CEA Link joined.
//
// For each surface, at 375 and 320px, it records:
//   · every control whose hit area is under 44px (the same walk as satin-checks.mjs);
//   · every corner, circle size, type size and weight NOT in the guide's lists — "if a value is not in these tables,
//     it is a bug" (§4.2);
//   · axe at WCAG 2.2 AA;
//   · then at 1.3x text: the page scrolling sideways, text cut by an ellipsis, anything past the screen's edge;
//   · the masthead's height and the title sizes, so pages can be compared with each other (the cross-page part).
// It FAILS nothing — it is a survey. Findings print as one block per surface and go to out/audit/ with a photo of
// each state (gitignored: the photos show colleagues' names).
//
//   LIVERY_CHROMIUM=/opt/pw-browsers/chromium npx playwright test --config=experiments/livery/playwright.config.mjs \
//     --trace off experiments/livery/audit.spec.mjs --reporter=line
import { test } from '../../e2e/fixtures.js';
import AxeBuilder from '@axe-core/playwright';
import { CONFIG } from '../../roster-data.js';
import { seedSession, seedMemberSession, seedCalendarMember, suppressCalendarNotices, scaleText, openRosterReview } from '../../e2e/helpers.js';
import { mkdirSync, writeFileSync } from 'node:fs';

const OUT = new URL('./out/audit/', import.meta.url).pathname; mkdirSync(OUT, { recursive: true });
const ADMIN = CONFIG.ADMIN_NAMES[0];
test.use({ isMobile: true, hasTouch: true, deviceScaleFactor: 2 });

// §4.2 and §5 — the only values there are.
const CORNERS = [4, 6, 7, 10, 12, 14, 24];
const CIRCLES = [26, 28, 36, 40];   // 28: a section's ? and open/close, rings (9 Dec 2026)
const TYPE = [11, 12, 13, 14, 15, 16, 18, 20];
const FIGURE = [24, 30];            // a figure that is the point: 24–30px
const WEIGHTS = ['400', '600', '700'];

/** @param {import('@playwright/test').Page} page */
const switchOn = page => page.addInitScript(() => {
    localStorage.setItem('myb_satin_calendar', '1');
    localStorage.setItem('myb_links_selector_welcome_seen', '1');
    localStorage.setItem('myb_links_welcome_seen', '1');
    localStorage.setItem('myb_notif_prompt_done', '1');
});

/** Everything measured on the screen as it stands. @param {import('@playwright/test').Page} page */
const measure = page => page.evaluate(({ CORNERS, CIRCLES, TYPE, FIGURE, WEIGHTS }) => {
    const vw = innerWidth, vh = innerHeight;
    const name = el => (el.id ? '#' + el.id : el.tagName.toLowerCase() + (typeof el.className === 'string' && el.className ? '.' + el.className.trim().split(/\s+/)[0] : ''));
    const label = el => (el.getAttribute('aria-label') || el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 30);
    const shown = el => { const r = el.getBoundingClientRect(); if (!r.width || !r.height || r.bottom < 0 || r.top > vh || r.right < 0 || r.left > vw) return null;
        const cs = getComputedStyle(el); return cs.visibility === 'hidden' || cs.display === 'none' || +cs.opacity === 0 ? null : r; };
    // Reach — satin-checks.mjs's walk.
    const small = [];
    for (const el of document.querySelectorAll('button, a[href], select:not(.fieldpick-native), input:not([type="hidden"]), [role="button"], [tabindex="0"]')) {
        const r = shown(el); if (!r) continue;
        const cx = Math.min(vw - 1, Math.max(0, r.left + r.width / 2)), cy = Math.min(vh - 1, Math.max(0, r.top + r.height / 2));
        const hits = (x, y) => { const e = document.elementFromPoint(x, y); return !!e && (e === el || el.contains(e)); };
        if (!hits(cx, cy)) continue;
        const reach = (dx, dy) => { let n = 0; while (n < 60) { const x = cx + dx * (n + 1), y = cy + dy * (n + 1);
            if (x < 0 || y < 0 || x >= vw || y >= vh || !hits(x, y)) break; n++; } return n; };
        const h = reach(0, -1) + reach(0, 1) + 1, w = reach(-1, 0) + reach(1, 0) + 1;
        if (h < 44 || w < 44) small.push(`${Math.round(w)}×${Math.round(h)} ${name(el)} "${label(el)}"`);
    }
    // Style — values off the guide's lists.
    const off = { corners: {}, circles: {}, type: {}, weight: {} };
    const note = (m, k, el) => { (m[k] ||= new Set()).add(name(el)); };
    for (const el of document.querySelectorAll('body *')) {
        const r = shown(el); if (!r) continue;
        const cs = getComputedStyle(el);
        const painted = cs.backgroundColor !== 'rgba(0, 0, 0, 0)' || cs.backgroundImage !== 'none' || cs.boxShadow !== 'none' || parseFloat(cs.borderTopWidth) > 0;
        const rad = parseFloat(cs.borderTopLeftRadius);
        if (painted && rad > 0) {
            if (rad >= Math.min(r.width, r.height) / 2 - 0.5) {
                const d = Math.round(r.width);
                if (Math.abs(r.width - r.height) < 1 && d > 12 && !CIRCLES.includes(d)) note(off.circles, d + 'px', el);
            } else if (!CORNERS.includes(Math.round(rad))) note(off.corners, Math.round(rad) + 'px', el);
        }
        if ([...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim())) {
            const fs = Math.round(parseFloat(cs.fontSize) * 10) / 10;
            if (!TYPE.includes(fs) && !(fs >= FIGURE[0] && fs <= FIGURE[1])) note(off.type, fs + 'px', el);
            if (!WEIGHTS.includes(cs.fontWeight)) note(off.weight, cs.fontWeight, el);
        }
    }
    const flat = m => Object.entries(m).map(([k, v]) => `${k}: ${[...v].slice(0, 5).join(' ')}${v.size > 5 ? ` +${v.size - 5}` : ''}`);
    // The masthead and the titles, for comparing one page with the next.
    const head = document.querySelector('.sp-mast, .app-header, header');
    const hr = head?.getBoundingClientRect();
    const titles = [...document.querySelectorAll('h1, h2, .month-year, .lightbox-app-name, .tips-lb-title, .nav-cs-title, .dialog-title')]
        .filter(e => shown(e)).slice(0, 6).map(e => `${label(e).slice(0, 22)} ${getComputedStyle(e).fontSize}/${getComputedStyle(e).fontWeight}`);
    // The emoji tiles: a square on the 10px corner holding a glyph and nothing else — size and glyph size, so one
    // page's tile can be held against the next (the guide lists the corner, not yet the sizes).
    const tiles = new Set();
    for (const el of document.querySelectorAll('body *')) {
        const r = shown(el); if (!r || Math.abs(r.width - r.height) > 1 || r.width < 24 || r.width > 64) continue;
        const cs = getComputedStyle(el);
        if (Math.round(parseFloat(cs.borderTopLeftRadius)) !== 10) continue;
        const t = (el.textContent || '').trim();
        if (!t || /[A-Za-z0-9]/.test(t)) continue;
        const g = el.querySelector('*') && [...el.querySelectorAll('*')].find(c => (c.textContent || '').trim() === t) || el;
        tiles.add(`${Math.round(r.width)}px/${getComputedStyle(g).fontSize} ${name(el)}`);
    }
    // Today's date disc, wherever a page draws one.
    const discs = [...document.querySelectorAll('.sp-today-num, .today .day-number, .calendar-day.today .day-number')]
        .filter(e => shown(e)).map(e => { const r = e.getBoundingClientRect(); return `${Math.round(r.width)}×${Math.round(r.height)} ${getComputedStyle(e).fontSize} ${name(e)}`; });
    // The masthead's parts: the menu circle, the app tile, the name, the page badge.
    const parts = head ? [...head.querySelectorAll('button, a, img, .badge-glyph, [class*="title"], [class*="brand"]')].filter(e => shown(e))
        .slice(0, 6).map(e => { const r = e.getBoundingClientRect(); return `${name(e)} ${Math.round(r.width)}×${Math.round(r.height)}@${Math.round(r.top)}`; }) : [];
    return { small, corners: flat(off.corners), circles: flat(off.circles), type: flat(off.type), weight: flat(off.weight),
        masthead: hr ? `${Math.round(hr.height)}px ${name(head)}` : 'none', titles, tiles: [...tiles], discs, parts };
}, { CORNERS, CIRCLES, TYPE, FIGURE, WEIGHTS });

/** What 1.3x text breaks. @param {import('@playwright/test').Page} page */
const textBreaks = page => page.evaluate(() => {
    const out = [];
    const se = document.scrollingElement;
    if (se && se.scrollWidth > innerWidth + 1) out.push(`the page scrolls sideways by ${se.scrollWidth - innerWidth}px`);
    for (const el of document.querySelectorAll('body *')) {
        const cs = getComputedStyle(el); if (cs.display === 'none' || cs.visibility === 'hidden') continue;
        const r = el.getBoundingClientRect(); if (!r.width || r.bottom < 0 || r.top > innerHeight) continue;
        if (cs.textOverflow === 'ellipsis' && el.scrollWidth > el.clientWidth + 1) out.push(`cut by "…": ${(el.textContent || '').trim().slice(0, 30)}`);
        // Past the screen's edge, and not inside something that scrolls sideways on purpose.
        if (r.right > innerWidth + 1 && [...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim())) {
            let p = el.parentElement, scrolls = false;
            while (p) { const o = getComputedStyle(p).overflowX; if (o === 'auto' || o === 'scroll' || o === 'hidden') { scrolls = true; break; } p = p.parentElement; }
            if (!scrolls) out.push(`past the edge by ${Math.round(r.right - innerWidth)}px: ${(el.textContent || '').trim().slice(0, 30)}`);
        }
    }
    return [...new Set(out)].slice(0, 12);
});

/** @type {Array<[string, (page: import('@playwright/test').Page) => Promise<void>]>} */
const SURFACES = [
    ['calendar-month', async page => { await seedCalendarMember(page, ADMIN); await suppressCalendarNotices(page); await switchOn(page);
        await page.goto('/'); await page.locator('.calendar-day .sf-body').first().waitFor({ state: 'attached' }); }],
    ['calendar-day-sheet', async page => { await seedCalendarMember(page, ADMIN); await suppressCalendarNotices(page); await switchOn(page);
        await page.goto('/'); await page.locator('.calendar-day.today').click(); }],
    ['calendar-team', async page => { await seedCalendarMember(page, ADMIN); await suppressCalendarNotices(page); await switchOn(page);
        await page.goto('/'); await page.locator('#teamViewBtn').click(); await page.waitForSelector('.team-table'); }],
    ['calendar-leave', async page => { await seedCalendarMember(page, ADMIN); await suppressCalendarNotices(page); await switchOn(page);
        await page.goto('/'); await page.locator('#alBtn').click(); }],
    ['calendar-about', async page => { await seedCalendarMember(page, ADMIN); await suppressCalendarNotices(page); await switchOn(page);
        await page.goto('/'); await page.locator('.title-icon').first().click(); }],
    ['menu', async page => { await seedCalendarMember(page, ADMIN); await suppressCalendarNotices(page); await switchOn(page);
        await page.goto('/'); await page.locator('#navMenuBtn').click(); }],
    ['menu-app-notices', async page => { await seedCalendarMember(page, ADMIN); await suppressCalendarNotices(page); await switchOn(page);
        await page.goto('/'); await page.locator('#navMenuBtn').click(); await page.locator('.nav-panel-link--notices').click(); }],
    ['admin', async page => { await seedSession(page, ADMIN); await switchOn(page); await page.goto('/admin.html'); await page.locator('#thisWeekBtn').waitFor(); }],
    ['admin-tips', async page => { await seedSession(page, ADMIN); await switchOn(page); await page.goto('/admin.html');
        await page.locator('.btn-card-tips').first().click(); }],
    ['admin-signin', async page => { await switchOn(page); await page.goto('/admin.html'); await page.locator('#loginCard').waitFor(); }],
    ['settings', async page => { await seedMemberSession(page, 'G. Miller'); await switchOn(page); await page.goto('/settings.html'); }],
    ['selector-month', async page => { await page.clock.setFixedTime(new Date('2026-11-27T09:00:00Z')); await seedSession(page, ADMIN); await switchOn(page);
        await page.goto('/links-selector.html?proposal=LC-26-T10&line=7'); await page.locator('.month-year').waitFor(); }],
    ['selector-compare', async page => { await page.clock.setFixedTime(new Date('2026-11-27T09:00:00Z')); await seedSession(page, ADMIN); await switchOn(page);
        await page.goto('/links-selector.html?proposal=LC-26-T10&line=7'); await page.locator('#selectorViewCompare').click(); }],
    ['newlink', async page => { await seedMemberSession(page, 'G. Miller'); await switchOn(page); await page.goto('/newlink.html');
        await page.locator('.nl-name-title').first().waitFor(); }],
    ['trains', async page => { await page.clock.setFixedTime(new Date(2026, 11, 8, 9, 0)); await seedMemberSession(page, 'G. Miller'); await switchOn(page);
        await page.goto('/trains.html'); await page.locator('#trChanges *').first().waitFor({ state: 'attached' }); }],
    ['trains-lookup', async page => { await page.clock.setFixedTime(new Date(2026, 11, 8, 9, 0)); await seedMemberSession(page, 'G. Miller'); await switchOn(page);
        await page.goto('/trains.html'); await page.locator('#trLookupInput').fill('Aylesbury 17:15'); await page.locator('.tr-jr-first').waitFor(); }],
    ['guide', async page => { await switchOn(page); await page.goto('/railcard-guide.html?from=admin.html'); }],
    // Operations (9 Dec 2026): the page as it opens, every section open, and the roster's review.
    ['ops', async page => { await seedSession(page, ADMIN); await switchOn(page); await page.goto('/operations.html'); await page.locator('.sp-page-head').waitFor(); }],
    ['ops-open', async page => { await seedSession(page, ADMIN); await switchOn(page); await page.goto('/operations.html'); await page.locator('.sp-page-head').waitFor();
        await page.evaluate(() => { for (const c of document.querySelectorAll('.card')) { const b = c.querySelector('.card-collapsible-body'); if (b && !b.classList.contains('open')) /** @type {HTMLElement|null} */ (c.querySelector('.card-header-toggle'))?.click(); } });
        await page.waitForTimeout(1200); await page.locator('#accountStatusCard').scrollIntoViewIfNeeded(); }],
    ['ops-review', async page => { await seedSession(page, ADMIN); await switchOn(page); await openRosterReview(page); await page.locator('.roster-change-conflict').first().scrollIntoViewIfNeeded(); }],
    ['ops-signin', async page => { await switchOn(page); await page.goto('/operations.html'); await page.locator('#loginCard').waitFor(); }],
];

for (const width of [375, 320]) for (const [surface, open] of SURFACES) test(`audit ${surface} ${width}`, async ({ page }) => {
    test.setTimeout(60_000);
    await page.setViewportSize({ width, height: 812 });
    await open(page);
    await page.waitForTimeout(900);
    const tag = `${surface}-${width}`;
    await page.screenshot({ path: `${OUT}${tag}.png` });
    const m = await measure(page);
    const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
    const a11y = axe.violations.map(v => `${v.id} (${v.nodes.length}): ${v.nodes.slice(0, 2).map(n => n.target.join(' ')).join(' · ')}`);
    await scaleText(page, 1.3);
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${OUT}${tag}-text13.png` });
    const breaks = await textBreaks(page);
    const report = { surface, width, ...m, a11y, breaks };
    writeFileSync(`${OUT}${tag}.json`, JSON.stringify(report, null, 1));
    const lines = [`AUDIT ${tag} · masthead ${m.masthead} · titles ${m.titles.join(' | ')}`,
        `  tiles: ${m.tiles.join(' · ') || '—'}`, `  today disc: ${m.discs.join(' · ') || '—'}`, `  masthead parts: ${m.parts.join(' · ')}`];
    for (const [k, v] of Object.entries({ 'under 44px': m.small, 'off-list corners': m.corners, 'off-list circles': m.circles,
        'off-list type': m.type, 'off-list weight': m.weight, axe: a11y, 'at 1.3x': breaks })) if (v.length) lines.push(`  ${k}:\n    ${v.join('\n    ')}`);
    console.log(lines.join('\n'));
});

// @ts-check
/**
 * iphone-audit.spec.js — EVERY PAGE ON THREE IPHONES, AND THE BUSIEST ON ITS SIDE (owner, 10 Dec 2026: "Audit and
 * improve … the appearance and behaviour of the entire app on iPhone").
 *
 * Runs in every project. Its point is the `mobile-safari` lane (playwright.webkit.mjs), which runs Safari's engine on
 * branch CI: there every page below is drawn by WebKit at an iPhone SE's, an iPhone 15's and an iPhone 15 Pro Max's
 * width, and the Calendar, Pay and Admin also in landscape. On Chromium it runs the same rules, which is how it is
 * developed. Neither is an iPhone: no Safari toolbar, no home indicator inset (`env(safe-area-inset-*)` is 0), no
 * on-screen keyboard, no home-screen app — those need a device, and the audit's report says so.
 *
 * Each page is read signed in as the person it is for (a member, or the admin), in Satin — every page's only design since
 * the Calendar's move to Satin only (docs/SATIN_ONLY_PLAN.md 2.11), which took the last "today's design" run with it — and
 * the controls behind it are opened: the drawer on every page, and the page's own sheet or picker where it has one.
 * On each, what an iPhone shows badly and a test can see:
 *   · the page pushed sideways (a horizontal scroll a thumb finds by accident);
 *   · words cut off by their own box (clipped sideways with no ellipsis to say so, or clipped below);
 *   · a control too small to hit — under 24px both ways, the WCAG 2.2 minimum, unless it is a link inside a sentence;
 *   · a field whose text is under 16px, which makes Safari zoom the page on focus and leave it zoomed;
 *   · an opened sheet that runs off the screen, or whose close is out of reach.
 * Every finding names the page, the size, the design and the element, so a failure reads as the defect.
 */
import { test, expect, withInventedMember } from './fixtures.js';
import { seedMemberSession, seedSession, waitForPageAtRest } from './helpers.js';
import { SELECTOR_WELCOME_SEEN } from '../storage-keys.js';
import { memberSlug } from '../paycalc-migrations.js';

const STAFF = 'Q. Hetherington-Example';   // an INVENTED member with a long name, on the main link (served per test)
const ADMIN = 'G. Miller';

/** The phones: the smallest still sold, the common size, the largest. Landscape for the three busiest pages. */
const IPHONES = /** @type {const} */ ([
    { name: 'iPhone SE', width: 375, height: 667 },
    { name: 'iPhone 15', width: 393, height: 852 },
    { name: 'iPhone 15 Pro Max', width: 430, height: 932 },
]);
const LANDSCAPE = { name: 'iPhone 15 landscape', width: 852, height: 393 };

/**
 * Every page staff and admins reach, who it is for, what says it has drawn, and the controls behind it.
 * @type {Array<{ page: string, url: string, who: string, drawn: string, opens: Array<{ name: string, open: (p: import('@playwright/test').Page) => Promise<void>, sheet: string, close: string }>, landscape?: boolean }>}
 */
const PAGES = [
    { page: 'Calendar', url: '/', who: STAFF, drawn: '.calendar-day[data-detail-shift-value]', landscape: true, opens: [
        { name: 'a day', open: p => p.locator('.calendar-day:not(.other-month)[data-detail-shift-value]').nth(9).click(), sheet: '#dayDetailContent', close: '#dayDetailContent .lb-close' },
        { name: 'the month picker', open: p => p.locator('.month-year').click(), sheet: '#monthJumpCard', close: '#monthJumpCancel' },
    ] },
    { page: 'Team View', url: '/', who: STAFF, drawn: 'tr.tv-my-row', landscape: true, opens: [] },
    { page: 'Pay', url: '/paycalc.html', who: STAFF, drawn: '#netDisplay', landscape: true, opens: [
        { name: 'the pay period list', open: p => p.locator('#periodSelectTrigger').click(), sheet: '.picker-sheet', close: '.picker-sheet .lb-close' },
    ] },
    { page: 'Settings', url: '/settings.html', who: STAFF, drawn: 'main', opens: [] },
    { page: 'New CEA Link', url: '/newlink.html', who: STAFF, drawn: '#nlStatus .nl-counts', opens: [] },
    { page: 'Links Selector', url: '/links-selector.html', who: STAFF, drawn: '.month-year', opens: [] },
    { page: 'Admin', url: '/admin.html', who: ADMIN, drawn: '.day-row', landscape: true, opens: [
        { name: 'the week date picker', open: p => p.locator('#weekNavLabel').click(), sheet: '.dp-content', close: '.dp-close' },
    ] },
    { page: 'Operations', url: '/operations.html', who: ADMIN, drawn: 'main', opens: [] },
    { page: 'Staff guide', url: '/staff-guide.html', who: STAFF, drawn: 'main', opens: [] },
    { page: 'Pay guide', url: '/paycalc-guide.html', who: STAFF, drawn: 'main', opens: [] },
    { page: 'Railcard guide', url: '/railcard-guide.html', who: STAFF, drawn: 'main', opens: [] },
    { page: 'Rangers guide', url: '/rangers-guide.html', who: STAFF, drawn: 'main', opens: [] },
    { page: 'FIP guide', url: '/fip-guide.html', who: STAFF, drawn: 'main', opens: [] },
];

/** Read what an iPhone shows badly on the page as it stands (header). Runs in the page. */
/** @param {string|null} scope an opened sheet to read alone, or null for the whole page */
function readFindings(scope) {
    const W = innerWidth, out = /** @type {string[]} */ ([]);
    const root = (scope && document.querySelector(scope)) || document.body;
    const name = (/** @type {Element} */ e) => {
        const id = e.id ? `#${e.id}` : '';
        const cls = typeof e.className === 'string' && e.className.trim() ? '.' + e.className.trim().split(/\s+/).slice(0, 2).join('.') : '';
        const words = (e.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 30);
        return `${e.tagName.toLowerCase()}${id}${cls}${words ? ` "${words}"` : ''}`;
    };
    const shown = (/** @type {Element} */ e) => {
        const r = e.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) return false;
        const cs = getComputedStyle(e);
        // Words kept for a screen reader only (a 1px box clipped to nothing) are not shown, however long they are.
        if (r.width <= 1 && r.height <= 1) return false;
        return cs.visibility !== 'hidden' && cs.display !== 'none' && Number(cs.opacity) > 0.05 && !e.closest('[hidden], [aria-hidden="true"], .visually-hidden, .lb-overlay:not(.open):not(.active)');
    };
    const scroller = (/** @type {Element} */ e) => {
        for (let a = e.parentElement; a && a !== document.body; a = a.parentElement) {
            const o = getComputedStyle(a).overflowX;
            if ((o === 'auto' || o === 'scroll') && a.scrollWidth > a.clientWidth + 1) return true;
        }
        return false;
    };
    const sideways = document.documentElement.scrollWidth - document.documentElement.clientWidth;
    if (sideways > 1) {
        const wide = [...document.body.querySelectorAll('*')].filter(e => shown(e) && e.getBoundingClientRect().right > W + 1 && !scroller(e));
        out.push(`the page scrolls sideways by ${sideways}px — widest: ${wide.slice(0, 3).map(name).join('; ')}`);
    }
    for (const e of root.querySelectorAll('*')) {
        if (!shown(e) || !e.childNodes.length || ![...e.childNodes].some(n => n.nodeType === 3 && (n.textContent ?? '').trim())) continue;
        const cs = getComputedStyle(e);
        const clips = /hidden|clip/.test(cs.overflowX) || /hidden|clip/.test(cs.overflow);
        if (clips && cs.textOverflow !== 'ellipsis' && e.scrollWidth > e.clientWidth + 1 && !scroller(e)) out.push(`words cut off: ${name(e)} (${e.scrollWidth} in ${e.clientWidth}px)`);
        // …AND CUT OFF BELOW (test audit, gaps closed 22 Dec 2026). The rule above reads only sideways, and an ellipsis excuses
        // it: a one-line face held to a height shorter than its words (the picker's `.fieldpick-face` at 8px) showed the top
        // half of a name on every phone and passed. A box that clips downwards must hold its own words; a line clamp says
        // so with its own ellipsis and is left alone.
        const clamped = cs.webkitLineClamp && cs.webkitLineClamp !== 'none';
        if (/hidden|clip/.test(cs.overflowY) && !clamped && e.clientHeight > 0 && e.scrollHeight > e.clientHeight + 1) out.push(`words cut off below: ${name(e)} (${e.scrollHeight} in ${e.clientHeight}px high)`);
    }
    for (const e of root.querySelectorAll('button, a[href], input:not([type=hidden]), select, textarea, [role=button], [role=tab], [role=link]')) {
        if (!shown(e) || /** @type {HTMLButtonElement} */ (e).disabled) continue;
        // WHAT A FINGER ACTUALLY HITS. A box's label takes its tap (a <label> around it, or one `for` it); a card's ▾ is
        // the keyboard's control, and a tap anywhere on its header opens the card (card-collapse.js). Each is measured
        // by the larger thing the finger lands on.
        const label = e.matches('input[type=checkbox], input[type=radio]') ? /** @type {HTMLInputElement} */ (e).labels?.[0] : null;
        const header = e.matches('.collapse-chevron') ? e.closest('.card-header-toggle') : null;
        const r = (header ?? label ?? e).getBoundingClientRect();
        // A link inside a sentence is exempt (WCAG 2.5.8 "inline"); so is a control off the screen to the side.
        const inline = e.tagName === 'A' && getComputedStyle(e).display === 'inline' && e.parentElement && /\S/.test((e.parentElement.textContent ?? '').replace(e.textContent ?? '', ''));
        if (inline || r.right < 0 || r.left > W) continue;
        if (r.width < 24 && r.height < 24) out.push(`too small to hit: ${name(e)} (${Math.round(r.width)}×${Math.round(r.height)}px)`);
        if (e.matches('input:not([type=checkbox]):not([type=radio]):not([type=range]), select, textarea') && parseFloat(getComputedStyle(e).fontSize) < 16) {
            out.push(`Safari zooms on: ${name(e)} (${getComputedStyle(e).fontSize} text)`);
        }
    }
    return out;
}

/** An opened sheet: on the screen, and its close within reach. Runs in the page. @param {[string, string]} sel */
function readSheet([sheet, close]) {
    const s = document.querySelector(sheet), c = document.querySelector(close);
    if (!s) return ['the sheet did not open'];
    const r = s.getBoundingClientRect(), out = [];
    if (r.left < -1 || r.right > innerWidth + 1) out.push(`the sheet runs off the side (${Math.round(r.left)} → ${Math.round(r.right)} of ${innerWidth}px)`);
    if (r.top < -1) out.push(`the sheet's top is above the screen (${Math.round(r.top)}px)`);
    if (!c) out.push('it has no close');
    else {
        const b = c.getBoundingClientRect();
        if (b.bottom > innerHeight + 1 || b.top < -1 || b.width < 24 || b.height < 24) out.push(`its close is out of reach or too small (${Math.round(b.width)}×${Math.round(b.height)} at ${Math.round(b.top)}px)`);
    }
    return out;
}

/** Wait until `sel` has the same box on three frames running (a slide or a rise has ended), at most 3s.
 *  @param {import('@playwright/test').Page} page @param {string} sel */
async function settled(page, sel) {
    await page.waitForFunction((s) => {
        const e = document.querySelector(s);
        if (!e) return false;
        const r = e.getBoundingClientRect(), k = `${Math.round(r.left)},${Math.round(r.top)},${Math.round(r.width)},${Math.round(r.height)}`;
        const w = /** @type {any} */ (window);
        w.__settle = w.__settle?.k === k ? { k, n: w.__settle.n + 1 } : { k, n: 0 };
        return w.__settle.n >= 3;
    }, sel, { polling: 'raf', timeout: 3000 }).catch(() => {});
    await page.evaluate(() => { /** @type {any} */ (window).__settle = undefined; });
}

{
    const design = 'Satin';
    for (const p of PAGES) {
        const sizes = [...IPHONES, ...(p.landscape ? [LANDSCAPE] : [])];
        test(`iPhone audit: ${p.page} in ${design} — no sideways scroll, no cut-off words, nothing too small, no zooming field, every sheet on screen`, async ({ page }, info) => {
            test.setTimeout(120_000);
            await withInventedMember(page, { name: STAFF, currentWeek: 8 });
            if (p.who === ADMIN) await seedSession(page, ADMIN); else await seedMemberSession(page, p.who);
            await page.addInitScript((keys) => { try { for (const f of keys) localStorage.setItem(f, '1'); } catch { /* */ } }, ['myb_pc_ns_migrated', `myb_pc_${memberSlug(STAFF)}_setup`, SELECTOR_WELCOME_SEEN]);
            /** @type {string[]} */ const findings = [];
            for (const size of sizes) {
                await page.setViewportSize({ width: size.width, height: size.height });
                await page.goto(p.url);
                if (p.page === 'Team View') {   // the Calendar remembers Team View, so only the first size has to open it
                    await page.locator('.calendar-day[data-detail-shift-value], tr.tv-my-row').first().waitFor({ state: 'attached' });
                    if (!(await page.locator('tr.tv-my-row').count())) await page.locator('#teamViewBtn').click();
                }
                await page.locator(p.drawn).first().waitFor({ state: 'visible', timeout: 20_000 });
                await expect(page.locator('body'), 'premise: the page wears Satin').toHaveClass(/satin/);
                // Fonts in, two frames for the page's own placing, and nothing still moving: awaited, where a 400ms sleep
                // guessed it (test audit, 22 Dec 2026) — on a loaded runner a guess reads a page half way through a slide.
                await page.evaluate(() => document.fonts.ready.then(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))));
                await waitForPageAtRest(page);
                for (const f of await page.evaluate(readFindings, null)) findings.push(`${size.name}: ${f}`);
                const drawer = { name: 'the drawer', open: async (/** @type {import('@playwright/test').Page} */ pg) => { await pg.locator('#navMenuBtn').click(); }, sheet: '#navPanel', close: '#navPanelClose' };
                for (const o of [drawer, ...p.opens]) {
                    // A guide has no drawer. Every other page's burger must be THERE at a phone's size: skipped whenever it
                    // was not visible, a page that lost its burger passed with its drawer unread (test audit, 22 Dec 2026).
                    if (o === drawer) {
                        if (/-guide\.html$/.test(p.url)) continue;
                        await expect(page.locator('#navMenuBtn'), `premise: ${p.page} at ${size.name} has its burger`).toBeVisible();
                    }
                    await o.open(page);
                    // Until the sheet has stopped moving, not a fixed time: on CI's WebKit the slide outlasted 450ms, and the
                    // drawer read as off the screen's side and each sheet's close as below it (10 Dec 2026).
                    await settled(page, o.sheet);
                    for (const f of await page.evaluate(readSheet, /** @type {[string, string]} */ ([o.sheet, o.close]))) findings.push(`${size.name}, ${o.name}: ${f}`);
                    // Only the opened sheet: the page behind it was read above, and is under the sheet's dimmer now.
                    for (const f of await page.evaluate(readFindings, o.sheet)) findings.push(`${size.name}, ${o.name} open: ${f}`);
                    await page.keyboard.press('Escape');
                    // Closed and still before the next one opens: the sheet's box at rest, then the page (not a 350ms sleep).
                    await settled(page, o.sheet);
                    await waitForPageAtRest(page);
                }
            }
            await info.attach(`${p.page} — ${design}`, { body: findings.join('\n') || 'nothing found', contentType: 'text/plain' });
            expect(findings, `${p.page} in ${design} on an iPhone`).toEqual([]);
        });
    }
}

// WHAT A THUMB CAN ACTUALLY HIT, asked of the screen and not of a box's size (test audit, 22 Dec 2026). The rule above
// reads the label's rectangle, and passes a target that is under 24px one way only: Admin's day tick was a 23px band
// in a 52px row, and a phone number in the FIP guide 16px of words. Each is hit-tested: every point down a line through
// the target is asked what a tap there would reach.
test('admin: a day\'s tick answers a thumb down the whole of its line, and across to the base roster', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await seedSession(page, ADMIN);
    await page.goto('/admin.html');
    await expect(page.locator('.day-row')).toHaveCount(7);
    await waitForPageAtRest(page);
    const rows = await page.evaluate(() => [...document.querySelectorAll('.day-row')].map(row => {
        const box = /** @type {HTMLInputElement} */ (row.querySelector('.day-cb'));
        const label = /** @type {HTMLLabelElement} */ (row.querySelector('.col-day'));
        row.scrollIntoView({ block: 'center' });
        const rr = row.getBoundingClientRect(), lr = label.getBoundingClientRect(), br = box.getBoundingClientRect();
        const ticks = (/** @type {number} */ x, /** @type {number} */ y) => { const el = document.elementFromPoint(x, y);
            return !!el && (el === box || /** @type {HTMLLabelElement | null} */ (el.closest('label'))?.control === box); };
        let tall = 0, wide = 0;
        for (let y = Math.floor(rr.top); y < rr.bottom; y++) if (ticks(lr.left + 20, y)) tall++;
        for (let x = Math.floor(rr.left); x < rr.right; x++) if (ticks(x, lr.top + lr.height / 2)) wide++;
        return { tall, wide, row: Math.round(rr.height), boxIsItsOwn: document.elementFromPoint(br.left + br.width / 2, br.top + br.height / 2) === box,
            base: !ticks(/** @type {HTMLElement} */ (row.querySelector('.col-base')).getBoundingClientRect().left + 4, lr.top + lr.height / 2) };
    }));
    for (const r of rows) {
        expect(r.tall, `the tick's band is a thumb tall (${JSON.stringify(r)})`).toBeGreaterThanOrEqual(44);
        expect(r.wide, 'and runs from the row\'s edge to the day\'s words').toBeGreaterThanOrEqual(150);
        expect(r.boxIsItsOwn, 'a tap on the box is the box\'s').toBe(true);
        expect(r.base, 'the base roster\'s badge is not the tick\'s').toBe(true);
    }
});

test('fip guide: a phone number in a line of words has a thumb\'s reach above and below', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto('/fip-guide.html');
    await page.evaluate(() => document.querySelectorAll('details').forEach(d => { d.open = true; }));
    const numbers = await page.evaluate(() => [...document.querySelectorAll('a[href^="tel:"]:not([class])')].map(a => {
        a.scrollIntoView({ block: 'center' });
        const r = a.getBoundingClientRect(); let tall = 0;
        for (let y = Math.floor(r.top) - 30; y < r.bottom + 30; y++) if (document.elementFromPoint(r.left + r.width / 2, y) === a) tall++;
        return { number: a.textContent, tall, words: Math.round(r.height) };
    }));
    expect(numbers.length, 'the guide has numbers to dial').toBeGreaterThanOrEqual(5);
    for (const n of numbers) expect(n.tall, `${n.number} can be hit (${JSON.stringify(n)})`).toBeGreaterThanOrEqual(40);
});

// @ts-check
/**
 * accessibility.spec.js — what the accessibility audit of 22 Dec 2026 found that axe cannot see, held.
 *
 * axe.spec.js is the gate for what a machine can judge from the markup. These are the rest: an edge too faint to find a
 * text box by, a heading that does not say which group it is under, a box at fault that does not say so when a reader
 * comes back to it, a focused control behind a pinned bar, a landmark inside a landmark. The armed delete's own rules
 * (no time limit, and heard) are two-tap.test.mjs's and paycalc-entries.spec.js's.
 */
import { test, expect } from './fixtures.js';
import { atRest, seedCalendarMember, seedMemberSession, seedSession, suppressCalendarNotices } from './helpers.js';
import { ROTATING_LINES } from '../link-designer-design.js';
import { openReturning } from './paycalc-helpers.js';

/** Every text box on screen whose edge is under 3:1 against the ground it stands on (WCAG 1.4.11), and how many were read.
 *  @param {import('@playwright/test').Page} page @returns {Promise<{ read: number, faint: string[] }>} */
const faintBoxes = page => page.evaluate(() => {
    const cx = /** @type {CanvasRenderingContext2D} */ (Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true }));
    const rgba = (/** @type {string} */ c) => { cx.clearRect(0, 0, 1, 1); cx.fillStyle = c; cx.fillRect(0, 0, 1, 1); const d = cx.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255]; };
    const over = (/** @type {number[]} */ t, /** @type {number[]} */ b) => [0, 1, 2].map(i => t[i] * t[3] + b[i] * (1 - t[3]));
    const lum = (/** @type {number[]} */ c) => c.map(v => v / 255).map(v => v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4).reduce((s, v, i) => s + v * [.2126, .7152, .0722][i], 0);
    const ratio = (/** @type {number[]} */ a, /** @type {number[]} */ b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + .05) / (y + .05); };
    const ground = (/** @type {Element|null} */ e) => { const st = []; for (let n = e; n; n = n.parentElement) { const c = rgba(getComputedStyle(n).backgroundColor); if (c[3] > 0) st.push(c); if (c[3] === 1) break; } let b = [255, 255, 255]; for (const c of st.reverse()) b = over(c, b); return b; };
    const faint = []; let read = 0;
    for (const e of document.querySelectorAll('input:not([type="checkbox"], [type="radio"], [type="file"], [type="hidden"], [readonly]), textarea')) {
        const r = e.getBoundingClientRect();
        if (r.width < 8 || !e.checkVisibility({ visibilityProperty: true, opacityProperty: true }) || e.matches(':disabled, .visually-hidden')) continue;
        // The box is the input, or the row it is set in with no edge of its own (Settings' work email).
        let box = e; while (parseFloat(getComputedStyle(box).borderTopWidth) === 0 && getComputedStyle(box).boxShadow === 'none' && box.parentElement && box.parentElement.getBoundingClientRect().height < r.height + 12) box = box.parentElement;
        const cs = getComputedStyle(box), g = ground(box.parentElement);
        const edge = parseFloat(cs.borderTopWidth) > 0 ? cs.borderTopColor : (cs.boxShadow.match(/(?:oklch|oklab|rgba?|color)\([^)]*\)/) ?? [''])[0];
        const q = edge ? ratio(over(rgba(edge), g), g) : 0; read++;
        if (q < 3) faint.push(`${e.id || e.className} ${q.toFixed(2)}:1`);
    }
    return { read, faint };
});

/** The Link Designer with one saved design on screen. @param {import('@playwright/test').Page} page */
async function openDesign(page) {
    await seedSession(page);
    await page.addInitScript(lines => {
        localStorage.setItem('myb_links_welcome_seen', '1');
        const patterns = Object.fromEntries(Array.from({ length: lines }, (_, i) => [String(i + 1), { sun: 'RD', mon: '06:20-14:20', tue: '06:20-14:20', wed: 'RD', thu: 'RD', fri: 'RD', sat: 'RD' }]));
        const w = /** @type {any} */ (window); w.__E2E = w.__E2E || {};
        w.__E2E.docs = [{ id: 'd1', name: 'Design A', patterns, updatedAt: 1_750_000_000_000, updatedBy: 'S. Siexample' }];
    }, ROTATING_LINES);
    await page.goto('/link-designer.html');
    await expect(page.locator('.shift-cell-btn').first()).toBeVisible();
}

/** @type {Array<[string, number, (page: import('@playwright/test').Page) => Promise<unknown>]>} name, at least this many boxes, opener */
const FORMS = [
    ['Pay, its calendar figures included', 8, async page => { await openReturning(page); }],
    ['Settings', 4, async page => { await seedMemberSession(page); await page.goto('/settings.html'); await expect(page.locator('#pwCurrent')).toBeAttached(); }],
    ['Sign in', 1, async page => { await page.goto('/settings.html'); await expect(page.locator('#loginPassword')).toBeVisible(); }],
    ['Link Designer', 4, openDesign],
    ['the FIP guide', 1, async page => { await page.goto('/fip-guide.html'); await expect(page.locator('#countrySearch')).toBeVisible(); }],
];
for (const [name, least, open] of FORMS) test(`a text box can be FOUND: its edge is 3:1 or more — ${name}`, async ({ page }) => {
    await open(page);
    await page.evaluate(() => { for (const t of document.querySelectorAll('.card-header-toggle')) if (t.querySelector('[aria-expanded="false"]')) /** @type {HTMLElement} */ (t).click(); });
    await atRest(page);
    const { read, faint } = await faintBoxes(page);
    expect(read, 'premise: boxes were read').toBeGreaterThanOrEqual(least);
    expect(faint).toEqual([]);
});

for (const [url, groups] of /** @type {Array<[string, Record<string, string>]>} */ ([
    ['/settings.html', { 'Work Email': 'Your account', Password: 'Your account', Notifications: 'This device' }],
    ['/operations.html', { 'Daily Huddle': 'Publish', 'Weekly Roster': 'Roster & accounts', Usage: 'Monitoring' }],
])) test(`${url}: a section's heading sits UNDER its group's, so a list of headings reads as the page looks`, async ({ page }) => {
    await seedSession(page); await page.goto(url);
    await expect(page.locator('h2.group-label').first()).toBeVisible();
    const under = await page.evaluate(() => { /** @type {Record<string, string>} */ const out = {}; let group = '';
        for (const h of document.querySelectorAll('main h2, main h3')) { const level = Number(h.getAttribute('aria-level') ?? h.tagName[1]); const words = (h.textContent ?? '').replace(/[^\p{L}& ]/gu, '').trim(); if (level === 2) group = words; else out[words] = group; }
        return out; });
    expect(under).toMatchObject(groups);
});

test('a refused password: the box at fault says so when a reader comes back to it, and stops once it is right', async ({ page }) => {
    await seedMemberSession(page); await page.goto('/settings.html');
    const [cur, next, conf] = ['#pwCurrent', '#pwNew', '#pwConfirm'].map(s => page.locator(s));
    await expect(cur).toBeVisible();
    await cur.fill('miller'); await next.fill('Longenough1'); await conf.fill('Different11');
    await page.locator('#pwSaveBtn').click();
    await expect(conf).toBeFocused();
    await expect(conf).toHaveAttribute('aria-invalid', 'true');
    await expect(conf).toHaveAccessibleDescription((await page.locator('#pwFeedback').innerText()).trim());
    await next.fill('short');
    await page.locator('#pwSaveBtn').click();
    await expect(next).toHaveAccessibleDescription(/8 characters.*Use at least 8 characters/);   // the message, then the box's own help
    await expect(conf, 'the other box no longer says it is wrong').not.toHaveAttribute('aria-invalid', 'true');
});

test('signed out: the Calendar has ONE main landmark, at the top level, and the sign-in card is it', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('#loginCard')).toBeVisible();
    const mains = await page.evaluate(() => [...document.querySelectorAll('main, [role="main"]')].filter(m => m.checkVisibility({ visibilityProperty: true }))
        .map(m => ({ holds: !!m.querySelector('#loginCard'), inside: !!m.parentElement?.closest('section[aria-labelledby], [role="region"], main, [role="main"]') })));
    expect(mains).toEqual([{ holds: true, inside: false }]);
});

test('Link Designer: a control reached by the keyboard is never behind the pinned Save row (WCAG 2.4.11)', async ({ page }) => {
    await openDesign(page);
    for (const width of [360, 412, 700, 768, 1024, 1366, 1920]) {
        await page.setViewportSize({ width, height: 800 });
        await atRest(page);
        const row = await page.locator('#linksSaveRow').evaluate(e => e.getBoundingClientRect().height);
        const kept = await page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).scrollPaddingBottom));
        expect.soft(row, `${width}px, premise: the row is drawn`).toBeGreaterThan(30);
        expect.soft(kept, `${width}px: the page keeps at least the row's height clear below what it scrolls to`).toBeGreaterThanOrEqual(row);
    }
});

test('Team Week View: every colleague\'s name is whole on every screen, and with a reader\'s own wider letter spacing (WCAG 1.4.12)', async ({ page }) => {
    await seedCalendarMember(page); await suppressCalendarNotices(page); await page.goto('/');
    await page.locator('#teamViewBtn').click();
    const names = page.locator('.team-table tbody th.tv-name-col');
    await expect(names.first()).toBeVisible();
    const cut = () => names.evaluateAll(ths => ths.filter(t => t.scrollWidth > t.clientWidth || getComputedStyle(t).textOverflow === 'ellipsis').length);
    for (const width of [360, 390, 820, 1366]) {
        await page.setViewportSize({ width, height: 800 }); await atRest(page);
        expect.soft(await names.count(), `${width}px, premise`).toBeGreaterThan(5);
        expect.soft(await cut(), `${width}px: names cut short`).toBe(0);
        expect.soft(await names.evaluateAll(ths => ths.filter(t => { const r = document.createRange(); r.selectNodeContents(t); return r.getBoundingClientRect().height > 2.5 * parseFloat(getComputedStyle(t).fontSize); }).map(t => t.textContent)),
            `${width}px: names on more than two lines`).toEqual([]);
    }
    await page.setViewportSize({ width: 390, height: 800 });
    await page.addStyleTag({ content: '* { letter-spacing: .12em !important; word-spacing: .16em !important; }' }); await atRest(page);
    expect(await cut(), 'spaced out: names cut short').toBe(0);
});

test('at 400% zoom (a 1280px window is then 320 × 256; WCAG 1.4.10) no button runs off the side, and pinned bars leave most of the page', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 256 });
    /** How much of the window the page itself has, a screen down. */
    const free = () => page.evaluate(async () => {
        scrollTo(0, 500); await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
        let pinned = 0;
        for (let y = 1; y < innerHeight; y += 2) { let n = /** @type {Element|null} */ (document.elementFromPoint(innerWidth / 2, y)); while (n && !/fixed|sticky/.test(getComputedStyle(n).position)) n = n.parentElement; if (n && n !== document.body) pinned += 2; }
        return innerHeight - pinned;
    });
    await seedCalendarMember(page); await suppressCalendarNotices(page); await page.goto('/');
    await expect(page.locator('.calendar-day').first()).toBeVisible();
    const pay = await page.locator('#payBtn').boundingBox();
    expect(pay && pay.x + pay.width, 'the last button of the bar is on the screen').toBeLessThanOrEqual(320);
    expect(await free(), 'the Calendar').toBeGreaterThan(150);
    await page.clock.setFixedTime(new Date(2026, 11, 9, 9, 0));   // a week the member works
    await seedMemberSession(page); await page.goto('/admin.html');
    await expect(page.locator('.day-row').first()).toBeVisible();
    const day = page.locator('.day-row').filter({ hasText: /\d\d:\d\d/ }).first();   // a worked day, made a rest day
    await day.locator('input[type="checkbox"]').first().check({ force: true });
    await day.locator('.type-pill-btn.pill-correction').click();
    await expect(page.locator('#stagedBar'), 'premise: the Save bar is up').toBeVisible();
    expect(await free(), 'Admin, a change in hand').toBeGreaterThan(150);
    await openDesign(page);
    expect(await free(), 'the Link Designer').toBeGreaterThan(150);
});

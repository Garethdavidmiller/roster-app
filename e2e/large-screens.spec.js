// @ts-check
/**
 * LAPTOPS AND TABLETS: faults a whole-app survey found by resizing every state (large-screen review, 23 Dec 2026), each
 * at the size it failed, just below and just above. A document-level overflow check saw none of them: Admin's column was
 * clipped by the page, the dock covered the key by design of a sticky bar, and the account rows only looked wrong.
 */
import { test, expect } from './fixtures.js';
import { seedSession, seedCalendarMember, seedMemberSession, suppressCalendarNotices, isTouchProject } from './helpers.js';

test('admin: beside the menu every control of the right-hand column is on the screen, from 1024px up', async ({ page }, info) => {
    test.skip(isTouchProject(info), 'resizes a desktop window');
    await page.clock.setFixedTime(new Date('2026-12-09T09:00:00Z'));
    await seedSession(page);
    await page.goto('/admin.html');
    await page.locator('.day-row').first().waitFor();
    await page.evaluate(() => { for (const id of ['alChevron', 'sickChevron', 'overridesChevron']) document.getElementById(id)?.click(); });
    for (const width of [1024, 1199, 1200, 1201, 1240, 1280, 1296, 1366]) {
        await page.setViewportSize({ width, height: 720 });
        const seen = await page.evaluate(() => {
            const sheet = /** @type {Element} */ (document.querySelector('main.container')).getBoundingClientRect();
            const all = [...document.querySelectorAll('.col-side :is(button, input, .collapse-chevron, .rp-day), .col-main :is(button, .shift-badge)')]
                .map(el => ({ el, r: el.getBoundingClientRect() })).filter(({ r }) => r.width > 0);
            return { count: all.length, off: all.filter(({ r }) => r.right > Math.min(sheet.right, innerWidth) + 0.5 || r.left < sheet.left - 0.5)
                .map(({ el, r }) => `${el.id || el.className} ends at ${Math.round(r.right)}`),
                overlap: /** @type {Element} */ (document.querySelector('.col-main')).getBoundingClientRect().right
                    > /** @type {Element} */ (document.querySelector('.col-side')).getBoundingClientRect().left };
        });
        expect(seen.count, `${width}: premise — both cards' calendars are drawn`).toBeGreaterThan(80);
        expect(seen.off, `${width}px`).toEqual([]);
        expect(seen.overlap, `${width}px: the two columns do not touch`).toBe(false);
    }
});

test('calendar: on an iPad Air held sideways a six-week month shows its last week and its key above the five buttons', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2027-01-06T09:00:00Z'));   // January 2027 takes six rows
    await seedCalendarMember(page);
    await suppressCalendarNotices(page);
    for (const [width, height] of [[1180, 820], [1024, 800], [1199, 899]]) {
        await page.setViewportSize({ width, height });
        await page.goto('/');
        await page.locator('.calendar-day:not(.other-month)').first().waitFor();
        const m = await page.evaluate(() => ({
            rows: new Set([...document.querySelectorAll('.calendar-day')].map(d => Math.round(d.getBoundingClientRect().top))).size,
            key: Math.max(...[...document.querySelectorAll('.legend-item')].map(d => d.getBoundingClientRect().bottom)),
            dock: /** @type {Element} */ (document.querySelector('.sp-bar')).getBoundingClientRect().top,
        }));
        expect(m.rows, 'premise: six weeks').toBe(6);
        expect(m.key, `${width}×${height}: the key ends above the buttons on arrival`).toBeLessThanOrEqual(m.dock);
    }
});

test('calendar: the dock keeps its rounded shape on a window under 500px tall (a tablet with its keyboard up)', async ({ page }) => {
    await seedCalendarMember(page);
    await suppressCalendarNotices(page);
    await page.setViewportSize({ width: 1180, height: 820 });
    await page.goto('/');
    await page.locator('.calendar-day:not(.other-month)').first().waitFor();
    const look = () => page.locator('.sp-bar').evaluate(b => { const s = getComputedStyle(b); return [s.borderRadius, s.borderTopWidth, s.boxShadow]; });
    const tall = await look();
    expect(parseFloat(tall[0]), 'premise: it has a rounded shape to keep').toBeGreaterThan(8);
    await page.setViewportSize({ width: 1180, height: 420 });
    expect(await look()).toEqual(tall);
});

test('sign-in: a short wide window (a laptop at 150% zoom, a phone on its side) keeps the card, not a window-wide form', async ({ page }) => {
    for (const [file, width, height] of /** @type {Array<[string, number, number]>} */ ([['/', 853, 480], ['/operations.html', 853, 480], ['/admin.html', 853, 480], ['/paycalc.html', 853, 480], ['/settings.html', 853, 480], ['/admin.html', 640, 400], ['/paycalc.html', 1180, 420]])) {
        await page.setViewportSize({ width, height });
        await page.goto(file);
        const card = page.locator('#loginCard:visible, .cal-lock-card:visible').first();
        await expect(card).toBeVisible();
        const box = /** @type {{ x: number, width: number }} */ (await card.boundingBox());
        expect(box.width, `${file} at ${width}×${height}`).toBeLessThanOrEqual(600);
        expect(Math.abs(box.x + box.width / 2 - width / 2), `${file}: centred`).toBeLessThan(12);
        // At 150% on a small laptop the act is on the first screen: Grade and Your name share a line for it (shared-login.css).
        if (height === 480) await expect(card.locator('button', { hasText: 'Sign in' }).first()).toBeInViewport({ ratio: 0.9 });
    }
});

test('operations: an account row is one line or a tidy two, never a line broken with Reset left in the middle', async ({ page }, info) => {
    test.skip(isTouchProject(info), 'the one-line row is a mouse\'s');
    await seedMemberSession(page, 'G. Miller');
    for (const width of [1024, 1200, 1280, 1340, 1366]) {
        await page.setViewportSize({ width, height: 800 });
        await page.goto('/operations.html');
        await page.locator('#accountStatusChevron').click();
        await page.locator('.acct-row').first().waitFor();
        const odd = await page.evaluate(() => [...document.querySelectorAll('.acct-row')].map(r => {
            const at = (/** @type {string} */ s) => /** @type {Element} */ (r.querySelector(s)).getBoundingClientRect();
            const reset = at('.btn-acct-reset'), set = at('.email-set-btn');
            return Math.abs(reset.top - set.top) < 12;   // the two buttons stand on one line, whichever shape the row takes
        }).filter(ok => !ok).length);
        expect(odd, `${width}px: rows whose two buttons stand on different lines`).toBe(0);
    }
});

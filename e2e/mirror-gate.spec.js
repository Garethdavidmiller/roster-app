// @ts-check
/**
 * mirror-gate.spec.js — a COMPUTER at the GitHub Pages mirror never opens the app: every page sends it to moved.html,
 * whose button opens the same page at the main address (mirror-gate.js; owner, 11 Dec 2026). A phone keeps the app,
 * and a browser holding Pay Calculator figures at the mirror has one way through, to save them. The rules themselves,
 * every case, are test/mirror-gate.test.mjs; this is the real page in a real browser.
 */
import { test, expect } from './fixtures.js';
import AxeBuilder from '@axe-core/playwright';
import { isTouchProject, asMirrorGate } from './helpers.js';

test.describe('a computer at the Pages mirror', () => {
    test.beforeEach(({ page: _page }, info) => { test.skip(isTouchProject(info), 'a computer: a phone keeps the app'); });

    test('a page is replaced by “We’ve moved”, whose button opens the same page at the main address', async ({ page }) => {
        await asMirrorGate(page);
        await page.goto('/admin.html?week=2026-12-07#top');
        await page.waitForURL(/\/moved\.html\?/);
        await expect(page.getByRole('heading', { level: 1 })).toHaveText('We’ve moved');
        await expect(page.locator('#mmGo')).toHaveAttribute('href', 'https://myb-roster.web.app/admin.html?week=2026-12-07#top');
        await expect(page.locator('#mmPay')).toBeHidden();
        await expect(page.locator('.mm-steps li')).toHaveCount(3);
        // Nothing of the app ran: no menu, no sign-in card.
        await expect(page.locator('#navMenuBtn, #loginOverlay')).toHaveCount(0);
        const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
        expect(axe.violations.map(v => v.id)).toEqual([]);
    });

    // THE NEW DESIGN ON, as on every device that never touched the switch (the fixture turns it off). satin-early.js adds
    // Satin's starter just before mirror-gate.js leaves, and the abandoned page reports a change of state with no body:
    // dressing it threw a console error on every visit (the live check, 11 Dec 2026; satin-flag.js → startWhenParsed).
    test('with the new design on, the Calendar and a card page leave for “We’ve moved” with no console error', async ({ page }) => {
        /** @type {string[]} */
        const errs = [];
        page.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
        page.on('pageerror', e => errs.push(String(e)));
        await page.addInitScript(() => localStorage.setItem('myb_satin_calendar', '1'));
        await asMirrorGate(page);
        for (const [path, asked] of [['/admin.html', 'admin\\.html'], ['/', '']]) {
            await page.goto(path);
            await page.waitForURL(new RegExp(`/moved\\.html\\?p=${asked}$`));
            await expect(page.getByRole('heading', { level: 1 })).toHaveText('We’ve moved');
        }
        expect(errs, 'console errors on the way to “We’ve moved”').toEqual([]);
    });

    test('Back does not return to the page that was replaced', async ({ page }) => {
        await page.goto('/moved.html?p=settings.html');   // not the mirror: sent straight back to Settings
        await page.waitForURL(/\/settings\.html$/);
        await asMirrorGate(page);
        await page.goto('/trains.html');
        await page.waitForURL(/\/moved\.html\?p=trains\.html$/);
        // Back lands on the entry BEFORE Trains — Settings, itself sent here now this is the mirror — never on Trains.
        await page.goBack();
        await expect(page).toHaveURL(/\/moved\.html\?p=settings\.html$/);
    });

    test('a browser holding Pay figures here is shown the Pay box, and its link opens the Pay Calculator here', async ({ page }) => {
        await asMirrorGate(page);
        await page.addInitScript(() => localStorage.setItem('myb_pc_test_hours', '{"x":1}'));
        await page.goto('/');
        await page.waitForURL(/\/moved\.html\?p=$/);
        await expect(page.locator('#mmGo')).toHaveAttribute('href', 'https://myb-roster.web.app/');
        const pay = page.locator('#mmPay');
        await expect(pay).toBeVisible();
        await pay.getByRole('link').click();
        await page.waitForURL(/\/paycalc\.html\?keep=pay#payTransferCard$/);
        await expect(page.locator('#payTransferCard')).toBeAttached();
        await expect(page).toHaveURL(/\/paycalc\.html\?keep=pay/);
    });
});

test('at the main address moved.html is not for anyone: it returns to the page asked for', async ({ page }) => {
    await page.goto('/moved.html?p=settings.html&h=notif');
    await page.waitForURL(/\/settings\.html#notif$/);
});

test('a phone at the mirror keeps the app', async ({ page }, info) => {
    test.skip(!isTouchProject(info), 'a phone');
    await asMirrorGate(page);
    await page.goto('/settings.html');
    await page.waitForTimeout(500);
    await expect(page).toHaveURL(/\/settings\.html$/);
});

// @ts-check
/**
 * mirror-gate.spec.js — a COMPUTER at the GitHub Pages mirror never opens the app: every page sends it to moved.html,
 * whose button opens the same page at the main address (mirror-gate.js; owner, 11 Dec 2026). A phone keeps the app
 * until the mirror closes, at local midnight starting Friday 18 December 2026, and from then is sent there too, with
 * the phone's steps (owner, 16 Dec 2026). A browser holding Pay Calculator figures at the mirror has one way through, to
 * save them. The rules themselves, every case, are test/mirror-gate.test.mjs; this is the real page in a real browser.
 *
 * THE CLOCK IS PINNED in every test whose answer depends on it (a phone), either side of the closing, so the suite
 * holds on any real date.
 */
import { test, expect } from './fixtures.js';
import AxeBuilder from '@axe-core/playwright';
import { isTouchProject, asMirrorGate } from './helpers.js';

/** The mirror's last day, and the first morning it is closed (local midnight starting Friday 18 December 2026). */
const LAST_DAY = new Date('2026-12-17T09:00:00Z');
const CLOSED   = new Date('2026-12-18T09:00:00Z');

test.describe('a computer at the Pages mirror', () => {
    test.beforeEach(({ page: _page }, info) => { test.skip(isTouchProject(info), 'a computer: a phone keeps the app'); });

    test('a page is replaced by “We’ve moved”, whose button opens the same page at the main address', async ({ page }) => {
        await asMirrorGate(page);
        await page.goto('/admin.html?week=2026-12-07#top');
        await page.waitForURL(/\/moved\.html\?/);
        await expect(page.getByRole('heading', { level: 1 })).toHaveText('We’ve moved');
        await expect(page.locator('#mmGo')).toHaveAttribute('href', 'https://myb-roster.web.app/admin.html?week=2026-12-07#top');
        await expect(page.locator('#mmPay')).toBeHidden();
        await expect(page.getByRole('heading', { name: 'Then update your bookmark' })).toBeVisible();
        await expect(page.locator('#mmDesk .mm-steps li')).toHaveCount(3);
        await expect(page.locator('#mmPhone')).toBeHidden();
        // Nothing of the app ran: no menu, no sign-in card.
        await expect(page.locator('#navMenuBtn, #loginOverlay')).toHaveCount(0);
        const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
        expect(axe.violations.map(v => v.id)).toEqual([]);
    });

    // IN SATIN, as on every device (every page is Satin only since the Calendar's move, 2.11). A card page's satin-early.js
    // adds Satin's starter just before mirror-gate.js leaves, and the abandoned page reports a change of state with no body:
    // dressing it threw a console error on every visit (the live check, 11 Dec 2026; satin-flag.js → startWhenParsed). The
    // Calendar has no early start since 2.11, and is held to leave as cleanly.
    test('in Satin, the Calendar and a card page leave for “We’ve moved” with no console error', async ({ page }) => {
        /** @type {string[]} */
        const errs = [];
        page.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
        page.on('pageerror', e => errs.push(String(e)));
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

test('a phone at the mirror keeps the app until the end of Thursday 17 December', async ({ page }, info) => {
    test.skip(!isTouchProject(info), 'a phone');
    await page.clock.setFixedTime(LAST_DAY);
    await asMirrorGate(page);
    await page.goto('/settings.html');
    await page.waitForTimeout(500);
    await expect(page).toHaveURL(/\/settings\.html$/);
});

// FROM FRIDAY 18 DECEMBER (owner, 16 Dec 2026: "Yes, close 17 Dec"): a phone is sent to “We’ve moved” too, with the steps
// for a phone in place of the bookmark's — and, holding Pay figures here, the Pay box and its way through.
test('from 18 December a phone at the mirror lands on “We’ve moved”, with the phone steps and the Pay way through', async ({ page }, info) => {
    test.skip(!isTouchProject(info), 'a phone');
    await page.clock.setFixedTime(CLOSED);
    await asMirrorGate(page);
    await page.addInitScript(() => localStorage.setItem('myb_pc_test_hours', '{"x":1}'));
    await page.goto('/settings.html');
    await page.waitForURL(/\/moved\.html\?p=settings\.html$/);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('We’ve moved');
    await expect(page.locator('.mm-lead')).toHaveText('This old address no longer opens the app. It lives here now — the same app, the same sign-in:');
    await expect(page.locator('#mmGo')).toHaveAttribute('href', 'https://myb-roster.web.app/settings.html');
    await expect(page.getByRole('heading', { name: 'Then set it up on your phone' })).toBeVisible();
    await expect(page.locator('#mmPhone .mm-step-title')).toHaveText(['Open the new address', 'Sign in and add it to your home screen',
        'Turn notifications on', 'Delete the old app from your home screen']);
    await expect(page.locator('#mmDesk')).toBeHidden();
    await expect(page.locator('#navMenuBtn, #loginOverlay')).toHaveCount(0);
    const pay = page.locator('#mmPay');
    await expect(pay).toBeVisible();
    // Nothing runs off the side of a phone.
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
    expect(axe.violations.map(v => v.id)).toEqual([]);
    await pay.getByRole('link').click();
    await page.waitForURL(/\/paycalc\.html\?keep=pay#payTransferCard$/);
    await expect(page.locator('#payTransferCard')).toBeAttached();
});

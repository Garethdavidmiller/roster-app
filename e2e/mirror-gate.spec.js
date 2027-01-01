// @ts-check
/**
 * mirror-gate.spec.js — no device at the GitHub Pages mirror opens the app: every page sends it to moved.html, whose
 * button opens the same page at the main address (mirror-gate.js; a computer from 11 Dec 2026, every device from 18 Dec
 * 2026 — owner). A computer is shown the bookmark steps, a phone the phone's. A browser holding Pay Calculator figures
 * at the mirror has one way through, to save them. The rules themselves, every case, are test/mirror-gate.test.mjs;
 * this is the real page in a real browser. The gate reads no clock, so no test pins one.
 */
import { test, expect } from './fixtures.js';
import { readFileSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { isTouchProject, asMirrorGate, tooWide } from './helpers.js';
import { OLD_PAY_SAVED } from '../storage-keys.js';

test.describe('a computer at the Pages mirror', () => {
    test.beforeEach(({ page: _page }, info) => { test.skip(isTouchProject(info), 'a computer: the phone is the test below'); });

    test('a page is replaced by “We’ve moved”, whose button opens the same page at the main address', async ({ page }) => {
        await asMirrorGate(page);
        await page.goto('/admin.html?week=2026-12-07#top');
        await page.waitForURL(/\/moved\.html\?/);
        await expect(page.getByRole('heading', { level: 1 })).toHaveText('We’ve moved');
        await expect(page.locator('#mmGo')).toHaveAttribute('href', 'https://myb-roster.web.app/admin.html?week=2026-12-07&from=old#top');
        await expect(page.locator('#mmPay')).toBeHidden();
        await expect(page.getByRole('heading', { name: 'Then update your bookmark' })).toBeVisible();
        await expect(page.locator('#mmDesk .mm-steps li')).toHaveCount(3);
        await expect(page.locator('#mmPhone')).toBeHidden();
        // Nothing of the app ran: no menu, no sign-in card.
        await expect(page.locator('#navMenuBtn, #loginOverlay')).toHaveCount(0);
        const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
        expect(axe.violations.map(v => v.id)).toEqual([]);
    });

    // A card page's head starts page-shell.js, and the page being left reports a change of state with no body: acting on it
    // threw a console error on every visit (the live check, 11 Dec 2026; page-shell.js → startWhenParsed).
    test('the Calendar and a card page leave for “We’ve moved” with no console error', async ({ page }) => {
        /** @type {string[]} */
        const errs = [];
        page.on('console', m => { if (m.type() === 'error' && !/^Failed to preconnect/.test(m.text())) errs.push(m.text()); });   // Safari's, as no test may leave this machine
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
        await page.goto('/admin.html');
        await page.waitForURL(/\/moved\.html\?p=admin\.html$/);
        // Back lands on the entry BEFORE Admin — Settings, itself sent here now this is the mirror — never on Admin.
        await page.goBack();
        await expect(page).toHaveURL(/\/moved\.html\?p=settings\.html$/);
    });

    test('a browser holding Pay figures here is shown the Pay box, and its link opens the Pay Calculator here', async ({ page }) => {
        await asMirrorGate(page);
        await page.addInitScript(() => localStorage.setItem('myb_pc_test_hours', '{"x":1}'));
        await page.goto('/');
        await page.waitForURL(/\/moved\.html\?p=$/);
        await expect(page.locator('#mmGo')).toHaveAttribute('href', 'https://myb-roster.web.app/?from=old-pay');
        const pay = page.locator('#mmPay');
        await expect(pay).toBeVisible();
        await pay.getByRole('link').click();
        await page.waitForURL(/\/paycalc\.html\?keep=pay#payTransferCard$/);
        await expect(page.locator('#payTransferCard')).toBeAttached();
        await expect(page).toHaveURL(/\/paycalc\.html\?keep=pay/);
        // A download only started (outside review of v30.70): the page asks whether there is a copy, and the new address goes on
        // reminding. A copy known to be saved ends that.
        for (const [how, from] of [['started', 'old-pay'], ['1', 'old']]) {
            await page.evaluate(([k, v]) => localStorage.setItem(k, v), [OLD_PAY_SAVED, how]);
            await page.goto('/moved.html?p=');
            await expect(page.getByRole('heading', { name: 'Saved a copy of your pay figures?' })).toBeVisible();
            await expect(page.getByRole('heading', { name: /haven’t moved/ })).toBeHidden();
            await expect(page.locator('body'), 'the way on is the main button again').not.toHaveClass(/mm-pay-first/);
            await expect(page.locator('#mmGo')).toHaveAttribute('href', `https://myb-roster.web.app/?from=${from}`);
        }
    });
});

// A MISTYPED ADDRESS (Satin check, 28 Dec 2026). Firebase Hosting answers one with the root 404.html at ANY depth, so its own files
// must be asked for from the site's root: from /pay/2027/x a "./shared.css" would be looked for under /pay/2027/. mirror-gate.js alone
// stands before the base address: its job is at the Pages mirror, whose root is /roster-app/, and here it has none.
test('an address with no page says so in the app’s look, however deep it is, and its button opens the calendar', async ({ page }) => {
    /** @type {string[]} */ const missing = [];
    page.on('response', r => { if (r.status() === 404 && !/\/pay\/2027\/(nothing\.html|mirror-gate\.js)$/.test(r.url())) missing.push(r.url()); });
    await page.route('**/pay/2027/nothing.html', r => r.fulfill({ status: 404, contentType: 'text/html', body: readFileSync(new URL('../404.html', import.meta.url), 'utf8') }));
    await page.setViewportSize({ width: 360, height: 780 });
    await page.goto('/pay/2027/nothing.html');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('That page isn’t here');
    await expect(page.getByRole('link', { name: 'Open the calendar' })).toHaveAttribute('href', 'https://myb-roster.web.app/');
    expect(missing, 'files asked for from the wrong folder').toEqual([]);
    expect(await page.locator('.nf-go').evaluate(e => getComputedStyle(e).backgroundColor), 'its own stylesheet reached it').not.toBe('rgba(0, 0, 0, 0)');
    expect(await tooWide(page)).toEqual([]);
    const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
    expect(axe.violations.map(v => v.id)).toEqual([]);
});

// It had no `expect` at all until the test audit (22 Dec 2026), only `waitForURL` — which IS a check: with the return
// taken out of mirror-gate.js it timed out and failed. It is written as an assertion now so that a failure says what was
// expected, in ten seconds and not thirty; it carries a query too, which the return dropped unnoticed here (the unit
// suite caught it); and it asks that the page asked for is what opened, not only its address.
test('at the main address moved.html is not for anyone: it returns to the page asked for', async ({ page }) => {
    await page.goto('/moved.html?p=settings.html&q=from%3Dmoved&h=notif');
    await expect(page, 'moved.html did not return to the page, with its query and hash').toHaveURL(/\/settings\.html\?from=moved#notif$/);
    await expect(page.locator('#loginOverlay'), 'Settings itself opened, signed out').toBeVisible();
    await expect(page.getByRole('heading', { level: 1, name: 'We’ve moved' })).toHaveCount(0);
});

// SINCE FRIDAY 18 DECEMBER (owner, 16 Dec 2026: "Yes, close 17 Dec"): a phone is sent to “We’ve moved” too, with the
// steps for a phone in place of the bookmark's — and, holding Pay figures here, the Pay box and its way through.
test('a phone at the mirror lands on “We’ve moved”, with the phone steps and the Pay way through', async ({ page }, info) => {
    test.skip(!isTouchProject(info), 'a phone');
    await asMirrorGate(page);
    await page.addInitScript(() => localStorage.setItem('myb_pc_test_hours', '{"x":1}'));
    await page.goto('/settings.html');
    await page.waitForURL(/\/moved\.html\?p=settings\.html$/);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('We’ve moved');
    await expect(page.locator('.mm-closes, .mm-lead')).toHaveText(['This address is closing: it could stop working any day', 'Move to the new one now. It is the same app, and you sign in the same way:']);
    await expect(page.locator('#mmGo')).toHaveAttribute('href', 'https://myb-roster.web.app/settings.html?from=old-pay');
    await expect(page.locator('#mmOnce')).toHaveText(/^This page isn’t the app\./);
    await expect(page.getByRole('heading', { name: 'Then set it up on your phone' })).toBeVisible();
    // One title per step, the phone's own (Android's ⋮, an iPhone's Share): the other phone's words are not shown.
    await expect(page.locator('#mmPhone .mm-step-title:visible')).toHaveText(['Tap “Open the new address”',
        /^Tap (⋮, then Install and create shortcut|Share, then Add to Home Screen)$/, 'Open it and sign in', 'Turn notifications on', 'Delete the old app']);
    await expect(page.locator('#mmPhone .mm-step-hint:visible')).toHaveCount(5);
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

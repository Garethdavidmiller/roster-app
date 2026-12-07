// @ts-check
/**
 * satin-pages.spec.js — the new design (Satin) on the rest of the pages that were designed (owner, 7 Dec 2026: "make
 * the rest of the currently designed work live"): Admin, Settings and the Links Selector (satin-page.js), the menu,
 * pop-ups and sign-in screens every page shares (satin-common.js), and the guides (guide-satin.js). The Calendar's own
 * tests are satin-calendar.spec.js.
 *
 * What it must never do, first:
 *   · OFF, every page is today's, and none of the Satin modules is even downloaded.
 *   · ON, a page's own controls are MOVED, never replaced — so each one still does what it did: Admin's Today, the
 *     Selector's views and arrows, the Settings switch, a guide's back link and PDF button with their own labels.
 *   · The SIGN-IN screen wears it too, before anybody is signed in: the switch is the device's.
 *   · PHONES ONLY, for now: a computer with the switch on keeps today's pages.
 */
import { test, expect } from './fixtures.js';
import { CONFIG } from '../roster-data.js';
import { seedSession, seedMemberSession, isTouchProject, collectFatalErrors } from './helpers.js';

const ADMIN = CONFIG.ADMIN_NAMES[0];
const KEY = 'myb_satin_calendar';
// links-selector-app.js → WELCOME_KEY: past the first visit, whose ? panel opens by itself.
const SELECTOR_WELCOME_KEY = 'myb_links_selector_welcome_seen';

/** @param {import('@playwright/test').TestInfo} info */
const onPhone = info => test.skip(!isTouchProject(info), 'Satin shows on phones only, for now (satin-flag.js)');
/** @param {import('@playwright/test').Page} page */
const switchOn = page => page.addInitScript(k => localStorage.setItem(k, '1'), KEY);
/** Was this module downloaded on this page? @param {import('@playwright/test').Page} page @param {string} file */
const loaded = (page, file) => page.evaluate(f => performance.getEntriesByType('resource').some(e => e.name.endsWith(`/${f}`)), file);

test('satin pages: off, Admin and a guide are today\'s, and no Satin module is downloaded', async ({ page }) => {
    await seedSession(page, ADMIN);
    await page.goto('/admin.html');
    await expect(page.locator('#thisWeekBtn')).toBeVisible();
    await page.waitForTimeout(400);
    await expect(page.locator('body')).not.toHaveClass(/satinadmin/);
    await expect(page.locator('.week-nav .sp-sub')).toHaveCount(0);
    expect(await loaded(page, 'satin-page.js'), 'satin-page.js is not downloaded with the switch off').toBe(false);
    expect(await loaded(page, 'satin-common.js')).toBe(false);
    await page.goto('/railcard-guide.html');
    await page.waitForTimeout(300);
    await expect(page.locator('body')).not.toHaveClass(/satinguide/);
    await expect(page.locator('.sp-gdoor')).toHaveCount(0);
});

test('satin pages: a computer with the switch on keeps today\'s Admin', async ({ page }, info) => {
    test.skip(isTouchProject(info), 'the refusal is a computer\'s; a phone wears Satin');
    await seedSession(page, ADMIN);
    await switchOn(page);
    await page.goto('/admin.html');
    await expect(page.locator('#thisWeekBtn')).toBeVisible();
    await page.waitForTimeout(400);
    await expect(page.locator('body')).not.toHaveClass(/satinadmin/);
    expect(await loaded(page, 'satin-page.js')).toBe(false);
});

test('satin pages: Admin wears it, and its moved controls still act', async ({ page }, info) => {
    onPhone(info);
    const errors = collectFatalErrors(page);
    await seedSession(page, ADMIN);
    await switchOn(page);
    await page.goto('/admin.html');
    await expect(page.locator('body')).toHaveClass(/satinadmin/);
    expect(await loaded(page, 'satin-page.js')).toBe(true);
    // Who and Today join the week's quiet line — moved, with their ids.
    await expect(page.locator('.week-nav > .sp-sub #thisWeekBtn')).toHaveCount(1);
    await expect(page.locator('.week-nav > .sp-sub #fieldMemberTrigger')).toHaveCount(1);
    await expect(page.locator('#thisWeekBtn')).toHaveCount(1);
    // Today still brings the week back after a step away.
    const week = page.locator('#weekNavLabel');
    const before = await week.textContent();
    await page.locator('#nextWeekBtn').click();
    await expect(week).not.toHaveText(before ?? '');
    await page.locator('#thisWeekBtn').click();
    await expect(week).toHaveText(before ?? '');
    // The Tips words the owner approved for Satin's colours replace today's.
    const tips = await page.evaluate(async () => JSON.stringify((await import('/admin-tips.js')).CARD_TIPS));
    expect(tips).toContain('takes the colour of what it will become');
    expect(tips).not.toContain('The row turns <strong>gold</strong>');
    expect(errors).toEqual([]);
});

test('satin pages: Admin\'s sign-in screen wears it before anybody is signed in', async ({ page }, info) => {
    onPhone(info);
    await switchOn(page);
    await page.goto('/admin.html');
    await expect(page.locator('#loginCard')).toBeVisible();
    await expect(page.locator('body')).toHaveClass(/satinadmin/);
    await expect(page.locator('#loginCard .sp-door-head')).toHaveCount(1);
    await expect(page.locator('#loginCard .sp-door-line')).toHaveText('Admin');
});

test('satin pages: Settings wears it, and the switch on it still turns the design off', async ({ page }, info) => {
    onPhone(info);
    await seedMemberSession(page, 'G. Miller');
    await switchOn(page);
    await page.goto('/settings.html');
    await expect(page.locator('body')).toHaveClass(/satinsettings/);
    await expect(page.locator('main.app.sp-sheet')).toHaveCount(1);
    await expect(page.locator('#satinCard')).toBeVisible();
    await page.locator('#satinChevron').click();
    const box = page.locator('#satinToggle');
    await expect(box).toBeChecked();
    await box.uncheck();
    expect(await page.evaluate(k => localStorage.getItem(k), KEY), 'off removes the key').toBeNull();
});

test('satin pages: the Links Selector wears it — Start and the views in the bar, the arrows beside the month', async ({ page }, info) => {
    onPhone(info);
    const errors = collectFatalErrors(page);
    await page.clock.setFixedTime(new Date('2026-11-27T09:00:00Z'));
    await page.addInitScript(k => localStorage.setItem(k, '1'), SELECTOR_WELCOME_KEY);
    await seedSession(page, ADMIN);
    await switchOn(page);
    await page.goto('/links-selector.html?proposal=LC-26-T10&line=7');
    await expect(page.locator('body')).toHaveClass(/satinsel/);
    await expect(page.locator('.sp-selbar #selectorStartBtn')).toHaveCount(1);
    await expect(page.locator('.sp-selbar #selectorViewYear')).toHaveCount(1);
    await expect(page.locator('.month-year')).toHaveText('January 2027');
    await page.locator('#nextMonth').click();
    await expect(page.locator('.month-year')).toHaveText('February 2027');
    await page.locator('#prevMonth').click();
    await expect(page.locator('.month-year')).toHaveText('January 2027');
    // A view in the bar still changes the view.
    await page.locator('#selectorViewYear').click();
    await expect(page.locator('#selectorViewYear')).toHaveAttribute('aria-pressed', 'true');
    expect(errors).toEqual([]);
});

test('satin pages: a guide wears it, and its back link and PDF button keep their labels', async ({ page }, info) => {
    onPhone(info);
    await switchOn(page);
    await page.goto('/railcard-guide.html?from=admin.html');
    await expect(page.locator('body')).toHaveClass(/satinguide/);
    expect(await loaded(page, 'guide-satin.js')).toBe(true);
    await expect(page.locator('.sp-gdoor h1')).toHaveText('Railcard Guide');
    await expect(page.locator('.sp-gdoor .sp-gq')).toHaveText('Which railcard gives what discount');
    // guide-back.js ran after the move: the arrow names, and goes to, the page it came from.
    await expect(page.locator('.page-header .btn-back')).toHaveAttribute('aria-label', 'Back to Admin');
    await expect(page.locator('.sp-gdoor #savePdfBtn')).toHaveAttribute('aria-label', 'PDF — save or print this guide');
});

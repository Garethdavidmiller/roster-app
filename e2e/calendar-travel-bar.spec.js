// @ts-check
/**
 * calendar-travel-bar.spec.js — the Calendar's bar after the Travel button (owner, 21 Dec 2026): Team · AL · Travel ·
 * Admin · Pay, with the way back to now in the heading, as Admin's week has it, only while the screen is away from now.
 *
 * What each module decides is unit-tested (calendar-month-head.test.mjs, calendar-renderer.test.mjs, travel-sheet.test.mjs);
 * these are what only a browser can see: that the way back stands on the name's line and moves nothing, that a keyboard
 * press of it leaves focus on a control, that paper keeps the weeks it stands in for, and that the Travel sheet is
 * the drawer's list, opens new tabs and goes away when one is chosen.
 */
import { test, expect } from './fixtures.js';
import { seedCalendarMember, isTouchProject, waitForPageAtRest } from './helpers.js';
import { NAV_TRAVEL_SITES } from '../nav-destinations.js';

const PHONE = { width: 412, height: 915 };

/** @param {import('@playwright/test').Page} page @param {{ width: number, height: number }} size */
async function openCalendar(page, size) {
    await page.setViewportSize(size);
    await page.clock.setFixedTime(new Date('2026-10-14T09:00:00Z'));
    await seedCalendarMember(page);
    await page.goto('/');
    await expect(page.locator('.calendar-day:not(.other-month)').first()).toBeVisible();
}

for (const [name, size] of /** @type {const} */ ([['a phone', PHONE], ['a computer', { width: 1366, height: 768 }]])) {
    test(`way back: on ${name}, another month's heading offers it beside the name, and nothing on the page moves`, async ({ page }) => {
        await openCalendar(page, size);
        const back = page.locator('#backToNow');
        const gridTop = () => page.evaluate(() => /** @type {Element} */ (document.querySelector('#calendarDisplay > .calendar-container:not(.carousel-panel) .calendar-grid')).getBoundingClientRect().top);
        await expect(back, 'on this month there is no way back to offer').toBeHidden();
        await expect(page.locator('.week-info-text')).toBeVisible();
        await waitForPageAtRest(page);
        const before = await gridTop();

        await page.locator('#nextMonth').click();
        await expect(back).toBeVisible();
        await expect(back, 'its words are its name, for a voice user').toHaveAccessibleName('Back to this month');
        await expect(page.locator('#calendarDisplay > .calendar-container:not(.carousel-panel) .week-info-text'), 'in the weeks\' place').toBeHidden();
        await waitForPageAtRest(page);
        expect(Math.abs(await gridTop() - before), 'it takes a line the heading already has').toBeLessThanOrEqual(1);
        const g = await page.evaluate(() => {
            const r = (/** @type {string} */ q) => /** @type {Element} */ (document.querySelector(q)).getBoundingClientRect();
            const b = r('#backToNow'), n = r('.calendar-header .fieldpick'), grid = r('.calendar-grid');
            const reach = getComputedStyle(/** @type {Element} */ (document.querySelector('#backToNow')), '::before');
            return { level: Math.abs((b.top + b.bottom) / 2 - (n.top + n.bottom) / 2), beside: b.left - n.right,
                     clear: grid.top - b.bottom, reach: b.height - parseFloat(reach.top) - parseFloat(reach.bottom) };
        });
        expect(g.level, 'on the name\'s line').toBeLessThanOrEqual(1);
        expect(g.beside, 'beside it, not on it').toBeGreaterThanOrEqual(4);
        expect(g.clear, 'and over no day').toBeGreaterThanOrEqual(0);
        expect(g.reach, 'a target a thumb can find').toBeGreaterThanOrEqual(44);

        await back.click();
        await expect(back, 'pressed, it brings the reader to now, and goes').toBeHidden();
        await expect(page.locator('.calendar-day.today')).toHaveCount(1);
    });
}

test('way back: pressed from the keyboard, focus lands on the Next arrow, not the page, in both views', async ({ page }, info) => {
    test.skip(isTouchProject(info), 'the keyboard route');
    await openCalendar(page, PHONE);
    await page.locator('#nextMonth').click();
    await page.locator('#backToNow').focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('#backToNow')).toBeHidden();
    await expect(page.locator('#nextMonth'), 'focus is never dropped to the page').toBeFocused();
    await page.locator('#teamViewBtn').click();
    await page.locator('#tvNextWeek').click();
    await page.locator('#tvBackToNow').focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('#tvBackToNow')).toBeHidden();
    await expect(page.locator('#tvNextWeek')).toBeFocused();
});

// The weeks go from the screen on another month, never from the paper: a printed month is read away from the app, where no
// day can be tapped for its week, and there is nothing to press.
test('way back: another month, printed, names its roster weeks and draws no button', async ({ page }) => {
    await openCalendar(page, PHONE);
    await page.locator('#nextMonth').click();
    await expect(page.locator('#backToNow')).toBeVisible();
    const weeks = await page.locator('#calendarDisplay > .calendar-container:not(.carousel-panel) .week-info-text').textContent();
    expect(weeks, 'premise').toMatch(/Weeks? \d/);
    await page.evaluate(() => window.dispatchEvent(new Event('beforeprint')));
    await page.emulateMedia({ media: 'print' });
    await expect(page.locator('#backToNow')).toBeHidden();
    await expect(page.getByText(weeks ?? '', { exact: false }).filter({ visible: true }).first(), 'the masthead names the weeks').toBeVisible();
});

test('travel: the bar\'s 🚆 opens the drawer\'s Travel websites, each a new tab, and a choice closes the sheet', async ({ page }) => {
    await openCalendar(page, PHONE);
    await page.locator('#travelBtn').click();
    const sheet = page.locator('#travelSheetContent');
    await expect(sheet).toBeVisible();
    await expect(page.locator('#travelSheetTitle')).toHaveText('Travel');
    await expect(page.locator('#travelSheetOffline'), 'online, no offline line').toBeHidden();
    const links = page.locator('#travelSheetList a.travel-link');
    await expect(links).toHaveCount(NAV_TRAVEL_SITES.length);
    for (const [i, site] of NAV_TRAVEL_SITES.entries()) {
        await expect(links.nth(i)).toHaveAttribute('href', site.url);
        await expect(links.nth(i)).toHaveAttribute('target', '_blank');
        await expect(links.nth(i)).toHaveAttribute('rel', 'noopener noreferrer');
        await expect(links.nth(i), 'its name says it leaves the app').toHaveAccessibleName(new RegExp(`${site.label}.*opens another website`));
    }
    // Choose one without leaving for the real site: the page's own handler still runs, the tab is not opened.
    await page.evaluate(() => document.addEventListener('click', (e) => {
        if (/** @type {Element} */ (e.target).closest('a.travel-link')) e.preventDefault();
    }));
    await links.first().click();
    await expect(page.locator('#travelSheet'), 'a choice closes the sheet, as the drawer does').not.toHaveClass(/\bopen\b/);
    await expect(page.locator('#travelBtn'), 'and focus comes home to the button').toBeFocused();
});

test('travel: offline, the sheet says these websites need a connection', async ({ page, context }) => {
    await openCalendar(page, PHONE);
    await context.setOffline(true);
    await page.locator('#travelBtn').click();
    await expect(page.locator('#travelSheetOffline')).toBeVisible();
    await expect(page.locator('#travelSheetOffline')).toHaveText(/offline/);
    await context.setOffline(false);
});

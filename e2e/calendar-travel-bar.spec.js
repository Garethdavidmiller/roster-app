// @ts-check
/**
 * calendar-travel-bar.spec.js — the Calendar's bar after the Travel button (owner, 21 Dec 2026): Team · AL · Travel ·
 * Admin · Pay, with the way back to now as a gold pill ABOVE the bar, shown only while the screen is away from now.
 *
 * The rules each module holds are unit-tested (calendar-back-pill.test.mjs, calendar-travel-sheet.test.mjs); these are
 * what only a browser can see: where the pill stands over the real bar on a phone and over the dock on a computer, that
 * the month never hides under it, that a keyboard press of it leaves focus on a control, and that the Travel sheet is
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

// A phone shorter than the page (412×732), so the room kept below the month is what decides the gap at the foot.
for (const [name, size] of /** @type {const} */ ([['a phone', { width: 412, height: 732 }], ['a computer\'s dock', { width: 1366, height: 768 }]])) {
    test(`back pill: on ${name}, it shows only away from now, stands centred above the bar, and hides nothing`, async ({ page }) => {
        await openCalendar(page, size);
        const pill = page.locator('#backPill');
        await expect(pill, 'on this month there is no way back to offer').toBeHidden();

        await page.locator('#nextMonth').click();
        await expect(pill).toBeVisible();
        await expect(pill).toHaveText(/Back to this month/);
        await waitForPageAtRest(page);
        const g = await page.evaluate(() => {
            const r = (/** @type {string} */ s) => /** @type {Element} */ (document.querySelector(s)).getBoundingClientRect();
            const p = r('#backPill'), bar = r('.sp-bar');
            const days = [...document.querySelectorAll('.calendar-day')].map(d => d.getBoundingClientRect());
            const lastDay = Math.max(...days.map(d => d.bottom)) + window.scrollY;
            window.scrollTo(0, document.documentElement.scrollHeight);
            const pAtFoot = r('#backPill'), card = r('#calendarDisplay');
            return { centred: Math.abs((p.left + p.right) / 2 - (bar.left + bar.right) / 2), gap: bar.top - p.bottom,
                     height: p.height, lastDayUnder: lastDay - window.scrollY > pAtFoot.top + 0.5,
                     air: pAtFoot.top - Math.max(card.bottom, document.getElementById('calendarLegend')?.getBoundingClientRect().bottom ?? 0) };
        });
        expect(g.centred, 'centred on the bar').toBeLessThanOrEqual(1);
        expect(g.gap, 'clear of the bar, by its breathing space').toBeGreaterThanOrEqual(8);
        expect(g.height, 'a target a thumb can find').toBeGreaterThanOrEqual(40);
        expect(g.lastDayUnder, 'scrolled to the foot, the month\'s last week clears the pill').toBe(false);
        // The sheet's foot is its key; 64px of room leaves 20px between it and the pill (52px left 8, and read as touching).
        expect(g.air, 'and the month\'s card ends with air above the pill, not against it').toBeGreaterThanOrEqual(16);

        await pill.click();
        await expect(pill, 'pressed, it brings the reader to now, and goes').toBeHidden();
        await expect(page.locator('.calendar-day.today')).toHaveCount(1);
    });
}

test('back pill: pressed from the keyboard, focus lands on the month\'s Next arrow, not the page', async ({ page }, info) => {
    test.skip(isTouchProject(info), 'the keyboard route');
    await openCalendar(page, PHONE);
    await page.locator('#nextMonth').click();
    const pill = page.locator('#backPill');
    await pill.focus();
    await page.keyboard.press('Enter');
    await expect(pill).toBeHidden();
    await expect(page.locator('#nextMonth'), 'focus is never dropped to the page').toBeFocused();
});

test('back pill: in Team View it says "this week", and replaces the line that used to', async ({ page }) => {
    await openCalendar(page, PHONE);
    await page.locator('#teamViewBtn').click();
    await expect(page.locator('.team-week-text').first()).toBeVisible();
    const pill = page.locator('#backPill');
    await expect(pill).toBeHidden();
    await page.locator('#tvNextWeek').click();
    await expect(pill).toHaveText(/Back to this week/);
    await page.locator('#teamViewBtn').click();   // back to the month, still this month: nothing to go back to
    await expect(pill, 'the month view asks its own question').toBeHidden();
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

// @ts-check
/**
 * calendar-helpers.js — what more than one of the Calendar specs (e2e/calendar-*.spec.js) needs. Not a
 * spec, and it holds no test.
 *
 * Moved here when calendar.spec.js was split by feature (25 Nov 2026), each declaration unchanged but
 * for its `export`. A helper only one spec uses stays in that spec, beside the tests it serves.
 */
import { expect } from './fixtures.js';

/** @param {import('@playwright/test').Page} page */
export async function openGuideSearch(page) {
    await page.goto('/');
    await expect(page.locator('#teamMemberSelect option').first()).toBeAttached();
    // On a computer the menu is Satin's rail, always open (the Calendar's since its move to Satin only, 2.11).
    if (await page.locator('#navMenuBtn').isVisible()) await page.locator('#navMenuBtn').click();
    const input = page.locator('#navGuideSearchInput');
    await expect(input).toBeVisible();
    await input.click();     // first focus triggers the lazy import
    return input;
}

/**
 * Open the Calendar's About panel as a member does: its header logo on a phone or a tablet; on a computer, where Satin
 * stands the menu beside the page as a rail and the header is the rail's, the rail's brand (nav-panel.js), which opens
 * the same panel.
 * @param {import('@playwright/test').Page} page
 */
export async function openAbout(page) {
    const logo = page.locator('.title-icon').first(), brand = page.locator('#navPanelBrand');
    // One of the two, waited for: `isVisible()` alone is a snapshot, and a header not yet drawn read as "no logo". Polled,
    // not `logo.or(brand).first()`: on a computer the logo is in the page but hidden, and `.first()` waits on it for ever.
    await expect.poll(async () => await logo.isVisible() || await brand.isVisible(), { message: 'the logo or the rail\'s brand' }).toBe(true);
    if (await logo.isVisible()) await logo.click();
    else await brand.click();
}

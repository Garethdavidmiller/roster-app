// @ts-check
/**
 * operations-helpers.js — what the two Annual Leave sheet specs share: the card opened on stubbed records, a file handed to it.
 */
import { expect, withRosterRows } from './fixtures.js';
import { AL_SHEET_PEOPLE } from './al-sheet-fixture.js';
import { seedSession } from './helpers.js';

export const LATE_IN_THE_YEAR = new Date('2026-12-02T12:00:00Z');   // past the fixture's March days: a weekly roster's shift is asked about once worked

/**
 * Operations, signed in as the admin, with the Annual Leave sheet card open and these override records
 * served to its reads.
 * @param {import('@playwright/test').Page} page @param {any[]} records @param {Record<string, any>} [more]
 */
export async function openAlSheet(page, records, more = {}) {
    await withRosterRows(page, AL_SHEET_PEOPLE);
    await page.addInitScript(([rows, extra]) => {
        const w = /** @type {any} */ (window);
        w.__E2E = { ...(w.__E2E || {}), authUser: true, docs: [], docsByQuery: { overrides: rows }, ...extra };
    }, [records, more]);
    await page.route(/getAccountSetupGaps|getSignInStats/, route => route.abort('failed'));   // hermetic
    await seedSession(page, 'G. Miller');
    await page.goto('/operations.html');
    await page.locator('#alSheetChevron').click();
    await expect(page.locator('#alSheetCheckBtn')).toBeVisible();
}
/** @param {import('@playwright/test').Page} page @param {string} text */
export const chooseLeaveFile = (page, text) => page.locator('#alSheetFileInput')
    .setInputFiles({ name: 'leave-2026.leave.json', mimeType: 'application/json', buffer: Buffer.from(text) });
/** What the page answers the worker's "busy?" when a notification is tapped (sw-register.js →
 *  answerNotificationTaps): while true the tap does not take the page away. The update reload's own hold
 *  is a different question, `alSheetCardBusy` below. */
export const tapIsHeld = (/** @type {import('@playwright/test').Page} */ page) => page.evaluate(() => new Promise(resolve => {
    const ch = new MessageChannel();
    ch.port1.onmessage = (e) => resolve(e.data?.busy);
    navigator.serviceWorker.dispatchEvent(new MessageEvent('message', { data: { type: 'myb-busy?' }, ports: [ch.port2] }));
}));

/** The card's own hold, read from the module the page loaded — what the update reload waits on. */
export const alSheetCardBusy = (/** @type {import('@playwright/test').Page} */ page) =>
    // @ts-expect-error -- the module as the page serves it; the checker cannot resolve a served address
    page.evaluate(async () => (await import('/operations-al-sheet.js')).alSheetBusy());
/** @param {import('@playwright/test').Page} page @param {string} name */
export const personRow = (page, name) => page.locator('#alSheetResult .al-sheet-person').filter({ has: page.locator('.al-sheet-name', { hasText: name }) });

// @ts-check
/**
 * admin-helpers.js — what more than one of the Admin specs (e2e/admin-*.spec.js) needs: the invented
 * member, the page openers, and the read and write probes. Not a spec, and it holds no test.
 *
 * Moved here when admin.spec.js was split by feature (25 Nov 2026), each declaration unchanged but for
 * its `export`. A helper only one spec uses stays in that spec, beside the tests it serves.
 */
import { expect, withRosterRows } from './fixtures.js';
import { seedSession, seedMember, seedMemberSession, waitForReadsToLand } from './helpers.js';
import { RAIL_MIN_WIDTH } from '../page-shell.js';
import { inventedRow } from '../test-fixtures/invented-members.mjs';

// AN INVENTED MEMBER, SERVED INTO THE ROSTER FILE FOR ONE TEST (withRosterRows, fixtures.js). A test that puts leave,
// an absence or a rest-day change on somebody uses this, never a colleague looked up from `teamMembers`: the page
// prints the member's name beside the record ("Deleted 1 absence day for …").
/** A main-line CEA who exists only in the test (test-fixtures/invented-members.mjs). @param {number} [currentWeek] */
export const inventedCea = (currentWeek = 1) => inventedRow({ currentWeek });
/** @param {import('@playwright/test').Page} page @param {ReturnType<typeof inventedCea>} member */
export const serveInventedMember = (page, member) => withRosterRows(page, [member]);

/** Keep the menu a DRAWER — a dialog over the page — for a test about what stacks over what. Satin stands it beside the
 *  page as a rail from RAIL_MIN_WIDTH (page-shell.js), so a computer's window is narrowed just under it; a phone is
 *  left as it is. Call BEFORE the page opens. @param {import('@playwright/test').Page} page */
export async function drawerAsDialog(page) {
    const size = page.viewportSize();
    if (size && size.width >= RAIL_MIN_WIDTH) await page.setViewportSize({ width: RAIL_MIN_WIDTH - 80, height: size.height });
}

/** Open the menu: the ☰ on a phone; on a computer it is Satin's rail, always open. @param {import('@playwright/test').Page} page */
export async function openMenu(page) {
    if (await page.locator('#navMenuBtn').isVisible()) await page.locator('#navMenuBtn').click();
}

/** Open the bulk bar, which opens folded on every screen (admin-week-head.js).
 *  For a test about what the bar DOES: its folding is satin-pages.spec.js's, and admin-week-head.test.mjs's.
 *  @param {import('@playwright/test').Page} page */
export async function unfoldBulkBar(page) {
    const toggle = page.locator('#bulkBarToggle');
    if ((await toggle.getAttribute('aria-expanded')) === 'false') await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
}

/** Open Admin on a FUTURE week (Mon 7 Dec 2026). The Calendar drops a stored future month, so only
 *  the Calendar pill's `?date=` can get a member there (whole-app review, B3). The MEMBER seeder,
 *  because the Calendar's gate shows a sign-in card to a session with no identity behind it.
 *  @param {import('@playwright/test').Page} page */
export async function openAdminOnDecember(page) {
    await page.clock.setFixedTime(new Date('2026-08-27T09:00:00Z'));
    await seedMemberSession(page, 'G. Miller');
    await page.goto('/admin.html');
    await page.waitForSelector('.day-row', { timeout: 10000 });
    await page.locator('#fieldDate').evaluate((el) => {
        /** @type {HTMLInputElement} */ (el).value = '2026-12-07';       // Monday
        el.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await expect(page.locator('#weekNavLabel')).toContainText(/Dec(?: 2026)?$/);
}

/** Open Admin on this week (Thu 27 Aug 2026) with the clock fixed at midday UTC, so the local date
 *  is the same in any time zone the runner is in. @param {import('@playwright/test').Page} page */
export async function openAdminOnThisWeek(page) {
    await page.clock.setFixedTime(new Date('2026-08-27T12:00:00Z'));
    await seedMemberSession(page, 'G. Miller');
    await page.goto('/admin.html');
    await page.waitForSelector('.day-row', { timeout: 10000 });
    await waitForReadsToLand(page);
    await expect(page.locator('.day-row.today')).toHaveAttribute('data-date', '2026-08-27');
}

// THE RECORDED-LEAVE LIST OPENS ON THE CURRENT YEAR, and the leave banner counts it, so a test that seeds 2026
// leave and reads it there pins this day. On the real clock, from 1 Jan 2027 the list opens on 2027 — which holds
// Christmas leave, so it is not empty and nothing falls back to 2026 — and those tests fail on unchanged code.
export const LEAVE_LIST_DAY = new Date('2026-11-03T09:00:00Z');

/** Admin at a desk-sized window on a fixed Wednesday (15 Jul 2026), as the audit shot it.
 *  @param {import('@playwright/test').Page} page @param {{ width: number, height: number }} size
 *  @param {any[]} [docs] */
export async function deskAdmin(page, size, docs = []) {
    await page.clock.setFixedTime(new Date('2026-07-15T09:00:00Z'));
    await page.setViewportSize(size);
    await seedSession(page, 'G. Miller');
    await seedMember(page, 'G. Miller');   // the member on screen, or the grid opens on the roster's first name
    await page.addInitScript((d) => { const w = /** @type {any} */ (window); w.__E2E = Object.assign(w.__E2E || {}, { docs: d }); }, docs);
    await page.goto('/admin.html');
    await page.waitForSelector('.day-row', { timeout: 10000 });
}

/** The page put away, or come back to, the state and then the event as iOS sends them. @param {import('@playwright/test').Page} page @param {'hidden'|'visible'} state */
export async function setVisibility(page, state) {
    await page.evaluate((s) => {
        Object.defineProperty(document, 'visibilityState', { value: s, configurable: true });
        document.dispatchEvent(new Event('visibilitychange'));
    }, state);
}
/** Reload past the browser's own "Leave site?", which the staged rows arm on a desktop engine.
 *  @param {import('@playwright/test').Page} page */
export async function reloadPastLeaveSite(page) {
    const accept = (/** @type {import('@playwright/test').Dialog} */ d) => d.accept().catch(() => {});
    page.on('dialog', accept);
    await page.reload();
    page.off('dialog', accept);
}

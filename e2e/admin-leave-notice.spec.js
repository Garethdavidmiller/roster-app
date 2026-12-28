// @ts-check
/**
 * admin-leave-notice.spec.js — Admin's one-time notice, "Record your 2027 leave" (admin-notice.js), driven on the page.
 *
 * By what a wrong answer costs: told to a colleague whose link is not changing, the second paragraph worries them for
 * nothing; opened over something the page must ask first, it is flagged by somebody who never read it; and a button that
 * lands nowhere leaves the reader no better off than before.
 */
import { test, expect, withRosterRows, withSecondAdmin } from './fixtures.js';
import { collectFatalErrors, seedMemberSession } from './helpers.js';
import { inventedRow } from '../test-fixtures/invented-members.mjs';

const DONE = 'myb_notice_leave_2027_done';
const DAY = new Date('2026-12-28T10:00:00Z');
const NAME = 'Q. Example';

/** Admin on 28 December as an invented colleague who has not answered the notice, their own password already set.
 *  @param {import('@playwright/test').Page} page
 *  @param {{ row?: Record<string, unknown>, day?: Date, path?: string, ownPassword?: boolean }} [o] */
async function openAdmin(page, { row = {}, day = DAY, path = '/admin.html', ownPassword = true } = {}) {
    await page.clock.setFixedTime(day);
    await withRosterRows(page, [inventedRow(row)]);
    await seedMemberSession(page, NAME);
    await page.addInitScript(({ name, own, done }) => {
        if (own) localStorage.setItem(`myb_pw_own_known_${name}`, '1');
        localStorage.removeItem(done);   // the seeder marks every notice done
    }, { name: NAME, own: ownPassword, done: DONE });
    await page.goto(path);
    await expect(page.locator('.day-row').first()).toBeVisible();
}
const notice = (/** @type {import('@playwright/test').Page} */ page) => page.locator('#leaveNoticeLb');
/** The page has read its records and settled, so a notice that was coming has come. @param {import('@playwright/test').Page} page */
const settled = async (page) => { await expect(page.locator('#listCount')).not.toHaveText('Loading…'); await page.waitForTimeout(400); };

test('admin: a colleague moving to the new link is asked to record their leave, and to check it again later', async ({ page }) => {
    const errors = collectFatalErrors(page);
    await openAdmin(page);
    await expect(notice(page)).toBeVisible();
    await expect(notice(page)).toContainText('leave agreed for 2027');
    await expect(notice(page)).toContainText('check each holiday again');

    await page.locator('#leaveNoticeGo').click();
    await expect(notice(page)).toBeHidden();
    await expect(page.locator('#alBody'), 'the leave card is open').toHaveClass(/open/);
    await expect(page.locator('#alRangePicker')).toBeInViewport();
    expect(await page.evaluate(k => localStorage.getItem(k), DONE)).toBe('1');
    const kept = await page.evaluate(() => JSON.parse(localStorage.getItem('myb_app_notices') ?? '[]'));
    expect(kept.map((/** @type {any} */ n) => [n.id, n.section])).toContainEqual(['leave-2027', 'Admin']);
    expect(errors, errors.join(', ')).toHaveLength(0);
});

test('admin: the notice opens the reader’s own leave, not the colleague an admin last chose', async ({ page }) => {
    await page.clock.setFixedTime(DAY);
    await withRosterRows(page, [inventedRow({ name: 'R. Sample' })]);
    const reader = await withSecondAdmin(page);
    await seedMemberSession(page, reader);
    await page.addInitScript(({ name, done }) => {
        localStorage.setItem(`myb_pw_own_known_${name}`, '1');
        localStorage.setItem('myb_roster_selected_member', 'R. Sample');
        localStorage.removeItem(done);
    }, { name: reader, done: DONE });
    await page.goto('/admin.html');
    await expect(page.locator('#fieldMember'), 'premise: the page opened on the colleague').toHaveValue('R. Sample');
    await page.locator('#leaveNoticeGo').click();
    await expect(page.locator('#alBody')).toHaveClass(/open/);
    await expect(page.locator('#fieldMember')).toHaveValue(reader);
});

for (const [who, row] of /** @type {Array<[string, Record<string, unknown>]>} */ ([
    ['a CES', { role: 'CES', rosterType: 'ces' }],
    ['a Dispatcher', { role: 'Dispatcher', rosterType: 'dispatcher' }],
    ['a CEA on a bilingual contract', { rosterType: 'bilingual', bilingualContract: true }],
    ['a CEA on a fixed pattern, whose days stay as they are', { rosterType: 'fixed', currentWeek: 1 }],
])) {
    test(`admin: ${who} is asked to record leave, and told nothing about rest days changing`, async ({ page }) => {
        await openAdmin(page, { row });
        await expect(notice(page)).toBeVisible();
        await expect(notice(page)).not.toContainText('Balanced');
    });
}

test('admin: somebody with no 2027 allowance is not asked, and the notice is left for the next person here', async ({ page }) => {
    await openAdmin(page, { row: { role: 'Trainer' } });   // a grade the leave rules hold no figure for
    await settled(page);
    await expect(notice(page)).toBeHidden();
    expect(await page.evaluate(k => localStorage.getItem(k), DONE)).toBeNull();
});

test('admin: the ✕ answers the notice', async ({ page }) => {
    await openAdmin(page);
    await expect(notice(page)).toBeVisible();
    expect(await page.evaluate(k => localStorage.getItem(k), DONE), 'premise: not answered by opening').toBeNull();
    await page.locator('#leaveNoticeClose').click();
    await expect(notice(page)).toBeHidden();
    expect(await page.evaluate(k => localStorage.getItem(k), DONE)).toBe('1');
});

test('admin: the notice waits, unflagged, for a set-password step, a list a link opened or a day the reader came to change', async ({ page }) => {
    await openAdmin(page, { ownPassword: false });
    await settled(page);
    await expect(notice(page)).toBeHidden();
    expect(await page.evaluate(k => localStorage.getItem(k), DONE)).toBeNull();
    await page.evaluate(n => localStorage.setItem(`myb_pw_own_known_${n}`, '1'), NAME);
    await page.goto('/admin.html?x=1#alBookedBox');
    await settled(page);
    await expect(notice(page)).toBeHidden();
    await page.goto('/admin.html?change=2027-01-21');
    await expect(page.locator('.day-row.asked')).toBeVisible();
    await settled(page);
    await expect(notice(page), 'it opened over the day').toBeHidden();
    await page.goto('/admin.html?x=2#book-annual-leave');
    await expect(notice(page), 'premise: only those three were holding it').toBeVisible();
});

test('admin: the notice runs through 31 January 2027 and stops', async ({ page }) => {
    await openAdmin(page, { day: new Date('2027-01-31T20:00:00Z') });
    await expect(notice(page)).toBeVisible();
    await page.clock.setFixedTime(new Date('2027-02-01T09:00:00Z'));
    await page.reload();
    await settled(page);
    await expect(notice(page)).toBeHidden();
});

for (const [w, h] of [[360, 740], [375, 667]]) {
    test(`admin: the leave notice fits a ${w}x${h} phone without scrolling, its button on one line`, async ({ page }) => {
        await page.setViewportSize({ width: w, height: h });
        await openAdmin(page);
        await expect(notice(page)).toBeVisible();
        const fit = await page.evaluate(() => {
            const card = /** @type {HTMLElement} */ (document.getElementById('leaveNoticeContent'));
            const range = document.createRange();
            range.selectNodeContents(/** @type {HTMLElement} */ (document.getElementById('leaveNoticeGo')));
            return { need: card.scrollHeight, has: card.clientHeight, lines: new Set([...range.getClientRects()].map(r => Math.round(r.top))).size };
        });
        expect(fit.need).toBeLessThanOrEqual(fit.has + 1);
        expect(fit.lines).toBe(1);
    });
}

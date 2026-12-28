// @ts-check
/**
 * admin-undo.spec.js — Undo after a save or a delete on Admin (admin-undo.js), pressed on the real page: what is
 * written, what the page then says, and the times it must not happen. The rules alone: test/admin-undo.test.mjs.
 */
import { test, expect } from './fixtures.js';
import { seedMemberSession, seedMember, waitForReadsToLand } from './helpers.js';

const NAME = 'G. Miller', DAY = '2027-01-12', ID = `m_${DAY}_G.%20Miller`;
const LEAVE = ['2027-02-09', '2027-02-10', '2027-02-11'];
/** A day the Undo must put back with what nobody sees: a swapped-in working day, out of last year's allowance. */
const SEED = [{ id: 'old', date: DAY, type: 'annual_leave', value: 'AL', replacedType: 'shift', leaveYear: 2026 }, ...LEAVE.map(date => ({ id: date, date, type: 'annual_leave', value: 'AL' }))]
    .map(r => ({ memberName: NAME, note: '', source: 'manual', ...r }));

/** @param {import('@playwright/test').Page} page */
async function open(page) {
    await page.clock.setFixedTime(new Date(2027, 0, 11, 9, 0));
    await page.addInitScript((docs) => { /** @type {any} */ (window).__E2E = { docs, authUser: true, writesLand: true }; }, SEED);
    await seedMemberSession(page, NAME);
    await seedMember(page, NAME);
    await page.goto('/admin.html');
    await page.locator('.day-row').first().waitFor();
    await waitForReadsToLand(page);
}
/** Set the day to Absent and save it. @param {import('@playwright/test').Page} page */
async function saveAbsent(page) {
    await page.locator(`#day-cb-${DAY}`).check({ force: true });
    await page.locator(`.day-row[data-date="${DAY}"] .pill-sick`).click();
    await page.locator('#stagedSaveBtn, #saveBtn').filter({ visible: true }).first().click();
    await expect(page.locator('#formFeedback')).toContainText('1 change saved');
}
const undo = (/** @type {import('@playwright/test').Page} */ page, line = '#formFeedback') => page.locator(`${line} button`, { hasText: 'Undo' });
/** An Undo is deaf for its first second (admin-undo.js), so a test waits as a reader does. @param {import('@playwright/test').Locator} b */
const press = async (b) => { await b.page().waitForTimeout(1050); await b.click(); };
const last = (/** @type {import('@playwright/test').Page} */ page) => page.evaluate(() => {
    const w = /** @type {any} */ (window).__E2E, s = w.setWrites?.at(-1);
    return s && { id: s.path.split('/').pop(), type: s.data.type, value: s.data.value, replacedType: s.data.replacedType ?? null, leaveYear: s.data.leaveYear ?? null, sets: w.setWrites.length };
});
/** What the server holds for the saved day when the Undo asks. @param {import('@playwright/test').Page} page @param {object} now */
const serverHolds = (page, now) => page.evaluate(([id, date, memberName, row]) => { /** @type {any} */ (window).__E2E.txDocs = [Object.assign({ id, date, memberName, note: '', source: 'manual' }, row)]; }, /** @type {[string, string, string, object]} */ ([ID, DAY, NAME, now]));

test('Undo puts a changed day back whole: the swapped-in shift and the year its leave came from go with it', async ({ page }) => {
    await open(page);
    await saveAbsent(page);
    await press(undo(page));
    await expect(page.locator('#formFeedback')).toContainText('Undone: 12 January 2027 shows Annual Leave again for G. Miller');
    expect(await last(page)).toEqual({ id: ID, type: 'annual_leave', value: 'AL', replacedType: 'shift', leaveYear: 2026, sets: 2 });
    await expect(page.locator(`.day-row[data-date="${DAY}"] .pill-annual_leave`)).toHaveClass(/active|selected/);
    await expect(undo(page), 'an Undo is not undone').toHaveCount(0);
});

test('the second tap of a double tap on Save does not undo the save', async ({ page }) => {
    await open(page);
    await saveAbsent(page);
    await page.evaluate(() => [...document.querySelectorAll('button')].filter(b => b.textContent === 'Undo').forEach(b => b.click()));
    await page.waitForTimeout(300);
    expect((await last(page))?.sets).toBe(1);
    await expect(undo(page)).toBeVisible();
});

for (const [who, now] of /** @type {[string, object][]} */ ([['another change', { type: 'rdw', value: '07:00-15:00', changedBy: 'A. Example' }],
    ['the very same change, saved by a colleague', { type: 'sick', value: 'SICK', replacedType: 'shift', changedBy: 'A. Example' }]])) {
    test(`Undo never goes over ${who}`, async ({ page }) => {
        await open(page);
        await saveAbsent(page);
        await serverHolds(page, now);
        await press(undo(page));
        await expect(page.locator('#formFeedback')).toContainText('Tue 12 Jan has been changed since, so nothing was undone');
        expect((await last(page))?.sets).toBe(1);
        await expect(undo(page)).toHaveCount(0);
    });
}

test('an answer lost on the way back keeps the button, and the second press finds it done rather than refusing', async ({ page }) => {
    await open(page);
    await saveAbsent(page);
    await page.evaluate(() => { /** @type {any} */ (window).__E2E.txLoseAnswer = 'deadline-exceeded'; });
    await press(undo(page));
    await expect(page.locator('#formFeedback')).toContainText('Couldn’t undo');
    await press(undo(page));
    await expect(page.locator('#formFeedback')).toContainText('Undone: 12 January 2027');
    expect((await last(page))?.sets).toBe(2);
});

test('a deleted leave booking comes back in one press, and a later save takes the older Undo away', async ({ page }) => {
    await open(page);
    await saveAbsent(page);
    await page.locator('#alToggleHeader').click();
    await page.locator('#alBookedToggle').click();
    const bin = page.locator('#alBookedBox button[aria-label*="elete"]').first();
    await bin.click();
    await page.waitForTimeout(700);   // two-tap.js: the same gesture's second tap is not an answer
    await bin.click();
    await expect(page.locator('#alFeedback')).toContainText('Deleted 3 days of Annual Leave');
    await expect(undo(page), 'only the LAST change can be undone').toHaveCount(0);
    await press(undo(page, '#alFeedback'));
    await expect(page.locator('#alFeedback')).toContainText('Undone: 3 days put back for G. Miller');
    const back = await page.evaluate(() => /** @type {any} */ (window).__E2E.setWrites.slice(-3).map((/** @type {any} */ w) => [w.data.date, w.data.type]));
    expect(back).toEqual(LEAVE.map(d => [d, 'annual_leave']));
});

// @ts-check
// @lane e2e
/**
 * time-zone.spec.js — a phone set to another time zone shows London's day: every shift and payday here is London's
 * (date-format.js → londonNow). date-format.test.mjs holds the sum itself.
 */
import { test, expect } from './fixtures.js';
import { seedCalendarMember, seedMember, seedMemberSession } from './helpers.js';

const PHONES = [['Australia/Sydney', 'ten or eleven hours ahead'], ['America/Los_Angeles', 'eight hours behind']];
for (const [timezoneId, where] of PHONES) test.describe(`a phone ${where} of London`, () => {
    test.use({ timezoneId });

    test('the Calendar marks London’s day, in its month', async ({ page }) => {
        // 23:00 on 31 January at Marylebone is already February in Sydney; 01:00 on the 1st is still January in Los Angeles.
        const ahead = timezoneId.startsWith('Australia');
        await page.clock.setFixedTime(new Date(ahead ? '2027-01-31T23:00:00Z' : '2027-02-01T01:00:00Z'));
        await seedCalendarMember(page);
        await page.goto('/index.html');
        await expect(page.locator('#calendarDisplay .today')).toHaveAccessibleName(ahead ? /31 — .*Today — January 2027/ : / 1 — .*Today — February 2027/);
    });

    test('Pay moves to the next payslip at midday in London on payday', async ({ page }) => {
        await seedMember(page, 'G. Miller');
        await seedMemberSession(page, 'G. Miller');
        /** @param {string} at */
        const opensOn = async (at) => { await page.clock.setFixedTime(new Date(at)); await page.goto('/paycalc.html'); await expect(page.locator('#netDisplay')).toHaveText(/£\d/); return page.locator('#periodSelect option:checked').textContent(); };
        expect(await opensOn('2027-01-15T11:30:00Z')).toMatch(/15 Jan/);
        expect(await opensOn('2027-01-15T12:30:00Z')).not.toMatch(/15 Jan/);
    });
});

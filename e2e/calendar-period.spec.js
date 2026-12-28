/**
 * calendar-period.spec.js — "Your Period in Numbers" (calendar-period-sheet.js): the day panel's way in, what may be
 * shown and when, and the way out. The sums are calendar-period-numbers.test.mjs's; here the ORACLE IS THE GRID, read
 * cell by cell, because the promise is that the numbers count what the Calendar draws.
 *
 * Invented members only, and one clock: Tuesday 24 November 2026, four days after a payday whose cut-off was the 14th.
 */
import { test, expect, withInventedMember } from './fixtures.js';
import { collectFatalErrors, clippedText, isTouchProject, jumpToMonth, panelAtRest, scaleText, seedCalendarMember, seedMemberSession, tooWide, waitForReadsToLand } from './helpers.js';

const NAME = 'Q. Example';
const DAY = { payday: '2026-11-20', cutoff: '2026-11-14', plain: '2026-11-19' };
const rec = (/** @type {string} */ date, /** @type {string} */ type, /** @type {string} */ value, memberName = NAME) => ({ id: `${memberName}${date}`, memberName, date, type, value, note: '', source: 'manual' });
/** A change of every kind on each of the two payslips' dates, and two records that must never be counted. */
const DOCS = [
    rec('2026-10-20', 'annual_leave', 'AL'), rec('2026-10-22', 'shift', '22:00-06:30'), rec('2026-10-25', 'rdw', '08:00-16:30'), rec('2026-10-28', 'spare_shift', 'SPARE'),
    rec('2026-11-03', 'other', 'TRG'), rec('2026-11-10', 'sick', 'SICK'), rec('2026-11-17', 'annual_leave', 'AL'), rec('2026-11-30', 'shift', '05:30-13:00'),
    rec('2026-10-21', 'annual_leave', 'AL', 'R. Someone'), rec('2026-07-14', 'annual_leave', 'AL'),
];

/** The Calendar, open on the member's own month. @param {import('@playwright/test').Page} page @param {{ docs?: any[], row?: any, first?: string }} [o]  `first`: a page to have come from */
async function calendar(page, { docs = DOCS, row = {}, first = '' } = {}) {
    await page.clock.setFixedTime(new Date(2026, 10, 24, 9, 0));
    await withInventedMember(page, { name: NAME, currentWeek: 3, ...row });
    await seedCalendarMember(page, NAME);
    await seedMemberSession(page, NAME);
    await page.addInitScript(e => { const w = /** @type {any} */ (window); w.__E2E = Object.assign(w.__E2E || {}, e); }, { docs });
    if (first) await page.goto(first);
    await page.goto('/');
    await expect(page.locator('.calendar-day').first()).toBeVisible();
}
const cell = (/** @type {import('@playwright/test').Page} */ page, /** @type {string} */ iso) => page.locator(`#calendarDisplay > .calendar-container:not(.carousel-panel) .calendar-day:not(.other-month)[data-detail-iso="${iso}"]`);
/** Straight to February 2027, so its payday's January has never been read. @param {import('@playwright/test').Page} page */
async function toFebruary(page) {
    await jumpToMonth(page, 'February', 2027);
    await expect(cell(page, '2027-02-12')).toBeVisible();
    await waitForReadsToLand(page);
}
/** Tap a day, then its way in. @param {import('@playwright/test').Page} page @param {string} [iso] */
async function openPeriod(page, iso = DAY.payday) {
    await cell(page, iso).click();
    await page.locator('#dayDetailPeriodBtn').click();
    await expect(page.locator('#periodSheet')).toHaveClass(/\bopen\b/);
    await panelAtRest(page.locator('#periodSheetContent'));
}
const tab = (/** @type {import('@playwright/test').Page} */ page, /** @type {string} */ words) => page.locator('.pn-tab', { hasText: words });
const tiles = (/** @type {import('@playwright/test').Page} */ page) => page.locator('#periodSheetCounts > li').evaluateAll(lis => Object.fromEntries(lis.map(li =>
    [/** @type {RegExpMatchArray} */ (li.className.match(/pn-k--(\w+)/))[1], Number(li.querySelector('.pn-n')?.textContent)])));
const setFlags = (/** @type {import('@playwright/test').Page} */ page, /** @type {any} */ flags) => page.evaluate(f => { Object.assign(/** @type {any} */ (window).__E2E, f); }, flags);

/**
 * What the grid draws from `from` to `to`, read off its own cells month by month: each day's colour class, and the hours of
 * every day the grid says was worked with times.
 * @param {import('@playwright/test').Page} page @param {string} from @param {string} to  the later month is the one on screen
 */
async function gridSays(page, from, to) {
    /** @type {Record<string, number>} */ const kinds = {};
    let mins = 0, days = 0;
    const read = async () => {
        for (const c of await page.locator('#calendarDisplay > .calendar-container:not(.carousel-panel) .calendar-day:not(.other-month)').evaluateAll(els => els.map(e => ({
            iso: /** @type {HTMLElement} */ (e).dataset.detailIso ?? '', cls: e.className, times: /** @type {HTMLElement} */ (e).dataset.detailWorkedTimes ?? '' })))) {
            if (c.iso < from || c.iso > to) continue;
            const kind = c.cls.match(/\b(early|late|night|rdw|spare|other|al|rest|sick)-(?:shift|day)\b/)?.[1] ?? 'rest';
            kinds[kind] = (kinds[kind] ?? 0) + 1;
            const t = c.times.match(/(\d\d):(\d\d)-(\d\d):(\d\d)/);
            if (t) { const [, a, b, x, y] = t.map(Number); mins += (x * 60 + y - a * 60 - b + 1440) % 1440; days++; }
        }
    };
    await read();
    await page.locator('#prevMonth').click();
    await expect(cell(page, from)).toBeVisible();
    await read();
    await page.locator('#nextMonth').click();
    await expect(cell(page, to)).toBeVisible();
    return { kinds, hours: `${Math.floor(mins / 60)}h${mins % 60 ? ` ${mins % 60}m` : ''}`, days };
}

test('period in numbers: offered on your own payday and cut-off, and counts what the grid draws on that payslip’s dates', async ({ page }) => {
    const errors = collectFatalErrors(page);
    await calendar(page);
    await waitForReadsToLand(page);
    const grid = await gridSays(page, '2026-10-18', '2026-11-14');
    expect(Object.keys(grid.kinds).length, 'premise: the dates hold many kinds of day').toBeGreaterThan(6);

    await cell(page, DAY.plain).click();
    await expect(page.locator('#dayDetailLightbox')).toHaveClass(/\bopen\b/);
    await expect(page.locator('#dayDetailPeriodBtn'), 'an ordinary day has no payslip of its own').toBeHidden();
    await page.locator('#dayDetailClose').click();

    for (const iso of [DAY.payday, DAY.cutoff]) {
        await openPeriod(page, iso);
        await expect(page.locator('#periodSheetDates')).toHaveText('18 Oct – 14 Nov, paid Fri 20 Nov');
        await expect(page.locator('#periodSheetHours'), `opened from ${iso}`).toHaveText(grid.hours);
        await expect(page.locator('#periodSheetAcross')).toHaveText(`over ${grid.days} days`);
        expect(await tiles(page)).toEqual(grid.kinds);
        await expect(page.locator('#periodSheetLabel')).toHaveText('Hours worked');
        await expect(page.locator('#periodSheetUntimed')).toHaveText(`Not in the hours: ${grid.kinds.spare} Spare days and 1 Training day, which have no times on the calendar.`);
        await expect(page.locator('#periodSheetRows > tr')).toHaveCount(4);
        await page.locator('#periodSheetClose').click();
        await expect(page.locator('#periodSheet')).not.toHaveClass(/\bopen\b/);
        await expect(cell(page, iso), 'the keyboard is back on the day').toBeFocused();
    }
    expect(errors).toHaveLength(0);
});

test('period in numbers: the payslip being worked now stands beside the last one paid, and says what is behind you', async ({ page }) => {
    await calendar(page);
    await waitForReadsToLand(page);
    await openPeriod(page);
    await expect(page.locator('.pn-tab')).toHaveText(['Paid 20 Nov', 'Paid 18 Dec', 'Year to Date']);
    await expect(tab(page, '20 Nov')).toHaveAttribute('aria-pressed', 'true');
    await tab(page, '18 Dec').click();
    await expect(page.locator('#periodSheetDates')).toHaveText('15 Nov – 12 Dec, paid Fri 18 Dec');
    await expect(page.locator('#periodSheetLabel')).toHaveText('Hours worked, and to come');
    await expect(page.locator('#periodSheetSoFar')).toContainText('Up to yesterday:');
    await expect(page.locator('#periodSheetRows > tr', { hasText: 'This week' })).toContainText('22 – 28 Nov');
    expect(Object.values(await tiles(page)).reduce((a, b) => a + b), 'every day once').toBe(28);
    // Its pay link follows the tab, and leaves nothing to press Back through but the Calendar.
    await page.locator('#periodSheetPay').click();
    await page.waitForURL(/paycalc\.html\?payday=2026-12-18$/);
    await page.goBack();
    await expect(page.locator('.calendar-day').first()).toBeVisible();
    await expect(page.locator('#periodSheet.open'), 'the sheet is not still up').toHaveCount(0);
});

test('period in numbers: the tax year asks for this member’s records alone, and refuses an answer from this device', async ({ page }) => {
    await calendar(page);
    await waitForReadsToLand(page);
    await openPeriod(page);
    await setFlags(page, { docsFromCache: true });
    await tab(page, 'Year to Date').click();
    await expect(page.locator('#periodSheetFailed')).toContainText('Couldn’t load your leave, absences and shift changes');
    await expect(page.locator('#periodSheetBody'), 'no number is given for a year nobody has read').toBeHidden();
    await setFlags(page, { docsFromCache: false, docReadLog: [] });
    await page.locator('#periodSheetRetry').click();
    await expect(page.locator('#periodSheetRows > tr')).toHaveCount(9);
    await expect(page.locator('#periodSheetFailed')).toBeEmpty();
    await expect(tab(page, 'Year to Date'), 'the button has gone, and the keyboard is on its tab').toBeFocused();
    expect(await page.evaluate(() => /** @type {any} */ (window).__E2E.docReadLog)).toEqual([{ collection: 'overrides',
        wheres: [['memberName', '==', NAME], ['date', '>=', '2026-03-08'], ['date', '<=', '2026-11-14']] }]);
    await expect(page.locator('#periodSheetDates')).toHaveText('8 Mar – 14 Nov 2026, 9 payslips');
    await expect(page.locator('#periodSheetRows > tr').last()).toContainText('Paid 20 Nov');
    // July's leave is inside the year and outside every month the Calendar holds; the colleague's is not counted.
    expect((await tiles(page)).al).toBe(2);
    // One member's year is not a month (CALENDAR_DATA.md 16): July is still unread to the Calendar.
    expect(await page.evaluate(async () => (await import('/calendar-overrides.js')).rosterOverridesCache.has('Q. Example|2026-07-14'))).toBe(false);
});

test('period in numbers: nothing is added up from a month nobody has read, and a failed one offers Try again', async ({ page }) => {
    // February's payday: 10 January to 6 February. January's read fails on the way there; February's does not.
    await calendar(page);
    await waitForReadsToLand(page);
    await page.locator('#nextMonth').click();
    await expect(cell(page, '2026-12-18')).toBeVisible();
    await setFlags(page, { failGetDocs: true });
    await page.locator('#nextMonth').click();
    await expect(page.locator('.calendar-pending-retry')).toBeVisible();
    await setFlags(page, { failGetDocs: false });
    await page.locator('#nextMonth').click();
    await expect(cell(page, '2027-02-12')).toBeVisible();
    await waitForReadsToLand(page);

    await setFlags(page, { docsHeld: true });
    await openPeriod(page, '2027-02-12');
    const body = page.locator('#periodSheetBody');
    await expect(body).toHaveAttribute('aria-busy', 'true');
    await expect(page.locator('#periodSheetLabel')).toHaveText('Adding up your days…');
    await expect(page.locator('#periodSheetFigures'), 'the ghosts are not read out').toHaveAttribute('aria-hidden', 'true');
    await expect(page.locator('#periodSheetHoursSaid')).toBeEmpty();
    expect(await page.locator('#periodSheetHours').evaluate(e => getComputedStyle(e).color), 'nor shown').toBe('rgba(0, 0, 0, 0)');
    await setFlags(page, { heldFailWith: 'unavailable', docsHeld: false });
    await expect(page.locator('#periodSheetRetry')).toBeVisible();
    await expect(body).toBeHidden();
    await setFlags(page, { heldFailWith: null });
    await page.locator('#periodSheetRetry').click();
    await expect(body).toHaveAttribute('aria-busy', 'false');
    await expect(page.locator('#periodSheetLabel')).toHaveText('Hours to come');
    await expect(page.locator('#periodSheetSoFar')).toBeHidden();
});

test('period in numbers: a month that fails is asked for once, and again only by a press', async ({ page }) => {
    await calendar(page);
    await waitForReadsToLand(page);
    await toFebruary(page);
    await setFlags(page, { failGetDocs: true, docReadLog: [] });
    const asked = () => page.evaluate(() => /** @type {any} */ (window).__E2E.docReadLog.length);
    await openPeriod(page, '2027-02-12');
    await expect(page.locator('#periodSheetRetry')).toBeVisible();
    await waitForReadsToLand(page);
    expect(await asked(), 'the grid’s redraw asked for the failed month again').toBe(1);
    await page.locator('#periodSheetRetry').click();
    await expect.poll(asked).toBe(2);
    await expect(page.locator('#periodSheetRetry')).toBeVisible();
    await setFlags(page, { failGetDocs: false });
    await page.locator('#periodSheetRetry').click();
    await expect(page.locator('#periodSheetHours')).not.toBeEmpty();
    await expect(page.locator('#periodSheetRetry')).toBeHidden();
});

test('period in numbers: while Try again is out, the payslip beside it waits too, and never says the read failed', async ({ page }) => {
    // Both payslips have days in January. Pressing the other one joined January's read and called it over at once.
    await calendar(page);
    await waitForReadsToLand(page);
    await toFebruary(page);
    await setFlags(page, { failGetDocs: true });
    await openPeriod(page, '2027-02-12');
    await expect(page.locator('#periodSheetRetry')).toBeVisible();
    await waitForReadsToLand(page);
    await setFlags(page, { failGetDocs: false, docsHeld: true });
    await page.locator('#periodSheetRetry').click();
    const body = page.locator('#periodSheetBody');
    await expect(body).toHaveAttribute('aria-busy', 'true');
    await tab(page, 'Paid 15 Jan').click();
    await expect(tab(page, 'Paid 15 Jan')).toHaveAttribute('aria-pressed', 'true');
    await page.waitForTimeout(100);
    await expect(page.locator('#periodSheetRetry'), 'the answer is still on its way').toBeHidden();
    await expect(page.locator('#periodSheetLabel')).toHaveText('Adding up your days…');
    await setFlags(page, { docsHeld: false });
    await expect(body).toHaveAttribute('aria-busy', 'false');
});

test('period in numbers: a month the Calendar lets go of behind the open sheet is asked for again', async ({ page }) => {
    // Coming back to the app after a day does this to every month held, and the grid asks only for the months it draws.
    await calendar(page);
    await waitForReadsToLand(page);
    await openPeriod(page);
    await setFlags(page, { docReadLog: [] });
    await page.evaluate(async () => {
        (await import('/calendar-overrides.js')).clearFetchedMonth('2026-10');
        const grid = /** @type {HTMLElement} */ (document.getElementById('calendarDisplay'));
        grid.append(document.createElement('i')); grid.lastElementChild?.remove();   // a redraw
    });
    await expect.poll(() => page.evaluate(() => /** @type {any} */ (window).__E2E.docReadLog.length)).toBe(1);
});

test('period in numbers: a saved copy says so, and says it is checking while a check is out', async ({ page }) => {
    await calendar(page);
    await waitForReadsToLand(page);
    await page.evaluate(async () => { const s = await import('/calendar-data-state.js'); s.noteCheckFailed(['2026-11']); s.noteKnowledge('2026-11', 'cached'); });
    await openPeriod(page);
    const note = page.locator('#periodSheetStale');
    await expect(note).toContainText('Saved copy — couldn’t check for changes');
    await expect(page.locator('#periodSheetHours'), 'the last known numbers stay').not.toBeEmpty();
    await setFlags(page, { docsHeld: true });
    await page.locator('#periodSheetStaleRetry').click();
    await expect(note).toHaveText(/Saved copy — checking for changes…/);
    await expect(page.locator('#periodSheetStaleRetry')).toBeHidden();
    await setFlags(page, { docsHeld: false });
    await expect(note).toBeHidden();
    await expect(page.locator('#calendarDisplay > .calendar-container:not(.carousel-panel)'), 'and the grid behind has it too').toHaveAttribute('data-override-state', 'render');
});

test('period in numbers: a change that lands behind the open sheet is counted, and a lost sign-in closes it', async ({ page }) => {
    await calendar(page);
    await waitForReadsToLand(page);
    await openPeriod(page);
    const before = await tiles(page);
    await setFlags(page, { docs: [...DOCS, rec('2026-11-05', 'annual_leave', 'AL')] });
    await page.evaluate(async () => { const o = await import('/calendar-overrides.js'); o.clearFetchedMonth('2026-11'); });
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await page.evaluate(async () => { const o = await import('/calendar-overrides.js'); await o.ensureOverridesCached(2026, 10, () => document.getElementById('calendarDisplay')?.append(document.createComment('redrawn'))); });
    await expect.poll(async () => (await tiles(page)).al).toBe(before.al + 1);

    await page.evaluate(async () => { (await import('/calendar-access-state.js')).setCalendarAccess(false); });
    await expect(page.locator('#periodSheet')).not.toHaveClass(/\bopen\b/);
});

test('period in numbers: a month read while the sheet is open still gives the keyboard its day back', async ({ page }) => {
    await calendar(page);
    await waitForReadsToLand(page);
    await toFebruary(page);
    const was = await cell(page, '2027-02-12').elementHandle();
    await openPeriod(page, '2027-02-12');
    await expect(page.locator('#periodSheetBody')).toHaveAttribute('aria-busy', 'false');
    await waitForReadsToLand(page);
    expect(await was?.evaluate(e => e.isConnected), 'premise: the read rebuilt the grid').toBe(false);
    await page.keyboard.press('Escape');
    await expect(page.locator('#periodSheet')).not.toHaveClass(/\bopen\b/);
    await expect(cell(page, '2027-02-12')).toBeFocused();
});

test('period in numbers: the year counts a month as the Calendar draws it, so its row and the payslip’s own tab agree', async ({ page }) => {
    // A change saved elsewhere after the Calendar read its months: the year's own, later read has it and the grid does not.
    await calendar(page);
    await waitForReadsToLand(page);
    await openPeriod(page);
    const slip = async () => { await tab(page, '20 Nov').click(); return page.locator('#periodSheetHours').textContent(); };
    const year = async () => { await tab(page, 'Year to Date').click(); await expect(page.locator('#periodSheetBody')).toHaveAttribute('aria-busy', 'false'); return page.locator('#periodSheetRows > tr').last().locator('td').last().textContent(); };
    const before = await slip();
    await setFlags(page, { docs: [...DOCS, ...['04', '05', '06', '09', '11', '12', '13'].map(d => rec(`2026-11-${d}`, 'annual_leave', 'AL'))] });
    expect(await year(), 'the year’s row, read later').toBe(before);
    // …and when the Calendar has it, both do, with no second read of the year.
    await page.evaluate(async () => {
        const o = await import('/calendar-overrides.js'); o.clearFetchedMonth('2026-11');
        await o.ensureOverridesCached(2026, 10, () => document.getElementById('calendarDisplay')?.append(document.createComment('redrawn')));
    });
    await expect.poll(year).not.toBe(before);
    expect(await slip()).toBe(await year());
});

test('period in numbers: a tax year that ends in March says both its years', async ({ page }) => {
    await calendar(page);
    await waitForReadsToLand(page);
    await page.evaluate(async ({ name }) => {
        const [{ openPeriodSheet }, { teamMembers }] = await Promise.all([import('/calendar-period-sheet.js'), import('/roster-data.js')]);
        openPeriodSheet({ payday: '2027-03-12', member: /** @type {any} */ (teamMembers.find(m => m.name === name)) });
    }, { name: NAME });
    await tab(page, 'Year to Date').click();
    await expect(page.locator('#periodSheetDates')).toHaveText('8 Mar 2026 – 6 Mar 2027, 13 payslips');
});

test('period in numbers: a week with no times says so, not "0 days, 0h"', async ({ page }) => {
    await calendar(page, { docs: ['2026-10-18', '2026-10-19', '2026-10-20', '2026-10-21', '2026-10-22', '2026-10-23', '2026-10-24'].map(d => rec(d, 'spare_shift', 'SPARE')) });
    await waitForReadsToLand(page);
    await openPeriod(page);
    await expect(page.locator('#periodSheetRows > tr').first().locator('td')).toHaveText(['–', 'No times']);
    await expect(page.locator('#periodSheetRows > tr').last().locator('td').last()).toHaveText(/\dh/);
});

test('period in numbers: its file is fetched as the panel offers it, and late, never opens over another day', async ({ page }) => {
    let asked = 0;
    /** @type {() => void} */ let release = () => {};
    const held = new Promise(r => { release = () => r(undefined); });
    await page.route('**/calendar-period-sheet.js', async r => { asked++; await held; await r.continue(); });
    await calendar(page);
    await cell(page, DAY.plain).click();
    await expect(page.locator('#dayDetailLightbox')).toHaveClass(/\bopen\b/);
    expect(asked, 'a day that does not offer it').toBe(0);
    await page.locator('#dayDetailClose').click();
    await cell(page, DAY.payday).click();
    await expect.poll(() => asked, 'fetched before the tap').toBe(1);
    await page.locator('#dayDetailPeriodBtn').click();
    await expect(page.locator('#dayDetailLightbox')).not.toHaveClass(/\bvisible\b/);
    await cell(page, DAY.plain).click();
    await expect(page.locator('#dayDetailLightbox')).toHaveClass(/\bopen\b/);
    release();
    await page.evaluate(() => import('/calendar-period-sheet.js').then(() => new Promise(r => setTimeout(r, 200))));
    await expect(page.locator('#periodSheet.visible'), 'it opened over the day being read').toHaveCount(0);
});

test('period in numbers: one Back closes the sheet onto the Calendar, and the next leaves it', async ({ page }) => {
    await calendar(page, { first: '/railcard-guide.html' });
    await openPeriod(page);
    await page.goBack();
    await expect(page.locator('#periodSheet')).not.toHaveClass(/\bopen\b/);
    await expect(page.locator('#dayDetailLightbox'), 'the day panel does not come back').not.toHaveClass(/\bopen\b/);
    await expect(page).toHaveURL(/\/$/);
    await page.goBack();
    await expect(page).toHaveURL(/railcard-guide/);
});

test('period in numbers: a joiner’s payslip from before they started says so, and offers no tax year', async ({ page }) => {
    await calendar(page, { row: { startDate: new Date(2026, 10, 16) } });
    await waitForReadsToLand(page);
    await openPeriod(page);
    await expect(page.locator('#periodSheetEmpty')).toBeVisible();
    await expect(page.locator('#periodSheetBody')).toBeHidden();
    await expect(page.locator('.pn-tab')).toHaveText(['Paid 20 Nov', 'Paid 18 Dec']);
    await tab(page, '18 Dec').click();
    await expect(page.locator('#periodSheetEmpty')).toBeHidden();
    expect(Object.values(await tiles(page)).reduce((a, b) => a + b), 'from the 16th').toBe(27);
});

test('period in numbers: when its file cannot be fetched, the tap is answered', async ({ page }) => {
    await calendar(page);
    await page.route('**/calendar-period-sheet.js', r => r.abort());
    await cell(page, DAY.payday).click();
    await page.locator('#dayDetailPeriodBtn').click();
    await expect(page.locator('.lb-overlay.open .dialog-title')).toHaveText('Couldn’t open that');
});

for (const [width, height, k] of /** @type {const} */ ([[360, 780, 1], [360, 780, 1.3], [360, 780, 2], [320, 568, 1], [780, 360, 1], [1280, 650, 1]])) {
    test(`period in numbers: whole at ${width}×${height}, text ×${k}`, async ({ page }, info) => {
        await page.setViewportSize({ width, height });
        await calendar(page);
        await waitForReadsToLand(page);
        await openPeriod(page);
        const sheet = page.locator('#periodSheetContent');
        for (const words of ['20 Nov', '18 Dec', 'Year to Date']) {
            await tab(page, words).click();
            await expect(page.locator('#periodSheetBody')).toHaveAttribute('aria-busy', 'false');
            // Each tab draws its figures afresh, at the page's own size: scaled again from there.
            await page.evaluate(() => { for (const e of document.querySelectorAll('[style*="font-size"]')) /** @type {HTMLElement} */ (e).style.fontSize = ''; });
            await scaleText(page, k);
            expect(await sheet.evaluate(e => e.scrollWidth - e.clientWidth), `${words}: runs off the side`).toBeLessThanOrEqual(0);
            // At twice the size the tax year's table may still scroll inside its own border, by a letter; nothing else moves sideways.
            expect(await page.locator('.pn-tablewrap').evaluate(e => e.scrollWidth - e.clientWidth), `${words}: the hours are cut off`).toBeLessThanOrEqual(k === 2 && words === 'Year to Date' ? 16 : 0);
            expect(await clippedText(page, '#periodSheetContent'), `${words}: cut words`).toEqual([]);
        }
        expect(await tooWide(page)).toEqual([]);
        await page.locator('#periodSheetPay').scrollIntoViewIfNeeded();
        await expect(page.locator('#periodSheetPay')).toBeInViewport({ ratio: 1 });
        await expect(page.locator('#periodSheetClose')).toBeInViewport({ ratio: 1 });
        if (!isTouchProject(info)) return;
        for (const b of await page.locator('.pn-tab').all()) {
            const h = await b.evaluate(e => e.getBoundingClientRect().height - 2 * parseFloat(getComputedStyle(e, '::before').top));
            expect(h, 'a thumb’s 44px').toBeGreaterThanOrEqual(44);
        }
    });
}

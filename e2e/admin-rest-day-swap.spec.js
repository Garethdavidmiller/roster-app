/**
 * admin-rest-day-swap.spec.js — Admin (admin.html): leave on a rest day — the AL card's range skips it,
 * and the week grid warns that it uses a leave day and saves it only once the warning is accepted.
 *
 * Split by feature out of admin.spec.js on 25 Nov 2026; what more than one admin-*.spec.js file needs is in
 * admin-helpers.js. Until 30 Nov 2026 both surfaces ASKED "was it a swapped working day?" and refused to save
 * unanswered (v23.75). The owner replaced the question that day: "The multi-day annual leave pickers should
 * continue to skip rest days", and "if annual leave is manually selected on a rest day it should give you a
 * warning of that and if you accept the warning it should count" (DECISIONS.md → "Leave on a rest day").
 */
import { test, expect } from './fixtures.js';
import { clickInView, waitForReadsToLand } from './helpers.js';
import { CONFIG, getBaseShift } from '../roster-data.js';
import { isRestShift } from '../override-utils.js';
import { parseISODate } from '../date-format.js';
import { fmtPeriodDate } from '../admin-period-dates.js';
import { inventedCea, serveInventedMember, openAdminOnThisWeek } from './admin-helpers.js';

// AN INVENTED MEMBER, ON A PINNED DAY (test audit, 24 Dec 2026). These tests took the first real colleague with a
// suitable day in whatever week the suite ran: a colleague's name printed beside leave and absence, and a different
// week tested every day. The page opens on Thursday 27 August 2026 (openAdminOnThisWeek) — no bank holiday, nowhere
// near Christmas or a year's end — and each day is still FOUND from the roster, on whichever week of the main line has it.

/** A day on a named shift — never a rest day, never Spare, which has rules of its own. @param {string} base */
const isTimed = (base) => /^\d\d:\d\d-/.test(base);

/** The first invented main-line CEA and date, of `dates`, that `fits`. @param {string[]} dates
 *  @param {(base: (iso: string) => string, iso: string) => boolean} fits */
function findDay(dates, fits) {
    for (let w = 1; w <= CONFIG.MAIN_ROSTER_WEEKS; w++) {
        const who = inventedCea(w);
        const date = dates.find(iso => fits(d => String(getBaseShift(who, parseISODate(d))), iso));
        if (date) return { who, date };
    }
    throw new Error('premise: no week of the main line has the day this test needs');
}

/** Monday to Saturday of the week the page opens on: never a Sunday, which has rules of its own. */
const WEEK = [24, 25, 26, 27, 28, 29].map(d => `2026-08-${d}`);
/** A member and a date in the displayed week: a base rest day, or a day on a named shift. @param {boolean} rest */
const dayInWeek = (rest) => findDay(WEEK, (base, iso) => (rest ? isRestShift(base(iso)) : isTimed(base(iso))));

/** The day after `iso`. @param {string} iso */
const next = (iso) => `${iso.slice(0, 8)}${String(Number(iso.slice(8)) + 1).padStart(2, '0')}`;
/** A working day followed by a rest day, Monday to Saturday, in September: one page on from the page's August. */
function workThenRest() {
    const weekdays = Array.from({ length: 28 }, (_, i) => `2026-09-${String(i + 1).padStart(2, '0')}`)
        .filter(iso => parseISODate(iso).getDay() !== 0 && parseISODate(next(iso)).getDay() !== 0);
    const { who, date } = findDay(weekdays, (base, iso) => isTimed(base(iso)) && isRestShift(base(next(iso))));
    return { who, work: date, rest: next(date) };
}

/** Admin on this week as the admin (a real Firebase user, so a save can write), on `who`, with `docs` on record.
 *  @param {import('@playwright/test').Page} page @param {ReturnType<typeof inventedCea>} who @param {any[]} [docs] */
async function openAdminOn(page, who, docs = []) {
    await serveInventedMember(page, who);
    await page.addInitScript((rows) => {
        /** @type {any} */ (window).__E2E = { ...(/** @type {any} */ (window).__E2E || {}), docs: rows };
    }, docs);
    await openAdminOnThisWeek(page);
    await page.locator('#fieldMember').selectOption(who.name);
    await waitForReadsToLand(page, 'the member’s records never answered');
}

/** What a day of leave the page wrote must say. @param {ReturnType<typeof inventedCea>} who @param {string} date */
const leaveFor = (who, date) => ({ memberName: who.name, date, type: 'annual_leave', value: 'AL', changedBy: 'G. Miller' });

/** Every annual-leave payload written for `date` so far. */
const leaveWritten = async (/** @type {import('@playwright/test').Page} */ page, /** @type {string} */ date) =>
    (await page.evaluate(() => (/** @type {any} */ (window).__E2E?.batchWrites || [])))
        .filter((/** @type {any} */ w) => w.type === 'annual_leave' && w.date === date);

test('admin: AL across a rest day in a range skips it unasked, names it, and writes only the working day', async ({ page }) => {
    // OWNER, 30 Nov 2026: "The multi-day annual leave pickers should continue to skip rest days." The question the
    // card asked from v23.75 is gone — no block on Save — and the day is NAMED in the preview and the receipt, so a
    // save that leaves a day alone still says so. THE RANGE HOLDS A WORKING DAY AND A REST DAY, so Save has something
    // to record and only the rule can leave the rest day out.
    const p = workThenRest();
    await openAdminOn(page, p.who);
    await page.locator('#alToggleHeader').click();
    await expect(page.locator('#alRangePicker')).toBeVisible();
    await page.locator('#alRpNext').click();

    await page.locator(`#alRpGrid .rp-day[data-iso="${p.work}"]`).click();
    // BY KEYBOARD, and focus must survive it (whole-app review, Oct 2026): every pick rebuilds the grid.
    const restCell = page.locator(`#alRpGrid .rp-day[data-iso="${p.rest}"]`);
    await restCell.focus();
    await page.keyboard.press('Enter');
    await expect(restCell, 'the picked day keeps keyboard focus').toBeFocused();

    const preview = page.locator('#alPreview');
    await expect(preview).toContainText('1 day of Annual Leave');
    await expect(preview, 'the rest day is NAMED, with its weekday').toContainText(`1 rest day not counted, nothing recorded: ${fmtPeriodDate(p.rest)}`);
    await expect(preview.getByRole('button'), 'no question on the range card: nothing in the preview to answer').toHaveCount(0);
    await expect(page.locator('#alSaveBtn'), 'nothing to answer: Save is live').toBeEnabled();

    await clickInView(page.locator('#alSaveBtn'));
    await expect(page.locator('#alFeedback')).toContainText('rest day — no leave needed, nothing to record', { timeout: 10000 });
    expect(await leaveWritten(page, p.rest), 'nothing is written on the rest day').toHaveLength(0);
    expect(await leaveWritten(page, p.work), 'the working day is booked').toMatchObject([leaveFor(p.who, p.work)]);
});

test('admin: a range with no rest days asks nothing at all', async ({ page }) => {
    // No affected day, nothing said about rest days.
    const p = workThenRest();
    await openAdminOn(page, p.who);
    await page.locator('#alToggleHeader').click();
    await page.locator('#alRpNext').click();
    const cell = page.locator(`#alRpGrid .rp-day[data-iso="${p.work}"]`);
    await cell.click();
    await cell.click();

    // "1 day of Annual Leave", not "1 working day" (v23.79): the preview describes what the save will RECORD.
    await expect(page.locator('#alPreview')).toContainText('1 day of Annual Leave');
    await expect(page.locator('#alPreview'), 'nothing is skipped in a range with no rest days').not.toContainText('rest day');
    await expect(page.locator('#alSaveBtn'), 'an ordinary booking is unaffected').toBeEnabled();
});

test('admin: a rest day that ALREADY holds leave is skipped by a range and named as kept, not as clear (v23.93)', async ({ page }) => {
    // THE WIRING HALF of the receipt's kept-leave wording: the card's plan finds the record, and its receipt builder
    // words it — deleting the `keptLeave` argument at the call site leaves every unit test green. The record is the
    // LEGACY shape (annual leave on a base rest day, no `replacedType`), which costs nothing and is skipped.
    const p = workThenRest();
    await openAdminOn(page, p.who, [{ id: 'legacy-al', memberName: p.who.name, date: p.rest, type: 'annual_leave', value: 'AL', note: '', source: 'manual' }]);
    await page.locator('#alToggleHeader').click();
    await page.locator('#alRpNext').click();
    await page.locator(`#alRpGrid .rp-day[data-iso="${p.work}"]`).click();
    await page.locator(`#alRpGrid .rp-day[data-iso="${p.rest}"]`).click();
    await clickInView(page.locator('#alSaveBtn'));

    const feedback = page.locator('#alFeedback');
    await expect(feedback, 'the receipt must say the existing leave was left alone')
        .toContainText(/the leave already recorded here stays/, { timeout: 10000 });
    await expect(feedback, 'and must not use the wording for a day that is genuinely clear').not.toContainText('no leave needed');
    expect(await leaveWritten(page, p.rest), 'skipping never writes over, or removes, the leave').toHaveLength(0);
    const deletes = await page.evaluate(() => (/** @type {any} */ (window).__E2E?.batchDeletes || []));
    expect(deletes.filter((/** @type {string} */ d) => d.endsWith('legacy-al'))).toHaveLength(0);
});

test('admin: the week grid warns that leave on a rest day uses a leave day, and saves it only once accepted', async ({ page }) => {
    // OWNER, 30 Nov 2026: "if annual leave is manually selected on a rest day it should give you a warning of that
    // and if you accept the warning it should count." ONE answer, "Use a leave day"; an unaccepted warning is a day
    // not saved, refused by name — never written free, and never a silent default.
    const t = dayInWeek(true);
    await openAdminOn(page, t.who);
    const row = page.locator(`.day-row[data-date="${t.date}"]`);
    await expect(row).toHaveCount(1);

    const warn = row.locator('.col-al-swap');
    const accept = row.locator('.al-swap-btn');
    await expect(warn, 'nothing is said before a type is picked').toBeHidden();
    await clickInView(row.locator('.type-pill-btn[data-type="annual_leave"]'));
    await expect(warn, 'AL on a rest-day row warns').toBeVisible();
    await expect(warn).toContainText('This is a rest day on their base roster. Leave here uses a leave day.');
    await expect(accept).toHaveCount(1);
    await expect(accept).toHaveText('Use a leave day');
    await expect(accept, 'never pre-accepted').toHaveAttribute('aria-pressed', 'false');

    // Unaccepted → the save refuses THIS ROW by name, and writes nothing.
    await clickInView(page.locator('#saveBtn'));
    await expect(row).toHaveClass(/row-error/);
    await expect(page.locator('#formFeedback')).toContainText('this is a rest day — select “Use a leave day” to record leave on it');
    expect(await leaveWritten(page, t.date), 'an unaccepted warning writes nothing').toHaveLength(0);

    // Accepting, then switching away from AL, forgets the acceptance — it described a booking that no longer exists.
    await clickInView(accept);
    await expect(accept).toHaveAttribute('aria-pressed', 'true');
    await clickInView(accept);
    await expect(accept, 'pressed again, the acceptance is taken back').toHaveAttribute('aria-pressed', 'false');
    await clickInView(accept);
    await clickInView(row.locator('.type-pill-btn[data-type="rdw"]'));
    await expect(warn).toBeHidden();
    await clickInView(row.locator('.type-pill-btn[data-type="annual_leave"]'));
    await expect(accept, 'a stale acceptance must not survive a type change').toHaveAttribute('aria-pressed', 'false');

    // Accepted → written, and it COUNTS: `replacedType: 'shift'` is what makes the allowance charge it.
    await clickInView(accept);
    await clickInView(page.locator('#saveBtn'));
    await expect(page.locator('#formFeedback')).toContainText(`1 change saved for ${t.who.name}`, { timeout: 10000 });
    const written = await leaveWritten(page, t.date);
    expect(written, 'the accepted day is written').toMatchObject([leaveFor(t.who, t.date)]);
    expect(written[0].replacedType, 'and counts').toBe('shift');
    expect('swapped' in written[0], 'the instruction itself is never stored').toBe(false);
});

test('admin: leave over a rest day RECORDED on a working day is warned about too, and counts once accepted', async ({ page }) => {
    // The Calendar shows a working day with a rest day recorded on it (a `correction`) as rest, so the owner's
    // warning covers it: leave written over it carried `correction`, and cost nothing, with no word on screen.
    const t = dayInWeek(false);
    await openAdminOn(page, t.who, [{ id: 'set-rest', memberName: t.who.name, date: t.date, type: 'correction', value: 'RD', note: '', source: 'manual' }]);

    const row = page.locator(`.day-row[data-date="${t.date}"]`);
    await clickInView(row.locator('.type-pill-btn[data-type="annual_leave"]'));
    await expect(row.locator('.col-al-swap'), 'a recorded rest day warns').toBeVisible();
    await expect(row.locator('.col-al-swap')).toContainText('This day is recorded as a rest day. Leave here uses a leave day.');
    await clickInView(page.locator('#saveBtn'));
    await expect(row).toHaveClass(/row-error/);
    expect(await leaveWritten(page, t.date)).toHaveLength(0);

    await clickInView(row.locator('.al-swap-btn'));
    await clickInView(page.locator('#saveBtn'));
    await expect(page.locator('#formFeedback')).toContainText(`1 change saved for ${t.who.name}`, { timeout: 10000 });
    const written = await leaveWritten(page, t.date);
    expect(written).toMatchObject([leaveFor(t.who, t.date)]);
    expect(written[0].replacedType, 'accepted, it records contracted work — not the correction it replaced').toBe('shift');
});

test('admin: AL applied to a ticked rest day from the bulk bar shows the warning UNACCEPTED', async ({ page }) => {
    // The bulk bar may not accept the warning for a row: a manager applying leave to a week would otherwise book its
    // rest days as counting without reading a word of it.
    const t = dayInWeek(true);
    await openAdminOn(page, t.who);
    const row = page.locator(`.day-row[data-date="${t.date}"]`);

    // Accepted on the row first: the bulk apply must take even that back.
    await clickInView(row.locator('.type-pill-btn[data-type="annual_leave"]'));
    await clickInView(row.locator('.al-swap-btn'));
    await expect(row.locator('.al-swap-btn')).toHaveAttribute('aria-pressed', 'true');
    await expect(row.locator('.day-cb'), 'premise: the staged row is ticked').toBeChecked();
    await clickInView(page.locator('#bulkTypePills .pill-annual_leave'));
    await clickInView(page.locator('#bulkApplyBtn'));

    await expect(row.locator('.col-al-swap'), 'the warning shows').toBeVisible();
    await expect(row.locator('.al-swap-btn'), 'unaccepted').toHaveAttribute('aria-pressed', 'false');
    await clickInView(page.locator('#saveBtn'));
    await expect(row).toHaveClass(/row-error/);
    expect(await leaveWritten(page, t.date), 'nothing is written until the row itself is accepted').toHaveLength(0);
});

test('admin: the save refuses an unaccepted rest day even when the row never warned (v24.11)', async ({ page }) => {
    // THE STALE-FLAG CASE, and the reason the decision lives in `admin-al-week-save.js`. The row's flag
    // (`row.dataset.alSwapAsk`) is written ONCE by `renderWeekGrid`; the planner reads the records at SAVE time. They
    // diverge whenever the cache changes without a re-render (a range delete while edits are staged). Clearing the
    // flag reproduces exactly that divergence, and then drives the REAL save handler.
    const t = dayInWeek(true);
    await openAdminOn(page, t.who);
    const row = page.locator(`.day-row[data-date="${t.date}"]`);
    await expect(row).toHaveCount(1);

    await clickInView(row.locator('.type-pill-btn[data-type="annual_leave"]'));
    await expect(row.locator('.col-al-swap'), 'the row warns normally').toBeVisible();

    // Now make the row believe it was never warned about — the stale flag, reproduced.
    await page.evaluate((date) => {
        const r = /** @type {any} */ (document.querySelector(`.day-row[data-date="${date}"]`));
        delete r.dataset.alSwapAsk;
        const ask = /** @type {any} */ (r.querySelector('.col-al-swap'));
        if (ask) ask.hidden = true;
    }, t.date);
    await expect(row.locator('.col-al-swap'), 'no warning is on screen now').toBeHidden();

    await clickInView(page.locator('#saveBtn'));

    // The planner refuses on its own, and the row is marked the same way the per-row check marks it.
    await expect(row, 'the day must be named, not written').toHaveClass(/row-error/);
    await expect(page.locator('#formFeedback')).toContainText('select “Use a leave day” to record leave on it');
    expect(await leaveWritten(page, t.date)).toHaveLength(0);
    // …and the warning is PUT on the row (review, Nov 2026): a refusal naming a warning nobody could see left
    // Discard the only way out. Accepted, the save goes ahead.
    await expect(row.locator('.col-al-swap'), 'the refusal puts its warning on screen').toBeVisible();
    await clickInView(row.locator('.al-swap-btn'));
    // The precondition the save reads, waited for: a TOGGLE, so a second press would take it back (e2e/click-once.js).
    await expect(row.locator('.al-swap-btn'), 'accepted').toHaveAttribute('aria-pressed', 'true');
    await clickInView(page.locator('#saveBtn'));
    await expect(page.locator('#formFeedback')).toContainText(`1 change saved for ${t.who.name}`, { timeout: 10000 });
    expect(await leaveWritten(page, t.date), 'and it counts').toMatchObject([{ ...leaveFor(t.who, t.date), replacedType: 'shift' }]);
});

test('admin: a refused rest day over an absence leaves the absence on record (v23.89)', async ({ page }) => {
    // v23.89 found a save that wrote nothing leaving a prefilled row blank over the record it still held. With the
    // grid's "No" answer retired (30 Nov 2026) the same day is now an unaccepted warning: refused, it must write
    // nothing and remove nothing: the absence stays the record the Calendar shows.
    const t = dayInWeek(true);
    await openAdminOn(page, t.who, [{ id: 'sick-1', memberName: t.who.name, date: t.date, type: 'sick', value: 'SICK', note: '', source: 'manual' }]);

    const row = page.locator(`.day-row[data-date="${t.date}"]`);
    await expect(row.locator('.type-pill-btn[data-type="sick"]'), 'the row starts prefilled with the absence').toHaveAttribute('aria-pressed', 'true');
    await clickInView(row.locator('.type-pill-btn[data-type="annual_leave"]'));
    await expect(row.locator('.col-al-swap'), 'an absence on a rest day is no settled record: the warning shows').toBeVisible();
    await clickInView(page.locator('#saveBtn'));
    await expect(row).toHaveClass(/row-error/);

    expect(await page.evaluate(() => (/** @type {any} */ (window).__E2E?.batchWrites || [])), 'nothing is written').toHaveLength(0);
    expect(await page.evaluate(() => (/** @type {any} */ (window).__E2E?.batchDeletes || [])), 'nothing is removed').toHaveLength(0);
});

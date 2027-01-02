/**
 * admin-leave-spare.spec.js — Admin (admin.html): leave in a Spare week — what the preview and the
 * receipt say it costs.
 *
 * Split by feature out of admin.spec.js on 25 Nov 2026, test for test and unchanged; what more than
 * one admin-*.spec.js file needs is in admin-helpers.js. admin.spec.js had itself been split out of
 * pages.spec.js on 3 Nov 2026; the tests that span pages, and the shared drawer, dialogs and sheets,
 * stay there.
 */
import { test, expect } from './fixtures.js';
import { seedSession, clickInView, pastDoubleTap } from './helpers.js';
import { getBaseShift, CONFIG } from '../roster-data.js';
import { isBankHoliday } from '../special-days.js';
import { formatISO } from '../date-format.js';
import { inventedCea, serveInventedMember } from './admin-helpers.js';

// ── AN INVENTED MEMBER, ON A PINNED DAY ─────────────────────────────────────────────────────────
// Each needs a CEA whose BASE shift is Spare. The day is FOUND from the roster: a hardcoded date rots the moment a pattern is edited,
// silently turning it into an ordinary working day — but it is found for an INVENTED member (`inventedCea`, served
// into the roster file for the one test) from a PINNED today, never a colleague from `teamMembers` on the real clock:
//   - the page prints the member's name beside the record (admin-helpers.js), and
//   - a search from the real clock went wrong on 19 Sep 2026: the first Spare day found was a SUNDAY, where leave costs nothing.
// Every week of the main line (`currentWeek`) is tried, so some week is Spare soon after TODAY whatever the line's
// pattern. And the filter encodes every rule the surface obeys, not only the one a test is named after: never a
// Sunday (`annual_leave` is in `SUNDAY_FORBIDDEN_TYPES`), never a bank holiday.
const TODAY = new Date('2026-08-27T12:00:00Z');

/** Local midnight of `at`. @param {Date} at */
const startOf = (at) => { const t = new Date(at); t.setHours(0, 0, 0, 0); return t; };
/** The picker pages from `at`'s month to `d`'s. @param {Date} at @param {Date} d */
const pagesAhead = (at, d) => (d.getFullYear() - at.getFullYear()) * 12 + (d.getMonth() - at.getMonth());

/** The first non-Sunday, non-bank-holiday Spare day in the 200 days after TODAY, of some week of the main line.
 *  @returns {{ who: ReturnType<typeof inventedCea>, iso: string, monthsAhead: number }} */
function firstSpareDay() {
    const today = startOf(TODAY);
    for (let i = 1; i <= 200; i++) {
        const d = new Date(today); d.setDate(d.getDate() + i);
        if (d.getDay() === 0 || isBankHoliday(d)) continue;
        for (let w = 1; w <= CONFIG.MAIN_ROSTER_WEEKS; w++) {
            if (getBaseShift(inventedCea(w), d) === 'SPARE') return { who: inventedCea(w), iso: formatISO(d), monthsAhead: pagesAhead(today, d) };
        }
    }
    throw new Error('premise: no week of the main line has a non-Sunday Spare day in the 200 days after TODAY');
}

/** The first Monday-to-Saturday Spare week inside one month, with no bank holiday, in the 200 days after TODAY.
 *  @returns {{ who: ReturnType<typeof inventedCea>, week: string[], monthsAhead: number }} */
function nextSpareWeek() {
    const today = startOf(TODAY);
    for (let i = 1; i <= 200; i++) {
        const mon = new Date(today); mon.setDate(mon.getDate() + i);
        if (mon.getDay() !== 1) continue;
        const week = Array.from({ length: 6 }, (_, k) => { const d = new Date(mon); d.setDate(d.getDate() + k); return d; });
        if (week[5].getMonth() !== mon.getMonth() || week.some(d => isBankHoliday(d))) continue;
        for (let w = 1; w <= CONFIG.MAIN_ROSTER_WEEKS; w++) {
            if (week.every(d => getBaseShift(inventedCea(w), d) === 'SPARE')) {
                return { who: inventedCea(w), week: week.map(d => formatISO(d)), monthsAhead: pagesAhead(today, mon) };
            }
        }
    }
    throw new Error('premise: no week of the main line has a whole Spare week inside one month in the 200 days after TODAY');
}

/** Open Admin on `who`'s leave card on `today`, with `docs` saved (and the signed-in Firebase user a save needs),
 *  and turn the picker on `monthsAhead` pages.
 *  @param {import('@playwright/test').Page} page
 *  @param {{ who: ReturnType<typeof inventedCea>, monthsAhead: number, docs?: any[], today?: Date }} o */
async function openLeaveCard(page, { who, monthsAhead, docs, today = TODAY }) {
    await serveInventedMember(page, who);
    await page.clock.setFixedTime(today);
    await seedSession(page, 'G. Miller');
    if (docs) {
        await page.addInitScript((rows) => {
            /** @type {any} */ (window).__E2E = Object.assign(/** @type {any} */ (window).__E2E || {}, { authUser: true, docs: rows });
        }, docs);
    }
    await page.goto('/admin.html');
    await page.waitForSelector('.day-row', { timeout: 10000 });
    await page.locator('#fieldMember').selectOption(who.name);
    await page.locator('#alToggleHeader').click();
    await expect(page.locator('#alRangePicker')).toBeVisible();
    for (let i = 0; i < monthsAhead; i++) await page.locator('#alRpNext').click();
}

test('admin: the AL preview names a Spare day and says it costs one day of leave', async ({ page }) => {
    // THE WIRING, not the helper (`spareShiftNote` has its own unit test): the sentence shipped ungrammatical from v11.35 to
    // v23.72 in a template nothing in Node could render. The note renders only for CEA/CES, and only on a day whose BASE shift is SPARE (`firstSpareDay`, above).
    const pick = firstSpareDay();
    await openLeaveCard(page, pick);
    // Twice on the same cell is a one-day range: the first click sets the start, the second the end.
    const cell = page.locator(`#alRpGrid .rp-day[data-iso="${pick.iso}"]`);
    await expect(cell, 'the picker did not reach the month holding the Spare day').toHaveCount(1);
    await cell.click();
    await cell.click();

    const preview = page.locator('#alPreview');
    await expect(preview).toContainText('1 day of Annual Leave');   // v23.79 wording — see the range test below
    // What the owner ruled on 14 Sep 2026: a day is a day.
    await expect(preview).toContainText('This is a Spare day');
    await expect(preview).toContainText('It still uses 1 day of annual leave.');

    const text = (await preview.textContent()) ?? '';
    expect(text, 'the singular branch shipped as "1 of these day is" for four months').not.toMatch(/these day\b/);
    expect(text, 'a one-day booking has no "these" to be one of').not.toMatch(/of these/);
    expect(text, 'the hours claim is wrong and was removed — the app charges whole days')
        .not.toMatch(/hours|more than 1 AL day/i);
});

// A SPARE WEEK COSTS AT MOST FOUR DAYS (owner, 21 Nov 2026). The rule is unit-tested in
// al-entitlement.test.mjs and the booking's week pass in admin-al-projection.test.mjs; this drives the
// real card, because the preview's total and its Spare line read the projection through admin-al.js.
test('admin: booking a whole Spare week off previews four days, and says why', async ({ page }) => {
    // A Monday-to-Saturday Spare week with no bank holiday in it and inside one month, so one page of the
    // picker holds both ends (`nextSpareWeek`, above).
    const p = nextSpareWeek();
    await openLeaveCard(page, p);
    await page.locator(`#alRpGrid .rp-day[data-iso="${p.week[0]}"]`).click();
    await page.locator(`#alRpGrid .rp-day[data-iso="${p.week[5]}"]`).click();

    const preview = page.locator('#alPreview');
    await expect(preview).toContainText('4 days of Annual Leave');
    await expect(preview).toContainText('2 days recorded at no cost');
    await expect(preview).toContainText('6 of these days are Spare days');
    await expect(preview).toContainText('A Spare week uses at most 4 days of annual leave, so they use 4 days.');
    await expect(preview).not.toContainText('Each still uses 1 day');
});

// ONE DAY OF A SPARE WEEK WHOSE FOUR ARE ALREADY BOOKED (review, 22 Nov 2026). The Monday is the week's
// first, so it takes one of the four and the Saturday stops costing: the balance does not move. The
// headline said "No days" while the Spare line said "It still uses 1 day", and the receipt said
// "Recorded 0 days" of a day it had written. All three now say the day is recorded at no cost, and why.
/** Open `p`'s leave card with `docs` saved, and pick `from`–`to`.
 *  @param {import('@playwright/test').Page} page @param {{ who: ReturnType<typeof inventedCea>, monthsAhead: number }} p
 *  @param {any[]} docs @param {string} from @param {string} to @param {Date} [today] */
async function bookInSpareWeek(page, p, docs, from, to, today = TODAY) {
    await openLeaveCard(page, { ...p, docs, today });
    await page.locator(`#alRpGrid .rp-day[data-iso="${from}"]`).click();
    await page.locator(`#alRpGrid .rp-day[data-iso="${to}"]`).click();
}

test('admin: booking one day of a Spare week whose four are booked says it costs nothing, and why', async ({ page }) => {
    const p = nextSpareWeek();
    // Wednesday to Saturday already booked: four days, the week's whole cost.
    const docs = p.week.slice(2).map((/** @type {string} */ date, /** @type {number} */ i) =>
        ({ id: `sw${i}`, memberName: p.who.name, date, type: 'annual_leave', value: 'AL', note: '', source: 'manual' }));
    await bookInSpareWeek(page, p, docs, p.week[0], p.week[0]);

    const preview = page.locator('#alPreview');
    await expect(preview).toContainText('No days of Annual Leave');
    await expect(preview).toContainText('1 day recorded at no cost');
    await expect(preview).toContainText('This is a Spare day');
    await expect(preview).toContainText('this week’s 4 are already booked, so it uses none.');
    await expect(preview).not.toContainText('It still uses 1 day');

    await clickInView(page.locator('#alSaveBtn'));
    await expect(page.locator('#alFeedback')).toContainText(
        `Recorded 1 day of Annual Leave for ${p.who.name} at no cost — this Spare week’s 4 days were already booked`, { timeout: 10000 });
    await expect(page.locator('#alFeedback')).not.toContainText('Recorded 0 days');
    // …WRITTEN FOR THE MEMBER, BY THE ADMIN (test audit, 21 Dec 2026): the range card's `changedBy` is admin-app.js's
    // `getCurrentUser`, and no page test booked for anybody but the signed-in member before.
    const written = await page.evaluate(() => /** @type {any[]} */ ((/** @type {any} */ (window)).__E2E.batchWrites || []));
    expect(written).toMatchObject([{ memberName: p.who.name, date: p.week[0], type: 'annual_leave', changedBy: 'G. Miller' }]);
});

// A SPARE WEEK OVER NEW YEAR SPENDS ITS FOUR ACROSS TWO ALLOWANCES (external review of v26.55). With Wednesday 30
// December to Saturday 2 January booked, two count in each year; adding Monday 28 December makes it three in 2026
// and one in 2027. The total is unchanged, and the preview and the receipt both said the Monday was "at no cost".
test('admin: a December day that moves a charge out of January says so per year, never "at no cost"', async ({ page }) => {
    const NY = ['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02'];
    // The page's clock is pinned before New Year, so the week stays ahead of "today" on any run date. It used
    // to skip itself from 28 December 2026 — for ever, with nothing to say this case had stopped being tested.
    const DECEMBER = new Date('2026-12-01T09:00:00Z');
    let week = 0;
    for (let w = 1; w <= CONFIG.MAIN_ROSTER_WEEKS && !week; w++) {
        if (NY.every(d => getBaseShift(inventedCea(w), new Date(`${d}T12:00:00`)) === 'SPARE')) week = w;
    }
    expect(week, 'premise: some week of the main line is Spare over New Year 2026/27').toBeGreaterThan(0);
    const p = { who: inventedCea(week), monthsAhead: 0 };   // the picker opens on December, where the Monday is
    const docs = NY.slice(2).map((date, i) => ({ id: `ny${i}`, memberName: p.who.name, date, type: 'annual_leave', value: 'AL', note: '', source: 'manual' }));
    await bookInSpareWeek(page, p, docs, NY[0], NY[0], DECEMBER);

    const preview = page.locator('#alPreview');
    await expect(preview).toContainText('1 day of Annual Leave');
    await expect(preview).toContainText('1 day from 2026, 1 day back to 2027');
    await expect(preview).not.toContainText('at no cost');

    await clickInView(page.locator('#alSaveBtn'));
    await expect(page.locator('#alFeedback')).toContainText(
        `Recorded 1 day of Annual Leave for ${p.who.name} — 1 day from 2026, 1 day back to 2027`, { timeout: 10000 });
    await expect(page.locator('#alFeedback')).not.toContainText('at no cost');
});

// …AND SO DOES EVERY WAY OF TAKING THAT WEEK'S LEAVE AWAY (2 Jan 2027): only the Recorded dates ✕ said the January days now cost 2027.
for (const way of ['Change a Shift', 'Saved Changes’ ✕', 'Delete selected']) {
    test(`admin: December’s leave taken out of a Spare week over New Year says what it does to each year — ${way}`, async ({ page }) => {
        const NY = ['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02'];
        const who = Array.from({ length: CONFIG.MAIN_ROSTER_WEEKS }, (_, w) => inventedCea(w + 1)).find(m => NY.every(d => getBaseShift(m, new Date(`${d}T12:00:00`)) === 'SPARE'));
        if (!who) throw new Error('premise: some week of the main line is Spare over New Year 2026/27');
        await openLeaveCard(page, { who, monthsAhead: 0, today: new Date('2026-12-29T09:00:00Z'),
            docs: NY.map((date, i) => ({ id: `ny${i}`, memberName: who.name, date, type: 'annual_leave', value: 'AL', note: '', source: 'manual' })) });
        const all = '4 days back to 2026, 2 days from 2027', foot = page.locator('#saveToast');
        if (way === 'Change a Shift') {
            for (const d of NY.slice(0, 4)) await clickInView(page.locator(`.day-row[data-date="${d}"] .pill-annual_leave`));
            await expect(page.locator('#gridPreview')).toContainText(`Annual Leave: ${all}.`);
            await clickInView(page.locator('#saveBtn'));
            await expect(page.locator('#formFeedback')).toContainText(`4 changes saved for ${who.name} — Annual Leave: ${all}`);
            await expect(foot).toContainText(`Annual Leave: ${all}`);
            return;
        }
        await page.locator('#overridesToggleHeader').click();
        const rows = page.locator('#overrideTableBody'), said = page.locator('#listFeedback');
        const deleteTwice = async (/** @type {import('@playwright/test').Locator} */ btn) => { await clickInView(btn); await pastDoubleTap(page); await clickInView(btn); };
        if (way === 'Delete selected') {
            for (const i of [0, 1, 2, 3]) await clickInView(rows.locator(`.row-select[data-id="ny${i}"]`));
            await deleteTwice(page.locator('#bulkDeleteBtn'));
            await expect(said).toHaveText(`✓ Deleted 4 saved changes — Annual Leave: ${all}`);
        } else {
            await deleteTwice(rows.locator('.btn-delete[data-id="ny0"]'));
            await expect(said).toContainText(`for ${who.name} — 1 day back to 2026, 1 day from 2027`);
        }
        await expect(foot).toContainText('from 2027');
    });
}

// THE SPARE LINE COUNTS THE WEEK AS ROSTERED, AS THE HEADLINE DOES (owner, 22 Nov 2026). A week the roster
// upload had partly assigned read "5 of these days are Spare days … so they use 3 days" under "4 days",
// because the line counted only the days still Spare while the cap counts the whole week.
test('admin: a partly assigned Spare week booked whole — the Spare line\'s figure is the headline\'s', async ({ page }) => {
    const p = nextSpareWeek();
    const tue = { id: 'ri1', memberName: p.who.name, date: p.week[1], type: 'shift', value: '06:00-14:00', note: '', source: 'roster_import' };
    await bookInSpareWeek(page, p, [tue], p.week[0], p.week[5]);
    const preview = page.locator('#alPreview');
    await expect(preview).toContainText('4 days of Annual Leave');
    await expect(preview).toContainText('5 of these days are Spare days');
    await expect(preview).toContainText('A Spare week uses at most 4 days of annual leave, so the 6 days booked in that week use 4 days.');
    await expect(preview).not.toContainText('use 3 days');
});

// …AND A DAY THE ROSTER HAD ASSIGNED, FREED BY THE CAP, SAYS WHY (owner, 22 Nov 2026): the preview said
// "+ 1 day recorded at no cost" with no line, because the day was not a Spare day any more.
test('admin: one assigned day of a Spare week whose four are booked says why it costs nothing', async ({ page }) => {
    const p = nextSpareWeek();
    const docs = [
        { id: 'ri1', memberName: p.who.name, date: p.week[0], type: 'shift', value: '06:00-14:00', note: '', source: 'roster_import' },
        ...p.week.slice(2).map((/** @type {string} */ date, /** @type {number} */ i) =>
            ({ id: `sw${i}`, memberName: p.who.name, date, type: 'annual_leave', value: 'AL', replacedType: 'shift', note: '', source: 'manual' })),
    ];
    await bookInSpareWeek(page, p, docs, p.week[0], p.week[0]);
    const preview = page.locator('#alPreview');
    await expect(preview).toContainText('No days of Annual Leave');
    await expect(preview).toContainText('1 day recorded at no cost');
    await expect(preview).toContainText('This day is in a Spare week, with its shift since assigned. A Spare week uses at most 4 days of annual leave, and this week’s 4 are already booked, so it uses none.');
    await expect(preview).not.toContainText('on standby');
});

// OWNER-REPORTED (v24.44): a Spare week that a roster upload had turned into real shifts was still
// called Spare when one of those days was booked off — "the shift not yet assigned", about a day
// whose shift had been. The note read the BASE roster; it must read what the Calendar shows.
test('admin: a Spare day a roster upload has since assigned is not called Spare', async ({ page }) => {
    // The same day as the first test, found the same way, with the roster upload's write over it: a real shift.
    const p = firstSpareDay();
    await openLeaveCard(page, { ...p, docs: [{ id: 'ri1', memberName: p.who.name, date: p.iso,
        value: '06:00-14:00', type: 'shift', source: 'roster_import' }] });
    const cell = page.locator(`#alRpGrid .rp-day[data-iso="${p.iso}"]`);
    await cell.click();
    await cell.click();

    const preview = page.locator('#alPreview');
    await expect(preview).toContainText('1 day of Annual Leave');
    await expect(preview).not.toContainText('Spare');
});

test('admin: the AL and Absence cards carry no member dropdown of their own', async ({ page }) => {
    // OWNER-REPORTED, 14 Sep 2026. `#alMember` and `#sickMember` are `hidden` value holders — the
    // member is chosen ONCE in the top bar — but v23.33 put both in the `initSelectSheets` list, and
    // `enhanceSelect` builds a NEW element for the trigger, which inherited the classes and not the
    // `hidden`. Each card grew a second, fully operable member picker. Picking a name in it moved
    // `alMember.value`, WHICH IS WHAT THE SAVE WRITES TO, while the top bar, "Recording for", the AL
    // banner, the week grid and Saved Changes all stayed on the previous member: leave recorded
    // against one person under another person's name and entitlement figures.
    //
    // `select-sheet-parity.test.mjs` refuses a hidden id in an enhancement list. It cannot see the
    // other half — that `enhanceSelect` mirrors `hidden` onto its trigger is a runtime property of
    // an element, so deleting that line leaves every static test green. This is the half that fails.
    await seedSession(page, 'G. Miller');
    await page.goto('/admin.html');
    await page.waitForSelector('.day-row', { timeout: 10000 });
    await page.locator('#fieldMember').selectOption('G. Miller');

    // Open BOTH cards — the Absence one carried the identical phantom, one card further down.
    await page.locator('#alToggleHeader').click();
    await page.locator('#sickToggleHeader').click();
    await expect(page.locator('#alBanner')).toBeVisible();

    for (const id of ['alMemberTrigger', 'sickMemberTrigger']) {
        await expect(page.locator(`#${id}`), `${id} is a phantom control over a hidden select`)
            .toBeHidden();
    }
    // ONE member control on the page, which is the whole point of the top bar.
    await expect(page.locator('.fieldpick:visible').filter({ hasText: 'G. Miller' }))
        .toHaveCount(1);

    // THE MIRROR ITSELF (test audit, 22 Dec 2026). Neither select is enhanced today, so the two triggers above do not
    // exist and "hidden" was true of nothing: with `btn.hidden = select.hidden` deleted from `enhanceSelect` this
    // test, and every unit test, stayed green (proved by mutation). So the first half of the regression is replayed
    // here — each hidden select is handed to the page's own `enhanceSelect`, as the v23.33 list did — and the trigger
    // it builds must be THERE and hidden, with the top bar still the one member control anybody can see.
    await page.evaluate(async () => {
        const { enhanceSelect } = await import('./select-sheet.js');
        for (const id of ['alMember', 'sickMember']) enhanceSelect(/** @type {HTMLSelectElement} */ (document.getElementById(id)), { title: 'Which member?' });
    });
    for (const id of ['alMemberTrigger', 'sickMemberTrigger']) {
        await expect(page.locator(`#${id}`), `premise: ${id} was built`).toHaveCount(1);
        await expect(page.locator(`#${id}`), `${id}: a trigger over a hidden select is hidden with it`).toBeHidden();
    }
    await expect(page.locator('.fieldpick:visible').filter({ hasText: 'G. Miller' }), 'still one member control')
        .toHaveCount(1);
});

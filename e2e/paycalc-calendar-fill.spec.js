/**
 * paycalc-calendar-fill.spec.js — the Pay Calculator (paycalc.html): figures from the calendar — the
 * gold highlight, Fill this tax year, Fill and Replace, and the calendar rows.
 *
 * What more than one paycalc-*.spec.js file needs is in paycalc-helpers.js, including the roster rows
 * chosen by shape.
 * Some tests still sign in as a long-standing roster row by name; payroll-anonymity.test.mjs keeps any
 * payroll figure from being written beside one.
 */
import { test, expect, withInventedMember } from './fixtures.js';
import { collectFatalErrors, seedSession, seedMember, clickInView, isTouchProject, scaleText, pastDoubleTap, waitForPageAtRest } from './helpers.js';
import { PAY_2026_27_DAY, openReturning, openInvented, payPageReady, poundsOf } from './paycalc-helpers.js';
import { memberSlug } from '../paycalc-migrations.js';
import { setVisibility } from './admin-helpers.js';

// THE GOLD HIGHLIGHT MEANS "FROM YOUR CALENDAR", AND NOTHING ELSE (Oct 2026): an older note holds 0/0 for every row the calendar had nothing for, and a
// BLANK minutes box matched it, so a reload put "📅 Hours from calendar" under hours typed by hand.
const SNAP_ZEROES = { bhH: 0, bhM: 0, bhOtH: 0, bhOtM: 0, otH: 0, otM: 0, rdwH: 0, rdwM: 0, boxH: 0, boxM: 0 };

test('paycalc: a blank box the calendar suggested nothing for is never gold, and the chip says so', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-10-22T09:00:00Z'));
    await seedSession(page);
    await page.addInitScript((zeroes) => {
        localStorage.setItem('myb_pc_ns_migrated', '1');
        // Hand-typed Saturday and Sunday that differ from what the calendar once suggested.
        localStorage.setItem('myb_pc_gmiller_p57', JSON.stringify({ satH: 9, satM: 5, sunH: 17, sunM: 5 }));
        localStorage.setItem('myb_pc_gmiller_snap_57', JSON.stringify({ satH: 8, satM: 30, sunH: 16, sunM: 30, ...zeroes }));
    }, SNAP_ZEROES);
    await page.goto('/paycalc.html?payday=2026-10-23');
    await payPageReady(page);   // the calendar has answered: what it paints gold, it has painted
    await expect(page.locator('#satH')).toHaveValue('9');
    for (const id of ['otM', 'rdwM', 'otH', 'rdwH']) {
        await expect(page.locator('#' + id), `${id} is blank and was suggested nothing`).not.toHaveClass(/roster-suggested/);
    }
    await expect(page.locator('#provChips')).not.toContainText('Hours from calendar');
});

test('paycalc: editing a calendar-filled box takes "Hours from calendar" away at once', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-10-22T09:00:00Z'));
    await seedSession(page);
    await page.addInitScript((zeroes) => {
        localStorage.setItem('myb_pc_ns_migrated', '1');
        // Saturday exactly as the calendar filled it, so it comes back gold; Sunday typed by hand, so
        // the background calendar read leaves it alone and Saturday is the only gold on the card.
        localStorage.setItem('myb_pc_gmiller_p57', JSON.stringify({ satH: 8, satM: 30, sunH: 17, sunM: 5 }));
        localStorage.setItem('myb_pc_gmiller_snap_57', JSON.stringify({ satH: 8, satM: 30, sunH: 16, sunM: 30, ...zeroes }));
    }, SNAP_ZEROES);
    await page.goto('/paycalc.html?payday=2026-10-23');
    await expect(page.locator('#satH')).toHaveClass(/roster-suggested/);
    await expect(page.locator('#provChips')).toContainText('Hours from calendar');
    // The field's own autosave → calculate() rebuilds the chips in the same input event, so the
    // class must already be gone when it does — otherwise the chip outlives the edit.
    // And the minutes beside it are the member's now too — one pair, one author.
    await page.locator('#satH').fill('9');
    await expect(page.locator('#satH')).not.toHaveClass(/roster-suggested/);
    await expect(page.locator('#satM')).not.toHaveClass(/roster-suggested/);
    await expect(page.locator('#provChips')).not.toContainText('Hours from calendar');
});

// A REFRESHED CALENDAR FIGURE THE MEMBER SAVES IS STILL THE CALENDAR'S (10 Nov 2026): shown gold and not saved (invariant 11), it is saved with the
// next edit, and noted as the calendar's then (`noteSavedOwners`), or the 16 below stops following the calendar's next change.
test('paycalc: a refreshed calendar figure the member saves keeps following the calendar', async ({ page }) => {
    const errors = collectFatalErrors(page);
    await page.setViewportSize({ width: 390, height: 900 });
    await page.clock.setFixedTime(new Date('2026-07-15T09:00:00Z'));
    await seedSession(page);
    await seedMember(page);
    // The calendar's answer is read from sessionStorage at each load, so a reload can change it.
    await page.addInitScript(() => {
        const w = /** @type {any} */ (window);
        const times = sessionStorage.getItem('rdwTimes') || '08:00-16:00';
        w.__E2E = { ...(w.__E2E || {}), docs: [{ id: 'o1', memberName: 'G. Miller', date: '2026-07-09', type: 'rdw', value: times, source: 'manual' }] };
    });
    const loaded = () => expect(page.locator('#rosterStateBadge')).toContainText('Includes recorded changes', { timeout: 10000 });
    const rdw = page.locator('#rdwH');

    await page.goto('/paycalc.html');
    await loaded();
    await page.locator('#fillFromRosterBtn').click();
    await expect(rdw, 'premise: the calendar’s 8 hours, filled and saved').toHaveValue('8');

    await page.evaluate(() => sessionStorage.setItem('rdwTimes', '06:00-22:00'));
    await page.reload();
    await loaded();
    await expect(rdw, 'premise: the calendar’s new 16 hours are shown, not saved').toHaveValue('16');
    await expect(rdw).toHaveClass(/roster-suggested/);

    await page.locator('#otH').fill('1');   // an edit elsewhere saves the payslip, the gold 16 with it
    await page.locator('#otH').blur();
    // THE PREMISE OF EVERYTHING BELOW, read from storage: the 16 IS saved. Without it this test passed with the edit
    // saving the old 8 under the gold 16 — a stored 8 that still equals its snapshot is gold and follows the calendar to
    // 18 just the same, so "the saved 16" was never looked at (test audit, 22 Dec 2026).
    await expect.poll(() => page.evaluate(() => {
        const d = JSON.parse(localStorage.getItem('myb_pc_gmiller_p' + /** @type {HTMLSelectElement} */ (document.getElementById('periodSelect')).value) ?? '{}');
        return [d.otH, d.rdwH];
    }), 'the edit saved the calendar’s 16 with it, not the 8 saved before').toEqual([1, 16]);

    await page.evaluate(() => sessionStorage.setItem('rdwTimes', '06:00-24:00'));
    await page.reload();
    await loaded();
    await expect(rdw, 'the saved 16 came from the calendar, so it is still gold').toHaveClass(/roster-suggested/);
    await expect(rdw, '…and follows the calendar to its 18 hours').toHaveValue('18');
    expect(errors, `fatal errors: ${errors.join(', ')}`).toHaveLength(0);
});

// …AND ONE THE CALENDAR MOVES TO ANOTHER BOX IS NOT COUNTED TWICE (review, 20 Nov 2026). v26.37 prices a
// plain shift on a Saturday off as a rostered Saturday, not RDW (v26.41 does the same for a bank holiday),
// so a payslip filled before holds the day in the old box, gold. Reopened, the new box filled and the old
// one stayed: the same hours twice, the old row not even drawn at zero, Replace unable to clear it.
test('paycalc: a calendar figure that moves box is taken out of the old one — never counted twice', async ({ page }) => {
    const errors = collectFatalErrors(page);
    await page.setViewportSize({ width: 390, height: 900 });
    await page.clock.setFixedTime(new Date('2026-07-15T09:00:00Z'));
    await seedSession(page);
    await seedMember(page);
    // Sat 18 Jul 2026 is a rest day on G. Miller's roster. The record's TYPE is read at each load.
    await page.addInitScript(() => {
        const w = /** @type {any} */ (window);
        const type = sessionStorage.getItem('satType') || 'rdw';
        w.__E2E = { ...(w.__E2E || {}), docs: [{ id: 'o1', memberName: 'G. Miller', date: '2026-07-18', type, value: '08:00-16:00', source: 'manual' }] };
    });
    const loaded = () => expect(page.locator('#rosterStateBadge')).toContainText('Includes recorded changes', { timeout: 10000 });
    await page.goto('/paycalc.html');
    await loaded();
    await page.locator('#fillFromRosterBtn').click();
    await expect(page.locator('#rdwH'), 'premise: recorded as RDW, the calendar’s 8 hours filled and saved').toHaveValue('8');
    const satBefore = Number(await page.locator('#satH').inputValue() || 0);

    await page.evaluate(() => sessionStorage.setItem('satType', 'shift'));   // the same day, now a moved working day
    await page.reload();
    await loaded();
    await expect(page.locator('#satH'), 'the day is now a rostered Saturday').toHaveValue(String(satBefore + 8));
    await expect(page.locator('#rdwH'), 'and is no longer Rest Day Working as well').toHaveValue('');
    expect(errors, `fatal errors: ${errors.join(', ')}`).toHaveLength(0);
});

// WHAT THE £ IS MADE OF: CALENDAR FIGURES NOT SAVED (owner's call 1, 19 Dec 2026; the Pay plan, Release 6)
// Viewing a payslip saves nothing (invariant 11), so the calendar's figures are counted in the £ and kept nowhere until
// the member acts. Gold stays "came from your calendar"; a dashed edge (`.roster-unsaved`), the save line's count and
// the calendar row's "Suggested, not saved" are ONE derivation (paycalc-calendar-figures.js), re-run at the end of every
// calculate(). Every path that changes a box or storage is driven here through the real page.
/** G. Miller on 15 Jul 2026 with an RDW on 9 Jul whose hours a reload can change (sessionStorage `rdwTimes`; `noRdw`
 *  leaves it out) and a record on the rest-day Saturday 18 Jul whose type a reload can move (`satType`).
 *  @param {import('@playwright/test').Page} page @param {Record<string, any>} [saved] this payslip's stored entries
 *  @param {{ flowing?: boolean }} [opts] `flowing`: a clock that moves, for Clear's two taps (paycalc-clear-confirm.js) */
async function openJuly(page, saved, { flowing = false } = {}) {
    await page.setViewportSize({ width: 390, height: 900 });
    if (flowing) await page.clock.install({ time: new Date('2026-07-15T09:00:00Z') });
    else await page.clock.setFixedTime(new Date('2026-07-15T09:00:00Z'));
    await seedSession(page);
    await seedMember(page);
    await page.addInitScript(() => {
        const w = /** @type {any} */ (window);
        const times = sessionStorage.getItem('rdwTimes') || '08:00-16:00';
        const satType = sessionStorage.getItem('satType');
        w.__E2E = { ...(w.__E2E || {}), docs: [
            ...(sessionStorage.getItem('noRdw') ? [] : [{ id: 'o1', memberName: 'G. Miller', date: '2026-07-09', type: 'rdw', value: times, source: 'manual' }]),
            ...(satType ? [{ id: 'o2', memberName: 'G. Miller', date: '2026-07-18', type: satType, value: '08:00-16:00', source: 'manual' }] : [])] };
    });
    if (saved) {
        await page.addInitScript((data) => {
            if (sessionStorage.getItem('seeded')) return;   // once: a reload reads what the page saved since
            sessionStorage.setItem('seeded', '1');
            localStorage.setItem('myb_pc_ns_migrated', '1');
            localStorage.setItem(`myb_pc_gmiller_p${data.p}`, JSON.stringify(data.d));
        }, { p: await julyPNum(page), d: saved });
    }
    await page.goto('/paycalc.html');
    await calendarLoaded(page);
}
/** The 15 Jul 2026 payslip's number, from the page's own period grid. @param {import('@playwright/test').Page} page */
async function julyPNum(page) {
    await page.goto('/paycalc.html');
    // @ts-expect-error -- this runs IN THE PAGE, where './' is the site root
    return page.evaluate(async () => (await import('./paycalc-periods.js')).currentPeriodNum());
}
const calendarLoaded = (/** @type {import('@playwright/test').Page} */ page) =>
    expect(page.locator('#rosterStateBadge')).toContainText('Includes recorded changes', { timeout: 10000 });
/** The figures the page shows as the calendar's and not saved: dashed boxes, by row. @param {import('@playwright/test').Page} page */
const unsavedRows = (page) => page.evaluate(() => [...new Set([...document.querySelectorAll('#hoursCard input.roster-unsaved')]
    .map(el => el.id.replace(/[HM]$/, '')))].sort());
const goldRows = (/** @type {import('@playwright/test').Page} */ page) => page.evaluate(() => [...new Set([...document.querySelectorAll('#hoursCard input.roster-suggested')]
    .filter(el => /** @type {HTMLInputElement} */ (el).value !== '').map(el => el.id.replace(/[HM]$/, '')))].sort());
/** The save line's count, as it says it. @param {number} n */
const countSaid = (n) => new RegExp(`^${n} figures? from your calendar (is|are) counted but not saved yet\\. Select Fill from calendar to save (it|them), or type your own\\.$`);

test('paycalc: on view every calendar figure is gold and dashed, counted on the save line, and "Suggested, not saved"', async ({ page }) => {
    const errors = collectFatalErrors(page);
    await openJuly(page);
    const gold = await goldRows(page);
    expect(gold, 'premise: the RDW, at least, is the calendar’s and shown').toContain('rdw');
    await expect.poll(() => unsavedRows(page), 'every figure the calendar put there is not saved, and dashed').toEqual(gold);
    await expect(page.locator('#saveStatus')).toHaveText(countSaid(gold.length));
    await expect(page.locator('#rosterRows .roster-row--unsaved')).toHaveCount(gold.length);
    await expect(page.locator('#rosterRows [data-cat="rdw"]')).toContainText('Suggested, not saved');
    expect(await page.evaluate(() => localStorage.getItem('myb_pc_gmiller_p' + /** @type {HTMLSelectElement} */ (document.getElementById('periodSelect')).value)),
        'premise: viewing saved nothing').toBeNull();
    // COUNTED IN THE £, EXACTLY AS AFTER A FILL (gap-closing, 22 Dec 2026). The save line says "counted" and nothing in
    // this file read a £ for it: the page could leave every gold figure out of the estimate and stay green. And the
    // Fill saves the figures already counted, so it moves no £ and its receipt says so.
    const rdwHours = Number(await page.locator('#rdwH').inputValue()) + Number(await page.locator('#rdwM').inputValue()) / 60;
    expect(rdwHours, 'premise: the calendar gave the rest day worked its hours').toBeGreaterThan(0);
    const rate = Number(await page.locator('#hourlyRate').inputValue());
    expect(poundsOf(await page.locator('#bdRows [data-row="bd-rdw"] .b-val').textContent()), 'the ledger prices it, at 1.25× the rate')
        .toBe(Math.round(rdwHours * 1.25 * rate * 100) / 100);
    const onView = /** @type {string} */ (await page.locator('#netDisplay').textContent());
    await page.locator('#fillFromRosterBtn').click();
    await expect(page.locator('#saveStatus')).toHaveText('✓ Entries saved for this payslip');
    await expect(page.locator('#netDisplay'), 'saving the figures already counted moves no £').toHaveText(onView);
    await expect(page.locator('#rosterHintText')).toContainText(`. Take\u2011home ${onView}, unchanged`);
    expect(errors, `fatal errors: ${errors.join(', ')}`).toHaveLength(0);
});

test('paycalc: Fill — saved and gold says nothing unsaved, and the receipt\'s £ are the result card\'s before and after', async ({ page }) => {
    const errors = collectFatalErrors(page);
    await openJuly(page, { rdwH: 4, rdwM: 0 });   // 4h typed earlier; the calendar says 8
    await expect(page.locator('#rdwH')).toHaveValue('4');
    await expect(page.locator('#fillFromRosterBtn')).toHaveText('Replace with calendar values');
    await page.locator('#fillFromRosterBtn').click();
    await expect(page.locator('#rdwH')).toHaveValue('8');
    await expect(page.locator('#fillFromRosterBtn'), 'every row matches: a tap would change nothing, so the button goes').toBeHidden();
    await page.locator('#rdwH').fill('5'); await page.locator('#rdwH').press('Tab');
    await expect(page.locator('#fillFromRosterBtn'), 'and is back as soon as a figure differs').toBeVisible();
    const before = await page.locator('#netDisplay').textContent();
    await page.locator('#fillFromRosterBtn').focus(); await page.keyboard.press('Enter');
    await expect(page.locator('#rosterDaysToggle'), 'the keyboard’s place passes to what stands there now').toBeFocused();
    const after = await page.locator('#netDisplay').textContent();
    expect(after, 'premise: the fill moved the take-home').not.toBe(before);
    await expect(page.locator('#rosterHintText')).toContainText(`. Take\u2011home ${before} → ${after}`);
    // Every figure stays gold — it came from the calendar — and none is dashed, counted or "not saved".
    expect((await goldRows(page)).length, 'premise: the filled figures are gold').toBeGreaterThan(0);
    expect(await unsavedRows(page)).toEqual([]);
    await expect(page.locator('#saveStatus')).toHaveText('✓ Entries saved for this payslip');
    await expect(page.locator('#rosterRows .roster-row--unsaved')).toHaveCount(0);
    await expect(page.locator('#rosterRows [data-cat="rdw"]')).toHaveClass(/roster-row--matched/);
    expect(errors, `fatal errors: ${errors.join(', ')}`).toHaveLength(0);
});

test('paycalc: typing anything saves the calendar\'s figures with it, and nothing is left dashed', async ({ page }) => {
    await openJuly(page);
    expect((await unsavedRows(page)).length, 'premise: figures shown, not saved').toBeGreaterThan(0);
    await page.locator('#otH').fill('1');
    await expect.poll(() => unsavedRows(page)).toEqual([]);
    await expect(page.locator('#saveStatus')).toHaveText('✓ Entries saved for this payslip');
    await expect(page.locator('#rdwH'), 'the RDW is still the calendar’s, saved').toHaveClass(/roster-suggested/);
});

test('paycalc: reload — a saved figure is not dashed; one the calendar has since changed is, until its row is selected', async ({ page }) => {
    await openJuly(page);
    await page.locator('#fillFromRosterBtn').click();
    await expect(page.locator('#saveStatus')).toHaveText('✓ Entries saved for this payslip');
    await page.reload();
    await calendarLoaded(page);
    await expect(page.locator('#rdwH')).toHaveClass(/roster-suggested/);
    expect(await unsavedRows(page), 'saved and gold, after a reload, is nothing unsaved').toEqual([]);
    await expect(page.locator('#saveStatus')).toHaveText('✓ Entries saved for this payslip');

    await page.evaluate(() => sessionStorage.setItem('rdwTimes', '06:00-22:00'));
    await page.reload();
    await calendarLoaded(page);
    await expect(page.locator('#rdwH')).toHaveValue('16');
    await expect.poll(() => unsavedRows(page)).toEqual(['rdw']);
    await expect(page.locator('#rdwH')).toHaveClass(/roster-unsaved/);
    await expect(page.locator('#rdwM'), 'its minutes too: half a figure is not one').toHaveClass(/roster-unsaved/);
    await expect(page.locator('#sunH'), 'a row still as saved is not').not.toHaveClass(/roster-unsaved/);
    await expect(page.locator('#saveStatus')).toHaveText(
        '✓ Entries saved, except 1 figure from your calendar — select its row under “From your calendar” to save it');
    const row = page.locator('#rosterRows [data-cat="rdw"]');
    await expect(row).toHaveClass(/roster-row--unsaved/);
    await row.click();
    await expect.poll(() => unsavedRows(page)).toEqual([]);
    await expect(page.locator('#saveStatus')).toHaveText('✓ Entries saved for this payslip');
    await expect(page.locator('#rosterRows [data-cat="rdw"]')).toHaveClass(/roster-row--matched/);
});

// The owner's decision (22 Dec 2026, put back 27 Dec 2026): emptied on this visit it stays empty, on the next it is offered again.
test('paycalc: a suggestion emptied comes back after a reload, in gold and not saved', async ({ page }) => {
    await openJuly(page);
    await expect(page.locator('#rdwH'), 'premise: the calendar gives it').toHaveValue('8');
    await page.locator('#rdwH').fill('');   // the 00 beside it goes too
    await expect(page.locator('#saveStatus')).toHaveText('✓ Entries saved for this payslip');
    await page.reload();
    await calendarLoaded(page);
    await expect(page.locator('#rdwH')).toHaveValue('8');
    await expect(page.locator('#rdwH')).toHaveClass(/roster-suggested/);
    expect(await unsavedRows(page), 'offered, not entered').toEqual(['rdw']);
});

// Most shifts have minutes. A 0 typed over 17h 25m left the calendar's 25 saved and paid, and deleting those brought the whole 17h 25m back.
for (const [typed, back] of /** @type {[string, string[]][]} */ ([['0', ['0', '']], ['', ['17', '25']]])) {
    test(`paycalc: a Sunday of 17h 25m with its hours ${typed ? 'typed 0' : 'deleted'} loses its minutes with them, and is ${typed ? 'still 0' : 'offered again'} next time`, async ({ page }) => {
        await openJuly(page);
        const hours = page.locator('#sunH'), minutes = page.locator('#sunM');
        await expect(hours).toHaveValue('17'); await expect(minutes, 'premise').toHaveValue('25');
        await hours.fill(typed);
        await expect(minutes).toHaveValue('');
        await expect(page.locator('#saveStatus')).toHaveText('✓ Entries saved for this payslip');
        const now = await page.locator('#netDisplay').textContent();
        await page.reload(); await calendarLoaded(page);
        await expect(hours).toHaveValue(back[0]); await expect(minutes).toHaveValue(back[1]);
        if (typed) await expect(page.locator('#netDisplay')).toHaveText(/** @type {string} */ (now));
        else await expect(hours).toHaveClass(/roster-suggested/);
    });
}

// A figure of only minutes has no hours to type over, and the help still says to type 0 in them.
test('paycalc: a 0 typed in the hours of a calendar’s half hour is none of it, now and next time', async ({ page }) => {
    await page.addInitScript(() => sessionStorage.setItem('rdwTimes', '08:00-08:30'));
    await openJuly(page);
    const hours = page.locator('#rdwH'), minutes = page.locator('#rdwM');
    await expect(minutes, 'premise: the calendar gives half an hour').toHaveValue('30');
    await expect(hours, 'a 0 here is only ever one somebody typed').toHaveValue('');
    for (const box of [hours, minutes]) await expect(box, 'one figure, one edge').toHaveClass(/roster-unsaved/);
    await hours.fill('0');
    await expect(minutes).toHaveValue('');
    await page.reload(); await calendarLoaded(page);
    await expect(hours).toHaveValue('0'); await expect(minutes).toHaveValue('');
    await expect(page.locator('#rosterRows [data-cat="rdw"]')).toContainText('None entered');
});

// …whoever's the figure is: one changed on an earlier visit is theirs, and a 0 over it left its minutes, and then the calendar's hours came back.
test('paycalc: a Sunday changed to 16h 25m, then to 0 on the next visit, is 0 on the one after', async ({ page }) => {
    await openJuly(page);
    await page.locator('#sunH').fill('16');
    for (const typed of ['0', null]) {
        await page.reload(); await calendarLoaded(page);
        if (typed === null) break;
        await expect(page.locator('#sunM'), 'premise').toHaveValue('25');
        await page.locator('#sunH').fill(typed);
        await expect(page.locator('#saveStatus')).toHaveText('✓ Entries saved for this payslip');
    }
    await expect(page.locator('#sunH')).toHaveValue('0');
    await expect(page.locator('#sunM')).toHaveValue('');
});

// On a phone a tap on the calendar's row leaves the keyboard up, so the box is never left: 30 minutes of the figure deleted came back beside the next one.
test('paycalc: 7h 30m deleted, the calendar’s 8h taken, and 9 typed over it is 9h, not 9h 30m', async ({ page }, info) => {
    test.skip(!isTouchProject(info), 'with a mouse, pressing the row leaves the box');
    await openJuly(page);
    const hours = page.locator('#rdwH'), minutes = page.locator('#rdwM');
    await hours.fill('7'); await minutes.fill('30'); await minutes.blur();
    await hours.tap();
    await page.keyboard.press('ControlOrMeta+a'); await page.keyboard.press('Backspace');
    await expect(minutes, 'premise: its minutes went with it').toHaveValue('');
    await page.locator('#rosterRows [data-cat="rdw"]').tap();
    await expect(hours).toHaveValue('8'); await expect(minutes).toHaveValue('00');
    await expect(hours, 'premise: the keyboard is still up').toBeFocused();
    await page.keyboard.press('ControlOrMeta+a'); await page.keyboard.press('Backspace'); await page.keyboard.type('9');
    await expect(hours).toHaveValue('9'); await expect(minutes).toHaveValue('00');
});

// The payslip is in another app, or an email: the page lets go of the box as it is put away. Nothing is kept for it unseen (paycalc-hours-inputs.js).
test('paycalc: 7h 30m with the 7 deleted, a look at another app, and 6 typed is 6h, its minutes blank to be typed again', async ({ page }) => {
    await openJuly(page);
    const hours = page.locator('#rdwH'), minutes = page.locator('#rdwM');
    await hours.fill('7'); await minutes.fill('30'); await minutes.blur();
    await hours.click(); await hours.fill('');
    await expect(minutes).toHaveValue('');
    const putAway = (/** @type {boolean} */ hidden) => page.evaluate((h) => { Object.defineProperty(document, 'hidden', { value: h, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); }, hidden);
    await putAway(true);
    await expect(hours, 'premise: the page let go of the box').not.toBeFocused();
    await putAway(false);
    await hours.click(); await page.keyboard.type('6');
    await expect(hours).toHaveValue('6'); await expect(minutes).toHaveValue('');
    await minutes.click(); await page.keyboard.type('30');
    await page.reload(); await calendarLoaded(page);
    await expect(hours).toHaveValue('6'); await expect(minutes, 'saved with them').toHaveValue('30');
});

// The same payslip read again is the same visit: a tax code changed in another window brought the calendar's hours back in gold, and the next save paid them.
test('paycalc: a row emptied stays empty when another window changes a setting', async ({ page }) => {
    await openJuly(page);
    await expect(page.locator('#rdwH'), 'premise: the calendar gives it').toHaveValue('8');
    await page.locator('#rdwH').fill('');
    await expect(page.locator('#saveStatus')).toHaveText('✓ Entries saved for this payslip');
    const key = await page.evaluate(async () => { const { SK } = await import('./paycalc-migrations.js');
        localStorage.setItem(SK.code, '1000L'); window.dispatchEvent(new StorageEvent('storage', { key: SK.code })); return SK.code; });
    expect(key).toMatch(/code/);
    await expect(page.locator('#taxCode')).toHaveValue('1000L');
    await calendarLoaded(page);
    await expect(page.locator('#rdwH')).toHaveValue('');
    await expect(page.locator('#saveStatus')).toHaveText('✓ Entries saved for this payslip');
    expect(await unsavedRows(page)).toEqual([]);
});

// Owner, 2 Jan 2027. It said "✓ Entries saved", and the calendar's 8h were back in the estimate on the next visit.
test('paycalc: a 0 typed over the calendar’s hours is still 0 after a reload, pays nothing, and the row gives the hours back', async ({ page }) => {
    await openJuly(page);
    await expect(page.locator('#rdwH'), 'premise: the calendar gives it').toHaveValue('8');
    const with8 = await page.locator('#netDisplay').textContent();
    await page.locator('#rdwH').fill('0');
    await expect(page.locator('#saveStatus')).toHaveText('✓ Entries saved for this payslip');
    const without = await page.locator('#netDisplay').textContent();
    expect(without).not.toBe(with8);
    await page.reload();
    await calendarLoaded(page);
    await expect(page.locator('#rdwH')).toHaveValue('0');
    await expect(page.locator('#rdwH')).not.toHaveClass(/roster-suggested/);
    await expect(page.locator('#netDisplay')).toHaveText(/** @type {string} */ (without));
    expect(await unsavedRows(page)).toEqual([]);
    const row = page.locator('#rosterRows [data-cat="rdw"]');
    await expect(row).toContainText('None entered');
    await expect(row).toContainText('Calendar: 8h');
    await row.click();
    await expect(page.locator('#rdwH')).toHaveValue('8');
    await expect(page.locator('#netDisplay')).toHaveText(/** @type {string} */ (with8));
});

test('paycalc: Clear all entries — a box the clear emptied is never counted', async ({ page }) => {
    await openJuly(page, undefined, { flowing: true });
    expect((await unsavedRows(page)).length, 'premise: figures shown, not saved').toBeGreaterThan(0);
    // The clock STOPS here: the page needed it flowing to load, but the gap between the taps must be the page's, not the
    // runner's (a second tap inside the double-tap guard is ignored). Only `runFor` moves it from here. The pause lands
    // FIVE SECONDS ahead, not a moment: `pauseAt` only moves forward, and the flowing clock passed a +10 ms target on a
    // busy runner before the call arrived ("Cannot fast-forward to the past"). Nothing is armed yet, so the jump is harmless.
    const now = await page.evaluate(() => Date.now());
    await page.clock.pauseAt(now + 5_000);
    await page.locator('#clearBtn').click();
    await expect(page.locator('#clearBtn')).toHaveText(/Select again to confirm/);
    await page.clock.runFor(1000);   // a second tap, not the arming tap's own gesture
    await page.locator('#clearBtn').click();
    await expect(page.locator('#rdwH')).toHaveValue('');
    expect(await unsavedRows(page)).toEqual([]);
    await expect(page.locator('#saveStatus')).toHaveText('No entries saved for this payslip');
});

test('paycalc: another tab saving the same figures takes the dashes away here', async ({ page }) => {
    await openJuly(page);
    expect((await unsavedRows(page)).length, 'premise: figures shown, not saved').toBeGreaterThan(0);
    // The other tab filled the payslip: the same figures this screen shows, now stored, then its `storage` event.
    await page.evaluate(() => {
        const ids = [...document.querySelectorAll('#hoursCard input.roster-suggested')].map(el => /** @type {HTMLInputElement} */ (el));
        const data = Object.fromEntries(ids.filter(el => el.value !== '').map(el => [el.id, Number(el.value)]));
        const key = 'myb_pc_gmiller_p' + /** @type {HTMLSelectElement} */ (document.getElementById('periodSelect')).value;
        localStorage.setItem(key, JSON.stringify(data));
        window.dispatchEvent(new StorageEvent('storage', { key }));
    });
    await expect.poll(() => unsavedRows(page)).toEqual([]);
    await expect(page.locator('#saveStatus')).toHaveText('✓ Entries saved for this payslip');
});

test('paycalc: the stale-RDW clear — the emptied RDW box is not counted, the Saturday that took its hours is', async ({ page }) => {
    await page.addInitScript(() => {
        if (!sessionStorage.getItem('satType')) sessionStorage.setItem('satType', 'rdw');
        sessionStorage.setItem('noRdw', '1');   // the Saturday's RDW is the only one, so the box it leaves is empty
    });
    await openJuly(page);
    await page.locator('#fillFromRosterBtn').click();
    await expect(page.locator('#rdwH'), 'premise: the Saturday recorded as RDW, filled and saved').not.toHaveValue('');
    await expect(page.locator('#saveStatus')).toHaveText('✓ Entries saved for this payslip');
    await page.evaluate(() => sessionStorage.setItem('satType', 'shift'));   // the same day, now a moved working day
    await page.reload();
    await calendarLoaded(page);
    await expect(page.locator('#rdwH'), 'premise: the calendar no longer gives the RDW, so its box is emptied').toHaveValue('');
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('myb_pc_gmiller_p'
        + /** @type {HTMLSelectElement} */ (document.getElementById('periodSelect')).value) ?? '{}').rdwH), 'premise: storage still holds it').toBe(8);
    await expect.poll(() => unsavedRows(page), 'the emptied RDW box is not a figure to keep; the Saturday is').toEqual(['sat']);
    await expect(page.locator('#saveStatus')).toHaveText(/^✓ Entries saved, except 1 figure from your calendar/);
    // SAVED FOR SOMETHING ELSE, AND OPENED AGAIN: the day is paid once. Kept from the saved copy, the RDW came back as the member's own beside the Saturday
    // (v31.84, for an hour on 1 Jan 2027: £148 too much, under “✓ Entries saved”).
    await page.locator('#peerPlus').click(); await page.locator('#peerMinus').click();
    const net = await page.locator('#netDisplay').textContent() ?? '';
    const hours = () => page.evaluate(() => { const d = JSON.parse(localStorage.getItem('myb_pc_gmiller_p' + /** @type {HTMLSelectElement} */ (document.getElementById('periodSelect')).value) ?? '{}'); return [d.rdwH, d.satH > 0]; });
    expect(await hours()).toEqual([0, true]);
    await page.reload();
    await calendarLoaded(page);
    await expect(page.locator('#rdwH')).toHaveValue('');
    await expect(page.locator('#netDisplay')).toHaveText(net);
    await expect(page.locator('#saveStatus')).toHaveText('✓ Entries saved for this payslip');
});

// THE KIND OF WORK GONE ALTOGETHER (whole-app check, 1 Jan 2027). A rest day worked, filled and saved, then deleted in Admin: the box emptied on screen only, the card's £ left
// it out, the saved entries and the year so far kept it, and the page said "✓ Entries saved", ticked every row and hid the button.
test('paycalc: a filled figure whose record has gone — the save line names it, Replace or the next save takes it off what is saved, and typing it keeps it', async ({ page }) => {
    await openJuly(page);
    await page.locator('#fillFromRosterBtn').click();
    await expect(page.locator('#rdwH'), 'premise: the rest day worked, filled').toHaveValue('8');
    const saved = async () => (await page.evaluate(() => JSON.parse(localStorage.getItem('myb_pc_gmiller_p'
        + /** @type {HTMLSelectElement} */ (document.getElementById('periodSelect')).value) ?? '{}'))).rdwH;
    expect(await saved(), 'premise: and saved').toBe(8);
    await page.evaluate(() => sessionStorage.setItem('noRdw', '1'));
    await page.reload();
    await calendarLoaded(page);
    await expect(page.locator('#rdwH')).toHaveValue('');
    expect(await saved(), 'looking at a payslip saves nothing').toBe(8);
    const status = page.locator('#saveStatus'), button = page.locator('#fillFromRosterBtn');
    await expect(status).toHaveText(/^✓ Entries saved, but your calendar no longer has the Rest Day Working hours\. Select Replace with calendar values/);
    await expect(page.locator('#rosterRows .roster-row--matched').first(), 'premise: every row left matches, which alone hides the button').toBeVisible();
    await expect(button).toHaveText('Replace with calendar values');
    await expect(button).toBeEnabled();
    const net = await page.locator('#netDisplay').textContent();
    await button.click();
    await expect(page.locator('#rosterHintText')).toContainText(/cleared Rest Day Working/i);
    expect(await saved()).toBe(0);
    await expect(page.locator('#netDisplay'), 'the £ above had left it out already').toHaveText(net ?? '');
    await expect(status).toHaveText('✓ Entries saved for this payslip');
    await expect(button).toBeHidden();
});

// The line said to select Replace, which wrote over a Saturday they had typed as well, and there is no undo (2 Jan 2027).
test('paycalc: …and what the line says to do leaves the figures they typed alone', async ({ page }) => {
    await openJuly(page);
    await page.locator('#fillFromRosterBtn').click();
    await page.locator('#satH').fill('8'); await page.locator('#satM').fill('0');
    await page.evaluate(() => sessionStorage.setItem('noRdw', '1'));
    await page.reload(); await calendarLoaded(page);
    await expect(page.locator('#saveStatus')).toContainText('They come off the next time you change your hours');
    await clickInView(page.locator('#peerPlus'));
    await expect(page.locator('#saveStatus')).toHaveText('✓ Entries saved for this payslip');
    await page.evaluate(() => sessionStorage.removeItem('noRdw'));   // and the shift put back on the calendar is offered, as it would not be over a typed 0
    await page.reload(); await calendarLoaded(page);
    await expect(page.locator('#satH')).toHaveValue('8');
    await expect(page.locator('#rdwH')).toHaveValue('8');
    await expect(page.locator('#rdwH')).toHaveClass(/roster-suggested/);
});

// What is folded away on screen is not there for a screen reader either: it read "Boxing Day is on this payslip" in July, and a breakdown whose button says closed.
test('paycalc: the Boxing Day banner and the closed breakdown are hidden from everybody, and there when they are shown', async ({ page }) => {
    await openJuly(page);
    const lines = page.locator('#bdRows');
    await expect(lines).toBeHidden();
    await page.locator('.bd-btn').first().click();
    await expect(lines).toBeVisible();
    await page.locator('.bd-btn').first().click();
    await expect(lines).toBeHidden();
    await expect(page.locator('#boxingBanner')).toHaveCSS('visibility', 'hidden');   // no height is not enough for a screen reader; asked last, as everything is hidden while the page loads
    await page.emulateMedia({ media: 'print' });
    await expect(lines, 'closed on screen, and on paper all the same').toBeVisible();
    await expect(lines.locator('xpath=ancestor-or-self::*[contains(@class,"bd-body")]'), 'paper does not wait for it').toHaveCSS('transition-property', 'none');
});

// Fill this tax year from Calendar (v22.06)
// The rules are unit-tested (paycalc-fill-year.test.mjs); only a browser can prove the WIRING —
// that the button the "Not entered yet" line offers runs the real engine against the real
// storage, that the receipt lands, and that a period the member ENTERED survives the bulk write.

test('paycalc: Fill-the-year fills the empty paid periods, receipts by date, and spares entered data', async ({ page }) => {
    const errors = collectFatalErrors(page);
    await page.clock.setFixedTime(PAY_2026_27_DAY);   // inside 2026/27, the year p51 belongs to — see above
    await seedSession(page);
    // One period the member typed by hand — the untouchable one. The 8 May 2026 payslip is long paid;
    // 7h of Saturday is unmistakably hand-shaped data, and that payslip's calendar would suggest far more
    // (three rostered Saturdays, Easter Monday and a Sunday), so a bulk fill over it cannot hide.
    // STORAGE KEYS USE THE INTERNAL PERIOD NUMBER, NOT THE PRINTED ONE: 8 May 2026 is p51 (the 13 Feb
    // 2026 anchor is p48, the range runs p37–p62) and prints as P8. This seeded `p2` until 7 Nov 2026
    // (test audit) — a key no period reads, so "the entered period survived" could not fail.
    const ENTERED = JSON.stringify({
        satH: 7, satM: 0, bhH: 0, bhM: 0, bhOtH: 0, bhOtM: 0, otH: 0, otM: 0,
        rdwH: 0, rdwM: 0, sunH: 0, sunM: 0, boxH: 0, boxM: 0, peer: 0,
        slSkip: false, otherAdj: 0, actualNet: null,
    });
    await page.addInitScript((entered) => {
        // 'G. Miller' → memberSlug 'gmiller'; the trailing _ is pcPrefix's namespace separator.
        localStorage.setItem('myb_pc_gmiller_p51', entered);
    }, ENTERED);
    await page.goto('/paycalc.html');
    await expect(page.locator('#periodSelect option').first()).toBeAttached();

    // The year block is in its slim or full state, naming what the button fixes.
    const block = page.locator('#ytdYearSoFar');
    // VISIBLE, not merely present (v22.08): this block used to live inside the YTD card's
    // collapsed body, where toContainText passed and clickInView clicked — against a control no
    // human could see. The assertion class this test now belongs to is "a member can do this".
    await expect(block).toBeVisible();
    await expect(block).toContainText('Not entered yet');
    await expect(page.locator('#fillYearBtn')).toBeVisible();
    const lumpBefore = await page.locator('#backPayTotalAmt').textContent();
    await clickInView(page.locator('#fillYearBtn'));

    // The receipt: filled payslips BY DATE, plus the review-before-relying line.
    await expect(block.locator('.yearso-receipt')).toContainText(/Filled \d+ payslips? from your calendar/);
    await expect(block.locator('.yearso-receipt')).toContainText('Review the suggested hours');

    // The back-pay lump accrues from those hours too (whole-app check, 10 Nov 2026): it
    // moves with the fill, to exactly what a fresh look at the payslip gives.
    const lumpAfter = await page.locator('#backPayTotalAmt').textContent();
    expect(lumpAfter, 'the fill moves the lump at once — the filled hours sit inside the award window').not.toBe(lumpBefore);
    const viewed = await page.locator('#periodSelect').inputValue();
    await page.locator('#periodSelect').selectOption(String(Number(viewed) - 1));
    await page.locator('#periodSelect').selectOption(viewed);
    await expect(page.locator('#backPayTotalAmt')).toHaveText(lumpAfter ?? '');

    // The entered period survived byte-for-byte — rule 1, proven against real storage. The whole string, as the
    // sentence says: one field read back (`satH`) passed a fill that rewrote every other figure beside it.
    expect(await page.evaluate(() => localStorage.getItem('myb_pc_gmiller_p51')), 'not one byte of the entered payslip moved').toBe(ENTERED);
    // …and at least one previously-empty paid period now holds data plus its gold snapshot.
    const filled = await page.evaluate(() => {
        const out = [];
        for (const k of Object.keys(localStorage)) {
            if (/^myb_pc_gmiller_p\d+$/.test(k) && k !== 'myb_pc_gmiller_p51') out.push(k);
        }
        return out.map(k => ({ k, data: JSON.parse(localStorage.getItem(k) ?? '{}'), snap: !!localStorage.getItem(k.replace(/_p(\d+)$/, '_snap_$1')) }));
    });
    expect(filled.length).toBeGreaterThan(0);
    expect(filled.every(f => f.snap), 'every bulk fill must carry its roster-suggested snapshot').toBe(true);

    // THE FIGURES WRITTEN ARE EACH PAYSLIP'S OWN (test audit, 22 Dec 2026). A count of keys and a snapshot beside each
    // said nothing about WHAT was stored: with the fill pricing every payslip from the year's FIRST payslip's calendar,
    // all of the above passed. So each filled payslip that holds hours is opened, and its own calendar asked: a stored
    // figure the calendar agrees with is "saved" with nothing beside it, and one it does not is shown changed, dashed
    // and counted on the save line. (The unit suite holds the rules; only this holds which payslip the page asked for.)
    const withHours = filled.filter(f => ['satH', 'sunH', 'bhH', 'bhOtH', 'otH', 'rdwH', 'boxH'].some(h => f.data[h] > 0));
    expect(withHours.length, 'premise: the fill wrote hours, not only "nothing special" ticks').toBeGreaterThan(1);
    expect(new Set(withHours.map(f => JSON.stringify(f.data))).size,
        'premise: the year’s payslips do not all hold one set of hours, so one payslip’s figures in another would show').toBeGreaterThan(1);
    for (const f of withHours) {
        const num = /** @type {RegExpMatchArray} */ (f.k.match(/_p(\d+)$/))[1];
        await page.locator('#periodSelect').selectOption(num);
        await expect(page.locator('#rosterStateBadge'), `payslip ${num}: its calendar loaded`).toContainText('Includes recorded changes', { timeout: 10000 });
        await expect(page.locator('#saveStatus'), `payslip ${num}: what the fill stored is what its own calendar gives`)
            .toHaveText('✓ Entries saved for this payslip');
        await expect(page.locator('#rosterRows .roster-row--unsaved, #rosterRows .roster-row--differs'), `payslip ${num}: no row disagrees`).toHaveCount(0);
        expect(await page.evaluate((k) => localStorage.getItem(k), f.k), `payslip ${num}: looking at it wrote nothing`).toBe(JSON.stringify(f.data));
    }

    expect(errors, `fatal errors: ${errors.join(', ')}`).toHaveLength(0);
});

// THE FILL BUTTON TELLS THE TRUTH (v21.67)
// "Replace with calendar values doesn't work" survived two fixes aimed at the tap because the
// button's FEEDBACK could not distinguish working from not: "✓ Filled" was shown unconditionally,
// the fill deliberately covers special-rate categories only (never standard weekday hours), and a
// failed shift-changes fetch silently fell back to base-only counts. These assert the honest
// states: a real fill NAMES what it filled, and a payslip with nothing fillable shows no card at
// all (the pre-existing model, pinned here so a regression can't leave an enabled no-op button).
test('paycalc: the calendar fill names what it filled', async ({ page }) => {
    const errors = collectFatalErrors(page);
    await page.clock.setFixedTime(new Date('2026-07-15T09:00:00Z'));
    await seedSession(page);
    await seedMember(page);
    await page.goto('/paycalc.html');
    await expect(page.locator('#rosterHintBar')).toBeVisible({ timeout: 10000 });
    await expect(page.locator('#fillFromRosterBtn')).toBeEnabled();
    await page.locator('#fillFromRosterBtn').click();
    // The toast must name the categories it wrote — an unnamed "✓ Filled" is how a member
    // expecting weekday hours reads a working button as broken.
    await expect(page.locator('#rosterHintText')).toContainText(/✓ Filled .*(Saturday|Sunday|Rest Day Working|Overtime|Bank Holiday)/);
    expect(errors, 'Uncaught JS exceptions on calendar fill').toHaveLength(0);
});

// A whole-hour fill shows "16 : 00", not "16 : 0" (polish round 2) — and that is DISPLAY ONLY: what
// is saved is the number 0, exactly as before, and a reload restores the same saved period. Two
// recorded rest days worked, 8h each, is the owner's reported case (RDW filled as 16h).
test('paycalc: a calendar fill shows two-digit minutes and saves the same number', async ({ page }) => {
    const errors = collectFatalErrors(page);
    await page.clock.setFixedTime(new Date('2026-07-15T09:00:00Z'));
    await page.addInitScript(() => {
        const w = /** @type {any} */ (window);
        w.__E2E = { ...(w.__E2E || {}), docs: [
            { id: 'r1', memberName: 'G. Miller', date: '2026-07-01', type: 'rdw', value: '06:00-14:00', source: 'manual' },
            { id: 'r2', memberName: 'G. Miller', date: '2026-07-02', type: 'rdw', value: '06:00-14:00', source: 'manual' },
        ] };
    });
    await seedSession(page);
    await seedMember(page);
    await page.goto('/paycalc.html');
    await expect(page.locator('#rosterHintBar')).toBeVisible({ timeout: 10000 });
    await page.locator('#fillFromRosterBtn').click();
    await expect(page.locator('#rosterHintText')).toContainText(/✓ Filled .*Rest Day Working/);
    await expect(page.locator('#rdwH')).toHaveValue('16');
    await expect(page.locator('#rdwM'), 'a filled zero-minute box reads "00", like its placeholder').toHaveValue('00');

    const pNum = await page.locator('#periodSelect').inputValue();
    const stored = () => page.evaluate(k => JSON.parse(localStorage.getItem(k) || '{}'), `myb_pc_gmiller_p${pNum}`);
    await expect.poll(async () => (await stored()).rdwH).toBe(16);
    const before = await stored();
    expect(before.rdwM, 'the saved minutes are the NUMBER 0, not the display text').toBe(0);

    await page.reload();
    await expect(page.locator('#rdwH')).toHaveValue('16');
    expect(await stored(), 'a reload restores the same saved period').toEqual(before);
    expect(errors, 'Uncaught JS exceptions on the minutes fill').toHaveLength(0);
});

test('paycalc: a payslip with nothing fillable shows no roster card (never an enabled no-op button)', async ({ page }) => {
    await withInventedMember(page, { name: 'Q. Fixedexample', rosterType: 'fixed' });
    const errors = collectFatalErrors(page);
    // Q. Fixedexample's fixed line is Mon–Fri only; her P16 2026 window carries no bank holiday, so every
    // special-rate count is zero — getRosterSuggestion returns null and the card must hide.
    await page.clock.setFixedTime(new Date('2026-06-20T09:00:00Z'));
    await seedSession(page, 'Q. Fixedexample');
    await seedMember(page, 'Q. Fixedexample');
    await page.goto('/paycalc.html');
    await payPageReady(page);   // the card ships hidden, so its absence means something only once the calendar has answered
    await expect(page.locator('#rosterHintBar')).toBeHidden();
    expect(errors, 'Uncaught JS exceptions on the empty roster card').toHaveLength(0);
});

// REPLACE CAN GO DOWN TO NOTHING — AND ONLY ON COMPLETE DATA (v21.68)
// The member-reported case that outlived three releases: a bank holiday shift removed in admin,
// stale hours still in the field, and Replace refusing to touch them — the zero-skip guard meant
// replace could overwrite values with values but never with nothing, so the member had to do it
// by hand while the phantom premium hours overstated the estimate. The pair below pins both
// directions: zero clears WHEN the calendar data is complete, and never when it is not — clearing
// on base-only counts could wipe real hours whose recorded changes simply failed to load.
/** The bank holiday hours STORED for the payslip on screen (null when nothing is). @param {import('@playwright/test').Page} page @param {string} name */
const savedBh = (page, name) => page.evaluate((pre) => {
    const raw = localStorage.getItem(pre + /** @type {HTMLSelectElement} */ (document.getElementById('periodSelect')).value);
    return raw === null ? null : JSON.parse(raw).bhH;
}, `myb_pc_${memberSlug(name)}_p`);

test('paycalc: Replace clears stale hours the calendar no longer shows', async ({ page }) => {
    const errors = collectFatalErrors(page);
    await page.clock.setFixedTime(new Date('2026-07-15T09:00:00Z'));
    await seedSession(page);
    await seedMember(page);
    await page.goto('/paycalc.html');
    await expect(page.locator('#rosterHintBar')).toBeVisible({ timeout: 10000 });
    // Her scenario: hours left behind in a category the calendar now says none for, after the shift
    // was removed in admin. Bank holiday is ROSTER-derived, which is what makes its zero assertable
    // (see CLEARABLE_CATS in paycalc-roster-hint.js).
    //
    // Period 56 is chosen, not incidental: it CONTAINS a bank holiday (so the BH input renders —
    // it is a conditional row, and outside such a period the field is hidden and unfillable) while
    // the member is not rostered on it (so the count is zero). That pair is what this test needs
    // and most periods do not have it.
    await page.locator('#periodSelect').selectOption('56');
    await expect(page.locator('#bhH')).toBeVisible();
    await page.locator('#bhH').fill('7');
    await expect.poll(() => savedBh(page, 'G. Miller'), 'premise: the stale 7 hours are SAVED, which is where the estimate reads them').toBe(7);
    await page.locator('#fillFromRosterBtn').click();
    await expect(page.locator('#rosterHintText')).toContainText(/cleared Bank Holiday Rostered/);
    await expect(page.locator('#bhH')).toHaveValue('');
    // The box is not the payslip: the year so far, the premium and the back pay read STORAGE.
    expect(await savedBh(page, 'G. Miller'), 'the clear is saved — the 7 hours are out of storage, not only off the screen').toBe(0);
    expect(errors, 'Uncaught JS exceptions clearing stale hours').toHaveLength(0);
});

// THE SAME CLEAR, WHEN NOTHING ELSE IS SPECIAL ON THE PAYSLIP (whole-app review, Nov 2026). The test
// above passes because period 56 holds other special-rate days for its member, which keep the card on
// screen. For a fixed Monday–Friday line whose one bank holiday became leave, the calendar's answer is
// "nothing at all": getRosterSuggestion returned null, the card hid, and Replace returned before its
// clear — so the stale 7h stayed in the estimate, the HPP figure and the year totals.
test('paycalc: Replace clears stale hours even when the calendar has nothing else special', async ({ page }) => {
    await withInventedMember(page, { name: 'Q. Fixedexample', rosterType: 'fixed' });
    const errors = collectFatalErrors(page);
    await page.clock.setFixedTime(new Date('2026-07-15T09:00:00Z'));
    await seedSession(page, 'Q. Fixedexample');
    await seedMember(page, 'Q. Fixedexample');
    await page.addInitScript(() => {
        const w = /** @type {any} */ (window); w.__E2E = w.__E2E || {};
        // Her rostered Summer bank holiday (Mon 31 Aug 2026), booked as leave.
        w.__E2E.docs = [{ id: 'bh-al', memberName: 'Q. Fixedexample', date: '2026-08-31', type: 'annual_leave', value: 'AL', note: '' }];
    });
    await page.goto('/paycalc.html');
    await page.locator('#periodSelect').selectOption('56');
    await expect(page.locator('#bhH')).toBeVisible();
    await page.locator('#bhH').fill('7');
    await expect.poll(() => savedBh(page, 'Q. Fixedexample'), 'premise: the stale 7 hours are saved').toBe(7);
    await expect(page.locator('#rosterHintBar'), 'the card must stay on screen while there is something to clear').toBeVisible();
    await expect(page.locator('#rosterRows')).toContainText('no Saturday, Sunday or bank holiday shifts');
    await expect(page.locator('#fillFromRosterBtn')).toHaveText('Replace with calendar values');
    await page.locator('#fillFromRosterBtn').click();
    await expect(page.locator('#rosterHintText')).toContainText(/Cleared Bank Holiday Rostered/);
    await expect(page.locator('#bhH')).toHaveValue('');
    expect(await savedBh(page, 'Q. Fixedexample'), 'the clear is saved: the estimate, the premium and the year totals read storage').toBe(0);
    expect(errors, 'Uncaught JS exceptions clearing stale hours').toHaveLength(0);
});

// THE CALENDAR BUTTON IS A MAIN BUTTON AT EVERY WIDTH (v26.24, the aesthetic check of 16 Nov 2026). Fill from
// calendar — the obvious first action on the page — was 12px below 1024px, the one main button here smaller than
// Save. It is the family's size everywhere now; its longer label, "Replace with calendar values", fits one line
// from 360px and takes two balanced lines at 320px rather than clip. The show-more button under Hours wears the
// button corner with it (it was 8px under 12px fields and buttons). Read against the page's own main-button
// recipe (`.btn-action`), not a number.
test('paycalc: Fill from calendar is a main button at every width, and its longer label never clips', async ({ page }) => {
    await withInventedMember(page, { name: 'Q. Fixedexample', rosterType: 'fixed' });
    await page.clock.setFixedTime(new Date('2026-07-15T09:00:00Z'));
    await seedSession(page, 'Q. Fixedexample');
    await seedMember(page, 'Q. Fixedexample');
    await page.goto('/paycalc.html');
    await page.locator('#periodSelect').selectOption('56');
    await page.locator('#bhH').fill('3');   // not the calendar's 7h: Replace is offered only while a figure differs
    const btn = page.locator('#fillFromRosterBtn');
    await expect(btn, 'premise: there is something to replace').toBeVisible();
    await expect(btn, 'premise: the longer label is showing').toHaveText('Replace with calendar values');
    for (const width of [320, 360, 390, 1280]) {
        await page.setViewportSize({ width, height: 800 });
        const m = await btn.evaluate(el => {
            const main = /** @type {Element} */ (document.querySelector('.btn-action'));
            const more = /** @type {Element} */ (document.getElementById('hoursShowMore'));
            const range = document.createRange();
            range.selectNodeContents(el);
            return {
                size: getComputedStyle(el).fontSize, mainSize: getComputedStyle(main).fontSize,
                lines: new Set([...range.getClientRects()].map(r => Math.round(r.top))).size,
                clipped: el.scrollWidth > el.clientWidth,
                corner: getComputedStyle(more).borderTopLeftRadius,
            };
        });
        expect(m.size, `${width}px: the calendar button is the size of the page’s main buttons`).toBe(m.mainSize);
        expect(m.clipped, `${width}px: the label is never cut off`).toBe(false);
        if (width >= 360) expect(m.lines, `${width}px: the longer label fits one line`).toBe(1);
        expect(m.corner, 'the show-more button under Hours wears the small act’s corner (SATIN §0.1)').toBe('10px');
    }
});

// The first payslip asks for its recorded changes as the page opens. On a phone whose sign-in takes a moment to come back it
// was refused, and nothing asked again: the page said "Usual pattern only" for the whole visit (whole-app audit, 22 Dec 2026).
test('paycalc: recorded changes refused before the sign-in is back are asked for again once it is', async ({ page }) => {
    await page.clock.install({ time: new Date('2026-07-15T09:00:00Z') });
    await seedSession(page);
    await seedMember(page);
    await page.addInitScript(() => {
        /** @type {any} */ (window).__E2E = { ...(/** @type {any} */ (window).__E2E || {}), authUser: true, authRestoreDelayMs: 5000, failGetDocs: 'permission-denied',
            docs: [{ id: 'o1', memberName: 'G. Miller', date: '2026-07-09', type: 'rdw', value: '08:00-16:00', source: 'manual' }] };
    });
    await page.goto('/paycalc.html');
    await expect(page.locator('#rosterStateBadge'), 'premise: the first read was refused').toContainText('Usual pattern only');
    await page.evaluate(() => { /** @type {any} */ (window).__E2E.failGetDocs = false; });
    await expect(page.locator('#rosterStateBadge')).toContainText('Includes recorded changes', { timeout: 10000 });
    await expect(page.locator('#rdwH'), 'and the recorded hours are in the estimate').toHaveValue('8');
});

test('paycalc: Replace never clears on incomplete calendar data (base-only)', async ({ page }) => {
    const errors = collectFatalErrors(page);
    await page.clock.setFixedTime(new Date('2026-07-15T09:00:00Z'));
    await seedSession(page);
    await seedMember(page);
    // Every collection read rejects → the shift-changes fetch fails → 'base-only'. The missing
    // record might be exactly the hours on screen, so replace must leave them.
    await page.addInitScript(() => {
        /** @type {any} */ (window).__E2E = /** @type {any} */ (window).__E2E || {};
        /** @type {any} */ (window).__E2E.failGetDocs = true;
    });
    await page.goto('/paycalc.html');
    await expect(page.locator('#rosterHintBar')).toBeVisible({ timeout: 10000 });
    // Same period 56 as the test above, and for the same reason — a visible BH field with a zero
    // count. Here the difference is that the calendar data never arrived.
    await page.locator('#periodSelect').selectOption('56');
    await expect(page.locator('#bhH')).toBeVisible();
    await page.locator('#bhH').fill('7');
    // ...and the button must still be OFFERED here (v21.77). With the recorded changes missing,
    // "Nothing to fill this payslip" would state a fact the app has not established — and a
    // disabled button makes the tap-retries-the-fetch recovery unreachable in the one state it
    // was written for.
    await expect(page.locator('#fillFromRosterBtn')).toBeEnabled();
    await expect(page.locator('#fillFromRosterBtn')).not.toHaveText('Nothing to fill this payslip');
    await page.locator('#fillFromRosterBtn').click();
    // The fill has RUN once its receipt is spoken (the failing tap-time retry, then the base-only fill): only then
    // does the box surviving mean anything. A fixed sleep passed whether or not the fill had landed.
    await expect(page.locator('#rosterFillStatus')).not.toBeEmpty();
    await expect(page.locator('#bhH')).toHaveValue('7');
    expect(errors, 'Uncaught JS exceptions on base-only replace').toHaveLength(0);
});

// THE REGRESSION v21.68 SHIPPED AND v21.73 CLOSED. Giving Replace the power to clear made it able
// to destroy money: overtime, RDW and bank-holiday overtime exist ONLY where a shift change was
// recorded, so the calendar reading zero means "nothing on record", never "you worked none" — and
// at zero the row is not rendered at all, so nothing on screen warns the figure is at risk. A
// member who typed overtime from their own notes lost it, at time-and-a-quarter, to a button whose
// whole promise is that the calendar knows better. The two directions are not symmetrical: failing
// to clear costs a manual deletion the member can see; clearing wrongly is silent.
test('paycalc: Replace never clears hours the calendar only learns about second-hand', async ({ page }) => {
    const errors = collectFatalErrors(page);
    // Pinned like the tests around it (test audit, 21 Dec 2026): on the real clock the payslip, and whether the
    // calendar has anything to fill on it at all, changed with the day the suite ran.
    await page.clock.setFixedTime(new Date('2026-07-15T09:00:00Z'));
    await seedSession(page);
    await seedMember(page);
    await page.goto('/paycalc.html');
    await expect(page.locator('#rosterHintBar')).toBeVisible({ timeout: 10000 });

    // Typed from the member's own records. The stub Firestore holds no overrides, so every
    // override-only category reads zero AND the fetch state is 'loaded' — the exact combination
    // that made the old code delete them.
    await page.locator('#otH').fill('3');
    await page.locator('#otM').fill('45');
    await page.locator('#rdwH').fill('8');
    // Replace is offered only while a figure differs, so one the calendar DOES know is made to.
    await page.locator('#satH').fill('1'); await page.locator('#satH').press('Tab');
    await page.locator('#fillFromRosterBtn').click();
    await expect(page.locator('#rosterHintText')).toContainText(/✓ Filled/);   // the fill DID run
    await expect(page.locator('#satH'), 'premise: and it replaced what the calendar knows').not.toHaveValue('1');
    await expect(page.locator('#otH')).toHaveValue('3');
    await expect(page.locator('#otM')).toHaveValue('45');
    await expect(page.locator('#rdwH')).toHaveValue('8');
    await expect(page.locator('#rosterHintText')).not.toContainText(/cleared/i);
    expect(errors, 'Uncaught JS exceptions').toHaveLength(0);
});

// THE CONFIDENCE CHIP STAYS INSIDE ITS ROW (v23.86)
// Owner screenshot, 15 Sep 2026, from a phone: the RDW row in its "differs" state carried
// "Calendar: 24h 30m ·" and then "Includes an 8h estimate — check" running clean off the right edge
// of the row AND the card. The chip was `white-space: nowrap` inside a meta column that is ~110px
// wide at 390 once the icon, the label, "16h 30m entered" and the arrow have taken theirs. Nothing
// threw and every lane was green: an overflow paints, it does not fail. The longest chip is the
// estimate one, so that is the fixture — an Other-family day on a base REST day with no time, which
// resolveOtherPay routes to the RDW bucket at the 8h default (that is what sets defaulted8h.rdw).
test('paycalc: the "Includes an 8h estimate" chip wraps inside its row instead of running off the card', async ({ page }, testInfo) => {
    const errors = collectFatalErrors(page);
    await page.clock.setFixedTime(new Date('2026-07-15T09:00:00Z'));
    await seedSession(page);
    await seedMember(page);
    // Thu 9 Jul 2026 is a base rest day for G. Miller inside the period on screen (28 Jun – 25 Jul).
    await page.addInitScript(() => {
        /** @type {any} */ (window).__E2E = /** @type {any} */ (window).__E2E || {};
        /** @type {any} */ (window).__E2E.docs = [{
            id: 'o1', memberName: 'G. Miller', date: '2026-07-09',
            value: 'TRG', type: 'other', source: 'manual',
        }];
    });
    await page.goto('/paycalc.html');
    await expect(page.locator('#rosterHintBar')).toBeVisible({ timeout: 10000 });
    const row = page.locator('.roster-row[data-cat="rdw"]');
    await expect(row).toBeVisible();
    // The screenshot's state: hours entered that DISAGREE with the calendar, which is when the meta
    // column carries both the calendar figure and the chip beside a wide "entered" total.
    await page.locator('#rdwH').fill('16');
    await page.locator('#rdwM').fill('30');
    await expect(row).toHaveClass(/roster-row--differs/);
    const chip = row.locator('.conf-badge');
    await expect(chip).toContainText('8h estimate');
    const r = await row.boundingBox();
    const c = await chip.boundingBox();
    expect(r && c, 'row and chip must both lay out').toBeTruthy();
    // Inside the row on both sides — the failure was the right edge, but a chip pushed LEFT out of
    // its column would pass a right-edge-only check.
    expect(c.x + c.width, `chip right edge ${c.x + c.width} beyond row right edge ${r.x + r.width}`).toBeLessThanOrEqual(r.x + r.width + 0.5);
    expect(c.x, 'chip left edge before the row').toBeGreaterThanOrEqual(r.x - 0.5);
    // The box being inside the row is not enough: with `nowrap` still on, `max-width: 100%` caps the
    // BOX and the text runs out of it — same geometry, same overflow. scrollWidth sees the text.
    const innerOverflow = await chip.evaluate(el => el.scrollWidth - el.clientWidth);
    expect(innerOverflow, 'chip text runs past its own box').toBeLessThanOrEqual(1);
    // And it wraps as a chip, not as a tower: without the column's flex-wrap the chip is squeezed
    // beside the text to its narrowest word and stacks five lines high. Three lines is the ceiling.
    const lineHeight = await chip.evaluate(el => parseFloat(getComputedStyle(el).lineHeight));
    expect(c.height, `chip is ${c.height}px tall at a ${lineHeight}px line`).toBeLessThanOrEqual(lineHeight * 3 + 4);
    // And still readable once scrolled to: a chip that wraps must not lose its text to a clip
    // somewhere above it (the row sits below the fold on a phone, so scroll first — boundingBox
    // reads geometry off-screen, the viewport check does not).
    await chip.scrollIntoViewIfNeeded();
    await expect(chip).toBeInViewport({ ratio: 1 });
    await row.screenshot({ path: testInfo.outputPath('rdw-row.png') });
    expect(errors, 'Uncaught JS exceptions on the estimate chip').toHaveLength(0);
});

// The same card at 360px with the LONGEST label (the test above uses RDW, the shortest of the seven).
// A "Bank holiday overtime" row whose hours differ needed ~56px more than the row had: nothing in it
// could wrap, so the meta column was crushed to 0px and "Calendar: 8h 30m" and its chip painted over
// the arrow and out of the row. An rdw change on the 31 Aug 2026 bank holiday makes that row.
// Fitting is not enough on its own: a row that fits by SQUEEZING (the label broken over two lines,
// the meta a narrow stack) or by letting the arrow wrap to a line of its own is the same defect drawn
// differently. So the label keeps its one line and the arrow its place at the right edge, centred.
test('paycalc: the calendar rows fit a 360px phone when the hours differ, longest label included', async ({ page }, info) => {
    test.skip(!isTouchProject(info), 'a narrow phone');
    await page.setViewportSize({ width: 360, height: 800 });
    await page.clock.setFixedTime(new Date('2026-09-02T09:00:00Z'));
    await seedSession(page);
    await seedMember(page);
    await page.addInitScript(() => {
        localStorage.setItem('myb_pc_ns_migrated', '1');
        const w = /** @type {any} */ (window); w.__E2E = w.__E2E || {};
        w.__E2E.docs = [{ id: 'b1', memberName: 'G. Miller', date: '2026-08-31', type: 'rdw', value: '06:00-14:30', source: 'manual' }];
    });
    await page.goto('/paycalc.html?payday=2026-09-18');
    await expect(page.locator('.roster-row[data-cat="bhOt"]')).toBeVisible({ timeout: 10000 });
    for (const cat of await page.locator('.roster-row').evaluateAll(els => els.map(e => e.getAttribute('data-cat')))) {
        await page.locator(`#${cat}H`).fill('16');
        await page.locator(`#${cat}M`).fill('30');
    }
    await expect(page.locator('.roster-row:not(.roster-row--differs)')).toHaveCount(0);
    const rows = await page.locator('.roster-row').evaluateAll(els => els.map(row => {
        const r = row.getBoundingClientRect();
        const out = [...row.children].filter(c => c.getClientRects().length && !c.classList.contains('visually-hidden'))
            .filter(c => { const b = c.getBoundingClientRect(); return b.left < r.left - 0.5 || b.right > r.right + 0.5; })
            .map(c => c.className);
        const meta = /** @type {HTMLElement} */ (row.querySelector('.roster-row-meta'));
        const label = document.createRange();
        label.selectNodeContents(/** @type {Element} */ (row.querySelector('.roster-row-label')));
        const arrow = /** @type {Element} */ (row.querySelector('.roster-cat-arrow, .roster-cat-match')).getBoundingClientRect();
        return { cat: row.getAttribute('data-cat'), overflow: row.scrollWidth - row.clientWidth, out,
                 metaSqueezed: meta.scrollWidth - meta.clientWidth,
                 labelLines: new Set([...label.getClientRects()].map(l => Math.round(l.top))).size,
                 arrowFromRight: r.right - arrow.right,
                 arrowOffCentre: Math.abs((arrow.top + arrow.bottom) / 2 - (r.top + r.bottom) / 2) };
    }));
    expect(rows.map(r => r.cat), 'the premise: the longest label is among them').toContain('bhOt');
    for (const r of rows) {
        const { cat, overflow, out, metaSqueezed, labelLines } = r;
        expect({ cat, overflow, out, metaSqueezed, labelLines }, `the ${cat} row`)
            .toEqual({ cat, overflow: 0, out: [], metaSqueezed: 0, labelLines: 1 });
        // 12px = Satin's row (only, since 2.8): its 12px inset, drawn with no border.
        expect(r.arrowFromRight, `the ${cat} row’s arrow sits at its right edge`).toBeCloseTo(12, 0);
        expect(r.arrowOffCentre, `the ${cat} row’s arrow is centred on the row`).toBeLessThanOrEqual(1);
    }
});

// The owner's phone (16 Dec 2026): "Bank Holiday Rostered 8h 30m 1 day" ran its "1 day" UNDER the ✓. The → or ✓ is
// out of the flow at the row's right, and Satin's padding had dropped the room kept for it, so a row whose words
// just fit one line painted its last word beneath the glyph. Nothing above saw it: a word under the glyph is inside
// the row (no overflow) and the glyph itself stays in place. So every line of the row's text is held short of the
// glyph's column, across the phone widths where a long label just fits, with the rows unfilled (→) and matched (✓).
test('paycalc: no word in a calendar row runs under its → or ✓, at any phone width', async ({ page }, info) => {
    test.skip(!isTouchProject(info), 'a phone');
    // 31 widths × 6 states is 186 relayouts, measured line by line: about 18s on a CI runner, so the default 30s left
    // no room for a slow one — a runner 1.65× slower overall (a 17-minute shard against 10) ran it to 33s twice
    // (20 Dec 2026). The sweep is the point, so it keeps every width and gets the budget it needs.
    test.setTimeout(60_000);
    await page.setViewportSize({ width: 360, height: 800 });
    await page.clock.setFixedTime(new Date('2026-09-02T09:00:00Z'));
    await seedSession(page);
    await seedMember(page);
    await page.addInitScript(() => {
        localStorage.setItem('myb_pc_ns_migrated', '1');
        const w = /** @type {any} */ (window); w.__E2E = w.__E2E || {};
        w.__E2E.docs = [{ id: 'b1', memberName: 'G. Miller', date: '2026-08-31', type: 'rdw', value: '06:00-14:30', source: 'manual' }];
    });
    await page.goto('/paycalc.html?payday=2026-09-18');
    await expect(page.locator('.roster-row[data-cat="bhOt"]')).toBeVisible({ timeout: 10000 });
    const clashes = () => page.locator('.roster-row').evaluateAll(els => els.flatMap(row => {
        const glyph = /** @type {Element} */ (row.querySelector('.roster-cat-arrow, .roster-cat-match')).getBoundingClientRect();
        const walker = document.createTreeWalker(row, NodeFilter.SHOW_TEXT);
        const hits = [];
        for (let n = walker.nextNode(); n; n = walker.nextNode()) {
            const host = /** @type {Element} */ (n.parentElement);
            if (!n.textContent?.trim() || host.closest('.roster-cat-arrow, .roster-cat-match, .visually-hidden')) continue;
            const range = document.createRange();
            range.selectNodeContents(n);
            for (const r of range.getClientRects()) {
                // On EVERY line, not only the glyph's: where the glyph stands is a matter of the font and of what else is in
                // the row, and "Calendar: 8h 30m" ran past it unseen until a chip 1px taller moved the → down onto it.
                if (r.right > glyph.left - 2) hits.push(`${row.getAttribute('data-cat')} "${n.textContent.trim()}" ends ${Math.round(r.right - glyph.left + 2)}px into the glyph's space`);
            }
        }
        return hits;
    }));
    const sweep = async (/** @type {string} */ state) => {
        for (let width = 320; width <= 440; width += 4) {
            await page.setViewportSize({ width, height: 800 });
            expect(await clashes(), `${state} rows at ${width}px`).toEqual([]);
        }
    };
    // As the page opens: the calendar's figures shown and not saved, "Suggested, not saved" on every row.
    await expect(page.locator('.roster-row--unsaved').first(), 'the premise: the page opens on suggestions').toBeVisible();
    await sweep('suggested (→)');
    // Empty boxes next: a row with nothing typed is the plain row with the →, and the page may have shown it filled.
    for (const cat of await page.locator('.roster-row').evaluateAll(els => els.map(e => e.getAttribute('data-cat')))) {
        await page.locator(`#${cat}H`).fill('');
        await page.locator(`#${cat}M`).fill('');
    }
    await expect(page.locator('.roster-row--matched, .roster-row--differs'), 'the premise: every row is unfilled').toHaveCount(0);
    await expect(page.locator('.roster-row > .roster-cat-arrow').first()).toBeVisible();
    await sweep('unfilled (→)');
    for (const cat of await page.locator('.roster-row').evaluateAll(els => els.map(e => e.getAttribute('data-cat')))) {
        await page.locator(`.roster-row[data-cat="${cat}"]`).click();
    }
    await expect(page.locator('.roster-row--matched')).toHaveCount(await page.locator('.roster-row').count());
    await sweep('matched (✓)');
    // Every row differing: the longest hours the row shows ("16h 30m entered") beside its →.
    for (const cat of await page.locator('.roster-row').evaluateAll(els => els.map(e => e.getAttribute('data-cat')))) {
        await page.locator(`#${cat}H`).fill('16');
        await page.locator(`#${cat}M`).fill('30');
    }
    await expect(page.locator('.roster-row:not(.roster-row--differs)'), 'the premise: every row differs').toHaveCount(0);
    await sweep('differing (→)');
    // At 2× text (polish pass 2's review): the → grows with the words, so a reserve that did not ran "16h 30m entered"
    // under it on a 320–375px phone. Scaled after the rows are drawn (a redraw would bring back 1× words), and the
    // suggested rows again from a fresh load, scaled the same way.
    await scaleText(page, 2);
    await sweep('differing at 2× (→)');
    for (const cat of await page.locator('.roster-row').evaluateAll(els => els.map(e => e.getAttribute('data-cat')))) {
        await page.locator(`#${cat}H`).fill('');
        await page.locator(`#${cat}M`).fill('');
    }
    await page.reload();
    await expect(page.locator('.roster-row--unsaved').first(), 'the premise: suggestions again').toBeVisible({ timeout: 10000 });
    await scaleText(page, 2);
    await sweep('suggested at 2× (→)');
});

/**
 * The 15 Jan 2027 payslip for an INVENTED CEA on main week 8 — the owner's own rows: Rostered Saturday 8h 30m · 1 day,
 * Sunday Working 17h 25m · 2 days, Bank Holiday Rostered 17h · 2 days, with Boxing Day on the payslip. The figures are
 * shown and not saved, as the page opens.
 * @param {import('@playwright/test').Page} page @param {number} width
 */
async function openJanuary(page, width) {
    await openInvented(page, { name: 'A. Example', clock: '2027-01-20T09:00:00Z', payday: '2027-01-15', size: { width, height: 900 }, fields: { currentWeek: 8 } });
    await expect(page.locator('.roster-row[data-cat="bh"]')).toBeVisible({ timeout: 10000 });
}

// The owner's screenshot of the 15 Jan 2027 payslip (polish pass 2, 19 Dec 2026): "Bank Holiday Rostered 17h" broke its
// "2 days" onto a line of its own, and the day counts stood at three places down the card. The rows are one table now
// (paycalc-panels.css, a subgrid each): every name, every hours figure, every day count and every "Suggested, not
// saved" starts at one place, a count is never broken, and the BOX's width in em — not the screen's — picks the shape:
// from 32em one line, under 22em a line of its own for what says more than a count. Read as the page opens (suggested), filled, with one
// row differing, and mixed (a plain row among tiles), at five widths from 320 to 1366.
test('paycalc: the calendar rows are one table — names, hours, day counts and their tag each start at one place', async ({ page }) => {
    await openJanuary(page, 375);
    const read = () => page.evaluate(() => {
        const card = /** @type {HTMLElement} */ (document.getElementById('rosterHintBar'));
        const cs = getComputedStyle(card);
        const em = (card.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight)) / parseFloat(cs.fontSize);
        const box = (/** @type {Element|null} */ e) => e?.getBoundingClientRect();
        const lefts = (/** @type {string} */ sel) => new Set([...document.querySelectorAll(sel)].map(e => Math.round(/** @type {DOMRect} */ (box(e)).left * 2) / 2)).size;
        const lines = (/** @type {Element} */ e) => { const r = document.createRange(); r.selectNodeContents(e); return new Set([...r.getClientRects()].map(x => Math.round(x.top))).size; };
        const rows = [...document.querySelectorAll('.roster-row')].map(row => {
            const label = /** @type {DOMRect} */ (box(row.querySelector('.roster-row-label')));
            const total = /** @type {DOMRect} */ (box(row.querySelector('.roster-row-total')));
            const countEl = /** @type {Element} */ (row.querySelector('.roster-row-meta > :first-child'));
            const count = /** @type {DOMRect} */ (box(countEl));
            return { countLines: lines(countEl), oneLine: Math.abs(label.top - total.top) < 4 && Math.abs(label.top - count.top) < 6,
                totalUnder: total.top >= label.bottom - 1, countOwnLine: count.top >= total.bottom - 1, countLeft: Math.round(count.left * 2) / 2,
                says: row.matches('.roster-row--differs') || countEl.nextElementSibling !== null };
        });
        // A count on its row's own third line starts under the hours; every other count starts at one place beside them.
        const countLefts = (/** @type {boolean} */ own) => new Set(rows.filter(r => r.countOwnLine === own).map(r => r.countLeft)).size;
        return { em, labels: lefts('.roster-row-label'), totals: lefts('.roster-row-total'), counts: Math.max(countLefts(true), countLefts(false)),
            tags: lefts('.roster-row-meta > .roster-row-unsaved'), tagCount: document.querySelectorAll('.roster-row-unsaved').length,
            plain: document.querySelectorAll('.roster-row:not(.roster-row--matched, .roster-row--differs, .roster-row--unsaved)').length,
            broken: rows.filter(r => r.countLines > 1).length, oneLine: rows.map(r => r.oneLine),
            totalUnder: rows.map(r => r.totalUnder), countOwnLine: rows.map(r => r.countOwnLine), says: rows.map(r => r.says) };
    });
    const check = async (/** @type {string} */ state) => {
        for (const width of [320, 360, 375, 768, 1366]) {
            await page.setViewportSize({ width, height: 900 });
            const m = await read();
            const at = `${state} rows at ${width}px (the box ${m.em.toFixed(1)}em)`;
            expect({ labels: m.labels, totals: m.totals, counts: m.counts, broken: m.broken }, at)
                .toEqual({ labels: 1, totals: 1, counts: 1, broken: 0 });
            if (m.tagCount) expect(m.tags, `${at}: every "Suggested, not saved" starts at one place`).toBe(1);
            const wide = m.em >= 32, narrow = m.em <= 22;
            expect(m.oneLine, `${at}: one line only where the box is 32em`).toEqual(m.oneLine.map(() => wide));
            if (!wide) expect(m.totalUnder, `${at}: the hours under the name`).toEqual(m.totalUnder.map(() => true));
            // Under 22em a third line only for a row with more to say than its count (six bare "1 day" lines: the owner's screenshot, 26 Dec 2026).
            if (narrow && m.em > 17.5) expect(m.countOwnLine, `${at}: a bare count beside its hours, anything longer on its own line`).toEqual(m.says);
        }
        return read();
    };
    expect((await check('suggested')).tagCount, 'the premise: the page opens on suggestions').toBe(3);
    await page.locator('#fillFromRosterBtn').click();
    await expect(page.locator('.roster-row--matched')).toHaveCount(3);
    await check('filled');
    await page.locator('#bhH').fill('16'); await page.locator('#bhM').fill('30'); await page.locator('#bhM').press('Tab');
    await expect(page.locator('.roster-row--differs')).toHaveCount(1);
    await check('differing');
    await page.locator('#satH').fill(''); await page.locator('#satM').fill(''); await page.locator('#satM').press('Tab');
    expect((await check('mixed')).plain, 'the premise: a plain row among the tiles').toBe(1);
});

// AT LARGER TEXT NOTHING IN THE CALENDAR BOX IS CUT (polish pass 2's review): "Show days" ran its chips past the box —
// 15px at 1× on 320px before this pass, 192px at 2× on 375px after a first fix kept every date whole — and the Boxing
// Day banner, capped at 5em for its reveal, hid its last line at 1.5× and 2× on a 320px phone. Read at 1×, 1.5× and 2×
// on 320 and 375px, with the days open: no day row wider than the list, no chip past its row, no banner line hidden.
test('paycalc: at larger text the calendar box cuts nothing — the days list and the Boxing Day banner', async ({ page }) => {
    await openJanuary(page, 375);
    for (const k of [1, 1.5, 2]) {
        // From the top, and once still: Safari put the reloaded page back where it had been, 26px, in the middle of the press (28 Dec 2026).
        if (k !== 1) { await page.setViewportSize({ width: 375, height: 900 }); await page.evaluate(() => scrollTo(0, 0)); await page.reload(); await payPageReady(page); }
        await waitForPageAtRest(page);
        await page.locator('#rosterDaysToggle').click();
        await expect(page.locator('.roster-day-row').first()).toBeVisible();
        if (k !== 1) await scaleText(page, k);
        for (const width of [320, 375]) {
            await page.setViewportSize({ width, height: 900 });
            const m = await page.evaluate(() => {
                const banner = /** @type {HTMLElement} */ (document.getElementById('boxingBanner'));
                const days = [...document.querySelectorAll('.roster-day-row')].flatMap(row => {
                    const r = row.getBoundingClientRect();
                    const out = [...row.children].filter(c => { const b = c.getBoundingClientRect(); return b.right > r.right + 0.5 || b.left < r.left - 0.5; });
                    return row.scrollWidth > row.clientWidth || out.length ? [`${row.textContent?.trim()}: ${row.scrollWidth - row.clientWidth}px over`] : [];
                });
                // Under 20em the list keeps ONE shape: every chip under its date, never some days wrapped and some not.
                const card = /** @type {HTMLElement} */ (document.getElementById('rosterHintBar')), cs = getComputedStyle(card);
                const em = (card.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight)) / parseFloat(cs.fontSize);
                const besideDate = [...document.querySelectorAll('.roster-day-row')].filter(row => {
                    const d = /** @type {Element} */ (row.querySelector('.roster-day-date')).getBoundingClientRect();
                    return /** @type {Element} */ (row.querySelector('.roster-day-chip')).getBoundingClientRect().top < d.bottom - 1;
                }).length;
                return { shown: banner.classList.contains('visible'), hidden: banner.scrollHeight - banner.clientHeight, days, em, besideDate };
            });
            expect(m.shown, 'the premise: Boxing Day is on this payslip').toBe(true);
            expect(m.hidden, `the Boxing Day banner at ${k}× on ${width}px: none of it hidden`).toBeLessThanOrEqual(1);
            expect(m.days, `the days at ${k}× on ${width}px`).toEqual([]);
            if (m.em <= 20) expect(m.besideDate, `the days at ${k}× on ${width}px (${m.em.toFixed(1)}em): every chip under its date`).toBe(0);
        }
    }
});

// PAY7 — `.roster-row:hover` (0,2,0) outranked the "matches"/"differs" tints (0,1,0), so pointing at a
// row that carried a verdict turned it the plain grey of a row with none.
test('paycalc: pointing at a calendar row keeps its "matches" tint — and the "suggested, not saved" one', async ({ page }, info) => {
    test.skip(isTouchProject(info), 'hover is a fine pointer’s');
    await openReturning(page);
    /** @param {import('@playwright/test').Locator} row */
    const keepsItsTint = async (row) => {
        const paint = () => row.evaluate(el => {
            const probe = document.createElement('div');
            probe.style.background = 'var(--bg-faint)';
            document.body.appendChild(probe);
            const grey = getComputedStyle(probe).backgroundColor;
            probe.remove();
            return { bg: getComputedStyle(el).backgroundColor, grey };
        });
        const rest = (await paint()).bg;
        await row.hover();
        await expect.poll(async () => (await paint()).bg, { message: 'the hover lands' }).not.toBe(rest);
        // The row eases its background, so read the colour it SETTLES on: mid-ease, every value differs
        // from both ends, and the grey would pass for a tint.
        await row.evaluate(el => Promise.all(el.getAnimations().map(a => a.finished.catch(() => null))));
        const hovered = await paint();
        expect(hovered.bg, 'a verdict row keeps its own tint under the pointer, not the plain grey').not.toBe(hovered.grey);
        await page.mouse.move(0, 0);
    };
    // On view the calendar's figures are shown and not saved (owner's call 1): the fourth tile.
    const unsaved = page.locator('.roster-row--unsaved').first();
    await expect(unsaved, 'the July payslip’s weekend shifts are shown, not saved').toBeVisible();
    await keepsItsTint(unsaved);
    await page.locator('#fillFromRosterBtn').click();
    const matched = page.locator('.roster-row--matched').first();
    await expect(matched, 'filled, they match the calendar').toBeVisible();
    await keepsItsTint(matched);
});

// FILL SAYS "FILL" AGAIN ONCE EVERY BOX IS EMPTIED (review of v29.74, 19 Dec 2026). "Replace with calendar values"
// asks what is the MEMBER'S — a box that is not gold, or a figure saved for the payslip. The hours card's capture
// listener refreshed the label BEFORE the bubbling autosave stored the keystroke, so after the last box was emptied
// the label had read the save from the keystroke before — "Replace" over nothing of the member's — and nothing
// refreshed it after. The label is now refreshed after the save (paycalc-payslip-saving.js → autosave).
test('paycalc: typing over every gold box and then emptying them all brings back "Fill from calendar"', async ({ page }) => {
    const name = await withInventedMember(page, { name: 'F. Fillexample', currentWeek: 1, rosterType: 'main', role: 'CEA' });
    const errors = collectFatalErrors(page);
    await page.clock.setFixedTime(new Date('2026-12-19T09:00:00Z'));
    await seedSession(page, name);
    await page.addInitScript(() => { const w = /** @type {any} */ (window); w.__E2E = { ...(w.__E2E || {}), docs: [] }; });
    await page.goto('/paycalc.html?payday=2026-11-20');
    const btn = page.locator('#fillFromRosterBtn');
    await expect(page.locator('input.roster-suggested').first(), 'premise: the calendar suggests figures, in gold').toBeVisible();
    await expect(btn, 'over the calendar’s own suggestions it says Fill').toHaveText('Fill from calendar');
    const gold = await page.locator('input.roster-suggested').evaluateAll(els => els.map(e => e.id));
    for (const id of gold) await page.locator(`#${id}`).fill('1');
    await expect(btn, 'figures of the member’s own: Replace').toHaveText('Replace with calendar values');
    for (const id of gold) await page.locator(`#${id}`).fill('');
    await expect(btn, 'every box emptied: nothing of theirs is left to replace').toHaveText('Fill from calendar');
    expect(errors, `fatal errors: ${errors.join(', ')}`).toHaveLength(0);
});

// WHAT IS TYPED WHILE THE CALENDAR IS STILL ANSWERING (audit, 26 Dec 2026). The answer is held here, as a slow signal
// holds it. Each of these lost a typed figure, or left the rest of the payslip without the calendar's.
const LATE = { name: 'L. Lateexample', clock: '2026-11-07T09:00:00Z', payday: '2026-10-23',
    docs: [{ id: 'a', memberName: 'L. Lateexample', date: '2026-10-07', type: 'rdw', value: '06:00-14:00', source: 'manual' }] };
const holdCalendar = (/** @type {import('@playwright/test').Page} */ page, held = true) => page.evaluate(h => { /** @type {any} */ (window).__E2E.docsHeld = h; }, held);
const savedOf = (/** @type {import('@playwright/test').Page} */ page, /** @type {string} */ key) => page.evaluate(k => JSON.parse(localStorage.getItem(k) ?? 'null'), key);
/** The payslip opened afresh, its calendar not answering yet. @param {import('@playwright/test').Page} page */
const openHeld = async page => {
    const pc = await openInvented(page, LATE), net = await page.locator('#netDisplay').textContent();
    await holdCalendar(page);
    await page.locator('#prevBtn').click(); await page.locator('#nextBtn').click();
    await expect(page.locator('#rdwH'), 'premise: nothing from the calendar yet').toHaveValue('');
    return { pc, net };
};

test('paycalc: an hour typed before the calendar answers keeps its row, and the calendar still fills the others', async ({ page }) => {
    const errors = collectFatalErrors(page);
    await openHeld(page);
    await page.locator('#otH').fill('1');
    await page.locator('#satH').fill('5'); await page.locator('#satH').fill('');   // typed, then emptied: theirs too
    await holdCalendar(page, false);
    await expect(page.locator('#rdwH'), 'the calendar’s rest day never arrived').toHaveValue('8');
    await expect(page.locator('#rdwH')).toHaveClass(/roster-suggested/);
    await expect(page.locator('#otH')).toHaveValue('1');
    await expect(page.locator('#satH'), 'an emptied row was filled again').toHaveValue('');
    expect(errors).toHaveLength(0);
});

test('paycalc: Fill from calendar on a slow signal writes over nothing typed since the tap', async ({ page }) => {
    const errors = collectFatalErrors(page);
    const { pc } = await openHeld(page);
    await page.locator('#fillFromRosterBtn').click();
    await page.locator('#satH').fill('3'); await page.locator('#satM').fill('15');
    await holdCalendar(page, false);
    await expect(page.locator('#rdwH')).toHaveValue('8');
    await expect.poll(async () => { const d = await savedOf(page, `${pc}p57`); return [d?.satH, d?.satM, d?.rdwH]; }).toEqual([3, 15, 8]);
    await expect(page.locator('#satH')).toHaveValue('3');
    expect(errors).toHaveLength(0);
});

test('paycalc: a figure typed as the year fill finishes is kept, with no question about another tab; another payslip opened then has its calendar', async ({ page }) => {
    const errors = collectFatalErrors(page);
    const pc = await openInvented(page, LATE);
    /** Hold the calendar from the moment the fill stores `key`. @param {string} key */
    const holdAfter = key => page.evaluate((k) => {
        const w = /** @type {any} */ (window), set = Storage.prototype.setItem;
        Storage.prototype.setItem = function (/** @type {string} */ a, /** @type {string} */ b) { set.call(this, a, b); if (a === k && !w.__held) { w.__held = true; w.__E2E.docsHeld = true; } };
    }, key);
    await holdAfter(`${pc}p57`);   // the payslip on screen, filled last
    await page.locator('#fillYearBtn').click();
    await expect(page.locator('#rdwH')).not.toHaveClass(/roster-unsaved/);
    await page.locator('#satH').fill('3');
    await expect(page.locator('.dialog-overlay.visible')).toHaveCount(0);
    // …and moving on before the fill has ended: that payslip still gets its own calendar.
    await page.locator('#nextBtn').click(); await page.locator('#nextBtn').click();
    await holdCalendar(page, false);
    await expect(page.locator('#ytdYearSoFar .yearso-receipt')).toContainText('Filled');
    await expect(page.locator('#rosterStateBadge')).toHaveText(/Includes recorded changes/);
    await expect(page.locator('input.roster-suggested').first(), 'the payslip opened meanwhile shows no calendar figures').toBeVisible();
    await page.locator('#prevBtn').click(); await page.locator('#prevBtn').click();
    await expect(page.locator('#satH')).toHaveValue('3');
    expect((await savedOf(page, `${pc}p57`)).satH).toBe(3);
    expect(errors).toHaveLength(0);
});

test('paycalc: Clear all entries while the calendar is still answering stays cleared', async ({ page }) => {
    const errors = collectFatalErrors(page);
    const { pc } = await openHeld(page);
    await page.locator('#otH').fill('2');
    await page.locator('#clearBtn').click();
    await expect(page.locator('#clearBtn')).toHaveText(/again/i);
    await pastDoubleTap(page);
    await page.locator('#clearBtn').click();
    await expect.poll(() => savedOf(page, `${pc}p57`)).toBeNull();
    await holdCalendar(page, false);
    await expect(page.locator('#rosterStateBadge'), 'premise: the answer has landed').toHaveText(/Includes recorded changes/);
    for (const id of ['satH', 'sunH', 'rdwH', 'otH']) await expect(page.locator(`#${id}`), id).toHaveValue('');
    expect(errors).toHaveLength(0);
});

test('after the year is filled, the payslip on screen still has its own recorded changes', async ({ page }) => {
    await openInvented(page, { name: 'L. Lateexample', clock: '2026-11-07T09:00:00Z', payday: '2026-10-23',
        docs: [{ id: 'a', memberName: 'L. Lateexample', date: '2026-10-07', type: 'rdw', value: '06:00-14:00', source: 'manual' }] });
    await expect(page.locator('#rosterStateBadge')).toHaveText(/Includes recorded changes/);
    await page.locator('#fillYearBtn').click();
    await expect(page.locator('#ytdYearSoFar .yearso-receipt')).toContainText('Filled');
    await expect(page.locator('#rosterStateBadge')).toHaveText(/Includes recorded changes/);
    await expect(page.locator('#rosterRows [data-cat="rdw"]')).toBeVisible();
});

// TYPED ONCE, THEN GIVEN BACK: the row follows the calendar again, so a shift deleted while the page stays open leaves the pay (no test held either way back, 1 Jan 2027).
for (const how of ['Replace', 'its own row']) test(`hours typed, then given back to the calendar by ${how}, go when the calendar's do`, async ({ page }) => {
    const ME = 'V. Typedexample';
    await openInvented(page, { name: ME, clock: '2026-11-07T09:00:00Z', payday: '2026-10-23', docs: [{ id: 'a', memberName: ME, date: '2026-10-07', type: 'rdw', value: '06:00-14:00', source: 'manual' }] });
    const rdw = page.locator('#rdwH');
    await rdw.fill('5');
    await rdw.press('Tab');
    await page.locator(how === 'Replace' ? '#fillFromRosterBtn' : '#rosterRows [data-cat="rdw"]').click();
    await expect(rdw).toHaveValue('8');
    const net = await page.locator('#netDisplay').textContent() ?? '';
    await page.evaluate(() => { /** @type {any} */ (window).__E2E.docs = []; });
    await setVisibility(page, 'hidden');
    await page.clock.setFixedTime(new Date('2026-11-07T09:10:00Z'));
    await setVisibility(page, 'visible');
    await expect(rdw).toHaveValue('');
    await expect(page.locator('#netDisplay')).not.toHaveText(net);
    await expect(page.locator('#saveStatus')).toContainText('no longer has the Rest Day Working hours');
});

// CLEAR ALL ENTRIES MARKS EVERY ROW THEIRS, and a Fill gave back only the rows it wrote: a row left blank took no rest day recorded later, under "✓ Includes recorded changes"
// (£135.96 short, 1 Jan 2027). The year's own Fill gave none back.
for (const button of /** @type {const} */ (['#fillFromRosterBtn', '#fillYearBtn'])) test(`after Clear and a Fill (${button}), a rest day recorded later still arrives`, async ({ page }) => {
    const ME = 'W. Clearexample';
    await openInvented(page, { name: ME, clock: '2026-11-07T09:00:00Z', payday: '2026-10-23' });
    await page.locator('#satH').fill('3');
    await page.locator('#satH').press('Tab');
    await page.locator('#clearBtn').click();
    await expect(page.locator('#clearBtn')).toHaveText(/Select again to confirm/);
    await pastDoubleTap(page);
    await page.locator('#clearBtn').click();
    await expect(page.locator('#satH')).toHaveValue('');
    await page.locator(button).click();
    await expect(page.locator('#satH')).not.toHaveValue('');
    await page.evaluate(me => { /** @type {any} */ (window).__E2E.docs = [{ id: 'a', memberName: me, date: '2026-10-07', type: 'rdw', value: '06:00-14:00', source: 'manual' }]; }, ME);
    await setVisibility(page, 'hidden');
    await page.clock.setFixedTime(new Date('2026-11-07T09:10:00Z'));
    await setVisibility(page, 'visible');
    await expect(page.locator('#rdwH')).toHaveValue('8');
});

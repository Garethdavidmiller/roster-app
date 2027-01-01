// @ts-check
/**
 * admin-undo.spec.js — Undo after a save or a delete on Admin (admin-undo.js), pressed on the real page: what is
 * written, what the page then says, and the times it must not happen. The rules alone: test/admin-undo.test.mjs.
 */
import { test, expect, withInventedMember, withManagers } from './fixtures.js';
import { seedMemberSession, seedMember, waitForReadsToLand, clickInView } from './helpers.js';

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
/** The Undo: one, at the foot of the page, whatever was saved or deleted. @param {import('@playwright/test').Page} page */
const undo = (page) => page.locator('#saveToast.visible button', { hasText: 'Undo' });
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
        await expect(page.locator('#formFeedback'), 'said nowhere else, so a screen reader hears it here').toHaveAttribute('aria-live', 'polite');
        expect((await last(page))?.sets).toBe(1);
        await expect(undo(page)).toHaveCount(0);
    });
}

test('an answer lost on the way back keeps the button, and the second press finds it done rather than refusing', async ({ page }) => {
    await open(page);
    await saveAbsent(page);
    await page.evaluate(() => { /** @type {any} */ (window).__E2E.txLoseAnswer = 'deadline-exceeded'; });
    await press(undo(page));
    await expect(page.locator('#saveToast')).toContainText('Couldn’t undo');
    await expect(page.locator('#formFeedback'), 'the save itself stands').toContainText('1 change saved');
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
    await expect(page.getByRole('button', { name: /^Undo/ }), 'only the LAST change can be undone').toHaveCount(1);
    await page.waitForTimeout(1050);
    await undo(page).press('Enter');
    await expect(page.locator('#alFeedback')).toContainText('Undone: 3 days put back for G. Miller');
    await expect(page.locator('#alFeedback details li'), 'each day put back is named').toHaveCount(3);
    await expect(page.locator('#alFeedback'), 'the button has gone: the keyboard goes to what it did').toBeFocused();
    const back = await page.evaluate(() => /** @type {any} */ (window).__E2E.setWrites.slice(-3).map((/** @type {any} */ w) => [w.data.date, w.data.type]));
    expect(back).toEqual(LEAVE.map(d => [d, 'annual_leave']));
});

// WHOLE OR NOT OFFERED: an import's record is the admin's to write, so nobody else could put it back. Who that is comes from the page, and no test asked it
// (1 Jan 2027); nor that a change with no Undo is still said at the foot.
for (const admin of [true, false]) test(`a roster PDF's entry deleted by ${admin ? 'the admin can be undone' : 'a manager is said at the foot, with no Undo'}`, async ({ page }) => {
    await page.clock.setFixedTime(new Date(2027, 0, 11, 9, 0));
    await page.addInitScript((memberName) => { /** @type {any} */ (window).__E2E = { authUser: true, writesLand: true,
        docs: [{ id: 'imp', memberName, date: '2027-01-13', type: 'shift', value: '06:20-14:20', note: '', source: 'roster_import' }] }; }, NAME);
    const who = admin ? NAME : await withInventedMember(page, { name: 'M. Maexample', role: 'Management', hidden: true, managerOnly: true });
    if (!admin) await withManagers(page, [who]);
    await seedMemberSession(page, who);
    await page.goto('/admin.html');
    await page.locator('#fieldMember').selectOption(NAME);
    await page.locator('.day-row').first().waitFor();
    await waitForReadsToLand(page);
    await page.locator('#overridesToggleHeader').click();
    const bin = page.locator('#overrideTableBody .btn-delete[data-id="imp"]');
    await clickInView(bin);
    await page.waitForTimeout(700);   // two-tap.js: the same gesture's second tap is not an answer
    await clickInView(bin);
    await expect(page.locator('#saveToast.visible')).toContainText('Deleted 13 January 2027');
    await expect(undo(page)).toHaveCount(admin ? 1 : 0);
});

// TWO WRITERS NOBODY PRESSED UNDO AFTER (whole-app check, 1 Jan 2027): each hands over what its days held before, and either record could be dropped with every test
// green. Undo would then have deleted the absence and left the leave gone.
test('Undo after an absence booked over leave puts the leave back, and takes off the day that had nothing', async ({ page }) => {
    await open(page);
    const BARE = '2027-02-08';   // worked, with nothing recorded
    await page.locator('#sickToggleHeader').click();
    for (const [id, day] of [['sickFrom', BARE], ['sickTo', LEAVE[2]]]) {
        await page.locator(`#${id}`).evaluate((e, v) => { /** @type {HTMLInputElement} */ (e).value = v; e.dispatchEvent(new Event('change', { bubbles: true })); }, day);
    }
    await page.locator('#sickSaveBtn').click();
    const wrote = () => page.evaluate(() => (/** @type {any} */ (window).__E2E.setWrites ?? []).map((/** @type {any} */ w) => [w.data.date, w.data.type]));
    await expect(page.locator('#saveToast.visible')).toContainText('Recorded 4');
    expect(await wrote(), 'premise: three days of leave and a working day, all absent').toEqual([BARE, ...LEAVE].map(d => [d, 'sick']));
    await press(undo(page));
    await expect(page.locator('#sickFeedback')).toContainText('Undone');
    expect((await wrote()).slice(4)).toEqual(LEAVE.map(d => [d, 'annual_leave']));
    const gone = await page.evaluate(() => /** @type {any} */ (window).__E2E.deletedPaths.at(-1));
    expect(gone, 'the day that held nothing holds nothing again').toContain(BARE);
});

test('Undo after a week save that changed one day and removed another puts both back', async ({ page }) => {
    await open(page);
    const OTHER = '2027-01-15';
    await page.locator(`#day-cb-${OTHER}`).check({ force: true });
    await page.locator(`.day-row[data-date="${OTHER}"] .pill-annual_leave`).click();
    await page.locator(`.day-row[data-date="${DAY}"] .pill-annual_leave`).click();   // its own type again: a removal
    await expect(page.locator(`.day-row[data-date="${DAY}"]`), 'premise').toContainText('Removing');
    await page.locator('#stagedSaveBtn, #saveBtn').filter({ visible: true }).first().click();
    await expect(page.locator('#formFeedback')).toContainText('2 changes');
    await press(undo(page));
    await expect(page.locator('#formFeedback')).toContainText('Undone');
    expect(await last(page), 'the removed day is back, whole').toMatchObject({ id: ID, type: 'annual_leave', value: 'AL', replacedType: 'shift', leaveYear: 2026 });
    expect(await page.evaluate(() => /** @type {any} */ (window).__E2E.deletedPaths.at(-1)), 'and the new one is off again').toContain(OTHER);
});

/** WHERE THE MESSAGE STANDS IS MEASURED WITH ITS SLIDE OFF. Safari can hold a slide partway for half a second and say nothing is moving, so
 *  no wait is long enough: one test read the message 20px low, another 10px (28 Dec 2026). That it then appears in place is
 *  admin-layout.spec.js's. @param {import('@playwright/test').Page} page */
const still = (page) => page.emulateMedia({ reducedMotion: 'reduce' });

/** Where the Undo is, and that it is the only one. @param {import('@playwright/test').Page} page @param {string} words */
async function undoSpot(page, words) {
    await expect(page.locator('#saveToast.visible')).toContainText(words);
    await expect(page.getByRole('button', { name: /^Undo/ })).toHaveCount(1);
    const { right, top, bottom } = await edges(page, '#saveToast.visible .toast-act');
    return { right: Math.round(right), bottom: Math.round(bottom), height: Math.round(bottom - top) };
}

test('the Undo is the same button in the same place after a save, a booking and each kind of delete', async ({ page }) => {
    await still(page);
    await open(page);
    await saveAbsent(page);
    const spot = await undoSpot(page, '1 change saved');

    await page.locator('#alToggleHeader').click();
    for (const [id, day] of [['alFrom', '2027-01-18'], ['alTo', '2027-01-22']]) {
        await page.locator(`#${id}`).evaluate((e, v) => { /** @type {HTMLInputElement} */ (e).value = v; e.dispatchEvent(new Event('change', { bubbles: true })); }, day);
    }
    await page.locator('#alSaveBtn').click();
    expect(await undoSpot(page, 'Recorded'), 'leave booked, which scrolls the page to Change a Shift').toEqual(spot);

    /** Both taps of a ✕ (two-tap.js). @param {import('@playwright/test').Locator} bin */
    const remove = async (bin) => { await bin.click(); await page.waitForTimeout(700); await bin.click(); };
    await page.locator('#alBookedToggle').click();
    await remove(page.locator('#alBookedBox button[aria-label*="elete"]').first());
    expect(await undoSpot(page, 'of Annual Leave'), 'a booking deleted').toEqual(spot);

    const list = page.locator('#overridesCard [aria-expanded="false"]').first();
    if (await list.isVisible()) await list.click();
    await remove(page.locator('#overrideTableBody .btn-delete').first());
    expect(await undoSpot(page, '(Absent) for G. Miller'), 'one row of Saved Changes deleted').toEqual(spot);
});

test('the Undo waits for a reader: past its ten seconds it goes at the next press elsewhere, never at a scroll or a Tab', async ({ page }) => {
    await open(page);
    await saveAbsent(page);
    await page.waitForTimeout(10500);
    await expect(undo(page)).toBeVisible();
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('PageDown');
    // What a finger that scrolls sends: down, then cancelled when the page takes the gesture over.
    await page.evaluate(() => ['pointerdown', 'pointercancel'].forEach(t => document.body.dispatchEvent(new PointerEvent(t, { bubbles: true, pointerType: 'touch' }))));
    await page.waitForTimeout(500);
    await expect(undo(page), 'reading back to see what was saved takes nothing away').toBeVisible();
    await page.locator('.week-grid-header').first().click();
    await expect(page.locator('#saveToast')).not.toHaveClass(/visible/);
    await expect(page.getByRole('button', { name: /^Undo/ }), 'out of the keyboard\'s way').toHaveCount(0);
});

/** Edges, once ten frames agree and nothing is animating. @param {import('@playwright/test').Page} page @param {string} sel */
const edges = (page, sel) => page.locator(sel).evaluate(async (el) => {
    for (let same = 0, was = ''; ;) {
        await new Promise(done => requestAnimationFrame(done));
        const { left, right, top, bottom } = el.getBoundingClientRect(), now = [left, right, top, bottom].join();
        same = now === was ? same + 1 : 0; was = now;
        if (same >= 10 && !el.getAnimations().some(x => x.playState === 'running')) return { left, right, top, bottom };
    }
});

test('the waiting Undo covers nothing at the end of the page, and stands under the middle of the page beside the menu', async ({ page }) => {
    await still(page);
    await open(page);
    await page.locator('#overridesCard [aria-expanded="false"]').first().click();
    const bin = page.locator('#overrideTableBody .btn-delete').first();
    await bin.click(); await page.waitForTimeout(700); await bin.click();
    await expect(undo(page)).toBeVisible();
    // To the very end of the page, and of the side column, which scrolls by itself on a computer.
    await page.evaluate(() => [document.documentElement, document.querySelector('.col-side')].forEach(el => { if (el) el.scrollTop = el.scrollHeight; }));
    const bar = await edges(page, '#saveToast'), line = await edges(page, '#listFeedback'), sheet = await edges(page, '.container');
    expect(line.bottom, 'the last line of the page cannot be read: the bar is on it').toBeLessThanOrEqual(bar.top);
    expect(Math.abs((bar.left + bar.right) - (sheet.left + sheet.right)) / 2, 'the bar is not under the middle of the page').toBeLessThanOrEqual(6);
});

test('the room goes back where nothing is under the finger: at the end of the page the rows stay put as the Undo goes', async ({ page }) => {
    await open(page);
    await page.locator('#overridesCard [aria-expanded="false"]').first().click();
    const bin = page.locator('#overrideTableBody .btn-delete');
    await bin.first().click(); await page.waitForTimeout(700); await bin.first().click();
    await expect(undo(page)).toBeVisible();
    await page.waitForTimeout(10500);
    const toEnd = () => page.evaluate(() => [document.documentElement, document.querySelector('.col-side')].forEach(el => { if (el) el.scrollTop = el.scrollHeight; }));
    await toEnd();
    const was = (await edges(page, '#overrideTableBody .override-card >> nth=-1')).top;
    await bin.last().click();
    await expect(page.locator('#saveToast')).not.toHaveClass(/visible/);
    expect((await edges(page, '#overrideTableBody .override-card >> nth=-1')).top, 'the row moved between the two taps of a delete').toBeCloseTo(was, 0);
    await page.evaluate(() => [document.documentElement, document.querySelector('.col-side')].forEach(el => { if (el) el.scrollTop = 0; }));
    await expect(page.locator('html'), 'and once it is off the end, the room is given back').not.toHaveClass(/toast-room/);
});

// A REDRAW KEEPS THE READER'S PLACE (`redrawInPlace`, card-collapse.js). In Safari a list emptied and filled in one go still left the page
// shorter by the whole of it for a moment, and a reader near the foot was thrown up the screen: 450px by a save, 2,600px by a delete (28 Dec 2026).
/** What Safari does, made certain in every engine: no scroll anchoring anywhere, and the page measured at each element made.
 *  @param {import('@playwright/test').Page} page @returns {Promise<number>} where the page is */
const measureAsWeGo = page => page.evaluate(() => {
    document.head.appendChild(document.createElement('style')).textContent = '*{overflow-anchor:none!important}';
    const make = document.createElement.bind(document);
    document.createElement = (/** @type {string} */ ...a) => { void document.documentElement.scrollHeight; return /** @type {any} */ (make)(...a); };
    return scrollY;
});

test('a save leaves the page where it was', async ({ page }) => {
    await page.setViewportSize({ width: 402, height: 874 });
    await open(page);
    await page.locator(`#day-cb-${DAY}`).check({ force: true });
    await page.locator(`.day-row[data-date="${DAY}"] .pill-sick`).click();
    await page.locator('#saveBtn').scrollIntoViewIfNeeded();
    const was = await measureAsWeGo(page);
    expect(was, 'the page has to be scrolled for the save to move it').toBeGreaterThan(300);
    await page.locator('#saveBtn').click();
    await expect(page.locator('#formFeedback')).toContainText('1 change saved');
    // The page's own end rises a little as "You're about to change" and the Unsaved bar go; a week is 520px.
    expect(await page.evaluate(() => scrollY), 'the save threw the reader up the page').toBeGreaterThan(was - 100);
});

test('a delete at the foot of Saved Changes leaves the page where it was', async ({ page }) => {
    await page.setViewportSize({ width: 402, height: 500 });
    await open(page);
    await page.locator('#overridesCard [aria-expanded="false"]').first().click();
    await page.evaluate(() => {   // every month, chosen under the app's own list of them
        const month = /** @type {HTMLSelectElement} */ (document.getElementById('overridesMonthFilter'));
        month.value = ''; month.dispatchEvent(new Event('change', { bubbles: true }));
    });
    const bins = page.locator('#overrideTableBody .btn-delete');
    await expect(bins).toHaveCount(4);
    // Pressed as Safari presses it: the button is not focused, so no focus put back afterwards scrolls the page home again.
    const tap = () => bins.last().evaluate(b => /** @type {HTMLElement} */ (b).click());
    await tap(); await page.waitForTimeout(700);
    await page.evaluate(() => document.querySelector('#overrideTableBody .override-card:last-child')?.scrollIntoView({ block: 'end' }));
    const was = await measureAsWeGo(page);
    await tap();
    await expect(bins).toHaveCount(3);
    // The change leaves this list and the leave dates above it, so the page may honestly end sooner: where it ends without the receipt.
    const [now, end] = await page.evaluate(() => {
        const y = scrollY, receipt = document.getElementById('listFeedback');
        document.documentElement.classList.remove('toast-room'); if (receipt) receipt.style.display = 'none';
        return [y, document.documentElement.scrollHeight - innerHeight];
    });
    expect(now, 'the delete threw the reader up the page').toBeGreaterThanOrEqual(Math.min(was, end) - 2);
});

test('the next change takes the foot: the Undo goes as the Unsaved bar rises', async ({ page }) => {
    await open(page);
    await saveAbsent(page);
    await expect(undo(page)).toBeVisible();
    await page.locator('#day-cb-2027-01-13').check({ force: true });
    await expect(undo(page), 'ticking a day changes nothing yet').toBeVisible();
    await page.locator('.day-row[data-date="2027-01-13"] .pill-sick').click();
    await expect(page.locator('#stagedBar')).toBeVisible();
    await expect(undo(page)).toHaveCount(0);
});

/** The same in whole pixels, for "it has not moved": Safari can answer with a finished slide's last drawn frame, a sixth of a pixel short. */
const spotOf = async (/** @type {import('@playwright/test').Page} */ page, /** @type {string} */ sel) =>
    Object.fromEntries(Object.entries(await edges(page, sel)).map(([side, at]) => [side, Math.round(at)]));

test('an Undo held up by the signal keeps its size, and "Still sending" stands clear of it', async ({ page }) => {
    await still(page);
    await open(page);
    await saveAbsent(page);
    await expect(undo(page)).toBeVisible();
    const before = await spotOf(page, '#saveToast'), button = await spotOf(page, '.toast-act');
    await page.evaluate(() => { /** @type {any} */ (window).__E2E.txHold = true; });
    await press(undo(page));
    await expect(page.locator('.toast-act')).toHaveText('…');
    expect(await spotOf(page, '#saveToast'), 'the message moved as the Undo was pressed').toEqual(before);
    expect((await spotOf(page, '.toast-act')).right).toBe(button.right);
    await expect(page.locator('#slowSaveNotice')).toBeVisible({ timeout: 12000 });
    expect((await edges(page, '#slowSaveNotice')).bottom, 'one message is drawn over the other').toBeLessThanOrEqual((await edges(page, '#saveToast')).top);
    await page.evaluate(() => /** @type {any} */ (window).__E2E.releaseTx());
    await expect(page.locator('#saveToast')).toContainText('Undone: 12 January 2027');
});

test('the over-allowance question is asked alone: no Undo of the last change beside it', async ({ page }) => {
    await open(page);
    await saveAbsent(page);
    await page.evaluate(() => document.getElementById('alConfirmBar')?.classList.add('visible'));
    await expect(undo(page)).toBeHidden();
    await page.evaluate(() => document.getElementById('alConfirmBar')?.classList.remove('visible'));
    await expect(undo(page), 'the question answered, it is back').toBeVisible();
});

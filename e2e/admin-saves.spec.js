/**
 * admin-saves.spec.js — Admin (admin.html): saving — the receipt, a slow or revoked save, the first
 * read, a colleague's change refused, and the page's own write.
 *
 * What more than one admin-*.spec.js file needs is in admin-helpers.js; the tests that span pages, and
 * the shared drawer, dialogs and sheets, are in pages.spec.js.
 */
import { test, expect, withInventedMember, withManagers, withSecondAdmin } from './fixtures.js';
import { seedSession, chooseType, clickInView, seedMemberSession, waitForReadsToLand, pastDoubleTap, isTouchProject } from './helpers.js';
import { isRestShift } from '../override-utils.js';
import { manualOverrideId } from '../override-id.js';
import { getBaseShift, CONFIG, teamMembers } from '../roster-data.js';
import { fmtPeriodDate } from '../admin-period-dates.js';
import {
    inventedCea, serveInventedMember, openAdminOnDecember, openAdminOnThisWeek, LEAVE_LIST_DAY, unfoldBulkBar,
} from './admin-helpers.js';

/**
 * Admin, signed in as G. Miller, on an INVENTED colleague's week of five worked weekdays, with leave on all five and Save
 * the next press. Leave on a rest day is warned about and refused until accepted (owner, 30 Nov 2026), which is not what
 * these tests are about, so WHOSE week and WHICH week are both said here: opened on today's, one of them failed by the
 * calendar (20 Sep 2026), and trusting "whoever Admin opens on", all five did when that changed (25 Dec 2026).
 * @param {import('@playwright/test').Page} page
 */
async function stageFiveDaysOfLeave(page) {
    const colleague = await withInventedMember(page, { name: 'S. Siexample', currentWeek: 1 });
    await seedSession(page, 'G. Miller');
    await page.addInitScript(n => localStorage.setItem('myb_roster_selected_member', n), colleague);
    await page.goto('/admin.html');
    await page.waitForSelector('.day-row', { timeout: 10000 });
    await page.locator('#fieldDate').evaluate((el) => {
        /** @type {HTMLInputElement} */ (el).value = '2027-01-11';       // Monday
        el.dispatchEvent(new Event('change', { bubbles: true }));
    });
    // Fail LOUDLY if that did not land: on another week every assertion that follows is meaningless.
    await expect(page.locator('#weekNavLabel')).toContainText(/Jan(?: 2027)?$/);
    await expect(page.locator('#fieldMember')).toHaveValue(colleague);
    await unfoldBulkBar(page);   // it opens folded on every screen (admin-week-head.js)
    await page.locator('#bulkSelMonFri').click();
    await page.locator('#bulkTypePills .pill-annual_leave').click();
    await page.locator('#bulkApplyBtn').click();
}

test('admin: saving reports the DAYS it changed, not just how many', async ({ page }) => {
    // executeSave refuses without a Firebase user ("You've been signed out"), which is right — so
    // opt the stub in, the way every other spec that reaches a real write does.
    await page.addInitScript(() => { window.__E2E = { ...(window.__E2E || {}), authUser: true }; });
    await stageFiveDaysOfLeave(page);
    await page.locator('#saveBtn').click();

    const feedback = page.locator('#formFeedback');
    await expect(feedback).toContainText('changes saved for', { timeout: 10000 });

    const receipt = feedback.locator('.save-receipt');
    await expect(receipt).toBeVisible();
    await expect(receipt).not.toHaveAttribute('open', '');
    await receipt.locator('summary').click();
    const lines = receipt.locator('li');
    expect(await lines.count(), 'one line per changed day').toBeGreaterThan(1);
    // And the headline's count agrees with the list it folds — two passes over one state, which is
    // exactly where a summary and its detail drift apart.
    const headline = await feedback.textContent();
    const stated = Number((headline || '').match(/(\d+) changes? saved/)?.[1]);
    expect(await lines.count(), 'the headline must agree with its own receipt').toBe(stated);
    // WHAT AND WHO, ON THE WRITTEN RECORDS (test audit, 21 and 24 Dec 2026): the five days ticked, as leave; the admin
    // saving a colleague's week is `changedBy` and the colleague the `memberName` (admin-app.js hands `initOverrides`
    // the signed-in name). The colleague's own name is compared, never printed beside the leave.
    const member = await page.locator('#fieldMember').inputValue();
    expect(member, 'premise: the week on screen is a colleague\'s, not the admin\'s own').not.toBe('G. Miller');
    const written = await page.evaluate(() => /** @type {any[]} */ ((/** @type {any} */ (window)).__E2E.batchWrites || []));
    expect(written.map(w => `${w.date} ${w.type} ${w.value}, ${w.memberName === member ? 'the member on screen' : 'SOMEBODY ELSE'}, by ${w.changedBy}`))
        .toEqual(['11', '12', '13', '14', '15'].map(d => `2027-01-${d} annual_leave AL, the member on screen, by G. Miller`));
    expect(stated, 'and the headline counts those five').toBe(5);
});

// THE CONSEQUENCE BESIDE SAVE, AND THE SAME WORDS AFTER IT (owner, 27 Nov 2026): a staged day says what it
// is now and what it becomes, and the receipt repeats it.
test('admin: a staged day says before → after beside Save, and the receipt says the same', async ({ page }) => {
    await page.addInitScript(() => { window.__E2E = { ...(window.__E2E || {}), authUser: true }; });
    await seedSession(page, 'G. Miller');
    await page.goto('/admin.html');
    await page.waitForSelector('.day-row', { timeout: 10000 });
    await page.locator('#fieldDate').evaluate((el) => {
        /** @type {HTMLInputElement} */ (el).value = '2027-01-11';       // Monday, a worked day (the test above)
        el.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await expect(page.locator('#weekNavLabel')).toContainText(/Jan(?: 2027)?$/);
    const name = await page.locator('#fieldMember').inputValue();
    const base = getBaseShift(/** @type {any} */ (teamMembers.find(m => m.name === name)), new Date(2027, 0, 11));
    expect(base, 'premise: Monday is a worked shift').toMatch(/^\d{2}:\d{2}-\d{2}:\d{2}$/);
    const words = `${base.replace('-', '–')} → Annual Leave`;

    const monday = page.locator('.day-row[data-date="2027-01-11"]');
    await monday.locator('.day-cb').click();                          // a day's type buttons show once it is ticked
    await monday.locator('.type-pill-btn[data-type="annual_leave"]').click();
    const preview = page.locator('#gridPreview');
    await expect(preview).toContainText('You’re about to change 1 day');
    await expect(preview.locator('.grid-preview-days li')).toHaveText(new RegExp(`11 Jan.*: ${literal(words)}$`));
    // A list inside a <span> is invalid HTML (phrasing content may not hold one); the sentence's wrapper is a <div>.
    await expect(preview.locator('span ul, strong ul'), 'the day list is not nested inside phrasing content').toHaveCount(0);

    await page.locator('#saveBtn').click();
    const feedback = page.locator('#formFeedback');
    await expect(feedback).toContainText('1 change saved for', { timeout: 10000 });
    const receipt = feedback.locator('.save-receipt');
    await receipt.locator('summary').click();
    await expect(receipt.locator('li')).toHaveText(new RegExp(`11 Jan.* — ${literal(words)}$`));
});

/**
 * Open Change a Shift on G. Miller's week of 11 Jan 2027, over `docs`, with writes allowed. Wednesday 13 and
 * Thursday 14 January are rest days on his pattern (each test checks its own premise).
 * @param {import('@playwright/test').Page} page @param {any[]} docs
 */
async function openMillerJanuaryWeek(page, docs) {
    await page.addInitScript((rows) => {
        const w = /** @type {any} */ (window);
        w.__E2E = { ...(w.__E2E || {}), authUser: true, docs: rows };
    }, docs);
    await seedSession(page, 'G. Miller');
    await page.goto('/admin.html');
    await page.waitForSelector('.day-row', { timeout: 10000 });
    await page.locator('#fieldMember').selectOption('G. Miller');
    await page.locator('#fieldDate').evaluate((el) => {
        /** @type {HTMLInputElement} */ (el).value = '2027-01-11';
        el.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await expect(page.locator('#weekNavLabel')).toContainText(/Jan(?: 2027)?$/);
    await waitForReadsToLand(page, 'G. Miller\'s records never answered');
}

/** @param {string} s */
const literal = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '\\s');   // `\s`: the arrow is held to a word by a space that never breaks

// REST DAY WORKING SAYS ITS HOURS, before and after. The Calendar's resolver answers 'RDW' with the hours beside
// it (`rdwTime`), and the line read only the first, so it said "Rest day → RDW" where the Calendar draws the hours.
test('admin: Rest Day Working says its hours beside Save and in the receipt', async ({ page }) => {
    const miller = /** @type {any} */ (teamMembers.find(m => m.name === 'G. Miller'));
    for (const d of [13, 14]) expect(isRestShift(getBaseShift(miller, new Date(2027, 0, d))), `premise: ${d} Jan is a rest day`).toBe(true);
    await openMillerJanuaryWeek(page, [{ id: 'm_2027-01-14_G.%20Miller', memberName: 'G. Miller', date: '2027-01-14',
        type: 'rdw', value: '13:30-21:00', note: '', source: 'manual' }]);

    const wed = page.locator('.day-row[data-date="2027-01-13"]');
    await wed.locator('.day-cb').click();
    await chooseType(wed, 'rdw');
    // 10:00, not 09:00: the base shift on the 12th ends at 22:00, and Admin refuses less than 12 hours' rest.
    await wed.locator('.day-start').fill('10:00');
    await wed.locator('.day-end').fill('18:00');
    const thu = page.locator('.day-row[data-date="2027-01-14"]');
    await expect(thu.locator('.type-pill-btn[data-type="rdw"]'), 'premise: Thursday starts with its RDW').toHaveAttribute('aria-pressed', 'true');
    await chooseType(thu, 'annual_leave');

    const lines = ['Rest day → RDW 10:00–18:00', 'RDW 13:30–21:00 → Annual Leave'];
    await expect(page.locator('#gridPreview .grid-preview-days li'))
        .toHaveText([new RegExp(`13 Jan.*: ${literal(lines[0])}$`), new RegExp(`14 Jan.*: ${literal(lines[1])}$`)]);

    await page.locator('#saveBtn').click();
    const feedback = page.locator('#formFeedback');
    await expect(feedback).toContainText('2 changes saved for', { timeout: 10000 });
    const receipt = feedback.locator('.save-receipt');
    await receipt.locator('summary').click();
    await expect(receipt.locator('li'))
        .toHaveText([new RegExp(`13 Jan.* — ${literal(lines[0])}$`), new RegExp(`14 Jan.* — ${literal(lines[1])}$`)]);
    // The words are drawn from the grid; what is WRITTEN is read back too — the hours typed, and the RDW the leave replaced.
    expect(await page.evaluate(() => /** @type {any} */ (window).__E2E.batchWrites)).toMatchObject([
        { memberName: 'G. Miller', date: '2027-01-13', type: 'rdw', value: '10:00-18:00' },
        { memberName: 'G. Miller', date: '2027-01-14', type: 'annual_leave', value: 'AL', replacedType: 'rdw' },
    ]);
});

// AN ABSENCE OVER A SWAPPED-IN SHIFT IS DRAWN ABSENT, and the line says so. The save carries `replacedType` from the
// shift it replaces, which is what lets the Calendar show an absence on a rest day; resolved without it, the line
// said "06:20–14:20 → Rest day" beside a Calendar reading Absent.
test('admin: an absence over a swapped-in shift on a rest day says Absent beside Save and in the receipt', async ({ page }) => {
    const miller = /** @type {any} */ (teamMembers.find(m => m.name === 'G. Miller'));
    expect(isRestShift(getBaseShift(miller, new Date(2027, 0, 13))), 'premise: 13 Jan is a rest day').toBe(true);
    await openMillerJanuaryWeek(page, [{ id: 'm_2027-01-13_G.%20Miller', memberName: 'G. Miller', date: '2027-01-13',
        type: 'shift', value: '06:20-14:20', note: '', source: 'manual' }]);

    const wed = page.locator('.day-row[data-date="2027-01-13"]');
    await expect(wed.locator('.type-pill-btn[data-type="shift"]'), 'premise: the swapped-in shift is drawn').toHaveAttribute('aria-pressed', 'true');
    await chooseType(wed, 'sick');

    const words = '06:20–14:20 → Absent';
    await expect(page.locator('#gridPreview .grid-preview-days li')).toHaveText(new RegExp(`13 Jan.*: ${literal(words)}$`));

    await page.locator('#saveBtn').click();
    const feedback = page.locator('#formFeedback');
    await expect(feedback).toContainText('1 change saved for', { timeout: 10000 });
    const receipt = feedback.locator('.save-receipt');
    await receipt.locator('summary').click();
    await expect(receipt.locator('li')).toHaveText(new RegExp(`13 Jan.* — ${literal(words)}$`));
    // …and the save wrote what makes the Calendar draw it: the absence, remembering the shift it replaced.
    const written = await page.evaluate(() => /** @type {any} */ (window).__E2E.setWrites.at(-1).data);
    expect(written).toMatchObject({ date: '2027-01-13', type: 'sick', value: 'SICK', replacedType: 'shift' });
});

// LEAVE ON A REST DAY WAITS FOR ITS WARNING TO BE ACCEPTED (owner, 30 Nov 2026), and the line beside Save says so in
// the refusal's words — until then nothing is written. Accepted, the line is the change it makes, and it is written.
test('admin: leave on a rest day is said as waiting beside Save until its warning is accepted, and only then written', async ({ page }) => {
    const miller = /** @type {any} */ (teamMembers.find(m => m.name === 'G. Miller'));
    expect(isRestShift(getBaseShift(miller, new Date(2027, 0, 13))), 'premise: 13 Jan is a rest day').toBe(true);
    await openMillerJanuaryWeek(page, []);

    const wed = page.locator('.day-row[data-date="2027-01-13"]');
    await wed.locator('.day-cb').click();
    await chooseType(wed, 'annual_leave');
    const waiting = 'A rest day — select “Use a leave day” to record leave on it';
    await expect(page.locator('#gridPreview .grid-preview-days li')).toHaveText(new RegExp(`13 Jan.*: ${literal(waiting)}$`));
    await page.locator('#saveBtn').click();
    await expect(page.locator('#formFeedback')).toContainText('this is a rest day — select “Use a leave day” to record leave on it');
    expect(await page.evaluate(() => [...(/** @type {any} */ (window).__E2E.setWrites || []), ...(/** @type {any} */ (window).__E2E.batchWrites || [])]),
        'an unaccepted warning writes nothing').toEqual([]);

    await clickInView(wed.locator('.al-swap-btn'));
    await expect(page.locator('#gridPreview .grid-preview-days li')).toHaveText(new RegExp(`13 Jan.*: ${literal('Rest day → Annual Leave')}$`));
    await page.locator('#saveBtn').click();
    await expect(page.locator('#formFeedback')).toContainText('1 change saved for', { timeout: 10000 });
    const writes = await page.evaluate(() => [...(/** @type {any} */ (window).__E2E.setWrites || []), ...(/** @type {any} */ (window).__E2E.batchWrites || [])]);
    expect(writes.filter((/** @type {any} */ w) => w.date === '2027-01-13')).toMatchObject([{ type: 'annual_leave', replacedType: 'shift' }]);
});

// AN ABSENCE THE CALENDAR HIDES IS NOT REPORTED AS "ABSENT". On a plain rest day the Calendar does not draw an absence
// (`isOverrideDisplaySuppressed`), so the line beside Save and the receipt say what it does draw.
test('admin: an absence on a plain rest day is said as not shown beside Save and in the receipt, never as Absent', async ({ page }) => {
    const miller = /** @type {any} */ (teamMembers.find(m => m.name === 'G. Miller'));
    expect(isRestShift(getBaseShift(miller, new Date(2027, 0, 13))), 'premise: 13 Jan is a rest day').toBe(true);
    await openMillerJanuaryWeek(page, []);

    const wed = page.locator('.day-row[data-date="2027-01-13"]');
    await wed.locator('.day-cb').click();
    await chooseType(wed, 'sick');
    const words = 'Rest day; the absence is saved, but the Calendar doesn’t show an absence on a rest day';
    await expect(page.locator('#gridPreview .grid-preview-days li')).toHaveText(new RegExp(`13 Jan.*: ${literal(words)}$`));

    await page.locator('#saveBtn').click();
    const feedback = page.locator('#formFeedback');
    await expect(feedback).toContainText('1 change saved for', { timeout: 10000 });
    const receipt = feedback.locator('.save-receipt');
    await receipt.locator('summary').click();
    await expect(receipt.locator('li')).toHaveText(new RegExp(`13 Jan.* — ${literal(words)}$`));
    expect(await page.evaluate(() => /** @type {any} */ (window).__E2E.batchWrites), 'and it IS saved, as the line says')
        .toMatchObject([{ memberName: 'G. Miller', date: '2027-01-13', type: 'sick', value: 'SICK' }]);
});

// A SAVE WAITING FOR SIGNAL SAYS SO (v24.21)
// Reported from the field: a shift change sat on "Saving 1 change…" with nothing else on screen, the
// manager swiped the app closed, and on reopening found it had saved. The write was held on the phone
// the whole time — Firestore's commit waits for the SERVER to answer, with no limit. The defect was the
// silence. This holds a commit open through the REAL Change-a-Shift path and checks three things: the
// notice appears while it waits, it never claims the change is saved, and it goes when the write lands
// and the ordinary receipt takes over. The unit test proves the watcher; only this proves it is wired.
test('admin: a save that is waiting for the server says so, and the notice clears when it lands', async ({ page }) => {
    await page.addInitScript(() => {
        window.__E2E = { ...(window.__E2E || {}), authUser: true, holdCommits: true, slowSaveMs: 300 };
    });
    await stageFiveDaysOfLeave(page);
    await page.locator('#saveBtn').click();

    const notice = page.locator('#slowSaveNotice');
    await expect(notice).toBeVisible({ timeout: 5000 });
    // ONLINE, so the signal is not named (v24.54): an iPhone with full bars was told "Waiting for
    // signal" on every save. The offline wording is the next test.
    await expect(notice).toContainText('Still sending');
    await expect(notice).not.toContainText(/signal/i);
    // …and since v25.90 an online save is a CHECKED transaction, which no device holds: it asks the reader
    // to keep the page open, and never says the change is held and will send by itself.
    await expect(notice).toContainText('Keep this page open');
    await expect(notice).not.toContainText('held on this device');
    await expect(notice, 'an unconfirmed write must never be called saved').not.toContainText(/saved/i);
    await expect(notice).toHaveAttribute('role', 'status');
    // The button stays disabled while the write is unconfirmed: freeing it would invite a second
    // save of the same days over the first.
    await expect(page.locator('#saveBtn')).toBeDisabled();
    // …and so is the sticky bar (v24.23): its Discard stayed live, and a "discarded" save landed anyway.
    await expect(page.locator('#stagedDiscardBtn')).toBeDisabled();
    await expect(page.locator('#stagedSaveBtn')).toBeDisabled();
    await expect(page.locator('#stagedSaveBtn'), 'greyed, and saying why').toHaveText('Saving…');
    await expect(page.locator('#formFeedback')).not.toContainText('changes saved for');

    await page.evaluate(() => /** @type {any} */ (window).__E2E.releaseCommits());
    await expect(notice).toBeHidden({ timeout: 5000 });
    await expect(page.locator('#formFeedback')).toContainText('changes saved for', { timeout: 10000 });
    await expect(page.locator('#stagedDiscardBtn'), 'the sticky bar must come back once the save lands').toBeEnabled();
    await expect(page.locator('#stagedSaveBtn')).toHaveText('Save changes');
    // …and it LEFT A RECORD (v24.54): a save slower than the threshold while the browser said it was
    // online is written to the admin's Error Log, so a phone whose every save is slow says so — and it
    // says how much of the wait the page spent in the background (v25.87): this one never left the
    // screen, so the wait was the server's, the reading an iPhone report could not give. And it says how
    // the checked save's check of this device's own earlier saves went (22 Nov 2026): nothing of its own
    // queued here, so online it asked its records and did not wait at all (27 Nov 2026) — three iPhone
    // reports of exactly 8.1s could not say whether it had.
    await expect.poll(() => page.evaluate(() => (/** @type {any} */ (window).__E2E.setWrites || [])
        .filter((/** @type {any} */ w) => /^Slow save \(diagnostic\)/.test(w.data?.message ?? ''))
        .map((/** @type {any} */ w) => w.data.message)), { timeout: 5000 })
        .toEqual([expect.stringMatching(/took \d+\.\ds to be confirmed — a save while the phone said it was online · on screen throughout · sign-in token \d+\.\ds · own-saves wait 0\.\ds, skipped, its records clear$/)]);
});

test('admin: a slow save says "Waiting for signal" only when the browser reports being offline (v24.54)', async ({ page, context }) => {
    await page.addInitScript(() => {
        window.__E2E = { ...(window.__E2E || {}), authUser: true, holdCommits: true, slowSaveMs: 300 };
        // The save's own 'done' event, kept for the spec: the diagnostic is decided when it fires.
        window.addEventListener('myb-slow-save', (e) => {
            const d = /** @type {CustomEvent} */ (e).detail;
            if (d?.phase === 'done') /** @type {any} */ (window).__slowSaveDone = d;
        });
    });
    await stageFiveDaysOfLeave(page);
    await context.setOffline(true);
    await page.locator('#saveBtn').click();
    const notice = page.locator('#slowSaveNotice');
    await expect(notice).toBeVisible({ timeout: 5000 });
    await expect(notice).toContainText('Waiting for signal');
    // OFFLINE, the save is still the batch the device holds (v25.90): the check needs the server, so here
    // it is skipped and the change sends by itself when the signal returns, as every save did before.
    await expect(notice).toContainText('held on this device');
    await context.setOffline(false);
    // A save that was slow because the phone was OFFLINE is the expected case — it is not recorded.
    await page.evaluate(() => /** @type {any} */ (window).__E2E.releaseCommits());
    await expect(notice).toBeHidden({ timeout: 5000 });
    await expect(page.locator('#formFeedback')).toContainText('changes saved for', { timeout: 10000 });
    // Not a 500ms sleep (test audit, 7 Nov 2026): the reporter writes its diagnostic, or does not, INSIDE the
    // save's 'done' event (error-reporter.js), and the write is recorded as it is made. So once that
    // event has fired the answer is in — and it must have said OFFLINE, or the absence below would
    // be the absence of an online save's record, which proves nothing about this rule.
    await expect.poll(() => page.evaluate(() => /** @type {any} */ (window).__slowSaveDone?.onlineWhenSlow ?? 'no done event'),
        { message: 'premise: the save ended, and it was slow while the browser said it was offline' }).toBe(false);
    expect(await page.evaluate(() => (/** @type {any} */ (window).__E2E.setWrites || [])
        .filter((/** @type {any} */ w) => /^Slow save/.test(w.data?.message ?? '')).length),
        'an offline-when-slow save must not be logged as a diagnostic').toBe(0);
    // …AND EACH DAY WENT TO ITS OWN RECORD: the right leave under another day's id would pass every line above.
    const sent = await page.evaluate(() => /** @type {any} */ (window).__E2E.setWrites.filter((/** @type {any} */ w) => w.data.type === 'annual_leave').map((/** @type {any} */ w) => [w.path, w.data.date, w.data.memberName]));
    expect(sent.map(([path]) => path)).toEqual(sent.map(([, date, who]) => `overrides/${manualOverrideId(who, date)}`));
    expect(sent).toHaveLength(5);
    // SIGNAL BARS AND NO DATA (25 Dec 2026): the check never reached the server, so the save is held after all, and the
    // line says that, not "keep this page open", whatever the browser says of the connection.
    await chooseType(page.locator('.week-panel .day-row[data-date="2027-01-13"]'), 'sick');
    await page.evaluate(() => { Object.assign(/** @type {any} */ (window).__E2E, { txFailOn: { col: 'overrides', code: 'unavailable', times: 9 }, holdCommits: false, holdBatchCommits: true }); });
    await clickInView(page.locator('#saveBtn'));
    await expect(notice).toContainText('It is held on this device', { timeout: 5000 });
});

// NO SIGNAL, AND THE PHONE KNOWS IT: Save went grey and nothing was said for eight seconds (UX audit, 29 Dec 2026). On the
// app's own clock, with no `slowSaveMs`: the seam would answer for the rule. The line follows the signal while it waits.
test('admin: a save made with no signal says so at once, and the line follows the signal', async ({ page, context }) => {
    await page.addInitScript(() => { window.__E2E = { ...(window.__E2E || {}), authUser: true, holdCommits: true }; });
    await stageFiveDaysOfLeave(page);
    await context.setOffline(true);
    const discard = page.locator('#stagedDiscardBtn'), stood = await discard.boundingBox();
    await page.locator('#saveBtn').click();
    await expect(page.locator('#stagedSaveBtn')).toHaveText('Saving…');
    expect(await discard.boundingBox(), 'a button keeps its width while it works, so nothing beside it moves').toEqual(stood);
    const notice = page.locator('#slowSaveNotice');
    await expect(notice, 'well inside the eight seconds').toContainText('Waiting for signal', { timeout: 3000 });
    await context.setOffline(false);
    await expect(notice).toContainText('Still sending');
    await expect(notice).not.toContainText(/signal/i);
    await page.evaluate(() => /** @type {any} */ (window).__E2E.releaseCommits());
    await expect(notice).toBeHidden({ timeout: 5000 });
    await expect(page.locator('#formFeedback')).toContainText('changes saved for', { timeout: 10000 });
});

// A CHANGE MADE WHILE A SAVE IS SENDING IS REFUSED, NOT TAKEN AND THROWN AWAY (Nov 2026)
// The batch is the grid as it stood at the press. When the commit lands every row is reset and the week
// redrawn, so a tap in the wait — seconds on an iPhone (KNOWN_LIMITATIONS) — used to light up, then
// vanish under a receipt that never mentioned it: Monday re-typed as Absent still SAVED as leave.
// Clicked with the real mouse, so a held grid is met the way a finger meets it.
test('admin: a change tapped while a save is still sending is refused, not taken and then thrown away', async ({ page }) => {
    await page.addInitScript(() => { window.__E2E = { ...(window.__E2E || {}), authUser: true, holdCommits: true }; });
    await seedSession(page, 'G. Miller');
    await page.goto('/admin.html');
    await page.waitForSelector('.day-row', { timeout: 10000 });
    await page.locator('#fieldMember').selectOption('G. Miller');
    await page.locator('#fieldDate').evaluate((el) => {
        /** @type {HTMLInputElement} */ (el).value = '2027-01-11';
        el.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await expect(page.locator('#weekNavLabel')).toContainText(/Jan(?: 2027)?$/);
    // Monday and Tuesday are both rostered working days on this line, so leave asks nothing. A row's
    // pills show once it is ticked, so each is ticked first, as a person does.
    const box  = (/** @type {string} */ d) => page.locator(`.day-row[data-date="${d}"] .day-cb`);
    const pill = (/** @type {string} */ d, /** @type {string} */ t) =>
        page.locator(`.day-row[data-date="${d}"] .type-pill-btn[data-type="${t}"]`);
    await unfoldBulkBar(page);   // it opens folded on every screen (admin-week-head.js): open before the save holds the week
    await box('2027-01-11').click();
    await pill('2027-01-11', 'annual_leave').click();
    await page.locator('#saveBtn').click();
    await expect(page.locator('#saveBtn')).toContainText('Saving');

    // While the commit waits: Monday re-typed as Absent, Tuesday ticked, and the bulk bar's All 7.
    // A finger taps what it can SEE. `force` is a click at the target's centre without Playwright's
    // "receives events" check — it has to be, because a held week receives none — and WebKit scrolls a
    // target to the nearest EDGE, which at phone width is under the sticky member bar: there the tap
    // opened the member sheet (mobile-safari, CI run 42838201900), and "nor by the bulk bar" passed
    // only because the bulk bar was never reached. So each tap is centred first, and the point it will
    // land on is checked to be the week's own card.
    const tapHeld = async (/** @type {import('@playwright/test').Locator} */ target) => {
        await target.evaluate((el) => el.scrollIntoView({ block: 'center' }));
        expect(await target.evaluate((el) => {
            const r = el.getBoundingClientRect();
            const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
            return !!hit && !!document.getElementById('change-shift')?.contains(hit);
        }), 'premise: the tap lands on the held week, not on whatever sits over it').toBe(true);
        await target.click({ force: true });
    };
    await tapHeld(pill('2027-01-11', 'sick'));
    await tapHeld(box('2027-01-12'));
    await tapHeld(page.locator('#bulkSelAll'));
    await expect(pill('2027-01-11', 'annual_leave'), 'the row being saved keeps the type it is being saved as').toHaveAttribute('aria-pressed', 'true');
    await expect(pill('2027-01-11', 'sick')).toHaveAttribute('aria-pressed', 'false');
    await expect(box('2027-01-12'), 'nothing new is staged while the save is sending').not.toBeChecked();
    await expect(box('2027-01-15'), 'nor by the bulk bar').not.toBeChecked();

    await page.evaluate(() => /** @type {any} */ (window).__E2E.releaseCommits());
    await expect(page.locator('#formFeedback')).toContainText('1 change saved for G. Miller', { timeout: 10000 });
    const written = await page.evaluate(() => /** @type {any} */ (window).__E2E.batchWrites.map((/** @type {any} */ w) => `${w.date} ${w.type}`));
    expect(written, 'the save wrote the batch it was pressed with').toEqual(['2027-01-11 annual_leave']);
    await expect(pill('2027-01-11', 'annual_leave'), 'and the week shows what was saved').toHaveAttribute('aria-pressed', 'true');
    // …and the week is editable again once it has landed.
    await box('2027-01-12').click();
    await pill('2027-01-12', 'annual_leave').click();
    await expect(pill('2027-01-12', 'annual_leave')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#saveBtn')).toBeEnabled();
});

// A SAVE WHOSE ACCOUNT IS REVOKED ENDS, AND SAYS WHERE TO SIGN IN (v24.36 / v24.37)
// Reported: a manager's or member's save sat on "Saving…" for good. A refused token refresh signs the
// account out, and Firestore never settles that account's pending commit (claim-retry.js). This holds
// a commit open through the REAL Change-a-Shift path, revokes the session the way production does, and
// checks the three things the release promises: the button comes back, the message calls the change
// unconfirmed rather than lost, and the sign-in box is there to act on it. The unit tests prove the
// helpers; only this proves they are wired to the save.
test('admin: a save whose sign-in is revoked mid-save stops waiting and offers the sign-in', async ({ page }) => {
    await page.addInitScript(() => {
        window.__E2E = { ...(window.__E2E || {}), authUser: true, holdCommits: true };
    });
    await stageFiveDaysOfLeave(page);
    await page.locator('#saveBtn').click();
    await expect(page.locator('#saveBtn')).toContainText('Saving');

    await page.evaluate(() => /** @type {any} */ (window).__E2E.revokeAuth());

    const feedback = page.locator('#formFeedback');
    await expect(feedback).toContainText('signed out before this change was confirmed', { timeout: 5000 });
    await expect(feedback).toContainText('Saved Changes');
    await expect(feedback, 'the write is held, not lost').not.toContainText(/lost|not saved/i);
    await expect(page.locator('#saveBtn')).not.toContainText('Saving');
    // The sign-in box the message sends them to (v24.37) — without it "sign in again" meant a reload.
    await expect(page.locator('#loginPassword')).toBeVisible({ timeout: 8000 });
});

// AN UNCONFIRMED SAVE STOPS THE NEXT ONE UNTIL RELOAD (v24.39, external review)
// The abandoned write is still queued for that account. Signed back in, a second press minted fresh
// ids and wrote a second copy beside the first. The page now refuses any new write until reloaded.
test('admin: after a save left unconfirmed by a sign-out, the next save is refused until reload', async ({ page }) => {
    await page.addInitScript(() => { window.__E2E = { ...(window.__E2E || {}), authUser: true, holdCommits: true }; });
    await stageFiveDaysOfLeave(page);
    await page.locator('#saveBtn').click();
    await expect(page.locator('#saveBtn')).toContainText('Saving');
    await page.evaluate(() => /** @type {any} */ (window).__E2E.revokeAuth());
    await expect(page.locator('#formFeedback')).toContainText('signed out before this change was confirmed', { timeout: 5000 });
    // Signed straight back in (another tab): the account is here again, so nothing else stops a retry.
    await page.evaluate(() => /** @type {any} */ (window).__E2E.restoreAuth());
    const before = await page.evaluate(() => (/** @type {any} */ (window).__E2E.batchWrites || []).length);
    await page.locator('#saveBtn').click();
    await expect(page.locator('#formFeedback')).toContainText('Reload the page before making another', { timeout: 5000 });
    expect(await page.evaluate(() => (/** @type {any} */ (window).__E2E.batchWrites || []).length), 'no second copy was written').toBe(before);
});

// …AND A COLLEAGUE SIGNING IN FROM ANOTHER TAB IS NOT THAT (v24.38)
// Firebase shares one account across a browser's tabs. v24.37 read a colleague's sign-in elsewhere
// (out, then in as them) as this page's loss, and its re-login signed the colleague out.
test('admin: a colleague signing in from another tab does not sign anybody out here', async ({ page }) => {
    await page.addInitScript(() => { window.__E2E = { ...(window.__E2E || {}), authUser: true }; });
    await page.clock.install();   // runs in real time until the fastForward below; nothing is pinned
    await seedSession(page, 'G. Miller');
    await page.goto('/admin.html');
    await page.waitForSelector('.day-row', { timeout: 10000 });
    const before = await page.evaluate(() => /** @type {any} */ (window).__E2E.signOutCount || 0);
    await page.evaluate(() => /** @type {any} */ (window).__E2E.otherTabSignIn());
    // Past the watcher's 3s settle on the PAGE's clock (test audit, 7 Nov 2026: this was a real 4.5s sleep).
    // A sign-out is judged only once it has lasted that long (watchIdentityLoss, claim-retry.js), so
    // nothing can be concluded before the settle has run: fastForward fires every timer due inside
    // the jump, the settle's included, and the assertions below read the page after it.
    await page.clock.fastForward(4_500);
    await expect(page.locator('#loginPassword')).toHaveCount(0);
    expect(await page.evaluate(() => /** @type {any} */ (window).__E2E.signOutCount || 0), 'nobody signed out').toBe(before);
    expect(await page.evaluate(() => localStorage.getItem('myb_admin_session')), 'the shared session survives').not.toBeNull();
});

// THE FIRST READ WAITS FOR THE SESSION (whole-app check, Nov 2026). On an iPhone Firebase can restore no
// user behind a valid local session (AUTH_AND_SESSIONS.md), and Admin then signs in silently. The boot
// read went out first — with no credential, which the overrides rule refuses — and nothing retried it once
// the sign-in landed: "Couldn't load" on a page whose session was fine. Held here: a sign-in that never lands.
test('admin: the first read of saved changes waits for the silent sign-in, and the week says it is loading', async ({ page }) => {
    await page.addInitScript(() => { window.__E2E = { ...(window.__E2E || {}), hangSignIn: true }; });
    await seedSession(page, 'G. Miller');
    await page.goto('/admin.html');
    await page.waitForFunction(() => document.body.classList.contains('auth-ready'));
    await expect.poll(() => page.evaluate(() => (/** @type {any} */ (window).__E2E.signIns || []).length),
        { message: 'premise: the silent sign-in is out' }).toBeGreaterThan(0);
    await expect(page.locator('#weekGrid')).toContainText("Loading this person’s saved changes");
    expect(await page.evaluate(() => /** @type {any} */ (window).__E2E.docReads || 0), 'no read before the session is there').toBe(0);
});

// …AND WHILE THAT FIRST READ IS OUT, THE WEEK SAYS SO. It showed the page's static "Select a staff member
// and date above to load the week" — over a member bar and a week label already showing both.
test('admin: while the first read is out, the week says it is loading, not "choose a name"', async ({ page }) => {
    await page.addInitScript(() => { window.__E2E = { ...(window.__E2E || {}), authUser: true, docsHeld: true }; });
    await seedSession(page, 'G. Miller');
    await page.goto('/admin.html');
    await expect.poll(() => page.evaluate(() => /** @type {any} */ (window).__E2E.docReads || 0), { message: 'premise: the read is out' }).toBeGreaterThan(0);
    await expect(page.locator('#weekGrid')).toContainText('Loading this person’s saved changes');
    await expect(page.locator('#weekGrid')).not.toContainText('Choose a name');
    await page.evaluate(() => { /** @type {any} */ (window).__E2E.docsHeld = false; });
    await page.waitForSelector('.day-row', { timeout: 10000 });
});

// THE STAGED OVERRIDE LOAD (v21.38, external review)
// Admin used to read the newest few thousand documents of the whole collection on every open and
// filter them locally. It now reads the selected member, and the collection only when the All-staff
// view asks. The claim is entirely about WHICH QUERY RUNS, and that is invisible from the rendered
// table — both versions draw a correct-looking list. So these read `__E2E.whereCalls`, which the
// stub records for exactly this reason.
test('admin boot reads ONE member, not the whole overrides collection', async ({ page }) => {
    await seedSession(page, 'G. Miller');
    await page.goto('/admin.html');
    await page.waitForSelector('.day-row', { timeout: 10000 });

    // Asserted against the LIVE field rather than a hardcoded name: admin restores its own selected
    // member (saved, or the first in the list), which is not the session's member — an earlier draft
    // of this assumed it was and failed against perfectly correct code.
    const { wheres, selected } = await page.evaluate(() => ({
        wheres: (window.__E2E?.whereCalls || []).filter(w => w[0] === 'memberName'),
        selected: /** @type {HTMLSelectElement|null} */ (document.getElementById('fieldMember'))?.value,
    }));
    expect(wheres.length, 'the boot load must filter by memberName').toBeGreaterThan(0);
    expect(wheres[0], 'and by the member the page is actually showing')
        .toEqual(['memberName', '==', selected]);
    // …and EVERY read of the collection that ran carried that filter (test audit, 22 Dec 2026): a filter that was built
    // says nothing of a whole-collection read made beside it, which is the read this test's name refuses.
    const reads = await page.evaluate(() => (window.__E2E?.docReadLog || []).filter((/** @type {any} */ r) => r.collection === 'overrides'));
    expect(reads.length, 'premise: the boot read the overrides collection').toBeGreaterThan(0);
    expect(reads.filter((/** @type {any} */ r) => !r.wheres.some((/** @type {any} */ w) => w[0] === 'memberName' && w[2] === selected)),
        'a read of overrides with no member filter').toEqual([]);
});

test('admin: switching member fetches THAT member, and their week is not drawn as empty first',
    async ({ page }) => {
        // The silent-wrong-answer case. An unfetched member and a member with a clear week produce
        // the same empty slice, so painting the grid before their data lands would show seven
        // base-roster days and read as "nothing recorded for them".
        await seedSession(page, 'G. Miller');
        await page.goto('/admin.html');
        await page.waitForSelector('.day-row', { timeout: 10000 });

        const select = page.locator('#fieldMember');
        const other = await select.evaluate((el) => {
            const sel = /** @type {HTMLSelectElement} */ (el);
            const opt = [...sel.options].find(o => o.value && o.value !== sel.value);
            return opt ? opt.value : '';
        });
        expect(other, 'the roster needs a second selectable member for this test').not.toBe('');

        // THE READ IS HELD OPEN (test audit, 22 Dec 2026). The title's second half was asserted by nothing: the rows
        // were only checked once the read had landed, so a week painted as seven base-roster days before the member
        // was read passed (proved by mutation — the unread-member gate in admin-week-editor.js removed). Held, the
        // moment between the pick and the answer can be looked at.
        // WITH A TYPE PRESSED ON THE BULK BAR FIRST (25 Dec 2026). Left on it over a week with no days, it counted as work
        // the read may not draw over, so the week it was waiting for never came: "Loading…" until the week was changed.
        const press = async () => { await unfoldBulkBar(page); await clickInView(page.locator('#bulkTypePills .pill-rdw')); };
        await press();
        await page.evaluate(() => { /** @type {any} */ (window).__E2E.docsHeld = true; });
        await select.selectOption(other);
        await expect(page.locator('#bulkTypePills .pill-rdw'), 'the last person’s type is not left armed for this one').toHaveAttribute('aria-pressed', 'false');
        await expect.poll(async () => page.evaluate(() => (window.__E2E?.whereCalls || [])
            .filter(w => w[0] === 'memberName').map(w => w[2])),
        { message: 'selecting a member must fetch that member' }).toContain(other);
        await expect(page.locator('#weekGrid'), 'unread: the week says so').toContainText('Loading this person’s saved changes');
        await expect(page.locator('#weekGrid .day-row'), 'and is not drawn as seven days with nothing recorded').toHaveCount(0);
        // And the grid comes back: the loading state is a moment, not a dead end.
        await page.evaluate(() => { /** @type {any} */ (window).__E2E.docsHeld = false; });
        await expect(page.locator('.day-row').first()).toBeVisible({ timeout: 10000 });

        // …NOR DOES A PRESSED TYPE HIDE A READ THAT FAILED: the week says so, with the way back, and comes when it is used.
        await press();
        const third = await select.evaluate((/** @type {HTMLSelectElement} */ sel, seen) =>
            [...sel.options].find(o => o.value && o.value !== sel.value && o.value !== seen)?.value ?? '', 'G. Miller');
        await page.evaluate(() => { Object.assign(/** @type {any} */ (window).__E2E, { docsHeld: true, heldFailWith: true }); });
        await select.selectOption(third);
        await page.evaluate(() => { /** @type {any} */ (window).__E2E.docsHeld = false; });
        await expect(page.locator('#weekGrid')).toContainText('Couldn’t load this person’s saved changes', { timeout: 10000 });
        await page.evaluate(() => { Object.assign(/** @type {any} */ (window).__E2E, { docsHeld: true, heldFailWith: null }); });
        await page.locator('#retryWeekLink').click();
        await expect(page.locator('#weekGrid'), 'pressed, and still “Couldn’t load”: it looked dead').toContainText('Loading this person’s saved changes');
        await expect(page.locator('#listCount')).toHaveText('Loading…');
        await page.evaluate(() => { /** @type {any} */ (window).__E2E.docsHeld = false; });
        await expect(page.locator('#weekGrid .day-row')).toHaveCount(7);
        await expect(page.locator('#bulkBar')).not.toHaveAttribute('inert', /.*/);
    });

// THE ROW AS IT WAS DRAWN (v25.89, independent review). A removal staged in the week grid is compared with
// the record its row SHOWED. A read landing meanwhile — "All staff" here — refreshes the cache under staged
// edits and deliberately leaves the grid alone; compared with the cache, a colleague's newer record matched
// the server and was deleted under a row that still showed the old one.
test('admin: clearing a day a colleague has since changed is refused, even after a read brought the change into the page', async ({ page }) => {
    const id = 'm_2026-12-09_G.%20Miller';
    await page.addInitScript((docId) => {
        const w = /** @type {any} */ (window);
        w.__E2E = { ...(w.__E2E || {}), docs: [{ id: docId, memberName: 'G. Miller', date: '2026-12-09', type: 'annual_leave', value: 'AL', note: '', source: 'manual' }] };
    }, id);
    await openAdminOnDecember(page);
    const row = page.locator('.week-panel .day-row[data-date="2026-12-09"]');
    await expect(row.locator('.overwrite-badge')).toContainText('Saved');
    await row.locator('.type-pill-btn[data-type="annual_leave"]').click();   // stage its removal
    await expect(row.locator('.overwrite-badge')).toContainText('Removing');
    // A colleague makes the day a worked rest day: the server holds it, and the next read brings it into the page.
    await page.evaluate((docId) => {
        const theirs = { id: docId, memberName: 'G. Miller', date: '2026-12-09', type: 'rdw', value: '14:00-22:00', note: '', source: 'manual', changedBy: 'S. Manager' };
        const w = /** @type {any} */ (window);
        w.__E2E.docs = [theirs];
        w.__E2E.txDocs = [theirs];
    }, id);
    await page.locator('#overridesToggleHeader').click();
    await waitForReadsToLand(page, 'the All staff read never landed', { after: () => page.locator('#showAllOverridesBtn').click() });
    await expect(row.locator('.overwrite-badge'), 'premise: the staged removal of the AL is still on screen').toContainText('Removing');
    await page.locator('#saveBtn').click();
    await expect(page.locator('#formFeedback')).toContainText('so nothing was saved', { timeout: 10000 });
    expect(await page.evaluate(() => (window.__E2E?.deletedPaths || []).length), "the colleague's RDW was deleted").toBe(0);
});

// THE SECOND EDITOR OF A DAY IS TOLD (v25.90). A plain save was a batch, so of two managers saving one day
// the later simply won and nobody said so. It now reads each day it writes in the same transaction as the
// write: here the day showed nothing, a colleague has saved it since, and the save is refused — the day
// named, nothing written — instead of overwriting their change.
test('admin: saving a day a colleague has saved since the page loaded is refused, and names the day', async ({ page }) => {
    await openAdminOnDecember(page);
    const row = page.locator('.week-panel .day-row[data-date="2026-12-08"]');
    await row.locator('.day-cb').click();
    await row.locator('.type-pill-btn[data-type="annual_leave"]').click();
    // A colleague saves the same day meanwhile: the server holds it now, and this page never loaded it.
    await page.evaluate(() => {
        /** @type {any} */ (window).__E2E.txDocs = [{ id: 'm_2026-12-08_G.%20Miller', memberName: 'G. Miller', date: '2026-12-08',
            type: 'rdw', value: '14:00-22:00', note: '', source: 'manual', changedBy: 'S. Manager' }];
    });
    await page.locator('#saveBtn').click();
    await expect(page.locator('#formFeedback')).toContainText(
        'Someone else has changed Tue 8 Dec since the page loaded, so nothing was saved. Reload the page to see the latest, then try again.',
        { timeout: 10000 });
    expect(await page.evaluate(() => (/** @type {any} */ (window).__E2E.batchWrites || []).length), "the colleague's day was overwritten").toBe(0);
    await expect(row.locator('.type-pill-btn[data-type="annual_leave"]'), 'the staged change stays, to re-apply after a reload').toHaveAttribute('aria-pressed', 'true');
    // Marked as every refused day is, and let go of, its line goes with it (27 Dec 2026).
    await expect(row).toHaveClass(/row-error/);
    await row.locator('.day-cb').click();
    await expect(page.locator('#formFeedback')).toHaveText('');
});

// …COMPARED WITH THE ROW AS IT WAS DRAWN (v25.90), as a removal has been since v25.89: a read landing under
// staged edits refreshes the cache and leaves the grid alone, so the cache can hold a colleague's newer
// record for a day whose row still shows the old one. Compared with the cache, it would match the server.
test('admin: re-typing a day a colleague has changed is refused, even after a read brought the change into the page', async ({ page }) => {
    const id = 'm_2026-12-09_G.%20Miller';
    await page.addInitScript((docId) => {
        const w = /** @type {any} */ (window);
        w.__E2E = { ...(w.__E2E || {}), docs: [{ id: docId, memberName: 'G. Miller', date: '2026-12-09', type: 'annual_leave', value: 'AL', note: '', source: 'manual' }] };
    }, id);
    await openAdminOnDecember(page);
    const row = page.locator('.week-panel .day-row[data-date="2026-12-09"]');
    await expect(row.locator('.overwrite-badge')).toContainText('Saved');
    await row.locator('.type-pill-btn[data-type="sick"]').click();   // re-type the AL as an absence
    await page.evaluate((docId) => {
        const theirs = { id: docId, memberName: 'G. Miller', date: '2026-12-09', type: 'rdw', value: '14:00-22:00', note: '', source: 'manual', changedBy: 'S. Manager' };
        const w = /** @type {any} */ (window);
        w.__E2E.docs = [theirs];
        w.__E2E.txDocs = [theirs];
    }, id);
    await page.locator('#overridesToggleHeader').click();
    await waitForReadsToLand(page, 'the All staff read never landed', { after: () => page.locator('#showAllOverridesBtn').click() });
    await expect(page.locator('#gridPreview'), 'the page knows it now, so the line may not go on promising the change').toContainText(/Not ready to save.*Changed since the page loaded/);
    await page.locator('#saveBtn').click();
    await expect(page.locator('#formFeedback')).toContainText('Someone else has changed Wed 9 Dec since the page loaded, so nothing was saved.', { timeout: 10000 });
    expect(await page.evaluate(() => (/** @type {any} */ (window).__E2E.batchWrites || []).length), "the colleague's RDW was overwritten").toBe(0);
});

// …AND SO IS A LEAVE OR ABSENCE RANGE (v25.90): each day of the booking is read in the same transaction
// as the write, so an absence recorded over a day a colleague has since booked leave on is refused.
test('admin: an absence over a day a colleague has changed since is refused, names the day, and writes nothing', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-08-27T09:00:00Z'));
    await seedMemberSession(page, 'G. Miller');
    await page.goto('/admin.html');
    await page.waitForSelector('.day-row', { timeout: 10000 });
    await page.locator('#fieldMember').selectOption('G. Miller');
    await page.locator('#sickToggleHeader').click();
    await page.locator('#sickRpNext').click();
    const day = page.locator('#sickRpGrid .rp-day[data-iso="2026-09-08"]');   // Tue 8 Sep, a working day on his line
    await day.click();
    await day.click();
    await expect(page.locator('#sickSaveBtn')).toBeEnabled();
    await page.evaluate(() => {
        /** @type {any} */ (window).__E2E.txDocs = [{ id: 'm_2026-09-08_G.%20Miller', memberName: 'G. Miller', date: '2026-09-08',
            type: 'annual_leave', value: 'AL', note: '', source: 'manual', changedBy: 'S. Manager' }];
    });
    await clickInView(page.locator('#sickSaveBtn'));
    await expect(page.locator('#sickFeedback')).toContainText(
        'Someone else has changed Tue 8 Sep since the page loaded, so nothing was saved.', { timeout: 10000 });
    expect(await page.evaluate(() => (/** @type {any} */ (window).__E2E.batchWrites || []).length), "the colleague's leave was overwritten").toBe(0);
});

// A SLOW BOOKING LEAVES THE NEXT RANGE ALONE (slow-save audit, 14 Dec 2026). The picker stays live while a booking
// is sending, so the admin can already be picking the same member's next dates when it lands. Its landing cleared
// "the range" — the new one — and pulled Change a Shift back to the booked week. It now does both only while the
// card still shows the range it booked (admin-range-booking.js).
test('admin: a booking that lands late keeps the next range the admin has started picking', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-08-27T09:00:00Z'));
    await seedMemberSession(page, 'G. Miller');
    await page.goto('/admin.html');
    await page.waitForSelector('.day-row', { timeout: 10000 });
    await page.locator('#fieldMember').selectOption('G. Miller');
    await page.locator('#sickToggleHeader').click();
    await page.locator('#sickRpNext').click();
    const tue = page.locator('#sickRpGrid .rp-day[data-iso="2026-09-08"]');
    await tue.click();
    await tue.click();
    await page.evaluate(() => { /** @type {any} */ (window).__E2E.holdCommits = true; });
    await clickInView(page.locator('#sickSaveBtn'));
    await expect.poll(() => page.evaluate(() => (/** @type {any} */ (window).__E2E._held || []).length),
        { message: 'premise: the absence is sending' }).toBe(1);
    const weekBefore = await page.locator('#fieldDate').inputValue();
    const thu = page.locator('#sickRpGrid .rp-day[data-iso="2026-09-10"]');
    await thu.click();                                   // the next absence, picked while the first is out
    await thu.click();
    await expect(thu, 'premise: the next day is picked').toHaveAttribute('aria-pressed', 'true');
    await page.evaluate(() => /** @type {any} */ (window).__E2E.releaseCommits());
    await expect(page.locator('#sickFeedback')).toContainText('Recorded', { timeout: 10000 });
    await expect(thu, 'the next range was cleared by the first one landing').toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#fieldDate'), 'Change a Shift was pulled to the booked week').toHaveValue(weekBefore);
});

// A STALE DELETE IS REFUSED (Oct 2026 production review). Admin's cache never refreshes on its own,
// and a manual record has one id per member and day, so deleting what this page showed hours ago
// removed what a colleague had written since. The page compares what it deletes with what the server
// holds, in the same transaction as the delete (v25.89); here the server answers that the day now
// holds a different record.
test('admin: a booked period a colleague has since changed is not deleted, and the admin is told', async ({ page }) => {
    await page.clock.setFixedTime(LEAVE_LIST_DAY);   // the list must open on 2026, where the booking is
    await seedMemberSession(page, 'G. Miller');
    await page.addInitScript(() => {
        /** @type {any} */ (window).__E2E = Object.assign(/** @type {any} */ (window).__E2E || {}, {
            docs: [{ id: 'a1', memberName: 'G. Miller', date: '2026-03-02', type: 'annual_leave', value: 'AL', note: '' }],
            // What the server holds NOW, which is what a transaction reads: another manager has made the
            // day a worked rest day.
            txDocs: [{ id: 'a1', memberName: 'G. Miller', date: '2026-03-02', type: 'rdw', value: '09:00-17:00' }],
        });
    });
    await page.goto('/admin.html');
    await page.waitForSelector('.day-row', { timeout: 10000 });
    await page.locator('#fieldMember').selectOption('G. Miller');
    await page.locator('#alToggleHeader').click();
    await page.locator('#alBookedToggle').click();
    const btn = page.locator('#alBookedBody .btn-period-delete').first();
    await btn.click();
    await pastDoubleTap(page);
    await btn.click();
    await expect(page.locator('#alFeedback')).toContainText(/Someone else has changed this/);
    expect(await page.evaluate(() => (window.__E2E?.deletedPaths || []).length), 'something was deleted').toBe(0);
    await expect(page.locator('#alBookedBody .btn-period-delete')).toHaveCount(1);
});

// THE PAGE'S OWN WRITE IS NOT A COLLEAGUE'S (Nov 2026, review)
// A delete in Saved Changes, a leave or absence range, a Recorded dates delete and a leave-year move each
// leave the week grid alone while a change is staged in it, so as not to throw that change away. The week
// save compares each day with what its ROW showed, so the grid went on comparing with the record the page
// itself had just deleted or replaced: the next Save refused the admin's own work as "Someone else has
// changed …", and its advice — reload — threw every staged change away. The rows of the days such a write
// touched now follow it, and only those (admin-own-write.js): a staged change on one of them is cleared and
// named, never saved over the day as it now stands, and every other row keeps the record it was drawn from,
// which is what keeps a colleague's change refused.
const OWN_MON = 'm_2026-08-24_G.%20Miller', OWN_FRI = 'm_2026-08-28_G.%20Miller';
/** Monday 24 Aug's annual leave on record, and the week of Thu 27 Aug open on it.
 *  @param {import('@playwright/test').Page} page @param {any[]} [more] further saved records */
async function openWeekWithMondayLeave(page, more = []) {
    await page.addInitScript((rows) => {
        const w = /** @type {any} */ (window);
        w.__E2E = { ...(w.__E2E || {}), docs: rows };
    }, [{ id: OWN_MON, memberName: 'G. Miller', date: '2026-08-24', type: 'annual_leave', value: 'AL', note: '', source: 'manual' }, ...more]);
    await openAdminOnThisWeek(page);
}
/** @param {import('@playwright/test').Page} page @param {string} date */
const weekRow = (page, date) => page.locator(`.week-panel .day-row[data-date="${date}"]`);
/** Every day this page has written, as "date type", in order. @param {import('@playwright/test').Page} page */
const writtenDays = (page) => page.evaluate(() => (/** @type {any} */ (window).__E2E.batchWrites || [])
    .map((/** @type {any} */ w) => `${w.date} ${w.type}`));
/** The two-tap ✕ of one Saved Changes row, the card already open. @param {import('@playwright/test').Page} page @param {string} id */
async function deleteSavedChange(page, id) {
    const del = page.locator(`#overrideTableBody .btn-delete[data-id="${id}"]`);
    await clickInView(del);
    await expect(del).toHaveText('Delete?');
    await pastDoubleTap(page);
    await clickInView(del);
}
/** Book Annual Leave for Mon 24 – Tue 25 Aug on the leave card, and keep editing the week. @param {import('@playwright/test').Page} page */
async function bookMondayTuesdayLeave(page) {
    await page.locator('#alToggleHeader').click();
    await page.locator('#alRpGrid .rp-day[data-iso="2026-08-24"]').click();
    await page.locator('#alRpGrid .rp-day[data-iso="2026-08-25"]').click();
    await clickInView(page.locator('#alSaveBtn'));
    await expect(page.locator('#alFeedback')).toContainText('Recorded 2 days of Annual Leave', { timeout: 10000 });
    // With changes staged the week stays as it is, and nothing is asked: nobody asked to move, and a card would cover the
    // receipt with its Undo (28 Dec 2026).
    await expect(page.locator('#saveToast')).toBeVisible();
    await expect(page.locator('#unsavedQuestion')).toHaveCount(0);
}

test('admin: deleting a saved change for another day of the week keeps the staged edit, and the week then saves', async ({ page }) => {
    await openWeekWithMondayLeave(page);
    const monday = weekRow(page, '2026-08-24'), friday = weekRow(page, '2026-08-28');
    await expect(monday.locator('.overwrite-badge')).toContainText('Saved');
    await chooseType(friday, 'sick');   // an absence staged on Friday
    await page.locator('#overridesToggleHeader').click();
    await deleteSavedChange(page, OWN_MON);
    await expect(page.locator('#listFeedback')).toContainText(/Deleted .* for G\. Miller/);
    await expect(page.locator('#listFeedback'), 'nothing staged was on that day').not.toContainText('unsaved');
    // Monday is drawn as it now stands, with nothing saved; Friday's staged absence is untouched.
    await expect(monday, 'the deleted leave still showed as saved').not.toHaveClass(/has-override/);
    await expect(monday.locator('.overwrite-badge')).toHaveCount(0);
    await expect(friday.locator('.type-pill-btn[data-type="sick"]')).toHaveAttribute('aria-pressed', 'true');
    await clickInView(page.locator('#saveBtn'));
    await expect(page.locator('#formFeedback')).toContainText('1 change saved for G. Miller', { timeout: 10000 });
    expect(await writtenDays(page)).toEqual(['2026-08-28 sick']);
    expect(await page.evaluate(() => /** @type {any} */ (window).__E2E.deletedPaths), 'and the leave stays deleted')
        .toEqual([`overrides/${OWN_MON}`]);
});

// A READ STILL RUNNING WHEN A DELETE LANDS (25 Dec 2026). Its snapshot was taken while the record was there, and landing
// last it put the record back: listed, counted as leave and refused as "Someone else has changed…" until a reload. Each read
// puts back what landed after it began (`landWrite`, admin-override-store.js).
for (const from of ['a row', 'the ticked rows', 'a recorded period']) {
    test(`admin: ${from} deleted while everybody's changes are still being read stays deleted`, async ({ page }) => {
        await openWeekWithMondayLeave(page);
        await page.locator('#overridesToggleHeader').click();
        await page.evaluate(() => { /** @type {any} */ (window).__E2E.txHold = true; });   // the delete is slow…
        if (from === 'a row') await deleteSavedChange(page, OWN_MON);
        else {
            if (from === 'a recorded period') for (const id of ['alToggleHeader', 'alBookedToggle']) await clickInView(page.locator(`#${id}`));
            else await clickInView(page.locator(`#overrideTableBody .row-select[data-id="${OWN_MON}"]`));
            const del = from === 'a recorded period' ? page.locator('#alBookedBody .btn-period-delete').first() : page.locator('#bulkDeleteBtn');
            await clickInView(del);
            await pastDoubleTap(page);
            await clickInView(del);
        }
        await page.evaluate(() => { /** @type {any} */ (window).__E2E.docsHeld = true; });
        await clickInView(page.locator('#showAllOverridesBtn'));   // …and the read of everybody starts with the record still there
        await page.evaluate(() => { const e = /** @type {any} */ (window).__E2E; e.txHold = false; e.releaseTx(); });
        await expect(page.locator(from === 'a recorded period' ? '#alFeedback' : '#listFeedback'), 'said at once, not when the read lands').toContainText('Deleted');
        await page.evaluate(() => { /** @type {any} */ (window).__E2E.docsHeld = false; });
        await waitForReadsToLand(page);
        await expect(page.locator('#overrideTableBody'), 'the read brought the deleted leave back').toContainText('No recorded changes yet');
        await expect(page.locator('#alBookedBody .btn-period-delete'), 'and counted it as leave again').toHaveCount(0);
        await expect(weekRow(page, '2026-08-24')).not.toHaveClass(/has-override/);
    });
}

// TICKS AND THE BULK BAR ARE WORK TOO (slow-save audit, 14 Dec 2026). With nothing STAGED, a landed own write
// redrew the whole week — which unticks every day and resets the bulk bar. A manager who ticked days and chose a
// type while a delete was out lost both the moment it landed, and Apply went dead under them. Now only the days
// the write touched are redrawn whenever the admin has ANY work on the week (`holdsWork`, admin-overrides.js).
test('admin: ticked days and the bulk bar\'s type and time survive a saved change being deleted', async ({ page }) => {
    await openWeekWithMondayLeave(page);
    const monday = weekRow(page, '2026-08-24');
    await expect(monday.locator('.overwrite-badge')).toContainText('Saved');
    for (const date of ['2026-08-25', '2026-08-26']) await clickInView(weekRow(page, date).locator('.day-cb'));
    await unfoldBulkBar(page);   // it opens folded on every screen (admin-week-head.js)
    await clickInView(page.locator('#bulkTypePills .pill-rdw'));
    await page.locator('#bulkStart').fill('06:30');
    await expect(page.locator('#bulkSelCount'), 'premise').toHaveText('2 days selected');
    await page.locator('#overridesToggleHeader').click();
    await deleteSavedChange(page, OWN_MON);
    await expect(page.locator('#listFeedback')).toContainText(/Deleted .* for G\. Miller/);
    await expect(monday, 'the deleted leave still showed as saved').not.toHaveClass(/has-override/);
    for (const date of ['2026-08-25', '2026-08-26']) {
        await expect(weekRow(page, date).locator('.day-cb'), `${date} was unticked`).toBeChecked();
    }
    await expect(page.locator('#bulkTypePills .pill-rdw'), 'the chosen type was reset').toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#bulkStart'), 'the typed time was cleared').toHaveValue('06:30');
    await expect(page.locator('#bulkSelCount')).toHaveText('2 days selected');
});

test('admin: days ticked before a type is chosen survive a saved change being deleted', async ({ page }) => {
    await openWeekWithMondayLeave(page);
    await expect(weekRow(page, '2026-08-24').locator('.overwrite-badge')).toContainText('Saved');
    for (const date of ['2026-08-25', '2026-08-26']) await clickInView(weekRow(page, date).locator('.day-cb'));   // days first
    await page.locator('#overridesToggleHeader').click();
    await deleteSavedChange(page, OWN_MON);
    await expect(page.locator('#listFeedback')).toContainText(/Deleted .* for G\. Miller/);
    await expect(weekRow(page, '2026-08-24'), 'the deleted leave still showed as saved').not.toHaveClass(/has-override/);
    for (const date of ['2026-08-25', '2026-08-26']) {
        await expect(weekRow(page, date).locator('.day-cb'), `${date} was unticked`).toBeChecked();
    }
});

test('admin: the bulk bar\'s type and time survive a delete with no day ticked yet', async ({ page }) => {
    await openWeekWithMondayLeave(page);
    await expect(weekRow(page, '2026-08-24').locator('.overwrite-badge')).toContainText('Saved');
    await unfoldBulkBar(page);   // it opens folded on every screen (admin-week-head.js)
    await clickInView(page.locator('#bulkTypePills .pill-rdw'));   // type first, days next: a natural order
    await page.locator('#bulkStart').fill('06:30');
    await page.locator('#overridesToggleHeader').click();
    await deleteSavedChange(page, OWN_MON);
    await expect(page.locator('#listFeedback')).toContainText(/Deleted .* for G\. Miller/);
    await expect(weekRow(page, '2026-08-24'), 'the deleted leave still showed as saved').not.toHaveClass(/has-override/);
    await expect(page.locator('#bulkTypePills .pill-rdw'), 'the chosen type was reset').toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#bulkStart'), 'the typed time was cleared').toHaveValue('06:30');
});

// THE SAVED CHANGES TICKS GO WITH THE RECORDS (slow-save audit, 14 Dec 2026). The list is rebuilt whenever a load or
// a write lands, and was rebuilt unticked: a manager who ticked a row, and armed "Delete selected", while an earlier
// delete was still sending lost both the moment it landed. Rows still listed are ticked again by id (renderTable).
test('admin: a ticked saved change, and an armed Delete selected, survive another delete landing', async ({ page }) => {
    await openWeekWithMondayLeave(page, [{ id: OWN_FRI, memberName: 'G. Miller', date: '2026-08-28', type: 'annual_leave', value: 'AL', note: '', source: 'manual' }]);
    await page.locator('#overridesToggleHeader').click();
    const friTick = page.locator(`#overrideTableBody .row-select[data-id="${OWN_FRI}"]`);
    await page.evaluate(() => { /** @type {any} */ (window).__E2E.txHold = true; });   // the Monday delete is slow
    await deleteSavedChange(page, OWN_MON);
    await clickInView(friTick);                         // meanwhile, Friday ticked…
    const bulk = page.locator('#bulkDeleteBtn');
    await clickInView(bulk);                            // …and Delete selected armed
    await expect(bulk, 'premise: armed').toHaveClass(/confirming/);
    await page.evaluate(() => { const e = /** @type {any} */ (window).__E2E; e.txHold = false; e.releaseTx(); });
    await expect(page.locator('#listFeedback')).toContainText(/Deleted .* for G\. Miller/, { timeout: 10000 });
    await expect(page.locator(`#overrideTableBody .row-select[data-id="${OWN_MON}"]`), 'premise: the list was rebuilt').toHaveCount(0);
    await expect(friTick, 'the tick was thrown away').toBeChecked();
    await expect(bulk, 'Delete selected was disarmed').toHaveClass(/confirming/);
});

// HELD FOR HALF A SECOND, Enter repeats, and Chrome and Edge make every repeat a click: one key answered "Delete?", then the next row's, and the next, and Undo brought back only
// the last of them (1 Jan 2027). A second PRESS still deletes, and one row alone.
test('admin: Enter held down on a ✕ asks once and deletes nothing; pressed again it deletes that one row', async ({ page }, info) => {
    test.skip(isTouchProject(info), 'a keyboard');
    await openWeekWithMondayLeave(page, [{ id: OWN_FRI, memberName: 'G. Miller', date: '2026-08-28', type: 'annual_leave', value: 'AL', note: '', source: 'manual' }]);
    await page.locator('#overridesToggleHeader').click();
    const rows = page.locator('#overrideTableBody .btn-delete');
    await expect(rows.first()).toBeVisible();
    const before = await rows.count();
    expect(before).toBeGreaterThan(1);
    await rows.first().focus();
    const hold = async () => { await page.keyboard.down('Enter'); for (let i = 0; i < 12; i++) { await page.waitForTimeout(100); await page.keyboard.down('Enter'); } await page.keyboard.up('Enter'); };
    await hold();
    await expect(rows.first()).toHaveText('Delete?');
    await expect(rows).toHaveCount(before);
    await hold();
    await expect(rows).toHaveCount(before - 1);
});

// A SLOW DELETE DOES NOT TAKE FOCUS BACK (slow-save audit, 14 Dec 2026). A delete hands focus on as it lands — to the
// ✕ now in its place — for the keyboard user still on it. One that lands after the admin has gone on to type
// elsewhere pulled focus out from under them mid-word. It now hands focus on only while nothing else holds it.
test('admin: a saved-change delete that lands late leaves focus where the admin has moved it', async ({ page }) => {
    await openWeekWithMondayLeave(page, [{ id: OWN_FRI, memberName: 'G. Miller', date: '2026-08-28', type: 'annual_leave', value: 'AL', note: '', source: 'manual' }]);
    await page.locator('#overridesToggleHeader').click();
    await page.evaluate(() => { /** @type {any} */ (window).__E2E.txHold = true; });
    await deleteSavedChange(page, OWN_MON);
    await unfoldBulkBar(page);   // it opens folded on every screen (admin-week-head.js)
    const time = page.locator('#bulkStart');
    await clickInView(page.locator('#bulkTypePills .pill-rdw'));
    await time.focus();                                  // the admin goes on to type a time meanwhile
    await page.evaluate(() => { const e = /** @type {any} */ (window).__E2E; e.txHold = false; e.releaseTx(); });
    await expect(page.locator('#listFeedback')).toContainText(/Deleted .* for G\. Miller/, { timeout: 10000 });
    await expect(time, 'the landing took focus away').toBeFocused();
});

// THIS DEVICE'S OWN UNSENT SAVE GOES FIRST (v25.95). A save made offline waits in the device's queue and
// shows as saved, but a delete's transaction reads the SERVER, which does not hold it yet. Just after the
// signal returned, the delete called the record already gone and said "Deleted" — then the queued save
// landed and the record was back. Now the delete waits for the queue: held while it is held, and away the
// moment it is sent. The queue is the stub's (fixtures.js → waitForPendingWrites), a model of the SDK's —
// and so is the record: the real SDK marks a record whose own save is still queued (`hasPendingWrites`),
// and online the delete asks that record first (own-writes.js → "ONLINE, THE RECORDS FIRST"), so the
// stub is told which one it is (`pendingIds`). Marked clear, the delete would not wait, and rightly.
test('admin: a delete waits for the saves this device has not sent yet, then goes ahead', async ({ page }) => {
    await page.addInitScript((id) => {   // before the week's own seed, which keeps what is already here
        const w = /** @type {any} */ (window);
        w.__E2E = { ...(w.__E2E || {}), queuedWrites: true, pendingIds: [id] };
    }, OWN_MON);
    await openWeekWithMondayLeave(page);
    await page.locator('#overridesToggleHeader').click();
    await deleteSavedChange(page, OWN_MON);
    await expect.poll(() => page.evaluate(() => /** @type {any} */ (window).__E2E.queueWaits || 0),
        { message: 'the delete never waited for this device\'s queue' }).toBeGreaterThan(0);
    expect(await page.evaluate(() => /** @type {any} */ (window).__E2E.deletedPaths || []),
        'the delete read the server before this device\'s own save had reached it').toEqual([]);
    await expect(page.locator('#listFeedback')).not.toContainText('Deleted');
    await page.evaluate(() => /** @type {any} */ (window).__E2E.sendQueuedWrites());   // the signal returns
    await expect(page.locator('#listFeedback')).toContainText(/Deleted .* for G\. Miller/, { timeout: 10000 });
    expect(await page.evaluate(() => /** @type {any} */ (window).__E2E.deletedPaths)).toEqual([`overrides/${OWN_MON}`]);
});

test('admin: booking leave on other days of the week keeps the staged edit, and the week then saves', async ({ page }) => {
    await openAdminOnThisWeek(page);
    const friday = weekRow(page, '2026-08-28');
    await chooseType(friday, 'sick');
    await bookMondayTuesdayLeave(page);
    await expect(page.locator('#alFeedback'), 'nothing staged was on those days').not.toContainText('unsaved');
    // The booked days are drawn as saved leave; Friday's staged absence is untouched.
    for (const date of ['2026-08-24', '2026-08-25']) {
        await expect(weekRow(page, date).locator('.overwrite-badge'), `${date} did not show the leave just booked`).toContainText('Saved');
        await expect(weekRow(page, date).locator('.type-pill-btn[data-type="annual_leave"]')).toHaveAttribute('aria-pressed', 'true');
    }
    await expect(friday.locator('.type-pill-btn[data-type="sick"]')).toHaveAttribute('aria-pressed', 'true');
    await clickInView(page.locator('#saveBtn'));
    await expect(page.locator('#formFeedback')).toContainText('1 change saved for G. Miller', { timeout: 10000 });
    expect(await writtenDays(page)).toEqual(['2026-08-24 annual_leave', '2026-08-25 annual_leave', '2026-08-28 sick']);
});

// THE SAME DAY: CLEARED AND NAMED, NEVER SAVED OVER IT. The staged change was made over the day as it was;
// saving it over the day as the page's own write left it would silently undo that write. The day is drawn
// as it now stands and named where the write was made, the other staged rows stay, and setting the day
// again now saves, because the row compares with what the day holds now.
test('admin: deleting the saved change of a day with a staged edit clears that edit and says so, and the day then saves', async ({ page }) => {
    await openWeekWithMondayLeave(page);
    const monday = weekRow(page, '2026-08-24'), friday = weekRow(page, '2026-08-28');
    await chooseType(monday, 'sick');   // re-type Monday's leave as an absence
    await expect(monday.locator('.overwrite-badge')).toContainText('Updating');
    await chooseType(friday, 'sick');
    await page.locator('#overridesToggleHeader').click();
    await deleteSavedChange(page, OWN_MON);
    await expect(page.locator('#listFeedback')).toContainText(
        'Your unsaved change to Mon 24 Aug in Change a Shift was cleared, because that day has just changed. Set it again if you still want it.');
    await expect(monday.locator('.type-pill-btn[aria-pressed="true"]'), 'Monday still showed the cleared change').toHaveCount(0);
    await expect(monday.locator('.overwrite-badge')).toHaveCount(0);
    await expect(friday.locator('.type-pill-btn[data-type="sick"]'), 'the other staged day was lost').toHaveAttribute('aria-pressed', 'true');
    await chooseType(monday, 'sick');   // set again, over the day as it now stands
    await clickInView(page.locator('#saveBtn'));
    await expect(page.locator('#formFeedback')).toContainText('2 changes saved for G. Miller', { timeout: 10000 });
    await expect(page.locator('#formFeedback')).not.toContainText('Someone else');
    expect(await writtenDays(page)).toEqual(['2026-08-24 sick', '2026-08-28 sick']);
});

test('admin: booking leave over a day with a staged edit clears that edit and names it in the receipt', async ({ page }) => {
    await openAdminOnThisWeek(page);
    const tuesday = weekRow(page, '2026-08-25'), friday = weekRow(page, '2026-08-28');
    await chooseType(tuesday, 'sick');
    await chooseType(friday, 'sick');
    await bookMondayTuesdayLeave(page);
    await expect(page.locator('#alFeedback .save-receipt')).toContainText(
        'Your unsaved change to Tue 25 Aug in Change a Shift was cleared, because that day has just changed. Set it again if you still want it.');
    await expect(tuesday.locator('.type-pill-btn[data-type="annual_leave"]'), 'Tuesday did not show the leave just booked').toHaveAttribute('aria-pressed', 'true');
    await expect(tuesday.locator('.overwrite-badge')).toContainText('Saved');
    await expect(friday.locator('.type-pill-btn[data-type="sick"]')).toHaveAttribute('aria-pressed', 'true');
    await clickInView(page.locator('#saveBtn'));
    await expect(page.locator('#formFeedback')).toContainText('1 change saved for G. Miller', { timeout: 10000 });
    expect(await writtenDays(page), "the staged absence was written over the leave just booked")
        .toEqual(['2026-08-24 annual_leave', '2026-08-25 annual_leave', '2026-08-28 sick']);
});

// …AND A COLLEAGUE'S CHANGE IS STILL REFUSED. A colleague has changed Monday, a read has brought it into the
// page under Monday's staged edit, and the page then deletes FRIDAY's saved change itself. Only Friday's row
// follows that delete: redrawing Monday from the page's records would have put the colleague's change under
// the staged edit, and the save would then have written over it.
test('admin: a colleague\'s change on a staged day is still refused after the page deletes another day\'s saved change', async ({ page }) => {
    const fridayLeave = { id: OWN_FRI, memberName: 'G. Miller', date: '2026-08-28', type: 'annual_leave', value: 'AL', note: '', source: 'manual' };
    await openWeekWithMondayLeave(page, [fridayLeave]);
    const monday = weekRow(page, '2026-08-24'), friday = weekRow(page, '2026-08-28');
    await chooseType(monday, 'sick');   // re-type Monday's leave as an absence
    await page.evaluate((fri) => {
        const theirs = { id: 'm_2026-08-24_G.%20Miller', memberName: 'G. Miller', date: '2026-08-24', type: 'rdw', value: '14:00-22:00', note: '', source: 'manual', changedBy: 'S. Manager' };
        const w = /** @type {any} */ (window);
        w.__E2E.docs = [theirs, fri];
        w.__E2E.txDocs = [theirs, fri];
    }, fridayLeave);
    await page.locator('#overridesToggleHeader').click();
    await waitForReadsToLand(page, 'the All staff read never landed', { after: () => page.locator('#showAllOverridesBtn').click() });   // the read that brings the colleague's change into the page
    await deleteSavedChange(page, OWN_FRI);
    await expect(page.locator('#listFeedback')).toContainText(/Deleted .* for G\. Miller/);
    await expect(friday.locator('.overwrite-badge'), 'Friday follows the delete').toHaveCount(0);
    await expect(monday.locator('.type-pill-btn[data-type="sick"]'), "premise: Monday's staged edit is still on screen").toHaveAttribute('aria-pressed', 'true');
    await clickInView(page.locator('#saveBtn'));
    await expect(page.locator('#formFeedback')).toContainText(
        'Someone else has changed Mon 24 Aug since the page loaded, so nothing was saved.', { timeout: 10000 });
    expect(await writtenDays(page), "the colleague's RDW was overwritten").toEqual([]);
});

// AN ANSWER ABOUT A DAY THAT HAS CHANGED SINCE IS NOT APPLIED (review, Nov 2026). A row warned about its rest day and
// the warning was accepted (30 Nov 2026; until then it was answered "No"); a roster import since put a shift there,
// arriving in a read while the row sat staged. The planner, reading the fresh records, stopped warning — and the
// acceptance, given about a rest day, would have written leave over the shift as a swap. The commit's check, which
// looks at the day's own id, does not see an import, so the planner withholds the day and the save says it changed.
test('admin: a rest-day answer the record has since settled is not applied, and the save says the day changed', async ({ page }) => {
    // An invented member, on whichever week of the line puts a rest day (not a Sunday) in the week of 24 Aug 2026.
    const iso = (/** @type {Date} */ d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    let who = inventedCea(), rest = '';
    for (let w = 1; w <= CONFIG.MAIN_ROSTER_WEEKS && !rest; w++) {
        const m = inventedCea(w);
        for (let d = 24; d <= 29 && !rest; d++) if (isRestShift(getBaseShift(m, new Date(2026, 7, d, 12)))) { who = m; rest = iso(new Date(2026, 7, d, 12)); }
    }
    expect(rest, 'premise: a rest day on some week of the line').not.toBe('');
    await serveInventedMember(page, who);
    await openAdminOnThisWeek(page);
    await page.locator('#fieldMember').selectOption(who.name);
    const row = weekRow(page, rest);
    await chooseType(row, 'annual_leave');
    await clickInView(row.locator('.al-swap-btn'));   // "Use a leave day": the warning, accepted
    await page.evaluate(({ name, date }) => {
        const imported = { id: 'imported-shift', memberName: name, date, type: 'shift', value: '07:00-15:00', note: '', source: 'roster_import' };
        const w = /** @type {any} */ (window);
        w.__E2E.docs = [imported];
        w.__E2E.txDocs = [imported];
    }, { name: who.name, date: rest });
    await page.locator('#overridesToggleHeader').click();
    await waitForReadsToLand(page, 'the All staff read never landed', { after: () => page.locator('#showAllOverridesBtn').click() });   // the read that brings the import into the page
    await expect(row.locator('.type-pill-btn[data-type="annual_leave"]'), 'premise: the staged leave is still on screen').toHaveAttribute('aria-pressed', 'true');
    await clickInView(page.locator('#saveBtn'));
    await expect(page.locator('#formFeedback')).toContainText(
        `Someone else has changed ${fmtPeriodDate(rest)} since the page loaded, so nothing was saved.`, { timeout: 10000 });
    expect(await writtenDays(page), 'an acceptance given about a rest day is not applied over the shift').toEqual([]);
});

// A ROSTER PDF'S TURN COMES BACK WHEN THE CHANGE MADE OVER IT IS DELETED (whole-app check, 25 Dec 2026). The save used to
// delete the PDF's entry, so a change made by mistake and deleted left the base pattern on the Calendar: a turn nobody
// was rostered for, until that week was uploaded again. The whole journey, on the writes the page really sends.
test('admin: deleting a change made over a roster PDF day shows the PDF\'s shift again, not the usual pattern', async ({ page }) => {
    const who = await withInventedMember(page, { name: 'S. Siexample', currentWeek: 1 });
    await seedSession(page, 'G. Miller');
    await page.addInitScript(n => {
        localStorage.setItem('myb_roster_selected_member', n);
        const w = /** @type {any} */ (window);
        w.__E2E = { ...(w.__E2E || {}), authUser: true, writesLand: true, docsByQuery: { overrides: [{ id: 'pdf-day', memberName: n, date: '2027-01-12',
            type: 'shift', value: '10:35-19:05', note: '', source: 'roster_import', createdAt: 1_770_000_000_000 }] } };
    }, who);
    await page.goto('/admin.html');
    await page.waitForSelector('.day-row', { timeout: 10000 });
    await page.locator('#fieldDate').evaluate((el) => {
        /** @type {HTMLInputElement} */ (el).value = '2027-01-11';
        el.dispatchEvent(new Event('change', { bubbles: true }));
    });
    const row = page.locator('.day-row[data-date="2027-01-12"]');
    await expect(row.locator('.type-pill-btn[data-type="shift"]'), 'premise: the PDF\'s shift is on the day').toHaveAttribute('aria-pressed', 'true');
    await chooseType(row, 'sick');
    await clickInView(page.locator('#saveBtn'));
    await expect(page.locator('#formFeedback')).toContainText('1 change saved', { timeout: 10000 });
    await page.locator('#overridesToggleHeader').click();
    const cards = page.locator('#overrideTableBody .btn-delete');
    await expect(cards, 'one row for the day: the change in force').toHaveCount(1);
    await clickInView(cards.first());
    await pastDoubleTap(page);
    await clickInView(cards.first());
    await expect(page.locator('#listFeedback')).toContainText('Deleted', { timeout: 10000 });
    await expect(row.locator('.type-pill-btn[data-type="shift"]')).toHaveAttribute('aria-pressed', 'true');
    await expect(row.locator('.day-start'), 'its own times, not the pattern\'s').toHaveValue('10:35');
    await expect(page.locator('#overrideTableBody .source-pill'), 'and the PDF\'s entry is what the list holds').toHaveText('Weekly roster');
});

// …AND A CLEARED CHANGE TAKES THE OVER-ALLOWANCE QUESTION WITH IT: clearing is a change to the staged rows, so the question goes, as it does after a tap.
test('admin: clearing a staged day withdraws the over-allowance question that was waiting to save it', async ({ page }) => {
    const taken = [];
    for (const m of ['06', '07']) for (let d = 1; d <= 28; d++) taken.push(`2026-${m}-${String(d).padStart(2, '0')}`);
    await page.addInitScript((dates) => {
        const w = /** @type {any} */ (window);
        w.__E2E = { ...(w.__E2E || {}), docs: [
            ...dates.map((date, i) => ({ id: `al-${i}`, memberName: 'G. Miller', date, type: 'annual_leave', value: 'AL', note: '', source: 'manual' })),
            { id: 'm_2026-08-24_G.%20Miller', memberName: 'G. Miller', date: '2026-08-24', type: 'sick', value: 'SICK', note: '', source: 'manual' }] };
    }, taken);
    await openAdminOnThisWeek(page);
    const monday = weekRow(page, '2026-08-24');
    await chooseType(monday, 'annual_leave');   // the absence re-typed as leave, over the allowance
    await clickInView(page.locator('#saveBtn'));
    const bar = page.locator('#alConfirmBar');
    await expect(bar, 'premise: the leave is over the allowance, so Save asks').toHaveClass(/visible/);
    await page.locator('#overridesToggleHeader').click();
    await deleteSavedChange(page, 'm_2026-08-24_G.%20Miller');
    await expect(page.locator('#listFeedback')).toContainText('Your unsaved change to Mon 24 Aug in Change a Shift was cleared');
    await expect(bar, 'the question still offered to save the cleared change').not.toHaveClass(/visible/);
    await expect(page.locator('#alConfirmSaveBtn')).toBeDisabled();
    expect(await writtenDays(page)).toEqual([]);
});

// The two other own writes, each through its own card: a Recorded dates delete (admin-period-delete.js) and a
// leave-year move (admin-leave-year.js). The cleared day is named on the card's line, not in its toast.
test('admin: a Recorded dates delete over a day with a staged edit clears that edit and names it on the card', async ({ page }) => {
    await openWeekWithMondayLeave(page);
    const monday = weekRow(page, '2026-08-24'), friday = weekRow(page, '2026-08-28');
    await chooseType(monday, 'sick');
    await chooseType(friday, 'sick');
    await page.locator('#alToggleHeader').click();
    await page.locator('#alBookedToggle').click();
    const del = page.locator('#alBookedBody .btn-period-delete').first();
    await clickInView(del);
    await expect(del).toHaveText('Delete?');
    await pastDoubleTap(page);
    await clickInView(del);
    // The receipt names the seeded member, read from the session rather than written beside its count.
    const me = await page.evaluate(() => JSON.parse(localStorage.getItem('myb_admin_session') ?? '{}').name);
    await expect(page.locator('#alFeedback')).toHaveText(`✓ Deleted 1 day of Annual Leave for ${me}. `
        + 'Your unsaved change to Mon 24 Aug in Change a Shift was cleared, because that day has just changed. Set it again if you still want it.');
    await expect(page.locator('#saveToast')).toHaveText(`✓ Deleted 1 day of Annual Leave for ${me}Undo`);
    await expect(monday.locator('.type-pill-btn[aria-pressed="true"]')).toHaveCount(0);
    await expect(friday.locator('.type-pill-btn[data-type="sick"]')).toHaveAttribute('aria-pressed', 'true');
    await clickInView(page.locator('#saveBtn'));
    await expect(page.locator('#formFeedback')).toContainText('1 change saved for G. Miller', { timeout: 10000 });
    expect(await writtenDays(page)).toEqual(['2026-08-28 sick']);
});

test('admin: a leave-year move of a day with a staged edit clears that edit and names it on the panel', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-11-03T09:00:00Z'));
    await seedMemberSession(page, 'G. Miller');
    await page.addInitScript(() => {
        const w = /** @type {any} */ (window);
        w.__E2E = { ...(w.__E2E || {}), leaveYearChoice: true, docs: [{ id: 'm_2027-01-05_G.%20Miller', memberName: 'G. Miller',
            date: '2027-01-05', type: 'annual_leave', value: 'AL', note: '', source: 'manual' }] };
    });
    await page.goto('/admin.html');
    await page.waitForSelector('.day-row', { timeout: 10000 });
    await page.locator('#fieldDate').evaluate((el) => {
        /** @type {HTMLInputElement} */ (el).value = '2027-01-05';
        el.dispatchEvent(new Event('change', { bubbles: true }));
    });
    const tuesday = weekRow(page, '2027-01-05'), wednesday = weekRow(page, '2027-01-06');
    await expect(tuesday.locator('.overwrite-badge')).toContainText('Saved');
    await chooseType(tuesday, 'sick');
    await chooseType(wednesday, 'sick');
    await page.locator('#alToggleHeader').click();
    await clickInView(page.locator('#alLeaveYear .leaveyear-opt[data-date="2027-01-05"][data-year="2026"]'));
    await expect(page.locator('#alLeaveYearFeedback')).toHaveText('✓ Saved — Tue 5 Jan now comes out of 2026’s allowance. '
        + 'Your unsaved change to Tue 5 Jan in Change a Shift was cleared, because that day has just changed. Set it again if you still want it.');
    await expect(tuesday.locator('.type-pill-btn[data-type="annual_leave"]'), 'Tuesday shows the moved leave').toHaveAttribute('aria-pressed', 'true');
    await expect(wednesday.locator('.type-pill-btn[data-type="sick"]')).toHaveAttribute('aria-pressed', 'true');
    await clickInView(page.locator('#saveBtn'));
    await expect(page.locator('#formFeedback')).toContainText('1 change saved for G. Miller', { timeout: 10000 });
    expect(await writtenDays(page)).toEqual(['2027-01-05 annual_leave', '2027-01-06 sick']);
});

test('admin: "All staff" fetches everyone rather than listing whoever happened to be loaded',
    async ({ page }) => {
        // A short list that looks complete is the failure the query-cap banner exists to prevent one
        // level up; rendering All staff from a per-member cache would be the same defect earlier.
        await seedSession(page, 'G. Miller');
        await page.goto('/admin.html');
        await page.waitForSelector('.day-row', { timeout: 10000 });

        // Saved Changes is a collapsible card and ships collapsed, so the toggle exists but is not
        // reachable until it is opened — the same route a manager takes.
        await page.locator('#overridesToggleHeader').click();
        const showAll = page.locator('#showAllOverridesBtn');
        await expect(showAll).toBeVisible();
        // EVERYONE'S records (test audit, 24 Dec 2026): a read of the collection with no member filter, not merely one
        // read more than before.
        const wholeReads = () => page.evaluate(() => (window.__E2E?.docReadLog || []).filter((/** @type {any} */ r) =>
            r.collection === 'overrides' && !r.wheres.some((/** @type {any} */ w) => w[0] === 'memberName')).length);
        expect(await wholeReads(), 'premise: no whole-collection read before it is asked for').toBe(0);
        await showAll.click();

        await expect.poll(wholeReads, { message: 'turning on All staff must read everyone’s saved changes' }).toBeGreaterThan(0);
        await expect(showAll, 'and the toggle flips so it can be turned back off')
            .toHaveText('This person only');
    });

// WHO A WRITE CAN BE FOR — the coordinator's own guards (shell audit, 16 Dec 2026). Each line below was deleted or
// inverted with no lane going red: the leaver's cleared selects (without them every booking targets the FIRST member on
// the roster), a member's lock to their own name, the bulk bar's missing Other, and ✏️ refusing a hidden member's row.
test('admin: a signed-in LEAVER gets every member select cleared and disabled, so no booking can target a colleague', async ({ page }) => {
    const leaver = await withInventedMember(page, { name: 'L. Eaverexample', hidden: true });
    await seedMemberSession(page, leaver);
    await page.goto('/admin.html');
    await expect(page.locator('body')).toHaveClass(/auth-ready/, { timeout: 10000 });
    for (const id of ['fieldMember', 'alMember', 'sickMember']) {
        await expect(page.locator(`#${id}`), `#${id} was left on a colleague`).toHaveValue('');
        await expect(page.locator(`#${id}`)).toBeDisabled();
    }
    await expect(page.locator('#weekGrid')).toHaveText('Your account is no longer on the roster — please contact the admin.');
    await expect(page.locator('#alToggleHeader .hint')).toHaveText('Not available for this account');
});

// WHAT THE SERVER ALLOWS IS THE TOKEN'S, NOT THE PAGE'S (claim-retry.js). A manager just put on the list holds a token
// from before it: their save for a colleague is refused, the token renewed ONCE and the save sent ONCE more. An account
// the server does not hold as a manager's is refused again, and is told so. A member saves their own days on their own.
for (const [who, knobs, says, sent] of /** @type {const} */ ([
    ['a manager whose sign-in predates their manager claim', { staleToken: true }, '1 change saved for', { refused: 1, renewed: 1, saved: 1 }],
    ['a manager the server holds as a plain member', { claims: true }, 'you may have been signed out. Please sign in again.', { refused: 2, renewed: 1, saved: 0 }],
    ['a plain member, on their own week', null, '1 change saved for', { refused: 0, renewed: 0, saved: 1 }],
])) test(`admin: ${who} saves an absence — by the token, renewed at most once`, async ({ page }) => {
    const self = await withInventedMember(page, { name: 'D. Waexample' });
    const colleague = await withInventedMember(page, { name: 'S. Siexample' });
    if (knobs) await withManagers(page, [self]);
    await seedSession(page, self);
    await page.addInitScript(([knob, name, epoch, member]) => {
        localStorage.setItem('myb_claim_epoch', String(epoch));   // or the page renews every device's token once, as it opens
        localStorage.setItem('myb_roster_selected_member', member);
        window.__E2E = { authUser: true, ...(knob ? { [knob]: { name, member: name } } : {}) };
    }, /** @type {const} */ ([knobs && Object.keys(knobs)[0], self, CONFIG.CLAIM_EPOCH, knobs ? colleague : self]));
    await page.goto('/admin.html?date=2027-01-11');
    const monday = page.locator('.day-row[data-date="2027-01-11"]');
    await expect(page.locator('#fieldMember')).toHaveValue(knobs ? colleague : self);
    await waitForReadsToLand(page);
    await chooseType(monday, 'sick');
    await page.locator('#saveBtn').click();
    await expect(page.locator('#formFeedback')).toContainText(says);
    const got = await page.evaluate(() => { const e = /** @type {any} */ (window).__E2E; return { refused: (e.refusedWrites || []).length, renewed: e.tokenRefreshes || 0, saved: (e.batchWrites || []).length }; });
    expect(got).toEqual(sent);
});

test('admin: a member who is neither admin nor manager is locked to their own name, and the bulk bar offers no Other', async ({ page }) => {
    const self = { name: await withInventedMember(page) };
    await seedMemberSession(page, self.name);
    await page.goto('/admin.html');
    await page.waitForSelector('.day-row', { timeout: 10000 });
    for (const id of ['fieldMember', 'alMember', 'sickMember']) {
        await expect(page.locator(`#${id}`)).toHaveValue(self.name);
        await expect(page.locator(`#${id}`), `#${id} let a member pick a colleague`).toBeDisabled();
    }
    await expect(page.locator('#bulkTypePills .pill-annual_leave'), 'premise: the bulk pills were drawn').toHaveCount(1);
    await expect(page.locator('#bulkTypePills .pill-other'), 'a bulk Other always failed at Save').toHaveCount(0);
});

test('admin: ✏️ on a hidden member\'s Saved Changes row refuses, and the week stays on the member it was on', async ({ page }) => {
    const leaver = await withInventedMember(page, { name: 'L. Eaverexample', hidden: true });
    // An invented second admin: only the master admin can put somebody back, so anybody else is sent to them.
    const by = await withSecondAdmin(page);
    await page.clock.setFixedTime(new Date('2026-08-27T09:00:00Z'));
    await seedMemberSession(page, by);
    await page.addInitScript((name) => {
        const w = /** @type {any} */ (window); w.__E2E = w.__E2E || {};
        w.__E2E.docs = [{ id: 'h1', memberName: name, date: '2026-08-10', type: 'annual_leave', value: 'AL', note: '', source: 'manual' }];
    }, leaver);
    await page.goto('/admin.html');
    await page.waitForSelector('.day-row', { timeout: 10000 });
    await page.locator('#fieldMember').selectOption('G. Miller');
    await page.locator('#overridesToggleHeader').click();
    await waitForReadsToLand(page, 'the All staff read never landed', { after: () => page.locator('#showAllOverridesBtn').click() });
    // WITH A CHANGE STAGED (25 Dec 2026): refused before it is asked about. Asked first, "Discard" was given for a move that
    // was then refused, and the day stayed staged with nothing guarding it.
    await chooseType(weekRow(page, '2026-08-27'), 'correction');
    await clickInView(page.locator(`.btn-edit[data-member="${leaver}"]`).first());
    await expect(page.locator('#unsavedQuestion'), 'asked to discard for a move that cannot happen').toHaveCount(0);
    await expect(page.locator('#formFeedback')).toContainText(`${leaver} isn’t on the roster any more`);
    await expect(page.locator('#formFeedback')).toContainText(`or ask ${CONFIG.MASTER_ADMIN} to put them back on the roster`);
    await expect(page.locator('#fieldMember'), 'the ✏️ went on to edit whoever was selected').toHaveValue('G. Miller');
    await page.locator('#nextWeekBtn').click();
    await expect(page.locator('#unsavedQuestion'), 'the staged day is still guarded').toBeVisible();
});

/** How many of this page's writes are held out by the stub. @param {import('@playwright/test').Page} page */
const heldWrites = (page) => page.evaluate(() => (/** @type {any} */ (window).__E2E._held || []).length);
/** A range put on a leave or absence card as its picker puts it. @param {import('@playwright/test').Page} page
 *  @param {'al'|'sick'} card @param {string} from @param {string} [to] */
const pickRange = (page, card, from, to = from) => page.evaluate((days) => {
    for (const [id, v] of days) {
        const el = /** @type {HTMLInputElement} */ (document.getElementById(id)); el.value = v; el.dispatchEvent(new Event('change'));
    }
}, [[`${card}From`, from], [`${card}To`, to]]);

// ONE WRITE AT A TIME ON THIS PAGE, DELETES INCLUDED (27 Dec 2026): `sendAlone`, whose wiring only a page shows.
test('admin: a delete pressed while a booking is still saving is refused, from both lists, and deletes nothing', async ({ page }) => {
    await page.clock.setFixedTime(LEAVE_LIST_DAY);
    const name = await withInventedMember(page, { currentWeek: 1 });
    await seedMemberSession(page, 'G. Miller');
    await page.addInitScript((who) => {
        const w = /** @type {any} */ (window);
        w.__E2E = { ...(w.__E2E || {}), holdCommits: true, docs: [{ id: 'a1', memberName: who, date: '2026-11-09', type: 'annual_leave', value: 'AL', note: '', source: 'manual' }] };
    }, name);
    await page.goto('/admin.html');
    await page.waitForSelector('.day-row', { timeout: 10000 });
    await page.locator('#fieldMember').selectOption(name);
    await page.locator('#sickToggleHeader').click();
    await pickRange(page, 'sick', '2026-11-09');
    await clickInView(page.locator('#sickSaveBtn'));
    await expect.poll(() => heldWrites(page), { message: 'premise: the absence is sending' }).toBe(1);
    const STILL = 'Another change is still saving — try again when it has finished.';
    for (const [card, fold, btn, line] of [['#alToggleHeader', '#alBookedToggle', '#alBookedBody .btn-period-delete', '#alFeedback'], ['#overridesToggleHeader', '', '#overrideTableBody .btn-delete', '#listFeedback']]) {
        await clickInView(page.locator(card));
        if (fold) await clickInView(page.locator(fold));
        await clickInView(page.locator(btn).first());
        await pastDoubleTap(page);
        await clickInView(page.locator(btn).first());
        await expect(page.locator(line)).toHaveText(new RegExp(STILL));
    }
    expect(await page.evaluate(() => (/** @type {any} */ (window).__E2E.deletedPaths || []).length)).toBe(0);
    await page.evaluate(() => /** @type {any} */ (window).__E2E.releaseCommits());
    await expect(page.locator('#sickFeedback')).toContainText('Recorded 1 absence day');
});

// A REFUSAL GOES WITH WHAT WAS REFUSED (27 Dec 2026): it names nobody, and stood beside the next person's own preview.
test('admin: a refusal goes with the person, and with the days let go of', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-08-27T09:00:00Z'));
    const name = await withInventedMember(page, { currentWeek: 1 });
    await seedMemberSession(page, 'G. Miller');
    await page.goto('/admin.html');
    await page.waitForSelector('.day-row', { timeout: 10000 });
    await page.locator('#fieldMember').selectOption(name);
    // A day refused at Save: RDW with half a time.
    const day = page.locator('.week-panel .day-row[data-date="2026-08-26"]');
    const refuse = async () => {
        await chooseType(day, 'rdw');
        await day.locator('.day-start').fill('09:00');
        await day.locator('.day-end').fill('');
        await clickInView(page.locator('#saveBtn'));
        await expect(page.locator('#formFeedback')).toContainText('Can’t save');
    };
    await refuse();
    await day.locator('.day-cb').click();                          // unticked: the refused day is let go of
    await expect(page.locator('#formFeedback')).toHaveText('');
    await refuse();
    await clickInView(page.locator('#stagedDiscardBtn'));
    await expect(page.locator('#formFeedback')).toHaveText('');
    await refuse();
    await clickInView(page.locator('#nextWeekBtn'));
    await page.locator('#unsavedDiscardBtn').click();
    await expect(page.locator('#formFeedback')).toHaveText('');
    // An absence refused by the server, then somebody else chosen.
    await clickInView(page.locator('#sickToggleHeader'));
    await pickRange(page, 'sick', '2026-09-08');
    await page.evaluate(() => { /** @type {any} */ (window).__E2E.txDocs = [{ id: 'm_2026-09-08_Q.%20Example', memberName: 'Q. Example', date: '2026-09-08', type: 'annual_leave', value: 'AL', note: '', source: 'manual' }]; });
    await clickInView(page.locator('#sickSaveBtn'));
    await expect(page.locator('#sickFeedback')).toContainText('Someone else has changed Tue 8 Sep');
    await page.locator('#fieldMember').selectOption('G. Miller');
    await expect(page.locator('#sickFeedback')).toHaveText('');
});

// A BOOKING LANDING LATE DOES NOT TAKE THE PLACE OF A MOVE ALREADY ASKED ABOUT (27 Dec 2026).
test('admin: a booking that lands while the discard question is up leaves the move it is asking about', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-08-27T09:00:00Z'));
    const name = await withInventedMember(page, { currentWeek: 1 });
    await seedMemberSession(page, 'G. Miller');
    await page.goto('/admin.html');
    await page.waitForSelector('.day-row', { timeout: 10000 });
    await page.locator('#fieldMember').selectOption(name);
    await page.locator('#sickToggleHeader').click();
    await pickRange(page, 'sick', '2026-09-22');
    await page.evaluate(() => { /** @type {any} */ (window).__E2E.holdCommits = true; });
    await chooseType(page.locator('.week-panel .day-row[data-date="2026-08-26"]'), 'correction');
    await clickInView(page.locator('#sickSaveBtn'));
    await expect.poll(() => heldWrites(page), { message: 'premise: the absence is sending' }).toBe(1);
    await clickInView(page.locator('#nextWeekBtn'));
    await expect(page.locator('#unsavedQuestionTitle')).toHaveText('Still saving');
    await expect(page.locator('#unsavedQuestionMsg')).toHaveText('Another change is being saved. You can discard these once it’s done.');
    await page.evaluate(() => /** @type {any} */ (window).__E2E.releaseCommits());
    await expect(page.locator('#sickFeedback')).toContainText('Recorded 1 absence day');
    await page.locator('#unsavedDiscardBtn').click();
    await expect(page.locator('#fieldDate')).toHaveValue('2026-09-03');
});

test('admin: a member is told of their own days', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-08-27T09:00:00Z'));
    const name = await withInventedMember(page, { currentWeek: 1, startDate: new Date(2026, 7, 26) });
    await seedMemberSession(page, name);
    await page.goto('/admin.html');
    await page.waitForSelector('.day-row', { timeout: 10000 });
    for (const p of /** @type {const} */ (['al', 'sick'])) {
        await clickInView(page.locator(`#${p}ToggleHeader`));
        await pickRange(page, p, '2026-08-24', '2026-08-28');
        await expect(page.locator(`#${p}Preview`)).toContainText('2 days skipped before your start date');
    }
});

// A DOUBLE TAP IS ONE GESTURE (27 Dec 2026): each of these turns into its own opposite, or moves, so the second half undid it.
test('admin: a double tap stages the day once, and a second tap later still takes it off', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-08-27T09:00:00Z'));
    const name = await withInventedMember(page, { currentWeek: 1 });
    await seedMemberSession(page, 'G. Miller');
    await page.goto('/admin.html');
    await page.waitForSelector('.day-row', { timeout: 10000 });
    await page.locator('#fieldMember').selectOption(name);
    const day = page.locator('.week-panel .day-row[data-date="2026-08-26"]'), pill = day.locator('.type-pill-btn[data-type="sick"]');
    await day.locator('.day-cb').dblclick();
    await expect(day.locator('.day-cb')).toBeChecked();
    await expect(page.locator('.week-panel .day-cb:checked'), 'the day beside it moved under the second tap').toHaveCount(1);
    // …and another, with the many-days panel open already: the first tick opened it, and moved the day out from under its own second tap.
    const next = page.locator('.week-panel .day-row[data-date="2026-08-27"] .day-cb');
    await next.dblclick();
    await expect(next).toBeChecked();
    await pastDoubleTap(page);
    await next.click();
    await pill.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }));   // clear of the staged bar, which takes the second tap
    await pill.dblclick();
    await expect(pill).toHaveAttribute('aria-pressed', 'true');
    await pastDoubleTap(page);
    await pill.click();
    await expect(pill).toHaveAttribute('aria-pressed', 'false');
    await unfoldBulkBar(page);
    const many = page.locator('#bulkTypePills .type-pill-btn').first();
    await many.dblclick();
    await expect(many).toHaveAttribute('aria-pressed', 'true');
    await clickInView(page.locator('#overridesToggleHeader'));
    await page.locator('#showAllOverridesBtn').dblclick();
    await expect(page.locator('#showAllOverridesBtn')).toHaveText('This person only');
    await clickInView(page.locator('#sickToggleHeader'));
    await page.locator('#sickRangePicker [data-iso="2026-08-26"]').click();
    await page.locator('#sickRangePicker [data-iso="2026-08-28"]').dblclick();
    expect(await page.evaluate(() => ['sickFrom', 'sickTo'].map(id => /** @type {HTMLInputElement} */ (document.getElementById(id)).value))).toEqual(['2026-08-26', '2026-08-28']);
});

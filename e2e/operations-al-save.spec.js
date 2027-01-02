/**
 * operations-al-save.spec.js — Operations: the Annual Leave sheet card's Save and Undo.
 */
import { test, expect } from './fixtures.js';
import { collectFatalErrors, wearsQuietTint } from './helpers.js';
import { alSheetFixture, findDay, isTimed } from './al-sheet-fixture.js';
import { manualOverrideId } from '../override-id.js';
import { dayLabel, CARD_WORDS, checkedWords, SAVE_WORDS, questionWords, confirmWords, saveButtonWords, receiptWords,
    refusalWords, undoConfirmWords, undoneWords, savingWords, leftFreeWords, REMOVAL_WORDS, absenceQuestionWords,
    unansweredWords, keptAbsenceWords, replacedQuestionWords, keptReplacedWords, shiftQuestionWords, keptShiftWords,
    NEWER_NOT_ASKED, answeredNoWords, allowanceSetWords } from '../al-leave-words.js';
import { entitlementFor } from '../al-entitlement.js';
import { LEAVE_FILE_MAX_AGE_DAYS } from '../al-leave-file.js';
import { LATE_IN_THE_YEAR, openAlSheet, chooseLeaveFile, tapIsHeld, alSheetCardBusy, personRow } from './operations-helpers.js';

// ANNUAL LEAVE SHEET: THE SAVE (Phase 2b, 14 Nov 2026)
// operations-al-save.js on the real page: a rest day answered in Admin's own words, a person confirmed,
// each day written at its fixed id as the Admin leave card writes it, the upload log written LAST from
// what the server then holds, the fresh check after it, and the Undo. The stub's writesLand mode lands
// every committed write where the next read sees it (fixtures.js), so the log and the Undo read back
// what the Save wrote: a test that counted calls could not tell a Save that wrote the right records
// from one that wrote anything. Names and dates come from al-sheet-fixture.js, by rule.

/** Every document a transaction or batch set in a collection, in order. @param {import('@playwright/test').Page} page @param {string} col */
const writtenTo = (page, col) => page.evaluate(c => (/** @type {any} */ (window).__E2E?.setWrites || [])
    .filter((/** @type {any} */ w) => w.path.startsWith(`${c}/`)), col);

/**
 * Check the fixture's file, open member A, answer their rest day and confirm them. Returns A's fold.
 * @param {import('@playwright/test').Page} page @param {any} fx @param {'swapped'|'free'} [answer]
 */
async function confirmA(page, fx, answer = 'swapped') {
    await chooseLeaveFile(page, fx.text);
    await page.locator('#alSheetCheckBtn').click();
    await expect(page.locator('#alSheetFeedback')).toHaveText(checkedWords(2));
    const a = personRow(page, fx.A.name);
    await a.locator('.al-sheet-person-head').click();
    await expect(a.locator('.al-sheet-chips'), 'premise: still to answer').toContainText('1 rest day to ask about');
    const group = a.getByRole('radiogroup', { name: questionWords(fx.dates.restDay) });
    await group.getByRole('radio', { name: answer === 'swapped' ? SAVE_WORDS.swapped : SAVE_WORDS.free }).check();
    const add = answer === 'swapped' ? 2 : 1;
    await expect(a.locator('.al-sheet-chips'), 'the chip says what was answered').toContainText(answer === 'swapped' ? '2 not in the app' : '1 rest day, nothing recorded');
    await a.getByRole('checkbox', { name: confirmWords({ name: fx.A.name, add, swap: 0 }) }).check();
    await expect(page.locator('#alSheetSaveBtn')).toHaveText(saveButtonWords({ days: add, people: 1 }));
    return a;
}

test('operations annual leave sheet: the Save adds a confirmed person’s missing days and an answered rest day, records itself, and can be undone', async ({ page }) => {
    const errors = collectFatalErrors(page);
    const fx = await alSheetFixture();
    // Three earlier years' logs. The Save keeps every year the oldest saveable sheet's check reads (al-leave-log.js →
    // oldestKeptLogYear) and clears anything older (al-leave-save.js → pruneUploadLogs): in January last year's sheet
    // can still be saved, and its check reads the year before's logs too (an audit, 16 Dec 2026: the prune took
    // those). None of them can refuse this file: every copy is older than it.
    const thisYear = new Date().getFullYear();
    const oldLog = (/** @type {string} */ id, /** @type {number} */ year) => ({ id, year, fileDigest: `sha256:${'a'.repeat(64)}`,
        workbookSha256: 'a'.repeat(64), clerksLastSaved: '2000-01-03T09:00:00Z', lastSavedByClerk: true,
        savedAt: Date.now() - 400 * 86_400_000, savedBy: 'G. Miller', appVersion: 'e2e', inLine: [], added: [] });
    // Last year's was logged by a server ten minutes ahead of this device: a Save now still begins after it.
    const ahead = Date.now() + 600_000;
    await openAlSheet(page, fx.records, { writesLand: true, docsByQuery: { overrides: fx.records,
        alUploads: [oldLog('log-too-old', thisYear - 3), oldLog('log-year-before-last', thisYear - 2), { ...oldLog('log-last-year', thisYear - 1), savedAt: ahead }] } });
    await chooseLeaveFile(page, fx.text);
    await page.locator('#alSheetCheckBtn').click();
    const save = page.locator('#alSheetSaveBtn');
    await expect(save, 'nothing is saved for a person nobody confirmed').toHaveText(SAVE_WORDS.confirmFirst);
    await expect.poll(() => wearsQuietTint(page.locator('#alSheetCheckBtn')), 'the check has answered, so the Save is the card’s one navy act').toBe(true);
    await expect(save).toBeDisabled();
    const a = personRow(page, fx.A.name);
    await a.locator('.al-sheet-person-head').click();
    // The unanswered rest day is asked, never defaulted, and is not in the count until it is answered.
    const group = a.getByRole('radiogroup', { name: questionWords(fx.dates.restDay) });
    await expect(group.getByRole('radio', { checked: true })).toHaveCount(0);
    await expect(a.getByRole('checkbox', { name: confirmWords({ name: fx.A.name, add: 1, swap: 0 }) })).toBeVisible();
    await expect(a.locator('.al-sheet-save-person .al-sheet-explain').first()).toContainText('still to answer');
    expect(await tapIsHeld(page), 'nothing answered yet: a notification tap goes straight through').toBe(false);
    const confirmOne = a.getByRole('checkbox', { name: confirmWords({ name: fx.A.name, add: 1, swap: 0 }) });
    await confirmOne.check();
    expect(await tapIsHeld(page), 'a person confirmed and not saved: a tap asks first').toBe(true);
    await confirmOne.uncheck();
    expect(await tapIsHeld(page), 'unticked again, nothing is unsaved').toBe(false);
    await group.getByRole('radio', { name: SAVE_WORDS.swapped }).check();
    expect(await tapIsHeld(page), 'an answer not yet saved: a notification tap asks first').toBe(true);
    await a.getByRole('checkbox', { name: confirmWords({ name: fx.A.name, add: 2, swap: 0 }) }).check();
    await expect(a.locator('.al-sheet-after')).toContainText('After this Save — ');
    await expect(save).toHaveText(saveButtonWords({ days: 2, people: 1 }));

    await save.click();
    const feedback = page.locator('#alSheetFeedback');
    await expect(feedback).toContainText(receiptWords({ days: 2, people: 1, refused: new Map() })[0]);
    await expect(feedback).toContainText(SAVE_WORDS.recorded);
    await expect(feedback, 'a clean Save reads as one').toHaveClass(/huddle-feedback--ok/);
    await expect(feedback, 'focus goes to the receipt, so a reader at the foot of the list is taken to it').toBeFocused();
    const days = [fx.dates.missing, fx.dates.restDay];
    const writes = await writtenTo(page, 'overrides');
    expect(writes.map(w => w.path).sort()).toEqual(days.map(d => `overrides/${manualOverrideId(fx.A.name, d)}`).sort());
    const byDate = Object.fromEntries(writes.map(w => [w.data.date, w.data]));
    expect(byDate[fx.dates.missing]).toMatchObject({ memberName: fx.A.name, type: 'annual_leave', value: 'AL', note: '', source: 'manual', changedBy: 'G. Miller' });
    expect(byDate[fx.dates.missing].replacedType, 'a working day has nothing to put back').toBeUndefined();
    expect(byDate[fx.dates.restDay].replacedType, 'the answered swap is recorded, so the rest day costs a day').toBe('shift');
    const logs = await writtenTo(page, 'alUploads');
    expect(logs, 'one log, written once').toHaveLength(1);
    const added = days.map(d => `${fx.A.name}|${d}`).sort();
    expect(logs[0].data).toMatchObject({ year: fx.year, fileDigest: fx.file.digest, workbookSha256: fx.file.source.sha256,
        clerksLastSaved: fx.file.source.clerksLastSaved, lastSavedByClerk: true, savedBy: 'G. Miller', added });
    expect(logs[0].data.inLine, 'every sheet day the app now holds as leave, the days already right included').toEqual(
        [...added, `${fx.A.name}|${fx.dates.match}`, `${fx.B.name}|${fx.dates.bMatch}`].sort());
    // Every record carries the id of the Save's own log, minted before the first write, and the log says
    // so: that mark, not a date, is how its Undo knows a day is still the Save's (al-leave-log.js).
    const logId = String(logs[0].path).slice('alUploads/'.length);
    expect(logs[0].data.writesMarked, 'the log says its Save marked every record').toBe(true);
    expect(new Date(logs[0].data.startedAt).getTime(), 'after every Save already logged, whatever this device’s clock says').toBeGreaterThan(ahead);
    for (const w of writes) expect(w.data.uploadId, `${w.data.date} carries the id of the Save’s log`).toBe(logId);
    // The fresh check: A's two days are in line, nothing is left to save, and the Save can be undone.
    await expect(page.locator('#alSheetSaveBtn'), 'the same file again has nothing to save').toHaveCount(0);
    await expect(page.locator('.al-sheet-last')).toContainText('adding 2 days of leave');
    expect(await tapIsHeld(page), 'saved: nothing unsaved holds a tap').toBe(false);
    // Housekeeping, off the Save's path (it never holds the receipt — its own test is below).
    const pruned = () => page.evaluate(() => /** @type {any} */ (window).__E2E.batchDeletes || []);
    await expect.poll(pruned, 'a log from before the year before last is cleared').toContain('alUploads/log-too-old');
    expect(await pruned(), 'last year’s is kept: a January check of last year’s sheet still needs it').not.toContain('alUploads/log-last-year');
    expect(await pruned(), 'and the year before last’s, which that January check reads too (audit, 16 Dec 2026)').not.toContain('alUploads/log-year-before-last');

    // Undo asks first, and a Cancel removes nothing.
    await page.locator('.al-sheet-undo').click();
    await expect(page.locator('.lb-overlay.open .dialog-message')).toHaveText(undoConfirmWords(2));
    await page.locator('.lb-overlay.open .dialog-btn-cancel').click();
    await expect(page.locator('.lb-overlay.open')).toHaveCount(0);
    expect(await page.evaluate(() => /** @type {any} */ (window).__E2E.deletedPaths || []), 'a cancelled Undo removes nothing: the clearing is the only delete').toEqual(['alUploads/log-too-old']);
    await page.locator('.al-sheet-undo').click();
    await page.locator('.lb-overlay.open .dialog-btn-confirm').click();
    await expect(feedback).toContainText(undoneWords({ removed: added, kept: [], gone: [] })[0]);
    const deleted = await page.evaluate(() => /** @type {any} */ (window).__E2E.deletedPaths || []);
    expect(deleted).toEqual(expect.arrayContaining(days.map(d => `overrides/${manualOverrideId(fx.A.name, d)}`)));
    const marks = await page.evaluate(() => /** @type {any} */ (window).__E2E.updateWrites || []);
    expect(marks, 'the log records its undo once').toHaveLength(1);
    expect(marks[0].data).toMatchObject({ undoneBy: 'G. Miller', undone: added });
    await expect(page.locator('.al-sheet-undo'), 'an undone Save is not offered again').toHaveCount(0);
    await expect(page.locator('#alSheetSaveBtn'), 'and its days are offered again').toHaveText(SAVE_WORDS.confirmFirst);
    expect(errors).toEqual([]);
});

// WHICH YEAR PAYS FOR A JANUARY DAY (owner, 22 Dec 2026): the card had no way to say so, so every January day it
// added was charged to the sheet's own year. The real path: the ticks as the sheet leaves them, a choice kept
// across a new check, and the written payloads.
test('operations annual leave sheet: a January day is taken from last year’s allowance where the admin ticks it, and is written so', async ({ page }) => {
    const errors = collectFatalErrors(page);
    const fx = await alSheetFixture({ bJanuary: true });
    const [first, second, slot] = fx.dates.january;
    const last = fx.year - 1;
    await openAlSheet(page, fx.records, { writesLand: true });
    await chooseLeaveFile(page, fx.text);
    await page.locator('#alSheetCheckBtn').click();
    const b = personRow(page, fx.B.name);
    await b.locator('.al-sheet-person-head').click();
    const fold = b.locator('.al-sheet-january');
    await expect(fold, 'open where the sheet points at last year').toHaveAttribute('open', '');
    await expect(fold.locator('summary')).toHaveText(`January leave — 1 of 3 from ${last}’s allowance`);
    const tick = (/** @type {string} */ d) => fold.getByRole('checkbox', { name: dayLabel(d) });
    await expect(tick(slot), 'named only on a closed slot: last year’s, as the sheet has it').toBeChecked();
    await expect(tick(first)).not.toBeChecked();
    expect(await tapIsHeld(page), 'as the sheet has it, nothing is unsaved').toBe(false);
    await tick(first).check();
    await expect(tick(first), 'the tick keeps its focus while the fold is redrawn').toBeFocused();
    await expect(fold.locator('summary')).toHaveText(`January leave — 2 of 3 from ${last}’s allowance`);
    expect(await tapIsHeld(page), 'a choice not yet saved').toBe(true);
    await page.locator('#alSheetCheckBtn').click();
    await b.locator('.al-sheet-person-head').click();
    await expect(tick(first), 'kept by a new check').toBeChecked();
    await b.getByRole('checkbox', { name: confirmWords({ name: fx.B.name, add: 3, swap: 0, fromLast: { days: 2, year: last } }) }).check();
    await page.locator('#alSheetSaveBtn').click();
    await expect(page.locator('#alSheetFeedback')).toContainText(SAVE_WORDS.recorded);
    const writes = await writtenTo(page, 'overrides');
    expect(writes.map(w => [w.path, w.data.memberName, w.data.type, w.data.value]).sort(), 'three days of leave, each B’s own')
        .toEqual([first, second, slot].map(d => [`overrides/${manualOverrideId(fx.B.name, d)}`, fx.B.name, 'annual_leave', 'AL']).sort());
    const byDate = Object.fromEntries(writes.map(w => [w.data.date, w.data.leaveYear]));
    expect(byDate).toEqual({ [first]: last, [second]: undefined, [slot]: last });
    // The day carried forward is the ticked one, so the sheet and the app now agree about B.
    await expect(page.locator('.al-sheet-group').locator('.al-sheet-name', { hasText: fx.B.name })).toHaveCount(1);
    expect(await tapIsHeld(page), 'saved: nothing is held').toBe(false);
    expect(errors).toEqual([]);
});

// A confirmation is given for what the box said, and what last year had LEFT is part of it: the day was still saved
// against last year after somebody else had used that allowance up (24 Dec 2026).
test('operations annual leave sheet: a January day taken from last year asks for the confirmation again once last year has fewer days left, and is this year’s once it has none', async ({ page }) => {
    const errors = collectFatalErrors(page);
    const fx = await alSheetFixture({ bJanuary: true });
    const last = fx.year - 1, [first] = fx.dates.january;
    await openAlSheet(page, fx.records, { writesLand: true, docsByQuery: { overrides: fx.records, alUploads: [] } });
    await chooseLeaveFile(page, fx.text);
    await page.locator('#alSheetCheckBtn').click();
    const b = personRow(page, fx.B.name), again = page.locator('#alSheetCheckBtn');
    await b.locator('.al-sheet-person-head').click();
    await expect(b).toContainText('tick them under “January leave” below');
    await b.locator('.al-sheet-january').getByRole('checkbox', { name: dayLabel(first) }).check();
    const confirm = b.getByRole('checkbox', { name: confirmWords({ name: fx.B.name, add: 3, swap: 0, fromLast: { days: 2, year: last } }) });
    await confirm.check();
    await again.click();
    await b.locator('.al-sheet-person-head').click();
    await expect(confirm, 'nothing has changed, so it stands').toBeChecked();
    const bookElsewhere = (/** @type {string[]} */ dates) => page.evaluate(([name, ds]) => { for (const date of ds) /** @type {any} */ (window).__E2E.docsByQuery.overrides.push({
        id: `elsewhere-${date}`, memberName: name, date, type: 'annual_leave', value: 'AL', note: '', source: 'manual', changedBy: name, createdAt: 1 }); }, /** @type {[string, string[]]} */ ([fx.B.name, dates]));
    /** @type {string[]} */ const free = [];
    while (free.length < 40) free.push(findDay(fx.B, `${last}-06-01`, isTimed, free));
    await bookElsewhere([free[0]]);
    await again.click();
    await b.locator('.al-sheet-person-head').click();
    await expect(b.locator('.al-sheet-january').getByRole('checkbox', { name: dayLabel(first) }), 'the choice itself is kept').toBeChecked();
    await expect(confirm, 'last year has a day fewer: asked again').not.toBeChecked();
    // All of last year gone: neither the day the admin chose nor the one the sheet charges there can be paid from it.
    await bookElsewhere(free.slice(1));
    await again.click();
    await b.locator('.al-sheet-person-head').click();
    for (const d of [first, fx.dates.january[2]]) {
        const box = b.locator('.al-sheet-january').getByRole('checkbox', { name: dayLabel(d) });
        await expect(box).not.toBeChecked();
        await expect(box).toBeDisabled();
    }
    await expect(b.locator('.al-sheet-january')).toContainText('so no more days can come out of it');
    await expect(b, 'nor is the admin told to tick one').not.toContainText('tick them under “January leave”');
    await expect(b.getByRole('checkbox', { name: confirmWords({ name: fx.B.name, add: 3, swap: 0 }), exact: true })).not.toBeChecked();
    expect(await tapIsHeld(page), 'a choice that cannot stand is nothing unsaved').toBe(false);
    expect(errors).toEqual([]);
});

// THE WORKBOOK IS THE HIGHEST AUTHORITY (owner, 29 Nov 2026): leave the app holds that the sheet lacks,
// booked before the clerks saved their copy, is removed by a confirmed person's Save — and its Undo puts
// it back. The unit lanes own every verdict (al-leave-compare.test.mjs); this is the wiring: the row's
// line, the confirmation's count, the delete, the log's `removed`, and the Undo's restore and `restored`.
test('operations annual leave sheet: the Save removes leave the sheet lacks, logs it as removed, and its Undo puts it back', async ({ page }) => {
    const errors = collectFatalErrors(page);
    const fx = await alSheetFixture({ appOnlyRemovable: true });
    await openAlSheet(page, fx.records, { writesLand: true });
    await chooseLeaveFile(page, fx.text);
    await page.locator('#alSheetCheckBtn').click();
    const a = personRow(page, fx.A.name);
    await a.locator('.al-sheet-person-head').click();
    const extra = a.locator('.al-sheet-day--app-only', { hasText: dayLabel(fx.dates.appOnly) });
    await expect(extra).toHaveAttribute('data-removal', 'remove');
    await expect(extra.locator('.al-sheet-removal')).toHaveText(REMOVAL_WORDS.remove);
    await expect(extra.locator('.al-sheet-removal'), 'the line that takes leave away is the one in the warning ink').toHaveClass(/al-sheet-removal--goes/);
    // The rest day left unanswered: the confirmation is the missing day and the removal.
    const confirm = a.getByRole('checkbox', { name: confirmWords({ name: fx.A.name, add: 1, swap: 0, remove: 1 }) });
    await confirm.check();
    const save = page.locator('#alSheetSaveBtn');
    await expect(save).toHaveText(saveButtonWords({ days: 2, people: 1 }));
    await save.click();
    const feedback = page.locator('#alSheetFeedback');
    await expect(feedback).toContainText(receiptWords({ days: 2, people: 1, refused: new Map(), removed: 1 })[0]);
    await expect(feedback).toContainText(SAVE_WORDS.recorded);
    const removedPath = `overrides/${fx.A.name}|${fx.dates.appOnly}`;
    const deletes = () => page.evaluate(() => /** @type {any} */ (window).__E2E.deletedPaths || []);
    expect(await deletes(), 'the app-only record is deleted').toContain(removedPath);
    const logs = await writtenTo(page, 'alUploads');
    expect(logs).toHaveLength(1);
    expect(logs[0].data).toMatchObject({ added: [`${fx.A.name}|${fx.dates.missing}`], removed: [`${fx.A.name}|${fx.dates.appOnly}`] });
    // The fresh check: the day is gone from the app, and the last Save names both halves.
    await expect(a.locator('.al-sheet-day--app-only')).toHaveCount(0);
    await expect(page.locator('.al-sheet-last')).toContainText('by G. Miller, adding 1 day of leave and removing 1 day.');

    await page.locator('.al-sheet-undo').click();
    await expect(page.locator('.lb-overlay.open .dialog-message')).toHaveText(undoConfirmWords(1, 1));
    await page.locator('.lb-overlay.open .dialog-btn-confirm').click();
    await expect(feedback).toContainText(undoneWords({ removed: ['x'], kept: [], gone: [], restored: ['y'] })[1]);
    const back = (await writtenTo(page, 'overrides')).filter(w => w.path === `overrides/${manualOverrideId(fx.A.name, fx.dates.appOnly)}`);
    expect(back, 'the removed day is written back once, at its fixed id').toHaveLength(1);
    expect(back[0].data).toMatchObject({ memberName: fx.A.name, date: fx.dates.appOnly, type: 'annual_leave', value: 'AL', source: 'manual',
        changedBy: 'G. Miller' });
    // It carries the log's own mark, so a second press after an Undo cut short knows it for its own
    // (al-leave-log.js → planUndo's `already`).
    expect(back[0].data.uploadId, 'a restored day carries the log’s mark').toBe(logs[0].path.slice('alUploads/'.length));
    const marks = await page.evaluate(() => /** @type {any} */ (window).__E2E.updateWrites || []);
    expect(marks).toHaveLength(1);
    expect(marks[0].data).toMatchObject({ undoneBy: 'G. Miller', undone: [`${fx.A.name}|${fx.dates.missing}`],
        restored: [`${fx.A.name}|${fx.dates.appOnly}`] });
    // The day is app-only again — and written just now, after the clerks' copy, so a Save now keeps it.
    await expect(a.locator('.al-sheet-day--app-only', { hasText: dayLabel(fx.dates.appOnly) })).toHaveAttribute('data-removal', 'newer');
    expect(errors).toEqual([]);
});

// LEAVE OVER A SWAPPED OR CHANGED DAY IS ASKED ABOUT (owner, 29 Nov 2026): leave the app holds that the sheet
// lacks, recorded over a shift (`replacedType`), asks "remove this leave?" under its row. "Yes, remove it" deletes
// it like any removal; the log names it in `removedReplaced` with what it replaced; the Undo writes it back WITH
// that `replacedType`, so the day costs what it did. The unit lanes own every answer (al-leave-plan.test.mjs);
// this is the wiring.
test('operations annual leave sheet: leave over a swapped day is asked about, removed when answered Yes, and its Undo puts it back with its swap', async ({ page }) => {
    const errors = collectFatalErrors(page);
    const fx = await alSheetFixture({ appOnlyRemovable: true });
    const day = fx.dates.appOnly;   // a working day on A's pattern, leave only the app holds
    const records = fx.records.map(r => (r.memberName === fx.A.name && r.date === day ? { ...r, replacedType: 'shift' } : r));
    await openAlSheet(page, records, { writesLand: true });
    await chooseLeaveFile(page, fx.text);
    await page.locator('#alSheetCheckBtn').click();
    const a = personRow(page, fx.A.name);
    await a.locator('.al-sheet-person-head').click();
    const extra = a.locator('.al-sheet-day--app-only', { hasText: dayLabel(day) });
    await expect(extra).toHaveAttribute('data-removal', 'replaced');
    await expect(extra.locator('.al-sheet-removal')).toHaveText(REMOVAL_WORDS.replaced);
    // Asked, never defaulted: with it and the rest day unanswered, the box offers only the missing day.
    const group = extra.getByRole('radiogroup', { name: replacedQuestionWords(day) });
    await expect(group.getByRole('radio', { checked: true })).toHaveCount(0);
    await expect(a.locator('.al-sheet-save-person .al-sheet-explain').first()).toHaveText(unansweredWords(2, 0, 1));
    // The rest day answered, the one question left is this kind alone, and the line says so in its own words.
    await a.getByRole('radiogroup', { name: questionWords(fx.dates.restDay) }).getByRole('radio', { name: SAVE_WORDS.free }).check();
    await expect(a.locator('.al-sheet-save-person .al-sheet-explain').first()).toHaveText(unansweredWords(1, 0, 1));
    await expect(a.getByRole('checkbox', { name: confirmWords({ name: fx.A.name, add: 1, swap: 0 }) })).toHaveCount(1);
    await group.getByRole('radio', { name: SAVE_WORDS.removeReplaced }).check();
    expect(await tapIsHeld(page), 'an answer that writes, not yet saved: a notification tap asks first').toBe(true);
    await a.getByRole('checkbox', { name: confirmWords({ name: fx.A.name, add: 1, swap: 0, remove: 1, overSwap: 1 }) }).check();
    const save = page.locator('#alSheetSaveBtn');
    await expect(save).toHaveText(saveButtonWords({ days: 2, people: 1 }));
    await save.click();
    const feedback = page.locator('#alSheetFeedback');
    await expect(feedback).toContainText(receiptWords({ days: 2, people: 1, refused: new Map(), removed: 1 })[0]);
    await expect(feedback).toContainText(SAVE_WORDS.recorded);
    const deletes = await page.evaluate(() => /** @type {any} */ (window).__E2E.deletedPaths || []);
    expect(deletes, 'the leave over the swap is deleted').toContain(`overrides/${fx.A.name}|${day}`);
    const logs = await writtenTo(page, 'alUploads');
    expect(logs).toHaveLength(1);
    const key = `${fx.A.name}|${day}`;
    expect(logs[0].data).toMatchObject({ removed: [key], removedReplaced: [`${key}|shift`] });
    await expect(a.locator('.al-sheet-day--app-only')).toHaveCount(0);

    await page.locator('.al-sheet-undo').click();
    await expect(page.locator('.lb-overlay.open .dialog-message')).toHaveText(undoConfirmWords(1, 1));
    await page.locator('.lb-overlay.open .dialog-btn-confirm').click();
    await expect(feedback).toContainText(undoneWords({ removed: ['x'], kept: [], gone: [], restored: ['y'] })[1]);
    const back = (await writtenTo(page, 'overrides')).filter(w => w.path === `overrides/${manualOverrideId(fx.A.name, day)}`);
    expect(back, 'the removed day is written back once, at its fixed id').toHaveLength(1);
    expect(back[0].data).toMatchObject({ memberName: fx.A.name, date: day, type: 'annual_leave', value: 'AL', source: 'manual',
        changedBy: 'G. Miller', replacedType: 'shift' });
    const marks = await page.evaluate(() => /** @type {any} */ (window).__E2E.updateWrites || []);
    expect(marks).toHaveLength(1);
    expect(marks[0].data).toMatchObject({ restored: [key] });
    // App-only again, written just now, after the clerks' copy: a Save now keeps it, and asks nothing.
    await expect(a.locator('.al-sheet-day--app-only', { hasText: dayLabel(day) })).toHaveAttribute('data-removal', 'newer');
    await expect(a.locator('.al-sheet-day--app-only .al-sheet-answer')).toHaveCount(0);
    expect(errors).toEqual([]);
});

// SHEET LEAVE OVER AN ABSENCE IS ASKED, NOT SENT TO ADMIN (owner, 29 Nov 2026): a day the sheet has as
// leave and the app draws as an absence asks "was it leave?" under the day, like a rest day. "Yes" writes
// leave over it at its fixed id with the Save's id; the log names it in `fromAbsence`; the Undo rewrites
// it as the absence, not a delete. The unit lanes own every case (al-leave-plan.test.mjs); this is the
// wiring, from the question to the record the Undo leaves.
test('operations annual leave sheet: leave over an absence is asked about, saved when answered Yes, and its Undo puts the absence back', async ({ page }) => {
    const errors = collectFatalErrors(page);
    const fx = await alSheetFixture();
    const day = fx.dates.missing;   // a working day on A's pattern, which the sheet has as leave
    const fixedId = manualOverrideId(fx.A.name, day);
    const absence = { id: fixedId, memberName: fx.A.name, date: day, type: 'sick', value: 'SICK', note: '', source: 'manual',
        changedBy: 'G. Miller', createdAt: 1_770_000_000_000 };
    await openAlSheet(page, [...fx.records, absence], { writesLand: true });
    await chooseLeaveFile(page, fx.text);
    await page.locator('#alSheetCheckBtn').click();
    const a = personRow(page, fx.A.name);
    await a.locator('.al-sheet-person-head').click();
    const row = a.locator('.al-sheet-day--differs', { hasText: dayLabel(day) });
    await expect(row.locator('.al-sheet-app')).toHaveText('The app shows an absence instead. Was it leave?');
    // Asked, never defaulted: with it and the rest day unanswered, nothing is for the Save yet.
    const group = row.getByRole('radiogroup', { name: absenceQuestionWords(day) });
    await expect(group.getByRole('radio', { checked: true })).toHaveCount(0);
    await expect(a.locator('.al-sheet-save-person .al-sheet-explain').first()).toHaveText(unansweredWords(2, 1));
    await expect(page.locator('#alSheetSaveBtn')).toHaveText(SAVE_WORDS.confirmFirst);
    // The rest day answered, the one question left is an absence's alone, and the line says so in its own words.
    await a.getByRole('radiogroup', { name: questionWords(fx.dates.restDay) }).getByRole('radio', { name: SAVE_WORDS.free }).check();
    await expect(a.locator('.al-sheet-save-person .al-sheet-explain').first()).toHaveText(unansweredWords(1, 1));
    await group.getByRole('radio', { name: SAVE_WORDS.leave }).check();
    expect(await tapIsHeld(page), 'an answer that writes, not yet saved: a notification tap asks first').toBe(true);
    await a.getByRole('checkbox', { name: confirmWords({ name: fx.A.name, add: 1, swap: 0, overAbsence: 1 }) }).check();
    const save = page.locator('#alSheetSaveBtn');
    await expect(save).toHaveText(saveButtonWords({ days: 1, people: 1 }));
    await save.click();
    const feedback = page.locator('#alSheetFeedback');
    await expect(feedback).toContainText(receiptWords({ days: 1, people: 1, refused: new Map() })[0]);
    await expect(feedback).toContainText(SAVE_WORDS.recorded);
    const logs = await writtenTo(page, 'alUploads');
    expect(logs).toHaveLength(1);
    const logId = String(logs[0].path).slice('alUploads/'.length);
    const key = `${fx.A.name}|${day}`;
    expect(logs[0].data).toMatchObject({ added: [key], fromAbsence: [key], removed: [] });
    const leave = (await writtenTo(page, 'overrides')).filter(w => w.path === `overrides/${fixedId}`);
    expect(leave, 'leave written once, over the absence, at the fixed id').toHaveLength(1);
    expect(leave[0].data).toMatchObject({ memberName: fx.A.name, date: day, type: 'annual_leave', value: 'AL', source: 'manual',
        changedBy: 'G. Miller', replacedType: 'sick', uploadId: logId });
    // The fresh check: the day is leave now, and no longer asked about.
    await expect(a.getByRole('radiogroup', { name: absenceQuestionWords(day) })).toHaveCount(0);

    await page.locator('.al-sheet-undo').click();
    await expect(page.locator('.lb-overlay.open .dialog-message')).toHaveText(undoConfirmWords(1, 0, 1));
    await page.locator('.lb-overlay.open .dialog-btn-confirm').click();
    await expect(feedback).toContainText(undoneWords({ removed: [], kept: [], gone: [], reabsent: [key] })[0]);
    const writes = (await writtenTo(page, 'overrides')).filter(w => w.path === `overrides/${fixedId}`);
    expect(writes, 'the Undo rewrites the day — it does not delete it').toHaveLength(2);
    expect(writes[1].data).toMatchObject({ memberName: fx.A.name, date: day, type: 'sick', value: 'SICK', note: '', source: 'manual',
        changedBy: 'G. Miller' });
    expect(writes[1].data.uploadId, 'an absence carries no Save’s mark: the rules take one on leave alone').toBeUndefined();
    expect(writes[1].data.replacedType, 'a plain absence goes back plain').toBeUndefined();
    const deleted = await page.evaluate(() => /** @type {any} */ (window).__E2E.deletedPaths || []);
    expect(deleted, 'nothing deleted at the fixed id').not.toContain(`overrides/${fixedId}`);
    const marks = await page.evaluate(() => /** @type {any} */ (window).__E2E.updateWrites || []);
    expect(marks).toHaveLength(1);
    expect(marks[0].data).toMatchObject({ undoneBy: 'G. Miller', undone: [key] });
    // And the day is an absence again — written just now, after the clerks' copy, so it is not asked about: the
    // sheet could not know of it (al-leave-compare.js → `newerRecord`). The row says why (in the fresh check's fold).
    const again = a.locator('.al-sheet-day--differs', { hasText: dayLabel(day) });
    await expect(again.locator('.al-sheet-answer')).toHaveCount(0);
    await expect(again.locator('.al-sheet-removal')).toHaveText(NEWER_NOT_ASKED);
    await expect(again.locator('.al-sheet-app')).toHaveText('The app shows an absence instead');
    expect(errors).toEqual([]);
});

// SHEET LEAVE OVER A SHIFT IS ASKED TOO (owner, 29 Nov 2026: "the app shows a shift instead should be able to be
// changed to AL"): "was it leave?" under the day. "Yes" writes leave over it at the fixed id, as Admin's leave card
// would (replacedType 'shift', so it costs a day); the log names it in `fromShift` with the shift's value; the Undo
// shows that shift again (a roster upload's still stands under the leave). The unit lanes own every case
// (al-leave-plan.test.mjs); this is the wiring.
test('operations annual leave sheet: leave over a shift is asked about, saved when answered Yes, and its Undo puts the shift back', async ({ page }) => {
    const errors = collectFatalErrors(page);
    await page.clock.setFixedTime(LATE_IN_THE_YEAR);
    const fx = await alSheetFixture({ today: LATE_IN_THE_YEAR });
    const day = fx.dates.missing;   // a working day on A's pattern, which the sheet has as leave
    const fixedId = manualOverrideId(fx.A.name, day);
    const uploaded = { id: `upload-${day}`, memberName: fx.A.name, date: day, type: 'shift', value: '06:20-14:20', note: '',
        source: 'roster_import', createdAt: 1_770_000_000_000 };
    await openAlSheet(page, [...fx.records, uploaded], { writesLand: true });
    await chooseLeaveFile(page, fx.text);
    await page.locator('#alSheetCheckBtn').click();
    const a = personRow(page, fx.A.name);
    await a.locator('.al-sheet-person-head').click();
    const row = a.locator('.al-sheet-day--differs', { hasText: dayLabel(day) });
    await expect(row.locator('.al-sheet-app')).toHaveText('The app shows a shift, 06:20–14:20 instead. Was it leave?');
    const group = row.getByRole('radiogroup', { name: shiftQuestionWords(day) });
    await expect(group.getByRole('radio', { checked: true })).toHaveCount(0);
    await expect(a.locator('.al-sheet-save-person .al-sheet-explain').first()).toHaveText(unansweredWords(2, 0, 0, 1));
    await expect(page.locator('#alSheetSaveBtn')).toHaveText(SAVE_WORDS.confirmFirst);
    // The rest day answered, the one question left is a shift's alone, and the line says so in its own words.
    await a.getByRole('radiogroup', { name: questionWords(fx.dates.restDay) }).getByRole('radio', { name: SAVE_WORDS.free }).check();
    await expect(a.locator('.al-sheet-save-person .al-sheet-explain').first()).toHaveText(unansweredWords(1, 0, 0, 1));
    await group.getByRole('radio', { name: SAVE_WORDS.leave }).check();
    expect(await tapIsHeld(page), 'an answer that writes, not yet saved: a notification tap asks first').toBe(true);
    await a.getByRole('checkbox', { name: confirmWords({ name: fx.A.name, add: 1, swap: 0, overShift: 1 }) }).check();
    const save = page.locator('#alSheetSaveBtn');
    await expect(save).toHaveText(saveButtonWords({ days: 1, people: 1 }));
    await save.click();
    const feedback = page.locator('#alSheetFeedback');
    await expect(feedback).toContainText(receiptWords({ days: 1, people: 1, refused: new Map() })[0]);
    await expect(feedback).toContainText(SAVE_WORDS.recorded);
    const logs = await writtenTo(page, 'alUploads');
    expect(logs).toHaveLength(1);
    const logId = String(logs[0].path).slice('alUploads/'.length);
    const key = `${fx.A.name}|${day}`;
    expect(logs[0].data).toMatchObject({ added: [key], fromShift: [`${key}|06:20-14:20`], fromAbsence: [], removed: [] });
    const leave = (await writtenTo(page, 'overrides')).filter(w => w.path === `overrides/${fixedId}`);
    expect(leave, 'leave written once, over the shift, at the fixed id').toHaveLength(1);
    expect(leave[0].data).toMatchObject({ memberName: fx.A.name, date: day, type: 'annual_leave', value: 'AL', source: 'manual',
        changedBy: 'G. Miller', replacedType: 'shift', uploadId: logId });
    expect(await page.evaluate(() => /** @type {any} */ (window).__E2E.deletedPaths || []), 'the upload’s shift stands under it')
        .not.toContain(`overrides/${uploaded.id}`);
    await expect(a.getByRole('radiogroup', { name: shiftQuestionWords(day) })).toHaveCount(0);

    await page.locator('.al-sheet-undo').click();
    await expect(page.locator('.lb-overlay.open .dialog-message')).toHaveText(undoConfirmWords(1, 0, 0, 1));
    await page.locator('.lb-overlay.open .dialog-btn-confirm').click();
    await expect(feedback).toContainText(undoneWords({ removed: [], kept: [], gone: [], reshifted: [key] })[0]);
    const writes = (await writtenTo(page, 'overrides')).filter(w => w.path === `overrides/${fixedId}`);
    expect(writes, 'the Undo takes the leave away — the upload’s own shift is the day again, with no hand-made copy over it').toHaveLength(1);
    expect(await page.evaluate(() => /** @type {any} */ (window).__E2E.deletedPaths || [])).toEqual([`overrides/${fixedId}`]);
    const marks = await page.evaluate(() => /** @type {any} */ (window).__E2E.updateWrites || []);
    expect(marks).toHaveLength(1);
    expect(marks[0].data).toMatchObject({ undoneBy: 'G. Miller', undone: [key] });
    // And the day is the upload's shift again, exactly as before the Save — so it is asked about again.
    await expect(a.locator('.al-sheet-day--differs', { hasText: dayLabel(day) }).locator('.al-sheet-app'))
        .toHaveText('The app shows a shift, 06:20–14:20 instead. Was it leave?');
    expect(errors).toEqual([]);
});

test('operations annual leave sheet: a shift answered "No, keep the shift" is named on the receipt, written nowhere, and leaves nothing unsaved', async ({ page }) => {
    const errors = collectFatalErrors(page);
    const fx = await alSheetFixture();
    const day = fx.dates.missing;
    const fixedId = manualOverrideId(fx.A.name, day);
    await openAlSheet(page, [...fx.records, { id: fixedId, memberName: fx.A.name, date: day, type: 'shift', value: '06:20-14:20', note: '',
        source: 'manual', changedBy: 'G. Miller', createdAt: 1_770_000_000_000 }], { writesLand: true });
    await chooseLeaveFile(page, fx.text);
    await page.locator('#alSheetCheckBtn').click();
    const a = personRow(page, fx.A.name);
    await a.locator('.al-sheet-person-head').click();
    await a.getByRole('radiogroup', { name: shiftQuestionWords(day) }).getByRole('radio', { name: SAVE_WORDS.keepShift }).check();
    expect(await tapIsHeld(page), '"No" writes nothing, so nothing is unsaved').toBe(false);
    // The rest day answered "swapped" gives the Save a day to write, so the receipt has someone to name.
    await a.getByRole('radiogroup', { name: questionWords(fx.dates.restDay) }).getByRole('radio', { name: SAVE_WORDS.swapped }).check();
    await a.getByRole('checkbox', { name: confirmWords({ name: fx.A.name, add: 1, swap: 0 }) }).check();
    await page.locator('#alSheetSaveBtn').click();
    await expect(page.locator('#alSheetFeedback')).toContainText(keptShiftWords(fx.A.name, [day]));
    const writes = await writtenTo(page, 'overrides');
    expect(writes.map(w => w.path), 'only the rest day is written; the shift is left as it is').toEqual([`overrides/${manualOverrideId(fx.A.name, fx.dates.restDay)}`]);
    expect((await writtenTo(page, 'alUploads'))[0].data.fromShift, 'nothing written over a shift').toEqual([]);
    expect(errors).toEqual([]);
});

test('operations annual leave sheet: an absence answered "No, keep the absence" is named on the receipt, written nowhere, and leaves nothing unsaved', async ({ page }) => {
    const errors = collectFatalErrors(page);
    const fx = await alSheetFixture();
    const day = fx.dates.missing;
    const fixedId = manualOverrideId(fx.A.name, day);
    await openAlSheet(page, [...fx.records, { id: fixedId, memberName: fx.A.name, date: day, type: 'sick', value: 'SICK', note: '',
        source: 'manual', changedBy: 'G. Miller', createdAt: 1_770_000_000_000 }], { writesLand: true });
    await chooseLeaveFile(page, fx.text);
    await page.locator('#alSheetCheckBtn').click();
    const a = personRow(page, fx.A.name);
    await a.locator('.al-sheet-person-head').click();
    await a.getByRole('radiogroup', { name: absenceQuestionWords(day) }).getByRole('radio', { name: SAVE_WORDS.absence }).check();
    expect(await tapIsHeld(page), '"No" writes nothing, so nothing is unsaved').toBe(false);
    // The rest day answered "swapped" gives the Save a day to write, so the receipt has someone to name.
    await a.getByRole('radiogroup', { name: questionWords(fx.dates.restDay) }).getByRole('radio', { name: SAVE_WORDS.swapped }).check();
    await a.getByRole('checkbox', { name: confirmWords({ name: fx.A.name, add: 1, swap: 0 }) }).check();
    await page.locator('#alSheetSaveBtn').click();
    await expect(page.locator('#alSheetFeedback')).toContainText(keptAbsenceWords(fx.A.name, [day]));
    const writes = await writtenTo(page, 'overrides');
    expect(writes.map(w => w.path), 'only the rest day is written; the absence is left as it is').toEqual([`overrides/${manualOverrideId(fx.A.name, fx.dates.restDay)}`]);
    expect((await writtenTo(page, 'alUploads'))[0].data.fromAbsence, 'nothing written over an absence').toEqual([]);
    expect(errors).toEqual([]);
});

// ONLY "NO" ANSWERS (30 Nov 2026): a person whose only questions are all answered No has nothing to confirm, so no
// box — and nothing named those days. The panel names them, and the Save button says there is nothing to save. A's
// missing day is the absence here, so A has nothing else to write; no second question writes anything.
test('operations annual leave sheet: a person whose every question is answered No is told what stays, and the Save button says there is nothing to save', async ({ page }) => {
    const errors = collectFatalErrors(page);
    const fx = await alSheetFixture();
    const day = fx.dates.missing;
    await openAlSheet(page, [...fx.records, { id: manualOverrideId(fx.A.name, day), memberName: fx.A.name, date: day, type: 'sick', value: 'SICK',
        note: '', source: 'manual', changedBy: 'E. Manager', createdAt: 1_770_000_000_000 }], { writesLand: true });
    await chooseLeaveFile(page, fx.text);
    await page.locator('#alSheetCheckBtn').click();
    const a = personRow(page, fx.A.name);
    await a.locator('.al-sheet-person-head').click();
    await a.getByRole('radiogroup', { name: absenceQuestionWords(day) }).getByRole('radio', { name: SAVE_WORDS.absence }).check();
    await a.getByRole('radiogroup', { name: questionWords(fx.dates.restDay) }).getByRole('radio', { name: SAVE_WORDS.free }).check();
    const panel = a.locator('.al-sheet-save-person');
    await expect(panel.locator('.al-sheet-answered-no')).toHaveText(answeredNoWords({ leftFree: [fx.dates.restDay], keptAbsence: [day] }));
    await expect(panel.getByRole('checkbox'), 'nothing to confirm').toHaveCount(0);
    await expect(panel.locator('.al-sheet-explain:visible'), 'nothing still to answer').toHaveCount(0);
    const save = page.locator('#alSheetSaveBtn');
    await expect(save).toHaveText(SAVE_WORDS.nothingToSave);
    await expect(save).toBeDisabled();
    expect(await tapIsHeld(page), '"No" writes nothing, so nothing is unsaved').toBe(false);
    expect(await writtenTo(page, 'overrides'), 'nothing written').toEqual([]);
    expect(errors).toEqual([]);
});

// "REST DAY — NOTHING RECORDED" OVER LEAVE ALREADY THERE (an audit, 16 Dec 2026 — B4). The answer leaves the leave as it
// is, costing nothing, and the Calendar shows leave on that day; the receipt said so (leftFreeWords), but the panel
// before the Save said the day "stays a rest day". It now names the leave that stays (al-leave-words.js → answeredNoWords,
// `leftFreeHeld`). A's missing day is an absence answered No, so nothing is left to confirm and the panel names both.
test('operations annual leave sheet: "Rest day — nothing recorded" over leave already recorded says the leave stays, never that the day stays a rest day', async ({ page }) => {
    const fx = await alSheetFixture();
    const day = fx.dates.missing, rest = fx.dates.restDay;
    const stored = (/** @type {string} */ date, /** @type {string} */ type, /** @type {string} */ value) => ({ id: manualOverrideId(fx.A.name, date),
        memberName: fx.A.name, date, type, value, note: '', source: 'manual', changedBy: 'E. Manager', createdAt: 1_770_000_000_000 });
    await openAlSheet(page, [...fx.records, stored(day, 'sick', 'SICK'), stored(rest, 'annual_leave', 'AL')], { writesLand: true });
    await chooseLeaveFile(page, fx.text);
    await page.locator('#alSheetCheckBtn').click();
    const a = personRow(page, fx.A.name);
    await a.locator('.al-sheet-person-head').click();
    await a.getByRole('radiogroup', { name: absenceQuestionWords(day) }).getByRole('radio', { name: SAVE_WORDS.absence }).check();
    await a.getByRole('radiogroup', { name: questionWords(rest) }).getByRole('radio', { name: SAVE_WORDS.free }).check();
    const said = a.locator('.al-sheet-save-person .al-sheet-answered-no');
    await expect(said).toHaveText(answeredNoWords({ leftFree: [rest], leftFreeHeld: [rest], keptAbsence: [day] }));
    await expect(said).not.toContainText('stays a rest day');
});

// ANSWERS CARRY ONLY TO THE SAME QUESTION (30 Nov 2026): "Yes, leave" given to an absence is not kept by the next check
// when the day holds a shift by then — both questions take "Yes, leave", so a match by date alone carried it to a
// question the admin never saw, and the Save would have written leave over the shift.
test('operations annual leave sheet: "Yes, leave" said of an absence does not carry to a shift recorded on the day before the next check', async ({ page }) => {
    const errors = collectFatalErrors(page);
    const fx = await alSheetFixture();
    const day = fx.dates.missing;
    const fixedId = manualOverrideId(fx.A.name, day);
    await openAlSheet(page, [...fx.records, { id: fixedId, memberName: fx.A.name, date: day, type: 'sick', value: 'SICK',
        note: '', source: 'manual', changedBy: 'E. Manager', createdAt: 1_770_000_000_000 }], { writesLand: true });
    await chooseLeaveFile(page, fx.text);
    await page.locator('#alSheetCheckBtn').click();
    const a = personRow(page, fx.A.name);
    await a.locator('.al-sheet-person-head').click();
    await a.getByRole('radiogroup', { name: absenceQuestionWords(day) }).getByRole('radio', { name: SAVE_WORDS.leave }).check();
    expect(await tapIsHeld(page), 'premise: an answer that writes is unsaved').toBe(true);
    // A colleague changes the day to a shift (recorded long enough ago that it is asked about), and the admin checks again.
    await page.evaluate(([id]) => {
        const rows = /** @type {any} */ (window).__E2E.docsByQuery.overrides;
        const at = rows.findIndex((/** @type {any} */ r) => r.id === id);
        rows[at] = { ...rows[at], type: 'shift', value: '06:20-14:20' };
    }, [fixedId]);
    await page.locator('#alSheetCheckBtn').click();
    await expect(page.locator('#alSheetFeedback')).toHaveText(checkedWords(2));
    const b = personRow(page, fx.A.name);
    if (!(await b.locator('.al-sheet-person-body').isVisible())) await b.locator('.al-sheet-person-head').click();
    const group = b.getByRole('radiogroup', { name: shiftQuestionWords(day) });
    await expect(group.getByRole('radio', { checked: true }), 'asked afresh, never answered for the admin').toHaveCount(0);
    await expect(b.locator('.al-sheet-save-person').getByRole('checkbox'), 'nothing to write over the shift').toHaveCount(0);
    expect(await tapIsHeld(page), 'the answer that no longer applies holds nothing back').toBe(false);
    expect(errors).toEqual([]);
});

// A STALE PAGE'S UNDO (30 Nov 2026): the Undo reads its log again before it sends anything; undone since — by another
// tab, or another admin — it writes nothing and says so, rather than putting back what that Undo already put back.
test('operations annual leave sheet: an Undo pressed on a page out of date writes nothing once the Save has been undone elsewhere', async ({ page }) => {
    const errors = collectFatalErrors(page);
    const fx = await alSheetFixture();
    await openAlSheet(page, fx.records, { writesLand: true });
    await confirmA(page, fx);
    await page.locator('#alSheetSaveBtn').click();
    const feedback = page.locator('#alSheetFeedback');
    await expect(feedback).toContainText(SAVE_WORDS.recorded);
    // Another tab undoes it: the log on the server is marked, and this page still offers its Undo.
    await page.evaluate(() => {
        const rows = /** @type {any} */ (window).__E2E.docsByQuery.alUploads;
        rows[0] = { ...rows[0], undoneAt: Date.now(), undoneBy: 'E. Manager', undone: rows[0].added };
    });
    const writesBefore = (await writtenTo(page, 'overrides')).length;
    const deletesBefore = (await page.evaluate(() => /** @type {any} */ (window).__E2E.deletedPaths || [])).length;
    await page.locator('.al-sheet-undo').click();
    await page.locator('.lb-overlay.open .dialog-btn-confirm').click();
    await expect(feedback).toContainText(SAVE_WORDS.undoAlreadyDone);
    expect((await writtenTo(page, 'overrides')).length, 'nothing written').toBe(writesBefore);
    expect((await page.evaluate(() => /** @type {any} */ (window).__E2E.deletedPaths || [])).length, 'nothing deleted').toBe(deletesBefore);
    expect(await page.evaluate(() => /** @type {any} */ (window).__E2E.updateWrites || []), 'and the log is not marked again').toEqual([]);
    expect(errors).toEqual([]);
});

test('operations annual leave sheet: leave over a swapped day answered "No, keep it" is named on the receipt, removed nowhere, and leaves nothing unsaved', async ({ page }) => {
    const errors = collectFatalErrors(page);
    const fx = await alSheetFixture({ appOnlyRemovable: true });
    const day = fx.dates.appOnly;
    await openAlSheet(page, fx.records.map(r => (r.memberName === fx.A.name && r.date === day ? { ...r, replacedType: 'shift' } : r)), { writesLand: true });
    await chooseLeaveFile(page, fx.text);
    await page.locator('#alSheetCheckBtn').click();
    const a = personRow(page, fx.A.name);
    await a.locator('.al-sheet-person-head').click();
    await a.getByRole('radiogroup', { name: replacedQuestionWords(day) }).getByRole('radio', { name: SAVE_WORDS.keepReplaced }).check();
    expect(await tapIsHeld(page), '"No" removes nothing, so nothing is unsaved').toBe(false);
    await a.getByRole('checkbox', { name: confirmWords({ name: fx.A.name, add: 1, swap: 0 }) }).check();
    await page.locator('#alSheetSaveBtn').click();
    await expect(page.locator('#alSheetFeedback')).toContainText(keptReplacedWords(fx.A.name, [day]));
    expect(await page.evaluate(() => /** @type {any} */ (window).__E2E.deletedPaths || []), 'the leave is left as it is').toEqual([]);
    expect((await writtenTo(page, 'alUploads'))[0].data).toMatchObject({ removed: [], removedReplaced: [] });
    expect(errors).toEqual([]);
});

// A SAVE WHERE ONLY SWAPS LANDED IS LOGGED WITH NOTHING ADDED, and as the newest log it hid the Undo of
// the Save before it (review of v26.22). The Undo on offer is the latest Save that ADDED leave
// (al-leave-log.js → judgeUploads' `undoable`), and its line does not call it the last Save.
test('operations annual leave sheet: a later Save that added no leave does not take the earlier Save’s Undo away (review of v26.22)', async ({ page }) => {
    const errors = collectFatalErrors(page);
    const fx = await alSheetFixture();
    const key = `${fx.A.name}|${fx.dates.match}`;
    const log = (/** @type {string} */ id, /** @type {number} */ hoursAgo, /** @type {string[]} */ added) => ({ id, year: fx.year,
        fileDigest: fx.file.digest, workbookSha256: fx.file.source.sha256, clerksLastSaved: fx.file.source.clerksLastSaved,
        lastSavedByClerk: true, savedAt: { seconds: Math.floor(Date.now() / 1000) - hoursAgo * 3600 }, savedBy: 'A. Clerkson',
        appVersion: 'e2e', inLine: [key], added, writesMarked: true });
    await openAlSheet(page, fx.records, { docsByQuery: { overrides: fx.records,
        alUploads: [log('log-added', 2, [key]), log('log-swaps-only', 1, [])] } });
    await chooseLeaveFile(page, fx.text);
    await page.locator('#alSheetCheckBtn').click();
    await expect(page.locator('#alSheetFeedback')).toHaveText(checkedWords(2));
    const last = page.locator('.al-sheet-last');
    await expect(last).toContainText('The last Save here that changed leave was');
    await expect(last).toContainText('adding 1 day of leave. Later Saves changed none.');
    await expect(last.locator('.al-sheet-undo'), 'the earlier Save can still be undone').toHaveCount(1);
    await last.locator('.al-sheet-undo').click();
    await expect(page.locator('.lb-overlay.open .dialog-message')).toHaveText(undoConfirmWords(1));
    await page.locator('.lb-overlay.open .dialog-btn-cancel').click();
    expect(errors).toEqual([]);
});

// A SAVE FROM BEFORE THE APP MARKED ITS DAYS IS NAMED, WITH NO UNDO (review, 18 Nov 2026). Its records
// carry no id, so its Undo could not tell its own days from a change made since; judged by date, it took
// back the same admin's change (al-leave-log.js header). The card says why, rather than show nothing.
test('operations annual leave sheet: a Save from before the app marked its days is named, with no Undo, and says why (review, 18 Nov 2026)', async ({ page }) => {
    const errors = collectFatalErrors(page);
    const fx = await alSheetFixture();
    const key = `${fx.A.name}|${fx.dates.match}`;
    await openAlSheet(page, fx.records, { docsByQuery: { overrides: fx.records, alUploads: [{ id: 'log-before-the-mark', year: fx.year,
        fileDigest: fx.file.digest, workbookSha256: fx.file.source.sha256, clerksLastSaved: fx.file.source.clerksLastSaved,
        lastSavedByClerk: true, savedAt: { seconds: Math.floor(Date.now() / 1000) - 7200 }, savedBy: 'A. Clerkson',
        appVersion: '26.13', inLine: [key], added: [key] }] } });
    await chooseLeaveFile(page, fx.text);
    await page.locator('#alSheetCheckBtn').click();
    await expect(page.locator('#alSheetFeedback')).toHaveText(checkedWords(2));
    const last = page.locator('.al-sheet-last');
    await expect(last).toContainText('adding 1 day of leave');
    await expect(last, 'the line says why there is no Undo').toContainText(SAVE_WORDS.undoUnmarked);
    await expect(last.locator('.al-sheet-undo'), 'no Undo for a Save whose days cannot be told from a change made since').toHaveCount(0);
    expect(errors).toEqual([]);
});

test('operations annual leave sheet: the Undo keeps a day the same admin changed after the Save, though it is stamped before the log (external review, 15 Nov 2026)', async ({ page }) => {
    const errors = collectFatalErrors(page);
    const fx = await alSheetFixture();
    await openAlSheet(page, fx.records, { writesLand: true, docsByQuery: { overrides: fx.records, alUploads: [] } });
    await confirmA(page, fx);
    await page.locator('#alSheetSaveBtn').click();
    const feedback = page.locator('#alSheetFeedback');
    await expect(feedback).toContainText(SAVE_WORDS.recorded);
    // The same admin re-saves one of the Save's days in Admin, in another tab: the record Admin's leave
    // card writes — the same leave, the same name, no mark — stamped, as in the gap the review found,
    // before the log was written. Judged by its date, it was the Save's own and went with the Undo.
    const changed = manualOverrideId(fx.A.name, fx.dates.missing);
    await page.evaluate((id) => {
        const byQ = /** @type {any} */ (window).__E2E.docsByQuery;
        const row = byQ.overrides.find((/** @type {any} */ r) => r.id === id);
        delete row.uploadId;
        row.createdAt = byQ.alUploads[0].savedAt - 1;
    }, changed);
    await page.locator('.al-sheet-undo').click();
    await page.locator('.lb-overlay.open .dialog-btn-confirm').click();
    const words = undoneWords({ removed: [`${fx.A.name}|${fx.dates.restDay}`], kept: [`${fx.A.name}|${fx.dates.missing}`], gone: [] });
    await expect(feedback).toContainText(words[0]);
    await expect(feedback, 'and the receipt names the day it kept').toContainText(words[1]);
    const deleted = await page.evaluate(() => /** @type {any} */ (window).__E2E.deletedPaths || []);
    expect(deleted, 'the admin’s change is not taken back').not.toContain(`overrides/${changed}`);
    expect(deleted).toContain(`overrides/${manualOverrideId(fx.A.name, fx.dates.restDay)}`);
    expect(errors).toEqual([]);
});

test('operations annual leave sheet: a day a colleague saves after the check is refused by name, nothing of that person is written, and the answers are kept', async ({ page }) => {
    const fx = await alSheetFixture();
    await openAlSheet(page, fx.records, { writesLand: true });
    await confirmA(page, fx);
    // A manager saves a shift on the missing day, at its fixed id, after the check read it.
    await page.evaluate(([id, rec]) => { /** @type {any} */ (window).__E2E.docsByQuery.overrides.push({ id, ...rec }); },
        [manualOverrideId(fx.A.name, fx.dates.missing), { memberName: fx.A.name, date: fx.dates.missing, type: 'shift',
            value: '06:00-14:00', note: '', source: 'manual', changedBy: 'E. Manager', createdAt: 1_770_000_000_500 }]);
    await page.locator('#alSheetSaveBtn').click();
    const feedback = page.locator('#alSheetFeedback');
    await expect(feedback).toContainText(receiptWords({ days: 0, people: 0, refused: new Map([[fx.A.name, [fx.dates.missing]]]) })[0]);
    await expect(feedback, 'a refusal is not drawn as a success').toHaveClass(/huddle-feedback--err/);
    expect(await writtenTo(page, 'overrides'), 'nothing of the refused part').toEqual([]);
    expect(await writtenTo(page, 'alUploads'), 'nothing landed, so nothing is recorded').toEqual([]);
    // The fresh check shows the colleague's shift; the rest day's answer is kept, the confirmation is not.
    const a = personRow(page, fx.A.name);
    await a.locator('.al-sheet-person-head').click();
    await expect(a.locator('.al-sheet-day--differs', { hasText: dayLabel(fx.dates.missing) })).toBeVisible();
    await expect(a.getByRole('radiogroup', { name: questionWords(fx.dates.restDay) }).getByRole('radio', { name: SAVE_WORDS.swapped })).toBeChecked();
    await expect(a.getByRole('checkbox', { name: confirmWords({ name: fx.A.name, add: 1, swap: 0 }) })).not.toBeChecked();
});

test('operations annual leave sheet: offline, the Save writes nothing, says so, and keeps every answer and tick', async ({ page, context }) => {
    // Offline, a read is answered from this device's cache, which the card refuses — so the fresh check
    // after a Save that sent nothing could only take the review off the screen, and every answer with it
    // (review, 14 Nov 2026). Nothing was sent, so nothing has changed: the review stays as it is.
    const fx = await alSheetFixture();
    await openAlSheet(page, fx.records, { writesLand: true });
    const a = await confirmA(page, fx);
    await context.setOffline(true);
    await page.evaluate(() => { /** @type {any} */ (window).__E2E.docsFromCache = true; });
    await page.locator('#alSheetSaveBtn').click();
    const feedback = page.locator('#alSheetFeedback');
    await expect(feedback).toContainText(SAVE_WORDS.offlineNow);
    // The button is at the foot of the list and the line above it: on a phone the press looked as if nothing had happened.
    await expect(feedback, 'said off the screen').toBeInViewport();
    await expect(feedback).toBeFocused();
    expect(await writtenTo(page, 'overrides')).toEqual([]);
    expect(await writtenTo(page, 'alUploads')).toEqual([]);
    await expect(page.locator('#alSheetResult'), 'the review stays on screen').toBeVisible();
    await expect(a.getByRole('radiogroup', { name: questionWords(fx.dates.restDay) }).getByRole('radio', { name: SAVE_WORDS.swapped }),
        'the answer stays').toBeChecked();
    await expect(a.getByRole('checkbox', { name: confirmWords({ name: fx.A.name, add: 2, swap: 0 }) }), 'and the tick').toBeChecked();
    await context.setOffline(false);
    await page.evaluate(() => { /** @type {any} */ (window).__E2E.docsFromCache = false; });
    await page.locator('#alSheetSaveBtn').click();
    await expect(feedback, 'back online, the same Save goes through').toContainText(receiptWords({ days: 2, people: 1, refused: new Map() })[0]);
});

test('operations annual leave sheet: while a Save or an Undo is on its way the card is locked, and an update and a notification tap both wait', async ({ page }) => {
    // The old controls were planned from a check the Save is about to make wrong, so the whole card is
    // locked until the fresh check has drawn (operations-al-save.js → runSave). The Undo is the case that
    // proves the TAP waits for the work itself: after a Save nothing is unsaved on screen, and held at a
    // read nothing is being written, so only the Undo running can hold it.
    const fx = await alSheetFixture();
    await openAlSheet(page, fx.records, { writesLand: true });
    await confirmA(page, fx);
    const result = page.locator('#alSheetResult');
    const feedback = page.locator('#alSheetFeedback');
    const release = () => page.evaluate(() => { const e = /** @type {any} */ (window).__E2E; e.txHold = false; e._txGate = null; e.releaseTx?.(); });
    const saveWorking = () => page.evaluate(async () => (await import('/operations-al-save.js')).alSaveWorking());
    /** @param {string} why */
    const lockedNow = async (why) => {
        for (const id of ['#alSheetCheckBtn', '#alSheetClearBtn', '#alSheetFileInput', '#alSheetPaste']) await expect(page.locator(id), why).toBeDisabled();
        expect(await result.evaluate(n => /** @type {HTMLElement} */ (n).inert), `${why}: the result cannot be used`).toBe(true);
        expect(await alSheetCardBusy(page), `${why}: an update waits`).toBe(true);
        expect(await tapIsHeld(page), `${why}: a notification tap waits`).toBe(true);
        expect(await saveWorking(), `${why}: the Save's own flag`).toBe(true);
        // @ts-expect-error -- the module as the page serves it; the checker cannot resolve a served address
        expect(await page.evaluate(async () => (await import('/operations-al-sheet.js')).alSheetUnsaved()), `${why}: itself on its way, never "unsaved" beside it`).toBe('saving');
    };
    await page.evaluate(() => { /** @type {any} */ (window).__E2E.txHold = true; });
    await page.locator('#alSheetSaveBtn').click();
    await expect(feedback).toHaveText(savingWords(0, 2));
    await lockedNow('a Save on its way');
    await release();
    await expect(feedback).toContainText(SAVE_WORDS.recorded);
    expect(await result.evaluate(n => /** @type {HTMLElement} */ (n).inert), 'unlocked once the fresh check has drawn').toBe(false);
    await expect(page.locator('#alSheetClearBtn')).toBeEnabled();
    expect(await tapIsHeld(page), 'saved, and nothing unsaved on screen: a tap goes straight through').toBe(false);
    expect(await saveWorking(), 'the Save has finished').toBe(false);

    // The Undo is held at its first READ, before anything is sent: no write is in flight to hold the tap
    // (operations-app.js → _opsBusy), so only the Undo running can.
    await page.evaluate(() => { /** @type {any} */ (window).__E2E.docsHeld = true; });
    await page.locator('.al-sheet-undo').click();
    await page.locator('.lb-overlay.open .dialog-btn-confirm').click();
    await expect(feedback).toHaveText(SAVE_WORDS.undoing);
    await lockedNow('an Undo on its way');
    await page.evaluate(() => { /** @type {any} */ (window).__E2E.docsHeld = false; });
    await expect(feedback).toContainText(undoneWords({ removed: [fx.dates.missing, fx.dates.restDay].map(d => `${fx.A.name}|${d}`).sort(), kept: [], gone: [] })[0]);
    expect(await tapIsHeld(page), 'undone: a tap goes straight through').toBe(false);
    expect(await saveWorking(), 'the Undo has finished').toBe(false);
});

test('operations annual leave sheet: a Save the app could not read back is recorded by the next check of the same file', async ({ page }) => {
    const fx = await alSheetFixture();
    await openAlSheet(page, fx.records, { writesLand: true });
    await confirmA(page, fx, 'free');
    await page.evaluate(() => { /** @type {any} */ (window).__E2E.docsFromCache = true; });
    await page.locator('#alSheetSaveBtn').click();
    const feedback = page.locator('#alSheetFeedback');
    await expect(feedback).toContainText(SAVE_WORDS.unreadAfter);
    await expect(feedback, 'and the fresh check could not read either').toContainText(CARD_WORDS.offline);
    expect(await writtenTo(page, 'overrides'), 'only the missing day: the rest day answered "free" writes nothing').toHaveLength(1);
    expect(await writtenTo(page, 'alUploads')).toEqual([]);
    await page.evaluate(() => { /** @type {any} */ (window).__E2E.docsFromCache = false; });
    // Another copy of the sheet checked meanwhile is not where that Save's record belongs: its log would
    // carry the wrong copy's save time, and order every later upload by it.
    const other = await alSheetFixture({ savedDaysAgo: 1 });
    await chooseLeaveFile(page, other.text);
    await page.locator('#alSheetCheckBtn').click();
    await expect(feedback).toHaveText(checkedWords(2));
    expect(await writtenTo(page, 'alUploads'), 'not recorded against another copy').toEqual([]);
    await chooseLeaveFile(page, fx.text);
    await page.locator('#alSheetCheckBtn').click();
    await expect(feedback).toContainText(SAVE_WORDS.nowRecorded);
    const logs = await writtenTo(page, 'alUploads');
    expect(logs).toHaveLength(1);
    expect(logs[0].data.added).toEqual([`${fx.A.name}|${fx.dates.missing}`]);
    expect(logs[0].data.fileDigest, 'recorded against the copy it saved').toBe(fx.file.digest);
});

// …AND ITS REMOVALS WITH IT, the days it sent (30 Nov 2026): a removal is logged only on a day the Save sent or
// tried (al-leave-log.js → `landedWrites`), and a Save recorded later carries those days to its log.
test('operations annual leave sheet: a Save that removed leave and could not be read back is recorded by the next check with its removal', async ({ page }) => {
    const fx = await alSheetFixture({ appOnlyRemovable: true });
    await openAlSheet(page, fx.records, { writesLand: true });
    await chooseLeaveFile(page, fx.text);
    await page.locator('#alSheetCheckBtn').click();
    const a = personRow(page, fx.A.name);
    await a.locator('.al-sheet-person-head').click();
    await a.getByRole('radiogroup', { name: questionWords(fx.dates.restDay) }).getByRole('radio', { name: SAVE_WORDS.free }).check();
    await a.getByRole('checkbox', { name: confirmWords({ name: fx.A.name, add: 1, swap: 0, remove: 1 }) }).check();
    await page.evaluate(() => { /** @type {any} */ (window).__E2E.docsFromCache = true; });
    await page.locator('#alSheetSaveBtn').click();
    const feedback = page.locator('#alSheetFeedback');
    await expect(feedback).toContainText(SAVE_WORDS.unreadAfter);
    await page.evaluate(() => { /** @type {any} */ (window).__E2E.docsFromCache = false; });
    await page.locator('#alSheetCheckBtn').click();
    await expect(feedback).toContainText(SAVE_WORDS.nowRecorded);
    const logs = await writtenTo(page, 'alUploads');
    expect(logs).toHaveLength(1);
    expect(logs[0].data).toMatchObject({ added: [`${fx.A.name}|${fx.dates.missing}`], removed: [`${fx.A.name}|${fx.dates.appOnly}`] });
});

test('operations annual leave sheet: a Save whose answer is lost and which cannot be read back says neither "saved" nor "nothing"', async ({ page }) => {
    // It may have landed whole, or not at all; only the next read can say. The next check of the same
    // file reads it, and records what landed.
    const fx = await alSheetFixture();
    await openAlSheet(page, fx.records, { writesLand: true });
    await confirmA(page, fx);
    await page.evaluate(() => { const e = /** @type {any} */ (window).__E2E; e.txLoseAnswer = true; e.docsFromCache = true; });
    await page.locator('#alSheetSaveBtn').click();
    const feedback = page.locator('#alSheetFeedback');
    await expect(feedback).toContainText(SAVE_WORDS.lost);
    await expect(feedback).toContainText(SAVE_WORDS.unreadAfter);
    await expect(feedback, 'it may have landed: "nothing" would be a guess').not.toContainText('Nothing was saved');
    await expect(feedback).not.toContainText('Saved ');
    await page.evaluate(() => { /** @type {any} */ (window).__E2E.docsFromCache = false; });
    await page.locator('#alSheetCheckBtn').click();
    await expect(feedback).toContainText(SAVE_WORDS.nowRecorded);
    expect((await writtenTo(page, 'alUploads'))[0].data.added).toEqual([fx.dates.missing, fx.dates.restDay].map(d => `${fx.A.name}|${d}`).sort());
});

// 'internal' names no connection, and proves no more than one lost that nothing landed (25 Dec 2026).
for (const code of ['unavailable', 'internal']) test(`operations annual leave sheet: a Save whose answer is lost on the way back (${code}) is reported from what landed, and recorded so it can be undone`, async ({ page }) => {
    // The server committed and the answer never came: the Save itself saw a lost connection. The read
    // after it is what says what was saved (al-leave-log.js → landedWrites), and the log is written
    // from it — "Nothing was saved" here would be untrue, and an unrecorded Save could not be undone.
    const fx = await alSheetFixture();
    await openAlSheet(page, fx.records, { writesLand: true });
    await confirmA(page, fx);
    await page.evaluate(c => { /** @type {any} */ (window).__E2E.txLoseAnswer = c; }, code);
    await page.locator('#alSheetSaveBtn').click();
    const feedback = page.locator('#alSheetFeedback');
    await expect(feedback).toContainText(SAVE_WORDS.recorded);
    await expect(feedback).toContainText(receiptWords({ days: 2, people: 1, refused: new Map() })[0]);
    for (const stopped of [SAVE_WORDS.lost, SAVE_WORDS.failed]) await expect(feedback, 'read back whole, it did not stop part way').not.toContainText(stopped);
    await expect(feedback).not.toContainText('Nothing was saved');
    const logs = await writtenTo(page, 'alUploads');
    expect(logs).toHaveLength(1);
    expect(logs[0].data.added).toEqual([fx.dates.missing, fx.dates.restDay].map(d => `${fx.A.name}|${d}`).sort());
    await expect(page.locator('.al-sheet-undo')).toBeVisible();
});

/**
 * Make every member lookup throw — nothing on the card's path is meant to — from the moment `when`
 * holds in the page. @param {import('@playwright/test').Page} page @param {'logged'|'now'} when
 */
const faultLookups = (page, when) => page.evaluate(async (w) => {
    const { teamMembers } = await import('/roster-data.js');
    const find = Array.prototype.find.bind(teamMembers);
    const due = () => w === 'now' || (/** @type {any} */ (window).__E2E?.setWrites || [])
        .some((/** @type {any} */ x) => String(x.path).startsWith('alUploads/'));
    /** @type {any} */ (teamMembers).find = (/** @type {any} */ pred) => { if (due()) throw new TypeError('e2e fault'); return find(pred); };
}, when);

test('operations annual leave sheet: a fault in the check after a Save keeps its receipt, and never says "Nothing was saved"', async ({ page }) => {
    // The receipt says what was saved, so the check's own fault line, which says nothing was, would
    // contradict it (operations-al-sheet.js). The fault waits for the Save's record, so it lands there.
    const fx = await alSheetFixture();
    await openAlSheet(page, fx.records, { writesLand: true });
    await confirmA(page, fx);
    await faultLookups(page, 'logged');
    await page.locator('#alSheetSaveBtn').click();
    const feedback = page.locator('#alSheetFeedback');
    await expect(feedback).toContainText(SAVE_WORDS.recheckFailed);
    await expect(feedback).toContainText(receiptWords({ days: 2, people: 1, refused: new Map() })[0]);
    await expect(feedback).toContainText(SAVE_WORDS.recorded);
    await expect(feedback).not.toContainText('Nothing was saved');
    await expect(page.locator('#alSheetResult')).toBeHidden();
    for (const id of ['#alSheetCheckBtn', '#alSheetFileInput', '#alSheetPaste']) await expect(page.locator(id), 'unlocked').toBeEnabled();
    expect(await writtenTo(page, 'overrides')).toHaveLength(2);
});

test('operations annual leave sheet: a fault after the Save’s writes still unlocks the card, and says neither "saved" nor "nothing"', async ({ page }) => {
    // Held at the read after the Save, the fault lands in what follows it, the record's comparison
    // (operations-al-save.js → runSave). Left uncaught, "Saving…" stayed on screen and the card stayed
    // locked until a reload.
    const fx = await alSheetFixture();
    await openAlSheet(page, fx.records, { writesLand: true });
    await confirmA(page, fx);
    await page.evaluate(() => { /** @type {any} */ (window).__E2E.docsHeld = true; });
    await page.locator('#alSheetSaveBtn').click();
    await expect.poll(async () => (await writtenTo(page, 'overrides')).length, 'the writes went first').toBe(2);
    await faultLookups(page, 'now');
    await page.evaluate(() => { /** @type {any} */ (window).__E2E.docsHeld = false; });
    const feedback = page.locator('#alSheetFeedback');
    await expect(feedback).toContainText(SAVE_WORDS.failed);
    await expect(feedback, 'and the check after it').toContainText(SAVE_WORDS.recheckFailed);
    await expect(feedback).not.toContainText('Nothing was saved');
    await expect(feedback).not.toContainText(savingWords(2, 2));
    await expect(feedback).toHaveClass(/huddle-feedback--err/);
    for (const id of ['#alSheetCheckBtn', '#alSheetFileInput', '#alSheetPaste']) await expect(page.locator(id), 'unlocked').toBeEnabled();
    expect(await page.evaluate(async () => (await import('/operations-al-save.js')).alSaveWorking()), 'nothing is running').toBe(false);
    // What landed is unknown until a check reads it, so the tick and the answer wait for that check —
    // and a tap asks first, rather than taking them away (operations-al-save.js → the memory).
    expect(await tapIsHeld(page), 'the answers wait for the next check').toBe(true);
    expect(await writtenTo(page, 'alUploads'), 'never recorded').toEqual([]);
});

test('operations annual leave sheet: a copy older than one already saved here is a check only, and says why', async ({ page }) => {
    const fx = await alSheetFixture();
    const newer = new Date(Date.now() - 86_400_000).toISOString().replace(/\.\d{3}Z$/, 'Z');   // the file's copy is 2 days old
    await openAlSheet(page, fx.records, { writesLand: true, docsByQuery: { overrides: fx.records, alUploads: [{ id: 'log-1', year: fx.year,
        fileDigest: `sha256:${'f'.repeat(64)}`, workbookSha256: 'f'.repeat(64), clerksLastSaved: newer, lastSavedByClerk: true,
        savedAt: Date.now() - 3_600_000, savedBy: 'G. Miller', appVersion: 'e2e', inLine: [], added: [] }] } });
    await chooseLeaveFile(page, fx.text);
    await page.locator('#alSheetCheckBtn').click();
    const result = page.locator('#alSheetResult');
    await expect(result.locator('.al-sheet-warn')).toContainText('This copy is older, so it can’t be saved');
    await expect(result.locator('#alSheetSaveBtn, .al-sheet-confirm, .al-sheet-answer')).toHaveCount(0);
    await expect(result.locator('.al-sheet-note').last()).toHaveText(CARD_WORDS.checkOnly);
});

test('operations annual leave sheet: unsaved answers ask before Clear, and before a drawer link leaves the page', async ({ page }) => {
    const fx = await alSheetFixture();
    await openAlSheet(page, fx.records, { writesLand: true });
    await confirmA(page, fx);
    await page.locator('#alSheetClearBtn').click();
    await expect(page.locator('.lb-overlay.open .dialog-title')).toHaveText(SAVE_WORDS.clearTitle);
    await expect(page.locator('.lb-overlay.open .dialog-message')).toHaveText(SAVE_WORDS.clearAsk);
    await page.locator('.lb-overlay.open .dialog-btn-cancel').click();
    await expect(page.locator('#alSheetResult'), 'Cancel keeps the review').toBeVisible();
    // Closing the tab: the browser's own question is armed (its dialog cannot be scripted; its contract can).
    const armed = () => page.evaluate(() => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; });
    expect(await armed(), 'answers on screen arm the leave-page warning').toBe(true);
    // A drawer link asks, and a Cancel stays.
    if (await page.locator('#navMenuBtn').isVisible()) await page.locator('#navMenuBtn').click();   // a computer's rail is the menu already
    await page.locator('.nav-panel-pill--calendar').click();
    await expect(page.locator('.lb-overlay.open .dialog-message')).toHaveText('Your unsaved changes on this page will be lost.');
    await page.locator('.lb-overlay.open .dialog-btn-cancel').click();
    await expect(page).toHaveURL(/operations\.html/);
    // Signing out asks too, and a Cancel keeps the session and the answers.
    if (!(await page.locator('#navSignOutBtn').isVisible())) await page.locator('#navMenuBtn').click();
    await page.locator('#navSignOutBtn').click();
    await expect(page.locator('.lb-overlay.open .dialog-message')).toHaveText('You have unsaved changes. If you sign out now they will be lost.');
    await page.locator('.lb-overlay.open .dialog-btn-cancel').click();
    expect(await page.evaluate(() => localStorage.getItem('myb_admin_session')), 'a declined sign-out keeps the session').not.toBeNull();
    const a = personRow(page, fx.A.name);
    await expect(a.getByRole('radiogroup', { name: questionWords(fx.dates.restDay) }).getByRole('radio', { name: SAVE_WORDS.swapped })).toBeChecked();
    // Unticked, the "Use a leave day" answer is still something a Save would write.
    await a.getByRole('checkbox', { name: confirmWords({ name: fx.A.name, add: 2, swap: 0 }) }).uncheck();
    expect(await armed(), 'an answer is still on screen').toBe(true);
    // Clear, answered "Clear", takes the answers with it: nothing is left to warn about.
    await page.locator('#alSheetClearBtn').click();
    await page.locator('.lb-overlay.open .dialog-btn-confirm').click();
    await expect(page.locator('#alSheetResult')).toBeHidden();
    expect(await armed(), 'cleared: the leave-page warning stands down').toBe(false);
    expect(await tapIsHeld(page), 'and a tap goes straight through').toBe(false);
});

// THE SAVE'S REVIEW FIXES (15 Nov 2026)
// Each test below failed against the Save as first built (v26.13 before its review), for the reason it
// names.

test('operations annual leave sheet: Check again, a new copy of the file and the paste box keep every answer, and a tick whose Save is unchanged', async ({ page }) => {
    // The receipts say "Check again", and a check that fails offline takes the review off the screen. The
    // answers are the admin's, so they outlive any new check of the days it still asks about; a tick
    // outlives one whose box would say exactly the same (operations-al-save.js → the memory).
    const fx = await alSheetFixture();
    await openAlSheet(page, fx.records, { writesLand: true });
    await confirmA(page, fx);
    const feedback = page.locator('#alSheetFeedback');
    /** @param {string} why */
    const kept = async (why) => {
        const a = personRow(page, fx.A.name);
        if (!(await a.locator('.al-sheet-person-body').isVisible())) await a.locator('.al-sheet-person-head').click();
        await expect(a.getByRole('radiogroup', { name: questionWords(fx.dates.restDay) }).getByRole('radio', { name: SAVE_WORDS.swapped }), why).toBeChecked();
        await expect(a.getByRole('checkbox', { name: confirmWords({ name: fx.A.name, add: 2, swap: 0 }) }), why).toBeChecked();
        await expect(page.locator('#alSheetSaveBtn'), why).toHaveText(saveButtonWords({ days: 2, people: 1 }));
    };
    await page.locator('#alSheetCheckBtn').click();
    await expect(feedback).toHaveText(checkedWords(2));
    await kept('Check again');
    await chooseLeaveFile(page, fx.text);
    await page.locator('#alSheetCheckBtn').click();
    await expect(feedback).toHaveText(checkedWords(2));
    await kept('the same file chosen again');
    await page.locator('#alSheetPaste').fill(fx.text);
    await page.locator('#alSheetCheckBtn').click();
    await expect(feedback).toHaveText(checkedWords(2));
    await kept('the file pasted');
    // A check that cannot read takes the review off the screen, and the answers wait for the next one.
    await page.evaluate(() => { /** @type {any} */ (window).__E2E.docsFromCache = true; });
    await page.locator('#alSheetCheckBtn').click();
    await expect(feedback).toContainText(CARD_WORDS.offline);
    await expect(page.locator('#alSheetResult')).toBeHidden();
    expect(await tapIsHeld(page), 'answers off the screen are still unsaved: a tap asks first').toBe(true);
    expect(await alSheetCardBusy(page), 'and an update waits for them: its reload would take them away').toBe(true);
    await page.evaluate(() => { /** @type {any} */ (window).__E2E.docsFromCache = false; });
    await page.locator('#alSheetCheckBtn').click();
    await expect(feedback).toHaveText(checkedWords(2));
    await kept('after a check that could not read');
});

test('operations annual leave sheet: the header logo asks before leaving unsaved answers, as the drawer does', async ({ page }) => {
    // A phone never shows the browser's own question, and the logo was the one way off the page that did
    // not ask (page-session.js → leaveAfterAsking). "Leave" must not meet that question a second time.
    await page.setViewportSize({ width: 390, height: 844 });   // a phone's header: from 1200px (RAIL_MIN_WIDTH) Satin's rail is the way off instead
    const fx = await alSheetFixture();
    await openAlSheet(page, fx.records, { writesLand: true });
    const a = await confirmA(page, fx);
    await page.locator('#appIcon').click();
    await expect(page.locator('.lb-overlay.open .dialog-message')).toHaveText('Your unsaved changes on this page will be lost.');
    await page.locator('.lb-overlay.open .dialog-btn-cancel').click();
    await expect(page).toHaveURL(/operations\.html/);
    await expect(a.getByRole('checkbox', { name: confirmWords({ name: fx.A.name, add: 2, swap: 0 }) }), 'Cancel keeps the review').toBeChecked();
    await page.locator('#appIcon').click();
    await page.locator('.lb-overlay.open .dialog-btn-confirm').click();
    await expect(page, 'Leave goes to the calendar').not.toHaveURL(/operations\.html/);
});

test('operations annual leave sheet: an Undo cut short is finished by pressing Undo again', async ({ page }) => {
    // The log can be marked undone only once (firestore.rules → alUploads). An Undo whose deletes landed
    // and whose mark did not left a button that removed nothing and marked nothing, for good; what it had
    // already taken back now counts as taken back (al-leave-save.js → undoUpload).
    const fx = await alSheetFixture();
    await openAlSheet(page, fx.records, { writesLand: true });
    await confirmA(page, fx);
    await page.locator('#alSheetSaveBtn').click();
    const feedback = page.locator('#alSheetFeedback');
    await expect(feedback).toContainText(SAVE_WORDS.recorded);
    const added = [fx.dates.missing, fx.dates.restDay].map(d => `${fx.A.name}|${d}`).sort();
    // Past the Undo's own read of the log before it sends anything (al-leave-save.js): the failure is its mark.
    await page.evaluate(() => { /** @type {any} */ (window).__E2E.txFailOn = { col: 'alUploads', code: 'unavailable', skip: 1, times: 1 }; });
    await page.locator('.al-sheet-undo').click();
    await page.locator('.lb-overlay.open .dialog-btn-confirm').click();
    await expect(feedback).toContainText(SAVE_WORDS.undoStopped);
    const deleted = await page.evaluate(() => /** @type {any} */ (window).__E2E.deletedPaths || []);
    expect(deleted, 'the days went').toEqual(expect.arrayContaining([fx.dates.missing, fx.dates.restDay].map(d => `overrides/${manualOverrideId(fx.A.name, d)}`)));
    expect(await page.evaluate(() => /** @type {any} */ (window).__E2E.updateWrites || []), 'the mark did not').toEqual([]);
    await expect(page.locator('.al-sheet-undo'), 'so the Undo is still offered').toBeVisible();
    await page.locator('.al-sheet-undo').click();
    await page.locator('.lb-overlay.open .dialog-btn-confirm').click();
    await expect(feedback).toContainText(SAVE_WORDS.undoAllGone);
    const marks = await page.evaluate(() => /** @type {any} */ (window).__E2E.updateWrites || []);
    expect(marks, 'marked once, now').toHaveLength(1);
    expect(marks[0].data).toMatchObject({ undoneBy: 'G. Miller', undone: added });
    await expect(page.locator('.al-sheet-undo'), 'finished: not offered again').toHaveCount(0);
    await expect(page.locator('#alSheetSaveBtn'), 'and its days are offered again').toHaveText(SAVE_WORDS.confirmFirst);
});

test('operations annual leave sheet: a Save that landed nothing records nothing, and the last Save keeps its Undo', async ({ page }) => {
    // A part that never got its answer may have landed, so the Save reads back; when the read shows nothing
    // of it, there is nothing to record. A log with nothing added became the newest and hid the earlier
    // Save's Undo (operations-al-save.js → record).
    const fx = await alSheetFixture();
    const earlier = { id: 'log-earlier', year: fx.year, fileDigest: fx.file.digest, workbookSha256: fx.file.source.sha256,
        clerksLastSaved: fx.file.source.clerksLastSaved, lastSavedByClerk: true, savedAt: Date.now() - 3_600_000,
        savedBy: 'G. Miller', appVersion: 'e2e', inLine: [`${fx.B.name}|${fx.dates.bMatch}`], added: [`${fx.B.name}|${fx.dates.bMatch}`],
        writesMarked: true };
    await openAlSheet(page, fx.records, { writesLand: true, docsByQuery: { overrides: fx.records, alUploads: [earlier] } });
    await confirmA(page, fx);
    await expect(page.locator('.al-sheet-last')).toContainText('adding 1 day of leave');
    await page.evaluate(() => { /** @type {any} */ (window).__E2E.txFailOn = { col: 'overrides', code: 'unavailable', times: 1 }; });
    await page.locator('#alSheetSaveBtn').click();
    const feedback = page.locator('#alSheetFeedback');
    await expect(feedback).toContainText(SAVE_WORDS.lost);
    expect(await writtenTo(page, 'overrides'), 'premise: nothing landed').toEqual([]);
    expect(await writtenTo(page, 'alUploads'), 'nothing landed, so nothing is recorded').toEqual([]);
    await expect(page.locator('.al-sheet-last'), 'the earlier Save keeps its Undo').toContainText('adding 1 day of leave');
});

test('operations annual leave sheet: a rest day answered "Rest day — nothing recorded" is named on the receipt, and leaves nothing unsaved', async ({ page }) => {
    // A Save may not do nothing silently (.claude/rules/admin.md), and a free answer writes nothing — so
    // after the Save, every way off the page asked about "unsaved changes" that a Save would never make.
    const fx = await alSheetFixture();
    await openAlSheet(page, fx.records, { writesLand: true });
    const answered = await confirmA(page, fx, 'free');
    await expect(answered.locator('.al-sheet-chips'), 'answered, so no longer “to ask about”').toContainText('1 rest day, nothing recorded');
    await expect(answered).toContainText('Still different after it: 1 rest day, nothing recorded');
    await expect(answered).not.toContainText('to ask about');
    expect(await tapIsHeld(page), 'premise: a confirmed person holds a tap').toBe(true);
    await page.locator('#alSheetSaveBtn').click();
    const feedback = page.locator('#alSheetFeedback');
    await expect(feedback).toContainText(receiptWords({ days: 1, people: 1, refused: new Map() })[0]);
    await expect(feedback).toContainText(leftFreeWords(fx.A.name, [{ date: fx.dates.restDay, held: false }]));
    const a = personRow(page, fx.A.name);
    await a.locator('.al-sheet-person-head').click();
    await expect(a.getByRole('radiogroup', { name: questionWords(fx.dates.restDay) })
        .getByRole('radio', { name: SAVE_WORDS.free }), 'the answer is still shown').toBeChecked();
    expect(await tapIsHeld(page), 'a free answer writes nothing, so nothing is left unsaved').toBe(false);
    const armed = await page.evaluate(() => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; });
    expect(armed, 'and leaving asks nothing').toBe(false);
});

test('operations annual leave sheet: leave the admin books by hand after the check is not counted as the Save’s, nor recorded for its Undo', async ({ page }) => {
    // The read after the Save says what landed (al-leave-log.js → landedWrites), and a record at a day's
    // fixed id that the admin wrote looks like the Save's own. A day the Save was refused on never is.
    const fx = await alSheetFixture({ bMissing: true });
    await openAlSheet(page, fx.records, { writesLand: true });
    await confirmA(page, fx);
    const b = personRow(page, fx.B.name);
    await b.locator('.al-sheet-person-head').click();
    await b.getByRole('checkbox', { name: confirmWords({ name: fx.B.name, add: 1, swap: 0 }) }).check();
    await page.evaluate(([id, rec]) => { /** @type {any} */ (window).__E2E.docsByQuery.overrides.push({ id, ...rec }); },
        [manualOverrideId(fx.A.name, fx.dates.missing), { memberName: fx.A.name, date: fx.dates.missing, type: 'annual_leave',
            value: 'AL', note: '', source: 'manual', changedBy: 'G. Miller', createdAt: Date.now() }]);
    await page.locator('#alSheetSaveBtn').click();
    const feedback = page.locator('#alSheetFeedback');
    await expect(feedback).toContainText(receiptWords({ days: 1, people: 1, refused: new Map() })[0]);
    await expect(feedback).toContainText(receiptWords({ days: 0, people: 0, refused: new Map([[fx.A.name, [fx.dates.missing]]]) })[0]);
    const logs = await writtenTo(page, 'alUploads');
    expect(logs).toHaveLength(1);
    expect(logs[0].data.added, 'only what the Save wrote').toEqual([`${fx.B.name}|${fx.dates.bMissing}`]);
});

test('operations annual leave sheet: days the admin booked by hand exactly as the Save would are not taken for the Save’s own', async ({ page }) => {
    // The checked commit recognises its OWN write after a lost answer (admin-override-store.js →
    // alreadyDone). On a first attempt nothing of the Save's can be there yet, so an identical record is
    // somebody's, and is refused like any other change.
    const fx = await alSheetFixture();
    await openAlSheet(page, fx.records, { writesLand: true });
    await confirmA(page, fx);
    /** @param {string} date @param {Record<string, any>} [extra] */
    const own = (date, extra = {}) => [manualOverrideId(fx.A.name, date), { memberName: fx.A.name, date, type: 'annual_leave',
        value: 'AL', note: '', source: 'manual', changedBy: 'G. Miller', createdAt: Date.now(), ...extra }];
    await page.evaluate((rows) => { for (const [id, rec] of rows) /** @type {any} */ (window).__E2E.docsByQuery.overrides.push({ id, ...rec }); },
        [own(fx.dates.missing), own(fx.dates.restDay, { replacedType: 'shift' })]);
    await page.locator('#alSheetSaveBtn').click();
    const feedback = page.locator('#alSheetFeedback');
    await expect(feedback).toContainText(receiptWords({ days: 0, people: 0,
        refused: new Map([[fx.A.name, [fx.dates.missing, fx.dates.restDay].sort()]]) })[0]);
    expect(await writtenTo(page, 'alUploads'), 'nothing of the Save landed, so nothing is recorded').toEqual([]);
});

test('operations annual leave sheet: a Save whose record could not be written is recorded by the next check of the same file', async ({ page }) => {
    // Only a failed READ after the Save was finished later; a failed WRITE of the record was lost for good,
    // and with it the Undo and the protection against leave cancelled since.
    const fx = await alSheetFixture();
    await openAlSheet(page, fx.records, { writesLand: true });
    await confirmA(page, fx);
    await page.evaluate(() => { /** @type {any} */ (window).__E2E.txFailOn = { col: 'alUploads', code: 'unavailable', times: 1 }; });
    await page.locator('#alSheetSaveBtn').click();
    const feedback = page.locator('#alSheetFeedback');
    await expect(feedback).toContainText(SAVE_WORDS.notRecordedYet);
    expect(await writtenTo(page, 'alUploads')).toEqual([]);
    await page.locator('#alSheetCheckBtn').click();
    await expect(feedback).toContainText(SAVE_WORDS.nowRecorded);
    const logs = await writtenTo(page, 'alUploads');
    expect(logs).toHaveLength(1);
    expect(logs[0].data.added).toEqual([fx.dates.missing, fx.dates.restDay].map(d => `${fx.A.name}|${d}`).sort());
    await expect(page.locator('.al-sheet-undo')).toBeVisible();
});

test('operations annual leave sheet: when the record of Saves cannot be read after a Save, the receipt promises no Undo it cannot show', async ({ page }) => {
    const fx = await alSheetFixture();
    await openAlSheet(page, fx.records, { writesLand: true });
    await confirmA(page, fx);
    await page.evaluate(() => { /** @type {any} */ (window).__E2E.failGetDocsByQuery = { alUploads: true }; });
    await page.locator('#alSheetSaveBtn').click();
    const feedback = page.locator('#alSheetFeedback');
    await expect(feedback).toContainText(SAVE_WORDS.recordedUndoLater);
    await expect(feedback).not.toContainText(SAVE_WORDS.recorded);
    await expect(page.locator('.al-sheet-undo')).toHaveCount(0);
});

test('operations annual leave sheet: a Save that cannot load what it writes with says it never started, and keeps the review', async ({ page }) => {
    // The store loads with the Save (al-leave-save.js → adminStore). When it cannot — offline after an
    // update, say — nothing has been sent, and "stopped part way" would send the admin looking for a part.
    const fx = await alSheetFixture();
    await page.route('**/admin-override-store.js', route => route.abort('failed'));
    await openAlSheet(page, fx.records, { writesLand: true });
    const a = await confirmA(page, fx);
    await page.locator('#alSheetSaveBtn').click();
    const feedback = page.locator('#alSheetFeedback');
    // Exactly one line (an audit, 16 Dec 2026): "Nothing was saved." was said a second time under it.
    await expect(feedback.locator('p'), 'one line: it never started, so nothing was saved — said once').toHaveText([SAVE_WORDS.notStarted]);
    expect(await writtenTo(page, 'overrides')).toEqual([]);
    await expect(a.getByRole('checkbox', { name: confirmWords({ name: fx.A.name, add: 2, swap: 0 }) }), 'the review stays').toBeChecked();
});

// THE COPY'S AGE IS ASKED AGAIN WHEN SAVE IS PRESSED (an audit, 16 Dec 2026 — B5). The review keeps the day it was
// checked, and an answer on screen holds an update's reload, so the card can sit open overnight: a copy one day inside
// the age limit at the check was saved days after it had passed it. Now Save asks again (operations-al-save.js →
// runSave); a copy that can no longer be saved sends nothing and is checked again, a check only.
test('operations annual leave sheet: a Save pressed on a later day, once the copy has passed its age limit, saves nothing and checks again', async ({ page }) => {
    const now = Date.now();
    await page.clock.setFixedTime(now);
    const fx = await alSheetFixture({ savedDaysAgo: LEAVE_FILE_MAX_AGE_DAYS - 1, today: new Date(now) });
    await openAlSheet(page, fx.records, { writesLand: true });
    await confirmA(page, fx);
    await page.clock.setFixedTime(now + 3 * 86_400_000);   // the card left open: three days on, the copy is past its limit
    await page.locator('#alSheetSaveBtn').click();
    const feedback = page.locator('#alSheetFeedback');
    await expect(feedback).toContainText(SAVE_WORDS.dayChanged);
    expect(await writtenTo(page, 'overrides'), 'nothing was sent').toEqual([]);
    expect(await writtenTo(page, 'alUploads'), 'and nothing recorded').toEqual([]);
    await expect(page.locator('.al-sheet-summary'), 'checked again: refused for its age, in the refusal’s own words')
        .toContainText(refusalWords('too-old', { maxAge: LEAVE_FILE_MAX_AGE_DAYS }));
    await expect(page.locator('#alSheetSaveBtn'), 'a check only now').toHaveCount(0);
    for (const id of ['#alSheetCheckBtn', '#alSheetFileInput', '#alSheetPaste']) await expect(page.locator(id), `${id} unlocked`).toBeEnabled();
});

test('operations annual leave sheet: a person whose only leave is undated over-quota days is never said to have none', async ({ page }) => {
    // "No days on the sheet" sat under "The sheet deducts 2 more days over quota with no date" — both
    // about the same person, and the first untrue (review, 15 Nov 2026).
    const fx = await alSheetFixture({ bUndatedOnly: 2 });
    await openAlSheet(page, fx.records);
    await chooseLeaveFile(page, fx.text);
    await page.locator('#alSheetCheckBtn').click();
    await expect(page.locator('#alSheetFeedback')).toHaveText(checkedWords(2));
    const b = personRow(page, fx.B.name);
    await b.locator('.al-sheet-person-head').click();
    await expect(b).toContainText('2 more days over quota with no date');
    await expect(b.getByText(CARD_WORDS.noDays)).toHaveCount(0);
});

test('operations annual leave sheet: an Undo that cannot load what it writes with says it never started', async ({ page }) => {
    // The Undo deletes through the same checked commit. Nothing was sent, so "stopped part way" would be
    // untrue, and pressing again would only meet the same failure until the page is reloaded.
    const fx = await alSheetFixture();
    const earlier = { id: 'log-earlier', year: fx.year, fileDigest: fx.file.digest, workbookSha256: fx.file.source.sha256,
        clerksLastSaved: fx.file.source.clerksLastSaved, lastSavedByClerk: true, savedAt: Date.now() - 3_600_000,
        savedBy: 'G. Miller', appVersion: 'e2e', inLine: [`${fx.B.name}|${fx.dates.bMatch}`], added: [`${fx.B.name}|${fx.dates.bMatch}`],
        writesMarked: true };
    await page.route('**/admin-override-store.js', route => route.abort('failed'));
    await openAlSheet(page, fx.records, { writesLand: true, docsByQuery: { overrides: fx.records, alUploads: [earlier] } });
    await chooseLeaveFile(page, fx.text);
    await page.locator('#alSheetCheckBtn').click();
    await expect(page.locator('.al-sheet-undo')).toBeVisible();
    const reads = () => page.evaluate(() => /** @type {any} */ (window).__E2E.docReads || 0);
    const before = await reads();
    await page.locator('.al-sheet-undo').click();
    await page.locator('.lb-overlay.open .dialog-btn-confirm').click();
    await expect(page.locator('#alSheetFeedback')).toContainText(SAVE_WORDS.undoNotStarted);
    await expect(page.locator('#alSheetFeedback').getByRole('button', { name: 'Reload the page' }), 'an installed app has no reload of its own').toBeVisible();
    expect(await page.evaluate(() => /** @type {any} */ (window).__E2E.deletedPaths || []), 'nothing was taken back').toEqual([]);
    // Nothing was sent, so nothing is checked again: the Undo's own read of the one person it names, and no more.
    expect(await reads(), 'no fresh check after an Undo that sent nothing').toBe(before + 1);
    await expect(page.locator('.al-sheet-undo'), 'its review, and its Undo, stay').toBeVisible();
});

test('operations annual leave sheet: an Undo that cannot read the records takes nothing back, says so, and keeps its review', async ({ page, context }) => {
    // The Undo reads the app's records before it removes anything (operations-al-save.js → runUndo). When
    // that read fails nothing was sent, so "stopped part way" was untrue — and offline, the check after it
    // could only be refused, taking the review and the Undo it pointed at off the screen.
    const fx = await alSheetFixture();
    await openAlSheet(page, fx.records, { writesLand: true });
    await confirmA(page, fx);
    await page.locator('#alSheetSaveBtn').click();
    const feedback = page.locator('#alSheetFeedback');
    await expect(feedback).toContainText(SAVE_WORDS.recorded);
    const undo = async () => {
        await page.locator('.al-sheet-undo').click();
        await page.locator('.lb-overlay.open .dialog-btn-confirm').click();
    };
    const deleted = () => page.evaluate(() => /** @type {any} */ (window).__E2E.deletedPaths || []);

    await page.evaluate(() => { /** @type {any} */ (window).__E2E.failGetDocsByQuery = { overrides: true }; });
    await undo();
    await expect(feedback).toContainText(SAVE_WORDS.undoUnread);
    await expect(feedback).not.toContainText(SAVE_WORDS.undoStopped);
    expect(await deleted(), 'nothing was taken back').toEqual([]);
    await expect(page.locator('.al-sheet-undo'), 'the Undo is still there to press').toBeVisible();
    await expect(page.locator('.al-sheet-undo')).toBeEnabled();
    await page.evaluate(() => { /** @type {any} */ (window).__E2E.failGetDocsByQuery = null; });

    await context.setOffline(true);
    await page.evaluate(() => { /** @type {any} */ (window).__E2E.docsFromCache = true; });
    await undo();
    await expect(feedback).toContainText(SAVE_WORDS.undoOffline);
    await expect(feedback, 'said off the screen').toBeInViewport();
    expect(await deleted(), 'offline, nothing was taken back').toEqual([]);
    await expect(page.locator('#alSheetResult'), 'the review stays on screen').toBeVisible();
    await expect(page.locator('.al-sheet-undo'), 'and its Undo').toBeVisible();

    await context.setOffline(false);
    await page.evaluate(() => { /** @type {any} */ (window).__E2E.docsFromCache = false; });
    await undo();
    const added = [fx.dates.missing, fx.dates.restDay].map(d => `${fx.A.name}|${d}`).sort();
    await expect(feedback, 'back online, the same Undo goes through').toContainText(undoneWords({ removed: added, kept: [], gone: [] })[0]);
});

test('operations annual leave sheet: what the Save writes with is loaded when a Save is offered, not when it is pressed', async ({ page }) => {
    // Loaded with the review, from the release this page came from: an update that arrives before the
    // press cannot hand the Save a newer store than its page (al-leave-save.js → preloadSaveStore).
    const fx = await alSheetFixture();
    const loaded = [];
    page.on('request', r => { if (/\/admin-override-store\.js(?:\?|$)/.test(r.url())) loaded.push(r.url()); });
    await openAlSheet(page, fx.records, { writesLand: true });
    expect(loaded, 'the page alone loads none of it').toEqual([]);
    await chooseLeaveFile(page, fx.text);
    await page.locator('#alSheetCheckBtn').click();
    await expect(page.locator('#alSheetSaveBtn')).toBeVisible();
    await expect.poll(() => loaded.length, 'a check that offers a Save loads it, before anything is pressed').toBeGreaterThan(0);
});

test('operations annual leave sheet: clearing out old records never holds the Save', async ({ page }) => {
    // Housekeeping (al-leave-save.js → pruneUploadLogs) deletes in a batch, and a batch with no answer
    // waits for the connection. Awaited inside the Save, it kept the card locked on "Saving…".
    const fx = await alSheetFixture();
    // Three years back: the year before last is kept now (al-leave-log.js → oldestKeptLogYear), so it would not be cleared.
    const old = { id: 'log-too-old', year: new Date().getFullYear() - 3, fileDigest: `sha256:${'a'.repeat(64)}`, workbookSha256: 'a'.repeat(64),
        clerksLastSaved: '2000-01-03T09:00:00Z', lastSavedByClerk: true, savedAt: Date.now() - 800 * 86_400_000,
        savedBy: 'G. Miller', appVersion: 'e2e', inLine: [], added: [] };
    await openAlSheet(page, fx.records, { writesLand: true, docsByQuery: { overrides: fx.records, alUploads: [old] } });
    await confirmA(page, fx);
    await page.evaluate(() => { /** @type {any} */ (window).__E2E.holdBatchCommits = true; });
    await page.locator('#alSheetSaveBtn').click();
    const feedback = page.locator('#alSheetFeedback');
    await expect(feedback).toContainText(SAVE_WORDS.recorded);
    await expect(page.locator('#alSheetClearBtn'), 'the card is unlocked while the clearing waits').toBeEnabled();
    await expect.poll(() => page.evaluate(() => (/** @type {any} */ (window).__E2E._held || []).length), 'premise: the clearing is under way').toBe(1);
    await page.evaluate(() => /** @type {any} */ (window).__E2E.releaseCommits());
    await expect.poll(() => page.evaluate(() => /** @type {any} */ (window).__E2E.batchDeletes || []), 'and it lands once it can').toEqual(['alUploads/log-too-old']);
});

// AN ALLOWANCE FROM THE CLERKS' SHEET (owner, 30 Nov 2026)
// Where a person's allowance differs from the sheet's, the card shows the sheet's figure against the app's,
// and setting it is part of that person's confirmed Save: stored in `alAllowances`, logged with the figure
// it replaced, and put back by the Undo — unless somebody has set it since.
/**
 * Check a file whose member B is allowed two days more than the app holds, and confirm B. Returns B's fold
 * and the two figures. @param {import('@playwright/test').Page} page @param {any} fx
 */
async function confirmAllowance(page, fx) {
    const app = /** @type {number} */ (entitlementFor(fx.B, fx.year));
    const set = { year: fx.year, sheet: app + 2, app, stored: null, reason: /** @type {'other'} */ ('other'), lieu: 0, blocked: null };
    await chooseLeaveFile(page, fx.text);
    await page.locator('#alSheetCheckBtn').click();
    const b = personRow(page, fx.B.name);
    await b.locator('.al-sheet-person-head').click();
    await expect(b.locator('.al-sheet-allowance'), 'the sheet’s figure against the app’s, and what the Save does').toHaveText(allowanceSetWords(set));
    await b.getByRole('checkbox', { name: confirmWords({ name: fx.B.name, add: 0, swap: 0, allowance: { next: app + 2, app } }) }).check();
    await expect(b.locator('.al-sheet-after'), 'the figures after it read the new allowance').toContainText(`App: ${app + 2 - 1} left`);
    await expect(page.locator('#alSheetSaveBtn')).toHaveText(saveButtonWords({ days: 0, people: 1, allowances: 1 }));
    return { b, app, next: app + 2 };
}

test('operations annual leave sheet: an allowance that differs is set by the confirmed Save, logged, and put back by the Undo', async ({ page }) => {
    const errors = collectFatalErrors(page);
    const fx = await alSheetFixture({ bAllowanceOff: 2 });
    await openAlSheet(page, fx.records, { writesLand: true });
    const { app, next } = await confirmAllowance(page, fx);
    await page.locator('#alSheetSaveBtn').click();
    const feedback = page.locator('#alSheetFeedback');
    await expect(feedback).toContainText(`Set ${fx.B.name}’s ${fx.year} allowance to ${next}, the sheet’s figure (the app had ${app}).`);
    await expect(feedback).toContainText(SAVE_WORDS.recorded);
    const stored = await writtenTo(page, 'alAllowances');
    expect(stored.map(w => w.path)).toEqual([`alAllowances/${fx.year}_${fx.B.name}`]);
    expect(stored[0].data).toMatchObject({ memberName: fx.B.name, year: fx.year, allowance: next, source: 'leave_sheet',
        fileDigest: fx.file.digest, setBy: 'G. Miller' });
    const logs = await writtenTo(page, 'alUploads');
    expect(logs[0].data.allowances, 'the log keeps what it replaced: nothing stored before').toEqual([`${fx.B.name}|${fx.year}||${next}`]);
    // The fresh check reads the stored figure: B agrees now, and the Save has nothing left to do.
    await expect(personRow(page, fx.B.name).locator('.al-sheet-chip--allowance'), 'no longer different').toHaveCount(0);
    await expect(page.locator('.al-sheet-last')).toContainText('setting 1 allowance');

    await page.locator('.al-sheet-undo').click();
    await expect(page.locator('.lb-overlay.open .dialog-message')).toHaveText(undoConfirmWords(0, 0, 0, 0, 1));
    await page.locator('.lb-overlay.open .dialog-btn-confirm').click();
    await expect(feedback).toContainText(`Put ${fx.B.name}’s ${fx.year} allowance back to the app’s own figure.`);
    expect(await page.evaluate(() => /** @type {any} */ (window).__E2E.deletedPaths || [])).toContain(`alAllowances/${fx.year}_${fx.B.name}`);
    await expect(personRow(page, fx.B.name).locator('.al-sheet-chip--allowance'), 'different again').toHaveCount(1);
    expect(errors).toEqual([]);
});

// Review, 30 Nov 2026: the receipt counted the people whose allowance was set among the people the days were saved
// for ("Saved 2 days for 2 people" of A's days and B's allowance), and a Save that set only an allowance said
// "Saving… 0 of 0 days" while it ran (operations-al-save.js → runSave).
test('operations annual leave sheet: one person’s days and another’s allowance — the days line counts only the days’ person', async ({ page }) => {
    const fx = await alSheetFixture({ bAllowanceOff: 2 });
    await openAlSheet(page, fx.records, { writesLand: true });
    await confirmA(page, fx);
    const app = /** @type {number} */ (entitlementFor(fx.B, fx.year));
    const b = personRow(page, fx.B.name);
    await b.locator('.al-sheet-person-head').click();
    await b.getByRole('checkbox', { name: confirmWords({ name: fx.B.name, add: 0, swap: 0, allowance: { next: app + 2, app } }) }).check();
    await page.locator('#alSheetSaveBtn').click();
    const feedback = page.locator('#alSheetFeedback');
    await expect(feedback).toContainText(`Set ${fx.B.name}’s ${fx.year} allowance to ${app + 2}, the sheet’s figure (the app had ${app}).`);
    await expect(feedback).toContainText(receiptWords({ days: 2, people: 1, refused: new Map() })[0]);
    await expect(feedback).not.toContainText('for 2 people');
});

test('operations annual leave sheet: a Save that sets only an allowance says so while it runs, not “0 of 0 days”', async ({ page }) => {
    const fx = await alSheetFixture({ bAllowanceOff: 2 });
    await openAlSheet(page, fx.records, { writesLand: true });
    await confirmAllowance(page, fx);
    await page.evaluate(() => { /** @type {any} */ (window).__E2E.txHold = true; });
    await page.locator('#alSheetSaveBtn').click();
    const feedback = page.locator('#alSheetFeedback');
    await expect(feedback).toHaveText(savingWords(0, 0, 1));
    await page.evaluate(() => { const e = /** @type {any} */ (window).__E2E; e.txHold = false; e._txGate = null; e.releaseTx?.(); });
    await expect(feedback).toContainText(SAVE_WORDS.recorded);
});

test('operations annual leave sheet: an Undo keeps, and names, an allowance somebody has set since', async ({ page }) => {
    const fx = await alSheetFixture({ bAllowanceOff: 2 });
    await openAlSheet(page, fx.records, { writesLand: true });
    const { next } = await confirmAllowance(page, fx);
    await page.locator('#alSheetSaveBtn').click();
    const feedback = page.locator('#alSheetFeedback');
    await expect(feedback).toContainText(SAVE_WORDS.recorded);
    // A colleague sets it again, from another copy, after the Save.
    await page.evaluate(([id, n]) => {
        const row = (/** @type {any} */ (window).__E2E.docsByQuery.alAllowances || []).find((/** @type {any} */ r) => r.id === id);
        row.allowance = n; row.setBy = 'B. Colleague';
    }, [`${fx.year}_${fx.B.name}`, next + 1]);
    await page.locator('.al-sheet-undo').click();
    await page.locator('.lb-overlay.open .dialog-btn-confirm').click();
    await expect(feedback).toContainText(`${fx.B.name}’s ${fx.year} allowance was kept, because it has changed since.`);
    await expect(feedback, 'part done, not a failure').toHaveClass(/huddle-feedback--warn/);
    expect(await page.evaluate(() => /** @type {any} */ (window).__E2E.deletedPaths || [])).not.toContain(`alAllowances/${fx.year}_${fx.B.name}`);
});

test('operations annual leave sheet: a stored allowance that cannot be read stops the check, as the records do', async ({ page }) => {
    const fx = await alSheetFixture({ bAllowanceOff: 2 });
    await openAlSheet(page, fx.records, { failGetDocsByQuery: { alAllowances: true } });
    await chooseLeaveFile(page, fx.text);
    await page.locator('#alSheetCheckBtn').click();
    await expect(page.locator('#alSheetFeedback')).toHaveText(CARD_WORDS.readFailed);
    await expect(page.locator('#alSheetResult .al-sheet-person'), 'no comparison drawn on the code’s figures').toHaveCount(0);
});

/**
 * operations-al-sheet.spec.js — Operations: the Annual Leave sheet card's check.
 */
import { test, expect } from './fixtures.js';
import { collectFatalErrors } from './helpers.js';
import { getBaseShift } from '../roster-data.js';
import { alSheetFixture, findDay, isTimed } from './al-sheet-fixture.js';
import { describeRefusal } from '../al-leave-file.js';
import { dayLabel, appWords, chipsFor, totalsEntries, CARD_WORDS, checkedWords, overallWords, appOnlyWords, moreDaysWords,
    notComparedWords, beyondHeadWords, SAVE_WORDS, refusalWords, REMOVAL_WORDS, REMOVAL_CHECK_ONLY, REPLACED_CHECK_ONLY,
    ASKED_CHECK_ONLY, SWAP_CHECK_ONLY } from '../al-leave-words.js';
import { LEAVE_FILE_MAX_AGE_DAYS, LEAVE_FILE_MAX_BYTES } from '../al-leave-file.js';
import { writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseISODate } from '../date-format.js';
import { openAlSheet, chooseLeaveFile, tapIsHeld, alSheetCardBusy, personRow } from './operations-helpers.js';

// ── ANNUAL LEAVE SHEET (14 Nov 2026) ────────────────────────────────────────────────────────────────
// Phase 1 of the leave uploader (docs/DECISIONS.md → The annual leave uploader): a sealed leave file in, each member's
// records read whole, every difference on screen, and NOTHING written. The file and its two people
// come from al-sheet-fixture.js — taken from the roster by rule, never typed here by name. The words
// are al-leave-words.js's and are asserted from it; what only a browser shows is the WIRING: the right
// sentence on the right day, each member read once and by name, a cached read stopping the check, a hand
// edit refused before anything is read, and an update waiting while the answer is on screen.
/** Every member the card asked for by name, in order. @param {import('@playwright/test').Page} page */
const memberReads = page => page.evaluate(() => (/** @type {any} */ (window).__E2E?.whereCalls || [])
    .filter((/** @type {any[]} */ w) => w[0] === 'memberName').map((/** @type {any[]} */ w) => w[2]));

test('operations annual leave sheet: each person is checked against their own records, day by day, and nothing is saved', async ({ page }) => {
    const errors = collectFatalErrors(page);
    // THE COPY'S AGE IS COUNTED FROM A FIXED NOON (audit, 22 Dec 2026). The fixture saves its copy 48 hours before
    // "now", and the card counts LONDON days: in the hour after midnight on the two nights after the clocks go
    // forward, 48 hours back is three London days back, and the "(2 days ago)" below read "(3 days ago)"
    // (leaveFileAgeDays, worked for 29 and 30 March 2027). From noon it is two days on every day of the year.
    const noon = new Date();
    noon.setUTCHours(12, 0, 0, 0);
    await page.clock.setFixedTime(noon);
    const fx = await alSheetFixture({ today: noon });
    await openAlSheet(page, fx.records);
    const check = page.locator('#alSheetCheckBtn');
    await expect(check, 'nothing chosen yet').toBeDisabled();
    await chooseLeaveFile(page, fx.text);
    await expect(page.locator('#alSheetFileName')).toHaveText('leave-2026.leave.json');
    await check.click();

    await expect(page.locator('#alSheetFeedback')).toHaveText(checkedWords(2));
    const result = page.locator('#alSheetResult');
    await expect(result).toBeVisible();
    expect((await memberReads(page)).sort(), 'each person on the sheet is read once, whole, by name — and nobody else')
        .toEqual([fx.A.name, fx.B.name].sort());

    await expect(result.locator('.al-sheet-age')).toContainText('(2 days ago)');
    await expect(result.locator('.al-sheet-warn'), 'a fresh copy saved by the clerks carries no warning').toHaveCount(0);
    await expect(result.locator('.al-sheet-overall')).toHaveText(overallWords(1, 2));
    await expect(result.locator('.al-sheet-totals li')).toHaveText(totalsEntries({ 'not-in-app': 1, 'rest-day': 1, 'app-only': 1 }).map(e => e.text));
    // …and each line carries its kind, which is what colours its bullet like the chips below it.
    await expect(result.locator('.al-sheet-totals li')).toHaveClass(
        totalsEntries({ 'not-in-app': 1, 'rest-day': 1, 'app-only': 1 }).map(e => new RegExp(`al-sheet-total--${e.key}`)));
    await expect(result.locator('.al-sheet-heading'))
        .toHaveText([CARD_WORDS.needsALook, CARD_WORDS.agree, CARD_WORDS.notCompared, CARD_WORDS.absent]);
    await expect(result.locator('.al-sheet-list li')).toHaveText([notComparedWords({ name: 'Z. Example', reason: 'not-in-app' })]);

    // The person who needs a look: their closed row says why, and their days say what each side has.
    const people = result.locator('.al-sheet-people');
    const a = people.nth(0).locator('.al-sheet-person');
    await expect(a).toHaveCount(1);
    await expect(a.locator('.al-sheet-name')).toHaveText(fx.A.name);
    await expect(a.locator('.al-sheet-chip')).toHaveText(chipsFor({ 'not-in-app': 1, 'rest-day': 1, 'app-only': 1 }).map(c => c.text));
    await a.locator('.al-sheet-person-head').click();
    /** @param {string} d */
    const day = d => a.locator('.al-sheet-day', { hasText: dayLabel(d) });
    await expect(day(fx.dates.missing)).toHaveClass(/al-sheet-day--not-in-app/);
    const missingPattern = getBaseShift(fx.A, parseISODate(fx.dates.missing));
    await expect(day(fx.dates.missing).locator('.al-sheet-app')).toHaveText(appWords({ state: 'not-in-app', pattern: missingPattern,
        drawn: { shift: missingPattern, rdwTime: '', fromPattern: true, type: null } }, fx.year));
    await expect(day(fx.dates.restDay)).toHaveClass(/al-sheet-day--rest-day/);
    await expect(day(fx.dates.appOnly)).toHaveClass(/al-sheet-day--app-only/);
    await expect(day(fx.dates.appOnly).locator('.al-sheet-app')).toHaveText(appOnlyWords(fx.year));
    // Booked after the clerks saved this copy (the fixture's default), so a Save keeps it — and the row says why.
    await expect(day(fx.dates.appOnly)).toHaveAttribute('data-removal', 'newer');
    await expect(day(fx.dates.appOnly).locator('.al-sheet-removal')).toHaveText(REMOVAL_WORDS.newer);
    // The day that agrees is folded away, not lost.
    const more = a.locator('.al-sheet-more');
    await expect(more.locator('summary')).toHaveText(moreDaysWords(1));
    await expect(day(fx.dates.match)).toBeHidden();
    await more.locator('summary').click();
    await expect(day(fx.dates.match)).toHaveClass(/al-sheet-day--match/);

    // The person who agrees has no chips at all, and waits in a closed fold that says how many agree:
    // the people who need a look are the work, and the agreeing ones come after only when asked for.
    const agreeing = result.locator('.al-sheet-group');
    await expect(agreeing).not.toHaveAttribute('open');
    await expect(agreeing.locator('.al-sheet-count')).toHaveText('1');
    const b = people.nth(1).locator('.al-sheet-person');
    await expect(b.locator('.al-sheet-name')).toHaveText(fx.B.name);
    await expect(b, 'folded away until asked for').toBeHidden();
    await agreeing.locator('.al-sheet-group-head').click();
    await expect(b).toBeVisible();
    await expect(b.locator('.al-sheet-chip')).toHaveCount(0);

    // The Save is offered, so the closing line says what pressing it does (Phase 2b).
    await expect(result.locator('.al-sheet-note').last()).toHaveText(SAVE_WORDS.saveable);
    const writes = await page.evaluate(() => {
        const e = /** @type {any} */ (window).__E2E || {};
        return [...(e.setWrites || []), ...(e.batchWrites || []), ...(e.deletedPaths || [])];
    });
    expect(writes, 'a check writes nothing').toEqual([]);

    // Clear takes it off the screen, and leaves nothing chosen.
    await page.locator('#alSheetClearBtn').click();
    await expect(result).toBeHidden();
    await expect(page.locator('#alSheetClearBtn')).toBeHidden();
    await expect(page.locator('#alSheetFileName')).toHaveText('');
    await expect(check).toBeDisabled();
    expect(errors).toEqual([]);
});

// …and in Satin its insides are Satin's too (owner, 11 Dec 2026: "Has the Annual Leave Results Card been updated to the
// highly designed, highly polished cohesive Satin design yet?" — it had Satin's card round today's insides). What a
// reader sees: a day is a TILE of its kind (no stripe down its side), one that agrees is paper; a rest day's answers and
// a person's confirmation are rows, the navy breath once chosen; the summary's kinds lead with a swatch; the names the
// sheet lacks are chips, their commas still there for a screen reader. operations-reports.css → THE LEAVE SHEET'S ANSWER.
test('operations annual leave sheet: each day a tile of its kind, the answers rows, the names chips', async ({ page }) => {
    const fx = await alSheetFixture();
    await openAlSheet(page, fx.records);
    await expect(page.locator('body'), 'premise: Satin is on').toHaveClass(/\bsatinops\b/);
    await chooseLeaveFile(page, fx.text);
    await page.locator('#alSheetCheckBtn').click();
    const result = page.locator('#alSheetResult');
    await expect(result).toBeVisible();
    const a = result.locator('.al-sheet-people').nth(0).locator('.al-sheet-person');
    await a.locator('.al-sheet-person-head').click();
    /** @param {import('@playwright/test').Locator} l */
    const look = l => l.evaluate(e => { const c = getComputedStyle(e); return { stripe: c.borderLeftWidth, ground: c.backgroundColor, corner: c.borderTopLeftRadius }; });
    /** @param {string} d */
    const day = d => a.locator('.al-sheet-day', { hasText: dayLabel(d) });
    const missing = await look(day(fx.dates.missing));
    expect(missing, 'a day the app lacks is a tile: no stripe, its tint, the tile corner')
        .toEqual({ stripe: '0px', ground: expect.not.stringMatching(/^rgba?\(255, 255, 255|^rgba\(0, 0, 0, 0\)/), corner: '10px' });
    await a.locator('.al-sheet-more summary').click();
    expect((await look(day(fx.dates.match))).ground, 'a day that agrees is paper').toBe('rgb(255, 255, 255)');

    const answer = day(fx.dates.restDay).locator('.al-sheet-answer label').first();
    const before = await look(answer);
    expect(before, 'an answer is a row: paper, the tile corner').toMatchObject({ ground: 'rgb(255, 255, 255)', corner: '10px' });
    await answer.click();
    await expect.poll(async () => (await look(answer)).ground, 'chosen, it takes the navy breath').not.toBe(before.ground);

    expect(await result.locator('.al-sheet-totals li').first().evaluate(li => getComputedStyle(li, '::before').content),
        'each kind of difference leads with its swatch').not.toBe('none');
    const chip = result.locator('.al-sheet-names > .al-sheet-whole').first();
    expect(await chip.evaluate(e => { const c = getComputedStyle(e); return { pad: c.paddingLeft, ground: c.backgroundColor }; }),
        'each name a chip').toEqual({ pad: '7px', ground: expect.not.stringMatching(/^rgba\(0, 0, 0, 0\)/) });
    await expect(result.locator('.al-sheet-names'), 'the commas stay, for a screen reader').toContainText(', ');
    // …and they are drawn nowhere, by being elements of their own rather than by shrinking the whole list's text to
    // nothing (drawing audit, 16 Dec 2026): any plain words added to the list would have vanished with them.
    expect(await result.locator('.al-sheet-names').first().evaluate(e => getComputedStyle(e).fontSize), 'the list keeps a size').not.toBe('0px');
    expect(await result.locator('.al-sheet-names > .al-sheet-sep').first().evaluate(e => e.getBoundingClientRect().width), 'a comma is not drawn')
        .toBeLessThanOrEqual(1);
});

test('operations annual leave sheet: a hand-edited file is refused by its seal before anything is read', async ({ page }) => {
    const fx = await alSheetFixture();
    await openAlSheet(page, fx.records);
    const edited = fx.text.replace(`"date":"${fx.dates.missing}"`, `"date":"${fx.dates.appOnly}"`);
    expect(edited, 'premise: the edit applied').not.toBe(fx.text);
    // The most recent way in wins: a file chosen and then text pasted checks the TEXT, and lets the file go.
    await chooseLeaveFile(page, fx.text);
    await expect(page.locator('#alSheetFileName')).toHaveText('leave-2026.leave.json');
    await page.locator('#alSheetPaste').fill(edited);
    await expect(page.locator('#alSheetFileName')).toHaveText('');
    await page.locator('#alSheetCheckBtn').click();
    await expect(page.locator('#alSheetFeedback')).toHaveText(describeRefusal({ code: 'changed-since-made' }));
    await expect(page.locator('#alSheetFeedback')).toHaveClass(/huddle-feedback--err/);
    await expect(page.locator('#alSheetResult')).toBeHidden();
    expect(await memberReads(page), 'nobody’s records were read for a file that is not the one made').toEqual([]);

    await page.locator('#alSheetPaste').fill('not a leave file');
    await page.locator('#alSheetCheckBtn').click();
    await expect(page.locator('#alSheetFeedback')).toHaveText(describeRefusal({ code: 'not-json' }));

    // …and the other way round: a file chosen after pasting empties the box, and the FILE is checked.
    await chooseLeaveFile(page, fx.text);
    await expect(page.locator('#alSheetPaste')).toHaveValue('');
    await page.locator('#alSheetCheckBtn').click();
    await expect(page.locator('#alSheetFeedback')).toHaveText(checkedWords(2));
});

test('operations annual leave sheet: a read answered from this device’s cache stops the whole check', async ({ page }) => {
    const fx = await alSheetFixture();
    await openAlSheet(page, fx.records);
    await chooseLeaveFile(page, fx.text);
    await page.evaluate(() => { /** @type {any} */ (window).__E2E.docsFromCache = true; });
    await page.locator('#alSheetCheckBtn').click();
    await expect(page.locator('#alSheetFeedback')).toHaveText(CARD_WORDS.offline);
    await expect(page.locator('#alSheetResult'), 'no comparison drawn on a partial copy').toBeHidden();
    await expect(page.locator('#alSheetCheckBtn'), 'the same file can be checked again').toBeEnabled();

    await page.evaluate(() => { /** @type {any} */ (window).__E2E.docsFromCache = false; });
    await page.locator('#alSheetCheckBtn').click();
    await expect(page.locator('#alSheetFeedback')).toHaveText(checkedWords(2));
});

test('operations annual leave sheet: an update waits while a check runs or its answer is on screen — a notification tap does not', async ({ page }) => {
    // The update reload asks _opsBusy OR the card (operations-app.js); a tap asks _opsBusy and the card's
    // UNSAVED answers only, because it is the reader's own choice and a check saves nothing ("unsaved
    // changes or a save still on its way" was untrue, review 14 Nov 2026). page-contract-parity.test.mjs
    // pins the wiring itself.
    const fx = await alSheetFixture();
    await openAlSheet(page, fx.records);
    expect(await alSheetCardBusy(page), 'nothing checked yet').toBe(false);
    await chooseLeaveFile(page, fx.text);
    await page.evaluate(() => { /** @type {any} */ (window).__E2E.docsHeld = true; });
    await page.locator('#alSheetCheckBtn').click();
    await expect(page.locator('#alSheetFeedback')).toHaveText(CARD_WORDS.checking);
    expect(await alSheetCardBusy(page), 'reading the records — a reload now loses the check').toBe(true);
    expect(await tapIsHeld(page), 'a tap is not held by a check that only reads').toBe(false);
    await page.evaluate(() => { /** @type {any} */ (window).__E2E.docsHeld = false; });
    await expect(page.locator('#alSheetResult')).toBeVisible();
    expect(await alSheetCardBusy(page), 'forty people’s differences on screen — a reload takes them away unsaid').toBe(true);
    expect(await tapIsHeld(page), 'nor by its answer on screen').toBe(false);
    await page.locator('#alSheetClearBtn').click();
    expect(await alSheetCardBusy(page), 'cleared, so an update need wait no longer').toBe(false);
});

test('operations annual leave sheet: the SAME file chosen again is read again', async ({ page }, testInfo) => {
    // An input still holding a file fires no `change` when that file is chosen again, so a corrected
    // copy saved over the old one was never read (review, 14 Nov 2026). Chosen BY PATH, as a person
    // does — a buffer fires `change` every time and hides the fault. Written outside the repository.
    const fx = await alSheetFixture();
    await openAlSheet(page, fx.records);
    const path = join(tmpdir(), `al-sheet-e2e-${process.pid}-${testInfo.workerIndex}-${testInfo.repeatEachIndex}.json`);
    try {
        writeFileSync(path, fx.text);
        await page.locator('#alSheetFileInput').setInputFiles(path);
        await page.locator('#alSheetCheckBtn').click();
        await expect(page.locator('#alSheetFeedback')).toHaveText(checkedWords(2));
        writeFileSync(path, fx.text.replace(`"date":"${fx.dates.missing}"`, `"date":"${fx.dates.appOnly}"`));
        await page.locator('#alSheetFileInput').setInputFiles(path);
        await expect(page.locator('#alSheetResult'), 'a new choice takes the old answer off the screen').toBeHidden();
        await page.locator('#alSheetCheckBtn').click();
        await expect(page.locator('#alSheetFeedback'), 'the edited copy is the one checked').toHaveText(describeRefusal({ code: 'changed-since-made' }));
    } finally {
        rmSync(path, { force: true });
    }
});

test('operations annual leave sheet: a new input takes the old answer away, and two checks draw one answer', async ({ page }) => {
    const fx = await alSheetFixture();
    const old = await alSheetFixture({ savedDaysAgo: LEAVE_FILE_MAX_AGE_DAYS + 9 });
    await openAlSheet(page, fx.records);
    const result = page.locator('#alSheetResult');
    await chooseLeaveFile(page, fx.text);
    await page.locator('#alSheetCheckBtn').click();
    await expect(result).toBeVisible();
    // Checked again: one answer, not two stacked.
    await page.locator('#alSheetCheckBtn').click();
    await expect(page.locator('#alSheetFeedback')).toHaveText(checkedWords(2));
    await expect(result.locator('.al-sheet-summary')).toHaveCount(1);
    // A different file: the first file's answer and status go — it read as the new file's (review, 14 Nov 2026).
    await chooseLeaveFile(page, old.text);
    await expect(result).toBeHidden();
    await expect(page.locator('#alSheetFeedback')).toHaveText('');
    await expect(page.locator('#alSheetClearBtn')).toBeHidden();
    await page.locator('#alSheetCheckBtn').click();
    await expect(result.locator('.al-sheet-warn')).toHaveText(refusalWords('too-old', { maxAge: LEAVE_FILE_MAX_AGE_DAYS }));
    // Typing in the paste box does the same.
    await page.locator('#alSheetPaste').fill('x');
    await expect(result).toBeHidden();
    await expect(page.locator('#alSheetFeedback')).toHaveText('');
    // And a check still reading when a new file is chosen draws NOTHING when its reads land: it was
    // the old file's, and the label already names the new one.
    await page.locator('#alSheetPaste').fill('');
    await chooseLeaveFile(page, fx.text);
    await page.evaluate(() => { /** @type {any} */ (window).__E2E.docsHeld = true; });
    await page.locator('#alSheetCheckBtn').click();
    await expect(page.locator('#alSheetFeedback')).toHaveText(CARD_WORDS.checking);
    await page.locator('#alSheetFileInput').setInputFiles({ name: 'second.leave.json', mimeType: 'application/json', buffer: Buffer.from(old.text) });
    await page.evaluate(() => { /** @type {any} */ (window).__E2E.docsHeld = false; });
    await expect(page.locator('#alSheetCheckBtn'), 'the stale check has settled').toBeEnabled();
    await expect(result, 'the stale check drew nothing').toBeHidden();
    await expect(page.locator('#alSheetFeedback')).toHaveText('');
    await expect(page.locator('#alSheetFileName')).toHaveText('second.leave.json');
});

test('operations annual leave sheet: a slow read that lands after a newer input is dropped', async ({ page }) => {
    // A cloud-backed file on a phone can take seconds. The newest input must win however late the
    // older one's read lands (review, 14 Nov 2026).
    const fx = await alSheetFixture();
    await openAlSheet(page, fx.records);
    // Each slow read counts itself as it LANDS, so the test waits for that, never for a guessed time.
    await page.evaluate(() => {
        const w = /** @type {any} */ (window);
        const read = File.prototype.text;
        w.__slowLanded = 0;
        File.prototype.text = function () {
            if (this.name !== 'slow.leave.json') return read.call(this);
            return read.call(this).then(t => new Promise(r => setTimeout(() => { r(t); w.__slowLanded++; }, 600)));
        };
    });
    const slowLanded = (/** @type {number} */ n) => page.waitForFunction(k => /** @type {any} */ (window).__slowLanded >= k, n);
    const choose = (/** @type {string} */ name, /** @type {string} */ text) => page.locator('#alSheetFileInput')
        .setInputFiles({ name, mimeType: 'application/json', buffer: Buffer.from(text) });
    // A slow file, then text pasted while it is read: the TEXT is what is checked.
    await choose('slow.leave.json', fx.text);
    await page.locator('#alSheetPaste').fill('not a leave file');
    await expect(page.locator('#alSheetFileName')).toHaveText('');
    await slowLanded(1);
    await expect(page.locator('#alSheetFileName'), 'the late read does not bring the file back').toHaveText('');
    await page.locator('#alSheetCheckBtn').click();
    await expect(page.locator('#alSheetFeedback')).toHaveText(describeRefusal({ code: 'not-json' }));
    // A slow bad file, then a fast good one: the GOOD one is checked, under its own name.
    await page.locator('#alSheetPaste').fill('');
    await choose('slow.leave.json', 'not a leave file');
    await choose('leave-2026.leave.json', fx.text);
    await slowLanded(2);
    await expect(page.locator('#alSheetFileName')).toHaveText('leave-2026.leave.json');
    await page.locator('#alSheetCheckBtn').click();
    await expect(page.locator('#alSheetFeedback')).toHaveText(checkedWords(2));
});

test('operations annual leave sheet: a file too large is refused before it is read, and Clear hands focus back', async ({ page }) => {
    const fx = await alSheetFixture();
    await openAlSheet(page, fx.records);
    await page.evaluate(() => {
        const w = /** @type {any} */ (window);
        const read = File.prototype.text;
        w.__reads = 0;
        File.prototype.text = function () { w.__reads++; return read.call(this); };
    });
    await page.locator('#alSheetFileInput').setInputFiles({ name: 'huge.json', mimeType: 'application/json',
        buffer: Buffer.alloc(LEAVE_FILE_MAX_BYTES + 1, 0x20) });
    await expect(page.locator('#alSheetFeedback')).toHaveText(describeRefusal({ code: 'too-large' }));
    await expect(page.locator('#alSheetCheckBtn')).toBeDisabled();
    expect(await page.evaluate(() => /** @type {any} */ (window).__reads), 'never loaded into memory').toBe(0);
    // Clear hides itself; focus goes to the file control, not to the page (review, 14 Nov 2026).
    await chooseLeaveFile(page, fx.text);
    await page.locator('#alSheetCheckBtn').click();
    await page.locator('#alSheetClearBtn').focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('#alSheetClearBtn')).toBeHidden();
    await expect(page.locator('#alSheetFileInput')).toBeFocused();
});

test('operations annual leave sheet: a failed read, and a fault, each say so — never "Checking…" for good', async ({ page }) => {
    const fx = await alSheetFixture();
    await openAlSheet(page, fx.records);
    await chooseLeaveFile(page, fx.text);
    // A read that fails outright (not from the cache).
    await page.evaluate(() => { const e = /** @type {any} */ (window).__E2E; e.docsHeld = true; e.heldFailWith = 'e2e: read failed'; });
    await page.locator('#alSheetCheckBtn').click();
    await expect(page.locator('#alSheetFeedback')).toHaveText(CARD_WORDS.checking);
    await page.evaluate(() => { /** @type {any} */ (window).__E2E.docsHeld = false; });
    await expect(page.locator('#alSheetFeedback')).toHaveText(CARD_WORDS.readFailed);
    await expect(page.locator('#alSheetCheckBtn')).toBeEnabled();
    // A fault inside the check — nothing there is meant to throw.
    await page.evaluate(async () => {
        const e = /** @type {any} */ (window).__E2E; e.heldFailWith = undefined;
        const { teamMembers } = await import('/roster-data.js');
        /** @type {any} */ (teamMembers).find = () => { throw new TypeError('e2e fault'); };
    });
    await page.locator('#alSheetCheckBtn').click();
    await expect(page.locator('#alSheetFeedback')).toHaveText(CARD_WORDS.failed);
    await expect(page.locator('#alSheetResult')).toBeHidden();
    await expect(page.locator('#alSheetCheckBtn')).toBeEnabled();
});

test('operations annual leave sheet: a member who has left since the file was made is not read, and is said to have left', async ({ page }) => {
    const fx = await alSheetFixture({ withLeaver: true });
    const L = /** @type {any} */ (fx.L);
    await openAlSheet(page, fx.records);
    await chooseLeaveFile(page, fx.text);
    await page.locator('#alSheetCheckBtn').click();
    await expect(page.locator('#alSheetFeedback')).toHaveText(checkedWords(2));
    expect(await memberReads(page)).not.toContain(L.name);
    await expect(page.locator('#alSheetResult .al-sheet-list li')).toContainText([notComparedWords({ name: L.name, reason: 'leaver' })]);
});

test('operations annual leave sheet: this device’s own unsent save is read as its own copy', async ({ page }) => {
    // The SDK hands an unsent record over with no server time; read as it came, the older shift on
    // the same day would win it (overrideFromSnapshot). The stub's __pendingWrite is that shape.
    const fx = await alSheetFixture();
    const records = fx.records.map(r => (r.memberName === fx.A.name && r.date === fx.dates.match
        ? { ...r, createdAt: 1_780_000_000_000, __pendingWrite: true } : r));
    records.push({ id: `${fx.A.name}|${fx.dates.match}|shift`, memberName: fx.A.name, date: fx.dates.match, type: 'shift',
        value: '10:00-18:00', note: '', source: 'manual', createdAt: 1_770_000_000_000 });
    await openAlSheet(page, records);
    await chooseLeaveFile(page, fx.text);
    await page.locator('#alSheetCheckBtn').click();
    const a = page.locator('.al-sheet-person').filter({ has: page.locator('.al-sheet-name', { hasText: fx.A.name }) });
    await a.locator('.al-sheet-person-head').click();
    await a.locator('.al-sheet-more > summary').click();
    await expect(a.locator('.al-sheet-day', { hasText: dayLabel(fx.dates.match) })).toHaveClass(/al-sheet-day--match/);
});

test('operations annual leave sheet: leave after the sheet ends is listed, and a file with no save date says so', async ({ page }) => {
    const fx = await alSheetFixture({ savedDaysAgo: null });
    // A day B works, after the sheet's last date (2 January of the year after its own), found as the
    // fixture's days are: never a Sunday or a bank holiday, whose leave counts against no allowance. It
    // was a fixed '2027-01-04' and a search of its own that allowed a Sunday: from 1 January 2027 the
    // day fell inside the sheet, and the search found Sunday 9 January 2028.
    const after = findDay(fx.B, `${fx.year + 1}-01-04`, isTimed);
    expect(after.startsWith(`${fx.year + 1}-01-`), `the case needs a January working day, found ${after}`).toBe(true);
    await openAlSheet(page, [...fx.records, { id: `${fx.B.name}|${after}`, memberName: fx.B.name, date: after, type: 'annual_leave',
        value: 'AL', note: '', source: 'manual', createdAt: 1_770_000_000_000, leaveYear: fx.year }]);
    await chooseLeaveFile(page, fx.text);
    await page.locator('#alSheetCheckBtn').click();
    const result = page.locator('#alSheetResult');
    // A copy of unknown age cannot be saved, and says so once, in the Save's refusal (Phase 2b).
    await expect(result.locator('.al-sheet-warn')).toHaveText(refusalWords('age-unknown', { maxAge: LEAVE_FILE_MAX_AGE_DAYS }));
    await expect(result.locator('#alSheetSaveBtn, .al-sheet-confirm, .al-sheet-answer'), 'a check only').toHaveCount(0);
    const b = result.locator('.al-sheet-person').filter({ has: page.locator('.al-sheet-name', { hasText: fx.B.name }) });
    await expect(b.locator('.al-sheet-chip--beyond')).toHaveText(chipsFor({ beyond: 1 })[0].text);
    await b.locator('.al-sheet-person-head').click();
    await expect(b.locator('.al-sheet-subhead')).toHaveText(beyondHeadWords(fx.year));
    await expect(b.locator('.al-sheet-day--beyond')).toContainText(dayLabel(after));
});

test('operations annual leave sheet: an old copy is flagged, and an allowance that differs is a reason to look on its own', async ({ page }) => {
    const fx = await alSheetFixture({ savedDaysAgo: LEAVE_FILE_MAX_AGE_DAYS + 6, bAllowanceOff: 1 });
    await openAlSheet(page, fx.records);
    await chooseLeaveFile(page, fx.text);
    await page.locator('#alSheetCheckBtn').click();
    const result = page.locator('#alSheetResult');
    // Past the age limit it cannot be saved (decision 4), and the refusal names the age (Phase 2b).
    await expect(result.locator('.al-sheet-warn')).toHaveText(refusalWords('too-old', { maxAge: LEAVE_FILE_MAX_AGE_DAYS }));
    await expect(result.locator('#alSheetSaveBtn, .al-sheet-confirm, .al-sheet-answer'), 'a check only').toHaveCount(0);
    await expect(result.locator('.al-sheet-note').last()).toHaveText(CARD_WORDS.checkOnly);
    await expect(result.locator('.al-sheet-overall')).toHaveText(overallWords(2, 2));
    await expect(result.locator('.al-sheet-totals li').first()).toHaveText(totalsEntries({}, 1)[0].text);
    await expect(result.locator('.al-sheet-heading'), 'nobody agrees now').not.toContainText([CARD_WORDS.agree]);
    // B's only difference is the allowance, and their closed row still says so.
    const b = result.locator('.al-sheet-person').filter({ has: page.locator('.al-sheet-name', { hasText: fx.B.name }) });
    await expect(b.locator('.al-sheet-chip')).toHaveText(chipsFor({}, true).map(c => c.text));
    await b.locator('.al-sheet-person-head').click();
    await expect(b.locator('.al-sheet-explain').first()).toContainText('The sheet allows');
});

// A card that cannot be saved says it is a check only, so leave a Save would remove must not read "The
// Save removes it once you confirm this person" on the same card: there is no Save and nothing to confirm.
test('operations annual leave sheet: on a copy that cannot be saved, leave the sheet lacks is not promised to a Save', async ({ page }) => {
    const fx = await alSheetFixture({ savedDaysAgo: LEAVE_FILE_MAX_AGE_DAYS + 6, appOnlyRemovable: true });
    await openAlSheet(page, fx.records);
    await chooseLeaveFile(page, fx.text);
    await page.locator('#alSheetCheckBtn').click();
    const result = page.locator('#alSheetResult');
    await expect(result.locator('.al-sheet-note').last()).toHaveText(CARD_WORDS.checkOnly);
    const a = personRow(page, fx.A.name);
    await a.locator('.al-sheet-person-head').click();
    const extra = a.locator('.al-sheet-day--app-only', { hasText: dayLabel(fx.dates.appOnly) });
    await expect(extra).toHaveAttribute('data-removal', 'remove');
    await expect(extra.locator('.al-sheet-removal')).toHaveText(REMOVAL_CHECK_ONLY);
});

// …nor is sheet leave over a shift: the row says a Save would ask, and that this copy cannot be saved.
test('operations annual leave sheet: on a copy that cannot be saved, sheet leave over a shift says so and asks nothing', async ({ page }) => {
    const fx = await alSheetFixture({ savedDaysAgo: LEAVE_FILE_MAX_AGE_DAYS + 6 });
    const day = fx.dates.missing;
    await openAlSheet(page, [...fx.records, { id: `upload-${day}`, memberName: fx.A.name, date: day, type: 'shift', value: '06:20-14:20', note: '',
        source: 'roster_import', createdAt: 1_770_000_000_000 }]);
    await chooseLeaveFile(page, fx.text);
    await page.locator('#alSheetCheckBtn').click();
    const a = personRow(page, fx.A.name);
    await a.locator('.al-sheet-person-head').click();
    const row = a.locator('.al-sheet-day--differs', { hasText: dayLabel(day) });
    await expect(row.locator('.al-sheet-app')).toHaveText('The app shows a shift, 06:20–14:20 instead');
    await expect(row.locator('.al-sheet-removal')).toHaveText(ASKED_CHECK_ONLY);
    await expect(row.getByRole('radiogroup')).toHaveCount(0);
    // And the rest day asks nothing either: its line says a Save would ask (30 Nov 2026) — it ended in a question
    // nothing on the screen could answer.
    const rest = a.locator('.al-sheet-day--rest-day', { hasText: dayLabel(fx.dates.restDay) });
    await expect(rest.locator('.al-sheet-app')).toHaveText('Not in the app — a rest day on their pattern');
    await expect(rest.locator('.al-sheet-removal')).toHaveText(SWAP_CHECK_ONLY);
    await expect(rest.getByRole('radiogroup')).toHaveCount(0);
});

// …nor is sheet leave over an absence, for the same reason: the row says so, and asks nothing.
test('operations annual leave sheet: on a copy that cannot be saved, sheet leave over an absence says so and asks nothing', async ({ page }) => {
    const fx = await alSheetFixture({ savedDaysAgo: LEAVE_FILE_MAX_AGE_DAYS + 6 });
    const day = fx.dates.missing;
    await openAlSheet(page, [...fx.records, { id: `absent-${day}`, memberName: fx.A.name, date: day, type: 'sick', value: 'SICK', note: '',
        source: 'manual', createdAt: 1_770_000_000_000 }]);
    await chooseLeaveFile(page, fx.text);
    await page.locator('#alSheetCheckBtn').click();
    const a = personRow(page, fx.A.name);
    await a.locator('.al-sheet-person-head').click();
    const row = a.locator('.al-sheet-day--differs', { hasText: dayLabel(day) });
    await expect(row.locator('.al-sheet-app')).toHaveText('The app shows an absence instead');
    await expect(row.locator('.al-sheet-removal')).toHaveText(ASKED_CHECK_ONLY);
    await expect(row.getByRole('radiogroup')).toHaveCount(0);
});

// …and leave over a swapped or changed day is not asked about there: no answer could be saved.
test('operations annual leave sheet: on a copy that cannot be saved, leave over a swapped day says so and asks nothing', async ({ page }) => {
    const fx = await alSheetFixture({ savedDaysAgo: LEAVE_FILE_MAX_AGE_DAYS + 6, appOnlyRemovable: true });
    await openAlSheet(page, fx.records.map(r => (r.memberName === fx.A.name && r.date === fx.dates.appOnly ? { ...r, replacedType: 'shift' } : r)));
    await chooseLeaveFile(page, fx.text);
    await page.locator('#alSheetCheckBtn').click();
    const a = personRow(page, fx.A.name);
    await a.locator('.al-sheet-person-head').click();
    const extra = a.locator('.al-sheet-day--app-only', { hasText: dayLabel(fx.dates.appOnly) });
    await expect(extra).toHaveAttribute('data-removal', 'replaced');
    await expect(extra.locator('.al-sheet-removal')).toHaveText(REPLACED_CHECK_ONLY);
    await expect(extra.getByRole('radiogroup')).toHaveCount(0);
});

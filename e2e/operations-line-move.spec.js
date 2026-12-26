/**
 * operations-line-move.spec.js — the "Booked leave on a new line" card on Operations (operations-line-move.js), driven
 * through the real page: who it shows, what one person's button writes, what its Undo puts back, and what it says when the
 * server does not answer. Every person is invented (line-move-fixture.js); the page's day is fixed.
 */
import { test, expect, withRosterRows } from './fixtures.js';
import AxeBuilder from '@axe-core/playwright';
import { clickDialogConfirm, collectFatalErrors, crowdedText, scaleText, seedSession, tooWide } from './helpers.js';
import { lineMoveFixture, MOVE_TODAY } from './line-move-fixture.js';
import { MOVE_WORDS as W, KIND_WORDS, tileDates, movingWords, headline, saveWords, savedWords, changedWords, undoneWords, clerksList, allowanceWords } from '../al-line-move-words.js';
import { dayLabel } from '../al-leave-words.js';
import { manualOverrideId } from '../override-id.js';

const fx = lineMoveFixture();
const { both, swapped, settled } = fx;
const NAME = both.member.name;
/** @param {import('@playwright/test').Page} page @param {Record<string, unknown>} [more] */
async function openCard(page, more = {}) {
    await page.clock.setFixedTime(new Date(`${MOVE_TODAY}T09:00:00Z`));
    await withRosterRows(page, fx.rows);
    await page.addInitScript(([rows, extra]) => {
        const w = /** @type {any} */ (window);
        w.__E2E = { ...(w.__E2E || {}), authUser: true, docs: [], writesLand: true, docsByQuery: { overrides: rows, leaveMoves: [] }, ...extra };
    }, [fx.records, more]);
    await page.route(/getAccountSetupGaps|getSignInStats/, route => route.abort('failed'));   // hermetic
    await seedSession(page, 'G. Miller');
    await page.goto('/operations.html');
    await page.locator('#lineMoveChevron').click();
    await expect(page.locator('#lineMoveCheckBtn')).toBeVisible();
}
const person = (/** @type {import('@playwright/test').Page} */ page, /** @type {string} */ name) =>
    page.locator('#lineMoveResult .al-sheet-person', { has: page.locator('.al-sheet-name', { hasText: name }) });
const records = (/** @type {import('@playwright/test').Page} */ page, /** @type {string} */ col) =>
    page.evaluate(c => (/** @type {any} */ (window).__E2E.docsByQuery[c] || []), col);
const busy = (/** @type {import('@playwright/test').Page} */ page) => page.evaluate(async () => {
    const m = await import('/operations-line-move.js');
    return [m.lineMoveBusy(), m.lineMoveUnsaved()];
});

test('operations new line: with nobody moving, the card is not on the page', async ({ page }) => {
    // The 1st of June 2029: past every move the roster holds, so a real one added later cannot fail this.
    await page.clock.setFixedTime(new Date('2029-06-01T09:00:00Z'));
    await page.addInitScript(() => { /** @type {any} */ (window).__E2E = { authUser: true, docs: [] }; });
    await seedSession(page, 'G. Miller');
    await page.goto('/operations.html');
    // The page has made its cards: this trigger is built AFTER this card is decided (operations-app.js), and the card is hidden
    // in the page's own HTML, so asked any sooner it is hidden whoever is moving.
    await expect(page.locator('#rosterTypeTrigger')).toBeAttached();
    await expect(page.locator('#lineMoveCard')).toBeHidden();
});

// A pair of days ("Tue 16 Feb and Wed 17 Feb") ran off the card at Android's largest text (24 Dec 2026).
test('operations new line: at 2× text on a 360px phone every date is on the card', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await openCard(page);
    await page.locator('#lineMoveCheckBtn').click();
    await person(page, NAME).locator('.al-sheet-person-head').click();
    await expect(page.locator('.al-sheet-date').filter({ hasText: ' and ' }).first(), 'premise: a pair of days is listed').toBeVisible();
    expect(await crowdedText(page, '#lineMoveCard'), 'premise: it reads at the normal size').toEqual([]);
    await scaleText(page, 2);
    expect(await crowdedText(page, '#lineMoveCard')).toEqual([]);
});

test('operations new line: one person is put right, the clerks’ list says so, and the Undo puts every day back', async ({ page }) => {
    const errors = collectFatalErrors(page);
    await openCard(page);
    await expect(page.locator('#lineMoveWho')).toHaveText(movingWords([both.move, swapped.move, settled.move]));
    expect(await page.evaluate(() => (/** @type {any} */ (window).__E2E.docReadLog || []).filter((/** @type {any} */ r) => r.collection === 'leaveMoves').length),
        'nothing is read until it is asked for').toBe(0);
    await page.locator('#lineMoveCheckBtn').click();
    await expect(page.locator('.al-sheet-overall')).toHaveText(headline(2, 3));
    await expect(page.locator('#lineMoveCheckBtn')).toHaveText(W.again);
    await expect(page.locator('#lineMoveCard'), 'the heading\'s tile is orange while somebody is waiting').toHaveAttribute('data-found', 'todo');
    expect(await busy(page), 'an answer on screen holds an update, and nothing is unsaved').toEqual([true, false]);

    const a = person(page, NAME);
    await expect(a.locator('.al-sheet-figures')).toHaveText(allowanceWords(both.move));
    await a.locator('.al-sheet-person-head').click();
    const added = both.move.add.map((/** @type {any} */ x) => x.date), removed = both.move.back;
    const tile = (/** @type {string[]} */ dates) => a.locator('.al-sheet-day', { has: page.getByText(tileDates(dates, false), { exact: true }) }).locator('.al-sheet-app');
    await expect(tile(added)).toHaveText(KIND_WORDS.add(2));
    await expect(tile(removed)).toHaveText(KIND_WORDS.back(2));
    await expect(tile(both.move.beside)).toHaveText(KIND_WORDS.beside(both.move.beside.length));
    // Each day wears what it BECOMES (Satin §3.4 rule 3): leave its teal — never the red of a failure — and rest an outline.
    const tileOf = (/** @type {string} */ key) => a.locator(`.al-sheet-day--${key}`).first().evaluate(e => {
        const c = /** @type {CanvasRenderingContext2D} */ (document.createElement('canvas').getContext('2d', { willReadFrequently: true }));
        c.fillStyle = getComputedStyle(e).backgroundColor; c.fillRect(0, 0, 1, 1);
        return [...c.getImageData(0, 0, 1, 1).data];
    });
    const [r, g, b, alpha] = await tileOf('to-leave');
    expect(alpha, 'a day to add is filled').toBe(255);
    expect(Math.min(g, b) - r, `a day to add is teal (${r}, ${g}, ${b})`).toBeGreaterThan(5);
    expect((await tileOf('to-rest'))[3], 'a day given back is outlined and empty, as Rest is').toBe(0);
    const holiday = await a.locator('.al-sheet-subhead').textContent();
    const save = a.locator('.line-move-save');
    await expect(save).toHaveText(saveWords(both.move));
    await save.click();

    const feedback = page.locator('#lineMoveFeedback');
    await expect(feedback).toHaveText(savedWords(NAME, { added, removed }));
    await expect(feedback).toBeFocused();
    await expect(page.locator('.al-sheet-overall')).toHaveText(headline(1, 3));
    const after = await records(page, 'overrides');
    const mine = after.filter((/** @type {any} */ r) => r.memberName === NAME);
    for (const d of added) expect(mine.find((/** @type {any} */ r) => r.date === d)).toMatchObject({ id: manualOverrideId(NAME, d), type: 'annual_leave', value: 'AL', changedBy: 'G. Miller' });
    for (const d of [...removed, ...both.move.beside]) expect(mine.some((/** @type {any} */ r) => r.date === d), `${d} holds nothing`).toBe(false);
    expect(after.filter((/** @type {any} */ r) => r.memberName !== NAME), 'nobody else is touched').toEqual(fx.records.filter(r => r.memberName !== NAME));
    const kept = await records(page, 'leaveMoves');
    expect(kept).toHaveLength(1);
    await expect(page.locator('.line-move-list')).toHaveText(clerksList(kept));

    // Put right: they are in their own closed group, and the days beside the holiday are still named there.
    await page.locator('.al-sheet-group-head', { has: page.getByText(W.done, { exact: true }) }).click();
    await a.locator('.al-sheet-person-head').click();
    await expect(tile(both.move.beside)).toBeVisible();
    await expect(a.locator('.al-sheet-subhead'), 'still the one holiday').toHaveText(String(holiday));
    await expect(a.locator('.al-sheet-figures'), 'nothing left to do, so nothing to compare with').toHaveText(/ left$/);
    await expect(a.locator('.line-move-save'), 'nothing left to press').toHaveCount(0);
    const undo = a.getByRole('button', { name: `${W.undo} for ${NAME}` });
    await undo.click();
    await page.locator('.lb-overlay.open .dialog-btn-cancel').click();
    await expect(page.locator('.lb-overlay.open')).toHaveCount(0);
    expect(await records(page, 'overrides'), 'a cancelled Undo changes nothing').toEqual(after);
    await undo.click();
    await page.locator('.lb-overlay.open .dialog-btn-confirm').click();
    await expect(feedback).toContainText(undoneWords({ undone: added, restored: removed, kept: [] }, NAME)[0]);
    const days = (await records(page, 'overrides')).filter((/** @type {any} */ r) => r.memberName === NAME).map((/** @type {any} */ r) => r.date).sort();
    expect(days, 'the days they had booked, and no others').toEqual(both.records.map(r => r.date).sort());
    await expect(page.locator('.al-sheet-overall')).toHaveText(headline(2, 3));
    await expect(page.locator('.line-move-clerks'), 'nothing to tell the clerks').toHaveCount(0);
    expect(errors).toEqual([]);
});

test('operations new line: leave over a swapped shift is asked about, and goes back only when it is ticked', async ({ page }) => {
    await openCard(page);
    await page.locator('#lineMoveCheckBtn').click();
    const b = person(page, swapped.member.name), day = swapped.move.marked[0];
    await b.locator('.al-sheet-person-head').click();
    const save = b.locator('.line-move-save'), tick = b.getByRole('checkbox', { name: `${W.giveBack}: ${dayLabel(day)}` });
    await expect(tick).not.toBeChecked();
    await expect(save, 'nothing is chosen for the admin: it says what it would leave').toHaveText(`Leave 1 day as it is for ${swapped.member.name}`);
    await tick.check();
    await expect(save).toHaveText(saveWords(swapped.move));
    await expect(b.locator('.al-sheet-figures')).toHaveText(allowanceWords(swapped.move));
    expect(await busy(page), 'a ticked day is unsaved').toEqual([true, true]);
    await tick.uncheck();
    expect(await busy(page)).toEqual([true, false]);
    await tick.check();
    await save.click();
    await expect(page.locator('#lineMoveFeedback')).toHaveText(savedWords(swapped.member.name, { added: [], removed: [day] }));
    expect(await busy(page), 'saved, so nothing is unsaved').toEqual([true, false]);
    expect((await records(page, 'leaveMoves'))[0].removedReplaced, 'and the Undo knows it was a swap').toEqual([`${swapped.member.name}|${day}|shift`]);
});

test('operations new line: a day can be left as it is, is not asked about again, and the Undo brings it back', async ({ page }) => {
    await openCard(page);
    await page.locator('#lineMoveCheckBtn').click();
    const a = person(page, NAME), add = both.move.add.map((/** @type {any} */ x) => x.date), feedback = page.locator('#lineMoveFeedback');
    const box = (/** @type {string} */ d) => a.getByRole('checkbox', { name: `${W.addDay} ${tileDates([d], false)}`, exact: true });
    const figures = a.locator('.al-sheet-figures'), save = a.locator('.line-move-save');
    await a.locator('.al-sheet-person-head').click();
    for (const d of add) await expect(box(d), 'a holiday stays whole unless they say so').toBeChecked();
    await box(add[0]).uncheck();
    await expect(save).toHaveText('Add 1 day, give back 2 days and leave 1 day as it is');
    await expect(save).toHaveAccessibleName(`Add 1 day, give back 2 days and leave 1 day as it is for ${NAME}`);
    await expect(figures).not.toHaveText(allowanceWords(both.move));
    expect(await busy(page), 'an unticked day is unsaved').toEqual([true, true]);
    await save.click();
    await expect(feedback).toHaveText(savedWords(NAME, { added: [add[1]], removed: both.move.back, left: [add[0]] }));
    expect((await records(page, 'overrides')).some((/** @type {any} */ r) => r.memberName === NAME && r.date === add[0]), 'no leave on it').toBe(false);
    await expect(page.locator('.al-sheet-overall'), 'and they are finished').toHaveText(headline(1, 3));
    await page.locator('#lineMoveCheckBtn').click();
    await expect(page.locator('.al-sheet-overall'), 'checked again, it is not asked again').toHaveText(headline(1, 3));
    await page.locator('.al-sheet-group-head', { has: page.getByText(W.done, { exact: true }) }).click();
    await a.locator('.al-sheet-person-head').click();
    await expect(a.locator('.al-sheet-app', { hasText: KIND_WORDS.left(1) })).toBeVisible();
    await a.locator('.line-move-undo').click();
    await clickDialogConfirm(page);
    await expect(feedback).toContainText('1 day to look at again');
    await expect(page.locator('.al-sheet-overall')).toHaveText(headline(2, 3));

    // Somebody whose only day is one to ask about can be finished too, with nothing changed.
    const b = person(page, swapped.member.name), leave = JSON.stringify(await records(page, 'overrides'));
    await b.locator('.al-sheet-person-head').click();
    await b.locator('.line-move-save').click();
    await expect(feedback).toHaveText(savedWords(swapped.member.name, { added: [], removed: [], left: swapped.move.marked }));
    expect(JSON.stringify(await records(page, 'overrides'))).toBe(leave);
    await expect(page.locator('.al-sheet-overall')).toHaveText(headline(1, 3));
});

test('operations new line: a day changed since the check stops the save, and the list is drawn from what is there now', async ({ page }) => {
    await openCard(page);
    await page.locator('#lineMoveCheckBtn').click();
    const a = person(page, NAME), day = both.move.back[0];
    await a.locator('.al-sheet-person-head').click();
    await page.evaluate(d => { const q = /** @type {any} */ (window).__E2E.docsByQuery; q.overrides = q.overrides.filter((/** @type {any} */ r) => r.date !== d); }, day);
    await a.locator('.line-move-save').click();
    const feedback = page.locator('#lineMoveFeedback');
    await expect(feedback).toHaveText(changedWords(NAME, [day]));
    await expect(feedback).toHaveClass(/huddle-feedback--err/);
    expect(await records(page, 'leaveMoves')).toEqual([]);
    await a.locator('.al-sheet-person-head').click();
    await expect(a.locator('.al-sheet-day--to-rest .al-sheet-date'), 'the cancelled day has gone from the list')
        .toHaveText(tileDates(both.move.back.slice(1), false));
});

// A REFUSED SAVE KEEPS THE ANSWERS (24-hour check, 23 Dec 2026). They were cleared with the list, so the button went from "leave
// 1 day as it is" to adding it, and pressing Save again booked leave on a day the person means to work.
test('operations new line: a save refused because a day changed keeps what was unticked and ticked', async ({ page }) => {
    await openCard(page);
    await page.locator('#lineMoveCheckBtn').click();
    const a = person(page, NAME), day = both.move.back[1], keep = both.move.add[0].date;   // the last one: the holiday around `keep` stands
    const box = a.getByRole('checkbox', { name: `${W.addDay} ${tileDates([keep], false)}`, exact: true });
    await a.locator('.al-sheet-person-head').click();
    await box.uncheck();
    await page.evaluate(d => { const q = /** @type {any} */ (window).__E2E.docsByQuery; q.overrides = q.overrides.filter((/** @type {any} */ r) => r.date !== d); }, day);
    await a.locator('.line-move-save').click();
    await expect(page.locator('#lineMoveFeedback')).toHaveText(changedWords(NAME, [day]));
    await a.locator('.al-sheet-person-head').click();
    await expect(box, 'still the day they mean to work').not.toBeChecked();
    await expect(a.locator('.line-move-save')).toHaveText('Add 1 day, give back 1 day and leave 1 day as it is');
    expect(await busy(page)).toEqual([true, true]);
});

// "CHECK AGAIN" KEEPS THEM TOO (outside review of v30.70): it built the list afresh, every day ticked, and the next Save
// booked leave on a day the person means to work.
test('operations new line: Check again keeps what was unticked, and the save leaves that day alone', async ({ page }) => {
    await openCard(page);
    const check = page.locator('#lineMoveCheckBtn'), a = person(page, NAME), [keep, book] = both.move.add.map((/** @type {any} */ x) => x.date);
    const box = a.getByRole('checkbox', { name: `${W.addDay} ${tileDates([keep], false)}`, exact: true });
    await check.click();
    await a.locator('.al-sheet-person-head').click();
    await box.uncheck();
    await check.click();
    await expect(a, 'the list was drawn afresh').not.toHaveAttribute('open', /.*/);
    await a.locator('.al-sheet-person-head').click();
    await expect(box).not.toBeChecked();
    expect(await busy(page)).toEqual([true, true]);
    await a.locator('.line-move-save').click();
    await expect(page.locator('#lineMoveFeedback')).toHaveText(savedWords(NAME, { added: [book], removed: both.move.back, left: [keep] }));
    const leave = (await records(page, 'overrides')).filter((/** @type {any} */ r) => r.memberName === NAME).map((/** @type {any} */ r) => r.date);
    expect(leave).toContain(book);
    expect(leave, 'no leave on the day they mean to work').not.toContain(keep);
    expect(await busy(page)).toEqual([true, false]);
});

// A record from before "left" was kept (the first day of the card) answered its swapped day by saying nothing. The person is
// finished — but a box that is drawn can be ticked, so it has its button too.
test('operations new line: a swapped day under an older confirmation can still be given back', async ({ page }) => {
    const older = { id: 'old1', memberName: swapped.member.name, moveFrom: swapped.move.from, savedBy: 'G. Miller', appVersion: '30.59', added: ['x|2030-01-01'], removed: [], removedReplaced: [], removedYears: [] };
    await openCard(page);
    await page.evaluate(r => { /** @type {any} */ (window).__E2E.docsByQuery.leaveMoves = [r]; }, older);
    await page.locator('#lineMoveCheckBtn').click();
    await page.locator('.al-sheet-group-head', { has: page.getByText(W.done, { exact: true }) }).click();
    const b = person(page, swapped.member.name);
    await b.locator('.al-sheet-person-head').click();
    await b.getByRole('checkbox').first().check();
    await expect(b.locator('.line-move-save')).toHaveText(/^Give back 1 day/);
});

test('operations new line: no answer is never "nothing to do", and a lost answer is not called a failure', async ({ page }) => {
    await openCard(page, { failGetDocsByQuery: { leaveMoves: true } });
    const feedback = page.locator('#lineMoveFeedback');
    await page.locator('#lineMoveCheckBtn').click();
    await expect(feedback).toHaveText(W.readFailed);
    await expect(page.locator('#lineMoveResult')).toBeHidden();
    await page.evaluate(() => { const e = /** @type {any} */ (window).__E2E; e.failGetDocsByQuery = {}; e.docsFromCache = true; });
    await page.locator('#lineMoveCheckBtn').click();
    await expect(feedback, 'the cache’s answer is refused').toHaveText(W.offline);
    await page.evaluate(() => { const e = /** @type {any} */ (window).__E2E; e.docsFromCache = false; });
    await page.locator('#lineMoveCheckBtn').click();
    const a = person(page, NAME);
    await a.locator('.al-sheet-person-head').click();
    await page.evaluate(() => { /** @type {any} */ (window).__E2E.txLoseAnswer = true; });
    await a.locator('.line-move-save').click();
    // The write landed and its answer did not: the list shows them put right, and the words must not say it failed — read
    // once the list is redrawn, because until then the line still says "Saving".
    await expect(page.locator('.al-sheet-overall')).toHaveText(headline(1, 3));
    await expect(feedback).not.toContainText('Nothing was saved');
    expect(await records(page, 'leaveMoves')).toHaveLength(1);
});

test('operations new line: an Undo that cannot read first says it was not done, and a failed check keeps the answers', async ({ page }) => {
    await openCard(page);
    const feedback = page.locator('#lineMoveFeedback'), check = page.locator('#lineMoveCheckBtn');
    await check.click();
    const b = person(page, swapped.member.name), day = swapped.move.marked[0];
    await b.locator('.al-sheet-person-head').click();
    await b.getByRole('checkbox', { name: `${W.giveBack}: ${dayLabel(day)}` }).check();
    expect(await busy(page)).toEqual([true, true]);
    const failing = (/** @type {boolean} */ on) => page.evaluate(f => { /** @type {any} */ (window).__E2E.failGetDocsByQuery = f ? { overrides: true } : {}; }, on);
    await failing(true);
    await check.click();
    await expect(feedback).toHaveText(W.readFailed);
    expect(await busy(page), 'the answer is held for the next check, and is still unsaved').toEqual([true, true]);
    await failing(false);
    await check.click();
    await b.locator('.al-sheet-person-head').click();
    await expect(b.getByRole('checkbox', { name: `${W.giveBack}: ${dayLabel(day)}` })).toBeChecked();
    const a = person(page, NAME);
    await a.locator('.al-sheet-person-head').click();
    await a.locator('.line-move-save').click();
    await expect(feedback).toHaveClass(/huddle-feedback--ok/);
    await page.locator('.al-sheet-group-head').filter({ hasText: new RegExp(`^${W.done}`) }).click();
    await a.locator('.al-sheet-person-head').click();
    await a.locator('.line-move-undo').click();
    await failing(true);
    await clickDialogConfirm(page);
    await expect(feedback).toContainText(W.undoUnread);
    await expect(feedback).not.toContainText(W.readFailed);
    expect((await records(page, 'leaveMoves'))[0].undoneAt, 'nothing was undone').toBeUndefined();
});

test('operations new line: the list reads on a small phone and passes the accessibility check', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 800 });
    await openCard(page);
    await page.locator('#lineMoveCheckBtn').click();
    await person(page, NAME).locator('.al-sheet-person-head').click();
    await person(page, swapped.member.name).locator('.al-sheet-person-head').click();
    expect(await tooWide(page)).toEqual([]);
    const { violations } = await new AxeBuilder({ page }).include('#lineMoveCard').analyze();
    expect(violations.map(v => `${v.id}: ${v.nodes.map(n => n.target).join(' ')}`)).toEqual([]);
});

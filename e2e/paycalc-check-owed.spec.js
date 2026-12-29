// @ts-check
/**
 * paycalc-check-owed.spec.js — what the payslip check REMEMBERS (paycalc-check-owed.js), through real taps from one payslip to the next.
 *
 *  · AN EARLIER PAYSLIP'S HOURS: asked about on the next one, by which of two figures is theirs, each worked out here a second way; then kept, said on both
 *    payslips, asked again where they are not there, and gone everywhere once they are.
 *  · THE ESTIMATE NEVER MOVES for them: they stay on the payslip they were worked on.
 *  · “It wasn’t short after all” puts that payslip right, and Undo puts it back. A premium missing in January is looked for in February.
 * The rules and the words are paycalc-check-owed.test.mjs's; the taps no browser can be made to do on cue, paycalc-check-card.test.mjs's. An invented member.
 */
import { test, expect } from './fixtures.js';
import { collectFatalErrors } from './helpers.js';
import { openInvented, savedHours, variedPayslips, walkCheck, openCheck, checkFigure, poundsOf, payPageReady, YTD_18_DEC, YTD_15_JAN } from './paycalc-helpers.js';

const ME = 'C. Checkexample';
const RDW = { id: 'o1', memberName: ME, date: '2026-12-03', type: 'rdw', value: '07:00-15:00', source: 'manual' };
/** January's own premium on record, so its page asks about nothing else first. */
const PAID = { hpp_actual_2025_26: '240.00', hpp_inc_2025_26: '1' };
/** The 18 December payslip said to be short of `ask`, its hours otherwise the page's. @param {string} ask @param {Record<string, unknown>} [o] */
const december = (ask, o = {}) => savedHours({ satH: 0, otH: 2, otM: 30, rdwH: 8, askAbout: ask, ...o });
/** @param {import('@playwright/test').Page} page @param {{ p59?: string, own?: Record<string, unknown>, seed?: Record<string, string>, ytd?: Record<string, string>, clock?: string, payday?: string }} [o] */
async function openJanuary(page, { p59 = december('hours rdw:0'), own = {}, seed = PAID, ytd = YTD_15_JAN, clock = '2027-01-16T09:00:00Z', payday = '2027-01-15' } = {}) {
    const pc = await openInvented(page, { name: ME, clock, payday, docs: [RDW], seed: { p59, p60: savedHours({ satH: 0, otH: 6, otM: 30, rdwH: 0, ...own }), ...ytd, ...seed } });
    const stored = (/** @type {number} */ num) => page.evaluate(k => JSON.parse(localStorage.getItem(k) ?? 'null'), `${pc}p${num}`);
    return { pc, stored, net: async () => poundsOf(await page.locator('#netDisplay').textContent()) };
}
const check = (/** @type {import('@playwright/test').Page} */ page) => page.locator('#payCheck');
const hint = (/** @type {import('@playwright/test').Page} */ page) => page.locator('#payCheckHint');
/** The £ one of the two answers names. @param {import('@playwright/test').Page} page @param {'all'|'none'} which */
const offered = async (page, which) => poundsOf(await page.locator(`#payCheck [data-do="owed-${which}"]`).evaluate(b => b.firstChild?.textContent ?? ''));

test('paycalc: hours December was short of are asked about on January’s payslip — put right, both say so, and neither estimate moves', async ({ page }) => {
    const errors = collectFatalErrors(page);
    // December, walked for real: a rest day worked that is not on it.
    const { pc, stored, net } = await openJanuary(page, { p59: december('').replace('"askAbout":""', '"askAbout":null'), clock: '2026-12-19T09:00:00Z', payday: '2026-12-18', ytd: YTD_18_DEC });
    await walkCheck(page, 'DDSSSS D none mine S');
    await expect(hint(page)).toHaveText('Ask Resources or your manager about Rest Day Working');
    const dec = await stored(59);
    await expect(check(page).locator('.pck-tile--ask'), 'too late for this one’s Friday').toContainText('it should be put right on your next one, 15 January. This check will ask you about it then.');
    // January's, three days before it pays: the card says what this payslip is wanted for.
    await page.clock.setFixedTime(new Date('2027-01-12T09:00:00Z'));
    await page.evaluate(o => { for (const [k, v] of Object.entries(o)) localStorage.setItem(k, v); }, Object.fromEntries(Object.entries(YTD_15_JAN).map(([k, v]) => [pc + k, v])));   // December's own Year to Date figures, copied across
    await page.goto('/paycalc.html?payday=2027-01-15');
    await expect(hint(page)).toHaveText('Got this payslip? See if it has the Rest Day Working missing from 18 December');
    await expect(check(page)).toHaveAttribute('data-state', 'todo');
    const janNet = await net();
    await openCheck(page);
    await expect(check(page).locator('.pck-had .pck-chip')).toHaveText(['Rest Day Working 8h']);
    await expect(check(page).locator('.pck-tile'), 'a month on: which payslip, that they said so, and the day').toContainText(/When you checked your 18\sDecember payslip, it was short of:.*You worked it on Thu\s3\sDec\./);
    expect(await offered(page, 'none'), 'without them it is the page’s own estimate').toBe(janNet);
    // The other figure, worked out by the page itself: the same payslip with eight more hours of rest days on it.
    const all = await offered(page, 'all');
    await page.locator('#rdwH').fill('8');
    expect(await net()).toBe(all);
    await page.locator('#rdwH').fill('0');
    await walkCheck(page, 'owed-all');
    await expect(check(page).locator('.pck-tile--ok')).toContainText('The 8h of Rest Day Working missing from your 18 December payslip is on this one.');
    await expect(check(page).locator('.pck-tile--ok'), 'what a screen reader hears next').toBeFocused();
    await expect(check(page)).toContainText(`It pays £${(all - janNet).toFixed(2)} more than this page’s estimate`);
    await expect(hint(page)).toHaveText('✓ It matches');
    expect(await net(), 'the hours stay on the payslip they were worked on').toBe(janNet);
    expect(await stored(60)).toMatchObject({ rdwH: 0, askAbout: '2026-12-18/rdw:480', matched: `bank:${all.toFixed(2)}` });
    // Back on December's: it has been answered there, and its own hours are as they were.
    await page.locator('#prevBtn').click();
    await expect(hint(page)).toHaveText('✓ Put right on your 15 January payslip');
    await expect(check(page)).toHaveAttribute('data-state', 'ok');
    await openCheck(page);
    await expect(check(page).locator('.pck-tile')).toHaveCount(1);
    await expect(check(page).locator('.pck-tile--ok')).toContainText('The missing 8h of Rest Day Working is on your 15 January payslip.');
    expect(await stored(59)).toEqual(dec);
    // A page opened afresh reads all of it back.
    await page.goto('/paycalc.html?payday=2027-01-15');
    await expect(hint(page)).toHaveText('✓ It matches');
    expect(errors).toHaveLength(0);
});

test('paycalc: not on January’s either — the note says which day they were worked, February asks again, and once it has them January has nothing to ask', async ({ page }) => {
    const errors = collectFatalErrors(page), { stored } = await openJanuary(page, { seed: { ...PAID, p61: savedHours({ satH: 0, otH: 0, otM: 0, rdwH: 0 }) } });
    await walkCheck(page, 'owed-none');
    await expect(page.locator('#payCheckNote')).toHaveText('Hello. I’ve checked my 15 January payslip, and it doesn’t put my 18 December one right. That one shows nothing for RDW 1.25, and I worked 8h of Rest Day Working (Thu 3 Dec). Could you look into it, please?');
    await expect(page.locator('#payCheckNote')).not.toContainText('£');
    await expect(check(page).locator('.pck-tile--ask'), 'the calendar’s day came after the note was drawn: the reader is still on it').toBeFocused();
    await expect(check(page).locator('.pck-tile--ask')).toContainText('The 8h missing from your 18 December payslip isn’t on this one either. The rest of it matches.');
    await expect(check(page).locator('.pck-tile--ok'), 'still short, it is no all-clear').toHaveCount(0);
    await expect(check(page)).toContainText('your next one, 12 February.');
    expect((await stored(60)).askAbout).toBe('2026-12-18/rdw:0');
    // The week after, from February's page: still to be asked about, and one tap from the note.
    await page.locator('#nextBtn').click();
    await expect(page.locator('#payCheckChip')).toHaveText('15 Jan');
    await expect(hint(page)).toHaveText('Ask Resources or your manager about Rest Day Working');
    await page.clock.setFixedTime(new Date('2027-02-13T09:00:00Z'));
    await page.goto('/paycalc.html?payday=2027-02-12');
    await expect(hint(page)).toHaveText('Got this payslip? See if it has the Rest Day Working missing from 18 December');
    await walkCheck(page, (await page.locator('#payCheck [data-do="owed-all"]').count()) ? 'owed-all' : 'S');
    await expect(check(page)).toContainText('It’s been put right');
    await page.locator('#prevBtn').click();
    await expect(hint(page), 'February has them').toHaveText('✓ It matches');
    await page.locator('#prevBtn').click();
    await expect(hint(page)).toHaveText('✓ Put right on your 12 February payslip');
    expect(errors).toHaveLength(0);
});

test('paycalc: a payslip in between that nobody checked is where they are sent before anybody is asked', async ({ page }) => {
    await openJanuary(page, { clock: '2027-02-13T09:00:00Z', payday: '2027-02-12' });
    await walkCheck(page, 'owed-none');
    await expect(check(page)).toContainText('It could be on your 15 January payslip, which hasn’t been checked here. Look there before you ask.');
    await walkCheck(page, 'unseen');
    await expect(check(page).locator('.pck-had .pck-chip'), 'and there it is asked about').toHaveText(['Rest Day Working 8h']);
    await expect(page.locator('#payCheckChip')).toHaveText('15 Jan');
});

test('paycalc: neither figure — the line is looked for by its own £, and the check goes on to the rest of the payslip with it counted', async ({ page }) => {
    const errors = collectFatalErrors(page), { stored } = await openJanuary(page);
    await openCheck(page);
    const all = await offered(page, 'all'), none = await offered(page, 'none');
    await walkCheck(page, 'neither');
    await expect(check(page)).toContainText('Then look for the missing hours on this one.');
    await expect(check(page).locator('.pck-line--now[data-line="rdw"] .pck-chip')).toHaveText('8h from 18 December');
    // Eight hours at time and a quarter, at the rate on the page.
    const line = poundsOf(await check(page).locator('.pck-line--now .pck-amt').textContent());
    expect(line).toBeGreaterThan(all - none);
    await expect(check(page).locator('.pck-line--now [data-do="there"]'), 'the focus goes with the question').toBeFocused();
    await walkCheck(page, 'there D');
    await expect(check(page), 'the bank’s figure they have turned down is not asked again').not.toContainText('Is this the same on yours now?');
    expect(await checkFigure(page, 'RDW 1.25'), 'the late hours are in the line’s own £').toBe(line);
    // Its hours line says less: only some of them came.
    await page.locator('#payCheck [data-open="rdw"]').click();
    await walkCheck(page, 'D =5');
    await expect(check(page).locator('.pck-which')).toHaveText(/5h/);
    await walkCheck(page, 'some');
    expect((await stored(60)).askAbout).toBe('hours 2026-12-18/rdw:300');
    await expect(check(page)).toContainText('Only 5h of the missing Rest Day Working is counted now');
    await walkCheck(page, 'S');
    await expect(check(page).locator('.pck-tile--ask')).toContainText('3h is still missing from your 18 December payslip.');
    await expect(check(page).locator('.pck-tile--ask')).toContainText('5h of the 8h of Rest Day Working missing from your 18 December payslip is on this one.');
    await expect(page.locator('#payCheckNote')).toContainText('and I worked 8h of Rest Day Working (Thu 3 Dec): 5h has been paid since, so 3h is still missing. Could you');
    expect(errors).toHaveLength(0);
});

test('paycalc: it wasn’t short after all — December’s hours become what it printed, the calendar is said to disagree, and Undo puts them back', async ({ page }) => {
    const errors = collectFatalErrors(page), { stored } = await openJanuary(page), was = await stored(59);
    await walkCheck(page, 'owed-none');
    await expect(page.locator('#payCheckNote'), 'premise: December’s calendar is in hand').toContainText('Thu 3 Dec');
    await walkCheck(page, 'restart wasnt');
    await expect(check(page)).toContainText('Rest Day Working on your 18 December payslip is now none, not 8h. Your calendar still has the old hours, so put them right with Change a Shift. Undo');
    await expect(page.locator('#payCheck .pck-line--now .pck-name'), 'January’s check is its own now').toHaveText('Credited to Bank');
    expect(await stored(59)).toMatchObject({ rdwH: 0, rdwM: 0, otH: 2, otM: 30, askAbout: null });
    await walkCheck(page, 'undo');
    expect(await stored(59)).toEqual(was);
    await expect(check(page)).toContainText('Was this put right?');
    await walkCheck(page, 'wasnt S');
    await expect(hint(page)).toHaveText('✓ It matches');
    expect(errors).toHaveLength(0);
});

test('paycalc: December put right by hand, or cleared, takes January’s answer about it with it', async ({ page }) => {
    const { stored } = await openJanuary(page);
    await walkCheck(page, 'owed-none');
    await page.locator('#prevBtn').click();
    await page.locator('#rdwH').fill('0');
    await page.locator('#nextBtn').click();
    await expect(hint(page)).toHaveText('✓ It matches');
    await openCheck(page);
    await expect(page.locator('#payCheckNote')).toHaveCount(0);
    await walkCheck(page, 'restart');
    expect((await stored(60)).askAbout).toBeNull();
    await expect(check(page)).not.toContainText('put right');
});

test('paycalc: “It’s not there”, and then 5h of it is — asked whether it is December’s, counted as that, and the note never calls it a mystery', async ({ page }) => {
    const { stored, net } = await openJanuary(page, { own: { satH: 8, rdwH: 0 } }), own = await net();
    await walkCheck(page, 'neither notthere D');
    while (!await page.locator('#payCheck [data-extra="rdw"]').count()) await walkCheck(page, 'S');
    await walkCheck(page, '+rdw =5');
    await expect(check(page).locator('.pck-which')).toContainText(/Is the extra 5h from your 18\sDecember payslip\? It was short of 8h\./);
    await walkCheck(page, 'some S');
    expect((await stored(60)), 'the page’s own hours are as they were').toMatchObject({ rdwH: 0, askAbout: 'hours 2026-12-18/rdw:300' });
    expect(await net()).toBe(own);
    await expect(page.locator('#payCheckNote')).toContainText('and I worked 8h of Rest Day Working (Thu 3 Dec): 5h has been paid since, so 3h is still missing.');
    await expect(page.locator('#payCheckNote')).not.toContainText('no Rest Day Working');
});

test('paycalc: with no Year to Date figures the two figures are the pay before tax’s, and the end is that much of a match', async ({ page }) => {
    await openJanuary(page, { ytd: {} });
    await openCheck(page);
    await expect(check(page)).toContainText('Which of these is Pay And Allowance Totals on this one?');
    await expect(check(page)).toContainText('A few pence out is normal rounding.');
    await walkCheck(page, 'owed-all');
    await expect(check(page).locator('.pck-tile--ok')).toContainText('The 8h of Rest Day Working missing from your 18 December payslip is on this one.');
    await expect(hint(page)).toHaveText('✓ Your pay before tax matches');
});

test('paycalc: January’s premium that was not there is looked for on February’s by its own £, and January says where it was put right', async ({ page }) => {
    const errors = collectFatalErrors(page), { pc, stored } = await openJanuary(page, { p59: savedHours(), clock: '2027-02-13T09:00:00Z', payday: '2027-02-12',
        own: { askAbout: 'hours hpp:0' }, seed: { ...variedPayslips(37, 49), p61: savedHours({ satH: 0, otH: 0, otM: 0, rdwH: 0 }) } });
    await expect(hint(page)).toHaveText('Got this payslip? See if it has the Holiday Pay Premium missing from 15 January');
    await openCheck(page);
    await expect(check(page)).toContainText('It wasn’t on your 15 January payslip when you checked it. If it’s on this one, what does it say?');
    await walkCheck(page, '=240 premium');
    await expect(check(page)).toContainText('Your Holiday Pay Premium is £240.00. Undo');
    await walkCheck(page, 'S');
    await expect(check(page).locator('.pck-tile--ok')).toContainText('The Holiday Pay Premium missing from your 15 January payslip is on this one: £240.00.');
    expect((await stored(61)).askAbout).toBe('2027-01-15/hpp:24000');
    expect(await page.evaluate(k => localStorage.getItem(k), `${pc}hpp_actual_2025_26`), 'the page’s own record of it is January’s card’s').toBeNull();
    await page.locator('#prevBtn').click();
    await expect(hint(page)).toHaveText('✓ Put right on your 12 February payslip');
    expect(errors).toHaveLength(0);
});

test('paycalc: two kinds of work from two payslips are asked about together, each named with its own, and fit a small phone', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await openJanuary(page, { p59: december('hours ot:0'), seed: { ...PAID, p58: savedHours({ satH: 0, otH: 0, otM: 0, rdwH: 8, askAbout: 'hours rdw:0' }) } });
    await walkCheck(page, '');
    await expect(check(page).locator('.pck-had .pck-chip')).toHaveText(['Rest Day Working 8h, 20 November', 'Overtime 2h 30m, 18 December']);
    await expect(check(page)).toContainText('All put right');
    await expect(check(page).locator('[data-do="wasnt"]'), 'which of them was right is asked one at a time').toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 'nothing sideways').toBeLessThanOrEqual(0);
    await walkCheck(page, 'neither there');
    await expect(check(page).locator('.pck-line--now .pck-chip'), 'then the next').toHaveText('2h 30m from 18 December');
    await walkCheck(page, 'notthere');
    await expect(check(page).locator('.pck-line--now'), 'and then the check goes on').toHaveCount(1);
});

// THE AUDIT, 29 DEC 2026, on the real page. Each of the five below was found by reading the card and shown in a browser before it was put right: what a tap wrote
// to the EARLIER payslip's record, and three rules for a line that carries hours from one. The unit tests hold each rule; these hold the wiring to what is saved.
/** To the rest days' line, the ones before it the same. @param {import('@playwright/test').Page} page */
const toRestDays = async page => { for (let i = 0; i < 9 && await check(page).locator('.pck-line--now[data-line="rdw"]').count() === 0; i++) await walkCheck(page, 'S'); };
/** Another payslip's page, drawn. @param {import('@playwright/test').Page} page @param {'#prevBtn'|'#nextBtn'} arrow */
const turnTo = async (page, arrow) => { await page.locator(arrow).click(); await payPageReady(page); };

test('paycalc: “It wasn’t short after all” and its Undo, with a look at that payslip in between — the Undo is still there, puts back the hours AND what was to be asked, a tap there keeps it, and this payslip asks again', async ({ page }) => {
    const errors = collectFatalErrors(page), { stored } = await openJanuary(page, { p59: december('hours rdw:300') });
    await walkCheck(page, 'wasnt');
    expect(await stored(59), '18 December now holds what its payslip showed').toMatchObject({ rdwH: 5 });
    expect((await stored(59)).askAbout ?? '', 'and nothing to ask about').toBe('');
    await turnTo(page, '#prevBtn');
    await expect(hint(page)).toHaveText('Got this payslip? See if it matches');
    await turnTo(page, '#nextBtn');
    await walkCheck(page, 'undo');
    await expect(page.locator('#payCheckSay')).toHaveText('Undone');
    expect(await stored(59)).toMatchObject({ rdwH: 8, askAbout: 'hours rdw:300' });
    await turnTo(page, '#prevBtn');
    await expect(hint(page)).toHaveText('Ask Resources or your manager about Rest Day Working');
    // A tap that only looks again (Different, and the other kind of payslip) wiped what was to be asked. It is kept, in that payslip's words.
    await walkCheck(page, 'D plain');
    expect(await stored(59)).toMatchObject({ rdwH: 8, askAbout: 'plain rdw:300' });
    await turnTo(page, '#nextBtn');
    await expect(hint(page)).toHaveText('Got this payslip? See if it has the Rest Day Working missing from 18 December');
    expect(errors, `fatal errors: ${errors.join(', ')}`).toHaveLength(0);
});

test('paycalc: once that payslip has been changed again, the Undo is withdrawn — it could only say “Undone” over hours it had not put back', async ({ page }) => {
    const { stored } = await openJanuary(page, { p59: december('hours rdw:300') });
    await walkCheck(page, 'wasnt');
    await expect(check(page).locator('[data-do="undo"]'), 'premise: offered').toHaveCount(1);
    await turnTo(page, '#prevBtn');
    await page.locator('#otH').fill('1'); await page.locator('#otH').blur();
    await expect.poll(async () => (await stored(59)).otH, 'premise: 18 December is changed by hand, and saved').toBe(1);
    const changed = await stored(59);
    await turnTo(page, '#nextBtn'); await openCheck(page);
    await expect(check(page).locator('.pck-line--now'), 'the check is drawn, on its question').toHaveCount(1);
    await expect(check(page).locator('[data-do="undo"]')).toHaveCount(0);
    await expect(check(page), 'and the note it stood beside is gone with it').not.toContainText('Rest Day Working on your 18 December payslip is now');
    expect(await stored(59), '18 December is as they left it').toEqual(changed);
});

test('paycalc: one line 8h short on one payslip and 4h over on another, and this one puts both right — each is kept as its own, the end says so, and both earlier payslips say where', async ({ page }) => {
    const { stored } = await openJanuary(page, { p59: december('hours rdw:720'), own: { rdwH: 8 }, seed: { ...PAID, p58: savedHours({ satH: 0, otH: 2, otM: 30, rdwH: 8, askAbout: 'hours rdw:0' }) } });
    await expect(hint(page)).toHaveText('Got this payslip? See if it puts your 20 November and 18 December ones right');
    await walkCheck(page, '');
    await expect(check(page)).toContainText('Rest Day Working 8h short, 20 November');
    await expect(check(page)).toContainText('Rest Day Working 4h too many, 18 December');
    await walkCheck(page, 'neither notthere notthere DD'); await toRestDays(page);
    await walkCheck(page, 'D =12');
    await expect(page.locator('#payCheckWhich')).toContainText('Is the extra 4h from your earlier payslips? They were short of 4h.');
    await walkCheck(page, 'some');
    // Shared out oldest first, the 4h went to November alone and December's stayed "not there": the card said "All 4h … is counted now" and the end still said to ask.
    expect((await stored(60)).askAbout, 'the 8h that was missing, and the 4h taken back').toBe('hours 2026-11-20/rdw:480 2026-12-18/rdw:-240');
    await expect(check(page)).toContainText('All 4h of the missing Rest Day Working is counted now.');
    await walkCheck(page, 'S');
    await expect(check(page)).toContainText('The 8h of Rest Day Working missing from your 20 November payslip is on this one. The extra 4h of Rest Day Working from your 18 December payslip has been taken back on this one.');
    await expect(hint(page)).toHaveText('✓ It matches');
    for (const payslip of ['18 December', '20 November']) { await turnTo(page, '#prevBtn'); await expect(hint(page), payslip).toHaveText('✓ Put right on your 15 January payslip'); }
});

test('paycalc: hours an earlier payslip paid too many of, and this one takes back only some — the minus on the payslip is read, and the end says how much is still to come back', async ({ page }) => {
    const { stored } = await openJanuary(page, { p59: december('hours rdw:480', { rdwH: 4 }) });
    await expect(hint(page)).toHaveText('Got this payslip? See if it puts your 18 December one right');
    await walkCheck(page, 'neither there DD'); await toRestDays(page);
    await expect(check(page).locator('.pck-line--now'), 'premise: the line stands below nothing').toContainText('-4.00 hours');
    // "-2" was answered "Type the hours as your payslip prints them", which is what they had done, and nothing was offered.
    await walkCheck(page, 'D =-2');
    await expect(page.locator('#payCheckWhich')).toContainText('That has only 2h of the 4h from an earlier payslip.');
    await walkCheck(page, 'some');
    expect((await stored(60)).askAbout).toBe('hours 2026-12-18/rdw:-120');
    await expect(check(page)).toContainText('Only 2h of the extra Rest Day Working is counted now.');
    await walkCheck(page, 'S');
    await expect(check(page)).toContainText('2h is still to be taken back from your 18 December payslip.');
    await expect(page.locator('#payCheckNote')).toContainText('2h has been taken back since, so 2h is still to be taken back');
    await expect(hint(page)).toHaveText('Ask Resources or your manager about Rest Day Working');
});

test('paycalc: hours added to a line that has hours taken back on it — what is kept is the payslip’s own line, the hours are said as worked, and it reads back the same', async ({ page }) => {
    const { stored } = await openJanuary(page, { p59: december('hours rdw:480', { rdwH: 4 }) });
    await walkCheck(page, 'owed-all more !rdw =2.25 add-missing');
    expect(await stored(60), 'the 2h 15m on this page; on the payslip, the 4h taken back and none of them').toMatchObject({ rdwH: 2, rdwM: 15, askAbout: 'rdw:-240 2026-12-18/rdw:-240' });
    const said = 'You worked 2h 15m, and your payslip shows none.';
    await expect(check(page)).toContainText(said);
    await expect(check(page), 'never “You worked none, and your payslip shows none”').not.toContainText('You worked none');
    await page.reload(); await payPageReady(page);
    await expect(hint(page)).toHaveText('Ask Resources or your manager about Rest Day Working');
    await openCheck(page);
    await expect(check(page), 'kept below nothing, it is read back as it was written').toContainText(said);
});

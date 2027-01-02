// @ts-check
/**
 * paycalc-check.spec.js — the Pay Calculator's payslip check and the take-home bar.
 *
 *  · THE CHECK'S PLACE: a folded card between the payslip's dates and the hours, in the markup, so the Tab order is the
 *    drawing order on every width; on the next payslip for a week after payday; and on a computer the take-home tile's top
 *    stays level with the payslip band beside it.
 *  · THE CHECK ITSELF, through real taps (paycalc-check-card.js): its figures are the page's; what each answer writes, and what Different does not;
 *    either could be right, so the payslip's hours change this page and the member's own are kept and asked about; every
 *    change can be undone. The rules and the words are paycalc-check.test.mjs's.
 *  · THE BAR'S WORDS: "Estimated · 18 Dec payslip · £… ›", named by the same words, then what pressing it does.
 * The clock is frozen on 19 Dec 2026, the day after the 18 Dec payslip paid, so that payslip (p59) is in hand. An invented
 * member; Saturday, Sunday and Thursday 3 Dec's rest day worked come from the calendar, 6h 30m overtime is typed.
 */
import { test, expect } from './fixtures.js';
import { collectFatalErrors, seedSession, isTouchProject, pastDoubleTap } from './helpers.js';
import { openInvented, variedPayslips, summaryPounds, savedHours, walkCheck, openCheck, checkFigure, poundsOf, payPageReady, YTD_18_DEC, YTD_15_JAN } from './paycalc-helpers.js';

const ME = 'C. Checkexample';
const RDW = { id: 'o1', memberName: ME, date: '2026-12-03', type: 'rdw', value: '07:00-15:00', source: 'manual' };
/** The 18 Dec 2026 payslip, in hand, its tax on Year to Date figures unless `ytd` says not. @param {import('@playwright/test').Page} page @param {Record<string, unknown>} [hours] @param {{ seed?: Record<string, string>, docs?: any[], ytd?: boolean }} [more]
 *  @returns {Promise<{ pc: string, stored: () => Promise<any>, net: () => Promise<number> }>} pc — the prefix of this member's own storage keys */
async function open(page, hours = {}, { seed = {}, docs = [RDW], ytd = true } = {}) {
    const pc = await openInvented(page, { name: ME, clock: '2026-12-19T09:00:00Z', payday: '2026-12-18', docs,
        seed: { p59: savedHours({ satH: 0, otH: 6, otM: 30, rdwH: 0, ...hours }), ...(ytd ? YTD_18_DEC : {}), ...seed } });
    await openCheck(page);
    return { pc, stored: () => page.evaluate(k => JSON.parse(localStorage.getItem(k) ?? 'null'), `${pc}p59`),
        net: async () => poundsOf(await page.locator('#netDisplay').textContent()) };
}
const check = (/** @type {import('@playwright/test').Page} */ page) => page.locator('#payCheck');
/** What the folded card says. */
const hintOf = (/** @type {import('@playwright/test').Page} */ page) => page.locator('#payCheckHint');
/** The question in hand, by the line it is about. @param {import('@playwright/test').Page} page */
const now = page => page.locator('#payCheck .pck-line--now .pck-name');
/** …and that it is the Saturdays': with an Hours column their line is a second "Basic Pay". @param {import('@playwright/test').Page} page */
const onSaturdays = page => page.locator('#payCheck .pck-line--now[data-line="sat"]');

/** The same payslip for a returning member of the real roster, whose payslip band heads the work column. @param {import('@playwright/test').Page} page */
async function openInHand(page) {
    await page.clock.setFixedTime(new Date('2026-12-19T09:00:00Z'));
    await seedSession(page);
    await page.addInitScript(() => {
        localStorage.setItem('myb_pc_ns_migrated', '1');
        localStorage.setItem('myb_pc_gmiller_setup', '1');
        localStorage.setItem('myb_pc_gmiller_setup_2026_27', '1');
    });
    await page.goto('/paycalc.html?payday=2026-12-18');
    await expect(page.locator('#netDisplay')).toHaveText(/£\d/);
    await expect(check(page), 'premise: the payslip is in hand, so the check shows').toBeVisible();
}

// Undo puts back a whole row, so it is offered only while the row holds what the check put there. Here the pay does not move to say that it no longer does.
test('paycalc: something typed in a row the check has just filled takes the Undo away, though it is worth nothing', async ({ page }) => {
    await open(page, { otM: 0, rdwH: 8 }, { docs: [] });
    await walkCheck(page, 'DD');
    const overtime = check(page).locator('.pck-line--now[data-line="ot"]');
    for (let i = 0; i < 12 && !await overtime.count(); i++) await walkCheck(page, 'S');
    await walkCheck(page, 'D =5 theirs');
    const undo = check(page).locator('[data-do="undo"]'), net = await page.locator('#netDisplay').textContent();
    await expect(page.locator('#otH')).toHaveValue('5');
    await expect(undo, 'premise').toBeVisible();
    await page.locator('#otM').fill('3O');
    await expect(page.locator('#netDisplay'), 'premise: no more pay for it').toHaveText(String(net));
    await expect(undo, 'pressed, it would have wiped what was typed').toHaveCount(0);
});

// WHERE IT IS (owner, 26 Dec 2026): a folded card on the first screen, wanted at once on the one day a month it is for.
test('paycalc: the check is a folded card under the payslip’s dates — on a phone’s first screen, and so is its first question once opened', async ({ page }) => {
    const errors = collectFatalErrors(page);
    await openInvented(page, { name: ME, clock: '2026-12-17T09:00:00Z', size: { width: 412, height: 915 }, docs: [RDW], seed: { p59: savedHours({ satH: 0, otH: 6, otM: 30, rdwH: 0 }) } });
    await expect(page.locator('#payCheckChip')).toHaveText('18 Dec');
    await expect(page.locator('#payCheckBody'), 'folded until it is asked for').toBeHidden();
    const order = await page.evaluate(() => [...document.querySelectorAll('.pc-work > *')].map(el => el.id || el.className));
    expect(order.slice(order.indexOf('period-controls')), 'the payslip’s dates, the check, then the hours').toEqual(['period-controls', 'payCheck', 'hoursCard']);
    const clear = async (/** @type {string} */ sel) => page.evaluate(s => /** @type {Element} */ (document.getElementById('stickyTotal')).getBoundingClientRect().top - /** @type {Element} */ (document.querySelector(s)).getBoundingClientRect().bottom, sel);
    await expect(page.locator('#stickyTotal'), 'premise: the take-home bar is over the foot of the screen').toHaveClass(/visible/);
    expect(await clear('#payCheck'), 'all of it above the take-home bar, with nothing scrolled').toBeGreaterThan(0);
    await page.locator('#payCheckToggle h2').click();
    await expect.poll(() => clear('#payCheck .pck-seg'), { message: 'both answers above the bar' }).toBeGreaterThan(0);
    expect(errors).toHaveLength(0);
});

test('paycalc: on the smallest phone, opening the check brings its first question above the take-home bar', async ({ page }) => {
    await openInvented(page, { name: ME, clock: '2026-12-17T09:00:00Z', size: { width: 320, height: 568 }, seed: { p59: savedHours({ otH: 6 }) } });
    await page.locator('#payCheckChevron').click();
    await expect.poll(() => page.evaluate(() => /** @type {Element} */ (document.getElementById('stickyTotal')).getBoundingClientRect().top - /** @type {Element} */ (document.querySelector('#payCheck .pck-seg')).getBoundingClientRect().bottom)).toBeGreaterThan(0);
    expect(await page.locator('#payCheckFold').evaluate(e => e.scrollTop), 'the page moved, never the fold’s own clip').toBe(0);
});

// THE PAGE MOVES ON AT MIDDAY ON PAYDAY, the one day the check is for: until then it could not be found that afternoon.
test('paycalc: from midday on payday the next payslip’s page offers the last one’s check for a week; opening it goes there; checked, it is gone', async ({ page }) => {
    const errors = collectFatalErrors(page);
    const card = check(page), picker = page.locator('#periodSelect'), tile = () => page.locator('#payCheckToggle h2 > span').evaluate(e => getComputedStyle(e).backgroundColor);
    const at = async (/** @type {string} */ clock) => { await page.clock.setFixedTime(new Date(clock)); await page.reload(); await expect(page.locator('#netDisplay')).toHaveText(/£\d/); };
    await openInvented(page, { name: ME, clock: '2026-12-18T11:00:00Z', seed: { p59: savedHours({ otH: 6 }), ...YTD_18_DEC } });
    await page.goto('/paycalc.html');   // no payslip named: the page opens on its own
    await expect(picker).toHaveValue('59');
    await at('2026-12-18T15:00:00Z');
    await expect(picker, 'premise: the page has moved on').toHaveValue('60');
    await expect(card).toHaveAttribute('data-state', 'todo');
    const todo = await tile();
    await expect(page.locator('#payCheckChip')).toHaveText('18 Dec');
    await at('2026-12-26T09:00:00Z');
    await expect(card, 'a week on, it no longer asks').toBeHidden();
    await at('2026-12-25T09:00:00Z');
    await page.locator('#payCheckChevron').click();
    await expect(picker).toHaveValue('59');
    await expect(now(page)).toHaveText('Credited to Bank');
    await expect(page.locator('#payCheckChevron')).toHaveAttribute('aria-expanded', 'true');
    // Back on the next payslip it is folded again: that payslip has no check of its own to be open on.
    await page.locator('#nextBtn').click();
    await expect(page.locator('#payCheckChevron')).toHaveAttribute('aria-expanded', 'false');
    await page.locator('#payCheckChevron').click();
    await walkCheck(page, 'S');
    await expect(card).toHaveAttribute('data-state', 'ok');
    await expect(page.locator('#payCheckHint')).toHaveText('✓ It matches');
    const matches = await tile();
    await page.locator('#nextBtn').click();
    await expect(card, 'checked: nothing left to offer').toBeHidden();
    // An older payslip keeps its check, asking for nothing.
    await page.locator('#prevBtn').click();
    await page.locator('#prevBtn').click();
    await expect(card).toBeVisible();
    await expect(card).toHaveAttribute('data-state', '');
    expect(new Set([todo, matches, await tile()]).size, 'three standings, three tiles: to do, it matches, nothing asked').toBe(3);
    expect(errors).toHaveLength(0);
});

// THE BAR'S SHARES ARE THE LEDGER'S OWN FIGURES (gap-closing, 22 Dec 2026). calculate() hands them to the bar by name,
// and with Tax and National Insurance swapped there the legend said each other's share with every test green.
test('paycalc: the share bar under the take-home is the ledger’s own figures, part by part', async ({ page }) => {
    await openInHand(page);
    const order = await page.evaluate(() => [...document.querySelectorAll('.result-card > *')].map(el => el.id || el.className));
    expect(order.slice(0, 6), 'tile, share bar, its legend, the lumps\' green notes, then the ledger').toEqual(
        ['result-net', 'payBreakBar', 'payBreakLegend', 'bpActiveBanner', 'hppActiveBanner', 'summary']);
    expect(order.indexOf('bdBtn'), 'and the breakdown after the ledger').toBeGreaterThan(order.indexOf('summary'));
    const [total, pension, tax, ni, net] = await Promise.all(['sum-total', 'sum-pension', 'sum-tax', 'sum-ni', 'sum-net'].map(k => summaryPounds(page, k)));
    const share = (/** @type {number} */ v) => `${(v / total * 100).toFixed(0)}%`;
    expect(share(tax), 'premise: two shares a swap would show').not.toBe(share(ni));
    expect(await page.locator('#payBreakLegend .pbl-item').allTextContents(), 'each part of the bar is its ledger row over Total pay')
        .toEqual([`Pension ${share(pension)}`, `Tax ${share(tax)}`, `National Insurance ${share(ni)}`, `Take-home ${share(net)}`]);
});

for (const size of [{ width: 1366, height: 768 }, { width: 1440, height: 900 }]) {
    test(`paycalc desktop ${size.width}: the check sits under the payslip band beside the take-home, whose top stays level with the band`, async ({ page }, info) => {
        test.skip(isTouchProject(info), 'the computer grid');
        await page.setViewportSize(size);
        await openInHand(page);
        for (const note of ['#setupBanner', '#privacyNoteTop'])
            await expect(page.locator(note), 'premise: a returning member — the payslip band heads the work column').toBeHidden();
        await walkCheck(page, 'DD');
        const m = await page.evaluate(() => {
            const r = (/** @type {string} */ s) => { const b = /** @type {Element} */ (document.querySelector(s)).getBoundingClientRect(); return { top: b.top, bottom: b.bottom, left: b.left, right: b.right }; };
            return { tile: r('.result-net'), tabs: r('#tyTabs'), side: r('.pc-side'), work: r('.pc-work'), band: r('.period-controls'), check: r('#payCheck'), hours: r('#hoursCard'),
                order: [...document.querySelectorAll('.pc-work > *')].map(el => el.id || el.className) };
        });
        expect(m.side.left, 'premise: the result is in column 3, beside the work columns').toBeGreaterThanOrEqual(m.work.right);
        // The band pads itself, so what the eye lines up is its first row, the tax-year tabs.
        expect(Math.abs(m.tile.top - m.tabs.top), `the tile at ${m.tile.top}px, the payslip band's tabs at ${m.tabs.top}px`).toBeLessThanOrEqual(1);
        expect(m.check.top, 'under the payslip’s dates').toBeGreaterThanOrEqual(m.band.bottom - 1);
        expect(m.hours.top, 'and above the hours').toBeGreaterThanOrEqual(m.check.bottom - 1);
        expect(m.order.slice(m.order.indexOf('period-controls')), 'in the markup too, so in the Tab order').toEqual(['period-controls', 'payCheck', 'hoursCard', 'settingsCard']);
    });
}

test('paycalc: the take-home bar reads "Estimated · 18 Dec payslip · £… ›", is named by the same words, and is a full tap target', async ({ page }) => {
    await openInHand(page);
    const net = /** @type {string} */ (await page.locator('#netDisplay').textContent());
    await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
    const bar = page.locator('#stickyTotal');
    await expect(bar).toBeVisible();
    await expect(page.locator('#stickyLabel')).toHaveText('Estimated · 18 Dec payslip');
    await expect(page.locator('#stickyAmount')).toHaveText(net);
    expect(await page.locator('#stickyAmount').evaluate(el => getComputedStyle(el, '::after').content), 'the › after the £, never read')
        .toMatch(/^"›"( \/ "")?$/);
    await expect(bar).toHaveAccessibleName(`Estimated, 18 Dec payslip, ${net} — go to the result`);
    await expect(bar).not.toContainText('Paid');
    expect((await bar.boundingBox())?.height ?? 0, 'at least 44px to tap').toBeGreaterThanOrEqual(44);
    // On a computer the words sit beside their £: stretched to the bar's width, they stood 695px apart (26 Dec 2026).
    if ((page.viewportSize()?.width ?? 0) < 1024) return;
    const [label, amount] = await Promise.all(['#stickyLabel', '#stickyAmount'].map(s => page.locator(s).boundingBox()));
    expect((amount?.x ?? 0) - ((label?.x ?? 0) + (label?.width ?? 0)), 'the gap between the words and the £').toBeLessThan(60);
});

test('paycalc: a card opened from the check takes the focus with it', async ({ page }) => {
    const errors = collectFatalErrors(page);
    await open(page);
    await walkCheck(page, 'DD D =3050.20');
    await page.locator('#payCheck [data-do="settings"]').press('Enter');
    await expect(page.locator('#gradeSelectTrigger'), 'left behind, the next Tab jumps back to the check').toBeFocused();
    await expect(page.locator('#gradeSelectTrigger')).toBeInViewport();
    expect(errors).toHaveLength(0);
});

// THE AUDIT, 29 DEC 2026: "change it there" named nothing, and the button opened Your Settings at Grade, the tick three controls further down.
test('paycalc: not in the pension scheme, and the payslip has a pension line — the tick is named by its own words, and the button opens Your Settings on it', async ({ page }) => {
    const errors = collectFatalErrors(page);
    await open(page);
    await page.evaluate(() => { const tick = /** @type {HTMLInputElement} */ (document.getElementById('pensionOptOutCheck')); tick.checked = true; tick.dispatchEvent(new Event('change', { bubbles: true })); });
    await expect(page.locator('#pensionAmt'), 'premise: the page takes no pension').toBeDisabled();
    await walkCheck(page, 'DD');
    for (let i = 0; i < 12 && await page.locator('#payCheck [data-extra="pension"]').count() === 0; i++) await walkCheck(page, 'S');
    await walkCheck(page, '+pension');
    await expect(check(page).locator('.pck-line--now')).toContainText('Your Settings say you’re not in the pension scheme. If your payslip has this line, untick “I’m not in the pension scheme” there.');
    await expect(page.locator('label', { has: page.locator('#pensionOptOutCheck') }).or(page.locator('label[for="pensionOptOutCheck"]')).first(), 'the page’s own words for the tick').toContainText('not in the pension scheme');
    await page.locator('#payCheck [data-do="optout"]').press('Enter');
    await expect(page.locator('#pensionOptOutCheck')).toBeFocused();
    await expect(page.locator('#pensionOptOutCheck')).toBeInViewport();
    expect(errors).toHaveLength(0);
});

// THE AUDIT, 29 DEC 2026. The owner's order, the tax code before any Year to Date advice, held on the Tax line and not at the END: fold the line shut on "Is it
// 1257L?", answer the next, and the end said to copy the Year to Date figures. With a code that is out, those make the next estimate worse.
test('paycalc: the Tax line folded shut on its question — the end sends them back to the code, and to the Year to Date figures only once it is answered', async ({ page }) => {
    const errors = collectFatalErrors(page);
    await open(page);
    await walkCheck(page, 'DS D');
    await expect(check(page).locator('.pck-help')).toContainText('Is it 1257L? It can be printed “1257L\u00a0/\u00a00”.');
    await page.locator('#payCheck button.pck-row[data-open="tax"]').click();   // folded shut, unanswered
    await walkCheck(page, 'S');                                                // National Insurance
    const end = check(page).locator('.pck-tile--ok');
    await expect(end).toContainText('The difference is the tax. It’s most often the Tax Code, so check that first.');
    await expect(end, 'nothing about the figures until the code is answered').not.toContainText('Year to Date');
    await expect(check(page).locator('[data-do="ytd"]')).toHaveCount(0);
    await check(page).locator('[data-do="tocode"]').press('Enter');
    await expect(check(page).locator('[data-do="codeyes"]'), 'the Tax line, open at its question, the focus on its first answer').toBeFocused();
    await expect(page.locator('#payCheckSay'), 'and the question is said: it stands above where the focus went').toHaveText('Check the Tax Code first. It’s in the middle of your payslip, under Tax Details. Is it 1257L? It can be printed “1257L / 0”.');
    await walkCheck(page, 'codeyes');
    await expect(page.locator('#payCheckSay'), 'what the answer means, which is above the button the focus is now on').toHaveText('The code is right. This estimate counts your Year to Date figures as copied from your 20 Nov payslip, so check they came from that one.');
    await walkCheck(page, 'next');
    await expect(end).toContainText('The difference is the tax. Copy this payslip’s Year to Date figures, and your next estimate will be closer.');
    await expect(check(page).locator('[data-do="ytd"]')).toBeVisible();
    await expect(check(page).locator('[data-do="tocode"]')).toHaveCount(0);
    expect(errors).toHaveLength(0);
});

// THE AUDIT, 29 DEC 2026: "It’s not there" puts the focus on "Mine", past the question the two answers are for, and nothing said it.
test('paycalc: “It’s not there” says the question its two answers are for, and the warning under missing hours asks for them as its hint does', async ({ page }) => {
    const errors = collectFatalErrors(page);
    await open(page);
    await walkCheck(page, 'DD');
    for (let i = 0; i < 8 && await page.locator('#payCheck .pck-line--now[data-line="ot"]').count() === 0; i++) await walkCheck(page, 'S');
    await walkCheck(page, 'D none');
    await expect(page.locator('#payCheck [data-do="mine"]')).toBeFocused();
    await expect(page.locator('#payCheckSay')).toHaveText('Which is right? It’s most often a slip in your calendar or on this page, so check the days you worked first. If they’re right, choose Mine.');
    // Hours on neither the payslip nor the page: "as your payslip prints them, for example 8.25" stood under a hint that gave 8 and 7:30.
    await walkCheck(page, 'restart S more !rdw');
    const box = page.locator('#payCheckIn');
    await expect(page.locator('#payCheckInHint')).toContainText('For example 8, or 7:30');
    await box.click(); await box.pressSequentially('abc'); await box.press('Tab');
    await expect(check(page)).toContainText('Type the missing hours, for example 8, or 7:30');
    await expect(check(page)).not.toContainText('as your payslip prints them');
    await expect(page.locator('#payCheckSay')).toHaveText('Type the missing hours, for example 8, or 7:30');
    expect(errors).toHaveLength(0);
});

// EVERY LINE IS THE PAGE'S OWN FIGURE. A colleague holds these against real money, so each is read off the ledger and the
// breakdown beside it, five different figures, so no line can pass on another's.
test('paycalc: every line of the check is the figure the page shows for it', async ({ page }) => {
    const errors = collectFatalErrors(page);
    await open(page);
    await page.locator('#bdBtn').click();
    const bd = async (/** @type {string} */ key) => poundsOf((await page.locator(`#bdRows [data-row="${key}"] .b-val`).textContent()));
    const want = { 'Credited to Bank': await summaryPounds(page, 'sum-net'), 'Pay And Allowance Totals': await summaryPounds(page, 'sum-after-pension') };
    expect(await checkFigure(page, 'Credited to Bank')).toBe(want['Credited to Bank']);
    await walkCheck(page, 'DD');
    expect(await checkFigure(page, 'Pay And Allowance Totals')).toBe(want['Pay And Allowance Totals']);
    for (const [name, key] of [['Basic Pay', 'bd-basic'], ['London Allowance', 'bd-london'], ['Overtime 1.25', 'bd-ot'], ['RDW 1.25', 'bd-rdw'], ['RDW Sun 1.5', 'bd-sun']])
        expect(await checkFigure(page, name), name).toBe(await bd(key));
    expect(await checkFigure(page, 'Basic Pay', 1), 'the second Basic Pay line, the Saturdays').toBe(await bd('bd-sat'));
    expect(await checkFigure(page, 'Smart RPS CR Scheme')).toBe(await summaryPounds(page, 'sum-pension'));
    await page.locator('#payCheck [data-again="total"]').click();
    await walkCheck(page, 'S');
    expect(await checkFigure(page, 'Tax')).toBe(await summaryPounds(page, 'sum-tax'));
    expect(await checkFigure(page, 'NI - A')).toBe(await summaryPounds(page, 'sum-ni'));
    expect(errors, `fatal errors: ${errors.join(', ')}`).toHaveLength(0);
});

test('paycalc: Peer Training is in the check’s Basic Pay, hours and money, and a half-penny is the same penny in both', async ({ page }) => {
    await open(page, { peer: 2, satH: 8, satM: 30, sunH: 7, sunM: 0 }, { docs: [] });
    await page.locator('#bdBtn').click();
    const bd = async (/** @type {string} */ key) => poundsOf((await page.locator(`#bdRows [data-row="${key}"] .b-val`).textContent()));
    await walkCheck(page, 'DD');
    expect(await checkFigure(page, 'Basic Pay')).toBeCloseTo(await bd('bd-basic') + await bd('bd-peer'), 2);
    await expect(check(page).locator('.pck-line--now .pck-sub').first(), '131.5 contracted hours beside the Saturday, and 4 for the training').toHaveText(/^135\.50 hours/);
    expect(await checkFigure(page, 'Basic Pay', 1), 'the Saturday').toBe(await bd('bd-sat'));
    expect(await checkFigure(page, 'RDW Sun 1.5')).toBe(await bd('bd-sun'));
});

test('paycalc: with the calendar’s changes not in hand, an hours line lists no days to look for', async ({ page }) => {
    await open(page, { satH: 8 }, { docs: [] });
    await page.evaluate(() => { /** @type {any} */ (window).__E2E.docsHeld = true; });
    await page.locator('#prevBtn').click(); await page.locator('#nextBtn').click();
    await walkCheck(page, 'DDS');
    await expect(onSaturdays(page)).toBeVisible();
    await expect(check(page).locator('.pck-weeks'), 'the usual pattern’s Saturdays, as if they were on record').toHaveCount(0);
    await walkCheck(page, 'SS');
    await expect(now(page)).toHaveText('Overtime 1.25');
    await expect(check(page)).toContainText('Each week has a line of its own.');
    await expect(check(page).locator('.pck-weeks')).toHaveCount(0);
});

test('paycalc: Same ends it and is kept with the payslip; Different saves nothing; Start again forgets it', async ({ page }) => {
    const { stored, net } = await open(page);
    const before = await stored(), figure = await net();
    await walkCheck(page, 'DDSSS');
    expect(await stored(), 'looking down the lines keeps nothing, the calendar’s gold figures included').toEqual(before);
    await page.locator('#payCheck [data-again="bank"]').click();
    await walkCheck(page, 'S');
    await expect(check(page)).toContainText('Your payslip matches');
    // Same is near enough, so what is kept is this page's figure and never the payslip's (an outside review of v31.37).
    const kept = await stored();
    expect([kept.matched, kept.actualNet]).toEqual([`bank:${figure.toFixed(2)}`, null]);
    await page.reload();
    await expect(page.locator('#payCheckHint'), 'and it says so next time, still folded').toHaveText('✓ It matches');
    await openCheck(page);
    // The hours changed since: the payslip still says what it said, so this is now the one that differs.
    await page.locator('#otH').fill('7');
    await expect(check(page)).toContainText(`It matched at £${figure.toLocaleString('en-GB', { minimumFractionDigits: 2 })}`);
    await expect(check(page), 'the next question: which payslip theirs is').toContainText('Does yours have an Hours column?');
    await walkCheck(page, 'restart');
    await expect(now(page)).toHaveText('Credited to Bank');
    expect((await stored()).matched).toBeNull();
});

// The review of v31.37: a match was kept as if it were the payslip's own amount, and read back later as "on yours".
test('paycalc: an amount typed off the payslip is kept exactly; a match only as a match, asked again once this page has moved a little', async ({ page }) => {
    const { stored, net } = await open(page);
    await walkCheck(page, 'DDSSSSSS');
    await expect(now(page)).toHaveText('Smart RPS CR Scheme');
    await walkCheck(page, 'D =150.02 pension S');
    const figure = await net(), saved = await stored();
    expect([saved.actualPension, saved.pension, saved.matched], 'the pension is theirs to the penny; the bank matched').toEqual([150.02, 150.02, `bank:${figure.toFixed(2)}`]);
    await page.reload();
    await openCheck(page);
    // About three pounds more: the payslip could still be that figure, so neither answer is made for them.
    await page.locator('#otM').fill('40');
    await expect(now(page), 'asked again').toHaveText('Credited to Bank');
    const by = await net() - figure;
    expect(by > 2 && by < 4, `premise: ${by} is between the room and twice it`).toBe(true);
    await page.locator('#otH').fill('9');
    await expect(check(page)).toContainText(`It matched at £${figure.toLocaleString('en-GB', { minimumFractionDigits: 2 })}`);
    const after = await stored();
    expect([after.actualPension, after.actualNet]).toEqual([150.02, null]);
});

// …and an Undo from before a hand edit put back what the edit had replaced: 1190L to 1190T moves no figure, so nothing noticed.
test('paycalc: Undo stands until the box it would put back is changed by hand, whatever the take-home says', async ({ page }) => {
    const { net } = await open(page, {}, { ytd: false });
    const code = page.locator('#taxCode'), undo = page.locator('#payCheck [data-do="undo"]');
    await walkCheck(page, 'SD D codeno =1190L code');
    await expect(code).toHaveValue('1190L');
    await walkCheck(page, 'undo');
    await expect(code, 'untouched since, it is put back').toHaveValue('1257L');
    await walkCheck(page, 'D codeno =1190L code');
    await expect(undo).toBeVisible();
    const figure = await net();
    await page.locator('#settingsToggle .collapse-chevron').click();
    await code.fill('1190T');
    await expect(undo).toHaveCount(0);
    await expect(check(page), 'nor does it go on saying what the code is').not.toContainText('1190L');
    expect(await net(), 'premise: not a penny of the take-home moved').toBe(figure);
    await code.blur();
    await expect(code).toHaveValue('1190T');
});

test('paycalc: a take-home typed before the check was built answers its first question', async ({ page }) => {
    await open(page, { actualNet: 1000, actualPension: 151.86 });
    await expect(check(page), 'said for what it is: until v31.50 this field held “Same” as well').toContainText('£1,000.00 when you last checked');
    await walkCheck(page, 'D');
    await expect(page.locator('#payCheck .pck-line--same .pck-name'), 'and the pension typed with it is proved right').toHaveText(['Smart RPS CR Scheme']);
});

test('paycalc: the payslip was right — its hours go into this page, and can be undone; the calendar still says otherwise, and that is said', async ({ page }) => {
    const errors = collectFatalErrors(page);
    const { stored, net } = await open(page);
    const was = await net();
    await walkCheck(page, 'DDSSSS D');
    await expect(check(page)).toContainText('05/12Thu 3 Dec8.00');
    await walkCheck(page, '=8.5');
    await expect(check(page)).toContainText('It’s most often a slip in your calendar or on this page, so check the days you worked first. If they’re right, choose Mine.');
    await walkCheck(page, 'theirs');
    await expect(page.locator('#rdwH')).toHaveValue('8');
    await expect(page.locator('#rdwM')).toHaveValue('30');
    await expect(check(page)).toContainText('Rest Day Working is now 8h 30m, not 8h. Is this the same on yours now?');
    expect(await net()).toBeGreaterThan(was);
    expect(await checkFigure(page, 'Credited to Bank')).toBe(await net());
    expect(await stored()).toMatchObject({ rdwH: 8, rdwM: 30 });
    await walkCheck(page, 'undo');
    await expect(page.locator('#rdwM')).toHaveValue('00');
    expect(await net()).toBe(was);
    await expect(now(page), 'back where they were').toHaveText('RDW 1.25');
    await walkCheck(page, 'D =8.5 theirs S');
    await expect(check(page)).toContainText('Rest Day Working was the difference. It’s now 8h 30m.');
    await expect(check(page)).toContainText('Your calendar still has different hours for Rest Day Working. Put them right with Change a Shift, so the two agree.');
    expect(errors, `fatal errors: ${errors.join(', ')}`).toHaveLength(0);
});

test('paycalc: the member was right — their hours stay, and the check writes the note to their manager, with no £ in it', async ({ page, context }, info) => {
    if (info.project.name === 'chromium') await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    const { stored, net } = await open(page);
    const was = await net();
    await walkCheck(page, 'DDSSSS D none mine');
    await expect(check(page)).toContainText('With no Rest Day Working, yours should say this. Does it?');
    const theirs = await checkFigure(page, 'Credited to Bank');
    expect(theirs, 'the payslip’s own figure: nothing for the day').toBeLessThan(was);
    expect(await net(), 'and the estimate has not moved').toBe(was);
    await expect(page.locator('#rdwH')).toHaveValue('8');
    await walkCheck(page, 'S');
    await expect(check(page)).toContainText(`You worked 8h, and your payslip shows none. That’s about £${(was - theirs).toFixed(2)} less in your bank, and it’s the only difference.`);
    const note = (await page.locator('#payCheckNote').innerText()).replaceAll('\u00a0', ' ');
    expect(note).toBe('Hello. I’ve checked my 18 December payslip: it shows nothing for RDW 1.25, and I worked 8h of Rest Day Working (Thu 3 Dec). Could you look into it, please?');
    expect((await stored()).matched, 'what it matched at is kept').toBe(`bank:${theirs.toFixed(2)}`);
    if (info.project.name !== 'chromium') return;
    await walkCheck(page, 'copy');
    await expect(check(page).getByRole('button', { name: '✓ Copied' })).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(note);
    // Their own hours corrected by hand to what the payslip shows: nothing is left to ask about.
    await page.locator('#rdwH').fill('0');
    await expect(check(page)).not.toContainText('Ask Resources or your manager');
});

test('paycalc: a line that isn’t on this page: one it knows goes in its own Hours row; another goes in the adjustment, added or taken off', async ({ page }) => {
    const { net, stored } = await open(page, { otH: 0, otM: 0 });
    const was = await net();
    await walkCheck(page, 'DDSSSSSS');
    await expect(check(page)).toContainText('Yours has a line that isn’t here');
    await walkCheck(page, '+ot =2.75 theirs');
    await expect(page.locator('#otH')).toHaveValue('2');
    await expect(page.locator('#otM')).toHaveValue('45');
    await walkCheck(page, 'DD +else =35 take');
    await expect(page.locator('#otherAdj')).toHaveValue('35.00');
    await expect(page.locator('#adjSignBtn'), 'taken off').toHaveText('−');
    await expect(page.locator('#hoursExtra'), 'never money moved in a closed fold').toHaveClass(/open/);
    expect((await stored()).otherAdj).toBe(-35);
    await walkCheck(page, 'undo');
    await expect(page.locator('#otherAdj')).toHaveValue('');
    await expect(page.locator('#adjSignBtn')).toHaveText('+');
    await walkCheck(page, '+else =35 add S');
    await expect(check(page)).toContainText('The differences were Overtime and the extra line. If you don’t know what the extra line is for, ask Resources or your manager.');
    expect(await net()).toBeGreaterThan(was);
});

test('paycalc: a missing premium or pay rise is offered only on the payslip its card fills in: from any other, the figure landed on that one', async ({ page }) => {
    const errors = collectFatalErrors(page);
    await open(page);
    await walkCheck(page, 'DD');
    const same = page.locator('#payCheck .pck-line--now [data-say="same"]'), chips = page.locator('#payCheck .pck-chips');
    while (await same.count()) await same.click();
    await expect(chips.locator('[data-extra="else"]')).toBeVisible();
    await expect(chips.locator('[data-extra="hpp"], [data-extra="bp"]')).toHaveCount(0);
    expect(errors).toHaveLength(0);
});

/** The 15 Jan 2027 payslip, in hand: the one that carries the 2025/26 premium. @param {import('@playwright/test').Page} page @param {Record<string, string>} [seed] */
const openJanuary = (page, seed = {}) => openInvented(page, { name: ME, clock: '2027-01-12T09:00:00Z', payday: '2027-01-15', docs: [{ ...RDW, date: '2026-12-29' }],
    seed: { ...variedPayslips(37, 49), p60: savedHours({ satH: 0, otH: 6, otM: 30, rdwH: 0 }), ...seed } });

// THE FIRST OF THE FIVE FIXES (owner, 27 Dec 2026): our estimate of it is rarely within £2, so a payslip with nothing wrong took 15 taps.
test('paycalc: January’s payslip asks for its premium first; typed, it is kept and counted, and a payslip with nothing wrong is one tap from the end', async ({ page }) => {
    const errors = collectFatalErrors(page);
    const pc = await openJanuary(page, YTD_15_JAN), kept = () => page.evaluate(k => localStorage.getItem(k), `${pc}hpp_actual_2025_26`);
    await openCheck(page);
    await expect(check(page)).toContainText('First, your Holiday Pay Premium');
    await expect(page.locator('#payCheck .pck-seg'), 'nothing is compared before it').toHaveCount(0);
    const was = poundsOf(await page.locator('#netDisplay').textContent());
    await walkCheck(page, '=240 premium');
    await expect(check(page)).toContainText('Your Holiday Pay Premium is £240.00. Undo');
    await expect(now(page)).toHaveText('Credited to Bank');
    expect(Number(await kept()), 'kept where its own card keeps it').toBe(240);
    await expect(page.locator('#hppBannerTick'), 'and counted').toBeChecked();
    expect(poundsOf(await page.locator('#netDisplay').textContent())).toBeGreaterThan(was);
    await walkCheck(page, 'undo');
    await expect(check(page)).toContainText('First, your Holiday Pay Premium');
    expect(await kept()).toBeNull();
    expect(poundsOf(await page.locator('#netDisplay').textContent())).toBe(was);
    await walkCheck(page, '=240 premium S');
    await expect(check(page)).toContainText('Your payslip matches');
    await expect(check(page).locator('.pck-had [data-line="hpp"]')).toHaveText('Holiday Pay Premium £240.00');
    await walkCheck(page, 'restart D');
    await expect(check(page), 'on record, it is not asked for again').not.toContainText('First, your');
    expect(errors).toHaveLength(0);
});
test('paycalc: a premium that is not on January’s payslip is one to ask about, and is still there after a reload; typed after all, it is not', async ({ page }) => {
    await openJanuary(page, YTD_15_JAN);
    await walkCheck(page, 'nohpp');
    await expect(check(page)).toContainText('Your payslip has no Holiday Pay Premium. Undo');
    await walkCheck(page, 'S');
    await expect(page.locator('#payCheckNote')).toHaveText('Hello. I’ve checked my 15 January payslip: my Holiday Pay Premium isn’t on it. Could you look into it, please?');
    await page.reload();
    await expect(page.locator('#payCheckHint')).toHaveText('Ask Resources or your manager about your Holiday Pay Premium');
    await openCheck(page);
    await expect(page.locator('#payCheckNote')).toBeVisible();
    await walkCheck(page, 'restart =240 premium S');
    await expect(page.locator('#payCheckHint')).toHaveText('✓ It matches');
    // Wrong line, noticed in the walk: taken off the record again, and one to ask about.
    await walkCheck(page, 'restart DD');
    await page.locator('#payCheck [data-open="hpp"]').click();
    await walkCheck(page, 'D nohpp undo');
    await expect(page.locator('#payCheck [data-line="hpp"] .pck-amt'), 'undone, its figure is on record again').toHaveText('£240.00');
    await walkCheck(page, 'D nohpp S');
    await expect(page.locator('#payCheckHint')).toHaveText('Ask Resources or your manager about your Holiday Pay Premium');
});

// THE SECOND: the tax alone made a right January payslip look different to about nine in ten.
test('paycalc: with no Year to Date figures the pay before tax is asked first, and the same is an answer to stop at', async ({ page }) => {
    const errors = collectFatalErrors(page), { stored } = await open(page, {}, { ytd: false });
    await expect(now(page)).toHaveText('Pay And Allowance Totals');
    await expect(check(page)).toContainText('This page isn’t using Year to Date figures, so its tax is only rough.');
    await walkCheck(page, 'S');
    await expect(check(page).locator('.pck-tile--ok')).toContainText('Your pay before tax matches');
    await expect(page.locator('#payCheckHint')).toHaveText('✓ Your pay before tax matches');
    await expect(now(page)).toHaveText('Credited to Bank');
    expect((await stored()).matched).toMatch(/^total:\d+\.\d\d$/);
    await page.reload();
    await expect(page.locator('#payCheckHint'), 'and it is kept').toHaveText('✓ Your pay before tax matches');
    await openCheck(page);
    await walkCheck(page, 'D hours');
    await expect(now(page), 'the bank different leaves only the deductions').toHaveText('Tax');
    await walkCheck(page, 'restart D');
    await expect(now(page), 'the pay before tax different goes straight to the pay lines').toHaveText('Basic Pay');
    await expect(check(page)).not.toContainText('Credited to Bank');
    expect(errors).toHaveLength(0);
});

// THE THIRD AND FOURTH: unpaid hours the page has not got either were called a match; and what was found to ask about was lost with the page.
test('paycalc: hours missing from both are added here and asked about; the note is there after a reload, and on the next payslip’s page', async ({ page }) => {
    const errors = collectFatalErrors(page), { stored, net } = await open(page);
    await walkCheck(page, 'S');
    await expect(check(page).locator('.pck-had .pck-chip')).toHaveText(['Rostered Saturday 16h 50m', 'Sunday Working 17h 25m', 'Overtime 6h 30m', 'Rest Day Working 8h']);
    await expect(check(page)).not.toContainText('nothing else');
    const was = await net(), { matched } = await stored();
    await walkCheck(page, 'more !rdw');
    await expect(check(page)).toContainText('This page has 8h');
    await walkCheck(page, '=8');
    await expect(check(page).locator('[data-do="add-missing"]')).toContainText('Add 8h');
    await walkCheck(page, 'add-missing');
    await expect(page.locator('#rdwH')).toHaveValue('16');
    await expect(check(page).locator('.pck-tile--ask'), 'the note is what a screen reader hears next').toBeFocused();
    expect(await net()).toBeGreaterThan(was);
    await expect(check(page)).toContainText('Rest Day Working is now 16h on this page. Undo');
    await expect(check(page)).toContainText('You worked 16h, and your payslip shows 8h.');
    const note = 'Hello. I’ve checked my 18 December payslip: it pays me for 8h of Rest Day Working, and I worked 16h of Rest Day Working. Could you look into it, please?';
    await expect(page.locator('#payCheckNote')).toHaveText(note);
    await expect(check(page)).toContainText('Your calendar still has different hours for Rest Day Working.');
    const saved = await stored();
    expect([saved.askAbout, saved.matched, saved.rdwH], 'the note as hours, with no £; the payslip’s own bank still matches').toEqual(['rdw:480', matched, 16]);
    await page.reload();
    await openCheck(page);
    await expect(page.locator('#payCheckNote')).toHaveText(note);
    await page.locator('#nextBtn').click();
    await expect(check(page)).toHaveAttribute('data-state', 'ask');
    await expect(page.locator('#payCheckHint')).toHaveText('Ask Resources or your manager about Rest Day Working');
    await page.locator('#payCheckChevron').click();
    await expect(page.locator('#payCheckNote'), 'opening it goes back there').toHaveText(note);
    // The payslip put right, the hours on this page say so: nothing to ask, here or there.
    await page.locator('#rdwH').fill('8');
    await expect(page.locator('#payCheckHint')).toHaveText('✓ It matches');
    await page.locator('#nextBtn').click();
    await expect(check(page)).toBeHidden();
    expect(errors).toHaveLength(0);
});
test('paycalc: missing hours can be undone, taken back a step, and are forgotten with Start again', async ({ page }) => {
    const { stored } = await open(page);
    await walkCheck(page, 'S more !ot');
    await expect(check(page)).toContainText('How many hours are missing?');
    await walkCheck(page, 'back');
    await expect(check(page)).toContainText('What’s missing?');
    await walkCheck(page, 'back');
    await expect(check(page)).toContainText('Your payslip matches');
    await walkCheck(page, 'more !ot =1:30 add-missing');
    await expect(page.locator('#otH')).toHaveValue('8');
    await walkCheck(page, 'undo');
    expect([await page.locator('#otH').inputValue(), await page.locator('#otM').inputValue(), (await stored()).askAbout]).toEqual(['6', '30', null]);
    await expect(check(page)).toContainText('Your payslip matches');
    await walkCheck(page, 'more !ot =1:30 add-missing restart');
    expect((await stored()).askAbout).toBeNull();
    await expect(now(page)).toHaveText('Credited to Bank');
});

// The pay audit, 27 Dec 2026: this ended on "Your pay is right" and dropped the 8h, with every test above green.
test('paycalc: hours kept against the payslip are still asked about when the tax differs too', async ({ page }) => {
    await open(page);
    await walkCheck(page, 'DDSSSS D none mine DS D codeyes next S');
    await expect(check(page)).toContainText('You worked 8h, and your payslip shows none.');
    await expect(check(page)).toContainText('The other difference is the tax.');
    await expect(check(page).locator('.pck-tile--ok'), 'nor is any of it called a match').toHaveCount(0);
    await expect(page.locator('#payCheckHint')).toHaveText('Ask Resources or your manager about Rest Day Working');
    await expect(page.locator('#payCheckNote')).toContainText('Could you look into it, please?');
});

// THE OTHER PAYSLIP (owner, 27 Dec 2026: "two slightly different formats"). It prints no hours, so the £ typed off it must come back as the
// page's own hours, and every line it is asked about must be called what that payslip calls it.
test('paycalc: a payslip with no Hours column is asked about in its own words, and the £ typed off it are turned into hours', async ({ page }) => {
    const errors = collectFatalErrors(page);
    const { net, stored } = await open(page);
    await walkCheck(page, 'D plain');
    await expect(now(page)).toHaveText('Payments');
    expect(await checkFigure(page, 'NET PAY')).toBe(await net());
    expect(await checkFigure(page, 'Payments')).toBe(await summaryPounds(page, 'sum-after-pension'));
    await walkCheck(page, 'DS');
    await expect(now(page)).toHaveText('Ord Basic Pay @1.25');
    await walkCheck(page, 'S');
    while (await now(page).textContent() !== 'RDW 1.25') await walkCheck(page, 'S');
    await expect(check(page)).not.toContainText(/Credited to Bank|Pay And Allowance|Hours on your payslip/);
    // Half the pay for the day is half the hours: 8h on this page, 4h on the payslip.
    const day = await checkFigure(page, 'RDW 1.25');
    await walkCheck(page, `D =${(day / 2).toFixed(2)}`);
    await expect(check(page)).toContainText('RDW 1.25 on your payslip (£)');
    await expect(check(page).getByRole('button', { name: /^Payslip: 4h\b/ })).toBeVisible();
    await expect(check(page).getByRole('button', { name: /^Mine: 8h\b/ })).toBeVisible();
    await walkCheck(page, 'theirs');
    await expect(page.locator('#rdwH')).toHaveValue('4');
    expect(await stored()).toMatchObject({ rdwH: 4 });
    expect(await checkFigure(page, 'NET PAY')).toBe(await net());
    // The wrong answer given: the way back keeps what was answered, and says the other's names.
    await walkCheck(page, 'D hours');
    await expect(check(page)).toContainText('Credited to Bank');
    await expect(check(page)).not.toContainText('NET PAY');
    await expect(now(page), 'the pay before tax has moved with the hours, so it is asked again').toHaveText('Pay And Allowance Totals');
    expect(errors, `fatal errors: ${errors.join(', ')}`).toHaveLength(0);
});

test('paycalc: a bank holiday missed on the page makes Basic Pay different first — it says to start with the bank holiday, and that settles both', async ({ page }) => {
    await openInvented(page, { name: 'C. Checkexample', clock: '2027-01-16T09:00:00Z', payday: '2027-01-15', seed: { p60: savedHours({ rdwH: 0 }), hpp_actual_2025_26: '240.00', hpp_inc_2025_26: '1', ...YTD_15_JAN } });
    const net = async () => poundsOf(await page.locator('#netDisplay').textContent());
    await page.locator('#bhH').fill('8');
    const right = await net();
    await page.locator('#bhH').fill('0');
    await walkCheck(page, 'DDD');
    await expect(check(page).locator('.pck-help')).toContainText('Rostered Saturday and bank holiday hours come out of Basic Pay. If one of those lines is different too, start there:');
    await page.locator('#payCheck .pck-help [data-extra="bh"]').click();
    await expect(page.locator('#payCheck .pck-line--now[data-line="bh"]'), 'straight to it').toHaveCount(1);
    await walkCheck(page, '=8 theirs S');
    await expect(check(page).locator('.pck-tile--ok')).toContainText('Bank Holiday Rostered was the difference. It’s now 8h.');
    expect(await net()).toBe(right);
    await expect(page.locator('#otherAdj'), 'and Basic Pay was never patched on the way').toHaveValue(/^0?$/);
});

// ONE KIND OF SPECIAL HOURS, AND THE PAYSLIP HAS NONE (whole-app check, 1 Jan 2027): saved as all noughts, the payslip was "Not entered yet" again, and a whole
// payslip's pay left "This tax year so far".
test('paycalc: the payslip has none of its only special-rate hours — it is still entered, with the page’s own tick, and Undo puts both back', async ({ page }) => {
    const pc = await openInvented(page, { name: 'C. Checkexample', clock: '2026-12-19T09:00:00Z', payday: '2026-12-18',
        fields: { rosterType: 'fixed', currentWeek: 4 },   // Monday to Friday: the calendar suggests nothing of its own
        seed: { p59: savedHours({ satH: 0, otH: 0, otM: 0, rdwH: 8 }), ...YTD_18_DEC } });
    const saved = () => page.evaluate(k => JSON.parse(localStorage.getItem(k) ?? 'null'), `${pc}p59`), tick = page.locator('#noSpecialCheck');
    expect(await saved(), 'premise: the day worked is all it has').toMatchObject({ rdwH: 8, satH: 0, otH: 0, sunH: 0, bhH: 0, bhOtH: 0, boxH: 0 });
    await walkCheck(page, 'DD');
    while (await now(page).textContent() !== 'RDW 1.25') await walkCheck(page, 'S');
    await walkCheck(page, 'D =0 theirs');
    await expect(page.locator('#rdwH')).toHaveValue('0');
    await expect(tick).toBeChecked();
    expect(await saved()).toMatchObject({ rdwH: 0, rdwM: 0, rdwNone: true, noSpecialHours: true });
    await page.locator('#payCheck [data-do="undo"]').click();
    await expect(page.locator('#rdwH')).toHaveValue('8');
    await expect(tick).not.toBeChecked();
    expect(await saved()).toMatchObject({ rdwH: 8, noSpecialHours: false });
});
// …AND THE OTHER WAY: kept as "none", an answer gives it hours, and Undo left it with neither, so "Not entered yet".
test('paycalc: a payslip ticked “No special-rate hours” is given 8h by the check, then Undo — the tick comes back with it', async ({ page }) => {
    const none = JSON.stringify({ ...JSON.parse(savedHours({ satH: 0, otH: 0, otM: 0, rdwH: 0 })), noSpecialHours: true });
    const pc = await openInvented(page, { name: 'C. Checkexample', clock: '2026-12-19T09:00:00Z', payday: '2026-12-18', fields: { rosterType: 'fixed', currentWeek: 4 }, seed: { p59: none, ...YTD_18_DEC } });
    const saved = () => page.evaluate(k => JSON.parse(localStorage.getItem(k) ?? 'null'), `${pc}p59`), tick = page.locator('#noSpecialCheck');
    await expect(tick, 'premise').toBeChecked();
    await walkCheck(page, 'S more !rdw =8 add-missing');
    expect(await saved()).toMatchObject({ rdwH: 8, noSpecialHours: false });
    await page.locator('#payCheck [data-do="undo"]').click();
    await expect(tick).toBeChecked();
    expect(await saved()).toMatchObject({ rdwH: 0, noSpecialHours: true });
});

// Undo put the hours back and not whose they were: taken off the calendar later, they were still paid (1 Jan 2027).
test('paycalc: the calendar’s hours changed by the check are the calendar’s again after Undo, on the page and when it is next opened', async ({ page }) => {
    const { pc } = await open(page), rdw = page.locator('#rdwH');
    await walkCheck(page, 'S more !rdw =8 add-missing');
    await expect(rdw, 'an answer is the member’s').not.toHaveClass(/roster-suggested/);
    await page.locator('#payCheck [data-do="undo"]').click();
    await expect(rdw).toHaveValue('8');
    await expect(rdw).toHaveClass(/roster-suggested/);
    expect(await page.evaluate(k => JSON.parse(localStorage.getItem(k) ?? '{}').rdwH, `${pc}snap_59`)).toBe(8);
});

/** An invented supervisor on the 18 December page, and what an ambassador's rate would make of the same hours: worked out by the page itself, given that grade in Settings, then put back. @param {import('@playwright/test').Page} page */
async function openSupervisor(page) {
    const pc = await openInvented(page, { name: ME, clock: '2026-12-19T09:00:00Z', payday: '2026-12-18', fields: { role: 'CES', rosterType: 'ces' },
        seed: { p59: savedHours({ satH: 0, otH: 6, otM: 30, rdwH: 8 }), grade: 'cea', grade_from: '50', ...YTD_18_DEC } });
    await page.locator('#bdBtn').click();
    const net = async () => poundsOf(await page.locator('#netDisplay').textContent()), basic = poundsOf(await page.locator('#bdRows [data-row="bd-basic"] .b-val').textContent()), asCea = await net();
    await page.evaluate(pre => ['grade', 'grade_from'].forEach(k => localStorage.removeItem(pre + k)), pc);
    await page.reload();
    await expect(page.locator('#netDisplay')).toHaveText(/£\d/);
    return { pc, net, basic, asCea, mine: await net() };
}
test('paycalc: paid at another grade’s rate — it is known for what it is, asked once, and what to ask about is the hourly rate', async ({ page }) => {
    const { pc, net, basic, asCea, mine } = await openSupervisor(page);
    expect(asCea, 'premise: the grade moves the take-home').toBeLessThan(mine - 20);
    await walkCheck(page, `DDD =${basic}`);
    // THE AUDIT, 29 DEC 2026: with rostered Saturdays on the page, Basic Pay alone cannot tell another grade's rate from a Saturday paid as an ordinary day. It says
    // where to start, and the Saturday line names the rate: its hours are the same, and its money is the other grade's.
    await expect(check(page).locator('.pck-help')).toContainText('Rostered Saturday hours come out of Basic Pay. If that line is different too, start there:');
    await expect(check(page).locator('[data-do="rate"]'), 'not yet: the whole payslip is not priced at another grade on Basic Pay’s word').toHaveCount(0);
    await check(page).locator('.pck-chips [data-open="sat"]').click();
    await walkCheck(page, `D =${await page.locator('#satH').inputValue()}:${await page.locator('#satM').inputValue() || '00'}`);
    await expect(check(page).locator('.pck-help')).toContainText(/That’s the CEA rate, and this page has you as a CES\. Which is right\?/);
    await expect(check(page).locator('.pck-help .pck-pair button')).toHaveText([/^CEA is right\s*So change your grade$/, /^CES is right\s*We’ll help you ask$/]);
    await walkCheck(page, 'rate');
    expect(await checkFigure(page, 'Credited to Bank'), 'the payslip’s own take-home, every line at its rate').toBe(asCea);
    expect(await net(), 'and this page still pays them as the supervisor they are').toBe(mine);
    await walkCheck(page, 'S');
    const ask = check(page).locator('.pck-tile--ask');
    await expect(ask).toContainText(/Ask Resources or your manager about your hourly rate.*Your payslip pays you at the CEA rate, and you are a CES\./);
    await expect(ask, 'nothing on the next payslip to look for').not.toContainText('This check will ask you about it then');
    await expect(page.locator('#payCheckNote')).toContainText('it paid me at the CEA rate, and I am a CES');
    await page.reload();
    await expect(hintOf(page), 'and it is remembered').toHaveText('Ask Resources or your manager about your hourly rate');
    await page.evaluate(pre => { localStorage.setItem(`${pre}grade`, 'cea'); localStorage.setItem(`${pre}grade_from`, '50'); }, pc);
    await page.reload();
    await expect(page.locator('#netDisplay')).toHaveText(/£\d/);
    await expect(hintOf(page), 'the page has that grade now: there is nothing to ask').not.toContainText('hourly rate');
});
test('paycalc: the pay before tax found to match is still said once the page is opened again, whoever has Year to Date figures', async ({ page }) => {
    await open(page, { rdwH: 8 });
    await walkCheck(page, 'DSSS +else');
    await expect(hintOf(page)).toHaveText('✓ Your pay before tax matches');
    await page.reload();
    await expect(hintOf(page), 'it said “Got this payslip?” again, as if nobody had looked').toHaveText('✓ Your pay before tax matches');
    await openCheck(page);
    await expect(now(page), 'the bank can still be answered').toHaveText('Credited to Bank');
});
test('paycalc: Basic Pay more by whole days of Peer Training asks for them, and puts them in; Undo takes them out', async ({ page }) => {
    await open(page, { rdwH: 8, peer: 3 });
    const net = async () => poundsOf(await page.locator('#netDisplay').textContent()), right = await net();
    await walkCheck(page, 'DD');
    const basic = await checkFigure(page, 'Basic Pay');
    await walkCheck(page, 'restart');
    for (let i = 0; i < 3; i++) await page.locator('#peerMinus').click();
    await walkCheck(page, `DDD =${basic}`);
    await expect(check(page).locator('.pck-help')).toContainText('Did you do 3 days of Peer Training? That’s training a colleague: it’s paid in Basic Pay, and this page has none.');
    await walkCheck(page, 'peer');
    await expect(page.locator('#peerVal')).toHaveText('3');
    expect(await net()).toBe(right);
    await walkCheck(page, 'undo');
    await expect(page.locator('#peerVal')).toHaveText('0');
    await walkCheck(page, `D =${basic} peer S`);
    await expect(check(page).locator('.pck-tile--ok')).toContainText('Peer Training was the difference. It’s now 3 days.');
});

// OWNER, 29 DEC 2026: "Use £…" on a line £246 apart ended on a tick and "Your payslip matches", the asking left to a sentence under it. And a reload forgot which line the
// adjustment's money was for, so the same payslip came back as a tick with nothing under it.
test('paycalc: a line taken as the payslip’s (“Use £…”) ends on the card that asks, with a note that carries no £ — after a reload too, and on the next payslip’s page', async ({ page, context }, info) => {
    if (info.project.name === 'chromium') await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    const errors = collectFatalErrors(page), { stored, net } = await open(page);
    await walkCheck(page, 'DD');
    const theirs = (await checkFigure(page, 'Basic Pay') - 246.36).toFixed(2);
    await walkCheck(page, `D =${theirs}`);
    await expect(check(page).locator('[data-do="move"]')).toContainText('Takes £246.36 off');
    await walkCheck(page, 'move');
    await expect(now(page), 'the take-home is asked again, with the line as the payslip has it').toHaveText('Credited to Bank');
    expect(await checkFigure(page, 'Credited to Bank')).toBe(await net());
    await walkCheck(page, 'S');
    const asks = check(page).locator('.pck-tile--ask'), NOTE = 'Hello. I’ve checked my 18 December payslip: it shows less Basic Pay than I expected. Could you look into it, please?';
    const ended = async () => {
        await expect(asks.getByRole('heading')).toHaveText('Ask Resources or your manager about Basic Pay');
        await expect(asks).toContainText('Basic Pay is £246.36 less on your payslip than this page works out, and it’s the only difference. If you know why, you don’t need to ask.');
        await expect(page.locator('#payCheckNote')).toHaveText(NOTE);
        await expect(asks, 'nobody has said which of the two is right: an “if”, and no promise of a question next month').toContainText('This payslip can’t be changed now. If it needs putting right, that should be on your next one, 15 January.');
        await expect(asks).not.toContainText('This check will ask');
        await expect(check(page).locator('.pck-tile--ok'), 'never the tick').toHaveCount(0);
        await expect(check(page)).not.toContainText('matches');
        await expect(check(page)).toHaveAttribute('data-state', 'ask');
        await expect(hintOf(page)).toHaveText('Ask Resources or your manager about Basic Pay');
    };
    await ended();
    await expect(page.locator('#payCheckSay'), 'what is spoken is what the screen says').toHaveText('Ask Resources or your manager about Basic Pay');
    const saved = await stored();
    expect([saved.otherAdj, saved.askAbout, saved.matched], 'the money in the one adjustment, which line it is for, and the bank it matched at').toEqual([-246.36, 'hours basic:-24636 other:-24636', `bank:${(await net()).toFixed(2)}`]);
    if (info.project.name === 'chromium') {
        await walkCheck(page, 'copy');
        await expect(check(page).getByRole('button', { name: '✓ Copied' })).toBeVisible();
        expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(NOTE);
    }
    await page.reload();
    await openCheck(page);
    await ended();
    // The next payslip's page, for the week after payday: it is said there too, and opening it goes back to the note.
    await page.locator('#nextBtn').click();
    await expect(check(page)).toHaveAttribute('data-state', 'ask');
    await expect(hintOf(page)).toHaveText('Ask Resources or your manager about Basic Pay');
    await page.locator('#payCheckChevron').click();
    await expect(page.locator('#payCheckNote'), 'opening it goes back there').toHaveText(NOTE);
    // The adjustment changed by hand: the line is no longer known to be in it. Nothing is asked about it, here or on the next payslip's page.
    await page.locator('#otherAdj').fill('100');
    await expect(asks).toHaveCount(0);
    await expect(hintOf(page)).not.toContainText('Ask Resources');
    await page.reload();
    await expect(hintOf(page), 'nor once the page is opened again, whatever was saved of it').not.toContainText('Ask Resources');
    // …asleep, not forgotten: the adjustment put back to what “Use £…” left is the line taken again.
    await page.locator('#otherAdj').fill('246.36');
    await expect(hintOf(page), 'the box holds what it held: asked about again').toHaveText('Ask Resources or your manager about Basic Pay');
    expect((await stored()).askAbout).toBe('hours basic:-24636 other:-24636');
    expect(errors).toHaveLength(0);
});

// An independent read of v31.77 (29 Dec 2026), repeated here in a browser: the ± pressed twice, or one digit deleted and typed back, and the card went from "Ask Resources or
// your manager about Basic Pay" to "✓ It matches" with the adjustment holding exactly what "Use £…" had left. The line was forgotten the moment the box differed, and the page's
// next save wrote that down.
test('paycalc: the adjustment touched and put back after “Use £…” is the line taken still — the card asks, and what is saved still names the line', async ({ page }) => {
    const errors = collectFatalErrors(page), { stored } = await open(page);
    await walkCheck(page, 'DD');
    const theirs = (await checkFigure(page, 'Basic Pay') - 246.36).toFixed(2);
    await walkCheck(page, `D =${theirs} move S`);
    const KEPT = 'hours basic:-24636 other:-24636', sign = page.locator('#adjSignBtn'), box = page.locator('#otherAdj');
    const saved = async () => { const { otherAdj, askAbout } = await stored(); return [otherAdj, askAbout]; };
    /** Asked about, with the adjustment and the line both saved. @param {string} why */
    const asking = async why => {
        await expect(check(page), why).toHaveAttribute('data-state', 'ask');
        await expect(hintOf(page), why).toHaveText('Ask Resources or your manager about Basic Pay');
        await expect(check(page).locator('.pck-tile--ok'), 'never the tick').toHaveCount(0);
        await expect.poll(saved, why).toEqual([-246.36, KEPT]);
    };
    /** Not counted while the box holds this, and still kept. @param {number} holding @param {string} why */
    const asleep = async (holding, why) => {
        await expect(check(page), why).not.toHaveAttribute('data-state', 'ask');
        await expect.poll(saved, why).toEqual([holding, KEPT]);
    };
    await asking('premise: the line is taken, and the bank the same');
    await sign.click(); await asleep(246.36, 'the sign turned');
    await sign.click(); await asking('…and turned back');
    await box.press('End'); await box.press('Backspace'); await asleep(-246.3, 'one digit deleted');
    await box.pressSequentially('6'); await asking('…and typed again');
    await sign.click(); await asleep(246.36, 'the sign turned once more');
    await page.reload(); await openCheck(page);
    await asleep(246.36, 'the page opened again with the sign still turned');
    await sign.click(); await asking('…and turned back after that');
    expect(errors).toHaveLength(0);
});

test('paycalc: Basic Pay off by an amount is shown as the payslip’s, in the one adjustment; cleared, the check starts again', async ({ page }) => {
    const { net, stored } = await open(page);
    const basic = await (async () => { await walkCheck(page, 'DD'); return checkFigure(page, 'Basic Pay'); })();
    await walkCheck(page, `D =${(basic - 100).toFixed(2)} move`);
    expect((await stored()).otherAdj).toBe(-100);
    expect(await checkFigure(page, 'Credited to Bank')).toBe(await net());
    await walkCheck(page, 'DD');
    expect(await checkFigure(page, 'Basic Pay'), 'as the payslip has it').toBe(Math.round((basic - 100) * 100) / 100);
    await expect(check(page), 'never counted twice').not.toContainText('The line you added');
    await page.locator('#payCheck [data-again="bank"]').click();
    await walkCheck(page, 'S');
    await expect(check(page).locator('.pck-tile--ask'), 'a line taken as the payslip’s is one to ask about (owner, 29 Dec 2026)').toContainText('Basic Pay is £100.00 less on your payslip than this page works out, and it’s the only difference. If you know why, you don’t need to ask.');
    await page.locator('#clearBtn').click();
    await pastDoubleTap(page);
    await page.locator('#clearBtn').click();
    await expect(now(page)).toHaveText('Credited to Bank');
    await expect(check(page)).not.toContainText('Start again');
});

test('paycalc: Clear forgets every answer, those whose figure it does not move included', async ({ page }) => {
    await open(page);
    await walkCheck(page, 'DD');
    while (await now(page).textContent() !== 'London Allowance') await walkCheck(page, 'S');
    await walkCheck(page, 'S');
    await expect(now(page)).not.toHaveText('London Allowance');
    await page.locator('#clearBtn').click();
    await pastDoubleTap(page);
    await page.locator('#clearBtn').click();
    await walkCheck(page, 'DDS');
    await expect(now(page), 'an answer given before the Clear is asked for again').toHaveText('London Allowance');
});

// THE FRESH REVIEW OF 26 DEC 2026: each of these gave a wrong figure, or lost one, with every test above green.
test('paycalc: the same difference is never taken twice — a reload, and Start again, keep which line the money is for', async ({ page }) => {
    const { stored } = await open(page);
    await walkCheck(page, 'DD');
    const theirs = (await checkFigure(page, 'Basic Pay') - 50).toFixed(2);
    await walkCheck(page, `D =${theirs} move`);
    expect((await stored()).otherAdj).toBe(-50);
    // Both keep which line the money is for (owner, 29 Dec 2026): the line shows the payslip's figure already, so there is nothing more to take, and no tick can come back.
    for (const again of [async () => { await page.reload(); await openCheck(page); }, () => walkCheck(page, 'restart')]) {
        await again();
        await expect(check(page).locator('.pck-tile--ask'), 'still asked about, over the first question').toContainText('Ask Resources or your manager about Basic Pay');
        await walkCheck(page, 'DD');
        expect((await checkFigure(page, 'Basic Pay')).toFixed(2), 'as the payslip has it, before a word is typed').toBe(theirs);
        await expect(check(page)).not.toContainText('The line you added');
        await walkCheck(page, `D =${theirs}`);
        await expect(check(page)).toContainText('That’s the same as this page.');
        await expect(check(page).locator('[data-do="move"], [data-do="claim"]'), 'nothing is offered to take').toHaveCount(0);
        await walkCheck(page, 'count');
        await expect(onSaturdays(page), 'and the line is answered').toBeVisible();
        expect(await stored(), 'nothing more is taken, and the line is still asked about').toMatchObject({ otherAdj: -50, askAbout: 'hours basic:-5000 other:-5000' });
    }
    // Only a further difference is moved, on top of it.
    await walkCheck(page, `restart DD D =${(Number(theirs) - 5).toFixed(2)} move`);
    expect(await stored()).toMatchObject({ otherAdj: -55, askAbout: 'hours basic:-5500 other:-5500' });
});

test('paycalc: money already in “Any other payslip adjustment” is asked about before any more is taken for a line', async ({ page }) => {
    const { stored } = await open(page, { otherAdj: -50 });
    await walkCheck(page, 'DD');
    const theirs = (await checkFigure(page, 'Basic Pay') - 50).toFixed(2);
    await walkCheck(page, `D =${theirs}`);
    await expect(check(page)).toContainText('This page already takes £50.00 off in “Any other payslip adjustment”. Is that for this line?');
    // Said to be for something else, the line's own difference is offered beside it: and only that much is asked about.
    await walkCheck(page, 'apart move');
    expect(await stored()).toMatchObject({ otherAdj: -100, askAbout: 'hours basic:-5000 other:-10000' });
    await walkCheck(page, 'undo');
    expect((await stored()).otherAdj).toBe(-50);
    // “Yes”: nothing more is taken, and which line the money is for is kept with the payslip.
    await walkCheck(page, `restart DDD =${theirs} claim`);
    expect((await stored()).otherAdj, 'nothing more is taken').toBe(-50);
    expect((await checkFigure(page, 'Basic Pay')).toFixed(2)).toBe(theirs);
    await expect(onSaturdays(page), 'and the line is answered').toBeVisible();
    await expect(check(page)).not.toContainText('The line you added');
    expect((await stored()).askAbout, '“Yes” is kept with the payslip: which line the money is for').toBe('hours basic:-5000 other:-5000');
    // “Yes” has its Undo, where every other is (an independent read of v31.77): tapped by mistake, the only ways back took the money out of the box.
    await expect(check(page).locator('.pck-lead').first(), 'what “Yes” did, and the way back').toHaveText(/^Basic Pay is now £[\d,]+\.\d\d\. Undo$/);
    await walkCheck(page, 'undo');
    await expect(now(page), 'back on the line').toHaveText('Basic Pay');
    expect((await checkFigure(page, 'Basic Pay')).toFixed(2), 'at this page’s own figure').toBe((Number(theirs) + 50).toFixed(2));
    expect([(await stored()).otherAdj, (await stored()).askAbout ?? ''], 'the money stays in the box, and is no line’s').toEqual([-50, '']);
    await walkCheck(page, `=${theirs}`);
    await expect(check(page), 'and the question is asked again').toContainText('Is that for this line?');
    await walkCheck(page, 'claim');
    expect((await stored()).askAbout).toBe('hours basic:-5000 other:-5000');
    // Two lines can share the box: once it is this line's, only what is left is moved.
    await walkCheck(page, `restart DD D =${(Number(theirs) - 5).toFixed(2)} move`);
    expect(await stored()).toMatchObject({ otherAdj: -55, askAbout: 'hours basic:-5500 other:-5500' });
});

test('paycalc: the ± of a line added before can be put right', async ({ page }) => {
    const { stored } = await open(page, { otherAdj: -50 });
    await walkCheck(page, 'DDSSSSS');
    await expect(now(page)).toHaveText('RDW Sun 1.5');
    await walkCheck(page, 'S');
    if (await now(page).textContent() !== 'The line you added') await page.locator('#payCheck [data-open="other"]').click();
    await walkCheck(page, 'D =50 plus');
    expect((await stored()).otherAdj, 'extra pay, not a minus').toBe(50);
    await expect(check(page)).toContainText('The line you added is now £50.00. Is this the same on yours now?');
    await walkCheck(page, 'undo');
    expect((await stored()).otherAdj).toBe(-50);
});

test('paycalc: a line kept against the payslip, then changed again: “Mine” stays the member’s own, and Undo brings the earlier answer back', async ({ page }) => {
    await open(page);
    await walkCheck(page, 'DDSSSS D =6 mine');
    const at6 = await checkFigure(page, 'Credited to Bank');
    await walkCheck(page, 'DD');
    await page.locator('#payCheck [data-open="rdw"]').click();
    await walkCheck(page, '=7');
    await expect(check(page).getByRole('button', { name: 'Mine: 8h' }), 'the page still holds 8h').toBeVisible();
    await walkCheck(page, 'mine');
    expect(await checkFigure(page, 'Credited to Bank')).not.toBe(at6);
    await walkCheck(page, 'undo');
    await expect(now(page), 'back on the line that was changed').toHaveText('RDW 1.25');
    await page.locator('#payCheck [data-again="bank"]').click();
    expect(await checkFigure(page, 'Credited to Bank'), 'the 6h kept before is kept still').toBe(at6);
    await walkCheck(page, 'S');
    await expect(check(page)).toContainText('You worked 8h, and your payslip shows 6h.');
    await expect(page.locator('#payCheckSay'), 'what is spoken is what the screen says').toHaveText('Ask Resources or your manager about Rest Day Working');
});

test('paycalc: a line changed and changed back is no difference at the end; a change that moves nothing says so and asks nothing', async ({ page }) => {
    await open(page);
    await walkCheck(page, 'DDSSSS D =7 theirs DD');
    await page.locator('#payCheck [data-open="rdw"]').click();
    await walkCheck(page, 'D =8 theirs S');
    await expect(check(page)).toContainText('Your payslip matches');
    await expect(check(page)).not.toContainText('difference');
    await expect(check(page), 'the calendar says 8h too').not.toContainText('calendar');
    await walkCheck(page, 'restart DS D codeno =C1257L code');
    await expect(check(page)).toContainText('The tax code is now C1257L. It makes no difference to this payslip.');
    await expect(now(page), 'so the tax is still in hand').toHaveText('Tax');
});

test('paycalc: picking a missing line keeps the focus in the check, for a finger too; and a tax code can write no markup into it', async ({ page }) => {
    await open(page, { otH: 0, otM: 0 });
    const inside = () => page.evaluate(() => !!document.activeElement?.closest('#payCheckBody'));
    await walkCheck(page, 'DDSSSSSS');
    for (const line of ['ot', 'else']) {
        await walkCheck(page, `+${line}`);
        expect(await inside(), `after “${line}”`).toBe(true);
        if (line !== 'else') await page.locator(`#payCheck [data-open="${line}"]`).click();
    }
    await walkCheck(page, 'restart DS D');
    await page.locator('#taxCode').evaluate((e) => { /** @type {HTMLInputElement} */ (e).value = '<h1>TAP</h1>'; e.dispatchEvent(new Event('input', { bubbles: true })); });
    await expect(check(page).locator('h1')).toHaveCount(0);
});

// A PAYSLIP PRINTS ITS CODE AS "1257L / 0", and somebody asked "Is it 1257L?" who answers No and types what they see was offered "Use 1257L/0", told the code
// "is now 1257L/0", and asked "Is it 1257L?" again: for ever, if they answered as before. The one reader reads it as 1257L, so the card does too.
test('paycalc: a tax code typed as the payslip prints it, “1257L / 0”, is this page’s own; another typed that way is saved without it, and not asked about again', async ({ page }) => {
    const errors = collectFatalErrors(page);
    await open(page, {}, { ytd: false });
    await walkCheck(page, 'SD D codeno');
    const box = page.locator('#payCheckIn'), which = page.locator('#payCheckWhich');
    await box.fill('1257L / 0');
    await expect(which.locator('p')).toHaveText('That’s the same Tax Code as this page: the “/ 0” after it changes nothing.');
    await expect(which.locator('button')).toHaveText(['Count it as the same']);
    await which.locator('button').click();
    await expect(check(page).locator('.pck-line--now')).toContainText('The code is right');
    await expect(page.locator('#taxCode'), 'nothing was changed').toHaveValue('1257L');
    await expect(check(page), 'and nothing says it was').not.toContainText('The tax code is now');
    expect(errors).toEqual([]);
});
test('paycalc: with another code in Your Settings, the payslip’s “1257L / 0” is saved as 1257L and is then the code: “Is it 1257L?” is not asked', async ({ page }) => {
    await open(page, {}, { ytd: false, seed: { code: '1190L' } });
    await walkCheck(page, 'SD D');
    await expect(check(page)).toContainText('Is it 1190L?');
    await walkCheck(page, 'codeno =1257L/0');
    await expect(page.locator('#payCheckWhich button')).toHaveText(['Use 1257LChanges the Tax Code in Your Settings']);
    await walkCheck(page, 'code');
    await expect(page.locator('#taxCode'), 'the code, not the payslip’s print of it').toHaveValue('1257L');
    await expect(check(page)).toContainText('The tax code is now 1257L.');
    // The bank is asked again on the new figures. Still different there, and in the tax, the walk is back at the code: the one just typed.
    await walkCheck(page, 'D D');
    await expect(check(page).locator('.pck-line--now')).toContainText('The code is right');
    await expect(check(page)).not.toContainText('Check the Tax Code first');
    await expect(check(page).locator('[data-do="codeyes"]')).toHaveCount(0);
});

test('paycalc: the tax asks for the code first, and changes it in Your Settings; the pension is this payslip’s; either card opens', async ({ page }) => {
    const errors = collectFatalErrors(page);
    await open(page, {}, { ytd: false });
    await walkCheck(page, 'SD D');
    await expect(check(page)).toContainText('Check the Tax Code first.');
    await walkCheck(page, 'codeno');
    const box = page.locator('#payCheckIn'), unknown = 'That isn’t a tax code this page knows. Most look like 1257L.';
    await box.click();
    await box.pressSequentially('1190');
    await expect(check(page), 'not while it is typed: every code passes through “1190” on its way to “1190L”').not.toContainText('isn’t a tax code');
    await box.press('Enter');   // the keyboard's Done: the box is finished with
    await expect(check(page)).toContainText(unknown);
    await expect(box, 'the box is read out with it').toHaveAttribute('aria-describedby', 'payCheckWhy');
    await expect(box, 'the page may be the one that does not know it: never the red of a typing slip').not.toHaveAttribute('aria-invalid', 'true');
    await expect(page.locator('#payCheckSay'), 'and it is said, the box having been left').toHaveText(unknown);
    await walkCheck(page, '=1190l code');
    await expect(page.locator('#taxCode')).toHaveValue('1190L');
    await expect(check(page)).toContainText('The tax code is now 1190L.');
    await walkCheck(page, 'undo');
    await expect(page.locator('#taxCode')).toHaveValue('1257L');
    await walkCheck(page, 'codeyes');
    await expect(check(page)).toContainText('Copy this payslip’s Year to Date figures, and your next estimate will be closer.');
    await walkCheck(page, 'next S');
    await expect(check(page).locator('.pck-tile--ok')).toContainText('Your pay before tax matches');
    await walkCheck(page, 'ytd');
    await expect(page.locator('#payslipCardBody')).toHaveClass(/open/);
    await expect(page.locator('#ytdPay')).toBeFocused();
    // The pension, copied with the payslip's own minus.
    await page.locator('#payCheck [data-again="total"]').click();
    await walkCheck(page, 'DSSSSSS D =−155.20 pension');
    await expect(page.locator('#pensionAmt')).toHaveValue('155.20');
    expect(errors, `fatal errors: ${errors.join(', ')}`).toHaveLength(0);
});

test('paycalc: a student loan the payslip did not take is left out of this payslip alone', async ({ page }) => {
    await open(page, {}, { seed: { sl: 'plan2' } });
    await walkCheck(page, 'DSSS');
    await expect(now(page), 'premise: the estimate takes one').toHaveText('Student Loans');
    await walkCheck(page, 'D noloan');
    await expect(page.locator('#slSkipCheck')).toBeChecked();
    await walkCheck(page, 'S');
    await expect(check(page)).toContainText('The student loan was the difference. It wasn’t taken this time. If it has stopped for good, say so in Your Settings.');
});

// OWNER, 29 Dec 2026: a wrong plan, or one never chosen, is "far more likely to be a user error than a payroll error", and nobody knows their plan by heart. The page said only "Check your plan".
for (const [name, was, had, took, key, label] of /** @type {[string, Record<string, string>, number, number, string, string][]} */ ([
    ['the wrong plan', { sl: 'plan1' }, 190, 173, 'plan2', 'Plan 2'],
    ['a loan never chosen', {}, 0, 203, 'plan5', 'Plan 5'],
    ['a Postgraduate Loan forgotten beside a plan', { sl: 'plan2' }, 173, 327, 'plan2+pg', 'Plan 2 with a Postgraduate Loan'],
])) test(`paycalc: ${name} — the amount on the payslip says which plan it is, one tap puts it in Your Settings, and Undo takes it out`, async ({ page }) => {
    const errors = collectFatalErrors(page); await open(page, {}, { seed: was });
    const before = await page.locator('#netDisplay').textContent() ?? '', put = `=${took} plan`;
    const set = () => page.evaluate(() => [/** @type {HTMLSelectElement} */ (document.getElementById('studentLoan')).value, /** @type {HTMLInputElement} */ (document.getElementById('pgLoanCheck')).checked]);
    await walkCheck(page, `${was.sl ? 'DSSSD' : 'DSSS +sl'} =${took}`);
    await expect(page.locator('#payCheckWhich')).toContainText(`That’s what ${label} takes`);
    await expect(page.locator('#payCheckWhich [data-do="plan"]'), 'one plan takes it, so one is offered').toHaveCount(1);
    await walkCheck(page, 'plan');
    expect(await set()).toEqual([key.split('+')[0], key.endsWith('+pg')]);
    expect(poundsOf(await page.locator('#netDisplay').textContent()), 'and the page now takes what the payslip did').toBeCloseTo(poundsOf(before) + had - took, 2);
    await expect(page.locator('#studentLoanTrigger'), 'the list Your Settings shows says it too').toContainText(label.slice(0, 6));
    await page.locator('#payCheck [data-do="undo"]').click();
    expect(await set()).toEqual([was.sl ?? 'none', false]); await expect(page.locator('#netDisplay')).toHaveText(before);
    await walkCheck(page, `${was.sl ? 'D ' : '+sl '}${put} S`);
    await expect(check(page)).toContainText(`Your student loan was the difference. It’s now ${label}.`);
    await page.reload(); await expect(page.locator('#netDisplay')).toHaveText(/£\d/);
    expect(await set(), 'and it is kept').toEqual([key.split('+')[0], key.endsWith('+pg')]);
    expect(errors, `fatal errors: ${errors.join(', ')}`).toHaveLength(0);
});

test('paycalc: no student loan, and the payslip takes one — the end says whom to ask', async ({ page }) => {
    await open(page); await walkCheck(page, 'DSSS +sl =173 myloan');
    await expect(check(page)).toContainText('The only difference is the student loan. If you don’t have a student loan, ask Resources or your manager about it.');
    await expect(page.locator('#studentLoan')).toHaveValue('none');
});

test('paycalc: Your Settings say the loan has stopped and the payslip still takes one — it goes to where that is said', async ({ page }) => {
    await open(page, {}, { seed: { sl: 'plan1', sl_paid_off: '58' } }); await walkCheck(page, 'DSSS +sl');
    await expect(check(page)).toContainText('Your Settings say your student loan stopped from your 20 Nov payslip.');
    await walkCheck(page, 'loanstop'); await expect(page.locator('#slPaidOffFromTrigger')).toBeFocused();
});

// Without Year to Date figures the tax is out for everybody, and "The only difference is the tax" ended the check with the loan never found.
test('paycalc: no Year to Date figures and no loan chosen — before it ends on the tax, it asks whether the payslip takes one', async ({ page }) => {
    await open(page, {}, { ytd: false }); await walkCheck(page, 'SDD codeyes next S');
    await expect(check(page)).toContainText('Does yours take off a student loan too? This page has none.');
    await walkCheck(page, '+sl'); await expect(now(page)).toHaveText('Student Loans'); await expect(page.locator('#payCheckIn')).toBeVisible();
});

test('paycalc: what is half typed survives the page being worked out again, and what cannot be read says why once it is left', async ({ page }) => {
    await open(page);
    await walkCheck(page, 'DDSSS D');
    const box = page.locator('#payCheckIn');
    if (await page.evaluate(() => matchMedia('(pointer: coarse)').matches)) await expect(page.locator('#payCheck .pck-line--now:focus, #payCheck .pck-line--now :focus'), 'a phone’s keyboard waits to be asked for, and its screen reader is not sent to the top of the page').toHaveCount(1);
    else await expect(box).toBeFocused();
    await box.click();
    await box.pressSequentially('8.');
    await page.evaluate(() => { /** @type {HTMLElement} */ (document.getElementById('sunM')).dispatchEvent(new Event('input', { bubbles: true })); });   // the page worked out again
    await expect(box).toHaveValue('8.');
    await expect(box).toBeFocused();
    await box.pressSequentially('25.1');
    await expect(check(page), 'nothing flashes while it is typed').not.toContainText('Type the hours');
    await box.blur();
    await expect(check(page)).toContainText('Type the hours as your payslip prints them, for example 8.25');
    await expect(box).toHaveAttribute('aria-invalid', 'true');
    // WHICH BOX, AND WHY (WCAG 3.3.1): the words are the box's own description, ahead of its hint, and are said once, the box having been left.
    await expect(box).toHaveAttribute('aria-describedby', 'payCheckWhy payCheckInHint');
    await expect(page.locator('#payCheckSay')).toHaveText('Type the hours as your payslip prints them, for example 8.25');
    await box.fill('8:15');
    await expect(check(page)).toContainText('Payslip: 8h 15m');
    await expect(box).not.toHaveAttribute('aria-invalid', 'true');
    await expect(box).toHaveAttribute('aria-describedby', 'payCheckInHint');
    await expect(page.locator('#payCheckSay'), 'put right, a screen reader that reaches the line is not told the box is wrong').toHaveText('');
});

test('paycalc: the check from the keyboard — each answer moves to the next question, and a line that differs to its box; a finger’s keyboard is never raised', async ({ page }, info) => {
    await open(page);
    const focused = () => page.evaluate(() => { const e = /** @type {HTMLElement} */ (document.activeElement); return e.id || e.dataset.do || `${e.dataset.say} ${e.dataset.k}`; });
    await page.locator('#payCheck [data-say="diff"]').focus();
    await page.keyboard.press('Enter');
    await expect.poll(focused, 'which payslip theirs is').toBe('hours');
    await page.keyboard.press('Enter');
    await expect.poll(focused).toBe('same total');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Enter');
    await expect.poll(focused).toBe('same basic');
    await page.keyboard.press('Enter');
    await expect.poll(focused).toBe('same sat');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Enter');
    await expect.poll(focused).toBe(isTouchProject(info) ? 'diff sat' : 'payCheckIn');
});

// A LUMP THE ESTIMATE LEAVES OUT: until it is in, the two can never match, so the check offers it first, by the green note's own
// tick (the review of Release 7). On 12 Jan 2027 the 15 Jan payslip, which carries the 2025/26 premium, is in hand.
for (const size of [{ width: 375, height: 812 }, { width: 1366, height: 768 }]) {
    test(`paycalc ${size.width}: on a lump's payslip its green note sits under the take-home tile, and the check adds it before it asks`, async ({ page }, info) => {
        const errors = collectFatalErrors(page);
        await openInvented(page, { name: ME, clock: '2027-01-12T09:00:00Z', payday: '2027-01-15', size, seed: { ...variedPayslips(37, 49), ...YTD_15_JAN, hpp_actual_2025_26: '240.00' } });
        await expect(page.locator('#hppActiveBanner'), 'premise: the premium lands on this payslip').toBeVisible();
        const m = await page.evaluate(() => {
            const r = (/** @type {string} */ s) => { const b = /** @type {Element} */ (document.querySelector(s)).getBoundingClientRect(); return { top: b.top, bottom: b.bottom, left: b.left, right: b.right }; };
            return { legend: r('#payBreakLegend'), banner: r('#hppActiveBanner'), ledger: r('#summary'), tile: r('.result-net'), tabs: r('#tyTabs'), side: r('.pc-side'), work: r('.pc-work') };
        });
        expect(m.banner.top, 'under the share bar').toBeGreaterThanOrEqual(m.legend.bottom);
        expect(m.banner.bottom, 'and above the ledger').toBeLessThanOrEqual(m.ledger.top);
        // On a computer the grid is ASSERTED, then the tile measured against it. (Until 21 Dec 2026 a broken grid — the
        // result not beside the work columns — skipped the measurement silently; the touch projects keep the phone's.)
        if (size.width >= 1024 && !isTouchProject(info)) {
            expect(m.side.left, 'premise: the result is in column 3, beside the work columns').toBeGreaterThanOrEqual(m.work.right);
            expect(Math.abs(m.tile.top - m.tabs.top), `the tile at ${m.tile.top}px, the tabs at ${m.tabs.top}px`).toBeLessThanOrEqual(1);
        }
        await openCheck(page);
        await expect(check(page)).toContainText('This payslip should have your Holiday Pay Premium on it, and this estimate leaves it out. Add it first, so the two can match.');
        const was = poundsOf(await page.locator('#netDisplay').textContent());
        await walkCheck(page, 'add-hpp');
        await expect(page.locator('#hppBannerTick'), 'the green note’s own tick').toBeChecked();
        await expect(check(page)).toContainText('Your Holiday Pay Premium is added. Is this the same on yours now?');
        await expect(check(page), 'added, it is offered no more').not.toContainText('this estimate leaves it out');
        expect(poundsOf(await page.locator('#netDisplay').textContent())).toBeGreaterThan(was);
        await walkCheck(page, 'undo');
        await expect(page.locator('#hppBannerTick')).not.toBeChecked();
        await walkCheck(page, 'add-hpp DD');
        expect(await checkFigure(page, 'Holiday Pay Premium')).toBe(await summaryPounds(page, 'sum-hpp'));
        expect(errors, `fatal errors: ${errors.join(', ')}`).toHaveLength(0);
    });
}

// THE AUDIT, 29 DEC 2026, on the real page: what a tap writes, and what the keyboard and a finger do. Each was found by reading the card and shown in a browser
// before it was put right. The unit tests hold each rule (paycalc-check-card.test.mjs); these hold the wiring, to what is saved on the phone and what is drawn.
// The calendar's hours stand on this page in gold, saved nowhere, until the member acts (paycalc.md invariant 11). Asking a question again and Start again are not
// that act: they saved the whole form, gold hours with it, and the premium estimate moved on a tap that only looked.
test('paycalc: taking an answer back never saves the calendar’s gold hours — asking again and Start again keep the check’s own fields alone, and “Same” still vouches for the page', async ({ page }) => {
    const errors = collectFatalErrors(page), { pc, stored } = await open(page, { otH: 2, otM: 0 }, { docs: [] });
    const estimate = () => page.evaluate(k => localStorage.getItem(k), `${pc}hpp_est_2026_27`);
    /** The page again, the calendar now holding `docs`: its rest days come up in gold. */
    const again = async (/** @type {any[]} */ docs, /** @type {string} */ hours) => {
        await page.addInitScript(d => { const w = /** @type {any} */ (window); w.__E2E = { ...(w.__E2E || {}), docs: d }; }, docs);
        await page.reload(); await payPageReady(page);
        await expect(page.locator('#rdwH')).toHaveValue(hours);
        await expect(page.locator('#rdwH'), 'premise: the calendar’s, in gold, saved nowhere').toHaveClass(/roster-unsaved/);
        await openCheck(page);
    };
    await walkCheck(page, 'S');
    expect((await stored()).matched, 'premise: the match is kept').toMatch(/^bank:/);
    const before = await estimate();
    await again([RDW], '8');
    await check(page).locator('[data-again="bank"]').click();
    expect((await stored()).matched ?? '', 'asked again, the match is forgotten…').toBe('');
    expect(Number((await stored()).rdwH ?? 0), '…and the 8h nobody typed is not saved').toBe(0);
    expect(await estimate(), 'so the premium estimate has not moved').toBe(before);
    await walkCheck(page, 'S');
    expect(await stored(), '“Same” says this page is their payslip: the hours are theirs now').toMatchObject({ rdwH: 8 });
    const vouched = await estimate();
    expect(vouched, 'premise: saved hours do move the estimate').not.toBe(before);
    await again([RDW, { ...RDW, id: 'o2', date: '2026-12-01' }], '16');
    await walkCheck(page, 'restart');
    expect((await stored()).matched ?? '', 'Start again forgets the match…').toBe('');
    expect(await stored(), '…and saves no hours').toMatchObject({ rdwH: 8 });
    expect(await estimate()).toBe(vouched);
    expect(errors, `fatal errors: ${errors.join(', ')}`).toHaveLength(0);
});

// A change made AFTER the page was put right by hand lost its note and its Undo: the check still measured the take-home from before the hand edit.
test('paycalc: a change made after the page was edited by hand still says what it did, with an Undo of its own', async ({ page }) => {
    const { pc, stored } = await open(page, { rdwH: 8, otH: 2, otM: 0 }, { docs: [], ytd: false });
    const code = () => page.evaluate(k => localStorage.getItem(k), `${pc}code`);
    await walkCheck(page, 'S more !ot =2 add-missing');
    await expect(check(page).locator('[data-do="undo"]'), 'premise: the hours added can be taken out again').toHaveCount(1);
    await walkCheck(page, 'D');
    await page.locator('#otH').fill('5'); await page.locator('#otH').blur();
    await walkCheck(page, 'D codeno =1100L code');
    await expect(check(page)).toContainText('The tax code is now 1100L. Is this the same on yours now?');
    await expect(check(page).locator('[data-do="undo"]')).toHaveCount(1);
    expect(await code()).toBe('1100L');
    await walkCheck(page, 'undo');
    expect(await code(), 'Undo puts the code back…').toBe('1257L');
    await expect(page.locator('#otH'), '…and leaves what they typed by hand').toHaveValue('5');
    expect(await stored()).toMatchObject({ otH: 5 });
});

// Enter held down repeats, and each repeat fell on the "Same" the last answer had just put under the focus: one long press answered the bank too, and kept it.
test('paycalc: a held Enter answers one question — the key’s own repeat does not answer the next', async ({ page }) => {
    const { stored } = await open(page, {}, { ytd: false });
    const focused = () => page.evaluate(() => { const e = /** @type {HTMLElement} */ (document.activeElement); return e.id || e.dataset.do || `${e.dataset.say} ${e.dataset.k}`; });
    await page.locator('#payCheck .pck-line--now [data-say="same"]').focus();
    await page.keyboard.down('Enter');
    await expect.poll(focused, 'the bank is asked next, and the focus is on its “Same”').toBe('same bank');
    await page.keyboard.down('Enter'); await page.keyboard.down('Enter');   // still held: a second keydown without a keyup is the key's own repeat
    await expect(hintOf(page)).toHaveText('✓ Your pay before tax matches');
    expect((await stored()).matched, 'the pay before tax, and nothing after it').toMatch(/^total:[\d.]+$/);
    await page.keyboard.up('Enter');
    await page.keyboard.press('Enter');
    await expect(hintOf(page), 'let go and pressed again, it is an answer').toHaveText('✓ It matches');
    expect((await stored()).matched).toMatch(/^total:[\d.]+ bank:[\d.]+$/);
});

// The keyboard put away, the question it covered is brought back into view 300 ms on. It came back from under somebody who had gone to another box of the page.
test('paycalc: the question is brought back into view once the keyboard is put away — and never from under somebody who has gone to another box of the page', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 640 });
    await open(page);
    await walkCheck(page, 'DD');
    while (await now(page).textContent() !== 'Overtime 1.25') await walkCheck(page, 'S');
    await walkCheck(page, 'D');
    // Each time the check brings one of its own into view, counted: the page's scroll position would not show a call that had nowhere to move to.
    await page.evaluate(() => { const w = /** @type {any} */ (window), real = Element.prototype.scrollIntoView; w.__brought = 0;
        Element.prototype.scrollIntoView = function (...a) { if (this.closest('#payCheck')) w.__brought++; return real.apply(this, /** @type {any} */ (a)); }; });
    const brought = () => page.evaluate(() => /** @type {number} */ (/** @type {any} */ (window).__brought));
    const box = page.locator('#payCheckIn');
    await box.click(); await box.pressSequentially('5');
    await box.blur();
    await expect.poll(brought, 'the box left for nothing else: the question is brought back').toBeGreaterThan(0);
    const then = await brought();
    await box.click(); await box.pressSequentially('5');
    await page.locator('#otM').click();
    await page.waitForTimeout(450);   // longer than the card waits (300 ms): a call that must NOT come cannot be polled for
    expect(await brought(), 'gone to another box: nothing pulls the page back').toBe(then);
    await expect(page.locator('#otM')).toBeFocused();
});

// MEASURED, 29 DEC 2026: on three phones of six the question came to the screen's top edge after a change, and the note over it ("Overtime is now 3h… Undo") was just out
// of sight above. The note says what the page has just changed, asks the question, and has the only Undo.
test('paycalc: after a change the note comes into view with the question under it, Undo and all — and after “Yes”, with the next line’s', async ({ page }) => {
    const errors = collectFatalErrors(page);
    await page.setViewportSize({ width: 360, height: 640 });
    await open(page, { otherAdj: -50 });
    const note = check(page).locator('.pck-lead', { has: page.locator('[data-do="undo"]') }), same = check(page).locator('.pck-line--now [data-say="same"]');
    /** Both on the screen, whole, and the question clear of the take-home bar. @param {RegExp} words @param {string} line */
    const bothSeen = async (words, line) => {
        await expect(note).toHaveText(words);
        await expect(note, `${line}: the note, whole`).toBeInViewport({ ratio: 1 });
        await expect.poll(async () => (await note.boundingBox())?.y ?? -1, `${line}: with air over it, and all of Undo’s press area`).toBeGreaterThanOrEqual(15);
        await expect(same, `${line}: the question’s answers, whole`).toBeInViewport({ ratio: 1 });
        await expect.poll(() => page.evaluate(() => /** @type {Element} */ (document.querySelector('#payCheck .pck-line--now [data-say="same"]')).getBoundingClientRect().bottom
            <= /** @type {Element} */ (document.getElementById('stickyTotal')).getBoundingClientRect().top), `${line}: and not under the take-home bar`).toBe(true);
    };
    // An hours line, well down the list: the page changes to the payslip's hours, and the bank is asked again at the top of the card.
    await walkCheck(page, 'DD');
    while (await now(page).textContent() !== 'Overtime 1.25') await walkCheck(page, 'S');
    await walkCheck(page, 'D =3 theirs');
    await bothSeen(/^Overtime is now 3h, not 6h 30m\. Is this the same on yours now\? Undo$/, 'Overtime, taken as the payslip’s');
    await expect(now(page)).toHaveText('Credited to Bank');
    // "Yes": the note is at the top of the card, and the question is the next line's, further down.
    await walkCheck(page, 'undo restart DD');
    const theirs = (await checkFigure(page, 'Basic Pay') - 50).toFixed(2);
    await walkCheck(page, `D =${theirs} claim`);
    await bothSeen(/^Basic Pay is now £[\d,]+\.\d\d\. Undo$/, 'after “Yes”');
    await expect(onSaturdays(page)).toBeVisible();
    // "Use £…": the bank is asked again.
    await walkCheck(page, `undo =${(Number(theirs) - 20).toFixed(2)} apart move`);
    await bothSeen(/^Basic Pay is now £[\d,]+\.\d\d\. Is this the same on yours now\? Undo$/, 'after “Use £…”');
    expect(errors).toHaveLength(0);
});

// "-12.50" on an hours line of a payslip with no Hours column is money taken OFF. It was read as £12.50 of pay, and offered as hours to change the page to.
test('paycalc: on a payslip with no Hours column a minus before the £ is not read as pay — nothing is offered, and once the box is left it says how to type an amount', async ({ page }) => {
    await open(page);
    await walkCheck(page, 'D plain D');
    for (let i = 0; i < 8 && await check(page).locator('.pck-line--now[data-line="ot"]').count() === 0; i++) await walkCheck(page, 'S');
    await expect(now(page)).toHaveText('Overtime 1.25');
    const half = (await checkFigure(page, 'Overtime 1.25') / 2).toFixed(2), box = page.locator('#payCheckIn');   // 6h 30m on this page
    await walkCheck(page, `D =-${half}`);
    await expect(page.locator('#payCheckWhich button'), 'not “Payslip: 3h 15m”: money taken off is not hours worked').toHaveCount(0);
    await box.blur();
    await expect(page.locator('#payCheckWhich')).toContainText('Type the amount in pounds and pence, for example 1,234.56');
    await expect(box).toHaveAttribute('aria-invalid', 'true');
    await box.fill(half);
    await expect(check(page).getByRole('button', { name: /^Payslip: 3h 15m\b/ }), 'the same figure without the minus is pay, and is read').toBeVisible();
});

// THE AUDIT, 29 DEC 2026 (the rules, on the real page). A rostered Saturday paid as an ordinary day puts its hours into Basic Pay, which moves it by about what
// the next grade's rate would: the check said "That's the CES rate" and offered to price the whole payslip at it.
test('paycalc: Basic Pay says nothing of another grade’s rate while the Saturday line is not yet the same — and asks, for the same figure, once it is', async ({ page }) => {
    const pc = await openInvented(page, { name: ME, clock: '2026-12-19T09:00:00Z', payday: '2026-12-18', docs: [RDW],
        seed: { p59: savedHours({ satH: 14, otH: 6, otM: 30, rdwH: 0 }), grade: 'ces', grade_from: '50', ...YTD_18_DEC } });
    await walkCheck(page, 'DD');
    const asCes = await checkFigure(page, 'Basic Pay');   // worked out by the page itself, given the supervisor's grade in Settings, then put back
    await page.evaluate(pre => ['grade', 'grade_from'].forEach(k => localStorage.removeItem(pre + k)), pc);
    await page.reload(); await payPageReady(page);
    await walkCheck(page, 'DD');
    expect(asCes, 'premise: the grade moves Basic Pay').toBeGreaterThan(await checkFigure(page, 'Basic Pay') + 20);
    await walkCheck(page, `D =${asCes}`);
    const which = page.locator('#payCheckWhich');
    await expect(which.getByRole('button', { name: /^Use £/ })).toBeVisible();
    await expect(which).not.toContainText('rate');
    await expect(check(page).locator('[data-do="rate"]'), 'nothing to press that would price the whole payslip at another grade').toHaveCount(0);
    await expect(check(page).locator('.pck-line--now')).toContainText('Rostered Saturday hours come out of Basic Pay. If that line is different too, start there:');
    await check(page).locator('.pck-chips [data-open="sat"]').click();
    await walkCheck(page, `S =${asCes}`);
    await expect(which).toContainText('That’s the CES rate, and this page has you as a CEA. Which is right?');
    await expect(check(page).locator('[data-do="rate"]')).toHaveCount(1);
});

// With an Hours column a line is printed for each week, to two places, and the hint says "Add them together": three weeks of 7h 40m print as 7.67 each and come
// to 23.01, which was read as 23h 1m and asked about as a difference, on a payslip that was right.
test('paycalc: a line printed once a week and added up a minute out is this page’s hours — 23.01 for 23h is rounding, counted as the same, and two minutes out is still asked about', async ({ page }) => {
    const { stored } = await open(page, { rdwH: 23 }, { docs: [] });
    await walkCheck(page, 'DD');
    while (await now(page).textContent() !== 'RDW 1.25') await walkCheck(page, 'S');
    await walkCheck(page, 'D =23.01');
    const which = page.locator('#payCheckWhich'), box = page.locator('#payCheckIn');
    await expect(which).toContainText('That’s only a minute out, which is rounding: each week’s line is rounded on its own. If the money is only pence out, that’s rounding too.');
    await expect(which.getByRole('button', { name: /^Payslip:/ }), 'nothing offers to put 23h 1m on this page').toHaveCount(0);
    await box.fill('23.03');
    await expect(which.getByRole('button', { name: /^Payslip: 23h 2m\b/ }), 'two minutes is more than rounding makes').toBeVisible();
    await box.fill('23.01');
    await walkCheck(page, 'count');
    await expect(check(page).locator('.pck-line--now[data-line="rdw"]'), 'counted as the same, the check goes on').toHaveCount(0);
    await expect(page.locator('#rdwH')).toHaveValue('23');
    expect((await stored()).askAbout ?? '', 'and nothing is kept to ask about').toBe('');
});

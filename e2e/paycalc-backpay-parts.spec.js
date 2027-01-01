// @ts-check
/**
 * paycalc-backpay-parts.spec.js — the back-pay card after Release 2 of the Pay Calculator evolution plan, in a real
 * browser: the premium card's four parts on the 2026/27 award (sketch S3). Part 1 says the payslip that pays the
 * award is not one of the backdated months; part 2 is the lump, "roughly", with how many payslips have hours; part 3's
 * first row says how many of April's days count (C9); part 4 takes the figure printed on the payslip and keeps the
 * ESTIMATE beside it — estimate, your payslip, and the difference in words (C6) — while the typed figure stays the
 * lump the take-home's tick adds, saved in the same blob as before. The rules are unit-tested through the real
 * calcBackPay (paycalc-backpay.test.mjs); what only a page shows is the wiring: the rendered £, the tick, the stored
 * keys and the link to Year to Date.
 *
 * The member is invented (test-fixtures/invented-members.mjs), served into the real roster file. The clock is pinned
 * to 24 Aug 2026 — the 28 Aug award payslip is in hand from its cut-off — and `__E2E.docs` is empty, so the calendar's
 * suggestions are the base roster's alone. Every payslip in the window has hours saved, so the card names none
 * missing and the result card's "fill in your hours" line stays away (C11).
 */
import { test, expect } from './fixtures.js';
import { collectFatalErrors } from './helpers.js';
import { poundsOf, engineTakeHome, summaryPounds, penniesApart, openInvented, openCheck, variedPayslips } from './paycalc-helpers.js';

const CEA = { name: 'B. Backpayexample', currentWeek: 1, rosterType: 'main', role: 'CEA' };

// The award window: 2026/27's payslips paid before the 28 Aug award payslip — internal p50 (10 Apr) to p54 (31 Jul).
const WINDOW = variedPayslips(50, 54);

/**
 * Sign the member in at 24 Aug 2026, seed their storage ONCE, and open the 28 Aug payslip with the back-pay card open.
 * @param {import('@playwright/test').Page} page @param {Record<string, string>} seed @returns {Promise<string>} the key prefix
 */
async function open(page, seed) {
    const pc = await openInvented(page, { name: CEA.name, fields: CEA, clock: '2026-08-24T09:00:00Z', payday: '2026-08-28', seed });
    if (!await page.locator('#backPayBody').evaluate(el => el.classList.contains('open'))) {
        await page.locator('#backPayCardToggle .collapse-chevron').click();
    }
    await expect(page.locator('#backPayBody')).toHaveCSS('visibility', 'visible');
    return pc;
}

/** "£1,234.56" for a figure, as the page formats one. @param {number} n */
const money = n => `£${n.toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

test('back pay (S3): the four parts on the award payslip — April’s days, the lines to add, and the estimate kept beside the payslip’s figure', async ({ page }) => {
    const errors = collectFatalErrors(page);
    const pc = await open(page, WINDOW);

    // 1 · When, and for what: the paid-in payslip excluded in words.
    await expect(page.locator('#bpAwardScope')).toContainText('The 2026/27 pay award was paid on your 28 August 2026 payslip');
    await expect(page.locator('#bpAwardScope')).toContainText('That payslip already paid the new rate, so it was not one of the backdated months.');
    await expect(page.locator('#bpAwardScope'), 'the figure is part 2’s alone').not.toContainText('£');

    // 2 · How much: the worked-out lump, rough, with the payslips it is from.
    await expect(page.locator('#bpModeCompute'), 'premise: the current award is worked out by default').toBeChecked();
    await expect(page.locator('#backPayTotalQ')).toHaveText('roughly');
    await expect(page.locator('#backPayTotalBasis')).toHaveText('From your payslips · 5 of 5 entered · 🔒 rates on record');
    const estimate = poundsOf(await page.locator('#backPayTotalAmt').textContent());
    expect(estimate, 'premise: a lump worked out from the hours').toBeGreaterThan(100);

    // 3 · April's row says how many of its days count (C9) — under its date, and the rows add up to the tile.
    await page.locator('#bpBreakdownBtn').click();
    const rows = page.locator('#backPayRows .bp-row');
    await expect(rows).toHaveCount(5);
    await expect(rows.first().locator('.bp-lbl')).toHaveText(/^10 Apr · P\d+ · This estimate counts the 4 days from 1 April$/);
    await expect(rows.nth(1).locator('.bp-row-note')).toHaveCount(0);
    const rowSum = (await rows.locator('.bp-val').allTextContents()).reduce((a, t) => a + poundsOf(t), 0);
    expect(Math.round(rowSum * 100)).toBe(Math.round(estimate * 100));
    // Opened at one width and resized to the next: the rows rewrap, and the last was clipped by the first width's height.
    const was = page.viewportSize();
    const clipped = () => page.locator('#backPayRows').evaluate(async e => {
        await new Promise(r => setTimeout(r, 500));   // the cards move into columns after the resize, and the height animates
        return e.scrollHeight - e.clientHeight;
    });
    for (const [from, to] of [[568, 320], [1024, 1440]]) {
        await page.locator('#bpBreakdownBtn').click();
        await page.setViewportSize({ width: from, height: 900 });
        await page.locator('#bpBreakdownBtn').click();
        await expect.poll(clipped, `premise: whole at ${from}px`).toBeLessThanOrEqual(1);
        await page.setViewportSize({ width: to, height: 900 });
        // Polled: the watch rides the rendering loop, which headless WebKit throttles (overlay-panel-scroll.js).
        await expect.poll(clipped, { message: `the last row is clipped from ${from}px to ${to}px`, timeout: 10_000 }).toBeLessThanOrEqual(1);
    }
    if (was) await page.setViewportSize(was);

    // Every payslip's hours are in, so the result card asks for none (C11).
    await expect(page.locator('#bpActiveBanner')).toBeVisible();
    await expect(page.locator('#bpBannerNote')).toBeHidden();

    // 4 · When your payslip arrives: the figure printed on it, every back-pay line added together (C7)…
    await page.locator('#bpModeManual').check();
    await expect(page.locator('#bpManualHint')).toHaveText('Add together every back-pay line on your 28 August 2026 payslip. '
        + 'It may be split across basic pay, overtime, RDW and London Allowance.');
    await expect(page.locator('#bpLedger'), 'nothing typed, no rows').toBeHidden();
    await page.locator('#bpManualAmt').fill('402.75');
    // …and the estimate is KEPT beside it (C6), with the difference in words.
    const gap = Math.round((estimate - 402.75) * 100) / 100;
    expect(gap, 'premise: the payslip’s figure is below the estimate').toBeGreaterThan(0);
    await expect(page.locator('#bpLedgerEst')).toHaveText(money(estimate));
    await expect(page.locator('#bpLedgerPayslip')).toHaveText('£402.75');
    await expect(page.locator('#bpLedgerDiff')).toHaveText(`${money(gap)} less`);
    await expect(page.locator('#bpLedgerHint')).toHaveText(`Your payslip’s back pay is ${money(gap)} less than the estimate. `
        + 'Check you added every back-pay line. If you did, and the gap is more than a few pounds, ask Resources or your manager.');
    // The tile is the typed figure, no longer "roughly"; the breakdown belongs to compute mode.
    await expect(page.locator('#backPayTotalAmt')).toHaveText('£402.75');
    await expect(page.locator('#backPayTotalQ')).toBeHidden();
    await expect(page.locator('#backPayTotalBasis')).toHaveText('From your 28 August 2026 payslip');

    // The TYPED figure is the lump the tick adds, exactly as manual mode added it before (opt-in, off by default).
    const before = poundsOf(await page.locator('#netDisplay').textContent());
    await expect(page.locator('#bpBannerText')).toContainText('£402.75');
    await page.locator('#bpBannerTick').check();
    await expect(page.locator('#bpBannerText')).toContainText('✓ Includes back pay lump sum of £402.75');
    await expect.poll(async () => poundsOf(await page.locator('#netDisplay').textContent())).toBeGreaterThan(before);
    // The TYPED figure, to the penny: the take-home with it and without it are each the engine's for their own Taxable
    // Pay, £402.75 apart. ("Rose by less than £402.75" passed the estimate added in its place: taxed, it is less too.)
    const takeHome = await engineTakeHome(page, '2026/27');
    const taxable = await summaryPounds(page, 'sum-after-pension');
    expect(penniesApart(poundsOf(await page.locator('#netDisplay').textContent()), takeHome(taxable)), 'ticked: the engine’s take-home').toBe(0);
    expect(penniesApart(before, takeHome(taxable - 402.75)), 'the take-home rose by the TYPED figure, taxed — never the estimate').toBe(0);
    await expect(page.locator('#bpLedgerEst'), 'ticking moves no row').toHaveText(money(estimate));

    // The same blob as before Release 2: no new key, no new field.
    const stored = await page.evaluate((prefix) => Object.keys(localStorage).filter(k => k.startsWith(`${prefix}bp_`)), pc);
    expect(stored).toEqual([`${pc}bp_state_2026_27`]);
    const blob = JSON.parse(await page.evaluate(k => localStorage.getItem(k) ?? 'null', `${pc}bp_state_2026_27`));
    expect(Object.keys(blob).sort()).toEqual(['grade', 'inc', 'manual', 'mode', 'newL', 'newR', 'oldL', 'oldR', 'paidIn', 'pct', 'year']);
    expect(blob).toMatchObject({ year: '2026/27', mode: 'manual', manual: '402.75', inc: '1' });

    // How it is taxed (C8), and the way to the Year to Date box on this payslip.
    await expect(page.locator('#backPayNotice')).toContainText('The lump was taxed as pay on that one payslip, so its tax depends on your pay for the year so far.');
    await expect(page.locator('#backPayNotice')).not.toContainText('in full');
    await page.locator('#backPayNotice .bp-ytd-link').click();
    await expect(page.locator('#ytdPay')).toBeFocused();

    // Back to hours: the rows go, the worked-out lump comes back unchanged.
    await page.locator('#bpModeCompute').check();
    await expect(page.locator('#bpLedger')).toBeHidden();
    await expect(page.locator('#backPayTotalAmt')).toHaveText(money(estimate));
    expect(errors, `fatal errors: ${errors.join(', ')}`).toHaveLength(0);
});

test('back pay (C11): a payslip with no hours is named on the card, and only then does the result card ask for hours', async ({ page }) => {
    const errors = collectFatalErrors(page);
    const { p52: _gone, ...fourOfFive } = WINDOW;   // 5 Jun's hours not entered
    await open(page, fourOfFive);
    await expect(page.locator('#backPayTotalBasis'))
        .toHaveText('From your payslips · 4 of 5 entered · payslips with no hours count basic pay and London Allowance only · 🔒 rates on record');
    await expect(page.locator('#backPayNotice')).toContainText('No hours are saved for 5 Jun');
    await expect(page.locator('#bpBannerNote')).toHaveText('For the best estimate, fill in your hours on each payslip back to 1 April 2026.');

    // The figure typed from the payslip: the estimate beside it says it is basic pay only for that payslip, so a
    // payslip figure above it never reads as payroll's mistake.
    await page.locator('#bpModeManual').check();
    await page.locator('#bpManualAmt').fill('650.00');
    await expect(page.locator('#bpLedgerDiff')).toHaveText(/ more$/);
    await expect(page.locator('#bpLedgerHint')).toHaveText(/^Your payslip’s back pay is £[\d,.]+ more than the estimate\. 1 payslip has no hours saved, so the estimate counts only the rise on its basic pay and London Allowance, and may be low\.$/);
    expect(errors, `fatal errors: ${errors.join(', ')}`).toHaveLength(0);
});

// The roster's own changes of grade never fall inside an award's months; one chosen by hand can (audit, 26 Dec 2026).
test('back pay: a grade chosen by hand part-way through the award’s months is said, as every payslip is priced at the later one', async ({ page }) => {
    const errors = collectFatalErrors(page);
    await open(page, { ...WINDOW, grade: 'ces', grade_from: '53' });
    await expect(page.locator('#backPayNotice')).toContainText('Your grade changed during these months. This works them all out at CES rates, so your lump sum may be a little different.');
    await page.locator('#gradeSelect').evaluate(s => { /** @type {HTMLSelectElement} */ (s).value = 'roster'; s.dispatchEvent(new Event('change', { bubbles: true })); });
    await expect(page.locator('#backPayNotice')).not.toContainText('Your grade changed');
    expect(errors).toHaveLength(0);
});

test('back pay: the payslip check offers the lump before its first question, until it is added', async ({ page }) => {
    const errors = collectFatalErrors(page);
    await open(page, WINDOW);
    await openCheck(page);
    const add = page.locator('#payCheck [data-do="add-bp"]');
    await expect(page.locator('#payCheck')).toContainText('This payslip should have your pay rise back pay on it');
    await add.click();
    await expect(add).toHaveCount(0);
    await expect(page.locator('#bpBannerTick')).toBeChecked();
    expect(errors).toHaveLength(0);
});

// Owner, 16 Dec 2026: the hedge had only its words tested, never that the page asks for them.
test('back pay: a year whose award has no date is "Estimated … could land", on the green note and in the take-home', async ({ page }) => {
    const errors = collectFatalErrors(page);
    await openInvented(page, { name: CEA.name, fields: CEA, clock: '2027-09-10T09:00:00Z', payday: '2027-08-27', seed: { ...variedPayslips(63, 69), setup_2027_28: '1' } });
    await page.locator('#backPayCardToggle .collapse-chevron').click();
    for (const [id, v] of [['oldRate', '21.49'], ['newRateInput', '22.20'], ['oldLondon', '286.10'], ['newLondon', '296']]) await page.locator(`#${id}`).fill(v);
    await page.locator('#backPayPeriod').evaluate(s => { /** @type {HTMLSelectElement} */ (s).value = '68'; s.dispatchEvent(new Event('change', { bubbles: true })); });
    await expect(page.locator('#bpBannerText')).toHaveText(/^ℹ️ Estimated back pay lump sum of £[\d,.]+ could land on this payslip/);
    await page.locator('#bpBannerTick').check();
    await expect(page.locator('#bpBannerText')).toHaveText(/Includes estimated back pay lump sum of £/);
    await expect(page.locator('#summary .sum-bp')).toContainText(/estimate/i);
    await expect(page.locator('#netLabel')).toHaveText('💷 Estimated take-home pay (includes estimated back pay)');
    // The wrong payslip picked, then put right, leaves the member's own figure where it was.
    await page.locator('#bpModeManual').check();
    await page.locator('#bpManualAmt').fill('333.33');
    const pick = (/** @type {string} */ n) => page.locator('#backPayPeriod').evaluate((s, v) => { /** @type {HTMLSelectElement} */ (s).value = v; s.dispatchEvent(new Event('change', { bubbles: true })); }, n);
    await pick('72');
    await expect(page.locator('#bpModeManual'), 'a payslip nobody can have').toBeDisabled();
    await pick('68');
    await expect(page.locator('#bpModeManual')).toBeChecked();
    await expect(page.locator('#backPayTotalAmt')).toHaveText('£333.33');
    expect(errors).toHaveLength(0);
});

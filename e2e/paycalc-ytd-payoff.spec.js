// @ts-check
/**
 * paycalc-ytd-payoff.spec.js — Year to Date's two jobs on the page (Pay Calculator evolution plan, Release 3).
 *
 * C4: figures that fit changed an ordinary take-home by pennies, a member read "it did nothing", and on a lump's
 * payslip they were worth pounds that nothing said. The line under Income Tax now says it. Its words are unit-tested
 * (paycalc-ytd-payoff.test.mjs); THIS pins the wiring through calculate(): that the line follows what computeTax DID
 * — never the boxes — on the payslip after the source, and nowhere else; that its "not £X" is the tax this payslip
 * alone takes on the page itself; and that a refund or a pay-limited payslip leaves it to the Income Tax row's own note.
 *
 * C5: the chip read "not in use" on the payslip the figures were copied from, and on the year's last payslip whose
 * Taxable Pay the premium's rough estimate reads. Now the source payslip points on (owner's call 12), and "For the
 * premium" says whether the premium uses them — read from the SAVED source, never from the boxes.
 *
 * The member is invented (test-fixtures/invented-members.mjs); the states are the same-£ guard's (e2e/paycalc-same-
 * pounds.spec.js), which holds every £ still while this release changes words: this file asserts the words.
 */
import { test, expect, withInventedMember } from './fixtures.js';
import { collectFatalErrors, seedSession } from './helpers.js';
import { PT_QUIET, payPageReady, poundsOf } from './paycalc-helpers.js';
import { memberSlug } from '../paycalc-migrations.js';

/** A saved payslip in the page's own schema, with a few extra hours. @param {number} n */
const savedPayslip = n => ({ satH: n % 3 === 0 ? 7 : 0, satM: 0, sunH: 0, sunM: 0, bhH: 0, bhM: 0, bhOtH: 0, bhOtM: 0,
    otH: 2, otM: 0, rdwH: n % 2 ? 8 : 0, rdwM: 0, boxH: 0, boxM: 0, peer: 0, slSkip: false, otherAdj: 0, noSpecialHours: false,
    actualNet: null, actualGross: null, actualTax: null, actualNi: null, actualPension: null });
/** @param {number} from @param {number} to */
const payslips = (from, to) => Object.fromEntries(Array.from({ length: to - from + 1 }, (_, i) => [`p${from + i}`, savedPayslip(from + i)]));
/** @param {string} year @param {string} src @param {string} pay @param {string} tax */
const ytd = (year, src, pay, tax) => {
    const y = year.replace('/', '_');
    return { [`ytd_src_${y}`]: src, [`ytd_pay_${y}`]: pay, [`ytd_tax_${y}`]: tax };
};
const Y2526 = payslips(37, 49), Y2627 = payslips(50, 59);

/**
 * Open `payday` as an invented main-line CEA on `clock`, with `seed` in their storage (once).
 * @param {import('@playwright/test').Page} page @param {string} clock @param {string} payday @param {Record<string, unknown>} seed
 */
async function open(page, clock, payday, seed) {
    const name = await withInventedMember(page, { name: 'P. Payexample', currentWeek: 1, rosterType: 'main', role: 'CEA' });
    const pc = `myb_pc_${memberSlug(name)}_`;
    await page.clock.setFixedTime(new Date(clock));
    await seedSession(page, name);
    await page.addInitScript(PT_QUIET);
    const s = Object.fromEntries(Object.entries({ setup: '1', setup_2025_26: '1', setup_2026_27: '1', code: '1257L', ...seed })
        .map(([k, v]) => [`${pc}${k}`, typeof v === 'string' ? v : JSON.stringify(v)]));
    await page.addInitScript((kv) => {
        if (sessionStorage.getItem('__payoff_seeded')) return;
        sessionStorage.setItem('__payoff_seeded', '1');
        for (const [k, v] of Object.entries(kv)) localStorage.setItem(k, v);
    }, s);
    await page.goto(`/paycalc.html?payday=${payday}`);
    await payPageReady(page);
}

const line = (/** @type {import('@playwright/test').Page} */ page) => page.locator('#ytdPayoffLine');
const taxRow = (/** @type {import('@playwright/test').Page} */ page) => page.locator('#summary [data-row="sum-tax"] > .val');

// ── C4: WHAT THE FIGURES CHANGED ─────────────────────────────────────────────────────────────────
// 15 Jan 2027, the premium ticked, figures from 18 Dec (the year's 10th payslip): £9,000 of Taxable Pay by then — a
// colleague back from a long unpaid absence — is under ten payslips' tax-free pay, so 1257L took £0.00 and the pair FITS
// (invariant 18). The tax-free pay not yet used is what makes the cumulative tax smaller than this payslip's alone.
test('Year to Date (C4): on a lump’s payslip the line says how much less, and its "not" figure is this payslip alone', async ({ page }) => {
    const errors = collectFatalErrors(page);
    await open(page, '2027-01-20T09:00:00Z', '2027-01-15', { ...Y2526, ...Y2627, hpp_inc_2025_26: '1', ...ytd('2026/27', '59', '9000', '0.00') });
    await expect(page.locator('#ytdStatusChip'), 'premise: the figures fit, so they are used').toHaveText('✓ in use');
    await expect(page.locator('#summary [data-row="sum-hpp"]'), 'premise: the premium is on this payslip').toBeVisible();
    const words = await line(page).textContent() ?? '';
    const m = words.match(/^With your Year to Date figures, this payslip’s Income Tax is £([\d,]+\.\d{2})\u00a0less \(£([\d,]+\.\d{2}), not £([\d,]+\.\d{2}) worked out from this payslip alone\)\.$/);
    expect(m, `the line names the size and both figures: "${words}"`).not.toBeNull();
    const [size, withThem, alone] = (m ?? []).slice(1).map(poundsOf);
    expect(withThem, 'the figure it calls "with them" is the Income Tax row’s').toBe(poundsOf(await taxRow(page).textContent()));
    expect(Math.round((alone - withThem) * 100) / 100, 'the size is the difference').toBe(size);
    expect(size, 'more than the £2 fit tolerance: pounds, not pence').toBeGreaterThan(2);
    await expect(line(page).locator('strong'), 'the size in words, never a minus').toHaveText(/^£[\d,.]+\u00a0less$/);
    await expect(page.locator('#summary [data-row="sum-tax"]'), 'the line says in full what the tag said').not.toContainText('adjusted from payslip');

    // THIS PAYSLIP ALONE, ON THE PAGE: a month 1 code prices the payslip on its own (computeTax's standard path), so
    // the Income Tax row then IS the figure the line called "worked out from this payslip alone" — and the line goes.
    await page.locator('#settingsToggle .collapse-chevron').click();
    await page.locator('#taxCode').fill('1257L M1');
    await expect(line(page), 'a week 1 / month 1 code does not use the figures').toHaveCount(0);
    await expect.poll(async () => poundsOf(await taxRow(page).textContent()), 'the "not" figure is this payslip alone').toBe(alone);
    expect(errors).toHaveLength(0);
});

// Figures from 23 Oct (p57) that fit 1257L, on 20 Nov: an ordinary payslip moves by pennies, and the line says so calmly.
test('Year to Date (C4): on an ordinary payslip the line says "about the same", and on the source payslip nothing', async ({ page }) => {
    const errors = collectFatalErrors(page);
    await open(page, '2026-12-19T09:00:00Z', '2026-11-20', { ...Y2526, ...Y2627, ...ytd('2026/27', '57', '21000', '2651.80') });
    await expect(page.locator('#ytdStatusChip'), 'premise: in use').toHaveText('✓ in use');
    await expect(line(page)).toHaveText(/^With your Year to Date figures, this payslip’s Income Tax is (about the same as this payslip alone \(£[01]\.\d{2}\u00a0(less|more)\)|the same as worked out from this payslip alone)\.$/);

    // The payslip they came from: never used there (rule 5), so no line however full the boxes are.
    await page.goto('/paycalc.html?payday=2026-10-23');
    await payPageReady(page);
    await expect(page.locator('#ytdPay'), 'premise: the boxes are full').toHaveValue('21000');
    await expect(line(page)).toHaveCount(0);
    // C5, call 12: the chip there points on to the payslip that uses them — sunken, never the orange "not in use".
    await expect(page.locator('#ytdStatusChip')).toHaveText('→ your 20 Nov payslip');
    await expect(page.locator('#ytdStatusChip')).toHaveClass(/ytd-status-chip--plain/);
    await expect(page.locator('#ytdUptoNote')).toHaveText('Copied from this payslip — used on your 20 Nov payslip, the next one.');
    expect(errors).toHaveLength(0);
});

test('Year to Date (C4): figures that do not fit the code leave the line out', async ({ page }) => {
    const errors = collectFatalErrors(page);
    // A misfit: Tax Paid far under what the code takes, so this payslip is taxed on its own (invariant 18).
    await open(page, '2026-12-19T09:00:00Z', '2026-11-20', { ...Y2526, ...Y2627, ...ytd('2026/27', '57', '21000', '2000.00') });
    await expect(page.locator('#ytdStatusChip')).toHaveText('not in use');
    await expect(page.locator('#summary [data-row="sum-tax-misfit"]'), 'premise: the misfit sentence').toBeVisible();
    await expect(line(page)).toHaveCount(0);
    expect(errors).toHaveLength(0);
});

test('Year to Date (C4): a refund leaves the line to the Income Tax row’s refund note', async ({ page }) => {
    const errors = collectFatalErrors(page);
    // Fitting figures, and the 20 Nov payslip's pay cut by an absence deduction, so the year is over-collected: the
    // estimate keeps the deduction at £0 and never nets the refund, so "less" would read as money the payslip pays.
    await open(page, '2026-12-19T09:00:00Z', '2026-11-20',
        { ...Y2526, ...Y2627, p58: { ...savedPayslip(58), otherAdj: -3000 }, ...ytd('2026/27', '57', '21000', '2651.80') });
    await expect(page.locator('#ytdStatusChip'), 'premise: the figures fit').toHaveText('✓ in use');
    await expect(page.locator('#summary [data-row="sum-tax-refund"]'), 'premise: the refund note').toBeVisible();
    await expect(line(page)).toHaveCount(0);
    expect(errors).toHaveLength(0);
});

test('Year to Date (C4): figures asking for more tax than the payslip pays leave the line to the row’s own warning', async ({ page }) => {
    const errors = collectFatalErrors(page);
    // A Taxable Pay no first payslip could carry, on the year's first payslip (nothing before it to fit against).
    await open(page, '2026-04-05T09:00:00Z', '2026-04-10', { ...Y2526, ...ytd('2026/27', '49', '25142.72', '348.00') });
    await expect(page.locator('#summary [data-row="sum-tax"]'), 'premise: pay-limited').toContainText('ask for more tax than this payslip pays');
    await expect(line(page)).toHaveCount(0);
    expect(errors).toHaveLength(0);
});

// ── C5: FOR THE PREMIUM — FROM THE SAVED SOURCE, ON EVERY PAYSLIP OF THE YEAR ─────────────────────────
// The route the January notice sends members down: the 13 Mar 2026 payslip's Taxable Pay, the year's last, for the
// premium's rough estimate. The chip read "not in use" there. £43,000 / £6,084.20 is the same-£ guard's rough case.
const MAR13 = { ...Y2526, ...ytd('2025/26', '49', '43000', '6084.20') };

test('Year to Date (C5): with the rough estimate chosen, the year’s last payslip says "✓ for the premium", and so does every payslip of the year', async ({ page }) => {
    const errors = collectFatalErrors(page);
    await open(page, '2026-03-20T09:00:00Z', '2026-03-13', { ...MAR13, hpp_mode_2025_26: JSON.stringify({ mode: 'ytd', exact: '' }) });
    await expect(page.locator('#ytdStatusChip')).toHaveText('✓ for the premium');
    await expect(page.locator('#ytdStatusChip')).toHaveClass(/ytd-status-chip--live/);
    await expect(page.locator('#ytdPremiumNote')).toHaveText('✓ Used by your 2025/26 rough estimate of the Holiday Pay Premium, which reads the Taxable Pay above.');
    await expect(page.locator('#ytdUptoNote')).toContainText('the last payslip of 2025/26, so no later payslip uses them for tax');
    await page.goto('/paycalc.html?payday=2025-11-21');
    await payPageReady(page);
    await expect(page.locator('#ytdPremiumNote'), 'the rough route reads the pair whichever payslip is on screen').toContainText('Used by your 2025/26 rough estimate');
    await expect(page.locator('#ytdStatusChip')).toHaveText('✓ for the premium');
    expect(errors).toHaveLength(0);
});

// The same figures with the premium on its default source (the hours): the premium does not read them, so the shut
// card says nothing at all — never orange — and "For the premium" says what it comes from. The box contents are the
// same as above, so a status worked out from them would say "used" here.
test('Year to Date (C5): 13 Mar with the hours source — the chip is quiet and "For the premium" says not used', async ({ page }) => {
    const errors = collectFatalErrors(page);
    await open(page, '2026-03-20T09:00:00Z', '2026-03-13', MAR13);
    await expect(page.locator('#ytdPay'), 'premise: the boxes are full').toHaveValue('43000');
    await expect(page.locator('#ytdStatusChip')).toHaveText('');
    await expect(page.locator('#ytdPremiumNote')).toHaveText('Not used: your 2025/26 Holiday Pay Premium is worked out from your payslips in the calculator.');
    await expect(page.locator('#ytdPremiumNote')).not.toHaveClass(/ytd-premium-note--used/);
    expect(errors).toHaveLength(0);
});

// Only Tax Paid copied, the rough estimate chosen (review, 19 Dec): the estimate reads Taxable Pay alone, so neither the
// chip nor "For the premium" may say it is used — "either box" said both.
test('Year to Date (C5): with only Tax Paid typed, the rough estimate is not said to use them', async ({ page }) => {
    const errors = collectFatalErrors(page);
    await open(page, '2026-03-20T09:00:00Z', '2026-03-13',
        { ...Y2526, ...ytd('2025/26', '49', '', '6084.20'), hpp_mode_2025_26: JSON.stringify({ mode: 'ytd', exact: '' }) });
    await expect(page.locator('#ytdTax'), 'premise: Tax Paid alone').toHaveValue('6084.20');
    await expect(page.locator('#ytdPay')).toHaveValue('');
    await expect(page.locator('#ytdStatusChip')).toHaveText('');
    await expect(page.locator('#ytdPremiumNote')).toHaveText('Your 2025/26 Holiday Pay Premium is set to the rough estimate, which reads the Taxable Pay above — copy it from your payslip.');
    await expect(page.locator('#ytdPremiumNote')).not.toHaveClass(/ytd-premium-note--used/);
    expect(errors).toHaveLength(0);
});

// @ts-check
/**
 * paycalc-cards.spec.js — the Pay Calculator's occasional cards, against what the rest of the page
 * shows, in a real browser.
 *
 * The cards' RULES are unit-tested beside their modules (paycalc-hpp.test.mjs and its neighbours).
 * What only a page can show is the WIRING: that an entry on a card reaches the take-home, the
 * banners and the year block it feeds, and that a card says what is on this device NOW rather than
 * what was there when the page loaded. Each test below names the defect it was written for.
 */
import { test, expect } from './fixtures.js';
import { collectFatalErrors, seedSession } from './helpers.js';
import { AWARD_RATES, HPP_FRACTION, RATE_125 } from '../paycalc-calc.js';
import { PT_QUIET, poundsOf, engineTakeHome, summaryPounds, penniesApart, openInvented, savedPayslips } from './paycalc-helpers.js';

/** Show the payslip whose option reads `paid` (e.g. "15 January 2027"), the way a member picks one. */
async function showPayslip(/** @type {import('@playwright/test').Page} */ page, /** @type {string} */ paid) {
    await expect(page.locator('#periodSelect option').first()).toBeAttached();
    const value = await page.locator('#periodSelect').evaluate((s, label) =>
        [.../** @type {HTMLSelectElement} */ (s).options].find(o => o.textContent?.includes(label))?.value ?? '', paid);
    expect(value, `the period list offers the ${paid} payslip`).not.toBe('');
    await page.locator('#periodSelect').evaluate((s, v) => {
        /** @type {HTMLSelectElement} */ (s).value = v;
        s.dispatchEvent(new Event('change', { bubbles: true }));
    }, value);
}

// ── CONFIRMING LAST YEAR'S PREMIUM REPRICES THE JANUARY PAYSLIP ───────────────────
// The confirmed figure is stored and the HPP card repaints — and until v25.6x nothing else did:
// the take-home, its banner, the chips and the year block were all built by `calculate()`, which
// the confirm box never ran. A member who typed the figure off their January payslip read
// "✓ Confirmed £1,843.01" on the card above a take-home still built on the old estimate. The
// assertions pair the WORDS with the FIGURE, because either alone passes against the old code
// for half its cases.

test('paycalc: confirming last year\'s premium reprices the January take-home it is ticked into', async ({ page }) => {
    const errors = collectFatalErrors(page);
    await page.clock.setFixedTime(new Date('2027-01-16T10:00:00Z'));   // the day after the January payday
    await seedSession(page);
    await page.addInitScript(PT_QUIET);
    await page.addInitScript(() => {
        // A figure the member TYPED for 2025/26: it never moves (call 11 recomputes only a stored estimate).
        localStorage.setItem('myb_pc_gmiller_hpp_mode_2025_26', JSON.stringify({ mode: 'exact', exact: '1700' }));
        localStorage.setItem('myb_pc_gmiller_hpp_est_2025_26', '1700.00');
        localStorage.setItem('myb_pc_gmiller_hpp_inc_2025_26', '1');   // ticked into the take-home
    });
    await page.goto('/paycalc.html');
    await showPayslip(page, '15 January 2027');
    await expect(page.locator('#hppBannerText')).toContainText('Includes estimated Holiday Pay Premium of £1,700.00');
    const before = poundsOf(await page.locator('#netDisplay').textContent());

    await page.locator('#hppCardToggle').click();
    const box = page.locator('#priorHppActualInput');
    await expect(box).toBeEnabled();
    await box.fill('1843.01');
    await box.press('Tab');                                  // it commits on `change`, never per keystroke

    await expect(page.locator('#hppAmount')).toHaveText('£1,843.01');
    // The figure the member typed stays BESIDE the payslip's (C6), never replaced by it.
    await expect(page.locator('#hppLedgerEst')).toHaveText('£1,700.00');
    await expect(page.locator('#hppLedgerDiff')).toHaveText('£143.01 more');
    await expect(page.locator('#hppBannerText'), 'the banner names the CONFIRMED figure, no longer "estimated"')
        .toContainText('Includes Holiday Pay Premium of £1,843.01');
    await expect.poll(async () => poundsOf(await page.locator('#netDisplay').textContent()),
        'the take-home moves by a taxed share of the £143.01 difference').toBeGreaterThan(before);
    // …to the penny: before and after are each the engine's take-home for their own Taxable Pay, £143.01 apart.
    const takeHome = await engineTakeHome(page, '2026/27');
    const taxable = await summaryPounds(page, 'sum-after-pension');
    expect(penniesApart(poundsOf(await page.locator('#netDisplay').textContent()), takeHome(taxable)), 'priced on the confirmed figure').toBe(0);
    expect(penniesApart(before, takeHome(taxable - 143.01)), 'and before it, on the £1,700.00 estimate').toBe(0);
    expect(errors).toHaveLength(0);
});

// ── THE YEAR BLOCK KEEPS A KEYBOARD USER'S PLACE ─────────────────────────────────
// "This tax year so far" is rebuilt with innerHTML on every recalculation, and a focused button that
// leaves the page drops focus to the body. So a keyboard user on "Fill these from your calendar" lost
// their place whenever anything recalculated, and again when the fill ended — with its receipt, a
// status region inserted already filled, often never read out. The recalculation is started from
// script so that focus is not moved by the test itself: only the rebuild can move it. (When the end
// of a fill may take focus, and when it must not, is unit-tested in paycalc-year-card.test.mjs.)

test('paycalc: the year fill button keeps keyboard focus through a recalculation, and a keyboard fill focuses its receipt', async ({ page }) => {
    const errors = collectFatalErrors(page);
    await page.clock.setFixedTime(new Date('2026-11-07T09:00:00Z'));   // inside 2026/27, paid payslips waiting
    await seedSession(page);
    await page.addInitScript(PT_QUIET);
    await page.goto('/paycalc.html');
    const btn = page.locator('#fillYearBtn');
    await expect(btn).toBeVisible();

    await btn.focus();
    await btn.evaluate((b) => { b.dataset.before = '1'; });             // marks THIS node, not its successor
    await page.locator('#taxCode').evaluate((el) => el.dispatchEvent(new Event('input', { bubbles: true })));
    await expect(page.locator('#fillYearBtn:not([data-before])'), 'the block was rebuilt').toBeAttached();
    await expect(btn, 'focus came back to the rebuilt button, not the page body').toBeFocused();

    await page.keyboard.press('Enter');
    const receipt = page.locator('#ytdYearSoFar .yearso-receipt');
    await expect(receipt).toContainText(/Filled \d+ payslips? from your calendar/);
    await expect(receipt, 'a fill started from the keyboard moves focus to what it did').toBeFocused();
    expect(errors, `fatal errors: ${errors.join(', ')}`).toHaveLength(0);
});

// ── BACK PAY NEVER REACHES THE HOLIDAY PREMIUM (invariant 5; contracts-b-6) ─────────────────────
// The premium estimate prices every payslip of the year at the settled rate, which already carries
// the award, so the lump's premium share fed in as well would be counted twice. Nothing but
// `calcHPP()` taking no argument kept it out, and the coordinator is where it would be threaded back
// in — so this runs the whole page: a lump WITH a premium share, ticked into the take-home, and the
// estimate held to the figure the hours alone give, before and after.

test('paycalc: ticking the back-pay lump into the take-home leaves the holiday premium estimate alone', async ({ page }) => {
    const errors = collectFatalErrors(page);
    await page.clock.setFixedTime(new Date('2026-08-20T09:00:00Z'));   // the 28 Aug 2026 award payslip is on screen
    await seedSession(page);
    await page.addInitScript(PT_QUIET);
    await page.addInitScript(() => {
        // Ten overtime hours on each payslip of the award window (10 Apr to 31 Jul 2026), so the
        // lump has a premium share to leak.
        for (const n of [50, 51, 52, 53, 54]) {
            localStorage.setItem(`myb_pc_gmiller_p${n}`, JSON.stringify({
                satH: 0, satM: 0, bhH: 0, bhM: 0, bhOtH: 0, bhOtM: 0, otH: 10, otM: 0,
                rdwH: 0, rdwM: 0, sunH: 0, sunM: 0, boxH: 0, boxM: 0, peer: 0,
                slSkip: false, otherAdj: 0, actualNet: null,
            }));
        }
    });
    await page.goto('/paycalc.html');
    await expect(page.locator('#bpActiveBanner')).toBeVisible();
    // Fifty overtime hours at the settled 2026/27 rate, × 1.25, × 7.69%.
    const fromHours = `£${(50 * AWARD_RATES.cea['2026/27'].rate * RATE_125 * HPP_FRACTION).toFixed(2)}`;
    // 2026/27's premium is the block AFTER the lead (2025/26's, paid next January): its own figure.
    await expect(page.locator('#hppNextAmount')).toHaveText(fromHours);

    await page.locator('#bpBannerTick').check();
    await expect(page.locator('#bpBannerText')).toContainText('✓ Includes');
    await expect(page.locator('#hppNextAmount'), 'the premium took in the back-pay lump').toHaveText(fromHours);
    expect(errors, `fatal errors: ${errors.join(', ')}`).toHaveLength(0);
});

test('paycalc: with no estimate, confirming last year\'s premium offers it on the January payslip at once', async ({ page }) => {
    // The member who entered no 2025/26 hours has no estimate, so no banner — and the banner carries
    // the opt-in tick. Before the fix it appeared only after some unrelated edit. The figure is
    // CONFIRMED, copied off this payslip the day after it was paid, so the banner states it rather
    // than hedging it ("could land" — the wording before 987f545f).
    const errors = collectFatalErrors(page);
    await page.clock.setFixedTime(new Date('2027-01-16T10:00:00Z'));
    await seedSession(page);
    await page.addInitScript(PT_QUIET);
    await page.goto('/paycalc.html');
    await showPayslip(page, '15 January 2027');
    await expect(page.locator('#hppActiveBanner')).toBeHidden();

    await page.locator('#hppCardToggle').click();
    await page.locator('#priorHppActualInput').fill('500');
    await page.locator('#priorHppActualInput').press('Tab');

    await expect(page.locator('#hppActiveBanner')).toBeVisible();
    await expect(page.locator('#hppBannerText'))
        .toHaveText('ℹ️ Your Holiday Pay Premium of £500.00 is on this payslip — not added to this estimate');
    await expect(page.locator('#hppBannerTick'), 'offered, not added: the tick is the member’s to give').not.toBeChecked();
    expect(errors).toHaveLength(0);
});

// ── "ON THIS DEVICE" IS WHAT IS ON THIS DEVICE NOW ───────────────────────────────
// Move Your Pay Data lists what a copy would carry. The list was painted once, at page load, so a
// member who entered payslips and THEN opened the card to save a copy — the order anyone changing
// phone would go in — read a list without them. The downloaded file was always right; the list that
// answers "what am I about to carry?" was not.

test('paycalc: Move Your Pay Data lists the payslips entered since the page opened', async ({ page }) => {
    const errors = collectFatalErrors(page);
    await page.clock.setFixedTime(new Date('2026-11-07T09:00:00Z'));
    await seedSession(page);
    await page.addInitScript(PT_QUIET);
    await page.goto('/paycalc.html');
    await expect(page.locator('#periodSelect option').first()).toBeAttached();
    const list = page.locator('#ptInventory');
    await expect(list, 'precondition: a fresh device holds no payslip').not.toContainText('payslip');

    await page.locator('#otH').fill('5');                                  // saved as it is typed
    await page.locator('#payTransferToggle').click();
    await expect(list, 'opening the card reads what is saved now').toContainText('1 payslip of entered figures');

    // And with the card open, an entry elsewhere on the page reaches it too.
    await showPayslip(page, '25 September 2026');
    await page.locator('#otH').fill('3');
    await expect(list).toContainText('2 payslips of entered figures');
    expect(errors, `fatal errors: ${errors.join(', ')}`).toHaveLength(0);
});

// ── THE BACKUP IS NAMED FOR THE DAY IT IS HERE ───────────────────────────────────
// The filename took its date from the UTC instant, so a copy saved between midnight and 01:00 in UK
// summer time — a night turn's end — was named for the day before. `backupFilename`'s own rule is
// unit-tested (paycalc-transfer.test.mjs); this is the card passing it the right thing.

test.describe('a backup saved after midnight in summer', () => {
    test('paycalc: a backup saved at 00:30 UK time is named for that day, not the day before', async ({ page }) => {
        const errors = collectFatalErrors(page);
        await page.clock.setFixedTime(new Date('2026-07-14T23:30:00Z'));   // 00:30 on 15 Jul in the UK
        await seedSession(page);
        await page.addInitScript(PT_QUIET);
        await page.addInitScript(() => {
            localStorage.setItem('myb_pc_gmiller_p51', JSON.stringify({
                satH: 7, satM: 0, bhH: 0, bhM: 0, bhOtH: 0, bhOtM: 0, otH: 0, otM: 0,
                rdwH: 0, rdwM: 0, sunH: 0, sunM: 0, boxH: 0, boxM: 0, peer: 0,
                slSkip: false, otherAdj: 0, actualNet: null,
            }));
        });
        await page.goto('/paycalc.html');
        await page.locator('#payTransferToggle').click();
        const [download] = await Promise.all([page.waitForEvent('download'), page.locator('#ptDownload').click()]);
        expect(download.suggestedFilename()).toBe('myb-pay-backup-gmiller-2026-07-15.json');
        expect(errors, `fatal errors: ${errors.join(', ')}`).toHaveLength(0);
    });
});

// Leaving a box prices the page. The result and "This tax year so far" were rebuilt though nothing had changed, and Safari
// moved the page between the press and the release: the card pressed never opened (26 Dec 2026).
test('paycalc: a card pressed straight out of the Tax Code box opens', async ({ page }) => {
    const errors = collectFatalErrors(page);
    await openInvented(page, { name: 'C. Cardexample', clock: '2027-01-20T09:00:00Z', payday: '2027-01-15', seed: savedPayslips(37, 59) });
    await page.locator('#settingsToggle .collapse-chevron').click();
    await page.locator('#taxCode').fill('1100L');
    await page.locator('#payslipCardChevron').click();
    await expect(page.locator('#payslipCardChevron')).toHaveAttribute('aria-expanded', 'true');
    expect(errors).toHaveLength(0);
});

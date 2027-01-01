/**
 * paycalc-backpay.spec.js — the Pay Calculator (paycalc.html): the two opt-in lumps — back pay and the
 * Holiday Pay Premium — and the take-home £ and loan rows.
 *
 * What more than one paycalc-*.spec.js file needs is in paycalc-helpers.js, including the roster rows
 * chosen by shape.
 * Some tests still sign in as a long-standing roster row by name; payroll-anonymity.test.mjs keeps any
 * payroll figure from being written beside one.
 */
import { test, expect } from './fixtures.js';
import { collectFatalErrors, seedSession, seedMember } from './helpers.js';
// The REAL pay tables, imported rather than restated: a literal rate would go stale on the next award —
// or, worse, be "corrected" to whatever the page happened to show.
import { GRADES, AWARD_RATES, TAX_YEARS, computeGross, computeTax, computeNI, getThresholds, getPensionForPeriod } from '../paycalc-calc.js';
import { PAY_2026_27_DAY, poundsOf, PT_QUIET, openInvented, savedPayslips, engineTakeHome, summaryPounds, penniesApart } from './paycalc-helpers.js';
import { HM_PAIRS } from '../paycalc-format.js';
import { teamMembers } from '../roster-data.js';

// THE BACK-PAY LUMP, AS THE PAGE ACTUALLY SHOWS IT (v21.82)
// The award window fix (v21.79, VAL-PAY-001) was documented in six places and guarded in none.
// `awardWindowFactor` is unit-tested, and `_accrueBackPayPeriod` is unit-tested to honour the
// factor it is handed — but nothing checked that `calcBackPay` HANDS it one. Deleting that single
// line restores the whole defect, the app goes 19% high again, and every one of those tests stays
// green. Verified by doing exactly that before writing this.
//
// So the guard has to be the figure on screen. With NO hours entered the lump is basic + London
// only, which makes it exactly derivable and independent of anything the member did:
//
//   rate  £20.74 → £21.486 = £0.746 × 140 contracted hours = £104.44 a period
//   London £276.16 → £286.10 = £9.94                        = £114.38 a period
//   five periods in the window, the first (paid 10 Apr, shifts 8 Mar – 4 Apr) at 4/28:
//   4 × £114.38 + 4/28 × £114.38 = £473.86
//
// Without the window factor that first period counts whole — £571.90, £98.04 too much. The clock is
// pinned because the window's size depends on today: `calcBackPay` caps the accrual at today's
// payslip, so an unpinned run would quietly test a different number of periods each month.
test('paycalc: the back-pay lump scales the first period of the award window', async ({ page }) => {
    const errors = collectFatalErrors(page);
    await page.clock.setFixedTime(new Date('2026-08-20T09:00:00Z'));
    await seedSession(page);
    await seedMember(page);
    await page.goto('/paycalc.html');
    await expect(page.locator('#pensionAmt')).toBeVisible();

    // The card computes whether or not it is open (v16.00) — the banner and take-home depend on it —
    // so the assertion does not need to expand anything. The hero £ is what the member reads.
    await expect(page.locator('#backPayTotalAmt')).toHaveText('£473.86');
    await expect(page.locator('#backPayTotalBasis'))
        .toHaveText('From your payslips · 0 of 5 entered · payslips with no hours count basic pay and London Allowance only · 🔒 rates on record');
    // Compute mode, or the figure above came from a typed one and proves nothing.
    await expect(page.locator('#bpModeCompute')).toBeChecked();
    expect(errors, 'Uncaught JS exceptions on the back-pay card').toHaveLength(0);
});

// AN OLD RATE THAT IS NOT LOWER PRICES NOTHING, AND SAYS WHY (5 Dec 2026)
// A CES member's 2025/26 old rate is not on record, so that one box is theirs to type. Typed HIGHER
// than the new rate (a one-digit slip, or the boxes swapped), the card used to run the window with no
// rate difference and offer the London Allowance arrears alone — tens of pounds — as "Yours is
// roughly", beside a real lump of well over £1,000. Now no figure is shown, and the card says plainly
// that the new rate must be higher. The CES row is chosen by shape, never by name: employed all of
// 2025/26 as a CES (payroll-anonymity.test.mjs).
const CES_ALL_YEAR = /** @type {string} */ (teamMembers.find(m => m.role === 'CES' && !m.hidden && !m.managerOnly
    && !m.startDate && !m.roleHistory)?.name);
test('paycalc: a back-pay old rate typed above the new one shows no lump, and says the new rate must be higher', async ({ page }) => {
    const errors = collectFatalErrors(page);
    await page.clock.setFixedTime(new Date('2026-10-22T09:00:00Z'));
    await seedSession(page, CES_ALL_YEAR);
    await page.addInitScript(() => localStorage.setItem('myb_pc_ns_migrated', '1'));
    await page.goto('/paycalc.html?payday=2025-11-21');   // after the 24 Oct 2025 award: the 2025/26 card
    await expect(page.locator('#netDisplay')).toHaveText(/£\d/);
    if (!await page.locator('#backPayBody').evaluate(el => el.classList.contains('open'))) {
        await page.locator('#backPayCardToggle .collapse-chevron').click();
    }
    await expect(page.locator('#backPayBody')).toHaveCSS('visibility', 'visible');
    if (await page.locator('#bpModeCompute').isVisible()) await page.locator('#bpModeCompute').check();
    await expect(page.locator('#oldRate'), 'the premise: the old rate is the member’s to type').not.toHaveClass(/bp-rate-locked/);

    const newRate = AWARD_RATES.ces['2025/26'].rate;
    await page.locator('#oldRate').fill((newRate + 1).toFixed(2));
    await expect(page.locator('#backPayTotal'), 'no lump is offered from the London Allowance alone').toBeHidden();
    await expect(page.locator('#bpAwardScope')).not.toContainText('£');
    await expect(page.locator('#bpAwardScope')).toContainText('Check the two hourly rates below to work yours out.');
    await expect(page.locator('#backPayNotice')).toContainText('the new rate must be higher than the old one');

    // Corrected, the whole lump is priced: well over the London part alone.
    await page.locator('#oldRate').fill((newRate - 0.72).toFixed(2));
    await expect(page.locator('#backPayTotal')).toBeVisible();
    await expect(page.locator('#backPayTotalQ'), 'a worked-out lump is said to be rough').toHaveText('roughly');
    expect(poundsOf(await page.locator('#backPayTotalAmt').textContent()), 'the rate part is in the lump').toBeGreaterThan(100);
    expect(errors, 'Uncaught JS exceptions on the back-pay card').toHaveLength(0);
});

// THE TWO OPT-IN LUMPS: THE TICK IS THE GATE, AND THE BANNER MUST AGREE WITH THE £
// Back pay and the Holiday Pay Premium are both OFF by default (owner, Jul 2026). `takeHomeInputs`
// (paycalc-calc.js) adds each only when its own include flag is set:
//
//     const bpThisPeriod = (backPay.pNum > 0 && backPay.pNum === p.num && backPay.included) ? backPay.amount : 0;
//     const hppForPeriod = premium.included ? premium.amount : 0;
//
// Drop `backPay.included` / `premium.included` from those lines and, before these two tests, nothing
// in the repo failed. The
// estimate silently gains £473.86 of back pay, or £1,843.01 of premium, while the banner directly
// beneath it still reads "could land on this payslip — not added to this estimate".
// `paycalc-money-banner.test.mjs` pins the SENTENCE against the `included` flag it is handed, and
// nothing pinned the ARITHMETIC to the same flag. So these two tests assert the pair together — the
// words and the figure, in the same browser, as one fact.
// The assertions are on the MOVEMENT and on the engine, not on a hardcoded take-home: ticking must raise the
// figure, un-ticking must put it back exactly, and each £ is the pay engine's for the Taxable Pay the summary
// shows with the lump and without it (`engineTakeHome`). Under either mutation the movement is ZERO in both
// directions. The clock is pinned because which payslip carries each lump depends on today.

// THE £ FIGURE BESIDE ITS LABEL IN THE BACK-PAY STATE — in a BLOCKING lane (test audit, 7 Nov 2026 —
// UI-12). This check lived only in visual.spec.js, an opt-in lane whose CI job is report-only: any
// failure there reads as "baselines drifted" and blocks nothing. So the row that broke on a real phone
// — "Estimated take-home pay (inc. back pay)" wrapping into its own figure, `.sum-row` being
// `space-between` with nothing to keep the two apart — had no guard that could stop a merge. The same
// state and the same sentinels as the visual test, without the picture: the clock is that test's
// (15 Jul 2026) and P55 is the payslip the 2026 award lands on.
//
// TWO THINGS ARE TIGHTER THAN THE VISUAL TEST'S CHECK, because as written there it could not fail
// (measured by deleting each rule): at 390px no label in this state fills its row, so the gap
// between label and figure was the row's slack rather than the `gap: 16px` that keeps them apart; and
// "same line" was `val.top < lbl.bottom`, true of a figure anywhere beside a two-line label. So the
// rows are also measured at 320px, where both labels fill them and the gap rule is all that is left
// between the words and the money; the long back-pay row that actually broke is measured as well as
// the take-home row; and "same line" means the figure's middle lies inside the headline's own line box.
for (const width of [390, 320]) {
    test(`paycalc: with back pay included, each £ sits beside its label and never touches it (${width}px)`, async ({ page }) => {
        await page.clock.setFixedTime(new Date('2026-07-15T09:00:00Z'));
        await page.setViewportSize({ width, height: 1600 });
        await seedSession(page);
        await page.addInitScript(PT_QUIET);
        await page.goto('/paycalc.html');
        await expect(page.locator('#netDisplay')).toHaveText(/£\d/);
        await page.locator('#periodSelect').selectOption('55');   // Paid 28 August 2026 · P24
        // The include tick lives in the card's paid-in wrap; set it the way its change handler hears it.
        await page.evaluate(() => {
            const t = /** @type {HTMLInputElement|null} */ (document.getElementById('bpIncludeTick'));
            if (t) { t.checked = true; t.dispatchEvent(new Event('change', { bubbles: true })); }
        });
        // Sentinels FIRST, waited for: without the back-pay state there is nothing long enough to break.
        await expect(page.locator('#summary .sum-bp')).toHaveCount(1);
        await expect(page.locator('#summary .sum-net-sub')).toHaveText('includes back pay');
        const geom = await page.evaluate(() => Object.fromEntries(['sum-net', 'sum-bp'].map(cls => {
            const row = /** @type {Element} */ (document.querySelector(`#summary .${cls}`));
            const lblEl = /** @type {Element} */ (row.querySelector('.lbl'));
            const lbl = lblEl.getBoundingClientRect();
            const val = /** @type {Element} */ (row.querySelector('.val')).getBoundingClientRect();
            // The headline's first line box: the label's own words, before the sub-line under them.
            const words = [...lblEl.childNodes].find(n => n.nodeType === Node.TEXT_NODE && (n.textContent || '').trim());
            const range = document.createRange();
            if (words) range.selectNodeContents(words);
            const first = words ? range.getClientRects()[0] : lbl;
            const mid = (val.top + val.bottom) / 2;
            return [cls, { gap: Math.round(val.left - lbl.right), sameLine: mid >= first.top - 0.5 && mid <= first.bottom + 0.5 }];
        })));
        for (const [cls, g] of Object.entries(geom)) {
            expect(g.gap, `.${cls}: the £ figure must never touch the label`).toBeGreaterThan(4);
        }
        // The take-home row only: it alone is aligned to its headline's BASELINE (paycalc.css), so the
        // figure stays on the words it belongs to; every other row centres its figure by design.
        expect(geom['sum-net'].sameLine, 'the take-home £ sits beside the headline’s first line, not under the sub-line').toBe(true);
    });
}

test('paycalc: the back-pay lump joins take-home ONLY when the tick is on', async ({ page }) => {
    const errors = collectFatalErrors(page);
    // 28 Aug 2026 is the payslip the 2026/27 award actually landed on, so the lump is offered here.
    await page.clock.setFixedTime(new Date('2026-08-20T09:00:00Z'));
    await seedSession(page);
    await seedMember(page);
    await page.addInitScript(PT_QUIET);
    await page.goto('/paycalc.html');
    await expect(page.locator('#pensionAmt')).toBeVisible();
    await expect(page.locator('#bpActiveBanner')).toBeVisible();

    // The lump is real money out of the real tables, not a placeholder. Derived rather than
    // written down, so the next award moves it instead of failing here: one period's arrears is
    // the hourly uplift over contracted hours plus the London Allowance step, and the window the
    // pinned clock produces is four whole periods plus 4/28 of the first (the first test's £473.86).
    const AW = AWARD_RATES.cea['2026/27'];
    const TY = TAX_YEARS.find(t => t.label === '2026/27');
    const perPeriodUplift = (AW.rate - AW.pre) * GRADES.cea.contr + (TY.londonAllow - TY.londonAllowPre);
    const lump = poundsOf(await page.locator('#backPayTotalAmt').textContent());
    expect(lump, 'the lump is four periods and 4/28 of a fifth, of the recorded uplift')
        .toBe(Math.round(perPeriodUplift * (4 + 4 / 28) * 100) / 100);

    // OFF by default: the tick is clear, the sentence says so, and the receipt chip is absent.
    await expect(page.locator('#bpBannerTick')).not.toBeChecked();
    await expect(page.locator('#bpBannerText')).toContainText('not added to this estimate');
    await expect(page.locator('#provChips')).not.toContainText('back pay');
    // The line over the £ names what the figure includes, from the same tick (test audit, 22 Dec 2026: handed £0 for a
    // lump that WAS in the figure, it went on reading plain "Estimated take-home pay" and nothing failed).
    await expect(page.locator('#netLabel')).toHaveText('💷 Estimated take-home pay');
    const excluded = poundsOf(await page.locator('#netDisplay').textContent());
    expect(excluded, 'the take-home figure rendered').toBeGreaterThan(0);

    // ON: the sentence flips to "Includes", the same lump is named, and the figure moves.
    await page.locator('#bpBannerTick').check();
    await expect(page.locator('#bpBannerText')).toContainText('✓ Includes');
    await expect(page.locator('#bpBannerText')).toContainText('back pay lump sum');
    await expect(page.locator('#provChips')).toContainText('back pay');
    await expect(page.locator('#netLabel'), 'the line over the £ says the lump is in it').toHaveText(/^💷 Estimated take-home pay \(includes .*back pay\)$/);
    await expect.poll(async () => poundsOf(await page.locator('#netDisplay').textContent()))
        .toBeGreaterThan(excluded);
    const included = poundsOf(await page.locator('#netDisplay').textContent());

    // WHAT the lump does to the take-home, to the penny: it is pay, taxed with the rest (a range of 40–100% of the
    // lump passed one added after tax, or taxed on the wrong base, alike — test audit, 21 Dec 2026).
    const takeHome = await engineTakeHome(page, '2026/27');
    const taxableWith = await summaryPounds(page, 'sum-after-pension');
    expect(penniesApart(included, takeHome(taxableWith)), 'ticked: the engine’s take-home for that Taxable Pay').toBe(0);
    expect(penniesApart(excluded, takeHome(taxableWith - lump)), 'unticked: the same pay without the lump').toBe(0);

    // And back off again. The round trip is what proves the tick is the gate rather than a
    // one-way door that happens to fire a recompute.
    await page.locator('#bpBannerTick').uncheck();
    await expect(page.locator('#bpBannerText')).toContainText('not added to this estimate');
    await expect.poll(async () => poundsOf(await page.locator('#netDisplay').textContent()))
        .toBe(excluded);

    // AND ONLY ON ITS OWN PAYSLIP (test audit, 7 Nov 2026). Until here this test never left the 28 Aug
    // payslip, so deleting `_bpPNum === _pNum` — which added the whole lump to EVERY payslip of the
    // year while the tick was on — kept it green. The banner has a gate of its own, so it hid on those
    // payslips while the money stayed in the figure. The banner is set in the same calculation as the
    // £, so its hiding is also the sign that the next payslip's figure is the one on screen.
    const paidIn = await page.locator('#periodSelect').inputValue();
    const nextPayslip = String(Number(paidIn) + 1);
    await page.locator('#periodSelect').selectOption(nextPayslip);
    await expect(page.locator('#bpActiveBanner'), 'premise: the next payslip does not carry the lump').toBeHidden();
    const nextWithout = poundsOf(await page.locator('#netDisplay').textContent());
    await page.locator('#periodSelect').selectOption(paidIn);
    await page.locator('#bpBannerTick').check();
    await expect(page.locator('#bpBannerText')).toContainText('✓ Includes');
    await page.locator('#periodSelect').selectOption(nextPayslip);
    await expect(page.locator('#bpActiveBanner')).toBeHidden();
    expect(poundsOf(await page.locator('#netDisplay').textContent()),
        'the lump was added to a payslip that does not carry it').toBe(nextWithout);
    expect(errors, 'Uncaught JS exceptions on the back-pay opt-in').toHaveLength(0);
});

/** Type 0 into every hours box on the payslip on screen, so nothing of the calendar's is saved with an edit.
 *  @param {import('@playwright/test').Page} page */
async function typeZeros(page) {
    for (const { hId, mId } of HM_PAIRS) {
        for (const id of [hId, mId]) if (await page.locator(`#${id}`).isVisible()) await page.locator(`#${id}`).fill('0');
    }
    await expect(page.locator('input.roster-suggested'), 'no box is left in the calendar’s gold').toHaveCount(0);
}

// HOURS INSIDE THE AWARD WINDOW MOVE THE LUMP AT ONCE (whole-app check, 10 Nov 2026)
// The lump accrues from SAVED hours, and saving hours re-priced everything but it: 20 hours of overtime
// on the 5 Jun payslip left the card on £473.86 until the member moved away and back (£492.51). The
// figure must move on the edit, to exactly what a fresh look gives — and to the figure worked by hand.
test('paycalc: an hours edit inside the award window re-prices the back-pay lump at once', async ({ page }) => {
    const errors = collectFatalErrors(page);
    await page.clock.setFixedTime(PAY_2026_27_DAY);
    await seedSession(page);
    await page.addInitScript(PT_QUIET);
    await page.goto('/paycalc.html');
    await expect(page.locator('#netDisplay')).toHaveText(/£\d/);
    await page.locator('#periodSelect').selectOption('52');   // 5 Jun 2026 — inside the 2026/27 award window
    await page.evaluate(() => {
        const t = /** @type {HTMLElement} */ (document.getElementById('backPayCardToggle'));
        /** @type {HTMLElement} */ (t.querySelector('.collapse-chevron') || t).click();
    });
    const total = page.locator('#backPayTotalAmt');
    // The window with no hours: basic and London arrears alone (the first test's £473.86). 20h of overtime on a whole
    // window payslip adds its premium arrears, worked by hand: (£21.486 − £20.74) × 1.25 × 20h = £18.65. Every other box
    // is typed 0 first, or the calendar's Saturdays and Sundays are saved with the overtime and priced too.
    await typeZeros(page);
    await expect(total).toHaveText('£473.86');
    await page.fill('#otH', '20');
    await page.dispatchEvent('#otH', 'input');
    await expect(total, 'the overtime is priced into the lump on the edit').toHaveText('£492.51');
    await page.locator('#periodSelect').selectOption('53');
    await page.locator('#periodSelect').selectOption('52');
    await expect(total, 'and to exactly what a fresh look gives').toHaveText('£492.51');
    expect(errors, `fatal errors: ${errors.join(', ')}`).toHaveLength(0);
});

// …AND CLEARING THEM MOVES IT BACK (17 Nov 2026). "Clear all entries" deletes the saved hours the lump
// accrues from, and re-priced everything but the lump: the card kept the cleared overtime in it.
test('paycalc: clearing a payslip inside the award window re-prices the back-pay lump at once', async ({ page }) => {
    const errors = collectFatalErrors(page);
    await page.clock.install({ time: PAY_2026_27_DAY });   // a running clock: the clear's second tap must come later
    await seedSession(page);
    await page.addInitScript(PT_QUIET);
    await page.goto('/paycalc.html');
    await expect(page.locator('#netDisplay')).toHaveText(/£\d/);
    await page.locator('#periodSelect').selectOption('52');   // 5 Jun 2026 — inside the 2026/27 award window
    await page.evaluate(() => {
        const t = /** @type {HTMLElement} */ (document.getElementById('backPayCardToggle'));
        /** @type {HTMLElement} */ (t.querySelector('.collapse-chevron') || t).click();
    });
    const total = page.locator('#backPayTotalAmt');
    await typeZeros(page);
    await expect(total).toHaveText('£473.86');                // the window with no hours, as the test above
    await page.fill('#otH', '20');
    await page.dispatchEvent('#otH', 'input');
    await expect(total, 'premise: the overtime is in the lump').toHaveText('£492.51');

    await page.clock.pauseAt(new Date(PAY_2026_27_DAY.getTime() + 60_000));
    await page.locator('#clearBtn').click();                  // arms…
    await page.clock.runFor(1000);
    await page.locator('#clearBtn').click();                  // …and a second later, confirms
    await expect(page.locator('#otH'), 'premise: the payslip is cleared').toHaveValue('');
    await expect(total, 'the cleared overtime leaves the lump at once').toHaveText('£473.86');
    expect(errors, `fatal errors: ${errors.join(', ')}`).toHaveLength(0);
});

// A LUMP TYPED FROM THE PAYSLIP IS NOT AN ESTIMATE TO SHARPEN (whole-app check, 10 Nov 2026)
// The banner's second line — "For the best estimate, fill in your hours on each payslip back to
// 1 April …" — is the way to improve a lump WORKED OUT from hours. Typed from the payslip it is the
// payslip's own figure, and hours change nothing, so the line has nothing to say there.
test('paycalc: a back-pay lump typed from the payslip is not told to fill in hours', async ({ page }) => {
    const errors = collectFatalErrors(page);
    await page.clock.setFixedTime(PAY_2026_27_DAY);   // 7 Nov 2026 — the 28 Aug award payslip is paid
    await seedSession(page);
    await page.addInitScript(PT_QUIET);
    await page.goto('/paycalc.html');
    await expect(page.locator('#netDisplay')).toHaveText(/£\d/);
    await page.locator('#periodSelect').selectOption('55');   // Paid 28 August 2026 · P24 — carries the 2026/27 award
    await expect(page.locator('#bpActiveBanner')).toBeVisible();
    // Paid in August, so the lump IS on it — never "will land", ten weeks after it did (17 Nov 2026).
    await expect(page.locator('#bpBannerText')).toContainText('is on this payslip — not added to this estimate');
    await expect(page.locator('#bpBannerNote'), 'worked out from hours: the line is the way to sharpen it')
        .toHaveText('For the best estimate, fill in your hours on each payslip back to 1 April 2026.');

    await page.evaluate(() => {
        const t = /** @type {HTMLElement} */ (document.getElementById('backPayCardToggle'));
        /** @type {HTMLElement} */ (t.querySelector('.collapse-chevron') || t).click();
    });
    const worked = (await page.locator('#backPayTotalAmt').textContent() ?? '').replace(/[£,]/g, '').trim();
    expect(Number(worked), 'premise: a lump worked out from hours').toBeGreaterThan(0);
    await page.locator('#bpModeManual').check();
    await page.locator('#bpManualAmt').fill('500.00');
    await expect(page.locator('#bpBannerText')).toContainText('£500.00');
    await expect(page.locator('#bpBannerNote')).toHaveText('');
    await expect(page.locator('#bpBannerNote')).toBeHidden();

    // The SAME figure as the worked-out lump, then back to hours: nothing but the source changes, so
    // only the source can bring the line back.
    await page.locator('#bpManualAmt').fill(worked);
    await expect(page.locator('#bpBannerText')).not.toContainText('£500.00');
    await expect(page.locator('#bpBannerNote')).toHaveText('');
    await page.locator('#bpModeCompute').check();
    await expect(page.locator('#bpBannerNote')).toHaveText(/fill in your hours on each payslip back to 1 April 2026/);
    expect(errors, `fatal errors: ${errors.join(', ')}`).toHaveLength(0);
});

// THE TAKE-HOME £ IS THE ENGINE'S OWN FIGURE FOR WHAT IS ON SCREEN (test audit, 7 Nov 2026)
// Every other test in this file checks that the figure MOVES, or that it agrees with itself on a
// second look. None said what it should BE, so `calculate()` could assemble the pieces wrongly with
// every lane green: charging NI on the pay before the pension comes off cost about £12 a payslip and
// failed nothing. This reads what the page is
// showing — the hours, the tax code — composes it with the pure engine in paycalc-calc.js, and
// requires the page's £ to equal that, to the penny. The rate, the London Allowance and the pension
// come from the tables, not from the page, so a wrong one on screen cannot pass by agreement.
test('paycalc: the take-home £ is the pay engine\'s figure for the payslip on screen', async ({ page }) => {
    const errors = collectFatalErrors(page);
    // The 23 Oct 2026 payslip: after the award, and no bank holiday or Boxing Day in its weeks.
    await page.clock.setFixedTime(new Date('2026-10-21T09:00:00Z'));
    await seedSession(page);
    await seedMember(page);
    await page.addInitScript(PT_QUIET);
    await page.goto('/paycalc.html');
    await expect(page.locator('#pensionAmt')).toBeVisible();
    await expect(page.locator('#periodSelect option:checked')).toContainText('23 October 2026');

    const TY = /** @type {any} */ (TAX_YEARS.find(t => t.label === '2026/27'));
    const th = getThresholds('2026/27');
    const rate = AWARD_RATES.cea['2026/27'].rate;
    const pension = getPensionForPeriod('cea', new Date(2026, 9, 23, 12));
    /** What the page shows, read in ONE evaluate so a recalculation between two reads cannot split it. */
    const read = () => page.evaluate(() => {
        const v = (/** @type {string} */ id) => (/** @type {HTMLInputElement|null} */ (document.getElementById(id))?.value ?? '').trim();
        const hrs = (/** @type {string} */ h, /** @type {string} */ m) => (parseInt(v(h), 10) || 0) + (parseInt(v(m), 10) || 0) / 60;
        return {
            net: document.getElementById('netDisplay')?.textContent ?? '',
            rate: v('hourlyRate'), pension: v('pensionAmt'), code: v('taxCode'), loan: v('studentLoan'),
            pg: /** @type {HTMLInputElement|null} */ (document.getElementById('pgLoanCheck'))?.checked ?? null,
            adj: v('otherAdj'), ytd: v('ytdPay') + v('ytdTax'),
            sat: hrs('satH', 'satM'), ot: hrs('otH', 'otM'), rdw: hrs('rdwH', 'rdwM'), sun: hrs('sunH', 'sunM'),
            peer: Number(document.getElementById('peerVal')?.textContent || 0),
        };
    });
    /** The engine's take-home for those inputs: gross, the pension taken off first, then tax and NI on what is left. */
    const engine = (/** @type {Awaited<ReturnType<typeof read>>} */ s) => {
        const { gross } = computeGross({ effContr: GRADES.cea.contr, rate, satHrs: s.sat, bhHrs: 0, bhOtHrs: 0,
            oHrs: s.ot, rHrs: s.rdw, sHrs: s.sun, bHrs: 0, peerDays: s.peer, otherAdj: 0, london: TY.londonAllow });
        const sac = Math.max(0, gross - pension);
        return sac - computeTax(sac, s.code, th).tax - computeNI(sac, th.ni);
    };
    // Compared until the roster-assist has filled in this payslip's Saturdays and Sundays — the
    // figure moves when it does, and the inputs are read in the same moment as the figure.
    await expect.poll(async () => { const s = await read(); return Math.abs(Math.round((poundsOf(s.net) - engine(s)) * 100)); },   // pennies apart; abs, as -0 is not 0 to toBe
        'the take-home on screen is not what the pay engine makes of the inputs on screen').toBe(0);

    // The premises the comparison rests on, checked rather than trusted.
    const s = await read();
    expect(poundsOf(s.net), 'premise: a figure was rendered').toBeGreaterThan(0);
    expect(Number(s.rate), 'the hourly rate on screen is the 2026/27 settled rate, as a payslip prints it').toBe(Number(rate.toFixed(2)));
    expect(s.pension === '' || Number(s.pension) === pension, `the pension on screen (${s.pension}) is this payslip’s default`).toBe(true);
    expect([s.loan, s.pg, s.ytd], 'premise: no student loan and no Year to Date figures').toEqual(['none', false, '']);
    expect(s.adj === '' || Number(s.adj) === 0, 'premise: no other adjustment').toBe(true);
    expect(errors, 'Uncaught JS exceptions on the Pay Calculator').toHaveLength(0);
});

// THE LOAN AMOUNTS ON THE PAGE, AGAINST THE PUBLISHED TABLE (test audit, 21 Dec 2026). The rule is computeSL's, unit-tested;
// the page's rows were checked for their words only, so a loan worked out on the wrong pay — before the pension, or on
// another payslip's — kept every lane green. The thresholds are HMRC's 2026/27 annual figures ÷ 13, floored to the
// penny, written here rather than read from the tables: Plan 2 £29,385 → £2,260.38 at 9%, the Postgraduate Loan £21,000
// → £1,615.38 at 6%, each deduction rounded DOWN to a whole pound, on the Taxable Pay the summary shows.
test('paycalc: the Plan 2 and Postgraduate Loan rows are the published thresholds and rates on the Taxable Pay shown', async ({ page }) => {
    const errors = collectFatalErrors(page);
    await openInvented(page, { name: 'L. Loanexample', clock: '2026-10-21T09:00:00Z', payday: '2026-10-23',
        size: { width: 1366, height: 768 }, seed: { sl: 'plan2', pg_loan: '1' } });
    const th = getThresholds('2026/27');
    /** Every figure the check needs, read in ONE evaluate. */
    const read = () => page.evaluate(() => {
        const val = (/** @type {string} */ key) => document.querySelector(`#summary [data-row="${key}"] .val`)?.textContent ?? '';
        return { taxable: val('sum-after-pension'), sl: val('sum-sl'), pg: val('sum-pg'), net: val('sum-net'),
            code: /** @type {HTMLInputElement} */ (document.getElementById('taxCode')).value };
    });
    /** Whole pounds of `rate` on the pay over `threshold`. @param {number} pay @param {number} threshold @param {number} rate */
    const loan = (pay, threshold, rate) => Math.floor(Math.round(Math.max(0, pay - threshold) * rate * 1e6) / 1e6);
    const off = async () => {
        const r = await read();
        const taxable = poundsOf(r.taxable);
        const sl = loan(taxable, 2260.38, 0.09), pg = loan(taxable, 1615.38, 0.06);
        const net = taxable - computeTax(taxable, r.code, th).tax - computeNI(taxable, th.ni) - sl - pg;
        return [poundsOf(r.sl) - sl, poundsOf(r.pg) - pg, Math.abs(Math.round((poundsOf(r.net) - net) * 100))];
    };
    // Polled until the calendar's suggestions have landed: the inputs are read in the same moment as the rows.
    await expect.poll(off, 'each loan row, and the take-home under them, is the published table’s on the Taxable Pay shown')
        .toEqual([0, 0, 0]);
    const r = await read();
    expect(poundsOf(r.sl), 'premise: Plan 2 deducts on this payslip').toBeGreaterThan(0);
    expect(poundsOf(r.pg), 'premise: so does the Postgraduate Loan').toBeGreaterThan(0);
    expect(errors, 'Uncaught JS exceptions on the Pay Calculator').toHaveLength(0);
});

// "NOT DEDUCTED THIS PERIOD" REACHES THE £, NOT ONLY THE ROW (test audit, 22 Dec 2026). calculate() hands the tick to the
// loan rows' WORDS (buildLoanLines) and to the PRICING (takeHomeInputs), separately. Handed to the words alone — measured
// by passing the pricing `slSkip: false` — the row read "marked as not deducted on this payslip · £0.00" over a take-home
// that still had both loans taken off, and every browser test stayed green: the one suite that ticks the box
// (paycalc-saving.spec.js) does it for a member with no loan. So the tick is held to the figure: ticked, the take-home is
// the Taxable Pay shown less tax and National Insurance and nothing else; un-ticked, both loans come off again.
test('paycalc: "not deducted this period" takes both loans out of the take-home, and un-ticking puts them back', async ({ page }) => {
    const errors = collectFatalErrors(page);
    await openInvented(page, { name: 'L. Loanexample', clock: '2026-10-21T09:00:00Z', payday: '2026-10-23',
        size: { width: 1366, height: 768 }, seed: { sl: 'plan2', pg_loan: '1' } });
    const th = getThresholds('2026/27');
    /** The rows and what they rest on, read in ONE evaluate; a row not drawn reads ''. */
    const read = () => page.evaluate(() => {
        const cell = (/** @type {string} */ key, /** @type {string} */ part) => document.querySelector(`#summary [data-row="${key}"] .${part}`)?.textContent ?? '';
        return { taxable: cell('sum-after-pension', 'val'), sl: cell('sum-sl', 'val'), slWords: cell('sum-sl', 'lbl'), pg: cell('sum-pg', 'val'),
            net: cell('sum-net', 'val'), code: /** @type {HTMLInputElement} */ (document.getElementById('taxCode')).value };
    });
    /** Pennies between the take-home shown and the Taxable Pay shown less tax, NI and `loans`. @param {Awaited<ReturnType<typeof read>>} r @param {number} loans */
    const apart = (r, loans) => {
        const taxable = poundsOf(r.taxable);
        return penniesApart(poundsOf(r.net), taxable - computeTax(taxable, r.code, th).tax - computeNI(taxable, th.ni) - loans);
    };
    /** Tick or clear the box as its change handler hears it. @param {boolean} on */
    const setSkip = (on) => page.evaluate((v) => {
        const t = /** @type {HTMLInputElement} */ (document.getElementById('slSkipCheck'));
        t.checked = v;
        t.dispatchEvent(new Event('change', { bubbles: true }));
    }, on);
    const bothLoansOff = async () => { const r = await read(); return apart(r, poundsOf(r.sl) + poundsOf(r.pg)); };

    // Un-ticked, and polled until the calendar's suggestions have landed: both loans are in the figure.
    await expect.poll(bothLoansOff, 'premise: the take-home has both loan rows taken off').toBe(0);
    const before = await read();
    expect(poundsOf(before.sl), 'premise: Plan 2 deducts on this payslip').toBeGreaterThan(0);
    expect(poundsOf(before.pg), 'premise: so does the Postgraduate Loan').toBeGreaterThan(0);

    await setSkip(true);
    await expect(page.locator('#summary [data-row="sum-sl"] .lbl')).toHaveText('Student Loan — marked as not deducted on this payslip');
    await expect(page.locator('#summary [data-row="sum-sl"] .val')).toHaveText('£0.00');
    await expect(page.locator('#summary [data-row="sum-pg"]'), 'one row speaks for both loans').toHaveCount(0);
    await expect.poll(async () => apart(await read(), 0), 'ticked: nothing but tax and National Insurance comes off').toBe(0);
    expect(poundsOf((await read()).net), 'and so the take-home is higher than with the loans').toBeGreaterThan(poundsOf(before.net));

    await setSkip(false);
    await expect(page.locator('#summary [data-row="sum-pg"]')).toHaveCount(1);
    await expect.poll(bothLoansOff, 'un-ticked: both loans come off again').toBe(0);
    expect(errors, 'Uncaught JS exceptions on the Pay Calculator').toHaveLength(0);
});

// THE YEAR SO FAR TAKES THE LOANS OFF TOO (test audit, 22 Dec 2026). calculate() hands the plan, the Postgraduate Loan
// and the stop to "This tax year so far" (renderYearCard) apart from the payslip's own pricing, and no browser test had a
// loan AND an entered payslip: handed "no loan", the year's take-home lost both deductions with every lane green
// (measured). With ONE payslip entered — the one on screen, every box typed — the year so far IS that payslip, so each of
// its rows is held to the row above it: the Student Loan row is the two loan rows together, and the take-home the take-home.
test('paycalc: with one payslip entered, "This tax year so far" is that payslip — both loans off, the same take-home', async ({ page }) => {
    const errors = collectFatalErrors(page);
    await openInvented(page, { name: 'L. Loanexample', clock: '2026-10-25T09:00:00Z', payday: '2026-10-23',
        size: { width: 1366, height: 768 }, seed: { sl: 'plan2', pg_loan: '1' } });
    // EVERY hours box typed, so the payslip is saved as it is shown: a figure the calendar suggested is counted in the
    // payslip's £ and kept nowhere (invariant 11), and the year so far reads what is kept.
    const typed = /** @type {Record<string, number>} */ ({ satH: 8, otH: 2, otM: 30, rdwH: 8 });
    for (const { hId, mId } of HM_PAIRS) {
        for (const id of [hId, mId]) if (await page.locator(`#${id}`).isVisible()) await page.locator(`#${id}`).fill(String(typed[id] ?? 0));
    }
    await expect(page.locator('input.roster-suggested'), 'no box is left in the calendar’s gold').toHaveCount(0);
    await expect(page.locator('#ytdYearSoFar')).toContainText('1 of 8 paid payslips entered');
    /** The payslip's rows and the year's, read in ONE evaluate, in pence. */
    const read = () => page.evaluate(() => {
        const pence = (/** @type {string} */ sel) => Math.round(parseFloat((document.querySelector(sel)?.textContent ?? '').replace(/[^0-9.]/g, '')) * 100);
        const slip = (/** @type {string} */ key) => pence(`#summary [data-row="${key}"] .val`);
        const year = (/** @type {string} */ key) => pence(`#ytdYearSoFar [data-row="${key}"] .val`);
        return { payslip: { taxable: slip('sum-after-pension'), tax: slip('sum-tax'), ni: slip('sum-ni'), loans: slip('sum-sl') + slip('sum-pg'), net: slip('sum-net') },
            year: { taxable: year('yso-taxable'), tax: year('yso-tax'), ni: year('yso-ni'), loans: year('yso-sl'), net: year('yso-net') },
            sl: slip('sum-sl'), pg: slip('sum-pg') };
    });
    // Polled until the page has settled, each look reading both halves in the same moment; then said row for row.
    await expect.poll(async () => { const r = await read(); return JSON.stringify(r.year) === JSON.stringify(r.payslip); },
        'the year so far never came to equal the one payslip entered').toBe(true);
    const r = await read();
    expect(r.year, 'the year so far is the one payslip entered, row for row').toEqual(r.payslip);
    expect(r.sl, 'premise: Plan 2 deducts on this payslip').toBeGreaterThan(0);
    expect(r.pg, 'premise: so does the Postgraduate Loan').toBeGreaterThan(0);
    expect(errors, 'Uncaught JS exceptions on the Pay Calculator').toHaveLength(0);
});

// PEER TRAINING, TO THE £ (test audit, 22 Dec 2026). Each day pays two hours at the basic rate, on top of the contract
// (payslipGross, unit-tested). The page's half — calculate() reading the stepper and handing the days on — was held
// only by a pattern match on its source text (paycalc.test.mjs): passed 0 days, every browser test that works the
// stepper stayed green, because each checks the count or the printed page and none the money. At the settled 2026/27
// CEA rate, £21.486, on the 23 Oct 2026 payslip (after the award, no bank holiday in its weeks), every hours box typed 0:
//   Basic 140h × £21.486 = £3,008.04 · Peer Training 2 days × 2h × £21.486 = £85.94 · London Allowance £286.10
//   Total pay £3,380.08
test('paycalc: two Peer Training days pay two hours each at the basic rate, on top of the contract', async ({ page }) => {
    const errors = collectFatalErrors(page);
    await openInvented(page, { name: 'T. Trainexample', clock: '2026-10-21T09:00:00Z', payday: '2026-10-23',
        size: { width: 1366, height: 768 } });
    await typeZeros(page);
    const row = (/** @type {string} */ key) => page.locator(`[data-row="${key}"] .b-val, #summary [data-row="${key}"] .val`);
    await expect(row('sum-total'), 'premise: with no days, basic and the London Allowance alone').toHaveText('£3,294.14');
    await expect(page.locator('[data-row="bd-peer"]'), 'premise: and no Peer Training row').toHaveCount(0);

    await page.locator('#peerPlus').click();
    await page.locator('#peerPlus').click();
    await expect(page.locator('#peerVal')).toHaveText('2');
    await expect(row('bd-peer')).toHaveText('£85.94');
    await expect(row('bd-basic'), 'on top of the contract, never inside it').toHaveText('£3,008.04');
    await expect(row('bd-london')).toHaveText('£286.10');
    await expect(row('sum-total')).toHaveText('£3,380.08');

    await page.locator('#peerMinus').click();
    await expect(row('bd-peer'), 'one day: two hours').toHaveText('£42.97');
    await expect(row('sum-total')).toHaveText('£3,337.11');

    // IT CAN BE EVERY SHIFT (owner, 1 Jan 2027): the count stopped at 10. It stops now at the 28 days a payslip covers, and is kept.
    const plus = (/** @type {number} */ n) => page.locator('#peerPlus').evaluate((b, k) => { for (let i = 0; i < k; i++) /** @type {HTMLElement} */ (b).click(); }, n);
    await plus(10);
    await expect(page.locator('#peerVal'), 'past ten').toHaveText('11');
    await plus(20);
    await expect(page.locator('#peerVal'), 'every day of the payslip, and no more').toHaveText('28');
    await expect(row('bd-peer'), '28 × 2h × £21.486').toHaveText('£1,203.22');
    await expect(row('sum-total')).toHaveText('£4,497.36');
    await page.reload();
    await expect(page.locator('#peerVal'), 'saved').toHaveText('28');
    expect(errors, 'Uncaught JS exceptions on the Pay Calculator').toHaveLength(0);
});

// THE BANK HOLIDAY AND BOXING DAY ROWS, AGAINST FIGURES WORKED BY HAND (test audit, 21 Dec 2026). The 15 Jan 2027 payslip
// (13 Dec – 9 Jan) holds Christmas, Boxing Day and New Year, so it offers both rows. At the settled 2026/27 CEA rate,
// £21.486, with London £286.10 after the 28 Aug 2026 award:
//   Bank Holiday Rostered 7h × £21.486 × 1.25 = £188.00 — inside the 140 contracted hours, so basic is 133h × £21.486 = £2,857.64
//   Bank Holiday Overtime 4h × £21.486 × 1.25 = £107.43 — on top of them
//   Boxing Day 8h × £21.486 × 3 = £515.66
//   Total pay £2,857.638 + £188.0025 + £107.43 + £515.664 + £286.10 = £3,954.83
// Every other box is typed 0, so nothing of the calendar's reaches the £.
test('paycalc: the Bank Holiday and Boxing Day rows are the hours at their rates, inside and on top of the contract', async ({ page }) => {
    const errors = collectFatalErrors(page);
    await openInvented(page, { name: 'B. Holidayexample', clock: '2027-01-20T09:00:00Z', payday: '2027-01-15',
        size: { width: 1366, height: 768 } });
    const typed = { bhH: 7, bhOtH: 4, boxH: 8 };
    for (const { hId, mId } of HM_PAIRS) {
        await page.locator(`#${hId}`).fill(String(/** @type {Record<string, number>} */ (typed)[hId] ?? 0));
        await page.locator(`#${mId}`).fill('0');
    }
    await expect(page.locator('input.roster-suggested'), 'no box is left in the calendar’s gold').toHaveCount(0);
    const row = (/** @type {string} */ key) => page.locator(`[data-row="${key}"] .b-val, #summary [data-row="${key}"] .val`);
    await expect(row('bd-bh')).toHaveText('£188.00');
    await expect(row('bd-bh-ot')).toHaveText('£107.43');
    await expect(row('bd-boxing')).toHaveText('£515.66');
    await expect(row('bd-basic')).toHaveText('£2,857.64');
    await expect(row('bd-london')).toHaveText('£286.10');
    await expect(row('sum-total')).toHaveText('£3,954.83');
    expect(errors, 'Uncaught JS exceptions on the Pay Calculator').toHaveLength(0);
});

// THE LOAN ROWS, THROUGH calculate(). Their words are buildLoanLines' (paycalc-breakdown.js) and are
// pinned in Node; what only the page can show is that calculate() hands it the plan's own label from
// the select and the date of the payslip the deductions stopped on — the wiring, not the rule.
test('paycalc: the loan rows name the plan picked and the payslip deductions stopped on', async ({ page }) => {
    const errors = collectFatalErrors(page);
    await page.clock.setFixedTime(new Date('2026-11-08T12:00:00'));   // on screen: the 20 Nov payslip (P58)
    await seedSession(page);
    await page.addInitScript(() => {
        localStorage.setItem('myb_pc_ns_migrated', '1');
        localStorage.setItem('myb_pc_gmiller_sl', 'plan4');
        localStorage.setItem('myb_pc_gmiller_sl_paid_off', '57');   // stopped from the 23 Oct payslip
        // 25 Sep, before the stop: a £2,000 correction takes pay well under any loan threshold
        localStorage.setItem('myb_pc_gmiller_p56', JSON.stringify({ otherAdj: -2000 }));
    });
    await page.goto('/paycalc.html');
    const summary = page.locator('#summary');
    await expect(summary).toContainText('Student Loan — not deducted from your 23 Oct payslip onwards');
    await page.evaluate(() => {
        const sel = /** @type {HTMLSelectElement} */ (document.getElementById('periodSelect'));
        for (const o of sel.options) o.selected = o.value === '56';
        sel.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await expect(summary).toContainText(
        'Student Loan — no deduction: pay after pension is under the Plan 4 (Scotland) threshold (£2,599.61 per period)');
    expect(errors, 'Uncaught JS exceptions on the Pay Calculator').toHaveLength(0);
});

test('paycalc: "This tax year so far" takes no loan from the payslip the deductions stopped on', async ({ page }) => {
    const errors = collectFatalErrors(page), loan = page.locator('#ytdYearSoFar [data-row="yso-sl"]');
    const who = { name: 'L. Loanexample', clock: '2026-11-08T12:00:00Z', payday: '2026-10-23' }, seed = { ...savedPayslips(55, 57), sl: 'plan2' };
    await openInvented(page, { ...who, seed: { ...seed, sl_paid_off: '57' } });
    const stopped = poundsOf(await loan.textContent());
    expect(stopped, 'premise: the two before it paid one').toBeGreaterThan(0);
    await page.locator('#slPaidOffFrom').evaluate(s => { /** @type {HTMLSelectElement} */ (s).value = ''; s.dispatchEvent(new Event('change', { bubbles: true })); });
    await expect.poll(async () => poundsOf(await loan.textContent()), 'three equal payslips against two').toBe(stopped * 1.5);
    expect(errors).toHaveLength(0);
});

// "NO — STILL DEDUCTED" ON SCREEN IS AN ANSWER, NOT A BLANK (pay audit, 16 Dec 2026). takeHomeInputs'
// rule 4 is pinned in Node; what only the page shows is that calculate() hands it the select's choice
// only when the select HOLDS one. A chosen "No" whose save is refused must price as "No" (it used to
// fall through to the stored stop), and a select holding nothing must still follow the stored stop.
test('paycalc: the loan stop follows the select when it holds a choice, the record when it holds none', async ({ page }) => {
    const errors = collectFatalErrors(page);
    await page.clock.setFixedTime(new Date('2026-11-08T12:00:00'));   // on screen: the 20 Nov payslip (P58)
    await seedSession(page);
    await page.addInitScript(() => {
        localStorage.setItem('myb_pc_ns_migrated', '1');
        localStorage.setItem('myb_pc_gmiller_sl', 'plan2');
        localStorage.setItem('myb_pc_gmiller_sl_paid_off', '57');   // stopped from the 23 Oct payslip
    });
    await page.goto('/paycalc.html');
    const summary = page.locator('#summary');
    await expect(summary).toContainText('Student Loan — not deducted from your 23 Oct payslip onwards');

    // Nothing selected (a payslip no option carries): the record stays in force.
    await page.evaluate(() => {
        const stop = /** @type {HTMLSelectElement} */ (document.getElementById('slPaidOffFrom'));
        stop.value = '9999';
        const plan = /** @type {HTMLSelectElement} */ (document.getElementById('studentLoan'));
        plan.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(await page.evaluate(() => /** @type {HTMLSelectElement} */ (document.getElementById('slPaidOffFrom')).selectedIndex),
        'premise: the select holds no choice').toBe(-1);
    await expect(summary).toContainText('Student Loan — not deducted from your 23 Oct payslip onwards');

    // "No — still deducted" chosen, and its save refused: the price follows the screen.
    await page.evaluate(() => {
        const set = Storage.prototype.setItem;
        Storage.prototype.setItem = function (k, v) {
            if (String(k).endsWith('_sl_paid_off')) throw new DOMException('refused for the test', 'QuotaExceededError');
            return set.call(this, k, v);
        };
        const stop = /** @type {HTMLSelectElement} */ (document.getElementById('slPaidOffFrom'));
        for (const o of stop.options) o.selected = o.value === '';
        stop.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(await page.evaluate(() => localStorage.getItem('myb_pc_gmiller_sl_paid_off')),
        'premise: the record still holds the old stop').toBe('57');
    await expect(summary).not.toContainText('not deducted from your');
    await expect(summary).toContainText('Student Loan');
    expect(errors, 'Uncaught JS exceptions on the Pay Calculator').toHaveLength(0);
});

// PLAN 5 IS NOT REPAYABLE BEFORE 2026/27 (pay audit G2, 16 Dec 2026): calculate() disables the option
// wherever the year's loan table has no Plan 5, and no browser test held it.
test('paycalc: Plan 5 can be picked on a 2026/27 payslip, not on a 2025/26 one', async ({ page }) => {
    const errors = collectFatalErrors(page);
    await seedSession(page);
    await page.addInitScript(() => { localStorage.setItem('myb_pc_ns_migrated', '1'); });
    const plan5 = page.locator('#studentLoan option[value="plan5"]');
    await page.clock.setFixedTime(new Date('2025-11-08T12:00:00'));
    await page.goto('/paycalc.html');
    await expect(page.locator('#netDisplay')).toHaveText(/£\d/);
    await expect(plan5).toBeDisabled();
    await page.clock.setFixedTime(new Date('2026-11-08T12:00:00'));
    await page.goto('/paycalc.html');
    await expect(page.locator('#netDisplay')).toHaveText(/£\d/);
    await expect(plan5).toBeEnabled();
    expect(errors, 'Uncaught JS exceptions on the Pay Calculator').toHaveLength(0);
});

test('paycalc: the Holiday Pay Premium joins take-home ONLY when the tick is on', async ({ page }) => {
    const errors = collectFatalErrors(page);
    // The 2025/26 premium is paid on the first January payslip of 2027 (TAX_YEARS.hppPaidJan), so
    // this clock lands the calculator on the one payslip of the year that can carry it.
    await page.clock.setFixedTime(new Date('2027-01-10T09:00:00Z'));
    await seedSession(page);
    await seedMember(page);
    // A CONFIRMED premium, seeded as the figure a member copies off the January payslip — the
    // amount here is payslip-shaped rather than rate-derived, and the gate is what is under test.
    // A confirmed actual also keeps the banner's wording free of the estimate hedge, so the two
    // sentences below discriminate on the include state alone.
    const PREMIUM = 1843.01;
    await page.addInitScript((amt) => {
        localStorage.setItem('myb_pc_ns_migrated', '1');
        localStorage.setItem('myb_pc_gmiller_hpp_actual_2025_26', String(amt));
    }, PREMIUM);
    await page.goto('/paycalc.html');
    await expect(page.locator('#pensionAmt')).toBeVisible();
    await expect(page.locator('#hppActiveBanner')).toBeVisible();

    await expect(page.locator('#hppBannerTick')).not.toBeChecked();
    await expect(page.locator('#hppBannerText')).toContainText('not added to this estimate');
    // Confirmed, so not hedged: the figure was copied off this payslip (whole-app check, 10 Nov 2026).
    await expect(page.locator('#hppBannerText')).toContainText('Your Holiday Pay Premium of £1,843.01 is on this payslip');
    await expect(page.locator('#provChips')).not.toContainText('Holiday Pay Premium');
    await expect(page.locator('#netLabel')).toHaveText('💷 Estimated take-home pay');
    const excluded = poundsOf(await page.locator('#netDisplay').textContent());
    expect(excluded, 'the take-home figure rendered').toBeGreaterThan(0);

    await page.locator('#hppBannerTick').check();
    await expect(page.locator('#hppBannerText')).toContainText('✓ Includes');
    await expect(page.locator('#hppBannerText')).toContainText('Holiday Pay Premium');
    await expect(page.locator('#provChips')).toContainText('Holiday Pay Premium');
    // Confirmed, so named plainly: the line over the £ says the premium is in it (test audit, 22 Dec 2026).
    await expect(page.locator('#netLabel')).toHaveText('💷 Estimated take-home pay (includes Holiday Pay Premium)');
    await expect.poll(async () => poundsOf(await page.locator('#netDisplay').textContent()))
        .toBeGreaterThan(excluded);
    const included = poundsOf(await page.locator('#netDisplay').textContent());

    // WHAT the premium does to the take-home, to the penny, not only that it raises it: it is added to the pay
    // BEFORE tax and NI, so each figure is the engine's for the Taxable Pay the summary shows (`engineTakeHome`).
    const takeHome = await engineTakeHome(page, '2026/27');
    expect(await summaryPounds(page, 'sum-hpp'), 'the premium row carries the confirmed figure').toBe(PREMIUM);
    const taxableWith = await summaryPounds(page, 'sum-after-pension');
    expect(penniesApart(included, takeHome(taxableWith)), 'ticked: the engine’s take-home for that Taxable Pay').toBe(0);
    expect(penniesApart(excluded, takeHome(taxableWith - PREMIUM)), 'unticked: the same pay without the premium').toBe(0);

    await page.locator('#hppBannerTick').uncheck();
    await expect(page.locator('#hppBannerText')).toContainText('not added to this estimate');
    await expect.poll(async () => poundsOf(await page.locator('#netDisplay').textContent()))
        .toBe(excluded);
    expect(penniesApart(await summaryPounds(page, 'sum-after-pension'), taxableWith - PREMIUM), 'the premium came off the Taxable Pay').toBe(0);
    expect(errors, 'Uncaught JS exceptions on the Holiday Pay Premium opt-in').toHaveLength(0);
});

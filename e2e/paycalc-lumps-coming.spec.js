// @ts-check
/**
 * paycalc-lumps-coming.spec.js — Release 4 of the Pay Calculator evolution plan, in a real browser: the result card's
 * "Coming up" rows (call 6), the Year to Date line naming a lump (call 7), and the ways between the three cards (§2).
 * Which rows show and what they say is unit-tested beside the module (paycalc-lumps-coming.test.mjs); what only a page
 * shows is the WIRING — that calculate() hands the module the card's own figure and the green notes' own state, that
 * the rows are drawn where the notes are not, and that each link opens its card with focus inside it.
 *
 * The members are invented (test-fixtures/invented-members.mjs), served into the real roster file. Each case pins the
 * clock and empties `__E2E.docs`, so the calendar's suggestions are the base roster's alone. Internal payslip numbers:
 * 2025/26 is p37–p49, 2026/27 p50–p62 (23 Oct 2026 is p57, 20 Nov p58, 18 Dec p59, 15 Jan 2027 p60).
 *
 * THE WINDOW (owner, 19 Dec 2026: "Before only, clearly marked"): a row shows on the two payslips BEFORE the one that
 * carries its lump, under "Coming up — not in this estimate", while that payday is still to come — never after it,
 * never once it is paid. The one exception: the premium's own payslip with no known figure, a row with no £.
 */
import { test, expect, withInventedMember } from './fixtures.js';
import { collectFatalErrors, seedSession } from './helpers.js';
import { PT_QUIET, payPageReady } from './paycalc-helpers.js';
import { memberSlug } from '../paycalc-migrations.js';

const CEA = { name: 'C. Comingexample', currentWeek: 1, rosterType: 'main', role: 'CEA' };
const JOINER = { name: 'J. Comingjoiner', currentWeek: 1, rosterType: 'main', role: 'CEA', startDate: new Date(2026, 8, 7) };

/** A saved payslip with some premium hours, in the page's own schema. @param {number} n */
const hours = n => JSON.stringify({ satH: n % 3 === 0 ? 7 : 0, satM: 0, sunH: n % 4 === 0 ? 8 : 0, sunM: 0, bhH: 0, bhM: 0,
    bhOtH: 0, bhOtM: 0, otH: 2, otM: 0, rdwH: n % 2 ? 8 : 0, rdwM: 0, boxH: 0, boxM: 0, peer: 0, slSkip: false, otherAdj: 0,
    noSpecialHours: false, actualNet: null, actualGross: null, actualTax: null, actualNi: null, actualPension: null });
/** Saved payslips `from`..`to`, keyed as the page keys them. @param {number} from @param {number} to */
const payslips = (from, to) => Object.fromEntries(Array.from({ length: to - from + 1 }, (_, i) => [`p${from + i}`, hours(from + i)]));

/**
 * Sign in an invented member at a fixed clock, seed their storage ONCE (later loads see what the page wrote), and
 * open `payday`'s payslip.
 * @param {import('@playwright/test').Page} page @param {Record<string, unknown>} fields @param {string} clock
 * @param {Record<string, string>} seed @param {string} payday
 */
async function open(page, fields, clock, seed, payday) {
    const name = await withInventedMember(page, fields);
    const pc = `myb_pc_${memberSlug(name)}_`;
    await page.clock.setFixedTime(new Date(clock));
    await seedSession(page, name);
    await page.addInitScript(PT_QUIET);
    await page.addInitScript(() => { const w = /** @type {any} */ (window); w.__E2E = { ...(w.__E2E || {}), docs: [] }; });
    const all = Object.fromEntries(Object.entries({ setup: '1', setup_2025_26: '1', setup_2026_27: '1', code: '1257L', ...seed })
        .map(([k, v]) => [`${pc}${k}`, v]));
    await page.addInitScript((s) => {
        if (sessionStorage.getItem('__coming_seeded')) return;
        sessionStorage.setItem('__coming_seeded', '1');
        for (const [k, v] of Object.entries(s)) localStorage.setItem(k, v);
    }, all);
    await goTo(page, payday);
    return pc;
}

/** Open another payslip by its payday. @param {import('@playwright/test').Page} page @param {string} payday */
async function goTo(page, payday) {
    await page.goto(`/paycalc.html?payday=${payday}`);
    await payPageReady(page);
}

const rows = (/** @type {import('@playwright/test').Page} */ page) => page.locator('#lumpsComing .coming-row');
/** The premium's row alone. */
const premiumRow = (/** @type {import('@playwright/test').Page} */ page) => rows(page).filter({ hasText: 'Holiday Pay Premium' });
const LABEL = 'Coming up — not in this estimate';
/** The rows' group, found as a screen reader finds it: by the name its label gives it. */
const group = (/** @type {import('@playwright/test').Page} */ page) => page.getByRole('group', { name: LABEL, exact: true });

test('coming up (C1): on 19 Dec a member with NOTHING stored is told which premium is next, and the row opens the card at part 1', async ({ page }) => {
    const errors = collectFatalErrors(page);
    const pc = await open(page, CEA, '2026-12-19T09:00:00Z', {}, '2026-12-18');
    await expect(premiumRow(page)).toHaveCount(1);
    await expect(rows(page).first(), 'the premium’s row leads').toHaveAttribute('data-card', 'hpp');
    await expect(premiumRow(page).locator('.coming-title')).toHaveText('Holiday Pay Premium for 2025/26');
    await expect(premiumRow(page).locator('.coming-line')).toHaveText('On your 15 January 2027 payslip · not estimated yet');
    await expect(premiumRow(page).locator('.coming-go')).toHaveText('›');
    await expect(premiumRow(page), 'no estimate, no figure — and never “Includes”').not.toContainText(/Includes|£/);
    expect(await page.evaluate((prefix) => Object.keys(localStorage).filter(k => k.startsWith(`${prefix}hpp_est`)), pc),
        'premise: no estimate is stored — invariant 16’s gap, the member the row is for').toEqual([]);

    // The row opens the card, brings it into view and puts focus on its first part.
    await expect(page.locator('#hppCardBody')).not.toHaveClass(/\bopen\b/);
    await premiumRow(page).click();
    await expect(page.locator('#hppCardBody')).toHaveClass(/\bopen\b/);
    await expect(page.locator('#hppWhen')).toBeFocused();
    await expect(page.locator('#hppWhen')).toContainText('2025/26’s');
    await expect(page.locator('#hppCard')).toBeInViewport();

    // Two payslips before (20 Nov): the row still shows. From the keyboard: the row is a button in the Tab order, and
    // Enter goes the same way.
    await goTo(page, '2026-11-20');
    await expect(premiumRow(page).locator('.coming-line')).toHaveText('On your 15 January 2027 payslip · not estimated yet');
    await expect(page.locator('#hppCardBody')).not.toHaveClass(/\bopen\b/);
    await premiumRow(page).focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('#hppWhen')).toBeFocused();
    expect(errors, `fatal errors: ${errors.join(', ')}`).toHaveLength(0);
});

test('coming up, clearly marked: on 18 Dec the row stands under “Coming up — not in this estimate”, which names its group — on the January payslip with no figure it has no £, and the one after carries none', async ({ page }) => {
    const errors = collectFatalErrors(page);
    await open(page, CEA, '2026-12-19T09:00:00Z', {}, '2026-12-18');
    // One payslip before the premium's: the label, then the row, in one group the label names.
    const label = page.locator('#lumpsComing .coming-label');
    await expect(label).toBeVisible();
    await expect(label).toHaveText(LABEL);
    await expect(group(page)).toBeVisible();
    await expect(group(page).locator('.coming-row')).toHaveCount(await rows(page).count());
    await expect(group(page).getByRole('button', { name: /Holiday Pay Premium for 2025\/26/ })).toBeVisible();
    // The label sits above the rows, and the rows below the result's figures — apart from them by a hairline.
    const [labelBox, rowBox, sumBox] = await Promise.all([label.boundingBox(), premiumRow(page).boundingBox(), page.locator('#summary').boundingBox()]);
    expect(labelBox && rowBox && labelBox.y + labelBox.height <= rowBox.y + 1, 'the label first').toBe(true);
    expect(labelBox && sumBox && sumBox.y + sumBox.height <= labelBox.y, 'under the figures').toBe(true);
    // Quiet ink, never the figures' own: the label and the row's £ line are --text-mid.
    const ink = await page.evaluate(() => {
        const probe = document.createElement('span');
        probe.style.color = 'var(--text-mid)';
        document.body.appendChild(probe);
        const mid = getComputedStyle(probe).color;
        probe.remove();
        const c = (/** @type {string} */ sel) => getComputedStyle(/** @type {Element} */ (document.querySelector(sel))).color;
        return { mid, label: c('#lumpsComing .coming-label'), line: c('#lumpsComing .coming-line'), net: c('#netDisplay'),
            edge: getComputedStyle(/** @type {Element} */ (document.getElementById('lumpsComing'))).borderTopStyle };
    });
    expect(ink.label).toBe(ink.mid);
    expect(ink.line).toBe(ink.mid);
    expect(ink.line, 'not the take-home figure’s ink').not.toBe(ink.net);
    expect(ink.edge, 'a hairline sets the group apart').toBe('solid');

    // The January payslip itself carries the premium. With no figure its green note is hidden, so the one exception
    // signposts it there — under the same label, and never with a £ (a figure on this payslip is the note's).
    await goTo(page, '2027-01-15');
    await expect(page.locator('#hppActiveBanner')).toBeHidden();
    await expect(group(page).locator('.coming-row')).toHaveCount(1);
    await expect(premiumRow(page).locator('.coming-title')).toHaveText('Holiday Pay Premium for 2025/26');
    await expect(premiumRow(page).locator('.coming-line')).toHaveText('On this payslip · not estimated yet');
    await expect(page.locator('#lumpsComing'), 'never a £ on the carrier').not.toContainText('£');
    // The payslip after it: nothing.
    await goTo(page, '2027-02-12');
    await expect(rows(page)).toHaveCount(0);
    await expect(page.locator('#lumpsComing')).toBeHidden();
    expect(errors, `fatal errors: ${errors.join(', ')}`).toHaveLength(0);
});

test('coming up: the premium row says the card’s figure, steps aside for its green note — and the Year to Date line names the lump (call 7)', async ({ page }) => {
    const errors = collectFatalErrors(page);
    await open(page, CEA, '2026-12-19T09:00:00Z', payslips(37, 49), '2026-12-18');
    const figure = (await page.locator('#hppAmount').textContent())?.trim() ?? '';
    expect(figure, 'premise: the year’s payslips give an estimate').toMatch(/^£\d/);
    await expect(premiumRow(page).locator('.coming-line')).toHaveText(`On your 15 January 2027 payslip · about ${figure}`);

    // 15 Jan carries it, with a figure: the green note shows, and the row does not sit beside it.
    await goTo(page, '2027-01-15');
    await expect(page.locator('#hppActiveBanner')).toBeVisible();
    await expect(page.locator('#hppBannerText')).toContainText(figure);
    await expect(premiumRow(page), 'never beside its own green note').toHaveCount(0);
    // Call 7: the line names the lump and says why the figures matter here; when it shows is unchanged.
    const line = page.locator('#netYtdNudge');
    await expect(line).toBeVisible();
    await expect(line).toHaveText('This payslip carries your Holiday Pay Premium. It is taxed as pay on this one payslip, so its tax '
        + 'depends on your pay for the year so far. For a closer tax figure, copy the Year to Date figures from your 18 Dec payslip. Add them');
    // The payslip before carries no lump: the line there, where it shows, reads as it always has.
    await goTo(page, '2026-12-18');
    await expect(page.locator('#netYtdNudgeLump')).toHaveText('');
    expect(errors, `fatal errors: ${errors.join(', ')}`).toHaveLength(0);
});

test('coming up: back pay’s row on the award year’s payslips, its green note on 28 Aug, and nothing on a 2025/26 payslip', async ({ page }) => {
    const errors = collectFatalErrors(page);
    await open(page, CEA, '2026-08-24T09:00:00Z', payslips(50, 54), '2026-08-28');
    await expect(page.locator('#bpActiveBanner'), 'premise: the lump is worked out and lands here').toBeVisible();
    await expect(rows(page).filter({ hasText: 'Pay Rise Back Pay' }), 'never beside its own green note').toHaveCount(0);
    // Call 7, for back pay: 28 Aug is not paid yet, and 31 Jul's figures can be in hand.
    await expect(page.locator('#netYtdNudge')).toBeVisible();
    await expect(page.locator('#netYtdNudgeLump')).toHaveText('This payslip carries your Pay Rise Back Pay. It is taxed as pay '
        + 'on this one payslip, so its tax depends on your pay for the year so far. ');

    // The payslip before: back pay alone (January is far off), under its label.
    await goTo(page, '2026-07-31');
    await expect(rows(page)).toHaveCount(1);
    await expect(group(page)).toBeVisible();
    await expect(rows(page).nth(0).locator('.coming-title')).toHaveText('Pay Rise Back Pay for 2026/27');
    const lump = (await page.locator('#backPayTotalAmt').textContent())?.trim() ?? '';
    expect(lump, 'premise: the card has the lump').toMatch(/^£\d/);
    await expect(rows(page).nth(0).locator('.coming-line')).toHaveText(`On your 28 August 2026 payslip · roughly ${lump}`);
    await rows(page).nth(0).click();
    await expect(page.locator('#backPayBody')).toHaveClass(/\bopen\b/);
    await expect(page.locator('#bpAwardScope')).toBeFocused();
    await expect(page.locator('#backPayCard')).toBeInViewport();

    // The payslip after the one that pays it: nothing.
    await goTo(page, '2026-09-25');
    await expect(rows(page)).toHaveCount(0);

    // A 2025/26 payslip is about 2025/26's award, and 15 Jan 2027 is far off: nothing is coming.
    await goTo(page, '2026-03-13');
    await expect(page.locator('#hppActiveBanner')).toBeHidden();
    await expect(rows(page)).toHaveCount(0);
    expect(errors, `fatal errors: ${errors.join(', ')}`).toHaveLength(0);
});

test('coming up: a September 2026 joiner is announced no premium and no back pay on 18 Dec', async ({ page }) => {
    const errors = collectFatalErrors(page);
    await open(page, JOINER, '2026-12-19T09:00:00Z', {}, '2026-12-18');
    await expect(page.locator('#netDisplay')).not.toHaveText('£–');
    await expect(rows(page), 'no 2025/26 premium for a joiner, and 2026/27’s January is a year away').toHaveCount(0);
    expect(errors, `fatal errors: ${errors.join(', ')}`).toHaveLength(0);
});

test('cross-links (§2): the premium’s rough source opens Year to Date at its Taxable Pay, and “For the premium” opens the premium card', async ({ page }) => {
    const errors = collectFatalErrors(page);
    await open(page, CEA, '2026-12-19T09:00:00Z', payslips(37, 48), '2026-03-13');
    // "For the premium" in the Year to Date card, and its way back.
    await page.locator('#payslipCardChevron').click();
    await expect(page.locator('#ytdPremiumPart')).toBeVisible();
    await page.locator('#ytdPremiumLink').click();
    await expect(page.locator('#hppCardBody')).toHaveClass(/\bopen\b/);
    await expect(page.locator('#hppWhen')).toBeFocused();
    // The premium's rough source, on the year's last payslip: "Year to Date ›" opens the box it reads.
    await page.locator('#payslipCardChevron').click();
    await expect(page.locator('#payslipCardBody')).not.toHaveClass(/\bopen\b/);
    await page.locator('#hppModeYtd').check();
    const toYtd = page.locator('#hppYtdNeeds [data-hpp-ytd="here"]');
    await expect(toYtd).toHaveText('Year to Date ›');
    await toYtd.click();
    await expect(page.locator('#payslipCardBody')).toHaveClass(/\bopen\b/);
    await expect(page.locator('#ytdPay')).toBeFocused();
    expect(errors, `fatal errors: ${errors.join(', ')}`).toHaveLength(0);
});

test('cross-links (review of Release 4): on 18 Dec, "For the premium" is 2026/27’s — its link opens 2026/27’s block, not the lead', async ({ page }) => {
    const errors = collectFatalErrors(page);
    await open(page, CEA, '2026-12-19T09:00:00Z', {}, '2026-12-18');
    await page.locator('#payslipCardChevron').click();
    await expect(page.locator('#ytdPremiumNote'), 'premise: the sentence is about the payslip’s own year').toContainText('your 2026/27 Holiday Pay Premium');
    await expect(page.locator('#hppWhen'), 'premise: the card leads with 2025/26').toContainText('2025/26’s', { useInnerText: false });
    await expect(page.locator('#hppNextBody')).toBeHidden();
    await page.locator('#ytdPremiumLink').click();
    await expect(page.locator('#hppCardBody')).toHaveClass(/\bopen\b/);
    await expect(page.locator('#hppNextToggle')).toHaveAttribute('aria-expanded', 'true');
    await expect(page.locator('#hppNextToggle')).toContainText('2026/27’s premium (January 2028)');
    await expect(page.locator('#hppNextToggle'), 'focus lands on 2026/27’s block').toBeFocused();
    await expect(page.locator('#hppNextBody')).toBeVisible();
    await expect(page.locator('#hppNextLabel')).toContainText('2026/27');
    expect(errors, `fatal errors: ${errors.join(', ')}`).toHaveLength(0);
});

// "Once paid, nothing" (owner, 19 Dec 2026): the payslip before a lump's, looked back at after its payday, says nothing
// of it — the premium (from 20 Jan 2027) and back pay (from 1 Sep 2026).
test('coming up, once paid: the payslip before the lump’s, opened after its payday, has no row', async ({ page }) => {
    const errors = collectFatalErrors(page);
    await open(page, CEA, '2026-09-01T09:00:00Z', payslips(50, 54), '2026-07-31');
    await expect(page.locator('#backPayTotalAmt'), 'premise: the card still has the lump').toHaveText(/^£\d/);
    await expect(rows(page).filter({ hasText: 'Pay Rise Back Pay' }), '28 Aug is paid: nothing').toHaveCount(0);
    expect(errors, `fatal errors: ${errors.join(', ')}`).toHaveLength(0);
});

test('coming up, once paid: 18 Dec opened after 15 Jan’s payday names no premium', async ({ page }) => {
    const errors = collectFatalErrors(page);
    await open(page, CEA, '2027-01-20T09:00:00Z', payslips(37, 49), '2026-12-18');
    await expect(page.locator('#netDisplay')).not.toHaveText('£–');
    await expect(premiumRow(page), '15 Jan is paid: nothing').toHaveCount(0);
    expect(errors, `fatal errors: ${errors.join(', ')}`).toHaveLength(0);
});

// The rows are emptied at the start of every calculation and painted once at its end (paycalc-calculate.js), so a
// run that stops early — a payslip that could not be read, or the premium's own read refused — leaves none behind.
// Each case below opens one of those two early returns. (The premium's own read is a January payslip's alone; there,
// with no figure, the one row is the premium's own, with no £.)
test('coming up: moving to a payslip that could not be read takes the rows down with the estimate', async ({ page }) => {
    const errors = collectFatalErrors(page);
    const pc = await open(page, CEA, '2026-12-19T09:00:00Z', payslips(58, 58), '2026-12-18');
    await expect(rows(page), 'premise: the premium is coming').toHaveCount(1);
    await page.evaluate((k) => {   // every read of 20 Nov's payslip fails until the test lets it
        const w = /** @type {any} */ (window);
        const get = Storage.prototype.getItem;
        w.__failing = true;
        Storage.prototype.getItem = function (key) {
            if (key === k && w.__failing) throw new DOMException('busy', 'UnknownError');
            return get.call(this, key);
        };
    }, `${pc}p58`);
    await page.locator('#periodSelect').selectOption('58');
    await expect(page.locator('#saveStatus')).toHaveText('⚠ We couldn’t load this payslip — try again');
    await expect(page.locator('#netDisplay')).toHaveText('£–');
    await expect(rows(page), 'no row outlives the figures it came from').toHaveCount(0);
    await page.evaluate(() => { /** @type {any} */ (window).__failing = false; });
    await page.locator('#saveRetryBtn').click();
    await expect(rows(page), 'read again, it comes back').toHaveCount(1);
    expect(errors, `fatal errors: ${errors.join(', ')}`).toHaveLength(0);
});

test('coming up: a premium read refused while re-pricing the January payslip takes its row down too', async ({ page }) => {
    const errors = collectFatalErrors(page);
    const pc = await open(page, CEA, '2026-12-19T09:00:00Z', {}, '2027-01-15');
    // Nothing estimated: the green note is hidden, and the premium's own row stands on its payslip, with no £.
    await expect(page.locator('#hppActiveBanner')).toBeHidden();
    await expect(rows(page), 'premise: the premium’s row on its own payslip').toHaveCount(1);
    await expect(premiumRow(page).locator('.coming-line')).toHaveText('On this payslip · not estimated yet');
    await page.evaluate((k) => {   // every read of the premium's tick fails until the test lets it
        const w = /** @type {any} */ (window);
        const get = Storage.prototype.getItem;
        w.__failing = true;
        Storage.prototype.getItem = function (key) {
            if (key === k && w.__failing) throw new DOMException('busy', 'UnknownError');
            return get.call(this, key);
        };
    }, `${pc}hpp_inc_2025_26`);
    await page.locator('#otH').fill('2');
    await expect(page.locator('#saveStatus')).toHaveText('⚠ We couldn’t load this payslip’s Holiday Pay Premium — try again');
    await expect(page.locator('#netDisplay')).toHaveText('£–');
    await expect(rows(page), 'no row outlives the figures it came from').toHaveCount(0);
    await page.evaluate(() => { /** @type {any} */ (window).__failing = false; });
    await page.locator('#saveRetryBtn').click();
    await expect(rows(page), 'read again, it comes back').toHaveCount(1);
    await expect(page.locator('#lumpsComing')).not.toContainText('£');
    expect(errors, `fatal errors: ${errors.join(', ')}`).toHaveLength(0);
});

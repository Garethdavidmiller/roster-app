// @ts-check
/**
 * paycalc-ytd-in-place.spec.js — last year's Taxable Pay typed in the Holiday Pay Premium card (Release 5 of the Pay
 * Calculator evolution plan; the owner's call 8, 19 Dec 2026), in a real browser.
 *
 * What only a page shows is that the box in the premium card and the Year to Date card agree: the figure typed in the
 * premium card on a 2026/27 payslip leaves storage EXACTLY as typing it into the Year to Date card on 2025/26's last
 * payslip does (13 Mar 2026) — the whole of the member's storage, not a chosen few keys — and that a pair with anything
 * in it is never written, however it got there. The writer's rules are paycalc-ytd-in-place.test.mjs's.
 *
 * The member is invented (test-fixtures/invented-members.mjs), served into the real roster file; the clock is 19 Dec
 * 2026, when the card leads with 2025/26.
 */
import { test, expect, withInventedMember } from './fixtures.js';
import { collectFatalErrors, seedSession } from './helpers.js';
import { PT_QUIET, payPageReady } from './paycalc-helpers.js';
import { memberSlug } from '../paycalc-migrations.js';
import { TAX_YEARS, lastPNumOf } from '../paycalc-calc.js';

const CEA = { name: 'R. Roughexample', currentWeek: 1, rosterType: 'main', role: 'CEA' };
const TY25 = /** @type {import('../paycalc-calc.js').TaxYear} */ (TAX_YEARS.find(t => t.label === '2025/26'));
/** 13 Mar 2026, the year's last payslip, and 13 Feb 2026, the one before it. */
const MAR13 = lastPNumOf(TY25), FEB13 = MAR13 - 1;
/** A returning member with every setting saved as the Settings card stores it — the Year to Date card's autosave
 *  writes all of them on each keystroke (paycalc-settings.js → saveSettings), so with them already saved the two
 *  routes are compared on everything — and the rough source chosen for 2025/26, with nothing else of the year on record. */
const BASE = { setup: '1', setup_2025_26: '1', setup_2026_27: '1', setup_years_migrated: '1', code: '1257L', grade: 'roster',
    sl: 'none', sl_paid_off: '', pg_loan: '', pension_timeline: '[]', hpp_mode_2025_26: JSON.stringify({ mode: 'ytd', exact: '' }) };

/** Everything the member has in storage, by key without the member's prefix. @param {import('@playwright/test').Page} page @param {string} pc */
const stored = (page, pc) => page.evaluate((prefix) => Object.fromEntries(Object.keys(localStorage)
    .filter(k => k.startsWith(prefix)).sort().map(k => [k.slice(prefix.length), localStorage.getItem(k)])), pc);

/** Replace the member's storage with `seed` (on top of BASE). @param {import('@playwright/test').Page} page @param {string} pc @param {Record<string, string>} seed */
const reseed = (page, pc, seed) => page.evaluate(([prefix, s]) => {
    for (const k of Object.keys(localStorage)) if (k.startsWith(prefix)) localStorage.removeItem(k);
    for (const [k, v] of Object.entries(s)) localStorage.setItem(`${prefix}${k}`, v);
}, /** @type {[string, Record<string, string>]} */ ([pc, { ...BASE, ...seed }]));

/**
 * Sign the member in on 19 Dec 2026 and open `payday`'s payslip with the premium card open. Storage is seeded by the
 * caller (`reseed`) after the first load, so every route starts from the same bytes.
 * @param {import('@playwright/test').Page} page @param {string} payday @param {Record<string, string>} [seed]
 */
async function open(page, payday, seed = {}) {
    const name = await withInventedMember(page, CEA);
    const pc = `myb_pc_${memberSlug(name)}_`;
    await page.clock.setFixedTime(new Date('2026-12-19T09:00:00Z'));
    await seedSession(page, name);
    await page.addInitScript(PT_QUIET);
    await page.addInitScript(() => { const w = /** @type {any} */ (window); w.__E2E = { ...(w.__E2E || {}), docs: [] }; });
    await page.goto('/paycalc.html?payday=2026-12-18');
    await payPageReady(page);
    await go(page, pc, payday, seed);
    return pc;
}

/** Reseed and open `payday`'s payslip, the premium card open. @param {import('@playwright/test').Page} page @param {string} pc @param {string} payday @param {Record<string, string>} seed */
async function go(page, pc, payday, seed) {
    await reseed(page, pc, seed);
    await page.goto(`/paycalc.html?payday=${payday}`);
    await payPageReady(page);
    if (!await page.locator('#hppCardBody').evaluate(el => el.classList.contains('open'))) await page.locator('#hppCardToggle .collapse-chevron').click();
    await expect(page.locator('#hppCardBody')).toHaveCSS('visibility', 'visible');
}

test('call 8: typed in the premium card on 18 Dec, storage is EXACTLY what typing it into Year to Date on 13 Mar leaves', async ({ page }) => {
    const errors = collectFatalErrors(page);
    // The Year to Date card on the year's last payslip, the route call 8 saves the member.
    const pc = await open(page, '2026-03-13');
    await page.locator('#payslipCardChevron').click();
    await page.locator('#ytdPay').fill('41250.00');
    await expect(page.locator('#hppAmount')).toHaveText(/^£\d/);
    const viaYtdCard = await stored(page, pc);
    expect(viaYtdCard[`ytd_src_2025_26`], 'premise: the card stamps 13 Mar').toBe(String(MAR13));

    // The same figure in the premium card, from a 2026/27 payslip, from the same storage.
    await go(page, pc, '2026-12-18', {});
    await expect(page.locator('#hppYtdPayLabel')).toHaveText('Taxable Pay — Year to Date, on your 13 March 2026 payslip');
    const box = page.locator('#hppYtdPayIn');
    await expect(box, 'a 16px box: iOS zooms into anything smaller').toHaveCSS('font-size', /^(1[6-9]|[2-9]\d)(\.\d+)?px$/);
    await box.fill('41250.00');
    await box.press('Enter');
    await expect(page.locator('#hppYtdField'), 'the box gives way to what the pair holds').toBeHidden();
    await expect(page.locator('#hppYtdNeeds')).toHaveText('Reads your 2025/26 Year to Date Taxable Pay, £41,250.00, from your 13 March 2026 payslip. From which payslip? ›');
    await expect(page.locator('#hppYtdNeeds'), 'focus follows to what was kept').toBeFocused();
    await expect(page.locator('#hppAmount'), 'the rough estimate, as from any source').toHaveText(/^£\d/);
    expect(await stored(page, pc), 'byte-identical to the Year to Date card on 13 Mar').toEqual(viaYtdCard);
    await expect(page.locator('#hppYtdNeeds a.bp-ytd-link')).toHaveAttribute('href', './paycalc.html?payday=2026-03-13#payslipCard');
    expect(errors, `fatal errors: ${errors.join(', ')}`).toHaveLength(0);
});

test('call 8: typed in the premium card on 13 Mar, the Year to Date card shows it — and a Settings save keeps it', async ({ page }) => {
    const errors = collectFatalErrors(page);
    const pc = await open(page, '2026-03-13');
    await page.locator('#hppYtdPayIn').fill('41250.00');
    await page.locator('#hppYtdPayIn').press('Enter');
    await expect(page.locator('#hppYtdField')).toBeHidden();
    await page.locator('#payslipCardChevron').click();
    await expect(page.locator('#ytdPay'), 'the card on screen shows the pair just written').toHaveValue('41250.00');
    await expect(page.locator('#ytdSrcSelectTrigger')).toContainText('13 March 2026');
    // Any Settings edit writes the Year to Date boxes too (saveSettings): a blank box left on screen would erase it.
    await page.locator('#taxCode').evaluate((el) => el.dispatchEvent(new Event('input', { bubbles: true })));
    const after = await stored(page, pc);
    expect([after.ytd_pay_2025_26, after.ytd_tax_2025_26, after.ytd_src_2025_26]).toEqual(['41250.00', '', String(MAR13)]);
    expect(errors, `fatal errors: ${errors.join(', ')}`).toHaveLength(0);
});

test('call 8: a pair copied from 13 Feb is shown, never written over — and "From which payslip?" opens its picker', async ({ page }) => {
    const errors = collectFatalErrors(page);
    const feb = { ytd_pay_2025_26: '39100.00', ytd_tax_2025_26: '2900.00', ytd_src_2025_26: String(FEB13) };
    const pc = await open(page, '2026-12-18', feb);
    await expect(page.locator('#hppYtdNeeds')).toHaveText('Reads your 2025/26 Year to Date Taxable Pay, £39,100.00, from your 13 February 2026 payslip. From which payslip? ›');
    await expect(page.locator('#hppYtdField'), 'no box over a pair with figures in it').toBeHidden();
    const pair = await stored(page, pc);
    expect([pair.ytd_pay_2025_26, pair.ytd_tax_2025_26, pair.ytd_src_2025_26], 'the 13 Feb pair untouched').toEqual(['39100.00', '2900.00', String(FEB13)]);
    // On a 2025/26 payslip the link opens the Year to Date card at its "From which payslip?" picker.
    await go(page, pc, '2026-03-13', feb);
    const link = page.locator('#hppYtdNeeds [data-hpp-ytd="src"]');
    await expect(link).toHaveText('From which payslip? ›');
    await link.click();
    await expect(page.locator('#payslipCardBody')).toHaveClass(/\bopen\b/);
    await expect(page.locator('#ytdSrcSelectTrigger')).toBeFocused();
    await expect(page.locator('#ytdSrcSelectTrigger')).toContainText('13 February 2026');
    expect(errors, `fatal errors: ${errors.join(', ')}`).toHaveLength(0);
});

test('call 8: a pair with anything in it is never written — not even one filled in another tab while the box was open', async ({ page }) => {
    const errors = collectFatalErrors(page);
    const pc = await open(page, '2026-12-18', { ytd_tax_2025_26: '3100.00' });
    await expect(page.locator('#hppYtdField'), 'Tax Paid alone: no box').toBeHidden();
    await expect(page.locator('#hppYtdNeeds')).toContainText('Needs the Taxable Pay from your 13 March 2026 payslip');

    await go(page, pc, '2026-12-18', {});
    await expect(page.locator('#hppYtdField')).toBeVisible();
    // Another tab copies Tax Paid in while this box is open.
    await page.evaluate((k) => localStorage.setItem(k, '3100.00'), `${pc}ytd_tax_2025_26`);
    const before = await stored(page, pc);
    await page.locator('#hppYtdPayIn').fill('41250.00');
    await page.locator('#hppYtdPayIn').press('Tab');
    await expect(page.locator('#hppYtdField'), 'the card shows the pair as it now is').toBeHidden();
    expect(await stored(page, pc), 'nothing written into a pair with something in it').toEqual(before);
    expect(errors, `fatal errors: ${errors.join(', ')}`).toHaveLength(0);
});

// THE PREMIUM ALREADY INSIDE THAT PAY (owner, 23 Dec 2026): 2025/26's Taxable Pay holds the premium paid on 16 Jan 2026,
// which was 2024/25's. Typed, it comes out before 7.69% is taken; the app cannot know it, so the card asks.
test('the premium paid on 16 Jan 2026 is asked for once the figure holds it, comes out first, and survives a reload', async ({ page }) => {
    const errors = collectFatalErrors(page);
    const pc = await open(page, '2026-12-18');
    const field = page.locator('#hppBeforeField'), box = page.locator('#hppBeforeIn');
    await expect(field, 'nothing to take it out of yet').toBeHidden();
    await page.locator('#hppYtdPayIn').fill('41250.00');
    await page.locator('#hppYtdPayIn').press('Enter');
    await expect(field).toBeVisible();
    await expect(page.locator('#hppBeforeLabel')).toHaveText('Holiday Pay Premium on your 16 January 2026 payslip');
    await expect(page.locator('#hppBasis')).toContainText('This is too high if your 16 January 2026 payslip had a Holiday Pay Premium: by about £8 for every £100 of it.');
    const pounds = async () => Number(((await page.locator('#hppAmount').textContent()) || '').replace(/[£,]/g, ''));
    const high = await pounds();
    await box.fill('1500');
    await box.press('Enter');
    await expect(page.locator('#hppBasis')).toContainText('The £1,500.00 premium on your 16 January 2026 payslip is taken out first.');
    await expect(page.locator('#hppBasis')).not.toContainText('too high');
    expect(high - await pounds(), '7.69% of £1,500 is no longer counted again').toBeCloseTo(115.38, 1);
    expect((await stored(page, pc)).hpp_actual_2024_25, 'under the year it was paid for').toBe('1500.00');
    await page.reload();
    await payPageReady(page);
    if (!await page.locator('#hppCardBody').evaluate(el => el.classList.contains('open'))) await page.locator('#hppCardToggle .collapse-chevron').click();
    await expect(box, 'and it is still there').toHaveValue('1500.00');
    await box.fill('');
    await box.press('Tab');
    await expect.poll(pounds, 'cleared, the estimate goes back').toBe(high);
    expect((await stored(page, pc)).hpp_actual_2024_25).toBeUndefined();
    expect(errors, `fatal errors: ${errors.join(', ')}`).toHaveLength(0);
});

// LEAVING THE BOX (review of Release 5). The box gives way to a shorter line, so everything under it moves up: a tap
// that left the box must land where the finger was, and Tab must reach the next control — never the line.
test.describe('call 8: leaving the box', () => {
    test.use({ viewport: { width: 375, height: 812 }, hasTouch: true });
    for (const how of /** @type {const} */ (['tap', 'click'])) {
        test(`a ${how} on the next control after typing lands on it — "2026/27’s premium" opens — and the figure is kept`, async ({ page }) => {
            const errors = collectFatalErrors(page);
            const pc = await open(page, '2026-12-18');
            await page.locator('#hppYtdPayIn').fill('41250.00');
            const toggle = page.locator('#hppNextToggle');
            await toggle.scrollIntoViewIfNeeded();
            if (how === 'tap') await toggle.tap(); else await toggle.click();
            await expect(toggle, 'the tap opened what was under it').toHaveAttribute('aria-expanded', 'true');
            await expect(page.locator('#hppYtdField')).toBeHidden();
            await expect(page.locator('#hppYtdNeeds'), 'focus is not taken from where the member went').not.toBeFocused();
            expect((await stored(page, pc)).ytd_pay_2025_26).toBe('41250.00');
            expect(errors, `fatal errors: ${errors.join(', ')}`).toHaveLength(0);
        });
    }

    // The box for the premium already inside that pay: its hint shortens once it is typed, which moved the page 17px under
    // the finger and lost the tap (24-hour check, 23 Dec 2026).
    test('a tap low on "2026/27’s premium" after typing the January premium lands on it', async ({ page }) => {
        const pc = await open(page, '2026-12-18', { ytd_pay_2025_26: '43250.00', ytd_tax_2025_26: '5900.00', ytd_src_2025_26: String(MAR13) });
        await page.locator('#hppBeforeIn').fill('1500');
        const toggle = page.locator('#hppNextToggle');
        await toggle.scrollIntoViewIfNeeded();
        const at = /** @type {{ width: number, height: number }} */ (await toggle.boundingBox());
        await toggle.tap({ position: { x: at.width / 2, y: at.height - 6 } });
        await expect(toggle).toHaveAttribute('aria-expanded', 'true');
        await expect(page.locator('#hppBasis')).toContainText('is taken out first');
        expect((await stored(page, pc)).hpp_actual_2024_25).toBe('1500.00');
    });

    test('Tab out of the box reaches the next control in order, and stays there once the box has gone', async ({ page }) => {
        const errors = collectFatalErrors(page);
        const pc = await open(page, '2026-12-18');
        await page.locator('#hppYtdPayIn').fill('41250.00');
        await page.locator('#hppYtdPayIn').press('Tab');
        await expect(page.locator('#hppYtdField')).toBeHidden();
        await expect(page.locator('#hppBackPayLink'), 'the next control after the box and its hint').toBeFocused();
        expect((await stored(page, pc)).ytd_pay_2025_26).toBe('41250.00');
        expect(errors, `fatal errors: ${errors.join(', ')}`).toHaveLength(0);
    });

    test('Tab onto the hint’s own link, which the repaint replaces, lands on its replacement there', async ({ page }) => {
        const errors = collectFatalErrors(page);
        await open(page, '2026-03-13');
        await page.locator('#hppYtdPayIn').fill('41250.00');
        await page.locator('#hppYtdPayIn').press('Tab');
        await expect(page.locator('#hppYtdField')).toBeHidden();
        await expect(page.locator('#hppYtdNeeds [data-hpp-ytd="src"]')).toBeFocused();
        expect(errors, `fatal errors: ${errors.join(', ')}`).toHaveLength(0);
    });

    test('a typed 0 is told it must be more than £0; the box and its links are full-size targets', async ({ page }) => {
        const errors = collectFatalErrors(page);
        await open(page, '2026-03-13');
        const box = page.locator('#hppYtdPayIn');
        expect((await box.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
        expect((await page.locator('#hppYtdNeeds .bp-ytd-link').boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
        await box.fill('0');
        await box.press('Tab');
        await expect(page.locator('#hppYtdPayWarn')).toHaveText('⚠ Type your 2025/26 Taxable Pay — it is more than £0.');
        expect(errors, `fatal errors: ${errors.join(', ')}`).toHaveLength(0);
    });
});

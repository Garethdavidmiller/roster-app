// @ts-check
/**
 * paycalc-premium.spec.js — the Holiday Pay Premium card after Release 1 of the Pay Calculator evolution plan, in a
 * real browser: the year it LEADS with, the sources and the fill in place, and the estimate kept beside the
 * payslip's own figure. The rules are unit-tested beside their modules (paycalc-hpp.test.mjs); what only a page
 * shows is the WIRING — that the card's controls write the year of their block, that a fill from one year's payslip
 * fills another year's, and that what a member reads on 19 December is the premium their January payslip carries.
 *
 * The members are invented (test-fixtures/invented-members.mjs), served into the real roster file. Each case pins
 * the clock and empties `__E2E.docs`, so the calendar's suggestions are the base roster's alone.
 */
import { test, expect } from './fixtures.js';
import { collectFatalErrors, waitForReadsToLand } from './helpers.js';
import { payPageReady, openInvented, variedPayslips } from './paycalc-helpers.js';
import { SITUATIONS } from '../test-fixtures/premium-situations.mjs';

const CEA = { name: 'P. Premiumexample', currentWeek: 1, rosterType: 'main', role: 'CEA' };
const JOINER = { name: 'J. Premiumjoiner', currentWeek: 1, rosterType: 'main', role: 'CEA', startDate: new Date(2026, 8, 7) };

const payslips = variedPayslips;

/**
 * Sign in an invented member at a fixed clock, seed their storage ONCE (later loads see what the page wrote), and
 * open `payday`'s payslip with the premium card open.
 * @param {import('@playwright/test').Page} page @param {{ name: string } & Record<string, unknown>} fields @param {string} clock
 * @param {Record<string, string>} seed @param {string} payday
 */
async function open(page, fields, clock, seed, payday) {
    const pc = await openInvented(page, { name: fields.name, fields, clock, payday, seed });
    await openCard(page);
    return pc;
}

/** Open the premium card if it is shut. @param {import('@playwright/test').Page} page */
async function openCard(page) {
    if (!await page.locator('#hppCardBody').evaluate(el => el.classList.contains('open'))) {
        await page.locator('#hppCardToggle .collapse-chevron').click();
    }
    await expect(page.locator('#hppCardBody')).toHaveCSS('visibility', 'visible');
}

/** The member's pay keys whose names match `re`, with their values. @param {import('@playwright/test').Page} page @param {string} pc @param {string} re */
const keys = (page, pc, re) => page.evaluate(([prefix, src]) => Object.fromEntries(Object.keys(localStorage)
    .filter(k => k.startsWith(prefix) && new RegExp(src).test(k.slice(prefix.length))).sort()
    .map(k => [k.slice(prefix.length), localStorage.getItem(k)])), [pc, re]);
const Y2526 = '^(p(3[7-9]|4[0-9])|hpp_(est|mode|actual)_2025_26)$';
const Y2627 = '^(p(5[0-9]|6[0-2])|hpp_(est|mode|actual)_2026_27)$';

test('premium (C1): on 19 Dec the card leads with 2025/26 — named, on the 15 Jan payslip — and opening it fills nothing', async ({ page }) => {
    const errors = collectFatalErrors(page);
    const pc = await open(page, CEA, '2026-12-19T09:00:00Z', payslips(50, 58), '2026-12-18');
    await expect(page.locator('#hppYearChip'), 'the chip names the LEAD year').toHaveText('25/26');
    await expect(page.locator('#hppWhen')).toHaveText('Your next premium: 2025/26’s, for your work from April 2025 to March 2026, '
        + 'on your 15 January 2027 payslip.');
    await expect(page.locator('#hppAmount')).toHaveText('Not estimated yet');
    // An ended year with nothing entered asks for its one figure (premium audit, 23 Dec 2026); its payslips are one tap away.
    await expect(page.locator('#hppModeYtd')).toBeChecked();
    await expect(page.locator('#hppBasis')).toHaveText('No Taxable Pay for 2025/26 yet — type it below.');
    await expect(page.locator('#hppYtdPayIn')).toBeVisible();
    await page.locator('#hppModeHours').check();
    await expect(page.locator('#hppBasis')).toHaveText(/^None of your 13 payslips for 2025\/26 has hours entered yet\.$/);
    await expect(page.locator('#hppModeName')).toHaveText('Where should the 2025/26 estimate come from?');
    await expect(page.locator('#hppFillBtn'), 'the route is offered in place (C2)').toContainText('Fill 13 payslips from your calendar');
    await expect(page.locator('#hppNextToggle')).toHaveText(/^2026\/27’s premium \(January 2028\)/);
    await expect(page.locator('#hppNextBody'), 'the year after waits behind its toggle').toBeHidden();
    // Invariant 11: viewing writes no payslip — not even the lead year's the card offers to fill. Read once every
    // calendar read started so far has answered: a fill writes each payslip on its fetch's answer, so one the load
    // started has written by then (a 2 s sleep guessed at it until the test audit of 21 Dec 2026).
    await waitForReadsToLand(page, 'a calendar read the load started never answered');
    expect(await keys(page, pc, '^p(3[7-9]|4[0-9])$'), 'no 2025/26 payslip was written by opening the page').toEqual({});
    await expect(page.locator('#hppFillReceipt'), 'and no fill has run').toBeHidden();
    // The card's words name years — never "this year's", "last year" or "No extra entries" (C3, C10).
    const words = await page.locator('#hppCard').innerText();
    for (const retired of [/this year[’']s/i, /last year \(/i, /No extra entries/i, /\bYTD\b/]) expect(words).not.toMatch(retired);
    expect(errors, `fatal errors: ${errors.join(', ')}`).toHaveLength(0);
});

// THE PREMIUM FROM THE HOURS, AGAINST A FIGURE WORKED BY HAND (test audit, 21 Dec 2026). Its rule is unit-tested
// (paycalc-hpp.test.mjs → _varPayForPeriod); nothing in a browser said what the card's £ should BE. Every 2025/26 payslip
// holds 8h of Saturday, 8h of Sunday and 10h of overtime and nothing else, at that year's settled CEA rate, £20.74 (on
// record from a payslip). The premium is 4/52 of the year's premium pay, and thirteen payslips × 4/52 is one, so it is
// one payslip's premium pay:
//   Saturday's premium part 8 × £20.74 × 0.25 = £41.48 · Sunday 8 × £20.74 × 1.5 = £248.88 · overtime 10 × £20.74 × 1.25 = £259.25
//   = £549.61
// Basic hours and the London Allowance never accrue it (invariant 6), so a premium counted on either moves the £.
test('premium: worked out from the hours, the card shows the figure worked by hand — £549.61', async ({ page }) => {
    const errors = collectFatalErrors(page);
    const slip = JSON.stringify({ satH: 8, satM: 0, sunH: 8, sunM: 0, bhH: 0, bhM: 0, bhOtH: 0, bhOtM: 0, otH: 10, otM: 0,
        rdwH: 0, rdwM: 0, boxH: 0, boxM: 0, peer: 0, slSkip: false, otherAdj: 0, noSpecialHours: false, actualNet: null });
    const seed = Object.fromEntries(Array.from({ length: 13 }, (_, i) => [`p${37 + i}`, slip]));
    await open(page, CEA, '2026-12-19T09:00:00Z', seed, '2026-12-18');
    await expect(page.locator('#hppLabel')).toHaveText('2025/26 premium');
    await expect(page.locator('#hppModeHours')).toBeChecked();
    await expect(page.locator('#hppBasis')).toContainText('13 of 13');
    await expect(page.locator('#hppAmount')).toHaveText('£549.61');
    expect(errors, `fatal errors: ${errors.join(', ')}`).toHaveLength(0);
});

test('premium (C2): the fill from a 2026/27 payslip fills 2025/26 — what the same act stores on a 2025/26 payslip — and leaves 2026/27 alone', async ({ page }) => {
    test.setTimeout(60_000);
    const errors = collectFatalErrors(page);
    const seed = { ...payslips(37, 42), ...payslips(50, 58), hpp_est_2025_26: '50.00' };   // 6 of 13, and a stale figure
    /** Fill 2025/26 from the premium card on the payslip on screen. @param {string} pc */
    const fill = async (pc) => {
        const before2627 = await keys(page, pc, Y2627);
        await expect(page.locator('#hppFillBtn')).toContainText('Fill the 7 missing from your calendar');
        await page.locator('#hppFillBtn').click();
        await expect(page.locator('#hppFillReceipt'), 'the receipt shows on this card').toBeVisible({ timeout: 15_000 });
        await expect(page.locator('#hppFillReceipt')).toContainText('Filled 7 payslips from your calendar');
        await expect(page.locator('#hppHoursWrap'), 'nothing missing, nothing more to fill').toBeHidden();
        await expect(page.locator('#hppBasis')).toContainText('13 of 13 entered');
        return { y2526: await keys(page, pc, Y2526), y2627: await keys(page, pc, Y2627), before2627,
            shown: await page.locator('#hppAmount').textContent() };
    };
    const pc = await open(page, CEA, '2026-12-19T09:00:00Z', seed, '2026-12-18');
    const from2627 = await fill(pc);
    expect(from2627.y2627, '2026/27’s payslips and premium keys are unchanged by filling 2025/26').toEqual(from2627.before2627);
    expect(from2627.y2526.hpp_est_2025_26, 'the stale figure is replaced by the year’s own').not.toBe('50.00');

    // The same act on a 2025/26 payslip, from the same storage.
    await page.evaluate(([prefix, s]) => {
        for (const k of Object.keys(localStorage)) if (k.startsWith(prefix) && /^(p\d+|hpp_|snap)/.test(k.slice(prefix.length))) localStorage.removeItem(k);
        for (const [k, v] of Object.entries(s)) localStorage.setItem(`${prefix}${k}`, v);
    }, /** @type {[string, Record<string, string>]} */ ([pc, seed]));
    await page.goto('/paycalc.html?payday=2026-03-13');
    await payPageReady(page);
    await openCard(page);
    const from2526 = await fill(pc);
    expect(from2627.y2526, '2025/26’s keys equal the same act on a 2025/26 payslip').toEqual(from2526.y2526);
    expect(from2627.shown).toBe(from2526.shown);

    // The receipt is a status region: a recalculation must not write it again (it would be read out again) …
    await page.locator('#hppFillReceipt').evaluate(el => {
        const w = /** @type {any} */ (window);
        w.__receiptWrites = 0;
        new MutationObserver(() => { w.__receiptWrites++; }).observe(el, { childList: true, characterData: true, subtree: true });
    });
    await page.locator('#otH').fill('3');                    // re-prices the page, and the card with it
    await expect(page.locator('#hppFillReceipt')).toBeVisible();
    expect(await page.evaluate(() => /** @type {any} */ (window).__receiptWrites), 'the receipt was rewritten by a recalculation').toBe(0);
    // … and it goes once the source changes, and does not come back with it.
    await page.locator('#hppModeYtd').check();
    await expect(page.locator('#hppFillReceipt')).toBeHidden();
    await page.locator('#hppModeHours').check();
    await expect(page.locator('#hppFillReceipt'), 'a receipt for another source is not shown again').toBeHidden();
    expect(errors, `fatal errors: ${errors.join(', ')}`).toHaveLength(0);
});

test('premium: the confirm made from a 2025/26 payslip in January 2027 is 2025/26\'s — never the year before it', async ({ page }) => {
    const errors = collectFatalErrors(page);
    const pc = await open(page, CEA, '2027-01-20T09:00:00Z', payslips(37, 49), '2026-03-13');
    await expect(page.locator('#hppYearChip')).toHaveText('25/26');
    const box = page.locator('#priorHppActualInput');
    await expect(box).toBeEnabled();
    await box.fill('401.10');
    await box.press('Tab');
    await expect(page.locator('#hppLedger')).toBeVisible();
    expect(await keys(page, pc, '^hpp_actual_'), 'confirmed into 2025/26, the lead year').toEqual({ hpp_actual_2025_26: '401.10' });
    expect(errors, `fatal errors: ${errors.join(', ')}`).toHaveLength(0);
});

// The review of v31.37: a mark dropped into the middle of an amount read as £38,820, and was confirmed as the premium.
test('premium: a stray apostrophe in the amount is said once the box is left, and the figure on record stands', async ({ page }) => {
    const pc = await open(page, CEA, '2027-01-20T09:00:00Z', payslips(37, 49), '2026-03-13');
    const box = page.locator('#priorHppActualInput');
    await box.fill('388.20');
    await box.press('Tab');
    await expect(page.locator('#hppLedgerPayslip')).toHaveText('£388.20');
    for (const bad of ['388’20', "388'20", '388”20']) {
        await box.fill(bad);
        await box.press('Tab');
        await expect(box, bad).toHaveAttribute('aria-invalid', 'true');
        await expect(page.locator('#hppLedgerPayslip'), bad).toHaveText('£388.20');
        expect(await keys(page, pc, '^hpp_actual_'), bad).toEqual({ hpp_actual_2025_26: '388.20' });
    }
    await box.fill("1'388.20");   // the thousands, as some keyboards and countries write them
    await box.press('Tab');
    await expect(page.locator('#hppLedgerPayslip')).toHaveText('£1,388.20');
    await expect(box).not.toHaveAttribute('aria-invalid', 'true');
});

// AN INCOMPLETE FIGURE BESIDE A COMPLETE ONE (review of Release 1). A 2025/26 payslip that cannot be read makes the
// year's figure partial; the complete one on record is what the January payslip adds. The partial is SAID — in a
// sunken tile, never the green headline — with the complete figure named as the one January adds, or used.
for (const { when, clock, says } of [
    { when: 'before that payday', clock: '2027-01-12T09:00:00Z',
      says: 'Your 15 January 2027 payslip adds £1,234.56, the last complete estimate, when you tick it in its green note.' },
    { when: 'after that payday', clock: '2027-01-20T09:00:00Z',
      says: 'Your 15 January 2027 payslip used £1,234.56, the last complete estimate, if you ticked it.' },
]) {
    test(`premium: a partial figure beside a complete one on record is said, not headlined — ${when}`, async ({ page }) => {
        const errors = collectFatalErrors(page);
        await open(page, CEA, clock, { ...payslips(37, 49), p45: '{not json', hpp_est_2025_26: '1234.56', hpp_inc_2025_26: '1' }, '2027-01-15');
        await expect(page.locator('#hppTile')).toHaveClass(/hpp-result--none/);
        await expect(page.locator('#hppLabel')).toHaveText('2025/26 premium · from the payslips that could be read');
        await expect(page.locator('#hppBasis')).toContainText('Couldn’t read 1 saved payslip (21 Nov), so this may be too low');
        await expect(page.locator('#hppBasis')).toContainText(says);
        await expect(page.locator('#hppBannerText'), 'the January payslip adds the complete figure').toContainText('£1,234.56');
        expect(errors, `fatal errors: ${errors.join(', ')}`).toHaveLength(0);
    });
}

test('premium (§3.3): confirmed on 20 Jan from the 12 Feb payslip — written to 2025/26, the estimate kept beside it, the box still open', async ({ page }) => {
    const errors = collectFatalErrors(page);
    const pc = await open(page, CEA, '2027-01-20T09:00:00Z', { ...payslips(37, 49), ...payslips(50, 60) }, '2027-02-12');
    await expect(page.locator('#hppYearChip'), 'the January year still leads after payday').toHaveText('25/26');
    await expect(page.locator('#hppWhen')).toHaveText('2025/26’s premium, for your work from April 2025 to March 2026, was paid on '
        + 'your 15 January 2027 payslip. Got that payslip? Type its premium below, under “When your payslip arrives”.');
    const estimate = /** @type {string} */ (await page.locator('#hppAmount').textContent());
    expect(estimate).toMatch(/^£\d/);
    const box = page.locator('#priorHppActualInput');
    await expect(box).toBeEnabled();
    await expect(page.locator('#priorHppActualLabel')).toHaveText('Holiday Pay Premium on your 15 January 2027 payslip');
    await box.fill('388.20');
    await box.press('Tab');
    await expect(page.locator('#hppLedger')).toBeVisible();
    expect(await keys(page, pc, '^hpp_actual_'), 'confirmed into the LEAD year, nothing for 2026/27').toEqual({ hpp_actual_2025_26: '388.20' });
    await expect(page.locator('#hppLedgerEstLbl')).toHaveText('Estimate from your payslips');
    await expect(page.locator('#hppLedgerEst'), 'the estimate is kept, never replaced (C6)').toHaveText(estimate);
    await expect(page.locator('#hppLedgerPayslip')).toHaveText('£388.20');
    await expect(page.locator('#hppLedgerDiff')).toHaveText(/^£[\d,]+\.\d\d (less|more)$/);
    await expect(page.locator('#hppLedgerHint')).toContainText('Payroll works it out from all your pay');
    await expect(page.locator('#hppLabel')).toHaveText('2025/26 premium · confirmed');
    await expect(box, 'a wrong figure is never locked in').toBeEnabled();
    await expect(box).toHaveValue('388.20');
    expect(errors, `fatal errors: ${errors.join(', ')}`).toHaveLength(0);
});

test('premium: a September 2026 joiner leads with 2026/27 — never a year they had no payslip in', async ({ page }) => {
    const errors = collectFatalErrors(page);
    await open(page, JOINER, '2026-12-19T09:00:00Z', payslips(56, 58), '2026-12-18');
    await expect(page.locator('#hppYearChip')).toHaveText('26/27');
    await expect(page.locator('#hppWhen')).toHaveText('Your next premium: 2026/27’s, for your work from April 2026 to March 2027, '
        + 'on your 14 January 2028 payslip.');
    await expect(page.locator('#hppNextToggle')).toHaveText(/^2027\/28’s premium \(January 2029\)/);
    await expect(page.locator('#hppAmount')).toHaveText(/^£\d/);
    expect(errors, `fatal errors: ${errors.join(', ')}`).toHaveLength(0);
});

test('premium: the year after has its own radios and typed box, and writes only its own year', async ({ page }) => {
    const errors = collectFatalErrors(page);
    const pc = await open(page, CEA, '2026-12-19T09:00:00Z', { ...payslips(37, 49), ...payslips(50, 58) }, '2026-12-18');
    const lead = await keys(page, pc, '^hpp_(est|mode)_2025_26$');
    await page.locator('#hppNextToggle').click();
    await expect(page.locator('#hppNextToggle')).toHaveAttribute('aria-expanded', 'true');
    await expect(page.locator('#hppNextBody')).toBeVisible();
    await page.locator('#hppNextModeExact').check();
    await page.locator('#hppNextExactAmt').fill('321');
    await expect(page.locator('#hppNextAmount')).toHaveText('£321.00');
    await expect(page.locator('#hppNextExactLabel')).toHaveText('Holiday Pay Premium figure for 2026/27');
    expect(await keys(page, pc, '^hpp_(est|mode)_2026_27$')).toEqual({
        hpp_est_2026_27: '321.00', hpp_mode_2026_27: JSON.stringify({ mode: 'exact', exact: '321' }) });
    expect(await keys(page, pc, '^hpp_(est|mode)_2025_26$'), '2025/26’s choice and figure are untouched').toEqual(lead);
    await expect(page.locator('#hppModeHours'), 'the lead block still shows 2025/26’s own choice').toBeChecked();
    expect(errors, `fatal errors: ${errors.join(', ')}`).toHaveLength(0);
});

test('premium (C3): "No extra entries are needed" is gone from the Pay Calculator Guide', async ({ page }) => {
    await page.goto('/paycalc-guide.html');
    const words = await page.locator('main').innerText();
    expect(words).not.toMatch(/No extra entries/i);
    expect(words).not.toMatch(/this year[’']s figure/i);
});

// EVERY SITUATION THE CARD CAN BE IN, ON THE REAL PAGE (owner, 23 Dec 2026): test-fixtures/premium-situations.mjs lists them
// and works the figures by hand; paycalc-hpp-view.test.mjs proves the deciding, and this that the page asks it with the
// right year and payslip and shows what it answers. One page for several, their storage laid from a page that is not the
// Pay Calculator (which saves as it closes); a failure names its situation.
/** What the card shows of one ask: the box or button that must be there, and the ones that must not. */
const ASK_SHOWS = /** @type {const} */ ({ 'fill': '#hppFillBtn', 'taxable-here': '#hppYtdPayIn', 'taxable-held': '#hppYtdNeeds',
    'taxable-there': '#hppYtdNeeds', 'taxable-later': '#hppYtdNeeds', 'figure': '#hppExactAmt', 'nothing': null });
const PER_PAGE = 6;
const groups = [SITUATIONS.filter(s => !s.fields), SITUATIONS.filter(s => s.fields)]
    .flatMap(list => Array.from({ length: Math.ceil(list.length / PER_PAGE) }, (_, i) => list.slice(i * PER_PAGE, (i + 1) * PER_PAGE)));
for (const [i, group] of groups.entries()) {
    test(`premium: every situation, on the page — ${i + 1} of ${groups.length} (${group[0].name}, and ${group.length - 1} more)`, async ({ page }) => {
        test.setTimeout(20_000 + group.length * 15_000);
        const errors = collectFatalErrors(page);
        const pc = await openInvented(page, { name: CEA.name, fields: { ...CEA, ...group[0].fields }, clock: group[0].clock, payday: group[0].payday });
        const settings = await keys(page, pc, '^(setup.*|code)$');
        for (const s of group) await test.step(s.name, async () => {
            await page.goto('/manifest.json');
            await page.clock.setFixedTime(new Date(s.clock));
            await page.evaluate(([prefix, seed]) => {
                for (const k of Object.keys(localStorage)) if (k.startsWith(/** @type {string} */ (prefix))) localStorage.removeItem(k);
                for (const [k, v] of Object.entries(seed)) localStorage.setItem(`${prefix}${k}`, v);
            }, /** @type {[string, Record<string, string>]} */ ([pc, { ...settings, ...s.seed }]));
            await page.goto(`/paycalc.html?payday=${s.payday}`);
            await payPageReady(page);
            await openCard(page);
            const year = s.year ?? '2025/26', say = (/** @type {string} */ what) => `${s.name}: ${what}`;
            await expect(page.locator('#hppAmount'), say('the figure')).toHaveText(s.figure);
            await expect(page.locator('#hppLabel'), say('its title')).toHaveText(s.title ?? `${year} premium`);
            await expect(page.locator('#hppBasis'), say('what it is made from')).toHaveText(s.says);
            if (s.notSays) await expect(page.locator('#hppBasis'), say('what it must not say')).not.toHaveText(s.notSays);
            expect(await page.locator('#hppTile').evaluate(el => !el.classList.contains('hpp-result--none')), say('green or not')).toBe(s.green);
            const shows = ASK_SHOWS[s.ask];
            for (const id of new Set(Object.values(ASK_SHOWS))) {
                // The words under the rough source stay beside the box typed into, so they are its label's company, not another ask.
                if (!id || (id === '#hppYtdNeeds' && s.ask === 'taxable-here')) continue;
                if (id === shows) await expect(page.locator(id), say(`it asks: ${s.ask}`)).toBeVisible();
                else await expect(page.locator(id), say(`it asks nothing else: ${id}`)).toBeHidden();
            }
            const before = page.locator('#hppBeforeIn');
            if (s.before) {
                await expect(before, say('the premium already inside the pay')).toBeVisible();
                await expect(before, say('what is typed for it')).toHaveValue(s.before === 'held' ? /\d/ : '');
            }
            else await expect(before, say('no question about a premium inside the pay')).toBeHidden();
            const confirm = page.locator('#priorHppActualInput'), want = s.confirm ?? 'shut';
            if (want === 'shut') await expect(confirm, say('the payslip is not in hand yet')).toBeHidden();
            else await expect(confirm, say('the payslip’s own figure')).toBeVisible();
            if (typeof want === 'object') {
                for (const [id, text] of [['#hppLedgerEst', want.estimate], ['#hppLedgerPayslip', want.payslip], ['#hppLedgerDiff', want.diff]]) {
                    await expect(page.locator(id), say(id)).toHaveText(text);
                }
            }
        });
        expect(errors, `fatal errors: ${errors.join(', ')}`).toHaveLength(0);
    });
}

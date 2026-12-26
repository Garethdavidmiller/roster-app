// @ts-check
/**
 * paycalc-money-boxes.spec.js — every money box reads its whole text or nothing, through the real page (polish pass 1,
 * 19 Dec 2026). parseFloat stopped at the first character it could not use, so "21000abc" in the Year to Date pair
 * priced the payslip cumulatively as £21,000 and "1e6" in the premium card's Taxable Pay box WROTE £1,000,000 to the
 * year's pair, while each box went on showing the text. Each case types the junk a lenient reader would have priced,
 * asserts the figure it would have moved did NOT move, and that the box says why under it — the reader's rule is
 * number-utils.test.mjs's, the list paycalc-money-boxes.test.mjs's.
 *
 * The member is invented (test-fixtures/invented-members.mjs); `__E2E.docs` is empty, so the calendar's suggestions
 * are the base roster's alone. Figures invented.
 */
import { test, expect, withInventedMember } from './fixtures.js';
import { collectFatalErrors, seedSession } from './helpers.js';
import { openInvented, poundsOf, PT_QUIET, payPageReady } from './paycalc-helpers.js';
import { memberSlug } from '../paycalc-migrations.js';

/** A saved payslip with some premium hours. @param {number} n */
const hours = n => JSON.stringify({ satH: n % 3 === 0 ? 7 : 0, satM: 0, sunH: 0, sunM: 0, bhH: 0, bhM: 0, bhOtH: 0, bhOtM: 0,
    otH: 2, otM: 0, rdwH: n % 2 ? 8 : 0, rdwM: 0, boxH: 0, boxM: 0, peer: 0, slSkip: false, otherAdj: 0, noSpecialHours: false, actualNet: null });
/** @param {number} from @param {number} to */
const payslips = (from, to) => Object.fromEntries(Array.from({ length: to - from + 1 }, (_, i) => [`p${from + i}`, hours(from + i)]));
const SIZE = { width: 1366, height: 768 };
const WARN = 'Type an amount in pounds and pence, for example 1,234.56';

/** Type `text` into a box and leave it, as a member does. @param {import('@playwright/test').Page} page @param {string} id @param {string} text */
async function type(page, id, text) {
    await page.locator(`#${id}`).fill(text);
    await page.locator(`#${id}`).press('Tab');
}
/** The take-home on screen. @param {import('@playwright/test').Page} page */
const net = async page => poundsOf(await page.locator('#netDisplay').textContent());
/** Open a card if it is shut. @param {import('@playwright/test').Page} page @param {string} toggle @param {string} body */
async function openCard(page, toggle, body) {
    if (!await page.locator(`#${body}`).evaluate(el => el.classList.contains('open'))) await page.locator(`#${toggle} .collapse-chevron`).click();
    await expect(page.locator(`#${body}`)).toHaveCSS('visibility', 'visible');
}
/** The box says why under it, and is marked invalid. @param {import('@playwright/test').Page} page @param {string} id */
async function saysWhy(page, id) {
    await expect(page.locator(`#${id}Unreadable`), `${id} says why`).toBeVisible();
    await expect(page.locator(`#${id}Unreadable`)).toHaveText(`⚠ ${WARN}`);
    await expect(page.locator(`#${id}`)).toHaveAttribute('aria-invalid', 'true');
}

test('money boxes: the Year to Date pair — "21000abc" and "2.1e4" are not £21,000; 21,000 is', async ({ page }) => {
    const errors = collectFatalErrors(page);
    // Figures copied from 23 Oct, used on 20 Nov: with a whole Taxable Pay the pair fits 1257L and is used.
    const pc = await openInvented(page, { name: 'M. Moneyexample', clock: '2026-12-19T09:00:00Z', payday: '2026-11-20', size: SIZE,
        seed: { ...payslips(50, 59), ytd_src_2026_27: '57', ytd_tax_2026_27: '2651.80', ytd_pay_2026_27: '' } });
    await openCard(page, 'payslipCardToggle', 'payslipCardBody');
    await expect(page.locator('#ytdStatusChip'), 'premise: half a pair is not used').not.toHaveText('✓ in use');
    for (const junk of ['21000abc', '2.1e4', '210.00,00']) {   // the last: points that do not group, once dropped as if they did
        await type(page, 'ytdPay', junk);
        await saysWhy(page, 'ytdPay');
        await expect(page.locator('#ytdStatusChip'), `${junk} is not read as £21,000`).not.toHaveText('✓ in use');
    }
    await type(page, 'ytdPay', '21,000');
    await expect(page.locator('#ytdPayUnreadable')).toBeHidden();
    await expect(page.locator('#ytdPay')).not.toHaveAttribute('aria-invalid', /.*/);
    await expect(page.locator('#ytdStatusChip'), 'the same figure, typed whole, is used').toHaveText('✓ in use');
    await type(page, 'ytdTax', '2651.80xyz');
    await saysWhy(page, 'ytdTax');
    await expect(page.locator('#ytdStatusChip')).not.toHaveText('✓ in use');
    expect(await page.evaluate(k => localStorage.getItem(k), `${pc}ytd_pay_2026_27`), 'what was typed is kept, as typed').toBe('21,000');
    expect(errors).toHaveLength(0);
});

test('money boxes: the premium card’s Taxable Pay box writes nothing for "1e6"', async ({ page }) => {
    const errors = collectFatalErrors(page);
    const pc = await openInvented(page, { name: 'M. Moneyexample', clock: '2026-12-19T09:00:00Z', payday: '2026-12-18', size: SIZE,
        seed: payslips(50, 59) });
    await openCard(page, 'hppCardToggle', 'hppCardBody');
    await page.locator('#hppModeYtd').check();
    // The member's WHOLE storage, before and after — the box writes nowhere at all, not only not the pair (this held
    // "abc" too in paycalc-ytd-in-place.spec.js until 21 Dec 2026: a figure no reader takes, where "1e6" is one a
    // lenient reader did).
    const mine = () => page.evaluate(prefix => Object.fromEntries(Object.keys(localStorage).filter(k => k.startsWith(prefix))
        .sort().map(k => [k, localStorage.getItem(k)])), pc);
    const before = await mine();
    await type(page, 'hppYtdPayIn', '1e6');
    await expect(page.locator('#hppYtdPayWarn')).toHaveText('⚠ Type the Taxable Pay in pounds, for example 28,512.40.');
    await expect(page.locator('#hppYtdPayIn')).toHaveAttribute('aria-invalid', 'true');
    expect(await mine(), 'nothing written, anywhere').toEqual(before);
    await expect(page.locator('#hppAmount')).not.toContainText('£73,906');
    await type(page, 'hppYtdPayIn', '24,500');
    expect(await page.evaluate(k => localStorage.getItem(k), `${pc}ytd_pay_2025_26`), 'a whole figure is').toBe('24,500');
    expect(errors).toHaveLength(0);
});

test('money boxes: the take-home’s own boxes — the adjustment, the pension and the premium you type', async ({ page }) => {
    const errors = collectFatalErrors(page);
    await openInvented(page, { name: 'M. Moneyexample', clock: '2026-12-19T09:00:00Z', payday: '2026-12-18', size: SIZE, seed: payslips(50, 59) });
    const blank = await net(page);
    // The adjustment would have added £50.
    await page.locator('#hoursShowMore').click();
    await type(page, 'otherAdj', '50abc');
    await saysWhy(page, 'otherAdj');
    await expect.poll(() => net(page), 'the take-home did not move').toBe(blank);
    await type(page, 'otherAdj', '');
    // The pension would have been £100 — a lower deduction, a higher take-home.
    await openCard(page, 'settingsToggle', 'settingsBody');
    const pension = await page.locator('#pensionAmt').inputValue();
    await type(page, 'pensionAmt', '100abc');
    await saysWhy(page, 'pensionAmt');
    await expect.poll(() => net(page), 'priced on the payslip’s default pension, not £100').toBe(blank);
    // Copied as the summary prints it, with its minus: it was £0, a take-home with no pension off it and no word why.
    await type(page, 'pensionAmt', '−£100.00');
    await expect(page.locator('#pensionAmtUnreadable')).toHaveText('⚠ Type the amount without a minus sign');
    await expect.poll(() => net(page)).toBe(blank);
    await type(page, 'pensionAmt', pension);
    // Your own premium figure, both years' boxes.
    await openCard(page, 'hppCardToggle', 'hppCardBody');
    await page.locator('#hppModeExact').check();
    await type(page, 'hppExactAmt', '580abc');
    await saysWhy(page, 'hppExactAmt');
    await expect(page.locator('#hppAmount'), 'no figure at all — never £580.00').toHaveText('Not estimated yet');
    await page.locator('#hppNextToggle').click();
    await page.locator('#hppNextModeExact').check();
    await type(page, 'hppNextExactAmt', '6e2');
    await saysWhy(page, 'hppNextExactAmt');
    await expect(page.locator('#hppNextAmount'), 'no figure at all — never £600.00').toHaveText('Not estimated yet');
    expect(errors).toHaveLength(0);
});

test('money boxes: the premium off the January payslip keeps the figure already confirmed', async ({ page }) => {
    const errors = collectFatalErrors(page);
    const pc = await openInvented(page, { name: 'M. Moneyexample', clock: '2027-01-20T09:00:00Z', payday: '2027-01-15', size: SIZE,
        seed: { ...payslips(37, 59), hpp_actual_2025_26: '612.40' } });
    await openCard(page, 'hppCardToggle', 'hppCardBody');
    await expect(page.locator('#priorHppActualInput')).toHaveValue('612.40');
    await type(page, 'priorHppActualInput', '700abc');
    await saysWhy(page, 'priorHppActualInput');
    expect(await page.evaluate(k => localStorage.getItem(k), `${pc}hpp_actual_2025_26`), 'neither £700 nor deleted').toBe('612.40');
    expect(errors).toHaveLength(0);
});

// An outside review of v30.19 (20 Dec 2026): 401.10 confirmed, replaced with "." and Tab — the confirmation was DELETED,
// because "." passes as a figure on its way and then read as no figure. A box LEFT is held to a finished figure.
test('money boxes: a "." left in the premium box keeps the confirmed figure and says why; only a blank clears it', async ({ page }) => {
    const errors = collectFatalErrors(page);
    const pc = await openInvented(page, { name: 'M. Moneyexample', clock: '2027-01-20T09:00:00Z', payday: '2027-01-15', size: SIZE,
        seed: { ...payslips(37, 59), hpp_actual_2025_26: '401.10' } });
    const stored = () => page.evaluate(k => localStorage.getItem(k), `${pc}hpp_actual_2025_26`);
    await openCard(page, 'hppCardToggle', 'hppCardBody');
    await expect(page.locator('#priorHppActualInput')).toHaveValue('401.10');
    await page.locator('#priorHppActualInput').fill('.');
    await expect(page.locator('#priorHppActualInputUnreadable'), 'nothing is said while it is typed').toBeHidden();
    await page.locator('#priorHppActualInput').press('Tab');
    await saysWhy(page, 'priorHppActualInput');
    await expect(page.locator('#priorHppActualInput'), 'the member\'s text stays for them to mend').toHaveValue('.');
    expect(await stored(), 'the confirmed figure is kept').toBe('401.10');
    await expect(page.locator('#hppLedgerPayslip')).toHaveText('£401.10');
    await type(page, 'priorHppActualInput', '+151,86');
    await expect(page.locator('#priorHppActualInputUnreadable')).toBeHidden();
    expect(await stored(), 'a signed decimal comma is the figure it says').toBe('151.86');
    await type(page, 'priorHppActualInput', '0');
    expect(await stored(), 'a typed 0 is a confirmed figure').toBe('0.00');
    await type(page, 'priorHppActualInput', '');
    expect(await stored(), 'a box cleared on purpose goes back to the estimate').toBeNull();
    await expect(page.locator('#hppLedger')).toBeHidden();
    expect(errors).toHaveLength(0);
});

// The write was unverified: on a full device the box went back to the old figure at the next repaint, without a word.
test('money boxes: a premium figure the device did not keep stays in its box and says so, and the card keeps the stored one', async ({ page }) => {
    const errors = collectFatalErrors(page);
    const pc = await openInvented(page, { name: 'M. Moneyexample', clock: '2027-01-20T09:00:00Z', payday: '2027-01-15', size: SIZE,
        seed: { ...payslips(37, 59), hpp_actual_2025_26: '401.10', hpp_mode_2025_26: JSON.stringify({ mode: 'exact', exact: '390.00' }) } });
    const full = (/** @type {boolean} */ on) => page.evaluate((refuse) => {
        const w = /** @type {any} */ (window), real = w.__real ??= Storage.prototype.setItem;
        Storage.prototype.setItem = refuse ? () => { throw new DOMException('quota', 'QuotaExceededError'); } : real;
    }, on);
    await openCard(page, 'hppCardToggle', 'hppCardBody');
    await expect(page.locator('#hppLedgerEst'), 'premise').toHaveText('£390.00');
    /** Is there something a release's reload would lose? Asked as a notification's tap asks it (sw-register.js). */
    const busy = () => page.evaluate(() => new Promise(done => {
        const c = new MessageChannel();
        c.port1.onmessage = e => done(e.data.busy);
        navigator.serviceWorker.dispatchEvent(new MessageEvent('message', { data: { type: 'myb-busy?' }, ports: [c.port2] }));
    }));
    expect(await busy(), 'premise: nothing waiting').toBe(false);
    await full(true);
    for (const [id, typed] of [['priorHppActualInput', '612.40'], ['hppExactAmt', '580.00']]) {
        await type(page, id, typed);
        await expect(page.locator(`#${id}Unreadable`)).toHaveText('⚠ Not saved — this device didn’t keep it. Try again.');
        await expect(page.locator(`#${id}Unreadable`)).toBeVisible();
        await expect(page.locator(`#${id}`), 'the figure typed is still there').toHaveValue(typed);
        await expect(page.locator(`#${id}`), 'and there is nothing wrong with it').not.toHaveAttribute('aria-invalid', /.*/);
    }
    await expect(page.locator('#hppLedgerPayslip'), 'what is stored, never what was not').toHaveText('£401.10');
    await expect(page.locator('#hppLedgerEst')).toHaveText('£390.00');
    expect(await busy(), 'a reload would lose them').toBe(true);
    // The line is a status, read aloud each time it is written: once, never at every key.
    const writes = await page.evaluateHandle(() => {
        const n = { writes: 0 };
        new MutationObserver(() => { n.writes++; }).observe(/** @type {Node} */ (document.getElementById('hppExactAmtUnreadable')), { childList: true, subtree: true, characterData: true });
        return n;
    });
    await page.locator('#hppExactAmt').press('ControlOrMeta+a');
    await page.locator('#hppExactAmt').pressSequentially('575.25');
    expect(await writes.evaluate(n => n.writes), 'the line was written again as the figure was typed').toBe(0);
    await full(false);
    // THE SAME FIGURE AGAIN, the way a member tries it: selected and typed over, so the box ends as it began and no
    // `change` fires (second check, 25 Dec 2026; this test emptied the box first, which hid it). Or left untouched.
    for (const [id, typed] of [['priorHppActualInput', '612.40'], ['hppExactAmt', '580.00']]) {
        await page.locator(`#${id}`).press('ControlOrMeta+a');
        await page.locator(`#${id}`).pressSequentially(typed);
        await page.locator(`#${id}`).press('Tab');
        await expect(page.locator(`#${id}Unreadable`)).toBeHidden();
    }
    expect(await busy(), 'both kept').toBe(false);
    await expect(page.locator('#hppLedgerPayslip')).toHaveText('£612.40');
    await expect(page.locator('#hppLedgerEst')).toHaveText('£580.00');
    // A mark on a box no longer on show holds nothing up: nothing on screen would say why.
    await full(true);
    await type(page, 'hppExactAmt', '590.00');
    expect(await busy(), 'premise').toBe(true);
    await full(false);
    await page.locator('#hppExactAmt').press('Enter');
    await expect(page.locator('#hppExactAmtUnreadable'), 'Enter tries again').toBeHidden();
    // A refused choice of source says nothing about the figure, which is stored.
    await full(true);
    await page.locator('#hppModeYtd').click();
    await full(false);
    await page.locator('#otH').fill('3');
    await expect(page.locator('#hppExactAmtUnreadable')).toBeHidden();
    await expect(page.locator('#hppExactAmt')).not.toHaveAttribute('data-not-kept', /.*/);
    await page.locator('#hppModeHours').check();
    await expect(page.locator('#hppExactAmt')).toBeHidden();
    await page.locator('#hppExactAmt').evaluate(e => { /** @type {HTMLElement} */ (e).dataset.notKept = '1'; });
    expect(await busy(), 'nothing on screen is waiting').toBe(false);
    expect(await page.evaluate(k => localStorage.getItem(k), `${pc}hpp_actual_2025_26`)).toBe('612.40');
    expect(errors).toHaveLength(0);
});

// The box for the premium already inside last year's pay, and the rough source's Taxable Pay box: the same second try.
test('money boxes: the premium card’s other two boxes try a refused figure again on Enter, or when they are left, as it was typed', async ({ page }) => {
    const pc = await openInvented(page, { name: 'M. Moneyexample', clock: '2027-01-20T09:00:00Z', payday: '2027-01-15', size: SIZE,
        seed: { ...payslips(37, 59), hpp_mode_2025_26: JSON.stringify({ mode: 'ytd', exact: '' }) } });
    const stored = (/** @type {string} */ k) => page.evaluate(key => localStorage.getItem(key), `${pc}${k}`);
    const full = (/** @type {boolean} */ on) => page.evaluate((refuse) => {
        const w = /** @type {any} */ (window), real = w.__real ??= Storage.prototype.setItem;
        Storage.prototype.setItem = refuse ? () => { throw new DOMException('quota', 'QuotaExceededError'); } : real;
    }, on);
    await openCard(page, 'hppCardToggle', 'hppCardBody');
    for (const [id, warn, key, figure, press] of [['hppYtdPayIn', 'hppYtdPayWarn', 'ytd_pay_2025_26', '38000', 'Tab'],
        ['hppBeforeIn', 'hppBeforeInUnreadable', 'hpp_actual_2024_25', '151.86', 'Enter']]) {
        await full(true);
        await type(page, id, figure);
        await expect(page.locator(`#${warn}`)).toHaveText('⚠ Not saved — this device didn’t keep it. Try again.');
        expect(await stored(key), 'premise').toBeNull();
        await full(false);
        // PASSING THROUGH TRIES NOTHING: storage may hold a newer figure by now, from another tab.
        await page.locator(`#${id}`).focus();
        await page.locator(`#${id}`).press('Tab');
        await page.waitForTimeout(100);
        expect(await stored(key), `${id}: only passed through`).toBeNull();
        await page.locator(`#${id}`).press('ControlOrMeta+a');
        if (press === 'Tab') await page.locator(`#${id}`).pressSequentially(figure);
        await page.locator(`#${id}`).press(press);
        await expect.poll(async () => Number(await stored(key)), { message: `${id} was never tried again` }).toBe(Number(figure));
        await expect(page.locator(`#${warn}`)).toBeHidden();
    }
});

// Refused for one year, the box went on holding that year's pay under the next year's label, one Enter from its key.
test('money boxes: a year’s Taxable Pay the device refused does not stay in the box for another year', async ({ page }) => {
    const pc = await openInvented(page, { name: 'M. Moneyexample', clock: '2027-04-10T09:00:00Z', payday: '2027-01-15', size: SIZE,
        seed: { ...payslips(37, 62), setup_2027_28: '1', ...Object.fromEntries(['2025_26', '2026_27'].map(y => [`hpp_mode_${y}`, JSON.stringify({ mode: 'ytd', exact: '' })])) } });
    await openCard(page, 'hppCardToggle', 'hppCardBody');
    await page.evaluate(() => { const w = /** @type {any} */ (window); w.__real = Storage.prototype.setItem; Storage.prototype.setItem = () => { throw new DOMException('quota', 'QuotaExceededError'); }; });
    await type(page, 'hppYtdPayIn', '38000');
    await expect(page.locator('#hppYtdPayWarn'), 'premise').toHaveText('⚠ Not saved — this device didn’t keep it. Try again.');
    const label = await page.locator('#hppYtdPayLabel').textContent();
    await page.evaluate(() => { Storage.prototype.setItem = /** @type {any} */ (window).__real; });
    await page.locator('#periodSelect').evaluate(s => { /** @type {HTMLSelectElement} */ (s).value = '64'; s.dispatchEvent(new Event('change', { bubbles: true })); });
    await expect(page.locator('#hppYtdPayLabel'), 'premise: the card asks for the next year').not.toHaveText(label ?? '');
    await expect(page.locator('#hppYtdPayIn')).toBeVisible();
    await expect(page.locator('#hppYtdPayIn')).toHaveValue('');
    await expect(page.locator('#hppYtdPayWarn')).toBeHidden();
    await page.locator('#hppYtdPayIn').press('Enter');
    expect(await page.evaluate(p => Object.keys(localStorage).filter(k => k.startsWith(`${p}ytd_pay_`)), pc)).toEqual([]);
});

test('money boxes: back pay — the payslip’s figure', async ({ page }) => {
    const errors = collectFatalErrors(page);
    const pc = await openInvented(page, { name: 'M. Moneyexample', clock: '2026-08-24T09:00:00Z', payday: '2026-08-28', size: SIZE, seed: payslips(50, 54) });
    await openCard(page, 'backPayCardToggle', 'backPayBody');
    await page.locator('#bpModeManual').check();
    await type(page, 'bpManualAmt', '402.75abc');
    await saysWhy(page, 'bpManualAmt');
    await expect(page.locator('#backPayTotalAmt')).not.toHaveText('£402.75');
    await type(page, 'bpManualAmt', '402.75');
    await expect(page.locator('#backPayTotalAmt')).toHaveText('£402.75');

    // THE LAST GOOD FIGURE IS KEPT (owner, 24 Dec 2026): it stays in the take-home and in storage while the box can't be read.
    await page.locator('#bpBannerTick').check();
    const withLump = await net(page);
    const saved = () => page.evaluate(k => JSON.parse(localStorage.getItem(k) ?? '{}').manual, `${pc}bp_state_2026_27`);
    for (const junk of ['4o2.75', '.', '900.00abc']) {
        await page.locator('#bpManualAmt').fill('');
        await page.locator('#bpManualAmt').pressSequentially(junk);   // key by key: "900.00" is a figure on the way
        await page.locator('#bpManualAmt').press('Tab');
        await saysWhy(page, 'bpManualAmt');
        await expect(page.locator('#backPayTotalAmt'), junk).toHaveText('£402.75');
        expect(await net(page), `${junk}: the lump stays in the take-home`).toBe(withLump);
        expect(await saved(), `${junk}: and is what a reload brings back`).toBe('402.75');
    }
    await type(page, 'bpManualAmt', '');
    await expect(page.locator('#bpManualAmtUnreadable')).toBeHidden();
    expect(await net(page), 'only a blank takes it out').toBeLessThan(withLump);
    expect(await saved()).toBe('');
    expect(errors).toHaveLength(0);
});

test('money boxes: back pay’s old hourly rate — the one box a CES 2025/26 award needs typed', async ({ page }) => {
    const errors = collectFatalErrors(page);
    const name = await withInventedMember(page, { name: 'M. Moneyexample', currentWeek: 1, rosterType: 'main', role: 'CES' });
    const pc = `myb_pc_${memberSlug(name)}_`;
    await page.setViewportSize(SIZE);
    await page.clock.setFixedTime(new Date('2025-10-28T09:00:00Z'));
    await seedSession(page, name);
    await page.addInitScript(PT_QUIET);
    await page.addInitScript((s) => { for (const [k, v] of Object.entries(s)) localStorage.setItem(k, v); },
        Object.fromEntries(Object.entries({ setup: '1', setup_2025_26: '1', code: '1257L', ...payslips(37, 43) }).map(([k, v]) => [`${pc}${k}`, v])));
    await page.goto('/paycalc.html?payday=2025-10-24');
    await payPageReady(page);
    await openCard(page, 'backPayCardToggle', 'backPayBody');
    await expect(page.locator('#bpAwardScope'), 'premise: the old rate is not on record').toContainText('Fill in both hourly rates');
    await type(page, 'oldRate', '20.50abc');
    await saysWhy(page, 'oldRate');
    await expect(page.locator('#bpAwardScope'), 'still no figure: "20.50abc" is no rate').toContainText('Fill in both hourly rates');
    // The other three are on record for this award, so locked: the old rate is the only one a member types here, and
    // each box's reader is paycalc-money-boxes.test.mjs's list. (A loop typed "1e3" into each one "if editable" until the
    // test audit of 21 Dec 2026 — none ever was, so it asserted nothing.)
    for (const id of ['newRateInput', 'oldLondon', 'newLondon']) await expect(page.locator(`#${id}`), `#${id} is locked from the record`).not.toBeEditable();
    await type(page, 'oldRate', '20.50');
    await expect(page.locator('#oldRateUnreadable')).toBeHidden();
    await expect(page.locator('#backPayTotalAmt'), 'a whole rate works the lump out').toHaveText(/^£\d/);
    expect(errors).toHaveLength(0);
});

// Its two sisters, the premium off the payslip and back pay's, keep the last figure; this one lost it (audit, 26 Dec 2026).
test('money boxes: a slip typed over your own premium figure keeps it, on the page and after a reload; only a blank clears it', async ({ page }) => {
    const errors = collectFatalErrors(page);
    const pc = await openInvented(page, { name: 'M. Moneyexample', clock: '2027-01-20T09:00:00Z', payday: '2027-01-15', size: SIZE,
        seed: { ...payslips(37, 59), hpp_mode_2025_26: JSON.stringify({ mode: 'exact', exact: '900' }) } });
    const kept = () => page.evaluate(k => JSON.parse(localStorage.getItem(k) ?? '{}').exact, `${pc}hpp_mode_2025_26`);
    await openCard(page, 'hppCardToggle', 'hppCardBody');
    await expect(page.locator('#hppAmount')).toHaveText('£900.00');
    await type(page, 'hppExactAmt', '9oo');
    await saysWhy(page, 'hppExactAmt');
    await expect(page.locator('#hppAmount')).toHaveText('£900.00');
    expect(await kept()).toBe('900');
    await type(page, 'hppExactAmt', '');
    await expect(page.locator('#hppAmount')).toHaveText('Not estimated yet');
    expect(await kept()).toBe('');
    expect(errors).toHaveLength(0);
});

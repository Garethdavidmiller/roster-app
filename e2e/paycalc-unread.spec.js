/**
 * paycalc-unread.spec.js — the Pay Calculator (paycalc.html): a payslip whose saved figures could not
 * be READ says so, shows no estimate, and writes nothing over them until Try again has read them
 * (paycalc-unread.js).
 *
 * The report (external review of v27.61): storage refused ONE read of a saved October payslip holding
 * 3 Saturday hours and a £1,750 take-home. The page showed 8 hours from the calendar, a blank take-home,
 * an estimate priced from them and "✓ Entries saved for this payslip" — `lsGet` answers null for
 * "storage would not answer" exactly as for "nothing saved". The failure is made here as production
 * meets it: the browser's own `getItem` throws (a busy or failing device), for the first read only.
 *
 * The October 2026 payslip (paid 23 Oct, internal P57) of the seeded member, with made-up figures
 * (the report's own: 3 hours and £1,750).
 */
import { test, expect } from './fixtures.js';
import { collectFatalErrors, seedSession } from './helpers.js';

const KEY = 'myb_pc_gmiller_p57';
const URL = '/paycalc.html?payday=2026-10-23';
const DAY = new Date('2026-10-22T09:00:00Z');
const SAVED = { satH: 3, satM: 0, actualNet: 1750 };
const UNREAD = "⚠ We couldn't load this payslip — try again";

/**
 * Open the October payslip with `stored` in storage, the browser's `getItem` throwing for the first
 * read of each key in `failFirst` — before the page's own script runs, so the LOAD is what fails.
 * @param {import('@playwright/test').Page} page
 * @param {Record<string, string>} stored  key → raw value, seeded once per context
 * @param {string[]} failFirst
 */
async function openOctober(page, stored, failFirst) {
    await page.clock.setFixedTime(DAY);
    await seedSession(page);
    await page.addInitScript(([entries, fail]) => {
        localStorage.setItem('myb_pc_ns_migrated', '1');
        if (localStorage.getItem('__e2e_seeded') === null) {
            localStorage.setItem('__e2e_seeded', '1');
            for (const [k, v] of Object.entries(entries)) localStorage.setItem(k, v);
        }
        const get = Storage.prototype.getItem;
        const pending = new Set(fail);
        Storage.prototype.getItem = function (key) {
            if (pending.delete(key)) throw new DOMException('busy', 'UnknownError');
            return get.call(this, key);
        };
    }, /** @type {[Record<string, string>, string[]]} */ ([stored, failFirst]));
    await page.goto(URL);
}

/** What storage holds for the payslip, read without the page's help. @param {import('@playwright/test').Page} page */
const storedRaw = (page) => page.evaluate((k) => localStorage.getItem(k), KEY);

test('paycalc: a payslip whose saved entries could not be read says so, shows no estimate, and writes nothing until Try again reads them', async ({ page }) => {
    const errors = collectFatalErrors(page);
    await openOctober(page, { [KEY]: JSON.stringify(SAVED) }, [KEY]);
    const status = page.locator('#saveStatus'), retry = page.locator('#saveRetryBtn');

    // Said, with Try again — never "Entries saved" (nor "No entries saved") for entries nobody read.
    await expect(status).toHaveText(UNREAD);
    await expect(retry).toBeVisible();
    await expect(retry).toHaveText('Try again');
    // No estimate: no take-home, no tax, no year so far, no sticky figure — and the card says why.
    await expect(page.locator('#netDisplay')).toHaveText('£–');
    await expect(page.locator('#unpricedPayslipNote')).toHaveText("No estimate until this payslip's saved entries have loaded.");
    for (const sel of ['#summary', '#stickyTotal', '#ytdYearSoFar', '#checkActualWrap', '#bdBtn']) {
        await expect(page.locator(sel), `${sel} is withheld`).toBeHidden();
    }
    // No default dressed as the member's: the calendar's 8 hours never fill the boxes.
    await expect(page.locator('#satH')).toHaveValue('');

    // Nothing can be typed, and nothing that reaches a writer without a tap writes either.
    expect(await page.locator('#sunH').evaluate((el) => { /** @type {HTMLElement} */ (el).focus(); return document.activeElement === el; }),
        'the hours boxes take no focus').toBe(false);
    await expect(page.locator('#clearBtn')).toBeDisabled();
    await expect(page.locator('#pensionAmt')).toBeDisabled();
    await page.locator('#sunH').evaluate((el) => {   // an input event dispatched past the inert card
        /** @type {HTMLInputElement} */ (el).value = '5';
        el.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await page.locator('#pensionOptOutCheck').check();   // a setting carried into the payslip
    await page.evaluate(() => window.dispatchEvent(new StorageEvent('storage', { key: null })));   // another tab's prompt
    const clear = page.locator('#clearBtn');   // and Clear, its lock taken off, taps through to the delete
    await clear.evaluate((b) => { /** @type {HTMLButtonElement} */ (b).disabled = false; });
    await clear.click();
    await expect(clear).toHaveText(/Select again/);
    await page.waitForTimeout(700);   // past the double-tap guard (paycalc-clear-confirm.js rule 2)
    await clear.click();
    expect(await storedRaw(page), 'the stored figures are untouched').toBe(JSON.stringify(SAVED));
    await expect(status).toHaveText(UNREAD);
    await expect(page.locator('#netDisplay')).toHaveText('£–');
    await page.locator('#pensionOptOutCheck').uncheck();

    // Try again reads them: the member's own figures, the estimate, and "saved" — and still nothing written.
    await retry.click();
    await expect(page.locator('#satH')).toHaveValue('3');
    await expect(page.locator('#actualNetInput')).toHaveValue('1750');
    await expect(page.locator('#sunH'), 'the dispatched 5 is gone: the calendar\'s suggestion, as on any load').not.toHaveValue('5');
    await expect(status).toHaveText('✓ Entries saved for this payslip');
    await expect(retry).toBeHidden();
    await expect(page.locator('#netDisplay')).toHaveText(/^£\d/);
    await expect(page.locator('#unpricedPayslipNote')).toBeHidden();
    await expect(page.locator('#summary')).toBeVisible();
    await expect(page.locator('#clearBtn')).toBeEnabled();
    await expect(page.locator('#pensionAmt')).toBeEnabled();
    await page.locator('#sunH').fill('2');   // and the card works again
    await expect.poll(async () => JSON.parse(await storedRaw(page) ?? 'null')).toMatchObject({ ...SAVED, sunH: 2 });
    expect(errors).toHaveLength(0);
});

test('paycalc: a new payslip with nothing saved still shows the calendar, an estimate and "No entries saved"', async ({ page }) => {
    await openOctober(page, {}, []);
    await expect(page.locator('#saveStatus')).toHaveText('No entries saved for this payslip');
    await expect(page.locator('#saveRetryBtn')).toBeHidden();
    await expect(page.locator('#netDisplay')).toHaveText(/^£\d/);
    await expect(page.locator('#unpricedPayslipNote')).toBeHidden();
    await expect(page.locator('#clearBtn')).toBeEnabled();
    await page.locator('#sunH').fill('4');
    await expect.poll(async () => JSON.parse(await storedRaw(page) ?? 'null')?.sunH).toBe(4);
    await expect(page.locator('#saveStatus')).toHaveText('✓ Entries saved for this payslip');
});

test('paycalc: an unread payslip with nothing saved becomes "No entries saved" on Try again, never before', async ({ page }) => {
    await openOctober(page, {}, [KEY]);
    await expect(page.locator('#saveStatus')).toHaveText(UNREAD);
    await expect(page.locator('#netDisplay')).toHaveText('£–');
    await page.locator('#saveRetryBtn').click();
    await expect(page.locator('#saveStatus')).toHaveText('No entries saved for this payslip');
    await expect(page.locator('#netDisplay')).toHaveText(/^£\d/);
    expect(await storedRaw(page), 'viewing saved nothing').toBeNull();
});

test('paycalc: Year to Date figures that could not be read withhold the estimate, and no Settings edit blanks them', async ({ page }) => {
    const pay = 'myb_pc_gmiller_ytd_pay_2026_27', tax = 'myb_pc_gmiller_ytd_tax_2026_27', src = 'myb_pc_gmiller_ytd_src_2026_27';
    await openOctober(page, { [KEY]: JSON.stringify(SAVED), [pay]: '21000', [tax]: '2845.20', [src]: '56' }, [pay]);
    await expect(page.locator('#saveStatus')).toHaveText(UNREAD);
    await expect(page.locator('#netDisplay')).toHaveText('£–');
    await expect(page.locator('#unpricedPayslipNote')).toHaveText("No estimate until this tax year's Year to Date figures have loaded.");
    await expect(page.locator('#ytdPay')).toBeDisabled();
    await expect(page.locator('#ytdTax')).toBeDisabled();
    // Any Settings edit writes the two boxes — never their unread blank over the stored figures.
    await page.locator('#taxCode').fill('1257L');
    const held = await page.evaluate((ks) => ks.map((k) => localStorage.getItem(k)), [pay, tax, src]);
    expect(held, 'the Year to Date figures and their payslip are untouched').toEqual(['21000', '2845.20', '56']);

    await page.locator('#saveRetryBtn').click();
    await expect(page.locator('#ytdPay')).toHaveValue('21000');
    await expect(page.locator('#ytdPay')).toBeEnabled();
    await expect(page.locator('#netDisplay')).toHaveText(/^£\d/);
    await expect(page.locator('#saveStatus')).toHaveText('✓ Entries saved for this payslip');
});

test('paycalc: a Settings save whose read of the pension opt-out fails leaves the opt-out as it was, and says "Not saved"', async ({ page }) => {
    const tl = 'myb_pc_gmiller_pension_timeline';
    // Out, back in, out again: a timeline the save would rebuild differently from nothing.
    const timeline = JSON.stringify([{ from: 50, out: true }, { from: 52, out: false }, { from: 55, out: true }]);
    await openOctober(page, { [KEY]: JSON.stringify(SAVED), [tl]: timeline }, []);
    await expect(page.locator('#pensionOptOutCheck')).toBeChecked();
    await page.evaluate((k) => {   // the timeline's reads fail while the member edits Settings
        const get = Storage.prototype.getItem;
        /** @type {any} */ (window).__get = get;
        Storage.prototype.getItem = function (key) { if (key === k) throw new DOMException('busy', 'UnknownError'); return get.call(this, key); };
    }, tl);
    await page.locator('#taxCode').fill('1257L');
    await page.evaluate(() => { Storage.prototype.getItem = /** @type {any} */ (window).__get; });
    expect(await page.evaluate((k) => localStorage.getItem(k), tl), 'the opt-out spell is not ended').toBe(timeline);
    await expect(page.locator('#settingsSaveFeedback')).toHaveText(/Not saved/);
});

test('paycalc: Save in Settings over a payslip whose read fails says its pension was not updated, never "Settings saved"', async ({ page }) => {
    await openOctober(page, { [KEY]: JSON.stringify(SAVED) }, []);
    await expect(page.locator('#saveSettingsBtn')).toBeVisible();
    await page.evaluate((k) => {   // the next read of the payslip fails
        const get = Storage.prototype.getItem;
        Storage.prototype.getItem = function (key) {
            if (key === k) { Storage.prototype.getItem = get; throw new DOMException('busy', 'UnknownError'); }
            return get.call(this, key);
        };
    }, KEY);
    await page.locator('#saveSettingsBtn').click();
    await expect(page.locator('#settingsSaveFeedback')).toHaveText(/pension figure couldn.t be updated/);
    expect(await storedRaw(page)).toBe(JSON.stringify(SAVED));
});

test('paycalc: a status read that fails after a save that read back says what was saved, never "No entries saved"', async ({ page }) => {
    await openOctober(page, { [KEY]: JSON.stringify(SAVED) }, []);
    await expect(page.locator('#saveStatus')).toHaveText('✓ Entries saved for this payslip');
    await page.evaluate((k) => {   // the save's read, its read-back and the calendar snapshot's work; the status line's (the 4th) fails
        const get = Storage.prototype.getItem;
        let n = 0;
        Storage.prototype.getItem = function (key) {
            if (key === k && ++n === 4) { Storage.prototype.getItem = get; throw new DOMException('busy', 'UnknownError'); }
            return get.call(this, key);
        };
    }, KEY);
    await page.locator('#sunH').fill('2');
    await expect.poll(async () => JSON.parse(await storedRaw(page) ?? 'null')?.sunH).toBe(2);
    await expect(page.locator('#saveStatus')).toHaveText('✓ Entries saved for this payslip');
});

test('paycalc: switching to a payslip whose read fails is the same: said, no estimate, nothing written, and Try again', async ({ page }) => {
    const sept = 'myb_pc_gmiller_p56';
    await openOctober(page, { [KEY]: JSON.stringify(SAVED), [sept]: JSON.stringify({ satH: 4, satM: 0 }) }, []);
    await expect(page.locator('#saveStatus')).toHaveText('✓ Entries saved for this payslip');
    await page.evaluate((k) => {   // the next read of September's payslip fails
        const get = Storage.prototype.getItem;
        Storage.prototype.getItem = function (key) {
            if (key === k) { Storage.prototype.getItem = get; throw new DOMException('busy', 'UnknownError'); }
            return get.call(this, key);
        };
    }, sept);
    await page.locator('#prevBtn').click();
    await expect(page.locator('#saveStatus')).toHaveText(UNREAD);
    await expect(page.locator('#netDisplay')).toHaveText('£–');
    await expect(page.locator('#satH')).toHaveValue('');
    await page.locator('#saveRetryBtn').click();
    await expect(page.locator('#satH')).toHaveValue('4');
    await expect(page.locator('#netDisplay')).toHaveText(/^£\d/);
    expect(await page.evaluate((k) => localStorage.getItem(k), sept)).toBe(JSON.stringify({ satH: 4, satM: 0 }));
});

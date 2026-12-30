// @ts-check
/**
 * paycalc-welcome.spec.js — the first-visit welcome names the settings the estimate starts from, and its
 * "Mine match — save them" button (Pay Calculator evolution plan, Release 8; paycalc-welcome.js says why).
 *
 * What a member must be able to rely on, each a test below:
 *  - the list names the grade, tax code, pension and student loan the payslip is PRICED on — the values the
 *    Settings card shows, never a second copy — and follows every change made there;
 *  - it comes back for a tax year not yet checked;
 *  - the button saves exactly what Save settings saves (the whole of storage, compared), then says so where
 *    focus lands — or, refused, says why beside the button and keeps focus there;
 *  - it never claims a figure it does not have (a payslip worked under a role with no rates).
 */
import { test, expect, freshBrowser, withInventedMember } from './fixtures.js';
import { seedSession, scaleText, clippedText, atRest } from './helpers.js';
import { PT_QUIET, payPageReady } from './paycalc-helpers.js';
import { DISPATCHER } from '../test/lib/roster-rows.mjs';

/** A Saturday in the 2026/27 tax year, its payslip (paid 15 Jan 2027) still to come. */
const DAY = new Date('2026-12-19T09:00:00Z');

/** A first visit: nothing saved for this member, the one-time notices out of the way. A member whose payslip
 *  draws no £ names the body class that says the page has settled instead (`settled`).
 *  @param {import('@playwright/test').Page} page @param {string} [name] @param {RegExp} [settled] */
async function firstVisit(page, name, settled) {
    await page.clock.setFixedTime(DAY);
    await seedSession(page, name);
    await page.addInitScript(PT_QUIET);
    await page.goto('/paycalc.html');
    if (settled) await expect(page.locator('body')).toHaveClass(settled);
    else await payPageReady(page);
}

/** The welcome's four lines, by setting: its value and its gloss. @param {import('@playwright/test').Page} page */
const welcome = (page) => page.evaluate(() => Object.fromEntries([...document.querySelectorAll('#setupDefaults .sd-row')]
    .map(r => [/** @type {HTMLElement} */ (r).dataset.setting, {
        label: r.querySelector('dt')?.textContent, value: r.querySelector('.sd-value')?.textContent, gloss: r.querySelector('.sd-gloss')?.textContent,
    }])));

/** Set a Settings control as a member would, and let the page hear it.
 *  @param {import('@playwright/test').Page} page @param {string} id @param {string|boolean} v */
const setControl = (page, id, v) => page.evaluate(([i, val]) => {
    const el = /** @type {any} */ (document.getElementById(String(i)));
    if (typeof val === 'boolean') el.checked = val; else el.value = val;
    el.dispatchEvent(new Event(el.tagName === 'INPUT' && el.type === 'text' ? 'input' : 'change', { bubbles: true }));
}, /** @type {[string, string|boolean]} */ ([id, v]));

/** Every key this member's pay data holds, with its value. @param {import('@playwright/test').Page} page */
const payStorage = (page) => page.evaluate(() => Object.fromEntries(Object.keys(localStorage)
    .filter(k => k.startsWith('myb_pc_')).sort().map(k => [k, localStorage.getItem(k)])));

test('paycalc welcome: it names the grade, tax code, pension and loan the payslip is priced on, from Settings', async ({ page }) => {
    await firstVisit(page);
    await expect(page.locator('#setupBanner')).toBeVisible();
    const pension = await page.locator('#pensionAmt').inputValue();
    expect(pension, 'premise: the pension box holds the payslip\u2019s figure').toMatch(/^\d+\.\d\d$/);
    const lines = await welcome(page);
    expect(Object.keys(lines), 'the four, in the order a payslip is read').toEqual(['grade', 'code', 'pension', 'loan']);
    expect(lines.grade.value).toBe('CEA \u2014 from the roster');
    expect(lines.code.value).toBe(await page.locator('#taxCode').inputValue());
    expect(lines.pension.value).toBe(`\u00A3${pension} on this payslip`);
    expect(lines.loan.value).toBe('None');
    // Each with one plain sentence; the tax code's says where the member checks it.
    expect(lines.code.gloss).toBe('How much of your pay is tax-free; yours is printed on your payslip.');
    expect(lines.pension.gloss).toContain('Smart RPS CR Scheme');
    expect(lines.loan.gloss).toContain('direct debit');
    // Never confirm blind: the button comes after the list.
    const after = await page.evaluate(() => {
        const list = document.getElementById('setupDefaults'), btn = document.getElementById('setupConfirmBtn');
        return !!(list && btn && list.compareDocumentPosition(btn) & Node.DOCUMENT_POSITION_FOLLOWING);
    });
    expect(after, 'the button follows the list that says the tax code is on your payslip').toBe(true);
    await expect(page.locator('#setupConfirmBtn')).toHaveText('Mine match \u2014 save them');
    // The way to change them. (The way back for a member who has used the calculator before, "Used the Pay Calculator
    // before?", is paycalc-backup.spec.js's, which follows its link.)
    await expect(page.locator('#setupBanner a[href="#settingsCard"]')).toBeVisible();
});

test('paycalc welcome: a change in Settings is followed at once', async ({ page }) => {
    await firstVisit(page);
    const value = async (/** @type {string} */ key) => (await welcome(page))[key]?.value;
    await page.locator('#taxCode').fill('1185L');
    await expect.poll(() => value('code')).toBe('1185L');
    await page.locator('#taxCode').fill('');
    await expect.poll(() => value('code'), 'a blank code is priced on 1257L, and says so').toBe('Not entered \u2014 the estimate uses 1257L');
    await page.locator('#taxCode').fill('1257Q');
    await expect.poll(() => value('code')).toBe('1257Q \u2014 not recognised, so the estimate uses 1257L');
    await page.locator('#taxCode').fill('1257L');
    await setControl(page, 'studentLoan', 'plan2');
    await expect.poll(() => value('loan')).toBe('Plan 2');
    await setControl(page, 'pgLoanCheck', true);
    await expect.poll(() => value('loan')).toBe('Plan 2 and a Postgraduate Loan');
    await setControl(page, 'gradeSelect', 'ces');
    await expect.poll(() => value('grade')).toBe('CES \u2014 chosen in Settings');
    await setControl(page, 'gradeSelect', 'roster');
    await expect.poll(() => value('grade')).toBe('CEA \u2014 from the roster');
    await page.locator('#pensionAmt').fill('140');
    await expect.poll(() => value('pension')).toBe('\u00A3140.00 on this payslip');
    await setControl(page, 'pensionOptOutCheck', true);
    await expect.poll(() => value('pension')).toBe('None \u2014 not in the scheme');
});

test('paycalc welcome: "Mine match" saves exactly what Save settings saves, and says so where focus lands', async ({ browser }, info) => {
    /** Open a first visit, change the tax code, then press `button`; what storage holds before and after.
     *  @param {string} button */
    const run = async (button) => {
        const { context: ctx, page } = await freshBrowser(browser, info);
        await firstVisit(page);
        await page.locator('#taxCode').fill('1185L');
        const before = await payStorage(page);
        await page.locator(button).click();
        await expect(page.locator('#setupBanner')).toBeHidden();
        const saved = await payStorage(page);
        return { page, ctx, before, saved };
    };
    const viaSave = await run('#saveSettingsBtn');
    await viaSave.ctx.close();
    const viaWelcome = await run('#setupConfirmBtn');
    expect(viaWelcome.saved, 'premise: the button wrote the year\u2019s "checked" mark').not.toEqual(viaWelcome.before);
    expect(viaWelcome.saved, 'the same keys, the same values').toEqual(viaSave.saved);
    const { page } = viaWelcome;
    const line = page.locator('#setupSaveFeedback');
    // The page has counted this payslip's hours from the calendar already, so it says to check them, not to add them (29 Dec 2026).
    await expect(page.locator('#provChips'), 'premise: hours from the calendar are in the estimate').toContainText('Hours from calendar');
    await expect(line).toHaveText('\u2713 Settings saved for 2026/27. Hours from your calendar are already counted. Next, check them under Your Hours This Period.');
    await expect(line).toHaveAttribute('role', 'status');
    await expect(line, 'focus lands on what happened, not on the page').toBeFocused();
    await viaWelcome.ctx.close();
});

test('paycalc welcome: a save the device refuses keeps the welcome and focus, says why — and a later save that keeps ends it', async ({ page }) => {
    await page.addInitScript(() => {
        const w = /** @type {any} */ (window), set = Storage.prototype.setItem;
        w.__refuseSetup = true;   // the year's "checked" marks are not kept while this is set
        Storage.prototype.setItem = function (k, v) { if (!(w.__refuseSetup && /_setup(_\d{4}_\d\d)?$/.test(String(k)))) set.call(this, k, v); };
    });
    await firstVisit(page);
    await page.locator('#setupConfirmBtn').focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('#setupBanner')).toBeVisible();
    await expect(page.locator('#setupSaveFeedback')).toHaveText(/^\u26A0 Not saved/);
    await expect(page.locator('#setupSaveFeedback'), 'not focused: the status line speaks it').not.toHaveAttribute('aria-live', 'off');
    await expect(page.locator('#setupConfirmBtn')).toBeFocused();
    // The device keeps them now: Save settings on the card, and the welcome's warning goes with the welcome.
    await page.evaluate(() => { /** @type {any} */ (window).__refuseSetup = false; });
    await page.locator('#saveSettingsBtn').click();
    await expect(page.locator('#setupBanner')).toBeHidden();
    await expect(page.locator('#setupSaveFeedback'), 'no stale "Not saved" over settings that saved').toBeEmpty();
});

test('paycalc welcome: saved but for the payslip\u2019s pension, it says what the card says — never "saved"', async ({ page }) => {
    await firstVisit(page);
    const key = `myb_pc_gmiller_p${await page.locator('#periodSelect').inputValue()}`;
    await page.evaluate((k) => {   // the Save's read of the payslip fails, so its pension cannot be patched
        const get = Storage.prototype.getItem;
        Storage.prototype.getItem = function (key) {
            if (key === k) { Storage.prototype.getItem = get; throw new DOMException('busy', 'UnknownError'); }
            return get.call(this, key);
        };
    }, key);
    await page.locator('#setupConfirmBtn').click();
    await expect(page.locator('#settingsSaveFeedback')).toHaveText(/pension figure couldn.t be updated/);
    const card = await page.locator('#settingsSaveFeedback').textContent();
    await expect(page.locator('#setupSaveFeedback')).toHaveText(String(card));
    await expect(page.locator('#setupSaveFeedback')).toHaveClass(/\bis-warn\b/);
    await expect(page.locator('#setupSaveFeedback'), 'the welcome has gone: focus on what happened').toBeFocused();
});

test('paycalc welcome: a payslip that could not be read is still in the scheme — the lock is not an opt-out', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-10-22T09:00:00Z'));
    await seedSession(page);
    await page.addInitScript(() => {
        localStorage.setItem('myb_pc_ns_migrated', '1');
        if (localStorage.getItem('__e2e_seeded') === null) {
            localStorage.setItem('__e2e_seeded', '1');
            localStorage.setItem('myb_pc_gmiller_p57', JSON.stringify({ satH: 3, satM: 0 }));
        }
        const get = Storage.prototype.getItem;
        let once = true;
        Storage.prototype.getItem = function (key) {
            if (once && key === 'myb_pc_gmiller_p57') { once = false; throw new DOMException('busy', 'UnknownError'); }
            return get.call(this, key);
        };
    });
    await page.goto('/paycalc.html?payday=2026-10-23');
    await expect(page.locator('#saveStatus')).toHaveText('\u26A0 We couldn\u2019t load this payslip \u2014 try again');
    await expect(page.locator('#pensionAmt'), 'premise: the unread lock').toBeDisabled();
    await expect(page.locator('#setupBanner')).toBeVisible();
    const lines = await welcome(page);
    expect(lines.pension.value, 'in the scheme, its figure unknown').toBe('Railways Pension Scheme');
});

test('paycalc welcome: settings that could not be read — no list, no button, no "change them", and it says why', async ({ page }) => {
    await page.clock.setFixedTime(DAY);
    await seedSession(page);
    await page.addInitScript(PT_QUIET);
    await page.addInitScript(() => {
        localStorage.setItem('myb_pc_gmiller_code', '1100L');
        const get = Storage.prototype.getItem;
        let once = true;
        Storage.prototype.getItem = function (key) {
            if (once && key === 'myb_pc_gmiller_code') { once = false; throw new DOMException('busy', 'UnknownError'); }
            return get.call(this, key);
        };
    });
    await page.goto('/paycalc.html');
    await expect(page.locator('#saveStatus')).toHaveText('\u26A0 We couldn\u2019t load your settings \u2014 try again');
    await expect(page.locator('#setupBanner')).toBeVisible();
    await expect(page.locator('#setupDefaults')).toBeHidden();
    expect(Object.keys(await welcome(page)), 'never a list over settings nobody read').toEqual([]);
    await expect(page.locator('#setupConfirmBtn')).toBeHidden();
    await expect(page.locator('#setupBannerBody')).toBeHidden();
    expect(await page.locator('#setupBannerLead').innerText(), '"…from these settings:" never ends on nothing').not.toContain('these settings');
    await expect(page.locator('#setupLeadUnread')).toBeVisible();
});

test('paycalc welcome: at 2\u00D7 text on a 375px phone it stacks — nothing runs off the screen or is cut', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await firstVisit(page);
    await setControl(page, 'studentLoan', 'plan2');
    await setControl(page, 'pgLoanCheck', true);
    await scaleText(page, 2);
    await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
    const m = await page.evaluate(() => {
        const vw = document.documentElement.clientWidth;
        const rights = [...document.querySelectorAll('#setupBanner *')].filter(e => /** @type {HTMLElement} */ (e).offsetParent)
            .map(e => { const r = document.createRange(); r.selectNodeContents(e);
                return Math.max(e.getBoundingClientRect().right, ...[...r.getClientRects()].map(x => x.right)); });
        const row = /** @type {HTMLElement} */ (document.querySelector('#setupDefaults .sd-row'));
        const dt = row.querySelector('dt')?.getBoundingClientRect(), dd = row.querySelector('.sd-value')?.getBoundingClientRect();
        return { vw, pageWidth: document.documentElement.scrollWidth, right: Math.round(Math.max(...rights)), stacked: !!dt && !!dd && dd.top >= dt.bottom - 1 };
    });
    expect(m.pageWidth, 'the page never scrolls sideways').toBeLessThanOrEqual(m.vw);
    expect(m.right, 'the welcome\u2019s words inside the screen').toBeLessThanOrEqual(m.vw);
    expect(m.stacked, 'each setting\u2019s name above its value').toBe(true);
    expect(await clippedText(page, '#setupBanner'), 'no words cut').toEqual([]);
});

// NOTHING MOVES AFTER THE TAP (23 Dec 2026): the card folded itself 2.5s after a save and the page jumped ~900px as a finger
// came down; and where the browser does not anchor the scroll (Safari — switched off here, so every engine is held to it),
// a first save slid its own "✓ Settings saved" off the top of the screen as the welcome above it went.
test('paycalc welcome: after a save nothing moves later, and Save settings keeps its place and its receipt in sight', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await firstVisit(page);
    await page.addStyleTag({ content: '* { overflow-anchor: none !important; }' });
    const save = page.locator('#saveSettingsBtn'), receipt = page.locator('#settingsSaveFeedback');
    const top = async (/** @type {import('@playwright/test').Locator} */ l) => (await l.boundingBox())?.y ?? NaN;
    await save.scrollIntoViewIfNeeded();
    await atRest(page);
    const before = await top(save);
    await save.click();
    await expect(page.locator('#setupBanner'), 'premise: what stood above it has gone').toBeHidden();
    await expect(receipt).toHaveText('\u2713 Settings saved');
    await atRest(page);
    expect(Math.abs(await top(save) - before), 'the button stays where it was pressed').toBeLessThanOrEqual(2);
    await expect(receipt).toBeInViewport({ ratio: 1 });
    const tab = await top(page.locator('#tyTab1'));
    await page.waitForTimeout(3000);   // past the 2.5s the old fold waited: an absence has no event to wait for
    expect(await top(page.locator('#tyTab1')), 'the page moved by itself after the save').toBe(tab);
    await page.locator('#periodSelect').selectOption({ index: 0 });
    await expect(receipt, 'the receipt was about the payslip left behind').toBeEmpty();
});

test('paycalc welcome: it returns for a tax year not yet checked', async ({ page }) => {
    await firstVisit(page);
    await page.locator('#setupConfirmBtn').click();
    await expect(page.locator('#setupBanner')).toBeHidden();
    await expect(page.locator('#settingsBody'), 'the card folds in the tap itself').not.toHaveClass(/open/, { timeout: 1000 });
    await expect(page.locator('#setupSaveFeedback')).not.toBeEmpty();
    await page.locator('#tyTab0').click();   // 2025/26, never checked
    await expect(page.locator('#setupBanner')).toBeVisible();
    await expect(page.locator('#setupBannerYear')).toHaveText(' for 2025/26');
    expect(Object.keys(await welcome(page))).toEqual(['grade', 'code', 'pension', 'loan']);
    await expect(page.locator('#setupSaveFeedback'), 'the receipt was about the payslip left behind').toBeEmpty();
    await page.locator('#tyTab1').click();
    await expect(page.locator('#setupBanner'), '2026/27 stays checked').toBeHidden();
});

test('paycalc welcome: a payslip worked under a role with no rates claims no grade and no pension figure', async ({ page }) => {
    const moved = await withInventedMember(page, { name: 'Q. Movedexample', rosterType: 'ces', role: 'Management', roleHistory: [{ role: 'CES', until: new Date(2026, 10, 21) }] });
    await firstVisit(page, moved, /payslip-unpriced/);   // premise: the payslip on screen cannot be priced
    await expect(page.locator('#setupBanner')).toBeVisible();
    const lines = await welcome(page);
    expect(lines.grade.value).toBe('No rates for your role on this payslip');
    expect(lines.grade.gloss).toBe('This calculator only has rates for CEA and CES.');
    expect(lines.pension.value, 'the scheme, never a figure').toBe('Railways Pension Scheme');
    expect(JSON.stringify(lines)).not.toMatch(/\u00A3/);
});

test('paycalc welcome: a role with no rates at all never sees it', async ({ page }) => {
    await firstVisit(page, DISPATCHER, /role-unsupported/);
    await expect(page.locator('#setupBanner')).toBeHidden();
    await expect(page.locator('#setupConfirmBtn')).toBeHidden();
});

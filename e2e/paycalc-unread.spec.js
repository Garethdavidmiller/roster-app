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
import { STEADY_CES, poundsOf, openInvented, calendarAnswered, savedPayslips } from './paycalc-helpers.js';
import { memberSlug } from '../paycalc-migrations.js';

const KEY = 'myb_pc_gmiller_p57';
const URL = '/paycalc.html?payday=2026-10-23';
const DAY = new Date('2026-10-22T09:00:00Z');
const SAVED = { satH: 3, satM: 0, actualNet: 1750 };
/** "Saved" as the line says it since the calendar's figures not saved are counted beside the member's own (owner's
 *  call 1; the Pay plan, Release 6): what these tests ask is that the payslip's entries are SAVED, or that nothing is —
 *  never which of the calendar's figures shown beside them are (e2e/paycalc-calendar-fill.spec.js asks that). */
const ENTRIES_SAVED = /^✓ Entries saved\b/;
const NOTHING_SAVED = /^\d+ figures? from your calendar (is|are) counted but not saved\b/;
const UNREAD = "⚠ We couldn’t load this payslip — try again";
const HPP_UNREAD = "⚠ We couldn’t load this payslip’s Holiday Pay Premium — try again";
/** The Year to Date figures' own words — never "this payslip", whose entries loaded (5 Dec 2026). */
const YTD_UNREAD = '⚠ We couldn’t load this tax year’s Year to Date figures — try again';

/**
 * Open the October payslip with `stored` in storage, the browser's `getItem` throwing for the first
 * read of each key in `failFirst` — before the page's own script runs, so the LOAD is what fails.
 * @param {import('@playwright/test').Page} page
 * @param {Record<string, string>} stored  key → raw value, seeded once per context
 * @param {string[]} failFirst
 * @param {{ url?: string, day?: Date, who?: string }} [at]  another payslip, on another day, or another member
 */
async function openOctober(page, stored, failFirst, { url = URL, day = DAY, who = undefined } = {}) {
    await page.clock.setFixedTime(day);
    await seedSession(page, who);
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
    await page.goto(url);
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
    await expect(page.locator('#unpricedPayslipNote')).toHaveText("No estimate until this payslip’s saved entries have loaded.");
    for (const sel of ['#summary', '#stickyTotal', '#ytdYearSoFar', '#payCheck', '#bdBtn']) {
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
    /** The opt-out tick, changed past the locked Settings card. @param {boolean} on */
    const optOut = (on) => page.locator('#pensionOptOutCheck').evaluate((el, v) => {
        /** @type {HTMLInputElement} */ (el).checked = v;
        el.dispatchEvent(new Event('change', { bubbles: true }));
    }, on);
    await optOut(true);   // a setting carried into the payslip
    await page.evaluate(() => window.dispatchEvent(new StorageEvent('storage', { key: null })));   // another tab's prompt
    const clear = page.locator('#clearBtn');   // and Clear, its lock taken off, taps through to the delete
    await clear.evaluate((b) => { /** @type {HTMLButtonElement} */ (b).disabled = false; });
    // The two taps ONE SECOND APART ON THE PAGE'S OWN CLOCK, however slow the runner: past the double-tap guard
    // (paycalc-clear-confirm.js rule 2). Paused, only `runFor` moves the page's timers and its `performance.now()`, as in
    // e2e/paycalc-saving.spec.js; the fixed day is put back after, for the rest of the test.
    await page.clock.pauseAt(new Date(DAY.getTime() + 60_000));
    await clear.click();
    await expect(clear).toHaveText(/Select again/);
    await page.clock.runFor(1000);
    await clear.click();
    // Read at once, not polled: the confirming tap disarms the button BEFORE the delete runs, so the idle label proves
    // the tap reached the delete. One swallowed by the guard would leave "Select again" up, and "untouched" below vacuous.
    expect(await clear.textContent(), 'the second tap confirmed the clear').toBe('Clear all entries');
    await page.clock.setFixedTime(DAY);   // timers run again, on the day the payslip was opened
    expect(await storedRaw(page), 'the stored figures are untouched').toBe(JSON.stringify(SAVED));
    // Nor does a re-price store what it worked out meanwhile: the premium the saved hours price is the
    // write gate's to refuse (paycalc-store.js) — the card has no guard of its own.
    expect(await page.evaluate(() => localStorage.getItem('myb_pc_gmiller_hpp_est_2026_27')), 'no premium stored while unread').toBeNull();
    await expect(status).toHaveText(UNREAD);
    await expect(page.locator('#netDisplay')).toHaveText('£–');
    await optOut(false);

    // Try again reads them: the member's own figures, the estimate, and "saved" — and still nothing written.
    // The opt-out above folded ~150px of the locked Settings card, and Safari corrects the scroll for that at its next layout —
    // the press itself, which then ended off the button (CI, 22 Dec 2026). Scrolled first, the page is still when it is pressed.
    await retry.evaluate(el => el.scrollIntoView({ block: 'center' }));
    await retry.click();
    await expect(page.locator('#satH')).toHaveValue('3');
    await expect(page.locator('#actualNetInput')).toHaveValue('1750');
    await expect(page.locator('#sunH'), 'the dispatched 5 is gone: the calendar’s suggestion, as on any load').not.toHaveValue('5');
    await expect(status).toHaveText(ENTRIES_SAVED);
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
    await expect(page.locator('#saveStatus')).toHaveText(NOTHING_SAVED);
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
    await expect(page.locator('#saveStatus')).toHaveText(NOTHING_SAVED);
    await expect(page.locator('#netDisplay')).toHaveText(/^£\d/);
    expect(await storedRaw(page), 'viewing saved nothing').toBeNull();
});

test('paycalc: Year to Date figures that could not be read withhold the estimate, and no Settings edit blanks them', async ({ page }) => {
    const pay = 'myb_pc_gmiller_ytd_pay_2026_27', tax = 'myb_pc_gmiller_ytd_tax_2026_27', src = 'myb_pc_gmiller_ytd_src_2026_27';
    await openOctober(page, { [KEY]: JSON.stringify(SAVED), [pay]: '21000', [tax]: '2845.20', [src]: '56' }, [pay]);
    // The Year to Date figures are named, never "this payslip", whose entries loaded (5 Dec 2026).
    await expect(page.locator('#saveStatus')).toHaveText(YTD_UNREAD);
    await expect(page.locator('#netDisplay')).toHaveText('£–');
    await expect(page.locator('#unpricedPayslipNote')).toHaveText("No estimate until this tax year’s Year to Date figures have loaded.");
    await expect(page.locator('#ytdPay')).toBeDisabled();
    await expect(page.locator('#ytdTax')).toBeDisabled();
    // Any Settings edit writes the two boxes — never their unread blank over the stored figures. The card
    // is locked while they are unread; this one reaches it past the lock.
    expect(await page.locator('#settingsBody').evaluate((el) => /** @type {HTMLElement} */ (el).inert)).toBe(true);
    await page.locator('#taxCode').evaluate((el) => { /** @type {HTMLInputElement} */ (el).value = '1257L'; el.dispatchEvent(new Event('input', { bubbles: true })); });
    const held = await page.evaluate((ks) => ks.map((k) => localStorage.getItem(k)), [pay, tax, src]);
    expect(held, 'the Year to Date figures and their payslip are untouched').toEqual(['21000', '2845.20', '56']);

    await page.locator('#saveRetryBtn').click();
    await expect(page.locator('#ytdPay')).toHaveValue('21000');
    await expect(page.locator('#ytdPay')).toBeEnabled();
    await expect(page.locator('#netDisplay')).toHaveText(/^£\d/);
    await expect(page.locator('#saveStatus')).toHaveText(ENTRIES_SAVED);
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

test('paycalc: Save in Settings over a payslip the device will not keep says so, never "Settings saved"; kept, the next Save says that', async ({ page }) => {
    await openOctober(page, { [KEY]: JSON.stringify(SAVED) }, []);
    await expect(page.locator('#saveSettingsBtn')).toBeVisible();
    await page.evaluate((k) => {
        const w = /** @type {any} */ (window), set = Storage.prototype.setItem;
        w.__refuse = true;
        Storage.prototype.setItem = function (key, v) { if (w.__refuse && key === k) throw new DOMException('full', 'QuotaExceededError'); set.call(this, key, v); };
    }, KEY);
    await page.locator('#pensionAmt').fill('120');
    await page.locator('#saveSettingsBtn').click();
    await expect(page.locator('#settingsSaveFeedback')).toHaveText(/this payslip.s figures couldn.t be saved on this device/);
    // …said as a WARNING (the app's one receipt): this line was once drawn in the success green.
    await expect(page.locator('#settingsSaveFeedback')).toHaveClass(/\bis-warn\b/);
    await expect(page.locator('#settingsSaveFeedback')).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    expect(await storedRaw(page)).toBe(JSON.stringify(SAVED));
    await page.evaluate(() => { /** @type {any} */ (window).__refuse = false; });
    await page.locator('#saveSettingsBtn').click();
    await expect(page.locator('#settingsSaveFeedback')).toHaveText('✓ Settings saved');
    expect(JSON.parse(await storedRaw(page) ?? '{}').pension).toBe(120);
});

test('paycalc: a status read that fails after a save that read back says what was saved, never "No entries saved"', async ({ page }) => {
    await openOctober(page, { [KEY]: JSON.stringify(SAVED) }, []);
    await expect(page.locator('#saveStatus')).toHaveText(ENTRIES_SAVED);
    // The save's read, its read-back and the calendar snapshot's work; every read the STATUS LINE makes during the edit
    // fails. Since Release 6 the line is painted twice an edit — after the save, and again at the end of calculate(),
    // which re-reads — so failing only the first left the second to paint over it and this test stood guard over
    // nothing (review of Release 6). Its reads are told by the function on the stack (`_paintSaveStatus`).
    await page.evaluate((k) => {
        const get = Storage.prototype.getItem;
        /** @type {any} */ (window).__refused = 0;
        Storage.prototype.getItem = function (key) {
            if (key === k && /_paintSaveStatus/.test(new Error().stack ?? '')) { /** @type {any} */ (window).__refused++; throw new DOMException('busy', 'UnknownError'); }
            return get.call(this, key);
        };
        /** @type {any} */ (window).__getItem = get;
    }, KEY);
    await page.locator('#sunH').fill('2');
    await expect.poll(async () => JSON.parse(await storedRaw(page) ?? 'null')?.sunH).toBe(2);
    await expect(page.locator('#saveStatus')).toHaveText('✓ Entries saved for this payslip');
    // Told by a function's NAME, so one renamed would refuse nothing and leave this passing for ever.
    expect(await page.evaluate(() => /** @type {any} */ (window).__refused), 'premise: the status line’s reads were refused').toBeGreaterThan(0);
    await page.evaluate(() => { Storage.prototype.getItem = /** @type {any} */ (window).__getItem; });
});

// …AND A REFUSED READ OF THE CALENDAR FIGURES' OWN CLAIMS NOTHING (review of Release 6). The derivation behind the dashed
// edge and the save line's count reads the payslip too; refused, it read as "nothing saved", and every gold box —
// each one saved by the Fill — was counted: "✓ Entries saved, except 3 figures…" over a payslip holding them all.
test('paycalc: a refused read of the calendar figures counts nothing as unsaved, and paints no new edge', async ({ page }) => {
    await openOctober(page, { [KEY]: JSON.stringify(SAVED) }, []);
    await expect(page.locator('#rosterStateBadge')).toContainText('Includes recorded changes', { timeout: 10000 });
    await page.locator('#fillFromRosterBtn').click();   // every calendar figure gold AND saved
    await expect(page.locator('#saveStatus')).toHaveText('✓ Entries saved for this payslip');
    expect(await page.locator('#hoursCard input.roster-suggested').count(), 'premise: gold figures on screen').toBeGreaterThan(0);
    await page.evaluate((k) => {   // every read the derivation makes fails from here
        const get = Storage.prototype.getItem;
        const refused = /** @type {any} */ (window).__refused = { markUnsavedCalendarFigures: 0, unsavedCalendarCats: 0 };
        Storage.prototype.getItem = function (key) {
            const by = key === k ? (new Error().stack ?? '').match(/markUnsavedCalendarFigures|unsavedCalendarCats/)?.[0] : null;
            if (by) { refused[by]++; throw new DOMException('busy', 'UnknownError'); }
            return get.call(this, key);
        };
    }, KEY);
    await page.locator('#otH').fill('1');
    await expect.poll(async () => JSON.parse(await storedRaw(page) ?? 'null')?.otH).toBe(1);
    await expect(page.locator('#saveStatus')).toHaveText('✓ Entries saved for this payslip');
    await expect(page.locator('#hoursCard input.roster-unsaved')).toHaveCount(0);
    await expect(page.locator('#rosterRows .roster-row--unsaved')).toHaveCount(0);
    // Told by name, as above: both readers must have been refused, or this proves nothing about the one that was not.
    const refused = await page.evaluate(() => /** @type {any} */ (window).__refused);
    for (const [by, n] of Object.entries(refused)) expect(n, `premise: ${by}’s read was refused`).toBeGreaterThan(0);
});

test('paycalc: switching to a payslip whose read fails is the same: said, no estimate, nothing written, and Try again', async ({ page }) => {
    const sept = 'myb_pc_gmiller_p56';
    await openOctober(page, { [KEY]: JSON.stringify(SAVED), [sept]: JSON.stringify({ satH: 4, satM: 0 }) }, []);
    await expect(page.locator('#saveStatus')).toHaveText(ENTRIES_SAVED);
    await expect(page.locator('#payCheck'), 'premise: October’s check is on the page').toBeVisible();
    // The next read of September's payslip fails, and the press is made in the same turn: with a turn between them, a
    // reading of the year so far could take the one refusal first (seen once on a busy machine, 25 Dec 2026).
    await page.evaluate((k) => {
        const get = Storage.prototype.getItem;
        Storage.prototype.getItem = function (key) {
            if (key === k) { Storage.prototype.getItem = get; throw new DOMException('busy', 'UnknownError'); }
            return get.call(this, key);
        };
        document.getElementById('prevBtn')?.click();
    }, sept);
    await expect(page.locator('#saveStatus')).toHaveText(UNREAD);
    await expect(page.locator('#netDisplay')).toHaveText('£–');
    await expect(page.locator('#payCheck'), 'October’s figures are never offered to check September by').toBeHidden();
    await expect(page.locator('#satH')).toHaveValue('');
    await page.locator('#saveRetryBtn').click();
    await expect(page.locator('#satH')).toHaveValue('4');
    await expect(page.locator('#netDisplay')).toHaveText(/^£\d/);
    expect(await page.evaluate((k) => localStorage.getItem(k), sept)).toBe(JSON.stringify({ satH: 4, satM: 0 }));
});

// ── THE SETTINGS (paycalc-settings.js → loadSettings, paycalc-grade-setting.js → loadGradeSetting) ────
// An edit in Settings saved every setting, so a refused read that painted the page's default — 1257L,
// the roster's grade, in the pension scheme — priced the payslip on it, and the next edit stored it.

const SETTINGS_UNREAD = "⚠ We couldn’t load your settings — try again";
const CODE = 'myb_pc_gmiller_code', GRADE = 'myb_pc_gmiller_grade', GRADE_FROM = 'myb_pc_gmiller_grade_from';
const TIMELINE = 'myb_pc_gmiller_pension_timeline';

/** Every key's raw value, read without the page's help. @param {import('@playwright/test').Page} page @param {string[]} keys */
const held = (page, keys) => page.evaluate((ks) => ks.map((k) => localStorage.getItem(k)), keys);

test('paycalc: settings that could not be read say so, price nothing, and no Settings edit writes the defaults over them', async ({ page }) => {
    const errors = collectFatalErrors(page);
    const stored = { [KEY]: JSON.stringify(SAVED), [CODE]: '1100L', [GRADE]: 'cea', [GRADE_FROM]: '50',
        [TIMELINE]: JSON.stringify([{ from: 55, out: true }]) };
    await openOctober(page, stored, [CODE]);
    const before = await held(page, [CODE, GRADE, GRADE_FROM, TIMELINE]);
    await expect(page.locator('#saveStatus')).toHaveText(SETTINGS_UNREAD);
    await expect(page.locator('#netDisplay')).toHaveText('£–');
    await expect(page.locator('#unpricedPayslipNote')).toHaveText('No estimate until your settings have loaded.');
    await expect(page.locator('#taxCode'), 'never 1257L posing as theirs').toHaveValue('');
    expect(await page.locator('#settingsBody').evaluate((el) => /** @type {HTMLElement} */ (el).inert)).toBe(true);
    // Every Settings writer, reached past the lock: none writes.
    await page.locator('#taxCode').evaluate((el) => { /** @type {HTMLInputElement} */ (el).value = '1257L'; el.dispatchEvent(new Event('input', { bubbles: true })); });
    await page.locator('#pensionOptOutCheck').evaluate((el) => { /** @type {HTMLInputElement} */ (el).checked = false; el.dispatchEvent(new Event('change', { bubbles: true })); });
    await page.locator('#gradeSelect').evaluate((el) => { /** @type {HTMLSelectElement} */ (el).value = 'roster'; el.dispatchEvent(new Event('change', { bubbles: true })); });
    expect(await held(page, [CODE, GRADE, GRADE_FROM, TIMELINE]), 'the stored settings are untouched').toEqual(before);
    expect(await storedRaw(page)).toBe(JSON.stringify(SAVED));

    await page.locator('#saveRetryBtn').click();
    await expect(page.locator('#taxCode')).toHaveValue('1100L');
    await expect(page.locator('#pensionOptOutCheck')).toBeChecked();
    await expect(page.locator('#gradeSelectTrigger'), 'the grade’s picker repaints, not the default').toContainText('CEA');
    await expect(page.locator('#saveStatus')).toHaveText(ENTRIES_SAVED);
    await expect(page.locator('#netDisplay')).toHaveText(/^£\d/);
    expect(await page.locator('#settingsBody').evaluate((el) => /** @type {HTMLElement} */ (el).inert)).toBe(false);
    expect(await held(page, [CODE, GRADE, GRADE_FROM, TIMELINE]), 'and loading them wrote nothing').toEqual(before);
    expect(errors).toHaveLength(0);
});

// Each conversion a load runs, over a read that failed: a grade with a date read as one without (the
// grade's), and an opt-out timeline read as none beside the retired flag (the pension's).
for (const [what, fail] of /** @type {const} */ ([['a grade', GRADE_FROM], ['an opt-out', TIMELINE]])) {
    test(`paycalc: ${what} that could not be read is not converted, and the page says so`, async ({ page }) => {
        const stored = { [KEY]: JSON.stringify(SAVED), [GRADE]: 'ces', [GRADE_FROM]: '50',
            [TIMELINE]: JSON.stringify([{ from: 55, out: true }]), myb_pc_gmiller_pension_optout: '1' };
        await openOctober(page, stored, [fail]);
        await expect(page.locator('#periodBadge')).toHaveText('P32');   // the page has loaded
        expect(await held(page, [GRADE, GRADE_FROM, TIMELINE]), 'nothing converted over the unread value')
            .toEqual(['ces', '50', JSON.stringify([{ from: 55, out: true }])]);
        await expect(page.locator('#saveStatus')).toHaveText(SETTINGS_UNREAD);
        await expect(page.locator('#netDisplay')).toHaveText('£–');
        await page.locator('#saveRetryBtn').click();
        await expect(page.locator('#saveStatus')).toHaveText(ENTRIES_SAVED);
        await expect(page.locator('#gradeSelectTrigger')).toContainText('CES');
        expect(await held(page, [GRADE, GRADE_FROM, TIMELINE])).toEqual(['ces', '50', JSON.stringify([{ from: 55, out: true }])]);
    });
}

// ── WHAT A TOTAL SAYS ABOUT A PAYSLIP IT COULD NOT READ (paycalc-unread.js → skippedAdvice) ───────────

test('paycalc: a total that could not read a payslip says to open it to load it again — never to re-enter intact hours', async ({ page }) => {
    const july = 'myb_pc_gmiller_p53';   // paid 3 Jul: inside the back-pay award's months too
    await openOctober(page, { [KEY]: JSON.stringify(SAVED), [july]: JSON.stringify({ satH: 4, satM: 0 }) }, []);
    await page.evaluate((k) => {   // July's reads keep failing; the payslip on screen is October's
        const get = Storage.prototype.getItem;
        Storage.prototype.getItem = function (key) { if (key === k) throw new DOMException('busy', 'UnknownError'); return get.call(this, key); };
    }, july);
    await page.locator('#sunH').fill('2');   // re-prices the year so far, the premium and back pay
    // October's payslip is not paid yet, so the year so far has nothing it could read to total.
    await expect(page.locator('#ytdYearSoFar')).toContainText(
        "Couldn’t read 1 saved payslip (3 Jul), so there is nothing to total yet — open that payslip above to load it again.");
    // 2026/27's premium is the block after the lead (2025/26's, paid next January): its own basis says it.
    await expect(page.locator('#hppNextBasis')).toContainText("Couldn’t read 1 saved payslip (3 Jul), so this may be too low — open that payslip above to load it again.");
    await expect(page.locator('#backPayNotice')).toContainText('so this total may be too low. Open that payslip on the calculator to load it again, then check again.');
    for (const sel of ['#ytdYearSoFar', '#hppNextBasis', '#backPayNotice']) await expect(page.locator(sel)).not.toContainText('enter the hours again');
});

test('paycalc: a damaged saved payslip still says to enter its hours again', async ({ page }) => {
    await openOctober(page, { [KEY]: JSON.stringify(SAVED), myb_pc_gmiller_p56: 'not json{' }, []);
    await expect(page.locator('#hppNextBasis')).toContainText("Couldn’t read 1 saved payslip (25 Sep), so this may be too low — open that payslip above and enter the hours again.");
    await expect(page.locator('#ytdYearSoFar')).toContainText(
        "Couldn’t read 1 saved payslip (25 Sep), so there is nothing to total yet — open that payslip above and enter the hours again.");
});

// The one-time conversion of a member set up before each tax year was confirmed on its own: a refused
// read of a year's flag read as "no year confirmed", so every year was marked confirmed — and the
// "New tax year" banner a year not yet checked owes the member never came.
test('paycalc: a tax year\'s confirmed flag that could not be read marks no other year confirmed', async ({ page }) => {
    const y26 = 'myb_pc_gmiller_setup_2026_27';
    await openOctober(page, { [KEY]: JSON.stringify(SAVED), myb_pc_gmiller_setup: '1', [y26]: '1' }, [y26]);
    await expect(page.locator('#saveStatus')).toHaveText(ENTRIES_SAVED);
    expect(await held(page, ['myb_pc_gmiller_setup_2025_26', 'myb_pc_gmiller_setup_years_migrated'])).toEqual([null, null]);
});

// ── WHILE ANYTHING IS UNREAD, NOTHING ELSE WRITES (paycalc-unread.js rule 4) ───────────────────────
// Each writer below sat outside the lock: a Settings Save that patched the payslip's pension from a box
// holding the DEFAULT, the Holiday Pay Premium card deleting a figure because the Year to Date box it
// reads was blank, and the Year to Date card's "From which payslip?" storing a source from a list of
// another tax year's payslips.

/** The NEXT read of `key` fails, once. @param {import('@playwright/test').Page} page @param {string} key */
const failNextRead = async (page, key) => { await calendarAnswered(page); await page.evaluate((k) => {
    const get = Storage.prototype.getItem;
    Storage.prototype.getItem = function (x) {
        if (x === k) { Storage.prototype.getItem = get; throw new DOMException('busy', 'UnknownError'); }
        return get.call(this, x);
    };
}, key); };
const NOT_SAVED_PAYSLIP = '⚠ Not saved — this payslip couldn’t be loaded. Select Try again first.';
const NOT_SAVED_SETTINGS = '⚠ Not saved — your settings couldn’t be loaded. Select Try again first.';

test('paycalc: Save settings over a payslip that could not be read leaves its pension alone, and says so', async ({ page }) => {
    const mine = JSON.stringify({ otH: 4, otM: 0, pension: 200 });
    await openOctober(page, { [KEY]: mine }, [KEY]);   // a new member: the Settings card opens by itself
    await expect(page.locator('#saveStatus')).toHaveText(UNREAD);
    expect(await page.locator('#settingsBody').evaluate((el) => /** @type {HTMLElement} */ (el).inert),
        'the Settings card is locked while the payslip is unread').toBe(true);
    // Save, reached past the lock: the pension box holds the default painted over the empty form.
    await page.locator('#saveSettingsBtn').evaluate((b) => /** @type {HTMLButtonElement} */ (b).click());
    await expect(page.locator('#settingsSaveFeedback')).toHaveText(NOT_SAVED_PAYSLIP);
    expect(await storedRaw(page), 'the member’s £200 is untouched').toBe(mine);
    expect(await page.evaluate(() => localStorage.getItem('myb_pc_gmiller_setup_2026_27')), 'nor is the year marked checked').toBeNull();

    await page.locator('#saveRetryBtn').click();
    await expect(page.locator('#pensionAmt')).toHaveValue('200.00');
    expect(await page.locator('#settingsBody').evaluate((el) => /** @type {HTMLElement} */ (el).inert)).toBe(false);
    await page.locator('#saveSettingsBtn').click();
    await expect(page.locator('#settingsSaveFeedback')).toHaveText('✓ Settings saved');
    await expect(page.locator('#settingsSaveFeedback'), 'a success, after the warnings before it').toHaveClass(/\bis-ok\b/);
    await expect(page.locator('#settingsSaveFeedback')).not.toHaveClass(/\bis-warn\b/);
    expect(JSON.parse(await storedRaw(page) ?? 'null')).toMatchObject({ otH: 4, pension: 200 });
});

test('paycalc: settings unread behind an unread payslip lock the Settings card too, and an edit that reaches it says "Not saved"', async ({ page }) => {
    await openOctober(page, { [KEY]: JSON.stringify(SAVED), [CODE]: '1100L' }, [KEY, CODE]);
    await expect(page.locator('#saveStatus')).toHaveText(UNREAD);
    expect(await page.locator('#settingsBody').evaluate((el) => /** @type {HTMLElement} */ (el).inert)).toBe(true);
    await page.locator('#taxCode').evaluate((el) => { /** @type {HTMLInputElement} */ (el).value = '1257L'; el.dispatchEvent(new Event('input', { bubbles: true })); });
    await expect(page.locator('#settingsSaveFeedback'), 'never a silent drop').toHaveText(NOT_SAVED_SETTINGS);
    expect(await held(page, [CODE])).toEqual(['1100L']);
    await page.locator('#saveRetryBtn').click();
    await expect(page.locator('#taxCode')).toHaveValue('1100L');
    await expect(page.locator('#saveStatus')).toHaveText(ENTRIES_SAVED);
    await expect(page.locator('#settingsSaveFeedback'), 'the line goes once a read has worked').toHaveText('');
});

test('paycalc: Year to Date figures that could not be read never delete the Holiday Pay Premium worked out from them', async ({ page }) => {
    const pay = 'myb_pc_gmiller_ytd_pay_2026_27', est = 'myb_pc_gmiller_hpp_est_2026_27';
    await openOctober(page, { [KEY]: JSON.stringify(SAVED), [pay]: '30000', myb_pc_gmiller_ytd_tax_2026_27: '4200.00',
        myb_pc_gmiller_ytd_src_2026_27: '56', myb_pc_gmiller_hpp_mode_2026_27: JSON.stringify({ mode: 'ytd', exact: '' }), [est]: '150.00' }, [pay]);
    await expect(page.locator('#saveStatus')).toHaveText(YTD_UNREAD);
    await expect(page.locator('#hppNextModeYtd'), '2026/27’s own choice, in its own block').toBeChecked();
    await expect(page.locator('#hppNextAmount')).toHaveText('Not estimated yet');
    await expect(page.locator('#hppNextBasis'), 'never "fill in the card" over figures it holds — and the year named (C10)').toHaveText('No estimate until your 2026/27 Year to Date figures have loaded.');
    expect(await page.evaluate((k) => localStorage.getItem(k), est), 'the stored premium is kept').toBe('150.00');
    await page.locator('#saveRetryBtn').click();
    await expect(page.locator('#hppNextBasis')).toContainText('Rough estimate from your Year to Date pay');
});

test('paycalc: while a payslip is unread, the premium card\'s own figures are deleted by nothing — this year\'s or last year\'s', async ({ page }) => {
    // "Enter the figure yourself" with an empty box deletes the stored premium, this year's (calcHPP) and
    // last year's (its block) alike — rightly, once the page has read what it holds. Neither has a guard
    // of its own: the write gate (paycalc-store.js) refuses both while anything is unread.
    const est = 'myb_pc_gmiller_hpp_est_2026_27', prior = 'myb_pc_gmiller_hpp_est_2025_26';
    const exact = JSON.stringify({ mode: 'exact', exact: '' });
    await openOctober(page, { [KEY]: JSON.stringify(SAVED), myb_pc_gmiller_hpp_mode_2026_27: exact, [est]: '250.00',
        myb_pc_gmiller_hpp_mode_2025_26: exact, [prior]: '300.00' }, [KEY]);
    await expect(page.locator('#saveStatus')).toHaveText(UNREAD);
    await expect(page.locator('#hppModeExact')).toBeChecked();
    expect(await held(page, [est, prior]), 'both premiums are kept while unread').toEqual(['250.00', '300.00']);
    await page.locator('#saveRetryBtn').click();
    await expect(page.locator('#saveStatus')).toHaveText(ENTRIES_SAVED);
    await expect.poll(() => held(page, [est, prior]), 'and once read, the same writers do what they are for').toEqual([null, null]);
});

test('paycalc: while a payslip is unread, the premium worked out from Year to Date pay is not stored over the one on record', async ({ page }) => {
    const est = 'myb_pc_gmiller_hpp_est_2026_27';
    await openOctober(page, { [KEY]: JSON.stringify(SAVED), myb_pc_gmiller_ytd_pay_2026_27: '30000', myb_pc_gmiller_ytd_tax_2026_27: '4200.00',
        myb_pc_gmiller_ytd_src_2026_27: '56', myb_pc_gmiller_hpp_mode_2026_27: JSON.stringify({ mode: 'ytd', exact: '' }), [est]: '150.00' }, [KEY]);
    await expect(page.locator('#saveStatus')).toHaveText(UNREAD);
    await expect(page.locator('#hppNextModeYtd')).toBeChecked();
    expect(await held(page, [est]), 'the stored premium is kept while unread').toEqual(['150.00']);
    await page.locator('#saveRetryBtn').click();
    await expect(page.locator('#hppNextBasis')).toContainText('Rough estimate from your Year to Date pay');
    // Once read, the figure the card shows is the one stored — never merely "not £150.00" (test audit, 21 Dec 2026).
    const shown = poundsOf(await page.locator('#hppNextAmount').textContent());
    expect(shown, 'premise: a rough estimate of its own').not.toBe(150);
    await expect.poll(async () => (await held(page, [est]))[0], 'and once read, the figure on the card is stored').toBe(shown.toFixed(2));
});

// ── EVERY CONTROL WHOSE WRITE THE GATE WOULD REFUSE IS LOCKED (paycalc-unread.js → paintUnread) ─────────
// The write gate (paycalc-store.js) refuses in silence; an edit on a card left open would vanish with
// nothing to say so. So the premium and back-pay cards, the money banners' ticks and the year's fill are
// locked as the hours card is — at full contrast — and released exactly, on Try again.

/** Whether each lockable control is locked now. @param {import('@playwright/test').Page} page */
const moneyLocks = (page) => page.evaluate(() => {
    const el = (/** @type {string} */ id) => /** @type {any} */ (document.getElementById(id));
    return { hpp: el('hppCardBody').inert, bp: el('backPayBody').inert, hppTick: el('hppBannerTick').disabled, bpTick: el('bpBannerTick').disabled };
});

test('paycalc: while a payslip is unread the premium and back-pay cards and the banner ticks are locked, and Try again releases them', async ({ page }) => {
    await openOctober(page, { [KEY]: JSON.stringify(SAVED) }, [KEY]);
    await expect(page.locator('#saveStatus')).toHaveText(UNREAD);
    expect(await moneyLocks(page)).toEqual({ hpp: true, bp: true, hppTick: true, bpTick: true });
    await page.locator('#hppCardToggle').click();
    await expect(page.locator('#hppModeExact')).toBeVisible();
    expect(await page.locator('#hppModeExact').evaluate((el) => { /** @type {HTMLElement} */ (el).focus(); return document.activeElement === el; }),
        'nothing on the premium card takes focus').toBe(false);
    expect(await page.locator('#hppCardBody').evaluate((el) => getComputedStyle(el).opacity), 'locked at full contrast, never faded').toBe('1');

    await page.locator('#saveRetryBtn').click();
    await expect(page.locator('#saveStatus')).toHaveText(ENTRIES_SAVED);
    expect(await moneyLocks(page)).toEqual({ hpp: false, bp: false, hppTick: false, bpTick: false });
    await page.locator('#hppModeExact').check();   // and the card writes again — for the LEAD block's year, 2025/26
    await expect.poll(async () => JSON.parse((await held(page, ['myb_pc_gmiller_hpp_mode_2025_26']))[0] ?? 'null')?.mode).toBe('exact');
    expect(await held(page, ['myb_pc_gmiller_hpp_mode_2026_27']), 'the other year’s choice is untouched').toEqual([null]);
});

test('paycalc: the year\'s "Fill these from your calendar" is disabled while a payslip is unread, and comes back with Try again', async ({ page }) => {
    const sept = 'myb_pc_gmiller_p56';
    await openOctober(page, { [KEY]: JSON.stringify(SAVED), [sept]: JSON.stringify({ satH: 4, satM: 0 }) }, [],
        { url: '/paycalc.html?payday=2026-09-25', day: new Date('2026-10-22T09:00:00Z') });
    const fill = page.locator('#fillYearBtn');
    await expect(fill).toBeEnabled();
    await failNextRead(page, KEY);
    await page.locator('#nextBtn').click();   // October, whose read fails
    await expect(page.locator('#saveStatus')).toHaveText(UNREAD);
    await expect(fill).toBeDisabled();
    await page.locator('#saveRetryBtn').click();
    await expect(page.locator('#saveStatus')).toHaveText(ENTRIES_SAVED);
    await expect(fill).toBeEnabled();
});

test('paycalc: Year to Date figures that could not be read lock the whole card, and its list is this tax year\'s', async ({ page }) => {
    const pay = 'myb_pc_gmiller_ytd_pay_2026_27', src = 'myb_pc_gmiller_ytd_src_2026_27';
    await openOctober(page, { [pay]: '1800', myb_pc_gmiller_ytd_tax_2026_27: '150', [src]: '50' }, [],
        { url: '/paycalc.html?payday=2026-03-13' });   // last year's last payslip: its list is last year's
    await expect(page.locator('#ytdSrcSelect option[value="49"]')).toBeAttached();
    await failNextRead(page, pay);
    await page.locator('#nextBtn').click();   // 10 Apr 2026, this year's first
    await expect(page.locator('#saveStatus')).toHaveText(YTD_UNREAD);   // the Year to Date figures are what failed
    const sel = page.locator('#ytdSrcSelect');
    await expect(sel).toBeDisabled();
    const values = await sel.evaluate((s) => [.../** @type {HTMLSelectElement} */ (s).options].map((o) => o.value).filter(Boolean).map(Number));
    expect(values.length, 'a list is built').toBeGreaterThan(0);
    expect(values.every((n) => n >= 50), `only 2026/27's payslips: ${values}`).toBe(true);
    await sel.evaluate((s) => { /** @type {HTMLSelectElement} */ (s).value = ''; s.dispatchEvent(new Event('change', { bubbles: true })); });
    expect(await held(page, [src]), 'a pick past the lock stores nothing').toEqual(['50']);
});

test('paycalc: with the settings unread, the Year to Date card is locked and typing past it stamps no source', async ({ page }) => {
    const pay = 'myb_pc_gmiller_ytd_pay_2026_27', src = 'myb_pc_gmiller_ytd_src_2026_27';
    await openOctober(page, { [KEY]: JSON.stringify(SAVED), [CODE]: '1100L' }, [CODE]);
    await expect(page.locator('#saveStatus')).toHaveText(SETTINGS_UNREAD);
    await expect(page.locator('#ytdPay')).toBeDisabled();
    await expect(page.locator('#ytdTax')).toBeDisabled();
    await expect(page.locator('#ytdSrcSelect')).toBeDisabled();
    await page.locator('#ytdPay').evaluate((el) => { /** @type {HTMLInputElement} */ (el).value = '21000'; el.dispatchEvent(new Event('input', { bubbles: true })); });
    expect(await held(page, [pay, src]), 'no figure, and no payslip for figures never stored').toEqual([null, null]);
    await page.locator('#saveRetryBtn').click();
    await expect(page.locator('#ytdPay')).toBeEnabled();
    await expect(page.locator('#ytdSrcSelect')).toBeEnabled();
});

test('paycalc: a January payslip whose Holiday Pay Premium could not be read shows no estimate, and Try again prices it', async ({ page }) => {
    const actual = 'myb_pc_gmiller_hpp_actual_2025_26';
    await page.addInitScript((k) => {   // every read of the confirmed premium fails until the test lets it
        const get = Storage.prototype.getItem;
        /** @type {any} */ (window).__failing = true;
        Storage.prototype.getItem = function (x) {
            if (x === k && /** @type {any} */ (window).__failing) throw new DOMException('busy', 'UnknownError');
            return get.call(this, x);
        };
    }, actual);
    await openOctober(page, { myb_pc_gmiller_hpp_est_2025_26: '1700.00', myb_pc_gmiller_hpp_inc_2025_26: '1', [actual]: '1843.01' }, [],
        { url: '/paycalc.html?payday=2027-01-15', day: new Date('2027-01-16T10:00:00Z') });
    await expect(page.locator('#saveStatus')).toHaveText("⚠ We couldn’t load this payslip’s Holiday Pay Premium — try again");
    await expect(page.locator('#netDisplay'), 'never priced on the estimate in its place').toHaveText('£–');
    await expect(page.locator('#unpricedPayslipNote')).toHaveText("No estimate until this payslip’s Holiday Pay Premium has loaded.");
    // The confirm box shows blank, as its read failed: locked, and a change that reaches it deletes nothing.
    await page.locator('#hppCardToggle').click();
    await expect(page.locator('#priorHppActualInput')).toBeDisabled();
    await page.locator('#priorHppActualInput').evaluate((el) => { /** @type {HTMLInputElement} */ (el).value = ''; el.dispatchEvent(new Event('change', { bubbles: true })); });
    expect(await page.evaluate((k) => { /** @type {any} */ (window).__failing = false; return localStorage.getItem(k); }, actual)).toBe('1843.01');
    await page.locator('#saveRetryBtn').click();
    await expect(page.locator('#hppBannerText')).toContainText('Includes Holiday Pay Premium of £1,843.01');
    await expect(page.locator('#netDisplay')).toHaveText(/^£\d/);
});

test('paycalc: a January payslip whose premium ESTIMATE could not be read prices nothing and stores no other estimate over it', async ({ page }) => {
    const est = 'myb_pc_gmiller_hpp_est_2025_26';
    await page.addInitScript((k) => {
        const get = Storage.prototype.getItem;
        /** @type {any} */ (window).__failing = true;
        Storage.prototype.getItem = function (x) {
            if (x === k && /** @type {any} */ (window).__failing) throw new DOMException('busy', 'UnknownError');
            return get.call(this, x);
        };
    }, est);
    // The card's own figure, typed as £1,700, is NOT the one stored, so a write over the unread one would show (it was the same £1,700 until 1 Jan 2027, and could not).
    await openOctober(page, { [est]: '1650.00', myb_pc_gmiller_hpp_inc_2025_26: '1', myb_pc_gmiller_hpp_mode_2025_26: JSON.stringify({ mode: 'exact', exact: '1700' }),
        myb_pc_gmiller_actuals: JSON.stringify({ '2025-11-21': { varPay: 500 } }) }, [],
        { url: '/paycalc.html?payday=2027-01-15', day: new Date('2027-01-16T10:00:00Z') });
    await expect(page.locator('#saveStatus')).toHaveText("⚠ We couldn’t load this payslip’s Holiday Pay Premium — try again");
    await expect(page.locator('#netDisplay'), 'never priced with no premium in its place').toHaveText('£–');
    expect(await page.evaluate((k) => { /** @type {any} */ (window).__failing = false; return localStorage.getItem(k); }, est),
        'the stored estimate is kept').toBe('1650.00');
    await page.locator('#saveRetryBtn').click();
    await expect(page.locator('#hppBannerText'), 'once read, the figure they typed').toContainText('Includes estimated Holiday Pay Premium of £1,700.00');
});

test('paycalc: a premium read that fails while re-pricing, not at the load, is the same: said, no estimate, and Try again', async ({ page }) => {
    const inc = 'myb_pc_gmiller_hpp_inc_2025_26';
    await openOctober(page, { myb_pc_gmiller_hpp_est_2025_26: '1700.00', [inc]: '1', myb_pc_gmiller_hpp_mode_2025_26: JSON.stringify({ mode: 'exact', exact: '1700' }) }, [],
        { url: '/paycalc.html?payday=2027-01-15', day: new Date('2027-01-16T10:00:00Z') });
    await expect(page.locator('#hppBannerText')).toContainText('Includes estimated Holiday Pay Premium of £1,700.00');
    await calendarAnswered(page);
    await page.evaluate((k) => {   // the re-price reads the tick twice — before the premium card, then for the take-home — and the second fails
        const get = Storage.prototype.getItem;
        let n = 0;
        Storage.prototype.getItem = function (x) {
            if (x === k && ++n === 2) { Storage.prototype.getItem = get; throw new DOMException('busy', 'UnknownError'); }
            return get.call(this, x);
        };
    }, inc);
    await page.locator('#sunH').fill('2');
    await expect(page.locator('#saveStatus')).toHaveText("⚠ We couldn’t load this payslip’s Holiday Pay Premium — try again");
    await expect(page.locator('#netDisplay'), 'never priced as if the premium were not ticked in').toHaveText('£–');
    await page.locator('#saveRetryBtn').click();
    await expect(page.locator('#hppBannerText')).toContainText('Includes estimated Holiday Pay Premium of £1,700.00');
    await expect(page.locator('#sunH'), 'the 2 hours were saved before the read failed').toHaveValue('2');
});

test('paycalc: Year to Date figures half read stamp no payslip for them', async ({ page }) => {
    const pay = 'myb_pc_gmiller_ytd_pay_2026_27', src = 'myb_pc_gmiller_ytd_src_2026_27';
    await openOctober(page, { [KEY]: JSON.stringify(SAVED), [pay]: '21000', myb_pc_gmiller_ytd_tax_2026_27: '2845.20' }, [pay]);
    await expect(page.locator('#saveStatus')).toHaveText(YTD_UNREAD);
    expect(await held(page, [src]), 'nothing anchored to a pair it could not read').toEqual([null]);
    // Try again reads the pair, and the stamp is judged by THIS load's reads — never refused by the
    // unread state Try again is there to end (ytdSourceToStamp says what a stamp left for later files).
    await page.locator('#saveRetryBtn').click();
    await expect(page.locator('#saveStatus')).toHaveText(ENTRIES_SAVED);
    await expect.poll(async () => (await held(page, [src]))[0], 'Try again stamps the payslip the pair came from: 25 Sep, the latest paid').toBe('56');
});

test('paycalc: moving from a payslip that could not be read to one that can stamps the Year to Date source there', async ({ page }) => {
    const src = 'myb_pc_gmiller_ytd_src_2026_27';
    await openOctober(page, { [KEY]: JSON.stringify(SAVED), myb_pc_gmiller_ytd_pay_2026_27: '21000', myb_pc_gmiller_ytd_tax_2026_27: '2845.20' }, [KEY]);
    await expect(page.locator('#saveStatus')).toHaveText(UNREAD);
    await page.evaluate((k) => localStorage.removeItem(k), src);   // figures with no payslip recorded for them
    await page.locator('#prevBtn').click();   // September, which reads
    await expect(page.locator('#saveStatus')).not.toHaveText(UNREAD);
    await expect.poll(async () => (await held(page, [src]))[0], 'judged by September, not by October: 25 Sep, the latest paid').toBe('56');
});

// ── A REFUSED WRITE WHILE UNREAD LEAVES THE UNREAD LINE AND ITS TRY AGAIN ──────────────────────────
// An answer to "Changed in another tab" given after the page went unread is refused by the write gate.
// Its "Not saved — try again" took the place of Try again, and its Retry (a save) returns at once
// while unread: nothing on the page could end the state. And Try again, a fresh load, then painted the
// form from storage: the 3 the member typed and chose to keep was gone without a word. It is held, and
// put back and saved once the load has read (paycalc-payslip-saving.js → `_answer`, `_reapplyHeld`).
test('paycalc: a merge answer refused because the page went unread keeps Try again, and Try again keeps the member\'s figures', async ({ page }) => {
    const jan = 'myb_pc_gmiller_p60', inc = 'myb_pc_gmiller_hpp_inc_2025_26';
    await openOctober(page, { myb_pc_gmiller_hpp_est_2025_26: '1700.00', [inc]: '1', myb_pc_gmiller_hpp_mode_2025_26: JSON.stringify({ mode: 'exact', exact: '1700' }) }, [],
        { url: '/paycalc.html?payday=2027-01-15', day: new Date('2027-01-16T10:00:00Z') });
    await page.locator('#sunH').fill('2');
    await expect.poll(async () => JSON.parse((await held(page, [jan]))[0] ?? 'null')?.sunH).toBe(2);
    await calendarAnswered(page);
    // Another tab changes the same row; then the premium's read fails while this edit re-prices.
    await page.evaluate(([k, i]) => {
        localStorage.setItem(k, JSON.stringify({ ...JSON.parse(localStorage.getItem(k) ?? '{}'), sunH: 5 }));
        const get = Storage.prototype.getItem;
        let n = 0;
        Storage.prototype.getItem = function (x) {
            if (x === i && ++n === 2) { Storage.prototype.getItem = get; throw new DOMException('busy', 'UnknownError'); }
            return get.call(this, x);
        };
    }, [jan, inc]);
    await page.locator('#sunH').fill('3');
    const dialog = page.locator('.dialog-overlay.visible');
    await expect(dialog.locator('.dialog-title')).toHaveText('Changed in another tab');
    await expect(page.locator('#saveStatus')).toHaveText(HPP_UNREAD);
    await dialog.locator('.dialog-btn-confirm').click();   // "Keep this screen's" — refused: the page is unread
    await expect(dialog).toHaveCount(0);
    expect(JSON.parse((await held(page, [jan]))[0] ?? 'null')?.sunH, 'nothing written while unread').toBe(5);
    await expect(page.locator('#saveStatus'), 'the unread line stays').toHaveText(HPP_UNREAD);
    await expect(page.locator('#saveRetryBtn')).toHaveText('Try again');
    await expect(page.locator('#sunH'), 'the typed figure is still on screen').toHaveValue('3');
    await page.locator('#saveRetryBtn').click();
    await expect(page.locator('#saveStatus')).toHaveText('✓ Entries saved for this payslip');
    await expect(page.locator('#sunH'), 'the figure the member chose to keep, not the stored one').toHaveValue('3');
    await expect.poll(async () => JSON.parse((await held(page, [jan]))[0] ?? 'null')?.sunH, 'and saved once the page has read').toBe(3);
});

// ── THE GRADE PROMPT (paycalc-grade-setting.js → answerGradePrompt) ─────────────────────────────────
// It sits outside the Settings card, so the Settings lock never reached it: "Use CES rates" with the
// payslip unread said "✓ Now using CES rates." over a save the gate refused.
// A CES on one grade all along, with CEA saved on this device: the member the prompt asks.
const FM_PC = `myb_pc_${memberSlug(STEADY_CES)}_`;
const FM_GRADE = `${FM_PC}grade`;
const FM_P57 = `${FM_PC}p57`;
const FM = { who: STEADY_CES };
const FM_STORED = { [`${FM_PC}setup`]: '1', [FM_GRADE]: 'cea', [`${FM_PC}grade_from`]: '1' };

test('paycalc: the grade prompt\'s answers are locked while a payslip is unread, and work after Try again', async ({ page }) => {
    await openOctober(page, { ...FM_STORED, [FM_P57]: JSON.stringify(SAVED) }, [FM_P57], FM);
    await expect(page.locator('#saveStatus')).toHaveText(UNREAD);
    await expect(page.locator('#gradePrompt')).toBeVisible();
    await expect(page.locator('#gradePromptUse')).toBeDisabled();
    await expect(page.locator('#gradePromptKeep')).toBeDisabled();
    await page.locator('#saveRetryBtn').click();
    await expect(page.locator('#saveStatus')).toHaveText(ENTRIES_SAVED);
    await expect(page.locator('#gradePromptUse')).toBeEnabled();
    await expect(page.locator('#gradePromptKeep')).toBeEnabled();
    await page.locator('#gradePromptUse').click();
    await expect(page.locator('#gradePromptDone')).toHaveText('✓ Now using CES rates.');
    expect(await held(page, [FM_GRADE])).toEqual(['roster']);
});

test('paycalc: "Use CES rates" whose save is refused says so, keeps the question, and puts the Grade box back', async ({ page }) => {
    await openOctober(page, { ...FM_STORED, [FM_P57]: JSON.stringify(SAVED) }, [], FM);
    await expect(page.locator('#gradePrompt')).toBeVisible();
    await page.evaluate((k) => {   // this device will not keep the grade
        const set = Storage.prototype.setItem;
        /** @type {any} */ (window).__set = set;
        Storage.prototype.setItem = function (key, v) { if (key === k) throw new DOMException('full', 'QuotaExceededError'); return set.call(this, key, v); };
    }, FM_GRADE);
    await page.locator('#gradePromptUse').click();
    const done = page.locator('#gradePromptDone');
    await expect(done, 'no tick over a save that did not land').toHaveText('⚠ Not saved — this device didn’t keep your settings. Try again.');
    await expect(page.locator('#gradePromptActions'), 'the question stays').toBeVisible();
    await expect(page.locator('#gradeSelect'), 'the Grade box is put back').toHaveValue('cea');
    expect(await held(page, [FM_GRADE])).toEqual(['cea']);
    await page.evaluate(() => { Storage.prototype.setItem = /** @type {any} */ (window).__set; });
    await page.locator('#gradePromptUse').click();   // and answering again works
    await expect(done).toHaveText('✓ Now using CES rates.');
    await expect(page.locator('#gradePromptActions')).toBeHidden();
    expect(await held(page, [FM_GRADE])).toEqual(['roster']);
});

test('paycalc: "Use CES rates" refused, with the Grade box put back and SAVED, still says it was not saved', async ({ page }) => {
    await openOctober(page, { ...FM_STORED, [FM_P57]: JSON.stringify(SAVED) }, [], FM);
    await expect(page.locator('#gradePrompt')).toBeVisible();
    await page.evaluate((k) => {   // the "Use" write fails; the put-back write lands and clears the Settings line
        const set = Storage.prototype.setItem;
        Storage.prototype.setItem = function (key, v) { if (key === k && v === 'roster') throw new DOMException('full', 'QuotaExceededError'); return set.call(this, key, v); };
    }, FM_GRADE);
    await page.locator('#gradePromptUse').click();
    const done = page.locator('#gradePromptDone');
    await expect(done, 'the refusal is said even though the put-back cleared the Settings line').toHaveText(/^⚠ Not saved/);
    await expect(done).toBeVisible();
    await expect(page.locator('#gradePromptActions'), 'the question stays').toBeVisible();
    await expect(page.locator('#gradeSelect')).toHaveValue('cea');
    expect(await held(page, [FM_GRADE])).toEqual(['cea']);
});

test('paycalc: a back-pay card that could not be read at the load prices nothing, and Try again reads it', async ({ page }) => {
    const errors = collectFatalErrors(page);
    await page.addInitScript(() => {
        const get = Storage.prototype.getItem;
        Storage.prototype.getItem = function (k) {
            if (/_bp_state_2026_27$/.test(k) && !(/** @type {any} */ (window).__readsAgain)) throw new DOMException('busy', 'UnknownError');
            return get.call(this, k);
        };
    });
    await openInvented(page, { name: 'B. Backexample', clock: '2026-08-24T09:00:00Z', payday: '2026-08-28', seed: savedPayslips(50, 54), priced: false });
    await expect(page.locator('#netDisplay')).toHaveText('£–');
    await expect(page.locator('#saveRetryBtn')).toHaveText('Try again');
    await page.evaluate(() => { /** @type {any} */ (window).__readsAgain = true; });
    await page.locator('#saveRetryBtn').click();
    await expect(page.locator('#netDisplay')).toHaveText(/£\d/);
    expect(errors).toHaveLength(0);
});

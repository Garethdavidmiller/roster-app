/**
 * paycalc-saving.spec.js — the Pay Calculator (paycalc.html): what "Entries saved" promises.
 *
 * Two promises, each reproduced before it was kept:
 *   1. TWO TABS ON ONE PAYSLIP MERGE, they do not overwrite. A save compares the payslip in storage
 *      with the version its form was opened from (paycalc-payslip-saving.js → `planPeriodSave`), so a
 *      stale tab keeps the other tab's figures, and a figure BOTH tabs changed is asked about.
 *   2. "SAVED" ONLY AFTER A VERIFIED WRITE. A write is read back before the status says so, and a
 *      Clear checks the payslip is really gone.
 *
 * The October 2026 payslip (paid 23 Oct, internal P57) of the seeded member, with made-up
 * hours. Storage is seeded ONCE per context (a marker key), because a reload re-runs every init script
 * and would otherwise put the seeded figures back over what the test saved.
 */
import { test, expect, appTab } from './fixtures.js';
import { collectFatalErrors, seedSession } from './helpers.js';
import { openMenu } from './admin-helpers.js';
import { walkCheck, openInvented, savedHours } from './paycalc-helpers.js';

const KEY = 'myb_pc_gmiller_p57';
const URL = '/paycalc.html?payday=2026-10-23';
const DAY = new Date('2026-10-22T09:00:00Z');

/** "Saved" as the line says it since the calendar's figures not saved are counted beside the member's own (owner's
 *  call 1; the Pay plan, Release 6): what these tests ask is that the payslip's entries are SAVED, or that nothing is —
 *  never which of the calendar's figures shown beside them are (e2e/paycalc-calendar-fill.spec.js asks that). */
const ENTRIES_SAVED = /^✓ Entries saved\b/;
const NOTHING_SAVED = /^\d+ figures? from your calendar (is|are) counted but not saved\b/;
/**
 * Open the October payslip in `page`, with `saved` in storage the first time the context opens it.
 * @param {import('@playwright/test').Page} page @param {Record<string, any>|null} saved
 */
async function openOctober(page, saved) {
    await seedSession(page);
    await page.addInitScript(([k, v]) => {
        localStorage.setItem('myb_pc_ns_migrated', '1');
        if (localStorage.getItem('__e2e_seeded') === null) {
            localStorage.setItem('__e2e_seeded', '1');
            if (v !== null) localStorage.setItem(k, v);
        }
    }, [KEY, saved === null ? null : JSON.stringify(saved)]);
    await page.goto(URL);
    await expect(page.locator('#netDisplay')).toHaveText(/£\d/);
}

/** @param {import('@playwright/test').Page} page */
const stored = (page) => page.evaluate((k) => JSON.parse(localStorage.getItem(k) ?? 'null'), KEY);

test('paycalc: two tabs editing different days of one payslip both keep their figures', async ({ page }) => {
    const errors = collectFatalErrors(page);
    await page.clock.setFixedTime(DAY);
    await openOctober(page, { satH: 8, satM: 0 });
    const b = await appTab(page.context());
    await openOctober(b, null);
    await expect(page.locator('#satH')).toHaveValue('8');
    await expect(b.locator('#satH')).toHaveValue('8');

    await page.locator('#satH').fill('3');                   // tab A: Saturday 8h → 3h
    await expect.poll(async () => (await stored(page))?.satH).toBe(3);
    await b.locator('#sunH').fill('5');                      // tab B, opened before A's change: Sunday 5h
    await expect.poll(async () => (await stored(b))?.sunH).toBe(5);

    await page.reload();
    await expect(page.locator('#satH'), 'tab A’s Saturday survived tab B’s save').toHaveValue('3');
    await expect(page.locator('#sunH'), 'tab B’s Sunday is kept too').toHaveValue('5');
    expect(errors).toHaveLength(0);
});

/**
 * Another tab's save, made WITHOUT this tab hearing of it: a write from this page's own script fires no
 * `storage` event here, which is what a tab that was asleep or discarded meets. So the save itself
 * must look at storage — the event is only ever a prompt.
 * @param {import('@playwright/test').Page} page @param {Record<string, any>|null} next
 */
const otherTabWrites = (page, next) => page.evaluate(([k, v]) => {
    if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v);
}, [KEY, next === null ? null : JSON.stringify(next)]);

const dialog = (/** @type {import('@playwright/test').Page} */ page) => page.locator('.dialog-overlay.visible');

test('paycalc: a save merges with another tab\'s even when this tab never heard of it', async ({ page }) => {
    await page.clock.setFixedTime(DAY);
    await openOctober(page, { satH: 8, satM: 0 });
    await otherTabWrites(page, { ...(await stored(page)), satH: 3 });   // the other tab: Saturday 8h → 3h
    await page.locator('#sunH').fill('5');                             // this tab, still showing 8h
    await expect.poll(async () => (await stored(page))?.sunH).toBe(5);
    expect((await stored(page)).satH, 'the other tab’s Saturday is kept').toBe(3);
    await expect(page.locator('#satH'), 'and this screen is brought up to it').toHaveValue('3');
    await expect(page.locator('#saveStatus')).toHaveText(/Entries saved/);
    await expect(dialog(page), 'different rows need no question').toHaveCount(0);
});

test('paycalc: both tabs changing the same row asks which to keep, and overwrites nothing first', async ({ page }) => {
    await page.clock.setFixedTime(DAY);
    await openOctober(page, { satH: 8, satM: 0 });
    await otherTabWrites(page, { ...(await stored(page)), satH: 3, sunH: 2 });
    await page.locator('#satH').fill('6');
    await expect(dialog(page).locator('.dialog-title')).toHaveText('Changed in another tab');
    await expect(dialog(page).locator('.dialog-message')).toHaveText(
        'Another tab saved a different entry on this payslip after this one opened it. '
        + 'Rostered Saturday: 3 hrs in the other tab, 6 hrs on this screen. Which do you want to keep? '
        + 'Anything else either tab changed is kept.');
    expect((await stored(page)).satH, 'nothing is written while the question is open').toBe(3);
    await expect(page.locator('#satH'), 'this tab’s edit stays on screen').toHaveValue('6');
    await expect(page.locator('#saveStatus')).toHaveText('⚠ Not saved — this payslip was also changed in another tab');

    await dialog(page).locator('.dialog-btn-confirm').click();         // "Keep this screen's"
    await expect(dialog(page)).toHaveCount(0);
    await expect.poll(async () => (await stored(page)).satH).toBe(6);
    expect((await stored(page)).sunH, 'the other tab’s Sunday is kept beside it').toBe(2);
    await expect(page.locator('#sunH')).toHaveValue('2');
    await expect(page.locator('#saveStatus')).toHaveText(/Entries saved/);

    await otherTabWrites(page, { ...(await stored(page)), satH: 4 });
    await page.locator('#satH').fill('9');
    await expect(dialog(page)).toBeVisible();
    await dialog(page).locator('.dialog-btn-cancel').click();          // "Keep the other tab's"
    await expect(page.locator('#satH'), 'the other tab’s figure comes onto the screen').toHaveValue('4');
    expect((await stored(page)).satH).toBe(4);
    await page.reload();
    await expect(page.locator('#satH'), 'what the screen showed is what was stored').toHaveValue('4');
    await expect(page.locator('#sunH')).toHaveValue('2');
});

test('paycalc: "Keep this screen’s" saves the box as it stands once left — a Saturday over the contract, capped', async ({ page }) => {
    await page.clock.setFixedTime(DAY);
    await openOctober(page, { satH: 8, satM: 0 });
    await otherTabWrites(page, { ...(await stored(page)), satH: 3 });
    await page.locator('#satH').fill('200');   // the question takes the focus, and the box is capped as it goes
    await dialog(page).locator('.dialog-btn-confirm').click();
    await expect(dialog(page)).toHaveCount(0);
    const shown = Number(await page.locator('#satH').inputValue());
    expect(shown, 'premise: capped').toBeLessThan(200);
    await expect.poll(async () => (await stored(page)).satH, 'what is saved is what the box shows').toBe(shown);
});

test('paycalc: a question dismissed is "not now": nothing is written, and the next edit asks again', async ({ page }) => {
    await page.clock.setFixedTime(DAY);
    await openOctober(page, { satH: 8, satM: 0 });
    await otherTabWrites(page, { ...(await stored(page)), satH: 3 });
    await page.locator('#satH').fill('6');
    await expect(dialog(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog(page)).toHaveCount(0);
    expect((await stored(page)).satH).toBe(3);
    await expect(page.locator('#saveStatus')).toHaveText(/Not saved/);
    await page.locator('#satH').fill('7');
    await expect(dialog(page)).toBeVisible();
});

test('paycalc: an old tab editing a payslip cleared in another tab asks, and resurrects nothing unasked', async ({ page }) => {
    await page.clock.setFixedTime(DAY);
    await openOctober(page, { satH: 8, satM: 0 });
    await otherTabWrites(page, null);                                  // cleared in the other tab
    await page.locator('#sunH').fill('5');
    await expect(dialog(page).locator('.dialog-title')).toHaveText('Cleared in another tab');
    expect(await stored(page), 'the clear stands while the question is open').toBeNull();
    await expect(page.locator('#sunH'), 'and the edit is still on screen').toHaveValue('5');
    await dialog(page).locator('.dialog-btn-cancel').click();          // "Leave it cleared"
    await expect(page.locator('#satH')).toHaveValue('');
    await expect(page.locator('#sunH')).toHaveValue('');
    expect(await stored(page)).toBeNull();
    await expect(page.locator('#saveStatus')).toHaveText('No entries saved for this payslip');

    await page.locator('#satH').fill('2');                             // an ordinary save after it
    await expect.poll(async () => (await stored(page))?.satH).toBe(2);
    await otherTabWrites(page, null);
    await page.locator('#sunH').fill('1');
    await dialog(page).locator('.dialog-btn-confirm').click();         // "Keep this screen's"
    await expect.poll(async () => await stored(page)).toMatchObject({ satH: 2, sunH: 1 });
});

test('paycalc: a tab with nothing of its own follows a clear made in another tab', async ({ page }) => {
    await page.clock.install({ time: DAY });
    await openOctober(page, { satH: 8, satM: 0 });
    const b = await appTab(page.context());
    await openOctober(b, null);
    await expect(b.locator('#satH')).toHaveValue('8');
    await page.bringToFront();   // the two-tap Clear disarms in a hidden tab (paycalc-clear-confirm.js)
    // PAUSED, so the one second below is the only time between the taps (as paycalc-backpay.spec.js's Clear), whatever
    // the runner's speed: `clock.install` lets time run on, and the confirming tap is judged by that gap.
    await page.clock.pauseAt(new Date(DAY.getTime() + 60_000));
    const btn = page.locator('#clearBtn');
    await btn.click();
    await expect(btn).toHaveText(/Select again/);
    await page.clock.runFor(1000);
    await btn.click();
    await expect.poll(() => stored(page)).toBeNull();
    await expect(b.locator('#satH'), 'the other tab shows the clear').toHaveValue('');
    await b.locator('#sunH').fill('5');
    await expect.poll(async () => await stored(b)).toMatchObject({ satH: 0, sunH: 5 });
    await expect(dialog(b)).toHaveCount(0);
});

test('paycalc: "Entries saved" appears only for a write that read back, and the typed figure stays on screen', async ({ page }) => {
    await page.clock.setFixedTime(DAY);
    await openOctober(page, { satH: 3, satM: 0 });
    await expect(page.locator('#saveStatus')).toHaveText(/Entries saved/);
    // Storage refuses this payslip's writes from here on (a full quota, say).
    await page.evaluate((k) => {
        const real = Storage.prototype.setItem;
        /** @type {any} */ (window).__realSetItem = real;
        Storage.prototype.setItem = function (key, value) {
            if (key === k) throw new DOMException('quota', 'QuotaExceededError');
            return real.call(this, key, value);
        };
    }, KEY);
    await page.locator('#satH').fill('7');
    await expect(page.locator('#saveStatus')).toHaveText('⚠ Not saved — try again');
    await expect(page.locator('#saveStatus')).not.toHaveClass(/\bsaved\b/);
    await expect(page.locator('#satH'), 'the typed figure is kept on screen').toHaveValue('7');
    expect((await stored(page)).satH, 'storage still holds the old figure').toBe(3);

    // It is on this screen only, so every way off the page asks: the way back to the Calendar, a link, the page's own ? panel, the menu's Sign out.
    const ask = page.locator('.dialog-overlay').last();
    // The logo on a phone; beside the rail it is not drawn, and the menu's own Calendar row is the way back.
    const home = () => page.locator('#appIcon, #navPanel a[href="./index.html"], #navPanel a[href="./"]').filter({ visible: true }).first().click();
    for (const leave of [home, () => page.locator('main a[href="./paycalc-guide.html"]').last().click(),
        async () => { await page.locator('.btn-card-tips[data-card="page"]').click(); await page.locator('#tipsLbBody a').click(); },
        async () => { await openMenu(page); await page.locator('#navSignOutBtn').click(); }]) {
        await leave();
        await expect(ask).toContainText(/without saving\?/);
        await ask.locator('.dialog-btn-cancel').click();
        await expect(page.locator('.dialog-overlay')).toHaveCount(0);
        if (await page.locator('#tipsLightbox.open').count()) await page.keyboard.press('Escape');   // staying is staying in the ? panel
    }
    await expect(page.locator('#satH')).toHaveValue('7');

    // Storage works again: the next edit saves, and only then does the page say so.
    await page.evaluate(() => { Storage.prototype.setItem = /** @type {any} */ (window).__realSetItem; });
    await page.locator('#satM').fill('15');
    await expect(page.locator('#saveStatus')).toHaveText('✓ Entries saved for this payslip');
    expect(await stored(page)).toMatchObject({ satH: 7, satM: 15 });
    await page.reload();
    await expect(page.locator('#satH'), 'reopened, storage holds what the screen showed').toHaveValue('7');
    await expect(page.locator('#satM')).toHaveValue('15');
    await home();   // nothing unsaved: it goes, unasked
    await expect(page).not.toHaveURL(/paycalc/);
});

// A SETTING carried into the payslip (the pension controls, the student loan) said "Entries saved" over a
// write the device had refused, so a reload lost it (24-hour check, 27 Nov 2026).
test('paycalc: a setting the payslip could not keep says "Not saved", never "Entries saved"', async ({ page }) => {
    await page.clock.setFixedTime(DAY);
    await openOctober(page, { satH: 3, satM: 0, pension: 50 });
    await expect(page.locator('#saveStatus')).toHaveText(/Entries saved/);
    await page.evaluate((k) => {
        const real = Storage.prototype.setItem;
        Storage.prototype.setItem = function (key, value) {
            if (key === k) throw new DOMException('quota', 'QuotaExceededError');
            return real.call(this, key, value);
        };
    }, KEY);
    await page.locator('#pensionOptOutCheck').check();
    await expect(page.locator('#saveStatus')).toHaveText('⚠ Not saved — try again');
    await expect(page.locator('#saveStatus')).not.toHaveClass(/\bsaved\b/);
});

// ── WHAT A SAVE OR A CLEAR REPORTS WHEN ONE READ OF STORAGE FAILS (review of v27.14) ─────────────────
// Storage refuses ONE read of the payslip at the moment that matters, as a busy or failing device can.

test('paycalc: a read that fails before a save writes nothing over another tab\'s figures, and the retry keeps both', async ({ page }) => {
    await page.clock.setFixedTime(DAY);
    await openOctober(page, null);
    // The calendar's answer reads the payslip too: on a slow machine it came after the line below and took the one failure.
    await expect(page.locator('#rosterHintText')).toContainText('from your calendar');
    // Another tab saved Saturday 3h, and this tab missed the event; the next read of the payslip fails once.
    await page.evaluate((k) => {
        localStorage.setItem(k, JSON.stringify({ satH: 3 }));
        const get = Storage.prototype.getItem;
        let once = true;
        Storage.prototype.getItem = function (key) {
            if (key === k && once) { once = false; throw new DOMException('busy', 'UnknownError'); }
            return get.call(this, key);
        };
    }, KEY);
    await page.locator('#sunH').fill('5');
    await expect(page.locator('#saveStatus')).toHaveText('⚠ Not saved — try again');
    expect(await stored(page), 'nothing was written over the other tab’s Saturday').toEqual({ satH: 3 });
    await expect(page.locator('#sunH'), 'the typed Sunday stays on screen').toHaveValue('5');
    await page.locator('#sunM').fill('15');                    // the retry: storage answers now
    await expect(page.locator('#saveStatus')).toHaveText('✓ Entries saved for this payslip');
    expect(await stored(page)).toMatchObject({ satH: 3, sunH: 5, sunM: 15 });
});

test('paycalc: Retry beside "Not saved" saves the figure again, with nothing else typed', async ({ page }) => {
    await page.clock.setFixedTime(DAY);
    await openOctober(page, { satH: 3, satM: 0 });
    const retry = page.locator('#saveRetryBtn');
    await expect(retry, 'no Retry while nothing has failed').toBeHidden();
    await page.evaluate((k) => {   // the next write of the payslip is refused, then storage recovers
        const set = Storage.prototype.setItem;
        Storage.prototype.setItem = function (key, v) {
            if (key === k) { Storage.prototype.setItem = set; throw new DOMException('quota', 'QuotaExceededError'); }
            return set.call(this, key, v);
        };
    }, KEY);
    await page.locator('#sunH').fill('5');
    await expect(page.locator('#saveStatus')).toHaveText('⚠ Not saved — try again');
    await expect(retry).toBeVisible();
    await retry.click();
    await expect(page.locator('#saveStatus')).toHaveText('✓ Entries saved for this payslip');
    await expect(retry).toBeHidden();
    expect(await stored(page)).toMatchObject({ satH: 3, sunH: 5 });
});

test('paycalc: a clear that landed, whose check read failed, says the payslip is cleared', async ({ page }) => {
    await page.clock.install({ time: DAY });
    await openOctober(page, { satH: 3, satM: 0 });
    await page.clock.pauseAt(new Date(DAY.getTime() + 60_000));
    await page.evaluate((k) => {
        const del = Storage.prototype.removeItem, get = Storage.prototype.getItem;
        let fail = false;
        Storage.prototype.removeItem = function (key) { del.call(this, key); if (key === k) fail = true; };
        Storage.prototype.getItem = function (key) {
            if (fail && key === k) { fail = false; throw new DOMException('busy', 'UnknownError'); }
            return get.call(this, key);
        };
    }, KEY);
    const btn = page.locator('#clearBtn');
    await btn.click();
    await page.clock.runFor(1000);
    await btn.click();
    expect(await stored(page), 'the payslip is gone').toBeNull();
    await expect(page.locator('#saveStatus')).toHaveText('No entries saved for this payslip');
    await expect(page.locator('#satH')).toHaveValue('');
});

test('paycalc: a setting that saves after a refused one ends ITS warning, and never a warning about typed figures', async ({ page }) => {
    await page.clock.setFixedTime(DAY);
    await openOctober(page, { satH: 3, satM: 0, pension: 50 });
    await page.evaluate((k) => {   // the NEXT write of the payslip is refused, then storage recovers
        const set = Storage.prototype.setItem;
        Storage.prototype.setItem = function (key, v) {
            if (key === k) { Storage.prototype.setItem = set; throw new DOMException('quota', 'QuotaExceededError'); }
            return set.call(this, key, v);
        };
    }, KEY);
    const optOut = page.locator('#pensionOptOutCheck');
    await optOut.check();
    await expect(page.locator('#saveStatus')).toHaveText('⚠ Not saved — try again');
    await optOut.uncheck();                                     // the setting saves this time
    await expect(page.locator('#saveStatus')).toHaveText(ENTRIES_SAVED);

    // A refused TYPED figure is not ended by a setting that saves.
    await page.evaluate((k) => {
        const set = Storage.prototype.setItem;
        /** @type {any} */ (window).__set = set;
        Storage.prototype.setItem = function (key, v) { if (key === k) throw new DOMException('quota', 'QuotaExceededError'); return set.call(this, key, v); };
    }, KEY);
    await page.locator('#satH').fill('7');
    await expect(page.locator('#saveStatus')).toHaveText('⚠ Not saved — try again');
    await optOut.check();                                       // a setting refused too, while Saturday's warning stands
    await expect(page.locator('#saveStatus')).toHaveText('⚠ Not saved — try again');
    await page.evaluate(() => { Storage.prototype.setItem = /** @type {any} */ (window).__set; });
    await optOut.uncheck();                                     // the setting saves now
    await expect(page.locator('#saveStatus'), 'Saturday 7h is still not saved').toHaveText('⚠ Not saved — try again');
    expect((await stored(page)).satH, 'and storage still holds 3h').toBe(3);
});

test('paycalc: a payslip checked with no hours on it is saved, and the receipt names it', async ({ page }) => {
    await page.clock.install({ time: DAY });
    await openOctober(page, { satH: 3, satM: 0 });
    await page.clock.pauseAt(new Date(DAY.getTime() + 60_000));
    const btn = page.locator('#clearBtn');                       // cleared: no hours, and no calendar suggestion saved with it
    await btn.click();
    await page.clock.runFor(1000);
    await btn.click();
    await expect.poll(() => stored(page)).toBeNull();
    await walkCheck(page, 'S');
    await expect.poll(async () => (await stored(page))?.matched).toMatch(/^total:\d/);
    await expect(page.locator('#saveStatus'), 'saved, and named as the check it is').toHaveText('✓ Payslip check saved');
    await page.reload();
    await expect(page.locator('#saveStatus')).toHaveText(/^✓ Payslip check saved\b/);
});

test('paycalc: one tab saving as it always has — no question, saved as typed', async ({ page }) => {
    await page.clock.setFixedTime(DAY);
    await openOctober(page, null);
    await page.locator('#satH').fill('4');
    await page.locator('#otH').fill('2');
    await expect(page.locator('#saveStatus')).toHaveText('✓ Entries saved for this payslip');
    expect(await stored(page)).toMatchObject({ satH: 4, otH: 2 });
    await expect(dialog(page)).toHaveCount(0);
});

test('paycalc: a Clear whose delete is refused puts the stored figure back and says so', async ({ page }) => {
    await page.clock.install({ time: new Date('2026-10-22T09:00:00Z') });
    await openOctober(page, { satH: 3, satM: 0 });
    await page.evaluate((k) => {
        const real = Storage.prototype.removeItem;
        Storage.prototype.removeItem = function (key) { if (key !== k) real.call(this, key); };
    }, KEY);
    await page.clock.pauseAt(new Date('2026-10-22T09:01:00Z'));   // the taps one second apart, whatever the runner's speed
    const btn = page.locator('#clearBtn');
    await btn.click();
    await page.clock.runFor(1000);
    await btn.click();
    await expect(page.locator('#satH'), 'the field shows what is still stored').toHaveValue('3');
    await expect(page.locator('#saveStatus')).toHaveText(/Couldn’t clear/);
    await page.reload();
    await expect(page.locator('#satH')).toHaveValue('3');
});

// Under the longest failure the status wrapped and pushed Retry flush against "Clear all entries" (0px
// apart at 320 and 375px), and each one's touch region reaches 6px sideways: a thumb aimed at Retry
// could land on the destructive control (paycalc.css → "THE GAP KEEPS RETRY OFF").
test('paycalc: at 320px Retry under the longest failure keeps its distance from "Clear all entries"', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 800 });
    await page.clock.install({ time: DAY });
    await openOctober(page, { satH: 3, satM: 0 });
    await page.evaluate((k) => {
        const real = Storage.prototype.removeItem;
        Storage.prototype.removeItem = function (key) { if (key !== k) real.call(this, key); };
    }, KEY);
    await page.clock.pauseAt(new Date(DAY.getTime() + 60_000));
    const btn = page.locator('#clearBtn');
    await btn.click();
    await page.clock.runFor(1000);
    await btn.click();
    await expect(page.locator('#saveStatus')).toHaveText(/Couldn’t clear this payslip/);
    const [status, retry, clear] = await Promise.all(['#saveStatus', '#saveRetryBtn', '#clearBtn']
        .map(async (s) => /** @type {{ x: number, y: number, width: number, height: number }} */ (await page.locator(s).boundingBox())));
    // The room between two boxes, whichever way they stand: beside each other or one under the other (Satin's row, only
    // since 2.8, puts Retry on a line of its own under the longest failure). Negative is an overlap.
    const apart = (/** @type {typeof status} */ a, /** @type {typeof status} */ b) => Math.max(
        Math.max(b.x - (a.x + a.width), a.x - (b.x + b.width)), Math.max(b.y - (a.y + a.height), a.y - (b.y + b.height)));
    expect(apart(status, retry), 'Retry overlaps the status line').toBeGreaterThanOrEqual(0);
    expect(apart(retry, clear), 'Retry’s and Clear’s touch regions (6px each) overlap').toBeGreaterThanOrEqual(12);
    // A row only just full puts them the row's own gap apart, so the gap is the two overhangs too.
    expect(await page.locator('.save-row').evaluate(e => parseFloat(getComputedStyle(e).columnGap)), 'the save row’s gap').toBeGreaterThanOrEqual(12);
});

// ── THE "NOT SAVED" LINE: ITS WORDS, ITS RETRY AND WHO HEARS IT (paycalc-save-line.js) ───────────────

/** Storage refuses the NEXT write of the payslip, then recovers. @param {import('@playwright/test').Page} page */
const refuseNextWrite = (page) => page.evaluate((k) => {
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, v) {
        if (key === k) { Storage.prototype.setItem = set; throw new DOMException('quota', 'QuotaExceededError'); }
        return set.call(this, key, v);
    };
}, KEY);

// A setting refused while a Clear's failure stood took the words "Not saved — try again" and left the
// Clear's Retry under them: one tap deleted the payslip's entries without the two-tap confirm.
test('paycalc: a setting refused while a Clear\'s failure stands keeps the Clear\'s words, and Retry runs that Clear', async ({ page }) => {
    await page.clock.install({ time: DAY });
    await openOctober(page, { satH: 3, satM: 0 });
    await page.evaluate((k) => {   // storage refuses this payslip's deletes and writes until told otherwise
        const w = /** @type {any} */ (window), del = Storage.prototype.removeItem, set = Storage.prototype.setItem;
        w.__refuse = true;
        Storage.prototype.removeItem = function (key) { if (key === k && w.__refuse) return; return del.call(this, key); };
        Storage.prototype.setItem = function (key, v) {
            if (key === k && w.__refuse) throw new DOMException('quota', 'QuotaExceededError');
            return set.call(this, key, v);
        };
    }, KEY);
    await page.clock.pauseAt(new Date(DAY.getTime() + 60_000));
    const btn = page.locator('#clearBtn'), status = page.locator('#saveStatus'), retry = page.locator('#saveRetryBtn');
    await btn.click();
    await page.clock.runFor(1000);
    await btn.click();
    await expect(status).toHaveText(/Couldn’t clear this payslip/);
    await page.locator('#pensionOptOutCheck').check();          // a setting refused too
    await expect(status, 'the words still name the Clear that Retry runs').toHaveText(/Couldn’t clear this payslip/);
    await expect(retry).toBeVisible();
    await page.evaluate(() => { /** @type {any} */ (window).__refuse = false; });
    await retry.click();
    await expect(status).toHaveText('No entries saved for this payslip');
    expect(await stored(page), 'the Clear the words named is what ran').toBeNull();
});

// One setting's verified write ended ANOTHER setting's "Not saved" line and said "saved" while the
// refused one was still not stored.
test('paycalc: a setting that saves after another was refused stores the refused one too before it says saved', async ({ page }) => {
    await page.clock.setFixedTime(DAY);
    await openOctober(page, { satH: 3, satM: 0, slSkip: true });
    expect(await page.evaluate(() => /** @type {HTMLInputElement} */ (document.getElementById('slSkipCheck')).checked),
        'premise: the payslip’s loan skip is ticked').toBe(true);
    await refuseNextWrite(page);
    await page.evaluate(() => {   // no loan at all: the skip is cleared, and carried into the payslip — refused
        const s = /** @type {HTMLSelectElement} */ (document.getElementById('studentLoan'));
        s.value = 'none'; s.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await expect(page.locator('#saveStatus')).toHaveText('⚠ Not saved — try again');
    expect((await stored(page)).slSkip, 'premise: the cleared skip did not reach storage').toBe(true);
    await page.locator('#pensionOptOutCheck').check();          // a different setting, which saves
    await expect(page.locator('#saveStatus')).toHaveText(ENTRIES_SAVED);
    expect((await stored(page)).slSkip, '"saved" means the refused skip is stored too').toBe(false);
});

/** Choose a student-loan plan, as the Settings card's select does. @param {import('@playwright/test').Page} page @param {string} v */
const chooseLoan = (page, v) => page.evaluate((value) => {
    const s = /** @type {HTMLSelectElement} */ (document.getElementById('studentLoan'));
    s.value = value; s.dispatchEvent(new Event('change', { bubbles: true }));
}, v);
/** Tick or untick the payslip's loan skip, as the member does. @param {import('@playwright/test').Page} page @param {boolean} on */
const setLoanSkip = (page, on) => page.evaluate((checked) => {
    const c = /** @type {HTMLInputElement} */ (document.getElementById('slSkipCheck'));
    c.checked = checked; c.dispatchEvent(new Event('change', { bubbles: true }));
}, on);
const loanSkipTicked = (/** @type {import('@playwright/test').Page} */ page) =>
    page.evaluate(() => /** @type {HTMLInputElement} */ (document.getElementById('slSkipCheck')).checked);

// A setting's write left the merge's base where the payslip was loaded, so the next save took this tab's
// own setting for another tab's: the skip ticked again was stored, and shown, unticked under "saved".
test('paycalc: a setting this tab saved is not mistaken for another tab\'s by the next save', async ({ page }) => {
    await page.clock.setFixedTime(DAY);
    await openOctober(page, { satH: 3, satM: 0, slSkip: true });
    await chooseLoan(page, 'plan2');
    expect(await loanSkipTicked(page), 'premise: the payslip’s loan skip is ticked').toBe(true);
    await chooseLoan(page, 'none');                             // no loan: the skip is cleared and stored
    await expect.poll(async () => (await stored(page)).slSkip).toBe(false);
    await chooseLoan(page, 'plan2');
    await setLoanSkip(page, true);                              // the member ticks it again
    await expect(page.locator('#saveStatus')).toHaveText('✓ Entries saved for this payslip');
    expect((await stored(page)).slSkip, 'the tick is what was stored').toBe(true);
    expect(await loanSkipTicked(page), 'and the box was not unticked under "saved"').toBe(true);
    await expect(dialog(page)).toHaveCount(0);

    // Then the other tab: it unticks the skip after this tab's setting write, and this tab types a figure.
    await chooseLoan(page, 'none');
    await expect.poll(async () => (await stored(page)).slSkip).toBe(false);
    await otherTabWrites(page, { ...(await stored(page)), slSkip: true });
    await page.locator('#sunH').fill('5');
    await expect.poll(async () => (await stored(page))?.sunH).toBe(5);
    expect((await stored(page)).slSkip, 'the other tab’s change is kept, not written over').toBe(true);
    expect(await loanSkipTicked(page), 'and this screen is brought up to it').toBe(true);
});

// A setting's read of the payslip was unchecked: storage that would not answer read as "nothing saved
// here", and the setting was dropped with nothing on screen to say so.
test('paycalc: a setting whose read of the payslip fails says "Not saved", and Retry stores it', async ({ page }) => {
    await page.clock.setFixedTime(DAY);
    await openOctober(page, { satH: 3, satM: 0, pension: 50 });
    await page.evaluate((k) => {   // reads of the payslip fail until storage recovers
        const w = /** @type {any} */ (window), get = Storage.prototype.getItem;
        w.__refuseRead = true;
        Storage.prototype.getItem = function (key) {
            if (key === k && w.__refuseRead) throw new DOMException('busy', 'UnknownError');
            return get.call(this, key);
        };
    }, KEY);
    await page.locator('#pensionOptOutCheck').check();
    await expect(page.locator('#saveStatus')).toHaveText('⚠ Not saved — try again');
    await page.evaluate(() => { /** @type {any} */ (window).__refuseRead = false; });
    await page.locator('#saveRetryBtn').click();
    await expect(page.locator('#saveStatus')).toHaveText(ENTRIES_SAVED);
    expect((await stored(page)).pension, 'the payslip’s own figure lies dormant behind the lock').toBe(50);
});

// THE SAME RETRY, WITH SOMETHING TO STORE (test audit, 22 Dec 2026). The opt-out above carries nothing into the payslip
// (its pension lies dormant, the same 50 before and after), so a Retry that ended the line and wrote nothing passed it.
// "No loan" clears the payslip's loan skip, and that IS a write to the payslip: storage is read before and after.
test('paycalc: a setting whose read of the payslip fails is stored in the payslip by Retry, not just called saved', async ({ page }) => {
    await page.clock.setFixedTime(DAY);
    await openOctober(page, { satH: 3, satM: 0, slSkip: true });
    await chooseLoan(page, 'plan2');
    expect(await loanSkipTicked(page), 'premise: the payslip’s loan skip is ticked').toBe(true);
    await page.evaluate((k) => {   // reads of the payslip fail until storage recovers
        const w = /** @type {any} */ (window), get = Storage.prototype.getItem;
        w.__refuseRead = true;
        Storage.prototype.getItem = function (key) {
            if (key === k && w.__refuseRead) throw new DOMException('busy', 'UnknownError');
            return get.call(this, key);
        };
    }, KEY);
    await chooseLoan(page, 'none');                             // no loan: the skip is cleared, and belongs in the payslip
    await expect(page.locator('#saveStatus')).toHaveText('⚠ Not saved — try again');
    await page.evaluate(() => { /** @type {any} */ (window).__refuseRead = false; });
    expect((await stored(page)).slSkip, 'premise: the cleared skip did not reach storage').toBe(true);
    await page.locator('#saveRetryBtn').click();
    await expect(page.locator('#saveStatus')).toHaveText(ENTRIES_SAVED);
    expect(await stored(page), 'Retry stored the setting, and kept the hours beside it').toMatchObject({ slSkip: false, satH: 3 });
});

// The Retry found nothing stored to carry the setting into (`write: null`), so nothing ended the line
// and "Not saved" stayed up for good over a payslip with nothing left to save.
test('paycalc: a setting\'s Retry on a payslip with no saved entries ends "Not saved"', async ({ page }) => {
    await page.clock.setFixedTime(DAY);
    await openOctober(page, null);
    await page.evaluate((k) => {   // reads of the payslip fail until storage recovers
        const w = /** @type {any} */ (window), get = Storage.prototype.getItem;
        w.__refuseRead = true;
        Storage.prototype.getItem = function (key) {
            if (key === k && w.__refuseRead) throw new DOMException('busy', 'UnknownError');
            return get.call(this, key);
        };
    }, KEY);
    await page.locator('#pensionOptOutCheck').check();
    await expect(page.locator('#saveStatus')).toHaveText('⚠ Not saved — try again');
    await page.evaluate(() => { /** @type {any} */ (window).__refuseRead = false; });
    await page.locator('#saveRetryBtn').click();
    await expect(page.locator('#saveStatus')).toHaveText(NOTHING_SAVED);
    await expect(page.locator('#saveRetryBtn')).toBeHidden();
    expect(await stored(page), 'nothing is invented for a payslip with no entries').toBeNull();
});

// The adjustment was stored as typed and shown to two decimals, so a figure past the penny came back
// as a different one, which the next edit then stored (invariant 2: the round trip is symmetric).
test('paycalc: an adjustment typed past the penny is stored as the penny figure the box shows again', async ({ page }) => {
    await page.clock.setFixedTime(DAY);
    await openOctober(page, { satH: 3, satM: 0 });
    await page.locator('#hoursShowMore').click();
    await page.locator('#otherAdj').fill('12.346');
    await expect.poll(async () => (await stored(page)).otherAdj).toBe(12.35);
    const net = await page.locator('#netDisplay').textContent();
    await page.reload();
    await expect(page.locator('#otherAdj')).toHaveValue('12.35');
    await expect(page.locator('#netDisplay'), 'reopened, the payslip prices as it did').toHaveText(String(net));
    await page.locator('#sunH').fill('2');                      // the next edit stores the same figure
    await expect.poll(async () => (await stored(page)).sunH).toBe(2);
    expect((await stored(page)).otherAdj).toBe(12.35);
});

test('paycalc: a Retry that saves hands keyboard focus to the status line, and only a change of state is spoken', async ({ page }) => {
    await page.clock.setFixedTime(DAY);
    await openOctober(page, { satH: 3, satM: 0 });
    const status = page.locator('#saveStatus'), live = page.locator('#saveStatusLive'), retry = page.locator('#saveRetryBtn');
    await page.locator('#sunH').fill('4');
    await expect(status).toHaveText('✓ Entries saved for this payslip');
    await expect(live, 'an ordinary save is not announced').toHaveText('');
    await refuseNextWrite(page);
    await page.locator('#sunH').fill('5');
    await expect(status).toHaveText('⚠ Not saved — try again');
    await expect(live, 'the line going up is announced').toHaveText('⚠ Not saved — try again');
    await retry.focus();
    await page.keyboard.press('Enter');
    await expect(status).toHaveText('✓ Entries saved for this payslip');
    await expect(retry).toBeHidden();
    await expect(status, 'focus went to the status line, not to the top of the page').toBeFocused();
    await expect(live, 'the focused line reads itself out; the region does not say it twice').toHaveText('');
    expect(await stored(page)).toMatchObject({ sunH: 5 });
});

test('paycalc: a "Not saved" ended by the next edit announces the recovery once', async ({ page }) => {
    await page.clock.setFixedTime(DAY);
    await openOctober(page, { satH: 3, satM: 0 });
    const live = page.locator('#saveStatusLive');
    await refuseNextWrite(page);
    await page.locator('#sunH').fill('5');
    await expect(live).toHaveText('⚠ Not saved — try again');
    await page.locator('#sunM').fill('15');                     // storage answers now
    await expect(page.locator('#saveStatus')).toHaveText('✓ Entries saved for this payslip');
    await expect(live, 'saved again is announced').toHaveText('✓ Entries saved for this payslip');
    await page.evaluate(() => { /** @type {HTMLElement} */ (document.getElementById('saveStatusLive')).textContent = 'heard'; });
    await page.locator('#sunM').fill('20');                     // an ordinary save after it
    await expect.poll(async () => (await stored(page))?.sunM).toBe(20);
    await expect(live, 'a later keystroke’s save is not announced').toHaveText('heard');
});

// ── A SETTING CHANGED IN ANOTHER TAB IS READ HERE, NOT WRITTEN BACK OVER (4 Dec 2026) ──
// A settings save wrote every setting from its own screen, so a tab left open wrote its old tax code over a
// new one at its next keystroke in any setting — Year to Date figures included — and every payslip was priced on it.
test('paycalc: a tax code changed in another tab is read here, and this tab\'s next setting keeps it', async ({ page }) => {
    const errors = collectFatalErrors(page);
    await page.clock.setFixedTime(DAY);
    await openOctober(page, { satH: 8, satM: 0 });
    const b = await appTab(page.context());
    await openOctober(b, null);
    await expect(page.locator('#taxCode')).not.toHaveValue('');
    const before = await page.locator('#taxCode').inputValue();
    const changed = before === '1100L' ? '1150L' : '1100L';
    const netBefore = await page.locator('#netDisplay').textContent();
    const type = (/** @type {import('@playwright/test').Page} */ tab, /** @type {string} */ id, /** @type {string} */ v) =>
        tab.locator(`#${id}`).evaluate((el, val) => { /** @type {HTMLInputElement} */ (el).value = val; el.dispatchEvent(new Event('input', { bubbles: true })); }, v);
    await type(b, 'taxCode', changed);                               // tab B changes the tax code (the card is shut)
    await expect.poll(() => b.evaluate(() => localStorage.getItem('myb_pc_gmiller_code'))).toBe(changed);
    await expect(page.locator('#taxCode'), 'tab A reads it, rather than keeping its old one').toHaveValue(changed);
    // …AND PRICES FROM IT. The box alone is not the estimate: with the re-price taken out of the re-read, tab A showed
    // the new code above a take-home still worked out on the old one, and nothing here failed (test audit, 22 Dec 2026).
    // Both tabs hold the same payslip, so tab B's take-home is the one the new code gives.
    await expect(b.locator('#netDisplay'), 'premise: the new code moves the take-home').not.toHaveText(netBefore ?? '');
    await expect(page.locator('#netDisplay'), 'tab A’s take-home is worked out on the new code, before anything is touched here')
        .toHaveText(await b.locator('#netDisplay').textContent() ?? '');
    await type(page, 'ytdPay', '12345');                             // any setting in tab A now
    await expect.poll(() => page.evaluate(() => localStorage.getItem('myb_pc_gmiller_code')),
        { message: 'tab A’s save wrote its old tax code back' }).toBe(changed);
    expect(errors).toHaveLength(0);
});

// ── A PAGE BACK BRINGS BACK READS IT ALL AGAIN (24 Dec 2026) ──────────────────────────────────────
// The browser can keep this page as it was left and bring it back whole on Back. It is frozen meanwhile and hears no
// `storage` event, so its next setting wrote its old tax code and Year to Date over the ones typed since. A write from
// the page's own script fires no `storage` event either, which is that silence; `pageshow` with `persisted` is the return.
test('paycalc: a page brought back by Back reads the settings changed since, and its next setting keeps them', async ({ page }) => {
    const errors = collectFatalErrors(page);
    await page.clock.setFixedTime(DAY);
    await openOctober(page, { satH: 8, satM: 0 });
    const changed = await page.locator('#taxCode').inputValue() === '1100L' ? '1150L' : '1100L';
    await page.evaluate(([k, code]) => {
        localStorage.setItem('myb_pc_gmiller_code', code);
        localStorage.setItem(k, JSON.stringify({ ...JSON.parse(localStorage.getItem(k) ?? '{}'), satH: 6 }));
    }, [KEY, changed]);
    const back = (/** @type {boolean} */ persisted) => page.evaluate((p) => { window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: p })); }, persisted);
    await back(false);
    await expect(page.locator('#satH'), 'premise: nothing has told this page yet').toHaveValue('8');
    await back(true);
    await expect(page.locator('#taxCode')).toHaveValue(changed);
    await expect(page.locator('#satH'), 'the payslip on screen is read again too').toHaveValue('6');
    await page.locator('#ytdPay').evaluate((el) => { /** @type {HTMLInputElement} */ (el).value = '12345'; el.dispatchEvent(new Event('input', { bubbles: true })); });
    await expect.poll(() => page.evaluate(() => localStorage.getItem('myb_pc_gmiller_code'))).toBe(changed);
    expect(errors).toHaveLength(0);
});

// …AND A PAGE THAT NEVER HEARD, a phone's tab asleep as the other one saved: its next setting saves that setting alone, and Save settings shows what
// changed before it saves anything (2 Jan 2027).
test('paycalc: a page that missed another tab’s settings leaves them, and Save settings shows them first', async ({ page }) => {
    const errors = collectFatalErrors(page);
    await page.clock.setFixedTime(DAY);
    await openOctober(page, { satH: 8, satM: 0, pension: 120 });
    const changed = await page.locator('#taxCode').inputValue() === '1100L' ? '1150L' : '1100L';
    await page.evaluate(([k, code]) => {                          // no `storage` event reaches the page whose own script writes
        localStorage.setItem('myb_pc_gmiller_code', code);
        localStorage.setItem(k, JSON.stringify({ ...JSON.parse(localStorage.getItem(k) ?? '{}'), pension: 130 }));
    }, [KEY, changed]);
    const kept = (/** @type {string} */ k) => page.evaluate(key => localStorage.getItem(`myb_pc_gmiller_${key}`), k);
    await page.locator('#pgLoanCheck').check();                  // the card is open: this year is not checked yet
    await expect.poll(() => kept('pg_loan')).toBe('1');
    expect(await kept('code'), 'its old tax code was put back').toBe(changed);
    await page.locator('#saveSettingsBtn').click();
    await expect(page.locator('#settingsSaveFeedback')).toHaveText('⚠ Not saved — your settings were changed in another tab, and are shown here now. Check them, then save.');
    await expect(page.locator('#taxCode')).toHaveValue(changed);
    await expect(page.locator('#pensionAmt'), 'the payslip is read again with them').toHaveValue(/^130(\.00)?$/);
    await page.locator('#saveSettingsBtn').click();
    await expect(page.locator('#settingsSaveFeedback')).toHaveText('✓ Settings saved');
    expect([await kept('code'), (await stored(page)).pension]).toEqual([changed, 130]);
    expect(errors).toHaveLength(0);
});

// The premium and back pay are neither a setting nor this payslip, so their write was passed over, and this
// tab's card went on without them until its next edit.
test('paycalc: a premium confirmed in another tab is drawn on this tab’s card, and its typed hours stay', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2027-01-20T09:00:00Z'));
    await seedSession(page);
    await page.goto('/paycalc.html');
    await page.locator('#periodSelect').evaluate((el) => {         // January's payslip, which carries the premium
        const january = [.../** @type {HTMLSelectElement} */ (el).options].find((o) => /Jan(uary)? 2027/.test(o.textContent ?? ''));
        /** @type {HTMLSelectElement} */ (el).value = january?.value ?? '';
        el.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await expect(page.locator('#netDisplay')).toHaveText(/£\d/);
    await page.locator('#satH').fill('3');
    await expect(page.locator('#hppAmount'), 'premise').toHaveText('Not estimated yet');
    const b = await appTab(page.context());
    await b.goto('/paycalc-guide.html');                           // any page of the app's: storage is shared
    await b.evaluate(() => localStorage.setItem('myb_pc_gmiller_hpp_actual_2025_26', '843.20'));
    await expect(page.locator('#hppAmount')).toHaveText('£843.20');
    await expect(page.locator('#priorHppActualInput')).toHaveValue('843.20');
    await expect(page.locator('#satH')).toHaveValue('3');
});

// ── …AND NEVER OVER FIGURES STILL ONLY ON SCREEN, NOR SKIPPED FOR THEM ─────────────────────────────
// The read above reloads the payslip from storage, so it stands aside while figures are on screen only: under "Not saved",
// behind an open merge question, or on a page gone unread. It used to be skipped whole and never happen: this tab went on
// pricing with its old settings, and its next setting wrote its old tax code over the other tab's and ended an opt-out
// made there. Each way ends with both tabs showing one take-home, and the other tab's settings still in storage.
//
// Storage is made to refuse in tab A's window alone: writes of THIS payslip's key throw (a full device), or the next read
// of one key does.
const CODE = 'myb_pc_gmiller_code', TIMELINE = 'myb_pc_gmiller_pension_timeline';
/** Type or tick in tab `p`, in a card that may be shut. @param {import('@playwright/test').Page} p @param {string} id @param {string|boolean} v */
const setBox = (p, id, v) => p.locator(`#${id}`).evaluate((el, val) => {
    const box = /** @type {HTMLInputElement} */ (el);
    if (typeof val === 'boolean') { box.checked = val; box.dispatchEvent(new Event('change', { bubbles: true })); }
    else { box.value = val; box.dispatchEvent(new Event('input', { bubbles: true })); }
}, v);
/** In `p`'s window: writes of the payslip's key refused, or (null) taken again. @param {import('@playwright/test').Page} p @param {string|null} key */
const refuseWrites = (p, key) => p.evaluate((k) => {
    const w = /** @type {any} */ (window), real = w.__realSetItem ??= Storage.prototype.setItem;
    Storage.prototype.setItem = k === null ? real : function (key, value) {
        if (key === k) throw new DOMException('quota', 'QuotaExceededError');
        return real.call(this, key, value);
    };
}, key);
/** In `p`'s window: the next read of `key` refused. @param {import('@playwright/test').Page} p @param {string} key */
const refuseNextRead = (p, key) => p.evaluate((k) => {
    const real = Storage.prototype.getItem;
    Storage.prototype.getItem = function (key) {
        if (key !== k) return real.call(this, key);
        Storage.prototype.getItem = real;
        throw new DOMException('busy', 'UnknownError');
    };
}, key);
/** @type {{ name: string, line: string, satH: string, begin: (a: import('@playwright/test').Page) => Promise<void>, end: (a: import('@playwright/test').Page) => Promise<void> }[]} */
const WAYS = [
    { name: 'under "Not saved"', line: '⚠ Not saved — try again', satH: '7',
        begin: async (a) => { await refuseWrites(a, KEY); await a.locator('#satH').fill('7'); },
        end: async (a) => { await refuseWrites(a, null); await a.locator('#saveRetryBtn').click(); } },
    { name: 'behind an open merge question', line: '⚠ Not saved — this payslip was also changed in another tab', satH: '7',
        begin: async (a) => {
            await otherTabWrites(a, { ...(await stored(a)), satH: 5 });
            await a.locator('#satH').fill('7');
            await expect(dialog(a)).toBeVisible();
        },
        end: async (a) => { await dialog(a).locator('.dialog-btn-confirm').click(); } },
    { name: 'on a page gone unread', line: '⚠ We couldn’t load your settings — try again', satH: '4',
        begin: async (a) => { await refuseNextRead(a, 'myb_pc_gmiller_sl_paid_off'); await a.locator('#satH').fill('4'); },
        end: async (a) => { await a.locator('#saveRetryBtn').click(); } },
    { name: 'on a page the re-read itself leaves unread, over "Not saved"', line: '⚠ We couldn’t load your settings — try again', satH: '7',
        begin: async (a) => { await refuseWrites(a, KEY); await a.locator('#satH').fill('7'); await refuseNextRead(a, CODE); },
        end: async (a) => { await refuseWrites(a, null); await a.locator('#saveRetryBtn').click(); } },
];
for (const { name, line, satH, begin, end } of WAYS) {
    test(`paycalc: settings changed in another tab ${name} are read here, keep the figures typed here, and are never written over`, async ({ page }) => {
        const errors = collectFatalErrors(page);
        await page.clock.setFixedTime(DAY);
        await openOctober(page, { satH: 3, satM: 0, pension: null });
        const b = await appTab(page.context());
        await openOctober(b, null);
        const changed = await page.locator('#taxCode').inputValue() === '1100L' ? '1150L' : '1100L';
        await expect(page.locator('#pensionAmt'), 'premise: in the scheme').not.toHaveValue('0.00');

        await begin(page);
        await setBox(b, 'taxCode', changed);
        await setBox(b, 'ytdTax', '1500');
        await setBox(b, 'pensionOptOutCheck', true);                 // out of the scheme from the payslip on screen
        const spell = '[{"from":57,"out":true}]';
        await expect.poll(() => b.evaluate((k) => localStorage.getItem(k), TIMELINE), { message: 'premise' }).toBe(spell);
        await expect(page.locator('#saveStatus'), 'the line about this payslip stands').toHaveText(line);
        await expect(page.locator('#satH'), 'and so do its figures').toHaveValue(satH);

        await end(page);
        await expect(page.locator('#saveStatus')).toHaveText('✓ Entries saved for this payslip');
        expect((await stored(page)).satH, 'the figure typed here is saved').toBe(Number(satH));
        await expect(page.locator('#taxCode'), 'tab A never read tab B’s tax code').toHaveValue(changed);
        await expect(page.locator('#pensionOptOutCheck')).toBeChecked();
        await expect(page.locator('#pensionAmt')).toHaveValue('0.00');
        await expect(b.locator('#satH'), 'premise: tab B shows the same payslip').toHaveValue(satH);
        await expect(page.locator('#netDisplay'), 'the take-home is worked out on tab B’s settings')
            .toHaveText(await b.locator('#netDisplay').textContent() ?? '');

        await setBox(page, 'ytdPay', '12345');                       // any setting here now
        await expect.poll(() => page.evaluate(() => localStorage.getItem('myb_pc_gmiller_ytd_pay_2026_27'))).toBe('12345');
        expect(await page.evaluate((keys) => keys.map(k => localStorage.getItem(k)), [CODE, TIMELINE, 'myb_pc_gmiller_ytd_tax_2026_27']),
            'tab A’s save wrote its old settings back').toEqual([changed, spell, '1500']);
        expect(errors).toHaveLength(0);
    });
}

// A setting this device refused gives way to what the other tab saved, or this tab's next save would write every other
// setting back over it. The card goes on saying it was not saved, so it is not lost without a word.
test('paycalc: another tab’s settings are read over one this device refused, and the card still says it was not saved', async ({ page }) => {
    await page.clock.setFixedTime(DAY);
    await openOctober(page, { satH: 3, satM: 0 });
    const b = await appTab(page.context());
    await openOctober(b, null);
    const [mine, theirs] = await page.locator('#taxCode').inputValue() === '1100L' ? ['1150L', '1257L'] : ['1100L', '1150L'];
    const NOT_KEPT = '⚠ Not saved — this device didn’t keep your settings. Try again.';
    await page.evaluate(() => { const w = /** @type {any} */ (window), p = Storage.prototype; w.__set = p.setItem; p.setItem = () => { throw new DOMException('quota', 'QuotaExceededError'); }; });
    await setBox(page, 'taxCode', mine);
    await expect(page.locator('#settingsSaveFeedback')).toHaveText(NOT_KEPT);
    await page.evaluate(() => { Storage.prototype.setItem = /** @type {any} */ (window).__set; });
    await setBox(b, 'taxCode', theirs);
    await setBox(b, 'pensionOptOutCheck', true);
    await expect(page.locator('#pensionOptOutCheck')).toBeChecked();
    await expect(page.locator('#taxCode')).toHaveValue(theirs);
    await expect(page.locator('#settingsSaveFeedback')).toHaveText(NOT_KEPT);
    const saved = () => page.evaluate((keys) => keys.map(k => localStorage.getItem(k)), [CODE, TIMELINE]);
    const [, spell] = await saved();
    await setBox(page, 'taxCode', mine);                             // tried again, as the card asks
    await expect.poll(saved, { message: 'saved, and nothing of the other tab’s undone' }).toEqual([mine, spell]);
    await expect(page.locator('#settingsSaveFeedback')).not.toHaveText(NOT_KEPT);
});

// The other way round: the box this tab had locked at £0.00 must not stay there, or Retry saves "no pension" as the
// payslip's own figure.
test('paycalc: an opt-out ended in another tab under "Not saved" gives the payslip its own pension back here', async ({ page }) => {
    await page.clock.setFixedTime(DAY);
    await page.addInitScript((k) => { if (localStorage.getItem('__e2e_seeded') === null) localStorage.setItem(k, '[{"from":57,"out":true}]'); }, TIMELINE);
    await openOctober(page, { satH: 3, satM: 0, pension: 120 });
    const b = await appTab(page.context());
    await openOctober(b, null);
    await expect(page.locator('#pensionAmt'), 'premise: locked').toHaveValue('0.00');
    await refuseWrites(page, KEY);
    await page.locator('#satH').fill('7');
    await expect(page.locator('#saveStatus')).toHaveText('⚠ Not saved — try again');
    await setBox(b, 'pensionOptOutCheck', false);
    await expect(page.locator('#pensionAmt')).toHaveValue('120.00');
    await refuseWrites(page, null);
    await page.locator('#saveRetryBtn').click();
    await expect.poll(async () => await stored(page)).toMatchObject({ satH: 7, pension: 120 });
    await expect(b.locator('#satH')).toHaveValue('7');
    await expect(page.locator('#netDisplay')).toHaveText(await b.locator('#netDisplay').textContent() ?? '');
});

// ── ANOTHER TAB'S "No — still deducted" IS READ HERE (shell audit B1, 16 Dec 2026) ─────────────────────
// The settings re-read above painted only a value that was there, and "No — still deducted" is stored as ''.
// Tab A went on showing the loan stop, priced every payslip from it with no loan deduction, and its next
// keystroke in any setting wrote the stop back over tab B's choice. Both halves, through the real page.
test('paycalc: a loan stop cleared in another tab is cleared here, and this tab\'s next setting keeps it cleared', async ({ page }) => {
    const errors = collectFatalErrors(page);
    await page.clock.setFixedTime(DAY);
    await page.addInitScript(() => {
        if (localStorage.getItem('__e2e_seeded_sl') !== null) return;
        localStorage.setItem('__e2e_seeded_sl', '1');
        localStorage.setItem('myb_pc_gmiller_sl', 'plan2');
        localStorage.setItem('myb_pc_gmiller_sl_paid_off', '55');
    });
    await openOctober(page, { satH: 8, satM: 0 });
    const b = await appTab(page.context());
    await openOctober(b, null);
    await expect(page.locator('#slPaidOffFrom'), 'premise: tab A shows the stop').toHaveValue('55');
    const netStopped = await page.locator('#netDisplay').textContent();
    await b.locator('#slPaidOffFrom').evaluate((el) => {       // tab B: "No — still deducted" (the card is shut)
        /** @type {HTMLSelectElement} */ (el).value = ''; el.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await expect.poll(() => b.evaluate(() => localStorage.getItem('myb_pc_gmiller_sl_paid_off'))).toBe('');
    await expect(page.locator('#slPaidOffFrom'), 'tab A still shows the old stop — and prices from it').toHaveValue('');
    // THE PRICING HALF, which the title's "cleared here" had never read: the loan comes off this payslip again, in the
    // take-home tab A shows, before anything is touched in tab A. Tab B holds the same payslip and has just priced it.
    await expect(b.locator('#netDisplay'), 'premise: with the stop cleared the loan is deducted, so the take-home falls')
        .not.toHaveText(netStopped ?? '');
    await expect(page.locator('#netDisplay'), 'tab A deducts the loan again').toHaveText(await b.locator('#netDisplay').textContent() ?? '');
    await page.locator('#taxCode').evaluate((el) => {          // any setting in tab A now
        el.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await expect.poll(() => page.evaluate(() => localStorage.getItem('myb_pc_gmiller_sl_paid_off')),
        { message: 'tab A’s save wrote the old stop back' }).toBe('');
    expect(errors).toHaveLength(0);
});

// ── A RELEASE OR A NOTIFICATION TAP WAITS FOR WORK ON SCREEN ONLY (owner's call O1 on the shell audit) ──────
// Pay registered its service worker with no busy check, so an update's reload or a notification tap took the page
// away from figures under "⚠ Not saved" or an open merge question. What the page answers the worker's "busy?"
// (sw-register.js → answerNotificationTaps) is the same check its update reload waits on.
/** @param {import('@playwright/test').Page} page */
const tapIsHeld = (page) => page.evaluate(() => new Promise(resolve => {
    const ch = new MessageChannel();
    ch.port1.onmessage = (e) => resolve(e.data?.busy);
    navigator.serviceWorker.dispatchEvent(new MessageEvent('message', { data: { type: 'myb-busy?' }, ports: [ch.port2] }));
}));
test('paycalc: a notification tap waits while "Not saved" is up — and never on a normal visit', async ({ page }) => {
    const errors = collectFatalErrors(page);
    await page.clock.setFixedTime(DAY);
    await openOctober(page, { satH: 3, satM: 0 });
    await page.locator('#satH').fill('5');
    await expect(page.locator('#saveStatus')).toHaveText('✓ Entries saved for this payslip');
    expect(await tapIsHeld(page), 'a normal visit, saving as it goes, held a tap').toBe(false);
    await page.evaluate((k) => {
        const real = Storage.prototype.setItem;
        /** @type {any} */ (window).__realSetItem = real;
        Storage.prototype.setItem = function (key, value) {
            if (key === k) throw new DOMException('quota', 'QuotaExceededError');
            return real.call(this, key, value);
        };
    }, KEY);
    await page.locator('#satH').fill('7');
    await expect(page.locator('#saveStatus')).toHaveText('⚠ Not saved — try again');
    expect(await tapIsHeld(page), 'a tap would have taken the page away from the figure under "Not saved"').toBe(true);
    await page.evaluate(() => { Storage.prototype.setItem = /** @type {any} */ (window).__realSetItem; });
    await page.locator('#saveRetryBtn').click();
    await expect(page.locator('#saveStatus')).toHaveText('✓ Entries saved for this payslip');
    expect(await tapIsHeld(page), 'saved again, nothing waits').toBe(false);
    expect(errors).toHaveLength(0);
});
test('paycalc: a notification tap waits while "Changed in another tab" is open', async ({ page }) => {
    await page.clock.setFixedTime(DAY);
    await openOctober(page, { satH: 8, satM: 0 });
    await otherTabWrites(page, { ...(await stored(page)), satH: 3 });
    await page.locator('#satH').fill('6');
    await expect(dialog(page)).toBeVisible();
    expect(await tapIsHeld(page), 'the question was open, and the tap would have answered it by leaving').toBe(true);
});

// ── A PAYSLIP IN THE AWARD WINDOW CLEARED ELSEWHERE RE-PRICES THE LUMP HERE (shell audit, technical debt) ──
// The back-pay lump accrues from SAVED hours. Another tab's write re-priced it here, but its clear only reloaded the
// form: the lump went on counting overtime no longer saved anywhere until this tab's next edit.
test('paycalc: a payslip in the award window cleared in another tab re-prices the back-pay lump here', async ({ page }) => {
    const errors = collectFatalErrors(page);
    await page.clock.setFixedTime(new Date('2026-11-07T09:00:00Z'));
    await seedSession(page);
    await page.addInitScript(() => { localStorage.setItem('myb_pc_ns_migrated', '1'); });
    await page.goto('/paycalc.html?payday=2026-06-05');           // inside the 2026/27 award window
    await expect(page.locator('#netDisplay')).toHaveText(/£\d/);
    const pNum = await page.locator('#periodSelect').inputValue();
    const total = page.locator('#backPayTotalAmt');
    await expect(total).toHaveText(/£\d/);
    const before = await total.textContent();
    await page.locator('#otH').fill('20');
    await expect(total, 'premise: the overtime is in the lump').not.toHaveText(before ?? '');
    const b = await appTab(page.context());
    await b.goto('/paycalc-guide.html');                           // any page of the app's: storage is shared
    await b.evaluate((k) => localStorage.removeItem(k), `myb_pc_gmiller_p${pNum}`);
    await expect(page.locator('#otH'), 'premise: this tab follows the clear').toHaveValue('');
    await expect(total, 'the lump went on counting the cleared overtime').toHaveText(before ?? '');
    expect(errors).toHaveLength(0);
});

// FIGURES THE DEVICE WOULD NOT KEEP ARE ON THIS PAGE ALONE (audit, 26 Dec 2026). A reload and a notification tap both
// waited for them; the arrows did not, and the year fill, which reads storage, wrote the calendar's over them.
test('paycalc: figures under "Not saved" come back when their payslip does, and the year fill leaves them alone', async ({ page }) => {
    const errors = collectFatalErrors(page);
    const pc = await openInvented(page, { name: 'K. Keptexample', clock: '2026-11-07T09:00:00Z', payday: '2026-10-23' });
    await page.evaluate((k) => {
        const w = /** @type {any} */ (window), set = Storage.prototype.setItem;
        w.__refuse = true;
        Storage.prototype.setItem = function (/** @type {string} */ a, /** @type {string} */ b) { if (w.__refuse && a === k) throw new DOMException('full', 'QuotaExceededError'); set.call(this, a, b); };
    }, `${pc}p57`);
    const status = page.locator('#saveStatus'), saturday = page.locator('#satH');
    await page.locator('#rdwH').fill('5');
    await expect(status).toHaveText('⚠ Not saved — try again');
    const gold = (await saturday.getAttribute('class'))?.includes('roster-suggested'), net = await page.locator('#netDisplay').textContent();
    await page.locator('#prevBtn').click();
    await expect(page.locator('#rdwH')).not.toHaveValue('5');
    await page.locator('#nextBtn').click();
    await expect(page.locator('#rdwH')).toHaveValue('5');
    await expect(page.locator('#netDisplay')).toHaveText(/** @type {string} */ (net));
    await expect(status).toHaveText('⚠ Not saved — try again');
    expect(gold, 'premise: the calendar’s Saturday was gold').toBe(true);
    await expect(saturday, 'a calendar figure came back as if typed').toHaveClass(/roster-suggested/);
    // Storage works again, and the year is filled before anything is retried.
    await page.evaluate(() => { /** @type {any} */ (window).__refuse = false; });
    await page.locator('#fillYearBtn').click();
    await expect(page.locator('#ytdYearSoFar .yearso-receipt')).toContainText('Left alone: 23 Oct');
    await expect(page.locator('#rdwH')).toHaveValue('5');
    await page.locator('#saveRetryBtn').click();
    await expect.poll(() => page.evaluate(k => JSON.parse(localStorage.getItem(k) ?? 'null')?.rdwH, `${pc}p57`)).toBe(5);
    expect(errors).toHaveLength(0);
});

// A session can run out with the page open. Nobody signed in then read as a full-time CEA, priced AND saved.
test('paycalc: a sign-in that runs out with the page open still prices the person it was opened for', async ({ page }) => {
    const errors = collectFatalErrors(page);
    await openInvented(page, { name: 'S. Sessionexample', clock: '2026-11-07T09:00:00Z', payday: '2026-11-20', fields: { role: 'CES' }, seed: { p58: savedHours() } });
    const net = page.locator('#netDisplay'), before = /** @type {string} */ (await net.textContent());
    await page.evaluate(() => { const s = JSON.parse(localStorage.getItem('myb_admin_session') ?? '{}'); localStorage.setItem('myb_admin_session', JSON.stringify({ ...s, expiry: Date.now() - 1000 })); });
    await page.locator('#satH').fill('9');
    await expect(net).not.toHaveText(before);
    await page.locator('#satH').fill('8');
    await expect(net, 'priced as somebody else').toHaveText(before);
    expect(errors).toHaveLength(0);
});

test('paycalc: the other tab saving again while the question is open is asked about afresh, never written over', async ({ page }) => {
    const errors = collectFatalErrors(page);
    const pc = await openInvented(page, { name: 'A. Againexample', clock: '2026-11-07T09:00:00Z', payday: '2026-10-23', seed: { p57: savedHours() } });
    /** Another tab, unheard here. @param {number} h */
    const elsewhere = h => page.evaluate(([k, v]) => localStorage.setItem(k, JSON.stringify({ ...JSON.parse(localStorage.getItem(k) ?? '{}'), satH: +v })), [`${pc}p57`, String(h)]);
    const dialog = page.locator('.dialog-overlay.visible'), saved = () => page.evaluate(k => JSON.parse(localStorage.getItem(k) ?? '{}').satH, `${pc}p57`);
    await elsewhere(4);
    await page.locator('#satH').fill('6');
    await expect(dialog).toContainText('Rostered Saturday: 4 hrs in the other tab, 6 hrs on this screen');
    await elsewhere(5);
    await dialog.locator('.dialog-btn-confirm').click();
    await expect(dialog).toContainText('Rostered Saturday: 5 hrs in the other tab, 6 hrs on this screen');
    expect(await saved(), 'the newer figure was written over unasked').toBe(5);
    await dialog.locator('.dialog-btn-confirm').click();
    await expect.poll(saved).toBe(6);
    expect(errors).toHaveLength(0);
});

// A DEDUCTION KEEPS ITS MINUS through the two roads back to the form that are not a plain load. The box holds the figure without its sign, which is
// beside it, so a road that brings the one without the other turns £50 off into £50 on.
test('another tab’s £50 off is still £50 off after this tab’s next edit', async ({ page }) => {
    const KEY = `${await openInvented(page, { name: 'D. Deductexample', clock: '2026-10-22T09:00:00Z', payday: '2026-10-23', seed: { p57: savedHours() } })}p57`;
    const stored = () => page.evaluate(k => JSON.parse(localStorage.getItem(k) ?? 'null'), KEY);
    await page.evaluate(k => localStorage.setItem(k, JSON.stringify({ ...JSON.parse(localStorage.getItem(k) ?? '{}'), otherAdj: -50 })), KEY);
    await page.locator('#sunH').fill('5');
    await expect.poll(async () => (await stored())?.sunH).toBe(5);
    await page.locator('#otH').fill('1');
    await expect.poll(async () => (await stored())?.otH).toBe(1);
    expect((await stored()).otherAdj).toBe(-50);
});

test('£50 off that this device would not keep is £50 off when its payslip is opened again', async ({ page }) => {
    const pc = await openInvented(page, { name: 'H. Heldexample', clock: '2026-11-07T09:00:00Z', payday: '2026-10-23', seed: { p57: savedHours() } });
    await page.evaluate(k => { const set = Storage.prototype.setItem, w = /** @type {any} */ (window); w.__refuse = true;
        Storage.prototype.setItem = function (a, b) { if (w.__refuse && a === k) throw new DOMException('full', 'QuotaExceededError'); return set.call(this, a, b); }; }, `${pc}p57`);
    await page.locator('#hoursShowMore').click();
    await page.locator('#otherAdj').fill('50');
    await page.locator('#adjSignBtn').click();
    await expect(page.locator('#adjSignBtn')).toHaveText('−');
    await expect(page.locator('#saveStatus')).toContainText('Not saved');
    const net = await page.locator('#netDisplay').textContent() ?? '';
    await page.locator('#nextBtn').click();
    await page.evaluate(() => { /** @type {any} */ (window).__refuse = false; });
    await page.locator('#prevBtn').click();
    await expect(page.locator('#otherAdj')).toHaveValue(/^50/);
    await expect(page.locator('#adjSignBtn')).toHaveText('−');
    await expect(page.locator('#netDisplay')).toHaveText(net);
    await expect.poll(() => page.evaluate(k => JSON.parse(localStorage.getItem(k) ?? '{}').otherAdj, `${pc}p57`)).toBe(-50);
});

test('a row typed on one payslip is still filled from the calendar on the next', async ({ page }) => {
    await openInvented(page, { name: 'T. Touchexample', clock: '2026-11-07T09:00:00Z', payday: '2026-11-20' });
    const sat = page.locator('#satH');
    await expect(sat).toHaveClass(/roster-suggested/);
    const own = await sat.inputValue();
    await page.locator('#prevBtn').click();
    await expect(page.locator('#rosterStateBadge')).toHaveText(/Includes recorded changes/);
    await sat.fill('3');
    await page.locator('#nextBtn').click();
    await expect(sat).toHaveValue(own);
    await expect(sat).toHaveClass(/roster-suggested/);
});

// A BROWSER THAT LOADS A PAGE AGAIN PUTS ITS SELECTS AND TICKS BACK TO WHAT THEY WERE, after the app has filled them, and says nothing: this page named January and drew
// January's pay while its picker, which a save reads, held the payslip it was left on. Hours typed then went there (1 Jan 2027). `autocomplete="off"` stops it.
test('back on Pay after the browser let the page go: what is typed is saved on the payslip it names, never the one it was left on', async ({ page }) => {
    const pc = await openInvented(page, { name: 'B. Backexample', clock: '2027-01-08T09:00:00Z', payday: '2027-01-15' });
    await page.goto('/paycalc.html');
    await expect(page.locator('#netDisplay')).toHaveText(/£\d/);
    const picker = page.locator('#periodSelect'), now = await picker.inputValue();
    await page.locator('#prevBtn').click();
    await expect(picker).not.toHaveValue(now);
    await page.goto('/paycalc-guide.html');
    await page.goBack();
    await expect(page.locator('#netDisplay')).toHaveText(/£\d/);
    await expect(picker).toHaveValue(now);
    await page.locator('#otH').fill('4');
    await page.locator('#otH').blur();
    await expect.poll(() => page.evaluate(k => JSON.parse(localStorage.getItem(k) ?? '{}').otH, `${pc}p${now}`)).toBe(4);
});

// THE ONLY PLACE THE APP ASKS THE BROWSER TO KEEP PAY DATA (owner; ls.js): without it a phone short of room may delete the whole history (no test held the call, 1 Jan 2027).
test('with pay data on this device, the browser is asked once to keep it', async ({ page }) => {
    await page.addInitScript(() => { const w = /** @type {any} */ (window); w.__asked = 0;
        Object.defineProperty(navigator, 'storage', { configurable: true, value: { persist: async () => { w.__asked++; return true; }, persisted: async () => false } }); });
    await openInvented(page, { name: 'P. Persistexample', clock: '2026-11-07T09:00:00Z', payday: '2026-10-23', seed: { p57: savedHours() } });
    await expect.poll(() => page.evaluate(() => /** @type {any} */ (window).__asked)).toBe(1);
});

test('the last hours emptied by hand: "No special-rate hours" stays theirs to tick', async ({ page }) => {
    await openInvented(page, { name: 'E. Emptyexample', clock: '2026-11-07T09:00:00Z', payday: '2026-10-23', fields: { rosterType: 'fixed', currentWeek: 4 },
        seed: { p57: savedHours({ satH: 0, otH: 0, otM: 0, rdwH: 8 }) } });
    await expect(page.locator('#ytdYearSoFar')).toContainText('1 of 8');
    await page.locator('#rdwH').fill('');
    await expect(page.locator('#ytdYearSoFar')).toContainText('0 of 8');
    await expect(page.locator('#noSpecialCheck')).not.toBeChecked();
});

test('the payslip a new starter joined in says why it is short, and its calendar link opens on its own dates', async ({ page }) => {
    await openInvented(page, { name: 'J. Shortexample', clock: '2026-11-07T09:00:00Z', payday: '2026-06-05', fields: { startDate: new Date(2026, 4, 5) } });
    await expect(page.locator('#joinerNotice')).toContainText('You joined on 5 May 2026');
    await expect(page.locator('#rosterViewLink')).toHaveAttribute('href', /\?date=2026-05-03$/);
});

/**
 * paycalc-backup.spec.js — the Pay Calculator (paycalc.html): backing up and restoring pay data, the
 * share sheet, and a browser that will not save.
 *
 * What more than one paycalc-*.spec.js file needs is in paycalc-helpers.js, including the roster rows
 * chosen by shape.
 * Some tests still sign in as a long-standing roster row by name; payroll-anonymity.test.mjs keeps any
 * payroll figure from being written beside one.
 */
import { test, expect, withInventedMember } from './fixtures.js';
import { atRest, collectFatalErrors, seedSession } from './helpers.js';
import { OLD_PAY_SAVED } from '../storage-keys.js';
import { PT_QUIET, watchNoticeDecision, noticeDecided, payPageReady, openInvented, savedHours } from './paycalc-helpers.js';
import { memberSlug } from '../paycalc-migrations.js';
import { readFile } from 'node:fs/promises';

// Back up your pay data (v19.16)
// A restore REPLACES a member's entire pay history, and the rules that decide whether to do it are
// unit-tested in paycalc-transfer.test.mjs. What no unit test can prove is the WIRING — that the
// paste box reaches the ladder, that the confirmation actually gates the write, and that the data
// survives the reload. That gap is exactly the one the v19.13 tips crash fell through (a static
// suite passed; a human pressing the button found it), so the destructive path gets a real browser.

/** Paste a backup into the card, opening the fold its box sits in. @param {import('@playwright/test').Page} page @param {string} text */
async function pasteBackup(page, text) {
    if (!await page.locator('#ptPaste').isVisible()) await page.locator('#ptPasteFold summary').click();
    await page.locator('#ptPaste').fill(text);
}

/**
 * THE PAGE HAS STOPPED GROWING — waited for, never slept past (test audit, 22 Dec 2026). The deep-link tests below measure
 * where the card LANDS, and the page keeps growing after the first scroll (the period band, the calendar's rows and the
 * result card arrive late; card-collapse.js → `openCardNamedByHash` follows that growth). A 900 ms sleep was a guess a slow
 * runner lost in either direction, so the growth is the condition: the payslip priced and the calendar read answered,
 * then the document the same height on two looks two frames apart.
 * @param {import('@playwright/test').Page} page
 */
async function pageHasGrown(page) {
    await payPageReady(page);
    await expect.poll(() => page.evaluate(() => new Promise((done) => {
        const before = document.documentElement.scrollHeight;
        requestAnimationFrame(() => requestAnimationFrame(() => done(document.documentElement.scrollHeight === before)));
    })), { message: 'the page never stopped growing' }).toBe(true);
}
/** The card's top edge once it is there to measure. @param {import('@playwright/test').Locator} card */
const topOf = async (card) => (await card.boundingBox())?.y ?? Infinity;
/** Where the card landed: its top edge, or 0 once the page's end is reached. It is the page's LAST card, and with nothing
 *  saved the page ends 283px under its top: no scroll left is a landing, and the drift these tests are for had 605px of it.
 *  @param {import('@playwright/test').Page} page @param {import('@playwright/test').Locator} card */
const landedAt = async (page, card) => (await page.evaluate(() => document.documentElement.scrollHeight - innerHeight - scrollY)) < 1 ? 0 : topOf(card);

test('paycalc: the Settings deep link lands on the backup card OPEN', async ({ page }) => {
    // A bare fragment jump would scroll to a collapsed header, which reads as a dead link.
    // The viewport is pinned to a phone DELIBERATELY: the landing-position assertion below only
    // reproduces the drift on a single-column layout. On desktop the card sits in the col-3 sidebar
    // and never moves, so the project's default viewport made this test pass either way.
    await page.setViewportSize({ width: 390, height: 844 });
    await seedSession(page);
    await page.addInitScript(PT_QUIET);
    await page.goto('/paycalc.html#payTransferCard');
    await expect(page.locator('#payTransferBody')).toHaveClass(/open/);
    await expect(page.locator('#ptRestoreNew'), 'the card has painted: nothing is saved here').toBeVisible();

    // Landing POSITION, not just state. One scrollIntoView is not enough — the calculator keeps
    // laying out afterwards and the card drifts back down (measured at y=681 of an 844px viewport,
    // with 605px of scroll still available, i.e. the page had not bottomed out). Anything below
    // roughly a third of the viewport means the correction has regressed.
    await pageHasGrown(page);
    // VISIBLE before positioned (Sep 2026). A hidden card has no box, and `box.y` on null failed this test with a TypeError:
    // a failure by accident, which protects by accident. A throwaway prototype that hid the card behind a disclosure
    // control showed it: the body still gained `.open`, every scroll correction was a no-op against `display: none`, and
    // the member landed at the top of the page with nothing to say why. (Not adopted: DECISIONS.md, "More pay tools".)
    const card = page.locator('#payTransferCard');
    await expect(card, 'the backup card must be visible before its landing position means anything').toBeVisible();
    const vh = page.viewportSize().height;
    await expect.poll(() => landedAt(page, card), { message: `where the card landed, of ${vh}px (0: the page's end is reached)` }).toBeLessThan(vh / 3);
});

// THE TAKE-HOME BAR'S SPACE CAN ARRIVE LAST: 67px of PADDING on <body>, which a watch of the body's content box never
// heard of (a slow WebKit run, 25 Dec 2026, left the card 349px down with 67px of scroll to spare). The bar's report is
// held until the card has landed. The card is opened FIRST: one still opening brings itself back up whatever is watched,
// and this way the bar comes two frames into the watch's four seconds on any runner.
test('paycalc: the backup card keeps its landing when the take-home bar reserves its space last', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await seedSession(page);
    await page.addInitScript(PT_QUIET);
    await page.addInitScript(() => {
        /** @type {(() => void)[] | null} */ let held = [];
        const Real = window.IntersectionObserver;
        window.IntersectionObserver = class extends Real {
            constructor(/** @type {IntersectionObserverCallback} */ report, /** @type {IntersectionObserverInit} */ init) {
                super((entries, observer) => { if (held) held.push(() => report(entries, observer)); else report(entries, observer); }, init);
            }
        };
        /** @type {any} */ (window).__letObserversReport = () => { const waiting = held ?? []; held = null; waiting.forEach(run => run()); };
    });
    await page.goto('/paycalc.html');
    await pageHasGrown(page);
    const card = page.locator('#payTransferCard');
    await page.locator('#payTransferToggle').click();
    await expect(page.locator('#payTransferBody')).toHaveClass(/open/);
    await atRest(page);
    await page.locator('#setupRestore').getByRole('link', { name: 'Move Your Pay Data' }).click();   // the watch starts here
    const before = await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => {
        done({ atPageEnd: document.documentElement.scrollHeight - innerHeight - scrollY < 1, bar: document.body.classList.contains('sticky-active') });
        /** @type {any} */ (window).__letObserversReport();
    }))));
    expect(before, 'premise: the card had landed, with no bar yet').toEqual({ atPageEnd: true, bar: false });
    await expect(page.locator('body'), 'premise: the bar has reserved its space').toHaveClass(/sticky-active/);
    await expect.poll(() => landedAt(page, card), 'the card is brought back up as the page’s foot grows').toBe(0);
});

// The Year to Date card's deep link (v24.86)
// The Calendar's Year to Date notice that first linked here was retired on 22 Nov 2026 with the October
// timetable notice; the link it used, paycalc.html#payslipCard, is still the Pay page's own route to the
// card (back pay's too). Clock pinned inside the Pay page's notice's life — the Holiday Pay Premium notice,
// 25 Dec 2026 – 15 Jan 2027 (its fifth run) — so it does not silently retire
// and leave this proving nothing.
const PAY_NOTICE_DAY = new Date('2026-12-28T09:00:00Z');

test('paycalc: the Year to Date card\'s deep link lands on that card OPEN, and the Pay notice stays out of its way', async ({ page }) => {
    // Phone width for the same reason as the backup card's deep link above: on one column the card
    // sits far down a page that keeps growing after load, which is what the correction is for.
    await page.setViewportSize({ width: 390, height: 844 });
    await page.clock.setFixedTime(PAY_NOTICE_DAY);
    await seedSession(page);   // G. Miller, a member the premium notice is for
    await page.addInitScript(() => {
        localStorage.setItem('myb_pc_ns_migrated', '1');
        // The Pay page's own notice, UNSEEN — on a clean device it opens (paycalc-notices.spec.js
        // proves it). Arriving by this link must keep it off the card the link opened.
        localStorage.removeItem('myb_pc_hpp_notice_2526_5_shown');
    });
    await watchNoticeDecision(page);
    await page.goto('/paycalc.html#payslipCard');
    await expect(page.locator('#payslipCardBody')).toHaveClass(/open/);

    await pageHasGrown(page);
    const card = page.locator('#payslipCard');
    await expect(card, 'the card must be visible before its landing position means anything').toBeVisible();
    const vh = page.viewportSize().height;
    await expect.poll(() => topOf(card), { message: `where the card landed, of ${vh}px` }).toBeLessThan(vh / 3);

    // Never opened over the box it asks the member to fill — and NOT flagged seen (App Notices
    // review, 24 Nov 2026): a link that opened a card is any link, and the notice waits for a load
    // without one.
    await noticeDecided(page);
    await expect(page.locator('#hppNoticeLb.visible')).toHaveCount(0);
    expect(await page.evaluate(() => localStorage.getItem('myb_pc_hpp_notice_2526_5_shown'))).toBeNull();
    await page.goto('/paycalc.html');
    await expect(page.locator('#hppNoticeLb.visible'), 'a load with no link gets it').toBeVisible();
});

test('paycalc: a long confirm dialog keeps its own buttons on screen', async ({ page }) => {
    // A SHARED-OVERLAY rule, exercised here because this is where a genuinely long message occurs.
    // `.dialog-lb-content` had no height cap while every message was two lines; the restore
    // confirmation now itemises both sides of a replace, and measured at 360x640 with a full
    // namespace it reached 616px of 640 — one more tax year from putting Cancel and Replace off
    // the bottom with no way to scroll to them. A modal nobody can dismiss is the worst failure a
    // modal has. No static test can see this: it is a rendered height against a viewport.
    await page.setViewportSize({ width: 360, height: 640 });
    await seedSession(page, 'G. Miller');
    await page.addInitScript(PT_QUIET);
    await page.addInitScript(() => {
        localStorage.setItem('myb_pc_gmiller_p16', '{"satH":7}');
        localStorage.setItem('myb_pc_gmiller_bp_state_2025_26', '{}');
        localStorage.setItem('myb_pc_gmiller_pension_timeline', '[{"from":56,"out":true}]');
        localStorage.setItem('myb_pc_gmiller_actuals', '{}');
        localStorage.setItem('myb_pc_gmiller_snap_16', '{}');
    });
    await page.goto('/paycalc.html#payTransferCard');
    await expect(page.locator('#payTransferBody')).toHaveClass(/open/);

    // A deliberately maximal backup: many payslips, four tax years, and damage to report.
    await pasteBackup(page, JSON.stringify({
        format: 'myb-paycalc-backup', version: 1, member: 'G. Miller', slug: 'gmiller',
        data: Object.fromEntries([
            ...Array.from({ length: 13 }, (_, i) => [`myb_pc_gmiller_p${20 + i}`, '{"satH":1']),
            ['myb_pc_gmiller_setup_2022_23', '1'], ['myb_pc_gmiller_bp_state_2023_24', '{}'],
            ['myb_pc_gmiller_ytd_src_2024_25', '5'], ['myb_pc_gmiller_hpp_actual_2026_27', '1'],
        ]),
    }));
    await page.locator('#ptPasteGo').click();
    const confirm = page.locator('.dialog-btn-confirm');
    await expect(confirm).toBeVisible();
    const btn = await confirm.boundingBox();
    expect(btn.y + btn.height, `confirm button bottom at ${Math.round(btn.y + btn.height)} of 640`)
        .toBeLessThanOrEqual(640);

    // The consequence and the damage warning must be READ, not scrolled to. Detail may sit below
    // the fold; a consequence may not, so both lead the message.
    const msg = page.locator('.dialog-message');
    // Measured, not counted: the words must sit inside the part of the message on screen before any scroll.
    const seen = (/** @type {RegExp} */ re) => msg.evaluate((el, src) => {
        const text = /** @type {Text} */ (el.firstChild), at = new RegExp(src).exec(el.textContent ?? '');
        if (!at) return 'not said';
        const r = document.createRange(); r.setStart(text, at.index); r.setEnd(text, at.index + at[0].length);
        return r.getBoundingClientRect().bottom <= el.getBoundingClientRect().bottom ? 'on screen' : 'below the fold';
    }, re.source);
    for (const re of [/replaces what is on this device, and you can undo it/, /You would lose/, /damaged and will not open/])
        expect(await seen(re), String(re)).toBe('on screen');
    await expect(page.locator('.dialog-btn-cancel'), 'the button the message names').toHaveText('Cancel');
    await expect(confirm).toHaveText('Replace my pay data');

    await page.locator('.dialog-btn-cancel').click();
    await expect(page.locator('#ptStatus')).toContainText('Nothing was changed');
});

test('paycalc: the card itemises what is here, and the dialog names BOTH sides', async ({ page }) => {
    // The inventory RULES are unit-tested in paycalc-inventory.test.mjs. What only a browser can
    // show is that the card asks them at all, and that the destructive dialog states what is being
    // destroyed — which until v22.14 it did not: it named one count about the incoming file and
    // nothing whatsoever about the pay history it was replacing.
    await seedSession(page, 'G. Miller');
    await page.addInitScript(PT_QUIET);
    await page.addInitScript(() => {
        localStorage.setItem('myb_pc_gmiller_p16', '{"satH":7,"satM":30}');
        localStorage.setItem('myb_pc_gmiller_bp_state_2025_26', '{"inc":true}');
        localStorage.setItem('myb_pc_gmiller_pension_timeline', '[{"from":56,"out":true}]');
    });
    await page.goto('/paycalc.html#payTransferCard');
    await expect(page.locator('#payTransferBody')).toHaveClass(/open/);

    // The card no longer folds four features into "plus your settings".
    const items = page.locator('#ptInventory li');
    await expect(items).not.toHaveCount(0);
    const listed = (await items.allTextContents()).join(' | ');
    expect(listed, listed).toMatch(/1 payslip of entered figures/);
    // The app confirms the CURRENT tax year during boot, so the device legitimately holds two
    // years here — which is itself the fix working: `setup_<year>` was one of the four kinds the
    // old count could not see at all.
    expect(listed, listed).toMatch(/Tax years? .*2025\/26/);
    expect(listed, listed).toMatch(/Back pay/);
    expect(listed, listed).toMatch(/Pension/);

    // A backup of a DIFFERENT shape — one payslip, a different tax year — so the two halves of the
    // dialog cannot both be satisfied by the same string.
    await pasteBackup(page, JSON.stringify({
        format: 'myb-paycalc-backup', version: 1, member: 'G. Miller', slug: 'gmiller',
        data: {
            'myb_pc_gmiller_p20': '{"satH":1,"satM":0}',
            'myb_pc_gmiller_p21': '{"satH":2,"satM":0}',
            'myb_pc_gmiller_hpp_actual_2026_27': '1843.01',
        },
    }));
    await page.locator('#ptPasteGo').click();
    const msg = page.locator('.dialog-message');
    // What goes is NAMED — p16 (before the payday grid begins, so by number), back pay and the pension history are here and not in the copy.
    await expect(msg).toContainText('You would lose, because the copy doesn’t have them:');
    await expect(msg).toContainText('Payslip 16');
    await expect(msg).toContainText('Back pay 2025/26');
    await expect(msg).toContainText('The copy holds:');
    await expect(msg).toContainText('2 payslips of entered figures');
    // "Tax year 2026/27" — singular, and only true of the backup half: the incoming file's one
    // year is revealed solely by an `hpp_actual` key, which the pre-v22.14 count could not see.
    await expect(msg).toContainText('Tax year 2026/27');

    // Cancel: nothing written, and the card says so.
    await page.locator('.dialog-btn-cancel').click();
    await expect(page.locator('#ptStatus')).toContainText('Nothing was changed');
    expect(await page.evaluate(() => localStorage.getItem('myb_pc_gmiller_p20'))).toBeNull();
});

test('paycalc: backup → restore round trip survives the reload', async ({ page }) => {
    await seedSession(page, 'G. Miller');
    // The payload key is written AFTER load, never in an init script: addInitScript re-runs on the
    // post-restore reload, so a seeded value reappears on its own and the test passes even with the
    // restore's write deleted. (Confirmed the hard way — the first version of this test did exactly
    // that.) Written here, the restore is the only thing that can put the figure back.
    await page.addInitScript(PT_QUIET);
    await page.goto('/paycalc.html#payTransferCard');
    await expect(page.locator('#payTransferBody')).toHaveClass(/open/);
    await page.evaluate(() => localStorage.setItem('myb_pc_gmiller_p16', '{"satH":7,"satM":30}'));

    const backup = await page.evaluate(async () => {
        const m = await import('/paycalc-transfer.js');
        const mig = await import('/paycalc-migrations.js');
        const keys = m.selectBackupKeys(Object.keys(localStorage), mig.pcPrefix());
        const entries = Object.fromEntries(keys.map(k => [k, localStorage.getItem(k)]));
        return JSON.stringify(m.buildBackup({
            entries, member: 'G. Miller', slug: 'gmiller',
            appVersion: 'x', exportedAt: '2026-07-29T00:00:00.000Z', prefix: mig.pcPrefix(),
        }));
    });
    expect(backup).toContain('myb_pc_gmiller_p16');

    // After the backup was made: the payslip in it changes, and a payslip the backup does NOT hold is saved. A restore is
    // a REPLACE (paycalc.md invariant 10), so the second must be gone afterwards — left beside the backup's figures it
    // is a merge reported as "Restored", and nothing here failed with the surplus delete taken out (test audit, 22 Dec 2026).
    await page.evaluate(() => {
        localStorage.setItem('myb_pc_gmiller_p16', '{"satH":0,"satM":0}');
        localStorage.setItem('myb_pc_gmiller_p20', '{"satH":9,"satM":0}');
        localStorage.setItem('myb_from_old_address', 'old-pay');   // they came in through the closed address
    });
    await pasteBackup(page, backup);
    // The card reloads the page 800ms after a successful restore. WAIT FOR THAT NAVIGATION, never a
    // fixed sleep: the old `waitForTimeout(1200)` raced it — on a slow CI runner the reload was
    // still in flight when the sleep ended, so the localStorage read below landed mid-navigation
    // and died with "Execution context was destroyed". It was the suite's most frequent WebKit
    // flake (three sightings), and the flake was REAL information about the test, not the engine:
    // a sleep is a bet about someone else's timer. The listener is armed before the click that can
    // trigger the reload, so it cannot miss a fast one either.
    const reloaded = page.waitForEvent('load');
    await page.locator('#ptPasteGo').click();
    await page.locator('.dialog-btn-confirm').click();      // "Replace my pay data" — the write is gated on this
    await expect(page.locator('#ptStatus')).toContainText('Restored 1 payslip. Reloading…');
    await reloaded;
    expect(await page.evaluate(() => localStorage.getItem('myb_from_old_address')), 'the Calendar would still say their figures haven’t moved').toBe('old');
    expect(await page.evaluate(() => localStorage.getItem('myb_pc_gmiller_p16')))
        .toBe('{"satH":7,"satM":30}');
    expect(await page.evaluate(() => localStorage.getItem('myb_pc_gmiller_p20')),
        'a payslip the backup does not hold is gone: replaced, never merged').toBeNull();
});

// THE WHOLE ROUND TRIP THROUGH THE CARD'S OWN CONTROLS, ON A SHARED DEVICE (test audit, 22 Dec 2026)
// Every restore above pastes a backup the TEST built, as one member alone on the device. So nothing drove the two
// controls a member actually uses — Download backup, then Restore from a file (`#ptFile`, which no test touched) — and
// nothing had a colleague's pay data on the device while either ran. Three lines of the card could be wrong with every
// test green: the namespace the download collects from, the namespace the restore replaces over (the bare `myb_pc_`
// there deletes the colleague's whole pay history as "surplus"), and the surplus delete itself. Here the file the
// button gives is the file restored, what comes back is compared key for key with what was there when it was made,
// the take-home is read before and after, and the colleague's keys are compared whole (paycalc.md invariants 3 and 10).
test('paycalc: Download backup then Restore from a file puts back exactly this member’s pay data, and touches nothing of a colleague’s', async ({ page }) => {
    const errors = collectFatalErrors(page);
    const colleague = await withInventedMember(page, { name: 'Z. Backexample', currentWeek: 3, rosterType: 'main', role: 'CEA' });
    const theirs = `myb_pc_${memberSlug(colleague)}_`;
    /** @type {Record<string, string>} */
    const THEIRS = Object.fromEntries(Object.entries({
        setup: '1', setup_2026_27: '1', code: 'BR', sl: 'plan2', p53: savedHours({ satH: 30 }), p54: savedHours({ satH: 31, rdwH: 24 }),
        p55: savedHours({ otH: 12 }), ytd_pay_2026_27: '12000', ytd_tax_2026_27: '2400', ytd_src_2026_27: '53',
    }).map(([k, v]) => [`${theirs}${k}`, v]));
    await page.addInitScript((kv) => {
        if (sessionStorage.getItem('__colleague_seeded')) return;
        sessionStorage.setItem('__colleague_seeded', '1');
        for (const [k, v] of Object.entries(kv)) localStorage.setItem(k, v);
    }, THEIRS);
    await fakeShareDevice(page, ANDROID_UA);         // the download path on every engine
    const pc = await openInvented(page, { name: 'B. Backexample', clock: '2026-07-15T09:00:00Z', payday: '2026-07-31',
        size: { width: 1366, height: 768 }, seed: { p53: savedHours({ satH: 6 }), p54: savedHours() } });
    expect(pc.length, 'premise: the two namespaces are one length, so a slice by length would line up').toBe(theirs.length);
    /** Every key under a namespace, with its value. @param {string} pre */
    const held = (pre) => page.evaluate((p) => Object.fromEntries(Object.keys(localStorage)
        .filter(k => k.startsWith(p)).sort().map(k => [k, localStorage.getItem(k)])), pre);

    await expect(page.locator('#satH')).toHaveValue('8');
    const net = await page.locator('#netDisplay').textContent();
    await page.locator('#payTransferToggle .collapse-chevron').click();
    await expect(page.locator('#ptDownload')).toBeVisible();
    const mine = await held(pc);
    expect(Object.keys(mine).filter(k => /_p\d+$/.test(k)), 'premise: the member’s two payslips').toEqual([`${pc}p53`, `${pc}p54`]);

    // DOWNLOAD: the file holds this member's keys, each with its value, and not one key more.
    const [download] = await Promise.all([page.waitForEvent('download'), page.locator('#ptDownload').click()]);
    const file = await readFile(/** @type {string} */ (await download.path()));
    const blob = JSON.parse(file.toString('utf8'));
    expect({ member: blob.member, slug: blob.slug }).toEqual({ member: 'B. Backexample', slug: memberSlug('B. Backexample') });
    expect(Object.keys(blob.data).filter(k => !k.startsWith(pc)), 'a key that is not this member’s, in their backup').toEqual([]);
    expect(blob.data, 'the file is this member’s pay data, key for key').toEqual(mine);
    expect(blob.counts.periods).toBe(2);
    // COPY AS TEXT carries the same data (its success was never read: only that a refused read copies nothing).
    await page.evaluate(() => {
        const w = /** @type {any} */ (window);
        w.__copied = [];
        Object.defineProperty(navigator, 'clipboard', { configurable: true,
            value: { writeText: async (/** @type {string} */ t) => { w.__copied.push(t); } } });
    });
    await page.locator('#ptCopy').click();
    await expect(page.locator('#ptSaveStatus')).toContainText('Copied.');
    expect(JSON.parse(await page.evaluate(() => /** @type {any} */ (window).__copied[0])).data, 'the copied text is the same backup').toEqual(mine);

    // SINCE THE BACKUP: a figure in it is changed on the page, and a payslip it does not hold is saved.
    await page.locator('#satH').fill('3');
    await expect.poll(() => page.evaluate(k => JSON.parse(localStorage.getItem(k) ?? '{}').satH, `${pc}p54`)).toBe(3);
    await expect(page.locator('#netDisplay'), 'premise: the changed figure moved the take-home').not.toHaveText(net ?? '');
    await page.evaluate((k) => localStorage.setItem(k, JSON.stringify({ satH: 9, satM: 0 })), `${pc}p55`);

    // RESTORE FROM A FILE: the file the button gave, through the card's own file input.
    const reloaded = page.waitForEvent('load');
    await page.locator('#ptFile').setInputFiles({ name: download.suggestedFilename(), mimeType: 'application/json', buffer: file });
    const ask = page.locator('.dialog-overlay').last();
    await expect(ask.locator('.dialog-btn-confirm')).toHaveText('Replace my pay data');
    await expect(ask.locator('.dialog-message'), 'the payslip saved since').toContainText(/You would lose[^]*Payslip paid 28 August 2026[^]*These would change[^]*Payslip paid 31 July 2026/);
    await ask.locator('.dialog-btn-confirm').click();
    await expect(page.locator('#ptStatus')).toContainText('Restored 2 payslips. Reloading…');
    await reloaded;
    await payPageReady(page);

    expect(await held(pc), 'this member’s pay data is what it was when the backup was made: nothing kept from since, nothing lost').toEqual(mine);
    expect(await held(theirs), 'not one of the colleague’s keys was written, moved or deleted').toEqual(THEIRS);
    await expect(page.locator('#satH'), 'the figure in the backup is on the page again').toHaveValue('8');
    await expect(page.locator('#netDisplay'), 'and the payslip prices as it did').toHaveText(net ?? '');
    expect(errors).toHaveLength(0);
});

// A backup can hold no payslips at all — settings and Year to Date figures only — and the card said
// "Restored 0 payslips", which reads as a restore that did nothing (17 Nov 2026).
test('paycalc: a backup with no payslips says it was restored, not "Restored 0 payslips"', async ({ page }) => {
    await seedSession(page);
    await page.addInitScript(PT_QUIET);
    await page.goto('/paycalc.html#payTransferCard');
    await expect(page.locator('#payTransferBody')).toHaveClass(/open/);
    await page.evaluate(() => localStorage.setItem('myb_pc_gmiller_code', 'K100'));   // something for it to replace
    await pasteBackup(page, JSON.stringify({
        format: 'myb-paycalc-backup', version: 1, member: 'G. Miller', slug: 'gmiller',
        data: { myb_pc_gmiller_code: '1257L' },
    }));
    const reloaded = page.waitForEvent('load');
    await page.locator('#ptPasteGo').click();
    await page.locator('.dialog-btn-confirm').click();      // "Replace my pay data" — the write is gated on this
    await expect(page.locator('#ptStatus')).toHaveText('Restored your backup — it held no payslips. Reloading…');
    await reloaded;
    expect(await page.evaluate(() => localStorage.getItem('myb_pc_gmiller_code')), 'premise: it was restored').toBe('1257L');
});

// A PAYSLIP SAVED IN ANOTHER TAB WHILE "Replace your pay data?" IS OPEN (external review of v26.55). The list of
// what was here was taken before the question, so the replace wrote the backup over it, left the new payslip beside
// it — a merge — and said "Restored". Now the data is read again before writing: changed, nothing is written and the
// question comes back with what is here now. The new payslip is never deleted unseen.
test('paycalc: a payslip saved elsewhere while the replace question is open is neither merged nor lost', async ({ page }) => {
    await seedSession(page);
    await page.addInitScript(PT_QUIET);
    await page.goto('/paycalc.html#payTransferCard');
    await expect(page.locator('#payTransferBody')).toHaveClass(/open/);
    await page.evaluate(() => localStorage.setItem('myb_pc_gmiller_code', 'K100'));   // something for it to replace
    await pasteBackup(page, JSON.stringify({
        format: 'myb-paycalc-backup', version: 1, member: 'G. Miller', slug: 'gmiller',
        data: { myb_pc_gmiller_code: '1257L' },
    }));
    await page.locator('#ptPasteGo').click();
    await expect(page.locator('.dialog-btn-confirm')).toHaveText('Replace my pay data');
    // Another tab saves a payslip while the question waits.
    await page.evaluate(() => localStorage.setItem('myb_pc_gmiller_p20', '{"satH":8,"satM":0}'));
    await page.locator('.dialog-btn-confirm').click();
    await expect(page.locator('#ptStatus')).toContainText('changed while that question was open, so nothing was changed');
    expect(await page.evaluate(() => localStorage.getItem('myb_pc_gmiller_code')), 'nothing was written').toBe('K100');
    // …and it asks again, now naming the payslip that arrived.
    // The first dialog is still in the page for its closing fade, so this is the newest one.
    const again = page.locator('.dialog-overlay').last();
    await expect(again.locator('.dialog-btn-confirm')).toHaveText('Replace my pay data');
    await expect(again.locator('.dialog-message')).toContainText(/payslip/i);
    await again.locator('.dialog-btn-cancel').click();
    expect(await page.evaluate(() => localStorage.getItem('myb_pc_gmiller_p20')), 'the new payslip is still here').toBe('{"satH":8,"satM":0}');
});

test("paycalc: another member's backup is refused and writes nothing", async ({ page }) => {
    // Option A. Staff share devices — which is precisely why the per-member namespacing exists. The other member is
    // INVENTED, served on the roster so the page recognises the name.
    const other = await withInventedMember(page);
    await seedSession(page, 'G. Miller');
    await page.addInitScript(PT_QUIET);
    await page.goto('/paycalc.html#payTransferCard');
    await payPageReady(page);
    // Every pay key on the device, whoever's. "Writes nothing" was asked only of the OTHER member's key, which a
    // restore never writes (it re-keys to the member signed in), so that line could not fail (test audit, 22 Dec 2026).
    const payKeys = () => page.evaluate(() => Object.fromEntries(Object.keys(localStorage)
        .filter(k => k.startsWith('myb_pc_')).sort().map(k => [k, localStorage.getItem(k)])));
    await page.evaluate(() => localStorage.setItem('myb_pc_gmiller_p16', '{"satH":4,"satM":0}'));
    const before = await payKeys();
    await pasteBackup(page, JSON.stringify({
        format: 'myb-paycalc-backup', version: 1, member: other, slug: 'qexample',
        data: { myb_pc_qexample_p16: '{"satH":9,"satM":0}' },
    }));
    await page.locator('#ptPasteGo').click();
    await expect(page.locator('#ptStatus')).toContainText('belongs to Q. Example');
    await expect(page.locator('.dialog-overlay'), 'refused outright: no question that could be answered yes').toHaveCount(0);
    expect(await payKeys(), 'nothing written, under this member’s name or the other’s').toEqual(before);
});

// A BACKUP WITH NO OWNER RECORDED (storage audit T1/O2, 16 Dec 2026)
// The one case whose owner cannot be told, so the only guard on "whose figures are these?" is the
// question — and skipping it (`if (res.unnamespaced)` → `if (false)`) left every test green. A backup
// from before the app recorded its owner also carries the member-level Year to Date pair, which the
// restore re-keys to a key nothing reads until the next load re-homes it (storage audit B1).
const OWNERLESS = JSON.stringify({
    format: 'myb-paycalc-backup', version: 1, member: '',
    data: { myb_pc_code: '1257L', myb_pc_ytd_pay: '12000.00', myb_pc_ytd_tax: '1500.00' },
});

test('paycalc: a backup with no owner recorded asks whose it is, and Cancel writes nothing', async ({ page }) => {
    await seedSession(page, 'G. Miller');
    await page.addInitScript(PT_QUIET);
    await page.goto('/paycalc.html#payTransferCard');
    await expect(page.locator('#payTransferBody')).toHaveClass(/open/);
    await page.evaluate(() => localStorage.setItem('myb_pc_gmiller_code', 'K100'));   // what a restore would replace
    const before = await page.evaluate(() => JSON.stringify(Object.fromEntries(
        Object.keys(localStorage).filter(k => k.startsWith('myb_pc_')).sort().map(k => [k, localStorage.getItem(k)]))));

    await pasteBackup(page, OWNERLESS);
    await page.locator('#ptPasteGo').click();
    const ask = page.locator('.dialog-overlay').last();
    await expect(ask.locator('.dialog-title')).toHaveText('Whose backup is this?');
    await expect(ask.locator('.dialog-btn-confirm')).toHaveText('Restore as mine');
    await ask.locator('.dialog-btn-cancel').click();

    await expect(page.locator('#ptStatus')).toHaveText('Nothing was changed.');
    // Cancel ENDS it: no "Replace my pay data" question follows, waiting for a second tap to write.
    await expect(page.locator('.dialog-overlay.open'), 'a question followed the Cancel').toHaveCount(0);
    const after = await page.evaluate(() => JSON.stringify(Object.fromEntries(
        Object.keys(localStorage).filter(k => k.startsWith('myb_pc_')).sort().map(k => [k, localStorage.getItem(k)]))));
    expect(after, 'Cancel on "Whose backup is this?" wrote something').toBe(before);
});

test('paycalc: an ownerless backup restored as mine brings its Year to Date figures to the per-year keys', async ({ page }) => {
    await seedSession(page, 'G. Miller');
    await page.addInitScript(PT_QUIET);
    await page.goto('/paycalc.html#payTransferCard');
    await expect(page.locator('#payTransferBody')).toHaveClass(/open/);
    await page.evaluate(() => localStorage.setItem('myb_pc_gmiller_code', 'K100'));

    await pasteBackup(page, OWNERLESS);
    const reloaded = page.waitForEvent('load');
    await page.locator('#ptPasteGo').click();
    await page.locator('.dialog-overlay').last().locator('.dialog-btn-confirm').click();   // "Restore as mine"
    const replace = page.locator('.dialog-overlay').last();
    await expect(replace.locator('.dialog-btn-confirm')).toHaveText('Replace my pay data');
    await replace.locator('.dialog-btn-confirm').click();
    await reloaded;
    // The reload's migrations moved the pair to the 2025/26 keys the Year to Date card reads.
    const got = await page.evaluate(() => ({
        pay: localStorage.getItem('myb_pc_gmiller_ytd_pay_2025_26'), tax: localStorage.getItem('myb_pc_gmiller_ytd_tax_2025_26'),
        strandedPay: localStorage.getItem('myb_pc_gmiller_ytd_pay'), code: localStorage.getItem('myb_pc_gmiller_code'),
    }));
    expect(got).toEqual({ pay: '12000.00', tax: '1500.00', strandedPay: null, code: '1257L' });
});

test('paycalc: an unidentifiable member cannot back up or restore', async ({ page }) => {
    // A session name that is no longer on the roster (a leaver, a rename). getLoggedMember()
    // returns null, so the per-member namespace never activates and pcPrefix() falls back to the
    // bare `myb_pc_` — which spans EVERY member on a shared device. Before v19.17 the paste box was
    // left enabled in this state, and one paste deleted two people's pay history and wrote the
    // payload unnamespaced. The session guard does not catch this: the session is valid, it is the
    // member lookup that fails.
    //
    // SINCE THE 72-HOUR REVIEW THE WHOLE CALCULATOR IS WITHHELD, not just this card: the same null
    // member also priced every figure at CEA rates in the bare shared namespace. So the page refuses
    // with the unsupported card before the namespace is ever activated — and the transfer card's own
    // fail-closed rule (validateBackup refusing an empty slug) stays, unit-tested, as the second lock.
    await seedSession(page, 'Z. NotOnRoster');
    await page.addInitScript(PT_QUIET);
    await page.goto('/paycalc.html#payTransferCard');
    await expect(page.locator('#unsupportedGradeBanner')).toBeVisible();
    await expect(page.locator('#unsupportedGradeBanner')).toContainText('current roster');
    // Told what has happened, and not what a page it cannot use does: the "What it does" box goes
    // whole — its heading and guide link with it (paycalc-role-card.js → paintRoleCard).
    await expect(page.locator('#unsupportedGradeAbout')).toBeHidden();
    await expect(page.locator('.pc-side'), 'the backup card must not be reachable').toBeHidden();
    await expect(page.locator('.pc-work'), 'and no figure is shown').toBeHidden();
    expect(await page.evaluate(() => Object.keys(localStorage).filter(k => /^myb_pc_p\d+$/.test(k))),
        'nothing is written into the bare shared namespace').toEqual([]);
});

test('paycalc: a restore onto storage that refuses writes changes nothing', async ({ page }) => {
    // `lsSet` SWALLOWS a storage error (ls.js, for iOS private mode), so a write that did nothing is
    // indistinguishable from one that worked — a try/catch around it is dead code. Before v19.17 the
    // card wiped first and wrote second, so a device that had stopped accepting writes lost the
    // member's entire pay history and was told "Restored". The write now happens FIRST, is verified
    // by reading back, and the surplus is only removed once that passes.
    await seedSession(page, 'G. Miller');
    await page.addInitScript(PT_QUIET);
    await page.goto('/paycalc.html#payTransferCard');
    await expect(page.locator('#payTransferBody')).toHaveClass(/open/);
    await page.evaluate(() => localStorage.setItem('myb_pc_gmiller_p16', '{"satH":7,"satM":30}'));

    const backup = await page.evaluate(async () => {
        const m = await import('/paycalc-transfer.js');
        const mig = await import('/paycalc-migrations.js');
        const keys = m.selectBackupKeys(Object.keys(localStorage), mig.pcPrefix());
        const entries = Object.fromEntries(keys.map(k => [k, localStorage.getItem(k)]));
        return JSON.stringify(m.buildBackup({
            entries, member: 'G. Miller', slug: 'gmiller',
            appVersion: 'x', exportedAt: '2026-07-29T00:00:00.000Z', prefix: mig.pcPrefix(),
        }));
    });

    // The on-device data must DIFFER from the backup, or reading back matches trivially and this
    // proves nothing. Plus a key the backup does not contain, to prove no surplus delete happened.
    await page.evaluate(() => {
        localStorage.setItem('myb_pc_gmiller_p16', 'STALE-VALUE');
        localStorage.setItem('myb_pc_gmiller_surplus', 'SHOULD-SURVIVE');
        Object.getPrototypeOf(localStorage).setItem = function () {
            throw new DOMException('quota', 'QuotaExceededError');   // as a full device does
        };
    });

    await pasteBackup(page, backup);
    await page.locator('#ptPasteGo').click();
    await page.locator('.dialog-btn-confirm').click();
    await expect(page.locator('#ptStatus')).toContainText('nothing was changed. Free up some space on this device, then restore the same backup again.');
    expect(await page.evaluate(() => localStorage.getItem('myb_pc_gmiller_p16'))).toBe('STALE-VALUE');
    expect(await page.evaluate(() => localStorage.getItem('myb_pc_gmiller_surplus'))).toBe('SHOULD-SURVIVE');
});

// A READ THAT FAILS IS NEVER "NOTHING THERE" (Nov 2026)
// `lsGet` answers null for a refused read, so a backup of two payslips whose second read was refused
// downloaded the first alone, counted one payslip and said nothing; and a restore that could not read
// one of the originals it was about to replace treated it as absent, so its rollback DELETED it and
// the card said "nothing was changed". The storage is made to refuse on demand here, by key.

/** Make the browser's own `getItem` throw for the keys in `window.__unreadable`, and for the Nth read
 *  of `window.__failNth.key` counted from when it is set. @param {import('@playwright/test').Page} page */
const refuseReads = (page) => page.evaluate(() => {
    const w = /** @type {any} */ (window);
    const proto = Object.getPrototypeOf(localStorage);
    const real = proto.getItem;
    w.__unreadable = new Set();
    w.__failNth = null;
    proto.getItem = function (/** @type {string} */ k) {
        if (w.__unreadable.has(k)) throw new DOMException('read refused', 'UnknownError');
        if (w.__failNth && w.__failNth.key === k && ++w.__failNth.seen === w.__failNth.n) {
            throw new DOMException('read refused', 'UnknownError');
        }
        return real.call(this, k);
    };
});

/** A backup of G. Miller's figures, written by hand. @param {Record<string,string>} data */
const handBackup = (data) => JSON.stringify({ format: 'myb-paycalc-backup', version: 1, member: 'G. Miller', slug: 'gmiller', data });

test('paycalc: a payslip that cannot be read stops the backup, and the card names it', async ({ page }) => {
    const errors = collectFatalErrors(page);
    await seedSession(page, 'G. Miller');
    await page.addInitScript(PT_QUIET);
    await page.addInitScript(() => {
        localStorage.setItem('myb_pc_gmiller_p52', '{"satH":7,"satM":30}');   // paid 5 June 2026
        localStorage.setItem('myb_pc_gmiller_p53', '{"satH":8,"satM":0}');    // paid 3 July 2026
    });
    await fakeShareDevice(page, ANDROID_UA);         // the download path on every engine
    await page.goto('/paycalc.html#payTransferCard');
    await expect(page.locator('#payTransferBody')).toHaveClass(/open/);
    let downloads = 0;
    page.on('download', () => { downloads++; });
    await page.evaluate(() => {
        const w = /** @type {any} */ (window);
        w.__copied = [];
        Object.defineProperty(navigator, 'clipboard', { configurable: true,
            value: { writeText: async (/** @type {string} */ t) => { w.__copied.push(t); } } });
    });
    await refuseReads(page);
    await page.evaluate(() => /** @type {any} */ (window).__unreadable.add('myb_pc_gmiller_p53'));

    const status = page.locator('#ptSaveStatus');
    await page.locator('#ptDownload').click();
    await expect(status).toHaveText("The payslip paid 3 July 2026 (P16) couldn’t be read on this device, so a backup made "
        + 'now would be missing it. Nothing was saved. Select Download backup to try again.');
    await expect(status).toHaveClass(/pt-status--warn/);
    await page.locator('#ptCopy').click();
    await expect(status).toContainText('Nothing was copied. Select Copy as text to try again.');
    expect(await page.evaluate(() => /** @type {any} */ (window).__copied.length), 'no partial copy reaches the clipboard').toBe(0);
    expect(downloads, 'no partial file is offered').toBe(0);

    // The retry it offers works once storage answers, and carries both payslips.
    await page.evaluate(() => /** @type {any} */ (window).__unreadable.clear());
    const [download] = await Promise.all([page.waitForEvent('download'), page.locator('#ptDownload').click()]);
    const blob = JSON.parse(await readFile(/** @type {string} */ (await download.path()), 'utf8'));
    expect(Object.keys(blob.data).filter(k => /_p\d+$/.test(k)).sort()).toEqual(['myb_pc_gmiller_p52', 'myb_pc_gmiller_p53']);
    expect(blob.data.myb_pc_gmiller_p53).toBe('{"satH":8,"satM":0}');
    expect(blob.counts.periods).toBe(2);
    expect(errors).toHaveLength(0);
});

test('paycalc: a restore that cannot read an original it would replace writes nothing and says so truthfully', async ({ page }) => {
    await seedSession(page, 'G. Miller');
    await page.addInitScript(PT_QUIET);
    await page.goto('/paycalc.html#payTransferCard');
    await expect(page.locator('#payTransferBody')).toHaveClass(/open/);
    await page.evaluate(() => {
        localStorage.setItem('myb_pc_gmiller_p52', 'ORIG-52');
        localStorage.setItem('myb_pc_gmiller_p53', 'ORIG-53');
    });
    await refuseReads(page);
    await pasteBackup(page, handBackup({ myb_pc_gmiller_p52: 'NEW-52', myb_pc_gmiller_p53: 'NEW-53' }));
    await page.locator('#ptPasteGo').click();
    // The original is unreadable ONCE, after the question: the card's own check reads it first, and the
    // restore's read of what it is about to replace is the one refused. Then a write is refused too.
    await page.evaluate(() => {
        const w = /** @type {any} */ (window);
        w.__failNth = { key: 'myb_pc_gmiller_p52', n: 2, seen: 0 };
        const proto = Object.getPrototypeOf(localStorage);
        const realSet = proto.setItem;
        proto.setItem = function (/** @type {string} */ k, /** @type {string} */ v) {
            if (k === 'myb_pc_gmiller_p53') throw new DOMException('quota', 'QuotaExceededError');
            return realSet.call(this, k, v);
        };
    });
    await page.locator('.dialog-btn-confirm').click();
    await expect(page.locator('#ptStatus')).toHaveText("This device couldn’t read the pay data already saved on it, so "
        + 'nothing was changed. Your backup is still fine — try the restore again.');
    expect(await page.evaluate(() => localStorage.getItem('myb_pc_gmiller_p52')), 'the original is still here').toBe('ORIG-52');
    expect(await page.evaluate(() => localStorage.getItem('myb_pc_gmiller_p53'))).toBe('ORIG-53');
});

test('paycalc: a restore over pay data it cannot read or list does not even ask, and writes nothing', async ({ page }) => {
    await seedSession(page, 'G. Miller');
    await page.addInitScript(PT_QUIET);
    await page.goto('/paycalc.html#payTransferCard');
    await expect(page.locator('#payTransferBody')).toHaveClass(/open/);
    await page.evaluate(() => localStorage.setItem('myb_pc_gmiller_p52', 'ORIG-52'));
    await refuseReads(page);
    const unread = "This device couldn’t read the pay data already saved on it, so nothing was changed. "
        + 'Your backup is still fine — try the restore again.';
    // An unreadable value…
    await page.evaluate(() => /** @type {any} */ (window).__unreadable.add('myb_pc_gmiller_p52'));
    await pasteBackup(page, handBackup({ myb_pc_gmiller_p52: 'NEW-52' }));
    await page.locator('#ptPasteGo').click();
    await expect(page.locator('#ptStatus')).toHaveText(unread);
    await expect(page.locator('.dialog-btn-confirm'), 'no question over data it could not read').toHaveCount(0);
    // …and a list of keys the browser will not give.
    await page.evaluate(() => {
        /** @type {any} */ (window).__unreadable.clear();
        Object.getPrototypeOf(localStorage).key = function () { throw new DOMException('list refused', 'UnknownError'); };
    });
    await page.locator('#ptStatus').evaluate(el => { el.textContent = ''; });
    await page.locator('#ptPasteGo').click();
    await expect(page.locator('#ptStatus')).toHaveText(unread);
    await expect(page.locator('.dialog-btn-confirm')).toHaveCount(0);
    expect(await page.evaluate(() => localStorage.getItem('myb_pc_gmiller_p52'))).toBe('ORIG-52');
});

test('paycalc: pay data that becomes unreadable while the replace question is open is not called "changed"', async ({ page }) => {
    await seedSession(page, 'G. Miller');
    await page.addInitScript(PT_QUIET);
    await page.goto('/paycalc.html#payTransferCard');
    await expect(page.locator('#payTransferBody')).toHaveClass(/open/);
    await page.evaluate(() => localStorage.setItem('myb_pc_gmiller_p52', 'ORIG-52'));
    await refuseReads(page);
    await pasteBackup(page, handBackup({ myb_pc_gmiller_p52: 'NEW-52' }));
    await page.locator('#ptPasteGo').click();
    await expect(page.locator('.dialog-btn-confirm')).toBeVisible();
    // Every line the status shows from here is recorded: a passing "changed while that question was
    // open" would be a claim about the member's data that nobody could have checked.
    await page.evaluate(() => {
        const w = /** @type {any} */ (window);
        w.__said = [];
        new MutationObserver(recs => { for (const r of recs) for (const n of r.addedNodes) w.__said.push(n.textContent); })
            .observe(/** @type {Element} */ (document.getElementById('ptStatus')), { childList: true });
        w.__unreadable.add('myb_pc_gmiller_p52');
    });
    await page.locator('.dialog-btn-confirm').click();
    await expect(page.locator('#ptStatus')).toHaveText("This device couldn’t read the pay data already saved on it, so "
        + 'nothing was changed. Your backup is still fine — try the restore again.');
    expect(await page.evaluate(() => /** @type {any} */ (window).__said)).toEqual([expect.stringContaining("couldn’t read")]);
    await page.evaluate(() => /** @type {any} */ (window).__unreadable.clear());
    expect(await page.evaluate(() => localStorage.getItem('myb_pc_gmiller_p52'))).toBe('ORIG-52');
});

test('paycalc: a restore whose rollback cannot put everything back says the device may be part-restored', async ({ page }) => {
    await seedSession(page, 'G. Miller');
    await page.addInitScript(PT_QUIET);
    await page.goto('/paycalc.html#payTransferCard');
    await expect(page.locator('#payTransferBody')).toHaveClass(/open/);
    await page.evaluate(() => localStorage.setItem('myb_pc_gmiller_p52', 'ORIG-52'));
    await pasteBackup(page, handBackup({ myb_pc_gmiller_p52: 'NEW-52', myb_pc_gmiller_p53: 'NEW-53' }));
    await page.locator('#ptPasteGo').click();
    // p53's write is refused, and once p52 holds the backup's figure, putting the original back is refused too.
    await page.evaluate(() => {
        const proto = Object.getPrototypeOf(localStorage);
        const realSet = proto.setItem;
        let p52Written = false;
        proto.setItem = function (/** @type {string} */ k, /** @type {string} */ v) {
            if (k === 'myb_pc_gmiller_p53' || (k === 'myb_pc_gmiller_p52' && p52Written)) throw new DOMException('quota', 'QuotaExceededError');
            if (k === 'myb_pc_gmiller_p52') p52Written = true;
            return realSet.call(this, k, v);
        };
    });
    await page.locator('.dialog-btn-confirm').click();
    const status = page.locator('#ptStatus');
    await expect(status).toContainText('so some of your pay data here may now be new and some from before');
    await expect(status).toContainText('restore the same backup again');
    await expect(status).not.toContainText('nothing was changed');
    await expect(status).toHaveClass(/pt-status--warn/);
    expect(await page.evaluate(() => localStorage.getItem('myb_pc_gmiller_p52')), 'premise: genuinely part-restored').toBe('NEW-52');
});

// "Download backup" said "Saved as …" the instant the tap landed — before iOS had saved anything —
// and a blob download in the Home Screen app may open a preview rather than save. On an iPhone it now
// opens the share sheet (Save to Files, in a tab and in the installed app), IN the tap, and reports
// how the sheet ended; everywhere else it stays a download, worded as what to expect. The platform is
// set per test rather than taken from the project, so both branches run on both engines.
const IPHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';
const ANDROID_UA = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36';
/** A device that CAN share files, recording each share and ending it as `__shareEnds` says. */
const fakeShareDevice = (/** @type {import('@playwright/test').Page} */ page, /** @type {string} */ ua) => page.addInitScript((agent) => {
    const w = /** @type {any} */ (window);
    Object.defineProperty(navigator, 'userAgent', { configurable: true, get: () => agent });
    Object.defineProperty(navigator, 'platform', { configurable: true, get: () => (agent.includes('iPhone') ? 'iPhone' : 'Linux armv8l') });
    w.__shares = [];
    w.__shareEnds = 'resolve';
    Object.defineProperty(navigator, 'canShare', { configurable: true, value: (/** @type {any} */ d) => !!d?.files?.length });
    Object.defineProperty(navigator, 'share', { configurable: true, value: (/** @type {any} */ d) => {
        w.__shares.push(d.files.map((/** @type {File} */ f) => f.name));
        w.__sharedFile = d.files[0];
        return w.__shareEnds === 'abort' ? Promise.reject(new DOMException('cancelled', 'AbortError')) : Promise.resolve();
    } });
    // IN THE TAP: a listener on the document runs AFTER the button's own handler, in the same
    // dispatch. A share recorded by then was started inside the tap; one deferred to a later task —
    // an awaited file read, a timer — was not, and iOS refuses it for want of a gesture. (A microtask
    // also runs before this listener, because the browser checkpoints them between listeners, so this
    // cannot tell one from a synchronous call; the handler makes the call synchronously anyway.)
    document.addEventListener('click', (e) => {
        if (['ptDownload', 'ptShare'].includes(/** @type {Element} */ (e.target)?.id)) w.__sharedInTap = w.__shares.length;
    });
}, ua);

test('paycalc: on an iPhone, Send or save a copy opens the share sheet in the tap and says how it ended', async ({ page }) => {
    const errors = collectFatalErrors(page);
    await seedSession(page);
    await page.addInitScript(PT_QUIET);
    await page.addInitScript(() => localStorage.setItem('myb_pc_gmiller_p16', '{"satH":7,"satM":30}'));
    await fakeShareDevice(page, IPHONE_UA);
    let downloads = 0;
    page.on('download', () => { downloads++; });
    await page.goto('/paycalc.html#payTransferCard');
    await expect(page.locator('#payTransferBody')).toHaveClass(/open/);
    const status = page.locator('#ptSaveStatus');

    await page.locator('#ptDownload').click();
    await expect(status).toContainText('If you chose Save to Files, look for');
    await expect(status).toContainText('in the Files app');
    expect(await page.evaluate(() => /** @type {any} */ (window).__sharedInTap),
        'navigator.share must be called inside the tap, or iOS refuses it for want of a gesture').toBe(1);
    expect(await page.evaluate(() => /** @type {any} */ (window).__shares[0][0])).toMatch(/^myb-pay-backup-gmiller-\d{4}-\d{2}-\d{2}\.json$/);

    // Closing the sheet saves nothing, and the card must not say otherwise.
    await page.evaluate(() => { /** @type {any} */ (window).__shareEnds = 'abort'; });
    await page.locator('#ptDownload').click();
    await expect(status).toContainText('Not saved');
    await expect(status).toHaveClass(/pt-status--warn/);
    expect(downloads, 'an iPhone that can share files gets the share sheet, never a blob download').toBe(0);
    // A line that sends somebody to a button calls it what this phone calls it.
    await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async () => { throw new Error('refused'); } } }));
    await page.locator('#ptCopy').click();
    await expect(status).toHaveText(`Couldn’t copy — use ${await page.locator('#ptDownload').textContent()} instead.`);
    expect(errors).toHaveLength(0);
});

test('paycalc: away from an iPhone, Download backup stays a download and says what to expect', async ({ page }) => {
    const errors = collectFatalErrors(page);
    await seedSession(page);
    await page.addInitScript(PT_QUIET);
    await page.addInitScript(() => localStorage.setItem('myb_pc_gmiller_p16', '{"satH":7,"satM":30}'));
    // Android CAN share files too, with its own button — and this one must still be the download it has always been.
    await fakeShareDevice(page, ANDROID_UA);
    await page.goto('/paycalc.html#payTransferCard');
    await expect(page.locator('#payTransferBody')).toHaveClass(/open/);

    const [download] = await Promise.all([page.waitForEvent('download'), page.locator('#ptDownload').click()]);
    expect(download.suggestedFilename()).toMatch(/^myb-pay-backup-gmiller-\d{4}-\d{2}-\d{2}\.json$/);
    expect(await page.evaluate(() => /** @type {any} */ (window).__shares.length), 'Download never opens the share sheet here').toBe(0);
    const status = page.locator('#ptSaveStatus');
    await expect(status).toContainText(`If you’re asked, choose Download`);
    await expect(status, 'the page cannot see a download finish, so it must not claim one').not.toContainText('Saved as');
    await expect(status, 'and it is not dressed as a confirmation either').not.toHaveClass(/pt-status--ok/);
    await expect(page.locator('#ptSteps li').first(), 'the same words suit a computer').toHaveText(/^Here, select /);
    expect(errors).toHaveLength(0);
});

// MOVING TO A NEW PHONE (owner, 24 Dec 2026: "audit the move your pay data feature and improve it")
// A copy that only reached the old phone's Downloads never got anywhere. Android can share a .txt file and not a .json
// one, so its Send button shares the same backup as text, and Restore takes that file.
test('paycalc: on an Android phone Send a copy shares the backup as a .txt file in the tap, and that file restores onto an empty phone unasked', async ({ page }) => {
    const errors = collectFatalErrors(page);
    await seedSession(page);
    await page.addInitScript(PT_QUIET);
    await page.addInitScript(() => { const m = window.matchMedia.bind(window);   // a touch screen, on every project
        window.matchMedia = q => (q === '(pointer: coarse)' ? /** @type {any} */ ({ matches: true, addEventListener() {}, removeEventListener() {} }) : m(q)); });
    await fakeShareDevice(page, ANDROID_UA);
    await page.addInitScript(() => Object.defineProperty(navigator, 'canShare', { configurable: true,
        value: (/** @type {any} */ d) => d.files.every((/** @type {File} */ f) => f.name.endsWith('.txt') && f.type === 'text/plain') }));
    await page.goto('/paycalc.html#payTransferCard');
    await payPageReady(page);
    const save = page.locator('#ptSavePart'), status = page.locator('#ptSaveStatus');
    await expect(save, 'nothing here to save, so the card opens on Restore').toBeHidden();
    await expect(page.locator('#ptRestore')).toHaveClass(/btn-primary/);

    await page.evaluate(() => { localStorage.setItem('myb_pc_gmiller_p53', '{"satH":7,"satM":30}'); });
    await page.reload();
    await payPageReady(page);
    await expect(save).toBeVisible();
    await expect(page.locator('#ptIphone'), 'an iPhone’s words are an iPhone’s').toBeHidden();
    await expect(page.locator('#ptSteps')).toContainText('select Send a copy and send it to yourself');
    await page.locator('#ptShare').click();
    await expect(status).toContainText('Check it has arrived before you clear this phone');
    expect(await page.evaluate(() => /** @type {any} */ (window).__sharedInTap)).toBe(1);
    expect(await page.evaluate(() => /** @type {any} */ (window).__shares[0][0])).toMatch(/^myb-pay-backup-gmiller-\d{4}-\d{2}-\d{2}\.txt$/);
    const text = await page.evaluate(() => /** @type {any} */ (window).__sharedFile.text());
    await page.evaluate(() => { /** @type {any} */ (window).__shareEnds = 'abort'; });
    await page.locator('#ptShare').click();
    await expect(status).toContainText('Not sent');

    // THE NEW PHONE: nothing of theirs, only what the app wrote for itself — so nothing red is asked.
    await page.evaluate(() => { for (const k of Object.keys(localStorage)) if (k.startsWith('myb_pc_gmiller_')) localStorage.removeItem(k);
        localStorage.setItem('myb_pc_gmiller_setup', '1'); });
    await page.reload();
    await payPageReady(page);
    await expect(save).toBeHidden();
    const reloaded = page.waitForEvent('load');
    await page.locator('#ptFile').setInputFiles({ name: 'myb-pay-backup-gmiller-2026-12-24.txt', mimeType: 'application/octet-stream', buffer: Buffer.from(text) });
    await expect(page.locator('#ptStatus')).toContainText('Restored 1 payslip');
    await expect(page.locator('.dialog-overlay'), 'nothing to lose, so nothing asked').toHaveCount(0);
    await reloaded;
    await payPageReady(page);
    expect(await page.evaluate(() => localStorage.getItem('myb_pc_gmiller_p53'))).toBe('{"satH":7,"satM":30}');
    await expect(page.locator('#payTransferBody')).toHaveClass(/open/);
    await expect(page.locator('#ptReceiptLine')).toContainText('Your figures are here: 1 payslip');
    await expect(page.locator('#ptUndo'), 'nothing was replaced, so nothing to put back').toBeHidden();
    expect(errors).toHaveLength(0);
});

test('paycalc: a restore can be undone after the reload, to exactly what was here', async ({ page }) => {
    await seedSession(page);
    await page.addInitScript(PT_QUIET);
    await page.goto('/paycalc.html');
    await payPageReady(page);
    await page.evaluate(() => { localStorage.setItem('myb_pc_gmiller_p53', '{"satH":7,"satM":30}'); localStorage.setItem('myb_pc_gmiller_p54', '{"satH":5,"satM":0}'); });
    await page.reload();
    await payPageReady(page);
    const mine = () => page.evaluate(() => Object.fromEntries(Object.keys(localStorage).filter(k => k.startsWith('myb_pc_gmiller_')).sort().map(k => [k, localStorage.getItem(k)])));
    const before = await mine();
    await page.locator('#payTransferToggle .collapse-chevron').click();
    const copy = handBackup({ myb_pc_gmiller_p53: '{"satH":1,"satM":0}', myb_pc_gmiller_p55: '{"satH":2,"satM":0}' });
    await pasteBackup(page, copy);
    await page.locator('#ptPasteGo').click();
    let reloaded = page.waitForEvent('load');
    await page.locator('.dialog-btn-confirm').click();
    await reloaded;
    await payPageReady(page);
    expect(await mine(), 'premise: replaced').not.toHaveProperty('myb_pc_gmiller_p54');

    // The same copy chosen again (did it work?) changes nothing, so it does not cost the way back either.
    await pasteBackup(page, copy);
    await page.locator('#ptPasteGo').click();
    await expect(page.locator('#ptStatus')).toContainText('matches what is already here');
    // A second copy, chosen and cancelled, does not cost the way back from the first.
    await pasteBackup(page, handBackup({ myb_pc_gmiller_p53: '{"satH":3,"satM":0}' }));
    await page.locator('#ptPasteGo').click();
    await page.locator('.dialog-btn-cancel').click();
    await expect(page.locator('#ptStatus')).toHaveText('Nothing was changed.');
    await page.reload();
    await payPageReady(page);

    await page.locator('#ptUndo').click();
    const ask = page.locator('.dialog-overlay').last();
    await expect(ask.locator('.dialog-message')).toContainText('Anything you have entered since then goes');
    reloaded = page.waitForEvent('load');
    await ask.locator('.dialog-btn-confirm').click();
    await reloaded;
    await payPageReady(page);
    expect(await mine(), 'key for key what was here').toEqual(before);
    await expect(page.locator('#ptReceiptLine')).toHaveText('Your earlier figures are back.');
    await expect(page.locator('#ptUndo')).toBeHidden();
});

test('paycalc: a copy that matches changes nothing and asks nothing; one cut short, and a file far too big, each say so', async ({ page }) => {
    await seedSession(page);
    await page.addInitScript(PT_QUIET);
    await page.goto('/paycalc.html#payTransferCard');
    await payPageReady(page);
    const status = page.locator('#ptStatus');
    await page.evaluate(() => localStorage.setItem('myb_pc_gmiller_p53', '{"satH":7,"satM":30}'));
    const same = handBackup({ myb_pc_gmiller_p53: '{"satH":7,"satM":30}' });
    await pasteBackup(page, same);
    await page.locator('#ptPasteGo').click();
    await expect(status).toContainText('matches what is already here');
    await pasteBackup(page, same.slice(0, -20));
    await page.locator('#ptPasteGo').click();
    await expect(status).toContainText('it arrived cut short or altered');
    await page.locator('#ptFile').setInputFiles({ name: 'film.mp4', mimeType: 'video/mp4', buffer: Buffer.alloc(5_000_001) });
    await expect(status).toContainText('too big to be a pay backup');
    await expect(page.locator('.dialog-overlay')).toHaveCount(0);
});

// AT THE OLD ADDRESS A DOWNLOAD IS NOT A COPY YET (outside review of v30.70): pressing the button ended “We’ve moved”'s reminder
// whether or not a file arrived, so one refused left the figures saved nowhere and nobody told. The member says when they have it.
// A page each, never one reloaded: desktop WebKit keeps a module it has loaded, so a reload would not take the stand-in.
for (const atOld of [false, true]) test(`paycalc: ${atOld ? 'at the old address, only “I’ve got my copy” counts a download or copied text as a copy' : 'at the main address a download notes nothing and asks nothing'}`, async ({ page }) => {
    const errors = collectFatalErrors(page);
    await seedSession(page);
    await page.addInitScript(PT_QUIET);
    await page.addInitScript(() => localStorage.setItem('myb_pc_gmiller_p16', '{"satH":7,"satM":30}'));
    await fakeShareDevice(page, ANDROID_UA);
    if (atOld) await page.route('**/notif.js', async route => {
        const res = await route.fetch(), src = await res.text(), host = '/github\\.io$/i.test(window.location.hostname)';
        if (!src.includes(host)) throw new Error('notif.js: onPagesMirror moved — update this test');
        await route.fulfill({ response: res, contentType: 'text/javascript', body: src.replace(host, 'true') });
    });
    const got = page.locator('#ptGotFile'), noted = () => page.evaluate(k => localStorage.getItem(k), OLD_PAY_SAVED);
    await page.goto('/paycalc.html#payTransferCard');
    await expect(page.locator('#payTransferBody')).toHaveClass(/open/);
    await expect(got).toBeHidden();
    const [download] = await Promise.all([page.waitForEvent('download'), page.locator('#ptDownload').click()]);
    await expect(page.locator('#ptSaveStatus')).toContainText('Downloading');
    if (atOld) {
        // THE SAME PHONE, SO THE FILE IS KEPT, NOT SENT: the steps are for the new app here, and nothing says email.
        await expect(page.locator('#ptShare')).toBeHidden();
        await expect(page.locator('#ptDownload')).toHaveClass(/btn-primary/);
        await expect(page.locator('#ptStepsTitle')).toHaveText('Moving to the new app');
        await expect(page.locator('#ptSteps li').first()).toHaveText('Here, select Download backup and keep the file.');
        await expect(page.locator('#ptSteps li').nth(1)).toContainText('In the new app, sign in and open the Pay page');
        await download.cancel();
        await expect(got).toBeVisible();
        expect(await noted(), 'refused or not, the page cannot tell').toBe('started');
        await got.click();
        await expect(page.locator('#ptSaveStatus')).toContainText('open the new app and restore it there');
        await expect(page.locator('#ptSaveStatus')).toBeFocused();
        expect(await noted()).toBe('1');
        // COPIED TEXT IS NOT A COPY KEPT (owner, 24 Dec 2026): it asks again, and still offers the button on a later visit.
        await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async () => {} } }));
        await expect(got).toBeHidden();
        await page.locator('#ptCopy').click();
        await expect(page.locator('#ptSaveStatus')).toContainText('Copied.');
        await expect(got).toBeVisible();
        expect(await noted(), 'the clipboard loses it at the next copy').toBe('started');
        await page.reload();
        await expect(got).toBeVisible();
        await got.click();
        expect(await noted()).toBe('1');
    } else expect(await noted()).toBeNull();
    await expect(got).toBeHidden();
    expect(errors).toHaveLength(0);
});

// Pay figures live in the browser that saved them, and on an iPhone that is two places: Safari and
// the Home Screen app keep separate copies, and Safari clears its own after about a week unvisited.
// So the commonest way to find the calculator EMPTY is to have had figures somewhere else — and the
// setup banner now says where to get them back. Its link must OPEN the card: a bare jump to
// #payTransferCard lands on a closed header, which reads as a dead link.
test('paycalc: an empty calculator points at Restore, and the link opens the backup card', async ({ page }) => {
    const errors = collectFatalErrors(page);
    await fakeShareDevice(page, IPHONE_UA);
    await page.setViewportSize({ width: 390, height: 844 });
    await seedSession(page);
    await page.addInitScript(PT_QUIET);
    await page.goto('/paycalc.html');
    const line = page.locator('#setupRestore');
    await expect(line).toBeVisible();
    // Not "on this phone": the line shows on a first visit anywhere, the station PC included.
    await expect(line).toContainText('Used the Pay Calculator before?');
    await expect(page.locator('#payTransferBody')).not.toHaveClass(/open/);
    await line.getByRole('link', { name: 'Move Your Pay Data' }).click();
    await expect(page.locator('#payTransferBody')).toHaveClass(/open/);
    await expect(page.locator('#payTransferCard')).toBeInViewport();
    // The card it lands on says why the figures were not here: the iPhone's two copies.
    await expect(page.locator('#payTransferBody')).toContainText('Safari and the Home Screen app keep separate copies');
    expect(errors).toHaveLength(0);
});

// "Saved automatically as you type" was promised whatever the browser did with the figures. Storage
// refuses in two shapes, and only one of them reaches this page:
//   · READS WORK, WRITES THROW — a full quota. The session still reads, the calculator renders, and
//     every figure typed in is gone when the page closes. That is where the promise was false.
//   · THE GETTER THROWS — Safari's "Block All Cookies". The session cannot be read either, so the
//     member meets the sign-in card, never the calculator (the second test pins that, so the
//     warning is never needed there and nobody adds a promise where it would be).
test('paycalc: a browser that will not save says so where it used to promise "Saved automatically"', async ({ page }) => {
    const errors = collectFatalErrors(page);
    await seedSession(page);
    await page.addInitScript(PT_QUIET);
    // AFTER the seeders, so the session they wrote is there to read — then every later write throws.
    await page.addInitScript(() => {
        Object.getPrototypeOf(localStorage).setItem = function () {
            throw new DOMException('quota', 'QuotaExceededError');   // as a full device does
        };
    });
    await page.goto('/paycalc.html');
    await expect(page.locator('#periodSelect option').first()).toBeAttached();
    const header = page.locator('#hoursCard .card-header');
    await expect(header.locator('.hours-save-blocked')).toBeVisible();
    await expect(header).toContainText("This browser isn’t letting the app save, so figures you enter here will be lost when you close the page.");
    await expect(header.locator('.hours-save-ok'), 'the promise it cannot keep is gone').toBeHidden();
    // …and the save line offers no act that cannot work: the calendar's figures shown here are not "to save" (review of
    // Release 6, call 1).
    await expect(page.locator('#hoursCard input.roster-suggested').first(), 'premise: the calendar’s figures are shown').toBeVisible();
    await expect(page.locator('#saveStatus')).toHaveText('No entries saved for this payslip');
    // Nothing is saved here, so this is an "empty calculator" — but a restore needs the same
    // writes, so it is not pointed at one.
    await expect(page.locator('#setupBanner')).toBeVisible();
    await expect(page.locator('#setupRestore')).toBeHidden();
    expect(errors).toHaveLength(0);
});

test('paycalc: with storage blocked outright, the member meets sign-in, never a calculator that cannot keep figures', async ({ page }) => {
    await seedSession(page);
    await page.addInitScript(() => {
        Object.defineProperty(window, 'localStorage', {
            configurable: true,
            get() { throw new DOMException('The operation is insecure.', 'SecurityError'); },
        });
    });
    await page.goto('/paycalc.html');
    await expect(page.locator('#loginOverlay')).toBeVisible();
    // The calculator never initialised: no session could be read, so nothing below the sign-in card
    // was built (its static markup sits under the overlay, unpopulated).
    await expect(page.locator('#periodSelect option')).toHaveCount(0);
});

test('paycalc: a browser that saves keeps its "Saved automatically" line', async ({ page }) => {
    await seedSession(page);
    await page.addInitScript(PT_QUIET);
    await page.goto('/paycalc.html');
    await expect(page.locator('#periodSelect option').first()).toBeAttached();
    await expect(page.locator('#hoursCard .hours-save-ok')).toBeVisible();
    await expect(page.locator('#hoursCard .hours-save-blocked')).toBeHidden();
});

// 0.8 seconds pass between "Restored" and the reload, over the OLD figures: one key pressed then saved every old setting
// back (audit, 26 Dec 2026).
test('paycalc: once a copy is restored, nothing can be typed over it before the page reloads', async ({ page }) => {
    const errors = collectFatalErrors(page);
    const pc = await openInvented(page, { name: 'R. Restoreexample', clock: '2026-11-07T09:00:00Z', payday: '2026-10-23', seed: { p57: savedHours() } });
    const text = await page.evaluate(async (prefix) => {
        const m = await import('/paycalc-transfer.js');
        const entries = Object.fromEntries(Object.keys(localStorage).filter(k => k.startsWith(prefix)).map(k => [k, /** @type {string} */ (localStorage.getItem(k))]));
        return JSON.stringify(m.buildBackup({ entries: { ...entries, [`${prefix}code`]: '1100L' }, member: 'R. Restoreexample', slug: 'rrestoreexample', appVersion: 'x', exportedAt: '2026-11-01T00:00:00.000Z', prefix }));
    }, pc);
    await page.evaluate(() => {   // the instant it says so, somebody types
        const status = /** @type {HTMLElement} */ (document.getElementById('ptStatus'));
        new MutationObserver(() => { if (/^Restored/.test(status.textContent ?? '')) sessionStorage.setItem('inert', String(document.querySelector('main')?.inert)); }).observe(status, { childList: true, characterData: true, subtree: true });
    });
    await page.locator('#payTransferChevron').click();
    await pasteBackup(page, text);
    const reloaded = page.waitForEvent('load');
    await page.locator('#ptPasteGo').click();
    await page.locator('.dialog-overlay.visible .dialog-btn-confirm').click();
    await reloaded;
    await payPageReady(page);
    expect(await page.evaluate(() => sessionStorage.getItem('inert')), 'the page could still be typed in').toBe('true');
    expect(await page.evaluate(k => localStorage.getItem(k), `${pc}code`)).toBe('1100L');
    expect(errors).toHaveLength(0);
});

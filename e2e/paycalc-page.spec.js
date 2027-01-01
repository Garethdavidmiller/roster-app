/**
 * paycalc-page.spec.js — the Pay Calculator (paycalc.html): the page itself — sign-in, the period
 * selector and picker, the privacy note and the desktop workspace.
 *
 * What more than one paycalc-*.spec.js file needs is in paycalc-helpers.js, including the roster rows
 * chosen by shape. Some tests still sign in as a long-standing roster row by name;
 * payroll-anonymity.test.mjs keeps any payroll figure from being written beside one.
 */
import { test, expect, withInventedMember } from './fixtures.js';
import { collectFatalErrors, seedSession, signInThroughOverlay } from './helpers.js';
import { setVisibility } from './admin-helpers.js';
import { JOINER, LONG_SERVING, openReturning, openInvented, PAY_2026_27_DAY, poundsOf, payPageReady, savedPayslips } from './paycalc-helpers.js';
import { calcProRateFactor, GRADES } from '../paycalc-calc.js';
import { HM_PAIRS } from '../paycalc-format.js';
import { periodByNum } from '../paycalc-periods.js';
import { memberSlug } from '../paycalc-migrations.js';

// THE REAL ROWS THESE TESTS SIGN IN AS ARE CHOSEN BY SHAPE, NEVER WRITTEN DOWN
// A pay test prices a payslip for whoever it signs in as, and the repository is public,
// so a roster name here would sit beside that member's pay (payroll-anonymity.test.mjs). Each row is
// found by a property the test depends on, and its storage prefix is derived from it.

test('the rows these tests sign in as are on the roster', () => {
    expect(JOINER, 'premise: a CEA who started on Tue 5 May 2026').toBeTruthy();
    expect(LONG_SERVING, 'premise: a CEA employed all of 2025/26').toBeTruthy();
});


// The page's own ? (owner, 28 Dec 2026): a minute's read that ends at the guide, which stays a page of its own.
test('paycalc: the ? beside the page\'s name says how to get a figure, and its last rows lead to the guide and the glossary', async ({ page }) => {
    const errors = collectFatalErrors(page);
    await seedSession(page);
    await page.goto('/paycalc.html');
    await payPageReady(page);
    expect(await page.locator('#periodSelect option').count(), 'signed in, the page has its payslips to choose from').toBeGreaterThan(10);
    const help = page.getByRole('button', { name: 'Help: Pay Calculator' }), panel = page.getByRole('dialog', { name: 'Pay Calculator', exact: true });
    const steps = () => page.evaluate(() => history.length), before = await steps();
    await help.click();
    await expect(panel.getByRole('heading', { name: 'Pay Calculator', exact: true })).toBeVisible();
    await expect(panel.locator('.tips-lb-onward')).toHaveText([/Pay Calculator Guide›$/, /What these words mean›$/]);
    const [head, row] = await panel.locator('.sp-ptile').evaluateAll(all => all.map(e => getComputedStyle(e).backgroundColor));
    expect(row, 'the guide\'s row wears the page\'s colour, as the panel\'s own tile does').toBe(head);
    await page.keyboard.press('Escape');
    await expect(panel).toBeHidden();
    await expect(help, 'focus is back on the ?').toBeFocused();

    // The guide row REPLACES the panel's place in history, so one Back from the guide is the Pay page, with no panel over it.
    await help.click();
    await panel.getByRole('link', { name: 'Pay Calculator Guide' }).click();
    await expect(page).toHaveURL(/paycalc-guide\.html$/);
    expect(await steps(), 'one step on from the Pay page, not two').toBe(before + 1);
    await page.goBack();
    await expect(page).toHaveURL(/paycalc\.html/);
    await expect(page.locator('#netDisplay')).toHaveText(/£\d/);
    await expect(page.locator('#tipsLightbox')).toBeHidden();
    expect(errors).toEqual([]);
});

// THE PRIVACY LINE (v24.32, owner). One note at the foot of the page carries it on every visit; the
// card at the TOP shows only until this member has saved settings or any hours — it is for the
// first visit, just before somebody types in payslip figures. Three states, and the third is the
// one a shortcut would break: ANOTHER member's data on a shared phone must not count as yours.
for (const { name, seed, topVisible } of [
    { name: 'a first visit shows it at the top', seed: {}, topVisible: true },
    { name: 'saved settings hide the top copy', seed: { myb_pc_gmiller_setup: '1' }, topVisible: false },
    { name: 'saved hours hide the top copy', seed: { myb_pc_gmiller_p3: JSON.stringify({ basic: '140' }) }, topVisible: false },
    // As long as this member's own slug: the page cuts its own prefix off a key, and a shorter one is misread whoever it is.
    { name: "another member’s data does not hide it", seed: { myb_pc_qsample_setup: '1', myb_pc_qsample_p3: '{}' }, topVisible: true },
]) {
    test(`paycalc privacy note: ${name}`, async ({ page }) => {
        const errors = collectFatalErrors(page);
        await seedSession(page);
        await page.addInitScript((kv) => {
            localStorage.setItem('myb_pc_ns_migrated', '1');
            for (const [k, v] of Object.entries(kv)) localStorage.setItem(k, v);
        }, seed);
        await page.goto('/paycalc.html');
        await expect(page.locator('#periodSelect option').first()).toBeAttached();
        const top = page.locator('#privacyNoteTop');
        if (topVisible) await expect(top).toBeVisible();
        else await expect(top).toBeHidden();
        // THE SETUP BANNER'S RESTORE LINE KEEPS THE SAME RULE (the iPhone audit, 7 Nov 2026): it
        // points an EMPTY calculator at Restore, so it shows exactly when the top note does. Its own
        // `hidden` is the rule's answer — read directly, because saved settings also confirm the
        // year and hide the whole banner, and a line inside a hidden banner is hidden whatever the
        // rule said. Where the rule says show, it must really be on screen.
        const restore = page.locator('#setupRestore');
        await expect(restore).toHaveJSProperty('hidden', !topVisible);
        if (topVisible) await expect(restore).toBeVisible();
        // The foot of the page says it on EVERY visit, whatever the top does — and says WHERE: in
        // this browser, because on an iPhone Safari and the Home Screen app keep separate copies.
        await expect(page.locator('.disclaimer .disclaimer-privacy')).toBeVisible();
        await expect(page.locator('.disclaimer .disclaimer-privacy')).toContainText('saved in this browser on this device');
        expect(errors).toHaveLength(0);
    });
}

// A SHARED DEVICE: ANOTHER MEMBER'S PAY DATA REACHES NOTHING OF THIS MEMBER'S (paycalc.md invariant 3)
// The rule is pinned in Node by key: paycalc-key-parity.test.mjs reads every key the source builds. What no source scan
// sees is an ENUMERATION — a year's payslips, the premium's hours, the backup card's list — that walks localStorage
// by the bare `myb_pc_` or slices keys by the prefix's LENGTH (Settings measured that one: 5 payslips counted against
// 2). So the colleague here has a slug the same length as the member's, a whole year and more of hours, another tax
// code and a loan, and every figure the page draws must be exactly what it draws with none of that on the device —
// and nothing the member does may touch a key of theirs.
test('paycalc: on a shared device a colleague’s pay data reaches no figure here, and nothing here writes to it', async ({ page }) => {
    const errors = collectFatalErrors(page);
    const colleague = await withInventedMember(page, { name: 'Z. Ownexample', currentWeek: 3, rosterType: 'main', role: 'CEA' });
    const theirs = `myb_pc_${memberSlug(colleague)}_`;
    /** @type {Record<string, string>} */
    const THEIRS = Object.fromEntries(Object.entries({
        setup: '1', setup_2025_26: '1', setup_2026_27: '1', code: 'BR', sl: 'plan2', grade: 'cea',
        ytd_src_2026_27: '53', ytd_pay_2026_27: '12000', ytd_tax_2026_27: '2400', hpp_est_2025_26: '987.65',
        ...savedPayslips(37, 55, { satH: 30, rdwH: 24, otH: 12 }),
    }).map(([k, v]) => [`${theirs}${k}`, v]));
    await page.addInitScript((kv) => {
        if (sessionStorage.getItem('__colleague_seeded')) return;
        sessionStorage.setItem('__colleague_seeded', '1');
        for (const [k, v] of Object.entries(kv)) localStorage.setItem(k, v);
    }, THEIRS);
    const pc = await openInvented(page, { name: 'B. Ownexample', clock: '2026-07-15T09:00:00Z', payday: '2026-07-31',
        size: { width: 1366, height: 768 } });
    expect(pc.length, 'premise: the two slugs are one length, so a slice by length would line up').toBe(theirs.length);

    /** Every figure and count the page draws, read in one evaluate. */
    const drawn = () => page.evaluate(() => {
        const text = (/** @type {string} */ id) => document.getElementById(id)?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
        const value = (/** @type {string} */ id) => /** @type {HTMLInputElement|null} */ (document.getElementById(id))?.value ?? '';
        const rows = Object.fromEntries([...document.querySelectorAll('[data-row]')]
            .map(el => [el.getAttribute('data-row'), el.querySelector('.val')?.textContent ?? el.textContent]));
        return { rows, net: text('netDisplay'), code: value('taxCode'), loan: value('studentLoan'), sat: value('satH'),
            ytdPay: value('ytdPay'), yearSoFar: text('ytdYearSoFar'), hpp: text('hppAmount') + ' ' + text('hppBasis'),
            backup: `${text('ptSummary')} ${text('ptInventory')}` };
    });
    const theirsNow = () => page.evaluate((pre) => Object.fromEntries(Object.keys(localStorage)
        .filter(k => k.startsWith(pre)).map(k => [k, localStorage.getItem(k)])), theirs);

    await page.locator('#satH').fill('5');
    await expect.poll(() => page.evaluate(k => JSON.parse(localStorage.getItem(k) ?? '{}').satH, `${pc}p54`),
        'the member’s own figure is saved under their own name').toBe(5);
    // Both states are read from a fresh load, so what is compared is the device's data and not what one visit painted
    // when (the backup card's list is drawn on load and on opening, not on every keystroke).
    await page.reload();
    await payPageReady(page);
    await expect(page.locator('#satH')).toHaveValue('5');
    const withColleague = await drawn();
    expect([withColleague.code, withColleague.loan, withColleague.ytdPay], 'none of the colleague’s settings').toEqual(['1257L', 'none', '']);
    expect(await theirsNow(), 'not one of the colleague’s keys was written, moved or deleted').toEqual(THEIRS);

    // The same member on the same device with the colleague gone: every figure the page draws is unchanged.
    await page.evaluate((pre) => { for (const k of Object.keys(localStorage)) if (k.startsWith(pre)) localStorage.removeItem(k); }, theirs);
    await page.reload();
    await payPageReady(page);
    await expect(page.locator('#satH')).toHaveValue('5');
    await expect.poll(drawn, 'a figure on this page moved when the colleague’s pay data left the device').toEqual(withColleague);
    expect(errors).toHaveLength(0);
});

// Desktop WORKSPACE layout (v16.67): Hours + Settings span the two wide work columns; a
// col-3 sidebar (.pc-side) stacks the result card and the four occasional cards, filling the
// column (the v16.14 lone-sticky-rail left a full-height navy void). Rendered-viewport
// assertions — a passing maths/unit suite never catches a broken grid. The two required
// review viewports (1366×768 laptop, 1440×900) plus the pre-existing 1280 guard.
for (const { w, h } of [{ w: 1024, h: 900 }, { w: 1280, h: 1000 }, { w: 1366, h: 768 }, { w: 1440, h: 900 }]) {
    test(`paycalc desktop workspace @${w}×${h}`, async ({ page }, testInfo) => {
        await page.setViewportSize({ width: w, height: h });
        await seedSession(page);
        // Suppress the one-time notices so we measure the underlying layout.
        await page.addInitScript(() => {
            localStorage.setItem('myb_pc_ns_migrated', '1');
        });
        await page.goto('/paycalc.html');
        await expect(page.locator('#settingsCard')).toBeVisible();
        // The roster-assist hint loads asynchronously and changes the Hours card height: measure once it has
        // answered and the take-home is priced, not after a guessed pause.
        await payPageReady(page);

        const overflow = await page.evaluate(
            () => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        expect(overflow, 'no horizontal overflow on desktop').toBeLessThanOrEqual(1);

        // The result rail is the primary live output — on-screen at load.
        await expect(page.locator('.result-card')).toBeInViewport();

        // WORKSPACE (above; result raised to the period-band row v16.71; to the top row in the laptop
        // polish, 13 Nov 2026): the sidebar shares the work column's row, so the take-home result
        // heads the top-right corner level with whatever heads the work column — on this first
        // visit, the welcome banner — and no navy void sits above it. NOT sticky.
        const zone = await page.evaluate(() => {
            const hh = document.getElementById('hoursCard').getBoundingClientRect();
            const ss = document.getElementById('settingsCard').getBoundingClientRect();
            const pc = /** @type {Element} */ ([...document.querySelector('.pc-work').children]
                .find(el => el.getClientRects().length)).getBoundingClientRect();
            const rr = document.querySelector('.result-card').getBoundingClientRect();
            const pp = document.getElementById('payslipCard').getBoundingClientRect();
            const bp = document.getElementById('backPayCard').getBoundingClientRect();
            return {
                sidebarRightOfHours: rr.left > hh.right - 2 && pp.left > hh.right - 2,
                // The result tops the right column: level with the first block of the work column
                // and strictly ABOVE the Hours card — no navy void sits above it. (Satin, only since 2.8: the
                // take-home's card stands 5px under the first note, its own margin.)
                resultTopsColumn: Math.round(rr.top - pc.top) === 5 && rr.top < hh.top - 10,
                // Settings spans the two work columns → wider than a single col-3 sidebar card.
                // (~1.45× at the tight 1024 end, more at wider viewports.)
                settingsWide: ss.width > pp.width * 1.2,
                // The occasional cards STACK under the result in col 3: same left edge as the
                // result, and Back-Pay is BELOW Improve-Accuracy (a column, not a 2-up row).
                // (Folded, they are one white list, inset 16px as the take-home's card is: Satin 1.1.)
                stacked: Math.abs(rr.left - pp.left) < 2 && Math.abs(pp.left - bp.left) < 2 && bp.top > pp.top + 10,
                resultNotSticky: getComputedStyle(document.querySelector('.result-card')).position !== 'sticky',
            };
        });
        expect(zone.sidebarRightOfHours, 'the col-3 sidebar is right of the work cards').toBe(true);
        expect(zone.resultTopsColumn, 'result tops column 3, level with the first block of the work column and above Hours').toBe(true);
        expect(zone.settingsWide, 'Settings spans the wide work columns').toBe(true);
        expect(zone.stacked, 'the occasional cards stack under the result in column 3').toBe(true);
        expect(zone.resultNotSticky, 'result is static in the sidebar (no longer a sticky rail)').toBe(true);

        // "Save settings" matches the fields it sits under (polish round 2). Under a tablet-up 280px
        // cap on `.btn-primary` (removed since: nothing it reached was meant to be capped) it ended
        // 368px short of the Tax code field above it at 1280, which read as a leftover, not a hierarchy.
        const saveFit = await page.evaluate(() => {
            const b = document.getElementById('saveSettingsBtn').getBoundingClientRect();
            const f = document.getElementById('taxCode').getBoundingClientRect();
            return { left: Math.round(b.left - f.left), width: Math.round(b.width - f.width) };
        });
        expect(saveFit, 'Save settings shares the Settings fields\' left edge and width').toEqual({ left: 0, width: 0 });

        // COLUMN SAFETY: the col-3 sidebar must not HORIZONTALLY overlap the two WORK cards
        // (Hours/Settings) — it is its own column. Geometric, so it's robust at the tight 1024 end too, and read
        // where the page stands: a scroll moves no box sideways (a scroll and a 200ms sleep stood here until the
        // test audit of 21 Dec 2026).
        const overlapPx = await page.evaluate(() => {
            const side = document.querySelector('.pc-side').getBoundingClientRect();
            return Math.max(...['hoursCard', 'settingsCard'].map(id => {
                const c = document.getElementById(id).getBoundingClientRect();
                return c.right - side.left;   // >0 means a work card extends past the sidebar's left edge = overlap
            }));
        });
        expect(overlapPx, 'the sidebar must not horizontally overlap the work columns').toBeLessThanOrEqual(1);

        await page.screenshot({ path: testInfo.outputPath(`paycalc-${w}x${h}.png`), fullPage: true });
    });
}

// A payday the calculator does not carry used to open the current payslip silently (whole-app review).
test('paycalc: a link to a payday outside the calculator says so, and a covered one says nothing', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-10-22T09:00:00Z'));
    await seedSession(page);
    await page.addInitScript(() => { localStorage.setItem('myb_pc_ns_migrated', '1'); });
    await page.goto('/paycalc.html?payday=2028-04-07');
    const note = page.locator('#periodLinkNote');
    await expect(note).toBeVisible();
    await expect(note).toContainText("There’s no payslip for 7 April 2028 in the calculator");
    await page.goto('/paycalc.html?month=2028-06');
    await expect(note).toContainText("There’s no payslip for June 2028 in the calculator");
    await page.goto('/paycalc.html?payday=2027-04-09');
    await payPageReady(page);   // the note ships hidden: only a page that has chosen its payslip has decided to stay quiet
    await expect(page.locator('#netPeriod'), 'premise: that payslip opened').toContainText('9 Apr');
    await expect(note).toBeHidden();
});

// The 31 Jul 2026 payslip prints its pension as TWO "Smart RPS CR Scheme" lines, £113.90 + £36.84:
// the 2026/27 rise began one week into that period (payslips re-read 10 Nov 2026). The field opens
// on their total — the table said £147.36, so that payslip's estimate was £3.38 out on pension alone.
test('paycalc: each payslip around the 2026/27 pension rise opens on the pension printed on it', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-11-10T09:00:00Z'));
    await seedSession(page);
    await page.addInitScript(() => { localStorage.setItem('myb_pc_ns_migrated', '1'); });
    for (const [payday, printed] of [['2026-07-03', '147.36'], ['2026-07-31', '150.74'], ['2026-08-28', '151.86']]) {
        await page.goto(`/paycalc.html?payday=${payday}`);
        await expect(page.locator('#pensionAmt'), `the ${payday} payslip`).toHaveValue(printed);
    }
});

// "From 768px the period buttons are as tall as the select beside them" (laptop polish, 13 Nov 2026) guarded today's
// row of three: Satin (only, since 2.8) draws the payslip as a heading between two navy circles, and
// satin-pages.spec.js → "Pay's payslip, its chevron and its arrows share one centre" holds them.

// THE SIGN-IN CARD EXPLAINS THE PAGE (v25.50). A visitor with no named session — a member whose
// session lapsed, or somebody who has not signed in here yet — met a bare "Pay Calculator · Sign in"
// with nothing to say what it was or who it was for.
test('paycalc: the sign-in card says what the calculator is, who it is for, and why you sign in as yourself', async ({ page }) => {
    const errors = collectFatalErrors(page);
    await page.goto('/paycalc.html');
    const about = page.locator('#loginAbout');
    await expect(about).toBeVisible();
    await expect(page, 'signed in here, not sent to another page').toHaveURL(/paycalc\.html$/);
    await expect(about).toContainText('Customer Experience Ambassadors and Supervisors (CEA and CES)');
    await expect(about).toContainText('under your own name, so you sign in as yourself.');
    await expect(about).not.toContainText('PIN');
    await expect(about.locator('a.login-about-link')).toHaveAttribute('href', './paycalc-guide.html');
    await expect(page.locator('#loginFootnote')).toContainText('shared screen');
    // The words DESCRIBE the dialog, so a screen reader announces them with the card.
    await expect(page.locator('#loginOverlay')).toHaveAttribute('aria-describedby', 'loginAbout');
    // The explanation sits ABOVE the form, so it is read before the fields it explains.
    const [aboutBox, fieldBox] = await Promise.all([about.boundingBox(), page.locator('#loginCard .login-field').first().boundingBox()]);
    expect(aboutBox && fieldBox && aboutBox.y + aboutBox.height <= fieldBox.y, 'the explanation is above the first field').toBe(true);
    expect(errors, 'Uncaught JS exceptions on the explained sign-in card').toHaveLength(0);
});

// The guide link is a second way OFF the sign-in card, so it keeps the Back link's rule: a sign-in in
// flight cannot be abandoned through it (the half signed-in state, v14.75). Read as the click's own
// answer, as the Back link's test does — `dispatchEvent` returns after every listener has run.
test('paycalc: the sign-in card\'s guide link is inert while a sign-in is in flight', async ({ page }) => {
    await page.addInitScript(() => { /** @type {any} */ (window).__E2E = { hangSignIn: true }; });
    await page.goto('/paycalc.html');
    const link = page.locator('#loginAbout a.login-about-link');
    await expect(link).toBeVisible();
    await expect(link).not.toHaveAttribute('aria-disabled', 'true');

    await signInThroughOverlay(page, 'G. Miller');
    await expect(page.locator('#loginSubmit')).toHaveText('Signing in…');

    await expect(link).toHaveAttribute('aria-disabled', 'true');
    const cancelled = await link.evaluate(el =>
        !el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, composed: true })));
    expect(cancelled, 'the guide link must cancel its own navigation during an in-flight sign-in').toBe(true);
    await expect(page).toHaveURL(/paycalc\.html/);
});

// THE PERIOD PICKER NAMES THE PERIOD THE PAGE IS COMPUTING (v23.42)
// From v23.36 the closed control a member reads is the ENHANCED TRIGGER, not the `<select>`. The
// select is 1px and `aria-hidden`, so its own `selectedOptions` is invisible to everybody — which
// is why this asserts the trigger's FACE and not the select's value.
//
// The three navigation paths all move the period through `_setSelectPeriod`, which sets
// `option.selected` — a change that mutates no attribute and fires no event, so nothing repainted
// the face. Measured before the fix: ←, →→ and a tax-year jump each left "● Paid 25 Sept 2026 ·
// P28" standing over a page computing 28 Aug 2026, 23 Oct 2026 and then 11 Apr **2025** — a take-
// home figure under a label naming the wrong tax year, with nothing on screen to say so.
//
// The tax-year jump is the case worth keeping even if the other two are ever refactored away: it
// is the only one that crosses a year, and the year is what makes a wrong label expensive rather
// than merely untidy.
test('paycalc: the period picker names the period the page is computing', async ({ page }) => {
    const errors = collectFatalErrors(page);
    // A payslip with one either side of it (test audit, 7 Nov 2026). On the real clock, once today's
    // payslip is the last one the calculator holds (until the next tax year is added to
    // TAX_YEARS), the second → is disabled and the click waits out the test's whole timeout.
    await page.clock.setFixedTime(new Date('2026-10-21T09:00:00Z'));
    await seedSession(page);
    await page.addInitScript(() => {
        localStorage.setItem('myb_pc_ns_migrated', '1');
    });
    await page.goto('/paycalc.html');
    await expect(page.locator('#settingsCard')).toBeVisible();

    // The face and the select must agree at every step. Read both in one evaluate so a re-render
    // between two locator reads cannot produce a false pass. Satin's face (only, since 2.8; paycalc-payslip-header.js
    // → periodFace) is the payday without its ● or its number, its month short — "Paid 23 Oct 2026" for
    // "● Paid 23 October 2026 · P32" — and its spoken name the face and the number.
    const agree = async (what) => {
        const { label, face, said } = await page.evaluate(() => {
            const sel = /** @type {HTMLSelectElement} */ (document.getElementById('periodSelect'));
            return {
                label: sel.selectedOptions[0]?.textContent?.trim() ?? '',
                face: document.querySelector('#periodSelectTrigger .fieldpick-face')?.textContent?.trim() ?? '',
                said: document.getElementById('periodSelectTrigger')?.getAttribute('aria-label') ?? '',
            };
        });
        expect(label, `${what}: the select should hold a period`).not.toBe('');
        const [, payday, num] = /** @type {RegExpMatchArray} */ (label.match(/^(?:● )?Paid (\d+ \w+ \d{4}) · (P\d+)$/));
        const [d, month, y] = payday.split(' ');
        expect(face, `${what}: the picker face must name the selected period`).toBe(`Paid ${d} ${month === 'May' ? month : month.slice(0, 3)} ${y}`);
        expect(said, `${what}: and its spoken name`).toBe(`Which payslip? ${face}, ${num}`);
        return label;
    };

    const start = await agree('on load');

    await page.locator('#prevBtn').click();
    const prev = await agree('after ←');
    expect(prev, '← should have moved the period').not.toBe(start);

    await page.locator('#nextBtn').click();
    await page.locator('#nextBtn').click();
    const next = await agree('after → →');
    expect(next, '→ → should have moved the period').not.toBe(prev);

    // Crossing a tax year — the expensive case.
    await page.locator('.ty-tabs button').first().click();
    const jumped = await agree('after a tax-year jump');
    expect(jumped, 'the tax-year jump should have moved the period').not.toBe(next);

    expect(errors, 'Uncaught JS exceptions').toHaveLength(0);
});

// PAY8 — the period sheet opened at April 2025 with the payslip on screen ~17 rows down, out of view.
test('paycalc: the pay-period picker opens on the payslip on screen', async ({ page }) => {
    await openReturning(page);
    await page.locator('#periodSelectTrigger').click();
    const current = page.locator('.picker-sheet .picker-opt.is-current');
    await expect(current).toHaveCount(1);
    await expect.poll(() => current.evaluate(el => {
        const panel = /** @type {HTMLElement} */ (el.closest('.picker-sheet')).getBoundingClientRect();
        const search = /** @type {HTMLElement} */ (document.querySelector('.picker-sheet .picker-search')).getBoundingClientRect();
        const r = el.getBoundingClientRect();
        return r.top >= search.bottom - 1 && r.bottom <= panel.bottom + 1;
    }), { message: 'the current payslip is in view below the search box' }).toBe(true);
    expect(await page.locator('.picker-sheet').evaluate(el => el.scrollTop), 'the sheet scrolled to it').toBeGreaterThan(0);
    // …and the scroll that brought the payslip up did not take the sheet's title and ✕ away with it:
    // they are one sticky block with the search box (shared-overlays.css → `.picker-top`).
    const inPanel = await page.locator('.picker-sheet').evaluate(panel => {
        const box = panel.getBoundingClientRect();
        const shown = (/** @type {string} */ sel) => { const r = /** @type {Element} */ (panel.querySelector(sel)).getBoundingClientRect();
            return r.top >= box.top - 1 && r.bottom <= box.bottom + 1; };
        return { title: shown('.picker-head b'), close: shown('.lb-close') };
    });
    expect(inPanel, 'the title and the ✕ are still on screen').toEqual({ title: true, close: true });
});

// shared-ui-5 — a search box is named by what its list holds. The payslip pickers' titles are
// questions, which have no noun to weld onto "Search", so each box was called a bare "Search". The list
// holds payslips, as the page calls them (Release 9: "pay period" was a second name for one thing).
test('paycalc: every payslip picker calls its search box "Search payslips"', async ({ page }) => {
    await openReturning(page);
    for (const id of ['periodSelect', 'pensionOptOutFrom', 'slPaidOffFrom']) {
        // Two of these sit in Settings rows shown only once they apply, so the trigger is pressed
        // through the DOM: what is under test is the sheet the trigger opens, not the row around it.
        await page.locator(`#${id}Trigger`).evaluate(el => /** @type {HTMLElement} */ (el).click());
        const box = page.locator('.picker-sheet .picker-search-input');
        await expect(box, `${id}: a list of payslips earns a search box`).toBeVisible();
        await expect(box, id).toHaveAttribute('aria-label', 'Search payslips');
        await page.keyboard.press('Escape');
        await expect(page.locator('.picker-sheet-overlay')).toBeHidden();
    }
});

// THE TAX-YEAR TABS KEEP YOUR PLACE; "WHICH PAYSLIP?" (evolution plan, Release 9)
// The tabs opened every year on its April payslip: last January took a tab, the picker and a 26-row list. Now a tab
// opens the same place in the other year, and the current year opens on today's payslip (taxYearTabTarget, unit-tested
// in paycalc-periods.test.mjs; this is the WIRING, through the real tabs). On 19 Dec 2026 today's payslip is 15 Jan 2027.
const R9_DAY = new Date('2026-12-19T09:00:00Z');
/** The payslip on screen as its picker names it, and the tax year its tabs mark. @param {import('@playwright/test').Page} page */
const onScreen = (page) => page.evaluate(() => [
    document.querySelector('#periodSelectTrigger .fieldpick-face')?.textContent?.trim(),
    document.querySelector('.ty-tab.active')?.textContent?.trim()]);
/** @param {import('@playwright/test').Page} page @param {Record<string, string>} [seed] the member's keys, unprefixed
 *  @param {Date} [day] the clock, 19 Dec 2026 unless a test needs another */
async function openOn19Dec(page, payday = '', seed = {}, day = R9_DAY) {
    await page.clock.setFixedTime(day);
    await seedSession(page);
    await page.addInitScript((s) => {
        localStorage.setItem('myb_pc_ns_migrated', '1');
        localStorage.setItem('myb_pc_gmiller_setup', '1');
        for (const [k, v] of Object.entries(s)) localStorage.setItem(`myb_pc_gmiller_${k}`, v);
    }, seed);
    await page.goto(`/paycalc.html${payday ? `?payday=${payday}` : ''}`);
    await expect(page.locator('#netDisplay')).toHaveText(/£\d/);
}

test('paycalc: a tax-year tab keeps your place — the same payslip of the other year, and today\'s in the current one', async ({ page }) => {
    const errors = collectFatalErrors(page);
    await openOn19Dec(page, '2026-03-13');                       // the last of 2025/26
    expect(await onScreen(page)).toEqual(['Paid 13 Mar 2026', '2025/26']);
    await page.locator('#tyTab1').click();
    expect(await onScreen(page), 'the current year opens on today\'s payslip, not on its own last').toEqual(['Paid 15 Jan 2027', '2026/27']);
    await page.locator('#prevBtn').click();                      // 18 Dec 2026, the 10th of 2026/27
    await page.locator('#tyTab0').click();
    expect(await onScreen(page), 'December to December').toEqual(['Paid 19 Dec 2025', '2025/26']);
    await page.locator('#tyTab0').click();
    expect(await onScreen(page), 'the year on screen: nothing moves').toEqual(['Paid 19 Dec 2025', '2025/26']);
    await page.locator('#tyTab1').click();
    expect(await onScreen(page), 'back to the current year: today\'s payslip').toEqual(['Paid 15 Jan 2027', '2026/27']);

    // The first and the last of a year keep their place too.
    await page.goto('/paycalc.html?payday=2027-03-12');         // the last of 2026/27
    await expect(page.locator('#netDisplay')).toHaveText(/£\d/);
    await page.locator('#tyTab0').click();
    expect(await onScreen(page), 'the last to the last').toEqual(['Paid 13 Mar 2026', '2025/26']);
    await page.goto('/paycalc.html?payday=2026-04-10');         // the first of 2026/27
    await expect(page.locator('#netDisplay')).toHaveText(/£\d/);
    await page.locator('#tyTab0').click();
    expect(await onScreen(page), 'the first to the first').toEqual(['Paid 11 Apr 2025', '2025/26']);
    expect(errors, `fatal errors: ${errors.join(', ')}`).toHaveLength(0);
});

// NEXT YEAR, BEFORE IT BEGINS (owner, 23 Dec 2026): 2027/28 is offered from December. Its tab opens on its first payslip,
// it asks nobody to check settings whose tax codes are not out, and it says the rate is today's.
test('paycalc: next year\'s tab opens on its first payslip, asks for no settings check, and says no pay rise is on record', async ({ page }) => {
    const errors = collectFatalErrors(page);
    await openOn19Dec(page, '', { setup_2026_27: '1' });
    await page.locator('#tyTab2').click();
    expect(await onScreen(page)).toEqual(['Paid 9 Apr 2027', '2027/28']);
    await expect(page.locator('#setupBanner'), 'no "check these" over a year still to come').toBeHidden();
    await expect(page.locator('#settingsHint')).toHaveText('2027/28 — £21.49/hr');
    await page.locator('#settingsChevron').click();
    await expect(page.locator('#rateStepNote')).toHaveText(/^There’s no pay rise on record for 2027\/28 yet/);
    await expect(page.locator('#rateStepNote')).toBeVisible();
    await page.locator('#tyTab1').click();
    expect(await onScreen(page), 'and back to today').toEqual(['Paid 15 Jan 2027', '2026/27']);
    expect(errors, `fatal errors: ${errors.join(', ')}`).toHaveLength(0);
});

test('paycalc: a page left open past a payday — the current year\'s tab and 📍 "Back to this pay period" mean the same payslip', async ({ page }) => {
    // Review of Release 9: the tab read today live while the 📍 kept the payslip the page opened on, so after the
    // 18 Dec payday the tab went to 15 Jan and the 📍 still showed, and went to 18 Dec. ONE live source now.
    const errors = collectFatalErrors(page);
    await openOn19Dec(page, '', {}, new Date('2026-12-17T09:00:00Z'));
    expect(await onScreen(page)).toEqual(['Paid 18 Dec 2026', '2026/27']);
    await page.clock.setFixedTime(R9_DAY);                      // 18 Dec is paid while the page stays open
    await page.locator('#tyTab0').click();
    await page.locator('#tyTab1').click();
    expect(await onScreen(page), 'the current year: today\'s payslip, now 15 Jan').toEqual(['Paid 15 Jan 2027', '2026/27']);
    await expect(page.locator('#todayPeriodBtn'), 'and the page agrees it is today\'s: no 📍 back to it').toBeHidden();
    await page.locator('#prevBtn').click();
    await expect(page.locator('#todayPeriodBtn')).toBeVisible();
    await page.locator('#todayPeriodBtn').click();
    expect(await onScreen(page), '📍 goes where the tab went').toEqual(['Paid 15 Jan 2027', '2026/27']);
    expect(errors, `fatal errors: ${errors.join(', ')}`).toHaveLength(0);
});

test('paycalc: in early April, before the new year\'s first payday, last year\'s tab opens the payslip just paid', async ({ page }) => {
    const errors = collectFatalErrors(page);
    await openOn19Dec(page, '', {}, new Date('2026-04-03T09:00:00Z'));
    expect(await onScreen(page)).toEqual(['Paid 10 Apr 2026', '2026/27']);
    await page.locator('#tyTab0').click();
    expect(await onScreen(page), 'its last, the one just paid — not 11 Apr 2025').toEqual(['Paid 13 Mar 2026', '2025/26']);
    await page.locator('#tyTab1').click();
    expect(await onScreen(page), 'and back: today\'s').toEqual(['Paid 10 Apr 2026', '2026/27']);
    expect(errors, `fatal errors: ${errors.join(', ')}`).toHaveLength(0);
});

test('paycalc: every link that names a payslip in another year lands on THAT payslip — and the tabs then keep its place', async ({ page }) => {
    test.setTimeout(60_000);   // four loads and four links: measured at 29–31 s against the 30 s default on a busy machine
    const errors = collectFatalErrors(page);
    /** Follow `link` and say where it landed. @param {import('@playwright/test').Locator} link */
    const follow = async (link) => {
        await expect(link).toBeVisible();
        await Promise.all([page.waitForURL(/payday=/), link.click()]);
        await expect(page.locator('#netDisplay')).toHaveText(/£\d/);
        return onScreen(page);
    };
    const openPremium = async () => {
        if (!await page.locator('#hppCardBody').evaluate(el => el.classList.contains('open'))) await page.locator('#hppCardToggle .collapse-chevron').click();
    };
    // The premium card's "Open your 13 March 2026 payslip", from a 2026/27 payslip: the rough source with no Taxable Pay.
    const rough = { hpp_mode_2025_26: JSON.stringify({ mode: 'ytd', exact: '' }), ytd_tax_2025_26: '3100.00' };
    await openOn19Dec(page, '2026-12-18', rough);
    await openPremium();
    expect(await follow(page.locator('#hppYtdNeeds a.hpp-ytd-link'))).toEqual(['Paid 13 Mar 2026', '2025/26']);
    await page.locator('#tyTab1').click();
    expect(await onScreen(page), 'and the current year\'s tab then opens today\'s').toEqual(['Paid 15 Jan 2027', '2026/27']);

    // Its "From which payslip? ›", for figures copied from 13 Feb 2026 (internal 48): that payslip, not the year's last.
    await openOn19Dec(page, '2026-12-18', { ...rough, ytd_pay_2025_26: '26100.00', ytd_tax_2025_26: '2900.00', ytd_src_2025_26: '48' });
    await openPremium();
    expect(await follow(page.locator('#hppYtdNeeds a.bp-ytd-link'))).toEqual(['Paid 13 Feb 2026', '2025/26']);

    // Back pay's "Year to Date ›" on 15 Jan 2027 names 28 Aug 2026, the payslip the lump came on.
    await openOn19Dec(page);
    if (!await page.locator('#backPayBody').evaluate(el => el.classList.contains('open'))) await page.locator('#backPayCardChevron').click();
    expect(await follow(page.locator('#backPayCard a.bp-ytd-link').first())).toEqual(['Paid 28 Aug 2026', '2026/27']);
    await page.locator('#tyTab0').click();
    expect(await onScreen(page), 'the 6th of 2026/27 to the 6th of 2025/26').toEqual(['Paid 29 Aug 2025', '2025/26']);
    expect(errors, `fatal errors: ${errors.join(', ')}`).toHaveLength(0);
});

test('paycalc: "Which payslip?" names the payslip title as the thing to choose — on screen, in its spoken name and its sheet', async ({ page }) => {
    await openOn19Dec(page);
    const label = page.locator('.period-pick-label');
    await expect(label).toHaveText('Which payslip?');
    await expect(label, 'a label for the picker\'s button, so a tap on it opens the picker').toHaveAttribute('for', 'periodSelectTrigger');
    await expect(label, 'read once, in the button\'s own name — not twice').toHaveAttribute('aria-hidden', 'true');
    const trigger = page.locator('#periodSelectTrigger');
    await expect(trigger).toHaveAccessibleName('Which payslip? Paid 15 Jan 2027, P44');
    const [l, t] = await Promise.all([label.boundingBox(), trigger.boundingBox()]);
    expect(/** @type {any} */ (l).y + /** @type {any} */ (l).height, 'the label sits over the title it names').toBeLessThanOrEqual(/** @type {any} */ (t).y + 1);
    await label.click();
    await expect(page.locator('.picker-sheet .picker-head b'), 'its sheet asks the same question').toHaveText('Which payslip?');
});

// Design review, Dec 2026: "3 grades" counted "From the roster", and "Choose a payslip" was counted as a payslip.
test('paycalc: the line under a picker\'s title counts payslips only, and says when to leave the grade alone', async ({ page }) => {
    await openOn19Dec(page);
    const sheet = page.locator('.picker-sheet'), line = sheet.locator('.picker-head span');
    await page.locator('#payslipCardChevron').click();
    await page.locator('#ytdSrcSelectTrigger').click();
    await expect(sheet.locator('.picker-opt').first(), 'premise: the list starts with a row that is no payslip').toContainText('Choose a payslip');
    const payslips = await sheet.locator('.picker-opt').filter({ hasText: /^●? ?Paid / }).count();
    expect(payslips).toBeGreaterThan(1);
    await expect(line).toHaveText(`${payslips} payslips`);
    await sheet.locator('.lb-close').click();
    await page.locator('#settingsChevron').click();
    await page.locator('#gradeSelectTrigger').click();
    await expect(line).toHaveText('Leave it on “From the roster” unless you’re acting up, or your grade there is wrong.');
});

// A JOINER'S FIRST PAYSLIP PAYS THEIR SHARE OF IT, ON THE PAGE
// paycalc-calc.test.mjs prices a joiner through `payslipGross` with the factor handed in, and checks by
// pattern that calculate() hands over the page's own lookups. Neither runs the real one: the factor
// read from the SIGNED-IN member's start date (`getProRateFactor`, paycalc-grade-setting.js). This does,
// through the page — the joining payslip's basic and London Allowance are their share of it, and the
// next payslip pays both in full (test audit, 4 Dec 2026).
test('paycalc: a joiner\'s first payslip pays their share of the basic and the London Allowance; the next pays both in full', async ({ page }) => {
    const pc = `myb_pc_${memberSlug(JOINER)}_`;
    await page.clock.setFixedTime(PAY_2026_27_DAY);
    await seedSession(page, JOINER);
    await page.addInitScript((k) => {
        localStorage.setItem('myb_pc_ns_migrated', '1');
        localStorage.setItem(`${k}grade`, 'cea');
        localStorage.setItem(`${k}setup`, '1');
    }, pc);
    await page.goto('/paycalc.html');
    await expect(page.locator('#netDisplay')).toHaveText(/£\d/);
    /** The breakdown row's £, by its label's start. @param {string} label */
    const row = async (label) => poundsOf(await page.locator('#bdRows .bd-row', { hasText: label }).first().locator('.b-val').textContent());
    const JOINING = 52, NEXT = 53;   // paid 5 June 2026, holding the 5 May start; paid 3 July 2026
    const p = /** @type {any} */ (periodByNum(JOINING));
    const share = calcProRateFactor(new Date(2026, 4, 5), p.start, p.cutoff);
    expect(share > 0 && share < 1, `premise: the start falls inside that payslip (share ${share})`).toBe(true);

    await page.locator('#periodSelect').selectOption(String(NEXT));
    await expect(page.locator('#bdRows')).toContainText('London Allowance');
    const fullLondon = await row('London Allowance');
    expect(fullLondon, 'premise: a whole payslip pays a London Allowance').toBeGreaterThan(0);

    await page.locator('#periodSelect').selectOption(String(JOINING));
    await expect.poll(() => row('London Allowance'), 'the joining payslip’s allowance is their share of it, to the penny')
        .toBeCloseTo(fullLondon * share, 2);
    // Its basic pay is the share of the contracted hours, to the penny (£2,799.90 = 140h × 27/28 × £20.74), once no
    // Saturday or bank holiday hour of the calendar's takes any of them (every box typed 0): "less than a whole
    // payslip's, more than nothing" passed any share at all (test audit, 21 Dec 2026).
    for (const { hId, mId } of HM_PAIRS) for (const id of [hId, mId]) if (await page.locator(`#${id}`).isVisible()) await page.locator(`#${id}`).fill('0');
    await expect(page.locator('input.roster-suggested'), 'no box is left in the calendar’s gold').toHaveCount(0);
    const rate = Number(await page.locator('#hourlyRate').inputValue());
    await expect.poll(() => row('Basic pay — Mon–Fri'), `${GRADES.cea.contr}h × ${share} at £${rate}`)
        .toBe(Math.round(GRADES.cea.contr * share * rate * 100) / 100);
});

// A PAGE LEFT OPEN (an installed app keeps one for days): what was recorded since is read on coming back, and "this pay period" moves with the date.
/** Leave the page and come back to it at `to`. @param {import('@playwright/test').Page} page @param {string} to */
async function backAt(page, to) { await setVisibility(page, 'hidden'); await page.clock.setFixedTime(new Date(to)); await setVisibility(page, 'visible'); }

test('the calendar is read again after more than five minutes away', async ({ page }) => {
    await openInvented(page, { name: 'R. Awayexample', clock: '2026-11-07T09:00:00Z', payday: '2026-10-23' });
    await expect(page.locator('#rosterStateBadge')).toHaveText(/Includes recorded changes/);
    await expect(page.locator('#rdwH')).toHaveValue('');
    await page.evaluate(() => { /** @type {any} */ (window).__E2E.docs = [{ id: 'a', memberName: 'R. Awayexample', date: '2026-10-07', type: 'rdw', value: '06:00-14:00', source: 'manual' }]; });
    await backAt(page, '2026-11-07T09:10:00Z');
    await expect(page.locator('#rdwH')).toHaveValue('8');
});

test('a page left open past its payday offers the way to the payslip being earned now', async ({ page }) => {
    await openInvented(page, { name: 'D. Dayexample', clock: '2026-12-10T09:00:00Z', payday: '2026-12-18' });
    await expect(page.locator('#todayPeriodBtn')).toBeHidden();
    const offered = () => page.locator('#ytdSrcSelect option').evaluateAll(all => all.map(o => o.textContent).filter(w => /18 Dec/.test(w ?? '')).length);
    expect(await offered(), 'premise: not before its cut-off').toBe(0);
    await backAt(page, '2026-12-19T09:00:00Z');
    await expect(page.locator('#todayPeriodBtn')).toBeVisible();
    expect(await offered(), 'the payslip paid since is not in “From which payslip?”').toBe(1);
});

/**
 * print.spec.js — PAPER IS A SEPARATE PRODUCT SURFACE, AND NOTHING WAS CHECKING IT.
 *
 * Every other e2e spec here asks what the app looks like on a screen. None of them can see the
 * print stylesheet at all, and the defects this suite pins were all of the same shape: the page
 * renders perfectly, no assertion fails, no axe rule fires, and the SHEET is wrong. Five shipped
 * that way and were found only by rendering PDFs and reading them back (external review + the
 * v23.20 audit):
 *
 *   · a pay estimate whose "Your Settings" heading stood over nothing
 *   · five surfaces composed for US Letter in a UK railway app
 *   · a guide printing a "← Back to calendar" website link
 *   · a 24-page reference that printed 8 pages on an engine that skips `beforeprint`
 *   · a Daily Huddle that stopped at row 30 of 40 with nothing saying so
 *
 * Four of those five are SILENT LOSSES — the sheet looks finished. That is the argument for
 * checking paper mechanically rather than trusting somebody to print one occasionally.
 *
 * WHAT IS ASSERTED, AND WHY IN THIS FORM. Page GEOMETRY is read from the generated PDF's own
 * MediaBox, because that is the one thing only a real print run knows. Everything else is measured
 * on the live DOM under `emulateMedia({ media: 'print' })`, which is both faster and more precise
 * about the CAUSE — a height of 0 names the rule that did it, where a missing word in extracted PDF
 * text could be a dozen things. No pdf-parsing dependency is added for that reason.
 *
 * CHROMIUM ONLY, deliberately and narrowly: `page.pdf()` exists in no other engine, so the two
 * geometry tests skip elsewhere. The print-media DOM tests run everywhere, which matters — WebKit
 * is the engine half this station reads on, and it is where the `beforeprint` assumption came from.
 */
import { test, expect, forcePasswordSet } from './fixtures.js';
import { seedSession, seedMember, seedMemberSession, waitForPageSettled, signInThroughOverlay } from './helpers.js';
import zlib from 'node:zlib';
import { GUIDE_PAGES } from '../scripts/app-pages.mjs';

/** A4 portrait in points, to the nearest whole number: 595 × 842. Landscape is the transpose. */
const A4_W = 595, A4_H = 842;

/**
 * The page box the browser actually composed, straight out of the PDF's own MediaBox.
 * Regex rather than a parser: this is the only fact needed from the file, and a print suite should
 * not drag in a PDF library to learn it.
 * @param {import('@playwright/test').Page} page
 */
async function pageBox(page) {
    const buf = await page.pdf({ preferCSSPageSize: true, printBackground: true });
    const m = /MediaBox\s*\[\s*0\s+0\s+([\d.]+)\s+([\d.]+)\s*\]/.exec(buf.toString('latin1'));
    if (!m) throw new Error('no MediaBox in the generated PDF');
    return { w: Math.round(+m[1]), h: Math.round(+m[2]) };
}

/** @param {import('@playwright/test').Page} page @param {() => any} fn */
async function inPrint(page, fn) {
    await page.emulateMedia({ media: 'print' });
    try { return await page.evaluate(fn); } finally { await page.emulateMedia({ media: null }); }
}

// ── PAPER SIZE ──────────────────────────────────────────────────────────────────────────────────
// Without an `@page size` the browser picks its own default, and on a Chromium built for US locales
// that is LETTER — 216×279mm, six wider and eighteen shorter than A4. Every page break is then
// computed against a page that is not the sheet in the tray. Four of these five guides had no
// `@page` at all until v23.20, and the failure is invisible from the screen.
test.describe('every printable document states A4', () => {
    for (const guide of GUIDE_PAGES.map(p => p.file.replace(/\.html$/, ''))) {
        test(`${guide} prints A4 portrait @print`, async ({ page, browserName }) => {
            test.skip(browserName !== 'chromium', 'page.pdf() is Chromium-only');
            await page.goto(`/${guide}.html`);
            await expect(page.locator('h1, .page-header').first()).toBeVisible();
            expect(await pageBox(page)).toEqual({ w: A4_W, h: A4_H });
        });
    }
});

// ── THE STAFF GUIDE IS TWO SHEETS: ONE STAFF, ONE ADMIN (polish round 2) ───────────────────────
// It is two pages by design and printed as FOUR, each guide overrunning its sheet into a mostly
// empty second one. The print rules in staff-guide.css take back the air — one sheet margin instead
// of two stacked, tighter leading and gaps — without changing a type size or removing a word. The
// margin is small: measured (v25.82), the Staff Guide has about 4px to spare, so adding a line to it
// will print a third sheet and fail HERE. That is intended — accepting a third sheet, or finding
// the space, should be a decision rather than something a content edit does quietly.
test('the Staff & Admin Guide prints on two A4 sheets @print', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'page.pdf() is Chromium-only');
    await page.goto('/staff-guide.html');
    await expect(page.locator('.guide-header').first()).toBeAttached();
    await page.evaluate(() => document.fonts.ready);
    const pdf = (await page.pdf({ preferCSSPageSize: true, printBackground: true })).toString('latin1');
    const counts = [...pdf.matchAll(/\/Count\s+(\d+)/g)].map(m => +m[1]);
    expect(Math.max(...counts), 'one sheet for the Staff Guide, one for the Admin Guide').toBe(2);
});

// ── A PRINTED MONTH IS ONE SHEET — checked where it can fail a merge (test audit, 7 Nov 2026) ───
// print-visual.spec.js asserts this before it compares a picture, but that lane is opt-in and its CI
// job is report-only, so a month that spilt onto a second sheet could not fail any gate. The count is
// read off the PDF the same way, with no PDF library: the page tree's largest `/Count`, or the page
// objects counted where a file has no `/Count`. Two months: the print-visual baseline's July 2026 (five
// rows), and August 2026, which starts on a Saturday and so needs SIX rows — the tallest a month gets,
// and the one that would spill first.
/** @param {Buffer} pdf */
function sheetCount(pdf) {
    const s = pdf.toString('latin1');
    const counts = [...s.matchAll(/\/Count\s+(\d+)/g)].map(m => +m[1]);
    if (counts.length) return Math.max(...counts);
    return (s.match(/\/Type\s*\/Page[^s]/g) || []).length;
}
for (const [label, day, rows] of /** @type {Array<[string, string, number]>} */ ([
    ['July 2026, five rows', '2026-07-15T09:00:00Z', 5],
    ['August 2026, six rows', '2026-08-15T09:00:00Z', 6],
])) {
    test(`a printed calendar month fits one sheet — ${label} @print`, async ({ page, browserName }) => {
        test.skip(browserName !== 'chromium', 'page.pdf() is Chromium-only');
        await page.clock.setFixedTime(new Date(day));
        await page.setViewportSize({ width: 1280, height: 900 });
        await seedSession(page, 'G. Miller');
        await seedMember(page, 'G. Miller');
        // A restorable Firebase identity as well as the session: without it the Calendar shows its
        // sign-in card rather than the roster, and that would be printed instead (visual-harness.js).
        await page.addInitScript(() => { window.__E2E = Object.assign(window.__E2E || {}, { authUser: true }); });
        await page.goto('/index.html');
        await expect(page.locator('.calendar-day:not(.other-month)').first()).toBeVisible();
        // The month drawn is the one meant: its weeks counted off the grid (the leading days of the
        // previous month are drawn; the trailing ones are not), so the label above is a fact.
        const cells = await page.locator('#calendarDisplay .calendar-day').count();
        expect(Math.ceil(cells / 7), `premise: ${label}`).toBe(rows);
        await page.evaluate(() => document.fonts.ready);
        const pdf = await page.pdf({ preferCSSPageSize: true, printBackground: true });
        expect(sheetCount(pdf), 'a printed month must fit one sheet').toBe(1);
    });
}

// ── THE ROSTER'S ORIENTATION FOLLOWS THE VIEW ───────────────────────────────────────────────────
// Landscape used to be installed by the About lightbox's Print button, so Ctrl+P, File → Print, the
// `p` shortcut and AirPrint all printed the seven-column week grid portrait. This drives NONE of
// those controls — it renders the page directly, which is what every one of them ends up doing —
// and the third leg is the one the old code could not guarantee, because removal depended on an
// `afterprint` iOS may never fire.
test('Team View owns its paper, and gives it back @print', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'page.pdf() is Chromium-only');
    await seedSession(page);
    await page.goto('/index.html');
    await expect(page.locator('#teamViewBtn')).toBeAttached();
    // The Calendar has SETTLED, waited for rather than slept 1,500ms past (test audit, 7 Nov 2026):
    // with a session and no Firebase identity it settles on its sign-in card (see the helper).
    await waitForPageSettled(page);

    expect(await pageBox(page), 'month view prints portrait').toEqual({ w: A4_W, h: A4_H });

    // Synchronised on the paper rule rather than on the grid being VISIBLE: under the hermetic
    // Firebase stub the week table renders into a container the boot leaves hidden, which says
    // nothing about the subject here. The assertion is still the PDF's own page box.
    await page.evaluate(() => document.getElementById('teamViewBtn')?.click());
    await expect.poll(() => page.evaluate(() => !!document.getElementById('tvPrintPage')),
        { message: 'entering team view installs the landscape rule' }).toBe(true);
    expect(await pageBox(page), 'the week grid prints landscape').toEqual({ w: A4_H, h: A4_W });

    await page.evaluate(() => document.getElementById('teamViewBtn')?.click());
    await expect.poll(() => page.evaluate(() => !!document.getElementById('tvPrintPage')),
        { message: 'leaving team view removes it again' }).toBe(false);
    expect(await pageBox(page), 'leaving team view gives the portrait page back')
        .toEqual({ w: A4_W, h: A4_H });
});

// ── THE PAY ESTIMATE KEEPS ITS ASSUMPTIONS ──────────────────────────────────────────────────────
// `.collapsible-body` rests at `max-height: 0`, and the print block lifted that for the breakdown
// only — so a collapsed Settings card printed its heading and then nothing, over a take-home figure
// with no grade, rate, tax code or pension to check it against later.
//
// The collapsed state is what the app itself produces: `paycalc-settings.js` opens the card only
// for first-time users and closes it 2.5s after a save. This test therefore closes it explicitly,
// because a freshly seeded browser is a first-time user and would pass while every established
// member's sheet was blank — the exact reason the defect survived.
test('a collapsed Settings card still prints its values @print', async ({ page }) => {
    await seedSession(page);
    await page.addInitScript(() => {
        localStorage.setItem('myb_pc_ytd_notice_2_shown', '1');
        localStorage.setItem('myb_pc_ns_migrated', '1');
    });
    await page.goto('/paycalc.html');
    await expect(page.locator('#settingsCard')).toBeVisible();

    // Close it through the REAL control, and wait for the collapse to SETTLE.
    // The first version of this test did `classList.remove('open')` and measured at once — and
    // passed with the fix reverted, because `.collapsible-body` transitions `max-height` over
    // --dur-slower, so it was reading a frame at 1485px on the way down from 1800 rather than a
    // collapsed card. A test that measures an animation frame cannot see the state it guards.
    await page.locator('#settingsToggle .collapse-chevron').click();
    await expect.poll(() => page.evaluate(
        () => Math.round(document.getElementById('settingsBody').getBoundingClientRect().height)),
        { message: 'the card is actually collapsed on screen before print is asked about it' })
        .toBe(0);

    const h = await inPrint(page, () => {
        const b = document.getElementById('settingsBody');
        const grade = document.getElementById("gradeSelect");
        const face = document.getElementById('gradeSelectTrigger');
        return { body: Math.round(b.getBoundingClientRect().height),
                 gradeVisible: !!(grade && grade.getBoundingClientRect().height > 0),
                 painted: !!face && getComputedStyle(face).visibility === 'visible' };
    });
    expect(h.body, 'the Settings body has height on paper even when collapsed on screen')
        .toBeGreaterThan(100);
    expect(h.gradeVisible, 'the grade field itself reaches the paper').toBe(true);
    // PAINTED, not only laid out (desktop audit, 7 Nov 2026): a shut body is `visibility: hidden` on
    // screen, which keeps its controls out of the Tab order, and a box with height but no paint would
    // pass both checks above. Read at once, because a delayed transition would hold it hidden for 0.3s.
    expect(h.painted, 'the grade the estimate used is drawn on the sheet').toBe(true);
});

// ── NAVIGATION IS NOT A DOCUMENT ────────────────────────────────────────────────────────────────
// `guide-shell.css` hides every guide's HEADER back arrow; the footer link is a per-guide element
// and railcard's was simply missed, printing 38px tall. Asserted across all five rather than the
// one that broke — a per-guide element is exactly the kind that gets added again.
test('no guide prints a website navigation link @print', async ({ page }) => {
    for (const guide of GUIDE_PAGES.map(p => p.file.replace(/\.html$/, ''))) {
        await page.goto(`/${guide}.html`);
        const visible = await inPrint(page, () =>
            [...document.querySelectorAll('a')]
                .filter(a => /back to (calendar|roster)/i.test(a.textContent || ''))
                .filter(a => a.getBoundingClientRect().height > 0)
                .map(a => a.textContent.trim()));
        expect(visible, `${guide} prints a back link`).toEqual([]);
    }
});

// ── PRINT PREPARATION MUST NOT DEPEND ON `beforeprint` ──────────────────────────────────────────
// FIP prepared its content only in a `beforeprint` handler, on an assumption `calendar-app.js`
// contradicts for the engine half this station reads on. Measured cost when it does not fire:
// 8 printed pages instead of 24. `window.print` is stubbed out here so ONLY the click path runs —
// which is the whole point, and is why this test does not need a real print dialog.
test('the FIP print button prepares without beforeprint @print', async ({ page }) => {
    await page.goto('/fip-guide.html');
    await expect(page.locator('.btn-print')).toBeVisible();
    const closedBefore = await page.evaluate(() => document.querySelectorAll('details:not([open])').length);
    expect(closedBefore, 'the fixture needs collapsed countries to be worth anything')
        .toBeGreaterThan(10);

    await page.evaluate(() => { window.print = () => {}; });
    await page.locator('.btn-print').click();
    expect(await page.evaluate(() => document.querySelectorAll('details:not([open])').length),
        'every country is open before the printer is reached').toBe(0);

    // IDEMPOTENCE, which is not a nicety: on every desktop browser BOTH routes now fire, and a
    // second snapshot would record every `details` as already open — after which restore leaves the
    // guide permanently expanded. Printing must never be a way to change the page.
    await page.evaluate(() => {
        window.dispatchEvent(new Event('beforeprint'));
        window.dispatchEvent(new Event('afterprint'));
    });
    expect(await page.evaluate(() => document.querySelectorAll('details:not([open])').length),
        'a second prepare must not destroy the restore snapshot').toBe(closedBefore);
});

// ── A HOME-SCREEN APP ON iOS 27 CANNOT PRINT, AND THE BUTTON SAYS SO (v24.61, audit A1) ─────────
// `window.print()` is a no-op there (WebKit 325259), so a print control that just calls it is a
// dead button. The guard keys on `navigator.standalone` (iOS-only, Home Screen launch only), faked
// here, and `window.print` is instrumented rather than stubbed so the assertion is that it was NOT
// reached. The user agent is the FROZEN one a real iOS 27 iPhone sends, `18_7` (whole-app review,
// Oct 2026): these tests used an invented `27_0`, which is how a guard that read the version passed
// here and stood down on every real device.
const IOS27_STANDALONE = () => {
    Object.defineProperty(navigator, 'standalone', { value: true, configurable: true });
    Object.defineProperty(navigator, 'userAgent', { value: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148', configurable: true });
    /** @type {any} */ (window).__prints = 0;
    window.print = () => { /** @type {any} */ (window).__prints++; };
    /** @type {any} */ (window).__opened = [];
    window.open = (/** @type {any} */ url) => { /** @type {any} */ (window).__opened.push(String(url)); return null; };
};
test('a guide in a home-screen app on iOS 27 explains instead of printing, and offers Safari @print', async ({ page }) => {
    await page.addInitScript(IOS27_STANDALONE);
    await page.goto('/railcard-guide.html');
    await page.locator('.btn-print').click();
    const notice = page.locator('#printUnavailable');
    await expect(notice).toContainText('Open this page in Safari');
    expect(await page.evaluate(() => /** @type {any} */ (window).__prints), 'window.print must not be reached').toBe(0);
    await notice.getByRole('button', { name: 'Open in Safari' }).click();
    expect(await page.evaluate(() => /** @type {any} */ (window).__opened), 'the one tap opens THIS page where printing works')
        .toEqual([page.url()]);
    // A second tap does not stack a second notice.
    await page.locator('.btn-print').click();
    await expect(page.locator('.print-unavailable')).toHaveCount(1);
});
// The strip's button is where focus goes when the strip appears, so its ring is the first thing a keyboard or switch
// user is shown — and it was gold on the strip's pale blue: 1.45:1 against the 3:1 a focus ring needs (whole-app
// review, Nov 2026). Measured as painted, the ring's colour against the strip it is drawn on.
test('the "printing isn’t available" button wears a focus ring its strip lets you see @print', async ({ page }) => {
    await page.addInitScript(IOS27_STANDALONE);
    await page.goto('/railcard-guide.html');
    await page.locator('.btn-print').click();
    const open = page.locator('#printUnavailable').getByRole('button', { name: 'Open in Safari' });
    await expect(open).toBeVisible();
    // Reached by the keyboard, out to the PDF button and back: a ring is drawn for keyboard focus, and only travel
    // counts as that in every engine. A lone Shift then a scripted focus does in Chromium and not in WebKit, which
    // left this test reading an unfocused-looking button there (10 Nov 2026).
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Tab');
    await expect(open, 'premise: Tab came back to the strip\'s button').toBeFocused();
    const m = await open.evaluate(el => {
        const ctx = /** @type {CanvasRenderingContext2D} */ (document.createElement('canvas').getContext('2d', { willReadFrequently: true }));
        /** @param {string} c */
        const rgb = (c) => { ctx.clearRect(0, 0, 1, 1); ctx.fillStyle = c; ctx.fillRect(0, 0, 1, 1); return [...ctx.getImageData(0, 0, 1, 1).data].slice(0, 3); };
        /** @param {number[]} v */
        const lum = (v) => { const [r, g, b] = v.map(x => { x /= 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
        const strip = getComputedStyle(/** @type {HTMLElement} */ (el.closest('.print-unavailable'))).backgroundColor;
        const [hi, lo] = [lum(rgb(getComputedStyle(el).outlineColor)), lum(rgb(strip))].sort((a, b) => b - a);
        return { visible: el.matches(':focus-visible'), style: getComputedStyle(el).outlineStyle, ratio: (hi + 0.05) / (lo + 0.05) };
    });
    expect(m.visible, 'premise: the focus is a keyboard\'s').toBe(true);
    expect(m.style, 'the button draws a ring').toBe('solid');
    expect(m.ratio, `the ring is ${m.ratio.toFixed(2)}:1 on its strip`).toBeGreaterThanOrEqual(3);
});
test('the FIP per-country print is guarded the same way @print', async ({ page }) => {
    await page.addInitScript(IOS27_STANDALONE);
    await page.goto('/fip-guide.html');
    await page.locator('#country-fr > summary').click();
    const closed = () => page.locator('details:not([open])').count();
    const before = await closed();
    await page.locator('#country-fr .btn-print-country').click();
    await expect(page.locator('#printUnavailable')).toBeVisible();
    expect(await page.evaluate(() => /** @type {any} */ (window).__prints)).toBe(0);
    // No print is coming, so nothing else would close what the prepare opened (whole-app review).
    expect(await closed(), 'the cards the prepare opened are closed again').toBe(before);
    await page.locator('.btn-print').click();
    expect(await closed(), 'and for the header button too').toBe(before);
});
test('the same iPhone in a Safari TAB still prints — the guard is about the shell, not the engine @print', async ({ page }) => {
    await page.addInitScript(() => {
        Object.defineProperty(navigator, 'userAgent', { value: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.0 Mobile/15E148 Safari/604.1', configurable: true });
        /** @type {any} */ (window).__prints = 0;
        window.print = () => { /** @type {any} */ (window).__prints++; };
    });
    await page.goto('/railcard-guide.html');
    await page.locator('.btn-print').click();
    expect(await page.evaluate(() => /** @type {any} */ (window).__prints)).toBe(1);
    await expect(page.locator('#printUnavailable')).toHaveCount(0);
});
test('the Calendar\'s print key in a home-screen app on iOS 27 opens the explanation dialog @print', async ({ page }) => {
    await page.addInitScript(IOS27_STANDALONE);
    // A session the Calendar actually GRANTS, and the live grid before the key. The shortcuts do
    // nothing while access is undecided or refused (whole-app review, Oct 2026) — the grid is behind
    // the card then — and the plain session seed never reaches the grant under the hermetic stub,
    // so this pressed P on a locked Calendar and passed only because the lock used to ignore that.
    await seedMemberSession(page);
    await page.goto('/index.html');
    await expect(page.locator('#calendarDisplay')).toBeVisible({ timeout: 20_000 });
    await page.keyboard.press('p');
    await expect(page.getByRole('button', { name: 'Open in Safari' })).toBeVisible();
    expect(await page.evaluate(() => /** @type {any} */ (window).__prints)).toBe(0);
});

// ONE TAP, ONE PRINT (shared-ui-7). About's Print closes the panel and prints once the fade is over —
// and the panel stays on screen, and tappable, through that fade, so every further tap queued another
// print: the print dialog came back after the first was closed, and in a home-screen app on iOS 27 two
// "Printing isn't available here" dialogs stacked, so Close appeared not to work.
test('About: a double tap on Print prints once @print', async ({ page }) => {
    await page.addInitScript(() => {
        /** @type {any} */ (window).__prints = 0;
        window.print = () => { /** @type {any} */ (window).__prints++; };
    });
    await seedMemberSession(page);
    await page.goto('/index.html');
    await expect(page.locator('#calendarDisplay')).toBeVisible({ timeout: 20_000 });
    await page.locator('.title-icon').first().click();
    await expect(page.locator('#iconLightbox')).toHaveClass(/\bopen\b/);
    await page.locator('#lightboxPrintBtn').dblclick();
    await expect.poll(() => page.evaluate(() => /** @type {any} */ (window).__prints)).toBe(1);
    await page.waitForTimeout(800);   // well past the 500 ms the second tap's print would have waited
    expect(await page.evaluate(() => /** @type {any} */ (window).__prints), 'one print per tap that opened it').toBe(1);
    // …and opening the panel again re-arms the button.
    await page.locator('.title-icon').first().click();
    await expect(page.locator('#iconLightbox')).toHaveClass(/\bopen\b/);
    await page.locator('#lightboxPrintBtn').click();
    await expect.poll(() => page.evaluate(() => /** @type {any} */ (window).__prints), { message: 'the next opening prints too' }).toBe(2);
});

// THE PRINT BUTTON'S EMOJI STAYS DECORATIVE (lightbox review, 22 Nov 2026). The Calendar's About relabels its Print
// button for the view on screen, and it did so with `textContent`, which wiped the markup's aria-hidden emoji span on
// the first open: a screen reader then said "printer, Print this calendar". The accessible name is the words alone.
test('About: the Print button\'s emoji stays hidden from a screen reader, in both views @print', async ({ page }) => {
    await seedMemberSession(page);
    await page.goto('/index.html');
    await expect(page.locator('#calendarDisplay')).toBeVisible({ timeout: 20_000 });
    const btn = page.locator('#lightboxPrintBtn');
    for (const [view, words, hint] of [['the month', 'Print this calendar', 'Prints the current month’s calendar'],
                                       ['Team Week View', 'Print this week’s roster', /A4 landscape/]]) {
        if (view === 'Team Week View') await page.locator('#teamViewBtn').click();
        await page.locator('.title-icon').first().click();
        await expect(page.locator('#iconLightbox')).toHaveClass(/\bopen\b/);
        await expect(btn, `${view}: the button's name is its words, without the emoji's`).toHaveAccessibleName(words);
        await expect(btn.locator('span[aria-hidden="true"]'), `${view}: the emoji keeps its own hidden span`).toHaveText('🖨️');
        await expect(page.locator('#lightboxPrintHint')).toHaveText(hint);
        await page.locator('#iconLightboxClose').click();
        await expect(page.locator('#iconLightbox')).not.toHaveClass(/\bopen\b/);
    }
});

// PRINT WAITS FOR THE CLOSE, NOT A CLOCK (lightbox review R1-11, 22 Nov 2026). About's Print waited a fixed 500 ms
// for the panel's fade, so under reduced motion — where the close finishes at once — it still kept the reader waiting
// half a second. It waits on `close()`'s promise now: the fade and the Back echo, and no longer than they take. And it
// still prints only once the panel has gone, so the panel is never on the paper.
test('About: under reduced motion Print prints as soon as the panel has gone @print', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.addInitScript(() => {
        const w = /** @type {any} */ (window);
        w.__printed = null;
        window.print = () => {
            const lb = /** @type {HTMLElement} */ (document.getElementById('iconLightbox'));
            w.__printed = { after: performance.now() - w.__tapped, panelUp: lb.classList.contains('visible') };
        };
    });
    await seedMemberSession(page);
    await page.goto('/index.html');
    await expect(page.locator('#calendarDisplay')).toBeVisible({ timeout: 20_000 });
    await page.locator('.title-icon').first().click();
    await expect(page.locator('#iconLightbox')).toHaveClass(/\bopen\b/);
    await page.locator('#lightboxPrintBtn').evaluate(b => { /** @type {any} */ (window).__tapped = performance.now(); /** @type {HTMLElement} */ (b).click(); });
    await expect.poll(() => page.evaluate(() => /** @type {any} */ (window).__printed)).not.toBeNull();
    const printed = await page.evaluate(() => /** @type {any} */ (window).__printed);
    expect(printed.panelUp, 'it printed with the panel still on the page').toBe(false);
    expect(printed.after, `it waited ${Math.round(printed.after)} ms for a close that had already finished`).toBeLessThan(400);
});

// ── THE PRINT BUTTON PRINTS WHAT IS ON SCREEN (v23.27) ──────────────────────────────────────────
// The prepare used to un-hide every card the finder had filtered out, so a traveller looking at one
// country got the whole guide — 25 pages, at a station, before a trip. Opening a collapsed card is
// a rendering repair (the print engine drops a closed `details`); un-hiding a filtered one overrides
// a choice the reader made. The two are now separated, and this is the half that had no test.
test('the FIP print button prints the countries on screen, not all of them @print', async ({ page }) => {
    await page.goto('/fip-guide.html');
    await page.locator('#countrySearch').fill('Belgium');
    const hiddenBefore = await page.evaluate(() =>
        [...document.querySelectorAll('[id^="country-"]')].filter(c => c.hidden).length);
    expect(hiddenBefore, 'the filter has to have hidden something for this to mean anything')
        .toBeGreaterThan(10);

    await page.evaluate(() => { window.print = () => {}; });
    await page.locator('.btn-print').click();
    expect(await page.evaluate(() =>
        [...document.querySelectorAll('[id^="country-"]')].filter(c => c.hidden).length),
        'a filtered guide prints the filter').toBe(hiddenBefore);
    // …and what IS shown still reaches the paper opened, which is the repair this handler exists
    // for: a closed `details` prints as an empty bordered strip.
    expect(await page.evaluate(() => [...document.querySelectorAll('[id^="country-"]')]
        .filter(c => !c.hidden)
        .every(c => c.tagName !== 'DETAILS' || /** @type {HTMLDetailsElement} */ (c).open)),
        'every country still on screen is open for the printer').toBe(true);

    // …and IN PRINT MEDIA, which is where the paper is decided. The two checks above are about the
    // DOM, and they passed for a year while the print stylesheet un-hid every filtered card (an author
    // `display` outranks the browser's [hidden] rule) and the button printed all 32 countries (whole-
    // app review, 10 Nov 2026). So: no filtered-out country has a box on paper, every shown one does.
    const onPaper = await inPrint(page, () => [...document.querySelectorAll('[id^="country-"]')]
        .map(c => ({ id: c.id, hidden: /** @type {HTMLElement} */ (c).hidden, h: c.getBoundingClientRect().height })));
    expect(onPaper.filter(c => c.hidden && c.h > 0).map(c => c.id), 'a filtered-out country prints').toEqual([]);
    expect(onPaper.filter(c => !c.hidden && c.h === 0).map(c => c.id), 'a country on screen does not print').toEqual([]);

    // And the button says which of the two it will do — the visible label cannot change (shared
    // header geometry), so the accessible name is where the scope has to live.
    // Derived from the DOM, not written down: the query matches whichever cards mention Belgium,
    // and a hardcoded number here would be a claim about the guide's prose.
    const shown = await page.evaluate(() =>
        [...document.querySelectorAll('[id^="country-"]')].filter(c => !c.hidden).length);
    // Cards, not countries (whole-app check, Nov 2026): one of them is Lake Constance's ferries.
    await expect(page.locator('.btn-print'))
        .toHaveAttribute('aria-label', new RegExp(`the ${shown} cards? shown, with what to carry and the key rules`));

    // …and a SIGHTED reader is told too (v23.31). The accessible name above is announced on focus;
    // a traveller filtering to one country never focuses the button before pressing it, so until
    // now nothing on screen said the ⤓ PDF would follow the filter — which is the entire point of
    // the behaviour this test pins. The cue lives on the finder's own count line.
    await expect(page.locator('#countryCount')).toContainText('the PDF saves these, with what to carry and the key rules');

    await page.locator('#countryClear').click();
    await expect(page.locator('.btn-print')).toHaveAttribute('aria-label', /whole FIP guide/);
    // Unfiltered, the whole guide prints, which is what a PDF button is assumed to do — so the cue
    // goes away with the filter rather than stating the obvious.
    await expect(page.locator('#countryCount')).toBeHidden();
});

// ── AND THE RESTORE MAY NOT DEPEND ON `afterprint` EITHER (v23.27) ──────────────────────────────
// The prepare stopped trusting `beforeprint`; the restore was left trusting `afterprint`, which is
// the same event from the same engine. On the AirPrint route neither fires, so the guide stays
// expanded — printing becomes a way to permanently change the page. `visibilitychange` is the one
// signal every engine sends when the print sheet is dismissed.
test('the FIP guide is put back after a print that never fires afterprint @print', async ({ page }) => {
    await page.goto('/fip-guide.html');
    const closedBefore = await page.evaluate(() => document.querySelectorAll('details:not([open])').length);
    expect(closedBefore, 'the fixture needs collapsed countries').toBeGreaterThan(10);

    await page.evaluate(() => { window.print = () => {}; });
    await page.locator('.btn-print').click();
    expect(await page.evaluate(() => document.querySelectorAll('details:not([open])').length))
        .toBe(0);

    // No `afterprint` — that is the case under test. Only the visibility signal.
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    expect(await page.evaluate(() => document.querySelectorAll('details:not([open])').length),
        'the countries the reader had collapsed must come back collapsed').toBe(closedBefore);
});

// ── THE DAILY HUDDLE IS NOT PRINTED ─────────────────────────────────────────────────────────────
// Owner decision (7 Sep 2026): the Huddle is read in the app, not on paper. Before this, the viewer
// had no print rules at all and clipped a 40-row day plan to 30 rows with nothing saying so — the
// hazard was never the styling, it was a sheet that looks complete and is not. The replacement has
// to be checked from BOTH sides: the Huddle must not reach the paper, AND the reader must not be
// silently handed the calendar instead, which would be the same surprise with a tidier finish.
test('an open Daily Huddle is not printed, and says so @print', async ({ page }) => {
    await seedSession(page);
    await page.goto('/index.html');
    await expect(page.locator('#huddleViewer')).toBeAttached();

    const opened = await page.evaluate(() => {
        const v = document.getElementById('huddleViewer');
        const body = v?.querySelector('#huddleViewerBody');
        if (!v || !body) return false;
        v.classList.add('visible', 'open');
        body.innerHTML = '<table>' + Array.from({ length: 40 },
            (_, i) => `<tr><td>Job ${i + 1}</td><td>Duty ${i + 1}</td></tr>`).join('') + '</table>';
        return true;
    });
    expect(opened, 'the Huddle viewer and its body must exist to test this').toBe(true);

    const seen = await inPrint(page, () => {
        const v = document.getElementById('huddleViewer');
        const rows = [...document.querySelectorAll('#huddleViewerBody tr')];
        const cal = document.querySelector('.container');
        // ::before carries the notice, so it is read from the computed style rather than the DOM.
        const notice = getComputedStyle(document.body, '::before').content || '';
        return {
            viewerH: Math.round(v.getBoundingClientRect().height),
            anyRowVisible: rows.some(r => r.getBoundingClientRect().height > 0),
            calendarVisible: !!cal && cal.getBoundingClientRect().height > 0,
            noticeMentionsHuddle: /Huddle/.test(notice),
        };
    });
    expect(seen.viewerH, 'the Huddle viewer has no height on paper').toBe(0);
    expect(seen.anyRowVisible, 'no row of the day plan reaches the paper').toBe(false);
    // The other half: the reader asked to print the Huddle, so they must not just get the month
    // grid with no explanation. Where `:has()` is unsupported this degrades to the calendar, which
    // is why the notice is asserted but the calendar being hidden is asserted alongside it.
    expect(seen.noticeMentionsHuddle, 'the sheet explains what happened').toBe(true);
    expect(seen.calendarVisible, 'the calendar is not silently substituted').toBe(false);
});


// ── AN OPEN LIGHTBOX DOES NOT CUT THE PRINT TO ONE SHEET (whole-app review, Nov 2026) ────────────────
// Every lightbox scroll-locks the page by fixing the body (shared.css → body.lb-open), and the lock stayed
// on in print: Ctrl/Cmd+P with Pay's help sheet open printed ONE sheet of three, shifted up by however far
// the page had been scrolled, and Trains printed its open Tips panel over a cut-down page. Counted off the
// real PDF, against the same page printed with nothing open; the shift is the body's computed position.
test('printing with a lightbox open prints the whole page, and not the lightbox @print', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'page.pdf() is Chromium-only');
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.clock.setFixedTime(new Date('2026-10-21T09:00:00Z'));
    await seedSession(page, 'G. Miller');
    for (const [url, ready, open, panel] of /** @type {Array<[string, string, string, string]>} */ ([
        ['/paycalc.html', '.ty-tab.active', '.btn-card-tips[data-card]', '#tipsLightbox'],
        ['/trains.html', '.btn-card-tips', '.btn-card-tips', '#tipsLightbox'],
    ])) {
        await page.goto(url);
        await page.locator(ready).first().waitFor();
        await page.evaluate(() => document.fonts.ready);
        // On A4 (v28.97) Trains' page fits one sheet, and a lock that cut the print to one sheet would
        // then pass unseen. A tall block in the page's own column gives it a second sheet to lose.
        if (url === '/trains.html') await page.evaluate(() => {
            const tall = document.createElement('div');
            tall.style.height = '1400px';
            document.getElementById('trainsMain')?.append(tall);
        });
        const closed = sheetCount(await page.pdf({ preferCSSPageSize: true, printBackground: true }));
        expect(closed, `premise: ${url} prints on more than one sheet`).toBeGreaterThan(1);
        await page.evaluate(() => window.scrollTo(0, 600));
        await page.locator(open).first().click();
        await expect(page.locator(panel)).toHaveClass(/\bopen\b/);
        expect(await page.evaluate(() => document.body.classList.contains('lb-open')), `premise: ${url} is scroll-locked`).toBe(true);
        expect(sheetCount(await page.pdf({ preferCSSPageSize: true, printBackground: true })), `${url} with a lightbox open`).toBe(closed);
        const onPaper = await inPrint(page, () => ({ body: getComputedStyle(document.body).position,
            panel: getComputedStyle(/** @type {HTMLElement} */ (document.querySelector('.lb-overlay.open'))).display }));
        expect(onPaper, `${url}: on paper the body flows and the lightbox is gone`).toEqual({ body: 'static', panel: 'none' });
        await page.keyboard.press('Escape');
    }
});

// ── A SHIFT BADGE KEEPS ITS FILL ON PAPER, ON ANY PAGE (whole-app review, Nov 2026) ─────────────────
// Printed without "Background graphics" — Chrome's default — a filled badge lost its fill and kept its white
// word, which then vanished on white paper. Only pages that set `print-color-adjust: exact` on everything
// were spared; shared.css now sets it on the badges themselves. Read off the PDF: the colours its content
// streams paint, for one badge as printed and for the same badge forced back to `economy`.
test('a shift badge keeps its fill on paper even with background graphics off @print', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'page.pdf() is Chromium-only');
    /** The fill colours a PDF's content streams set. @param {Buffer} pdf */
    const painted = (pdf) => {
        const found = new Set();
        for (const m of pdf.toString('latin1').matchAll(/stream\r?\n([\s\S]*?)endstream/g)) {
            let body;
            try { body = zlib.inflateSync(Buffer.from(m[1], 'latin1')).toString('latin1'); } catch { continue; }
            for (const c of body.matchAll(/(-?[\d.]+ -?[\d.]+ -?[\d.]+) rg/g)) found.add(c[1]);
        }
        return found;
    };
    // Settings prints a page of its own and sets no `print-color-adjust` on `*` — a page that trusts the badge.
    // Signed in: under a sign-in sheet the card prints alone, and the badge would not reach the paper at all.
    await seedSession(page, 'G. Miller');
    await page.goto('/settings.html');
    await waitForPageSettled(page);
    await expect(page.locator('#loginOverlay.visible'), 'premise: no sign-in sheet over the page').toHaveCount(0);
    await page.evaluate(() => {
        const badge = document.createElement('span');
        badge.className = 'shift-badge badge-early';
        badge.id = 'printedBadge';
        badge.textContent = '☀️ Early';
        document.body.prepend(badge);
    });
    const kept = painted(await page.pdf({ printBackground: false }));
    await page.locator('#printedBadge').evaluate(el => {
        el.style.setProperty('print-color-adjust', 'economy', 'important');
        el.style.setProperty('-webkit-print-color-adjust', 'economy', 'important');
    });
    const dropped = painted(await page.pdf({ printBackground: false }));
    expect([...kept].filter(c => !dropped.has(c)), 'the badge\'s fill is not on the paper').not.toEqual([]);
});

// …but a SIGN-IN sheet keeps its lock on paper. Behind the set-password card is the signed-in page it is holding
// back — a mandatory step (auth.spec.js) — so printing must not be the way round it: the card prints, alone.
test('printing behind the set-password card prints the card, not the page it holds back @print', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'page.pdf() is Chromium-only');
    await forcePasswordSet(page);
    await page.goto('/paycalc.html');
    await signInThroughOverlay(page, 'G. Miller');
    await expect(page.locator('#pwForceOverlay')).toBeVisible();
    expect(sheetCount(await page.pdf({ preferCSSPageSize: true, printBackground: true })), 'one sheet: the card').toBe(1);
    expect(await inPrint(page, () => getComputedStyle(document.body).position), 'the body stays locked on paper').toBe('fixed');
    await expectCardAlone(page);
});

// …AND ALONE IN THE TEXT, TOO (whole-app check, 10 Nov 2026). The sheet only painted over the page it holds back, so
// on paper that page was still laid out beneath it: invisible, but in the PDF — selectable, searchable, copied out
// with the card. Measured with pdftotext: Trains' sheet carried 88 words of its page, New link's 126, Pay's 65, and
// the Calendar's a member's name. Read both ways round: under print media no text outside the card has a box (which
// names the culprit), and the PDF holds exactly the text runs of the card printed with nothing else in the document.
/** Text-showing operators in a PDF's content streams: how much text the sheet carries. @param {Buffer} pdf */
function textRuns(pdf) {
    let runs = 0;
    for (const m of pdf.toString('latin1').matchAll(/stream\r?\n([\s\S]*?)endstream/g)) {
        let body;
        try { body = zlib.inflateSync(Buffer.from(m[1], 'latin1')).toString('latin1'); } catch { continue; }
        runs += (body.match(/\bT[jJ]\b/g) || []).length;
    }
    return runs;
}
/** The sign-in sheet on screen prints alone: nothing outside it on paper, and nothing else in the PDF.
 *  Ends with the rest of the page REMOVED, so it is the last thing a test does. @param {import('@playwright/test').Page} page */
async function expectCardAlone(page) {
    const outside = await inPrint(page, () => {
        const card = document.querySelector('#loginOverlay.visible, #pwForceOverlay.visible');
        const found = [];
        const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        for (let t = walk.nextNode(); t; t = walk.nextNode()) {
            if (!t.textContent?.trim() || card?.contains(t)) continue;
            const r = document.createRange();
            r.selectNodeContents(t);
            const el = t.parentElement;
            if (r.getClientRects().length) found.push(`${el?.id ? '#' + el.id : el?.tagName}: ${t.textContent.trim().slice(0, 30)}`);
        }
        return { card: !!card?.getClientRects().length, found };
    });
    expect(outside.card, 'the card itself prints').toBe(true);
    expect(outside.found.slice(0, 5), 'page text on the paper under the sign-in card').toEqual([]);
    await page.evaluate(() => document.fonts.ready);
    const sheet = textRuns(await page.pdf({ preferCSSPageSize: true, printBackground: true }));
    await page.evaluate(() => { for (const el of [...document.body.children]) if (!el.matches('#loginOverlay, #pwForceOverlay')) el.remove(); });
    const cardOnly = textRuns(await page.pdf({ preferCSSPageSize: true, printBackground: true }));
    expect(cardOnly, 'premise: the card has text of its own').toBeGreaterThan(0);
    expect(sheet, 'the PDF carries text beyond the card\'s').toBe(cardOnly);
}

// Pay is the set-password test above: it signs in through its own chain and does not lay a sheet over a lost session.
for (const [url, ready] of /** @type {Array<[string, string]>} */ ([
    ['/trains.html', '.btn-card-tips'], ['/newlink.html', 'main h2'], ['/link-designer.html', '#linksGridCard'],
])) {
    test(`a session lost on ${url} prints the sign-in card alone, its page in no part of the PDF @print`, async ({ page, browserName }) => {
        test.skip(browserName !== 'chromium', 'page.pdf() is Chromium-only');
        await page.setViewportSize({ width: 1280, height: 900 });
        await seedSession(page, 'G. Miller');
        await page.addInitScript(() => {
            localStorage.setItem('myb_pc_ns_migrated', '1');
            localStorage.setItem('myb_links_welcome_seen', '1');
            const w = /** @type {any} */ (window);
            w.__E2E = { ...(w.__E2E || {}), authUser: true };
        });
        await page.goto(url);
        await page.locator(ready).first().waitFor();
        await waitForPageSettled(page);
        // The way a session goes mid-visit: a refused token refresh, heard by page-session.js.
        await page.evaluate(() => /** @type {any} */ (window).__E2E.revokeAuth());
        await expect(page.locator('#loginOverlay')).toBeVisible({ timeout: 8000 });
        expect(await page.locator('#loginOverlay').evaluate(el => el.classList.contains('login-overlay--inline')),
            'premise: the sheet, not the inline card').toBe(false);
        await expectCardAlone(page);
    });
}

// ── A NAME IS NEVER ELLIPSISED ON PAPER (v23.71) ────────────────────────────────────────────────
//
// THE MEASUREMENT THAT MISSED THIS IS THE POINT. The v23.20 print review checked the team table by
// reading each name cell's box and recorded "no cell over its box, no ellipsis in either
// orientation". That was a reasonable test and it returned the wrong answer: with `overflow: hidden`
// and `text-overflow: ellipsis`, a cell reports `scrollWidth === clientWidth` while the compositor
// is drawing an ellipsis. Measured here before the fix — 157 === 157 on the very cell that printed
// "R. Forrester-Black…". The rasterised sheet in `print-visual.spec.js` disagreed on sight.
//
// So this asserts the RULE rather than the geometry, because the geometry is what lied. On screen
// the ellipsis is correct — the column is narrow so seven day columns fit a phone, and a member can
// widen, scroll or tap. On paper none of that exists, and a truncated colleague is unrecoverable.
//
// It lives here, in the BLOCKING lane, deliberately: `print-visual.spec.js` found this and pins it
// beautifully, but that lane is report-only by design, so a rule protected there alone is protected
// by something that cannot fail a build.
test('no team-view name is truncated on paper @print', async ({ page }) => {
    await seedSession(page, 'G. Miller');
    await page.addInitScript(() => {
        const w = /** @type {any} */ (window);
        w.__E2E = Object.assign(w.__E2E || {}, { authUser: true });
    });
    await page.goto('/index.html');
    await expect(page.locator('.calendar-day').first()).toBeVisible();
    await page.locator('#teamViewBtn').click();
    await expect(page.locator('.team-week-text').first()).toBeVisible();

    const cells = await inPrint(page, () => {
        const out = [];
        for (const c of document.querySelectorAll('.team-table tbody th.tv-name-col')) {
            const cs = getComputedStyle(c);
            out.push({
                name: (c.textContent || '').trim(),
                whiteSpace: cs.whiteSpace,
                textOverflow: cs.textOverflow,
                overflow: cs.overflowX,
            });
        }
        return out;
    });

    expect(cells.length, 'the team table must have name cells to test').toBeGreaterThan(10);
    // The longest active name is 23 characters and is the one that truncated. Assert the rule on
    // EVERY row rather than on that name, so a longer starter is covered the day they join.
    const clipped = cells.filter(c => c.whiteSpace === 'nowrap' || c.textOverflow === 'ellipsis');
    expect(clipped.map(c => c.name), 'these names would print with an ellipsis and no way to read the rest').toEqual([]);
});

// ── EVERY PRINTED CELL WEARS ITS KEY'S EDGE (owner, 10 Nov 2026) ────────────────────────────────────
// The print rules repaint every cell's edge grey, then give each kind its own back — and four (Early,
// Late, Spare, RDW) had nothing putting theirs back, so on paper they had grey edges beside a printed
// key showing coloured ones. Built from the real stylesheet under print media, one cell and one swatch
// per kind, so a month that happens to hold no Spare day cannot let a missing rule pass.
test('every kind of printed day cell has the edge its swatch in the printed key shows @print', async ({ page }) => {
    await seedSession(page, 'G. Miller');
    await page.addInitScript(() => {
        const w = /** @type {any} */ (window);
        w.__E2E = Object.assign(w.__E2E || {}, { authUser: true });
    });
    await page.goto('/index.html');
    await expect(page.locator('.calendar-day').first()).toBeVisible();
    const edges = await inPrint(page, () => {
        const KINDS = /** @type {const} */ ([
            ['rest', 'rest-day'], ['early', 'early-shift'], ['late', 'late-shift'], ['night', 'night-shift'],
            ['spare', 'spare-day'], ['rdw', 'rdw-day'], ['al', 'al-day'], ['sick', 'sick-day'], ['other', 'other-day'],
        ]);
        const host = /** @type {Element} */ (document.querySelector('#calendarDisplay'));
        const plain = document.createElement('div');
        plain.className = 'calendar-day';
        host.append(plain);
        const grey = getComputedStyle(plain).borderTopColor;
        plain.remove();
        return { grey, kinds: KINDS.map(([swatch, cellClass]) => {
            const cell = document.createElement('div');
            cell.className = `calendar-day ${cellClass}`;
            const key = document.createElement('span');
            key.className = `legend-color ${swatch}`;
            host.append(cell, key);
            const out = { kind: cellClass, cell: getComputedStyle(cell).borderTopColor, key: getComputedStyle(key).borderTopColor };
            cell.remove(); key.remove();
            return out;
        }) };
    });
    for (const k of edges.kinds) {
        expect(k.cell, `${k.kind} prints a grey edge beside a coloured swatch`).not.toBe(edges.grey);
        expect(k.cell, `${k.kind}'s printed edge is not its swatch's`).toBe(k.key);
    }
});

// The printed header names ONE member ("Team Member: <selected>"), which is right for a personal
// calendar and wrong for Team View, where the sheet is a whole grade.
test('a printed Team View is not headed with one member\'s name @print', async ({ page }) => {
    await seedSession(page, 'G. Miller');
    await page.addInitScript(() => {
        const w = /** @type {any} */ (window);
        w.__E2E = Object.assign(w.__E2E || {}, { authUser: true });
    });
    await page.goto('/index.html');
    await expect(page.locator('.calendar-day').first()).toBeVisible();
    const headerAfter = () => getComputedStyle(/** @type {Element} */ (document.querySelector('.header')), '::after').content;
    expect(await inPrint(page, headerAfter), 'the personal calendar keeps its member line').toContain('Team Member');
    await page.locator('#teamViewBtn').click();
    await expect(page.locator('.team-week-text').first()).toBeVisible();
    expect(await inPrint(page, headerAfter), 'a grade printed under one colleague\'s name').toBe('none');
});

// …and a LOCKED Calendar is headed with nobody (18 Nov 2026): the header was stamped with the name last
// chosen on this device, over a sheet with no calendar on it. Read as the sheet would be, with the
// unlocked page's line kept as the premise, so the rule cannot pass by removing the line everywhere.
test('a locked Calendar is not headed with a member\'s name @print', async ({ page }) => {
    await seedMember(page);   // a calendar was chosen on this device; nothing here unlocks it
    await page.goto('/index.html');
    await expect(page.locator('#loginPassword'), 'premise: the front door, locked').toBeVisible();
    expect(await page.locator('.header').getAttribute('data-member-name'), 'premise: the header is stamped with a name').toBeTruthy();
    const headerAfter = () => getComputedStyle(/** @type {Element} */ (document.querySelector('.header')), '::after').content;
    expect(await inPrint(page, headerAfter), 'a locked page was headed with a member\'s name').toBe('none');
    // The same page, granted: the line is back (the class is the grant's, calendar-access.js).
    await page.evaluate(() => document.body.classList.add('calendar-unlocked'));
    expect(await inPrint(page, headerAfter)).toContain('Team Member');
});

// ── A SAVED COPY IS LABELLED ON PAPER TOO (whole-app review, 10 Nov 2026) ───────────────────────
// Both labels that say a month is drawn from a saved copy were `display: none` in print, so the sheet
// carried the copy's shifts and nothing to say they might be out of date: "Saved copy — couldn't check
// for changes" (CALENDAR_DATA.md 18) and the member's own stored copy's "Checking for changes…" (17).
// The words print; only Try again, which paper cannot press, does not. Measured on the real PDF first:
// the sheet's text held no "Saved copy" at all.
/** What the sheet shows of a copy's label, read under print media.
 *  @param {import('@playwright/test').Page} page @param {string} sel */
async function printedLabel(page, sel) {
    await page.emulateMedia({ media: 'print' });
    try {
        return await page.evaluate((s) => {
            const n = document.querySelector(`#calendarDisplay ${s}`);
            if (!n) return null;
            const b = n.querySelector('.calendar-stale-retry');
            return { shown: getComputedStyle(n).display !== 'none' && n.getBoundingClientRect().height > 0,
                     words: (n.querySelector('[role="status"]') ?? n).textContent,
                     retryShown: !!b && getComputedStyle(b).display !== 'none' };
        }, sel);
    } finally { await page.emulateMedia({ media: null }); }
}

test('a month drawn from this device\'s cache keeps its "Saved copy" label on paper, without Try again @print', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-09-16T09:00:00Z'));
    await seedMember(page);
    await seedMemberSession(page);
    await page.addInitScript(() => {
        const w = /** @type {any} */ (window); w.__E2E = w.__E2E || {};
        w.__E2E.docs = [{ id: 'nov', memberName: 'G. Miller', date: '2026-11-11', type: 'annual_leave', value: 'AL', note: '' }];
        // A device that read November whole on an earlier day — only that makes the cache's November a saved
        // copy (cal-data-3, 0c03654a: rows another page cached one member at a time are not one).
        localStorage.setItem('myb_cal_whole_months', JSON.stringify(['2026-11']));
    });
    await page.goto('/index.html');
    await expect(page.locator('.calendar-day').first()).toBeVisible();
    // November is outside the first load's window, so a read the cache answers is labelled by the note.
    await page.evaluate(() => { /** @type {any} */ (window).__E2E.docsFromCache = true; });
    await page.locator('#nextMonth').click();
    await page.locator('#nextMonth').click();
    await expect(page.locator('.calendar-stale-note'), 'premise: the month is the saved copy').toBeVisible();
    await expect(page.locator('.calendar-stale-retry'), 'premise: with its Try again').toBeVisible();

    const label = await printedLabel(page, '.calendar-stale-note');
    expect(label?.shown, 'the sheet says the month is a saved copy').toBe(true);
    expect(label?.words).toBe('Saved copy — couldn’t check for changes');
    expect(label?.retryShown, 'a button paper cannot press is left off').toBe(false);
});

test('the member\'s own stored copy keeps its "Checking for changes…" label on paper @print', async ({ page }) => {
    test.setTimeout(60_000);
    const now = new Date();
    const month = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    await seedSession(page, 'G. Miller');
    await seedMember(page, 'G. Miller');
    await page.addInitScript(([m]) => {
        if (sessionStorage.getItem('__e2e_snapshot_seeded')) return;
        sessionStorage.setItem('__e2e_snapshot_seeded', '1');
        localStorage.setItem('myb_cal_snapshot', JSON.stringify({ v: 1, member: 'G. Miller',
            months: { [m]: { savedAt: Date.now(), days: { [`${m}-02`]: { type: 'annual_leave', value: 'AL' } } } } }));
        // The live read is held, so the month on screen is the stored copy for the whole test.
        window.__E2E = Object.assign(window.__E2E || {}, { authUser: true, docsDelayMs: 30_000 });
    }, [month]);
    await page.goto('/index.html');
    await expect(page.locator('#calendarDisplay .calendar-snapshot-note'), 'premise: the copy is on screen')
        .toBeVisible({ timeout: 20_000 });

    const label = await printedLabel(page, '.calendar-snapshot-note');
    expect(label?.shown, 'the sheet says the month is the stored copy').toBe(true);
    expect(label?.words).toBe('Checking for changes…');
});

// ── THE BEST FIGURE IS MARKED ON PAPER AS ITS KEY SAYS (whole-app review, 10 Nov 2026) ─────────
// Under each New link table the key says "Green is the best of the three for you". On paper the best
// figure was forced black, and the browser's default print (no background graphics) dropped its green
// pill, so it differed from its neighbours by weight alone while the key went on promising green.
test('New link: the best figure prints in the green pill its key promises @print', async ({ page }) => {
    await seedSession(page, 'G. Miller');
    await page.goto('/newlink.html');
    await page.locator('[data-persona="earlies"]').click();
    await expect(page.locator('#nlPersonaPanel .nl-best').first(), 'premise: a table with a best figure').toBeVisible();
    const look = await inPrint(page, () => {
        const read = (/** @type {string} */ s) => {
            const cs = getComputedStyle(/** @type {Element} */ (document.querySelector(s)));
            return { colour: cs.color, pill: cs.backgroundColor, kept: cs.printColorAdjust || cs.webkitPrintColorAdjust };
        };
        return { best: read('.nl-fig .nl-best b'), key: read('.nl-best-key'), plain: read('.nl-fig-row td:not(.nl-best):not(.nl-today)') };
    });
    expect([look.best.kept, look.key.kept], 'both pills survive a print without background graphics').toEqual(['exact', 'exact']);
    expect({ colour: look.best.colour, pill: look.best.pill }, 'the best figure looks like the key\'s "Green"')
        .toEqual({ colour: look.key.colour, pill: look.key.pill });
    expect(look.best.colour, 'and unlike a figure that is not the best').not.toBe(look.plain.colour);
});

// ── THE PAGE'S NAME IS ON THE SHEET (whole-app review, 10 Nov 2026) ─────────────────────────────
// The header's title and the page badge's words are white, for the navy canvas, and print gives the
// page a white body: on Trains and New link both printed white on white, so the sheet was headed by a
// lone logo. Found while proving css-calendar-10. The Pay Calculator prints its own header and is not
// one of these.
// New CEA Link left at its move to Satin only (SATIN_ONLY_PLAN.md 2.3): Satin's paper heads its sheet instead, below.
for (const pg of ['trains']) {
    test(`${pg}: the printed header names the page, not white on white @print`, async ({ page }) => {
        await seedSession(page, 'G. Miller');
        await page.goto(`/${pg}.html`);
        await expect(page.locator('.app-header h1')).toBeVisible();
        const look = await inPrint(page, () => {
            const h1 = getComputedStyle(/** @type {Element} */ (document.querySelector('.app-header h1')));
            const badge = getComputedStyle(/** @type {Element} */ (document.querySelector('.app-header .badge-page')));
            const probe = document.body.appendChild(document.createElement('div'));
            probe.style.color = 'var(--primary-blue)';
            const navy = getComputedStyle(probe).color;
            probe.remove();
            return { title: h1.color, navy, paper: getComputedStyle(document.body).backgroundColor,
                     badgeKept: badge.printColorAdjust || badge.webkitPrintColorAdjust };
        });
        expect(look.paper, 'premise: the sheet is white').toBe('rgb(255, 255, 255)');
        expect(look.title, 'the title prints navy').toBe(look.navy);
        expect(look.badgeKept, 'the badge keeps the fill its white words need').toBe('exact');
    });
}
// New CEA Link's sheet, Satin only since 2.3: the header does not print, and Satin's paper masthead names the page in navy
// on white instead (satin-common.js → startPrintMast; SATIN_DESIGN_LANGUAGE.md §6.12).
test('newlink: Satin\'s paper masthead names the page, not white on white @print', async ({ page }) => {
    await seedSession(page, 'G. Miller');
    await page.goto('/newlink.html');
    await expect(page.locator('.nl-name-title').first()).toBeVisible();
    const look = await inPrint(page, () => {
        const vis = (/** @type {string} */ s) => { const e = document.querySelector(s); return !!e && e.checkVisibility(); };
        const title = document.querySelector('.pr-mast .pr-title');
        const probe = document.body.appendChild(document.createElement('div'));
        probe.style.color = 'var(--pr-navy)';
        const navy = getComputedStyle(probe).color;
        probe.remove();
        return { header: vis('.app-header'), mast: vis('.pr-mast'), words: title?.textContent?.trim() ?? '',
                 colour: title ? getComputedStyle(title).color : '', navy, paper: getComputedStyle(document.body).backgroundColor };
    });
    expect(look.paper, 'premise: the sheet is white').toBe('rgb(255, 255, 255)');
    expect(look.header, 'the screen\'s header does not print').toBe(false);
    expect(look.mast, 'Satin\'s masthead heads the sheet').toBe(true);
    expect(look.words, 'and names the page').toContain('New CEA Link');
    expect(look.colour, 'in the paper\'s navy').toBe(look.navy);
});

// ── PRINT THIS COUNTRY (v24.06) ─────────────────────────────────────────────────────────────────
// The print review of 7 Sep 2026, item 1: "Most readers want France, not the book." The guide is 25 sheets and a
// traveller checking one coupon before a trip needs one card.
//
// These assert the OUTCOME — how many sheets, carrying which country — by counting pages in the
// real PDF, not by checking which classes are on which element. The first cut of the CSS was a
// list of the block types to suppress and it passed every structural check while printing SIX
// sheets, because `.content` is a flat run of ~90 mixed children and the list was four of them.
// Only the page count could see that.
test('printing one country prints one country @print', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'page.pdf() is Chromium-only');
    await page.goto('/fip-guide.html');

    const sheets = async () => {
        const buf = await page.pdf({ preferCSSPageSize: true, printBackground: true });
        return (buf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) || []).length;
    };
    const whole = await sheets();
    expect(whole, 'the full guide has to be long for this feature to mean anything').toBeGreaterThan(15);

    await page.evaluate(() => { window.print = () => {}; });
    // The control lives INSIDE the card, so the card has to be open — which is the real flow: you
    // open a country to read it, and the print offer is at the bottom of what you just read. That
    // is also why there is no header control: a header button would have to guess which country.
    await page.locator('#country-fr > summary').click();
    await page.locator('#country-fr .btn-print-country').click();

    // These come BEFORE the page count, and the ordering is load-bearing: `page.pdf()` fires a real
    // `afterprint`, which is the app doing the right thing — the print is over, so the guide comes
    // back — but it means one render is all the state gets.
    await page.emulateMedia({ media: 'print' });
    // The sheet has to SAY which country: without its summary a France sheet and a Serbia sheet
    // differ only by the operator name buried in the body. (The full print names every card too —
    // "the full FIP print names every card it prints", below.)
    expect(await page.locator('#country-fr > summary').isVisible()).toBe(true);
    expect(await page.locator('#country-be').isVisible(), 'the other 31 stay off the sheet').toBe(false);
    expect(await page.locator('.page-header').isVisible(), 'the banner says which guide it came from').toBe(true);
    expect(await page.locator('#country-fr .btn-print-country').isVisible(),
        'the button must not print on the sheet it produced').toBe(false);
    await page.emulateMedia({ media: null });

    expect(await sheets(), 'one country should be one sheet, not the book').toBeLessThan(3);

    // AND IT MUST COME BACK. The state is a class plus a body attribute, so a print that is
    // cancelled — or an engine that never fires `afterprint`, which is the one most of this station
    // reads on — would otherwise leave the guide showing one country for good. The dispatch below
    // is the belt-and-braces path (visibilitychange covers the engine that sends nothing); by this
    // line the real `afterprint` from the render above has usually already done it, so this asserts
    // the restore is IDEMPOTENT as well as that it happened.
    await page.evaluate(() => { window.dispatchEvent(new Event('afterprint')); });
    expect(await sheets(), 'the whole guide is back after the print').toBe(whole);
});

// THE SOURCE BANNER GOES WITH ITS CARDS (whole-app check, Nov 2026). The page-wide banner about the
// Vilnius–Riga conflict printed on every one-country sheet, so France's sheet said one claim "on this
// page" was disputed over a page with none. A Lithuania sheet, whose card holds the claim, keeps it.
test('a one-country sheet carries the source banner only when its card is the one in dispute @print', async ({ page }) => {
    await page.goto('/fip-guide.html');
    await page.evaluate(() => { window.print = () => {}; });
    const bannerOnPaper = () => inPrint(page, () => (document.querySelector('.source-banner')?.getClientRects().length ?? 0) > 0);
    expect(await bannerOnPaper(), 'the whole guide prints its banner').toBe(true);
    for (const [id, banner] of /** @type {const} */ ([['country-fr', false], ['country-lt', true]])) {
        await page.locator(`#${id} > summary`).click();
        await page.locator(`#${id} .btn-print-country`).click();
        expect(await bannerOnPaper(), `${id}: the banner ${banner ? 'prints with the card it is about' : 'stays off a sheet it says nothing about'}`).toBe(banner);
        await page.evaluate(() => { window.dispatchEvent(new Event('afterprint')); });
    }
    expect(await bannerOnPaper(), 'and the whole guide prints it again').toBe(true);
});

// The engine that fires no `afterprint` (AirPrint) also need not fire `visibilitychange` — the print
// sheet is a sheet, not a tab switch. Then "Print France" left its state in place, and the header's
// ⤓ PDF printed France alone, with the prepare a no-op because the page was "already prepared".
// Each print control must start from the page the reader is looking at.
test('the header PDF after an un-restored country print prints the whole guide @print', async ({ page }) => {
    await page.goto('/fip-guide.html');
    await page.evaluate(() => { window.print = () => {}; });
    await page.locator('#country-fr > summary').click();
    const closedBefore = await page.evaluate(() => document.querySelectorAll('details:not([open])').length);
    await page.locator('#country-fr .btn-print-country').click();
    // No afterprint, no visibilitychange: the print sheet came and went without a word. Every card
    // is still expanded, and the reader tidies one away — the stale prepare must not treat that
    // collapsed card as already opened for the next print.
    await page.evaluate(() => { /** @type {HTMLDetailsElement} */ (document.getElementById('country-be')).open = false; });
    await page.locator('.btn-print').click();
    expect(await page.evaluate(() => document.body.hasAttribute('data-print-country')),
        'the header prints the whole guide, not the last country printed').toBe(false);
    expect(await page.evaluate(() => document.querySelectorAll('.is-print-country').length)).toBe(0);
    expect(await page.evaluate(() => document.querySelectorAll('details:not([open])').length)).toBe(0);
    // And the restore still lands on the page as the reader left it, not on the expanded snapshot.
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    expect(await page.evaluate(() => document.querySelectorAll('details:not([open])').length)).toBe(closedBefore);
});

// …and with neither event, the reader coming back ends the print (Nov 2026). The print sheet is modal, so a
// touch, a key or a scroll the page receives after a prepare means the sheet has gone. Each of the three ends
// a "Print <country>" and a search's PDF alike; the prepare's own effects — the cards opening, the frames
// after it — must not.
test('a FIP print with no afterprint ends at the reader\'s next touch, key or scroll @print', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 800 });
    await page.goto('/fip-guide.html');
    await page.evaluate(() => { window.print = () => {}; });
    const state = () => page.evaluate(() => ({
        country: document.body.hasAttribute('data-print-country'),
        filtered: document.body.hasAttribute('data-print-filtered'),
        marked: document.querySelectorAll('.is-print-country').length,
        open: document.querySelectorAll('main details[open]').length,
    }));
    const settled = await state();
    /** @type {Array<[string, () => Promise<unknown>]>} */
    const endings = [
        ['a touch', () => page.locator('.page-header h1').dispatchEvent('pointerdown')],
        ['a key', () => page.keyboard.press('Shift')],
        ['a scroll', () => page.evaluate(() => window.scrollBy(0, 200))],
    ];
    for (const [how, end] of endings) {
        // A country's print. Its button is in a closed card, so the card is opened first — by script, so
        // the test's own pointer is not what ends the print.
        await page.evaluate(() => { /** @type {HTMLDetailsElement} */ (document.getElementById('country-fr')).open = true; });
        const before = await state();
        await page.locator('#country-fr .btn-print-country').evaluate(b => /** @type {HTMLElement} */ (b).click());
        await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(r)))));
        const printing = await state();
        expect({ country: printing.country, marked: printing.marked }, `${how}: premise — the country print is in force, its own frames past`)
            .toEqual({ country: true, marked: 1 });
        expect(printing.open, `${how}: premise — every card was opened for the print`).toBeGreaterThan(before.open);
        await end();
        await expect.poll(state, { message: `${how} ends the country print` }).toEqual(before);
        await page.evaluate(() => { /** @type {HTMLDetailsElement} */ (document.getElementById('country-fr')).open = false; });
        await page.evaluate(() => window.scrollTo(0, 0));
    }
    // Printed from far down the page, opening every card above the reader moves the page (scroll anchoring),
    // and that scroll is the prepare's own: it must not end the print it belongs to.
    await page.evaluate(() => {
        const card = /** @type {HTMLDetailsElement} */ (document.getElementById('country-ba'));
        card.open = true;
        card.scrollIntoView({ block: 'start' });
    });
    await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
    const y = await page.evaluate(() => scrollY);
    await page.locator('#country-ba .btn-print-country').evaluate(b => /** @type {HTMLElement} */ (b).click());
    await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(r)))));
    expect((await state()).country, 'the prepare\'s own scroll leaves the print in force').toBe(true);
    expect(await page.evaluate(() => scrollY), 'premise: opening the cards above moved the page').not.toBe(y);
    await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
    await page.evaluate(() => {
        /** @type {HTMLDetailsElement} */ (document.getElementById('country-ba')).open = false;
        window.scrollTo(0, 0);
    });
    // A search's PDF, ended by a scroll.
    await page.locator('#countrySearch').fill('Belgium');
    await page.locator('.btn-print').evaluate(b => /** @type {HTMLElement} */ (b).click());
    await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(r)))));
    expect((await state()).filtered, 'premise: the search prints its cards').toBe(true);
    await page.evaluate(() => window.scrollBy(0, 200));
    await expect.poll(async () => (await state()).filtered, { message: 'a scroll ends the search\'s print' }).toBe(false);
    await page.locator('#countryClear').click();
    expect(await state(), 'and the page is as it was').toEqual(settled);
});

// The summary is the only place a card says which country it is, and the full print hid every one:
// thirty country cards share one section label, so France's card began at its tag row and Belgium's
// read "Operator: SNCB/NMBS". Decided 10 Nov 2026: every card keeps its name on paper.
test('the full FIP print names every card it prints @print', async ({ page }) => {
    await page.goto('/fip-guide.html');
    await page.evaluate(() => { window.print = () => {}; });
    await page.locator('.btn-print').click();          // the guide's own prepare opens every card
    await page.emulateMedia({ media: 'print' });
    const cards = await page.locator('main details').evaluateAll(ds => ds.map(d => {
        const s = /** @type {HTMLElement} */ (d.querySelector('summary')), c = s.querySelector('.chevron');
        return { id: d.id || (s.textContent || '').trim().slice(0, 24),
            named: s.getClientRects().length > 0 && (s.innerText || '').trim().length > 2,
            arrow: !!c && c.getClientRects().length > 0 };
    }));
    expect(cards.length, 'the country, ferry and general cards').toBeGreaterThan(30);
    expect(cards.filter(c => !c.named).map(c => c.id), 'cards printed with no name').toEqual([]);
    expect(cards.filter(c => c.arrow).map(c => c.id), 'a disclosure arrow on paper').toEqual([]);
    expect(await page.locator('#country-fr > summary').innerText()).toContain('France');
});

test('every country card offers its own print, named @print', async ({ page }) => {
    await page.goto('/fip-guide.html');
    const labels = await page.locator('.btn-print-country').evaluateAll(
        els => els.map(e => (e.textContent || '').trim()));   // present in the DOM even while collapsed
    expect(labels.length, 'every FIP country card carries one').toBeGreaterThan(25);
    // NAMED, not 30 copies of "Print this country" — which reads fine in place and badly in a
    // screen reader's element list, where the label is all there is to tell them apart.
    expect(new Set(labels).size, 'the labels name their country').toBe(labels.length);
    expect(labels).toContain('⤓ Print France');
});

// ── THE PRINT AUDIT OF 18 NOV 2026 ───────────────────────────────────────────────────────────────
// Five sheets the audit printed and read, each pinned here by the measurement that found it.

// A Team View one row longer than its sheet printed page 2 as a solid navy block — with Chrome's
// "Background graphics" unticked too, because the Calendar's print block makes every element
// `print-color-adjust: exact`, the navy `html` canvas included. Two halves: the canvas is white on
// paper on every app page (shared.css), and the CEA week — the grade with the most rows — fits one
// landscape sheet (index.css, the Team View print rows).
test('a printed Team View is one landscape sheet, on white paper @print', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'page.pdf() is Chromium-only');
    await seedSession(page, 'G. Miller');
    await page.addInitScript(() => {
        const w = /** @type {any} */ (window);
        w.__E2E = Object.assign(w.__E2E || {}, { authUser: true });
    });
    await page.goto('/index.html');
    await expect(page.locator('.calendar-day').first()).toBeVisible();
    await page.locator('#teamViewBtn').click();
    await expect(page.locator('.team-week-text').first()).toBeVisible();
    const rows = await page.locator('.team-table tbody tr').count();
    expect(rows, 'premise: the CEA week is the 24 rows that spilt onto a second sheet').toBeGreaterThanOrEqual(24);
    expect(await inPrint(page, () => getComputedStyle(document.documentElement).backgroundColor),
        'the page canvas is white on paper, not the screen\'s navy').toBe('rgb(255, 255, 255)');
    await page.evaluate(() => document.fonts.ready);
    await page.evaluate(() => window.dispatchEvent(new Event('beforeprint')));
    const pdf = await page.pdf({ preferCSSPageSize: true, printBackground: false });
    expect(sheetCount(pdf), 'the whole grade on one sheet').toBe(1);
});

// The Pay Calculator printed three sheets, the third a quarter full: result, hours, settings. Settings
// now prints straight after the result, as the assumptions it was worked out on, compact enough to
// share its sheet — and the boxes and pickers print as values, with no chevron, padlock or box.
test('a filled pay estimate prints on two sheets, settings beside the result @print', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'page.pdf() is Chromium-only');
    await page.clock.setFixedTime(new Date('2026-07-15T09:00:00Z'));
    await page.setViewportSize({ width: 1366, height: 900 });
    await seedSession(page, 'G. Miller');
    await page.addInitScript(() => {
        for (const k of ['myb_pc_ytd_notice_2_shown', 'myb_pc_hpp_notice_2526_shown', 'myb_pc_ns_migrated', 'myb_pc_gmiller_setup'])
            localStorage.setItem(k, '1');
    });
    await page.goto('/paycalc.html');
    await expect(page.locator('#netDisplay')).toHaveText(/£\d/);
    for (const [id, v] of [['satH', '16'], ['otH', '2']]) await page.locator('#' + id).fill(v);
    await page.locator('#otH').blur();
    const order = await inPrint(page, () => {
        const top = (/** @type {string} */ id) => /** @type {HTMLElement} */ (document.getElementById(id)).getBoundingClientRect().top;
        const face = document.getElementById('gradeSelectTrigger');
        return { settingsFirst: top('settingsCard') < top('hoursCard'),
                 chevron: face ? getComputedStyle(face).backgroundImage : 'none' };
    });
    expect(order.settingsFirst, 'the settings print before the hours').toBe(true);
    expect(order.chevron, 'a picker prints as its value, with no chevron').toBe('none');
    await page.evaluate(() => document.fonts.ready);
    expect(sheetCount(await page.pdf({ preferCSSPageSize: true, printBackground: true })), 'two sheets').toBe(2);
});

// New link printed "The 26 weeks" and its colour key alone at the foot of a sheet, every grid after it
// on the next: three whole grids cannot share a sheet, so the card must break between them, and its
// heading and key must go with the first. Asserted through the cascade under print media, as the
// Link Designer card-break test is: a sheet count would move with every edit to the page above.
test('New link: the 26 weeks heading and key print with the first grid @print', async ({ page }) => {
    await seedSession(page, 'G. Miller');
    await page.goto('/newlink.html');
    await page.locator('main h2').first().waitFor();
    const breaks = await inPrint(page, () => {
        const cs = (/** @type {string} */ sel) => getComputedStyle(/** @type {Element} */ (document.querySelector(sel)));
        return { card: cs('#nlWeeksCard').breakInside, header: cs('#nlWeeksCard .card-header').breakAfter,
                 key: cs('#nlWeeksKey').breakAfter, keyWhole: cs('#nlWeeksKey').breakInside };
    });
    expect(breaks).toEqual({ card: 'auto', header: 'avoid', key: 'avoid', keyWhole: 'avoid' });
});

// A Design checks family heading ("Intervals between duties") printed alone at a sheet's foot, its
// factor on the next.
test('Link Designer: a design checks heading prints with its first row @print', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await seedSession(page, 'G. Miller');
    await page.addInitScript(() => {
        localStorage.setItem('myb_links_welcome_seen', '1');
        const patterns = /** @type {any} */ ({});
        for (let i = 1; i <= 40; i++) patterns[String(i)] = { sun: 'RD', mon: '06:20-14:20', tue: '06:20-14:20',
            wed: '06:20-14:20', thu: '14:00-22:00', fri: 'RD', sat: 'RD' };
        const w = /** @type {any} */ (window);
        w.__E2E = w.__E2E || {};
        w.__E2E.docs = [{ id: 'd1', name: 'Design A', patterns, updatedAt: 1_750_000_000_000, updatedBy: 'S. Silva' }];
    });
    await page.goto('/link-designer.html');
    await expect(page.locator('.check-family').first()).toBeAttached();
    const after = await inPrint(page, () => [...new Set([...document.querySelectorAll('.check-family, .check-section-head')]
        .map(e => getComputedStyle(e).breakAfter))]);
    expect(after, 'every family and section heading keeps to its first row').toEqual(['avoid']);
});

// A search printed its cards inside the whole guide: twelve sheets for "Belgium". The owner chose the
// cards and the two short lists a traveller carries away (18 Nov 2026), and nothing else.
test('a FIP search prints its cards and the key rules, not the book @print', async ({ page }) => {
    await page.goto('/fip-guide.html');
    await page.locator('#countrySearch').fill('Belgium');
    await page.evaluate(() => { window.print = () => {}; });
    await page.locator('.btn-print').click();
    const paper = await inPrint(page, () => {
        const h = (/** @type {string} */ id) => Math.round(/** @type {HTMLElement} */ (document.getElementById(id)).getBoundingClientRect().height);
        // The LIST under each heading, not only the heading: a heading printed over nothing passed.
        const list = (/** @type {string} */ id) => Math.round(/** @type {HTMLElement} */ (
            /** @type {HTMLElement} */ (document.getElementById(id)).nextElementSibling).getBoundingClientRect().height);
        return { belgium: h('country-be'), carry: Math.min(h('sec-what-to-carry'), list('sec-what-to-carry')),
                 rules: Math.min(h('sec-important-to-know'), list('sec-important-to-know')),
                 how: h('sec-how'), eurostar: h('sec-eurostar'), ferries: h('sec-ferries'), mistakes: h('sec-mistakes') };
    });
    expect({ belgium: paper.belgium > 0, carry: paper.carry > 0, rules: paper.rules > 0 },
        'the card and the two key lists print').toEqual({ belgium: true, carry: true, rules: true });
    expect({ how: paper.how, eurostar: paper.eurostar, ferries: paper.ferries, mistakes: paper.mistakes },
        'the general chapters stay off the paper').toEqual({ how: 0, eurostar: 0, ferries: 0, mistakes: 0 });
    // …and the page is put back: printing must never be a way to change it.
    await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
    expect(await page.evaluate(() => document.body.hasAttribute('data-print-filtered')),
        'the print state is taken off afterwards').toBe(false);
    // Unfiltered, the PDF button prints the whole guide again.
    await page.locator('#countryClear').click();
    await page.locator('.btn-print').click();
    expect(await inPrint(page, () => Math.round(/** @type {HTMLElement} */ (document.getElementById('sec-eurostar')).getBoundingClientRect().height)),
        'with no search the general chapters print').toBeGreaterThan(0);
});

// ── TRAINS: AN IN-CARD CHOICE PRINTS AS THE ONE CHOSEN (Trains review, 22 Nov 2026) ─────────────────
// "Now / From 13 Dec" over the grid, "Going there / Coming back" on a station: the chosen tab's words are white
// for a raspberry fill that paper drops, so the sheet showed the CHOSEN one faint and the other in full navy —
// read the wrong way round. Printed, only the chosen one is drawn, in the body's dark ink.
test('trains: an in-card choice prints as the one chosen, in dark ink @print', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-10-21T09:00:00Z'));
    await seedSession(page, 'A. Person');
    await page.goto('/trains.html');
    await page.locator('[data-view="grid"]').click();
    await page.locator('[data-grid="dec"]').click();
    const read = () => inPrint(page, () => {
        const shown = [...document.querySelectorAll('#trGridMode .tr-tab')].filter(t => t.getBoundingClientRect().height > 0);
        const probe = document.body.appendChild(document.createElement('div'));
        probe.style.color = 'var(--text-dark)';
        const ink = getComputedStyle(probe).color;
        probe.remove();
        return { shown: shown.map(t => /** @type {HTMLElement} */ (t).dataset.grid), ink,
                 colour: shown[0] && getComputedStyle(shown[0]).color, fill: shown[0] && getComputedStyle(shown[0]).backgroundColor };
    });
    const dec = await read();
    expect(dec.shown, 'only the chosen timetable prints').toEqual(['dec']);
    expect(dec.colour, 'its words print in the body\'s ink, not white for a fill paper drops').toBe(dec.ink);
    expect(dec.fill, 'and it carries no fill of its own').toBe('rgba(0, 0, 0, 0)');
    await page.locator('[data-grid="now"]').click();
    expect((await read()).shown, 'the other choice prints in its place').toEqual(['now']);
});

// ══ SATIN ON PAPER (owner, 11 Dec 2026: the print prototype approved — SATIN_DESIGN_LANGUAGE.md §6.12) ════════════════
// The suite's device wears today's design (fixtures.js), so these switch Satin ON. What is held: every Satin printout opens
// with the ONE masthead and its page's own printed header steps aside for it; the sheets still fit the paper they were
// measured on (a month one A4 sheet, Team week one landscape sheet, the fullest pay estimate two sheets where it printed
// four); the pay ledger keeps each total with what it sums; a control paper cannot press does not print; and a device on
// today's design never sees the masthead. experiments/print/capture.spec.mjs draws every sheet as a PDF for review.
const SATIN_ON = (/** @type {import('@playwright/test').Page} */ page) =>
    page.addInitScript(() => { try { localStorage.setItem('myb_satin_calendar', '1'); } catch { /* none */ } });
/** The masthead as printed: shown, and its four parts' words. @param {import('@playwright/test').Page} page */
const readMast = (page) => inPrint(page, () => {
    const m = document.querySelector('.pr-mast');
    const t = (/** @type {string} */ c) => (m?.querySelector('.' + c)?.textContent ?? '').trim();
    return { shown: !!m && getComputedStyle(m).display !== 'none', tool: t('pr-tool'), title: t('pr-title'), sub: t('pr-sub'),
             printed: /^Printed \w{3} \d{1,2} \w+ \d{4} · \d\d:\d\d$/.test(t('pr-printed')) };
});

test('satin paper: a month opens with the masthead — the member, the roster weeks — and fits one A4 sheet @print', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'page.pdf() is Chromium-only');
    await page.clock.setFixedTime(new Date('2026-08-15T09:00:00Z'));   // six weeks: the tallest month
    await page.setViewportSize({ width: 1280, height: 900 });
    await seedSession(page, 'G. Miller');
    await seedMember(page, 'G. Miller');
    await page.addInitScript(() => { window.__E2E = Object.assign(window.__E2E || {}, { authUser: true }); });
    await SATIN_ON(page);
    await page.goto('/index.html');
    await expect(page.locator('body')).toHaveClass(/satinpage/);
    await expect(page.locator('.calendar-day:not(.other-month)').first()).toBeVisible();
    await expect(page.locator('.pr-mast')).toBeAttached();
    await expect(page.locator('.pr-mast'), 'never on screen').toBeHidden();
    const mast = await readMast(page);
    expect(mast).toEqual({ shown: true, tool: 'Roster', title: 'G. Miller', sub: expect.stringMatching(/Weeks? \d/), printed: true });
    expect(await inPrint(page, () => getComputedStyle(/** @type {Element} */ (document.querySelector('.container > .header'))).display),
        'the old printed header steps aside, so nothing is said twice').toBe('none');
    await page.evaluate(() => document.fonts.ready);
    expect(sheetCount(await page.pdf({ preferCSSPageSize: true, printBackground: false })), 'six weeks and the key on one sheet').toBe(1);
});

test('satin paper: Team week is one landscape sheet headed by its week and grade @print', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'page.pdf() is Chromium-only');
    await page.clock.setFixedTime(new Date('2026-07-15T09:00:00Z'));
    await page.setViewportSize({ width: 1280, height: 900 });
    await seedSession(page, 'G. Miller');
    await page.addInitScript(() => { window.__E2E = Object.assign(window.__E2E || {}, { authUser: true }); });
    await SATIN_ON(page);
    await page.goto('/index.html');
    await expect(page.locator('body')).toHaveClass(/satinpage/);
    await page.locator('#teamViewBtn').click();
    await expect(page.locator('.team-week-text').first()).toBeVisible();
    await expect.poll(async () => (await readMast(page)).tool).toBe('Team week');
    const mast = await readMast(page);
    expect({ title: mast.title, sub: mast.sub }, 'the week and the grade, never one member').toEqual({ title: expect.stringMatching(/\d+–\d+ \w+ \d{4}/), sub: 'CEA' });
    await page.evaluate(() => document.fonts.ready);
    const pdf = await page.pdf({ preferCSSPageSize: true, printBackground: false });
    expect(sheetCount(pdf), 'the whole grade on one sheet').toBe(1);
    expect(await pageBox(page), 'landscape').toEqual({ w: A4_H, h: A4_W });
    // The screen's "more names below" fade stays on the screen: the class is set there, and on paper it would
    // fade the sheet's last rows (index-print.css).
    await expect(page.locator('.team-table-wrap'), 'premise: on screen the grade runs on below its box').toHaveClass(/\bhas-more\b/);
    // A real print lays the page out with no frame for the watcher to run in, so the class is held on here:
    // the stylesheet alone must keep it off the paper (emulated, the watcher would take it off by itself).
    await page.emulateMedia({ media: 'print' });
    expect(await page.locator('.team-table-wrap').evaluate(w => { w.classList.add('has-more'); return getComputedStyle(w).maskImage; }),
        'no fade on paper').toBe('none');
    await page.emulateMedia({ media: null });
});

test('satin paper: the fullest pay estimate is a ledger on two sheets — earnings, then Total pay, then the take-home @print', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'page.pdf() is Chromium-only');
    await page.clock.setFixedTime(new Date('2026-07-15T09:00:00Z'));
    await page.setViewportSize({ width: 1366, height: 900 });
    await seedSession(page, 'G. Miller');
    await page.addInitScript(() => {
        for (const k of ['myb_pc_ytd_notice_2_shown', 'myb_pc_hpp_notice_2526_shown', 'myb_pc_ns_migrated', 'myb_pc_gmiller_setup'])
            localStorage.setItem(k, '1');
    });
    await SATIN_ON(page);
    await page.goto('/paycalc.html');
    await expect(page.locator('body')).toHaveClass(/satinpay/);
    await expect(page.locator('#netDisplay')).toHaveText(/£\d/);
    // Paid 15 January 2027: Christmas, Boxing Day and the New Year bank holiday — every pay line there is.
    await page.evaluate(() => { const s = /** @type {HTMLSelectElement} */ (document.getElementById('periodSelect'));
        s.value = [...s.options].find(o => /15 January 2027/.test(o.textContent ?? ''))?.value ?? s.value; s.dispatchEvent(new Event('change', { bubbles: true })); });
    if ((await page.locator('#hoursShowMore').getAttribute('aria-expanded')) !== 'true') await page.locator('#hoursShowMore').click();
    await page.locator('#adjSignBtn').click();
    for (const [id, v] of [['satH', '16'], ['sunH', '8'], ['bhH', '8'], ['bhOtH', '4'], ['boxH', '8'], ['otH', '6'], ['rdwH', '8'], ['otherAdj', '25.50']]) {
        const box = page.locator('#' + id);
        if (await box.isVisible()) { await box.fill(v); await box.blur(); }
    }
    await expect(page.locator('#bdRows')).toContainText('Boxing Day Working');
    const mast = await readMast(page);
    expect({ shown: mast.shown, title: mast.title, sub: mast.sub }).toEqual({ shown: true, title: 'Pay estimate', sub: expect.stringContaining('Paid 15 January 2027') });
    const order = await inPrint(page, () => {
        const top = (/** @type {string} */ s) => /** @type {HTMLElement} */ (document.querySelector(s)).getBoundingClientRect().top;
        const net = /** @type {HTMLElement} */ (document.querySelector('.summary .sum-net'));
        return { takeHomeFirst: top('.result-net') < top('#bdRows'), earningsBeforeTotal: top('#bdRows .bd-row:last-child') < top('.summary .sum-row:first-child'),
                 takeHomeLast: top('.summary .sum-row:last-child') === net.getBoundingClientRect().top,
                 minusKept: /−£/.test(document.querySelector('#bdRows')?.textContent ?? '') };
    });
    expect(order, 'the take-home leads the sheet; every earnings line sits above the Total pay that sums it; the take-home closes the sum; minus signs stay')
        .toEqual({ takeHomeFirst: true, earningsBeforeTotal: true, takeHomeLast: true, minusKept: true });
    await page.evaluate(() => document.fonts.ready);
    expect(sheetCount(await page.pdf({ preferCSSPageSize: true, printBackground: true })), 'two sheets (today\'s printed four)').toBe(2);
});

test('satin paper: Trains prints no "Show more" and no empty Find box, under the masthead @print', async ({ page }) => {
    // A WEEKDAY, PINNED (12 Dec 2026): on a Saturday the day's changes all fit, so there is no "Show N more" to
    // print — and `.tr-more` first then found the hidden "Change station", which failed on every Saturday.
    await page.clock.setFixedTime(new Date('2026-10-07T09:00:00Z'));   // a Wednesday, as trains.spec.js uses
    await seedSession(page, 'G. Miller');
    await SATIN_ON(page);
    await page.goto('/trains.html');
    await expect(page.locator('body')).toHaveClass(/satintrains/);
    await expect(page.locator('#trHeadsMore')).toBeVisible();
    const mast = await readMast(page);
    expect({ shown: mast.shown, tool: mast.tool, title: mast.title, printed: mast.printed }).toEqual({ shown: true, tool: 'Trains', title: 'Trains', printed: true });
    const paper = await inPrint(page, () => ({
        more: getComputedStyle(/** @type {Element} */ (document.getElementById('trHeadsMore'))).display,
        find: getComputedStyle(/** @type {Element} */ (document.getElementById('trLookupCard'))).display,
        stations: getComputedStyle(/** @type {Element} */ (document.getElementById('trStationsCard'))).display,
    }));
    expect(paper.more, '"Show 4 more" is a press').toBe('none');
    expect(paper.find, 'an unasked Find box is a blank form field on paper').toBe('none');
    expect(paper.stations, 'the Stations card prints whatever its search box holds').not.toBe('none');
});

test('satin paper: the Staff & Admin Guide still prints on two sheets, its banner navy on white @print', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'page.pdf() is Chromium-only');
    await SATIN_ON(page);
    await page.goto('/staff-guide.html');
    await expect(page.locator('body')).toHaveClass(/satinguide/);
    const banner = await inPrint(page, () => getComputedStyle(/** @type {Element} */ (document.querySelector('.guide-header'))).backgroundColor);
    expect(banner, 'white paper, not a navy block').toBe('rgb(255, 255, 255)');
    await page.evaluate(() => document.fonts.ready);
    expect(sheetCount(await page.pdf({ preferCSSPageSize: true, printBackground: true })), 'one sheet for the Staff Guide, one for the Admin Guide').toBe(2);
});

test('satin paper: a device on today\'s design prints no masthead @print', async ({ page }) => {
    await seedSession(page, 'G. Miller');
    await page.addInitScript(() => { window.__E2E = Object.assign(window.__E2E || {}, { authUser: true }); });
    await page.goto('/index.html');   // the suite's device: Satin switched off
    await expect(page.locator('.calendar-day').first()).toBeVisible();
    expect(await page.locator('.pr-mast').count(), 'no Satin module, so no masthead to print').toBe(0);
    expect(await inPrint(page, () => getComputedStyle(/** @type {Element} */ (document.querySelector('.container > .header'))).display),
        'today\'s printed header stays').not.toBe('none');
});

// ══ THE REST OF THE PAPER (owner, 11 Dec 2026: "design the rest of the printouts … in Satin") ═══════════════════════════
// Admin, Settings and Operations print a NOTE, not themselves (v18.71), its words in the page's `.print-notice`. Held: in
// Satin the note prints under the masthead, as a card on one sheet with nothing of the page around it; today's design
// prints the same words, as it did; Ctrl+P / ⌘P opens them as a dialog instead of a preview (print-notice.js); and the Links
// Selector's masthead reads its line correctly.
for (const [file, name] of /** @type {const} */ ([['admin.html', 'Admin'], ['settings.html', 'Settings'], ['operations.html', 'Operations']])) {
    test(`satin paper: ${name} prints its note under the masthead — one sheet, none of the page @print`, async ({ page, browserName }) => {
        test.skip(browserName !== 'chromium', 'page.pdf() is Chromium-only');
        await seedSession(page, 'G. Miller');
        await SATIN_ON(page);
        await page.goto('/' + file);
        await expect(page.locator('body')).toHaveClass(/satinadmin/);
        await expect(page.locator('.print-notice'), 'never on screen').toBeHidden();
        expect(await readMast(page)).toEqual({ shown: true, tool: '', title: name, sub: '', printed: true });
        const paper = await inPrint(page, () => {
            const n = /** @type {Element} */ (document.querySelector('.print-notice'));
            return { display: getComputedStyle(n).display, mastInside: !!n.querySelector(':scope > .pr-mast'),
                     main: getComputedStyle(/** @type {Element} */ (document.querySelector('main'))).display,
                     card: getComputedStyle(n, '::before').borderTopStyle };
        });
        expect(paper, 'the note as a card under the masthead, and the page itself nowhere').toEqual({ display: 'grid', mastInside: true, main: 'none', card: 'solid' });
        await page.evaluate(() => document.fonts.ready);
        expect(sheetCount(await page.pdf({ preferCSSPageSize: true, printBackground: true })), 'one sheet').toBe(1);
    });
}

test('a device on today\'s design prints each note as it did — the same words, centred, no masthead @print', async ({ page }) => {
    await seedSession(page, 'G. Miller');
    // Settings is not here: it moved to Satin only (SATIN_ONLY_PLAN.md 2.1), and prints Satin's paper on every device.
    for (const file of ['admin.html', 'operations.html']) {
        await page.goto('/' + file);   // the suite's device: Satin switched off
        await expect(page.locator('main')).toBeAttached();
        const seen = await inPrint(page, () => {
            const n = /** @type {HTMLElement} */ (document.querySelector('.print-notice'));
            return { display: getComputedStyle(n).display, align: getComputedStyle(n).textAlign, text: n.innerText.replace(/\s+/g, ' ').trim(),
                     mast: document.querySelectorAll('.pr-mast').length };
        });
        expect(seen.display, file).toBe('block');
        expect(seen.align, file).toBe('center');
        expect(seen.text, `${file}: the note's words, the page's name first`).toMatch(/^\S+ (Admin|Settings|Operations) This is an interactive page\. [A-Z]/);
        expect(seen.mast, file).toBe(0);
    }
});

test('Ctrl+P on Admin says what the note says, and offers the Calendar, instead of a print preview', async ({ page }) => {
    await seedSession(page, 'G. Miller');
    await page.addInitScript(() => { window.__prints = 0; window.print = () => { window.__prints++; }; });
    await page.goto('/admin.html');
    await expect(page.locator('main')).toBeVisible();
    await page.keyboard.press('Control+p');
    const dialog = page.locator('.dialog-lb-content').filter({ hasText: 'Admin doesn’t print' });
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText('To print your shifts, open the Calendar and print from there.');
    await expect(dialog.getByRole('button', { name: 'Open the Calendar' })).toBeVisible();
    expect(await page.evaluate(() => window.__prints), 'nothing was printed').toBe(0);
});

test('satin paper: the Links Selector\'s masthead — the Year view\'s line has no stray comma, and Compare all its own title @print', async ({ page }) => {
    await seedSession(page, 'G. Miller');
    await SATIN_ON(page);
    await page.goto('/links-selector.html');
    await expect(page.locator('.calendar-day').first()).toBeVisible();
    await page.locator('#selectorViewYear').click();
    await expect.poll(async () => (await readMast(page)).sub).toMatch(/the year \d{4}/);
    expect((await readMast(page)).sub, 'no stray comma before the year').toMatch(/^[^,]+ · the year \d{4} · /);
    await page.locator('#selectorViewCompare').click();
    await expect.poll(async () => (await readMast(page)).title).toBe('Every proposal side by side');
    expect((await readMast(page)).sub).toMatch(/^starting in week \d/);
});

// ── THE LINKS SELECTOR'S COMPARISONS START ON THE FIRST SHEET (an outside review, 11 Dec 2026) ─────────────────────
// Compare all and With my roster printed a blank first sheet in Satin, and in today's design a first sheet holding only
// the heading: the Calendar's print rules keep its month whole on one sheet, and a comparison is taller than one, so the
// browser moved it whole to the second (links-selector.css → A COMPARISON FLOWS FROM SHEET TO SHEET). February 2027 is
// the month the review found printing the key alone on a third sheet. The sheets are READ, with the PDF.js the project
// already carries: the first holds the title and the first day, every date and the month's totals survive, every
// continuation sheet opens with the column heads, and no sheet holds the key alone.
/** Each sheet's words, in order. @param {Buffer} pdf @returns {Promise<string[]>} */
async function sheetWords(pdf) {
    const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
    const doc = await getDocument({ data: new Uint8Array(pdf), isEvalSupported: false }).promise;
    /** @type {string[]} */
    const sheets = [];
    for (let i = 1; i <= doc.numPages; i++) {
        const text = await (await doc.getPage(i)).getTextContent();
        sheets.push(text.items.map(t => ('str' in t ? t.str : '')).join(' ').replace(/\s+/g, ' ').trim());
    }
    return sheets;
}
for (const satin of [true, false]) for (const [view, title] of /** @type {const} */ ([['Compare', 'Every proposal side by side'], ['Mine', 'Your roster today beside']])) {
    test(`the Links Selector's ${view === 'Compare' ? 'Compare all' : 'With my roster'} prints from the first sheet, February 2027, ${satin ? 'Satin' : 'today\'s design'} @print`, async ({ page, browserName }) => {
        test.skip(browserName !== 'chromium', 'page.pdf() is Chromium-only');
        // A FIXED TODAY (an outside review, 12 Dec 2026): the page opens on the current month and the loop below only steps
        // FORWARD, so from March 2027 it could never reach February. December 2026 is when the review was made.
        await page.clock.setFixedTime(new Date('2026-12-12T09:00:00Z'));
        await page.setViewportSize({ width: 1280, height: 900 });
        await seedSession(page, 'G. Miller');
        await page.addInitScript(v => localStorage.setItem('myb_satin_calendar', v), satin ? '1' : '0');
        await page.goto('/links-selector.html');
        await expect(page.locator('.calendar-day').first()).toBeVisible();
        // The review's choice: Balanced V6, starting in week 5 — set as the page reads it, on its own selects.
        for (const [id, value] of [['selectorProposal', 'proposal:MB-26-V6'], ['selectorLine', '5']]) {
            await page.evaluate(([i, v]) => { const s = /** @type {HTMLSelectElement} */ (document.getElementById(i)); s.value = v; s.dispatchEvent(new Event('change', { bubbles: true })); }, [id, value]);
        }
        const head = page.locator('.month-year').first();
        for (let i = 0; i < 24 && !(await head.textContent() || '').includes('February 2027'); i++) await page.locator('#nextMonth').click();
        await expect(head).toContainText('February 2027');
        // The view MUST be offered: skipping when it was not would pass the day it went missing (the same review).
        const btn = page.locator(`#selectorView${view}`);
        await expect(btn, 'the admin is offered this view').toBeVisible();
        await btn.click();
        await expect(page.locator('.cmp-table')).toBeVisible();
        await page.evaluate(() => document.fonts.ready);
        const sheets = await sheetWords(await page.pdf({ preferCSSPageSize: true, printBackground: true }));
        expect(sheets[0], 'the first sheet holds the title').toContain(title);
        expect(sheets[0], 'and the first day').toMatch(/\bMon 1\b/);
        const all = sheets.join(' ');
        for (let d = 1; d <= 28; d++) expect(all, `1–28 February, each printed: ${d}`).toMatch(new RegExp(`\\b(Sun|Mon|Tue|Wed|Thu|Fri|Sat) ${d}\\b`));
        expect(all, 'the month\'s totals').toContain('February in total');
        // PDF.js gives a sheet's words in the order they were drawn, not read, so a sheet is asked to CARRY the heads.
        const heads = view === 'Compare' ? ['Day', 'Balanced V6', 'Level Crossing', 'Middle Ground'] : ['Day', 'Your roster today', 'Balanced V6'];
        sheets.slice(1).forEach((s, i) => { for (const h of heads) expect(s, `sheet ${i + 2} carries the column heads: ${h}`).toContain(h); });
        if (sheets.length > 1) expect(sheets[sheets.length - 1], 'the key never stands alone: the totals come with it').toContain('in total');
    });
}

// A4 everywhere a page prints (the same review): Trains and the three pages that print a note stated no paper size, so
// the browser chose — Letter, on the reviewer's. Every other printout already states A4.
for (const file of ['trains.html', 'admin.html', 'settings.html', 'operations.html']) {
    test(`${file} prints on A4 @print`, async ({ page, browserName }) => {
        test.skip(browserName !== 'chromium', 'page.pdf() is Chromium-only');
        await page.setViewportSize({ width: 1280, height: 900 });
        await seedSession(page, 'G. Miller');
        await page.goto('/' + file);
        await page.waitForLoadState('load');
        expect(await pageBox(page), 'A4 portrait').toEqual({ w: A4_W, h: A4_H });
    });
}

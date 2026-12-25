// Visual-regression baseline suite (Section B / F-VIS). Run OPT-IN via `npm run test:visual` (config:
// playwright.visual.mjs) — excluded from the smoke run because pixel diffs are environment-sensitive. Locks the
// composition of every key surface (including the accepted desktop "voids") so a CSS/layout change cannot silently
// restyle a page. After an intentional visual change, regenerate with `npm run test:visual -- --update-snapshots=all`
// and eyeball the new PNGs in review.
//
// TWO THINGS ABOUT REGENERATING, both learned the hard way:
//   · `=all` is LOAD-BEARING. A bare `--update-snapshots` only rewrites baselines whose comparison FAILED, so a
//     baseline that drifted INSIDE the tolerance can never be refreshed by it.
//   · `=all` rewrites every baseline, including the ones that PASSED. So afterwards run `git status
//     e2e/visual-baselines/` and REVERT anything you cannot explain — a v19.62 run meant to capture one change came
//     back with five modified, four of them sub-tolerance rendering noise. Reverting a file and re-running is the
//     check: still passes ⇒ it was noise and does not belong in the diff.
//
// A THIRD, ABOUT DIAGNOSING A DRIFT BEFORE YOU REGENERATE (v22.94). A shot that fails locally and passes on CI is not
// automatically an environment difference. `calendar-mobile-360` was diagnosed that way on 5 Sep 2026 — byte-identical
// across two runs AND two trees — and the real cause was a `<select>` whose height was 41px or 44px depending on the
// font the control was laid out with, carrying 3px into every row beneath it. A member saw it too. **Two samples
// cannot tell a stable difference from a split.** Bisect to the element before deciding the lane is at fault.
//
// Determinism: the clock is pinned so the calendar + pay period are fixed; Firebase is stubbed (fixtures.js) so reads
// are empty; a fixed member is seeded; every one-time overlay is pre-dismissed; fonts + layout are awaited before
// capture. See playwright.visual.mjs.
//
// CAPTURE STRATEGY — fixed tall viewport, NOT fullPage. A fullPage screenshot resizes the page to scrollHeight at
// capture time; when that height is sub-pixel-unstable it rounds differently between runs, shifting the WHOLE frame
// ~1px. Each test instead sizes its viewport tall enough to contain the page and captures the viewport. Content
// shorter than the viewport leaves deterministic navy below (which also locks the desktop "voids"). Bump a height
// here if a page grows past its frame.
//
// A FRAME ITS PAGE HAS OUTGROWN TESTS NOTHING BELOW IT, AND LOOKS THE SAME AS ONE THAT FITS (test audit, 22 Dec 2026).
// Admin (both widths), Operations and the Links Selector (both) ask it with `wholePageInFrame`, as Settings asks it
// of its last card.
// AND EIGHT HAVE OUTGROWN THEIRS, which no sentinel can be added for without a taller frame and a regenerated
// baseline (CI's render, so the owner's to regenerate): Pay at 1440 (3,579px of page in a 2,700px frame) and at 390
// (4,925 in 4,400); Admin's cards open (2,244 in 1,600 — the whole Absence card body is below it); and the five
// guides (Railcard 12,152, Rangers 9,874 and FIP 15,969 in 6,200; Staff 5,902 and Pay Calculator 7,003 in 3,600).
// Until then each of those baselines is its page's TOP, whatever its name says.
//
// EXCLUDED — the mobile calendar at 390px: its 7-column month grid has fractional column widths (390/7 = 55.71px),
// which Chromium rasterised with run-to-run sub-pixel variation (a ~1px whole-grid shift → ~12% diff) that no
// settle-wait or threshold could stabilise (25-run stress: ~60% flake). A flaky baseline is worse than none. The
// 360px and 412px-compact month shots below are kept: they have been stable. The rest of the mobile layout is held
// by the geometry-based responsive and calendar specs.

import { test, expect } from './fixtures.js';
import { seedSession, seedMember, openRosterReview, openReference, stubPerfReads, stubUsageReads, usageStats, waitForOverlayAtRest, waitForPageAtRest } from './helpers.js';
import { FIXED_TIME, dismissOneTimeOverlays, prep, settle } from './visual-harness.js';
import { alSheetFixture } from './al-sheet-fixture.js';
import { teamMembers } from '../roster-data.js';
import { SAVE_WORDS, questionWords, confirmWords, saveButtonWords, receiptWords, undoConfirmWords, undoneWords } from '../al-leave-words.js';

/** The sentinel: nothing the page DRAWS sits below the frame about to be captured, so the baseline holds all of it.
 *  The lowest edge of the page's own blocks, and not the document's height: that counts the empty margin under the last
 *  card (Operations is 866px of page in a 922px document), and reads 900 whenever an overlay has the scroll locked — so
 *  which one it measured was a matter of timing, and it failed one run in four on a page that fits (CI, 22 Dec 2026).
 *  @param {import('@playwright/test').Page} page */
async function wholePageInFrame(page) {
    const m = await page.evaluate(() => ({
        ends: Math.max(...[...document.body.children].filter(e => e.checkVisibility() && getComputedStyle(e).position !== 'fixed')
            .map(e => Math.round(e.getBoundingClientRect().bottom + scrollY))),
        frame: innerHeight,
    }));
    expect(m.ends, 'premise: the page has blocks to measure').toBeGreaterThan(0);
    expect(m.ends, `the page ends at ${m.ends}px, below its ${m.frame}px frame: what is below it is in no baseline`).toBeLessThanOrEqual(m.frame);
}

// The determinism levers (clock, session, overlays, settle) live in `visual-harness.js`, shared with
// print-visual.spec.js and visual-webkit.spec.js: three copies of a settle recipe is how a baseline turns flaky.

test('calendar — desktop 1280', async ({ page }) => {
    await prep(page, { width: 1280, height: 900 });
    await page.goto('/index.html');
    await settle(page, '.legend, .calendar-legend, footer');
    await expect(page).toHaveScreenshot('calendar-desktop-1280.png');
});

test('paycalc — desktop 1440 (signed in)', async ({ page }) => {
    await prep(page, { width: 1440, height: 2700 });
    await page.goto('/paycalc.html');
    await settle(page, '#settingsCard, #hoursCard');
    await expect(page).toHaveScreenshot('paycalc-desktop-1440.png');
});

// THE RESULT CARD IN ITS BACK-PAY STATE — the one the plain baselines cannot see (v20.53). The paycalc baselines above
// hold the result card only in its ordinary state: short labels, one line each. The row that broke on a real phone was
// the long one — "Estimated take-home pay (inc. back pay)" wrapping into its own £ figure — and `.sum-row` is
// `space-between`, so a missing gap is INVISIBLE until a label grows enough to touch the figure: every existing
// baseline passed unchanged through both the bug and its fix. So this captures Regular pay + the back-pay row + the
// qualifier sub-line under the take-home figure, element-scoped so it is about the card and not everything above it.
const BACK_PAY_PERIOD = '55';   // Paid 28 Aug 2026 · P24 — the payslip the 2026 award lands on

/**
 * Every FINITE animation inside `locator` has run to its end — the transitions a fixed sleep used to
 * guess the length of (test audit, 7 Nov 2026). The Web Animations API lists a running CSS
 * transition, and asking for the list applies any pending style change first, so a transition the
 * last click started is in it. Infinite ones (a pulse) are left out: they never finish.
 * @param {import('@playwright/test').Locator} locator
 */
async function transitionsDone(locator) {
    await locator.evaluate((el) => Promise.all(el.getAnimations({ subtree: true })
        .filter((a) => a.effect?.getTiming().iterations !== Infinity)
        .map((a) => a.finished.catch(() => null))));
}

test('paycalc result card — with back pay (mobile 390)', async ({ page }) => {
    await prep(page, { width: 390, height: 1600 });
    await page.goto('/paycalc.html');
    await settle(page, '#summary');

    // No sleeps between the steps (test audit, 7 Nov 2026 — there were 600, 600 and 800ms): each handler
    // below acts as it is called, and the sentinels after them WAIT for the state they build.
    await page.locator('#periodSelect').selectOption(BACK_PAY_PERIOD);
    // The include tick lives in the result card's green banner, which is not scrolled into view at
    // this size; set it the way the change handler sees it rather than fighting the viewport.
    await page.evaluate(() => {
        const t = /** @type {HTMLInputElement|null} */ (document.getElementById('bpIncludeTick'));
        if (t) { t.checked = true; t.dispatchEvent(new Event('change', { bubbles: true })); }
    });

    // Sentinels BEFORE the capture. Without them a regeneration that silently lost the back-pay state would re-baseline
    // the plain card as the new truth — the Usage-card lesson (v19.25).
    await expect(page.locator('#summary .sum-bp')).toHaveCount(1);
    await expect(page.locator('#summary .sum-net-sub')).toHaveText('includes back pay');
    // The figure must sit on the headline, not below it: same row, and never wrapped.
    const geom = await page.evaluate(() => {
        const row = document.querySelector('#summary .sum-net');
        const lbl = row.querySelector('.lbl').getBoundingClientRect();
        const val = row.querySelector('.val').getBoundingClientRect();
        return { gap: Math.round(val.left - lbl.right), sameLine: val.top < lbl.bottom };
    });
    expect(geom.gap, 'the £ figure must never touch the label').toBeGreaterThan(4);
    expect(geom.sameLine, 'the £ figure sits beside the headline, not under the sub-line').toBe(true);

    await expect(page.locator('#summary')).toHaveScreenshot('paycalc-result-backpay-mobile-390.png');
});

test('paycalc — mobile 390 (signed in)', async ({ page }) => {
    await prep(page, { width: 390, height: 4400 });
    await page.goto('/paycalc.html');
    await settle(page, '#settingsCard, #hoursCard');
    await expect(page).toHaveScreenshot('paycalc-mobile-390.png');
});

test('admin — desktop 1280 (signed in)', async ({ page }) => {
    await prep(page, { width: 1280, height: 1200 });
    await page.goto('/admin.html');
    await settle(page, '.card');
    await wholePageInFrame(page);
    await expect(page).toHaveScreenshot('admin-desktop-1280.png');
});

// ADMIN ON A PHONE (v21.38, external review). Admin had a desktop baseline and no mobile one, the wrong way round for
// the page most likely to be used standing on a concourse: the sticky member context, the week navigation, the bulk
// pills, the time boxes and the staged save bar are where an innocuous CSS change makes the page awkward WITHOUT
// horizontal overflow — so the responsive suite, which asks about overflow, cannot see it.
test('admin — mobile 390 (signed in)', async ({ page }) => {
    await prep(page, { width: 390, height: 1400 });
    await page.goto('/admin.html');
    await settle(page, '.card');
    await wholePageInFrame(page);
    await expect(page).toHaveScreenshot('admin-mobile-390.png');
});

// THE AL AND ABSENCE CARDS, OPEN, WITH THE LONGEST NAME ON THE ROSTER (2 Sep 2026). The two admin baselines above
// capture every card COLLAPSED, so anything inside a card body has no pixel coverage — which is how the "Recording for
// <name>" row shipped at v22.45 with a new component, new CSS and a baseline that could not see it.
//
// 390px and the longest roster name together, because that pairing is why the row is in the card BODY rather than the
// header cluster: at 23 characters it either wrapped the card title or ellipsised to something that no longer
// identifies a person. A layout change that reintroduced either would be invisible to every behavioural test — they
// assert the text, and the text would still be right.
test('admin — the AL and Absence cards open, longest name (mobile 390)', async ({ page }) => {
    await prep(page, { width: 390, height: 1600 });
    await page.goto('/admin.html');
    await settle(page, '.card');
    await page.locator('#fieldMember').selectOption('R. Forrester-Blackstock');
    await page.locator('#alToggleHeader').click();
    await page.locator('#sickToggleHeader').click();
    await settle(page, '#alMemberFor');
    await expect(page).toHaveScreenshot('admin-cards-open-mobile-390.png');
});

/** Operations, without the "Booked leave on a new line" card: it is on the page only while somebody on the REAL roster is moving
 *  (operations-line-move.js), so at this suite's fixed day it would come and go with the roster's own changes. @param {import('@playwright/test').Page} page */
async function gotoOperations(page) {
    await page.goto('/operations.html');
    await page.addStyleTag({ content: '#lineMoveCard { display: none; }' });
}

test('operations — desktop 1280 (signed in)', async ({ page }) => {
    await prep(page, { width: 1280, height: 900 });
    await gotoOperations(page);
    await settle(page, '#huddleUploadCard');
    await wholePageInFrame(page);
    await expect(page).toHaveScreenshot('operations-desktop-1280.png');
});

// TALL ENOUGH FOR ALL FOUR CARDS (v20.09). At 900px the viewport ended two cards in, so the Notifications and Pay
// Calculator Data cards were outside the capture — and `.card-explainer` on the Pay Calculator Data card was styled by
// a stylesheet settings.html does not load, from v19.16 to v20.08, where this baseline could never have seen it. A
// baseline that stops short quietly stops testing, and the missing part looks identical to a passing one. The frame
// has been raised each time the page outgrew it (the sentinel below caught the last two): 1900 holds the page's
// 1,760px, the last card ending at 1,735 (13 Dec 2026).
test('settings — mobile 390 (signed in)', async ({ page }) => {
    await prep(page, { width: 390, height: 1900 });
    await page.goto('/settings.html');
    await settle(page, '.card');
    // Sentinel: the card that used to fall outside the frame is WHOLLY inside it. Without this, a
    // future viewport trim silently reverts the coverage and the baseline regenerates as though correct.
    await expect(page.locator('#payDataCard')).toBeInViewport({ ratio: 1 });
    await expect(page).toHaveScreenshot('settings-mobile-390.png');
});


// Operations Usage card. The card needs DATA to be worth baselining — the Firebase stub returns none, so without this
// it would lock the empty state and say nothing about the composition (four sections, three bar groups, a stacked
// bar, a legend).
//
// The injection is LOUD on purpose: if a silent string-replace's anchor ever stops matching, the rewrite no-ops, the
// card renders EMPTY, and the next person to regenerate baselines locks that in — a green test that stopped testing
// anything. So a missing anchor throws, and the test asserts the fixture reached the DOM before it captures.
// The fixture and the stub are `e2e/helpers.js`'s (`usageStats`, `stubUsageReads`), shared with the card's behaviour
// tests in operations-reports.spec.js. July 2026 is deliberately a month counted before the release-reload change, so
// the baseline also holds the note that says so.
const USAGE_FIXTURE = usageStats({
    month: '2026-07', prevMonth: '2026-06',
    pageCounts: [{ page: 'calendar', count: 1284 }, { page: 'paycalc', count: 412 }, { page: 'admin', count: 203 },
                 { page: 'settings', count: 96 }, { page: 'operations', count: 31 }, { page: 'huddle', count: 341 },
                 { page: 'circular', count: 58 }, { page: 'guide-fip', count: 12 }],
    prevPageCounts: [{ page: 'calendar', count: 1100 }, { page: 'paycalc', count: 388 }],
    monthsHistory: { '2026-06': 29, '2026-07': 31 },
});

test('operations — Usage card, populated (desktop 1280)', async ({ page }) => {
    await stubUsageReads(page, { usage: USAGE_FIXTURE });
    await prep(page, { width: 1280, height: 1400 });
    await gotoOperations(page);
    await settle(page, '#usageCard');
    await page.evaluate(() => {
        const b = document.getElementById('usageBody');
        if (b && !b.classList.contains('open')) document.getElementById('usageToggleHeader')?.click();
    });
    const card = page.locator('#usageCard');
    // Proof the fixture landed AND the card rendered from it — without these the capture below could quietly be of the
    // empty state. Deliberately NOT a label string: the first version watched for "myb-roster.web.app" and broke when
    // v19.26 shortened that label. A sentinel should prove the DATA arrived, not police the copy — so a distinctive
    // fixture NUMBER, plus a fixture-only row by its page id, both of which survive rewording.
    await expect(card).toContainText('1,284');
    await expect(card.locator('.usage-bar-row[data-page="guide-fip"]')).toHaveCount(1);
    // The sign-in figures land in a placeholder (v25.00) — capture them landed, never the dashes.
    await expect(card.locator('.usage-signin')).not.toHaveAttribute('aria-busy', 'true');
    await transitionsDone(card);             // collapse transition + bar widths settle
    await expect(card).toHaveScreenshot('operations-usage-card.png');
});

// Operations App Speed card. One of the densest read-only surfaces in the app: two journeys, a legend, three verdict
// panels with their bars, a per-page table with three bars each, and "A closer look" beneath. Composition that layered
// drifts without anyone noticing, and the empty state (all a plain load produces) says nothing about any of it.
//
// The fixture is deliberately UNEVEN — a fast Calendar, a slow paycalc, a thin page, a page with no "Usable" figure. A
// uniform fixture would make every bar the same width and lock in a picture that could not show a layout fault.
test('operations — App Speed card, populated (desktop 1280)', async ({ page }) => {
    await stubPerfReads(page);
    await prep(page, { width: 1280, height: 1800 });
    await gotoOperations(page);
    await settle(page, '#pageSpeedCard');
    await page.evaluate(() => {
        const b = document.getElementById('pageSpeedBody');
        if (b && !b.classList.contains('open')) document.getElementById('pageSpeedToggleHeader')?.click();
    });
    const card = page.locator('#pageSpeedCard');
    // Same sentinel discipline as the Usage card: prove the DATA arrived and every closer-look block
    // rendered — a COUNT of rows, which survives rewording, rather than policing copy. Ten names:
    // four pages, the stored copy, the wait after a release, two versions and two ways of opening.
    await expect(card.locator('.speed-row-name')).toHaveCount(10);
    await transitionsDone(card);
    await expect(card).toHaveScreenshot('operations-speed-card.png');
});

// Operations roster review table. The most state-dense surface in the app, and it only exists after a successful PDF
// parse, so no plain page load can reach it. THREE UI defects in this table reached the owner rather than a screenshot
// diff (v19.32–33 — a Skip button wearing the success green while meaning "write nothing", the same button stretching
// full-width when the group wrapped, and a prose line duplicating the buttons beneath it).
//
// One capture, every row state the table can produce:
//   Sun/Mon/Sat — DIFF (ticked, will save)      Wed — flagged, GARBLED (no readings → skip-only)
//   Tue — CONFLICT (a seeded manual override)   Thu — flagged with two readings, UNRESOLVED
//                                               Fri — flagged with two readings, RESOLVED
// Thu and Fri are deliberately days G. Miller WORKS: on a base rest day both readings normalise to
// RD and the picker is (correctly) not offered, so a rest day would capture the wrong thing.
test('operations — roster review table, every row state (mobile 390)', async ({ page }) => {
    await prep(page, { width: 390, height: 1500 });
    const { wasParseCalled } = await openRosterReview(page);

    // Resolve the Friday row, so the capture holds a RESOLVED pick beside an unresolved one — the
    // chosen/unchosen button treatment is exactly what was wrong twice.
    await page.locator('.roster-change-row .roster-choice-btn[data-opt="0"]').last().click();

    // SENTINELS — without these the capture could silently be of a table that rendered but lost the feature: if
    // `choices` ever stops arriving, the rows still render (as plain skip-only) and the next re-baseline would lock in
    // a green test that had stopped covering the picker — the failure mode the Usage-card fixture documents.
    expect(wasParseCalled(), 'the parse stub never fired — the function URL probably changed').toBe(true);
    await expect(page.locator('.roster-change-row')).toHaveCount(7);
    await expect(page.locator('.roster-pick')).toHaveCount(3);          // 1 conflict + 2 flagged
    await expect(page.locator('.roster-choice-btn[data-opt="0"].is-chosen')).toHaveCount(1);

    await page.evaluate(() => document.fonts.ready);
    await transitionsDone(page.locator('#rosterReviewSection'));   // let the button background transition settle

    // A COLOUR contract this baseline provably cannot hold, so it is asserted directly. Deleting the neutral-Skip rule
    // (the v19.32 defect: Skip wearing the "this will be saved" green while meaning write nothing) does NOT fail the
    // screenshot — verified. `--text-mid` sits at L45% and `--success-green` at L48.5%, and pixelmatch's per-pixel
    // delta is luminance-dominated, so a hue-only swap at near-equal lightness falls under the 0.15 threshold that
    // absorbs anti-aliasing shimmer. Lowering that threshold would trade a real flake risk across every baseline;
    // reading the computed colour costs nothing. A visual baseline covers LAYOUT, not semantics.
    //
    // MUST run after the wait above. Read mid-transition (`transition: background var(--dur-med)`), the two settle to
    // the SAME green but serialise differently — `oklch(...)` vs an interpolated `oklab(...)` — so a string compare
    // called them different and the assertion passed with the rule deleted. A false pass, found only by printing both.
    const [skipBg, valueBg] = await page.evaluate(() => [
        getComputedStyle(/** @type {Element} */ (document.querySelector('.roster-choice-btn--skip.is-chosen'))).backgroundColor,
        getComputedStyle(/** @type {Element} */ (document.querySelector('.roster-choice-btn[data-opt="0"].is-chosen'))).backgroundColor,
    ]);
    // SATIN ONLY SINCE 2.5: a reading you pick is raised paper in its track, Skip included, so the
    // two fills are the same by design; what must never happen is Skip wearing the green that means "this will be saved".
    const saveGreen = await page.evaluate(() => {
        const probe = document.body.appendChild(document.createElement('i'));
        probe.style.background = 'var(--success-green)';
        const c = getComputedStyle(probe).backgroundColor;
        probe.remove();
        return c;
    });
    expect(skipBg, 'Skip must not wear the colour that means "this will be saved"').not.toBe(saveGreen);
    expect(valueBg, 'premise: a chosen reading is drawn').not.toBe('rgba(0, 0, 0, 0)');

    await expect(page.locator('#rosterReviewSection')).toHaveScreenshot('operations-roster-review.png');
});

// The Annual Leave sheet: its review, its Save's receipt and its Undo (external review, 15 Nov 2026). The Operations
// baseline still showed this card's old hint ("nothing is saved") a release after its Save shipped: the lane only
// reports, so nobody has to act on a drifted baseline. These capture the three states the Save added.
//
// THE CLOCK AND THE FILE ARE BOTH FIXED. The fixture seals its file "made today" and "saved two days
// ago"; from the real today, the card would read a day older every day after a baseline was drawn.
//
// NO COLLEAGUE'S NAME IS CAPTURED. The fixture's two people are members of the roster, taken by rule, because the card
// compares only people the app holds (al-sheet-fixture.js says why). An image in a public repository showing a
// colleague's name beside leave days reads as their leave, invented or not, so each name is swapped for a placeholder
// of its own just before each capture — after every lookup by name is done, because the swap changes what those find.
// So is the list of everybody "in the app, not on the sheet", which against this two-person file is the whole roster,
// and would redraw the baseline whenever the roster changed. The admin's own name, on the "last saved by" line, is the
// signed-in account, as on every other signed-in baseline.
/** @param {import('@playwright/test').Page} page @param {string[]} names */
async function nameless(page, names) {
    const pairs = names.map((name, i) => [name, `${String.fromCharCode(65 + i)}. Example`]);
    await page.evaluate((swap) => {
        const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        for (let n = walk.nextNode(); n; n = walk.nextNode()) {
            let text = n.nodeValue ?? '';
            for (const [from, to] of swap) text = text.split(from).join(to);
            if (text !== n.nodeValue) n.nodeValue = text;
        }
        // The placeholders take the list's own shape — one `.al-sheet-whole` per name, an `.al-sheet-sep` comma
        // between — because each name is a chip and the commas are for a screen reader only (`.visually-hidden`): a
        // plain string here drew as nothing, and the baseline showed a heading over an empty list (14 Dec 2026).
        for (const list of document.querySelectorAll('#alSheetCard .al-sheet-names')) {
            list.replaceChildren(...['C', 'D', 'E'].flatMap((l, i) => {
                const name = document.createElement('span');
                name.className = 'al-sheet-whole';
                name.textContent = `${l}. Example`;
                const sep = document.createElement('span');
                sep.className = 'al-sheet-sep visually-hidden';
                sep.textContent = ', ';
                return i ? [sep, name] : [name];
            }));
        }
    }, pairs);
    // The signed-in admin is the one roster name allowed to stay (the header above says why).
    const others = teamMembers.map(m => m.name).filter(n => n !== 'G. Miller');
    const left = await page.locator('#alSheetCard').evaluate((card, list) => list.filter(n => card.textContent?.includes(n)), others);
    expect(left, 'no colleague\'s name is left to capture').toEqual([]);
}

test('operations — Annual Leave sheet: the review, the Save\'s receipt and its Undo (mobile 390)', async ({ page }) => {
    await prep(page, { width: 390, height: 2400 });
    const fx = await alSheetFixture({ today: FIXED_TIME, year: 2026 });   // the year the baseline was drawn with
    await page.addInitScript((rows) => {
        const w = /** @type {any} */ (window);
        w.__E2E = { ...(w.__E2E || {}), docs: [], docsByQuery: { overrides: rows }, writesLand: true };
    }, fx.records);
    await page.route(/getAccountSetupGaps|getSignInStats/, route => route.abort('failed'));   // hermetic
    await gotoOperations(page);
    await page.locator('#alSheetChevron').click();
    await page.locator('#alSheetFileInput').setInputFiles({ name: 'leave-2026.leave.json', mimeType: 'application/json',
        buffer: Buffer.from(fx.text) });
    await page.locator('#alSheetCheckBtn').click();
    const card = page.locator('#alSheetCard');
    const save = page.locator('#alSheetSaveBtn');
    const feedback = page.locator('#alSheetFeedback');

    // 1 — THE REVIEW: one person open, their rest day answered "swapped", confirmed, and the Save on offer.
    const a = page.locator('#alSheetResult .al-sheet-person').filter({ has: page.locator('.al-sheet-name', { hasText: fx.A.name }) });
    await a.locator('.al-sheet-person-head').click();
    await a.getByRole('radiogroup', { name: questionWords(fx.dates.restDay) }).getByRole('radio', { name: SAVE_WORDS.swapped }).check();
    await a.getByRole('checkbox', { name: confirmWords({ name: fx.A.name, add: 2, swap: 0 }) }).check();
    // Sentinels: a regeneration that lost the state would otherwise draw the wrong card as the new truth.
    await expect(save).toHaveText(saveButtonWords({ days: 2, people: 1 }));
    await expect(a.locator('.al-sheet-after')).toContainText('After this Save — ');
    await nameless(page, [fx.A.name, fx.B.name]);
    await page.evaluate(() => document.fonts.ready);
    await transitionsDone(card);
    await expect(card).toHaveScreenshot('operations-al-sheet-review.png');

    // 2 — THE RECEIPT: what was saved, that it is recorded, and the Undo it can be taken back with.
    await save.click();
    await expect(feedback).toContainText(receiptWords({ days: 2, people: 1, refused: new Map() })[0]);
    await expect(feedback).toContainText(SAVE_WORDS.recorded);
    await expect(page.locator('.al-sheet-undo')).toBeVisible();
    await expect(save, 'the same file again has nothing to save').toHaveCount(0);
    await nameless(page, [fx.A.name, fx.B.name]);
    await transitionsDone(card);
    await expect(card).toHaveScreenshot('operations-al-sheet-saved.png');

    // 3 — THE UNDO: asked first, then what it took back, and the days on offer again.
    await page.locator('.al-sheet-undo').click();
    await expect(page.locator('.lb-overlay.open .dialog-message')).toHaveText(undoConfirmWords(2));
    await page.locator('.lb-overlay.open .dialog-btn-confirm').click();
    await expect(page.locator('.lb-overlay.open')).toHaveCount(0);
    await expect(feedback).toContainText(undoneWords({ removed: [fx.dates.missing, fx.dates.restDay].map(d => `${fx.A.name}|${d}`).sort(),
        kept: [], gone: [] })[0]);
    await expect(page.locator('.al-sheet-undo'), 'an undone Save is not offered again').toHaveCount(0);
    await expect(save).toHaveText(SAVE_WORDS.confirmFirst);
    await nameless(page, [fx.A.name, fx.B.name]);
    await transitionsDone(card);
    await expect(card).toHaveScreenshot('operations-al-sheet-undone.png');
});

// Guide pages (static, auth-free). The guides don't import shared.css and have no Firebase/fractional-grid, so they
// baseline cleanly. No prep(): guides need no session/clock — just a viewport and the harness's settle.

test('guide — railcard mobile 390', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 6200 });
    await page.goto('/railcard-guide.html');
    await settle(page, '.chip-bar, .rc');
    await expect(page).toHaveScreenshot('railcard-guide-mobile-390.png');
});

// Baselined at MOBILE, like its sibling the railcard guide: this is a gateline page, read on a phone. The composition
// worth locking is the card stack + the source banner — the banner especially, because its disappearance would change
// what the page CLAIMS rather than how it looks, and no behavioural test asserts a background.
//
// THE SENTINELS are worth reading before changing. At v20.10 they failed the moment the evidence model moved to
// per-product. That is the intended behaviour, not friction: without them the run would have regenerated a green
// baseline of a page whose claims had changed, as a picture nobody compared against anything.
test('guide — rangers & rovers mobile 390', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 6200 });
    await page.goto('/rangers-guide.html');
    // The banner still exists, but it now SUMMARISES rather than blankets.
    await expect(page.locator('.source-banner')).toBeVisible();
    // The provisional total is TWO, and that is the number to keep pinned, carried as one Conflict card + one
    // unresolved claim. Thames 7-Day keeps a whole-card marker, because the disputed claim (is Chiltern an operator?)
    // IS that card's Chiltern answer; the Shakespeare card is green with its one open claim (break of journey) marked
    // at CLAIM level below. Counting the two shapes separately is the point — collapsing them into one number is how
    // the distinction gets lost. `draft` is asserted as 0 on purpose, not deleted: a Draft reappearing is a real
    // event, and deleting the line would make it a silent one.
    await expect(page.locator('.rr-card--conflict')).toHaveCount(1);  // Thames 7-Day
    await expect(page.locator('.rr-card--draft')).toHaveCount(0);     // none since the v20.43 fix
    await expect(page.locator('[data-guide-source="rr-shakespeare-boj"].rr-unresolved')).toHaveCount(1);
    // A Draft and a Conflict must never render alike, and only a screenshot can see it: the Shakespeare card shipped
    // mid-v20.37 wearing "⚠ Conflict" over an absence. Pinned by CLASS here; the styling is separated by
    // guide-sources.test.mjs, which fails if the two recipes are identical.
    //
    // ZERO SINCE THE KEY STOPPED EXPLAINING A BADGE NO CARD WEARS (whole-app check, Nov 2026). No product has been
    // unconfirmed since v20.43, so the amber "⚠ Check" badge appeared only as the key's example — and this line counted
    // it as the page showing one. Asserted as 0 for the reason `draft` is: a product reappearing unconfirmed is a real
    // event, and it brings its key line back with it (rangers-guide.html, the key).
    await expect(page.locator('.myb-status--unconfirmed, .ch-status--unconfirmed')).toHaveCount(0);
    await expect(page.locator('.pill-checked')).not.toHaveCount(0);
    // The Marylebone-first split itself: at least one product valid on Chiltern and NOT here. If
    // this empties, the page has lost the thing it was restructured to say.
    await expect(page.locator('.rr-card[data-chiltern-validity="yes"][data-myb-validity="no"]'))
        .not.toHaveCount(0);
    await settle(page, '.chip-bar, .rr-card');
    await expect(page).toHaveScreenshot('rangers-guide-mobile-390.png');
});

test('guide — fip mobile 390', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 6200 });
    await page.goto('/fip-guide.html');
    await settle(page, '.chip-bar, .section-label');
    await expect(page).toHaveScreenshot('fip-guide-mobile-390.png');
});

test('guide — staff/admin desktop 900', async ({ page }) => {
    await page.setViewportSize({ width: 900, height: 3600 });
    await page.goto('/staff-guide.html');
    await settle(page, '.content, main, .guide-header');
    await expect(page).toHaveScreenshot('staff-guide-desktop-900.png');
});

test('guide — paycalc-guide desktop 900', async ({ page }) => {
    await page.setViewportSize({ width: 900, height: 3600 });
    await page.goto('/paycalc-guide.html');
    await settle(page, '.content, main, .guide-header');
    await expect(page).toHaveScreenshot('paycalc-guide-desktop-900.png');
});

// Overlays (v19.03). The login card, About, App Notices, Tips, the dialogs and the password-force block once had NO
// pixel coverage, and it is where the v19.04 audit found real drift: five widths, three viewport caps, two width
// idioms and six paddings across seven overlays. Captured at a fixed 900px-tall desktop viewport: the overlay is
// centred and the page behind it is already locked by the surface baselines above, so the frame is stable.

test('overlay — About lightbox (calendar, desktop 1280)', async ({ page }) => {
    await prep(page, { width: 1280, height: 900 });
    await page.goto('/');
    await settle(page, '.calendar-day');
    await page.locator('#navPanelBrand').click();   // Satin's rail at 1280: its brand opens About
    // The open transition finishes before capture (createLightbox's .visible -> .open, a frame late): waited for, not slept.
    await expect(page.locator('#iconLightbox')).toHaveClass(/\bopen\b/);
    await waitForOverlayAtRest(page.locator('#iconLightbox'));
    await expect(page).toHaveScreenshot('overlay-about-desktop-1280.png');
});

// THE NAV DRAWER (added v20.06). With no pixel coverage it drifted into five competing visual treatments before
// anybody called it cluttered. It is the app's most-shared component — one module rendering on every app page — and
// no other baseline can see it, because they are all captured with the drawer CLOSED.
//
// Captured at 390 MOBILE, where the drawer is a sheet over the page (`min(288px, 80vw)`), one pill to a
// row; from 1200px it is the rail beside the page, and a desktop shot would show that instead.
test('nav drawer — default state (mobile 390)', async ({ page }) => {
    await prep(page, { width: 390, height: 844 });
    await page.goto('/');
    await settle(page, '.calendar-day');
    await page.locator('#navMenuBtn').click();
    // Sentinels before the capture. Without them a regression that re-packed the pills or flipped the Reference
    // default would re-baseline as the new truth on the next regeneration (the Usage-card lesson, v19.25).
    //
    // Reference is EXPANDED by default (v20.09, owner): a collapsed section is one you have to know is there. Asserted
    // as a DECISION rather than left to the pixels: the guides must be present and visible, and the toggle must agree
    // with them — `aria-expanded` and the list's `hidden` were two copies of one state, and the arrow's rotation
    // drifted from exactly that.
    await expect(page.locator('#navGuidesToggle')).toHaveAttribute('aria-expanded', 'true');
    await expect(page.locator('#navGuidesList')).toBeVisible();
    await expect(page.locator('#navGuidesList a')).toHaveCount(5);
    // The count chip is the collapsed-state affordance and must not print beside the rows it counts.
    await expect(page.locator('.nav-panel-guides-count')).toBeHidden();
    const rows = await page.evaluate(() =>
        new Set([...document.querySelectorAll('.nav-panel-pill')]
            .map(el => Math.round(el.getBoundingClientRect().top))).size);
    const pills = await page.locator('.nav-panel-pill').count();
    expect(rows, 'every pill must be on its own row — see .nav-panel-pills').toBe(pills);
    await waitForPageAtRest(page);   // the drawer has slid in
    await expect(page).toHaveScreenshot('nav-drawer-mobile-390.png');
});

// The Team View bar and the 360px month view (v22.88, external review). The v22.83–v22.87 chain was a run of
// narrow-width defects that every geometry guard could answer "does it overlap?" about and no baseline could answer
// "does it look right?" about. Four shots: the month view at 360 (the commonest Android width), Team View at 360 on
// the current week (the date over "This week"), Team View at 412 browsing away (the date over "↩ Back to this week"),
// and Team View on the desktop cluster. FIXED_TIME's week is the current week.
test('calendar — mobile 360', async ({ page }) => {
    await prep(page, { width: 360, height: 900 });
    await page.goto('/index.html');
    await settle(page, '.legend, .calendar-legend, footer');
    await expect(page).toHaveScreenshot('calendar-mobile-360.png');
});

// The Calendar as a phone at "Largest" text would draw it (external review of v22.87: the geometry guards prove the
// row FITS at 1.3×; nothing proved it still looked designed). Every element's font is scaled by the same factor, read
// first and set second, because that is what Android does. The calendar cells grow with it: that is the screen a
// colleague on that setting sees, not noise.
// NO FULL-PAGE BASELINE AT 320px — tried at v22.89 and removed the same day, on evidence. 320 is where this app has the
// least slack, so a whole-page shot accumulates the runner's font-metric differences across the entire grid: generated
// locally it passed and on the CI runner it drifted, while the ELEMENT shot at the same width
// (day-detail-dense-narrow-320) passed on both. At 320 a scoped shot is stable and a full-page one is not.
//
// What it was added to watch — the v22.89 width rule, which puts the five action buttons back on ONE line below 360px
// — is covered behaviourally at 320, 333 and 360 in e2e/calendar-phone-layout.spec.js, on all four browser projects,
// in the lane that GATES. A baseline that reports drift on every run makes the drift comment worth ignoring. Do not
// re-add it without a runner that agrees.

test('calendar — mobile 412, compact under 1.3× text', async ({ page }) => {
    await prep(page, { width: 412, height: 900 });
    await page.goto('/index.html');
    await settle(page, '.legend, .calendar-legend, footer');
    await page.evaluate(() => {
        const els = [...document.querySelectorAll('body *')];
        const sizes = els.map(el => parseFloat(getComputedStyle(el).fontSize));
        els.forEach((el, i) => { if (sizes[i] > 0) /** @type {HTMLElement} */ (el).style.fontSize = `${(sizes[i] * 1.3).toFixed(2)}px`; });
    });
    await settle(page, '.legend, .calendar-legend, footer');
    await waitForPageAtRest(page);
    await expect(page).toHaveScreenshot('calendar-mobile-412-compact.png');
});

async function openTeamView(page, { away = false } = {}) {
    await page.goto('/index.html');
    await settle(page, '.calendar-day');
    await page.locator('#teamViewBtn').click();
    await settle(page, '.team-week-text');
    if (away) { await page.locator('#tvNextWeek').click(); await settle(page, '#tvBackToNow'); }
    await waitForPageAtRest(page);
}
test('team view — mobile 360, this week', async ({ page }) => {
    await prep(page, { width: 360, height: 900 });
    await openTeamView(page);
    await expect(page).toHaveScreenshot('team-view-mobile-360.png');
});
test('team view — mobile 412, browsing away', async ({ page }) => {
    await prep(page, { width: 412, height: 900 });
    await openTeamView(page, { away: true });
    await expect(page).toHaveScreenshot('team-view-mobile-412-away.png');
});
test('team view — desktop 1280', async ({ page }) => {
    await prep(page, { width: 1280, height: 900 });
    await openTeamView(page);
    await expect(page).toHaveScreenshot('team-view-desktop-1280.png');
});

// The day-detail panel (v22.70). The calendar's only touch route to what a day IS, and the densest read-only overlay
// in the app. Without pixel coverage it shipped two defects nothing else could see: an id-level `transform` froze it
// permanently at 85% (five panels, v22.64), and the date ran under the 44px close button — every element present,
// visible, labelled and readable in each case.
//
// The state chosen is the DENSEST — a changed day that is also Christmas Day and a bank holiday, so all three zones
// and both marker chips are on screen. The clock is pinned past the month because `calendar-state.js` refuses to
// restore a FUTURE month, and the panel is captured as an ELEMENT so the baseline is the panel's own composition.
/**
 * The day panel AT REST — full size, and nothing in it still moving — waited for, where each capture
 * slept 600ms past the 500ms entry transition (test audit, 7 Nov 2026). Full size first:
 * `createLightbox` adds `.open` a frame late, and until it does the panel sits at its entry scale with
 * no transition running yet, which no animation list can see. (The frozen-at-85% defect above now
 * fails here, by name, rather than at the pixel diff.)
 * @param {import('@playwright/test').Page} page
 */
async function dayPanelAtRest(page) {
    await expect(page.locator('#dayDetailContent'), 'the day panel never reached full size')
        .toHaveCSS('transform', 'matrix(1, 0, 0, 1, 0, 0)');
    await transitionsDone(page.locator('#dayDetailLightbox'));
}

async function openDenseDayPanel(page, { width, height }) {
    await page.clock.setFixedTime(new Date('2027-01-20T10:00:00Z'));
    await page.setViewportSize({ width, height });
    await seedSession(page, 'G. Miller');
    await seedMember(page, 'G. Miller');
    await page.addInitScript(() => {
        const w = /** @type {any} */ (window);
        w.__E2E = Object.assign(w.__E2E || {}, { authUser: true });
        w.__E2E.docs = [{ id: 'x', memberName: 'G. Miller', date: '2026-12-25',
            type: 'rdw', value: '09:00-17:00', note: '', source: 'manual', changedBy: 'S. Silva' }];
    });
    await dismissOneTimeOverlays(page);
    await page.goto('/?date=2026-12-25');
    await settle(page, '.calendar-day');
    // OPENED BY THE KEYBOARD, though a desktop CLICK opens the same panel (v23.59): Enter leaves the pointer where it
    // is, which a click would not — `body.lb-open` hides the hover tooltip, but a click would first have had to travel
    // over the grid.
    const cell = page.locator('.calendar-day:not(.other-month)').nth(24);
    await cell.evaluate(el => /** @type {HTMLElement} */ (el).focus());
    await page.keyboard.press('Enter');
    await expect(page.locator('#dayDetailChange')).toBeVisible();
    // The baseline is the panel at rest, not mid-spring.
    await dayPanelAtRest(page);
}

test('overlay — day detail, densest state (calendar, mobile 390)', async ({ page }) => {
    await openDenseDayPanel(page, { width: 390, height: 844 });
    await expect(page.locator('#dayDetailContent')).toHaveScreenshot('day-detail-dense-mobile-390.png');
});

// 320px is where every wrap in this panel happens — the date, the shift line and the badge pair all
// change shape here and nowhere wider. It is also the width the app designs to.
test('overlay — day detail, densest state (calendar, narrow 320)', async ({ page }) => {
    await openDenseDayPanel(page, { width: 320, height: 700 });
    await expect(page.locator('#dayDetailContent')).toHaveScreenshot('day-detail-dense-narrow-320.png');
});

// AN ANNUAL-LEAVE DAY, the only state with a second action on it (v22.91). The button is the panel's one coloured
// control besides the pay one, and the two must read as the same component in different clothes, not two designs.
test('overlay — day detail, an annual-leave day (calendar, mobile 390)', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2027-01-20T10:00:00Z'));
    await page.setViewportSize({ width: 390, height: 844 });
    await seedSession(page, 'G. Miller');
    await seedMember(page, 'G. Miller');
    await page.addInitScript(() => {
        const w = /** @type {any} */ (window);
        w.__E2E = Object.assign(w.__E2E || {}, { authUser: true });
        w.__E2E.docs = [{ id: 'al', memberName: 'G. Miller', date: '2026-11-10',
            type: 'annual_leave', value: 'AL', note: '', source: 'manual', changedBy: 'S. Silva' }];
    });
    await dismissOneTimeOverlays(page);
    await page.goto('/?date=2026-11-10');
    await settle(page, '.calendar-day');
    const cell = page.locator('.calendar-day:not(.other-month)').nth(9);
    await cell.evaluate(el => /** @type {HTMLElement} */ (el).focus());
    await page.keyboard.press('Enter');
    await expect(page.locator('#dayDetailLeaveBtn')).toBeVisible();
    await dayPanelAtRest(page);
    await expect(page.locator('#dayDetailContent')).toHaveScreenshot('day-detail-leave-mobile-390.png');
});

// AND THE PLAIN DAY — the state a member sees on nearly every tap. The panel is four short lines here (date, roster
// week, shift, "As rostered") where the dense shot is nine: this is the sparse end, where a stray hairline or an
// orphaned block shows up and a behavioural assertion sees nothing wrong.
test('overlay — day detail, an UNCHANGED day (calendar, mobile 390)', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2027-01-20T10:00:00Z'));
    await page.setViewportSize({ width: 390, height: 844 });
    await seedSession(page, 'G. Miller');
    await seedMember(page, 'G. Miller');
    await page.addInitScript(() => {
        const w = /** @type {any} */ (window);
        w.__E2E = Object.assign(w.__E2E || {}, { authUser: true });
        w.__E2E.docs = [];                       // nothing changed anywhere in the month
    });
    await dismissOneTimeOverlays(page);
    await page.goto('/?date=2026-11-10');   // November — no Christmas, no bank holiday
    await settle(page, '.calendar-day');
    const cell = page.locator('.calendar-day:not(.other-month)').nth(9);
    await cell.evaluate(el => /** @type {HTMLElement} */ (el).focus());
    await page.keyboard.press('Enter');
    await expect(page.locator('#dayDetailAsRostered')).toBeVisible();
    await dayPanelAtRest(page);
    await expect(page.locator('#dayDetailContent')).toHaveScreenshot('day-detail-plain-mobile-390.png');
});

test('overlay — App Notices (calendar, desktop 1280)', async ({ page }) => {
    await prep(page, { width: 1280, height: 900 });
    await page.goto('/');
    await settle(page, '.calendar-day');
    // App Notices is under the menu's Reference section, which `openReference` opens where it is folded.
    await openReference(page);
    await page.locator('.nav-panel-link--notices').first().click();
    await expect(page.locator('#navNoticesLightbox')).toHaveClass(/\bopen\b/);
    await waitForOverlayAtRest(page.locator('#navNoticesLightbox'));
    await expect(page).toHaveScreenshot('overlay-notices-desktop-1280.png');
});

test('overlay — login card (admin, signed out, desktop 1280)', async ({ page }) => {
    await page.clock.setFixedTime(FIXED_TIME);
    await page.setViewportSize({ width: 1280, height: 900 });
    await dismissOneTimeOverlays(page);   // NO seedSession — we want the signed-out overlay
    await page.goto('/admin.html');
    await settle(page, '#loginCard');
    await expect(page).toHaveScreenshot('overlay-login-desktop-1280.png');
});

// Tips: the consolidated 340px panel (the v19.04 size consolidation).
test('overlay — Tips panel (settings, desktop 1280)', async ({ page }) => {
    await prep(page, { width: 1280, height: 900 });
    await page.goto('/settings.html');
    await settle(page, '.card');
    await page.locator('.btn-card-tips').first().click();
    await expect(page.locator('#tipsLightbox')).toHaveClass(/\bopen\b/);
    await waitForOverlayAtRest(page.locator('#tipsLightbox'));
    await expect(page).toHaveScreenshot('overlay-tips-desktop-1280.png');
});

// The Calendar's front door (v20.12). Baselined because the behavioural specs cannot see a card losing its padding,
// its badge, or its surface — the way the links "Recently deleted" panel shipped as a transparent box at v19.41 with
// every behavioural test green. The front door is the SIGN-IN card (v23.19, owner decision); the two
// `calendar-lock-*` baselines keep their names from when it was the staff PIN card.
test('calendar — front door: the sign-in card @1280', async ({ page }) => {
    await page.clock.setFixedTime(FIXED_TIME);
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/index.html');
    await settle(page, '#calendarLock #loginCard');
    await expect(page).toHaveScreenshot('calendar-lock-desktop-1280.png');
});

test('calendar — front door: the sign-in card @390', async ({ page }) => {
    await page.clock.setFixedTime(FIXED_TIME);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/index.html');
    await settle(page, '#calendarLock #loginCard');
    await expect(page).toHaveScreenshot('calendar-lock-mobile-390.png');
});

// The new link (v25.06, an admin preview). Mobile is a way of working chosen — the tiles, the sentence and its
// figures; desktop is the top of the page: when it starts, what it is, and its weeks.
test('newlink — a way of working chosen (mobile 390)', async ({ page }) => {
    await prep(page, { width: 390, height: 1600 });
    await page.goto('/newlink.html');
    await settle(page, '.nl-tile');
    await page.locator('[data-persona="earlies"]').click();
    await settle(page, '#nlPersonaPanel .nl-fig');
    await expect(page.locator('#nlMeansCard')).toHaveScreenshot('newlink-mobile-390.png');
});

test('newlink — the top of the page (desktop 1280)', async ({ page }) => {
    await prep(page, { width: 1280, height: 1300 });
    await page.goto('/newlink.html');
    await settle(page, '#nlStatus .nl-counts');
    await expect(page).toHaveScreenshot('newlink-desktop-1280.png');
});

// The Links Selector (27 Nov 2026): a proposal on the Calendar's grid. Its first month on a phone — sixteen blank days,
// then the proposal's — and a later month on a desktop, a whole month of shifts with a cover week in it.
test('links selector — January 2027 (mobile 390)', async ({ page }) => {
    await prep(page, { width: 390, height: 1400 });
    // No choice in the address and none on the device: the page's own opening — the first proposal A to Z, on line 1.
    await page.goto('/links-selector.html');
    await settle(page, '.calendar-grid');
    await wholePageInFrame(page);
    await expect(page).toHaveScreenshot('links-selector-mobile-390.png');
});

test('links selector — February 2027 (desktop 1280)', async ({ page }) => {
    await prep(page, { width: 1280, height: 1300 });
    await page.goto('/links-selector.html?proposal=MB-26-V6&line=7');
    await settle(page, '.calendar-grid');
    await page.locator('#nextMonth').click();
    await settle(page, '.calendar-day[data-detail-day="Monday 1 February 2027"]');
    await wholePageInFrame(page);
    await expect(page).toHaveScreenshot('links-selector-desktop-1280.png');
});

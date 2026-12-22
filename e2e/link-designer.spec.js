/**
 * link-designer.spec.js — Link Designer (link-designer.html): the design workspace — grid, generator, sets, window, compare, bin, shortlist.
 *
 * Split out of pages.spec.js on 3 Nov 2026, test for test and unchanged: the tests that span
 * pages, and the shared drawer, dialogs and sheets, stay there.
 */
import { test, expect, withLinksDesigners, appTab, withInventedMember } from './fixtures.js';
import { collectFatalErrors, clearNoticeFlags, seedSession, openGuideLink, seedContractTargets, clickInView, clickDialogConfirm, designOptions, activeDesignName, openDesignSheet, openDesignPicker, sheetAction, switchToDesign, proposalOptions, isTouchProject, waitForReadsToLand } from './helpers.js';
// The rotation length, and the previous link's. Fixtures below build their patterns INSIDE the page
// (`addInitScript`), where a module import is not available, so each is HANDED the length as the init
// script's argument — never a literal (18 Dec 2026: it was a literal 26 in eleven places, tied to the
// constant by a test of its own). A literal would leave every fixture over-length the day the rotation
// shrank: the grid ignores surplus rows, so the specs would pass while testing the legacy-design path.
import { hoverFaults, still } from './hover-faults.js';
import { ROTATING_LINES, CONTRACTED_HOURS_PER_WEEK } from '../link-designer-design.js';
import { PREVIOUS_LINK_LENGTH } from '../link-designer-design-doc.js';
import { PROPOSALS, proposalDisplayName } from '../link-designer-proposals.js';
import { describeSetList } from '../link-designer-target-sets.js';

/**
 * Press "Build the link" — once it is ENABLED. A build disables the button and re-enables it on the next frame, and a
 * forced click skips Playwright's own wait for that: on the desktop Safari nightly (20 Dec 2026) a second press landed
 * in that frame, did nothing, and the test waited ten seconds for a build that was never started. `force` stays — the
 * sticky bar can sit over the button — but never on a disabled one.
 * @param {import('@playwright/test').Page} page
 */
async function pressBuild(page) {
    const build = page.locator('#genApplyBtn');
    await expect(build).toBeEnabled();
    await build.click({ force: true });
}

/**
 * Confirm a dialog that MAY follow a press, or see the press's outcome — whichever comes first. A bare
 * `if (await ok.count())` is a snapshot taken the instant after the press: a dialog arriving a frame later was
 * skipped, and the outcome it was holding back never came. This waits for one or the other, then confirms
 * through the shared helper, which presses the open dialog's button once it has settled.
 * @param {import('@playwright/test').Page} page
 * @param {import('@playwright/test').Locator} outcome  what the press shows when no dialog is needed
 */
async function confirmIfAsked(page, outcome) {
    const asked = page.locator('.dialog-overlay.open .dialog-btn-confirm');
    await expect(asked.or(outcome).first()).toBeVisible({ timeout: 10_000 });
    // Only when the dialog is what arrived: the outcome shows only once nothing is waiting on a question.
    if (await asked.count()) await clickDialogConfirm(page);
}

/**
 * THE LINKS PAGE HAS FINISHED OPENING — waited for, not slept past (test audit, 7 Nov 2026).
 *
 * Ten tests here slept 600–700ms after `goto` before force-pressing Generate or reading a card, as a
 * stand-in for "the page is ready". It is ready when the two reads it makes on open have answered and
 * been drawn, because each one REPAINTS what a test is about to touch: a Generate that beats
 * `loadDesigns` has its design swept away when the list lands (it resets the working copy and
 * redraws the grid), and a check made before it can pass on the page's initial markup — the window
 * editor is `hidden` in the HTML, so "hidden: no design yet" was true before anything had loaded.
 * Each read leaves a mark only it writes:
 *  - the DESIGNS: the masthead names the open design — or "No design open" — and is empty until then;
 *  - the saved STAFFING SETUPS: their picker holds no option at all until that read answers, and at
 *    least one (a set, or "No staffing setups saved yet") from then on.
 * @param {import('@playwright/test').Page} page
 */
async function linksOpened(page) {
    await expect(activeDesignName(page), 'the design list never loaded').toHaveText(/\S/);
    await expect(page.locator('#genSetSelect option').first(), 'the saved staffing setups never loaded').toBeAttached();
}

// ── LINKS (link-designer.html) ────────────────────────────────────────────────────

test('links: shows the in-place login when not signed in', async ({ page }) => {
    const errors = collectFatalErrors(page);
    await page.goto('/link-designer.html');
    // No redirect any more (Option B) — the shared login overlay is injected in place.
    await expect(page).toHaveURL(/link-designer\.html/);
    await expect(page.locator('#loginOverlay')).toBeVisible();
    expect(errors, 'Uncaught JS exceptions triggering links redirect').toHaveLength(0);
});

// THE SET-PASSWORD MARKER IS SPENT AS THE PAGE OPENS. A sign-in leaves a one-shot marker, and the page
// that opens next spends it, so "set your own password" is asked after a SIGN-IN and never on an
// ordinary load (password-force.js: "consume BEFORE any await"). Link Designer spent it only once the session
// had been confirmed, so a designer who left while that was still under way carried the marker to a
// later ordinary load, which then asked out of nowhere. The restore is held here, so the session is
// still being confirmed for the whole test.
test('links: a sign-in\'s set-password marker is spent as the page opens, not once the session is confirmed', async ({ page }) => {
    const { PW_FORCE_PENDING_PREFIX } = await import('../storage-keys.js');
    const marker = PW_FORCE_PENDING_PREFIX + 'G. Miller';
    await seedSession(page, 'G. Miller');
    await page.addInitScript((key) => {
        localStorage.setItem('myb_links_welcome_seen', '1');
        localStorage.setItem(key, '1');
        const w = /** @type {any} */ (window);
        w.__E2E = Object.assign(w.__E2E || {}, { authRestoreDelayMs: 15_000 });
    }, marker);
    await page.goto('/link-designer.html');
    await expect(page.locator('body.auth-ready')).toBeAttached();
    await expect.poll(() => page.evaluate((key) => localStorage.getItem(key), marker),
        { message: 'spent while the session is still being confirmed', timeout: 2000 }).toBeNull();
});

// Guide links are SAME-TAB navigation since v18.81 (target="_blank" wrapped guides in Android's
// Chrome Custom Tab / iOS's in-app Safari from the installed PWA — the "extra header on every
// guide" staff report). So with unsaved changes a drawer guide link must now be CAUGHT by the
// links unsaved-changes guard exactly like a page pill: the leave-confirm appears; cancelling
// keeps the page and the unsaved design intact.
// …and ANSWERED "Leave", the drawer's own handling runs (links-app-18). Link Designer asked through an older
// guard of its own that then navigated by itself, so the guide opened without `?from=link-designer.html` — its
// ← went to the Calendar — and the drawer's history entry stayed behind to swallow one press of Back.
// ONE TEST, BOTH ANSWERS (test audit, 21 Dec 2026): they were two tests with the same build and the same guide link.
test('links: a guide link (same-tab) routes through the unsaved-changes guard, and "Leave" opens the guide knowing where it came from', async ({ page }) => {
    // v20.98: the generator refuses targets that cannot pay the contracted week, and the
    // roster seed cannot at this rotation — so a spec that generates brings work with it.
    await seedContractTargets(page);
    await page.setViewportSize({ width: 1024, height: 800 });
    await seedSession(page, 'G. Miller');
    await page.addInitScript(() => localStorage.setItem('myb_links_welcome_seen', '1'));
    await page.goto('/link-designer.html');

    // Make the page dirty: apply the auto-generated pattern (targets seed from static roster data,
    // so this is deterministic in the hermetic env). Build goes through the confirmDialog.
    await expect(page.locator('#generatorToggleHeader')).toBeVisible();
    await page.locator('#genApplyBtn').click();
    await clickDialogConfirm(page, '.dialog-overlay .dialog-btn-confirm');   // "Build"
    await expect(page.locator('.dialog-overlay')).toHaveCount(0);
    await expect(page.locator('#linksSaveRow')).toBeVisible();              // design now loaded (unsaved)

    // Open the drawer, expand Reference (collapsed by default since v20.06), click a guide link
    // (same-tab since v18.81).
    const guide = await openGuideLink(page, 'Staff & Admin Guide');
    await expect(guide).toBeVisible();
    await guide.click();

    // The unsaved-changes leave-confirm appears; cancel → still on Link Designer, unsaved work preserved.
    const dialog = page.locator('.dialog-overlay');
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText('unsaved changes');
    await dialog.locator('.dialog-btn-cancel').click();
    await expect(page.locator('.dialog-overlay')).toHaveCount(0);
    await expect(page).toHaveURL(/link-designer\.html/);
    await expect(page.locator('#linksSaveRow')).toBeVisible();

    // Asked again — the drawer is still open behind the question it answered — and answered "Leave": the guide opens
    // with the page it came from.
    await guide.click();
    const asked = page.locator('.dialog-overlay.visible');
    await expect(asked).toContainText('unsaved changes');
    await asked.getByRole('button', { name: 'Leave' }).click();
    await expect(page).toHaveURL(/from=link-designer\.html/);
});

// The bin's two buttons stay inside their row on a phone (29 Nov 2026 polish): side by side and unwrapping, "Remove for
// good" ran 30px past the row and the panel at 320px. They wrap instead, each a full-width row.
test('links: the bin\'s Restore and Remove for good stay inside their row at 320px', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await seedSession(page, 'G. Miller');
    await page.addInitScript(() => {
        localStorage.setItem('myb_links_welcome_seen', '1');
        const w = /** @type {any} */ (window); w.__E2E = w.__E2E || {};
        w.__E2E.docs = [
            { id: 'd1', name: 'Design A', patterns: {}, updatedAt: 1_750_000_000_000, updatedBy: 'S. Siexample' },
            { id: 'd2', name: 'An old try', patterns: {}, updatedAt: 1_740_000_000_000, updatedBy: 'G. Miller', deletedAt: { seconds: 1_760_000_000 }, deletedBy: 'G. Miller' },
        ];
    });
    await page.goto('/link-designer.html');
    await expect(designOptions(page)).toHaveCount(1);
    await sheetAction(page, 'designBinBtn');
    const row = page.locator('#designBinList .bin-row');
    await expect(row).toHaveCount(1);
    const over = await row.evaluate((r) => {
        const edge = r.getBoundingClientRect().right;
        return Math.max(...[...r.querySelectorAll('button')].map(b => b.getBoundingClientRect().right - edge));
    });
    expect(over, 'a button runs past its row').toBeLessThanOrEqual(0);
});

// Regression guard: the auto-generate card holds a wide targets table (one row per shift
// slot, Mon–Fri / Sat / Sun columns + a spare row). On a narrow phone that table must scroll
// inside its own card, never stretch the page — a horizontal blowout clips the header and grid.
test('links: opening the auto-generator causes no horizontal page overflow (narrow phone)', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 800 });   // common Android CSS width
    await seedSession(page, 'G. Miller');                       // G. Miller is a link designer
    await page.addInitScript(() => localStorage.setItem('myb_links_welcome_seen', '1'));
    await page.goto('/link-designer.html');
    await expect(page.locator('#generatorToggleHeader')).toBeVisible();
    // Both of the page's reads answered (test audit, 7 Nov 2026): each repaints the card being
    // measured, so a width read before them describes a page that is about to change.
    await linksOpened(page);

    // Ensure the generator body is expanded (it auto-opens in the empty state, but make it
    // deterministic regardless of stubbed-Firebase load order).
    const opened = await page.evaluate(() => document.getElementById('generatorBody')?.classList.contains('open'));
    if (!opened) await page.locator('#generatorChevron').click();
    await expect(page.locator('#generatorBody')).toHaveClass(/open/);

    const { scrollW, clientW } = await page.evaluate(() => ({
        scrollW: document.documentElement.scrollWidth,
        clientW: document.documentElement.clientWidth,
    }));
    expect(scrollW, `page scrollWidth ${scrollW}px vs viewport ${clientW}px`).toBeLessThanOrEqual(clientW + 1);
});

// ── LINKS SOFT DELETE (v19.41) ────────────────────────────────────────────
// The rules are unit-tested in link-designer-deletion.test.mjs; what only a real browser can prove is the
// WIRING — that the ✕ writes a soft delete rather than destroying the document, and that Restore
// puts the design back.
//
// The assertion that carries the weight is on the WRITE, not the UI. A hard delete and a soft
// delete BOTH remove the chip from the picker, so "the chip is gone" passes just as happily
// against the implementation this replaced. The payload is the only place the two differ.
async function openLinksWithDesigns(page) {
    await page.setViewportSize({ width: 1024, height: 900 });
    await seedSession(page, 'G. Miller');
    await page.addInitScript(() => {
        localStorage.setItem('myb_links_welcome_seen', '1');
        const w = /** @type {any} */ (window);
        w.__E2E = w.__E2E || {};
        w.__E2E.docs = [
            { id: 'd1', name: 'Design A', patterns: {}, updatedAt: 1_750_000_000_000, updatedBy: 'S. Siexample' },
            { id: 'd2', name: 'Design B', patterns: {}, updatedAt: 1_750_000_000_000, updatedBy: 'S. Siexample' },
        ];
    });
    await page.goto('/link-designer.html');
    await expect(designOptions(page)).toHaveCount(2);
}

/**
 * The demand overlay (v19.56). The RULES are unit-tested in link-designer-demand.test.mjs; what only a real
 * browser can prove is that the rows reach the DOM and that the boundary finding reaches the prose.
 *
 * The specific thing worth an e2e: the first implementation asked an HOURLY question of a
 * minute-level boundary, so Sunday's 23:25 finish counted the whole 23:00 hour as staffed and the
 * five movements after it vanished. Every unit test passed — one of them was written with a
 * synthetic whole-hour Sunday window. Naming the five here means the panel has to actually say them.
 */
async function openLinksWithDesign(page) {
    await page.setViewportSize({ width: 1280, height: 900 });
    await seedSession(page, 'G. Miller');
    await page.addInitScript((lines) => {
        localStorage.setItem('myb_links_welcome_seen', '1');
        const patterns = /** @type {any} */ ({});
        // `lines` is ROTATING_LINES, handed in: this runs inside the PAGE, where a module import is not available.
        for (let i = 1; i <= lines; i++) {
            patterns[String(i)] = { sun: 'RD', mon: '06:20-14:20', tue: '06:20-14:20',
                wed: '06:20-14:20', thu: '14:00-22:00', fri: 'RD', sat: 'RD' };
        }
        const w = /** @type {any} */ (window);
        w.__E2E = w.__E2E || {};
        w.__E2E.docs = [{ id: 'd1', name: 'Design A', patterns,
            updatedAt: 1_750_000_000_000, updatedBy: 'S. Siexample' }];
    }, ROTATING_LINES);
    await page.goto('/link-designer.html');
    await expect(designOptions(page)).toHaveCount(1);
}

test('links: deleting the design you are editing does not silently bin your unsaved work', async ({ page }) => {
    // RECENTLY DELETED HOLDS THE LAST *SAVED* VERSION (v22.56, external review). Deleting the design
    // you are editing therefore threw away every change since that save, and the dialog said nothing
    // — it described the document, which was accurate and not what the designer was about to lose.
    //
    // Every other path that can lose the working copy already asks: New design, switching design,
    // signing out, leaving the page. Delete was the one that did not, and the only one with no undo.
    await openLinksWithDesigns(page);
    await expect(designOptions(page)).toHaveCount(2);   // so the delete leaves one saved design to count

    // Paint a real shift over a rest day. RD onto RD is deliberately not a change (v19.38), so the
    // brush has to be one the cell does not already hold or the design never goes dirty.
    await page.locator('#brushBar .brush-chip').nth(2).click();
    await page.locator('.shift-cell-btn').first().click();
    await expect(page.locator('#linksSaveBtn')).toBeEnabled();

    await sheetAction(page, 'designDeleteBtn');
    const dialog = page.locator('.dialog-overlay');
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText('unsaved changes');
    await expect(dialog).toContainText('last saved version');
    await expect(dialog.locator('.dialog-btn-confirm')).toHaveText('Save, then delete');

    // Cancelling is safe: the design and the unsaved work both survive.
    await dialog.locator('.dialog-btn-cancel').click();
    await expect(page.locator('.dialog-overlay')).toHaveCount(0);
    await expect(designOptions(page)).toHaveCount(2);
    await expect(page.locator('#linksSaveBtn')).toBeEnabled();          // still dirty

    // Confirming saves first, so what lands in the bin is what was on screen.
    await sheetAction(page, 'designDeleteBtn');
    await clickDialogConfirm(page, '.dialog-overlay .dialog-btn-confirm');
    await expect(designOptions(page)).toHaveCount(1);
    await expect(page.locator('#linksSaveBtn')).toBeDisabled();         // the save happened
});

test('links: duplicating a design with unsaved changes says where they will end up', async ({ page }) => {
    // THE LAST PATH THAT SWITCHED AWAY FROM A DIRTY DESIGN IN SILENCE (v22.62, external review).
    // New design, switching design, signing out and delete all confirm at this moment; duplicate
    // ended with `_activateDesign(d)` — exactly that moment — and said nothing. The designer was
    // moved to the copy while the original quietly went back to its last save.
    //
    // The wording is deliberately NOT the others' "changes will be lost": the copy is taken from
    // the LIVE patterns, so the work is carried into it. Both halves are asserted, because a
    // borrowed sentence here would frighten the reader about the wrong outcome.
    await openLinksWithDesigns(page);
    await page.locator('#brushBar .brush-chip').nth(2).click();
    await page.locator('.shift-cell-btn').first().click();
    await expect(page.locator('#linksSaveBtn')).toBeEnabled();          // dirty

    await sheetAction(page, 'dupDesignBtn');
    const dialog = page.locator('.dialog-overlay');
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText('go into the copy');
    await expect(dialog).toContainText('last save');
    await expect(dialog).not.toContainText('will be lost');

    // Cancelling leaves everything alone — no third design, still dirty, still on the original.
    await dialog.locator('.dialog-btn-cancel').click();
    await expect(page.locator('.dialog-overlay')).toHaveCount(0);
    await expect(designOptions(page)).toHaveCount(2);
    await expect(page.locator('#linksSaveBtn')).toBeEnabled();
});

// A SHORTLISTED PROPOSAL'S NAME is not a design's (links-design-6). The proposals sit in the same picker
// and the same Compare chips, where two of one name cannot be told apart. The import refused one; New,
// Save as…, Save a copy as… and Rename decide through one check, which now asks as well — in any case.
// Since 17 Nov 2026 a proposal is SHOWN without its printed " — Dec 2026", and neither form may be taken.
test('links: a design cannot take a shortlisted proposal\'s name, new or renamed', async ({ page }) => {
    await openLinksWithDesigns(page);
    const open = await activeDesignName(page).textContent();
    const shown = proposalDisplayName(PROPOSALS[0]);
    expect(shown, 'premise: the shown name is not the printed one').not.toBe(PROPOSALS[0].name);
    const taken = shown.toUpperCase();
    const status = page.locator('#linksSaveStatus');
    const refusal = `There is already a shortlisted proposal called “${shown}”`;

    await sheetAction(page, 'newDesignBtn');
    await page.locator('.dialog-overlay .dialog-input').fill(taken);
    await clickDialogConfirm(page, '.dialog-overlay .dialog-btn-confirm');
    await expect(status).toContainText(refusal);
    await expect(designOptions(page), 'no design was made').toHaveCount(2);
    expect(await page.evaluate(() => (/** @type {any} */ (window).__E2E.setWrites || []).filter((/** @type {any} */ w) => w.added).length)).toBe(0);

    await sheetAction(page, 'designRenameMenuBtn');
    await page.locator('.dialog-overlay .dialog-input').fill(PROPOSALS[0].name);   // the printed name, date and all
    await clickDialogConfirm(page, '.dialog-overlay .dialog-btn-confirm');
    await expect(status).toContainText(`There is already a shortlisted proposal called “${PROPOSALS[0].name}”`);
    await expect(activeDesignName(page), 'and the open design keeps its name').toHaveText(String(open));
});

test('links: a saved-set list that failed to load never says the account is empty', async ({ page }) => {
    // THE RULE IS UNIT-TESTED; THIS IS THE WIRING (v22.57, external review). `describeSetList` is
    // pinned in link-designer-target-sets.test.mjs, and a perfect rule still renders nothing if the
    // coordinator never asks it. The defect was `catch { targetSets = []; }`, so a dropped
    // connection rendered the empty-account line — and because these are SHARED, that tells a
    // designer their colleagues' work is gone. It had shipped twice: v21.07 removed one cause and
    // left the failure mode, and v22.56 found the second cause producing the identical sentence.
    await page.setViewportSize({ width: 1024, height: 900 });
    await seedSession(page, 'G. Miller');
    await page.addInitScript(() => {
        localStorage.setItem('myb_links_welcome_seen', '1');
        const w = /** @type {any} */ (window);
        w.__E2E = w.__E2E || {};
        // Fail ONLY the set collection — the designs must still load, or the workspace renders its
        // empty state and the picker under test is never built.
        w.__E2E.failGetDocsByPath = { linkTargetSets: true };
        w.__E2E.docs = [{ id: 'd1', name: 'Design A', patterns: {}, updatedAt: 1_750_000_000_000, updatedBy: 'S. Siexample' }];
    });
    await page.goto('/link-designer.html');
    await page.locator('#generatorToggleHeader').click();

    const picker = page.locator('#genSetSelect');
    await expect(picker).toBeVisible();
    // ASSERTED AGAINST THE MODULE, NOT A SENTENCE (v22.66). This read `toContainText('not been
    // deleted')` and so held one phrasing in place: when the reassurance was corrected — the old
    // one made a claim about the SETS that a failed read cannot make — the wiring test failed for
    // a copy edit that was the point of the change. The property here is that the ERROR branch of
    // `describeSetList` is what reached the DOM; which words it chooses is that module's business,
    // and its own suite's.
    const failed = describeSetList('error', []);
    await expect(picker).not.toContainText(describeSetList('ok', []).placeholder ?? '\u0000');
    await expect(picker).toContainText(failed.placeholder ?? '');
    await expect(page.locator('#genSetHint')).toHaveText(failed.hint ?? '');
    await expect(page.locator('#genSetRetryBtn')).toBeVisible();

    // A list nobody has cannot be acted on.
    await expect(page.locator('#genSetLoadBtn')).toBeDisabled();
    await expect(page.locator('#genSetDeleteBtn')).toBeDisabled();
    // …but Save as new still works: it needs nothing from the list, and on a failed read it is the
    // only way to keep the table on screen.
    await expect(page.locator('#genSetSaveAsBtn')).toBeEnabled();
});

test('links: a first-time designer gets the orientation, and can always get it back', async ({ page }) => {
    // IT HAD STOPPED REACHING ANYBODY (v22.59, external review). The panel carries the three facts a
    // newcomer cannot get from the screen, and it was built as a one-time NOTICE with a 14-day
    // window — `isNoticeExpired` marks a notice seen WITHOUT showing it, so from 16 Aug 2026 a
    // first-ever visitor was flagged and shown nothing. Expiry is right for an announcement and
    // wrong for a mental model, so the two were split.
    //
    // Deliberately UN-seeding `myb_links_welcome_seen`, which every other Link Designer spec sets and
    // `seedSession` has set too since the Playwright 1.63 upgrade: this one is about the designer who
    // has never opened the page. The clear is a later init script, so it runs after the seed.
    await page.setViewportSize({ width: 1024, height: 900 });
    await seedSession(page, 'G. Miller');
    await clearNoticeFlags(page, ['myb_links_welcome_seen']);
    await page.goto('/link-designer.html');

    const panel = page.locator('#linksWelcomeLb');
    await expect(panel).toBeVisible();
    // The facts, each one something a newcomer could otherwise get wrong — what a link IS first, its
    // line count stamped from ROTATING_LINES (Nov 2026).
    await expect(panel).toContainText(`A link is the rota everyone works through in turn: ${ROTATING_LINES} lines, one week each`);
    await expect(panel).toContainText('never the live roster');
    await expect(panel).toContainText('do not pass or fail');
    await expect(panel).toContainText('shared');
    // It is orientation, not news: a "Posted" date invites the reader to decide it is old.
    await expect(panel).not.toContainText('Posted');

    await panel.locator('#linksWelcomeClose').click();
    await expect(panel).not.toBeVisible();

    // …and it is reachable for ever after, which is what stops it being a pop-up nobody can re-open.
    // Driven through the REAL route (v22.83): the way back is a row in the About panel, so the test
    // opens the drawer, taps the brand, and taps the row — the wiring is three hops and each of them
    // has been the thing that broke. It is deliberately not a direct `#linksHowBtn` click: that
    // passed for three releases while the control itself sat in the wrong place.
    await page.locator('#navMenuBtn').click();
    await page.locator('#navPanelBrand').click();
    await expect(page.locator('#iconLightbox')).toBeVisible();
    // The row must be the SAME HEIGHT as the two anchors either side of it (v22.85). It is a <button>
    // among <a>s, and it rendered 2px taller for one release with identical padding, font-size and
    // line-height — the leading glyph was a text character Inter does not carry, and the fallback
    // font's line box is taller. Nothing throws and no axe rule fires; only comparing the boxes sees
    // it. Asserted on the rendered heights so any future glyph, tag or reset change is measured.
    const rowHeights = await page.evaluate(() =>
        [...document.querySelectorAll('#iconLightbox .lightbox-bug-link')]
            .filter(el => !el.hidden)
            .map(el => Math.round(el.getBoundingClientRect().height)));
    expect(rowHeights.length, 'the About panel lists the page rows').toBeGreaterThanOrEqual(2);
    expect(new Set(rowHeights).size, `About rows differ in height: ${rowHeights.join(', ')}px`).toBe(1);
    await page.locator('#linksHowBtn').click();
    // About must CLOSE rather than stack: two open overlays share one Escape, and the buried one
    // gets archived and flagged seen by somebody who never read it.
    await expect(page.locator('#iconLightbox')).not.toBeVisible();
    await expect(panel).toBeVisible();
    await expect(panel).toContainText('never the live roster');
});

test('links: every paint chip is a shift the design actually contains', async ({ page }) => {
    // THE BAR OFFERED EIGHTEEN TIMES AND THE DESIGN CONTAINED NONE OF THEM (v21.14).
    //
    // From v12.09 the chips were built from the ROSTER's shift times, which was right while a new
    // design started from the roster seed. From v21.00 a new design starts from the DESIGNED
    // default instead, and four retunes since then walked the two lists apart one release at a
    // time. Measured at v21.13: 18 chips, 19 times in the design, overlap ZERO — on a bar the card
    // header calls the way to "fill cells quickly", above a grid where not one of its own times
    // could be painted.
    //
    // Nothing failed, because a bar full of plausible-looking chips is indistinguishable from a bar
    // that works — which is why the invariant is asserted as a RELATION between the two rather than
    // as a chip count or a list of times. A future default retune cannot re-open the gap without
    // failing here.
    await openLinksWithDesign(page);
    const r = await page.evaluate(() => {
        const chips = [...document.querySelectorAll('#brushBar .brush-chip')]
            .map(c => /** @type {HTMLElement} */ (c).dataset.shift)
            .filter(s => s && !['__custom__', 'RD', 'SPARE'].includes(s));
        const inDesign = new Set();
        for (const td of document.querySelectorAll('#linksGridBodyRows td')) {
            const t = (td.textContent || '').trim().replace(/\s+/g, '');
            if (/^\d{2}:\d{2}\d{2}:\d{2}$/.test(t)) inDesign.add(t.slice(0, 5) + '-' + t.slice(5));
        }
        return { chips, inDesign: [...inDesign] };
    });
    // Both directions. Chips that paint nothing in the design are the v21.13 defect; times in the
    // design with no chip are the same defect seen from the designer's side — they are the cells
    // you cannot fill from the bar.
    const design = new Set(r.inDesign);
    expect(r.chips.filter(c => !design.has(c)), 'chips painting a shift this design does not use').toEqual([]);
    expect(r.inDesign.filter(t => !r.chips.includes(t)), 'times in the design with no chip to paint them').toEqual([]);
    expect(r.chips.length).toBeGreaterThan(0);
});

// A night duty that reached a design by import was offered on the bar as an "early" chip, one tap
// from painting more of them (whole-app review, Oct 2026). CEAs do not work nights, so the bar never
// offers one — the "both directions" relation above holds for every duty a CEA can work.
test('links: a night duty in a design is never offered as a paint chip', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await seedSession(page, 'G. Miller');
    await page.addInitScript((lines) => {
        localStorage.setItem('myb_links_welcome_seen', '1');
        const patterns = /** @type {any} */ ({});
        for (let i = 1; i <= lines; i++) {
            patterns[String(i)] = { sun: 'RD', mon: '06:20-14:20', tue: '06:20-14:20',
                wed: '06:20-14:20', thu: '14:00-22:00', fri: 'RD', sat: 'RD' };
        }
        patterns['3'].fri = '22:00-06:00';
        const w = /** @type {any} */ (window);
        w.__E2E = w.__E2E || {};
        w.__E2E.docs = [{ id: 'd1', name: 'Design A', patterns, updatedAt: 1_750_000_000_000, updatedBy: 'S. Siexample' }];
    }, ROTATING_LINES);
    await page.goto('/link-designer.html');
    await expect(page.locator('#brushBar .brush-chip').first()).toBeVisible();
    await expect(page.locator('#brushBar .brush-chip[data-shift="06:20-14:20"]'), 'an ordinary duty still has its chip').toHaveCount(1);
    await expect(page.locator('#brushBar .brush-chip[data-shift="22:00-06:00"]')).toHaveCount(0);
});

// A CUSTOM paint time is usually not on the bar (links-app-6): arming it lit nothing, so the next cell
// tapped was PAINTED where the designer meant to open it. And a refused time — no colon, a night start,
// a finish past midnight — closed the prompt exactly as Cancel did (links-app-7), in the paint bar and
// in the cell sheet alike, so a refusal could not be told from a slip.
/** Type `typed` into the open Custom… prompt, press Set, and wait for the prompt to go. */
async function setCustomShift(/** @type {import('@playwright/test').Page} */ page, /** @type {string} */ typed) {
    await page.locator('.dialog-overlay .dialog-input').fill(typed);
    await clickDialogConfirm(page, '.dialog-overlay .dialog-btn-confirm');
    await expect(page.locator('.dialog-overlay')).toHaveCount(0);
}

// TWO TESTS, ONE STANDARD (15 Nov 2026). The paint bar's Custom… and the cell sheet's are two routes to
// the same prompt, and these were one test, which spent 35–58 s of its 60 on the Safari engine in CI:
// four prompts and three sheets, every one waited out by Playwright's "hold still for two frames",
// and on that engine at desktop size every change to the page costs a frame of 300–450 ms (measured,
// 15 Nov 2026 — any text change, anywhere on the page, the live region or not). Split, each half has
// the whole budget, and nothing is checked less: every assertion below is the one test's, word for
// word. The cell-sheet half starts on a fresh page and takes its two silent ways out before the
// refusal, so no brush has to be put down first and the status line never has to be wiped by hand.
test('links: a Custom… time gets its own lit chip, and a refused one says why', async ({ page }) => {
    await seedSession(page, 'G. Miller');
    await page.setViewportSize({ width: 1280, height: 900 });
    await openLinks(page);
    const status = page.locator('#linksSaveStatus');

    await page.locator('#brushBar .brush-chip--custom').click();
    await setCustomShift(page, '05:00-13:00');
    const chip = page.locator('#brushBar .brush-chip[data-shift="05:00-13:00"]');
    await expect(chip, 'armed AND shown armed').toHaveAttribute('aria-pressed', 'true');
    await expect(chip, 'focus is not dropped with the Custom… button the bar replaced').toBeFocused();
    await expect(status).toHaveText('');

    await page.locator('#brushBar .brush-chip--custom').click();
    await setCustomShift(page, '22:00-06:00');
    await expect(status).toContainText('“22:00-06:00” wasn’t used');
    await expect(status).toContainText('04:00 and 20:59');
    await expect(chip, 'a refusal leaves the armed brush as it was').toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('Escape');   // and Escape puts it down
    await expect(chip).toHaveAttribute('aria-pressed', 'false');
});

test('links: the cell sheet\'s Custom… holds the same standard, and Cancel stays silent', async ({ page }) => {
    await seedSession(page, 'G. Miller');
    await page.setViewportSize({ width: 1280, height: 900 });
    await openLinks(page);
    const status = page.locator('#linksSaveStatus');
    const cell = page.locator('tr[data-pos="2"] .shift-cell-btn').first();
    const openCustom = async () => {
        await cell.click();   // no brush is armed, so a tap opens the cell's sheet
        await page.locator('.picker-opt[data-value="__custom__"]').click();
    };

    // The two silent ways out first, while the status line is still empty, so nothing has to be wiped
    // between the steps; the refusal last, whose cell check then covers all three.
    await openCustom();
    await page.locator('.dialog-overlay .dialog-btn-cancel').click();
    await expect(page.locator('.dialog-overlay')).toHaveCount(0);
    await expect(status, 'a cancel explains nothing').toHaveText('');
    await openCustom();
    await setCustomShift(page, '');   // Set with nothing typed — the same as a cancel
    await expect(status, 'an empty Set explains nothing').toHaveText('');
    await openCustom();
    await setCustomShift(page, '1400-2230');
    await expect(status).toContainText('“1400-2230” wasn’t used');
    await expect(cell, 'nothing applied — by the refusal, or by either silent way out before it').toHaveText('RD');
});

test('links: the coverage card carries a demand row per day class, in the same table', async ({ page }) => {
    await openLinksWithDesign(page);

    // One tbody, inside the cover table — not a second table, which would give the comparison two
    // independent horizontal scrolls.
    await expect(page.locator('.cov-heat .cov-demand')).toHaveCount(1);
    await expect(page.locator('.cov-demand .dem-day')).toHaveText([
        /Trains per hour/, 'Mon–Fri', 'Sat', 'Sun',
    ]);

    // It must be PAINTED, not merely present — the v19.55 lesson (a probe read `el.hidden` while
    // the browser rendered the element anyway).
    const box = await page.locator('.cov-demand').boundingBox();
    expect(box.height, 'the demand rows must have real height').toBeGreaterThan(40);
    const filled = await page.locator('.dem-cell.dem-b5').first()
        .evaluate(el => getComputedStyle(el).backgroundColor);
    expect(filled, 'the busiest hour must carry the demand ramp, not the page background')
        .not.toBe('rgba(0, 0, 0, 0)');
});

test('links: the demand note names every movement past the staffed finish, to the minute', async ({ page }) => {
    await openLinksWithDesign(page);
    const note = await page.locator('.dem-note').textContent();

    // The five Sunday movements after the 23:25 finish — settled as a neutral fact (owner, 28 Sep 2026;
    // DECISIONS.md → The new CEA link),
    // and the exact thing an hour-resolution implementation reported as fully covered.
    for (const m of ['Sun 23:27 departs', 'Sun 23:35 arrives', 'Sun 23:45 departs', 'Sun 23:51 arrives', 'Sun 23:54 arrives']) {
        expect(note, `the panel must name ${m}`).toContain(m);
    }
    // Stated, never scored: where the window sits is a business decision.
    expect(note).toContain('not scored');
    // And the provenance travels with the figures. This asserted the literal string
    // "December 2026 timetable (provisional)" until v19.76 — a STATE, not a contract, and it broke
    // the moment the owner confirmed the simplifiers as final. The same mistake had already been
    // made in `link-designer-demand.test.mjs` and fixed there; this second copy was missed.
    //
    // What must hold whatever the status is: the note names the timetable, identifies the exact
    // FILES it was measured from, and says empty-stock moves are left out — so a printed proposal can always be
    // traced back to the data behind it. "(provisional)" is allowed to come and go with the flag.
    expect(note).toContain('December 2026 timetable');
    expect(note, 'the exact source files must be identifiable').toContain('10 of 13');
    expect(note).toContain('empty-stock moves left out');
});

test('links: an hour whose service is not fully staffed is marked on the demand row', async ({ page }) => {
    await openLinksWithDesign(page);
    // 06:04 / 06:11 / 06:16 run before the 06:20 opening, and 23:57 after the 23:55 finish — so the
    // first and last weekday columns are both marked. A whole-hour test sees neither.
    await expect(page.locator('.cov-demand .dem-shut')).toHaveCount(4);
});

test('links: the sticky summary bar carries a live reading of the analysis below', async ({ page }) => {
    // The grid card is ~1,400px tall and the analysis starts ~1,600px below the fold, so before
    // v19.57 the effect of an edit was invisible without scrolling two screens away and back.
    await openLinksWithDesign(page);
    await page.setViewportSize({ width: 1440, height: 900 });

    const chips = page.locator('#linksSummary .sum-chip');
    // FOUR since v20.04 — hours a week joined lines-designed, service-covered and fatigue-factors.
    // The count alone is a weak sentinel (any four chips satisfy it), so the reading this bar exists
    // for is also asserted by CONTENT: the hours chip is the one figure here that appears nowhere
    // else above the fold, and a silent regression that dropped it would leave the count intact if
    // anything else were ever added.
    await expect(chips).toHaveCount(4);
    await expect(page.locator('#linksSummary .sum-chip', { hasText: /a week$/ })).toHaveCount(1);

    // It must be STICKY and PAINTED mid-grid, not merely present — the v19.55 lesson (a probe read
    // `el.hidden` while the browser rendered the element anyway).
    //
    // The scroll offset is DERIVED, not the magic 500 it used to be. Sticky pins only while the
    // card's BOTTOM is still below the viewport bottom, so a hardcoded offset silently stops asking
    // the question the moment the card gets shorter — which is what happened when the rotation went
    // 28 to 22 and the grid lost six rows (measured: card 1144px, so 500 already put its bottom at
    // 750, above the fold, and the bar was correctly unpinned). Landing 100px short of that boundary
    // asks it at whatever length the rotation happens to be.
    const geom = await page.evaluate(() => {
        const box = /** @type {HTMLElement} */ (document.getElementById('linksGridCard'))
            .getBoundingClientRect();
        const top = box.top + window.scrollY;
        const y = Math.round(top + box.height - window.innerHeight - 100);
        window.scrollTo(0, y);
        return { top, height: box.height, y };
    });
    // Two premises, both of which a shorter card could quietly break — and each would leave the
    // assertion below passing or failing for a reason that has nothing to do with stickiness.
    expect(geom.height, 'the card must be taller than the viewport, or sticky has nothing to do')
        .toBeGreaterThan(900);
    expect(geom.y, 'the scroll must land INSIDE the card, not above it').toBeGreaterThan(geom.top);
    const box = await page.locator('#linksSaveRow').boundingBox();
    expect(Math.round(box.y + box.height), 'the bar must sit at the viewport bottom while the grid is on screen')
        .toBe(900);

    // …and it must UPDATE. Painting rest days over worked cells has to move a figure.
    const before = await chips.allTextContents();
    await page.locator('.brush-chip').first().click();          // the RD brush
    // Paint until a figure MOVES, rather than a fixed 40 clicks. Same assertion, and the same worst
    // case, but it stops at the first cell that changes anything — which matters because under
    // WebKit the fixed loop measured 28s against this suite's 30s timeout and duly tipped over on a
    // loaded CI runner. A test spending 93% of its budget on setup is not passing with any margin.
    const cells = page.locator('.shift-cell-btn');
    for (let i = 0; i < 40; i++) {
        await clickInView(cells.nth(i));
        if ((await chips.allTextContents()).join('\u0000') !== before.join('\u0000')) break;
    }
    await expect.poll(() => chips.allTextContents()).not.toEqual(before);
});

// ── A CARD THAT FITS A SHEET MUST NOT STRADDLE TWO (v22.75) ──────────────────────────────────────
//
// Found by generating a real A4 landscape PDF, which is the only way to see it: on screen the page
// is one continuous column and nothing is wrong. The coverage card is 635px against 718px of
// printable height and was breaking anyway — the hour header and the SUNDAY row printed at the foot
// of the grid's sheet with MON–SAT overleaf, so a reader comparing days had Sunday on a different
// piece of paper. The checks card's triage block split between its heading and its own list, landing
// "4 definitions still to confirm" alone at the top of a sheet.
//
// Asserted through the CASCADE under print media rather than by scanning the stylesheet for the
// declaration: the failure this guards is the rule being overridden or dropped, and a source scan
// answers a different question. `emulateMedia` is what makes the print branch reachable at all.
test('links: the coverage card and the triage block are not split across printed sheets', async ({ page }) => {
    await openLinksWithDesign(page);
    await page.emulateMedia({ media: 'print' });
    const got = await page.evaluate(() => {
        const v = sel => { const el = document.querySelector(sel); if (!el) return 'MISSING';
            const c = getComputedStyle(el); return c.breakInside || c.pageBreakInside; };
        return { coverage: v('#coverageCard'), triage: v('.check-triage') };
    });
    expect(got.coverage, 'the coverage heat map may not break between its days').toBe('avoid');
    expect(got.triage, 'the triage heading may not be separated from its own list').toBe('avoid');
    // The grid card deliberately does NOT carry this — it is the sheet the masthead belongs to and
    // the whole rotation has to land on ONE sheet, which a rule that could push it to page 2 works
    // against. Pinned so the print fix above is not "helpfully" widened to it.
    const grid = await page.evaluate(() => {
        const c = getComputedStyle(document.querySelector('#linksGridCard'));
        return c.breakInside || c.pageBreakInside; });
    expect(grid, 'the grid card must stay free to start page 1 at the top').not.toBe('avoid');
    await page.emulateMedia({ media: 'screen' });
});

test('links: the hard limit is its own section, above the advisory factors and never collapsed', async ({ page }) => {
    // 13 consecutive worked days is CHILTERN's roster limit, derived from the post-Clapham Hidden
    // standard (v19.96) — a company limit, not legislation and not a current industry-wide rule —
    // but it is still a HARD limit, so this row is a
    // different kind of statement from the 24 below it. The unit tests prove the RULE; what only a browser can prove is that the
    // separation actually survives into the DOM — that it is not tallied into the fatigue counts, not
    // wearing the advisory amber, and not hidden behind the quiet-rows disclosure when it passes.
    await openLinksWithDesign(page);

    const limitHead = page.locator('.check-section-head:has-text("Company limits")');
    const fatigueHead = page.locator('.check-section-head:has-text("Fatigue factors")');
    await expect(limitHead).toBeVisible();

    // Order: the hard limit comes first.
    const order = await page.evaluate(() => {
        const heads = [...document.querySelectorAll('.check-section-head')].map(h => h.textContent || '');
        return heads.findIndex(t => /Company limits/.test(t)) < heads.findIndex(t => /Fatigue factors/.test(t));
    });
    expect(order, 'the hard-limit section must render above the advisory factors').toBe(true);

    // Its count is its own — "within limits" / "N breached", never folded into "N present · N clear".
    await expect(limitHead.locator('.check-section-meta')).toHaveText(/within limits|breached|not yet assessable/);
    await expect(fatigueHead.locator('.check-section-meta')).toHaveText(/present/);

    // The row is VISIBLE while passing. Every advisory `clear` row is behind the disclosure at this
    // point; a hard-limit check that passes must not be, because the printed sheet goes to the
    // assessing manager and "checked and met" has to be on it.
    const limitRow = page.locator('#checksContent .check-row', { hasText: 'consecutive days worked' });
    await expect(limitRow).toBeVisible();

    // And it must not be wearing the advisory amber — that class is the fatigue half's, and a
    // hard-limit breach has its own red. On the seeded design it passes, so it is green.
    await expect(limitRow).not.toHaveClass(/check-warn-row/);
    await expect(limitRow).toHaveClass(/check-good/);
});

test('links: the fatigue panel collapses its "nothing to report" rows but still counts them', async ({ page }) => {
    await openLinksWithDesign(page);
    const rows = page.locator('#checksContent .check-row:visible');
    const collapsed = await rows.count();

    // The count stays in the always-visible heading — that is what stops the disclosure becoming
    // false assurance. And the two figures must AGREE: they did not at first (the heading said 17
    // while the label said 10, because the night-family rollup sat outside the disclosure).
    // Select the meta by the section it belongs to, never by position. This read `.first()` until
    // v19.80, when the hard-limits section landed above the fatigue one and quietly became "first" —
    // so the assertion compared the disclosure label against a hard-limit summary line and got NaN.
    // The heading counts clear and not applicable APART (whole-app review, Nov 2026: NOT-APPLICABLE
    // is not CLEAR), and the disclosure holds both, so its label is their sum.
    const meta = await page.locator('.check-section-head:has-text("Fatigue factors") .check-section-meta').textContent();
    const clear = Number((meta.match(/(\d+) clear/) || [])[1]);
    const notApplicable = Number((meta.match(/(\d+) not applicable/) || [])[1] ?? 0);
    const label = await page.locator('.check-quiet-label').textContent();
    expect(Number((label.match(/^(\d+)/) || [])[1]),
        'the heading counts and the disclosure label must describe the same set').toBe(clear + notApplicable);

    await page.locator('.check-quiet-summary').click();
    await expect.poll(() => rows.count()).toBeGreaterThan(collapsed);
});

// TODAY'S LINK, FOR COMPARISON (links-app-20). The sentence quotes two ORR factors' thresholds and used
// to TYPE them — "against FF11's 13", "against FF15's 4" — so a moved rule would have gone on being quoted
// at its old figure, beside a row stating the new one. Each figure is now read from that factor's own
// result: this test moves both thresholds in the served link-designer-fatigue.js and reads the sentence. And the
// comparison is measured ONCE. It describes today's roster, a constant for the session, and was measured
// again on every paint for the same answer. It is the one call made at a length other than the design's
// own, so those calls are counted across three edits.
// TODAY'S LINK, ON THE CARD (wiring). Its own thresholds and the measure-once memo are unit-pinned with the fatigue
// factors mocked (link-designer-today.test.mjs), which replaced patching link-designer-fatigue.js on the wire here; what only the page
// shows is that the checks card carries the row, from the real roster, and keeps it through an edit.
test('links: the Design checks card compares with today\'s link, measured on the main cycle', async ({ page }) => {
    await openLinksWithDesign(page);
    const today = page.locator('#checksContent .check-row', { hasText: 'Today\'s link already features' });
    await expect(today).toContainText(/on the main \d+-line cycle — the link a new design would replace\./);
    await expect(today).toContainText(/against FF11's \d+\./);
    await page.locator('#brushBar .brush-chip[data-shift="06:20-14:20"]').click();
    await gridCell(page, 1, 'sun').click();
    await expect(page.locator('#linksSaveBtn')).toBeEnabled();
    await expect(today, 'still there after a repaint').toContainText('against FF15\'s');
});

test('links: printing opens every collapsed disclosure, and closes it again afterwards', async ({ page }) => {
    // CSS cannot do this — Chromium hides a closed <details>'s content via an internal slot no author
    // rule reaches, so a `@media print` override still printed 13 of 24 rows (measured). The printed
    // sheet is what goes to the assessing manager; dropping 17 completed checks from it silently
    // would be the exact false-assurance failure the panel exists to prevent.
    await openLinksWithDesign(page);
    const rows = page.locator('#checksContent .check-row:visible');
    const onScreen = await rows.count();

    await page.evaluate(() => window.dispatchEvent(new Event('beforeprint')));
    await expect.poll(() => rows.count()).toBeGreaterThan(onScreen);

    // Printing must not permanently expand something the designer collapsed on purpose.
    await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
    await expect.poll(() => rows.count()).toBe(onScreen);
});

// THE LINE-ORDER NOTE STATES THE MINIMUM REST FROM THE CONSTANT (links-analysis-14's twin, routed here).
// The note is load-bearing copy — it names the two things no switch turns off — and it TYPED "12 hours".
// Both are 12 today, so the served link-designer-design.js has the minimum moved, and the note must follow it.
test('links: the line-order note states the minimum rest the generator applies, not a typed figure', async ({ page }) => {
    const ANCHOR = 'export const MIN_REST_MINUTES = 12 * 60;';
    await page.route('**/link-designer-design.js', async route => {
        const res = await route.fetch();
        const src = await res.text();
        if (!src.includes(ANCHOR)) throw new Error(`links: link-designer-design.js no longer contains "${ANCHOR}" — re-point the test.`);
        await route.fulfill({ response: res, body: src.replace(ANCHOR, 'export const MIN_REST_MINUTES = 11 * 60;'), contentType: 'text/javascript' });
    });
    await openLinksWithDesign(page);
    await expect(page.locator('.gen-obj-note')).toContainText('no order is used that leaves less than 11 hours between a Saturday finish');
});

// THE DUTIES A COVER WEEK WORKS ARE STATED FROM THE CONSTANT (whole-app check, Nov 2026). KNOWN_LIMITATIONS says
// SPARE_WORKED_DAYS has to move if the cover model ever does, and the page TYPED "4" in its copy — the generator's
// spare-weeks row, the "Most shifts in a row" hint, three rows of the Design checks — which would have stayed.
// The served link-designer-design.js has it moved, and every one of them follows. Moved DOWN: moved up, the shortlisted
// design opened here crosses the contracted-days ceiling, whose row then says something else.
test('links: the duties a cover week works are stated from SPARE_WORKED_DAYS, not typed', async ({ page }) => {
    const ANCHOR = 'export const SPARE_WORKED_DAYS = 4;';
    await page.route('**/link-designer-design.js', async route => {
        const res = await route.fetch();
        const src = await res.text();
        if (!src.includes(ANCHOR)) throw new Error(`links: link-designer-design.js no longer contains "${ANCHOR}" — re-point the test.`);
        await route.fulfill({ response: res, body: src.replace(ANCHOR, 'export const SPARE_WORKED_DAYS = 3;'), contentType: 'text/javascript' });
    });
    await page.setViewportSize({ width: 1280, height: 900 });
    await seedSession(page, 'G. Miller');
    await page.addInitScript((patterns) => {   // a shortlisted design, saved: complete, with whole cover weeks
        localStorage.setItem('myb_links_welcome_seen', '1');
        const w = /** @type {any} */ (window); w.__E2E = w.__E2E || {};
        w.__E2E.docs = [{ id: 'd1', name: 'With cover weeks', patterns, updatedAt: 1750000000000, updatedBy: 'S. Siexample' }];
    }, PROPOSALS[0].patterns);
    await page.goto('/link-designer.html');
    await expect(page.locator('#linksGridBodyRows tr')).toHaveCount(ROTATING_LINES);
    await expect(page.locator('.gen-spare-row .gen-td-note').first()).toHaveText('whole lines marked SP; 3 days worked Mon–\u2060Sat');   // a word joiner keeps Mon–Sat on one line
    await expect(page.locator('#objMaxRun + .gen-obj-text .gen-obj-hint')).toHaveText(
        'Consecutive working days, counted across the line boundary. A cover week counts as up to 4 — 3 duties and its Sunday');
    const checks = page.locator('#checksContent');
    // Each sentence by its own words: three rows open "A cover week is N duties on Monday to Saturday".
    await expect(checks).toContainText('A cover week is 3 duties on Monday to Saturday, which can fall on any of them');   // Longest run
    await expect(checks).toContainText('A cover week is 3 duties on Monday to Saturday, placed by the roster clerk');     // the run limit
    await expect(checks).toContainText('A cover week counts as the 3 duties it works');     // Shift balance
    await expect(checks).toContainText('its 3 duties on Monday to Saturday');               // the 55-hour row
    await expect(checks).toContainText('a cover week counts 3 days');                       // the contracted-days row
});

test('links: every line-order switch OFF leaves the generated order untouched', async ({ page }) => {
    // Re-sorting by an empty objective set would hand back a different design for no stated reason.
    // Since v20.98 the generator refuses targets that cannot pay the contracted week, and the
    // roster seed cannot at this rotation — see seedContractTargets.
    await seedContractTargets(page);
    await page.setViewportSize({ width: 1280, height: 1400 });
    await seedSession(page, 'G. Miller');
    await page.addInitScript(() => {
        localStorage.setItem('myb_links_welcome_seen', '1');
        const w = /** @type {any} */ (window); w.__E2E = w.__E2E || {}; w.__E2E.docs = [];
    });
    await page.goto('/link-designer.html');
    await linksOpened(page);   // was a 600ms sleep (test audit, 7 Nov 2026) — see the helper
    await page.evaluate(() => { document.getElementById('generatorBody')?.classList.add('open'); });
    // Every switch, read from the page's own checkboxes rather than hardcoded — a new objective added without a
    // line here would leave the reorder running and this test asserting "untouched" about a design
    // that had in fact been re-sorted. That is exactly what happened when `variety` arrived.
    const switches = await page.evaluate(() =>
        [...document.querySelectorAll('.gen-objectives input[type="checkbox"]')].map(el => el.id));
    expect(switches.length).toBeGreaterThan(4);
    for (const id of switches) await page.locator('#' + id).uncheck();
    await pressBuild(page);
    await clickDialogConfirm(page);
    await expect(page.locator('#linksSaveStatus')).toContainText('Review and save when ready');
    // …and specifically NOT a before→after report, because nothing was reordered.
    await expect(page.locator('#linksSaveStatus')).not.toContainText('week-to-week');
});

// ── TWO WAYS TO SAY NO (v23.33) ────────────────────────────────────────────────────────────────
// The masthead's own suite pins both rules against a fake DOM. What only a browser answers is the
// WIRING, and in both cases the wiring was the defect: the module could disable the sheet's Rename
// row for a year and never be handed it, and `render` could re-point the select perfectly while
// nothing called it on the path that needed it. Both shipped at v23.30 and both are silent.
test('links: an unsaved design disables Rename in BOTH places it is offered', async ({ page }) => {
    // A design straight out of the generator has no Firestore document yet, so it cannot be
    // renamed — that is the state, and it is where a designer meets this card most often.
    await seedContractTargets(page);
    await page.setViewportSize({ width: 1024, height: 900 });
    await seedSession(page, 'G. Miller');
    await page.addInitScript(() => localStorage.setItem('myb_links_welcome_seen', '1'));
    await page.goto('/link-designer.html');
    await expect(page.locator('#generatorToggleHeader')).toBeVisible();
    await page.locator('#genApplyBtn').click();
    await clickDialogConfirm(page, '.dialog-overlay .dialog-btn-confirm');
    await expect(page.locator('#designStatusLong')).toHaveText(/Not saved/);
    await expect(page.locator('#designRenameBtn')).toBeDisabled();          // the pencil
    await openDesignSheet(page);
    await expect(page.locator('#designRenameMenuBtn')).toBeDisabled();      // and the sheet's row
});

test('links: declining an unsaved-changes switch leaves the picker on the design still open', async ({ page }) => {
    await openLinksWithDesigns(page);
    await switchToDesign(page, 'Design A');
    await expect(activeDesignName(page)).toHaveText('Design A');

    // Make it dirty through the generator, the one route that reliably edits an open design.
    await page.locator('#generatorToggleHeader').click();
    await pressBuild(page);
    await clickDialogConfirm(page, '.dialog-overlay .dialog-btn-confirm');
    await expect(page.locator('#designStatusLong')).toHaveText(/Unsaved/);

    // Pick the other design, then decline the warning.
    await switchToDesign(page, 'Design B');
    const dialog = page.locator('.dialog-overlay').last();
    await expect(dialog).toContainText('unsaved changes');
    await dialog.locator('.dialog-btn-cancel').click();
    await expect(page.locator('.dialog-overlay')).toHaveCount(0);

    // The heading was always right; the SELECT is what pointed at a design nobody opened (v23.33).
    // At v23.35 the select is gone — the picker is a sheet that holds no value — so the assertion
    // moved to the two things a reader can actually see: the face, and which row wears the tick.
    // Re-opening the sheet is the point: a cached selection would show up here and nowhere else.
    await expect(activeDesignName(page)).toHaveText('Design A');
    await openDesignPicker(page);
    const current = page.locator('#designPickList .picker-opt[aria-current="true"]');
    await expect(current).toHaveCount(1);
    await expect(current, 'the picker must name the design that is actually open').toContainText('Design A');
    await page.locator('#designPickerClose').click();
});

// The drawer released this device's push record BEFORE Link Designer asked about unsaved work, so a member
// who chose to stay was still signed in on a device that no longer received their notices. The
// confirm now comes first; the resave throttle is the synchronous first thing a release clears.
test('links: cancelling "Sign out anyway?" keeps the session AND this device\'s push record', async ({ page }) => {
    await openLinksWithDesigns(page);
    await switchToDesign(page, 'Design A');
    await page.evaluate(() => localStorage.setItem('myb_push_resave_at', '12345'));
    await page.locator('#generatorToggleHeader').click();
    await pressBuild(page);
    await clickDialogConfirm(page, '.dialog-overlay .dialog-btn-confirm');
    await expect(page.locator('#designStatusLong')).toHaveText(/Unsaved/);

    await page.locator('#navMenuBtn').click();
    await page.locator('#navSignOutBtn').click();
    const dialog = page.locator('.dialog-overlay').last();
    await expect(dialog).toContainText('If you sign out now they will be lost.');
    await dialog.locator('.dialog-btn-cancel').click();
    await expect(page.locator('.dialog-overlay')).toHaveCount(0);
    await expect(page).toHaveURL(/link-designer\.html/);
    expect(await page.evaluate(() => localStorage.getItem('myb_push_resave_at')),
        'a sign-out the member declined must not have released the push record').toBe('12345');
});

test('links: deleting a design writes a SOFT delete and leaves the document in place', async ({ page }) => {
    await openLinksWithDesigns(page);
    await page.evaluate(() => { /** @type {any} */ (window).__E2E.setWrites = []; });

    // ✕ appears on the ACTIVE chip only.
    await sheetAction(page, 'designDeleteBtn');
    await clickDialogConfirm(page, '.dialog-overlay .dialog-btn-confirm');
    await expect(designOptions(page)).toHaveCount(1);

    const { writes, deletes } = await page.evaluate(() => ({
        writes:  /** @type {any} */ (window).__E2E.setWrites || [],
        deletes: /** @type {any} */ (window).__E2E.deletedPaths || [],
    }));
    const del = writes.find(w => w.data && w.data.deletedAt);
    expect(del, 'the delete must WRITE deletedAt, not destroy the document').toBeTruthy();
    expect(del.data.deletedBy).toBe('G. Miller');
    expect(del.merge, 'a merge write — a replace would push our copy of patterns over the server\'s').toBe(true);
    expect(deletes, 'nothing may be hard-deleted by the ✕ button').toHaveLength(0);

    // …and it is now offered back.
    await openDesignSheet(page);
    await expect(page.locator('#designBinBtn')).toBeVisible();
    await expect(page.locator('#designBinBtn')).toHaveText(/Recently deleted \(1\)/);
});

// STORE RULE 5 (v25.96): a transaction must not read the server ahead of this device's own queued save of
// the same design — it would call the design still live, and the queued save would then bring it back
// without its `deletedAt`. ONLINE, the design's own record is asked first (claim-retry.js → "ONLINE, THE
// RECORDS FIRST", 27 Nov 2026): still queued from this device, the delete waits for the queue (the stub's,
// fixtures.js → waitForPendingWrites); clear, it goes straight on, so another account's leftover write can
// never hold it up. Both halves prove the PAGE hands the store the real check (link-designer-app.js →
// `ownWritesSent: (refs) => whenOwnWritesSentFor(refs)`) and the design's RECORD with it: handed none, the
// records would always read clear, and the first test's delete would land before this device's own save.
for (const ownSaveQueued of [false, true]) {
    test(`links: a delete ${ownSaveQueued ? 'waits when the design has its own save still queued, then goes ahead' : 'whose design has nothing queued asks its record and does not wait'}`, async ({ page }) => {
        await page.addInitScript((queued) => {
            const w = /** @type {any} */ (window);
            w.__E2E = { ...(w.__E2E || {}), queuedWrites: true, pendingIds: queued ? ['d1', 'd2'] : [] };
        }, ownSaveQueued);
        await openLinksWithDesigns(page);
        await page.evaluate(() => { const e = /** @type {any} */ (window).__E2E; e.setWrites = []; e.cacheAsked = []; });
        await sheetAction(page, 'designDeleteBtn');
        await clickDialogConfirm(page, '.dialog-overlay .dialog-btn-confirm');
        if (ownSaveQueued) {
            await expect.poll(() => page.evaluate(() => /** @type {any} */ (window).__E2E.queueWaits || 0),
                { message: 'a design with its own save queued did not wait for it' }).toBeGreaterThan(0);
            expect(await page.evaluate(() => /** @type {any} */ (window).__E2E.setWrites), 'written before this device\'s own save had gone').toEqual([]);
            await page.evaluate(() => /** @type {any} */ (window).__E2E.sendQueuedWrites());
        }
        await expect(designOptions(page)).toHaveCount(1);
        const e2e = await page.evaluate(() => { const e = /** @type {any} */ (window).__E2E; return { asked: e.cacheAsked, waits: e.queueWaits || 0, writes: e.setWrites || [] }; });
        expect(e2e.asked.filter((/** @type {string} */ id) => id === 'd1' || id === 'd2'), 'the wait was not asked about the design being deleted').not.toEqual([]);
        if (!ownSaveQueued) expect(e2e.waits, 'a design with nothing queued waited for the whole queue').toBe(0);
        expect(e2e.writes.find((/** @type {any} */ w) => w.data && w.data.deletedAt), 'the delete').toBeTruthy();
    });
}

// A RENAME OR A DELETE THAT FINDS THE DESIGN ALREADY GONE (links-design-5, and the delete's twin). The
// store now asks, inside its transaction, whether the design is still live; the page says what it found.
// A rename used to say "check your connection and try again", which no retry could answer; a delete
// filed the design in Recently deleted as OURS when a colleague had binned it, or filed a row for a
// design already removed for good. The server's view is `txDocs`: both designs binned, or both gone.
/** @param {import('@playwright/test').Page} page @param {'binned'|'gone'} how */
async function serverAlready(page, how) {
    await page.evaluate((h) => {
        const w = /** @type {any} */ (window);
        w.__E2E.txDocs = h === 'gone' ? []
            : w.__E2E.docs.map((/** @type {any} */ d) => ({ ...d, deletedAt: 1760000000000, deletedBy: 'S. Siexample' }));
        w.__E2E.setWrites = [];
    }, how);
}
/** @param {import('@playwright/test').Page} page */
async function renameOpenDesignTo(page, name) {
    await sheetAction(page, 'designRenameMenuBtn');
    await page.locator('.dialog-overlay .dialog-input').fill(name);
    await clickDialogConfirm(page, '.dialog-overlay .dialog-btn-confirm');
}

test('links: renaming a design a colleague deleted says so, and files it as THEIR delete', async ({ page }) => {
    await openLinksWithDesigns(page);
    const open = String(await activeDesignName(page).textContent());
    await serverAlready(page, 'binned');
    await renameOpenDesignTo(page, 'Renamed');
    const status = page.locator('#linksSaveStatus');
    // Open, it says how to keep the work too, as the same discovery through a list refresh does (shell audit B5).
    await expect(status).toHaveText(`“${open}” was not renamed — S. Siexample deleted it while it was open here. It is in Recently deleted. What is on screen is still here — Save a copy as… keeps it.`);
    await expect(designOptions(page), 'out of the live list').toHaveCount(1);
    await sheetAction(page, 'designBinBtn');
    await expect(page.locator('#designBinList .bin-row')).toHaveCount(1);
    await expect(page.locator('#designBinList .bin-row')).toContainText(open);
    await expect(page.locator('.bin-row-meta').first()).toHaveText(/by S\. Siexample/);
});

test('links: renaming a design removed for good says so, with nothing in the bin', async ({ page }) => {
    await openLinksWithDesigns(page);
    const open = String(await activeDesignName(page).textContent());
    await serverAlready(page, 'gone');
    await renameOpenDesignTo(page, 'Renamed');
    await expect(page.locator('#linksSaveStatus')).toHaveText(`“${open}” was not renamed — it was removed for good while it was open here. What is on screen is still here — Save a copy as… keeps it.`);
    await expect(designOptions(page)).toHaveCount(1);
    await openDesignSheet(page);
    await expect(page.locator('#designBinBtn'), 'no bin row for a design that is gone').toBeHidden();
    expect(await page.evaluate(() => /** @type {any} */ (window).__E2E.setWrites), 'and nothing written').toEqual([]);
});

test('links: deleting a design a colleague already binned files THEIR delete, and says so', async ({ page }) => {
    await openLinksWithDesigns(page);
    const open = String(await activeDesignName(page).textContent());
    await serverAlready(page, 'binned');
    await sheetAction(page, 'designDeleteBtn');
    await clickDialogConfirm(page, '.dialog-overlay .dialog-btn-confirm');
    await expect(page.locator('#linksSaveStatus')).toHaveText(`“${open}” is in Recently deleted — S. Siexample had already deleted it.`);
    expect(await page.evaluate(() => /** @type {any} */ (window).__E2E.setWrites), 'nothing written over their delete').toEqual([]);
    await sheetAction(page, 'designBinBtn');
    await expect(page.locator('#designBinList .bin-row')).toHaveCount(1);
    await expect(page.locator('.bin-row-meta').first(), 'their delete, not one signed as ours').toHaveText(/by S\. Siexample/);
});

test('links: deleting a design already removed for good adds no bin row, and says so', async ({ page }) => {
    await openLinksWithDesigns(page);
    const open = String(await activeDesignName(page).textContent());
    await serverAlready(page, 'gone');
    await sheetAction(page, 'designDeleteBtn');
    await clickDialogConfirm(page, '.dialog-overlay .dialog-btn-confirm');
    await expect(page.locator('#linksSaveStatus')).toHaveText(`“${open}” had already been removed for good.`);
    await expect(designOptions(page)).toHaveCount(1);
    await openDesignSheet(page);
    await expect(page.locator('#designBinBtn'), 'no phantom row').toBeHidden();
});

test('links: a pasted design is checked before it can be saved, and saved as a NEW design', async ({ page }) => {
    // The RULES are unit-tested in link-designer-import.test.mjs. What only a browser answers is the WIRING
    // of the two-step: that Save is unreachable until a check has passed, that a later edit takes it
    // away again, and — the one that matters — that what reaches Firestore is the parsed grid rather
    // than a summary line claiming it was.
    await openLinksWithDesigns(page);
    await page.evaluate(() => { /** @type {any} */ (window).__E2E.setWrites = []; });
    await sheetAction(page, 'importDesignBtn');

    // Save is not offered on an unchecked paste, however good the paste is.
    await expect(page.locator('#linksImportSave')).toBeHidden();
    await page.locator('#linksImportText').fill(
        '1\t14:00-22:00\t11:00-19:30\t11:00-19:30\t11:00-19:30\t11:00-19:30\tRD\t11:00-19:00\t42');
    await expect(page.locator('#linksImportSave')).toBeHidden();

    // A good paste reports what WOULD be written, including the assumption it had to make.
    await page.locator('#linksImportText').fill(
        '1\tNA\t06:20-13:50\tRD\tRD\t06:20-13:50\t06:20-13:50\t06:20-14:20');
    await page.locator('#linksImportCheck').click();
    // The DUTY counts, not the "only 1 of 24 lines" warning — which contains the same phrase, so
    // asserting on the line count alone passed against a build whose summary said only "Ready."
    await expect(page.locator('#linksImportStatus')).toContainText('4 duties');
    await expect(page.locator('#linksImportStatus')).toContainText('NA');
    await expect(page.locator('#linksImportSave')).toBeVisible();

    // A REFUSAL AFTER A PASS TAKES SAVE BACK. Checked in this order deliberately: with a refusal
    // first the button had never been shown, so "it is hidden" passed against a build that never
    // hid it at all.
    await page.locator('#linksImportText').fill('1\tRD\tRD\tRD\tRD\tRD\tRD\tTBC');
    await page.locator('#linksImportCheck').click();
    await expect(page.locator('#linksImportStatus')).toContainText('Row 1, SAT');
    await expect(page.locator('#linksImportSave')).toBeHidden();

    // And reaching the hidden button anyway writes NOTHING. A control that is merely invisible is
    // still in the document, and the last-checked design is the one a stale parse would save.
    await page.locator('#linksImportSave').dispatchEvent('click');
    expect(await page.evaluate(() => (/** @type {any} */ (window).__E2E.setWrites || []).length))
        .toBe(0);

    // EDITING AFTER A CHECK TAKES SAVE AWAY. Without this the reader is shown one design and saves
    // the previous parse — the single outcome the two-step exists to prevent.
    await page.locator('#linksImportText').press('End');
    await page.locator('#linksImportText').type('\t');
    await expect(page.locator('#linksImportSave')).toBeHidden();

    await page.locator('#linksImportText').fill(
        '1\tNA\t06:20-13:50\tRD\tRD\t06:20-13:50\t06:20-13:50\t06:20-14:20');
    await page.locator('#linksImportCheck').click();

    // …BUT EDITING THE NAME DOES NOT (v22.62, external review P2). Nothing about the parse depends
    // on it — `saveImport` reads the field fresh — and this is the COMMON path, because the check
    // pre-fills the name from the paste and the reader then makes it their own. It used to discard
    // the parse and take Save away, and the block above could not see it: it filled the name BEFORE
    // checking, which is the one order in which the bug does not fire.
    await expect(page.locator('#linksImportSave')).toBeVisible();
    await page.locator('#linksImportName').fill('Late links — 2A / 2B');
    await expect(page.locator('#linksImportSave')).toBeVisible();
    await page.locator('#linksImportSave').click();

    // A THIRD design — the import never touches the one that was open.
    await expect(designOptions(page)).toHaveCount(3);
    await expect(activeDesignName(page)).toContainText('Late links');

    const writes = await page.evaluate(() => /** @type {any} */ (window).__E2E.setWrites || []);
    const added = writes.find(w => w.data && w.data.name === 'Late links — 2A / 2B');
    expect(added, 'the import must WRITE a design, not merely report one').toBeTruthy();
    // The parsed grid, not the paste: NA became a rest day and the times were canonicalised.
    expect(added.data.patterns['1']).toEqual({
        sun: 'RD', mon: '06:20-13:50', tue: 'RD', wed: 'RD',
        thu: '06:20-13:50', fri: '06:20-13:50', sat: '06:20-14:20',
    });
});

test('links: a deleted design can be restored from the bin', async ({ page }) => {
    await openLinksWithDesigns(page);
    await sheetAction(page, 'designDeleteBtn');
    await clickDialogConfirm(page, '.dialog-overlay .dialog-btn-confirm');
    await expect(designOptions(page)).toHaveCount(1);

    await page.evaluate(() => { /** @type {any} */ (window).__E2E.setWrites = []; });
    // TELL THE STUB THE SERVER NOW AGREES THE DESIGN IS DELETED (v22.32). The fake applies no
    // writes to its seed, so after the soft delete above its transaction still hands back the
    // ORIGINAL live document — a state production cannot be in, and one the restore now reads
    // correctly as "already restored, write nothing". `txDocs` is the fixture's own mechanism for
    // "what the SERVER says", which is the thing a transaction is there to consult.
    //
    // Without this the test asserts a write that only happened because the harness had lost track
    // of the delete it had just made.
    await page.evaluate(() => {
        const w = /** @type {any} */ (window);
        w.__E2E.txDocs = (w.__E2E.docs || []).map((/** @type {any} */ d) =>
            d.id === 'd1' ? { ...d, deletedAt: { seconds: 1 }, deletedBy: 'G. Miller' } : d);
    });
    await sheetAction(page, 'designBinBtn');
    await expect(page.locator('#designBinList .bin-row')).toHaveCount(1);
    await page.locator('.bin-restore').click();

    await expect(designOptions(page)).toHaveCount(2);
    await expect(page.locator('#designBinList .bin-empty')).toBeVisible();
    // By NAME, not by count: a restore that resurrects an empty document would still make the
    // chip count go back to two.
    await expect(designOptions(page).filter({ hasText: 'Design A' })).toHaveCount(1);
    // And the document must still have been there to restore. Without this the test passes against
    // a HARD delete — the bin list is rendered from memory, so the row and the Restore button both
    // appear either way, and only the absent document tells them apart. (Found by teeth-checking:
    // this case went green against the very implementation being replaced.)
    const hardDeletes = await page.evaluate(() => /** @type {any} */ (window).__E2E.deletedPaths || []);
    expect(hardDeletes, 'a restore is only real if the document was never destroyed').toHaveLength(0);
    const write = await page.evaluate(() =>
        (/** @type {any} */ (window).__E2E.setWrites || []).find(w => w.data && 'deletedAt' in w.data));
    // deleteField() is a sentinel object in the stub; what matters is that the restore CLEARS the
    // field rather than writing another value into it.
    expect(write?.data?.deletedAt?.__stub, 'restore must clear deletedAt with deleteField()').toBe('deleteField');
    expect(write?.data?.deletedBy?.__stub).toBe('deleteField');
});

test('links: the bin button is hidden when nothing has been deleted', async ({ page }) => {
    await openLinksWithDesigns(page);
    await openDesignSheet(page);
    await expect(page.locator('#designBinBtn')).toBeHidden();
});

// AUTOMATIC PERMANENT DELETION IS SUSPENDED (v19.86, external review P2), so this test now pins the
// opposite of what it used to. `isPurgeable` fails closed on an unresolved or FUTURE `deletedAt`,
// but nothing can defend a client-side age check against a device clock running more than 30 days
// FAST: every recent deletion looks expired, the transaction re-checks with the same wrong local
// time and agrees, and a colleague's design is destroyed. The bin exists so a delete is
// recoverable, so a path that can silently empty it early defeats the feature it belongs to.
// Removal is now a deliberate act only. Re-enable expiry on SERVER time, never by restoring the
// call site.
test('links: nothing is purged automatically on load, however old the deletion', async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 900 });
    await seedSession(page, 'G. Miller');
    await page.addInitScript(() => {
        localStorage.setItem('myb_links_welcome_seen', '1');
        const DAY = 86_400_000;
        const w = /** @type {any} */ (window);
        w.__E2E = w.__E2E || {};
        w.__E2E.docs = [
            { id: 'live', name: 'Design A', patterns: {}, updatedAt: Date.now() - DAY, updatedBy: 'S. Siexample' },
            { id: 'old',  name: 'Long gone', patterns: {}, deletedAt: Date.now() - 40 * DAY, deletedBy: 'S. Siexample' },
            { id: 'fresh', name: 'Just binned', patterns: {}, deletedAt: Date.now() - 2 * DAY, deletedBy: 'S. Siexample' },
        ];
    });
    await page.goto('/link-designer.html');
    await expect(designOptions(page)).toHaveCount(1);
    // BOTH deletions survive — the 40-day-old one as much as the 2-day-old one.
    await openDesignSheet(page);
    await expect(page.locator('#designBinBtn')).toHaveText(/Recently deleted \(2\)/);

    // The assertion that matters: load destroyed nothing. It is a negative, so it has to have had
    // the chance to happen — the bin count above is only rendered after the load settles.
    const deletes = await page.evaluate(() => /** @type {any} */ (window).__E2E.deletedPaths || []);
    expect(deletes, 'load must never permanently delete anything').toEqual([]);

    await page.locator('#designBinBtn').click();   // the sheet is already open from the count above
    await expect(page.locator('#designBinList .bin-row')).toHaveCount(2);
    // The AGE is still shown — suspending the purge must not also hide how old a deletion is,
    // because that age is now the only prompt to remove it by hand.
    await expect(page.locator('.bin-row-meta').first()).toHaveText(/Deleted .* by S\. Siexample/);
});

// Same guarantee from the other direction, and it still matters with auto-purge suspended: a stale
// load can show a design as long-deleted that a colleague has since restored. Nothing on load may
// act on that. (The MANUAL "Remove for good" path re-reads inside a transaction for exactly this
// reason — v19.84 — so the two destructive routes are now both closed.)
test('links: a design restored elsewhere survives a load whose snapshot says expired', async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 900 });
    await seedSession(page, 'G. Miller');
    await page.addInitScript(() => {
        localStorage.setItem('myb_links_welcome_seen', '1');
        const DAY = 86_400_000;
        const w = /** @type {any} */ (window);
        w.__E2E = w.__E2E || {};
        // What this device loaded (stale cache): "Shared" was deleted 40 days ago.
        w.__E2E.docs = [
            { id: 'live', name: 'Design A', patterns: {}, updatedAt: Date.now() - DAY, updatedBy: 'S. Siexample' },
            { id: 'shared', name: 'Shared', patterns: {}, deletedAt: Date.now() - 40 * DAY, deletedBy: 'S. Siexample' },
        ];
        // What the server actually holds: M. Roexample restored it — no deletedAt at all.
        w.__E2E.txDocs = [
            { id: 'live', name: 'Design A', patterns: {}, updatedAt: Date.now() - DAY, updatedBy: 'S. Siexample' },
            { id: 'shared', name: 'Shared', patterns: {}, updatedAt: Date.now(), updatedBy: 'M. Roexample' },
        ];
    });
    await page.goto('/link-designer.html');
    await expect(designOptions(page)).toHaveCount(1);
    // The stale row still SHOWS in the bin — this device believes it was deleted, and correcting
    // that belief is a refresh problem, not a reason to destroy anything. Waiting on the button
    // also gives any (suspended) purge the chance to have run before the negative below is read.
    await openDesignSheet(page);
    await expect(page.locator('#designBinBtn')).toHaveText(/Recently deleted \(1\)/);
    const deletes = await page.evaluate(() => /** @type {any} */ (window).__E2E.deletedPaths || []);
    expect(deletes, 'a design the server says is live must never be destroyed by a load').toEqual([]);
});

// Zero live designs with a full bin is the state where restore matters most, and it is an ordinary
// one: the last saved design can be deleted (links-app-23), and Keep only the shortlist empties the
// list on purpose. The bin button lives inside the picker strip, so if that strip is keyed on live
// designs alone the only way back is invisible.
test('links: the bin is still reachable when every design has been deleted', async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 900 });
    await seedSession(page, 'G. Miller');
    await page.addInitScript(() => {
        localStorage.setItem('myb_links_welcome_seen', '1');
        const w = /** @type {any} */ (window);
        w.__E2E = w.__E2E || {};
        w.__E2E.docs = [
            { id: 'gone', name: 'Only design', patterns: {}, deletedAt: Date.now() - 86_400_000, deletedBy: 'S. Siexample' },
        ];
    });
    await page.goto('/link-designer.html');
    await expect(designOptions(page)).toHaveCount(0);
    await openDesignSheet(page);
    await expect(page.locator('#designBinBtn')).toBeVisible();
    await page.locator('#designBinBtn').click();
    await expect(page.locator('.bin-row-name')).toHaveText('Only design');
    await page.locator('.bin-restore').click();
    await expect(activeDesignName(page)).toHaveText('Only design');
});

// THE LAST SAVED DESIGN CAN BE DELETED (links-app-23, the lead's decided default). Its row was greyed
// with no reason given, for a rule whose reason — an empty picker and a "no designs yet" page — no
// longer held: the picker always carries the shortlisted proposals, and Keep only the shortlist empties
// the saved list on purpose. Deleting the last one now does what that does: the first proposal opens.
test('links: the only saved design can be deleted — it goes to the bin and a proposal opens', async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 900 });
    await seedSession(page, 'G. Miller');
    await page.addInitScript(() => {
        localStorage.setItem('myb_links_welcome_seen', '1');
        const w = /** @type {any} */ (window); w.__E2E = w.__E2E || {};
        w.__E2E.docs = [{ id: 'd1', name: 'Only design', patterns: {}, updatedAt: 1_750_000_000_000, updatedBy: 'S. Siexample' }];
    });
    await page.goto('/link-designer.html');
    await expect(designOptions(page)).toHaveCount(1);
    await expect(page.locator('#designDeleteBtn'), 'the row is live').toBeEnabled();
    await sheetAction(page, 'designDeleteBtn');
    await clickDialogConfirm(page, '.dialog-overlay .dialog-btn-confirm');
    await expect(page.locator('#linksSaveStatus')).toHaveText('“Only design” is in Recently deleted. No saved design is left, so a shortlisted proposal is open.');
    await expect(designOptions(page)).toHaveCount(0);
    await expect(activeDesignName(page)).toHaveText(proposalDisplayName(PROPOSALS[0]));
    await expect(page.locator('#designEyebrow')).toHaveText('Shortlisted proposal');
    await sheetAction(page, 'designBinBtn');
    await expect(page.locator('#designBinList .bin-row')).toHaveCount(1);
    await page.locator('.bin-restore').click();
    await expect(designOptions(page), 'and it comes back from the bin').toHaveCount(1);
    await expect(designOptions(page).first()).toContainText('Only design');
});

// Saving a design a colleague deleted while you had it open must NOT put it back. An overwrite
// there would be one designer undoing another's delete without ever being told a delete happened —
// and it would arrive dressed as an ordinary "someone else saved" conflict, whose Replace button
// reads like it only affects content.
test('links: saving a design deleted by someone else offers a fork, and does not resurrect it', async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 900 });
    await seedSession(page, 'G. Miller');
    await page.addInitScript(() => {
        localStorage.setItem('myb_links_welcome_seen', '1');
        const w = /** @type {any} */ (window);
        w.__E2E = w.__E2E || {};
        // Loaded live…
        w.__E2E.docs = [
            { id: 'd1', name: 'Design A', patterns: {}, updatedAt: Date.now() - 60_000, updatedBy: 'S. Siexample' },
            { id: 'd2', name: 'Design B', patterns: {}, updatedAt: Date.now() - 60_000, updatedBy: 'S. Siexample' },
        ];
        // …but by the time we save, M. Roexample has binned the one we are editing.
        w.__E2E.txDocs = [
            { id: 'd1', name: 'Design A', patterns: {}, deletedAt: Date.now(), deletedBy: 'M. Roexample' },
            { id: 'd2', name: 'Design B', patterns: {}, updatedAt: Date.now() - 60_000, updatedBy: 'S. Siexample' },
        ];
    });
    await page.goto('/link-designer.html');
    await expect(designOptions(page)).toHaveCount(2);

    // Edit the active design, then save. A real SHIFT brush, not the RD chip that leads the bar —
    // painting RD onto a rest day is correctly a no-op since v19.38 and would leave Save disabled.
    await page.locator('#brushBar .brush-chip.type-early').first().click();
    await page.locator('tr[data-pos="2"] .shift-cell-btn').nth(1).click();
    await expect(page.locator('#linksSaveBtn')).toBeEnabled();
    await page.evaluate(() => { /** @type {any} */ (window).__E2E.setWrites = []; });
    await page.locator('#linksSaveBtn').click();

    // Named as a deletion, not as a content conflict.
    await expect(page.locator('.dialog-overlay')).toContainText('deleted this design');
    await expect(page.locator('.dialog-overlay')).toContainText('M. Roexample');
    await page.locator('.dialog-overlay .dialog-btn-cancel').click();   // "Not now"

    const writes = await page.evaluate(() => /** @type {any} */ (window).__E2E.setWrites || []);
    expect(writes.filter(w => w.data && w.data.patterns),
        'declining must not write the patterns back over a deleted design').toHaveLength(0);
    await expect(page.locator('#linksSaveStatus')).toContainText('Not saved');
    // …IN THE ERROR'S INK (link audit, 16 Dec 2026): Satin's grey for the line out-ranked the page's `.err` red, so a
    // refused save read as an ordinary note, and the suite was green. The token is resolved on the page, not copied.
    const ink = await page.evaluate(() => {
        const probe = document.createElement('span');
        probe.style.color = 'var(--error-text)';
        document.body.append(probe);
        const want = getComputedStyle(probe).color;
        probe.remove();
        return { want, got: getComputedStyle(/** @type {Element} */ (document.getElementById('linksSaveStatus'))).color };
    });
    expect(ink.got, '"Not saved — …" wears the error ink').toBe(ink.want);
});


// ── Link Designer — behaviour, not just "the page rendered" (v19.38) ────────────────────────
// Until now the only links coverage was auth: does a designer get in, does a non-designer bounce.
// Nothing exercised what the page is FOR — paint a cell, save it, generate a link, compare designs
// — even though the dirty-flag web (beforeunload + capture-phase nav guard + sign-out + logo) and
// the co-edit concurrency guard are the most intricate code in the app. The RULES now live in
// link-designer-design.js / link-designer-concurrency.js and are unit-tested; these cover the WIRING.
async function openLinks(page) {
    await page.addInitScript(() => {
        // Suppress the first-visit notice. This helper did NOT do this until v19.51, and the suite
        // passed anyway — because the notice it needed to suppress had been EXPIRED since Jul 2026
        // and never opened. Posting a live one broke ten tests at once. Note which ten: every test
        // that CLICKS something. "a designer sees every line" kept passing with a modal over the
        // page, because text is readable behind an overlay — the same assert-text-vs-drive-the-UI
        // split that has hidden three separate defects this release. Seed it HERE, once, rather
        // than in each test.
        localStorage.setItem('myb_links_welcome_seen', '1');
        /** @type {any} */ (window).__E2E = /** @type {any} */ (window).__E2E || {};
        /** @type {any} */ (window).__E2E.docs = [{
            id: 'd1', name: 'Option A', updatedBy: 'S. Siexample',
            // TWO distinct times, one early and one late (v21.14). It was a single Monday early,
            // and that was enough only while the paint bar was built from the ROSTER — since it is
            // built from the DESIGN, a one-time design correctly gets a one-chip bar, and the
            // rapid-tapping test needs two chips to alternate between (repainting the same value
            // short-circuits, so a single chip would measure nothing).
            patterns: { '1': { sun: 'RD', mon: '06:20-14:20', tue: '14:00-22:00', wed: 'RD', thu: 'RD', fri: 'RD', sat: 'RD' } },
        }];
    });
    await page.goto('/link-designer.html');
    await expect(page.locator('#linksGridBodyRows tr')).toHaveCount(ROTATING_LINES);
}

test('links: a designer sees every rotating line and the saved design', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 900 });
    await seedSession(page, 'G. Miller');
    await openLinks(page);
    // Line 1 Monday carries the seeded shift; the rest of the rotation is undesigned.
    await expect(page.locator('tr[data-pos="1"] .shift-cell-btn').nth(1)).toContainText('06:20');
    await expect(page.locator('tr.row-unfilled')).toHaveCount(ROTATING_LINES - 1);
});

// PAINT, THEN SAVE — one journey (test audit, 21 Dec 2026: three tests opened the same page for its three steps).
// The RD chip leads the paint bar, so the obvious first move is to paint RD onto a rest day — which changed nothing
// yet armed the whole unsaved-changes apparatus (beforeunload, the "changes will be lost" confirm on every design
// switch and on sign-out): one stray tap and the page believed there was work to lose (fixed v19.38). A real SHIFT
// chip is a change, and Save writes it: asserted on the WRITE, because a save that reported "Saved" and disarmed
// the dirty flag while sending the old grid would pass on the status line and the button alone.
test('links: painting a cell with the value it already has is not a change; a real paint is, and Save writes it', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 900 });
    await seedSession(page, 'G. Miller');
    await openLinks(page);
    const save = page.locator('#linksSaveBtn');
    await expect(save).toBeDisabled();                       // nothing changed yet

    await page.locator('#brushBar .brush-chip.type-rd').first().click();   // the RD brush
    await page.locator('tr[data-pos="2"] .shift-cell-btn').nth(1).click(); // onto an existing RD
    await expect(save, 'RD onto RD is not a change').toBeDisabled();

    const early = page.locator('#brushBar .brush-chip.type-early').first();
    const time = String(await early.getAttribute('data-shift'));
    await early.click();
    await page.locator('tr[data-pos="2"] .shift-cell-btn').nth(1).click();   // line 2, Monday
    await expect(save).toBeEnabled();
    await expect(page.locator('tr[data-pos="2"]')).not.toHaveClass(/row-unfilled/);

    await page.evaluate(() => { /** @type {any} */ (window).__E2E.setWrites = []; });
    await save.click();
    // The status line and the button are the user-visible contract; asserting only one of them
    // would pass on a save that reported success without disarming the dirty flag.
    await expect(page.locator('#linksSaveStatus')).toContainText('Saved');
    await expect(save).toBeDisabled();
    const written = await page.evaluate(() => (/** @type {any} */ (window).__E2E.setWrites || [])
        .filter((/** @type {any} */ w) => String(w.path).startsWith('linkDesigns/') && w.data && w.data.patterns).map((/** @type {any} */ w) => w.data.patterns));
    expect(written, 'one save, carrying the grid').toHaveLength(1);
    expect(written[0]['2']?.mon, 'the painted cell is what was written').toBe(time);
    expect(written[0]['1']?.mon, 'and the line it did not touch is as it was').toBe('06:20-14:20');
});

// A SAVE WHOSE READ-BACK COMES BACK EMPTY STILL MOVES THE MASTHEAD'S TIME (Sep 2026 polish).
// Every queued offline save, and any save whose post-write read fails, returns no server stamp. The
// pill read only the stamp, so it went on saying the PREVIOUS save's date while the save row beside
// it said the new time — two save times on one screen. `recordSave` now records a display-only
// `savedAt` (the server stamp stays the concurrency baseline) and both surfaces read `lastSaveTime`.
// The unit tests pin the rule; this pins the WIRING — that `landed` records it and the header reads it.
test('links: after a save with no server stamp, the masthead and the save row show the same new time', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-07-15T09:00:00Z'));
    await page.setViewportSize({ width: 1280, height: 900 });
    await seedSession(page, 'G. Miller');
    await page.addInitScript((lines) => {
        localStorage.setItem('myb_links_welcome_seen', '1');
        const w = /** @type {any} */ (window);
        w.__E2E = w.__E2E || {};
        w.__E2E.docs = [{
            id: 'd1', name: 'Option A', updatedBy: 'S. Siexample', revision: 1,
            updatedAt: Date.parse('2026-06-24T16:40:00Z'),   // an old save — a different DAY
            // The last line is drawn: a pre-October design drawn only on the old link's lines is binned on load.
            patterns: { '1': { sun: 'RD', mon: '06:20-14:20', tue: '14:00-22:00', wed: 'RD', thu: 'RD', fri: 'RD', sat: 'RD' },
                        [lines]: { sun: 'RD', mon: 'RD', tue: 'RD', wed: '06:20-14:20', thu: 'RD', fri: 'RD', sat: 'RD' } },
        }];
    }, ROTATING_LINES);
    await page.goto('/link-designer.html');
    await expect(page.locator('#linksGridBodyRows tr')).toHaveCount(ROTATING_LINES);
    await expect(page.locator('#designStatusLong')).toHaveText(/^Saved 24 Jun at /);

    // Every single-document read now fails, so the post-save read-back returns no stamp.
    await page.evaluate(() => { /** @type {any} */ (window).__E2E.failGetDoc = true; });
    await page.locator('#brushBar .brush-chip.type-early').first().click();
    await page.locator('tr[data-pos="2"] .shift-cell-btn').nth(1).click();
    await page.locator('#linksSaveBtnTop').click();
    await expect(page.locator('#linksSaveStatus')).toContainText('Saved');

    const pill = page.locator('#designStatusLong');
    await expect(pill, 'the pill must not keep the previous save’s date').toHaveText(/^Saved today at \d\d:\d\d$/);
    const pillTime = (await pill.textContent())?.match(/\d\d:\d\d/)?.[0];
    await expect(page.locator('#linksLastSaved')).toHaveText(`Last saved by G. Miller at ${pillTime}`);
});

test('links: the generator fills every line and names what it replaces', async ({ page }) => {
    // v20.98: the generator refuses targets that cannot pay the contracted week, and the
    // roster seed cannot at this rotation — so a spec that generates brings work with it.
    await seedContractTargets(page);
    await page.setViewportSize({ width: 390, height: 1000 });
    await seedSession(page, 'G. Miller');
    await openLinks(page);

    await page.locator('#generatorToggleHeader').click();
    await page.locator('#genApplyBtn').click();

    // The active design has content, so the confirm must say so rather than the generic wording —
    // Build overwrites every line either way (v19.38).
    const dialog = page.locator('.lb-overlay.visible');
    await expect(dialog).toContainText('Option A');
    await expect(dialog).toContainText(new RegExp(`replaces all ${ROTATING_LINES} lines`, 'i'));
    await dialog.getByRole('button', { name: 'Build', exact: true }).click();

    await expect(page.locator('tr.row-unfilled')).toHaveCount(0);   // every line now designed
    await expect(page.locator('#linksSaveBtn')).toBeEnabled();
    // …and the analysis panels read the built design (link-designer-analysis.js through the getDesign() seam): the heat
    // map and the checks are drawn (test audit, 21 Dec 2026: a smoke test of its own, built the same way, said only this).
    await expect(page.locator('#coverageHeatmap .cov-heat')).toBeVisible();
    await expect(page.locator('#checksContent .check-rows')).toBeVisible();
});

test('links: paint-mode analysis keeps up with rapid tapping', async ({ page }) => {
    // C7 was a SUSPICION — every cell tap re-runs the coverage maths, the hour-by-hour heat map and
    // the design checks, and paint mode is explicitly rapid tapping. Measured rather than assumed:
    // the maths is ~0.3ms in Node, and this puts a number on the DOM half in a real browser. A
    // debounce would add state and a stale-analysis failure mode, so it is only worth it if this
    // budget is actually threatened.
    await page.setViewportSize({ width: 390, height: 900 });
    await seedSession(page, 'G. Miller');
    await openLinks(page);

    // NOTE: no pre-armed brush here. Clicking an already-armed chip DISARMS it, so pre-arming made
    // the loop's first chip click turn painting OFF — the next cell tap then opened the edit
    // dropdown, replacing that button and quietly measuring the wrong thing. The loop arms its own.
    const cells = page.locator('tr[data-pos="3"] .shift-cell-btn');
    const perTap = await page.evaluate(async () => {
        // Alternate two brushes so every tap is a REAL change — since v19.38 repainting the same
        // value short-circuits, which would measure nothing.
        //
        // AND EVERY TAP NOW REACHES A CELL (desktop audit, Nov 2026). An edit used to REPLACE the
        // cell's button, so the buttons held below went dead after their first paint, and 13 of the
        // 20 taps clicked a button no longer in the page: this read ~3ms on seven paints and thirteen
        // nothings. A cell is repainted in place now, so all 20 paint, and the figure is the real one.
        // Best of three rounds: one round is at the mercy of whatever else the machine is running
        // (a second browser worker, measured at 2–3× here), which a device in a designer's hand is not.
        const chips = Array.from(document.querySelectorAll('#brushBar .brush-chip.type-early, #brushBar .brush-chip.type-late'));
        const btns  = Array.from(document.querySelectorAll('tr[data-pos="3"] .shift-cell-btn'));
        const rounds = [];
        for (let round = 0; round < 3; round++) {
            const t0 = performance.now();
            for (let i = 0; i < 20; i++) {
                /** @type {HTMLElement} */ (chips[i % 2]).click();          // re-arm (alternating value)
                /** @type {HTMLElement} */ (btns[i % btns.length]).click(); // paint
            }
            rounds.push((performance.now() - t0) / 20);
        }
        if (!btns.every(b => b.isConnected)) throw new Error('a tap reached a button no longer in the grid');
        return Math.min(...rounds);
    });
    console.log(`[links] paint tap → full re-analysis: ${perTap.toFixed(2)} ms`);
    expect(await cells.count()).toBe(7);
    // One frame is 16.7ms. A tap costing more than that would drop frames while painting.
    expect(perTap, 'a paint tap must stay inside one frame').toBeLessThan(16);
});

test('links: generator targets are remembered per design', async ({ page }) => {
    // The design was saved but the INPUTS that produced it were not — every load re-seeded from the
    // roster, so tuning was lost on reload (v19.38).
    await page.setViewportSize({ width: 390, height: 1000 });
    await seedSession(page, 'G. Miller');
    await openLinks(page);
    await page.locator('#generatorToggleHeader').click();

    // Spare is a count of whole LINES since v19.58 — a spare week is a full week on cover, not a
    // per-day slot, so the three per-day boxes became one.
    const spare = page.locator('#genSpareLines');
    await spare.fill('7');
    await spare.dispatchEvent('input');

    await page.reload();
    await expect(page.locator('#linksGridBodyRows tr')).toHaveCount(ROTATING_LINES);
    await page.locator('#generatorToggleHeader').click();
    await expect(page.locator('#genSpareLines')).toHaveValue('7');
});

// ── The stale remembered table (v21.05) ─────────────────────────────────────────────────────────
// The generator remembers each device's table and used to prefer that memory over the default
// forever. From v19.38 to v21.00 the default WAS the roster seed, so every older device kept
// showing July's table at 29h 53m while a fresh device showed the designed default at 35h 00m —
// which the owner read, reasonably, as "the new set doesn't average 35". A memory the app stored
// on its own is now superseded by content; a memory anybody EDITED is kept, with a note saying
// what it is.
const STALE_SEED_KEY = 'myb_links_gen_unsaved';
/** Exactly what buildRosterTargets() produced (and auto-stored) before v21.00 — July's table. */
const STALE_SEED = {
    slots: [
        { time: '06:20-13:35', weekday: 1, sat: 0, sun: 0 }, { time: '06:20-13:45', weekday: 1, sat: 0, sun: 0 },
        { time: '06:20-14:00', weekday: 0, sat: 1, sun: 0 }, { time: '06:20-14:20', weekday: 2, sat: 0, sun: 0 },
        { time: '06:20-14:50', weekday: 0, sat: 3, sun: 0 }, { time: '07:15-15:45', weekday: 0, sat: 0, sun: 3 },
        { time: '08:00-16:30', weekday: 2, sat: 0, sun: 0 }, { time: '08:30-16:30', weekday: 0, sat: 0, sun: 1 },
        { time: '11:00-19:30', weekday: 1, sat: 0, sun: 0 }, { time: '12:00-20:00', weekday: 0, sat: 1, sun: 0 },
        { time: '13:00-21:00', weekday: 0, sat: 0, sun: 1 }, { time: '13:30-21:00', weekday: 0, sat: 1, sun: 0 },
        { time: '13:30-22:00', weekday: 1, sat: 0, sun: 0 }, { time: '14:00-22:30', weekday: 2, sat: 0, sun: 0 },
        { time: '14:30-22:00', weekday: 0, sat: 2, sun: 0 }, { time: '14:30-23:25', weekday: 0, sat: 0, sun: 3 },
        { time: '14:45-23:55', weekday: 0, sat: 2, sun: 0 }, { time: '15:15-23:55', weekday: 2, sat: 0, sun: 0 },
    ],
    spareLines: 4,
};

async function openLinksWithMemory(page, remembered) {
    await page.setViewportSize({ width: 1280, height: 1200 });
    await seedSession(page, 'G. Miller');
    await page.addInitScript(([key, table]) => {
        localStorage.setItem('myb_links_welcome_seen', '1');
        const w = /** @type {any} */ (window); w.__E2E = w.__E2E || {}; w.__E2E.docs = [];
        localStorage.setItem(key, JSON.stringify(table));
    }, [STALE_SEED_KEY, remembered]);
    await page.goto('/link-designer.html');
    // Was a 700ms sleep (test audit, 7 Nov 2026). The design list's arrival is also what restores
    // the remembered table (`refreshGenTargetsForDesign`), so a check before it reads the default.
    await linksOpened(page);
    await page.evaluate(() => { document.getElementById('generatorBody')?.classList.add('open'); });
}

test('links memory: a device holding an INTERMEDIATE default is retired by its version stamp', async ({ page }) => {
    // The route content comparison cannot cover, and the one the other two designers are on. Their
    // devices hold a default from v21.00–v21.05 — four defaults in as many days, none of them the
    // roster seed and none of them current — so a content check keeps every one of them. The stamp
    // says who wrote it and under which version, which settles it without a list of old tables.
    const stamped = JSON.parse(JSON.stringify(STALE_SEED));
    stamped.source = 'default';
    stamped.ver = '21.02';                       // any version that is not the running one
    await openLinksWithMemory(page, stamped);
    await expect(page.locator('#genHoursValue')).toHaveText('35h 00m average');
    await expect(page.locator('#genMemoryNote')).toBeHidden();
});

test('links memory: a stamped EDIT survives every version, which is the rule\'s one hard limit', async ({ page }) => {
    // The stamp must never become a licence to bin work. A table written under an ancient version
    // is kept for ever if it declares itself edited — that is the whole difference between the two
    // stamps, and it is the assertion that stops the widened rule eating somebody's tuning.
    const edited = JSON.parse(JSON.stringify(STALE_SEED));
    edited.source = 'edited';
    edited.ver = '19.38';
    await openLinksWithMemory(page, edited);
    await expect(page.locator('#genMemoryNote')).toBeVisible();
    await expect(page.locator('#genHoursNote')).toContainText('short in total');
});

test('links memory: a device still holding the OLD auto-seeded table gets the new default', async ({ page }) => {
    // The owner's exact state. Nobody wrote that table — the app stored it on its own — so it is
    // superseded by content, the memory is cleared, and the card reads 35h 00m like a fresh device.
    await openLinksWithMemory(page, STALE_SEED);
    await expect(page.locator('#genHoursValue')).toHaveText('35h 00m average');
    await expect(page.locator('#genHoursNote')).toContainText('on target');
    await expect(page.locator('#genMemoryNote')).toBeHidden();
});

test('links memory: a table somebody EDITED is kept, and the note says what it is', async ({ page }) => {
    // One touched count is the boundary: this is somebody's work, and the supersede rule must
    // never discard it — but a kept memory that differs from the default looks exactly like "the
    // new default is wrong", so the provenance note is what separates the two states.
    const edited = JSON.parse(JSON.stringify(STALE_SEED));
    edited.slots[0].weekday = 3;                                // one deliberate change
    await openLinksWithMemory(page, edited);
    await expect(page.locator('#genHoursNote')).toContainText('short in total');
    await expect(page.locator('#genMemoryNote')).toBeVisible();
    await expect(page.locator('#genMemoryNote')).toContainText('your device remembers');
    // Touching anything makes it the designer's table — the note stands down.
    const first = page.locator('.gen-slot-count').first();
    await first.fill('4');
    await first.dispatchEvent('input');
    await expect(page.locator('#genMemoryNote')).toBeHidden();
});

// A SPARE COUNT THAT LEAVES NO WORKING LINE is refused by name, and only a STORED table can carry one.
// Typing is clamped to the box's max, one line short of the rotation, so the refusal is reached from a
// remembered table (or a saved setup) with every row at 0 — any other count trips the over-capacity
// check first. The comment beside the message said it was "reachable by typing".
test('links memory: a remembered spare count that leaves no working line is refused by name, and typing cannot reach it', async ({ page }) => {
    await openLinksWithMemory(page, { slots: [{ time: '06:20-14:20', weekday: 0, sat: 0, sun: 0 }], spareLines: ROTATING_LINES });
    const error = page.locator('#genError');
    await page.locator('#genApplyBtn').click();
    await expect(error).toContainText(`${ROTATING_LINES} cover weeks leaves no working lines`);

    const box = page.locator('#genSpareLines');
    await box.fill(String(ROTATING_LINES));
    await box.dispatchEvent('input');
    await page.locator('#genApplyBtn').click();
    await expect(error, 'a typed count is clamped short of it').toContainText('Can\'t build the link');
    await expect(error).not.toContainText('leaves no working lines');
});

// THE CONTRACT AND REST REFUSALS, PRESSED (whole-app check, 10 Nov 2026). generateLink's refusals are
// unit-pinned (link-designer-contract.test.mjs, link-designer-design.test.mjs); what only the page shows is the sentence
// each becomes — the size of the gap, and remedies that are OPPOSITES for a shortfall and a surplus, so
// crossing them would tell the designer to make it worse. Until now the only refused press driven in a
// browser was the spare count above and the over-capacity one.
for (const [label, weekday, gap, remedy, notRemedy] of /** @type {Array<[string, number, string, string, string]>} */ ([
    ['short of', 1, 'a week of duty missing across the rotation', 'Add duties, lengthen them, or use more cover weeks',
        'Remove duties'],
    ['over', ROTATING_LINES, 'a week of duty more than the rotation is paid for', 'Remove duties, shorten them, or use fewer cover weeks',
        'Add duties'],
])) {
    test(`links generator: a table ${label} the contracted week is refused, with its own remedy`, async ({ page }) => {
        // One early duty each weekday, on one line or on every line: 8h × 5 = 40h a working line
        // against the 35h contract when every line works it, and far short when one does.
        await openLinksWithMemory(page, { slots: [{ time: '06:20-14:20', weekday, sat: 0, sun: 0 }], spareLines: 0 });
        await page.locator('#genApplyBtn').click();
        const error = page.locator('#genError');
        await expect(error).toContainText(`Can't build the link — These targets average`);
        await expect(error).toContainText(`the contract is ${CONTRACTED_HOURS_PER_WEEK}h`);
        await expect(error).toContainText(gap);
        await expect(error).toContainText(remedy);
        await expect(error, 'the opposite remedy would make it worse').not.toContainText(notRemedy);
        await expect(page.locator('#genStatus'), 'nothing was generated').not.toContainText('Link built');
    });
}

test('links generator: a table no arrangement can give the minimum rest is refused, naming the gap and the minimum', async ({ page }) => {
    await withInventedMember(page, { name: 'M. Roexample', currentWeek: 4 });
    // The default table pays the contract, so the rest gate is the one left to refuse it. The minimum is
    // raised in the served module (the line-order note test's route) until no arrangement of those
    // duties can meet it: an early, then the next day's early, is 16 hours.
    const ANCHOR = 'export const MIN_REST_MINUTES = 12 * 60;';
    await page.route('**/link-designer-design.js', async route => {
        const res = await route.fetch();
        const src = await res.text();
        if (!src.includes(ANCHOR)) throw new Error(`links: link-designer-design.js no longer contains "${ANCHOR}" — re-point the test.`);
        await route.fulfill({ response: res, body: src.replace(ANCHOR, 'export const MIN_REST_MINUTES = 20 * 60;'), contentType: 'text/javascript' });
    });
    await openLinksWithDesign(page);
    await page.evaluate(() => { document.getElementById('generatorBody')?.classList.add('open'); });
    await page.locator('#genApplyBtn').click();
    const error = page.locator('#genError');
    await expect(error).toContainText('Can\'t build the link — one shift would follow another with only');
    await expect(error).toContainText('rest, and the minimum is 20h 00m. No arrangement of these lines fixes it.');
    await expect(error).toContainText('Move a late finish earlier or a following start later.');
    await expect(page.locator('#genStatus'), 'nothing was generated').not.toContainText('Link built');
});

// ── Saved target sets (v21.04) ──────────────────────────────────────────────────────────────────
// The promise under test: others can load and change anyone's set, but overwriting belongs to its
// creator. The RULES enforce that server-side (firestore.rules.test.mjs covers it case for case);
// what only a browser can prove is the wiring — that the picker renders both owners' sets, that
// the Save button reflects whose set is selected, that Load actually reaches the table, and that
// Save-as-new writes a document owned as the signed-in designer.
const TARGET_SET_ROWS = [
    {
        id: 'ts-siexample', name: 'Set A', createdBy: 'S. Siexample', updatedBy: 'S. Siexample',
        spareLines: 9,        // deliberately unlike the default's, so a successful Load is visible
        slots: [
            { time: '06:20-14:20', weekday: 2, sat: 1, sun: 0 },
            { time: '15:15-23:55', weekday: 1, sat: 1, sun: 0 },
        ],
        updatedAt: 1_750_000_000_000,
    },
    {
        id: 'ts-roexample', name: 'Set B', createdBy: 'M. Roexample', updatedBy: 'M. Roexample',
        spareLines: 6,
        slots: [{ time: '07:00-15:20', weekday: 1, sat: 0, sun: 0 }],
        updatedAt: 1_750_000_000_000,
    },
];

// Signed in as M. ROEXAMPLE — a designer who is NOT the admin, deliberately. The first draft signed
// in as G. Miller and asserted Save was disabled on Siexample's set… and it was enabled, correctly:
// G. Miller is the admin, and the admin can overwrite anyone's set (the same break-glass the
// design bin grants). An ownership feature has to be tested from a seat with no override.
async function openLinksWithTargetSets(page) {
    await page.setViewportSize({ width: 1024, height: 1000 });
    // M. Roexample is not a designer on the real list since 9 Nov 2026 (the owner alone), so this seat is given one of its own.
    await withLinksDesigners(page, ['G. Miller', 'M. Roexample']);
    await seedSession(page, 'M. Roexample');
    await page.addInitScript((rows) => {
        localStorage.setItem('myb_links_welcome_seen', '1');
        const w = /** @type {any} */ (window);
        w.__E2E = w.__E2E || {};
        w.__E2E.docsByPath = { linkTargetSets: rows };   // designs read falls back to (unset) docs
    }, TARGET_SET_ROWS);
    await page.goto('/link-designer.html');
    await linksOpened(page);   // was a 700ms sleep (test audit, 7 Nov 2026) — see the helper
    await page.evaluate(() => { document.getElementById('generatorBody')?.classList.add('open'); });
}

test('links sets: pointing at Delete turns its words and its fill red', async ({ page }, info) => {
    // The danger hover was (0,3,0) and the set buttons' own hover (0,4,0), so the general one won the
    // colour: Delete answered a mouse in the other buttons' navy — no warning at all (whole-app check).
    // The words and the FILL, which are what Satin draws: its buttons have no edge, and this once asked
    // for a red edge of no width, which nothing drew and nobody could see (22 Dec 2026).
    test.skip(isTouchProject(info), 'hover is a fine pointer\'s');
    await openLinksWithTargetSets(page);
    await page.locator('#genSetSelect').selectOption('ts-roexample');
    const del = page.locator('#genSetDeleteBtn');
    await expect(del).toBeEnabled();
    await del.hover();
    const paint = await del.evaluate(el => Promise.all(el.getAnimations().map(a => a.finished)).then(() => {
        /** What the browser makes of a colour, written as it writes a computed one. @param {string} value */
        const resolve = (value) => { const i = document.createElement('i'); i.style.color = value; document.body.append(i);
            const c = getComputedStyle(i).color; i.remove(); return c; };
        const cs = getComputedStyle(el);
        // The words in the error TEXT red (css-scale-parity.test.mjs), on the bright red's tint; and an edge of no width.
        return { words: cs.color === resolve('var(--error-text)'),
            fill: cs.backgroundColor === resolve('color-mix(in oklab, var(--error-red) 12%, white)'), edge: cs.borderTopWidth };
    }));
    expect(paint).toEqual({ words: true, fill: true, edge: '0px' });
});

test('links generator: on a phone every first-column label stays put while the counts scroll', async ({ page }, info) => {
    // Below 768px the target table scrolls inside its card, and the first column is sticky so each row
    // stays named. The list named the spare and total rows and missed "Hours a week", added later:
    // scrolled to Sunday, that one label slid away ("urs a week") between two that stayed.
    test.skip(!isTouchProject(info), 'a phone');
    await page.setViewportSize({ width: 390, height: 844 });
    await seedSession(page, 'G. Miller');
    await openLinks(page);
    await page.evaluate(() => { document.getElementById('generatorBody')?.classList.add('open'); });
    const lefts = await page.locator('.gen-slot-table-wrap').evaluate(wrap => {
        wrap.scrollLeft = wrap.scrollWidth;
        const edge = wrap.getBoundingClientRect().left;
        return { scrolled: wrap.scrollLeft > 0,
            labels: ['.gen-th-time', '.gen-spare-row .gen-td-label', '.gen-total-row td:first-child', '.gen-hours-row .gen-td-label']
                .map(s => Math.round(/** @type {Element} */ (wrap.querySelector(s)).getBoundingClientRect().left - edge)) };
    });
    expect(lefts.scrolled, 'the premise: the table scrolls at this width').toBe(true);
    expect(lefts.labels, 'time head, Cover weeks, Lines used, Hours a week — each at the left edge').toEqual([0, 0, 0, 0]);
});

test('links sets: the picker lists every designer\'s sets, and Save follows whose is selected', async ({ page }) => {
    await openLinksWithTargetSets(page);
    // Sorted by name: Set A (Siexample) first, Set B (mine) second — attribution rendered with each.
    await expect(page.locator('#genSetSelect option')).toHaveCount(2);
    await expect(page.locator('#genSetSelect option').nth(0)).toHaveText('Set A — S. Siexample');
    await expect(page.locator('#genSetSelect option').nth(1)).toHaveText('Set B — M. Roexample');

    // Siexample's set: Save disabled, and the hint says whose it is and what to do instead. The
    // disabled button is a courtesy (the rules are the protection) — but a button that LOOKS
    // enabled and then permission-denies would teach designers the feature is broken.
    await page.locator('#genSetSelect').selectOption('ts-siexample');
    await expect(page.locator('#genSetSaveBtn')).toBeDisabled();
    await expect(page.locator('#genSetHint')).toContainText('saved by S. Siexample');
    // …and says whose call it is. The advice about branching arrives when it is relevant — once the
    // set is loaded AND changed — rather than up front, over a table that is not hers yet (v21.08).
    await expect(page.locator('#genSetHint')).toContainText('Only they or the admin can change it');

    // My own: Save offered.
    await page.locator('#genSetSelect').selectOption('ts-roexample');
    await expect(page.locator('#genSetSaveBtn')).toBeEnabled();
    await expect(page.locator('#genSetHint')).toContainText('yours to change');
});

test('links sets: Load copies a colleague\'s set into the working table', async ({ page }) => {
    await openLinksWithTargetSets(page);
    await expect(page.locator('#genSpareLines')).toHaveValue('5');        // the shipped default — five cover weeks
    await page.locator('#genSetSelect').selectOption('ts-siexample');
    await page.locator('#genSetLoadBtn').click();
    await expect(page.locator('#genSpareLines')).toHaveValue('9');        // Siexample's figure arrived
    await expect(page.locator('#genSlotRows tr')).toHaveCount(2);         // and her two rows
    // Loading is a COPY — the set itself is untouched, so nothing was written TO THE COLLECTION.
    // Filtered by path: the page's background analytics writes land in setWrites too, and counting
    // them made this assertion flake by timing (7 on one platform, 0 on the other).
    const writes = await page.evaluate(() => (/** @type {any} */ (window).__E2E.setWrites || [])
        .filter((/** @type {any} */ w) => String(w.path).includes('linkTargetSets')).length);
    expect(writes).toBe(0);
});

test('links sets: Save as new writes a set owned as the signed-in designer', async ({ page }) => {
    await openLinksWithTargetSets(page);
    await page.locator('#genSetSaveAsBtn').click();
    await page.locator('.dialog-input').fill('Weekend trial');
    await clickDialogConfirm(page);
    await expect.poll(() => page.evaluate(() =>
        (/** @type {any} */ (window).__E2E.setWrites || [])
            .filter((/** @type {any} */ w) => w.added && String(w.path).includes('linkTargetSets')).length
    )).toBe(1);
    const written = await page.evaluate(() =>
        (/** @type {any} */ (window).__E2E.setWrites || [])
            .find((/** @type {any} */ w) => w.added && String(w.path).includes('linkTargetSets')).data);
    expect(written.name).toBe('Weekend trial');
    expect(written.createdBy).toBe('M. Roexample');    // ownership pinned to the writer — rules enforce it too
    expect(written.updatedBy).toBe('M. Roexample');
    expect(Array.isArray(written.slots)).toBe(true);
    expect(written.spareLines).toBe(5);             // the untouched default table is what was saved
});

// A SAVE MARKS SAVED WHAT IT SENT (slow-save audit, 14 Dec 2026). The table stays editable while a setup is saving;
// the landing took the table AS IT STOOD THEN as the setup, so an edit made meanwhile read as saved — and Use setup
// replaced it without the "Replace these shift times?" question that guards every other unsaved edit.
test('links sets: an edit made while Save as new is out is still an unsaved change when it lands', async ({ page }) => {
    await openLinksWithTargetSets(page);
    await page.evaluate(() => { /** @type {any} */ (window).__E2E.addDocHold = true; });
    await page.locator('#genSetSaveAsBtn').click();
    await page.locator('.dialog-input').fill('Weekend trial');
    await clickDialogConfirm(page);
    await expect(page.locator('#genSetHint'), 'premise: the save is out').toContainText('Saving');
    await page.locator('#genSpareLines').fill('7');                 // edited meanwhile
    await page.locator('#genSpareLines').dispatchEvent('change');
    await page.evaluate(() => /** @type {any} */ (window).__E2E.releaseAddDoc());
    await expect.poll(() => page.evaluate(() => (/** @type {any} */ (window).__E2E.setWrites || [])
        .filter((/** @type {any} */ w) => w.added && String(w.path).includes('linkTargetSets')).map((/** @type {any} */ w) => w.data.spareLines)))
        .toEqual([5]);                                               // what was sent: the table before the edit
    await expect(page.locator('#genSetHint')).not.toContainText('Saving');
    await expect(page.locator('#genSpareLines')).toHaveValue('7');
    await page.locator('#genSetSelect').selectOption('ts-siexample');
    await page.locator('#genSetLoadBtn').click();
    await expect(page.getByText('Replace these shift times?'), 'the edit was taken as saved, and replaced without asking').toBeVisible();
});

test('links sets: the admin is told the set is somebody else\'s, not that it is theirs', async ({ page }) => {
    // The v21.06 defect, and it needed the ADMIN'S seat to see: `canOverwriteTargetSet` answers
    // "may I write this?", the hint asked it and printed "yours to change. Others can load it but
    // not overwrite it" over a set S. Siexample owns. Both halves wrong, and the second inverted — the
    // one person who CAN overwrite anyone's was being told nobody could overwrite theirs.
    await page.setViewportSize({ width: 1024, height: 1000 });
    await seedSession(page, 'G. Miller');
    await page.addInitScript((rows) => {
        localStorage.setItem('myb_links_welcome_seen', '1');
        const w = /** @type {any} */ (window);
        w.__E2E = w.__E2E || {};
        w.__E2E.docsByPath = { linkTargetSets: rows };
    }, TARGET_SET_ROWS);
    await page.goto('/link-designer.html');
    await linksOpened(page);   // was a 700ms sleep (test audit, 7 Nov 2026) — see the helper
    await page.evaluate(() => { document.getElementById('generatorBody')?.classList.add('open'); });

    await page.locator('#genSetSelect').selectOption('ts-siexample');
    // Still writable — the admin override is real and the button must reflect it.
    await expect(page.locator('#genSetSaveBtn')).toBeEnabled();
    await expect(page.locator('#genSetHint')).toContainText('saved by S. Siexample');
    await expect(page.locator('#genSetHint')).toContainText('as the admin');
    await expect(page.locator('#genSetHint')).not.toContainText('yours to change');
});

test('links generator: the hours row is the generator\'s OWN test, and follows a changed time', async ({ page }) => {
    // TWO defects in one row, both of which left the page stating something untrue about the one
    // question the card exists to answer.
    //
    //   1. The tick passed anything within half an hour, inherited from the Design-checks row where
    //      a tolerance is right. Here it is wrong: `generateLink` refuses on an EQUALITY, so a table
    //      a few minutes out wore a green "on target (35h)" and then met a red refusal.
    //   2. Changing a shift TIME did not recompute the row at all — only a changed COUNT did — so
    //      the figure sat at whatever it said before the edit. Stale, and green.
    await page.setViewportSize({ width: 1024, height: 1200 });
    await seedSession(page, 'G. Miller');
    await openLinks(page);
    await page.evaluate(() => { document.getElementById('generatorBody')?.classList.add('open'); });

    // The shipped default pays the contract exactly, so it starts on target.
    await expect(page.locator('#genHoursValue')).toHaveClass(/gen-hours-ok/);
    await expect(page.locator('#genHoursNote')).toContainText('on target');

    // Lengthen ONE duty and change nothing else. Under the old code this row did not move.
    const before = await page.locator('#genHoursValue').textContent();
    // The first row (a short early) becomes a closer — a real length change on a Mon–Fri row, so
    // the week moves by that difference five times over. Selected BY VALUE: a positional pick could
    // land on a duty of the same length and pass while proving nothing. The value has to be one the
    // CURRENT default proposes, or the option is absent and this fails as a timeout rather than as
    // an assertion (v21.10, when the table was retuned under it).
    await page.locator('#genSlotRows tr').first().locator('.gen-slot-time')
        .selectOption('15:45-23:55');
    await expect.poll(() => page.locator('#genHoursValue').textContent()).not.toBe(before);
    await expect(page.locator('#genHoursValue')).toHaveClass(/gen-hours-off/);
    // And it says what has to reach zero, in the unit that has to reach it.
    await expect(page.locator('#genHoursNote')).toContainText('in total');
    await expect(page.locator('#genHoursNote')).toContainText('Build needs it exact');
});

test('links generator: a zero target recedes, and each day\'s block is separated', async ({ page }) => {
    // Two thirds of the cells in the default table are zeros. At full contrast in identical boxes
    // they compete with the numbers that mean something; dimmed, the shape of the table is legible.
    // Both are presentational, so only a browser can see them — and `is-zero` is toggled live on
    // typing, which is the part a static read of the render would miss.
    await page.setViewportSize({ width: 1024, height: 1200 });
    await seedSession(page, 'G. Miller');
    await openLinks(page);
    await page.evaluate(() => { document.getElementById('generatorBody')?.classList.add('open'); });

    const firstRow = page.locator('#genSlotRows tr').first();
    await expect(firstRow.locator('[data-class="weekday"]')).not.toHaveClass(/is-zero/);
    await expect(firstRow.locator('[data-class="sun"]')).toHaveClass(/is-zero/);

    // Typing a real target restores it immediately — no re-render, so no lost focus.
    await firstRow.locator('[data-class="sun"]').fill('2');
    await expect(firstRow.locator('[data-class="sun"]')).not.toHaveClass(/is-zero/);
    await firstRow.locator('[data-class="sun"]').fill('0');
    await expect(firstRow.locator('[data-class="sun"]')).toHaveClass(/is-zero/);

    // The default table is three blocks since v21.13 — the weekday turns, then Saturday's own, then
    // Sunday's (link-designer-default-targets.js → TABLE) — so it carries exactly two boundaries.
    await expect(page.locator('#genSlotRows tr.gen-slot-newblock')).toHaveCount(2);
});

test('links sets: a set can be deleted, and only by someone allowed to', async ({ page }) => {
    // The verb the feature shipped without (v21.08): `firestore.rules` has allowed the creator or
    // the admin to delete since v21.04, but nothing on the page could ask, so sets could only ever
    // accumulate. Driven as M. ROEXAMPLE — a designer with no override — because a delete button
    // tested from the admin's seat is enabled for everything and proves nothing about the rule.
    await openLinksWithTargetSets(page);
    const del = page.locator('#genSetDeleteBtn');

    await page.locator('#genSetSelect').selectOption('ts-siexample');
    await expect(del).toBeDisabled();                      // Siexample's — not mine to remove

    await page.locator('#genSetSelect').selectOption('ts-roexample');
    await expect(del).toBeEnabled();
    await del.click();
    await clickDialogConfirm(page);

    // It left the collection, and it left the picker — the second is the part a designer sees.
    await expect.poll(() => page.evaluate(() =>
        (/** @type {any} */ (window).__E2E.deletedPaths || [])
            .filter((/** @type {string} */ p) => p.includes('linkTargetSets')).length)).toBe(1);
    await expect(page.locator('#genSetSelect option')).toHaveCount(1);
    await expect(page.locator('#genSetSelect option').nth(0)).toHaveText('Set A — S. Siexample');
});

test('links sets: a set changed while the confirm sat open is not deleted', async ({ page }) => {
    // Consent names a VERSION, in the one Link Designer surface that did not check (external review). The
    // set's other writer is the admin, and a confirm dialog is human think-time: the row the picker
    // is showing can be minutes old. A bare `deleteDoc` removes whatever is there NOW — including an
    // update made in that gap, which the person confirming never saw. There is no bin behind a set.
    await openLinksWithTargetSets(page);
    await page.locator('#genSetSelect').selectOption('ts-roexample');

    // The SERVER moves on while the dialog is open: same set, newer revision.
    await page.evaluate(() => {
        const w = /** @type {any} */ (window);
        w.__E2E.txDocs = (w.__E2E.docsByPath.linkTargetSets || []).map((/** @type {any} */ r) =>
            (r.id === 'ts-roexample' ? { ...r, updatedAt: 1_760_000_000_000, updatedBy: 'G. Miller' } : r));
    });

    await page.locator('#genSetDeleteBtn').click();
    await clickDialogConfirm(page);

    await expect(page.locator('#genSetHint')).toContainText('changed by someone else');
    // The refusal is the assertion: nothing left the collection.
    expect(await page.evaluate(() => (/** @type {any} */ (window).__E2E.deletedPaths || [])
        .filter((/** @type {string} */ p) => p.includes('linkTargetSets')).length)).toBe(0);
});

test('links sets: Load asks before it throws away a table you have changed', async ({ page }) => {
    // Designs have warned on every equivalent act since v16 — switching design, starting a new one,
    // signing out, closing the tab. The target table had no such guard and no undo, so a mis-tap on
    // Load (which sits right beside the dropdown) discarded an afternoon of tuning in silence.
    await openLinksWithTargetSets(page);
    const firstCount = page.locator('#genSlotRows tr').first().locator('[data-class="weekday"]');

    // Untouched table: no question asked — the common case stays one press.
    await page.locator('#genSetSelect').selectOption('ts-siexample');
    await page.locator('#genSetLoadBtn').click();
    await expect(page.locator('#genSlotRows tr')).toHaveCount(2);

    // Now change it, and try to load the other set.
    await firstCount.fill('9');
    await page.locator('#genSetSelect').selectOption('ts-roexample');
    await page.locator('#genSetLoadBtn').click();
    // Scoped by TEXT, not by class: the import lightbox carries a `.dialog-message` of its own, so a
    // bare class selector matches two elements and fails strict mode rather than the assertion.
    await expect(page.getByText('You have changed the table since loading it')).toBeVisible();
    await page.locator('.dialog-btn-cancel').click();
    await expect(firstCount).toHaveValue('9');                    // kept — cancel means cancel
    await expect(page.locator('#genSlotRows tr')).toHaveCount(2);

    // And confirming does replace it. Scoped to the OPEN overlay: a dismissed dialog's node is
    // removed 500ms after close, deliberately, so that it can fade — which means two `Replace`
    // buttons exist for half a second and a bare class selector picks neither.
    await page.locator('#genSetLoadBtn').click();
    await page.locator('.lb-overlay.open .dialog-btn-confirm').click();
    await expect(page.locator('#genSlotRows tr')).toHaveCount(1); // Roexample's single-row set
});

test('links grid: each line carries its own totals, and they follow an edit', async ({ page }) => {
    // The maths is unit-tested (`lineTotals`); what only a browser answers is that the columns are
    // WIRED — that every row got its three cells, that the footer averages are the same figures the
    // rest of the page states, and that painting a cell moves the row it belongs to. That last one
    // is the fiddly path: the edit handler rewrites ONE row rather than re-rendering the tbody, so
    // a mistake there puts one line's hours against another line's cells and nothing looks broken.
    await page.setViewportSize({ width: 1280, height: 1000 });
    await seedSession(page, 'G. Miller');
    await openLinks(page);
    await page.evaluate(() => { document.getElementById('generatorBody')?.classList.add('open'); });
    await page.locator('#genApplyBtn').click();
    // The open design has work on it, so Build ALWAYS asks. Wait for the question, never count it:
    // a count taken before the dialog existed skipped the confirm, the generator never ran, and the
    // reads below measured the old design (WebKit's slower dialog showed it — 48-hour review).
    await expect(page.locator('.dialog-overlay .dialog-btn-confirm')).toBeVisible();
    await clickDialogConfirm(page, '.dialog-overlay .dialog-btn-confirm');
    // The generator's own completion signal, not the row count: the design open before it already
    // had every row, so the count was true BEFORE the generator ran, and the reads below could land
    // on the old design or mid-redraw (48-hour review, Nov 2026 — one intermittent red under load).
    // Its FINISHED line, not the mirror's visibility: since links-app-21 the mirror reads "Building the
    // link…" for a frame before the search runs, and the old design is still on screen in that frame.
    await expect(page.locator('#genStatus')).toContainText('Link built', { timeout: 10_000 });
    await expect(page.locator('#linksGridBodyRows tr')).toHaveCount(ROTATING_LINES);

    // Three cells on every line, no exceptions — the renderer indexes rows by position, so a short
    // list would silently shift every total one line up.
    await expect(page.locator('#linksGridBodyRows .tot-cell')).toHaveCount(ROTATING_LINES * 3);

    const row1 = page.locator('#linksGridBodyRows tr').first();
    const before = await row1.locator('.tot-cell').first().textContent();

    // The footer average must be the SAME figure the summary strip states. Two places computing a
    // design's hours separately is how they end up disagreeing; the footer reads `weeklyHours`,
    // which is what the strip and the Design-checks row already read. Both are re-read on every
    // poll, so the assertion is agreement — never a figure captured at one moment and chased.
    await expect.poll(async () => {
        const avg = String(await page.locator('#linksCoverageFoot .tot-avg-num').first().textContent()).trim();
        return avg !== '' && avg !== '—' && String(await page.locator('#linksSummary').textContent()).includes(avg);
    }, { message: 'the footer average appears in the summary strip' }).toBe(true);

    // Paint a rest day over line 1's Monday: its Mon–Sat total must fall.
    await clickInView(page.locator('#brushBar button', { hasText: 'RD' }).first());
    await clickInView(row1.locator('.shift-cell-btn').nth(1));
    await expect.poll(() => row1.locator('.tot-cell').first().textContent()).not.toBe(before);
});

test('links grid: a cover week with Sunday overtime counts that Sunday in its seven-day total', async ({ page }) => {
    // 48-hour review, Nov 2026. Since v25.03 a cover week's Sunday overtime is real hours on top of
    // its contracted week, and the footer average counts it — but the row printed the contracted week
    // in BOTH hour columns, so a line and the footer beneath it disagreed.
    await page.setViewportSize({ width: 1280, height: 900 });
    await seedSession(page, 'G. Miller');
    await page.addInitScript((lines) => {
        localStorage.setItem('myb_links_welcome_seen', '1');
        const patterns = /** @type {any} */ ({});
        for (let i = 1; i <= lines; i++) {   // ROTATING_LINES, handed in: this runs inside the page
            patterns[String(i)] = { sun: 'RD', mon: '06:20-14:20', tue: '06:20-14:20',
                wed: '06:20-14:20', thu: '14:00-22:00', fri: 'RD', sat: 'RD' };
        }
        patterns['1'] = { sun: '07:15-15:45', mon: 'SPARE', tue: 'SPARE', wed: 'SPARE',
            thu: 'SPARE', fri: 'SPARE', sat: 'SPARE' };
        const w = /** @type {any} */ (window);
        w.__E2E = w.__E2E || {};
        w.__E2E.docs = [{ id: 'd1', name: 'Design A', patterns,
            updatedAt: 1_750_000_000_000, updatedBy: 'S. Siexample' }];
    }, ROTATING_LINES);
    await page.goto('/link-designer.html');
    const cells = page.locator('#linksGridBodyRows tr').first().locator('.tot-cell');
    await expect(cells).toHaveCount(3);
    await expect(cells.nth(0), 'Monday to Saturday: the contracted week').toHaveText('35h 00m');
    await expect(cells.nth(1), 'all seven days: the week plus its 8½-hour Sunday').toHaveText('43h 30m');
    // The explanation is ADDED to the figure, never put in its place (links-app-15): an author's name for
    // a cell replaces its content, so a reason alone hid the total from a screen reader.
    await expect(cells.nth(0)).toHaveAccessibleName('35h 00m. Cover week — counted as the contracted week; it carries no stored times');
    await expect(cells.nth(2)).toHaveAccessibleName('Not known. A cover week does not record which days it works');
});

// Two controls a screen reader met with no name, and a sheet that opened with focus left behind it
// (whole-app fix, Nov 2026). Each number box sits inside its tick box's <label>, which names only its
// FIRST control (links-app-14); the paint bar's label sat on a div with no role, where it names nothing
// (links-app-16); and ··· More asked to focus Save a copy as…, which is disabled on a proposal and on a
// design not yet saved, so focus stayed on the ··· button behind the dialog (links-app-17).
test('links: the line-order boxes and the paint bar are named, and ··· More opens on a row it can use', async ({ page }) => {
    await seedSession(page, 'G. Miller');
    await page.setViewportSize({ width: 1280, height: 900 });
    await openLinks(page);
    await page.locator('#generatorToggleHeader').click();
    await expect(page.locator('#objBlockTarget')).toHaveAccessibleName('Vary the shift type: at most this many weeks in a row');
    await expect(page.locator('#objMaxRunTarget')).toHaveAccessibleName('Most shifts in a row: at most this many days');
    await expect(page.locator('#objLongTarget')).toHaveAccessibleName('Long weekends: at least this many across the rotation');
    await expect(page.getByRole('group', { name: 'Paint mode: select a shift to paint cells' })).toBeVisible();

    // A shortlisted proposal open: Save a copy as… and Rename are disabled, and focus lands on a row it can use.
    await openDesignPicker(page);
    await proposalOptions(page).first().click();
    await expect(page.locator('#designEyebrow')).toHaveText('Shortlisted proposal');
    await page.locator('#designMoreBtn').focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('#designMoreLb.visible')).toBeVisible();
    await expect(page.locator('#dupDesignBtn')).toBeDisabled();
    const focused = page.locator('#designMoreContent .dm-menu-btn:focus');
    await expect(focused, 'focus is on a row of the sheet, not behind it').toHaveCount(1);
    await expect(focused).toBeEnabled();
});

// ── THE GRID ON A DESKTOP, BY MOUSE AND BY KEYBOARD (desktop audit, Nov 2026) ────────────────────
// A design with several kinds of cell on every line, so the row under test always carries more than
// one colour. Built here, where ROTATING_LINES can be imported, and handed to the page whole.
const MIXED_DESIGN = (() => {
    /** @type {Record<string, Record<string, string>>} */ const patterns = {};
    const cycle = ['06:20-14:20', '07:00-15:00', '11:00-19:30', '14:00-22:30', 'SPARE', 'RD', 'RD'];
    for (let i = 1; i <= ROTATING_LINES; i++) {
        /** @type {Record<string, string>} */ const row = {};
        ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'].forEach((d, j) => {
            row[d] = (i % 4 === 0 && (j === 0 || j === 6)) ? 'RD' : cycle[(i + j) % cycle.length];
        });
        patterns[String(i)] = row;
    }
    return patterns;
})();

/** MIXED_DESIGN with its spare days rested, so no line's totals are a floor unless a test makes one (a lone spare day
 *  is a duty with no times, a floor — lineTotals). */
const MIXED_NO_SPARE = Object.fromEntries(Object.entries(MIXED_DESIGN)
    .map(([k, row]) => [k, Object.fromEntries(Object.entries(row).map(([d, v]) => [d, v === 'SPARE' ? 'RD' : v]))]));

/** Open Link Designer on MIXED_DESIGN at a desktop size. @param {import('@playwright/test').Page} page */
async function openMixedDesign(page, size = { width: 1366, height: 768 }) {
    await page.setViewportSize(size);
    await seedSession(page, 'G. Miller');
    await page.addInitScript(pats => {
        localStorage.setItem('myb_links_welcome_seen', '1');
        const w = /** @type {any} */ (window); w.__E2E = w.__E2E || {};
        w.__E2E.docs = [{ id: 'd1', name: 'Option A', updatedBy: 'S. Siexample', updatedAt: 1_750_000_000_000, patterns: pats }];
    }, MIXED_DESIGN);
    await page.goto('/link-designer.html');
    await expect(page.locator('#linksGridBodyRows tr')).toHaveCount(ROTATING_LINES);
    await linksOpened(page);
}
/** Scroll line `pos` to the middle of the screen, clear of the sticky bar above and the save row below.
 *  @param {import('@playwright/test').Page} page @param {number} pos */
const centreLine = (page, pos) => page.evaluate(p => {
    const r = /** @type {Element} */ (document.querySelector(`#linksGridBodyRows tr[data-pos="${p}"]`));
    window.scrollBy(0, r.getBoundingClientRect().top - innerHeight / 2);
}, pos);
/** @param {import('@playwright/test').Page} page @param {number} pos @param {string} day */
const gridCell = (page, pos, day) => page.locator(`#linksGridBodyRows .shift-cell-btn[data-pos="${pos}"][data-day="${day}"]`);
/** Which grid cell holds focus, as "line/day" — or the tag of whatever else does. @param {import('@playwright/test').Page} page */
const focusedCell = page => page.evaluate(() => {
    const a = /** @type {HTMLElement|null} */ (document.activeElement);
    return a?.classList.contains('shift-cell-btn') && a.isConnected ? `${a.dataset.pos}/${a.dataset.day}` : String(a?.tagName);
});

test('links grid: the row under the pointer keeps its shift colours, and its ends and the cell are marked', async ({ page }, info) => {
    // Hovering a row turned every cell in it TRANSPARENT to tint the row, so the line you pointed at
    // lost the colours it is read by — and a cell painted with the mouse showed no colour at all until
    // the pointer left it. Only a fine pointer hovers.
    test.skip(isTouchProject(info), 'hover is a fine-pointer surface');
    await openMixedDesign(page);
    const navy = await page.evaluate(() => {
        const i = document.createElement('i'); i.style.color = 'var(--primary-blue)'; document.body.append(i);
        const c = getComputedStyle(i).color; i.remove(); return c;
    });
    const row = page.locator('#linksGridBodyRows tr[data-pos="5"]');
    const read = () => row.evaluate(tr => ({
        fills: [...tr.querySelectorAll('.shift-cell-btn')].map(b => getComputedStyle(b).backgroundColor),
        rings: [...tr.querySelectorAll('.shift-cell-btn')].map(b => getComputedStyle(b).boxShadow),
        num: getComputedStyle(/** @type {Element} */ (tr.querySelector('.pos-num'))).backgroundColor,
        total: getComputedStyle(/** @type {Element} */ (tr.querySelector('.tot-cell'))).backgroundColor,
    }));
    await centreLine(page, 5);
    await page.mouse.move(1, 1);
    const before = await read();
    await gridCell(page, 5, 'mon').hover();
    const during = await read();
    expect(during.fills, 'every cell keeps its own shift colour under the pointer').toEqual(before.fills);
    expect(during.fills.some(f => f === 'rgba(0, 0, 0, 0)'), 'no cell goes transparent').toBe(false);
    // Satin draws every cell as a kind tile with a 1px edge INSIDE it in its kind's colour, so an inset shadow alone
    // proves nothing (the tile's edge once out-ranked the hover ring, and the pointed-at cell was not marked at all):
    // the ring is navy and 2px, and every other cell keeps the edge it had before the pointer came.
    expect(during.rings[1], 'the cell under the pointer wears the navy ring').toBe(`${navy} 0px 0px 0px 2px inset`);
    expect(during.rings.filter((_, i) => i !== 1), 'and only that cell').toEqual(before.rings.filter((_, i) => i !== 1));
    expect(during.rings.some((r, i) => i !== 1 && r.includes(navy)), 'no other cell is ringed in navy').toBe(false);
    expect(during.num, 'the line number marks the row').not.toBe(before.num);
    expect(during.total, 'so do its totals').not.toBe(before.total);

    // Painting with the mouse: the cell shows its NEW colour while the pointer is still on it — the
    // same colour as an identical cell nobody is pointing at.
    await page.locator('#brushBar .brush-chip[data-shift="14:00-22:30"]').click();
    const target = gridCell(page, 5, 'mon');
    await target.click();
    await expect(target).toHaveText(/14:00\s+22:30/);
    const painted = await target.evaluate(b => getComputedStyle(b).backgroundColor);
    const elsewhere = await gridCell(page, 5, 'fri').evaluate(b => getComputedStyle(b).backgroundColor);   // 14:00–22:30 already
    expect(painted, 'a painted cell under the pointer wears its shift colour').toBe(elsewhere);
});

test('links grid: an edit from the keyboard leaves focus on the cell, by either route', async ({ page }) => {
    // Both routes replaced the cell's button with a new one, so focus — on the button Enter had just
    // pressed, or the one the sheet's close had handed it back to — fell to <body>, and the keyboard
    // user was back at the top of the page after every edit. The cell is now repainted in place.
    await openMixedDesign(page);

    // 1. The shift sheet: Enter opens it over the cell, Enter on an option picks.
    const sheetCell = gridCell(page, 12, 'wed');
    await sheetCell.focus();
    await page.keyboard.press('Enter');
    const rd = page.locator('.picker-opt[data-value="RD"]');
    await expect(rd).toBeVisible();
    // The sheet takes focus a frame after it opens (overlay.js); a keyboard user is inside it before
    // they choose, so this waits for that too rather than racing it.
    await expect.poll(() => page.evaluate(() => !!document.activeElement?.closest('.picker-sheet-overlay'))).toBe(true);
    await rd.focus();
    await page.keyboard.press('Enter');
    await expect(sheetCell).toHaveText('RD');
    await expect.poll(() => focusedCell(page), { message: 'focus fell out of the grid after a pick' }).toBe('12/wed');
    // …and a second Enter reaches the same cell: the sheet opens again, for it.
    await page.keyboard.press('Enter');
    await expect(page.locator('.picker-sheet-overlay')).toBeVisible();
    await expect(page.locator('.picker-sheet-overlay')).toContainText('Line 12 · Wed');
    await expect.poll(() => page.evaluate(() => !!document.activeElement?.closest('.picker-sheet-overlay'))).toBe(true);
    await page.keyboard.press('Escape');
    await expect(page.locator('.picker-sheet-overlay')).toBeHidden();
    await expect.poll(() => focusedCell(page)).toBe('12/wed');

    // 2. Paint mode: a chip armed from the keyboard, Enter on a cell paints it.
    await page.locator('#brushBar .brush-chip[data-shift="RD"]').focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('#brushBar .brush-chip[data-shift="RD"]')).toHaveAttribute('aria-pressed', 'true');
    const paintCell = gridCell(page, 1, 'sun');
    await expect(paintCell).not.toHaveText('RD');
    await paintCell.focus();
    await page.keyboard.press('Enter');
    await expect(paintCell).toHaveText('RD');
    expect(await focusedCell(page), 'focus fell out of the grid after a paint').toBe('1/sun');
    // …and Enter still works from there: with the brush put down (Escape), it opens the sheet.
    await page.keyboard.press('Escape');
    await page.keyboard.press('Enter');
    await expect(page.locator('.picker-sheet-overlay')).toContainText('Line 1 · Sun');
});

test('links paint bar: Tab shows which chip has focus, and the ARMED chip still reads differently', async ({ page }, info) => {
    // The chips are the page's primary control, and Tab crossed them with no ring at all (whole-app
    // check, 10 Nov 2026): the base rule gave every chip a transparent outline, for the armed marker
    // to recolour, and that beat the app's focus fallback. The one ringed chip was the ARMED one, so
    // a keyboard user saw a ring that was not where they were, and pressed Enter blind.
    // Satin's armed brush is SOLID AND RINGED (SATIN_DESIGN_LANGUAGE.md §6.11): its kind's colour fills it and a ring of
    // that colour stands 2px outside it. A chip at rest is a tint with a 1px edge INSIDE it, so the armed mark is the
    // ring that is not inset, and the fill that is no longer the tint. The focus ring stays the navy outline.
    test.skip(isTouchProject(info), 'a keyboard');
    await openMixedDesign(page);
    const navy = await page.evaluate(() => {
        const i = document.createElement('i'); i.style.color = 'var(--primary-blue)'; document.body.append(i);
        const c = getComputedStyle(i).color; i.remove(); return c;
    });
    const chips = page.locator('#brushBar .brush-chip');
    /** @param {number} n */
    const look = (n) => chips.nth(n).evaluate(el => Promise.all(el.getAnimations().map(a => a.finished)).then(() => {
        const cs = getComputedStyle(el);
        return { focus: el === document.activeElement && el.matches(':focus-visible'),
            ring: cs.outlineStyle === 'none' ? 'none' : `${cs.outlineWidth} ${cs.outlineColor}`, armed: cs.boxShadow, fill: cs.backgroundColor };
    }));
    /** The armed mark: a spread ring outside the chip (Satin's 2px of white, then 4px of the kind). @param {string} shadow */
    const ringedOutside = (shadow) => shadow.split(/,(?![^(]*\))/).some(layer => !layer.includes('inset') && / 0px 0px 0px 4px/.test(layer));
    const [rest1, rest2] = [await look(1), await look(2)];
    expect(ringedOutside(rest1.armed), 'the premise: a chip at rest wears no armed mark').toBe(false);
    await chips.nth(1).focus();
    await page.keyboard.press('Enter');                       // arm it
    await expect(chips.nth(1)).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('Tab');                         // and move on
    const [armed, focused] = [await look(1), await look(2)];
    expect(focused.focus, 'Tab moved focus to the next chip').toBe(true);
    expect(focused.ring, 'the chip with focus wears the navy ring').toBe(`2px ${navy}`);
    expect(ringedOutside(focused.armed), 'and no armed mark').toBe(false);
    expect(focused.fill, 'nor the armed fill: focus leaves the chip its tint').toBe(rest2.fill);
    expect(armed.ring, 'the armed chip, no longer focused, wears no focus ring').toMatch(/^none$|rgba\(0, 0, 0, 0\)/);
    expect(ringedOutside(armed.armed), 'it keeps its armed mark — a ring outside the chip').toBe(true);
    expect(armed.fill, 'and is filled solid, not tinted').not.toBe(rest1.fill);
    expect(armed.armed, 'the ring in the chip\'s own colour, never the focus ring\'s navy').toContain(armed.fill);
    expect(armed.armed, 'the ring in the chip\'s own colour, never the focus ring\'s navy').not.toContain(navy);
    // Back onto the armed chip: both marks at once, each still its own — the navy outline for focus, the solid fill
    // and its ring for armed.
    await page.keyboard.press('Shift+Tab');
    const both = await look(1);
    expect(both).toMatchObject({ focus: true, ring: `2px ${navy}`, fill: armed.fill });
    expect(ringedOutside(both.armed)).toBe(true);
    // …and neither hides the other (owner, 15 Dec 2026): the armed ring reaches 4px out, and the outline at its usual 2px
    // lay exactly on the kind's colour. It starts beyond the ring now, and ends before the next chip begins.
    const room = await chips.nth(1).evaluate(el => {
        const cs = getComputedStyle(el);
        const next = /** @type {Element} */ (el.nextElementSibling);
        return { offset: parseFloat(cs.outlineOffset), width: parseFloat(cs.outlineWidth),
                 gap: next.getBoundingClientRect().left - el.getBoundingClientRect().right };
    });
    expect(room.offset, 'the outline starts beyond the armed ring (4px out), so the ring is seen').toBeGreaterThanOrEqual(4);
    expect(room.offset + room.width, `the outline ends before the next chip, ${room.gap}px away`).toBeLessThanOrEqual(room.gap);
});

test('links grid: the three totals columns are set apart from Saturday by a heavier rule', async ({ page }) => {
    // The stylesheet promised "a heavier rule and a sunken fill" and drew only the fill: the rule's
    // selector was `:first-of-type`, which counts elements, so it asked for the line number's cell.
    // Satin draws the cells as tiles 3px apart with no rules between them (SATIN_DESIGN_LANGUAGE.md §6.11), so the
    // gap is what parts the other columns, and the first totals cell's 2px rule is the only line drawn in the row.
    await openMixedDesign(page);
    const edges = await page.evaluate(() => {
        const left = (/** @type {Element|null} */ el) => (el ? getComputedStyle(el).borderLeftWidth : 'missing');
        const row = (/** @type {string} */ sel) => [...document.querySelectorAll(sel)].map(left);
        return {
            head: row('#linksGridTable thead th.col-total'),
            body: row('#linksGridBodyRows tr:nth-child(3) td.tot-cell'),
            foot: row('#linksCoverageFoot td.tot-cell'),
            saturday: left(document.querySelector('#linksGridTable thead th:nth-child(8)')),
        };
    });
    for (const where of ['head', 'body', 'foot']) {
        expect(edges[where], `${where}: the first totals cell carries the heavier rule, the other two do not`).toEqual(['2px', '0px', '0px']);
    }
    expect(edges.saturday, 'the day columns are parted by the gap, not a rule').toBe('0px');
});

test('links: with reduced motion the "Saving…" dot holds still', async ({ page }) => {
    // The dot pulses for as long as a save is in flight — for ever, if the write cannot finish — and
    // it was the one loop on the page that "reduce motion" did not stop (shared.css stops the boot
    // spinner, the comparable case). Both settings are driven, so the pulse is seen to exist first.
    await page.setViewportSize({ width: 1280, height: 900 });
    await seedSession(page, 'G. Miller');
    await page.addInitScript(() => {
        localStorage.setItem('myb_links_welcome_seen', '1');
        const w = /** @type {any} */ (window); w.__E2E = w.__E2E || {}; w.__E2E.docs = [];
    });
    // The keyframe animation only: the dot's colour TRANSITION also runs as the state changes.
    const pulses = () => page.locator('#designStatus').evaluate(el => document.getAnimations().filter(a => {
        const fx = /** @type {KeyframeEffect|null} */ (a.effect);
        return a instanceof CSSAnimation && fx?.target === el && fx.pseudoElement === '::before' && a.playState === 'running';
    }).length);
    for (const motion of /** @type {const} */ (['no-preference', 'reduce'])) {
        await page.emulateMedia({ reducedMotion: motion });
        await page.goto('/link-designer.html');
        await page.locator('#linksEmptyProposals').click();
        await proposalOptions(page).filter({ hasText: 'Balanced V6' }).click();
        await page.evaluate(() => { /** @type {any} */ (window).__E2E.addDocHold = true; });
        await page.locator('#linksSaveBtnTop').click();
        await clickDialogConfirm(page, '.dialog-overlay .dialog-btn-confirm');
        await expect(page.locator('#designStatus'), `${motion}: the save is in flight`).toHaveClass(/dm-status--saving/);
        expect(await pulses(), `${motion}: the dot's pulse`).toBe(motion === 'reduce' ? 0 : 1);
        await page.evaluate(() => { const w = /** @type {any} */ (window); w.__E2E.addDocHold = false; w.__E2E.releaseAddDoc?.(); });
    }
});

test('links: the generator\'s boxes and the Import fields wear the app\'s field recipe', async ({ page, browserName }) => {
    // css-tokens.md: every focusable field carries the 4px --focus-ring, inside a modal included, and
    // the thing a member types into wears --field-border and --radius-field. The generator's number
    // boxes and time selects had the outline alone; the Import dialog's two fields had the outline
    // alone, on a 1px hairline under the 16px PANEL corner.
    await openMixedDesign(page);
    const token = await page.evaluate(() => {
        const probe = document.createElement('div');
        probe.style.cssText = 'box-shadow: var(--focus-ring); border: var(--field-border); border-radius: var(--radius-field); outline: var(--focus-outline)';
        document.body.append(probe);
        const cs = getComputedStyle(probe);
        const t = { ring: cs.boxShadow, edge: `${cs.borderTopWidth} ${cs.borderTopStyle} ${cs.borderTopColor}`, corner: cs.borderTopLeftRadius,
                    outline: `${cs.outlineWidth} ${cs.outlineStyle} ${cs.outlineColor}` };
        probe.remove();
        return t;
    });
    const look = (/** @type {string} */ sel) => page.locator(sel).first().evaluate(el => Promise.all(el.getAnimations().map(a => a.finished)).then(() => {
        const cs = getComputedStyle(el);
        return { focus: el.matches(':focus-visible'), ring: cs.boxShadow, outline: `${cs.outlineWidth} ${cs.outlineStyle} ${cs.outlineColor}`,
                 platformSelect: el.tagName === 'SELECT' && cs.appearance !== 'none',
                 edge: `${cs.borderTopWidth} ${cs.borderTopStyle} ${cs.borderTopColor}`, corner: cs.borderTopLeftRadius };
    }));
    await page.evaluate(() => { document.getElementById('generatorBody')?.classList.add('open'); });
    for (const sel of ['.gen-slot-count', '.gen-slot-time']) {
        await page.locator(sel).first().focus();
        const seen = await look(sel);
        expect(seen, `${sel} with focus`).toMatchObject({ focus: true, outline: token.outline });
        // WebKit paints no shadow on a <select> that keeps the platform's face, and on a touch screen the time
        // boxes keep it by decision (link-designer.css, "THE CLOSED FACE IS THE APP'S"): there the outline is the ring.
        if (!(browserName === 'webkit' && seen.platformSelect)) expect(seen.ring, `${sel}'s ring with focus`).toBe(token.ring);
    }
    // The setup buttons beside them are BUTTONS, so a rounded square's corner, never a pill's. They were pills, and
    // before that wore the dialog corner (--radius-xl); css-scale-parity reads chip NAMES, not this, so the computed
    // corner is asserted here. In Satin they are the row's small quiet acts (SATIN_DESIGN_LANGUAGE.md §6.11), which
    // wear the tile's 10px corner (§4.2), as Operations' Reset and Clear do (§6.9); the 12px button corner is the
    // full-size acts'.
    expect(await page.locator('#genSetLoadBtn').evaluate(el => getComputedStyle(el).borderTopLeftRadius),
        'a set button wears the small quiet act\'s corner').toBe('10px');
    await sheetAction(page, 'importDesignBtn');
    await expect(page.locator('#linksImportText')).toBeFocused();   // the dialog opens on the paste box
    await page.locator('#linksImportText').blur();
    for (const sel of ['#linksImportText', '#linksImportName']) {
        expect(await look(sel), `${sel} at rest`).toMatchObject({ edge: token.edge, corner: token.corner });
        await page.locator(sel).focus();
        expect(await look(sel), `${sel} with focus`).toMatchObject({ focus: true, ring: token.ring, corner: token.corner });
    }
});

test('links grid: from 769px the grid stays inside its card, and at 1.3x text nothing is cut off', async ({ page }, info) => {
    // From 768px the wrapper stops scrolling (for the sticky day header), on the word of a measurement
    // taken before the three totals columns existed. Since, "Days worked" and its "over 26 working
    // lines" note held the last column at 96px: the table ran into the card's gutter from 769 to
    // 782px, and at 1.3x text up to 61px past the card's edge, cut off with no scroll to reach it.
    // Satin's 3px gaps between the tiles did it again across the whole band (the column is 720px from 768 to
    // 1023px): 714px in a 688px wrapper, until the day cells' floor came down there (link-designer.css).
    test.skip(isTouchProject(info), 'a tablet-width window');
    await openMixedDesign(page, { width: 769, height: 900 });
    const fit = () => page.evaluate(() => {
        const table = /** @type {Element} */ (document.getElementById('linksGridTable')).getBoundingClientRect();
        const card = /** @type {Element} */ (document.getElementById('linksGridCard'));
        const body = /** @type {Element} */ (card.querySelector('.card-body'));
        const content = body.getBoundingClientRect().right - parseFloat(getComputedStyle(body).paddingRight);
        return { scrolls: getComputedStyle(/** @type {Element} */ (document.getElementById('linksGridWrapper'))).overflowX !== 'visible',
                 intoGutter: Math.round((table.right - content) * 10) / 10, pastCard: Math.round((table.right - card.getBoundingClientRect().right) * 10) / 10 };
    });
    for (const width of [769, 775, 782]) {
        await page.setViewportSize({ width, height: 900 });
        const f = await fit();
        expect(f.scrolls, `the premise at ${width}px: the wrapper does not scroll`).toBe(false);
        expect(f.intoGutter, `${width}px: the table's right edge against the card's content edge`).toBeLessThanOrEqual(0.5);
    }
    // Android's text scaling, which no width query sees: every element's own size × 1.3, read first.
    await page.evaluate(() => {
        const all = /** @type {[HTMLElement, number][]} */ ([...document.querySelectorAll('*')].map(el => [el, parseFloat(getComputedStyle(el).fontSize)]));
        for (const [el, px] of all) if (px) el.style.fontSize = (px * 1.3) + 'px';
    });
    for (const width of [769, 800]) {
        await page.setViewportSize({ width, height: 900 });
        expect((await fit()).pastCard, `${width}px at 1.3x text: the table against the card's clipping edge`).toBeLessThanOrEqual(0.5);
    }
});

test('links grid: a total that is only a floor says so with a "+", not by its colour alone', async ({ page }) => {
    // A line with a duty time nobody could read totals what it CAN read, so its three figures are a
    // floor. That was carried by an orange ink 1.56:1 from the ordinary figure's, and the legend named
    // it by the word "Orange" (WCAG 1.4.1). A "TBC" on line 2's Monday makes that line.
    await page.setViewportSize({ width: 1366, height: 768 });
    await seedSession(page, 'G. Miller');
    await page.addInitScript(pats => {
        localStorage.setItem('myb_links_welcome_seen', '1');
        const w = /** @type {any} */ (window); w.__E2E = w.__E2E || {};
        w.__E2E.docs = [{ id: 'd1', name: 'Option A', updatedBy: 'S. Siexample', updatedAt: 1_750_000_000_000,
            patterns: { ...pats, 2: { ...pats[2], mon: 'TBC' }, 4: { ...pats[4], mon: 'SPARE' } } }];
    }, MIXED_NO_SPARE);
    await page.goto('/link-designer.html');
    await expect(page.locator('#linksGridBodyRows tr')).toHaveCount(ROTATING_LINES);
    // …and a Mon–Sat SPARE on a line that is not a whole cover week (line 4) carries no times either: it was skipped as
    // rest, so the line read as a lighter week with nothing to say why (Nov 2026; its own test until 21 Dec 2026).
    await expect(page.locator('#linksGridBodyRows tr[data-pos="4"] td.tot-cell').first())
        .toHaveAttribute('aria-label', /1 spare day on this line carries no times, so these totals are a floor$/);
    const mark = (/** @type {string} */ sel) => page.locator(sel).evaluateAll(els => els.map(el => getComputedStyle(el, '::after').content));
    const floors = await mark('#linksGridBodyRows td.tot-uncertain');
    expect(floors, 'the premise: lines 2 and 4 carry three floor totals each').toHaveLength(6);
    for (const c of floors) expect(c, 'a floor total carries the +').toMatch(/^"\+"/);
    const plain = await mark('#linksGridBodyRows tr[data-pos="3"] td.tot-cell');
    for (const c of plain) expect(c, 'an ordinary total carries no mark').not.toMatch(/\+/);
    expect((await mark('.tot-legend .lg-uncertain'))[0], 'the legend shows the same mark').toMatch(/^"\+"/);
});

// THE FOOTER'S AVERAGES SAY "(partial)" WHERE THE CHECKS ROW AND THE STRIP DO (Nov 2026, `hoursFigure`): a line with no
// readable time is left out of the average, and the footer stated the bare figure under a grid that showed the line.
test('links grid: the hours averages in the footer say "(partial)" when a whole line has no readable time', async ({ page }) => {
    await page.setViewportSize({ width: 1366, height: 768 });
    await seedSession(page, 'G. Miller');
    await page.addInitScript(pats => {
        localStorage.setItem('myb_links_welcome_seen', '1');
        const w = /** @type {any} */ (window); w.__E2E = w.__E2E || {};
        const tbc = Object.fromEntries(['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'].map(d => [d, 'TBC']));
        w.__E2E.docs = [{ id: 'd1', name: 'Option A', updatedBy: 'S. Siexample', updatedAt: 1_750_000_000_000, patterns: { ...pats, 2: tbc } }];
    }, MIXED_NO_SPARE);
    await page.goto('/link-designer.html');
    const avgs = page.locator('#linksCoverageFoot .tot-avg');
    await expect(avgs).toHaveCount(3);
    // On a line of its own under the figure, so the column keeps its width (the 769px fit test).
    for (const i of [0, 1]) {
        await expect(avgs.nth(i).locator('.tot-avg-num')).toHaveText(/^\d+h \d{2}m$/);
        await expect(avgs.nth(i).locator('.tot-avg-partial')).toHaveText('(partial)');
    }
    await expect(avgs.nth(2).locator('.tot-avg-partial'), 'the days average is not an hours figure').toHaveCount(0);
});

// THE LEGEND'S WORDS NAME WHAT ITS SAMPLE DRAWS (whole-app fix, Nov 2026). The floor sample draws
// "Orange+" — its "+" is the cells' own `::after` — and the words named the orange alone, so the mark a
// reader meets in the grid was the one thing the legend did not explain. The mark is read off the
// sample rather than typed here, so the words and the drawing cannot part again.
test('links grid: the totals legend names the mark its floor sample draws', async ({ page }) => {
    await openWindowDesign(page);
    const legend = await page.locator('.tot-legend').evaluate(el => {
        const sample = /** @type {Element} */ (el.querySelector('.lg-uncertain'));
        const drawn = getComputedStyle(sample, '::after').content;   // `"+" / ""` where alt text is supported
        const range = document.createRange();   // the entry's words: after the sample, up to the next "·"
        range.selectNodeContents(el);
        range.setStartAfter(sample);
        return { mark: /^"([^"]+)"/.exec(drawn)?.[1] ?? '', words: range.toString().split('·')[0] };
    });
    expect(legend.mark, 'premise: the floor sample draws a mark after its word').not.toBe('');
    expect(legend.words, 'the floor entry names the mark its sample draws').toContain(`“${legend.mark}”`);
});

test('links compare: a "Compare with:" name is a thumb-sized target on a phone', async ({ page }, info) => {
    // A 12px label with 4px padding, ~22.5px tall — under the app's 24px floor, beside paint chips and
    // set buttons that carry a 30px one. The tap-target gate loads Link Designer with one design, so compare
    // mode, and these names, never exist when it measures.
    test.skip(!isTouchProject(info), 'a thumb');
    await openMixedDesign(page, { width: 390, height: 844 });
    await page.locator('#designMoreBtn').click();
    await page.getByRole('button', { name: /Compare with/ }).click();
    const names = page.locator('#compareChips .design-chip-name');
    await expect(names.first()).toBeVisible();
    // The BOX, not a walk outward from the centre: nothing widens these with a pseudo-element, and the
    // walk's half-pixel rounding reads the old 23px name as 24 — the reason a 1px probe let it pass.
    const heights = await names.evaluateAll(els => els.map(el => el.getBoundingClientRect().height));
    expect(heights.length, 'the premise: names to measure').toBeGreaterThan(0);
    for (const h of heights) expect(h, 'a name\'s tap target').toBeGreaterThanOrEqual(24);
});

test('links compare: a differing cell\'s outline clears 3:1 against every cell fill', async ({ page }) => {
    // The diff marker was the brand gold, 1.2-1.4:1 against the cells it outlines — the pairing
    // css-tokens.md rules out for a focus ring for the same reason. Five differing Mondays cover the
    // fills a marked cell can have: early, late, spare and rest.
    await page.setViewportSize({ width: 1366, height: 900 });
    await seedSession(page, 'G. Miller');
    await page.addInitScript((lines) => {
        localStorage.setItem('myb_links_welcome_seen', '1');
        const a = ['14:00-22:00', 'SPARE', 'RD', '06:20-14:20', '11:00-19:30'];
        const b = ['06:20-14:20', '14:00-22:00', 'SPARE', 'RD', '07:00-15:00'];
        const mk = (/** @type {string[]} */ mon) => {
            /** @type {Record<string, any>} */ const p = {};
            for (let i = 1; i <= lines; i++) p[String(i)] = { sun: 'RD', mon: mon[(i - 1) % 5], tue: '06:20-14:20', wed: '14:00-22:00', thu: 'SPARE', fri: 'RD', sat: 'RD' };
            return p;
        };
        const w = /** @type {any} */ (window); w.__E2E = w.__E2E || {};
        w.__E2E.docs = [
            { id: 'd1', name: 'Design A', patterns: mk(a), updatedAt: 1_750_000_000_000, updatedBy: 'S. Siexample' },
            { id: 'd2', name: 'Design B', patterns: mk(b), updatedAt: 1_750_000_000_000, updatedBy: 'S. Siexample' },
        ];
    }, ROTATING_LINES);
    await page.goto('/link-designer.html');
    await sheetAction(page, 'compareBtn');
    await expect(page.locator('#compareGridBodyRowsA tr').first()).toBeVisible();
    const marks = await page.locator('.link-designer-grid--compare .cell-diff .shift-cell-btn').evaluateAll(els => {
        const ctx = /** @type {CanvasRenderingContext2D} */ (document.createElement('canvas').getContext('2d'));
        const rgba = (/** @type {string} */ c) => { ctx.clearRect(0, 0, 1, 1); ctx.fillStyle = c; ctx.fillRect(0, 0, 1, 1); return [...ctx.getImageData(0, 0, 1, 1).data]; };
        const lum = (/** @type {number[]} */ c) => c.slice(0, 3).map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; })
            .reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
        // The painted fill under the outline: the cell's own translucent tint over what is behind it.
        const fill = (/** @type {Element} */ el) => {
            const layers = [];
            for (let n = /** @type {Element|null} */ (el); n; n = n.parentElement) {
                const c = rgba(getComputedStyle(n).backgroundColor);
                if (c[3]) layers.push(c);
                if (c[3] === 255) break;
            }
            let out = [255, 255, 255];
            for (const c of layers.reverse()) out = out.map((u, i) => c[i] * c[3] / 255 + u * (1 - c[3] / 255));
            return out;
        };
        return els.map(el => {
            const cs = getComputedStyle(el);
            const [hi, lo] = [lum(rgba(cs.outlineColor)), lum(fill(el))].sort((x, y) => y - x);
            return { type: [...el.classList].find(c => c.startsWith('type-')), style: cs.outlineStyle, ratio: (hi + 0.05) / (lo + 0.05) };
        });
    });
    expect(new Set(marks.map(m => m.type)), 'the premise: every kind of fill is marked somewhere')
        .toEqual(new Set(['type-early', 'type-late', 'type-spare', 'type-rd']));
    for (const m of marks) {
        expect(m.style, `${m.type}: an outline`).toBe('solid');
        expect(m.ratio, `${m.type}: the outline against the cell`).toBeGreaterThanOrEqual(3);
    }
});

test('links grid: a mouse stroke paints every cell it crosses, and a touch does not stroke', async ({ page }) => {
    // Press and drag painted NOTHING — the grid listened for `click` alone, and a click whose press
    // and release land on different cells goes to the row — while two comments said a drag-paint
    // existed. A stroke is now a mouse's: a finger on a phone scrolls the grid.
    await openMixedDesign(page);
    const chip = page.locator('#brushBar .brush-chip[data-shift="14:00-22:30"]');
    await chip.click();
    const cells = ['tue', 'wed', 'thu', 'fri'].map(d => gridCell(page, 11, d));
    await centreLine(page, 11);
    const a = await cells[0].boundingBox(), z = await cells[3].boundingBox();
    if (!a || !z) throw new Error('the cells have no box');
    await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
    await page.mouse.down();
    await page.mouse.move(z.x + z.width / 2, z.y + z.height / 2, { steps: 12 });
    await page.mouse.up();
    for (const c of cells) await expect(c, 'every cell the stroke crossed is painted').toHaveText(/14:00\s+22:30/);
    await expect(page.locator('#linksSaveBtn')).toBeEnabled();
    await expect(chip, 'the brush stays armed for the next stroke').toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('.picker-sheet-overlay'), 'the release opened nothing').toBeHidden();
    expect(await page.evaluate(() => String(window.getSelection())), 'and selected no text').toBe('');

    // A TOUCH stroke paints nothing: it is a scroll that happened to begin on a cell. (Synthetic
    // events, because the browser's own touch would scroll; the rule they reach is the same one.)
    const before = await gridCell(page, 13, 'mon').textContent();
    await gridCell(page, 13, 'mon').dispatchEvent('pointerdown', { pointerType: 'touch', pointerId: 9, button: 0, buttons: 1, isPrimary: true });
    await gridCell(page, 13, 'tue').dispatchEvent('pointerover', { pointerType: 'touch', pointerId: 9, buttons: 1, isPrimary: true });
    await page.evaluate(() => document.dispatchEvent(new PointerEvent('pointerup', { pointerType: 'touch', pointerId: 9, bubbles: true })));
    await expect(gridCell(page, 13, 'mon')).toHaveText(String(before));
    await expect(gridCell(page, 13, 'tue')).not.toHaveText(/14:00\s+22:30/);
});

test('links grid: the grid is ONE Tab stop, and the arrow keys move inside it', async ({ page }) => {
    // Every cell was a Tab stop — the whole rotation times seven days — so reaching the next card
    // from the keyboard meant crossing the grid cell by cell.
    await openMixedDesign(page);
    const stops = page.locator('#linksGridBodyRows .shift-cell-btn:not([tabindex="-1"])');
    await expect(stops, 'one cell, and only one, is in the Tab order').toHaveCount(1);

    await page.locator('#brushBar .brush-chip--custom').focus();
    await page.keyboard.press('Tab');
    expect(await focusedCell(page), 'Tab enters the grid at its first cell').toBe('1/sun');
    await page.keyboard.press('Tab');
    expect(await focusedCell(page), 'and the next Tab leaves it').not.toMatch(/^\d+\//);

    await page.keyboard.press('Shift+Tab');
    expect(await focusedCell(page)).toBe('1/sun');
    for (const [key, at] of /** @type {const} */ ([
        ['ArrowRight', '1/mon'], ['ArrowDown', '2/mon'], ['End', '2/sat'], ['ArrowRight', '2/sat'],
        ['Home', '2/sun'], ['ArrowLeft', '2/sun'], ['ArrowUp', '1/sun'], ['ArrowUp', '1/sun'],
        ['Control+End', `${ROTATING_LINES}/sat`], ['ArrowDown', `${ROTATING_LINES}/sat`], ['Control+Home', '1/sun'],
        ['ArrowDown', '2/sun'], ['ArrowDown', '3/sun'], ['ArrowRight', '3/mon'],
    ])) {
        await page.keyboard.press(key);
        expect(await focusedCell(page), `${key} lands on ${at}`).toBe(at);
    }
    // The Tab stop moved with the arrows: out and back in returns to the cell last used.
    await expect(stops).toHaveCount(1);
    await page.keyboard.press('Tab');
    await page.keyboard.press('Shift+Tab');
    expect(await focusedCell(page), 'Shift+Tab comes back to the cell last used').toBe('3/mon');
    // And Enter there still opens that cell's sheet.
    await page.keyboard.press('Enter');
    await expect(page.locator('.picker-sheet-overlay')).toContainText('Line 3 · Mon');
});

test('links grid: the paint bar stays in reach over the lower lines, with the day header beneath it', async ({ page }, info) => {
    // At 1366×768 the bar had scrolled away by line 16, so every change of brush meant scrolling up.
    // Sticky from 768px on a fine pointer; a phone keeps it in flow.
    await openMixedDesign(page);
    await centreLine(page, 20);
    const m = await page.evaluate(() => {
        const bar = /** @type {Element} */ (document.getElementById('brushBar')).getBoundingClientRect();
        const th = /** @type {Element} */ (document.querySelector('#linksGridTable thead th')).getBoundingClientRect();
        return { scrolled: window.scrollY, barTop: bar.top, barBottom: bar.bottom, thTop: th.top,
            position: getComputedStyle(/** @type {Element} */ (document.getElementById('brushBar'))).position };
    });
    if (isTouchProject(info)) {
        expect(m.position, 'a phone keeps the bar in flow').toBe('static');
        return;
    }
    expect(m.scrolled, 'the page really is scrolled down the grid').toBeGreaterThan(500);
    expect(m.barTop, 'the bar is pinned to the top of the screen').toBeCloseTo(0, 0);
    // The header sits under the bar, tucked 1px beneath it — never over it, and never a gap the
    // rows show through.
    expect(m.thTop, 'the day header sits beneath the bar').toBeGreaterThanOrEqual(m.barBottom - 1.5);
    expect(m.thTop, 'with no gap between them').toBeLessThanOrEqual(m.barBottom);
    // And a chip can be pressed from there to paint line 20 without scrolling back up.
    await page.locator('#brushBar .brush-chip[data-shift="SPARE"]').click();
    await gridCell(page, 20, 'sun').click();
    await expect(gridCell(page, 20, 'sun')).toHaveText('SP');
});

test('links grid: with a mouse the times read a step up, at the hint size, and a touch screen keeps the dense size', async ({ page }, info) => {
    // 10px times in 94–114px cells were the smallest text on the page at 1366. In Satin the times are tokens, not
    // pixels: the hint step (--type-small) from 1024px with a mouse, the badge step (--type-badge) everywhere else —
    // the dense size, which Satin's 11px floor raised from 10 (SATIN_DESIGN_LANGUAGE.md §5) — and beside the rail
    // (1200px and up) both steps rise with the computer's type (shared.css).
    await openMixedDesign(page);
    const read = () => page.evaluate(() => {
        const token = (/** @type {string} */ name) => {
            const i = document.createElement('i'); i.style.fontSize = `var(${name})`; document.body.append(i);
            const px = getComputedStyle(i).fontSize; i.remove(); return px;
        };
        return {
            cell: getComputedStyle(/** @type {Element} */ (document.querySelector('#linksGridBodyRows .shift-cell-btn'))).fontSize,
            chip: getComputedStyle(/** @type {Element} */ (document.querySelector('#brushBar .brush-chip'))).fontSize,
            small: token('--type-small'), badge: token('--type-badge'),
        };
    });
    const at1366 = await read();
    const want = isTouchProject(info) ? at1366.badge : at1366.small;
    expect({ cell: at1366.cell, chip: at1366.chip }, 'at 1366').toEqual({ cell: want, chip: want });
    if (!isTouchProject(info)) expect(parseFloat(want), 'with a mouse, a step above the dense size').toBeGreaterThan(parseFloat(at1366.badge));
    // A phone: the dense size, at Satin's floor.
    await page.setViewportSize({ width: 390, height: 844 });
    const phone = await read();
    expect({ cell: phone.cell, chip: phone.chip }, 'at 390').toEqual({ cell: '11px', chip: '11px' });
});

test('links checks: the two fatigue caveats hold to the 72-character reading measure on a desktop', async ({ page }, info) => {
    // Their sentences went straight into the row body, which the 72ch cap did not reach, so they ran
    // to 110 and 159 characters a line at 1366.
    test.skip(isTouchProject(info), 'the measure applies from 1024px');
    await openMixedDesign(page);
    const over = await page.evaluate(() => [...document.querySelectorAll('#checksContent .check-prose')].map(b => {
        const probe = document.createElement('span');
        probe.textContent = '0'.repeat(72);
        probe.style.cssText = 'position:absolute;visibility:hidden;white-space:nowrap';
        b.appendChild(probe);
        const measure = probe.getBoundingClientRect().width;
        probe.remove();
        return { width: b.getBoundingClientRect().width, measure };
    }));
    expect(over.length, 'both caveats render').toBe(2);
    for (const o of over) expect(o.width, 'a caveat runs past 72 characters a line').toBeLessThanOrEqual(o.measure + 1);
});

test('links: small desktop polish — an armed chip keeps its colour under the pointer, and a compare name is not cut short', async ({ page }, info) => {
    test.skip(isTouchProject(info), 'hover and the desktop chip width are fine-pointer surfaces');
    await openMixedDesign(page);
    const chip = page.locator('#brushBar .brush-chip[data-shift="11:00-19:30"]');
    await chip.click();
    await chip.hover();
    expect(await chip.evaluate(c => getComputedStyle(c).filter), 'hover repainted the armed chip').toBe('none');

    await page.locator('#designMoreBtn').click();
    await page.getByRole('button', { name: /Compare with/ }).click();
    const names = page.locator('#compareChips .design-chip-name');
    await expect(names.first()).toBeVisible();
    const cut = await names.evaluateAll(els => els.filter(e => e.scrollWidth > e.clientWidth + 1).map(e => e.textContent));
    expect(cut, 'a compare chip name was cut short with room to spare').toEqual([]);
});

test('links generator: a slot time wears the app\'s closed face, and a disabled "Use setup" reads as disabled', async ({ page }, info) => {
    // Safari drew its own grey face over all fifteen slot selects (they set a fill and nothing else),
    // and a disabled "Use setup" kept its navy, 600-weight lead at 40% — stronger than the ENABLED
    // "+ Save as new…" beside it. In Satin the row's buttons are small quiet acts — navy words on a breath of navy,
    // no edge — and a disabled one drops to the light grey ink on a fainter breath, in the same type: quieter than
    // its enabled neighbour, never the navy lead.
    await openMixedDesign(page);
    await page.evaluate(() => { document.getElementById('generatorBody')?.classList.add('open'); });
    const face = await page.locator('.gen-slot-time').first().evaluate(el => {
        const s = getComputedStyle(el);
        return { appearance: s.appearance, image: s.backgroundImage.startsWith('url('), right: s.paddingRight };
    });
    // With a mouse, the app's face; on a touch screen the platform's own, because at phone width the
    // chevron's padding cut the time short ("no select option is cut off at 360px" holds that half).
    if (isTouchProject(info)) expect(face.appearance, 'a touch screen keeps the platform face').not.toBe('none');
    else expect(face).toEqual({ appearance: 'none', image: true, right: '24px' });

    const load = page.locator('#genSetLoadBtn');
    await expect(load).toBeDisabled();
    const look = await page.evaluate(() => {
        const s = (/** @type {string} */ id) => getComputedStyle(/** @type {Element} */ (document.getElementById(id)));
        const token = (/** @type {string} */ name) => {
            const i = document.createElement('i'); i.style.color = `var(${name})`; document.body.append(i);
            const c = getComputedStyle(i).color; i.remove(); return c;
        };
        const read = (/** @type {string} */ id) => ({ edge: s(id).borderTopWidth, colour: s(id).color, fill: s(id).backgroundColor,
            weight: s(id).fontWeight, size: s(id).fontSize });
        return { load: read('genSetLoadBtn'), saveAs: read('genSetSaveAsBtn'), navy: token('--primary-blue'), grey: token('--text-light') };
    });
    expect(look.saveAs.colour, 'the premise: the enabled button beside it has navy words').toBe(look.navy);
    expect(look.load.colour, 'disabled, its words are the light grey, not the navy lead').toBe(look.grey);
    expect(look.load.fill, 'on a fainter fill than its enabled neighbour').not.toBe(look.saveAs.fill);
    expect({ edge: look.load.edge, weight: look.load.weight, size: look.load.size },
        'in the same edge and type as the row\'s other buttons').toEqual({ edge: look.saveAs.edge, weight: look.saveAs.weight, size: look.saveAs.size });
});

test('links generator: a setup button answers the pointer in its own colour — the navy one deepens, never pales', async ({ page }, info) => {
    test.skip(isTouchProject(info), 'hover is a fine pointer\'s');
    await openMixedDesign(page);
    // Enabled by hand: the hover is what is under test, and a setup to use is a saved one's.
    await page.evaluate(() => {
        document.getElementById('generatorBody')?.classList.add('open');
        for (const id of ['genSetLoadBtn', 'genSetDeleteBtn']) document.getElementById(id)?.removeAttribute('disabled');
    });
    await still(page);
    expect(await hoverFaults(page, ['#genSetLoadBtn', '#genSetSaveAsBtn', '#genSetDeleteBtn'])).toEqual([]);
});

test('links: the roster seed samples the whole MAIN cycle and nothing else', async ({ page }) => {
    // The seed has been wrong in both directions and the symptom was the same number either time.
    // v19.59: main's 20 weeks plus only the TWO bilingual weeks two bilingual members happen to sit
    // on — bilingual 1 and 8 are the SPARE ones and were never seen, so it read 4 against a then-true
    // 6. v19.98: the design excludes the bilingual roster entirely, so the MEASURED answer is main
    // 1/7/12/17 — 4 again, for a completely different reason. That coincidence is why the identity
    // and shift-time checks live in link-designer-seed.test.mjs; this figure alone cannot tell them apart.
    //
    // FOUR, and the seed adds nothing to it. v20.01 briefly seeded five (`EXTRA_SPARE_WEEKS`) to
    // relieve an FF11 finding that turned out at v20.02 to be the line-order optimiser clustering the
    // cover weeks; cause fixed, uplift reverted (owner).
    //
    // Driven through the real "Load today's roster instead" button, because what only a browser can
    // prove is that the BUTTON reaches the seed and repaints the table.
    //
    // v21.00: the card no longer OPENS on the seed — it opens on the designed default. This walks
    // all three states so the two buttons are provably wired to two different tables; checking the
    // seed alone would pass just as happily if the default button were wired to the seed as well,
    // which is the mistake two buttons invite. The distinguishing signal is the ROW COUNT, not the
    // spare-week box: the default's cover weeks have matched the roster's before (four, v21.01) and
    // may again, so the one number cannot be relied on to tell the tables apart, while the row
    // counts cannot converge (the designed table carries Saturday and Sunday shapes of its own).
    await page.setViewportSize({ width: 390, height: 1000 });
    await seedSession(page, 'G. Miller');
    await openLinks(page);
    await page.locator('#generatorToggleHeader').click();
    await expect(page.locator('#genSpareLines')).toHaveValue('5');   // the designed default: five cover weeks
    const defaultRows = await page.locator('#genSlotRows tr').count();   // the designed default
    await page.locator('#genSeedBtn').click();
    await expect(page.locator('#genSpareLines')).toHaveValue('4');       // today's roster measures four
    const seedRows = await page.locator('#genSlotRows tr').count();
    expect(seedRows).toBeGreaterThan(0);
    expect(seedRows).not.toBe(defaultRows);                              // two buttons, two tables
    await page.locator('#genDefaultBtn').click();
    await expect(page.locator('#genSlotRows tr')).toHaveCount(defaultRows);   // and back
});

test('links: Generate works on a card nobody has touched', async ({ page }) => {
    // The whole reason the default changed (v21.00). The roster seed cannot pay a 24-line rotation,
    // and since v20.98 the generator refuses a table that misses the contracted week — so a designer
    // opening the workspace and pressing Generate met a refusal before typing anything.
    //
    // Asserted end to end rather than on the arithmetic, which link-designer-default-targets.test.mjs
    // already pins: what only a browser answers is whether the table that reaches `generateLink` is
    // the one the module exports. Nothing else in the suite would notice — every other links spec
    // seeds its own targets first, precisely so it does not depend on what the default happens to be.
    await page.setViewportSize({ width: 1280, height: 1200 });
    await seedSession(page, 'G. Miller');
    await page.addInitScript(() => {
        localStorage.setItem('myb_links_welcome_seen', '1');
        const w = /** @type {any} */ (window); w.__E2E = w.__E2E || {}; w.__E2E.docs = [];
    });
    await page.goto('/link-designer.html');
    await linksOpened(page);   // was a 700ms sleep (test audit, 7 Nov 2026) — see the helper
    await page.evaluate(() => { document.getElementById('generatorBody')?.classList.add('open'); });
    await pressBuild(page);
    await clickDialogConfirm(page);
    await expect(page.locator('#genError')).toHaveText('');
    await expect(page.locator('#linksGridBodyRows tr')).toHaveCount(ROTATING_LINES);
    // And the design it built pays the contract — the summary chip is where a designer reads that.
    await expect(page.locator('#linksSummary')).toContainText('35h');
});

// ── THE SHORTLIST, BUILT IN (v24.47; owner decision 3 Oct 2026; Balanced V6, Level Crossing and Middle Ground since v25.52) ──
// The unit tests pin the data and the masthead's words. What only the page can prove: the picker
// REACHES them, opening one is read-only in the ways that matter (no rename, no delete, a Save that
// makes a copy), and the copy that save writes is the proposal's own full grid under a new name.
test('links: the shortlisted proposals open read-only, and saving one makes a named copy', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await seedSession(page, 'G. Miller');
    await page.addInitScript(() => {
        localStorage.setItem('myb_links_welcome_seen', '1');
        const w = /** @type {any} */ (window); w.__E2E = w.__E2E || {}; w.__E2E.docs = [];
    });
    await page.goto('/link-designer.html');
    // Nothing saved opens NOTHING — the empty state offers the shortlist rather than choosing.
    await expect(page.locator('#linksEmptyProposals')).toBeVisible();
    await page.locator('#linksEmptyProposals').click();
    await expect(page.locator('#designPickerLb.visible')).toBeVisible();
    await expect(proposalOptions(page)).toHaveCount(PROPOSALS.length);   // every shortlisted design, however many (three since v25.04)
    await expect(designOptions(page)).toHaveCount(0);
    // Shown without the printed " — Dec 2026": the link starts in January 2027 (link-designer-proposals.js).
    await expect(proposalOptions(page).filter({ hasText: 'Dec 2026' }), 'the picker names none by it').toHaveCount(0);
    await proposalOptions(page).filter({ hasText: 'Level Crossing' }).click();   // the middle of the three, A to Z

    await expect(activeDesignName(page)).toHaveText('Level Crossing');
    await expect(page.locator('#designWhoRole')).toHaveText('LC-26-T10 · 32241e32');   // the printed sheet's ref
    await expect(page.locator('#designEyebrow')).toHaveText('Shortlisted proposal');
    await expect(page.locator('#linksGridBodyRows tr')).toHaveCount(ROTATING_LINES);
    await expect(page.locator('#linksSaveBtnTop')).toHaveText('Save a copy…');
    await openDesignSheet(page);
    await expect(page.locator('#designRenameMenuBtn')).toBeDisabled();
    await expect(page.locator('#designDeleteBtn')).toBeDisabled();
    await page.keyboard.press('Escape');
    await expect(page.locator('#designMoreLb.visible')).toHaveCount(0);

    await page.locator('#linksSaveBtnTop').click();
    const input = page.locator('.dialog-overlay .dialog-input');
    await expect(input).toHaveValue('Level Crossing — copy');
    await clickDialogConfirm(page, '.dialog-overlay .dialog-btn-confirm');
    await expect(page.locator('#designEyebrow')).toHaveText('Editing');
    await expect(activeDesignName(page)).toHaveText('Level Crossing — copy');

    const writes = await page.evaluate(() => /** @type {any} */ (window).__E2E.setWrites || []);
    const copy = writes.find((/** @type {any} */ w) => w.data?.name === 'Level Crossing — copy');
    expect(copy, 'the first save CREATES a design').toBeTruthy();
    expect(Object.keys(copy.data.patterns)).toHaveLength(ROTATING_LINES);
    expect(copy.data.patterns['1'].mon, 'the proposal\'s own grid — line 1 is a cover week').toBe('SPARE');
    expect(writes.some((/** @type {any} */ w) => String(w.path).includes('proposal')), 'a proposal id never reaches Firestore').toBe(false);
    // And the shortlist itself is untouched, still offered, still read-only.
    await openDesignPicker(page);
    await expect(proposalOptions(page)).toHaveCount(PROPOSALS.length);
    await expect(designOptions(page)).toHaveCount(1);
});

// A first save was keyed on the design OBJECT, and a window edit replaces the object — so editing the
// window mid-save re-enabled Save, and a second press created a second design (whole-app review).
test('links: a window edit during a first save does not re-arm Save for a second create', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await seedSession(page, 'G. Miller');
    await page.addInitScript(() => {
        localStorage.setItem('myb_links_welcome_seen', '1');
        const w = /** @type {any} */ (window); w.__E2E = w.__E2E || {}; w.__E2E.docs = [];
    });
    await page.goto('/link-designer.html');
    await page.locator('#linksEmptyProposals').click();
    await proposalOptions(page).filter({ hasText: 'Balanced V6' }).click();
    await expect(page.locator('#linksSaveBtnTop')).toHaveText('Save a copy…');

    await page.evaluate(() => { /** @type {any} */ (window).__E2E.addDocHold = true; });
    await page.locator('#linksSaveBtnTop').click();
    await clickDialogConfirm(page, '.dialog-overlay .dialog-btn-confirm');
    await expect(page.locator('#linksSaveBtnTop')).toBeDisabled();

    await page.locator('#winMonSatStart').fill('05:00');
    await page.locator('#winMonSatStart').dispatchEvent('change');
    await expect(page.locator('#linksSaveBtnTop'), 'Save stays held while the first save is in flight').toBeDisabled();

    await page.evaluate(() => { const w = /** @type {any} */ (window); w.__E2E.addDocHold = false; w.__E2E.releaseAddDoc?.(); });
    await expect(page.locator('#designEyebrow')).toHaveText('Editing');
    const creates = await page.evaluate(() => (/** @type {any} */ (window).__E2E.setWrites || []).filter((/** @type {any} */ w) => w.added).length);
    expect(creates, 'exactly one design was created').toBe(1);
});

// Every shortlisted proposal kept its build targets under one key, the one a new design starts from too: tuning one
// proposal's table changed the next one's.
test('links: a shortlisted proposal\'s build targets are its own', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await seedSession(page, 'G. Miller');
    await page.addInitScript(() => localStorage.setItem('myb_links_welcome_seen', '1'));
    await page.goto('/link-designer.html');
    await page.locator('#linksEmptyProposals').click();
    await proposalOptions(page).filter({ hasText: 'Balanced V6' }).click();
    await expect(activeDesignName(page)).toHaveText('Balanced V6');
    await page.evaluate(() => { document.getElementById('generatorBody')?.classList.add('open'); });
    const spare = page.locator('#genSpareLines');
    const before = await spare.inputValue();
    await spare.fill('9');
    await spare.dispatchEvent('input');
    await openDesignPicker(page);
    await proposalOptions(page).filter({ hasText: 'Level Crossing' }).click();
    await expect(activeDesignName(page)).toHaveText('Level Crossing');
    await expect(spare, 'Level Crossing opens on its own table').toHaveValue(before);
    await openDesignPicker(page);
    await proposalOptions(page).filter({ hasText: 'Balanced V6' }).click();
    await expect(spare, 'and Balanced V6 kept its tuning').toHaveValue('9');
});

// Generate with a proposal open builds a NEW design, but the in-flight first save of the proposal's
// copy was not told: when it landed, the copy's new id was stamped on the generated design, whose
// next save then overwrote the copy (whole-app review, Oct 2026).
test('links: Generate during a proposal copy\'s first save leaves the generated design unsaved', async ({ page }) => {
    await seedContractTargets(page);
    await page.setViewportSize({ width: 1280, height: 900 });
    await seedSession(page, 'G. Miller');
    await page.addInitScript(() => {
        localStorage.setItem('myb_links_welcome_seen', '1');
        const w = /** @type {any} */ (window); w.__E2E = w.__E2E || {}; w.__E2E.docs = [];
    });
    await page.goto('/link-designer.html');
    await page.locator('#linksEmptyProposals').click();
    await proposalOptions(page).filter({ hasText: 'Balanced V6' }).click();
    await expect(page.locator('#linksSaveBtnTop')).toHaveText('Save a copy…');

    await page.evaluate(() => { /** @type {any} */ (window).__E2E.addDocHold = true; });
    await page.locator('#linksSaveBtnTop').click();
    await clickDialogConfirm(page, '.dialog-overlay .dialog-btn-confirm');   // the name it is saved under
    await expect(page.locator('#linksSaveBtnTop')).toBeDisabled();

    await expect(page.locator('.dialog-overlay')).toHaveCount(0);            // the name prompt has gone

    await page.evaluate(() => { document.getElementById('generatorBody')?.classList.add('open'); });
    await pressBuild(page);
    await clickDialogConfirm(page, '.dialog-overlay .dialog-btn-confirm');
    await expect(page.locator('#linksSaveBtnTop'), 'premise: the copy is still being saved').toBeDisabled();

    await page.evaluate(() => { const w = /** @type {any} */ (window); w.__E2E.addDocHold = false; w.__E2E.releaseAddDoc?.(); });
    await expect.poll(() => page.evaluate(() =>
        (/** @type {any} */ (window).__E2E.setWrites || []).filter((/** @type {any} */ w) => w.added).length),
        'the copy was created').toBe(1);
    await expect(page.locator('#linksSaveBtnTop'), 'the generated design is still its own, unsaved').toHaveText('Save as…');
    await expect(page.locator('#designStatusLong')).toHaveText('Not saved yet');
});

// …AND THE OTHER ORDER (48-hour review, Nov 2026): the copy's first save lands while the Build question
// is still OPEN — or during its close fade, which WebKit took long enough over to reach the test above.
// The proposal is then a saved design, and deciding after the question put the generated pattern OVER
// the copy, under a dialog that had said a new design opens. Released here with the question up, so
// every engine takes this order.
test('links: a copy\'s first save landing while the Build question is open still opens a NEW design', async ({ page }) => {
    await seedContractTargets(page);
    await page.setViewportSize({ width: 1280, height: 900 });
    await seedSession(page, 'G. Miller');
    await page.addInitScript(() => {
        localStorage.setItem('myb_links_welcome_seen', '1');
        const w = /** @type {any} */ (window); w.__E2E = w.__E2E || {}; w.__E2E.docs = [];
    });
    await page.goto('/link-designer.html');
    await page.locator('#linksEmptyProposals').click();
    await proposalOptions(page).filter({ hasText: 'Balanced V6' }).click();
    await expect(page.locator('#linksSaveBtnTop')).toHaveText('Save a copy…');

    await page.evaluate(() => { /** @type {any} */ (window).__E2E.addDocHold = true; });
    await page.locator('#linksSaveBtnTop').click();
    await clickDialogConfirm(page, '.dialog-overlay .dialog-btn-confirm');   // the name it is saved under
    await expect(page.locator('.dialog-overlay')).toHaveCount(0);

    await page.evaluate(() => { document.getElementById('generatorBody')?.classList.add('open'); });
    await pressBuild(page);
    await expect(page.locator('.dialog-overlay .dialog-btn-confirm')).toBeVisible();
    await expect(page.locator('.dialog-overlay'), 'premise: what the question promises').toContainText('A new design opens');

    await page.evaluate(() => { const w = /** @type {any} */ (window); w.__E2E.addDocHold = false; w.__E2E.releaseAddDoc?.(); });
    await expect.poll(() => page.evaluate(() =>
        (/** @type {any} */ (window).__E2E.setWrites || []).filter((/** @type {any} */ w) => w.added).length),
        'the copy was created').toBe(1);
    await expect(page.locator('#linksSaveBtnTop'), 'premise: the copy is the saved design behind the question').toHaveText('Saved');

    await clickDialogConfirm(page, '.dialog-overlay .dialog-btn-confirm');
    await expect(page.locator('#linksSaveBtnTop'), 'a NEW design, as the question said — not the copy, edited').toHaveText('Save as…');
    await expect(page.locator('#designStatusLong')).toHaveText('Not saved yet');
});

// ── WHICH DESIGN OPENS (link-designer-design-load.js → `designToOpen`) ──────────────────────────────────
// The rule is unit-tested; what only the page can show is that the remembered design reaches it. Two
// saved designs, stored out of name order, so "the first one" and "the remembered one" differ.
test('links: the design open last visit opens again — a saved one or a proposal — and one gone since gives way to the first', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await seedSession(page, 'G. Miller');
    await page.addInitScript(() => {
        localStorage.setItem('myb_links_welcome_seen', '1');
        const w = /** @type {any} */ (window); w.__E2E = w.__E2E || {};
        w.__E2E.docs = [
            { id: 'b', name: 'Beta', patterns: {}, updatedAt: 1_750_000_000_000, updatedBy: 'S. Siexample' },
            { id: 'a', name: 'Alpha', patterns: {}, updatedAt: 1_750_000_000_000, updatedBy: 'S. Siexample' },
        ];
    });
    const reopen = async (/** @type {string} */ remembered) => {
        await page.evaluate((id) => localStorage.setItem('myb_links_active_design', id), remembered);
        await page.reload();
    };
    await page.goto('/link-designer.html');
    await expect(activeDesignName(page), 'nothing remembered: the first saved design, in name order').toHaveText('Alpha');
    await reopen('b');
    await expect(activeDesignName(page)).toHaveText('Beta');
    await reopen(PROPOSALS[0].id);
    await expect(activeDesignName(page)).toHaveText(proposalDisplayName(PROPOSALS[0]));
    await reopen('deleted-since');
    await expect(activeDesignName(page)).toHaveText('Alpha');
});

// ── THE 24-LINE DESIGNS GO TO THE BIN (v24.47, owner) ───────────────────────────────────────────
// The rule is unit-tested (isPre26Design). What only the page can show: the designs move to the bin
// on open, the move is a SOFT delete written for real, a full-length design and a blank one are left
// alone, and the designer is told — a move nobody pressed must never be silent.
test('links: designs drawn for 24 lines move to Recently deleted, and nothing else does', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await seedSession(page, 'G. Miller');
    await page.addInitScript(({ lines, old }) => {
        localStorage.setItem('myb_links_welcome_seen', '1');
        const grid = (/** @type {number} */ n) => {
            const p = /** @type {any} */ ({});
            for (let i = 1; i <= n; i++) p[String(i)] = { sun: 'RD', mon: '06:20-14:20', tue: '06:20-14:20', wed: 'RD', thu: 'RD', fri: 'RD', sat: 'RD' };
            return p;
        };
        const OLD = 1_750_000_000_000;   // Jun 2025 — saved when the link was 24 lines
        const w = /** @type {any} */ (window); w.__E2E = w.__E2E || {};
        w.__E2E.docs = [
            { id: 'old24', name: 'Old 24', patterns: grid(old), updatedAt: OLD, updatedBy: 'S. Siexample' },
            { id: 'current', name: 'Full length', patterns: grid(lines), updatedAt: OLD, updatedBy: 'S. Siexample' },
            { id: 'blank', name: 'Blank', patterns: {}, updatedAt: OLD, updatedBy: 'S. Siexample' },
        ];
    }, { lines: ROTATING_LINES, old: PREVIOUS_LINK_LENGTH });
    await page.goto('/link-designer.html');
    await openDesignPicker(page);
    await expect(designOptions(page)).toHaveCount(2);
    await expect(designOptions(page).filter({ hasText: 'Old 24' })).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(page.locator('#linksSaveStatus')).toContainText('1 design drawn for the 24-line link is in Recently deleted');

    await expect.poll(() => page.evaluate(() => (/** @type {any} */ (window).__E2E.setWrites || [])
        .filter((/** @type {any} */ w) => w.data && 'deletedAt' in w.data).map((/** @type {any} */ w) => [w.path, w.merge]))).toEqual([['linkDesigns/old24', true]]);
    const deletes = await page.evaluate(() => /** @type {any} */ (window).__E2E.deletedPaths || []);
    expect(deletes, 'a soft delete — restorable — never a hard one').toEqual([]);
    await openDesignSheet(page);
    await expect(page.locator('#designBinBtn')).toHaveText(/Recently deleted \(1\)/);
});

// A move that FAILS leaves the design live on the server. Left in the bin, a Restore then met a
// design that was never deleted and said somebody else had restored it (whole-app review, Oct 2026).
test('links: a 24-line design whose move to the bin fails is shown live again', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await seedSession(page, 'G. Miller');
    await page.addInitScript(({ lines, old }) => {
        localStorage.setItem('myb_links_welcome_seen', '1');
        const grid = (/** @type {number} */ n) => {
            const p = /** @type {any} */ ({});
            for (let i = 1; i <= n; i++) p[String(i)] = { sun: 'RD', mon: '06:20-14:20', tue: '06:20-14:20', wed: 'RD', thu: 'RD', fri: 'RD', sat: 'RD' };
            return p;
        };
        const OLD = 1_750_000_000_000;
        const w = /** @type {any} */ (window); w.__E2E = w.__E2E || {};
        w.__E2E.txErrorCode = 'permission-denied';   // the move's transaction is refused
        w.__E2E.docs = [
            { id: 'old24', name: 'Old 24', patterns: grid(old), updatedAt: OLD, updatedBy: 'S. Siexample' },
            { id: 'current', name: 'Full length', patterns: grid(lines), updatedAt: OLD, updatedBy: 'S. Siexample' },
        ];
    }, { lines: ROTATING_LINES, old: PREVIOUS_LINK_LENGTH });
    await page.goto('/link-designer.html');
    await openDesignPicker(page);
    await expect(designOptions(page).filter({ hasText: 'Old 24' }), 'shown where the server has it').toHaveCount(1);
    await page.keyboard.press('Escape');
    await openDesignSheet(page);
    await expect(page.locator('#designBinBtn'), 'and not offered for a Restore it does not need').toBeHidden();
    await page.keyboard.press('Escape');
    // …and the line that announced the move stops claiming it (48-hour review, Nov 2026).
    await expect(page.locator('#linksSaveStatus')).toContainText('could not be moved to Recently deleted');
    await expect(page.locator('#linksSaveStatus')).not.toContainText('is in Recently deleted');
});

test('links: an only design whose move to the bin fails opens, rather than pointing at a bin it is not in', async ({ page }) => {
    // 48-hour review, Nov 2026. With every design a 24-line one nothing opens, and the empty page
    // says where they went — and it went on saying "Restore one from Recently deleted" after the move
    // FAILED, with the bin row hidden and the design back in the list. A load would have opened it.
    await page.setViewportSize({ width: 1280, height: 900 });
    await seedSession(page, 'G. Miller');
    await page.addInitScript((old) => {
        localStorage.setItem('myb_links_welcome_seen', '1');
        const p = /** @type {any} */ ({});
        for (let i = 1; i <= old; i++) p[String(i)] = { sun: 'RD', mon: '06:20-14:20', tue: '06:20-14:20', wed: 'RD', thu: 'RD', fri: 'RD', sat: 'RD' };
        const w = /** @type {any} */ (window); w.__E2E = w.__E2E || {};
        w.__E2E.txErrorCode = 'permission-denied';   // the move's transaction is refused
        w.__E2E.docs = [{ id: 'old24', name: 'Old 24', patterns: p, updatedAt: 1_750_000_000_000, updatedBy: 'S. Siexample' }];
    }, PREVIOUS_LINK_LENGTH);
    await page.goto('/link-designer.html');
    await expect(page.locator('#linksGridBodyRows tr').first(), 'the design is open').toBeVisible();
    await expect(page.locator('#linksEmptyState')).toBeHidden();
    await expect(page.locator('#linksSaveStatus')).toContainText('could not be moved to Recently deleted');
});

test('links: when EVERY design was a 24-line one, the empty page says where they went', async ({ page }) => {
    // Release day: nearly every saved design is a 24-line one, so the list is empty — and the save
    // row that carries the status line is hidden with it. "No designs yet" alone reads as lost work.
    await page.setViewportSize({ width: 390, height: 844 });
    await seedSession(page, 'G. Miller');
    await page.addInitScript((old) => {
        localStorage.setItem('myb_links_welcome_seen', '1');
        const p = /** @type {any} */ ({});
        for (let i = 1; i <= old; i++) p[String(i)] = { sun: 'RD', mon: '06:20-14:20', tue: 'RD', wed: 'RD', thu: 'RD', fri: 'RD', sat: 'RD' };
        const w = /** @type {any} */ (window); w.__E2E = w.__E2E || {};
        w.__E2E.docs = [{ id: 'a', name: 'Option A', patterns: p, updatedAt: 1_750_000_000_000, updatedBy: 'S. Siexample' },
                        { id: 'b', name: 'Option B', patterns: p, updatedAt: 1_750_000_000_000, updatedBy: 'S. Siexample' },
                        // The pre-v12 singleton is still in Firestore (nothing ever deleted it). With every
                        // design binned it used to be re-migrated as "Design 1" on every open (Oct 2026); its
                        // migration is retired now (16 Dec 2026), and it must stay unlisted and unwritten.
                        { id: 'combined-28', patterns: p, updatedAt: 1_700_000_000_000, updatedBy: 'G. Miller' }];
    }, PREVIOUS_LINK_LENGTH);
    await page.goto('/link-designer.html');
    // "The", not "Your": the move binned EVERY designer's old-length designs (link audit, 16 Dec 2026).
    await expect(page.locator('#linksEmptyState .link-designer-empty-title')).toHaveText('The 24-line designs are in Recently deleted');
    await expect(page.locator('#linksEmptyMsg')).toContainText('the 2 designs drawn for 24 moved there. Restore one from Recently deleted');
    // No month (links-app-12): the new link starts in January 2027, and the day is not set yet.
    await expect(page.locator('#linksEmptyMsg')).toContainText(`The link is now ${ROTATING_LINES} lines, so`);
    await expect(page.locator('#linksEmptyMsg')).not.toContainText('December');
    const created = await page.evaluate(() => (window.__E2E?.setWrites || []).filter(w => w.added));
    expect(created, 'the legacy grid was re-migrated into a new design').toEqual([]);
});

// ── Until the designs are in, nothing can make one (whole-app fix, Nov 2026 — links-app-1) ──────────
// The page is on screen from auth-ready and the designs land later — on a poor connection, many
// seconds later — REPLACING the working copy when they do. It used to say "No designs yet" with its
// three actions live in that window, and a design built or started then was swept away by the load,
// unasked, with the Save button reading "Saved". The read is HELD here, so the window is as wide as
// the test wants rather than the few milliseconds the hermetic stub normally gives it.
test('links: until the designs have loaded, nothing offers to make one the load would replace', async ({ page }) => {
    await seedContractTargets(page);
    await page.setViewportSize({ width: 1280, height: 900 });
    await seedSession(page, 'G. Miller');
    await page.addInitScript(() => {
        localStorage.setItem('myb_links_welcome_seen', '1');
        const w = /** @type {any} */ (window); w.__E2E = w.__E2E || {};
        w.__E2E.docsHeld = true;
        w.__E2E.docs = [{ id: 'd1', name: 'Option A', updatedBy: 'S. Siexample',
            patterns: { '1': { sun: 'RD', mon: '06:20-14:20', tue: '14:00-22:00', wed: 'RD', thu: 'RD', fri: 'RD', sat: 'RD' } } }];
    });
    await page.goto('/link-designer.html');
    await expect(page.locator('#generatorToggleHeader')).toBeVisible();   // on screen: auth-ready has landed

    // It says it is loading, and offers nothing: no empty-state actions, and the masthead's two shut.
    await expect(page.locator('#linksEmptyState .link-designer-empty-title')).toHaveText('Loading your designs…');
    await expect(page.locator('#linksEmptyGenerate')).toBeHidden();
    await expect(page.locator('#linksEmptyNew')).toBeHidden();
    await expect(page.locator('#linksEmptyRetry')).toBeHidden();
    await expect(page.locator('#designMoreBtn'), 'New, Import and the rest wait for the list').toBeDisabled();
    await expect(page.locator('#designPickerBtn')).toBeDisabled();
    // No count is stated before the list has answered: "0 saved" would be a claim (drawing B8, 16 Dec 2026).
    await expect(page.locator('#designCount'), 'no "0 saved" while loading').toBeHidden();
    await expect(page.locator('#designPickerBtn')).not.toHaveAttribute('aria-label', /saved/);
    // Build the link, reached by opening its card by hand, says to wait — and opens no dialog.
    await page.locator('#generatorToggleHeader').click();
    await page.locator('#genApplyBtn').click();
    await expect(page.locator('#genError')).toContainText('still loading');
    await expect(page.locator('.dialog-overlay')).toHaveCount(0);

    // The list lands: the saved design opens, untouched, and everything wakes.
    await page.evaluate(() => { /** @type {any} */ (window).__E2E.docsHeld = false; });
    await expect(activeDesignName(page)).toHaveText('Option A');
    await expect(page.locator('#designMoreBtn')).toBeEnabled();
    await expect(page.locator('#designPickerBtn')).toBeEnabled();
    await expect(page.locator('#designCount'), 'the answered list states its count').toHaveText('1 saved');
    await expect(page.locator('#genError'), 'the "still loading" line goes with the wait').toHaveText('');
    await expect(page.locator('#linksSaveBtnTop'), 'nothing unsaved').toBeDisabled();
    await page.locator('#genApplyBtn').click();
    await expect(page.locator('.dialog-overlay'), 'Build the link now asks, as on any open design').toBeVisible();
});

// An answer served from the OFFLINE CACHE is what this device happened to keep — which can be
// nothing (links-app-5). With no live design in it the page cannot tell "you have none" from "this
// device never read them", so it is the failed state, with a way to try again. The legacy singleton in
// the answer is read past, cached or not: its one-time migration is retired (16 Dec 2026).
test('links: an offline answer with no design in it is "couldn\'t load", and Try again reads afresh', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await seedSession(page, 'G. Miller');
    await page.addInitScript((lines) => {
        localStorage.setItem('myb_links_welcome_seen', '1');
        const p = /** @type {any} */ ({});
        for (let i = 1; i <= lines; i++) p[String(i)] = { sun: 'RD', mon: '06:20-14:20', tue: 'RD', wed: 'RD', thu: 'RD', fri: 'RD', sat: 'RD' };
        const w = /** @type {any} */ (window); w.__E2E = w.__E2E || {};
        w.__E2E.docsFromCache = true;   // the read is answered from this device's cache
        w.__E2E.docs = [{ id: 'combined-28', patterns: p, updatedAt: 1_700_000_000_000, updatedBy: 'G. Miller' }];
    }, ROTATING_LINES);
    await page.goto('/link-designer.html');
    await expect(page.locator('#linksEmptyState .link-designer-empty-title')).toHaveText('Couldn’t load your designs');
    await expect(page.locator('#linksEmptyMsg')).toContainText('try again');
    await expect(page.locator('#linksEmptyNew'), 'no invitation to make a duplicate').toBeHidden();
    await expect(page.locator('#linksEmptyGenerate')).toBeHidden();
    await expect(page.locator('#linksEmptyRetry')).toBeVisible();
    // A failed read is not "0 saved" — not in the count, nor in the picker's accessible name (drawing B8).
    await expect(page.locator('#designCount')).toHaveText('');
    await expect(page.locator('#designPickerBtn')).not.toHaveAttribute('aria-label', /saved/);
    const added = () => page.evaluate(() => (/** @type {any} */ (window).__E2E?.setWrites || []).filter((/** @type {any} */ w) => w.added).length);
    expect(await added(), 'the legacy grid was migrated from a cached read').toBe(0);

    // The server answers now: Try again reads it, and its word that there is no design is an answer — the empty state,
    // with the legacy grid neither listed nor migrated.
    await page.evaluate(() => { /** @type {any} */ (window).__E2E.docsFromCache = false; });
    await page.locator('#linksEmptyRetry').click();
    await expect(page.locator('#linksEmptyState .link-designer-empty-title')).toHaveText('No designs yet');
    await expect(page.locator('#linksEmptyRetry')).toBeHidden();
    await expect(page.locator('#designCount'), 'an ANSWERED empty list does say 0').toHaveText('0 saved');
    expect(await added(), 'the retired migration wrote a design').toBe(0);
});

// A REFRESH starts no move to the bin, so it may claim none (whole-app fix, Nov 2026). An offline
// load moves nothing — the move is a transaction — and shows the old-length designs live. A list
// refresh after the connection returned put them in the bin all the same, with no move made, and a
// Restore of one then said that SOMEONE ELSE had restored it.
test('links: a refresh after an offline load does not show the old-length designs in the bin unmoved', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await seedSession(page, 'G. Miller');
    await page.addInitScript((old) => {
        localStorage.setItem('myb_links_welcome_seen', '1');
        const p = /** @type {any} */ ({});
        for (let i = 1; i <= old; i++) p[String(i)] = { sun: 'RD', mon: '06:20-14:20', tue: 'RD', wed: 'RD', thu: 'RD', fri: 'RD', sat: 'RD' };
        const w = /** @type {any} */ (window); w.__E2E = w.__E2E || {};
        w.__E2E.docsFromCache = true;
        w.__E2E.docs = [{ id: 'old24', name: 'Old 24', patterns: p, updatedAt: 1_750_000_000_000, updatedBy: 'S. Siexample' },
                        { id: 'gone', name: 'Binned X', patterns: p, updatedAt: 1_750_000_000_000, updatedBy: 'S. Siexample',
                          deletedAt: 1_760_000_000_000, deletedBy: 'S. Siexample' }];
    }, PREVIOUS_LINK_LENGTH);
    await page.goto('/link-designer.html');
    await expect(activeDesignName(page), 'an offline load shows it live, and moves nothing').toHaveText('Old 24');
    // Back online, a colleague has already restored the binned one: restoring it here REFRESHES the lists.
    await page.evaluate(() => {
        const e2e = /** @type {any} */ (window).__E2E;
        e2e.docsFromCache = false;
        e2e.txDocs = [{ id: 'gone', name: 'Binned X', patterns: {}, updatedAt: 1_780_000_000_000, updatedBy: 'S. Siexample' }];
    });
    await sheetAction(page, 'designBinBtn');
    await page.locator('#designBinList .bin-restore').first().click();
    await expect(page.locator('#designBinStatus')).toContainText('already been restored');
    await expect(page.locator('#designBinList'), 'a refresh claimed a move nobody made').not.toContainText('Old 24');
    await expect(designOptions(page).filter({ hasText: 'Old 24' })).toHaveCount(1);
    const binned = await page.evaluate(() => (/** @type {any} */ (window).__E2E?.setWrites || []).filter((/** @type {any} */ w) => w.data?.deletedAt).length);
    expect(binned, 'nothing was moved to the bin').toBe(0);
});

test('links: a design saved against a LONGER rotation says so', async ({ page }) => {
    // Every 28-line design saved before v19.98 is still in Firestore, and opening one looks entirely
    // normal: the grid loops to the rotation so lines 23-28 are simply not drawn, every panel reads
    // the same range, and the working copy deep-copies the whole patterns object so the next save
    // writes all 28 back. Assessed as one thing, stored as another, with no symptom.
    //
    // The data is deliberately left alone — trimming on load would destroy six lines of somebody's
    // work on a page visit — so the notice IS the whole mitigation. If it stops rendering there is
    // nothing else between a designer and a proposal that describes a link nobody is building.
    await page.setViewportSize({ width: 1280, height: 900 });
    await seedSession(page, 'G. Miller');
    await page.addInitScript(() => {
        localStorage.setItem('myb_links_welcome_seen', '1');
        const w = /** @type {any} */ (window); w.__E2E = w.__E2E || {};
        /** @type {any} */ const pat = {};
        for (let i = 1; i <= 28; i++) pat[String(i)] = { sun: 'RD', mon: '06:20-14:20', tue: 'RD', wed: 'RD', thu: 'RD', fri: 'RD', sat: 'RD' };
        w.__E2E.docs = [{ id: 'd1', name: 'Old 28', patterns: pat, updatedAt: 1750000000000, updatedBy: 'S. Siexample' }];
    });
    await page.goto('/link-designer.html');

    const notice = page.locator('#linksOverLengthNotice');
    await expect(notice).toBeVisible();
    await expect(notice).toContainText('28');
    await expect(notice).toContainText(String(ROTATING_LINES));
    // The grid still renders the CURRENT rotation — the notice explains the gap, it does not paper
    // over it by drawing rows the analysis does not count.
    await expect(page.locator('#linksGridBodyRows tr')).toHaveCount(ROTATING_LINES);
});

// …AND BUILDING OVER ONE KEEPS THOSE LINES (Nov 2026). The notice says the surplus is "still stored and saved with
// the design", and a Build replaced the patterns with the rotation's own, so the next Save dropped them for good.
test('links: building over a design saved against a longer rotation keeps its surplus lines', async ({ page }) => {
    await seedContractTargets(page);
    await page.setViewportSize({ width: 1280, height: 900 });
    await seedSession(page, 'G. Miller');
    await page.addInitScript((lines) => {
        localStorage.setItem('myb_links_welcome_seen', '1');
        const w = /** @type {any} */ (window); w.__E2E = w.__E2E || {};
        /** @type {any} */ const pat = {};
        for (let i = 1; i <= lines + 2; i++) pat[String(i)] = { sun: 'RD', mon: '06:20-14:20', tue: 'RD', wed: 'RD', thu: 'RD', fri: 'RD', sat: 'RD' };
        w.__E2E.docs = [{ id: 'd1', name: 'Longer', patterns: pat, updatedAt: Date.now(), updatedBy: 'S. Siexample' }];
    }, ROTATING_LINES);
    await page.goto('/link-designer.html');
    await expect(page.locator('#linksOverLengthNotice')).toBeVisible();
    await page.evaluate(() => { document.getElementById('generatorBody')?.classList.add('open'); });
    await page.locator('#genApplyBtn').click();
    await clickDialogConfirm(page, '.dialog-overlay .dialog-btn-confirm');
    await expect(page.locator('#genStatus')).toContainText('Link built', { timeout: 10_000 });
    await expect(page.locator('#linksOverLengthNotice'), 'the surplus is still held').toBeVisible();
    await page.locator('#linksSaveBtn').click();
    await expect(page.locator('#linksSaveStatus')).toHaveText('✓ Saved');
    const saved = await page.evaluate(() => /** @type {any} */ (window).__E2E.setWrites.at(-1).data.patterns);
    expect(Object.keys(saved).length, 'every line it held is written back').toBe(ROTATING_LINES + 2);
    expect(saved[String(ROTATING_LINES + 2)]).toEqual({ sun: 'RD', mon: '06:20-14:20', tue: 'RD', wed: 'RD', thu: 'RD', fri: 'RD', sat: 'RD' });
});

test('links: a design at the current length shows no such notice', async ({ page }) => {
    // The mirror image, and the one that matters more day to day: a permanently-visible caution on
    // every normal design would be read past within a week, which is the cry-wolf failure the
    // fatigue panel's own rules are written around.
    await seedSession(page, 'G. Miller');
    await openLinks(page);
    await expect(page.locator('#linksOverLengthNotice')).toBeHidden();
});

// ── Pressing Generate again explores (v20.07) ────────────────────────────────────────────────────
// The reorder was flatly deterministic, so a second press returned the identical design and said
// nothing — the owner's report. The engine's attempt behaviour is unit-tested in
// link-designer-adjacency.test.mjs; what only a real browser can prove is the WIRING: that the second press
// actually advances the counter (the fingerprint has to read the same inputs both times), and that
// the status line names the variant rather than repeating the first press's text. Without this, a
// broken fingerprint silently pins every press to attempt 0 — which is exactly the bug being fixed,
// wearing the new code.
test('links: pressing Generate again produces a different, named design', async ({ page }) => {
    // Since v20.98 the generator refuses targets that cannot pay the contracted week, and the
    // roster seed cannot at this rotation — see seedContractTargets.
    await seedContractTargets(page);
    await seedSession(page, 'G. Miller');
    await openLinks(page);
    await page.locator('#generatorToggleHeader').click();

    const gen = async (/** @type {string} */ said) => {
        await page.locator('#genApplyBtn').click();
        await confirmIfAsked(page, page.locator('#linksSaveStatus', { hasText: said }));
        await expect(page.locator('.dialog-overlay')).toHaveCount(0);
    };
    const gridText = () => page.evaluate(() =>
        /** @type {HTMLElement} */ (document.getElementById('linksGridBodyRows')).innerText);

    await gen('Press Build again');
    await expect(page.locator('#linksSaveStatus')).toContainText('Press Build again');
    const first = await gridText();

    await gen('Design 2');
    await expect(page.locator('#linksSaveStatus')).toContainText('Design 2');
    // The grid itself must change — a status line claiming "Design 2" over an identical grid is the
    // tool pretending to explore. (Attempt 1 differs from attempt 0 on the live seed; pinned by the
    // unit distinctness test, so this is not a flaky coincidence.)
    expect(await gridText()).not.toBe(first);
});

// ── A repeat is admitted, never renumbered (whole-app fix, Nov 2026 — links-app-2) ──────────────────
// An attempt whose three seeded starts all fail the cover-spread and boundary-rest filters falls back
// to DESIGN 1's order (link-designer-adjacency.js), and the status line compared each press only with the one
// before it: on the default table the third press was design 1's grid, cell for cell, under "Design 3
// … Design 2 scored better". So the property is checked over EVERY press, not pinned to the press that
// falls back today — which one does is the optimiser's business — and the switches-off half is the
// case that repeats on every press whatever the optimiser does.
test('links: a generated design that repeats an earlier one says which design it is', async ({ page }) => {
    // Eight builds, each a search on the main thread with the button held through it: 8s on Chromium and
    // 38s on the iPhone project measured here, alone, which on CI's shared runner ran past the iPhone's 60s
    // with a build still running (10 Nov 2026). A long flow gets room — slow() triples each engine's own
    // budget — and no step does: every wait below keeps its timeout.
    test.slow();
    await page.setViewportSize({ width: 1280, height: 900 });
    await seedSession(page, 'G. Miller');
    await page.addInitScript(() => {
        localStorage.setItem('myb_links_welcome_seen', '1');
        const w = /** @type {any} */ (window); w.__E2E = w.__E2E || {}; w.__E2E.docs = [];
    });
    await page.goto('/link-designer.html');
    await linksOpened(page);
    const status = page.locator('#linksSaveStatus');
    /** Press Build, confirm, and wait for THIS press's line. */
    const press = async () => {
        // The last answer is spoiled, not compared with: with every switch off two builds say the same words. And
        // "Building the link…" is not an answer — a grid read in that frame is the PREVIOUS design's (links-app-21).
        await status.evaluate(el => { el.textContent = (el.textContent ?? '').replace('Link built', 'the answer from last time'); });
        await page.locator('#genApplyBtn').click();
        await clickDialogConfirm(page, '.dialog-overlay .dialog-btn-confirm');
        await expect(page.locator('.dialog-overlay')).toHaveCount(0);
        await expect(status).toContainText('Link built');
        return {
            grid: await page.evaluate(() => /** @type {HTMLElement} */ (document.getElementById('linksGridBodyRows')).innerText),
            said: await status.textContent() ?? '',
        };
    };
    /** Each press names the FIRST earlier design with its grid, and claims no repeat it does not have. */
    const checkPresses = (/** @type {Array<{grid: string, said: string}>} */ runs) => {
        runs.forEach((r, i) => {
            if (i === 0) return;
            expect(r.said, `press ${i + 1}`).toContain(`Design ${i + 1} — `);
            const first = runs.findIndex(x => x.grid === r.grid);
            if (first < i) expect(r.said, `press ${i + 1} is design ${first + 1}'s grid`).toContain(`Same arrangement as design ${first + 1} —`);
            else expect(r.said, `press ${i + 1} is a new grid`).not.toContain('Same arrangement');
        });
    };

    // The default table, every switch on. Its third press fell back to design 1 until blocks were
    // read round the circle (10 Nov 2026); now its first six are six designs. Either way, each press
    // must say what it is.
    const onRuns = [];
    for (let i = 0; i < 4; i++) onRuns.push(await press());
    checkPresses(onRuns);

    // Every switch off: the order is left alone, so EVERY press is the first build again. It is not numbered and
    // promises nothing — it said "Press Build again for a different line order", and none ever came (22 Dec 2026).
    for (const id of await page.evaluate(() => [...document.querySelectorAll('.gen-objectives input[type="checkbox"]')].map(el => el.id))) {
        await page.locator('#' + id).uncheck();
    }
    const offRuns = [];
    for (let i = 0; i < 3; i++) offRuns.push(await press());
    for (const r of offRuns) {
        expect(r.grid, 'premise: with no switch on, the same link every time').toBe(offRuns[0].grid);
        expect(r.said).toContain('tick a box under “How should the weeks be arranged?”');
        expect(r.said).not.toMatch(/Build again|Design \d/);
    }
});

// "Long weekends — at least 0" is a real answer (links-app-8). `parseInt(…) || 4` read it as 4, and
// with the same 4 in the fingerprint a changed box did not even restart the explore loop: the next
// press was "Design 2" of the OLD inputs. A figure under a box's minimum is raised to it, in the box too.
test('links: a zero in a line-order box is the figure used, not the default', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await seedSession(page, 'G. Miller');
    await page.addInitScript(() => {
        localStorage.setItem('myb_links_welcome_seen', '1');
        const w = /** @type {any} */ (window); w.__E2E = w.__E2E || {}; w.__E2E.docs = [];
    });
    await page.goto('/link-designer.html');
    await linksOpened(page);
    const status = page.locator('#linksSaveStatus');
    const build = async () => {
        await page.locator('#genApplyBtn').click();
        await clickDialogConfirm(page, '.dialog-overlay .dialog-btn-confirm');
        await expect(page.locator('.dialog-overlay')).toHaveCount(0);
    };
    await build();
    await expect(status).toContainText('Press Build again');
    await page.locator('#objLongTarget').fill('0');
    await page.locator('#objBlockTarget').fill('0');   // under its minimum of 1
    await build();
    await expect(status, 'new inputs start a new exploration, at design 1').toContainText('Press Build again for a different line order');
    await expect(status).not.toContainText('Design 2');
    await expect(page.locator('#objLongTarget')).toHaveValue('0');
    await expect(page.locator('#objBlockTarget'), 'raised to the minimum it was built with').toHaveValue('1');
});

// The line-order search runs on the main thread for a fraction of a second on a desktop and several
// times that on a phone, and the page used to sit frozen with nothing on screen — long enough to tap
// again (links-app-21). It now says "Building the link…" and holds the button, and gives that a frame
// to PAINT before the search starts. Every state the status beside the button passes through is
// recorded: without the frame, "Building…" is replaced in the same task and never seen.
test('links: Build the link says it is building, and holds the button until it has', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await seedSession(page, 'G. Miller');
    await page.addInitScript(() => {
        localStorage.setItem('myb_links_welcome_seen', '1');
        const w = /** @type {any} */ (window); w.__E2E = w.__E2E || {}; w.__E2E.docs = [];
    });
    await page.goto('/link-designer.html');
    await linksOpened(page);
    await page.evaluate(() => {
        const st = /** @type {HTMLElement} */ (document.getElementById('genStatus'));
        const btn = /** @type {HTMLButtonElement} */ (document.getElementById('genApplyBtn'));
        const seen = /** @type {any[]} */ ([]);
        new MutationObserver(() => seen.push({ text: st.textContent, shown: !st.hidden, held: btn.disabled }))
            .observe(st, { childList: true, characterData: true, subtree: true, attributes: true });
        /** @type {any} */ (window).__genSeen = seen;
    });
    await page.locator('#genApplyBtn').click();
    await clickDialogConfirm(page, '.dialog-overlay .dialog-btn-confirm');
    await expect(page.locator('#genStatus')).toContainText('Link built');
    const seen = await page.evaluate(() => /** @type {any} */ (window).__genSeen);
    expect(seen.some((/** @type {any} */ s) => s.text === 'Building the link…' && s.shown && s.held),
        `"Building the link…" shown, with the button held — states seen: ${JSON.stringify(seen)}`).toBe(true);
    await expect(page.locator('#genApplyBtn'), 'and released once it has built').toBeEnabled();
});

// ── The families that carry a 30px COMMITMENT keep it (v22.65) ─────────────────────────────────
// The sweep above is the app's enforced floor: 24px, WCAG 2.2 SC 2.5.8 AA, applied everywhere.
// This is narrower and stricter, and it exists because 24 is a floor rather than a target.
//
// Two Link Designer control families have a documented 30px commitment under a coarse pointer: the paint
// chips (v22.61, "the primary control on the page") and the design/saved-set action rows (v22.65) —
// today the saved staffing setups' buttons (`.btn-set`) and the design actions, which moved into the
// ··· More sheet with the v23.30 masthead (`#designMoreContent .dm-menu-btn`).
// The set buttons were left at 25px by the first pass — clearing the enforced floor by ONE PIXEL, in a
// row of identically sized neighbours, one of which is `Delete`: a destructive act on shared work
// with no bin behind a saved SET.
//
// A single pixel of margin is not a margin. Without this, restoring the old padding puts them back
// to 25px and the sweep above stays green, which is precisely how the first pass missed them.
// Probes with `elementFromPoint` for the reason the sweep's own header gives: several targets here
// are expanded by a pseudo-element and a box measurement cannot see it.
//
// EVERY FAMILY MUST BE FOUND (18 Dec 2026). This probed four design-button classes the v23.30 masthead had
// removed, and an empty `querySelectorAll` was skipped in silence, so half the guarantee was checked by
// nothing. Each selector now has to reach at least one probeable control, so a renamed class fails here.
test('links: the 30px control families keep their target @a11y', async ({ page }, info) => {
    // The Pixel, in either of its projects: this spec runs in `mobile-chrome-paused` while the page is paused.
    test.skip(!['mobile-chrome', 'mobile-chrome-paused'].includes(info.project.name), 'a thumb, not a mouse');
    await page.setViewportSize({ width: 360, height: 900 });   // the reported device width
    await seedContractTargets(page);
    await seedSession(page, 'G. Miller');
    await page.addInitScript(() => { localStorage.setItem('myb_links_welcome_seen', '1'); });
    await page.goto('/link-designer.html');
    await expect(page.locator('#generatorToggleHeader')).toBeVisible();
    await page.locator('#genApplyBtn').click();
    await clickDialogConfirm(page, '.dialog-overlay .dialog-btn-confirm');
    await expect(page.locator('#linksSaveRow')).toBeVisible();
    // The confirm is GONE, waited for rather than slept past (test audit, 7 Nov 2026 — this was a
    // 400ms wait). The probe below hit-tests with `elementFromPoint` and skips anything covered, so
    // a dialog still fading out over the page would turn every chip it covers into "unprobeable" and
    // pass. The dialog's node is removed once its close has landed (overlay.js).
    await expect(page.locator('.dialog-overlay')).toHaveCount(0);

    /** Each selector's probeable controls, and any under 30px either way. @param {string[]} selectors */
    const measure = (selectors) => page.evaluate(async (sels) => {
        const sleep = (ms) => new Promise(r => setTimeout(r, ms));
        const probe = (el) => {
            const b = el.getBoundingClientRect();
            const cx = Math.round(b.left + b.width / 2), cy = Math.round(b.top + b.height / 2);
            const owns = (x, y) => { const t = document.elementFromPoint(x, y); return !!t && (t === el || el.contains(t)); };
            if (!owns(cx, cy)) return null;
            let u = 0, d = 0, l = 0, r = 0;
            while (u < 50 && owns(cx, cy - u - 1)) u++;
            while (d < 50 && owns(cx, cy + d + 1)) d++;
            while (l < 80 && owns(cx - l - 1, cy)) l++;
            while (r < 80 && owns(cx + r + 1, cy)) r++;
            return { w: l + r + 1, h: u + d + 1 };
        };
        const small = [], found = /** @type {Record<string, number>} */ ({});
        for (const sel of sels) {
            found[sel] = 0;
            for (const el of document.querySelectorAll(sel)) {
                if (getComputedStyle(el).visibility === 'hidden') continue;
                const b0 = el.getBoundingClientRect();
                if (!b0.width || !b0.height) continue;
                el.scrollIntoView({ block: 'center', behavior: 'instant' });
                await sleep(30);
                const t = probe(el);
                // Unprobeable (covered or off-screen) is not a failure — the sweep above owns that
                // case, and reporting it here would be a false alarm in the guard, not a finding.
                if (!t) continue;
                found[sel] += 1;
                if (t.w < 30 || t.h < 30) small.push(`${sel}[${(el.textContent || '').trim().slice(0, 12)}] = ${t.w}x${t.h}`);
            }
        }
        return { found, small: [...new Set(small)] };
    }, selectors);

    const onPage = await measure(['.brush-chip', '.btn-set']);
    await openDesignSheet(page);
    const inSheet = await measure(['#designMoreContent .dm-menu-btn']);
    for (const [sel, n] of Object.entries({ ...onPage.found, ...inSheet.found })) {
        expect(n, `${sel} reached no control to measure, so this family is checked by nothing — renamed, or not drawn`).toBeGreaterThan(0);
    }
    expect([...onPage.small, ...inSheet.small], 'these families carry a 30px commitment, not the 24px floor').toEqual([]);
});

// ── The generator's numeric clauses stay in one piece on a phone (v19.65) ───────────────────────
// Two of the five line-order objectives carry an inline number — "at most [3] weeks", "at least [4]
// of 28". They were three loose flex children in a ~190px column, and on a COARSE pointer the box is
// 56×40 (the iOS-zoom + touch-target floor, which is not negotiable), so the row overflowed by ~8px
// and wrapped: "at most" on one line, then "[3]" and "weeks the same" — the tail landing flush under
// the lead-in, where it read as a separate statement rather than the end of the sentence. That is
// what the staff screenshot showed.
//
// This belongs on mobile-chrome and NOWHERE ELSE. The visual suite is a single fine-pointer project
// where the same box is 52×28 and the clause fits regardless — measured: deleting the fix leaves
// every visual test green. A screenshot could not police it anyway, since re-baselining just records
// whatever it wrapped to.
test('links: a numeric objective clause does not come apart on a phone', async ({ page }, info) => {
    test.skip(!isTouchProject(info), 'needs a real coarse pointer');
    // 360, not the suite's usual 390 — that is the reported device (1080px at DPR 3), and it is the
    // 30px that decided this. The clause fits at 390 and fragments at 360.
    await page.setViewportSize({ width: 360, height: 900 });
    await seedSession(page, 'G. Miller');
    await page.addInitScript(() => { localStorage.setItem('myb_links_welcome_seen', '1'); });
    await page.goto('/link-designer.html');
    // Opened, then the card opened — no sleep after (test audit, 7 Nov 2026): `.open` is
    // `display: block`, so the clause is laid out the moment the class is on.
    await linksOpened(page);
    await page.evaluate(() => document.getElementById('generatorBody')?.classList.add('open'));

    // Measured on the RENDERED RESULT, not on the mechanism that produces it. The obvious version of
    // this test — "the `.gen-obj-numctl` wrapper is no taller than its own input" — is dead code:
    // the wrapper is an `inline-flex` inside a `flex-wrap: wrap` parent, so the parent always wraps
    // ahead of it and the group can never come apart while it exists. Measured at 390, 360 and 300,
    // with the long copy and with the grouping disabled: green every time. It would only ever have
    // caught the wrapper being DELETED, and it would have reported that as a count mismatch.
    //
    // So compare the two things the bug actually separated: the number box, and the words after it.
    // Same line ⇒ one phrase. Different lines ⇒ the tail is orphaned under the lead-in, which is the
    // reported render. This holds whatever the fix is implemented with.
    const clause = await page.evaluate(() => [...document.querySelectorAll('.gen-obj-num input')].map((input) => {
        // The next thing that RENDERS — skipping comments, which occupy no space but do occupy
        // `nextSibling`. A markup comment placed between the input and its tail made this probe
        // measure an empty range and report the clause as broken when it was not (v19.98).
        let after = input.nextSibling;
        while (after && after.nodeType === Node.COMMENT_NODE) after = after.nextSibling;
        const r = document.createRange();
        r.selectNodeContents(/** @type {Node} */ (after));
        return { input: input.getBoundingClientRect(), tail: r.getBoundingClientRect(), text: after?.textContent };
    }));
    // THREE since v20.02 (the run cap joined variety and long weekends). Asserted as a count rather
    // than a floor so that adding a fourth numeric objective lands HERE — the loop below is the only
    // thing checking that a number and the words qualifying it stay on one line at 360px, and a new
    // one arriving unchecked is exactly how the v19.65 fragmentation shipped.
    expect(clause.length, 'every numeric objective clause must be measured').toBe(3);
    for (const c of clause) {
        expect(c.text?.trim(), 'the number is followed by the words it qualifies').toBeTruthy();
        // Vertical centres within half a line of each other = the same line.
        const gap = Math.abs((c.tail.top + c.tail.bottom) / 2 - (c.input.top + c.input.bottom) / 2);
        expect(gap, `"${c.text?.trim()}" must sit beside its number, not on the line below`)
            .toBeLessThan(10);
    }
});

// ── The grid keeps its day headers from 768px up (v19.77) ───────────────────────────────────────
// The wrapper is `overflow-x: auto` below its breakpoint so the 592px table can scroll inside a
// narrow card — but `overflow-x: auto` makes it a SCROLL CONTAINER whether or not anything
// overflows, and `position: sticky` resolves against the nearest one. With the breakpoint at 1024
// the header was therefore inert from 768 to 1023 while scrolling NOTHING: measured, the content
// fits its box at 768 (684/684), 834 (720/720) and 1000 (876/876).
//
// That band is iPad portrait, which is the device this workspace's own first-visit notice
// recommends — so it is worth a test rather than a comment. Neither project's default viewport
// lands in it, which is exactly why nothing caught it.
test('links: the grid day-headers stick from 768px up, where the table already fits', async ({ page }) => {
    await seedSession(page, 'G. Miller');
    await page.addInitScript((lines) => {
        localStorage.setItem('myb_links_welcome_seen', '1');
        const w = /** @type {any} */ (window); w.__E2E = w.__E2E || {};
        /** @type {any} */ const pat = {};
        for (let i = 1; i <= lines; i++) {
            pat[String(i)] = { sun: 'RD', mon: '06:20-14:20', tue: '06:20-14:20', wed: '06:20-14:20',
                thu: '06:20-14:20', fri: '06:20-14:20', sat: 'RD' };
        }
        w.__E2E.docs = [{ id: 'd1', name: 'A', patterns: pat, updatedAt: 1750000000000, updatedBy: 'S. Siexample' }];
    }, ROTATING_LINES);

    for (const width of [768, 834, 1024]) {
        await page.setViewportSize({ width, height: 900 });
        await page.goto('/link-designer.html');
        await expect(page.locator('#linksGridBodyRows tr')).toHaveCount(ROTATING_LINES);
        const m = await page.evaluate(() => {
            const wrap = /** @type {Element} */ (document.querySelector('.link-designer-grid-wrapper'));
            const th = /** @type {Element} */ (document.querySelector('.link-designer-grid thead th'));
            const before = th.getBoundingClientRect().top;
            window.scrollTo(0, 400);
            const after = th.getBoundingClientRect().top;
            window.scrollTo(0, 0);
            return {
                overflowX: getComputedStyle(wrap).overflowX,
                fits: wrap.scrollWidth <= wrap.clientWidth + 1,
                movedWithPage: Math.abs((before - after) - 400) < 5,
            };
        });
        // The premise: at these widths there is nothing to scroll horizontally, so making the
        // wrapper a scroll container buys nothing and costs the header.
        expect(m.fits, `at ${width}px the table should already fit its wrapper`).toBe(true);
        expect(m.overflowX, `at ${width}px the wrapper must not be a scroll container`).toBe('visible');
        expect(m.movedWithPage, `at ${width}px the day header must STICK, not scroll away`).toBe(false);
    }
});

// ── Opening a card in code must move the chevron and the ARIA with it (v19.70) ──────────────────
// `initCardCollapse` only syncs `aria-expanded` on a real click, so anything that opens a card
// programmatically has to do it by hand. `renderGrid`'s auto-expand did; the v19.66 empty-state
// button did not — it added `.open` to the body and left the chevron pointing collapsed with
// `aria-expanded="false"` over an open card.
//
// It stayed invisible because on the default path `renderGrid` has usually opened the generator
// already, so the button's own open is a no-op. You only see it by COLLAPSING the card first,
// which is what this test does. Both sites now share `_openGenerator`.
test('links: the empty-state button opens the generator with its chevron and ARIA in step', async ({ page }) => {
    await seedSession(page, 'G. Miller');
    await page.addInitScript(() => {
        localStorage.setItem('myb_links_welcome_seen', '1');
        const w = /** @type {any} */ (window); w.__E2E = w.__E2E || {}; w.__E2E.docs = [];
    });
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/link-designer.html');
    await expect(page.locator('#linksEmptyGenerate')).toBeVisible();

    // Collapse it by hand — the state in which the button's own open actually does something.
    await page.locator('#generatorChevron').click();
    await expect(page.locator('#generatorBody')).not.toHaveClass(/open/);

    await page.locator('#linksEmptyGenerate').click();
    await expect(page.locator('#generatorBody')).toHaveClass(/open/);
    // The two that drifted. A body open behind a collapsed chevron is a visual contradiction; the
    // ARIA is the half a sighted reviewer would never catch.
    await expect(page.locator('#generatorChevron')).toHaveClass(/open/);
    await expect(page.locator('#generatorChevron')).toHaveAttribute('aria-expanded', 'true');
});

// ── "24-line" is one word to a reader (polish round 2) ──────────────────────────────────────────
// The empty state's sentence broke after the hyphen — "…start from an empty 24-" / "line grid." — at
// 320 and 390px. The count is stamped from ROTATING_LINES, so the phrase is kept whole by a span
// around the rendered count and "-line", not by a literal. One client rect per span = one line.
test('links: the empty state never splits the "N-line" phrase across lines', async ({ page }) => {
    await seedSession(page, 'G. Miller');
    await page.addInitScript(() => {
        localStorage.setItem('myb_links_welcome_seen', '1');
        const w = /** @type {any} */ (window); w.__E2E = w.__E2E || {}; w.__E2E.docs = [];
    });
    for (const width of [320, 390]) {
        await page.setViewportSize({ width, height: 900 });
        await page.goto('/link-designer.html');
        await expect(page.locator('#linksEmptyState')).toBeVisible();
        const phrase = page.locator('#linksEmptyMsg .link-designer-nowrap');
        await expect(phrase).toHaveText(`${ROTATING_LINES}-line`);
        const lines = await phrase.evaluate(el => {
            const r = document.createRange();
            r.selectNodeContents(el);
            return new Set([...r.getClientRects()].filter(x => x.width > 0).map(x => Math.round(x.top))).size;
        });
        expect(lines, `at ${width}px "${ROTATING_LINES}-line" must sit on one line`).toBe(1);
    }
});

// ── WHAT A PRESS FROM THE EMPTY STATE SAYS, IT SAYS WHERE IT CAN BE SEEN (17 Nov 2026) ──────────────────
// With no design open the save row is hidden, and "Start with a blank grid" reported into it: a refused name, a
// failed create and "Creating…" all went nowhere. The empty state carries its own line now.
test('links: "Start with a blank grid" says what happened on the empty state, and the line goes once a design opens', async ({ page }) => {
    await seedSession(page, 'G. Miller');
    await page.addInitScript(() => {
        localStorage.setItem('myb_links_welcome_seen', '1');
        const w = /** @type {any} */ (window); w.__E2E = w.__E2E || {}; w.__E2E.docs = [];
    });
    await page.goto('/link-designer.html');
    await expect(page.locator('#linksEmptyNew')).toBeVisible();
    await expect(page.locator('#linksSaveRow'), 'premise: no design open, so the save row is hidden').toBeHidden();
    const status = page.locator('#linksEmptyStatus');

    await page.locator('#linksEmptyNew').click();
    await page.locator('.dialog-overlay .dialog-input').fill(PROPOSALS[0].name.toUpperCase());
    await clickDialogConfirm(page, '.dialog-overlay .dialog-btn-confirm');
    await expect(status).toBeVisible();
    await expect(status).toContainText(`There is already a shortlisted proposal called “${PROPOSALS[0].name}”`);
    await expect(page.locator('.dialog-overlay'), 'the name prompt has closed').toHaveCount(0);

    await page.evaluate(() => { /** @type {any} */ (window).__E2E.addDocHold = true; });   // the server is slow to answer
    await page.locator('#linksEmptyNew').click();
    await page.locator('.dialog-overlay .dialog-input').fill('Option N');
    await clickDialogConfirm(page, '.dialog-overlay .dialog-btn-confirm');
    await expect(status).toHaveText('Creating “Option N”…');
    await page.evaluate(() => /** @type {any} */ (window).__E2E.releaseAddDoc());
    await expect(activeDesignName(page)).toHaveText('Option N');
    await expect(page.locator('#linksEmptyState')).toBeHidden();
    await expect(status, 'answered, so the empty state keeps no old line').toHaveText('');
});

// ── The generator card has ONE left edge on desktop (v19.67)─────────────────────────────────────
// v19.66 centred `.generator-form` to split the 440px of dead space beside it, and left the intro
// prose where it was — so the card ended up with TWO left edges: the intro ran 122→778 while the
// table, objectives, action links and Generate button all ran 310→970. Nearly the same WIDTH
// (656 vs 660), 188px apart, which reads as a mistake rather than as hierarchy.
//
// A screenshot would not police this reliably: the baseline is a whole-card capture, and a
// re-baseline records whatever the alignment happens to be. Measuring the left edges does.
test('links: the generator card lines up on one left edge at desktop width', async ({ page }, info) => {
    // Both phone projects, not one: this skipped mobile-chrome and then RAN on mobile-safari,
    // which forced a 1280 viewport and measured the same desktop layout a second time. A
    // project gate should name the class of device, not one member of it.
    test.skip(isTouchProject(info), 'the shared column only applies at >=1024px');
    // v20.98: the generator refuses targets that cannot pay the contracted week, and the
    // roster seed cannot at this rotation — so a spec that generates brings work with it.
    await seedContractTargets(page);
    await seedSession(page, 'G. Miller');
    await page.addInitScript(() => { localStorage.setItem('myb_links_welcome_seen', '1'); });
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/link-designer.html');
    // Opened, then the card opened — no sleep after (test audit, 7 Nov 2026; see the helper).
    await linksOpened(page);
    await page.evaluate(() => document.getElementById('generatorBody')?.classList.add('open'));

    const edges = await page.evaluate(() => {
        /** @type {Record<string, number>} */
        const out = {};
        for (const [name, sel] of [
            ['intro', '#generatorCard .link-designer-desc'], ['table', '.gen-slot-table'],
            ['objectives', '.gen-objectives'], ['actions', '.gen-actions'], ['generate', '#genApplyBtn'],
        ]) {
            const el = document.querySelector(sel);
            if (el) out[name] = Math.round(el.getBoundingClientRect().left);
        }
        return out;
    });
    const names = Object.keys(edges);
    expect(names.length, 'every part of the generator must be measurable').toBe(5);
    const [first, ...rest] = names;
    for (const n of rest) {
        expect(Math.abs(edges[n] - edges[first]),
            `"${n}" starts at ${edges[n]} but "${first}" starts at ${edges[first]} — the card has two left edges`)
            .toBeLessThanOrEqual(1);
    }
});

// ── A sticky header is only sticky against the right scroll container (v19.66) ───────────────────
// The generator's `thead th` carries `position: sticky`, and at ≥768px it works: the wrapper is
// `overflow-x: visible`, so the sticky offset is the page. Below 768px the wrapper sets
// `overflow-x: auto` to scroll the 443px table inside a 306px card — and per spec, when one
// overflow axis is not `visible` the other computes to `auto`. So the wrapper becomes a vertical
// scroll container as tall as its own content, and the header sticks to a box that never scrolls
// vertically. It reads as correct in the stylesheet and does nothing.
//
// This test does not demand it work on mobile — that needs a `max-height` and a nested scrollbox
// around the primary creation path, which is a UX decision nobody has taken. It pins the two facts
// that make the situation legible, so the boundary cannot be claimed away: the declaration is
// there, and the mobile wrapper really is a scroll container in BOTH axes. If someone later makes
// it work on a phone, the second assertion is what will fail and send them to the note in
// link-designer.css rather than letting them assume it had been working all along.
test('links: the generator header is sticky on desktop, and provably not on mobile', async ({ page }, info) => {
    await seedSession(page, 'G. Miller');
    await page.addInitScript(() => { localStorage.setItem('myb_links_welcome_seen', '1'); });
    // EVERY touch project takes the phone branch (whole-app review, I10): this said 'mobile-chrome',
    // so under mobile-safari the test forced a desktop viewport and the phone assertion below never
    // once ran on Safari's engine — one engine, reading as covering touch.
    const phone = isTouchProject(info);
    await page.setViewportSize(phone ? { width: 390, height: 844 } : { width: 1280, height: 900 });
    await page.goto('/link-designer.html');
    // Opened, then the card opened — no sleep after (test audit, 7 Nov 2026; see the helper).
    await linksOpened(page);
    await page.evaluate(() => document.getElementById('generatorBody')?.classList.add('open'));

    const m = await page.evaluate(() => {
        const wrap = /** @type {Element} */ (document.querySelector('.gen-slot-table-wrap'));
        const th = /** @type {Element} */ (document.querySelector('.gen-slot-table thead th'));
        const w = getComputedStyle(wrap);
        return { pos: getComputedStyle(th).position, ox: w.overflowX, oy: w.overflowY };
    });
    expect(m.pos, 'the sticky declaration must be present at every width').toBe('sticky');

    if (phone) {
        // The wrapper scrolls horizontally, which forces the vertical axis too — this is WHY the
        // header cannot stick to the page here.
        expect(m.ox, 'the narrow wrapper scrolls the table horizontally').toBe('auto');
        expect(m.oy, 'and so becomes a vertical scroll container — the reason sticky is inert here').toBe('auto');
    } else {
        // Not a scroll container ⇒ the sticky offset is the page ⇒ the header actually sticks.
        expect(m.ox, 'at >=768px the wrapper must not be a scroll container, or sticky breaks').toBe('visible');
    }
});

// ── THE GRID CELL EDITOR OPENS THE APP'S OWN SHEET (v23.38) ───────────────────────────────────
//
// It used to replace the cell's button with a native `<select>`, focused on the next frame and
// restored on blur — so the popup a designer chose a shift from was the OS's, in the one card on
// this page where the app draws every other pixel. Nothing about the CLOSED cell changed, which is
// why only driving the open state can see it.
//
// The three assertions are the three things the swap-out used to do and no longer has to: the cell
// is never taken apart (its button survives the whole interaction), a dismissed sheet leaves the
// value alone (there was a `committed` flag and a blur guard for this), and a pick applies.
test('links: editing a grid cell uses the app sheet, and cancelling changes nothing',
    async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 1000 });
    await seedSession(page, 'G. Miller');
    await page.addInitScript((lines) => {
        localStorage.setItem('myb_links_welcome_seen', '1');
        const w = /** @type {any} */ (window); w.__E2E = w.__E2E || {};
        /** @type {any} */ const pat = {};
        for (let i = 1; i <= lines; i++) {
            pat[String(i)] = { sun: 'RD', mon: '06:20-14:20', tue: '06:20-14:20', wed: 'RD',
                thu: '15:15-23:55', fri: '15:15-23:55', sat: 'RD' };
        }
        w.__E2E.docs = [{ id: 'd1', name: 'Option A', patterns: pat, updatedAt: 1750000000000, updatedBy: 'S. Siexample' }];
    }, ROTATING_LINES);
    await page.goto('/link-designer.html');
    await expect(page.locator('#linksGridBodyRows tr')).toHaveCount(ROTATING_LINES);

    const cellBtn = page.locator('tr[data-pos="1"] .shift-cell-btn').first();
    await expect(cellBtn).toHaveText('RD');
    await cellBtn.click();

    // No native control anywhere — that is the change. And the cell's own button is still there.
    const sheet = page.locator('.picker-sheet-overlay');
    await expect(sheet).toBeVisible();
    expect(await page.locator('.shift-cell-select').count(),
        'the cell must not be swapped for a native select').toBe(0);
    await expect(cellBtn, 'the cell is not taken apart to be edited').toBeVisible();

    // The current value is marked, so the sheet says what the cell already holds.
    await expect(page.locator('.picker-opt[data-value="RD"]')).toHaveAttribute('aria-current', 'true');
    // And pointing at it keeps it marked (v25.20): the hover rule out-ranked the current row's tint, so
    // on a desktop the ticked row went grey under the pointer — the one row wearing the page's colour.
    const currentRow = page.locator('.picker-opt[data-value="RD"]');
    // A colour read mid-transition is an interpolation, not either end of it — so each read waits
    // for the row's own transitions to FINISH (the Web Animations API lists CSS transitions), where
    // these were two 250ms sleeps "past the row's fast background transition" (test audit, 7 Nov 2026).
    const settledBackground = () => currentRow.evaluate(async el => {
        await Promise.all(el.getAnimations().map(a => a.finished));
        return getComputedStyle(el).backgroundColor;
    });
    await page.mouse.move(1, 1);
    const tint = await settledBackground();
    expect(tint, 'the current row is tinted').not.toBe('rgba(0, 0, 0, 0)');
    await currentRow.hover();
    expect(await settledBackground(), 'hover keeps the tint').toBe(tint);

    // Dismissing changes nothing. The old editor needed a flag and a blur listener to guarantee
    // this; now it is true because nothing was destroyed in the first place.
    await page.keyboard.press('Escape');
    await expect(sheet).toBeHidden();
    // A pick is applied once the sheet's close has LANDED — the fade AND the echo of its own
    // `history.back()` (select-sheet.js → overlay.js). So wait for that landing, the moment a pick
    // would have been written, rather than 400ms "past the post-fade window" (test audit,
    // 7 Nov 2026): the sheet's history entry is gone only once the echo has arrived.
    await expect.poll(() => page.evaluate(() => !!history.state?.mybOverlay),
        { message: 'the sheet\'s close never landed' }).toBe(false);
    await expect(cellBtn).toHaveText('RD');

    // And a pick applies.
    await cellBtn.click();
    await page.locator('.picker-opt[data-value="SPARE"]').click();
    await expect(cellBtn).toHaveText('SP');
});

// THE SHEET'S SEARCH BOX SAYS WHAT IT SEARCHES (whole-app fix, Nov 2026 — shared-ui-5, lead-5). The
// sheet's title is the CELL, "Line 1 · Sun", which names a place rather than the list, so the box was
// called "Search line 1 · sun" and then, by the shared rule for a title that is not plain words, just
// "Search". The coordinator knows what the list holds, and names the box itself.
test('links: the shift sheet\'s search box is called "Search shift times"', async ({ page }) => {
    await openWindowDesign(page);
    await page.locator('tr[data-pos="1"] .shift-cell-btn').first().click();
    const box = page.locator('.picker-sheet .picker-search-input');
    await expect(box, 'premise: the shift list is long enough to be given a search box').toBeVisible();
    await expect(box).toHaveAccessibleName('Search shift times');
});

// A PRINT ENDS AT THE READER'S NEXT TOUCH (Nov 2026, link-designer-print.js rule 4). iOS sends no `afterprint` for AirPrint and
// its sheet need not change the page's visibility, so the workspace stayed expanded, prepared, for good — the next
// Print then re-used the old snapshot. The stub here prints and sends nothing after, as AirPrint does.
test('links: a print that sends no afterprint is over at the reader\'s next touch', async ({ page }) => {
    await page.addInitScript(() => { window.print = () => { window.dispatchEvent(new Event('beforeprint')); }; });
    await openLinksWithDesign(page);
    const closed = page.locator('#checksContent details:not([open])');
    const before = await closed.count();
    expect(before, 'the premise: the checks card has collapsed disclosures').toBeGreaterThan(0);
    await page.locator('#linksPrintBtn').click();
    await expect(closed, 'opened for paper').toHaveCount(0);
    await page.mouse.click(5, 5);   // the reader is back
    await expect(closed, 'put back as the reader left them').toHaveCount(before);
});

test('links: the print button prints, and a work-in-progress sheet says so', async ({ page }) => {
    // The print CSS and the beforeprint/afterprint machinery have existed since v12.37; until v19.62
    // the only way to reach them was the browser menu, which an installed PWA often does not expose.
    //
    // The half worth testing hardest is the MASTHEAD. It states provenance ("Last saved by X") from
    // the SAVED Firestore doc, while the grid prints the LIVE in-memory patterns — so printing with
    // unsaved edits produced a sheet showing your changes under somebody else's name. That sheet
    // goes to the assessing manager.
    await page.setViewportSize({ width: 1280, height: 1000 });
    await seedSession(page, 'G. Miller');
    await page.addInitScript((lines) => {
        localStorage.setItem('myb_links_welcome_seen', '1');
        const w = /** @type {any} */ (window); w.__E2E = w.__E2E || {};
        /** @type {any} */ const pat = {};
        for (let i = 1; i <= lines; i++) {
            pat[String(i)] = { sun: 'RD', mon: '06:20-14:20', tue: '06:20-14:20', wed: 'RD',
                thu: '15:15-23:55', fri: '15:15-23:55', sat: 'RD' };
        }
        w.__E2E.docs = [{ id: 'd1', name: 'Option A', patterns: pat, updatedAt: 1750000000000, updatedBy: 'S. Siexample' }];
        // A real print dialog would hang headless Chromium. Stub it, but still fire `beforeprint` —
        // the masthead stamp and the open-every-`details` handler hang off that event, so a stub
        // that skipped it would test the button and none of the behaviour behind it.
        w.__printed = 0;
        window.print = () => { w.__printed++; window.dispatchEvent(new Event('beforeprint')); };
    }, ROTATING_LINES);
    await page.goto('/link-designer.html');
    await expect(page.locator('#linksGridBodyRows tr')).toHaveCount(ROTATING_LINES);

    const btn = page.locator('#linksPrintBtn');
    await expect(btn).toBeVisible();
    await btn.click();
    expect(await page.evaluate(() => /** @type {any} */ (window).__printed)).toBe(1);

    const clean = await page.locator('#printDesignName').innerText();
    expect(clean).toContain('Last saved by S. Siexample');
    expect(clean, 'a saved design must not claim unsaved changes').not.toContain('unsaved changes');

    // Now dirty the design and print again. The cell editor opens the app's own sheet since
    // v23.38 — `__custom__` is excluded because picking it opens a prompt dialog rather than
    // setting a value, and `.is-current` because re-picking the open one is a no-op by design.
    await page.locator('tr[data-pos="1"] .shift-cell-btn').first().click();
    await page.locator('.picker-sheet .picker-opt[data-value]:not(.is-current)'
        + ':not([data-value="__custom__"])').first().click();
    // Wait for the edit to LAND, not merely for the sheet to shut — the pick is applied after the
    // overlay's fade. (`#printDesignName` cannot be polled for this: it is stamped by the
    // `beforeprint` handler, so it still holds the previous print's text until the button below.)
    await expect(page.locator('tr[data-pos="1"] .shift-cell-btn').first()).toHaveText('SP');
    await btn.click();
    expect(await page.locator('#printDesignName').innerText(),
        'a sheet printed mid-edit must say so, or it misattributes the design')
        .toContain('includes unsaved changes');

    // The button is chrome, not content — it must not appear on the paper, and the grid must still
    // fit the one sheet the whole print layout is built around (718px printable, A4 landscape).
    // MEASURED AT THE SHEET'S OWN WIDTH, 1047px (A4 landscape less two 1cm margins, at 96 per inch): at the 1280px
    // window this test used to measure, the masthead wrapped less and the check passed a sheet that printed its last
    // lines overleaf (link audit, 16 Dec 2026).
    await page.setViewportSize({ width: 1047, height: 718 });
    await page.emulateMedia({ media: 'print' });
    const printed = await page.evaluate(() => ({
        row: getComputedStyle(/** @type {any} */ (document.getElementById('linksSaveRow'))).display,
        gridH: Math.round(/** @type {any} */ (document.getElementById('linksGridCard')).getBoundingClientRect().height),
    }));
    expect(printed.row).toBe('none');
    expect(printed.gridH, 'the rotation must stay on ONE sheet').toBeLessThanOrEqual(718);
});

// THE ONE-SHEET PROMISE, AT ITS WORST CASE (link audit, 16 Dec 2026): the longest name a design may have, unsaved
// changes, and a design saved against a longer rotation. The over-length notice used to print, 52px of it, and a
// two-line masthead put the last lines on a second sheet. The notice now stays on screen and the masthead says it.
test('links: the worst-case design still prints on one A4 sheet, and its surplus lines are named on the paper', async ({ page }) => {
    const { MAX_DESIGN_NAME } = await import('../link-designer-design-naming.js');
    const name = 'The proposal with the longest name a designer may give one, for the December roster change. '
        .repeat(3).slice(0, MAX_DESIGN_NAME).trim();
    await page.setViewportSize({ width: 1047, height: 718 });
    await seedSession(page, 'G. Miller');
    await page.addInitScript(([lines, name]) => {
        localStorage.setItem('myb_links_welcome_seen', '1');
        const w = /** @type {any} */ (window); w.__E2E = w.__E2E || {};
        /** @type {any} */ const pat = {};
        for (let i = 1; i <= lines; i++) {
            pat[String(i)] = { sun: 'RD', mon: '06:20-14:20', tue: '06:20-14:20', wed: 'RD',
                thu: '15:15-23:55', fri: '15:15-23:55', sat: i % 5 === 0 ? 'SPARE' : 'RD' };
        }
        w.__E2E.docs = [{ id: 'd1', name, patterns: pat, updatedAt: 1750000000000, updatedBy: 'S. Siexample' }];
        window.print = () => { window.dispatchEvent(new Event('beforeprint')); };
    }, /** @type {[number, string]} */ ([ROTATING_LINES + 2, name]));
    await page.goto('/link-designer.html');
    await expect(page.locator('#linksGridBodyRows tr')).toHaveCount(ROTATING_LINES);
    await expect(page.locator('#linksOverLengthNotice'), 'the premise: a design holding surplus lines').toBeVisible();
    await page.locator('tr[data-pos="1"] .shift-cell-btn').first().click();
    await page.locator('.picker-sheet .picker-opt[data-value]:not(.is-current):not([data-value="__custom__"])').first().click();
    await expect(page.locator('#linksSaveBtn'), 'the premise: unsaved changes').toBeEnabled();
    await page.locator('#linksPrintBtn').click();
    const mast = page.locator('#printDesignName');
    await expect(mast).toContainText('includes unsaved changes');
    await expect(mast).toContainText(`lines up to ${ROTATING_LINES + 2} are stored: lines ${ROTATING_LINES + 1}–${ROTATING_LINES + 2} are not shown or counted here`);

    await page.emulateMedia({ media: 'print' });
    const printed = await page.evaluate(() => ({
        notice: getComputedStyle(/** @type {Element} */ (document.getElementById('linksOverLengthNotice'))).display,
        gridH: Math.round(/** @type {any} */ (document.getElementById('linksGridCard')).getBoundingClientRect().height),
        mastLines: Math.round(/** @type {any} */ (document.querySelector('.print-design-title')).getBoundingClientRect().height),
    }));
    expect(printed.notice, 'the over-length notice stays on screen: the masthead says it on paper').toBe('none');
    expect(printed.mastLines, 'the premise: the name takes more than one line').toBeGreaterThan(30);
    expect(printed.gridH, 'the rotation, its totals and their key on ONE sheet (718px printable)').toBeLessThanOrEqual(718);
});

// THE PAPER AND THE SCREEN READ ONE "HIGHEST LINE" (LD2-1, whole-app check, Dec 2026). The coordinator handed the
// masthead the COUNT of keys, so a design saved against a longer rotation and missing some early lines — fewer keys than
// the rotation, a surplus all the same — printed nothing about the lines the screen's notice named.
test('links: a SPARSE design saved against a longer rotation names its surplus on the printed sheet, as on screen', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await seedSession(page, 'G. Miller');
    await page.addInitScript((lines) => {
        localStorage.setItem('myb_links_welcome_seen', '1');
        const w = /** @type {any} */ (window); w.__E2E = w.__E2E || {};
        /** @type {any} */ const pat = {};
        for (const i of [...Array.from({ length: lines - 6 }, (_, k) => k + 1), lines + 1, lines + 2]) {
            pat[String(i)] = { sun: 'RD', mon: '06:20-14:20', tue: 'RD', wed: 'RD', thu: 'RD', fri: 'RD', sat: 'RD' };
        }
        // Saved recently: an old save with nothing on the last lines of the rotation would be moved to the bin on open.
        w.__E2E.docs = [{ id: 'd1', name: 'Sparse', patterns: pat, updatedAt: Date.now(), updatedBy: 'S. Siexample' }];
        window.print = () => { window.dispatchEvent(new Event('beforeprint')); };
    }, ROTATING_LINES);
    await page.goto('/link-designer.html');
    await expect(page.locator('#linksOverLengthNotice')).toContainText(`holds lines up to ${ROTATING_LINES + 2}`);
    await page.locator('#linksPrintBtn').click();
    await expect(page.locator('#printDesignName'))
        .toContainText(`lines up to ${ROTATING_LINES + 2} are stored: lines ${ROTATING_LINES + 1}–${ROTATING_LINES + 2} are not shown or counted here`);
});

// ── WHAT SATIN OUT-RANKED (link audit, 16 Dec 2026) ─────────────────────────────────────────────────────────────────
// `satinlinks` is in the markup, so Satin's rules (at (0,2,1) and up) beat most of the page's older ones, and several of
// those were the page's own fixes: the 44px touch targets, the hovers, one disabled Save face. Each lost silently, with
// the suite green, because nothing read the painted result. These do.

test('links on a phone: Save, Print and every grid cell reach 44px', async ({ page }, info) => {
    test.skip(!isTouchProject(info), 'a thumb\'s sizes');
    await openLinksWithDesign(page);
    await page.setViewportSize({ width: 390, height: 844 });
    const h = await page.evaluate(() => {
        const px = (/** @type {Element} */ el) => Math.round(el.getBoundingClientRect().height);
        return {
            save: px(/** @type {Element} */ (document.getElementById('linksSaveBtn'))),
            print: px(/** @type {Element} */ (document.getElementById('linksPrintBtn'))),
            cells: [...new Set([...document.querySelectorAll('#linksGridBodyRows .shift-cell-btn')].map(px))],
        };
    });
    expect(h.save, 'the sticky row\'s Save (it was 40px beside Print\'s 44)').toBeGreaterThanOrEqual(44);
    expect(h.print).toBeGreaterThanOrEqual(44);
    expect(h.cells, 'every cell: paint is rapid tapping').toEqual([44]);
});

test('links: the two disabled Saves wear one face, and ✎ stands right after the chevron', async ({ page }) => {
    await openLinksWithDesign(page);
    for (const width of [1280, 390]) {
        await page.setViewportSize({ width, height: 900 });
        const m = await page.evaluate(() => {
            const face = (/** @type {string} */ id) => {
                const cs = getComputedStyle(/** @type {Element} */ (document.getElementById(id)));
                return `${cs.backgroundColor} ${cs.color}`;
            };
            const r = (/** @type {string} */ s) => /** @type {Element} */ (document.querySelector(s)).getBoundingClientRect();
            return { top: face('linksSaveBtnTop'), row: face('linksSaveBtn'), gap: r('#designRenameBtn').left - r('.dm-chev').right,
                disabled: /** @type {HTMLButtonElement} */ (document.getElementById('linksSaveBtn')).disabled };
        });
        expect(m.disabled, 'the premise: nothing to save').toBe(true);
        expect(m.row, `${width}px: the SAME quiet "nothing to save" state (owner, 26 Sep 2026)`).toBe(m.top);
        // ✎ renames what the name names: beside it, not ~300px away at the end of the title column (owner, 16 Dec 2026).
        expect(m.gap, `${width}px: ✎ follows the chevron`).toBeGreaterThanOrEqual(0);
        expect(m.gap, `${width}px: ✎ follows the chevron`).toBeLessThanOrEqual(32);
    }
});

test('links: a mouse gets hover on every control Satin dresses', async ({ page }, info) => {
    test.skip(isTouchProject(info), 'hover is a fine pointer\'s');
    await seedContractTargets(page);
    await openLinksWithDesign(page);
    await page.evaluate(() => { document.getElementById('generatorBody')?.classList.add('open'); });
    /** What a control paints. @param {import('@playwright/test').Locator} loc */
    const paint = (loc) => loc.evaluate(el => { const cs = getComputedStyle(el); return `${cs.backgroundColor}|${cs.borderColor}|${cs.color}`; });
    for (const [name, target, painted] of /** @type {Array<[string, string, string]>} */ ([
        ['··· More', '#designMoreBtn', '#designMoreBtn'],
        ['✎', '#designRenameBtn', '#designRenameBtn'],
        ['Print', '#linksPrintBtn', '#linksPrintBtn'],
        ['Build the link', '#genApplyBtn', '#genApplyBtn'],
        ['an objective that is on (its box)', '#objGentle + .gen-obj-text', '#objGentle'],
        ['a "nothing to report" row', '.check-quiet-summary', '.check-quiet-summary'],
    ])) {
        const t = page.locator(target).first(), p = page.locator(painted).first();
        await t.scrollIntoViewIfNeeded();
        await page.mouse.move(0, 0);
        // The way back from any earlier hover has finished painting — waited for, not slept past (as the tests beside it).
        await p.evaluate(el => Promise.all(el.getAnimations().map(a => a.finished)));
        const before = await paint(p);
        await t.hover();
        await expect.poll(() => paint(p), `${name} answers a pointer`).not.toBe(before);
    }
});

test('links at larger text: the masthead keeps its status, and the grid keeps "Days worked"', async ({ page }) => {
    const { scaleText } = await import('./helpers.js');
    await openLinksWithDesign(page);
    // A phone at 1.3x: Save and ··· kept their width beside the status, which ended "Saved 15 June…".
    await page.setViewportSize({ width: 320, height: 700 });
    await scaleText(page, 1.3);
    const status = await page.evaluate(() => {
        const s = /** @type {HTMLElement} */ (document.querySelector('.dm-status-short'));
        const right = (/** @type {string} */ sel) => /** @type {Element} */ (document.querySelector(sel)).getBoundingClientRect().right;
        return { text: s.textContent, sw: s.scrollWidth, cw: s.clientWidth, page: document.documentElement.scrollWidth,
            actions: right('.dm-actions'), mast: right('#designMasthead') };
    });
    expect(status.text, 'the premise: a status to cut').toMatch(/^Saved /);
    expect(status.sw, `"${status.text}" is not cut short`).toBeLessThanOrEqual(status.cw);
    expect(status.actions, 'and Save and ··· are not pushed past the masthead\'s edge').toBeLessThanOrEqual(status.mast + 1);
    expect(status.page, 'and the page does not scroll sideways').toBeLessThanOrEqual(320);
    // An Android tablet on its side at 1.5x: the table ran 84px past its card, "Days worked" cut and unreachable.
    await page.goto('/link-designer.html');
    await page.setViewportSize({ width: 1280, height: 900 });
    await expect(page.locator('#linksGridBodyRows tr').first()).toBeVisible();
    await scaleText(page, 1.5);
    const grid = await page.evaluate(() => ({
        table: Math.round(/** @type {Element} */ (document.getElementById('linksGridTable')).getBoundingClientRect().right),
        box: Math.round(/** @type {Element} */ (document.getElementById('linksGridWrapper')).getBoundingClientRect().right),
    }));
    expect(grid.table, 'the last totals column inside its card').toBeLessThanOrEqual(grid.box + 1);
});

test('links: the objectives\' number boxes are not part of their switch, and an empty setups picker says its whole sentence', async ({ page }) => {
    await seedContractTargets(page);
    await openLinksWithDesign(page);
    await page.evaluate(() => { document.getElementById('generatorBody')?.classList.add('open'); });
    // A label may hold one control. Round the number box too, it was invalid HTML, and a tap on "weeks" switched the
    // objective off.
    for (const [box, num] of [['objVariety', 'objBlockTarget'], ['objMaxRun', 'objMaxRunTarget'], ['objLongWeekends', 'objLongTarget']]) {
        expect(await page.locator(`#${num}`).evaluate(el => el.closest('label')), `#${num} sits outside every label`).toBeNull();
        const words = page.locator(`#${num}`).locator('xpath=..');
        const b = /** @type {{ x: number, y: number, width: number, height: number }} */ (await words.boundingBox());
        await page.mouse.click(b.x + b.width - 4, b.y + b.height / 2);   // on its unit, beside the box
        await expect(page.locator(`#${box}`), `a tap on #${num}'s unit leaves its objective alone`).toBeChecked();
    }
    await page.locator('#objGentle + .gen-obj-text .gen-obj-title').click();
    await expect(page.locator('#objGentle'), 'the title still switches it').not.toBeChecked();
    // "No staffing setups saved y…" at 1280 (the picker was capped at 240px).
    const sets = await page.evaluate(() => {
        const face = /** @type {HTMLElement} */ (document.querySelector('#genSetSelectTrigger .fieldpick-face'));
        return { label: face.textContent, sw: face.scrollWidth, cw: face.clientWidth };
    });
    expect(sets.label, 'the premise: no setups saved').toMatch(/No staffing setups/);
    expect(sets.sw, `"${sets.label}" fits its picker, uncut`).toBeLessThanOrEqual(sets.cw);
});

test('links: the variety switch is what keeps you off one shift type for months', async ({ page }) => {
    // v20.98: the generator refuses targets that cannot pay the contracted week, and the
    // roster seed cannot at this rotation — so a spec that generates brings work with it.
    await seedContractTargets(page);
    // v19.59 settled each week and then laid the shift waves out in contiguous blocks, so moving one
    // line a week gave 11 straight weeks of mornings and 11 of afternoons — "a bit excessive and
    // would be unpopular" (owner). `gentle` made it worse rather than better, because the smallest
    // possible week-to-week step is no step at all: minimising it IS a block.
    //
    // The maths is unit-tested; what only a browser can prove is that the checkbox reaches
    // `reorderLines`. Read from the status line, which reports the before→after either way.
    await page.setViewportSize({ width: 1280, height: 1400 });
    await seedSession(page, 'G. Miller');
    await page.addInitScript(() => {
        localStorage.setItem('myb_links_welcome_seen', '1');
        const w = /** @type {any} */ (window); w.__E2E = w.__E2E || {}; w.__E2E.docs = [];
    });
    await page.goto('/link-designer.html');
    // No designs seeded, so the grid is empty until the first generate — wait on the generator. VISIBLE, not attached:
    // the button is in the static HTML, and the page around it stays hidden until access is decided (`auth-ready`),
    // which since v29.68 lands a beat after load — the workspace is a dynamic import (link-designer-boot.js), and a
    // click in that beat found a button with no box to click.
    await page.evaluate(() => { document.getElementById('generatorBody')?.classList.add('open'); });
    await expect(page.locator('#genApplyBtn')).toBeVisible();

    const blockAfter = async () => {
        // Spoil the last answer first and wait for a new one to be WRITTEN, not read it straight after the
        // confirm: since the Sep 2026 review a dialog resolves once its close has landed, so the
        // generate runs a beat after the click, and a read taken at the click saw the line before it.
        // SPOILED, NEVER BLANKED: an emptied line takes the page's height with it, and on Safari the scroll
        // anchoring moved the button out from under the forced press that follows.
        await page.evaluate(() => { const s = document.getElementById('linksSaveStatus'); if (s) s.textContent = (s.textContent ?? '').replace(/same shift type in a row/g, 'the answer from last time'); });
        await pressBuild(page);
        await confirmIfAsked(page, page.locator('#linksSaveStatus', { hasText: /same shift type in a row/ }));
        await expect(page.locator('#linksSaveStatus')).toContainText(/same shift type in a row/, { timeout: 10_000 });
        const txt = await page.locator('#linksSaveStatus').innerText();
        const m = txt.match(/same shift type in a row (\d+) → (\d+) weeks/);
        if (!m) throw new Error(`status did not report the block: ${txt}`);
        return { before: Number(m[1]), after: Number(m[2]), txt };
    };

    const on = await blockAfter();
    // WHAT THE REORDER COST, AND WHICH CONSTRUCTION RAN (two tests of their own until the test audit of 21 Dec 2026, each
    // building this same link to read this same line). Reordering lines is FREE with respect to coverage, so the line-order
    // objectives compete only with each other: the line names the trade, never a bare "generated" a designer would read as
    // everything improved. And two constructions live behind one button, giving visibly different designs — settled weeks
    // keep a line inside one wave, the fallback walks it across the whole day — so it names which ran.
    expect(on.txt, 'the status line must state the trade, not just "generated"').toMatch(/average week-to-week move \d+h \d\dm → \d+h \d\dm,/);
    expect(on.txt).toMatch(/full weekends off \d+ → \d+/);
    expect(on.txt).toMatch(/each line kept to one wave of similar start times \(\d+ waves?\)/);
    expect(on.before, 'the raw generated design blocks badly — that is what the switch is for')
        .toBeGreaterThan(on.after);
    expect(on.after, 'with variety on, no longer than the live roster runs').toBeLessThanOrEqual(3);

    await page.locator('#objVariety').uncheck();
    const off = await blockAfter();
    expect(off.after, `variety off should block worse than ${on.after}`).toBeGreaterThan(on.after);
});

test('links: a target table stored BEFORE the spare-week change is still read', async ({ page }) => {
    // The reload test above can only ever exercise the shape the CURRENT code writes, so it cannot
    // see a stored blob written by an older version — and that is precisely how this broke: v19.58
    // started writing `spareLines` while the validator still demanded the per-day `spare` object,
    // so every remembered table was rejected in favour of the roster seed. Silently: the fallback
    // is a plausible-looking table, nothing throws, and the designer just finds their tuning gone.
    // The migration reads the LARGEST of the three days — 5 here, not weekday's 2 — because that is
    // the day that needed the most cover, so no capacity is lost in the move.
    await page.setViewportSize({ width: 390, height: 1000 });
    await seedSession(page, 'G. Miller');
    await page.addInitScript(() => {
        // Keyed on the design that `openLinks` makes active — targets are remembered per design.
        localStorage.setItem('myb_links_gen_d1', JSON.stringify({
            slots: [{ time: '06:20-14:20', weekday: 6, sat: 4, sun: 3 }],
            spare: { weekday: 2, sat: 5, sun: 1 },
        }));
    });
    await openLinks(page);
    await page.locator('#generatorToggleHeader').click();
    await expect(page.locator('#genSpareLines')).toHaveValue('5');
    await expect(page.locator('#genSlotRows tr')).toHaveCount(1);
});

// ── Escape closes only the TOPMOST overlay (v19.53) ───────────────────────────────────────────
// Every open overlay attaches its own document-level keydown listener, so one Escape used to close
// them all. With two one-time NOTICES up that meant a single keypress archived and permanently
// flagged the one buried underneath, for someone who never saw it.
//
// ── "REMOVE FOR GOOD" MUST NOT DESTROY A DESIGN SOMEBODY RESTORED (v19.87) ──────────────────────
// The last item on the external review's missing-test list. v19.84 made the manual purge
// transactional, and the rules now require `deletedAt` for a hard delete — but both of those are
// the SERVER half. Nothing exercised the client path: transaction sees the design is live, throws
// `design-restored`, the bin says so, and nothing is deleted. Deleting the `isDeleted` check from
// the transaction leaves every rules test green, because those assert what the RULES permit and
// this design is legitimately deletable the moment its `deletedAt` is written.
//
// The race, staged exactly as it happens: A opened the bin (so A's `docs` show "Old idea" deleted),
// B restored it in the meantime (so the server view, `txDocs`, has no `deletedAt`), and A presses
// the button on a row that is now stale.
test('links: Remove for good spares a design another designer has restored', async ({ page }) => {
    await page.setViewportSize({ width: 900, height: 900 });
    await seedSession(page, 'G. Miller');
    await page.addInitScript((lines) => {
        localStorage.setItem('myb_links_welcome_seen', '1');
        const w = /** @type {any} */ (window); w.__E2E = w.__E2E || {};
        /** @type {any} */ const pat = {};
        for (let i = 1; i <= lines; i++) pat[String(i)] = { sun: 'RD', mon: '06:20-14:20', tue: 'RD', wed: 'RD', thu: 'RD', fri: 'RD', sat: 'RD' };
        const base = { patterns: pat, updatedAt: 1750000000000, updatedBy: 'S. Siexample' };
        // What THIS device loaded when the bin was opened.
        w.__E2E.docs = [
            { id: 'live', name: 'Option A', ...base },
            { id: 'gone', name: 'Old idea', ...base, deletedAt: Date.now() - 2 * 86400000, deletedBy: 'S. Siexample' },
        ];
        // What the server actually holds now: M. Roexample restored it — no deletedAt at all.
        w.__E2E.txDocs = [
            { id: 'live', name: 'Option A', ...base },
            { id: 'gone', name: 'Old idea', ...base, updatedBy: 'M. Roexample' },
        ];
    }, ROTATING_LINES);
    await page.goto('/link-designer.html');
    await expect(page.locator('#linksGridBodyRows tr')).toHaveCount(ROTATING_LINES);
    await sheetAction(page, 'designBinBtn');
    await page.locator('#designBinList button:has-text("Remove for good")').first().click();
    await page.locator('.lb-overlay.visible .dialog-btn-confirm').last().click();

    // It says what actually happened — not "couldn't remove", which would invite a retry against a
    // design somebody deliberately rescued.
    await expect(page.locator('#designBinStatus')).toContainText(/restored by someone else/i);

    const deletes = await page.evaluate(() => /** @type {any} */ (window).__E2E.deletedPaths || []);
    expect(deletes, 'a restored design must survive a stale Remove for good').toEqual([]);
});

// This drives a REAL nested pair — the Recently-deleted bin with its "Remove for good" confirm on
// top — because `overlay-history.test.mjs` tests the RULE (`_isTopOverlay`) and cannot see the
// wiring: deleting the guard from `onKey` leaves every one of those unit tests green and only this
// test red. Teeth-verified exactly that way.
test('links: Escape closes the confirm on top, not the bin underneath it', async ({ page }) => {
    await page.setViewportSize({ width: 900, height: 900 });
    await seedSession(page, 'G. Miller');
    await page.addInitScript((lines) => {
        localStorage.setItem('myb_links_welcome_seen', '1');
        const w = /** @type {any} */ (window); w.__E2E = w.__E2E || {};
        /** @type {any} */ const pat = {};
        for (let i = 1; i <= lines; i++) pat[String(i)] = { sun: 'RD', mon: '06:20-14:20', tue: 'RD', wed: 'RD', thu: 'RD', fri: 'RD', sat: 'RD' };
        w.__E2E.docs = [
            { id: 'live', name: 'Option A', patterns: pat, updatedAt: 1750000000000, updatedBy: 'S. Siexample' },
            // Deleted two days ago. (Nothing is purged however old — the bin is permanent; that is the test of
            // "nothing is purged automatically on load" above.)
            { id: 'gone', name: 'Old idea', patterns: pat, updatedAt: 1750000000000, updatedBy: 'S. Siexample',
              deletedAt: Date.now() - 2 * 86400000, deletedBy: 'S. Siexample' },
        ];
    }, ROTATING_LINES);
    await page.goto('/link-designer.html');
    await expect(page.locator('#linksGridBodyRows tr')).toHaveCount(ROTATING_LINES);
    await sheetAction(page, 'designBinBtn');
    await expect(page.locator('#designBinLightbox.visible')).toBeVisible();
    await page.locator('#designBinList button:has-text("Remove for good")').first().click();
    await expect(page.locator('.lb-overlay.visible')).toHaveCount(2);

    await page.keyboard.press('Escape');
    // SETTLED, not slept (test audit, 7 Nov 2026 — this was a 600ms wait and ONE sample of
    // `.visible`). Two things make it deterministic. The confirm is waited for until it is gone: its
    // node is removed once its close has landed. And the bin is read by `.open`, which
    // `dismissOverlay` takes off the moment an overlay is asked to close — `.visible` lingers until
    // the fade ends, so a sample taken mid-fade of a bin that WAS wrongly closed read as open.
    await expect(page.locator('.dialog-overlay')).toHaveCount(0);
    const after = await page.evaluate(() => ({
        bin: !!document.querySelector('#designBinLightbox.visible.open'),
        open: document.querySelectorAll('.lb-overlay.visible').length,
        locked: document.body.classList.contains('lb-open'),
    }));
    expect(after.open, 'one Escape closes one overlay').toBe(1);
    expect(after.bin, 'the bin must survive an Escape aimed at the confirm above it').toBe(true);
    expect(after.locked, 'scroll stays locked while the bin is still open').toBe(true);
});

// ── The staffed operating window (v19.54; link-designer-window.js) ────────────────────────────────────────
// The heat map used to derive its own span from the design — first worked hour to last — and
// flagged a gap only strictly BETWEEN them. So missing cover at either END of the day was
// invisible: the span shrank to fit and those hours left the table. These drive the real page
// against a design where everybody finishes at 14:20 while the station stays open to 23:55.
const WINDOW_DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
function morningOnlyPatterns() {
    /** @type {any} */ const p = {};
    for (let i = 1; i <= ROTATING_LINES; i++) {
        p[String(i)] = {};
        WINDOW_DAYS.forEach(d => { p[String(i)][d] = d === 'sun' ? 'RD' : '06:20-14:20'; });
    }
    return p;
}
async function openWindowDesign(page, extraDocs = []) {
    await page.setViewportSize({ width: 1280, height: 1000 });
    await seedSession(page, 'G. Miller');
    await page.addInitScript(([patterns, extra]) => {
        localStorage.setItem('myb_links_welcome_seen', '1');
        const w = /** @type {any} */ (window); w.__E2E = w.__E2E || {};
        w.__E2E.docs = [{ id: 'd1', name: 'Morning heavy', patterns, updatedAt: 1750000000000, updatedBy: 'S. Siexample' }, ...extra];
    }, [morningOnlyPatterns(), extraDocs]);
    await page.goto('/link-designer.html');
    await expect(page.locator('#linksGridBodyRows tr')).toHaveCount(ROTATING_LINES);
}

test('links window: an unstaffed evening is flagged, where the old span hid it', async ({ page }) => {
    await openWindowDesign(page);
    // Every hour from 15:00 to 23:00, six days — open, nobody on. Previously ZERO gaps rendered.
    await expect(page.locator('.cov-heat-cell.heat-gap').first()).toBeVisible();
    const gaps = await page.locator('.cov-heat-cell.heat-gap').count();
    expect(gaps, 'the evening the station is open and unstaffed must be flagged').toBeGreaterThan(50);
    await expect(page.locator('#winMonSatStart')).toHaveValue('06:20');
    await expect(page.locator('#winMonSatEnd')).toHaveValue('23:55');
    // Sunday opens at 07:15, so its 06:00 column is CLOSED, not a hole.
    expect(await page.locator('.cov-heat-cell.heat-closed').count()).toBeGreaterThan(0);
});

test('links window: editing it changes the gaps and marks the design dirty', async ({ page }) => {
    await openWindowDesign(page);
    const before = await page.locator('.cov-heat-cell.heat-gap').count();
    await page.locator('#winMonSatEnd').fill('14:20');
    await page.locator('#winMonSatEnd').dispatchEvent('change');
    await expect.poll(() => page.locator('.cov-heat-cell.heat-gap').count()).toBeLessThan(before);
    // The window is part of the PROPOSAL, not a view preference — it must save with everything else.
    await expect(page.locator('#linksSaveBtn')).toBeEnabled();
});

test('links window: an invalid finish is refused, never coerced', async ({ page }) => {
    await openWindowDesign(page);
    await page.locator('#winMonSatEnd').fill('05:00');            // before the 06:20 start
    await page.locator('#winMonSatEnd').dispatchEvent('change');
    // Coercing would hand the designer a window they did not choose and then print it as theirs.
    await expect(page.locator('#winMonSatEnd')).toHaveValue('23:55');
    await expect(page.locator('#winStatus')).toContainText('after its start');
});

// THE REFUSAL GIVES THE REASON THAT APPLIES (17 Nov 2026). Every refused window said "A finish must be after its
// start", so "2500" — shaped to 25:00 as it is typed, which is no time of day — was blamed on its order.
test('links window: a refusal says why — not a time, a box left empty, or the wrong way round', async ({ page }) => {
    await openWindowDesign(page);
    const end = page.locator('#winMonSatEnd');
    const status = page.locator('#winStatus');
    await end.fill('2500');
    await end.dispatchEvent('change');
    await expect(end, 'refused, never coerced').toHaveValue('23:55');
    await expect(status).toHaveText('“25:00” is not a time of day — a time runs from 00:00 to 23:59. That change wasn’t applied.');
    await end.fill('');
    await end.dispatchEvent('change');
    await expect(end).toHaveValue('23:55');
    await expect(status).toHaveText('A start and a finish are both needed — that change wasn’t applied.');
});

// AN EDIT, NOT A NEW TIME (edit-sequence tests, 25 Nov 2026): 23:55 with its last digit deleted is "23:5", what is
// left of a time, and the box is left. Read as a time with a zero dropped it was 02:35 — a valid start, so it would
// have been applied. The refusal keeps the window the design had.
test('links window: a digit deleted from a time and the box left is refused, never read as another time', async ({ page }) => {
    await openWindowDesign(page);
    const end = page.locator('#winMonSatEnd');
    await end.click();
    await end.press('End');
    await end.press('Backspace');
    await expect(end).toHaveValue('23:5');
    // Left for ANOTHER row's box: the pair commits when focus leaves it (link-designer-window-editor.js rule 6).
    await page.locator('#winSunStart').focus();
    await expect(end, 'refused, and the window put back').toHaveValue('23:55');
    // Refused as what it is — an unfinished time — not as a finish before the start, which is what 02:35 would have been.
    await expect(page.locator('#winStatus')).toContainText('“23:5” is not a whole time');
    // Delete at the FRONT leaves a time that reads as one (external review of v26.87): 06:20 left as "6:20" was taken as
    // 06:20 here, and 16:30 left as "6:30" as a 06:30 start — ten hours more window, without a word.
    const start = page.locator('#winMonSatStart');
    await start.click();
    await start.press('Home');
    await start.press('Delete');
    await expect(start).toHaveValue('6:20');
    await page.locator('#winSunStart').focus();
    await expect(start, 'refused, and the window put back').toHaveValue('06:20');
    await expect(page.locator('#winStatus')).toContainText('“6:20” is not a whole time');
});

// A PAIR IS ONE ANSWER (link-designer-window-editor.js rule 6, 16 Dec 2026). Moving a row past its own other end takes
// the start first, a backwards pair for a moment: committed per box, the new start was refused and thrown away.
test('links window: a row moved past its own finish is taken whole when focus leaves the pair', async ({ page }) => {
    await openWindowDesign(page);
    const start = page.locator('#winSunStart'), end = page.locator('#winSunEnd');
    await expect(end, 'premise: the stored Sunday finish').toHaveValue('23:25');
    await start.fill('');
    await start.pressSequentially('2330');   // after the stored finish: backwards until the finish moves too
    await end.focus();                       // into the finish — still in the pair
    await expect(start, 'refused and put back while the pair was half-moved').toHaveValue('23:30');
    await expect(page.locator('#winStatus')).toHaveText('');
    await end.fill('');
    await end.pressSequentially('2355');
    await page.locator('#winMonSatStart').focus();   // leaves the pair
    await expect(start).toHaveValue('23:30');
    await expect(end).toHaveValue('23:55');
    await expect(page.locator('#winStatus')).toHaveText('');
    await expect(page.locator('#linksSaveBtn')).toBeEnabled();
});

test('links window: a time typed without a colon is shaped into one, so a phone keypad can fill the box', async ({ page }) => {
    // A numeric keypad has no colon (v24.61, iOS audit). Before this, "1420" typed on an iPhone was
    // refused as not a time and the box reverted — the window could not be edited from a phone at all.
    await openWindowDesign(page);
    const before = await page.locator('.cov-heat-cell.heat-gap').count();
    const end = page.locator('#winMonSatEnd');
    await end.fill('');
    await end.pressSequentially('1420');
    await expect(end).toHaveValue('14:20');
    // Focus LEAVES the box, as a thumb's does — no synthetic `change`. A programmatic value set
    // resets WebKit's change baseline, so the commit has to run on blur too (24-hour review).
    await page.keyboard.press('Tab');
    await expect(end).toHaveValue('14:20');                            // accepted, not reverted
    await expect.poll(() => page.locator('.cov-heat-cell.heat-gap').count()).toBeLessThan(before);
    // Three digits whose first pair is no hour are settled when the box is LEFT, not as they are
    // typed: the box used to read "240" as 02:40 before the 0 of "2400" could arrive (whole-app
    // review, Oct 2026). The commit has to read the SETTLED form, or "24:5" is refused and reverted.
    const start = page.locator('#winMonSatStart');
    await start.fill('');
    await start.pressSequentially('245');
    await expect(start, 'still typing: it may yet be a four-digit time').toHaveValue('24:5');
    await page.keyboard.press('Tab');
    await expect(start, 'left as three digits, it is a dropped zero, and committed as one').toHaveValue('02:45');
});

test('links window: compare states BOTH windows and flags that they differ', async ({ page }) => {
    // Compare diffs CELLS, so without this two designs built to different spans would read as like
    // for like — the per-design window becoming a way to make an unfair comparison look fair.
    await openWindowDesign(page, [{
        id: 'b', name: 'Later Sunday', patterns: morningOnlyPatterns(), updatedAt: 1750000000000, updatedBy: 'S. Siexample',
        window: { monSat: { start: '06:20', end: '23:55' }, sun: { start: '07:15', end: '23:55' } },
    }]);
    await sheetAction(page, 'compareBtn');
    await expect(page.locator('.compare-window').first()).toBeVisible();
    // Order-agnostic: designs sort by NAME, so which one lands in column A is not this test's
    // business — that BOTH windows are stated, and that the difference is called out, is.
    const heads = await page.locator('#compareHeadA, #compareHeadB').allTextContents();
    const joined = heads.join(' | ');
    expect(joined, 'the standard Sunday finish must be stated').toContain('Sun 07:15–23:25');
    expect(joined, 'the moved Sunday finish must be stated').toContain('Sun 07:15–23:55');
    expect(await page.locator('.compare-window--differs').count()).toBe(2);

    // The window editor stays usable in compare mode, so an edit must reach the comparison too —
    // v24.25 repainted only the coverage card, and the heads and analysis kept the old window.
    // Order-agnostic, like the heads above: move the ACTIVE design's Sunday finish to the other's.
    const sunEnd = page.locator('#winSunEnd');
    await sunEnd.fill((await sunEnd.inputValue()) === '23:55' ? '23:25' : '23:55');
    await sunEnd.dispatchEvent('change');
    await expect(page.locator('.compare-window--differs')).toHaveCount(0);
    await expect(page.locator('#compareAnalysis')).not.toContainText('staffed over different hours');
});

// ── Compare: only the lines that differ, and the two columns on the same day (v22.77) ───────────
//
// The unit suite owns the rules — which lines are marked, when the control is offered, what the
// strip claims while it is on. These are the two things only a browser answers: that pressing the
// button actually filters (the handler is attached to markup written by `innerHTML`, so nothing in
// Node can see it fire), and that scrolling one column moves the other, which is a layout fact
// about two independent `overflow-x` areas and has no representation outside a rendered page.

/** A design differing from `morningOnlyPatterns()` on exactly `n` lines. */
function partlyDifferentPatterns(n) {
    /** @type {any} */ const p = morningOnlyPatterns();
    for (let i = 1; i <= n; i++) p[String(i)] = { ...p[String(i)], mon: '12:00-19:00' };
    return p;
}

test('links compare: the filter hides the identical lines, and says so both ways', async ({ page }) => {
    await openWindowDesign(page, [{
        id: 'b', name: 'Nearly the same', patterns: partlyDifferentPatterns(3),
        updatedAt: 1750000000000, updatedBy: 'S. Siexample',
    }]);
    await sheetAction(page, 'compareBtn');
    await expect(page.locator('#compareGridBodyRowsA tr')).toHaveCount(ROTATING_LINES);

    const btn = page.locator('#compareDiffOnlyBtn');
    await expect(btn).toBeVisible();
    await expect(btn).toHaveText(/Show only the 3 lines that differ/);
    await btn.click();

    // VISIBLE rows, not rendered rows — the filter is CSS over a complete grid, so a count of `tr`
    // would pass with the stylesheet deleted. Both columns, because a filter applied to one only
    // would put the two grids out of step row for row, which is worse than not filtering at all.
    await expect(page.locator('#compareGridBodyRowsA tr:visible')).toHaveCount(3);
    await expect(page.locator('#compareGridBodyRowsB tr:visible')).toHaveCount(3);
    await expect(page.locator('#compareGridBodyRowsA tr')).toHaveCount(ROTATING_LINES);

    // The claim that keeps the three visible rows from being read as the basis of the figures.
    await expect(page.locator('#compareSummary')).toContainText(`still cover all ${ROTATING_LINES} lines`);
    await expect(page.locator('.compare-filter-note')).toContainText(`${ROTATING_LINES - 3} identical lines hidden`);

    // ON is the page's colour, and it stays that colour UNDER THE POINTER that switched it on (v25.16).
    // `.btn-set`'s hover rule out-specified the pressed one, so the filter turned grey for as long as
    // the mouse stayed on it — on the desktop, the moment straight after every press. The pointer is
    // still on the button here: Playwright's click leaves it there, exactly as a hand would.
    const paint = () => btn.evaluate(el => Promise.all(el.getAnimations().map(a => a.finished)).then(() => {
        const probe = document.createElement('i');
        probe.style.background = 'var(--page-accent)';
        document.body.append(probe);
        const want = getComputedStyle(probe).backgroundColor;
        probe.remove();
        return { got: getComputedStyle(el).backgroundColor, want, hovered: el.matches(':hover') };
    }));
    const on = await paint();
    expect(on.got, `the switched-on filter is ${on.got} under the pointer (hovered: ${on.hovered}); it must stay the page's colour, ${on.want}`).toBe(on.want);

    await btn.click();
    await expect(page.locator('#compareGridBodyRowsA tr:visible')).toHaveCount(ROTATING_LINES);
    await expect(page.locator('#compareSummary')).not.toContainText('still cover all');
});

test('links compare: the analysis of the difference renders with the two grids', async ({ page }) => {
    // The unit suites own what the analysis SAYS. This is the wiring: compare mode opened in a real
    // page reaches `renderAnalysis`, and the three groups arrive in the section the markup reserves.
    await openWindowDesign(page, [{
        id: 'b', name: 'Nearly the same', patterns: partlyDifferentPatterns(3),
        updatedAt: 1750000000000, updatedBy: 'S. Siexample',
    }]);
    await sheetAction(page, 'compareBtn');
    const an = page.locator('#compareAnalysis');
    await expect(an.locator('.compare-an-head')).toHaveText([/^Against the service/, /^Company limits/, /^Fatigue factors/]);
    await expect(an).toBeVisible();
});

// Keep only the shortlist pressed IN COMPARE MODE, the open design staying (links-app-10). It reset compare
// and redrew the picker alone: both compare grids stayed on screen under a button reading "Compare with…",
// with no paint bar, and the main grid hidden by a body class nothing removed.
test('links compare: Keep only the shortlist ends compare mode and puts the grid back', async ({ page }) => {
    await openWindowDesign(page, [{
        id: 'fresh', name: 'Fresh start', patterns: partlyDifferentPatterns(3),
        updatedAt: 1_794_000_000_000, updatedBy: 'G. Miller',   // saved after the shortlist: it stays
    }]);
    await expect(activeDesignName(page)).toHaveText('Fresh start');
    await sheetAction(page, 'compareBtn');   // against "Morning heavy", saved long before
    await expect(page.locator('body')).toHaveClass(/link-designer-compare-on/);
    await sheetAction(page, 'keepShortlistBtn');
    await clickDialogConfirm(page);
    await expect(page.locator('#linksSaveStatus')).toContainText('The older design is in Recently deleted');
    await expect(activeDesignName(page)).toHaveText('Fresh start');
    await expect(page.locator('body')).not.toHaveClass(/link-designer-compare-on/);
    await expect(page.locator('#compareGridsWrap')).not.toHaveClass(/compare-mode-active/);
    await expect(page.locator('#linksGridWrapper'), 'the grid is back').toBeVisible();
    await expect(page.locator('#brushBar'), 'and the paint bar with it').toBeVisible();
    await expect(page.locator('#compareBtn')).toHaveAttribute('aria-pressed', 'false');
});

test('links compare: scrolling one column moves the other to the same day', async ({ page }) => {
    await openWindowDesign(page, [{
        id: 'b', name: 'Nearly the same', patterns: partlyDifferentPatterns(3),
        updatedAt: 1750000000000, updatedBy: 'S. Siexample',
    }]);
    await sheetAction(page, 'compareBtn');
    await expect(page.locator('#compareGridBodyRowsA tr')).toHaveCount(ROTATING_LINES);

    const cols = page.locator('.compare-grid-scroll');
    await expect(cols).toHaveCount(2);
    // Narrow enough that the 560px-minimum tables genuinely overflow their columns — without real
    // overflow `scrollLeft` stays 0 and the assertion below would pass on a broken sync. A phone
    // width: from 1024px each half holds all seven days, so nothing there scrolls.
    await page.setViewportSize({ width: 480, height: 1000 });
    const room = await cols.first().evaluate(el => el.scrollWidth - el.clientWidth);
    expect(room, 'the columns must actually overflow, or this test proves nothing').toBeGreaterThan(0);

    // WITHIN RANGE, deliberately. The first cut asked for 120px against 103px of travel, and the
    // browser clamped — so the assertion failed on a working sync, which is the kind of red that
    // gets a correct guard deleted. Half the available travel is reachable at any viewport.
    const mid = Math.round(room / 2);
    expect(mid).toBeGreaterThan(0);
    await cols.first().evaluate((el, x) => { el.scrollLeft = x; }, mid);
    await expect.poll(() => cols.nth(1).evaluate(el => el.scrollLeft)).toBe(mid);

    // And back the other way — a one-directional sync reads as working until you scroll the second
    // column, which is the one a designer reaches for when the first is already where they want it.
    //
    // THE FRAME IS NOT A SLEEP TO MAKE THIS PASS (v22.78). Both scrolls above are assignments and
    // nothing else: the browser delivers its own `scroll`, so this exercises the path the feature
    // actually runs on. The first cut hand-fired a synthetic `scroll` immediately after each
    // assignment, which put two events inside a single animation frame — the second landing inside
    // the guard the first had just armed. That is not something a user or a browser can do, and it
    // failed on WebKit while passing on Chromium, which reads exactly like an engine bug and is not
    // one: the pre-fix module passes this version. Two real gestures are always a frame apart, so
    // waiting one is the honest model. Teeth checked by deleting the sync — both directions go to 0.
    const quarter = Math.max(1, Math.round(room / 4));
    await page.evaluate(() => new Promise(r => requestAnimationFrame(() => r(null))));
    await cols.nth(1).evaluate((el, x) => { el.scrollLeft = x; }, quarter);
    await expect.poll(() => cols.first().evaluate(el => el.scrollLeft)).toBe(quarter);
});

test('links: the summary strip names WHICH design it describes, but only in compare mode', async ({ page }) => {
    // Every figure in the strip comes from the ACTIVE design. With two grids on screen an
    // unlabelled "24 lines designed · All service covered · N fatigue factors" reads as a verdict on
    // the COMPARISON, which is the one thing it is not.
    //
    // Both halves are asserted, and the second is the one that keeps this honest: labelling the
    // ordinary single-design view too would be noise, and a chip that is always there says nothing.
    await openWindowDesign(page, [{
        id: 'b', name: 'Later Sunday', patterns: morningOnlyPatterns(),
        updatedAt: 1750000000000, updatedBy: 'S. Siexample',
    }]);

    const who = page.locator('#linksSummary .sum-chip--who');
    await expect(who, 'the ordinary view names no design — there is only one on screen').toHaveCount(0);

    await sheetAction(page, 'compareBtn');
    await expect(page.locator('.compare-window').first()).toBeVisible();
    await expect(who).toHaveCount(1);
    // It must name the ACTIVE design, not just any of them — a chip carrying the wrong name is
    // worse than no chip, because it attributes the figures to the design they do not describe.
    const active = (await activeDesignName(page).textContent() || '').trim();
    expect(active.length, 'no active design name to compare against').toBeGreaterThan(0);
    expect(active).toContain((await who.textContent() || '').trim());
});

test('links window: the printed sheet states the window it was designed to', async ({ page }) => {
    // A circulated sheet is read away from the app; without this a proposal built to a moved
    // Sunday finish is indistinguishable from one built to the standard hours.
    await openWindowDesign(page);
    await page.emulateMedia({ media: 'print' });
    await expect(page.locator('#printDesignName')).toContainText('Staffed window: Mon–Sat 06:20–23:55');
});

test('links window: a RESTORED design keeps the window it was designed to', async ({ page }) => {
    // The bin carried patterns but not the window, so a restore handed back a design wearing the
    // app default — and the next save would have written that default straight over the moved
    // boundary the design was actually built to. Same class as the v19.41 restore bugs.
    await openWindowDesign(page, [{
        id: 'gone', name: 'Binned early start', patterns: morningOnlyPatterns(),
        updatedAt: 1750000000000, updatedBy: 'S. Siexample',
        deletedAt: Date.now() - 2 * 86400000, deletedBy: 'S. Siexample',
        window: { monSat: { start: '05:00', end: '23:55' }, sun: { start: '07:15', end: '23:55' } },
    }]);
    await sheetAction(page, 'designBinBtn');
    await expect(page.locator('#designBinLightbox.visible')).toBeVisible();
    await page.locator('#designBinList button:has-text("Restore")').first().click();
    await page.locator('#designBinClose').click();
    await switchToDesign(page, 'Binned early start');
    await expect(page.locator('#winMonSatStart')).toHaveValue('05:00');
    await expect(page.locator('#winMoved')).toBeVisible();
});

// ── Found by the Sep 2026 review — each is the WIRING of a rule the unit suites cannot see ───────
test('links review: a saved window survives switching away and back', async ({ page }) => {
    // The saved entry took the patterns and not the window, so switching back rebuilt the working
    // copy on the OLD window — and the next save wrote it over the one just saved.
    await openWindowDesign(page, [{ id: 'd2', name: 'Other', patterns: morningOnlyPatterns(),
        updatedAt: 1750000000000, updatedBy: 'S. Siexample' }]);
    await page.locator('#winMonSatStart').fill('05:00');
    await page.locator('#winMonSatStart').dispatchEvent('change');
    await page.locator('#linksSaveBtn').click();
    await expect(page.locator('#linksSaveStatus')).toContainText('Saved');
    await switchToDesign(page, 'Other');
    await expect(activeDesignName(page)).toHaveText('Other');
    await switchToDesign(page, 'Morning heavy');
    await expect(activeDesignName(page)).toHaveText('Morning heavy');
    await expect(page.locator('#winMonSatStart')).toHaveValue('05:00');
});

test('links review: Import asks before it replaces unsaved work', async ({ page }) => {
    await openWindowDesign(page);
    await page.locator('#winMonSatEnd').fill('14:20');
    await page.locator('#winMonSatEnd').dispatchEvent('change');
    await sheetAction(page, 'importDesignBtn');
    const dialog = page.locator('.dialog-overlay');
    await expect(dialog).toContainText('unsaved changes');
    await dialog.locator('.dialog-btn-cancel').click();
    await expect(page.locator('#linksImportLb.visible')).toHaveCount(0);
    await expect(page.locator('#linksSaveBtn')).toBeEnabled();          // still dirty, still here
});

// …AND A CLEAN OPEN DESIGN FOLLOWS A COLLEAGUE'S NEWER SAVE (Nov 2026). A refresh replaced its list entry and left the
// working copy on the older version, so the masthead and the printed sheet named the colleague over a grid they never
// drew. Clean, it follows the entry, baseline included, so the next save asks nothing about a version on screen.
test('links: a list refresh brings a clean open design up to a colleague\'s newer save', async ({ page }) => {
    await openWindowDesign(page, [{ id: 'gone', name: 'Old idea', patterns: morningOnlyPatterns(),
        updatedAt: 1750000000000, updatedBy: 'S. Siexample', deletedAt: Date.now() - 86400000, deletedBy: 'S. Siexample' }]);
    await expect(activeDesignName(page)).toHaveText('Morning heavy');
    await page.evaluate(() => {   // M. Roexample saved "Morning heavy" since, and somebody restored the binned one
        const w = /** @type {any} */ (window);
        const newer = (/** @type {any} */ d) => d.id === 'd1'
            ? { ...d, window: { monSat: { start: '06:00', end: '22:00' }, sun: { start: '07:00', end: '23:55' } }, updatedAt: Date.now(), updatedBy: 'M. Roexample', revision: 3 }
            : { ...d, deletedAt: undefined, deletedBy: undefined };
        w.__E2E.docs = w.__E2E.docs.map(newer);
        w.__E2E.txDocs = w.__E2E.docs;
    });
    await sheetAction(page, 'designBinBtn');
    await page.locator('#designBinList button:has-text("Restore")').first().click();
    await expect(page.locator('#designBinStatus')).toContainText(/already been restored/i);
    await page.locator('#designBinClose').click();
    await expect(page.locator('#winMonSatEnd'), 'the version the masthead names').toHaveValue('22:00');
    await expect(page.locator('#linksLastSaved')).toContainText('M. Roexample');
    await expect(page.locator('#linksSaveBtn'), 'nothing unsaved').toBeDisabled();
    await page.locator('#winMonSatEnd').fill('21:00');
    await page.locator('#winMonSatEnd').dispatchEvent('change');
    await page.locator('#linksSaveBtn').click();
    await expect(page.locator('#linksSaveStatus')).toHaveText('✓ Saved');
    await expect(page.locator('.dialog-overlay.visible'), 'no question about the version on screen').toHaveCount(0);
});

// A REFRESH THAT ONLY THE CACHE ANSWERED, WITH NO LIVE DESIGN IN IT, CHANGES NOTHING (Nov 2026) — the load's own rule
// (`readCannotAnswer`): such an answer cannot tell "none" from "never read here", and applied, it emptied the picker.
test('links: a list refresh the cache answered with no live design leaves the list alone', async ({ page }) => {
    await openWindowDesign(page, [{ id: 'gone', name: 'Old idea', patterns: morningOnlyPatterns(),
        updatedAt: 1750000000000, updatedBy: 'S. Siexample', deletedAt: Date.now() - 86400000, deletedBy: 'S. Siexample' }]);
    await expect(designOptions(page)).toHaveCount(1);
    await page.evaluate(() => {
        const w = /** @type {any} */ (window);
        w.__E2E.txDocs = w.__E2E.docs.map((/** @type {any} */ d) => ({ ...d, deletedAt: undefined, deletedBy: undefined }));
        w.__E2E.docs = [];             // what this device's cache happens to hold
        w.__E2E.docsFromCache = true;
    });
    await sheetAction(page, 'designBinBtn');
    await page.locator('#designBinList button:has-text("Restore")').first().click();
    await expect(page.locator('#designBinStatus')).toContainText(/already been restored/i);
    await page.locator('#designBinClose').click();
    await expect(designOptions(page), 'the cached read emptied nothing').toHaveCount(1);
    await expect(activeDesignName(page)).toHaveText('Morning heavy');
});

test('links: …but an EDITED open design keeps its edits through that refresh, and its next Save still asks', async ({ page }) => {
    await openWindowDesign(page, [{ id: 'gone', name: 'Old idea', patterns: morningOnlyPatterns(),
        updatedAt: 1750000000000, updatedBy: 'S. Siexample', deletedAt: Date.now() - 86400000, deletedBy: 'S. Siexample' }]);
    await page.locator('#winMonSatEnd').fill('14:20');
    await page.locator('#winMonSatEnd').dispatchEvent('change');
    await page.evaluate(() => {
        const w = /** @type {any} */ (window);
        const newer = (/** @type {any} */ d) => d.id === 'd1'
            ? { ...d, window: { monSat: { start: '06:00', end: '22:00' }, sun: { start: '07:00', end: '23:55' } }, updatedAt: Date.now(), updatedBy: 'M. Roexample', revision: 3 }
            : { ...d, deletedAt: undefined, deletedBy: undefined };
        w.__E2E.docs = w.__E2E.docs.map(newer);
        w.__E2E.txDocs = w.__E2E.docs;
    });
    await sheetAction(page, 'designBinBtn');
    await page.locator('#designBinList button:has-text("Restore")').first().click();
    await expect(page.locator('#designBinStatus')).toContainText(/already been restored/i);
    await page.locator('#designBinClose').click();
    await expect(page.locator('#winMonSatEnd'), 'the edit is still here').toHaveValue('14:20');
    await page.locator('#linksSaveBtn').click();
    await expect(page.locator('.dialog-overlay.visible'), 'on its own baseline, so the colleague\'s save is met').toContainText('M. Roexample saved a different version');
});

test('links review: a colleague\'s restore settled in the bin leaves your unsaved edits alone', async ({ page }) => {
    // It called loadDesigns, which rebuilt the working copy and cleared `dirty` — the edit gone,
    // and nothing said so.
    await openWindowDesign(page, [{ id: 'gone', name: 'Old idea', patterns: morningOnlyPatterns(),
        updatedAt: 1750000000000, updatedBy: 'S. Siexample', deletedAt: Date.now() - 86400000, deletedBy: 'S. Siexample' }]);
    await page.evaluate(() => {   // the server now holds it restored; this device's bin is stale
        const w = /** @type {any} */ (window);
        w.__E2E.txDocs = w.__E2E.docs.map((/** @type {any} */ d) => ({ ...d, deletedAt: undefined }));
    });
    await page.locator('#winMonSatEnd').fill('14:20');
    await page.locator('#winMonSatEnd').dispatchEvent('change');
    await sheetAction(page, 'designBinBtn');
    await page.locator('#designBinList button:has-text("Restore")').first().click();
    await expect(page.locator('#designBinStatus')).toContainText(/already been restored/i);
    await page.locator('#designBinClose').click();
    await expect(page.locator('#winMonSatEnd')).toHaveValue('14:20');
    await expect(page.locator('#linksSaveBtn')).toBeEnabled();
});

test('links review: a binned design cannot be restored under a name already in use', async ({ page }) => {
    await openWindowDesign(page, [{ id: 'gone', name: 'Morning heavy', patterns: morningOnlyPatterns(),
        updatedAt: 1750000000000, updatedBy: 'S. Siexample', deletedAt: Date.now() - 86400000, deletedBy: 'S. Siexample' }]);
    await sheetAction(page, 'designBinBtn');
    await page.locator('#designBinList button:has-text("Restore")').first().click();
    await expect(page.locator('#designBinStatus')).toContainText('already a design called');
    const writes = await page.evaluate(() => /** @type {any} */ (window).__E2E.setWrites || []);
    expect(writes, 'nothing was restored').toEqual([]);
});

test('links review: a design found deleted on save leaves the list, and the copy asks nothing more', async ({ page }) => {
    await openWindowDesign(page, [{ id: 'd2', name: 'Other', patterns: morningOnlyPatterns(),
        updatedAt: 1750000000000, updatedBy: 'S. Siexample' }]);
    await page.evaluate(() => {   // S. Siexample binned it while it was open here
        const w = /** @type {any} */ (window);
        w.__E2E.txDocs = w.__E2E.docs.map((/** @type {any} */ d) => d.id === 'd1'
            ? { ...d, deletedAt: Date.now(), deletedBy: 'S. Siexample' } : d);
    });
    await page.locator('#winMonSatEnd').fill('14:20');
    await page.locator('#winMonSatEnd').dispatchEvent('change');
    await page.locator('#linksSaveBtn').click();
    const dialog = page.locator('.dialog-overlay');
    await expect(dialog).toContainText('deleted this design');
    await expect(designOptions(page)).toHaveCount(1);                 // out of the live list
    await dialog.locator('.dialog-btn-confirm').click();              // "Save mine as new"
    // Straight to the name — not "goes back to its last save" about a design that is in the bin.
    const next = page.locator('.dialog-overlay.visible');
    await expect(next).toContainText('Name for the copy');
    await expect(next).not.toContainText('last save');
});

test('links re-review: a save still in flight locks only ITS design, and a deletion it finds still leaves the list', async ({ page }) => {
    // Two defects with one shape — the page moved on while a write was in flight. The "saving" flag
    // was page-wide, so a write that could not finish locked every design's Save; and a save that
    // came back "deleted elsewhere" after a switch returned early and left the design in the picker.
    await openWindowDesign(page, [{ id: 'd2', name: 'Other', patterns: morningOnlyPatterns(),
        updatedAt: 1750000000000, updatedBy: 'S. Siexample' }]);
    await page.evaluate(() => {   // S. Siexample binned "Morning heavy"; the server is slow to say so
        const w = /** @type {any} */ (window);
        w.__E2E.txDocs = w.__E2E.docs.map((/** @type {any} */ d) => d.id === 'd1'
            ? { ...d, deletedAt: Date.now(), deletedBy: 'S. Siexample' } : d);
        w.__E2E.txHold = true;   // the save stays in flight until the test releases it below
    });
    await page.locator('#winMonSatEnd').fill('14:20');
    await page.locator('#winMonSatEnd').dispatchEvent('change');
    await page.locator('#linksSaveBtn').click();
    await expect(page.locator('#linksSaveBtn')).toBeDisabled();          // this design: in flight
    await switchToDesign(page, 'Other');
    const leave = page.locator('.dialog-overlay.visible');                // leave the unsaved edit
    await expect(leave).toContainText('unsaved changes');
    await leave.locator('.dialog-btn-confirm').click();
    await expect(activeDesignName(page)).toHaveText('Other');
    await page.locator('#winMonSatEnd').fill('14:40');
    await page.locator('#winMonSatEnd').dispatchEvent('change');
    // A short timeout on purpose: a retrying assertion would otherwise wait out the first save.
    await expect(page.locator('#linksSaveBtn'), 'another design\'s Save is not locked by it').toBeEnabled({ timeout: 1500 });
    await page.evaluate(() => /** @type {any} */ (window).__E2E.releaseTx());   // now the first save lands
    await expect(page.locator('#linksSaveStatus')).toContainText('was deleted elsewhere', { timeout: 10000 });
    await expect(designOptions(page)).toHaveCount(1);                     // out of the live list anyway
    await expect(page.locator('.dialog-overlay.visible')).toHaveCount(0); // and no dialog about it
});

// A DESIGN WHOSE SAVE IS IN FLIGHT DOES NOT REOPEN UNTIL IT LANDS (Nov 2026). Reopened meanwhile, it was built
// from its list entry — the version from BEFORE the save — and the next save met the one in flight as somebody
// else's: "This design changed", in the designer's own name. Refused, and said; once the save has landed it opens
// as saved, and the next save asks nothing.
test('links: a design whose save is still in flight is not reopened until the save lands', async ({ page }) => {
    await openWindowDesign(page, [{ id: 'd2', name: 'Other', patterns: morningOnlyPatterns(), updatedAt: 1750000000000, updatedBy: 'S. Siexample' }]);
    await page.evaluate(() => {
        const e = /** @type {any} */ (window).__E2E;
        e.txHold = true;      // the server is slow to answer
        e.writesLand = true;  // …and once it has, the next save reads what it wrote
    });
    await page.locator('#winMonSatEnd').fill('14:20');
    await page.locator('#winMonSatEnd').dispatchEvent('change');
    await page.locator('#linksSaveBtn').click();
    await expect(page.locator('#linksSaveBtn')).toBeDisabled();
    await switchToDesign(page, 'Other');
    await page.locator('.dialog-overlay.visible .dialog-btn-confirm').click();   // its edit is still unsaved until it lands
    await expect(activeDesignName(page)).toHaveText('Other');
    await switchToDesign(page, 'Morning heavy');
    await expect(page.locator('#linksSaveStatus')).toHaveText('“Morning heavy” is still saving — open it again once its save has finished.');
    await expect(activeDesignName(page), 'not reopened over its own save').toHaveText('Other');
    await expect(page.locator('.dialog-overlay.visible'), 'and nothing was asked').toHaveCount(0);
    await page.evaluate(() => { const e = /** @type {any} */ (window).__E2E; e.txHold = false; e.releaseTx(); });
    await expect(async () => {
        await switchToDesign(page, 'Morning heavy');
        await expect(activeDesignName(page)).toHaveText('Morning heavy', { timeout: 500 });
    }).toPass({ timeout: 10_000 });
    await expect(page.locator('#winMonSatEnd'), 'the version it saved').toHaveValue('14:20');
    await page.locator('#winMonSatEnd').fill('14:40');
    await page.locator('#winMonSatEnd').dispatchEvent('change');
    await page.locator('#linksSaveBtn').click();
    await expect(page.locator('#linksSaveStatus')).toHaveText('✓ Saved');
    await expect(page.locator('.dialog-overlay.visible'), 'no conflict with its own save').toHaveCount(0);
});

// A SAVE THAT LANDS AFTER A SWITCH SAYS NOTHING ON THE DESIGN NOW OPEN: its "✓ Saved" and its "Last saved by" are the
// design it saved, and painted over another they claim that one saved, in your name (link-designer-working-state.js →
// `saveLanded`, which answers null once the page has moved on, and the coordinator then paints nothing).
test('links: a save that lands after a switch paints nothing on the design now open', async ({ page }) => {
    await openWindowDesign(page, [{ id: 'd2', name: 'Other', patterns: morningOnlyPatterns(), updatedAt: 1750000000000, updatedBy: 'S. Siexample' }]);
    await page.evaluate(() => { /** @type {any} */ (window).__E2E.txHold = true; });
    await page.locator('#winMonSatEnd').fill('14:20');
    await page.locator('#winMonSatEnd').dispatchEvent('change');
    await page.locator('#linksSaveBtn').click();
    await expect(page.locator('#linksSaveBtn')).toBeDisabled();
    await switchToDesign(page, 'Other');
    await page.locator('.dialog-overlay.visible .dialog-btn-confirm').click();
    await expect(activeDesignName(page)).toHaveText('Other');
    await page.evaluate(() => { const e = /** @type {any} */ (window).__E2E; e.txHold = false; e.releaseTx(); });
    await expect.poll(() => page.evaluate(() => (/** @type {any} */ (window).__E2E.setWrites ?? [])
        .some((/** @type {any} */ w) => /\/d1$/.test(w.path)))).toBe(true);
    // The write is in; what follows it is the page's own promise chain, settled well inside a few frames.
    await page.evaluate(() => new Promise(r => setTimeout(r, 200)));
    await expect(page.locator('#linksSaveStatus'), 'no "✓ Saved" over a design nobody saved').not.toContainText('Saved');
    await expect(page.locator('#linksLastSaved')).toContainText('Last saved by S. Siexample');
    await switchToDesign(page, 'Morning heavy');   // …and it did land, on the design it saved
    await expect(page.locator('#winMonSatEnd')).toHaveValue('14:20');
});

// …AND NO OTHER PATH OPENS IT EITHER (24-hour check, Nov 2026). Deleting the open design, Keep only the shortlist and an
// old-length design back in the list each opened the FIRST design with no such check, so a design still saving that
// sorts first came back from its pre-save entry, and its next save met its own as a colleague's. The delete here.
test('links: deleting the open design does not open one whose save is still in flight', async ({ page }) => {
    await openWindowDesign(page, [{ id: 'd2', name: 'Other', patterns: morningOnlyPatterns(), updatedAt: 1750000000000, updatedBy: 'S. Siexample' }]);
    await page.evaluate(() => {
        const e = /** @type {any} */ (window).__E2E;
        e.txHold = true;      // the server is slow to answer the first save
        e.writesLand = true;  // …and once it has, the next save reads what it wrote
        // The server's copy of BOTH designs, so the delete's landed write does not leave it holding only that one.
        e.docsByQuery = { linkDesigns: e.docs.map((/** @type {any} */ d) => ({ ...d })) };
    });
    await page.locator('#winMonSatEnd').fill('14:20');
    await page.locator('#winMonSatEnd').dispatchEvent('change');
    await page.locator('#linksSaveBtn').click();
    await expect(page.locator('#linksSaveBtn')).toBeDisabled();
    await switchToDesign(page, 'Other');
    await page.locator('.dialog-overlay.visible .dialog-btn-confirm').click();
    await expect(activeDesignName(page)).toHaveText('Other');
    // Only the first save stays held: the delete goes straight through.
    await page.evaluate(() => { /** @type {any} */ (window).__E2E.txHold = false; });
    await sheetAction(page, 'designDeleteBtn');
    await clickDialogConfirm(page, '.dialog-overlay .dialog-btn-confirm');
    await expect(page.locator('#linksSaveStatus')).toContainText('“Morning heavy” is still saving, so a shortlisted proposal is open.');
    await expect(activeDesignName(page), 'not reopened over its own save').not.toHaveText('Morning heavy');
    await page.evaluate(() => /** @type {any} */ (window).__E2E.releaseTx());
    await expect(async () => {
        await switchToDesign(page, 'Morning heavy');
        await expect(activeDesignName(page)).toHaveText('Morning heavy', { timeout: 500 });
    }).toPass({ timeout: 10_000 });
    await expect(page.locator('#winMonSatEnd'), 'the version it saved').toHaveValue('14:20');
    await page.locator('#winMonSatEnd').fill('14:40');
    await page.locator('#winMonSatEnd').dispatchEvent('change');
    await page.locator('#linksSaveBtn').click();
    await expect(page.locator('#linksSaveStatus')).toHaveText('✓ Saved');
    await expect(page.locator('.dialog-overlay.visible'), 'no conflict with its own save').toHaveCount(0);
});

// DELETE WHILE THE DESIGN'S OWN SAVE IS IN FLIGHT (5 Dec 2026). The design is dirty until its save lands, so Delete
// asked "Save, then delete", whose save returned at once, and the page said "Couldn’t save … so nothing was deleted"
// of a save that went on to succeed. Asked before any dialog now, in the words a reopen uses.
test('links: Delete while the design\'s own save is in flight says it is still saving, and asks nothing', async ({ page }) => {
    await openWindowDesign(page, [{ id: 'd2', name: 'Other', patterns: morningOnlyPatterns(), updatedAt: 1750000000000, updatedBy: 'S. Siexample' }]);
    await page.evaluate(() => { /** @type {any} */ (window).__E2E.txHold = true; });   // the save stays in flight
    await page.locator('#winMonSatEnd').fill('14:20');
    await page.locator('#winMonSatEnd').dispatchEvent('change');
    await page.locator('#linksSaveBtn').click();
    await expect(page.locator('#linksSaveBtn')).toBeDisabled();
    await sheetAction(page, 'designDeleteBtn');
    await expect(page.locator('#linksSaveStatus')).toHaveText('“Morning heavy” is still saving — delete it once its save has finished.');
    await expect(page.locator('.dialog-overlay.visible'), 'no "Save, then delete" over a save already under way').toHaveCount(0);
    await expect(page.locator('#linksSaveStatus')).not.toContainText('Couldn’t save');
    await page.evaluate(() => { const e = /** @type {any} */ (window).__E2E; e.txHold = false; e.releaseTx(); });
    await expect(page.locator('#linksSaveStatus')).toHaveText('✓ Saved');
    await expect(activeDesignName(page), 'nothing was deleted').toHaveText('Morning heavy');
});

// EVERY QUESTION THAT DISCARDS UNSAVED WORK OPENS ON ITS SAFE ANSWER (24-hour check, Nov 2026). The header logo asked
// its own "Leave anyway?" under a plain "Leave", which took the focus, so one stray Enter threw a design's edits away;
// Create new, Switch and Import did the same. The logo now asks the shared leave question, and the three are `danger`.
test('links: the questions that discard unsaved work open on Cancel, and the way back to the Calendar asks the shared leave question', async ({ page }) => {
    // The way back is the header's logo below 1200px. From 1200px Satin's rail stands where the header was (its head
    // opens About, as the drawer's does: shared-cards.css, Satin's block; was design/satin/shared/desk.css → THE RAIL), so there the way back is the rail's
    // Calendar. Both are walked: the rail at the 1280px this opens at, the logo once the window is narrowed.
    await openWindowDesign(page, [{ id: 'd2', name: 'Other', patterns: morningOnlyPatterns(), updatedAt: 1750000000000, updatedBy: 'S. Siexample' }]);
    await page.locator('#winMonSatEnd').fill('14:20');
    await page.locator('#winMonSatEnd').dispatchEvent('change');
    await expect(page.locator('#linksSaveBtn')).toBeEnabled();
    const dialog = page.locator('.dialog-overlay.visible');
    /** @param {string} confirm */
    const opensOnCancel = async (confirm) => {
        await expect(dialog.locator('.dialog-btn-confirm')).toHaveText(confirm);
        await expect(dialog.locator('.dialog-btn-confirm')).toHaveClass(/danger/);
        await expect(dialog.locator('.dialog-btn-cancel'), `"${confirm}" is not where the focus opens`).toBeFocused();
        await dialog.locator('.dialog-btn-cancel').click();
        await expect(dialog).toHaveCount(0);
    };
    // A move WITHIN the page asks the shared discard question (page-session.js → DISCARD_QUESTION), titled, with the
    // action's own word on the button (shell audit O2, 16 Dec 2026): untitled, its accessible name was its whole message.
    const discardQuestion = page.getByRole('alertdialog', { name: 'Discard your unsaved changes?' });
    await switchToDesign(page, 'Other');
    await expect(discardQuestion).toContainText('They will be lost if you move on now.');
    await opensOnCancel('Switch');
    await sheetAction(page, 'newDesignBtn');
    await expect(discardQuestion).toBeVisible();
    await opensOnCancel('Create new');
    await sheetAction(page, 'importDesignBtn');
    await expect(discardQuestion).toBeVisible();
    await opensOnCancel('Import');
    const leaveQuestion = page.getByRole('alertdialog', { name: 'Leave without saving?' });
    await expect(page.locator('body'), 'the premise: at 1280px the rail stands').toHaveClass(/\bsp-rail\b/);
    await expect(page.locator('#appIcon'), 'and the header\'s logo is not drawn').toBeHidden();
    await page.locator('#navPanel .nav-panel-pill--calendar').click();
    await expect(leaveQuestion).toContainText('Your unsaved changes on this page will be lost.');
    await opensOnCancel('Leave without saving');
    await expect(page).toHaveURL(/link-designer\.html/);
    await expect(page.locator('#winMonSatEnd'), 'Keep editing keeps the work').toHaveValue('14:20');
    await page.setViewportSize({ width: 1100, height: 1000 });
    await expect(page.locator('body')).not.toHaveClass(/\bsp-rail\b/);
    await page.locator('#appIcon').click();
    await expect(leaveQuestion).toContainText('Your unsaved changes on this page will be lost.');
    await opensOnCancel('Leave without saving');
    await expect(page).toHaveURL(/link-designer\.html/);
    await expect(page.locator('#winMonSatEnd'), 'Keep editing keeps the work').toHaveValue('14:20');
    // Leaving is answered once: the browser's own "Leave site?" does not ask again.
    /** @type {string[]} */ const browserAsked = [];
    page.on('dialog', (d) => { browserAsked.push(d.type()); d.accept().catch(() => {}); });
    await page.locator('#appIcon').click();
    await dialog.locator('.dialog-btn-confirm').click();
    await expect(page, 'the logo goes back to the Calendar').not.toHaveURL(/link-designer\.html/);
    expect(browserAsked, 'no second question from the browser').toEqual([]);
});

test('links re-review: an offline save says it is in this browser, not "✓ Saved"', async ({ page, context }) => {
    // The store queues the write and returns 'queued'; the page read that as a server-confirmed save.
    // And it promised an upload "when you're back online", which a page iOS has closed cannot make: the
    // queue goes up the next time the Link Designer is open in this browser with a connection (iPhone audit, Nov 2026).
    await openWindowDesign(page);
    await page.evaluate(() => {   // no server, and no cached copy to consult — so the store queues
        const w = /** @type {any} */ (window);
        w.__E2E.txErrorCode = 'unavailable';
        w.__E2E.failGetDoc = true;
    });
    await context.setOffline(true);
    await page.locator('#winMonSatEnd').fill('14:20');
    await page.locator('#winMonSatEnd').dispatchEvent('change');
    await page.locator('#linksSaveBtn').click();
    const status = page.locator('#linksSaveStatus');
    await expect(status).toHaveText('Saved in this browser — it uploads the next time the Link Designer is open here with a connection');
    await expect(status).not.toContainText('back online');
    await expect(status).not.toContainText('✓');
    await expect(status).not.toHaveClass(/\bok\b/);
    // The masthead's pill says it too, rather than "Saved today at …" off this device's clock (links-app-4).
    await expect(page.locator('#designStatusLong')).toHaveText('Saved in this browser');
    // …and so does the PRINTED sheet, which goes to the assessing manager: "Last saved by <name> · <date>" named a
    // version the server may never hold (link audit, 16 Dec 2026). `beforeprint` stamps it, as a print from the menu does.
    await page.evaluate(() => window.dispatchEvent(new Event('beforeprint')));
    await expect(page.locator('#printDesignName')).toContainText('Saved in this browser only — not yet on the server');
    await expect(page.locator('#printDesignName')).not.toContainText('Last saved by');
    await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
    await context.setOffline(false);
});

// A DESIGN REMOVED FOR GOOD, SAVED OFFLINE (links-design-12). Offline, the store consults what this
// device holds before it queues a save. Plain getDoc rejects offline for a document the cache KNOWS was
// deleted exactly as for one it never held (measured against the real SDK), so the save was queued over
// a design a colleague had removed for good, and brought it back on sync. The page now hands the store
// getDocFromCache, which tells the two apart.
test('links: an offline save of a design this device knows was removed for good is not queued', async ({ page, context }) => {
    await openWindowDesign(page);
    await page.evaluate(() => {
        const w = /** @type {any} */ (window);
        w.__E2E.txErrorCode = 'unavailable';   // no server
        w.__E2E.failGetDoc = true;             // and offline getDoc rejects, as the real one does
        w.__E2E.docCache = { d1: null };       // the cache recorded that the design was removed
    });
    await context.setOffline(true);
    await page.locator('#winMonSatEnd').fill('14:20');
    await page.locator('#winMonSatEnd').dispatchEvent('change');
    await page.locator('#linksSaveBtn').click();
    await expect(page.locator('.dialog-overlay.visible')).toContainText('removed this design for good');
    const written = await page.evaluate(() => (/** @type {any} */ (window).__E2E.setWrites || [])
        .filter((/** @type {any} */ w) => /\/d1$/.test(w.path)).length);
    expect(written, 'nothing is queued over the removed design').toBe(0);
    await context.setOffline(false);
});

// ── A design MADE while a write is in flight (whole-app fix, Nov 2026 — links-app-3) ─────────────────
// A create resolves only when the server answers. With the signal up but not answering, Save a copy
// as… and New blank design showed nothing, a second press passed the duplicate-name check (the first
// was not in the list yet) and made two, and the landing opened the new design over whatever had been
// done meanwhile, clearing `dirty` over it. The create is HELD here (addDocHold), as the slow server.
test('links: Save a copy as… says it is saving, makes one copy per press, and a late landing keeps later edits', async ({ page }) => {
    // The held create is IN FLIGHT only until the slow-save bound (8s) calls it queued, and on CI's shared
    // iPhone runner the steps below took longer than that: the copy was "Saved in this browser" before the
    // second press (10 Nov 2026). The bound is the next test but one's subject, on a fake clock; here it is
    // set past any run's length, and the page is asked which value it got.
    await page.route('**/slow-save.js', async (route) => {
        const res = await route.fetch();
        await route.fulfill({ response: res, body: (await res.text()).replace(/export const SLOW_SAVE_MS = \d+;/, 'export const SLOW_SAVE_MS = 600000;') });
    });
    await openWindowDesign(page);
    expect(await page.evaluate(async () => (await import('/slow-save.js')).SLOW_SAVE_MS), 'premise: the bound is out of the way').toBe(600000);
    await page.evaluate(() => { /** @type {any} */ (window).__E2E.addDocHold = true; });
    const status = page.locator('#linksSaveStatus');
    await sheetAction(page, 'dupDesignBtn');
    await page.locator('.dialog-overlay .dialog-input').fill('Copy A');
    await clickDialogConfirm(page, '.dialog-overlay .dialog-btn-confirm');
    await expect(status).toHaveText('Saving a copy as “Copy A”…');

    // A second press while it is in flight makes nothing more.
    await sheetAction(page, 'dupDesignBtn');
    await expect(status).toContainText('“Copy A” is still being created');
    await expect(page.locator('.dialog-overlay'), 'no second name prompt').toHaveCount(0);

    // The designer carries on, and edits the design in front of them.
    await page.locator('#winMonSatEnd').fill('22:00');
    await page.locator('#winMonSatEnd').dispatchEvent('change');
    await expect(page.locator('#linksSaveBtn')).toBeEnabled();

    // The copy lands: it joins the list, and does NOT open over the edit.
    await page.evaluate(() => /** @type {any} */ (window).__E2E.releaseAddDoc());
    await expect(status).toContainText('The copy “Copy A” is in the list');
    await expect(status).toContainText('edited meanwhile');
    await expect(activeDesignName(page)).toHaveText('Morning heavy');
    await expect(page.locator('#winMonSatEnd')).toHaveValue('22:00');
    await expect(page.locator('#linksSaveBtn'), 'the edit is still unsaved work').toBeEnabled();
    await expect(designOptions(page).filter({ hasText: 'Copy A' })).toHaveCount(1);
    const added = () => page.evaluate(() => (/** @type {any} */ (window).__E2E.setWrites || []).filter((/** @type {any} */ w) => w.added).length);
    expect(await added(), 'two presses, one copy').toBe(1);

    // And a New blank design that nothing interrupts opens when it lands, as it always did.
    await page.locator('#linksSaveBtn').click();
    await expect(status).toHaveText('✓ Saved');
    await page.evaluate(() => { /** @type {any} */ (window).__E2E._addDocGate = null; });   // hold the next create too
    await sheetAction(page, 'newDesignBtn');
    await page.locator('.dialog-overlay .dialog-input').fill('Option N');
    await clickDialogConfirm(page, '.dialog-overlay .dialog-btn-confirm');
    await expect(status).toHaveText('Creating “Option N”…');
    await sheetAction(page, 'newDesignBtn');
    await expect(status).toContainText('“Option N” is still being created');
    await page.evaluate(() => /** @type {any} */ (window).__E2E.releaseAddDoc());
    await expect(activeDesignName(page)).toHaveText('Option N');
    expect(await added()).toBe(2);
});

// A DELETE THAT LANDS AFTER AN EDIT KEEPS THE EDIT (link-designer-design's lead on deleteDesign). The soft delete
// is a transaction now (links-design-2's delete half), so the e2e can hold it with `txHold`, as a slow
// server does. The design goes to the bin as it was last SAVED, and what was changed while the delete was
// in flight stays on screen as an unsaved new design: the landing used to open the next design over it.
test('links: a delete that lands after an edit keeps the edit, as a new unsaved design', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('myb_links_active_design', 'd1'));
    await openWindowDesign(page, [{ id: 'd2', name: 'Other', patterns: {}, updatedAt: 1750000000000, updatedBy: 'S. Siexample' }]);
    await expect(activeDesignName(page)).toHaveText('Morning heavy');
    await page.evaluate(() => { /** @type {any} */ (window).__E2E.txHold = true; });   // the server is slow to answer
    await sheetAction(page, 'designDeleteBtn');
    await clickDialogConfirm(page, '.dialog-overlay .dialog-btn-confirm');
    const status = page.locator('#linksSaveStatus');
    await expect(status).toHaveText('Deleting “Morning heavy”…');
    await page.locator('#winMonSatEnd').fill('14:20');   // the designer carries on
    await page.locator('#winMonSatEnd').dispatchEvent('change');
    await page.evaluate(() => /** @type {any} */ (window).__E2E.releaseTx());
    await expect(status).toContainText('“Morning heavy” is in Recently deleted. What you changed while it was being deleted is still here, not saved');
    await expect(activeDesignName(page), 'not the next design, opened over the edit').toHaveText('Untitled design');
    await expect(page.locator('#winMonSatEnd')).toHaveValue('14:20');
    await expect(page.locator('#linksSaveBtn'), 'still unsaved work').toBeEnabled();
});

// A DELETE QUEUED IN THIS BROWSER IS NOT REPORTED AS DONE (link audit, 16 Dec 2026). Offline, the store queues it and
// says so (`queued`), but the page dropped the flag and said "is in Recently deleted" while colleagues still saw the
// design live — the success claim link-designer.md forbids a queued save.
test('links: a delete made offline says it is in this browser only', async ({ page, context }) => {
    await page.addInitScript(() => localStorage.setItem('myb_links_active_design', 'd1'));
    await openWindowDesign(page, [
        { id: 'd2', name: 'Other', patterns: morningOnlyPatterns(), updatedAt: 1750000000000, updatedBy: 'S. Siexample' },
    ]);
    await expect(activeDesignName(page)).toHaveText('Morning heavy');
    await page.evaluate(() => {   // no server, and no cached copy to consult — so the store queues
        const w = /** @type {any} */ (window);
        w.__E2E.txErrorCode = 'unavailable';
        w.__E2E.failGetDoc = true;
    });
    await context.setOffline(true);
    await sheetAction(page, 'designDeleteBtn');
    await clickDialogConfirm(page, '.dialog-overlay .dialog-btn-confirm');
    const status = page.locator('#linksSaveStatus');
    await expect(status).toContainText('“Morning heavy” is in Recently deleted in this browser only — colleagues still see it until it uploads');
    await expect(status).not.toHaveClass(/\bok\b/);
    await context.setOffline(false);
});

// …AND ONE THAT LANDS AFTER THE PAGE HAS MOVED ON LEAVES THE PAGE'S COMPARISON ALONE (whole-app check, Nov
// 2026). Nothing opens in the deleted design's place then, and that alone used to end compare mode: a comparison
// the designer had started on another design, between two designs neither of which was being deleted.
test('links: a delete that lands after the page moved to another design leaves that design\'s comparison on', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('myb_links_active_design', 'd1'));
    await openWindowDesign(page, [
        { id: 'd2', name: 'Other', patterns: morningOnlyPatterns(), updatedAt: 1750000000000, updatedBy: 'S. Siexample' },
        { id: 'd3', name: 'Third', patterns: morningOnlyPatterns(), updatedAt: 1750000000000, updatedBy: 'S. Siexample' },
    ]);
    await expect(activeDesignName(page)).toHaveText('Morning heavy');
    await page.evaluate(() => { /** @type {any} */ (window).__E2E.txHold = true; });   // the server is slow to answer
    await sheetAction(page, 'designDeleteBtn');
    await clickDialogConfirm(page, '.dialog-overlay .dialog-btn-confirm');
    await expect(page.locator('#linksSaveStatus')).toHaveText('Deleting “Morning heavy”…');
    await switchToDesign(page, 'Other');                                  // the designer moves on…
    await expect(activeDesignName(page)).toHaveText('Other');
    await sheetAction(page, 'compareBtn');                                // …and compares it with a third design
    await page.locator('#compareChips .design-chip-name[data-id="d3"]').click();
    await expect(page.locator('#compareGridsWrap')).toHaveClass(/compare-mode-active/);
    // The chosen chip says so to a screen reader, and only that one (whole-app review, 24 Nov 2026).
    await expect(page.locator('#compareChips .design-chip-name[data-id="d3"]')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#compareChips .design-chip-name[aria-pressed="true"]')).toHaveCount(1);
    await page.evaluate(() => /** @type {any} */ (window).__E2E.releaseTx());
    await expect(page.locator('#linksSaveStatus')).toContainText('is in Recently deleted');
    await expect(page.locator('#compareGridsWrap'), 'compare mode ended, though neither design in it was deleted')
        .toHaveClass(/compare-mode-active/);
    await expect(page.locator('body')).toHaveClass(/link-designer-compare-on/);
    await expect(activeDesignName(page)).toHaveText('Other');
});

// A NEW DESIGN THE SERVER DOES NOT ANSWER (links-design-2's create half). Online — the browser says so —
// with a server that never replies, New blank design said "Creating …" until the signal came back,
// while the designer went on working. The store now names the document first and gives the create as
// long as a slow save gets, then calls it queued: the design opens, saved in this browser. The page's
// clock is a fake one here, so the bound itself is what is waited for, not eight real seconds.
test('links: a new design the server does not answer opens, saved in this browser, instead of "Creating…" for ever', async ({ page }) => {
    const { SLOW_SAVE_MS } = await import('../slow-save.js');
    await page.clock.install();
    await openWindowDesign(page);
    await page.evaluate(() => { /** @type {any} */ (window).__E2E.addDocHold = true; });   // the server never answers
    await sheetAction(page, 'newDesignBtn');
    await page.locator('.dialog-overlay .dialog-input').fill('Option N');
    await clickDialogConfirm(page, '.dialog-overlay .dialog-btn-confirm');
    const status = page.locator('#linksSaveStatus');
    await expect(status).toHaveText('Creating “Option N”…');
    await page.clock.fastForward(SLOW_SAVE_MS);
    await expect(status).toHaveText('Saved in this browser — it uploads the next time the Link Designer is open here with a connection');
    await expect(activeDesignName(page)).toHaveText('Option N');
    await expect(page.locator('#designStatusLong')).toHaveText('Saved in this browser');
    const made = await page.evaluate(() => (/** @type {any} */ (window).__E2E.setWrites || []).filter((/** @type {any} */ w) => w.added));
    expect(made.map((/** @type {any} */ w) => w.path), 'one create, named before it was written').toEqual([expect.stringMatching(/^linkDesigns\/e2e-added-\d+$/)]);
});

// A copy made OFFLINE is only in this browser's queue (links-app-4). It used to open as plain "Saved",
// with nothing to say the server does not have it yet — unlike a Save in the same state.
test('links: a copy made offline says it is saved in this browser, not "Saved"', async ({ page, context }) => {
    await openWindowDesign(page);
    await context.setOffline(true);
    await sheetAction(page, 'dupDesignBtn');
    await page.locator('.dialog-overlay .dialog-input').fill('Offline copy');
    await clickDialogConfirm(page, '.dialog-overlay .dialog-btn-confirm');
    const status = page.locator('#linksSaveStatus');
    await expect(status).toHaveText('Saved in this browser — it uploads the next time the Link Designer is open here with a connection');
    await expect(status).not.toHaveClass(/\bok\b/);
    // …and so does the masthead's pill, where it said "Saved" (links-app-4).
    await expect(activeDesignName(page)).toHaveText('Offline copy');
    await expect(page.locator('#designStatus')).toHaveClass(/dm-status--queued/);
    await expect(page.locator('#designStatusLong')).toHaveText('Saved in this browser');
    await expect(page.locator('#designStatusShort')).toHaveText('Saved here');
    await context.setOffline(false);
    // The signal back, the server has the copy, and the pill stops saying it is only here (store rule 6, v26.03).
    await expect(page.locator('#designStatus')).not.toHaveClass(/dm-status--queued/);
});

// AN IMPORT MADE OFFLINE is only in this browser's queue too. Its line said so (links-design-8), and the
// masthead's pill still said "Saved", as though a colleague could already open it: the coordinator keeps
// the queued designs for the pill, and the import panel never told it about one.
test('links: an import made offline says it is saved in this browser, in the pill as well as the line', async ({ page, context }) => {
    await openWindowDesign(page);
    await context.setOffline(true);
    await sheetAction(page, 'importDesignBtn');
    await page.locator('#linksImportText').fill('1\tNA\t06:20-13:50\tRD\tRD\t06:20-13:50\t06:20-13:50\t06:20-14:20');
    await page.locator('#linksImportCheck').click();
    await page.locator('#linksImportName').fill('Offline import');
    await page.locator('#linksImportSave').click();
    await expect(page.locator('#linksSaveStatus')).toContainText('Saved in this browser — it uploads the next time the Link Designer is open here with a connection');
    await expect(activeDesignName(page)).toHaveText('Offline import');
    await expect(page.locator('#designStatusLong')).toHaveText('Saved in this browser');
    await expect(page.locator('#designStatusShort')).toHaveText('Saved here');
    await expect(page.locator('#designStatus')).toHaveClass(/dm-status--queued/);
    await context.setOffline(false);
    await expect(page.locator('#designStatus'), 'confirmed by the server: no longer only here').not.toHaveClass(/dm-status--queued/);
});

// A row stays tappable through its sheet's fade, and each tap closes the sheet and runs the row after
// the fade — so a DOUBLE TAP ran it twice (links-app-11): Compare on and straight back off, two Rename
// prompts, and on a picker row two "unsaved changes" questions stacked.
test('links: a double tap on a ··· More row runs it once, and on a picker row asks once', async ({ page }) => {
    await openLinksWithDesigns(page);
    await openDesignSheet(page);
    await page.locator('#compareBtn').dblclick();
    await expect(page.locator('#compareBtn'), 'compare is ON — not on and straight back off').toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('body')).toHaveClass(/link-designer-compare-on/);
    await page.waitForTimeout(700);   // the second tap's run would land 500ms after it; prove it did not
    await expect(page.locator('#compareBtn')).toHaveAttribute('aria-pressed', 'true');
    await sheetAction(page, 'compareBtn');   // the sheet re-arms on the next opening
    await expect(page.locator('#compareBtn')).toHaveAttribute('aria-pressed', 'false');

    await openDesignSheet(page);
    await page.locator('#designRenameMenuBtn').dblclick();
    await expect(page.locator('.dialog-overlay')).toHaveCount(1);
    await page.waitForTimeout(700);
    await expect(page.locator('.dialog-overlay'), 'one Rename prompt').toHaveCount(1);
    await page.locator('.dialog-overlay .dialog-btn-cancel').click();
    await expect(page.locator('.dialog-overlay')).toHaveCount(0);

    // A picker row, with unsaved work: one question.
    await page.locator('#brushBar .brush-chip').nth(2).click();
    await page.locator('.shift-cell-btn').first().click();
    await expect(page.locator('#linksSaveBtn')).toBeEnabled();
    await openDesignPicker(page);
    await designOptions(page).filter({ hasText: 'Design B' }).dblclick();
    await expect(page.locator('.dialog-overlay')).toHaveCount(1);
    await page.waitForTimeout(700);
    await expect(page.locator('.dialog-overlay'), 'one switch question').toHaveCount(1);
});

test('links re-review: declining to replace your OWN other version is not worded as "theirs"', async ({ page }) => {
    await openWindowDesign(page);
    await page.evaluate(() => {   // this design was saved since, under this member's own name
        const w = /** @type {any} */ (window);
        w.__E2E.txDocs = w.__E2E.docs.map((/** @type {any} */ d) => d.id === 'd1'
            ? { ...d, updatedAt: 1760000000000, updatedBy: 'G. Miller', revision: 7 } : d);
    });
    await page.locator('#winMonSatEnd').fill('14:20');
    await page.locator('#winMonSatEnd').dispatchEvent('change');
    await page.locator('#linksSaveBtn').click();
    const dialog = page.locator('.dialog-overlay.visible');
    await expect(dialog).toContainText('This design changed');
    await dialog.locator('.dialog-btn-cancel').click();
    await expect(dialog).toContainText('Keep your version too?');
    await expect(dialog).toContainText('That version stays as it is');
    await expect(dialog).not.toContainText('Their');
});

// ── A REFUSED SAVE IS NEWS ABOUT THE LIST (whole-app check, Nov 2026) ─────────────────────────────
// The list is read when the page opens and not again, so after a save met a colleague's version, compare and
// reopening the design both read the copy loaded at the start: the designer's own old version passed off as the
// colleague's, with their changes nowhere. Each test opens "Morning heavy" last saved by this designer, and then
// the SERVER holds S. Siexample's later save of it — line 1's Monday moved to a close — for every read from there on.
/** @param {import('@playwright/test').Page} page @param {any[]} [extraDocs] */
async function colleagueSavedSince(page, extraDocs = []) {
    await page.setViewportSize({ width: 1280, height: 1000 });
    await seedSession(page, 'G. Miller');
    await page.addInitScript(([patterns, extra]) => {
        localStorage.setItem('myb_links_welcome_seen', '1');
        const w = /** @type {any} */ (window); w.__E2E = w.__E2E || {};
        w.__E2E.docs = [{ id: 'd1', name: 'Morning heavy', patterns, updatedAt: 1750000000000, updatedBy: 'G. Miller', revision: 3 }, ...extra];
    }, [morningOnlyPatterns(), extraDocs]);
    await page.goto('/link-designer.html');
    await expect(page.locator('#linksGridBodyRows tr')).toHaveCount(ROTATING_LINES);
    await page.evaluate(() => {
        const w = /** @type {any} */ (window);
        w.__E2E.docs = w.__E2E.docs.map((/** @type {any} */ d) => d.id !== 'd1' ? d : {
            ...d, patterns: { ...d.patterns, 1: { ...d.patterns['1'], mon: '15:45-23:55' } },
            updatedAt: 1760000000000, updatedBy: 'S. Siexample', revision: 4,
        });
        w.__E2E.txDocs = w.__E2E.docs;
    });
    // An edit of the designer's own, so Save has something to write.
    await page.locator('#winMonSatEnd').fill('14:20');
    await page.locator('#winMonSatEnd').dispatchEvent('change');
}

test('links: after declining to replace a colleague\'s save, reopening the design shows THEIR version', async ({ page }) => {
    await colleagueSavedSince(page, [{ id: 'd2', name: 'Other', patterns: morningOnlyPatterns(), updatedAt: 1750000000000, updatedBy: 'S. Siexample' }]);
    await page.locator('#linksSaveBtn').click();
    const dialog = page.locator('.dialog-overlay.visible');
    await expect(dialog).toContainText('Someone else saved');
    await dialog.locator('.dialog-btn-cancel').click();                   // do not replace theirs
    await expect(dialog).toContainText('Keep your version too?');
    await dialog.locator('.dialog-btn-cancel').click();                   // "Not now"
    await expect(page.locator('.dialog-overlay.visible')).toHaveCount(0);
    // The line said a refresh would throw the work away; a hidden page keeps it now. Say what Save does instead.
    await expect(page.locator('#linksSaveStatus')).toHaveText('Not saved — your changes are still here. Save asks again, and can keep them as a new design.');
    await waitForReadsToLand(page);
    // Both "Last saved" surfaces name the save the conflict was about, not the one loaded with the page.
    await expect(page.locator('#designWhoName')).toHaveText('S. Siexample');
    await expect(page.locator('#linksLastSaved')).toContainText('S. Siexample');
    await expect(page.locator('#winMonSatEnd'), 'the working copy is left as it was').toHaveValue('14:20');
    await switchToDesign(page, 'Other');
    const leave = page.locator('.dialog-overlay.visible');
    await expect(leave).toContainText('unsaved changes');
    await leave.locator('.dialog-btn-confirm').click();
    await expect(activeDesignName(page)).toHaveText('Other');
    await switchToDesign(page, 'Morning heavy');
    await expect(activeDesignName(page)).toHaveText('Morning heavy');
    await expect(page.locator('#linksGridBodyRows tr').first(), 'reopened, it is the designer\'s OWN old copy')
        .toContainText('15:45');
});

test('links: "Save mine as new" after a colleague\'s save asks nothing more, keeps the copy listed, and compare shows THEIR version', async ({ page }) => {
    await colleagueSavedSince(page);
    await page.locator('#linksSaveBtn').click();
    const dialog = page.locator('.dialog-overlay.visible');
    await expect(dialog).toContainText('Someone else saved');
    // The list is re-read from here, and that read is HELD until the copy below has joined the list: an answer
    // older than the copy must not take it out of the picker.
    await page.evaluate(() => { /** @type {any} */ (window).__E2E.docsHeld = true; });
    await dialog.locator('.dialog-btn-cancel').click();
    await expect(dialog).toContainText('Keep your version too?');
    await dialog.locator('.dialog-btn-confirm').click();                  // "Save mine as new"
    // Straight to the name: the "goes back to its last save. Duplicate anyway?" question was a third one,
    // about the choice just made (the path from a deleted design never asked it).
    const next = page.locator('.dialog-overlay.visible');
    await expect(next).toContainText('Name for the copy');
    await expect(next).not.toContainText('last save');
    await next.locator('.dialog-btn-confirm').click();
    await expect(activeDesignName(page)).toHaveText('Morning heavy — copy');
    await page.evaluate(() => { /** @type {any} */ (window).__E2E.docsHeld = false; });
    await waitForReadsToLand(page);
    await openDesignPicker(page);
    await expect(designOptions(page).filter({ hasText: 'Morning heavy — copy' }), 'the copy left the list when the older answer landed').toHaveCount(1);
    await page.locator('#designPickerClose').click();
    await sheetAction(page, 'compareBtn');
    await page.locator('#compareChips .design-chip-name[data-id="d1"]').click();
    await expect(page.locator('#compareGridBodyRowsB tr').first(), 'compare shows the designer\'s OWN old copy as the colleague\'s')
        .toContainText('15:45');
});

test('links: a design deleted here while the list was being re-read stays out of the list', async ({ page }) => {
    // The other half of an answer older than the page: it still holds a design this page binned since it was asked.
    await colleagueSavedSince(page, [{ id: 'd2', name: 'Other', patterns: morningOnlyPatterns(), updatedAt: 1750000000000, updatedBy: 'S. Siexample' }]);
    await page.locator('#linksSaveBtn').click();
    const dialog = page.locator('.dialog-overlay.visible');
    await expect(dialog).toContainText('Someone else saved');
    await page.evaluate(() => { /** @type {any} */ (window).__E2E.docsHeld = true; });   // the re-read is out from here
    await dialog.locator('.dialog-btn-cancel').click();
    await expect(dialog).toContainText('Keep your version too?');
    await dialog.locator('.dialog-btn-cancel').click();                   // "Not now"
    await switchToDesign(page, 'Other');
    const leave = page.locator('.dialog-overlay.visible');
    await expect(leave).toContainText('unsaved changes');
    await leave.locator('.dialog-btn-confirm').click();
    await expect(activeDesignName(page)).toHaveText('Other');
    await sheetAction(page, 'designDeleteBtn');
    await clickDialogConfirm(page, '.dialog-overlay .dialog-btn-confirm');
    await expect(activeDesignName(page)).toHaveText('Morning heavy');     // the next design opens in its place
    await page.evaluate(() => { /** @type {any} */ (window).__E2E.docsHeld = false; });
    await waitForReadsToLand(page);
    await openDesignPicker(page);
    await expect(designOptions(page).filter({ hasText: 'Morning heavy' })).toHaveCount(1);
    await expect(designOptions(page).filter({ hasText: 'Other' }), 'the answer read before the delete put it back in the list').toHaveCount(0);
    await page.locator('#designPickerClose').click();
    // …and the bin, which the same answer replaces, keeps the row the delete put there.
    await sheetAction(page, 'designBinBtn');
    await expect(page.locator('#designBinList'), 'the answer read before the delete took it out of Recently deleted').toContainText('Other');
});

test('links: a design saved here while the list was being re-read keeps what was saved', async ({ page }) => {
    // The third half: the answer holds the design as it was before this page saved it.
    await colleagueSavedSince(page, [{ id: 'd2', name: 'Other', patterns: morningOnlyPatterns(), updatedAt: 1750000000000, updatedBy: 'S. Siexample' }]);
    await page.locator('#linksSaveBtn').click();
    const dialog = page.locator('.dialog-overlay.visible');
    await expect(dialog).toContainText('Someone else saved');
    await page.evaluate(() => { /** @type {any} */ (window).__E2E.docsHeld = true; });   // the re-read is out from here
    await dialog.locator('.dialog-btn-cancel').click();
    await expect(dialog).toContainText('Keep your version too?');
    await dialog.locator('.dialog-btn-cancel').click();                   // "Not now"
    await switchToDesign(page, 'Other');
    const leave = page.locator('.dialog-overlay.visible');
    await expect(leave).toContainText('unsaved changes');
    await leave.locator('.dialog-btn-confirm').click();
    await expect(activeDesignName(page)).toHaveText('Other');
    await page.locator('#winMonSatEnd').fill('21:00');
    await page.locator('#winMonSatEnd').dispatchEvent('change');
    await page.locator('#linksSaveBtn').click();
    await expect(page.locator('#linksSaveStatus')).toHaveText('✓ Saved');
    await page.evaluate(() => { /** @type {any} */ (window).__E2E.docsHeld = false; });
    await waitForReadsToLand(page);
    await switchToDesign(page, 'Morning heavy');
    await expect(activeDesignName(page)).toHaveText('Morning heavy');
    await expect(page.locator('#linksGridBodyRows tr').first(), 'the design left alone is the answer\'s').toContainText('15:45');
    await switchToDesign(page, 'Other');
    await expect(activeDesignName(page)).toHaveText('Other');
    await expect(page.locator('#winMonSatEnd'), 'the answer read before the save replaced what was saved').toHaveValue('21:00');
});

test('links: a save that meets a colleague\'s version after the page moved on, opened to check, shows THAT version', async ({ page }) => {
    await colleagueSavedSince(page, [{ id: 'd2', name: 'Other', patterns: morningOnlyPatterns(), updatedAt: 1750000000000, updatedBy: 'S. Siexample' }]);
    await page.evaluate(() => { /** @type {any} */ (window).__E2E.txHold = true; });   // the save stays in flight
    await page.locator('#linksSaveBtn').click();
    await expect(page.locator('#linksSaveBtn')).toBeDisabled();
    await switchToDesign(page, 'Other');
    const leave = page.locator('.dialog-overlay.visible');
    await expect(leave).toContainText('unsaved changes');
    await leave.locator('.dialog-btn-confirm').click();
    await expect(activeDesignName(page)).toHaveText('Other');
    await page.evaluate(() => { /** @type {any} */ (window).__E2E.releaseTx(); });
    await expect(page.locator('#linksSaveStatus')).toContainText('changed elsewhere while saving. Open it to check.');
    await waitForReadsToLand(page);
    await switchToDesign(page, 'Morning heavy');
    await expect(activeDesignName(page)).toHaveText('Morning heavy');
    await expect(page.locator('#linksGridBodyRows tr').first(), '"Open it to check" opened the copy loaded with the page')
        .toContainText('15:45');
});

// THE CONFLICT QUESTION STATES ITS TIME ON THE APP'S ONE CLOCK FACE. It was a bare
// toLocaleTimeString('en-GB', …), which leaves the hour cycle to the locale data; where that falls back
// to 12-hour it read "at 08:53 am" beside a save row on the 24-hour clock. `formatClock` pins 24-hour.
// The fallback is SIMULATED: any call that leaves the hour cycle unset is answered in 12-hour.
test('links: the "this design changed" question states its time on the 24-hour clock', async ({ page }) => {
    await page.addInitScript(() => {
        const native = Date.prototype.toLocaleTimeString;
        Object.defineProperty(Date.prototype, 'toLocaleTimeString', {
            configurable: true, writable: true,
            value(/** @type {any} */ locales, /** @type {any} */ options) {
                const unset = options && options.hourCycle === undefined && options.hour12 === undefined;
                return native.call(this, locales, unset ? { ...options, hourCycle: 'h12' } : options);
            },
        });
    });
    await openWindowDesign(page);
    await page.evaluate(() => {   // this design was saved since, under this member's own name
        const w = /** @type {any} */ (window);
        w.__E2E.txDocs = w.__E2E.docs.map((/** @type {any} */ d) => d.id === 'd1'
            ? { ...d, updatedAt: 1760000000000, updatedBy: 'G. Miller', revision: 7 } : d);
    });
    await page.locator('#winMonSatEnd').fill('14:20');
    await page.locator('#winMonSatEnd').dispatchEvent('change');
    await page.locator('#linksSaveBtn').click();
    const dialog = page.locator('.dialog-overlay.visible');
    await expect(dialog).toContainText('This design changed');
    const clock = await page.evaluate(() => new Date(1760000000000)
        .toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }));
    await expect(dialog).toContainText(`was saved at ${clock} after you opened this page`);
});

// ── UNSAVED WORK OUTLIVES THE PAGE (iPhone audit, Nov 2026) ─────────────────────────────────────
// The grid and the window lived only in memory, and iOS discards a hidden page without asking. The
// working copy is now kept whenever the page is hidden and offered on the next load (unsaved-draft.js)
// — with the baseline it was edited against, so a colleague's save since still meets the conflict
// question instead of being overwritten by a copy nobody has looked at again.
/** Hide or show the page the way iOS does: the state changes, then the event fires.
 *  @param {import('@playwright/test').Page} page @param {'hidden'|'visible'} state */
async function setVisibility(page, state) {
    await page.evaluate((s) => {
        Object.defineProperty(document, 'visibilityState', { value: s, configurable: true });
        document.dispatchEvent(new Event('visibilitychange'));
    }, state);
}
/** Reload past the browser's own "Leave site?", which unsaved work arms on a desktop engine.
 *  @param {import('@playwright/test').Page} page */
async function reloadPastLeaveSite(page) {
    const accept = (/** @type {import('@playwright/test').Dialog} */ d) => d.accept().catch(() => {});
    page.on('dialog', accept);
    await page.reload();
    page.off('dialog', accept);
}
const LINKS_DRAFT = 'myb_draft_links_G.%20Miller';

/** Move the Mon–Sat finish on "Morning heavy", hide the page, and return the time the offer names.
 *  @param {import('@playwright/test').Page} page */
async function editWindowAndHide(page) {
    await page.clock.setFixedTime(new Date('2026-11-07T14:20:00Z'));
    await openWindowDesign(page);
    await page.locator('#winMonSatEnd').fill('14:20');
    await page.locator('#winMonSatEnd').dispatchEvent('change');
    await expect(page.locator('#linksSaveBtn')).toBeEnabled();
    await setVisibility(page, 'hidden');
    const kept = await page.evaluate((k) => JSON.parse(localStorage.getItem(k) || 'null'), LINKS_DRAFT);
    expect(kept?.scope, 'hidden while unsaved: the design is kept').toEqual({ design: 'd1' });
    expect(kept?.data?.window?.monSat?.end).toBe('14:20');
    expect(kept?.data?.baseline, '…with the version it was edited against')
        .toEqual({ loadedRevision: null, loadedUpdatedAt: 1750000000000, baselineUnknown: false });
    return page.evaluate(() => new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }));
}

test('links: unsaved work kept when the page was hidden is offered on the next load — and a colleague\'s save since still asks', async ({ page }) => {
    const clock = await editWindowAndHide(page);
    // S. Siexample saves "Morning heavy" while this phone has Link Designer in the background. The reload reads HER
    // version, so only the baseline the draft kept can tell the next save what it would overwrite.
    await page.addInitScript(() => {
        const w = /** @type {any} */ (window);
        w.__E2E.docs = w.__E2E.docs.map((/** @type {any} */ d) => (d.id === 'd1'
            ? { ...d, revision: 7, updatedAt: 1760000000000, updatedBy: 'S. Siexample' } : d));
    });
    await reloadPastLeaveSite(page);
    const offer = page.locator('.dialog-overlay.visible');
    await expect(offer).toContainText(`Restore your unsaved changes from ${clock}?`);
    await expect(page.locator('#winMonSatEnd'), 'nothing is put back before the answer').toHaveValue('23:55');
    await offer.getByRole('button', { name: 'Restore' }).click();
    await expect(page.locator('#winMonSatEnd')).toHaveValue('14:20');
    await expect(page.locator('#linksSaveBtn'), 'back as UNSAVED work').toBeEnabled();
    expect(await page.evaluate((k) => localStorage.getItem(k), LINKS_DRAFT), 'cleared once it is the page\'s work again').toBeNull();
    await page.locator('#linksSaveBtn').click();
    const dialog = page.locator('.dialog-overlay.visible');
    await expect(dialog).toContainText('Someone else saved');
    await expect(dialog).toContainText('S. Siexample saved a different version');
});

test('links: Discard deletes the kept work and leaves the saved design as it was', async ({ page }) => {
    const clock = await editWindowAndHide(page);
    await reloadPastLeaveSite(page);
    const offer = page.locator('.dialog-overlay.visible');
    await expect(offer).toContainText(`Restore your unsaved changes from ${clock}?`);
    await offer.getByRole('button', { name: 'Discard' }).click();
    await expect(page.locator('.dialog-overlay')).toHaveCount(0);
    await expect(page.locator('#winMonSatEnd')).toHaveValue('23:55');
    await expect(page.locator('#linksSaveBtn'), 'nothing unsaved').toBeDisabled();
    expect(await page.evaluate((k) => localStorage.getItem(k), LINKS_DRAFT)).toBeNull();
});

// A draft of a design that was NEVER saved comes back as a new design (links-app-9). That path set the
// ids and nothing else, so the sticky row went on reading "Last saved by S. Siexample …" — the design the
// load had opened a moment before — and the generator went on showing THAT design's remembered table.
test('links: a never-saved draft restored as a new design names no saver, and shows its own targets', async ({ page }) => {
    await seedContractTargets(page, { designIds: ['unsaved'] });   // the table a new design builds from: 5 cover weeks
    await page.addInitScript(() => {
        // Morning heavy's own remembered table, with a cover week more, so the two can be told apart.
        localStorage.setItem('myb_links_gen_d1', JSON.stringify({ slots: [{ time: '06:20-14:20', weekday: 6, sat: 4, sun: 0 }], spareLines: 6 }));
    });
    await openWindowDesign(page);
    await expect(page.locator('#linksLastSaved')).toContainText('Last saved by S. Siexample');
    // A shortlisted proposal open, Build makes a NEW design beside it — one nobody has saved.
    await openDesignPicker(page);
    await proposalOptions(page).first().click();
    await expect(page.locator('#designEyebrow')).toHaveText('Shortlisted proposal');
    await page.evaluate(() => { document.getElementById('generatorBody')?.classList.add('open'); });
    await page.locator('#genApplyBtn').click();
    await clickDialogConfirm(page, '.dialog-overlay .dialog-btn-confirm');
    await expect(page.locator('#designEyebrow')).toHaveText('New design');
    await setVisibility(page, 'hidden');   // kept, as a design with no id
    await reloadPastLeaveSite(page);

    // The load opens Morning heavy first — its line, its table — and then offers the draft.
    const offer = page.locator('.dialog-overlay.visible');
    await expect(offer).toContainText('Restore your unsaved changes');
    await expect(page.locator('#genSpareLines')).toHaveValue('6');
    await offer.getByRole('button', { name: 'Restore' }).click();
    await expect(page.locator('#designEyebrow')).toHaveText('New design');
    await expect(page.locator('#linksLastSaved'), 'no "Last saved by" on a design nobody has saved').toHaveText('');
    await expect(page.locator('#genSpareLines'), 'the new design\'s own targets').toHaveValue('5');
});

test('links: another designer signing in on the same phone is offered nothing', async ({ page }) => {
    await withInventedMember(page, { name: 'S. Siexample', currentWeek: 17 });
    // Two designers on one phone: the real list has been the owner alone since 9 Nov 2026, so the test brings its own.
    await withLinksDesigners(page, ['G. Miller', 'S. Siexample']);
    await editWindowAndHide(page);
    await seedSession(page, 'S. Siexample');   // a later init script: this reload is S. Siexample's
    await reloadPastLeaveSite(page);
    await linksOpened(page);
    await waitForReadsToLand(page);
    await expect(page.locator('.dialog-overlay'), 'never across members').toHaveCount(0);
    await expect(page.locator('#winMonSatEnd')).toHaveValue('23:55');
    expect(await page.evaluate((k) => localStorage.getItem(k), LINKS_DRAFT), 'G. Miller\'s copy is left for G. Miller').not.toBeNull();
});

// "UPDATE AVAILABLE → RELOAD" ASKS ONCE (shell audit B2, 16 Dec 2026). With unsaved work the page asks, promising the work
// is kept; Reload then met the browser's own "Leave site? Changes you made may not be saved", contradicting it. The
// suite blocks service workers, so the page is handed a stand-in whose `controllerchange` is the release claiming it.
test('links: Reload on "Update available" with unsaved work asks nothing more, and the work is offered back', async ({ page }) => {
    await page.addInitScript(() => {
        const sw = Object.assign(new EventTarget(), {
            controller: {},   // a page an older worker already controls: a claim is a genuine update
            getRegistration: () => Promise.resolve({}),
            register: () => Promise.resolve(Object.assign(new EventTarget(), { waiting: null, installing: null, update: () => Promise.resolve() })),
        });
        Object.defineProperty(navigator, 'serviceWorker', { value: sw, configurable: true });
    });
    await openWindowDesign(page);
    await page.locator('#winMonSatEnd').fill('14:20');
    await page.locator('#winMonSatEnd').blur();   // leaving the pair commits it
    await expect(page.locator('#linksSaveBtn')).toBeEnabled();
    /** @type {string[]} */ const browserAsked = [];
    page.on('dialog', (d) => { browserAsked.push(d.type()); d.dismiss().catch(() => {}); });   // dismissed: "Stay" would stop the reload
    await page.evaluate(() => navigator.serviceWorker.dispatchEvent(new Event('controllerchange')));
    const question = page.getByRole('alertdialog', { name: 'Update available' });
    await expect(question).toContainText('Your unsaved changes are kept in this browser');
    await Promise.all([page.waitForEvent('load'), question.getByRole('button', { name: 'Reload' }).click()]);
    expect(browserAsked, 'one question, the page\'s: no "Leave site?" after it').toEqual([]);
    await expect(page.locator('.dialog-overlay.visible'), 'the promise kept: the work is offered back').toContainText('Restore your unsaved changes');
});

// ── A SAVE ONLY THIS BROWSER HOLDS IS KEPT UNTIL THE SERVER HAS IT (v26.03) ──────────────────────
// Offline, a save is queued and the page says "Saved in this browser". In a SECOND tab that queue lives
// in memory (Firestore's IndexedDB lease is the first tab's), so closing the tab before the signal came
// back lost the save — and the page, clean after it, kept no copy. The copy the save wrote is now kept
// until the server answers (link-designer-design-store.js rule 6). These tests take only the PAGE offline, as a
// phone losing its signal does, so it can still be reloaded or closed before the signal returns; the
// stub then answers the held write on 'online' (e2e/fixtures.js), or never, if the page has gone.
/** @param {import('@playwright/test').Page} page @param {boolean} online */
async function pageSignal(page, online) {
    await page.evaluate((on) => {
        Object.defineProperty(navigator, 'onLine', { value: on, configurable: true });
        window.dispatchEvent(new Event(on ? 'online' : 'offline'));
    }, online);
}
/** Save a moved Mon–Sat finish on "Morning heavy" with no server, so it is queued in this browser.
 *  @param {import('@playwright/test').Page} page */
async function queueSaveOffline(page) {
    await page.evaluate(() => {   // no server, and no cached copy to consult — so the store queues
        const w = /** @type {any} */ (window);
        w.__E2E.txErrorCode = 'unavailable';
        w.__E2E.failGetDoc = true;
    });
    await pageSignal(page, false);
    await page.locator('#winMonSatEnd').fill('14:20');
    await page.locator('#winMonSatEnd').dispatchEvent('change');
    await page.locator('#linksSaveBtn').click();
    await expect(page.locator('#linksSaveStatus')).toHaveText('Saved in this browser — it uploads the next time the Link Designer is open here with a connection');
    await expect(page.locator('#linksSaveBtn'), 'the page is clean: the save is queued').toBeDisabled();
}
/** @param {import('@playwright/test').Page} page */
const keptDraft = (page) => page.evaluate((k) => JSON.parse(localStorage.getItem(k) || 'null'), LINKS_DRAFT);

test('links: a save queued in this browser is kept until the server has it — and offered back when the page went first', async ({ page }) => {
    await openWindowDesign(page);
    await queueSaveOffline(page);
    const kept = await keptDraft(page);
    expect(kept?.scope, 'kept the moment it is queued, not only on a hide').toEqual({ design: 'd1' });
    expect(kept?.data?.window?.monSat?.end).toBe('14:20');
    expect(kept?.data?.baseline, '…on the version it was edited against: the server may never get this save')
        .toEqual({ loadedRevision: null, loadedUpdatedAt: 1750000000000, baselineUnknown: false });
    await setVisibility(page, 'hidden');   // clean, so a hide used to forget it
    expect((await keptDraft(page))?.data?.window?.monSat?.end, 'a clean hide keeps a save the server has not confirmed').toBe('14:20');
    // The page goes before the signal comes back — the queued write goes with it, as a second tab's does.
    await reloadPastLeaveSite(page);
    const offer = page.locator('.dialog-overlay.visible');
    await expect(offer).toContainText('Restore your unsaved changes');
    await expect(page.locator('#winMonSatEnd'), 'the server never got it').toHaveValue('23:55');
    await offer.getByRole('button', { name: 'Restore' }).click();
    await expect(page.locator('#winMonSatEnd')).toHaveValue('14:20');
    await expect(page.locator('#linksSaveBtn'), 'back as UNSAVED work, to save again').toBeEnabled();
});

test('links: edits on top of a queued save, and a second queued save, are kept on the version from before the first', async ({ page }) => {
    await openWindowDesign(page);
    await queueSaveOffline(page);
    const BEFORE = { loadedRevision: null, loadedUpdatedAt: 1750000000000, baselineUnknown: false };
    await page.locator('#winMonSatEnd').fill('14:40');   // more work, unsaved, on top of the queued save
    await page.locator('#winMonSatEnd').dispatchEvent('change');
    await setVisibility(page, 'hidden');
    let kept = await keptDraft(page);
    expect(kept?.data?.window?.monSat?.end, 'the unsaved edits are what is kept').toBe('14:40');
    expect(kept?.data?.baseline, '…on the version from before the queued save, which the server may never get').toEqual(BEFORE);
    await setVisibility(page, 'visible');
    await page.locator('#linksSaveBtn').click();   // queued again, behind the first
    await expect(page.locator('#linksSaveStatus'), 'landed: read the copy only once the second save has')
        .toHaveText('Saved in this browser — it uploads the next time the Link Designer is open here with a connection');
    kept = await keptDraft(page);
    expect(kept?.data?.window?.monSat?.end).toBe('14:40');
    expect(kept?.data?.baseline, 'the EARLIEST unconfirmed baseline: neither save is known to the server').toEqual(BEFORE);
});

// …AND A DESIGN DELETED SINCE IS NOT KEPT (Nov 2026). Deleted with its save still queued, the kept copy stayed,
// and the next load offered it back as "your unsaved changes" — a design the designer had just thrown away.
test('links: a design deleted with its save still queued in this browser is not offered back as unsaved work', async ({ page }) => {
    await openWindowDesign(page, [{ id: 'd2', name: 'Other', patterns: morningOnlyPatterns(), updatedAt: 1750000000000, updatedBy: 'S. Siexample' }]);
    await queueSaveOffline(page);
    expect((await keptDraft(page))?.scope).toEqual({ design: 'd1' });
    await sheetAction(page, 'designDeleteBtn');
    await clickDialogConfirm(page, '.dialog-overlay .dialog-btn-confirm');
    await expect(activeDesignName(page)).toHaveText('Other');
    expect(await keptDraft(page), 'the deleted design\'s queued save is not kept as unsaved work').toBeNull();
    await reloadPastLeaveSite(page);
    await expect(page.locator('#linksGridBodyRows tr')).toHaveCount(ROTATING_LINES);
    await expect(page.locator('.dialog-overlay.visible'), 'nothing is offered back').toHaveCount(0);
});

// A COPY MADE ONLY IN THIS BROWSER IS KEPT TOO (shell audit B1, 16 Dec 2026). Save a copy as… with unsaved edits moves
// them INTO the copy and the original goes back to its last save, so the page is clean — and a queued create had no
// number, so a clean hide forgot everything. In a second tab the queue dies with the page, and the edits with it.
test('links: a copy queued in this browser with unsaved edits in it is kept until the server has it', async ({ page }) => {
    await openWindowDesign(page);
    await page.evaluate(() => {   // no server, and no cached copy to consult — so the store queues
        const w = /** @type {any} */ (window);
        w.__E2E.txErrorCode = 'unavailable';
        w.__E2E.failGetDoc = true;
    });
    await pageSignal(page, false);
    await page.locator('#winMonSatEnd').fill('14:20');
    await page.locator('#winMonSatEnd').blur();   // leaving the pair commits it
    await sheetAction(page, 'dupDesignBtn');
    await expect(page.locator('.dialog-overlay.visible')).toContainText('Your unsaved changes will go into the copy');
    await clickDialogConfirm(page, '.dialog-overlay .dialog-btn-confirm');
    await page.locator('.dialog-overlay .dialog-input').fill('Offline copy');
    await clickDialogConfirm(page, '.dialog-overlay .dialog-btn-confirm');
    await expect(page.locator('#linksSaveStatus')).toHaveText('Saved in this browser — it uploads the next time the Link Designer is open here with a connection');
    await expect(activeDesignName(page)).toHaveText('Offline copy');
    await expect(page.locator('#linksSaveBtn'), 'clean: the edits are in the copy').toBeDisabled();
    const kept = await keptDraft(page);
    expect(kept?.scope?.design, 'the COPY is kept, the moment it is queued').toEqual(expect.stringMatching(/^(?!d1$)./));
    expect(kept?.data?.window?.monSat?.end, '…with the edits it took').toBe('14:20');
    await setVisibility(page, 'hidden');   // clean, so a hide used to forget it
    expect((await keptDraft(page))?.data?.window?.monSat?.end, 'a clean hide keeps a copy the server has not confirmed').toBe('14:20');
    await reloadPastLeaveSite(page);   // the page goes before the signal comes back, and the queued copy with it
    const offer = page.locator('.dialog-overlay.visible');
    await expect(offer).toContainText('Restore your unsaved changes');
    await offer.getByRole('button', { name: 'Restore' }).click();
    await expect(page.locator('#designEyebrow'), 'the server never had the copy: back as a NEW design').toHaveText('New design');
    await expect(page.locator('#winMonSatEnd')).toHaveValue('14:20');
    await expect(page.locator('#linksSaveBtn')).toBeEnabled();
});

test('links: a queued save the server confirms says "✓ Saved", and leaves nothing kept', async ({ page }) => {
    await openWindowDesign(page);
    await queueSaveOffline(page);
    await expect(page.locator('#designStatusLong')).toHaveText('Saved in this browser');
    await pageSignal(page, true);   // the signal comes back while the page is still open: the write goes
    await expect(page.locator('#linksSaveStatus')).toHaveText('✓ Saved');
    await expect(page.locator('#linksSaveStatus')).toHaveClass(/\bok\b/);
    await expect(page.locator('#designStatus'), 'the pill no longer says "in this browser"').not.toHaveClass(/dm-status--queued/);
    expect(await keptDraft(page), 'confirmed: nothing to keep').toBeNull();
    await setVisibility(page, 'hidden');
    expect(await keptDraft(page)).toBeNull();
});

/** Let the page finish handling what it has just been told — one turn of its event loop, not a guessed wait.
 *  @param {import('@playwright/test').Page} page */
const settleTurn = (page) => page.evaluate(() => new Promise((r) => setTimeout(r, 0)));

test('links: the first of two queued saves landing keeps the second\'s copy until that one lands too', async ({ page }) => {
    await openWindowDesign(page);
    await queueSaveOffline(page);                              // 14:20
    await page.locator('#winMonSatEnd').fill('14:40');
    await page.locator('#winMonSatEnd').dispatchEvent('change');
    await page.locator('#linksSaveBtn').click();               // queued behind it
    await expect(page.locator('#linksSaveStatus')).toHaveText('Saved in this browser — it uploads the next time the Link Designer is open here with a connection');
    await page.evaluate(() => { /** @type {any} */ (window).__E2E.holdSetsWhenOnline = true; });
    await pageSignal(page, true);
    await page.evaluate(() => /** @type {any} */ (window).__E2E.deliverQueuedSet());   // the FIRST lands
    await settleTurn(page);
    await expect(page.locator('#designStatus'), 'the second has not landed: still only in this browser').toHaveClass(/dm-status--queued/);
    expect((await keptDraft(page))?.data?.window?.monSat?.end, 'the first save\'s answer does not drop the second\'s copy').toBe('14:40');
    await page.evaluate(() => /** @type {any} */ (window).__E2E.deliverQueuedSet());   // and the second
    await expect(page.locator('#linksSaveStatus')).toHaveText('✓ Saved');
    expect(await keptDraft(page)).toBeNull();
});

test('links: a save the server confirms online answers for a queued one before it — no stale copy is kept', async ({ page }) => {
    await openWindowDesign(page);
    await queueSaveOffline(page);                              // 14:20, still on its way below
    await page.evaluate(() => {
        const w = /** @type {any} */ (window);
        w.__E2E.holdSetsWhenOnline = true;
        w.__E2E.txErrorCode = undefined;
        w.__E2E.failGetDoc = false;
        // The server has the queued save by now; only its answer has not come back.
        w.__E2E.txDocs = w.__E2E.docs.map((/** @type {any} */ d) => (d.id === 'd1' ? { ...d, updatedBy: 'G. Miller' } : d));
    });
    await pageSignal(page, true);
    await page.locator('#winMonSatEnd').fill('14:40');
    await page.locator('#winMonSatEnd').dispatchEvent('change');
    await page.locator('#linksSaveBtn').click();               // online: a transaction the server confirms
    await expect(page.locator('#linksSaveStatus')).toHaveText('✓ Saved');
    await setVisibility(page, 'hidden');
    expect(await keptDraft(page), 'the confirmed save holds everything: the earlier queued copy is not kept').toBeNull();
});

test('links: a kept copy the design already holds is not offered — the first tab\'s queue sent it', async ({ page }) => {
    await openWindowDesign(page);
    await queueSaveOffline(page);
    const written = (await keptDraft(page))?.data?.window;
    expect(written?.monSat?.end).toBe('14:20');
    await setVisibility(page, 'hidden');
    // Meanwhile the save reached the server another way — the FIRST tab's queue, which outlives a page.
    await page.addInitScript((win) => {
        const w = /** @type {any} */ (window);
        w.__E2E.docs = w.__E2E.docs.map((/** @type {any} */ d) => (d.id === 'd1' ? { ...d, window: win, revision: 9, updatedBy: 'G. Miller' } : d));
    }, written);
    await reloadPastLeaveSite(page);
    await linksOpened(page);
    await waitForReadsToLand(page);
    await expect(page.locator('#winMonSatEnd'), 'the design as the server now holds it').toHaveValue('14:20');
    await expect(page.locator('.dialog-overlay'), 'nothing unsaved, so nothing asked').toHaveCount(0);
    expect(await keptDraft(page), 'and the copy is gone').toBeNull();
    await expect(page.locator('#linksSaveBtn')).toBeDisabled();
});

test('links: a queued save the server REFUSES is unsaved again, says so, and is kept', async ({ page }) => {
    await openWindowDesign(page, [{ id: 'd2', name: 'Other', patterns: morningOnlyPatterns(), updatedAt: 1750000000000, updatedBy: 'S. Siexample' }]);
    await queueSaveOffline(page);
    await page.evaluate(() => { /** @type {any} */ (window).__E2E.queuedSetRefusal = 'invalid-argument'; });
    await pageSignal(page, true);
    const status = page.locator('#linksSaveStatus');
    await expect(status).toHaveText('Not saved — the server refused the save made in this browser. Your changes are still here; if saving fails again, contact the admin.');
    await expect(status).toHaveClass(/\berr\b/);
    await expect(page.locator('#linksSaveBtn'), 'unsaved: Save is offered again').toBeEnabled();
    await expect(page.locator('#designStatus')).not.toHaveClass(/dm-status--queued/);
    await setVisibility(page, 'hidden');
    const kept = await keptDraft(page);
    expect(kept?.data?.window?.monSat?.end).toBe('14:20');
    expect(kept?.data?.baseline, 'on the baseline from BEFORE the refused save').toEqual({ loadedRevision: null, loadedUpdatedAt: 1750000000000, baselineUnknown: false });
    await setVisibility(page, 'visible');
    // Saving it again is checked against the version from BEFORE the refused save: one saved since — on another
    // device of the designer's own, so no other name gives it away — is asked about, not overwritten.
    await page.evaluate(() => {
        const w = /** @type {any} */ (window);
        w.__E2E.txErrorCode = undefined;
        w.__E2E.txDocs = w.__E2E.docs.map((/** @type {any} */ d) => (d.id === 'd1' ? { ...d, updatedAt: 1760000000000, updatedBy: 'G. Miller', revision: 7 } : d));
    });
    const dialog = page.locator('.dialog-overlay.visible');
    const askedAboutTheOtherVersion = async () => {
        await page.locator('#linksSaveBtn').click();
        await expect(dialog).toContainText('This design changed');
        await dialog.locator('.dialog-btn-cancel').click();            // not Replace…
        await expect(dialog).toContainText('Keep your version too?');
        await dialog.locator('.dialog-btn-cancel').click();            // …and not a copy either
        await expect(page.locator('.dialog-overlay')).toHaveCount(0);
    };
    await askedAboutTheOtherVersion();
    // Reopened, it is still unsaved — the list holds what the refused save wrote, which the server does not have —
    // and still checked against that earlier version.
    await switchToDesign(page, 'Other');
    await dialog.locator('.dialog-btn-confirm').click();   // leave the unsaved work
    await expect(activeDesignName(page)).toHaveText('Other');
    await switchToDesign(page, 'Morning heavy');
    await expect(page.locator('#winMonSatEnd')).toHaveValue('14:20');
    await expect(status).toHaveText(/^Not saved — the server refused/);
    await expect(page.locator('#linksSaveBtn')).toBeEnabled();
    await askedAboutTheOtherVersion();
});

// A NEW DESIGN THE SERVER REFUSES MADE NOTHING (17 Nov 2026). Heard as a plain answer, a create queued in this browser
// and refused on sync left the pill saying "Saved" over a design nobody else had, and the next Save met no document and
// said "Someone removed this design for good". It is an unsaved design again now, and its next Save makes it.
test('links: a new design the server refuses on sync is unsaved again, and the next Save makes it', async ({ page }) => {
    await openWindowDesign(page);
    await pageSignal(page, false);
    await sheetAction(page, 'newDesignBtn');
    await page.locator('.dialog-overlay .dialog-input').fill('Option N');
    await clickDialogConfirm(page, '.dialog-overlay .dialog-btn-confirm');
    const status = page.locator('#linksSaveStatus');
    await expect(status).toHaveText('Saved in this browser — it uploads the next time the Link Designer is open here with a connection');
    await expect(activeDesignName(page)).toHaveText('Option N');
    await expect(page.locator('#designStatusLong')).toHaveText('Saved in this browser');

    await page.evaluate(() => { /** @type {any} */ (window).__E2E.queuedSetRefusal = 'permission-denied'; });
    await pageSignal(page, true);
    await expect(status).toHaveText('Not saved — the server refused “Option N”, so nobody else has it. It is still here: press Save as… to save it again. If that is refused too, contact the admin.');
    await expect(status).toHaveClass(/\berr\b/);
    await expect(page.locator('#designStatusLong'), 'never "Saved"').toHaveText('Not saved yet');
    await expect(activeDesignName(page)).toHaveText('Untitled design');
    await expect(designOptions(page).filter({ hasText: 'Option N' }), 'not in the list: the server has no such design').toHaveCount(0);
    await expect(page.locator('#linksSaveBtn')).toHaveText('Save as…');

    await page.evaluate(() => { /** @type {any} */ (window).__E2E.queuedSetRefusal = undefined; });
    await page.locator('#linksSaveBtn').click();
    const dialog = page.locator('.dialog-overlay.visible');
    await expect(dialog).toContainText('Name this design');
    await dialog.locator('.dialog-input').fill('Option N');
    await clickDialogConfirm(page, '.dialog-overlay .dialog-btn-confirm');
    await expect(status).toHaveText('✓ Saved');
    await expect(activeDesignName(page)).toHaveText('Option N');
    await expect(page.locator('.dialog-overlay'), 'no "This design was deleted" question').toHaveCount(0);
    const made = await page.evaluate(() => (/** @type {any} */ (window).__E2E.setWrites || []).filter((/** @type {any} */ w) => w.added).length);
    expect(made, 'two creates: the refused one and the one that landed').toBe(2);
});

// …and a FIRST SAVE is a create too: a proposal's copy (or a generated design) saved offline and refused on sync made
// nothing, though it travels the save path, with a save's number.
test('links: a first save the server refuses on sync made nothing — the next Save makes it, never "removed for good"', async ({ page }) => {
    await openWindowDesign(page);
    await openDesignPicker(page);
    await proposalOptions(page).first().click();
    await expect(page.locator('#designEyebrow')).toHaveText('Shortlisted proposal');
    await page.locator('#winMonSatEnd').fill('23:25');   // an edit, so it is a working copy to save
    await page.locator('#winMonSatEnd').dispatchEvent('change');
    await pageSignal(page, false);
    await page.locator('#linksSaveBtn').click();
    const dialog = page.locator('.dialog-overlay.visible');
    await expect(dialog).toContainText('Name this design');
    await dialog.locator('.dialog-input').fill('Proposal edit');
    await clickDialogConfirm(page, '.dialog-overlay .dialog-btn-confirm');
    const status = page.locator('#linksSaveStatus');
    await expect(status).toHaveText('Saved in this browser — it uploads the next time the Link Designer is open here with a connection');
    await expect(activeDesignName(page)).toHaveText('Proposal edit');

    await page.evaluate(() => { /** @type {any} */ (window).__E2E.queuedSetRefusal = 'permission-denied'; });
    await pageSignal(page, true);
    await expect(status).toHaveText(/^Not saved — the server refused “Proposal edit”, so nobody else has it\./);
    await expect(page.locator('#designStatusLong')).toHaveText('Not saved yet');
    await expect(page.locator('#winMonSatEnd'), 'the work is still on screen').toHaveValue('23:25');

    await page.evaluate(() => { /** @type {any} */ (window).__E2E.queuedSetRefusal = undefined; });
    await page.locator('#linksSaveBtn').click();
    await expect(dialog).toContainText('Name this design');
    await dialog.locator('.dialog-input').fill('Proposal edit');
    await clickDialogConfirm(page, '.dialog-overlay .dialog-btn-confirm');
    await expect(status).toHaveText('✓ Saved');
    await expect(page.locator('.dialog-overlay'), 'no "This design was deleted" question').toHaveCount(0);
});

// …and the generator table tuned for it comes back with it (shell audit B4, 16 Dec 2026). Queued, the first save moved
// the tuning to the new id; refused, the design was unsaved again with nothing moving it back, so the next Save adopted
// an empty table and the design reopened on the default.
test('links: a first save refused on sync keeps its tuned generator table through the next Save', async ({ page }) => {
    await openWindowDesign(page);
    await openDesignPicker(page);
    await proposalOptions(page).first().click();
    await expect(page.locator('#designEyebrow')).toHaveText('Shortlisted proposal');
    await page.evaluate(() => { document.getElementById('generatorBody')?.classList.add('open'); });
    await page.locator('#genSpareLines').fill('2');   // the designer's own tuning
    await page.locator('#genSpareLines').blur();
    await page.locator('#winMonSatEnd').fill('23:25');   // an edit, so it is a working copy to save
    await page.locator('#winMonSatEnd').blur();
    await pageSignal(page, false);
    await page.locator('#linksSaveBtn').click();
    const dialog = page.locator('.dialog-overlay.visible');
    await dialog.locator('.dialog-input').fill('Tuned edit');
    await clickDialogConfirm(page, '.dialog-overlay .dialog-btn-confirm');
    const status = page.locator('#linksSaveStatus');
    await expect(status).toHaveText('Saved in this browser — it uploads the next time the Link Designer is open here with a connection');
    await page.evaluate(() => { /** @type {any} */ (window).__E2E.queuedSetRefusal = 'permission-denied'; });
    await pageSignal(page, true);
    await expect(status).toHaveText(/^Not saved — the server refused “Tuned edit”/);
    await expect(page.locator('#genSpareLines'), 'refused: its table is still the one on screen').toHaveValue('2');

    await page.evaluate(() => { /** @type {any} */ (window).__E2E.queuedSetRefusal = undefined; });
    await page.locator('#linksSaveBtn').click();
    await dialog.locator('.dialog-input').fill('Tuned edit');
    await clickDialogConfirm(page, '.dialog-overlay .dialog-btn-confirm');
    await expect(status).toHaveText('✓ Saved');
    await switchToDesign(page, 'Morning heavy');
    await switchToDesign(page, 'Tuned edit');
    await expect(page.locator('#genSpareLines'), 'reopened on its own tuning, never the default').toHaveValue('2');
});

// …and a FIRST SAVE REFUSED ONLINE named nothing either (whole-app review, 24 Nov 2026). The typed name was put on the
// working copy before the write, and the failure left it there: the masthead showed a name over a design never saved.
test('links: a first save refused online leaves the working copy as it was named before — never the name it tried', async ({ page }) => {
    await openWindowDesign(page);
    await openDesignPicker(page);
    await proposalOptions(page).first().click();
    await expect(page.locator('#designEyebrow')).toHaveText('Shortlisted proposal');
    const before = (await activeDesignName(page).textContent() ?? '').trim();
    await page.locator('#winMonSatEnd').fill('23:25');   // an edit, so it is a working copy to save
    await page.locator('#winMonSatEnd').dispatchEvent('change');
    await page.evaluate(() => { /** @type {any} */ (window).__E2E.failSetCode = 'permission-denied'; });
    await page.locator('#linksSaveBtn').click();
    const dialog = page.locator('.dialog-overlay.visible');
    await expect(dialog).toContainText('Name this design');
    await dialog.locator('.dialog-input').fill('Never saved');
    await clickDialogConfirm(page, '.dialog-overlay .dialog-btn-confirm');
    await expect(page.locator('#linksSaveStatus')).toHaveClass(/\berr\b/);
    await expect(activeDesignName(page), 'the name of a save that made nothing').toHaveText(before);
    await expect(page.locator('#designStatusLong'), 'still the proposal\'s unsaved copy').toHaveText('Unsaved changes — save a copy to keep them');
    await expect(page.locator('#winMonSatEnd'), 'the work is still on screen').toHaveValue('23:25');
});

// …and a Save pressed while that refusal is still on its way. Its transaction waits for this browser's own queued
// writes (store rule 5), so it reads the server only after the refusal, and finds no document: that is the design
// never made, already said, and not a delete to report over it.
test('links: a Save pressed while a refused create is on its way adds nothing to what the refusal says', async ({ page }) => {
    await openWindowDesign(page);
    await pageSignal(page, false);
    await sheetAction(page, 'newDesignBtn');
    await page.locator('.dialog-overlay .dialog-input').fill('Option N');
    await clickDialogConfirm(page, '.dialog-overlay .dialog-btn-confirm');
    const status = page.locator('#linksSaveStatus');
    await expect(status).toHaveText('Saved in this browser — it uploads the next time the Link Designer is open here with a connection');

    await page.evaluate(() => { const w = /** @type {any} */ (window); w.__E2E.holdSetsWhenOnline = true; w.__E2E.queuedWrites = true; });
    await pageSignal(page, true);   // the signal is back, and the create is not yet answered
    await page.locator('#winMonSatEnd').fill('23:25');
    await page.locator('#winMonSatEnd').dispatchEvent('change');
    const waitsBefore = await page.evaluate(() => /** @type {any} */ (window).__E2E.queueWaits || 0);
    await page.locator('#linksSaveBtn').click();
    await expect.poll(() => page.evaluate(() => /** @type {any} */ (window).__E2E.queueWaits || 0),
        'premise: the save is waiting for the queued create, as store rule 5 has it').toBeGreaterThan(waitsBefore);

    await page.evaluate(() => { const w = /** @type {any} */ (window); w.__E2E.queuedSetRefusal = 'permission-denied'; w.__E2E.deliverQueuedSet(); });
    const refused = 'Not saved — the server refused “Option N”, so nobody else has it. It is still here: press Save as… to save it again. If that is refused too, contact the admin.';
    await expect(status).toHaveText(refused);
    // The save's transaction runs now and meets no document. Everything from here to its end is promise work, so it
    // is over once the page has run one more task.
    await page.evaluate(() => /** @type {any} */ (window).__E2E.sendQueuedWrites());
    await page.evaluate(() => new Promise(resolve => setTimeout(resolve, 50)));
    await expect(status, 'never "deleted elsewhere while saving": nothing was there to delete').toHaveText(refused);
    await expect(page.locator('.dialog-overlay'), 'no "This design was deleted" question').toHaveCount(0);
    await expect(activeDesignName(page)).toHaveText('Untitled design');
    await expect(page.locator('#winMonSatEnd'), 'the work is still on screen').toHaveValue('23:25');
});

test('links: a clean first tab does not throw away the copy a second tab kept of its queued save', async ({ page, context }) => {
    await openWindowDesign(page);                  // the first tab
    const second = await appTab(context);          // the stubbed SDK, as the test's own page has it
    await openWindowDesign(second);                // the second — its Firestore queue is memory only
    await queueSaveOffline(second);
    expect((await keptDraft(page))?.data?.window?.monSat?.end, 'one storage, both tabs').toBe('14:20');
    await setVisibility(page, 'hidden');           // the first tab, clean, goes into the background
    expect((await keptDraft(page))?.data?.window?.monSat?.end, 'the first tab\'s clean hide deleted the second tab\'s copy').toBe('14:20');
    await second.close();                          // and the second closes before the signal comes back
    await reloadPastLeaveSite(page);
    const offer = page.locator('.dialog-overlay.visible');
    await expect(offer).toContainText('Restore your unsaved changes');
    await offer.getByRole('button', { name: 'Restore' }).click();
    await expect(page.locator('#winMonSatEnd')).toHaveValue('14:20');
});

test('links memory: a stamped SEED is a designer\'s choice and survives a release', async ({ page }) => {
    // Only a stamped DEFAULT is one the app stored on its own; the retirement rule took the seed too.
    const seeded = JSON.parse(JSON.stringify(STALE_SEED));
    seeded.source = 'seed';
    seeded.ver = '21.02';
    await openLinksWithMemory(page, seeded);
    await expect(page.locator('#genMemoryNote')).toBeVisible();
    await expect(page.locator('#genHoursNote')).toContainText('short in total');
});

test('links memory: targets tuned before the first save follow the design it becomes', async ({ page }) => {
    await seedContractTargets(page, { designIds: ['unsaved'] });
    await page.setViewportSize({ width: 1024, height: 900 });
    await seedSession(page, 'G. Miller');
    await page.addInitScript(() => localStorage.setItem('myb_links_welcome_seen', '1'));
    await page.goto('/link-designer.html');
    await page.locator('#genApplyBtn').click();
    await clickDialogConfirm(page, '.dialog-overlay .dialog-btn-confirm');   // "Build"
    await expect(page.locator('.dialog-overlay')).toHaveCount(0);
    await page.locator('#linksSaveBtn').click();
    await clickDialogConfirm(page, '.dialog-overlay .dialog-btn-confirm');   // the pre-filled name
    await expect(page.locator('#linksSaveStatus')).toContainText('Saved');
    const ls = await page.evaluate(() => {
        const id = localStorage.getItem('myb_links_active_design');
        return { id, mine: localStorage.getItem('myb_links_gen_' + id), unsaved: localStorage.getItem('myb_links_gen_unsaved') };
    });
    expect(ls.id).toMatch(/^e2e-added-/);
    expect(ls.mine, 'the tuned table is stored under the new design').toContain('"spareLines":5');
    expect(ls.unsaved || '', 'and no longer under the unsaved key').toBe('');
});

test('links memory: a table saved as a set keeps naming that set after a reload', async ({ page }) => {
    await openLinksWithTargetSets(page);
    await page.locator('#genSetSaveAsBtn').click();
    await page.locator('.dialog-input').fill('Weekend trial');
    await clickDialogConfirm(page);
    await expect.poll(() => page.evaluate(() => localStorage.getItem('myb_links_gen_unsaved') || ''))
        .toContain('"setName":"Weekend trial"');
});

// A new setup is a CREATE, which settles only on the server's answer. On a weak signal "Saving …" sat there
// with nothing else said (whole-app review, 24 Nov 2026), so past the slow-save threshold the page says the
// setup is held and still sending — and keeps the set buttons held, because the create can still land and a
// second press would make a second setup of the same name (owner, 24 Nov 2026).
test('links sets: a slow "Save as new" says it is still sending, and keeps the buttons held', async ({ page }) => {
    await openLinksWithTargetSets(page);
    await page.evaluate(() => { const w = /** @type {any} */ (window); w.__E2E.addDocHold = true; w.__E2E.slowSaveMs = 200; });
    await page.locator('#genSetSaveAsBtn').click();
    await page.locator('.dialog-input').fill('Winter cover');
    await clickDialogConfirm(page);
    const notice = page.locator('#slowSaveNotice');
    await expect(notice).toBeVisible({ timeout: 5000 });
    await expect(notice).toContainText('held on this device');
    await expect(notice, 'an unconfirmed create must never be called saved').not.toContainText(/saved/i);
    await expect(page.locator('#genSetSaveAsBtn'), 'freeing it invites a second setup of the same name').toBeDisabled();
    await page.evaluate(() => /** @type {any} */ (window).__E2E.releaseAddDoc());
    await expect(notice).toBeHidden({ timeout: 5000 });
    await expect(page.locator('#genSetSaveAsBtn')).toBeEnabled();
});

// ── The generate feedback is visible from the BUTTON, and the button stays put (v20.54) ──────────
// Two measured failures, one press. The status line lives in the grid card's sticky save row, a
// full card above the Generate button — after a real press-and-confirm it sat 448px above the
// viewport at 1280×900 and 569px at 390×844, so the whole v20.07 explore-loop voice (design
// numbering, best-so-far, how to get a variant back) was invisible from the one place it is read;
// `aria-live` meant screen readers were the only audience actually getting it. And on the FIRST
// generate the grid card above grows ~1,500px, inserting content ABOVE the scroll position — the
// viewport kept its scrollY and stranded the presser in the middle of an unexplained grid, button
// and feedback both off-screen. This drives the real flow at a realistic viewport height and
// asserts both: the mirror is on screen, and the button has not moved out from under the finger.
test('links generator: pressing Generate leaves the button under your finger and the result beside it', async ({ page }) => {
    // Since v20.98 the generator refuses targets that cannot pay the contracted week, and the
    // roster seed cannot at this rotation — see seedContractTargets.
    await seedContractTargets(page);
    await page.setViewportSize({ width: 1280, height: 900 });
    await seedSession(page, 'G. Miller');
    await page.addInitScript(() => {
        localStorage.setItem('myb_links_welcome_seen', '1');
        const w = /** @type {any} */ (window); w.__E2E = w.__E2E || {}; w.__E2E.docs = [];
    });
    await page.goto('/link-designer.html');
    // Was a 700ms sleep (test audit, 7 Nov 2026). The button's position is measured next, and the
    // design list's arrival repaints the grid card above it — see the helper.
    await linksOpened(page);
    await page.evaluate(() => { document.getElementById('generatorBody')?.classList.add('open'); });
    await page.locator('#genApplyBtn').scrollIntoViewIfNeeded();

    const before = await page.evaluate(() =>
        Math.round(/** @type {HTMLElement} */ (document.getElementById('genApplyBtn')).getBoundingClientRect().top));
    await page.locator('#genApplyBtn').click();
    await clickDialogConfirm(page);
    // Wait for the design to exist before measuring anything: a dialog resolves after its close
    // lands, so a check taken at the click would see the pre-generate page — a button that "did
    // not move" because nothing had happened yet, and an empty status to mirror. The mirror being
    // VISIBLE no longer says so: since links-app-21 it reads "Building the link…" for a frame before
    // the search runs, and on WebKit that frame stalled long enough for every check below to run
    // inside it (mobile-safari, CI run 42838201900: an 18-character status). The finished line does.
    await expect(page.locator('#genStatus')).toContainText('Link built', { timeout: 10_000 });

    // The button did not move — the first-generate reflow (empty state → 24-row grid above this
    // card) is compensated, so pressing again to explore needs no re-scroll.
    //
    // POLLED, NOT SAMPLED AT A FIXED DELAY (v21.34). This was `waitForTimeout(700)` followed by one
    // measurement, which raced the app's own sequence rather than waiting for it: the confirm
    // dialog holds `body.lb-open` until its transitionend (500ms fallback), and only then does the
    // re-anchor loop start scrolling. 700ms is enough on an idle machine and not on a loaded CI
    // runner — it failed there on both WebKit projects at once, reporting 944px and 1109px, i.e.
    // "the re-anchor had not run yet". The assertion is unchanged; it now waits for the property
    // instead of guessing when it will hold, and still fails if the app never re-anchors.
    await expect.poll(async () => page.evaluate((b) =>
        Math.abs(Math.round(/** @type {HTMLElement} */ (document.getElementById('genApplyBtn')).getBoundingClientRect().top) - b), before
    ), { message: 'the Generate button must stay where it was pressed', timeout: 10_000 })
        .toBeLessThanOrEqual(2);

    // The mirror carries the SAME text as the canonical status, and it is actually on screen.
    const status = await page.locator('#linksSaveStatus').textContent();
    await expect(page.locator('#genStatus')).toHaveText(status ?? '');
    expect((status ?? '').length, 'premise: the status has content to mirror').toBeGreaterThan(20);
    const inView = await page.evaluate(() => {
        const r = /** @type {HTMLElement} */ (document.getElementById('genStatus')).getBoundingClientRect();
        return r.bottom > 0 && r.top < innerHeight && r.height > 0;
    });
    expect(inView, 'the feedback must be visible from where the pressing happens').toBe(true);

    // A failed press clears the mirror — a stale success line under a fresh red error would read
    // as describing the press that just failed.
    await page.evaluate(() => {
        const first = /** @type {HTMLInputElement|null} */ (document.querySelector('#genSlotRows .gen-slot-count'));
        if (first) { first.value = '99'; first.dispatchEvent(new Event('input', { bubbles: true })); }
    });
    await page.locator('#genApplyBtn').click();
    await expect(page.locator('#genError')).not.toHaveText('');
    await expect(page.locator('#genStatus')).toBeHidden();
});

test('links window: generating the FIRST design reveals the window editor', async ({ page }) => {
    // v20.98: the generator refuses targets that cannot pay the contracted week, and the
    // roster seed cannot at this rotation — so a spec that generates brings work with it. FOUR
    // spare weeks, not the helper's default five, because the assertion at the bottom is about the
    // seeded figure surviving to the grid — and it can only assert that if the spec chose it.
    await seedContractTargets(page, { spareLines: 4 });
    // The generator is the only way to create a design. It refreshes the heat map through
    // renderGrid, but the editor was a separate call it did not make — so a designer's very first
    // link had no visible window control until they reloaded. Both now go through one function.
    await page.setViewportSize({ width: 1280, height: 1200 });
    await seedSession(page, 'G. Miller');
    await page.addInitScript(() => {
        localStorage.setItem('myb_links_welcome_seen', '1');
        const w = /** @type {any} */ (window); w.__E2E = w.__E2E || {}; w.__E2E.docs = [];
    });
    await page.goto('/link-designer.html');
    // OPENED FIRST (test audit, 7 Nov 2026). This read the editor straight after a 700ms sleep, and
    // `#windowEditor` is `hidden` in the HTML — so "hidden: no design yet" held before the page had
    // loaded anything, and a page that SHOWED the editor with no design (the v19.55 defect) could
    // pass on a slow runner. After the design list has loaded and been painted, it is a real answer.
    await linksOpened(page);
    await expect(page.locator('#windowEditor')).toBeHidden();      // no design yet
    await page.evaluate(() => { document.getElementById('generatorBody')?.classList.add('open'); });
    await pressBuild(page);
    await clickDialogConfirm(page);
    await expect(page.locator('#windowEditor')).toBeVisible();
    // The sticky summary is the third thing this one call has to refresh (v19.57). "The generator
    // forgot to refresh X" has now been a bug twice — the window editor at v19.55, and this would
    // have been the same shape — so every artefact `renderCoverageCard` owns is pinned here rather
    // than trusted to a reviewer noticing the call site grew a third responsibility.
    await expect(page.locator('#linksSummary .sum-chip')).toHaveCount(4);   // 4 since v20.04 (hours a week)
    await expect(page.locator('.cov-demand')).toBeVisible();

    // SPARE IS A WHOLE WEEK (v19.58, owner). A spare line is spare on all seven days — you are cover,
    // you work four days of it, and you can be put on any range of shifts. The previous per-day model
    // produced the right daily SP HEADCOUNT while scattering those days across different people,
    // which is a shape the real roster has never had; the correct total is exactly why it went
    // unnoticed. Asserted on the rendered grid, because that is where the distribution is visible.
    const spareDays = await page.evaluate(() => [...document.querySelectorAll('#linksGridBodyRows tr')]
        .map(r => [...r.querySelectorAll('.shift-cell-btn')].filter(b => b.textContent.trim() === 'SP').length));
    expect(spareDays.every(n => n === 0 || n === 7),
        `every line is spare all week or not at all — got ${spareDays.join(',')}`).toBe(true);
    // FOUR — the figure this spec's own targets asked for, above. Line IDENTITY and the exclusion
    // of bilingual-only shift times belong to the roster seed and are pinned in link-designer-seed.test.mjs
    // rather than here. What THIS assertion is for is the DISTRIBUTION above — that the count
    // survives the whole targets → generate → render path with every spare line still WHOLE, which
    // is the v19.58 per-day model's failure and is invisible to a unit test of the seed.
    expect(spareDays.filter(n => n === 7).length,
        'the seeded spare weeks must survive to the rendered grid').toBe(4);
});

// ── THE iPHONE KEYBOARD (iPhone audit, 7 Nov 2026) ──────────────────────────────────────────────────

// iOS raises its keyboard only for a focus made SYNCHRONOUSLY inside the tap. "+ Save as new…" opens
// its name prompt inside the click, and `createLightbox` used to focus the box a frame later, outside
// it — so the caret blinked in a field with no keyboard to type with. The click and the read are one
// `evaluate`, so what is focused when the click handler returns is exactly what the keyboard got.
test('links sets: the name prompt focuses its box inside the tap that opened it', async ({ page }) => {
    await openLinksWithTargetSets(page);
    const inTheTap = await page.evaluate(() => {
        document.getElementById('genSetSaveAsBtn')?.click();
        return document.activeElement?.classList.contains('dialog-input') ?? false;
    });
    expect(inTheTap, 'the prompt\'s box was focused a frame later — on an iPhone no keyboard comes up').toBe(true);
    await expect(page.locator('.dialog-overlay .dialog-input')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page.locator('.dialog-overlay')).toHaveCount(0);
});

// A `type="number"` box opens the numbers-AND-PUNCTUATION keyboard on an iPhone; `inputmode="numeric"`
// is the digit pad. Asserted on the rendered table, every count in it, with the type and its range
// kept — the attribute is ADDED to the number box, it does not replace it.
test('links: every target count in the generator table asks for the digit pad', async ({ page }) => {
    await openLinksWithTargetSets(page);
    const counts = await page.locator('#genSlotRows .gen-slot-count').evaluateAll(els => els.map(el => ({
        mode: el.getAttribute('inputmode'), type: el.getAttribute('type'),
        min: el.getAttribute('min'), max: el.getAttribute('max'),
    })));
    expect(counts.length, 'the table rendered no counts, so this proves nothing').toBeGreaterThan(0);
    for (const c of counts) {
        expect(c.mode, 'a count opens the numbers-and-punctuation keyboard on an iPhone').toBe('numeric');
        expect(c.type).toBe('number');
        expect(c.min).toBe('0');
        expect(c.max).toMatch(/^\d+$/);
    }
});

// ── A CONTROL THAT REDRAWS ITSELF GIVES THE KEYBOARD BACK (whole-app audit, 22 Dec 2026) ──────────────
// Four controls here are rebuilt by their own press: the pressed button left the page and focus fell to the
// top of it, so a keyboard or switch user started again from the header after every press. Pressed with
// Enter, not clicked: Safari gives a clicked button no focus to lose.
test('links compare: choosing a design, and the differing-lines filter, keep the keyboard where it was', async ({ page }) => {
    await openWindowDesign(page, [
        { id: 'd2', name: 'Other', patterns: partlyDifferentPatterns(3), updatedAt: 1750000000000, updatedBy: 'S. Siexample' },
        { id: 'd3', name: 'Third', patterns: partlyDifferentPatterns(5), updatedAt: 1750000000000, updatedBy: 'S. Siexample' },
    ]);
    await sheetAction(page, 'compareBtn');
    const chip = page.locator('#compareChips .design-chip-name[data-id="d3"]');
    await chip.focus();
    await page.keyboard.press('Enter');
    await expect(chip).toHaveAttribute('aria-pressed', 'true');
    await expect(chip, 'the name just chosen').toBeFocused();
    const filter = page.locator('#compareDiffOnlyBtn');
    await filter.focus();
    await page.keyboard.press('Enter');
    await expect(filter).toHaveAttribute('aria-pressed', 'true');
    await expect(filter, 'the filter just switched on').toBeFocused();
    await page.keyboard.press('Enter');   // …so a second press switches it straight back
    await expect(filter).toHaveAttribute('aria-pressed', 'false');
    await expect(filter).toBeFocused();
});

test('links generator: a removed row hands the keyboard on, and a changed time renames its row', async ({ page }) => {
    await seedContractTargets(page);
    await openLinksWithDesign(page);
    await page.locator('#generatorToggleHeader').click();
    const rows = page.locator('#genSlotRows tr'), n = await rows.count();
    expect(n, 'premise: rows to remove').toBeGreaterThan(2);

    // The row's count boxes and its ✕ are named by its time; a changed time left them saying the old one.
    const time = rows.first().locator('.gen-slot-time');
    const named = () => rows.first().locator('.gen-slot-count, .gen-remove-btn').evaluateAll(els => els.map(el => el.getAttribute('aria-label')));
    const other = await time.evaluate(el => { const s = /** @type {HTMLSelectElement} */ (el); return [...s.options].map(o => o.value).find(v => v !== s.value && /^\d/.test(v)) ?? ''; });
    await time.selectOption(other);
    expect(await named()).toEqual([`Mon–Fri target for ${other}`, `Saturday target for ${other}`, `Sunday target for ${other}`, `Remove ${other} row`]);
    // A Custom… time redraws the table: focus stays on the row's time.
    await time.focus();
    await time.selectOption('__custom__');
    await page.locator('.dialog-overlay .dialog-input').fill('09:35-17:35');
    await clickDialogConfirm(page, '.dialog-overlay .dialog-btn-confirm');
    await expect(time).toHaveValue('09:35-17:35');
    await expect(time).toBeFocused();
    expect((await named())[3]).toBe('Remove 09:35-17:35 row');

    await page.locator('.gen-remove-btn[data-slot="0"]').focus();
    await page.keyboard.press('Enter');
    await expect(rows).toHaveCount(n - 1);
    await expect(page.locator('.gen-remove-btn[data-slot="0"]'), 'the next row\'s ✕').toBeFocused();
    await page.locator('.gen-remove-btn').last().focus();
    await page.keyboard.press('Enter');
    await expect(rows).toHaveCount(n - 2);
    await expect(page.locator('#genAddSlotBtn'), 'past the last row').toBeFocused();
});

test('links bin: a restored or removed row hands the keyboard to the next, then to the panel\'s ✕', async ({ page }) => {
    const gone = (/** @type {string} */ id, /** @type {string} */ name, /** @type {number} */ at) => ({ id, name, patterns: morningOnlyPatterns(),
        updatedAt: 1750000000000, updatedBy: 'S. Siexample', deletedAt: at, deletedBy: 'S. Siexample' });
    await openWindowDesign(page, [gone('b1', 'Binned one', 1_760_000_000_003), gone('b2', 'Binned two', 1_760_000_000_002), gone('b3', 'Binned three', 1_760_000_000_001)]);
    await sheetAction(page, 'designBinBtn');
    await expect(page.locator('#designBinList .bin-row')).toHaveCount(3);
    await page.locator('.bin-restore[data-id="b1"]').focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('#designBinList .bin-row')).toHaveCount(2);
    await expect(page.locator('.bin-restore[data-id="b2"]')).toBeFocused();
    await page.locator('.bin-purge[data-id="b2"]').focus();
    await page.keyboard.press('Enter');
    await clickDialogConfirm(page, '.dialog-overlay .dialog-btn-confirm');
    await expect(page.locator('#designBinList .bin-row')).toHaveCount(1);
    await expect(page.locator('.bin-purge[data-id="b3"]')).toBeFocused();
    await page.locator('.bin-restore[data-id="b3"]').focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('#designBinList .bin-empty')).toBeVisible();
    await expect(page.locator('#designBinClose')).toBeFocused();
});

// …AND A REFUSED SAVE KEEPS ITS ROW WHEN A COLLEAGUE HAS BINNED THE DESIGN (22 Dec 2026). The list read since has no
// live row for it, so it left the picker with the only copy of the work. It stays listed; restored from the bin, it is
// listed once, and its own row is not "already a design called".
test('links: a refused save of a design binned elsewhere stays in the picker, and a restore lists it once', async ({ page }) => {
    await openWindowDesign(page, [
        { id: 'd2', name: 'Other', patterns: morningOnlyPatterns(), updatedAt: 1750000000000, updatedBy: 'S. Siexample' },
        { id: 'x', name: 'Binned X', patterns: morningOnlyPatterns(), updatedAt: 1750000000000, updatedBy: 'S. Siexample', deletedAt: 1_760_000_000_000, deletedBy: 'S. Siexample' },
    ]);
    await queueSaveOffline(page);
    await page.evaluate(() => {   // binned by a colleague meanwhile, so the rules refuse the queued save
        const e2e = /** @type {any} */ (window).__E2E;
        e2e.queuedSetRefusal = 'permission-denied';
        e2e.txErrorCode = undefined; e2e.failGetDoc = false;
        e2e.docs = e2e.docs.map((/** @type {any} */ d) => (d.id === 'd1' ? { ...d, deletedAt: 1_770_000_000_000, deletedBy: 'S. Siexample' } : d));
        e2e.txDocs = e2e.docs.map((/** @type {any} */ d) => (d.id === 'x' ? { ...d, deletedAt: undefined, deletedBy: undefined } : d));   // …and X restored
    });
    await pageSignal(page, true);
    await expect(page.locator('#linksSaveStatus')).toContainText('the server refused the save made in this browser');
    await sheetAction(page, 'designBinBtn');
    await page.locator('.bin-restore[data-id="x"]').click();   // a colleague settled it: the lists are read again
    await expect(page.locator('#designBinStatus')).toContainText('already been restored');
    await expect(page.locator('.bin-restore[data-id="d1"]'), 'premise: the refresh heard of the delete').toBeVisible();
    await page.locator('#designBinClose').click();
    await expect(designOptions(page).filter({ hasText: 'Morning heavy' }), 'the work only this browser holds is still listed').toHaveCount(1);
    await sheetAction(page, 'designBinBtn');
    await page.locator('.bin-restore[data-id="d1"]').click();
    await expect(page.locator('#designBinStatus')).toHaveText('“Morning heavy” restored.');
    await page.locator('#designBinClose').click();
    await expect(designOptions(page).filter({ hasText: 'Morning heavy' }), 'listed once').toHaveCount(1);
});

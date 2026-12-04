// axe.spec.js — automated accessibility gate.
//
// Runs the axe-core engine against ONE representative, fully-rendered state of every page
// (the review's recommendation: scan a real state, not the pre-load blank page). It is a
// FLOOR — axe catches the machine-checkable ~third of WCAG issues (labels, names, contrast,
// ARIA, duplicate ids), not everything — so it complements, never replaces, a manual
// screen-reader pass. NOT part of `npm test`; run with `npm run test:a11y`.
//
// When a violation is a conscious, documented trade-off rather than a bug, waive it by id in
// GLOBAL_WAIVERS (with a reason) rather than weakening the scan.

// test/expect come from fixtures.js (NOT @playwright/test) so the hermetic Firebase stub is
// installed — otherwise the SDK-dependent pages never render and the scan can't reach them.
import { test, expect } from './fixtures.js';
import AxeBuilder from '@axe-core/playwright';
import { seedSession, seedMember, seedMemberSession, seedCalendarMember, clearNoticeFlags, sheetAction, openRosterReview, ROSTER_REVIEW_DATES, isTouchProject } from './helpers.js';
import { GUIDE_PAGES } from '../scripts/app-pages.mjs';
import { alSheetFixture } from './al-sheet-fixture.js';
import { SAVE_WORDS } from '../al-leave-words.js';

// ── Calendar access ─────────────────────────────────────────────────────────────────────────────
// The Calendar opens only for a signed-in member (the staff PIN, which opened it too from v20.12, was
// retired on 23 Nov 2026), so a spec that simply loads index.html gets the sign-in card and none of
// the roster. Every scan here but the gate's own is about what a page shows once it is open, so each
// page starts signed in as a member with no calendar picked (`seedCalendarMember`). A test that seeds
// another session after it wins; a scan of the FRONT DOOR undoes it (`signedOut`, below). The gate's
// behaviour is calendar-access.spec.js.
test.beforeEach(async ({ page }) => { await seedCalendarMember(page); });

/** Undo the default member for a scan of the front door: no session, no identity. Register it after the
 *  beforeEach's seed (later init scripts run last). @param {import('@playwright/test').Page} page */
const signedOut = (page) => page.addInitScript(() => {
    localStorage.removeItem('myb_admin_session');
    window.__E2E = Object.assign(window.__E2E || {}, { authUser: false });
});

// ── A one-time notice is suppressed by default, and scanned deliberately instead ────────────────
// A notice opens on the Calendar 1,500ms after load, on a fade transition, and every scan of `/`
// therefore raced it: under full-suite load axe sometimes caught the overlay PART-WAY THROUGH its
// fade and reported four SERIOUS colour-contrast failures against a background that only exists for
// a few hundred milliseconds. The card is clean once settled — verified, and asserted below.
//
// The suppression now lives in the SEEDERS (`seedMember`/`seedSession`/`seedMemberSession` all set
// the done-flags), so this file no longer needs its own beforeEach; the deliberate scan below
// re-enables one notice and waits for it. If a later notice appears on another page, suppress it
// in that page's seeder the same way.


// WCAG 2.0 + 2.1, levels A and AA — the standard staff-facing target.
const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

// Rules waived everywhere, each with a reason. Keep this list SHORT and justified — a waiver is
// a decision to accept a known gap, not a way to silence noise.
const GLOBAL_WAIVERS = [];

/**
 * Run axe against the current page state and return the violations, most-impactful first.
 * @param {import('@playwright/test').Page} page
 * @param {string[]} [pageWaivers]  extra rule ids to disable for this page only
 */
async function scan(page, { pageWaivers = [], exclude = [] } = {}) {
    // ── NEVER SCAN THROUGH THE SPLASH (v21.35) ──────────────────────────────────────────────────
    //
    // The Calendar's splash is a full-screen navy panel with white text over whatever is underneath,
    // REMOVED from the DOM a frame after the first render (it was written to fade; the fade never ran
    // and went, 8 Nov 2026). A scan that lands before the removal measures `#splash-title` against the
    // card behind it and reports a SERIOUS colour-contrast violation for a frame nobody reads. There is
    // no defect to fix in the app.
    //
    // It surfaced on WebKit in CI, where the runner is slow enough for the scan to land first. Locally
    // it never reproduced, which is exactly why the wait belongs HERE rather than in the one test that
    // happened to catch it: seven scans load `/`, all seven have the same race, and the other six pass
    // only because whatever they wait for outlasts the splash.
    //
    // Waiting for DETACHMENT — the one state that means it has gone.
    await page.locator('#splash').waitFor({ state: 'detached', timeout: 15_000 }).catch(() => {
        // Pages other than the Calendar have no splash, and `detached` resolves immediately for an
        // element that never existed. A timeout here means one genuinely never came down — let the
        // scan run and report whatever it finds rather than failing with a harness error.
    });
    // ── NOR THROUGH A TRANSITION (v25.16) — the same race, one control at a time ────────────────
    //
    // A scan that follows a click lands inside whatever that click set fading. v25.16 made chosen
    // controls a dark fill under white text, and a control's text can arrive before its fill does,
    // so for a tenth of a second the new white words sit on the old pale ground. WebKit in CI scanned
    // exactly that frame on Link Designer's only-what-differs filter and reported the button the settled page
    // gives 8.2:1 — while Chromium, faster, scanned the settled page. Nobody reads that frame; the
    // scan's job is the page a reader is left with. CSS TRANSITIONS only, never every animation: an
    // infinite one (a spinner) would never finish, and a bounded wait would still be a wait on it.
    // …AND A LIGHTBOX'S FADE HAS TO HAVE STARTED BEFORE IT CAN BE WAITED FOR (24 Nov 2026). `createLightbox`
    // shows an overlay at opacity 0 (`.visible`) and starts its fade on the NEXT frame (`.open`, overlay.js),
    // so a test that waits for something inside it to be "visible" — opacity 0 counts — can reach this line
    // before that frame has run: no transition exists yet, the wait below passes at once, and axe measures
    // a panel part-way up from transparent. WebKit in CI did exactly that to the About panel on the paused
    // Overtime page (the badge and the update line "failed" contrast, twice in one job, on code that had
    // passed an hour before); a requestAnimationFrame slowed in a probe reproduced the same race. So every
    // overlay that is up must be OPEN first; then its fade is a CSS transition the next step waits out. A
    // closing overlay (`.visible` without `.open`) never satisfies it, so the wait is bounded and runs on.
    await page.waitForFunction(() => [...document.querySelectorAll('.lb-overlay.visible')]
        .every(o => o.classList.contains('open')), null, { timeout: 3_000 }).catch(() => {});
    await page.evaluate(() => Promise.race([
        Promise.all(document.getAnimations()
            .filter(a => typeof CSSTransition !== 'undefined' && a instanceof CSSTransition)
            .map(a => a.finished.catch(() => {}))),
        new Promise(r => setTimeout(r, 3_000)),
    ]));
    let builder = new AxeBuilder({ page })
        .withTags(WCAG_TAGS)
        .disableRules([...GLOBAL_WAIVERS, ...pageWaivers]);
    for (const sel of exclude) builder = builder.exclude(sel);
    const results = await builder.analyze();
    return results.violations;
}

/** Render a violation list into a readable failure message. */
function report(violations) {
    if (!violations.length) return '';
    const order = { critical: 0, serious: 1, moderate: 2, minor: 3 };
    const sorted = [...violations].sort((a, b) => (order[a.impact] ?? 9) - (order[b.impact] ?? 9));
    return '\n' + sorted.map(v => {
        const nodes = v.nodes.slice(0, 3).map(n => `      - ${n.target.join(' ')}`).join('\n');
        const more = v.nodes.length > 3 ? `\n      …+${v.nodes.length - 3} more` : '';
        return `  [${(v.impact || '?').toUpperCase()}] ${v.id}: ${v.help}\n    ${v.helpUrl}\n${nodes}${more}`;
    }).join('\n\n') + '\n';
}

/**
 * Every element in the roster review sitting under a fractional `opacity`, as `selector @value`.
 *
 * ── WHY THIS EXISTS BESIDE AN AXE SCAN, AND NOT INSTEAD OF ONE (v24.01) ─────────────────────────
 *
 * The v24.00 pass removed four opacity dims from this table because each of them halved the
 * contrast of the shift badges underneath. It missed a fifth — `.section-skipped`, the whole-member
 * flip — and the reason is the one worth keeping: **axe reports nothing for it.** Measured directly,
 * with every row at `opacity: .35` and plainly washed out in a screenshot, the scan came back with
 * zero violations AND zero `incomplete`, with and without the `pointer-events: none` that state also
 * sets. Whatever axe is doing there, it is not a witness for this, and a state the gate cannot see
 * is a state with no gate — the same lesson this table taught in the first place.
 *
 * So the mechanism is checked directly. This does not replace the scan: axe catches contrast this
 * cannot (a bad colour pair at full opacity), and this catches a fade axe will not. The pairing is
 * the point.
 *
 * TWO exemptions, and both are the same WCAG 1.4.3 case — an INACTIVE user-interface component,
 * which the contrast rule does not cover. A natively `disabled` control is the textbook instance
 * (`.btn-save:disabled` fades app-wide, in `shared.css`), so it is exempted by that PROPERTY rather
 * than by name — no selector here to go stale when another disabled control appears. The second is
 * `.roster-blocked .roster-tick`, which is not natively disabled but whose clicks are returned early
 * at the delegate; it is named because nothing about the element says so.
 *
 * A row the reader can re-select is NOT inactive and gets neither exemption. That is the whole line
 * this contract draws.
 * @param {import('@playwright/test').Page} page
 */
async function faded(page) {
    return page.evaluate(() => {
        /** @type {string[]} */
        const out = [];
        const root = document.querySelector('#rosterReviewSection');
        if (!root) return ['#rosterReviewSection is not rendered'];
        for (const el of root.querySelectorAll('*')) {
            const o = getComputedStyle(el).opacity;
            if (o === '' || Number(o) >= 1) continue;
            if (/** @type {any} */ (el).disabled || el.closest('[disabled]')) continue;
            if (el.closest('.roster-blocked') && el.classList.contains('roster-tick')) continue;
            const id = el.tagName.toLowerCase() + (el.className && typeof el.className === 'string'
                ? '.' + el.className.trim().split(/\s+/).join('.') : '');
            out.push(`${id} @${o}`);
        }
        return [...new Set(out)].sort();
    });
}

/**
 * The WCAG contrast of each matched text against the opaque navy sheet it is drawn on, composited
 * the way the browser paints it: the sheet's navy, its top-lit gradient at the text's own height, then
 * every tinted ancestor between the sheet and the text.
 *
 * ── WHY, BESIDE THE SCAN (desktop audit, Nov 2026) ─────────────────────────────────────────────
 *
 * axe cannot see through a gradient. Text on the sheet comes back "background could not be
 * determined due to a background gradient" — `incomplete`, neither a pass nor a violation — so a scan
 * of a panel on the sheet proves nothing about the text on it. That is not hypothetical: moving App
 * Notices onto the sheet turned its axe violations into silence while its section labels still
 * measured 3.5:1 at the panel's lit top. So the colours are measured here.
 * A panel that is not opaque has no sheet to measure against, and says so as a 0:1 entry.
 * @param {import('@playwright/test').Page} page
 * @param {string} sheet  the panel wearing the sheet
 * @param {string} texts  the elements to measure, inside it
 * @param {{ lightest?: boolean }} [opts]  `lightest`: measure every text at the sheet's LIGHTEST point
 *   (the top of its gradient) rather than where it sits now — for a list that scrolls, where any
 *   item can come to rest at the top.
 * @returns {Promise<Array<{ text: string, ratio: number }>>}
 */
function contrastOnSheet(page, sheet, texts, { lightest = false } = {}) {
    return page.evaluate(([sheetSel, textSel, atTop]) => {
        const ctx = /** @type {CanvasRenderingContext2D} */ (document.createElement('canvas').getContext('2d', { willReadFrequently: true }));
        /** Any CSS colour → sRGB bytes + alpha, by painting it (resolves oklch and color-mix too). @param {string} css */
        const rgba = (css) => { ctx.clearRect(0, 0, 1, 1); ctx.fillStyle = css; ctx.fillRect(0, 0, 1, 1); const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data; return [r, g, b, a / 255]; };
        /** @param {number[]} top @param {number[]} under */
        const over = (top, under) => [0, 1, 2].map(i => top[i] * top[3] + under[i] * (1 - top[3])).concat(1);
        /** @param {number[]} c */
        const lum = (c) => c.slice(0, 3).map(v => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; })
            .reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
        const panel = /** @type {HTMLElement} */ (document.querySelector(sheetSel));
        const cs = getComputedStyle(panel);
        if (rgba(cs.backgroundColor)[3] < 0.99) return [{ text: `${sheetSel} is see-through — no sheet to measure against`, ratio: 0 }];
        const stops = [...cs.backgroundImage.matchAll(/rgba?\([^)]*\)/g)].map(m => rgba(m[0]));
        const box = panel.getBoundingClientRect();
        return [...panel.querySelectorAll(textSel)].map(el => {
            const r = el.getBoundingClientRect();
            const t = atTop ? 0 : Math.min(1, Math.max(0, (r.top + r.height / 2 - box.top) / box.height));
            // The gradient's alpha at this height (white stops, as the sheet's are).
            let bg = rgba(cs.backgroundColor);
            if (stops.length === 2) bg = over([...stops[0].slice(0, 3), stops[0][3] + (stops[1][3] - stops[0][3]) * t], bg);
            const chain = [];
            for (let a = /** @type {Element|null} */ (el); a && a !== panel; a = a.parentElement) chain.unshift(a);
            for (const a of chain) bg = over(rgba(getComputedStyle(a).backgroundColor), bg);
            const fg = over(rgba(getComputedStyle(el).color), bg);
            const [hi, lo] = [lum(fg), lum(bg)].sort((x, y) => y - x);
            return { text: `${el.className} "${(el.textContent || '').trim()}"`, ratio: Math.round((hi + 0.05) / (lo + 0.05) * 100) / 100 };
        });
    }, /** @type {[string, string, boolean]} */ ([sheet, texts, lightest]));
}

// Tagged @a11y. GREEN + BLOCKING since v17.52 — part of `npm run test:e2e` (a new WCAG A/AA
// violation fails the suite); `npm run test:a11y` runs it standalone on chromium. Baseline + the one
// documented exclusion (calendar `.other-month`) are in A11Y_BASELINE.md.
test.describe('accessibility (axe-core)', { tag: '@a11y' }, () => {
    test('calendar (index.html)', async ({ page }) => {
        await seedMember(page);
        await page.goto('/');
        await expect(page.locator('.calendar-day').first()).toBeVisible();
        // Exclude the adjacent-month day numbers: they are deliberately very faint (the "not this
        // month" cue) AND `aria-hidden` (never announced), so darkening them to meet AA would defeat
        // the design for zero screen-reader benefit. Documented in A11Y_BASELINE.md.
        const v = await scan(page, { exclude: ['.other-month'] });
        expect(v.length, report(v)).toBe(0);
    });

    // THE CALENDAR'S THREE SEE-THROUGH PANELS (whole-app check, 10 Nov 2026). No scan opened the day
    // panel, the leave panel or Team View's help, and css-calendar-2 (a navy ring on navy glass) and -11
    // (a caption at 4.36:1) were both on them. Each is opened the way a member opens it and scanned with
    // the page behind it, which the scans above already cover.
    test('calendar — the day, leave and Team View help panels, open', async ({ page }) => {
        await seedMemberSession(page, 'G. Miller');
        await page.goto('/');
        await expect(page.locator('.calendar-day').first()).toBeVisible();
        /** @type {Array<[() => Promise<void>, string]>} */
        const panels = [
            [() => page.locator('.calendar-day:not(.other-month)').nth(10).click(), '#dayDetailLightbox'],
            [() => page.locator('#alBtn').click(), '#alLightbox'],
            [async () => { await page.locator('#teamViewBtn').click(); await page.locator('#teamHelpBtn').click(); }, '#tipsLightbox'],
        ];
        for (const [open, panel] of panels) {
            await open();
            await expect(page.locator(panel)).toHaveClass(/\bopen\b/);
            const v = await scan(page, { exclude: ['.other-month'] });
            expect(v.length, `${panel} open — ${report(v)}`).toBe(0);
            await page.keyboard.press('Escape');
            await expect(page.locator(panel)).not.toHaveClass(/\bopen\b/);
        }
    });

    // The LOCKED Calendar (v20.12). The one state a visitor with no session ever sees,
    // and it would be invisible to every other scan in this file — they all establish access first.
    // It is also the app's front door for anyone who has never used it, which is exactly the
    // audience least able to work around an accessibility fault.
    test('calendar — the front door: the sign-in card, inline (v23.19)', async ({ page }) => {
        // The first thing a browser holding nothing sees. The same form as the five sub-pages'
        // modal, but mounted in the page with no dialog role, so the drawer and the page around it
        // are in the tree beside it — a different scan from the modal's.
        await signedOut(page);
        await page.goto('/');
        await expect(page.locator('#calendarLock #loginCard')).toBeVisible();
        const v = await scan(page);
        expect(v.length, report(v)).toBe(0);
    });

    test('calendar — the MEMBER sign-in card (v20.79)', async ({ page }) => {
        // The other card a locked Calendar can show: a member whose Firebase identity is gone gets
        // their own sign-in. Different markup (no field, one button, a live message region), so the
        // front door's scan above says nothing about it.
        await seedSession(page, 'G. Miller');
        await page.addInitScript(() => {
            window.__E2E = Object.assign(window.__E2E || {}, { authUser: false, failSignIn: true });
        });
        await page.goto('/');
        await expect(page.locator('#calLockWho')).toContainText('G. Miller');
        await expect(page.locator('#calLockSubmit')).toBeEnabled({ timeout: 20_000 });
        const v = await scan(page);
        expect(v.length, report(v)).toBe(0);
    });

    test('admin (signed in)', async ({ page }) => {
        await seedSession(page);
        await page.goto('/admin.html');
        await page.waitForSelector('.day-row', { timeout: 10000 });
        const v = await scan(page);
        expect(v.length, report(v)).toBe(0);
    });

    // ── Forced transient/interactive states the settled-page scans above can never reach.
    // Added v17.57 after a state-sweep review: the active Rest Day pill was a REAL shipped AA
    // failure (white on bright --orange, 2.15:1 — invisible to a one-settled-state gate). The
    // sync-chip "failures" the same sweep reported turned out to be FALSE positives (measured
    // against the navy page header; the chip actually sits inside the white calendar card) —
    // the chip test below now guards both states against the real composited background.

    // THE REAL CHIPS, PUT THERE BY THE REAL SYNC (test audit, 7 Nov 2026 — UI-23). This scan used to
    // build its own two buttons, copying the markup and the words of calendar-initial-fetch.js — so a
    // change to the real chip (a class, a colour, the words, where it is attached) was invisible here:
    // the scan kept passing on its copy. Each state is now reached the way a member reaches it, over a
    // grid painted from the device's cache (the one place the chip is shown at all — index.css hides
    // it while the grid's own panel speaks): a server read that has not answered yet puts up
    // "Updating shifts…" at 800ms, and one that fails puts up "Couldn't update — try again".
    // Know what each one measures: the "updating" chip is a DISABLED button, and WCAG exempts an
    // inactive control, so axe skips its colours — that case scans the page around a live sync. The
    // failure chip is the one whose own contrast is checked (mutation-checked: an unreadable chip
    // written by the real code fails it; the old hand-built copy passed the same mutation).
    for (const [name, server, chip] of /** @type {Array<[string, Record<string, any>, string]>} */ ([
        ['updating', { docsDelayMs: 30_000 }, '.sync-chip:not(.sync-chip-error)'],
        ['could not update', { failGetDocs: true }, '.sync-chip.sync-chip-error'],
    ])) {
        test(`calendar sync chip — the real "${name}" chip over a painted grid`, async ({ page }) => {
            await seedMember(page);
            await page.addInitScript((serverSeam) => {
                const d = new Date();
                const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-15`;
                window.__E2E = Object.assign(window.__E2E || {}, serverSeam,
                    { cacheDocs: [{ id: 'x', memberName: 'G. Miller', date: iso, type: 'rdw', value: '09:00-17:00' }] });
            }, server);
            await page.goto('/');
            await expect(page.locator('.calendar-day').first()).toBeVisible();
            await expect(page.locator(chip), 'the sync put its own chip on screen').toBeVisible();
            const v = await scan(page, { exclude: ['.other-month'] });
            expect(v.length, report(v)).toBe(0);
        });
    }

    test('admin type-pills in the ACTIVE state (forced)', async ({ page }) => {
        await seedSession(page);
        await page.goto('/admin.html');
        await page.waitForSelector('.day-row', { timeout: 10000 });
        // Force one pill of EACH type active (the collector normally allows one per row; forcing
        // all in one row is fine for a colour scan — .active sets the fill + white text).
        await page.evaluate(() => {
            const row = document.querySelector('.day-row');
            row?.querySelectorAll('.type-pill-btn').forEach(p => p.classList.add('active'));
        });
        const v = await scan(page);
        expect(v.length, report(v)).toBe(0);
    });

    // ── TWO STATES NO SCAN REACHED, AND WHERE LABEL IN NAME FAILED (72-hour review, 6 Nov 2026) ───
    // axe 4.14 checks WCAG 2.5.3 Label in Name, and #1678 fixed every state this file scanned. The
    // Team view was never opened here, and its week bar said "Previous week" under "← Prev" and its
    // toggle "Switch back to monthly calendar" under "Month"; an ARMED delete was never scanned, and
    // the bulk one said "Confirm delete selected changes" under "Delete 2?". Each is a word a voice
    // user says that the name did not contain.

    test('calendar — Team view: the week bar and the Month toggle', async ({ page }) => {
        await seedMember(page);
        await page.goto('/');
        await expect(page.locator('.calendar-day').first()).toBeVisible();
        await page.locator('#teamViewBtn').click();
        await expect(page.locator('#tvPrevWeek')).toBeVisible();
        await expect(page.locator('#teamViewBtn')).toContainText('Month');
        const v = await scan(page);
        expect(v.length, report(v)).toBe(0);
    });

    // "WHO’S ON WITH ME" (27 Nov 2026): the gold button on the day panel's navy glass, and the "On with"
    // card above the week grid, each scanned the way a member reaches it.
    test('calendar — "Who’s on with me": the button on the day panel, and the card it opens', async ({ page }) => {
        await page.clock.setFixedTime(new Date('2026-09-16T09:00:00Z'));
        await seedMemberSession(page, 'G. Miller');
        await page.addInitScript(() => {
            /** @type {any} */ (window).__E2E = Object.assign(/** @type {any} */ (window).__E2E || {}, {
                docs: [{ id: 'w1', memberName: 'G. Miller', date: '2026-09-16', type: 'shift', value: '14:00-22:30', note: '' }],
            });
        });
        await page.goto('/');
        await page.locator('.calendar-day[data-detail-iso="2026-09-16"]').click();
        await expect(page.locator('#dayDetailTeamBtn')).toBeVisible();
        await expect(page.locator('#dayDetailLightbox')).toHaveClass(/\bopen\b/);
        let v = await scan(page, { exclude: ['.other-month'] });
        expect(v.length, `day panel — ${report(v)}`).toBe(0);
        await page.locator('#dayDetailTeamBtn').click();
        await expect(page.locator('#tvOnWith')).toBeVisible();
        v = await scan(page);
        expect(v.length, `On with card — ${report(v)}`).toBe(0);
    });

    test('admin — Saved Changes with both deletes ARMED (forced open)', async ({ page }) => {
        await seedSession(page, 'G. Miller');
        await page.addInitScript(() => {
            /** @type {any} */ (window).__E2E = Object.assign(/** @type {any} */ (window).__E2E || {}, {
                docs: [
                    { id: 'o1', memberName: 'G. Miller', date: '2026-09-01', type: 'annual_leave', value: 'AL', note: '' },
                    { id: 'o2', memberName: 'G. Miller', date: '2026-09-02', type: 'annual_leave', value: 'AL', note: '' },
                ],
            });
        });
        await page.goto('/admin.html');
        await page.waitForSelector('.day-row', { timeout: 10000 });
        await page.locator('#fieldMember').selectOption('G. Miller');
        await page.locator('#overridesToggleHeader').click();
        await expect(page.locator('.override-card .row-select')).toHaveCount(2);
        // Armed by the real clicks, so the words and names are the app's own.
        await page.locator('#selectAllOverrides').check();
        await page.locator('#bulkDeleteBtn').click();
        await expect(page.locator('#bulkDeleteBtn')).toHaveText('Delete 2?');
        await page.locator('.override-card .btn-delete').first().click();
        await expect(page.locator('.override-card .btn-delete').first()).toHaveText('Delete?');
        // An armed confirm lapses after five seconds, and a scan can take longer than that on a slow
        // runner — so hold it open for the scan rather than racing it.
        await page.evaluate(() => document.querySelectorAll('.confirming')
            .forEach(b => clearTimeout(/** @type {any} */ (b).armTimer)));
        const v = await scan(page);
        expect(v.length, report(v)).toBe(0);
        await expect(page.locator('#bulkDeleteBtn'), 'still armed when scanned').toHaveText('Delete 2?');
    });

    test('paycalc (signed in)', async ({ page }) => {
        await seedSession(page);
        await page.addInitScript(() => {
            localStorage.setItem('myb_pc_ns_migrated', '1');
        });
        await page.goto('/paycalc.html');
        await expect(page.locator('#settingsCard')).toBeVisible();
        // SETTLED, not slept (test audit, 7 Nov 2026 — this was 500ms). The figure is on screen once
        // the opening period has been calculated, and the roster-assist bar, gold fields and its
        // badge are drawn when the background read of recorded changes answers — so the scan waits
        // for that read to stop being 'checking' (the module the page itself imports, read from the
        // page). Scanning before it would leave out the parts of the card that read draws.
        await expect(page.locator('#netDisplay')).toHaveText(/£\d/);
        await expect.poll(() => page.evaluate(async () =>
            (await import('./paycalc-roster-suggestions.js')).getOverridesFetchState()),
            { message: 'the recorded-changes read never answered' }).not.toBe('checking');
        const v = await scan(page);
        expect(v.length, report(v)).toBe(0);
    });

    // EVERY CARD OPEN (desktop audit, 7 Nov 2026). A shut card's body is `visibility: hidden` now
    // (paycalc.css → COLLAPSIBLE CARDS), so the scan above no longer reads what is inside one; it
    // did before, because a body clipped to no height stays in the accessibility tree. Opened by
    // their arrows, so each card draws what it draws on open (the back-pay card computes).
    test('paycalc (signed in) — every card open', async ({ page }) => {
        await seedSession(page);
        await page.addInitScript(() => {
            localStorage.setItem('myb_pc_ns_migrated', '1');
            localStorage.setItem('myb_pc_ytd_notice_2_shown', '1');
        });
        await page.goto('/paycalc.html');
        await expect(page.locator('#netDisplay')).toHaveText(/£\d/);
        await expect.poll(() => page.evaluate(async () =>
            (await import('./paycalc-roster-suggestions.js')).getOverridesFetchState()),
            { message: 'the recorded-changes read never answered' }).not.toBe('checking');
        for (const [toggle, body] of [['settingsToggle', 'settingsBody'], ['payslipCardToggle', 'payslipCardBody'],
            ['hppCardToggle', 'hppCardBody'], ['backPayCardToggle', 'backPayBody'],
            ['decimalConverterToggle', 'decimalConverterBody'], ['payTransferToggle', 'payTransferBody']]) {
            if (!await page.locator(`#${body}`).evaluate(el => el.classList.contains('open'))) {
                await page.locator(`#${toggle} .collapse-chevron`).click();
            }
            await expect(page.locator(`#${body}`), `#${body} opened`).toHaveCSS('visibility', 'visible');
        }
        const v = await scan(page);
        expect(v.length, report(v)).toBe(0);
    });

    // A ? PANEL OPEN (Nov 2026). The Pay "?" panels became the shared white Tips sheet — section headings,
    // icon rows, a title and ✕ that stay while it scrolls — and no scan had opened a Tips panel on any page.
    test('paycalc — a ? panel open (the shared Tips sheet)', async ({ page }) => {
        await seedSession(page);
        await page.addInitScript(() => {
            localStorage.setItem('myb_pc_ns_migrated', '1');
            localStorage.setItem('myb_pc_ytd_notice_2_shown', '1');
        });
        await page.goto('/paycalc.html');
        await expect(page.locator('#netDisplay')).toHaveText(/£\d/);
        for (let i = 0; i < 3 && await page.locator('.lb-overlay.visible').count(); i++) await page.keyboard.press('Escape');
        await page.locator('.btn-card-tips[data-card="hpp"]').click();
        await expect(page.locator('#tipsLightbox')).toHaveClass(/\bopen\b/);
        await expect(page.locator('#tipsLbBody .tips-lb-section').first()).toBeVisible();
        const v = await scan(page);
        expect(v.length, report(v)).toBe(0);
    });

    // THE "FROM YOUR CALENDAR" CARD IN THE STATES THAT ASK THE MEMBER TO CHECK SOMETHING (whole-app
    // check, 10 Nov 2026). The two scans above answer the recorded-changes read and type no hours, so
    // they never drew the four orange pairs these states draw — and all four failed AA: the
    // "⚠ Scheduled only" badge (2.85:1), a row's "16h 30m entered" once the hours differ (3.04:1), the
    // "Includes an 8h estimate — check" / "Possible overtime" chip (4.31:1) and the white "Overtime"
    // chip under Show days (3.2:1). Thu 9 Jul 2026 is a rest day for G. Miller and Tue 30 Jun a worked
    // one, so an untimed Training day and a two-hour longer shift give the estimate chip and the OT day.
    test('paycalc — the calendar card when the recorded changes could not be read', async ({ page }) => {
        await page.clock.setFixedTime(new Date('2026-07-15T09:00:00Z'));
        await seedSession(page);
        await seedMember(page);
        await page.addInitScript(() => {
            localStorage.setItem('myb_pc_ns_migrated', '1');
            const w = /** @type {any} */ (window); w.__E2E = w.__E2E || {}; w.__E2E.failGetDocs = true;
        });
        await page.goto('/paycalc.html');
        await expect(page.locator('#rosterStateBadge')).toHaveClass(/base-only/);
        const v = await scan(page);
        expect(v.length, report(v)).toBe(0);
    });

    test('paycalc — the calendar card when the hours differ, with its days shown', async ({ page }) => {
        await page.clock.setFixedTime(new Date('2026-07-15T09:00:00Z'));
        await seedSession(page);
        await seedMember(page);
        await page.addInitScript(() => {
            localStorage.setItem('myb_pc_ns_migrated', '1');
            const w = /** @type {any} */ (window); w.__E2E = w.__E2E || {};
            w.__E2E.docs = [
                { id: 'o1', memberName: 'G. Miller', date: '2026-07-09', value: 'TRG', type: 'other', source: 'manual' },
                { id: 'o2', memberName: 'G. Miller', date: '2026-06-30', value: '06:20-16:20', type: 'shift', source: 'manual' },
            ];
        });
        await page.goto('/paycalc.html');
        // The rows open showing the calendar's own figures ("matches"), which carry no chip.
        await expect(page.locator('.roster-row[data-cat="rdw"]')).toBeVisible({ timeout: 10000 });
        await page.locator('#rdwH').fill('16');
        await page.locator('#rdwM').fill('30');
        await expect(page.locator('.roster-row[data-cat="rdw"]')).toHaveClass(/roster-row--differs/);
        await expect(page.locator('.roster-row[data-cat="rdw"] .conf-possible')).toBeVisible();
        await page.locator('#rosterDaysToggle').click();
        await expect(page.locator('.roster-day-chip--ot')).toBeVisible();
        // A day chip wears its pay line's colour, as its rate badge does (owner, 3 December 2026): overtime purple.
        expect(await page.locator('.roster-day-chip--ot').first().evaluate(el => {
            const probe = document.createElement('i'); probe.style.background = 'var(--ot)'; document.body.append(probe);
            const want = getComputedStyle(probe).backgroundColor; probe.remove();
            return getComputedStyle(el).backgroundColor === want;
        }), 'the overtime day chip is the overtime colour').toBe(true);
        const v = await scan(page);
        expect(v.length, report(v)).toBe(0);
    });

    test('operations (admin, signed in)', async ({ page }) => {
        await seedSession(page, 'G. Miller');
        await page.goto('/operations.html');
        await expect(page.locator('#huddleUploadCard')).toBeVisible();
        const v = await scan(page);
        expect(v.length, report(v)).toBe(0);
    });

    // EVERY CARD OPEN (whole-app check, 10 Nov 2026). The scan above sees the Huddle card alone, so the
    // reset queue, Account status, Set up accounts, the Error Log, Usage and App Speed were never read by
    // it — settings-ops-4's mismatched names were found by applying axe's rule by hand. Each card is
    // opened the way a reader opens it, so whatever loads on opening has loaded when the scan reads it.
    test('operations — every card open (admin, signed in)', async ({ page }) => {
        await seedSession(page, 'G. Miller');
        await page.goto('/operations.html');
        await expect(page.locator('#huddleUploadCard')).toBeVisible();
        const bodies = await page.locator('.card-collapsible-body').evaluateAll(els => els.map(e => e.id));
        expect(bodies.length, 'premise: the cards were found').toBeGreaterThanOrEqual(10);
        for (const id of bodies) {
            const body = page.locator(`#${id}`);
            if (!await body.evaluate(el => el.classList.contains('open'))) {
                await body.evaluate(el => /** @type {HTMLElement} */ (el.closest('.card')?.querySelector('.card-header-toggle'))?.click());
            }
            await expect(body, `#${id} opened`).toHaveClass(/\bopen\b/);
        }
        await expect(page.locator('#accountStatusContent'), 'premise: Account status has loaded').not.toHaveAttribute('aria-busy', 'true');
        const v = await scan(page);
        expect(v.length, report(v)).toBe(0);
    });

    // THE ANNUAL LEAVE SHEET'S ANSWER (14 Nov 2026). The card is empty until a file is checked, so the
    // every-card scan above reads only its controls. Its answer — coloured chips, folds within folds, day
    // rows with a coloured edge — exists only after a check, the reason the roster review went unscanned
    // for years (below), so it is driven here: a file checked, a person's days open, their agreeing days
    // unfolded, and the fold of the people who agree opened too (its head is a heading inside a
    // <summary>). The file and its people are al-sheet-fixture.js's. Then the Save's own states (Phase
    // 2b): a rest day answered and the person confirmed — the "after" figures and an enabled Save — and
    // the Save done, its receipt and the last Save with its Undo. The stub lands what the Save writes, so
    // the fresh check after it draws them.
    test('operations — the annual leave sheet, checked and saved (admin, signed in)', async ({ page }) => {
        const fx = await alSheetFixture();
        await page.addInitScript((rows) => {
            const w = /** @type {any} */ (window);
            w.__E2E = { ...(w.__E2E || {}), authUser: true, docs: [], docsByQuery: { overrides: rows }, writesLand: true };
        }, fx.records);
        await page.route(/getAccountSetupGaps|getSignInStats/, route => route.abort('failed'));
        await seedSession(page, 'G. Miller');
        await page.goto('/operations.html');
        await page.locator('#alSheetChevron').click();
        await page.locator('#alSheetFileInput')
            .setInputFiles({ name: 'leave-2026.leave.json', mimeType: 'application/json', buffer: Buffer.from(fx.text) });
        await page.locator('#alSheetCheckBtn').click();
        await expect(page.locator('#alSheetResult')).toBeVisible();
        const first = page.locator('.al-sheet-person').first();
        await first.locator('.al-sheet-person-head').click();
        await first.locator('.al-sheet-more > summary').click();
        await expect(first.locator('.al-sheet-day--match')).toBeVisible();
        await page.locator('.al-sheet-group-head').click();
        await expect(page.locator('.al-sheet-group .al-sheet-person').first()).toBeVisible();
        const v = await scan(page);
        expect(v.length, report(v)).toBe(0);

        await first.getByRole('radio', { name: SAVE_WORDS.swapped }).check();
        await first.locator('.al-sheet-confirm input').check();
        await expect(page.locator('#alSheetSaveBtn')).toBeEnabled();
        const answered = await scan(page);
        expect(answered.length, report(answered)).toBe(0);
        await page.locator('#alSheetSaveBtn').click();
        await expect(page.locator('.al-sheet-undo')).toBeVisible();
        const saved = await scan(page);
        expect(saved.length, report(saved)).toBe(0);
    });

    // ── THE ROSTER REVIEW TABLE (v24.00) ────────────────────────────────────────────────────────
    //
    // Every other scan in this file loads a page and reads what it finds. This one has to DRIVE the
    // upload — sign in, expand the card, stub the parse, click Read roster — and that is exactly why
    // it did not exist: the review is the one staff-facing surface the gate could not reach from a
    // standing start, and an unreachable surface looks identical to a clean one. When it was finally
    // scanned by hand it had 8 colour-contrast failures, in a component shipped years earlier.
    //
    // Scanned in FOUR states, not one, because the defect was in the state changes rather than in
    // the component: the badges are all above AA, and every failure came from an ancestor `opacity`
    // that halved them. Each state below owned one of those dims (`.roster-from-val`, `.cv-dim`,
    // `.is-skipped`, `.roster-blocked`), so a scan of the default state alone would have re-passed
    // while a row one tap away was still at 1.76:1. See operations.css → the dims note.
    test('operations — the roster review table, and the states that dim it', async ({ page }) => {
        await seedSession(page, 'G. Miller');
        await page.addInitScript(() => {
            /** @type {any} */ (window).__E2E = { ...(/** @type {any} */ (window).__E2E || {}), authUser: true };
        });
        await openRosterReview(page);
        // The standard fixture renders DIFF, CONFLICT (the struck-through `.cv-dim` option) and
        // flagged rows together, so the default scan covers three of the four dims at once.
        const v = await scan(page);
        expect(v.length, report(v)).toBe(0);

        // A row the admin has set aside. Its content is still what they would re-read before
        // changing their mind, so it is not an inactive component and gets no contrast exemption.
        await page.locator('.roster-change-row .roster-tick').first().click();
        await expect(page.locator('.roster-change-row.is-skipped').first()).toBeVisible();
        const vSkipped = await scan(page);
        expect(vSkipped.length, report(vSkipped)).toBe(0);

        // And the whole member set aside at once.
        await page.locator('.roster-skip-all-btn').first().click();
        await expect(page.locator('.section-skipped').first()).toBeVisible();
        const vAll = await scan(page);
        expect(vAll.length, report(vAll)).toBe(0);
        await expect
            .poll(() => faded(page), { message: 'no faded element may survive the skip-all flip' })
            .toEqual([]);
    });

    // The REFUSED read — the circuit breaker's own state, where the whole list recedes because none
    // of it will be saved. Reached through the real breaker (three geometry refusals is
    // ALIGNMENT_BLOCK_THRESHOLD), not by adding the class, because the class is only half of it: the
    // rows also come back unticked, and it is the combination that renders.
    test('operations — the roster review, read refused', async ({ page }) => {
        await seedSession(page, 'G. Miller');
        await page.addInitScript(() => {
            /** @type {any} */ (window).__E2E = { ...(/** @type {any} */ (window).__E2E || {}), authUser: true };
        });
        await openRosterReview(page, {
            weekEnding: '2026-08-08', rosterType: 'cea', dates: ROSTER_REVIEW_DATES,
            geometryRefused: ['G. Miller', 'L. Springer', 'A. Hared'],
            parsed: [
                { memberName: 'G. Miller',   shifts: { '2026-08-03': '06:00-14:00', '2026-08-04': '13:00-21:00', '2026-08-08': 'AL' } },
                { memberName: 'L. Springer', shifts: { '2026-08-03': 'RD', '2026-08-05': '22:00-06:00' } },
                { memberName: 'A. Hared',    shifts: { '2026-08-06': 'SPARE', '2026-08-07': 'TRG' } },
            ],
        });
        await expect(page.locator('.roster-blocked').first()).toBeVisible();
        const v = await scan(page);
        expect(v.length, report(v)).toBe(0);
        // The tick is the one exemption `faded` allows; nothing else in a refused read may fade.
        await expect
            .poll(() => faded(page), { message: 'a refused read recedes by SURFACE, never by fading' })
            .toEqual([]);
    });

    test('settings (signed in)', async ({ page }) => {
        await seedSession(page);
        await page.goto('/settings.html');
        await expect(page.locator('#contactToggleHeader')).toBeVisible();
        const v = await scan(page);
        expect(v.length, report(v)).toBe(0);
    });

    // Trains (every member's since v24.81). Scanned in the two states with the most structure: a station card
    // with every train listed (verdict, figures table, before-and-after chips), and the basic-hour
    // grid, whose dots carry their meaning only in sr-only words.
    test('trains (admin, signed in) — a station open, then the basic hour', async ({ page }) => {
        // A weekday, pinned: "to Aylesbury" is a Monday-to-Friday headline (the page opens on the
        // real day's timetable), and this scan first met a Saturday on 24 Oct 2026 — see the same
        // pin in e2e/trains.spec.js.
        await page.clock.setFixedTime(new Date('2026-10-21T09:00:00Z'));
        await seedSession(page, 'G. Miller');
        await page.goto('/trains.html');
        await page.locator('#trChanges .tr-head', { hasText: 'to Aylesbury' }).click();
        await page.locator('#trStation .tr-route-sum').click();
        await expect(page.locator('#trStation .tr-trains tbody tr').first()).toBeVisible();
        // Last trains (v24.94): a second table under the station's, with its band rows and chips.
        await page.locator('#trLastChevron').click();
        await expect(page.locator('#trLast .tr-last tbody tr').first()).toBeVisible();
        let v = await scan(page);
        expect(v.length, report(v)).toBe(0);
        await page.locator('[data-view="grid"]').click();
        await page.locator('[data-grid="now"]').click();
        await expect(page.locator('#trPattern .tr-dot').first()).toBeVisible();
        v = await scan(page);
        expect(v.length, report(v)).toBe(0);
        // December's grid, once its stops were known (v24.80), gained a key and "new stop" / "no
        // longer stops" dots — structure today's grid does not have.
        await page.locator('[data-grid="dec"]').click();
        await expect(page.locator('#trPattern .tr-grid-key')).toBeVisible();
        v = await scan(page);
        expect(v.length, report(v)).toBe(0);
    });

    // The new link (v25.06, an admin preview; the December link until v25.10). Scanned in the state with the most structure: every way of
    // working open at once — seven tiles and six figure tables, each figure tied to its label by `headers` — then a
    // second proposal's weeks.
    test('newlink (admin, signed in) — Everything open, then Level Crossing\'s weeks', async ({ page }) => {
        await seedSession(page, 'G. Miller');
        await page.goto('/newlink.html');
        await page.locator('[data-persona="all"]').click();
        await expect(page.locator('#nlPersonaPanel .nl-persona')).toHaveCount(6);
        let v = await scan(page);
        expect(v.length, report(v)).toBe(0);
        // a phone shows one proposal's weeks under its tabs; a wide screen shows all three side by side, with no tabs
        if ((page.viewportSize()?.width ?? 0) < 1024) {
            await page.locator('[data-design="proposal:LC-26-T10"]').click();
            await expect(page.locator('#nlWeeksPanel .is-chosen caption')).toContainText('Level Crossing');
        } else {
            await expect(page.locator('#nlWeeksPanel caption')).toHaveCount(3);
        }
        v = await scan(page);
        expect(v.length, report(v)).toBe(0);
    });

    // The Links Selector (27 Nov 2026): a proposal on the Calendar's grid. Scanned on its first month — sixteen blank days,
    // then the proposal's — and again with a day's panel open, the page's one dialog besides the pickers.
    test('links selector (admin) — January 2027, then a day\'s panel', async ({ page }) => {
        await page.clock.setFixedTime(new Date('2026-11-27T09:00:00Z'));
        await seedSession(page, 'G. Miller');
        await page.addInitScript(() => localStorage.removeItem('myb_links_selector_welcome_seen'));   // a first visit (helpers.js seeds it seen)
        await page.goto('/links-selector.html?proposal=LC-26-T10&line=7');
        // A first visit opens the ? panel by itself: scanned open, then closed for the page beneath it.
        await expect(page.locator('#tipsLightbox')).toBeVisible();
        let tipsV = await scan(page, { exclude: ['.other-month'] });
        expect(tipsV.length, report(tipsV)).toBe(0);
        await page.locator('#tipsLightboxClose').click();
        await expect(page.locator('#tipsLightbox')).toBeHidden();
        await expect(page.locator('.calendar-day.selector-blank')).toHaveCount(16);
        // The Calendar's documented exclusion (A11Y_BASELINE.md): the faded filler days are aria-hidden decoration.
        let v = await scan(page, { exclude: ['.other-month'] });
        expect(v.length, report(v)).toBe(0);
        await page.locator('.calendar-day[data-detail-day="Monday 18 January 2027"]').click();
        await expect(page.locator('#dayDetailLightbox')).toBeVisible();
        v = await scan(page, { exclude: ['.other-month'] });
        expect(v.length, report(v)).toBe(0);
    });

    // ⚖️ Compare (owner, 28 Nov 2026): the proposals side by side, one table, the chosen column in the page's sky blue.
    test('links selector — Compare all, January and February 2027', async ({ page }) => {
        await page.clock.setFixedTime(new Date('2026-11-27T09:00:00Z'));
        await seedSession(page, 'G. Miller');
        await page.goto('/links-selector.html?proposal=LC-26-T10&line=7&view=compare');
        await expect(page.locator('.cmp-table')).toBeVisible();
        let v = await scan(page);
        expect(v.length, report(v)).toBe(0);
        await page.locator('#nextMonth').click();
        await expect(page.locator('.month-year')).toHaveText('February 2027');
        v = await scan(page);
        expect(v.length, report(v)).toBe(0);
    });

    // 📆 Year (owner, 28 Nov 2026): twelve small months, each day a coloured square that says aloud what it is.
    test('links selector — Year, 2027', async ({ page }) => {
        await page.clock.setFixedTime(new Date('2026-11-27T09:00:00Z'));
        await seedSession(page, 'G. Miller');
        await page.goto('/links-selector.html?proposal=LC-26-T10&line=7&view=year');
        await expect(page.locator('.yr-month')).toHaveCount(12);
        const v = await scan(page);
        expect(v.length, report(v)).toBe(0);
    });

    // 👤 Compare with mine (owner, 28 Nov 2026): the reader's roster today beside a proposal, its heading in the Calendar's gold.
    test('links selector — Compare with mine, January and February 2027', async ({ page }) => {
        await page.clock.setFixedTime(new Date('2026-11-27T09:00:00Z'));
        await seedSession(page, 'G. Miller');
        await page.goto('/links-selector.html?proposal=LC-26-T10&line=7&view=mine');
        await expect(page.locator('.cmp-table thead th.cmp-mine')).toBeVisible();
        let v = await scan(page);
        expect(v.length, report(v)).toBe(0);
        await page.locator('#nextMonth').click();
        await expect(page.locator('.month-year')).toHaveText('February 2027');
        v = await scan(page);
        expect(v.length, report(v)).toBe(0);
    });

    // THE PACK'S PDF VIEWER (pdf-viewer.js, v25.67): a dialog over the page, its pages drawings a screen reader cannot read —
    // so each page is a named group carrying its words, and the scroll box is a named tab stop. Scanned open on a drawn
    // file, then on the failure state with its Try again.
    test('newlink — the pack\'s PDF viewer, open on a file and then failed', async ({ page }) => {
        let fail = false;
        await page.route('https://garethdavidmiller.github.io/roster-app/docs/links-26/**', (route) => fail
            ? route.abort('internetdisconnected')
            : route.fulfill({ path: decodeURIComponent(new URL(route.request().url()).pathname.replace('/roster-app/', '')),
                contentType: 'application/pdf', headers: { 'access-control-allow-origin': '*' } }));
        await seedSession(page, 'G. Miller');
        await page.goto('/newlink.html');
        await page.locator('#nlPackList a.nl-file').last().click();
        await expect(page.locator('#pdfViewerSheet .pdf-viewer-page canvas').first()).toBeVisible({ timeout: 20_000 });
        let v = await scan(page);
        expect(v.length, report(v)).toBe(0);
        await page.locator('#pdfViewerClose').click();
        await expect(page.locator('#pdfViewer')).not.toHaveClass(/\bvisible\b/);
        fail = true;
        await page.locator('#nlPackList a.nl-file').first().click();
        await expect(page.locator('#pdfViewerRetry')).toBeVisible();
        v = await scan(page);
        expect(v.length, report(v)).toBe(0);
    });

    // A PAGE THAT COULD NOT BE DRAWN (external review, 10 Nov 2026) is a state of its own: dark words on the white page, with
    // that page's own Try again. The fault is lifted before the scan, so axe's own canvas works; a failed page is never
    // retried on its own, so the notice stays for the scan.
    test('newlink — the PDF viewer with a page that could not be drawn', async ({ page }) => {
        await page.route('https://garethdavidmiller.github.io/roster-app/docs/links-26/**', (route) =>
            route.fulfill({ path: decodeURIComponent(new URL(route.request().url()).pathname.replace('/roster-app/', '')),
                contentType: 'application/pdf', headers: { 'access-control-allow-origin': '*' } }));
        await page.addInitScript(() => {
            const w = /** @type {any} */ (window);
            w.__drawFault = true;
            const save = CanvasRenderingContext2D.prototype.save;
            CanvasRenderingContext2D.prototype.save = function () {
                if (w.__drawFault) throw new Error('test: the drawing was refused');
                return save.call(this);
            };
        });
        await seedSession(page, 'G. Miller');
        await page.goto('/newlink.html');
        await page.locator('#nlPackList a.nl-file').last().click();
        await expect(page.locator('#pdfViewerSheet .pdf-viewer-page-retry').first()).toBeVisible({ timeout: 20_000 });
        await page.evaluate(() => { /** @type {any} */ (window).__drawFault = false; });
        const v = await scan(page);
        expect(v.length, report(v)).toBe(0);
    });

    test('overtime — member form (signed in)', async ({ page }) => {
        // Scanned with the FORM RENDERED, not the empty shell: seven day groups of mode buttons is
        // the only state on this page with any structure to get wrong.
        const NOW = Date.parse('2026-08-17T09:00:00Z');
        await seedSession(page, 'G. Miller');
        // Switched on through the seam: Overtime is paused for everyone else (auth-policy.js `overtimeEnabled`).
        await page.addInitScript(() => { window.__E2E = { ...(window.__E2E || {}), authUser: true, overtimeEnabled: true }; });
        await page.route('**/getMyOvertimeState', r => r.fulfill({
            status: 200, contentType: 'application/json',
            body: JSON.stringify({ ok: true, serverNow: NOW, windows: [{
                weekEnding: '2026-09-05', weekStart: '2026-08-30',
                initialDeadlineAt: Date.parse('2026-08-18T11:00:00Z'), draftRosterDate: '2026-08-20',
                finalDeadlineAt: Date.parse('2026-08-25T11:00:00Z'), finalRosterDate: '2026-08-27',
                retentionUntil: Date.parse('2026-12-05T00:00:00Z'), policyVersion: 1,
                audience: 'restricted', phase: 'INITIAL_OPEN',
                participant: { grade: 'CEA', rosterOrder: 2 }, submission: null,
            }] }),
        }));
        await page.route('**/getOvertimeManagerOverview', r => r.fulfill({
            status: 200, contentType: 'application/json',
            body: JSON.stringify({ ok: true, serverNow: NOW, planningWeeks: [], retained: [] }),
        }));
        await page.goto('/overtime.html');
        await expect(page.locator('.ot-day')).toHaveCount(7);
        const v = await scan(page);
        expect(v.length, report(v)).toBe(0);
    });

    test('overtime — reviewer workspace (signed in)', async ({ page }) => {
        // THE OTHER HALF OF THIS PAGE, and until v21.51 it was never scanned at all.
        //
        // "One rendered state per page" is the right rule almost everywhere, but this page carries
        // two surfaces for two audiences, and the member's form is the one that shares its idioms
        // with the rest of the app. Everything unique to the reviewer — the navy day-panel headers,
        // the grade and glance strips, the answer chips, the counts — lived outside every gate.
        // The colour-contrast failure that motivated this scan (a light-surface grey used on a navy
        // header, 3.75:1) sat in a shipped release with a green a11y gate above it.
        const NOW = Date.parse('2026-08-17T09:00:00Z');
        const W = {
            weekEnding: '2026-09-05', weekStart: '2026-08-30',
            initialDeadlineAt: Date.parse('2026-08-18T11:00:00Z'), draftRosterDate: '2026-08-20',
            finalDeadlineAt: Date.parse('2026-08-25T11:00:00Z'), finalRosterDate: '2026-08-27',
            retentionUntil: Date.parse('2026-12-05T00:00:00Z'), policyVersion: 1,
            audience: 'restricted',
        };
        const dates = Array.from({ length: 7 }, (_, i) =>
            new Date(Date.UTC(2026, 7, 30 + i)).toISOString().slice(0, 10));
        const rest = Object.fromEntries(dates.map(d => [d, { mode: 'unavailable' }]));
        const at = Date.parse('2026-08-16T08:00:00Z');
        await seedSession(page, 'H. Croft');
        await page.addInitScript(({ rest, at, dates }) => {
            window.__E2E = { ...(window.__E2E || {}), authUser: true, overtimeEnabled: true, docsByPath: {
                // TWO grades and a mixed answer set on purpose: it is what makes the grade strip,
                // all three day sections and both answer tones render at once. A single-grade week
                // draws no grade strip, and an all-answered week draws no "No response".
                participants: [
                    { id: 'T. Bibi', grade: 'CEA', rosterOrder: 2, createdAt: at },
                    { id: 'J. Sumaili', grade: 'CES', rosterOrder: 18, createdAt: at }],
                submissions: [{ id: 'T. Bibi', currentRevision: 1, firstAcceptedAt: at,
                    updatedAt: at, days: { ...rest, [dates[0]]: { mode: 'all_day' } } }],
            } };
        }, { rest, at, dates });
        await page.route('**/getMyOvertimeState', r => r.fulfill({
            status: 200, contentType: 'application/json',
            body: JSON.stringify({ ok: true, serverNow: NOW, windows: [] }),
        }));
        await page.route('**/getOvertimeManagerOverview', r => r.fulfill({
            status: 200, contentType: 'application/json',
            // A RETAINED week too (whole-app fix, 10 Nov 2026), so the scan reaches a past row — the one the
            // horizon recesses — and the fade check below can see it.
            body: JSON.stringify({ ok: true, serverNow: NOW, retained: [
                { ...W, weekEnding: '2026-08-08', finalDeadlineAt: Date.parse('2026-07-28T11:00:00Z') }], planningWeeks: [
                { ...W, exists: true, state: 'created', canCreate: false,
                  expected: 2, received: 1, noResponse: 1 },
                { ...W, weekEnding: '2026-09-12', exists: false, state: 'not-created', canCreate: true },
            ] }),
        }));
        await page.goto('/overtime.html');
        // Both the horizon and the week detail, so the scan covers the whole reviewer surface.
        await expect(page.locator('#otWeekContent')).toContainText('T. Bibi');
        await expect(page.locator('.ot-day-panel--muted')).not.toHaveCount(0);
        await expect(page.locator('.ot-week-row--past')).toHaveCount(1);
        const v = await scan(page);
        expect(v.length, report(v)).toBe(0);
        // The muted panels recede by their HEADER colour, never by fading the panel (polish round 2).
        // A 0.9 group fade left the grey rows at 4.55:1 — passing, by 0.05 — and axe is no witness
        // for a fade (see `faded` above), so the mechanism is checked directly. A past week's row
        // recedes by its sunken surface the same way (its 0.86 fade took a chosen View to 4.32:1).
        const fadedMuted = await page.locator('.ot-day-panel--muted, .ot-week-row--past').evaluateAll(panels =>
            panels.flatMap(p => [p, ...p.querySelectorAll('*')])
                .filter(el => Number(getComputedStyle(el).opacity) < 1 && !(/** @type {any} */ (el).disabled))
                .map(el => `${el.className} @${getComputedStyle(el).opacity}`));
        expect(fadedMuted, 'a muted Overtime panel or a past week must not fade what the reviewer reads').toEqual([]);
    });

    test('links (designer, signed in)', async ({ page }) => {
        await seedSession(page, 'G. Miller');
        await page.addInitScript(() => localStorage.setItem('myb_links_welcome_seen', '1'));
        await page.goto('/link-designer.html');
        await expect(page.locator('#generatorToggleHeader')).toBeVisible();
        const v = await scan(page);
        expect(v.length, report(v)).toBe(0);
    });

    /**
     * The SAME page with a design LOADED (v19.57) — and it is a different page in every way that
     * matters to this gate.
     *
     * The scan above renders the EMPTY state. Measured, it contains **0 grid cells, 0 heat-map cells
     * and 0 check rows**: the workspace's entire content — a 196-cell grid, an hourly heat map, a
     * 24-row analysis panel — had never been through the accessibility gate at all, because none of
     * it exists until a design is in memory. The gate was green on a page with nothing on it.
     *
     * Loading one immediately surfaced 29 colour-contrast failures at 10px bold, two of which had
     * been shipped for months (`heat-b4` at 2.59:1, `heat-b5` at 4.33:1) and one of which was four
     * days old (`dem-b5` at 3.14:1). All four are fixed; this is what stops them coming back.
     *
     * The lesson generalises past this page: a gate that only ever sees a state with no data in it
     * is measuring the shell, not the app.
     */
    test('links WITH a design loaded — the grid, heat map and checks the empty state never renders', async ({ page }) => {
        await seedSession(page, 'G. Miller');
        await page.addInitScript(() => {
            localStorage.setItem('myb_links_welcome_seen', '1');
            // A shape with real variety: every heat bucket populated (so every contrast pair is
            // actually rendered), spares, a Sunday, and a rest day — a uniform design would leave
            // most of the ramp unscanned and pass for the wrong reason.
            const starts = ['06:20-14:20', '07:00-15:00', '08:00-16:00', '11:00-19:00',
                '14:00-22:00', '15:55-23:55'];
            const patterns = /** @type {any} */ ({});
            for (let i = 1; i <= 28; i++) {
                const s = starts[i % starts.length];
                patterns[String(i)] = {
                    sun: (i % 4 === 0) ? '07:15-15:15' : 'RD',
                    mon: s, tue: s, wed: s, thu: s,
                    fri: (i % 5 === 0) ? 'RD' : s,
                    sat: (i % 3 === 0) ? 'SPARE' : 'RD',
                };
            }
            const w = /** @type {any} */ (window);
            w.__E2E = w.__E2E || {};
            w.__E2E.docs = [{ id: 'd1', name: 'Design A', patterns,
                updatedAt: 1_750_000_000_000, updatedBy: 'S. Silva' }];
        });
        await page.goto('/link-designer.html');
        // Wait for the content itself, not the shell — the whole point of this test.
        await expect(page.locator('.cov-heat')).toBeVisible();
        await expect(page.locator('.cov-demand')).toBeVisible();
        expect(await page.locator('.shift-cell-btn').count(),
            'the grid must actually be rendered, or this scan is the empty-state scan again')
            .toBeGreaterThan(100);
        expect(await page.locator('#checksContent .check-row').count()).toBeGreaterThan(10);

        const v = await scan(page);
        expect(v.length, report(v)).toBe(0);
    });

    test('links COMPARE mode, with the differ-only filter applied', async ({ page }) => {
        // NEVER SCANNED UNTIL v22.78, and it is a whole surface: a summary strip that is a live
        // region, two read-only grids of several hundred cells, and now a toggle. The v22.60 pass
        // reasoned its way to rendering those cells as `<span>` rather than `<button>` — correctly
        // — but nothing checked the result, and the gate cannot promote what it does not look at.
        // Scanned WITH the filter on, because that state hides rows and changes the strip's text:
        // hiding table rows is exactly where a screen-reader row/column count can go wrong.
        await seedSession(page, 'G. Miller');
        await page.addInitScript(() => {
            localStorage.setItem('myb_links_welcome_seen', '1');
            const mk = (/** @type {string} */ s, /** @type {number} */ diffLines) => {
                const p = /** @type {any} */ ({});
                for (let i = 1; i <= 26; i++) {
                    p[String(i)] = { sun: 'RD', mon: i <= diffLines ? s : '06:20-14:20',
                        tue: '06:20-14:20', wed: '06:20-14:20', thu: '06:20-14:20',
                        fri: '06:20-14:20', sat: i % 3 === 0 ? 'SPARE' : 'RD' };
                }
                return p;
            };
            const w = /** @type {any} */ (window);
            w.__E2E = w.__E2E || {};
            w.__E2E.docs = [
                { id: 'd1', name: 'Design A', patterns: mk('06:20-14:20', 0), updatedAt: 1_750_000_000_000, updatedBy: 'S. Silva' },
                { id: 'd2', name: 'Design B', patterns: mk('14:00-22:00', 3), updatedAt: 1_750_000_000_000, updatedBy: 'S. Silva' },
            ];
        });
        await page.goto('/link-designer.html');
        await sheetAction(page, 'compareBtn');
        await expect(page.locator('#compareGridBodyRowsA tr').first()).toBeVisible();
        const filter = page.locator('#compareDiffOnlyBtn');
        await expect(filter).toBeVisible();
        await filter.click();
        await expect(page.locator('#compareGridBodyRowsA tr:visible')).toHaveCount(3);

        const v = await scan(page);
        expect(v.length, report(v)).toBe(0);
    });

    // ── Open-overlay states (H2, v17.75) — the settled-page scans above never OPEN these
    // surfaces. A11Y_BASELINE.md's promotion path calls for scanning more rendered states
    // ("an open lightbox, an error state") per page; each of these is a full interactive
    // surface (focus trap, buttons, headings) a one-settled-state gate can't reach.

    test('login overlay (forced, signed out)', async ({ page }) => {
        // settings.html shows the shared in-place sign-in overlay when no session exists — the
        // first thing an unauthenticated staff member meets, previously unscanned by the gate.
        await signedOut(page);
        await page.goto('/settings.html');
        await expect(page.locator('#loginOverlay')).toBeVisible();
        const v = await scan(page);
        expect(v.length, report(v)).toBe(0);
    });

    test('nav drawer open (calendar)', async ({ page }) => {
        await seedMember(page);
        await page.goto('/');
        await expect(page.locator('.calendar-day').first()).toBeVisible();
        await page.locator('#navMenuBtn').click();
        await expect(page.locator('#navPanel')).toBeVisible();
        // The calendar grid stays in the DOM behind the drawer → keep the .other-month exclusion.
        const v = await scan(page, { exclude: ['.other-month'] });
        expect(v.length, report(v)).toBe(0);
    });

    // App Notices OVER A LIGHT PAGE (desktop audit, Nov 2026). The archive panel was see-through —
    // white 8% over the backdrop — so its small section labels and dates were measured against
    // whatever page lay behind it: over the Calendar's dark grid they passed, over Admin's off-white
    // cards TRAINS read 3.0:1, PAY 3.36:1 and a date 4.43:1. It now sits on the opaque navy sheet the
    // notices it archives use. Admin, because it is the light page; one entry per section colour the
    // archive draws (nav-destinations.js → SECTION_MODS) and the neutral one, because each is its own small
    // coloured label. The panel is tall enough at 1366×900 to show all seven unscrolled.
    // TWO HALVES. The scan rates what it can see, but not text ON the sheet, whose gradient it cannot
    // see through (`incomplete`). So `contrastOnSheet` measures the labels, dates and bodies against
    // the sheet, and refuses a panel that is not opaque — a panel with its fill taken away passed the
    // scan alone (mutation-checked). On the sheet the old 72% label colours measured 3.5:1 at its lit
    // top — the move alone was not the fix.
    test('App Notices open over a light page (admin)', async ({ page }) => {
        await page.setViewportSize({ width: 1366, height: 900 });
        await seedSession(page);
        await page.addInitScript(() => localStorage.setItem('myb_app_notices', JSON.stringify(
            ['Trains', 'Pay', 'Link Designer', 'Settings', 'Operations', 'Calendar', 'New link', 'General']
                .map((section, i) => ({ id: `probe-${i}`, section, title: `A ${section} notice`, date: '21 Oct 2026',
                    body: 'Body text.', archivedAt: new Date().toISOString() })))));   // stamped now: a fixed date ages out of the 180-day archive and the list comes up empty (App Notices review)
        await page.goto('/admin.html');
        await page.waitForSelector('.day-row', { timeout: 10000 });
        await page.locator('#navMenuBtn').click();
        const toggle = page.locator('#navGuidesToggle');
        if (await toggle.getAttribute('aria-expanded') === 'false') await toggle.click();
        await page.locator('.nav-panel-link--notices').click();
        await expect(page.locator('#navNoticesLightbox')).toBeVisible();
        await expect(page.locator('#navNoticesContent .notices-item')).toHaveCount(8);
        const v = await scan(page);
        expect(v.length, report(v)).toBe(0);
        // At the sheet's lightest point, not where each one happens to sit: the list scrolls, and
        // whichever notice is newest comes first, so any section can rest at the top.
        const measured = await contrastOnSheet(page, '#navNoticesContent', '.notices-item-section, .notices-item-date, .notices-item-body', { lightest: true });
        const low = measured.filter(m => m.ratio < 4.5);
        expect(low, `below 4.5:1 on the sheet: ${low.map(m => `${m.text} ${m.ratio}:1`).join(' · ')}`).toEqual([]);
        expect(measured.length, 'a section label, a date and a body for each of the eight notices').toBe(24);
    });

    // …and EMPTY, its one line (Nov 2026). "Notices you've read on this device appear here." was white
    // 50% on the sheet: 4.59:1 where it sat, a pass by a hair, and under AA at the sheet's lit top,
    // where a taller panel moves it. It wears the sheet's secondary-text token now (`--on-navy-muted`,
    // as the archive's bodies do). Measured at the LIGHTEST point, so no panel height can undo it, and
    // with a margin rather than at the floor, so a hair's pass fails. Over the light page and over
    // the Calendar: the sheet is opaque, so the page behind must not matter — `contrastOnSheet`
    // refuses a see-through panel.
    for (const where of /** @type {const} */ (['admin', 'calendar'])) {
        test(`App Notices, empty, reads clear of AA on the sheet (${where})`, async ({ page }) => {
            await page.setViewportSize({ width: 1366, height: 900 });
            if (where === 'admin') {
                await seedSession(page);
                await page.goto('/admin.html');
                await page.waitForSelector('.day-row', { timeout: 10000 });
            } else {
                await seedMember(page);
                await page.goto('/');
                await expect(page.locator('.calendar-day').first()).toBeVisible();
            }
            await page.locator('#navMenuBtn').click();
            const toggle = page.locator('#navGuidesToggle');
            if (await toggle.getAttribute('aria-expanded') === 'false') await toggle.click();
            await page.locator('.nav-panel-link--notices').click();
            await expect(page.locator('#navNoticesEmpty')).toBeVisible();
            const [top] = await contrastOnSheet(page, '#navNoticesContent', '#navNoticesEmpty', { lightest: true });
            expect(top.ratio, `${top.text} at the sheet's lit top: ${top.ratio}:1`).toBeGreaterThanOrEqual(6);
        });
    }

    test('About lightbox open (calendar)', async ({ page }) => {
        await seedMember(page);
        await page.goto('/');
        await expect(page.locator('.calendar-day').first()).toBeVisible();
        await page.locator('.title-icon').first().click();   // calendar header logo → About
        await expect(page.locator('#iconLightbox')).toBeVisible();
        const v = await scan(page, { exclude: ['.other-month'] });
        expect(v.length, report(v)).toBe(0);
    });

    // ── EVERY PAGE'S ABOUT BADGE, NOT JUST THE CALENDAR'S (v25.12) ─────────────────────────────────
    //
    // The scan above opens the Calendar's About panel, whose page badge is HIDDEN outside Team Week
    // View — so the badge every other page shows in that panel had never been scanned, and two of
    // them were unreadable: brand gold on its own pale tint (Admin, 1.49:1) and bright orange on its
    // own (Operations, 1.93:1). Each is opened the way a member opens it, from the drawer's logo.
    // Overtime IS here, paused (test audit, 7 Nov 2026 — OT-12). This line said nobody could reach its
    // panel while OVERTIME_ENABLED is off, which is not so: the paused page still wires the drawer and
    // the About panel (overtime.spec.js opens it from the drawer's logo), and overtime.html carries the
    // badge — so its contrast was never scanned. Its `ready` is the pause notice, which is all it shows.
    //
    // AND THE SCAN HAS TO BE ABLE TO SEE IT, which on that page it could not. axe treats text lying
    // outside the box of an `overflow: hidden` ancestor as clipped, and skips it as INAPPLICABLE — no
    // violation, no pass, nothing. The open panel's scroll lock puts `overflow: hidden` on `body`, and
    // the paused page is so short that its body box ended at y=299 while the badge sat at y=416
    // (measured), so the badge was skipped whatever its colours: a 1.1:1 badge passed. A body as tall
    // as the viewport is what the reader is looking at, and it changes no colour, so this case gives
    // it one; and every case now asks axe whether it ASSESSED the badge, so a page short enough to
    // hide one again fails here rather than passing on nothing.
    // Each `ready` must be on screen whatever the DATE: the Trains page's used to be its changes list,
    // which the page stops opening on from 11 Jan 2027 (it opens on Stations, v24.96), so the scan
    // timed out there. The totals render in every phase, after the drawer is wired.
    for (const [name, url, ready, init] of /** @type {Array<[string, string, string, (() => void)?]>} */ ([
        ['admin', '/admin.html', '.day-row'],
        ['operations', '/operations.html', '#huddleUploadCard'],
        ['paycalc', '/paycalc.html', '#settingsCard', () => localStorage.setItem('myb_pc_ns_migrated', '1')],
        ['settings', '/settings.html', '#contactToggleHeader'],
        ['links', '/link-designer.html', '#generatorToggleHeader', () => localStorage.setItem('myb_links_welcome_seen', '1')],
        ['trains', '/trains.html', '#trTotals .tr-total'],
        ['newlink', '/newlink.html', '[data-persona="all"]'],
        ['selector', '/links-selector.html', '.calendar-grid', () => localStorage.setItem('myb_links_selector_welcome_seen', '1')],
        ['overtime, paused', '/overtime.html', '#otMineContent .ot-state',
            () => document.addEventListener('DOMContentLoaded', () => { document.body.style.minHeight = '100vh'; })],
    ])) {
        test(`About lightbox open (${name}) — the page's badge is readable on the panel`, async ({ page }) => {
            await seedSession(page, 'G. Miller');
            if (init) await page.addInitScript(init);
            await page.goto(url);
            await expect(page.locator(ready).first()).toBeVisible();
            await page.locator('#navMenuBtn').click();
            await page.locator('#navPanelBrand').click();
            await expect(page.locator('#iconLightbox .lightbox-badge')).toBeVisible();
            // The Links Selector draws the Calendar's grid behind the panel, so it takes the Calendar's exclusion (A11Y_BASELINE.md).
            const v = await scan(page, { exclude: name === 'selector' ? ['.other-month'] : [] });
            expect(v.length, report(v)).toBe(0);
            const badge = await new AxeBuilder({ page }).include('#iconLightbox .lightbox-badge').withRules(['color-contrast']).analyze();
            expect(badge.passes.length + badge.violations.length,
                'axe never assessed the badge\'s contrast — it called it inapplicable, so the scan above said nothing about it').toBeGreaterThan(0);
        });
    }

    // ── EVERY STATE OF THE UPDATE PILL, NOT WHICHEVER ONE THE ENGINE HAPPENS TO PRODUCE (v23.95) ──
    //
    // `#lightboxUpdateStatus` has three states and the scan above only ever saw one of them.
    // Which one is decided by whether `navigator.serviceWorker.getRegistration()` resolves, and
    // with service workers blocked the two engines disagree: Chromium resolves to null and shows
    // "Up to date", WebKit rejects and shows "Couldn't check for an update". So the error state
    // was scanned by exactly one lane, and when it finally was, it turned out to be BLACK TEXT ON
    // THE DARK GLASS PANEL at 2.15:1 — unreadable precisely when something has gone wrong.
    //
    // A state a test can only reach by luck is a state nothing covers. Force all three.
    for (const [cls, text] of [
        ['lightbox-status',                'Couldn’t check for an update'],
        ['lightbox-status up-to-date',     '✓ Up to date'],
        ['lightbox-status needs-update',   '↻ Update ready — it will apply next time you reopen the app'],
    ]) {
        test(`About lightbox — update status "${cls}" is readable on the panel`, async ({ page }) => {
            await seedMember(page);
            await page.goto('/');
            await expect(page.locator('.calendar-day').first()).toBeVisible();
            await page.locator('.title-icon').first().click();
            await expect(page.locator('#iconLightbox')).toBeVisible();
            // After refreshUpdateStatus has settled, so this wins rather than racing it.
            await expect(page.locator('#lightboxUpdateStatus')).not.toBeEmpty();
            await page.evaluate(([c, t]) => {
                const el = /** @type {HTMLElement} */ (document.getElementById('lightboxUpdateStatus'));
                el.className = c;
                el.textContent = t;
            }, [cls, text]);
            const v = await scan(page, { exclude: ['.other-month'] });
            expect(v.length, report(v)).toBe(0);
        });
    }

    test('one-time notice open (calendar) — the state the other scans used to sample by accident', async ({ page }, info) => {
        // A notice is the app's only overlay that opens on a TIMER rather than on a tap, which is
        // what made it a race for everything else and why it needs its own scan: dark glass over a
        // translucent card, every text colour an rgba white, so contrast here is decided by what is
        // composited BEHIND it — the one arrangement in the app where a scan of some other page
        // proves nothing at all.
        //
        // THE SUBJECT HAS MOVED FOUR TIMES, and the coverage is what matters rather than which notice
        // carries it: `sign-in-2026`, then `backpay-2026` (v23.23), then `al-booking-2026` (v23.31),
        // and at v24.91, when the leave reminder was retired early, `install-app-2026`. Same
        // `.notice-lb-content` shell, same rgba-white text over the same glass — and the one badge no
        // other notice wears, the neutral General chip with no section colour. Three consequences:
        //   · Its audience is `'members'`, so this needs a NAMED identity (a session AND a restored
        //     Firebase user) — the file's default, re-seeded here with the calendar picked.
        //   · It is offered only on a touch screen, so the desktop project has nothing to open. The
        //     timetable and Year to Date notices below are scanned on both.
        //   · It runs 90 days from its 22 Oct 2026 posting, so the clock is pinned inside that life.
        //     Move this to the next notice when it is deleted rather than deleting the scan.
        //
        // The re-enable is registered AFTER the seeders, which set the same key themselves: init
        // scripts run in registration order and last write wins. Putting it first is how this test
        // silently reverts to scanning a notice that never opens.
        test.skip(!isTouchProject(info), 'the install notice is offered only on a touch screen');
        await page.clock.setFixedTime(new Date('2026-10-22T09:00:00Z'));   // its posting day
        await seedSession(page, 'G. Miller');
        await seedMemberSession(page, 'G. Miller');
        await seedMember(page);
        await clearNoticeFlags(page, ['myb_notice_install_app_2026_done']);
        await page.goto('/');
        await expect(page.locator('.calendar-day').first()).toBeVisible();
        await expect(page.locator('#installNoticeLb')).toHaveClass(/\bopen\b/, { timeout: 15_000 });
        // The fade is waited out by scan() itself, which lets running CSS transitions finish before it
        // measures — a 600ms sleep here stood in for that (test audit, 7 Nov 2026).
        const v = await scan(page, { exclude: ['.other-month'] });
        expect(v.length, report(v)).toBe(0);
    });

    test('the timetable notice open (calendar) — in its final week (v24.96; up from 16 November since v26.21)', async ({ page }) => {
        // THE TRAINS BADGE'S SCAN TOO since the October timetable notice was retired (22 Nov 2026): its
        // raspberry pill under white type is this notice's as well, so the pairing is still scanned here.
        // (The Year to Date notice's green Pay badge went with that notice, unscanned on any page now —
        // the Pay page's own notices are suppressed in this suite.)
        // NEVER SCANNED until the test audit (7 Nov 2026 — UI-23): `timetable-soon-2026` was then the
        // one notice with a START date, still to open on the real clock, and nothing here pinned a clock
        // inside its life. Members only, 16 November to 12 December; the clock is pinned to the Monday of
        // its final week. The seeders mark every notice done, so clearing this one's flag alone is the
        // setup — the install notice, still live in December, stays answered and out of the way.
        await page.clock.setFixedTime(new Date('2026-12-07T09:00:00Z'));
        await seedSession(page, 'G. Miller');
        await seedMemberSession(page, 'G. Miller');
        await seedMember(page);
        await clearNoticeFlags(page, ['myb_notice_timetable_soon_2026_done']);
        await page.goto('/');
        await expect(page.locator('.calendar-day').first()).toBeVisible();
        await expect(page.locator('#timetableSoonNoticeLb')).toHaveClass(/\bopen\b/, { timeout: 15_000 });
        const v = await scan(page, { exclude: ['.other-month'] });
        expect(v.length, report(v)).toBe(0);
    });

    test('the New link notice open (calendar) — the New link badge on the glass (v25.61)', async ({ page }) => {
        // The teal New link badge under white type, a pairing no other notice carries (5.19:1 on paper — css-tokens.md;
        // this is where it is measured on the glass). Members the page admits, 4 December to 18:00 on 7 December ("vote
        // now"), and on a phone only after the install notice: the seeders mark that one answered, so clearing this flag
        // alone is the setup, on every project.
        await page.clock.setFixedTime(new Date('2026-12-05T09:00:00Z'));
        await seedSession(page, 'G. Miller');
        await seedMemberSession(page, 'G. Miller');
        await seedMember(page);
        await clearNoticeFlags(page, ['myb_notice_newlink_vote_open_2026_done']);
        await page.goto('/');
        await expect(page.locator('.calendar-day').first()).toBeVisible();
        await expect(page.locator('#newlinkNoticeLb')).toHaveClass(/\bopen\b/, { timeout: 15_000 });
        const v = await scan(page, { exclude: ['.other-month'] });
        expect(v.length, report(v)).toBe(0);
    });

    test('the Team View notice open (calendar) — the gold Calendar badge on the glass (owner, 27 Nov 2026)', async ({ page }) => {
        // The one live notice wearing the Calendar's own gold badge, and the one whose button acts on this page. Members
        // on the roster, from 27 November, last in the queue: the seeders mark every notice before it answered, so
        // clearing this flag alone is the setup, on every project.
        await page.clock.setFixedTime(new Date('2026-11-27T09:00:00Z'));
        await seedSession(page, 'G. Miller');
        await seedMemberSession(page, 'G. Miller');
        await seedMember(page);
        await clearNoticeFlags(page, ['myb_notice_team_view_2026_done']);
        await page.goto('/');
        await expect(page.locator('.calendar-day').first()).toBeVisible();
        await expect(page.locator('#teamNoticeLb')).toHaveClass(/\bopen\b/, { timeout: 15_000 });
        const v = await scan(page, { exclude: ['.other-month'] });
        expect(v.length, report(v)).toBe(0);
    });

    test('the Links Selector notice open (calendar) — the sky-blue Links Selector badge on the glass (owner, 28 Nov 2026)', async ({ page }) => {
        // The Links Selector pill's sky blue under white type, a pairing no other notice carries. Whoever the page admits,
        // 28 November to 11 December, last in the queue: the seeders mark every notice before it answered, so clearing
        // this flag alone is the setup, on every project.
        await page.clock.setFixedTime(new Date('2026-11-30T09:00:00Z'));
        await seedSession(page, 'G. Miller');
        await seedMemberSession(page, 'G. Miller');
        await seedMember(page);
        await clearNoticeFlags(page, ['myb_notice_links_selector_2026_done']);
        await page.goto('/');
        await expect(page.locator('.calendar-day').first()).toBeVisible();
        await expect(page.locator('#selectorNoticeLb')).toHaveClass(/\bopen\b/, { timeout: 15_000 });
        const v = await scan(page, { exclude: ['.other-month'] });
        expect(v.length, report(v)).toBe(0);
    });

    test('the history notice open (calendar) — the sepia History badge, a photo, its credit and a link in its prose (owner, 2 Dec 2026)', async ({ page }) => {
        // The first notice with a section of no page (📜 History, sepia under white type), a photo with alt text, a credit
        // line of small links and a quiet link in its prose. Every member, 2 – 31 December, last in the queue: the seeders
        // mark every notice before it answered, so clearing this flag alone is the setup, on every project.
        await page.clock.setFixedTime(new Date('2026-12-03T09:00:00Z'));
        await seedSession(page, 'G. Miller');
        await seedMemberSession(page, 'G. Miller');
        await seedMember(page);
        await clearNoticeFlags(page, ['myb_notice_balcombe_street_2026_done']);
        await page.goto('/');
        await expect(page.locator('.calendar-day').first()).toBeVisible();
        await expect(page.locator('#historyNoticeLb')).toHaveClass(/\bopen\b/, { timeout: 15_000 });
        const v = await scan(page, { exclude: ['.other-month'] });
        expect(v.length, report(v)).toBe(0);
    });

    test('a notice photo shown whole, and App Notices with "Read in full" (calendar) — the photo button, the viewer and the gold buttons (owner, 4 Dec 2026)', async ({ page }) => {
        // The photo is a button holding an image (its name: words for a screen reader, then the photo's alt); the viewer
        // is a dialog of a photo and a credit of links on the dimmed ground; App Notices gains a gold button per card.
        await page.clock.setFixedTime(new Date('2026-12-05T09:00:00Z'));
        await seedSession(page, 'G. Miller');
        await seedMemberSession(page, 'G. Miller');
        await seedMember(page);
        await clearNoticeFlags(page, ['myb_notice_great_central_2026_done']);
        await page.goto('/');
        await expect(page.locator('.calendar-day').first()).toBeVisible();
        await expect(page.locator('#greatCentralNoticeLb')).toHaveClass(/\bopen\b/, { timeout: 15_000 });
        let v = await scan(page, { exclude: ['.other-month'] });
        expect(v.length, report(v)).toBe(0);
        await page.locator('#greatCentralNoticeContent .notice-photo-open').click();
        await expect(page.locator('#photoViewerLb')).toHaveClass(/\bopen\b/);
        v = await scan(page, { exclude: ['.other-month'] });
        expect(v.length, report(v)).toBe(0);
        await page.keyboard.press('Escape');
        await page.keyboard.press('Escape');
        await expect(page.locator('#greatCentralNoticeLb')).not.toHaveClass(/\bopen\b/);
        await page.locator('#navMenuBtn').click();
        await page.locator('.nav-panel-link--notices').first().click();
        await expect(page.locator('#navNoticesList .notices-item-more').first()).toBeVisible();
        v = await scan(page, { exclude: ['.other-month'] });
        expect(v.length, report(v)).toBe(0);
    });

    test('the Holiday Pay Premium notice open (pay) — the Pay page\'s own notice, on its own page (v26.22)', async ({ page }) => {
        // Every Pay page notice is suppressed in this suite, so none had been scanned on the page it opens
        // over: the green Pay badge was measured on the Calendar's glass (the Year to Date scan above), never
        // over the calculator. Members with a 2025/26 payslip, 16 November to 8 January, the load after the
        // Year to Date notice: the seeders mark both answered, so clearing this flag alone is the setup.
        await page.clock.setFixedTime(new Date('2026-11-20T09:00:00Z'));
        await seedSession(page);
        await page.addInitScript(() => {
            localStorage.setItem('myb_pc_ns_migrated', '1');
            localStorage.removeItem('myb_pc_hpp_notice_2526_shown');
        });
        await page.goto('/paycalc.html');
        await expect(page.locator('#noticeHppLightbox.visible')).toBeVisible({ timeout: 15_000 });
        const v = await scan(page);
        expect(v.length, report(v)).toBe(0);
    });

    // The install strip carries the app's only text colours composited over a TRANSLUCENT white
    // overlay on the navy canvas — `--on-navy-raised` under an rgba white body and a fainter rgba
    // white steps line. Contrast there is decided by what is behind it, so no other page's scan
    // proves anything about it, and it is `display:none` in every other state this file visits.
    // Both variants get a scan: the button branch and the instruction branch are different markup.
    for (const [name, ios] of /** @type {Array<[string, boolean]>} */ ([['button', false], ['instructions', true]])) {
        test(`install strip, ${name} variant (calendar)`, async ({ page }) => {
            await page.setViewportSize({ width: 390, height: 800 });   // mobile-only by design
            // A NAMED session with its calendar picked — the strip is offered to a member on their
            // own phone, so the scan must reach the state it is drawn in.
            await seedMemberSession(page);
            if (ios) await page.addInitScript(() => {
                Object.defineProperty(navigator, 'userAgent', { get: () =>
                    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 '
                    + '(KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1' });
            });
            await page.goto('/');
            await expect(page.locator('.calendar-day').first()).toBeVisible();
            if (!ios) await page.evaluate(() => {
                const e = new Event('beforeinstallprompt');
                /** @type {any} */ (e).prompt = () => Promise.resolve();
                window.dispatchEvent(e);
            });
            await expect(page.locator('#installPrompt')).toBeVisible({ timeout: 15_000 });
            const v = await scan(page, { exclude: ['.other-month'] });
            expect(v.length, report(v)).toBe(0);
        });
    }

    // Static guide pages — no auth, no async state.
    for (const guide of GUIDE_PAGES.map(p => p.file)) {   // scripts/app-pages.mjs (v24.52)
        test(`guide (${guide})`, async ({ page }) => {
            await page.goto(`/${guide}`);
            await expect(page.locator('h1').first()).toBeVisible();
            const v = await scan(page);
            expect(v.length, report(v)).toBe(0);
        });
    }
});

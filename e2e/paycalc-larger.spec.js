// @ts-check
/**
 * paycalc-larger.spec.js — THE PAY PAGE AT 1.5× AND 2× TEXT (Pay Calculator evolution plan, Release 10).
 *
 * Releases 1–9 put new pieces on the Pay page, and each was drawn and photographed at the normal size. At Android's larger
 * text (`scaleText`, the repo's pattern: every element's own size × k) four of them broke without running off the
 * screen, so `tooWide` and `clippedText` passed them all (measured 19 Dec 2026, before the fixes):
 *   · an emoji outgrew the fixed box it sits in and ran into its words — every card head's 28px tile, the "Coming up"
 *     rows' 22px column, the calendar rows' 20px one;
 *   · the welcome's 7em name column left each value a word a line (a container query in `em` now stacks it);
 *   · a "≈" stood on one line and its £ on the next in "This tax year so far";
 *   · a premium source's "≈ £313.69" squeezed its words to a word a line (the row wraps now);
 *   · the £ of every money box ran into the figure (its room is in em now);
 * and at 2× on a 320px phone "Holiday Pay Premium ›" ran 6px off the screen.
 * Each is asserted here as the reader sees it, at 375 on a phone and at 1366 and 1440 on a computer, in two states that
 * between them show every new piece: a first visit with everything open and filled (the welcome, the check and its
 * verdict, both lumps' cards, Year to Date's two jobs, "Coming up", the year so far), and a returning member whose
 * calendar figures are shown but not saved (the dashed boxes, the fourth calendar-row state, the save line).
 * Plus, for every piece: the page never scrolls sideways, nothing crosses the screen's edge, no words are cut.
 */
import { test, expect } from './fixtures.js';
import { collectFatalErrors, isTouchProject, scaleText, clippedText } from './helpers.js';
import { openInvented, savedPayslips, walkCheck } from './paycalc-helpers.js';
import { STATES } from './satin-states.js';

/** 19 Dec 2026, the day after the 18 Dec payday: that payslip is in hand, the premium is coming, back pay was paid. */
const CLOCK = '2026-12-19T09:00:00Z', PAYDAY = '2026-12-18';
/** 2025/26 (p37–p49) and 2026/27 to July (p50–p54) saved: a premium estimate, and back pay worked out. */
const SEED = { ...savedPayslips(37, 49), ...savedPayslips(50, 54) };

/** @param {import('@playwright/test').Page} page @param {{ width: number, height: number }} size */
async function openFilled(page, size) {
    await openInvented(page, { name: 'L. Largeexample', clock: CLOCK, payday: PAYDAY, size, setup: false, seed: SEED });
    await walkCheck(page, 'DDD =2400');
    for (const t of ['#hppCardToggle', '#backPayCardToggle', '#payslipCardToggle']) await page.locator(t).click();
    await page.locator('#ytdPay').fill('20000');
    await page.locator('#ytdTax').fill('2500');
    await page.locator('#ytdTax').blur();
    await page.locator('#bpModeManual').check();
    await page.locator('#bpManualAmt').fill('402.75');
    await page.locator('#bpManualAmt').blur();
    // The premises, by name: each new piece this state is for is on the page.
    for (const sel of ['#setupDefaults', '.pck-line--now', '.pck-pair .btn-action', '#lumpsComing .coming-row', '#ytdYearSoFar .yearso-row',
        '#hppCardBody .hpp-mode-opt', '#bpLedger', '#ytdPremiumLink', '.period-pick-label'])
        await expect(page.locator(sel).first(), `premise: ${sel} is on screen`).toBeVisible();
}

/** @param {import('@playwright/test').Page} page @param {{ width: number, height: number }} size */
async function openUnsaved(page, size) {
    await openInvented(page, { name: 'L. Largeexample', clock: CLOCK, payday: PAYDAY, size, seed: SEED });
    for (const sel of ['.hhmm-field input.roster-unsaved', '.roster-row--unsaved', '.roster-row-unsaved', '#lumpsComing .coming-row'])
        await expect(page.locator(sel).first(), `premise: ${sel} is on screen`).toBeVisible();
}

/** Scale the text, let the layout settle, and read what a reader would see go wrong. @param {import('@playwright/test').Page} page @param {number} k */
async function readAtScale(page, k) {
    await scaleText(page, k);
    await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
    return page.evaluate(() => {
        const vw = document.documentElement.clientWidth;
        const shown = (/** @type {Element} */ e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
        /** The ink of an element's words (or emoji): its text's line boxes. @param {Element} e */
        const ink = (e) => { const r = document.createRange(); r.selectNodeContents(e); return [...r.getClientRects()].filter(x => x.width > 0); };
        const name = (/** @type {Element} */ e) => `${e.tagName}${e.id ? '#' + e.id : ''}.${String(e.className).split(' ')[0]} "${(e.textContent ?? '').trim().slice(0, 24)}"`;
        /** @type {string[]} */ const crowded = [];
        // AN EMOJI IN A FIXED BOX: its ink stays inside the box, and the box ends before the words on its line begin.
        /** @type {Array<[string, string]>} */
        const pairs = [['.content-card .card-header h2 > span[aria-hidden="true"]', ''], ['#lumpsComing .coming-ico', '.coming-title'],
            ['.roster-row-icon', '.roster-row-label']];
        for (const [iconSel, wordsSel] of pairs) {
            for (const icon of [...document.querySelectorAll(iconSel)].filter(shown)) {
                const box = icon.getBoundingClientRect();
                for (const g of ink(icon)) if (g.left < box.left - 1 || g.right > box.right + 1) crowded.push(`${name(icon)}: its emoji runs out of its box`);
                const words = wordsSel ? icon.parentElement?.querySelector(wordsSel) : icon.parentElement;
                if (!words) continue;
                const after = wordsSel ? ink(words) : (() => {   // the h2's own words, after the tile
                    const r = document.createRange(); r.setStartAfter(icon); r.setEndAfter(/** @type {Node} */ (words.lastChild));
                    return [...r.getClientRects()].filter(x => x.width > 0);
                })();
                const sameLine = after.filter(w => w.top < box.bottom - 2 && w.bottom > box.top + 2);
                for (const w of sameLine) if (w.left < Math.max(box.right, ...ink(icon).map(g => g.right)) + 1) crowded.push(`${name(icon)}: its box touches "${(words.textContent ?? '').trim().slice(0, 20)}"`);
            }
        }
        // A FIGURE KEPT WHOLE: "≈ £1,176.52" on one line.
        for (const v of [...document.querySelectorAll('#ytdYearSoFar .yearso-row .val, #hppCardBody .hpp-mode-amt')].filter(shown)) {
            const lines = new Set(ink(v).map(r => Math.round(r.top)));
            if (lines.size > 1) crowded.push(`${name(v)}: the figure breaks over ${lines.size} lines`);
        }
        // WORDS GIVEN ROOM: a word a line is a column too narrow to read — the welcome's values, a premium source's words.
        for (const w of [...document.querySelectorAll('#setupDefaults .sd-value, #setupDefaults .sd-gloss, #hppCardBody .hpp-mode-text')].filter(shown)) {
            const em = parseFloat(getComputedStyle(w).fontSize);
            if (w.getBoundingClientRect().width < 7.5 * em) crowded.push(`${name(w)}: ${Math.round(w.getBoundingClientRect().width / em * 10) / 10}em wide`);
        }
        // THE £ BEFORE A FIGURE: its ink ends before the box's words begin.
        for (const sym of [...document.querySelectorAll('.pfx > .pfx-sym')].filter(shown)) {
            const input = sym.parentElement?.querySelector('input');
            if (!input || !shown(input) || sym.parentElement?.classList.contains('pfx--adj')) continue;
            const textStart = input.getBoundingClientRect().left + parseFloat(getComputedStyle(input).borderLeftWidth) + parseFloat(getComputedStyle(input).paddingLeft);
            const symRight = Math.max(...ink(sym).map(g => g.right));
            if (symRight > textStart - 2) crowded.push(`${name(input)}: its £ ends at ${Math.round(symRight)}, the figure starts at ${Math.round(textStart)}`);
        }
        return {
            vw, pageWidth: document.documentElement.scrollWidth, crowded,
            wide: [...document.querySelectorAll('main *')].filter(e => shown(e) && e.getBoundingClientRect().right > vw + 0.5).map(name).slice(0, 10),
        };
    });
}

const SIZES = /** @type {const} */ ([[375, 800], [1366, 768], [1440, 900]]);
for (const [width, height] of SIZES) {
    for (const k of [1.5, 2]) {
        for (const [state, open] of /** @type {const} */ ([['filled', openFilled], ['unsaved', openUnsaved]])) {
            test(`paycalc at ${k}× text, ${width}px, ${state}: nothing runs off, nothing cut, no emoji or £ into its words, no word-a-line column`, async ({ page }, info) => {
                test.skip(width > 1000 && isTouchProject(info), 'a computer\'s widths');
                const errors = collectFatalErrors(page);
                await open(page, { width, height });
                const m = await readAtScale(page, k);
                expect(m.pageWidth, 'the page never scrolls sideways').toBeLessThanOrEqual(m.vw);
                expect(m.wide, 'nothing crosses the screen\'s edge').toEqual([]);
                expect(await clippedText(page, 'main'), 'no words cut').toEqual([]);
                expect(m.crowded, 'nothing crowds its words').toEqual([]);
                if (width < 1000) {
                    // The bar: its words and its £ never overlap (paycalc-layout.spec.js holds it at 320 and 360 too).
                    // At the top of a phone's page the take-home is far below, so the bar stands in for it.
                    await page.evaluate(() => window.scrollTo(0, 0));
                    await expect(page.locator('#stickyTotal')).toBeVisible();
                    expect(await page.evaluate(() => {
                        const words = document.createRange();
                        words.selectNodeContents(/** @type {HTMLElement} */ (document.getElementById('stickyLabel')));
                        const a = /** @type {HTMLElement} */ (document.getElementById('stickyAmount')).getBoundingClientRect();
                        return [...words.getClientRects()].filter(r => r.width > 0)
                            .some(r => r.right > a.left + 0.5 && r.left < a.right - 0.5 && r.bottom > a.top + 0.5 && r.top < a.bottom - 0.5);
                    }), 'the bar\'s words run under its £').toBe(false);
                }
                expect(errors, `fatal errors: ${errors.join(', ')}`).toHaveLength(0);
            });
        }
    }
}

test('paycalc at 2× text on a 320px phone: each line of Check Your Payslip keeps its £ clear of its name', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 700 });
    await STATES['pay-check-plain'](page);
    const m = await readAtScale(page, 2);
    expect(m.wide, 'nothing crosses the screen\'s edge').toEqual([]);
    expect(await page.locator('.pck-row').evaluateAll(rows => rows.map(r => {
        const words = document.createRange(); words.selectNodeContents(/** @type {Element} */ (r.querySelector('.pck-mark + span')));
        const a = /** @type {Element} */ (r.querySelector('.pck-amt')).getBoundingClientRect();
        return [...words.getClientRects()].some(w => w.right > a.left && w.bottom > a.top + 1 && w.top < a.bottom - 1) ? r.textContent : '';
    }).filter(Boolean)), '"Payments" ran into its £').toEqual([]);
});

test('paycalc at 2× text on a 320px phone: "For the premium"\'s link wraps inside the screen', async ({ page }) => {
    await openFilled(page, { width: 320, height: 700 });
    const m = await readAtScale(page, 2);
    expect(m.pageWidth, 'the page never scrolls sideways').toBeLessThanOrEqual(m.vw);
    expect(m.wide, 'nothing crosses the screen\'s edge — "Holiday Pay Premium ›" ran 6px past it').toEqual([]);
    expect(await clippedText(page, 'main'), 'no words cut').toEqual([]);
});

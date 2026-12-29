/**
 * guides.spec.js — the guide pages: the FIP guide and the shared guide shell. The tests that span
 * pages, and the shared drawer, dialogs and sheets, are in pages.spec.js.
 */
import { readFileSync } from 'node:fs';
import { test, expect, withInventedMember } from './fixtures.js';
import { collectFatalErrors, isTouchProject, openGuideLink, paintedColour, paintedContrast, scaleText, seedMemberSession, seedSession } from './helpers.js';
import { GUIDE_PAGES, cardGuides } from '../scripts/app-pages.mjs';
import { RAIL_MIN_WIDTH } from '../page-shell.js';
import { hoverFaults, still } from './hover-faults.js';
import { deadSpace } from './satin-space.js';

// ── FIP GUIDE (fip-guide.html) — jump-to-open + malformed-hash safety ──────────────

test('fip: a country jump-link opens that country section (C1)', async ({ page }) => {
    const errors = collectFatalErrors(page);
    await page.goto('/fip-guide.html#country-fr');   // deep-link straight to France
    // fip-guide.js opens the target <details> on load; without it the row stays collapsed.
    await expect(page.locator('#country-fr')).toHaveAttribute('open', '');
    // And an in-page jump (hashchange) opens another one.
    await page.locator('.country-jump a[href="#country-be"]').click();
    await expect(page.locator('#country-be')).toHaveAttribute('open', '');
    expect(errors, `fatal errors: ${errors.join('; ')}`).toEqual([]);
});

// ── A DEEP LINK LANDS CLEAR OF THE STICKY STACK (whole-app review, 10 Nov 2026) ────────────────
// Every drawer search result is a deep link into a guide. The browser lands the fragment with the
// stylesheets' fallback scroll-margin — shorter than the real header + chip bar on a phone — and
// stops re-applying it after load. The scripts measure the real stack only on `document.fonts.ready`
// and the header's ResizeObserver, and on a phone serving from its cache the load finishes first: a
// result opened with its heading under the chip bar (up to 48px at 375px).
// On a fast local server that order is a RACE the old code mostly won, so these tests FORCE the
// phone's order: an init script holds both measurement triggers until the test releases them, after
// `load`. The page's own code is untouched; only WHEN the platform answers it changes.
/** @param {import('@playwright/test').Page} page */
async function holdGuideMeasurement(page) {
    await page.addInitScript(() => {
        /** @type {() => void} */
        let release = () => {};
        const released = new Promise(resolve => { release = () => resolve(undefined); });
        /** @type {any} */ (window).__releaseGuideMeasurement = () => release();
        const RealObserver = window.ResizeObserver;
        window.ResizeObserver = class extends RealObserver {
            /** @param {ResizeObserverCallback} callback */
            constructor(callback) {
                super((entries, observer) => { released.then(() => callback(entries, observer)); });
            }
        };
        // `ready` is an accessor on the FontFaceSet prototype, an interface Chromium does not expose
        // by name — so walk to it from the instance rather than naming it.
        /** @type {PropertyDescriptor|undefined} */
        let ready;
        for (let proto = Object.getPrototypeOf(document.fonts); proto && !ready; proto = Object.getPrototypeOf(proto)) {
            ready = Object.getOwnPropertyDescriptor(proto, 'ready');
        }
        const realReady = /** @type {PropertyDescriptor} */ (ready);
        Object.defineProperty(document.fonts, 'ready', {
            configurable: true,
            get() { return released.then(() => realReady.get?.call(document.fonts)); },
        });
    });
}
/** Two frames and a beat: let a measurement, and any scroll it starts, finish. @param {import('@playwright/test').Page} page */
async function settleFrames(page) {
    await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 200)))));
}
/**
 * Tap a chip and wait for its jump to END — never a set time (17 Nov 2026): CI's Safari engine outlasted the
 * 1.8 s these tests used to sleep. The page judges a jump at scrollend (guide-chips.js), and its own listener
 * was added at load, so it has run by the time this one resolves. `between` runs after the tap and before the
 * wait — an interruption. Resolves 'scrollend', or says none came in 10 s; callers assert it.
 * @param {import('@playwright/test').Page} page @param {import('@playwright/test').Locator} chip
 * @param {() => Promise<unknown>} [between]
 */
async function jumpTo(page, chip, between) {
    await page.evaluate(() => {
        /** @type {any} */ (window).__jumpEnded = new Promise(done => {
            addEventListener('scrollend', () => done('scrollend'), { once: true });
            setTimeout(() => done('no scrollend in 10 s'), 10000);
        });
    });
    await chip.click();
    if (between) await between();
    return page.evaluate(() => /** @type {any} */ (window).__jumpEnded);
}
/** Open a guide at a fragment with its measurement held, and wait for the browser's own landing. */
async function landHeld(/** @type {import('@playwright/test').Page} */ page, /** @type {string} */ url) {
    await page.goto(url);   // resolves on `load` — after which the browser no longer re-lands the fragment
    await page.waitForFunction(() => document.fonts.status === 'loaded');
    await settleFrames(page);
}
/**
 * Move the page 30px as its reader would, with a gesture the landing ends on: a wheel at a desk, a touch on a
 * phone, where a reader has no wheel (and mobile WebKit has no `mouse.wheel` at all). The touch lands on the
 * header's title, which has nothing to activate; the scroll that follows is the distance it moved the page.
 * @param {import('@playwright/test').Page} page @param {import('@playwright/test').TestInfo} info
 */
async function nudgeAsReader(page, info, by = 30) {
    if (isTouchProject(info)) {
        const title = /** @type {{ x: number, y: number, width: number, height: number }} */ (
            await page.locator('.page-header .sp-gbrand').boundingBox());   // the masthead's name: inert, as the title was
        await page.touchscreen.tap(title.x + title.width / 2, title.y + title.height / 2);
        await page.evaluate((px) => window.scrollBy(0, px), by);
    } else {
        await page.mouse.move(180, 500);
        await page.mouse.wheel(0, by);
    }
}
/** How far below the sticky stack a landed target may start: its margin's few pixels, with room for a rounding. */
const LANDED_WITHIN = 60;
/** @param {import('@playwright/test').Page} page @param {string} id */
function landing(page, id) {
    return page.evaluate((target) => ({
        top: Math.round(document.getElementById(target)?.getBoundingClientRect().top ?? -1),
        barBottom: Math.round(document.querySelector('.chip-bar')?.getBoundingClientRect().bottom ?? -1),
    }), id);
}

for (const [guide, id] of /** @type {Array<[string, string]>} */ ([
    ['rangers-guide', 'rr-thames'],
    ['railcard-guide', 'rc-senior'],
    ['fip-guide', 'booking-table'],           // not a section label or a country card
    ['fip-guide', 'ferry-stena-irish-sea'],   // nor this
    ['staff-guide', 'sg-change-a-shift'],     // the document guides, since their chip bars (v25.80)
    ['paycalc-guide', 'pg-holiday-pay-premium-hpp'],
])) {
    test(`guides: a deep link to ${guide}#${id} lands below the header and chip bar`, async ({ page }) => {
        await page.setViewportSize({ width: 375, height: 740 });
        await holdGuideMeasurement(page);
        await landHeld(page, `/${guide}.html#${id}`);
        await page.evaluate(() => /** @type {any} */ (window).__releaseGuideMeasurement());
        await settleFrames(page);
        const geo = await landing(page, id);
        expect(geo.barBottom, 'the chip bar is where this test looks for it').toBeGreaterThan(0);
        expect(geo.top, `#${id} starts under the sticky stack (top ${geo.top}px, chip bar ends ${geo.barBottom}px)`)
            .toBeGreaterThanOrEqual(geo.barBottom);
        // …and it LANDED: a link that never left the top of the page has its target below the stack too.
        expect(geo.top, `#${id} is not near the top of the screen: the link did not land`).toBeLessThan(geo.barBottom + LANDED_WITHIN);
    });
}

// The re-landing is for a page still LANDING: a reader who has moved the page is left there, and so is
// a reload, which restores the reader's own position. The nudge is small on purpose — the target stays
// inside the band where a re-land would act, so only the two guards stand between the reader and a jump.
test('guides: a deep link does not pull back a reader who has moved, or a reload', async ({ page }, info) => {
    await page.setViewportSize({ width: 375, height: 740 });
    await holdGuideMeasurement(page);
    await landHeld(page, '/railcard-guide.html#rc-senior');
    await nudgeAsReader(page, info);
    await settleFrames(page);
    const moved = await page.evaluate(() => Math.round(window.scrollY));
    const { top, barBottom } = await landing(page, 'rc-senior');
    expect(top, 'the nudge leaves the card inside the band a re-land would act on').toBeLessThan(barBottom);
    await page.evaluate(() => /** @type {any} */ (window).__releaseGuideMeasurement());
    await settleFrames(page);
    expect(await page.evaluate(() => Math.round(window.scrollY)), 'the measurement moved a reader who had scrolled').toBe(moved);

    await page.reload();
    await page.waitForFunction(() => document.fonts.status === 'loaded');
    await settleFrames(page);
    const restored = await page.evaluate(() => Math.round(window.scrollY));
    await page.evaluate(() => /** @type {any} */ (window).__releaseGuideMeasurement());
    await settleFrames(page);
    expect(await page.evaluate(() => Math.round(window.scrollY)), 'the measurement moved a reloaded page off its restored position').toBe(restored);
});

// A scroll that comes with no touch, click, wheel or key — a screen reader moving through the page,
// a drag on the scrollbar — ends nothing, so what leaves it alone is that the target is no longer
// under the sticky stack.
test('guides: a deep link leaves alone a page scrolled away without a touch or a key', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 740 });
    await holdGuideMeasurement(page);
    await landHeld(page, '/rangers-guide.html#rr-thames');
    await page.evaluate(() => window.scrollBy(0, 400));
    await settleFrames(page);
    const moved = await page.evaluate(() => Math.round(window.scrollY));
    await page.evaluate(() => /** @type {any} */ (window).__releaseGuideMeasurement());
    await settleFrames(page);
    expect(await page.evaluate(() => Math.round(window.scrollY)), 'the measurement pulled the page back to the fragment').toBe(moved);
});

// ── …AND WITH THE TEXT LARGER, ON THE TWO DOCUMENT GUIDES (whole-app fix, 10 Nov 2026) ────────────────────
// No stylesheet knows the sticky stack's height: with the phone's text one step up the title wraps, and a
// search result opened its heading under the header — 25px at 375px, 60px at 1.3×. The text is scaled as
// Android scales it (every used size multiplied, each read before any is written) at DOMContentLoaded, so
// it is in place before the browser lands; the measurement is held until after `load`, as above. These
// guides carry a chip bar under the header (guide-chips.js measures both), so a landing clears the whole stack.
/** @param {import('@playwright/test').Page} page @param {number} k */
async function scaleTextBeforeLanding(page, k) {
    await page.addInitScript((mult) => document.addEventListener('DOMContentLoaded', () => {
        const els = /** @type {HTMLElement[]} */ ([...document.querySelectorAll('*')]);
        const px = els.map(el => parseFloat(getComputedStyle(el).fontSize));
        els.forEach((el, i) => { if (px[i]) el.style.fontSize = `${px[i] * mult}px`; });
    }), k);
}
/**
 * Where a target sits against the bottom of the sticky stack — the header or the chip bar, whichever ends
 * lower: until the measurement arrives the bar sits at the stylesheet's guess, partly under the header.
 * @param {import('@playwright/test').Page} page @param {string} id
 */
function underStack(page, id) {
    return page.evaluate((target) => {
        const top = /** @type {HTMLElement} */ (document.getElementById(target)).getBoundingClientRect().top;
        const hdr = /** @type {HTMLElement} */ (document.querySelector('.page-header')).getBoundingClientRect().bottom;
        const bar = /** @type {HTMLElement} */ (document.querySelector('.chip-bar')).getBoundingClientRect().bottom;
        return { top: Math.round(top), stack: Math.round(Math.max(hdr, bar)), hdr: Math.round(hdr) };
    }, id);
}

// THE WIDTHS ARE WHERE THE TITLE USED TO WRAP at one text step up (360px and 375px). The header now holds only
// the masthead, with the title in the door (`.sp-gdoor`), so these are simply narrow widths; the measurement
// follows whatever height the header and bar stack reach.
const STAFF_GUIDE_ONE_STEP_UP = 360;
for (const [guide, id, k, width] of /** @type {Array<[string, string, number, number]>} */ ([
    ['staff-guide', 'sg-change-a-shift', 1.15, STAFF_GUIDE_ONE_STEP_UP],
    ['paycalc-guide', 'pg-holiday-pay-premium-hpp', 1.15, 375],
    ['staff-guide', 'sg-sundays', 1.3, 375],
])) {
    test(`guides: a deep link to ${guide}#${id} lands below the header with the text at ${k}×`, async ({ page }) => {
        await page.setViewportSize({ width, height: 740 });
        await holdGuideMeasurement(page);
        await scaleTextBeforeLanding(page, k);
        await landHeld(page, `/${guide}.html#${id}`);
        const landed = await underStack(page, id);
        expect(landed.top, 'premise: the browser\'s own landing, on the stylesheet\'s fallback, is under the sticky stack').toBeLessThan(landed.stack);
        await page.evaluate(() => /** @type {any} */ (window).__releaseGuideMeasurement());
        await settleFrames(page);
        const geo = await underStack(page, id);
        expect(geo.top, `#${id} starts under the header and chip bar (top ${geo.top}px, the stack ends ${geo.stack}px)`).toBeGreaterThanOrEqual(geo.stack);
        // …and an in-page jump made later keeps the same clearance: it is the measured margin that holds it.
        await page.evaluate(() => { location.hash = ''; window.scrollTo(0, 0); });
        await settleFrames(page);   // Chromium goes to the top a frame later: asked at once, that could undo the jump (3 in 225)
        await page.evaluate((t) => { location.hash = t; }, id);
        await settleFrames(page);
        const jumped = await underStack(page, id);
        expect(jumped.top, 'an in-page jump lands under the header and chip bar').toBeGreaterThanOrEqual(jumped.stack);
        expect(jumped.top, 'premise: the jump landed').toBeLessThan(jumped.stack + LANDED_WITHIN);
    });
}

// The two guards, on the document guides too: a reader who has moved, and a reload, are left where they are.
test('guides: on a document guide a deep link does not pull back a reader who has moved, or a reload', async ({ page }, info) => {
    // At the width where the title wraps by more than a font's difference (STAFF_GUIDE_ONE_STEP_UP): WebKit's
    // reload lands on the fragment again, inside the band only while the header is taller than the 90px fallback.
    await page.setViewportSize({ width: STAFF_GUIDE_ONE_STEP_UP, height: 740 });
    await holdGuideMeasurement(page);
    await scaleTextBeforeLanding(page, 1.15);
    await landHeld(page, '/staff-guide.html#sg-change-a-shift');
    // 60px, deep into the band (Playwright 1.65, 24 Nov 2026): WebKit 27.2 on CI's runner restored the reload near the
    // reader's own position rather than on the fragment, and after a 30px nudge the heading came back 8px BELOW the
    // stack — outside the band, so the premise below failed and the guard went untested. Deeper, either landing is in it.
    await nudgeAsReader(page, info, 60);
    await settleFrames(page);
    const moved = await page.evaluate(() => Math.round(window.scrollY));
    const { top, stack } = await underStack(page, 'sg-change-a-shift');
    expect(top, 'the nudge leaves the heading inside the band a re-land would act on').toBeLessThan(stack);
    expect(top, 'and still on the screen').toBeGreaterThanOrEqual(0);
    await page.evaluate(() => /** @type {any} */ (window).__releaseGuideMeasurement());
    await settleFrames(page);
    expect(await page.evaluate(() => Math.round(window.scrollY)), 'the measurement moved a reader who had scrolled').toBe(moved);

    // A RELOAD WEBKIT RESTORES, not one it re-jumps. WebKit's reload either restores the reader's own position (the
    // heading inside the band, where a re-land WOULD move it) or, about one in five on a container and twice running on
    // CI (11 Dec 2026, on a commit that changed nothing here), jumps to the fragment again — where a re-land leaves the
    // page where it is, so the guard is not tested at all (measured: with the guard removed, those runs passed). So the
    // premise stays strict and the reload is tried again, up to four times, for the case the guard can be tested on.
    let restored = 0;
    let back = { top: 0, stack: 0, hdr: 0 };
    for (let attempt = 0; attempt < 4; attempt++) {
        await page.reload();
        await page.waitForFunction(() => document.fonts.status === 'loaded');
        await settleFrames(page);
        restored = await page.evaluate(() => Math.round(window.scrollY));
        back = await underStack(page, 'sg-change-a-shift');
        if (back.top < back.stack) break;
    }
    expect(back.top, `premise: a reload restored a position inside the band — ${JSON.stringify({ moved, restored, ...back })}`).toBeLessThan(back.stack);
    await page.evaluate(() => /** @type {any} */ (window).__releaseGuideMeasurement());
    await settleFrames(page);
    expect(await page.evaluate(() => Math.round(window.scrollY)), 'the measurement moved a reloaded page off its restored position').toBe(restored);
});

test('guides: on a document guide a deep link leaves alone a page scrolled away without a touch or a key', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 740 });
    await holdGuideMeasurement(page);
    await scaleTextBeforeLanding(page, 1.15);
    await landHeld(page, '/paycalc-guide.html#pg-holiday-pay-premium-hpp');
    await page.evaluate(() => window.scrollBy(0, 400));
    await settleFrames(page);
    const moved = await page.evaluate(() => Math.round(window.scrollY));
    await page.evaluate(() => /** @type {any} */ (window).__releaseGuideMeasurement());
    await settleFrames(page);
    expect(await page.evaluate(() => Math.round(window.scrollY)), 'the measurement pulled the page back to the fragment').toBe(moved);
});

// The landing ENDS once the page has loaded and measured: the header still re-measures afterwards (a font swap, a
// rotation), but that only moves the margins, never the reader.
test('guides: on a document guide, once the page has landed, a later change to the header does not move the reader', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 740 });
    await holdGuideMeasurement(page);
    await scaleTextBeforeLanding(page, 1.15);
    await landHeld(page, '/staff-guide.html#sg-change-a-shift');
    await page.evaluate(() => /** @type {any} */ (window).__releaseGuideMeasurement());
    await settleFrames(page);
    await page.evaluate(() => window.scrollBy(0, 40));   // no touch and no key: the heading goes back under the stack
    await settleFrames(page);
    const { top, stack, hdr } = await underStack(page, 'sg-change-a-shift');
    expect(top, 'premise: the heading is inside the band a re-land would act on').toBeLessThan(stack);
    expect(top, 'and still on the screen').toBeGreaterThanOrEqual(0);
    // The header is in the flow, so growing it moves the page under it, and the browser's scroll anchoring then
    // keeps what is on screen where it was: the reader's view is the heading's place on the screen, not scrollY.
    await page.evaluate(() => { /** @type {HTMLElement} */ (document.querySelector('.page-header')).style.paddingBottom = '24px'; });
    await settleFrames(page);
    const after = await underStack(page, 'sg-change-a-shift');
    expect(after.hdr, 'premise: the header grew').toBeGreaterThan(hdr);
    expect(Math.abs(after.top - top), `a header change after the landing moved the reader (the heading went from ${top}px to ${after.top}px)`).toBeLessThanOrEqual(2);
});

// A margin measured from the HEADER alone is short of the sticky stack by the whole bar. A second script measuring
// the header would be hidden by script order (the chip-bar script writes last) — so every margin WRITTEN is
// recorded, not just the one that ends up on the card.
test('guides: on every guide, every scroll margin written clears the header and the chip bar', async ({ page }) => {
    await page.addInitScript(() => {
        /** @type {number[]} */
        const seen = [];
        /** @type {any} */ (window).__marginsWritten = seen;
        const read = (/** @type {string|null} */ style) => {
            const m = /scroll-margin-top:\s*([\d.]+)px/.exec(style || '');
            if (m) seen.push(parseFloat(m[1]));
        };
        new MutationObserver(records => records.forEach(r => {
            const el = /** @type {HTMLElement} */ (r.target);
            if (!el.id || !el.closest('main')) return;
            read(r.oldValue);
            read(el.getAttribute('style'));
        })).observe(document, { subtree: true, attributes: true, attributeFilter: ['style'], attributeOldValue: true });
    });
    for (const { file: guide } of GUIDE_PAGES) {
        await page.goto(`/${guide}`);
        await page.waitForFunction(() => document.fonts.status === 'loaded');
        await settleFrames(page);
        const m = await page.evaluate(() => ({
            written: /** @type {number[]} */ (/** @type {any} */ (window).__marginsWritten),
            stack: /** @type {HTMLElement} */ (document.querySelector('.page-header')).offsetHeight
                + /** @type {HTMLElement} */ (document.querySelector('.chip-bar')).offsetHeight,
        }));
        expect(m.written.length, `premise: ${guide} measured its stack`).toBeGreaterThan(0);
        expect(Math.min(...m.written), `${guide}: a margin was written that leaves a card under the chip bar (stack ${m.stack}px)`)
            .toBeGreaterThanOrEqual(m.stack);
    }
});

test('fip: a malformed hash does not throw (safeDecode)', async ({ page }) => {
    const errors = collectFatalErrors(page);
    // A lone "%" is an invalid percent-escape — decodeURIComponent would throw uncaught without the guard.
    await page.goto('/fip-guide.html#%');
    // Page still renders (the jump bar exists) and nothing crashed.
    await expect(page.locator('.country-jump')).toBeVisible();
    expect(errors, `fatal errors: ${errors.join('; ')}`).toEqual([]);
});

// Country finder (v17.64): search filters the country cards + A–Z chips; clear + no-match + popular.
test('fip: the country finder filters cards, shows a no-match, and clears', async ({ page }) => {
    const errors = collectFatalErrors(page);
    await page.goto('/fip-guide.html');
    const search = page.locator('#countrySearch');
    await expect(search).toBeVisible();
    // On an empty field the clear ✕ and the count are hidden (regression guard: an author `display`
    // rule can silently override the `hidden` attribute).
    await expect(page.locator('#countryClear')).toBeHidden();
    await expect(page.locator('#countryCount')).toBeHidden();

    await search.fill('spain');
    await expect(page.locator('#country-es')).toBeVisible();
    await expect(page.locator('#country-no')).toBeHidden();
    // Counted from the DOM, never written down: a literal failed on correct behaviour the release the guide
    // grew. CARDS, not countries (whole-app check, Nov 2026): one of them is Lake Constance's ferries.
    const totalCards = await page.locator('[id^="country-"]').count();
    await expect(page.locator('#countryCount')).toContainText(`of ${totalCards} cards`);
    await expect(page.locator('#countryCount')).not.toContainText('countries');
    await expect(page.locator('#countryClear')).toBeVisible();
    // The A–Z chip for a hidden country is hidden too (kept in lockstep with its card).
    await expect(page.locator('.country-jump a[href="#country-no"]')).toBeHidden();

    await search.fill('qwertyzzz');
    await expect(page.locator('#countryNoMatch')).toBeVisible();
    await expect(page.locator('#country-es')).toBeHidden();

    await page.locator('#countryClear').click();
    await expect(page.locator('#country-no')).toBeVisible();
    await expect(page.locator('#countryNoMatch')).toBeHidden();
    await expect(search).toHaveValue('');
    expect(errors, `fatal errors: ${errors.join('; ')}`).toEqual([]);
});

// A query with no WORDS — only punctuation, or an emoji — matches every card, so it is not a filter (Nov 2026).
// It counted as one while the box held anything: the ✕ showed, the count read "Showing 32 of 32 cards", and
// ⤓ PDF printed only the cards and the key rules, for a search that had hidden nothing.
test('fip: a query of only punctuation or an emoji filters nothing, and the PDF prints the whole guide', async ({ page }) => {
    await page.goto('/fip-guide.html');
    await page.evaluate(() => { window.print = () => {}; });
    const search = page.locator('#countrySearch');
    const totalCards = await page.locator('[id^="country-"]').count();
    for (const q of ['-', '/', '&', '🇫🇷']) {
        await search.fill(q);
        await expect(page.locator('[id^="country-"]:visible'), `"${q}": every card still shows`).toHaveCount(totalCards);
        await expect(page.locator('#countryClear'), `"${q}": no ✕ for a search that filtered nothing`).toBeHidden();
        await expect(page.locator('#countryCount'), `"${q}": no "Showing all of all"`).toBeHidden();
        await expect(page.locator('#countryNoMatch'), `"${q}": nor a no-match`).toBeHidden();
        await expect(page.locator('.btn-print'), `"${q}": the PDF names the whole guide`).toHaveAttribute('aria-label', /whole FIP guide/);
        await page.locator('.btn-print').click();
        expect(await page.evaluate(() => document.body.hasAttribute('data-print-filtered')),
            `"${q}": the PDF prints the whole guide, not the cards alone`).toBe(false);
        await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
    }
    // …and a word typed after the punctuation filters as it always did.
    await search.fill('- spain');
    await expect(page.locator('#country-no')).toBeHidden();
    await expect(page.locator('#countryClear')).toBeVisible();
});

// Whole-app review, Oct 2026: the finder only lower-cased, so an operator typed on a UK keyboard
// ("obb" for ÖBB, "krakow" for Kraków) found nothing, and "cie" matched inside "Société".
test('fip: the country finder folds accents and matches the start of a word', async ({ page }) => {
    await page.goto('/fip-guide.html');
    const search = page.locator('#countrySearch');
    await search.fill('obb');
    await expect(page.locator('#country-at')).toBeVisible();
    await expect(page.locator('#countryNoMatch')).toBeHidden();
    await search.fill('cie');
    await expect(page.locator('#country-ie')).toBeVisible();
    await expect(page.locator('#country-ch'), 'no longer found inside "Société"').toBeHidden();
    await search.fill('ÖBB');
    await expect(page.locator('#country-at'), 'the accented spelling still works').toBeVisible();
    // A stroke is part of its letter, so NFKD leaves Ł and ø whole (Nov 2026): these found nothing.
    await search.fill('lodz');
    await expect(page.locator('#country-pl'), '"lodz" finds Łódź').toBeVisible();
    await search.fill('kobenhavn');
    await expect(page.locator('#country-dk'), '"kobenhavn" finds København').toBeVisible();
});

// Whole-app review, Nov 2026: the booking steps say "see Czechia and Slovakia", and typing "Czechia" into
// the finder below answered "No countries or operators match" — the card was titled "Czech Republic". So
// every country the page's own booking table names must find a card TITLED with that name.
// And a miss says what the finder covers: Eurostar and the ferries are sections of their own.
test('fip: the finder finds every country by the name the booking table gives it', async ({ page }) => {
    await page.goto('/fip-guide.html');
    const names = (await page.locator('#booking-table [role="rowheader"]').allTextContents()).map(n => n.trim());
    expect(names.length, 'the booking table is where this test reads the names').toBeGreaterThan(10);
    const search = page.locator('#countrySearch');
    for (const name of names) {
        await search.fill(name);
        const titles = await page.locator('[id^="country-"]:not([hidden]) :is(summary, .not-fip-name)').allTextContents();
        expect(titles.some(t => t.includes(name)),
            `"${name}" finds no card titled with it — the finder shows: ${titles.map(t => t.trim()).join(' | ') || 'nothing'}`).toBe(true);
    }
    // The card keeps the name a reader may still type.
    await search.fill('czech republic');
    await expect(page.locator('#country-cz')).toBeVisible();
    await search.fill('Stena');
    await expect(page.locator('#countryNoMatch')).toContainText('No country card matches');
    await expect(page.locator('#countryNoMatch')).toContainText('Ferries');
});

test('fip: the section chip-bar jumps to a section and marks it current', async ({ page }) => {
    const errors = collectFatalErrors(page);
    await page.goto('/fip-guide.html');
    const chip = page.locator('.chip-bar .chip[data-target="sec-mistakes"]');
    await expect(chip).toBeVisible();
    await chip.click();
    await expect(page.locator('#sec-mistakes')).toBeInViewport();
    await expect(chip).toHaveAttribute('aria-current', 'true');
    const other = page.locator('.chip-bar .chip[data-target="sec-booking"]');
    await other.click();
    await expect(other).toHaveAttribute('aria-current', 'true');
    await expect(chip).not.toHaveAttribute('aria-current', 'true');
    expect(errors, `fatal errors: ${errors.join('; ')}`).toEqual([]);
});

test('fip: scrollspy marks the chip for the section scrolled into view', async ({ page }) => {
    await page.goto('/fip-guide.html');
    // No sleep after each scroll (test audit, 7 Nov 2026 — three 350ms waits): each assertion WAITS
    // for its chip to become current, and every step moves the marker somewhere it was not, so none
    // can pass on the state the scroll before it left behind.
    // A mid-page section scrolled under the sticky stack becomes current.
    await page.evaluate(() => document.getElementById('sec-ferries').scrollIntoView({ block: 'start' }));
    await expect(page.locator('.chip[data-target="sec-ferries"]')).toHaveAttribute('aria-current', 'true');
    // At the very bottom, the last chip (Apply) wins even if its short section never reached the line.
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await expect(page.locator('.chip[data-target="sec-apply"]')).toHaveAttribute('aria-current', 'true');
    // Back at the top, the first chip (Overview) wins (covers the page-intro above section 1).
    await page.evaluate(() => window.scrollTo(0, 0));
    await expect(page.locator('.chip[data-target="sec-need"]')).toHaveAttribute('aria-current', 'true');
});

// Whole-app review, Nov 2026: the Railcard and Rangers bars had drifted from the FIP one above. With Reduce
// Motion on they still animated a scroll of several thousand pixels, and after a jump the chip they marked
// current stayed current wherever the reader went. The scroll's behaviour is read off the call itself: an
// instant and a smooth jump end in the same place, so a test that only looked at the landing could not tell.
for (const [guide, first, last, phone] of /** @type {Array<[string, string, string, boolean?]>} */ ([
    ['railcard-guide', 'rc-start', 'rc-digital'],
    ['rangers-guide', 'rr-quick', 'rr-checks'],
    // The document guides at a phone's width: on their two desktop columns no chip follows the reader (below).
    ['staff-guide', 'sg-getting-started', 'sg-weekly-roster-upload-admins-only', true],
    ['paycalc-guide', 'pg-what-it-does', 'pg-data-privacy', true],
])) {
    test(`${guide}: a chip jump honours Reduce Motion, and the current chip follows the reader`, async ({ page }) => {
        if (phone) await page.setViewportSize({ width: 375, height: 740 });
        await page.addInitScript(() => {
            /** @type {string[]} */
            const calls = [];
            /** @type {any} */ (window).__scrollCalls = calls;
            const real = Element.prototype.scrollIntoView;
            Element.prototype.scrollIntoView = function (/** @type {any} */ arg) {
                calls.push(arg && typeof arg === 'object' ? (arg.behavior ?? 'auto') : 'auto');
                return real.call(this, arg);
            };
        });
        const lastChip = page.locator(`.chip-bar .chip[data-target="${last}"]`);
        const firstChip = page.locator(`.chip-bar .chip[data-target="${first}"]`);
        const lastCall = () => page.evaluate(() => /** @type {any} */ (window).__scrollCalls.at(-1));

        await page.emulateMedia({ reducedMotion: 'reduce' });
        await page.goto(`/${guide}.html`);
        await lastChip.click();
        expect(await lastCall(), 'the jump under Reduce Motion').toBe('auto');
        await expect(lastChip).toHaveAttribute('aria-current', 'true');
        await page.evaluate(() => window.scrollTo(0, 0));
        await expect(firstChip, 'back at the top, the first chip is current again').toHaveAttribute('aria-current', 'true');
        await expect(lastChip).not.toHaveAttribute('aria-current', 'true');

        await page.emulateMedia({ reducedMotion: 'no-preference' });
        await page.reload();
        await lastChip.click();
        expect(await lastCall(), 'the jump with motion allowed').toBe('smooth');
    });
}

// ── THE DOCUMENT GUIDES' BAR (v25.80) ───────────────────────────────────────────────────────────────
// The Staff and Pay Calculator guides set their sections in two columns from 641px, so two sections begin on the
// same line and the scroll position cannot say which is being read. There a chip is current only after a jump to
// it, and only until the reader moves on; at a phone's width the bar follows the reader, as every guide's does.
test('guides: on two columns no chip claims the section, and a chip jumped with holds until the reader moves', async ({ page }, info) => {
    test.skip(isTouchProject(info), 'two desktop columns, scrolled with a wheel');
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/paycalc-guide.html');
    await page.waitForFunction(() => document.fonts.status === 'loaded');
    const current = page.locator('.chip-bar .chip[aria-current]');
    await expect(current, 'two columns: nothing is current before a jump').toHaveCount(0);

    const hpp = page.locator('.chip-bar .chip[data-target="pg-holiday-pay-premium-hpp"]');
    // Lit by the tap itself; then past the smooth scroll and the spy's resumption, which the page does at scrollend.
    expect(await jumpTo(page, hpp, () => expect(hpp, 'the tap lights its chip at once').toHaveAttribute('aria-current', 'true')),
        'premise: the jump ended').toBe('scrollend');
    await expect(hpp, 'once the jump has settled, the chip chosen is still the one lit').toHaveAttribute('aria-current', 'true');
    await expect(current).toHaveCount(1);

    await page.mouse.move(640, 500);
    await page.mouse.wheel(0, 300);
    await expect(current, 'the reader moved on, and the bar claims no section again').toHaveCount(0);

    await page.setViewportSize({ width: 375, height: 740 });
    await expect(current, 'one column: a chip follows the reader').toHaveCount(1);
});

// …but not a jump the reader took back. A finger that stops the smooth scroll halfway leaves the page where the
// reader wants it, and the scroll settling there must not read as the jump arriving. A wheel does not stop
// Chromium's smooth scroll, and a headless finger cannot, so the interruption is one a test can make every time:
// an instant scroll while the jump is in flight, which cancels it as a finger does.
test('guides: a jump the reader interrupts does not hold its chip where the reader stopped', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/paycalc-guide.html');
    await page.waitForFunction(() => document.fonts.status === 'loaded');
    const ended = await jumpTo(page, page.locator('.chip-bar .chip[data-target="pg-pay-rise-back-pay"]'),
        () => page.evaluate(() => new Promise(done => requestAnimationFrame(() => {
            window.scrollTo({ top: 200, behavior: 'instant' });
            done(undefined);
        }))));
    expect(ended, 'premise: the interrupted jump ended').toBe('scrollend');
    const at = await page.evaluate(() => Math.round(/** @type {HTMLElement} */ (document.getElementById('pg-pay-rise-back-pay')).getBoundingClientRect().top));
    expect(at, 'premise: the jump was stopped well short of its section').toBeGreaterThan(400);
    await expect(page.locator('.chip-bar .chip[aria-current]'), 'nothing is claimed where the reader stopped').toHaveCount(0);
});

// A JUMP'S CHIP HOLDS where the page cannot scroll its section up to the line. At the bottom of a page the
// one-column rule lights the LAST chip whatever was chosen, so a reader who tapped "Back pay" saw "Moving your
// data" lit. A tall window makes the near-the-end case on any machine, SIZED FROM THE PAGE: the section's distance
// from the foot, plus the header and bar above it, plus 200px, so the section rests 200px under the bar however
// the text wraps (a fixed 1800px stopped making the case when a note was added below "Back pay").
// …AND THE SHARED SCRIPT JUDGES A JUMP WHEN IT ENDS, NOT WHEN 1.5 s HAVE PASSED (17 Nov 2026). Its 1.5 s timer used
// to judge every jump, so one that outlasted it — CI's Safari engine drew a tall window that slowly — was judged in
// flight, as though the reader had stopped it, and its chip let go. A slow machine cannot be ordered up, so the timer
// is made to fire mid-jump: the page's clock is paused, the chip tapped, and 1.6 s of the page's time passed at once
// while the real scroll is still moving. Where scrollend exists the timer is only a net. Run on a document guide
// and on the FIP guide, which loads its own page script beside guide-chips.js (the slow jump was first seen there).
for (const { file, id, width } of [
    { file: 'paycalc-guide.html', id: 'pg-pay-rise-back-pay', width: 375 },
    { file: 'fip-guide.html', id: 'sec-ferries', width: 1280 },
]) {
    test(`guides: a jump is judged when it ends, not when 1.5 s of the page's time have passed (${file})`, async ({ page }) => {
        await page.clock.install();   // runs with real time until paused below
        await page.setViewportSize({ width, height: 800 });
        await page.goto(`/${file}`);
        await page.waitForFunction(() => document.fonts.status === 'loaded');
        const room = await page.evaluate((sec) => {
            const doc = document.documentElement.scrollHeight;
            const top = /** @type {HTMLElement} */ (document.getElementById(sec)).getBoundingClientRect().top + scrollY;
            return { doc, below: Math.ceil(doc - top),
                bar: Math.round(/** @type {HTMLElement} */ (document.querySelector('.chip-bar')).getBoundingClientRect().bottom) };
        }, id);
        const height = room.below + room.bar + 200;
        expect(height, 'premise: in that window the page still has a long way to scroll').toBeLessThan(room.doc - 1000);
        await page.setViewportSize({ width, height });
        await settleFrames(page);
        const chip = page.locator(`.chip-bar .chip[data-target="${id}"]`);
        const ended = () => page.evaluate(() => /** @type {any} */ (window).__ended);
        // THE JUMP IS REAL, SO A SLOW RUNNER CAN FINISH IT BEFORE THE CLOCK CALL LANDS (iPhone Safari, #2273, 23 Dec 2026): that
        // run has not made the case, so the case is made again from the top. Five goes, then the premise fails as itself.
        let caught = false;
        for (let go = 0; go < 5; go++) {
            await page.evaluate(() => {
                /** @type {any} */ (window).__ended = false;
                addEventListener('scrollend', () => { /** @type {any} */ (window).__ended = true; }, { once: true });
            });
            // Five seconds ahead, not a moment: `pauseAt` only moves forward, and a flowing clock can pass a near target
            // before the call lands ("Cannot fast-forward to the past" — the Pay Clear-all test, 20 Dec 2026).
            await page.clock.pauseAt(await page.evaluate(() => Date.now()) + 5_000);
            await chip.click();
            await page.clock.runFor(1600);   // the old 1.5 s timer would fire here, with the jump still moving
            // READ ONCE, AND KEPT: asked again a moment later the jump had ended, and a case already made failed as not made
            // (iPhone Safari, 29 Dec 2026).
            caught = !await ended();
            if (caught) break;
            await page.clock.resume();
            await page.evaluate(() => window.scrollTo(0, 0));
            await settleFrames(page);
        }
        expect(caught, 'premise: the jump was still moving at 1.6 s of page time').toBe(true);
        await page.clock.resume();
        await expect.poll(ended, { message: 'the jump never ended', timeout: 10_000 }).toBe(true);
        const geo = await page.evaluate((sec) => ({
            bottom: Math.ceil(innerHeight + scrollY) >= document.documentElement.scrollHeight - 2,
            top: Math.round(/** @type {HTMLElement} */ (document.getElementById(sec)).getBoundingClientRect().top),
            bar: Math.round(/** @type {HTMLElement} */ (document.querySelector('.chip-bar')).getBoundingClientRect().bottom),
        }), id);
        expect(geo.bottom, 'premise: the page bottomed out before the section reached the line').toBe(true);
        expect(geo.top, 'premise: and the section is still well below the bar').toBeGreaterThan(geo.bar + 20);
        await expect(chip, 'judged in flight, the chip let go and the last one was lit').toHaveAttribute('aria-current', 'true');
        await expect(page.locator('.chip-bar .chip[aria-current]'), 'one chip, the one chosen').toHaveCount(1);
        // …until the reader moves on: then the bar follows the reader again.
        await page.evaluate(() => window.scrollTo(0, 0));
        await expect(page.locator('.chip-bar .chip').first(), 'moved on: the bar follows the reader again').toHaveAttribute('aria-current', 'true');
    });
}

// THE CHOSEN CHIP IS WHERE YOU ARE, AS SATIN CHOOSES IN A LIST, ON EVERY GUIDE. Gold from v25.83 (owner, 12 Nov 2026);
// Satin keeps gold for "now" alone, so the chip you are at takes a breath of navy, navy words, a navy edge, and bolder
// words, never colour alone (the Satin accessibility pass, 10 Dec 2026). Read off a chip each guide's own script has
// just lit, once its fade has finished, against the shell's tokens resolved on the same page: a rule that LOSES — a
// guide's own `.chip`, the hover — shows here, and would not in a read of the stylesheet. One test per guide in
// GUIDE_PAGES, so a sixth guide is held to it without an edit.
for (const { file } of GUIDE_PAGES) {
    test(`guides: the chosen section chip is a breath of navy with navy words (${file})`, async ({ page }) => {
        await page.goto(`/${file}`);
        await page.waitForFunction(() => document.fonts.status === 'loaded');
        const chip = page.locator('.chip-bar .chip').nth(1);
        await chip.click();
        await expect(chip, 'premise: the tapped chip is the chosen one').toHaveAttribute('aria-current', 'true');
        const c = await chip.evaluate(el => Promise.all(el.getAnimations().map(a => a.finished.catch(() => {}))).then(() => {
            const probe = document.createElement('span');
            probe.style.cssText = 'background: color-mix(in oklab, var(--navy) 9%, white); color: var(--navy); border-top: 1px solid var(--gold)';
            document.body.append(probe);
            const want = getComputedStyle(probe);
            const got = getComputedStyle(el);
            const seen = { fill: got.backgroundColor, ink: got.color, edge: got.boxShadow, weight: got.fontWeight,
                breath: want.backgroundColor, navy: want.color, gold: want.borderTopColor };
            probe.remove();
            return seen;
        }));
        expect(c.navy, 'premise: the shell\'s navy token resolved on this page').not.toBe('rgba(0, 0, 0, 0)');
        expect(c.fill, 'the chosen chip is a breath of navy').toBe(c.breath);
        expect(c.fill, 'never gold, which is "now"').not.toBe(c.gold);
        expect(c.ink, 'with navy words').toBe(c.navy);
        expect(c.edge, 'inside a navy edge').toContain(c.navy);
        expect(c.weight, 'and bolder: never by colour alone').toBe('700');
    });
}

// ONE SECTION HEADING ON ALL FIVE GUIDES (v25.84). There were three looks; now there is one rule in guide-shell.css,
// read off each rendered page here, because a page rule that outranks the shell's would bring a fourth back silently.
// AND THE RULE HAS TO SHOW. The document guides' hairline was declared, solid and 1px for months while drawn in the
// colour of the ground under it, so every check of it passed and nobody saw one. Its contrast with that ground is
// measured here — the ground being the first ancestor with a fill. The floor is "visible at all", not an
// accessibility figure: the rule is decoration (the navy words carry the heading), so WCAG's 3:1 for graphics does
// not apply; the invisible one measured 1.00.
// WHAT IS DRAWN, NOT WHAT IS DECLARED (guides check, 16 Dec 2026). The screen hides the dash and the hairline after
// the words (`display: none` on both) and draws a hairline ABOVE every heading after the first; paper keeps the dash
// and the hairline after. This test read the hidden pseudo-elements' border colours — which `getComputedStyle` still
// returns for a box that is not drawn — and passed "the gold dash before the words" on a screen that drew no dash.
// So it reads `display` first: on screen the top rule, on paper the dash.
test('guides: every guide draws its section headings the same way', async ({ page }) => {
    /** @type {Record<string, unknown>[]} */
    const seen = [];
    for (const media of /** @type {const} */ (['screen', 'print'])) {
        await page.emulateMedia({ media });
        for (const { file } of GUIDE_PAGES) {
            await page.goto(`/${file}`);
            await page.waitForFunction(() => document.fonts.status === 'loaded');
            seen.push(await page.evaluate(([f, m]) => {
                // A heading that is not the first in its parent, outside the navy banner: the one that carries a top rule.
                const h = /** @type {HTMLElement} */ ([...document.querySelectorAll('h2')]
                    .find(el => !el.closest('.guide-header') && el.previousElementSibling));
                const s = getComputedStyle(h), before = getComputedStyle(h, '::before'), after = getComputedStyle(h, '::after');
                /** Hidden, or never made: a dash only paper asks for has no `content` on screen. @param {CSSStyleDeclaration} p */
                const undrawn = p => p.display === 'none' || p.content === 'none';
                const probe = document.createElement('span');
                probe.style.cssText = 'color: var(--navy)';
                document.body.append(probe);
                const navy = getComputedStyle(probe).color;
                probe.remove();
                // THE COLOURS AS PAINTED (test audit, 22 Dec 2026). The contrast was worked out from the NUMBERS in the computed
                // colour, as though they were 0–255 channels. Satin's hairline computes as `oklch(0.931 0 0)` on `oklch(0.98 0.004 250)`:
                // read that way the rule is black and the ground a dark blue, 2.4:1 whatever the two really are — so with the rule set
                // to the ground's own lightness (`oklch(97.9% 0 0)`, 1.00:1 on the page) this test stayed green. The two colours go
                // back as computed, and `paintedContrast` (helpers.js) reads them as drawn. Measured so: 1.16:1 on screen, 1.38:1 on paper.
                /** Has this element a fill of its own? Asked of the computed colour's own alpha, in whichever notation. @param {Element} e */
                const filled = e => { const c = getComputedStyle(e).backgroundColor; return c !== 'transparent' && !/(^rgba\(0, 0, 0, 0\)$)|(\/ 0\)$)/.test(c); };
                let groundEl = /** @type {HTMLElement | null} */ (h);
                while (groundEl && !filled(groundEl)) groundEl = groundEl.parentElement;
                const ground = groundEl ? getComputedStyle(groundEl).backgroundColor : 'rgb(255, 255, 255)';
                // The rule that is DRAWN: on screen the heading's own top border, on paper the hairline after its words.
                const ruleBox = m === 'screen' ? s : after;
                return {
                    media: m, file: f, size: s.fontSize, weight: s.fontWeight, tracking: s.letterSpacing, caps: s.textTransform,
                    navyWords: s.color === navy,
                    dash: undrawn(before) ? 'none' : `${before.borderTopWidth} ${before.borderTopStyle} ${before.borderTopColor === navy ? 'navy' : before.borderTopColor}`,
                    hairlineAfter: undrawn(after) ? 'none' : `${after.borderTopWidth} ${after.borderTopStyle}`,
                    topRule: `${s.borderTopWidth} ${s.borderTopStyle}`,
                    // Not compared across guides: the guides' grounds differ by a shade.
                    ruleColour: ruleBox.borderTopColor, ground,
                };
            }, [file, media]));
        }
    }
    await page.emulateMedia({ media: 'screen' });
    for (const look of seen) {
        const where = `${look.file} (${look.media})`;
        expect(look.navyWords, `${where}: the heading's words are navy`).toBe(true);
        if (look.media === 'screen') {
            expect([look.dash, look.hairlineAfter], `${where}: no dash and no hairline after the words on screen`).toEqual(['none', 'none']);
            expect(look.topRule, `${where}: a hairline above the heading`).toBe('1px solid');
        } else {
            expect(look.dash, `${where}: the navy dash before the words on paper`).toBe('3px solid navy');
            expect(look.hairlineAfter, `${where}: a hairline after them on paper`).toBe('1px solid');
        }
        // As drawn: the rule lies ON its ground, so a see-through rule is mixed with it.
        expect(await paintedContrast(page, [look.ground, look.ruleColour], [look.ground]), `${where}: the rule ${look.ruleColour} shows on the ground it sits on (${look.ground})`)
            .toBeGreaterThan(1.1);
        const { file, ground: _g, ruleColour: _r, ...rest } = look;
        const { file: first, ground: _g0, ruleColour: _r0, ...want } = /** @type {Record<string, unknown>} */ (
            seen.find(x => x.media === look.media));
        // The paper SIZE is each page's own (the document guides print at 10px, the card guides at 11px), so only the
        // drawing is compared on paper.
        if (look.media === 'print') { delete rest.size; delete want.size; delete rest.tracking; delete want.tracking; }
        expect(rest, `${file} draws its headings as ${first} does (${look.media})`).toEqual(want);
    }
});

// THE RANGERS GUIDE IS A DIALECT OF THE RAILCARD ONE (.claude/rules/guide-pages.md): the same stripe, the same tokens,
// the same amber Chiltern note — and since v25.84 the same card and the same note to look at. It drew outlined cards
// with a 5px stripe and 8px corners, and an amber note with no edge, beside the Railcard's shadowed cards and edged notes.
test('guides: the Rangers guide draws its cards and its Chiltern note as the Railcard guide does', async ({ page }) => {
    /** @param {string} file @param {string} card @param {string} note */
    const look = async (file, card, note) => {
        await page.goto(`/${file}`);
        return page.evaluate(([c, n]) => {
            const s = getComputedStyle(/** @type {HTMLElement} */ (document.querySelector(c)));
            const t = getComputedStyle(/** @type {HTMLElement} */ (document.querySelector(n)));
            return {
                card: { corner: s.borderTopLeftRadius, shadow: s.boxShadow, outline: s.borderTopWidth, stripe: s.borderLeftWidth },
                note: { corner: t.borderTopLeftRadius, edge: t.borderLeftWidth, edgeColour: t.borderLeftColor, outline: t.borderTopWidth, fill: t.backgroundColor },
            };
        }, [card, note]);
    };
    // The Railcard's red correction, amber transition and grey unsourced notes are variants of its Chiltern note.
    const railcard = await look('railcard-guide.html', '.rc', '.rc-chiltern:not(.rc-correction):not(.rc-transition):not(.rc-unsourced)');
    const rangers = await look('rangers-guide.html', '.rr-card', '.rr-chiltern:not(.rr-unresolved)');
    expect(railcard.card.shadow, 'premise: the Railcard card is lifted by a shadow').not.toBe('none');
    expect(rangers.card, 'a Rangers card is a Railcard card').toEqual(railcard.card);
    expect(rangers.note, 'a Rangers Chiltern note is a Railcard Chiltern note').toEqual(railcard.note);
});

// NO COLOUR INSIDE A COLOUR (Satin §3.5; owner, 27 Dec 2026, asked to judge the guides on colour too). A card's tint is
// its time rule, and an orange note, a green "✓ checked" or a red badge filled again on it read as a second rule: 19 on
// the Rangers guide, 15 on the Railcard's. On a tint a note is white and keeps its colour in its edge and its first words.
// Every tinted fill's nearest painted ancestor is read; navy and grey are not a colour here (Satin's own quiet box).
test('guides: nothing tinted stands on a tinted card', async ({ page }) => {
    let tinted = 0;
    for (const { file } of GUIDE_PAGES) {
        await page.goto(`/${file}`);
        await page.evaluate(() => { for (const d of document.querySelectorAll('details')) d.open = true; });
        const read = await page.evaluate(() => {
            const cv = /** @type {CanvasRenderingContext2D} */ (document.createElement('canvas').getContext('2d', { willReadFrequently: true }));
            /** @param {Element} e the fill as painted: null for none, else whether it is a colour (its channels apart, and not towards blue) */
            const fill = (e) => {
                cv.clearRect(0, 0, 1, 1); cv.fillStyle = getComputedStyle(e).backgroundColor; cv.fillRect(0, 0, 1, 1);
                const [r, g, b, a] = cv.getImageData(0, 0, 1, 1).data;
                return a < 200 ? null : { hue: Math.max(r, g) - b > 3 || r - g > 3 };
            };
            /** @type {string[]} */ const bad = []; let n = 0;
            for (const e of document.querySelectorAll('main *, .page *')) {
                if (!fill(e)?.hue || !e.checkVisibility()) continue;
                n++;
                let p = e.parentElement; while (p && !fill(p)) p = p.parentElement;
                if (p && fill(p)?.hue) bad.push(`.${e.className} in .${p.className}: "${(e.textContent ?? '').trim().slice(0, 30)}"`);
            }
            return { n, bad };
        });
        tinted += read.n;
        expect.soft(read.bad, `${file}: a tint on a tint`).toEqual([]);
    }
    expect(tinted, 'premise: the tinted cards, boxes and tags were read').toBeGreaterThan(100);
});

// A WHOLE-CARD CONFLICT IS MARKED ON THE CARD, NOT ONLY IN ITS PILL (guides audit, 16 Dec 2026). Satin's card tint painted
// over `.rr-card--conflict`'s red wash, so the Thames 7-Day card carried its conflict only in the pill. The tint keeps
// the time rule (amber, as any card with a morning bar), and the conflict is a separate cue: a 2px ring of its own,
// an outline so that Windows High Contrast keeps it.
test('rangers: a whole-card conflict keeps its time tint and adds a ring of its own', async ({ page }) => {
    await page.goto('/rangers-guide.html');
    /** @param {string} sel */
    const read = (sel) => page.locator(sel).evaluate(e => {
        const s = getComputedStyle(e);
        return { cls: e.className, fill: s.backgroundColor, ring: `${s.outlineStyle} ${s.outlineWidth} ${s.outlineOffset}`, ringColour: s.outlineColor };
    });
    const plain = await read('#rr-heart');
    const conflict = await read('#rr-thames');
    expect(plain.cls, 'premise: the Heart of England card is an ordinary amber card').toMatch(/\brr-amber\b(?![\s\S]*rr-card--)/);
    expect(conflict.cls, 'premise: the Thames 7-Day card is the amber card with a whole-card conflict').toMatch(/\brr-amber\b[\s\S]*\brr-card--conflict\b/);
    expect(conflict.fill, 'the conflict card keeps the time rule\'s tint').toBe(plain.fill);
    expect(conflict.ring, 'the conflict card draws a ring the ordinary card does not').not.toBe(plain.ring);
    expect(conflict.ring, 'the ring is a solid 2px line, inside the card\'s edge').toBe('solid 2px -2px');
    // …AND IT SHOWS (test audit, 22 Dec 2026). The ring is inside the card, so it is drawn ON the card's own fill; with
    // its colour set to that fill, every line above stayed green over a ring nobody could see. It is the mark that says
    // "do not rely on this card", a graphic that carries meaning: WCAG's 3:1 (1.4.11). Measured: 3.28:1.
    const ringOnCard = await paintedContrast(page, [conflict.fill, conflict.ringColour], [conflict.fill]);
    expect(ringOnCard, `the ring against the card it is drawn on is ${ringOnCard.toFixed(2)}:1`).toBeGreaterThanOrEqual(3);
});

// THE FIP GUIDE'S CONTROLS ARE THE APP'S (v25.84). Its country finder was a white box on a 1px hairline; the app's
// field is sunken on a 2px edge with a 12px corner, and fills in white with a soft ring when you are in it
// (css-tokens.md). The chips under it were tinted blue, beside the guide chip in the bar above. And its two "What you
// get" cards sat their emoji in a tinted tile, the app's look before the owner took the tiles away (v25.16).
test('fip: the finder is the app\'s field, the chips under it are the bar\'s, and no tile sits behind an emoji', async ({ page }) => {
    await page.goto('/fip-guide.html');
    await page.waitForFunction(() => document.fonts.status === 'loaded');
    const input = page.locator('.cf-input');
    /** @param {import('@playwright/test').Locator} l */
    const field = l => l.evaluate(el => Promise.all(el.getAnimations().map(a => a.finished.catch(() => {}))).then(() => {
        const s = getComputedStyle(el);
        // What the ring is drawn on: it is OUTSIDE the field, so the first fill behind the field.
        let ground = 'rgb(255, 255, 255)';
        for (let up = el.parentElement; up; up = up.parentElement) {
            const c = getComputedStyle(up).backgroundColor;
            if (c !== 'transparent' && !/(^rgba\(0, 0, 0, 0\)$)|(\/ 0\)$)/.test(c)) { ground = c; break; }
        }
        return { edge: s.borderTopWidth, corner: s.borderTopLeftRadius, fill: s.backgroundColor, ring: s.boxShadow, ground,
            ringColour: (s.boxShadow.match(/^(?:oklab|oklch|rgba?|color)\([^)]*\)/) ?? [ground])[0] };
    }));
    const rest = await field(input);
    expect(rest.edge, 'the app field\'s edge (1.5px, drawn as one on a 1x screen)').toMatch(/^1(\.\d+)?px$/);
    expect(rest.corner, 'the app field\'s 12px corner').toBe('12px');
    expect(rest.fill, 'sunken while you are not in it').not.toBe('rgb(255, 255, 255)');
    await input.focus();
    const inside = await field(input);
    expect(inside.fill, 'white while you are in it').toBe('rgb(255, 255, 255)');
    expect(inside.ring, 'with the soft ring round it').not.toBe('none');
    // …A RING THAT SHOWS (test audit, gaps closed 22 Dec 2026): "not none" passed a ring in the page's own colour. It is a
    // soft one by design — the navy edge is the sharp mark — so it is asked only to be SEEN on the ground round the field.
    // Measured: 1.46:1.
    const ringSeen = await paintedContrast(page, [inside.ground, inside.ringColour], [inside.ground]);
    expect(ringSeen, `the ring (${inside.ringColour}) on the page (${inside.ground}) is ${ringSeen.toFixed(2)}:1`).toBeGreaterThan(1.2);

    const chips = await page.evaluate(async () => {
        // The bar's last chip, which nothing has chosen on the way in — and read once any fade has settled.
        const els = ['.chip-bar .chip:last-child', '.cf-popular a', '.country-jump a:not(.not-fip)']
            .map(sel => /** @type {HTMLElement} */ (document.querySelector(sel)));
        await Promise.all(els.flatMap(el => el.getAnimations().map(a => a.finished.catch(() => {}))));
        // Satin's guide chip: sunken paper inside a hairline, no CSS edge, its 12px corner. A link chip keeps its navy
        // words (a link says so by its colour), so the words are not compared: the chip is.
        const [bar, popular, jump] = els.map(el => {
            const s = getComputedStyle(el);
            return { fill: s.backgroundColor, edge: s.borderTopWidth, hairline: s.boxShadow, corner: s.borderTopLeftRadius };
        });
        return { bar, popular, jump, chosen: els[0].hasAttribute('aria-current') };
    });
    expect(chips.chosen, 'premise: the bar chip read is not the chosen one').toBe(false);
    expect(chips.popular, 'a "Popular from Marylebone" chip is the bar\'s chip').toEqual(chips.bar);
    expect(chips.jump, 'a country chip is the bar\'s chip').toEqual(chips.bar);

    await expect(page.locator('.two-up .card h3 > span[aria-hidden="true"]:first-child'), 'the emoji leads its title, in no tile').toHaveCount(2);
});

// THE SECOND PART OPENS UNDER ITS NAME, NOT A NAVY BAR (design audit, 26 Dec 2026): a filled bar as wide as the column, icon and all, looked
// like a button and did nothing when pressed. Its title was once navy on that navy too, 1:1, unseen by axe.
test('guides: the Admin Guide\'s heading is navy words on the page, never a filled bar', async ({ page }) => {
    for (const width of [360, 1280]) {
        await page.setViewportSize({ width, height: 900 });
        await page.goto('/staff-guide.html');
        const m = await page.locator('#sg-marylebone-roster-admin-guide').evaluate(h => {
            const at = (/** @type {number} */ i) => { const r = document.createRange(), t = /** @type {Text} */ (h.firstChild); r.setStart(t, i); r.setEnd(t, i + 1); return Math.round(r.getBoundingClientRect().top); };
            const dash = /** @type {string} */ (h.textContent).indexOf('—');
            const banner = getComputedStyle(/** @type {HTMLElement} */ (h.closest('.guide-header')));
            return { fill: banner.backgroundColor, picture: banner.backgroundImage, shadow: banner.boxShadow, ink: getComputedStyle(h).color, size: getComputedStyle(h).fontSize, dashEndsItsLine: at(dash) === at(dash - 2) };
        });
        expect(m, `at ${width}px`).toEqual({ fill: 'rgba(0, 0, 0, 0)', picture: 'none', shadow: 'none', ink: 'rgb(0, 30, 60)', size: '21px', dashEndsItsLine: true });
    }
});

// A HEADING INSIDE A BANNER LANDS WITH ITS BANNER. The Staff Guide's "Admin Guide" divider is a banner with
// its heading inside, and measured to the heading alone the banner's top edge and icon went under the chip bar.
// Through the chip, and through a search result's deep link.
test('guides: the Admin Guide banner lands whole below the chip bar', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 740 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const banner = () => page.evaluate(() => ({
        top: Math.round(/** @type {HTMLElement} */ (/** @type {HTMLElement} */ (document.getElementById('sg-marylebone-roster-admin-guide'))
            .closest('.guide-header')).getBoundingClientRect().top),
        bar: Math.round(/** @type {HTMLElement} */ (document.querySelector('.chip-bar')).getBoundingClientRect().bottom),
    }));
    await page.goto('/staff-guide.html');
    await page.waitForFunction(() => document.fonts.status === 'loaded');
    await settleFrames(page);
    await page.locator('.chip-bar .chip[data-target="sg-marylebone-roster-admin-guide"]').click();
    await settleFrames(page);
    const viaChip = await banner();
    expect(viaChip.top, `through the chip: the banner starts at ${viaChip.top}px, the bar ends at ${viaChip.bar}px`)
        .toBeGreaterThanOrEqual(viaChip.bar);
    expect(viaChip.top, 'through the chip: premise: the jump landed').toBeLessThan(viaChip.bar + LANDED_WITHIN);

    await page.goto('about:blank');
    await page.goto('/staff-guide.html#sg-marylebone-roster-admin-guide');
    await page.waitForFunction(() => document.fonts.status === 'loaded');
    await settleFrames(page);
    const viaLink = await banner();
    expect(viaLink.top, `through a deep link: the banner starts at ${viaLink.top}px, the bar ends at ${viaLink.bar}px`)
        .toBeGreaterThanOrEqual(viaLink.bar);
    expect(viaLink.top, 'through a deep link: premise: the jump landed').toBeLessThan(viaLink.bar + LANDED_WITHIN);
});

// …AND THE BAR NAMES THE SECTION THE BANNER STARTS: a section starts where its banner does. With the banner landed clear, the bar went
// on naming "Your account" while the Admin Guide's heading, a little lower inside it, had not reached the line the bar reads.
test('guides: with the Admin Guide banner under the bar, the bar names the Admin Guide', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 740 });
    await page.goto('/staff-guide.html');
    await page.waitForFunction(() => document.fonts.status === 'loaded');
    await settleFrames(page);
    // Scrolled by the reader to where a jump or a link puts the banner: its top on the landing line.
    await page.evaluate(() => {
        const banner = /** @type {HTMLElement} */ (/** @type {HTMLElement} */ (
            document.getElementById('sg-marylebone-roster-admin-guide')).closest('.guide-header'));
        const hdr = /** @type {HTMLElement} */ (document.querySelector('.page-header'));
        const bar = /** @type {HTMLElement} */ (document.querySelector('.chip-bar'));
        window.scrollTo(0, banner.getBoundingClientRect().top + window.scrollY - (hdr.offsetHeight + bar.offsetHeight + 8));
    });
    await settleFrames(page);
    await expect(page.locator('.chip-bar .chip[data-target="sg-marylebone-roster-admin-guide"]'), 'not the section before it')
        .toHaveAttribute('aria-current', 'true');
});

// ── A LINK HOLDS ITS CHIP THE WAY A TAP DOES (v25.81) ──────────────────────────────────────────────────────
// A search result or a shared link opened at a #fragment answers "where am I" like a tap on its chip, until what
// it put in place moves. Measured on v25.80 by opening every linkable id fresh: on the two document guides'
// columns a link lit no chip at all, and on the Railcard guide a link to "If it's wrong" lit "Digital", because at
// the bottom of the page the last chip wins. Every link here is opened FRESH: a goto that changes only the
// fragment is a jump within the page, a different path (a hash changed in place, the second test).
test('guides: a link to a section near the end of a page lights its own chip until the reader moves', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 1800 });
    await page.goto('/railcard-guide.html#rc-wrong');
    await page.waitForFunction(() => document.fonts.status === 'loaded');
    await settleFrames(page);
    const geo = await page.evaluate(() => ({
        bottom: Math.ceil(innerHeight + scrollY) >= document.documentElement.scrollHeight - 2,
        top: Math.round(/** @type {HTMLElement} */ (document.getElementById('rc-wrong')).getBoundingClientRect().top),
        bar: Math.round(/** @type {HTMLElement} */ (document.querySelector('.chip-bar')).getBoundingClientRect().bottom),
    }));
    expect(geo.bottom, 'premise: the page bottomed out before the section reached the line').toBe(true);
    expect(geo.top, 'premise: and the section sits well below the bar').toBeGreaterThan(geo.bar + 20);
    await expect(page.locator('.chip-bar .chip[data-target="rc-wrong"]'), 'the section the link named, not the last one')
        .toHaveAttribute('aria-current', 'true');
    await expect(page.locator('.chip-bar .chip[aria-current]')).toHaveCount(1);

    await page.evaluate(() => window.scrollTo(0, 0));
    await expect(page.locator('.chip-bar .chip').first(), 'moved on: the bar follows the reader again')
        .toHaveAttribute('aria-current', 'true');
});

// The guides carry no in-page links, so a hash changes in place only by hand, or by Back across such a change —
// where the position comes from history, not from a link. It ends the link's answer, and the bar follows the reader:
// here, at the bottom of the page, the last chip.
test('guides: a hash changed in place lets a link\'s chip go', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 1800 });
    await page.goto('/railcard-guide.html#rc-wrong');
    await page.waitForFunction(() => document.fonts.status === 'loaded');
    await settleFrames(page);
    await expect(page.locator('.chip-bar .chip[data-target="rc-wrong"]'), 'premise: the link holds its chip')
        .toHaveAttribute('aria-current', 'true');
    await page.evaluate(() => { location.hash = 'rc-digital'; });
    await settleFrames(page);
    expect(await page.evaluate(() => Math.ceil(innerHeight + scrollY) >= document.documentElement.scrollHeight - 2),
        'premise: still at the bottom, so nothing scrolled to let the hold go').toBe(true);
    await expect(page.locator('.chip-bar .chip[data-target="rc-digital"]')).toHaveAttribute('aria-current', 'true');
    await expect(page.locator('.chip-bar .chip[aria-current]')).toHaveCount(1);
});

// On the document guides' two columns a link lights the chip of the section it lands in — a sub-heading's
// section, too — where before nothing was lit, and the chip holds through the landing. A scroll that ENDS while
// the page is still landing (the browser's own landing is one) must not settle the hold: the measurement then
// re-lands the heading, and a hold settled before that would let go of the chip the moment it moved.
test('guides: on two columns a link lights its section\'s chip through the landing, until the reader moves', async ({ page }, info) => {
    test.skip(isTouchProject(info), 'two desktop columns, scrolled with a wheel');
    await page.setViewportSize({ width: 1280, height: 800 });
    await holdGuideMeasurement(page);
    await landHeld(page, '/paycalc-guide.html#pg-holiday-pay-premium-hpp');
    const hpp = page.locator('.chip-bar .chip[data-target="pg-holiday-pay-premium-hpp"]');
    const lit = page.locator('.chip-bar .chip[aria-current]');
    await expect(hpp, 'lit while the page is still landing').toHaveAttribute('aria-current', 'true');
    await page.evaluate(() => window.scrollBy(0, 1));
    await settleFrames(page);
    const before = await landing(page, 'pg-holiday-pay-premium-hpp');
    await page.evaluate(() => /** @type {any} */ (window).__releaseGuideMeasurement());
    await settleFrames(page);
    const after = await landing(page, 'pg-holiday-pay-premium-hpp');
    expect(after.top - before.top, 'premise: the measurement re-landed the heading').toBeGreaterThan(20);
    expect(after.top, 'premise: below the bar').toBeGreaterThanOrEqual(after.barBottom);
    await expect(hpp, 'once the page has landed, still the chip the link named').toHaveAttribute('aria-current', 'true');
    await expect(lit).toHaveCount(1);

    await page.mouse.move(640, 500);
    await page.mouse.wheel(0, 300);
    await expect(lit, 'the reader moved on, and on two columns the bar claims no section again').toHaveCount(0);

    await page.goto('about:blank');
    await page.goto('/staff-guide.html#sg-signing-in');
    await page.waitForFunction(() => document.fonts.status === 'loaded');
    await settleFrames(page);
    await expect(page.locator('.chip-bar .chip[data-target="sg-marylebone-roster-admin-guide"]'),
        'a sub-heading lights the chip of the section it sits in').toHaveAttribute('aria-current', 'true');
    await expect(lit).toHaveCount(1);
});

// The hold stands where the landing leaves the link's target — if the reader can still see it. A page moved away
// with no touch, click, wheel or key (a screen reader, a drag on the scrollbar) does not end the landing, so when
// the landing does end, the link's section may be off the screen; the bar then follows the reader.
test('guides: a link\'s chip lets go if the page was moved away before it finished landing', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 740 });
    await holdGuideMeasurement(page);
    await landHeld(page, '/rangers-guide.html#rr-thames');
    await expect(page.locator('.chip-bar .chip[data-target="rr-elsewhere"]'), 'premise: the link holds its section\'s chip while landing')
        .toHaveAttribute('aria-current', 'true');
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.evaluate(() => /** @type {any} */ (window).__releaseGuideMeasurement());
    await settleFrames(page);
    expect(await page.evaluate(() => /** @type {HTMLElement} */ (document.getElementById('rr-thames')).getBoundingClientRect().top),
        'premise: the linked card is below the screen').toBeGreaterThan(740);
    await expect(page.locator('.chip-bar .chip').first(), 'the bar follows the reader, at the top').toHaveAttribute('aria-current', 'true');
    await expect(page.locator('.chip-bar .chip[aria-current]')).toHaveCount(1);
});

// FROM 641px A BAR TOO LONG FOR ITS WINDOW WRAPS. On a desktop the bar hides its scrollbar, so a chip past the
// edge was a section no mouse could learn existed. 641px, not the column's 800: a window snapped to half a
// laptop screen is 683–768px wide, and there the Staff Guide hid three to five chips, the admin ones among them
// (bug and regression check, 12 Nov 2026). A bar that fits stays one row, and a phone held sideways — wide,
// but about 390px tall — keeps its one scrolling row rather than give a third of its screen to chips. From
// 1024px it wraps at any height (13 Nov 2026): a laptop window with the browser's bars and the taskbar, or a
// page zoomed to 110%, is under 600px tall, and 1366×560 hid the Staff Guide's last four chips from a mouse.
test('guides: a chip bar too long for the desktop column wraps; one that fits, or a phone on its side, keeps one row', async ({ page }) => {
    const layout = () => page.evaluate(() => {
        const bar = /** @type {HTMLElement} */ (document.querySelector('.chip-bar'));
        const tops = new Set([...bar.querySelectorAll('.chip')].map(c => Math.round(c.getBoundingClientRect().top)));
        return { rows: tops.size, hidden: bar.scrollWidth > bar.clientWidth + 1 };
    });
    const documents = GUIDE_PAGES.filter(p => p.documentStyle).map(p => p.file.replace(/\.html$/, ''));
    expect(documents.length, 'premise: the document guides, whose bars are the long ones, are found').toBeGreaterThan(0);
    for (const guide of documents) {
        for (const [width, height] of [[1280, 800], [683, 768], [1366, 560], [1024, 480]]) {
            await page.setViewportSize({ width, height });
            await page.goto(`/${guide}.html`);
            const desk = await layout();
            expect(desk.hidden, `${guide} at ${width}×${height}: a chip is out of view`).toBe(false);
            expect(desk.rows, `${guide} at ${width}×${height}: the chips need more than one row`).toBeGreaterThan(1);
        }
        await page.setViewportSize({ width: 844, height: 390 });
        expect(await layout(), `${guide} on a phone held sideways: one row, scrolling`).toEqual({ rows: 1, hidden: true });
    }
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/fip-guide.html');
    expect(await layout(), 'the FIP guide\'s chips fit: one row, nothing out of view').toEqual({ rows: 1, hidden: false });
});

// A WRAPPING BAR CHANGES HEIGHT ON ITS OWN. A window made taller across 600px wraps the bar onto a second row
// with no change to the header, and the scroll margins, measured for one row, landed a jump under the second
// (bug and regression check, 12 Nov 2026). 900px wide, where the height still decides: from 1024px a bar wraps
// at any height (13 Nov 2026). The page scripts watch the bar's size as well as the header's — FIP's own too.
// FIP's eight chips are a few pixels either side of fitting at the narrow end of the wrap range, depending on the
// engine's text widths, so the test widens them: what is under test is the script's answer to the bar changing
// height, not where FIP's own wrap begins. A style SET from script, because the pages' CSP refuses an injected
// <style> element.
test('guides: a window made taller, so the bar wraps, still lands a jump below the bar', async ({ page }, info) => {
    test.skip(isTouchProject(info), 'a desktop window resized');
    const rows = () => page.evaluate(() => new Set([...document.querySelectorAll('.chip-bar .chip')]
        .map(c => Math.round(c.getBoundingClientRect().top))).size);
    for (const [guide, width, widen] of /** @type {Array<[string, number, boolean]>} */ ([
        ['staff-guide', 900, false], ['paycalc-guide', 900, false], ['fip-guide', 700, true]])) {
        await page.setViewportSize({ width, height: 580 });
        await page.goto(`/${guide}.html`);
        await page.waitForFunction(() => document.fonts.status === 'loaded');
        if (widen) {
            await page.evaluate(() => document.querySelectorAll('.chip-bar .chip').forEach(c => {
                /** @type {HTMLElement} */ (c).style.paddingInline = '40px';
            }));
        }
        await settleFrames(page);
        expect(await rows(), `premise: ${guide} at ${width}×580 has one row`).toBe(1);
        await page.setViewportSize({ width, height: 700 });
        await settleFrames(page);
        expect(await rows(), `premise: ${guide} at ${width}×700 has wrapped`).toBeGreaterThan(1);
        const chip = page.locator('.chip-bar .chip').nth(2);
        const id = /** @type {string} */ (await chip.getAttribute('data-target'));
        expect(await jumpTo(page, chip), `premise: ${guide}'s jump ended`).toBe('scrollend');
        const at = await page.evaluate((id) => ({
            top: Math.round(/** @type {HTMLElement} */ (document.getElementById(id)).getBoundingClientRect().top),
            bar: Math.round(/** @type {HTMLElement} */ (document.querySelector('.chip-bar')).getBoundingClientRect().bottom),
        }), id);
        expect(at.top, `${guide}: ${id} lands at ${at.top}px, under the bar that ends at ${at.bar}px`).toBeGreaterThanOrEqual(at.bar);
    }
});

// A JUMP'S HOLD LETS GO WHEN ITS SECTION MOVES, not only when the page scrolls. A resize, or a phone turned on
// its side, reflows the page without scrolling it, and a hold kept by the scroll position went on naming the
// section jumped to — on the Rangers guide, one 3,000px below the screen (bug and regression check, 12 Nov 2026).
test('guides: after a jump, a resize that moves the section hands the bar back to where the reader is', async ({ page }, info) => {
    test.skip(isTouchProject(info), 'a desktop window resized to a phone\'s width');
    for (const [guide, id] of [['railcard-guide', 'rc-cards'], ['rangers-guide', 'rr-checks']]) {
        await page.setViewportSize({ width: 1280, height: 900 });
        await page.goto(`/${guide}.html`);
        await page.waitForFunction(() => document.fonts.status === 'loaded');
        const chip = page.locator(`.chip-bar .chip[data-target="${id}"]`);
        expect(await jumpTo(page, chip), `premise: the jump to ${id} ended`).toBe('scrollend');
        await expect(chip, `premise: the jump to ${id} holds its chip`).toHaveAttribute('aria-current', 'true');
        await page.setViewportSize({ width: 375, height: 740 });
        await settleFrames(page);
        const at = await page.evaluate((id) => {
            const hdr = /** @type {HTMLElement} */ (document.querySelector('.page-header'));
            const bar = /** @type {HTMLElement} */ (document.querySelector('.chip-bar'));
            return { top: /** @type {HTMLElement} */ (document.getElementById(id)).getBoundingClientRect().top,
                line: hdr.offsetHeight + bar.offsetHeight + 12 };
        }, id);
        expect(at.top, `premise: the resize moved ${id} below the line`).toBeGreaterThan(at.line);
        await expect(chip, `${guide}: the bar no longer claims ${id}`).not.toHaveAttribute('aria-current', 'true');
        await expect(page.locator('.chip-bar .chip[aria-current]'), 'a chip follows the reader again').toHaveCount(1);
    }
});

// Whole-app review, Nov 2026: heading navigation on the Railcard guide stopped at the A–Z section —
// reaching "Network" meant reading through eight cards — because a card's name was a plain span; two
// Rangers headings announced their status pill as part of the title; and every FIP country was read
// out with its flag and a "down-pointing triangle". Read from the accessibility tree, which is what a
// screen reader is given, not from the markup.
for (const [guide, cardSel, nameSel] of /** @type {Array<[string, string, string]>} */ ([
    ['railcard-guide', '.rc[id]', '.rc-name'],
    ['rangers-guide', '.rr-card[id], .rr-no-item[id]', '.rr-name, .rr-no-name'],
])) {
    test(`${guide}: every card is a level-3 heading by its own name, and no heading reads a status pill`, async ({ page }) => {
        await page.goto(`/${guide}.html`);
        const cards = page.locator(cardSel);
        const count = await cards.count();
        expect(count, 'the cards are where this test looks for them').toBeGreaterThan(5);
        for (let i = 0; i < count; i++) {
            const card = cards.nth(i);
            const name = (await card.locator(nameSel).first().innerText()).replace(/\s+/g, ' ').trim();
            const headings = card.getByRole('heading', { level: 3 });
            await expect(headings, `${await card.getAttribute('id')} has one heading`).toHaveCount(1);
            await expect(headings).toHaveAccessibleName(name);
        }
        await expect(page.getByRole('heading', { name: /checked ·|Source conflict|source not yet verified/i }),
            'a heading whose name carries a status pill').toHaveCount(0);
    });
}

test('fip: a country is announced by its name, not its disclosure triangle', async ({ page }) => {
    await page.goto('/fip-guide.html');
    const snapshot = await page.locator('#sec-countries ~ details[id^="country-"]').first().ariaSnapshot();
    expect(snapshot, 'the snapshot reads the card at all').toContain('France');
    expect(snapshot).not.toContain('▾');
    await expect(page.locator('summary .chevron')).not.toHaveCount(0);
    await expect(page.locator('summary .chevron:not([aria-hidden="true"])'), 'a chevron a screen reader reads out').toHaveCount(0);
});

// Whole-app review, Nov 2026: the primary button "📞 Trainseurope — 01354 660222" opened Trainseurope's
// website in a new tab. A member who taps a telephone and a number expects a call. So any link that
// SHOWS a phone number must dial THAT number, and the website is a link of its own.
test('fip: a link that shows a phone number dials it, and the website is its own link', async ({ page }) => {
    await page.goto('/fip-guide.html');
    const shown = await page.locator('a').evaluateAll(links => links
        .map(a => ({ text: (a.textContent || '').replace(/\s+/g, ' ').trim(), href: a.getAttribute('href') || '' }))
        .filter(l => /📞|\b0\d{4} ?\d{6}\b/.test(l.text)));
    expect(shown.length, 'the Trainseurope row is where this test looks').toBeGreaterThan(0);
    for (const link of shown) {
        const number = (link.text.match(/\b0\d{4} ?\d{6}\b/) || [''])[0].replace(/\s/g, '');
        expect(link.href, `"${link.text}" must dial ${number}`).toBe(`tel:+44${number.slice(1)}`);
    }
    const site = page.locator('.act-list a[href^="https://www.trainseurope.co.uk"]');
    await expect(site).toHaveCount(1);
    await expect(site).toContainText('website');
});

// Owner decision, 10 Nov 2026: every phone number a guide SHOWS can be tapped to call. The FIP guide had
// one call button and six numbers you could only copy, and on a phone, at a ticket office abroad, the tap is
// the point. Read off the rendered text, so a number added later in any guide is held to the same rule.
test('guides: every phone number a guide shows is a link that dials it', async ({ page }) => {
    for (const { url } of GUIDE_PAGES) {
        await page.goto(url);
        const found = await page.evaluate(() => {
            const re = /(\+\d{1,3}(?:[\s\u00a0]\d{1,4}){2,6}|\b0\d{2,4}(?:[\s\u00a0]\d{3,8}){1,2}\b)/g;
            /** @type {Array<{shown: string, href: string}>} */ const out = [];
            const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
            for (let n = walker.nextNode(); n; n = walker.nextNode()) {
                for (const m of (n.nodeValue || '').matchAll(re)) {
                    out.push({ shown: m[0], href: n.parentElement?.closest('a')?.getAttribute('href') || '' });
                }
            }
            return out;
        });
        for (const { shown, href } of found) {
            const digits = shown.replace(/[\s\u00a0]/g, '');
            const dial = 'tel:' + (digits.startsWith('+') ? digits : `+44${digits.slice(1)}`);
            expect(href, `${url}: "${shown}" is shown as a number you cannot tap, or that dials another`).toBe(dial);
        }
        // Eight since 16 Dec 2026: Ffestiniog Travel's 01766 515630, from Rail Staff Travel's own list of agents.
        if (url === '/fip-guide.html') expect(found.length, 'the sweep no longer finds the FIP guide\'s eight numbers').toBe(8);
    }
});

// Whole-app review, Nov 2026: every app page names its tab icon, and the guides named none, so a browser
// fell back to the ORIGIN's /favicon.ico — which neither origin has, and which on the Pages mirror is a
// different site altogether. Each guide now asks for the app's own icon.
// The icon is LOADED here, not waited for: whether a browser fetches a tab icon at all is its own affair, and
// CI's headless Chromium and WebKit never do, so a wait for the request timed out (10 Nov 2026). What a browser
// falls back from is a page that names no icon, or names one that is not there.
for (const guide of GUIDE_PAGES.map(p => p.file.replace(/\.html$/, ''))) {
    test(`${guide}: names the app's own tab icon, so the browser never falls back to /favicon.ico`, async ({ page }) => {
        await page.goto(`/${guide}.html`);
        const icon = page.locator('link[rel="icon"][href$="icon-v2-192.png"]');
        await expect(icon).toHaveCount(1);
        const width = await icon.evaluate((link) => new Promise((done) => {
            const img = new Image();
            img.onload = () => done(img.naturalWidth);
            img.onerror = () => done(0);
            img.src = /** @type {HTMLLinkElement} */ (link).href;
        }));
        expect(width, 'the icon the page names is there, and is the 192px app icon').toBe(192);
    });
}

test('fip: a "popular" shortcut opens its country, clearing an active filter first', async ({ page }) => {
    await page.goto('/fip-guide.html');
    // Filter so France is hidden, then tap the popular France shortcut: it must clear the filter, reveal
    // France, and open it. Not "spain": the finder reads each card's whole text, and France's card names
    // TGV OUIGO Spain among the trains FIP does not cover. Only Portugal's card says "Portugal".
    await page.locator('#countrySearch').fill('portugal');
    await expect(page.locator('#country-fr')).toBeHidden();
    await page.locator('.cf-popular a[href="#country-fr"]').click();
    await expect(page.locator('#country-fr')).toBeVisible();
    await expect(page.locator('#country-fr')).toHaveAttribute('open', '');
    await expect(page.locator('#countrySearch')).toHaveValue('');
});

// Guides audit, 16 Dec 2026: a link's click cleared the filter before its jump, but Back/Forward (a `hashchange`)
// only opened the card — so Back to a country the finder had since hidden landed nowhere.
test('fip: Back to a country the finder has hidden clears the search, opens it and shows it', async ({ page }) => {
    await page.goto('/fip-guide.html#country-fr');
    await expect(page.locator('#country-fr')).toHaveAttribute('open', '');
    await page.locator('.country-jump a[href="#country-be"]').click();
    await expect(page).toHaveURL(/#country-be$/);
    await page.locator('#countrySearch').fill('portugal');
    await expect(page.locator('#country-fr')).toBeHidden();
    await page.goBack();
    await expect(page).toHaveURL(/#country-fr$/);
    await expect(page.locator('#country-fr')).toBeVisible();
    await expect(page.locator('#country-fr')).toHaveAttribute('open', '');
    await expect(page.locator('#countrySearch')).toHaveValue('');
    await expect(page.locator('#country-fr summary')).toBeInViewport();
});

// Guides audit, 16 Dec 2026: every card ends "✓ Checked <Mon> <Year> against Rail Staff Travel", and the finder read
// it, so "checked", "rail", "staff" and the month each matched every card — "Showing all of all" for a word that is
// on the page only as evidence about the cards.
test('fip: the finder does not read a card\'s own "checked" line', async ({ page }) => {
    await page.goto('/fip-guide.html');
    const search = page.locator('#countrySearch');
    await search.fill('checked');
    await expect(page.locator('#countryNoMatch'), 'no card SAYS "checked" — only its evidence line does').toBeVisible();
    const total = await page.locator('[id^="country-"]').count();
    await search.fill('rail staff travel');
    const shown = await page.locator('[id^="country-"]:visible').count();
    expect(shown, '"rail staff travel" finds the cards that mention it, not every card').toBeLessThan(total);
    expect(shown, 'premise: some cards do name Rail Staff Travel').toBeGreaterThan(0);
});

// Guides audit, 16 Dec 2026: "FIP Card 75%" measured 4.49:1. fip-guide.css named the shell's status colours on :root,
// where they froze at the pre-Satin values, while Satin re-pointed the tag fills on body — old ink, new ground. Every
// tag kind is read against its own fill, resolved by the browser (Satin's fills are color-mix()es).
test('fip: every kind of tag clears AA against its own fill', async ({ page }) => {
    await page.goto('/fip-guide.html');
    for (const kind of ['tag-yes', 'tag-no', 'tag-warn', 'tag-note']) {
        const [words, fill] = await page.locator(`.tag.${kind}`).first().evaluate(t => [getComputedStyle(t).color, getComputedStyle(t).backgroundColor]);
        expect(await paintedContrast(page, [fill, words], [fill]), `.${kind}: its words on its own fill`).toBeGreaterThanOrEqual(4.5);
    }
});

// Guides audit, 16 Dec 2026: the call and booking buttons declared a transition and had no hover, so under a mouse
// nothing changed; and a country row's hover was #f7f9fc on white, about 1.05:1.
test('fip: the call and booking rows, and a country row, answer a mouse', async ({ page }, info) => {
    test.skip(isTouchProject(info), 'a hover is a fine pointer\'s');
    await page.goto('/fip-guide.html');
    for (const sel of ['.act-row', '.act-list > li:nth-child(3) > .act-row', '#country-de > summary']) {
        const el = page.locator(sel).first();
        await el.scrollIntoViewIfNeeded();
        await page.mouse.move(0, 0);
        const before = await el.evaluate(e => getComputedStyle(e).backgroundColor);
        await el.hover();
        await expect.poll(() => el.evaluate(e => getComputedStyle(e).backgroundColor), `${sel}: a mouse over it changes nothing`).not.toBe(before);
    }
    // …AND WHAT IT CHANGES TO CAN STILL BE READ (test audit, 22 Dec 2026). "Not what it was" passes a hover that paints
    // a row's fill under words of the same colour: with a hover set to navy, under navy
    // words, the loop above stayed green. The app pages' check (hover-faults.js) holds the guide's to the same rule: a
    // shade deeper, never paler, never a new colour, and its words not lost.
    await still(page);
    const faults = await hoverFaults(page, ['.act-row', '.act-list > li:nth-child(3) > .act-row', '#country-de > summary']);
    expect(faults, `under a mouse:\n  ${faults.join('\n  ')}`).toEqual([]);
});

// ── FIP: the booking-reach table (v20.31–32) ───────────────────────────────────────────────────
// The only table on the guide: it answers "can I book this before I leave?". Two things about it can
// break WITHOUT anything throwing:
//   1. The country finder selects cards by `[id^="country-"]`. The table is a <details> in a different
//      section, so it must be invisible to the filter — were it swept in, typing a country name would
//      hide the table that answers the question about that country.
//   2. Below 560px the rows STACK, and each cell states its own column through a `data-label` ::before.
//      Before that, the international column clipped at the card edge — "Trains to Romania only" read
//      as "Trai…", and a truncated answer looks like a whole one. A CSS media query over generated
//      content: a static test cannot see it and a unit test has no layout, so it takes a real browser.
test('fip: the booking-reach table answers per country, and the finder leaves it alone', async ({ page }) => {
    await page.goto('/fip-guide.html');
    const table = page.locator('#booking-table');
    await table.evaluate(el => { el.open = true; });

    await expect(table.locator('tbody tr')).toHaveCount(22);
    // Match on the ROW HEADER, not row text: several rows name another country in their
    // international column ("TER/IC to Belgium"), so `hasText` picks up three rows for Belgium.
    const rowFor = name => table.locator('tbody tr').filter({
        has: page.locator(`td[role="rowheader"]:text-is("${name}")`),
    });
    await expect(rowFor('Belgium').locator('td[data-label="Domestic"]'))
        .toContainText('75% is ticket offices only');
    await expect(rowFor('France').locator('td[data-label="Domestic"]'))
        .toContainText('SNCF Contact Centre');
    await expect(rowFor('Spain').locator('td[data-label="Domestic"]')).toHaveClass(/t-yes/);

    // A "no" must never be presented as a refusal of FIP — the caption carries that, and it is the
    // difference between "you cannot go" and "buy it when you arrive".
    await expect(table).toContainText('buy it at a ticket office when you get there');

    // The finder must not touch it: filter to one country and the table stays put. ("portugal", not
    // "spain", for the reason in the shortcut test above: "spain" also shows France's card.)
    await page.locator('#countrySearch').fill('portugal');
    await expect(page.locator('#country-fr')).toBeHidden();
    await expect(page.locator('#country-pt')).toBeVisible();
    await expect(table).toBeVisible();
});

test('fip: the booking table stacks with labelled cells on a phone', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 900 });
    await page.goto('/fip-guide.html');
    await page.locator('#booking-table').evaluate(el => { el.open = true; });

    // The stacked layout announces each column per cell. Read the generated content, because that
    // IS the header on this layout — the real <thead> is clipped away.
    const label = await page.locator('#booking-table tbody td[data-label]').first()
        .evaluate(el => getComputedStyle(el, '::before').content);
    expect(label).toContain('Domestic');

    // Rows must be blocks, not table-rows — that is what proves the media query applied.
    const display = await page.locator('#booking-table tbody tr').first()
        .evaluate(el => getComputedStyle(el).display);
    expect(display).toBe('block');

    // And nothing may clip: the answer text must fit inside its own cell at this width.
    const overflow = await page.locator('#booking-table tbody td[data-label]')
        .evaluateAll(tds => tds.filter(td => td.scrollWidth > td.clientWidth + 1).length);
    expect(overflow).toBe(0);

    const bodyOverflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(bodyOverflow).toBeLessThanOrEqual(0);
});

// ── GUIDE POLISH (round 2) ─────────────────────────────────────────────────────────────────────
// Four owner-approved layout fixes, each pinned by its measured outcome rather than by the rule
// that produced it — every one of them rendered "fine" before, and was wrong only by position.

// Every guide centres its column but its chip bar is full-bleed, so the chips used to start at the window
// edge (x=12 at 1280) while the text started at x=276.
test('guides: the section chips start where the content column\'s text does, on a phone and a computer', async ({ page }) => {
    for (const { file, column } of GUIDE_PAGES) {
        const guide = file.replace(/\.html$/, '');
        for (const width of [1280, 800, 390]) {   // the phone's bar stood 4px left of its text until Dec 2026
            await page.setViewportSize({ width, height: 900 });
            await page.goto(`/${guide}.html`);
            const m = await page.evaluate((sel) => {
                const c = /** @type {HTMLElement} */ (document.querySelector(sel));
                const firstChip = /** @type {HTMLElement} */ (document.querySelector('.chip-bar .chip'));
                return {
                    text: c.getBoundingClientRect().left + parseFloat(getComputedStyle(c).paddingLeft),
                    chip: firstChip.getBoundingClientRect().left,
                };
            }, column);
            expect(Math.abs(m.chip - m.text), `${guide} at ${width}px: first chip at ${m.chip}, text at ${m.text}`)
                .toBeLessThanOrEqual(1);
        }
    }
});

// …and the header above them (desktop audit, Nov 2026). Its ← and ⤓ PDF sat at the window's edges on all
// five guides, so the two controls read as the browser's rather than the page's. From 800px the navy band
// stays full-bleed and its contents take the column's edges, as the chips do; a phone keeps its 16px gutter.
// The amber source banner between them (railcard, rangers) is a sunken BOX that ran to the window's edges
// while its words kept the column (guides check, 16 Dec 2026): it now stops at the column's edges too.
test('guides: from 800px the header\'s ‹ and the door\'s ⤓ sit on the content column\'s edges', async ({ page }) => {
    let banners = 0;
    for (const { file, column } of GUIDE_PAGES) {
        const guide = file.replace(/\.html$/, '');
        for (const width of [1920, 1366, 800]) {
            await page.setViewportSize({ width, height: 900 });
            await page.goto(`/${guide}.html`);
            const m = await page.evaluate((sel) => {
                const c = /** @type {HTMLElement} */ (document.querySelector(sel));
                const cs = getComputedStyle(c), r = c.getBoundingClientRect();
                const back = /** @type {HTMLElement} */ (document.querySelector('.page-header .btn-back')).getBoundingClientRect();
                // Satin: the ⤓ is the door's, with the guide's tile at the door's other edge (Satin only, 2.7).
                const pdf = /** @type {HTMLElement} */ (document.querySelector('.sp-gdoor .btn-pdf')).getBoundingClientRect();
                const tile = /** @type {HTMLElement} */ (document.querySelector('.sp-gdoor .sp-gtile')).getBoundingClientRect();
                const band = /** @type {HTMLElement} */ (document.querySelector('.page-header')).getBoundingClientRect();
                // The amber source banner between the header and the chips (railcard, rangers, fip) too —
                // EVERY line of it: the FIP banner's title sat on the column while its paragraph, whose own
                // `margin: 0` undid the centring, started 260px to the left (10 Nov 2026), and reading the
                // first child alone passed it.
                const banner = [...document.querySelectorAll('.source-banner > *')].map(el => {
                    const b = el.getBoundingClientRect();
                    return [b.left, b.right];
                });
                const box = document.querySelector('.source-banner')?.getBoundingClientRect();
                return { textLeft: r.left + parseFloat(cs.paddingLeft), textRight: r.right - parseFloat(cs.paddingRight),
                         back: back.left, pdf: pdf.right, tile: tile.left, bandLeft: band.left, bandRight: band.right, banner,
                         box: box ? [box.left, box.right] : null };
            }, column);
            expect(Math.abs(m.back - m.textLeft), `${guide} at ${width}px: ← at ${m.back}, the text at ${m.textLeft}`).toBeLessThanOrEqual(1);
            expect(Math.abs(m.pdf - m.textRight), `${guide} at ${width}px: ⤓ PDF ends at ${m.pdf}, the text at ${m.textRight}`).toBeLessThanOrEqual(1);
            expect(Math.abs(m.tile - m.textLeft), `${guide} at ${width}px: the door's tile at ${m.tile}, the text at ${m.textLeft}`).toBeLessThanOrEqual(1);
            expect([m.bandLeft, m.bandRight], `${guide} at ${width}px: the navy band stays full-bleed`).toEqual([0, width]);
            if (m.box) {
                banners++;
                expect(m.banner.length, `${guide} at ${width}px: premise: the source banner has lines to hold to its box`).toBeGreaterThan(0);
                expect(Math.abs(m.box[0] - m.textLeft) + Math.abs(m.box[1] - m.textRight),
                    `${guide} at ${width}px: the source banner's box spans ${m.box}, the column ${m.textLeft}–${m.textRight}`).toBeLessThanOrEqual(2);
            }
            for (const [i, line] of m.banner.entries()) {
                const [l, r] = /** @type {number[]} */ (m.box);
                expect(line[0] > l && line[1] < r && line[1] - line[0] > (r - l) * 0.9,
                    `${guide} at ${width}px: the source banner's line ${i + 1} spans ${line}, inside its box ${l}–${r}`).toBe(true);
            }
        }
    }
    // Asked only of a guide that has one — so some must (the Railcard, Rangers and FIP guides do): with the banner's
    // class renamed, every check of it above would be skipped in silence (test audit, 22 Dec 2026).
    expect(banners, 'premise: the source banners were found and measured').toBeGreaterThan(0);
    // Below the breakpoint nothing moved: the header keeps its 16px phone gutter.
    await page.setViewportSize({ width: 390, height: 900 });
    await page.goto('/fip-guide.html');
    expect(await page.locator('.page-header .btn-back').evaluate(el => Math.round(el.getBoundingClientRect().left))).toBe(16);
});

// The 760px column held the card guides' 12–14px prose at 110–140 characters a line on a desktop
// (desktop audit, Nov 2026). From 1024px a paragraph keeps the app's reading measure (css-tokens.md →
// "Reading measure"; 64ch — the low end of its 64–72ch, because 68ch measured 102 characters on CI's
// render of one Railcard paragraph); a phone is untouched. Counted in CHARACTERS, by measuring each
// paragraph's own text in its own font, because "too long" is a count of letters, not of pixels.
test('guides: a paragraph keeps a reading measure on a desktop, and a phone is untouched', async ({ page }) => {
    /** The most characters any full line of a `main` paragraph holds. */
    const longest = () => page.evaluate(() => {
        const ctx = /** @type {CanvasRenderingContext2D} */ (document.createElement('canvas').getContext('2d'));
        let most = 0;
        for (const p of document.querySelectorAll('main p')) {
            const r = p.getBoundingClientRect();
            if (!r.width) continue;
            const cs = getComputedStyle(p);
            ctx.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
            const text = (p.textContent || '').replace(/\s+/g, ' ').trim();
            const width = ctx.measureText(text).width;
            const room = r.width - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
            if (width > room * 1.2) most = Math.max(most, Math.round(text.length * room / width));   // wraps, with a full line
        }
        return most;
    });
    for (const guide of cardGuides().map(p => p.file.replace(/\.html$/, ''))) {
        await page.setViewportSize({ width: 1366, height: 900 });
        await page.goto(`/${guide}.html`);
        await page.evaluate(() => document.fonts.ready);
        await page.evaluate(() => document.querySelectorAll('details').forEach(d => { d.open = true; }));
        const most = await longest();
        // `longest` answers 0 when no paragraph wraps — or when `main p` finds none — and 0 is under any ceiling.
        expect(most, `${guide} at 1366px: premise: a paragraph that wraps was measured`).toBeGreaterThan(40);
        expect(most, `${guide} at 1366px: the longest paragraph line, in characters`).toBeLessThanOrEqual(100);
        await page.setViewportSize({ width: 390, height: 900 });
        await page.goto(`/${guide}.html`);
        expect(await page.locator('main p').first().evaluate(p => getComputedStyle(p).maxWidth), `${guide}: no measure on a phone`).toBe('none');
    }
});

// The FIP guide's rule rows and steps (laptop polish, 13 Nov 2026). Each draws its card's dividers, so a
// measure on the ROW stopped the dividers ~165px short of the card, and the steps had none at all: 92
// characters a line, on 23px lines. From 1024px the measure goes on the WORDS. A row keeps the column and
// takes its measure as padding (the same text width as before); a step's body is a 64ch block with its own
// 20px lines. 64ch is read off a probe in each element's own font, so a size change moves both sides.
test('fip: on a desktop a rule row\'s divider spans its card and a step reads at the guide\'s measure', async ({ page }) => {
    await page.setViewportSize({ width: 1366, height: 900 });
    await page.goto('/fip-guide.html');
    await page.evaluate(() => document.fonts.ready);
    const m = await page.evaluate(() => {
        /** 64ch in an element's own font. @param {Element} el */
        const measure = (el) => { const p = document.createElement('span');
            p.style.cssText = 'display:inline-block;width:64ch;visibility:hidden;position:absolute';
            el.appendChild(p); const w = p.getBoundingClientRect().width; p.remove(); return w; };
        /** The extent of an element's words. @param {Element} el */
        const words = (el) => { const r = document.createRange(); r.selectNodeContents(el);
            const boxes = [...r.getClientRects()].filter(b => b.width);
            return { left: Math.min(...boxes.map(b => b.left)), right: Math.max(...boxes.map(b => b.right)),
                     tops: [...new Set(boxes.map(b => Math.round(b.top)))].sort((a, b) => a - b) }; };
        const rows = [...document.querySelectorAll('.rule-list li')].map(li => {
            const list = /** @type {Element} */ (li.parentElement).getBoundingClientRect(), box = li.getBoundingClientRect();
            return { short: Math.round(list.width - box.width), over: Math.round(words(li).right - box.left - measure(li)) };
        });
        const steps = [...document.querySelectorAll('.steps li > span')].map(span => {
            const w = words(span);
            return { over: Math.round(w.right - w.left - measure(span)), pitch: w.tops.length > 1 ? w.tops[1] - w.tops[0] : 0 };
        });
        return { rows, steps };
    });
    expect(m.rows.length, 'premise: the rule lists are on the page').toBeGreaterThan(4);
    expect(m.rows.filter(r => r.short > 1), 'a rule row stops short of its card, and its divider with it').toEqual([]);
    expect(m.rows.filter(r => r.over > 1), 'a rule row\'s words run past 64ch').toEqual([]);
    expect(m.steps.length, 'premise: the steps are on the page').toBeGreaterThan(4);
    expect(m.steps.filter(st => st.over > 1), 'a step runs past 64ch').toEqual([]);
    expect(m.steps.filter(st => st.pitch > 21), 'a step is on its row\'s loose 23px lines').toEqual([]);
    // A phone keeps its rows and steps as they were.
    await page.setViewportSize({ width: 390, height: 900 });
    await page.goto('/fip-guide.html');
    // …except the step's body, a block everywhere: inline, its 13px words stood on the row's own taller lines.
    expect(await page.locator('.steps li > span').first().evaluate(el => getComputedStyle(el).display), 'a phone\'s step body').toBe('block');
    expect(await page.locator('.rule-list li').first().evaluate(el => getComputedStyle(el).paddingRight), 'a phone\'s rule row').toBe('14px');
});

// Three things on the Railcard guide (laptop polish, 13 Nov 2026). The source banner's MARYLEBONE tag was
// an inline-block, which Chromium will break after, so a line began ". One item…", and its tint was the
// banner's own amber, so only its padding showed. The red CHECK layer label shares the checklist's class
// name and wore that card's white, shadowed box. And "↳ Follows the … fare" was a square band as wide as
// the note under it, which read as selected text: on screen it is words, as the other cards' time rules are.
test('railcard: the banner keeps its full stop, CHECK wears no card, and the fare rule is words, not a band', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 593 });
    await page.goto('/railcard-guide.html');
    await page.evaluate(() => document.fonts.ready);
    const starts = await page.locator('.source-banner p').evaluate(el => {
        /** @type {{ top: number, text: string }[]} */
        const out = [];
        const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        for (let n = walk.nextNode(); n; n = walk.nextNode()) {
            const text = n.textContent || '';
            for (let i = 0; i < text.length; i++) {
                const r = document.createRange(); r.setStart(n, i); r.setEnd(n, i + 1);
                const box = r.getClientRects()[0]; if (!box || !text[i].trim()) continue;
                let line = out.find(l => Math.abs(l.top - box.top) < 6);
                if (!line) { line = { top: box.top, text: '' }; out.push(line); }
                line.text += text[i];
            }
        }
        return out.sort((a, b) => a.top - b.top).map(l => l.text[0]);
    });
    expect(starts.length, 'premise: the banner wraps').toBeGreaterThan(1);
    expect(starts, 'a line of the banner starts with a full stop').not.toContain('.');
    expect(await page.locator('.source-banner .tl-tag').evaluate(el => getComputedStyle(el).boxShadow), 'the banner tag has no edge').not.toBe('none');
    const check = await page.locator('.rc-layer-lbl.check').first().evaluate(el => {
        const cs = getComputedStyle(el); return { shadow: cs.boxShadow, fill: cs.backgroundColor }; });
    expect(check, 'CHECK wears the checklist card').toEqual({ shadow: 'none', fill: 'rgba(0, 0, 0, 0)' });
    const fare = await page.locator('.rc-cutoff.fare').first().evaluate(el => {
        const say = document.createRange(); say.selectNodeContents(el);
        const note = document.createRange(); note.selectNodeContents(/** @type {Element} */ (el.parentElement?.querySelector('.rc-sub')));
        return { fill: getComputedStyle(el).backgroundColor, wordsAt: Math.round(say.getClientRects()[0].left), noteAt: Math.round(note.getClientRects()[0].left) };
    });
    expect(fare.fill, 'the fare rule is a band again').toBe('rgba(0, 0, 0, 0)');
    expect(fare.wordsAt, 'the fare rule\'s words line up with the note under them').toBe(fare.noteAt);
});

// THE RAILCARD KEEPS EVERY WORD UNDER THE LARGEST TEXT (guides audit, 16 Dec 2026). At Android's 2× on a 360px phone
// the gotchas' tag column (100px, never wrapping) left the words narrower than their longest word, and `.gotchas
// { overflow: hidden }` CUT them — "Oyster ca…", "contactle…" — where "nothing runs past a phone's edge" cannot
// look, because it counts text inside a clipping box as that box's business. So this reads every run of text
// against the card that clips it. Measured before the fix: 360 × 2 scrolled 17px and cut nine runs; 320 × 2
// scrolled 57px and cut twenty-nine.
test('railcard: under the largest text no word is cut or runs past a phone @layout', async ({ page }) => {
    for (const [width, k] of [[360, 2], [320, 2], [390, 2]]) {
        await page.setViewportSize({ width, height: 800 });
        await page.goto('/railcard-guide.html');
        await page.evaluate(() => document.fonts.ready);
        await scaleText(page, k);
        const m = await page.evaluate(() => {
            const vw = document.documentElement.clientWidth;
            /** @type {string[]} */
            const cut = [];
            for (const box of document.querySelectorAll('.gotcha, .rc, .photo-table, .rc-layers')) {
                const r = box.getBoundingClientRect();
                const w = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
                for (let n = w.nextNode(); n; n = w.nextNode()) {
                    const range = document.createRange();
                    range.selectNodeContents(n);
                    if ([...range.getClientRects()].some(x => x.width > 0 && (x.right > r.right + 0.5 || x.right > vw + 0.5))) {
                        cut.push(`${box.className} «${(n.textContent ?? '').trim().slice(0, 30)}»`);
                    }
                }
            }
            return { cut, scroll: document.documentElement.scrollWidth - vw, gotchas: document.querySelectorAll('.gotcha').length };
        });
        expect(m.gotchas, 'premise: the gotchas are where this test reads them').toBeGreaterThan(5);
        expect(m.cut, `${width}px at ${k}× text: words cut by their card or past the screen`).toEqual([]);
        expect(m.scroll, `${width}px at ${k}× text: the page scrolls sideways`).toBeLessThanOrEqual(0);
    }
});

// THE TICKET WORDS STACK WHEN THEIR BOX IS NARROW FOR ITS TEXT: "Start here" draws the cards' own rows with a wider label
// column, and that rule came after the one that stacks them, so under larger text the words kept a column of a few letters.
test('railcard: the ticket words stack above their meanings under larger text, as the cards\' rows do @layout', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 800 });
    await page.goto('/railcard-guide.html');
    await page.evaluate(() => document.fonts.ready);
    const columns = () => page.evaluate(() => ['.rc-words .rc-layer', '.rc .rc-layer'].map(s => getComputedStyle(/** @type {Element} */ (document.querySelector(s))).gridTemplateColumns.split(' ').length));
    expect(await columns(), 'premise: two columns at the ordinary size').toEqual([2, 2]);
    await scaleText(page, 1.5);
    expect(await columns(), 'one column each').toEqual([1, 1]);
});

// The Railcard quick check on a desktop (owner, Nov 2026: LARGER TEXT, not a narrower card). Its
// note keeps the 64ch measure above, and at 12.5px that stopped about 200px short of a ~700px card —
// each card measured ~30% empty on its right here, ~20% on CI's slightly wider render. The whole guide's text
// now steps up together from 1024px (guide-shell.css, 27 Dec 2026), this card with it. Pinned by what it
// is FOR: each card's widest line reaches near its content edge, the note and the cards are at the reading size and the
// head is never the smaller, and a phone and paper keep the old sizes.
test('railcard: on a desktop the quick-check type steps up to fill its cards, and a phone and paper do not', async ({ page }) => {
    const measure = () => page.evaluate(() => [...document.querySelectorAll('.qc-group')].map(g => {
        const cs = getComputedStyle(g), r = g.getBoundingClientRect();
        const left = r.left + parseFloat(cs.borderLeftWidth) + parseFloat(cs.paddingLeft);
        const right = r.right - parseFloat(cs.borderRightWidth) - parseFloat(cs.paddingRight);
        let textRight = left;
        for (const el of g.querySelectorAll('.qc-head, .qc-cards, .qc-note')) {
            const range = document.createRange();
            range.selectNodeContents(el);
            for (const line of range.getClientRects()) textRight = Math.max(textRight, line.right);
        }
        const size = (/** @type {string} */ sel) => parseFloat(getComputedStyle(/** @type {Element} */ (g.querySelector(sel))).fontSize);
        return { name: g.className, head: size('.qc-head'), cards: size('.qc-cards'), note: size('.qc-note'),
                 empty: (right - textRight) / (right - left) };
    }));
    const open = async (/** @type {number} */ width) => {
        await page.setViewportSize({ width, height: 900 });
        await page.goto('/railcard-guide.html');
        await page.evaluate(() => document.fonts.ready);
    };
    await open(390);
    const phone = await measure();
    expect(phone.length, 'the five quick-check groups').toBe(5);
    for (const width of [1366, 1920]) {
        await open(width);
        const desk = await measure();
        desk.forEach((card, i) => {
            const step = card.note / phone[i].note;
            expect(step, `${card.name} at ${width}px: the note grows on a desktop`).toBeGreaterThan(1.1);
            expect(card.head, `${card.name} at ${width}px: the head is no smaller than its note`).toBeGreaterThanOrEqual(card.note);
            expect(card.cards, `${card.name} at ${width}px: the card list is the note's size`).toBe(card.note);
            // 17%, not the 15% this was set at: in Satin (2.7) the card's 4px bar and 1px edge became an inset hairline that
            // takes no room, so its words have 5px more to fill — CI's render measured 15.5% on one card where it had been
            // just under 15% (here, 4–8%). The intent holds: the type steps up to fill the card, and ~20% was the failure.
            expect(card.empty, `${card.name} at ${width}px: the widest line stops ${Math.round(card.empty * 100)}% short of the card's edge`).toBeLessThan(0.17);
        });
    }
    // Paper keeps the size its sheet was composed at, 12.5px, at any width: the desktop step is `screen` only,
    // and so (since v26.24) is the phone's 13px, the guides' label size — so paper no longer matches the phone.
    await page.emulateMedia({ media: 'print' });
    const paper = await measure();
    expect(phone.map(c => c.note), 'premise: on a phone\'s screen the notes are the label size').toEqual(phone.map(() => 13));
    expect(paper.map(c => c.note), 'printed, the notes keep the size the sheet was composed at').toEqual(phone.map(() => 12.5));
    await page.emulateMedia({ media: 'screen' });
});

// The Rangers quick answer, by the same rule (owner, 14 Nov 2026: larger text, not a narrower box). At
// 14px its 64ch measure stopped at 564px of a 697px box, a fifth of it empty on the right; the guides' desktop
// step (16px) and an answer that is words, not a box, take it to the edge. Pinned the same way: the widest line
// reaches near the content edge on a desktop, and a phone and paper keep the size they had.
test('rangers: on a desktop the quick answer\'s type steps up to fill its box, and a phone and paper do not', async ({ page }) => {
    const measure = () => page.evaluate(() => {
        const box = /** @type {HTMLElement} */ (document.querySelector('.quick'));
        const cs = getComputedStyle(box), r = box.getBoundingClientRect();
        const left = r.left + parseFloat(cs.borderLeftWidth) + parseFloat(cs.paddingLeft);
        const right = r.right - parseFloat(cs.borderRightWidth) - parseFloat(cs.paddingRight);
        let textRight = left;
        for (const p of box.querySelectorAll('p')) {
            const range = document.createRange();
            range.selectNodeContents(p);
            for (const line of range.getClientRects()) textRight = Math.max(textRight, line.right);
        }
        return { size: parseFloat(getComputedStyle(/** @type {Element} */ (box.querySelector('p'))).fontSize),
                 empty: (right - textRight) / (right - left) };
    });
    const open = async (/** @type {number} */ width) => {
        await page.setViewportSize({ width, height: 900 });
        await page.goto('/rangers-guide.html');
        await page.evaluate(() => document.fonts.ready);
    };
    await open(390);
    const phone = await measure();
    for (const width of [1280, 1920]) {
        await open(width);
        const desk = await measure();
        expect(desk.size / phone.size, `at ${width}px the quick answer's type steps up on a desktop`).toBeGreaterThan(1.1);
        expect(desk.empty, `at ${width}px the widest line stops ${Math.round(desk.empty * 100)}% short of the box's edge`).toBeLessThan(0.15);
    }
    // Paper keeps the phone's size at any width: the step is `screen` only.
    await page.emulateMedia({ media: 'print' });
    expect((await measure()).size, 'printed, the quick answer keeps its size').toBe(phone.size);
    await page.emulateMedia({ media: 'screen' });
});

// The Staff guide's drawings of the Calendar's buttons have twice drifted from the real ones (desktop audit, Nov
// 2026; v25.82), so a reader could not match them to the screen by sight. The buttons are words on the navy bar,
// each under its emoji on a pale tile tinted in the button's colour. So three things are read off the REAL Calendar
// and compared within a whisker (the guides keep their own palette, which mirrors the app's by eye:
// guide-colour-parity.test.mjs): the bar behind the button (its first ancestor with a fill), the word's ink over
// that bar, and the emoji's tile — its fill, its inset ring (guides check, 16 Dec 2026: a tile drawn with Team's
// ring on Pay's fill passed without it), and its corner as a share of its height, since the drawn tile is
// deliberately smaller than the real one.
test('staff guide: each button it describes is drawn as the real one on the Calendar\'s bar', async ({ page }) => {
    await seedMemberSession(page, 'G. Miller');
    await page.goto('/');
    await expect(page.locator('.calendar-day').first()).toBeVisible();
    await expect(page.locator('.sp-bar #travelBtn'), 'premise: the Calendar is drawn as staff see it, its buttons in the bar').toBeVisible();
    const ids = { travel: '#travelBtn', team: '#teamViewBtn', al: '#alBtn', admin: '#adminBtn', pay: '#payBtn' };
    /** Read a button (or a guide label) and its emoji tile, once their transitions finish: iPhone WebKit read a
     *  button mid-fade. @param {import('@playwright/test').Locator} loc @param {string} tileSel */
    const read = (loc, tileSel) => loc.evaluate((el, ts) => Promise.all(el.getAnimations({ subtree: true }).map(a => a.finished.catch(() => {})))
        .then(() => {
            let bar = /** @type {Element|null} */ (el);
            while (bar && getComputedStyle(bar).backgroundColor.replace(/\s/g, '').match(/^rgba\(0,0,0,0\)$|^transparent$/)) bar = bar.parentElement;
            const tile = /** @type {Element} */ (el.querySelector(ts));
            const h = tile.getBoundingClientRect().height;
            return { bar: bar ? getComputedStyle(bar).backgroundColor : 'white',
                ink: getComputedStyle(el).color,
                tile: getComputedStyle(tile).backgroundColor,
                // The inset ring is the box-shadow's colour, its first token.
                edge: (getComputedStyle(tile).boxShadow.match(/^(?:oklab|oklch|rgba?|color)\([^)]*\)/) ?? ['transparent'])[0],
                corner: Math.min(parseFloat(getComputedStyle(tile).borderTopLeftRadius), h / 2) / h };
        }), tileSel);
    /** @param {{ bar: string, ink: string, tile: string, edge: string, corner: number }} cs */
    const solid = async (cs) => ({ bar: await paintedColour(page, [cs.bar]), ink: await paintedColour(page, [cs.bar, cs.ink]), tile: await paintedColour(page, [cs.tile]), edge: await paintedColour(page, [cs.tile, cs.edge]), corner: cs.corner });
    /** @type {Record<string, { bar: number[], ink: number[], tile: number[], edge: number[], corner: number }>} */
    const real = {};
    for (const [k, sel] of Object.entries(ids)) real[k] = await solid(await read(page.locator(sel), '.btn-ico, span[aria-hidden="true"]'));
    await page.goto('/staff-guide.html');
    for (const k of Object.keys(ids)) {
        const label = await solid(await read(page.locator(`.feature-label--${k}`), '.feature-ico'));
        for (const part of /** @type {const} */ (['bar', 'ink', 'tile', 'edge'])) {
            const off = Math.max(...label[part].map((v, i) => Math.abs(v - real[k][part][i])));
            // The tiles and their rings are pale tints (16% and 46% of each colour), so two buttons' tiles sit closer
            // together than the whisker: each is held to the guide's mirror of the exact colour (a teal AL tile drawn
            // blue was inside 24).
            expect(off, `${k}: the guide's ${part} ${label[part]} — the real button's ${real[k][part]}`).toBeLessThanOrEqual(part === 'tile' || part === 'edge' ? 4 : 24);
        }
        expect(Math.abs(label.corner - real[k].corner),
            `${k}: the guide's tile corner is ${label.corner.toFixed(2)} of its height, the real tile's ${real[k].corner.toFixed(2)}`).toBeLessThanOrEqual(0.1);
    }
});

/** A line of the Staff Guide, by its data- anchor, as text (entities and tags gone). @param {string} attr */
function staffGuideLine(attr) {
    const html = readFileSync(new URL('../staff-guide.html', import.meta.url), 'utf8');
    const m = html.match(new RegExp(`<(\\w+)[^>]*\\b${attr}\\b[^>]*>([\\s\\S]*?)</\\1>`));
    expect(m, `premise: the Staff Guide carries [${attr}]`).toBeTruthy();
    return /** @type {RegExpMatchArray} */ (m)[2].replace(/<[^>]+>/g, '').replace(/&rsquo;/g, '’').replace(/&mdash;/g, '—').replace(/\s+/g, ' ');
}

// THE MENU'S REFERENCE LINE NAMES WHAT REFERENCE HOLDS (guides audit, 16 Dec 2026). guide-app-parity.test.mjs holds
// the Pages and Latest lines to the menu; the Reference line was held to nothing, and it lost the 📖 Glossary the day the
// menu gained it (v26.89). The menu's own markup is the source: its guides (NAV_GUIDES, named as a
// group), and the rows it adds after them, each by its emoji and title, in the menu's order.
test('staff guide: the menu\'s Reference line names everything Reference holds, in its order', async () => {
    const markup = readFileSync(new URL('../nav-panel-markup.js', import.meta.url), 'utf8');
    // Every button row but Travel's (its own zone, above Reference), whatever attributes follow its class.
    const extras = [...markup.matchAll(/<li><button type="button" class="nav-panel-link (?!nav-panel-link--travel)[^"]*"[^>]*><span aria-hidden="true">([^<]+)<\/span>\$\{words\('([^']+)'/g)]
        .map(m => `${m[1]} ${m[2]}`);
    expect(extras, 'premise: the menu adds the Glossary and App Notices after the guides').toEqual(['📖 Glossary', '📣 App Notices']);
    const line = staffGuideLine('data-menu-reference');
    const order = ['every guide', ...extras].map(w => ({ w, at: line.indexOf(w) }));
    expect(order.filter(o => o.at < 0).map(o => o.w), `the Reference line "${line}" leaves out`).toEqual([]);
    expect(order.map(o => o.at), `the Reference line names them out of the menu's order: "${line}"`).toEqual(order.map(o => o.at).sort((a, b) => a - b));
});

// "TAP A DAY" NAMES EVERY BUTTON THE DAY PANEL CAN SHOW (guides audit, 16 Dec 2026). Step 4 listed Pay estimate and
// Leave dates; 👥 Who's on with me shipped at v27.21 and never reached the guide. The panel's actions are one row in
// index.html (#dayDetailActions), so each one's label is read from there.
test('staff guide: "Tap a day" names every button the day panel can show', async () => {
    const index = readFileSync(new URL('../index.html', import.meta.url), 'utf8').replace(/<!--[\s\S]*?-->/g, ' ');
    const row = index.match(/<div class="day-detail-actions" id="dayDetailActions">([\s\S]*?)<\/div>/)?.[1] ?? '';
    // A label's words, not its emoji: a tile or icon the reader is not read (`aria-hidden`) is dropped first.
    const labels = [...row.matchAll(/<(a|button)\b[^>]*>([\s\S]*?)<\/\1>/g)]
        .map(m => m[2].replace(/<span\b[^>]*aria-hidden="true"[^>]*>[\s\S]*?<\/span>/g, '').replace(/<[^>]+>/g, '').trim());
    expect(labels.length, `premise: the panel's actions are read (${labels.join(', ')})`).toBeGreaterThanOrEqual(3);
    const step = staffGuideLine('data-day-actions');
    expect(labels.filter(l => !step.includes(l)), `"Tap a day" step 4 ("${step}") leaves out`).toEqual([]);
});

// THE PAY GUIDE'S RATES WEAR THE PAY PAGE'S BADGES (v25.82). Every rate in the guide was the same red
// word, while the Pay page draws each as a pill in its row's colours (paycalc.css `.rate-badge` and the
// `.badge-*` beside it), so a reader could not match a row here to the row on the page by sight. Read
// off the Pay page's own badges — built from its classes on the page itself, as the Night key test
// below does — and compared within the same whisker as the buttons above: the guides restate the
// colours, because they load none of the app's tokens. The edge is an inset ring on both sides, so it
// is read off the box-shadow, never a border Satin does not draw.
test('pay guide: each rate wears the colours of its row\'s badge on the Pay page', async ({ page }) => {
    const KINDS = ['sat', 'sun', 'bh', 'ot', 'rdw', 'box', 'peer'];
    // AS PAINTED (test audit, gaps closed 22 Dec 2026): each colour was read off a canvas with its alpha thrown away, so a
    // rate whose ink had faded to an eighth (`#8f300020`) matched the Pay page's solid ink and passed. The fill is read on
    // white paper, and the ink and the edge on the fill they are drawn on (helpers.js → paintedColour).
    /** @param {{ fill: string, ink: string, edge: string }} look @param {'fill'|'ink'|'edge'} part */
    const painted = (look, part) => paintedColour(page, part === 'fill' ? [look.fill] : [look.fill, look[part]]);
    await page.goto('/paycalc.html');
    const app = await page.evaluate((kinds) => kinds.map(k => {
        const el = document.createElement('span');
        el.className = `rate-badge badge-${k}`;
        el.textContent = '1.25×';
        document.body.append(el);
        const c = getComputedStyle(el);
        return { fill: c.backgroundColor, ink: c.color, edge: (c.boxShadow.match(/^(?:oklab|oklch|rgba?|color)\([^)]*\)/) ?? ['none'])[0] };
    }), KINDS);
    await page.goto('/paycalc-guide.html');
    // Every rate names its badge: one without a modifier would fall back to the plain pill unseen.
    expect(await page.locator('.pay-rate:not([class*="pay-rate--"])').count(), 'a rate with no badge colour').toBe(0);
    for (const [i, k] of KINDS.entries()) {
        const guide = await page.locator(`.pay-rate--${k}`).first().evaluate(el => {
            const c = getComputedStyle(el);
            return { fill: c.backgroundColor, ink: c.color, edge: (c.boxShadow.match(/^(?:oklab|oklch|rgba?|color)\([^)]*\)/) ?? ['none'])[0] };
        });
        expect(guide.edge, `${k}: premise: the guide's rate has an edge to read`).not.toBe('none');
        expect(app[i].edge, `${k}: premise: the Pay page's badge has an edge to read`).not.toBe('none');
        for (const part of /** @type {const} */ (['fill', 'ink', 'edge'])) {
            const [g, a] = [await painted(guide, part), await painted(app[i], part)];
            const off = Math.max(...g.map((v, j) => Math.abs(v - a[j])));
            expect(off, `${k}: the guide's ${part} ${g} — the Pay page's ${a}`).toBeLessThanOrEqual(24);
        }
    }
});

// THE KEY DRAWS EACH KIND AS SATIN'S CALENDAR DOES (whole-app review, Nov 2026; Satin only since 2.7). A key that does not
// match the calendar beside it teaches a badge the Calendar never shows: the Satin calendar draws each kind as a TILE,
// its tint, its edge, its ink, and Rest outlined and empty (SATIN_DESIGN_LANGUAGE.md §3.2). Night, once the one
// outlined badge, is a tile like the rest.
test('staff guide: the badge key draws each kind as a tile, Rest outlined and empty', async ({ page }) => {
    const look = (/** @type {string} */ sel) => page.locator(sel).first().evaluate(el => {
        const c = getComputedStyle(el);
        // The inset ring's colour is the shadow's first token; with no ring, the fill against itself: 1.
        const ring = (c.boxShadow.match(/^(?:oklab|oklch|rgba?|color)\([^)]*\)/) ?? [c.backgroundColor])[0];
        return { fill: c.backgroundColor, ink: c.color, border: c.borderTopStyle, edge: c.boxShadow, ring };
    });
    await page.goto('/staff-guide.html');
    const night = await look('.badge-grid .sb-night');
    expect(night.border, 'no CSS border: the edge is an inset that takes no room').toBe('none');
    expect(night.edge, 'its edge').not.toBe('none');
    expect(night.fill, 'a tint, not white').not.toBe('rgb(255, 255, 255)');
    expect(night.fill, 'and not its ink filled solid').not.toBe(night.ink);
    const rest = await look('.badge-grid .sb-rest');
    expect(rest, 'Rest is outlined and empty').toMatchObject({ fill: 'rgb(255, 255, 255)', border: 'none' });
    // OUTLINED was never asked (test audit, 22 Dec 2026): white, with no CSS border, is also a Rest badge with no edge
    // at all — a white box on the white page, which passed. Its edge is the inset ring the tiles wear, and it has to show
    // against the badge's own white: "visible at all", as a section's hairline is held (1.61:1 measured).
    expect(rest.edge, 'Rest\'s outline is an inset ring').toMatch(/inset/);
    const edgeOnFill = await paintedContrast(page, [rest.fill, rest.ring], [rest.fill]);
    expect(edgeOnFill, `Rest's outline against its white is ${edgeOnFill.toFixed(2)}:1`).toBeGreaterThan(1.3);
    // …and it stays the size of the filled badges beside it: its padding gives back the edge.
    const heights = await page.locator('.badge-grid .sb').evaluateAll(els => els.map(e => Math.round(e.getBoundingClientRect().height)));
    expect(new Set(heights).size, `the key's badges are one height: ${heights}`).toBe(1);
});

// THE BANNER'S TITLE HAS THE MARGIN ITS OWN RULE GIVES IT (whole-app review, Nov 2026). It is an h2 and the first of its
// own wrapper, so the section headings' `h2:first-of-type { margin-top: 4px }` — the same weight, written later — beat
// the banner's `margin: 0` on screen, and the Admin Guide banner stood 4px taller than written (paper zeroed both).
test('staff guide: the Admin Guide banner\'s title has no top margin', async ({ page }) => {
    for (const width of [375, 900]) {
        await page.setViewportSize({ width, height: 800 });
        await page.goto('/staff-guide.html');
        const title = page.locator('.guide-header:visible h2');
        await expect(title, 'premise: one banner is on screen — the Admin Guide\'s').toHaveCount(1);
        expect(await title.evaluate(h => getComputedStyle(h).marginTop), `the banner title's top margin at ${width}px`).toBe('0px');
    }
});

// A GRID TRACK IS ONLY AS NARROW AS ITS WIDEST CHILD ALLOWS (css-tokens.md), on the document guides (whole-app review,
// Nov 2026). `.cols` had bare `1fr` tracks, so with the text enlarged one child that will not shrink — the Staff Guide's
// two-column badge key — widened the column past a phone's edge, and everything in it ran off the right. The text
// is scaled as Android's font scale scales it (`scaleText`): every size multiplied, the viewport left alone.
// The guides' 13px label size (v26.24) raised two floors of their own, found at 360px and 320px rather than at 375:
// the Shift Types table's narrowest width (its middle column's longest word, at 1.5× — the table ran 17px past a
// 360px phone) and the tips' grid, which had no rule to stack and ran past a 320px one. Hence three widths, and the
// tips and badges read with the prose.
test('staff guide: enlarged text does not widen the column past a phone @layout', async ({ page }) => {
    for (const width of [375, 360, 320]) {
        await page.setViewportSize({ width, height: 800 });
        await page.goto('/staff-guide.html');
        await page.evaluate(() => document.fonts.ready);
        await scaleText(page, 1.5);
        const m = await page.evaluate(() => {
            const vw = document.documentElement.clientWidth;
            const cols = /** @type {HTMLElement[]} */ ([...document.querySelectorAll('.cols')]);
            return {
                tracks: cols.map(c => ({ track: parseFloat(getComputedStyle(c).gridTemplateColumns), box: c.getBoundingClientRect().width })),
                past: [...document.querySelectorAll('.cols p, .cols h2, .cols table, .cols .info, .cols .nav-tip, .cols .badge-item')]
                    .filter(el => el.getBoundingClientRect().right > vw + 1).map(el => `${el.tagName.toLowerCase()}.${el.className}`),
                scroll: document.documentElement.scrollWidth - vw,
            };
        });
        expect(m.tracks.length, `${width}px: premise: the guide's columns are where this test reads them`).toBeGreaterThan(0);
        for (const { track, box } of m.tracks) {
            expect(track, `${width}px: a column's track is ${track}px in its ${box}px box`).toBeLessThanOrEqual(box + 0.5);
        }
        expect(m.past, `${width}px: paragraphs, headings, tables, notes, tips and badges running past the screen's edge`).toEqual([]);
        expect(m.scroll, `${width}px: the page scrolls sideways`).toBeLessThanOrEqual(0);
    }
});

// ENLARGED TEXT RUNS NOTHING PAST A PHONE'S EDGE, ON ANY GUIDE (v26.26, owner: "Fix all"). The test above holds the
// Staff Guide's columns; this one reads every element AND every run of text on every guide, because a word wider than
// its box overflows it without moving the box, so a test of boxes alone cannot see it. What it found on main: the
// Rangers guide's status badges, which were `nowrap` — 43px past a 320px phone at 1.5×, 3px past a 360px one, 2px past
// 320px at 1.3× — and FIP's "Amsterdam/Rotterdam/Antwerp", one 292px word in a 260px box. What scrolls sideways on
// purpose (the chip bar, FIP's fare table) holds its own overflow, so text inside one is its business; the page's own
// wrappers never count as holding it, or a clip on <body> would hide exactly what this looks for. Every <details> is open.
// AND ANDROID'S LARGEST TEXT, 2×, ON A 360PX PHONE (owner's call on the guides check, 16 Dec 2026): it ran four guides 17–27px
// sideways and cut words out of the Railcard's gotchas. At 320px a word longer
// than its line now breaks, so that phone is held to 2× as well (27 Dec 2026).
for (const { file } of GUIDE_PAGES) {
    test(`${file}: enlarged text runs nothing past a phone's edge, not a box and not a word @layout`, async ({ page }) => {
        for (const [width, k] of [[375, 1.5], [360, 1.5], [360, 2], [320, 1.5], [320, 1.3], [320, 2]]) {
            await page.setViewportSize({ width, height: 800 });
            await page.goto(`/${file}`);
            await page.evaluate(() => document.fonts.ready);
            await page.evaluate(() => document.querySelectorAll('details').forEach(d => { d.open = true; }));
            await scaleText(page, k);
            const m = await page.evaluate(() => {
                const vw = document.documentElement.clientWidth;
                /** @param {Element} e */
                const held = e => {
                    for (let p = e.parentElement; p && p !== document.body; p = p.parentElement) {
                        if (getComputedStyle(p).overflowX !== 'visible') return true;
                    }
                    return false;
                };
                /** @param {Element} e */
                const name = e => `${e.tagName.toLowerCase()}${[...e.classList].map(c => `.${c}`).join('')}`;
                const past = new Set();
                let texts = 0;
                for (const e of document.querySelectorAll('body *')) {
                    const r = e.getBoundingClientRect();
                    if (r.width > 0 && r.right > vw + 0.5 && !held(e)) past.add(`${name(e)} «${(e.textContent ?? '').trim().slice(0, 40)}»`);
                }
                const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
                for (let n = walker.nextNode(); n; n = walker.nextNode()) {
                    const el = n.parentElement;
                    if (!el || !(n.textContent ?? '').trim() || held(el)) continue;
                    const range = document.createRange();
                    range.selectNodeContents(n);
                    const rects = [...range.getClientRects()].filter(r => r.width > 0);
                    if (rects.length) texts++;
                    if (rects.some(r => r.right > vw + 0.5)) past.add(`text in ${name(el)} «${(n.textContent ?? '').trim().slice(0, 40)}»`);
                    // …nor past its own card (27 Dec 2026: a badge's words ran 20px out of their box, still on the screen). 4px is the Railcard's
                    // "04:30–09:29", a time kept whole, at 2× on a 320px phone.
                    const card = el.closest('.badge-item, .rc, .rr-card, .card, .act-list'), edge = card?.getBoundingClientRect().right ?? vw;
                    if (rects.some(r => r.right > edge + 4)) past.add(`text past its card in ${name(el)} «${(n.textContent ?? '').trim().slice(0, 40)}»`);
                }
                return { past: [...past], texts, scroll: document.documentElement.scrollWidth - vw };
            });
            expect(m.texts, `premise: ${file}'s text is read at all`).toBeGreaterThan(50);
            expect(m.past, `${file} at ${width}px, ${k}× text: what runs past the screen's edge`).toEqual([]);
            expect(m.scroll, `${file} at ${width}px, ${k}× text: the page scrolls sideways`).toBeLessThanOrEqual(0);
        }
    });
}

// A RANGERS STATUS BADGE WRAPS ITS OWN WORDS ONLY WHEN IT MUST, AND WRAPS CLEANLY (v26.26). At the ordinary size every
// badge is one line at every width — including the key's, which sit in flex rows that shrink their items when short of
// room, so they must not shrink (`.key-item .pill`). Under large text on a narrow phone the long ones wrap: never with a
// line starting on the "·", never with a month parted from its year (the `&nbsp;`s in the markup), and as a rounded
// rectangle, not a bubble — the 1em corner, where 999px rounds a two-line badge's ends into half-circles. The Marylebone
// and Chiltern badges too, since they lost `nowrap` (guides audit, 16 Dec 2026): never a glyph alone on a line.
test('rangers: a status badge keeps to one line at the ordinary size, and wraps cleanly under large text', async ({ page }) => {
    const read = () => page.evaluate(() => [...document.querySelectorAll('.pill, .myb-status, .ch-status')].map(p => {
        const s = getComputedStyle(p);
        const lh = parseFloat(s.lineHeight);
        /** @type {string[]} */
        const lines = [];
        let top = NaN;
        const walker = document.createTreeWalker(p, NodeFilter.SHOW_TEXT);
        for (let n = walker.nextNode(); n; n = walker.nextNode()) {
            const t = n.textContent ?? '';
            for (let i = 0; i < t.length; i++) {
                const r = document.createRange();
                r.setStart(n, i);
                r.setEnd(n, i + 1);
                const b = r.getClientRects()[0];
                if (!b) continue;
                if (!(Math.abs(b.top - top) < lh / 2)) { lines.push(''); top = b.top; }
                lines[lines.length - 1] += t[i];
            }
        }
        const h = p.getBoundingClientRect().height;
        return { text: (p.textContent ?? '').replace(/\u00a0/g, ' ').trim(),
            lines: lines.map(l => l.replace(/\u00a0/g, ' ').trim()),
            bubble: parseFloat(s.borderTopLeftRadius) >= h / 2 };
    }));
    await page.goto('/rangers-guide.html');
    await page.evaluate(() => document.fonts.ready);
    for (const width of [320, 390, 1280]) {
        await page.setViewportSize({ width, height: 800 });
        const pills = await read();
        expect(pills.length, 'premise: the badges are where this test reads them').toBeGreaterThan(10);
        expect(pills.filter(p => p.lines.length !== 1).map(p => p.text),
            `${width}px at the ordinary size: badges on more than one line`).toEqual([]);
    }
    await page.setViewportSize({ width: 320, height: 800 });
    await scaleText(page, 1.5);
    const wrapped = (await read()).filter(p => p.lines.length > 1);
    expect(wrapped.length, 'premise: at 1.5× on a 320px phone the long badges wrap').toBeGreaterThan(5);
    for (const p of wrapped) {
        expect(p.lines.filter(l => l.startsWith('·')), `"${p.text}": a line that starts on the "·"`).toEqual([]);
        expect(p.lines.filter(l => /^[✓⊘⚠]$/.test(l) || /[✓⊘⚠]$/.test(l)), `"${p.text}": a glyph parted from its word`).toEqual([]);
        expect(p.lines.filter(l => /\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)$/.test(l)),
            `"${p.text}": a month parted from its year`).toEqual([]);
        expect(p.bubble, `"${p.text}" wraps to ${p.lines.length} lines with fully round ends — a bubble`).toBe(false);
    }
});

// The ← had no hover on four guides, and on the Railcard guide that page's `a:hover` (amber, meant for
// links in the text) reached it — amber on navy, ~3.3:1 (desktop audit, Nov 2026). In Satin the ‹ is a quiet circle on
// the navy, and a mouse over it deepens the circle as it does the card pages' menu button, its words staying white. Read
// off the rendered control under a real mouse (found at the move, 2.7: the circle had no hover at all).
test('guides: the ‹ answers a mouse with one hover on every guide, never a page\'s link colour', async ({ page }, info) => {
    test.skip(isTouchProject(info), 'a hover is a fine pointer\'s');
    for (const guide of GUIDE_PAGES.map(p => p.file.replace(/\.html$/, ''))) {
        await page.goto(`/${guide}.html`);
        const back = page.locator('.page-header .btn-back');
        const rest = await back.evaluate(el => getComputedStyle(el).backgroundColor);
        await back.hover();
        await expect.poll(() => back.evaluate(el => getComputedStyle(el).backgroundColor), { message: `${guide}: the ‹ on hover` }).toBe('rgba(255, 255, 255, 0.16)');
        expect(rest, `${guide}: premise: the circle deepens from its resting fill`).not.toBe('rgba(255, 255, 255, 0.16)');
        expect(await back.evaluate(el => getComputedStyle(el).color), `${guide}: its words stay white`).toBe('rgb(255, 255, 255)');
    }
});

// THE CHIPS AND THE ⤓ ANSWER A MOUSE TOO (guides check, 16 Dec 2026). Both had hovers in guide-shell.css that Satin's rules
// outranked from v29.24, so under a mouse an unchosen chip and the ⤓ changed nothing at all; "every hover waits for a mouse"
// (below) checked only that each hover was GATED, never that one still showed. Read off the rendered control: an unchosen
// chip takes a navy tint and edge, the ⤓ deepens, and the chosen chip is not repainted by a hover.
test('guides: an unchosen section chip and the ⤓ answer a mouse on every guide, and the chosen chip keeps its look', async ({ page }, info) => {
    test.skip(isTouchProject(info), 'a hover is a fine pointer\'s');
    // One column, at the top of the page: there the bar's spy lights the first chip and keeps it lit while nothing scrolls.
    await page.setViewportSize({ width: 390, height: 900 });
    /** @param {import('@playwright/test').Locator} loc */
    const look = (loc) => loc.evaluate(el => { const s = getComputedStyle(el); return `${s.backgroundColor} | ${s.boxShadow} | ${s.color}`; });
    const settled = () => page.evaluate(() => Promise.all(document.getAnimations().map(a => a.finished.catch(() => {}))));
    for (const guide of GUIDE_PAGES.map(p => p.file.replace(/\.html$/, ''))) {
        await page.goto(`/${guide}.html`);
        await page.mouse.move(0, 0);
        const chosen = page.locator('.chip-bar .chip[aria-current]');
        await expect(chosen, `${guide}: premise: the first chip is lit at the top of the page`).toHaveCount(1);
        const chip = page.locator('.chip-bar .chip:not([aria-current])').first();
        const pdf = page.locator('.sp-gdoor .btn-pdf');
        for (const [name, loc] of /** @type {Array<[string, import('@playwright/test').Locator]>} */ ([['an unchosen chip', chip], ['the ⤓', pdf]])) {
            await settled();
            const rest = await look(loc);
            await loc.hover();
            await expect.poll(() => look(loc), { message: `${guide}: ${name} changes nothing under a mouse (${rest})` }).not.toBe(rest);
            await page.mouse.move(0, 0);
            await expect.poll(() => look(loc), { message: `${guide}: ${name} goes back when the mouse leaves` }).toBe(rest);
        }
        // A hover never repaints a chosen control (css-tokens.md → "Hover never repaints a chosen control").
        await settled();
        const before = await look(chosen);
        await chosen.hover();
        await settled();
        await expect(chosen, `${guide}: premise: still the chosen chip`).toHaveCount(1);
        expect(await look(chosen), `${guide}: the chosen chip repainted under a mouse`).toBe(before);
        // And each hover is the control's own colour a shade deeper with its words still readable, not merely "a change"
        // (test audit, 22 Dec 2026: the checks above compare a control with its old self, never its words with its fill).
        await still(page);
        const faults = await hoverFaults(page, ['.chip-bar .chip:not([aria-current])', '.sp-gdoor .btn-pdf'], ['.chip-bar .chip[aria-current]']);
        expect(faults, `${guide}, under a mouse:\n  ${faults.join('\n  ')}`).toEqual([]);
    }
});

// "Search a country or operator — e.g. Spain, ÖBB, Railjet" was 418px of text in a 282px field at
// 390, so it read "— e.g. S…". The ellipsis stays as a safety net; this pins that it is not needed.
test('fip: the country search placeholder fits a 390px phone whole', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 900 });
    await page.goto('/fip-guide.html');
    await page.evaluate(() => document.fonts.ready);
    const fit = await page.locator('#countrySearch').evaluate(el => {
        const input = /** @type {HTMLInputElement} */ (el);
        const cs = getComputedStyle(input);
        const ctx = /** @type {CanvasRenderingContext2D} */ (document.createElement('canvas').getContext('2d'));
        ctx.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
        const box = /** @type {HTMLElement} */ (input.parentElement);
        return {
            text: ctx.measureText(input.placeholder).width,
            // From the BORDER box, never `clientWidth`: Chromium 158 reports a text input's clientWidth without its
            // padding (280 where it was 354, on the same 358px field), so subtracting the padding from it took the
            // padding off twice and read a field 74px narrower than the one drawn.
            room: input.offsetWidth - parseFloat(cs.borderLeftWidth) - parseFloat(cs.borderRightWidth)
                - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight),
            // What the field's room is made of, so a failure says which part moved (a browser's own layout change,
            // Chromium 158): its boxes, its padding and sizing, and the row it sits in.
            why: `offsetWidth ${input.offsetWidth} · clientWidth ${input.clientWidth} · width ${cs.width} · padding ${cs.paddingLeft}/${cs.paddingRight} `
               + `· box-sizing ${cs.boxSizing} · font ${cs.fontSize} ${cs.fontFamily.split(',')[0]} · parent ${box.clientWidth} (${getComputedStyle(box).display})`,
        };
    });
    expect(fit.text, `placeholder is ${fit.text}px in a ${fit.room}px field — ${fit.why}`).toBeLessThanOrEqual(fit.room);
});

// Side by side at 390 each "What you get" card was 174px wide — ~22 characters of 12px text a line.
test('fip: the "What you get" cards stack on a phone and pair on a wider screen', async ({ page }) => {
    const boxes = () => page.locator('.two-up .card').evaluateAll(cards =>
        cards.map(c => { const r = c.getBoundingClientRect(); return { x: Math.round(r.left), y: Math.round(r.top), bottom: Math.round(r.bottom) }; }));
    await page.setViewportSize({ width: 390, height: 900 });
    await page.goto('/fip-guide.html');
    const phone = await boxes();
    expect(phone).toHaveLength(2);
    expect(phone[1].x, 'one column: same left edge').toBe(phone[0].x);
    expect(phone[1].y, 'one column: the second card is below the first').toBeGreaterThanOrEqual(phone[0].bottom);

    await page.setViewportSize({ width: 800, height: 900 });
    await page.goto('/fip-guide.html');
    const wide = await boxes();
    expect(wide[1].y, 'a pair: same top edge').toBe(wide[0].y);
    expect(wide[1].x).toBeGreaterThan(wide[0].x);
});
test('fip: only a box\'s own title stands on a line of its own', async ({ page }) => {
    // `:first-child` counts elements, not words, so "… compulsory on <strong>night trains</strong>" in a later part of
    // a box was lifted out of its sentence onto its own line, in the title's colour (guides pass 3, 25 Dec 2026).
    await page.goto('/fip-guide.html');
    const lifted = await page.locator('.box strong').evaluateAll(all => all
        .filter(s => getComputedStyle(s).display === 'block' && !s.parentElement.classList.contains('box'))
        .map(s => s.textContent.slice(0, 40)));
    expect(lifted, 'a bold phrase inside a sentence stays in it').toEqual([]);
});

// The three guides that close with a back link each drew a different one: railcard centred, plain
// and 38px tall; rangers left and bold; FIP a full-width text button reading "Back to roster" above
// its disclaimer. One shared recipe now (guide-shell.css), one wording, the last thing on the page.
test('guides: the footer back link is one control with one wording on every guide', async ({ page }) => {
    const seen = [];
    for (const guide of cardGuides().map(p => p.file.replace(/\.html$/, ''))) {
        await page.goto(`/${guide}.html`);
        const links = page.locator('main a').filter({ hasText: /Back to (calendar|roster)/ });
        await expect(links, `${guide}: exactly one footer back link`).toHaveCount(1);
        const link = links.first();
        await expect(link).toHaveClass('guide-back-link');
        await expect(link).toHaveText('← Back to calendar');
        await expect(link).toHaveAttribute('href', './');
        await link.scrollIntoViewIfNeeded();
        const m = await link.evaluate(a => {
            const r = a.getBoundingClientRect();
            const main = /** @type {HTMLElement} */ (a.closest('main'));
            const mr = main.getBoundingClientRect();
            const cs = getComputedStyle(main);
            const left = mr.left + parseFloat(cs.paddingLeft), right = mr.right - parseFloat(cs.paddingRight);
            const s = getComputedStyle(a);
            return {
                height: r.height,
                centreOffset: Math.abs((r.left + r.right) / 2 - (left + right) / 2),
                last: a === main.lastElementChild,
                style: [s.display, s.fontSize, s.fontWeight, s.textDecorationLine].join(' '),
            };
        });
        expect(m.height, `${guide}: 44px touch target`).toBeGreaterThanOrEqual(44);
        expect(m.centreOffset, `${guide}: centred under the column`).toBeLessThanOrEqual(1);
        expect(m.last, `${guide}: the last thing on the page`).toBe(true);
        seen.push(m.style);
    }
    expect(new Set(seen).size, `one recipe, got: ${seen.join(' | ')}`).toBe(1);
});

// THE FOOTER LINK GOES WHERE THE ARROW GOES (owner, Nov 2026). It ignored `?from=` while the header's ← obeyed
// it, so a guide opened from Admin offered "← Back to calendar" at its foot and Admin at its head. It now names
// the page the arrow names; a missing, the calendar's or a crafted `from` leaves it as authored.
test('guides: the footer back link follows ?from= as the header arrow does', async ({ page }) => {
    for (const guide of cardGuides().map(p => p.file.replace(/\.html$/, ''))) {
        const link = page.locator('main a.guide-back-link');
        for (const [from, text, href] of [
            ['admin.html', '← Back to Admin', './admin.html'],
            ['paycalc.html', '← Back to Pay Calculator', './paycalc.html'],
            ['index.html', '← Back to calendar', './'],
            ['https://evil.example/x', '← Back to calendar', './'],
            ['', '← Back to calendar', './'],
        ]) {
            await page.goto(`/${guide}.html${from ? `?from=${encodeURIComponent(from)}` : ''}`);
            await expect(link, `${guide} from "${from}": the footer's words`).toHaveText(text);
            await expect(link, `${guide} from "${from}": the footer's destination`).toHaveAttribute('href', href);
            await expect(page.locator('.page-header .btn-back'), `${guide} from "${from}": the arrow agrees`).toHaveAttribute('href', href);
            // One name for each destination: the arrow's spoken label is the footer's words.
            await expect(page.locator('.page-header .btn-back'), `${guide} from "${from}": the arrow's label agrees`)
                .toHaveAttribute('aria-label', text.replace(/^← /, ''));
        }
    }
});

// GOING BACK IS GOING BACK (Nov 2026). The drawer opens a guide by REPLACING its own history entry, so a ← that
// LINKED to Admin left Admin, guide, Admin in the history, and the phone's Back from Admin landed on the guide
// again. Where the page before is the one the arrow names, both back links now step back to it instead. Where
// that is not certain — no page before, or a reader who has moved within the guide since — they follow the link.
/** The DRAWER's history dance, as a phone meets it: a computer's window is narrowed under Satin's rail, beside which the
 *  menu is never opened, so it pushes no entry to replace — a rail click navigates at once, `?from=` and all
 *  (nav-panel.js, "a plain click with no pushed entry (the rail) goes now, carrying `from`").
 *  @param {import('@playwright/test').Page} page */
async function drawerNotRail(page) {
    const size = page.viewportSize();
    if (size && size.width >= RAIL_MIN_WIDTH) await page.setViewportSize({ width: RAIL_MIN_WIDTH - 100, height: size.height });
}

test('guides: the back links step back to the page that opened the guide, not forward to a copy of it', async ({ page }) => {
    await drawerNotRail(page);
    await seedSession(page);
    for (const control of ['.page-header .btn-back', 'main a.guide-back-link']) {
        await page.goto('/admin.html');
        const opened = await page.evaluate(() => history.length);
        await (await openGuideLink(page, 'Railcard Guide')).click();
        await page.waitForURL(/railcard-guide\.html\?from=admin\.html/, { timeout: 4000 });
        await expect(page.locator('.page-header .btn-back')).toHaveAttribute('href', './admin.html');
        const onGuide = await page.evaluate(() => history.length);
        expect(onGuide, `premise: the drawer replaced its own entry with the guide (${control})`).toBeLessThanOrEqual(opened + 1);
        await page.locator(control).click();
        await page.waitForURL(/\/admin\.html/, { timeout: 4000 });
        expect(await page.evaluate(() => history.length), `${control}: no new Admin was pushed on top of the guide`).toBe(onGuide);
        // …so the phone's Back from here does not land on the guide again.
        await page.goBack().catch(() => null);
        expect(page.url(), `${control}: Back from Admin went to the guide again`).not.toMatch(/railcard-guide/);
    }
});

// …AND FROM A PAGE'S OWN LINK TO ITS GUIDE (guides check, 16 Dec 2026). The Pay Calculator links its guide from its footer
// and its About panel, with no `?from=`, and the guide's authored ‹ is the Pay Calculator itself. guide-back.js stepped
// back only when `from` named the page, so here the ‹ pushed a second Pay over the guide and the phone's Back from it
// landed on the guide again. The link is followed as a link is — a navigation that pushes the guide and leaves Pay as
// the referrer.
test('guides: a guide opened by its page\'s own link steps back to that page, with no ?from=', async ({ page }) => {
    await seedSession(page);
    await page.goto('/paycalc.html');
    const onPay = await page.evaluate(() => history.length);
    await page.evaluate(() => { location.href = './paycalc-guide.html'; });
    await page.waitForURL(/\/paycalc-guide\.html$/, { timeout: 4000 });
    await expect(page.locator('.page-header .btn-back')).toHaveAttribute('href', './paycalc.html');
    const onGuide = await page.evaluate(() => history.length);
    expect(onGuide, 'premise: the link pushed the guide on top of Pay').toBe(onPay + 1);
    await page.locator('.page-header .btn-back').click();
    await page.waitForURL(/\/paycalc\.html/, { timeout: 4000 });
    expect(await page.evaluate(() => history.length), 'no second Pay was pushed on top of the guide').toBe(onGuide);
    await page.goForward();
    await page.waitForURL(/\/paycalc-guide\.html$/, { timeout: 4000 });
});

test('guides: with no page before, another page before, or after a move within the guide, the back links follow their link', async ({ page }) => {
    await drawerNotRail(page);
    // A direct visit: nothing to step back to, so the arrow navigates to Admin as a link does.
    await page.goto('/railcard-guide.html?from=admin.html');
    const before = await page.evaluate(() => history.length);
    await page.locator('.page-header .btn-back').click();
    await page.waitForURL(/\/admin\.html/, { timeout: 4000 });
    expect(await page.evaluate(() => history.length), 'the link was followed').toBe(before + 1);

    // The page before is not the one the arrow names: a step back would land on the wrong page.
    await seedSession(page);
    await page.goto('/admin.html');
    await page.evaluate(() => { location.href = './railcard-guide.html?from=paycalc.html'; });
    await page.waitForURL(/railcard-guide\.html\?from=paycalc\.html/, { timeout: 4000 });
    await page.locator('.page-header .btn-back').click();
    await page.waitForURL(/\/paycalc\.html/, { timeout: 4000 });

    // Opened from Admin, then a country link: one step back would only go back a country.
    await page.goto('/admin.html');
    await (await openGuideLink(page, 'FIP Travel Guide')).click();
    await page.waitForURL(/fip-guide\.html\?from=admin\.html/, { timeout: 4000 });
    await page.locator('.country-jump a[href="#country-fr"]').click();
    await expect(page).toHaveURL(/#country-fr$/);
    const moved = await page.evaluate(() => history.length);
    await page.locator('main a.guide-back-link').click();
    await page.waitForURL(/\/admin\.html/, { timeout: 4000 });
    expect(await page.evaluate(() => history.length), 'the link was followed, not one step back').toBe(moved + 1);
});

// ONE UNDER A MOUSE TOO (whole-app review, Nov 2026). The recipe above was one at rest and three when
// hovered, because each page's own `a:hover` reached the link: amber words on Railcard, a gold underline
// on FIP, nothing at all on Rangers. Read off the rendered link, at rest and under a real mouse.
test('guides: the footer back link answers a mouse the same way on every guide', async ({ page }, info) => {
    test.skip(isTouchProject(info), 'a hover is a fine pointer\'s');
    const seen = [];
    for (const guide of cardGuides().map(p => p.file.replace(/\.html$/, ''))) {
        await page.goto(`/${guide}.html`);
        const link = page.locator('main a.guide-back-link');
        await link.scrollIntoViewIfNeeded();
        const look = () => link.evaluate(a => {
            const s = getComputedStyle(a);
            return `words ${s.color}, underline ${s.textDecorationColor}`;
        });
        await page.mouse.move(0, 0);
        const rest = await look();
        await link.hover();
        const hovered = await look();
        expect(hovered, `${guide}: the link answers a mouse`).not.toBe(rest);
        // …AND ITS WORDS CAN STILL BE READ (test audit, 22 Dec 2026). "Not what it was, and the same on all three" passes
        // a hover that turns the words white on the guide's near-white page: one shared rule, so all three agree. The
        // link has no fill (hover-faults.js judges a fill), so its words are held to AA against the first ground behind
        // them, read while the mouse is still over it.
        const { ink, ground } = await link.evaluate(a => {
            // The first fill behind the words: the link has none of its own, so its parents are asked, and the page is white.
            let ground = 'rgb(255, 255, 255)';
            for (let up = /** @type {Element|null} */ (a); up; up = up.parentElement) {
                const c = getComputedStyle(up).backgroundColor;
                if (c !== 'transparent' && !/(^rgba\(0, 0, 0, 0\)$)|(\/ 0\)$)/.test(c)) { ground = c; break; }
            }
            return { ink: getComputedStyle(a).color, ground };
        });
        const readable = await paintedContrast(page, [ground, ink], [ground]);
        expect(readable, `${guide}: under a mouse the link's words are ${readable.toFixed(2)}:1 on the page`).toBeGreaterThanOrEqual(4.5);
        seen.push(`${rest} → ${hovered}`);
    }
    expect(new Set(seen).size, `one hover, got: ${seen.join(' | ')}`).toBe(1);
});

// ADDED TO THE HOME SCREEN, A GUIDE IS THE APP (iPhone audit, 7 Nov 2026). Each guide asked iOS to run
// it as an app with its own title and no manifest, so "Add to Home Screen" from a guide made a guide
// app: its own icon, its own storage, signed out. page-contract-parity reads the markup; this follows
// the link the browser follows, to the manifest it would install, and checks where that app starts.
test('guides: added to the Home Screen, every guide installs the app, under the app\'s name', async ({ page }) => {
    for (const guide of GUIDE_PAGES.map(p => p.file.replace(/\.html$/, ''))) {
        await page.goto(`/${guide}.html`);
        const seen = await page.evaluate(async () => {
            const link = /** @type {HTMLLinkElement|null} */ (document.querySelector('link[rel="manifest"]'));
            if (!link) return null;
            const m = await (await fetch(link.href)).json();
            return {
                start: new URL(m.start_url, link.href).pathname,
                scope: new URL(m.scope, link.href).pathname,
                label: document.querySelector('meta[name="apple-mobile-web-app-title"]')?.getAttribute('content'),
            };
        });
        expect(seen, `${guide}: no manifest link — an iPhone would install the guide as an app of its own`).not.toBeNull();
        expect(seen?.start, `${guide}: the install would open somewhere other than the Calendar`).toBe('/');
        expect(seen?.scope, `${guide}: the install would not cover the whole app`).toBe('/');
        expect(seen?.label, `${guide}: the home-screen icon would carry the guide's own name`).toBe('MYB Roster');
    }
});

// ...AND THE STAFF GUIDE'S iPHONE STEPS SAY WHERE TO STAND (iPhone audit, 7 Nov 2026). Followed on the
// guide itself, "Share → Add to Home Screen" added the guide; and on iOS 26 Safari keeps Share under •••.
test('staff guide: the iPhone install card says to add it from the Calendar, and where Share is on iOS 26', async ({ page }) => {
    await page.goto('/staff-guide.html');
    const card = page.locator('.install-card').filter({ hasText: 'iPhone' });
    await expect(card).toHaveCount(1);
    await expect(card).toContainText('On the roster’s Calendar page, not this guide');
    await expect(card).toContainText('Share (□↑) — on iOS 26 or later it is under •••');
    await expect(card).toContainText('→ Add to Home Screen');
});

// Every country and ferry card states when it was checked. guide-sources.test.mjs proves the line is
// PRESENT in the markup and that its date matches the register; this proves it is actually VISIBLE
// once the card is open — a static check cannot tell an evidence line from one a stylesheet hides.
// THE DATE IS READ FROM THE REGISTER, not written here (test audit, 7 Nov 2026 — UI-18): a literal
// 'Checked Aug 2026' would have broken this test the day a row was re-reviewed as the register asks.
// A card citing several rows shows the OLDEST `Reviewed` of them (guide-sources.test.mjs), so that is
// the date expected — taken over every row the card's own `data-guide-source` names, not the first alone.
test('fip: an opened country card shows its checked date', async ({ page }) => {
    const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const register = readFileSync(new URL('../docs/GUIDE_SOURCES.md', import.meta.url), 'utf8');
    await page.goto('/fip-guide.html');
    const ids = String(await page.locator('#country-cz').getAttribute('data-guide-source')).trim().split(/\s+/);
    // Columns: ID | Guide | Claim | Class | Reviewed | Next | Source — Reviewed is fifth.
    const reviewed = ids.map((id) => {
        const row = register.split('\n').find(l => l.startsWith(`| ${id} |`));
        expect(row, `the ${id} register row`).toBeTruthy();
        const r = String(row).split('|').slice(1, -1).map(c => c.trim())[4];
        expect(r, `${id}: a YYYY-MM Reviewed date`).toMatch(/^\d{4}-\d{2}$/);
        return r;
    }).sort()[0];
    const [year, month] = reviewed.split('-').map(Number);

    await page.locator('#country-cz').evaluate(el => { el.open = true; });
    const line = page.locator('#country-cz .country-reviewed');
    await expect(line).toBeVisible();
    await expect(line).toContainText(`Checked ${MONTHS[month - 1]} ${year}`);
});

// ── WHAT THE GUIDE STYLESHEETS OWE THE READER (whole-app fix, 10 Nov 2026) ───────────────────────────
// Each a fault in a guide's own stylesheet, invisible to the behaviour tests above, and measured on the
// rendered page. Larger text is modelled the way Android's setting works — every used font size
// multiplied, the viewport left alone (`scaleText`, helpers.js).

for (const [guide, row, label] of [['rangers-guide', '.rr-row', '.rr-lbl'], ['railcard-guide', '.rc-layer', '.rc-layer-lbl']]) {
    test(`${guide}: a row's label never runs into its value under larger text`, async ({ page }) => {
        // The label columns were fixed in pixels, sized for the default text: on a phone set larger,
        // DISCOUNTS ran 10px into its value at 1.3× and MARYLEBONE 3px into its sentence.
        for (const w of [360, 390]) for (const k of [1, 1.3]) {
            await page.setViewportSize({ width: w, height: 800 });
            await page.goto(`/${guide}.html`);
            await page.evaluate(() => document.fonts.ready);
            if (k !== 1) await scaleText(page, k);
            const worst = await page.evaluate(([row, label]) => {
                let found = { over: -Infinity, text: '', rows: 0 };
                for (const r of document.querySelectorAll(row)) {
                    const l = r.querySelector(label), v = l?.nextElementSibling;
                    if (!l || !v) continue;
                    found.rows++;
                    const range = document.createRange();
                    range.selectNodeContents(l);
                    const over = range.getBoundingClientRect().right - v.getBoundingClientRect().left;
                    if (over > found.over) found = { over, text: (l.textContent || '').trim(), rows: found.rows };
                }
                return found;
            }, [row, label]);
            // With no row read, the worst overrun is -Infinity, which is under 0: the rows must be found.
            expect(worst.rows, `premise: ${guide}'s labelled rows are where this test reads them`).toBeGreaterThan(3);
            expect(worst.over, `${worst.text} into its value at ${w}px, ${k}× text`).toBeLessThanOrEqual(0);
        }
    });
}

test('guides: each side of the page takes its own safe-area inset', async ({ page, browserName }) => {
    // `padding` runs top, right, bottom, left. The Rangers guide had the two side insets crossed, and
    // both source banners used the left inset on both sides — so a phone held on its side with a
    // cut-out on one edge padded the other. Only Chromium can emulate an inset (a DevTools call).
    test.skip(browserName !== 'chromium', 'safe-area emulation is a Chromium DevTools call');
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 0, left: 0, bottom: 0, right: 44 } });
    for (const { file, column } of cardGuides()) {
        const guide = file.replace(/\.html$/, '');
        await page.goto(`/${guide}.html`);
        // The column pads by its insets; Satin's door pads by them too, and the source banner, a tile, keeps its MARGIN off
        // them (found at the move, 2.7: both kept a plain 16px, so a cut-out on one edge covered their tiles).
        const [col, door, banner] = await page.evaluate((column) => [[column, 'padding'], ['.sp-gdoor', 'padding'], ['.source-banner', 'margin']].map(([sel, box]) => {
            const el = document.querySelector(sel);
            if (!el) return null;
            const cs = getComputedStyle(el);
            return [cs.getPropertyValue(`${box}-left`), cs.getPropertyValue(`${box}-right`)];
        }), column);
        expect(col, `${guide}: the content column`).toEqual(['16px', '44px']);
        // The door is centred over the column on a wide screen, so there it is held to clearing each inset.
        expect(parseFloat(door?.[0] ?? '0'), `${guide}: the door's left`).toBeGreaterThanOrEqual(16);
        expect(parseFloat(door?.[1] ?? '0'), `${guide}: the door's right, past the 44px cut-out`).toBeGreaterThanOrEqual(44);
        // The source banner's box takes the column's edges from 800px (guides check, 16 Dec 2026), so it is held as the door is.
        if (banner) {
            expect(parseFloat(banner[0]), `${guide}: the source banner's left`).toBeGreaterThanOrEqual(16);
            expect(parseFloat(banner[1]), `${guide}: the source banner's right, past the 44px cut-out`).toBeGreaterThanOrEqual(44);
        }
    }
    // …and on a phone held on its side, where the cut-out is: the door's and the source banner's own sides, exactly.
    await page.setViewportSize({ width: 740, height: 360 });
    let banners = 0;
    for (const { file } of GUIDE_PAGES) {
        await page.goto(`/${file}`);
        const door = await page.locator('.sp-gdoor').evaluate(el => [getComputedStyle(el).paddingLeft, getComputedStyle(el).paddingRight]);
        expect(door, `${file} on a phone on its side: the door`).toEqual(['16px', '44px']);
        const banner = page.locator('.source-banner');
        if (await banner.count()) {
            banners++;
            expect(await banner.evaluate(el => [getComputedStyle(el).marginLeft, getComputedStyle(el).marginRight]),
                `${file} on a phone on its side: the source banner`).toEqual(['16px', '44px']);
        }
    }
    // Asked only of a guide that has one — so one must: with the banner renamed, every check of it above was skipped.
    expect(banners, 'premise: at least one guide carries a source banner').toBeGreaterThan(0);
});

// …and so does the chip bar, below 800px, where the shell gave both its sides the LEFT inset (from 800px its sides
// are the column's own edges, each with its own inset already).
test('guides: on a phone the chip bar takes each side\'s own safe-area inset', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'safe-area emulation is a Chromium DevTools call');
    await page.setViewportSize({ width: 390, height: 800 });
    const cdp = await page.context().newCDPSession(page);
    for (const [left, right] of [[0, 44], [44, 0]]) {
        await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 0, left, bottom: 0, right } });
        for (const { file: guide } of GUIDE_PAGES) {
            await page.goto(`/${guide}`);
            const pad = await page.locator('.chip-bar').evaluate(el => [getComputedStyle(el).paddingLeft, getComputedStyle(el).paddingRight]);
            expect(pad, `${guide}, a ${left || right}px inset on the ${left ? 'left' : 'right'}`)
                .toEqual([`${Math.max(16, left)}px`, `${Math.max(16, right)}px`]);
        }
    }
});

// ── WITH NO SCRIPT, THE CHIP BAR NEVER PARKS UNDER THE HEADER (whole-app fix, 10 Nov 2026) ────────────────────
// The bar's sticky `top` is the header's height, which only the page's script measures; the stylesheet's own
// figure is a guess. Stuck at it with no script, the bar sat under the header's last 24–41px at 360–390px. No one
// guess fits every header, and with no script the chips do nothing anyway (a script wires them), so the bar
// stays where the page puts it.
test.describe('guides with JavaScript off', () => {
    test.use({ javaScriptEnabled: false });

    test('the chip bar never parks under the header, and is not pushed over the page', async ({ page }) => {
        const geo = () => page.evaluate(() => {
            const bar = /** @type {HTMLElement} */ (document.querySelector('.chip-bar'));
            const hdr = /** @type {HTMLElement} */ (document.querySelector('.page-header')).getBoundingClientRect();
            const at = bar.getBoundingClientRect();
            bar.style.position = 'static';   // where the page itself puts the bar
            const flow = bar.getBoundingClientRect().top;
            bar.style.position = '';
            return { hdrBottom: hdr.bottom, top: at.top, bottom: at.bottom, flow };
        });
        for (const { file: guide } of GUIDE_PAGES) {
            for (const width of [320, 390, 1280]) {
                await page.setViewportSize({ width, height: 800 });
                await page.goto(`/${guide}`);
                await page.evaluate(() => document.fonts.ready);
                const rest = await geo();
                expect(Math.abs(rest.top - rest.flow), `${guide} at ${width}px: at the top of the page the bar is moved from its place (${rest.top} against ${rest.flow})`)
                    .toBeLessThanOrEqual(0.5);
                await page.evaluate(() => window.scrollTo(0, 1500));
                const s = await geo();
                expect(s.bottom <= s.hdrBottom + 0.5 || s.top >= s.hdrBottom - 0.5,
                    `${guide} at ${width}px, scrolled: the bar (${s.top}–${s.bottom}px) is part-hidden under the header (ends ${s.hdrBottom}px)`).toBe(true);
            }
        }
    });
});

test('fip: a focused country row shows its whole ring, inside the card that clips it', async ({ page }) => {
    // The card clips its content (`overflow: hidden`) and the browser's own ring is drawn outside the
    // row, so keyboard focus showed a hairline with its corners cut off.
    await page.goto('/fip-guide.html');
    const row = page.locator('#country-fr > summary');
    await row.focus();
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Tab');
    const m = await row.evaluate(s => {
        const cs = getComputedStyle(s), card = getComputedStyle(/** @type {Element} */ (s.parentElement));
        // What the ring is drawn on: it sits inside the row, so the row's own fill, or the first one behind it.
        let ground = 'rgb(255, 255, 255)';
        for (let up = /** @type {Element|null} */ (s); up; up = up.parentElement) {
            const c = getComputedStyle(up).backgroundColor;
            if (c !== 'transparent' && !/(^rgba\(0, 0, 0, 0\)$)|(\/ 0\)$)/.test(c)) { ground = c; break; }
        }
        return { keyboard: s.matches(':focus-visible'), style: cs.outlineStyle, width: parseFloat(cs.outlineWidth),
            offset: parseFloat(cs.outlineOffset), corner: cs.borderTopLeftRadius, cardCorner: card.borderTopLeftRadius,
            clips: card.overflow, colour: cs.outlineColor, ground };
    });
    expect(m.keyboard).toBe(true);
    expect(m.clips, 'the card clips its row — why the ring must sit inside it').toBe('hidden');
    expect(m.style).toBe('solid');
    expect(m.width).toBeGreaterThanOrEqual(2);
    expect(m.offset + m.width, 'the ring is drawn inside the row').toBeLessThanOrEqual(0);
    expect(m.corner, 'the ringed row takes the card\'s corner, so the ring\'s own corners are not cut').toBe(m.cardCorner);
    // …AND IT CAN BE SEEN (test audit, gaps closed 22 Dec 2026): every line above is the ring's shape, and a ring in the
    // row's own white passed them all. A focus ring is a graphic that carries meaning: 3:1 on what it is drawn on (WCAG 1.4.11).
    const seen = await paintedContrast(page, [m.ground, m.colour], [m.ground]);
    expect(seen, `the ring (${m.colour}) on the row (${m.ground}) is ${seen.toFixed(2)}:1`).toBeGreaterThanOrEqual(3);
});

// A GUIDE'S LINKS ARE A LIST, NOT A PILE OF BUTTONS (owner's picture, 27 Dec 2026: "Have you done that for all the guides?"): FIP's
// two navy buttons, two grey ones and two loose links stood at six widths with six gaps, and the Staff Guide's Travel websites were
// six underlined lines. Every row fills its card and starts at one place, FIP's two lists stand side by side where there is room,
// and an ↗ means it leaves the app, so the call has none.
for (const [guide, rows] of /** @type {[string, number[]][]} */ ([['fip', [3, 3]], ['staff', [6]]])) {
    test(`${guide}: its links are lists of rows, one width and one left edge`, async ({ page }) => {
        for (const [width, k] of [[360, 1], [360, 1.3], [320, 2], [768, 1], [1280, 1]]) {
            await page.setViewportSize({ width, height: 780 });
            await page.goto(`/${guide}-guide.html`);
            await page.evaluate(() => document.fonts.ready);
            if (k !== 1) await scaleText(page, k);
            const lists = await page.locator('.act-list').evaluateAll(ls => ls.map(l => {
                const box = l.getBoundingClientRect(), name = document.getElementById(l.getAttribute('aria-labelledby') ?? '');
                const next = l.nextElementSibling?.getBoundingClientRect();
                return { top: Math.round(box.top), left: Math.round(box.left), right: Math.round(box.right), named: name?.textContent ?? '', below: next ? Math.round(next.top - box.bottom) : 99,
                    rows: [...l.querySelectorAll('a')].map(a => {
                        const r = a.getBoundingClientRect(), t = /** @type {Element} */ (a.querySelector('.act-name')).getBoundingClientRect(), tile = /** @type {Element} */ (a.querySelector('.act-tile'));
                        return { inset: Math.round(r.left - box.left), width: Math.round(r.width - box.width), height: r.height, words: Math.round(t.left - box.left),
                            tile: tile.scrollWidth <= tile.clientWidth, leaves: a.target === '_blank', arrow: !!a.querySelector('.act-out') };
                    }) };
            }));
            const at = `${width}px, ${k}× text`;
            expect(lists.map(l => l.rows.length), `${at}: premise: the lists it should have`).toEqual(rows);
            for (const l of lists) {
                expect(l.named, `${at}: a list says what it is`).not.toBe('');
                expect(l.below, `${at}: the words after it keep clear of the card`).toBeGreaterThanOrEqual(8);
                expect(new Set(l.rows.map(r => `${r.inset}/${r.width}`)).size, `${at}: every row fills its card`).toBe(1);
                expect(l.rows[0].inset, `${at}: …from edge to edge`).toBeLessThanOrEqual(1);
                if (k === 1) expect(new Set(l.rows.map(r => r.words)).size, `${at}: the names start at one place`).toBe(1);
                for (const r of l.rows) {
                    expect(r.height, `${at}: a finger's height`).toBeGreaterThanOrEqual(44);
                    expect(r.arrow, `${at}: an ↗ on what leaves the app, and on nothing else`).toBe(r.leaves);
                    expect(r.tile, `${at}: an icon stays in its tile`).toBe(true);
                }
            }
            if (lists.length > 1 && width > 640) expect(lists[1].top, `${at}: side by side`).toBe(lists[0].top);
            else if (lists.length > 1) expect(lists[1].left, `${at}: one under the other`).toBe(lists[0].left);
            expect(Math.max(...lists.map(l => l.right)), `${at}: nothing past the screen`).toBeLessThanOrEqual(width);
        }
    });
}

// THE v31.55 RULES NOTHING ELSE HELD (each was broken on purpose, 27 Dec 2026, and no test noticed).
test('guides: on a computer the two reading guides use the wider column, and a source banner lines up with its page', async ({ page }) => {
    await page.setViewportSize({ width: 1366, height: 768 });
    for (const [guide, wide] of /** @type {[string, number][]} */ ([['staff', 868], ['paycalc', 868], ['railcard', 760], ['rangers', 760], ['fip', 760]])) {
        await page.goto(`/${guide}-guide.html`);
        const seen = await page.evaluate(() => {
            const page = /** @type {Element} */ ([...document.querySelectorAll('main, .page, .content')].find(e => getComputedStyle(e).maxWidth !== 'none')).getBoundingClientRect();
            const inner = [...document.querySelectorAll('.source-banner > *')].filter(e => e.getClientRects().length).map(e => { const r = e.getBoundingClientRect(); return [Math.round(r.left - page.left), Math.round(page.right - r.right)]; });
            return { width: Math.round(page.width), inner };
        });
        expect(seen.width, `${guide}: the page's column`).toBe(wide);
        for (const [l, r] of seen.inner) expect(Math.min(l, r), `${guide}: the banner's words stay inside the page's column`).toBeGreaterThanOrEqual(0);
    }
});

test('guides: how well a fact was checked is grey, a red box is titled in red, and the sources in navy', async ({ page }) => {
    const ink = (/** @type {string} */ sel) => page.locator(sel).evaluateAll(els => [...new Set(els.filter(e => e.getClientRects().length).map(e => {
        const c = document.createElement('canvas').getContext('2d', { willReadFrequently: true }); if (!c) return 'none';
        const rgb = (/** @type {string} */ v) => { c.clearRect(0, 0, 1, 1); c.fillStyle = v; c.fillRect(0, 0, 1, 1); return [...c.getImageData(0, 0, 1, 1).data]; };
        const [r, g, b] = rgb(getComputedStyle(e).color);
        return Math.max(r, g, b) - Math.min(r, g, b) < 24 ? 'grey' : r > g + 60 && r > b + 60 ? 'red' : b > r && b > g ? 'navy' : g > r && g > b ? 'green' : `${r},${g},${b}`;
    }))]);
    await page.goto('/railcard-guide.html');
    expect(await ink('.pill-local, .pill-checked, .rc-cost'), 'how it was checked, and what it costs, are not an answer: green is a ticket that is fine').toEqual(['grey']);
    await page.goto('/rangers-guide.html');
    expect(await ink('.draft-title--ok'), 'the sources are something to know, not a yes').toEqual(['navy']);
    await page.goto('/fip-guide.html');
    expect(await ink('.box-red > strong:first-child'), 'a "no" is titled in its own red').toEqual(['red']);
});

// A RANGE IS READ AS ONE THING ("04:30–10:00", "16–25"): a browser may break a line after the dash, so `.keep-range` holds it.
test('guides: a held range stays on one line on a phone, at normal and larger text', async ({ page }) => {
    for (const guide of ['railcard', 'rangers']) {
        for (const k of [1, 1.3]) {
            await page.setViewportSize({ width: 360, height: 780 });
            await page.goto(`/${guide}-guide.html`);
            await page.evaluate(() => document.fonts.ready);
            if (k !== 1) await scaleText(page, k);
            const held = await page.locator('.keep-range').evaluateAll(els => els.filter(e => e.getClientRects().length).map(e => ({ text: e.textContent, lines: new Set([...e.getClientRects()].map(r => Math.round(r.top))).size })));
            expect(held.length, `${guide}: premise: it holds some`).toBeGreaterThan(5);
            expect(held.filter(h => h.lines > 1), `${guide}, ${k}× text: split across lines`).toEqual([]);
        }
    }
});

// THE PHONE'S OWN TEXT SETTING GROWS THE WORDS AND NOT AN `em`, so a tile sized in `em` stayed small while its emoji ran out of it
// (27 Dec 2026). `scaleText` bakes in sizes, which an `em` follows, so it cannot show this: the setting itself is set here.
// Only a phone's window obeys it, so this runs on the phone, and proves the words grew.
test('guides: an icon stays in its tile when the phone\'s own text setting is at its largest', async ({ page, browserName }, info) => {
    test.skip(!isTouchProject(info) || browserName !== 'chromium', 'the text setting is obeyed by a phone\'s Chromium window alone');
    await page.setViewportSize({ width: 360, height: 780 });
    let read = 0;
    for (const { file } of GUIDE_PAGES) {
        await page.goto(`/${file}`);
        await page.evaluate(() => document.fonts.ready);
        const tiles = () => page.locator('.sp-gtile, .feature-ico, .act-tile').evaluateAll(ts => ts.filter(t => t.getClientRects().length).map(t => {
            const r = document.createRange(); r.selectNodeContents(t);
            return { name: t.className, icon: Math.round(r.getBoundingClientRect().width), tile: Math.round(t.getBoundingClientRect().width) };
        }));
        const before = await tiles();
        await page.evaluate(() => { document.documentElement.style.setProperty('-webkit-text-size-adjust', '200%'); });
        const after = await tiles();
        expect(after[0].icon, `premise: ${file}'s text grew`).toBeGreaterThan(before[0].icon * 1.5);
        read += after.length;
        expect(after.filter(t => t.icon > t.tile), `${file}: icons wider than their tile`).toEqual([]);
    }
    expect(read, 'premise: the guides have tiles').toBeGreaterThan(10);
});

test('fip: the no-match box keeps the column, and the note tag prints in colour', async ({ page }) => {
    // The desktop reading measure caught the no-match <p>, a boxed callout; and the print rule that keeps the tags' colours left out `.tag-note`.
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/fip-guide.html');
    await page.locator('#countrySearch').fill('qwertyzzz');
    await expect(page.locator('#countryNoMatch')).toBeVisible();
    const [box, other] = await page.evaluate(() => [document.getElementById('countryNoMatch'), document.querySelector('.box')]
        .map(e => /** @type {Element} */ (e).getBoundingClientRect().width));
    expect(box, 'the no-match box is as wide as the page\'s other boxes').toBe(other);
    await page.emulateMedia({ media: 'print' });
    expect(await page.locator('.tag-note').first().evaluate(t => getComputedStyle(t).printColorAdjust)).toBe('exact');
});

test('staff guide: the badge grid stacks when its pair no longer fits, so larger text stays on the screen', async ({ page }) => {
    // Two `1fr` tracks could not shrink below their widest badge, so under larger text the grid
    // widened the whole column past the screen's edge — 19px at 1.5× on a 375px phone.
    for (const [w, k] of [[360, 1], [375, 1.3], [375, 1.5], [412, 1.6]]) {
        await page.setViewportSize({ width: w, height: 800 });
        await page.goto('/staff-guide.html');
        await page.evaluate(() => document.fonts.ready);
        if (k !== 1) await scaleText(page, k);
        const m = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, width: innerWidth,
            columns: getComputedStyle(/** @type {Element} */ (document.querySelector('.badge-grid'))).gridTemplateColumns.split(' ').length }));
        expect(m.scroll, `the page's width at ${w}px, ${k}× text`).toBeLessThanOrEqual(m.width);
        if (k === 1) expect(m.columns, 'a phone keeps the pair at the default size').toBe(2);
    }
});

// ── THE GUIDES' THREE TEXT SIZES (v26.24, owner, 16 Nov 2026) ───────────────────────────────────────────
// Each guide had its own sizes, 10.5px to 15px — four of the five smaller than the app's 14px body. Now every
// guide sets its words in the app's own three steps, declared once in guide-shell.css: 14px to read, 13px for
// boxes, rows and tables, 12px for sources and sub-lines. What keeps a size of its own is named here with its
// reason, so a new size is one of the three or is argued for in this list. Read on screen at a phone's width,
// with every FIP country open.
const KEEPS_ITS_OWN_SIZE = {
    'h1, h2': 'the header title and the section headings — one shared recipe, tested above',
    '.page-header, .chip-bar, .guide-header': 'the shell\'s header and chips, and the banner that opens the Admin Guide',
    'button, summary': 'controls — FIP\'s country toggles among them',
    '.pill, .tag, .tl-tag, .gotcha-tag, .sub-label, .cf-popular-label, th': 'pills, tags and small labels',
    '.rc-lbl, .rr-lbl, .rr-status-lbl, .rc-layer-lbl, .detail-key, .check-num': 'the labels beside a card\'s rows',
    '.sb, .pay-rate': 'the app\'s own shift and rate badges, drawn at the app\'s size',
    '.rc-name, .rr-name, .not-fip-name, .act-name': 'card names, and the names in FIP\'s two lists of links',
    '.fare-price, .qc-tok': 'a fare, and the quick check\'s symbols',
    '.pay-emoji, .nav-tip-icon, .sp-gtile, .act-tile, .act-out': 'emoji — the door\'s tile among them — and a row\'s ↗',
};
for (const { file } of GUIDE_PAGES) {
    test(`guides: every word on ${file} is in one of the app's three sizes on screen, labels aside`, async ({ page }) => {
        await page.setViewportSize({ width: 390, height: 844 });
        await page.goto(`/${file}`);
        await page.evaluate(() => document.fonts.ready);
        const found = await page.evaluate((own) => {
            document.querySelectorAll('details').forEach(d => { d.open = true; });
            const root = getComputedStyle(document.documentElement);
            const steps = ['--type-body', '--type-label', '--type-small'].map(t => root.getPropertyValue(t).trim());
            /** @param {Element} e */
            const shown = e => { const r = e.getBoundingClientRect(), s = getComputedStyle(e);
                return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none'; };
            /** @type {Map<string, string>} */
            const off = new Map();
            let read = 0;
            const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
            for (let n = walker.nextNode(); n; n = walker.nextNode()) {
                const words = (n.textContent ?? '').replace(/\s+/g, ' ').trim();
                const el = n.parentElement;
                if (words.length < 2 || !el || el.closest(own) || !shown(el)) continue;
                read += words.length;
                const size = getComputedStyle(el).fontSize;
                if (steps.includes(size)) continue;
                const cls = (el.getAttribute('class') ?? '').trim().split(/\s+/).filter(Boolean).map(c => `.${c}`).join('');
                const key = `${size} ${el.tagName.toLowerCase()}${cls}`;
                if (!off.has(key)) off.set(key, words.slice(0, 40));
            }
            return { steps, read, off: [...off].map(([k, v]) => `${k} «${v}»`) };
        }, Object.keys(KEEPS_ITS_OWN_SIZE).join(', '));
        expect(found.steps, 'the three sizes are the app\'s body, label and small (owner, 16 Nov 2026)').toEqual(['14px', '13px', '12px']);
        expect(found.read, 'premise: the walk reads the page\'s words').toBeGreaterThan(2000);
        expect(found.off, `${file}: words in none of the three sizes`).toEqual([]);
    });
}

// SCREEN ONLY. A printed sheet keeps the sizes it was composed at — the Staff Guide prints one sheet with a few
// pixels to spare — so each guide's new sizes sit in a `@media screen` block. One element per guide, read on
// screen and on paper; and the Pay guide's rate cards, one column on screen and the pair on paper.
test('guides: the three sizes are the screen\'s, and every printed sheet keeps its own', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });   // a phone's: from 1024px each size is a step larger (below)
    const CASES = /** @type {Array<[string, string, string, string]>} */ ([
        ['staff-guide.html', '.page p:not(.lede)', '14px', '10px'],
        ['paycalc-guide.html', '.pay-desc', '13px', '10.5px'],
        ['railcard-guide.html', '.rc-row', '13px', '12px'],
        ['rangers-guide.html', '.rr-notes p', '14px', '13px'],
        ['fip-guide.html', '.two-up .detail-row > span:not(.detail-key)', '14px', '12px'],
        ['rangers-guide.html', '.rr-notes h3', '14px', '13px'],
        // The section heading, above the card title on screen (polish pass, 29 Nov 2026): at 11px in sentence case it read
        // smaller than the words under it. Satin's guides set it at 18px under a hairline, every Satin section's title
        // (SATIN_DESIGN_LANGUAGE.md §6.3). Paper keeps the size each sheet was composed at.
        ['railcard-guide.html', 'main h2', '18px', '11px'],
        ['staff-guide.html', '.cols h2', '18px', '10px'],
    ]);
    for (const [file, sel, screen, paper] of CASES) {
        await page.emulateMedia({ media: 'screen' });
        await page.goto(`/${file}`);
        const size = () => page.locator(sel).first().evaluate(el => getComputedStyle(el).fontSize);
        expect(await size(), `${file} ${sel} on screen`).toBe(screen);
        await page.emulateMedia({ media: 'print' });
        expect(await size(), `${file} ${sel} on paper`).toBe(paper);
    }
    // From 1024px every size steps up together, as the app's pages do, in one rule (guide-shell.css, 27 Dec 2026).
    await page.emulateMedia({ media: 'screen' });
    await page.setViewportSize({ width: 1024, height: 800 });
    for (const { file } of GUIDE_PAGES) {
        await page.goto(`/${file}`);
        expect(await page.evaluate(() => ['body', 'label', 'small', 'name', 'badge'].map(t => getComputedStyle(document.documentElement).getPropertyValue(`--type-${t}`).trim())),
            `${file}: a computer's sizes`).toEqual(['16px', '15px', '14px', '16px', '13px']);
    }
    const columns = () => page.locator('.pay-grid').evaluate(el => getComputedStyle(el).gridTemplateColumns.split(' ').length);
    await page.emulateMedia({ media: 'screen' });
    await page.goto('/paycalc-guide.html');
    expect(await columns(), 'the rate cards: one column on screen').toBe(1);
    await page.emulateMedia({ media: 'print' });
    expect(await columns(), 'the rate cards: the pair on paper').toBe(2);
});

// ONE SUB-HEADING. The Rangers guide's notes were headed at 13px and 800, the FIP guide's "What you get" cards at
// 14px and 700 in the text colour. On screen both are now the app's title inside a section: 14px, in the weight,
// tracking and navy of its section titles, read off an app page's own recipe (a `.card-header h2` built on the Pay page)
// — compared by colour value, since the app names its navy in oklch and the guides in hex.
test('guides: a sub-heading on screen is the app\'s title inside a section', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/paycalc.html');
    const app = await page.evaluate(() => {
        const head = document.body.appendChild(document.createElement('div'));
        head.className = 'card-header';
        const h = head.appendChild(document.createElement('h2'));
        h.textContent = 'Title';
        const s = getComputedStyle(h);
        const ctx = /** @type {CanvasRenderingContext2D} */ (document.createElement('canvas').getContext('2d', { willReadFrequently: true }));
        ctx.fillStyle = s.color; ctx.fillRect(0, 0, 1, 1);
        return { size: '14px', weight: s.fontWeight, tracking: `${(14 * parseFloat(s.letterSpacing) / parseFloat(s.fontSize)).toFixed(2)}px`, colour: [...ctx.getImageData(0, 0, 1, 1).data].slice(0, 3) };
    });
    for (const file of ['rangers-guide.html', 'fip-guide.html']) {
        await page.goto(`/${file}`);
        const heads = await page.locator('h3').evaluateAll(els => els.map(el => {
            const s = getComputedStyle(el);
            const ctx = /** @type {CanvasRenderingContext2D} */ (document.createElement('canvas').getContext('2d', { willReadFrequently: true }));
            ctx.fillStyle = s.color; ctx.fillRect(0, 0, 1, 1);
            return { size: s.fontSize, weight: s.fontWeight, tracking: s.letterSpacing, colour: [...ctx.getImageData(0, 0, 1, 1).data].slice(0, 3) };
        }));
        expect(heads.length, `premise: ${file} has sub-headings`).toBeGreaterThan(0);
        const { colour: want, ...wantRest } = app;
        for (const { colour, ...rest } of heads) {
            expect(rest, `${file}: a sub-heading's size, weight and tracking`).toEqual(wantRest);
            expect(Math.max(...colour.map((v, i) => Math.abs(v - want[i]))), `${file}: a sub-heading is the card title's navy`).toBeLessThanOrEqual(2);
        }
    }
});

// ONE TOP GAP. The first line sat 14px under the chips on the Railcard guide, 16px on the document guides on a
// phone and 22px on a desktop, 20px on FIP and 22px on Rangers. Every guide now starts it `--guide-top` below.
test('guides: every guide starts its first line the same space below the header and chips', async ({ page }) => {
    for (const width of [390, 1280]) {
        await page.setViewportSize({ width, height: 844 });
        for (const { file } of GUIDE_PAGES) {
            await page.goto(`/${file}`);
            await page.evaluate(() => document.fonts.ready);
            const g = await page.evaluate(() => {
                const bar = /** @type {Element} */ (document.querySelector('.chip-bar'));
                const stack = bar.getBoundingClientRect().bottom;
                /** @param {Element} e */
                const shown = e => { const b = e.getBoundingClientRect(); return b.width > 0 && b.height > 0 && getComputedStyle(e).visibility !== 'hidden'; };
                const first = [...document.body.querySelectorAll('*')].find(e => !bar.contains(e)
                    && (bar.compareDocumentPosition(e) & Node.DOCUMENT_POSITION_FOLLOWING) && shown(e)
                    && e.children.length === 0 && (e.textContent ?? '').trim() && e.getBoundingClientRect().top >= stack - 1);
                const block = /** @type {Element} */ (first?.closest('p, li, div, h2, h3, table') ?? first);
                const want = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--guide-top'));
                return { gap: block.getBoundingClientRect().top - stack, want, what: block.textContent?.trim().slice(0, 30) };
            });
            expect(g.want, 'the shared top gap').toBe(20);
            expect(Math.abs(g.gap - g.want), `${file} at ${width}px: "${g.what}" starts ${g.gap.toFixed(1)}px below the chips`).toBeLessThanOrEqual(1);
        }
    }
});

// NO PAPER WITH NOTHING ON IT, ON A GUIDE (owner, 25 Dec 2026: "There seems to be a lot of white padding on guides now", then
// "Why didn't the style guide help you catch this?"). Two holes let it through. The app's white-space survey
// (e2e/satin-space.js) ran over the app's pages and never these five; and it looked only INSIDE a box, where a guide's
// sections stand on the page's own ground: each heading stood about 50px of blank page, and the survey found nothing.
// So every guide is surveyed here, its section breaks included (16px, the hairline, the title 12px under it:
// guide-shell.css), on the reference phone at the ordinary size and at 1.3×, with every fold open.
for (const { file } of GUIDE_PAGES) {
    test(`${file}: no paper with nothing on it — every box round its content, every section break a hairline and its title`, async ({ page }) => {
        await page.setViewportSize({ width: 412, height: 915 });
        await page.goto(`/${file}`);
        await page.evaluate(() => { for (const fold of document.querySelectorAll('details')) fold.open = true; return document.fonts.ready; });
        for (const k of [1, 1.3]) {
            if (k !== 1) await scaleText(page, k);
            const space = await deadSpace(page, { sections: 'h2' });
            expect(space.surveyed, `×${k} premise: painted boxes were measured`).toBeGreaterThan(20);
            expect(space.breaks, `×${k} premise: section breaks were measured`).toBeGreaterThan(3);
            expect(space.map(f => `×${k}: ${f.kind} ${f.box} — ${f.detail}`), 'paper with nothing on it (e2e/satin-space.js says what each kind means)').toEqual([]);
        }
    });
}

// THE FIP GUIDE'S CONFLICT REACHES THE DRAWER, IN THE FIP GUIDE'S OWN WORDS (whole-app check, Nov 2026).
// The index's marker list lacked the FIP guide's conflict callout, so a search for the Vilnius–Riga train,
// or for either country, found both cards with no flag at all. And the flag's advice was the Railcard and
// Rangers guides' ("check the retail system"), which a FIP traveller cannot follow: the page says to ask
// Rail Staff Travel. A Rangers conflict keeps its own words.
test('guide search: the FIP guide\'s Vilnius–Riga conflict is flagged on its cards, with that guide\'s advice, and the count is whole', async ({ page }) => {
    // The drawer is the same on every page; Settings admits any named member, so an invented one serves.
    await seedMemberSession(page, await withInventedMember(page));
    await page.goto('/settings.html');
    await expect(page.locator('#settingsSummary')).toBeVisible();
    if (await page.locator('#navMenuBtn').isVisible()) await page.locator('#navMenuBtn').click();   // a computer's rail shows the drawer already
    const input = page.locator('#navGuideSearchInput');
    await expect(input).toBeVisible();
    await input.click();     // the first focus loads the search
    for (const [q, id] of [['riga', 'country-lt'], ['vilnius', 'country-lt'], ['lithuania', 'country-lt'], ['latvia', 'country-lv'],
        ['italy', 'country-it'], ['austria', 'country-at']]) {   // the night trains between the two (fip-tarvisio-night)
        await input.fill(q);
        const row = page.locator(`#navGuideSearchResults a[href*="fip-guide.html#${id}"]`);
        await expect(row, `"${q}" finds the card`).toBeVisible();
        // ONE RULE, NOT THE COUNTRY (rangers audit O3, 16 Dec 2026): the conflict is the one train's, on a card whose other
        // lines are settled, so the flag says so — and keeps this guide's advice.
        await expect(row.locator('.nav-gs-flag--conflict'), `"${q}" flags it`).toHaveText('⚠ One rule in conflict — ask Rail Staff Travel');
    }
    // A card-level conflict is the whole product's: the Thames Rover 7 Day's own Chiltern answer.
    await input.fill('thames rover');
    await expect(page.locator('#navGuideSearchResults a[href*="rangers-guide.html#rr-thames"] .nav-gs-flag--conflict'))
        .toHaveText('⚠ Source conflict — check the retail system');
    // …and a claim-level one is one rule's: the Shakespeare Explorer is valid at Marylebone; its break of journey is disputed.
    await input.fill('shakespeare');
    await expect(page.locator('#navGuideSearchResults a[href*="rangers-guide.html#rr-shakespeare"] .nav-gs-flag--conflict'))
        .toHaveText('⚠ One rule in conflict — see the card');

    // THE COUNT IS THE WHOLE COUNT (guides check, 16 Dec 2026). A few rows are drawn; the line once said "8 matches" for any
    // query with more, and the live region read that out as the whole answer. The button that shows the rest says it too.
    await input.fill('ticket');
    await expect(page.locator('#navGuideSearchResults .nav-gs-part').first()).toBeVisible();
    const drawn = await page.locator('#navGuideSearchResults li').count();
    const said = await page.locator('#navGuideSearchStatus').textContent();
    const all = [...(said ?? '').matchAll(/\d+/g)].reduce((n, m) => n + Number(m[0]), 0);
    expect(all, `premise: "ticket" matches more than the ${drawn} drawn ("${said}")`).toBeGreaterThan(drawn);
    await page.locator('.nav-gs-more').click();
    await expect(page.locator('#navGuideSearchResults li')).toHaveCount(all);
});

// THE GUIDE IS NAMED ONCE, AND NO ROW WEARS AN EMOJI (28 Dec 2026; one a row, the guide's, from 28 Nov). A heading's own
// beside the guide's read twice: "🇪🇺 📋 Can International Rail book it?". guide-search.js leaves the heading's out
// (guide-search.test.mjs runs every one in the index); this reads the rows as drawn.
test('guide search: a guide is named once above its results, and a row is its heading\'s words alone', async ({ page }) => {
    await seedMemberSession(page, await withInventedMember(page));
    await page.goto('/settings.html');
    await expect(page.locator('#settingsSummary')).toBeVisible();
    if (await page.locator('#navMenuBtn').isVisible()) await page.locator('#navMenuBtn').click();   // a computer's rail shows the drawer already
    const input = page.locator('#navGuideSearchInput');
    await input.click();
    for (const [q, id, title] of [['lithuania', 'country-lt', 'Lithuania'], ['international rail', 'booking-table', 'Can International Rail book it? Country by country']]) {
        await input.fill(q);
        const row = page.locator(`#navGuideSearchResults a[href*="fip-guide.html#${id}"]`);
        await expect(row.locator('.nav-link-title'), `"${q}"`).toHaveText(title);
        await expect(row, 'the row says something besides its title').toHaveText(new RegExp(`^${title.replace(/[?]/g, '\\?')}(⚠.*)?$`));
        const head = page.locator('.nav-gs-group', { has: page.locator(`a[href*="#${id}"]`) }).locator('.nav-gs-heading');
        await expect(head).toHaveCount(1);
        await expect(head).toHaveText('🇪🇺 FIP Travel Guide');
    }
});

// THE RAILCARD GUIDE'S DRAFT REACHES THE DRAWER IN THAT GUIDE'S OWN WORDS (whole-app check, Nov 2026). Its one draft —
// how long a Jobcentre Plus card lasts — was read at its source, which does not say, and its page says "not
// established"; the flag said "source not yet verified", the Rangers guide's meaning of a draft: nobody has looked.
test('guide search: the Railcard guide\'s draft is flagged as the source not saying, not as unread', async ({ page }) => {
    await seedMemberSession(page, await withInventedMember(page));
    await page.goto('/settings.html');
    await expect(page.locator('#settingsSummary')).toBeVisible();
    if (await page.locator('#navMenuBtn').isVisible()) await page.locator('#navMenuBtn').click();   // a computer's rail shows the drawer already
    const input = page.locator('#navGuideSearchInput');
    await expect(input).toBeVisible();
    await input.click();     // the first focus loads the search
    await input.fill('jobcentre');
    const row = page.locator('#navGuideSearchResults a[href*="railcard-guide.html#rc-jcp"]');
    await expect(row, '"jobcentre" finds the card').toBeVisible();
    await expect(row.locator('.nav-gs-flag--draft')).toHaveText('Draft — the source does not say');
});

// A HOVER WAITS FOR A MOUSE ON EVERY GUIDE (whole-app check, Nov 2026). The FIP guide's "Print <country>"
// button darkened its edge on any hover, so on a phone the tapped button kept the edge; every other hover
// in these sheets waits for a mouse. Read from the stylesheets each page actually parsed, so a new rule is
// held to it too.
test('guides: every hover in a guide\'s stylesheets waits for a mouse', async ({ page }) => {
    let total = 0;
    for (const { file } of GUIDE_PAGES) {
        await page.goto(`/${file}`);
        const g = await page.evaluate(() => {
            /** @type {string[]} */ const ungated = [];
            let hovers = 0;
            const walk = (/** @type {CSSRuleList} */ rules, /** @type {string[]} */ gates) => {
                for (const r of rules) {
                    if (r instanceof CSSMediaRule) walk(r.cssRules, [...gates, r.media.mediaText]);
                    else if (r instanceof CSSStyleRule) {
                        if (!r.selectorText.includes(':hover')) continue;
                        hovers++;
                        if (!gates.some(m => /\(hover:\s*hover\)/.test(m))) ungated.push(`${gates.join(' · ') || 'no gate'} → ${r.selectorText}`);
                    } else if (r instanceof CSSGroupingRule) walk(r.cssRules, gates);
                }
            };
            for (const s of document.styleSheets) if (s.href) walk(s.cssRules, []);
            return { hovers, ungated };
        });
        total += g.hovers;
        expect(g.ungated, `${file}: a hover not gated on (hover: hover)`).toEqual([]);
    }
    expect(total, 'premise: the guides\' hover rules were read').toBeGreaterThan(8);
});

// …and the same button had no ring of its own for the keyboard, where every other control on the page
// draws the guide's navy one.
test('fip: the "Print <country>" button wears the guide\'s focus ring', async ({ page }, info) => {
    test.skip(isTouchProject(info), 'a keyboard ring is a keyboard\'s');
    await page.goto('/fip-guide.html');
    await page.locator('#country-lc > summary').click();
    const btn = page.locator('#country-lc .btn-print-country');
    await expect(btn).toBeVisible();
    for (let i = 0; i < 40 && !(await btn.evaluate(el => el === document.activeElement)); i++) await page.keyboard.press('Tab');
    await expect(btn).toBeFocused();
    const ring = await btn.evaluate(el => {
        const cs = getComputedStyle(el);
        return { style: cs.outlineStyle, width: cs.outlineWidth, colour: cs.outlineColor,
            navy: getComputedStyle(document.documentElement).getPropertyValue('--navy').trim() };
    });
    expect(ring.style).toBe('solid');
    expect(ring.width).toBe('2px');
    const rgb = (/** @type {string} */ hex) => `rgb(${[1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)).join(', ')})`;
    expect(ring.colour, 'the guide\'s navy').toBe(rgb(ring.navy));
});

// THE FIP GUIDE'S CHIPS HOLD AS THE OTHER FOUR GUIDES' DO (whole-app check, Nov 2026). Its own chip-bar script
// had only the scroll rule, so where the page ran out before a late section reached the line — measured at
// 1920×2600 — a tap on Ferries or Mistakes lit Apply, the last chip. The window is SIZED FROM THE PAGE, as the
// Pay Calculator Guide's test is: the page below "Ferry services", plus the header and bar, plus 200px.
/** @param {import('@playwright/test').Page} page @param {string} id @returns {Promise<number>} */
async function heightToStrand(page, id) {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/fip-guide.html');
    await page.waitForFunction(() => document.fonts.status === 'loaded');
    const room = await page.evaluate((sec) => {
        const doc = document.documentElement.scrollHeight;
        const top = /** @type {HTMLElement} */ (document.getElementById(sec)).getBoundingClientRect().top + scrollY;
        return { doc, below: Math.ceil(doc - top), bar: Math.round(/** @type {HTMLElement} */ (document.querySelector('.chip-bar')).getBoundingClientRect().bottom) };
    }, id);
    const height = room.below + room.bar + 200;
    expect(height, 'premise: in that window the page still has a long way to scroll').toBeLessThan(room.doc - 1000);
    return height;
}
/** @param {import('@playwright/test').Page} page @param {string} id */
async function stranded(page, id) {
    return page.evaluate((sec) => ({
        bottom: Math.ceil(innerHeight + scrollY) >= document.documentElement.scrollHeight - 2,
        top: Math.round(/** @type {HTMLElement} */ (document.getElementById(sec)).getBoundingClientRect().top),
        bar: Math.round(/** @type {HTMLElement} */ (document.querySelector('.chip-bar')).getBoundingClientRect().bottom),
    }), id);
}

// (The FIP guide's jump to its last section is held by "a jump is judged when it ends", above, which runs on it.)

test('fip: a link to a card near the end lights its own section\'s chip, through the landing', async ({ page }) => {
    const height = await heightToStrand(page, 'sec-ferries');
    await page.setViewportSize({ width: 1280, height });
    await page.goto('about:blank');
    await page.goto('/fip-guide.html#ferry-superfast');
    await page.waitForFunction(() => document.fonts.status === 'loaded');
    await settleFrames(page);
    // Polled, not slept for: the landing ends when the page has loaded and measured, which takes as long as the
    // engine takes, and a premise read once after a fixed wait failed on a slow one for reasons of its own.
    await expect.poll(async () => (await stranded(page, 'ferry-superfast')).bottom,
        { message: 'premise: the page bottomed out under the linked card' }).toBe(true);
    await expect(page.locator('.chip-bar .chip[data-target="sec-ferries"]'), 'the section the link named, not the last one')
        .toHaveAttribute('aria-current', 'true');
    await expect(page.locator('.chip-bar .chip[aria-current]')).toHaveCount(1);
});

// A GUIDE IS SATIN FROM ITS FIRST PAINT, WITH NO SCRIPT AT ALL (Satin only, v29.24). A module used to dress each
// guide once the page was parsed, so on a Back press or a slow connection the guide showed in the previous design
// first, and the head held its contents back for up to 3 seconds (the second Satin sweep, 11 Dec 2026). The masthead,
// the door and the body class are the guide's markup now: with every script refused, the guide is still drawn in Satin.
test.describe('guides: Satin with no script', () => {
// The route must see every script: a service worker would serve them from its cache, past the route.
test.use({ serviceWorkers: 'block' });
for (const { file } of GUIDE_PAGES) {
    test(`guides: ${file} wears Satin with every script refused`, async ({ page }) => {
        await page.route('**/*.js', route => route.abort());
        await page.goto(`/${file}`);
        await expect(page.locator('.page-header')).toBeVisible();
        await expect(page.locator('.page-header .sp-gbrand'), 'the bar is the app\'s').toBeVisible();
        await expect(page.locator('.pr-mast').first(), 'the printed heading waits for paper').toBeHidden();
        await expect(page.locator('.sp-gdoor h1#spGuideTitle'), 'the guide\'s title opens the sheet').toBeVisible();
        await expect(page.locator('.sp-gdoor .sp-gq')).toBeVisible();
        const door = await page.locator('.sp-gdoor').evaluate(d => getComputedStyle(d).display);
        expect(door, 'the door is laid out by Satin\'s rules, not left as a plain block').toBe('grid');
    });
}

// …AND A DEEP LINK STILL LANDS BELOW THE HEADER (test audit, gaps closed 22 Dec 2026). Every other landing test lets the
// page's script measure the header and write the margin, so the stylesheets' own were held by nothing a reader sees:
// guide-shell.css's 136px under 360px, the FIP guide's 100px (fip-guide.css) and the Railcard guide's 110px
// (railcard-guide.css) could each be set to nought with every test passing. With no script it is the only margin there
// is, and the header still sticks — at nought a search result opens with its heading under the navy bar.
// [the guide and its target, the widths] — the narrow width is the one guide-shell.css has a second figure for.
for (const [target, widths] of /** @type {Array<[string, number[]]>} */ ([
    ['staff-guide.html#sg-sundays', [375, 340]],
    ['fip-guide.html#sec-booking', [375]],
    ['railcard-guide.html#rc-disabled', [375]],
])) {
    test(`guides: with every script refused, a deep link to ${target} lands below the sticky header`, async ({ page }) => {
        await page.route('**/*.js', route => route.abort());
        for (const width of widths) {
            await page.setViewportSize({ width, height: 740 });
            await page.goto('about:blank');
            await page.goto(`/${target}`);
            await page.waitForFunction(() => document.readyState === 'complete' && document.fonts.status === 'loaded');
            await settleFrames(page);
            const at = await page.evaluate((id) => {
                const header = /** @type {HTMLElement} */ (document.querySelector('.page-header')).getBoundingClientRect();
                return { scrolled: Math.round(scrollY), headerTop: Math.round(header.top), headerBottom: Math.round(header.bottom),
                    top: Math.round(/** @type {HTMLElement} */ (document.getElementById(id)).getBoundingClientRect().top), tall: innerHeight };
            }, target.split('#')[1]);
            expect(at.scrolled, `${width}px: premise: the link took the reader down the page`).toBeGreaterThan(at.tall);
            expect(at.headerTop, `${width}px: premise: the header is stuck to the top of the screen`).toBe(0);
            expect(at.top, `${width}px: the target starts at ${at.top}px, the header ends at ${at.headerBottom}px`).toBeGreaterThanOrEqual(at.headerBottom);
            expect(at.top, `${width}px: …and it is on the screen`).toBeLessThan(at.tall);
        }
    });
}
});

// The guides audit, 27 Dec 2026: going back, a country's row stopped wholly behind the bar (WCAG 2.2 2.4.11).
test('guides: what the keyboard reaches going back is never under the bar', async ({ page }) => {
    for (const [guide, last] of [['fip-guide', 'main summary'], ['staff-guide', 'main a[href]']]) {
        await page.goto(`/${guide}.html`);
        await page.waitForFunction(() => document.fonts.status === 'loaded');
        await settleFrames(page);
        const under = await page.evaluate(async (what) => {
            const all = /** @type {HTMLElement[]} */ ([...document.querySelectorAll(what)]).filter(el => el.offsetHeight && !el.closest('details:not([open]) > :not(summary)'));
            const bar = /** @type {HTMLElement} */ (document.querySelector('.chip-bar'));
            window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' });
            /** @type {string[]} */ const hidden = [];
            for (const el of all.reverse()) {
                el.focus(); await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));   // WebKit scrolls to it on a timer
                if (el.getBoundingClientRect().top < bar.getBoundingClientRect().bottom - 1) hidden.push(`${(el.textContent ?? '').trim().slice(0, 30)} at ${Math.round(el.getBoundingClientRect().top)}px`);
            }
            return { hidden, tried: all.length };
        }, last);
        expect(under.tried, `premise: ${guide} has some to go back through`).toBeGreaterThan(4);
        expect(under.hidden, `${guide}: focused behind the bar`).toEqual([]);
    }
});

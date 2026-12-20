// @ts-check
/**
 * satin-density.spec.js — the SPACE a screen spends, measured (design/satin/SATIN_DESIGN_LANGUAGE.md §0.4 step 5,
 * "Check the space, not only the fit"). Every other Satin check asks whether a thing FITS — nothing cut, nothing under
 * its neighbour, nothing sideways. Two polish passes of the Trains page passed all of those and still left it loose on
 * the owner's phone: "Find a train" on a band of its own, a third stop name wrapping every row to three lines, four
 * trains on a screen (owner, 20 Dec 2026: "There is a lot of white space … The two sets of polish should have caught
 * that"). A budget here is a number the screen must meet on the reference phone — 412×915, Android's larger text — so
 * looseness fails a test instead of waiting for the owner's screenshot.
 *
 * A new budget is a row in the guide's §0.4 table AND a test here, in the same change.
 */
import { test, expect } from './fixtures.js';
import { seedSession, scaleText, isTouchProject } from './helpers.js';
import { CONFIG } from '../roster-data.js';
import { loneActs, repeatedTitles, wrappedLabels } from './satin-lone.js';

/** The reference phone (§0.4): the owner's width, at the text sizes Android's "Large" and "Larger" give. */
const PHONE = { width: 412, height: 915 };
/** The station card at its fullest (below), px at 1.3× text: 602 measured on 20 Dec 2026 (it was 669 before "Change
 * station" joined the line tags' row, the sub-line stopped repeating the name and the labels fitted their column). */
const STATION_CARD_BUDGET = 610;
/**
 * A label that may wrap beside one-line figures, each argued. "Daytime, trains an hour" is the shortest wording that keeps
 * the daytime on the label a reader sees; a heading over the two daytime rows ("In the daytime, 10:00 until 16:00") was
 * tried and measured taller in five of six states (20 Dec 2026), because it costs a row where nothing wrapped.
 */
const MAY_WRAP = new Set(['Daytime, trains an hour']);

for (const k of [1.15, 1.3]) {
    test(`density: Trains on the reference phone at ${k}× text — the head is one band, and six trains show on the first screen`, async ({ page }, info) => {
        test.skip(!isTouchProject(info), 'a phone budget: every touch engine');
        await page.clock.setFixedTime(new Date('2026-12-20T04:18:00Z'));   // a Sunday, the Christmas line showing
        await seedSession(page, 'G. Miller');
        await page.setViewportSize(PHONE);
        await page.goto('/trains.html');
        await expect(page.locator('#trNext .tr-next-row')).toHaveCount(6);
        await scaleText(page, k);
        const m = await page.evaluate(() => {
            const r = (/** @type {string} */ s) => /** @type {Element} */ (document.querySelector(s)).getBoundingClientRect();
            const rows = [...document.querySelectorAll('#trNext .tr-next-row')].map(e => e.getBoundingClientRect());
            return { head: r('.sp-page-head').height, findTop: r('.tr-head-find').top, titleTop: r('.sp-door-title').top,
                     titleBottom: r('.sp-door-title').bottom, lastRowBottom: Math.max(...rows.map(b => b.bottom)), screen: innerHeight };
        });
        expect(m.findTop, '"Find a train" sits on the page name\'s line, not on a band of its own').toBeLessThan(m.titleBottom);
        expect(m.head, 'the page head: its name, its line and the button beside the name').toBeLessThanOrEqual(110);
        expect(m.lastRowBottom, 'all six of Next out\'s trains on the first screen').toBeLessThanOrEqual(m.screen);
    });
}

// From 600px "Find a train" stands at the head's right across both its rows; the name's line stays under the name. The
// phone's rule that runs the line under the button too (grid-column 2 / span 2) also matched here, and a spanning line
// cannot share a row with the button, so it fell to a third row under both (24h review, 20 Dec 2026).
for (const width of [768, 1280]) {
    test(`density: Trains at ${width}px — the page name's line sits straight under the name, beside "Find a train"`, async ({ page }, info) => {
        test.skip(isTouchProject(info), 'a tablet or computer width: the desktop engine');
        await seedSession(page, 'G. Miller');
        await page.setViewportSize({ width, height: 900 });
        await page.goto('/trains.html');
        await expect(page.locator('.tr-head-find')).toBeVisible();
        const m = await page.evaluate(() => {
            const r = (/** @type {string} */ s) => /** @type {Element} */ (document.querySelector(s)).getBoundingClientRect();
            return { titleBottom: r('.sp-door-title').bottom, lineTop: r('.sp-page-head > .sp-door-line').top, findBottom: r('.tr-head-find').bottom };
        });
        expect(m.lineTop - m.titleBottom, 'the line under the name, no row between').toBeLessThan(12);
        expect(m.lineTop, 'the line beside the button, not below it').toBeLessThan(m.findBottom);
    });
}

// Every card page's head, at the larger text (§0.4 step 5, "the page head is one band"): its name, its line and any act
// beside the name. Measured 20 Dec 2026 at 1.3×: Operations 75px, Admin, Settings, Pay and the Selector 98px, Trains 105px,
// New link 122px (its line runs to three). A head past 125px has gained a band of its own.
test('density: every card page\'s head on the reference phone at 1.3× text is one band, 125px at most', async ({ page }, info) => {
    test.skip(!isTouchProject(info), 'a phone budget: every touch engine');
    await seedSession(page, CONFIG.ADMIN_NAMES[0]);
    await page.addInitScript(() => { localStorage.setItem('myb_pc_ns_migrated', '1'); localStorage.setItem('myb_pc_ytd_notice_2_shown', '1'); localStorage.setItem('myb_pc_gmiller_setup', '1'); });
    await page.setViewportSize(PHONE);
    /** @type {Record<string, number>} */
    const heads = {};
    for (const url of ['/admin.html', '/settings.html', '/paycalc.html', '/trains.html', '/newlink.html', '/operations.html', '/links-selector.html?proposal=MB-26-V6&line=7']) {
        await page.goto(url);
        const head = page.locator('.sp-page-head').filter({ visible: true }).first();
        await expect(head, `${url} opens on its name`).toBeVisible();
        await scaleText(page, 1.3);
        heads[url] = Math.round(await head.evaluate(h => h.getBoundingClientRect().height));
    }
    expect(Object.entries(heads).filter(([, h]) => h > 125), `every page head, px at 1.3×: ${JSON.stringify(heads)}`).toEqual([]);
});

// A card IN USE, not only the first screen (§0.4 step 5, "every state you touch"; owner, 20 Dec 2026, a photo of the
// station card with Birmingham Moor Street chosen: "Still looks like a lot of unnecessary white space?"). It had
// "Change station" alone on a band, a sub-line repeating the station's name, and a label taking two lines beside ":00".
// Birmingham Moor Street is the longest station name, and Sunday's figures carry small print, so this is the card at
// its fullest. MEASURED (412px): the card from its name to the foot of its table, 1.3× text, going there.
for (const k of [1.15, 1.3]) {
    test(`density: Trains' station card in use on the reference phone at ${k}× text spends no band on nothing`, async ({ page }, info) => {
        test.skip(!isTouchProject(info), 'a phone budget: every touch engine');
        await page.clock.setFixedTime(new Date('2026-12-20T09:18:00Z'));   // a Sunday
        await seedSession(page, 'G. Miller');
        await page.setViewportSize(PHONE);
        await page.goto('/trains.html');
        await page.locator('button[data-view="stations"]').click();
        await page.locator('#trStationInput').fill('Birmingham Moor');
        await page.locator('#trStationPicks button[data-station]').first().click();
        await expect(page.locator('#trStation .tr-verdict')).toBeVisible();
        await scaleText(page, k);
        for (const dir of ['dep', 'arr']) {
            await page.locator(`[data-sdir="${dir}"]`).click();
            await expect(page.locator(`[data-sdir="${dir}"]`)).toHaveAttribute('aria-pressed', 'true');
            const card = page.locator('#trStationsCard');
            expect(await card.evaluate(loneActs), `${dir}: no button alone on a band`).toEqual([]);
            expect(await page.evaluate(repeatedTitles), `${dir}: the sub-line adds to the station's name`).toEqual([]);
            expect((await card.evaluate(wrappedLabels)).filter(l => !MAY_WRAP.has(l.label)), `${dir}: no row label wraps beside one-line figures`).toEqual([]);
            if (k === 1.3 && dir === 'dep') {
                const span = await card.evaluate(c => {
                    const top = /** @type {Element} */ (c.querySelector('.card-header')).getBoundingClientRect().top;
                    return Math.round(/** @type {Element} */ (c.querySelector('.tr-st-table')).getBoundingClientRect().bottom - top);
                });
                expect(span, 'the station card, from its name to the foot of its table').toBeLessThanOrEqual(STATION_CARD_BUDGET);
            }
        }
    });
}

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

/** The reference phone (§0.4): the owner's width, at the text sizes Android's "Large" and "Larger" give. */
const PHONE = { width: 412, height: 915 };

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

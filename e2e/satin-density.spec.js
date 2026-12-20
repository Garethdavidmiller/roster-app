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
        expect(m.head, 'the page head: its name, its line and the button beside the name').toBeLessThanOrEqual(125);
        expect(m.lastRowBottom, 'all six of Next out\'s trains on the first screen').toBeLessThanOrEqual(m.screen);
    });
}

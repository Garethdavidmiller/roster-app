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
// (The Trains page's budgets — its head and first screen, its station card in use, and its head beside "Find a train"
// from 600px — went with the page, retired on 20 Dec 2026.)

// Every card page's head, at the larger text (§0.4 step 5, "the page head is one band"): its name, its line and any act
// beside the name. Measured 20 Dec 2026 at 1.3×: Operations 75px, Admin, Settings, Pay and the Selector 98px, New
// link 122px (its line runs to three). A head past 125px has gained a band of its own.
test('density: every card page\'s head on the reference phone at 1.3× text is one band, 125px at most', async ({ page }, info) => {
    test.skip(!isTouchProject(info), 'a phone budget: every touch engine');
    await seedSession(page, CONFIG.ADMIN_NAMES[0]);
    await page.addInitScript(() => { localStorage.setItem('myb_pc_ns_migrated', '1'); localStorage.setItem('myb_pc_gmiller_setup', '1'); });
    await page.setViewportSize(PHONE);
    /** @type {Record<string, number>} */
    const heads = {};
    for (const url of ['/admin.html', '/settings.html', '/paycalc.html', '/newlink.html', '/operations.html', '/links-selector.html?proposal=MB-26-V6&line=7']) {
        await page.goto(url);
        const head = page.locator('.sp-page-head').filter({ visible: true }).first();
        await expect(head, `${url} opens on its name`).toBeVisible();
        await scaleText(page, 1.3);
        heads[url] = Math.round(await head.evaluate(h => h.getBoundingClientRect().height));
    }
    expect(Object.entries(heads).filter(([, h]) => h > 125), `every page head, px at 1.3×: ${JSON.stringify(heads)}`).toEqual([]);
});

// Admin's way to the first day (owner, 23 Dec 2026, from a phone: "an excess of white space towards the top"). The week's
// heading sticks for an admin, so it holds padding a member's does not, and the page's margins stood outside it: 38px of
// nothing round the week and the name. Each gap is asked on its own, so one cannot grow back behind another's saving.
test('density: Admin\'s first day follows its heading on the reference phone, no gap past 14px on the way', async ({ page }, info) => {
    test.skip(!isTouchProject(info), 'a phone budget: every touch engine');
    await page.setViewportSize(PHONE);
    await seedSession(page, CONFIG.ADMIN_NAMES[0]);
    await page.goto('/admin.html');
    await expect(page.locator('#weekGrid .day-row').first()).toBeVisible();
    await scaleText(page, 1.15);
    const steps = await page.evaluate(() => {
        const names = ['#change-shift h2', '#weekNavLabel', '#fieldMemberTrigger', '#bulkBar', '.week-grid-header', '#weekGrid .day-row'];
        const boxes = names.map(n => [...document.querySelectorAll(n)].find(e => e.getClientRects().length)?.getBoundingClientRect());
        return names.slice(1).map((n, i) => ({ above: n, gap: Math.round((boxes[i + 1]?.top ?? NaN) - (boxes[i]?.bottom ?? NaN)) }));
    });
    expect(steps.filter(s => !(s.gap >= 0 && s.gap <= 14)), `every gap, px: ${JSON.stringify(steps)}`).toEqual([]);
});

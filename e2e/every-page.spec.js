/**
 * every-page.spec.js — EVERY PAGE THE APP SERVES OPENS: past its boot, its content on screen, and
 * nothing thrown on the way. One test per page, read from scripts/app-pages.mjs, so a page added to
 * the app is checked here without anybody remembering to add it.
 *
 * ── A FILE OF ITS OWN BECAUSE IT IS THE RELEASE GATE'S SAFARI CHECK (owner, 17 Nov 2026) ─────────
 *
 * The Hosting deploy runs THIS FILE on the iPhone's engine before it releases anything
 * (deploy-hosting.yml → `safari`, beside the signed-in journeys' iPhone half). It cannot run the
 * whole WebKit suite there: in branch CI that is nine jobs, the longest over twenty minutes, and the
 * release would wait for all of them. So it asks the one question a release must not get wrong on
 * an iPhone: does every page still START? A module Safari's engine will not run takes its whole page
 * with it, and an installed phone updates INTO that version. The branch run that would have caught it
 * tested the branch; this tests the tree being released, which is main after the merge.
 *
 * Every engine runs it on branches too, with the rest of the smoke suite. The gate selects it by its
 * FILE NAME (workflow-hygiene.test.mjs holds the name and the job together), so a test added here
 * gates every release from then on: put only what an iPhone must never ship without in this file,
 * and nothing slow. The whole file took about a minute on the iPhone project when it was written.
 *
 * WHAT "OPENS" MEANS, page by page:
 *   - an app page marks itself usable (`waitForPageSettled`, which also knows the pages that
 *     settle on something else, or a beat later), AS IT SHIPS: a page a CONFIG switch can pause
 *     (`pausedBy`, scripts/app-pages.mjs) is served that switch as roster-data.js holds it, not the
 *     suite's default (the Link Designer's tests switch it on; every device runs the paused start);
 *   - the Calendar is opened by a signed-in member, so it must draw the month, not a sign-in card;
 *   - a guide shows its <main> text;
 *   - an old address lands on the page it now points to.
 * And on every one, NO UNCAUGHT EXCEPTION from the first byte to the settled page (`pageerror`: a
 * throw, or a rejected promise nothing handled). Console messages are not counted: a page reports a
 * failed read there and carries on, which is the app working, and the stubbed Firebase makes reads
 * fail that never would against the real one.
 */
import { test, expect, withConfigSwitch } from './fixtures.js';
import { seedSession, seedMember, seedMemberSession, waitForPageSettled } from './helpers.js';
import { APP_PAGES, GUIDE_PAGES, REDIRECT_PAGES } from '../scripts/app-pages.mjs';
import { CONFIG } from '../roster-data.js';

/**
 * Every uncaught exception the page throws, collected from before its first byte.
 * @param {import('@playwright/test').Page} page @returns {string[]}
 */
function thrownBy(page) {
    /** @type {string[]} */ const thrown = [];
    page.on('pageerror', e => thrown.push(e.message));
    return thrown;
}

/**
 * Serve `p` as it ships: a page a CONFIG switch can pause gets that switch as roster-data.js holds it, whatever the
 * suite's default. Call BEFORE page.goto().
 * @param {import('@playwright/test').Page} page @param {(typeof APP_PAGES)[number] | undefined} p
 */
function serveAsShipped(page, p) {
    if (!p?.pausedBy) return;
    const shipped = /** @type {Record<string, unknown>} */ (CONFIG)[p.pausedBy];
    if (typeof shipped !== 'boolean') throw new Error(`${p.file}: pausedBy names ${p.pausedBy}, which is not a CONFIG switch`);
    withConfigSwitch(page, p.pausedBy, shipped);
}

for (const p of APP_PAGES) {
    test(`${p.file} opens and settles, with nothing thrown`, async ({ page }) => {
        const thrown = thrownBy(page);
        serveAsShipped(page, p);
        if (p.id === 'calendar') {
            // A member with a Firebase identity, so the Calendar has a roster to draw. With a local
            // session alone it settles on its sign-in card, which would prove far less about the page.
            await seedMember(page);
            await seedMemberSession(page);
        } else {
            await seedSession(page, 'G. Miller');
        }
        await page.goto(p.url);
        await waitForPageSettled(page);
        if (p.id === 'calendar') {
            await expect(page.locator('#calLockWhy'), 'a signed-in member is asked to sign in').toHaveCount(0);
            expect(await page.locator('.calendar-day[data-detail-day]').count(),
                'the Calendar settled without drawing a month').toBeGreaterThanOrEqual(28);
        }
        expect(thrown, `${p.file} threw while it opened`).toEqual([]);
    });
}

for (const g of GUIDE_PAGES) {
    test(`${g.file} opens, with nothing thrown`, async ({ page }) => {
        const thrown = thrownBy(page);
        await page.goto(g.url);
        const main = page.locator('main');
        await expect(main).toBeVisible();
        expect(((await main.textContent()) ?? '').trim().length, `${g.file} shows no text`).toBeGreaterThan(500);
        expect(thrown, `${g.file} threw while it opened`).toEqual([]);
    });
}

for (const r of REDIRECT_PAGES) {
    // The address it lands on, and the page served there: './' (the archived Overtime page's and the retired Trains page's)
    // is the Calendar.
    const target = r.to.replace(/^\.\//, '');
    const served = target || 'index.html';
    test(`${r.file}, an old address, lands on ${served}`, async ({ page }) => {
        const thrown = thrownBy(page);
        serveAsShipped(page, APP_PAGES.find(p => p.file === served));
        await page.goto(`/${r.file}`);
        await expect(page).toHaveURL(new RegExp(`/${target.replace(/\./g, '\\.')}$`));
        // A guide shows its text to anybody; an app page (the Link Designer's old address, the Calendar) keeps its
        // main hidden behind the sign-in card, so there it is enough to have landed on the page itself.
        if (APP_PAGES.some(p => p.file === served)) await expect(page).not.toHaveTitle(/moved|archived/);
        else await expect(page.locator('main')).toBeVisible();
        expect(thrown, `${r.file} threw on its way to ${served}`).toEqual([]);
    });
}

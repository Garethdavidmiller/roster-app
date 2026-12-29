/**
 * double-tap.spec.js — somebody who double-taps everything, and a tap already on its way when something opens by itself
 * (overlay-tap.js; the rules themselves: test/overlay-tap.test.mjs), in a real browser.
 */
import { test, expect } from './fixtures.js';
import { seedCalendarMember, seedMemberSession, seedSession, clearNoticeFlags, isTouchProject, chooseType } from './helpers.js';
import { drawerAsDialog, openMenu, openAdminOnDecember } from './admin-helpers.js';
import { ONE_GESTURE_MS } from '../overlay-tap.js';
import { openInvented, openCheck, savedHours, YTD_18_DEC } from './paycalc-helpers.js';

/** Two taps on the middle of a control, as fast as a hand makes them: a finger's on a phone, a mouse's double click on a
 *  computer (which the browser counts as one: two clicks sent one by one are not). A finger's are timed as the page hears
 *  them, the way the app times them: see `doubleTapTest`. */
async function doubleTap(page, locator, gap = 120) {
    await locator.scrollIntoViewIfNeeded();
    const b = await locator.boundingBox();
    const x = b.x + b.width / 2, y = b.y + b.height / 2;
    if (!isTouchProject(test.info())) { await page.mouse.click(x, y, { clickCount: 2, delay: gap / 2 }); return; }
    await page.evaluate(() => { const w = /** @type {any} */ (window); w.__taps = []; w.__hear ??= (addEventListener('click', e => w.__taps.push(e.timeStamp), true), true); });
    await page.touchscreen.tap(x, y);
    await page.waitForTimeout(gap);
    await page.touchscreen.tap(x, y);
    const [first, second] = await page.evaluate(() => /** @type {any} */ (window).__taps);
    if (second - first >= ONE_GESTURE_MS) throw new TooSlow(`the two taps landed ${Math.round(second - first)} ms apart`);
}
class TooSlow extends Error {}
/**
 * A busy machine can send the second tap more than `ONE_GESTURE_MS` after the first. The app rightly takes that for two taps,
 * so it proves nothing either way (439 to 674 ms on GitHub's Safari runner, 27 Dec 2026): the journey starts again, from its
 * page load. Nothing else is tried again: what fails after two taps close enough is a failure.
 * @param {string} name @param {(o: { page: import('@playwright/test').Page, context: import('@playwright/test').BrowserContext }) => Promise<void>} journey
 */
const doubleTapTest = (name, journey) => test(name, async ({ page, context }) => {
    for (let tries = 1; ; tries++) {
        try { await journey({ page, context }); return; } catch (e) { if (!(e instanceof TooSlow) || tries === 5) throw e; }
    }
});
const calendar = async (page) => {
    await seedCalendarMember(page);
    await page.goto('/');
    await expect(page.locator('.calendar-day:not(.other-month)').first()).toBeVisible();
};

doubleTapTest('a double tap on ☰ opens the menu, and on a menu row what the row opens — never what lands under the finger', async ({ page }) => {
    await drawerAsDialog(page);
    await calendar(page);
    await doubleTap(page, page.locator('#navMenuBtn'));
    await expect(page.locator('#navPanel')).toHaveClass(/open/);
    await page.waitForTimeout(500);   // where About opened: once the menu's own step back had landed
    await expect(page.locator('#navPanel'), 'the second tap closed the menu or opened About').toHaveClass(/open/);
    await doubleTap(page, page.locator('.nav-panel-link--notices'));
    await expect(page.locator('#navNoticesLightbox')).toHaveClass(/open/);
    await page.waitForTimeout(500);
    await expect(page.locator('#navNoticesLightbox'), 'App Notices opened and shut').toHaveClass(/open/);
    await page.keyboard.press('Escape');
    await expect(page.locator('#navNoticesLightbox')).toBeHidden();
});

doubleTapTest('a double tap on 🚆 opens the Travel sheet and no website; a tap on a site, once it is read, still opens it', async ({ page, context }) => {
    /** @type {string[]} */ const tabs = [];
    context.on('page', p => tabs.push(p.url()));
    await context.route(/^https:\/\/(www\.nationalrail\.co\.uk|www\.realtimetrains\.co\.uk|www\.opentraintimes\.com|tfl\.gov\.uk)\//,
        route => route.fulfill({ status: 200, contentType: 'text/html', body: '<title>stand-in</title>' }));
    await calendar(page);
    await doubleTap(page, page.locator('#travelBtn'));
    await expect(page.locator('#travelSheet')).toHaveClass(/open/);
    await page.waitForTimeout(500);
    await expect(page.locator('#travelSheet'), 'the sheet opened and shut').toHaveClass(/open/);
    expect(tabs, 'a website nobody chose').toEqual([]);
    await page.locator('#travelSheet a.travel-link').first().click();
    await expect.poll(() => tabs.length).toBe(1);
});

// A sheet is gone a fifth of a second after its ✕ is tapped, so the second tap opened the day it had covered.
doubleTapTest('a double tap on a ✕ closes, and opens nothing of what lay beneath', async ({ page }) => {
    await calendar(page);
    for (const [open, sheet] of [['.calendar-day:not(.other-month) >> nth=9', '#dayDetailLightbox'], ['#travelBtn', '#travelSheet']]) {
        await page.locator(open).click();
        await expect(page.locator(sheet)).toHaveClass(/open/);
        await page.waitForTimeout(500);   // slid up, and nobody's double tap any more
        await doubleTap(page, page.locator(`${sheet} .lb-close`), 280);
        await expect(page.locator(sheet)).toBeHidden();
        await page.waitForTimeout(300);
        await expect(page.locator('.lb-overlay.visible'), 'the second tap opened what the first had uncovered').toHaveCount(0);
    }
});

doubleTapTest('a double tap on a section\'s heading is one answer: it opens or folds, and does not do both', async ({ page }) => {
    await seedMemberSession(page, 'G. Miller');
    await page.goto('/settings.html');
    const heading = page.locator('#passwordToggleHeader'), open = () => heading.locator('.collapse-chevron').getAttribute('aria-expanded');
    await expect(heading).toBeVisible();
    const was = await open();
    await doubleTap(page, heading.locator('h2'), 200);
    expect(await open(), 'opened and folded again, as if the heading did nothing').not.toBe(was);
});

doubleTapTest('a double tap on a day\'s type in Change a Shift chooses it, and does not drop it again', async ({ page }) => {
    await openAdminOnDecember(page);
    const row = page.locator('.day-row').filter({ has: page.locator('.type-pill-btn[data-type="annual_leave"]:not([disabled])') }).nth(1);
    await chooseType(row, 'sick');
    await page.waitForTimeout(600);
    await doubleTap(page, row.locator('.type-pill-btn[data-type="annual_leave"]'), 200);
    await expect(row.locator('.type-pill-btn[data-type="annual_leave"]')).toHaveAttribute('aria-pressed', 'true');
});

doubleTapTest('a double tap on Team opens the team\'s week, and another, on what it has become, goes back', async ({ page }) => {
    await calendar(page);
    for (const on of [true, false]) {
        await doubleTap(page, page.locator('#teamViewBtn'), 200);
        await page.waitForTimeout(500);
        expect(await page.evaluate(() => document.body.classList.contains('team-view-active')), on ? 'opened and closed again' : 'closed and opened again').toBe(on);
    }
});

doubleTapTest('two quick taps on ▶ are two months, and a key works at once in what it opened', async ({ page }) => {
    await calendar(page);
    // The month drawn, as its (hidden) heading says it.
    const month = async () => new Date(`1 ${await page.locator('#calendarDisplay h2').first().textContent()} 12:00`).getMonth();
    const start = await month();
    await doubleTap(page, page.locator('#nextMonth'), 60);
    await expect.poll(month, 'one of the two taps was lost').toBe((start + 2) % 12);
    await page.locator('#travelBtn').focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('#travelSheet')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('#travelSheet')).toBeHidden();
});

// Somebody who taps twice had the next question answered for them, by the second tap (the payslip check's second hundred run-throughs, 28 Dec 2026).
doubleTapTest('a double tap on an answer in the payslip check is one answer: the question it brings up is still to be asked', async ({ page }) => {
    await openInvented(page, { name: 'C. Checkexample', clock: '2026-12-19T09:00:00Z', payday: '2026-12-18', seed: { p59: savedHours({ satH: 0, otH: 2, rdwH: 0 }), ...YTD_18_DEC } });
    await openCheck(page);
    const line = (/** @type {string} */ k) => page.locator(`#payCheck .pck-line--total[data-line="${k}"]`);
    await doubleTap(page, line('bank').locator('[data-say="diff"]'));
    await doubleTap(page, page.locator('#payCheck [data-do="hours"]'));
    await expect(line('bank')).toContainText('different on yours');
    await expect(line('total').locator('[data-say]'), 'the pay before tax was answered by the second tap').toHaveCount(2);
    await expect(line('total')).not.toContainText('on yours');
});

test('a tap already on its way when a notice arrives neither closes it nor presses it; half a second later both work', async ({ page }) => {
    await page.clock.setFixedTime(new Date(2026, 11, 9, 9, 0));   // a day a notice is live: with none, this waited for nothing
    await seedCalendarMember(page);
    await clearNoticeFlags(page);
    // A notice, held as one opened this instant: the class is taken off by the page itself.
    await page.goto('/');
    const notice = page.locator('.lb-overlay.visible').filter({ has: page.locator('.notice-lb-content') });
    await page.waitForFunction(() => {
        const n = document.querySelector('.lb-overlay.visible .notice-lb-content');
        if (!n) return false;
        // THE FIRST FRAME IT IS SEEN: two taps made here, where a hand could not have aimed.
        const card = n.getBoundingClientRect(), overlay = n.closest('.lb-overlay');
        const at = (x, y) => document.elementFromPoint(x, y)?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1, clientX: x, clientY: y }));
        const close = n.querySelector('.lb-close').getBoundingClientRect();
        at(4, 4); at(close.x + close.width / 2, close.y + close.height / 2);
        window.__held = { arriving: document.body.classList.contains('overlay-arriving'), card: card.width, still: overlay.classList.contains('visible') };
        return true;
    }, null, { polling: 'raf', timeout: 15_000 });
    expect(await page.evaluate(() => /** @type {any} */ (window).__held)).toMatchObject({ arriving: true, still: true });
    await page.waitForTimeout(600);
    await expect(notice, 'closed by a tap aimed at the page').toHaveClass(/open/);
    await notice.locator('.lb-close').click();
    await expect(notice).toHaveCount(0);
});

test('a tap already on its way when Pay asks whose figures these are never answers "delete it"', async ({ page }) => {
    await seedSession(page, 'G. Miller');
    await page.addInitScript(() => { localStorage.setItem('myb_pc_rate', '20.74'); localStorage.removeItem('myb_pc_ns_migrated'); });
    await page.goto('/paycalc.html');
    await page.waitForFunction(() => {
        const no = document.querySelector('#dataOwnerLightbox.visible #dataOwnerFresh');
        if (!no) return false;
        const b = no.getBoundingClientRect(), x = b.x + b.width / 2, y = b.y + b.height / 2;
        document.elementFromPoint(x, y)?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1, clientX: x, clientY: y }));
        return true;
    }, null, { polling: 'raf', timeout: 15_000 });
    await page.waitForTimeout(600);
    await expect(page.locator('#dataOwnerLightbox')).toHaveClass(/open/);
    expect(await page.evaluate(() => performance.getEntriesByType('navigation')[0].type), 'answered by a tap aimed at the page: an answer deletes, then reloads').toBe('navigate');
});

test('a page reloaded with the menu or a sheet open leaves no step that Back spends on nothing', async ({ page }) => {
    await drawerAsDialog(page);
    await page.goto('/staff-guide.html');   // the page before, which one Back should reach
    await calendar(page);
    for (const open of [() => openMenu(page), () => page.locator('#travelBtn').click()]) {
        await open();
        await expect.poll(() => page.evaluate(() => !!(history.state?.mybNavPanel || history.state?.mybOverlay))).toBe(true);
        await page.reload();
        await expect(page.locator('.calendar-day:not(.other-month)').first()).toBeVisible();
        await expect.poll(() => page.evaluate(() => history.state?.mybNavPanel ?? history.state?.mybOverlay ?? null), 'left standing on the closed thing\'s step').toBeNull();
    }
    await page.goBack();
    await expect(page).toHaveURL(/staff-guide/);
});

// The step was taken as the page loaded, and a notice opening meanwhile was the entry it popped: closing the notice left the
// app altogether (v31.31's checks caught it on Pay).
test('a notice that opens as such a page comes back closes onto the page, not out of it', async ({ page }) => {
    await drawerAsDialog(page);
    await seedSession(page, 'G. Miller');
    await page.addInitScript(() => { localStorage.setItem('myb_pc_rate', '20.74'); localStorage.removeItem('myb_pc_ns_migrated'); });   // the ownership question, asked as the page starts
    await page.goto('/paycalc.html');
    const asks = page.locator('#dataOwnerLightbox');
    await expect(asks).toHaveClass(/visible/);
    await page.reload();   // with it open
    await expect(asks).toHaveClass(/visible/);
    await asks.locator('.lb-close').click();
    await expect(asks).not.toHaveClass(/visible/);
    await expect(page).toHaveURL(/paycalc/);
    await page.goBack();
    await expect(page, 'one Back leaves the page').not.toHaveURL(/paycalc/);
});

// With less movement asked for, the question has gone as its Back lands, and "Leave" follows the link in that same moment.
test('with less movement asked for, "Leave" over the About panel leaves, and one Back returns to the page', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await drawerAsDialog(page);
    await openAdminOnDecember(page);
    const row = page.locator('.day-row').filter({ has: page.locator('.type-pill-btn[data-type="shift"]:not([disabled])') }).first();
    await chooseType(row, 'shift');
    await row.locator('.day-start').fill('06:00');
    await openMenu(page);
    await page.locator('#navPanelBrand').click();
    await page.locator('#iconLightbox a[href*="guide"]').first().click();
    await page.getByRole('button', { name: 'Leave without saving', exact: true }).click();
    await expect(page, 'the page was stepped back as it was leaving').toHaveURL(/guide/);
    await page.goBack();
    await expect(page).toHaveURL(/admin\.html/);
});

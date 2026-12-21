/**
 * nav-drawer-swipe.spec.js — the menu drawer slides closed under a finger, as a bottom sheet drags down (owner,
 * 12 Dec 2026). drawer-drag.test.mjs holds the decisions; this drives the real drawer: a swipe left closes it through
 * its own close (Back entry and all), a short or vertical one leaves it open, and a swipe that starts on a pill closes
 * the drawer without opening the page.
 *
 * Real touch is a Chromium DevTools call (a synthetic PointerEvent cannot be captured), so the touch tests run on
 * Chromium, where they also prove `touch-action` lets a sideways move reach the page; the mouse test runs everywhere.
 */
import { test, expect } from './fixtures.js';
import { seedCalendarMember, waitForPageAtRest } from './helpers.js';
import { drawerAsDialog } from './admin-helpers.js';

test.beforeEach(async ({ page }) => { await seedCalendarMember(page); });

/** Open the Calendar's drawer and wait for it to have slid in — under the rail's width, where it is a drawer: on a computer
 *  the Calendar's menu is Satin's rail (its only design since SATIN_ONLY_PLAN.md 2.11), which no swipe closes.
 *  @param {import('@playwright/test').Page} page */
async function openDrawer(page) {
    await drawerAsDialog(page);
    await page.goto('/');
    await expect(page.locator('#teamMemberSelect option').first()).toBeAttached();
    await page.locator('#navMenuBtn').click();
    await expect(page.locator('#navMenuBtn')).toHaveAttribute('aria-expanded', 'true');
    await expect.poll(() => page.locator('#navPanel').evaluate(p => p.getBoundingClientRect().left), { message: 'the drawer has slid in' }).toBeGreaterThanOrEqual(-1);
    return /** @type {{ x: number, y: number, width: number, height: number }} */ (await page.locator('#navPanel').boundingBox());
}

/**
 * A real finger: touchStart at `from`, `steps` moves to `to`, touchEnd.
 * @param {import('@playwright/test').Page} page @param {{x:number,y:number}} from @param {{x:number,y:number}} to @param {number} [steps]
 */
async function swipe(page, from, to, steps = 10) {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
    const touch = (/** @type {string} */ type, /** @type {{x:number,y:number}[]} */ at) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: at });
    await touch('touchStart', [from]);
    for (let i = 1; i <= steps; i++) await touch('touchMove', [{ x: from.x + (to.x - from.x) * i / steps, y: from.y + (to.y - from.y) * i / steps }]);
    await touch('touchEnd', []);
}

/** Whether the drawer's own Back entry is still on top of the history. @param {import('@playwright/test').Page} page */
const drawerEntryOnTop = (page) => page.evaluate(() => !!history.state?.mybNavPanel);

test('drawer: a swipe left closes it, through its own close — the Back entry goes with it', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'real touch input is a Chromium DevTools call');
    const box = await openDrawer(page);
    expect(await drawerEntryOnTop(page), 'premise: an open drawer holds a Back entry').toBe(true);
    const y = box.y + box.height / 2;
    await swipe(page, { x: box.x + box.width - 30, y }, { x: box.x + 20, y });
    await expect(page.locator('#navMenuBtn')).toHaveAttribute('aria-expanded', 'false');
    await expect(page.locator('#navPanel')).not.toHaveClass(/\bopen\b/);
    await expect.poll(() => drawerEntryOnTop(page), { message: 'the drawer\'s Back entry is given back' }).toBe(false);
    await expect(page.locator('#navPanel')).not.toHaveClass(/is-dragging/);
    expect(await page.locator('#navPanel').evaluate(p => p.style.getPropertyValue('--drawer-drag')), 'nothing left from the drag').toBe('');
});

test('drawer: a short swipe snaps back, and a vertical one scrolls — the drawer stays open', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'real touch input is a Chromium DevTools call');
    const box = await openDrawer(page);
    const y = box.y + box.height / 2;
    // Short and slow: well under a quarter of the width, too slow to be a flick.
    await swipe(page, { x: box.x + box.width - 30, y }, { x: box.x + box.width - 60, y }, 30);
    await expect(page.locator('#navMenuBtn')).toHaveAttribute('aria-expanded', 'true');
    await expect.poll(() => page.locator('#navPanel').evaluate(p => p.getBoundingClientRect().left), { message: 'it snaps back home' }).toBeGreaterThanOrEqual(-1);
    // Up the list: a scroll, never a drag.
    await swipe(page, { x: box.x + box.width / 2, y: box.y + box.height - 80 }, { x: box.x + box.width / 2 - 20, y: box.y + 120 });
    await expect(page.locator('#navMenuBtn')).toHaveAttribute('aria-expanded', 'true');
    expect(await drawerEntryOnTop(page)).toBe(true);
});

test('drawer: a swipe that starts on a pill closes the drawer and never opens the page', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'real touch input is a Chromium DevTools call');
    await openDrawer(page);
    const pill = page.locator('#navPanel a.nav-panel-pill').first();
    const p = /** @type {{ x: number, y: number, width: number, height: number }} */ (await pill.boundingBox());
    const at = { x: p.x + p.width - 20, y: p.y + p.height / 2 };
    const url = page.url();
    await swipe(page, at, { x: Math.max(2, at.x - 200), y: at.y });
    await expect(page.locator('#navMenuBtn')).toHaveAttribute('aria-expanded', 'false');
    // The swipe's close gives the drawer's Back entry back; a pill press keeps it until its page replaces this one. So
    // once the entry is gone either the close ran or the page has gone — no sleep standing in for "long enough".
    await expect.poll(() => drawerEntryOnTop(page)).toBe(false);
    expect(page.url(), 'no page was opened').toBe(url);
});

test('drawer: a swipe left on the dim beside it closes it too', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'real touch input is a Chromium DevTools call');
    const box = await openDrawer(page);
    const vw = /** @type {{ width: number }} */ (page.viewportSize()).width;
    const y = box.y + box.height / 2;
    await swipe(page, { x: Math.min(vw - 10, box.x + box.width + 60), y }, { x: 10, y });
    await expect(page.locator('#navMenuBtn')).toHaveAttribute('aria-expanded', 'false');
    await expect.poll(() => drawerEntryOnTop(page)).toBe(false);
});

test('drawer: a mouse dragged left closes it as a finger does, and a tap still taps', async ({ page }) => {
    const box = await openDrawer(page);
    const y = box.y + box.height / 2;
    await page.mouse.move(box.x + box.width - 30, y);
    await page.mouse.down();
    for (let i = 1; i <= 10; i++) await page.mouse.move(box.x + box.width - 30 - i * (box.width - 50) / 10, y);
    await page.mouse.up();
    await expect(page.locator('#navMenuBtn')).toHaveAttribute('aria-expanded', 'false');
    // A short drag on the dim snaps back — and the click a mouse sends on release is the drag's, not a tap on the
    // dim, which would close the drawer the drag had just decided to keep.
    await page.locator('#navMenuBtn').click();
    await expect(page.locator('#navMenuBtn')).toHaveAttribute('aria-expanded', 'true');
    await expect.poll(() => page.locator('#navPanel').evaluate(p => p.getBoundingClientRect().left)).toBeGreaterThanOrEqual(-1);
    const vw = /** @type {{ width: number }} */ (page.viewportSize()).width;
    const dimX = Math.min(vw - 10, box.x + box.width + 60);
    await page.mouse.move(dimX, y);
    await page.mouse.down();
    for (let i = 1; i <= 10; i++) await page.mouse.move(dimX - i * 3, y);   // 30px: a drag, too short to close
    await page.mouse.up();
    await waitForPageAtRest(page);   // the snap back has finished: what is asserted is where the drawer came to rest
    await expect(page.locator('#navMenuBtn'), 'a short drag on the dim keeps the drawer open').toHaveAttribute('aria-expanded', 'true');
    // A plain press after it is a press: the ✕ closes.
    await page.locator('#navPanelClose').click();
    await expect(page.locator('#navMenuBtn')).toHaveAttribute('aria-expanded', 'false');
});

test('drawer: a mouse dragged left inside the guide search selects text and leaves the drawer open', async ({ page }) => {
    await openDrawer(page);   // under the rail's width, so the menu is the drawer that slides, as on a phone
    const search = page.locator('#navGuideSearchInput');
    await expect(search, 'premise: the drawer has a search field').toBeVisible();
    await search.fill('railcard rules');
    // Search mode lifts the box to the drawer's top (nav-guide-search.js → syncSearchMode). Measured before it had,
    // the press landed on the drawer below where the box had been, and that drag closed it (19 Dec 2026, 3 in 5 on a
    // loaded machine). Measure where the box will be pressed.
    await expect(page.locator('#navPanel')).toHaveClass(/\bnav-panel--searching\b/);
    const f = /** @type {{ x: number, y: number, width: number, height: number }} */ (await search.boundingBox());
    const y = f.y + f.height / 2;
    await page.mouse.move(f.x + f.width - 8, y);
    await page.mouse.down();
    for (let i = 1; i <= 10; i++) await page.mouse.move(f.x + f.width - 8 - i * (f.width - 16) / 10, y);
    await page.mouse.up();
    await waitForPageAtRest(page);
    await expect(page.locator('#navMenuBtn')).toHaveAttribute('aria-expanded', 'true');
});

// What "no page opens" holds on Chromium is the PLATFORM as much as drawer-drag.js: the release's click goes to the element
// the drag captured, the drawer, never the pill — deleting the swallow's preventDefault left this green (test audit,
// 21 Dec 2026). The swallow itself is drawer-drag.test.mjs's, timed there.
test('drawer: a mouse dragged left from a pill closes it — the link is not dragged, and no page opens', async ({ page }) => {
    await openDrawer(page);
    const pill = page.locator('#navPanel a.nav-panel-pill').first();
    const p = /** @type {{ x: number, y: number, width: number, height: number }} */ (await pill.boundingBox());
    const at = { x: p.x + p.width - 20, y: p.y + p.height / 2 };
    const url = page.url();
    await page.mouse.move(at.x, at.y);
    await page.mouse.down();
    for (let i = 1; i <= 12; i++) await page.mouse.move(at.x - i * 15, at.y);
    await page.mouse.up();
    await expect(page.locator('#navMenuBtn')).toHaveAttribute('aria-expanded', 'false');
    await expect.poll(() => drawerEntryOnTop(page)).toBe(false);   // as the touch case above: the close, not the page
    expect(page.url(), 'no page was opened').toBe(url);
    expect(await page.evaluate(() => String(getSelection() ?? '')), 'and no text is left selected').toBe('');
});

test('drawer: zoomed in, a sideways pan is the reader\'s, not a swipe — the drawer stays open', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'zoom and real touch are Chromium DevTools calls');
    const box = await openDrawer(page);
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setPageScaleFactor', { pageScaleFactor: 2 });
    await expect.poll(() => page.evaluate(() => visualViewport?.scale ?? 1), { message: 'premise: the page is zoomed in' }).toBeGreaterThan(1.5);
    await expect.poll(() => page.locator('#navPanel').evaluate(p => getComputedStyle(p).touchAction), { message: 'zoomed, the drawer gives sideways panning back' }).not.toContain('pan-y');
    const y = box.y + box.height / 4;
    await swipe(page, { x: box.x + box.width / 2, y }, { x: box.x + 5, y });
    await waitForPageAtRest(page);
    await expect(page.locator('#navMenuBtn'), 'a zoomed reader\'s pan never closes the drawer').toHaveAttribute('aria-expanded', 'true');
    await cdp.send('Emulation.setPageScaleFactor', { pageScaleFactor: 1 });
});

test('drawer: closed by Escape with the mouse still down, it is not left following a mouse with no button', async ({ page }) => {
    const box = await openDrawer(page);
    const y = box.y + box.height / 2;
    await page.mouse.move(box.x + box.width - 30, y);
    await page.mouse.down();
    await page.keyboard.press('Escape');
    await expect(page.locator('#navMenuBtn'), 'premise: Escape closed it with the button down').toHaveAttribute('aria-expanded', 'false');
    // Fully gone before the button comes up, so the release lands on the page and the drawer never hears it.
    await expect.poll(() => page.locator('#navPanel').evaluate(p => getComputedStyle(p).visibility)).toBe('hidden');
    await page.mouse.up();
    await page.locator('#navMenuBtn').click();
    await expect(page.locator('#navMenuBtn')).toHaveAttribute('aria-expanded', 'true');
    await expect.poll(() => page.locator('#navPanel').evaluate(p => p.getBoundingClientRect().left)).toBeGreaterThanOrEqual(-1);
    // A mouse merely passing left across it, no button down: nothing.
    for (let i = 0; i <= 10; i++) await page.mouse.move(box.x + box.width - 30 - i * (box.width - 50) / 10, y);
    await waitForPageAtRest(page);
    await expect(page.locator('#navMenuBtn'), 'a hover is never a drag').toHaveAttribute('aria-expanded', 'true');
    await expect(page.locator('#navPanel')).not.toHaveClass(/is-dragging/);
    // …and a real drag still works: the swipe was not left stuck on the old pointer.
    await page.mouse.move(box.x + box.width - 30, y);
    await page.mouse.down();
    for (let i = 1; i <= 10; i++) await page.mouse.move(box.x + box.width - 30 - i * (box.width - 50) / 10, y);
    await page.mouse.up();
    await expect(page.locator('#navMenuBtn')).toHaveAttribute('aria-expanded', 'false');
});

test('drawer: closed by Escape mid-drag and reopened by key, the first click on a pill still opens its page', async ({ page }) => {
    await openDrawer(page);
    const pill = page.locator('#navPanel a.nav-panel-pill').first();
    const p = /** @type {{ x: number, y: number, width: number, height: number }} */ (await pill.boundingBox());
    const y = p.y + p.height / 2;
    // A drag decided on the pill, then Escape with the button still down: its release lands on the page.
    await page.mouse.move(p.x + p.width - 20, y);
    await page.mouse.down();
    for (let i = 1; i <= 3; i++) await page.mouse.move(p.x + p.width - 20 - i * 8, y);
    await page.keyboard.press('Escape');
    await expect.poll(() => page.locator('#navPanel').evaluate(el => getComputedStyle(el).visibility)).toBe('hidden');
    await page.mouse.up();
    // Reopened from the keyboard, so the mouse never moves: the next thing the drawer hears is the press.
    await page.locator('#navMenuBtn').focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('#navMenuBtn')).toHaveAttribute('aria-expanded', 'true');
    await expect.poll(() => page.locator('#navPanel').evaluate(el => el.getBoundingClientRect().left)).toBeGreaterThanOrEqual(-1);
    const href = await pill.getAttribute('href');
    // The mouse stays where the old drag left it, so the press must wait for the drawer to be still, fully in and the
    // pill under the pointer. On WebKit the slide could still be running when it landed — logged at a left edge of -69
    // and -243 px after a check that had passed — so the press met the dim and closed the drawer (a CI failure,
    // 19 Dec 2026: 1 in 20 runs locally before this wait).
    const at = { x: p.x + p.width - 20 - 3 * 8, y };
    await expect.poll(() => page.evaluate(({ x, y: py }) => {
        const panel = /** @type {HTMLElement} */ (document.getElementById('navPanel'));
        if (panel.getAnimations().some(a => a.playState === 'running') || panel.getBoundingClientRect().left < -1) return null;
        return document.elementFromPoint(x, py)?.closest('a.nav-panel-pill')?.getAttribute('href') ?? null;
    }, at), { message: 'the drawer is still, and the pill is under the pointer' }).toBe(href);
    await page.mouse.down();
    await page.mouse.up();
    await expect.poll(() => page.url(), { message: 'the old drag was not still held, swallowing this click' }).toContain(String(href).replace(/^\.\//, ''));
});

// ("In the new design the same swipe closes it" went with the Calendar's move to Satin only, SATIN_ONLY_PLAN.md 2.11: the
// Calendar's drawer is Satin's on every device, so the first test above is that swipe.)

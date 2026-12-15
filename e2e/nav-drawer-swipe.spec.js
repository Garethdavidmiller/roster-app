/**
 * nav-drawer-swipe.spec.js — the menu drawer slides closed under a finger, as a bottom sheet drags down (owner,
 * 12 Dec 2026). drawer-drag.test.mjs holds the decisions; this drives the real drawer: a swipe left closes it through
 * its own close (Back entry and all), a short or vertical one leaves it open, and a swipe that starts on a pill closes
 * the drawer without opening the page.
 *
 * Real touch is a Chromium DevTools call (a synthetic PointerEvent cannot be captured), so the touch tests run on
 * Chromium, where they also prove `touch-action` lets a sideways move reach the page; the mouse test runs everywhere.
 */
import { test, expect, asStaffSee } from './fixtures.js';
import { seedCalendarMember } from './helpers.js';
import { RAIL_MIN_WIDTH } from '../satin-common.js';

test.beforeEach(async ({ page }) => { await seedCalendarMember(page); });

/** Open the Calendar's drawer and wait for it to have slid in. @param {import('@playwright/test').Page} page */
async function openDrawer(page) {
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
    await page.waitForTimeout(400);   // past the drawer's own navigation defer, had the pill been pressed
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
    await page.waitForTimeout(300);
    await expect(page.locator('#navMenuBtn'), 'a short drag on the dim keeps the drawer open').toHaveAttribute('aria-expanded', 'true');
    // A plain press after it is a press: the ✕ closes.
    await page.locator('#navPanelClose').click();
    await expect(page.locator('#navMenuBtn')).toHaveAttribute('aria-expanded', 'false');
});

test('drawer: a mouse dragged left inside the guide search selects text and leaves the drawer open', async ({ page }) => {
    // Satin, as staff see it: today's shared layer went at its move to Satin only (SATIN_ONLY_PLAN.md 2.10). Under the
    // rail's width, so the menu is the drawer that slides, as on a phone.
    await asStaffSee(page);
    const size = page.viewportSize();
    if (size && size.width >= RAIL_MIN_WIDTH) await page.setViewportSize({ width: RAIL_MIN_WIDTH - 80, height: size.height });
    await openDrawer(page);
    const search = page.locator('#navGuideSearchInput');
    await expect(search, 'premise: the drawer has a search field').toBeVisible();
    await search.fill('railcard rules');
    const f = /** @type {{ x: number, y: number, width: number, height: number }} */ (await search.boundingBox());
    const y = f.y + f.height / 2;
    await page.mouse.move(f.x + f.width - 8, y);
    await page.mouse.down();
    for (let i = 1; i <= 10; i++) await page.mouse.move(f.x + f.width - 8 - i * (f.width - 16) / 10, y);
    await page.mouse.up();
    await page.waitForTimeout(300);
    await expect(page.locator('#navMenuBtn')).toHaveAttribute('aria-expanded', 'true');
});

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
    await page.waitForTimeout(400);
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
    await page.waitForTimeout(300);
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
    await page.waitForTimeout(300);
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
    await page.mouse.down();
    await page.mouse.up();
    await expect.poll(() => page.url(), { message: 'the old drag was not still held, swallowing this click' }).toContain(String(href).replace(/^\.\//, ''));
});

test('drawer: in the new design the same swipe closes it', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'real touch input is a Chromium DevTools call');
    test.skip((page.viewportSize()?.width ?? 0) >= RAIL_MIN_WIDTH, 'on a wide screen the new design stands the drawer as a rail, never opened');
    await page.addInitScript(k => localStorage.setItem(k, '1'), 'myb_satin_calendar');
    const box = await openDrawer(page);
    await expect(page.locator('body')).toHaveClass(/\bsatinnav\b/);
    const y = box.y + box.height / 2;
    await swipe(page, { x: box.x + box.width - 30, y }, { x: box.x + 20, y });
    await expect(page.locator('#navMenuBtn')).toHaveAttribute('aria-expanded', 'false');
});

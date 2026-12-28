// @ts-check
/**
 * press.spec.js — A PRESS ANSWERS (SATIN_DESIGN_LANGUAGE.md §7.1): every control a finger can reach shows, while it is held,
 * that it was reached. The browser's grey tap flash is off (shared-base.css), and until 22 Dec 2026 only the controls that
 * had been given a press of their own said anything instead: on a phone 88 of the 139 looks on ten pages did nothing. The rule is by
 * what a thing IS (shared-cards.css, guide-shell.css → A PRESS ANSWERS), so this reads every control rather than a list.
 *
 * WebKit draws `:active` only where the document listens for a touch; that listener is checked by name, since a mouse
 * press, which is what a test can hold down, does not need it.
 */
import { test, expect } from './fixtures.js';
import { atRest, seedCalendarMember, seedMemberSession, suppressCalendarNotices } from './helpers.js';
import { openReturning } from './paycalc-helpers.js';
import { STATES } from './satin-states.js';

/** What the browser makes of a held control that shows nothing, for the failure to say: iPhone's engine runs only on CI.
 *  @param {import('@playwright/test').Locator} c */
const why = c => c.evaluate(e => `:active ${e.matches(':active')}, opacity ${getComputedStyle(e).opacity}, display ${getComputedStyle(e).display}`);

/** Hold each distinct control on the screen and read whether anything about it changed. A control is one LOOK: tag, first
 *  class and height. @param {import('@playwright/test').Page} page @returns {Promise<{ held: number, silent: string[] }>} */
async function pressEach(page) {
    // Let go where it was held, and the press swallowed so nothing opens. Letting go elsewhere drags: in Safari a held link
    // starts the browser's own drag, and every mouse call after it hangs (CI, 22 Dec 2026).
    await page.evaluate(() => addEventListener('click', e => { e.preventDefault(); e.stopImmediatePropagation(); }, true));
    // What each press reached. Straight after a scroll Safari can put one where the page used to be: that press says nothing
    // about the control, so it is made again; one that did reach it and changed nothing is the failure.
    await page.evaluate(() => addEventListener('mousedown', e => { /** @type {any} */ (window).__pressed = e.target; }, true));
    const count = await page.evaluate(() => {
        const seen = new Set(); let n = 0;
        for (const e of document.querySelectorAll('button, a[href], summary, [role="button"], [role="gridcell"][tabindex], .huddle-file-label')) {
            const r = e.getBoundingClientRect();
            if (r.width < 4 || !e.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue;
            if (e.matches(':disabled, [aria-disabled="true"], .other-month') || getComputedStyle(e).pointerEvents === 'none') continue;
            const look = `${e.tagName}.${e.classList[0] ?? e.id}.${Math.round(r.height)}`;
            if (seen.has(look)) continue;
            seen.add(look); e.setAttribute('data-press', String(n++));
        }
        return n;
    });
    /** @type {string[]} */ const silent = []; let held = 0;
    for (let i = 0; i < count; i++) {
        const c = page.locator(`[data-press="${i}"]:not([inert])`).first();   // the Calendar copies a month's heading to swipe it
        if (!await c.count()) continue;
        const name = await c.evaluate(e => `${e.tagName.toLowerCase()}#${e.id}.${e.className}`.slice(0, 80));
        const look = () => c.evaluate(e => { const s = getComputedStyle(e); return [s.opacity, s.transform, s.backgroundColor, s.color].join('|'); });
        let reached = false;
        for (let tries = 0; tries < 4 && !reached; tries++) {
            await c.scrollIntoViewIfNeeded();
            await atRest(page);
            const at = await c.evaluate(e => {
                const r = e.getBoundingClientRect();
                for (const [fx, fy] of [[.5, .5], [.2, .5], [.8, .5], [.5, .2], [.5, .8]]) {
                    const x = r.left + r.width * fx, y = r.top + r.height * fy; const hit = document.elementFromPoint(x, y);
                    if (hit && (hit === e || e.contains(hit)) && hit.closest('button, a[href], summary, [role="button"], [role="gridcell"], .huddle-file-label') === e) return { x, y };
                }
                return null;   // under a bar, or wholly covered by its own inner control
            });
            if (!at) break;
            await page.mouse.move(at.x, at.y);
            await atRest(page);   // a hover still fading in would read as the press's answer
            const before = await look();
            await page.mouse.down();
            // A press may fade in (a control's own `transition`), so it is given a moment before it is called silent.
            let answered = await expect.poll(look, { timeout: 400, intervals: [0, 30, 60, 100] }).not.toBe(before).then(() => true, () => false);
            // With no window, Safari's engine can start a press's fade and never tick its clock (reduced motion makes it 0.01ms, and it
            // stood at 0 for a second: the Safari nightly, 23 Dec 2026). A fade that was started is finished, then read; a dead control starts none.
            if (!answered) { await c.evaluate(e => e.getAnimations().filter(a => a.effect?.getComputedTiming().endTime !== Infinity).forEach(a => a.finish())); answered = await look() !== before; }
            reached = await c.evaluate(e => e.contains(/** @type {any} */ (window).__pressed));
            if (reached) { held++; if (!answered) silent.push(`${name} — stayed ${before}; ${await why(c)}`); }
            else if (tries === 3) silent.push(`${name} — no press ever reached it`);
            await page.mouse.up();
        }
    }
    return { held, silent };
}

/** @type {Array<[string, number, (page: import('@playwright/test').Page) => Promise<void>]>} name, at least this many looks, opener */
const PAGES = [
    ['the Calendar', 8, async page => { await seedCalendarMember(page); await suppressCalendarNotices(page); await page.goto('/'); await expect(page.locator('.calendar-day').first()).toBeVisible(); }],
    ['Admin', 8, async page => { await seedMemberSession(page); await page.goto('/admin.html'); await expect(page.locator('.day-row').first()).toBeVisible(); }],
    ['Settings', 5, async page => { await seedMemberSession(page); await page.goto('/settings.html'); await expect(page.locator('#contactCard')).toBeVisible(); }],
    ['the Pay Calculator', 10, async page => { await openReturning(page); }],
    ['Operations, a file card open', 5, async page => { await STATES['ops-huddle-date'](page); await page.keyboard.press('Escape'); await expect(page.locator('#huddleUploadCard .huddle-file-label')).toBeVisible(); }],
    ['a mistyped address', 1, async page => { await STATES['not-found'](page); }],
    ['the old address', 2, async page => { await STATES['moved-pay'](page); }],
    ['a guide', 4, async page => { await page.goto('/staff-guide.html'); await expect(page.locator('.chip').first()).toBeVisible(); }],
];
for (const [name, least, open] of PAGES) test(`${name}: every control answers while it is held`, async ({ page }) => {
    test.slow();   // every control on the page, one at a time: 31 s for Pay in Safari on CI (25 Dec 2026)
    await page.emulateMedia({ reducedMotion: 'reduce' });   // no press may lean on movement alone (--press-scale is 1 here)
    await open(page);
    // Settled first: a page still arriving hides controls under its fade and moves the menu under a held press (iPhone, CI, 22 Dec 2026).
    let shown = -1;
    await expect.poll(async () => { await atRest(page); const was = shown; shown = await page.locator('button:visible, a[href]:visible').count(); return shown === was; }, { intervals: [300] }).toBe(true);
    const { held, silent } = await pressEach(page);
    expect(held, 'premise: controls were found and held').toBeGreaterThanOrEqual(least);
    expect(silent, `held, and showed nothing:\n  ${silent.join('\n  ')}`).toEqual([]);
});

test('an iPhone draws a press: the document listens for a touch on an app page and on a guide', async ({ page }) => {
    await page.addInitScript(() => {
        const add = document.addEventListener;
        document.addEventListener = /** @this {Document} */ function (/** @type {string} */ type, /** @type {any} */ fn, /** @type {any} */ o) {
            if (type === 'touchstart' && o?.passive) /** @type {any} */ (window).__touch = true;
            return add.call(this, type, fn, o);
        };
    });
    for (const url of ['/', '/settings.html', '/staff-guide.html']) {
        await page.goto(url);
        await expect.poll(() => page.evaluate(() => /** @type {any} */ (window).__touch === true), { message: url }).toBe(true);
    }
});

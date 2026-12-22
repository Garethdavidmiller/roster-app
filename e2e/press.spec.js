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

/** What the browser makes of a held control that shows nothing: is it `:active` and `:hover`, does a forced restyle draw it,
 *  and does a second press, with no scroll before it, draw it? Said in the failure, since iPhone's engine runs only on CI.
 *  @param {import('@playwright/test').Page} page @param {import('@playwright/test').Locator} c @param {{ x: number, y: number }} at */
async function why(page, c, at) {
    const now = () => c.evaluate(e => { const deep = (/** @type {string} */ s) => { const d = [...document.querySelectorAll(s)].at(-1); return d ? `${d.tagName.toLowerCase()}#${d.id}` : 'none'; };
        return `active ${e.matches(':active')} (deepest ${deep(':active')}), hover ${e.matches(':hover')} (deepest ${deep(':hover')}), opacity ${getComputedStyle(e).opacity}`; });
    const first = await now();
    // Which part of the shared press rule the browser does not take: each piece alone sets its own mark.
    const W = ':where(button, a[href], summary, [role="button"], [role="option"], [role="gridcell"][tabindex], .calendar-day, .month-year)', N = ':not(:disabled, [aria-disabled="true"], .other-month)';
    const pieces = { a: 'button:active', b: ':where(button):active', c: 'body :where(button):active', d: 'body[class*="satin"] button:active', e: `body[class*="satin"] :where(button, a[href]):not(:disabled):active`, f: `body[class*="satin"] ${W}:active`, g: `body[class*="satin"] :where(button)${N}:active`, h: `body[class*="satin"] ${W}${N}:active`, i: `body[class*="satin"] ${W}:active${N}`, j: `body[class*="satin"] ${W}${N}` };
    await page.mouse.up();
    await page.addStyleTag({ content: Object.entries(pieces).map(([k, q]) => `${q} { --e2e-${k}: 1; }`).join('\n') });
    await atRest(page); await page.mouse.move(at.x, at.y); await page.mouse.down();
    const took = await c.evaluate((e, ps) => { const st = getComputedStyle(e); return Object.entries(ps).map(([k, q]) => `${k} ${e.matches(q) ? 'm' : '-'}${st.getPropertyValue(`--e2e-${k}`).trim() || '0'}`).join(' ') + ` opacity ${st.opacity}`; }, pieces);
    const rules = await c.evaluate(e => { /** @type {string[]} */ const out = []; const walk = (/** @type {any} */ rs) => { for (const r of rs) { if (r.style?.opacity && r.selectorText && e.matches(r.selectorText)) out.push(`${r.selectorText.slice(0, 90)} { ${r.style.opacity} }`); else if (r.cssRules?.length) walk(r.cssRules); } }; for (const sh of document.styleSheets) try { walk(sh.cssRules); } catch { /* another origin */ } return out.join(' ; '); });
    return `held: ${first}; pieces: ${took}; rules: ${rules}`;
}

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
        for (const e of document.querySelectorAll('button, a[href], summary, [role="button"], [role="gridcell"][tabindex]')) {
            const r = e.getBoundingClientRect();
            if (r.width < 4 || !e.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue;
            if (e.matches(':disabled, [aria-disabled="true"], .other-month') || getComputedStyle(e).pointerEvents === 'none') continue;
            const look = `${e.tagName}.${e.classList[0] ?? e.id}.${Math.round(r.height)}`;
            if (seen.has(look)) continue;
            seen.add(look); e.setAttribute('data-press', String(n++));
        }
        return n;
    });
    /** @type {string[]} */ const silent = []; let held = 0; /** @type {string[]} */ const unfaded = [];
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
                    if (hit && (hit === e || e.contains(hit)) && hit.closest('button, a[href], summary, [role="button"], [role="gridcell"]') === e) return { x, y };
                }
                return null;   // under a bar, or wholly covered by its own inner control
            });
            if (!at) break;
            await page.mouse.move(at.x, at.y);
            await atRest(page);   // a hover still fading in would read as the press's answer
            const before = await look();
            await page.mouse.down();
            // A press may fade in (a control's own `transition`), so it is given a moment before it is called silent.
            const answered = await expect.poll(look, { timeout: 400, intervals: [0, 30, 60, 100] }).not.toBe(before).then(() => true, () => false);
            reached = await c.evaluate(e => e.contains(/** @type {any} */ (window).__pressed));
            if (reached) { held++; const now = await look(); if (now.split('|')[0] === before.split('|')[0]) unfaded.push(`${name} ${before} → ${now}`); if (!answered) silent.push(`${name} — stayed ${before}; ${await why(page, c, at)}`); }
            else if (tries === 3) silent.push(`${name} — no press ever reached it`);
            await page.mouse.up();
        }
    }
    if (silent.length) silent.push(`UNFADED: ${unfaded.join('\n    ')}`);
    return { held, silent };
}

/** @type {Array<[string, number, (page: import('@playwright/test').Page) => Promise<void>]>} name, at least this many looks, opener */
const PAGES = [
    ['the Calendar', 8, async page => { await seedCalendarMember(page); await suppressCalendarNotices(page); await page.goto('/'); await expect(page.locator('.calendar-day').first()).toBeVisible(); }],
    ['Admin', 8, async page => { await seedMemberSession(page); await page.goto('/admin.html'); await expect(page.locator('.day-row').first()).toBeVisible(); }],
    ['Settings', 5, async page => { await seedMemberSession(page); await page.goto('/settings.html'); await expect(page.locator('#contactCard')).toBeVisible(); }],
    ['the Pay Calculator', 10, async page => { await openReturning(page); }],
    ['a guide', 4, async page => { await page.goto('/staff-guide.html'); await expect(page.locator('.chip').first()).toBeVisible(); }],
];
for (const [name, least, open] of PAGES) test(`${name}: every control answers while it is held`, async ({ page }) => {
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

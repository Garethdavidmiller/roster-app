/**
 * calendar-desktop.spec.js — the Calendar (index.html): the desktop audit (CAL1–CAL12; CAL4 has no test here) and the header
 * from 768px.
 *
 * Split by feature out of calendar.spec.js on 25 Nov 2026, test for test and unchanged; what more than
 * one calendar-*.spec.js file needs is in calendar-helpers.js. Every file keeps the old file's
 * `beforeEach`, so each test still starts signed in as a member. The Calendar's access gate is
 * calendar-access.spec.js.
 */
import { test, expect } from './fixtures.js';
import { seedSession, seedCalendarMember, seedMemberSession, isTouchProject } from './helpers.js';
import { sheetFiles } from '../scripts/app-pages.mjs';
import AxeBuilder from '@axe-core/playwright';

// ── Calendar access ─────────────────────────────────────────────────────────────────────────────
// The Calendar opens only for a signed-in member (since the staff PIN was retired, 23 Nov 2026; from
// v20.12 the PIN opened it too), so a spec that simply loads index.html gets the sign-in card and none
// of the roster. Every test in this file is about what the Calendar DOES once it is open, not about
// the gate, so each page starts signed in as a member with no calendar picked on this device
// (`seedCalendarMember`) — the member's own calendar. Until the PIN went it started on a PIN viewer,
// whose `getSession()` was null; the tests that existed only for that state (the first-run prompt,
// the station PC's Team View and bug report) went with it. The gate itself is calendar-access.spec.js.
test.beforeEach(async ({ page }) => { await seedCalendarMember(page); });

// ══ THE DESKTOP AUDIT (Nov 2026) ═══════════════════════════════════════════════════════════════════
// The Calendar had been reviewed through a phone; these are what a laptop and a large screen showed.
// One test per finding, each measuring what a member sees (a contrast, a position, a size) rather
// than that a rule exists, and each mutation-checked: reverting its fix fails it.

/** Puts `__rgb` (any CSS colour → the sRGB bytes a canvas paints) and `__contrast` (the WCAG ratio
 *  of two opaque colours) on the page, so oklch, color-mix and rgba all compare as painted.
 *  @param {import('@playwright/test').Page} page */
function installColourProbe(page) {
    return page.addInitScript(() => {
        const w = /** @type {any} */ (window);
        w.__rgb = (/** @type {string} */ c) => {
            const ctx = /** @type {CanvasRenderingContext2D} */ (document.createElement('canvas').getContext('2d'));
            ctx.fillStyle = c;
            ctx.fillRect(0, 0, 1, 1);
            return [...ctx.getImageData(0, 0, 1, 1).data];
        };
        w.__contrast = (/** @type {string} */ a, /** @type {string} */ b) => {
            const lum = (/** @type {number[]} */ rgb) => rgb.slice(0, 3)
                .map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; })
                .reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
            const [hi, lo] = [lum(w.__rgb(a)), lum(w.__rgb(b))].sort((x, y) => y - x);
            return (hi + 0.05) / (lo + 0.05);
        };
        w.__sameColour = (/** @type {string} */ a, /** @type {string} */ b) => JSON.stringify(w.__rgb(a)) === JSON.stringify(w.__rgb(b));
        /** A see-through fill as painted over what is under it, as an opaque `rgb()`. */
        w.__over = (/** @type {string} */ top, /** @type {string} */ under) => {
            const ctx = /** @type {CanvasRenderingContext2D} */ (document.createElement('canvas').getContext('2d'));
            ctx.fillStyle = under; ctx.fillRect(0, 0, 1, 1);
            ctx.fillStyle = top; ctx.fillRect(0, 0, 1, 1);
            const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
            return `rgb(${r}, ${g}, ${b})`;
        };
        /** What a CSS expression resolves to on this page, read back off a throwaway element. */
        w.__resolve = (/** @type {string} */ prop, /** @type {string} */ value, /** @type {string} */ read) => {
            const probe = document.createElement('i');
            probe.style.setProperty(prop, value);
            document.body.append(probe);
            const out = getComputedStyle(probe).getPropertyValue(read);
            probe.remove();
            return out;
        };
    });
}

/** The page's painted colours on `el` once its transitions have finished — a reading mid-fade is
 *  neither the old colour nor the new. @param {import('@playwright/test').Locator} loc */
const settledPaint = (loc) => loc.evaluate(el => Promise.all(el.getAnimations().map(a => a.finished)).then(() => {
    const cs = getComputedStyle(el);
    return { fg: cs.color, bg: cs.backgroundColor, transform: cs.transform };
}));

// CAL1 — the Pay button's hover fill was the pale print gold under white text: 1.03:1, the label gone
// the moment the pointer arrived. Pay's own darker green now, as the day panel's Pay button.
// IN SATIN (the Calendar's only design since 2.11) Pay is in the navy dock, and its hover is a faint white wash over the
// navy, so the fill is measured as painted — the wash over the dock — and the words against that.
test('desktop: the Pay button keeps its label under the pointer', async ({ page }, info) => {
    test.skip(isTouchProject(info), 'there is no hover on a touch screen');
    await page.setViewportSize({ width: 1366, height: 768 });
    await installColourProbe(page);
    await seedMemberSession(page, 'G. Miller');
    await page.goto('/');
    await expect(page.locator('.calendar-day').first()).toBeVisible();
    const pay = page.locator('#payBtn');
    const rest = await settledPaint(pay);
    await pay.hover();
    const hover = await settledPaint(pay);
    expect(hover.bg, 'premise: the hover state is what was measured').not.toBe(rest.bg);
    const ratio = await page.evaluate(([fg, bg]) => {
        const w = /** @type {any} */ (window);
        const dock = getComputedStyle(/** @type {Element} */ (document.querySelector('.sp-bar'))).backgroundColor;
        return w.__contrast(w.__over(fg, w.__over(bg, dock)), w.__over(bg, dock));
    }, [hover.fg, hover.bg]);
    expect(ratio, `"Pay" is ${ratio.toFixed(2)}:1 on its hover fill`).toBeGreaterThanOrEqual(4.5);
});

// The Pay button opens the payslip PAID in the month on screen — the 💷 in its grid (owner, 10 Nov
// 2026: "it defaults to December's payslip when we haven't had November's yet"). The calculator
// read the month as the payslip whose SHIFTS covered the 15th, which from November 2026 is paid the
// month after. The rule is `periodPaidInMonth` (unit-tested); this drives the button, because the
// rule is only the answer if the page asks it.
// …and once November's payday has been paid, November is the payslip being earned now (owner, 27 Nov
// 2026: "It is November 27th so it really should have changed to the next payslip on November 21st").
for (const [when, title, chosen, why] of /** @type {const} */ ([
    ['2026-11-10T09:00:00Z', 'the Pay button opens the payslip paid in the month on screen, not the month after',
        '● Paid 20 November 2026 · P36', 'November\'s payslip, still to be paid — the ● one — not 18 Dec'],
    ['2026-11-27T09:00:00Z', 'in the month we are in, once its payday has been paid, the Pay button opens the next payslip',
        '● Paid 18 December 2026 · P40', 'the payslip being earned — the ● one — not 20 Nov, already paid'],
])) {
    test(title, async ({ page }) => {
        await page.clock.setFixedTime(new Date(when));
        await seedMemberSession(page, 'G. Miller');
        await page.goto('/');
        await expect(page.locator('.calendar-day').first()).toBeVisible();
        await page.locator('#payBtn').click();
        await page.waitForURL(/paycalc\.html\?month=2026-11$/);
        const picker = page.locator('#periodSelect');
        await expect(picker.locator('option').first()).toBeAttached();
        await expect.poll(() => picker.evaluate(s => /** @type {HTMLSelectElement} */ (s).selectedOptions[0]?.textContent), why).toBe(chosen);
    });
}

// CAL2 — the desktop controls are ONE centred row, and Team view used to remove the month's half of
// it, so everything slid ~200px: the click after Team landed on 📝 Admin (a double-click on Team
// opened Admin at every desktop width), the click after Month on Next →. The slot is now kept.
// IN SATIN the five are the dock under the card, and Team Week View's card is a different height from the month's, so
// the dock moved with the view (101px at 1366×860; 2.11). It now keeps its place (owner, 16 Dec 2026): the toggle is
// under the pointer after Team and after Month, at every desktop width and at a short window, where the month is a few
// pixels taller than the screen and the dock sticks.
for (const [width, height] of [[1024, 800], [1100, 800], [1280, 650], [1366, 860], [1920, 1080]]) {
    test(`desktop: the Team/Month toggle stays under the pointer at ${width}×${height}, and a double-click is not a trip to Admin`, async ({ page }, info) => {
        test.skip(isTouchProject(info), 'a pointer that stays where it clicked');
        await page.setViewportSize({ width, height });
        await seedMemberSession(page, 'G. Miller');
        await page.goto('/');
        await expect(page.locator('.calendar-day').first()).toBeVisible();
        const box = /** @type {{x: number, y: number, width: number, height: number}} */ (await page.locator('#teamViewBtn').boundingBox());
        const x = box.x + box.width / 2, y = box.y + box.height / 2;
        const under = () => page.evaluate(([px, py]) => document.elementFromPoint(px, py)?.closest('button')?.id ?? null, [x, y]);
        // Where the dock stands, not only that the toggle is still under the pointer: a 71px dock that moved 7px still
        // passes the pointer check, and that move was a fault too (a short window, where the month is taller than it).
        const dockTop = () => page.locator('.sp-bar').evaluate(el => Math.round(el.getBoundingClientRect().top));
        const monthDock = await dockTop();

        await page.mouse.click(x, y);
        await expect(page.locator('.team-week-text')).toBeVisible();
        expect(await dockTop(), 'the dock moved when the view changed to Team').toBe(monthDock);
        await expect(page.locator('#prevMonth'), 'the month row stays on show in Team view').toBeHidden();
        expect(await under(), 'after Team, the pointer is not over the toggle — the dock moved').toBe('teamViewBtn');
        await page.mouse.click(x, y);
        await expect(page.locator('.calendar-day').first()).toBeVisible();
        expect(await under(), 'after Month, the pointer is over another control').toBe('teamViewBtn');

        await page.mouse.dblclick(x, y);
        await expect(page.locator('.calendar-day, .team-week-text').first(), 'a double-click left the Calendar\'s two views').toBeVisible();
        expect(new URL(page.url()).pathname, 'a double-click on Team left the Calendar').not.toMatch(/admin/);
    });
}

// CAL3 — the day cells' keyboard ring was gold, drawn inside the cell: 1.0:1 on today's gold and
// 1.3–1.5:1 on the pale days. Navy, outside the cell, is read against the card whatever the day.
test('desktop: a keyboard-focused day has a navy ring outside it, against the card', async ({ page }, info) => {
    test.skip(isTouchProject(info), 'a keyboard');
    await page.clock.setFixedTime(new Date('2026-07-15T09:00:00Z'));
    await page.setViewportSize({ width: 1366, height: 768 });
    await installColourProbe(page);
    await seedMemberSession(page, 'G. Miller');
    await page.goto('/');
    await expect(page.locator('.calendar-day.today')).toBeVisible();
    // Tab from the month heading to today. In Satin (2.11) the heading's name picker and › come first.
    await page.locator('.month-year').focus();
    for (let i = 0; i < 6 && !(await page.evaluate(() => document.activeElement?.matches('.calendar-day.today'))); i++) await page.keyboard.press('Tab');
    const ring = await page.evaluate(() => {
        const w = /** @type {any} */ (window);
        const el = /** @type {Element} */ (document.activeElement);
        const cs = getComputedStyle(el);
        const card = getComputedStyle(/** @type {Element} */ (document.querySelector('.calendar-container'))).backgroundColor;
        return { today: el.classList.contains('today'), keyboard: el.matches(':focus-visible'), style: cs.outlineStyle,
            offset: parseFloat(cs.outlineOffset), navy: w.__sameColour(cs.outlineColor, w.__resolve('color', 'var(--primary-blue)', 'color')),
            onCard: w.__contrast(cs.outlineColor, card) };
    });
    expect(ring, 'Tab from the month heading lands on today, by keyboard').toMatchObject({ today: true, keyboard: true, style: 'solid' });
    expect(ring.navy, 'the ring is not the light-surface navy').toBe(true);
    expect(ring.offset, 'the ring is drawn inside the cell, on the day\'s own colour').toBeGreaterThanOrEqual(0);
    expect(ring.onCard, `the ring is ${ring.onCard.toFixed(2)}:1 on the card`).toBeGreaterThanOrEqual(3);
});

// CAL5 — a 1366×768 laptop's browser window is about 1366×650, and the last week of a five-row month
// sat wholly below its fold (the row floor meant to help could never apply: a row is as tall as its
// tallest cell's content, and every row as tall as the tallest). A short window keeps the desktop's
// cell and tightens only its spacing (v26.02). 1280×672 is a 1920×1200 laptop at Windows' 150%:
// until v26.02 the badge and the time shared a line there that an Early badge or today's cell could
// not fit, and the cell that stacked made every row 75px, so August's last week ended 72px below this
// window. Measured at v26.02, the same at both sizes: July ends at 574px with its legend at 634, August
// at 641. Today's cell is the reason for 20–24px of that: see `.calendar-day.today` in the block.
for (const [width, height] of /** @type {const} */ ([[1366, 650], [1280, 672]])) {
    for (const [month, when, rows] of /** @type {const} */ ([['July 2026', '2026-07-15T09:00:00Z', 5], ['August 2026', '2026-08-18T09:00:00Z', 6]])) {
        test(`desktop: the whole month fits a laptop window, ${width}×${height} — ${month}, ${rows} rows`, async ({ page }, info) => {
            test.skip(isTouchProject(info), 'a laptop window');
            await page.clock.setFixedTime(new Date(when));
            await page.setViewportSize({ width, height });
            await seedMemberSession(page, 'G. Miller');
            await page.goto('/');
            await expect(page.locator('.calendar-day.today')).toBeVisible();
            const g = await page.evaluate(() => {
                const cells = [...document.querySelectorAll('.calendar-day')];
                return { cells: cells.length, scrolled: window.scrollY, vh: innerHeight,
                    last: cells[cells.length - 1].getBoundingClientRect().bottom,
                    legend: /** @type {Element} */ (document.querySelector('.legend')).getBoundingClientRect().bottom };
            });
            expect(g.cells, `${month} draws ${rows} weeks`).toBe(rows * 7);
            expect(g.scrolled).toBe(0);
            expect(g.last, `the last week ends ${Math.round(g.last - g.vh)}px below the window`).toBeLessThanOrEqual(g.vh);
            if (rows === 5) expect(g.legend, 'with five rows the legend is on screen too').toBeLessThanOrEqual(g.vh);
        });
    }
}

// The owner, from a laptop (13 Nov 2026): "it looks fine on a desktop PC but on this laptop the
// calendar looks weird". A short window put the badge and the time side by side — and stacked them
// again wherever a cell was too narrow for that, so at 1280px one month drew two kinds of day. Every
// day now has the desktop's order at every short size: the date, the badge beneath it, the time
// beneath that. Today is an Early with a time on purpose: its 3px border made it the first to stack.
// IN SATIN (2.11) a day's words are its face (calendar-renderer.js → cellFace): the kind, then the start, then the end,
// a line each, under the date's line — so what is held is that each line stands under the one before.
for (const [width, height] of /** @type {const} */ ([[1024, 600], [1280, 672], [1366, 650]])) {
    test(`desktop: a short window draws every day as the desktop does, date over badge over time, at ${width}×${height}`, async ({ page }, info) => {
        test.skip(isTouchProject(info), 'a laptop window');
        await page.clock.setFixedTime(new Date('2026-11-13T09:00:00Z'));
        await page.setViewportSize({ width, height });
        await seedMemberSession(page, 'G. Miller');
        await page.addInitScript(() => {
            const w = /** @type {any} */ (window); w.__E2E = w.__E2E || {};
            w.__E2E.docs = [12, 13].map(d => ({ id: 'early' + d, memberName: 'G. Miller', date: `2026-11-${d}`,
                type: 'shift', value: '06:20-14:20', note: '' }));
        });
        await page.goto('/');
        await expect(page.locator('.calendar-day.today .sf-start')).toHaveAttribute('data-t', '06:20');
        const days = await page.evaluate(() => [...document.querySelectorAll('.calendar-day:not(.other-month)')]
            .filter(c => c.querySelector('.sf-start'))
            .map(c => {
                const box = (/** @type {string} */ s) => /** @type {Element} */ (c.querySelector(s)).getBoundingClientRect();
                const kind = box('.sf-kind'), start = box('.sf-start'), end = box('.sf-end');
                return { day: c.querySelector('.day-number')?.textContent,
                    stacked: start.top >= kind.bottom - 1 && end.top >= start.bottom - 1 };
            }));
        expect(days.length, 'premise: the month has days that show a time').toBeGreaterThan(10);
        expect(days.filter(d => !d.stacked).map(d => d.day), 'days whose words share a line').toEqual([]);
    });
}

// A short cell's badge line starts ~22px down, under the corner marks: at the desktop's size and
// height a bank holiday's ⭐ ran onto the right end of a badge as wide as the desktop's (v26.02).
// IN SATIN (2.11) the mark is the cell's corner (`.sf-corner`, or the kind's glyph where the day has no mark) and the
// words are centred lines (`.sf-body`); each line's box is its words, so no box of them may meet the corner's.
test('desktop: on a short window the corner marks clear the badge beneath them', async ({ page }, info) => {
    test.skip(isTouchProject(info), 'a laptop window');
    await page.clock.setFixedTime(new Date('2026-12-16T09:00:00Z'));
    await page.setViewportSize({ width: 1024, height: 600 });
    await seedMemberSession(page, 'G. Miller');
    await page.goto('/');
    await expect(page.locator('.calendar-day.bank-holiday').first()).toBeVisible();
    const marks = await page.evaluate(() => [...document.querySelectorAll('.calendar-day.bank-holiday, .calendar-day.payday, .calendar-day.cutoff')]
        .filter(c => c.querySelector('.sf-body > *') && c.querySelector('.sf-corner, .sf-glyph'))
        .map(c => {
            const corner = /** @type {Element} */ (c.querySelector('.sf-corner, .sf-glyph')).getBoundingClientRect();
            // The gap between the corner and the nearest line of words, across or down: negative where they meet.
            const gap = Math.min(...[...c.querySelectorAll('.sf-body > *')].map(l => {
                const r = l.getBoundingClientRect();
                return Math.max(corner.left - r.right, r.left - corner.right, corner.top - r.bottom, r.top - corner.bottom);
            }));
            return { day: c.querySelector('.day-number')?.textContent, gap };
        }));
    expect(marks.length, 'premise: December has bank holidays, a payday and a cut-off with words').toBeGreaterThanOrEqual(3);
    expect(marks.filter(m => m.gap < 0), 'a corner mark reaches into the words beside it').toEqual([]);
});

// CAL6 + CAL10 — a desktop cell held a phone's 10px badge word and 11px time, and the Team view a
// phone's 11px everywhere, with the name column's 88px phone cap cutting two names short at 1024px.
// IN SATIN (2.11) a day's words are its face's lines, sized by Satin (satin-pages.spec.js holds them growing with a big
// screen), so for the month what is held here is that none is cut: each line's words, measured at their own width,
// inside the line's box, and the box inside the cell.
test('desktop: the cells and the Team week read at desktop sizes, and nothing is cut short at 1024px', async ({ page }, info) => {
    test.skip(isTouchProject(info), 'a desktop window');
    await page.clock.setFixedTime(new Date('2026-07-15T09:00:00Z'));
    await page.setViewportSize({ width: 1024, height: 768 });
    await seedMemberSession(page, 'G. Miller');
    await page.goto('/');
    await expect(page.locator('.calendar-day.today')).toBeVisible();
    const token = (/** @type {string} */ name) => page.evaluate(n => getComputedStyle(document.documentElement).getPropertyValue(n).trim(), name);

    const month = await page.evaluate(() => {
        const cells = [...document.querySelectorAll('.calendar-day:not(.other-month)')];
        // A cell clips what overflows it, and a drawn line's words cannot be ranged, so each is measured at its own width.
        const cut = cells.filter(c => [...c.querySelectorAll('.sf-body > [data-t]')].some(e => {
            const line = /** @type {HTMLElement} */ (e), room = line.clientWidth;
            line.style.width = 'max-content';
            const ink = line.getBoundingClientRect().width;
            line.style.width = '';
            const t = line.getBoundingClientRect(), box = c.getBoundingClientRect();
            return ink > room + 0.5 || t.left < box.left || t.right > box.right || t.bottom > box.bottom;
        })).length;
        return { lines: document.querySelectorAll('.calendar-day:not(.other-month) .sf-body > [data-t]').length, cut };
    });
    expect(month.lines, 'premise: the month has words to measure').toBeGreaterThan(20);
    expect(month.cut, 'a day\'s words run out of its cell').toBe(0);

    await page.locator('#teamViewBtn').click();
    await expect(page.locator('.team-table tbody tr').nth(15)).toBeAttached();
    const team = await page.evaluate(() => {
        const fs = (/** @type {string} */ s) => getComputedStyle(/** @type {Element} */ (document.querySelector(s))).fontSize;
        const cut = [...document.querySelectorAll('.team-table tbody th.tv-name-col')].filter(th => {
            const r = document.createRange(); r.selectNodeContents(th);
            const cs = getComputedStyle(th);
            return r.getBoundingClientRect().width > th.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) + 0.5;
        }).map(th => th.textContent);
        return { name: fs('.team-table tbody th.tv-name-col'), cell: fs('.tv-cell'), day: fs('.team-table thead th:nth-child(2)'), cut };
    });
    // IN SATIN (2.11) a computer's names are body-sized and the day heads and cells stay badge-sized, which is how it fits
    // as many days beside the names as the previous design did (satin-calendar.spec.js) — where the previous design
    // stepped every one up to the small size.
    expect(team, 'Satin\'s Team week sizes on a computer').toMatchObject({ name: await token('--type-body'), cell: await token('--type-badge'), day: await token('--type-badge') });
    expect(team.cut, 'a name in the Team week is cut short').toEqual([]);
});

// CAL7 — the header logo is a Tab stop, and so is the ✕ on each glass panel; none had a ring of its
// own, so each fell back to the shared navy one — on navy. They wear the light ring now.
// (CAL7 — "the header logo wears the light focus ring, and the glass panels' ✕ the gold one" — went with the Calendar's
// move to Satin only, 2.11: on a computer the header is the rail's and the panels are white, and satin-pages.spec.js →
// "every focus ring stands out from its surface" holds the rail's, the bar's and every pop-up's ✕ ring against its own
// surface.)

// CAL8 — in Team view the toggle wore the chosen gold and announced "pressed" while its word named
// the OTHER view. It is an action in both views: navy, never pressed, named for where it goes.
// IN SATIN (2.11) it is one of the dock's five, so "navy" became the dock's own: the same paint as Admin beside it, in
// both views — never a chosen state.
test('the Team toggle is an action in both views: navy, never pressed, named for where it goes', async ({ page }) => {
    await installColourProbe(page);
    await seedMemberSession(page, 'G. Miller');
    await page.goto('/');
    await expect(page.locator('.calendar-day').first()).toBeVisible();
    const btn = page.locator('#teamViewBtn');
    const state = async () => {
        await page.mouse.move(1, 1);                             // a hover is a different fill
        const { bg } = await settledPaint(btn);
        const admin = (await settledPaint(page.locator('#adminBtn'))).bg;
        return btn.evaluate((el, [fill, other]) => ({ pressed: el.getAttribute('aria-pressed'), active: el.classList.contains('active'),
            navy: /** @type {any} */ (window).__sameColour(fill, other) }), [bg, admin]);
    };
    expect(await state(), 'the month view').toEqual({ pressed: null, active: false, navy: true });
    await btn.click();
    await expect(btn).toContainText('Month');
    await expect(btn, 'it names the view it goes back to').toHaveAccessibleName(/month/i);
    expect(await state(), 'the Team view').toEqual({ pressed: null, active: false, navy: true });
});

// CAL9 — today's rule comes after the hover's at equal specificity, so its scale replaced the lift
// and today was the one day that did not move under the pointer.
// IN SATIN no day lifts: a day answers the pointer with a shadow and its edge. Today kept its gold ring and answered with
// nothing — drawn the same under the pointer as at rest (2.11) — so it was the odd one out again, by keeping still in a
// different way. Now it answers too (owner, 16 Dec 2026), its ring kept: nothing moves, and every day, today included,
// answers.
test('desktop: no day moves under the pointer, and every day answers it, today included', async ({ page }, info) => {
    test.skip(isTouchProject(info), 'there is no hover on a touch screen');
    await page.clock.setFixedTime(new Date('2026-07-15T09:00:00Z'));
    await page.setViewportSize({ width: 1366, height: 768 });
    await seedMemberSession(page, 'G. Miller');
    await page.goto('/');
    const today = page.locator('.calendar-day.today');
    await expect(today).toBeVisible();
    const other = page.locator('.calendar-day:not(.today):not(.other-month)').nth(3);
    const lift = async (/** @type {import('@playwright/test').Locator} */ day) => {
        const { transform } = await settledPaint(day);
        return page.evaluate(t => new DOMMatrixReadOnly(t).f, transform);   // the page's own parser
    };
    await page.mouse.move(1, 1);
    expect(await lift(today), 'at rest today sits in place').toBe(0);
    const otherAtRest = (await other.evaluate(el => getComputedStyle(el).boxShadow));
    const todayAtRest = await today.evaluate(el => [getComputedStyle(el).boxShadow, getComputedStyle(el).borderTopColor]);
    await today.hover();
    expect(await lift(today), 'under the pointer today moves').toBe(0);
    await expect.poll(() => today.evaluate(el => getComputedStyle(el).borderTopColor), { message: 'today answers the pointer: its edge' }).not.toBe(todayAtRest[1]);
    await expect.poll(() => today.evaluate(el => getComputedStyle(el).boxShadow), { message: 'today answers the pointer: its shadow' }).not.toBe(todayAtRest[0]);
    expect(await today.evaluate(el => getComputedStyle(el).boxShadow), 'today keeps its gold ring under the pointer').toContain('0px 0px 0px 3.5px');
    await other.hover();
    expect(await lift(other), 'under the pointer a day moves').toBe(0);
    await expect.poll(() => other.evaluate(el => getComputedStyle(el).boxShadow), { message: 'a day answers the pointer' }).not.toBe(otherAtRest);
});

// CAL11 — the month cancelled the context menu for every pointer, so a desktop lost the browser's
// right-click menu over the whole grid. A long press on a touch screen is still refused its menu; a
// right press no longer starts a swipe either, since its menu can take the pointerup that ends one.
test('desktop: a right-click on the month gets the browser\'s menu; a long press on a touch screen does not', async ({ page }, info) => {
    test.skip(isTouchProject(info), 'a mouse');
    await seedMemberSession(page, 'G. Miller');
    await page.goto('/');
    await expect(page.locator('.calendar-day').first()).toBeVisible();
    await page.evaluate(() => {
        document.addEventListener('contextmenu', e => { /** @type {any} */ (window).__menuRefused = e.defaultPrevented; });
    });
    const cell = page.locator('.calendar-day:not(.other-month)').nth(10);
    const box = /** @type {{x: number, y: number, width: number, height: number}} */ (await cell.boundingBox());
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down({ button: 'right' });
    expect(await page.evaluate(() => document.querySelectorAll('.carousel-panel').length), 'a right press began a swipe').toBe(0);
    await page.mouse.up({ button: 'right' });
    expect(await page.evaluate(() => /** @type {any} */ (window).__menuRefused), 'the right-click menu was refused').toBe(false);
    await expect(page.locator('#dayDetailLightbox'), 'a right-click is not a click').not.toHaveClass(/\bopen\b/);

    // A long press: its pointerdown, then the menu it asks for. Synthetic, because a desktop engine
    // has no touch to press with — it is the handler's decision being tested, not the platform.
    const refused = await cell.evaluate(el => {
        el.dispatchEvent(new PointerEvent('pointerdown', { pointerType: 'touch', isPrimary: true, bubbles: true }));
        const menu = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
        el.dispatchEvent(menu);
        el.dispatchEvent(new PointerEvent('pointercancel', { pointerType: 'touch', isPrimary: true, bubbles: true }));
        return menu.defaultPrevented;
    });
    expect(refused, 'a long press opened a menu in the middle of the swipe gesture').toBe(true);
});

// ONE BUTTON, ONE PRESS (22 Dec 2026): the Huddle's "Open" faded when pressed while the circular's, the same button, went in.
test('desktop: the document viewers\' two buttons are pressed alike', async ({ page }) => {
    await seedMemberSession(page, 'G. Miller');
    await page.goto('/');
    await expect(page.locator('.calendar-day').first()).toBeVisible();
    const pressed = [];
    for (const cls of ['huddle-open-btn', 'doc-open-btn']) {
        await page.evaluate(c => {
            const b = document.createElement('button'); b.className = c; b.id = 'pressed'; b.textContent = 'Open';
            b.style.cssText = 'position:fixed;left:20px;top:20px;width:200px;z-index:99999;transition:none'; document.body.append(b);
        }, cls);
        await page.locator('#pressed').hover();
        await page.mouse.down();
        pressed.push(await page.locator('#pressed').evaluate(el => ({ transform: getComputedStyle(el).transform, opacity: getComputedStyle(el).opacity })));
        await page.mouse.up();
        await page.locator('#pressed').evaluate(el => el.remove());
    }
    expect(pressed[0]).toEqual(pressed[1]);
    expect(pressed[0].transform, 'premise: a press moves it').not.toBe('none');
});

// "YOU ARE HERE" IS SEEN (the stylesheet audit, 22 Dec 2026). The pulse ran for months and showed nothing: Satin's resting Today out-ranked
// the one shadow its animation drives; and Safari drew nothing while the shadow read an animated custom property. Read with the animation held at its strongest, and at rest.
test('desktop: coming back to this month pulses today\'s glow, and reduced motion holds it still', async ({ page }) => {
    await seedMemberSession(page, 'G. Miller');
    await page.setViewportSize({ width: 1366, height: 768 });
    const glows = async (/** @type {boolean} */ still) => {
        await page.emulateMedia({ reducedMotion: still ? 'reduce' : 'no-preference' });
        await page.goto('/');
        await expect(page.locator('.calendar-day.today')).toBeVisible();
        // Read INSIDE the page, off the cell the listener holds: a month read landing between two reads from here could redraw it.
        await page.evaluate(() => {
            const w = /** @type {any} */ (window);
            w.__today = (/** @type {Element|undefined} */ cell) => {
                const el = cell ?? /** @type {Element} */ (document.querySelector('#calendarDisplay > .calendar-container:not(.carousel-panel) .calendar-day.today'));
                const shadow = getComputedStyle(el).boxShadow, alphas = [...shadow.matchAll(/\/ ([\d.]+)\)|rgba\([^)]*, ([\d.]+)\)/g)].map(m => Number(m[1] ?? m[2]));
                const layers = shadow.split(/,(?![^(]*\))/), spread = (/** @type {string} */ l) => parseFloat(l.match(/(-?[\d.]+)px(?: inset)?$/)?.[1] ?? '0');
                return { glow: Math.max(0, ...alphas.filter(a => a < 1)), rings: layers.length, past: spread(layers[2] ?? '') - spread(layers[1] ?? '') };
            };
            // Held at 40%, where the glow is strongest, on the frame it starts: half a second is not a thing to race.
            document.addEventListener('animationstart', e => {
                if (e.animationName !== 'todayPulse') return;
                for (const a of /** @type {Element} */ (e.target).getAnimations()) { a.pause(); a.currentTime = 200; }
                requestAnimationFrame(() => requestAnimationFrame(() => { w.__mid = w.__today(e.target); }));   // as a painted frame has it
            });
        });
        const read = () => page.evaluate(() => /** @type {any} */ (window).__today());
        const rest = await read();
        await page.locator('#nextMonth').click();
        await expect(page.locator('#backToNow')).toBeVisible();
        await page.locator('#backToNow').click();
        if (still) {
            await expect(page.locator('#calendarDisplay > .calendar-container:not(.carousel-panel) .calendar-day.today')).toHaveClass(/\btoday-pulse\b/);
            return { rest, mid: await read() };
        }
        await page.waitForFunction(() => /** @type {any} */ (window).__mid);
        return { rest, mid: await page.evaluate(() => /** @type {any} */ (window).__mid) };
    };
    const moving = await glows(false);
    expect(moving.rest.rings, 'premise: Today at rest is two rings and a glow').toBe(3);
    expect(moving.mid.glow, `mid-pulse the glow is ${moving.mid.glow}, at rest ${moving.rest.glow}: nothing shows`).toBeGreaterThan(moving.rest.glow + 0.2);
    expect(moving.mid.past, 'and it stands out past the gold ring, which covers a glow that only brightens').toBeGreaterThan(0);
    expect(moving.mid.rings, 'and Today keeps its rings').toBe(3);
    const stilled = await glows(true);
    expect(stilled.mid.glow, 'reduced motion: the resting glow').toBeCloseTo(stilled.rest.glow, 2);
});

// CAL12 — the way back to now says what it does in words, on a desktop as on a phone: "📍 Back to this month"
// in the heading (owner, 21 Dec 2026). The Team view's help names no gesture a mouse cannot make,
// bar the line that is touch-only.
test('desktop: the way back says where it goes, and the Team view help is not all taps', async ({ page }) => {
    await seedMemberSession(page, 'G. Miller');
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.goto('/');
    const back = page.locator('#backToNow');
    await expect(page.locator('.calendar-day').first()).toBeVisible();
    await expect(back, 'on this month there is nothing to go back to').toBeHidden();
    await page.locator('#nextMonth').click();
    await expect(back).toBeVisible();
    await expect(back, 'the words are the name, for a voice user').toHaveAccessibleName('Back to this month');
    await page.locator('#teamViewBtn').click();
    await page.locator('#teamHelpBtn').click();
    const help = await page.locator('#tipsLbBody .tips-lb-item').allTextContents();
    await page.locator('#tipsLightboxClose').click();
    await page.locator('#teamViewBtn').click();
    expect(help.length).toBeGreaterThan(2);
    expect(help.filter(t => /^\s*Tap\b/.test(t)), 'the help tells a mouse user to tap').toEqual([]);
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(back, 'a phone\'s says it too').toHaveAccessibleName('Back to this month');
});

// X1 — the Calendar draws its own header, and a hop from it to any other page rearranged the
// header: 62px against 72, a 32px logo against 40, the title 24px/700 against 20px/800, a gradient
// canvas against flat navy. The width differs by decision (--page-max-width); nothing else may.
// FROM 768px, which is where shared.css's `.app-header` takes these numbers — so a tablet either way
// up, not only a desktop. 768 is the boundary the Calendar's own ≤768px block shares, the
// width where source order decides; 800 is a tablet in portrait. Below 768 the two headers still
// differ, and a phone on its side keeps the Calendar's compact header: neither is in this contract.
// BOTH IN SATIN, WHAT STAFF SEE (Admin's move to Satin only, 2.9): no card page draws today's header any more, so the
// Calendar is asked for Satin too. From the rail's width (1366) neither page draws a header: the rail stands in for both.
for (const [width, height] of [[768, 1024], [800, 1280], [1366, 768]]) {
    test(`from 768px the Calendar's header is every other page's header, metric for metric — ${width}px`, async ({ page }, info) => {
        test.skip(width > 1023 && isTouchProject(info), 'a desktop window');
        await page.setViewportSize({ width, height });
        await seedMemberSession(page, 'G. Miller');
        if (width >= 1024) {
            // "No header" is no header DRAWN: beside the rail it stays in the tree, clipped to a pixel, as the page's banner and
            // its <h1> (screen-reader pass, 16 Dec 2026), so a header wider than a pixel is the one this asks about.
            const railInstead = async () => ({ rail: await page.locator('body.sp-rail').count(),
                header: await page.evaluate(() => [...document.querySelectorAll('.header, .app-header')].filter(h => h.getBoundingClientRect().width > 1).length) });
            await page.goto('/');
            await expect(page.locator('.calendar-day').first()).toBeVisible();
            await expect.poll(railInstead, { message: 'the Calendar: the rail, no header' }).toEqual({ rail: 1, header: 0 });
            await page.goto('/admin.html');
            await expect.poll(railInstead, { message: 'Admin: the rail, no header' }).toEqual({ rail: 1, header: 0 });
            return;
        }
        const measure = () => page.evaluate(() => {
            const header = /** @type {Element} */ (document.querySelector('.header, .app-header'));
            const logo = /** @type {Element} */ (header.querySelector('img'));
            const h1 = /** @type {Element} */ (header.querySelector('h1'));
            const burger = /** @type {Element} */ (header.querySelector('.btn-burger'));
            const range = document.createRange(); range.selectNodeContents(h1);
            const words = /** @type {DOMRect} */ ([...range.getClientRects()].pop());   // the title's line, past the logo
            const h = header.getBoundingClientRect(), l = logo.getBoundingClientRect(), b = burger.getBoundingClientRect();
            const cs = getComputedStyle(h1), body = getComputedStyle(document.body);
            return { top: Math.round(h.top), height: Math.round(h.height), logo: [Math.round(l.width), Math.round(l.height)],
                gap: Math.round(words.left - l.right), titleTop: Math.round(words.top), size: cs.fontSize, weight: cs.fontWeight,
                // Where the burger sits inside its header: the one control both headers share, in the same place.
                burger: [Math.round(b.left - h.left), Math.round(b.top - h.top)],
                canvas: `${body.backgroundImage} ${body.backgroundColor}` };
        });
        await page.goto('/');
        await expect(page.locator('.calendar-day').first()).toBeVisible();
        const calendar = await measure();
        // Admin: Satin only since 2.9, like every card page, and its header the sub-pages' (`satinmast`).
        await page.goto('/admin.html');
        await expect(page.locator('.app-header h1')).toBeVisible();
        expect(calendar, `the Calendar's header against Admin's at ${width}px`).toEqual(await measure());
    });
}

// …and a phone on its SIDE is not a tablet. 915×412 is wider than 768, but the landscape block keeps
// the compact header there so the month fits a 412px-tall screen — the tablet rule must not reach it.
// IN SATIN (2.11) every width under the rail's wears one masthead (satin-pages.spec.js: 56px, at 375 and 320px), so a
// phone on its side wears the phone's: the same height, logo and name as upright.
test('a phone on its side keeps the phone\'s masthead, wider than 768px or not', async ({ page }) => {
    await seedMemberSession(page, 'G. Miller');
    const header = async (/** @type {number} */ width, /** @type {number} */ height) => {
        await page.setViewportSize({ width, height });
        await page.goto('/');
        await expect(page.locator('.calendar-day').first()).toBeVisible();
        return page.evaluate(() => {
            const h = /** @type {Element} */ (document.querySelector('.header')).getBoundingClientRect();
            const l = /** @type {Element} */ (document.querySelector('.title-icon')).getBoundingClientRect();
            return { height: Math.round(h.height), logo: Math.round(l.width),
                size: getComputedStyle(/** @type {Element} */ (document.querySelector('.header h1 .sp-name'))).fontSize };
        });
    };
    const upright = await header(412, 915);
    expect(upright.height, 'premise: the phone\'s masthead').toBe(56);
    expect(await header(915, 412), 'on its side').toEqual(upright);
});

test('the Calendar\'s header logo opens no image menu when held', async ({ page }) => {
    // The sub-pages' logo was cured of this in the iPhone audit (the test after this one, the same check)
    // and the Calendar's, a separate element with its own rule, was not: IPHONE_RELEASE_CHECKLIST asks
    // for no image menu on a held header logo. `user-select` is read off the element; the iOS-only
    // `-webkit-touch-callout` from the stylesheet the page loaded, which neither test engine parses.
    await seedSession(page, 'G. Miller');
    await page.setViewportSize({ width: 390, height: 844 });   // a phone's: on a computer the header is Satin's rail
    await page.goto('/index.html');
    const logo = page.locator('.title-icon').first();
    await expect(logo).toBeVisible();
    expect(await logo.evaluate(el => getComputedStyle(el).userSelect), 'holding the logo starts a text selection')
        .toBe('none');
    // The whole sheet, every file of it (STYLESHEET_PARTS): the rule may move between its parts.
    const rule = await page.evaluate(async (files) => {
        const css = (await Promise.all(files.map(async f => (await fetch('./' + f)).text()))).join('\n');
        return css.replace(/\/\*[\s\S]*?\*\//g, '').match(/\.title-icon\s*\{([^}]*)\}/)?.[1] ?? '';
    }, [...sheetFiles('index.css')]);
    expect(rule, 'the header-logo rule was not found in index.css, so this checks nothing').toContain('height: 32px');
    expect(rule, 'holding the logo opens iOS\'s image menu').toMatch(/-webkit-touch-callout:\s*none/);
});

// …AND A SUB-PAGE'S (iPhone audit, 7 Nov 2026). On a sub-page the logo is the only Back an iPhone home-screen app has,
// and holding it opened iOS's image menu (Save to Photos, Copy, Share). Read on Settings: it lived in e2e/trains.spec.js
// until the Trains page was retired (20 Dec 2026), and every sub-page shares the header and its rule.
test('a sub-page\'s header logo — the installed app\'s way back — opens no image menu when held', async ({ page }) => {
    // A phone's header: from 1024px Satin's rail carries the way back, and the header is not drawn.
    await page.setViewportSize({ width: 390, height: 844 });
    await seedSession(page, 'G. Miller');
    await page.goto('/settings.html');
    const logo = page.locator('#appIcon');
    await expect(logo).toBeVisible();
    expect(await logo.evaluate(el => getComputedStyle(el).userSelect), 'holding the logo starts a text selection')
        .toBe('none');
    // `-webkit-touch-callout` is iOS's own property — neither test engine parses it, so the computed style cannot carry
    // it — and is read from the stylesheet the page actually loaded.
    const rule = await page.evaluate(async () => {
        const css = await (await fetch('./shared-header.css')).text();   // shared.css's header file (STYLESHEET_PARTS)
        return css.replace(/\/\*[\s\S]*?\*\//g, '').match(/\.app-header img,\s*\.app-icon\s*\{([^}]*)\}/)?.[1] ?? '';
    });
    expect(rule, 'the header-logo rule was not found in shared-header.css, so this checks nothing').not.toBe('');
    expect(rule, 'holding the logo opens iOS\'s image menu').toMatch(/-webkit-touch-callout:\s*none/);
});

// A SKIP LINK TO THE MENU (owner, 16 Dec 2026; the Calendar drawing audit). Beside the rail the month comes first in the
// Tab order and the rail last, about 30 stops on — kept, content first — so the page's first stop is a link straight to
// the menu: shown while it has focus, and the next Tab after it lands in the rail. On a phone the ☰ is the first stop
// already, and the link is not there to Tab to.
test('calendar: beside the rail the first Tab stop skips to the menu, and on a phone there is none', async ({ page }, info) => {
    test.skip(isTouchProject(info), 'a keyboard');
    await page.setViewportSize({ width: 1366, height: 900 });
    await page.goto('/');
    await expect(page.locator('.calendar-day').first()).toBeVisible();
    await expect(page.locator('body')).toHaveClass(/\bsp-rail\b/);
    const skip = page.getByRole('link', { name: 'Skip to the menu' });
    await page.keyboard.press('Tab');
    await expect(skip).toBeFocused();
    const box = await skip.boundingBox();
    expect(box && box.width > 40 && box.height >= 44, 'the focused link is not shown').toBe(true);
    await page.keyboard.press('Enter');
    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => !!document.activeElement?.closest('#navPanel')), 'the next Tab is not in the menu').toBe(true);

    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto('/');
    await expect(page.locator('.calendar-day').first()).toBeVisible();
    await expect(page.locator('.skip-link')).toBeHidden();
    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => document.activeElement?.classList.contains('skip-link')), 'a phone Tabs to a link it cannot see').toBe(false);
});

// EVERY WORD OF THE MONTH IS IN A LANDMARK (the Calendar drawing audit, 16 Dec 2026). The colour legend stood outside
// `<main>` (which the month's drawing replaces whole, so the key cannot live inside it), and axe's `region` — best
// practice, outside the gate's WCAG tags, so asked for by name — named it on every state. The legend is a labelled
// region of its own now ("Colour legend").
for (const [width, height] of [[375, 812], [1366, 900]]) {
    test(`calendar: nothing on the month sits outside a landmark at ${width}px`, async ({ page }) => {
        await page.setViewportSize({ width, height });
        await page.goto('/');
        await expect(page.locator('.calendar-day').first()).toBeVisible();
        await expect(page.getByRole('region', { name: 'Colour legend' })).toBeVisible();
        const { violations } = await new AxeBuilder({ page }).withRules(['region']).analyze();
        expect(violations.flatMap(v => v.nodes.map(n => n.target.join(' '))), 'content outside every landmark').toEqual([]);
    });
}

/**
 * calendar-phone-layout.spec.js — the Calendar (index.html): the page at phone widths and under text
 * scaling — the legend, the action row, the month heading, the week row and the loading shape.
 *
 * Split by feature out of calendar.spec.js on 25 Nov 2026, test for test and unchanged; what more than
 * one calendar-*.spec.js file needs is in calendar-helpers.js. Every file keeps the old file's
 * `beforeEach`, so each test still starts signed in as a member. The Calendar's access gate is
 * calendar-access.spec.js.
 */
import { test, expect } from './fixtures.js';
import { CONFIG, teamMembers } from '../roster-data.js';
import { seedMember, seedCalendarMember, seedMemberSession, isTouchProject, scaleText, waitForPageAtRest } from './helpers.js';

// ── Calendar access ─────────────────────────────────────────────────────────────────────────────
// The Calendar opens only for a signed-in member (since the staff PIN was retired, 23 Nov 2026; from
// v20.12 the PIN opened it too), so a spec that simply loads index.html gets the sign-in card and none
// of the roster. Every test in this file is about what the Calendar DOES once it is open, not about
// the gate, so each page starts signed in as a member with no calendar picked on this device
// (`seedCalendarMember`) — the member's own calendar. Until the PIN went it started on a PIN viewer,
// whose `getSession()` was null; the tests that existed only for that state (the first-run prompt,
// the station PC's Team View and bug report) went with it. The gate itself is calendar-access.spec.js.
test.beforeEach(async ({ page }) => { await seedCalendarMember(page); });

// A BALANCED LEGEND AT 1024px (polish round 2). As a flex row the keys wrapped greedily, so a busy
// month — RDW, leave, an absence and an Other day on top of the fixed keys — put "✂️ Pay cut-off" and
// "💷 Payday" alone on a second line (measured: 10 keys over 2). The four conditional keys are
// revealed by hand here, exactly as `legendVisibility` would for such a month, so the test does not
// depend on what today's fixture month happens to contain.
test('calendar: a legend that wraps at 1024px wraps into EVEN lines', async ({ page }) => {
    await seedMember(page);
    await page.setViewportSize({ width: 1024, height: 800 });
    await page.goto('/');
    await expect(page.locator('.legend')).toBeVisible();
    await page.evaluate(() => {
        for (const id of ['legend-rdw', 'legend-al', 'legend-sick', 'legend-other']) {
            const el = document.getElementById(id);
            if (el) el.style.display = '';
        }
        const row = document.getElementById('legend-row-2');
        if (row) row.style.display = '';
    });
    const lines = await page.evaluate(() => {
        // A LINE IS A BAND, NOT A PIXEL ROW (v24.48, external audit T1). Grouping by the rounded
        // `top` split one visual line into two when a taller key (Pay cut-off) sat half a pixel
        // above its neighbours — 824 against 824.5 — and the test then reported three lines. Items
        // whose vertical centres are within a few pixels share a line.
        /** @type {Array<{ mid: number, n: number, left: number, right: number }>} */
        const bands = [];
        for (const el of document.querySelectorAll('.legend-item')) {
            const r = el.getBoundingClientRect();
            if (!r.width) continue;
            const mid = r.top + r.height / 2;
            let l = bands.find(b => Math.abs(b.mid - mid) < 6);
            if (!l) bands.push(l = { mid, n: 0, left: r.left, right: r.right });
            l.n++; l.left = Math.min(l.left, r.left); l.right = Math.max(l.right, r.right);
        }
        return bands.map(l => ({ n: l.n, width: Math.round(l.right - l.left) }));
    });
    expect(lines.length, 'this many keys must still need two lines at 1024px, or the test proves nothing').toBe(2);
    const [a, b] = lines.map(l => l.width);
    expect(Math.min(a, b) / Math.max(a, b),
        `the two legend lines are ${a}px and ${b}px — the shorter must not be a stub (${JSON.stringify(lines)})`)
        .toBeGreaterThan(0.6);
});

// ─── THE BAR'S FIVE STAY ON SCREEN, AT EVERY WIDTH AND TEXT SIZE ─────────────────────────────────
// The widths are the lesson, so the history stays. A 360px Samsung's quick-action row overflowed by 6px at the default
// size (v22.62) — the mobile project is 393px and the baselines 390px, so every automated eye sat just above the
// threshold; then it wrapped 4 + 1, a lone Pay reading as a fault (v22.83); then Android's text size needed a compact
// tier (v22.87); then "Display size" took an older phone to 320–333px, where it wrapped at the default size.
// Since the Calendar's move to Satin only the five are Satin's bar at the foot of the screen,
// five equal columns each a tile over its word, so there is no wrap to shape and no compact tier to stamp. What those
// widths taught is still pinned, on the rendered geometry: one row of five, none off the screen, every target 44px tall
// or more, each word whole on one line and on the screen; to 1.75× text each word inside its own column, and at 2× —
// more than a 62px column holds "Admin" in — no word over its neighbour's. Scaled as the OS scales (`scaleText`, every
// size × k).
for (const [width, k] of [[320, 1], [333, 1], [360, 1], [375, 1], [412, 1], [320, 1.3], [360, 1.3], [412, 1.3],
                          [320, 1.5], [360, 1.5], [412, 1.75], [320, 2], [360, 2], [393, 2], [412, 2]]) {
    test(`calendar: the bar's five stay on one row, on screen, at ${width}px under ${k}× text`, async ({ page }) => {
        await seedMember(page);
        await seedMemberSession(page);
        await page.setViewportSize({ width, height: 800 });
        await page.goto('/');
        await expect(page.locator('.calendar-day').first()).toBeVisible();
        if (k !== 1) await scaleText(page, k);
        const read = () => page.evaluate(() => [...document.querySelectorAll('.sp-bar > button')].map(b => {
            const box = b.getBoundingClientRect();
            // The word, not the tile: the text node beside the tile's span.
            const word = /** @type {Node} */ ([...b.childNodes].find(n => n.nodeType === Node.TEXT_NODE && n.textContent?.trim()));
            const range = document.createRange();
            range.selectNodeContents(word);
            const ink = range.getBoundingClientRect();
            return { word: (word.textContent ?? '').trim(), left: box.left, right: box.right, top: Math.round(box.top), height: box.height,
                     inkLeft: ink.left, inkRight: ink.right,
                     lines: new Set([...range.getClientRects()].filter(r => r.width > 0).map(r => Math.round(r.top))).size };
        }));
        const bar = await read();
        expect(bar.map(b => b.word), 'the five, in order, every word kept').toEqual(['Team', 'AL', 'Travel', 'Admin', 'Pay']);
        expect(new Set(bar.map(b => b.top)).size, `${width}px/${k}×: not one row (${JSON.stringify(bar.map(b => b.top))})`).toBe(1);
        const vw = width + 0.5;
        expect(bar.filter(b => b.left < -0.5 || b.right > vw || b.inkLeft < -0.5 || b.inkRight > vw).map(b => b.word), 'off the screen').toEqual([]);
        expect(bar.filter(b => b.height < 44).map(b => `${b.word} ${b.height}px`), 'a target under 44px').toEqual([]);
        expect(bar.filter(b => b.lines !== 1).map(b => b.word), 'a word broken over two lines').toEqual([]);
        if (k < 2) {
            expect(bar.filter(b => b.inkLeft < b.left - 0.5 || b.inkRight > b.right + 0.5).map(b => b.word), 'a word past its own column').toEqual([]);
        } else {
            // Not only apart, but with AIR between them: at 320px the old "Today" and "Team" stood 0.3px into each other on one Chromium
            // and ran together as "TodayTeam" on CI's (16 Dec 2026). A renderer's spare pixel is not a margin.
            const over = bar.slice(1).map((b, i) => ({ b, a: bar[i] })).filter(({ a, b }) => b.inkLeft < a.inkRight + 2).map(({ a, b }) => `${a.word}|${b.word}`);
            expect(over, 'a word over its neighbour\'s, or within 2px of it').toEqual([]);
        }
        if (width === 360) {
            // The toggle rewrites the Team button's word; the bar keeps its row through it.
            await page.locator('#teamViewBtn').click();
            await expect(page.locator('.team-week-text').first()).toBeVisible();
            const after = await read();
            expect(after[0].word, 'Team View offers the month back').toBe('Month');
            expect(new Set(after.map(b => b.top)).size, 'and the bar is still one row').toBe(1);
        }
    });
}

// ─── THE MONTH'S ARROWS, AND THE ONE THING NO OVERFLOW CHECK CAN SEE ────────────────────────────
// v22.63 fixed the quick-action row and nobody re-measured the nav row directly above it. At 320px
// it was 334px into 300px, so `← Prev` and `Next →` each hung 14px off an edge and were cut by the
// body's `overflow-x: clip`. Letting the member-select group shrink fixed that and introduced a
// WORSE failure for one release: the group shrank, the select kept its 200px `max-width`, and the
// dropdown painted straight OVER both arrows — 19px at 320, 21px at 360/18px, 35px at 360/22px.
//
// That is the case this block exists for. An overflow assertion cannot see it: nothing leaves the
// viewport, the page does not scroll, every element is present and "visible", and the arrows are
// still hit-testable underneath. Only comparing the boxes to each other, and asking what a tap
// reaches, says anything is wrong — so this asserts SEPARATION and REACH, on the rendered geometry.
// IN SATIN (the Calendar's only design since 2.11) the arrows stand in the month's heading either side
// of the month, and the name (`#teamMemberSelectTrigger`, the drawn picker; the `<select>` under it is
// a 1px value holder) and the weeks are the heading's second line, the sheet's width
// (calendar-month-head.js). Until this release the test still measured the old nav row — which no
// longer held the arrows, so it measured nothing (whole-app check, Dec 2026). The longest name on the
// roster and the longest month's name, as the OS scales text (`scaleText`).
const LONGEST_NAME = /** @type {string} */ (teamMembers.filter(m => !m.hidden && m.role === 'CEA')
    .map(m => m.name).sort((a, b) => b.length - a.length)[0]);
for (const [width, k] of [[320, 1], [360, 1], [360, 1.3], [360, 1.5], [390, 1], [412, 1.5], [320, 2]]) {
    test(`calendar: the month arrows stay clear of the month and the name, and answer every tap, at ${width}px under ${k}× text`, async ({ page }) => {
        await page.clock.setFixedTime(new Date('2026-09-16T09:00:00Z'));
        await seedMember(page, LONGEST_NAME);
        await seedMemberSession(page, LONGEST_NAME);
        await page.setViewportSize({ width, height: 780 });
        await page.goto('/');
        await expect(page.locator('#splash')).toHaveCount(0);
        const head = page.locator('#calendarDisplay > .calendar-container:not(.carousel-panel) .calendar-header');
        await expect(head.locator('#prevMonth'), 'premise: the real ‹ stands in the month on screen').toBeVisible();
        await expect(head.locator('#nextMonth')).toBeVisible();
        await expect(head.locator('#teamMemberSelectTrigger'), 'premise: the drawn name picker is on the heading\'s line').toBeVisible();
        await expect(head.locator('.week-info-text')).toHaveText(/Week/);
        if (k !== 1) await scaleText(page, k);
        // The name's line is restacked on the frame after a change of size; give it that frame.
        await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));

        const geo = await head.evaluate((h, vw) => {
            const box = (/** @type {Element} */ el) => { const r = el.getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom }; };
            const ink = (/** @type {Element} */ el) => { const g = document.createRange(); g.selectNodeContents(el); return box(g); };
            const prev = /** @type {Element} */ (h.querySelector('#prevMonth')), next = /** @type {Element} */ (h.querySelector('#nextMonth'));
            const parts = { month: ink(/** @type {Element} */ (h.querySelector('.month-year'))),
                            name: box(/** @type {Element} */ (h.querySelector('#teamMemberSelectTrigger'))),
                            weeks: ink(/** @type {Element} */ (h.querySelector('.week-info-text'))) };
            const meets = (/** @type {ReturnType<typeof box>} */ a, /** @type {ReturnType<typeof box>} */ b) =>
                Math.min(a.r, b.r) - Math.max(a.l, b.l) > 0 && Math.min(a.b, b.b) - Math.max(a.t, b.t) > 0;
            const over = [];
            for (const [arrow, el] of /** @type {const} */ ([['‹', prev], ['›', next]])) {
                for (const [what, b] of Object.entries(parts)) if (meets(box(el), b)) over.push(`${arrow} meets the ${what}`);
            }
            // A tap on each part of each arrow, as a thumb would land it: what is painted on top answers it.
            const taps = [];
            for (const el of [prev, next]) {
                const r = el.getBoundingClientRect();
                for (const fx of [0.2, 0.5, 0.8]) for (const fy of [0.2, 0.5, 0.8]) {
                    const hit = document.elementFromPoint(r.left + r.width * fx, r.top + r.height * fy);
                    if (!hit || !el.contains(hit)) taps.push(`${el.id} at ${fx},${fy}: ${hit ? hit.id || hit.className : 'nothing'}`);
                }
            }
            const all = { prev: box(prev), next: box(next), ...parts };
            return { over, taps,
                offscreen: Object.entries(all).filter(([, b]) => b.l < -0.5 || b.r > vw + 0.5).map(([w]) => w),
                pageOverflow: document.documentElement.scrollWidth - vw };
        }, width);

        expect(geo.offscreen, `cut off at ${width}px/${k}×`).toEqual([]);
        expect(geo.pageOverflow, `the page scrolls sideways at ${width}px/${k}×`).toBeLessThanOrEqual(0);
        // Touching would read as one control; meeting means one is painted over the other — which is what shipped.
        expect(geo.over, 'an arrow overlaps the month or the name\'s line').toEqual([]);
        expect(geo.taps, 'a tap on an arrow reaches something painted over it').toEqual([]);
    });
}

// ─── THE PAGE TITLE NEVER COVERS THE BURGER (whole-app review, 10 Nov 2026) ─────────────────────
// The title is centred on the page over the header, and Android's text size grows its words while
// the viewport stays put, so at 360px and 1.5× the logo covered the right half of ☰ — a tap there
// opened About instead of the menu — and at 2× the title ran off both edges. Its width is now capped
// at the room the burger leaves; where the cap binds the words take a second line. Three things
// pinned, measured: at the default size the title is ONE line at every phone width (the owner's
// compact header is unchanged); under scaling the logo stays clear of the burger and a tap on any
// part of the ☰ reaches the menu; and nothing runs off the screen.
// IN SATIN (the Calendar's only design since 2.11) the masthead stands ☰, then the logo, then the app's name as two words,
// one over the other (satin-pages.spec.js holds the two words and the 56px masthead), so "one line" went: what is pinned
// is the logo clear of the ☰, every part of the ☰ answering, and the name's words on the screen.
for (const [width, scale] of [[320, 1.0], [360, 1.0], [412, 1.0], [320, 1.3], [360, 1.5], [393, 1.5], [360, 2.0], [412, 2.0]]) {
    test(`calendar: the page title stays clear of the burger at ${width}px under ${scale}× text`, async ({ page }) => {
        await seedMember(page);
        await seedMemberSession(page);
        await page.setViewportSize({ width, height: 800 });
        await page.goto('/');
        // A tap is answered once the splash has gone, a frame after the first render — which WebKit, busy, can
        // hold back past the grid's appearance: every tap below then landed on the splash (10 Nov 2026, CI).
        await expect(page.locator('#splash')).toHaveCount(0);
        await expect(page.locator('.calendar-day').first()).toBeVisible();
        // Every used font size × k, read before any is written so none compounds — what the OS does.
        if (scale !== 1) await scaleText(page, scale);
        const g = await page.evaluate(() => {
            const rect = (/** @type {string} */ s) => /** @type {Element} */ (document.querySelector(s)).getBoundingClientRect();
            const burger = rect('#navMenuBtn'), logo = rect('.title-icon');
            // The name's own words, not the h1, whose box would count the logo as part of them.
            const range = document.createRange();
            range.selectNodeContents(/** @type {Element} */ (document.querySelector('.header h1 .sp-name')));
            const h1 = range.getBoundingClientRect();
            // A tap on each part of the ☰, as a thumb would land it.
            const taps = [0.25, 0.5, 0.75, 0.95].map(f => document.elementFromPoint(burger.left + burger.width * f,
                burger.top + burger.height / 2)?.closest('#navMenuBtn') ? 'menu' : 'not the menu');
            return { clear: logo.left - burger.right, taps, left: h1.left, right: h1.right, vw: innerWidth };
        });
        expect(g.clear, `the logo stays clear of the burger (${g.clear.toFixed(1)}px)`).toBeGreaterThanOrEqual(2);
        expect(g.taps, 'every part of the ☰ opens the menu').toEqual(['menu', 'menu', 'menu', 'menu']);
        expect(g.left >= 0 && g.right <= g.vw, `the name stays on the screen (${g.left.toFixed(1)}–${g.right.toFixed(1)} of ${g.vw})`).toBe(true);
    });
}

/** Every finite animation and transition on the page run to its end — a wait, never a sleep. */
const settleMotion = (/** @type {import('@playwright/test').Page} */ page) => page.evaluate(() => Promise.all(
    document.getAnimations().filter((a) => a.effect?.getTiming().iterations !== Infinity)
        .map((a) => a.finished.catch(() => null))));

// ─── THE HEADER LOGO KEEPS STILL FOR A MEMBER WHO ASKED FOR LESS MOTION (whole-app fix, 10 Nov 2026) ─
// The logo opens About, and under a mouse it grows to 1.12× — decoration that exists to move. The
// sub-pages' logo stops for reduced motion (shared.css .app-icon); this one went on growing, on a
// 0.12s transition, exactly as it does for everybody else. The premise is measured first, so the
// test can see the grow it says is gone. On a phone's width: on a computer Satin's menu is a rail and the header logo is
// its brand's. Satin's reduced motion is 0.01ms, not 0 (a transition that never runs fires no transitionend).
test('calendar: with reduced motion the header logo does not grow under the mouse', async ({ page }, info) => {
    test.skip(isTouchProject(info), 'a mouse');
    await page.setViewportSize({ width: 390, height: 844 });
    await seedMember(page);
    await seedMemberSession(page);
    const hovered = async (/** @type {'reduce' | 'no-preference'} */ motion) => {
        await page.emulateMedia({ reducedMotion: motion });
        await page.goto('/');
        await expect(page.locator('.calendar-day').first()).toBeVisible();
        await page.locator('.title-icon').hover();
        await settleMotion(page);
        return page.locator('.title-icon').evaluate(el => ({
            transform: getComputedStyle(el).transform, duration: parseFloat(getComputedStyle(el).transitionDuration) }));
    };
    expect((await hovered('no-preference')).transform, 'premise: for everybody else the logo grows').toBe('matrix(1.12, 0, 0, 1.12, 0, 0)');
    const still = await hovered('reduce');
    expect(still.transform, 'no grow').toBe('none');
    expect(still.duration, 'and no transition to run one').toBeLessThan(0.001);
});

// ─── A MONTH ARROW AT A BOUND OFFERS A MOUSE NOTHING (whole-app fix, 10 Nov 2026) ─────────────────
// At the last month the Calendar shows, Next is `aria-disabled` (`paintEndButton`, calendar-month-nav.js) — never `disabled`, which
// drops a keyboard user's focus — and pressing it does nothing. It still darkened and lifted under the mouse, so to a
// mouse it looked like a way forward; Prev beside it still answers. IN SATIN (the Calendar's only design since 2.11) the
// arrows are quiet circles that darken under the mouse, flat (Satin 1.1), and the arrow at the bound is an empty ring — and the first Satin cut darkened THAT too, its hover rule naming the arrows without excepting the bound
// (shared-cards.css; found by this test on the move). Satin offers no hand on any button, so the cursor is not read.
test('calendar: a month arrow at the last month offers a mouse no hover and no press', async ({ page }, info) => {
    test.skip(isTouchProject(info), 'a mouse');
    await page.clock.setFixedTime(new Date(`${CONFIG.MAX_YEAR}-12-10T09:00:00Z`));
    await page.setViewportSize({ width: 1366, height: 900 });
    await seedMember(page);
    await seedMemberSession(page);
    await page.goto('/');
    await expect(page.locator('.calendar-day').first()).toBeVisible();
    await expect(page.locator('.calendar-header #nextMonth'), 'premise: the last month has no next').toHaveAttribute('aria-disabled', 'true');
    const look = (/** @type {string} */ sel) => page.locator(sel).evaluate(el => {
        const cs = getComputedStyle(el);
        return { fill: cs.backgroundColor, shadow: cs.boxShadow, transform: cs.transform };
    });
    const hovered = async (/** @type {string} */ sel) => { await page.locator(sel).hover(); await settleMotion(page); return look(sel); };
    const away = async () => { await page.mouse.move(1, 1); await settleMotion(page); };

    await away();
    const liveAtRest = await look('#prevMonth');
    const live = await hovered('#prevMonth');
    expect(live.fill, 'premise: a live arrow darkens under the mouse').not.toBe(liveAtRest.fill);

    await away();
    const bound = await look('#nextMonth');
    expect(bound.fill, 'the arrow at the bound is an empty ring, with no fill to press').toBe('rgba(0, 0, 0, 0)');
    expect(await hovered('#nextMonth'), 'the arrow at the bound, under the mouse, is as it was').toEqual(bound);
    await page.mouse.down();   // the mouse is over it: a press, held
    await settleMotion(page);
    const pressed = await look('#nextMonth');
    await page.mouse.up();
    expect(pressed, 'a press does nothing to it').toEqual(bound);
});

// THE HAND OVER EVERY BUTTON (the Calendar drawing audit, 16 Dec 2026: D9). The month's arrows and the bar's five showed
// the arrow cursor on a computer, where a day cell shows the hand: their `cursor: pointer` was `.controls`', which they
// left at 2.11. An arrow at the year's bound does nothing, and keeps the arrow.
test('calendar: a mouse gets the hand over the month arrows and the bar, and not over an arrow at the bound', async ({ page }, info) => {
    test.skip(isTouchProject(info), 'a mouse');
    await page.clock.setFixedTime(new Date(`${CONFIG.MAX_YEAR}-12-10T09:00:00Z`));
    await page.setViewportSize({ width: 1366, height: 900 });
    await seedMember(page);
    await seedMemberSession(page);
    await page.goto('/');
    await expect(page.locator('.calendar-day').first()).toBeVisible();
    const cursor = (/** @type {string} */ sel) => page.locator(sel).first().evaluate(el => getComputedStyle(el).cursor);
    expect(await cursor('.calendar-day:not(.other-month)'), 'premise: a day takes the hand').toBe('pointer');
    expect(await cursor('.calendar-header #prevMonth')).toBe('pointer');
    for (const id of ['teamViewBtn', 'alBtn', 'travelBtn', 'adminBtn', 'payBtn']) expect(await cursor(`#${id}`), id).toBe('pointer');
    await expect(page.locator('.calendar-header #nextMonth'), 'premise: the last month has no next').toHaveAttribute('aria-disabled', 'true');
    expect(await cursor('.calendar-header #nextMonth')).toBe('default');
});

// A STRIP ABOVE THE MONTH JOINS IT, HOWEVER IT IS SHOWN (the Calendar drawing audit, 16 Dec 2026: T4). The join — the
// strip takes the sheet's top corners, the month a hairline under it — was keyed on the strip's inline style READING
// "flex", so a strip shown any other way stood over a month with corners of its own. It is asked by the hide path now.
test('calendar: a strip shown above the month joins it, however it is shown, and leaves it whole when it goes', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto('/');
    await expect(page.locator('.calendar-day').first()).toBeVisible();
    const month = page.locator('#calendarDisplay > .calendar-container');
    const corner = () => month.evaluate(el => parseFloat(getComputedStyle(el).borderTopLeftRadius));
    // On an iPhone browser the "Add to home screen" strip is up (install-prompt.js), and on a Mac's Safari, which can take
    // notifications without an install, the notifications strip (20 Dec 2026: four red nights on the Safari nightly) —
    // and the month rightly joins either: take both down, so the premise is a month with no strip at all.
    for (const id of ['installPrompt', 'notifPrompt']) {
        await page.locator(`#${id}`).evaluate(el => { /** @type {HTMLElement} */ (el).style.display = 'none'; });
    }
    expect(await corner(), 'premise: with no strip the month has the sheet\'s corners').toBeGreaterThan(20);
    for (const shown of ['flex', '', 'block']) {
        await page.locator('#notifPrompt').evaluate((el, d) => { /** @type {HTMLElement} */ (el).style.display = d; }, shown);
        await expect(page.locator('#notifPrompt')).toBeVisible();
        expect(await corner(), `shown as display "${shown}", the strip does not join the month`).toBe(0);
    }
    await page.locator('#notifPrompt').evaluate(el => { /** @type {HTMLElement} */ (el).style.display = 'none'; });
    expect(await corner(), 'the strip gone, the month takes back the sheet\'s corners').toBeGreaterThan(20);
});

// ─── THE LOADING SHAPE IS THE GRID'S SHAPE (whole-app fix, 10 Nov 2026) ───────────────────────────
// The boot skeleton exists so that nothing moves when the real grid replaces it, and says its sizes are
// the real grid's. Its corners were the desktop cell's 16px at every width, where a phone's cells and
// day heads are 6px. The real skeleton is mounted (calendar-lock-slot.js), over a drawn month. IN SATIN (2.11) a day's head
// is its word on the card, with no box of its own, and the skeleton draws it as a short word-shaped bar — so the corner
// pinned is the cell's, and the head is held to having no fill for a corner to show on.
for (const width of [390, 800]) {
    test(`calendar: the loading skeleton wears the real grid's corners at ${width}px`, async ({ page }) => {
        await page.setViewportSize({ width, height: 900 });
        await seedMember(page);
        await seedMemberSession(page);
        await page.goto('/');
        await expect(page.locator('.calendar-day').first()).toBeVisible();
        const corners = await page.evaluate(async () => {
            const radius = (/** @type {string} */ s) => getComputedStyle(/** @type {Element} */ (document.querySelector(s))).borderTopLeftRadius;
            const headFill = getComputedStyle(/** @type {Element} */ (document.querySelector('.day-header'))).backgroundColor;
            const real = radius('.calendar-day:not(.other-month)');
            const { showBootSkeleton } = await import('./calendar-lock-slot.js');
            showBootSkeleton();
            return { real, boot: radius('.cal-boot-cell'), headFill };
        });
        expect(corners.boot, `the skeleton's cell corners are the grid's (${corners.real})`).toBe(corners.real);
        expect(corners.headFill, 'a day\'s head is its word, with no box whose corner the skeleton would owe').toBe('rgba(0, 0, 0, 0)');
    });
}

// ─── WHILE DECEMBER LOADS, THE 25TH SHIMMERS WHOLE (whole-app fix, 10 Nov 2026) ────────────────────
// The loading shimmer and the Christmas tree are both a cell's ::after at equal specificity. The shimmer
// won but kept the tree's translateX(-50%), so on the 25th it swept half the cell, shifted off its left
// edge. The class the first load sets while its read is out (calendar-initial-fetch.js) is set by hand:
// the stubbed reads answer before a frame of it could be read.
test('calendar: while December loads, the 25th\'s shimmer covers its own cell', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.clock.setFixedTime(new Date('2026-12-10T09:00:00Z'));
    await seedMember(page);
    await seedMemberSession(page);
    await page.goto('/');
    await expect(page.locator('.calendar-day.christmas-day')).toBeVisible();
    expect(await page.locator('.calendar-day.christmas-day').evaluate(el => getComputedStyle(el, '::after').transform),
        'premise: the tree is centred by a transform').not.toBe('none');
    await page.evaluate(() => document.querySelector('#calendarDisplay .calendar-grid')?.classList.add('calendar-fetching'));
    expect(await page.locator('.calendar-fetching .calendar-day.christmas-day').evaluate(el => getComputedStyle(el, '::after').transform),
        'the shimmer is not moved by the tree\'s transform').toBe('none');
});

// ─── THE MONTH HEADING ROW IS ONE LINE, AND THE MONTH NAME NEVER SPLITS (v22.86 → v22.87) ────────
// A LINK THAT NAMES A DATE OPENS ITS MONTH, a future one included (whole-app review, Oct 2026). The
// Pay Calculator's "View these dates in your roster calendar" passed ?date= and nothing read it.
test('calendar: ?date= opens the month it names, once', async ({ page }) => {
    await seedMember(page);
    await seedMemberSession(page);
    await page.clock.setFixedTime(new Date('2026-09-03T10:00:00Z'));
    await page.goto('/?date=2026-12-14');
    await page.waitForSelector('.calendar-day');
    await expect(page.locator('.month-year').first()).toContainText('December');
    await expect(page, 'honoured once: the parameter comes off the address').not.toHaveURL(/date=/);
});

// "September 2026" is the longest heading the year produces. v22.86 stopped it splitting as
// "September / 2026▾" by wrapping the row — and on the owner's phone that put the week note on a
// second line where it had always shared the first. So the row is made cheaper instead (a smaller
// note, no dot, a tighter gap, and a smaller base under text scaling), and this pins the OUTCOME:
// one line at the default size from 360px up (a 320px phone has 294px for a 318px row, so there
// the note sits beneath even at the default), one line at "Large" on 360px and at "Largest" on
// 412px, and beyond that the note beneath the heading whole — never the heading split.
// Scaled the way a phone scales: the heading and the note together, and the tier stated through
// the seam, since a headless browser has no OS text size.
// IN SATIN (the Calendar's only design since 2.11) the note is ALWAYS beneath the month — the heading's second line,
// the member's name, a dot, then the weeks (calendar-renderer.js → createCalendarHeader) — so "one line" went and the
// rest stands at every width and scale: the month never splits, the note never breaks mid-phrase, and it sits beneath.
for (const [width, scale] of [[320, 1.0], [360, 1.0], [390, 1.0], [412, 1.0], [360, 1.15], [412, 1.15], [412, 1.3], [360, 1.3], [412, 1.5]]) {
    test(`calendar: the month heading at ${width}px under ${scale}× text has the note beneath, and the month never splits`, async ({ page }) => {
        await seedMember(page);
        await seedMemberSession(page);
        await page.clock.setFixedTime(new Date('2026-09-03T10:00:00Z'));
        await page.setViewportSize({ width, height: 820 });
        await page.goto('/');
        await page.waitForSelector('.calendar-day');
        if (scale !== 1) {
            // Scale what the stylesheet resolved (the tier is already stamped), as the OS would:
            // read each base size first, then set the scaled size explicitly.
            const base = await page.evaluate(() => ({
                h: parseFloat(getComputedStyle(/** @type {Element} */ (document.querySelector('.month-year'))).fontSize),
                n: parseFloat(getComputedStyle(/** @type {Element} */ (document.querySelector('.week-info'))).fontSize),
            }));
            await page.addStyleTag({ content:
                `.month-year { font-size: ${(base.h * scale).toFixed(2)}px !important; } .week-info { font-size: ${(base.n * scale).toFixed(2)}px !important; }` });
        }
        // (A restyle lays out on the next read: the measure below needs no sleep before it.)
        const geo = await page.evaluate(() => {
            const h = document.querySelector('.month-year'), n = document.querySelector('.week-info');
            const rh = h.getBoundingClientRect(), rn = n.getBoundingClientRect();
            const fs = parseFloat(getComputedStyle(h).fontSize);
            return { headingLines: rh.height / (fs * 1.3),
                     beneath: rn.top >= rh.bottom - 1, noteLines: rn.height / (parseFloat(getComputedStyle(n).fontSize) * 1.3),
                     headingPx: fs, dot: getComputedStyle(n.firstElementChild || n, '::before').content };
        });
        expect(geo.headingLines, `the month name split (${geo.headingLines.toFixed(2)} lines at ${geo.headingPx}px)`).toBeLessThan(1.5);
        expect(geo.noteLines, 'the note never breaks mid-phrase').toBeLessThan(1.5);
        expect(geo.dot === 'none' || geo.dot === 'normal', 'no separator dot drawn by the note itself').toBe(true);
        expect(geo.beneath, 'the note sits beneath the heading, whole').toBe(true);
    });
}

// ─── THE WEEK ROW: ‹ THE DATE ›, AND UNDER IT WHERE YOU ARE ─────────────────────────────────────────────────
// v22.85 put the way back in a glyph-only ↩ beside the grade tabs, which had to be decoded; a gold pill above the bar
// covered the "Swipe table" hint. The centre is Admin's (owner, 21 Dec 2026): the date over "This week" or "📍 Back to
// this week". Pinned: one line under the date on EVERY week, so the grid never moves between them; the arrows centred on
// the date to 3px on both; the announcement saying "this week" on return.
for (const [width, scale] of [[320, 1.0], [412, 1.3], [412, 1.6], [1280, 1.0]]) {
    test(`calendar: the team week row is ‹ the date ›, and under it where you are, at ${width}px / ${scale}× text`, async ({ page }) => {
        await seedMember(page);
        await seedMemberSession(page);
        await page.clock.setFixedTime(new Date('2026-09-03T10:00:00Z'));   // a cross-month week: the longest label
        await page.setViewportSize({ width, height: 820 });
        await page.goto('/');
        await expect(page.locator('.calendar-day').first()).toBeVisible();
        await page.locator('#teamViewBtn').click();
        await page.waitForSelector('.team-week-text');
        if (scale !== 1) {
            // Scale the way the OS does — every size by the same factor — so the date line's em-based
            // height and the arrows' font-based height move together, as they do on a phone.
            const base = await page.evaluate(() => Object.fromEntries(['.team-week-text', '.tv-week-nav', '.grade-tab']
                .map(sel => [sel, parseFloat(getComputedStyle(/** @type {Element} */ (document.querySelector(sel))).fontSize)])));
            await page.addStyleTag({ content: Object.entries(base).map(([sel, px]) => `${sel} { font-size: ${(px * scale).toFixed(2)}px !important; }`).join(' ') });
        }
        await waitForPageAtRest(page);

        const state = () => page.evaluate(() => {
            const r = (/** @type {Element} */ el) => el.getBoundingClientRect();
            const lb = r(/** @type {Element} */ (document.querySelector('.team-week-text')));
            const prev = r(/** @type {Element} */ (document.querySelector('#tvPrevWeek')));
            return {
                level: Math.abs((prev.top + prev.bottom) / 2 - (lb.top + lb.bottom) / 2) <= 3,
                lines: document.querySelectorAll('.team-week-center > :is(.now-line, .back-now)').length,
                // The grid's top less the date's own height: a cross-month date may take a second line of its own.
                grid: Math.round(r(/** @type {Element} */ (document.querySelector('.team-table-wrap'))).top - lb.height),
            };
        });
        const back = page.locator('#tvBackToNow');

        const here = await state();
        expect(here.lines, 'one line under the date').toBe(1);
        await expect(page.locator('.team-week-center .now-line')).toHaveText('This week');
        expect(here.level, 'the arrows are centred on the date').toBe(true);
        await expect(back, 'on this week there is no way back to offer').toBeHidden();

        await page.locator('#tvNextWeek').click();
        await expect(back, 'browsing away, the same line offers the way back').toBeVisible();
        await expect(back).toHaveAccessibleName('Back to this week');
        await waitForPageAtRest(page);
        const away = await state();
        expect(away.lines, 'one line still').toBe(1);
        expect(away.grid, 'so the grid has not moved').toBe(here.grid);
        expect(away.level, 'and stay centred away').toBe(true);
        await expect.poll(() => page.locator('#ariaAnnouncer').textContent()).toMatch(/^Week of \d/);
        expect(await page.locator('#ariaAnnouncer').textContent()).not.toMatch(/this week/);

        await back.click();
        await expect(back, 'it brings you back, and goes').toBeHidden();
        await expect.poll(() => page.locator('#ariaAnnouncer').textContent()).toMatch(/this week/);
    });
}

// A corner marker's cell pads its date off the marker's side (index.css, ≤480px; polish review, 26 Nov 2026). On a
// 320px phone at 1.6× text (measured: a 40px cell, a 25px "20") the cell is narrower than the date and a fixed 12px pad together, and the cell's
// `overflow: hidden` clipped the last digit — so the pad gives way first. Nothing but a browser can see a clipped digit.
for (const k of [1, 1.3, 1.6]) {
    test(`calendar: a date beside a payday or cut-off marker is never clipped at 320px (${k}× text)`, async ({ page }) => {
        await page.clock.setFixedTime(new Date('2026-11-16T09:00:00Z'));   // November 2026: a payday and a cut-off
        await page.setViewportSize({ width: 320, height: 700 });
        await page.goto('/');
        await expect(page.locator('.calendar-day.payday').first()).toBeVisible();
        if (k !== 1) await scaleText(page, k);
        const dates = await page.evaluate(() => [...document.querySelectorAll(
            '.calendar-day.payday .day-number, .calendar-day.cutoff .day-number, .calendar-day.bank-holiday .day-number')]
            .map(el => {
                const cell = /** @type {HTMLElement} */ (el.closest('.calendar-day')).getBoundingClientRect();
                const range = document.createRange();
                range.selectNodeContents(el);
                const text = range.getBoundingClientRect();
                return { date: el.textContent, out: Math.max(cell.left - text.left, text.right - cell.right) };
            }));
        // The dates measured are counted (test audit, 22 Dec 2026): a date that lost its class measured nothing, and passed.
        expect(dates.length, 'premise: the payday\'s date and the cut-off\'s were both measured').toBeGreaterThanOrEqual(2);
        expect(dates.filter(d => d.out > 0.5), 'a date runs past its cell').toEqual([]);
    });
}

// EVERY SHIFT TIME FITS ITS DAY (28 Nov 2026). "06:20-" is the widest half of a time, and at 320–359px it overran
// every cell's box; at 375 and 390 Today's thicker border left "22:30" reading "22:3" (index.css → "EVERY SHIFT
// TIME FITS ITS DAY"). Measured on the words themselves against the cell's inside edge (the cell clips), and on the
// line's own scroll width, from the narrowest phone to 414px — a Today on a late turn included.
// IN SATIN (the Calendar's only design since 2.11) a day's words are its face — the kind over the start over the end, each
// a line of its own drawn from `data-t` (calendar-renderer.js → cellFace) — and the old one-line `.shift-time` is not drawn.
// A drawn line's words cannot be ranged, so each line is measured at its own max-content width and held inside its
// line's box, and that box inside the cell's inside edge.
for (const width of [320, 333, 344, 360, 375, 390, 414]) {
    test(`calendar: no shift time is cut at ${width}px, Today's included`, async ({ page }) => {
        await page.clock.setFixedTime(new Date('2026-07-15T09:00:00Z'));
        await page.setViewportSize({ width, height: 800 });
        await page.addInitScript(() => {
            const w = /** @type {any} */ (window); w.__E2E = w.__E2E || {};
            w.__E2E.docs = [{ id: 't15', memberName: 'G. Miller', date: '2026-07-15', type: 'shift', value: '14:30-22:30', note: '' }];
        });
        await page.goto('/');
        await expect(page.locator('.calendar-day.today .shift-time')).toHaveText('14:30-22:30');
        await expect(page.locator('.calendar-day.today .sf-end')).toHaveAttribute('data-t', '22:30');
        const cut = await page.evaluate(() => [...document.querySelectorAll('.calendar-day:not(.other-month) .sf-body > [data-t]')]
            .map(el => {
                const line = /** @type {HTMLElement} */ (el);
                const cell = /** @type {HTMLElement} */ (line.closest('.calendar-day'));
                const cs = getComputedStyle(cell), box = cell.getBoundingClientRect(), own = line.getBoundingClientRect();
                const room = line.clientWidth;
                line.style.width = 'max-content';
                const ink = line.getBoundingClientRect().width;
                line.style.width = '';
                const out = Math.max(box.left + parseFloat(cs.borderLeftWidth) - own.left, own.right - (box.right - parseFloat(cs.borderRightWidth)));
                return { day: cell.dataset.detailIso, words: line.dataset.t, out, over: ink - room };
            }));
        // The lines measured are counted (test audit, 22 Dec 2026): July has 31 days, each with a line at least.
        expect(cut.length, 'premise: every day of the month had its words measured').toBeGreaterThanOrEqual(31);
        expect(cut.filter(t => t.out > 0.5 || t.over > 0.5), 'a shift time runs past its day').toEqual([]);
    });
}

// …AND UNDER LARGER TEXT (the Calendar drawing audit, 16 Dec 2026: D2 and D6). The test above runs at the normal size, and
// from Android's "Large" text a time wider than its day lost a digit on each side ("15:15" read "5:15", "Absent" read
// "bsen"), and a corner mark sat on its date (✂️ over "14"). Each drawn line now shrinks to what its day holds, and in a
// day narrow for its text the mark steps down under the date (index-loading.css → "A DAY'S WORDS SHRINK TO FIT IT").
// Measured as above — every line inside its day — and the corner mark against the date's drawn digits and the day's
// first line of words. November 2026 holds a payday and a cut-off; the five changes give an Absent, a Spare, a Night
// and a changed Late, the widest words a phone's day draws ("Assess" is the Other days' widest, and as wide).
const SCALED_MONTH = [
    { id: 's3', memberName: 'G. Miller', date: '2026-11-03', type: 'sick', value: 'SICK', note: '' },
    { id: 's4', memberName: 'G. Miller', date: '2026-11-04', type: 'shift', value: '15:15-22:00', note: '' },
    { id: 's5', memberName: 'G. Miller', date: '2026-11-05', type: 'shift', value: '22:00-06:30', note: '' },
    { id: 's6', memberName: 'G. Miller', date: '2026-11-06', type: 'annual_leave', value: 'AL', note: '' },
    { id: 's10', memberName: 'G. Miller', date: '2026-11-10', type: 'spare_shift', value: 'SPARE', note: '' },
];
for (const width of [320, 360, 375, 412]) for (const k of [1.15, 1.3, 1.5]) {
    test(`calendar: under ${k}× text at ${width}px no day's words are cut, and no corner mark sits on its date`, async ({ page }) => {
        await page.clock.setFixedTime(new Date('2026-11-16T09:00:00Z'));
        await page.setViewportSize({ width, height: 800 });
        await page.addInitScript((docs) => {
            const w = /** @type {any} */ (window); w.__E2E = w.__E2E || {}; w.__E2E.docs = docs;
        }, SCALED_MONTH);
        await page.goto('/');
        await expect(page.locator('.calendar-day:not(.other-month) .sf-word[data-t="Absent"]')).toHaveCount(1);
        await expect(page.locator('.calendar-day.payday .sf-corner')).toHaveCount(1);
        await scaleText(page, k);
        const found = await page.evaluate(() => {
            const cut = [...document.querySelectorAll('.calendar-day:not(.other-month) .sf-body > [data-t]')].map(el => {
                const line = /** @type {HTMLElement} */ (el);
                const cell = /** @type {HTMLElement} */ (line.closest('.calendar-day'));
                const cs = getComputedStyle(cell), box = cell.getBoundingClientRect();
                line.style.width = 'max-content';
                const own = line.getBoundingClientRect();
                line.style.width = '';
                const out = Math.max(box.left + parseFloat(cs.borderLeftWidth) - own.left, own.right - (box.right - parseFloat(cs.borderRightWidth)));
                return { day: cell.dataset.detailIso, words: line.dataset.t, out: Math.round(out * 10) / 10 };
            }).filter(t => t.out > 0.5);
            const meets = (/** @type {DOMRect} */ a, /** @type {DOMRect} */ b) =>
                Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5;
            const marks = [...document.querySelectorAll('.calendar-day:not(.other-month) > :is(.sf-corner, .sf-glyph)')]
                .filter(m => getComputedStyle(m).display !== 'none');
            const onDate = marks.flatMap(m => {
                const cell = /** @type {HTMLElement} */ (m.closest('.calendar-day'));
                const date = /** @type {HTMLElement} */ (cell.querySelector('.day-number'));
                const range = document.createRange();
                range.selectNodeContents(date);
                const first = /** @type {HTMLElement} */ (cell.querySelector('.sf-body > [data-t]'));
                first.style.width = 'max-content';
                const words = first.getBoundingClientRect();
                first.style.width = '';
                const mark = m.getBoundingClientRect();
                return [meets(range.getBoundingClientRect(), mark) && `${m.textContent} on the date ${date.textContent}`,
                        meets(words, mark) && `${m.textContent} on the words of ${date.textContent}`].filter(Boolean);
            });
            return { cut, onDate, marks: marks.length };
        });
        expect(found.cut, 'a day\'s words run past their day').toEqual([]);
        expect(found.marks, 'the payday and cut-off marks are still drawn').toBeGreaterThanOrEqual(2);
        expect(found.onDate, 'a corner mark sits on its date or its words').toEqual([]);
    });
}

// THE DAY PANEL'S TIME STAYS ON ITS CARD (the Calendar drawing audit, 16 Dec 2026: D7). "15:15-22:00" cannot break —
// no line breaks between a hyphen and a digit — and at 320px under 2× text it ran past its card and the sheet. Where the
// card is narrow for it, the time takes the card's own size (index-loading.css → "THE DAY PANEL'S TIME"); at the normal
// size, and wherever it fits, it keeps Satin's 24px and its larger-text growth.
for (const [width, k, held] of [[320, 1, false], [320, 1.5, false], [320, 1.75, true], [320, 2, true], [360, 2, true], [375, 2, false]]) {
    test(`calendar: the day panel's time stays on its card at ${width}px under ${k}× text`, async ({ page }) => {
        await page.clock.setFixedTime(new Date('2026-11-16T09:00:00Z'));
        await page.setViewportSize({ width, height: 800 });
        await page.addInitScript((docs) => {
            const w = /** @type {any} */ (window); w.__E2E = w.__E2E || {}; w.__E2E.docs = docs;
        }, SCALED_MONTH);
        await page.goto('/');
        await page.locator('.calendar-day[data-detail-iso="2026-11-04"]').click();
        await expect(page.locator('#dayDetailShiftTime')).toHaveText('15:15-22:00');
        await expect(page.locator('#dayDetailContent')).toHaveCSS('transform', 'matrix(1, 0, 0, 1, 0, 0)');
        if (k !== 1) await scaleText(page, k);
        const got = await page.locator('#dayDetailShift').evaluate(card => {
            const time = /** @type {HTMLElement} */ (card.querySelector('.dds-time'));
            const range = document.createRange();
            range.selectNodeContents(time);
            const r = range.getBoundingClientRect(), box = card.getBoundingClientRect();
            return { out: Math.max(box.left - r.left, r.right - box.right),
                     time: parseFloat(getComputedStyle(time).fontSize), line: parseFloat(getComputedStyle(card).fontSize) };
        });
        expect(got.out, 'the time runs past its card').toBeLessThanOrEqual(0.5);
        if (held) expect(got.time, 'the time takes its card\'s size where it would not fit').toBeCloseTo(got.line, 1);
        else expect(got.time, 'where the time fits it keeps its own, larger size').toBeGreaterThan(got.line);
    });
}

// "WHO'S ON WITH ME" NAMES EVERY COLLEAGUE WHOLE (the Calendar drawing audit, 16 Dec 2026: D4). The card's names ended in
// "…" where they did not fit: 17 of 45 beside a day-prefixed night shift at 320px, 32 of 45 at 360px under 1.3× text. A
// name that does not fit now takes a second line (index-team.css → .tv-onwith-name). Every name's drawn words are held
// inside its own box; a night turn that starts the evening before puts the day's prefix on the chips beside them.
// AND NO SURNAME SPLITS INSIDE A WORD (design review, 24 Dec 2026): "F. Mohame / d" at 320px, "Atrakimavicien / e" at 412px under
// 1.3× text. A box narrow for its text puts the hours under the name (index-loading.css, 23em).
for (const [width, k, value] of /** @type {Array<[number, number, string]>} */ ([[320, 1, '22:00-07:00'], [320, 1, '14:00-22:30'],
    [360, 1.3, '22:00-07:00'], [412, 1.3, '22:00-07:00'], [320, 2, '22:00-07:00'], [412, 2, '22:00-07:00'], [320, 2, '14:00-22:30']])) {
    test(`calendar: "Who’s on with me" names every colleague whole at ${width}px under ${k}× text (${value})`, async ({ page }) => {
        await page.clock.setFixedTime(new Date('2026-09-16T09:00:00Z'));
        await page.setViewportSize({ width, height: 800 });
        await page.addInitScript((v) => {
            const w = /** @type {any} */ (window); w.__E2E = w.__E2E || {};
            w.__E2E.docs = [{ id: 'ow1', memberName: 'G. Miller', date: '2026-09-16', type: 'shift', value: v, note: '' }];
        }, value);
        await page.goto('/');
        await page.locator('.calendar-day[data-detail-iso="2026-09-16"]').click();
        await page.locator('#dayDetailTeamBtn').click();
        await expect(page.locator('#tvOnWith .tv-onwith-name').first()).toBeVisible();
        if (k !== 1) await scaleText(page, k);
        const got = await page.locator('#tvOnWith').evaluate(card => {
            const names = [...card.querySelectorAll('.tv-onwith-name')];
            const cut = names.filter(el => {
                const box = el.getBoundingClientRect(), range = document.createRange();
                range.selectNodeContents(el);
                return [...range.getClientRects()].some(r => r.right > box.right + 0.5 || r.left < box.left - 0.5)
                    || getComputedStyle(el).textOverflow === 'ellipsis';
            }).length;
            const split = names.filter(el => {
                const text = /** @type {Text} */ (el.firstChild);
                return [...text.data.matchAll(/[^\s-]+/g)].some(m => {
                    const word = document.createRange(); word.setStart(text, m.index); word.setEnd(text, m.index + m[0].length);
                    return new Set([...word.getClientRects()].map(r => Math.round(r.top))).size > 1;
                });
            }).length;
            const edge = card.getBoundingClientRect().right;
            const over = [...card.querySelectorAll('.tv-onwith-shift, .tv-onwith-when')].filter(el => el.getBoundingClientRect().right > edge + 0.5).length;
            // The stretch's drawn words (its last text: "together " before it is only read out) against its own track.
            const spilt = [...card.querySelectorAll('.tv-onwith-when')].filter(el => {
                const words = document.createRange(); words.selectNodeContents(/** @type {Node} */ (el.lastChild));
                return words.getBoundingClientRect().right > el.getBoundingClientRect().right + 1;
            }).length;
            return { names: names.length, cut, split, over, spilt };
        });
        expect(got.names, 'premise: the card lists colleagues').toBeGreaterThan(3);
        expect(got.cut, 'a colleague\'s name is cut or ends in "…"').toBe(0);
        expect(got.split, 'a name breaks inside a word').toBe(0);
        expect(got.over, 'a shift or its hours run off the card').toBe(0);
        expect(got.spilt, 'the hours together outgrow their column').toBe(0);
    });
}

// THE CARD ENDS ON ITS CURVE WHEN THE KEY HAS GONE (the Calendar drawing audit, 16 Dec 2026: D8). Only the legend carried
// the month sheet's bottom corners, so every state that hides it — "Checking this month" here, and "Couldn't check", a
// withheld month, the first run — ended the card square on the navy. Whichever piece is last now takes them; with the
// legend up the legend still does.
for (const state of ['checking', 'drawn']) {
    test(`calendar: the month's card ends on its curve, ${state === 'checking' ? 'its key hidden while the month is checked' : 'on its key'}`, async ({ page }) => {
        await page.setViewportSize({ width: 375, height: 812 });
        if (state === 'checking') await page.addInitScript(() => { (/** @type {any} */ (window).__E2E = /** @type {any} */ (window).__E2E || {}).docsDelayMs = 30000; });
        await page.goto('/');
        await expect(page.locator(state === 'checking' ? '.calendar-pending' : '.calendar-day').first()).toBeVisible();
        await expect(page.locator('#calendarLegend')).toBeVisible({ visible: state === 'drawn' });
        const last = await page.evaluate(() => {
            const pieces = ['#calendarDisplay > .calendar-container', '#swipeHint', '#calendarLegend']
                .map(s => /** @type {HTMLElement|null} */ (document.querySelector(s)))
                .filter(el => el && el.getClientRects().length > 0)
                .map(el => ({ id: el.id || el.className, bottom: el.getBoundingClientRect().bottom,
                              radius: parseFloat(getComputedStyle(el).borderBottomLeftRadius) + parseFloat(getComputedStyle(el).borderBottomRightRadius) }));
            return pieces.sort((a, b) => b.bottom - a.bottom)[0];
        });
        expect(last.radius, `the card's last piece (${last.id}) ends square`).toBeGreaterThan(20);
    });
}

// …AND ON A PHONE (5 Dec 2026). The balance was desktop's and print's only, so a phone's month with one extra key
// (leave, here) left "💷 Payday" alone and centred on a third line. Every phone width, with each extra key in turn:
// no line of the legend may hold a single key.
for (const width of [320, 375, 414]) {
    test(`calendar: the phone legend leaves no key alone on a line at ${width}px`, async ({ page }) => {
        await seedMember(page);
        await page.setViewportSize({ width, height: 800 });
        await page.goto('/');
        await expect(page.locator('.legend')).toBeVisible();
        const lonely = await page.evaluate(() => {
            const extra = ['legend-rdw', 'legend-al', 'legend-sick', 'legend-other'];
            /** @type {string[]} */
            const found = [];
            for (let shown = 0; shown <= extra.length; shown++) {
                const row = document.getElementById('legend-row-2');
                if (row) row.style.display = '';
                extra.forEach((id, i) => {
                    const el = document.getElementById(id);
                    if (el) el.style.display = i < shown ? '' : 'none';
                });
                /** @type {Array<{ mid: number, keys: string[] }>} */
                const bands = [];
                for (const el of document.querySelectorAll('.legend-item')) {
                    const r = el.getBoundingClientRect();
                    if (!r.width) continue;
                    const mid = r.top + r.height / 2;
                    let l = bands.find(b => Math.abs(b.mid - mid) < 6);
                    if (!l) bands.push(l = { mid, keys: [] });
                    l.keys.push(el.textContent.trim());
                }
                if (bands.length > 1) for (const b of bands) if (b.keys.length === 1) found.push(`${shown} extra: ${b.keys[0]}`);
            }
            return found;
        });
        expect(lonely, 'a legend key sits alone on its own line').toEqual([]);
    });
}

// THE 🎄 NEVER COVERS A WORKED CHRISTMAS DAY'S WORDS OR DATE (5 Dec 2026). The tree sat at the cell's foot, and on a
// phone "09:00-17:00" took two lines, so "17:00" ran under it. IN SATIN (the Calendar's only design since 2.11) the day's
// words are its face — the kind over the start over the end, each a line drawn from `data-t` — and on a worked 25 December
// the tree takes the top-right corner (index-loading.css). Until this release the test still ranged the old `.shift-time`,
// which Satin does not draw (`display: none`, so its range measured 0 and could never reach the tree; whole-app check, Dec
// 2026). Measured now: every drawn line at its own max-content width, and the date's digits, against the tree's box. A
// pseudo-element's box cannot be read, so it is placed from its computed position, size and transform; and satin-calendar.spec.js
// holds the finish time on the phone project and a tall computer screen.
for (const width of [320, 375, 414]) {
    test(`calendar: a worked Christmas Day's words and date stay clear of the 🎄 at ${width}px`, async ({ page }) => {
        await page.clock.setFixedTime(new Date('2026-12-10T09:00:00Z'));
        await page.setViewportSize({ width, height: 800 });
        await page.addInitScript(() => {
            const w = /** @type {any} */ (window); w.__E2E = w.__E2E || {};
            w.__E2E.docs = [{ id: 'x25', memberName: 'G. Miller', date: '2026-12-25', type: 'rdw', value: '09:00-17:00', note: '' }];
        });
        await page.goto('/');
        const cell = page.locator('#calendarDisplay > .calendar-container:not(.carousel-panel) .calendar-day.christmas-day');
        await expect(cell.locator('.sf-start'), 'premise: the worked day draws its start').toHaveAttribute('data-t', '09:00');
        await expect(cell.locator('.sf-end')).toHaveAttribute('data-t', '17:00');
        const r = await cell.evaluate(el => {
            const after = getComputedStyle(el, '::after');
            const cs = getComputedStyle(el), box = el.getBoundingClientRect();
            // The containing block is the cell's padding box; the tree's own transform moves it from there.
            const shift = new DOMMatrixReadOnly(after.transform === 'none' ? undefined : after.transform);
            const left = box.left + parseFloat(cs.borderLeftWidth) + parseFloat(after.left) + shift.m41;
            const top = box.top + parseFloat(cs.borderTopWidth) + parseFloat(after.top) + shift.m42;
            const tree = { left, top, right: left + parseFloat(after.width), bottom: top + parseFloat(after.height) };
            const meets = (/** @type {{ left: number, right: number, top: number, bottom: number }} */ b) =>
                Math.min(b.right, tree.right) - Math.max(b.left, tree.left) > 0.5 && Math.min(b.bottom, tree.bottom) - Math.max(b.top, tree.top) > 0.5;
            const on = [...el.querySelectorAll('.sf-body > [data-t]')].map(n => {
                const line = /** @type {HTMLElement} */ (n);
                line.style.width = 'max-content';
                const words = line.getBoundingClientRect();
                line.style.width = '';
                return meets(words) ? line.dataset.t : null;
            }).filter(Boolean);
            const date = document.createRange();
            date.selectNodeContents(/** @type {Element} */ (el.querySelector('.day-number')));
            if (meets(date.getBoundingClientRect())) on.push('the date');
            return { content: after.content, size: [tree.right - tree.left, tree.bottom - tree.top], on };
        });
        expect(r.content, 'premise: the tree is drawn').toContain('🎄');
        expect(Math.min(...r.size), 'premise: the tree has a box to measure').toBeGreaterThan(4);
        expect(r.on, 'the tree sits on the day\'s words or its date').toEqual([]);
    });
}

// THE WEEK NOTE'S LONGEST FORM SHARED THE MONTH'S LINE (owner, 26 Nov 2026) in the previous design, by a thin space and a 4px
// gap. It went with the Calendar's move to Satin only (2.11): Satin sets the note beneath the month, the heading's second
// line, at every width (the heading test above), and satin-calendar.spec.js holds a long name's weeks beside it or stacked.

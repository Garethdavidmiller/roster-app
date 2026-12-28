/**
 * satin-calendar.spec.js — Satin, the Calendar's only design (15 Dec 2026). It began as a switch in Settings (7 Dec 2026), was on by default from v28.77, and from 2.0 was on every
 * device with no switch; at 2.11 the page began to draw itself in Satin — its markup, its own rules, its render code —
 * and the dress that restyled it after it was drawn went.
 *
 * What it must never do, first:
 *   · Every colleague's Calendar is Satin, as the admin's is, whatever an old switch's key says.
 *   · The month's REAL controls stand in the month on screen (calendar-month-head.js) — so the arrows still change the
 *     month, by a press and by the keyboard, after the month has been redrawn under them, and the bar's buttons act.
 *   · A PRINTOUT shows the day's badge and time, never the bar or the words drawn in each day on screen.
 *   · EVERY DEVICE (owner, 9 Dec 2026; phones only before): a computer wears it, with the menu as a rail and the bar as a
 *     dock. The tests that measure the phone's layout run on the phone project only.
 */
import { test, expect, withOtherStaff } from './fixtures.js';
import { CONFIG, teamMembers } from '../roster-data.js';
import { seedCalendarMember, seedMemberSession, isTouchProject, waitForOverlayAtRest } from './helpers.js';

const ADMIN = CONFIG.ADMIN_NAMES[0];
const COLLEAGUE = /** @type {string} */ (teamMembers.find(m => !m.hidden && m.role === 'CEA' && !CONFIG.ADMIN_NAMES.includes(m.name))?.name);
/** The tests that measure the phone's layout run on the phone projects; a computer's is tested on its own.
 *  @param {import('@playwright/test').TestInfo} info */
const onPhone = info => test.skip(!isTouchProject(info), 'these measure the phone\'s layout; a computer\'s is tested on its own');

/** @param {import('@playwright/test').Page} page */
const openCalendar = async page => { await page.goto('/'); await expect(page.locator('.calendar-day:not(.other-month)').first()).toBeVisible(); };

test('satin: every colleague\'s Calendar is Satin, as the admin\'s is', async ({ page }, info) => {
    onPhone(info);
    await seedMemberSession(page, COLLEAGUE);
    await openCalendar(page);
    await expect(page.locator('.sp-bar #travelBtn')).toHaveCount(1);
});

// AN OTHER STAFF LOGIN CHOOSES WHOSE ROSTER TO READ (the Satin check, 11 Dec 2026): with no roster of their own, the
// Calendar opens on "choose a name", and Satin's bar hid the picker it was asking them to use. The prompt's page keeps it.
test('satin: an Other Staff login\'s first visit shows the name picker it asks for', async ({ page }, info) => {
    onPhone(info);
    await withOtherStaff(page, 'Q. Example');
    await seedMemberSession(page, 'Q. Example');
    await page.addInitScript(() => localStorage.removeItem('myb_roster_selected_member'));
    await page.goto('/');
    await expect(page.locator('.first-run-prompt')).toBeVisible();
    const picker = page.locator('#teamMemberSelectTrigger, .controls .fieldpick').first();
    await expect(picker, 'the picker the prompt points at is on screen').toBeVisible();
    await expect(page.locator('#prevMonth'), 'the month arrows stay hidden: no roster to page through yet').toBeHidden();
});

// A WORKED CHRISTMAS DAY'S TIMES STAY CLEAR OF THE 🎄 (the Satin check, 11 Dec 2026). Today's design gives the tree room
// at the cell's foot; Satin's cell has none, so the tree sat on "17:00" on a phone and on a tall computer screen. The
// tree takes the corner on a worked 25 December (index.css). Measured as the tree's box (placed from its
// computed `top` and `font-size`: a pseudo-element's own box cannot be read) against the finish time's.
{   // a phone's is calendar-phone-layout.spec.js
    test('satin: a worked Christmas Day\'s finish time stays clear of the 🎄 on a tall computer screen', async ({ page }, info) => {
        test.skip(isTouchProject(info), 'a tall computer screen');
        await page.setViewportSize({ width: 1440, height: 1000 });
        await page.clock.setFixedTime(new Date('2026-12-10T09:00:00Z'));
        await seedMemberSession(page, 'G. Miller');
        await page.addInitScript(() => {
            const w = /** @type {any} */ (window); w.__E2E = w.__E2E || {};
            w.__E2E.docs = [{ id: 'x25', memberName: 'G. Miller', date: '2026-12-25', type: 'rdw', value: '09:00-17:00', note: '' }];
        });
        await page.goto('/');
        const cell = page.locator('.calendar-day.christmas-day');
        await expect(cell.locator('.sf-end')).toHaveAttribute('data-t', '17:00');
        const r = await cell.evaluate(el => {
            const after = getComputedStyle(el, '::after');
            const box = el.getBoundingClientRect();
            const top = box.top + parseFloat(getComputedStyle(el).borderTopWidth) + parseFloat(after.top);
            const end = /** @type {HTMLElement} */ (el.querySelector('.sf-end')).getBoundingClientRect();
            return { content: after.content, treeTop: top, treeBottom: top + parseFloat(after.fontSize), endTop: end.top, endBottom: end.bottom };
        });
        expect(r.content, 'premise: the tree is drawn').toContain('🎄');
        expect(r.treeBottom <= r.endTop || r.treeTop >= r.endBottom, `the tree (${r.treeTop}–${r.treeBottom}) over the finish time (${r.endTop}–${r.endBottom})`).toBe(true);
    });
}

// A VALUE THE APP CANNOT READ STAYS ON SHOW (the Satin check, 11 Dec 2026): the cell draws the value itself, broken after
// its hyphen as a time is, and the day's sheet keeps the cell's grey — never a guess from its words.
test('satin: a value the app cannot read stays on show in its cell, and its sheet is the cell\'s grey tile', async ({ page }, info) => {
    onPhone(info);
    await page.clock.setFixedTime(new Date('2026-12-10T09:00:00Z'));
    await seedMemberSession(page, 'G. Miller');
    await page.addInitScript(() => {
        const w = /** @type {any} */ (window); w.__E2E = w.__E2E || {};
        w.__E2E.docs = [{ id: 'x14', memberName: 'G. Miller', date: '2026-12-14', type: 'shift', value: '07:00-1500', note: '' }];
    });
    await page.goto('/');
    const cell = page.locator('.calendar-day.unknown-day');
    await expect(cell.locator('.sf-raw')).toHaveCount(2);
    expect(await cell.locator('.sf-raw').evaluateAll(s => s.map(e => e.getAttribute('data-t')))).toEqual(['07:00-', '1500']);
    // A TILE, IN A KIND OF ITS OWN (the third Satin check, 12 Dec 2026): Satin's 16% wash and 46% edge of a mid grey,
    // not today's flat --bg-faint, and an edge darker than a rest day's, so the day to look at is not the faintest.
    const tile = await cell.evaluate(el => {
        const probe = document.createElement('i');
        el.appendChild(probe);
        const mix = (/** @type {string} */ v) => { probe.style.color = v; return getComputedStyle(probe).color; };
        const want = { fill: mix('color-mix(in oklab, var(--text-light) 16%, white)'), edge: mix('color-mix(in oklab, var(--text-light) 46%, white)') };
        probe.remove();
        const rest = document.querySelector('.calendar-day.rest-day:not(.other-month)');
        return { fill: getComputedStyle(el).backgroundColor, edge: getComputedStyle(el).borderTopColor, want,
            restEdge: rest ? getComputedStyle(rest).borderTopColor : '' };
    });
    expect({ fill: tile.fill, edge: tile.edge }, 'the unreadable day is a Satin tile').toEqual(tile.want);
    expect(tile.edge, 'its edge is not a rest day\'s').not.toBe(tile.restEdge);
    await cell.click();
    await expect(page.locator('#dayDetailContent')).toHaveAttribute('data-kind', 'unknown');
    const sheetFill = await page.locator('#dayDetailContent .day-detail-shift').evaluate(el => getComputedStyle(el).backgroundColor);
    expect(sheetFill, 'its sheet is the day you tapped').toBe(tile.fill);
});

test('satin: a computer wears it — the menu a rail, the bar a dock under the month', async ({ page }, info) => {
    test.skip(isTouchProject(info), 'the computer\'s layout (the end of shared-cards.css)');
    await page.setViewportSize({ width: 1366, height: 768 });
    await seedCalendarMember(page, ADMIN);
    await openCalendar(page);
    await expect(page.locator('body')).toHaveClass(/sp-rail/);
    await expect(page.locator('#navPanel')).toBeVisible();
    await expect(page.locator('#navPanel')).toHaveAttribute('role', 'navigation');
    const bar = await page.locator('.sp-bar').boundingBox(), sheet = await page.locator('#calendarDisplay').boundingBox();
    // The dock: narrower than the window, centred under the month, and clear of the sheet above it.
    expect(bar && bar.width < 600, 'the five gathered into a dock, not spread across 1366px').toBe(true);
    expect(bar && sheet && Math.abs((bar.x + bar.width / 2) - (sheet.x + sheet.width / 2)) <= 2, 'centred under the month').toBe(true);
    const legend = await page.locator('#calendarLegend').boundingBox();
    expect(bar && legend && bar.y >= legend.y + legend.height, 'the dock never covers the month or its key').toBe(true);
    // The way back to now still answers in the heading.
    await page.locator('#nextMonth').click();
    await page.locator('.calendar-header #backToNow').click();
    await expect(page.locator('.calendar-day.today')).toHaveCount(1);
});

// ONE LINE FOR EVERY DAY'S WORD (owner, 14 Dec 2026: "rest and AL do not sit in line with early, late etc but do on a
// phone. Makes it harder to scan"). Where a day's words are centred in its tile — a computer, an upright tablet — a
// working day centres three lines and Rest or AL one, so the one word sat a line and a half below "Early" and "Late"
// across the same week. Every day's first word now starts at one height in its tile, on each size that centres them,
// including the short laptop whose six-week month sets the times smaller.
for (const [label, width, height] of /** @type {const} */ ([['a computer', 1366, 900], ['a short laptop', 1280, 650], ['an upright tablet', 820, 1180]])) {
    test(`satin: on ${label}, Rest and AL sit on the same line as Early and Late`, async ({ page }, info) => {
        test.skip(isTouchProject(info), 'the centred tiles of desk.css; a phone sets every word at the top already');
        await page.clock.setFixedTime(new Date('2027-01-12T09:00:00Z'));   // a six-week month, for the short laptop's rule
        await page.setViewportSize({ width, height });
        await seedMemberSession(page, 'G. Miller');
        await page.addInitScript(() => {
            const w = /** @type {any} */ (window); w.__E2E = w.__E2E || {};
            w.__E2E.docs = ['2027-01-05', '2027-01-06', '2027-01-13'].map((date, i) =>
                ({ id: 'al' + i, memberName: 'G. Miller', date, type: 'annual_leave', value: 'AL', note: '' }));
        });
        await openCalendar(page);
        await page.evaluate(() => document.fonts.ready);
        const offsets = await page.evaluate(() => [...document.querySelectorAll('#calendarDisplay .calendar-day:not(.other-month)')]
            .flatMap(d => {
                const first = d.querySelector('.sf-body > .sf-kind, .sf-body > .sf-word');
                return first ? [{ kind: first.classList.contains('sf-kind') ? 'kind' : 'word',
                    off: first.getBoundingClientRect().top - d.getBoundingClientRect().top }] : [];
            }));
        const kinds = offsets.filter(o => o.kind === 'kind'), words = offsets.filter(o => o.kind === 'word');
        expect(kinds.length > 3 && words.length > 3, 'the month holds working days and one-word days both').toBe(true);
        const tops = offsets.map(o => o.off);
        expect(Math.max(...tops) - Math.min(...tops), 'every day\'s first word starts at one height in its tile').toBeLessThanOrEqual(1);
    });
}

// Wider than 600px the leave pop-up is a DIALOG, with no grab handle in its first row — and the year card fell into
// that empty row, above the title, the ✕ over its next-year arrow (found on a computer, the full audit, 9 Dec 2026).
for (const width of [700, 1366]) test(`satin: the leave pop-up reads title, then year, with the ✕ clear of the arrows, at ${width}px`, async ({ page }, info) => {
    test.skip(isTouchProject(info), 'the dialog, not the phone\'s sheet');
    await page.setViewportSize({ width, height: 768 });
    await seedCalendarMember(page, ADMIN);
    await openCalendar(page);
    await page.locator('#alBtn').click();
    await expect(page.locator('#alLightbox')).toHaveClass(/\bopen\b/);
    await waitForOverlayAtRest(page.locator('#alLightboxContent'));   // the open transition, waited out rather than slept past
    /** @param {string} sel */
    const box = sel => page.locator(sel).boundingBox();
    const [title, year, next, close] = await Promise.all(['#alLightboxContent .al-lb-title', '#alLightboxContent .al-lb-yearnav', '#alLbNextYear', '#alLightboxClose'].map(box));
    expect(title && year && title.y + title.height <= year.y, 'the title sits above the year card').toBe(true);
    /** @param {{x:number,y:number,width:number,height:number}|null} a @param {{x:number,y:number,width:number,height:number}|null} b */
    const apart = (a, b) => !!a && !!b && (a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y);
    expect(apart(close, next), 'the ✕ does not sit on the next-year arrow').toBe(true);
});

test('satin: the Calendar wears it, and every control in the month\'s heading and the bar still works', async ({ page }, info) => {
    onPhone(info);
    await seedCalendarMember(page, ADMIN);
    await openCalendar(page);
    // The bar holds the Calendar's own five buttons, with their ids.
    for (const id of ['teamViewBtn', 'alBtn', 'travelBtn', 'adminBtn', 'payBtn']) await expect(page.locator(`.sp-bar #${id}`)).toHaveCount(1);
    // The real arrows and name picker sit in the month's heading; the days have Satin's layout.
    await expect(page.locator('.calendar-header #prevMonth')).toHaveCount(1);
    await expect(page.locator('.calendar-header #nextMonth')).toHaveCount(1);
    await expect(page.locator('.calendar-header .sp-sub .control-group--stacked .fieldpick')).toHaveCount(1);
    await expect(page.locator('.calendar-day .sf-body').first()).toBeAttached();

    // A press redraws the month: the arrows must come back into the NEW heading, and press again.
    const month = page.locator('.month-year');
    const first = (await month.textContent())?.trim();
    await page.locator('#nextMonth').click();
    await expect(month).not.toHaveText(first ?? '');
    const second = (await month.textContent())?.trim();
    await expect(page.locator('.calendar-header #nextMonth')).toHaveCount(1);
    await page.locator('#nextMonth').click();
    await expect(month).not.toHaveText(second ?? '');
    await page.locator('#prevMonth').click();
    await expect(month).toHaveText(second ?? '');
    // Exactly one of each: the copies stand in only for months waiting beside the screen.
    await expect(page.locator('#prevMonth')).toHaveCount(1);
    await expect(page.locator('.calendar-header .sp-ghost')).toHaveCount(0);
    // The keyboard presses the same button.
    await page.locator('body').press('ArrowLeft');
    await expect(month).toHaveText(first ?? '');
    // 📍 in the heading brings back today's month after a move away.
    await page.locator('#nextMonth').click();
    await expect(month).not.toHaveText(first ?? '');
    await page.locator('#backToNow').click();
    await expect(month).toHaveText(first ?? '');
    // Team Week View opens from the bar.
    await page.locator('#teamViewBtn').click();
    await expect(page.locator('.team-table')).toBeVisible();
});

// The Calendar sets the arrows' last-month state in the same step that redraws the month, while the arrows are, for that
// moment, out of the page; it is set again once they are back (calendar-month-head.js → afterMove). At the last month the
// real › must say so, or a press on it would be offered and refused.
test('satin: at the last month the moved › says it goes no further', async ({ page }, info) => {
    onPhone(info);
    await seedCalendarMember(page, ADMIN);
    await openCalendar(page);
    const next = page.locator('#nextMonth');
    for (let i = 0; i < 60 && (await next.getAttribute('aria-disabled')) !== 'true'; i++) {
        const before = (await page.locator('.month-year').textContent())?.trim() ?? '';
        await next.click();
        await expect(page.locator('.month-year')).not.toHaveText(before);
        await expect(page.locator('.calendar-header #nextMonth')).toHaveCount(1);
    }
    await expect(next, 'the last month: the real › is disabled').toHaveAttribute('aria-disabled', 'true');
    await expect(page.locator('#prevMonth')).toHaveAttribute('aria-disabled', 'false');
});

test('satin: a printout shows each day\'s badge, never the bar or the words drawn on screen', async ({ page }, info) => {
    onPhone(info);
    await seedCalendarMember(page, ADMIN);
    await openCalendar(page);
    await page.emulateMedia({ media: 'print' });
    await expect(page.locator('.sp-bar')).toBeHidden();
    await expect(page.locator('.calendar-day .sf-body').first()).toBeHidden();
    await expect(page.locator('.calendar-day .shift-badge').first()).toBeVisible();
});

// TEAM WEEK VIEW: TODAY'S GOLD EDGES STAY UNDER THE NAMES (owner, 8 Dec 2026, with a photo: "the two gold lines scroll
// through the names when you scroll the days"). They had been lifted above the sticky names so the left one showed on a
// table that opened with today a couple of pixels under them; now they sit under the names as every cell does, and the
// table opens with today clear of the names by the gap between cells (calendar-team-view.js).
test('satin: Team Week View opens with today clear of the names, and its gold edges pass UNDER the names as the days scroll', async ({ page }, info) => {
    onPhone(info);
    await page.setViewportSize({ width: 375, height: 812 });
    // A Monday: the week opens scrolled to today, with room to scroll on (since v28.51 three days fit beside the
    // names, and a Thursday opens already scrolled as far as the week goes).
    await page.clock.setFixedTime(new Date('2026-12-07T09:00:00Z'));
    await seedCalendarMember(page, ADMIN);
    await openCalendar(page);
    await page.locator('#teamViewBtn').click();
    const wrap = page.locator('.team-table-wrap');
    await expect(page.locator('.team-table tbody td.tv-today-col').first()).toBeVisible();
    await expect.poll(() => wrap.evaluate(w => w.scrollLeft), { message: 'premise: it opened scrolled to today' }).toBeGreaterThan(0);
    const geometry = () => page.evaluate(() => {
        const name = /** @type {Element} */ (document.querySelector('.team-table tbody th.tv-name-col'));
        const today = /** @type {Element} */ (document.querySelector('.team-table tbody td.tv-today-col'));
        return { nameRight: name.getBoundingClientRect().right, todayLeft: today.getBoundingClientRect().left };
    });
    const opened = await geometry();
    expect(opened.todayLeft, 'today\'s left gold edge is clear of the names when the week opens').toBeGreaterThanOrEqual(opened.nameRight + 1);
    // Scrolled on, today's column goes under the names — and its edges with it.
    await wrap.evaluate(w => { w.scrollLeft += 120; });
    const scrolled = await geometry();
    expect(scrolled.todayLeft, 'premise: today is now partly under the names').toBeLessThan(scrolled.nameRight);
    const layers = await page.evaluate(() => {
        const name = /** @type {Element} */ (document.querySelector('.team-table tbody th.tv-name-col'));
        const today = /** @type {Element} */ (document.querySelector('.team-table tbody td.tv-today-col'));
        const z = (/** @type {string} */ v) => (v === 'auto' ? 0 : Number(v));
        return { name: z(getComputedStyle(name).zIndex), edges: [z(getComputedStyle(today, '::before').zIndex), z(getComputedStyle(today, '::after').zIndex)] };
    });
    for (const edge of layers.edges) expect(edge, 'a gold edge is drawn under the sticky names').toBeLessThan(layers.name);
});

// THE DAY SHEET WEARS THE DAY (owner's screenshot, 9 Dec 2026: "Shouldn't these be their shift colour"). On a phone
// the sheet is a bottom sheet, and its `.lb-sheet` rule (index-panels.css) sits in the phone's block, AFTER the
// kinds: a neutral default in that rule turned every day's card grey on exactly the screen Satin is for. This reads
// the PAINT: the card is the same tint as the day it opened from, through a canvas, as Satin's colours are
// color-mix()es an engine may report in OKLAB.
test('satin: on a phone, the day sheet\'s card wears the tint of the day it opened from', async ({ page }, info) => {
    onPhone(info);
    await page.setViewportSize({ width: 375, height: 812 });
    await page.clock.setFixedTime(new Date('2026-12-10T09:00:00Z'));
    await seedCalendarMember(page, ADMIN);
    await openCalendar(page);
    const fill = (/** @type {import('@playwright/test').Locator} */ l) => l.evaluate(e => {
        const cx = /** @type {CanvasRenderingContext2D} */ (document.createElement('canvas').getContext('2d', { willReadFrequently: true }));
        cx.fillStyle = getComputedStyle(e).backgroundColor; cx.fillRect(0, 0, 1, 1);
        return [...cx.getImageData(0, 0, 1, 1).data].join(',');
    });
    for (const kind of ['early', 'late']) {
        const day = page.locator(`#calendarDisplay .calendar-day.${kind}-shift:not(.other-month):not(.today)`).filter({ visible: true }).first();
        await expect(day, `premise: this month has a ${kind} day`).toHaveCount(1);
        const tint = await fill(day);
        await day.click();
        const sheet = page.locator('#dayDetailContent');
        await expect(sheet).toBeVisible();
        await expect(page.locator('#dayDetailLightbox.lb-sheet, .lb-sheet #dayDetailContent').first(), 'premise: on a phone it is the bottom sheet').toHaveCount(1);
        await expect(sheet).toHaveAttribute('data-kind', kind);
        await expect.poll(() => fill(page.locator('.day-detail-shift')), { message: `the ${kind} day's card is the ${kind} day's tint` }).toBe(tint);
        await page.locator('#dayDetailClose').click();
        await expect(sheet).toBeHidden();
    }
});

// THE TEAM HEAD'S EDGE (owner's screenshot, 9 Dec 2026: "This looks wrong"). The tiles stand 2px apart and the sticky
// head is a row of separate cells, so names scrolling under it showed through the gaps as stray slivers of tile.
// Each head cell spreads its paper over the gaps and draws a hairline at its foot — and is LAYERED above the body's
// sticky names, or the hairline is painted under them.
test('satin: Team Week View\'s head is a ruled edge the rows pass under, with no gap for them to show through', async ({ page }, info) => {
    onPhone(info);
    await page.setViewportSize({ width: 375, height: 812 });
    await page.clock.setFixedTime(new Date('2026-12-10T09:00:00Z'));
    await seedCalendarMember(page, ADMIN);
    await openCalendar(page);
    await page.locator('#teamViewBtn').click();
    await expect(page.locator('.team-table tbody tr').nth(5)).toBeVisible();
    const head = await page.evaluate(() => {
        const z = (/** @type {Element} */ e) => { const v = getComputedStyle(e).zIndex; return v === 'auto' ? 0 : Number(v); };
        const spacing = parseFloat(getComputedStyle(/** @type {Element} */ (document.querySelector('.team-table'))).borderSpacing) || 0;
        const name = /** @type {Element} */ (document.querySelector('.team-table tbody th.tv-name-col'));
        return {
            spacing,
            bodyName: z(name),
            cells: [...document.querySelectorAll('.team-table thead th:not(.tv-name-col)')].map(th => ({ z: z(th), shadow: getComputedStyle(th).boxShadow })),
        };
    });
    expect(head.spacing, 'premise: Satin\'s tiles stand apart').toBeGreaterThan(0);
    expect(head.cells.length, 'premise: a head cell a day').toBe(7);
    for (const c of head.cells) {
        expect(c.z, 'a head cell is above the sticky names, so its edge is not painted under them').toBeGreaterThan(head.bodyName);
        // Three shadows: paper over the gaps beside and below, paper over the gap above, the hairline at the foot.
        const parts = c.shadow.split(/,(?![^(]*\))/).map(s => s.trim());
        expect(parts.length, `the head cell spreads its paper and draws its edge (${c.shadow})`).toBeGreaterThanOrEqual(3);
        expect(parts.some(p => /\s-\d+(\.\d+)?px\s0px\s0px$/.test(p) || /0px -[1-9]/.test(p)), 'paper covers the gap ABOVE the head').toBe(true);
    }
});

// THE NAME'S LINE (owner, 9 Dec 2026: "All longer names are dropping the cea weeks to the next line, which looks bad").
// Between the month arrows the line had 255px at 375px; a long name took the weeks onto a line of their own and left
// the "·" hanging. The line now runs the sheet's width under the month: every name on the roster on one line at 375px,
// and where that cannot be (a 320px phone, the longest name) the weeks stand under the name, centred, with no dot.
test('satin: a long name keeps its weeks beside it, and where it cannot, they stack cleanly without the dot', async ({ page }, info) => {
    onPhone(info);
    const longest = /** @type {string} */ (teamMembers.filter(m => !m.hidden && m.role === 'CEA' && m.rosterType !== 'fixed').map(m => m.name).sort((a, b) => b.length - a.length)[0]);   // a fixed line has no week
    await page.clock.setFixedTime(new Date('2026-12-09T09:00:00Z'));
    await seedCalendarMember(page, longest);
    const line = () => page.evaluate(() => {
        const s = /** @type {HTMLElement} */ (document.querySelector('#calendarDisplay > .calendar-container:not(.carousel-panel) .calendar-header .sp-sub'));
        const name = /** @type {HTMLElement} */ (s.querySelector('.control-group, .fieldpick, .sp-ghost'));
        const weeks = /** @type {HTMLElement} */ (s.querySelector('.week-info'));
        const dot = /** @type {HTMLElement} */ (s.querySelector('.sp-dot'));
        return { sameLine: Math.abs(name.getBoundingClientRect().top - weeks.getBoundingClientRect().top) < 8,
            dotShown: getComputedStyle(dot).display !== 'none', weeksText: weeks.textContent };
    });
    await page.setViewportSize({ width: 375, height: 812 });
    await openCalendar(page);
    await expect.poll(async () => (await line()).weeksText, { message: 'premise: the weeks are drawn' }).toMatch(/Week/);
    expect((await line()).sameLine && (await line()).dotShown, `the ${longest.length}-letter name: one line at 375px, the dot between`).toBe(true);
    await page.setViewportSize({ width: 320, height: 700 });
    await expect.poll(async () => (await line()).sameLine, { message: 'at 320px the weeks go under the name' }).toBe(false);
    // Polled: the stacking is measured on the frame after the screen changes size.
    await expect.poll(async () => (await line()).dotShown, { message: 'stacked, the dot goes — never left hanging at the end of a line' }).toBe(false);
});

// A FIXED LINE HAS NO WEEKS, SO NO DOT (the Calendar audit's B2, 16 Dec 2026): the dot parts the name from the weeks, and
// a member on a fixed line has none to show, so their heading read "A. Name ·" from Satin's dress until this release.
test('satin: a member on a fixed line — no weeks — has no dot left hanging after the name', async ({ page }, info) => {
    onPhone(info);
    const fixed = /** @type {string} */ (teamMembers.find(m => !m.hidden && m.rosterType === 'fixed' && !m.rosterChanges)?.name);
    await page.clock.setFixedTime(new Date('2026-12-09T09:00:00Z'));
    await seedCalendarMember(page, fixed);
    await page.setViewportSize({ width: 375, height: 812 });
    await openCalendar(page);
    const sub = page.locator('#calendarDisplay > .calendar-container:not(.carousel-panel) .calendar-header .sp-sub');
    await expect(sub.locator('.control-group, .fieldpick, .sp-ghost').first(), 'premise: the name is drawn').toBeVisible();
    await expect(sub.locator('.week-info-text'), 'premise: a fixed line names no weeks').toHaveCount(0);
    await expect(sub.locator('.sp-dot'), 'nothing to part, so no dot').toHaveCount(0);
});

// The owner, 9 Dec 2026: "the legacy team view is better than the satin team view. Look at how it fits three days in".
// Measured against the previous design's table in the same browser until the Calendar's move to Satin only (2.11), when
// that table went: at 352px its names and three days needed 23px more than the room (measured at the move, 15 Dec 2026,
// on both projects). Satin's must leave the third day no more cut than that. A long name ends in "…", as it did.
const PREVIOUS_DESIGN_SHORT_PX = 23;
test('satin: Team Week View fits as many days beside the names as the previous design did', async ({ page }, info) => {
    onPhone(info);
    await page.setViewportSize({ width: 352, height: 760 });
    await page.clock.setFixedTime(new Date('2026-12-09T10:27:00Z'));
    await seedCalendarMember(page, ADMIN);
    const measure = async () => {
        // The Calendar reopens in the view it was left in, so the second load may already show the week.
        await page.goto('/');
        await expect(page.locator('.calendar-day:not(.other-month), .team-table').first()).toBeVisible();
        if (!(await page.locator('.team-table').isVisible())) await page.locator('#teamViewBtn').click();
        await expect(page.locator('.team-table tbody th.tv-name-col').first()).toBeVisible();
        return page.evaluate(() => {
            const wrap = /** @type {HTMLElement} */ (document.querySelector('.team-table-wrap'));
            const cells = [...document.querySelectorAll('.team-table tbody tr:first-child > *')].map(c => c.getBoundingClientRect().width);
            const spacing = parseFloat(getComputedStyle(/** @type {Element} */ (document.querySelector('.team-table'))).borderSpacing) || 0;
            const names = [...document.querySelectorAll('.team-table tbody th.tv-name-col')];
            return { room: wrap.clientWidth, need: cells[0] + Math.max(...cells.slice(1)) * 3 + spacing * 4,
                oneLine: names.every(th => th.getBoundingClientRect().height < 40), ellipsis: getComputedStyle(names[0]).textOverflow };
        });
    };
    const satin = await measure();
    expect(satin.need - satin.room, `three days cut no more than the previous design's (${PREVIOUS_DESIGN_SHORT_PX}px short)`).toBeLessThanOrEqual(PREVIOUS_DESIGN_SHORT_PX + 4);
    // THE OWNER'S DECISION: ask them before changing either (test/owner-decisions.test.mjs).
    expect(satin.oneLine, 'every name on one line').toBe(true);
    expect(satin.ellipsis, 'a long name ends in "…"').toBe('ellipsis');
});

// THE LAUNCH IN SATIN (owner, 9 Dec 2026: "the splash and loading screens need giving the highly designed cohesive satin
// design"). The splash is up from the first frame, before any module runs; since the Calendar's move to Satin only (2.11)
// its rules are its own (index-*.css), keyed on nothing a script adds, so no early script is loaded for
// it. The splash is HELD by never answering calendar-app.js.
test('satin: the launch splash wears it from its first frame, on a phone or a computer, with no early script', async ({ page }, info) => {
    await seedCalendarMember(page, ADMIN);
    await page.route('**/calendar-app.js', () => {});
    await page.goto('/', { waitUntil: 'commit' });
    await expect(page.locator('#splash-icon')).toBeVisible();
    const look = () => page.evaluate(() => ({
        early: !!document.querySelector('script[src*="page-shell"]'),
        tile: getComputedStyle(/** @type {Element} */ (document.getElementById('splash-icon'))).width,
        w2: getComputedStyle(/** @type {Element} */ (document.querySelector('#splash-title .splash-w2'))).fontWeight,
        bar: getComputedStyle(/** @type {Element} */ (document.querySelector('#splash-bar > span'))).backgroundColor,
    }));
    // The masthead's pieces: the framed tile, the name in two weights, and no gold — gold is NOW in Satin.
    expect(await look(), info.project.name).toEqual({ early: false, tile: '64px', w2: '600', bar: 'rgba(255, 255, 255, 0.7)' });
});

// The skeleton is the page about to arrive. Under Satin it once drew the previous design's controls card and floating
// grid, and the month landed 119px above where it was drawn.
for (const width of [375, 320]) test(`satin: the Satin skeleton is the sheet about to arrive, at ${width}px`, async ({ page }, info) => {
    onPhone(info);
    test.setTimeout(60_000);
    await page.setViewportSize({ width, height: 812 });
    await seedCalendarMember(page);
    await page.addInitScript(() => {
        for (const k of ['myb_notif_prompt_done', 'myb_swipe_hint_seen', 'myb_install_prompt_done']) localStorage.setItem(k, '1');
        window.__E2E = Object.assign(window.__E2E || {}, { authRestoreDelayMs: 6000 });
    });
    const box = (/** @type {string} */ sel) => page.locator(sel).first().evaluate(el => {
        const r = el.getBoundingClientRect();
        return { top: Math.round(r.top + scrollY), left: Math.round(r.left), width: Math.round(r.width), height: Math.round(r.height) };
    }, undefined, { timeout: 2000 });
    await page.goto('/index.html');
    await expect(page.locator('#calendarBooting')).toBeVisible({ timeout: 6000 });
    const boot = { sheet: await box('.cal-boot-card'), cell: await box('.cal-boot-cell'), last: await box('.cal-boot-cell:nth-child(7)') };
    await expect(page.locator('.calendar-grid .calendar-day').first()).toBeVisible({ timeout: 15_000 });
    const real = { sheet: await box('.calendar-container'), cell: await box('.calendar-grid .calendar-day'), last: await box('.calendar-grid .calendar-day:nth-child(14)') };   // the grid's first 7 are the day letters
    const at = (/** @type {{top:number,left:number,width:number}} */ b) => ({ top: b.top, left: b.left, width: b.width });
    expect(at(boot.sheet), 'the sheet').toEqual(at(real.sheet));
    expect(at(boot.cell), 'the first day').toEqual(at(real.cell));
    expect(at(boot.last), 'the week\'s last day').toEqual(at(real.last));
    expect(boot.cell.height, 'a row').toBe(real.cell.height);
});

// ── THE MONTH, WITHHELD (owner, 11 Dec 2026: "Turn the prototypes into reality") ─────────────────────────────────────
// While a month is checked, or could not be, Satin draws its EMPTY shape — the weekday row and a tile a day, no shift in
// any of them — with the message on a card over it, so the page keeps the month's height and nothing jumps when the month
// comes.
for (const [state, setup] of /** @type {const} */ ([['checking', { docsDelayMs: 60_000 }], ['could not check', { failGetDocs: true }]])) {
    test(`satin: a month ${state} keeps the month's shape, with no shift in it, and its message on a card`, async ({ page }) => {
        await page.setViewportSize({ width: 393, height: 851 });
        await page.clock.setFixedTime(new Date('2026-12-11T09:00:00Z'));
        await seedCalendarMember(page);
        await page.addInitScript((s) => { window.__E2E = Object.assign(window.__E2E || {}, s); }, setup);
        await page.goto('/');
        const panel = page.locator('.calendar-pending');
        await expect(panel).toBeVisible();
        // December 2026: Tuesday the 1st to Thursday the 31st — two spaces, 31 days, and the five weeks filled out.
        await expect(panel.locator('.cp-ghost > .cp-h')).toHaveCount(7);
        await expect(panel.locator('.cp-ghost > .cp-d')).toHaveCount(35);
        await expect(panel.locator('.cp-ghost > .cp-d:not(.cp-out)')).toHaveCount(31);
        expect(await panel.locator('.cp-ghost').evaluate(g => g.textContent), 'the ghost holds no word or number').toBe('');
        await expect(panel.locator('.cp-ghost')).toHaveAttribute('aria-hidden', 'true');
        await expect(page.locator('.calendar-day'), 'no day is drawn').toHaveCount(0);
        // The ghost is the month's size: a tile as tall as a day.
        const tile = await panel.locator('.cp-d').first().boundingBox();
        expect(tile?.height).toBe(70);
        // The message is a card over the ghost's middle.
        const [card, ghost] = await Promise.all([panel.locator('.cp-card').boundingBox(), panel.locator('.cp-ghost').boundingBox()]);
        expect(Math.abs(((card?.y ?? 0) + (card?.height ?? 0) / 2) - ((ghost?.y ?? 0) + (ghost?.height ?? 0) / 2)), 'the card sits over the middle').toBeLessThan(40);
        if (state === 'could not check') {
            // Grey, not red: the app could not ask; nothing is wrong with the roster.
            const h2 = await panel.locator('h2').evaluate(e => getComputedStyle(e).color);
            const error = await page.evaluate(() => { const p = document.createElement('p'); p.style.color = 'var(--error-text)'; document.body.append(p); const c = getComputedStyle(p).color; p.remove(); return c; });
            expect(h2).not.toBe(error);
            await expect(panel.locator('.calendar-pending-retry')).toBeVisible();
        } else {
            expect(await panel.locator('.cp-card').evaluate(c => getComputedStyle(c, '::after').animationName), 'a wait shows it is working').toBe('cp-travel');
        }
    });
}

// ── THE CALENDAR'S AUDIT (owner, 25 Dec 2026: "Have we perfected the Satin 1.1 design on it"). Each is one relation, measured. ──

/** Open the Calendar at a size, a fixed day in October 2026, every notice and strip answered.
 *  @param {import('@playwright/test').Page} page @param {number} width @param {number} height @param {object} [e2e] */
async function calendarAt(page, width, height, e2e = {}) {
    await page.setViewportSize({ width, height });
    await page.clock.setFixedTime(new Date('2026-10-14T09:00:00Z'));
    await seedCalendarMember(page);
    await page.addInitScript(x => {
        const w = /** @type {any} */ (window); w.__E2E = Object.assign(w.__E2E || {}, x);
        for (const k of ['myb_notif_prompt_done', 'myb_swipe_hint_seen', 'myb_install_prompt_done']) localStorage.setItem(k, '1');
    }, e2e);
    await page.goto('/');
}

for (const [state, setup, role] of /** @type {const} */ ([['checking', { docsDelayMs: 60_000 }, 'status'], ['could not check', { failGetDocs: true }, 'alert']])) {
    test(`satin: a Team week ${state} wears the month's card, over a line for everybody in the grade`, async ({ page }) => {
        await calendarAt(page, 390, 844, setup);
        const look = (/** @type {string} */ card) => page.locator(card).evaluate(c => [c, ...c.children].map(e => { const s = getComputedStyle(e); return [e.tagName, s.fontSize, s.fontWeight, s.fontStyle, s.color, s.backgroundColor, s.borderRadius].join(' '); }));
        await expect(page.locator('.calendar-pending .cp-card')).toBeVisible();
        const month = await look('.calendar-pending .cp-card');
        await page.locator('#teamViewBtn').click();
        const week = page.locator('.tv-pending .calendar-pending');
        await expect(week).toHaveAttribute('role', role);
        await expect(week.locator('h2')).toHaveText(state === 'checking' ? 'Checking this week' : 'Couldn’t check this week');
        expect(await look('.tv-pending .cp-card'), 'the week\'s card is drawn its own way').toEqual(month);
        const people = teamMembers.filter(m => !m.hidden && m.role === 'CEA').length;
        await expect(week.locator('.tv-ghost[aria-hidden="true"] > .tv-ghost-day'), 'a line of seven for each').toHaveCount(people * 7);
        expect(await week.locator('.tv-ghost').evaluate(g => g.textContent), 'nothing in it can be read').toBe('');
        expect((await week.locator('.cp-card').boundingBox())?.y ?? 999, 'the message is in view without a scroll').toBeLessThan(420);
    });
}

// On a tablet and a computer each empty line was a month's day, 66 to 123px, over a week whose lines are 22 (28 Dec 2026).
test('satin: a Team week\'s empty lines are as tall as its real ones, from a phone to a monitor', async ({ page }) => {
    await calendarAt(page, 390, 844, { failGetDocs: true });
    await page.locator('#teamViewBtn').click();
    const heights = async (/** @type {string} */ sel) => {
        /** @type {number[]} */ const out = [];
        for (const [width, height] of [[390, 844], [820, 1180], [1180, 820], [1280, 800], [1920, 1080]]) {
            await page.setViewportSize({ width, height });
            out.push((await page.locator(sel).first().boundingBox())?.height ?? 0);
        }
        return out;
    };
    const ghost = await heights('.tv-ghost > .tv-ghost-day');
    await page.evaluate(() => { /** @type {any} */ (window).__E2E.failGetDocs = false; });
    await page.locator('#tvRetry').click();
    const real = await heights('.team-table tbody td.tv-cell');
    ghost.forEach((h, i) => expect(Math.abs(h - real[i]), `size ${i}: ${h}px for ${real[i]}px`).toBeLessThanOrEqual(3));
});

test('satin: the week\'s arrows stand where the month\'s do, from a phone to a monitor', async ({ page }) => {
    await calendarAt(page, 390, 844);
    for (const width of [390, 768, 1280, 1920]) {
        await page.setViewportSize({ width, height: 844 });
        await expect(page.locator('#prevMonth')).toBeVisible();
        const x = async (/** @type {string} */ sel) => Math.round((await page.locator(sel).boundingBox())?.x ?? -1);
        const month = [await x('#prevMonth'), await x('#nextMonth')];
        await page.locator('#teamViewBtn').click();
        await expect(page.locator('#tvPrevWeek')).toBeVisible();
        expect([await x('#tvPrevWeek'), await x('#tvNextWeek')], `at ${width}px`).toEqual(month);
        const right = async (/** @type {string} */ sel) => { const b = await page.locator(sel).boundingBox(); return (b?.x ?? 0) + (b?.width ?? 0); };
        expect(Math.abs(await right('#teamHelpBtn') - await right('#tvNextWeek')), `at ${width}px the ? stands over the arrow`).toBeLessThanOrEqual(2);
        await page.locator('#teamViewBtn').click();
    }
});

test('satin: the key keeps the marks under the kinds of day, and an ordinary month\'s is on a short phone\'s screen', async ({ page }, info) => {
    onPhone(info);
    await calendarAt(page, 375, 667);
    await expect(page.locator('.legend')).toBeVisible();
    const rows = await page.locator('.legend').evaluate(l => [...l.querySelectorAll('.legend-item')].filter(e => e.getClientRects().length)
        .map(e => ({ word: (e.textContent ?? '').trim(), top: Math.round(e.getBoundingClientRect().top), foot: e.getBoundingClientRect().bottom, kind: !!e.querySelector('.legend-color:not(.today)') })));
    const marks = rows.filter(r => !r.kind);
    expect(marks.length, 'premise: today, the bank holiday, the cut-off and payday').toBe(4);
    expect(Math.max(...rows.filter(r => r.kind).map(r => r.foot)), 'a mark shares a line with a kind of day').toBeLessThanOrEqual(Math.min(...marks.map(r => r.top)));
    const bar = (await page.locator('.sp-bar').boundingBox())?.y ?? 0;
    expect(Math.max(...rows.map(r => r.foot)), 'the key is under the bar').toBeLessThanOrEqual(bar);
});

test('satin: with nobody chosen, the question and the field that answers it are one sheet', async ({ page }) => {
    await withOtherStaff(page, 'Q. Example');
    await seedMemberSession(page, 'Q. Example');
    await page.addInitScript(() => localStorage.removeItem('myb_roster_selected_member'));
    for (const [width, height] of [[390, 844], [1280, 800]]) {
        await page.setViewportSize({ width, height });
        await page.goto('/');
        const ask = page.locator('.first-run-prompt'), field = page.locator('.controls .fieldpick');
        await expect(ask).toBeVisible();
        const [a, c, f] = await Promise.all([ask.boundingBox(), page.locator('#calendarControls').boundingBox(), field.boundingBox()]);
        expect([Math.round(c?.x ?? 0), Math.round(c?.width ?? 0)], `${width}px: the two parts are one width`).toEqual([Math.round(a?.x ?? 1), Math.round(a?.width ?? 1)]);
        expect(Math.abs((c?.y ?? 0) - ((a?.y ?? 0) + (a?.height ?? 0))), `${width}px: the field's part follows the question's, with nothing between`).toBeLessThan(1);
        expect(f?.height ?? 0, 'a field a thumb can press').toBeGreaterThanOrEqual(44);
        expect(f?.width ?? 0, 'the field runs the sheet\'s width').toBeGreaterThan((a?.width ?? 0) - 40);
        if (width === 1280) expect(a?.width, 'a form\'s width on a computer, as the sign-in is').toBeLessThanOrEqual(440);
    }
});

test('satin: About\'s Print row is a name with its hint close under it, beside one centred tile', async ({ page }) => {
    await calendarAt(page, 390, 844);
    await page.locator('.title-icon').first().click();
    await expect(page.locator('#lightboxPrintHint')).toBeVisible();
    await waitForOverlayAtRest(page.locator('#iconLightboxContent'));
    const m = await page.locator('#iconLightboxContent').evaluate(p => {
        const at = (/** @type {string} */ s) => /** @type {Element} */ (p.querySelector(s)).getBoundingClientRect();
        // The words' own boxes: the hint's holds the room under it.
        const words = (/** @type {Node|null|undefined} */ n) => { const r = document.createRange(); r.selectNodeContents(/** @type {Node} */ (n)); return r.getBoundingClientRect(); };
        const n = words(p.querySelector('#lightboxPrintBtn .travel-name')), h = words(p.querySelector('#lightboxPrintHint')), t = at('#lightboxPrintBtn > span'), icon = at('.lightbox-bug-link > span');
        return { gap: h.top - n.bottom, middle: Math.abs((t.top + t.bottom) / 2 - (n.top + h.bottom) / 2), edge: t.left - icon.left };
    });
    expect(m.gap, 'the hint stands off its name').toBeLessThanOrEqual(3);
    expect(m.middle, 'the tile is not centred on the pair').toBeLessThanOrEqual(3);
    expect(m.edge, 'the rows\' tiles share an edge').toBe(0);
});

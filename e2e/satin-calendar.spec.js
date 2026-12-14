/**
 * satin-calendar.spec.js — Satin, the new design, on the Calendar. It began as a switch in Settings (7 Dec 2026), was on
 * by default from v28.77, and since 2.0 of SATIN_ONLY_PLAN.md (13 Dec 2026) is on every device with no switch: "off"
 * below is the browser suite's own default (e2e/fixtures.js), kept until the Calendar's move deletes it.
 *
 * What it must never do, first:
 *   · OFF, the Calendar is today's — for the admin as for everybody: no Satin class, every button where it was, and the
 *     module never even downloaded.
 *   · ON is each person's own choice, on their own phone: a colleague who turns it on gets it, as the admin does.
 *   · ON, Satin MOVES the Calendar's own controls (satin-dress-calendar.js) — so the arrows still change the month, by a
 *     press and by the keyboard, after the month has been redrawn under them, and the bar's buttons still act.
 *   · A PRINTOUT stays today's: the bar and the words Satin draws in each day are hidden on paper.
 *   · EVERY DEVICE (owner, 9 Dec 2026; phones only before): a computer with the switch on wears it, with the menu as a
 *     rail and the bar as a dock. The tests that measure the phone's layout run on the phone project only.
 * And the switch itself: every signed-in member sees the Settings card, and ticking it is what the Calendar reads.
 */
import { test, expect, withOtherStaff, asStaffSee } from './fixtures.js';
import { CONFIG, teamMembers } from '../roster-data.js';
import { seedCalendarMember, seedMemberSession, isTouchProject } from './helpers.js';

const ADMIN = CONFIG.ADMIN_NAMES[0];
const COLLEAGUE = /** @type {string} */ (teamMembers.find(m => !m.hidden && m.role === 'CEA' && !CONFIG.ADMIN_NAMES.includes(m.name))?.name);
const KEY = 'myb_satin_calendar';
/** The tests that measure the phone's layout run on the phone projects; a computer's is tested on its own.
 *  @param {import('@playwright/test').TestInfo} info */
const onPhone = info => test.skip(!isTouchProject(info), 'these measure the phone\'s layout; a computer\'s is tested on its own');

/** @param {import('@playwright/test').Page} page */
const switchOn = page => page.addInitScript(k => localStorage.setItem(k, '1'), KEY);
/** @param {import('@playwright/test').Page} page */
const openCalendar = async page => { await page.goto('/'); await expect(page.locator('.calendar-day:not(.other-month)').first()).toBeVisible(); };
/** Did this page load the Satin module at all? Off, or for anybody else, it must not.
 *  @param {import('@playwright/test').Page} page */
const loadedSatin = page => page.evaluate(() => performance.getEntriesByType('resource').some(e => e.name.endsWith('/satin-dress-calendar.js')));

test('satin: off, the admin\'s Calendar is today\'s', async ({ page }) => {
    await seedCalendarMember(page, ADMIN);
    await openCalendar(page);
    await expect(page.locator('body')).not.toHaveClass(/satinpage/);
    await expect(page.locator('.sp-bar')).toHaveCount(0);
    await expect(page.locator('#navRow #prevMonth')).toHaveCount(1);
    await expect(page.locator('.controls #todayBtn')).toHaveCount(1);
    expect(await loadedSatin(page), 'satin-dress-calendar.js is not even downloaded with the switch off').toBe(false);
});

test('satin: a colleague who turns it on gets it on their phone, as the admin does', async ({ page }, info) => {
    onPhone(info);
    await seedMemberSession(page, COLLEAGUE);
    await switchOn(page);
    await openCalendar(page);
    await expect(page.locator('body')).toHaveClass(/satinpage/);
    await expect(page.locator('.sp-bar #todayBtn')).toHaveCount(1);
    expect(await loadedSatin(page), 'satin-dress-calendar.js is loaded for a colleague who chose it').toBe(true);
});

// AN OTHER STAFF LOGIN CHOOSES WHOSE ROSTER TO READ (the Satin check, 11 Dec 2026): with no roster of their own, the
// Calendar opens on "choose a name", and Satin's bar hid the picker it was asking them to use. The prompt's page keeps it.
test('satin: an Other Staff login\'s first visit shows the name picker it asks for', async ({ page }, info) => {
    onPhone(info);
    await withOtherStaff(page, 'Q. Example');
    await seedMemberSession(page, 'Q. Example');
    await page.addInitScript(() => localStorage.removeItem('myb_roster_selected_member'));
    await switchOn(page);
    await page.goto('/');
    await expect(page.locator('.first-run-prompt')).toBeVisible();
    await expect(page.locator('body')).toHaveClass(/satinpage/);
    const picker = page.locator('#teamMemberSelectTrigger, .controls .fieldpick').first();
    await expect(picker, 'the picker the prompt points at is on screen').toBeVisible();
    await expect(page.locator('#prevMonth'), 'the month arrows stay hidden: no roster to page through yet').toBeHidden();
});

// A WORKED CHRISTMAS DAY'S TIMES STAY CLEAR OF THE 🎄 (the Satin check, 11 Dec 2026). Today's design gives the tree room
// at the cell's foot; Satin's cell has none, so the tree sat on "17:00" on a phone and on a tall computer screen. The
// tree takes the corner on a worked 25 December (design/satin/index/calendar.css). Measured as the tree's box (placed from its
// computed `top` and `font-size`: a pseudo-element's own box cannot be read) against the finish time's.
for (const size of [null, { width: 1440, height: 1000 }]) {
    test(`satin: a worked Christmas Day's finish time stays clear of the 🎄${size ? ` at ${size.width}×${size.height}` : ''}`, async ({ page }, info) => {
        if (size) test.skip(isTouchProject(info), 'a tall computer screen'); else onPhone(info);
        if (size) await page.setViewportSize(size);
        await page.clock.setFixedTime(new Date('2026-12-10T09:00:00Z'));
        await seedMemberSession(page, 'G. Miller');
        await switchOn(page);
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
    await switchOn(page);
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
    // …and what it changed TO is the same tile, not today's white badge in a dashed amber box.
    const to = await page.locator('#dayDetailContent .ddc-to .ddc-badge.badge-unknown').evaluate(el => ({
        edge: getComputedStyle(el).borderTopStyle, fill: getComputedStyle(el).backgroundColor }));
    expect(to).toEqual({ edge: 'none', fill: tile.fill });
});

test('satin: a colleague who has turned it off keeps today\'s Calendar', async ({ page }) => {
    await seedMemberSession(page, COLLEAGUE);
    await openCalendar(page);
    await page.waitForTimeout(400);
    await expect(page.locator('body')).not.toHaveClass(/satinpage/);
    expect(await loadedSatin(page), 'satin-dress-calendar.js is not downloaded for a colleague who has not chosen it').toBe(false);
});

test('satin: a computer with the switch on wears it — the menu a rail, the bar a dock under the month', async ({ page }, info) => {
    test.skip(isTouchProject(info), 'the computer\'s layout (design/satin/shared/desk.css)');
    await page.setViewportSize({ width: 1366, height: 768 });
    await seedCalendarMember(page, ADMIN);
    await switchOn(page);
    await openCalendar(page);
    await expect(page.locator('body')).toHaveClass(/satinpage/);
    await expect(page.locator('body')).toHaveClass(/sp-rail/);
    await expect(page.locator('#navPanel')).toBeVisible();
    await expect(page.locator('#navPanel')).toHaveAttribute('role', 'navigation');
    const bar = await page.locator('.sp-bar').boundingBox(), sheet = await page.locator('#calendarDisplay').boundingBox();
    // The dock: narrower than the window, centred under the month, and clear of the sheet above it.
    expect(bar && bar.width < 600, 'the five gathered into a dock, not spread across 1366px').toBe(true);
    expect(bar && sheet && Math.abs((bar.x + bar.width / 2) - (sheet.x + sheet.width / 2)) <= 2, 'centred under the month').toBe(true);
    const legend = await page.locator('#calendarLegend').boundingBox();
    expect(bar && legend && bar.y >= legend.y + legend.height, 'the dock never covers the month or its key').toBe(true);
    // Today still answers from the dock.
    await page.locator('#nextMonth').click();
    await page.locator('.sp-bar #todayBtn').click();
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
        await switchOn(page);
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
    await switchOn(page);
    await openCalendar(page);
    await page.locator('#alBtn').click();
    await expect(page.locator('#alLightboxClose')).toBeVisible();
    await page.waitForTimeout(400);   // the open transition
    /** @param {string} sel */
    const box = sel => page.locator(sel).boundingBox();
    const [title, year, next, close] = await Promise.all(['#alLightboxContent .al-lb-title', '#alLightboxContent .al-lb-yearnav', '#alLbNextYear', '#alLightboxClose'].map(box));
    expect(title && year && title.y + title.height <= year.y, 'the title sits above the year card').toBe(true);
    /** @param {{x:number,y:number,width:number,height:number}|null} a @param {{x:number,y:number,width:number,height:number}|null} b */
    const apart = (a, b) => !!a && !!b && (a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y);
    expect(apart(close, next), 'the ✕ does not sit on the next-year arrow').toBe(true);
});

test('satin: on, the Calendar wears it, and every moved control still works', async ({ page }, info) => {
    onPhone(info);
    await seedCalendarMember(page, ADMIN);
    await switchOn(page);
    await openCalendar(page);
    await expect(page.locator('body')).toHaveClass(/satinpage/);
    expect(await loadedSatin(page), 'satin-dress-calendar.js is loaded with the switch on').toBe(true);
    // The bar holds the Calendar's own five buttons, with their ids.
    for (const id of ['todayBtn', 'teamViewBtn', 'alBtn', 'adminBtn', 'payBtn']) await expect(page.locator(`.sp-bar #${id}`)).toHaveCount(1);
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
    // Today, from the bar, still brings back today's month after a move away.
    await page.locator('#nextMonth').click();
    await expect(month).not.toHaveText(first ?? '');
    await page.locator('#todayBtn').click();
    await expect(month).toHaveText(first ?? '');
    // Team Week View opens from the bar.
    await page.locator('#teamViewBtn').click();
    await expect(page.locator('.team-table')).toBeVisible();
});

// The Calendar sets the arrows' last-month state in the same step that redraws the month, while Satin's arrows are, for
// that moment, out of the page; Satin sets it again once they are back (satin-dress-calendar.js). At the last month the real
// › must say so, or a press on it would be offered and refused.
test('satin: at the last month the moved › says it goes no further', async ({ page }, info) => {
    onPhone(info);
    await seedCalendarMember(page, ADMIN);
    await switchOn(page);
    await openCalendar(page);
    await expect(page.locator('body')).toHaveClass(/satinpage/);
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

test('satin: a printout stays today\'s', async ({ page }, info) => {
    onPhone(info);
    await seedCalendarMember(page, ADMIN);
    await switchOn(page);
    await openCalendar(page);
    await expect(page.locator('body')).toHaveClass(/satinpage/);
    await page.emulateMedia({ media: 'print' });
    await expect(page.locator('.sp-bar')).toBeHidden();
    await expect(page.locator('.calendar-day .sf-body').first()).toBeHidden();
    await expect(page.locator('.calendar-day .shift-badge').first()).toBeVisible();
});

// NO SWITCH (SATIN_ONLY_PLAN.md 2.0, 13 Dec 2026): the Settings card that turned Satin off is gone, and a Calendar whose
// device had turned it off wears Satin all the same. `asStaffSee` sets aside the suite's default, the previous design.
test('satin: Settings has no design switch, and the Calendar wears Satin where the old switch was off', async ({ page }) => {
    await seedCalendarMember(page, ADMIN);
    await asStaffSee(page);
    await page.addInitScript(k => localStorage.setItem(k, '0'), KEY);
    await page.goto('/settings.html');
    await expect(page.locator('#settingsSummary')).toBeVisible();
    await expect(page.locator('#satinCard, #satinToggle')).toHaveCount(0);
    await openCalendar(page);
    await expect(page.locator('body')).toHaveClass(/satinpage/);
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
    await switchOn(page);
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
// the sheet is a bottom sheet, and join-satin.py copies its `.lb-sheet` rule into the phone's block, AFTER the
// kinds: a neutral default in that rule turned every day's card grey on exactly the screen Satin is for. This reads
// the PAINT: the card is the same tint as the day it opened from, through a canvas, as Satin's colours are
// color-mix()es an engine may report in OKLAB.
test('satin: on a phone, the day sheet\'s card wears the tint of the day it opened from', async ({ page }, info) => {
    onPhone(info);
    await page.setViewportSize({ width: 375, height: 812 });
    await page.clock.setFixedTime(new Date('2026-12-10T09:00:00Z'));
    await seedCalendarMember(page, ADMIN);
    await switchOn(page);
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
    await switchOn(page);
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
    const longest = /** @type {string} */ (teamMembers.filter(m => !m.hidden && m.role === 'CEA').map(m => m.name).sort((a, b) => b.length - a.length)[0]);
    await page.clock.setFixedTime(new Date('2026-12-09T09:00:00Z'));
    await seedCalendarMember(page, longest);
    await switchOn(page);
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
    expect(await line(), `${longest}: one line at 375px, the dot between`).toMatchObject({ sameLine: true, dotShown: true });
    await page.setViewportSize({ width: 320, height: 700 });
    await expect.poll(async () => (await line()).sameLine, { message: 'at 320px the weeks go under the name' }).toBe(false);
    // Polled: the stacking is measured on the frame after the screen changes size.
    await expect.poll(async () => (await line()).dotShown, { message: 'stacked, the dot goes — never left hanging at the end of a line' }).toBe(false);
});

// The owner, 9 Dec 2026: "the legacy team view is better than the satin team view. Look at how it fits three days in".
// Measured against today's table in the same browser: the names and three days must take no more width in Satin than
// in today's design, and leave the third day no more cut than today's leaves it. A long name ends in "…", as today.
test('satin: Team Week View fits as many days beside the names as today\'s does', async ({ page }, info) => {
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
            return { satin: document.body.classList.contains('satinteam'), room: wrap.clientWidth, need: cells[0] + Math.max(...cells.slice(1)) * 3 + spacing * 4,
                oneLine: names.every(th => th.getBoundingClientRect().height < 40), ellipsis: getComputedStyle(names[0]).textOverflow };
        });
    };
    const today = await measure();
    expect(today.satin, 'premise: the first measure is today\'s design').toBe(false);
    await page.evaluate(k => localStorage.setItem(k, '1'), KEY);
    const satin = await measure();
    expect(satin.satin, 'premise: the second is Satin').toBe(true);
    expect(satin.need - satin.room, `three days cut no more than today's (today ${today.need - today.room}px short)`).toBeLessThanOrEqual(today.need - today.room + 4);
    expect(satin.oneLine, 'every name on one line').toBe(true);
    expect(satin.ellipsis, 'a long name ends in "…", as today').toBe('ellipsis');
});

// THE LAUNCH IN SATIN (owner, 9 Dec 2026: "the splash and loading screens need giving the highly designed cohesive satin
// design"). The splash is up from the first frame, before any module runs, so satin-early.js (a classic script) marks
// <html> for it; off, it stays today's. The splash is HELD by never answering calendar-app.js.
test('satin: the launch splash wears it from its first frame with the switch on, on a phone or a computer', async ({ page }, info) => {
    await seedCalendarMember(page, ADMIN);
    await switchOn(page);
    await page.route('**/calendar-app.js', () => {});
    await page.goto('/', { waitUntil: 'commit' });
    await expect(page.locator('#splash-icon')).toBeVisible();
    const look = () => page.evaluate(() => ({
        early: document.documentElement.classList.contains('satin-early'),
        tile: getComputedStyle(/** @type {Element} */ (document.getElementById('splash-icon'))).width,
        w2: getComputedStyle(/** @type {Element} */ (document.querySelector('#splash-title .splash-w2'))).fontWeight,
        bar: getComputedStyle(/** @type {Element} */ (document.querySelector('#splash-bar > span'))).backgroundColor,
    }));
    // The masthead's pieces: the framed tile, the name in two weights, and no gold — gold is NOW in Satin.
    expect(await look(), info.project.name).toEqual({ early: true, tile: '64px', w2: '600', bar: 'rgba(255, 255, 255, 0.7)' });
});

test('satin: off, the launch splash is today\'s', async ({ page }) => {
    await seedCalendarMember(page, ADMIN);
    await page.route('**/calendar-app.js', () => {});
    await page.goto('/', { waitUntil: 'commit' });
    await expect(page.locator('#splash-icon')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.classList.contains('satin-early'))).toBe(false);
    await expect(page.locator('#splash-icon')).toHaveCSS('width', '100px');
});

// The skeleton is the page about to arrive (calendar-access.spec.js holds today's to that). Under Satin it drew today's
// controls card and floating grid, and the month landed 119px above where it was drawn.
for (const width of [375, 320]) test(`satin: the Satin skeleton is the sheet about to arrive, at ${width}px`, async ({ page }, info) => {
    onPhone(info);
    test.setTimeout(60_000);
    await page.setViewportSize({ width, height: 812 });
    await seedCalendarMember(page);
    await switchOn(page);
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
    await expect(page.locator('body')).toHaveClass(/satinpage/);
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
// comes. Today's design is unchanged: no ghost, the message laid out as before.
for (const [state, setup] of /** @type {const} */ ([['checking', { docsDelayMs: 60_000 }], ['could not check', { failGetDocs: true }]])) {
    test(`satin: a month ${state} keeps the month's shape, with no shift in it, and its message on a card`, async ({ page }) => {
        await page.setViewportSize({ width: 393, height: 851 });
        await page.clock.setFixedTime(new Date('2026-12-11T09:00:00Z'));
        await seedCalendarMember(page);
        await switchOn(page);
        await page.addInitScript((s) => { window.__E2E = Object.assign(window.__E2E || {}, s); }, setup);
        await page.goto('/');
        await expect(page.locator('body')).toHaveClass(/satinpage/);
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

test('satin: off, the withheld month is today\'s panel — no ghost, the message laid out as before', async ({ page }) => {
    await page.setViewportSize({ width: 393, height: 851 });
    await seedCalendarMember(page);
    await page.addInitScript(() => { window.__E2E = Object.assign(window.__E2E || {}, { docsDelayMs: 60_000 }); });
    await page.goto('/');
    const panel = page.locator('.calendar-pending');
    await expect(panel).toBeVisible();
    await expect(page.locator('body')).not.toHaveClass(/satinpage/);
    await expect(panel.locator('.cp-ghost')).toBeHidden();
    expect(await panel.locator('.cp-card').evaluate(c => getComputedStyle(c).display)).toBe('contents');
    await expect(panel.locator('h2')).toHaveText('Checking this month');
});

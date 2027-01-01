// @ts-check
/**
 * calendar-travel-bar.spec.js — the Calendar's bar after the Travel button (owner, 21 Dec 2026): Team · AL · Travel ·
 * Admin · Pay, with the way back to now in the heading, as Admin's week has it, only while the screen is away from now.
 *
 * What each module decides is unit-tested (calendar-month-head.test.mjs, calendar-renderer.test.mjs, travel-sheet.test.mjs);
 * these are what only a browser can see: that the way back stands on the name's line and moves nothing, that a keyboard
 * press of it leaves focus on a control, that paper keeps the weeks it stands in for, and that the Travel sheet is
 * the drawer's list, opens new tabs and goes away when one is chosen.
 */
import { test, expect } from './fixtures.js';
import { seedCalendarMember, isTouchProject, scaleText, waitForPageAtRest } from './helpers.js';
import { NAV_TRAVEL_SITES } from '../nav-destinations.js';

const PHONE = { width: 412, height: 915 };

/** @param {import('@playwright/test').Page} page @param {{ width: number, height: number }} size */
async function openCalendar(page, size) {
    await page.setViewportSize(size);
    await page.clock.setFixedTime(new Date('2026-10-14T09:00:00Z'));
    await seedCalendarMember(page);
    await page.goto('/');
    await expect(page.locator('.calendar-day:not(.other-month)').first()).toBeVisible();
}

for (const [name, size] of /** @type {const} */ ([['a phone', PHONE], ['a computer', { width: 1366, height: 768 }]])) {
    test(`way back: on ${name}, another month's heading offers it beside the name, and nothing on the page moves`, async ({ page }) => {
        await openCalendar(page, size);
        const back = page.locator('#backToNow');
        const gridTop = () => page.evaluate(() => /** @type {Element} */ (document.querySelector('#calendarDisplay > .calendar-container:not(.carousel-panel) .calendar-grid')).getBoundingClientRect().top);
        await expect(back, 'on this month there is no way back to offer').toBeHidden();
        await expect(page.locator('.week-info-text')).toBeVisible();
        await waitForPageAtRest(page);
        const before = await gridTop();

        await page.locator('#nextMonth').click();
        await expect(back).toBeVisible();
        await expect(back, 'its words are its name, for a voice user').toHaveAccessibleName('Back to this month');
        await expect(page.locator('#calendarDisplay > .calendar-container:not(.carousel-panel) .week-info-text'), 'in the weeks\' place').toBeHidden();
        await waitForPageAtRest(page);
        expect(Math.abs(await gridTop() - before), 'it takes a line the heading already has').toBeLessThanOrEqual(1);
        const g = await page.evaluate(() => {
            const r = (/** @type {string} */ q) => /** @type {Element} */ (document.querySelector(q)).getBoundingClientRect();
            const b = r('#backToNow'), n = r('.calendar-header .fieldpick'), grid = r('.calendar-grid');
            const reach = getComputedStyle(/** @type {Element} */ (document.querySelector('#backToNow')), '::before');
            return { level: Math.abs((b.top + b.bottom) / 2 - (n.top + n.bottom) / 2), beside: b.left - n.right,
                     clear: grid.top - b.bottom, reach: b.height - parseFloat(reach.top) - parseFloat(reach.bottom) };
        });
        expect(g.level, 'on the name\'s line').toBeLessThanOrEqual(1);
        expect(g.beside, 'beside it, not on it').toBeGreaterThanOrEqual(4);
        expect(g.clear, 'and over no day').toBeGreaterThanOrEqual(0);
        expect(g.reach, 'a target a thumb can find').toBeGreaterThanOrEqual(44);

        await back.click();
        await expect(back, 'pressed, it brings the reader to now, and goes').toBeHidden();
        await expect(page.locator('.calendar-day.today')).toHaveCount(1);
    });
}

test('way back: pressed from the keyboard, focus lands on the Next arrow, not the page, in both views', async ({ page }, info) => {
    test.skip(isTouchProject(info), 'the keyboard route');
    await openCalendar(page, PHONE);
    await page.locator('#nextMonth').click();
    await page.locator('#backToNow').focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('#backToNow')).toBeHidden();
    await expect(page.locator('#nextMonth'), 'focus is never dropped to the page').toBeFocused();
    await page.locator('#teamViewBtn').click();
    await page.locator('#tvNextWeek').click();
    await page.locator('#tvBackToNow').focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('#tvBackToNow')).toBeHidden();
    await expect(page.locator('#tvNextWeek')).toBeFocused();
});

// The weeks go from the screen on another month, never from the paper: a printed month is read away from the app, where no
// day can be tapped for its week, and there is nothing to press.
test('way back: another month, printed, names its roster weeks and draws no button', async ({ page }) => {
    await openCalendar(page, PHONE);
    await page.locator('#nextMonth').click();
    await expect(page.locator('#backToNow')).toBeVisible();
    const weeks = await page.locator('#calendarDisplay > .calendar-container:not(.carousel-panel) .week-info-text').textContent();
    expect(weeks, 'premise').toMatch(/Weeks? \d/);
    await page.evaluate(() => window.dispatchEvent(new Event('beforeprint')));
    await page.emulateMedia({ media: 'print' });
    await expect(page.locator('#backToNow')).toBeHidden();
    await expect(page.getByText(weeks ?? '', { exact: false }).filter({ visible: true }).first(), 'the masthead names the weeks').toBeVisible();
});

test('travel: the bar\'s 🚆 opens the drawer\'s Travel websites, each a new tab, and a choice closes the sheet', async ({ page }) => {
    await openCalendar(page, PHONE);
    await page.locator('#travelBtn').click();
    const sheet = page.locator('#travelSheetContent');
    await expect(sheet).toBeVisible();
    await expect(page.locator('#travelSheetTitle')).toHaveText('Travel');
    await expect(page.locator('#travelSheetOffline'), 'online, no offline line').toBeHidden();
    const links = page.locator('#travelSheetList a.travel-link');
    await expect(links).toHaveCount(NAV_TRAVEL_SITES.length);
    for (const [i, site] of NAV_TRAVEL_SITES.entries()) {
        await expect(links.nth(i)).toHaveAttribute('href', site.url);
        await expect(links.nth(i)).toHaveAttribute('target', '_blank');
        await expect(links.nth(i)).toHaveAttribute('rel', 'noopener noreferrer');
        await expect(links.nth(i), 'its name says it leaves the app').toHaveAccessibleName(new RegExp(`${site.label}.*opens another website`));
    }
    // Choose one without leaving for the real site: the page's own handler still runs, the tab is not opened.
    await page.evaluate(() => document.addEventListener('click', (e) => {
        if (/** @type {Element} */ (e.target).closest('a.travel-link')) e.preventDefault();
    }));
    await links.first().click();
    await expect(page.locator('#travelSheet'), 'a choice closes the sheet, as the drawer does').not.toHaveClass(/\bopen\b/);
    await expect(page.locator('#travelBtn'), 'and focus comes home to the button').toBeFocused();
});

test('travel: offline, the sheet says these websites need a connection', async ({ page, context }) => {
    await openCalendar(page, PHONE);
    await context.setOffline(true);
    await page.locator('#travelBtn').click();
    await expect(page.locator('#travelSheetOffline')).toBeVisible();
    await expect(page.locator('#travelSheetOffline')).toHaveText(/offline/);
    await context.setOffline(false);
});

// THE LOOK (owner, 27 Dec 2026: the Travel menu "looks odd"; and an audit of the bar). Each ↗ stood at the end of its own
// name, so six arrows made a ragged second column, and the rows were loose on the sheet where the leave panel's are one card.
for (const [name, size, k] of /** @type {const} */ ([['a small phone', { width: 360, height: 740 }, 1], ['a small phone at 1.3× text', { width: 360, height: 740 }, 1.3], ['a computer', { width: 1366, height: 768 }, 1]])) {
    test(`travel: on ${name} the six websites are one white card, every ↗ in one column at its row's end`, async ({ page }) => {
        await openCalendar(page, size);
        await page.locator('#travelBtn').click();
        await expect(page.locator('#travelSheet')).toHaveClass(/visible/);
        if (k !== 1) await scaleText(page, k);
        await waitForPageAtRest(page);
        const g = await page.evaluate(() => {
            const list = /** @type {Element} */ (document.querySelector('#travelSheetList')), box = list.getBoundingClientRect(), head = /** @type {Element} */ (document.querySelector('.travel-lb-icon')).getBoundingClientRect();
            return { card: getComputedStyle(list).backgroundColor, ring: getComputedStyle(list).boxShadow, radius: getComputedStyle(list).borderTopLeftRadius, lead: Math.abs(box.left - head.left),
                     rows: [...list.querySelectorAll('.travel-link')].map(a => { const r = (/** @type {string} */ q) => /** @type {Element} */ (a.querySelector(q)).getBoundingClientRect(), out = r('.travel-out'), text = r('.travel-text'), tile = r('.travel-tile');
                         return { end: Math.round(box.right - out.right), clear: out.left - text.right, middle: Math.abs((out.top + out.bottom) / 2 - (tile.top + tile.bottom) / 2), square: Math.abs(tile.width - tile.height), tall: a.getBoundingClientRect().height, ink: getComputedStyle(/** @type {Element} */ (a.querySelector('.travel-out'))).color === getComputedStyle(/** @type {Element} */ (a.querySelector('.travel-name'))).color }; }) };
        });
        expect(g.card, 'the leave panel\'s white card').toBe('rgb(255, 255, 255)');
        expect(g.ring).toContain('inset');
        expect(g.radius).toBe('14px');
        expect(g.lead, 'its edge under the head\'s tile').toBeLessThanOrEqual(1);
        expect(new Set(g.rows.map(r => r.end)), 'one column of arrows').toEqual(new Set([13]));
        for (const r of g.rows) {
            expect(r.clear, 'clear of the words').toBeGreaterThanOrEqual(8);
            expect(r.middle, 'level with the tile').toBeLessThanOrEqual(1);
            expect(r.square).toBeLessThanOrEqual(0.5);
            expect(r.tall).toBeGreaterThanOrEqual(48);
            expect(r.ink, 'in the name\'s navy').toBe(true);
        }
    });
}

test('the bar: five square tiles and full-strength words, Month in the Calendar\'s gold, and a press lights the whole button', async ({ page }, info) => {
    await openCalendar(page, { width: 360, height: 740 });
    const look = () => page.locator('.sp-bar > button').evaluateAll(bs => bs.map(b => {
        const t = /** @type {Element} */ (b.querySelector('.btn-ico')), r = t.getBoundingClientRect();
        return { w: r.width, h: r.height, tile: getComputedStyle(t).backgroundColor, icon: getComputedStyle(t).color, ink: getComputedStyle(b).color, ground: getComputedStyle(b).backgroundColor };
    }));
    const month = await look();
    expect(month).toHaveLength(5);
    for (const b of month) { expect([b.w, b.h]).toEqual([32, 32]); expect(b.ink, 'none of the five is switched off').toBe('rgba(255, 255, 255, 0.85)'); expect(b.icon, 'an emoji takes its ink\'s transparency, so the tile\'s is solid').not.toMatch(/rgba|\//); }
    await page.locator('#teamViewBtn').click();
    await expect(page.locator('#teamViewBtn')).toHaveText(/Month/);
    await waitForPageAtRest(page);
    const gold = await page.evaluate(() => { const d = document.body.appendChild(document.createElement('i')); d.style.background = 'color-mix(in oklab, var(--accent-gold) 16%, white)'; const c = getComputedStyle(d).backgroundColor; d.remove(); return c; });
    const team = await look();
    expect(team[0].tile, 'Month leads to the Calendar, and wears its colour').toBe(gold);
    expect(month[0].tile, 'premise: Team is not gold').not.toBe(gold);
    expect(team.slice(1).map(b => b.tile), 'the other four keep theirs').toEqual(month.slice(1).map(b => b.tile));
    const at = /** @type {{ x: number, y: number, width: number, height: number }} */ (await page.locator('#alBtn').boundingBox());
    await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2);
    if (!isTouchProject(info)) await expect.poll(async () => (await look())[1].ink, 'under a mouse the word turns full white').toBe('rgb(255, 255, 255)');
    await page.mouse.down();
    await expect.poll(async () => (await look())[1].ground, 'pressed, the button lights from edge to edge').toBe('rgba(255, 255, 255, 0.16)');
    await page.mouse.move(5, 5);
    await page.mouse.up();
});

// An iPhone keeps 34px under everything for its home bar. The bar's own 8px stood on top of that, so its five sat 42px up.
for (const [name, size, bottom, own] of /** @type {const} */ ([['upright', { width: 393, height: 852 }, 34, 8], ['on its side', { width: 852, height: 393 }, 21, 4]])) {
    test(`the bar: on an iPhone ${name} its foot is the home bar's room, not that and its own`, async ({ page, browserName }) => {
        test.skip(browserName !== 'chromium', 'safe-area emulation is a Chromium DevTools call');
        await openCalendar(page, size);
        const read = () => page.evaluate(() => { const b = /** @type {Element} */ (document.querySelector('.sp-bar')); return [parseFloat(getComputedStyle(b).paddingBottom), parseFloat(getComputedStyle(document.body).paddingBottom) - b.getBoundingClientRect().height]; });
        const plain = await read();
        expect(plain[0]).toBe(own);
        const cdp = await page.context().newCDPSession(page);
        await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { bottom, bottomMax: bottom } });
        await expect.poll(async () => (await read())[0]).toBe(bottom);
        expect((await read())[1], 'and the page leaves the bar the same room').toBeCloseTo(plain[1], 0);
    });
}

// A positioned hairline paints over its own row's focus ring and thinned the ring's top edge (27 Dec 2026), in the Travel list
// and in the day and leave panels' white cards. Each row after the first has one, and gives it up while the keyboard is on it.
test('a row the keyboard is on shows its whole ring: the hairline above it stands down', async ({ page }) => {
    await openCalendar(page, PHONE);
    /** @param {string} rows */
    const lines = async rows => {
        const row = page.locator(rows).nth(1);
        const line = () => row.evaluate(e => [getComputedStyle(e, '::before').borderTopWidth, getComputedStyle(e, '::before').opacity]);
        expect(await line(), `${rows}: premise: the second row has a hairline above it`).toEqual(['1px', '1']);
        await page.keyboard.press('Tab');   // so the browser counts what follows as the keyboard's
        await row.focus();
        expect(await row.evaluate(e => e.matches(':focus-visible')), `${rows}: premise: the row wears the keyboard's ring`).toBe(true);
        expect(await line(), rows).toEqual(['1px', '0']);
        await page.keyboard.press('Escape');
    };
    await page.locator('#travelBtn').click();
    await expect(page.locator('#travelSheet')).toHaveClass(/\bopen\b/);
    await lines('#travelSheet .travel-link');
    await expect(page.locator('#travelSheet')).toBeHidden();
    await page.locator('#alBtn').click();
    await expect(page.locator('#alLightbox')).toHaveClass(/\bopen\b/);
    await lines('.al-lb-actions > :not([hidden])');
});

// AT TWICE THE TEXT THE BAR STILL HOLDS ITS FIVE, AND THE PAGE'S LAST LINE STILL CLEARS IT (27 Dec 2026). A dock a fixed 480px
// wide let Pay run 68px off its end on a short, wide window, where each word stands beside its tile; and the page kept a fixed
// 80px for a bar that had grown to 94px, so the end of the key was under it.
for (const [name, size] of /** @type {const} */ ([['a phone', { width: 360, height: 780 }], ['a short laptop', { width: 853, height: 533 }], ['the narrowest dock', { width: 600, height: 520 }], ['a tablet', { width: 820, height: 1180 }]])) {
    for (const view of /** @type {const} */ (['Month', 'Team'])) {
        test(`the bar: at 2× text on ${name}, in ${view}, every button is inside it${view === 'Month' ? ' and nothing ends under it' : ''}`, async ({ page }) => {
            await openCalendar(page, size);
            if (view === 'Team') { await page.locator('#teamViewBtn').click(); await expect(page.locator('.team-table tbody tr').first()).toBeVisible(); }
            await scaleText(page, 2);
            await waitForPageAtRest(page);
            const at = await page.evaluate(() => {
                const bar = /** @type {Element} */ (document.querySelector('.sp-bar')), b = bar.getBoundingClientRect();
                scrollTo(0, 1e6);
                const last = [...document.querySelectorAll('.legend *')].filter(e => !e.childElementCount && e.checkVisibility()).map(e => e.getBoundingClientRect().bottom);
                return { out: [...bar.querySelectorAll('button')].map(e => e.getBoundingClientRect()).filter(r => r.left < b.left || r.right > b.right).length,
                    bar: [b.left, innerWidth - b.right].every(gap => gap >= 0), clear: b.top - Math.max(...last), read: last.length };
            });
            expect(at.out, 'a button past the end of the bar').toBe(0);
            expect(at.bar, 'the bar past the edge of the window').toBe(true);
            if (view === 'Month') { expect(at.read, 'premise: the key was read').toBeGreaterThan(3); expect(at.clear, 'the key\'s last line, over the bar').toBeGreaterThan(4); }
        });
    }
}

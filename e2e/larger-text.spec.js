// @ts-check
/**
 * larger-text.spec.js — every page and guide, About, the menu and the notices at Android's largest text (2×) on a 360px phone: no word off the
 * side, cut, or printed over another (`crowdedText`, helpers.js).
 *
 * WHY IT IS ONE SURVEY (24 Dec 2026): eight such faults were live at once. Each large-text test had been written for the
 * place somebody had seen go wrong, so nothing looked at the rest. This asks every page the same question; a page or a
 * guide joins it from scripts/app-pages.mjs by itself. Each state is asked at the normal size first, so a finding is the
 * larger text's. Operations' leave dates, which need records, are asked in operations-line-move.spec.js.
 * Admin is asked on a set week, one with a pay cut-off in it, whose ✂️ was once drawn over the time beside it.
 */
import { test, expect, withInventedMember } from './fixtures.js';
import { crowdedText, isTouchProject, mountNotices, openRosterReview, scaleText, seedCalendarMember, seedMemberSession, seedSession, stubPerfReads, stubUsageReads, waitForPageSettled, atRest } from './helpers.js';
import { STATES } from './satin-states.js';
import { APP_PAGES, GUIDE_PAGES } from '../scripts/app-pages.mjs';
import { CONFIG, teamMembers } from '../roster-data.js';
import { isCutoffDate } from '../special-days.js';
import { sundayOf } from '../date-format.js';

test('premise: the set week holds a pay cut-off', () => {
    const sunday = new Date(`${sundayOf(ADMIN_WEEK)}T12:00:00`);
    expect([0, 1, 2, 3, 4, 5, 6].some(i => isCutoffDate(new Date(sunday.getFullYear(), sunday.getMonth(), sunday.getDate() + i)))).toBe(true);
});

test.beforeEach(async ({ page, browserName }, info) => {
    test.skip(!isTouchProject(info) || browserName !== 'chromium', 'Android\'s own setting: iOS Safari does not scale a page this way');
    await page.setViewportSize({ width: 360, height: 800 });
    await stubUsageReads(page);
    await stubPerfReads(page);   // App Speed's table, whose heads ran into each other, is drawn only with figures
});

/** A day in a week with a pay cut-off (the header). */
const ADMIN_WEEK = '2027-01-07';

/** Nothing crowded at the normal size, and nothing at twice it. @param {import('@playwright/test').Page} page @param {string} what @param {string} [root] */
async function readable(page, what, root) {
    await atRest(page);
    expect(await crowdedText(page, root), `premise: ${what} reads at the normal size`).toEqual([]);
    await scaleText(page, 2);
    await page.evaluate(() => window.dispatchEvent(new Event('resize')));   // a phone opens at its text size: what a page measures as it opens, it measures again
    await atRest(page);
    expect(await crowdedText(page, root), `${what} at 2× text`).toEqual([]);
    // …and nothing without words is wider than the phone either: a hidden field once was, and the whole page slid sideways.
    expect(await page.evaluate(() => document.scrollingElement?.scrollWidth), `${what} at 2× text is no wider than the phone`).toBe(360);
}
/** Every section and fold of a page, open. @param {import('@playwright/test').Page} page */
const openAll = (page) => page.evaluate(() => {
    for (const c of document.querySelectorAll('.collapse-chevron:not(.open)')) if (c.checkVisibility()) /** @type {HTMLElement} */ (c).click();
    for (const d of document.querySelectorAll('details')) d.open = true;
});

for (const p of [...APP_PAGES, ...GUIDE_PAGES]) {
    test(`larger text: ${p.file}, every section open`, async ({ page }) => {
        if (p.url === '/') await seedCalendarMember(page); else await seedSession(page, CONFIG.ADMIN_NAMES[0]);
        await page.goto(p.file === 'admin.html' ? `${p.url}?date=${ADMIN_WEEK}` : p.url);
        if (p.file === 'admin.html') await expect(page.locator(`.day-row[data-date="${ADMIN_WEEK}"]`), 'the set week is drawn').toBeVisible();
        if (p.file === 'admin.html') await page.locator('#bulkBarToggle').click();
        if (GUIDE_PAGES.some(g => g.file === p.file)) await page.evaluate(() => document.fonts.ready);
        else await waitForPageSettled(page);
        await openAll(page);
        await readable(page, p.file);
    });
}

// A page is asked above as it opens, with nothing in it: a saved day's date, and the small months' dates, were printed over each other in these (1 Jan 2027).
for (const state of ['admin-week', 'selector-year']) test(`larger text: ${state}`, async ({ page }) => {
    await STATES[state](page);
    await readable(page, state);
});

test('larger text: the Calendar\'s Team View', async ({ page }) => {
    await seedCalendarMember(page);
    await page.goto('/');
    await page.locator('#teamViewBtn').click();
    await expect(page.locator('#teamHelpBtn')).toBeVisible();
    await readable(page, 'Team View');
});

test('larger text: signing in, the roster upload\'s review, and the Links Selector beside your own', async ({ page }) => {
    await page.goto('/admin.html');
    await expect(page.locator('#loginOverlay')).toBeVisible();
    await readable(page, 'the sign-in card');
    // The name over it takes a second line at this size, and the card, which stood a fixed way down, covered it.
    expect(await page.evaluate(() => ['.app-header', '#loginCard'].map(s => Math.round(/** @type {Element} */ (document.querySelector(s)).getBoundingClientRect()[s === '#loginCard' ? 'top' : 'bottom']))).then(([foot, top]) => top - foot),
        'the card starts under the app\'s name').toBeGreaterThanOrEqual(0);
    await seedSession(page, CONFIG.ADMIN_NAMES[0]);
    await openRosterReview(page);
    await readable(page, 'the roster review');
    await page.goto('/links-selector.html?line=2&view=mine');
    await expect(page.locator('.cmp-table')).toBeVisible();
    await readable(page, 'With mine');
});

// THE WINDOWS THE PAGES SHARE (windows audit, 27 Dec 2026): six faults at once, in windows nothing had opened with larger text. What
// `crowdedText` cannot see: words under a button (About's ✕, a question's tick box), a second choice cut by its card, a list that slides
// sideways (it calls that reachable), a choice wider than its box ("December"), a squashed arrow, and a sample code broken in two.
/** @param {Element} box */
const windowFaults = (box) => {
    /** @type {string[]} */ const out = [];
    const shown = (/** @type {string} */ sel) => [...box.querySelectorAll(sel)].filter(e => e.checkVisibility() && e.clientWidth > 2);
    const buttons = shown('button'), walk = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
        const words = n.textContent?.trim(), on = n.parentElement;
        if (!words || !on?.checkVisibility() || on.closest('option') || getComputedStyle(on).pointerEvents === 'none') continue;   // About's line under Print is part of its row
        const range = document.createRange(); range.selectNodeContents(n);
        const foot = (on.closest('.dialog-words') ?? on.closest('.dialog-message'))?.getBoundingClientRect().bottom ?? Infinity;   // these scroll above their buttons
        const lines = [...range.getClientRects()].filter(r => r.top < foot);
        const under = buttons.find(b => !b.contains(n) && (x => lines.some(r => Math.min(r.right, x.right) - Math.max(r.left, x.left) > 5 && Math.min(r.bottom, x.bottom, foot) - Math.max(r.top, x.top) > 4))(b.getBoundingClientRect()));
        if (under) out.push(`"${words}" runs under ${under.getAttribute('aria-label') ?? under.textContent}`);
        if (/^[A-Z0-9]{4}-/.test(words) && lines.length > 1) out.push(`${words} is broken in two`);
    }
    for (const e of shown('*')) if (/auto|scroll/.test(getComputedStyle(e).overflowX) && e.scrollWidth > e.clientWidth + 1) out.push(`${e.id || e.className} slides sideways`);
    for (const b of shown('.dialog-other')) if (b.scrollHeight > b.clientHeight + 1 || b.getBoundingClientRect().bottom > box.getBoundingClientRect().bottom) out.push(`"${b.textContent}" is cut by the card`);
    for (const b of shown('.dialog-btn')) if (b.scrollWidth > b.clientWidth + 1 || b.getBoundingClientRect().left < box.getBoundingClientRect().left + 8) out.push(`"${b.textContent}" is wider than the card`);
    for (const e of shown('.dialog-words, .dialog-message')) if (/auto/.test(getComputedStyle(e).overflowY) && e.scrollHeight > e.clientHeight + 2 && !e.classList.contains('has-more')) out.push(`${e.className} is cut with nothing to say there is more`);
    for (const b of shown('.dp-nav-btn')) if (b.clientWidth < b.clientHeight - 1) out.push(`${b.getAttribute('aria-label')} is squashed`);
    for (const s of /** @type {HTMLSelectElement[]} */ (shown('select'))) {
        const cs = getComputedStyle(s), pen = /** @type {CanvasRenderingContext2D} */ (document.createElement('canvas').getContext('2d'));
        pen.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
        const room = s.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
        for (const o of s.options) if (pen.measureText(o.text).width > room + 1) out.push(`"${o.text}" is cut in its box`);
    }
    return out;
};
const RECORD = [{ id: 'greatCentralNotice', title: 'The Great Central Railway', section: 'Calendar', date: '15 Sep 2026', body: 'Some words about the station.' }];
for (const [what, state, root] of [['About', 'calendar-about', '#iconLightbox'], ['App Notices', 'menu-notices', '#navNoticesLightbox'],
    ['the week chooser', 'admin-week-picker', '#datePickerLightbox'], ['the month chooser', 'calendar-month-sheet', '#monthJumpOverlay'],
    ['Travel', 'calendar-travel', '#travelSheet'], ['a ? panel', 'admin-tips', '#tipsLightbox'], ['the Glossary', 'menu-glossary', '#tipsLightbox'], ['signing in with a code', 'settings-signin-code', '#loginOverlay'],
    ['a question with a tick box', 'ops-code-question', '.dialog-lb-content'], ['a question with a long list', 'pay-replace-question', '.dialog-lb-content']]) {   // the menu at 2×: nav-drawer-look.spec.js
    test(`larger text: ${what}, whole and clear of its buttons`, async ({ page }) => {
        await page.clock.setFixedTime(new Date(2026, 8, 20, 9, 0));   // inside the record's six months
        await page.addInitScript(r => localStorage.setItem('myb_app_notices', JSON.stringify(r)), RECORD);
        await STATES[state](page);
        await expect(page.locator(root)).toBeVisible();
        if (state === 'menu-notices') await expect(page.locator('.notices-item-date'), 'premise: the record is listed').toHaveText('15 September 2026');
        for (const [k, by] of [[1.3, 1.3], [2, 2 / 1.3]]) {
            await scaleText(page, by);
            await atRest(page);
            expect([...await crowdedText(page, root), ...await page.locator(root).evaluate(windowFaults)], `${what} at ${k}× text`).toEqual([]);
        }
    });
}

// Two states a page reaches only with something in it. The month that could not be checked drew its card over the
// month's own name and arrows, and cut "Try again" off its foot, so the one way on was the part a reader could not see.
test('larger text: a month that could not be checked keeps its Try again, clear of the month\'s arrows', async ({ page }) => {
    await seedCalendarMember(page);
    await page.addInitScript(() => { const w = /** @type {any} */ (window); w.__E2E = Object.assign(w.__E2E || {}, { failGetDocs: true }); });
    await page.goto('/');
    const retry = page.locator('.calendar-pending-retry');
    await expect(retry).toBeVisible();
    await readable(page, 'the month that could not be checked');
    const box = async (/** @type {string} */ sel) => /** @type {{ x: number, y: number, width: number, height: number }} */ (await page.locator(sel).boundingBox());
    const [head, card, button, sheet] = [await box('.calendar-header'), await box('.cp-card'), await box('.calendar-pending-retry'), await box('.calendar-container')];
    expect(card.y, 'the card starts under the month\'s name and arrows').toBeGreaterThanOrEqual(head.y + head.height);
    expect(button.y + button.height, 'and Try again is inside the Calendar\'s card, not cut by it').toBeLessThanOrEqual(sheet.y + sheet.height);
});

test('larger text: the Calendar of a colleague with a name as long as the roster\'s longest', async ({ page }) => {
    const name = await withInventedMember(page, { name: 'W. Exampleham-Sampleton' });
    expect(Math.max(...teamMembers.map(m => m.name.length)), 'premise: no colleague\'s name is longer').toBeLessThanOrEqual(name.length);
    await seedCalendarMember(page, name);
    await page.goto('/');
    await expect(page.locator('.sp-sub .fieldpick-face')).toHaveText(name);
    await readable(page, 'a long name');
});

test('larger text: Saved Changes with changes in it — a date never prints over its ✎ and ✕', async ({ page }) => {
    await page.clock.setFixedTime(new Date(2026, 11, 10, 9, 0));
    await seedMemberSession(page);
    await page.addInitScript(() => { const w = /** @type {any} */ (window); w.__E2E = Object.assign(w.__E2E || {}, { docs: [
        { id: 's1', memberName: 'G. Miller', date: '2026-12-26', type: 'rdw', value: '14:45-22:00', note: '' },
        { id: 's2', memberName: 'G. Miller', date: '2026-12-16', type: 'annual_leave', value: 'AL', note: '', source: 'roster_import' }] }); });
    await page.goto('/admin.html');
    await page.locator('#overridesChevron').click();
    await expect(page.locator('.override-card')).toHaveCount(2);
    await readable(page, 'Saved Changes', '#overridesCard');
    const over = await page.locator('.override-card').evaluateAll(cards => cards.flatMap(c => {
        const range = document.createRange(); range.selectNodeContents(/** @type {Element} */ (c.querySelector('.oc-date')));
        const words = [...range.getClientRects()], edit = /** @type {Element} */ (c.querySelector('.btn-edit')).getBoundingClientRect();
        return words.filter(r => r.right > edit.left + 1 && r.bottom > edit.top + 1 && r.top < edit.bottom - 1).map(r => `${c.getAttribute('data-type')}: ${Math.round(r.right)} over ${Math.round(edit.left)}`);
    }));
    expect(over, 'the date\'s words end before the ✎').toEqual([]);
});

for (const [file, url] of [['index.html', '/'], ['admin.html', '/admin.html'], ['paycalc.html', '/paycalc.html']]) {
    test(`larger text: every one-time notice of ${file}`, async ({ page }) => {
        if (url === '/') await seedCalendarMember(page); else await seedSession(page, CONFIG.ADMIN_NAMES[0]);
        await page.goto(url);
        await waitForPageSettled(page);
        await mountNotices(page, file);
        const ids = await page.locator('.notice-lb-content').evaluateAll(els => els.map(e => e.id));
        expect(ids.length, 'premise: there are notices to read').toBeGreaterThan(0);
        for (const id of ids) {
            const show = (/** @type {boolean} */ on) => page.evaluate(([i, o]) => { const lb = document.getElementById(String(i))?.closest('.lb-overlay'); lb?.classList.toggle('open', !!o); lb?.classList.toggle('visible', !!o); }, [id, on]);
            await show(true);
            if (id === ids[0]) await scaleText(page, 2);   // once: every notice is in the page
            await atRest(page);
            expect(await crowdedText(page, `#${id}`), `${id} at 2× text`).toEqual([]);
            expect(await page.locator(`#${id}`).evaluate(e => e.scrollWidth - e.clientWidth), `${id} at 2× text: past its card's side`).toBeLessThanOrEqual(1);   // cut where the card scrolls, so `crowdedText` never sees it
            await show(false);
        }
    });
}

// A DAY IS NEVER SHORTER THAN ITS WORDS (the Calendar's audit, 25 Dec 2026): a wide screen's days keep a shape, which cut the finish time.
test('calendar: on a wide screen a day grows with larger text, and cuts no time', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-10-09T09:00:00Z'));
    await seedCalendarMember(page);
    for (const [width, height] of [[1024, 768], [1280, 800]]) for (const k of [1.3, 1.5, 2]) {
        await page.setViewportSize({ width, height }); await page.goto('/');
        await expect(page.locator('.calendar-day .sf-end').first()).toBeVisible();
        await scaleText(page, k);
        const cut = await page.locator('.calendar-day:not(.other-month) .sf-end').evaluateAll(es => es.filter(e => e.getBoundingClientRect().bottom > /** @type {Element} */ (e.closest('.calendar-day')).getBoundingClientRect().bottom).length);
        expect(cut, `${width}×${height} at ${k}× text: finish times past the foot of their day`).toBe(0);
    }
});

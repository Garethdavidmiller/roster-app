// @ts-check
/**
 * e2e/links-selector.spec.js — the Links Selector (links-selector.html): the new link drawn as the Calendar draws a month.
 *
 * What only a browser can show: the page admits New CEA Link's audience and refuses everybody else; the month is the
 * Calendar's grid with the new link's days in it, blank before the link starts; the week picker, the month buttons and
 * the swipe move it; the address and this device keep the choice; and a day opens its panel. The rules themselves —
 * which line a date falls on, Christmas, a choice that names nothing — are links-selector-core.test.mjs.
 */
import { test, expect, appTab, withOtherStaff, withRosterRows } from './fixtures.js';
import { agreeStartDay, collectFatalErrors, isTouchProject, jumpToMonth, pageTimePasses, seedSession, scaleText } from './helpers.js';
import { CONFIG, teamMembers, getBaseShift } from '../roster-data.js';
import { isChristmasLeaveDay } from '../christmas-leave.js';
import { PROPOSALS, proposalDisplayName } from '../newlink-proposals.js';
import { dayOn, startDate } from '../links-selector-core.js';
import { chosenProposal, startQualifier } from '../newlink-config.js';
import { inventedRow } from '../test-fixtures/invented-members.mjs';
import { formatDayMonthYear } from '../date-format.js';
import { SELECTOR_CHOICE, SELECTOR_WELCOME_SEEN as WELCOME_KEY } from '../storage-keys.js';

/** The new link, as the page reads it (newlink-config.js → CHOSEN), its name and its address code. */
const WON = chosenProposal();
const NAME = proposalDisplayName(WON);
const CODE = WON.code;
/** A proposal that is not the new link: a link to it was most likely sent before the vote. */
const OTHER = /** @type {import('../newlink-proposals.js').Proposal} */ (PROPOSALS.find(p => p !== WON));

const ADMIN = CONFIG.ADMIN_NAMES[0];
/** A colleague on today's link, as With mine draws them: without their move onto the new one, once it is in the roster. @param {any} m @returns {any} */
const todaysLine = m => ({ ...m, rosterChanges: m.rosterChanges?.filter((/** @type {any} */ c) => c.from < startDate()) });

test.describe('links selector', () => {
    // Before the link starts, so the page opens on its first month, January 2027. Its words for an unagreed day are asked for THAT date too
    // (`startQualifier`): on the runner's own, two of these would have failed every release from 17 January 2027.
    test.beforeEach(async ({ page }) => {
        await page.clock.setFixedTime(new Date('2026-11-27T09:00:00Z'));
        // Past the first visit, whose ? panel opens by itself (tested on its own, below).
        await page.addInitScript((key) => localStorage.setItem(key, '1'), WELCOME_KEY);
    });

    test('the admin sees January 2027: blank before the 17th, the new link\'s days after it', async ({ page }) => {
        const errors = collectFatalErrors(page);
        await seedSession(page, ADMIN);
        await page.goto(`/links-selector.html?proposal=${CODE}&line=7`);
        await expect(page.locator('.month-year')).toHaveText('January 2027');
        await expect(page.locator('.week-info-text')).toHaveText('Weeks 7–9');
        await expect(page.locator('#selectorNote')).toHaveText(`${NAME}, from 17 January 2027${startQualifier(undefined, '2026-11-27')}. Not on your roster yet.`);
        // 1 to 16 January: a date and nothing else
        await expect(page.locator('.calendar-day.selector-blank')).toHaveCount(16);
        await expect(page.locator('.calendar-day.selector-blank .shift-badge')).toHaveCount(0);
        // and no month before the link draws today's ring, so the key does not name it
        await expect(page.locator('#selectorLegendToday')).toBeHidden();
        // 17 to 31 January: the new link's own days, cell for cell
        const days = page.locator('.calendar-day[role="button"]');
        await expect(days).toHaveCount(15);
        for (let d = 17; d <= 31; d++) {
            const want = /** @type {any} */ (dayOn(WON, 7, new Date(2027, 0, d)));
            await expect(days.nth(d - 17)).toHaveAttribute('data-detail-shift-value', want.shift);
            await expect(days.nth(d - 17)).toHaveAttribute('data-detail-week', `Week ${want.line}`);
        }
        expect(errors).toEqual([]);
    });

    test('the new link is named, the week picker lists all 26 lines, and a week is kept in the address and on this device', async ({ page }) => {
        await seedSession(page, ADMIN);
        await page.goto('/links-selector.html');
        await expect(page.locator('#selectorNote strong')).toHaveText(NAME);
        await expect(page.locator('#selectorControls .fieldpick')).toHaveCount(1);   // the week's picker alone: nothing else to choose
        await expect(page.locator('#selectorLine option')).toHaveCount(26);
        await expect(page.locator('#selectorLine option').first()).toHaveText('Week 1 · cover week');
        await expect(page).toHaveURL(new RegExp(`\\?proposal=${CODE}&line=1&month=2027-01$`));
        await page.locator('#selectorLine').selectOption('12');
        await expect(page).toHaveURL(new RegExp(`\\?proposal=${CODE}&line=12&month=2027-01$`));
        await expect(page.locator('.week-info-text')).toHaveText('Weeks 12–14');
        // this device keeps the week, and nothing else
        expect(JSON.parse(await page.evaluate((k) => localStorage.getItem(k) || '{}', SELECTOR_CHOICE))).toEqual({ line: 12 });
        // a fresh visit with no address of its own reopens where this device left it
        await page.goto('/links-selector.html');
        await expect(page.locator('#selectorLine')).toHaveValue('12');
    });

    test('Next, Prev and the swipe change the month; Start goes back to January 2027', async ({ page }) => {
        await seedSession(page, ADMIN);
        await page.goto(`/links-selector.html?proposal=${CODE}&line=3`);
        // the Calendar's end-of-range button: faded and aria-disabled, never `disabled`, which would drop its focus
        await expect(page.locator('#prevMonth')).toHaveAttribute('aria-disabled', 'true');
        await page.locator('#prevMonth').focus();
        await page.keyboard.press('Enter');
        await expect(page.locator('.month-year')).toHaveText('January 2027');
        await expect(page.locator('#prevMonth')).toBeFocused();
        await page.locator('#nextMonth').click();
        await expect(page.locator('.month-year')).toHaveText('February 2027');
        await expect(page).toHaveTitle(/^February 2027 — Links Selector/);
        await expect(page, 'Next did not move the address\'s month').toHaveURL(/[?&]month=2027-02$/);
        // the Calendar's swipe: a drag right to left moves on a month
        // In sight: since the move to Satin only (v29.19) the page's head and note put a phone's fold above the month's middle.
        await page.locator('#calendarDisplay').scrollIntoViewIfNeeded();
        const box = /** @type {{ x: number, y: number, width: number, height: number }} */ (await page.locator('#calendarDisplay').boundingBox());
        const y = box.y + Math.min(box.height / 2, 200);
        for (let attempt = 0; attempt < 4; attempt++) {
            await page.mouse.move(box.x + box.width - 20, y);
            await page.mouse.down();
            await page.mouse.move(box.x + 20, y, { steps: 12 });
            await page.mouse.up();
            try {
                await page.waitForFunction(() => document.querySelectorAll('.month-year').length === 1
                    && document.querySelector('.month-year')?.textContent === 'March 2027', null, { timeout: 5000 });
                break;
            } catch { /* a simulated gesture is sometimes swallowed — e2e/calendar-swipe-redraw.spec.js */ }
        }
        await expect(page.locator('.month-year')).toHaveText('March 2027');
        await expect(page, 'a swipe did not move the address\'s month').toHaveURL(/[?&]month=2027-03$/);
        await page.locator('#prevMonth').click();
        await expect(page.locator('.month-year')).toHaveText('February 2027');
        await expect(page).toHaveURL(/[?&]month=2027-02$/);
        await page.locator('#selectorStartBtn').click();
        await expect(page.locator('.month-year')).toHaveText('January 2027');
        await expect(page).toHaveURL(/[?&]month=2027-01$/);
    });

    // THE MONTH TRAVELS WITH THE ADDRESS (review, 30 Nov 2026): "Balanced v6", week 5, a side-by-side view, moved to February
    // 2027, then the address reopened — it showed January. The proposal, week and view were right, so the wrong month was easy
    // to miss, and colleagues send these links to talk about a particular run of shifts. What a wrong answer costs is the
    // wrong DAYS under the right name, so the check is the dates and shifts drawn, not only the heading.
    test('a shared address reopens on the month it was sent from: the same dates and the same shifts', async ({ page }) => {
        const errors = collectFatalErrors(page);
        await seedSession(page, ADMIN);
        await page.goto(`/links-selector.html?proposal=${CODE}&line=1`);
        // through the real sheet, as a colleague chooses: it closes with a Back of its own, which the address outlives
        await page.locator('#selectorLineTrigger').click();
        await page.locator('.picker-sheet .picker-opt[data-value="5"]').click();
        await expect(page).toHaveURL(new RegExp(`\\?proposal=${CODE}&line=5&month=2027-01$`));
        await page.locator('#selectorViewMine').click();
        await expect(page.locator('.cmp-table')).toBeVisible();
        await page.locator('#nextMonth').click();
        await expect(page.locator('.month-year')).toHaveText('February 2027');
        await expect(page).toHaveURL(new RegExp(`\\?proposal=${CODE}&line=5&view=mine&month=2027-02$`));
        /** Every date row of the table, as its date and each column's cell. @param {import('@playwright/test').Page} p */
        const drawn = (p) => p.locator('.cmp-table tbody:not(.cmp-totals) tr:not(.cmp-week):not(.cmp-before)').evaluateAll(rows =>
            rows.map(r => [r.querySelector('th')?.textContent?.trim(), ...[...r.querySelectorAll('td')].map(td => td.textContent?.trim())]));
        const sent = await drawn(page);
        expect(sent, 'premise: every day of February drawn').toHaveLength(28);
        expect(sent[0][0], 'premise: the first row is 1 February').toMatch(/\b1\b/);
        // what the new link gives on those days, from the rules themselves, so the table is checked against its source
        for (const d of [1, 7, 14, 28]) {
            const want = /** @type {any} */ (dayOn(WON, 5, new Date(2027, 1, d)));
            const text = want.shift === 'RD' ? '–' : want.shift === 'SPARE' ? '📋 Spare' : want.shift;
            expect(sent[d - 1][2], `${NAME}, ${d} February`).toContain(text);
        }
        const address = page.url();
        // a reload keeps the month…
        await page.reload();
        await expect(page.locator('.month-year')).toHaveText('February 2027');
        expect(await drawn(page)).toEqual(sent);
        // …and so does the address opened afresh in another tab, as a colleague sent it would be
        const tab = await appTab(page.context());
        await tab.goto(address);
        await expect(tab.locator('.month-year')).toHaveText('February 2027');
        await expect(tab.locator('#selectorViewMine')).toHaveAttribute('aria-pressed', 'true');
        await expect(tab.locator('#selectorLine')).toHaveValue('5');
        expect(await drawn(tab)).toEqual(sent);
        await tab.close();
        expect(errors).toEqual([]);
    });

    test('the address follows the month by every way it moves — the keys, Today, a Year month opened — and opens on it day by day', async ({ page }) => {
        await seedSession(page, ADMIN);
        await page.goto(`/links-selector.html?proposal=${CODE}&line=7&month=2027-06`);
        await expect(page.locator('.month-year')).toHaveText('June 2027');
        const want = /** @type {any} */ (dayOn(WON, 7, new Date(2027, 5, 15)));
        await expect(page.locator('.calendar-day[data-detail-day="Tuesday 15 June 2027"]')).toHaveAttribute('data-detail-shift-value', want.shift);
        await page.locator('body').press('ArrowRight');
        await expect(page.locator('.month-year')).toHaveText('July 2027');
        await expect(page).toHaveURL(/[?&]month=2027-07$/);
        await page.keyboard.press('ArrowLeft');
        await expect(page.locator('.month-year')).toHaveText('June 2027');
        await expect(page).toHaveURL(/[?&]month=2027-06$/);
        // PageDown from a focused day, the grid's own key
        await page.locator('.calendar-day[data-detail-day="Tuesday 15 June 2027"]').focus();
        await page.keyboard.press('PageDown');
        await expect(page.locator('.month-year')).toHaveText('July 2027');
        await expect(page).toHaveURL(/[?&]month=2027-07$/);
        await page.locator('body').press('Escape');
        await page.evaluate(() => /** @type {HTMLElement|null} */ (document.activeElement)?.blur());
        await page.keyboard.press('t');   // T: to today's month, which before the link starts is its first
        await expect(page.locator('.month-year')).toHaveText('January 2027');
        await expect(page).toHaveURL(/[?&]month=2027-01$/);
        // the Year view keeps the month it will return to; a reload of it is the same year
        await page.goto(`/links-selector.html?proposal=${CODE}&line=7&view=year&month=2028-03`);
        await expect(page.locator('.yr-title')).toHaveText('2028');
        await expect(page).toHaveURL(/[?&]view=year&month=2028-03$/);
        await page.locator('.yr-open[data-month="4"]').click();
        await expect(page.locator('.month-year')).toHaveText('May 2028');
        await expect(page).toHaveURL(new RegExp(`\\?proposal=${CODE}&line=7&month=2028-05$`));
    });

    test('an address with no month opens as it always has, and one the page cannot show falls back to it — said nowhere, never an error', async ({ page }) => {
        const errors = collectFatalErrors(page);
        await seedSession(page, ADMIN);
        for (const query of [`?proposal=${CODE}&line=5&view=mine`, `?proposal=${CODE}&line=5&view=mine&month=2029-01`,
            `?proposal=${CODE}&line=5&view=mine&month=2026-12`, `?proposal=${CODE}&line=5&view=mine&month=2027-13`,
            `?proposal=${CODE}&line=5&view=mine&month=February`]) {
            await page.goto(`/links-selector.html${query}`);
            // before the link starts (the suite's clock, 27 November 2026), today's month is its first: January 2027
            await expect(page.locator('.month-year'), query).toHaveText('January 2027');
            await expect(page.locator('.cmp-table'), query).toBeVisible();
            await expect(page.locator('#selectorLinkNote'), query).toBeHidden();
            // and the address is put right at once, so a link copied now names the month on screen
            await expect(page, query).toHaveURL(new RegExp(`\\?proposal=${CODE}&line=5&view=mine&month=2027-01$`));
        }
        expect(errors).toEqual([]);
    });

    test('a day opens its panel: the date, the line, the new link and the shift', async ({ page }) => {
        await seedSession(page, ADMIN);
        await page.goto(`/links-selector.html?proposal=${CODE}&line=2`);
        const mb = WON;
        const want = /** @type {any} */ (dayOn(mb, 2, new Date(2027, 0, 18)));
        await page.locator('.calendar-day[data-detail-day="Monday 18 January 2027"]').click();
        const panel = page.locator('#dayDetailLightbox');
        await expect(panel).toBeVisible();
        await expect(page.locator('#dayDetailDate')).toHaveText('Monday 18 January 2027');
        await expect(page.locator('#dayDetailWeek')).toHaveText(`Week ${want.line}`);
        await expect(page.locator('#dayDetailWho')).toHaveText(NAME);
        await expect(panel).toContainText('The new link, not on your roster yet.');
        await page.locator('#dayDetailClose').click();
        await expect(panel).toBeHidden();
    });

    // ONE DECEMBER, ITS DAY AND ITS KEY (test audit, 21 Dec 2026: two tests opened the same month on the same line).
    test('Christmas 2027: a day the proposal has you working is annual leave that is never counted, and the key names both', async ({ page }) => {
        await page.clock.setFixedTime(new Date('2027-12-01T09:00:00Z'));
        const mb = WON;
        // a start line that has Saturday 25 December 2027 as a worked day
        const line = Array.from({ length: 26 }, (_, i) => i + 1).find(l => /** @type {any} */ (dayOn(mb, l, new Date(2027, 11, 25))).christmasLeave);
        expect(line, 'some line works Christmas Day 2027').toBeGreaterThan(0);
        await seedSession(page, ADMIN);
        await page.goto(`/links-selector.html?proposal=${CODE}&line=${line}`);
        await expect(page.locator('.month-year')).toHaveText('December 2027');
        await expect(page.locator('#legend-christmas')).toBeVisible();
        await expect(page.locator('#legend-al')).toBeVisible();
        await expect(page.locator('#selectorLegendBlank')).toBeHidden();
        const xmas = page.locator('.calendar-day[data-detail-day="Saturday 25 December 2027"]');
        await expect(xmas).toHaveAttribute('data-detail-shift-value', 'AL');
        await xmas.click();
        await expect(page.locator('#dayDetailChristmas')).toContainText('Due at work on Christmas Day, so this is annual leave');
    });

    test('the keyboard is the Calendar\'s: arrows walk the days, PgDn changes month, Enter opens a day, T comes back', async ({ page }) => {
        await seedSession(page, ADMIN);
        await page.goto(`/links-selector.html?proposal=${CODE}&line=2`);
        await expect(page.locator('#selectorStartDate')).toHaveText('17 Jan');
        // ← → change the month while no day has focus
        await page.locator('.sp-page-head .sp-door-title').click();
        await page.keyboard.press('ArrowRight');
        await expect(page.locator('.month-year')).toHaveText('February 2027');
        await page.keyboard.press('ArrowLeft');
        await expect(page.locator('.month-year')).toHaveText('January 2027');
        // the grid's entry is its first day with a shift; the arrows then walk every day, blank ones included
        const entry = page.locator('.calendar-day[tabindex="0"]');
        await expect(entry).toHaveAttribute('data-detail-day', 'Sunday 17 January 2027');
        await entry.focus();
        await page.keyboard.press('ArrowLeft');
        await expect(page.locator(':focus')).toHaveAttribute('aria-label', /^Saturday 16 — before the new link starts/);
        await page.keyboard.press('Enter');
        await expect(page.locator('#dayDetailLightbox')).toBeHidden();   // a blank day opens nothing
        await page.keyboard.press('ArrowRight');
        await page.keyboard.press('Enter');
        await expect(page.locator('#dayDetailDate')).toHaveText('Sunday 17 January 2027');
        await page.keyboard.press('Escape');
        await expect(page.locator('#dayDetailLightbox')).toBeHidden();
        await page.locator('.calendar-day[tabindex="0"]').focus();
        await page.keyboard.press('PageDown');
        await expect(page.locator('.month-year')).toHaveText('February 2027');
        // the keyboard stays on the grid, as on the Calendar: the next arrow moves a day, not a month
        await expect(page.locator(':focus')).toHaveClass(/calendar-day/);
        await page.keyboard.press('ArrowRight');
        await expect(page.locator('.month-year')).toHaveText('February 2027');
        await expect(page.locator(':focus')).toHaveClass(/calendar-day/);
        await page.locator('.sp-page-head .sp-door-title').click();
        await page.keyboard.press('t');
        await expect(page.locator('.month-year')).toHaveText('January 2027');
    });

    test('a spare day in a cover week says what a cover week is', async ({ page }) => {
        await seedSession(page, ADMIN);
        // line 1 is a cover week in every proposal, so the start week is spare from Monday to Saturday
        await page.goto(`/links-selector.html?proposal=${CODE}&line=1`);
        await expect(page.locator('#selectorLine option').first()).toHaveText('Week 1 · cover week');
        await page.locator('.calendar-day[data-detail-day="Tuesday 19 January 2027"]').click();
        await expect(page.locator('#dayDetailShiftWords')).toHaveText('Spare day');
        await expect(page.locator('#selectorCoverLine')).toHaveText('A cover week: four shifts between Monday and Saturday, set nearer the time, to cover leave and absence.');
        await page.locator('#dayDetailClose').click();
        // a day that is not spare says nothing about cover
        await page.locator('.calendar-day[data-detail-day="Tuesday 26 January 2027"]').click();
        await expect(page.locator('#selectorCoverLine')).toBeHidden();
    });

    test('the key follows the month, by the Calendar\'s own rule — on a press and after a swipe', async ({ page }) => {
        await seedSession(page, ADMIN);
        // line 1: a cover week from the start, so January has spare days and blank ones
        await page.goto(`/links-selector.html?proposal=${CODE}&line=1`);
        const shown = (/** @type {string} */ id) => page.locator(`#${id}`);
        await expect(shown('selectorLegendBlank')).toBeVisible();
        await expect(shown('legend-spare')).toBeVisible();
        await expect(shown('legend-al')).toBeHidden();
        await expect(shown('legend-christmas')).toBeHidden();
        // February: no blank days, and lines 3 to 7 hold no cover week (lines 1, 6, 11, 16, 21 are the cover weeks)
        await page.locator('#nextMonth').click();
        await expect(page.locator('.month-year')).toHaveText('February 2027');
        const febSpare = Array.from({ length: 28 }, (_, i) => /** @type {any} */ (dayOn(WON, 1, new Date(2027, 1, i + 1))).shift).includes('SPARE');
        await expect(shown('selectorLegendBlank')).toBeHidden();
        await expect(shown('legend-spare')).toBeVisible({ visible: febSpare });
        // Easter Sunday 2027 is 28 March: its key shows in March only
        await page.locator('#nextMonth').click();
        await expect(shown('legend-easter')).toBeVisible();
        // a swipe back to February takes the 🐣 away, as the Calendar's swipe commit does
        // In sight first: a phone's fold is above the month's middle (the first swipe test says why).
        await page.locator('#calendarDisplay').scrollIntoViewIfNeeded();
        const box = /** @type {{ x: number, y: number, width: number, height: number }} */ (await page.locator('#calendarDisplay').boundingBox());
        const y = box.y + Math.min(box.height / 2, 200);
        for (let attempt = 0; attempt < 4; attempt++) {
            await page.mouse.move(box.x + 20, y);
            await page.mouse.down();
            await page.mouse.move(box.x + box.width - 20, y, { steps: 12 });
            await page.mouse.up();
            try {
                await page.waitForFunction(() => document.querySelectorAll('.month-year').length === 1
                    && document.querySelector('.month-year')?.textContent === 'February 2027', null, { timeout: 5000 });
                break;
            } catch { /* a simulated gesture is sometimes swallowed — e2e/calendar-swipe-redraw.spec.js */ }
        }
        await expect(page.locator('.month-year')).toHaveText('February 2027');
        await expect(shown('legend-easter')).toBeHidden();
    });

    test('open: a colleague on a normal CEA contract is admitted and offered it in the drawer', async ({ page }) => {
        // New CEA Link's audience (owner, 28 Nov 2026), not the admin alone
        const colleague = /** @type {string} */ (teamMembers.find(m => m.role === 'CEA' && !m.hidden && !m.bilingualContract && !CONFIG.ADMIN_NAMES.includes(m.name))?.name);
        await seedSession(page, colleague);
        await page.goto(`/links-selector.html?proposal=${CODE}&line=3`);
        await expect(page.locator('#selectorNotForYou')).toHaveCount(0);
        await expect(page.locator('.calendar-day[role="button"]').first()).toBeVisible();
        await page.goto('/admin.html');
        // Admin is Satin too since 2.9: a computer wears its menu as a rail, with no ☰.
        if (await page.locator('#navMenuBtn').isVisible()) await page.locator('#navMenuBtn').click();
        await expect(page.locator('a.nav-panel-pill', { hasText: 'Links Selector' })).toHaveCount(1);
    });

    // THE REFUSAL, WHOLE (test audit, 21 Dec 2026: three tests seated the same bilingual colleague on the same page, one
    // for the card's words, one for the menu and one for the way on). What a wrong answer costs: "not yet" to somebody
    // the page will never admit, or a way on to New CEA Link, which would refuse them a second time.
    test('a colleague outside its audience is told their contract keeps its own link, offered no way on, and no menu offers the page', async ({ page }) => {
        const bilingual = /** @type {string} */ (teamMembers.find(m => m.bilingualContract && !m.hidden && !CONFIG.ADMIN_NAMES.includes(m.name))?.name);
        expect(bilingual, 'premise: a colleague on a bilingual contract').toBeTruthy();
        await seedSession(page, bilingual);
        await page.goto('/links-selector.html');
        const card = page.locator('#selectorNotForYou');
        await expect(card).toBeVisible();
        await expect(card).toContainText('doesn’t apply to your contract');
        // NOTHING on the card promises the new link to somebody it never reaches (links audit, 27 Dec 2026: "until the new
        // link starts", under "yours keeps its own link").
        expect(await card.evaluate(c => getComputedStyle(/** @type {Element} */ (c.parentElement)).backgroundColor),
            'the month’s square sheet shows behind the card’s round corners').toBe('rgba(0, 0, 0, 0)');
        await expect(card).not.toContainText(/\byet\b|until|you would start/);
        await expect(card).toContainText('Your own roster carries on as it is.');
        await expect(page.locator('.calendar-day')).toHaveCount(0);
        // New CEA Link is not theirs either, so About offers no way there; and no note about an address it never read
        await expect(page.locator('#selectorNewlinkLink'), 'About offers no way to a second refusal').toHaveCount(0);
        await expect(page.locator('#selectorLinkNote')).toHaveCount(0);
        // the landmark names what it holds: the card, not a month
        await expect(page.locator('#calendarDisplay')).toHaveAttribute('aria-label', /doesn’t apply to your contract/);
        // Satin docks the drawer as a rail on a computer, with no burger: open it only where there is one.
        if (await page.locator('#navMenuBtn').isVisible()) await page.locator('#navMenuBtn').click();
        // not even as the page they are on: a gated pill is drawn only for the people its page admits (nav-destinations.js)
        await expect(page.locator('.nav-panel-pill', { hasText: 'Links Selector' })).toHaveCount(0);
        await page.goto('/admin.html');
        if (await page.locator('#navMenuBtn').isVisible()) await page.locator('#navMenuBtn').click();   // Admin's rail, as above
        await expect(page.locator('a.nav-panel-pill', { hasText: 'Settings' }), 'premise: the menu has its pages').toHaveCount(1);
        await expect(page.locator('a.nav-panel-pill', { hasText: 'Links Selector' })).toHaveCount(0);
    });

    test('a double tap on a month’s name in the Year view opens the month, not a day in it', async ({ page }) => {
        await seedSession(page, ADMIN);
        await page.goto('/links-selector.html?view=year');
        const name = page.locator('.yr-open[data-month="4"]');
        await name.scrollIntoViewIfNeeded();
        const box = /** @type {{ x: number, y: number, width: number, height: number }} */ (await name.boundingBox());
        await name.click();
        await expect(page.locator('.yr-open')).toHaveCount(0);
        // The second tap, wherever it lands in the month now there.
        await page.evaluate(({ x, y }) => { const day = document.elementFromPoint(x, y)?.closest('.calendar-day') ?? document.querySelector('.calendar-day[data-detail-day]'); /** @type {HTMLElement} */ (day).click(); }, { x: box.x + box.width / 2, y: box.y + box.height / 2 });
        await expect(page.locator('#dayDetailLightbox')).not.toHaveClass(/visible/);
        await page.waitForTimeout(600);
        await page.locator('.calendar-day[data-detail-day]').first().click();
        await expect(page.locator('#dayDetailLightbox'), 'a tap of its own opens it').toHaveClass(/visible/);
    });

    test('the admin reaches it from the drawer', async ({ page }) => {
        await seedSession(page, ADMIN);
        await page.goto('/newlink.html');
        // A computer wears the menu as a rail beside the page, with no ☰ (Satin; the page is Satin only since 2.3).
        if (await page.locator('#navMenuBtn').isVisible()) await page.locator('#navMenuBtn').click();
        await page.locator('a.nav-panel-pill', { hasText: 'Links Selector' }).click();
        await expect(page).toHaveURL(/links-selector\.html/);
        await expect(page.locator('.calendar-grid')).toBeVisible();
    });
    test('a shared link that names nothing here says so, until the next choice — and the address keeps its hash', async ({ page }) => {
        await seedSession(page, ADMIN);
        await page.goto('/links-selector.html?proposal=XX-99&line=4#top');
        const note = page.locator('#selectorLinkNote');
        await expect(note).toBeVisible();
        await expect(note).toHaveText(`The address you opened names another proposal. ${NAME} was chosen as the new link, so this shows it.`);
        // the address is put right at once, so a link copied now is the view on screen; the hash is the page's, not ours
        await expect(page).toHaveURL(new RegExp(`\\?proposal=${CODE}&line=4&month=2027-01#top$`));
        await page.locator('#selectorLine').selectOption('9');
        await expect(note).toBeHidden();
        await expect(page).toHaveURL(new RegExp(`\\?proposal=${CODE}&line=9&month=2027-01#top$`));
        // a good link says nothing, once the page has read it (the note is hidden in the markup until then)
        await page.goto(`/links-selector.html?proposal=${CODE}&line=2`);
        await expect(page.locator('#selectorLine')).toHaveValue('2');
        await expect(note).toBeHidden();
    });

    test('a Sunday shift says it is overtime; a Sunday rest day says nothing', async ({ page }) => {
        await seedSession(page, ADMIN);
        await page.goto(`/links-selector.html?proposal=${CODE}&line=2`);
        const mb = WON;
        // the premise, from the proposal itself: on line 2 the 31st is a worked Sunday and the 24th a rest day
        expect(/** @type {any} */ (dayOn(mb, 2, new Date(2027, 0, 31))).shift).toMatch(/^\d\d:\d\d-/);
        expect(/** @type {any} */ (dayOn(mb, 2, new Date(2027, 0, 24))).shift).toBe('RD');
        await page.locator('.calendar-day[data-detail-day="Sunday 31 January 2027"]').click();
        await expect(page.locator('#selectorSundayLine')).toHaveText('Sunday shifts are overtime.');
        await page.locator('#dayDetailClose').click();
        await page.locator('.calendar-day[data-detail-day="Sunday 24 January 2027"]').click();
        await expect(page.locator('#selectorSundayLine')).toBeHidden();
    });

    test('the Today key shows only in the month that draws today\'s ring', async ({ page }) => {
        // before the link starts no month draws today, so the key never names it (the first test, January 2027); once it
        // runs, today's month has the ring and the key, and the next month has neither
        await page.clock.setFixedTime(new Date('2027-03-10T09:00:00Z'));
        await seedSession(page, ADMIN);
        await page.goto('/links-selector.html');
        await expect(page.locator('.month-year')).toHaveText('March 2027');
        await expect(page.locator('.calendar-day.today')).toHaveCount(1);
        await expect(page.locator('#selectorLegendToday')).toBeVisible();
        await page.locator('#nextMonth').click();
        await expect(page.locator('.month-year')).toHaveText('April 2027');
        await expect(page.locator('#selectorLegendToday')).toBeHidden();
    });

    test('on paper it says which design and line it shows', async ({ page }) => {
        await seedSession(page, ADMIN);
        await page.goto(`/links-selector.html?proposal=${CODE}&line=5`);
        await page.emulateMedia({ media: 'print' });
        // The words the page writes for paper (#selectorPrintChoice), which are never shown themselves: the printed
        // masthead reads them (print-masthead.js → printDocument) — the design its title, the reference and week beneath.
        await expect(page.locator('#selectorPrintChoice')).toContainText(`${NAME} (${WON.ref}) · starting in week 5, from ${formatDayMonthYear(startDate())}${startQualifier(undefined, '2026-11-27')} · the new link, not on your roster yet`);
        await expect(page.locator('#selectorPrintHead')).toBeHidden();
        await expect(page.locator('.pr-mast')).toBeVisible();
        await expect(page.locator('.pr-mast .pr-title')).toHaveText(NAME);
        await expect(page.locator('.pr-mast .pr-sub')).toContainText(`${WON.ref}`);
        await expect(page.locator('.pr-mast .pr-sub')).toContainText('starting in week 5');
        await expect(page.locator('#selectorNote')).toBeHidden();
    });

    test('Next is the faded end at December 2028, and stays there', async ({ page }) => {
        await seedSession(page, ADMIN);
        await page.goto(`/links-selector.html?proposal=${CODE}&line=1`);
        for (let n = 0; n < 23; n++) await page.locator('#nextMonth').click();
        await expect(page.locator('.month-year')).toHaveText('December 2028');
        await expect(page.locator('#nextMonth')).toHaveAttribute('aria-disabled', 'true');
        // pressed anyway (Playwright waits on an aria-disabled button unless forced): a true no-op
        await page.locator('#nextMonth').click({ force: true });
        await expect(page.locator('.month-year')).toHaveText('December 2028');
        await expect(page.locator('#prevMonth')).toHaveAttribute('aria-disabled', 'false');
    });

    test('a cover week\'s Sunday, and Boxing Day due at work, each say what they are', async ({ page }) => {
        await seedSession(page, ADMIN);
        // line 1 is a cover week in every proposal: its Sunday is the start day itself
        await page.goto(`/links-selector.html?proposal=${CODE}&line=1`);
        await page.locator('.calendar-day[data-detail-day="Sunday 17 January 2027"]').click();
        await expect(page.locator('#selectorCoverLine')).toHaveText('The Sunday of a cover week. Its four shifts fall between Monday and Saturday.');
        await page.locator('#dayDetailClose').click();
        // Boxing Day 2028, on a line that has it at work — found from the proposal itself
        const mb = WON;
        let line = 0;
        for (let l = 1; l <= 26 && !line; l++) if (/** @type {any} */ (dayOn(mb, l, new Date(2028, 11, 26))).christmasLeave) line = l;
        expect(line, 'some line has Boxing Day 2028 at work').toBeGreaterThan(0);
        await page.goto(`/links-selector.html?proposal=${CODE}&line=${line}`);
        for (let n = 0; n < 23; n++) await page.locator('#nextMonth').click();
        await page.locator('.calendar-day[data-detail-day="Tuesday 26 December 2028"]').click();
        await expect(page.locator('#dayDetailChristmas')).toHaveText('Due at work on Boxing Day, so this is annual leave. It doesn’t come off the allowance.');
    });

    test('coming back to the app with a day open: closing it gives the keyboard back to that day', async ({ page }) => {
        await seedSession(page, ADMIN);
        await page.goto(`/links-selector.html?proposal=${CODE}&line=2`);
        const day = page.locator('.calendar-day[data-detail-day="Monday 25 January 2027"]');
        await day.focus();
        await page.keyboard.press('Enter');
        await expect(page.locator('#dayDetailLightbox')).toBeVisible();
        // the app is put away and brought back (an installed app is reopened, not reloaded)
        await page.evaluate(() => {
            for (const state of ['hidden', 'visible']) {
                Object.defineProperty(document, 'visibilityState', { value: state, configurable: true });
                document.dispatchEvent(new Event('visibilitychange'));
            }
        });
        await page.locator('#dayDetailClose').click();
        await expect(page.locator('#dayDetailLightbox')).toBeHidden();
        await expect(page.locator('.calendar-day[data-detail-day="Monday 25 January 2027"]')).toBeFocused();
        // and a return with no panel open keeps the focused day, not the month's first
        await page.keyboard.press('ArrowRight');
        await expect(page.locator('.calendar-day[data-detail-day="Tuesday 26 January 2027"]')).toBeFocused();
        await page.evaluate(() => {
            for (const state of ['hidden', 'visible']) {
                Object.defineProperty(document, 'visibilityState', { value: state, configurable: true });
                document.dispatchEvent(new Event('visibilitychange'));
            }
        });
        await expect(page.locator('.calendar-day[data-detail-day="Tuesday 26 January 2027"]')).toBeFocused();
    });
    test('the two pages lead to each other, each opening the other on the new link', async ({ page }) => {
        await seedSession(page, ADMIN);
        // New CEA Link → the Links Selector: under the new link's own weeks — never under the other two, which the Selector
        // does not show (18 Dec 2026)
        await page.goto('/newlink.html');
        const own = page.locator(`.nl-weeks-one[data-weeks="${WON.id}"] .nl-onward`);
        await expect(own).toContainText('See it as a calendar');
        await expect(own).toHaveAttribute('href', `./links-selector.html?proposal=${CODE}`);
        await expect(page.locator(`.nl-weeks-one[data-weeks="${OTHER.id}"] .nl-onward`)).toHaveCount(0);
        await page.goto(`/links-selector.html?proposal=${CODE}`);
        // …and back: the way out opens the new link's weeks
        const onward = page.locator('#selectorOnward');
        await expect(onward).toHaveAttribute('href', `./newlink.html?weeks=${CODE}`);
        await expect(page.locator('#selectorOnwardWords')).toHaveText('About the link');
        await expect(page.locator('.month-year'), 'the address was read').toHaveText('January 2027');
        await expect(page.locator('#selectorLinkNote')).toBeHidden();
        await onward.click();
        await expect(page).toHaveURL(new RegExp(`newlink\\.html\\?weeks=${CODE}$`));
        // New CEA Link opens on those weeks, its card open and in view
        await expect(page.locator('#nlWeeksPanel .nl-weeks-one')).toBeFocused();
        await expect(page.locator('#nlWeeksCard')).toBeInViewport();
        await expect(page.locator('#nlDifferBody'), 'the record stays folded').not.toHaveClass(/\bopen\b/);
    });

    test('a New CEA Link address that names no proposal opens the page as it always does', async ({ page }) => {
        await seedSession(page, ADMIN);
        await page.goto('/newlink.html?weeks=ZZ-99');
        await expect(page.locator('#nlWeeksPanel .nl-weeks-one')).toHaveAttribute('data-weeks', WON.id);
        await expect(page.locator('#nlDifferBody')).not.toHaveClass(/\bopen\b/);
        await expect(page.locator('#nlStatusCard')).toBeInViewport();
    });
    test('the month\'s name opens the Calendar\'s month picker, with this page\'s two years', async ({ page }) => {
        await seedSession(page, ADMIN);
        await page.goto(`/links-selector.html?proposal=${CODE}&line=3`);
        await expect(page.locator('.month-year')).toHaveText('January 2027');
        await expect(page.locator('.month-year')).toHaveAttribute('role', 'button');
        await page.locator('.month-year').click();
        await expect(page.locator('#monthJumpYear')).toHaveText('2027');
        await expect(page.locator('#monthJumpGrid [aria-pressed="true"]')).toHaveText('January');
        await expect(page.locator('#monthJumpPrev')).toHaveAttribute('aria-disabled', 'true');
        await page.keyboard.press('Escape');
        await expect(page.locator('#monthJumpOverlay')).toBeHidden();
        await jumpToMonth(page, 'July', 2028);
        await expect(page.locator('.month-year')).toHaveText('July 2028');
        await expect(page).toHaveTitle(/^July 2028 — Links Selector/);
        await expect(page, 'the month picker did not move the address\'s month').toHaveURL(/[?&]month=2028-07$/);
        // the note beside it names the proposal's weeks, as the Calendar's names the roster's
        await expect(page.locator('.week-info-text')).toHaveText(/^Weeks \d/);
        // and the keyboard opens it too, as on the Calendar
        await page.locator('.month-year').focus();
        await page.keyboard.press('Enter');
        await expect(page.locator('#monthJumpOverlay')).toBeVisible();
        await expect(page.locator('#monthJumpGrid [aria-pressed="true"]')).toBeFocused();
        await expect(page.locator('#monthJumpGrid [aria-pressed="true"]')).toHaveText('July');
        await expect(page.locator('#monthJumpNext')).toHaveAttribute('aria-disabled', 'true');
        await page.locator('#monthJumpClose').click();
        await expect(page.locator('.month-year')).toHaveText('July 2028');
    });

    // Android's largest text on a 360px phone. The hidden native week select kept its widest option's width and the key's
    // longest words would not wrap, so the page came out wider than the phone and "With mine" sat off the bar's end.
    test('under 2× text the page is no wider than a 360px phone, and every view is on the bar', async ({ page }) => {
        await page.setViewportSize({ width: 360, height: 800 });
        await seedSession(page, ADMIN);
        await page.goto(`/links-selector.html?proposal=${CODE}&line=7`);
        await expect(page.locator('#selectorLegendBlank')).toBeVisible();   // January: the key at its longest
        await scaleText(page, 2);
        expect(await page.evaluate(() => /** @type {Element} */ (document.scrollingElement).scrollWidth)).toBe(360);
        const mine = await page.locator('#selectorViewMine').boundingBox();
        expect((mine?.x ?? 999) + (mine?.width ?? 0)).toBeLessThanOrEqual(360);
        const name = await page.locator('.sp-page-head .sp-door-title').evaluate(e => { const c = getComputedStyle(e); return parseFloat(c.lineHeight) / parseFloat(c.fontSize); });
        expect(name, 'the page\'s name on two lines, one not drawn over the other').toBeGreaterThan(1);
        // The bar's words take a second line at this size and it is 118px tall: the page's foot grows with it (27 Dec 2026).
        const clear = await page.evaluate(() => {
            scrollTo(0, 1e6);
            const words = [...document.querySelectorAll('.legend *')].filter(e => !e.childElementCount && e.checkVisibility()).map(e => e.getBoundingClientRect().bottom);
            return words.length > 3 ? /** @type {Element} */ (document.querySelector('.sp-selbar')).getBoundingClientRect().top - Math.max(...words) : -999;
        });
        expect(clear, 'the key\'s last line, over the bar').toBeGreaterThan(4);
    });

    test('With mine fits a 320px phone: no column off the edge, no time broken at its dash', async ({ page }) => {
        await page.setViewportSize({ width: 320, height: 640 });
        await seedSession(page, ADMIN);
        await page.goto(`/links-selector.html?proposal=${CODE}&line=2&view=mine`);
        await page.locator('#nextMonth').click();   // February: a full month of times
        await expect(page.locator('.cmp-table')).toBeVisible();
        // A TIME IS READ BY ITS LINES OF TEXT, not its box: `.cmp-time` is a block, which reports one box however many
        // lines it holds (the audit of 15 Dec 2026). Each half is one line; on two lines the halves STACK, start over
        // end, with the dash gone — never "15:15-" on one line and "23:25" on the next.
        const fit = await page.evaluate(() => {
            const t = /** @type {HTMLElement} */ (document.querySelector('.cmp-table'));
            const lines = (/** @type {Element|null} */ e) => { if (!e) return 0; const r = document.createRange(); r.selectNodeContents(e);
                return new Set([...r.getClientRects()].filter(x => x.width > 0).map(x => Math.round(x.top))).size; };
            const times = [...document.querySelectorAll('.cmp-time')].map(e => {
                const t1 = e.querySelector('.sp-t1'), t2 = e.querySelector('.sp-t2'), dash = e.querySelector('.sp-dash');
                const stacked = !!t1 && !!t2 && Math.round(t1.getBoundingClientRect().top) !== Math.round(t2.getBoundingClientRect().top);
                return { halves: lines(t1) <= 1 && lines(t2) <= 1, stacked, dashShown: !!dash && getComputedStyle(dash).display !== 'none' };
            });
            return { page: document.documentElement.scrollWidth - document.documentElement.clientWidth,
                table: t.getBoundingClientRect().right - /** @type {HTMLElement} */ (t.parentElement).getBoundingClientRect().right,
                split: times.filter(x => !x.halves).length, brokenAtDash: times.filter(x => x.stacked && x.dashShown).length,
                stacked: times.filter(x => x.stacked).length, times: times.length };
        });
        expect(fit.page, 'the page scrolls sideways').toBeLessThanOrEqual(0);
        expect(fit.table, 'the table runs past its card').toBeLessThanOrEqual(0.5);
        expect(fit.times, 'premise: February has times to draw').toBeGreaterThan(20);
        expect(fit.split, 'half a time wrapped onto two lines').toBe(0);
        expect(fit.brokenAtDash, 'a time broken at its dash').toBe(0);
        // and every view control is on the screen
        for (const id of ['#selectorViewMonth', '#selectorViewMine', '#selectorStartBtn']) {
            const box = /** @type {any} */ (await page.locator(id).boundingBox());
            expect(box.x + box.width, `${id} off the edge`).toBeLessThanOrEqual(320);
        }
    });

    // THE CONTROLS FIT A NARROW PHONE (29 Nov 2026 polish): under a screen-width rule a phone's larger text at 412px ran
    // "With my roster" 49px off the page, and at 320px the proposal picker cut "Middle Ground" short. Since the move to Satin
    // only (v29.19) the new link's name leads the page head's line and the views are the bar along the foot of the screen.
    for (const [width, k] of /** @type {const} */ ([[320, 1], [412, 1.3]])) {
        test(`the controls fit a ${width}px phone${k > 1 ? ' with larger text' : ''}: every view on screen, the new link named whole`, async ({ page }) => {
            await page.setViewportSize({ width, height: 800 });
            await seedSession(page, ADMIN);
            await page.goto(`/links-selector.html?proposal=${CODE}&line=4`);
            await expect(page.locator('.month-year')).toHaveText('January 2027');
            if (k > 1) await scaleText(page, k);
            const fit = await page.evaluate(() => {
                const face = /** @type {HTMLElement} */ (document.querySelector('#selectorNote strong'));
                const views = [...document.querySelectorAll('#selectorBar button:not([hidden])')];
                // A WORD BROKEN, read by its own lines: the name wraps rather than overflows, so its widths always
                // agree (the audit of 15 Dec 2026) — a name over two lines is fine, "Balan / ced" is not.
                const text = /** @type {Text} */ ([...face.childNodes].find(n => n.nodeType === Node.TEXT_NODE && n.textContent?.trim()));
                let cut = 0;
                for (const m of (text?.textContent ?? '').matchAll(/\S+/g)) {
                    const r = document.createRange(); r.setStart(text, m.index); r.setEnd(text, m.index + m[0].length);
                    if (new Set([...r.getClientRects()].map(x => Math.round(x.top))).size > 1) cut++;
                }
                return { page: document.documentElement.scrollWidth - document.documentElement.clientWidth,
                    cut, name: face.textContent?.trim(),
                    right: Math.max(...views.map(b => b.getBoundingClientRect().right)),
                    // a view's words cut short in its column
                    words: views.filter(b => [...b.querySelectorAll('span:not(.btn-ico)')].some(s => s.scrollWidth > s.clientWidth + 1)).map(b => b.id),
                    edge: document.documentElement.clientWidth };
            });
            expect(fit.name, 'premise: the new link is the one named').toBe(NAME);
            expect(fit.page, 'the page scrolls sideways').toBeLessThanOrEqual(0);
            expect(fit.cut, 'a word of the new link\'s name is broken across lines').toBe(0);
            expect(fit.right, 'a view runs past the screen').toBeLessThanOrEqual(fit.edge);
            expect(fit.words, 'a view\'s word is cut short').toEqual([]);
            // …and the totals keep their date on one line: "from 17 / January" broke at 320px.
            expect(await page.locator('.sel-totals-head').textContent()).toContain('from 17\u00a0January');
        });
    }

    // THE CALENDAR COMES FIRST (owner, 22 Dec 2026). On a 375 x 667 phone the note and two rows of settings filled the first
    // screen: "January 2027" and no week of it. Three whole weeks stand above the bar now (four, until the two lines on why the
    // week matters and who to message joined the choice the same day), and a computer shows the month.
    test('the calendar comes first: whole weeks on a small phone\'s first screen, the whole month on a laptop\'s', async ({ page }) => {
        const weeksInView = () => page.evaluate(() => {
            const bar = document.getElementById('selectorBar');
            const floor = bar && getComputedStyle(bar).position === 'fixed' ? bar.getBoundingClientRect().top : innerHeight;
            return new Set([...document.querySelectorAll('.calendar-day')].map(d => d.getBoundingClientRect()).filter(r => r.bottom <= floor).map(r => Math.round(r.top))).size;
        });
        await seedSession(page, ADMIN);
        for (const [width, height, weeks] of /** @type {const} */ ([[375, 667, 3], [1366, 768, 6]])) {
            await page.setViewportSize({ width, height });
            await page.goto(`/links-selector.html?proposal=${CODE}&line=1`);
            await expect(page.locator('.month-year')).toHaveText('January 2027');
            await expect(page.locator('#selectorBar')).toBeVisible();
            await expect.poll(weeksInView, { message: `whole weeks in view at ${width} x ${height}` }).toBeGreaterThanOrEqual(weeks);
        }
    });

    // The picker says "Week 21 · cover" to stay on one line beside the way to New CEA Link; read out, and in its list, it
    // is "cover week" — and its arrow stands in the box, never pushed onto a line of its own (360px, 22 Dec 2026).
    test('the week picker keeps to one line beside the way to New CEA Link, and speaks its whole answer', async ({ page }) => {
        await page.setViewportSize({ width: 360, height: 780 });
        await seedSession(page, ADMIN);
        await page.goto(`/links-selector.html?proposal=${CODE}&line=21`);
        const picker = page.locator('#selectorLineTrigger');
        await expect(picker.locator('.fieldpick-face')).toHaveText('Week 21 · cover');
        await expect(picker).toHaveAccessibleName(/Week 21 · cover week$/);
        const row = await page.evaluate(() => { const box = document.querySelector('.sp-choice > .control-group')?.getBoundingClientRect(), way = document.getElementById('selectorOnward')?.getBoundingClientRect();
            const face = /** @type {HTMLElement} */ (document.querySelector('#selectorLineTrigger .fieldpick-face'));
            return { level: !!box && !!way && Math.abs(box.top - way.top) < 1 && box.right <= way.left, cut: face.scrollWidth > face.clientWidth + 1 }; });
        expect(row, 'one row, side by side, nothing cut').toEqual({ level: true, cut: false });
        await picker.click();
        await expect(page.locator('.picker-sheet, .lb-overlay.open').first()).toContainText('Who starts on which week is decided later, so try a few.');
        await expect(page.locator('.lb-overlay.open')).toContainText('Week 21 · cover week');
    });

    // 👤 COMPARE WITH MINE (owner, 28 Nov 2026: "Do 5 … as a button and not the default option. Clear labelling."): the
    // reader's own roster today beside the new link. What a wrong answer costs: a "today" column that is not what the
    // Calendar draws teaches a colleague a false trade-off; one that reads as a proposal, or a proposal as their roster, is
    // the confusion the whole page guards against.
    test('With mine: your roster today, as the Calendar draws it, beside the new link — labelled, and never by itself', async ({ page }) => {
        const errors = collectFatalErrors(page);
        await seedSession(page, ADMIN);
        await page.goto(`/links-selector.html?proposal=${CODE}&line=4`);
        await expect(page.locator('#selectorViewMine')).toBeVisible();
        await expect(page.locator('#selectorViewMine')).toHaveAttribute('aria-pressed', 'false');
        await page.locator('#selectorViewMine').click();
        await expect(page.locator('#selectorViewMine')).toHaveAttribute('aria-pressed', 'true');
        await expect(page).toHaveURL(/[?&]view=mine\b/);
        await expect(page.locator('#selectorNote')).toHaveText(`Your roster today, without leave or changed shifts, beside ${NAME}.`);
        // the key's dashed swatch: the table folds the days before the start into one row, drawing no roster in them
        await expect(page.locator('#selectorLegendBlank .legend-text')).toHaveText('Before the new link');
        // Two columns, labelled: yours first, in the Calendar's gold; the new link in the page's colour
        await expect(page.locator('.cmp-table thead th.cmp-col')).toHaveText(['Your roster today', NAME]);
        await expect(page.locator('.cmp-table thead th.cmp-mine')).toHaveText('Your roster today');
        await expect(page.locator('.cmp-table thead th.cmp-chosen')).toHaveCount(1);
        // February 2027, day by day: the left column is the Calendar's base day for the signed-in member
        await page.locator('#nextMonth').click();
        await expect(page.locator('.month-year')).toHaveText('February 2027');
        const me = todaysLine(teamMembers.find(m => m.name === ADMIN));
        const rows = page.locator('.cmp-table tbody:not(.cmp-totals) tr:not(.cmp-week)');
        await expect(rows).toHaveCount(28);
        const text = (/** @type {string} */ shift) => shift === 'RD' || shift === 'OFF' ? '–' : shift === 'SPARE' ? '📋 Spare' : shift === 'AL' ? '🏖️ AL' : shift;
        for (const d of [1, 5, 9, 14, 20, 27]) {
            const date = new Date(2027, 1, d);
            await expect(rows.nth(d - 1).locator('td').nth(0), `yours, ${d} February`).toContainText(text(getBaseShift(me, date)));
            await expect(rows.nth(d - 1).locator('td').nth(1), `the new link, ${d} February`).toContainText(text(/** @type {any} */ (dayOn(WON, 4, date)).shift));
        }
        // Not the default: a fresh visit opens on the month, and the stored choice names no view
        expect(JSON.parse(await page.evaluate((k) => localStorage.getItem(k) || '{}', SELECTOR_CHOICE))).toEqual({ line: 4 });
        await page.goto('/links-selector.html');
        await expect(page.locator('.calendar-grid')).toBeVisible();
        await expect(page.locator('#selectorViewMonth')).toHaveAttribute('aria-pressed', 'true');
        expect(errors).toEqual([]);
    });

    test('Christmas 2027 beside your roster: each side by its own rule — your Christmas leave from your pattern, the proposal\'s from its own', async ({ page }) => {
        await seedSession(page, ADMIN);
        await page.goto(`/links-selector.html?proposal=${CODE}&line=1&view=mine`);
        await jumpToMonth(page, 'December', 2027);
        await expect(page.locator('.month-year')).toHaveText('December 2027');
        const me = todaysLine(teamMembers.find(m => m.name === ADMIN));
        const v6 = WON;
        const row = (/** @type {number} */ d) => page.locator('.cmp-table tbody:not(.cmp-totals) tr:not(.cmp-week)').nth(d - 1);
        for (const d of [25, 27]) {
            const date = new Date(2027, 11, d);
            const mine = /** @type {any} */ (getBaseShift(me, date));
            const xmasMine = d === 25 && isChristmasLeaveDay(me, date);
            const want = xmasMine ? '🏖️ AL' : mine === 'RD' || mine === 'OFF' ? '–' : mine === 'SPARE' ? '📋 Spare' : mine;
            await expect(row(d).locator('td').nth(0)).toContainText(want);
            const theirs = /** @type {any} */ (dayOn(v6, 1, date));
            await expect(row(d).locator('td').nth(1)).toContainText(theirs.shift === 'AL' ? '🏖️ AL' : theirs.shift === 'RD' ? '–' : theirs.shift === 'SPARE' ? '📋 Spare' : theirs.shift);
        }
    });

    // 📆 YEAR (owner, 28 Nov 2026: "do exactly the same with year view"): the new link's whole year, a small month at a time.
    // What a wrong answer costs: a coloured square that is not that day's kind shows a false rhythm, and a year view that opened
    // by itself would be the default view the owner said it must not be.
    test('Year: never by itself; twelve small months, each day the new link\'s own; Next is a year; a month\'s name opens it', async ({ page }) => {
        const errors = collectFatalErrors(page);
        await seedSession(page, ADMIN);
        await page.goto(`/links-selector.html?proposal=${CODE}&line=7`);
        // the Month draws the admin's own roster in the days before the start, and its key says so
        await expect(page.locator('#selectorLegendBlank .legend-text')).toHaveText('Your roster, before the new link');
        await expect(page.locator('#selectorViewYear')).toHaveAttribute('aria-pressed', 'false');
        await expect(page.locator('.yr-months')).toHaveCount(0);
        await page.locator('#selectorViewYear').click();
        await expect(page.locator('#selectorViewYear')).toHaveAttribute('aria-pressed', 'true');
        await expect(page).toHaveURL(/[?&]view=year\b/);
        await expect(page.locator('.yr-title')).toHaveText('2027');
        await expect(page).toHaveTitle(/^2027 — Links Selector/);
        await expect(page.locator('.yr-month')).toHaveCount(12);
        await expect(page.locator('#selectorNote'), 'the Year says it is not your roster too').toContainText('Not on your roster yet.');
        // the Year's days before the start carry their date alone, so the key names no roster (the audit of 18 Dec 2026)
        await expect(page.locator('#selectorLegendBlank')).toBeVisible();
        await expect(page.locator('#selectorLegendBlank .legend-text')).toHaveText('Before the new link');
        await expect(page.locator('#prevMonth')).toHaveAttribute('aria-label', 'Previous year');
        await expect(page.locator('#prevMonth')).toHaveAttribute('aria-disabled', 'true');
        // Every day of three months: the kind of day the proposal gives, by its colour class and its spoken words
        const kind = (/** @type {string} */ s) => s === 'RD' || s === 'OFF' ? 'tv-rest' : s === 'SPARE' ? 'tv-spare' : s === 'AL' ? 'tv-al' : null;
        for (const m of [0, 6, 11]) {
            const days = page.locator('.yr-month').nth(m).locator('.yr-day');
            const n = new Date(2027, m + 1, 0).getDate();
            await expect(days).toHaveCount(n);
            for (let d = 1; d <= n; d += 3) {
                const want = /** @type {any} */ (dayOn(WON, 7, new Date(2027, m, d)));
                const cell = days.nth(d - 1);
                if (want.blank) { await expect(cell).toHaveClass(/yr-blank/); continue; }
                const k = kind(want.shift);
                await expect(cell).toHaveClass(k ? new RegExp(k) : /tv-(early|late|night)/);
                if (!k) await expect(cell).toHaveAttribute('aria-label', new RegExp(`${want.shift}`));
            }
        }
        // Next is a year; at 2028 the end is faded
        await page.locator('#nextMonth').click();
        await expect(page.locator('.yr-title')).toHaveText('2028');
        await expect(page.locator('#nextMonth')).toHaveAttribute('aria-disabled', 'true');
        // A month's name opens that month, day by day
        await page.locator('.yr-open', { hasText: 'March' }).click();
        await expect(page.locator('.month-year')).toHaveText('March 2028');
        await expect(page.locator('#selectorViewMonth')).toHaveAttribute('aria-pressed', 'true');
        await expect(page).not.toHaveURL(/view=/);
        expect(errors).toEqual([]);
    });

    test('With mine says what a cell cannot: Sunday shifts are overtime, and what a cover week is — only in a month that has them', async ({ page }) => {
        await seedSession(page, ADMIN);
        await page.goto(`/links-selector.html?proposal=${CODE}&line=5&view=mine`);
        await expect(page.locator('.cmp-foot')).toHaveText(/Sunday shifts are overtime\..*Spare is a cover week: four shifts between Monday and Saturday/);
        // A Sunday cell says so aloud too, where the eye has the note
        const sundayWorked = page.locator('.cmp-table tbody tr', { has: page.locator('th', { hasText: /^Sun/ }) }).locator('td[aria-label*="overtime"]');
        await expect(sundayWorked.first()).toBeAttached();
        // From week 2, January holds no cover week, so nothing under the table explains one.
        await page.locator('#selectorLine').selectOption('2');
        await expect(page).toHaveURL(/[?&]line=2\b/);
        await expect(page.locator('.cmp-foot')).toHaveText('Sunday shifts are overtime.');
    });

    // WHAT A MONTH ADDS UP TO (owner, 28 Nov 2026: "Do your suggestions"). What a wrong answer costs: a count that disagrees
    // with the days above it — a colleague votes on "2 weekends off" the grid does not have. So the page's own numbers are
    // checked against the page's own cells, through the real build, and the table's against each column's month.
    test('Totals: under the month, each count is the grid\'s own days; January counts from the 17th; the week chosen is named', async ({ page }) => {
        const errors = collectFatalErrors(page);
        await seedSession(page, ADMIN);
        await page.goto(`/links-selector.html?proposal=${CODE}&line=7`);
        const totals = page.locator('.sel-totals');
        await expect(totals.locator('.sel-totals-head')).toHaveText('January in total, from 17 January · starting on Week 7');
        await page.locator('#nextMonth').click();
        await expect(page.locator('.month-year')).toHaveText('February 2027');
        await expect(totals.locator('.sel-totals-head')).toHaveText('February in total · starting on Week 7');
        // Count the drawn grid, cell by cell: a Sunday shift apart from the rest.
        const cells = await page.locator('.calendar-day[role="button"]').evaluateAll(els => els.map(e => ({
            cls: e.className, sunday: (e.getAttribute('data-detail-day') ?? '').startsWith('Sunday') })));
        const worked = (/** @type {{cls: string}} */ c) => /early-shift|late-shift|night-shift/.test(c.cls);
        const want = {
            early: cells.filter(c => !c.sunday && /early-shift/.test(c.cls)).length,
            late: cells.filter(c => !c.sunday && /late-shift/.test(c.cls)).length,
            rest: cells.filter(c => /rest-day/.test(c.cls)).length,
            sunday: cells.filter(c => c.sunday && worked(c)).length,
        };
        const count = async (/** @type {string} */ key) => Number((await totals.locator(`.sel-total--${key}`).innerText()).match(/\d+/)?.[0]);
        expect(await count('early')).toBe(want.early);
        expect(await count('late')).toBe(want.late);
        expect(await count('rest')).toBe(want.rest);
        if (want.sunday) expect(await count('sunday')).toBe(want.sunday);
        else await expect(totals.locator('.sel-total--sunday')).toHaveCount(0);
        // A different week is a different month, and its totals follow.
        const before = await totals.innerText();
        await page.locator('#selectorLine').selectOption('8');
        await expect(totals.locator('.sel-totals-head')).toContainText('starting on Week 8');
        expect(await totals.innerText()).not.toBe(before);
        expect(errors).toEqual([]);
    });

    test('Totals side by side: a row per count, a number per column, the new link\'s its own month\'s; and under the Year', async ({ page }) => {
        await seedSession(page, ADMIN);
        await page.goto(`/links-selector.html?proposal=${CODE}&line=1&view=mine`);
        await page.locator('#nextMonth').click();
        const block = page.locator('tbody.cmp-totals');
        await expect(block.locator('.cmp-week')).toHaveText('February in total');
        const names = await block.locator('th.cmp-total-name').allInnerTexts();
        expect(names.map(n => n.replace(/^\P{L}+/u, '').trim()).slice(0, 2)).toEqual(['Earlies', 'Lates']);
        // The new link's numbers are what its own month says: open it, read its line, compare.
        const tableEarlies = await block.locator('tr.cmp-total--early td').allInnerTexts();
        const tab = await appTab(page.context());   // under the suite's routes, as the test's own page is
        await tab.goto(`/links-selector.html?proposal=${CODE}&line=1`);
        await tab.locator('#nextMonth').click();
        await expect(tab.locator('.month-year')).toHaveText('February 2027');
        const early = (await tab.locator('.sel-total--early').innerText()).match(/\d+/)?.[0];
        expect(tableEarlies[1], `${NAME}: the table and its month disagree`).toBe(early);
        await tab.close();
        // Beside your roster, BOTH columns count the same days — from the 17th in January — so neither has the longer month.
        await page.locator('#prevMonth').click();
        await expect(page.locator('.month-year')).toHaveText('January 2027');
        await expect(block.locator('.cmp-week')).toHaveText('January in total, from 17 January');
        for (const col of [0, 1]) {
            const days = await block.locator('tr.cmp-total-row:not(.cmp-total--weekendsOff)').evaluateAll(
                (rows, i) => rows.reduce((sum, r) => sum + Number(r.querySelectorAll('td')[i]?.textContent ?? 0), 0), col);
            expect(days, col ? 'the proposal' : 'your roster today').toBe(15);
        }
        // The Year: one line for the whole year, counted from the link's start.
        await page.locator('#selectorViewYear').click();
        await expect(page.locator('.selector-year .sel-totals-head')).toHaveText('2027 in total, from 17 January · starting on Week 1');
    });

    // THE WHOLE-PAGE REVIEW (owner, 28 Nov 2026: "bug and regression check the entire Links Selector page"). Each test is a
    // defect a reader would have met; the one-line cause is beside its fix in links-selector-app.js / -render.js.
    test('A manager is never offered "With my roster": a manager\'s row is a login, not a roster', async ({ page }) => {
        // Every manager's row is also `hidden` today, and either mark alone keeps the button away. A manager's row that
        // is NOT hidden is the one that needs its own mark, so it is the one chosen the day there is one.
        const managers = teamMembers.filter(m => m.managerOnly && CONFIG.MANAGER_NAMES.includes(m.name));
        const manager = /** @type {string} */ ((managers.find(m => !m.hidden) ?? managers[0])?.name);
        expect(manager, 'premise: a manager is on the list').toBeTruthy();
        await seedSession(page, manager);
        await page.goto(`/links-selector.html?proposal=${CODE}&line=1&view=mine`);
        await expect(page.locator('.calendar-grid')).toBeVisible();
        await expect(page.locator('#selectorViewMine')).toBeHidden();
        await expect(page.locator('#selectorViewMonth')).toHaveAttribute('aria-pressed', 'true');
        await expect(page.locator('.cmp-mine')).toHaveCount(0);
        await expect(page.locator('#selectorTipMine'), 'About offers no view that is not here').toHaveCount(0);
    });

    // The Calendar's render lets go of a finger still resting on the month it replaces, and this page's did not: the finger
    // then slid the OLD panels, so the grid stayed on one month under the next one's name (whole-app audit, 22 Dec 2026).
    test('A month pressed while a finger rests on the grid cannot be slid away from its own title', async ({ page }) => {
        await seedSession(page, ADMIN);
        await page.goto(`/links-selector.html?proposal=${CODE}&line=5&month=2027-02`);
        const box = /** @type {{ x: number, y: number, width: number, height: number }} */ (await page.locator('.calendar-grid').boundingBox());
        const x = box.x + box.width * 0.8, y = box.y + box.height / 2;
        await page.mouse.move(x, y);
        await page.mouse.down();
        await page.keyboard.press('PageDown');
        await expect(page).toHaveTitle(/^March 2027/);
        await page.mouse.move(x - 60, y, { steps: 4 });
        await page.mouse.move(x - 260, y, { steps: 6 });
        await page.mouse.up();
        await pageTimePasses(page, 700);   // longer than a swipe takes to settle
        const month = (await page.title()).split(' — ')[0];
        await expect(page.locator('#calendarDisplay .month-year')).toHaveText(month);
        await expect(page.locator('#calendarDisplay .calendar-container')).toHaveCount(1);
    });

    // New CEA Link followed the date and this page did not: from the day the link started it would still have said "not on
    // your roster yet" in five places (whole-app audit, 22 Dec 2026). Served an AGREED day: until there is one, no date
    // alone may say it (the audit of 24 Dec 2026).
    test('Once the new link has started, no word on the page says it has not', async ({ page }) => {
        await agreeStartDay(page);
        await seedSession(page, ADMIN);
        await page.clock.setFixedTime(new Date('2027-02-10T09:00:00Z'));
        await page.goto(`/links-selector.html?proposal=${CODE}&line=5&month=2027-02`);
        await expect(page.locator('#selectorNote')).toHaveText(`${NAME}, from 17 January 2027.`);
        await page.locator('.calendar-day[data-detail-day="Monday 1 February 2027"]').click();
        await expect(page.locator('#selectorDayNote')).toHaveText('The new link.');
        await page.locator('#dayDetailClose').click();
        await expect(page.locator('#selectorPrintChoice')).toContainText('starting in week 5 · the new link ·');
        for (const view of ['Year', 'Mine']) {
            await page.locator(`#selectorView${view}`).click();
            await expect(page.locator('#selectorNote')).not.toContainText(/yet|decided later/);
            await expect(page.locator('#selectorPrintChoice')).not.toContainText('yet');
        }
        await page.locator('#selectorNoteBox .btn-card-tips').click();
        await expect(page.locator('#tipsLightbox')).toContainText('The new link has started');
        await expect(page.locator('#tipsLightbox')).not.toContainText(/roster yet|decided later|until the new link starts/);
    });

    // THE MOVES GO OUT BEFORE THE START DAY (docs/NEW_LINK_START.md): a mover's Calendar drew the new link from the 17th while both pages told them it was not on
    // their roster, and that who starts on which week is decided later (1 Jan 2027).
    for (const mover of [true, false]) test(`Before the start, with the moves in the app: ${mover ? 'a mover is told from which day, and their week' : 'nobody is told their week is still to be decided'}`, async ({ page }) => {
        await agreeStartDay(page);
        const row = (/** @type {string} */ name, /** @type {string} */ moves) => `{ name: '${name}', currentWeek: 1, rosterType: 'main', role: 'CEA'${moves} }`;
        await withRosterRows(page, [row('Q. Example', ", rosterChanges: [{ from: new Date(2027, 0, 17), rosterType: 'cea2027', currentWeek: 7 }]"), row('Q. Stayexample', '')]);
        await seedSession(page, mover ? 'Q. Example' : 'Q. Stayexample');
        await page.clock.setFixedTime(new Date('2027-01-08T09:00:00Z'));
        await page.goto('/links-selector.html');
        await expect(page.locator('#selectorNote')).toHaveText(mover ? `${NAME}, on your roster from 17 January 2027. You start on week 7.` : `${NAME}, from 17 January 2027. Not on your roster yet.`);
        await expect(page.locator('#selectorLine')).toHaveValue(mover ? '7' : '1');
        await page.locator('.calendar-day[data-detail-day="Monday 18 January 2027"]').click();
        await expect(page.locator('#selectorDayNote')).toHaveText(mover ? 'The new link, on your roster from 17 January 2027.' : 'The new link, not on your roster yet.');
        await page.locator('#dayDetailClose').click();
        await expect(page.locator('#selectorPrintChoice')).toContainText(mover ? 'the new link, on your roster from then' : 'the new link, not on your roster yet');
        await page.locator('#selectorNoteBox .btn-card-tips').click();
        await expect(page.locator('#tipsLightbox')).toContainText('Not started yet');
        await expect(page.locator('#tipsLightbox')).not.toContainText(/decided later|Not on your roster yet/);
        await page.goto('/newlink.html');
        await expect(page.locator(`.nl-weeks-one[data-weeks="${WON.id}"] .nl-flag`)).toHaveText(mover ? 'The new link — on your roster from 17 January 2027' : 'The new link — not on your roster yet');
        await expect(page.locator('#nlWeeksKey')).not.toContainText('decided later');
        await expect(page.locator('#nlWeeksKey')).toContainText(mover ? 'You start on week 7.' : 'Sunday shifts are overtime');
    });

    // With mine still draws the link the colleague has just left, which is what it compares; it went on calling it
    // "Your roster today", in the column, the caption, the note and the printout. On a page LEFT OPEN across the start.
    test('A colleague moved onto the new link: With mine names the roster they left, from that day, on a page left open too', async ({ page }) => {
        await agreeStartDay(page);
        await withRosterRows(page, [`{ name: 'Q. Example', currentWeek: 1, rosterType: 'main', role: 'CEA',
            rosterChanges: [{ from: new Date(2027, 0, 17), rosterType: 'bilingual', currentWeek: 1 }] }`]);
        await seedSession(page, 'Q. Example');
        await page.clock.install({ time: new Date(2027, 0, 16, 23, 58) });
        await page.goto(`/links-selector.html?proposal=${CODE}&line=5&view=mine`);
        const col = page.locator('.cmp-table thead th.cmp-mine'), sub = page.locator('.picker-sheet');
        const gold = await page.evaluate(() => { const p = document.createElement('i'); p.style.color = 'var(--accent-gold)'; document.body.append(p); const c = getComputedStyle(p).color; p.remove(); return c; });
        const named = async (/** @type {string} */ mine, /** @type {string} */ asked) => {
            await expect(col).toHaveText(mine);
            const ring = await col.evaluate(e => getComputedStyle(e).boxShadow);
            expect(ring.includes(gold), `${mine}: gold is the colour of now (${ring})`).toBe(mine === 'Your roster today');
            await expect(page.locator('.cmp-table caption')).toHaveText(`${mine} beside ${NAME}: January 2027`);
            await expect(page.locator('#selectorNote')).toHaveText(`${mine}, without leave or changed shifts, beside ${NAME}.`);
            await expect(page.locator('#selectorPrintChoice')).toContainText(`${mine} beside ${NAME}`);
            await expect(page.locator('#selectorTipMine')).toHaveText(`With mine puts ${mine.toLowerCase()} beside the new link`);
            await page.locator('#selectorLineTrigger').click();
            await page.clock.runFor(1000);
            await expect(sub).toContainText(asked);
            await page.keyboard.press('Escape');
            await page.clock.runFor(1000);
        };
        await named('Your roster today', 'Who starts on which week is decided later, so try a few.');
        await page.clock.runFor('03:00');
        await named('Your old roster', 'Any week shows its own months.');
    });

    test('Beside your roster, the key names only what the table draws — never a spare day from before the link starts', async ({ page }) => {
        // A line whose January 2027 has spare days ONLY before the 17th, and a proposal week with none from the 17th.
        const spare = (/** @type {any} */ m) => Array.from({ length: 31 }, (_, i) => i + 1).filter(d => getBaseShift(m, new Date(2027, 0, d)) === 'SPARE');
        const me = /** @type {any} */ (Array.from({ length: CONFIG.MAIN_ROSTER_WEEKS }, (_, i) => inventedRow({ currentWeek: i + 1 }))
            .find(m => spare(m).length > 0 && spare(m).every(d => d < 17)));
        expect(me, 'premise: a line whose only spare days in January 2027 come before the 17th').toBeTruthy();
        await withRosterRows(page, [me]);
        const v6 = WON;
        expect(Array.from({ length: 15 }, (_, i) => /** @type {any} */ (dayOn(v6, 2, new Date(2027, 0, 17 + i))).shift)).not.toContain('SPARE');
        await seedSession(page, me.name);
        await page.goto(`/links-selector.html?proposal=${CODE}&line=2&view=mine`);
        await expect(page.locator('.month-year')).toHaveText('January 2027');
        await expect(page.locator('.cmp-table'), 'premise: the table is the view on screen').toBeVisible();
        await expect(page.locator('.cmp-table tbody:not(.cmp-totals) td', { hasText: 'Spare' })).toHaveCount(0);
        await expect(page.locator('#legend-spare')).toBeHidden();
        await page.setViewportSize({ width: 768, height: 1024 });   // a narrow iPad: Team View's names take what its days leave, and this is its table
        expect((await page.locator('.cmp-table thead .tv-name-col').boundingBox())?.width, 'the Day column took the two rosters\' room').toBeLessThan(150);
    });

    test('Year: no today ring on a day before the link starts; the Today key follows the year, not the month left behind', async ({ page }) => {
        await page.clock.setFixedTime(new Date('2027-01-10T09:00:00Z'));
        await seedSession(page, ADMIN);
        await page.goto(`/links-selector.html?proposal=${CODE}&line=1&view=year`);
        await expect(page.locator('.yr-title')).toHaveText('2027');
        await expect(page.locator('.yr-today')).toHaveCount(0);
        await expect(page.locator('#selectorLegendToday')).toBeHidden();
        // In March, leave the Month view on January, then open the Year: today's ring is on March, and the key says so.
        await page.clock.setFixedTime(new Date('2027-03-10T09:00:00Z'));
        await page.goto(`/links-selector.html?proposal=${CODE}&line=1`);
        await expect(page.locator('.month-year')).toHaveText('March 2027');
        await page.locator('#prevMonth').click();
        await page.locator('#prevMonth').click();
        await expect(page.locator('.month-year')).toHaveText('January 2027');
        await page.locator('#selectorViewYear').click();
        await expect(page.locator('.yr-today')).toHaveCount(1);
        await expect(page.locator('#selectorLegendToday')).toBeVisible();
    });

    test('Year: a swipe re-stamps the printed heading, and ← → keep the keyboard on the same month\'s name', async ({ page }) => {
        await seedSession(page, ADMIN);
        await page.goto(`/links-selector.html?proposal=${CODE}&line=1&view=year`);
        await expect(page.locator('#selectorPrintChoice')).toContainText('the year 2027');
        // In sight first: a phone's fold is above the month's middle (the first swipe test says why).
        await page.locator('#calendarDisplay').scrollIntoViewIfNeeded();
        const box = /** @type {{ x: number, y: number, width: number, height: number }} */ (await page.locator('#calendarDisplay').boundingBox());
        const y = box.y + Math.min(box.height / 2, 200);
        for (let attempt = 0; attempt < 4; attempt++) {
            await page.mouse.move(box.x + box.width - 20, y);
            await page.mouse.down();
            await page.mouse.move(box.x + 20, y, { steps: 12 });
            await page.mouse.up();
            try {
                await page.waitForFunction(() => document.querySelectorAll('.yr-title').length === 1
                    && document.querySelector('.yr-title')?.textContent === '2028', null, { timeout: 5000 });
                break;
            } catch { /* a simulated gesture is sometimes swallowed — e2e/calendar-swipe-redraw.spec.js */ }
        }
        await expect(page.locator('.yr-title')).toHaveText('2028');
        await expect(page.locator('#selectorPrintChoice')).toContainText('the year 2028');
        await page.locator('.yr-open[data-month="2"]').focus();
        await page.keyboard.press('ArrowLeft');
        await expect(page.locator('.yr-title')).toHaveText('2027');
        await expect(page.locator('.yr-open[data-month="2"]')).toBeFocused();
    });
});

// A FIRST VISIT (owner, 28 Nov 2026: "nothing to say what it is and how to use it"): the ? panel opens by itself, once, and
// the ? opens it again whenever it is wanted.
test.describe('links selector — the first visit', () => {
    /** A device that has never opened the page: the seeders mark the panel seen for every other spec (helpers.js), so it is
     *  cleared ONCE, behind a sentinel — cleared on every load, a reload would be a first visit again. @param {import('@playwright/test').Page} page */
    const firstVisit = (page) => page.addInitScript((key) => {
        try { if (sessionStorage.getItem('__e2e_selector_first_visit')) return; sessionStorage.setItem('__e2e_selector_first_visit', '1'); } catch { /* private mode */ }
        localStorage.removeItem(key);
    }, WELCOME_KEY);
    /** Past the moment the panel would open by itself: 1.5s after the session settles (WELCOME_DELAY_MS). "It did not open" read
     *  any sooner is true of every page, the panel's own first visit included. @param {import('@playwright/test').Page} page */
    const pastTheWelcome = (page) => pageTimePasses(page, 2500);

    test('the ? panel opens by itself on a first visit, never again, and the ? reopens it', async ({ page }) => {
        await page.clock.setFixedTime(new Date('2026-11-27T09:00:00Z'));
        await seedSession(page, ADMIN);
        await firstVisit(page);
        await page.goto('/links-selector.html');
        const panel = page.locator('#tipsLightbox');
        await expect(panel).toBeVisible();
        await expect(page.locator('#tipsLbTitle')).toHaveText('How to read the Links Selector');
        await expect(panel).toContainText('Not on your roster yet');
        await expect(panel).toContainText(`Sunday 17 January 2027${startQualifier(undefined, '2026-11-27')}`);
        expect(await page.evaluate((key) => localStorage.getItem(key), WELCOME_KEY)).toBe('1');
        await page.locator('#tipsLightboxClose').click();
        await expect(panel).toBeHidden();
        // the next visit opens on the month, not the panel
        await page.reload();
        await expect(page.locator('.calendar-grid')).toBeVisible();
        await pastTheWelcome(page);
        await expect(panel).toBeHidden();
        // and the ? beside the note opens it again
        await page.locator('#selectorNoteBox .btn-card-tips').click();
        await expect(panel).toBeVisible();
        await expect(page.locator('#tipsLbTitle')).toHaveText('How to read the Links Selector');
    });

    test('a colleague the page refuses is not shown it', async ({ page }) => {
        const colleague = /** @type {string} */ (teamMembers.find(m => m.bilingualContract && !m.hidden && !CONFIG.ADMIN_NAMES.includes(m.name))?.name);
        await seedSession(page, colleague);
        await firstVisit(page);
        await page.goto('/links-selector.html');
        await expect(page.locator('#selectorNotForYou')).toBeVisible();
        await pastTheWelcome(page);
        await expect(page.locator('#tipsLightbox')).toBeHidden();
        await expect(page.locator('#selectorNoteBox')).toHaveCount(0);
    });
});

// THE NEW LINK ALONE (owner, 6 Dec 2026: "Winner only"): its name in the page head, no Compare
// all, and a link sent before the vote — another proposal, Compare all — opens the new link and says so.
test.describe('links selector — the new link alone', () => {
    test.beforeEach(async ({ page }) => {
        await page.clock.setFixedTime(new Date('2026-12-08T09:00:00Z'));
        await page.addInitScript((key) => localStorage.setItem(key, '1'), WELCOME_KEY);
    });

    test('a link sent before the vote opens the new link, said; and every word speaks of the new link', async ({ page }) => {
        const errors = collectFatalErrors(page);
        await seedSession(page, ADMIN);
        // a link sent before the vote: another proposal, Compare all, a week and a month
        await page.goto(`/links-selector.html?proposal=${OTHER.code}&line=7&view=compare&month=2027-02`);
        await expect(page.locator('#selectorNote strong')).toHaveText(NAME);
        await expect(page.locator('#selectorViewMine')).toHaveAttribute('aria-label', 'With mine: my roster beside the new link');
        await expect(page.locator('#selectorBar .selector-view-btn')).toHaveCount(3);   // Month, Year, With mine: no Compare all
        await expect(page.locator('#selectorViewMonth')).toHaveAttribute('aria-pressed', 'true');
        await expect(page.locator('#selectorLinkNote')).toHaveText(`The address you opened names another proposal. ${NAME} was chosen as the new link, so this shows it. It shows the month, not the view the address asked for.`);
        await expect(page.locator('#selectorNote')).toContainText('Not on your roster yet.');
        await expect(page.locator('#selectorNote')).not.toContainText(/proposal/i);
        await expect(page).toHaveURL(new RegExp(`\\?proposal=${CODE}&line=7&month=2027-02$`));
        // the month is the new link's, cell for cell, from week 7
        const want = /** @type {any} */ (dayOn(WON, 7, new Date(2027, 1, 1)));
        await expect(page.locator('.calendar-day[data-detail-day="Monday 1 February 2027"]')).toHaveAttribute('data-detail-shift-value', want.shift);
        // its day panel, printout, About and ? panel all say the same
        await page.locator('.calendar-day[data-detail-day="Monday 1 February 2027"]').click();
        await expect(page.locator('#dayDetailWho')).toHaveText(NAME);
        await expect(page.locator('#selectorDayNote')).toHaveText('The new link, not on your roster yet.');
        await page.locator('#dayDetailClose').click();
        await expect(page.locator('#selectorPrintChoice')).toContainText(`${NAME} (${WON.ref}) · starting in week 7, from ${formatDayMonthYear(startDate())}${startQualifier(undefined, '2026-12-08')} · the new link, not on your roster yet`);
        await expect(page.locator('#selectorNewlinkWords')).toHaveText('Read about the new link on New CEA Link');
        await page.locator('#selectorNoteBox .btn-card-tips').click();
        const tips = page.locator('#tipsLightbox');
        await expect(tips).toContainText(`The new CEA link, ${NAME}, drawn on dates`);
        await expect(tips).not.toContainText(/Compare all|Choose a proposal/);
        await page.locator('#tipsLightboxClose').click();
        // a device that kept another proposal before the vote opens the new link too, with nothing said (it is not a link)
        await page.evaluate(([k, code]) => localStorage.setItem(k, JSON.stringify({ proposal: code, line: 4 })), [SELECTOR_CHOICE, OTHER.code]);
        await page.goto('/links-selector.html');
        await expect(page.locator('#selectorNote strong')).toHaveText(NAME);
        await expect(page).toHaveURL(new RegExp(`\\?proposal=${CODE}&line=4&month=`));
        await expect(page.locator('#selectorLinkNote')).toBeHidden();
        expect(errors).toEqual([]);
    });

    // THE YEAR'S KEY ASKS OF THE FIRST MONTH IT DRAWS (the audit of 18 Dec 2026): it asked of January, right only because the
    // provisional start is in January. Served a start on the 1st of a later month — a Sunday, 1 August 2027 — the Year draws
    // August to December, no day of them before the start, and the key must not name a day it does not draw.
    test('the Year\'s key names days before the start only where the Year draws one', async ({ page }) => {
        await page.route('**/newlink-config.js', async route => {
            const res = await route.fetch();
            const body = (await res.text()).replace(/export const START_DAY = '[^']+';/, "export const START_DAY = '2027-08-01';");
            await route.fulfill({ response: res, body, contentType: 'text/javascript' });
        });
        await seedSession(page, ADMIN);
        await page.goto(`/links-selector.html?proposal=${CODE}&line=3&view=year&month=2027-08`);
        await expect(page.locator('.yr-title')).toHaveText('2027');
        await expect(page.locator('.yr-month')).toHaveCount(5);
        await expect(page.locator('.yr-blank')).toHaveCount(0);
        await expect(page.locator('#selectorLegendBlank')).toBeHidden();
    });

    test('an Other Staff login is told the page is for the CEA roster, and offered no way to New CEA Link', async ({ page }) => {
        const name = 'Z. Visitor';
        await withOtherStaff(page, name);
        await seedSession(page, name);
        await page.goto('/links-selector.html');
        await expect(page.locator('#selectorNotForYou .role-card-title')).toHaveText('The Links Selector is for the CEA roster');
        await expect(page.locator('#selectorNotForYou')).toContainText('It shows the new rota for colleagues on a normal CEA contract.');
        await expect(page.locator('#selectorNewlinkLink')).toHaveCount(0);
        await expect(page.locator('.calendar-day')).toHaveCount(0);
    });
});

// THE AUDIT OF 15 DEC 2026
// Each test drives one finding of the line-by-line check through the real page: paper, High Contrast, the page with
// Satin failed, a refused reader's About, the keyboard on a day before the start, and the words a view change keeps.
test.describe('links selector — paper, High Contrast and the edges', () => {
    test.beforeEach(async ({ page }) => {
        await page.addInitScript((key) => localStorage.setItem(key, '1'), WELCOME_KEY);
    });

    /** A colour's chroma, by drawing it: CSS colour functions (oklab, color-mix) all reach a canvas as sRGB. */
    const chroma = async (/** @type {import('@playwright/test').Page} */ page, /** @type {string} */ colour) => page.evaluate((c) => {
        const x = /** @type {CanvasRenderingContext2D} */ (document.createElement('canvas').getContext('2d'));
        x.fillStyle = c; x.fillRect(0, 0, 1, 1);
        const [r, g, b] = x.getImageData(0, 0, 1, 1).data;
        return Math.max(r, g, b) - Math.min(r, g, b);
    }, colour);

    test('the printed Year marks today, as its key promises, and prints Christmas leave in leave\'s colour', async ({ page }) => {
        await page.clock.setFixedTime(new Date('2027-03-10T09:00:00Z'));
        await seedSession(page, ADMIN);
        await page.goto(`/links-selector.html?proposal=${CODE}&line=3&view=year&month=2027-03`);
        await expect(page.locator('.yr-day.yr-today')).toHaveCount(1);
        await page.emulateMedia({ media: 'print' });
        await expect(page.locator('#selectorLegendToday')).toBeVisible();
        const today = await page.locator('.yr-day.yr-today').evaluate(e => { const c = getComputedStyle(e); return { w: parseFloat(c.borderTopWidth), colour: c.borderTopColor }; });
        expect(today.w, 'today\'s square carries the printed gold edge').toBeGreaterThanOrEqual(1.9);
        expect(await chroma(page, today.colour), 'gold, not a grey hairline').toBeGreaterThan(80);
        // 25 December 2027 falls on a working day of week 3's line for some proposal week; whichever it is, an AL square
        // prints in leave's tint as the key does, never the neutral grey of a day with no kind.
        const al = page.locator('.yr-day.tv-al').first();
        await expect(al, 'premise: the year has a day of Christmas leave').toHaveCount(1);
        const ground = await al.evaluate(e => getComputedStyle(e).borderTopColor);
        expect(await chroma(page, ground), 'Christmas leave prints teal, as its key').toBeGreaterThan(20);
    });

    test('printed With mine marks today\'s date, as its key promises', async ({ page }) => {
        await page.clock.setFixedTime(new Date('2027-01-20T09:00:00Z'));
        await seedSession(page, ADMIN);
        await page.goto(`/links-selector.html?proposal=${CODE}&line=2&view=mine&month=2027-01`);
        await expect(page.locator('th.cmp-today')).toHaveCount(1);
        await page.emulateMedia({ media: 'print' });
        await expect(page.locator('#selectorLegendToday')).toBeVisible();
        const edge = await page.locator('th.cmp-today').evaluate(e => { const c = getComputedStyle(e); return { w: parseFloat(c.borderLeftWidth), colour: c.borderLeftColor }; });
        expect(edge.w, 'today\'s date carries a printed edge').toBeGreaterThanOrEqual(1.9);
        expect(await chroma(page, edge.colour), 'in gold').toBeGreaterThan(80);
    });

    test('on paper the reader\'s own days before the link are as quiet as on screen — never as loud as the new link\'s', async ({ page }) => {
        await page.clock.setFixedTime(new Date('2026-11-27T09:00:00Z'));
        await seedSession(page, ADMIN);
        await page.goto(`/links-selector.html?proposal=${CODE}&line=7`);
        await expect(page.locator('.selector-was-time').first(), 'premise: the admin has a roster to show before the 17th').toBeVisible();
        await page.emulateMedia({ media: 'print' });
        const sizes = await page.evaluate(() => ({
            was: parseFloat(getComputedStyle(/** @type {Element} */ (document.querySelector('.selector-was-time'))).fontSize),
            proposal: parseFloat(getComputedStyle(/** @type {Element} */ (document.querySelector('.calendar-day[role="button"] .shift-time, .calendar-day[role="button"] .day-number'))).fontSize),
        }));
        expect(sizes.was, 'the reader\'s own day prints small').toBeLessThanOrEqual(11);
        expect(sizes.was).toBeLessThan(sizes.proposal);
        await expect(page.locator('#selectorLegendBlank .legend-text'), 'and the key says what those days are').toHaveText('Your roster, before the new link');
    });

    test('in High Contrast the chosen column, your own column and today stay told apart', async ({ page }) => {
        await page.clock.setFixedTime(new Date('2027-01-20T09:00:00Z'));
        await seedSession(page, ADMIN);
        await page.goto(`/links-selector.html?proposal=${CODE}&line=2&view=mine&month=2027-01`);
        await expect(page.locator('th.cmp-mine')).toHaveCount(1);
        await page.emulateMedia({ forcedColors: 'active' });
        const marks = await page.evaluate(() => {
            const st = (/** @type {string} */ sel) => getComputedStyle(/** @type {Element} */ (document.querySelector(sel)));
            return { chosen: st('thead th.cmp-chosen').outlineStyle, mine: st('thead th.cmp-mine').outlineStyle,
                today: parseFloat(st('th.cmp-today').borderLeftWidth) };
        });
        expect(marks.chosen).toBe('solid');
        expect(marks.mine, 'your own roster dashed, so the two heads differ').toBe('dashed');
        expect(marks.today).toBeGreaterThanOrEqual(3);
        await page.getByRole('button', { name: 'Year', exact: true }).click();
        await expect(page.locator('.yr-day.yr-today')).toHaveCount(1);
        expect(await page.locator('.yr-day.yr-today').evaluate(e => getComputedStyle(e).outlineStyle)).toBe('solid');
    });

    test('at 320px the month\'s totals stay inside the sheet', async ({ page }) => {
        await page.setViewportSize({ width: 320, height: 700 });
        await page.clock.setFixedTime(new Date('2026-11-27T09:00:00Z'));
        await seedSession(page, ADMIN);
        await page.goto(`/links-selector.html?proposal=${CODE}&line=7`);
        await expect(page.locator('.sel-totals')).toBeVisible();
        const over = await page.evaluate(() => {
            const t = /** @type {Element} */ (document.querySelector('.sel-totals')).getBoundingClientRect();
            const box = /** @type {Element} */ (document.getElementById('calendarDisplay')).getBoundingClientRect();
            return Math.max(box.left - t.left, t.right - box.right);
        });
        expect(over, 'the totals run past the sheet and are clipped').toBeLessThanOrEqual(0.5);
    });

    test('back in the app, the keyboard stays on the day before the start it was on', async ({ page }) => {
        await page.clock.setFixedTime(new Date('2026-11-27T09:00:00Z'));
        await seedSession(page, ADMIN);
        await page.goto(`/links-selector.html?proposal=${CODE}&line=7`);
        const fifth = page.locator('.calendar-day.selector-blank[data-blank-day="5"]');
        await fifth.focus();
        await fifth.evaluate(el => { /** @type {HTMLElement} */ (el).dataset.before = '1'; });
        await page.evaluate(() => {
            Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
            document.dispatchEvent(new Event('visibilitychange'));
            Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
            document.dispatchEvent(new Event('visibilitychange'));
        });
        await expect(fifth, 'the month was drawn again, today with it').not.toHaveAttribute('data-before');
        await expect(fifth).toBeFocused();
    });

    test('printing from the browser stamps the time it is printed, not the last redraw\'s', async ({ page }) => {
        await page.clock.setFixedTime(new Date('2027-03-10T09:00:00Z'));
        await seedSession(page, ADMIN);
        await page.goto(`/links-selector.html?proposal=${CODE}&line=3`);
        await expect(page.locator('.pr-mast')).toBeAttached();
        await page.clock.setFixedTime(new Date('2027-03-10T09:40:00Z'));
        // Read in the same turn as the event, as the browser takes its snapshot: no frame for the masthead to catch up in.
        const printed = await page.evaluate(() => {
            window.dispatchEvent(new Event('beforeprint'));
            return document.querySelector('.pr-mast .pr-printed')?.textContent ?? '';
        });
        expect(printed).toContain('09:40');
    });

    test('Start says it goes to the month, and opening a month from the Year puts the keyboard in its grid', async ({ page }) => {
        await page.clock.setFixedTime(new Date('2027-03-10T09:00:00Z'));
        await seedSession(page, ADMIN);
        await page.goto(`/links-selector.html?proposal=${CODE}&line=3&view=year&month=2027-03`);
        await expect(page.locator('#selectorStartBtn')).toHaveAttribute('aria-label', /go to the month the new link starts$/);
        await page.locator('.yr-open[data-month="5"]').click();
        await expect(page.locator('.month-year')).toHaveText('June 2027');
        await expect(page.locator('.calendar-grid .calendar-day[tabindex="0"]')).toBeFocused();
    });

    test('a view the address asked for but cannot have is said; a change of view keeps the note, a new choice clears it', async ({ page }) => {
        await page.clock.setFixedTime(new Date('2026-11-27T09:00:00Z'));
        await seedSession(page, ADMIN);
        await page.goto(`/links-selector.html?proposal=${CODE}&line=4&view=weeks`);
        const note = page.locator('#selectorLinkNote');
        await expect(note).toHaveText('The address you opened asks for a view that isn’t here for you, so this shows the month.');
        await page.locator('#selectorViewYear').click();
        await expect(page.locator('.yr-months')).toBeVisible();
        await expect(note, 'still true, so still up').toBeVisible();
        await page.locator('#selectorLine').selectOption('9');
        await expect(note).toBeHidden();
    });

    test('With mine\'s heading names whose weeks they are: the new link\'s, not yours', async ({ page }) => {
        await page.clock.setFixedTime(new Date('2026-11-27T09:00:00Z'));
        await seedSession(page, ADMIN);
        await page.goto(`/links-selector.html?proposal=${CODE}&line=2&view=mine&month=2027-02`);
        await expect(page.locator('.week-info-text')).toHaveText(new RegExp(`^${NAME} weeks \\d`));
    });

    test('a page left open past midnight moves today with the date', async ({ page }) => {
        await page.clock.install({ time: new Date('2027-03-10T23:59:00') });
        await seedSession(page, ADMIN);
        await page.goto(`/links-selector.html?proposal=${CODE}&line=3&month=2027-03`);
        await expect(page.locator('.calendar-day.today')).toHaveAttribute('data-detail-day', /^Wednesday 10 March/);
        await page.clock.runFor(2 * 60 * 1000);
        await expect(page.locator('.calendar-day.today')).toHaveAttribute('data-detail-day', /^Thursday 11 March/);
        // …and with a day's panel open over it: never redrawn under the panel, but as soon as it has gone.
        await page.clock.fastForward('23:58:00');
        await page.locator('.calendar-day.today').click();
        await page.clock.runFor(2 * 60 * 1000);
        await expect(page.locator('.calendar-day.today'), 'not under the panel').toHaveAttribute('data-detail-day', /^Thursday 11 March/);
        await page.keyboard.press('Escape');
        await page.clock.runFor(3000);
        await expect(page.locator('.calendar-day.today')).toHaveAttribute('data-detail-day', /^Friday 12 March/);
    });

    test('on a phone the views are the bar at the foot of the screen, and a tap there changes the view', async ({ page }, info) => {
        await page.setViewportSize({ width: 375, height: 720 });
        await page.clock.setFixedTime(new Date('2026-11-27T09:00:00Z'));
        await seedSession(page, ADMIN);
        await page.goto(`/links-selector.html?proposal=${CODE}&line=3`);
        const bar = page.locator('#selectorBar');
        await expect(bar).toBeVisible();
        const box = /** @type {{ y: number, height: number }} */ (await bar.boundingBox());
        expect(box.y + box.height, 'the bar stands on the foot of the screen').toBeGreaterThan(720 - 2);
        const year = bar.locator('#selectorViewYear');
        await (isTouchProject(info) ? year.tap() : year.click());
        await expect(page.locator('.yr-months')).toBeVisible();
        await expect(page.locator('#selectorViewYear')).toHaveAttribute('aria-pressed', 'true');
    });

    // WHY THE WEEK MATTERS, AND WHO TO TELL (owner, 22 Dec 2026), straight under the choice: two lines on a phone at most,
    // above the month, and the ask gone after its last day while the reason stays.
    test('under the choice, why the week matters and who to message — until the last day for it', async ({ page }) => {
        await page.setViewportSize({ width: 375, height: 812 });
        await page.clock.setFixedTime(new Date('2026-12-22T09:00:00Z'));
        await seedSession(page, ADMIN);
        await page.goto(`/links-selector.html?proposal=${CODE}&line=3`);
        const why = page.locator('#selectorWhy');
        await expect(why).toHaveText('This sets when your shifts and weekends off fall. Prefer a week? Message Howard at Resources by Mon\u00a028\u00a0Dec.');
        await expect(page.locator('.month-year').first()).toBeVisible();
        const at = await page.evaluate(() => { const r = (/** @type {string} */ s) => /** @type {Element} */ (document.querySelector(s)).getBoundingClientRect(); const w = r('#selectorWhy');
            return { h: w.height, under: w.top - r('.sp-choice').bottom, over: r('#calendarDisplay').top - w.bottom }; });
        expect(at.h, 'two lines').toBeLessThanOrEqual(36);
        expect(at.under, 'under the choice').toBeGreaterThanOrEqual(0);
        expect(at.over, 'above the month').toBeGreaterThanOrEqual(0);
        await page.clock.setFixedTime(new Date('2026-12-29T09:00:00Z'));
        // An app left open over the last day drops the ask when it is come back to, not only when it is loaded again.
        await page.evaluate(() => { dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true })); dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })); });
        await expect(why).toHaveText('This sets when your shifts and weekends off fall.');
        await page.reload();
        await expect(why).toHaveText('This sets when your shifts and weekends off fall.');
    });
});

// The last day is London's, where the messages are read: by a phone's own clock it went at 13:00 GMT on the day itself in Sydney.
test.describe('the last day to ask for a week, read abroad', () => {
    test.use({ timezoneId: 'Australia/Sydney' });
    test('the ask stands until midnight in London', async ({ page }) => {
        await page.clock.setFixedTime(new Date('2026-12-28T23:30:00Z'));
        await seedSession(page, ADMIN);
        await page.goto(`/links-selector.html?proposal=${CODE}&line=3`);
        expect(await page.evaluate(() => new Date().getDate()), 'premise: it is the 29th on this phone').toBe(29);
        await expect(page.locator('#selectorWhy')).toContainText('Prefer a week?');
        await page.clock.setFixedTime(new Date('2026-12-29T00:30:00Z'));
        await page.reload();
        await expect(page.locator('#selectorWhy')).toHaveText('This sets when your shifts and weekends off fall.');
    });
});

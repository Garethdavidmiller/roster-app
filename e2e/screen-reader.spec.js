// @ts-check
/**
 * WHAT A SCREEN READER READS, page by page (screen-reader pass, 16 Dec 2026). axe checks that a name EXISTS; it cannot hear
 * one. These read the accessibility tree a screen reader reads (Playwright's aria snapshot, from Chromium's own tree) on
 * every page, a phone and a computer with the rail, and hold what the pass found and fixed:
 *   · a name read with stray punctuation — "Whose roster are you reading?. G. Miller" (select-sheet.js joined a question to
 *     its answer with ". "), "Read about each proposal , starting with…" (a visually-hidden span read with a gap before it);
 *   · an emoji read aloud as a word — "waving hand Estimate your take-home", "telephone receiver Call Trainseurope";
 *   · on a computer, no <h1> and no banner on any app page, and no heading at all on the Calendar: the header the rail
 *     replaces was display: none, which took them out of the tree (shared-cards.css → BESIDE THE RAIL);
 *   · the Calendar's <h1> read twice over, "About Marylebone Roster Marylebone Roster" (the About button inside it).
 * Not a substitute for a person with a screen reader: it hears the words and the outline, not the experience.
 */
import { test, expect } from './fixtures.js';
import { seedSession, seedMemberSession, isTouchProject, waitForPageSettled } from './helpers.js';
import { APP_PAGES, GUIDE_PAGES } from '../scripts/app-pages.mjs';
import { NAV_GUIDES } from '../nav-destinations.js';

/** Emoji, as a screen reader would read one aloud (the variation selector alone is silent). */
const EMOJI = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{2300}-\u{23FF}]/u;
const NAMED = /^\s*- (button|link|heading|checkbox|radio|tab|menuitem|option|switch|combobox|textbox) "((?:[^"\\]|\\.)*)"/;

/** What each page must have drawn before it is read, beyond settling (`waitForPageSettled`): the late-built words. Every
 *  other page is opened signed in and read once settled. @type {Record<string, (page: import('@playwright/test').Page) => Promise<void>>} */
const READY = {
    calendar:   page => expect(page.locator('.calendar-day').first()).toBeVisible(),
    admin:      page => expect(page.locator('.day-row').first()).toBeVisible(),
    paycalc:    page => expect(page.locator('#setupBannerTitle')).toBeVisible(),
    operations: page => expect(page.locator('#huddleUploadCard')).toBeVisible(),
    selector:   page => expect(page.locator('#selectorOnwardFrom')).toHaveText(/^— /),
};
/** A page opened at an address of its own: the Links Selector reads a proposal's line. @type {Record<string, string>} */
const AT = { selector: '/links-selector.html?proposal=MB-26-V6&line=7' };

/** Each app page from the one list of pages (scripts/app-pages.mjs), so a new page is read here without anybody adding
 *  it; Team Week View is a view of the Calendar, not a page, so it is named.
 *  @type {Array<{ name: string, id?: string, open: (page: import('@playwright/test').Page) => Promise<void> }>} */
const PAGES = [
    ...APP_PAGES.map(p => ({ name: p.file, id: p.id, open: async (/** @type {import('@playwright/test').Page} */ page) => {
        if (p.id === 'calendar') await seedMemberSession(page, 'G. Miller');
        else await seedSession(page, 'G. Miller');
        await page.goto(AT[p.id] ?? p.url);
        await waitForPageSettled(page);
        await READY[p.id]?.(page);
    } })),
    { name: 'Team Week View', open: async page => {
        await seedMemberSession(page, 'G. Miller'); await page.goto('/'); await waitForPageSettled(page);
        await page.locator('#teamViewBtn').click(); await expect(page.locator('.team-table')).toBeVisible();
    } },
];
/** Each guide, with the <h1> it is heard under: its drawer label (nav-destinations.js), the one spelling of its name. */
const GUIDES = GUIDE_PAGES.map(g => ({ name: g.file, url: g.url,
    title: /** @type {{ label: string }} */ (NAV_GUIDES.find(n => n.url === `./${g.file}`)).label }));

for (const { name, id, open, guideTitle } of [
    ...PAGES.map(p => ({ ...p, guideTitle: null })),
    ...GUIDES.map(g => ({ name: g.name, id: undefined, guideTitle: g.title,
        open: async (/** @type {import('@playwright/test').Page} */ page) => { await page.goto(g.url); await expect(page.locator('main')).toBeVisible(); } })),
]) {
    test(`a screen reader hears ${name} in plain words, under one <h1> and a banner`, async ({ page }, info) => {
        const computer = !isTouchProject(info);
        await page.setViewportSize(computer ? { width: 1366, height: 860 } : { width: 390, height: 844 });
        await open(page);
        if (computer && !guideTitle) await expect(page.locator('body'), 'premise: the rail, in the header\'s place').toHaveClass(/\bsp-rail\b/);
        const tree = (await page.locator('body').ariaSnapshot()).split('\n');
        const names = tree.map(l => l.match(NAMED)).filter(m => m !== null).map(m => ({ role: m[1], name: m[2] }));
        expect(names.length, 'premise: the page has named controls to read').toBeGreaterThan(3);
        for (const { role, name: said } of names) {
            expect(said, `${role} "${said}": no stop after a question or a colon, no space before a comma`).not.toMatch(/[?!:]\.|\s,/);
            expect(said, `${role} "${said}": an emoji is read aloud as a word`).not.toMatch(EMOJI);
        }
        expect(tree.some(l => /^\s*- banner\b/.test(l)), 'the page has its banner').toBe(true);
        const h1s = tree.filter(l => /- heading ".*" \[level=1\]/.test(l));
        expect(h1s.length, 'one <h1>').toBe(1);
        expect(tree.find(l => /- heading /.test(l)), 'and it is the first heading read').toBe(h1s[0]);
        const h1 = /** @type {RegExpMatchArray} */ (h1s[0].match(/"((?:[^"\\]|\\.)*)"/))[1];
        expect(h1, 'the <h1> names the app, or the guide, once').toBe(guideTitle ?? 'Marylebone Roster');
        // THE CALENDAR'S MONTH IS ITS SECOND HEADING (owner, 16 Dec 2026), and there is one of it: the instant copy and a
        // swipe's neighbouring months must not add their own.
        if (id === 'calendar') {
            const levels = tree.map(l => l.match(/- heading "((?:[^"\\]|\\.)*)" \[level=(\d)\]/)).filter(m => m !== null).map(m => `h${m[2]} ${m[1]}`);
            expect(levels[1], 'after the app\'s name, the month').toMatch(/^h2 [A-Z][a-z]+ \d{4}$/);
            expect(levels.filter(l => /^h2 [A-Z][a-z]+ \d{4}$/.test(l)).length, 'one month heading').toBe(1);
            expect(levels[1].slice(3), 'the month the page shows').toBe((await page.locator('#calendarDisplay .month-year').first().textContent())?.trim());
        }
        // Beside the rail the header is clipped to nothing: nothing in it may take a Tab press, with nothing to see.
        const reachable = await page.evaluate(() => [...document.querySelectorAll('.app-header, .container > .header')].flatMap(h =>
            [...h.querySelectorAll('a[href], button, input, select, textarea, [tabindex]')].filter(e => e.checkVisibility() && /** @type {HTMLElement} */ (e).tabIndex >= 0 && h.getBoundingClientRect().width <= 1)
                .map(e => e.outerHTML.slice(0, 80))));
        expect(reachable, 'nothing to Tab to in a header that is not drawn').toEqual([]);
    });
}

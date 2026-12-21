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

// THE PAYSLIP CHECK'S VERDICT IS SPOKEN ON `change`, NEVER PER KEYSTROKE (Pay evolution plan, Release 7; review 2's finding
// 4). The verdict under "Check against your payslip" is repainted on every calculate() run — every keystroke in any box —
// so as a live region it re-announced on each of them, mid-figure ("…£2,722.16 more…", "…£2,443.16 less…"). It is no
// longer one: an off-screen region speaks the verdict once the member COMMITS a figure (the box's `change`), and stays
// silent while anything else repaints it. Read off the region's own writes, which is what a screen reader is handed.
test('a screen reader hears the payslip check\'s verdict once a figure is committed, not on every keystroke', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-12-19T09:00:00Z'));   // the 18 Dec payslip is in hand
    await seedSession(page, 'G. Miller');
    await page.addInitScript(() => { localStorage.setItem('myb_pc_ns_migrated', '1'); });
    await page.goto('/paycalc.html?payday=2026-12-18');
    await expect(page.locator('#netDisplay')).toHaveText(/£\d/);
    const verdict = page.locator('#actualVerdict'), spoken = page.locator('#actualVerdictSpoken');
    await expect(page.locator('#checkActualWrap'), 'premise: the payslip is in hand').toBeVisible();
    expect(await verdict.evaluate(el => el.closest('[aria-live]')?.id ?? null), 'the verdict is not inside any live region').toBeNull();
    await expect(spoken).toHaveAttribute('aria-live', 'polite');
    await expect(spoken).toHaveAttribute('role', 'status');
    // Every state the region is left in, in order — the empty ones too, because emptying it is what lets the same words
    // be heard again; `said` is what is spoken, the non-empty ones.
    await spoken.evaluate(el => {
        /** @type {any} */ (window).__log = [];
        new MutationObserver(() => { /** @type {any} */ (window).__log.push((el.textContent ?? '').trim()); })
            .observe(el, { childList: true, subtree: true, characterData: true });
    });
    const log = () => page.evaluate(() => /** @type {string[]} */ (/** @type {any} */ (window).__log));
    const said = async () => (await log()).filter(Boolean);
    // Long enough for anything a keystroke had set speaking to have been written: the region is written a frame and a
    // task after it is asked (status-text.js → speakAfterMount), so this waits a frame and a task behind it, not a guess.
    const pastSpeech = () => page.evaluate(() => new Promise(r => requestAnimationFrame(() => setTimeout(r, 0))));

    // Four keystrokes: four verdicts painted, nothing spoken.
    const box = page.locator('#actualNetInput');
    await box.click();
    const painted = [];
    for (const key of ['2', '8', '0', '0']) {
        await box.press(key);
        painted.push(await verdict.textContent());
    }
    expect(new Set(painted).size, 'premise: each keystroke repainted the verdict').toBeGreaterThan(1);
    await pastSpeech();
    expect(await said(), 'nothing is spoken while the figure is typed').toEqual([]);

    // Leaving the box commits it: the verdict on screen is spoken, once, without its glyph read as a word.
    await box.press('Tab');
    const words = (/** @type {string} */ (await verdict.textContent())).trim();
    await expect.poll(said).toEqual([words]);
    expect(words, 'premise: a big gap, so a sentence to hear').toMatch(/^Your payslip pays £[\d,.]+ less than this estimate\./);

    // The same verdict committed again ("2800.00" for "2800"): heard again — the region empties, then fills, so a screen
    // reader is handed a change and not the words it already holds.
    await box.fill('2800.00');
    await box.press('Tab');
    await expect.poll(said).toEqual([words, words]);
    const tail = (await log()).slice(-2);
    expect(tail, 'emptied, then filled with the same words').toEqual(['', words]);
    await expect(verdict, 'premise: the very same verdict').toHaveText(words);

    // Another box's keystrokes repaint the verdict too — still silent — and its `change` speaks it again.
    await page.locator('#actualMoreBtn').click();
    const pensionBox = page.locator('#actualPensionInput');
    await pensionBox.pressSequentially('12');
    await pastSpeech();
    expect((await said()).length, 'typing in another line of the check speaks nothing').toBe(2);
    await pensionBox.press('Tab');
    await expect.poll(async () => (await said()).length).toBe(3);
    // Anything else that re-runs the calculation — an hours box — repaints the verdict and leaves the region alone.
    const before = await verdict.textContent();
    await page.locator('#rdwH').fill('4');
    await expect(verdict, 'premise: the verdict was repainted').not.toHaveText(/** @type {string} */ (before));
    await pastSpeech();
    expect((await said()).length, 'a recalculation elsewhere is not announced').toBe(3);
});

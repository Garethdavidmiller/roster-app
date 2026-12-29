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
 *   · an arrow read aloud — "Sign in right arrow" — and a table that never said what it was a table of (28 Dec 2026).
 * Not a substitute for a person with a screen reader: it hears the words and the outline, not the experience.
 */
import { test, expect } from './fixtures.js';
import { seedSession, seedMemberSession, isTouchProject, waitForPageSettled } from './helpers.js';
import { walkCheck, openCheck, YTD_18_DEC } from './paycalc-helpers.js';
import { SCREENS, showScreen } from './screens.js';

/** Emoji, as a screen reader would read one aloud (the variation selector alone is silent). */
const EMOJI = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{2300}-\u{23FF}]/u;
const NAMED = /^\s*- (button|link|heading|checkbox|radio|tab|menuitem|option|switch|combobox|textbox) "((?:[^"\\]|\\.)*)"/;

/** What a page must have drawn before it is read, beyond what says it has drawn at all (screens.js) and settling
 *  (`waitForPageSettled`): the late-built words. @type {Record<string, (page: import('@playwright/test').Page) => Promise<void>>} */
const READY = {
    paycalc:    page => expect(page.locator('#setupBannerTitle')).toBeVisible(),
    selector:   page => expect(page.locator('#selectorOnwardFrom')).toHaveText(/^— /),
};
/** A page opened at an address of its own: the Links Selector reads a proposal's line. @type {Record<string, string>} */
const AT = { selector: '/links-selector.html?proposal=MB-26-V6&line=7' };

// Every screen there is (screens.js), so a new page is read here without anybody adding it. A page is named by its file,
// and a guide is heard under its name in the drawer, the one spelling of it.
for (const screen of SCREENS) {
    const { id } = screen, name = screen.kind === 'view' ? 'Team Week View' : screen.file;
    const guideTitle = screen.kind === 'guide' ? screen.label : null;
    test(`a screen reader hears ${name} in plain words, under one <h1> and a banner`, async ({ page }, info) => {
        const computer = !isTouchProject(info);
        await page.setViewportSize(computer ? { width: 1366, height: 860 } : { width: 390, height: 844 });
        // The Calendar opens only to a member whose identity can be restored; every other page to a session.
        if (!guideTitle) await (id === 'calendar' || id === 'team' ? seedMemberSession : seedSession)(page, 'G. Miller');
        await showScreen(page, screen, AT[id]);
        if (!guideTitle) { await waitForPageSettled(page); await READY[id]?.(page); }
        if (computer && !guideTitle) await expect(page.locator('body'), 'premise: the rail, in the header\'s place').toHaveClass(/\bsp-rail\b/);
        const tree = (await page.locator('body').ariaSnapshot()).split('\n');
        const names = tree.map(l => l.match(NAMED)).filter(m => m !== null).map(m => ({ role: m[1], name: m[2] }));
        expect(names.length, 'premise: the page has named controls to read').toBeGreaterThan(3);
        for (const { role, name: said } of names) {
            expect(said, `${role} "${said}": no stop after a question or a colon, no space before a comma`).not.toMatch(/[?!:]\.|\s,/);
            expect(said, `${role} "${said}": an emoji is read aloud as a word`).not.toMatch(EMOJI);
            expect(said, `${role} "${said}": an arrow is read aloud as a word`).not.toMatch(/[←→]/);
        }
        expect(tree.some(l => /^\s*- banner\b/.test(l)), 'the page has its banner').toBe(true);
        expect(tree.filter(l => /^\s*- table(?! ")/.test(l)), 'a table says what it is a table of').toEqual([]);
        expect(tree.filter(l => l.includes('☰') && !/": ☰$/.test(l)), 'the menu\'s sign is read out as "trigram for heaven": give it its name, Menu (one inside a named control is not read)').toEqual([]);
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

// THE PAYSLIP CHECK, HEARD. It is redrawn on every calculate() run — every keystroke in any box — so it is no live region: an
// off-screen one says what an answer CHANGED, once. The questions are heard by the focus landing on them, each in a group
// named by its line and its figure; a line already answered says which way, which on screen only its mark shows.
test('a screen reader hears the payslip check: each question by its line and figure, what an answer changed once, and nothing on a keystroke', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-12-19T09:00:00Z'));   // the 18 Dec payslip is in hand
    await seedSession(page, 'G. Miller');
    await page.addInitScript(ytd => { localStorage.setItem('myb_pc_ns_migrated', '1'); for (const [k, v] of Object.entries(ytd)) localStorage.setItem(`myb_pc_gmiller_${k}`, v); }, YTD_18_DEC);
    await page.goto('/paycalc.html?payday=2026-12-18');
    await expect(page.locator('#netDisplay')).toHaveText(/£\d/);
    await page.locator('#otH').fill('6');
    const spoken = page.locator('#payCheckSay'), check = page.locator('#payCheck');
    expect(await page.locator('#payCheckBody').evaluate(el => el.closest('[aria-live]')?.id ?? null), 'the check is not inside any live region').toBeNull();
    await expect(spoken).toHaveAttribute('aria-live', 'polite');
    await spoken.evaluate(el => {
        /** @type {any} */ (window).__log = [];
        new MutationObserver(() => { /** @type {any} */ (window).__log.push((el.textContent ?? '').trim()); })
            .observe(el, { childList: true, subtree: true, characterData: true });
    });
    const said = async () => (await page.evaluate(() => /** @type {string[]} */ (/** @type {any} */ (window).__log))).filter(Boolean);
    // Long enough for anything a keystroke had set speaking to have been written (status-text.js → speakAfterMount).
    const pastSpeech = () => page.evaluate(() => new Promise(r => requestAnimationFrame(() => setTimeout(r, 0))));
    await expect(check.getByRole('button', { name: 'Toggle Check Your Payslip', expanded: false }), 'the folded card, by its name').toBeVisible();
    await openCheck(page);
    const net = await page.locator('#netDisplay').textContent();
    await expect(check.getByRole('group', { name: `Credited to Bank, ${net}. Is it the same on your payslip?` }).getByRole('button', { name: 'Same' })).toBeVisible();
    await walkCheck(page, 'DD');
    await expect(check.getByRole('button', { name: /^Credited to Bank .*different on yours$/ })).toBeVisible();
    for (let i = 0; i < 8 && await page.locator('#payCheck .pck-line--now[data-line="ot"]').count() === 0; i++) await walkCheck(page, 'S');
    await walkCheck(page, 'D');
    const box = page.locator('#payCheckIn'), unread = 'Type the hours as your payslip prints them, for example 8.25';
    await box.pressSequentially('8.25');
    await pastSpeech();
    expect(await said(), 'nothing is spoken while a figure is typed').toEqual([]);
    // A SLIP OF THE FINGER IS SAID ONCE, AS THE BOX IS LEFT. The words appear under a box the focus has gone from: seen, and until now never heard.
    await box.pressSequentially('.');
    await pastSpeech();
    expect(await said(), 'not while it is typed').toEqual([]);
    await box.press('Tab');
    await expect.poll(said).toEqual([unread]);
    await expect(box, 'and whoever comes back to the box hears why, before its hint and without its mark').toHaveAccessibleDescription(new RegExp(`^${unread.replace('.', '\\.')}( |$)`));
    await page.evaluate(() => { /** @type {HTMLElement} */ (document.getElementById('sunM')).dispatchEvent(new Event('input', { bubbles: true })); });   // the page worked out again
    await pastSpeech();
    expect(await said(), 'a pass that only draws it again says nothing more').toEqual([unread]);
    await box.fill('8.25');
    await walkCheck(page, 'theirs');
    await expect.poll(said).toEqual([unread, 'Overtime is now 8h 15m, not 6h. Is this the same on yours now?']);
    await page.locator('#rdwH').fill('4');
    await pastSpeech();
    expect((await said()).length, 'a recalculation elsewhere is not announced').toBe(2);
});

// Everything the page SAYS of its own accord, as a screen reader hears it: a line written into a live region, or a region's
// words changed. Listening starts when this is called.
/** @param {import('@playwright/test').Page} page */
const listen = page => page.evaluate(() => {
    const heard = /** @type {string[]} */ ([]); /** @type {any} */ (window).__heard = heard;
    new MutationObserver(list => {
        const said = new Set();
        for (const m of list) {
            const at = /** @type {Element|null} */ (m.target.nodeType === 1 ? m.target : m.target.parentElement)?.closest('[aria-live], [role="status"], [role="alert"]');
            if (at && at.getAttribute('aria-live') !== 'off' && at.checkVisibility() && at.textContent?.trim()) said.add(at);
        }
        // (A date range holds itself on one line with joiners that say nothing.)
        for (const at of said) heard.push(at.textContent.replace(/\u2060/g, '').replace(/\s+/g, ' ').trim());
    }).observe(document.body, { childList: true, subtree: true, characterData: true });
});
/** @param {import('@playwright/test').Page} page @returns {Promise<string[]>} */
const heard = page => page.evaluate(() => /** @type {any} */ (window).__heard.splice(0));

test('a screen reader hears which week, or which payslip, an arrow has turned to', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-07-15T09:00:00Z'));
    await seedMemberSession(page, 'G. Miller');
    await page.goto('/admin.html');
    await expect(page.locator('#weekNavLabel')).toHaveText(/^12.+18\sJul\s2026$/);
    await listen(page);
    await page.locator('#nextWeekBtn').click();
    await expect(page.locator('#weekNavLabel')).toHaveText(/^19.+25\sJul\s2026$/);
    await expect.poll(() => heard(page), 'the arrow turned the week and said nothing').toContain('Week of 19–25 Jul 2026');
    await page.locator('#prevWeekBtn').click();
    await expect.poll(() => heard(page)).toContain('Week of 12–18 Jul 2026');

    await page.goto('/paycalc.html');
    await expect(page.locator('#netPeriod')).toHaveText(/\d{4}$/);
    const was = await page.locator('#netPeriod').textContent();
    await listen(page);
    await page.locator('#prevBtn').click();
    await expect(page.locator('#netPeriod')).not.toHaveText(String(was));
    const now = String(await page.locator('#netPeriod').textContent());
    await expect.poll(() => heard(page), 'the figure was read with no word of whose payslip it is').toContain(now);
});

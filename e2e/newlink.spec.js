// @ts-check
/**
 * newlink.spec.js — the new link page (newlink.html): the guide to the new CEA link, chosen by the vote, with the other two
 * shortlisted folded away as the record, to every colleague on a normal CEA contract and the managers (open since v25.60; before that,
 * the admin's and S. Silva's preview).
 *
 * What only a browser can show: that the page REACHES its audience and turns everybody else away, that the two choices on it
 * redraw what they say they do, and that a proposal's weeks are drawn as a proposal. The words and figures themselves
 * are pinned in Node (newlink-render.test.mjs, newlink-data.test.mjs); this drives the real page through them.
 */
import { test, expect } from './fixtures.js';
import { agreeStartDay, collectFatalErrors, isTouchProject, pageTimePasses, scaleText, seedSession, signInThroughOverlay, waitForPageSettled } from './helpers.js';
import { PACK } from '../newlink-data.js';
import { CONFIG, teamMembers } from '../roster-data.js';
import { START_DAY, chosenProposal } from '../newlink-config.js';
import { PROPOSALS, proposalDisplayName } from '../newlink-proposals.js';

/** The design the vote chose, as the page reads it (newlink-config.js → CHOSEN), and one that was not chosen. */
const WON = chosenProposal();
const NAME = proposalDisplayName(WON);
const OTHER = /** @type {import('../newlink-proposals.js').Proposal} */ (PROPOSALS.find(p => p !== WON));

/**
 * Somebody on the roster who fits, found rather than named so a leaver cannot break a test, and never the admin or a named
 * previewer, who reach the page by their own lists. @param {string} what @param {(m: any) => boolean} fits @returns {string}
 */
function someone(what, fits) {
    const m = teamMembers.find(x => !x.hidden && !CONFIG.ADMIN_NAMES.includes(x.name) && !CONFIG.NEWLINK_PREVIEW.includes(x.name) && fits(x));
    if (!m) throw new Error(`the roster has no ${what}`);
    return m.name;
}

test.describe('new link', () => {
    // THE PAGE SPEAKS OF TODAY: its status turns on the start's month, so every test reads it on one day — one that needs
    // another day sets its own, which wins.
    test.beforeEach(async ({ page }) => { await page.clock.setFixedTime(new Date('2026-11-16T09:00:00Z')); });

    test('the admin sees the guide: its three counts, what changes both ways, and no recommendation anywhere', async ({ page }) => {
        const errors = collectFatalErrors(page);
        await seedSession(page, 'G. Miller');
        await page.goto('/newlink.html');

        // NO PREVIEW BANNER (owner, 8 Nov 2026: "Remove the preview banner as it will be going live soon"): the admin sees what colleagues do (who it reaches: auth-policy.js → `newlinkAudience`, held to the roster in Node).
        // THE COUNTS are worked out from the chosen rota by this test's own reading (a week holding a Spare day), never typed (test audit, 22 Dec 2026).
        const weeks = Object.values(WON.patterns), cover = weeks.filter(w => Object.values(w).includes('SPARE')).length;
        await expect(page.locator('#nlStatus .nl-count')).toHaveText([`${weeks.length} weeks in all`, `${weeks.length - cover} of set shifts`, `${cover} cover weeks`]);
        await expect(page.locator('body')).not.toContainText(/Preview —|Who it would reach/);
        // nothing on the page names a recommendation (owner, 2 Nov 2026: "No, three evenly")
        await expect(page.locator('main')).not.toContainText(/recommend/i);
        await expect(page.locator('.nl-side--gain li').first()).toBeVisible();
        await expect(page.locator('.nl-side--cost li').first()).toBeVisible();
        expect(errors).toEqual([]);
    });

    // The page passes TODAY to the status line (test audit, 7 Nov 2026): the tenses are renderStatus's unit tests, and what
    // only a browser shows — that the page hands it the real date AS IT LOADS — is read in the tests below, each on its own
    // day: 20 December ("comes back on a later day", and "which design was chosen") and January ("left open past midnight"). February's words are newlink-render.test.mjs's.

    // AN INSTALLED APP IS NOT RELOADED WHEN IT IS REOPENED (iPhone audit, Nov 2026): iOS keeps it resident for days, and
    // the status was worked out once, at load. It is drawn again whenever the page comes back — and only when the day
    // has moved.
    test('the status line is drawn again when the page comes back on a later day', async ({ page }) => {
        const setVisibility = (/** @type {'hidden'|'visible'} */ state) => page.evaluate((s) => {
            Object.defineProperty(document, 'visibilityState', { value: s, configurable: true });
            document.dispatchEvent(new Event('visibilitychange'));
        }, state);
        await page.clock.setFixedTime(new Date('2026-12-20T09:00:00Z'));
        await agreeStartDay(page, false);
        await seedSession(page, 'G. Miller');
        await page.goto('/newlink.html');
        const status = page.locator('#nlStatus');
        await expect(status).toContainText('Today’s link carries on until then. The new timetable started in December.');

        // The same day: nothing is redrawn, so what stood there still does.
        await status.locator('.nl-counts').evaluate(e => { e.setAttribute('data-same', ''); });
        await setVisibility('hidden');
        await page.clock.setFixedTime(new Date('2026-12-20T11:00:00Z'));
        await setVisibility('visible');
        await expect(status.locator('[data-same]')).toHaveCount(1);

        // A fortnight later, the link's month has come: "until then" goes, and the start is said as it now stands.
        await setVisibility('hidden');
        await page.clock.setFixedTime(new Date('2027-01-04T09:00:00Z'));
        await setVisibility('visible');
        await expect(status).not.toContainText(/carries on until then/);
        await expect(status).toContainText(/It starts in January\s2027\./);
    });

    // A PAGE LEFT OPEN PAST MIDNIGHT (a station computer) moves its words with the date, as the Links Selector's month does
    // (the audit of 18 Dec 2026): the status and the weeks turn on the agreed day, and a tab left open was redrawn only on a
    // return to it.
    test('a page left open past midnight says what the new date makes true', async ({ page }) => {
        await agreeStartDay(page);
        await page.clock.install({ time: new Date(+new Date(`${START_DAY}T00:00:00`) - 60_000) });
        await seedSession(page, 'G. Miller');
        await page.goto('/newlink.html');
        await expect(page.locator('#nlStatus')).toContainText(/It starts on \d+\s\w+ 20\d\d\./);
        await expect(page.locator('#nlWeeksKey')).toContainText('Who starts on which week is decided later.');
        await expect(page.locator(`.nl-weeks-one[data-weeks="${WON.id}"] .nl-flag`)).toHaveText(/The new link — not on your roster yet/);
        await expect(page.locator('#nlCommonHint')).toHaveText('Today’s link against the new one, over a year');
        await page.clock.runFor(2 * 60 * 1000);
        for (const id of ['nlCommonHint', 'nlMeansHint'])   // "today" is the link before it now, and each card that says it explains it
            await expect(page.locator(`#${id}`)).toContainText(/“today” here|“Today” here means the link before this one/);
        await expect(page.locator('#nlStatus')).toContainText(/It started on \d+\s\w+ 20\d\d\./);
        await expect(page.locator('#nlWeeksKey')).not.toContainText('decided later');
        await expect(page.locator('#nlStatus')).not.toContainText(/starts (on|in)|carries on until then/);
        await expect(page.locator(`.nl-weeks-one[data-weeks="${WON.id}"] .nl-flag`)).toHaveText(/^\s*The new link$/);
        // "NOT YOUR ROSTER YET" ONLY WHILE IT IS TRUE (15 Dec 2026), and the other two stay proposals either side of the start
        await expect(page.locator(`.nl-weeks-one[data-weeks="${OTHER.id}"] .nl-flag`)).toContainText('A proposal — not your roster');
    });

    // …and its head line turns with the card: January gone with no day agreed, "from January 2027" stood over a card that had stopped saying it (1 Jan 2027).
    test('left open past the end of January with no start day agreed, its first line stops naming January', async ({ page }) => {
        await agreeStartDay(page, false);
        await page.clock.install({ time: new Date('2027-01-31T23:59:00Z') });
        await seedSession(page, 'G. Miller');
        await page.goto('/newlink.html');
        const line = page.locator('main > .sp-page-head .sp-door-line');
        await expect(line).toContainText('from January 2027');
        await page.clock.runFor(2 * 60 * 1000);
        await expect(line).toContainText('Its start day is not agreed yet.');
        await expect(line).not.toContainText('January');
    });

    // THE TENSE ON A LONDON CLOCK: the last minute of December still says what carries on until the start; the first of
    // January, the month the link starts, no longer does.
    test.describe('on a London clock', () => {
        for (const [at, before] of /** @type {[string, boolean][]} */ ([['2026-12-31T23:59:00Z', true], ['2027-01-01T00:01:00Z', false]])) {
            test(`${before ? 'the last minute of 2026 says today\'s link carries on' : 'the first of January says the link starts this month'}`, async ({ page }) => {
                await page.clock.setFixedTime(new Date(at));
                await agreeStartDay(page, false);
                await seedSession(page, 'G. Miller');
                await page.goto('/newlink.html');
                const status = page.locator('#nlStatus');
                await expect(status).toContainText(/It starts in January\s2027\./);
                if (before) await expect(status).toContainText('Today’s link carries on until then');
                else await expect(status).not.toContainText('carries on until then');
            });
        }
    });

    test('the page says when the link starts, and asks for no views', async ({ page }) => {
        await agreeStartDay(page, false);
        await page.clock.setFixedTime(new Date('2026-12-20T09:00:00Z'));
        await seedSession(page, 'G. Miller');
        await page.goto('/newlink.html');
        await expect(page.locator('#nlStatus')).toContainText(/It starts in January\s2027\. Today’s link carries on until then\./);
        await expect(page.locator('main')).not.toContainText(/Nothing is decided|Have your say|a date to be agreed|before the decision is made|For discussion/);
    });

    // THE CHOSEN ONE LEADS (owner, 6 Dec 2026: "Winner leads"): the titles speak of it, its weeks come straight after what it is
    // and say they are the new link, and the other two stay as the record, folded near the foot.
    test(`${NAME} leads the page, and the other two stay as the record`, async ({ page }) => {
        const errors = collectFatalErrors(page);
        await page.clock.setFixedTime(new Date('2026-12-08T09:00:00Z'));
        await seedSession(page, 'G. Miller');
        await page.goto('/newlink.html');
        await expect(page.locator('#nlStatusTitle')).toHaveText(`The new link: ${NAME}`);
        expect(await page.locator('main > .card').evaluateAll(els => els.map(e => e.id)), 'the page in order')
            .toEqual(['nlStatusCard', 'nlWeeksCard', 'nlCommonCard', 'nlMeansCard', 'nlPackCard', 'nlDifferCard', 'nlHowCard']);
        const shown = page.locator('#nlWeeksPanel .nl-weeks-one');
        await expect(shown).toHaveCount(1);
        await expect(shown.locator('caption').first()).toContainText(NAME);
        await expect(shown.locator('.nl-flag')).toHaveText(/The new link — not on your roster yet/);
        await expect(page.locator('#nlDifferBody')).not.toHaveClass(/\bopen\b/);
        await expect(page.locator('#nlOtherHint')).toHaveText(`${PROPOSALS.filter(p => p !== WON).map(proposalDisplayName).join(' and ')}, as they were shortlisted`);
        await page.locator('#nlDifferChevron').click();
        await expect(page.locator('#nlOtherWeeks .nl-flag', { hasText: 'A proposal — not your roster' })).toHaveCount(2);
        await expect(page.locator('#nlWeeksTabs [data-design]')).toHaveText(PROPOSALS.filter(p => p !== WON).map(proposalDisplayName));
        await page.locator('.btn-card-tips[data-card="status"]').click();
        await expect(page.locator('#tipsLbTitle')).toHaveText(`The new link: ${NAME}`);
        await expect(page.locator('#tipsLightbox')).toContainText(`${NAME} was chosen as the new link.`);
        // who leads the change: Sara Silva, as the RMT rep — never the admin (owner, 4 Nov 2026), named in full as
        // colleagues know her (owner, 8 Nov 2026)
        await expect(page.locator('#tipsLightbox')).toContainText('Sara Silva, the RMT rep, is leading the change.');
        await expect(page.locator('#tipsLightbox')).not.toContainText(/admin|managers decide/i);
        expect(errors).toEqual([]);
    });

    test('choosing a way of working shows its sentence and figures; Everything shows all six; pressing again goes back', async ({ page }) => {
        await seedSession(page, 'G. Miller');
        await page.goto('/newlink.html');

        const panel = page.locator('#nlPersonaPanel');
        await expect(panel.locator('.nl-gists li')).toHaveCount(6);

        const earlies = page.locator('[data-persona="earlies"]');
        await earlies.click();
        await expect(earlies).toHaveAttribute('aria-pressed', 'true');
        await expect(earlies).toBeFocused();   // the redraw keeps focus on the pressed tile
        await expect(panel.locator('.nl-persona')).toHaveCount(1);
        await expect(panel.locator('.nl-persona-h')).toHaveText(/If you prefer earlies/);
        await expect(panel.locator('thead th')).toHaveText(['What', 'Today', NAME]);

        await page.locator('[data-persona="all"]').click();
        await expect(panel.locator('.nl-persona')).toHaveCount(6);
        await expect(earlies).toHaveAttribute('aria-pressed', 'false');

        await page.locator('[data-persona="all"]').click();
        await expect(panel.locator('.nl-gists li')).toHaveCount(6);

        // and a way back that says where it goes, landing on the tile that was chosen
        await earlies.click();
        await page.locator('[data-persona-reset]').click();
        await expect(panel.locator('.nl-gists li')).toHaveCount(6);
        await expect(earlies).toHaveAttribute('aria-pressed', 'false');
        await expect(earlies).toBeFocused();
    });

    test('the new link\'s 26 weeks: numbered, never dated, under a key that says Sunday is overtime', async ({ page }) => {
        await seedSession(page, 'G. Miller');
        await page.goto('/newlink.html');
        const weeks = page.locator('#nlWeeksPanel');
        await expect(weeks.locator('tbody tr')).toHaveCount(26);
        await expect(weeks.locator('tbody tr.nl-wk-cover')).toHaveCount(5);
        expect(await weeks.locator('tbody th').allTextContents()).toEqual(Array.from({ length: 26 }, (_, i) => String(i + 1)));
        await expect(page.locator('#nlWeeksKey')).toContainText('Sunday shifts are overtime');
        const keyBox = await page.locator('#nlWeeksKey').boundingBox();
        const panelBox = await weeks.boundingBox();
        expect(keyBox && panelBox && keyBox.y < panelBox.y, 'the key comes before the weeks').toBe(true);
        // each swatch wears its cells' edge and fill — a `border` shorthand after the kind's colour once reset it to the text
        // colour. Satin draws the edge as an inset shadow (Satin only since 2.3), so both are compared as drawn.
        for (const kind of ['early', 'late']) {
            const edge = (/** @type {string} */ sel) => page.locator(sel).first().evaluate(n => { const c = getComputedStyle(n); return `${c.boxShadow} | ${c.backgroundColor}`; });
            expect(await edge(`#nlWeeksKey .nl-swatch.nl-d--${kind}`), kind).toBe(await edge(`#nlWeeksPanel td.nl-d--${kind}`));
        }
        // RULE 2 ON SCREEN (newlink-render.js): the weeks sit in a dashed frame no roster wears (an outline: Satin draws no grey border)
        expect(await weeks.locator('.nl-weeks-wrap').evaluate(e => getComputedStyle(e).outlineStyle)).toBe('dashed');
    });

    // ONE GRID ON A PHONE, TWO HALVES SIDE BY SIDE WHERE THEY FIT (22 Dec 2026), and at every width no grid is cut off (15 Dec 2026:
    // from 1280px the menu stays open and the text steps up, and a grid lost Saturday to a sideways scroll nothing said was there).
    test('the weeks: no grid is cut off at any width — two halves side by side where they fit, one column where they do not', async ({ page }, info) => {
        test.skip(isTouchProject(info), 'window widths');
        await seedSession(page, 'G. Miller');
        for (const [width, two] of /** @type {[number, boolean][]} */ ([[375, false], [768, false], [1024, true], [1280, true], [1366, true], [1920, true]])) {
            await page.setViewportSize({ width, height: 900 });
            await page.goto('/newlink.html');
            await expect(page.locator('#nlWeeksPanel .nl-weeks')).toHaveCount(2);
            const m = await page.evaluate(() => {
                const w = /** @type {HTMLElement} */ (document.querySelector('#nlWeeksPanel .nl-weeks-wrap'));
                const [a, b] = [...w.querySelectorAll('.nl-weeks')].map(e => e.getBoundingClientRect());
                const heads = [...w.querySelectorAll('thead')].map(h => h.getBoundingClientRect());
                const row = (/** @type {number} */ i) => /** @type {Element} */ (w.querySelectorAll('.nl-weeks')[i].querySelector('tbody tr')).getBoundingClientRect().top;
                const col = (/** @type {number} */ i) => [...w.querySelectorAll('.nl-weeks')[i].querySelectorAll('tbody tr:not(.nl-wk-cover) td')].slice(0, 7).map(c => Math.round(c.getBoundingClientRect().left));
                return { over: w.scrollWidth - w.clientWidth, beside: b.left >= a.right, below: b.top >= a.bottom - 3, gap: b.top - a.bottom,
                         rows: Math.abs(row(0) - row(1)), secondHead: heads[1].height, cols: [col(0), col(1)] };
            });
            expect(m.over, `${width}px: the grid is cut off by ${m.over}px`).toBeLessThanOrEqual(0);
            if (two) {
                expect(m.beside, `${width}px: side by side`).toBe(true);
                expect(m.rows, `${width}px: their first weeks level`).toBeLessThan(1);
            } else {
                expect(m.below, `${width}px: one under the other`).toBe(true);
                expect(m.secondHead, `${width}px: reading as one grid, with no second row of days in the middle`).toBeLessThanOrEqual(1);
                expect(m.cols[1], `${width}px: the second half's days stand under the first's`).toEqual(m.cols[0]);
            }
        }
    });

    // THE DAYS FOLLOW THE READER DOWN THE GRID (a phone): once the grid's own headings have scrolled away a bar at the top of the
    // screen names each column, so a time halfway down 26 rows can be tied to its day. Gone once the grid is.
    test('on a phone the days of the week follow the reader down the 26 weeks, each over its column', async ({ page }) => {
        await page.setViewportSize({ width: 390, height: 780 });
        await seedSession(page, 'G. Miller');
        await page.goto('/newlink.html');
        const bar = page.locator('#nlDaysBar');
        await expect(page.locator('#nlWeeksPanel tbody tr')).toHaveCount(26);
        await expect(bar).not.toHaveClass(/is-stuck/);
        const to = (/** @type {number} */ n) => page.locator('#nlWeeksPanel tbody tr').nth(n).evaluate(e => window.scrollTo(0, e.getBoundingClientRect().top + scrollY - 300));
        for (const n of [10, 20]) {   // in each half
            await to(n);
            await expect(bar).toHaveClass(/is-stuck/);
            const m = await page.evaluate(() => {
                const cells = [.../** @type {Element} */ (document.querySelector('#nlWeeksPanel tbody tr:not(.nl-wk-cover)')).querySelectorAll('td')].map(c => c.getBoundingClientRect());
                const days = [...document.querySelectorAll('#nlDaysBar span')].map(s => ({ t: s.textContent, r: s.getBoundingClientRect() }));
                return { top: days[0].r.top, words: days.map(d => d.t), off: days.map((d, i) => Math.abs((d.r.left + d.r.right) / 2 - (cells[i].left + cells[i].right) / 2)) };
            });
            expect(m.words).toEqual(['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']);
            expect(m.top, 'at the top of the screen').toBeLessThan(10);
            expect(Math.max(...m.off), 'each day over its column').toBeLessThan(2);
        }
        await page.locator('#nlCommonCard').evaluate(e => window.scrollTo(0, e.getBoundingClientRect().top + scrollY));
        await expect(bar).not.toHaveClass(/is-stuck/);
    });

    // THE RECORD'S WEEKS: one at a time under two tabs on a phone, the two side by side where they fit; no grid cut off at either.
    test('the other two\'s weeks: one at a time under tabs that stay in reach on a phone, side by side when wide', async ({ page }) => {
        await seedSession(page, 'G. Miller');
        const open = async (/** @type {number} */ width) => {
            await page.setViewportSize({ width, height: 850 });
            await page.goto('/newlink.html');
            await page.locator('#nlDifferChevron').click();
            await expect(page.locator('#nlOtherWeeks .nl-weeks-one')).toHaveCount(2);
        };
        const over = () => page.locator('#nlOtherWeeks .nl-weeks-wrap').evaluateAll(ws => ws.filter(w => w.getClientRects().length).map(w => w.scrollWidth - w.clientWidth));
        await open(1366);
        await expect(page.locator('#nlWeeksTabs')).toBeHidden();
        expect(await over()).toEqual([0, 0]);
        await open(390);
        const shown = page.locator('#nlOtherWeeks .nl-weeks-one.is-chosen');
        expect(await over()).toEqual([0]);
        await expect(shown.locator('caption')).toContainText('Level Crossing');
        const mg = page.locator('[data-design="proposal:MG-26-T8"]');
        await mg.click();
        await expect(mg).toHaveAttribute('aria-pressed', 'true');
        await expect(mg).toBeFocused();
        await expect(shown.locator('caption')).toContainText('Middle Ground');
        await expect(shown.locator('tbody tr')).toHaveCount(26);
        await expect(page.locator('#nlWeeksStatus')).toHaveText('Showing Middle Ground’s 26 weeks, below.');
        // ...and the tabs stay in reach while the weeks scroll beneath them (a card with `overflow: hidden` would let
        // them scroll away — the cascade decides this, so only a browser can see it)
        await shown.locator('tbody tr').nth(18).evaluate(e => window.scrollTo(0, e.getBoundingClientRect().top + scrollY - 300));
        await expect.poll(async () => { const b = await page.locator('#nlWeeksTabs').boundingBox(); return !!b && b.y >= -1 && b.y < 4; }).toBe(true);
    });

    // AN ADDRESS NAMING ONE OF THE OTHER TWO (`?weeks=`, as the Links Selector once sent) opens the record at its weeks.
    test('an address naming one of the other two opens the record on its weeks', async ({ page }) => {
        await page.setViewportSize({ width: 390, height: 780 });
        await seedSession(page, 'G. Miller');
        await page.goto('/newlink.html?weeks=MG-26-T8');
        await expect(page.locator('#nlDifferBody')).toHaveClass(/\bopen\b/);
        await expect(page.locator('#nlOtherWeeks .is-chosen caption')).toContainText('Middle Ground');
        await expect(page.locator('#nlTheirWeeks')).toBeInViewport();
        await expect(page.locator('[data-design="proposal:MG-26-T8"]')).toBeFocused();
    });

    test('a label that wraps does not knock its tile out of line: the seven icons share a line', async ({ page }) => {
        // Desktop audit, Nov 2026: at 1024 "Swap for overtime" wraps, and its emoji rose above the other six.
        await seedSession(page, 'G. Miller');
        for (const width of [1024, 1366]) {
            await page.setViewportSize({ width, height: 900 });
            await page.goto('/newlink.html');
            await expect(page.locator('.nl-tile-icon')).toHaveCount(7);
            const icons = await page.locator('.nl-tile-icon').evaluateAll(els => els.map(e => Math.round(e.getBoundingClientRect().top)));
            expect(new Set(icons).size, `at ${width}px the seven icons share one line: ${icons}`).toBe(1);
        }
    });

    // A FIGURE NEVER RUNS INTO THE NEXT COLUMN (bug check, 9 Nov 2026). "£140 more" is held together by a no-break space, so
    // at 320px — or on a phone with its text made larger, which multiplies every size and leaves the width alone — it could
    // not wrap, and ran 7px into "£130 more". Since figureText (newlink-render.js) each held run is one inline-block that
    // takes a line of its own, whole, and wraps inside itself only when even that line is too narrow.
    // NOR DOES ANYTHING ELSE (the large-text check, 9 Nov 2026; owner: "OK"). At 1.3 times the text a figure heading
    // was wider than its column, and a time in the 26 weeks wider than its day, both running into the next; at
    // 320px the pack's rows were cut off at the card's edge. The 26 weeks scroll sideways inside their frame — and only there: the page itself never does — and the pack's rows give way.
    // Each half is pinned: nothing leaves its cell, its card or the screen at 320px, or at 1.3 times the text from 320px to
    // 375px; at 375px at the normal size, where everything fits, no held run is split and the 26 weeks do not scroll.
    // The text is enlarged as Android enlarges it (helpers.js → scaleText): every size once, the width left alone.
    test('a phone\'s larger text runs nothing into its neighbour or off the screen, and the 26 weeks scroll rather than overlap', async ({ page }) => {
        await seedSession(page, 'G. Miller');
        const open = async (/** @type {number} */ width) => {
            await page.setViewportSize({ width, height: 900 });
            await page.goto('/newlink.html');
            await page.locator('[data-persona="all"]').click();
            await expect(page.locator('#nlPersonaPanel .nl-persona')).toHaveCount(6);
            await expect(page.locator('#nlWeeksPanel .nl-weeks tbody tr')).toHaveCount(26);
            await page.locator('#nlDifferChevron').click();
        };
        // every table cell on the page: the figures and their headings, the new link's 26 weeks and another proposal's — and
        // the rows of what changes, whose figures stand beside their words
        const CELLS = '.nl-fig td, .nl-fig th, #nlWeeksPanel .nl-weeks td, #nlWeeksPanel tbody th, #nlOtherWeeks .is-chosen .nl-weeks td, .nl-change-what, .nl-change-fig, .nl-count, .nl-time';
        const spills = () => page.locator(CELLS).evaluateAll(cells => cells.flatMap(cell => {
            const rects = [], walk = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT);
            for (let n = walk.nextNode(); n; n = walk.nextNode()) {
                if (!n.textContent?.trim() || n.parentElement?.closest('.visually-hidden')) continue;
                const r = document.createRange(); r.selectNodeContents(n); rects.push(...r.getClientRects());
            }
            const box = cell.getBoundingClientRect();
            const out = Math.max(0, ...rects.map(r => Math.max(box.left - r.left, r.right - box.right)));
            return out > 1 ? [`"${cell.textContent?.trim()}" leaves its cell by ${out.toFixed(1)}px`] : [];
        }));
        // anything wider than its card is cut off by the card's clip, silently; the 26 weeks are the one thing allowed to
        // be wider, inside their own scrolling frame
        const offCard = () => page.evaluate(() => [...document.querySelectorAll('main .card')].flatMap(card => {
            const c = card.getBoundingClientRect();
            const out = [...card.querySelectorAll('*')].filter(e => e.getClientRects().length && !e.closest('.visually-hidden')
                && !(e.closest('.nl-weeks-wrap') && !e.matches('.nl-weeks-wrap'))
                && (e.getBoundingClientRect().right - c.right > 0.5 || c.left - e.getBoundingClientRect().left > 0.5));
            return out.slice(0, 1).map(e => `#${card.id}: "${e.textContent?.trim().slice(0, 40)}" runs off the card`);
        }));
        const pageScroll = () => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
        const weeksScroll = () => page.locator('#nlWeeksPanel .nl-weeks-wrap').evaluate(w => w.scrollWidth - w.clientWidth);
        for (const [width, k] of [[320, 1], [320, 1.3], [360, 1.3], [375, 1.3]]) {
            await open(width);
            if (k !== 1) await scaleText(page, k);
            const at = `at ${width}px${k === 1 ? '' : ` with the text ${k} times larger`}`;
            expect(await spills(), `${at}: nothing leaves its cell`).toEqual([]);
            expect(await offCard(), `${at}: nothing is cut off at a card's edge`).toEqual([]);
            expect(await pageScroll(), `${at}: the page itself never scrolls sideways`).toBe(0);
        }
        expect(await weeksScroll(), 'premise: at 375px and 1.3 times the text, the 26 weeks are wider than the screen').toBeGreaterThan(0);
        // …and their frame truly scrolls: a frame that merely overflowed would be cut off at the card, Saturday out of reach
        expect(await page.locator('#nlWeeksPanel .nl-weeks-wrap').evaluate(w => { w.scrollLeft = 1e6; return w.scrollLeft; }),
            'the frame scrolls to its last day').toBeGreaterThan(0);
        await open(375);
        expect(await weeksScroll(), 'at 375px at the normal size the 26 weeks fit, so nothing moved').toBe(0);
        const runs = page.locator('#nlPersonaPanel .nl-nb');
        expect(await runs.count(), 'premise: the figures hold runs of words together').toBeGreaterThan(10);
        expect(await runs.evaluateAll(els => els.filter(e => e.getClientRects().length > 1).map(e => e.textContent)),
            'at 375px every held run fits on one line, so none is split').toEqual([]);
    });

    // A CARD'S OPEN/CLOSE CONTROL IS NAMED FOR ITS TITLE AS THE PAGE SHOWS IT (15 Dec 2026): the cards were wired before the
    // page rewrote their titles, so a screen reader heard "Toggle The weeks" beside "The 26 weeks".
    test('each card\'s open and close control is named for the title on screen', async ({ page }) => {
        await seedSession(page, 'G. Miller');
        await page.goto('/newlink.html');
        for (const id of ['nlCommon', 'nlWeeks']) {
            const title = (await page.locator(`#${id}ToggleHeader h2`).innerText()).replace(/^\S+\s+/, '').trim();
            await expect(page.locator(`#${id}Chevron`), id).toHaveAttribute('aria-label', new RegExp(title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
        }
        await expect(page.locator('#nlWeeksChevron')).toHaveAttribute('aria-label', /26 weeks/);
    });

    // WINDOWS HIGH CONTRAST (15 Dec 2026): a theme repaints every fill, and the new design draws the three counts, the new shift
    // times and the viewer's ✕ and zoom buttons by fill alone (`border: 0`). Each carries a border in the theme's own colours.
    test('in a High Contrast theme the counts, the new times and the viewer\'s buttons keep an edge', async ({ page }) => {
        await servePack(page);
        await seedSession(page, 'G. Miller');
        await page.emulateMedia({ forcedColors: 'active' });
        await page.goto('/newlink.html');
        for (const sel of ['.nl-count', '.nl-time']) expect(await page.locator(sel).first().evaluate(e => getComputedStyle(e).borderTopWidth), sel).not.toBe('0px');
        await page.locator(`a.nl-file[data-file="${PACK[0].path}"]`).click();
        await expect(page.locator('#pdfViewer')).toHaveClass(/\bopen\b/);
        for (const id of ['#pdfViewerClose', '#pdfViewerZoomIn', '#pdfViewerZoomOut']) {
            expect(await page.locator(id).evaluate(e => getComputedStyle(e).borderTopWidth), id).not.toBe('0px');
        }
    });

    // A SCROLLING FRAME A KEYBOARD CAN REACH (axe scrollable-region-focusable, as Team View's week table): when the 26 weeks
    // are too wide for the screen, Tab reaches the frame and the arrow keys scroll it. It is named for its proposal.
    test('the 26 weeks\' frame is a named tab stop, so a keyboard can scroll it', async ({ page }) => {
        await seedSession(page, 'G. Miller');
        await page.goto('/newlink.html');
        const frame = page.locator('#nlWeeksPanel .nl-weeks-wrap');
        await expect(frame).toHaveAttribute('tabindex', '0');
        await expect(frame).toHaveAttribute('role', 'group');
        await expect(frame).toHaveAttribute('aria-label', /^Balanced V6’s 26 weeks$/);
    });

    // THE PACK OPENS ON THE PAGE, IN THE APP'S PDF VIEWER (owner, 10 Nov 2026)
    // "The pdfs on the new links page don't have a close button like the huddle pdf does. This is particularly an issue on
    // iphone": the installed app opened them in its own window, where an iPhone has no way back.
    // They now open in pdf-viewer.js — drawn by the vendored PDF.js, in a panel with a ✕. The files are served here from
    // the repository itself (the real PDFs), so the test needs no network and reads exactly what Firebase serves.
    const PACK_URL = 'https://myb-roster.firebaseapp.com/newlink-pack/';   // PACK_BASE: Firebase's second address since 20 Dec 2026
    /** Serve the pack's address from the repository; `answer` may replace a file's response. @param {import('@playwright/test').Page} page */
    async function servePack(page, answer = /** @type {null|((route: import('@playwright/test').Route) => Promise<void>)} */ (null)) {
        await page.route(`${PACK_URL}**`, async (route) => {
            if (answer) return answer(route);
            const path = decodeURIComponent(new URL(route.request().url()).pathname.slice(1));
            return route.fulfill({ path, contentType: 'application/pdf', headers: { 'access-control-allow-origin': '*' } });
        });
    }
    /**
     * Console errors — a CSP refusal (eval, a worker, the fetch) is logged there, not thrown. The page's own Firebase reads
     * are left out: with no emulator behind them they answer 404 here (the member's password status), nothing to do with
     * the viewer; and so is Safari saying it could not warm up a connection, as nothing here may leave this machine
     * (playwright.config.mjs). @param {import('@playwright/test').Page} page
     */
    function consoleErrors(page) {
        /** @type {string[]} */ const errs = [];
        page.on('console', m => {
            const where = m.location()?.url ?? '';
            if (m.type() === 'error' && !/\.googleapis\.com\//.test(where) && !/^Failed to preconnect/.test(m.text())) errs.push(`${m.text()} — ${where}`);
        });
        return errs;
    }
    /** Is the canvas drawn — not blank white? Reads its pixels. @param {import('@playwright/test').Locator} canvas */
    const inked = (canvas) => canvas.evaluate((/** @type {HTMLCanvasElement} */ c) => {
        const d = /** @type {CanvasRenderingContext2D} */ (c.getContext('2d')).getImageData(0, 0, c.width, c.height).data;
        let dark = 0;
        for (let i = 0; i < d.length; i += 16) if (d[i] + d[i + 1] + d[i + 2] < 600) dark++;
        return dark;
    });

    test('the pack: every file is listed, a real link to where the pack is served', async ({ page }) => {
        await seedSession(page, 'G. Miller');
        await page.goto('/newlink.html');
        // What the generated data lists, each file once: the new link's own and the rules in the files card, and in the record the
        // comparison of the three and the other two's.
        await page.locator('#nlDifferChevron').click();
        const links = page.locator('a.nl-file[data-file]');
        expect((await links.evaluateAll(as => as.map(a => /** @type {HTMLElement} */ (a).dataset.file))).sort()).toEqual(PACK.map(f => f.path).sort());
        expect(await page.locator('#nlPackList a.nl-file[data-file]').evaluateAll(as => as.map(a => /** @type {HTMLElement} */ (a).dataset.file)))
            .toEqual(PACK.filter(f => f.design === NAME || (!f.design && !f.path.endsWith('at-a-glance.pdf'))).map(f => f.path));
        for (const a of await links.all()) {
            // Still a real link, so a Ctrl- or middle-click gives a desktop reader a tab of its own.
            await expect(a).toHaveAttribute('href', /^https:\/\/myb-roster\.firebaseapp\.com\/newlink-pack\/.+\.pdf$/);
            await expect(a).toHaveAttribute('aria-haspopup', 'dialog');
        }
        await expect(page.locator('#nlPackList')).toContainText('The PDFs open on this page, and the film on its own. They all need a connection.');
        await expect(page.locator('#nlPackList a[data-film]')).toHaveAttribute('href', 'https://myb-roster.firebaseapp.com/newlink-pack/Balanced-V6-film.mp4');
    });

    test('the film leads: nothing is fetched until it is pressed, a stop starts it there, and it goes quiet behind a PDF', async ({ page }) => {
        /** @type {string[]} */ const asked = [];
        page.on('request', r => { if (/newlink-pack\/Balanced-V6-film/.test(r.url())) asked.push(/** @type {string} */ (r.url().split('.').pop())); });
        await seedSession(page, 'G. Miller');
        await page.goto('/newlink.html');
        const play = page.locator('#nlFilmPlay'), video = page.locator('#nlFilmVideo');
        await expect(play).toBeVisible();
        const plays = await video.evaluate((/** @type {HTMLVideoElement} */ v) => !!v.canPlayType('video/mp4; codecs="avc1.640029"'));
        await expect(page.locator('.nl-stop')).toHaveCount(6);
        expect(asked).toEqual([]);
        test.skip(!plays, 'this engine\'s build has no H.264');
        await page.locator('.nl-stop', { hasText: 'Gets harder' }).click();
        await expect(play).toBeHidden();
        await expect(video).toBeFocused();
        await expect.poll(() => video.evaluate((/** @type {HTMLVideoElement} */ v) => !v.paused && v.currentTime > 90 && v.currentTime < 100)).toBe(true);
        await expect(page.locator('.nl-stop.is-reached')).toHaveCount(4);
        await expect(page.locator('.nl-stop[aria-current="true"]')).toContainText('Gets harder');
        // CAPTIONS ARE A CHOICE (owner, 24 Dec 2026): off until ticked, the player's own menu moves the tick, and the choice is kept.
        const tick = page.getByLabel('Show captions'), shown = () => video.evaluate((/** @type {HTMLVideoElement} */ v) => [v.textTracks[0].mode, (v.textTracks[0].cues?.length ?? 0) > 20]);
        await expect(tick).not.toBeChecked();
        expect(asked, 'no captions asked for, none fetched').not.toContain('vtt');
        await tick.check();
        await expect.poll(shown).toEqual(['showing', true]);
        await video.evaluate((/** @type {HTMLVideoElement} */ v) => { v.textTracks[0].mode = 'disabled'; });
        await expect(tick).not.toBeChecked();
        await page.locator('#nlPackList a[data-file]').first().click();
        await expect.poll(() => video.evaluate((/** @type {HTMLVideoElement} */ v) => v.paused)).toBe(true);
        await page.reload();
        await expect(tick, 'the choice is kept').toBeChecked();
        await play.click();
        await expect.poll(shown).toEqual(['showing', true]);
    });

    test('a film that cannot load says so, and its button comes back to try again', async ({ page }) => {
        await page.route('**/Balanced-V6-film.mp4', r => r.abort());
        await seedSession(page, 'G. Miller');
        await page.goto('/newlink.html');
        const play = page.locator('#nlFilmPlay'), said = page.locator('#nlFilmFailed');
        await expect(said).toBeHidden();
        await play.click();
        await expect(said).toBeVisible();
        await expect(play).toBeVisible();
        await expect(play).toBeFocused();
        // The film's box clips what stands outside it, so the ring is drawn inside: outside, a keyboard could not see it.
        const ring = await play.evaluate(e => { e.blur(); e.focus({ focusVisible: true }); const s = getComputedStyle(e); return { style: s.outlineStyle, reach: parseFloat(s.outlineOffset) + parseFloat(s.outlineWidth), clips: getComputedStyle(/** @type {Element} */ (e.parentElement)).overflow }; });
        expect(ring.clips, 'premise: the box clips').toBe('clip');
        expect([ring.style, ring.reach <= 0], `the ring reaches ${ring.reach}px past the box`).toEqual(['solid', true]);
    });

    // It can fail long after it was pressed, by when the reader has gone on down the page (27 Dec 2026).
    test('a film that fails late leaves the reader where they are', async ({ page }) => {
        /** @type {() => void} */ let fail = () => {};
        await page.route('**/Balanced-V6-film.mp4', r => { fail = () => { r.abort(); }; });
        await seedSession(page, 'G. Miller');
        await page.goto('/newlink.html');
        const asked = page.waitForRequest('**/Balanced-V6-film.mp4');
        await page.locator('#nlFilmPlay').click();
        await asked;
        const card = page.locator('#nlPackList');
        await card.evaluate(e => e.scrollIntoView({ behavior: 'instant' }));
        const at = await page.evaluate(() => window.scrollY);
        expect(at, 'premise: the page scrolls').toBeGreaterThan(400);
        fail();
        await expect(page.locator('#nlFilmFailed')).toBeVisible();
        expect(await page.evaluate(() => window.scrollY), 'the page went back to the film').toBeGreaterThan(at - 100);
    });

    // A ROW PUTS ITS TAG UNDER ITS NAME (29 Nov 2026 polish): beside it at 320px, "PDF · 15 pages" left "The" alone on the
    // name's first line. Satin's file row (Satin only since 2.3) is a tile, the name, and the tag under it at every width.
    for (const width of [320, 390]) {
        test(`a pack file's tag sits under its name at ${width}px`, async ({ page }) => {
            await page.setViewportSize({ width, height: 800 });
            await seedSession(page, 'G. Miller');
            await page.goto('/newlink.html');
            const row = page.locator('#nlPackList a.nl-file[data-file]').first();
            await expect(row).toBeVisible();
            const at = await row.evaluate((a) => {
                const r = (/** @type {string} */ sel) => /** @type {HTMLElement} */ (a.querySelector(sel)).getBoundingClientRect();
                const name = r('.nl-file-name'), meta = r('.nl-file-meta');
                return { below: meta.top >= name.bottom - 1, nameHeight: name.height, fontSize: parseFloat(getComputedStyle(a).fontSize) };
            });
            expect(at.below, 'the tag sits under the name').toBe(true);
            expect(at.nameHeight, '"The presentation" on one line').toBeLessThan(at.fontSize * 2);
        });
    }

    // WHERE THEY DIFFER (owner, 12 Nov 2026: the page should show what sets the three apart, which only the comparison PDF did).
    // The words are newlink-data.test.mjs's and newlink-render.test.mjs's; what only a browser shows is the card on the page,
    // its comparison opening HERE like any pack file (newlink-app.js listens on this card's list too), and the layout
    test('the record, where the three differ: A to Z, better and worse for each, and the comparison opens on the page', async ({ page, context }) => {
        const errors = collectFatalErrors(page);
        await servePack(page);
        await seedSession(page, 'G. Miller');
        await page.goto('/newlink.html');
        await page.locator('#nlDifferChevron').click();
        const card = page.locator('#nlDifferList');
        await expect(card.locator('.nl-sub')).toHaveText(['Balanced V6', 'Level Crossing', 'Middle Ground']);
        for (const one of await card.locator('.nl-differ-one').all()) {
            await expect(one.locator('.nl-side-h')).toHaveText([/Better than the other two/, /Worse than the other two/]);
            await expect(one.locator('.nl-side--gain li').first()).toBeVisible();
            await expect(one.locator('.nl-side--cost li').first()).toBeVisible();
        }
        await expect(card.locator('.nl-note')).toContainText('The number of points is not a score');
        const glance = PACK.find(f => f.path.endsWith('at-a-glance.pdf'));
        if (!glance) throw new Error('premise: the pack holds the one-page comparison');
        await card.locator(`a.nl-file[data-file="${glance.path}"]`).click();
        await expect(page.locator('#pdfViewer')).toHaveClass(/\bopen\b/);
        expect(context.pages(), 'the comparison opened here, not in a tab of its own').toHaveLength(1);
        await expect(page.locator('#pdfViewerTitle')).toHaveText(glance.label);
        await expect(page.locator('#pdfViewerMeta')).toHaveText(`For all three · PDF · ${glance.pages} page${glance.pages === 1 ? '' : 's'}`);
        await expect(page.locator('#pdfViewerSheet .pdf-viewer-page')).toHaveCount(glance.pages, { timeout: 20_000 });
        await page.locator('#pdfViewerClose').click();
        await expect(page.locator('#pdfViewer')).not.toHaveClass(/\bvisible\b/);
        expect(errors).toEqual([]);
    });

    // THE THREE LINE UP ON A WIDE SCREEN (subgrid, newlink.css): the points' numbers are the 5% rule's, so without it each
    // "Worse" panel starts at its own height and the three read as unrelated lists. On a phone they stack, whole.
    for (const [label, size, wide] of /** @type {[string, {width: number, height: number}, boolean][]} */ ([
        ['wide', { width: 1280, height: 900 }, true], ['phone', { width: 390, height: 844 }, false],
    ])) {
        test(`where they differ, ${label}: ${wide ? 'side by side, the worse panels level' : 'one under another'}`, async ({ page }) => {
            await page.setViewportSize(size);
            await seedSession(page, 'G. Miller');
            await page.goto('/newlink.html');
            await page.locator('#nlDifferChevron').click();
            const ones = page.locator('#nlDifferList .nl-differ-one');
            await expect(ones).toHaveCount(3);
            const boxes = await ones.evaluateAll(els => els.map(e => {
                const r = e.getBoundingClientRect(), cost = /** @type {Element} */ (e.querySelector('.nl-side--cost')).getBoundingClientRect();
                const name = /** @type {Element} */ (e.querySelector('.nl-sub')).getBoundingClientRect();
                return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, costTop: cost.top, nameTop: name.top, rule: getComputedStyle(e).borderTopWidth };
            }));
            if (wide) {
                expect(boxes[0].left).toBeLessThan(boxes[1].left);
                expect(boxes[1].left).toBeLessThan(boxes[2].left);
                for (const b of boxes) expect(Math.abs(b.costTop - boxes[0].costTop), 'each "Worse" panel starts level').toBeLessThan(1);
                expect(await page.locator('#nlDifferList .nl-side').evaluateAll(ps => Math.max(...ps.map(p => p.getBoundingClientRect().bottom - /** @type {Element} */ (p.lastElementChild).getBoundingClientRect().bottom))),
                    'a short panel ends at its words, not with the longest beside it').toBeLessThan(24);
                // …and the names level, with a gap between the three and no rule over two of them (15 Dec 2026: the phone's
                // stacking set the first name 12px higher, the columns touched, and a hairline ran over the second and third)
                for (const b of boxes) expect(Math.abs(b.nameTop - boxes[0].nameTop), 'each name on one line with the others').toBeLessThan(1);
                for (let i = 1; i < boxes.length; i++) expect(boxes[i].left - boxes[i - 1].right, 'a gap between the columns').toBeGreaterThanOrEqual(12);
                for (const b of boxes) expect(b.rule, 'no rule over a column').toBe('0px');
            } else {
                for (let i = 1; i < boxes.length; i++) expect(boxes[i].top, 'each below the one before').toBeGreaterThanOrEqual(boxes[i - 1].bottom);
            }
        });
    }

    // PAPER HAS NO TAP-TO-EXPAND (17 Nov 2026). How the figures are worked out would print as its header alone; the other two
    // proposals, a record nobody had opened, print not at all (print audit, 22 Dec 2026). Asked through the cascade under print
    // media: a source scan would answer whether the rule is written, not whether it wins.
    test('on paper the method prints open, the unopened record not at all, and no chevron', async ({ page }) => {
        await seedSession(page, 'G. Miller');
        await page.goto('/newlink.html');
        await expect(page.locator('#nlHowBody'), 'premise: folded on screen').not.toHaveClass(/\bopen\b/);
        await expect(page.locator('#nlHowList li').first()).toBeHidden();
        await page.emulateMedia({ media: 'print' });
        await expect(page.locator('#nlHowList li').first(), 'on paper').toBeVisible();
        await expect(page.locator('#nlDifferCard'), 'not even its header').toBeHidden();
        await expect(page.locator('#nlHowChevron')).toBeHidden();
        await page.emulateMedia({ media: 'screen' });
        await expect(page.locator('#nlHowList li').first(), 'and folded again on screen').toBeHidden();
    });

    test('a pack file opens ON THE PAGE, drawn, with a ✕ that comes back — no tab, no leaving the app', async ({ page, context }) => {
        const errors = collectFatalErrors(page);
        const logged = consoleErrors(page);
        await servePack(page);
        await seedSession(page, 'G. Miller');
        await page.goto('/newlink.html');
        const file = PACK.find(f => f.design && f.pages > 1) ?? PACK[0];
        const link = page.locator(`a.nl-file[data-file="${file.path}"]`);
        // From the KEYBOARD: Enter on the link is the click a keyboard user makes, and it leaves focus on the link in
        // every engine (WebKit does not focus a link on a mouse click), so the ✕ has somewhere to send it back to.
        await link.focus();
        await page.keyboard.press('Enter');

        const viewer = page.locator('#pdfViewer');
        await expect(viewer).toHaveClass(/\bopen\b/);
        expect(context.pages(), 'the file opened here, not in a tab of its own').toHaveLength(1);
        expect(new URL(page.url()).pathname, 'and the page under it stayed where it was').toBe('/newlink.html');
        await expect(page.locator('#pdfViewerTitle')).toHaveText(file.label);
        await expect(page.locator('#pdfViewerMeta')).toHaveText(`${file.design} · PDF · ${file.pages} pages`);
        await expect(viewer).toHaveAttribute('role', 'dialog');

        // EVERY PAGE has its box, named for a screen reader; the first is DRAWN — real ink, not a white rectangle.
        const pages = page.locator('#pdfViewerSheet .pdf-viewer-page');
        await expect(pages).toHaveCount(file.pages);
        await expect(pages.first()).toHaveAttribute('aria-label', `Page 1 of ${file.pages}`);
        const first = pages.first().locator('canvas');
        await expect(first).toHaveCount(1, { timeout: 20_000 });
        expect(await inked(first), 'the first page has something drawn on it').toBeGreaterThan(200);
        await expect(page.locator('#pdfViewerStatus')).toHaveText('');
        // Its words reach a screen reader, which cannot read a drawing.
        await expect(pages.first().locator('.visually-hidden')).not.toHaveText('', { timeout: 10_000 });
        // In a browser tab the file may also open on its own — to print or save it.
        await expect(page.locator('#pdfViewerFoot')).toBeVisible();
        await expect(page.locator('#pdfViewerOutside')).toHaveAttribute('href', PACK_URL + file.path);

        // ZOOM: the page grows and is drawn again, sharper — not the old drawing stretched.
        const before = await pages.first().evaluate(e => e.getBoundingClientRect().width);
        await expect(page.locator('#pdfViewerZoomOut')).toBeDisabled();
        await page.locator('#pdfViewerZoomIn').click();
        await expect(page.locator('#pdfViewerZoomLevel')).toHaveText('150%');
        await expect.poll(() => pages.first().evaluate(e => e.getBoundingClientRect().width)).toBeCloseTo(before * 1.5, -1);
        await expect.poll(() => pages.first().locator('canvas').evaluate((/** @type {HTMLCanvasElement} */ c) => c.width), { timeout: 15_000 })
            .toBeGreaterThanOrEqual(Math.floor(before * 1.5));
        await expect(page.locator('#pdfViewerZoomOut')).toBeEnabled();
        // From the keyboard, back to the end of the range: the button goes grey under the focus it holds.
        await page.locator('#pdfViewerZoomOut').press('Enter');
        await expect(page.locator('#pdfViewerZoomLevel')).toHaveText('100%');
        await expect(page.locator('#pdfViewerPages'), 'focus fell out of the viewer').toBeFocused();

        // At 200% text the name takes the bar's width, up to the ✕: it broke "present / ation" beside empty paper.
        await page.setViewportSize({ width: 360, height: 780 }); await scaleText(page, 2);
        expect(await page.locator('#pdfViewerTitle').evaluate(e => e.clientHeight / parseFloat(getComputedStyle(e).lineHeight)), 'lines of "The presentation"').toBeLessThan(2.5);
        // THE ✕ comes back to the page, with focus where it was.
        await page.locator('#pdfViewerClose').click();
        await expect(viewer).not.toHaveClass(/\bvisible\b/);
        await expect(link).toBeFocused();
        expect(errors).toEqual([]);
        expect(logged, 'no CSP refusal, no failed worker, nothing PDF.js complained about').toEqual([]);
    });

    // ON A LAPTOP A SLIDE IS SEEN WHOLE (laptop polish, 13 Nov 2026). At 1280×593 the page was fitted to the width alone, so a
    // 16:9 slide was 960×540 in 444px: the bottom of EVERY slide was always off screen, and "−" is disabled at 100%. A
    // LANDSCAPE page fits the height left under the viewer's bar (pdf-viewer-core.js → pageLayout); a portrait sheet keeps
    // the width fit, read by scrolling.
    test('on a laptop a slide is seen whole under the viewer\'s bar, and a sheet still fills the width', async ({ page }, info) => {
        test.skip(isTouchProject(info), 'a laptop window');
        await page.setViewportSize({ width: 1280, height: 593 });
        await servePack(page);
        await seedSession(page, 'G. Miller');
        await page.goto('/newlink.html');
        const pages = page.locator('#pdfViewerSheet .pdf-viewer-page');
        /** @param {string} path */
        const open = async (path) => {
            await page.locator(`a.nl-file[data-file="${path}"]`).click();
            await expect(page.locator('#pdfViewer')).toHaveClass(/\bopen\b/);
            await expect(pages.first().locator('canvas')).toHaveCount(1, { timeout: 20_000 });
        };
        const slides = PACK.find(f => f.design === NAME && f.path.startsWith('presentations/'));
        const sheet = PACK.find(f => f.design === NAME && !f.path.startsWith('presentations/'));
        if (!slides || !sheet) throw new Error('the pack has no presentation or no sheet to open');
        await open(slides.path);
        const m = await page.evaluate(() => {
            const r = (/** @type {string} */ s) => /** @type {Element} */ (document.querySelector(s)).getBoundingClientRect();
            const box = /** @type {HTMLElement} */ (document.getElementById('pdfViewerPages'));
            const cs = getComputedStyle(box);
            const first = r('#pdfViewerSheet .pdf-viewer-page');
            return { title: r('#pdfViewerTitle').top, zoom: r('#pdfViewerZoomIn').top, close: r('#pdfViewerClose').top,
                     zoomRight: r('#pdfViewerZoomIn').right, closeLeft: r('#pdfViewerClose').left,
                     zoomBottom: r('#pdfViewerZoomIn').bottom, bar: r('.pdf-viewer-bar').height,
                     slideH: first.height, roomH: box.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom) };
        });
        // Satin's viewer is a sheet (Satin only since 2.3): the ✕ in its top corner beside the title, the zoom on the row
        // under it, and the slide fitted to the room left under them — the point.
        expect(m.close, 'the ✕ sits in the sheet\'s top corner, above the zoom').toBeLessThan(m.zoom);
        expect(m.closeLeft, 'at its right-hand edge').toBeGreaterThan(m.zoomRight - 60);
        expect(m.slideH, `the whole slide fits the window: ${m.slideH}px in ${m.roomH}px`).toBeLessThanOrEqual(m.roomH + 0.5);
        await expect(page.locator('#pdfViewerZoomOut'), 'zoom still starts at 100%').toBeDisabled();
        await page.locator('#pdfViewerClose').click();
        await expect(page.locator('#pdfViewer')).not.toHaveClass(/\bvisible\b/);
        await open(sheet.path);
        expect(await pages.first().evaluate(e => e.getBoundingClientRect().width), 'a portrait sheet keeps the width fit').toBeGreaterThanOrEqual(959);
    });

    test('the viewer closes on Escape and Back too, and opens the next file fresh', async ({ page }) => {
        await servePack(page);
        await seedSession(page, 'G. Miller');
        await page.goto('/newlink.html');
        const files = PACK.filter(f => f.design === NAME);
        // The tap is the viewer's: the link's own default — a tab of its own, which in an installed app is
        // the trap — is CANCELLED. Asked of the click itself, because whether a stray tab has appeared yet is a matter of
        // timing: counting tabs straight after the viewer opened passed with the cancel deleted (mutation, 10 Nov 2026).
        const cancelled = await page.locator(`a.nl-file[data-file="${files[0].path}"]`).evaluate((a) => {
            const click = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 });
            a.dispatchEvent(click);
            return click.defaultPrevented;
        });
        expect(cancelled, 'a plain tap opens the viewer INSTEAD of the link').toBe(true);
        await expect(page.locator('#pdfViewer')).toHaveClass(/\bopen\b/);
        await page.keyboard.press('Escape');
        await expect(page.locator('#pdfViewer')).not.toHaveClass(/\bvisible\b/);

        await page.locator(`a.nl-file[data-file="${files[1].path}"]`).click();
        await expect(page.locator('#pdfViewerTitle')).toHaveText(files[1].label);
        await expect(page.locator('#pdfViewerSheet .pdf-viewer-page')).toHaveCount(files[1].pages, { timeout: 20_000 });
        // Android's Back button is a history step: it closes the viewer and leaves the reader on the page.
        await page.goBack();
        await expect(page.locator('#pdfViewer')).not.toHaveClass(/\bvisible\b/);
        expect(new URL(page.url()).pathname).toBe('/newlink.html');
    });

    // A SLOW FILE LEFT BEHIND STAYS BEHIND (pdf-viewer.js, header rule 2). The pack is served at once everywhere else, so this
    // race never ran: the first file is held back here until the second has been opened and drawn, and must not land on top
    // of it. It holds the OUTCOME, not one line: the defences overlap — closing cancels the download, and every step of a load
    // asks again whether it is still the file on screen — so removing any single one of them stays green (mutation, 15 Dec 2026).
    test('a slow file closed for another never lands on top of the one opened after it', async ({ page }) => {
        const [slow, quick] = PACK.filter(f => f.design === NAME && f.pages > 1);
        let release = () => {};
        const held = new Promise(r => { release = () => r(undefined); });
        await servePack(page, async (route) => {
            const path = decodeURIComponent(new URL(route.request().url()).pathname.slice(1));
            if (path.endsWith(slow.path)) await held;
            return route.fulfill({ path, contentType: 'application/pdf', headers: { 'access-control-allow-origin': '*' } });
        });
        await seedSession(page, 'G. Miller');
        await page.goto('/newlink.html');
        await page.locator(`a.nl-file[data-file="${slow.path}"]`).click();
        await expect(page.locator('#pdfViewerTitle')).toHaveText(slow.label);
        await page.keyboard.press('Escape');
        await expect(page.locator('#pdfViewer')).not.toHaveClass(/\bvisible\b/);
        await page.locator(`a.nl-file[data-file="${quick.path}"]`).click();
        await expect(page.locator('#pdfViewerSheet .pdf-viewer-page')).toHaveCount(quick.pages, { timeout: 20_000 });
        release();
        await pageTimePasses(page, 1500);   // time for the first file to arrive, and to be ignored
        await expect(page.locator('#pdfViewerTitle')).toHaveText(quick.label);
        await expect(page.locator('#pdfViewerSheet .pdf-viewer-page')).toHaveCount(quick.pages);
        await expect(page.locator('#pdfViewerStatus')).toHaveText('');
    });

    // A MODIFIED CLICK IS LEFT TO THE BROWSER (newlink-app.js → wirePack): the link is still real, so Ctrl or ⌘ with a click
    // gives a desktop reader the file in a tab, as everywhere else, and the viewer does not open over the page.
    test('Ctrl or ⌘ and a click on a pack file gives a tab, and opens no viewer', async ({ page, context }, info) => {
        test.skip(isTouchProject(info), 'a keyboard and a mouse');
        await servePack(page);
        await seedSession(page, 'G. Miller');
        await page.goto('/newlink.html');
        const popup = context.waitForEvent('page');
        await page.locator(`a.nl-file[data-file="${PACK[0].path}"]`).click({ modifiers: ['ControlOrMeta'] });
        await popup;
        await expect(page.locator('#pdfViewer')).not.toHaveClass(/\bopen\b/);
    });

    test('a file that does not arrive says why and offers Try again — which works once it can', async ({ page }) => {
        let fail = /** @type {'gone'|'offline'|null} */ ('offline');
        await servePack(page, async (route) => {
            const cors = { 'access-control-allow-origin': '*' };   // the folder's header (firebase.json), on a 404 too
            if (fail === 'gone') return route.fulfill({ status: 404, body: 'Not Found', headers: cors });
            if (fail === 'offline') return route.abort('internetdisconnected');
            const path = decodeURIComponent(new URL(route.request().url()).pathname.slice(1));
            return route.fulfill({ path, contentType: 'application/pdf', headers: cors });
        });
        await seedSession(page, 'G. Miller');
        await page.goto('/newlink.html');
        const file = PACK[PACK.length - 1];
        await page.locator(`a.nl-file[data-file="${file.path}"]`).click();
        const status = page.locator('#pdfViewerStatus');
        const retry = page.locator('#pdfViewerRetry');
        await expect(status).toHaveText('This file needs a connection. Check your signal, then try again.');
        await expect(retry).toHaveText('Try again');
        await expect(page.locator('#pdfViewerZoomIn')).toBeDisabled();

        fail = 'gone';
        await retry.click();
        await expect(status).toHaveText('This file isn’t available at the moment. It may have just been updated. Reload the page in a minute to see the current files.');

        fail = 'offline';
        await page.locator('#pdfViewerClose').click();
        await page.locator(`a.nl-file[data-file="${file.path}"]`).click();
        await expect(status).toHaveText('This file needs a connection. Check your signal, then try again.');
        // …and the viewer has finished OPENING before the keyboard is used in it (flaky under load until 25 Nov 2026).
        // `createLightbox` moves focus into a lightbox in its opening frame, the frame that adds `.open`, and a refused
        // file can say so before that frame has come (measured: the words 2 ms ahead of it). On a loaded machine the
        // frame then landed after the `focus()` below and took the focus to the panel, so Enter pressed nothing and no
        // page arrived. With `.open` on, that move has been made.
        await expect(page.locator('#pdfViewer')).toHaveClass(/\bopen\b/);
        fail = null;
        // FROM THE KEYBOARD (lightbox review R1-6): the retry hides the button that has focus, and focus fell to the
        // page for the wait and stayed there. It goes to the pages box, the viewer's own Tab stop, and stays in the viewer.
        await retry.focus();
        await page.keyboard.press('Enter');
        await expect(page.locator('#pdfViewerSheet .pdf-viewer-page')).toHaveCount(file.pages, { timeout: 20_000 });
        await expect(status).toHaveText('');
        await expect(retry).toBeHidden();
        await expect(page.locator('#pdfViewerPages'), 'focus fell out of the viewer when Try again hid itself').toBeFocused();
    });

    // A FILE THAT HAS GONE IS NOT TRIED AGAIN (lightbox review R5-11, 22 Nov 2026). Its address answers 404 every time, so
    // "Try again" fetched the missing file again while the words above it said to reload the page. The button reloads it.
    test('a file gone from the pack offers to reload the page, and does', async ({ page }) => {
        await servePack(page, async (route) => route.fulfill({ status: 404, body: 'Not Found', headers: { 'access-control-allow-origin': '*' } }));
        await seedSession(page, 'G. Miller');
        await page.goto('/newlink.html');
        await page.evaluate(() => { /** @type {any} */ (window).__beforeReload = true; });
        const file = PACK[PACK.length - 1];
        await page.locator(`a.nl-file[data-file="${file.path}"]`).click();
        await expect(page.locator('#pdfViewerStatus')).toHaveText('This file isn’t available at the moment. It may have just been updated. Reload the page in a minute to see the current files.');
        const retry = page.locator('#pdfViewerRetry');
        await expect(retry).toHaveText('Reload the page');
        await Promise.all([page.waitForEvent('load'), retry.click()]);
        expect(await page.evaluate(() => /** @type {any} */ (window).__beforeReload), 'the button fetched the missing file again instead').toBeUndefined();
    });

    // A PHONE TOO OLD FOR THE LIBRARY GETS NO BROKEN VIEWER (owner, 2 Dec 2026). PDF.js 6's legacy build calls
    // `Promise.withResolvers` with no stand-in, and an iPhone on iOS 16.4–17.3 has none. Such a phone is told so before
    // anything loads, pointed to "Open the PDF on its own", and neither the library nor the file is fetched
    // (pdf-viewer-core.js → libraryCanRun). Taking the call away before the page starts is that phone, in this engine.
    test('a phone too old for the viewer is told so, with the way to the file, and nothing is loaded', async ({ page }) => {
        const errors = collectFatalErrors(page);
        await page.addInitScript(() => { delete (/** @type {any} */ (Promise)).withResolvers; });
        /** @type {string[]} */ const asked = [];
        page.on('request', r => { if (/\/pdfjs\/|\/newlink-pack\//.test(r.url())) asked.push(r.url()); });
        await servePack(page);
        await seedSession(page, 'G. Miller');
        await page.goto('/newlink.html');
        const file = PACK[0];
        await page.locator(`a.nl-file[data-file="${file.path}"]`).click();
        await expect(page.locator('#pdfViewer')).toHaveClass(/\bopen\b/);
        await expect(page.locator('#pdfViewerTitle')).toHaveText(file.label);
        await expect(page.locator('#pdfViewerStatus')).toHaveText(
            'This device’s software is too old to show files inside the app. Use ‘Open the PDF on its own’, below, to read it.');
        await expect(page.locator('#pdfViewerRetry'), 'a Try again would fail the same way').toBeHidden();
        await expect(page.locator('#pdfViewerFoot')).toBeVisible();
        await expect(page.locator('#pdfViewerOutside')).toHaveAttribute('href', PACK_URL + file.path);
        await expect(page.locator('#pdfViewerPages')).toHaveAttribute('aria-busy', 'false');
        await expect(page.locator('#pdfViewerSheet .pdf-viewer-page')).toHaveCount(0);
        await expect(page.locator('#pdfViewerZoomIn')).toBeDisabled();
        expect(asked, 'neither PDF.js nor the file was fetched').toEqual([]);
        await page.locator('#pdfViewerClose').click();
        await expect(page.locator('#pdfViewer')).not.toHaveClass(/\bvisible\b/);
        expect(errors).toEqual([]);
    });

    // A PAGE THAT CANNOT BE DRAWN SAYS SO, AND CAN BE TRIED AGAIN (external review, 10 Nov 2026). The file can open and one
    // page still fail to draw. Such a page used to be skipped in silence — a white box, no word why, no way to try again
    // short of zooming. Both ways a draw fails are made to happen here, in the real viewer with a real pack file: a canvas
    // the browser gives no 2D context (an older iPhone short of memory), and a drawing that throws part-way, which PDF.js
    // answers by rejecting the page's render.
    for (const fault of /** @type {const} */ (['no context', 'drawing refused'])) {
        test(`a page that cannot be drawn (${fault}) says so, and its own Try again draws it once it can`, async ({ page }) => {
            await servePack(page);
            await page.addInitScript((kind) => {
                const w = /** @type {any} */ (window);
                w.__drawFault = kind;
                const getContext = HTMLCanvasElement.prototype.getContext;
                // @ts-ignore — the stand-in keeps getContext's own signature
                HTMLCanvasElement.prototype.getContext = function (...args) {
                    return w.__drawFault === 'no context' ? null : getContext.apply(this, args);
                };
                const save = CanvasRenderingContext2D.prototype.save;
                CanvasRenderingContext2D.prototype.save = function () {
                    if (w.__drawFault === 'drawing refused') throw new Error('test: the drawing was refused');
                    return save.call(this);
                };
            }, fault);
            await seedSession(page, 'G. Miller');
            await page.goto('/newlink.html');
            const file = PACK.find(f => f.design && f.pages > 1) ?? PACK[0];
            await page.locator(`a.nl-file[data-file="${file.path}"]`).click();

            // The FILE opened — every page has its box and the viewer's own status is clear — but this page could not be
            // drawn, and its box says so, with a way to try it again.
            const first = page.locator('#pdfViewerSheet .pdf-viewer-page').first();
            const notice = first.locator('.pdf-viewer-page-failed');
            await expect(notice).toContainText('This page couldn’t be shown.', { timeout: 20_000 });
            await expect(page.locator('#pdfViewerSheet .pdf-viewer-page')).toHaveCount(file.pages);
            await expect(page.locator('#pdfViewerStatus')).toHaveText('');
            await expect(first.locator('canvas')).toHaveCount(0);
            const retry = notice.getByRole('button', { name: 'Try again' });
            await expect(retry).toBeVisible();

            // The fault passes; the page's own Try again — from the keyboard, so every engine has focus on it — draws it:
            // real ink, the notice gone, and focus kept inside the viewer rather than lost with the button.
            await page.evaluate(() => { /** @type {any} */ (window).__drawFault = null; });
            await retry.focus();
            await page.keyboard.press('Enter');
            await expect(first.locator('canvas')).toHaveCount(1, { timeout: 20_000 });
            expect(await inked(first.locator('canvas')), 'the page is drawn now').toBeGreaterThan(200);
            await expect(notice).toHaveCount(0);
            await expect(page.locator('#pdfViewerPages')).toBeFocused();
        });
    }

    // WHO IT IS NOT FOR (owner, 8 Nov 2026: "This link will only apply to people with the normal CEA contract and NOT the
    // bilingual contract who will still have their own links"), nor a CES or a Dispatcher, who have links of their own.
    //
    // TOLD, NOT SENT AWAY (sign-in audit B1, 13 Nov 2026): a link to this page travels in group chats, and a colleague it is
    // not for was sent to the Calendar with no word of why. They stay on newlink.html, with its header, drawer and sign-out,
    // round one card saying what the page is, who it is for and the way back — and no proposal.
    /** The card a colleague outside the audience is shown, read as they would read it. @param {import('@playwright/test').Page} page */
    async function expectNotForYou(page) {
        await expect(page).toHaveURL(/newlink\.html$/);
        const card = page.locator('#nlNotForYou');
        await expect(card.locator('h2')).toHaveText('The new link doesn’t apply to your contract');
        await expect(card, 'the app\'s one refusal card, as Admin\'s and Pay\'s').toHaveClass(/\brole-card\b/);
        await expect(card).toContainText(`${NAME} is the new link from January 2027.`);
        await expect(card).toContainText('It is the new rota for colleagues on a normal CEA contract');
        await expect(card, 'chosen, so never "proposed"').not.toContainText('proposed');
        await expect(card).toContainText('The page is for colleagues on a normal CEA contract, and the managers.');
        await expect(card).toContainText('Colleagues on a bilingual contract, CESs and Dispatchers keep their own links.');
        await expect(card.getByRole('link', { name: 'Back to calendar', exact: true })).toHaveAttribute('href', './');
        await expect(page.locator('.nl-counts, #nlStatusCard, #nlWeeksCard'), 'nothing of the guide is drawn for them').toHaveCount(0);
        await expect(page.locator('#newlinkMain'), 'nothing names the admin, or managers, as deciding').not.toContainText(/admin|managers decide/i);
        // The page is named on the card itself: Satin heads it with the page's tile (page-shell.js → dressDoorHeads).
        await expect(card.locator('.sp-door-head .sp-ptile[data-page="newlink"]')).toBeVisible();
        // A computer wears the menu as a rail beside the page, with no ☰ (Satin; the page is Satin only since 2.3).
        if (await page.locator('#navMenuBtn').isVisible()) await page.locator('#navMenuBtn').click();
        await expect(page.locator('.nav-panel-pill--newlink')).toHaveCount(0);
        await expect(page.locator('#navSignOutBtn')).toBeVisible();
    }
    for (const [who, fits] of /** @type {const} */ ([
        ['a CEA bilingual contract', (/** @type {any} */ m) => m.role === 'CEA' && m.bilingualContract],
        ['a CES', (/** @type {any} */ m) => m.role === 'CES'],
        ['a Dispatcher', (/** @type {any} */ m) => m.role === 'Dispatcher'],
    ])) {
        test(`${who} signed in is told who the page is for, and never sees the pill`, async ({ page }) => {
            const errors = collectFatalErrors(page);
            const member = someone(who, fits);
            await seedSession(page, member);
            await page.goto('/newlink.html');
            await expectNotForYou(page);
            expect(errors).toEqual([]);
        });
    }

    // A SIGN-IN'S SET-PASSWORD MARKER IS SPENT AS THE PAGE OPENS — on this door too (whole-app check, Nov 2026). The card
    // above ran the forced set-password step behind `sessionReady.then`, as the proposals did, so a colleague who left
    // while their session was still being confirmed was asked on a later ordinary load. The restore is held, so it
    // still is being confirmed here; e2e/auth.spec.js holds the proposals' door, and every other page, to the same rule.
    test('a colleague it is not for spends a sign-in\'s set-password marker as the page opens', async ({ page }) => {
        const { PW_FORCE_PENDING_PREFIX } = await import('../storage-keys.js');
        const marker = PW_FORCE_PENDING_PREFIX + someone('a CES', m => m.role === 'CES');
        await seedSession(page, someone('a CES', m => m.role === 'CES'));
        await page.addInitScript((key) => {
            localStorage.setItem(key, '1');
            const w = /** @type {any} */ (window);
            w.__E2E = Object.assign(w.__E2E || {}, { authRestoreDelayMs: 15_000 });
        }, marker);
        await page.goto('/newlink.html');
        await expect(page.locator('#nlNotForYou')).toBeAttached();
        await expect.poll(() => page.evaluate((key) => localStorage.getItem(key), marker),
            { message: 'the marker is still there while the session is being confirmed', timeout: 4000 }).toBeNull();
    });

    // The sign-in card says what the page is and who it is for BEFORE anybody signs in, and a CES or a Dispatcher who signs
    // in on it — "Signed in — opening New link…" — lands on the card above, not on the Calendar.
    for (const [who, fits] of /** @type {const} */ ([
        ['a CES', (/** @type {any} */ m) => m.role === 'CES'],
        ['a Dispatcher', (/** @type {any} */ m) => m.role === 'Dispatcher'],
    ])) {
        test(`${who} who signs in on the card is told who the page is for, not sent to the Calendar`, async ({ page }) => {
            const errors = collectFatalErrors(page);
            await page.goto('/newlink.html');
            const about = page.locator('#loginAbout');
            await expect(about).toContainText(`${NAME} is the new link from January 2027.`);
            await expect(about).toContainText('The page is for colleagues on a normal CEA contract, and the managers.');
            await expect(page.locator('#loginOverlay')).toHaveAttribute('aria-describedby', 'loginAbout');
            await signInThroughOverlay(page, someone(who, fits));
            await expectNotForYou(page);
            await expect(page.locator('#loginOverlay')).toHaveCount(0);
            // No proposals followed the sign-in, so nothing here timed it: the timer is dropped, or the roster they go
            // back to would count this visit as its sign-in time.
            expect(await page.evaluate(() => sessionStorage.getItem('myb_perf_login_t0'))).toBeNull();
            expect(errors).toEqual([]);
        });
    }

    test('a colleague on a normal CEA contract who signs in on the card reaches the guide', async ({ page }) => {
        const errors = collectFatalErrors(page);
        await page.goto('/newlink.html');
        await signInThroughOverlay(page, someone('normal CEA contract', m => m.role === 'CEA' && !m.bilingualContract));
        await expect(page.locator('#nlStatusTitle')).toHaveText(`The new link: ${NAME}`);
        await expect(page.locator('#nlStatus .nl-counts')).toBeVisible();
        await expect(page.locator('#nlNotForYou')).toHaveCount(0);
        expect(errors).toEqual([]);
    });

    // WHO IT IS FOR, since v25.60 (owner, 9 Nov 2026: "send the new links section live for everyone with a cea contract and
    // the managers"): a colleague on a normal CEA contract, in no list of the page's own, and a manager, each from the drawer —
    // and the admin, and S. Silva, the new link's contact (newlink-config.js → CONTACT), who saw the page before colleagues
    // did, in its preview (owner, 4 Nov 2026: "open up the new links page to S. Silva"; CONFIG.NEWLINK_PREVIEW), and now sees
    // what colleagues do.
    for (const [who, member] of [
        ['a colleague on a normal CEA contract', someone('normal CEA contract', m => m.role === 'CEA' && !m.bilingualContract)],
        ['a manager', CONFIG.MANAGER_NAMES[0]],
        ['the admin', 'G. Miller'],
        ['the new link\'s contact', CONFIG.NEWLINK_PREVIEW[0]],
    ]) {
        test(`${who} reaches it from the drawer`, async ({ page }) => {
            const errors = collectFatalErrors(page);
            await seedSession(page, member);
            await page.goto('/admin.html');
            // Admin is Satin too since 2.9: a computer wears its menu as a rail beside the page, with no ☰.
            if (await page.locator('#navMenuBtn').isVisible()) await page.locator('#navMenuBtn').click();
            const pill = page.locator('.nav-panel-pill--newlink');
            await expect(pill).toBeVisible();
            await pill.click();
            await expect(page).toHaveURL(/newlink\.html$/);
            await expect(page.locator('#nlStatus .nl-counts')).toBeVisible();
            expect(errors).toEqual([]);
        });
    }

    test('the two logos do what they say', async ({ page }) => {
        const errors = collectFatalErrors(page);
        await seedSession(page, 'G. Miller');
        await page.goto('/newlink.html');
        // the drawer's logo opens About — it threw, while the page took initAboutLightbox's object for a function
        // A computer wears the menu as a rail beside the page, with no ☰ (Satin; the page is Satin only since 2.3).
        if (await page.locator('#navMenuBtn').isVisible()) await page.locator('#navMenuBtn').click();
        await page.locator('#navPanelBrand').click();
        await expect(page.locator('#iconLightbox')).toBeVisible();
        await expect(page.locator('#iconLightbox .lightbox-badge')).toHaveText('🔁 New CEA Link');
        await page.locator('#iconLightboxClose').click();

        // the header logo goes back to the Calendar, as its alt text has always said — and the test waits
        // for the Calendar to DRAW: it used to end the moment the URL changed, with the Calendar's modules
        // still loading through the suite's routes, which failed it once in a full run (v25.20). Its grid
        // or its member card, whichever this harness earns: there is no Firebase identity here, so the
        // Calendar asks this member to sign in again, which is the right answer to that.
        // On a computer the rail replaces the header and its logo (Satin; Satin only since 2.3): the phone runs this half.
        await expect(page.locator('#appIcon')).toHaveAttribute('role', 'button');
        if (await page.locator('#appIcon').isVisible()) {
            await page.locator('#appIcon').click();
            await expect(page).toHaveURL(/\/$/);
            await expect(page.locator('.calendar-day, #calLockWhy:not(:empty)').first()).toBeVisible();
        }
        expect(errors).toEqual([]);
    });

    // WHO DECIDES IS NEVER SAID TO BE THE ADMIN — ANYWHERE ON THE PAGE, IN ANY STATE IT SHOWS (test audit, 7 Nov 2026,
    // LNK-8). A test that read only one card let "The admin will choose one of the three." added to the status line
    // pass every lane. This reads the page's whole text as it opens and with every way of working drawn in full — the
    // changes, the record of the three, the notes, the six personas and the new link's weeks are all in it then. No
    // place on it may name the admin now: the preview banner, which told S. Silva "only you and the admin can see this
    // page", went on 8 Nov 2026, so the whole text is read, as the admin and as her.
    for (const [reader, member] of [['the admin', 'G. Miller'], ['the new link\'s contact', CONFIG.NEWLINK_PREVIEW[0]]]) {
        test(`nothing names the admin, or managers, as the ones who decide — read as ${reader}`, async ({ page }) => {
            await seedSession(page, member);
            await page.goto('/newlink.html');
            await expect(page.locator('#nlStatus .nl-counts')).toBeVisible();
            const pageText = () => page.evaluate(() => {
                const main = /** @type {HTMLElement} */ (document.getElementById('newlinkMain'));
                return (main.textContent || '').replace(/\s+/g, ' ');
            });
            const opened = await pageText();
            expect(opened, 'premise: the status line, the changes and the notes are on the page').toContain('Today’s link carries on until then.');
            expect(opened, 'as the page opens').not.toMatch(/admin|managers decide/i);

            await page.locator('[data-persona="all"]').click();
            await expect(page.locator('#nlPersonaPanel .nl-persona')).toHaveCount(6);
            expect(await pageText(), 'with all six ways of working drawn').not.toMatch(/admin|managers decide/i);
        });
    }
});

// THE STANDARD LOST-SESSION CARD (the 22 Nov 2026 review): v26.48 gave every page a card that keeps the member's name and
// says why they are being asked; New link passed its own `signIn`, which replaced that card whole, and showed a blank one
// asking for grade and name again with no reason — the state that review said "read like a fault". Outside the
// describe above: its pinned clock suppresses the page-ready mark this waits for (helpers.js → waitForPageSettled).
test('a session lost mid-visit brings the standard card: the reason, the name kept, and what the page is', async ({ page }) => {
    await seedSession(page, 'G. Miller');
    await page.addInitScript(() => { const w = /** @type {any} */ (window); w.__E2E = { ...(w.__E2E || {}), authUser: true }; });
    await page.goto('/newlink.html');
    await expect(page.locator('#nlStatus .nl-counts')).toBeVisible();
    await waitForPageSettled(page);
    await page.evaluate(() => /** @type {any} */ (window).__E2E.revokeAuth());
    const card = page.locator('#loginOverlay');
    await expect(card).toBeVisible({ timeout: 8000 });
    await expect(card.locator('#loginNotice')).toHaveText('You’ve been signed out on this device. Sign in again to carry on.');   // page-session.js SIGNED_OUT_NOTICE
    await expect(card.locator('.login-about-line').first()).toContainText(`${NAME} is the new link`);
    await expect(card).toContainText('G. Miller');
});

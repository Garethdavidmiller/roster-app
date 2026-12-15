// @ts-check
/**
 * newlink.spec.js — the new link page (newlink.html): the three shortlisted proposals, presented evenly, to every colleague
 * on a normal CEA contract and the managers (open since v25.60; before that, the admin's and S. Silva's preview).
 *
 * What only a browser can show: that the page REACHES its audience and turns everybody else away, that the two choices on it
 * redraw what they say they do, and that a proposal's weeks are drawn as a proposal. The words and figures themselves
 * are pinned in Node (newlink-render.test.mjs, newlink-data.test.mjs); this drives the real page through them.
 */
import { test, expect, withLinksDesigners, chooseNewLink } from './fixtures.js';
import { collectFatalErrors, isTouchProject, scaleText, seedSession, signInThroughOverlay, waitForPageSettled } from './helpers.js';
import { PACK } from '../newlink-data.js';
import { CONFIG, teamMembers } from '../roster-data.js';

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
    // THE PAGE SPEAKS OF TODAY (owner, 10 Nov 2026): from the link's start with nothing chosen it stops asking for views, so
    // every test reads it on a day it is open — one that needs another day sets its own, which wins.
    test.beforeEach(async ({ page }) => { await page.clock.setFixedTime(new Date('2026-11-16T09:00:00Z')); });

    test('the admin sees the page, the three proposals A to Z, and no recommendation anywhere', async ({ page }) => {
        const errors = collectFatalErrors(page);
        await seedSession(page, 'G. Miller');
        await page.goto('/newlink.html');

        // NO PREVIEW BANNER (owner, 8 Nov 2026: "Remove the preview banner as it will be going live soon"): the admin sees
        // exactly what colleagues do. Who it reaches is auth-policy.js → `newlinkAudience`, held to the roster in Node
        await expect(page.locator('.nl-name-title').first()).toBeVisible();
        await expect(page.locator('#nlPreview, .nl-preview')).toHaveCount(0);
        await expect(page.locator('body')).not.toContainText(/Preview —|Who it would reach/);
        await expect(page.locator('.nl-name-title')).toHaveText(['Balanced V6', 'Level Crossing', 'Middle Ground']);
        await expect(page.locator('#nlStatus')).toContainText('Have your say before the decision is made.');
        // EVENLY: nothing on the page names a recommendation (owner, 2 Nov 2026: "No, three evenly")
        await expect(page.locator('main')).not.toContainText(/recommend/i);
        // what all three share — gains AND costs
        await expect(page.locator('.nl-side--gain li').first()).toBeVisible();
        await expect(page.locator('.nl-side--cost li').first()).toBeVisible();
        expect(errors).toEqual([]);
    });

    // The page passes TODAY to the status line (test audit, 7 Nov 2026). The tenses are renderStatus's unit tests; what only
    // a browser can show is that the page hands it the real date — before this it had no date logic at all, and once the
    // link's start had come it would still have said the link "starts on" it.
    // From the link's start with nothing chosen, the status no longer says nothing is decided (owner, 10 Nov 2026 — below).
    for (const [day, lead, says, never] of /** @type {[string, string, RegExp|null, RegExp][]} */ ([
        ['2026-12-20T09:00:00Z', 'Nothing is decided.', /The new link starts in January\s2027, and today’s link carries on until then\. The new timetable started in December\./, /comes first/],
        ['2027-01-04T09:00:00Z', 'The outcome will be confirmed by Sara Silva.', null, /starts (on|in)|carries on until then|Nothing is decided/],
    ])) {
        test(`the status line on ${day.slice(0, 10)} speaks of the dates as they then are`, async ({ page }) => {
            await page.clock.setFixedTime(new Date(day));
            await seedSession(page, 'G. Miller');
            await page.goto('/newlink.html');
            const status = page.locator('#nlStatus');
            await expect(status).toContainText(lead);
            if (says) await expect(status).toContainText(says);
            await expect(status).not.toContainText(never);
        });
    }

    // AN INSTALLED APP IS NOT RELOADED WHEN IT IS REOPENED (iPhone audit, Nov 2026): iOS keeps it resident for days, and
    // the status was worked out once, at load. It is drawn again whenever the page comes back — and only when the day
    // has moved, so a tile holding focus on a same-day return keeps it.
    test('the status line is drawn again when the page comes back on a later day', async ({ page }) => {
        const setVisibility = (/** @type {'hidden'|'visible'} */ state) => page.evaluate((s) => {
            Object.defineProperty(document, 'visibilityState', { value: s, configurable: true });
            document.dispatchEvent(new Event('visibilitychange'));
        }, state);
        await page.clock.setFixedTime(new Date('2026-12-20T09:00:00Z'));
        await seedSession(page, 'G. Miller');
        await page.goto('/newlink.html');
        const status = page.locator('#nlStatus');
        await expect(status).toContainText('today’s link carries on until then. The new timetable started in December.');

        // The same day: nothing is redrawn, so the tile with focus still has it.
        await status.locator('.nl-name').first().focus();
        await setVisibility('hidden');
        await page.clock.setFixedTime(new Date('2026-12-20T11:00:00Z'));
        await setVisibility('visible');
        await expect(status.locator('.nl-name').first()).toBeFocused();

        // A fortnight later, the link has started: the sentence about it goes — and, with nothing chosen, so does every
        // invitation to have a say (owner, 10 Nov 2026): the status's own, the hint's and the card's.
        await setVisibility('hidden');
        await page.clock.setFixedTime(new Date('2027-01-04T09:00:00Z'));
        await setVisibility('visible');
        await expect(status).not.toContainText(/starts (on|in)|carries on until then|Nothing is decided|Have your say/);
        await expect(status).toContainText('The outcome will be confirmed by Sara Silva.');
        await expect(page.locator('#nlStatusHint')).toHaveText('');
        await expect(page.locator('#nlSayCard')).toBeHidden();
        await expect(status.locator('.nl-name'), 'the tiles are drawn again, and still open their weeks').toHaveCount(3);
        await status.locator('.nl-name').first().click();
        await expect(page.locator('#nlWeeksStatus')).toContainText('Showing Balanced V6’s');
    });

    // ── THE DECIDED STATE AND THE SAFETY NET (owner, 10 Nov 2026: "Add a 'decided' state") ─────────────────────────────
    // The page's own clock, in London: the last minute of December is open, the first of January is not. The rules are
    // statusPhase's unit tests; what only a browser shows is that the page hands it the real date, and that the hint and
    // the Have your say card — the coordinator's, not the status card's — go with it.
    test.describe('on a London clock', () => {
        test.use({ timezoneId: 'Europe/London' });
        for (const [at, open] of /** @type {[string, boolean][]} */ ([['2026-12-31T23:59:00Z', true], ['2027-01-01T00:01:00Z', false]])) {
            test(`with nothing chosen, ${open ? 'the last minute of 2026 still asks for views' : 'the first of January stops asking'}`, async ({ page }) => {
                await page.clock.setFixedTime(new Date(at));
                await seedSession(page, 'G. Miller');
                await page.goto('/newlink.html');
                const status = page.locator('#nlStatus');
                await expect(status.locator('.nl-name')).toHaveCount(3);
                if (open) {
                    await expect(status).toContainText('Nothing is decided.');
                    await expect(status).toContainText('Have your say before the decision is made.');
                    await expect(page.locator('#nlStatusHint')).toHaveText('For discussion, not a decision');
                    await expect(page.locator('#nlSayCard')).toBeVisible();
                } else {
                    await expect(status).toContainText('The outcome will be confirmed by Sara Silva.');
                    await expect(status).not.toContainText(/Nothing is decided|Have your say|has been chosen/);
                    await expect(page.locator('#nlStatusHint')).toHaveText('');
                    await expect(page.locator('#nlSayCard')).toBeHidden();
                }
            });
        }
    });

    // CHOSEN is one line in newlink-config.js; the browser is served a copy with it set (`chooseNewLink`, fixtures.js — every
    // other test is served nothing chosen), so the decided page is driven through the real coordinator.
    test('once a design is chosen the page says so, says when the link starts, and asks for no views', async ({ page }) => {
        chooseNewLink(page, 'Middle Ground');
        await page.clock.setFixedTime(new Date('2026-12-20T09:00:00Z'));
        await seedSession(page, 'G. Miller');
        await page.goto('/newlink.html');
        const status = page.locator('#nlStatus');
        await expect(status).toContainText('Middle Ground has been chosen.');
        await expect(status).toContainText(/The new link starts in January\s2027, and today’s link carries on until then\./);
        await expect(status).not.toContainText(/Nothing is decided|Have your say|a date to be agreed|before the decision is made/);
        await expect(page.locator('#nlStatusHint')).toHaveText('');
        await expect(page.locator('#nlSayCard')).toBeHidden();
        // the three are still there to read, A to Z, each opening its weeks
        await expect(status.locator('.nl-name-title')).toHaveText(['Balanced V6', 'Level Crossing', 'Middle Ground']);
    });

    // "NOT YOUR ROSTER YET" ONLY WHILE IT IS TRUE (15 Dec 2026): with a design chosen, its weeks and the card's hint said it
    // for ever, so from February the top card said the link had started above weeks saying it was not on your roster yet.
    for (const [day, started] of /** @type {[string, boolean][]} */ ([['2026-12-20T09:00:00Z', false], ['2027-02-02T09:00:00Z', true]])) {
        test(`the chosen one's weeks on ${day.slice(0, 10)} say ${started ? 'only that it is the new link' : 'it is not on your roster yet'}`, async ({ page }) => {
            chooseNewLink(page, 'Middle Ground');
            await page.clock.setFixedTime(new Date(day));
            await seedSession(page, 'G. Miller');
            await page.goto('/newlink.html');
            const flag = page.locator('.nl-weeks-one[data-weeks="proposal:MG-26-T8"] .nl-flag');
            await expect(flag).toHaveText(started ? /^\s*(⚠️)?\s*The new link$/ : /The new link — not on your roster yet/);
            await expect(page.locator('#nlWeeksHint')).toHaveText(started ? 'The new link and the other two proposals, week by week'
                : 'The new link and the other two proposals, week by week — not your roster yet');
            await expect(page.locator('.nl-weeks-one[data-weeks="proposal:LC-26-T10"] .nl-flag')).toContainText('A proposal — not your roster');
        });
    }

    // ON PAPER THE CHOSEN ONE IS STILL MARKED (15 Dec 2026): the print rules turned its teal edge grey and dropped its
    // "Chosen" pill's fill, so the three names printed alike.
    test('on paper the chosen name keeps its teal edge and its "Chosen" pill', async ({ page }) => {
        chooseNewLink(page, 'Middle Ground');
        await seedSession(page, 'G. Miller');
        await page.goto('/newlink.html');
        await page.emulateMedia({ media: 'print' });
        // the tile eases its edge colour (a transition on screen): read it once it has settled
        await page.evaluate(() => Promise.all(document.getAnimations().map(a => a.finished.catch(() => {}))));
        // The engine darkens a light edge for paper, so the teal is asked as a COLOUR (some chroma) rather than one exact value.
        const m = await page.evaluate(() => {
            /** Chroma of a computed colour, by drawing it: grey has none. @param {string} c */
            const chroma = (c) => {
                const x = /** @type {CanvasRenderingContext2D} */ (document.createElement('canvas').getContext('2d'));
                x.fillStyle = c; x.fillRect(0, 0, 1, 1);
                const [r, g, b] = x.getImageData(0, 0, 1, 1).data;
                return Math.max(r, g, b) - Math.min(r, g, b);
            };
            const won = getComputedStyle(/** @type {Element} */ (document.querySelector('.nl-name--won')));
            const other = getComputedStyle(/** @type {Element} */ (document.querySelector('.nl-name:not(.nl-name--won)')));
            return { won: chroma(won.borderTopColor), other: chroma(other.borderTopColor), adjust: won.printColorAdjust,
                pill: getComputedStyle(/** @type {Element} */ (document.querySelector('.nl-name-won'))).printColorAdjust };
        });
        expect(m.won, 'the chosen name\'s edge is a colour, the page\'s teal').toBeGreaterThan(40);
        expect(m.other, 'the other two are grey').toBeLessThan(10);
        expect(m.adjust, 'the tile\'s colours print as they are').toBe('exact');
        expect(m.pill, 'the pill\'s fill prints with background graphics off').toBe('exact');
    });

    // ONCE ONE IS CHOSEN IT LEADS (owner, 6 Dec 2026: "Winner leads") — for EACH of the three, as the vote could name any: the
    // titles that spoke of a choice to come speak of it, its tile says so, its weeks open first and say they are the new link,
    // and the other two stay as the record.
    for (const [won, code] of /** @type {const} */ ([['Balanced V6', 'MB-26-V6'], ['Level Crossing', 'LC-26-T10'], ['Middle Ground', 'MG-26-T8']])) {
        test(`${won} chosen: it leads the page, and the other two stay as the record`, async ({ page }) => {
            const errors = collectFatalErrors(page);
            chooseNewLink(page, won);
            await page.clock.setFixedTime(new Date('2026-12-08T09:00:00Z'));
            await seedSession(page, 'G. Miller');
            await page.goto('/newlink.html');
            await expect(page.locator('#nlStatusTitle')).toHaveText(`The new link: ${won}`);
            await expect(page.locator('#nlStatus')).toContainText(`${won} has been chosen.`);
            await expect(page.locator('#nlStatus .nl-name', { hasText: won }).locator('.nl-name-won')).toHaveText('Chosen');
            await expect(page.locator('#nlStatus .nl-name-won')).toHaveCount(1);
            await expect(page.locator('#nlStatus .nl-name--won'), 'its tile is outlined, and no other').toHaveCount(1);
            await expect(page.locator('#nlStatus .nl-name--won .nl-name-title')).toHaveText(won);
            await expect(page.locator('#nlStatus')).toContainText('See the new link as a calendar');
            await expect(page.locator('#nlCommonTitle')).toHaveText('What it means for everyone');
            await expect(page.locator('#nlWeeksHint')).toContainText('The new link and the other two proposals');
            // its weeks first (on a phone, the one shown under the tabs), saying they are the new link
            const shown = page.locator('#nlWeeksPanel .nl-weeks-one.is-chosen');
            await expect(shown.locator('caption')).toContainText(won);
            await expect(shown.locator('.nl-flag')).toHaveText(/The new link — not on your roster yet/);
            await expect(page.locator('#nlWeeksPanel .nl-flag', { hasText: 'A proposal — not your roster' })).toHaveCount(2);
            await expect(page.locator(`#nlWeeksTabs [data-design="proposal:${code}"]`)).toHaveAttribute('aria-pressed', 'true');
            await page.locator('.btn-card-tips[data-card="status"]').click();
            await expect(page.locator('#tipsLbTitle')).toHaveText(`The new link: ${won}`);
            await expect(page.locator('#tipsLightbox')).toContainText(`${won} was chosen as the new link.`);
            expect(errors).toEqual([]);
        });
    }

    test('choosing a way of working shows its sentence and figures; Everything shows all six; pressing again goes back', async ({ page }) => {
        await seedSession(page, 'G. Miller');
        await page.goto('/newlink.html');

        const panel = page.locator('#nlPersonaPanel');
        // nothing chosen: the six short answers
        await expect(panel.locator('.nl-gists li')).toHaveCount(6);

        const earlies = page.locator('[data-persona="earlies"]');
        await earlies.click();
        await expect(earlies).toHaveAttribute('aria-pressed', 'true');
        await expect(earlies).toBeFocused();   // the redraw keeps focus on the pressed tile
        await expect(panel.locator('.nl-persona')).toHaveCount(1);
        await expect(panel.locator('.nl-persona-h')).toHaveText(/If you prefer earlies/);
        await expect(panel.locator('thead th')).toHaveText(['Today', 'Balanced V6', 'Level Crossing', 'Middle Ground']);
        await expect(panel.locator('.nl-best').first()).toBeVisible();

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

    test('the weeks are drawn as a proposal, 26 to a design: one at a time on a phone, all three side by side when wide', async ({ page }) => {
        await seedSession(page, 'G. Miller');
        await page.goto('/newlink.html');

        const weeks = page.locator('#nlWeeksPanel');
        await expect(weeks.locator('.nl-weeks-one')).toHaveCount(3);
        const chosen = weeks.locator('.nl-weeks-one.is-chosen');
        await expect(chosen.locator('.nl-flag')).toHaveText(/A proposal — not your roster/);
        // the first A to Z, never the recommendation — the page presents the three evenly
        await expect(chosen.locator('caption')).toContainText('Balanced V6');
        await expect(chosen.locator('tbody tr')).toHaveCount(26);
        await expect(chosen.locator('tbody tr.nl-wk-cover')).toHaveCount(5);
        // numbered, never dated
        await expect(chosen.locator('tbody th').first()).toHaveText('1');
        // the key comes before the weeks, and says Sunday is overtime
        await expect(page.locator('#nlWeeksKey')).toContainText('Sunday shifts are overtime');
        const keyBox = await page.locator('#nlWeeksKey').boundingBox();
        const panelBox = await weeks.boundingBox();
        expect(keyBox && panelBox && keyBox.y < panelBox.y).toBe(true);
        // each swatch wears its cells' edge and fill — a `border` shorthand after the kind's colour once reset it to the text
        // colour. Satin draws the edge as an inset shadow (Satin only since 2.3), so both are compared as drawn.
        for (const kind of ['early', 'late']) {
            const edge = (/** @type {string} */ sel) => page.locator(sel).first().evaluate(n => { const c = getComputedStyle(n); return `${c.boxShadow} | ${c.backgroundColor}`; });
            expect(await edge(`#nlWeeksKey .nl-swatch.nl-d--${kind}`), kind).toBe(await edge(`#nlWeeksPanel .is-chosen td.nl-d--${kind}`));
        }

        if (!(await page.locator('#nlWeeksTabs').isVisible())) {
            // WIDE ENOUGH FOR THREE: side by side, no tabs — no proposal gets the first look (the widths are the next test's)
            await expect(page.locator('#nlWeeksTabs')).toBeHidden();
            const boxes = await Promise.all((await weeks.locator('.nl-weeks-one').all()).map(b => b.boundingBox()));
            expect(boxes.every(b => b && Math.abs(b.y - /** @type {any} */ (boxes[0]).y) < 2)).toBe(true);
            expect(boxes.map(b => b?.x)).toEqual([...boxes.map(b => b?.x)].sort((a, b) => (a ?? 0) - (b ?? 0)));
            // THE LEFT-HAND GRID IS BALANCED V6 (owner, 8 Nov 2026: "make the balanced v5 option as the left hand grid on
            // desktop. I must not be seen to be favouring my designs over Sara's"). A to Z puts it there; this keeps it there
            const grids = await Promise.all((await weeks.locator('.nl-weeks-one').all())
                .map(async g => ({ x: (await g.boundingBox())?.x ?? 0, name: await g.locator('caption').innerText() })));
            expect(grids.sort((a, b) => a.x - b.x)[0].name).toContain('Balanced V6');
            return;
        }
        // A PHONE: the chosen one only, under tabs that change it
        await expect(weeks.locator('.nl-weeks-one:not(.is-chosen)').first()).toBeHidden();
        await page.locator('[data-design="proposal:LC-26-T10"]').click();
        await expect(page.locator('[data-design="proposal:LC-26-T10"]')).toHaveAttribute('aria-pressed', 'true');
        await expect(page.locator('[data-design="proposal:LC-26-T10"]')).toBeFocused();
        await expect(chosen.locator('caption')).toContainText('Level Crossing');
        await expect(chosen.locator('tbody tr')).toHaveCount(26);
        // ...and the tabs stay in reach while the weeks scroll beneath them (a card with `overflow: hidden` would let
        // them scroll away — the cascade decides this, so only a browser can see it)
        await chosen.locator('tbody tr').nth(18).scrollIntoViewIfNeeded();
        await page.evaluate(() => window.scrollBy(0, 200));
        const tabs = await page.locator('#nlWeeksTabs').boundingBox();
        expect(tabs && tabs.y >= -1 && tabs.y < 4).toBe(true);
    });

    // ALL THREE SIDE BY SIDE ONLY WHERE THEY FIT (15 Dec 2026). From 1280px the menu stays open and a computer's text steps up,
    // and the three grids lost Saturday to a sideways scroll nothing said was there (289px or 318px for a 342px grid). Three
    // stand side by side only where the CARD holds three; otherwise one at a time under its tabs. At every width, no grid
    // scrolls sideways at the normal text size: phone widths from 360px up, every computer width.
    test('the weeks: no grid is cut off at any width — three side by side where they fit, one at a time where they do not', async ({ page }, info) => {
        test.skip(isTouchProject(info), 'window widths');
        await seedSession(page, 'G. Miller');
        for (const [width, three] of /** @type {[number, boolean][]} */ ([[1024, true], [1180, true], [1280, false], [1366, false], [1920, true]])) {
            await page.setViewportSize({ width, height: 900 });
            await page.goto('/newlink.html');
            await expect(page.locator('.nl-weeks-one')).toHaveCount(3);
            const m = await page.evaluate(() => ({
                tabs: !!document.getElementById('nlWeeksTabs')?.getClientRects().length,
                grids: [...document.querySelectorAll('.nl-weeks-one')].filter(e => e.getClientRects().length)
                    .map(e => { const w = /** @type {HTMLElement} */ (e.querySelector('.nl-weeks-wrap')); return w.scrollWidth - w.clientWidth; }),
            }));
            expect(m.grids, `${width}px: ${three ? 'three' : 'one'} shown`).toHaveLength(three ? 3 : 1);
            expect(m.tabs, `${width}px: the tabs ${three ? 'step aside' : 'choose the one'}`).toBe(!three);
            for (const over of m.grids) expect(over, `${width}px: a grid is cut off by ${over}px`).toBeLessThanOrEqual(0);
        }
        // RULE 2 ON SCREEN (newlink-render.js): the weeks sit in a dashed frame no roster wears (an outline: Satin draws no grey border)
        expect(await page.locator('.nl-weeks-one.is-chosen .nl-weeks-wrap').evaluate(e => getComputedStyle(e).outlineStyle)).toBe('dashed');
    });

    test('a label that wraps does not knock its tile out of line: the names share a foot, the seven icons a line', async ({ page }) => {
        // Desktop audit, Nov 2026: "Common Ground" wraps at every desktop width, so its "See its weeks" sat 18px lower than
        // its neighbours'; at 1024 "Swap for overtime" wraps, and its emoji rose above the other six.
        await seedSession(page, 'G. Miller');
        for (const width of [1024, 1366]) {
            await page.setViewportSize({ width, height: 900 });
            await page.goto('/newlink.html');
            await expect(page.locator('.nl-name-title')).toHaveCount(3);
            const feet = await page.locator('.nl-name-go').evaluateAll(els => els.map(e => Math.round(e.getBoundingClientRect().bottom)));
            expect(new Set(feet).size, `at ${width}px the three "See its weeks" sit on one line: ${feet}`).toBe(1);
            const icons = await page.locator('.nl-tile-icon').evaluateAll(els => els.map(e => Math.round(e.getBoundingClientRect().top)));
            expect(icons.length, 'the seven ways of working').toBe(7);
            expect(new Set(icons).size, `at ${width}px the seven icons share one line: ${icons}`).toBe(1);
        }
    });

    // A FIGURE NEVER RUNS INTO THE NEXT COLUMN (bug check, 9 Nov 2026). "£140 more" is held together by a no-break space, so
    // at 320px — or on a phone with its text made larger, which multiplies every size and leaves the width alone — it could
    // not wrap, and ran 7px into "£130 more". Since figureText (newlink-render.js) each held run is one inline-block that
    // takes a line of its own, whole, and wraps inside itself only when even that line is too narrow.
    // NOR DOES ANYTHING ELSE (the large-text check, 9 Nov 2026; owner: "OK"). At 1.3 times the text a figure heading
    // ("BALANCED") was wider than its column, and a time in the 26 weeks wider than its day, both running into the next; at
    // 320px the pack's rows were cut off at the card's edge. The headings now break at soft hyphens, the 26 weeks scroll
    // sideways inside their frame — and only there: the page itself never does — and the pack's rows give way.
    // Each half is pinned: nothing leaves its cell, its card or the screen at 320px, or at 1.3 times the text from 320px to
    // 375px; at 375px at the normal size, where everything fits, no held run is split and the 26 weeks do not scroll.
    // The text is enlarged as Android enlarges it (helpers.js → scaleText): every size once, the width left alone.
    test('a phone\'s larger text runs nothing into its neighbour or off the screen, and the 26 weeks scroll rather than overlap', async ({ page }) => {
        await seedSession(page, 'G. Miller');
        const open = async (/** @type {number} */ width) => {
            await page.setViewportSize({ width, height: 900 });
            await page.goto('/newlink.html');
            await expect(page.locator('.nl-name-title')).toHaveCount(3);
            await page.locator('[data-persona="all"]').click();
            await expect(page.locator('#nlPersonaPanel .nl-persona')).toHaveCount(6);
            await expect(page.locator('#nlWeeksPanel .is-chosen .nl-weeks tbody tr')).toHaveCount(26);
        };
        // every table cell on the page: the figures and their headings, and the chosen proposal's 26 weeks
        const CELLS = '#nlPersonaPanel .nl-fig td, #nlPersonaPanel .nl-fig th, #nlWeeksPanel .is-chosen .nl-weeks td, #nlWeeksPanel .is-chosen .nl-weeks th';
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
        const weeksScroll = () => page.locator('#nlWeeksPanel .is-chosen .nl-weeks-wrap').evaluate(w => w.scrollWidth - w.clientWidth);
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
        expect(await page.locator('#nlWeeksPanel .is-chosen .nl-weeks-wrap').evaluate(w => { w.scrollLeft = 1e6; return w.scrollLeft; }),
            'the frame scrolls to its last day').toBeGreaterThan(0);
        await open(375);
        expect(await weeksScroll(), 'at 375px at the normal size the 26 weeks fit, so nothing moved').toBe(0);
        const runs = page.locator('#nlPersonaPanel .nl-nb');
        expect(await runs.count(), 'premise: the figures hold runs of words together').toBeGreaterThan(10);
        expect(await runs.evaluateAll(els => els.filter(e => e.getClientRects().length > 1).map(e => e.textContent)),
            'at 375px every held run fits on one line, so none is split').toEqual([]);
    });

    // A HEADING'S WORD IS CUT AT ITS HYPHEN ONLY WHEN IT MUST (device audit, Dec 2026). The soft hyphens are for larger
    // text, but bare in the heading's line Safari's engine used one at the normal size too: "Level Cross-/ing" on an
    // iPhone, where "Crossing" fitted whole on the next line. Each listed word is one unit now (newlink-render.js →
    // headingText), so at the normal size every word is on one line, and the hyphen still serves where a word cannot
    // fit — 320px with the text 1.3 times larger. Asked of the word's TEXT, by line: an inline-block reports one box
    // however many lines its words take.
    test('a figure heading\'s long word is whole at the normal size, and breaks at its hyphen only where it cannot fit', async ({ page }) => {
        await seedSession(page, 'G. Miller');
        const linesOf = () => page.locator('#nlPersonaPanel .nl-fig thead .nl-word').evaluateAll(words => words.map(w => {
            const r = document.createRange(); r.selectNodeContents(w);
            return [w.textContent?.replace(/­/g, ''), new Set([...r.getClientRects()].map(x => Math.round(x.top))).size];
        }));
        for (const [width, k] of [[360, 1], [375, 1], [390, 1], [320, 1.3]]) {
            await page.setViewportSize({ width, height: 900 });
            await page.goto('/newlink.html');
            await page.locator('[data-persona="earlies"]').click();
            await expect(page.locator('#nlPersonaPanel .nl-fig')).toHaveCount(1);
            if (k !== 1) await scaleText(page, k);
            const lines = Object.fromEntries(await linesOf());
            expect(Object.keys(lines).sort(), 'premise: the three listed words are in the headings').toEqual(['Balanced', 'Crossing', 'Middle']);
            if (k === 1) expect(lines, `at ${width}px at the normal size no heading word is cut`).toEqual({ Balanced: 1, Crossing: 1, Middle: 1 });
            else expect(lines.Crossing, 'at 320px with the text 1.3 times larger, "Crossing" breaks at its hyphen').toBe(2);
        }
    });

    // A SCROLLING FRAME A KEYBOARD CAN REACH (axe scrollable-region-focusable, as Team View's week table): when the 26 weeks
    // are too wide for the screen, Tab reaches the frame and the arrow keys scroll it. It is named for its proposal.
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

    // WINDOWS HIGH CONTRAST (15 Dec 2026): a theme repaints every fill, and the new design drew the best figure's pill and the
    // viewer's ✕ and zoom buttons by fill alone (`border: 0`), so the best figure looked like its neighbours and the buttons
    // were bare glyphs. Each carries a border in the theme's own colours.
    test('in a High Contrast theme the best figure and the viewer\'s buttons keep an edge', async ({ page }) => {
        await servePack(page);
        await seedSession(page, 'G. Miller');
        await page.emulateMedia({ forcedColors: 'active' });
        await page.goto('/newlink.html');
        await page.locator('[data-persona="earlies"]').click();
        const best = page.locator('#nlPersonaPanel .nl-best b').first();
        await expect(best).toBeVisible();
        expect(await best.evaluate(e => getComputedStyle(e).borderTopWidth), 'the best figure').not.toBe('0px');
        await page.locator(`#nlPackList a.nl-file[data-file="${PACK[0].path}"]`).click();
        await expect(page.locator('#pdfViewer')).toHaveClass(/\bopen\b/);
        for (const id of ['#pdfViewerClose', '#pdfViewerZoomIn', '#pdfViewerZoomOut']) {
            expect(await page.locator(id).evaluate(e => getComputedStyle(e).borderTopWidth), id).not.toBe('0px');
        }
    });

    test('the 26 weeks\' frame is a named tab stop, so a keyboard can scroll it', async ({ page }) => {
        await seedSession(page, 'G. Miller');
        await page.goto('/newlink.html');
        const frame = page.locator('#nlWeeksPanel .is-chosen .nl-weeks-wrap');
        await expect(frame).toHaveAttribute('tabindex', '0');
        await expect(frame).toHaveAttribute('role', 'group');
        await expect(frame).toHaveAttribute('aria-label', /^Balanced V6’s 26 weeks$/);
    });

    // ── THE PACK OPENS ON THE PAGE, IN THE APP'S PDF VIEWER (owner, 10 Nov 2026) ─────────────────────────────────────
    // "The pdfs on the new links page don't have a close button like the huddle pdf does. This is particularly an issue on
    // iphone": an app installed from the github.io address opened them in its own window, where an iPhone has no way back.
    // They now open in pdf-viewer.js — drawn by the vendored PDF.js, in a panel with a ✕. The files are served here from
    // the repository itself (the real PDFs), so the test needs no network and reads exactly what the mirror serves.
    const MIRROR_PACK = 'https://garethdavidmiller.github.io/roster-app/docs/links-26/';
    /** Serve the pack's address from the repository; `answer` may replace a file's response. @param {import('@playwright/test').Page} page */
    async function servePack(page, answer = /** @type {null|((route: import('@playwright/test').Route) => Promise<void>)} */ (null)) {
        await page.route(`${MIRROR_PACK}**`, async (route) => {
            if (answer) return answer(route);
            const path = decodeURIComponent(new URL(route.request().url()).pathname.replace('/roster-app/', ''));
            return route.fulfill({ path, contentType: 'application/pdf', headers: { 'access-control-allow-origin': '*' } });
        });
    }
    /**
     * Console errors — a CSP refusal (eval, a worker, the fetch) is logged there, not thrown. The page's own Firebase reads
     * are left out: with no emulator behind them they answer 404 here (the member's password status), nothing to do with
     * the viewer. @param {import('@playwright/test').Page} page
     */
    function consoleErrors(page) {
        /** @type {string[]} */ const errs = [];
        page.on('console', m => {
            const where = m.location()?.url ?? '';
            if (m.type() === 'error' && !/\.googleapis\.com\//.test(where)) errs.push(`${m.text()} — ${where}`);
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

    test('the pack: every file is listed, a real link to where docs/ is served', async ({ page }) => {
        await seedSession(page, 'G. Miller');
        await page.goto('/newlink.html');
        const links = page.locator('#nlPackList a.nl-file');
        await expect(links).toHaveCount(PACK.length);   // what the generated data lists — since 8 Nov 2026 each shortlisted link's presentation and proposal sheet, and the rules
        for (const a of await links.all()) {
            // Still a real link, so a Ctrl- or middle-click gives a desktop reader a tab of its own.
            await expect(a).toHaveAttribute('href', /^https:\/\/garethdavidmiller\.github\.io\/roster-app\/docs\/links-26\/.+\.pdf$/);
            await expect(a).toHaveAttribute('aria-haspopup', 'dialog');
        }
        await expect(page.locator('#nlPackList')).toContainText('The files open on this page, and need a connection.');
    });

    // A ROW PUTS ITS TAG UNDER ITS NAME (29 Nov 2026 polish): beside it at 320px, "PDF · 15 pages" left "The" alone on the
    // name's first line. Satin's file row (Satin only since 2.3) is a tile, the name, and the tag under it at every width.
    for (const [width, under] of /** @type {const} */ ([[320, true], [390, true]])) {
        test(`a pack file's tag sits ${under ? 'under' : 'beside'} its name at ${width}px`, async ({ page }) => {
            await page.setViewportSize({ width, height: 800 });
            await seedSession(page, 'G. Miller');
            await page.goto('/newlink.html');
            const row = page.locator('#nlPackList a.nl-file').first();
            await expect(row).toBeVisible();
            const at = await row.evaluate((a) => {
                const r = (/** @type {string} */ sel) => /** @type {HTMLElement} */ (a.querySelector(sel)).getBoundingClientRect();
                const name = r('.nl-file-name'), meta = r('.nl-file-meta');
                return { below: meta.top >= name.bottom - 1, nameHeight: name.height, fontSize: parseFloat(getComputedStyle(a).fontSize) };
            });
            expect(at.below, 'where the tag sits').toBe(under);
            expect(at.nameHeight, '"The presentation" on one line').toBeLessThan(at.fontSize * 2);
        });
    }

    // WHERE THEY DIFFER (owner, 12 Nov 2026: the page should show what sets the three apart, which only the comparison PDF did).
    // The words are newlink-data.test.mjs's and newlink-render.test.mjs's; what only a browser shows is the card on the page,
    // its comparison opening HERE like any pack file (newlink-app.js listens on this card's list too), and the layout
    test('where they differ: the three A to Z, better and worse for each, and the comparison opens on the page', async ({ page, context }) => {
        const errors = collectFatalErrors(page);
        await servePack(page);
        await seedSession(page, 'G. Miller');
        await page.goto('/newlink.html');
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

    // SHORT RUN HAS GONE FROM THE PAGE (owner, 8 Dec 2026: "the information about short run being removed from the
    // shortlist and what's changed since short run was shown can go now"): the page leads with the three, and names a
    // proposal that left the shortlist a month ago nowhere.
    test('Short Run, and what changed since it was shown, are gone: the page starts with the three', async ({ page }) => {
        await seedSession(page, 'G. Miller');
        await page.goto('/newlink.html');
        await expect(page.locator('.nl-name-title')).toHaveText(['Balanced V6', 'Level Crossing', 'Middle Ground']);
        await expect(page.locator('#nlChangesCard')).toHaveCount(0);
        await expect(page.locator('body')).not.toContainText(/Short Run/);
        await expect(page.locator('main > .card').nth(1), 'the card after the top is what all three share').toHaveAttribute('id', 'nlCommonCard');
        await expect(page.locator('#nlDifferBody'), 'where they differ starts open: it is what the page was missing').toHaveClass(/\bopen\b/);
    });

    // PAPER HAS NO TAP-TO-EXPAND (17 Nov 2026). The folded card — how the figures are worked out, the method notes among
    // them — printed as its header alone (what had changed since Short Run, folded too, went on 8 Dec 2026). Asked through the cascade under print media, as
    // the Link Designer sheet is: a source scan would answer whether the rule is written, not whether it wins.
    test('on paper the folded cards print open, and their chevrons do not print', async ({ page }) => {
        await seedSession(page, 'G. Miller');
        await page.goto('/newlink.html');
        await expect(page.locator('#nlHowBody'), 'premise: folded on screen').not.toHaveClass(/\bopen\b/);
        await expect(page.locator('#nlHowList li').first()).toBeHidden();
        await page.emulateMedia({ media: 'print' });
        for (const id of ['#nlHowList']) await expect(page.locator(`${id} li`).first(), `${id} on paper`).toBeVisible();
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
        const link = page.locator(`#nlPackList a.nl-file[data-file="${file.path}"]`);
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
        await expect(page.locator('#pdfViewerOutside')).toHaveAttribute('href', MIRROR_PACK + file.path);

        // ZOOM: the page grows and is drawn again, sharper — not the old drawing stretched.
        const before = await pages.first().evaluate(e => e.getBoundingClientRect().width);
        await expect(page.locator('#pdfViewerZoomOut')).toBeDisabled();
        await page.locator('#pdfViewerZoomIn').click();
        await expect(page.locator('#pdfViewerZoomLevel')).toHaveText('150%');
        await expect.poll(() => pages.first().evaluate(e => e.getBoundingClientRect().width)).toBeCloseTo(before * 1.5, -1);
        await expect.poll(() => pages.first().locator('canvas').evaluate((/** @type {HTMLCanvasElement} */ c) => c.width), { timeout: 15_000 })
            .toBeGreaterThanOrEqual(Math.floor(before * 1.5));
        await expect(page.locator('#pdfViewerZoomOut')).toBeEnabled();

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
            await page.locator(`#nlPackList a.nl-file[data-file="${path}"]`).click();
            await expect(page.locator('#pdfViewer')).toHaveClass(/\bopen\b/);
            await expect(pages.first().locator('canvas')).toHaveCount(1, { timeout: 20_000 });
        };
        const slides = PACK.find(f => f.path.startsWith('presentations/'));
        const sheet = PACK.find(f => f.design && !f.path.startsWith('presentations/'));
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
        const files = PACK.slice(-2);
        // The tap is the viewer's: the link's own default — a tab of its own, which in an app installed from the mirror is
        // the trap — is CANCELLED. Asked of the click itself, because whether a stray tab has appeared yet is a matter of
        // timing: counting tabs straight after the viewer opened passed with the cancel deleted (mutation, 10 Nov 2026).
        const cancelled = await page.locator(`#nlPackList a.nl-file[data-file="${files[0].path}"]`).evaluate((a) => {
            const click = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 });
            a.dispatchEvent(click);
            return click.defaultPrevented;
        });
        expect(cancelled, 'a plain tap opens the viewer INSTEAD of the link').toBe(true);
        await expect(page.locator('#pdfViewer')).toHaveClass(/\bopen\b/);
        await page.keyboard.press('Escape');
        await expect(page.locator('#pdfViewer')).not.toHaveClass(/\bvisible\b/);

        await page.locator(`#nlPackList a.nl-file[data-file="${files[1].path}"]`).click();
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
        const [slow, quick] = PACK.filter(f => f.pages > 1).slice(0, 2);
        let release = () => {};
        const held = new Promise(r => { release = () => r(undefined); });
        await servePack(page, async (route) => {
            const path = decodeURIComponent(new URL(route.request().url()).pathname.replace('/roster-app/', ''));
            if (path.endsWith(slow.path)) await held;
            return route.fulfill({ path, contentType: 'application/pdf', headers: { 'access-control-allow-origin': '*' } });
        });
        await seedSession(page, 'G. Miller');
        await page.goto('/newlink.html');
        await page.locator(`#nlPackList a.nl-file[data-file="${slow.path}"]`).click();
        await expect(page.locator('#pdfViewerTitle')).toHaveText(slow.label);
        await page.keyboard.press('Escape');
        await expect(page.locator('#pdfViewer')).not.toHaveClass(/\bvisible\b/);
        await page.locator(`#nlPackList a.nl-file[data-file="${quick.path}"]`).click();
        await expect(page.locator('#pdfViewerSheet .pdf-viewer-page')).toHaveCount(quick.pages, { timeout: 20_000 });
        release();
        await page.waitForTimeout(1500);   // time for the first file to arrive, and to be ignored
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
        await page.locator(`#nlPackList a.nl-file[data-file="${PACK[0].path}"]`).click({ modifiers: ['ControlOrMeta'] });
        await popup;
        await expect(page.locator('#pdfViewer')).not.toHaveClass(/\bopen\b/);
    });

    test('a file that does not arrive says why and offers Try again — which works once it can', async ({ page }) => {
        let fail = /** @type {'gone'|'offline'|null} */ ('offline');
        await servePack(page, async (route) => {
            const cors = { 'access-control-allow-origin': '*' };   // GitHub Pages sends it on every answer, a 404 included
            if (fail === 'gone') return route.fulfill({ status: 404, body: 'Not Found', headers: cors });
            if (fail === 'offline') return route.abort('internetdisconnected');
            const path = decodeURIComponent(new URL(route.request().url()).pathname.replace('/roster-app/', ''));
            return route.fulfill({ path, contentType: 'application/pdf', headers: cors });
        });
        await seedSession(page, 'G. Miller');
        await page.goto('/newlink.html');
        const file = PACK[PACK.length - 1];
        await page.locator(`#nlPackList a.nl-file[data-file="${file.path}"]`).click();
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
        await page.locator(`#nlPackList a.nl-file[data-file="${file.path}"]`).click();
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
        await page.locator(`#nlPackList a.nl-file[data-file="${file.path}"]`).click();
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
        page.on('request', r => { if (/\/pdfjs\/|\/docs\/links-26\//.test(r.url())) asked.push(r.url()); });
        await servePack(page);
        await seedSession(page, 'G. Miller');
        await page.goto('/newlink.html');
        const file = PACK[0];
        await page.locator(`#nlPackList a.nl-file[data-file="${file.path}"]`).click();
        await expect(page.locator('#pdfViewer')).toHaveClass(/\bopen\b/);
        await expect(page.locator('#pdfViewerTitle')).toHaveText(file.label);
        await expect(page.locator('#pdfViewerStatus')).toHaveText(
            'This device’s software is too old to show files inside the app. Use ‘Open the PDF on its own’, below, to read it.');
        await expect(page.locator('#pdfViewerRetry'), 'a Try again would fail the same way').toBeHidden();
        await expect(page.locator('#pdfViewerFoot')).toBeVisible();
        await expect(page.locator('#pdfViewerOutside')).toHaveAttribute('href', MIRROR_PACK + file.path);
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
            await page.locator(`#nlPackList a.nl-file[data-file="${file.path}"]`).click();

            // The FILE opened — every page has its box and the viewer's own status is clear — but this page could not be
            // drawn, and its box says so, with a way to try it again.
            const first = page.locator('#pdfViewerSheet .pdf-viewer-page').first();
            const notice = first.locator('.pdf-viewer-page-failed');
            await expect(notice).toContainText('This page could not be shown.', { timeout: 20_000 });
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
    // bilingual contract who will still have their own links"), nor a CES or a Dispatcher, who have links of their own. The
    // bilingual contract is ALSO made a link designer, on a designer list of its own (the real one is the admin alone),
    // because being a designer must not be a way in either: the gate is the contract, not the Link Designer role.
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
        await expect(card).toContainText('The three shortlisted proposals for the new CEA link');
        await expect(card).toContainText('The page is for colleagues on a normal CEA contract, and the managers.');
        // …and not invited to read the chosen one "beside the other two" (15 Dec 2026): the page is not theirs to read
        await expect(card).not.toContainText('Read it beside');
        await expect(card).toContainText('Colleagues on a bilingual contract, CESs and Dispatchers keep their own links.');
        await expect(card.getByRole('link', { name: '← Back to calendar' })).toHaveAttribute('href', './');
        await expect(page.locator('.nl-name-title, #nlStatusCard, #nlWeeksCard'), 'no proposal is drawn for them').toHaveCount(0);
        await expect(page.locator('#newlinkMain'), 'nothing names the admin, or managers, as deciding').not.toContainText(/admin|managers decide/i);
        // The page is named on the card itself: Satin heads it with the page's tile (satin-common.js → dressDoorHeads).
        await expect(card.locator('.sp-door-head .sp-ptile[data-page="newlink"]')).toBeVisible();
        // A computer wears the menu as a rail beside the page, with no ☰ (Satin; the page is Satin only since 2.3).
        if (await page.locator('#navMenuBtn').isVisible()) await page.locator('#navMenuBtn').click();
        await expect(page.locator('.nav-panel-pill--newlink')).toHaveCount(0);
        await expect(page.locator('#navSignOutBtn')).toBeVisible();
    }
    for (const [who, fits, designer] of /** @type {const} */ ([
        ['a CEA bilingual contract', (/** @type {any} */ m) => m.role === 'CEA' && m.bilingualContract, true],
        ['a CES', (/** @type {any} */ m) => m.role === 'CES', false],
        ['a Dispatcher', (/** @type {any} */ m) => m.role === 'Dispatcher', false],
    ])) {
        test(`${who} signed in is told who the page is for, and never sees the pill`, async ({ page }) => {
            const errors = collectFatalErrors(page);
            const member = someone(who, fits);
            if (designer) await withLinksDesigners(page, ['G. Miller', member]);
            await seedSession(page, member);
            await page.goto('/newlink.html');
            await expectNotForYou(page);
            expect(errors).toEqual([]);
        });
    }

    // ONCE A DESIGN IS CHOSEN THE CARD STILL SAYS WHAT THE PAGE IS, BUT DOES NOT INVITE A COLLEAGUE IT IS NOT FOR TO READ IT
    // (15 Dec 2026): the first line follows the vote, and "Read it beside the other two" sat above "doesn't apply to your contract".
    test('with a design chosen, a colleague it is not for is told which, and not asked to read it beside the other two', async ({ page }) => {
        chooseNewLink(page, 'Middle Ground');
        await seedSession(page, someone('a CES', m => m.role === 'CES'));
        await page.goto('/newlink.html');
        const card = page.locator('#nlNotForYou');
        await expect(card).toContainText('Middle Ground is the new CEA link from January 2027.');
        await expect(card).not.toContainText('Read it beside');
    });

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
            await expect(about).toContainText('The three shortlisted proposals for the new CEA link, to read and compare.');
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

    test('a colleague on a normal CEA contract who signs in on the card reaches the proposals', async ({ page }) => {
        const errors = collectFatalErrors(page);
        await page.goto('/newlink.html');
        await signInThroughOverlay(page, someone('normal CEA contract', m => m.role === 'CEA' && !m.bilingualContract));
        await expect(page.locator('.nl-name-title')).toHaveText(['Balanced V6', 'Level Crossing', 'Middle Ground']);
        await expect(page.locator('#nlNotForYou')).toHaveCount(0);
        expect(errors).toEqual([]);
    });

    // WHO IT IS FOR, since v25.60 (owner, 9 Nov 2026: "send the new links section live for everyone with a cea contract and
    // the managers"): a colleague on a normal CEA contract, in no list of the page's own, and a manager, each from the drawer.
    for (const [who, member] of [
        ['a colleague on a normal CEA contract', someone('normal CEA contract', m => m.role === 'CEA' && !m.bilingualContract)],
        ['a manager', CONFIG.MANAGER_NAMES[0]],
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
            await expect(page.locator('.nl-name-title')).toHaveText(['Balanced V6', 'Level Crossing', 'Middle Ground']);
            expect(errors).toEqual([]);
        });
    }

    test('a name tile opens that proposal\'s weeks, and the two logos do what they say', async ({ page }) => {
        const errors = collectFatalErrors(page);
        await seedSession(page, 'G. Miller');
        await page.goto('/newlink.html');
        // EACH TAP THAT TAKES THE PAGE TO A CARD IS WAITED OUT TO ITS END (flaky under load until 25 Nov 2026). The tile
        // and the "Have your say" link scroll the page SMOOTHLY — measured at 0.8 s on the desktop and 1.2 s on the Pixel
        // — and the assertions after each are true while it is still moving. A tap pressed while the page moves under it
        // can be released over something else, and a click goes to what the press and the release share, so the chevron
        // tapped next was never clicked and its card stayed open. So the wait is for the page to come to REST, never a
        // set time: moved from where it stood at the tap's click, and then still over two frames. Both halves matter —
        // the scroll starts some frames after the click (measured: 70 ms with no movement), and the instant scroll
        // Playwright makes to bring the control into view is over before the click, so neither reads as landed.
        const tapAndLand = async (/** @type {import('@playwright/test').Locator} */ control) => {
            await page.evaluate(() => addEventListener('click', () => { /** @type {any} */ (window).__yAtClick = scrollY; }, { capture: true, once: true }));
            await control.click();
            await expect.poll(() => page.evaluate(() => new Promise((rest) => {
                const y = scrollY;
                requestAnimationFrame(() => requestAnimationFrame(() => rest(y !== /** @type {any} */ (window).__yAtClick && scrollY === y)));
            })), { message: 'the page never came to rest after the tap' }).toBe(true);
        };

        // the tile for Middle Ground opens Middle Ground's weeks, even with the weeks card folded
        await page.locator('#nlWeeksChevron').click();
        await expect(page.locator('#nlWeeksBody')).not.toHaveClass(/\bopen\b/);
        await tapAndLand(page.locator('[data-open-weeks="proposal:MG-26-T8"]'));
        await expect(page.locator('#nlWeeksBody')).toHaveClass(/\bopen\b/);
        await expect(page.locator('#nlWeeksPanel .is-chosen caption')).toContainText('Middle Ground');
        await expect(page.locator('[data-design="proposal:MG-26-T8"]')).toHaveAttribute('aria-pressed', 'true');
        await expect(page.locator('#nlWeeksPanel .is-chosen caption')).toBeInViewport();

        // "Have your say" at the top opens its card, folded or not, and takes the reader there
        await page.locator('#nlSayChevron').click();
        await expect(page.locator('#nlSayBody')).not.toHaveClass(/\bopen\b/);
        await tapAndLand(page.locator('#nlStatus [data-open-card="nlSay"]'));
        await expect(page.locator('#nlSayBody')).toHaveClass(/\bopen\b/);
        await expect(page.locator('#nlSayCard h2')).toBeFocused();
        // who leads the change: Sara Silva, as the RMT rep — never the admin; and how the choice is made is left vague (owner, 4 Nov
        // 2026). Named in full, as colleagues know her, not as the roster spells her (owner, 8 Nov 2026)
        await expect(page.locator('#nlSayList')).toContainText('Tell Sara Silva or your manager what worries you');
        await expect(page.locator('#nlSayList')).toContainText('Sara Silva, the RMT rep, is leading the change.');
        await expect(page.locator('#nlSayCard')).not.toContainText(/admin|managers decide/i);
        await expect(page.locator('#nlSayCard')).toBeInViewport();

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
    // LNK-8). The test above reads only the Have-your-say card, so "The admin will choose one of the three." added after
    // "Nothing is decided." in the status line passed every lane. This reads the page's whole text as it opens and with
    // every way of working drawn in full — the changes, what all three share, the notes, the six personas and all three
    // proposals' weeks are all in it then (the weeks are drawn for all three; the tabs only choose which one shows). No
    // place on it may name the admin now: the preview banner, which told S. Silva "only you and the admin can see this
    // page", went on 8 Nov 2026, so the whole text is read, as the admin and as her.
    for (const reader of ['G. Miller', 'S. Silva']) {
        test(`nothing names the admin, or managers, as the ones who decide — read as ${reader}`, async ({ page }) => {
            await seedSession(page, reader);
            await page.goto('/newlink.html');
            await expect(page.locator('.nl-name-title')).toHaveCount(3);
            const pageText = () => page.evaluate(() => {
                const main = /** @type {HTMLElement} */ (document.getElementById('newlinkMain'));
                return (main.textContent || '').replace(/\s+/g, ' ');
            });
            const opened = await pageText();
            expect(opened, 'premise: the status line, the changes and the notes are on the page').toContain('Nothing is decided.');
            expect(opened, 'as the page opens').not.toMatch(/admin|managers decide/i);

            await page.locator('[data-persona="all"]').click();
            await expect(page.locator('#nlPersonaPanel .nl-persona')).toHaveCount(6);
            expect(await pageText(), 'with all six ways of working drawn').not.toMatch(/admin|managers decide/i);
        });
    }

    test('the admin reaches it from the drawer', async ({ page }) => {
        await seedSession(page, 'G. Miller');
        await page.goto('/admin.html');
        if (await page.locator('#navMenuBtn').isVisible()) await page.locator('#navMenuBtn').click();   // Admin's rail on a computer
        const pill = page.locator('.nav-panel-pill--newlink');
        await expect(pill).toBeVisible();
        await pill.click();
        await expect(page).toHaveURL(/newlink\.html$/);
        await expect(page.locator('.nl-name-title').first()).toHaveText('Balanced V6');
    });

    // S. Silva is the new link's contact (newlink-config.js → CONTACT), and saw the page before colleagues did, in its
    // preview (owner, 4 Nov 2026: "open up the new links page to S. Silva"; CONFIG.NEWLINK_PREVIEW).
    test('S. Silva reaches it from the drawer too, and sees what colleagues do, with no preview banner', async ({ page }) => {
        await seedSession(page, 'S. Silva');
        await page.goto('/admin.html');
        if (await page.locator('#navMenuBtn').isVisible()) await page.locator('#navMenuBtn').click();   // Admin's rail on a computer
        const pill = page.locator('.nav-panel-pill--newlink');
        await expect(pill).toBeVisible();
        await pill.click();
        await expect(page).toHaveURL(/newlink\.html$/);
        await expect(page.locator('.nl-name-title').first()).toHaveText('Balanced V6');
        await expect(page.locator('#nlPreview, .nl-preview')).toHaveCount(0);
    });
});

// THE STANDARD LOST-SESSION CARD (the 22 Nov 2026 review): v26.48 gave every page a card that keeps the member's name and
// says why they are being asked; New link passed its own `signIn`, which replaced that card whole, and showed a blank one
// asking for grade and name again with no reason — the state that review said "read like a fault". Outside the
// describe above: its pinned clock suppresses the page-ready mark this waits for (helpers.js → waitForPageSettled).
test('a session lost mid-visit brings the standard card: the reason, the name kept, and what the page is', async ({ page }) => {
    await seedSession(page, 'G. Miller');
    await page.addInitScript(() => { const w = /** @type {any} */ (window); w.__E2E = { ...(w.__E2E || {}), authUser: true }; });
    await page.goto('/newlink.html');
    await expect(page.locator('.nl-name-title').first()).toBeVisible();
    await waitForPageSettled(page);
    await page.evaluate(() => /** @type {any} */ (window).__E2E.revokeAuth());
    const card = page.locator('#loginOverlay');
    await expect(card).toBeVisible({ timeout: 8000 });
    await expect(card.locator('#loginNotice')).toHaveText('You’ve been signed out on this device. Sign in again to carry on.');   // page-session.js SIGNED_OUT_NOTICE
    await expect(card.locator('.login-about-line').first()).toHaveText('The three shortlisted proposals for the new CEA link, to read and compare.');
    await expect(card).toContainText('G. Miller');
});

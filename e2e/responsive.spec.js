import { test, expect } from './fixtures.js';
import { collectFatalErrors, seedSession, seedMember, DESKTOP_WIDTHS, seedCalendarMember, scaleText, isTouchProject, waitForPageAtRest } from './helpers.js';

// Calendar access
// The Calendar opens only for a signed-in member (the staff PIN, which opened it too from v20.12, was
// retired on 23 Nov 2026), so a spec that simply loads index.html gets the sign-in card and none of
// the roster. Every test in this file is about what the Calendar DOES once it is open, not about the
// gate, so each page starts signed in as a member with no calendar picked (`seedCalendarMember`).
// A test that seeds another session after it wins. The gate itself is calendar-access.spec.js.
test.beforeEach(async ({ page }) => { await seedCalendarMember(page); });


// DESKTOP GEOMETRY (added v14.37)
// The unit/maths suites never see layout; only a rendered viewport catches
// horizontal overflow, off-screen primary content, or CSS-grid column traps.
// These extend the existing paycalc/operations desktop checks (1280/1440px) down
// to 1024px (the desktop breakpoint edge) and out to the calendar, team view and
// signed-in admin — plus a short-height laptop case where sticky chrome and tall
// content most often misbehave. A single horizontal scrollbar is the cheapest,
// most reliable signal that a desktop layout has broken.


// CALENDAR — the most-used page, opened by a signed-in member (the beforeEach above).
for (const width of DESKTOP_WIDTHS) {
    test(`calendar desktop @${width}px: renders, no horizontal overflow`, async ({ page }) => {
        const errors = collectFatalErrors(page);
        await page.setViewportSize({ width, height: 800 });
        await seedMember(page);
        await page.goto('/');
        await expect(page.locator('.month-year')).toBeVisible();
        await expect(page.locator('.calendar-day').first()).toBeVisible();
        const overflow = await page.evaluate(
            () => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        expect(overflow, 'no horizontal overflow on desktop calendar').toBeLessThanOrEqual(1);
        expect(errors, 'Uncaught JS exceptions on desktop calendar').toHaveLength(0);
    });
}

// CALENDAR short height — a 1024×720 laptop. Guards against the sticky header or an
// oversized control row forcing the page wider (or producing a stray scrollbar).
test('calendar desktop @1024×720 (short height): renders, no horizontal overflow', async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 720 });
    await seedMember(page);
    await page.goto('/');
    await expect(page.locator('.month-year')).toBeVisible();
    await expect(page.locator('.calendar-day').first()).toBeVisible();
    const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow, 'no horizontal overflow on a short-height desktop').toBeLessThanOrEqual(1);
});

// THE LAST WEEK OF THE MONTH MUST BE REACHABLE ON A LAPTOP (v23.95)
// The test above has covered 1024×720 since v14.37 and did not catch this, because it asks only
// about HORIZONTAL overflow. Vertically the desktop Calendar was a hard viewport lock
// (`height: 100dvh` + `overflow: hidden`) over a `min-height: 0` flex chain, so the grid's 90px
// row floor pushed the last week past the bottom of a body that could not grow. Measured across
// 520–1080px tall before the fix: unreachable at every height below ~825px. Reported from a real
// Dell laptop, where the month simply stopped mid-week above the legend.
//
// WHAT THIS ASSERTS IS REACHABILITY, NOT A LAYOUT. It does not care whether the page scrolls or
// fits — only that after scrolling to the bottom, the last day cell and the legend are both fully
// on screen. That is the property the member actually needs, and it survives any future change to
// the row floor, the breakpoints or the card padding.
//
// `innerScroll` is the second half and the one that would otherwise pass silently: the old layout
// DID technically let you reach the last week, by scrolling inside `.calendar-container` — a card
// with no visible edge, below a legend that made the page look finished. A scroller nobody can see
// is not reachable, so a non-zero inner scroll height fails here too.
//
// WHAT FAILS THIS AND WHAT DOES NOT, measured with scripts/mutate.mjs rather than guessed:
// restoring `min-height: 0` on the desktop flex chain in index.css fails it, which is the actual
// defect. Restoring the body's `height: 100dvh` + `overflow: hidden`, or the container's
// `overflow-y: auto`, does NOT — with the chain intact the page still scrolls and the month is
// still reachable. That is not a hole in this test; those two lines are not what broke it, and a
// test written to fail on them would be asserting a layout rather than the property.
//
// Both month shapes, because the 6-row month is 90px taller and was the worse case.
for (const [month, when, cells] of [['Sep 2026 (5 rows)', '2026-09-18T09:00:00Z', 35],
                                    ['Aug 2026 (6 rows)', '2026-08-18T09:00:00Z', 42]]) {
    test(`calendar: every week of ${month} is reachable at desktop heights 1080 → 600`, async ({ page }) => {
        await page.clock.setFixedTime(new Date(when));
        await seedMember(page);

        for (const height of [1080, 900, 820, 780, 760, 700, 600]) {
            await page.setViewportSize({ width: 1280, height });
            await page.goto('/');
            await expect(page.locator('.calendar-day').first()).toBeVisible();

            const m = await page.evaluate(() => {
                const days = [...document.querySelectorAll('.calendar-day')];
                const de = document.documentElement;
                window.scrollTo(0, de.scrollHeight - de.clientHeight);
                const container = document.querySelector('.calendar-container');
                return {
                    days: days.length,
                    lastDayGap: Math.round(de.clientHeight - days[days.length - 1].getBoundingClientRect().bottom),
                    legendGap: Math.round(de.clientHeight - document.querySelector('.legend').getBoundingClientRect().bottom),
                    innerScroll: container.scrollHeight - container.clientHeight,
                };
            });

            expect(m.days, `${month} should render ${cells} cells`).toBe(cells);
            expect(m.lastDayGap, `at ${height}px tall the last day of ${month} is still `
                + `${-m.lastDayGap}px below the viewport after scrolling to the bottom`)
                .toBeGreaterThanOrEqual(0);
            expect(m.legendGap, `at ${height}px tall the legend is off screen after scrolling to the bottom`)
                .toBeGreaterThanOrEqual(0);
            expect(m.innerScroll, `at ${height}px tall .calendar-container has ${m.innerScroll}px of its own `
                + 'scroll. The month must be reached by scrolling the PAGE — an inner scroller on a card '
                + 'with no visible edge is how the clipped week hid in the first place')
                .toBe(0);
        }
    });
}

// TEAM VIEW — the wide week grid must scroll INSIDE its wrapper, never widening the
// page. A regression where .team-table-wrap loses overflow-x:auto would push the
// whole document wide; this catches that.
test('team view desktop @1280px: grid renders, table scrolls internally without page overflow', async ({ page }) => {
    const errors = collectFatalErrors(page);
    await page.setViewportSize({ width: 1280, height: 800 });
    await seedMember(page);
    await page.goto('/');
    await expect(page.locator('#teamMemberSelect option').first()).toBeAttached();
    await page.locator('#teamViewBtn').click();
    // calendar-team-view.js renders the week grid into #calendarDisplay.
    await expect(page.locator('.team-table-wrap')).toBeVisible();
    await expect(page.locator('.grade-tab').first()).toBeVisible();
    const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow, 'team table must scroll internally, not overflow the page').toBeLessThanOrEqual(1);
    expect(errors, 'Uncaught JS exceptions in team view').toHaveLength(0);
});

// ADMIN (signed in) — the member selector and override cards must lay out without
// horizontal overflow across the desktop widths: the actual admin working surface, not the
// signed-out page.
for (const width of DESKTOP_WIDTHS) {
    test(`admin desktop @${width}px (signed in): selector + cards reachable, no overflow`, async ({ page }) => {
        const errors = collectFatalErrors(page);
        await page.setViewportSize({ width, height: 900 });
        await seedSession(page, 'G. Miller');   // admin
        await page.goto('/admin.html');
        await expect(page.locator('#loginOverlay')).toBeHidden();
        await expect(page.locator('#fieldMemberTrigger')).toBeVisible();
        const overflow = await page.evaluate(
            () => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        expect(overflow, 'no horizontal overflow on desktop admin').toBeLessThanOrEqual(1);
        expect(errors, 'Uncaught JS exceptions on signed-in admin').toHaveLength(0);
    });
}

// PAY CALCULATOR short height — a 1280×720 laptop. The result card is the primary
// output; on a short viewport it sits below the fold (reached by scrolling), but the
// page itself must not overflow horizontally and the result card must still render.
test('paycalc desktop @1280×720 (short height): result card renders, no horizontal overflow', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    await seedSession(page);
    await page.addInitScript(() => {
        localStorage.setItem('myb_pc_ns_migrated', '1');
    });
    await page.goto('/paycalc.html');
    await expect(page.locator('.result-card')).toBeVisible();
    const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow, 'no horizontal overflow on a short-height paycalc').toBeLessThanOrEqual(1);
});


// ABOUT ON A SMALL TOUCH PHONE: read whole, without scrolling inside itself
for (const [w, h] of [[375, 667], [390, 664]]) {
    test(`About is read whole on a touch phone at ${w}×${h}: its 44px rows do not tip it into a scroll`, async ({ page }, info) => {
        test.skip(!isTouchProject(info), 'the 44px rows are touch-only');
        await page.setViewportSize({ width: w, height: h });
        await seedCalendarMember(page);
        await page.goto('/');
        await expect(page.locator('.calendar-day').first()).toBeVisible();
        await page.locator('.title-icon').first().click();
        const panel = page.locator('#iconLightboxContent');
        await expect(panel).toBeVisible();
        await expect.poll(() => panel.evaluate(c => c.scrollHeight - c.clientHeight)).toBeLessThanOrEqual(0);
        await expect(panel).not.toHaveClass(/\bhas-more\b/);
    });
}

// ADMIN WEEK LABEL at 375px (v18.91)
// The documented primary width, and the one control the whole Change-a-Shift card hangs off. This
// label regressed twice in two versions without anyone noticing: v18.89 reclaimed 14px from the row
// (replacing padding with `gap`) so six cross-month weeks began to ellipsise, and v18.90 then
// collapsed only the SAME-month form — which made today's week look fixed while those six still
// clipped. What gets cut is the trailing 📅, the date picker's only affordance, so the failure is
// silent unless you happen to be on one of those weeks.
//
// Every prior check here was "does the PAGE overflow", which this never triggered — the label
// ellipsises inside its own box, so the page stays clean. Measuring scrollWidth vs clientWidth on
// the element itself is what catches it. 57 weeks covers 13 months, so every cross-month boundary
// (including the long "30 Aug–5 Sep 2026" shape) is exercised.
// ONE real click, then the walk happens INSIDE the page (v21.40). This used to be 57 Playwright
// clicks — 114 protocol round-trips at ~9s per project, which sat close enough to the 30s test
// budget that a loaded CI runner pushed it over: it was the webkit job's one REPEAT offender
// (three red runs, mobile-safari every time), and a retry cannot save it because the retry runs
// on the same busy runner. The loop is safe to move in-page because `shiftWeek` is SYNCHRONOUS —
// the label is rewritten inside the click handler with no awaited step, and `swipeCooldown` only
// arms during a real pointer swipe — so `btn.click()` produces byte-identical label text and the
// scrollWidth read after it forces the same layout Playwright's click path would have measured.
// The first click stays a real one so the button's own wiring keeps a browser-driven check.
test('admin week label fits at 375px for every week across 13 months', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await seedSession(page, 'G. Miller');
    await page.goto('/admin.html');
    await expect(page.locator('#weekNavLabel')).toBeVisible();

    // ONE LINE, NOT MERELY "NOT CUT OFF" (23 Nov 2026): the label now wraps rather than ellipsising, so a
    // label too long for 375px would no longer overflow — it would take a second line and grow the row.
    // THE LINES ARE COUNTED (test audit, 22 Dec 2026). The height stood in for them, against the 44px of a row the
    // label no longer has: Satin's label is 28px on one line and 48px on two, so "over 44px" caught a wrap by 4px and
    // a tighter line height would have let two lines through. The height stays as a second witness. THE WORDS ARE
    // MEASURED, not the box's scroll width: Satin (Admin's only design since 2.9) gives the label a reach 4px past its
    // sides, which the scroll width counts, and draws it unclipped.
    const measure = () => page.evaluate(() => {
        const el = document.getElementById('weekNavLabel');
        const r = document.createRange(); r.selectNodeContents(el);
        const rects = [...r.getClientRects()];
        const sw = Math.ceil(Math.max(0, ...rects.map(x => x.width)));
        return { text: el.textContent, sw, cw: el.clientWidth, h: Math.round(el.getBoundingClientRect().height), lines: new Set(rects.map(x => Math.round(x.top))).size };
    });
    const first = await measure();
    await page.locator('#nextWeekBtn').click();
    const second = await measure();

    // The remaining 55 weeks in one evaluate: measure, click, repeat.
    const rest = await page.evaluate(() => {
        const el  = document.getElementById('weekNavLabel');
        const btn = document.getElementById('nextWeekBtn');
        const out = [];
        for (let i = 0; i < 55; i++) {
            btn.click();
            const r = document.createRange(); r.selectNodeContents(el);
            const rects = [...r.getClientRects()];
            const sw = Math.ceil(Math.max(0, ...rects.map(x => x.width)));
            out.push({ text: el.textContent, sw, cw: el.clientWidth, h: Math.round(el.getBoundingClientRect().height), lines: new Set(rects.map(x => Math.round(x.top))).size });
        }
        return out;
    });

    const overflowing = [first, second, ...rest]
        .filter(r => r.sw > r.cw || r.h > 44 || r.lines !== 1)
        .map(r => `${r.text} (${r.sw}px into ${r.cw}px, ${r.h}px tall, ${r.lines} lines)`);
    expect(overflowing, `week labels that no longer fit one line at 375px:\n${overflowing.join('\n')}`)
        .toEqual([]);
});

// AT 320px THE LABEL TAKES A SECOND LINE RATHER THAN AN ELLIPSIS (owner, 23 Nov 2026). Its box is 120px
// there, and on one line 246 weeks of 261 were cut off ("30 Aug–5 Se…"), hiding which week was being
// edited. Every week of a year: never cut off, and never more than two lines at the normal text size.
test('admin week label at 320px: every week of a year whole, on at most two lines', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 760 });
    // Walked from a year that is not this one, so every label carries its year: the longest each week can be.
    await page.clock.setFixedTime(new Date('2025-06-01T10:00:00Z'));
    await seedSession(page, 'G. Miller');
    await page.goto('/admin.html?date=2026-01-04');
    await expect(page.locator('#weekNavLabel')).toBeVisible();
    await page.locator('#nextWeekBtn').click();   // one real click: the button's own wiring
    const weeks = await page.evaluate(() => {
        const el = document.getElementById('weekNavLabel');
        const btn = document.getElementById('nextWeekBtn');
        const out = [];
        for (let i = 0; i < 52; i++) {
            const range = document.createRange();
            range.selectNodeContents(el);
            const rects = [...range.getClientRects()];
            const tops = [...new Set(rects.map(r => Math.round(r.top)))];
            // The second line's text: what the browser put under the first. A date must never be split across them.
            const second = tops.length < 2 ? '' : (() => {
                const node = /** @type {Text} */ (el.firstChild); const r = document.createRange();
                for (let i = 0; i < node.length; i++) { r.setStart(node, i); r.setEnd(node, i + 1);
                    if (Math.round(r.getBoundingClientRect().top) === tops[1]) return (node.data.slice(i)); }
                return '';
            })();
            // Cut off: the words' widest line wider than the box (Satin's reach makes the box's scroll width 4px wider).
            out.push({ text: el.textContent, cut: Math.max(0, ...rects.map(x => x.width)) > el.clientWidth + 0.5, lines: tops.length, second });
            btn.click();
        }
        return out;
    });
    // Two lines put the YEAR on the second (the range stays whole on the first), or, across New Year, the
    // whole second date. Never half a date.
    const split = weeks.filter(w => w.lines === 2 && !/^(\d{4}|\d{1,2}\s[A-Z][a-z]{2})$/.test(w.second.trim())).map(w => `${w.text} → second line "${w.second}"`);
    expect(split, `week labels split inside a date at 320px:\n${split.join('\n')}`).toEqual([]);
    const bad = weeks.filter(w => w.cut || w.lines > 2).map(w => `${w.text} (${w.cut ? 'cut off' : `${w.lines} lines`})`);
    expect(bad, `week labels cut off, or over two lines, at 320px:\n${bad.join('\n')}`).toEqual([]);
    // (That some weeks NEED the second line at 320px was a premise here until Admin's move to Satin only, 2.9. It is
    // still so in Chromium — 7 of these 52 take two lines, 22 Dec 2026 — but how many is the font's to say, engine by
    // engine, so it is not asked.)
    expect(weeks.length, 'premise: a whole year of weeks was walked').toBe(52);
});

test('admin week label: a week in this year names its year too; at 320px only the year may take a second line', async ({ page }) => {
    // Owner, 10 Dec 2026: "The year is missing from the admin date picker" — every week names its year, as Pay's payslip
    // does. (From 29 Nov 2026 a week in this year named none: "29 Nov–5 Dec", as a colleague says it.)
    await page.setViewportSize({ width: 320, height: 760 });
    await page.clock.setFixedTime(new Date('2026-11-30T10:00:00Z'));
    await seedSession(page, 'G. Miller');
    await page.goto('/admin.html?date=2026-11-30');
    const label = page.locator('#weekNavLabel');
    // Read as text: the label holds its range together with word joiners round the dash.
    const words = () => label.evaluate(el => (el.textContent ?? '').replace(/\u2060/g, '').replace(/\u00a0/g, ' '));
    await expect.poll(words).toBe('29 Nov–5 Dec 2026');
    // The range stays whole: at 320px today's design puts the YEAR on a second line (shortWeekLabel's no-break spaces
    // and word joiners), never half a date; from 375px it is one line.
    const lines = () => label.evaluate(el => {
        const r = document.createRange(); r.selectNodeContents(el);
        const tops = [...new Set([...r.getClientRects()].map(x => Math.round(x.top)))].sort((a, b) => a - b);
        if (tops.length < 2) return [el.textContent];
        // The words on the last line: each character's own box.
        const t = /** @type {Text} */ (el.firstChild); const last = [];
        for (let i = 0; i < (t.textContent ?? '').length; i++) { const c = document.createRange(); c.setStart(t, i); c.setEnd(t, i + 1);
            if (Math.round(c.getBoundingClientRect().top) === tops[tops.length - 1]) last.push(t.textContent?.[i]); }
        return [tops.length, last.join('').trim()];
    });
    const at320 = await lines();
    expect(at320.length === 1 || (at320[0] === 2 && at320[1] === '2026'), `at 320px one line, or the year alone on the second: ${JSON.stringify(at320)}`).toBe(true);
    await page.setViewportSize({ width: 375, height: 812 });
    await expect.poll(async () => (await lines()).length, { message: 'one line at 375px' }).toBe(1);
    await page.goto('/admin.html?date=2027-03-01');
    await expect.poll(words).toBe('28 Feb–6 Mar 2027');
});

// The week across New Year names the year it STARTS in (18 Nov 2026): "27 Dec–2 Jan 2027" put
// 27 December in 2027. A fixed date, because the walk above starts from today and a year whose
// 1 January is a Sunday has no week that spans the two.
test('admin week label across New Year names the year it starts in, and still fits at 375px', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await seedSession(page, 'G. Miller');
    await page.goto('/admin.html?date=2026-12-28');
    const label = page.locator('#weekNavLabel');
    await expect(label).toHaveText('27 Dec 2026–2 Jan');
    // The words, not the box's scroll width, which counts Satin's reach 4px past its sides (Admin's only design since 2.9).
    const fit = await label.evaluate(el => { const r = document.createRange(); r.selectNodeContents(el);
        return { sw: Math.ceil(Math.max(0, ...[...r.getClientRects()].map(x => x.width))), cw: el.clientWidth }; });
    expect(fit.sw, `the New Year label ellipsises at 375px (${fit.sw}px into ${fit.cw}px)`).toBeLessThanOrEqual(fit.cw);
});

// THE OPERATIONS DATE FIELDS SIT BESIDE THEIR FILE BUTTON (24 Nov 2026)
// Every Operations date writes the short month ("Wed 20 May 2026") and shares ONE line with its file
// button from 360px: for two days (v26.55) the full month took a line of its own and each card stacked
// its controls one per line, which the owner asked to reverse. On the Weekly Roster the week and its button
// are a row of their own inside the card's, under the roster-type menu on a phone (operations.css →
// .roster-upload-row). The longest case is MEASURED, not guessed: over every date of 2026–27 in Inter at
// weights 400–600, "Wed 20 May" is the widest and "Sat 30 May" the widest week-ending (review, 24 Nov
// 2026: the test had used Wed 30 Sep, about 3px narrower). Set through the field's own `change` (the path a pick takes), at the narrowest phone, the commonest iPhone, the e2e
// phone and under 1.5× text: the words stay inside the field, the field inside its row, and the button never
// covers it. At 320px, or under 1.5× text, the row wraps; that is the fallback, not the layout.
test('operations date fields: each sits beside its file button, and no field is clipped or covered', async ({ page }) => {
    await page.addInitScript(() => { /** @type {any} */ (window).__E2E = { authUser: true, docs: [] }; });
    await seedSession(page, 'G. Miller');
    await page.goto('/operations.html');
    await expect(page.locator('#huddleBody .date-trigger')).toBeAttached();
    await page.evaluate(() => {
        for (const id of ['huddleBody', 'circularUploadBody', 'newsletterUploadBody', 'rosterUploadBody']) /** @type {HTMLElement|null|undefined} */ (document.getElementById(id)?.closest('.card, .content-card')?.querySelector('.collapse-chevron:not(.open)'))?.click();
        for (const [id, iso] of [['huddleDate', '2026-05-20'], ['circularDate', '2026-05-20'], ['newsletterDate', '2026-05-20'], ['rosterWeekEnding', '2026-05-30']]) {
            const el = /** @type {HTMLInputElement} */ (document.getElementById(id));
            el.value = iso;
            el.dispatchEvent(new Event('change', { bubbles: true }));
        }
    });
    for (const [width, scale] of [[320, 1], [360, 1], [375, 1], [393, 1], [320, 1.5]]) {
        await page.setViewportSize({ width, height: 900 });
        if (scale !== 1) await scaleText(page, scale);
        const fields = await page.evaluate(() => {
            /** How much wider the two could be and still share the line. @param {Element} date */
            const spareRoom = date => {
                const row = /** @type {HTMLElement} */ (date.parentElement), cs = getComputedStyle(row);
                const both = [date, row.querySelector('.huddle-file-label')].map(e => /** @type {HTMLElement} */ (e)), was = both.map(e => e.style.cssText);
                for (const e of both) { e.style.flex = 'none'; e.style.width = 'max-content'; }
                const need = both.reduce((sum, e) => sum + e.getBoundingClientRect().width, parseFloat(cs.columnGap));
                both.forEach((e, i) => { e.style.cssText = was[i]; });
                return row.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) - need;
            };
            return [...document.querySelectorAll('.huddle-row > .date-trigger')].map(t => {
                const tr = t.getBoundingClientRect(), row = /** @type {HTMLElement} */ (t.parentElement).getBoundingClientRect();
                const btn = /** @type {HTMLElement} */ (t.parentElement).querySelector('.huddle-file-label')?.getBoundingClientRect();
                return {
                    text: t.textContent,
                    spoken: t.getAttribute('aria-label') ?? '',
                    clipped: t.scrollWidth > t.clientWidth + 1,
                    outside: tr.left < row.left - 1 || tr.right > row.right + 1,
                    covered: !!btn && btn.left < tr.right - 1 && btn.right > tr.left + 1 && btn.top < tr.bottom - 1 && btn.bottom > tr.top + 1,
                    oneLine: !!btn && Math.abs(btn.top - tr.top) < 2 && btn.left >= tr.right,
                    // Satin (only, since 2.5) stacks the two at full width where one line would squeeze the date.
                    stacked: !!btn && btn.top >= tr.bottom - 1 && Math.abs(btn.left - tr.left) < 2 && Math.abs(btn.right - tr.right) < 2,
                    spare: spareRoom(t),
                };
            });
        });
        expect(fields.map(f => f.text), 'four short dates: the three documents, then the roster week')
            .toEqual(['Wed 20 May 2026', 'Wed 20 May 2026', 'Wed 20 May 2026', 'Sat 30 May 2026']);
        for (const f of fields) expect(f.spoken, 'the spoken name contains the words on the button (Label in Name)').toContain(f.text);
        const broken = fields.filter(f => f.clipped || f.outside || f.covered)
            .map(f => `"${f.text}"${f.clipped ? ' runs out of its box' : ''}${f.outside ? ' leaves its row' : ''}${f.covered ? ' is covered by its button' : ''}`);
        expect(broken, `at ${width}px and ${scale}× text:\n  ${broken.join('\n  ')}`).toEqual([]);
        // FROM 360px AT THE NORMAL SIZE THE TWO SHARE ONE LINE — the owner's rule (operations.md). Below it, or under
        // larger text, they may stack at the row's full width instead (Satin's well) — never a button left half beside a
        // squeezed date. v29.22 loosened this to "a line OR a clean stack" at every width, and every upload card stacked
        // at 360 for three weeks with the test green (B5, 16 Dec 2026): so at 360+ it is a line, and nothing else.
        if (width >= 360 && scale === 1) {
            expect(fields.map(f => f.oneLine), `at ${width}px each date shares ONE line with its file button (operations.md: "from 360px")`)
                .toEqual([true, true, true, true]);
            // The 📅 is a few pixels wider on some machines, so a line that only just fits here is two on a phone (28 Dec 2026).
            expect(Math.min(...fields.map(f => f.spare)), `at ${width}px a date and its file button have 2px to spare`).toBeGreaterThanOrEqual(2);
        } else {
            expect(fields.map(f => f.oneLine || f.stacked), `at ${width}px and ${scale}× text each date and its file button share a line or stack cleanly`)
                .toEqual([true, true, true, true]);
        }
    }
});

// THE WEEKLY ROSTER CARD IS ONE OF THE UPLOAD CARDS (owner, 24 Nov 2026)
// "The weekly roster upload card is now not consistent with the other upload cards." Its roster-type menu
// was 40px in bold beside 44px regular fields, took a line of its own at every width (a one-class rule lost
// `width: auto` to the page's later field rule), and its button said "Choose PDF" where the others say
// "Choose file". Pinned: every control in the five upload rows is the same height; the menu's words weigh
// what the date's do; the file buttons all say "Choose file" but the leave sheet's; on a wide card the menu,
// week and button share ONE line; on a phone the week keeps its button beside it — the three never split
// with the button alone (what the menu did at 390px before the week and button were grouped).
test('operations upload cards: the Weekly Roster card\'s controls match the others at every width', async ({ page }) => {
    await seedSession(page, 'G. Miller');
    await page.goto('/operations.html');
    await expect(page.locator('#rosterTypeTrigger')).toBeAttached();
    await page.evaluate(() => {
        for (const id of ['huddleBody', 'circularUploadBody', 'newsletterUploadBody', 'rosterUploadBody']) /** @type {HTMLElement|null|undefined} */ (document.getElementById(id)?.closest('.card, .content-card')?.querySelector('.collapse-chevron:not(.open)'))?.click();
    });
    for (const width of [360, 390, 768, 1280]) {
        await page.setViewportSize({ width, height: 900 });
        const m = await page.evaluate(() => {
            const box = (/** @type {Element|null} */ el) => { const r = /** @type {Element} */ (el).getBoundingClientRect(); return { top: Math.round(r.top), left: Math.round(r.left), right: Math.round(r.right), h: Math.round(r.height) }; };
            const controls = [...document.querySelectorAll('#huddleUploadCard .huddle-row > :is(.date-trigger, .huddle-file-label), #rosterUploadCard :is(.fieldpick, .date-trigger, .huddle-file-label)')];
            const menu = document.getElementById('rosterTypeTrigger');
            const week = document.querySelector('#rosterUploadCard .date-trigger');
            const file = document.querySelector('#rosterUploadCard .huddle-file-label');
            return {
                heights: controls.map(c => `${c.id || c.className.split(' ')[0]} ${box(c).h}`),
                weights: [getComputedStyle(/** @type {Element} */ (menu)).fontWeight, getComputedStyle(/** @type {Element} */ (week)).fontWeight],
                labels: [...document.querySelectorAll('#huddleUploadCard, #circularUploadCard, #newsletterUploadCard, #rosterUploadCard')].map(c => c.querySelector('.huddle-file-label')?.textContent?.trim()),
                menu: box(menu), week: box(week), file: box(file),
            };
        });
        expect(new Set(m.heights.map(h => h.split(' ').pop())), `at ${width}px every upload control is one height: ${m.heights.join(', ')}`).toEqual(new Set(['44']));
        expect(m.weights[0], 'the menu\'s words weigh what the date\'s do').toBe(m.weights[1]);
        expect(m.labels, 'every document and roster file button says the same thing').toEqual(['Choose file', 'Choose file', 'Choose file', 'Choose file']);
        // Satin (only, since 2.5): the three share a line where the card is wide enough; else the menu takes the row above
        // at the row's full width, and the week keeps its button beside it — at every width here, 360px included (the
        // owner's "from 360px"; the clean-stack fallback this once accepted belongs to 320px only).
        const beside = Math.abs(m.week.top - m.file.top) < 2;
        expect(beside, `at ${width}px the week keeps its file button beside it`).toBe(true);
        const menuInLine = Math.abs(m.menu.top - m.week.top) < 2;
        const menuAbove = m.menu.top + m.menu.h <= m.week.top + 1 && Math.abs(m.menu.left - m.week.left) < 2 && Math.abs(m.menu.right - m.file.right) < 2;
        expect(menuInLine || menuAbove, `at ${width}px the menu shares the line or spans the row above`).toBe(true);
    }
});

// Team View counts as a usable open (v21.37; App Speed review, Oct 2026)
// Team View is a BOOT surface for anybody who left the app on it, and its opens belong in "Usable"
// like the Calendar's. It once recorded only part of the start ladder; the ladder is retired, and
// what is left to pin is the `ready` mark itself.
//
// IT MUST BE A RESTORE, NOT A CLICK. Clicking into Team View from the Calendar passes on the
// Calendar's own mark. Seeding `myb_team_view` makes Team View the boot surface, so the Calendar
// never renders and the mark can only come from the path under test.
test('team view restored at boot marks the page usable', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await seedMember(page);
    await page.addInitScript(() => localStorage.setItem('myb_team_view', '1'));
    await page.goto('/');
    await expect(page.locator('.team-table-wrap')).toBeVisible();

    await expect.poll(async () => page.evaluate(() =>
        performance.getEntriesByType('mark').map(m => m.name)
    ), { message: 'a Team View boot must record the ready mark once its grid is on screen' })
        .toContain('myb-page-ready');
});

// THE RECORDED-DATES ROW KEEPS ITS CONTROLS (v23.72)
// Owner bug report, with a screenshot: on the Admin page's "Recorded Annual Leave dates" list, the
// row for a long range put its ✕ on a SECOND LINE, under the date, with the day-count chip shoved
// out to the right edge. The row went from 46px to 72px and the delete control was orphaned
// beneath the thing it deletes.
//
// The cause was `flex-wrap: wrap` on `.al-period-row`, and it is worth stating because the CSS
// looked correct: `.al-period-dates` carried `min-width: 0` and an ellipsis, with a comment
// promising a long range would ellipsise "instead of forcing the row wider than the card". It
// never could. A flex container breaks LINES on its items' hypothetical sizes — before any
// shrinking runs — so the dates span asked for its full content width, the chip and the 44px
// button no longer fit beside it, and the button wrapped. The shrink that would have triggered the
// ellipsis never happened. Measured on the real card: broken at 360px at the DEFAULT text size,
// and at 412px from Android's "Largest" upward.
//
// WHY THIS IS AN E2E AND NOT A UNIT TEST: nothing about it is visible to JSDOM. The markup was
// always correct — three children in the right order with the right classes — and every existing
// suite stayed green while the row was visibly broken on a phone. Only a real engine laying out
// real CSS at a real width can see it.
//
// IT DRIVES THE REAL RENDERER. `admin-booked-periods.js` imports only `leave-year.js` (`carriedFrom`),
// and takes every page handle injected, so the page can build it with the REAL formatters, the REAL
// period merger and the REAL month abbreviations, and render into the REAL box on the REAL page.
// Hand-writing the row's HTML here would have pinned this guard to a copy of the markup that could
// drift out from under it — and the unit suite does not assert those class names, so nothing would
// have caught the drift.
test('recorded-dates rows keep the chip and ✕ on the row, at every width and text size', async ({ page }) => {
    await seedSession(page, 'G. Miller');
    await page.goto('/admin.html');
    await expect(page.locator('#alBookedBox')).toBeAttached();

    // 360px is the narrowest phone this app supports; 412px is the owner's Android. Larger text is
    // SIMULATED as Android does it: every used font size in the list is multiplied, whatever token set
    // it (the `scaleText` recipe, scoped to the list). Scaling named tokens instead went quietly blind
    // when Satin sized the row from two others: three of the four text sizes measured the 1× row (e2e
    // audit, Dec 2026). Each pass checks the dates really grew, so that cannot recur unseen.
    for (const width of [360, 390, 412]) {
        await page.setViewportSize({ width, height: 900 });
        /** The dates' size at 1× on this width, which every larger size is checked against. */
        let baseDatesPx = 0;
        for (const scale of [1, 1.15, 1.3, 1.5]) {
            const rows = await page.evaluate(async ({ scale }) => {
                const [bp, ou, df, pd] = await Promise.all([
                    import('./admin-booked-periods.js'), import('./override-utils.js'),
                    import('./date-format.js'),          import('./admin-period-dates.js'),
                ]);
                // A nine-day booking across a month end — the owner's actual row.
                const dates = ['2026-04-24','2026-04-25','2026-04-27','2026-04-28','2026-04-29',
                               '2026-04-30','2026-05-04','2026-05-05','2026-05-06'];
                const list = bp.createBookedPeriods({
                    doc: document,
                    getEntries:   () => dates.map(date => ({ date, type: 'annual_leave' })),
                    hasAuthority: () => true,
                    memberFor:    () => ({ name: 'G. Miller' }),
                    isSunday:     df.isSunday,
                    mergePeriods: ou.mergeBookedPeriods,
                    isRestGap:    () => true,        // the gap days are rest days, so it stays ONE period
                    addDays:      pd.addDays,
                    monthAbb:     df.MONTH_ABB,
                    fmtDate:      pd.fmtPeriodDate,
                    fmtRange:     pd.fmtPeriodRange,
                    onDelete:     () => {},
                });
                document.getElementById('alBookedBox').hidden = false;
                list.render({ type: 'annual_leave', memberName: 'G. Miller', boxId: 'alBookedBox',
                    bodyId: 'alBookedBody', countFn: n => `${n} DAY${n === 1 ? '' : 'S'}`,
                    countClass: 'al-period-count', feedbackId: 'alFeedback', preferredYear: '2026',
                    // The Christmas leave row too (v25.37): its outlined day pill stands where the
                    // count does, with no delete control after it, and must hold the line the same way.
                    christmas: { 2026: ['2026-12-25', '2026-12-26'] } });

                // The collapsed card would measure everything at zero height.
                let el = document.getElementById('alBookedBody');
                while (el && el !== document.documentElement) {
                    el.hidden = false;
                    const cs = getComputedStyle(el);
                    if (cs.display === 'none')  el.style.display = 'block';
                    if (cs.maxHeight === '0px') el.style.maxHeight = 'none';
                    el = el.parentElement;
                }
                // The list's body keeps its inline size across passes (only its rows are redrawn), so it is
                // cleared first; then every size is READ before any is written, as `scaleText` explains.
                const body = /** @type {HTMLElement} */ (document.getElementById('alBookedBody'));
                body.style.fontSize = '';
                const els = /** @type {HTMLElement[]} */ ([body, ...body.querySelectorAll('*')]);
                const sizes = els.map(e => parseFloat(getComputedStyle(e).fontSize));
                els.forEach((e, i) => { if (sizes[i]) e.style.fontSize = (sizes[i] * scale) + 'px'; });

                return [...document.querySelectorAll('.al-period-row')].map(row => {
                    const d   = row.querySelector('.al-period-dates');
                    const c   = row.querySelector('.al-period-count, .al-period-free');
                    const btn = row.querySelector('.btn-period-delete');   // absent on the Christmas row
                    const dr = d.getBoundingClientRect(), cr = c.getBoundingClientRect(),
                          br = (btn ?? c).getBoundingClientRect();
                    return {
                        text: d.textContent.trim(),
                        datesPx: parseFloat(getComputedStyle(d).fontSize),
                        christmas: row.classList.contains('al-period-row--christmas'),
                        pillRight: Math.round(cr.right), pillWidth: Math.round(cr.width),
                        // A control that has dropped to its own line starts at or below the date's
                        // bottom edge. Comparing against the date's TOP would false-alarm the moment
                        // the date itself wraps to two lines, which is the fix working.
                        chipWrapped: cr.top >= dr.bottom - 2,
                        btnWrapped:  br.top >= dr.bottom - 2,
                        // And the date must stay readable — the range's END is what says how long
                        // the booking is, and it is the half an ellipsis would eat.
                        clipped: d.scrollWidth > d.clientWidth + 1 || d.scrollHeight > d.clientHeight + 1,
                    };
                });
            }, { scale });

            expect(rows.length, `no rows rendered at ${width}px — the guard measured nothing`).toBeGreaterThan(1);
            if (scale === 1) baseDatesPx = rows[0].datesPx;
            for (const r of rows) {
                expect(r.datesPx, `at ${width}px and ${scale}× text the dates were not enlarged — the guard measured the 1× row`)
                    .toBeCloseTo(baseDatesPx * scale, 1);
            }
            const broken = rows.filter(r => r.chipWrapped || r.btnWrapped || r.clipped)
                .map(r => `"${r.text}"${r.btnWrapped ? ' ✕ on its own line' : ''}`
                        + `${r.chipWrapped ? ' chip on its own line' : ''}${r.clipped ? ' date truncated' : ''}`);
            expect(broken, `at ${width}px and ${scale}× text, the recorded-dates row broke:\n  ${broken.join('\n  ')}`)
                .toEqual([]);
            // THE CHRISTMAS ROW STANDS IN THE SAME COLUMN, AT THE SAME SIZE (v25.38, owner's screenshot).
            // Its v25.37 "Not counted" pill was 35px wider than a day pill: it stood out of the column
            // and pushed the dates onto two lines. Its pill is a day count now, so it is no wider than
            // the widest count pill, and every pill ends at one right edge.
            const xmasRow = rows.find(r => r.christmas), counts = rows.filter(r => !r.christmas);
            expect(xmasRow, 'the Christmas row was not rendered').toBeTruthy();
            expect(xmasRow.pillWidth, `at ${width}px and ${scale}× text the Christmas pill is wider than a day pill`)
                .toBeLessThanOrEqual(Math.max(...counts.map(r => r.pillWidth)) + 1);
            for (const r of counts) {
                expect(Math.abs(r.pillRight - xmasRow.pillRight), `at ${width}px and ${scale}× text the Christmas pill is out of the pill column`)
                    .toBeLessThanOrEqual(1);
            }
        }
    }
});

// THE WORK EMAIL FIELD AT A PHONE'S WIDTH (v25.20). Where the row is too narrow for its text (below 24.75em of the card body, about 386px with the
// default text — settings.css) the domain drops beneath the field, and
// that block kept the old 8px corner and a 1.5px pale left edge after v25.12 moved every field to the
// shared edge and corner — invisible at the 390px most specs use, and exactly what a 360 or 375px phone,
// the commonest two, showed: an email box squarer than the password boxes under it, and a domain whose
// left edge was fainter than its other three.
// STACKED, THE DOMAIN IS TEXT, NOT A SECOND BOX (Settings review, 22 Nov 2026): beneath the field, a domain
// with its own border, corner and fill read as a second empty field to fill in. The email box keeps the
// password boxes' corner and edge; the domain under it has neither.
for (const width of [360, 375]) {
    test(`settings @${width}px: the work email field wears the password boxes' edge and corner, and its domain beneath it is plain text`, async ({ page }) => {
        await page.setViewportSize({ width, height: 800 });
        await seedSession(page, 'G. Miller');
        await page.goto('/settings.html');
        await page.locator('#contactChevron[aria-expanded="false"]').click();   // an offer, so it stays folded
        // Visible, not attached (failed under a loaded two-worker run, test audit, 21 Dec 2026): the page is laid out only
        // once its access is decided, and the row's container query has no width to answer before then. Settled, too: a
        // field's edge eases to its colour, and a read mid-ease is neither.
        await expect(page.locator('#workEmailInput')).toBeVisible();
        await waitForPageAtRest(page);
        const m = await page.evaluate(() => {
            const cs = (/** @type {string} */ id) => getComputedStyle(/** @type {Element} */ (document.getElementById(id)));
            const email = cs('workEmailInput'), pw = cs('pwNew'), dom = cs('workEmailDomain');
            return {
                stacked: getComputedStyle(/** @type {Element} */ (document.querySelector('.contact-email-row'))).flexDirection,
                email: email.borderTopLeftRadius, pw: pw.borderTopLeftRadius,
                emailEdge: `${email.borderTopWidth} ${email.borderTopStyle} ${email.borderTopColor}`,
                pwEdge: `${pw.borderTopWidth} ${pw.borderTopStyle} ${pw.borderTopColor}`,
                domBorder: [dom.borderTopStyle, dom.borderRightStyle, dom.borderBottomStyle, dom.borderLeftStyle],
                domFill: dom.backgroundColor,
            };
        });
        expect(m.stacked, 'at a phone this narrow the domain sits beneath the field').toBe('column');
        expect(m.email, 'the email box has the password boxes\' corner').toBe(m.pw);
        expect(m.emailEdge, 'and their edge').toBe(m.pwEdge);
        expect(m.domBorder, 'the domain beneath it draws no box').toEqual(['none', 'none', 'none', 'none']);
        expect(m.domFill, 'and no fill').toBe('rgba(0, 0, 0, 0)');
    });
}

// THE PLACEHOLDER IS NEVER CUT (Satin audit pass 2, 20 Dec 2026). The row stacked at a SCREEN width (380px), but what has
// to fit is text, so from 381 to about 386px — and on a 412px phone with larger text — "firstname.surname" was cut to
// "firstname.su". The row now stacks by its own container query in em (settings.css → "THE ROW STACKS WHEN ITS TEXT
// NEEDS IT"). Whichever way it lays out, the field holds its placeholder; 390px with the default text stays side by side.
for (const [width, k, joined] of /** @type {const} */ ([[384, 1, false], [390, 1, true], [412, 1, true], [412, 1.3, false]])) {
    test(`settings @${width}px, text ×${k}: the work email field holds "firstname.surname"`, async ({ page }) => {
        await page.setViewportSize({ width, height: 800 });
        await seedSession(page, 'G. Miller');
        await page.goto('/settings.html');
        await page.locator('#contactChevron[aria-expanded="false"]').click();   // an offer, so it stays folded
        // Visible, not attached: the page is laid out only once its access is decided, and a width read before then is 0.
        // And Inter loaded, or the domain is measured in the fallback face.
        await expect(page.locator('#workEmailInput')).toBeVisible();
        await page.evaluate(() => document.fonts.ready);
        if (k !== 1) await scaleText(page, k);
        const m = await page.evaluate(() => {
            const input = /** @type {HTMLInputElement} */ (document.getElementById('workEmailInput'));
            const cs = getComputedStyle(input);
            const ctx = /** @type {CanvasRenderingContext2D} */ (document.createElement('canvas').getContext('2d'));
            ctx.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
            return {
                // From the box, not clientWidth: Chromium's clientWidth for an <input> already leaves the padding out.
                room: input.getBoundingClientRect().width - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight)
                    - parseFloat(cs.borderLeftWidth) - parseFloat(cs.borderRightWidth),
                need: ctx.measureText(input.placeholder).width,
                dir: getComputedStyle(/** @type {Element} */ (input.parentElement)).flexDirection,
            };
        });
        expect(m.dir, joined ? 'the domain sits beside the field' : 'the domain drops beneath the field').toBe(joined ? 'row' : 'column');
        expect(m.room, `the field has room for its placeholder (${Math.round(m.need)}px)`).toBeGreaterThanOrEqual(m.need);
    });
}

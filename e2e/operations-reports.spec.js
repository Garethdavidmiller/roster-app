/**
 * operations-reports.spec.js — Operations: App Speed and Usage.
 */
import { test, expect } from './fixtures.js';
import { seedSession, seedMember, stubPerfReads, stubUsageReads, usageStats, isTouchProject, patchAnalyticsClient } from './helpers.js';

// App speed card (Project 0): renders its plain-language summary without throwing. Firebase is
// stubbed (getDoc → empty), so getPerfStats yields no data and the card shows the "still building
// up" empty state — proving the read + perfVerdict + render path runs end-to-end.
test('operations: App speed card renders both sections + empty-state verdict (no throw)', async ({ page }) => {
    await seedSession(page, 'G. Miller');
    await page.goto('/operations.html');
    await expect(page.locator('#pageSpeedCard')).toBeVisible();
    // Two journeys: "Signing in" (login) + "Opening pages" (page-open), both empty on a stubbed read.
    await expect(page.locator('#pageSpeedContent')).toContainText('Signing in');
    await expect(page.locator('#pageSpeedContent')).toContainText('Opening pages');
    await expect(page.locator('#pageSpeedContent')).toContainText('No sign-ins recorded'); // login empty state (month-neutral copy, v16.22)
    // Opening pages leads with Usable alone (App Speed audit, 19 Dec 2026), month-neutral too.
    await expect(page.locator('#pageSpeedContent')).toContainText('No usable-page timings for this period');
    // The note explaining why "Usable" counts fewer opens has nothing to explain here.
    await expect(page.locator('#pageSpeedContent')).not.toContainText('counts fewer opens');
});

// ── "A closer look" (Oct 2026; "Why some are slower" from v20.19) ───────────────────────────────
// The card recorded install mode and app version with every load and once threw both away at render
// time. The maths is unit-tested; only a browser proves the section is REACHED — it hangs off
// `w.samples`, a field a wiring slip would drop with every unit test green. Since the App Speed
// review the splits run on USABLE rather than code loading: their readers took them for the whole
// load, and read "newer versions are slower" off rows that measured only the code arriving.
test('operations: App speed splits the busiest page’s Usable opens by app version and by how it was opened', async ({ page }) => {
    await page.addInitScript(() => {
        window.__E2E = { ...(window.__E2E || {}), getDocData: { 'analytics/perf_': { samples: {
            // Usable: quick in the installed app, slow in a browser tab (and few of those), and a
            // straggling older release whose every open took over a second.
            '24_96|calendar|ready|lt500ms|standalone|4g': 300,
            '24_96|calendar|ready|over8s|browser|3g': 3,
            // 140, not a handful: a version row now closes at 100 opens (App Speed audit, 19 Dec 2026), and
            // fewer would fold into the newer row and leave one row, which the card does not draw.
            '24_9|calendar|ready|1-3s|standalone|4g': 140,
            // Code loaded — the busiest page, and deliberately the OPPOSITE shape, every open quick:
            // a split read from it instead of from Usable would print 0% on every row.
            '24_96|calendar|domReady|lt500ms|standalone|4g': 443,
            '24_96|paycalc|domReady|lt500ms|standalone|4g': 20,
        } } } };
    });
    await seedSession(page, 'G. Miller');
    await page.goto('/operations.html');
    const speed = page.locator('#pageSpeedContent');
    await expect(speed.locator('h3', { hasText: 'A closer look' })).toContainText('Calendar');   // the BUSIEST page, named
    await expect(speed).toContainText('By app version — Usable');
    await expect(speed).toContainText('By how it was opened — Usable');
    await expect(speed, 'the connection comparison went with the investigation it served').not.toContainText('By connection');
    // Every key here is an older one, holding a connection class where the device now goes: not recorded.
    await expect(speed, 'no device recorded, so no device rows').not.toContainText('By device');
    await expect(speed).not.toContainText('Why some are slower');
    // Newest first, and NUMERICALLY: a string sort would put v24.9 above v24.96.
    const vs = (await speed.locator('.speed-row--why .speed-row-name').allTextContents()).filter(t => t.startsWith('v'));
    expect(vs).toEqual(['v24.96', 'v24.9']);
    // The USABLE figure: the older release's 140 opens were all 1–3s, so 0% quick, where code loaded
    // would say 100%. The column is the share QUICK, as every headline is (App Speed audit, 19 Dec 2026).
    const older = speed.locator('.speed-row--why', { hasText: 'v24.9' }).filter({ hasNotText: 'v24.96' }).first();
    await expect(older.locator('.speed-row-count')).toHaveText(/^0%/);
    await expect(older.locator('.speed-row-sub')).toHaveText(/^140\b/);
    // And the honesty marker on the three-open group, without which it reads as confidently as the 340.
    await expect(speed.locator('.speed-row--why', { hasText: 'Browser tab' }).first()).toContainText('(few)');
});

// ── The THIRD milestone (v20.80) ────────────────────────────────────────────────────────────────
// `fcp` and `domReady` were labelled "First appears" and "Fully ready", and the v20.12 access gate
// made both stop describing what an admin reads them as: `fcp` is the splash painting, and DCL now
// fires while the Calendar is still blank. Measured — fcp 512ms, domReady 669ms, roster on screen
// 2630ms. `ready` is the milestone neither of them can be, and the point of testing it in a browser
// rather than in the pure suite is the LAYOUT: a third bar per page is a real grid change, and a
// column that collapses is invisible to every assertion about the data behind it.
test('operations: App speed shows THREE milestones, and a page with no ready data says so', async ({ page }) => {
    await page.addInitScript(() => {
        window.__E2E = { ...(window.__E2E || {}), getDocData: { 'analytics/perf_': { samples: {
            // The Calendar reports all three. The gap between "code loaded" and "usable" is the
            // finding the metric exists for, so the fixture carries it: quick code, slow page.
            '20_80|calendar|fcp|lt500ms|standalone|4g': 200,
            '20_80|calendar|domReady|500ms-1s|standalone|4g': 200,
            '20_80|calendar|ready|1-3s|standalone|4g': 200,
            // Paycalc does not mark the milestone. Its cell must be EMPTY, not borrowed from
            // another bar — a filled-in figure would be a number nobody measured.
            '20_80|paycalc|fcp|lt500ms|standalone|4g': 30,
            '20_80|paycalc|domReady|lt500ms|standalone|4g': 30,
        } } } };
    });
    await seedSession(page, 'G. Miller');
    await page.goto('/operations.html');
    const speed = page.locator('#pageSpeedContent');
    // Usable leads as the one panel; the other two moments are the by-page table's columns (App Speed audit,
    // 19 Dec 2026).
    await expect(speed.locator('h4.speed-subhead--sub').first()).toContainText('Usable');
    await expect(speed.locator('.speed-row--dual.speed-dual-head')).toContainText('first appears');
    await expect(speed.locator('.speed-row--dual.speed-dual-head')).toContainText('code loaded');
    // The relabel matters as much as the new bar: "Fully ready" was the phrase that made domReady
    // read as the answer, and it now belongs to `ready` alone.
    await expect(speed).not.toContainText('Fully ready');
    // The verdict for `ready` is driven by ITS OWN samples — all in the 1–3s band, so it must not
    // report the quick verdict `domReady` earns. Nor "mostly become usable quickly" (v24.85): this
    // regex accepted that sentence until then, and with NONE of these opens under a second it is the
    // very misstatement that release removed from the card.
    await expect(speed).toContainText('Pages most often take a moment to become usable.');
    await expect(speed).not.toContainText(/usable quickly/i);

    // Three bars per page row, and the header names all three columns.
    const calRow = speed.locator('.speed-row--dual', { hasText: 'Calendar' }).first();
    await expect(calRow.locator('.speed-bar')).toHaveCount(3);
    // Pay calculator does not report the milestone: the cell holds a DASH, not an empty track. An
    // unfilled bar beside a filled one reads as 0%, which is a measurement and the wrong one.
    const payRow = speed.locator('.speed-row--dual', { hasText: 'Pay' }).first();
    await expect(payRow.locator('.speed-bar')).toHaveCount(2);
    await expect(payRow.locator('.speed-bar-none')).toHaveText('—');
    // …and a screen reader is told the same: an aria-label on a bare span is not reliably read.
    await expect(payRow.locator('.speed-bar-none')).toHaveAttribute('role', 'img');
    await expect(payRow.locator('.speed-bar-none')).toHaveAttribute('aria-label', 'usable: not reported');

    // The grid really is three columns — a collapsed one would still pass every count above.
    // OPEN the card first. It is collapsed by default, so every assertion above passes on markup
    // that is `display:none` — which is exactly how a collapsed column would go unnoticed.
    await page.locator('#pageSpeedToggleHeader').click();
    await expect(speed).toBeVisible();
    // Read the RESOLVED track widths off the children, not the declaration: a column that collapsed
    // to zero would still be declared, which is the failure this guards.
    const widths = await calRow.evaluate(el =>
        [...el.children].map(c => Math.round(c.getBoundingClientRect().width)));
    expect(widths.length).toBe(5);
    expect(widths.slice(1, 4).every(w => w > 30)).toBe(true);
});

// ── The retired blocks stay retired (App Speed review, Oct 2026) ─────────────────────────────────
// Every month before Oct 2026 carries the boot phases, the start ladder's rungs, the saved-copy split,
// the fast path and the worker's file count. The card must read past them, not resurrect a block for
// a question `LATENCY.md` closed on 19 September.
test('operations: a month still holding the retired metrics renders none of their blocks', async ({ page }) => {
    await page.addInitScript(() => {
        const k = (m, b, n, mode = 'standalone', conn = '4g') => [`24_80|calendar|${m}|${b}|${mode}|${conn}`, n];
        window.__E2E = { ...(window.__E2E || {}), getDocData: { 'analytics/perf_': { samples: Object.fromEntries([
            k('domReady', 'lt500ms', 300), k('domReady', '1-3s', 90, 'browser', '3g'),
            k('ready', 'lt500ms', 250), k('ready', '1-3s', 60, 'browser'),
            k('swBoot', 'lt500ms', 300), k('sdkLoad', '500ms-1s', 300), k('appBoot', 'lt500ms', 300), k('ttfb', 'lt500ms', 300),
            k('authBoot', '1-3s', 300), k('access', 'lt500ms', 300), k('rosterCached', 'lt500ms', 280), k('rosterLive', '1-3s', 290),
            k('readyCached', 'lt500ms', 240), k('readyFetched', '1-3s', 60), k('readyProvisional', 'lt500ms', 30),
            k('swrCount', '31+', 200), k('swrCount', '0', 90), k('readyHeavySwr', '1-3s', 40),
        ]) } } };
    });
    await seedSession(page, 'G. Miller');
    await page.goto('/operations.html');
    const speed = page.locator('#pageSpeedContent');
    // The closer look DID render (its mode split has two rows), so the absences below mean something.
    await expect(speed).toContainText('By how it was opened — Usable');
    for (const gone of ['By stage of start-up', 'How far the start gets', 'What put the shifts on screen',
        'did not wait for the sign-in check', 'background worker', 'Does the connection slow the start?', 'By connection']) {
        await expect(speed, `retired: ${gone}`).not.toContainText(gone);
    }
});

// ── This month / Last month (App Speed review, Oct 2026) ─────────────────────────────────────────
// No test had ever pressed Last month, and every fixture served the same samples for both months —
// so the switch could have shown this month's figures under "Last month" with every suite green.
test('operations: App speed’s month switch shows each month’s own figures', async ({ page }, testInfo) => {
    await stubPerfReads(page, { lastMonth: {
        'v24.80|login|loginTotal|1-3s|standalone|4g': 33,
        'v24.80|calendar|domReady|lt500ms|standalone|4g': 50,
        'v24.80|calendar|ready|1-3s|standalone|4g': 41,
    } });
    await seedSession(page, 'G. Miller');
    await page.goto('/operations.html');
    await expect(page.locator('#pageSpeedCard')).toBeVisible({ timeout: 10000 });
    await page.evaluate(() => {
        const b = document.getElementById('pageSpeedBody');
        if (b && !b.classList.contains('open')) document.getElementById('pageSpeedToggleHeader')?.click();
    });
    const speed = page.locator('#pageSpeedContent');
    const thisBtn = speed.getByRole('button', { name: 'This month' });
    const lastBtn = speed.getByRole('button', { name: 'Last month' });
    await expect(thisBtn).toHaveAttribute('aria-pressed', 'true');
    await expect(lastBtn).toHaveAttribute('aria-pressed', 'false');
    await expect(speed).toContainText('71 sign-ins this month');
    await expect(speed).toContainText('By page — this month');
    // LAST MONTH BESIDE THIS MONTH, on each panel whose last month rests on enough opens (App Speed audit,
    // 19 Dec 2026): July's 33 sign-ins were all 1–3s.
    await expect(speed.locator('.speed-verdict').first().locator('.speed-verdict-prior')).toHaveText('July: 0% quick');
    await expect(speed, 'a record nowhere near full is not worth a line').not.toContainText('speed record');

    await lastBtn.click();
    await expect(lastBtn).toHaveAttribute('aria-pressed', 'true');
    await expect(thisBtn).toHaveAttribute('aria-pressed', 'false');
    await expect(speed).toContainText('33 sign-ins last month');
    await expect(speed).not.toContainText('71 sign-ins');
    await expect(speed).toContainText('By page — last month');
    await expect(speed.locator('.speed-verdict-prior'), 'last month has nothing to compare with here').toHaveCount(0);
    await expect(speed).not.toContainText('speed record');

    await thisBtn.click();
    await expect(speed).toContainText('71 sign-ins this month');
    // A touch target on a coarse pointer, not a 26px pill. Satin (only, since 2.5) draws the segment 32px tall and its
    // ::before reaches 6px above and below it, so a thumb landing just off the drawn edge still presses it.
    if (isTouchProject(testInfo)) {
        const lands = await thisBtn.evaluate(el => {
            el.scrollIntoView({ block: 'center' });   // a point off the screen hits nothing at all
            const b = el.getBoundingClientRect();
            return [b.top - 5, b.bottom + 5].every(y => document.elementFromPoint(b.left + b.width / 2, y)?.closest('.speed-toggle-btn') === el);
        });
        expect(lands, 'a thumb 5px off the drawn edge misses the month').toBe(true);
    }
});

// A full record shows no other way: every later write is refused, and the figures simply stop changing. It fills with
// RELEASES, as a real one does. One page name for each count drew 20,000 rows, which CI's trace photographs at every
// step: 26 of the 30 seconds this test is allowed, then 44 (25 Dec 2026).
test('operations: App speed says how full the month’s record is, once it is half full', async ({ page }) => {
    await seedSession(page, 'G. Miller');
    for (const [keys, says, warns] of /** @type {const} */ ([[10998, '55% full', false], [15998, '80% full', true], [19998, 'is full, so these figures have stopped changing', true]])) {
        await page.addInitScript((n) => {
            window.__E2E = { ...(window.__E2E || {}), getDocData: { 'analytics/perf_': { samples: Object.fromEntries(
                Array.from({ length: n }, (_, i) => [`v${i}.0|admin|ready|lt500ms|standalone|4g`, 1])) } } };
        }, keys);
        await page.goto('/operations.html');
        const line = page.locator('#pageSpeedContent .usage-note', { hasText: 'speed record' });
        await expect(line).toContainText(says, { timeout: 20_000 });
        await expect(line).toHaveClass(warns ? /speed-note--warn/ : /^usage-note$/);
    }
});

// ── The big number says what it is (App Speed review, Oct 2026) ─────────────────────────────────
// It is the share that was QUICK, and the panel's colour comes from the share that was SLOW — so a
// red "30%" read as "30% bad". The word under it is the fix; the sub-line still names all three.
test('operations: App speed’s headline number says it is the quick share', async ({ page }) => {
    await page.addInitScript(() => {
        window.__E2E = { ...(window.__E2E || {}), getDocData: { 'analytics/perf_': { samples: {
            'v24.98|login|loginTotal|lt500ms|standalone|4g': 30,
            'v24.98|login|loginTotal|1-3s|standalone|4g': 20,
            'v24.98|login|loginTotal|3-8s|standalone|4g': 50,
        } } } };
    });
    await seedSession(page, 'G. Miller');
    await page.goto('/operations.html');
    const login = page.locator('#pageSpeedContent .speed-verdict').first();
    await expect(login).toHaveClass(/speed-verdict--bad/);
    await expect(login.locator('.speed-verdict-figure')).toHaveText('30%');
    await expect(login.locator('.speed-verdict-cap')).toHaveText('quick');
    await expect(login).toContainText('30% under 1s · 20% 1–3s · 50% over 3s');
    // Every sample here is from v24.98 on, so there is no older timing to warn about.
    await expect(page.locator('#pageSpeedContent .speed-note--transition')).toHaveCount(0);
    // And the bar beneath is DRAWN at those widths — the review found a bar at the wrong widths
    // passed everything, the screenshot lane included, which only reports and tolerates small drift.
    await page.evaluate(() => {
        const b = document.getElementById('pageSpeedBody');
        if (b && !b.classList.contains('open')) document.getElementById('pageSpeedToggleHeader')?.click();
    });
    const bar = page.locator('#pageSpeedContent .speed-bar--overall').first();
    await expect(bar).toBeVisible();
    const shares = await bar.evaluate(el => {
        const total = el.getBoundingClientRect().width - 2;           // inside its 1px border
        return [...el.querySelectorAll('.speed-seg')].map(seg => seg.getBoundingClientRect().width / total);
    });
    expect(shares.map(x => Math.round(x * 100))).toEqual([30, 20, 50]);
});

// ── Explanations on screen, sections as headings, colour not alone (App Speed review, Oct 2026) ───
// Every row had a one-line explanation in the code that only a screen reader heard; the sections were
// paragraphs a screen reader could not jump between; and the slow band was red alone.
test('operations: App speed explains each moment and row on screen, under real headings', async ({ page }) => {
    await stubPerfReads(page);
    await page.setViewportSize({ width: 1280, height: 2400 });
    await seedSession(page, 'G. Miller');
    await page.goto('/operations.html');
    await expect(page.locator('#pageSpeedCard')).toBeVisible({ timeout: 10000 });
    await page.evaluate(() => {
        const b = document.getElementById('pageSpeedBody');
        if (b && !b.classList.contains('open')) document.getElementById('pageSpeedToggleHeader')?.click();
    });
    const speed = page.locator('#pageSpeedContent');
    await expect(speed.locator('h3')).toHaveText([/Signing in/, /Opening pages/, /A closer look/, /Opening documents/]);
    await expect(speed.locator('h4.speed-subhead--sub')).toHaveText([/Usable/, /By page/]);
    for (const line of ['ready to use', 'help tell a slow connection from a slow page']) {
        await expect(speed.getByText(line, { exact: false }).first()).toBeVisible();
    }
    const own = speed.locator('.speed-row--why', { hasText: 'Own roster' });
    await expect(own.locator('.speed-row-expl')).toBeVisible();
    await expect(own.locator('.speed-row-expl')).toContainText('from opening the Calendar');
    await expect(speed.locator('.speed-row--why', { hasText: 'Until usable' }).locator('.speed-row-expl')).toBeVisible();
    // Striped as well as red — a computed-style fact that no screenshot tolerance would notice.
    for (const sel of ['.speed-seg--bad', '.speed-dot--bad']) {
        const bg = await speed.locator(sel).first().evaluate(el => getComputedStyle(el).backgroundImage);
        expect(bg, sel).toContain('repeating-linear-gradient');
    }
});

// ── The polish pass, measured (Oct 2026) ──────────────────────────────────────────────────────────
// Every rule here was found by measuring screenshots, and none is something a screenshot tolerance
// would reliably catch: a column label 20px off its numbers, a bar exactly halfway between two moments,
// panel sentences 1–3px apart, three ranks of heading all at 12px. At a phone width, where the card
// is most often read and where the panel's count drops to a line of its own.
test('operations: App speed labels sit over their numbers, bars stay with their panels, sentences share one edge', async ({ page }) => {
    // Both panels with figures since Usable leads alone (App Speed audit, 19 Dec 2026): the sign-in panel's bar
    // is the one followed by a heading, so it is the bar this measures.
    await stubPerfReads(page);
    await page.setViewportSize({ width: 375, height: 2400 });
    await seedSession(page, 'G. Miller');
    await page.goto('/operations.html');
    await expect(page.locator('#pageSpeedCard')).toBeVisible({ timeout: 10000 });
    await page.evaluate(() => {
        const b = document.getElementById('pageSpeedBody');
        if (b && !b.classList.contains('open')) document.getElementById('pageSpeedToggleHeader')?.click();
    });
    const speed = page.locator('#pageSpeedContent');
    await expect(speed.locator('.speed-row-name').first()).toBeVisible();
    const m = await speed.evaluate((root) => {
        /** The box of an element's FIRST text node — its visible figure, not a visually-hidden suffix. */
        const textBox = (/** @type {Element} */ el) => {
            const r = document.createRange();
            r.selectNodeContents(/** @type {Node} */ (el.firstChild));
            return r.getBoundingClientRect();
        };
        // Each numeric column label ends where the first value under it ends: "opens", and "quick".
        const labels = [...root.querySelectorAll('.speed-rows')].flatMap(list => {
            const head = [...list.querySelector('.speed-dual-head').children];
            const row = [...list.querySelector('.speed-row:not(.speed-dual-head)').children];
            const cols = list.querySelector('.speed-row--why') ? [head.length - 2, head.length - 1] : [head.length - 1];
            return cols.map(i => Math.abs(textBox(head[i]).right - textBox(row[i]).right));
        });
        // "first appears" wraps on a phone and "usable" does not: the labels share a bottom line.
        const dual = [...root.querySelector('.speed-row--dual.speed-dual-head').children].filter(c => c.textContent);
        const bottoms = dual.map(c => Math.round(textBox(c).bottom));
        // Each bar is nearer its own panel than the heading after it (a note that follows explains the
        // bar, and is left out).
        const bars = [...root.querySelectorAll('.speed-bar--overall')]
            .filter(bar => bar.nextElementSibling?.matches('.speed-subhead'))
            .map(bar => ({
                above: bar.getBoundingClientRect().top - /** @type {Element} */ (bar.previousElementSibling).getBoundingClientRect().bottom,
                below: /** @type {Element} */ (bar.nextElementSibling).getBoundingClientRect().top - bar.getBoundingClientRect().bottom,
            }));
        // The panels with a figure: Satin (only, since 2.5) draws an empty panel's dash narrow and quiet, by design.
        const sentenceLefts = [...root.querySelectorAll('.speed-verdict:not(.speed-verdict--none) .speed-verdict-text')].map(t => Math.round(t.getBoundingClientRect().left));
        const counts = [...root.querySelectorAll('.speed-verdict-count')].map(c => getComputedStyle(c).display);
        const size = (/** @type {string} */ sel) => parseFloat(getComputedStyle(/** @type {Element} */ (root.querySelector(sel))).fontSize);
        return { labels, bottoms, bars, sentenceLefts, counts,
            sizes: [size('h3.speed-subhead'), size('h4.speed-subhead--sub'), size('h4.speed-dim-label')] };
    });
    for (const gap of m.labels) expect(gap, 'a column label is off the numbers it names').toBeLessThanOrEqual(1);
    expect(new Set(m.bottoms).size, `column labels end on different lines: ${m.bottoms}`).toBe(1);
    expect(m.bars.length).toBeGreaterThan(0);
    for (const { above, below } of m.bars) expect(below, `a bar ${above}px under its panel and ${below}px over the next heading`).toBeGreaterThanOrEqual(2 * above);
    expect(new Set(m.sentenceLefts).size, `panel sentences start at ${m.sentenceLefts}`).toBe(1);
    expect(m.sentenceLefts.length, 'premise: the two panels with figures').toBe(2);
    expect(m.counts.length).toBe(2);
    for (const d of m.counts) expect(d, 'below 480px the count takes a line of its own').toBe('block');
    // One step per rank: section, then moment, then the closer-look label.
    expect(m.sizes[0]).toBeGreaterThan(m.sizes[1]);
    expect(m.sizes[1]).toBeGreaterThan(m.sizes[2]);
});

// The 1st of a month: four empty panels said "Fills in as staff use the app over the coming days." four
// times. It is said once, on the first of them.
test('operations: an empty App speed month says it fills in once, not on every panel', async ({ page }) => {
    await stubPerfReads(page, { thisMonth: {}, lastMonth: {} });
    await page.setViewportSize({ width: 375, height: 1600 });
    await seedSession(page, 'G. Miller');
    await page.goto('/operations.html');
    await expect(page.locator('#pageSpeedCard')).toBeVisible({ timeout: 10000 });
    await page.evaluate(() => {
        const b = document.getElementById('pageSpeedBody');
        if (b && !b.classList.contains('open')) document.getElementById('pageSpeedToggleHeader')?.click();
    });
    const speed = page.locator('#pageSpeedContent');
    await expect(speed.locator('.speed-verdict')).toHaveCount(2);
    await expect(speed.getByText('Fills in as staff use the app over the coming days.')).toHaveCount(1);
    await expect(speed.locator('.speed-verdict').first()).toContainText('Fills in');
});

// ── Each "By page" bar answers for its own count (App Speed review, Oct 2026) ─────────────────────
// The row's "(few)" came from the code-loaded count, so a Usable bar built from 6 opens beside 500
// code-loaded ones wore no marker and read like a finding.
test('operations: a thin Usable bar beside a full code-loaded one wears its own "(few)"', async ({ page }) => {
    await page.addInitScript(() => {
        window.__E2E = { ...(window.__E2E || {}), getDocData: { 'analytics/perf_': { samples: {
            'v24.98|calendar|fcp|lt500ms|standalone|4g': 500,
            'v24.98|calendar|domReady|lt500ms|standalone|4g': 500,
            'v24.98|calendar|ready|3-8s|standalone|4g': 6,
        } } } };
    });
    await seedSession(page, 'G. Miller');
    await page.goto('/operations.html');
    const calRow = page.locator('#pageSpeedContent .speed-row--dual', { hasText: 'Calendar' }).first();
    const cells = calRow.locator(':scope > *');
    await expect(cells.nth(3).locator('.speed-cell-few'), 'the Usable cell').toHaveText('(few)');
    await expect(cells.nth(2).locator('.speed-cell-few'), 'the code-loaded cell').toHaveCount(0);
    await expect(cells.nth(3).locator('.speed-bar')).toHaveAttribute('aria-label', /^usable: .*from 6 opens, too few to read into$/);
    await expect(calRow.locator('.speed-row-label')).not.toContainText('(few)');
});

// ── A share never rounds to a lie (App Speed review, Oct 2026) ───────────────────────────────────
test('operations: a share that rounds to nothing reads "<1%", and one short of all ">99%"', async ({ page }) => {
    await page.addInitScript(() => {
        window.__E2E = { ...(window.__E2E || {}), getDocData: { 'analytics/perf_': { samples: {
            '24_96|calendar|ready|lt500ms|standalone|4g': 399,
            '24_96|calendar|ready|1-3s|standalone|4g': 1,
            '24_95|calendar|ready|lt500ms|standalone|4g': 150,
            '24_96|calendar|domReady|lt500ms|standalone|4g': 550,
        } } } };
    });
    await seedSession(page, 'G. Miller');
    await page.goto('/operations.html');
    const speed = page.locator('#pageSpeedContent');
    const newer = speed.locator('.speed-row--why', { hasText: 'v24.96' }).first();
    await expect(newer.locator('.speed-row-count'), '399 of 400 quick is not "100%"').toHaveText(/^>99%/);
    await expect(speed.locator('.speed-row--why', { hasText: 'v24.95' }).first().locator('.speed-row-count')).toHaveText(/^100%/);
    const usable = speed.locator('.speed-verdict').nth(1);
    await expect(usable.locator('.speed-verdict-figure'), '549 of 550 is not "100%"').toHaveText('>99%');
    await expect(usable).toContainText('<1% 1–3s');
});

// ── The App Speed audit's card changes (19 Dec 2026) ─────────────────────────────────────────────
test('operations: App speed lists the newest versions and adds the rest up as one row', async ({ page }) => {
    // Seven releases of 120 opens each: a row each, at most four listed, the oldest three as one.
    await page.addInitScript(() => {
        const samples = {};
        for (let v = 0; v < 7; v++) samples[`30_0${v}|calendar|ready|lt500ms|standalone|ios`] = 120;
        // And one from before CLEAN_TIMINGS_FROM, timed the other way: never added into the rows after it (24h review).
        samples['24_90|calendar|ready|lt500ms|standalone|ios'] = 120;
        samples['30_06|calendar|domReady|lt500ms|standalone|ios'] = 960;
        window.__E2E = { ...(window.__E2E || {}), getDocData: { 'analytics/perf_': { samples } } };
    });
    await seedSession(page, 'G. Miller');
    await page.goto('/operations.html');
    const speed = page.locator('#pageSpeedContent');
    await expect(speed).toContainText('By app version — Usable');
    const block = speed.locator('.speed-rows').filter({ hasText: 'v30.06' });
    await expect(block.locator('.speed-row--why .speed-row-name')).toHaveText(['v30.06', 'v30.05', 'v30.04', 'v30.03', 'Earlier versions', 'v24.90']);
    await expect(block.locator('.speed-row--why', { hasText: 'Earlier versions' }).locator('.speed-row-sub')).toHaveText(/^360\b/);
});

// ── OPENS LEFT BEFORE USABLE, AND DOCUMENT OPENS (App Speed, 20 Dec 2026) ───────────────────────────
// Each through the real read (`getDocData`) and the real summaries: the sentence under Usable says how many
// opens were left, what share, how many had waited over 3s and which page; the documents section has a row per
// document opened and says what never appeared. Counted only from the version that records them.
test('operations: App speed says how many opens were left before they were usable', async ({ page }) => {
    await page.addInitScript(() => {
        const samples = {
            '30_12|calendar|ready|lt500ms|standalone|ios': 90,
            '30_12|calendar|leftBeforeReady|3-8s|standalone|ios': 6,
            '30_12|paycalc|leftBeforeReady|lt500ms|browser|android': 4,
            '30_09|calendar|ready|lt500ms|standalone|ios': 900,   // before it could be said: not in the share
        };
        window.__E2E = { ...(window.__E2E || {}), getDocData: { 'analytics/perf_': { samples } } };
    });
    await seedSession(page, 'G. Miller');
    await page.goto('/operations.html');
    const line = page.locator('#pageSpeedContent .speed-note--left').first();
    await expect(line).toHaveText('10 opens were left before they were usable — 10% of opens this month. 6 had waited over 3s. Most on Calendar (6).');
});

test('operations: App speed times each document, and says what never appeared', async ({ page }) => {
    await page.addInitScript(() => {
        const samples = {
            '30_12|calendar|ready|lt500ms|standalone|ios': 50,
            '30_12|huddle|docOpen|lt500ms|standalone|ios': 30,
            '30_12|huddle|docOpen|1-3s|standalone|ios': 10,
            '30_12|huddle|docFailed|over8s|standalone|ios': 2,
            '30_12|newsletter|docOpen|lt500ms|browser|computer': 3,
            '30_12|circular|docLeft|3-8s|browser|android': 1,
        };
        window.__E2E = { ...(window.__E2E || {}), getDocData: { 'analytics/perf_': { samples } } };
    });
    await seedSession(page, 'G. Miller');
    await page.goto('/operations.html');
    const speed = page.locator('#pageSpeedContent');
    await expect(speed).toContainText('Opening documents');
    const rows = speed.locator('.speed-rows').filter({ hasText: 'Daily Huddle' });
    await expect(rows.locator('.speed-row--why .speed-row-name')).toHaveText(['Daily Huddle', 'Marylebone Newsletter']);
    await expect(rows.locator('.speed-row--why', { hasText: 'Daily Huddle' }).locator('.speed-row-count')).toHaveText('75% quick');
    await expect(speed.locator('.speed-note--left').last()).toHaveText('Not shown: 2 couldn’t load, and 1 was closed before it appeared this month.');
});

test('operations: App speed with no document opens yet says this month fills in', async ({ page }) => {
    await stubPerfReads(page);
    await seedSession(page, 'G. Miller');
    await page.goto('/operations.html');
    const speed = page.locator('#pageSpeedContent');
    await expect(speed).toContainText('None timed this month yet — the figures fill in as staff open them.');
    await expect(speed.locator('.speed-note--left'), 'no opens from the version that records a leaving: no sentence').toHaveCount(0);
});

test('operations: App speed splits Usable by device, and says what it could not place', async ({ page }) => {
    await page.addInitScript(() => {
        window.__E2E = { ...(window.__E2E || {}), getDocData: { 'analytics/perf_': { samples: {
            '30_06|calendar|ready|lt500ms|standalone|ios': 90,
            '30_06|calendar|ready|1-3s|browser|android': 60,
            '30_06|calendar|ready|lt500ms|browser|computer': 25,
            '30_05|calendar|ready|lt500ms|standalone|4g': 40,        // an older key: a connection class, not a device
            '30_06|calendar|domReady|lt500ms|standalone|ios': 215,
        } } } };
    });
    await seedSession(page, 'G. Miller');
    await page.goto('/operations.html');
    const speed = page.locator('#pageSpeedContent');
    await expect(speed).toContainText('By device — Usable');
    const block = speed.locator('.speed-rows').filter({ hasText: 'iPhone or iPad' });
    await expect(block.locator('.speed-row--why .speed-row-name')).toHaveText(['iPhone or iPad', 'Android', 'Computer']);
    await expect(block.locator('.speed-row--why', { hasText: 'Android' }).locator('.speed-row-count')).toHaveText(/^0%/);
    await expect(speed).toContainText('40 opens from before the app recorded the device are left out.');
    await expect(speed, 'never a row of its own').not.toContainText('Not recorded');
});

test('operations: App speed\'s chip waits for enough opens to mean something', async ({ page }) => {
    // Three opens on the 1st of a month printed "100% quick" on the folded row.
    await page.addInitScript(() => {
        window.__E2E = { ...(window.__E2E || {}), getDocData: { 'analytics/perf_': { samples: {
            '30_06|calendar|ready|lt500ms|standalone|ios': 3,
            '30_06|calendar|domReady|lt500ms|standalone|ios': 3,
        } } } };
    });
    await seedSession(page, 'G. Miller');
    await page.goto('/operations.html');
    await expect(page.locator('#pageSpeedContent')).toContainText('Opening pages');
    await expect(page.locator('#pageSpeedStatusChip')).toHaveText('');
});

test('operations usage: a reply without the notification figures keeps the people figures', async ({ page }) => {
    // The server leaves them out when its read of the notification records fails.
    await page.route('**/getSignInStats', route => route.fulfill({
        contentType: 'application/json',
        body: JSON.stringify({ total: 48, last7: 11, last30: 13, neverSignedIn: 6, active7: 27, active30: 39 }),
    }));
    await page.addInitScript(() => { window.__E2E = { authUser: true }; });
    await seedSession(page, 'G. Miller');
    await page.goto('/operations.html');
    const section = page.locator('.usage-signin');
    await expect(section).not.toHaveAttribute('aria-busy', 'true');
    await expect(section.locator('.usage-stat-num')).toHaveText(['27', '39', '6']);
    await expect(section).not.toContainText('Notifications on');
});

// REMOVED at v22.37: 'the typed value is not hidden under the Show button'. It measured that the
// New Password field reserved enough padding-right for the `Show` button overlaid on it — a real
// hazard, and one that cannot arise any more, because there is no overlaid button. The reveal is
// now a labelled checkbox BELOW the three fields ('Show passwords reveals all THREE fields', e2e/settings.spec.js),
// which is both the accessibility fix and the end of that whole class of collision.

// ── OPERATIONS: the exact figures on the Usage card (v18.96; people, not sign-ins, 19 Dec 2026) ─────
// People who used the app (each account's last token refresh), accounts never signed in, and the devices
// notifications reach. A SECOND network call (a Cloud Function, not Firestore) appended to a card that
// already has its data, so the things worth pinning are that it renders the RIGHT figures in the right
// boxes, and that its failure can never take the card with it.
for (const width of [375, 1280]) {
    test(`operations usage: the exact figures render @${width}px`, async ({ page }) => {
        await page.setViewportSize({ width, height: 1200 });
        await page.route('**/getSignInStats', route => route.fulfill({
            contentType: 'application/json',
            // last7/last30 are the SIGN-IN counts the card no longer shows: distinct values, so a box
            // reading them instead of active7/active30 fails below.
            body: JSON.stringify({ total: 48, last7: 11, last30: 13, neverSignedIn: 6, active7: 27, active30: 39, notifDevices: 31, notifApple: 12 }),
        }));
        await page.addInitScript(() => { window.__E2E = { authUser: true }; });
        await seedSession(page, 'G. Miller');
        await page.goto('/operations.html');

        const section = page.locator('.usage-signin');
        await expect(section).toContainText('People using the app');
        await expect(section).not.toHaveAttribute('aria-busy', 'true');
        await expect(section.locator('.usage-stat')).toHaveText([/27\s*last 7 days/, /39\s*last 30 days/, /6\s*never signed in/,
            /31\s*devices/, /12\s*on Apple devices/]);
        await expect(section).toContainText('of 48 staff accounts');
        await expect(section).toContainText('Notifications on');
        // The folded row's chip says the people figure once it lands.
        await expect(page.locator('#usageStatusChip')).toHaveText('39 people active');

        // No child may overflow its own box — the failure mode the reset-requests row shipped with,
        // which the page-level guard cannot see (the overflow is inside a flex child).
        const overflow = await section.locator('.usage-stat').evaluateAll(
            els => els.map(el => el.scrollWidth - el.clientWidth));
        expect(overflow, `.usage-stat overflow at ${width}px`).toEqual([0, 0, 0, 0, 0]);
        const pageOverflow = await page.evaluate(
            () => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        expect(pageOverflow).toBeLessThanOrEqual(1);
    });
}

test('operations usage: a failed sign-in-stats call leaves the rest of the card intact', async ({ page }) => {
    // The whole point of appending it detached. A Cloud Function outage must cost the admin this one
    // section, not the page-popularity data and account trend that loaded perfectly well.
    await page.route('**/getSignInStats', route => route.abort());
    await page.addInitScript(() => { window.__E2E = { authUser: true }; });
    await seedSession(page, 'G. Miller');
    await page.goto('/operations.html');

    // The empty wrapper removes itself rather than leaving a stray divider rule — and the section now first
    // in the card gives up ITS divider, which would otherwise be a line above nothing.
    await expect(page.locator('.usage-signin')).toHaveCount(0);
    await expect(page.locator('#usageContent h3').first()).toContainText('Member-devices in use');
    await expect(page.locator('#usageContent h3').first()).not.toHaveClass(/speed-subhead--rule/);
    // ASSERTED STRUCTURALLY, NOT ON THE LABEL (v20.08). This read `toContainText('accounts this
    // month')` and broke when that block was renamed — the string was never the subject. `.usage-stats`
    // is emitted by exactly two blocks, the trend one and the sign-in one, so with `.usage-signin`
    // proven absent above, a count of 1 says precisely what this test is about: the section that
    // failed cost us that section and nothing else.
    await expect(page.locator('#usageContent .usage-stats')).toHaveCount(1);
    await expect(page.locator('#usageContent')).toContainText('Page popularity');
    // And no "Couldn't load usage" retry state — the card itself did not fail.
    await expect(page.locator('#usageContent')).not.toContainText('Couldn’t load the usage figures');
});

// A reply missing a figure (the Functions and the page deploy in parallel) is a failed call — the
// section goes, as on any failure — never "NaN" or "across undefined staff accounts" (whole-app review, 24 Nov 2026).
test('operations usage: a sign-in-stats reply missing a figure is treated as a failed call', async ({ page }) => {
    await page.route('**/getSignInStats', route => route.fulfill({
        contentType: 'application/json',
        // No total, and no active figures: a server not yet deployed with them answers like this too.
        body: JSON.stringify({ last7: 19, last30: 31, neverSignedIn: 6 }),
    }));
    await page.addInitScript(() => { window.__E2E = { authUser: true }; });
    await seedSession(page, 'G. Miller');
    await page.goto('/operations.html');
    await expect(page.locator('#usageContent')).toContainText('Page popularity');
    await expect(page.locator('.usage-signin')).toHaveCount(0);
    await expect(page.locator('#usageContent')).not.toContainText('undefined');
    await expect(page.locator('#usageContent')).not.toContainText('NaN');
});

test('operations usage: the section is absent (not broken) when there is no Firebase user', async ({ page }) => {
    // Default stub state — getSignInStats throws "Not signed in" before it ever fetches. Proves the
    // section degrades the same way whether the call fails or is never made.
    await seedSession(page, 'G. Miller');
    await page.goto('/operations.html');
    await expect(page.locator('#usageContent')).toContainText('Page popularity');
    await expect(page.locator('.usage-signin')).toHaveCount(0);
});

// ── OPERATIONS: the Usage card review's card changes (v25.00) ───────────────────────────────────
/** Open the Usage card on Operations at a phone width, with fixed data. @param {import('@playwright/test').Page} page @param {any} [o] */
async function openUsageCard(page, o = {}) {
    await stubUsageReads(page, o);
    await page.setViewportSize({ width: 375, height: 2400 });
    await seedSession(page, 'G. Miller');
    await page.goto('/operations.html');
    await expect(page.locator('#usageCard')).toBeVisible({ timeout: 10000 });
    await page.evaluate(() => {
        const b = document.getElementById('usageBody');
        if (b && !b.classList.contains('open')) document.getElementById('usageToggleHeader')?.click();
    });
    const card = page.locator('#usageContent');
    await expect(card).toContainText('1,284');
    return card;
}

test('operations usage: every section is a heading one rank under the card, at App Speed\'s sizes', async ({ page }) => {
    // They were <p> labels, so a screen-reader user could not move between the sections of the
    // longest card on the page — and at 12px they sat a step below App Speed's 13px section heads.
    const card = await openUsageCard(page);
    await expect(card.locator('.usage-signin')).not.toHaveAttribute('aria-busy', 'true');
    const h3 = await card.locator('h3').allTextContents();
    expect(h3.map(t => t.replace(/^\P{L}+/u, ''))).toEqual([
        'People using the app', 'Member-devices in use', 'Page popularity — November 2026']);
    await expect(card.locator('h4')).toHaveText([/Notifications on/, /Documents, guides & links — opens/]);
    await expect(card.locator('p.usage-section-label')).toHaveCount(0);
    const size = (/** @type {string} */ sel) => card.locator(sel).first().evaluate(el => parseFloat(getComputedStyle(el).fontSize));
    // Satin's ranks (only, since 2.5): a section at the body's size, a sub-section at the label's — App Speed's own.
    const token = (/** @type {string} */ name) => page.evaluate(n => { const i = document.body.appendChild(document.createElement('i')); i.style.fontSize = `var(${n})`; const v = parseFloat(getComputedStyle(i).fontSize); i.remove(); return v; }, name);
    expect(await size('h3')).toBe(await token('--type-body'));
    expect(await size('h4')).toBe(await token('--type-label'));
    // One divider between two sections, drawn by the heading — never a second one by a wrapper, and
    // never hard against the text above it.
    const gaps = await card.evaluate(root => [...root.querySelectorAll('h3.speed-subhead--rule')].map(h => {
        const prev = /** @type {Element} */ (h.previousElementSibling || h.parentElement?.previousElementSibling);
        return h.getBoundingClientRect().top - prev.getBoundingClientRect().bottom;
    }));
    expect(gaps.length).toBe(2);
    for (const g of gaps) expect(g).toBeGreaterThanOrEqual(16);
    const wrappers = await card.evaluate(root => [...root.querySelectorAll('.usage-signin')]
        .map(w => getComputedStyle(w).borderTopWidth + ' ' + getComputedStyle(w).borderBottomWidth));
    expect(wrappers).toEqual(['0px 0px']);
});

test('operations usage: last month\'s figure sits beside this month\'s, named by its month', async ({ page }) => {
    const card = await openUsageCard(page);
    const boxes = card.locator(':scope > .usage-stats').locator('.usage-stat');
    await expect(boxes).toHaveCount(3);
    await expect(boxes.nth(1)).toHaveText(/29\s*in October/);
    await expect(boxes.nth(1)).toHaveClass(/usage-stat--context/);
    // …and its NUMBER is quiet too: the dimming lost to Satin's blue until the Usage audit (19 Dec 2026).
    const ink = (/** @type {import('@playwright/test').Locator} */ l) => l.locator('.usage-stat-num').evaluate(el => getComputedStyle(el).color);
    expect(await ink(boxes.nth(1)), 'last month reads as context').not.toBe(await ink(boxes.nth(0)));
    await expect(boxes.nth(2)).toHaveText(/34\s*last 30 days/);
    // No emoji in a box any more — the section heading carries the one.
    expect(await card.locator('.usage-stat-lbl span[aria-hidden]').count()).toBe(0);
});

test('operations usage: with no last month on record, the row is this month and the last 30 days', async ({ page }) => {
    const card = await openUsageCard(page, { usage: usageStats({ monthsHistory: {} }) });
    await expect(card.locator(':scope > .usage-stats').locator('.usage-stat')).toHaveCount(2);
    await expect(card.locator('.usage-stat--context')).toHaveCount(0);
});

test('operations usage: a page open to staff that nobody has opened yet is listed at 0, with an empty bar', async ({ page }) => {
    // Owner, 28 Nov 2026: "Links Selector should appear on the usage page on operations please." The card
    // listed only a page with a count, and the admin's own opens are never counted, so a page nobody else
    // had opened was ABSENT — read as "not counted". A 0 draws no sliver: a stub read as "a few".
    const card = await openUsageCard(page);
    const row = card.locator('.usage-bar-row', { hasText: 'Links Selector' });
    await expect(row).toHaveCount(1);
    await expect(row.locator('.usage-bar-count')).toHaveText('0');
    expect(await row.locator('.usage-bar-fill').evaluate(el => el.getBoundingClientRect().width)).toBe(0);
    // A page somebody opened keeps its bar, and last month is listed as it was counted.
    expect(await card.locator('.usage-bar-row', { hasText: 'Calendar' }).locator('.usage-bar-fill')
        .evaluate(el => el.getBoundingClientRect().width)).toBeGreaterThan(0);
    await card.getByRole('button', { name: 'Last month' }).click();
    await expect(card.locator('.usage-bar-row', { hasText: 'Links Selector' })).toHaveCount(0);
});

test('operations usage: the sign-in section holds its place while the figures load', async ({ page }) => {
    // It used to arrive a second or more after the rest of the card, ABOVE a section the admin may
    // already be reading, and push it down the screen.
    const card = await openUsageCard(page, { holdSignIn: true });
    const signin = card.locator('.usage-signin');
    await expect(signin).toHaveAttribute('aria-busy', 'true');
    await expect(signin.locator('.usage-stat-num')).toHaveText(['—', '—', '—', '—', '—']);
    const below = card.locator('h3', { hasText: 'Page popularity' });
    const before = await below.boundingBox();
    await page.evaluate(() => /** @type {any} */ (window).__landSignIn());
    await expect(signin).not.toHaveAttribute('aria-busy', 'true');
    await expect(signin.locator('.usage-stat-num')).toHaveText(['24', '33', '5', '22', '9']);
    await expect(signin).toContainText('of 41 staff accounts');
    const after = await below.boundingBox();
    expect(Math.abs((after?.y ?? 0) - (before?.y ?? 0))).toBeLessThanOrEqual(1);
});

// The month toggle clipped to its pill (`overflow: hidden`) and its two buttons filled it edge to edge, so
// the shared focus ring — drawn 2px OUTSIDE a button — was cut away but for a hairline at the seam: a
// keyboard user on "Last month" saw almost nothing. Geometry, because a focus state is in no
// screenshot baseline. Satin only since 2.5: the tray no longer clips at all (each month reaches 6px past
// it for a thumb, operations-reports.css). The ring is still held INSIDE its segment, whatever the tray's
// `overflow`: "clips: visible OR inside" passed on its first half alone, so the ring's own measure was never
// asserted (drawing audit, 16 Dec 2026), and a clip that came back with an outward ring would have cut it.
test('operations usage: the month toggle\'s focus ring is never cut away by the tray', async ({ page }) => {
    const card = await openUsageCard(page);
    for (const label of ['This month', 'Last month']) {
        const btn = card.locator('.speed-toggle-btn', { hasText: label });
        await page.keyboard.press('Tab');   // keyboard modality, so the programmatic focus below is :focus-visible
        await btn.focus();
        const g = await btn.evaluate(el => {
            const cs = getComputedStyle(el);
            const toggle = /** @type {HTMLElement} */ (el.parentElement);
            const ts = getComputedStyle(toggle);
            const b = el.getBoundingClientRect(), t = toggle.getBoundingClientRect();
            const reach = Math.max(0, parseFloat(cs.outlineOffset) + parseFloat(cs.outlineWidth));   // past the button's box
            const bw = parseFloat(ts.borderLeftWidth);
            return {
                ring: el.matches(':focus-visible') && cs.outlineStyle !== 'none', clips: ts.overflow,
                inside: b.left - reach >= t.left + bw - 0.5 && b.right + reach <= t.right - bw + 0.5
                    && b.top - reach >= t.top + bw - 0.5 && b.bottom + reach <= t.bottom - bw + 0.5,
            };
        });
        expect(g.ring, `${label}: a keyboard focus draws a ring`).toBe(true);
        expect(g.inside, `${label}: the focus ring reaches past its segment (outline-offset), where the tray's edge can cut it (the tray's overflow is ${g.clips})`).toBe(true);
    }
});

// USAGE AND APP SPEED RECOVER THROUGH THEIR OWN TRY AGAIN, AND A KEYBOARD PRESS KEEPS ITS PLACE (an audit, 16 Dec 2026).
// Nothing drove either card's Try again: the shared helper (operations-reports.js → cardLoadError) was only ever seen
// failing. And a keyboard press disabled the focused button, so the focus fell to <body> and the redrawn card was
// somewhere above the admin. Both cards fail at load; turning the failure off before each press lets that retry draw
// the card — the fixtures, through the one shared route (helpers.js → patchAnalyticsClient), the month toggle and all.
test('operations: Usage and App Speed recover through their own Try again, and a keyboard press keeps the focus on the card', async ({ page }) => {
    await stubUsageReads(page);
    await stubPerfReads(page);
    // Added after the fixtures, so each runs FIRST at its anchor: while the flag is up, the read throws.
    await patchAnalyticsClient(page, 'fail-usage', '    async function getUsageStats() {', ' if (globalThis.__failReports) throw new Error("offline");');
    await patchAnalyticsClient(page, 'fail-perf', '    async function getPerfStats() {', ' if (globalThis.__failReports) throw new Error("offline");');
    await page.addInitScript(() => { /** @type {any} */ (window).__failReports = true; });
    await seedSession(page, 'G. Miller');
    await page.goto('/operations.html');
    for (const [card, words] of [['usage', 'Couldn’t load the usage figures'], ['pageSpeed', 'Couldn’t load the app’s speed']]) {
        const id = `#${card}Content`;
        await page.evaluate((c) => {                                   // opened as the admin opens it, by its header
            const b = document.getElementById(`${c}Body`);
            if (b && !b.classList.contains('open')) document.getElementById(`${c}ToggleHeader`)?.click();
        }, card);
        await expect(page.locator(id)).toContainText(words);
        await page.evaluate(() => { /** @type {any} */ (window).__failReports = false; });
        await page.locator(`${id} .card-retry-btn`).focus();
        await page.keyboard.press('Enter');
        await expect(page.locator(`${id} .speed-toggle`), `${id}: the card drew, month toggle and all`).toBeVisible();
        await expect(page.locator(id), `${id}: the focus stays on the card, not dropped to the page`).toBeFocused();
        await page.evaluate(() => { /** @type {any} */ (window).__failReports = true; });
    }
});

// The page badge's short and full forms went with today's design: Satin's masthead
// carries the app's name alone and the page's head names the page in full, at every width (pages.spec.js → "is named in full by its head").

test('operations: no App Speed row label is truncated at phone width', async ({ page }) => {
    /*
     * The same fault as the account-status one above, on the card that had just gained a block.
     * Found by SCREENSHOTTING it (v22.00) rather than by any assertion: two rows read "From the
     * save…" and "Pay calcul…" at 390px, and one of them was the label naming the whole distinction
     * the new block exists to draw. Every behavioural test passed throughout, because the DOM text
     * was complete and only the pixels were wrong — which is exactly what the account-status guard
     * says about its own defect, so the card that learned the lesson was not the card that needed it.
     *
     * Both label kinds are checked. Since the App Speed review (Oct 2026) a name WRAPS rather than
     * ellipsising — "Shifts s…" at 375px was a label that could not be read — so this now guards the
     * wrap: a name that cannot wrap and overflows its box is still caught.
     */
    // SEEDED, because an empty card is not a passing truncation test — it is no test. The fixture is
    // the visual baseline's own, shared through helpers.js so the guard and the picture cannot end
    // up describing two different cards.
    await stubPerfReads(page);
    await page.setViewportSize({ width: 390, height: 2400 });
    await seedSession(page);
    await seedMember(page);
    await page.goto('/operations.html');
    await expect(page.locator('#pageSpeedCard')).toBeVisible({ timeout: 10000 });
    await page.evaluate(() => {
        const b = document.getElementById('pageSpeedBody');
        if (b && !b.classList.contains('open')) document.getElementById('pageSpeedToggleHeader')?.click();
    });
    await expect(page.locator('#pageSpeedCard')).toContainText('Before the sign-in check');
    // The ROW, not the words: a text match passed with the block deleted once (v24.85, found by mutation).
    await expect(page.locator('#pageSpeedCard .speed-row-name', { hasText: /^Own roster$/ })).toHaveCount(1);
    const names = page.locator('#pageSpeedCard .speed-row-name');
    expect(await names.count(), 'the fixture did not reach the card — nothing is being measured')
        .toBeGreaterThan(8);
    const clipped = await page.evaluate(() => [...document.querySelectorAll('#pageSpeedCard .speed-row-name')]
        .filter(el => el.scrollWidth > el.clientWidth + 1)
        .map(el => el.textContent));
    expect(clipped, 'App Speed labels clipped at 390px — the row cannot be read').toEqual([]);
});

test('operations: App speed states the stored-copy share against the versions that can count it', async ({ page }) => {
    /*
     * THE WIRING for the v24.89 fix (the 48-hour review). The share is pinned in perf-stats.test.mjs;
     * what it cannot see is the card using it. The card used to divide by `ready` across EVERY
     * version, so in the month the copy began to be counted, three weeks of opens from versions that
     * cannot report one sat under it: 360 copies over 1,900 opens printed 19%, when the 600 opens
     * that could have reported one make it 60%.
     */
    await page.addInitScript(() => {
        window.__E2E = { ...(window.__E2E || {}), getDocData: { 'analytics/perf_': { samples: {
            '24_84|calendar|ready|lt500ms|standalone|4g':          1300,
            '24_85|calendar|ready|lt500ms|standalone|4g':           600,
            '24_85|calendar|rosterSnapshot|lt500ms|standalone|4g':  360,
            '24_84|calendar|domReady|lt500ms|standalone|4g':       1300,
            '24_85|calendar|domReady|lt500ms|standalone|4g':        600,
        } } } };
    });
    await seedSession(page, 'G. Miller');
    await page.goto('/operations.html');
    const speed = page.locator('#pageSpeedContent');
    await expect(speed).toContainText('Before the sign-in check');
    // It names the group it divides by — "Usable" opens on the versions that record a copy — which it
    // got wrong ("Calendar opens") until the App Speed review.
    await expect(speed).toContainText(/60% of the opens counted under “Usable” (this|last) month\./);
    await expect(speed, 'the all-version divisor — the figure this fixes').not.toContainText('19%');
});

test('operations: App speed shows no stored-copy block when no copy was shown', async ({ page }) => {
    await page.addInitScript(() => {
        window.__E2E = { ...(window.__E2E || {}), getDocData: { 'analytics/perf_': { samples: {
            '24_84|calendar|ready|lt500ms|standalone|4g':  600,
            '24_84|calendar|ready|1-3s|browser|4g':         60,
            '24_84|calendar|domReady|lt500ms|standalone|4g': 660,
        } } } };
    });
    await seedSession(page, 'G. Miller');
    await page.goto('/operations.html');
    const speed = page.locator('#pageSpeedContent');
    await expect(speed).toContainText('By how it was opened — Usable');   // the closer look rendered
    await expect(speed).not.toContainText('Before the sign-in check');
});

test('operations: App speed times the wait after a release, from the version that times it', async ({ page }) => {
    /*
     * THE RULE TESTED, THE WIRING NOT — this is the wiring. The recorder's half is pinned in
     * perf-reporter.test.mjs and the version floor in perf-stats.test.mjs; what neither sees is the
     * card reading THIS page's waits, from the version that times a wait, and saying so.
     *
     * The numbers make a wrong read visible: the row must count 36 — not 436 (the older version's
     * background loads folded in), and not 186 (paycalc's added). And it states NO share of the
     * opens above any more: a reload nobody watched is not in "Usable", so the ratio meant nothing.
     */
    await page.addInitScript(() => {
        window.__E2E = { ...(window.__E2E || {}), getDocData: { 'analytics/perf_': { samples: {
            '24_97|calendar|readyUpdate|3-8s|standalone|4g':     400,
            '24_98|calendar|readyUpdate|lt500ms|standalone|4g':   30,
            '24_98|calendar|readyUpdate|1-3s|standalone|4g':       6,
            '24_98|paycalc|readyUpdate|1-3s|standalone|4g':      150,
            '24_98|calendar|ready|lt500ms|standalone|4g':        600,
            '24_98|calendar|domReady|lt500ms|standalone|4g':     600,
            '24_98|paycalc|domReady|lt500ms|standalone|4g':      300,
        } } } };
    });
    await seedSession(page, 'G. Miller');
    await page.goto('/operations.html');
    const speed = page.locator('#pageSpeedContent');
    await expect(speed).toContainText('After a release');
    await expect(speed, 'the late-October note went with the banner (App Speed audit, 19 Dec 2026)').not.toContainText('Counted since');
    await expect(speed, 'a version number is developer-speak in the admin\'s copy').not.toContainText('Counted from v');
    await expect(speed).not.toContainText('That is');
    await expect(speed).not.toContainText('also counted in');
    const row = speed.locator('.speed-row--why', { hasText: 'Until usable' }).first();
    await expect(row.locator('.speed-row-sub')).toHaveText(/^36\b/);
    await expect(row.locator('.speed-row-count')).toHaveText(/^83%/);       // 30 of 36 quick
    await expect(row.locator('.speed-row-expl')).toContainText('from coming back to the page');
});

// @ts-check
/**
 * operations-drawing.spec.js — how the Operations page is DRAWN, where its behaviour tests cannot see.
 *
 * The drawing audit of 16 Dec 2026 (v29.44) found faults that every behavioural test passed, because each one is a
 * matter of pixels and of the cascade, not of what the page does:
 *
 *   · B3  a mouse got no hover on 72 of the page's 95 controls. Each legacy `.x:hover` (0,2,0) lost to Satin's
 *         `.x` (0,2,1), so every hover had been dead since Satin's Operations rules arrived (v28.56).
 *   · B6  at 2× text the leave sheet's answers ran off the card (a `minmax(15em, 1fr)` track with no `min(100%, …)`).
 *   · B9  Satin's pills had fixed pixel line-heights, so at 1.5× their words stood taller than their tint and at 2× the
 *         leave sheet's chips overlapped the next line of chips.
 *   · B10 the roster outcome's ⚠ sat in an 18px column, and at 1.5× ran into its count.
 *   · B11 the leave sheet's fold arrows were read aloud ("▾" before every name).
 *   · B12 at 2× text a phone's status chip ran past its card's edge (shared `.card-year-chip` is nowrap).
 *   · the two reporting cards' headline figures drifted to 26 and 28px, one above the other.
 *
 * Windows High Contrast (B1, B2) is held in forced-colors.spec.js, beside the app's other forced-colours tests; the
 * 360px upload row (B5) in responsive.spec.js. The reasoning for each rule is at the rule, in the operations-*.css file named for the part.
 */
import { test, expect, withRosterRows } from './fixtures.js';
import { seedSession, stubPerfReads, stubUsageReads, openRosterReview, scaleText, isTouchProject } from './helpers.js';
import { alSheetFixture, AL_SHEET_PEOPLE } from './al-sheet-fixture.js';
import { hoverFaults, still } from './hover-faults.js';
import { CONFIG } from '../roster-data.js';

const ADMIN = CONFIG.ADMIN_NAMES[0];
const NOW = Date.parse('2026-12-16T04:00:00Z');

/**
 * Operations signed in as the admin, with something in every card: two reset requests, two errors (one waiting, one
 * resolved), the account-setup gaps, App Speed and Usage, and every card open.
 * @param {import('@playwright/test').Page} page
 */
async function openOperations(page) {
    await page.clock.setFixedTime(NOW);
    await page.addInitScript(now => {
        const w = /** @type {any} */ (window);
        w.__E2E = Object.assign(w.__E2E || {}, { authUser: true,
            docsByPath: { resetRequests: [
                { id: 'T. Example', memberName: 'T. Example', requestedAt: now - 3600e3, count: 2, provisioned: true },
                { id: 'Z. Nobody', memberName: 'Z. Nobody', requestedAt: now - 60e3, count: 1, provisioned: false }] },
            docs: [
                { id: 'err1', memberName: 'X. Tester', page: 'admin.html', message: 'TypeError: x is undefined', stack: 'at save (admin.js:12)', appVersion: '29.40',
                    userAgent: 'Mozilla/5.0 (Linux; Android 14)', timestamp: now - 7200e3, resolved: false },
                { id: 'err2', memberName: 'X. Tester', page: 'index.html', message: 'Failed to fetch', stack: '', appVersion: '29.40',
                    userAgent: 'Mozilla/5.0 (iPhone)', timestamp: now - 3 * 86400e3, resolved: true }] });
    }, NOW);
    await page.route('https://europe-west2-myb-roster.cloudfunctions.net/getAccountSetupGaps', r => r.fulfill({ status: 200, contentType: 'application/json',
        headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ setUp: [{ name: 'Q. Example', why: 'no-account' }, { name: 'R. Example', why: 'claims' }], leavers: ['P. Gone'] }) }));
    await seedSession(page, ADMIN);
    await stubPerfReads(page);
    await stubUsageReads(page);
    await page.goto('/operations.html');
    await expect(page.locator('#resetRequestsCountChip')).toHaveText('2');
    await page.evaluate(() => {
        for (const c of document.querySelectorAll('.card')) {
            const body = c.querySelector('.card-collapsible-body');
            if (body && !body.classList.contains('open')) /** @type {HTMLElement|null} */ (c.querySelector('.card-header-toggle'))?.click();
        }
    });
    await page.locator('#accountStatusContent .acct-row-head').first().click();   // a person's row, opened to its buttons
    await expect(page.locator('#accountStatusContent .btn-acct-code').first()).toBeVisible();
    await expect(page.locator('#pageSpeedContent .speed-toggle-btn').first()).toBeVisible();
}

test.describe('Operations drawing — a mouse gets hover (B3)', () => {

    test('every act, field and row on the page answers the pointer, and a chosen month keeps its look', async ({ page }, info) => {
        test.skip(isTouchProject(info), 'hover is a fine pointer\'s');
        await page.setViewportSize({ width: 1280, height: 900 });
        await openOperations(page);
        await page.locator('#huddleFileInput').setInputFiles({ name: 'huddle.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 x') });
        await expect(page.locator('#huddleUploadBtn')).toBeEnabled();
        await still(page);
        const faults = await hoverFaults(page, [
            '#huddleUploadBtn',                                   // a navy act → the darker navy
            '#authSetupBtn',                                      // the shared primary, restyled by Satin
            '#huddleUploadCard .huddle-file-label',               // Choose file: white on the well → a breath of navy
            '#huddleUploadCard .date-trigger',                    // the date field on the well
            '#rosterTypeTrigger',                                 // the roster-type menu on the well
            '#accountStatusContent .acct-row:nth-child(2) .acct-row-head',   // a person's closed row
            '#accountStatusContent .btn-acct-code',
            '#accountStatusContent .email-set-btn:not(.email-set-btn--remove)',
            '#resetRequestsContent .btn-rr-clear',                // white on the decision colour's list
            '.error-actions .btn-action',                         // Copy details / Resolve
            '#pageSpeedContent .speed-toggle-btn:not(.speed-toggle-btn--on)',
            '#attentionStrip .attn-item',                         // Needs attention's rows
        ], ['#pageSpeedContent .speed-toggle-btn--on']);
        expect(faults, `under a mouse:\n  ${faults.join('\n  ')}`).toEqual([]);
    });

    test('the roster review: Skip all, the PDF and Upload a different file answer the pointer; Skip all once pressed keeps its look', async ({ page }, info) => {
        test.skip(isTouchProject(info), 'hover is a fine pointer\'s');
        await page.setViewportSize({ width: 1280, height: 900 });
        await seedSession(page, ADMIN);
        await openRosterReview(page);
        await still(page);
        const faults = await hoverFaults(page, ['.roster-skip-all-btn', '.roster-download-pdf', '.roster-cancel-btn']);
        expect(faults, `under a mouse:\n  ${faults.join('\n  ')}`).toEqual([]);
        const skip = page.locator('.roster-skip-all-btn').first();
        await skip.click();
        await expect(skip).toHaveAttribute('aria-pressed', 'true');
        const pressed = await hoverFaults(page, [], ['.roster-skip-all-btn[aria-pressed="true"]']);
        expect(pressed, pressed.join('\n')).toEqual([]);
    });

    test('an entry made by hand: every type pill, kind of Other day and swapped-day answer deepens in its own colour', async ({ page }, info) => {
        test.skip(isTouchProject(info), 'hover is a fine pointer\'s');
        await page.setViewportSize({ width: 1280, height: 900 });
        await seedSession(page, ADMIN);
        await openRosterReview(page);
        await still(page);
        const row = page.locator('.roster-change-row', { hasText: 'XZ9 GARBLED' });
        await row.locator('.roster-choice-btn--enter').click();
        const pill = (/** @type {string} */ type) => `.roster-entry-pill[data-entry-type="${type}"]`;
        const faults = await hoverFaults(page, ['annual_leave', 'shift', 'rdw', 'sick', 'correction', 'other'].map(pill));
        await row.locator(pill('other')).click();
        const flavour = row.locator('.roster-entry-flavour:not(.is-on)').first();
        const words = () => flavour.evaluate(el => getComputedStyle(el).color);
        const before = await words();
        faults.push(...await hoverFaults(page, ['.roster-entry-flavour:not(.is-on)']));
        await flavour.hover();
        expect(await words(), 'a kind of Other day keeps its own words\' colour').toBe(before);
        await row.locator(pill('sick')).click();
        faults.push(...await hoverFaults(page, ['.roster-entry-swap-btn[data-entry-swap="yes"]', '.roster-entry-swap-btn[data-entry-swap="no"]']));
        expect(faults, `under a mouse:\n  ${faults.join('\n  ')}`).toEqual([]);
    });
});

test.describe('Operations drawing — what a row says by its look', () => {
    test('a chosen file\'s row — the name and "Choose again to change it" — is drawn only once a file is chosen, on every upload card', async ({ page }) => {
        await page.setViewportSize({ width: 375, height: 812 });
        await openOperations(page);
        const rows = page.locator('.huddle-file-chosen');
        expect(await rows.count(), 'premise: the five upload cards each have the row').toBe(5);
        for (let i = 0; i < 5; i++) await expect(rows.nth(i), 'nothing chosen: no row, no hint').toBeHidden();
        await page.locator('#huddleFileInput').setInputFiles({ name: 'huddle.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 x') });
        const huddle = page.locator('#huddleUploadCard .huddle-file-chosen');
        await expect(huddle).toBeVisible();
        await expect(huddle.locator('.huddle-filename-hint')).toHaveText('Choose again to change it');
        await expect(page.locator('#huddleFileName'), 'the live line says the name alone').toHaveText('huddle.pdf');
        await expect(page.locator('#circularUploadCard .huddle-file-chosen'), 'another card is untouched').toBeHidden();
    });

    test('Page popularity quietens a page nobody opened by its count, and only that page', async ({ page }) => {
        await page.setViewportSize({ width: 375, height: 812 });
        await openOperations(page);
        const looks = await page.evaluate(() => [...document.querySelectorAll('#usageContent .usage-bar-row[data-page]')].map(r => {
            const label = /** @type {Element} */ (r.querySelector('.usage-bar-label'));
            return { count: /** @type {HTMLElement} */ (r).dataset.count, said: r.querySelector('.usage-bar-count')?.textContent, weight: getComputedStyle(label).fontWeight };
        }));
        expect(looks.some(l => l.said === '0'), 'premise: a page open to staff that nobody opened is listed at 0').toBe(true);
        expect(looks.some(l => l.said !== '0'), 'premise: and pages that were opened').toBe(true);
        for (const l of looks) {
            expect(l.count, 'the row carries its count as data').toBe((l.said || '').replace(/,/g, ''));
            expect(l.weight, `a page counted ${l.said} is drawn ${l.said === '0' ? 'quiet (400)' : 'at the row weight (600)'}`).toBe(l.said === '0' ? '400' : '600');
        }
    });
});

test.describe('Operations drawing — larger text stays on the card', () => {
    test('the two reporting cards share one headline figure size', async ({ page }) => {
        await page.setViewportSize({ width: 375, height: 812 });
        await openOperations(page);
        const sizes = await page.evaluate(() => ['#usageContent .usage-stat-num', '#pageSpeedContent .speed-verdict-figure'].map(s => {
            const el = document.querySelector(s); return el ? getComputedStyle(el).fontSize : `${s} missing`;
        }));
        expect(sizes, 'Usage\'s figure and App Speed\'s sit one above the other: one size, 28px').toEqual(['28px', '28px']);
    });

    test('at 2× text on a 360px phone the leave sheet\'s answers and chips stay on the card, and no chip runs into another', async ({ page }) => {
        const fx = await alSheetFixture();
        await withRosterRows(page, AL_SHEET_PEOPLE);
        await page.addInitScript(rows => {
            const w = /** @type {any} */ (window);
            w.__E2E = { ...(w.__E2E || {}), authUser: true, docs: [], docsByQuery: { overrides: rows } };
        }, fx.records);
        await page.route(/getAccountSetupGaps|getSignInStats/, route => route.abort('failed'));   // hermetic
        await seedSession(page, ADMIN);
        await page.setViewportSize({ width: 360, height: 800 });
        await page.goto('/operations.html');
        await page.locator('#alSheetChevron').click();
        await page.locator('#alSheetFileInput').setInputFiles({ name: 'leave-2026.leave.json', mimeType: 'application/json', buffer: Buffer.from(fx.text) });
        await page.locator('#alSheetCheckBtn').click();
        await expect(page.locator('#alSheetResult .al-sheet-answer').first()).toBeAttached();
        await page.evaluate(() => { for (const d of document.querySelectorAll('#alSheetResult details')) /** @type {HTMLDetailsElement} */ (d).open = true; });
        for (const k of [1.5, 2]) {
            await scaleText(page, k);
            const m = await page.evaluate(() => {
                const card = /** @type {Element} */ (document.getElementById('alSheetCard')).getBoundingClientRect();
                const off = [...document.querySelectorAll('#alSheetResult .al-sheet-answer label, #alSheetResult .al-sheet-chip')]
                    .filter(el => { const r = el.getBoundingClientRect(); return r.width && (r.right > card.right + 0.5 || r.left < card.left - 0.5); })
                    .map(el => `"${el.textContent?.trim()}" ${Math.round(el.getBoundingClientRect().right)} > ${Math.round(card.right)}`);
                // A chip's words inside its tint: the text's own box against the chip's.
                const spill = [...document.querySelectorAll('#alSheetResult .al-sheet-chip')].filter(el => {
                    const r = el.getBoundingClientRect(), range = document.createRange(); range.selectNodeContents(el);
                    return [...range.getClientRects()].some(t => t.top < r.top - 0.5 || t.bottom > r.bottom + 0.5);
                }).map(el => `"${el.textContent?.trim()}"`);
                const chips = [...document.querySelectorAll('#alSheetResult .al-sheet-chip')].map(el => el.getBoundingClientRect()).filter(r => r.width);
                let overlaps = 0;
                for (let i = 0; i < chips.length; i++) for (let j = i + 1; j < chips.length; j++) {
                    const a = chips[i], b = chips[j];
                    if (a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5) overlaps++;
                }
                return { off, spill, overlaps };
            });
            expect(m.off, `at ${k}× text an answer or a chip runs off a 360px card`).toEqual([]);
            expect(m.spill, `at ${k}× text a chip's words stand taller than its tint`).toEqual([]);
            expect(m.overlaps, `at ${k}× text a chip overlaps another`).toBe(0);
        }
    });

    test('the leave sheet\'s fold arrows are drawn, never read', async ({ page }) => {
        const fx = await alSheetFixture();
        await withRosterRows(page, AL_SHEET_PEOPLE);
        await page.addInitScript(rows => {
            const w = /** @type {any} */ (window);
            w.__E2E = { ...(w.__E2E || {}), authUser: true, docs: [], docsByQuery: { overrides: rows } };
        }, fx.records);
        await page.route(/getAccountSetupGaps|getSignInStats/, route => route.abort('failed'));   // hermetic
        await seedSession(page, ADMIN);
        await page.goto('/operations.html');
        await page.locator('#alSheetChevron').click();
        await page.locator('#alSheetFileInput').setInputFiles({ name: 'leave-2026.leave.json', mimeType: 'application/json', buffer: Buffer.from(fx.text) });
        await page.locator('#alSheetCheckBtn').click();
        const head = page.locator('#alSheetResult .al-sheet-person-head').first();
        await expect(head).toBeVisible();
        const drawn = await head.evaluate(el => { const c = getComputedStyle(el, '::before'); return { content: c.content, wide: parseFloat(c.width), line: parseFloat(c.borderBottomWidth) }; });
        expect(drawn.content, 'the arrow is a shape, with no character to read').toBe('""');
        expect(Math.min(drawn.wide, drawn.line), 'premise: the fold draws its arrow').toBeGreaterThan(0);
        const snapshot = await page.locator('#alSheetResult').ariaSnapshot();
        expect(snapshot, 'a fold is read by its words, with no "▾" before a name').not.toContain('▾');
    });

    test('at 1.5× text the roster outcome\'s mark never runs into its count', async ({ page }) => {
        await page.setViewportSize({ width: 1280, height: 900 });
        await seedSession(page, ADMIN);
        await openRosterReview(page);
        await scaleText(page, 1.5);
        const touching = await page.evaluate(() => [...document.querySelectorAll('#rosterOutcome .ro-line')].flatMap(line => {
            const mark = line.querySelector('.ro-k');
            const words = mark?.nextElementSibling ?? null;
            if (!mark) return [];
            const range = document.createRange(); range.selectNodeContents(mark);
            const markRight = Math.max(...[...range.getClientRects()].map(r => r.right));
            const wordsLeft = words ? words.getBoundingClientRect().left : Infinity;
            return markRight > wordsLeft - 2 ? [`"${line.textContent?.trim()}": the mark ends at ${Math.round(markRight)}, the words start at ${Math.round(wordsLeft)}`] : [];
        }));
        expect(await page.locator('#rosterOutcome .ro-line').count(), 'premise: the outcome has lines').toBeGreaterThan(0);
        expect(touching, touching.join('\n')).toEqual([]);
    });

    // Measured against the TABLE's own box, not the card's outer edge (Operations polish, 19 Dec 2026): at 320px and
    // normal text the row ran 7px into the card's padding, which the card's edge never saw — "opens" sat against the rim.
    test('App Speed\'s "By page" keeps its column heads and counts inside the card on a phone, at normal, 1.3× and 1.5× text', async ({ page }) => {
        await page.setViewportSize({ width: 320, height: 800 });
        await openOperations(page);
        for (const [width, k] of [[320, 1], [320, 1.3], [360, 1.5]]) {
            await page.setViewportSize({ width, height: 800 });
            await scaleText(page, k);
            const off = await page.evaluate(() => {
                const box = /** @type {Element} */ (document.querySelector('#pageSpeedContent .speed-rows')).getBoundingClientRect();
                return [...document.querySelectorAll('#pageSpeedContent .speed-row--dual > *')]
                    .filter(el => { const r = el.getBoundingClientRect(); return r.width && r.right > box.right + 0.5; })
                    .map(el => `"${el.textContent?.trim()}" ends at ${Math.round(el.getBoundingClientRect().right)}, the table at ${Math.round(box.right)}`);
            });
            expect(await page.locator('#pageSpeedContent .speed-dual-head').count(), 'premise: "By page" has its column heads').toBeGreaterThan(0);
            expect(off, `at ${width}px and ${k}× text "By page" runs out of the table:\n  ${off.join('\n  ')}`).toEqual([]);
        }
        // At Android's largest text a verdict's figure stands over its sentence, which then has the panel's whole width.
        await page.setViewportSize({ width: 360, height: 800 });
        await scaleText(page, 2);
        const beside = await page.evaluate(() => [...document.querySelectorAll('#pageSpeedContent .speed-verdict')].filter(p => {
            const num = p.querySelector('.speed-verdict-num')?.getBoundingClientRect(), text = p.querySelector('.speed-verdict-text')?.getBoundingClientRect();
            return num && text && text.top < num.bottom - 1;
        }).length);
        expect(beside, 'at 2× text on a 360px phone a verdict\'s sentence still shares the line with its figure').toBe(0);
    });

    test('App Speed: a verdict\'s count stays on its panel at 320 × 1.3 and 360 × 1.5 (B4)', async ({ page }) => {
        await page.setViewportSize({ width: 320, height: 800 });
        await openOperations(page);
        await page.locator('#pageSpeedContent .speed-toggle-btn').last().click();   // last month: the longest count
        await expect(page.locator('#pageSpeedContent .speed-toggle-btn').last()).toHaveClass(/speed-toggle-btn--on/);
        for (const [width, k] of [[320, 1.3], [360, 1.5]]) {
            await page.setViewportSize({ width, height: 800 });
            await scaleText(page, k);
            const m = await page.evaluate(() => {
                const panels = [...document.querySelectorAll('#pageSpeedContent .speed-verdict')];
                return { counts: panels.filter(p => p.querySelector('.speed-verdict-count')).length, off: panels.flatMap(p => {
                    const r = p.getBoundingClientRect();
                    return [...p.querySelectorAll('.speed-nowrap')].filter(n => n.getBoundingClientRect().right > r.right + 0.5)
                        .map(n => `"${n.textContent}" ends at ${Math.round(n.getBoundingClientRect().right)}, its panel at ${Math.round(r.right)}`);
                }) };
            });
            expect(m.counts, 'premise: the panels carry their counts').toBeGreaterThan(0);
            expect(m.off, `at ${width}px and ${k}× text:\n  ${m.off.join('\n  ')}`).toEqual([]);
        }
    });

    test('at 2× text on a 360px phone the Staff Login Accounts chip wraps inside its card', async ({ page }) => {
        await page.setViewportSize({ width: 360, height: 800 });
        await openOperations(page);
        const chip = page.locator('#authSetupStatusChip');
        await expect(chip, 'premise: the chip says what the check found').not.toBeEmpty();
        // A header chip shows on a FOLDED card (an open one says it in its body), so fold this one.
        await page.locator('#authSetupCard .card-header-toggle').click();
        await expect(chip, 'premise: the folded card shows its chip').toBeVisible();
        await scaleText(page, 2);
        const m = await chip.evaluate(el => {
            const card = /** @type {Element} */ (el.closest('.card')).getBoundingClientRect(), r = el.getBoundingClientRect();
            return { right: Math.round(r.right), card: Math.round(card.right), text: el.textContent };
        });
        expect(m.right, `"${m.text}" runs past its card at 2× text`).toBeLessThanOrEqual(m.card);
    });
});

test.describe('Operations drawing — the overall bar and a thumb\'s reach (22 Dec 2026)', () => {
    test('App Speed: the overall bar ends inside the panel it belongs to on a computer', async ({ page }, info) => {
        test.skip(isTouchProject(info), 'a computer\'s width');
        await page.setViewportSize({ width: 1440, height: 900 });
        await openOperations(page);
        const over = await page.evaluate(() => [...document.querySelectorAll('.speed-verdict + .speed-bar--overall')].map(bar => {
            const b = bar.getBoundingClientRect(), p = /** @type {Element} */ (bar.previousElementSibling).getBoundingClientRect();
            return { left: Math.round(b.left - p.left), right: Math.round(p.right - b.right) };
        }));
        expect(over.length, 'premise: an overall bar is on screen').toBeGreaterThan(0);
        for (const o of over) expect(o, 'the bar stands 14px in from each side of its panel').toEqual({ left: 14, right: 14 });
    });

    test.describe('a touch screen', () => {
        test.use({ hasTouch: true });
        test('the review\'s entry pills reach 44px without meeting, and the leave sheet\'s "more" is as tall', async ({ page }) => {
            await page.setViewportSize({ width: 375, height: 812 });
            await seedSession(page, ADMIN);
            await openRosterReview(page);
            await page.locator('.roster-choice-btn--enter').first().click();
            await page.locator('.roster-entry-pill[data-entry-type="other"]').first().click();
            for (const sel of ['.roster-entry-pill', '.roster-entry-flavour']) {
                const pill = page.locator(sel).first();
                await pill.evaluate(el => el.scrollIntoView({ block: 'center' }));
                expect(await pill.evaluate(el => {
                    const r = el.getBoundingClientRect(), x = r.left + r.width / 2, at = (/** @type {number} */ y) => el.contains(document.elementFromPoint(x, y));
                    return { above: at(r.top - 1.5), below: at(r.bottom + 1.5), reach: r.height + 4 >= 44 };
                }), `${sel}: 44px to a thumb`).toEqual({ above: true, below: true, reach: true });
            }
            expect(await page.evaluate(() => {
                const d = document.createElement('details'); d.className = 'al-sheet-more'; d.innerHTML = '<summary>3 more</summary>';
                document.body.append(d);
                return /** @type {Element} */ (d.firstElementChild).getBoundingClientRect().height;
            }), 'the leave sheet\'s fold').toBeGreaterThanOrEqual(44);
        });
    });
});

// @ts-check
/**
 * paycalc-check.spec.js — the Pay Calculator's payslip check and the take-home bar (evolution plan, Release 7).
 *
 *  · THE CHECK'S PLACE: under the take-home tile and its share bar, above the ledger — moved once in the markup, so the
 *    Tab order is the drawing order on every width. On a computer the tile's top stays level with the payslip band beside
 *    it, with the check showing: nothing is added over the tile.
 *  · THE BAR'S WORDS: "Estimated · 18 Dec payslip · £… ›", named by the same words, then what pressing it does.
 *  · OWNER'S CALL 3 through the page: a pension the typed payslip line proves right to the penny is not asked about; the
 *    tax code always is; the verdict is never red. The words are paycalc-breakdown.test.mjs's, the rule
 *    paycalc-check-evidence.test.mjs's; this pins the WIRING — the typed box and the estimate's own pension reach it.
 *  · A LUMP'S GREEN NOTE ("add this to the estimate?") sits with the take-home figure it changes, ABOVE the check: a
 *    member checking the premium's payslip reads why the figure may differ before the gap (the review of Release 7).
 *  · The verdict spoken only on `change` is e2e/screen-reader.spec.js's.
 * The clock is frozen on 19 Dec 2026, the day after the 18 Dec payslip paid, so that payslip is in hand.
 */
import { test, expect } from './fixtures.js';
import { collectFatalErrors, scaleText, seedSession, isTouchProject } from './helpers.js';
import { openInvented, variedPayslips, summaryPounds } from './paycalc-helpers.js';

/** The 18 Dec 2026 payslip, in hand, its figure drawn — for a returning member, whose settings are confirmed, so the
 *  payslip band heads the work column (no setup banner, no first-visit note). @param {import('@playwright/test').Page} page */
async function openInHand(page) {
    await page.clock.setFixedTime(new Date('2026-12-19T09:00:00Z'));
    await seedSession(page);
    await page.addInitScript(() => {
        localStorage.setItem('myb_pc_ns_migrated', '1');
        localStorage.setItem('myb_pc_gmiller_setup', '1');
        localStorage.setItem('myb_pc_gmiller_setup_2026_27', '1');
    });
    await page.goto('/paycalc.html?payday=2026-12-18');
    await expect(page.locator('#netDisplay')).toHaveText(/£\d/);
    await expect(page.locator('#checkActualWrap'), 'premise: the payslip is in hand, so the check shows').toBeVisible();
}

test('paycalc: the payslip check sits under the take-home tile and its share bar, above the ledger', async ({ page }) => {
    const errors = collectFatalErrors(page);
    await openInHand(page);
    // In the markup: the tile, the share bar and its legend, the green notes (hidden here), the check, then the ledger —
    // one order for every width.
    const order = await page.evaluate(() => [...document.querySelectorAll('.result-card > *')].map(el => el.id || el.className));
    expect(order.slice(0, 7), 'tile, share bar, its legend, the lumps\' green notes, the check, then the ledger').toEqual(
        ['result-net', 'payBreakBar', 'payBreakLegend', 'bpActiveBanner', 'hppActiveBanner', 'checkActualWrap', 'summary']);
    expect(order.indexOf('bdBtn'), 'and the breakdown after the ledger').toBeGreaterThan(order.indexOf('summary'));
    // THE BAR'S SHARES ARE THE LEDGER'S OWN FIGURES (gap-closing, 22 Dec 2026). calculate() hands them to the bar by name,
    // and with Tax and National Insurance swapped there the legend said each other's share with every test green.
    const [total, pension, tax, ni, net] = await Promise.all(['sum-total', 'sum-pension', 'sum-tax', 'sum-ni', 'sum-net'].map(k => summaryPounds(page, k)));
    const share = (/** @type {number} */ v) => `${(v / total * 100).toFixed(0)}%`;
    expect(share(tax), 'premise: two shares a swap would show').not.toBe(share(ni));
    expect(await page.locator('#payBreakLegend .pbl-item').allTextContents(), 'each part of the bar is its ledger row over Total pay')
        .toEqual([`Pension ${share(pension)}`, `Tax ${share(tax)}`, `National Insurance ${share(ni)}`, `Take-home ${share(net)}`]);
    // And drawn in that order: the check below the share bar's legend, the ledger's first row below the check.
    const y = await page.evaluate(() => {
        const top = (/** @type {string} */ s) => /** @type {Element} */ (document.querySelector(s)).getBoundingClientRect().top;
        const bottom = (/** @type {string} */ s) => /** @type {Element} */ (document.querySelector(s)).getBoundingClientRect().bottom;
        return { legend: bottom('#payBreakLegend'), check: top('#checkActualWrap'), checkEnd: bottom('#checkActualWrap'),
                 ledger: top('#summary [data-row="sum-total"]') };
    });
    expect(y.check, 'the check under the share bar').toBeGreaterThanOrEqual(y.legend);
    expect(y.ledger, 'the ledger under the check').toBeGreaterThanOrEqual(y.checkEnd);
    // Tab goes the same way: the take-home box comes before the ledger's breakdown button.
    expect(await page.evaluate(() => {
        const box = /** @type {Element} */ (document.getElementById('actualNetInput'));
        return !!(box.compareDocumentPosition(/** @type {Element} */ (document.getElementById('bdBtn'))) & Node.DOCUMENT_POSITION_FOLLOWING);
    })).toBe(true);
    expect(errors).toHaveLength(0);
});

// IT IS A FIELD LIKE THE OTHERS (design review, Dec 2026): it stood 38px tall where every field on the page is 44, and at
// 1.3 times text its own prompt was cut, "Take-home on the p".
for (const [width, k] of [[320, 1], [412, 1], [412, 1.3], [1366, 1]]) {
    test(`paycalc: at ${width}px and ${k}× text the payslip check is as tall as the other fields and shows its whole prompt`, async ({ page }) => {
        await page.setViewportSize({ width, height: 900 });
        await openInHand(page);
        if (k > 1) await scaleText(page, k);
        const r = await page.locator('#actualNetInput').evaluate(el => {
            const i = /** @type {HTMLInputElement} */ (el), c = getComputedStyle(i), cx = /** @type {CanvasRenderingContext2D} */ (document.createElement('canvas').getContext('2d'));
            cx.font = `${c.fontWeight} ${c.fontSize} ${c.fontFamily}`;
            return { tall: i.getBoundingClientRect().height, like: /** @type {Element} */ (document.getElementById('satH')).getBoundingClientRect().height,
                     room: i.clientWidth - parseFloat(c.paddingLeft) - parseFloat(c.paddingRight), needs: cx.measureText(i.placeholder).width };
        });
        expect(r.tall).toBeGreaterThanOrEqual(44);
        expect(Math.abs(r.tall - r.like), 'level with an hours box').toBeLessThanOrEqual(2);   // Safari draws the 1.5px edge whole
        expect(r.room, 'room for the whole prompt').toBeGreaterThanOrEqual(r.needs);
    });
}

for (const size of [{ width: 1366, height: 768 }, { width: 1440, height: 900 }]) {
    test(`paycalc desktop ${size.width}: with the check showing, the take-home tile's top is level with the payslip band`, async ({ page }, info) => {
        test.skip(isTouchProject(info), 'the computer grid');
        await page.setViewportSize(size);
        await openInHand(page);
        for (const note of ['#setupBanner', '#privacyNoteTop'])
            await expect(page.locator(note), 'premise: a returning member — the payslip band heads the work column').toBeHidden();
        await page.locator('#actualNetInput').fill('2800');
        await expect(page.locator('#actualVerdict')).not.toBeEmpty();
        const m = await page.evaluate(() => {
            const r = (/** @type {string} */ s) => /** @type {Element} */ (document.querySelector(s)).getBoundingClientRect();
            return { tile: r('.result-net').top, band: r('#tyTabs').top, side: r('.pc-side').left, work: r('.pc-work').right };
        });
        expect(m.side, 'premise: the result is in column 3, beside the work columns').toBeGreaterThanOrEqual(m.work);
        // The band pads itself, so what the eye lines up is its first row, the tax-year tabs.
        expect(Math.abs(m.tile - m.band), `the tile at ${m.tile}px, the payslip band's tabs at ${m.band}px`).toBeLessThanOrEqual(1);
    });
}

test('paycalc: the take-home bar reads "Estimated · 18 Dec payslip · £… ›", is named by the same words, and is a full tap target', async ({ page }) => {
    await openInHand(page);
    const net = /** @type {string} */ (await page.locator('#netDisplay').textContent());
    await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
    const bar = page.locator('#stickyTotal');
    await expect(bar).toBeVisible();
    await expect(page.locator('#stickyLabel')).toHaveText('Estimated · 18 Dec payslip');
    await expect(page.locator('#stickyAmount')).toHaveText(net);
    expect(await page.locator('#stickyAmount').evaluate(el => getComputedStyle(el, '::after').content), 'the › after the £, never read')
        .toMatch(/^"›"( \/ "")?$/);
    await expect(bar).toHaveAccessibleName(`Estimated, 18 Dec payslip, ${net} — go to the result`);
    await expect(bar).not.toContainText('Paid');
    expect((await bar.boundingBox())?.height ?? 0, 'at least 44px to tap').toBeGreaterThanOrEqual(44);
});

test('paycalc: a pension the typed payslip line proves right is not asked about; the tax code always is; never red (call 3)', async ({ page }) => {
    await openInHand(page);
    const verdict = page.locator('#actualVerdict');
    const pension = /** @type {string} */ (await page.locator('#summary [data-row="sum-pension"] .val').textContent()).replace(/[^0-9.]/g, '');
    expect(Number(pension), 'premise: this estimate takes a pension').toBeGreaterThan(0);
    await page.locator('#actualNetInput').fill('1000');                     // far from any estimate: the big-gap line
    await expect(verdict).toContainText(`Check two settings first: this estimate uses tax code 1257L and a pension of £${pension}.`);
    await page.locator('#actualMoreBtn').click();
    // The payslip's pension line, typed equal to the estimate's to the penny: proven, so only the code is named.
    await page.locator('#actualPensionInput').fill(pension);
    await expect(verdict).toContainText('Your pension matches your payslip, so check the tax code first: this estimate uses tax code 1257L.');
    await expect(verdict).not.toContainText(`£${pension}`);
    await expect(verdict).not.toContainText('Smart RPS CR Scheme');
    // A penny out is not proof: the pension is named again.
    await page.locator('#actualPensionInput').fill((Number(pension) - 0.01).toFixed(2));
    await expect(verdict).toContainText(`Check two settings first: this estimate uses tax code 1257L and a pension of £${pension}.`);
    // Never red — a calm line, whatever it says.
    for (const typed of [pension, '']) {
        await page.locator('#actualPensionInput').fill(typed);
        const line = verdict.locator('.check-actual-line');
        await expect(line).toHaveClass(/^check-actual-line check-near$/);
        expect(await line.evaluate(el => { const c = getComputedStyle(el).color.match(/\d+/g)?.map(Number) ?? [0, 0, 0]; return c[0] > 150 && c[1] < 90 && c[2] < 90; }),
            'the verdict is not drawn in red').toBe(false);
    }
});

// A LUMP'S GREEN NOTE COMES BEFORE THE CHECK (the review of Release 7). An invented member with a year of saved payslips
// (premium hours in each), on 12 Jan 2027: the 15 Jan payslip, which carries the 2025/26 premium, is past its cut-off and
// in hand. Read at every width; on a computer the tile still heads column 3 level with the payslip band's tabs.
for (const size of [{ width: 375, height: 812 }, { width: 1366, height: 768 }, { width: 1440, height: 900 }]) {
    test(`paycalc ${size.width}: on a lump's payslip, its green note sits under the take-home tile, before the payslip check`, async ({ page }, info) => {
        const errors = collectFatalErrors(page);
        await openInvented(page, { name: 'C. Checkexample', clock: '2027-01-12T09:00:00Z', payday: '2027-01-15', size, seed: variedPayslips(37, 49) });
        await expect(page.locator('#hppActiveBanner'), 'premise: the premium lands on this payslip').toBeVisible();
        await expect(page.locator('#checkActualWrap'), 'premise: and the payslip is in hand').toBeVisible();
        const m = await page.evaluate(() => {
            const el = (/** @type {string} */ s) => /** @type {Element} */ (document.querySelector(s));
            const r = (/** @type {string} */ s) => el(s).getBoundingClientRect();
            return { domBefore: !!(el('#hppActiveBanner').compareDocumentPosition(el('#checkActualWrap')) & Node.DOCUMENT_POSITION_FOLLOWING),
                     legend: r('#payBreakLegend').bottom, banner: r('#hppActiveBanner'), check: r('#checkActualWrap').top,
                     tile: r('.result-net').top, tabs: r('#tyTabs').top, side: r('.pc-side').left, work: r('.pc-work').right };
        });
        expect(m.domBefore, 'the green note before the check in the markup, so in the Tab order').toBe(true);
        expect(m.banner.top, 'under the share bar').toBeGreaterThanOrEqual(m.legend);
        expect(m.banner.bottom, 'and drawn above the check').toBeLessThanOrEqual(m.check);
        // On a computer the grid is ASSERTED, then the tile measured against it. (Until 21 Dec 2026 a broken grid — the
        // result not beside the work columns — skipped the measurement silently; the touch projects keep the phone's.)
        if (size.width >= 1024 && !isTouchProject(info)) {
            expect(m.side, 'premise: the result is in column 3, beside the work columns').toBeGreaterThanOrEqual(m.work);
            expect(Math.abs(m.tile - m.tabs), `the tile at ${m.tile}px, the tabs at ${m.tabs}px`).toBeLessThanOrEqual(1);
        }
        expect(errors, `fatal errors: ${errors.join(', ')}`).toHaveLength(0);
    });
}

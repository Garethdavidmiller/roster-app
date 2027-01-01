// @ts-check
/**
 * paycalc-print.spec.js — THE PAY ESTIMATE ON A4, READ BACK (Pay Calculator evolution plan, Release 10).
 *
 * Releases 1–9 added things to the Pay page — the premium and back-pay cards' parts, "Coming up" rows, the payslip
 * check under the take-home, "Estimated · 18 Dec payslip" on the bar, the welcome's list, "Which payslip?", the year so
 * far as one quiet line — and every one of them is screen furniture. print.spec.js holds the ledger's ORDER and its two
 * sheets; this spec prints the page with `page.pdf({ format: 'A4' })` and READS THE SHEETS, so what it proves is what a
 * member holding the paper sees:
 *   · NOTHING RUNS OFF THE SHEET — every word PDF.js finds lies inside the A4 printable area, and under print media no
 *     element is wider than the printable width (186mm, A4 less paycalc-paper.css's 1.2cm margins), nothing cut;
 *   · THE FIGURES ARE THERE — the take-home and every £ of the ledger the page shows on paper, in the PDF's own text;
 *   · "LEFT EMPTY: …" — the one print-only line calculate() builds, naming the rows the ledger omits (review 1, 11d);
 *   · NO SCREEN CONTROL — the bar, the "Coming up" rows, the payslip check, the welcome and "Which payslip?" each in the
 *     page on screen (asserted first, so a hidden one cannot pass by being absent) and on no sheet.
 *
 * Three payslips: a typical one (in hand, so the check shows, with "Coming up" and the first-visit welcome on screen),
 * the January payslip carrying the Holiday Pay Premium, and the 28 August payslip carrying the back pay — each lump
 * ticked into the take-home, the case with the most lines. The member is invented; the clocks are pinned; no recorded
 * shift change reaches the calendar's suggestions. Chromium only: page.pdf() exists in no other engine.
 * PAY_PDF_DIR=<dir> keeps the three PDFs for a person to look at.
 */
import { writeFileSync } from 'node:fs';
import { test, expect } from './fixtures.js';
import { collectFatalErrors, isTouchProject, clippedText } from './helpers.js';
import { openInvented, savedHours, savedPayslips } from './paycalc-helpers.js';
import { sheetCount } from './pdf-sheets.js';

/** A4 in points, and the printable area inside paycalc-paper.css's `@page { margin: 1.2cm }`. */
const A4 = { w: 595, h: 842 };
const MARGIN_PT = 1.2 / 2.54 * 72;   // 34.0pt
/** The printable width in CSS px (96 to the inch): 210mm less two 12mm margins. */
const PRINTABLE_PX = Math.floor((210 - 24) / 25.4 * 96);   // 703

const hours = savedHours, payslips = savedPayslips;

/** @typedef {{ id: string, clock: string, payday: string, seed: Record<string, string>, setup: boolean,
 *   onScreen: string[], tick?: string, lines: RegExp[] }} PrintCase */
/** @type {PrintCase[]} */
const CASES = [
    // 18 Dec 2026, the day after: the payslip is in hand (the check shows), January's premium is "Coming up", and it is
    // a first visit, so the welcome's list is on screen too. 2026/27's payslips are p50–p62; 18 Dec is p59.
    { id: 'typical', clock: '2026-12-19T09:00:00Z', payday: '2026-12-18', setup: false,
      seed: { p59: hours({ sunH: 7, sunM: 15, otH: 0, otM: 0 }) },
      onScreen: ['#payCheck', '#lumpsComing .coming-row', '#setupBanner', '#setupDefaults', '.period-pick-label'],
      lines: [/Left empty: Overtime, Peer Training and Any other payslip adjustment\./] },
    // 15 Jan 2027 carries 2025/26's premium, a figure the member typed, ticked into the take-home (p60).
    { id: 'premium', clock: '2027-01-16T10:00:00Z', payday: '2027-01-15', setup: true,
      seed: { p60: hours({ sunH: 8, boxH: 8 }), hpp_mode_2025_26: JSON.stringify({ mode: 'exact', exact: '1700' }),
              hpp_est_2025_26: '1700.00', hpp_inc_2025_26: '1' },
      onScreen: ['#payCheck', '#hppActiveBanner', '.period-pick-label'],
      lines: [/Holiday Pay Premium/, /Left empty: Bank Holiday Rostered, Bank Holiday Overtime, Peer Training and Any other payslip adjustment\./] },
    // 28 Aug 2026 carries 2026/27's back pay, worked out from five payslips of overtime, ticked in (p55). No "Coming up"
    // row: January's premium is five payslips on, and a row shows only on the two before its payslip (owner, 19 Dec 2026).
    { id: 'backpay', clock: '2026-08-20T09:00:00Z', payday: '2026-08-28', setup: true, tick: '#bpBannerTick',
      seed: { ...payslips(50, 54), p55: hours({ sunH: 7, sunM: 15 }) },
      onScreen: ['#bpActiveBanner', '.period-pick-label'],
      lines: [/Back pay lump sum/, /Left empty: Peer Training and Any other payslip adjustment\./] },
];

/** Each sheet's text items, with where PDF.js says each one is drawn. @param {Buffer} pdf */
async function sheetItems(pdf) {
    const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
    const doc = await getDocument({ data: new Uint8Array(pdf), isEvalSupported: false }).promise;
    /** @type {Array<{ sheet: number, str: string, x: number, y: number, right: number }>} */
    const items = [];
    for (let i = 1; i <= doc.numPages; i++) {
        const text = await (await doc.getPage(i)).getTextContent();
        for (const t of text.items) {
            if (!('str' in t) || !t.str.trim()) continue;
            items.push({ sheet: i, str: t.str, x: t.transform[4], y: t.transform[5], right: t.transform[4] + t.width });
        }
    }
    return items;
}

for (const c of CASES) {
    test(`paycalc on A4 (${c.id}): inside the sheet, every figure and "Left empty" on it, no screen control @print`, async ({ page, browserName }, info) => {
        test.skip(browserName !== 'chromium' || isTouchProject(info), 'page.pdf() is desktop Chromium\'s');
        const errors = collectFatalErrors(page);
        await openInvented(page, { name: 'P. Printexample', clock: c.clock, payday: c.payday, size: { width: 1366, height: 900 }, setup: c.setup, seed: c.seed });
        if (c.tick) { await page.locator(c.tick).check(); await expect(page.locator(c.tick)).toBeChecked(); }
        // THE PREMISES: each screen-only piece this case is about is ON SCREEN, so "not on paper" means hidden by paper.
        for (const sel of c.onScreen) await expect(page.locator(sel).first(), `premise: ${sel} is on screen`).toBeVisible();
        await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
        await expect(page.locator('#stickyTotal'), 'premise: the take-home bar is on screen').toBeVisible();
        await expect(page.locator('#bdRows .bd-not-entered'), 'the "Left empty" row is in the ledger…').toHaveCount(1);
        await expect(page.locator('#bdRows .bd-not-entered'), '…and never drawn on screen').toBeHidden();
        // What the screen controls say, read now, so each can be looked for on the paper.
        const screenWords = await page.evaluate(() => {
            const t = (/** @type {string} */ s) => [...document.querySelectorAll(s)].map(e => /** @type {HTMLElement} */ (e).innerText.trim()).filter(Boolean);
            return [...t('#lumpsComing .coming-line'), ...t('#stickyLabel'), ...t('#payCheckToggle h2'),
                ...t('#setupBanner .setup-confirm button'), ...t('.period-pick-label'), ...t('#fillYearBtn')];
        });

        // Printed with the cursor still in an hours box, which is how a member leaves the page: paper has no focus to show.
        await page.locator('#satH').focus();
        expect(await page.locator('#satH').evaluate(e => getComputedStyle(e).outlineStyle), 'premise: the box shows its focus on screen').toBe('solid');

        // UNDER PRINT MEDIA, AT THE PRINTABLE WIDTH: what the sheet holds, measured where the cause can be named.
        await page.setViewportSize({ width: PRINTABLE_PX, height: 1000 });
        await page.emulateMedia({ media: 'print' });
        const paper = await page.evaluate((maxW) => {
            const shown = (/** @type {Element} */ e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility === 'visible'; };
            const wide = [...document.querySelectorAll('body *')].filter(e => shown(e) && e.getBoundingClientRect().right > maxW + 0.5)
                .map(e => `${e.tagName}${e.id ? '#' + e.id : ''}.${String(e.className).split(' ')[0]} → ${Math.round(e.getBoundingClientRect().right)}`);
            const gone = (/** @type {string} */ s) => [...document.querySelectorAll(s)].every(e => !shown(e));
            const figures = [...document.querySelectorAll('.result-net .net-amount, #summary .sum-row .val, #bdRows .b-val')]
                .filter(shown).map(e => /** @type {HTMLElement} */ (e).innerText.trim()).filter(t => /£/.test(t));
            // Every button paper still draws, but a setting's picker face, which prints as its value (select-sheet.js).
            const buttons = [...document.querySelectorAll('button')].filter(b => shown(b) && !b.classList.contains('fieldpick'))
                .map(b => b.id || b.className);
            const box = (/** @type {string} */ id) => { const e = /** @type {Element} */ (document.getElementById(id));
                e.getAnimations().forEach(a => a.finish());   // the switch of media fades the glow out; a printer waits for no fade
                const s = getComputedStyle(e); return `${s.outlineStyle}, ${s.boxShadow}`; };
            return { pageWidth: document.documentElement.scrollWidth, wide, figures, buttons, focus: [document.activeElement?.id, box('satH')], unfocused: ['satH', box('satM')],
                hidden: Object.fromEntries(['#stickyTotal', '#lumpsComing', '.coming-row', '#payCheck', '#setupBanner',
                    '.period-controls', '.period-pick-label', '#fillYearBtn', '.btn-card-tips', '.collapse-chevron', '#rosterHintBar',
                    '.show-more-btn', '#payBreakBar', '#netYtdNudge', '.banner-optin', '.banner-link', '#hppCard', '#backPayCard',
                    '#payslipCard', '#payTransferCard'].map(s => [s, gone(s)])) };
        }, PRINTABLE_PX);
        const cut = await clippedText(page, 'main');
        await page.emulateMedia({ media: null });
        await page.setViewportSize({ width: 1366, height: 900 });

        expect(paper.pageWidth, 'the page is no wider than the printable width').toBeLessThanOrEqual(PRINTABLE_PX);
        expect(paper.wide, 'no element runs past the printable width').toEqual([]);
        expect(cut, 'no words cut inside the sheet').toEqual([]);
        expect(paper.focus, 'the box left focused prints as the one beside it, with no ring').toEqual(paper.unfocused);
        expect(Object.entries(paper.hidden).filter(([, h]) => !h).map(([s]) => s), 'screen-only controls are not printed').toEqual([]);
        // The ledger's heading is a button on screen ("Full pay breakdown"), its own words for the ledger on paper; the
        // adjustment's +/− prints as the sign of its figure, where the row prints.
        expect(paper.buttons.filter(b => b !== 'adjSignBtn'), 'the only buttons paper draws: the ledger\'s heading and the adjustment\'s sign').toEqual(['bdBtn']);
        expect(paper.figures.length, 'premise: the ledger\'s figures, read under print media').toBeGreaterThan(8);

        // THE PDF ITSELF.
        await page.evaluate(() => document.fonts.ready);
        const pdf = await page.pdf({ format: 'A4', preferCSSPageSize: true, printBackground: true });
        if (process.env.PAY_PDF_DIR) writeFileSync(`${process.env.PAY_PDF_DIR}/r10-paycalc-${c.id}.pdf`, pdf);
        // A ceiling, not a count: the fullest estimate is two sheets (print.spec.js), and a line added to the page must not
        // fail this spec for a reason that is not its own.
        expect(sheetCount(pdf), 'no more than two sheets').toBeLessThanOrEqual(2);
        const items = await sheetItems(pdf);
        const off = items.filter(t => t.x < MARGIN_PT - 1 || t.right > A4.w - MARGIN_PT + 1 || t.y < MARGIN_PT - 12 || t.y > A4.h - MARGIN_PT + 1)
            .map(t => `sheet ${t.sheet}: "${t.str}" at ${t.x.toFixed(0)}–${t.right.toFixed(0)}, ${t.y.toFixed(0)}`);
        expect(off, 'every word on the sheets lies inside the printable area').toEqual([]);
        const text = items.map(t => t.str).join(' ');
        const squash = (/** @type {string} */ s) => s.replace(/\s+/g, '');
        for (const f of paper.figures) expect(squash(text), `the figure ${f} is on the paper`).toContain(squash(f));
        for (const line of c.lines) expect(text.replace(/\s+/g, ' '), `the paper says ${line}`).toMatch(line);
        expect(screenWords.length, 'premise: the screen controls\' words were read').toBeGreaterThan(1);
        for (const w of screenWords) expect(squash(text), `"${w.slice(0, 40)}" (a screen control) is not on the paper`).not.toContain(squash(w.split('\n')[0]));   // the sheet's text comes back with spaces of its own
        expect(errors, `fatal errors: ${errors.join(', ')}`).toHaveLength(0);
    });
}

// WHAT THE LINE NAMES, THROUGH THE REAL calculate() (the review of Release 10). The unit test holds notEnteredNames; this
// holds the WIRING — that calculate() hands it the figures the page priced, Peer Training's days and the adjustment's £
// among them, and the no-special-rate-hours tick. Every hours box is saved (zeros included), so no calendar figure is
// drawn, and the line is read from the ledger, where paper takes it. DOM only: it runs on every project.
/** @param {import('@playwright/test').Page} page @param {Record<string, unknown>} fields */
async function leftEmpty(page, fields) {
    await openInvented(page, { name: 'P. Printexample', clock: '2026-12-19T09:00:00Z', payday: '2026-12-18', size: { width: 1366, height: 900 },
        seed: { p59: hours({ satH: 8, sunH: 7, otH: 0, otM: 0, rdwH: 0, ...fields }) } });
    const row = page.locator('#bdRows .bd-not-entered');
    return (await row.count()) ? (await row.textContent())?.trim() : '';
}

test('paycalc "Left empty": two Peer Training days and a £25.50 adjustment are entered, so not named', async ({ page }) => {
    const line = await leftEmpty(page, { peer: 2, otherAdj: 25.5 });
    await expect(page.locator('#peerVal'), 'premise: the two days are on the page').toHaveText('2');
    expect(line).toBe('Left empty: Overtime and Rest Day Working.');
});

test('paycalc "Left empty": with "No special-rate hours on this payslip" ticked, there is no line — the tick says it', async ({ page }) => {
    // The calendar's Saturday and Sunday are typed over with zeros, as a member with none would: then the tick shows.
    expect(await leftEmpty(page, {}), 'premise: unticked, the line names the empty rows').toMatch(/^Left empty: /);
    for (const id of ['satH', 'satM', 'sunH', 'sunM']) { await page.locator('#' + id).fill('0'); await page.locator('#' + id).blur(); }
    await page.locator('#noSpecialCheck').check();
    await expect(page.locator('#noSpecialCheck'), 'premise: the tick is the payslip\'s entry').toBeChecked();
    await expect(page.locator('#bdRows .bd-not-entered'), 'no "Left empty" line: the tick says it').toHaveCount(0);
});

/**
 * print-visual.spec.js — WHAT THE FIRST SHEET ACTUALLY LOOKS LIKE.
 *
 * ── WHY A SEPARATE SPEC, AND WHY THE PDF ────────────────────────────────────────────────────────
 *
 * `print.spec.js` proves print BEHAVIOUR — the page box is A4, a collapsed card still prints its
 * values, a guide prints no website link. `visual.spec.js` proves SCREEN composition. Neither can
 * see what a member takes off the printer, and the v23.20 print review found five defects of
 * exactly that shape: the page renders perfectly, no assertion fails, and the sheet is wrong.
 *
 * The obvious cheap approach is `emulateMedia({ media: 'print' })` and a viewport screenshot. It is
 * not enough, and the reason is the whole point of this file: **emulateMedia applies the print
 * STYLESHEET but does not paginate.** No `@page` margin, no page break, no first-sheet boundary. It
 * would lock the CSS and miss the thing the print review's row actually names — *the ones where a page
 * break changes meaning*. A baseline that cannot see a page break is not a print baseline.
 *
 * So this renders the REAL PDF through `page.pdf()` — the same call `print.spec.js` reads its
 * MediaBox from — and rasterises **page 1** with `pdftoppm`. What is compared is a picture of
 * paper: margins applied, content clipped at the sheet boundary, exactly what comes out.
 *
 * ── WHY ONLY TWO SURFACES, AND WHY PAGE ONE ─────────────────────────────────────────────────────
 *
 * Owner decision, 12 Sep 2026, answering the question the print review said only they could:
 * **Calendar and Team View, first page only.** Those are the two roster surfaces, and the two where
 * a break genuinely changes meaning — a month split mid-week, or a 44-name team table that loses
 * its header row. Pixel-locking every printable surface would be cost without a reader, which that
 * row refuses on purpose; the app's own evidence agreed, since Admin — one of the row's five
 * candidates — has no print control at all.
 *
 * First page rather than the whole sheet, also deliberate. Every defect the print review found
 * lived on page one (a heading over nothing, US Letter composition, a stray website link, the
 * landscape rule). A full-document baseline drifts on any content change anywhere, and this repo
 * already records what happens to a baseline that drifts often: it stops being read. The page-N
 * regressions are caught by COUNTING sheets, not picturing them: the month's one sheet below, and
 * print.spec.js for the rest — the one that mattered, a 24-page guide printing 8, among them — without
 * pixel-locking 24 sheets to do it.
 *
 * ── THE RASTERISER IS OPTIONAL, AND ITS ABSENCE IS LOUD ─────────────────────────────────────────
 *
 * `pdftoppm` (poppler) is not a Node dependency and cannot be assumed. Its absence SKIPS with a
 * message naming what went unchecked — never a silent pass, which is the failure this repo keeps
 * writing down. `page.pdf()` is Chromium-only, so the whole file skips elsewhere; that is the same
 * narrow exception `print.spec.js` already takes, and it is stated rather than implied.
 *
 * ── DETERMINISM ─────────────────────────────────────────────────────────────────────────────────
 *
 * The same levers as `visual.spec.js`, for the same reason: a pinned clock (so the month and the
 * pay period do not move), a stubbed Firebase (so every read is empty), a fixed member, one-time
 * overlays pre-dismissed, and fonts awaited before the PDF is generated. `-r 96` fixes the raster
 * at CSS resolution so the PNG is the sheet at 1:1 and does not change size with a poppler default.
 */
import { test, expect } from './fixtures.js';
import { prep, settle } from './visual-harness.js';
import { sheetCount, mediaBox } from './pdf-sheets.js';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** Is poppler's rasteriser on this machine? Probed once. */
const RASTERISER = (() => {
    try { execFileSync('pdftoppm', ['-v'], { stdio: 'ignore' }); return true; } catch { return false; }
})();

/**
 * Page 1 of a printed PDF, as a PNG buffer at 1:1 CSS resolution.
 * @param {Buffer} pdf
 */
function rasterisePageOne(pdf) {
    const dir = mkdtempSync(join(tmpdir(), 'print-visual-'));
    const src = join(dir, 'sheet.pdf');
    writeFileSync(src, pdf);
    // -r 96: CSS pixels, so the PNG is the sheet at 1:1 and poppler's own default cannot move it.
    // -f/-l 1: page one only. -png: no intermediate format.
    execFileSync('pdftoppm', ['-png', '-r', '96', '-f', '1', '-l', '1', src, join(dir, 'page')]);
    const out = readdirSync(dir).find(f => f.startsWith('page') && f.endsWith('.png'));
    if (!out) throw new Error('pdftoppm produced no PNG');
    return readFileSync(join(dir, out));
}


test.describe('the first printed sheet @print', () => {
    test.skip(({ browserName }) => browserName !== 'chromium', 'page.pdf() is Chromium-only');

    test('calendar — page 1 of the printed month', async ({ page }) => {
        await prep(page, { width: 1280, height: 900 });
        await page.goto('/index.html');
        await settle(page, '.calendar-day');
        const pdf = await page.pdf({ preferCSSPageSize: true, printBackground: true });

        // A month is one sheet. If this ever becomes two, the grid has outgrown the page and the
        // second sheet holds a fragment nobody designed — worth failing over even though the
        // baseline below only sees page one.
        expect(sheetCount(pdf), 'a printed month must fit one sheet').toBe(1);

        test.skip(!RASTERISER, 'pdftoppm (poppler) is not installed — the printed SHEET was not '
            + 'compared against its baseline on this run. Only the page count above was checked. '
            + 'Install poppler-utils to run this properly.');
        expect(rasterisePageOne(pdf)).toMatchSnapshot('print-calendar-page1.png');
    });

    test('team view — page 1, and it is LANDSCAPE', async ({ page }) => {
        await prep(page, { width: 1280, height: 900 });
        await page.goto('/index.html');
        await settle(page, '.calendar-day');
        await page.locator('#teamViewBtn').click();
        await settle(page, '.team-week-text');
        // The switch's own transitions run to their end before the sheet is printed — waited for,
        // where this was a 300ms sleep (test audit, 7 Nov 2026). page.pdf() does not finish them itself.
        await page.evaluate(() => Promise.all(document.getAnimations()
            .filter((a) => a.effect?.getTiming().iterations !== Infinity)
            .map((a) => a.finished.catch(() => null))));
        const pdf = await page.pdf({ preferCSSPageSize: true, printBackground: true });

        // The v23.20 rule, in the one place that can see it: the landscape `@page` is injected by
        // the MODE, so it must hold for a print reached by any route, not just the button. A
        // seven-column grid of shift times on portrait paper is the defect this replaced.
        const box = mediaBox(pdf);
        expect(box.w, 'Team View prints landscape').toBeGreaterThan(box.h);

        test.skip(!RASTERISER, 'pdftoppm (poppler) is not installed — the printed SHEET was not '
            + 'compared against its baseline on this run. Only the landscape page box above was '
            + 'checked. Install poppler-utils to run this properly.');
        expect(rasterisePageOne(pdf)).toMatchSnapshot('print-team-view-page1.png');
    });
});

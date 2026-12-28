// @ts-check
/**
 * changed-pages.js — a run told which pages a change can reach opens no others: `E2E_PAGES=index.html,paycalc.html`, written
 * by `npm run test:for` (scripts/tests-for.mjs). A sweep walks every page, and this is what makes it worth running before a
 * push. Unset, as it is on GitHub, nothing here does anything.
 */
import { existsSync, readFileSync } from 'node:fs';
import { closesAt } from '../scripts/changed-specs.mjs';

/**
 * Should the test stop, at the first page it opens? Only when that page is not wanted and the test's own code names none
 * that is: a test may start on the Calendar on its way to the page that changed. A test that catches a failed open runs too:
 * it would catch the skip with it, and fail on a blank page.
 * @param {string[]} want @param {string} url what the test is opening @param {string} source its file's text @param {number} line where it starts
 */
export function leavesOut(want, url, source, line) {
    const page = (/** @type {string} */ u) => new URL(u, 'http://app/').pathname.slice(1) || 'index.html';
    if (want.includes(page(url))) return false;
    const src = source.split('\n'), body = src.slice(line - 1, closesAt(src, line)).join('\n');
    if (/\bgoto\([^;]*\)\s*\.catch\(/.test(body)) return false;
    return !want.some(p => body.includes(p) || (p === 'index.html' && /["'`]\/(?=["'`?#])/.test(body)));
}

/** The pages E2E_PAGES names. A name that is no page ("setings.html") is refused: every test would skip, and the run pass.
 *  @param {string} [said] */
export function wantedPages(said = process.env.E2E_PAGES) {
    const want = (said ?? '').split(',').filter(Boolean), none = want.filter(p => !p.endsWith('.html') || !existsSync(new URL(`../${p}`, import.meta.url)));
    if (none.length) throw new Error(`E2E_PAGES names no page of the app: "${none.join('", "')}". Give file names with commas between: index.html,paycalc.html`);
    return want;
}

/** Make `page` keep to E2E_PAGES. @param {import('@playwright/test').Page} page @param {import('@playwright/test').TestInfo} info */
export function keepToChangedPages(page, info) {
    const want = wantedPages();
    if (!want.length) return;
    const goto = page.goto.bind(page);
    let first = true;
    page.goto = async (url, options) => {
        if (first && leavesOut(want, url, readFileSync(info.file, 'utf8'), info.line)) info.skip(true, `opens ${url}, which the change cannot reach (E2E_PAGES)`);
        first = false;
        return goto(url, options);
    };
}

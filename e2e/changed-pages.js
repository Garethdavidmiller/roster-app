// @ts-check
/**
 * changed-pages.js — a run told which pages a change can reach opens no others: `E2E_PAGES=index.html,paycalc.html`, written
 * by `npm run test:for` (scripts/tests-for.mjs). A sweep walks every page, and this is what makes it worth running before a
 * push. Unset, as it is on GitHub, nothing here does anything.
 */
import { readFileSync } from 'node:fs';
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

/** Make `page` keep to E2E_PAGES. @param {import('@playwright/test').Page} page @param {import('@playwright/test').TestInfo} info */
export function keepToChangedPages(page, info) {
    const want = process.env.E2E_PAGES?.split(',').filter(Boolean);
    if (!want?.length) return;
    const goto = page.goto.bind(page);
    let first = true;
    page.goto = async (url, options) => {
        if (first && leavesOut(want, url, readFileSync(info.file, 'utf8'), info.line)) info.skip(true, `opens ${url}, which the change cannot reach (E2E_PAGES)`);
        first = false;
        return goto(url, options);
    };
}

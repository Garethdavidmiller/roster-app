// @lane hygiene
/**
 * link-designer-print-masthead.test.mjs — the printed sheet's masthead (link-designer-print-masthead.js, out of
 * link-designer-app.js on 1 Dec 2026): which version of the design the paper is, the window it was drawn to, and
 * when it was printed.
 * Run: node scripts/run-tests.mjs test/link-designer-print-masthead.test.mjs   (part of `npm run test:hygiene`)
 *
 * The inputs are the coordinator's: the open design's name and window, the shortlisted proposal open (or none), the
 * SAVED entry's last save and whether the grid holds unsaved edits. The sheet goes to the assessing manager under
 * somebody's name, so the unsaved-changes line is the one link-designer.md → Print says must never go.
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { printMastheadHtml } from '../link-designer-print-masthead.js';
import { DEFAULT_WINDOW } from '../link-designer-window.js';
import { formatDayMonthYear } from '../date-format.js';

const NOW = new Date(2026, 11, 1, 9, 7);
const SAVED = new Date(2026, 10, 28, 16, 30);
/** The masthead for a saved design, with `over` changed. @param {Record<string, any>} [over] */
const html = (over = {}) => printMastheadHtml({
    name: 'Option A', staffedWindow: DEFAULT_WINDOW, proposal: null,
    savedBy: 'S. Silva', savedAt: SAVED, dirty: false, now: NOW, ...over,
});

describe('printMastheadHtml', () => {
    test('a saved design: its name, who saved it and when, and the time it was printed', () => {
        const h = html();
        assert.match(h, /<span class="print-design-title">Option A<\/span>/);
        assert.ok(h.includes(`Last saved by S. Silva · ${formatDayMonthYear(SAVED)} · `), h);
        assert.ok(h.includes('Printed Tue 1 December 2026 · 09:07'), 'the printing time, on the 24-hour clock');
        assert.doesNotMatch(h, /unsaved/);
    });

    test('UNSAVED edits are said on the paper, whatever the version', () => {
        assert.match(html({ dirty: true }), /Last saved by S\. Silva · [^<]* · includes unsaved changes · /);
        assert.match(html({ dirty: true, savedBy: null }), /Not saved yet · includes unsaved changes · /);
        assert.match(html({ dirty: true, proposal: { ref: 'P3' } }), /Shortlisted proposal P3, built into the app · includes unsaved changes · /);
    });

    test('a proposal says it is built into the app, never who last saved it', () => {
        const h = html({ proposal: { ref: 'P3' } });
        assert.match(h, /Shortlisted proposal P3, built into the app · /);
        assert.doesNotMatch(h, /Last saved by/);
    });

    test('never saved, or saved with no usable time', () => {
        assert.match(html({ savedBy: undefined }), /Not saved yet · /);
        assert.match(html({ savedAt: null }), /Last saved by S\. Silva · Printed /, 'no date, straight on to the printing time');
    });

    test('the staffed window is stated, and a MOVED one says so', () => {
        assert.doesNotMatch(html(), /\(moved\)/);
        const moved = { ...DEFAULT_WINDOW, monSat: { start: '05:00', end: '23:30' } };
        assert.match(html({ staffedWindow: moved }), /Staffed window: [^<]*\(moved\)<\/span>$/);
    });

    test('names are escaped, and an unnamed design is "Link design"', () => {
        assert.match(html({ name: '<b>A & B</b>' }), /&lt;b&gt;A &amp; B&lt;\/b&gt;/);
        assert.match(html({ name: '' }), /<span class="print-design-title">Link design<\/span>/);
    });
});

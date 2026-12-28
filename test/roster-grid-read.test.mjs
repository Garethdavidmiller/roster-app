// @lane functions
/**
 * roster-grid-read.test.mjs — the week as the PDF's own grid gives it: which rows make a usable table, what each cell
 * says, and the bounded wait for the grid. Run: node scripts/run-tests.mjs test/roster-grid-read.test.mjs
 * Contract: `.claude/rules/roster-import.md`. The handler's use of it, on a real PDF: index-endpoints.test.mjs.
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

// Tests live in test/ but address files from the repository root (moved 24 Nov 2026).
const REPO_ROOT_URL = new URL('../', import.meta.url);

const require_ = createRequire(REPO_ROOT_URL);
const { buildCellTable, readGridWeek } = require_('./functions/roster-grid-read.js');
const { DAY_LABELS } = require_('./functions/cell-day-rules.js');
const { buildWeekDates } = require_('./functions/roster-parse-helpers.js');
const { awaitGeometryWithin, settledGeometry } = require_('./functions/roster-geometry.js');
const { printsNothing } = require_('./functions/cell-day-rules.js');

/** A geometry row, cells Sunday-first. `occupancy` is derived exactly as the real reader derives it. */
const row = (name, ...cells) => ({ name, cells, occupancy: cells.map(c => !printsNothing(c)) });
/** A grid as a real read returns one: its rows, and the sheet's day header read Sunday to Saturday. */
const geo = (...rows) => ({ available: true, dayHeaders: 1, rows });

describe('buildCellTable — all or nothing, per document', () => {
    test('every member placed → usable', () => {
        const t = buildCellTable(geo(row('G. Miller', '', 'RD', '06:00-14:00', '', '', '', '')), ['G. Miller']);
        assert.equal(t.usable, true);
        assert.equal(t.reason, 'ok');
        assert.deepEqual(t.rows.map(r => r.memberName), ['G. Miller']);
        assert.deepEqual(t.unmatched, []);
    });

    test('ONE member the grid cannot place falls the WHOLE document back', () => {
        const t = buildCellTable(geo(row('G. Miller', '', 'RD', '', '', '', '', '')), ['G. Miller', 'S. Siexample']);
        assert.equal(t.usable, false, 'a partial table is the one shape that must not ship');
        assert.equal(t.reason, 'incomplete');
        assert.deepEqual(t.unmatched, ['S. Siexample']);
    });

    test('a short cells array is a MISS, not a week of blanks', () => {
        // The failure this module exists to stop, arriving by another door: four cells would become
        // three blank DAYS by the time `buildSafeEntries` had finished with them.
        const short = { name: 'G. Miller', cells: ['', 'RD', '', ''], occupancy: [false, true, false, false] };
        const t = buildCellTable(geo(short), ['G. Miller']);
        assert.equal(t.usable, false);
        assert.deepEqual(t.unmatched, ['G. Miller']);
    });

    test('somebody printed nowhere on the file is off the sheet, not a miss — up to a quarter of the names', () => {
        const rows = ['A. Alpha', 'B. Bravo', 'C. Charlie'].map(n => row(n, '', 'RD', '', '', '', '', ''));
        const names = [...rows.map(r => r.name), 'Q. Reedexample'];
        const on = (/** @type {string|undefined} */ letters, who = names) => buildCellTable({ ...geo(...rows), letters }, who);
        const t = on('sundayaalphabbravoccharlie');
        assert.deepEqual([t.usable, t.offSheet, t.unmatched, t.rows.length], [true, ['Q. Reedexample'], [], 3]);
        assert.deepEqual([on('aalphaqreedexample').usable, on('aalphaqreedexample').unmatched], [false, ['Q. Reedexample']], 'printed, in a row or out of one: a miss');
        assert.equal(on('').usable, false, 'a page whose text went unread: nobody can be said to be off it');
        assert.equal(on(undefined).usable, false);
        assert.equal(on('aalpha', [...names, 'R. Secondexample']).usable, false, 'two of five is the wrong sheet, not two absences');
    });

    test('no grid, no members, no rows — each is a reason, never a throw', () => {
        assert.equal(buildCellTable(null, ['G. Miller']).reason, 'no-grid');
        assert.equal(buildCellTable({ available: false, rows: [] }, ['G. Miller']).reason, 'no-grid');
        assert.equal(buildCellTable(geo(row('G. Miller', '', '', '', '', '', '', '')), []).reason, 'no-members');
    });
});

describe('readGridWeek — each cell says what is printed in it, on the day it is printed', () => {
    const dates = buildWeekDates('2026-10-31');
    /** One invented member's week, Sunday first. @param {string[]} cells */
    const week = (...cells) => {
        const [entry] = readGridWeek([{ memberName: 'A. Person', cells }], dates);
        assert.equal(entry.memberName, 'A. Person');
        assert.deepEqual(Object.keys(entry.shifts), dates, 'the seven dates, Sunday first');
        return Object.values(entry.shifts);
    };

    test('a worked week: the time is kept, the duty code dropped, an RDW marker kept wherever it is printed', () => {
        assert.deepEqual(week('08:00-16:00 | CEA 3', '0530-1130 | CEA BL 4', '14:30-22:00 | CEA 9 RDW', 'RDW 06:00-12:00 | SUP 1', '06:00-14:00 | Dispatch', 'RD', 'OFF'),
            ['08:00-16:00', '05:30-11:30', 'RDW|14:30-22:00', 'RDW|06:00-12:00', '06:00-14:00', 'RD', 'OFF']);
    });

    test('a status code is the day, never a duty code to ignore — alone, or refused beside a time', () => {
        assert.deepEqual(week('NS', 'AL', 'SC', 'SP', 'SN', '10:00-14:00 | MTG', 'RDW | DISP TRG'), ['RD', 'AL', 'SICK', 'SPARE', 'RD', 'MEET 10:00-14:00', 'TRG RDW']);
        assert.equal(week('', '06:00-14:00 | AL', '', '', '', '', '')[1], 'UNKNOWN|06:00-14:00 AL');
    });

    test('an EMPTY cell, or only a dash, is a rest day on a Sunday and a question on every other day', () => {
        for (const blank of ['', '-', '–', '—']) {
            const [sunday, ...rest] = week(blank, blank, blank, blank, blank, blank, blank);
            assert.equal(sunday, 'RD', JSON.stringify(blank));
            rest.forEach((v, i) => assert.match(v, new RegExp(`^UNKNOWN\\|no ${DAY_LABELS[i + 1]} cell was read`), JSON.stringify(blank)));
        }
    });

    test('a cell no rule reads goes to the review saying what is printed, on a Sunday too — and nothing is logged', () => {
        const real = console.warn; const lines = [];
        console.warn = (...a) => { lines.push(a.join(' ')); };
        try {
            assert.deepEqual(week('See AB', 'Medical', 'RD', 'RD', 'RD', 'RD', 'RD').slice(0, 2), ['UNKNOWN|SEE AB', 'UNKNOWN|MEDICAL']);
        } finally { console.warn = real; }
        assert.deepEqual(lines, [], 'beside a name and a date, a printed absence code is its reason');
    });
});

// `awaitGeometryWithin` is a `Promise.race`: when it gives up, the extraction is still running and the caller holds a
// fail-open object. Reusing that object at the end would throw away a witness the slow PDF still gives.
describe('a timed-out wait is not a settled one', () => {
    // A never-settling witness timing out is roster-geometry.test.mjs's ("the budgets"); this is the slow one.
    test('the timeout fails open with a reason the caller can act on — and the extraction KEEPS RUNNING', async () => {
        // Finished by hand, never by a second clock: a busy machine let both timers fire at once (28 Dec 2026).
        let finish = (/** @type {any} */ _) => {};
        const slow = new Promise(resolve => { finish = resolve; });
        const early = await awaitGeometryWithin(slow, 5);
        assert.equal(early.available, false);
        assert.equal(early.reason, 'wait-timeout',
            'index.js keys the re-ask on this exact reason — renaming it silently disables the fix');
        finish({ available: true, reason: 'ok', rows: [1] });   // the model call's seconds, in miniature
        const later = await awaitGeometryWithin(slow, 200);
        assert.equal(later.available, true, 'the second ask must see the finished extraction');
        assert.deepEqual(later.rows, [1]);
    });
});

describe('settledGeometry — reuse, or ask again, and never the other way round', () => {
    const REAL = { available: true, reason: 'ok', rows: [{ name: 'G. Miller' }] };
    const TIMED_OUT = { available: false, reason: 'wait-timeout', rows: [] };

    test('a timed-out early result ASKS AGAIN — this is the witness the first cut lost', async () => {
        let asked = 0;
        const out = await settledGeometry(TIMED_OUT, Promise.resolve(REAL), async (p) => { asked++; return p; });
        assert.equal(asked, 1, 'a wait-timeout must be re-asked, not reused');
        assert.equal(out.available, true);
    });

    test('a SETTLED early result is reused — no second timer for a promise that has resolved', async () => {
        let asked = 0;
        const out = await settledGeometry(REAL, Promise.resolve(REAL), async (p) => { asked++; return p; });
        assert.equal(asked, 0, 'the normal path must not re-await');
        assert.equal(out, REAL);
    });

    test('every OTHER fail-open reason is reused, because the extraction is FINISHED', async () => {
        // `no-grid`, `pdfjs-unavailable`, `no-text`, `work-budget`, `threw` — each is a settled
        // answer. Re-asking those would wait the full budget again for a result that cannot change,
        // on every import of a PDF with no grid, which is the common fallback.
        for (const reason of ['no-grid', 'pdfjs-unavailable', 'no-text', 'work-budget', 'threw']) {
            let asked = 0;
            await settledGeometry({ available: false, reason, rows: [] }, Promise.resolve(REAL), async (p) => { asked++; return p; });
            assert.equal(asked, 0, `"${reason}" is settled and must not be re-asked`);
        }
    });

    test('a missing early result does not throw and does not re-ask', async () => {
        assert.equal(await settledGeometry(null, Promise.resolve(REAL), async () => REAL), null);
    });
});

// A grid whose header was never read could be a day out in every row, and one row matched by two members put a
// colleague's week on somebody off the sheet. The names here are invented.
describe('buildCellTable — the header is read, and a row answers one member', () => {
    test('a grid whose day header was not read in order is no cell table: the AI reads the PDF', () => {
        const rows = [row('A. Person', '', 'RD', '06:00-14:00', '', '', '', '')];
        assert.equal(buildCellTable({ available: true, rows }, ['A. Person']).reason, 'no-day-header');
        assert.equal(buildCellTable({ available: true, rows, dayHeaders: 0 }, ['A. Person']).usable, false);
        assert.equal(buildCellTable({ available: true, rows, dayHeaders: 1 }, ['A. Person']).usable, true, 'control: with it, the same grid is used');
        assert.equal(buildCellTable({ available: false, reason: 'day-order', rows: [] }, ['A. Person']).reason, 'day-order',
            'the read\'s own reason is the one the coordinator logs');
    });

    test('ONE row two members match is no cell table — a colleague\'s week must not stand for somebody off the sheet', () => {
        // J. Person is not on this week's sheet; the loose name tier gives J. Person-Example's row to both.
        const g = geo(row('J Person-Example', '', '06:00-14:00', 'RD', '', '', '', ''));
        const t = buildCellTable(g, ['J. Person', 'J. Person-Example']);
        assert.equal(t.usable, false, 'a row was handed to two members');
        assert.equal(t.reason, 'shared-row');
        assert.deepEqual(t.shared, ['J. Person', 'J. Person-Example']);
        assert.equal(buildCellTable(g, ['J. Person-Example']).usable, true, 'control: her own row alone is used');
    });
});

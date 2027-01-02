// @ts-check
// @lane hygiene
/**
 * paycalc-calendar-figures.test.mjs — the calendar's figures on screen that are not saved, and the Fill receipt
 * (paycalc-calendar-figures.js). Run: node scripts/run-tests.mjs test/paycalc-calendar-figures.test.mjs
 *
 * @nodeps-safe — runs on a bare checkout with nothing installed.
 *
 * What a wrong answer costs: "not saved" over a figure the member kept (they fill again, or distrust the save), or
 * silence over a figure counted in the £ and kept nowhere (they leave, and the premium, the year so far and back pay
 * never see it). The page's half — every path that ends in calculate(), the dashed edge and the save line drawn from
 * this one answer — is e2e/paycalc-calendar-fill.spec.js's ("calendar figures not saved").
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { unsavedCalendarFigures, fillReceiptWords } from '../paycalc-calendar-figures.js';

/** Boxes by id: `gold` marks a calendar figure. @param {Record<string, string>} gold @param {Record<string, string>} [typed] */
const boxes = (gold, typed = {}) => Object.fromEntries([
    ...Object.entries(gold).map(([id, value]) => [id, { value, gold: true }]),
    ...Object.entries(typed).map(([id, value]) => [id, { value, gold: false }]),
]);
/** @param {any} data */ const saved = (data) => ({ data, error: false });

describe('unsavedCalendarFigures — one answer for the edge, the count and the row', () => {
    test('nothing saved: every gold box with something in it is unsaved, one figure per row', () => {
        assert.deepEqual(unsavedCalendarFigures({ boxes: boxes({ satH: '16', satM: '50', sunH: '17', sunM: '25' }), saved: null }),
            { ids: ['satH', 'satM', 'sunH', 'sunM'], cats: ['sat', 'sun'], gone: [] });
    });

    test('minutes compare as numbers: "00" on screen is a saved 0, "05" a saved 5', () => {
        assert.deepEqual(unsavedCalendarFigures({ boxes: boxes({ rdwH: '8', rdwM: '00' }), saved: saved({ rdwH: 8 }) }).cats, []);
        assert.deepEqual(unsavedCalendarFigures({ boxes: boxes({ rdwH: '8', rdwM: '05' }), saved: saved({ rdwH: 8, rdwM: 5 }) }).cats, []);
    });

    test('a saved figure the calendar has since changed: both its boxes take the edge — half a figure is not one', () => {
        const r = unsavedCalendarFigures({ boxes: boxes({ rdwH: '16', rdwM: '00' }), saved: saved({ rdwH: 8 }) });
        assert.deepEqual(r, { ids: ['rdwH', 'rdwM'], cats: ['rdw'], gone: [] });
    });

    test('an empty box is never counted as a figure: where storage still holds one, its row is GONE from the calendar', () => {
        const of = (/** @type {any} */ gold, /** @type {any} */ data) => { const { cats, gone } = unsavedCalendarFigures({ boxes: boxes(gold), saved: data && saved(data) }); return { cats, gone }; };
        assert.deepEqual(of({ rdwH: '', rdwM: '' }, { rdwH: 7 }), { cats: [], gone: ['rdw'] });
        assert.deepEqual(of({ rdwH: '', rdwM: '' }, { rdwH: 0, rdwM: 30 }), { cats: [], gone: ['rdw'] }, 'half an hour is one too');
        assert.deepEqual(of({ rdwH: '', rdwM: '30' }, { rdwH: 7, rdwM: 30 }).gone, [], 'half a pair still holds its figure');
        for (const data of [null, { rdwH: 0, rdwM: 0 }, {}]) assert.deepEqual(of({ rdwH: '', rdwM: '' }, data).gone, [], 'nothing saved is nothing gone');
    });

    test('a figure of only minutes has both its boxes edged, the blank one too', () => {
        const of = (/** @type {any} */ data) => unsavedCalendarFigures({ boxes: boxes({ rdwH: '', rdwM: '30' }), saved: data && saved(data) }).ids;
        assert.deepEqual(of(null), ['rdwH', 'rdwM']);
        assert.deepEqual(of({ rdwH: 1, rdwM: 30 }), ['rdwH', 'rdwM'], 'an hour the shift no longer has is still what is saved, and the page said it matched');
        assert.deepEqual(of({ rdwH: 0, rdwM: 30 }), []);
    });

    test('a typed figure is the member\'s, never the calendar\'s, whatever storage holds', () => {
        assert.deepEqual(unsavedCalendarFigures({ boxes: boxes({}, { otH: '3', otM: '15' }), saved: null }).cats, []);
    });

    // Review of Release 6: one refused read counted every gold box, so "✓ Entries saved, except N…" stood over a payslip
    // whose figures were all kept. A read that failed is not "nothing saved": it claims nothing.
    test('a read storage REFUSED counts nothing — never a state that could not be read', () => {
        assert.deepEqual(unsavedCalendarFigures({ boxes: boxes({ satH: '8', sunH: '7' }), saved: { data: null, error: true, unread: true } }),
            { ids: [], cats: [], gone: [] });
        // CONTROL: a DAMAGED record (read, but unreadable) keeps nothing on screen, so every gold figure is unsaved.
        assert.deepEqual(unsavedCalendarFigures({ boxes: boxes({ satH: '8', sunH: '7' }), saved: { data: null, error: true } }),
            { ids: ['satH', 'sunH'], cats: ['sat', 'sun'], gone: [] });
    });
});

describe('fillReceiptWords — what the fill did, the take-home read either side of it', () => {
    test('the take-home before and after, as the result card shows them', () => {
        assert.equal(fillReceiptWords({ written: ['Rostered Saturday', 'Sunday Working'], cleared: [], loaded: true,
            before: '£2,812.40', after: '£3,003.16' }),
        '✓ Filled Rostered Saturday + Sunday Working. Take\u2011home\u00a0£2,812.40\u00a0→\u00a0£3,003.16');
    });

    test('a fill of figures already counted says the £ did not move, rather than nothing', () => {
        assert.equal(fillReceiptWords({ written: ['Sunday Working'], cleared: [], loaded: true, before: '£3,003.16', after: '£3,003.16' }),
            '✓ Filled Sunday Working. Take\u2011home\u00a0£3,003.16, unchanged');
    });

    test('no figure on the card either side: the receipt names what was filled and claims no £', () => {
        assert.equal(fillReceiptWords({ written: ['Overtime'], cleared: [], loaded: true, before: '£–', after: '£3,003.16' }),
            '✓ Filled Overtime');
        assert.equal(fillReceiptWords({ written: ['Overtime'], cleared: [], loaded: true, before: null, after: null }), '✓ Filled Overtime');
    });

    test('a clear, many rows, and nothing to fill keep their words', () => {
        assert.equal(fillReceiptWords({ written: [], cleared: ['Bank Holiday Rostered'], loaded: true, before: '£1.00', after: '£0.50' }),
            '✓ Cleared Bank Holiday Rostered — your calendar shows none. Take\u2011home\u00a0£1.00\u00a0→\u00a0£0.50');
        assert.equal(fillReceiptWords({ written: ['a', 'b', 'c'], cleared: [], loaded: true, before: null, after: null }), '✓ Filled a + b + c', 'three are still named');
        assert.match(fillReceiptWords({ written: ['a', 'b', 'c', 'd'], cleared: [], loaded: true, before: null, after: null }), /^✓ Filled 4 categories$/);
        assert.equal(fillReceiptWords({ written: [], cleared: [], loaded: true, before: '£1.00', after: '£1.00' }),
            'Nothing to fill — no special-rate shifts on this payslip');
        assert.match(fillReceiptWords({ written: [], cleared: [], loaded: false, before: null, after: null }), /^Your usual pattern has nothing to fill here, and your recorded shift changes couldn’t be loaded\./);
        // Without the recorded changes the fill is the usual pattern's: it says so, and names what it left alone.
        assert.equal(fillReceiptWords({ written: [], cleared: [], kept: ['Rostered Saturday'], loaded: false, before: null, after: null }),
            'Nothing was changed: your recorded shift changes couldn’t be loaded, so what you had for Rostered Saturday was kept. Check your connection, then try again.');
        assert.equal(fillReceiptWords({ written: ['Sunday Working'], cleared: [], loaded: false, before: '£1.00', after: '£2.00' }),
            '✓ Filled Sunday Working from your usual pattern only — recorded shift changes couldn’t be loaded (check your connection). Take\u2011home\u00a0£1.00\u00a0→\u00a0£2.00');
    });
});

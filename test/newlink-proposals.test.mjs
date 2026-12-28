// @lane hygiene
// newlink-proposals.test.mjs — the three shortlisted designs, and the words for reading one.
//
// The designs must be what the owner shortlisted, CELL FOR CELL, so the screen and the printed sheet agree, and so the new link
// that goes into the roster from here is the one colleagues chose. Each printed sheet carries its rota's fingerprint (REFS), and
// each is worked out again here from the cells. That the rotas pay the contract and keep every limit was settled before the
// vote (docs/archive/README.md → "The old link designs"), and the fingerprint is what keeps it settled.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { PROPOSALS, proposalDisplayName, ROTATING_LINES, DAYS, DAY_SHORT, DAY_LONG, isCoverWeek, startMinutes, classifyShift } from '../newlink-proposals.js';

/** The code and fingerprint printed on each design's sheet, in newlink-pack/. */
const REFS = ['MB-26-V6 · 1818a1c2', 'LC-26-T10 · 32241e32', 'MG-26-T8 · 20668ac9'];

/** The designs' names, without the printed date. */
const NAMES = PROPOSALS.map(p => p.name.split(' — ')[0]);

describe('the shortlist as the owner chose it', () => {
    test('three designs, A to Z: Balanced V6, Level Crossing and Middle Ground', () => {
        assert.deepEqual(PROPOSALS.map(p => p.code), ['MB-26-V6', 'LC-26-T10', 'MG-26-T8']);
        assert.deepEqual(NAMES, ['Balanced V6', 'Level Crossing', 'Middle Ground']);
    });

    test('none is recommended: the list is A to Z', () => {   // owner decision: the three are presented evenly
        assert.deepEqual(NAMES, [...NAMES].sort((a, b) => a.localeCompare(b, 'en-GB')));
    });

    for (const p of PROPOSALS) {
        describe(p.name, () => {
            test('every line of the link, every day, and nothing else', () => {
                assert.deepEqual(Object.keys(p.patterns), Array.from({ length: ROTATING_LINES }, (_, i) => String(i + 1)));
                for (const row of Object.values(p.patterns)) assert.deepEqual(Object.keys(row).sort(), [...DAYS].sort());
            });

            test('five whole cover weeks', () => {
                const cover = Object.values(p.patterns).filter(r => DAYS.every(d => r[d] === 'SPARE')).length;
                assert.equal(cover, 5);
            });

            // As every printed sheet computed it: the lines in order, each line's days in order.
            test('its cells are the printed sheet\'s: the fingerprint on it, recomputed', () => {
                const fp = createHash('sha256')
                    .update(JSON.stringify(Object.keys(p.patterns).sort((a, b) => Number(a) - Number(b)).map(k => DAYS.map(d => p.patterns[k][d]))))
                    .digest('hex').slice(0, 8);
                assert.equal(p.ref, `${p.code} · ${fp}`);
                assert.ok(REFS.includes(p.ref), `${p.ref} is on no sheet staff were handed`);
            });
        });
    }
});

// The pack's figures were worked out by the same readings: a cell read differently would colour a rota one way and count it another.
test('a cell is read as it was for the figures: early from 04:00, late from 11:00, night from 21:00', () => {
    assert.deepEqual([DAYS.join(' '), ROTATING_LINES], ['sun mon tue wed thu fri sat', 26]);
    for (const d of DAYS) assert.ok(d === DAY_SHORT[d].toLowerCase() && DAY_LONG[d].toLowerCase().startsWith(d), d);
    for (const [cell, kind, mins] of /** @type {const} */ ([
        ['00:00-08:00', 'night', 0], ['03:55-08:00', 'night', 235], ['04:00-08:00', 'early', 240], ['10:55-08:00', 'early', 655],
        ['11:00-08:00', 'late', 660], ['20:55-08:00', 'late', 1255], ['21:00-08:00', 'night', 1260],
        ['', 'rd', null], ['RD', 'rd', null], ['OFF', 'rd', null], ['SPARE', 'spare', null],
        ['9:00-17:00', 'night', null], ['24:00-02:00', 'night', null], ['07:00', 'night', null],
    ])) assert.deepEqual([classifyShift(cell), startMinutes(cell)], [kind, mins], JSON.stringify(cell));
    // spare Monday to Saturday, whatever the Sunday
    const spare = Object.fromEntries(DAYS.map(d => [d, 'SPARE']));
    assert.deepEqual([spare, { ...spare, sun: '09:00-18:00' }, { ...spare, sat: 'RD' }, {}, null, undefined].map(isCoverWeek), [true, true, false, false, false, false]);
});

test('the designs are frozen: nothing can change a cell by accident', () => {
    assert.ok(Object.isFrozen(PROPOSALS));
    // The cells, not only the list and each design's own fields.
    for (const p of PROPOSALS) for (const o of [p, p.patterns, ...Object.values(p.patterns)]) assert.ok(Object.isFrozen(o), p.code);
});

// The printed names end " — Dec 2026" and the link starts in January 2027, so every page shows them without the date.
describe('a proposal is shown without the printed date, and stored with it', () => {
    test('shown: the printed name less " — Dec 2026", for every proposal', () => {
        assert.deepEqual(PROPOSALS.map(proposalDisplayName), ['Balanced V6', 'Level Crossing', 'Middle Ground']);
        for (const p of PROPOSALS) assert.doesNotMatch(proposalDisplayName(p), /Dec 2026|—/, p.code);
    });

    test('stored: the names and ids are the pack’s, untouched', () => {
        for (const p of PROPOSALS) assert.match(p.name, / — Dec 2026$/, `${p.code} keeps its printed name`);
        assert.deepEqual(PROPOSALS.map(p => p.id), ['MB-26-V6', 'LC-26-T10', 'MG-26-T8'].map(c => `proposal:${c}`));
    });
});

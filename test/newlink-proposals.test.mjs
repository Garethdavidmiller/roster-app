// @lane hygiene
// newlink-proposals.test.mjs — the three shortlisted designs, and the words for reading one.
//
// The designs must be what the owner shortlisted: 26 lines, five cover weeks, the contract paid, inside every hard limit.
// They must be FAITHFUL copies of the grids in docs/links-26/ (`SOURCES`), so the screen and the printed sheet agree, and so
// the new link that goes into the roster from here is the one colleagues chose.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { PROPOSALS, proposalDisplayName, ROTATING_LINES, DAYS, DAY_SHORT, DAY_LONG, isCoverWeek, startMinutes, classifyShift } from '../newlink-proposals.js';
import * as maths from '../docs/links-26/maths/link-designer-design.js';
import { assessHardLimits, contractedDaysPerYear } from '../docs/links-26/maths/link-designer-limits.js';
const { normalisePatterns, weeklyHours, CONTRACTED_HOURS_PER_WEEK } = maths;

const REPO_ROOT_URL = new URL('../', import.meta.url);

// each source grid's path under docs/links-26/ — a 30-day link's is in its own folder, a Balanced design's in that folder's
// balanced/ subfolder
const SOURCES = { 'MB-26-V6': '30-days-off/balanced/Balanced-V6-MB-26-V6', 'LC-26-T10': '30-days-off/Level-Crossing-LC-26-T10', 'MG-26-T8': '30-days-off/Middle-Ground-MG-26-T8' };

/** The designs' names, without the printed date. */
const NAMES = PROPOSALS.map(p => p.name.split(' — ')[0]);
const FRESH = readFileSync(new URL('./docs/links-26/tooling/fresh.mjs', REPO_ROOT_URL), 'utf8');

describe('the shortlist as the owner chose it', () => {
    test('three designs, A to Z: Balanced V6, Level Crossing and Middle Ground', () => {
        assert.deepEqual(PROPOSALS.map(p => p.code), ['MB-26-V6', 'LC-26-T10', 'MG-26-T8']);
        assert.deepEqual(NAMES, ['Balanced V6', 'Level Crossing', 'Middle Ground']);
    });

    test('none is recommended: the pack exports no recommendation, and the list is A to Z', () => {
        // Owner decision: the three are presented evenly.
        assert.doesNotMatch(FRESH, /export const RECOMMENDED\b/);
        assert.deepEqual(NAMES, [...NAMES].sort((a, b) => a.localeCompare(b, 'en-GB')));
    });

    test('the same shortlist, in the same order, as the pack the owner hands round', () => {
        // fresh.mjs's SHORTLIST drives the printed sheet, the summary and the presentations. Read from its source text, as the
        // deck builders do: it is tooling, not an app module.
        const m = FRESH.match(/export const SHORTLIST = \[([^\]]*)\]/);
        assert.ok(m, 'fresh.mjs no longer declares SHORTLIST on one line');
        assert.deepEqual([...m[1].matchAll(/'([^']+)'/g)].map(x => x[1]), NAMES);
    });

    test('every shortlisted design has a source grid named here, and the file is there', () => {
        assert.deepEqual(Object.keys(SOURCES).sort(), PROPOSALS.map(p => p.code).sort());
        for (const f of Object.values(SOURCES)) assert.ok(existsSync(new URL(`./docs/links-26/${f}.json`, REPO_ROOT_URL)), `no source grid: ${f}.json`);
    });

    for (const p of PROPOSALS) {
        describe(p.name, () => {
            test('every line of the link, every day, and nothing else', () => {
                assert.deepEqual(Object.keys(p.patterns), Array.from({ length: ROTATING_LINES }, (_, i) => String(i + 1)));
                for (const row of Object.values(p.patterns)) assert.deepEqual(Object.keys(row).sort(), [...DAYS].sort());
            });

            test('stored canonically — what the page would load is exactly what is written here', () => {
                assert.deepEqual(normalisePatterns(p.patterns), p.patterns);
            });

            test('five whole cover weeks', () => {
                const cover = Object.values(p.patterns).filter(r => DAYS.every(d => r[d] === 'SPARE')).length;
                assert.equal(cover, 5);
            });

            test('pays the contracted week exactly, inside every hard limit', () => {
                assert.equal(weeklyHours(p.patterns, ROTATING_LINES).exSunday, CONTRACTED_HOURS_PER_WEEK);
                const h = assessHardLimits(p.patterns);
                assert.equal(h.assessable, true);
                assert.equal(h.breaches, 0, JSON.stringify(h.checks));
                assert.equal(contractedDaysPerYear(p.patterns, ROTATING_LINES).toFixed(1), '218.6');
            });

            test('a faithful copy of its docs/links-26 grid', () => {
                const file = new URL(`./docs/links-26/${SOURCES[/** @type {keyof typeof SOURCES} */ (p.code)]}.json`, REPO_ROOT_URL);
                const src = JSON.parse(readFileSync(file, 'utf8'));
                assert.equal(src.name, `${p.name} (${p.ref})`, 'the printed name — title and ref, as on the sheet');
                assert.deepEqual(normalisePatterns(src.patterns), p.patterns, 'the grid');
            });

            // Or a grid edited both here and in the pack's copy, its ref left alone, wears the fingerprint of a rota it no
            // longer is. As regenerate.mjs and every printed sheet compute it: the lines in order, each line's days in order.
            test('its ref names the fingerprint of these cells, recomputed', () => {
                const fp = createHash('sha256')
                    .update(JSON.stringify(Object.keys(p.patterns).sort((a, b) => Number(a) - Number(b)).map(k => DAYS.map(d => p.patterns[k][d]))))
                    .digest('hex').slice(0, 8);
                assert.equal(p.ref, `${p.code} · ${fp}`);
            });
        });
    }
});

// The page reads a cell with a few small functions of its own, and the pack's figures were worked out with the maths it came
// from: one reading a cell differently would colour a rota one way and count it another.
test('a cell is read exactly as the maths behind the figures reads it', () => {
    for (const k of /** @type {const} */ (['DAYS', 'DAY_SHORT', 'DAY_LONG', 'ROTATING_LINES'])) assert.deepEqual({ DAYS, DAY_SHORT, DAY_LONG, ROTATING_LINES }[k], maths[k], k);
    const starts = Array.from({ length: 288 }, (_, i) => `${String(Math.floor(i / 12)).padStart(2, '0')}:${String(i % 12 * 5).padStart(2, '0')}-08:00`);
    for (const s of ['', 'RD', 'OFF', 'SPARE', 'AL', '9:00-17:00', '24:00-02:00', '07:00', ...starts]) {
        assert.equal(classifyShift(s), maths.classifyShift(s), JSON.stringify(s)); assert.equal(startMinutes(s), maths.startMinutes(s), JSON.stringify(s));
    }
    const spare = Object.fromEntries(DAYS.map(d => [d, 'SPARE']));
    for (const row of [null, undefined, {}, spare, { ...spare, sun: '09:00-18:00' }, { ...spare, sat: 'RD' }]) assert.equal(isCoverWeek(row), maths.isCoverWeek(row), JSON.stringify(row));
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

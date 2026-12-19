// @lane hygiene
// link-designer-proposals.test.mjs — the built-in shortlist (v24.47).
//
// Three things are pinned, and each fails for its own reason. The designs must be what the
// owner shortlisted — 26 lines, five cover weeks, the contract paid, inside every hard limit — because
// they are what every other design on the page is measured against. They must be FAITHFUL copies of
// the grids in docs/links-26/ (`SOURCES`), so the screen and the printed sheet agree. And no proposal may
// ever look like something Firestore could hold.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { PROPOSALS, PROPOSAL_PREFIX, PROPOSAL_NAMES, isProposalId, proposalById, proposalCopyName, proposalDisplayName } from '../link-designer-proposals.js';
import { ROTATING_LINES, DAYS, normalisePatterns, weeklyHours, CONTRACTED_HOURS_PER_WEEK } from '../link-designer-design.js';
import { assessHardLimits, contractedDaysPerYear } from '../link-designer-limits.js';
import { checkName } from '../link-designer-design-naming.js';

// Tests live in test/ but address files from the repository root (moved 24 Nov 2026).
const REPO_ROOT_URL = new URL('../', import.meta.url);

// each source grid's path under docs/links-26/ — a 30-day link's is in its own folder, a Balanced design's in that folder's
// balanced/ subfolder (all three since 8 Nov 2026)
const SOURCES = { 'MB-26-V6': '30-days-off/balanced/Balanced-V6-MB-26-V6', 'LC-26-T10': '30-days-off/Level-Crossing-LC-26-T10', 'MG-26-T8': '30-days-off/Middle-Ground-MG-26-T8' };

describe('the shortlist as the owner chose it (these three since 8 Nov 2026)', () => {
    test('three designs, A to Z: Balanced V6, Level Crossing and Middle Ground', () => {
        assert.deepEqual(PROPOSALS.map(p => p.code), ['MB-26-V6', 'LC-26-T10', 'MG-26-T8']);
        assert.deepEqual(PROPOSALS.map(p => p.name.split(' — ')[0]), ['Balanced V6', 'Level Crossing', 'Middle Ground']);
    });

    test('none is recommended: the pack exports no recommendation, and the list is A to Z', () => {
        // Until 5 Nov 2026 fresh.mjs's RECOMMENDED put Even Step first here, on the shortlist sheet and in the pack's
        // twenty-minute read. The owner removed it ("Remove the marks"): the three are presented evenly, as the New
        // link page always showed them. A RECOMMENDED that came back would put a favourite back on paper unseen.
        const src = readFileSync(new URL('./docs/links-26/tooling/fresh.mjs', REPO_ROOT_URL), 'utf8');
        assert.doesNotMatch(src, /export const RECOMMENDED\b/);
        const names = PROPOSALS.map(p => p.name.split(' — ')[0]);
        assert.deepEqual(names, [...names].sort((a, b) => a.localeCompare(b, 'en-GB')));
    });

    test('the same shortlist, in the same order, as the pack the owner hands round', () => {
        // The app and docs/links-26 are two copies of one decision, and the shortlist has changed six times in six
        // weeks (three designs, then four, then two, then three, then a different three on 5 Nov 2026, and another on 8 Nov). fresh.mjs's SHORTLIST drives the printed sheet, the summary
        // and the presentations, so the designs built in here must be exactly those — read from its source text,
        // as the deck builders do, rather than imported (it is tooling, not an app module).
        const src = readFileSync(new URL('./docs/links-26/tooling/fresh.mjs', REPO_ROOT_URL), 'utf8');
        const m = src.match(/export const SHORTLIST = \[([^\]]*)\]/);
        assert.ok(m, 'fresh.mjs no longer declares SHORTLIST on one line');
        assert.deepEqual([...m[1].matchAll(/'([^']+)'/g)].map(x => x[1]), PROPOSALS.map(p => p.name.split(' — ')[0]));
    });

    test('every shortlisted design has a source grid named here, and the file is there', () => {
        // The faithful-copy test below used to SKIP when its grid was absent — right for the one PR this test landed
        // ahead of the grids (3 Oct 2026), and since then a way to pass while checking nothing: a design added without a
        // SOURCES entry, or a SOURCES name that matches no file, skipped. The grids are tracked, so both now fail here.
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

            // THE REF'S FINGERPRINT IS THESE CELLS' OWN (6 Nov 2026, the 72-hour review). The test above holds the grid and
            // the ref to the pack's copy, so a grid edited in BOTH places with the ref left alone passed it, labelled with the
            // fingerprint of a rota it no longer is. Recomputed exactly as regenerate.mjs and every printed sheet compute it:
            // sha256 of the lines in order, each line's days in link-designer-design.js's order, the first eight hex characters.
            test('its ref names the fingerprint of these cells, recomputed', () => {
                const fp = createHash('sha256')
                    .update(JSON.stringify(Object.keys(p.patterns).sort((a, b) => Number(a) - Number(b)).map(k => DAYS.map(d => p.patterns[k][d]))))
                    .digest('hex').slice(0, 8);
                assert.equal(p.ref, `${p.code} · ${fp}`);
            });
        });
    }
});

describe('a proposal can never be mistaken for a saved design', () => {
    test('every id carries the prefix, and a Firestore auto-id never does', () => {
        for (const p of PROPOSALS) { assert.ok(p.id.startsWith(PROPOSAL_PREFIX)); assert.equal(isProposalId(p.id), true); }
        for (const id of ['aB3dE5fG7hJ9kL1mN2pQ', '', null, undefined, 42]) assert.equal(isProposalId(id), false);
        assert.equal(proposalById(PROPOSALS[1].id), PROPOSALS[1]);
        assert.equal(proposalById('nope'), null);
    });

    test('the data is frozen — a working copy can only ever be a copy', () => {
        assert.ok(Object.isFrozen(PROPOSALS));
        for (const p of PROPOSALS) assert.ok(Object.isFrozen(p));
    });

    test('the first save suggests "<Name> — copy", without the sheet\'s fingerprint, numbered if taken', () => {
        const lc = PROPOSALS.find(p => p.code === 'LC-26-T10');
        assert.equal(proposalCopyName(lc, []), 'Level Crossing — copy');
        assert.equal(proposalCopyName(lc, [{ name: 'level crossing — COPY' }]), 'Level Crossing — copy 2');
        assert.doesNotMatch(proposalCopyName(lc, []), /LC-26|·/);
    });

    // The suggestion pre-fills the first save's name prompt, and the save then runs `checkName`. With
    // a "taken" rule of its own (trim and lower-case) it missed a saved name holding a double or a
    // no-break space — which `nameKey` folds — and the page refused the very name it had suggested.
    test('the suggested name is never one the naming rule refuses (white space folded)', () => {
        const v6 = /** @type {any} */ (proposalById(PROPOSAL_PREFIX + 'MB-26-V6'));
        for (const taken of ['Balanced V6 —  copy', 'Balanced V6 — copy', ' balanced v6 —\tcopy ']) {
            const existing = [{ id: 'x', name: taken }];
            const offered = proposalCopyName(v6, existing);
            assert.equal(offered, 'Balanced V6 — copy 2', `with ${JSON.stringify(taken)} saved`);
            assert.ok(checkName(offered, { existing }).ok, `${JSON.stringify(offered)} is refused beside ${JSON.stringify(taken)}`);
        }
    });
});

// THE NAME KEPT, AND THE NAME SHOWN (17 Nov 2026). The printed names end " — Dec 2026" and the link starts in January
// 2027, so every page shows them without the date; the stored names stay as the pack printed them.
describe('a proposal is shown without the printed date, and stored with it', () => {
    test('shown: the printed name less " — Dec 2026", for every proposal', () => {
        assert.deepEqual(PROPOSALS.map(proposalDisplayName), ['Balanced V6', 'Level Crossing', 'Middle Ground']);
        for (const p of PROPOSALS) assert.doesNotMatch(proposalDisplayName(p), /Dec 2026|—/, p.code);
    });

    test('stored: the names and ids are the pack’s, untouched', () => {
        for (const p of PROPOSALS) assert.match(p.name, / — Dec 2026$/, `${p.code} keeps its printed name`);
        assert.deepEqual(PROPOSALS.map(p => p.id), ['MB-26-V6', 'LC-26-T10', 'MG-26-T8'].map(c => PROPOSAL_PREFIX + c));
    });

    test('a design may take neither form, and the refusal quotes the shown name when that was typed', () => {
        const noun = 'shortlisted proposal';
        const shown = checkName('level  CROSSING', { existing: PROPOSAL_NAMES, noun });
        assert.equal(shown.ok, false);
        assert.match(String(shown.message), /There is already a shortlisted proposal called “Level Crossing”\./);
        const printed = checkName('Level Crossing — Dec 2026', { existing: PROPOSAL_NAMES, noun });
        assert.equal(printed.ok, false, 'the printed name, date and all');
        assert.ok(checkName('Level Crossing — copy', { existing: PROPOSAL_NAMES, noun }).ok, 'a copy\'s name is still free');
        assert.deepEqual(PROPOSAL_NAMES.map(e => e.id), [...PROPOSALS, ...PROPOSALS].map(p => p.id), 'each proposal twice, shown names first');
    });
});

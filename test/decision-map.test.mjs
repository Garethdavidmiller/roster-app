// @ts-check
// @lane hygiene
/**
 * decision-map.test.mjs — docs/DECISION_MAP.md says where each decision is made, who asks it and which test guards it.
 * A map nobody checks is worse than none, because it is believed; so every row is held to the code (24 Dec 2026).
 *
 * What it cannot see: a decision the map has no row for, and whether the sentence in the first column is a good one.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const read = (/** @type {string} */ f) => readFileSync(join(ROOT, f), 'utf8');
const MAP = read('docs/DECISION_MAP.md');

/** A file's code with its comments out, so a name only MENTIONED is not a name used. @param {string} f */
const code = (f) => read(f).replace(/\/\*[\s\S]*?\*\/|(?<![:'"`])\/\/.*$/gm, '');
const uses = (/** @type {string} */ text, /** @type {string[]} */ names) => names.some(n => new RegExp(`\\b${n}\\b`).test(text));
const ticked = (/** @type {string} */ cell) => [...cell.matchAll(/`([^`]+)`/g)].map(m => m[1]);

/** The decision rows: every one of the tables above the pairs, but for their headings. One that named no function had no arrow, and was read by nobody. */
const ROWS = MAP.slice(0, MAP.indexOf('## Pairs')).split('\n').filter(l => /^\| (?!Question \|)/.test(l)).map(l => {
    const cells = l.slice(1, -1).split(' | ').map(c => c.trim());
    const [file, ...names] = ticked(cells[1]);
    return { question: cells[0], cells, file, names, asked: ticked(cells[2]).filter(f => /\.js$/.test(f)), tests: ticked(cells[3]), why: cells[4] };
});

/** What is wrong with one row, or nothing. @param {typeof ROWS[number]} r @returns {string[]} */
function faults(r) {
    if (r.cells.length !== 5) return ['it does not have five cells'];
    if (!existsSync(join(ROOT, r.file))) return [`${r.file} does not exist`];
    const owner = code(r.file), out = [];
    for (const n of r.names) if (!new RegExp(`\\b(?:function|const|let|class)\\s+${n}\\b`).test(owner)) out.push(`${r.file} does not define ${n}`);
    if (!r.names.length) out.push('it names no function');
    for (const f of r.asked) {
        if (!existsSync(join(ROOT, f))) out.push(`${f} does not exist`);
        else if (!uses(code(f), r.names) && !code(f).includes(r.file.split('/').pop() ?? '')) out.push(`${f} asks none of ${r.names.join(', ')}`);
    }
    const files = r.tests.map(t => `test/${t}.test.mjs`);
    for (const f of files) if (!existsSync(join(ROOT, f))) out.push(`${f} does not exist`);
    const guard = files.filter(f => existsSync(join(ROOT, f))).map(code);
    // It calls the function, loads its file, or drives a file that asks it: an endpoint's test never names the admin check.
    const doors = [r.file, ...r.asked].map(f => f.replace(/\.js$/, ''));
    if (!guard.some(t => uses(t, r.names) || doors.some(d => t.includes(d)))) out.push('no test named touches it');
    const doc = ticked(r.why)[0];
    if (doc ? ![doc, `docs/${doc}`].some(d => existsSync(join(ROOT, d))) : r.why !== 'its header') out.push(`no such document: ${r.why}`);
    return out;
}

test('every row of the decision map is true of the code', () => {
    assert.ok(ROWS.length >= 30, `only ${ROWS.length} rows read: the table's form has changed, and this checks nothing`);
    assert.deepEqual(ROWS.flatMap(r => faults(r).map(f => `${r.question} — ${f}`)), []);
});

test('…and every name in the last section is defined where it says', () => {
    const pairs = [...MAP.slice(MAP.indexOf('## Pairs')).matchAll(/`(\w+)` \(`([\w./-]+\.js)`\)/g)];
    assert.ok(pairs.length >= 8);
    assert.deepEqual(pairs.filter(([, n, f]) => !new RegExp(`\\b(?:function|const)\\s+${n}\\b`).test(code(f))).map(([t]) => t), []);
});

test('the check can see: a function that has gone, a file that never asks, a test that does not touch it', () => {
    const good = ROWS.find(r => r.file === 'christmas-leave.js');
    assert.ok(good);
    assert.deepEqual(faults(good), []);
    assert.deepEqual(faults({ ...good, names: ['resolveTheDay'], asked: [], }), ['christmas-leave.js does not define resolveTheDay']);
    assert.deepEqual(faults({ ...good, asked: ['ls.js'] }), ['ls.js asks none of dayShown, resolveDayShift']);
    assert.deepEqual(faults({ ...good, tests: ['remove-after'] }), ['no test named touches it']);
    assert.deepEqual(faults({ ...good, why: '`NO_SUCH.md`' }), ['no such document: `NO_SUCH.md`']);
});

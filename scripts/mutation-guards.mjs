// @ts-check
/**
 * mutation-guards.mjs — which test GUARDS each mutation-manifest entry, read from the test itself.
 *
 * ── WHY ────────────────────────────────────────────────────────────────────────────────────────
 * Each entry in scripts/mutation-manifest.mjs used to name its test FILE by hand. A test that moved file
 * (v30.31's audit kept the copy in christmas-leave.test.mjs and deleted the one in roster-data.test.mjs) left
 * the entry pointing at a file that no longer guarded it, and nothing said so until the weekly sweep reported
 * a survivor (21 Dec 2026). So the link now lives beside the test that does the guarding:
 *
 *     // @guards base-shift-christmas
 *     test('getBaseShift is UNCHANGED: both days are still a rest day for everybody', () => { … });
 *
 * and the sweep runs whichever file carries the tag. Moving the test moves the tag with it; deleting the only
 * guarding test deletes the tag, and `npm test` fails on THAT commit (the manifest will not load), not a week
 * later. The same rule as `// @lane` (scripts/test-lanes.mjs): a fact about a test belongs in the test.
 *
 * ── THE RULES ──────────────────────────────────────────────────────────────────────────────────
 * · `// @guards <id>[, <id>…]` on the line above the test (or anywhere in the file: the FILE is what runs).
 * · Every manifest entry has at least one tag; every tag names an entry. Both are refused at load, together.
 * · The file's own `// @lane` decides the node flags: `unit` runs with `--experimental-test-module-mocks`,
 *   `hygiene` and `functions` without. Several tagged files run together, so they must share their flags.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { laneTags, testFiles } from './test-lanes.mjs';

/** The mutation lanes, the flags each runs with, in the order a file in several is matched. */
const LANE_FLAGS = /** @type {const} */ ([['unit', ['--experimental-test-module-mocks']], ['hygiene', []], ['functions', []]]);

/** The entry ids one test file's source names. PURE. @param {string} src @returns {string[]} */
export function guardTagsIn(src) {
    const ids = [];
    for (const m of src.matchAll(/^\s*\/\/ @guards (.+)$/gm)) ids.push(...m[1].split(',').map(s => s.trim()).filter(Boolean));
    return ids;
}

/**
 * Every id named by a `@guards` tag, and the test files that name it.
 * @param {string} root @returns {{ byId: Map<string, string[]>, laneOf: Map<string, string[]> }}
 */
export function guardIndex(root) {
    /** @type {Map<string, string[]>} */
    const byId = new Map();
    /** @type {Map<string, string[]>} */
    const laneOf = new Map();
    for (const f of testFiles(root)) {
        const src = readFileSync(join(root, f), 'utf8');
        if (!src.includes('@guards')) continue;
        laneOf.set(f, laneTags(src));
        for (const id of guardTagsIn(src)) {
            const files = byId.get(id) ?? [];
            if (!files.includes(f)) files.push(f);
            byId.set(id, files);
        }
    }
    return { byId, laneOf };
}

/**
 * Give each manifest entry the command that runs its guarding tests; refuse, all at once, an entry nobody guards,
 * a tag naming no entry, and a tagged file in no mutation lane.
 * @template {{ id: string }} E
 * @param {E[]} entries @param {string} root @param {string} node the node binary to run
 * @returns {(E & { test: string[] })[]}
 */
export function withGuardCommands(entries, root, node) {
    const { byId, laneOf } = guardIndex(root);
    const ids = new Set(entries.map(e => e.id));
    const problems = [];
    for (const [id, files] of byId) if (!ids.has(id)) problems.push(`${files.join(', ')}: @guards ${id} names no manifest entry`);
    const out = entries.map((e) => {
        const files = byId.get(e.id) ?? [];
        if (!files.length) { problems.push(`${e.id}: no test carries "// @guards ${e.id}" — tag the test that fails when its line breaks`); return { ...e, test: [] }; }
        const flagSets = files.map((f) => {
            const lane = LANE_FLAGS.find(([l]) => (laneOf.get(f) ?? []).includes(l));
            if (!lane) problems.push(`${e.id}: ${f} is in none of the mutation lanes (unit, hygiene, functions)`);
            return JSON.stringify(lane ? lane[1] : []);
        });
        if (new Set(flagSets).size > 1) problems.push(`${e.id}: its tagged files (${files.join(', ')}) run with different node flags`);
        return { ...e, test: [node, ...JSON.parse(flagSets[0]), 'scripts/run-tests.mjs', ...files] };
    });
    if (problems.length) throw new Error(`mutation-manifest: ${problems.length} guard problem(s)\n  ${problems.join('\n  ')}`);
    return out;
}

// @ts-check
/**
 * ratchet-rules.mjs — how the six size ratchets MEASURE a file, which files each one covers, and the
 * rule that turns a measurement into a figure, stated once for the tests that enforce the figures and
 * for `npm run ratchets:update` (scripts/update-ratchets.mjs), which writes them.
 *
 * ── WHY ONE PLACE ───────────────────────────────────────────────────────────────────────────────
 *
 * The figures live in six tests (coordinator-ratchet, stylesheet-ratchet, any-ratchet, test-size-ratchet,
 * doc-size-ratchet and comment-size-ratchet), and they were hand-edited every time a file shrank. A tool that writes them is
 * only safe if it measures exactly as the test that reads them does: count lines one way here and
 * another way there, and the tool lowers a figure the test then fails on, or leaves one the test calls
 * generous. So nothing below is restated in either place — each test and the tool import it.
 *
 * Every reader takes an optional `root` (a directory URL ending in `/`), so the tool can be driven over
 * a scratch tree by its own test; the ratchet tests always read the repository (`REPO_ROOT_URL`).
 * Importing this module reads nothing.
 */
import { readFileSync, readdirSync, existsSync } from 'node:fs';

/** The repository root, as the tests address it. */
export const REPO_ROOT_URL = new URL('../', import.meta.url);

/** One file's text. @param {string} f a path from the root @param {URL} [root] */
export const readRepoFile = (f, root = REPO_ROOT_URL) => readFileSync(new URL(f, root), 'utf8');

// ── THE LINE RATCHETS: coordinator-ratchet.test.mjs and stylesheet-ratchet.test.mjs ──────────────

/** Newline COUNT — the same thing `wc -l` reports, which is where the caps came from.
 *  `split('\n').length` is one higher on any file ending in a newline, i.e. all of them.
 *  The lines INSIDE a generated block are not counted: a ratchet guards what people write, and a list
 *  `npm run generate:copies` writes grows with the app, not with the module (service-worker.js's precache
 *  list grew twelve lines when two stylesheets were split, 4 Dec 2026). A block opens on a line starting
 *  `// GENERATED` and closes on one starting `// END GENERATED`; the two marker lines still count.
 *  @param {string} src */
export const countLines = (src) => (src.replace(GENERATED_BLOCK, '$1$2').match(/\n/g) || []).length;

/** A generated block's inner lines (see `countLines`). */
const GENERATED_BLOCK = /^([ \t]*\/\/ GENERATED[^\n]*\n)[\s\S]*?^([ \t]*\/\/ END GENERATED)/gm;

/** Below this, a module (or a stylesheet — the same figure) is free to grow: it has not become a
 *  coordination problem yet. Crossing it without a cap is a decision somebody must make. */
export const LARGE_THRESHOLD = 900;

/** The cap a line ratchet SETS for a file of `n` lines: the measured size PLUS 50, rounded up to the
 *  next 50, so a file has 50–99 lines of room on the day its cap is set (coordinator-ratchet's header
 *  argues the size of that room). @param {number} n */
export const lineCapFor = (n) => Math.ceil((n + 50) / 50) * 50;

/**
 * WHERE THE MODULE RATCHET LOOKS — and until v23.54 the answer was "the repo root, and nowhere else".
 *
 * `readdirSync` was handed the test's own directory, so the whole of `functions/` sat outside the
 * ratchet with nothing saying so: not a documented exclusion, not a decision anybody recorded, just
 * the shape of the first implementation. Four Cloud Functions modules were over the threshold and
 * uncapped, the largest of them `roster-parse-helpers.js` — 1,351 lines then (1,312 by Nov 2026, after
 * the push design language left for push-notices.js), thirty-five exports, and
 * named "helpers", which is the exact condition the rule at the top of coordinator-ratchet describes.
 *
 * That gap mattered more than a root one would: `functions/` is where the roster parser's day-drift
 * defence lives, and a rule that can be wrong about which day somebody worked is the kind this
 * guard exists to push out of a big file. The four are capped at their measured sizes now, so they
 * may shrink and may not grow. **This is a ratchet, not a verdict** — being in the table says a
 * module is large and watched, not that it is wrong.
 */
export const COORDINATOR_DIRS = ['./', 'functions/'];

/** Every module the module ratchet could hold: each `.js` in `COORDINATOR_DIRS` that is not a test.
 *  @param {URL} [root] @returns {string[]} */
export function coordinatorModules(root = REPO_ROOT_URL) {
    return COORDINATOR_DIRS
        .flatMap(dir => readdirSync(new URL(dir, root))
            // Root entries keep their bare name, because that is how the table spells them
            // and a key that does not match is a file this guard silently stops watching.
            .map(f => (dir === './' ? f : dir + f)))
        .filter(f => /\.js$/.test(f) && !f.includes('.test.'));
}

/** Every stylesheet the stylesheet ratchet could hold: each root `.css`. @param {URL} [root] */
export const stylesheets = (root = REPO_ROOT_URL) => readdirSync(root).filter(f => f.endsWith('.css'));

// ── THE `{any}` RATCHET: any-ratchet.test.mjs ──────────────────────────────────────────────────

/** Root scripts that are tooling, not shipped (Firebase Hosting's ignore list). */
export const NOT_SERVED = new Set(['eslint.config.js']);

/** Every SERVED script the `{any}` ratchet counts: each root `*.js` the app ships and each
 *  `functions/*.js`, sorted. @param {URL} [root] @returns {string[]} */
export function servedScripts(root = REPO_ROOT_URL) {
    return [
        ...readdirSync(root).filter(f => f.endsWith('.js') && !NOT_SERVED.has(f)),
        ...readdirSync(new URL('functions/', root)).filter(f => f.endsWith('.js')).map(f => `functions/${f}`),
    ].sort();
}

/** @param {string} src */
export const countAny = (src) => src.split('{any}').length - 1;

/** A directive opens its comment; a line that only MENTIONS one (calendar-huddle-viewer.js names purify's) is prose.
 *  @param {string} src */
export const countOptOuts = (src) => (src.match(/^\s*(\/\/|\/\*+)\s*@ts-(ignore|expect-error|nocheck)\b/gm) || []).length;

// ── THE DOCUMENT RATCHET: doc-size-ratchet.test.mjs ────────────────────────────────────────────

/** Characters, not bytes: a £ or an em dash is one character a reader reads. @param {string} src */
export const countChars = (src) => [...src].length;

/** The cap the document rule gives a document of `n` characters: × 1.05, rounded UP to the next 1,000.
 *  @param {number} n */
export const docCapFor = (n) => Math.ceil(n * 1.05 / 1000) * 1000;

/**
 * How far above `docCapFor(size)` a cap may sit before it counts as banked headroom: one rounding step.
 * A document may shrink by a sentence or two without touching its cap; past 1,000 characters below
 * the rule's figure, the cap must come down.
 */
export const DOC_SLACK = 1000;

/** True when a cap has more room than the rule gives a document of `n` characters.
 *  @param {number} n @param {number} cap */
export const docCapTooGenerous = (n, cap) => cap > docCapFor(n) + DOC_SLACK;

/** Settled history: never capped. */
export const DOC_ARCHIVE = 'docs/archive/';

/** Every document the ratchet covers, found on disk — so a new one cannot slip in uncapped.
 *  @param {URL} [root] @returns {string[]} */
export function cappedDocuments(root = REPO_ROOT_URL) {
    const inDir = (/** @type {string} */ dir, /** @type {(n: string) => boolean} */ keep) =>
        readdirSync(new URL(dir, root)).filter(keep).map(n => dir + n);
    const skills = readdirSync(new URL('.claude/skills/', root))
        .map(d => `.claude/skills/${d}/SKILL.md`)
        .filter(f => existsSync(new URL(f, root)));
    return [
        ...readdirSync(new URL('docs/', root), { recursive: true })
            // A `*.local.md` is a private, gitignored working file (docs/AL_WORKBOOK.local.md names colleagues
            // against their leave): never in the tree or CI, so it is not a document this test caps.
            .map(String).filter(n => n.endsWith('.md') && !n.endsWith('.local.md')).map(n => 'docs/' + n.split('\\').join('/'))
            // The archive is settled history and is not capped (doc-size-ratchet's header says why).
            .filter(n => !n.startsWith(DOC_ARCHIVE)),
        ...inDir('.claude/rules/', n => n.endsWith('.md')),
        ...inDir('design/satin/', n => n.endsWith('.md')),
        ...skills,
        'README.md',
    ].sort();
}

// ── THE TEST-SUITE RATCHET: test-size-ratchet.test.mjs ──────────────────────────────────────────

/**
 * The two suites the test ratchet holds, by folder: the Node suites (`test/`, its helper folder `test/lib/`
 * included) and the browser specs (`e2e/`, its fixtures and screenshot baselines left out — data, not
 * tests). A whole suite, not a file: the growth this guards against is the suite's, one test at a time.
 */
export const TEST_SUITES = { 'test/': ['test/', 'test/lib/'], 'e2e/': ['e2e/'] };

/** Every test file in a suite: each `.js`/`.mjs` directly in its folders. @param {string} suite @param {URL} [root] */
export function suiteFiles(suite, root = REPO_ROOT_URL) {
    return (TEST_SUITES[/** @type {keyof typeof TEST_SUITES} */ (suite)] ?? []).flatMap(dir =>
        existsSync(new URL(dir, root))
            ? readdirSync(new URL(dir, root), { withFileTypes: true })
                .filter(d => d.isFile() && /\.(m?js)$/.test(d.name)).map(d => dir + d.name)
            : []);
}

/** A suite's size: the sum of `countLines` over its files. @param {string} suite @param {URL} [root] */
export const suiteLines = (suite, root = REPO_ROOT_URL) =>
    suiteFiles(suite, root).reduce((sum, f) => sum + countLines(readRepoFile(f, root)), 0);

/** The cap the test ratchet SETS for a suite of `n` lines: the measured size plus 1,000, rounded up to the
 *  next 1,000 — 1,000 to 1,999 lines of room, a few days' honest growth, never a month's. @param {number} n */
export const suiteCapFor = (n) => Math.ceil((n + 1000) / 1000) * 1000;

// ── THE COMMENT RATCHET: comment-size-ratchet.test.mjs ───────────────────────────────────────────

/** Every test file of both suites (`TEST_SUITES`). @param {URL} [root] */
export const testScripts = (root = REPO_ROOT_URL) => Object.keys(TEST_SUITES).flatMap(suite => suiteFiles(suite, root));

/**
 * The code whose comments are held: every served script (`servedScripts` — the root's modules and the Cloud
 * Functions) and, since the test audit of 25 Dec 2026 found one test line in five was a comment, every test file.
 * One figure for the whole of each: what grows is the habit, one comment at a time, not one file.
 */
export const COMMENT_SCOPES = { 'served code': servedScripts, 'the tests': testScripts };

/**
 * Comment lines in a file: lines whose text, indent trimmed, opens with `//`, `/*` or `*` (a block comment's body).
 * A generated block's inner lines are not counted (`countLines` says why). Blank lines are not comments.
 * @param {string} src
 */
export const commentLines = (src) => src.replace(GENERATED_BLOCK, '$1$2').split('\n')
    .filter(l => /^\s*(\/\/|\/\*|\*)/.test(l)).length;

/** A scope's comment lines, summed over its files. @param {string} scope @param {URL} [root] */
export const scopeCommentLines = (scope, root = REPO_ROOT_URL) =>
    (COMMENT_SCOPES[/** @type {keyof typeof COMMENT_SCOPES} */ (scope)]?.(root) ?? [])
        .reduce((sum, f) => sum + commentLines(readRepoFile(f, root)), 0);

/** The cap the comment ratchet SETS for `n` comment lines: plus 500, rounded up to the next 500. @param {number} n */
export const commentCapFor = (n) => Math.ceil((n + 500) / 500) * 500;

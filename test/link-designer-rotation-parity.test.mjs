// @lane hygiene
/**
 * link-designer-rotation-parity.test.mjs — the rotation LENGTH is declared once and stated nowhere (v19.98).
 * Run: node scripts/run-tests.mjs test/link-designer-rotation-parity.test.mjs   (part of `npm run test:hygiene`)
 *
 * ── WHY THIS EXISTS ────────────────────────────────────────────────────────────────────────────
 *
 * `ROTATING_LINES` was made the single declaration at v19.38, and the comment above it says so:
 * "it was a literal in three files kept in step by a comment". Then the December 2026 plan changed
 * and the rotation went **28 → 22**, and the sweep found the number restated in two more classes of
 * place that the v19.38 pass had not looked at:
 *
 *   1. **`link-designer-compare.js` held its own `const TOTAL_POS = 28;`** — a fourth copy, missed by the
 *      very sweep that was supposed to end them, because the module was extracted from the
 *      coordinator afterwards and took the literal with it. Compare mode would have rendered 28 rows
 *      beside a 22-row grid, six of them rest days no analysis counted, and nothing would throw.
 *
 *   2. **Roughly fifteen copies in PROSE** — the grid card's title, the empty state, four tips
 *      entries, the generator's totals and its Apply confirm, plus `max` attributes in the markup.
 *      Every one renders perfectly while describing a link that does not exist.
 *
 * Both failure modes are silent, and neither is reachable from a behavioural test: the compare
 * literal agreed with the constant for a year, and no assertion anywhere reads UI prose for a number.
 * So the contract is static, and it is written to catch the NEXT change of length rather than this
 * one — moving 22 to 23 should fail here loudly instead of leaving prose behind again.
 *
 * ── WHAT IS AND IS NOT POLICED ─────────────────────────────────────────────────────────────────
 *
 * Comments are stripped before matching. Half of these files are a written record of the 28-line era
 * — `link-designer-seed.js` explains the 22-line sample applied to a 28-line design, `link-designer-window.js`
 * describes a 28-line design that rendered no gaps — and that history is the most useful thing in
 * them. A guard that forced those to be rewritten would be deleting the reasoning to satisfy itself.
 *
 * `combined-28` is a Firestore document ID, not a length — the pre-multi-design singleton, still in the collection
 * though its migration (and `LEGACY_DOC_ID`) were retired on 16 Dec 2026. It stays allowlisted by exact string, so a
 * comment or fixture naming that document is not read as a rotation length.
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { ROTATING_LINES } from '../link-designer-design.js';

// Tests live in test/ but address files from the repository root (moved 24 Nov 2026).
const REPO_ROOT_URL = new URL('../', import.meta.url);

const read = (/** @type {string} */ f) => readFileSync(new URL(`./${f}`, REPO_ROOT_URL), 'utf8');

/** Every Link Designer module, and every Links Selector module (which draws the same rotation on dates and
 *  works its length out from ROTATING_LINES too) — discovered rather than listed: an enumerated list stops
 *  covering what arrives after it, which is the failure `.claude/rules/link-designer.md`'s own `paths:` glob
 *  and `selectBackupKeys`'s prefix scan were both written up for. */
const LINKS_JS = readdirSync(new URL('.', REPO_ROOT_URL))
    .filter(f => /^link-designer-[\w-]+\.js$/.test(f) || f === 'link-designer-app.js' || /^links-selector[\w-]*\.js$/.test(f));

/** The pages whose markup is checked: the Link Designer's, and the Links Selector's. */
const LINKS_HTML = ['link-designer.html', 'links-selector.html'];

/**
 * Strip comments so the guard reads CODE and STRINGS, never the history above them.
 *
 * Line comments are only stripped when `//` starts the line (after whitespace). A trailing-comment
 * strip would have to distinguish `// note` from the `//` inside a URL, and getting that wrong
 * silently REMOVES source from the scan — a guard that quietly stops looking is worse than one that
 * occasionally has to be argued with.
 */
function stripComments(/** @type {string} */ src) {
    return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^[ \t]*\/\/.*$/gm, '');
}

/** HTML comments carry the same design notes; markup is what is being checked. */
const stripHtmlComments = (/** @type {string} */ s) => s.replace(/<!--[\s\S]*?-->/g, '');

describe('the rotation length is declared exactly once', () => {
    test('link-designer-design.js is the only module that assigns it a number', () => {
        const decl = /\bconst\s+(\w*(?:ROTATING|TOTAL_POS|LINES)\w*)\s*=\s*(\d+)\s*;/g;
        /** @type {string[]} */ const offenders = [];
        // Guard the guard (test audit, 22 Dec 2026): every scan here walks this list, found by file name — renamed away, each passes on nothing.
        for (const f of ['link-designer-design.js', 'link-designer-app.js', 'links-selector-core.js']) assert.ok(LINKS_JS.includes(f), `premise: the scan reaches ${f}`);
        for (const f of LINKS_JS) {
            for (const m of stripComments(read(f)).matchAll(decl)) {
                if (f === 'link-designer-design.js' && m[1] === 'ROTATING_LINES') continue;
                offenders.push(`${f}: const ${m[1]} = ${m[2]}`);
            }
        }
        assert.deepEqual(offenders, [],
            'a Link Designer module has written the rotation length down again instead of importing '
            + 'ROTATING_LINES — this is exactly how link-designer-compare.js came to render 28 rows beside a '
            + '22-row grid. Note the match is on the NAME: a constant holding some other number but '
            + 'called `*_LINES` is flagged too, deliberately, and the answer is to name it for what '
            + 'it is (`EXTRA_SPARE_WEEKS`, not `EXTRA_SPARE_LINES`) rather than to exempt it:'
            + `\n  ${offenders.join('\n  ')}`);
    });

    test('every module that needs the length imports it', () => {
        // The mirror-image failure: a module could satisfy the rule above by inlining the number at
        // its use sites instead of in a const. Any module naming TOTAL_POS must have imported
        // ROTATING_LINES to build it.
        for (const f of LINKS_JS) {
            const code = stripComments(read(f));
            if (!/\bTOTAL_POS\b/.test(code)) continue;
            assert.match(code, /ROTATING_LINES/,
                `${f} uses TOTAL_POS without importing ROTATING_LINES`);
        }
    });
});

describe('the length is never STATED — not in code, not in prose', () => {
    /**
     * A number immediately qualified by "line(s)", or a bare "of N" ceiling. Both are how the
     * rotation length actually appeared in the strings this pass removed.
     */
    const STATED = /\b(\d{1,3})[\s-]lines?\b/gi;

    /** `combined-28` is a Firestore doc id — a name, not a count. */
    const ALLOW_SUBSTRINGS = ['combined-28'];
    const deAllow = (/** @type {string} */ s) =>
        ALLOW_SUBSTRINGS.reduce((acc, a) => acc.split(a).join(''), s);

    /**
     * The other way prose gives the length: the LAST line named by its number — "after line 26 comes
     * line 1" sat in the Links Selector's tips while the page worked the length out from the constant
     * everywhere else — or counted as "the N", "one of the N". Built from the current value, so it
     * catches the number that is true today.
     */
    const LAST_NAMED = new RegExp(`\\b(?:lines?|of|all|the)\\s+(?:the\\s+)?${ROTATING_LINES}\\b`, 'gi');

    test('no Link Designer or Links Selector module states a line count as a literal', () => {
        /** @type {string[]} */ const offenders = [];
        for (const f of LINKS_JS) {
            const code = deAllow(stripComments(read(f)));
            for (const m of [...code.matchAll(STATED), ...code.matchAll(LAST_NAMED)]) {
                // A number that happens to equal the current rotation is still a literal — it is
                // right today and wrong on the next change, which is the whole failure mode.
                offenders.push(`${f}: "${m[0].trim()}"`);
            }
        }
        assert.deepEqual(offenders, [],
            `interpolate ROTATING_LINES instead of writing the number:\n  ${offenders.join('\n  ')}`);
    });

    test('neither page\'s markup states it, outside a stamped span', () => {
        /** @type {string[]} */ const offenders = [];
        for (const f of LINKS_HTML) {
            // A stamped span's static fallback is the number in a tag of its own, so it never reads "N lines" here.
            const html = deAllow(stripHtmlComments(read(f)));
            for (const m of [...html.matchAll(STATED), ...html.matchAll(LAST_NAMED)]) offenders.push(`${f}: "${m[0].trim()}"`);
        }
        assert.deepEqual(offenders, [],
            'static markup cannot interpolate, so word it without the number ("after the last line"), or put the '
            + 'count in a `.js-rotating-lines` span that the page\'s coordinator stamps at init (link-designer-app.js '
            + `does):\n  ${offenders.join('\n  ')}`);
    });

    test('the stamped spans exist, carry the right value, and are actually stamped', () => {
        // Three separate ways this can be hollow: no spans at all (the prose check would pass
        // vacuously), spans whose static fallback has gone stale, or spans nothing writes to.
        const html = read('link-designer.html');
        const spans = [...html.matchAll(/class="js-rotating-lines"[^>]*>(\d+)</g)].map(m => m[1]);
        assert.ok(spans.length >= 3, `expected the count in several places, found ${spans.length}`);
        for (const v of spans) {
            assert.equal(Number(v), ROTATING_LINES,
                'the static fallback in link-designer.html has drifted from ROTATING_LINES');
        }
        assert.match(stripComments(read('link-designer-app.js')), /querySelectorAll\('\.js-rotating-lines'\)/,
            'nothing stamps the spans, so the markup is a hand-maintained copy again');
    });

    test('the numeric ceilings in the markup are stamped too', () => {
        // `max` on the spare-lines and long-weekends inputs is the rotation length (and one below
        // it). Left static, a shrunk rotation leaves a control that accepts a value the generator
        // will then refuse.
        const app = stripComments(read('link-designer-app.js'));
        assert.match(app, /getElementById\('genSpareLines'\)\?\.setAttribute\('max'/);
        assert.match(app, /getElementById\('objLongTarget'\)\?\.setAttribute\('max'/);
    });

    // The stamp above was the only half checked, so `max="25"` and `max="26"` sat in the markup beside it (check
    // 140, Dec 2026): right today because init() overwrites them, and wrong on the next change of length wherever
    // init() does not run — the paused page never does. STATED reads "N lines", never an attribute, so this does.
    test('the stamped inputs carry no static max, and no input in the markup has the length as its max', () => {
        const tagOf = (/** @type {string} */ html, /** @type {string} */ id) => {
            const m = html.match(new RegExp(`<input\\b[^>]*\\bid="${id}"[^>]*>`));
            assert.ok(m, `link-designer.html no longer has #${id} — update this guard to the control that replaced it`);
            return m[0];
        };
        const html = stripHtmlComments(read('link-designer.html'));
        for (const id of ['genSpareLines', 'objLongTarget']) {
            assert.doesNotMatch(tagOf(html, id), /\bmax\s*=/,
                `#${id} states its ceiling in the markup; link-designer-app.js stamps it from ROTATING_LINES, so leave it out`);
        }
        /** @type {string[]} */ const offenders = [];
        for (const f of LINKS_HTML) {
            for (const m of stripHtmlComments(read(f)).matchAll(/<input\b[^>]*\bmax\s*=\s*"(\d+)"[^>]*>/g)) {
                // The length and one below it are the two ceilings the rotation sets (a cover week leaves a line to work).
                if ([ROTATING_LINES, ROTATING_LINES - 1].includes(Number(m[1]))) offenders.push(`${f}: ${m[0]}`);
            }
        }
        assert.deepEqual(offenders, [],
            `a max attribute restates the rotation length — stamp it from TOTAL_POS at init instead:\n  ${offenders.join('\n  ')}`);
    });
});

describe('the length is never USED as a bare number in code', () => {
    /**
     * Whole-app review, I6. The two blocks above catch the number in a `const` and in prose, and
     * neither sees it passed straight into a call: `runDesignChecks(design.patterns, 26)` stayed
     * green while 26 was right — and would have become the "28 rows beside a 22-row grid" defect
     * this file was written for on the next change of length.
     *
     * Strings and comments are stripped first (prose is the block above's job; history is left
     * alone). With the strings gone, a `//` can only open a comment, so trailing comments go too —
     * the URL hazard `stripComments` avoids lived inside strings. A number next to a colon or a
     * dot is part of a time or a decimal, not a count.
     *
     * If the rotation moves to a number that also means something else in these modules — 24
     * would, as hours in a day — this fails on each of those sites, and that is the sweep worth
     * doing at that moment: look at each and confirm it is not the rotation. Name what it is
     * instead (`HOURS_PER_DAY`), or, where that is a refactor too far for the change in hand, add
     * the exact line to OTHER_MEANINGS with what the number means there.
     */
    /** @type {Record<string, string>} exact trimmed source line → what the number means there */
    const OTHER_MEANINGS = {};

    /** Remove string and template literals so only CODE is read. */
    const stripStrings = (/** @type {string} */ s) =>
        s.replace(/'(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"|`(?:\\.|[^`\\])*`/g, '""');

    test('no Link Designer or Links Selector module passes the rotation length as a literal', () => {
        const bare = new RegExp(`(?<![\\w.:$])${ROTATING_LINES}(?![\\w.:])`);
        /** @type {string[]} */ const offenders = [];
        for (const f of LINKS_JS) {
            stripStrings(stripComments(read(f))).split('\n').forEach((line, i) => {
                const text = line.replace(/\/\/.*$/, '').trim();
                if (!bare.test(text)) return;
                if (f === 'link-designer-design.js' && /^export const ROTATING_LINES = \d+;$/.test(text)) return;
                if (Object.hasOwn(OTHER_MEANINGS, text)) return;
                offenders.push(`${f}:${i + 1}: ${text}`);
            });
        }
        assert.deepEqual(offenders, [],
            `use ROTATING_LINES (or TOTAL_POS) instead of the number ${ROTATING_LINES}:\n  ${offenders.join('\n  ')}`);
    });
});

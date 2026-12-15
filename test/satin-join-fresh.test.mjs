// @lane hygiene
/**
 * satin-join-fresh.test.mjs — every served Satin stylesheet is what its sources join to today.
 * Run: node scripts/run-tests.mjs test/satin-join-fresh.test.mjs   (part of `npm run test:hygiene`)
 *
 * The Satin design is written in design/satin/<served sheet>/*.css, and design/satin/join-satin.py writes the
 * served sheets from them (index-satin.css, the last at the root since the shared layer's rules became shared-cards.css's
 * own at 2.10). The served files are never
 * edited by hand. Nothing held the two together until the Satin check of 11 December 2026: a source edited and not
 * joined again ships nothing, and a served sheet edited by hand is lost at the next join — both silently, because each
 * file is valid CSS on its own.
 *
 * So the join runs again here, into a scratch folder, reading the repository's own sources, and every sheet it writes
 * must equal the one served, byte for byte. A failure names the sheet. The fix is always the same: run the join from
 * the repository root and commit what it writes —
 *
 *     python3 -I design/satin/join-satin.py
 *
 * Needs python3 (every CI runner and this repository's container have it). Without one, the test is skipped and says
 * so; it is never passed.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readdirSync, readFileSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '..');
const python = spawnSync('python3', ['--version'], { encoding: 'utf8' });

test('every served Satin sheet is what join-satin.py writes from its sources', { skip: python.status !== 0 && 'python3 is not installed' }, () => {
    const scratch = mkdtempSync(join(tmpdir(), 'satin-join-'));
    try {
        // The join reads design/satin/ and writes at its working folder's root: the sources are linked in,
        // read-only in effect, so the repository's own served sheets are never touched.
        mkdirSync(join(scratch, 'design'));
        symlinkSync(join(ROOT, 'design', 'satin'), join(scratch, 'design', 'satin'), 'dir');
        const run = spawnSync('python3', ['-I', join(ROOT, 'design', 'satin', 'join-satin.py')], { cwd: scratch, encoding: 'utf8' });
        assert.equal(run.status, 0, `the join failed:\n${run.stderr}`);
        const written = [...run.stdout.matchAll(/^(\S+\.css): \d+ lines$/gm)].map(m => m[1]);
        assert.ok(written.length > 0, `premise (one fewer each time a page moves to Satin only): the join reported its sheets (${written.length}): ${run.stdout}`);
        const stale = written.filter(f => readFileSync(join(scratch, f), 'utf8') !== readFileSync(join(ROOT, f), 'utf8'));
        assert.deepEqual(stale, [], 'these served sheets differ from what their sources join to — run '
            + '`python3 -I design/satin/join-satin.py` from the repository root and commit what it writes');
    } finally {
        rmSync(scratch, { recursive: true, force: true });
    }
});

// ── A COMMENT THAT ENDS EARLY drops the design, silently ───────────────────────────────────────────────────────────
// Found moving the sources (12 Dec 2026, never shipped): the served sheets' header named the paper sources as
// `design/satin/*/print*.css`, and the `*/` in that path ENDS the header comment. What followed — prose up to the next
// `{` — became the prelude of the sheet's `@media screen` block, so a browser would drop the whole block: every Satin
// screen rule on that page, with no error anywhere. One unrelated test noticed it, on one sheet of seven.
//
// So each served sheet is read as a browser reads it: comments out, then every rule prelude (the text before a `{`, in a
// list of rules) must look like a selector or an at-rule. Prose has a `;`, a `§`, or a sentence's comma-space-word run
// that a selector never has; the check is the `;` and the `§`, which no selector or at-rule prelude in this app contains.
const RULE_LISTS = /^@(media|supports|layer|container|document)\b/;
/** Every prelude in a rule list, comments removed. @param {string} css */
function preludes(css) {
    const text = css.replace(/\/\*[\s\S]*?\*\//g, '');
    /** @type {string[]} */ const out = [];
    /** @type {boolean[]} whether each open block holds rules (true) or declarations (false) */ const stack = [];
    let start = 0;
    for (let i = 0; i < text.length; i++) {
        const c = text[i];
        if (c === '{') {
            const inRules = stack.length === 0 || stack[stack.length - 1];
            const prelude = text.slice(start, i).trim();
            if (inRules) out.push(prelude);
            stack.push(inRules && RULE_LISTS.test(prelude));
            start = i + 1;
        } else if (c === '}') { stack.pop(); start = i + 1; }
        else if (c === ';' && stack.length && !stack[stack.length - 1]) start = i + 1;
    }
    const tail = text.slice(start).trim();
    if (tail) out.push(tail);   // text after the last block, which no sheet should have
    return out;
}

// Every served sheet, not only the joined ones: since the pages' moves to Satin only (SATIN_ONLY_PLAN.md Part 2) Satin's
// rules, and the comments that say where each came from, live in the pages' own sheets and the shared ones.
test('every served stylesheet parses as rules: no prose escaped from a comment', () => {
    const sheets = readdirSync(ROOT).filter(f => f.endsWith('.css'));
    assert.ok(sheets.length > 0, `premise: the served sheets are found (${sheets.length})`);
    const bad = sheets.flatMap(f => preludes(readFileSync(join(ROOT, f), 'utf8'))
        .filter(p => /[;§]/.test(p) && !/^@(import|charset|namespace)\b/.test(p))
        .map(p => `${f}: "${p.slice(0, 90)}…"`));
    assert.deepEqual(bad, [], 'text outside any comment that a browser reads as a broken rule — usually a `*/` inside a comment '
        + '(a path like `a/*/b`) that ended it early; reword the comment in its source and join again');
});

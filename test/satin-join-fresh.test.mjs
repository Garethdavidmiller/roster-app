// @lane hygiene
/**
 * satin-join-fresh.test.mjs — every served stylesheet parses as rules: no prose escaped from a comment.
 * Run: node scripts/run-tests.mjs test/satin-join-fresh.test.mjs   (part of `npm run test:hygiene`)
 *
 * It began by holding each served Satin sheet to what design/satin/join-satin.py joined from its sources. The join and
 * its last sources went with the Calendar's move to Satin only: every page's
 * Satin rules are now its own sheet's, written by hand. What it found on the way is kept, below, for every sheet.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '..');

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

// Every served sheet: Satin's
// rules, and the comments that say where each came from, live in the pages' own sheets and the shared ones.
test('every served stylesheet parses as rules: no prose escaped from a comment', () => {
    const sheets = readdirSync(ROOT).filter(f => f.endsWith('.css'));
    assert.ok(sheets.includes('shared-cards.css'), `premise: the served sheets are found (${sheets.length})`);
    const escaped = (/** @type {string} */ css) => preludes(css).filter(p => /[;§]/.test(p) && !/^@(import|charset|namespace)\b/.test(p));
    // The very header that was found, and the same one closed where it should be.
    assert.equal(escaped('/* from design/satin/*/print*.css; see §4 */\n@media screen { .a { color: red; } }').length, 1, 'premise: an early end is seen');
    assert.deepEqual(escaped('/* see §4; and more */\n@media screen { .a { color: red; } .b { top: 0; } }'), []);
    const bad = sheets.flatMap(f => escaped(readFileSync(join(ROOT, f), 'utf8'))
        .map(p => `${f}: "${p.slice(0, 90)}…"`));
    assert.deepEqual(bad, [], 'text outside any comment that a browser reads as a broken rule — usually a `*/` inside a comment '
        + '(a path like `a/*/b`) that ended it early; reword that comment');
});

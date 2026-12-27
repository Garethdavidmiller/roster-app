// @lane hygiene
/**
 * comment-size-ratchet.test.mjs — the served code's comments, and the tests', may not quietly grow.
 *
 * WHY. Comments in this app carry real reasoning: the invariants an edit can break, kept beside the code they
 * protect (CLAUDE.md → "Three homes, one fact each"). But they also gathered HISTORY — who found a bug, in which
 * review, at which version — which belongs in git log, and a reader pays for every line before each edit. The
 * history was taken out; this keeps the total from creeping back up a line at a time.
 *
 * HOW. `commentLines` (scripts/ratchet-rules.mjs) counts lines opening with `//`, `/*` or `*` in every served
 * script (`servedScripts`: the root's modules and the Cloud Functions), generated blocks left out. One figure for
 * all of it, and one for every test file (`testScripts`; test audit, 25 Dec 2026: a fifth of the tests' lines were
 * comments, and nothing held them). `npm run ratchets:update` lowers each as comments go, never raises it.
 *
 * WHEN IT FAILS, three answers, in order: (1) say it shorter — the rule and its reason, not its story; (2) point to
 * where it is already said ("see `fnName`") rather than restating it; (3) if new code genuinely needs new reasoning,
 * raise the cap here deliberately and say what beside it.
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { COMMENT_SCOPES, scopeCommentLines, commentCapFor, commentLines, servedScripts } from '../scripts/ratchet-rules.mjs';

/** Comment lines allowed, by scope. Lowered by `npm run ratchets:update`. */
const CAPS = {
    'served code': 34_796,   // ← 27 Dec 2026, raised from 34,791: where a team week's name may break, and why. From 34,770: the v31.37 review's four faults — a match is not their figure, what Undo may put back, a quote inside an amount, and whose midnight ends a last day. From 34,727: the payslip check's five fixes — what is asked first and for whom, why a match is no all-clear, and how what is to be asked about is kept. From 34,660: the laptop and desktop audit (file-drop.js, a list's keys, the new day and the scroll bar's room), and the two payslips staff can download, one new file of what each calls a line and where. From 34,487: "Your Period in Numbers", two new files, their rules on what is counted and what may be shown. From 34,473: the guides, link pages and sign-in audit — the code card's second look, a colleague's own words for a search, and the types. From 34,461: the Pay audit — each new rule's one line, and its types. From 34,410: the Settings audit — what is only on this device, whose tap a turned switch may count, and which exit takes typed work. From 34,351: the Operations audit — whose answer a card shows, what a failure means and where the reader is taken, each beside the line that says it. From 34,303: the Admin audit — what a page with nobody chosen, a refused day put right and a save on its way each say, and why. From 34,260: whose entry a reloaded page stands on, and which taps were never aimed at what they land on (overlay-tap.js). From 34,230: what the open day panel, a pressed week and a printed copy each owe the reader when a read lands. From 34,145: five files left the longest Pay modules, each with its header. From 34,110: a second hand-chosen grade’s own start, how one key holds both, and what a press may not re-price. From 34,040: the Pay audit's fixes — what is held, for whom and until when, beside the line that would lose it. 33,867 before the payslip check, line by line
                             // ← 26 Dec 2026, raised from 33,500: one-time codes, whose public endpoint changes a password, then their two screens' files
    'the tests':   47_000,   // ← 27 Dec 2026, raised from 47,785: the same audit's faults, named. From 47,775: the Pay audit's faults, named. From 47,740: the Settings audit's faults, named. From 47,699: the Operations audit's faults, named. From 47,664: the Admin audit's faults, each in the words that name it. From 47,625: double taps, and a Back spent on nothing or one too many. From 47,594: the payslip's saving, now testable outside a browser, and what every printed sheet must hold. ← 26 Dec 2026, raised from 47,570: GitHub's own scripts for "everything passed" and the site watch, driven
                             // ← 26 Dec 2026, raised from 47,520: the one-time codes' four `@guards` tags, and why
                             // ← 25 Dec 2026, raised from 47,500: the list of page states moved in from experiments/ with its 26 notes
};

describe('the served code\'s comments may not quietly grow', () => {
    for (const [scope, cap] of Object.entries(CAPS)) {
        test(`${scope} stays within ${cap.toLocaleString('en-GB')} comment lines`, () => {
            const n = scopeCommentLines(scope);
            assert.ok(n <= cap,
                `${scope} has ${n.toLocaleString('en-GB')} comment lines, over its ${cap.toLocaleString('en-GB')} cap.\n\n`
                + 'Say it shorter (the rule and its reason, not its story), or point to where it is already said.\n'
                + 'If new code needs new reasoning, raise the cap deliberately and say what beside it.');
        });
    }

    test('every scope is in the table, and every entry is a scope', () => {
        assert.deepEqual(Object.keys(CAPS).sort(), Object.keys(COMMENT_SCOPES).sort());
    });

    test('the measurement counts comments, and only comments', () => {
        const files = servedScripts();
        assert.ok(files.length > 300 && files.some(f => f.startsWith('functions/')), `only ${files.length} files read — the scan is wrong`);
        assert.equal(commentLines('// a\n/** b\n * c\n */\nconst x = 1; // trailing\n\n  // d\nconst y = 2 *\n    3;\n'), 5,
            'four comment lines and a block close; a trailing comment and code are not counted');
        assert.equal(commentLines('// GENERATED by x\n// one\n// two\n// END GENERATED\n'), 2, 'a generated block counts its two markers only');
    });

    test('and the cap is not quietly generous', () => {
        // A cap far above its figure enforces nothing: past the rule's own rounding by another 500, comments left and
        // the cap did not come down with them.
        const slack = Object.entries(CAPS)
            .filter(([scope, cap]) => cap > commentCapFor(scopeCommentLines(scope)) + 500)
            .map(([scope, cap]) => `${scope}: cap ${cap}, ${scopeCommentLines(scope)} lines — run npm run ratchets:update`);
        assert.deepEqual(slack, [], slack.join('\n'));
    });
});

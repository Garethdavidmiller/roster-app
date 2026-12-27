// @lane hygiene
// @ts-check
/**
 * owner-decisions.test.mjs — A DECISION THE OWNER TOOK IS CHANGED ONLY AFTER ASKING THE OWNER.
 *
 * On 22 December 2026 an accessibility audit put Team View's long names on two lines. The owner had refused exactly that on
 * 9 December, and the design guide said so in its "Decided against" list: the audit changed the app, the tests AND the list,
 * and nobody was asked. The owner, the next day: "Reverse that team view names decision and make sure the app specifically
 * asks me in future". A sentence in a document had not been enough, so this fails instead.
 *
 * IF THIS FAILS, STOP AND ASK GARETH, naming the decision and what you want instead (AskUserQuestion, or the end of your
 * message). An audit, a standard, a finding, another document or a test is not their answer. Change the row only once they
 * have said yes, with their words and the date. A new decision they take gets a row here if an edit could undo it quietly.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { read } from './lib/source-scan.mjs';

const ASK = 'THE OWNER DECIDED THIS. Ask Gareth before changing it — an audit or a standard is not their answer.';

/** @type {{ decision: string, words: string, file: string, holds: RegExp }[]} what they decided, in their words, and the line that keeps it */
const HELD = [
    { decision: 'Team View: every name on one line, a long one ending in "…" on a phone',
        words: '"Looks terrible on team view squished onto two lines" (9 Dec 2026; put back 23 Dec 2026)',
        file: 'index-team.css', holds: /\.team-table tbody th\.tv-name-col \{\s*white-space: nowrap;\s*overflow: hidden;\s*text-overflow: ellipsis;\s*\}/ },
    { decision: 'Absence is 🪑 Absent, never an illness emoji or a reason',
        words: '"Always ask Gareth before changing the absence icon" (CLAUDE.md)',
        file: 'roster-data.js', holds: /timeStr === 'SICK'\)\s*return \{ cls: 'badge-sick',\s*emoji: '🪑', word: 'Absent' \}/ },
    { decision: 'The page is called "Admin"', words: '"Admin" = administration. Intentional. Do not rename (CLAUDE.md)',
        file: 'nav-destinations.js', holds: /id: 'admin',\s*label: '📝 Admin'/ },
    { decision: 'Every session teaches: Gareth is not a coder, and every message explains as it goes',
        words: '"Educate me as a non coder as you go"; "The sessions stopped explaining at some point" (25 Dec 2026)',
        file: 'CLAUDE.md', holds: /is \*\*not a coder: teach as you go, in every message\*\*/ },
    { decision: 'A changed reference picture is reported, never blocking: neither picture lane can fail a pull request',
        words: '"No, leave pictures reported but not blocking" (25 Dec 2026)', file: '.github/workflows/e2e.yml',
        holds: /\n {2}visual-webkit:\n(?: {4}.*\n){1,8}? {4}continue-on-error: true\n[\s\S]*\n {2}visual:\n(?: {4}.*\n){1,12}? {4}continue-on-error: true\n/ },
    { decision: 'The upload buttons read "Choose file", not "Choose PDF"', words: 'intentional: a Huddle can be PDF or Word (CLAUDE.md)',
        file: 'operations.html', holds: /<label for="huddleFileInput"[^>]*>Choose file<\/label>/ },
    { decision: 'Pay: a suggestion the member emptied comes back gold on the next visit',
        words: '"Stay as is" (22 Dec 2026; undone by an audit in v31.35, put back 27 Dec 2026)', file: 'paycalc-roster-hint.js',
        holds: /const keep = new Set\(\[\.\.\.touchedSinceFetch\(\), \.\.\.\(complete \? \[\] : _rowsToKeep\(fetchedPNum\)\)\]\);/ },
];

/** The design guide's §12, "Decided against": every idea they refused. A row leaves it only when they change their mind. */
const REFUSED = [
    'The Matt finish', 'Words that jump around a cell', 'Team\'s long names on two lines', 'The member\'s name in the masthead',
    'A Today button in the bar, or a pill floating over it', 'A date line under the app\'s name', 'Stretching the sheet down to the bar on a short month',
    'A hero figure, or a bar, for Remaining leave', 'A tile behind a card\'s emoji', 'An outlined ring for the ? and the open/close', 'Gold for "ready to save"',
    'OKLCH colour mixing', 'A page tile in the masthead', 'A page\'s colour mixed into navy', 'Coloured initials in the name picker',
    'Full-width navy pills for Pay\'s Earlier and Later', 'Solid navy arrow circles',
];

for (const { decision, words, file, holds } of HELD) {
    test(`the owner's decision stands: ${decision}`, () => {
        assert.match(read(`./${file}`), holds, `${ASK}\n  ${decision}\n  Their words: ${words}\n  Kept in: ${file}`);
    });
}

test('no idea the owner refused has left the design guide\'s "Decided against" list', () => {
    const guide = read('./design/satin/SATIN_DESIGN_LANGUAGE.md');
    const list = guide.slice(guide.indexOf('## 12. Decided against'), guide.indexOf('## 13.'));
    const rows = [...list.matchAll(/^\| (?!Idea \||-)(.+?) \| /gm)].map(m => m[1]);
    assert.deepEqual(REFUSED.filter(idea => !rows.includes(idea)), [], ASK);
    assert.deepEqual(rows.filter(idea => !REFUSED.includes(idea)), [], 'a newly refused idea joins REFUSED here too, so that it cannot be dropped quietly');
});

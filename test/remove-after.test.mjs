// @ts-check
// @lane hygiene
/**
 * remove-after.test.mjs — temporary code is gone by the date it names (scripts/remove-after.mjs says why).
 *
 * The real check is the last test: every `@removeAfter` tag in the repository, and none of them past its day by
 * London's calendar. When it fails, delete what the tag's line describes — or, if it is still needed, move the date
 * and say why in that line. Never delete only the tag: that is the reminder, not the work.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tagsIn, overdue, londonToday, findTags } from '../scripts/remove-after.mjs';
import { repoFiles } from '../scripts/repo-files.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const T = '@remove' + 'After';   // so this file's own examples are not tags

test('a tag is read in any comment style, with its date and what goes', () => {
    const src = [
        `// ${T} 2027-01-04 festive.js and its CSS rule`,
        `/* ${T} 2027-03-31 the Overtime purge */`,
        `<!-- ${T} 2027-06-01 the old address's page -->`,
        `# ${T} 2027-02-01 the mirror's workflow`,
        ` * ${T} 2027-05-01 a line inside a block comment`,
        `const note = 'see ${T} in the docs';`,
        'const nothing = 1;',
    ].join('\n');
    assert.deepEqual(tagsIn('x.js', src).map(t => [t.line, t.date, t.reason, t.problem]), [
        [1, '2027-01-04', 'festive.js and its CSS rule', null],
        [2, '2027-03-31', 'the Overtime purge', null],
        [3, '2027-06-01', "the old address's page", null],
        [4, '2027-02-01', "the mirror's workflow", null],
        [5, '2027-05-01', 'a line inside a block comment', null],
    ], 'a mention in code that does not open a comment is not a tag');
});

test('a malformed tag is refused, never skipped — a typo must not hide one from the check', () => {
    const bad = (/** @type {string} */ line) => tagsIn('x.js', line)[0]?.problem;
    assert.match(bad(`// ${T} 4 Jan 2027 festive`) ?? '', /not "@removeAfter YYYY-MM-DD what goes"/);
    assert.match(bad(`// ${T} 2027-01-04`) ?? '', /not "@removeAfter/, 'no reason');
    assert.match(bad(`// ${T} 2027-02-30 a day that does not exist`) ?? '', /not a real day/);
    assert.match(bad(`// ${T}`) ?? '', /not "@removeAfter/);
});

test('due on the day AFTER its date, by London\'s calendar', () => {
    const tags = tagsIn('x.js', `// ${T} 2027-01-04 festive.js`);
    assert.deepEqual(overdue(tags, '2027-01-04'), [], 'the named day itself is still allowed');
    assert.equal(overdue(tags, '2027-01-05').length, 1);
    assert.deepEqual(overdue(tagsIn('x.js', `// ${T} 2027-02-30 nope at all`), '2099-01-01'), [], 'a malformed tag is reported as malformed, not as due');
    // 23:30 UTC on 4 Jan is still 4 Jan in London (GMT); 23:30 UTC on 30 Jun is already 1 Jul (BST).
    assert.equal(londonToday(new Date('2027-01-04T23:30:00Z')), '2027-01-04');
    assert.equal(londonToday(new Date('2027-06-30T23:30:00Z')), '2027-07-01');
});

test('every @removeAfter tag in the repository is well formed, and none is past its day', () => {
    const tags = findTags(ROOT);
    const dated = repoFiles(ROOT).filter(f => /^[\w-]+\.js$/.test(f) && readFileSync(new URL(`../${f}`, import.meta.url), 'utf8').includes(`// ${T} 20`));
    assert.deepEqual(dated.filter(f => !tags.some(t => t.file === f)), [], 'the app\'s own scripts carry a dated tag the scan did not read');
    const malformed = tags.filter(t => t.problem).map(t => `${t.file}:${t.line} — the tag ${t.problem}`);
    assert.deepEqual(malformed, [], malformed.join('\n'));
    // The weekly run at a later date (date-ahead.yml) asks whether the CODE is ready for it: temporary code is due by then,
    // and there is nothing to delete yet.
    if (process.env.TEST_NOW) return;
    const today = londonToday();
    const due = overdue(tags, today).map(t => `${t.file}:${t.line} — due after ${t.date}: ${t.reason}`);
    assert.deepEqual(due, [], `Temporary code is past its date (today is ${today} in London). Delete what each line `
        + 'describes, or move the date and say why in the same line — never delete only the tag:\n' + due.join('\n'));
});

// Three checks met an unpacked ZIP one at a time, each failing there with git's own error (scripts/repo-files.mjs).
test('the repository\'s files are found with no git index, as in an unpacked ZIP', () => {
    const disk = new Set(repoFiles(ROOT, { allowGit: false })), missed = repoFiles(ROOT).filter(f => !disk.has(f));
    assert.deepEqual(missed, [], 'read from disk, no tracked file is missed');
    assert.ok(disk.size > 100 && ![...disk].some(f => /^(node_modules|\.git)\//.test(f)), 'and nothing git never tracks');
});

// Asked plainly, git answers `"caf\303\251.md"` in quotes; no such file exists, so every check that reads this list
// passed over it without a word.
test('a file whose name has an accent or a space is listed, not dropped', (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'repo-files-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    execFileSync('git', ['init', '-q'], { cwd: dir });
    for (const f of ['plain.md', 'café notes.md']) writeFileSync(join(dir, f), 'x');
    execFileSync('git', ['add', '.'], { cwd: dir });
    writeFileSync(join(dir, 'new é.md'), 'x');
    assert.deepEqual(repoFiles(dir).sort(), ['café notes.md', 'plain.md']);
    assert.deepEqual(repoFiles(dir, { untracked: true }).sort(), ['café notes.md', 'new é.md', 'plain.md']);
});

// @ts-check
// @lane hygiene
/**
 * file-index-generator.test.mjs — `npm run generate:copies` (its file-index copy) adds a row for a module that has none,
 * removes the row of a script that has gone, rewrites the export region from the code, and touches nothing
 * else. Run:
 * node scripts/run-tests.mjs test/file-index-generator.test.mjs   (part of `npm run test:hygiene`)
 *
 * The index is a curated routing table, so what this guards is mostly what the generator must NOT do: rewrite
 * a chosen row, drop a row for a file that exists but is not a module (a runner config — its first version
 * did exactly that), or invent a row for a module with no header to read.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { planIndex, planFileIndex, headerSummary, diskOf, untrackedModules } from '../scripts/generate-file-index.mjs';
import { renderExports, modulePaths, esmExports, EXPORT_LINE, EXPORTS_START, EXPORTS_END } from '../scripts/module-exports.mjs';

/** A small index in the real one's shape. */
const INDEX_TEXT = [
    '# File index', '', '```', 'roster-app/',
    '├── index.html              ← main PWA app',
    '├── paycalc-app.js         ← the Pay page coordinator, in words somebody chose',
    '├── paycalc-calc.js        ← the pay maths',
    '├── gone.js                ← a module that was deleted',
    '├── playwright.config.mjs  ← a runner config: on disk, not a module',
    '├── test/',
    '│   ├── gone.test.mjs ← a test row: never this generator\'s business',
    '└── functions/',
    '    ├── index.js       ← the composition root',
    '    ├── old.js         ← a Functions module that was deleted',
    '    └── package.json',
    '```', '',
].join('\n');

const HEADERS = {
    'paycalc-new.js': '// @ts-check\n/**\n * paycalc-new.js — the new pay helper. It does one more thing.\n *\n * Detail nobody needs in a row.\n */\n',
    'functions/fresh.js': "'use strict';\n\n/**\n * functions/fresh.js — a new server module.\n */\n",
};
const ON_DISK = new Set(['index.html', 'paycalc-app.js', 'paycalc-calc.js', 'paycalc-new.js', 'playwright.config.mjs',
    'functions/index.js', 'functions/fresh.js']);

const disk = {
    rootModules: ['paycalc-app.js', 'paycalc-calc.js', 'paycalc-new.js'],
    functionsModules: ['index.js', 'fresh.js'],
    read: (/** @type {string} */ p) => { if (!(p in HEADERS)) throw new Error(`unexpected read of ${p}`); return HEADERS[/** @type {keyof typeof HEADERS} */ (p)]; },
    exists: (/** @type {string} */ p) => ON_DISK.has(p),
};

test('a module with no row gets one, from its header, among the rows it shares a prefix with', () => {
    const { text, added } = planIndex(INDEX_TEXT, disk);
    assert.deepEqual(added, ['paycalc-new.js', 'functions/fresh.js']);
    const lines = text.split('\n');
    const at = lines.indexOf('├── paycalc-new.js ← the new pay helper.');
    assert.ok(at > 0, `the row is not there, or not in the header's words:\n${text}`);
    assert.match(lines[at - 1], /paycalc-calc\.js/, 'placed after the closest-named row');
    assert.ok(lines.includes('    ├── fresh.js ← a new server module.'), 'a Functions module goes in the functions/ folder, indented');
});

test('a row for a script that has gone is removed — and nothing else is', () => {
    const { text, removed } = planIndex(INDEX_TEXT, disk);
    assert.deepEqual(removed, ['gone.js', 'functions/old.js']);
    for (const kept of ['paycalc-app.js         ← the Pay page coordinator, in words somebody chose', 'playwright.config.mjs',
        'gone.test.mjs', 'index.html', '└── package.json']) {
        assert.ok(text.includes(kept), `"${kept}" was changed or dropped`);
    }
    assert.ok(!text.includes('├── gone.js'), 'the deleted module keeps its row');
});

test('running it twice changes nothing the second time', () => {
    const once = planIndex(INDEX_TEXT, disk).text;
    const twice = planIndex(once, disk);
    assert.equal(twice.text, once);
    assert.deepEqual([twice.added, twice.removed], [[], []]);
});

test('a module with no header is refused by name — never given an invented row', () => {
    assert.throws(() => headerSummary('import x from "./y.js";\n', 'bare.js'), /bare\.js has no header comment/);
});

test('the summary is the header\'s first sentence, without the "name — " it starts with, and capped', () => {
    assert.equal(headerSummary(HEADERS['paycalc-new.js'], 'paycalc-new.js'), 'the new pay helper.');
    assert.equal(headerSummary('// Safe wrappers — they never throw.\nlet x;\n', 'ls.js'), 'Safe wrappers — they never throw.',
        'a dash that does not follow the file name stays');
    const long = `/** long.js — ${'word '.repeat(80)}*/`;
    assert.ok(headerSummary(long, 'long.js').length <= 221 && headerSummary(long, 'long.js').endsWith('…'));
});

// ── The placements the first version got wrong (26 Nov 2026 review) ─────────────────────────────

const FOLDERED = [
    '# File index', '', '```', 'roster-app/',
    '├── deploy.js           ← a module',
    '├── experiments/',
    '│   ├── probe.html ← an experiment',
    '├── tide.js             ← another module',
    '├── test/',
    '│   ├── tide.test.mjs ← a test',
    '├── one-a.js / one-b.js ← two modules on one row',
    '└── functions/',
    '    ├── index.js       ← the composition root',
    '    └── last.js        ← the row that closes the folder',
    '```', '',
].join('\n');
const FOLDERED_HEADERS = {
    'export-csv.js': '/** export-csv.js — writes a CSV. */\n',
    'tz.js': '/** tz.js — the time zone helper. */\n',
    'functions/later.js': '/** functions/later.js — runs later. */\n',
};
/** @param {string[]} root @param {string[]} fns @param {Set<string>} [onDisk] */
const folderedDisk = (root, fns, onDisk) => ({
    rootModules: root, functionsModules: fns,
    read: (/** @type {string} */ p) => FOLDERED_HEADERS[/** @type {keyof typeof FOLDERED_HEADERS} */ (p)] ?? (() => { throw new Error(`unexpected read of ${p}`); })(),
    exists: (/** @type {string} */ p) => (onDisk ?? new Set(['deploy.js', 'tide.js', 'one-a.js', 'one-b.js', 'functions/index.js', 'functions/last.js'])).has(p),
});

test('a new row never lands between a folder and its children, nor after a closing └──', () => {
    const { text } = planIndex(FOLDERED, folderedDisk(['deploy.js', 'tide.js', 'one-a.js', 'one-b.js', 'export-csv.js', 'tz.js'], ['index.js', 'last.js', 'later.js']));
    const lines = text.split('\n');
    const at = (/** @type {string} */ s) => lines.findIndex(l => l.includes(s));
    // Each new root row follows a MODULE row — never a folder or one of its children.
    for (const name of ['export-csv.js', 'tz.js']) {
        const before = lines[at(`├── ${name}`) - 1];
        assert.match(before, /^├── [\w.-]+\.m?js\b/, `${name} landed under a folder: after "${before}"`);
    }
    assert.ok(at('tz.js ←') < at('├── test/'), 'tz.js went inside test/');
    assert.ok(at('later.js') < at('└── last.js'), 'a functions/ row went after the └── that closes the folder');
    assert.match(lines[at('later.js')], /^ {4}├── later\.js/);
});

test('a module named second on a shared row has a row — it is never given a duplicate', () => {
    const { added } = planIndex(FOLDERED, folderedDisk(['deploy.js', 'tide.js', 'one-a.js', 'one-b.js'], ['index.js', 'last.js']));
    assert.deepEqual(added, []);
});

test('removing the row that closed a branch passes the └── to the row above it', () => {
    const onDisk = new Set(['deploy.js', 'tide.js', 'one-a.js', 'one-b.js', 'functions/index.js']);
    const { text, removed } = planIndex(FOLDERED, folderedDisk(['deploy.js', 'tide.js', 'one-a.js', 'one-b.js'], ['index.js'], onDisk));
    assert.deepEqual(removed, ['functions/last.js']);
    assert.ok(text.includes('    └── index.js       ← the composition root'), 'the folder no longer ends in └──');
});

// Test audit, 22 Dec 2026 — two cases of the `└──` hand-over that nothing asked, each a line that could be deleted.
test('the └── passes over a row that is going too, to the nearest row that stays', () => {
    const index = ['# File index', '', '```', 'roster-app/', '└── functions/',
        '    ├── index.js       ← the composition root', '    ├── middle.js      ← going', '    └── last.js        ← going, and it closed the folder', '```', ''].join('\n');
    const { text, removed } = planIndex(index, folderedDisk([], ['index.js'], new Set(['functions/index.js'])));
    assert.deepEqual(removed, ['functions/middle.js', 'functions/last.js']);
    assert.deepEqual(text.split('\n').slice(4, 7), ['└── functions/', '    └── index.js       ← the composition root', '```'],
        'the folder no longer ends in └── — it was handed to a row that was itself removed');
});

test('…but not to a row that has a new row going in beneath it: a └── is never followed by a sibling', () => {
    const onDisk = new Set(['deploy.js', 'tide.js', 'one-a.js', 'one-b.js', 'functions/index.js', 'functions/later.js']);
    const { text, added, removed } = planIndex(FOLDERED, folderedDisk(['deploy.js', 'tide.js', 'one-a.js', 'one-b.js'], ['index.js', 'later.js'], onDisk));
    assert.deepEqual([added, removed], [['functions/later.js'], ['functions/last.js']], 'premise: one row in and the closing row out, in one run');
    const fn = text.split('\n').filter(l => /^ {4}[├└]── /.test(l));
    assert.deepEqual(fn, ['    ├── index.js       ← the composition root', '    ├── later.js ← runs later.']);
});

test('the summary does not stop at "e.g." and skips a directive comment', () => {
    assert.equal(headerSummary('/** x.js — reads a list, e.g. the roster, and sorts it. More. */\n', 'x.js'),
        'reads a list, e.g. the roster, and sorts it.');
    assert.equal(headerSummary('/* eslint-disable no-console */\n/** y.js — prints a report. */\n', 'y.js'), 'prints a report.');
});

test('a shared row that loses one module keeps its words for the one still on disk — in one run', () => {
    for (const [gone, stays] of [['one-a.js', 'one-b.js'], ['one-b.js', 'one-a.js']]) {
        const onDisk = new Set(['deploy.js', 'tide.js', stays, 'functions/index.js', 'functions/last.js']);
        const disk = folderedDisk(['deploy.js', 'tide.js', stays], ['index.js', 'last.js'], onDisk);
        const { text, added, removed } = planIndex(FOLDERED, disk);
        assert.deepEqual(added, [], `${stays} was given a second row`);
        assert.deepEqual(removed, [gone]);
        assert.ok(text.split('\n').some(l => /^├── /.test(l) && l.includes(stays) && l.includes('← two modules on one row') && !l.includes(gone)),
            `${stays} lost its row and its words:\n${text}`);
        assert.equal(planIndex(text, disk).text, text, 'a second run had more to do — the first should have finished it');
    }
});

test('a shared row goes only when every module it names has gone', () => {
    const onDisk = new Set(['deploy.js', 'tide.js', 'functions/index.js', 'functions/last.js']);
    const { text, removed } = planIndex(FOLDERED, folderedDisk(['deploy.js', 'tide.js'], ['index.js', 'last.js'], onDisk));
    assert.deepEqual(removed.sort(), ['one-a.js', 'one-b.js']);
    assert.ok(!text.includes('two modules on one row'));
});

// ── The export region (2 Dec 2026, when docs/AI_MAP.md's export lines moved into the index) ──────

// That the REAL index is current — a row for every module, none for one gone, every export line — is
// generated-copies.test.mjs's since 18 Dec 2026 (the index is one of the copies `npm run generate:copies` writes).

test('the export region is rewritten from the code, and nothing outside it is touched', () => {
    const SRC = {
        'ls.js': 'export function lsGet() {}\nexport const lsSet = 1;\nconst hidden = 2;\nexport { hidden as lsDel };\n',
        'boot.js': 'import "./x.js";\n',
        'functions/push.js': "module.exports = { fanOutPush, sendTargetedPush };\n",
        'functions/index.js': "exports.parseRosterPDF = 1;\nObject.assign(exports, buildDocumentEndpoints(x));\n",
    };
    const index = ['# Index', '| Task | Primary file(s) |', '| a hand-written row | `ls.js` |', '', EXPORTS_START,
        '- `ls.js` — `lsGet` · `aDeletedName`', '- `gone.js` — `old`', EXPORTS_END, 'after the region'].join('\n');
    const paths = modulePaths({ rootModules: ['ls.js', 'boot.js'], functionsModules: ['push.js', 'index.js'] });
    assert.deepEqual(paths, ['boot.js', 'ls.js', 'functions/index.js', 'functions/push.js'], 'root first, then functions/, each sorted');
    const out = renderExports(index, paths, p => SRC[/** @type {keyof typeof SRC} */ (p)]);
    assert.deepEqual(out.split('\n'), ['# Index', '| Task | Primary file(s) |', '| a hand-written row | `ls.js` |', '', EXPORTS_START,
        '- `boot.js` — none',
        '- `ls.js` — `lsGet` · `lsSet` · `lsDel`',
        '- `functions/index.js` — `parseRosterPDF` · and every endpoint `buildDocumentEndpoints` returns',
        '- `functions/push.js` — `fanOutPush` · `sendTargetedPush`',
        EXPORTS_END, 'after the region']);
    for (const l of out.split('\n').slice(5, 9)) assert.match(l, EXPORT_LINE);
    assert.equal(renderExports(out, paths, p => SRC[/** @type {keyof typeof SRC} */ (p)]), out, 'a second run changes nothing');
});

// THE ENTRY POINT (test audit, 22 Dec 2026). `planFileIndex` is what `npm run generate:copies` calls, and it was imported
// here and never run: every test above asks one half. So the export region could be rendered from the index AS IT WAS
// — throwing away the row just planned for a new module — with this file and generated-copies.test.mjs both passing,
// since on a tree that is already current the two texts are the same. A module added is the one time they differ.
test('planFileIndex does both jobs in one pass: the new module\'s row AND its export line', () => {
    const SRC = { 'paycalc-app.js': '/** paycalc-app.js — the coordinator. */\nexport const a = 1;\n',
        'paycalc-new.js': `${HEADERS['paycalc-new.js']}export function fresh() {}\n`, 'functions/index.js': 'exports.one = 1;\n' };
    const tree = ['# File index', '', '```', 'roster-app/', '├── paycalc-app.js         ← the Pay page coordinator', '└── functions/',
        '    └── index.js       ← the composition root', '```', ''];
    const region = (/** @type {string[]} */ lines) => [EXPORTS_START, ...lines, EXPORTS_END, ''];
    const index = [...tree, ...region(['- `paycalc-app.js` — `a`', '- `functions/index.js` — `one`'])].join('\n');
    const scratch = { rootModules: ['paycalc-app.js', 'paycalc-new.js'], functionsModules: ['index.js'],
        read: (/** @type {string} */ p) => SRC[/** @type {keyof typeof SRC} */ (p)], exists: (/** @type {string} */ p) => p in SRC };
    const out = planFileIndex(index, scratch);
    assert.deepEqual([out.added, out.removed, out.exportsChanged], [['paycalc-new.js'], [], true]);
    assert.equal(out.text, [...tree.slice(0, 5), '├── paycalc-new.js ← the new pay helper.', ...tree.slice(5),
        ...region(['- `paycalc-app.js` — `a`', '- `paycalc-new.js` — `fresh`', '- `functions/index.js` — `one`'])].join('\n'));
    // …and on the result there is nothing left to do, which it says.
    const again = planFileIndex(out.text, scratch);
    assert.deepEqual([again.text === out.text, again.added, again.removed, again.exportsChanged], [true, [], [], false]);
});

test('a module that forwards another whole (`export * from`) lists the forward, in source order', () => {
    // claim-retry.js forwards write-gate.js and own-writes.js whole; read as exporting none of either,
    // its line under-reported the surface every page imports from it, and dropping a forward was no drift.
    const src = "export const a = 1;\nexport * from './write-gate.js';\nexport * as ns from \"./ns.js\";\nexport function b() {}\n";
    assert.deepEqual(esmExports(src), ['a', '* from ./write-gate.js', 'ns', 'b']);
    const line = renderExports([EXPORTS_START, EXPORTS_END].join('\n'), ['f.js'], () => src).split('\n')[1];
    assert.equal(line, '- `f.js` — `a` · `* from ./write-gate.js` · `ns` · `b`');
    assert.match(line, EXPORT_LINE);
});

test('an index without the region\'s markers is refused — never given a region in a guessed place', () => {
    assert.throws(() => renderExports('# Index\n```\n```\n', ['ls.js'], () => ''), /markers were not found/);
});

// THE HOOK'S COPY OF THE COMMIT IS NOT A CHECKOUT (18 Dec 2026). githooks/pre-commit writes the staged files into a
// scratch folder and runs the generator there. Git run in that folder would answer for whatever repository encloses
// it, or for none — listing no module, so every row would read as gone. A folder with no `.git` is read as it is.
test('a folder that is not a checkout is listed as it stands, never through git', (t) => {
    // Inside a repository of its own, as a TMPDIR under a checkout would be: git there tracks none of these files.
    const outer = mkdtempSync(join(tmpdir(), 'file-index-disk-'));
    t.after(() => rmSync(outer, { recursive: true, force: true }));
    execFileSync('git', ['init', '-q', outer]);
    const dir = join(outer, 'tree');
    mkdirSync(join(dir, 'functions'), { recursive: true });
    for (const f of ['ls.js', 'eslint.config.js', 'purify.es.mjs', 'a.test.mjs', 'playwright.config.mjs', 'functions/index.js', 'functions/x.test.js']) {
        writeFileSync(join(dir, f), '');
    }
    const disk = diskOf(dir);
    assert.deepEqual(disk.rootModules, ['ls.js']);
    assert.deepEqual(disk.functionsModules, ['index.js']);
});

// …AND A CHECKOUT IS LISTED THROUGH GIT (test audit, 22 Dec 2026): "a scratch module nobody committed must not be given
// a row". Only the other half was asked, so the checkout could be read as it stands — every stray file a module.
test('a checkout lists the files git tracks: a scratch module nobody added is not a module yet', (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'file-index-git-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    // Under a commit hook GIT_* name THIS checkout, and `diskOf` runs git with the environment it is given: take them
    // out for this test, so the scratch repository is asked about itself, and put them back.
    const held = Object.entries(process.env).filter(([k]) => k.startsWith('GIT_'));
    for (const [k] of held) delete process.env[k];
    t.after(() => { for (const [k, v] of held) process.env[k] = v; });
    const env = process.env;
    mkdirSync(join(dir, 'functions'));
    mkdirSync(join(dir, 'tools'));
    for (const f of ['ls.js', 'functions/index.js', 'tools/deep.js']) writeFileSync(join(dir, f), '');
    execFileSync('git', ['init', '-q'], { cwd: dir, env });
    execFileSync('git', ['add', '-A'], { cwd: dir, env });
    for (const f of ['scratch.js', 'functions/scratch.js']) writeFileSync(join(dir, f), '');
    const disk = diskOf(dir);
    assert.deepEqual(disk.rootModules, ['ls.js'], 'tracked, at the root: not the untracked one, nor one in a folder');
    assert.deepEqual(disk.functionsModules, ['index.js']);
    assert.deepEqual(untrackedModules(dir), ['scratch.js', 'functions/scratch.js'], 'but it is named, so its missing row is no surprise');
    // DELETED, NOT YET STAGED (audit, 24 Dec 2026): git still lists it, and reading its header stopped the generator dead.
    rmSync(join(dir, 'ls.js'));
    assert.deepEqual(diskOf(dir).rootModules, []);
});

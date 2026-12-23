// @ts-check
// @lane hygiene
/**
 * strip-comments.test.mjs — the comments come out of what Hosting publishes and nothing else does
 * (scripts/strip-comments.mjs), and every browser job tests the files as they are published.
 *
 * Three parts: what is cut and what is left, as cases; every script the app serves, whole, through the real parser; and
 * the wiring, read from the workflows, since a browser job that forgets the step tests bytes nobody is served.
 *
 * The JavaScript parts need `acorn` and say so where it is absent (`npm test` runs with nothing installed); CI's unit job
 * installs it.
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, rmdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { stripJs, stripCss, stripHtml, servedSources } from '../scripts/strip-comments.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const read = (/** @type {string} */ f) => readFileSync(`${ROOT}${f}`, 'utf8');
/** @type {import('../scripts/strip-comments.mjs').Parse|null} */
const parse = await import('acorn').then(m => /** @type {any} */ (m.parse), () => null);
const skip = parse ? false : 'acorn is not installed (npm ci)';
const js = (/** @type {string} */ code) => stripJs(code, /** @type {any} */ (parse));

describe('a script loses its comments and nothing else', { skip }, () => {
    for (const [name, from, to] of /** @type {[string, string, string][]} */ ([
        ['a line of its own goes with its line', 'a();\n  // why\nb();\n', 'a();\nb();\n'],
        ['a block of lines goes with its lines', '/**\n * Why.\n */\nexport const a = 1;\n', 'export const a = 1;\n'],
        ['one at the end of a line goes with the space before it', 'a();   // why\nb();', 'a();\nb();'],
        ['a type note between two pieces of code', 'const f = (/** @type {string} */ s) => s;', 'const f = ( s) => s;'],
        ['words that would run together keep a space', 'typeof/* x */a;', 'typeof a;'],
        ['a line break inside one still ends a statement', 'function f() { return /*\n*/ 1; }', 'function f() { return \n 1; }'],
        ['two on one line', 'a(); /* x */ // y\nb();', 'a(); \nb();'],
        ['what only looks like one, in a string, a template and a pattern', 'a("// no", `/* no */\n// no`, /\\/\\*/);', 'a("// no", `/* no */\n// no`, /\\/\\*/);'],
        ['a licence stays', '/*! (c) */\na();', '/*! (c) */\na();'],
        // Test audit, 22 Dec 2026: nothing asked about a Windows line end, or about space left AFTER a comment — each
        // could be mishandled with this file green, and what it mishandles is what staff are sent.
        ['a Windows line end stays whole after one at the end of a line', 'a();   // why\r\nb();\r\n', 'a();\r\nb();\r\n'],
        ['a line of its own goes with its Windows line end', 'a();\r\n  // why\r\nb();\r\n', 'a();\r\nb();\r\n'],
        ['the space after one, before the line ends, goes too', 'a(); /* why */  \nb();', 'a();\nb();'],
    ])) test(name, () => assert.equal(js(from), to));

    test('every script the app serves: the same program, and no comment left in it', () => {
        const scripts = servedSources(readdirSync(ROOT)).filter(f => f.endsWith('.js'));
        assert.ok(scripts.length > 200, `premise: the app's scripts were found (${scripts.length})`);
        let cut = 0;
        for (const f of scripts) {
            const from = read(f), out = stripJs(from, /** @type {any} */ (parse), f);   // throws if the program changed
            /** @type {string[]} */ const left = [];
            /** @type {any} */ (parse)(out, { ecmaVersion: 'latest', sourceType: 'module', onComment: (/** @type {boolean} */ _b, /** @type {string} */ t) => { left.push(t); } });
            assert.deepEqual(left.filter(t => !t.startsWith('!')), [], f);
            cut += from.length - out.length;
        }
        assert.ok(cut > 1_000_000, `premise: there were comments to take out (${cut} characters)`);
    });

    test('a script whose program would change is refused, by name', () => {
        // A parser that answers differently the second time stands in for a fault in the cutting.
        let n = 0;
        assert.throws(() => stripJs('a();', () => ({ body: n++ }), 'calendar-app.js'), /calendar-app\.js: the code is not the same/);
    });
});

describe('a stylesheet and a page lose theirs', () => {
    for (const [name, from, to] of /** @type {[string, string, string][]} */ ([
        ['a line of its own', '/* why */\n.a { color: red; }   /* end */\n', '.a { color: red; }\n'],
        ['never inside a string or an address', '.a::after { content: "/* no */"; background: url(a/*b.png); }', '.a::after { content: "/* no */"; background: url(a/*b.png); }'],
        ['a selector it stands inside is not split in two', '.a/* x */.b { color: red; }', '.a/**/.b { color: red; }'],
        ['a licence stays', '/*! (c) */\n.a {}', '/*! (c) */\n.a {}'],
        // The first case's address has no `*/` after it, so it never looked like a comment at all; this one does.
        ['never inside a single-quoted string, or an address with */ further on', ".a::after { content: '/* no */'; background: url(a/*b.png); } .b { background: url(c*/d.png); }",
            ".a::after { content: '/* no */'; background: url(a/*b.png); } .b { background: url(c*/d.png); }"],
        ['in the middle of a line, beside a space, it goes whole', '.a { color: red; /* x */ margin: 0; }', '.a { color: red;  margin: 0; }'],
    ])) test(`stylesheet: ${name}`, () => assert.equal(stripCss(from), to));

    for (const [name, from, to] of /** @type {[string, string, string][]} */ ([
        ['a block of its own', '<p>a</p>\n<!-- why\n     why -->\n<p>b</p>\n', '<p>a</p>\n<p>b</p>\n'],
        ['between two words the words stay apart', '<p>a <!-- x --> b</p>', '<p>a  b</p>'],
        ['never inside a script or a style', '<style>a{}/*<!-- x -->*/</style><script>"<!-- x -->"</script>', '<style>a{}/*<!-- x -->*/</style><script>"<!-- x -->"</script>'],
        ['never inside a text box, whose contents are the member’s words', '<textarea><!-- kept --></textarea>', '<textarea><!-- kept --></textarea>'],
    ])) test(`page: ${name}`, () => assert.equal(stripHtml(from), to));
});

test('only our own files at the root are touched: never a vendored one, a tool\'s, or a test\'s', () => {
    assert.deepEqual(servedSources(['index.html', 'calendar-app.js', 'shared.css', 'purify.es.mjs', 'eslint.config.js',
        'pdfjs/6.5.438/pdf.mjs', 'test/a.test.mjs', 'scripts/a.js', 'manifest.json', 'CLAUDE.md']), ['index.html', 'calendar-app.js', 'shared.css']);
});

test('it will not rewrite a checkout somebody works in', () => {
    const { CI: _ci, ...env } = process.env;
    // From an EMPTY folder, never this checkout: with the guard broken, this very test would strip the repository (it did,
    // to a scratch copy, when the guard was mutated on 22 Dec 2026).
    const nowhere = mkdtempSync(join(tmpdir(), 'strip-'));
    const run = spawnSync(process.execPath, [`${ROOT}scripts/strip-comments.mjs`, '--write'], { cwd: nowhere, env, encoding: 'utf8' });
    rmdirSync(nowhere);
    assert.equal(run.status, 1);
    assert.match(run.stderr, /runs on CI only/);
});

test('--line shows the published line an Error Log entry names', { skip }, () => {
    const run = spawnSync(process.execPath, ['scripts/strip-comments.mjs', '--line', 'roster-data.js:2'], { cwd: ROOT, encoding: 'utf8' });
    const want = js(read('roster-data.js')).split('\n')[1];
    assert.ok(run.stdout.includes(`> 2  ${want}`), run.stdout + run.stderr);
});

// ── THE COMMAND ITSELF (test audit, 22 Dec 2026) ─────────────────────────────────────────────────────────────────────
// Every test above calls a stripper. None ran the command the release runs, so which stripper a file is handed to,
// whether a dry run writes, whether `--write` does, and the floor that stops it when it is looking in the wrong folder
// could each be broken with this file green. Run here on a scratch repository of invented files — never this checkout,
// which a broken command would rewrite.
describe('the command, on a scratch repository', { skip }, () => {
    const COMMAND = `${ROOT}scripts/strip-comments.mjs`;
    /** No CI, and no GIT_* either: under a commit hook those name THIS checkout's index, and the scratch one must be its own. */
    const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => k !== 'CI' && !k.startsWith('GIT_')));
    const SCRIPT = ['// why', 'export const a = \'<!-- kept --> /* kept */\';', '/** Two. */', 'export const b = 2;', 'export const c = 3;   // three',
        ...[4, 5, 6, 7, 8, 9].map(n => `export const ${'defghi'[n - 4]} = ${n};`), ''].join('\n');
    const PUBLISHED = { 'app.js': SCRIPT.replace('// why\n', '').replace('/** Two. */\n', '').replace('   // three', ''),
        'style.css': '.a::after { content: "<!-- kept -->"; }\n', 'page.html': '<p>/* kept */</p>\n' };
    const SOURCES = { 'app.js': SCRIPT, 'style.css': `/* why */\n${PUBLISHED['style.css']}`, 'page.html': `<!-- why -->\n${PUBLISHED['page.html']}` };
    /** Tracked, but not ours to publish: a tool's file at the root, and a file in a folder. */
    const LEFT = { 'eslint.config.js': '// a tool\nexport default [];\n', 'tools/deep.js': '// not served\nexport const z = 0;\n' };

    /** A git repository holding the three sources, the two files left alone, `fillers` more scripts, and `more`.
     *  @param {number} fillers @param {Record<string, string>} [more] */
    function scratch(fillers, more = {}) {
        const dir = mkdtempSync(join(tmpdir(), 'strip-repo-'));
        mkdirSync(join(dir, 'tools'));
        const files = { ...SOURCES, ...LEFT, ...more,
            ...Object.fromEntries(Array.from({ length: fillers }, (_, i) => [`filler${String(i).padStart(3, '0')}.js`, `// filler\nexport const v = ${i};\n`])) };
        for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text);
        for (const args of [['init', '-q'], ['add', '-A']]) assert.equal(spawnSync('git', args, { cwd: dir, env, encoding: 'utf8' }).status, 0, `premise: git ${args[0]} ran`);
        writeFileSync(join(dir, 'untracked.js'), '// nobody added this\n');
        return { dir, files: { ...files, 'untracked.js': '// nobody added this\n' },
            run: (/** @type {string[]} */ args, ci = false) => spawnSync(process.execPath, [COMMAND, ...args], { cwd: dir, env: ci ? { ...env, CI: '1' } : env, encoding: 'utf8' }),
            /** Each file as it stands now. */
            now: () => Object.fromEntries(Object.keys(files).concat('untracked.js').map(name => [name, readFileSync(join(dir, name), 'utf8')])),
            done: () => rmSync(dir, { recursive: true, force: true }) };
    }

    test('with no flag it says what it would do and writes nothing; --line shows the published lines round the one asked for, and stops there', () => {
        const repo = scratch(97);   // 97 + the three sources: exactly the hundred the floor asks for
        try {
            const dry = repo.run([]);
            assert.match(dry.stdout, /^Would strip 100 files: \d+KB compressed becomes \d+KB\.\n$/, dry.stdout + dry.stderr);
            assert.equal(dry.status, 0);
            const line = repo.run(['--line', 'app.js:5']);
            assert.equal(line.stdout, ['  2  export const b = 2;', '  3  export const c = 3;', '  4  export const d = 4;', '> 5  export const e = 5;',
                '  6  export const f = 6;', '  7  export const g = 7;', '  8  export const h = 8;', ''].join('\n'), line.stderr);
            assert.deepEqual(repo.now(), repo.files, 'a run that was not asked to write changed a file');
        } finally { repo.done(); }
    });

    test('--write hands each file to its own stripper and writes what comes back — and only the tracked files at the root that are ours', () => {
        const repo = scratch(97);
        try {
            const run = repo.run(['--write'], true);
            assert.match(run.stdout, /^Stripped 100 files: /, run.stdout + run.stderr);
            const now = repo.now();
            assert.deepEqual({ 'app.js': now['app.js'], 'style.css': now['style.css'], 'page.html': now['page.html'] }, PUBLISHED);
            assert.equal(now['filler000.js'], 'export const v = 0;\n');
            for (const name of [...Object.keys(LEFT), 'untracked.js']) assert.equal(now[name], repo.files[name], `${name} is not ours to publish, and was rewritten`);
        } finally { repo.done(); }
    });

    test('fewer than a hundred files to publish is the wrong folder: it stops, by name, and writes nothing', () => {
        const repo = scratch(96);
        try {
            const run = repo.run(['--write'], true);
            assert.equal(run.status, 1, run.stdout + run.stderr);
            assert.match(run.stderr, /::error::strip-comments found only 99 files to publish — it is looking in the wrong place\./);
            assert.deepEqual(repo.now(), repo.files);
        } finally { repo.done(); }
    });

    test('one script that will not parse stops the release with every file as it was — never half the tree stripped', () => {
        const repo = scratch(97, { 'zebra.js': '// the last file read\nconst = ;\n' });
        try {
            const run = repo.run(['--write'], true);
            assert.notEqual(run.status, 0, 'a script that does not parse was published');
            assert.deepEqual(repo.now(), repo.files, 'the files read before the broken one were already rewritten');
        } finally { repo.done(); }
    });
});

describe('what is tested is what is published', () => {
    const WF = '.github/workflows/', STRIP = 'node scripts/strip-comments.mjs --write';
    /** Each job's `run:` commands and `uses:` actions, in order, comments left out. @param {string} src */
    const jobs = (src) => {
        const body = src.slice(src.search(/^jobs:/m)).split('\n').filter(l => !/^\s*#/.test(l)).join('\n');
        return body.split(/^(?= {2}[A-Za-z_][\w-]*:[ \t]*$)/m).slice(1).map(job => ({ name: /^ {2}([\w-]+):/.exec(job)?.[1] ?? '',
            steps: job.split(/^(?= {6}- )/m).slice(1) }));
    };
    /** A step that RUNS one of the browser lanes; the two report jobs only name theirs in a message. */
    const SERVES = /^\s*(?:run:\s*)?(?:if )?npm run test:(?:e2e|webkit|csp|signed-in|visual|offline)\b/m;

    test('every job that opens the app in a browser takes the comments out first', () => {
        /** @type {string[]} */ const seen = [], bare = [];
        for (const f of readdirSync(`${ROOT}${WF}`).filter(n => n.endsWith('.yml'))) for (const { name, steps } of jobs(read(WF + f))) {
            const first = steps.findIndex(s => SERVES.test(s));
            if (first < 0) continue;
            seen.push(`${f} ${name}`);
            const strip = steps.findIndex(s => s.includes(`run: ${STRIP}`));
            if (strip < 0 || strip > first) bare.push(`${f} → ${name}`);
        }
        assert.ok(seen.length >= 12, `premise: the browser jobs were found (${seen.join(', ')})`);
        assert.deepEqual(bare, [], `these test files nobody is served: add the step before the tests:\n        run: ${STRIP}`);
    });

    test('the release takes them out before it signs in, and so before it publishes', () => {
        const deploy = jobs(read(`${WF}deploy-hosting.yml`)).find(j => j.name === 'deploy')?.steps ?? [];
        const at = (/** @type {string} */ what) => deploy.findIndex(s => s.includes(what));
        assert.ok(at('npm ci') >= 0 && at('google-github-actions/auth') > 0 && at('firebase deploy --only hosting') > 0, 'premise: the steps were read');
        assert.ok(at(`run: ${STRIP}`) > at('npm ci'), 'after the parser is installed');
        assert.ok(at(`run: ${STRIP}`) < at('google-github-actions/auth'), 'before the job can act as the deploy account');
        assert.ok(!/continue-on-error/.test(deploy[at(`run: ${STRIP}`)]), 'and a failure stops the release');
    });
});

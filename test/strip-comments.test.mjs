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
import { mkdtempSync, readFileSync, readdirSync, rmdirSync } from 'node:fs';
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
    ])) test(`stylesheet: ${name}`, () => assert.equal(stripCss(from), to));

    for (const [name, from, to] of /** @type {[string, string, string][]} */ ([
        ['a block of its own', '<p>a</p>\n<!-- why\n     why -->\n<p>b</p>\n', '<p>a</p>\n<p>b</p>\n'],
        ['between two words the words stay apart', '<p>a <!-- x --> b</p>', '<p>a  b</p>'],
        ['never inside a script or a style', '<style>a{}/*<!-- x -->*/</style><script>"<!-- x -->"</script>', '<style>a{}/*<!-- x -->*/</style><script>"<!-- x -->"</script>'],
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
        assert.ok(seen.length >= 13, `premise: the browser jobs were found (${seen.join(', ')})`);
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

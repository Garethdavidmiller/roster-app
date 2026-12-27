// @lane hygiene
// @ts-nocheck
/**
 * typecheck-scope.test.mjs — what `npm run typecheck` (scripts/typecheck.mjs) covers, so the scope never shrinks unseen.
 *
 * FOUR PROJECTS, one platform each, all `strict`: the browser page's (`jsconfig.json`, DOM lib); the Cloud Functions'
 * (`functions/jsconfig.json`, CommonJS on Node); the worker's (`scripts/jsconfig.sw.json`, WebWorker lib, with its events
 * typed in `scripts/sw-globals.d.ts`); and the scripts and shared test helpers (`scripts/jsconfig.helpers.json`: every `e2e/`
 * module that is not a spec, the Node fixtures, `test/lib`, and `scripts/`). The specs and suites themselves are not checked.
 * So the page project excludes `service-worker.js` and `functions/`: there they would be read against the wrong platform.
 *
 * Each began with 100 to 600 diagnostics and was brought to none in JSDoc alone (Aug–Dec 2026), and none was a fault at run
 * time. What it buys is the next one: a wrong argument, a misspelt property or a dropped field fails before a deploy.
 *
 * A strict flag switched off, an include narrowed, or a project the gate no longer runs would each read as "checked" while
 * checking less. That is what fails here.
 */

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';

// Tests live in test/ but address files from the repository root (moved 24 Nov 2026).
const REPO_ROOT_URL = new URL('../', import.meta.url);

const read = (/** @type {string} */ p) => readFileSync(new URL(p, REPO_ROOT_URL), 'utf8');
const jsconfig = JSON.parse(read('./jsconfig.json'));
const exclude = new Set(jsconfig.exclude);

describe('the type-checker’s scope is a decision, not a drift', () => {

    test('the two deliberate exclusions are still BOTH there', () => {
        // Named one by one, so REMOVING one is a visible edit here. The test below sees one being ADDED.
        assert.ok(exclude.has('service-worker.js'),
            'service-worker.js left the ROOT exclude list — it is checked by scripts/jsconfig.sw.json, '
            + 'against the WebWorker lib; the root project is the page\'s, with no FetchEvent or Clients');
        assert.ok(exclude.has('functions'),
            'functions/ left the ROOT exclude list — it is checked by functions/jsconfig.json, against '
            + 'Node; the root project is the browser\'s, and would check it against the DOM');
    });

    test('and NOTHING ELSE has joined them', () => {
        // A third exclusion once left every assertion here green (`paycalc-calc.js`, found by mutation). The list rightly
        // holds tooling, so this is a rule about SHAPE, not a frozen array: a directory or a glob is tooling, a
        // `playwright.*.mjs` is a runner config, and a real module at the root has to be argued for HERE. The fixtures'
        // `*.mjs` run in Node and are the helpers' project's; its `.js` ones run in a page, and are checked by this one.
        const TOOLING_DIRS = new Set(['node_modules', 'scripts', 'functions', '.claude', 'e2e',
            'experiments', 'docs', 'test-fixtures', 'test']);
        const NAMED_FILES = new Set([
            'service-worker.js',   // checked by its own project, scripts/jsconfig.sw.json (below)
            'purify.es.mjs',       // vendored — not ours to annotate
            'pdfjs',               // vendored PDF.js, minified (pdf-viewer.js loads it by URL) — not ours to annotate
            'eslint.config.js',    // Node tooling (it reads the pages from disk): checked by scripts/jsconfig.helpers.json
        ]);
        const unexpected = jsconfig.exclude.filter((/** @type {string} */ e) => {
            if (TOOLING_DIRS.has(e)) return false;
            if (e.includes('*')) return false;                       // a glob is tooling by shape
            if (/^playwright\.[\w.-]*mjs$/.test(e)) return false;    // a runner config
            return !NAMED_FILES.has(e);
        });
        assert.deepEqual(unexpected, [],
            'these joined jsconfig.json\'s exclude list without a decision being recorded — the '
            + 'checker silently stopped reading them:\n  ' + unexpected.join('\n  ')
            + '\nIf the exclusion is deliberate, name it in NAMED_FILES above WITH the reason, and '
            + 'measure what turning it on would cost.');
    });

    describe('the service worker is checked, by a project of its own (1 Dec 2026)', () => {
        const swConfig = JSON.parse(read('./scripts/jsconfig.sw.json'));
        const opts = swConfig.compilerOptions || {};

        test('strict, checking JavaScript, against the WebWorker lib and the worker\'s own scope', () => {
            assert.equal(opts.checkJs, true, 'scripts/jsconfig.sw.json no longer sets checkJs — it checks nothing');
            assert.equal(opts.strict, true, 'scripts/jsconfig.sw.json is no longer strict');
            assert.equal(opts.noEmit, true, 'scripts/jsconfig.sw.json would EMIT — a type-check must write nothing');
            assert.ok((opts.lib || []).includes('WebWorker') && !(opts.lib || []).includes('DOM'),
                'the worker is checked against the WebWorker lib, never the page\'s DOM');
            assert.deepEqual([...(swConfig.files || [])].sort(), ['../service-worker.js', 'sw-globals.d.ts'],
                'scripts/jsconfig.sw.json no longer names the worker and its scope declarations');
        });

        test('no strict flag is switched off underneath `strict`, and the worker opts out of nothing', () => {
            const off = ['noImplicitAny', 'strictNullChecks', 'strictFunctionTypes', 'useUnknownInCatchVariables']
                .filter(k => opts[k] === false);
            assert.deepEqual(off, [], `scripts/jsconfig.sw.json switches off: ${off.join(', ')}`);
            assert.doesNotMatch(read('./service-worker.js'), /@ts-(nocheck|ignore|expect-error)\b/,
                'service-worker.js switches the checker off for itself or a line');
        });

        test('`npm run typecheck` runs it', () => {
            assert.match(read('./scripts/typecheck.mjs'), /config: 'scripts\/jsconfig\.sw\.json'/,
                'scripts/typecheck.mjs no longer runs the service worker\'s project');
        });
    });

    describe('the Cloud Functions are checked, by a project of their own (25 Nov 2026)', () => {
        const fnConfig = JSON.parse(read('./functions/jsconfig.json'));
        const opts = fnConfig.compilerOptions || {};
        const fnModules = readdirSync(new URL('./functions/', REPO_ROOT_URL)).filter(f => f.endsWith('.js'));

        test('strict, checking JavaScript, for Node and CommonJS', () => {
            assert.equal(opts.checkJs, true, 'functions/jsconfig.json no longer sets checkJs — it checks nothing');
            assert.equal(opts.strict, true, 'functions/jsconfig.json is no longer strict');
            assert.equal(opts.noEmit, true, 'functions/jsconfig.json would EMIT — a type-check must write nothing');
            assert.deepEqual(opts.types, ['node'], 'the Functions are type-checked against Node\'s types');
            assert.equal(opts.module, 'nodenext', 'the Functions are CommonJS on Node, resolved as Node does');
        });

        test('no strict flag is switched off underneath `strict`', () => {
            // `strict: true` beside `noImplicitAny: false` reads as strict and is not. Each of these is
            // a family member `strict` turns on; setting any of them false is a loosening.
            const STRICT_FAMILY = ['noImplicitAny', 'strictNullChecks', 'strictFunctionTypes',
                'strictBindCallApply', 'strictPropertyInitialization', 'noImplicitThis',
                'useUnknownInCatchVariables', 'alwaysStrict', 'strictBuiltinIteratorReturn'];
            const off = STRICT_FAMILY.filter(k => opts[k] === false);
            assert.deepEqual(off, [], `functions/jsconfig.json switches off: ${off.join(', ')}`);
        });

        test('every functions/*.js is inside it', () => {
            assert.ok((fnConfig.include || []).includes('*.js'),
                'functions/jsconfig.json no longer includes `*.js` — a module it does not name is not checked');
            const excluded = (fnConfig.exclude || []).filter(e => e !== 'node_modules');
            assert.deepEqual(excluded, [], 'functions/jsconfig.json excludes something besides node_modules');
            assert.ok(fnModules.length > 20, `only ${fnModules.length} functions modules found — the scan is wrong`);
        });

        test('and none of them opts out', () => {
            // A `@ts-nocheck` turns a file off; a `@ts-ignore` / `@ts-expect-error` turns a line off.
            // The Functions reached zero without any, and the first one is a decision for here.
            const opting = fnModules.filter(f => /@ts-(nocheck|ignore|expect-error)\b/.test(read(`./functions/${f}`)));
            assert.deepEqual(opting, [], `these switch the checker off for a file or a line: ${opting.join(', ')}`);
        });

        test('`npm run typecheck` runs BOTH projects, and refuses without the Functions install', () => {
            const gate = read('./scripts/typecheck.mjs');
            assert.match(gate, /config: 'jsconfig\.json'/, 'scripts/typecheck.mjs no longer runs the root project');
            assert.match(gate, /config: 'functions\/jsconfig\.json'/, 'scripts/typecheck.mjs no longer runs the Functions project');
            assert.match(gate, /functions\/node_modules\/firebase-functions\/package\.json/,
                'scripts/typecheck.mjs no longer refuses a tree without the Functions install — its '
                + 'missing-module diagnostics would read as defects');
            assert.equal(JSON.parse(read('./package.json')).scripts.typecheck, 'node scripts/typecheck.mjs');
        });
    });

    describe('the shared test helpers and the scripts are checked, by a project of their own (2 Dec 2026)', () => {
        const helperConfig = JSON.parse(read('./scripts/jsconfig.helpers.json'));
        const opts = helperConfig.compilerOptions || {};

        /** Every file under `dir` (recursively), relative to the repository root. @param {string} dir */
        const walk = (dir) => readdirSync(new URL(`./${dir}/`, REPO_ROOT_URL), { withFileTypes: true })
            .flatMap((e) => (e.isDirectory() ? walk(`${dir}/${e.name}`) : [`${dir}/${e.name}`]));

        // THE PROJECT NAMES FOLDERS, NOT FILES (whole-app check, 18 Dec 2026). It was a hand-kept list of 31 files,
        // which this test held to the tree; and `scripts/`, where every generator and the leave-file builder live,
        // was outside it, so their `// @ts-check` was decorative and six errors had crept in. Now a new helper or
        // script is checked from the day it is written. What a SHARED helper is, by shape: a module in e2e/ that is
        // not a spec, a Node module in test-fixtures/ (its `.js` files run in the PAGE and are the root project's),
        // a module in test/ that is not a suite, and every script.
        const INCLUDE = ['firebase-sdk.d.ts', 'test-helper-globals.d.ts', '*.mjs', '../eslint.config.js', '../e2e/**/*.js', '../e2e/**/*.mjs',
            '../test/**/*.mjs', '../test-fixtures/**/*.mjs'];
        const NOT_CHECKED = new Map([
            // The signed-in lane's global setup provisions accounts with firebase-admin and the Functions'
            // own modules, whose types come from functions/node_modules — a different install, and a
            // different module system. One importer (the lane's config), so it is not a shared helper.
            ['../e2e/signed-in-setup.mjs', 'needs the Functions install'],
            // It imports the setup above to provision the lane's accounts, which would pull it back in.
            ['signed-in.mjs', 'imports e2e/signed-in-setup.mjs, which needs the Functions install'],
            // A library kept in the tree unchanged (its header says why): not ours to annotate. Its one entry point is typed by
            // the declaration beside it, linkedom-0.18.15.d.mts, which is what test/fake-dom.mjs is checked against.
            ['../test-fixtures/vendor/linkedom-0.18.15.mjs', 'a vendored library, typed by its .d.mts'],
        ]);
        const CHECKED = [
            ...walk('e2e').filter((f) => /\.m?js$/.test(f) && !f.endsWith('.spec.js')),
            ...walk('test-fixtures').filter((f) => f.endsWith('.mjs')),
            ...walk('test').filter((f) => f.endsWith('.mjs') && !f.includes('.test.')),
            ...readdirSync(new URL('./scripts/', REPO_ROOT_URL)).filter((f) => f.endsWith('.mjs')).map((f) => `scripts/${f}`),
        ].filter((f) => !NOT_CHECKED.has(f.startsWith('scripts/') ? f.slice('scripts/'.length) : `../${f}`)).sort();

        test('strict, checking JavaScript, against the page AND Node', () => {
            assert.equal(opts.checkJs, true, 'scripts/jsconfig.helpers.json no longer sets checkJs — it checks nothing');
            assert.equal(opts.strict, true, 'scripts/jsconfig.helpers.json is no longer strict');
            assert.equal(opts.noEmit, true, 'scripts/jsconfig.helpers.json would EMIT — a type-check must write nothing');
            assert.ok((opts.lib || []).includes('DOM'),
                'the helpers\' page.evaluate callbacks run in the page, so they are checked against the DOM');
            assert.deepEqual(opts.types, ['node'], 'the helpers themselves run in Node, and are checked against Node\'s types');
            const off = ['noImplicitAny', 'strictNullChecks', 'strictFunctionTypes', 'useUnknownInCatchVariables']
                .filter(k => opts[k] === false);
            assert.deepEqual(off, [], `scripts/jsconfig.helpers.json switches off: ${off.join(', ')}`);
        });

        test('it includes whole folders, and leaves out only the specs, the suites and what is named here', () => {
            assert.equal(helperConfig.files, undefined, 'scripts/jsconfig.helpers.json lists files again — a list somebody must keep');
            assert.deepEqual([...helperConfig.include].sort(), [...INCLUDE].sort(), 'scripts/jsconfig.helpers.json includes something else');
            assert.deepEqual([...helperConfig.exclude].sort(), ['../e2e/**/*.spec.js', '../test/**/*.test.mjs', ...NOT_CHECKED.keys()].sort(),
                'scripts/jsconfig.helpers.json leaves out something without a reason here — name it in NOT_CHECKED with one');
            const gone = [...NOT_CHECKED.keys()].filter((f) => !existsSync(new URL(`./scripts/${f}`, REPO_ROOT_URL)));
            assert.deepEqual(gone, [], `NOT_CHECKED names a file that no longer exists: ${gone.join(', ')}`);
            assert.ok(CHECKED.length >= 50, `only ${CHECKED.length} checked modules found — the scan is wrong`);
        });

        test('each says `// @ts-check`, and none switches the checker off', () => {
            // `@ts-check` is redundant under `checkJs`, and it is what an editor reads: a helper that does
            // not say it is checked in CI and unchecked on the screen of the person editing it.
            const unmarked = CHECKED.filter((f) => !read(`./${f}`).slice(0, 120).includes('@ts-check'));
            assert.deepEqual(unmarked, [], `these do not declare // @ts-check: ${unmarked.join(', ')}`);
            const opting = CHECKED.filter((f) => /@ts-(nocheck|ignore)\b/.test(read(`./${f}`)));
            assert.deepEqual(opting, [], `these switch the checker off for a file or a line: ${opting.join(', ')}`);
            // An expected error is allowed only with its reason beside it (`// @ts-expect-error -- why`): the
            // one there is today is a page-side import the checker resolves from the wrong folder.
            const unexplained = CHECKED.flatMap((f) => read(`./${f}`).split('\n')
                .filter((line) => /@ts-expect-error\b/.test(line) && !/@ts-expect-error -- \S/.test(line))
                .map((line) => `${f}: ${line.trim()}`));
            assert.deepEqual(unexplained, [], `a @ts-expect-error without its reason:\n  ${unexplained.join('\n  ')}`);
        });

        test('`npm run typecheck` runs it', () => {
            assert.match(read('./scripts/typecheck.mjs'), /config: 'scripts\/jsconfig\.helpers\.json'/,
                'scripts/typecheck.mjs no longer runs the shared test helpers\' project');
        });
    });

    test('the root project — the browser page\'s, and the largest — is strict and checks JavaScript', () => {
        // The other three projects pinned both; this one pinned neither, so `"strict": false` here passed every
        // test (whole-app check, 18 Dec 2026).
        const opts = jsconfig.compilerOptions || {};
        assert.equal(opts.checkJs, true, 'jsconfig.json no longer sets checkJs — it checks nothing');
        assert.equal(opts.strict, true, 'jsconfig.json is no longer strict');
        assert.equal(opts.noEmit, true, 'jsconfig.json would EMIT — a type-check must write nothing');
        assert.deepEqual(jsconfig.include, ['**/*'], 'jsconfig.json includes less than the whole root: a module it does not name is not checked');
        const off = ['noImplicitAny', 'strictNullChecks', 'strictFunctionTypes', 'strictBindCallApply',
            'strictPropertyInitialization', 'noImplicitThis', 'useUnknownInCatchVariables', 'alwaysStrict',
            'strictBuiltinIteratorReturn'].filter(k => opts[k] === false);
        assert.deepEqual(off, [], `jsconfig.json switches off: ${off.join(', ')}`);
    });

    test('every OTHER root module is inside the checker and says so', () => {
        // The converse, and the reason this file is not just two assertions: the value of the
        // exclusion list is that everything not on it IS checked. A root module that quietly stops
        // declaring `@ts-check` is checked-in-config and unchecked-in-fact.
        const EXEMPT = new Set([
            'service-worker.js',   // excluded, above
            'eslint.config.js',    // tooling config, not app code
        ]);
        const missing = readdirSync(new URL('.', REPO_ROOT_URL))
            .filter(f => f.endsWith('.js') && !f.includes('.test.') && !EXEMPT.has(f))
            .filter(f => !read(`./${f}`).slice(0, 120).includes('@ts-check'))
            .sort();
        // The project's `checkJs` checks them whatever they say; the marker is what an EDITOR reads, and the
        // check that remains if `checkJs` is ever turned off (pinned above).
        assert.deepEqual(missing, [],
            'these root modules are inside jsconfig\'s scope but do not declare `// @ts-check`, so an '
            + 'editor shows them unchecked:\n  ' + missing.join('\n  '));
    });
});

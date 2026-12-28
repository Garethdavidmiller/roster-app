// @lane unit
/**
 * tests-for.test.mjs — `npm run test:for` (scripts/tests-for.mjs) reads which tests a change needs out of the code. These run
 * it on this repository's own files, so a spec or a page written in a way it cannot read fails here, not by being left out.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { APP_PAGES, GUIDE_PAGES } from '../scripts/app-pages.mjs';
import { areaHolds, commentsOnly, reader, testsFor, versionOnly } from '../scripts/tests-for.mjs';
import { leavesOut, wantedPages } from '../e2e/changed-pages.js';
import { read, ROOT } from './lib/source-scan.mjs';

const app = reader();
/** @param {Record<string, string>} files each with its changed lines */
const ask = files => testsFor(new Map(Object.entries(files)), app);
/** @param {string[]} specs @param {string} name */
const has = (specs, name) => specs.includes(`e2e/${name}.spec.js`);

test('the fault that asked for this: two Calendar stylesheets changed, and the phone sweep that saw it is run first', () => {
    const line = '.day-detail-actions, .al-lb-actions { border-top: 1px solid var(--border-light); }';
    const { first, rest, pages } = ask({ 'index-panels.css': line, 'index-loading.css': line });
    assert.deepEqual(pages, ['index.html', 'links-selector.html'], 'the two pages that load them');
    for (const s of ['satin-pages', 'satin-states', 'axe', 'forced-colors', 'calendar-day-detail', 'calendar-leave-panel']) assert.ok(has(first, s), `${s} is not first`);
    assert.ok(has(rest, 'calendar-notices'), 'a spec that opens the Calendar and names none of it is in the rest');
    for (const s of ['paycalc-pension', 'operations-line-move']) assert.ok(!has(first, s) && !has(rest, s), `${s} opens neither page`);
});

test('one page\'s own file reaches that page, a shared one every page, and a file nothing loads none', () => {
    assert.deepEqual(ask({ 'settings.css': '.x-y {}' }).pages, ['settings.html']);
    assert.ok(APP_PAGES.every(p => ask({ 'shared-base.css': '' }).pages.includes(p.file)));
    assert.deepEqual(ask({ 'scripts/app-pages.mjs': '' }).pages, [], 'a page\'s comment names it, and loads nothing');
    assert.deepEqual(ask({ 'guide-doc.css': '' }).pages, ['staff-guide.html', 'paycalc-guide.html']);
    const none = ask({ 'docs/DECISIONS.md': 'the day-detail panel' });
    assert.deepEqual([none.own, none.first, none.rest, [...none.lanes]], [[], [], [], []]);
});

test('a spec runs when it changes, or a helper it imports does, and the browser setup asks for every one', () => {
    assert.deepEqual(ask({ 'e2e/press.spec.js': 'x' }).own, ['e2e/press.spec.js']);
    const helper = ask({ 'e2e/satin-states.js': 'x' }).rest;
    assert.ok(has(helper, 'satin-states') && has(helper, 'axe') && !has(helper, 'calendar-period'));
    assert.ok(has(ask({ 'e2e/notice-flags.js': 'x' }).rest, 'press'), 'a helper of a helper');
    for (const f of ['playwright.config.mjs', 'package-lock.json', 'test-fixtures/e2e-firebase-stub.js']) {
        const all = ask({ [f]: 'x' });
        assert.equal(all.first.length + all.rest.length, app.specs.length, `${f}: every spec`);
    }
});

/** The command itself reads code with acorn; everything else here loads with nothing installed. */
const skip = await import('acorn').then(() => false, () => 'acorn is not installed (npm ci)');
test('"--first", for a script, gives the specs a change edits or its helper reaches, and nothing only when there is nothing to run', { skip }, () => {
    const said = (/** @type {string[]} */ ...files) => execFileSync(process.execPath, ['scripts/tests-for.mjs', ...files, '--first'], { cwd: ROOT, encoding: 'utf8' }).trim().split('\n');
    assert.deepEqual(said('e2e/press.spec.js'), ['npx playwright test e2e/press.spec.js']);
    const [own, next, ...more] = said('e2e/press.spec.js', 'e2e/satin-states.js');
    assert.deepEqual([own, more], ['npx playwright test e2e/press.spec.js', []]);
    assert.match(next, /^npx playwright test .*e2e\/satin-states\.spec\.js/);
    assert.deepEqual(said('docs/DECISIONS.md'), ['']);
});

test('the lanes with a setup of their own are asked for by the files they read', () => {
    /** @type {Array<[string, string]>} */ const cases = [['functions/index.js', 'test:functions'], ['functions/package.json', 'test:functions'], ['firestore.rules', 'test:rules'], ['override-utils.js', 'test:rules'],
        ['firebase.json', 'test:csp'], ['service-worker.js', 'test:offline'], ['session.js', 'test:signed-in']];
    for (const [file, lane] of cases) assert.ok(ask({ [file]: 'x' }).lanes.has(lane), `${file} should ask for ${lane}`);
    assert.deepEqual([...ask({ 'index-team.css': 'x' }).lanes.keys()], []);
    assert.ok(areaHolds('---\npaths:\n  - "login-*.js"\n---\n', 'login-core.js') && !areaHolds('---\npaths:\n  - "login-*.js"\n---\n', 'e2e/login-x.js'));
});

test('the version number alone is no change, and one more line beside it is', () => {
    const bump = "--- a/x.js\n+++ b/x.js\n@@ -1 +1 @@\n-const APP_VERSION = '31.47';\n+const APP_VERSION = '31.48';\n";
    assert.equal(versionOnly(bump), true);
    assert.equal(versionOnly(`${bump}+const OTHER = 1;\n`), false);
    assert.equal(versionOnly(''), false);
});

test('every spec names a page this can read, and every page loads its own files', () => {
    assert.deepEqual(app.specs.filter(s => !app.pagesOpened(s).size), [], 'no page could be read out of these: name the page in the spec, or teach tests-for.mjs the new way');
    for (const p of APP_PAGES) for (const f of [p.file, p.css, p.coordinator, 'shared.css', 'roster-data.js']) assert.ok(app.pagesLoading(f).includes(p.file), `${p.file} loads ${f}`);
    for (const p of GUIDE_PAGES) assert.ok(app.pagesLoading('guide-shell.css').includes(p.file));
    assert.ok(app.pagesOpened('e2e/every-page.spec.js').has('newlink.html'), 'pages it opens by looping over a list');
    assert.ok([...app.pagesOpened('e2e/satin-pages.spec.js')].length >= 10 && !app.pagesOpened('e2e/calendar-period.spec.js').has('settings.html'));
});

test('comments alone reach no page, and a rule changed beside one does', () => {
    const none = () => { throw new Error('no script here to read'); }, was = '/* One. */\n.a { color: red; }\n';
    assert.equal(commentsOnly('a.css', was, '/* Two,\n   longer. */\n.a { color: red; }   /* why */\n', none), true);
    assert.equal(commentsOnly('a.css', '/* One. */\n\n.a { color: red; }\n', '.a { color: red; }\n', none), true, 'a comment taken out with the empty line under it');
    assert.equal(commentsOnly('a.css', was, '/* Two. */\n.a { color: blue; }\n', none), false);
    assert.equal(commentsOnly('a.html', '<p>x</p><!-- a -->\n', '<p>x</p><!-- b -->\n', none), true);
    assert.equal(commentsOnly('a.css', was, was, none), false, 'nothing changed is not a changed comment');
    assert.match(read('scripts/tests-for.mjs'), /commentsOnly\(f, .*comments\.push\(f\)/, 'the run asks it of each served file');
});

test('E2E_PAGES stops a test at a page the change cannot reach, unless the test goes on to one it can', () => {
    const src = "for (const p of PAGES) test(p.id, async ({ page }) => {\n    await page.goto(p.url);\n});\ntest('on to Pay', async ({ page }) => {\n    await page.goto('/');\n    await expect(page).toHaveURL(/paycalc.html/);\n});\n";
    assert.equal(leavesOut(['paycalc.html'], '/settings.html', src, 1), true);
    assert.equal(leavesOut(['paycalc.html'], '/paycalc.html?check=1', src, 1), false);
    assert.equal(leavesOut(['index.html'], '/#huddle', src, 1), false);
    assert.equal(leavesOut(['paycalc.html'], '/', src, 4), false, 'it goes on to Pay');
    assert.equal(leavesOut(['settings.html'], '/', src, 4), true);
    assert.equal(leavesOut(['index.html'], '/admin.html', "test('a', async ({ page }) => {\n    await page.goto(url, { waitUntil: 'commit' }).catch(() => {});\n});\n", 1), false, 'it would catch the skip, and fail on a blank page');
    assert.match(read('e2e/fixtures.js'), /keepToChangedPages\(page, info\)/);
    assert.match(read('e2e/changed-pages.js'), /const want = wantedPages\(\);/);
    assert.deepEqual([wantedPages('index.html,paycalc.html'), wantedPages('')], [['index.html', 'paycalc.html'], []]);
    for (const wrong of ['setings.html', 'paycalc.js', 'index.html, paycalc.html']) assert.throws(() => wantedPages(wrong), /names no page of the app/, `"${wrong}": every test skipped, and the run passed`);
});

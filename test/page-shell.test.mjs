// @ts-check
// @lane unit
/**
 * page-shell.test.mjs — what every page shares starts on every page, before the page's own script, and never twice or on
 * the wrong document (page-shell.js).
 *
 * What starting it does to a page is driven through a real browser by e2e/satin-pages.spec.js; here is what decides WHETHER
 * and WHEN it starts: the page's name, the early start in each head, the modules it may import, and the one event name it
 * shares with perf-reporter.js.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { APP_PAGES, GUIDE_PAGES } from '../scripts/app-pages.mjs';
import { staticLocalGraph } from '../scripts/generate-copies.mjs';
import { startWhenParsed, PAGE_DRAWN_EVENT, PAGE_DOOR } from '../page-shell.js';
import { NAV_PAGES, pageName } from '../nav-destinations.js';

const read = (/** @type {string} */ f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
/** The code alone, without its comments. @param {string} f */
const code = f => read(f).replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
const bodyTag = (/** @type {string} */ html) => /<body\b[^>]*>/.exec(read(html))?.[0] ?? '';

test('every app page names itself by its own id, and a guide names nothing', () => {
    for (const p of APP_PAGES) assert.match(bodyTag(p.file), new RegExp(`\\bdata-app-page="${p.id}"`), `${p.file} must name itself, or nothing every page shares starts on it`);
    for (const g of GUIDE_PAGES) assert.doesNotMatch(bodyTag(g.file), /data-app-page/, `${g.file} has a shell of its own`);
});

// Audit, 24 Dec 2026: only a MISSING row was caught, so a page renamed in the drawer kept its old name on its sign-in card.
test('every page\'s sign-in card head is its drawer pill: the same emoji, name and colour', () => {
    assert.deepEqual(Object.keys(PAGE_DOOR).sort(), APP_PAGES.map(p => p.id).sort(), 'a page with no row heads its sign-in card as the Calendar');
    for (const p of NAV_PAGES) assert.deepEqual(PAGE_DOOR[p.id], [p.label.split(' ')[0], TILE_OF[p.id] ?? p.id, pageName(p)], p.id);
});
/** The two pages whose colour goes by a shorter word than their id. */
const TILE_OF = /** @type {Record<string, string>} */ ({ paycalc: 'pay', operations: 'ops' });

test('the pages that wait behind the loading sheet are exactly the ones with an early start; the Calendar imports the shell itself', () => {
    for (const p of APP_PAGES) {
        const early = /<script type="module" async src="\.\/page-shell\.js" fetchpriority="high"><\/script>/.test(read(p.file));
        const waits = /class="[^"]*\bpage-waits\b/.test(bodyTag(p.file));
        assert.equal(early, p.id !== 'calendar', `${p.file}: early start`);
        assert.equal(waits, early, `${p.file}: a page that waits with nothing started early sits behind the sheet for its whole 3s, or shows bare headings`);
    }
    assert.match(code('calendar-app.js'), /^import '\.\/page-shell\.js';/m, 'the Calendar\'s, statically: before its first month is drawn');
});

test('the early start asks for its whole graph at high priority, ahead of every stylesheet and every other module', () => {
    const graph = [...staticLocalGraph(read, 'page-shell.js')].filter(f => f !== 'page-shell.js');
    assert.ok(graph.includes('print-masthead.js') && graph.includes('nav-rail.js'), 'premise: the graph is read');
    for (const p of APP_PAGES.filter(x => x.id !== 'calendar')) {
        const head = read(p.file);
        const first = head.search(/rel="stylesheet"|gstatic\.com\/firebasejs\/[\d.]+\/firebase-app\.js" crossorigin/);
        for (const f of graph) {
            const at = head.indexOf(`<link rel="modulepreload" href="./${f}" fetchpriority="high">`);
            assert.ok(at > 0 && at < first, `${p.file}: ${f} is asked for first, or it queues behind the page's own script`);
        }
    }
});

// perf-reporter.js imports firebase-client.js, so the shell reads its event's NAME instead of importing it. A name changed
// on one side only is silent: on a slow phone Pay's payslip title showed once undrawn and the page moved 24px (10 Dec 2026).
test('nothing the shell imports reaches Firebase, and the drawn event has one name', () => {
    const graph = [...staticLocalGraph(read, 'page-shell.js')];
    assert.ok(!graph.includes('firebase-client.js'), `the shell would wait for the Firebase download: ${graph.join(', ')}`);
    for (const f of graph) assert.doesNotMatch(code(f), /gstatic\.com/, `${f} loads the SDK`);
    assert.doesNotMatch(code('page-shell.js'), /\bimport\(/, 'an import() is answered only after the page\'s own script has run');
    assert.match(read('perf-reporter.js'), new RegExp(`export const PAGE_DRAWN_EVENT = '${PAGE_DRAWN_EVENT}';`));
});

/** A fake document: what startWhenParsed reads, and the listener it leaves. @param {string} readyState @param {object|null} body */
function fakeDoc(readyState, body) {
    /** @type {(() => void)[]} */ const listeners = [];
    return { readyState, body, listeners, addEventListener: (/** @type {string} */ type, /** @type {() => void} */ fn) => { if (type === 'readystatechange') listeners.push(fn); } };
}
const PAGE = { dataset: { appPage: 'admin' } };

test('it starts once the page is parsed; never on a page left before it had a body, nor on one that names no page', (t) => {
    const errors = t.mock.method(console, 'error', () => {});
    let runs = 0;
    const start = () => { runs++; };
    const doc = (/** @type {string} */ s, /** @type {object|null} */ b) => /** @type {any} */ (fakeDoc(s, b));

    const leaving = doc('loading', null);
    startWhenParsed(leaving, start);
    assert.equal(runs, 0, 'nothing runs while the page is still loading');
    leaving.listeners[0]();
    assert.equal(runs, 0, 'a page left before it had a body: starting threw a console error on every visit to the closed mirror');

    const staying = doc('loading', PAGE);
    startWhenParsed(staying, start);
    staying.listeners[0]();
    assert.equal(runs, 1);
    startWhenParsed(doc('interactive', PAGE), start);
    assert.equal(runs, 2, 'a page already parsed starts at once');
    startWhenParsed(doc('complete', { dataset: {} }), start);
    assert.equal(runs, 2, 'a document that names no page is left alone');

    startWhenParsed(doc('complete', PAGE), () => { throw new Error('boom'); });
    assert.equal(errors.mock.callCount(), 1, 'a starter that throws is reported, and the page works without it');
});

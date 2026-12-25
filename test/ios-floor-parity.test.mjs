// @lane hygiene
// @ts-check
/**
 * ios-floor-parity.test.mjs — NOTHING THE APP SERVES CALLS A BROWSER API, OR DRAWS A MARK, THE OLDEST SUPPORTED iPHONE LACKS.
 *
 * The oldest iOS the app supports is 16.4 (owner, 7 Nov 2026; CLAUDE.md → Key rules), and the app's tests run
 * Chromium everywhere and WebKit only as the CI's current iPhone — so a call that is new in Safari passes every
 * test and throws on an older iPhone. One did: the pages' shared module (now page-shell.js) asked `el.checkVisibility()` (Safari 17.4) while
 * dressing a card page, which threw on iOS 16.4–17.3 and stopped the page's dress half-way (the iPhone audit, 9 Dec
 * 2026). This reads every served root module for the calls Safari gained after 16.4. A use that is genuinely guarded
 * (feature-detected) is named in ALLOWED with its reason.
 *
 * The stylesheets have one such trap of their own: `content: "🔗" / ""` (the words a screen reader is given, Safari 17.4)
 * is a declaration an older iPhone drops WHOLE, so the mark is not drawn at all. The plain form goes first, on its own.
 *
 * The list is the calls a page script is likely to reach for, each with the Safari that brought it. It is not every
 * API: a new one belongs here the day it is found, with its version.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { ROOT, read, servedModules, refusedUses, teethProblems } from './lib/source-scan.mjs';

/** @type {Array<import('./lib/source-scan.mjs').Refusal & { eg: string }>} the call, the Safari it arrived in, and it as somebody would write it */
const AFTER_16_4 = [
    { re: /\.checkVisibility\s*\(/, label: 'Element.checkVisibility() — Safari 17.4', eg: 'if (el.checkVisibility()) return;' },
    { re: /\.(union|intersection|difference|symmetricDifference|isSubsetOf|isSupersetOf|isDisjointFrom)\s*\(\s*new Set|\bSet\.prototype\.(union|intersection)/, label: 'Set methods — Safari 17.0', eg: 'const all = a.union(new Set(b));' },
    { re: /\b(Object|Map)\.groupBy\s*\(/, label: 'Object/Map.groupBy — Safari 17.4', eg: 'Object.groupBy(rows, r => r.week)' },
    { re: /\bPromise\.withResolvers\s*\(/, label: 'Promise.withResolvers — Safari 17.4', eg: 'const { promise } = Promise.withResolvers();' },
    { re: /\bAbortSignal\.any\s*\(/, label: 'AbortSignal.any — Safari 17.4', eg: 'signal: AbortSignal.any([a, b])' },
    { re: /\.showPopover\s*\(|\.togglePopover\s*\(/, label: 'the Popover API — Safari 17.0', eg: 'menu.togglePopover();' },
    { re: /\bstartViewTransition\s*\(/, label: 'View Transitions — Safari 18.0', eg: 'document.startViewTransition(draw)' },
    { re: /\bscrollIntoViewIfNeeded\b(?!\s*\?)/, label: 'non-standard, absent from Firefox; never in app code', eg: 'row.scrollIntoViewIfNeeded(false)' },
];
/** @type {Record<string, { uses: number, why: string }>} "<file>:<pattern label>" → how many are safe, and why */
const ALLOWED = {};

const served = servedModules();

test('the premise: the served modules are found', () => {
    assert.ok(served.length > 100, `only ${served.length} root modules found`);
    assert.ok(served.includes('page-shell.js'));
    // …and each pattern still catches the call it names: one that stopped matching would pass every module for ever.
    assert.deepEqual(AFTER_16_4.flatMap(({ re, eg }) => teethProblems(re, { caught: [eg], passed: ['el.checkVisibility?.()'] })), []);
});

test('no served module calls a browser API newer than the oldest supported iPhone (iOS 16.4)', () => {
    const { found, stale } = refusedUses({
        files: served, refusals: AFTER_16_4, allow: ALLOWED,
        code: f => read(f)
            .replace(/\/\*[\s\S]*?\*\//g, '')          // comments may NAME a call; only code counts
            .replace(/(^|[^:'"`])\/\/.*$/gm, '$1'),
    });
    assert.deepEqual(found.map(u => `${u.file}: ${u.label}`), [], 'a call an iPhone on iOS 16.4 cannot make — feature-detect it or use an older equivalent');
    assert.deepEqual(stale, [], 'an ALLOWED entry excuses fewer than it says — correct it, or it will excuse the next call');
});

test('an exemption excuses the uses it counts and not one more, and is stale once they have gone', () => {
    const scan = (/** @type {number} */ uses) => refusedUses({ files: ['x.js'], code: () => 'bad(1); bad(2);', refusals: [{ re: /bad\(\d/, label: 'bad' }], allow: { 'x.js:bad': { uses, why: 'a sample' } } });
    assert.deepEqual([1, 2, 3].map(scan), [{ found: [{ file: 'x.js', label: 'bad', matches: ['bad(2'] }], stale: [] }, { found: [], stale: [] }, { found: [], stale: ['x.js:bad'] }]);
});

/** Each `content: … / "alt"` that is not straight after the same `content` without the alt. @param {string} css */
function altTextAlone(css) {
    /** @type {string[]} */ const bad = [];
    for (const [, body] of css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/\{([^{}]*)\}/g)) {
        const set = [...body.matchAll(/(?:^|[;\s])content\s*:\s*((?:"[^"]*"|'[^']*'|[^;"'])*)/g)].map(m => m[1].replace(/\s+/g, ' ').trim());
        set.forEach((value, i) => { const alt = /^(.*?)\s*\/\s*(?:""|''|"[^"]*"|'[^']*'|attr\([^)]*\))$/.exec(value); if (alt && set[i - 1] !== alt[1]) bad.push(value); });
    }
    return bad;
}

test('a mark given a screen-reader alternative is drawn on iOS 16.4 too: the plain `content` stands before it', () => {
    const sheets = readdirSync(ROOT).filter(f => f.endsWith('.css'));
    assert.ok(sheets.filter(f => /content:[^;]*["')]\s*\/\s*["']/.test(read(f))).length > 8, 'premise: the scan reads sheets that use the alternative');
    assert.deepEqual(sheets.flatMap(f => altTextAlone(read(f)).map(v => `${f}: content: ${v}`)), [],
        'an iPhone before Safari 17.4 drops the whole declaration and draws nothing — write `content: "x"; content: "x" / "";`');
});

test('the alternative-text guard can see: alone, after a different mark, and not the pair', () => {
    for (const css of ['.a::before { content: "🔗" / ""; }', ".a::before { content: '›'; content: '⚠' / ''; }", '.a::after { color: red; content: attr(data-n) / "" }']) assert.equal(altTextAlone(css).length, 1, css);
    for (const css of ['.a::before { content: "🔗"; content: "🔗" / ""; }', ".a::before { content: ''; }", '.a::before { content: "a/b"; }',
        '.a::after { content: attr(data-e) "x"; content: attr(data-e) "x" / ""; }', '.a { grid-area: 1 / 2; }']) assert.equal(altTextAlone(css).length, 0, css);
});

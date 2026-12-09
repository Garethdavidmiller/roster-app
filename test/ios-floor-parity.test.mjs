// @lane hygiene
// @ts-check
/**
 * ios-floor-parity.test.mjs — NOTHING THE APP SERVES CALLS A BROWSER API THE OLDEST SUPPORTED iPHONE LACKS.
 *
 * The oldest iOS the app supports is 16.4 (owner, 7 Nov 2026; CLAUDE.md → Key rules), and the app's tests run
 * Chromium everywhere and WebKit only as the CI's current iPhone — so a call that is new in Safari passes every
 * test and throws on an older iPhone. One did: `satin-common.js` asked `el.checkVisibility()` (Safari 17.4) while
 * dressing a card page, which threw on iOS 16.4–17.3 and stopped the page's dress half-way (the iPhone audit, 9 Dec
 * 2026). This reads every served root module for the calls Safari gained after 16.4. A use that is genuinely guarded
 * (feature-detected) is named in ALLOWED with its reason.
 *
 * The list is the calls a page script is likely to reach for, each with the Safari that brought it. It is not every
 * API: a new one belongs here the day it is found, with its version.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

/** @type {Array<[RegExp, string]>} the call, and the Safari it arrived in */
const AFTER_16_4 = [
    [/\.checkVisibility\s*\(/, 'Element.checkVisibility() — Safari 17.4'],
    [/\.(union|intersection|difference|symmetricDifference|isSubsetOf|isSupersetOf|isDisjointFrom)\s*\(\s*new Set|\bSet\.prototype\.(union|intersection)/, 'Set methods — Safari 17.0'],
    [/\b(Object|Map)\.groupBy\s*\(/, 'Object/Map.groupBy — Safari 17.4'],
    [/\bPromise\.withResolvers\s*\(/, 'Promise.withResolvers — Safari 17.4'],
    [/\bAbortSignal\.any\s*\(/, 'AbortSignal.any — Safari 17.4'],
    [/\.showPopover\s*\(|\.togglePopover\s*\(/, 'the Popover API — Safari 17.0'],
    [/\bstartViewTransition\s*\(/, 'View Transitions — Safari 18.0'],
    [/\bscrollIntoViewIfNeeded\b(?!\s*\?)/, 'non-standard, absent from Firefox; never in app code'],
];
/** @type {Record<string, string>} "<file>:<pattern label>" → why it is safe */
const ALLOWED = {};

const root = new URL('..', import.meta.url);
const served = readdirSync(root).filter(f => f.endsWith('.js') && !/^(eslint\.config|playwright|pw-)/.test(f));

test('the premise: the served modules are found', () => {
    assert.ok(served.length > 100, `only ${served.length} root modules found`);
    assert.ok(served.includes('satin-common.js'));
});

test('no served module calls a browser API newer than the oldest supported iPhone (iOS 16.4)', () => {
    const found = [];
    for (const f of served) {
        const src = readFileSync(new URL(f, root), 'utf8')
            .replace(/\/\*[\s\S]*?\*\//g, '')          // comments may NAME a call; only code counts
            .replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
        for (const [re, label] of AFTER_16_4) if (re.test(src) && !ALLOWED[`${f}:${label}`]) found.push(`${f}: ${label}`);
    }
    assert.deepEqual(found, [], 'a call an iPhone on iOS 16.4 cannot make — feature-detect it or use an older equivalent');
});

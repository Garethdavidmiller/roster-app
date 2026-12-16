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
import { read, servedModules, refusedUses } from './lib/source-scan.mjs';

/** @type {import('./lib/source-scan.mjs').Refusal[]} the call, and the Safari it arrived in */
const AFTER_16_4 = [
    { re: /\.checkVisibility\s*\(/, label: 'Element.checkVisibility() — Safari 17.4' },
    { re: /\.(union|intersection|difference|symmetricDifference|isSubsetOf|isSupersetOf|isDisjointFrom)\s*\(\s*new Set|\bSet\.prototype\.(union|intersection)/, label: 'Set methods — Safari 17.0' },
    { re: /\b(Object|Map)\.groupBy\s*\(/, label: 'Object/Map.groupBy — Safari 17.4' },
    { re: /\bPromise\.withResolvers\s*\(/, label: 'Promise.withResolvers — Safari 17.4' },
    { re: /\bAbortSignal\.any\s*\(/, label: 'AbortSignal.any — Safari 17.4' },
    { re: /\.showPopover\s*\(|\.togglePopover\s*\(/, label: 'the Popover API — Safari 17.0' },
    { re: /\bstartViewTransition\s*\(/, label: 'View Transitions — Safari 18.0' },
    { re: /\bscrollIntoViewIfNeeded\b(?!\s*\?)/, label: 'non-standard, absent from Firefox; never in app code' },
];
/** @type {Record<string, string>} "<file>:<pattern label>" → why it is safe */
const ALLOWED = {};

const served = servedModules();

test('the premise: the served modules are found', () => {
    assert.ok(served.length > 100, `only ${served.length} root modules found`);
    assert.ok(served.includes('satin-common.js'));
});

test('no served module calls a browser API newer than the oldest supported iPhone (iOS 16.4)', () => {
    const { found, stale } = refusedUses({
        files: served, refusals: AFTER_16_4, allow: ALLOWED,
        code: f => read(f)
            .replace(/\/\*[\s\S]*?\*\//g, '')          // comments may NAME a call; only code counts
            .replace(/(^|[^:'"`])\/\/.*$/gm, '$1'),
    });
    assert.deepEqual(found.map(u => `${u.file}: ${u.label}`), [], 'a call an iPhone on iOS 16.4 cannot make — feature-detect it or use an older equivalent');
    assert.deepEqual(stale, [], 'an ALLOWED entry excuses nothing any more — delete it, or it will excuse the next call');
});

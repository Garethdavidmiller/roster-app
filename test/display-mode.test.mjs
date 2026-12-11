// @lane unit
/**
 * display-mode.test.mjs — the one copy of the platform reads (display-mode.js): an installed
 * home-screen app, and iOS. Run: node scripts/run-tests.mjs test/display-mode.test.mjs
 *
 * And that it IS the one copy: every module that once kept its own standalone test now asks this one,
 * so a later copy beside it fails here rather than drifting.
 */
import { test, describe, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { isStandalone, isIOS } from '../display-mode.js';

const ROOT = new URL('../', import.meta.url);
const g = /** @type {any} */ (globalThis);
const saved = { window: g.window, navigator: Object.getOwnPropertyDescriptor(globalThis, 'navigator'), matchMedia: g.matchMedia };

/** Stub the globals one case reads. @param {{ standaloneQuery?: boolean, navStandalone?: boolean, ua?: string, platform?: string, touch?: number, throws?: boolean }} o */
function device(o) {
    const nav = { userAgent: o.ua ?? 'Mozilla/5.0 (Linux; Android 14)', platform: o.platform ?? 'Linux armv8l',
        maxTouchPoints: o.touch ?? 5, standalone: o.navStandalone };
    Object.defineProperty(globalThis, 'navigator', { value: nav, configurable: true, writable: true });
    g.window = { navigator: nav, matchMedia: (/** @type {string} */ q) => {
        if (o.throws) throw new Error('no media queries');
        return { matches: q === '(display-mode: standalone)' && !!o.standaloneQuery };
    } };
}

afterEach(() => {
    g.window = saved.window;
    if (saved.navigator) Object.defineProperty(globalThis, 'navigator', saved.navigator);
    g.matchMedia = saved.matchMedia;
});

describe('isStandalone', () => {
    test('a browser tab is not', () => { device({}); assert.equal(isStandalone(), false); });
    test('the standalone display mode is', () => { device({ standaloneQuery: true }); assert.equal(isStandalone(), true); });
    test('iOS\'s own flag is, where the media query does not answer', () => { device({ navStandalone: true }); assert.equal(isStandalone(), true); });
    test('a platform whose media query throws reads as a tab, never an error', () => { device({ throws: true }); assert.equal(isStandalone(), false); });
});

describe('isIOS', () => {
    test('an iPhone', () => { device({ ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X)', platform: 'iPhone' }); assert.equal(isIOS(), true); });
    test('an iPad that says it is a Mac, caught by its touch points', () => {
        device({ ua: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', platform: 'MacIntel', touch: 5 });
        assert.equal(isIOS(), true);
    });
    test('a real Mac (no touch) is not', () => {
        device({ ua: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', platform: 'MacIntel', touch: 0 });
        assert.equal(isIOS(), false);
    });
    test('Android is not', () => { device({}); assert.equal(isIOS(), false); });
});

test('no app module keeps a standalone test of its own', () => {
    // mirror-gate.js is a CLASSIC script, run in the head before any module, so it cannot import; its copy is held to the
    // same two reads (the media query, then iOS's flag) by mirror-gate.test.mjs.
    const own = readdirSync(ROOT).filter(f => f.endsWith('.js') && f !== 'display-mode.js' && f !== 'service-worker.js' && f !== 'mirror-gate.js')
        .filter(f => /['"`]\(display-mode:\s*standalone\)['"`]/.test(readFileSync(new URL(f, ROOT), 'utf8')));
    assert.deepEqual(own, [], 'ask display-mode.js (isStandalone) rather than keep a copy');
});

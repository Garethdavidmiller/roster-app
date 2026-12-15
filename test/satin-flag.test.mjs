// @ts-check
// @lane unit
/**
 * satin-flag.test.mjs — every page wears Satin, the new design, on every device (satin-flag.js).
 *
 * Since 2.0 of docs/SATIN_ONLY_PLAN.md (13 December 2026) there is no switch. Two things can go wrong:
 *   · A DEVICE KEEPS THE PREVIOUS DESIGN. One that turned the old switch off still holds '0' under its key, and any
 *     storage at all must leave it on Satin.
 *   · THE TEST SEAM LEAKS. Only `window.__E2E_LEGACY_DESIGN === true`, which e2e/fixtures.js alone defines, may turn
 *     Satin off; any other value of it is Satin.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';

/** @type {Map<string, string>} */
const store = new Map();
globalThis.localStorage = /** @type {any} */ ({
    getItem: (/** @type {string} */ k) => store.get(k) ?? null,
    setItem: (/** @type {string} */ k, /** @type {string} */ v) => { store.set(k, String(v)); },
    removeItem: (/** @type {string} */ k) => { store.delete(k); },
});
const { satinWanted, legacyForTests, isWindows, emojiOnWindows, warmEmojiFont, notoEmojiUrls, NOTO_EMOJI_SUBSETS } = await import('../satin-flag.js');
const g = /** @type {any} */ (globalThis);

test('every device wears Satin, whatever the old switch left in storage — the "0" of a device that turned it off included', () => {
    for (const v of [null, '0', '1', 'true', '']) {
        store.clear();
        if (v !== null) store.set('myb_satin_calendar', v);
        assert.equal(satinWanted(), true, `key ${JSON.stringify(v)}: Satin`);
    }
    store.clear();
});

test('only the browser suite\'s seam, exactly true, turns Satin off', () => {
    try {
        g.__E2E_LEGACY_DESIGN = true;
        assert.equal(legacyForTests(), true);
        assert.equal(satinWanted(), false, 'the suite asked for the previous design');
        for (const v of [false, 'true', 1, null, undefined]) {
            g.__E2E_LEGACY_DESIGN = v;
            assert.equal(satinWanted(), true, `${JSON.stringify(v)} is not true: Satin`);
        }
    } finally { delete g.__E2E_LEGACY_DESIGN; }
});

test('nothing in the app writes or deletes the old key, so reverting 2.0 gives a device its own choice back', () => {
    const src = readFileSync(new URL('../satin-flag.js', import.meta.url), 'utf8');
    assert.doesNotMatch(src, /localStorage|lsSet|lsDel|lsGet/, 'satin-flag.js does not touch storage at all');
});

test('Windows, and only Windows, brings its own emoji — asked of the platform where the browser names one', () => {
    const win10 = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
    const mac = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15';
    const android = 'Mozilla/5.0 (Linux; Android 14; SM-S921B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';
    const iphone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';
    assert.equal(isWindows({ userAgent: win10 }), true, 'a Windows PC');
    assert.equal(isWindows({ userAgent: mac }), false, 'a Mac');
    assert.equal(isWindows({ userAgent: android }), false, 'a Samsung');
    assert.equal(isWindows({ userAgent: iphone }), false, 'an iPhone');
    assert.equal(isWindows({ userAgent: win10, userAgentData: { platform: 'Windows' } }), true, 'the platform says Windows');
    assert.equal(isWindows({ userAgent: win10, userAgentData: { platform: 'Android' } }), false, 'the platform outranks the string');
    assert.equal(isWindows({}), false, 'nothing to ask: not Windows');
    const html = { classList: new Set() };
    const doc = /** @type {any} */ ({ documentElement: { classList: { add: (/** @type {string} */ c) => html.classList.add(c) } } });
    const warmed = [];
    emojiOnWindows(doc, { userAgent: android }, n => warmed.push(n));
    assert.equal(html.classList.has('sp-win'), false, 'a phone keeps its own maker\'s emoji');
    assert.equal(warmed.length, 0, 'and never downloads the set');
    emojiOnWindows(doc, { userAgent: win10 }, n => warmed.push(n));
    assert.equal(html.classList.has('sp-win'), true, 'Windows takes the app\'s set');
    assert.equal(warmed.length, 1, 'and fetches it for offline');
});

// OFFLINE (owner, 10 Dec 2026): the browser fetches a piece of the set only for an emoji a page draws, so a Windows
// computer warms EVERY piece once the page is idle, and the service worker's font cache keeps them.
test('on Windows the whole emoji set is fetched once the page is idle, so it draws offline', async () => {
    const asked = [];
    let later = /** @type {(() => void) | null} */ (null);
    warmEmojiFont({ onLine: true }, cb => { later = cb; }, async url => { asked.push(url); });
    assert.equal(asked.length, 0, 'nothing while the page is still loading');
    /** @type {() => void} */ (later)();
    assert.deepEqual(asked, notoEmojiUrls(), 'every piece, once');
    assert.equal(new Set(asked).size, NOTO_EMOJI_SUBSETS);
    for (const url of asked) assert.match(url, /\/fonts\/noto-emoji\/noto-emoji-\d\.woff2$/);
    // Every piece the set's stylesheet names, and a file for each: a piece added or dropped there is a piece offline misses.
    const css = readFileSync(new URL('../shared-cards.css', import.meta.url), 'utf8');   // the emoji's @font-face rules, in Satin's block since 2.10
    const named = [...css.matchAll(/url\('(fonts\/noto-emoji\/noto-emoji-\d+\.woff2)'\)/g)].map(m => m[1]);
    assert.deepEqual(asked.map(u => u.slice(u.indexOf('fonts/'))), named, 'the same pieces as the @font-face rules, in order');
    for (const f of named) assert.ok(existsSync(new URL(`../${f}`, import.meta.url)), `${f} is served`);
    // A failed fetch is the same as not warming: never an unhandled rejection.
    warmEmojiFont({ onLine: true }, cb => cb(), () => Promise.reject(new Error('offline after all')));
    await new Promise(r => setTimeout(r, 0));
});

test('the warm-up reads every piece to its end, so the page reaches "nothing loading" and the cache keeps a whole font', async () => {
    // A response asked for and never read stays open: on 13 Dec 2026 the visual tests' settle waited 30s on Settings for it.
    let read = 0;
    warmEmojiFont({ onLine: true }, cb => cb(), async () => ({ arrayBuffer: async () => { read += 1; return new ArrayBuffer(0); } }));
    await new Promise(r => setTimeout(r, 0));
    assert.equal(read, NOTO_EMOJI_SUBSETS, 'every body read');
});

test('the warm-up asks for nothing offline, or where the person asked to save data', () => {
    const asked = [];
    warmEmojiFont({ onLine: false }, cb => cb(), async url => { asked.push(url); });
    warmEmojiFont({ onLine: true, connection: { saveData: true } }, cb => cb(), async url => { asked.push(url); });
    assert.equal(asked.length, 0);
});


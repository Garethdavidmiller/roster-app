// @ts-check
// @lane unit
/**
 * windows-emoji.test.mjs — the app's own emoji on a Windows computer (windows-emoji.js): only Windows takes them, the
 * whole set is fetched for offline once the page is idle, and the set's pieces match the @font-face rules.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';

const { isWindows, emojiOnWindows, warmEmojiFont, notoEmojiUrls, NOTO_EMOJI_SUBSETS } = await import('../windows-emoji.js');

test('every guide and every app page asks for them', () => {
    for (const f of ['guide-print.js', 'page-shell.js']) {
        const s = readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
        const asks = /import \{[^}]*\bemojiOnWindows\b(?: as (\w+))?[^}]*\} from '\.\/windows-emoji\.js'/.exec(s);
        assert.ok(asks, `${f} takes the emoji from windows-emoji.js`);
        // …and ASKS: an import with no call leaves a Windows computer on Segoe's emoji. Code, not comments.
        const code = s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
        assert.match(code, new RegExp(`(?<![\\w$.])${asks[1] ?? 'emojiOnWindows'}\\(`), `${f} imports emojiOnWindows and never calls it`);
    }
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
    // The guides load none of the app's stylesheets and carry the set's rules themselves (guide-shell.css): the same
    // pieces, or a guide on Windows asks for a file nobody serves and falls back to Segoe for that range.
    const guides = [...readFileSync(new URL('../guide-shell.css', import.meta.url), 'utf8').matchAll(/url\('(fonts\/noto-emoji\/noto-emoji-\d+\.woff2)'\)/g)].map(m => m[1]);
    assert.deepEqual(guides, named, 'guide-shell.css names the same pieces as the app\'s stylesheet');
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

test('no stylesheet names a font stack of its own: one that did drew that emoji in Windows\' own set', () => {
    // `html.sp-win` puts the set into `--font-sans` alone, so a rule with its own list of faces never meets it (the About
    // panel's badge did, beside a drawer drawn in the app's). `monospace` is the Error Log's stack trace.
    const own = [];
    for (const f of readdirSync(new URL('../', import.meta.url)).filter(f => f.endsWith('.css'))) {
        const css = readFileSync(new URL(`../${f}`, import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/@font-face\s*\{[^}]*\}/g, '');
        for (const m of css.matchAll(/font-family:\s*([^;}]+)/g)) {
            if (!/^(inherit|monospace|var\(--font-sans\b.*\))( !important)?$/.test(m[1].trim())) own.push(`${f}: ${m[1].trim()}`);
        }
    }
    assert.deepEqual(own, []);
});

// @ts-check
// @lane unit
/**
 * satin-flag.test.mjs — whether this device wears Satin, the new design, on every page and every device (satin-flag.js).
 *
 * Two things can go wrong, and they cost differently:
 *   · THE SWITCH SHOWN TO THE WRONG PERSON. Anybody signed in may have it (owner, 7 Dec 2026: "for everyone"), each for
 *     their own device; a sign-in screen wears the design before anybody is signed in.
 *   · NOBODY CAN TURN IT OFF. Satin is on by default since v28.77 (owner, 10 Dec 2026: "Turn Satin on by default. Leave
 *     the switch so it can be turned off"), so off is the one thing WRITTEN — '0' — and must outlast every reload.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { CONFIG, teamMembers } from '../roster-data.js';

/** @type {Map<string, string>} */
const store = new Map();
globalThis.localStorage = /** @type {any} */ ({
    getItem: (/** @type {string} */ k) => store.get(k) ?? null,
    setItem: (/** @type {string} */ k, /** @type {string} */ v) => { store.set(k, String(v)); },
    removeItem: (/** @type {string} */ k) => { store.delete(k); },
});
const { SATIN_CALENDAR_KEY, satinAllowed, satinCalendarOn, setSatinCalendar, satinWanted, isWindows, emojiOnWindows,
    warmEmojiFont, notoEmojiUrls, NOTO_EMOJI_SUBSETS } = await import('../satin-flag.js');

const ADMIN = CONFIG.ADMIN_NAMES[0];
// Somebody on the roster who is not an admin, chosen by property so no name is written here.
const COLLEAGUE = teamMembers.find(m => !m.hidden && !CONFIG.ADMIN_NAMES.includes(m.name))?.name;

test('anybody signed in may have the switch; nobody signed out', () => {
    assert.ok(ADMIN && satinAllowed(ADMIN), 'the admin may');
    assert.ok(COLLEAGUE, 'the roster has a member who is not an admin');
    assert.equal(satinAllowed(COLLEAGUE), true, 'a colleague may (owner: "for everyone")');
    assert.equal(satinAllowed(null), false, 'nobody signed in may not');
    assert.equal(satinAllowed(''), false, 'an empty name may not');
});

test('on by default; off writes "0", which stays off; on again writes "1"', () => {
    store.clear();
    assert.equal(satinCalendarOn(), true, 'on by default: a device that never touched the switch');
    setSatinCalendar(false);
    assert.equal(store.get(SATIN_CALENDAR_KEY), '0', 'off is written, so it outlasts the default');
    assert.equal(satinCalendarOn(), false);
    setSatinCalendar(true);
    assert.equal(store.get(SATIN_CALENDAR_KEY), '1');
    assert.equal(satinCalendarOn(), true);
    store.set(SATIN_CALENDAR_KEY, 'true');
    assert.equal(satinCalendarOn(), true, 'anything but "0" is on');
    store.clear();
});

test('a page wears Satin unless the switch is off, on any device — signed in or at the sign-in screen', () => {
    store.clear();
    assert.equal(satinWanted(), true, 'the default: a phone, a tablet and a computer alike');
    setSatinCalendar(false);
    assert.equal(satinWanted(), false, 'switched off: today\'s design');
    store.clear();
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
    const css = readFileSync(new URL('../experiments/livery/livery-emoji-satin.css', import.meta.url), 'utf8');
    const named = [...css.matchAll(/url\('(fonts\/noto-emoji\/noto-emoji-\d+\.woff2)'\)/g)].map(m => m[1]);
    assert.deepEqual(asked.map(u => u.slice(u.indexOf('fonts/'))), named, 'the same pieces as the @font-face rules, in order');
    for (const f of named) assert.ok(existsSync(new URL(`../${f}`, import.meta.url)), `${f} is served`);
    // A failed fetch is the same as not warming: never an unhandled rejection.
    warmEmojiFont({ onLine: true }, cb => cb(), () => Promise.reject(new Error('offline after all')));
    await new Promise(r => setTimeout(r, 0));
});

test('the warm-up asks for nothing offline, or where the person asked to save data', () => {
    const asked = [];
    warmEmojiFont({ onLine: false }, cb => cb(), async url => { asked.push(url); });
    warmEmojiFont({ onLine: true, connection: { saveData: true } }, cb => cb(), async url => { asked.push(url); });
    assert.equal(asked.length, 0);
});

test('only exactly "0" is off — any other value is the default, on', () => {
    store.set(SATIN_CALENDAR_KEY, '0');
    assert.equal(satinCalendarOn(), false, '"0" is off');
    for (const v of ['1', 'true', 'on', '', 'off', '00']) {
        store.set(SATIN_CALENDAR_KEY, v);
        assert.equal(satinCalendarOn(), true, `"${v}" must not switch Satin off`);
    }
    store.clear();
});
